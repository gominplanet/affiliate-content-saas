// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// PINS MADE FROM BLOG POSTS COUNT IN THE PINS A MONTH (Seb, 2026-12-20:
// "Pins made from blog posts should count against the 100 pins a month").
//
// Product pins were the only pins counted (ai_usage 'amazon_pin', written by
// the thumbnail route), so a member could pin every blog post with no end.
// Now each blog pin that reaches Pinterest writes a 'blog_pin' row, the pins
// allowance counts both (PIN_FEATURES), and a blog pin is refused, by the Pin
// button and by a scheduled pin alike, once the month's pins are used.
//
// Counted when the pin is published, not when its design is drawn: the
// prerender cron draws designs ahead of time for scheduled pins, and a design
// nobody posts must not use one of the member's pins.

import { createAdminClient } from '@/lib/supabase/admin'
import { TIERS, normalizeTier, billingWindow, effectiveCap } from '@/lib/tier'
import { introStart } from '@/lib/intro-allowance'
import { checkUsageCap, PIN_FEATURES } from '@/lib/usage-cap'
import { recordUsage } from '@/lib/ai-usage'
import { allowanceOwnerOf } from '@/lib/billing-owner'

/** Why this member cannot post another blog pin this month, or null when
 *  they can. A read that fails allows the pin, as every cap here fails open. */
export async function blogPinCapBlock(callerId: string): Promise<string | null> {
  try {
    // A team member's pins come out of the owner's pins (lib/team-allowance).
    const userId = await allowanceOwnerOf(callerId)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: row } = await (createAdminClient() as any).from('integrations').select('*').eq('user_id', userId).maybeSingle()
    if (!row) return null
    const tier = normalizeTier(row.tier)
    const win = billingWindow({ periodStart: row.subscription_period_start ?? null, periodEnd: row.subscription_period_end ?? null })
    const limit = effectiveCap(tier, 'pinsPerMonth', TIERS[tier].pinsPerMonth, win.startISO, row.limits_cohort ?? null, introStart(row))
    if (limit === null) return null
    const cap = await checkUsageCap(null, userId, PIN_FEATURES, limit, row.subscription_period_start ?? null, row.subscription_period_end ?? null)
    if (!cap || !cap.exceeded) return null
    return `You have used all ${limit} pins on your plan this month${cap.resetLabel ? ` (they come back ${cap.resetLabel})` : ''}. Pins made from blog posts count in the same ${limit} as product pins.`
  } catch {
    return null
  }
}

/** One blog pin posted: counted in the pins allowance. */
export function recordBlogPin(userId: string, tier: string | null | undefined): void {
  recordUsage({ userId, tier: tier ?? null, feature: 'blog_pin', model: 'pinterest-api', images: 1 })
}
