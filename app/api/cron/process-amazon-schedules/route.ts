/**
 * GET /api/cron/process-amazon-schedules
 *
 * Vercel cron worker (every minute). Publishes due Amazon Influencer social
 * posts scheduled from the Social Influencer composer (amazon_scheduled_posts).
 * Pinterest is live; IG/FB rows are left pending until those composers ship.
 *
 * Auth: Vercel cron requests carry `Authorization: Bearer ${CRON_SECRET}`.
 * Concurrency: an atomic UPDATE claims pending+due rows to 'processing' first.
 */
import { QUEUED_NOTE } from '@/lib/facebook-queue-words'
import { IgTooSoonError, igDueNow } from '@/lib/ig-pace'
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { normalizeTier, type Tier } from '@/lib/tier'
import { decryptIntegrationRow } from '@/lib/integration-secrets'
import { publishAmazonPin } from '@/lib/amazon-pin-publish'
import { publishToInstagram, publishToFacebook, type SocialIntegration } from '@/lib/amazon-social-publish'

export const runtime = 'nodejs'
// 240, like process-scheduled: one post here is an AI caption, a card, up to
// six platforms, a pin and Instagram. At 120 a slow run was killed after some
// platforms posted, reclaimed 5 minutes later and posted again (overnight
// audit, 2026-12-20). Still under the 5 minute reclaim.
export const maxDuration = 240

const MAX_PER_TICK = 15

interface Row {
  id: string
  user_id: string
  platform: string
  image_url: string
  asin: string | null
  product_url: string | null
  product_title: string | null
  board_id: string | null
  title: string | null
  description: string | null
  /** Where this post's clicks go, chosen and validated AT SCHEDULING TIME.
   *  Re-resolving the creator's saved showcase link here would silently
   *  redirect a post they already approved. Null = Amazon, the default. */
  destination_url: string | null
  destination_kind: string | null
}

/** Carried onto every publisher below, so a queued showcase post fires as one. */
const showcaseOpts = (row: Row) => ({
  useShowcase: row.destination_kind === 'showcase',
  showcaseUrl: row.destination_url ?? null,
})

export async function GET(request: Request) {
  const auth = request.headers.get('authorization') ?? ''
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: 'CRON_SECRET not set on server' }, { status: 500 })
  if (auth !== `Bearer ${secret}`) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin: any = createAdminClient()
  const nowIso = new Date().toISOString()

  // Stuck-claim recovery: rows stuck 'processing' >5 min → reclaimed for another
  // try, but with an attempt cap so a row that keeps outliving the function's
  // wall-clock is terminal-failed instead of re-claimed/re-billed forever
  // (migration 248). Best-effort: if the RPC/column isn't live yet the tick
  // still proceeds to the claim below.
  const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString()
  const { error: reclaimErr } = await admin.rpc('reclaim_stuck_scheduled_posts', {
    p_table: 'amazon_scheduled_posts',
    p_stuck_before: fiveMinAgo,
    p_max_attempts: 3,
  })
  if (reclaimErr) console.error('[cron/process-amazon-schedules] reclaim failed', reclaimErr.message)

  // Atomic claim of due + pending rows. Only platforms we can publish today.
  const { data: claimed, error: claimErr } = await admin
    .from('amazon_scheduled_posts')
    .update({ status: 'processing', claimed_at: nowIso, updated_at: nowIso })
    .eq('status', 'pending')
    .in('platform', ['pinterest', 'instagram', 'facebook'])
    .lte('scheduled_at', nowIso)
    // select('*'), not a column list. PostgREST rejects the WHOLE statement when
    // one named column is missing, and on the atomic claim that IS this queue a
    // rejection means nothing is ever claimed again — silently, because a cron
    // has no user watching it. A star select cannot be broken by the next
    // column anybody adds. (Hygiene, not the fix for the 2026-09-14 outage:
    // that was an .order() on the mutation, see process-burn-jobs.)
    .select('*')
    .limit(MAX_PER_TICK)
  if (claimErr) return NextResponse.json({ error: `Claim failed: ${claimErr.message}` }, { status: 500 })
  // NEVER ON THE SAME MINUTE (lib/ig-pace): an Instagram post claimed before
  // its own 0 to 30 minute delay is up goes back to waiting, untouched.
  const allClaimed = (claimed ?? []) as Row[]
  const early = allClaimed.filter((r) => r.platform === 'instagram' && !igDueNow(String(r.id), (r as { scheduled_at?: string | null }).scheduled_at ?? null, Date.now()))
  if (early.length) await admin.from('amazon_scheduled_posts').update({ status: 'pending', claimed_at: null }).in('id', early.map((r) => r.id)).eq('status', 'processing')
  const rows = allClaimed.filter((r) => !early.some((e) => e.id === r.id))
  if (rows.length === 0) return NextResponse.json({ ok: true, processed: 0, waiting: early.length })

  const results = await Promise.allSettled(rows.map(async (row) => {
    try {
      const { data: intRaw } = await admin
        .from('integrations')
        .select('tier,user_id,pinterest_access_token,pinterest_board_id,pinterest_pin_target,instagram_user_id,instagram_access_token,facebook_page_id,facebook_page_access_token,geniuslink_api_key,geniuslink_api_secret,amazon_associates_tag')
        .eq('user_id', row.user_id).maybeSingle()
      const intRow = decryptIntegrationRow(intRaw) as (SocialIntegration & { tier?: string }) | null
      const tier = normalizeTier(intRow?.tier) as Tier
      if (!intRow) throw new Error('No integration row at post time.')

      let externalId = ''
      // Null when Instagram did not report the post's address: the row stays
      // completed with its media id, and the queue shows no dead link.
      let externalUrl: string | null = ''
      let note: string | null = null
      if (row.platform === 'instagram') {
        const out = await publishToInstagram({
          db: admin, userId: row.user_id, tier, intRow,
          imageUrl: row.image_url, asin: row.asin ?? undefined, productUrl: row.product_url ?? undefined,
          productTitle: row.product_title ?? undefined, caption: row.description ?? undefined,
          ...showcaseOpts(row),
        })
        externalId = out.id; externalUrl = out.url; note = out.note
      } else if (row.platform === 'facebook') {
        const out = await publishToFacebook({
          userId: row.user_id, tier, intRow,
          imageUrl: row.image_url, asin: row.asin ?? undefined, productUrl: row.product_url ?? undefined,
          productTitle: row.product_title ?? undefined, caption: row.description ?? undefined,
          ...showcaseOpts(row),
          queueSource: 'amazon_scheduled',
        })
        // Waiting in the Facebook queue: no post, no address, and said so.
        if (out.queued) { externalId = ''; externalUrl = null; note = [QUEUED_NOTE, out.note].filter(Boolean).join(' ') }
        else { externalId = out.id; externalUrl = out.url; note = out.note }
      } else {
        if (!intRow.pinterest_access_token) throw new Error('Pinterest not connected at post time.')
        const out = await publishAmazonPin({
          userId: row.user_id, tier, intRow,
          imageUrl: row.image_url, asin: row.asin ?? undefined, productUrl: row.product_url ?? undefined,
          productTitle: row.product_title ?? undefined, boardId: row.board_id ?? undefined,
          title: row.title ?? undefined, description: row.description ?? undefined,
          ...showcaseOpts(row),
        })
        externalId = out.pinId; externalUrl = out.pinUrl; note = out.geniuslinkNote
      }
      // The note goes in `note`, not `error_message`. It means the post DID go
      // out and something about it is worth reading (the link was substituted),
      // which is a different thing from a failure and has to look different in
      // the queue.
      //
      // Two writes on purpose. `note` ships in migration 329; on a database
      // where that has not run, naming it would make PostgREST reject the whole
      // update and leave the row stuck in 'processing' forever — a published
      // post the queue reports as still pending, and the cron would never claim
      // it again. So the status write names only columns that have always
      // existed, and the note is a separate best-effort write after it.
      await admin.from('amazon_scheduled_posts').update({
        status: 'completed', external_id: externalId, external_url: externalUrl,
        error_message: null, updated_at: new Date().toISOString(),
      }).eq('id', row.id)
      if (note) {
        const { error: noteErr } = await admin.from('amazon_scheduled_posts')
          .update({ note }).eq('id', row.id)
        // Log it rather than swallow it: a missing column here means every
        // substituted link is invisible again, which is the thing this is for.
        if (noteErr) console.error('[cron/process-amazon-schedules] note not stored (run migration 329?)', { id: row.id, error: noteErr.message, note })
      }
      return { id: row.id, status: 'completed' as const }
    } catch (err) {
      // Too soon after the account's last Instagram post (lib/ig-pace): moved, said, not failed.
      if (err instanceof IgTooSoonError) {
        const at = new Date(err.waitUntil + 60_000 + Math.round(Math.random() * 5 * 60_000))
        await admin.from('amazon_scheduled_posts').update({
          status: 'pending', scheduled_at: at.toISOString(), updated_at: new Date().toISOString(),
          error_message: `Waiting: moved to ${at.toISOString().slice(11, 16)} UTC, so it goes at least 15 minutes after this account's last Instagram post.`,
        }).eq('id', row.id)
        return { id: row.id, status: 'moved' as const }
      }
      const msg = (err instanceof Error ? err.message : String(err)).slice(0, 500)
      console.error('[cron/process-amazon-schedules] publish failed', { id: row.id, error: msg })
      await admin.from('amazon_scheduled_posts').update({
        status: 'failed', error_message: msg, updated_at: new Date().toISOString(),
      }).eq('id', row.id)
      return { id: row.id, status: 'failed' as const }
    }
  }))

  const flat = results.map((r) => r.status === 'fulfilled' ? r.value : { id: 'unknown', status: 'failed' as const })
  return NextResponse.json({ ok: true, processed: rows.length, results: flat })
}
