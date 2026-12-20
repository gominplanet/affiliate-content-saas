/**
 * GET /api/cron/process-deal-schedules
 *
 * Vercel cron worker (every minute). Fires due Deal Radar quick posts that were
 * scheduled from the "Quick post to socials" modal. Publishes through the exact
 * same path as an immediate quick post (lib/deal-quick-post).
 *
 * The deal-ended guard: executeDealQuickPost is called with requireLiveDeal, so
 * if the ASIN has rotated out of deal_radar_cache by fire time (the deal is over)
 * the row is marked 'skipped' and nothing goes out. You never promote a dead deal.
 *
 * Auth: Vercel cron requests carry `Authorization: Bearer ${CRON_SECRET}`.
 * Concurrency: an atomic UPDATE claims pending+due rows to 'processing' first.
 */
import { QUEUED_NOTE } from '@/lib/facebook-queue-words'
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { normalizeTier, type Tier } from '@/lib/tier'
import { decryptIntegrationRow } from '@/lib/integration-secrets'
import { executeDealQuickPost, type KnownDeal } from '@/lib/deal-quick-post'
import { QUICK_POST_PLATFORMS, type QuickPostPlatform } from '@/lib/deal-social-publish'
import { getDeadChannels, shouldSkipChannel, type DeadChannel } from '@/lib/channel-health'

export const runtime = 'nodejs'
// 240, like process-scheduled: one post here is an AI caption, a card, up to
// six platforms, a pin and Instagram. At 120 a slow run was killed after some
// platforms posted, reclaimed 5 minutes later and posted again (overnight
// audit, 2026-12-20). Still under the 5 minute reclaim.
export const maxDuration = 240

const MAX_PER_TICK = 20

interface DealScheduleRow {
  id: string
  user_id: string
  asin: string
  title: string | null
  image_url: string | null
  platforms: string[] | null
  story: boolean | null
  caption: string | null
  /** The image the creator chose in the quick-post modal (their approved
   *  thumbnail for this ASIN). Resolved and stored AT SCHEDULING TIME, not
   *  here, so the post that fires is the one the modal described. Null on
   *  rows queued before migration 331. */
  image_override: string | null
  /** Where this post's clicks go, chosen and validated AT SCHEDULING TIME.
   *  Re-resolving the creator's saved showcase link here would silently
   *  redirect a post they already approved. Null = Amazon, the default. */
  destination_url: string | null
  destination_kind: string | null
  /** A deal from the member's own Deals Hub file (migration 445): its window
   *  decides whether it is live, since Deal Radar never carried it. */
  deal_known?: KnownDeal | null
}

export async function GET(request: Request) {
  const auth = request.headers.get('authorization') ?? ''
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: 'CRON_SECRET not set on server' }, { status: 500 })
  if (auth !== `Bearer ${secret}`) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const admin = createAdminClient()
  const nowIso = new Date().toISOString()

  // Stuck-claim recovery: rows stuck in 'processing' for >5 min were claimed by a
  // tick that died mid-publish. Reclaim them for another try — but with an
  // attempt cap so a row whose publish reliably outlives the function's
  // wall-clock (a hung scrape / Cloudinary stall) is terminal-failed instead of
  // re-claimed → re-billed on every tick forever (migration 248). Best-effort:
  // if the RPC/column isn't live yet, the tick still proceeds to the claim below.
  const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error: reclaimErr } = await (admin as any).rpc('reclaim_stuck_scheduled_posts', {
    p_table: 'deal_scheduled_posts',
    p_stuck_before: fiveMinAgo,
    p_max_attempts: 3,
  })
  if (reclaimErr) console.error('[cron/process-deal-schedules] reclaim failed', reclaimErr.message)

  // Atomic claim — flip due+pending rows to 'processing' in one update.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: claimed, error: claimErr } = await (admin as any)
    .from('deal_scheduled_posts')
    .update({ status: 'processing', claimed_at: nowIso, updated_at: nowIso })
    .eq('status', 'pending')
    .lte('scheduled_at', nowIso)
    // select('*'), not a column list: PostgREST 400s the WHOLE statement when one
    // named column is missing, and on the atomic claim that IS this queue, a 400
    // means nothing is ever claimed again. Silently, because a cron has no user
    // watching it. process-burn-jobs did exactly that in production on 2026-09-14.
    .select('*')
    .limit(MAX_PER_TICK)

  if (claimErr) return NextResponse.json({ error: `Claim failed: ${claimErr.message}` }, { status: 500 })
  const rows = (claimed ?? []) as DealScheduleRow[]
  if (rows.length === 0) return NextResponse.json({ ok: true, processed: 0 })

  // Dead-channel guard (audit #10) — mirror process-scheduled. Look up each
  // affected user's dead channels once, then drop dead platforms from each row so
  // we don't keep hammering a connection we already know is broken. One real
  // attempt/day still slips through (shouldSkipChannel), so reconnecting resumes
  // publishing on its own.
  const userIds = [...new Set(rows.map(r => r.user_id))]
  const deadByUser = new Map<string, DeadChannel[]>()
  await Promise.all(userIds.map(async (uid) => {
    deadByUser.set(uid, await getDeadChannels(admin, uid, { requireConnected: false }))
  }))
  const isDead = (uid: string, platform: string): boolean => {
    const d = (deadByUser.get(uid) || []).find(x => x.platform === platform)
    return !!d && shouldSkipChannel(d)
  }

  const results = await Promise.allSettled(rows.map(async (row) => {
    try {
      // The user's tag + geniuslink creds + tier — decrypt like every cron path.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: intRaw } = await (admin as any)
        .from('integrations')
        .select('tier,amazon_associates_tag,geniuslink_api_key,geniuslink_api_secret,pinterest_access_token,pinterest_board_id,pinterest_pin_target')
        .eq('user_id', row.user_id).maybeSingle()
      const intRow = decryptIntegrationRow(intRaw) as {
        tier?: string | null; amazon_associates_tag?: string | null
        geniuslink_api_key?: string | null; geniuslink_api_secret?: string | null
        pinterest_access_token?: string | null; pinterest_board_id?: string | null; pinterest_pin_target?: string | null
      } | null
      const tier = normalizeTier(intRow?.tier) as Tier

      const requested = (Array.isArray(row.platforms) ? row.platforms : [])
        .filter((p): p is QuickPostPlatform => QUICK_POST_PLATFORMS.includes(p as QuickPostPlatform))
      const platforms = requested.filter(p => !isDead(row.user_id, p))
      // Pinterest is stored in the same platforms array but runs its own pipeline.
      const wantPinterest = (Array.isArray(row.platforms) ? row.platforms : []).includes('pinterest')
      const pinterestAlive = wantPinterest && !isDead(row.user_id, 'pinterest')
      // Instagram likewise: stored in the same array, runs its own pipeline
      // (a designed image + caption, no clickable link), so it is filtered out
      // of QUICK_POST_PLATFORMS above and dispatched as its own flag.
      const wantInstagram = (Array.isArray(row.platforms) ? row.platforms : []).includes('instagram')
      const instagramAlive = wantInstagram && !isDead(row.user_id, 'instagram')
      // Every requested channel is currently dead → skip the row entirely rather
      // than fire a guaranteed-failing post. Tagged so it never counts toward the
      // dead-channel streak (which would keep the channel dead forever).
      if ((requested.length + (wantPinterest ? 1 : 0) + (wantInstagram ? 1 : 0)) > 0
        && (platforms.length + (pinterestAlive ? 1 : 0) + (instagramAlive ? 1 : 0)) === 0) {
        await (admin as any).from("deal_scheduled_posts").update({
          status: 'skipped',
          error_message: '[auto-skipped] Not sent: a connected channel needs reconnecting.',
          updated_at: new Date().toISOString(),
        }).eq('id', row.id)
        return { id: row.id, status: 'skipped' as const }
      }

      const out = await executeDealQuickPost({
        db: admin, userId: row.user_id, tier, intRow,
        asin: row.asin, platforms, pinterest: pinterestAlive, instagram: instagramAlive, story: row.story === true,
        caption: row.caption ?? undefined, title: row.title, imageUrl: row.image_url,
        imageOverride: row.image_override ?? null,
        useShowcase: row.destination_kind === 'showcase',
        showcaseUrl: row.destination_url ?? null,
        requireLiveDeal: true,
        knownDeal: row.deal_known ?? null,
      })

      // Deal ended before fire time → skip, don't post a dead deal.
      if (out.dealEnded && out.results.length === 0) {
        const endedAt = row.deal_known?.endsAt ? Date.parse(row.deal_known.endsAt) : NaN
        await (admin as any).from("deal_scheduled_posts").update({
          status: 'skipped',
          error_message: row.deal_known
            ? (Number.isFinite(endedAt) && Date.now() >= endedAt
              ? `The deal ended on Amazon (${new Date(endedAt).toUTCString()}) before this post time, so it was not sent.`
              : 'The deal had not started on Amazon at this post time, so it was not sent.')
            : 'Not sent: the deal had ended by posting time.',
          updated_at: new Date().toISOString(),
        }).eq('id', row.id)
        return { id: row.id, status: 'skipped' as const }
      }
      if (out.missingTag) {
        await (admin as any).from("deal_scheduled_posts").update({
          status: 'failed',
          error_message: 'No Amazon Associates tag on file at post time.',
          updated_at: new Date().toISOString(),
        }).eq('id', row.id)
        return { id: row.id, status: 'failed' as const }
      }

      const anyOk = out.results.some((r) => r.ok)
      await (admin as any).from("deal_scheduled_posts").update({
        status: anyOk ? 'completed' : 'failed',
        results: out.results,
        // A Facebook post handed to the Group queue is said on the row.
        error_message: anyOk
          ? (out.results.some((r) => r.queued) ? QUEUED_NOTE : null)
          : (out.results.find((r) => !r.ok)?.error || 'All platforms failed').slice(0, 500),
        updated_at: new Date().toISOString(),
      }).eq('id', row.id)
      return { id: row.id, status: anyOk ? ('completed' as const) : ('failed' as const) }
    } catch (err) {
      const msg = (err instanceof Error ? err.message : String(err)).slice(0, 500)
      console.error('[cron/process-deal-schedules] publish failed', { id: row.id, error: msg })
      await (admin as any).from("deal_scheduled_posts").update({
        status: 'failed', error_message: msg, updated_at: new Date().toISOString(),
      }).eq('id', row.id)
      return { id: row.id, status: 'failed' as const }
    }
  }))

  const flat = results.map((r) => r.status === 'fulfilled' ? r.value : { id: 'unknown', status: 'failed' as const })
  return NextResponse.json({ ok: true, processed: rows.length, results: flat })
}
