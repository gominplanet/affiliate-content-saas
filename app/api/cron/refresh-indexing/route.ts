/**
 * GET /api/cron/refresh-indexing
 *
 * Daily sweep that refreshes Google Search Console URL Inspection status for
 * every connected user's published posts. Runs without anyone opening the SEO
 * page — so the "Not indexed" worklist stays current and the dashboard always
 * reflects reality.
 *
 * Strategy per user:
 *   - Skip users without GSC connected (no token / no gsc_property).
 *   - Build a candidate list of published posts that are missing a cache row,
 *     stale (>STALE_MS), or known not-yet-indexed. Sort oldest-checked first
 *     so the longest-stale posts get refreshed first; not-yet-indexed posts
 *     ride at the front of that queue (they're the worklist).
 *   - Inspect up to PER_USER_QUOTA URLs per user (well under GSC's 600/day
 *     per-property quota, and keeps the per-tick wall-clock bounded).
 *   - Upsert ONLY the indexing fields on post_seo — performance metrics
 *     (clicks/impressions) are filled by /api/seo/overview on user load.
 *
 * Auth: Vercel cron sends Authorization: Bearer ${CRON_SECRET}. Any request
 * without a matching header is rejected.
 *
 * Schedule (vercel.json): daily — see crons section.
 */
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getValidGscToken, inspectUrl } from '@/lib/gsc'
import { listSites } from '@/lib/wordpress-sites'

export const maxDuration = 300

// Per-user inspection budget. GSC allows 600 URL inspections/day per property,
// and most users have well under 50 posts — this leaves plenty of headroom for
// the overview route's on-demand refreshes throughout the day.
const PER_USER_QUOTA = 50
const STALE_MS = 24 * 60 * 60 * 1000

export async function GET(request: Request) {
  if (!process.env.CRON_SECRET || request.headers.get('Authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const supabase = createAdminClient()
  // TIME KEPT BACK FOR THE SAVE. 200 users in waves of six, each up to fifty
  // serial inspections, runs well past 300 seconds, and a user's results were
  // only written after their last inspection: a run killed mid-wave spent the
  // GSC quota on every in-flight user and saved none of it.
  const started = Date.now()
  const left = () => maxDuration * 1000 - 20_000 - (Date.now() - started)
  let deferredUsers = 0

  // Users with GSC connected AND WordPress wired (we need wp_url to build the
  // canonical post URL).
  // PAGED AND IN A FIXED ORDER (overnight audit, 2026-12-20). One unordered
  // read stopped at 1,000 rows and came back in any order, so the daily
  // rotation below walked a list that changed under it and some members were
  // never checked. Ordered by user_id, read 1,000 at a time.
  const usersRaw: Array<{ user_id: string; gsc_property: string; wordpress_url: string }> = []
  for (let from = 0; from < 20_000; from += 1000) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: page, error: usersErr } = await (supabase as any)
      .from('integrations')
      .select('user_id,gsc_property,wordpress_url')
      .not('gsc_oauth_access_token', 'is', null)
      .not('gsc_property', 'is', null)
      .not('wordpress_url', 'is', null)
      .order('user_id')
      .range(from, from + 999)
    if (usersErr) return NextResponse.json({ ok: false, error: 'Could not read who has Search Console connected.' }, { status: 500 })
    usersRaw.push(...((page ?? []) as typeof usersRaw))
    if (!page || page.length < 1000) break
  }
  const allUsers = usersRaw

  // P2: the old loop was serial + unbounded (~15s/user under maxDuration=300 →
  // ~20 users/tick), so everyone past the first ~20 was silently skipped every
  // day with no rotation. Cap the working set, ROTATE the window by day so the
  // whole base is covered over successive runs (round-robin), and process users
  // with bounded concurrency. Per-post inspection stays serial per user to
  // respect GSC per-property rate limits.
  const MAX_USERS_PER_RUN = 200
  const USER_CONCURRENCY = 6
  const dayIdx = Math.floor(Date.now() / 86_400_000)
  const users = allUsers.length > MAX_USERS_PER_RUN
    ? (() => {
        const offset = (dayIdx * MAX_USERS_PER_RUN) % allUsers.length
        const rotated = allUsers.slice(offset).concat(allUsers.slice(0, offset))
        return rotated.slice(0, MAX_USERS_PER_RUN)
      })()
    : allUsers

  let totalUsers = 0
  let totalInspected = 0
  let totalRefreshed = 0
  const errors: Array<{ userId: string; msg: string }> = []

  const processUser = async (u: { user_id: string; gsc_property: string; wordpress_url: string }) => {
    totalUsers++
    try {
      const token = await getValidGscToken(supabase, u.user_id)
      if (!token) return

      // Multi-site: load this user's connected sites so we can build the
      // right post URL per post. Legacy posts (wordpress_site_id null)
      // fall back to the user's default site / legacy integrations.wp_url.
      // Build a fast id→base lookup so we don't refetch per post.
      const userSites = await listSites(supabase, u.user_id)
      const siteBaseById = new Map<string, string>(
        userSites.map(s => [s.id, s.url.replace(/\/$/, '')]),
      )
      const legacyBase = String(u.wordpress_url).replace(/\/$/, '')
      const defaultSiteBase = (userSites.find(s => s.isDefault)?.url ?? userSites[0]?.url ?? u.wordpress_url).replace(/\/$/, '')

      // Published posts + their existing cache rows.
      // Every post and every cache row, page by page: a creator past 1,000
      // posts had the rest never checked, and their cache rows past 1,000
      // read as "never checked" so the same posts were inspected again.
      const posts: Array<{ id: string; slug: string; wordpress_site_id: string | null }> = []
      for (let from = 0; from < 10_000; from += 1000) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: page } = await (supabase as any)
          .from('blog_posts')
          .select('id,slug,wordpress_site_id')
          .eq('user_id', u.user_id)
          .not('wordpress_post_id', 'is', null)
          .not('slug', 'is', null)
          .order('id')
          .range(from, from + 999)
        posts.push(...((page ?? []) as typeof posts))
        if (!page || page.length < 1000) break
      }
      if (posts.length === 0) return

      const cacheRowsRaw: Array<{ post_id: string; indexed_state: string | null; checked_at: string | null }> = []
      for (let from = 0; from < 10_000; from += 1000) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: page } = await (supabase as any)
          .from('post_seo')
          .select('post_id,indexed_state,checked_at')
          .eq('user_id', u.user_id)
          .order('post_id')
          .range(from, from + 999)
        cacheRowsRaw.push(...((page ?? []) as typeof cacheRowsRaw))
        if (!page || page.length < 1000) break
      }
      const cache = new Map<string, { indexed_state: string | null; checked_at: string | null }>(
        ((cacheRowsRaw ?? []) as Array<{ post_id: string; indexed_state: string | null; checked_at: string | null }>)
          .map(r => [r.post_id, { indexed_state: r.indexed_state, checked_at: r.checked_at }]),
      )

      // Build the candidate list. Each candidate carries its priority key:
      //   - priority 0 = unknown / not-yet-indexed (these are the worklist)
      //   - priority 1 = already indexed (revalidate periodically)
      // Then sort by priority asc, then by `age` desc so the oldest stale rows
      // surface first within each tier.
      const candidates = posts.map(p => {
        const c = cache.get(p.id)
        const checked = c?.checked_at ? new Date(c.checked_at).getTime() : 0
        const age = checked ? Date.now() - checked : Number.POSITIVE_INFINITY
        const priority = c?.indexed_state === 'indexed' ? 1 : 0
        // Multi-site URL build: prefer the post's specific site's base, then
        // the user's default site, then the legacy integrations.wordpress_url.
        const wpBase = p.wordpress_site_id
          ? (siteBaseById.get(p.wordpress_site_id) ?? defaultSiteBase ?? legacyBase)
          : (defaultSiteBase || legacyBase)
        return { post: p, age, priority, url: `${wpBase}/${p.slug}` }
      })
      .filter(c => c.age > STALE_MS) // anything inspected within 24h stays fresh
      .sort((a, b) => a.priority - b.priority || b.age - a.age)
      .slice(0, PER_USER_QUOTA)

      if (candidates.length === 0) return

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const toUpsert: any[] = []
      for (const c of candidates) {
        if (left() < 15_000) break // save what this user has so far
        totalInspected++
        const ins = await inspectUrl(token, u.gsc_property, c.url)
        if (!ins) continue
        const oldState = cache.get(c.post.id)?.indexed_state || null
        const newState = ins.indexed ? 'indexed' : 'not_indexed'
        // Track de-indexing events: stamp dropped_at when a previously-indexed
        // post falls out of the index, and clear it when it comes back. Omitted
        // from the payload when there's no flip, so existing dropped_at values
        // are preserved untouched (PostgREST only updates fields you send).
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const row: any = {
          post_id: c.post.id,
          user_id: u.user_id,
          url: c.url,
          indexed_state: newState,
          coverage_state: ins.coverageState,
          last_crawl: ins.lastCrawl,
          checked_at: new Date().toISOString(),
        }
        if (oldState === 'indexed' && newState === 'not_indexed') {
          row.dropped_at = new Date().toISOString()
        } else if (newState === 'indexed') {
          row.dropped_at = null
        }
        toUpsert.push(row)
      }

      if (toUpsert.length) {
        // Upsert touches ONLY the indexing fields — performance metrics
        // (seo_score, clicks, impressions, top_queries) are left intact for
        // the overview route to refresh on user load.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await supabase.from('post_seo').upsert(toUpsert, { onConflict: 'post_id' })
        totalRefreshed += toUpsert.length
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      errors.push({ userId: u.user_id, msg })
      console.warn('[cron/refresh-indexing] user failed:', u.user_id, msg)
    }
  }

  // Bounded-concurrency fan-out across users (per-post work stays serial inside).
  for (let i = 0; i < users.length; i += USER_CONCURRENCY) {
    if (left() < 60_000) { deferredUsers = users.length - i; break }
    await Promise.all(users.slice(i, i + USER_CONCURRENCY).map(processUser))
  }

  return NextResponse.json({
    ok: true,
    users: totalUsers,
    totalEligible: allUsers.length,
    inspected: totalInspected,
    refreshed: totalRefreshed,
    deferredUsers,
    ...(errors.length ? { errors } : {}),
  })
}
