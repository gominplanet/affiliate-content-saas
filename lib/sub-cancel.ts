// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// IS THIS STRIPE SUBSCRIPTION SET TO END? (2026-12-27). MVP read only
// cancel_at_period_end, but on the API version MVP uses (flexible billing),
// Stripe's portal records "cancel at the end of the period" as a cancel_at
// date with cancel_at_period_end false. Every portal cancel in Stripe so far
// looks like that, so a cancelled member was shown as renewing: the plan card
// said "Your next payment of $99 is on ...", the free week note said the card
// would be charged, and the row never read 'canceling'. Both ways count here.
//
// No imports: the webhook, plan-status, the cancel route and the period heal
// all read it, and scripts/test-cancel-flow.ts checks it.

export type SubCancelLike = {
  status?: string | null
  cancel_at_period_end?: boolean | null
  cancel_at?: number | null
}

/** Set to end at a date, and not ended yet. An ended subscription is not
 *  "cancelling": it is cancelled. */
export function subCancelling(sub: SubCancelLike | null | undefined): boolean {
  if (!sub) return false
  if (sub.status === 'canceled' || sub.status === 'incomplete_expired') return false
  return !!sub.cancel_at_period_end || (typeof sub.cancel_at === 'number' && sub.cancel_at > 0)
}

/** When a cancelling subscription ends, if Stripe says (unix seconds). */
export function subCancelAt(sub: SubCancelLike | null | undefined): number | null {
  return subCancelling(sub) && typeof sub?.cancel_at === 'number' && sub.cancel_at > 0 ? sub.cancel_at : null
}
