// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A PAYMENT THAT DID NOT GO THROUGH IS SAID (Seb, 2026-10-27: "douglas got
// declined payment multiple times it seems and is now back to trial due to
// this"). His bank declined the renewal six times over eight days, Stripe
// gave up and cancelled, and MVP moved him to its no-plan state with nothing
// on screen at any point: the webhook marked him past due "so the UI can show
// a warning", and no screen read it. Now:
//   - past due: a banner says the last payment did not go through, that
//     Stripe tries again and the plan ends if every try fails, with Update
//     your card (Stripe's billing portal);
//   - ended for non-payment: a banner says the plan ended because the card was
//     declined, that everything is still here, with Subscribe again.
// A plan the member cancelled is not this, and says nothing. Pure.

export type BillingAlert = { kind: 'past_due'; limited?: boolean; plus?: boolean } | { kind: 'ended_unpaid'; endedAt: string | null }

/** Statuses that mean the last payment did not go through. */
const PAST_DUE = new Set(['past_due', 'unpaid'])

/** A PAID PLAN WHOSE PAYMENT FAILED IS LIMITED UNTIL IT IS PAID (Seb,
 *  2026-12-20: "If a card failed or is past due, the pro member will get
 *  limited until they pay"). Limited means new AI work is paused (lib/ai-spend
 *  spendStatus pastDue); what the member made, their links and their posts
 *  stay. Admin is never limited, and an account on no plan has nothing to
 *  limit.
 *
 *  EVERY PAID PLAN, TRYBE MVP PLUS INCLUDED (Seb, 2026-12-20: "The cards that
 *  are failed should be paused to any card"). Plus is paid on an account with
 *  no tier of its own (lib/trybe-plan), so its failed payment is read from its
 *  own status, integrations.trybe_plan_status. Pure. */
export function pastDueLimits(o: {
  tier: string | null | undefined
  status: string | null | undefined
  trybePlan?: string | null
  trybePlanStatus?: string | null
}): boolean {
  const t = String(o.tier || '').toLowerCase()
  if (t === 'admin') return false
  if (!t || t === 'trial' || t === 'free') return plusPastDue(o)
  return PAST_DUE.has(String(o.status || ''))
}

/** A TRYBE MVP Plus plan whose last payment failed. Pure. */
export function plusPastDue(o: { trybePlan?: string | null; trybePlanStatus?: string | null }): boolean {
  return (o.trybePlan === 'month' || o.trybePlan === 'year') && PAST_DUE.has(String(o.trybePlanStatus || ''))
}

/** What a limited member reads when they ask MVP for new AI work. */
export const PAST_DUE_PAUSE = 'Your last MVP payment did not go through, so new AI work is paused until it is paid. Update your card under Billing and it opens again at once. Everything you made is still here.'

/** The same, for TRYBE MVP Plus. */
export const PLUS_PAST_DUE_PAUSE = 'Your last TRYBE MVP Plus payment did not go through, so new AI work in TRYBE is paused until it is paid. Update your card under Billing and it opens again at once. Everything you made is still here.'


/** The status MVP keeps for a plan Stripe ended because every payment failed. */
export const ENDED_UNPAID = 'canceled_unpaid'
/** An ended plan is said this long, then the account is simply on no plan. */
export const ENDED_SAID_MS = 60 * 86_400_000

/** What to say, from the account's row (and, for a plan ended before MVP kept
 *  the reason, Stripe's own reason). Pure. */
export function billingAlertOf(o: { status: string | null | undefined; tier: string | null | undefined; endedReason?: string | null; endedAt?: string | null; now?: number; trybePlan?: string | null; trybePlanStatus?: string | null }): BillingAlert | null {
  const status = String(o.status || '')
  // A Plus member's failed card arrives here too: the Plus webhook writes the
  // subscription's own status (past_due) beside trybe_plan_status (audit,
  // 2026-12-21). On an account with no tier of its own that is the Plus plan,
  // and its AI work is paused, so it is said as Plus and limited.
  if (PAST_DUE.has(status)) {
    const t = String(o.tier || '').toLowerCase()
    if ((!t || t === 'trial' || t === 'free') && (o.trybePlan === 'month' || o.trybePlan === 'year')) return { kind: 'past_due', limited: true, plus: true }
    return { kind: 'past_due', limited: pastDueLimits({ tier: o.tier, status, trybePlan: o.trybePlan, trybePlanStatus: o.trybePlanStatus }) }
  }
  // TRYBE MVP Plus whose card failed: said, and limited like any paid plan.
  if (plusPastDue(o) && pastDueLimits({ tier: o.tier, status, trybePlan: o.trybePlan, trybePlanStatus: o.trybePlanStatus })) return { kind: 'past_due', limited: true, plus: true }
  const ended = status === ENDED_UNPAID || (status === 'canceled' && o.endedReason === 'payment_failed')
  if (!ended) return null
  const at = Date.parse(String(o.endedAt || ''))
  if (Number.isFinite(at) && (o.now ?? Date.now()) - at > ENDED_SAID_MS) return null
  return { kind: 'ended_unpaid', endedAt: o.endedAt ?? null }
}

/** The banner's words. Pure. */
export function billingAlertWords(a: BillingAlert): { text: string; action: string } {
  if (a.kind === 'past_due' && a.plus) return {
    text: 'Your last TRYBE MVP Plus payment did not go through: your bank declined the card. New AI work in TRYBE is paused until it is paid, and everything you made is still here. Stripe tries again over the next few days, and the plan ends if every try fails. Update your card to open it again at once.',
    action: 'Update your card',
  }
  if (a.kind === 'past_due') return {
    text: a.limited
      ? 'Your last MVP payment did not go through: your bank declined the card. New AI work is paused until it is paid, and everything you made is still here. Stripe tries again over the next few days, and your plan ends if every try fails. Update your card to open it again at once.'
      : 'Your last MVP payment did not go through: your bank declined the card. Stripe tries again over the next few days, and your plan ends if every try fails. Updating the card now keeps everything running.',
    action: 'Update your card',
  }
  const when = a.endedAt ? ` on ${new Date(a.endedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : ''
  return {
    text: `Your MVP plan ended${when} because your bank declined the card and every retry failed. Your posts, links and settings are all still here: subscribe again with a card that works to pick up where you left off.`,
    action: 'Subscribe again',
  }
}
