// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE THUMBNAIL ALLOWANCE A MEMBER HAS NOW, counted the way the Thumbnail
// Generator counts it: a lowered cap lands on the member's next billing window
// and the first 7 days run at a quarter (lib/tier effectiveCap). The three
// helpers that render a thumbnail outside the generator (blog heroes, post
// headers, Launchpad product thumbnails) used the raw plan number instead, so
// a free-week member could make 75 there while the generator stopped at about
// 18, and a member still in a window that began before the price drop stopped
// at 75 instead of the allowance they had then (overnight audit, 2026-12-20).

import { TIERS, effectiveCap, billingWindow, normalizeTier } from '@/lib/tier'
import { introStart } from '@/lib/intro-allowance'
import { allowanceOwnerOf } from '@/lib/billing-owner'

export async function thumbnailCap(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sb: any,
  callerId: string,
  callerTier: unknown,
): Promise<{ limit: number | null; periodStart: string | null; periodEnd: string | null }> {
  // A TEAM MEMBER MAKES THUMBNAILS FROM THE OWNER'S ALLOWANCE (Seb,
  // 2026-12-20; lib/team-allowance): the owner's plan, window and first week.
  const userId = await allowanceOwnerOf(callerId)
  // select('*'): a column a migration has not added yet must not empty the read.
  let row: Record<string, unknown> | null = null
  try {
    const { data } = await sb.from('integrations').select('*').eq('user_id', userId).maybeSingle()
    row = (data as Record<string, unknown> | null) ?? null
  } catch { row = null }
  const tier = normalizeTier(userId !== callerId && row ? row.tier : callerTier)
  const raw = TIERS[tier]?.thumbnailsPerMonth ?? null
  const periodStart = (row?.subscription_period_start as string | null | undefined) ?? null
  const periodEnd = (row?.subscription_period_end as string | null | undefined) ?? null
  if (raw === null) return { limit: null, periodStart, periodEnd }
  const winStart = billingWindow({ periodStart, periodEnd }).startISO
  const limit = effectiveCap(
    tier, 'thumbnailsPerMonth', raw, winStart,
    (row?.limits_cohort as string | null | undefined) ?? null,
    introStart(row),
  )
  return { limit, periodStart, periodEnd }
}
