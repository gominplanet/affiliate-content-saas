/**
 * GET /api/usage/summary — every hard monthly limit that applies to the signed-in
 * user's tier, with how much is used, so the topbar meter can show it on every
 * page. Read-only: counts the SAME ai_usage / blog_posts rows the caps enforce
 * (checkUsageCap, try_consume_generation_quota, the per-format caps in
 * generate-thumbnail), so the meter and the actual gate can never disagree.
 *
 * Buckets are tier-shaped:
 *   • Amazon tier → the four Art Director format caps (Thumbnails, Pins,
 *     Instagram, Facebook) — each its own bucket, exactly what the plan sells.
 *   • Everyone else → "Generations" (NEW content pieces = blog_posts rows, the
 *     one thing RPC 131 counts) and, for Pro, Shorts + X.
 *   • Every tier also shows the enforced shared caps that apply to it: Deals,
 *     Collabs, Ask Me, Photobooth, YT metadata, Scripts, IG AI images,
 *     Newsletters, and Scheduled (cascade-only) — each counted against the SAME
 *     window its gate uses (billing cycle for ai_usage caps; calendar month for
 *     scripts / newsletters / cascade).
 *
 * Thumbnails/metadata are NOT summed into Generations (that over-reported and
 * hid metadata's own cap). Only finite caps (> 0) are returned; unlimited/zero
 * buckets are omitted so the meter stays clean. On any DB hiccup we return an
 * empty bucket list — the meter hides rather than showing a wrong number.
 */
import { introNote, introCap, introStart } from '@/lib/intro-allowance'
import { canUsePreview } from '@/lib/labs-preview'
import { NextResponse } from 'next/server'
import { NEWSLETTER_FOR_MEMBERS } from '@/lib/feature-flags'
import {
  TIERS, billingWindow, effectivePostCap, effectiveCap, allowedNewsletterBroadcasts, normalizeTier, NOT_ARTICLE, articlesCapFor, type Tier, type SteppedCap,
} from '@/lib/tier'
import { SHORTS_MONTHLY_CAP, X_MONTHLY_CAP, REVIEW_EDITS_MONTHLY_CAP, TRYBE_EDITS_MONTHLY_CAP, PRIMARY_FEATURE, PIN_FEATURES, shortsCapFor } from '@/lib/usage-cap'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { allowanceOwnerOf } from '@/lib/billing-owner'
import { getStripe } from '@/lib/stripe'
import { healBillingPeriod, needsPeriodHeal } from '@/lib/billing-period-heal'
import { trybePlanOf, trybePlanTrialing, plusAllowances, plusCountWindow, PAID_CAPPED, TRYBE_TRIAL_HOLDS, PRO_SCRIPTS_MONTHLY, PAID_REPLY_READS_MONTHLY, TRIAL_REPLY_READS } from '@/lib/trybe-plan'
import { VIDEO_EDITING_OFF } from '@/lib/video-editing'
import { findMomentsAllowance, FIND_MOMENTS_FEATURE } from '@/lib/find-moments-limit'
import { utcDayStart } from '@/lib/partner-post-limit'
import { editAllowance } from '@/lib/review-edit-server'

export const dynamic = 'force-dynamic'

// Feature names, kept in lockstep with the enforcing paths.
// The thumbnail gate's own list (lib/usage-cap PRIMARY_FEATURE.thumbnail, the
// Launchpad product thumbnails included) plus the graphic, as every
// thumbnail gate counts them. The product thumbnails were left out here, so
// the page showed fewer used than the gate counted (overnight audit, 2026-12-20).
const THUMB_FEATURES = [...PRIMARY_FEATURE.thumbnail, 'yt_thumb_graphic']
const META_FEATURE = 'yt_meta_title_strategist'

interface Bucket {
  key: string
  label: string
  used: number
  /** null = unlimited on this plan (show the running count, no bar). */
  limit: number | null
  remaining: number | null
}

export async function GET() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabase as any
  // A TEAM MEMBER SEES THE OWNER'S METERS (Seb, 2026-12-20; lib/team-allowance):
  // what they do counts in the owner's allowance, so the plan, the window and
  // every count below are the owner's.
  const allowanceId = await allowanceOwnerOf(user.id)
  const { data: ig } = await (createAdminClient() as any)
    .from('integrations')
    .select('*') // '*' reads limits_cohort (migration 405) when present
    .eq('user_id', allowanceId)
    .maybeSingle()

  const tier: Tier = normalizeTier(ig?.tier)
  const plan = TIERS[tier] ?? TIERS.trial
  const lifetime = plan.lifetimeMax !== null // trial = one-time lifetime allowance

  // ── TRYBE MVP PLUS (lib/trybe-plan): a paid plan on a free tier ──────────
  // Its limits are TRYBE's, counted in the plan's own period exactly as its
  // gates count them (the Video Builder's editAllowance, the TRYBE route's
  // brand scripts, brief reads and replies, the music gate), and they reset on
  // its billing date. The free account's one-off trial totals were shown here
  // instead, none of which a TRYBE MVP Plus member uses.
  if (tier === 'trial' && trybePlanOf(ig)) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = createAdminClient() as any
    const trialing = trybePlanTrialing(ig)
    const caps = plusAllowances(trialing)
    const win = plusCountWindow({ periodStart: ig?.subscription_period_start ?? null, periodEnd: ig?.subscription_period_end ?? null })
    /** Uses since the plan's period began, or null when the count failed (left out, never shown as 0). */
    const since = async (features: string[]): Promise<number | null> => {
      try {
        const { count, error } = await db.from('ai_usage').select('id', { count: 'exact', head: true })
          .eq('user_id', allowanceId).in('feature', features).gte('created_at', win.startISO)
        return error ? null : (count ?? 0)
      } catch { return null }
    }
    const [videos, sets, briefs, replies, music, replyReads] = await Promise.all([
      VIDEO_EDITING_OFF ? Promise.resolve(null) : editAllowance(db, allowanceId, 'trial', 'trybe').catch(() => null),
      since([PAID_CAPPED.video_plan.feature]), since([PAID_CAPPED.brief_read.feature]), since([PAID_CAPPED.suggest_reply.feature]),
      VIDEO_EDITING_OFF ? Promise.resolve(null) : since(['music_bed']),
      since(['attribution_reply_read']),
    ])
    const plusBuckets: Bucket[] = []
    const add = (key: string, label: string, used: number | null | undefined, limit: number) => {
      if (typeof used === 'number') plusBuckets.push({ key, label, used, limit, remaining: Math.max(0, limit - used) })
    }
    // No Video Builder or music rows while video editing is off (lib/video-
    // editing): the plan is sold without them (overnight audit, 2026-12-20).
    if (!VIDEO_EDITING_OFF) add('trybeVideos', 'Video Builder videos', videos?.used, caps.videos)
    add('trybeScripts', 'Sets of brand scripts', sets, caps.scriptSets)
    add('trybeBriefs', 'Brief reads', briefs, caps.briefReads)
    add('trybeReplies', 'Suggested replies', replies, caps.replies)
    // Sales tracking's AI reads of what brands answer (app/api/attribution),
    // the same count, window and trial number as its gate.
    add('trybeReplyReads', 'AI reads of brand replies', replyReads, trialing ? TRIAL_REPLY_READS : PAID_REPLY_READS_MONTHLY)
    if (!VIDEO_EDITING_OFF) add('trybeMusic', 'New music tracks', music, caps.music)
    return NextResponse.json({ tier, buckets: plusBuckets, resetLabel: win.resetLabel, lifetime: false, introNote: trialing ? TRYBE_TRIAL_HOLDS : null })
  }

  // A paid account with no billing period (or one long ended) gets it back
  // from Stripe before anything is counted (lib/billing-period-heal), so the
  // meter and every gate count the month that was actually billed.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = createAdminClient() as any
  let periodStart = (ig?.subscription_period_start as string | null) ?? null
  let periodEnd = (ig?.subscription_period_end as string | null) ?? null
  // Healed by the owner's own visit: Stripe is matched on the owner's email.
  if (allowanceId === user.id && needsPeriodHeal(ig)) {
    const healed = await Promise.race([
      (async () => { try { return await healBillingPeriod(admin, getStripe(), { userId: user.id, email: user.email, row: ig }) } catch { return null } })(),
      new Promise<null>((r) => setTimeout(() => r(null), 4000)),
    ])
    if (healed) { periodStart = healed.start; periodEnd = healed.end }
  }
  const { startISO, resetLabel } = billingWindow({ periodStart, periodEnd })
  const windowStart = lifetime ? null : startISO
  // Some caps (scripts, newsletter broadcasts, cascade-only schedules) reset on
  // the CALENDAR month, independent of the billing cycle — count those against
  // it so each meter matches the exact gate that enforces it.
  const now = new Date()
  const calStartISO = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()

  // Count ai_usage rows for a feature set within the window (or lifetime). Each
  // count is isolated — a failure returns 0 rather than breaking the whole meter.
  // Service role, as checkUsageCap counts: ai_usage has no member read policy
  // (028), so the member's own client saw zero rows and every meter read 0.
  const countFeatures = async (features: string[]): Promise<number> => {
    try {
      let q = admin.from('ai_usage').select('id', { count: 'exact', head: true })
        .eq('user_id', allowanceId).in('feature', features)
      if (windowStart) q = q.gte('created_at', windowStart)
      const { count } = await q
      return count ?? 0
    } catch { return 0 }
  }
  // Count rows in an arbitrary table (collaborations, deal posts) in the window.
  const countRows = async (table: string, dateCol: string, extra?: { col: string; val: string }, notArticle = false): Promise<number> => {
    try {
      let q = sb.from(table).select('id', { count: 'exact', head: true }).eq('user_id', allowanceId)
      if (extra) q = q.eq(extra.col, extra.val)
      // The new blog post allowance leaves articles out (lib/tier NOT_ARTICLE).
      if (notArticle) q = q.or(NOT_ARTICLE)
      if (windowStart) q = q.gte(dateCol, windowStart)
      const { count } = await q
      return count ?? 0
    } catch { return 0 }
  }
  // Count rows since an EXPLICIT start (for the calendar-month caps above),
  // optionally filtered to a set of statuses (newsletter broadcasts).
  const countSince = async (table: string, dateCol: string, sinceISO: string, statusIn?: string[]): Promise<number> => {
    try {
      let q = sb.from(table).select('id', { count: 'exact', head: true }).eq('user_id', allowanceId).gte(dateCol, sinceISO)
      if (statusIn) q = q.in('status', statusIn)
      const { count } = await q
      return count ?? 0
    } catch { return 0 }
  }
  // Cascade-only schedules are capped by DISTINCT posts scheduled this calendar
  // month (kind='social', parent_id IS NULL) — count exactly what the gate does.
  const countCascade = async (): Promise<number> => {
    try {
      const { data } = await sb.from('scheduled_posts')
        .select('blog_post_id').eq('user_id', allowanceId).eq('kind', 'social').is('parent_id', null)
        .gte('created_at', calStartISO).limit(2000)
      if (!Array.isArray(data)) return 0
      return new Set((data as { blog_post_id?: string }[]).map(r => r.blog_post_id ?? '').filter(Boolean)).size
    } catch { return 0 }
  }

  const buckets: Bucket[] = []
  const push = (key: string, label: string, used: number, limit: number | null | undefined) => {
    if (typeof limit !== 'number' || limit <= 0) return // skip unlimited / zero
    buckets.push({ key, label, used, limit, remaining: Math.max(0, limit - used) })
  }

  // Admin is unlimited, so nothing is finite — render it against the Amazon
  // tier's caps as a REFERENCE with a varied sample so the founder sees the full
  // visual. Real usage still wins if higher; paid tiers always use real counts.
  const isAdminPreview = tier === 'admin'
  const refPlan = isAdminPreview ? TIERS.amazon : plan
  // The cap in force for THIS window: a cap lowered after the window began
  // still shows (and is enforced at) its old value until the next one.
  const cohort = (ig?.limits_cohort as string | null | undefined) ?? null
  const subscribedAt = introStart(ig)
  const ec = (key: SteppedCap, v: number | null) => (isAdminPreview || lifetime ? v : effectiveCap(tier, key, v, startISO, cohort, subscribedAt))
  // The first-week quarter on the allowances no stepped cap covers, the same
  // cut their gates make (Clip Factory, Co-Pilot, Photobooth, Scriptwriter).
  const ic = (v: number | null | undefined) => (isAdminPreview || lifetime || v == null ? v : introCap(v, subscribedAt))
  const preview = (real: number, sample: number) => isAdminPreview ? Math.max(real, sample) : real

  try {
    // ── Primary buckets (tier-shaped) ──
    if (tier === 'amazon' || tier === 'admin') {
      const [thumb, pin, igCount, fb] = await Promise.all([
        countFeatures(THUMB_FEATURES),
        countFeatures(PIN_FEATURES),
        countFeatures(['amazon_ig']),
        countFeatures(['amazon_fb']),
      ])
      push('thumbnails', 'Thumbnails', preview(thumb, 128), ec('thumbnailsPerMonth', refPlan.thumbnailsPerMonth))
      push('pins', 'Pins', preview(pin, 110), ec('pinsPerMonth', refPlan.pinsPerMonth))
      push('instagram', 'Instagram', preview(igCount, 74), ec('igPostsPerMonth', refPlan.igPostsPerMonth))
      push('facebook', 'Facebook', preview(fb, 28), ec('facebookPostsPerMonth', refPlan.facebookPostsPerMonth))
      // Clip Factory joined the Amazon plan on 2026-10-05, with its own cap.
      if (tier === 'amazon') push('shorts', 'Clips', await countFeatures(['shorts_render']), shortsCapFor('amazon'))
    } else {
      // Generations = NEW content pieces only (blog_posts rows in the window),
      // matching the gate (RPC 131). Thumbnails + metadata are intentionally NOT
      // summed in here: thumbnails are $-gated free enrichment off the Amazon
      // tier (no count cap), and metadata has its OWN cap, shown as its own
      // bucket below. Before, the meter summed all three and over-reported —
      // a user could see "20/20" while the real blog gate still had room.
      const genLimit = lifetime ? plan.lifetimeMax : effectivePostCap(tier, startISO, (ig?.limits_cohort as string | null | undefined) ?? null, subscribedAt)
      const blog = await countRows('blog_posts', 'published_at', undefined, true)
      push('generations', lifetime ? 'Generations (trial)' : 'Generations', blog, genLimit)
      // Thumbnails are their OWN enforced cap on every tier (shared by co-pilot
      // + blog heroes, both counted here) — show it so users see where they are.
      const thumb = await countFeatures(THUMB_FEATURES)
      push('thumbnails', 'Thumbnails', thumb, ec('thumbnailsPerMonth', plan.thumbnailsPerMonth))
      if (tier === 'pro') {
        const [shorts, x] = await Promise.all([countFeatures(['shorts_render']), countFeatures(['x_post'])])
        push('shorts', 'Shorts', shorts, ic(SHORTS_MONTHLY_CAP))
        push('x', 'X posts', x, ec('xPostsPerMonth', X_MONTHLY_CAP))
        // The review editor's month, once it is open to this member (Labs):
        // the same count and the same first-week quarter as the editor's gate.
        if (canUsePreview('review_edit', tier)) push('reviewEdits', 'Edited videos', await countFeatures(PRIMARY_FEATURE.reviewEdit), introCap(REVIEW_EDITS_MONTHLY_CAP, subscribedAt))
        // TRYBE ads edited, their own allowance (Seb, 2026-11-16: 200 a month).
        if (canUsePreview('review_edit', tier)) push('trybeEdits', 'Edited TRYBE ads', await countFeatures(PRIMARY_FEATURE.trybeEdit), introCap(TRYBE_EDITS_MONTHLY_CAP, subscribedAt))
        // TRYBE brand scripts (Seb, 2026-12-20: 100 sets a month), the same
        // count, window and first-week quarter as the TRYBE route's gate.
        push('trybeScripts', 'Sets of brand scripts', await countFeatures([PAID_CAPPED.video_plan.feature]), ic(PRO_SCRIPTS_MONTHLY))
        // Clip Factory's find moments (lib/find-moments-limit), the same
        // allowance, window and first-week quarter as its gate. The page said
        // anything not listed has no limit, while this one stops at 30
        // (overnight audit, 2026-12-20).
        const fm = findMomentsAllowance(cohort, tier, startISO)
        if (fm.per === 'month') push('findMoments', 'Find moments', await countFeatures([FIND_MOMENTS_FEATURE]), ic(fm.limit))
        else {
          try {
            const { count, error } = await admin.from('ai_usage').select('id', { count: 'exact', head: true })
              .eq('user_id', allowanceId).eq('feature', FIND_MOMENTS_FEATURE).gte('created_at', utcDayStart().toISOString())
            if (!error) push('findMomentsToday', 'Find moments today', count ?? 0, fm.limit)
          } catch { /* left out, never shown as 0 */ }
        }
      }
      // Amazon-style designed social graphics — now finite + metered on Studio
      // and Pro too, so show their bars (Amazon renders these in the branch
      // above). push() skips any tier where the cap is 0/null.
      const [pin, igCount, fb] = await Promise.all([
        countFeatures(PIN_FEATURES), countFeatures(['amazon_ig']), countFeatures(['amazon_fb']),
      ])
      push('pins', 'Pins', pin, ec('pinsPerMonth', plan.pinsPerMonth))
      push('instagram', 'Instagram', igCount, ec('igPostsPerMonth', plan.igPostsPerMonth))
      push('facebook', 'Facebook', fb, ec('facebookPostsPerMonth', plan.facebookPostsPerMonth))
    }

    // ── Shared extra caps (shown on any tier where the cap is finite) ──
    // Every one of these is an ENFORCED per-feature cap; surfacing them here is
    // what lets a user see where they stand before they hit a wall.
    const [asst, photo, collabs, deals, meta, igAi, scripts, broadcasts, cascade, articles] = await Promise.all([
      countFeatures(['assistant_message']),                                   // billing window (checkUsageCap)
      countFeatures(['photobooth_image']),                                    // billing window
      countRows('collaborations', 'created_at'),                              // billing window
      countRows('blog_posts', 'published_at', { col: 'post_type', val: 'deal' }),
      countFeatures([META_FEATURE]),                                          // billing window (own cap)
      countFeatures(PRIMARY_FEATURE.instagramAi),                               // billing window
      // calendar month; scripts written, not kept (lib/tier checkScriptUsage)
      Promise.all([
        countSince('video_scripts', 'created_at', calStartISO),
        (async () => { try { const r = await admin.from('ai_usage').select('id', { count: 'exact', head: true }).eq('user_id', allowanceId).eq('feature', 'script_generate').gte('created_at', calStartISO); return r.count ?? 0 } catch { return 0 } })(),
      ]).then(([kept, written]) => Math.max(kept, written)),
      NEWSLETTER_FOR_MEMBERS ? countSince('newsletter_broadcasts', 'created_at', calStartISO, ['sending', 'sent', 'scheduled', 'ab_testing']) : Promise.resolve(0),
      countCascade(),                                                         // calendar month, distinct posts
      countRows('blog_posts', 'created_at', { col: 'post_type', val: 'article' }), // own cap (billing window)
    ])
    // Deals: only tiers with NO generations pool (Amazon) gate on their own
    // dealsPerMonth cap — for everyone else a deal is a content piece counted in
    // Generations above, so a separate "Deals" cap would misrepresent the gate.
    if (TIERS[tier]?.postsPerMonth === 0 || isAdminPreview) {
      push('deals', 'Deals', preview(deals, 45), refPlan.dealsPerMonth)
    }
    push('collabs', 'Collabs', preview(collabs, 30), ec('collabsPerMonth', refPlan.collabsPerMonth))
    push('assistant', 'Ask Me', preview(asst, 288), ec('assistantMessagesPerMonth', refPlan.assistantMessagesPerMonth))
    push('photobooth', 'Photobooth', preview(photo, 4), ic(refPlan.photoboothPerMonth))
    // Metadata has its own enforced cap (was previously hidden inside the
    // Generations sum, which both over-reported generations AND hid this cap).
    push('metadata', 'YT metadata', preview(meta, 60), ic(refPlan.metadataGensPerMonth))
    push('scripts', 'Scripts', preview(scripts, 8), ic(refPlan.scriptsPerMonth))
    push('igai', 'IG AI images', preview(igAi, 22), refPlan.instagramAiThumbnailsPerMonth)
    // Newsletter cap can be raised for legacy Creator accounts — use the same
    // helper the send gate uses so the meter matches the enforced number.
    // No bar at all while the member newsletter is retired (lib/feature-flags
    // NEWSLETTER_FOR_MEMBERS), legacy Creator caps included.
    if (NEWSLETTER_FOR_MEMBERS) {
      push('newsletter', 'Newsletters', preview(broadcasts, 2),
        allowedNewsletterBroadcasts(tier, { legacyCreatorNewsletter: !!(ig as { legacy_creator_newsletter?: boolean } | null)?.legacy_creator_newsletter }))
    }
    push('cascade', 'Scheduled', preview(cascade, 12), refPlan.cascadeOnlySchedulesPerMonth)
    push('articles', 'Articles', preview(articles, 3), ic(isAdminPreview ? refPlan.articlesPerMonth : articlesCapFor(tier, startISO)))
  } catch {
    return NextResponse.json({ tier, buckets: [], resetLabel: null, lifetime })
  }

  return NextResponse.json({
    tier,
    buckets,
    resetLabel: lifetime ? null : resetLabel,
    lifetime,
    // The first-week quarter, said beside the bars so a lower number never
    // reads as a fault (lib/intro-allowance).
    introNote: isAdminPreview ? null : introNote(subscribedAt),
  })
}
