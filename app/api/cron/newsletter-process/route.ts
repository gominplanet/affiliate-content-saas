/**
 * GET /api/cron/newsletter-process — fires queued newsletter work
 *
 * Two responsibilities, both idempotent:
 *
 *   1. Scheduled broadcasts: rows where status='scheduled' AND
 *      scheduled_at <= now(). The row gets re-rendered against the live
 *      subscribers list (segment filter included) so a creator who
 *      schedules and then adds subscribers ships to everyone who's
 *      active at fire-time, not at compose-time.
 *
 *   2. A/B finalization: rows where status='ab_testing' AND
 *      ab_finalize_at <= now() AND ab_finalized_at IS NULL. The winning
 *      subject goes out to the holdback recipients.
 *
 * Wired into Vercel cron (vercel.json) at * * * * * (every minute).
 *
 * Auth: the cron secret. Vercel always sets a Bearer header on cron
 * pings; we also accept ?cron_secret=... for the convenience of curl-
 * triggered manual runs in dev.
 *
 * Safety:
 *   - We process at most a handful of rows per tick so a flood of
 *     scheduled broadcasts can't blow the 300s maxDuration in one go;
 *     the next tick picks up the next batch.
 *   - Every state transition is conditional on the prior state so
 *     concurrent ticks (extremely unlikely with a 1-minute cron but
 *     possible during deploys) can't double-send.
 */
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { renderNewsletterHtml, renderNewsletterText, type NewsletterRenderInput } from '@/lib/newsletter-html'
import { deriveFromAddress } from '@/lib/newsletter'
import { getWordPressCredentials } from '@/lib/wordpress-sites'
import {
  activeSubscribers,
  applySegmentFilter,
  finalizeAbBroadcast,
  sendBroadcastBatch,
  type NewsletterRecipient,
  type SegmentFilter,
} from '@/lib/newsletter-send'

const APP_BASE = process.env.NEXT_PUBLIC_APP_URL || 'https://www.mvpaffiliate.io'
/** How many scheduled rows to fire per tick. The send loop inside one row
 *  can already take 30-60s for a multi-thousand-subscriber list; processing
 *  more than 2 rows in one tick risks the 300s maxDuration. */
const SCHEDULED_PER_TICK = 2
const AB_FINALIZE_PER_TICK = 3

export const maxDuration = 300
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  if (!isAuthorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const admin = createAdminClient()
  const summary = { scheduledFired: 0, abFinalized: 0, stuckFailed: 0, errors: [] as string[] }

  // ── 0. Sends the function died in ────────────────────────────────────────
  // 'sending' had no way out: a run killed mid-list left the row there for
  // good, reading as still going out. A row this cron started (it has a
  // scheduled or finalize time) that is still sending an hour later cannot be
  // running, so it is failed with what we know. It is not sent again, because
  // part of the list already has it.
  {
    const hourAgo = new Date(Date.now() - 60 * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z')
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: stuck, error: stuckErr } = await (admin as any)
      .from('newsletter_broadcasts')
      .update({ status: 'failed', error_message: 'Sending stopped partway and was not retried, so some subscribers may not have received this issue.' })
      .eq('status', 'sending')
      .is('sent_at', null)
      .or(`scheduled_at.lt.${hourAgo},ab_finalize_at.lt.${hourAgo}`)
      .select('id')
    if (stuckErr) summary.errors.push(`stuck:${stuckErr.message}`)
    else summary.stuckFailed = (stuck ?? []).length
  }

  // ── 1. Scheduled sends ───────────────────────────────────────────────────
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: scheduled } = await (admin as any)
    .from('newsletter_broadcasts')
    .select('id,user_id,scheduled_at')
    .eq('status', 'scheduled')
    .lte('scheduled_at', new Date().toISOString())
    .order('scheduled_at', { ascending: true })
    .limit(SCHEDULED_PER_TICK)
  for (const row of (scheduled ?? []) as Array<{ id: string; user_id: string; scheduled_at: string }>) {
    try {
      await fireScheduled({ broadcastId: row.id })
      summary.scheduledFired++
    } catch (err) {
      summary.errors.push(`scheduled:${row.id}:${err instanceof Error ? err.message : String(err)}`)
    }
  }

  // ── 2. A/B finalizations ─────────────────────────────────────────────────
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: testing } = await (admin as any)
    .from('newsletter_broadcasts')
    .select('id,ab_finalize_at')
    .eq('status', 'ab_testing')
    .is('ab_finalized_at', null)
    .lte('ab_finalize_at', new Date().toISOString())
    .order('ab_finalize_at', { ascending: true })
    .limit(AB_FINALIZE_PER_TICK)
  for (const row of (testing ?? []) as Array<{ id: string; ab_finalize_at: string }>) {
    try {
      const result = await finalizeAbBroadcast({ admin, broadcastId: row.id })
      if (result.ok) summary.abFinalized++
      else summary.errors.push(`ab:${row.id}:${result.reason}`)
    } catch (err) {
      summary.errors.push(`ab:${row.id}:${err instanceof Error ? err.message : String(err)}`)
    }
  }

  return NextResponse.json({ ok: true, ...summary, ts: new Date().toISOString() })
}

function isAuthorized(req: Request): boolean {
  const expected = process.env.CRON_SECRET || process.env.VERCEL_CRON_SECRET
  if (!expected) {
    // No secret configured = open in dev only.
    return process.env.NODE_ENV !== 'production'
  }
  // Header-only, matching the other six crons. (Vercel sends
  // `Authorization: Bearer ${CRON_SECRET}` automatically.) The old
  // `?cron_secret=` query-param branch was dropped — query-string secrets leak
  // into access logs, proxies, and Referer headers.
  const auth = req.headers.get('authorization') || ''
  return auth === `Bearer ${expected}`
}

/** Fire a single scheduled broadcast. Re-renders against the live subscribers
 *  list so anyone who joined between compose and now is included. */
async function fireScheduled(opts: { broadcastId: string }): Promise<void> {
  const admin = createAdminClient()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: row } = await (admin as any)
    .from('newsletter_broadcasts')
    .select('id,user_id,subject,subject_b,ab_sample_pct,ab_test_hours,compose_intro,compose_outro,personal_message,curated_links,blog_post_ids,segment_filter,status,html,plain_text')
    .eq('id', opts.broadcastId)
    .maybeSingle()
  if (!row) return
  // Defensive idempotency — only fire if still in scheduled state.
  if (row.status !== 'scheduled') return

  // Race lock: flip to 'sending' first. A second concurrent cron tick will
  // see a different status and skip. We do the lock as an UPDATE...WHERE
  // so it's atomic at the row level.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: locked } = await (admin as any)
    .from('newsletter_broadcasts')
    .update({ status: row.subject_b ? 'ab_testing' : 'sending' })
    .eq('id', opts.broadcastId)
    .eq('status', 'scheduled')
    .select('id')
    .maybeSingle()
  if (!locked) return        // a parallel tick beat us to it

  // Load sender + brand + active subscribers + segment filter.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [{ data: nl }, { data: brand }, defaultSite, subs] = await Promise.all([
    (admin as any).from('newsletter_settings').select('sender_name,sender_local_part,sender_domain,domain_status,mailing_address').eq('user_id', row.user_id).maybeSingle(),
    (admin as any).from('brand_profiles').select('name,author_name,logo_url,headshot_url').eq('user_id', row.user_id).maybeSingle(),
    getWordPressCredentials(admin, row.user_id),
    // Every page of the list; a failed read leaves null, said below.
    activeSubscribers(admin, row.user_id).catch(() => null),
  ])

  const from = deriveFromAddress({
    senderDomain: nl?.sender_domain ?? null,
    senderLocalPart: nl?.sender_local_part ?? null,
    senderName: (nl?.sender_name as string) || (brand?.name as string) || 'Newsletter',
    domainStatus: nl?.domain_status ?? null,
  })
  if (!from) {
    // Revert lock so the row is visible as a problem.
    await (admin as any).from('newsletter_broadcasts').update({
      status: 'failed',
      error_message: 'Sender address could not be built.',
    }).eq('id', opts.broadcastId)
    return
  }

  if (!subs) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (admin as any).from('newsletter_broadcasts').update({
      status: 'failed',
      error_message: 'MVP could not read the subscriber list, so nothing was sent.',
    }).eq('id', opts.broadcastId)
    return
  }
  const all: NewsletterRecipient[] = subs
  const recipients = applySegmentFilter(all, (row.segment_filter ?? null) as SegmentFilter | null)

  const baseInput: Omit<NewsletterRenderInput, 'links'> = {
    subject: row.subject as string,
    intro: (row.compose_intro as string | null) || '',
    personalMessage: (row.personal_message as string | null) || null,
    outro: (row.compose_outro as string | null) || '',
    posts: [],     // re-resolved below
    curatedLinks: (Array.isArray(row.curated_links) ? row.curated_links : []) as NewsletterRenderInput['curatedLinks'],
    brand: {
      name: (nl?.sender_name as string) || (brand?.name as string) || 'Newsletter',
      siteUrl: (defaultSite?.wordpress_url as string | null) ?? null,
      logoUrl: (brand?.logo_url as string | null) || (brand?.headshot_url as string | null) || null,
      mailingAddress: (nl?.mailing_address as string | null) || null,
      byline: (brand?.author_name as string | null) || null,
    },
  }
  if (Array.isArray(row.blog_post_ids) && row.blog_post_ids.length > 0) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    // See lib/newsletter-send.ts — blog_posts has no image column; the
    // thumbnail is on the linked youtube_videos row. Selecting the
    // non-existent `featured_image_url` errored the whole query, so every
    // scheduled send resolved to zero posts and mailed intro + outro only.
    const { data, error } = await (admin as any)
      .from('blog_posts')
      .select('id,title,excerpt,wordpress_url,youtube_videos(blog_thumbnail_url,thumbnail_url)')
      .eq('user_id', row.user_id)
      .in('id', row.blog_post_ids)
    if (error) console.error('[newsletter-process] post lookup failed — sending with no articles', error.message)
    type Row = {
      id: string; title: string; excerpt: string | null; wordpress_url: string | null
      youtube_videos?: { blog_thumbnail_url?: string | null; thumbnail_url?: string | null } | null
    }
    baseInput.posts = ((data ?? []) as Row[])
      .filter(p => p.wordpress_url)
      .map(p => ({
        url: p.wordpress_url as string,
        title: p.title,
        excerpt: p.excerpt ?? '',
        imageUrl: p.youtube_videos?.blog_thumbnail_url ?? p.youtube_videos?.thumbnail_url ?? null,
      }))
    // The user attached posts but none resolved (DB error, or every row missing
    // its wordpress_url). Sending intro+outro only would mail a hollow issue —
    // fail the broadcast loudly so it surfaces as a problem instead of a silent
    // "sent" with no articles (audit #12).
    if (baseInput.posts.length === 0) {
      await (admin as any).from('newsletter_broadcasts').update({
        status: 'failed',
        error_message: (error ? `Article lookup failed: ${error.message}` : 'Attached articles could not be resolved (no valid posts).').slice(0, 300),
      }).eq('id', opts.broadcastId)
      return
    }
  }

  // Re-render the snapshot HTML once with a placeholder URL — pre-existing
  // snapshot was rendered at compose time before scheduling. Keeping the
  // snapshot current means "View in browser" reflects the post-fire state.
  const snapshotHtml = renderNewsletterHtml({
    ...baseInput,
    links: { unsubscribeUrl: `${APP_BASE}/newsletter-unsubscribed?snapshot=1`, viewInBrowserUrl: null },
  })
  const snapshotText = renderNewsletterText({
    ...baseInput,
    links: { unsubscribeUrl: `${APP_BASE}/newsletter-unsubscribed?snapshot=1`, viewInBrowserUrl: null },
  })

  if (row.subject_b) {
    // Scheduled A/B — partition + send + flip ab_finalize_at relative to NOW
    // (the scheduled time, not the compose time).
    const { partitionAbSample } = await import('@/lib/newsletter-send')
    const samplePct = Math.max(5, Math.min(50, (row.ab_sample_pct as number) || 20))
    const testHours = Math.max(1, Math.min(48, (row.ab_test_hours as number) || 2))
    const { a, b } = partitionAbSample(recipients, samplePct, opts.broadcastId)

    await (admin as any).from('newsletter_broadcasts').update({
      ab_recipients_a: a.map(r => r.id),
      ab_recipients_b: b.map(r => r.id),
      ab_finalize_at: new Date(Date.now() + testHours * 3600_000).toISOString(),
      recipients_total: a.length + b.length,
      html: snapshotHtml,
      plain_text: snapshotText,
    }).eq('id', opts.broadcastId)

    const [resA, resB] = await Promise.all([
      sendBroadcastBatch({ recipients: a, subject: row.subject,   from, baseInput,                                 broadcastId: opts.broadcastId, userId: row.user_id, variant: 'a' }),
      sendBroadcastBatch({ recipients: b, subject: row.subject_b, from, baseInput: { ...baseInput, subject: row.subject_b }, broadcastId: opts.broadcastId, userId: row.user_id, variant: 'b' }),
    ])
    await (admin as any).from('newsletter_broadcasts').update({
      recipients_delivered: resA.sent + resB.sent,
      error_message: (resA.failed + resB.failed) > 0
        ? `${resA.failed + resB.failed}/${a.length + b.length} sample recipients errored`
        : null,
    }).eq('id', opts.broadcastId)
    return
  }

  // Plain scheduled send.
  await (admin as any).from('newsletter_broadcasts').update({
    recipients_total: recipients.length,
    html: snapshotHtml,
    plain_text: snapshotText,
  }).eq('id', opts.broadcastId)

  const { sent, failed } = await sendBroadcastBatch({
    recipients,
    subject: row.subject as string,
    from,
    baseInput,
    broadcastId: opts.broadcastId,
    userId: row.user_id,
    variant: null,
  })

  await (admin as any).from('newsletter_broadcasts').update({
    status: failed === recipients.length ? 'failed' : 'sent',
    recipients_delivered: sent,
    sent_at: new Date().toISOString(),
    // NOBODY TO SEND TO IS A FAILURE THAT SAYS SO. Zero recipients matched
    // failed === length, so the row turned red with no reason at all.
    error_message: recipients.length === 0
      ? 'No active subscribers matched this issue at send time, so nothing was sent.'
      : failed > 0 ? `${failed}/${recipients.length} recipients errored at send` : null,
  }).eq('id', opts.broadcastId)
}
