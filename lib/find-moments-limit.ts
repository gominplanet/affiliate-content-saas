// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// HOW MANY "FIND MOMENTS" SEARCHES. Each Clip Factory search pulls the video,
// transcribes it and runs the planner (up to about $0.20; a repeat on a video
// already transcribed is about $0.03), and it had no limit of its own.
//
//   New Pro members      60 a month, in their billing period. Seb, 2026-10-05:
//                        moving from 10 a day (up to 300 a month, $60 maxed)
//                        to 60 a month is what pays for keeping Pro at 100
//                        generations.
//   The Amazon plan      20 a month (lib/amazon-plan), since it got Clip
//                        Factory on 2026-10-05.
//   Pro members from     10 a day, the limit set the same morning, since they
//   before that day      keep their limits for good (migration 405 cohort).
//
// Counted once per search that found moments; "Post the whole video" is not a
// search and is not counted. Admin is not limited. The refusal says when the
// next one is available.

import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordUsageNow } from '@/lib/ai-usage'
import { allowanceOwnerOf } from '@/lib/billing-owner'
import { normalizeTier, billingWindow, LEGACY_PRO_COHORT, PRO_CAPS, PRO_199_CAPS, windowBeganBeforePro99 } from '@/lib/tier'
import { introCap, withIntroNote, introStart } from '@/lib/intro-allowance'
import { PRO_99_LIVE } from '@/lib/price-schedule'
import { utcDayStart } from '@/lib/partner-post-limit'
import { AMAZON_FIND_MOMENTS_PER_MONTH } from '@/lib/amazon-plan'

// 60 a month at $199, 30 at $99 (Seb, 2026-12-16, lib/tier PRO_CAPS).
export const FIND_MOMENTS_PER_MONTH = PRO_CAPS.findMomentsPerMonth
export const FIND_MOMENTS_PER_DAY_LEGACY = 10
export const FIND_MOMENTS_FEATURE = 'shorts_find'

/** Which allowance a member is on. Pure. */
export function findMomentsAllowance(cohort: string | null | undefined, tier?: string | null, windowStartISO?: string | null): { limit: number; per: 'day' | 'month' } {
  // The Amazon plan got Clip Factory on 2026-10-05 with its own allowance.
  if (tier === 'amazon') return { limit: AMAZON_FIND_MOMENTS_PER_MONTH, per: 'month' }
  // At $99 everyone is on the monthly allowance, the legacy daily one included,
  // from the first billing month that began after the drop (lib/tier).
  if (PRO_99_LIVE) {
    if (!windowBeganBeforePro99(windowStartISO)) return { limit: FIND_MOMENTS_PER_MONTH, per: 'month' }
    if (cohort !== LEGACY_PRO_COHORT) return { limit: PRO_199_CAPS.findMomentsPerMonth, per: 'month' }
  }
  return cohort === LEGACY_PRO_COHORT
    ? { limit: FIND_MOMENTS_PER_DAY_LEGACY, per: 'day' }
    : { limit: FIND_MOMENTS_PER_MONTH, per: 'month' }
}

export async function findMomentsLimit(callerId: string, callerTier: unknown): Promise<NextResponse | null> {
  try {
    // A team member searches from the owner's allowance, on the owner's plan
    // (Seb, 2026-12-20; lib/team-allowance).
    const userId = await allowanceOwnerOf(callerId)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = createAdminClient() as any
    // '*' so limits_cohort (migration 405) is read when present.
    const { data: row } = await db.from('integrations').select('*').eq('user_id', userId).maybeSingle()
    const rawTier = userId !== callerId ? row?.tier : callerTier
    if (normalizeTier(rawTier) === 'admin') return null
    const win = billingWindow({ periodStart: row?.subscription_period_start ?? null, periodEnd: row?.subscription_period_end ?? null })
    const allowance = findMomentsAllowance(row?.limits_cohort as string | null | undefined, normalizeTier(rawTier), win.startISO)
    const per = allowance.per
    // A quarter of the month in the member's first 7 days (lib/intro-allowance).
    const subscribedAt = introStart(row)
    const limit = per === 'month' ? (introCap(allowance.limit, subscribedAt) ?? allowance.limit) : allowance.limit
    const since = per === 'day' ? utcDayStart().toISOString() : win.startISO
    const { count } = await db.from('ai_usage')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId).eq('feature', FIND_MOMENTS_FEATURE)
      .gte('created_at', since)
    if ((count ?? 0) < limit) return null
    return NextResponse.json({
      error: per === 'day'
        ? `You've found moments ${limit} times today, the daily limit. Your clips are all still here; you can find more after midnight UTC.`
        : withIntroNote(`You've found moments ${limit} times this billing period, the monthly limit. Your clips are all still here; it resets ${win.resetLabel || 'with your next billing period'}.`, subscribedAt),
      limitReached: true, cap: 'shorts_find',
    }, { status: 429 })
  } catch { return null } // a counting hiccup never blocks a paid action
}

/** Awaited (lib/ai-usage recordUsageNow): the counted row is written before
 *  the answer goes back. Fire-and-forget, the write could be lost when the
 *  function froze after replying, and a second search pressed right after
 *  read the old count (overnight audit, 2026-12-20). */
export async function recordFindMoments(userId: string, rawTier: unknown): Promise<void> {
  await recordUsageNow({ userId, tier: normalizeTier(rawTier), feature: FIND_MOMENTS_FEATURE, model: 'counter', images: 0 })
}
