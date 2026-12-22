/**
 * Shared per-tier usage gating for high-cost AI actions that aren't
 * automatically gated by the postsPerMonth / collabsPerMonth caps
 * (thumbnails, metadata regenerations, …).
 *
 * Reads counts straight off the ai_usage telemetry table — one row per
 * billable call — so we don't need a parallel counter to keep in sync.
 *
 * Each high-level action has a "primary feature" name that appears
 * exactly once per generation in ai_usage; counting that feature
 * gives an accurate generations-this-period number even though the
 * generation itself fires multiple model calls.
 */
import { billingWindow, PRO_CAPS } from '@/lib/tier'
import { AMAZON_CLIPS_PER_MONTH } from '@/lib/amazon-plan'

/** Primary ai_usage.feature name that appears once per high-level
 *  generation event. Used as the counter for cap checks. */
export const PRIMARY_FEATURE = {
  /** Thumbnail route runs exactly ONE primary path per generation —
   *  gpt-image-1 (face), Kontext (product), flux-lora (legacy face), or the
   *  Flux Pro fallback — so summing these feature names = total successful
   *  thumbnail generations. */
  thumbnail: ['yt_thumb_gptimage', 'yt_thumb_kontext_image', 'yt_thumb_flux_image', 'yt_thumb_flux_lora_image', 'yt_thumb_nanobanana_image', 'yt_thumb_ideogram_image',
    // The Liftoff / Launchpad product thumbnail (lib/product-thumbnail) is a
    // thumbnail render too, and counts as one.
    'product_thumbnail', 'product_thumbnail_clean'] as string[],
  /** Metadata 5-agent swarm; title_strategist runs exactly once per
   *  generation, so counting it = total successful metadata gens. */
  metadata: ['yt_meta_title_strategist'] as string[],
  /** Native Instagram AI image — Pro-only, separately capped from
   *  YouTube thumbnails (different surface, different aspect ratio). The
   *  product-check re-render counts too: every render is one of the allowance. */
  instagramAi: ['ig_ai_thumbnail_image', 'ig_ai_thumbnail_retry_cost'] as string[],
  /** AI assistant — one row per user message turn. */
  assistant: ['assistant_message'] as string[],
  /** Photobooth headshot — one row per successful generation. */
  photobooth: ['photobooth_image'] as string[],
  /** Shop Burner "Make one from text" CTA box — one row per generation
   *  (the Nano Banana Pro render). Caps the only paid step in the burner. */
  ctaBox: ['cta_sticker_gen'] as string[],
  /** Clip Factory — one row per FINISHED Short (the render step). Counting it =
   *  total Shorts rendered this period. Planning / finding clips is free. */
  short: ['shorts_render'] as string[],
  /** X / Twitter — one row per successfully published tweet. X is the only
   *  channel with a real per-post cost to us ($0.20 on the Pay Per Use plan),
   *  so it's the only social with its own cap. Counting it = tweets this period. */
  x: ['x_post'] as string[],
  /** Storefront Sync CLONED-voice dub, one row per premium dub. No new rows
   *  since 2026-12-20: there are no voice credits and every dub uses the
   *  standard voice. Kept so admin cost dashboards still count the old ones. */
  dub: ['global_sync_dub_cloned'] as string[],
  /** Review editor: one row per edited video, the first time it is read
   *  (lib/review-edit-server). Try again and Make it again never add one. */
  reviewEdit: ['review_edit_video'] as string[],
  /** TRYBE ads the editor edits, counted apart from reviews (Seb,
   *  2026-11-16: "go with 200 trybe edits a month to start and see where this
   *  goes"): one row per TRYBE ad, the first time it is read. */
  trybeEdit: ['review_edit_trybe'] as string[],
}

/** Videos the review editor edits per billing period (Seb, 2026-11-03: "go
 *  with 100 and 25 for free week"). About $0.15 each (Whisper about $0.10,
 *  the plan and B-roll reads about $0.02 measured, the video server the
 *  rest), so 100 is about $15 inside Pro's $130 AI ceiling. The first 7
 *  days run at a quarter, 25 (lib/intro-allowance). Admin unlimited. */
export const REVIEW_EDITS_MONTHLY_CAP = 100
export function reviewEditCapFor(tier: string): number | null {
  return tier === 'admin' ? null : REVIEW_EDITS_MONTHLY_CAP
}

/** TRYBE ads the editor edits per billing period, on their own (Seb,
 *  2026-11-16: "go with 200 trybe edits a month to start"). Measured that day
 *  at about $0.18 of AI each (Whisper as booked $0.10, the plan $0.07), so
 *  200 is about $36, less once the plan works from the script. Raised to 250
 *  (Seb, 2026-11-30: "upgrade Pro to 250") so Pro holds all of TRYBE MVP Plus's
 *  Video Builder (lib/trybe-plan PAID_VIDEOS_MONTHLY), about $45. A quarter
 *  in the first 7 days, 62 (lib/intro-allowance). Admin unlimited. */
export const TRYBE_EDITS_MONTHLY_CAP = 250
export function trybeEditCapFor(tier: string): number | null {
  return tier === 'admin' ? null : TRYBE_EDITS_MONTHLY_CAP
}

/**
 * Finished Shorts a Pro user can render per billing period (admin = unlimited).
 *
 * RAISED FROM 50 (2026-09-18) because a Pro creator was running out mid-period,
 * and because the number was sized against the wrong cost in the first place.
 *
 * Only the RENDER counts here, and the render is the cheap step: the primary
 * engine is self-hosted ffmpeg, booked at $0.01, with a Cloudinary fallback at
 * $0.02. The expensive part of Clip Factory is the SOURCE video (ingest ~$0.06
 * plus transcription ~$0.10), and that is charged once per source no matter how
 * many clips get cut from it.
 *
 * Neither the ingest route nor the plan route checks a cap at all, so source
 * cost has never been bounded by this number. It is bounded by the tier's
 * monthlyAiSpendCeilingUsd, which is the backstop that actually protects us.
 * That is what makes this raise cheap rather than brave: tripling the cap adds
 * at most 100 x $0.02 = $2.00 a month for a creator who maxes it, and moves
 * nothing about the half that costs real money.
 *
 * 150 is five a day for somebody shipping daily, which is the shape of creator
 * this plan is sold to. If it needs to move again, move it here: every surface
 * that states the number reads this constant, and
 * scripts/test-assistant-facts + scripts/test-shorts-cap hold them to it.
 */
export const SHORTS_MONTHLY_CAP = 150

/** Finished clips a plan may render per billing period: Pro 150, the Amazon
 *  plan 50 since it got Clip Factory on 2026-10-05 (lib/amazon-plan), admin
 *  unlimited. Every surface that states or enforces the cap asks this. */
export function shortsCapFor(tier: string): number | null {
  if (tier === 'admin') return null
  return tier === 'amazon' ? AMAZON_CLIPS_PER_MONTH : SHORTS_MONTHLY_CAP
}

/** X posts a Pro user can publish per billing period (admin = unlimited). X is
 *  Pro-only, and each post costs us $0.20, so this bounds our exposure at ~$15
 *  per Pro user per month (100 -> 75, Seb 2026-10-05; 30 at $99, Seb
 *  2026-12-16, lib/tier PRO_CAPS, so $6). */
export const X_MONTHLY_CAP = PRO_CAPS.xPostsPerMonth

/** EVERY PIN COUNTS IN THE PINS ALLOWANCE: product pins ('amazon_pin', the
 *  thumbnail route), since 2026-12-20 (Seb) pins made from blog posts
 *  ('blog_pin', lib/blog-pin-cap), and since 2026-12-22 (Seb) pins made from
 *  Deal Radar ('deal_pin', lib/deal-quick-post). */
export const PIN_FEATURES = ['amazon_pin', 'blog_pin', 'deal_pin']

interface CapCheck {
  used: number
  limit: number | null
  exceeded: boolean
  resetLabel: string
}

/**
 * Count how many `features` calls a user has made in their current
 * billing period and compare against `limit`. For a team member the count is
 * the owner's (lib/team-allowance), so `limit` and the billing period must be
 * the owner's too: read the plan row with lib/billing-owner allowanceOwnerOf.
 *
 * Counts with the service role whatever client is passed (ai_usage has no
 * member read policy). Returns null on DB error — callers should treat that as "not over
 * cap" rather than blocking the user on a telemetry hiccup. Telemetry
 * must never break a paid action.
 */
export async function checkUsageCap(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  userId: string,
  features: string[],
  limit: number | null,
  billingPeriodStart: string | null,
  billingPeriodEnd: string | null,
): Promise<CapCheck | null> {
  if (limit === null) {
    // null = unlimited (admin tier).
    return { used: 0, limit: null, exceeded: false, resetLabel: '' }
  }

  const { startISO, resetLabel } = billingWindow({
    periodStart: billingPeriodStart,
    periodEnd: billingPeriodEnd,
  })

  try {
    // COUNTED WITH THE SERVICE ROLE. ai_usage is service-role only (028: RLS
    // on, no policies), so a member's own client counts zero rows without an
    // error, and every cap read as "nothing used yet". The other limiters
    // (deal-post, find-moments, partner-post) already count this way.
    // `supabase` stays in the signature for the callers; it is not used here.
    void supabase
    const { createAdminClient } = await import('@/lib/supabase/admin')
    // A TEAM MEMBER COUNTS ON THE OWNER'S ALLOWANCE (Seb, 2026-12-20): their
    // uses are recorded under the account they work in (lib/ai-usage), so the
    // count is read there too. TRYBE's own allowances stay on their own plan.
    const { allowanceOwnerOf } = await import('@/lib/billing-owner')
    const { allCountOnOwnPlan } = await import('@/lib/team-allowance')
    const countUser = allCountOnOwnPlan(features) ? userId : await allowanceOwnerOf(userId)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { count } = await (createAdminClient() as any)
      .from('ai_usage')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', countUser)
      .in('feature', features)
      .gte('created_at', startISO)

    const used = count ?? 0
    return { used, limit, exceeded: used >= limit, resetLabel }
  } catch {
    return null
  }
}
