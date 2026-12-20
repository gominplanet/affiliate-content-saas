/**
 * GET /api/cron/process-burn-jobs
 *
 * Vercel cron worker for the Instagram Burner batch queue. Claims ONE due
 * pending ig_burn_jobs row per tick (each burn+publish can take ~2-3 min, so we
 * keep it to one within the 300s budget), burns the caption into the video,
 * composes the Reel caption from the product, publishes the Reel to the user's
 * Instagram, and marks the row completed/failed.
 *
 * Auth: Vercel cron carries `Authorization: Bearer ${CRON_SECRET}`.
 */
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { maybeDecrypt } from '@/lib/secrets'
import { overlayCaptionOnVideo, getLastOverlayError, type OverlayPosition, type CaptionStyle } from '@/services/cloudinary'
import { burnErrorMessage } from '@/lib/burn-error'
import { ingestConfigured } from '@/lib/youtube-ingest'
import { burnOnRenderServer, storageSaver } from '@/lib/overlay-burn'
import { cloudinaryConfigured } from '@/services/cloudinary'
import { researchProductContext, composeReelCaption } from '@/lib/ig-burn'
import { publishMedia, feedWaitUntil } from '@/services/instagram'
import { IgTooSoonError, igDueNow } from '@/lib/ig-pace'
import { autoDmPlan, captionForPlan, finishAutoDm } from '@/lib/ig-auto-dm'
import { recordReachSample } from '@/lib/reach-pulse'
import { recordUsage } from '@/lib/ai-usage'
import { checkSpendCeiling } from '@/lib/ai-spend'
import { metaEnabled } from '@/lib/feature-flags'
import { alertOps } from '@/lib/ops-alert'

export const maxDuration = 300

/** Three times the function's limit: a claim older than this cannot still be running. */
const STUCK_BURN_MINUTES = 15
const STUCK_BURN_MESSAGE = 'This job stopped before it reported back, so it was not run again. Check your Instagram before queueing it again: the Reel may already be posted.'

interface BurnJob {
  id: string
  user_id: string
  source_video_url: string
  caption_text: string
  style: string
  position: string
  sticker_url: string | null
  product: string | null
  sticker_duration_sec: number | null
}

export async function GET(request: Request) {
  const runStarted = Date.now()
  const auth = request.headers.get('authorization') ?? ''
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: 'CRON_SECRET not set' }, { status: 500 })
  if (auth !== `Bearer ${secret}`) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Meta integration paused (App Review pending) — don't burn/publish any queued jobs.
  if (!metaEnabled()) return NextResponse.json({ ok: true, processed: 0, skipped: 'meta_disabled' })

  const admin = createAdminClient()
  const nowIso = new Date().toISOString()

  // A JOB THE FUNCTION DIED ON IS FAILED, NOT RETRIED. A claim that never
  // reported back sat in 'processing' forever: the member saw a spinner, and
  // purge-shorts-sources kept its upload for good. It is not put back in the
  // queue, because the Reel may already be on Instagram and a second run would
  // post it twice; the member is told to look before queueing it again.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error: staleErr } = await (admin as any)
    .from('ig_burn_jobs')
    .update({ status: 'failed', error_message: STUCK_BURN_MESSAGE })
    .eq('status', 'processing')
    .lt('claimed_at', new Date(Date.now() - STUCK_BURN_MINUTES * 60_000).toISOString())
  if (staleErr) console.error('[cron/process-burn-jobs] stuck-job sweep failed', staleErr.message)

  // Atomic claim of the OLDEST due job, in two steps: read the id, then claim
  // that id.
  //
  // It used to be one statement with .order('scheduled_at') on the PATCH, and
  // that is what broke it. PostgREST does not accept an order on a mutation, so
  // the claim 400'd on every single tick and the route 500'd behind it — in
  // production on 2026-09-14 at 10:07, PATCH 400 in 55ms, route 500 in 64ms,
  // repeating on the schedule with every queued job stuck behind it and nobody
  // watching, because a cron has no user.
  //
  // The two sibling queues (process-amazon-schedules, process-deal-schedules)
  // have always worked, and the only thing separating them from this one was
  // that they never ordered their claim. They take whatever rows come back,
  // which is fine for them but loses oldest-first here.
  //
  // So: order on the READ, where it is allowed, then claim by id. Same pattern
  // prerender-pins already uses. FIFO is kept and the mutation carries no
  // order. The .eq('status','pending') on the claim is still what makes it
  // atomic — two overlapping ticks cannot both win the same row.
  //
  // select('*') on both, so a column added tomorrow cannot 400 either half.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: due, error: dueErr } = await admin
    .from('ig_burn_jobs')
    .select('id, scheduled_at')
    .eq('status', 'pending')
    .lte('scheduled_at', nowIso)
    .order('scheduled_at', { ascending: true })
    .limit(20)
  if (dueErr) return NextResponse.json({ error: `Queue read failed: ${dueErr.message}` }, { status: 500 })
  // NEVER ON THE SAME MINUTE (lib/ig-pace): the oldest job whose own 0 to 30
  // minute delay is up.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dueId = ((due ?? []) as any[]).find((r) => igDueNow(String(r.id), r.scheduled_at, Date.now()))?.id as string | undefined
  if (!dueId) return NextResponse.json({ ok: true, processed: 0 })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: claimed, error: claimErr } = await admin
    .from('ig_burn_jobs')
    .update({ status: 'processing', claimed_at: nowIso })
    .eq('id', dueId)
    .eq('status', 'pending')
    .select('*')
  if (claimErr) {
    // A schema fault halts the whole queue and repeats until somebody looks at
    // Vercel logs, which is the failure mode that hid this for a day. Page ops
    // and say which fault it is, rather than returning a bare 500 forever.
    // A claim failure halts the WHOLE queue and repeats on the schedule until
    // somebody happens to read Vercel logs, which is exactly how this one hid.
    // Page ops with the raw PostgREST message: the last diagnosis of this bug
    // was wrong because the message was never in front of anybody.
    void alertOps(
      'Burn queue halted — the job claim is failing',
      `ig_burn_jobs claim failed: ${claimErr.message}\n\nEvery queued Shop Burner job is stuck behind this and it repeats every tick.`,
    )
    return NextResponse.json({ error: `Claim failed: ${claimErr.message}` }, { status: 500 })
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const job: BurnJob | undefined = ((claimed ?? []) as any[])[0] as BurnJob | undefined
  if (!job) return NextResponse.json({ ok: true, processed: 0 })

  // Sticker fields (migrations 139/174), fetched separately so a missing
  // migration can't take down the claim. Absent columns → no sticker, job still runs.
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: sticker } = await (admin as any).from('ig_burn_jobs').select('sticker_url,sticker_duration_sec').eq('id', job.id).maybeSingle()
    if (sticker) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ;(job as any).sticker_url = sticker.sticker_url ?? null
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ;(job as any).sticker_duration_sec = sticker.sticker_duration_sec ?? null
    }
  } catch { /* columns absent → no sticker overlay */ }

  try {
    // 0. Check the destination FIRST. This read used to sit after the burn and
    //    the two LLM calls, so a job for a user without Instagram connected
    //    paid for a full Cloudinary render plus product research plus caption
    //    composition — tens of seconds and real money — only to throw
    //    'Instagram not connected' at the end. Hoisting it turns that into an
    //    instant, free failure.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: integ } = await admin
      .from('integrations')
      .select('instagram_user_id,instagram_access_token,tier')
      .eq('user_id', job.user_id)
      .single()
    const igUserId = integ?.instagram_user_id as string | undefined
    const igToken = maybeDecrypt(integ?.instagram_access_token) as string | undefined
    if (!igUserId || !igToken) {
      throw new Error('Instagram not connected')
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tier = ((integ as any)?.tier as string | null) ?? null

    // Per-user AI-spend ceiling — a burn is a paid Cloudinary render + 2 LLM
    // calls, so an over-ceiling account must not keep burning. Fail the job with
    // a clear message (rather than loop it). The ceiling comes back with the
    // member's next billing month (lib/ai-spend resetsOn).
    const spend = await checkSpendCeiling(job.user_id, tier)
    if (!spend.allowed) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await admin.from('ig_burn_jobs').update({ status: 'failed', error_message: spend.status.pastDue ? 'Your last MVP payment did not go through. Update your card under Billing, then queue this again.' : `Monthly usage limit reached. It comes back on ${spend.status.resetsOn}; queue this again after that.` }).eq('id', job.id)
      return NextResponse.json({ ok: true, processed: 0, skipped: 'over_spend_ceiling', jobId: job.id })
    }

    // AT A HUMAN PACE (lib/ig-pace): a job that would post too soon after the
    // account's last Reel or post goes back in the queue for just after the
    // gap, before the burn is paid for. A batch of Reels goes out spaced.
    const waitUntil = await feedWaitUntil(igUserId, igToken)
    if (waitUntil) {
      const at = new Date(waitUntil + 60_000 + Math.round(Math.random() * 5 * 60_000)).toISOString()
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await admin.from('ig_burn_jobs').update({ status: 'pending', scheduled_at: at, claimed_at: null }).eq('id', job.id)
      return NextResponse.json({ ok: true, processed: 0, moved: job.id, until: at })
    }

    // 1. Burn the overlay on MVP's own render server (lib/overlay-burn; Seb,
    //    2026-10-28: Cloudinary disabled MVP's account): a CTA box sticker
    //    when set, else the caption, in the same look, spot and 1080x1920
    //    frame Cloudinary made. Cloudinary is only the backup now, when the
    //    render server cannot be reached and there is still time to try.
    const burnDurationSec = job.sticker_duration_sec ?? 0
    let burnedUrl: string | null = null
    let via: 'cloudinary' | 'render-server' = 'render-server'
    let renderReason: string | null = null
    if (ingestConfigured()) {
      const out = await burnOnRenderServer(job.source_video_url, {
        text: job.caption_text,
        position: job.position,
        style: job.style,
        stickerUrl: job.sticker_url,
        stickerWidthPct: 0.55,
        durationSec: burnDurationSec,
      }, { userId: job.user_id, save: storageSaver(admin), timeoutMs: Math.max(60_000, 300_000 - (Date.now() - runStarted) - 120_000) })
      if (out.ok) burnedUrl = out.url
      else renderReason = out.reason
    }
    let cloudReason: string | null = null
    if (!burnedUrl && cloudinaryConfigured() && Date.now() - runStarted < 60_000) {
      const burned = job.sticker_url
        ? await overlayCaptionOnVideo(job.source_video_url, '', {
            position: job.position as OverlayPosition,
            style: job.style as CaptionStyle,
            stickerUrl: job.sticker_url,
            stickerWidthPct: 0.55,
            stickerDurationSec: burnDurationSec,
          })
        : await overlayCaptionOnVideo(job.source_video_url, job.caption_text, {
            position: job.position as OverlayPosition,
            style: job.style as CaptionStyle,
            stickerDurationSec: burnDurationSec,
          })
      burnedUrl = burned?.url ?? null
      if (burnedUrl) via = 'cloudinary'
      else cloudReason = getLastOverlayError()
    }
    if (!burnedUrl) {
      throw new Error([
        renderReason ? `MVP's render server could not burn the overlay (${renderReason === 'render-timeout' ? 'it ran out of time' : renderReason}).` : '',
        cloudReason ? burnErrorMessage(cloudReason) : '',
      ].filter(Boolean).join(' ') || 'Could not burn the overlay.')
    }
    recordUsage({ userId: job.user_id, tier, feature: 'instagram_burn', model: via, images: 1 })

    // 2. Research + compose Reel caption.
    const ctx = { userId: job.user_id, tier }
    const productContext = job.product ? await researchProductContext(job.product, ctx) : ''
    const reelCaption = productContext ? await composeReelCaption(productContext, ctx) : null

    // 3. Publish the Reel to the user's connected Instagram (default account).
    //    Credentials were resolved in step 0. AUTO-DM ON EVERY REEL (lib/
    //    ig-auto-dm): the job's product link with the creator's keyword.
    // The job's product is a link, an ASIN, or a few words (no link then).
    const product = String(job.product ?? '').trim()
    const productLink = /^https?:\/\//i.test(product) ? product
      : /^[A-Z0-9]{10}$/i.test(product) ? `https://www.amazon.com/dp/${product.toUpperCase()}` : null
    const dmPlan = await autoDmPlan(admin, {
      userId: job.user_id, tier, find: productLink ? { product: productLink } : undefined,
      igUserId, accessToken: igToken,
    })
    const finalCaption = captionForPlan(reelCaption ?? job.caption_text, dmPlan)
    const reelMediaId = await publishMedia({
      userId: igUserId,
      accessToken: igToken,
      mediaType: 'REELS',
      videoUrl: burnedUrl,
      caption: finalCaption,
      shareToFeed: true,
    })
    await finishAutoDm(admin, dmPlan, { userId: job.user_id, mediaId: reelMediaId, caption: finalCaption, videoUrl: burnedUrl, igUserId, accessToken: igToken })

    // Pulse: learn which tags this Reel used (best-effort, non-blocking).
    void recordReachSample({
      userId: job.user_id,
      mediaId: reelMediaId,
      caption: finalCaption,
      productText: productContext || null,
    })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await admin.from('ig_burn_jobs').update({
      status: 'completed', result_url: burnedUrl, reel_caption: reelCaption, ig_published: true,
    }).eq('id', job.id)
    return NextResponse.json({ ok: true, processed: 1, jobId: job.id })
  } catch (err) {
    // Another post went up between the check and the publish: back in the queue.
    if (err instanceof IgTooSoonError) {
      const at = new Date(err.waitUntil + 60_000 + Math.round(Math.random() * 5 * 60_000)).toISOString()
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await admin.from('ig_burn_jobs').update({ status: 'pending', scheduled_at: at, claimed_at: null }).eq('id', job.id)
      return NextResponse.json({ ok: true, processed: 0, moved: job.id, until: at })
    }
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[cron/process-burn-jobs] failed', { jobId: job.id, error: msg })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await admin.from('ig_burn_jobs').update({ status: 'failed', error_message: msg.slice(0, 500) }).eq('id', job.id)
    return NextResponse.json({ ok: false, processed: 1, jobId: job.id, error: msg })
  }
}
