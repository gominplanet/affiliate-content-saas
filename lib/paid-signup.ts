// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A PAID SIGNUP CONFIRMS THE EMAIL FIRST (Seb, 2026-12-20: "For the paid
// signups, we should always send a confirmation email first to make sure it's
// the right email").
//
// The paid signup (/api/auth/signup-paid) made the account already confirmed
// and sent the buyer straight to Stripe, so a mistyped address became a paying
// account nobody could sign in to or reach: the receipt, the free week emails
// and a password reset all went to the wrong inbox.
//
// Now a paid signup is the same Supabase signup a free one is, with its
// confirmation email (and Supabase's own captcha and limits). The link in that
// email signs the buyer in and opens Billing with the plan they chose, which
// starts the checkout at once. The plan, the billing interval and the
// affiliate referral ride in the account's metadata, so they survive the email
// even when the link is opened on another device.
//
// No imports: the signup form, Billing and the checkout route all read it.

/** On: paid signups confirm the email before checkout. Off: the old one step
 *  flow (/api/auth/signup-paid), which refuses while this is on. */
export const PAID_SIGNUP_CONFIRMS_EMAIL = true

export type PaidInterval = 'month' | 'year'

/** Where the confirmation link lands: Billing, told to open this plan's
 *  checkout. */
export function paidCheckoutPath(tier: string, interval: PaidInterval): string {
  return `/billing?checkout=${encodeURIComponent(tier)}&interval=${interval}`
}

/** The checkout Billing is asked to open, read from its address, or null. Only
 *  a plan in `sellable` is accepted. */
export function checkoutFromQuery(q: URLSearchParams, sellable: readonly string[]): { tier: string; interval: PaidInterval } | null {
  const tier = (q.get('checkout') || '').trim()
  if (!tier || !sellable.includes(tier)) return null
  return { tier, interval: q.get('interval') === 'year' ? 'year' : 'month' }
}

/** The signup's metadata keys for the plan and the affiliate (Rewardful)
 *  referral and coupon. */
export const SIGNUP_META = {
  plan: 'signup_plan',
  interval: 'signup_interval',
  referral: 'signup_referral',
  coupon: 'signup_coupon',
} as const

/** A short id-like string from metadata, or null. Referral and coupon ids are
 *  never long and never carry spaces. */
export function metaId(v: unknown): string | null {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(v) ? v : null
}

/** What a refused one step signup says. */
export const PAID_SIGNUP_CONFIRM_FIRST = 'Signing up now confirms your email first. Refresh this page and sign up again: we email you a link, and it opens checkout.'
