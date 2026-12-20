/**
 * GET /api/cron/collect-reach — Pulse insights collector.
 *
 * Finds reach_samples rows still 'pending' whose posts are at least a day old
 * (Instagram needs time to accumulate reach), pulls each post's insights, and
 * fills reach/plays/likes/… Then, per user, computes their median reach across
 * all collected samples and writes each row's `lift = reach / median` — so tag
 * performance is measured by how far a post beat the POSTER'S OWN baseline, not
 * by raw view counts (a small account's win counts as much as a big one's).
 *
 * Paced: a bounded batch per run. Rows that fail to resolve get an attempts++
 * and are retried next run; after 5 attempts (or a deleted/inaccessible media)
 * they're marked 'failed' so the queue drains.
 */
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { readMediaInsights } from '@/services/instagram'
import { looksLikeDeadToken } from '@/lib/meta-error'
import { createYouTubeService } from '@/services/youtube'
import { maybeDecrypt } from '@/lib/secrets'

export const runtime = 'nodejs'
export const maxDuration = 300

const MATURE_HOURS = 24      // let a post accumulate reach before we read it
const MAX_ATTEMPTS = 5
const BATCH = 60             // rows per run

function median(nums: number[]): number | null {
  const xs = nums.filter(n => Number.isFinite(n)).sort((a, b) => a - b)
  if (xs.length === 0) return null
  const mid = Math.floor(xs.length / 2)
  return xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2
}

export async function GET(request: Request) {
  const auth = request.headers.get('authorization') ?? ''
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: 'CRON_SECRET not set' }, { status: 500 })
  if (auth !== `Bearer ${secret}`) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = createAdminClient() as any
  const matureBefore = new Date(Date.now() - MATURE_HOURS * 3600_000).toISOString()

  // Pending rows old enough to have real numbers, with a media id to query.
  const { data: pending, error: pErr } = await admin
    .from('reach_samples')
    .select('id,user_id,media_id,reach,platform,posted_at')
    .eq('status', 'pending')
    .not('media_id', 'is', null)
    .lte('posted_at', matureBefore)
    .order('posted_at', { ascending: true })
    .limit(BATCH)
  if (pErr) return NextResponse.json({ error: `query failed: ${pErr.message}` }, { status: 500 })

  const rows = (pending ?? []) as Array<{ id: string; user_id: string; media_id: string; platform: string | null; posted_at: string | null }>
  if (rows.length === 0) return NextResponse.json({ ok: true, collected: 0, note: 'nothing due' })

  // Split by platform. Instagram reads per-media reach; YouTube reads public
  // view counts. Legacy rows with a null platform are treated as Instagram.
  const igRows = rows.filter(r => (r.platform ?? 'instagram') === 'instagram')
  const ytRows = rows.filter(r => r.platform === 'youtube')
  // EVERY PLATFORM THAT SHARES RESULTS (lib/reach-pulse RESULTS_FROM). Each
  // reads what that platform gives MVP's connection, and its baseline is its
  // own, so a Facebook reaction count never shares a median with IG reach.
  const fbRows = rows.filter(r => r.platform === 'facebook')
  const pinRows = rows.filter(r => r.platform === 'pinterest')
  const bskyRows = rows.filter(r => r.platform === 'bluesky')

  let collected = 0, failed = 0, retried = 0
  // Track (user, platform) pairs so baselines are computed WITHIN a platform —
  // YouTube views (thousands) must never share a median with IG reach (hundreds).
  const touched = new Set<string>()

  // ── Instagram: per-media insights (reach) ──────────────────────────────────
  if (igRows.length) {
    const userIds = [...new Set(igRows.map(r => r.user_id))]
    const tokenByUser = new Map<string, string | null>()
    const { data: integs } = await admin
      .from('integrations').select('user_id,instagram_access_token').in('user_id', userIds)
    for (const it of (integs ?? []) as Array<{ user_id: string; instagram_access_token: string | null }>) {
      tokenByUser.set(it.user_id, (maybeDecrypt(it.instagram_access_token) as string | undefined) || null)
    }
    for (const row of igRows) {
      const token = tokenByUser.get(row.user_id) || null
      if (!token) { const f = await bumpAttempt(admin, row.id, 'This account has no Instagram connection to read it with. Connect Instagram under Setup, Socials.'); f ? failed++ : retried++; continue }
      // WHY A READ FAILED IS KEPT ON THE POST (2026-12-20): Instagram reads
      // failed every day from Dec 15 and all MVP could say was "could not be
      // read". Instagram's own reason now goes in the row's note, and Pulse shows it.
      const read = await readMediaInsights({ mediaId: row.media_id, accessToken: token })
      const ins = read.ok ? read.insights : null
      if (!ins || ins.reach == null) {
        const why = read.ok ? 'Instagram answered without a reach number for this post.' : read.why + (looksLikeDeadToken(read.why) ? ' Reconnect Instagram under Setup, Socials.' : '')
        const f = await bumpAttempt(admin, row.id, why); f ? failed++ : retried++; continue
      }
      await admin.from('reach_samples').update({
        reach: ins.reach, plays: ins.plays, likes: ins.likes, comments: ins.comments,
        saves: ins.saves, shares: ins.shares, platform: 'instagram',
        status: 'collected', fetched_at: new Date().toISOString(),
      }).eq('id', row.id)
      collected++
      touched.add(`${row.user_id}:instagram`)
    }
  }

  // ── YouTube: public view counts (the reach proxy for Shorts) ────────────────
  if (ytRows.length) {
    const apiKey = process.env.YOUTUBE_API_KEY
    if (!apiKey) {
      for (const row of ytRows) { await bumpAttempt(admin, row.id); retried++ }
    } else {
      const yt = createYouTubeService(apiKey)
      let views: Record<string, number> = {}
      // A LOOKUP THAT THREW IS NOT A MISSING VIDEO. This runs at 06:45 UTC,
      // late in the Pacific day when the shared allowance is most often gone,
      // and a refusal
      // used to cost every row an attempt until it was marked failed for
      // good. Now the rows wait for tomorrow's run untouched.
      let unanswered = false
      try { views = await yt.getViewCounts(ytRows.map(r => r.media_id)) } catch { unanswered = true }
      for (const row of ytRows) {
        if (unanswered) { retried++; continue }
        const v = views[row.media_id]
        if (v == null) { const f = await bumpAttempt(admin, row.id); f ? failed++ : retried++; continue }
        await admin.from('reach_samples').update({
          reach: v, plays: v, status: 'collected', fetched_at: new Date().toISOString(),
        }).eq('id', row.id)
        collected++
        touched.add(`${row.user_id}:youtube`)
      }
    }
  }

  // ── Facebook: reactions, comments and shares (pages_read_engagement) ──────
  // Reach needs read_insights, which MVP's Facebook connection does not ask
  // for, so a post's engagement is its measure, against the Page's own median.
  if (fbRows.length) {
    const users = [...new Set(fbRows.map(r => r.user_id))]
    const tokens = new Map<string, Array<{ page: string | null; token: string }>>()
    const { data: accts } = await admin.from('social_accounts').select('user_id,external_id,access_token').eq('platform', 'facebook').in('user_id', users)
    for (const a of (accts ?? []) as Array<{ user_id: string; external_id: string | null; access_token: string | null }>) {
      const t = (maybeDecrypt(a.access_token) as string | undefined) || ''
      if (t) tokens.set(a.user_id, [...(tokens.get(a.user_id) || []), { page: a.external_id, token: t }])
    }
    const { data: fbInt } = await admin.from('integrations').select('user_id,facebook_page_id,facebook_page_access_token').in('user_id', users)
    for (const it of (fbInt ?? []) as Array<{ user_id: string; facebook_page_id: string | null; facebook_page_access_token: string | null }>) {
      const t = (maybeDecrypt(it.facebook_page_access_token) as string | undefined) || ''
      if (t) tokens.set(it.user_id, [...(tokens.get(it.user_id) || []), { page: it.facebook_page_id, token: t }])
    }
    for (const row of fbRows) {
      const page = row.media_id.includes('_') ? row.media_id.split('_')[0] : null
      const list = (tokens.get(row.user_id) || []).sort((a, b) => Number(b.page === page) - Number(a.page === page)).slice(0, 3)
      let got: { likes: number; comments: number; shares: number } | null = null
      for (const t of list) { got = await facebookEngagement(row.media_id, t.token); if (got) break }
      if (!got) { const f = await bumpAttempt(admin, row.id); f ? failed++ : retried++; continue }
      const total = got.likes + got.comments + got.shares
      await admin.from('reach_samples').update({
        reach: total, likes: got.likes, comments: got.comments, shares: got.shares,
        status: 'collected', fetched_at: new Date().toISOString(),
      }).eq('id', row.id)
      collected++
      touched.add(`${row.user_id}:facebook`)
    }
  }

  // ── Pinterest: impressions, saves, clicks (pins:read) ──────────────────────
  if (pinRows.length) {
    const users = [...new Set(pinRows.map(r => r.user_id))]
    const tok = new Map<string, string>()
    const { data: pInt } = await admin.from('integrations').select('user_id,pinterest_access_token').in('user_id', users)
    for (const it of (pInt ?? []) as Array<{ user_id: string; pinterest_access_token: string | null }>) {
      const t = (maybeDecrypt(it.pinterest_access_token) as string | undefined) || ''
      if (t) tok.set(it.user_id, t)
    }
    for (const row of pinRows) {
      const t = tok.get(row.user_id)
      const got = t ? await pinterestAnalytics(row.media_id, t, row.posted_at) : null
      if (!got || got.impressions == null) { const f = await bumpAttempt(admin, row.id); f ? failed++ : retried++; continue }
      await admin.from('reach_samples').update({
        reach: got.impressions, plays: got.impressions, saves: got.saves, likes: got.clicks,
        status: 'collected', fetched_at: new Date().toISOString(),
      }).eq('id', row.id)
      collected++
      touched.add(`${row.user_id}:pinterest`)
    }
  }

  // ── Bluesky: likes, reposts, replies, quotes (public, no sign-in) ──────────
  if (bskyRows.length) {
    for (let i = 0; i < bskyRows.length; i += 25) {
      const part = bskyRows.slice(i, i + 25)
      const counts = await blueskyCounts(part.map(r => r.media_id))
      for (const row of part) {
        const c = counts?.get(row.media_id)
        if (!c) { const f = await bumpAttempt(admin, row.id); f ? failed++ : retried++; continue }
        await admin.from('reach_samples').update({
          reach: c.likes + c.reposts * 2 + c.replies + c.quotes, likes: c.likes, comments: c.replies, shares: c.reposts + c.quotes,
          status: 'collected', fetched_at: new Date().toISOString(),
        }).eq('id', row.id)
        collected++
        touched.add(`${row.user_id}:bluesky`)
      }
    }
  }

  // Baselines: median reach PER (user, platform), lift stamped within platform,
  // only on rows that don't have a lift yet (existing lifts stay stable).
  for (const key of touched) {
    const [uid, platform] = key.split(':')
    const { data: coll } = await admin
      .from('reach_samples')
      .select('id,reach,lift')
      .eq('user_id', uid)
      .eq('platform', platform)
      .eq('status', 'collected')
      .not('reach', 'is', null)
    const all = (coll ?? []) as Array<{ id: string; reach: number; lift: number | null }>
    const med = median(all.map(r => r.reach))
    if (!med || med <= 0) continue
    const missing = all.filter(r => r.lift == null)
    const CONC = 10
    for (let i = 0; i < missing.length; i += CONC) {
      await Promise.all(missing.slice(i, i + CONC).map(r =>
        admin.from('reach_samples').update({ account_median_reach: med, lift: r.reach / med }).eq('id', r.id),
      ))
    }
  }

  const users = new Set([...touched].map(k => k.split(':')[0])).size
  return NextResponse.json({ ok: true, collected, failed, retried, users })
}

/** attempts++ ; mark 'failed' once we hit the ceiling. Returns true if it flipped to failed. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function bumpAttempt(admin: any, id: string, why?: string): Promise<boolean> {
  const { data } = await admin.from('reach_samples').select('attempts').eq('id', id).maybeSingle()
  const attempts = ((data?.attempts as number | undefined) ?? 0) + 1
  const failed = attempts >= MAX_ATTEMPTS
  const change = { attempts, ...(failed ? { status: 'failed' } : {}) }
  // The reason this read failed, in the platform's own words, when known.
  const { error } = await admin.from('reach_samples').update(why ? { ...change, note: why } : change).eq('id', id)
  // Before migration 434 there is no note column: the attempt still counts.
  if (error && why) await admin.from('reach_samples').update(change).eq('id', id)
  return failed
}

/** A Facebook post's reactions, comments and shares; a Reel (a video) has
 *  likes and comments. Null when Facebook does not answer for this token. */
async function facebookEngagement(id: string, token: string): Promise<{ likes: number; comments: number; shares: number } | null> {
  const get = async (fields: string) => {
    try {
      const r = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(id)}?fields=${fields}&access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(15_000) })
      if (!r.ok) return null
      return await r.json() as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    } catch { return null }
  }
  const post = await get('reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0),shares')
  if (post && (post.reactions || post.comments)) {
    return { likes: Number(post.reactions?.summary?.total_count) || 0, comments: Number(post.comments?.summary?.total_count) || 0, shares: Number(post.shares?.count) || 0 }
  }
  const video = await get('likes.summary(true).limit(0),comments.summary(true).limit(0)')
  if (video && (video.likes || video.comments)) {
    return { likes: Number(video.likes?.summary?.total_count) || 0, comments: Number(video.comments?.summary?.total_count) || 0, shares: 0 }
  }
  return null
}

/** A pin's impressions, saves and clicks since it was posted. */
async function pinterestAnalytics(pinId: string, token: string, postedAt: string | null): Promise<{ impressions: number | null; saves: number; clicks: number } | null> {
  const day = (t: number) => new Date(t).toISOString().slice(0, 10)
  const start = Math.max(Date.parse(postedAt || '') || Date.now() - 30 * 86_400_000, Date.now() - 89 * 86_400_000)
  try {
    const r = await fetch(`https://api.pinterest.com/v5/pins/${encodeURIComponent(pinId)}/analytics?start_date=${day(start)}&end_date=${day(Date.now())}&metric_types=IMPRESSION,SAVE,PIN_CLICK`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) })
    if (!r.ok) return null
    const j = await r.json() as { all?: { summary_metrics?: Record<string, number> } }
    const m = j.all?.summary_metrics
    if (!m) return null
    return { impressions: typeof m.IMPRESSION === 'number' ? m.IMPRESSION : null, saves: Number(m.SAVE) || 0, clicks: Number(m.PIN_CLICK) || 0 }
  } catch { return null }
}

/** Public counts for up to 25 Bluesky posts by their at:// address. */
async function blueskyCounts(uris: string[]): Promise<Map<string, { likes: number; reposts: number; replies: number; quotes: number }> | null> {
  try {
    const q = uris.map(u => `uris=${encodeURIComponent(u)}`).join('&')
    const r = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts?${q}`, { signal: AbortSignal.timeout(15_000) })
    if (!r.ok) return null
    const j = await r.json() as { posts?: Array<{ uri: string; likeCount?: number; repostCount?: number; replyCount?: number; quoteCount?: number }> }
    return new Map((j.posts || []).map(p => [p.uri, { likes: p.likeCount || 0, reposts: p.repostCount || 0, replies: p.replyCount || 0, quotes: p.quoteCount || 0 }]))
  } catch { return null }
}
