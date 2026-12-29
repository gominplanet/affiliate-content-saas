// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHICH STRIPE PORTAL A MEMBER IS SENT TO (Seb: "yes add the second portal").
// MVP's own cancel flow asks why and offers the other plan; Stripe's portal
// cancels without either. So when a member's cancel card is on the page, its
// "Card and invoices" button opens a portal that has no cancel button. Every
// other door (the page's backup when the card cannot load a plan, the failed
// card alert) keeps Stripe's default portal, where cancelling is on, so no
// member is ever left without a way to cancel. No imports.

/** Stripe's portal setup with cancelling off: card, invoices and details only. */
export const PORTAL_NO_CANCEL_ID = 'bpc_1Us8OB2KmjmdOzcfnAP0MG3s'

/** The setup to ask Stripe for: the no-cancel one only when MVP's own cancel
 *  card is showing, else none (Stripe's default). */
export function portalSetupFor(body: unknown): string | null {
  const b = body && typeof body === 'object' ? body as { cancelInMvp?: unknown } : {}
  return b.cancelInMvp === true ? PORTAL_NO_CANCEL_ID : null
}
