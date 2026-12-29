// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A CANCEL MADE IN STRIPE'S PORTAL, FOR "WHY MEMBERS CANCEL" (Seb: "the
// second one next"). MVP's own cancel flow saves a row each time; a cancel
// made in Stripe's portal (the backup door, the failed card alert) never
// passed through it, so the team's list was short by those members. Stripe
// tells MVP about every change to a subscription, so the webhook reads a
// portal cancel from that and saves it with the reason Stripe asked for.
//
// HOW A PORTAL CANCEL IS TOLD APART: MVP's flow sets the cancel_at_period_end
// flag; Stripe's portal sets a cancel_at date and leaves the flag false. The
// reason and comment can arrive in a second message a moment after the
// cancel itself, so a row already saved is filled in, never doubled.
// Pure, no imports.

export const PORTAL_OUTCOME = 'cancelled_in_stripe'

export type PortalSub = {
  status?: string | null
  cancel_at_period_end?: boolean | null
  cancel_at?: number | null
  cancellation_details?: { feedback?: string | null; comment?: string | null; reason?: string | null } | null
}

/** Stripe's reasons in MVP's own ids where they mean the same; the rest keep
 *  Stripe's id behind "stripe:" so the list can say them in words. */
export function portalReason(feedback: string | null | undefined): string | null {
  const f = String(feedback || '').trim()
  if (!f) return null
  if (f === 'too_expensive') return 'too_expensive'
  if (f === 'unused') return 'not_using'
  if (f === 'other') return 'other'
  return `stripe:${f.slice(0, 40)}`
}

/** What to save for this message from Stripe, or null when it is not a
 *  portal cancel being made or its reason arriving. `previous` is what the
 *  message says changed (Stripe's previous_attributes). */
export function portalCancelOf(sub: PortalSub, previous: Record<string, unknown> | null | undefined): { reason: string | null; note: string | null; endsAt: number; fresh: boolean } | null {
  if (!sub || sub.cancel_at_period_end === true) return null
  const at = typeof sub.cancel_at === 'number' && sub.cancel_at > 0 ? sub.cancel_at : null
  if (!at || sub.status === 'canceled') return null
  const prev = previous && typeof previous === 'object' ? previous : {}
  const fresh = 'cancel_at' in prev && (prev as { cancel_at?: unknown }).cancel_at == null
  const reasonCame = 'cancellation_details' in prev
  if (!fresh && !reasonCame) return null
  const note = String(sub.cancellation_details?.comment || '').replace(/\s+/g, ' ').trim().slice(0, 500) || null
  return { reason: portalReason(sub.cancellation_details?.feedback), note, endsAt: at, fresh }
}
