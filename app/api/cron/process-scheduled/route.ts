/**
 * GET /api/cron/process-scheduled
 *
 * Vercel cron worker. Fires on the schedule in vercel.json (every minute).
 * Picks up due scheduled_posts rows, publishes them to the target platform,
 * and updates status to 'completed' or 'failed'.
 *
 * Auth: Vercel cron requests carry `Authorization: Bearer ${CRON_SECRET}`.
 * Set CRON_SECRET in Vercel env vars to any random string. Any request
 * without a matching header is rejected.
 *
 * No retries in v1 — a failed publish is marked 'failed' with the error
 * message and stops. Users can re-schedule from the UI if they want.
 *
 * Concurrency safety: we issue an atomic UPDATE that claims pending+due
 * rows to status='processing' in one DB round-trip. Two cron invocations
 * racing for the same row → one wins, the other sees an empty result.
 */

import { trackPost } from '@/lib/reach-pulse'
import { IgTooSoonError, igDueNow } from '@/lib/ig-pace'
import { PostNotLiveError, notLiveOutcome } from '@/lib/social-waits-for-post'
import { checkPageLinkPost, recordPageLinkPost } from '@/lib/facebook-link-budget'
import { queueForGroup } from '@/lib/facebook-queue'
import { QUEUED_NOTE } from '@/lib/facebook-queue-words'
import { landsOnAmazon } from '@/lib/amazon-destination'
import { blogPinLink } from '@/lib/pin-product-link'
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createSession as createBlueskySession, createPost as createBlueskyPost } from '@/services/bluesky'
import { createTweet, refreshAccessToken as refreshTwitterToken } from '@/services/twitter'
import { resolveXMedia, rememberXScopes } from '@/lib/x-media'
import { checkXPostCap, xCapMessage } from '@/lib/x-cap'
import { postToXWithOneRetry, xPostKey, XPostError, xFailedAttempts, xDroppedMessage, X_ATTEMPTS_PER_POST } from '@/lib/x-retry'
import { ThreadsService } from '@/services/threads'
import { recordSocialPermalink } from '@/lib/social-permalink'
import { socialPermalink } from '@/lib/brand-recap'
import { createFacebookService, isUnconfirmedFacebookPost } from '@/services/facebook'
import { chooseFacebookAttachment, parseFacebookMediaChoice, type FacebookMediaChoice } from '@/lib/facebook-attachment'
import { createLinkedInService } from '@/services/linkedin'
import { fetchOgImage, stripLinkPlaceholders } from '@/lib/og-image'
import { sendPhoto, sendMessage, escapeMarkdownV2 } from '@/services/telegram'
import { capSocialText, SOCIAL_LIMITS } from '@/lib/social-cap'
import { decryptIntegrationRow, encryptIntegrationWrite } from '@/lib/integration-secrets'
import { scrubBanned } from '@/lib/scrub'
import { maybeDecrypt } from '@/lib/secrets'
import { getDeadChannels, shouldSkipChannel, autoSkipMessage, LINK_LIMIT_PREFIX, type DeadChannel } from '@/lib/channel-health'
import { createWordPressService } from '@/services/wordpress'
import { getWordPressCredentials, isSitePaused } from '@/lib/wordpress-sites'
import { normalizeTier } from '@/lib/tier'
import { isPlainPermalink } from '@/lib/clean-permalink'
import { pingIndexNowForUrl } from '@/lib/seo-on-publish'
import { healMissedSchedules } from '@/lib/missed-schedule-heal'
import { publishTikTokForTarget, type TikTokScheduleOptions } from '@/lib/tiktok-publish'
import { publishInstagramForTarget, type IgMode } from '@/lib/instagram-publish'
import { publishPinForPost } from '@/lib/pin-publish'
import { resolveBestThumbnail } from '@/lib/youtube-frames'
import { resolvePostAffiliateLink } from '@/lib/ig-dm'
import { getLinkStyle } from '@/lib/link-cloak'
import { postProductAsin } from '@/lib/post-product-link'
import { ensureAffiliateShareLink } from '@/lib/blog-share-url'
import { channelShareUrl } from '@/lib/channel-share-url'
import { parseLinkPrefs, linkPrefFor, composeCaption, primaryCardUrl, youtubeWatchUrl, isAmazonLink, shortPostLinks, xLinkTail, threadsLinkLines } from '@/lib/social-link-mode'
import { stripBlogLinks, oneDisclosure, alreadyDiscloses } from '@/lib/social-caption-clean'
import { buildPinAssets, composePinDescription } from '@/lib/pin-assets'
import { isDesignedPin, describePinDowngrade, pinDesignTag } from '@/lib/pin-design-outcome'
import { getAccountHeadlineStyle } from '@/lib/thumbnail-style'
import { ensureDisclaimer, rememberLinkDestination } from '@/lib/social-disclaimer'
import { blogPinCapBlock, recordBlogPin } from '@/lib/blog-pin-cap'

// Vercel cron functions run with a generous timeout but we still want
// to cap the per-tick work — if the batch is huge we'll catch the
// stragglers on the next minute.
const MAX_PER_TICK = 25
// 240, not 60. An Instagram Reel or TikTok takes 30 seconds to two minutes
// to process on their side, and the function was killed mid-wait: the row
// was reclaimed, failed, and sometimes posted twice. Kept under the five
// minute stuck-row reclaim so a live run is never reclaimed under itself.
export const maxDuration = 240

// Disclaimer used by Threads + Telegram + Facebook so the body the user
// edited stays clean and we append ours at publish time.

// Long-form disclaimer guarantee (LinkedIn, Telegram) — see lib/social-disclaimer.
// Short-form (X, Bluesky) carry the blog link; the full disclosure lives on the
// destination post.

interface ScheduledRow {
  id: string
  user_id: string
  blog_post_id: string
  /** 'social' = a social push to a specific platform. 'blog_publish' =
   *  flip the underlying WP post from status=draft to status=publish
   *  (only used by the draft-flip schedule mode; wp-native scheduling
   *  doesn't generate these rows — WP's own cron handles the flip). */
  kind: 'social' | 'blog_publish'
  /** Required when kind='social'; null when kind='blog_publish'. */
  platform: 'facebook' | 'threads' | 'twitter' | 'linkedin' | 'bluesky' | 'telegram' | 'tiktok' | 'instagram' | 'pinterest' | null
  body_text: string
  /** Optional chosen destination (multi-account). Null = use the user's
   *  default / legacy integrations credentials. */
  social_account_id?: string | null
  /** How many times this row has already been requeued after a transient
   *  failure. Bounded by MAX_PUBLISH_RETRIES. */
  retry_count?: number
  /** Pre-rendered Pinterest pin (base64) + its mime, filled by the
   *  prerender-pins cron. When present, the pinterest branch posts this
   *  finished image instead of building one under the fire-time budget. */
  image_data?: string | null
  image_media_type?: string | null
}

// Transient upstream errors (network blips / 5xx / timeouts) shouldn't kill a
// scheduled post — requeue it a bounded number of times instead of marking it
// permanently failed. Mirrors the classifier in blog/generate.
const MAX_PUBLISH_RETRIES = 2
// Meta's own passing faults count too (lib/meta-error): code 1 or 2 (a problem
// on Meta's side) and Threads' 24/4279009 (the post it just prepared not found yet).
const TRANSIENT_RE = /terminated|fetch failed|socket|ECONNRESET|ETIMEDOUT|EAI_AGAIN|aborted|network|timeout|overloaded|rate.?limit|\b429\b|internal server error|\b5\d{2}\b|502|503|504|\bcode [12]\b|code 24\/4279009/i

interface BlogPostRow {
  id: string
  title: string | null
  wordpress_url: string | null
  /** WordPress post id — used by the Pinterest pin to look up the post's
   *  category and route the pin to the matching board. */
  wordpress_post_id?: number | null
  /** The post's own publish time, when it was scheduled. */
  scheduled_for?: string | null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  youtube_videos?: any
}

// A social post waits for its blog post: lib/social-waits-for-post.
/** The post's status on WordPress, or null when it cannot be read (no
 *  credentials, site unreachable): unknown never blocks a post. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function wpPostStatus(admin: any, userId: string, post: { wordpress_post_id?: number | null; wordpress_site_id?: string | null }): Promise<string | null> {
  if (!post.wordpress_post_id) return null
  try {
    const creds = await getWordPressCredentials(admin, userId, post.wordpress_site_id ?? null)
    if (!creds?.wordpress_url || !creds.wordpress_username || !creds.wordpress_app_password) return null
    const wp = createWordPressService(creds.wordpress_url, creds.wordpress_username, creds.wordpress_app_password, creds.wordpress_api_token ?? undefined)
    // At most 20s: a slow site is treated as unknown (never blocks), so one
    // dead blog cannot eat the tick the other rows share.
    let timer: ReturnType<typeof setTimeout> | undefined
    const statuses = await Promise.race([
      wp.getPostStatuses([post.wordpress_post_id]),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), 20_000) }),
    ])
    if (timer) clearTimeout(timer)
    return statuses?.get(post.wordpress_post_id) ?? null
  } catch {
    return null
  }
}

interface IntegrationRow {
  facebook_page_id?: string | null
  facebook_page_access_token?: string | null
  threads_access_token?: string | null
  threads_user_id?: string | null
  twitter_access_token?: string | null
  twitter_refresh_token?: string | null
  // X is the one platform whose expiry column is a timestamptz named
  // twitter_expires_at. The others are `<platform>_token_expiry` epoch ms.
  twitter_expires_at?: string | null
  /** Space-separated scopes X granted (migration 337). Null on every
   *  connection made before we recorded it — lib/x-media treats that as
   *  "unknown" and tries the upload rather than assuming either way. */
  twitter_scopes?: string | null
  linkedin_access_token?: string | null
  linkedin_person_id?: string | null
  bluesky_handle?: string | null
  bluesky_app_password?: string | null
  telegram_bot_token?: string | null
  telegram_channel_id?: string | null
}

export async function GET(request: Request) {
  // Vercel cron auth
  const auth = request.headers.get('authorization') ?? ''
  const secret = process.env.CRON_SECRET
  if (!secret) {
    return NextResponse.json({ error: 'CRON_SECRET not set on server' }, { status: 500 })
  }
  if (auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const admin = createAdminClient()
  const nowIso = new Date().toISOString()

  // 0. Stuck-claim recovery (audit 2026-06-06). Rows stuck in 'processing'
  // for >5 min were claimed by a tick that crashed mid-publish — they
  // block their slot forever unless an admin manually retries. Reclaim them
  // for the current tick, but with an attempt cap (via retry_count) so a
  // publish that hard-crashes the function BEFORE its try/catch every time
  // (e.g. a call that hangs to the 60s ceiling) is terminal-failed instead of
  // re-claimed forever — MAX_PUBLISH_RETRIES only covers the caught-error path.
  // Best-effort: if the RPC isn't live yet (migration 249) the tick still
  // proceeds to the claim below.
  const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error: reclaimErr } = await (admin as any).rpc('reclaim_stuck_scheduled_posts', {
    p_table: 'scheduled_posts',
    p_stuck_before: fiveMinAgo,
    p_max_attempts: MAX_PUBLISH_RETRIES,
  })
  if (reclaimErr) console.error('[cron/process-scheduled] reclaim failed', reclaimErr.message)

  // 1. Atomic claim — flip due+pending rows to 'processing' in one update.
  // Schema-agnostic: we DON'T select `kind` here because that column was
  // added in migration 103 and the cron must keep running on databases
  // where migration 103 hasn't been applied yet. Instead we synthesize
  // kind from `platform`: rows where platform is null are blog_publish
  // (only possible post-migration-103); rows with a platform are social
  // (works on every schema version).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: claimed, error: claimErr } = await (admin as any)
    .from('scheduled_posts')
    .update({ status: 'processing', claimed_at: nowIso, last_attempt_at: nowIso })
    .eq('status', 'pending')
    .lte('scheduled_at', nowIso)
    // NB: image_data/image_media_type (migration 276) are deliberately NOT
    // selected here. They're fetched per-row in the Pinterest branch instead, so
    // a database that hasn't applied 276 yet degrades to "no pre-render fast path"
    // rather than 500-ing this claim query on EVERY tick and halting ALL scheduled
    // posting for everyone (exactly the outage this pattern exists to prevent —
    // same reason `kind`, `options`, `video_id` aren't selected here either).
    .select('id,user_id,blog_post_id,platform,body_text,social_account_id,retry_count,scheduled_at')
    .limit(MAX_PER_TICK)

  if (claimErr) {
    return NextResponse.json({ error: `Claim failed: ${claimErr.message}` }, { status: 500 })
  }

  // claimed comes back with platform typed as `string | null`. Synthesize
  // `kind` based on the platform — rows with platform=null are blog_publish
  // rows (the parent in draft-flip mode), rows with a platform are social
  // pushes. Works whether or not migration 103 has been applied.
  // NEVER ON THE SAME MINUTE (lib/ig-pace): an Instagram post claimed before
  // its own 0 to 30 minute delay is up goes back to waiting, untouched.
  const allClaimed = (claimed ?? []) as Array<Record<string, unknown>>
  const early = allClaimed.filter(r => r.platform === 'instagram' && !igDueNow(String(r.id), r.scheduled_at as string | null, Date.now()))
  if (early.length) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (admin as any).from('scheduled_posts').update({ status: 'pending', claimed_at: null }).in('id', early.map(r => r.id)).eq('status', 'processing')
  }
  const earlyIds = new Set(early.map(r => r.id))
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows: ScheduledRow[] = allClaimed.filter(r => !earlyIds.has(r.id)).map(r => ({
    id: r.id as string,
    user_id: r.user_id as string,
    blog_post_id: r.blog_post_id as string,
    platform: (r.platform as ScheduledRow['platform']) ?? null,
    body_text: (r.body_text as string) ?? '',
    social_account_id: (r.social_account_id as string | null | undefined) ?? null,
    retry_count: (r.retry_count as number | null | undefined) ?? 0,
    // 'rendering' is a claim marker, not a real image — treat it as absent.
    image_data: (r.image_data as string | null | undefined) ?? null,
    image_media_type: (r.image_media_type === 'rendering' ? null : (r.image_media_type as string | null | undefined)) ?? null,
    kind: r.platform == null ? 'blog_publish' : 'social',
  }))
  if (rows.length === 0) {
    // NOTHING DUE IS THE COMMON CASE AND STILL NOT A REASON TO SKIP THE SWEEP.
    // The posts this heals are wp-native: they never created a scheduled_posts
    // row, so `rows` is empty precisely on the ticks where a missed schedule is
    // sitting there unpublished.
    const healed = await healMissedSchedules(admin)
    if (healed.published.length || healed.errors.length) {
      console.warn('[cron/process-scheduled] missed schedules', {
        published: healed.published.length, confirmed: healed.confirmed.length,
        skipped: healed.skipped.length, unreachable: healed.unreachable,
        errors: healed.errors.slice(0, 3),
      })
    }
    return NextResponse.json({ ok: true, processed: 0, missedSchedules: healed.published.length })
  }

  // 1.5 Dead-channel guard.
  //
  // A creator with an expired X token + an unconnected Telegram was failing
  // EVERY scheduled post, every day, silently (39 of 43 weekly failures came
  // from one account). Look up each affected user's dead channels once, then
  // skip those rows instead of hammering a connection we already know is
  // broken. shouldSkipChannel still lets ONE real attempt through per day, so
  // the moment they reconnect publishing resumes on its own. Skipped rows are
  // tagged with AUTO_SKIP_PREFIX so they never count toward the streak that
  // marks a channel dead (otherwise skipping would keep it dead forever).
  const socialUserIds = [...new Set(rows.filter(r => r.platform).map(r => r.user_id))]
  const deadByUser = new Map<string, DeadChannel[]>()
  await Promise.all(socialUserIds.map(async (uid) => {
    // requireConnected: false — the cron pauses NEVER-CONNECTED platforms too
    // (that's most of the failure volume), it just doesn't nag the user about
    // them. The topbar alert uses the default (connected-only).
    deadByUser.set(uid, await getDeadChannels(admin, uid, { requireConnected: false }))
  }))
  const skipRows: ScheduledRow[] = []
  const liveRows: ScheduledRow[] = []
  for (const row of rows) {
    const dead = row.platform
      ? (deadByUser.get(row.user_id) || []).find(d => d.platform === row.platform)
      : undefined
    if (dead && shouldSkipChannel(dead)) skipRows.push(row)
    else liveRows.push(row)
  }
  if (skipRows.length) {
    await Promise.allSettled(skipRows.map(row =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (admin as any)
        .from('scheduled_posts')
        .update({
          status: 'failed',
          error_message: autoSkipMessage(row.platform as string).slice(0, 500),
          updated_at: new Date().toISOString(),
        })
        .eq('id', row.id),
    ))
    console.warn('[cron/process-scheduled] auto-skipped dead channels',
      skipRows.map(r => `${r.user_id.slice(0, 8)}:${r.platform}`))
  }

  // 2. Publish all claimed rows in PARALLEL.
  //
  // Perf (audit 2026-06-02): previously serial. Each publish is
  // 1-4s, so 25 claimed rows could take 100s — past this route's
  // `maxDuration = 60`, dropping the tail silently. They're
  // independent (different blog posts, often different users,
  // different platforms) so parallelism is safe. allSettled means
  // one failure doesn't poison the batch.
  const results = await Promise.allSettled(liveRows.map(async (row): Promise<{ id: string; ok: boolean; error?: string; externalId?: string }> => {
    try {
      const result = await publishOne(admin, row)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await admin
        .from('scheduled_posts')
        .update({
          status: 'completed',
          external_id: result.externalId ?? null,
          // A completed row can still carry a message: the post went out, and
          // something about it is not what was asked for. The column is reused
          // rather than duplicated, and the SURFACES read it by status — red on
          // failed, amber on completed — so "published, no image" never reads
          // as either a clean success or a failure.
          error_message: result.note ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', row.id)
      // PULSE ON EVERY PLATFORM (lib/reach-pulse trackPost): every scheduled
      // social post's tags, quick posts included. Never blocks or fails a post.
      if (row.platform) await trackPost({ userId: row.user_id, platform: row.platform === 'twitter' ? 'x' : row.platform, postId: result.externalId ?? null, caption: row.body_text })
      return { id: row.id, ok: true, externalId: result.externalId }
    } catch (err) {
      // THE BLOG POST IS NOT LIVE YET: nothing was posted. Wait for it, or
      // give up two hours after its time and say why. Not a retry (retry_count
      // stays as it was, so the idempotency guard is untouched).
      if (err instanceof PostNotLiveError) {
        const outcome = notLiveOutcome(err, Date.now())
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (admin as any).from('scheduled_posts').update(outcome.wait
          ? { status: 'pending', scheduled_at: outcome.at.toISOString(), claimed_at: null, error_message: outcome.message, updated_at: new Date().toISOString() }
          : { status: 'failed', error_message: outcome.message.slice(0, 500), updated_at: new Date().toISOString() },
        ).eq('id', row.id)
        return { id: row.id, ok: false, error: outcome.wait ? 'waiting: the blog post is not live yet' : outcome.message }
      }
      // TOO SOON AFTER THE ACCOUNT'S LAST INSTAGRAM POST (lib/ig-pace): moved
      // to just after the gap, a few minutes of chance on top, and said. Not
      // a retry and not a failure: nothing was posted.
      if (err instanceof IgTooSoonError) {
        const at = new Date(err.waitUntil + 60_000 + Math.round(Math.random() * 5 * 60_000))
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (admin as any).from('scheduled_posts').update({
          status: 'pending', scheduled_at: at.toISOString(), updated_at: new Date().toISOString(),
          error_message: `Waiting: moved to ${at.toISOString().slice(11, 16)} UTC, so it goes at least 15 minutes after this account's last Instagram post.`,
        }).eq('id', row.id)
        return { id: row.id, ok: false, error: 'moved: too soon after the last Instagram post' }
      }
      const rawMsg = err instanceof Error ? err.message : String(err)
      // Scrub sensitive substrings before persisting to DB. Provider
      // error bodies (LinkedIn, Twitter, etc.) routinely echo Bearer
      // tokens, basic-auth headers, and access_token= params back in
      // their response payloads. We persist a sanitized version so the
      // admin dashboard + notification bell don't leak secrets across
      // tenants. Audit fix 2026-06-06.
      const msg = rawMsg
        .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [REDACTED]')
        .replace(/Basic\s+[A-Za-z0-9+/=]+/gi, 'Basic [REDACTED]')
        .replace(/access_token=[^&\s"]+/gi, 'access_token=[REDACTED]')
        .replace(/refresh_token=[^&\s"]+/gi, 'refresh_token=[REDACTED]')
        .replace(/"access_token"\s*:\s*"[^"]+"/gi, '"access_token":"[REDACTED]"')
        .replace(/"refresh_token"\s*:\s*"[^"]+"/gi, '"refresh_token":"[REDACTED]"')
      // Transient upstream blip → requeue (back to 'pending') for the next tick
      // instead of a permanent 'failed', up to MAX_PUBLISH_RETRIES. The idempotency
      // guard in publishOne stops a retry from double-posting if the earlier
      // attempt actually reached the platform. A retried row also doesn't pollute
      // the dead-channel streak (it never lands as 'failed').
      const attempts = (row.retry_count ?? 0)
      const isTransient = TRANSIENT_RE.test(rawMsg)
      // An X post that reached X has had its one re-attempt already
      // (lib/x-retry); requeueing it would be a third paid request.
      const xAlreadyRetried = err instanceof XPostError && (err.sent || err.dropped)
      if (isTransient && attempts < MAX_PUBLISH_RETRIES && !xAlreadyRetried) {
        console.warn('[cron/process-scheduled] transient publish error — requeueing', { id: row.id, platform: row.platform, attempt: attempts + 1, error: msg })
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (admin as any)
          .from('scheduled_posts')
          .update({ status: 'pending', retry_count: attempts + 1, error_message: msg.slice(0, 500), updated_at: new Date().toISOString() })
          .eq('id', row.id)
        return { id: row.id, ok: false, error: `retry ${attempts + 1}/${MAX_PUBLISH_RETRIES}: ${msg}` }
      }
      console.error('[cron/process-scheduled] publish failed', { id: row.id, platform: row.platform, error: msg })
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await admin
        .from('scheduled_posts')
        .update({
          status: 'failed',
          error_message: msg.slice(0, 500),
          updated_at: new Date().toISOString(),
        })
        .eq('id', row.id)
      return { id: row.id, ok: false, error: msg }
    }
  }))

  // Promise.allSettled never rejects, so we just unwrap the values.
  const flatResults = results.map(r => r.status === 'fulfilled' ? r.value : { id: 'unknown', ok: false, error: 'fulfilment failed' })

  // The same sweep on a busy tick. WordPress missing a schedule has nothing to
  // do with how many social rows were due, so it cannot be conditional on them.
  const healed = await healMissedSchedules(admin)
  if (healed.published.length || healed.errors.length) {
    console.warn('[cron/process-scheduled] missed schedules', {
      published: healed.published.length, confirmed: healed.confirmed.length,
      skipped: healed.skipped.length, unreachable: healed.unreachable,
      errors: healed.errors.slice(0, 3),
    })
  }

  return NextResponse.json({
    ok: true, processed: rows.length, results: flatResults,
    missedSchedules: healed.published.length,
  })
}

/**
 * Per-row dispatch. kind='blog_publish' goes to flipBlogPostToPublished
 * (PATCHes WP from draft to publish); kind='social' goes to the existing
 * per-platform publishOne.
 */
/** First http(s) URL in a string, or null. Used to recover the blog link from
 *  a scheduled social caption when the underlying blog_posts row is gone. */
function firstUrlIn(text: string | null | undefined): string | null {
  if (!text) return null
  const m = text.match(/https?:\/\/[^\s)]+/i)
  return m ? m[0].replace(/[.,]+$/, '') : null
}

async function publishOne(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  row: ScheduledRow,
  // `note` is a post that WENT OUT but is not quite what was asked for — an X
  // post whose image could not be attached. It rides alongside externalId
  // rather than being thrown, because throwing would mark a live post failed.
): Promise<{ externalId?: string; note?: string }> {
  if (row.kind === 'blog_publish') {
    return flipBlogPostToPublished(admin, row)
  }
  // Social path — platform is guaranteed non-null by the kind ↔ platform
  // DB check constraint (migration 103), but TS can't see that, so
  // narrow here for the exhaustive switch below.
  // Scrub ONCE here rather than per-platform. Every immediate publish route
  // wraps its body in scrubBanned, but this cron never did — so "Publish"
  // stripped banned words and "Schedule for later" shipped them verbatim,
  // including ones we forbid outright. Facebook, Threads and X were the live
  // cases; LinkedIn/Telegram/Bluesky happened to be clean because their
  // dry-runs pre-scrub. Doing it at the single entry point means a platform
  // added later can't quietly miss it. scrubBanned is idempotent, so the
  // already-clean platforms are unaffected.
  //
  // Must sit ABOVE the platform guard: reassigning `row` after it would reset
  // TS's non-null narrowing and break the exhaustive `never` check below.
  row = { ...row, body_text: scrubBanned(row.body_text) }

  if (!row.platform) {
    throw new Error(`scheduled_posts row ${row.id}: kind=social but platform is null (DB invariant broken)`)
  }

  // Vertical video posts (TikTok / Instagram Reels) resolve the 9:16 render from
  // blog_post_id and Direct-Post via the shared publishers — they don't need the
  // text-social WP-URL + integration path below. Per-platform settings live in
  // `options` (migration 137); fetched here so the main claim query stays
  // schema-safe on DBs that predate the column.
  if (row.platform === 'tiktok' || row.platform === 'instagram') {
    let options: Record<string, unknown> = {}
    let videoId: string | null = null
    try {
      // options + video_id added in migrations 137/138 — fetched here (not in the
      // main claim) so the cron keeps running on DBs that predate them. These
      // rows can only exist post-migration anyway.
      const { data: optRow } = await admin.from('scheduled_posts').select('options,video_id').eq('id', row.id).maybeSingle()
      if (optRow?.options && typeof optRow.options === 'object') options = optRow.options as Record<string, unknown>
      videoId = (optRow?.video_id as string | null) ?? null
    } catch { /* columns absent on an old DB — these rows can't exist there */ }
    const target = { blogPostId: row.blog_post_id || null, videoId }
    if (row.platform === 'tiktok') {
      const tkOpts: TikTokScheduleOptions = {
        privacyLevel: (options.privacyLevel as TikTokScheduleOptions['privacyLevel']) || 'SELF_ONLY',
        disableComment: !!options.disableComment,
        disableDuet: !!options.disableDuet,
        disableStitch: !!options.disableStitch,
        brandContentToggle: !!options.brandContentToggle,
        brandOrganicToggle: !!options.brandOrganicToggle,
      }
      const { publishId } = await publishTikTokForTarget(admin, row.user_id, target, row.body_text, tkOpts)
      return { externalId: publishId }
    }
    const r = await publishInstagramForTarget(admin, row.user_id, target, row.body_text, (options.mode as IgMode) || 'reel')
    return { externalId: r.reelId || r.storyId || undefined }
  }

  // Pull the blog post + integration creds
  const [postRes, intRes] = await Promise.all([
    admin
      .from('blog_posts')
      .select('id,user_id,title,wordpress_url,wordpress_post_id,wordpress_site_id,scheduled_for,geniuslink_code,geniuslink_blog_url,geniuslink_channel_urls,content,twitter_post_id,threads_post_id,linkedin_post_id,facebook_post_id,bluesky_post_uri,pinterest_pin_id,telegram_message_id,youtube_videos(thumbnail_url,blog_thumbnail_url,youtube_video_id)')
      .eq('id', row.blog_post_id)
      .single(),
    admin
      .from('integrations')
      .select('*')
      .eq('user_id', row.user_id)
      .single(),
  ])

  let post: BlogPostRow | null = postRes.data
  // Transparently decrypt every encrypted secret column on the
  // integrations row (2026-06-02 rollout). Downstream code reads
  // tokens via `integration.<field>` as before — they're plaintext
  // now thanks to the wrap.
  const integration: IntegrationRow | null = decryptIntegrationRow(intRes.data)

  // Resilient fallback: the blog_posts row can be gone by the time a social
  // row fires (the post was deleted from the library, or a WP delete left the
  // Supabase row removed while the WordPress post stayed live). The auto-pilot
  // cascade writes the caption as `title\n\nWP_URL`, so the link back to the
  // still-live post survives on the scheduled_posts row itself. Rather than
  // fail every push with a scary "Blog post no longer exists" — which reads as
  // "your post vanished" when it hasn't — recover the URL from the caption and
  // synthesize a minimal post so the text/link platforms still publish. Only
  // when we genuinely can't recover a URL do we give up (with a clearer why).
  if (!post) {
    const recoveredUrl = firstUrlIn(row.body_text)
    console.warn(`[process-scheduled] row ${row.id}: blog_posts ${row.blog_post_id} not found (deleted?) — ${recoveredUrl ? 'recovering URL from caption and continuing' : 'no URL in caption, cannot recover'}`)
    if (!recoveredUrl) {
      throw new Error('The original post was removed before this social push could publish')
    }
    post = {
      id: row.blog_post_id,
      // Caption is `title\n\nURL`; the text before the URL is the title.
      title: row.body_text.split(recoveredUrl)[0].trim() || null,
      wordpress_url: recoveredUrl,
      wordpress_post_id: null,
      youtube_videos: null,
    }
  }

  if (!integration) throw new Error('User has no integrations row')
  if (!post.wordpress_url) {
    throw new Error('Blog post has no published URL')
  }

  // Idempotency guard: if this post already carries this platform's external id,
  // a previous run published it and (most likely) the function died before the
  // row was flipped to `completed`, so stuck-recovery re-queued it. Publishing
  // again would post a duplicate. The id column is written ONLY on a successful
  // publish, so its presence means "already posted" — return it and let the row
  // complete cleanly. Closes the common crash-after-publish-before-completed
  // window (audit follow-up #1). TikTok/Instagram handled above (no shared id).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p = post as any
  const existingExternalId: Record<string, unknown> = {
    twitter: p.twitter_post_id,
    threads: p.threads_post_id,
    linkedin: p.linkedin_post_id,
    facebook: p.facebook_post_id,
    bluesky: p.bluesky_post_uri,
    pinterest: p.pinterest_pin_id,
    telegram: p.telegram_message_id,
  }
  // ONLY ON A ROW THAT HAS RUN BEFORE. On a first run the id on the post is
  // from an EARLIER share (re-sharing is a feature, and so is a second
  // Facebook Page), and this marked the new share completed with the old
  // post's id without posting anything.
  //
  // AND ONLY WHEN THE ID CHANGED SINCE THIS ROW FIRST RAN. retry_count also
  // rises on a transient error before anything reached the platform (and on
  // the stuck-row reclaim), so a re-share whose first try failed early was
  // marked completed with last month's id and nothing posted. The id the post
  // carried when this row first ran is kept on the row (options.idBeforeShare);
  // a different id now means this row's earlier run posted (overnight audit,
  // 2026-12-20). A row from before the snapshot existed keeps the old rule.
  const currentExternalId = existingExternalId[row.platform] ?? null
  let shareOpts: Record<string, unknown> = {}
  let hasSnapshot = false
  try {
    const { data: optRow } = await admin.from('scheduled_posts').select('options').eq('id', row.id).maybeSingle()
    if (optRow?.options && typeof optRow.options === 'object') shareOpts = optRow.options as Record<string, unknown>
    hasSnapshot = Object.prototype.hasOwnProperty.call(shareOpts, 'idBeforeShare')
    if (!hasSnapshot && (row.retry_count ?? 0) === 0) {
      await admin.from('scheduled_posts')
        .update({ options: { ...shareOpts, idBeforeShare: currentExternalId == null ? null : String(currentExternalId) } })
        .eq('id', row.id)
    }
  } catch { /* options column absent on an old DB: the old rule applies */ }
  const alreadyPosted = (row.retry_count ?? 0) > 0 && currentExternalId
    ? (hasSnapshot
      ? (String(currentExternalId) !== String(shareOpts.idBeforeShare ?? '') ? currentExternalId : null)
      : currentExternalId)
    : null
  if (alreadyPosted) {
    console.warn(`[process-scheduled] row ${row.id}: ${row.platform} already has external id ${String(alreadyPosted)} — skipping republish (idempotency)`)
    return { externalId: String(alreadyPosted) }
  }

  // THE POST MUST BE LIVE BEFORE A SOCIAL LINKS TO IT (see PostNotLiveError).
  // Only a status WordPress actually reported holds a post back.
  {
    const wpStatus = await wpPostStatus(admin, row.user_id, post as { wordpress_post_id?: number | null; wordpress_site_id?: string | null })
    if (wpStatus && wpStatus !== 'publish') throw new PostNotLiveError(wpStatus, post.scheduled_for ?? null)
  }

  let url = post.wordpress_url ?? ''
  // The address the scheduled text may already carry (often a draft's ?p=123).
  const storedBlogUrl = url

  // Repair an ugly ?p=123 URL before sharing. A post created as a draft or
  // scheduled had its plain permalink captured at create time; once it's live,
  // WordPress reports the real "Post name" URL. If the stored URL is still the
  // ?p= form, fetch the current permalink from WP and persist it so this share
  // (and every future one) uses the clean link. Best-effort — on any failure we
  // fall back to whatever we had.
  if (isPlainPermalink(url) && post.wordpress_post_id) {
    try {
      const siteId = (post as { wordpress_site_id?: string | null }).wordpress_site_id ?? null
      const creds = await getWordPressCredentials(admin, row.user_id, siteId)
      if (creds?.wordpress_url && creds.wordpress_username && creds.wordpress_app_password) {
        const wp = createWordPressService(creds.wordpress_url, creds.wordpress_username, creds.wordpress_app_password, creds.wordpress_api_token ?? undefined)
        const fresh = (await wp.getPostLink(post.wordpress_post_id)).trim()
        if (fresh && !isPlainPermalink(fresh)) {
          url = fresh
          await admin.from('blog_posts').update({ wordpress_url: fresh }).eq('id', post.id)
        }
      }
    } catch { /* keep the stored URL on any failure */ }
  }

  const blogPermalink = url

  // Per-channel Geniuslink attribution: mint (or reuse) a channel-grouped
  // geni.us link for THIS post's blog URL so the Geniuslink dashboard splits
  // clicks by source (MVP-FACEBOOK vs MVP-PINTEREST vs …). row.platform IS the
  // channel. Best-effort — falls back to the plain URL on any hiccup. Pass the
  // freshly-repaired `url` as the destination so we never wrap a stale ?p= link.
  try {
    const chUrl = await channelShareUrl({
      supabase: admin,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      post: { ...(post as any), wordpress_url: url },
      channel: row.platform,
      userId: row.user_id,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      apiKey: (integration as any).geniuslink_api_key,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      apiSecret: (integration as any).geniuslink_api_secret,
    })
    if (chUrl) url = chUrl
  } catch { /* keep the plain url */ }

  // ONE BLOG LINK (lib/social-caption-clean; support, 2026-11-23: "two links to
  // the blog"). The scheduled text often carries the blog link already, by an
  // address that has since changed (?p= to permalink, permalink to geni.us),
  // so an exact-match check let every platform add it a second time. Every
  // link to this post's blog is taken out here; each platform adds one.
  {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const gp = post as any
    const channelUrls = gp.geniuslink_channel_urls && typeof gp.geniuslink_channel_urls === 'object' ? Object.values(gp.geniuslink_channel_urls as Record<string, unknown>).filter((v): v is string => typeof v === 'string') : []
    row.body_text = stripBlogLinks(row.body_text, { urls: [storedBlogUrl, blogPermalink, url, gp.geniuslink_blog_url, ...channelUrls], siteUrls: [storedBlogUrl, blogPermalink] })
  }
  // ONE DISCLOSURE (lib/social-caption-clean oneDisclosure): the creator's own
  // line from Brand, else Amazon's sentence; #ad #sponsored come from the
  // service. It used to be up to three on one post.
  let brandLine: string | null = null
  try {
    const { data: bp } = await admin.from('brand_profiles').select('affiliate_disclaimer').eq('user_id', row.user_id).maybeSingle()
    brandLine = ((bp as { affiliate_disclaimer?: string | null } | null)?.affiliate_disclaimer || '').trim() || null
  } catch { /* no brand line: Amazon's sentence */ }

  // Per-user link prefs (affiliate on/off × content blog/video/none) for FB /
  // LinkedIn / Bluesky, plus the video URL + Amazon-tag flag for disclosure.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const linkPrefs = parseLinkPrefs((integration as any).social_link_modes)
  // The creator's style decides whether a STORED geni.us code is an acceptable
  // destination. It never is for anyone who is not on Geniuslink, and skipping
  // that veto is how an unattended cascade posted geni.us links from a Passport
  // account while the account's own Passport link sat unread in the post body.
  // This runs unattended, so there is nobody to notice the wrong link go out.
  const schedLinkStyle = (await getLinkStyle(admin, row.user_id)).style
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let schedAffiliateLink = resolvePostAffiliateLink(post as any, { linkStyle: schedLinkStyle })
  // Decided BEFORE the cloak below: a wrapped link cannot say where it lands,
  // and Amazon policy 6(w) needs the CTA beside it to make that clear.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const schedAmazonDestination = isAmazonLink(schedAffiliateLink) || !!postProductAsin(post as any) || await landsOnAmazon(row.user_id, schedAffiliateLink)
  // "If a user has a Geniuslink, MVP always uses it." A post generated during a
  // brief Geniuslink outage has no code, so this resolves to the raw Amazon
  // tagged link. When the creator has Geniuslink connected, build one now (in
  // the correct per-site group) and persist the code so every later share reuses
  // it. Best-effort — falls back to the raw tagged link if Geniuslink is down.
  if (schedAffiliateLink) {
    schedAffiliateLink = await ensureAffiliateShareLink(admin, {
      postId: (post as any).id,
      link: schedAffiliateLink,
      title: post.title ?? '',
      // row.user_id, NOT post.user_id. The blog_posts select above did not ask
      // for user_id until 2026-11-23 (it does now, for the scheduled pin's link
      // style in lib/pin-publish), so post.user_id was undefined on every
      // scheduled post published before then. getLinkStyle then read nothing, decided the creator was on
      // 'direct', and skipped the Passport branch entirely — so the one place
      // that could have caught a stale geni.us and re-minted it never ran.
      // The scheduled row always carries the owner, and it is the owner of
      // record for this publish.
      userId: row.user_id,
      apiKey: (integration as any)?.geniuslink_api_key ?? null,
      apiSecret: (integration as any)?.geniuslink_api_secret ?? null,
      siteId: (post as any).wordpress_site_id ?? null,
      siteUrl: (post as any).wordpress_url ?? null,
      // The surface this is going out on, so the Passport link is attributed to
      // Facebook rather than to a generic 'social'. Without it every scheduled
      // post in the account shares one attribution bucket.
      source: row.platform,
    })
  }
  // The share link may be a stored geni.us code minted on another day, which
  // cannot say where it lands. This route knows (schedAmazonDestination), so it
  // says so for the label in front of the link (lib/social-disclaimer).
  if (schedAffiliateLink && schedAmazonDestination) rememberLinkDestination(schedAffiliateLink, 'amazon')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const schedVideoUrl = youtubeWatchUrl((post as any).youtube_videos?.youtube_video_id)

  switch (row.platform) {
    // ─────────────────────────── BLUESKY ──────────────────────────────────
    case 'bluesky': {
      if (!integration.bluesky_handle || !integration.bluesky_app_password) {
        throw new Error('Bluesky not connected')
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let bsImage = (post as any).youtube_videos?.thumbnail_url as string | undefined
      if (!bsImage) bsImage = (await fetchOgImage(url)) || undefined // blog og:image (reliable)
      const session = await createBlueskySession(integration.bluesky_handle, integration.bluesky_app_password)
      const bsPref = linkPrefFor(linkPrefs, 'bluesky')
      const bsCard = primaryCardUrl(bsPref, schedAffiliateLink, url, schedVideoUrl) ?? url
      const bsBody = stripLinkPlaceholders(row.body_text)
      const finalText = `${bsBody}${bsPref.product && schedAffiliateLink ? ' #ad' : ''}\n\n${bsCard}`
      const result = await createBlueskyPost(session, {
        text: finalText, linkUrl: bsCard, linkText: bsCard,
        embed: { url: bsCard, title: post.title ?? '', description: (row.body_text || '').slice(0, 200), imageUrl: bsImage },
      })
      // Persist post URI on the blog row to match the manual flow.
      await admin.from('blog_posts').update({ bluesky_post_uri: result.uri }).eq('id', row.blog_post_id)
      return { externalId: result.uri }
    }

    // ─────────────────────────── TWITTER / X ──────────────────────────────
    case 'twitter': {
      let accessToken = integration.twitter_access_token
      if (!accessToken) throw new Error('X not connected')
      let refreshToken = integration.twitter_refresh_token
      let twScopes = (integration.twitter_scopes as string | null) ?? null

      // Persist a freshly-refreshed token pair (encrypted) so the next tick
      // and any 401-retry reuse it. Returns the new access token.
      const doRefresh = async (): Promise<string> => {
        if (!refreshToken) throw new Error('X needs reconnecting: no refresh token on file.')
        const refreshed = await refreshTwitterToken(refreshToken)
        refreshToken = refreshed.refresh_token ?? refreshToken
        const { error: saveErr } = await admin.from('integrations').update(encryptIntegrationWrite({
          twitter_access_token: refreshed.access_token,
          twitter_refresh_token: refreshToken,
          twitter_expires_at: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
        })).eq('user_id', row.user_id)
        // X rotates refresh tokens: the one we just spent is now dead on their
        // side. If this write fails we've lost the replacement, so every later
        // refresh 400s until the user reconnects — fail loudly rather than post
        // once and break tomorrow.
        if (saveErr) throw new Error(`X renewed its sign-in but MVP could not save it, so X needs reconnecting: ${saveErr.message}`)
        if (refreshed.scope) { twScopes = refreshed.scope; await rememberXScopes(admin, row.user_id, refreshed.scope) }
        return refreshed.access_token
      }

      // Proactive refresh when we KNOW it's expired.
      const expiry = integration.twitter_expires_at ? new Date(integration.twitter_expires_at).getTime() : 0
      if (expiry && Date.now() > expiry - 60_000 && refreshToken) {
        try { accessToken = await doRefresh() }
        catch (e) { throw new Error(`X token refresh failed: ${e instanceof Error ? e.message : String(e)}`) }
      }

      // Monthly X cap and the one-re-attempt rule, checked BEFORE the image
      // upload, which is itself a request to X. The atomic reservation still
      // happens per request inside postToXWithOneRetry.
      const xcap = await checkXPostCap(admin, row.user_id)
      if (xcap.exceeded) throw new Error(xCapMessage(xcap.resetLabel))
      if (await xFailedAttempts(row.user_id, xPostKey('scheduled', row.id)) >= X_ATTEMPTS_PER_POST) {
        throw new XPostError(xDroppedMessage(), false, true)
      }

      // Cap the body so the trailing link always survives — an un-capped
      // `${body} ${url}` on a near-280-char body pushed the tweet over the limit
      // and X rejected the whole scheduled post. Matches the immediate path.
      // THE CREATOR'S LINK CHOICE FOR X (Link settings, 2026-11-23): blog,
      // review video or none, and the affiliate link with its store named.
      const xLinks = shortPostLinks(linkPrefFor(linkPrefs, 'twitter'), { blogUrl: url, videoUrl: schedVideoUrl, affiliateLink: schedAffiliateLink, amazonDestination: schedAmazonDestination })
      const xSuffix = xLinks.length ? ` ${xLinkTail(xLinks)}` : ''
      const finalText = capSocialText(stripLinkPlaceholders(row.body_text), SOCIAL_LIMITS.twitter, xSuffix)
      // The same image Telegram already attaches on this row: the video's
      // thumbnail, or the post's own og:image. Resolved AFTER the cap check
      // above and never allowed to throw, so an unreachable image costs the
      // picture and not the scheduled post.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const xImage = ((post as any).youtube_videos?.blog_thumbnail_url as string | null)
        || ((post as any).youtube_videos?.thumbnail_url as string | null)
        || (await fetchOgImage(url))
        || null
      let xMedia = await resolveXMedia({ accessToken: accessToken!, imageUrl: xImage, grantedScopes: twScopes })
      // ONE RE-ATTEMPT, THEN DROPPED (lib/x-retry). X bills every request, so a
      // scheduled X post gets its first try and a single re-attempt a few
      // seconds later, never more: not the transient requeue below, not a
      // second click. The helper reserves a cap slot per request and refunds a
      // failure. On the re-attempt after a 401 the token is refreshed first and
      // the image re-resolved: a 401 means the token was already dead when the
      // upload ran, so xMedia is a 401 note, not a media id.
      const result = await postToXWithOneRetry({
        supabase: admin, userId: row.user_id, key: xPostKey('scheduled', row.id),
        tweet: async (previous) => {
          if (previous && /\b401\b|unauthorized/i.test(previous) && refreshToken) {
            accessToken = await doRefresh()
            xMedia = await resolveXMedia({ accessToken, imageUrl: xImage, grantedScopes: twScopes })
          }
          return createTweet(accessToken!, finalText, xMedia.mediaIds)
        },
      })
      // Success: the reservation already counted this post (no recordXPost).
      await admin.from('blog_posts').update({ twitter_post_id: result.id }).eq('id', row.blog_post_id)
      await recordSocialPermalink(admin, row.blog_post_id, 'x', socialPermalink.x(result.id))
      return { externalId: result.id, note: xMedia.note ?? undefined }
    }

    // ─────────────────────────── THREADS ──────────────────────────────────
    case 'threads': {
      if (!integration.threads_access_token || !integration.threads_user_id) {
        throw new Error('Threads not connected')
      }
      // Body → blog link → disclaimer, capped to the Threads limit. The link
      // was previously missing entirely (post had no way back to the blog).
      // The creator's link choice for Threads (Link settings, 2026-11-23).
      const thLinks = shortPostLinks(linkPrefFor(linkPrefs, 'threads'), { blogUrl: url, videoUrl: schedVideoUrl, affiliateLink: schedAffiliateLink, amazonDestination: schedAmazonDestination })
      const thAmazon = thLinks.some((l) => l.kind === 'product') && schedAmazonDestination
      const threadsSuffix = `${thLinks.length ? `\n\n${threadsLinkLines(thLinks)}` : ''}${alreadyDiscloses(row.body_text) ? '' : `\n\n${oneDisclosure(brandLine, thAmazon)}`}`
      const fullText = capSocialText(stripLinkPlaceholders(row.body_text), SOCIAL_LIMITS.threads, threadsSuffix)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const imageUrl = (post as any).youtube_videos?.thumbnail_url ?? undefined
      const threads = new ThreadsService(integration.threads_access_token, integration.threads_user_id)
      const result = await threads.createPost(fullText, imageUrl)
      await admin.from('blog_posts').update({ threads_post_id: result.id }).eq('id', row.blog_post_id)
      if (result.permalink) await recordSocialPermalink(admin, row.blog_post_id, 'threads', result.permalink)
      return { externalId: result.id }
    }

    // ─────────────────────────── LINKEDIN ─────────────────────────────────
    case 'linkedin': {
      if (!integration.linkedin_access_token || !integration.linkedin_person_id) {
        throw new Error('LinkedIn not connected')
      }
      // Native IMAGE post (shows the thumbnail) when we can resolve one:
      // video → YouTube thumbnail (joined), else the article's og:image. Scrub
      // any "[link in comments]" placeholder from the stored caption and put the
      // real link in the body (IMAGE posts have no link card).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const liYt = (post as any).youtube_videos?.youtube_video_id
      // resolveBestThumbnail avoids the maxresdefault 404 that non-HD uploads
      // hit — LinkedIn fetches the bytes server-side, so a dead URL breaks the
      // image post (and this runs unattended, so the failure would be silent).
      let liImage = liYt
        ? await resolveBestThumbnail(liYt)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        : ((post as any).youtube_videos?.thumbnail_url || '')
      if (!liImage) liImage = (await fetchOgImage(url)) || ''
      const liPref = linkPrefFor(linkPrefs, 'linkedin')
      const liComposed = composeCaption({
        product: liPref.product, content: liPref.content, writeUp: stripLinkPlaceholders(row.body_text),
        blogUrl: url, videoUrl: schedVideoUrl, affiliateLink: schedAffiliateLink,
        disclosure: oneDisclosure(brandLine, liPref.product && !!schedAffiliateLink && schedAmazonDestination), blogLabel: 'Read the full review',
        amazonDestination: schedAmazonDestination,
      })
      const postText = capSocialText(liComposed, SOCIAL_LIMITS.linkedin)
      const liCardUrl = primaryCardUrl(liPref, schedAffiliateLink, url, schedVideoUrl) ?? url
      const linkedin = createLinkedInService(integration.linkedin_access_token, integration.linkedin_person_id)
      const liArticle = { articleUrl: liCardUrl, articleTitle: post.title ?? '', articleDescription: row.body_text.slice(0, 200) }
      let result: { id: string }
      if (liImage) {
        try {
          result = await linkedin.createImagePost({ text: postText, imageUrl: liImage, title: post.title ?? '', description: row.body_text.slice(0, 200) })
        } catch (imgErr) {
          // Fall back to a text/article post only for image problems. An auth
          // error (expired LinkedIn token) must bubble up so it's classified as
          // 'expired' (reconnect), not silently downgraded to a link post.
          const im = imgErr instanceof Error ? imgErr.message : String(imgErr)
          if (/\b401\b|\b403\b|token|expired|revoked|unauthorized|oauth/i.test(im)) throw imgErr
          result = await linkedin.createPost({ text: postText, ...liArticle })
        }
      } else {
        result = await linkedin.createPost({ text: postText, ...liArticle })
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await admin.from('blog_posts').update({ linkedin_post_id: (result as any).id || null }).eq('id', row.blog_post_id)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const liId = (result as any).id as string | undefined
      if (liId) await recordSocialPermalink(admin, row.blog_post_id, 'linkedin', socialPermalink.linkedin(liId))
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return { externalId: (result as any).id }
    }

    // ─────────────────────────── FACEBOOK ─────────────────────────────────
    case 'facebook': {
      // Resolve the target Page: a chosen social_accounts row (if the
      // schedule carried one) or the legacy default integrations columns.
      let fbPageId = integration.facebook_page_id
      let fbPageToken = integration.facebook_page_access_token
      if (row.social_account_id) {
        const { data: acct } = await admin
          .from('social_accounts')
          .select('external_id,access_token')
          .eq('id', row.social_account_id)
          .eq('user_id', row.user_id)
          .eq('platform', 'facebook')
          .maybeSingle()
        if (acct?.external_id && acct?.access_token) {
          fbPageId = acct.external_id
          // social_accounts.access_token is encrypted at rest too
          // (2026-06-02 rollout). Decrypt before use.
          fbPageToken = maybeDecrypt(acct.access_token)
        }
      }
      if (!fbPageId || !fbPageToken) {
        throw new Error('Facebook not connected')
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ytId = (post as any).youtube_videos?.youtube_video_id
      // resolveBestThumbnail avoids the maxresdefault 404 that made Facebook
      // reject the photo with "Missing or invalid image file".
      const imageUrl: string = ytId
        ? await resolveBestThumbnail(ytId)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        : ((post as any).youtube_videos?.thumbnail_url ?? '')
      // Optional "buy it now" CTA — the same opt-in as immediate publish,
      // persisted on the scheduled row's `options`. When on it LEADS the caption
      // (first line + disclaimer), then the blurb + blog link, then a closing
      // disclaimer — matching the manual endpoint. Only when the post has a link.
      let fbIncludeAffiliate = false
      // Thumbnail or playable video — the same choice the creator made in the
      // preview modal, persisted on the row so an unattended publish attaches
      // what they saw rather than reverting to the default.
      let fbMedia: FacebookMediaChoice = 'thumbnail'
      try {
        const { data: fbOpt } = await admin.from('scheduled_posts').select('options').eq('id', row.id).maybeSingle()
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        fbIncludeAffiliate = !!((fbOpt?.options as any)?.includeAffiliateCta)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        fbMedia = parseFacebookMediaChoice((fbOpt?.options as any)?.media)
      } catch { /* options column absent on an old DB — flag can't exist there */ }
      // "Also add my affiliate link to Facebook" in the Schedule window: saved on
      // the row and, until now, never read. It turns the product link on for
      // this post.
      const fbPrefSaved = linkPrefFor(linkPrefs, 'facebook')
      const fbPref = fbIncludeAffiliate ? { ...fbPrefSaved, product: true } : fbPrefSaved
      const caption = composeCaption({
        product: fbPref.product, content: fbPref.content, writeUp: row.body_text,
        blogUrl: url, videoUrl: schedVideoUrl, affiliateLink: schedAffiliateLink,
        disclosure: oneDisclosure(brandLine, fbPref.product && !!schedAffiliateLink && schedAmazonDestination), blogLabel: 'Read the full post',
        amazonDestination: schedAmazonDestination,
      })
      const fbFallbackLink = primaryCardUrl(fbPref, schedAffiliateLink, url, schedVideoUrl) ?? url
      // GROUP FIRST, EVEN WHEN NOBODY IS HERE (lib/facebook-queue). With a
      // Group saved, the post waits in the creator's Facebook queue instead of
      // going on the Page with the link: only they can press Post in a Group.
      // Said on the row as waiting, never as published or failed.
      {
        const { data: tierRow } = await admin.from('integrations').select('tier').eq('user_id', row.user_id).maybeSingle()
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const title = String((post as any).title || '').slice(0, 300) || null
        const q = await queueForGroup(admin, {
          userId: row.user_id, tier: tierRow?.tier, source: 'scheduled', sourceId: row.blog_post_id ?? row.id, title,
          body: caption, link: fbFallbackLink, imageUrl: imageUrl || null,
        })
        if (q.queued) return { note: QUEUED_NOTE }
        if (q.why === 'no-table') console.warn('[cron/process-scheduled] facebook_queue missing (migration 426): posting on the Page as before')
      }
      // META'S MONTHLY LIMIT ON OUTSIDE LINKS (lib/facebook-link-budget): past
      // it, held back with the reason on the row, never posted with a dead
      // link. The prefix keeps it out of the "Facebook is failing" streak.
      const fbWillAttach = chooseFacebookAttachment({ requested: fbMedia, videoUrl: schedVideoUrl, imageUrl, fallbackLink: fbFallbackLink })
      const fbLinkCheck = await checkPageLinkPost({
        userId: row.user_id, pageId: fbPageId, text: caption,
        link: fbWillAttach.kind === 'photo' && fbWillAttach.imageUrl ? null : (fbWillAttach.link || fbFallbackLink),
      })
      if (!fbLinkCheck.ok) throw new Error(`${LINK_LIMIT_PREFIX} ${fbLinkCheck.error}`)
      const fb = createFacebookService(fbPageToken, fbPageId)
      // Store the PAGE-POST id (a /photos post returns { id: <photo id>,
      // post_id: <PAGEID_POSTID> }; a /feed post returns the page-post id as
      // `id`) so the comment→DM webhook can match this post. Fall back to a
      // link post if the image is unreachable so this unattended job never
      // fails silently.
      const fbAttachment = chooseFacebookAttachment({
        requested: fbMedia, videoUrl: schedVideoUrl, imageUrl, fallbackLink: fbFallbackLink,
      })
      let fbPostId: string
      let fbPostedLink = false
      if (fbAttachment.kind === 'photo' && fbAttachment.imageUrl) {
        try {
          const r = await fb.postPhoto({ imageUrl: fbAttachment.imageUrl, caption })
          fbPostId = (r as { id: string; post_id?: string }).post_id || r.id
        } catch (photoErr) {
          // Only fall back to a link post when the IMAGE is the problem. An
          // auth error (expired/revoked Page token) must bubble up so the
          // dead-channel classifier marks it 'expired' (reconnect) instead of a
          // vague 'failing' — otherwise a link post can quietly mask a dying token.
          const pm = photoErr instanceof Error ? photoErr.message : String(photoErr)
          if (/\b401\b|\b403\b|token|expired|revoked|unauthorized|oauth/i.test(pm)) throw photoErr
          // NO SECOND POST ON AN UNCONFIRMED FIRST. Facebook said OK without a
          // post id: the photo may be up, and a link post would double it.
          if (isUnconfirmedFacebookPost(photoErr)) throw photoErr
          const r = await fb.postLink({ message: caption, link: fbFallbackLink })
          fbPostId = r.id
          fbPostedLink = true
        }
      } else {
        // The video choice lands here: Facebook builds a playable card from the
        // YouTube watch URL.
        const r = await fb.postLink({ message: caption, link: fbAttachment.link || fbFallbackLink })
        fbPostId = r.id
      }
      if (fbLinkCheck.counts || fbPostedLink) await recordPageLinkPost({ userId: row.user_id, pageId: fbPageId, postId: fbPostId, source: 'scheduled' })
      await admin.from('blog_posts').update({ facebook_post_id: fbPostId }).eq('id', row.blog_post_id)
      await recordSocialPermalink(admin, row.blog_post_id, 'facebook', socialPermalink.facebook(fbPostId))
      return { externalId: fbPostId }
    }

    // ─────────────────────────── TELEGRAM ─────────────────────────────────
    case 'telegram': {
      // MVP runs ONE shared bot (env TELEGRAM_BOT_TOKEN) — that's what the
      // connect flow verifies against and what /api/blog/telegram-post posts
      // with. The per-user telegram_bot_token column is a leftover from an
      // older bring-your-own-bot design and is never written by any code path,
      // so requiring it here failed EVERY scheduled Telegram post while the
      // immediate "Post now" button worked fine. Prefer a per-user token if one
      // ever exists, else fall back to the shared bot.
      const tgToken = integration.telegram_bot_token || process.env.TELEGRAM_BOT_TOKEN || ''
      if (!tgToken || !integration.telegram_channel_id) {
        throw new Error('Telegram not connected')
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let imageUrl: string | null = (post as any).youtube_videos?.thumbnail_url ?? null
      if (!imageUrl) imageUrl = (await fetchOgImage(url)) || null
      // The creator's link choice for Telegram (Link settings, 2026-11-23),
      // each link a labelled MarkdownV2 link that names where it goes.
      const tgLinks = shortPostLinks(linkPrefFor(linkPrefs, 'telegram'), { blogUrl: url, videoUrl: schedVideoUrl, affiliateLink: schedAffiliateLink, amazonDestination: schedAmazonDestination })
      const tgAmazon = tgLinks.some((l) => l.kind === 'product') && schedAmazonDestination
      const escapedBody = escapeMarkdownV2(ensureDisclaimer(stripLinkPlaceholders(row.body_text), oneDisclosure(brandLine, tgAmazon)))
      const tgLinkLines = tgLinks.map((l) => `[${escapeMarkdownV2(l.kind === 'blog' ? 'Read the full review on my blog' : l.label)}](${escapeMarkdownV2(l.url)})`).join('\n')
      const finalCaption = tgLinkLines ? `${escapedBody}\n\n${tgLinkLines}` : escapedBody
      const result = imageUrl
        ? await sendPhoto(tgToken, integration.telegram_channel_id, imageUrl, finalCaption)
        : await sendMessage(tgToken, integration.telegram_channel_id, finalCaption)
      await admin
        .from('blog_posts')
        .update({ telegram_message_id: String(result.messageId) })
        .eq('id', row.blog_post_id)
      return { externalId: String(result.messageId) }
    }

    // ─────────────────────────── PINTEREST ────────────────────────────────
    case 'pinterest': {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if (!(integration as any).pinterest_access_token) throw new Error('Pinterest not connected')
      // A blog pin is one of the month's pins (lib/blog-pin-cap). Used up, the
      // pin is not posted and the member reads why, never retried.
      const pinOwner = (((post as { user_id?: string }).user_id) || row.user_id) as string
      const pinsLeft = await blogPinCapBlock(pinOwner)
      if (pinsLeft) throw new Error(pinsLeft)
      // Where the pin goes, from the creator's setting (migration 382): the
      // blog post, the product's Link in Bio page, or Amazon directly. Any
      // choice that is not available falls back to the blog post.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pinLink = await blogPinLink(admin, ((post as any).user_id || row.user_id) as string, post, integration, 'default')
        .catch(() => ({ url: null as string | null, target: 'blog' as const, note: null }))
      // Build the SAME vertical pin the manual "Pin to Pinterest" button makes —
      // a composed 2:3 image + AI copy — instead of pinning the raw HORIZONTAL
      // thumbnail. The scheduled/cascade path used to fall back to thumbnail_url,
      // so scheduled pins came out landscape and off-brand while manual pins
      // looked right (the exact mismatch a creator reported). buildPinAssets
      // needs the full post row (content/excerpt/image fields), which the cron's
      // lean select doesn't have — fetch it. Falls back to the thumbnail only if
      // composition fails, so a pin still goes out.
      // FAST PATH: the prerender-pins cron already built the designed pin and
      // stored it on this row. Post that finished image directly — no fire-time
      // build, no 30s race, always the polished pin (the auto-pilot fix).
      // image_data/image_media_type (migration 276) are fetched HERE, not in the
      // main claim query, so a DB that hasn't applied 276 skips this fast path
      // instead of 500-ing the whole cron and halting all scheduled posting.
      let preImageData: string | null = null
      let preMediaType: string | null = null
      try {
        const { data: pre } = await admin.from('scheduled_posts').select('image_data,image_media_type').eq('id', row.id).maybeSingle()
        if (pre?.image_data) {
          preImageData = pre.image_data as string
          preMediaType = pre.image_media_type === 'rendering' ? null : (pre.image_media_type as string | null)
        }
      } catch { /* migration 276 not applied — no pre-render, live build below */ }
      if (preImageData) {
        const { pinId } = await publishPinForPost({
          p: post,
          ig: integration,
          site: null,
          linkOverride: pinLink.url,
          title: post.title || '',
          description: row.body_text || post.title || '',
          imageBase64: preImageData,
          mediaType: preMediaType ?? 'image/jpeg',
        })
        recordBlogPin(pinOwner, (integration as { tier?: string | null }).tier ?? null)
        await admin.from('blog_posts').update({ pinterest_pin_id: pinId }).eq('id', row.blog_post_id)
        await recordSocialPermalink(admin, row.blog_post_id, 'pinterest', socialPermalink.pinterest(pinId))
        return { externalId: pinId }
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: fullPost } = await admin.from('blog_posts').select('*').eq('id', row.blog_post_id).maybeSingle()
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let assets: Awaited<ReturnType<typeof buildPinAssets>> | null = null
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        // artDirector: true — use the SAME polished generator the preview uses.
        // Without it, buildPinAssets skips the art-director path and composites
        // text over the post thumbnail, so scheduled pins looked off-brand vs
        // the preview (the exact mismatch a creator reported).
        //
        // BUDGET CAP: the art-director build makes several model calls (image
        // gen + brand-leak checks, with retries). On this 60s cron that can eat
        // the whole function budget and get killed mid-pin — which surfaces as
        // "Publish kept timing out" and burns the retry cap. Race it against a
        // budget: if the polished build isn't ready in time, fall through to the
        // fast thumbnail pin below so a pin still goes out this tick.
        const PIN_BUILD_BUDGET_MS = 30_000
        assets = await Promise.race([
          buildPinAssets(fullPost ?? post, { userId: row.user_id, tier: (integration as any).tier ?? null }, { artDirector: true, headlineStyle: await getAccountHeadlineStyle(admin, row.user_id) }),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), PIN_BUILD_BUDGET_MS)),
        ])
        if (!assets) console.warn(`[cron/pinterest] row ${row.id}: art-director build exceeded ${PIN_BUILD_BUDGET_MS}ms — using thumbnail pin so it ships this tick`)
      } catch (e) {
        console.warn('[cron/pinterest] buildPinAssets failed — falling back to thumbnail:', e instanceof Error ? e.message : String(e))
      }
      // WHAT SHIPPED, WRITTEN DOWN.
      //
      // A downgraded pin still goes out, because a missing pin is worse than an
      // off-brand one. It stops being invisible though. Before this the only
      // trace was a log line for ONE of the four ways a pin gets downgraded, so
      // "my scheduled pin looks wrong" had no answer that did not involve
      // reading Vercel logs and guessing.
      if (assets) {
        const tag = pinDesignTag(assets.outcome)
        if (!isDesignedPin(assets.outcome.design)) {
          console.warn(`[cron/pinterest] row ${row.id}: shipping ${tag}. ${describePinDowngrade(assets.outcome, true) ?? ''}`)
        }
        try {
          await admin.from('blog_posts').update({ pin_design: tag }).eq('id', row.blog_post_id)
        } catch { /* column not applied yet — the pin still ships */ }
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let fallbackImage: string | null = assets?.fallbackImageUrl ?? (post as any).youtube_videos?.thumbnail_url ?? null
      if (!assets?.imageBase64 && !fallbackImage) fallbackImage = (await fetchOgImage(url)) || null
      if (!assets?.imageBase64 && !fallbackImage) throw new Error('No image available for the Pinterest pin')
      const { pinId } = await publishPinForPost({
        p: post,
        ig: integration,
        site: null,
        linkOverride: pinLink.url,
        title: assets?.title || post.title || '',
        description: assets ? composePinDescription(assets) : (row.body_text || post.title || ''),
        imageBase64: assets?.imageBase64 ?? undefined,
        mediaType: assets?.mediaType ?? undefined,
        fallbackImageUrl: fallbackImage ?? undefined,
      })
      recordBlogPin(pinOwner, (integration as { tier?: string | null }).tier ?? null)
      await admin.from('blog_posts').update({ pinterest_pin_id: pinId }).eq('id', row.blog_post_id)
      await recordSocialPermalink(admin, row.blog_post_id, 'pinterest', socialPermalink.pinterest(pinId))
      return { externalId: pinId }
    }

    default: {
      // Exhaustive check — TS will fail if a new platform isn't handled.
      const exhaustive: never = row.platform
      throw new Error(`Unknown platform: ${exhaustive}`)
    }
  }
}

/**
 * Handler for kind='blog_publish' rows — flips the underlying WordPress
 * post from status=draft to status=publish. Only used by the draft-flip
 * schedule mode; wp-native scheduling lets WP's own cron do this.
 *
 * After the flip we fire the deferred publish-time hooks (IndexNow ping)
 * that the generate route skipped because the post wasn't live yet.
 * YouTube backlink is intentionally NOT fired here — it would race
 * against the social cron rows that also just claimed; keeping it
 * publish-time-only for fresh posts is acceptable.
 *
 * The child social rows are NOT touched — they stay pending and fire on
 * their own scheduled_at (which is scheduledFor + offset, i.e. shortly
 * after this row runs).
 */
async function flipBlogPostToPublished(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  row: ScheduledRow,
): Promise<{ externalId?: string }> {
  // Look up the blog post — we need wordpress_post_id + wordpress_site_id
  // (multi-site: a Pro user's post may live on a non-default WP install).
  const { data: post } = await admin
    .from('blog_posts')
    .select('id,wordpress_post_id,wordpress_url,wordpress_site_id')
    .eq('id', row.blog_post_id)
    .maybeSingle()
  if (!post) throw new Error('Blog post no longer exists')
  if (!post.wordpress_post_id) {
    throw new Error('This post is not on your WordPress site yet. Publish it to WordPress first, then schedule it again.')
  }

  // Resolve the matching WP credentials. Pass wordpress_site_id so the
  // post that was created on a specific site gets flipped on THAT site
  // even if the user's default has changed since they scheduled.
  const creds = await getWordPressCredentials(admin, row.user_id, post.wordpress_site_id)
  if (!creds) {
    // Distinguish a paused site (over the tier's site cap after a downgrade)
    // from genuinely-missing credentials, so the schedule row shows an
    // actionable reason instead of a scary "not found".
    if (post.wordpress_site_id) {
      const { data: ig } = await admin
        .from('integrations').select('tier').eq('user_id', row.user_id).maybeSingle()
      const paused = await isSitePaused(
        admin, row.user_id, post.wordpress_site_id, normalizeTier(ig?.tier),
      )
      if (paused) {
        throw new Error(
          // No upgrade line: Pro is the plan sold, and a Pro member was told to
          // "Upgrade to Pro" (overnight audit, 2026-12-20).
          'This blog is paused: you have more connected sites than your plan publishes to. Make this blog your active site in Settings to publish here again.',
        )
      }
    }
    throw new Error('WordPress credentials not found for this user/site')
  }

  const wpService = createWordPressService(
    creds.wordpress_url,
    creds.wordpress_username,
    creds.wordpress_app_password,
    creds.wordpress_api_token ?? undefined,
  )

  // The flip itself — single PATCH to /posts/:id with status=publish.
  // WP accepts this even if the post is in 'draft' or 'pending' status.
  const updated = await wpService.updatePost(post.wordpress_post_id, { status: 'publish' })

  // Now that the post is LIVE, WordPress reports its real "Post name" permalink
  // (before publish, `link` is the ugly ?p=123 form). Persist it so the social
  // cascade that runs after this flip shares the clean URL instead of ?p=. Only
  // overwrite when WP gave us a real, non-plain link.
  const freshLink = (updated.link || '').trim()
  if (freshLink && !isPlainPermalink(freshLink) && freshLink !== post.wordpress_url) {
    await admin.from('blog_posts').update({ wordpress_url: freshLink }).eq('id', post.id)
  }

  // Fire the deferred IndexNow ping now that the URL is live.
  // Fire-and-forget so a slow/rejected ping never fails the cron row.
  void pingIndexNowForUrl(admin, row.user_id, updated.link ?? post.wordpress_url ?? '', post.wordpress_site_id ?? null)
    .catch(() => {})

  return { externalId: String(post.wordpress_post_id) }
}
