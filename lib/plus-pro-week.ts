// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A TRYBE MVP PLUS MEMBER WHO MOVES TO PRO GETS PRO'S FREE WEEK (Seb,
// 2026-12-20: "A Plus member who upgrades to Pro should get a free week,
// sure").
//
// Plus moves to Pro by changing the price on the member's own subscription
// (app/api/stripe/checkout), which charged the difference at once, so the free
// week Pro starts with never reached a Plus member. Now, on the monthly plan,
// the subscription goes to Pro with 7 free days and the first Pro charge is on
// day 8, less the unused Plus time.
//
// Still one free week per creator, as the signup's own check (app/api/stripe/
// webhook freeWeekAtSignup) has it: no Pro subscription on this customer
// before, no Pro signup of this account on file (creator_trials), and no free
// week or refund on the same card or email under another account. When any
// of that cannot be read, the move is charged as before: a free week is never
// given on a guess.

import { trybeIntervalOfPrice } from '@/lib/trybe-plan'
import { normalizeEmail, priorFreeWeek, type TrialRow, type RefundRow } from '@/lib/creator-refund'
import { FREE_WEEK_DAYS } from '@/lib/guarantee'

type SubLike = { id: string; status: string; items: { data: Array<{ price?: { id?: string | null } | null }> } }

/** Every subscription this customer ever had was TRYBE MVP Plus: no Pro
 *  (or older plan) before, so a Pro free week was never had here. Pure. */
export function onlyPlusBefore(subs: SubLike[]): boolean {
  return subs.every((s) => s.items.data.every((i) => trybeIntervalOfPrice(i.price?.id ?? null) != null))
}

/** Whether this plan change is a Plus member's first move to Pro monthly, the
 *  case the free week applies to. Pure. */
export function plusToProMonthly(o: { fromPriceId: string | null | undefined; tier: string; interval: 'month' | 'year'; status: string }): boolean {
  return trybeIntervalOfPrice(o.fromPriceId ?? null) != null && o.tier === 'pro' && o.interval === 'month' && (o.status === 'active' || o.status === 'trialing')
}

/** When the free week's first charge falls, as Stripe's trial_end. Pure. */
export function freeWeekEnd(nowMs: number = Date.now()): number {
  return Math.floor(nowMs / 1000) + FREE_WEEK_DAYS * 86_400
}

export interface PlusProWeek { ok: boolean; why: string; email: string | null; card: string | null }

/** The full check, for the preview, the plan change and Billing. */
export async function plusToProWeek(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any, stripe: any,
  o: { userId: string; email: string | null | undefined; customerId: string; subs: SubLike[]; live: SubLike; fromPriceId: string | null | undefined; tier: string; interval: 'month' | 'year' },
): Promise<PlusProWeek> {
  const email = normalizeEmail(o.email ?? null)
  const no = (why: string, card: string | null = null): PlusProWeek => ({ ok: false, why, email, card })
  if (!plusToProMonthly({ fromPriceId: o.fromPriceId, tier: o.tier, interval: o.interval, status: o.live.status })) return no('Not a TRYBE MVP Plus member moving to Pro monthly.')
  if (!onlyPlusBefore(o.subs)) return no('This account was on Pro before.')
  let card: string | null = null
  try {
    const pm = (await stripe.paymentMethods.list({ customer: o.customerId, type: 'card', limit: 1 }))?.data?.[0]
    card = pm?.card?.fingerprint ?? null
  } catch { /* matched on the email alone, as the signup check does */ }
  try {
    const own = await admin.from('creator_trials').select('user_id').eq('user_id', o.userId).limit(1)
    if (own.error) return no('The free week could not be checked.', card)
    if ((own.data ?? []).length) return no('This account started Pro before.', card)
    const or = [email ? `email_norm.eq.${email}` : '', card ? `card_fingerprint.eq.${card}` : ''].filter(Boolean).join(',')
    if (or) {
      const [t, r] = await Promise.all([
        admin.from('creator_trials').select('user_id,email_norm,card_fingerprint').or(or).limit(20),
        admin.from('creator_refunds').select('user_id,email_norm,card_fingerprint,youtube_channel_id,amazon_tag,storefront,refunded_at').or(or).limit(20),
      ])
      if (t.error) return no('The free week could not be checked.', card)
      const reason = priorFreeWeek(o.userId, { email, card }, (t.data ?? []) as TrialRow[], (r.data ?? []) as RefundRow[])
      if (reason) return no(reason, card)
    }
  } catch {
    return no('The free week could not be checked.', card)
  }
  return { ok: true, why: 'First move from TRYBE MVP Plus to Pro.', email, card }
}

/** Kept so the next free week on this card or email is matched, as every
 *  signup's is. Never fails the plan change. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function recordPlusProWeek(admin: any, o: { userId: string; customerId: string; subscriptionId: string; week: PlusProWeek }): Promise<void> {
  try {
    await admin.from('creator_trials').upsert({
      user_id: o.userId, email_norm: o.week.email, card_fingerprint: o.week.card,
      stripe_customer_id: o.customerId, stripe_subscription_id: o.subscriptionId,
      free_week: true, reason: 'Moved from TRYBE MVP Plus to Pro.',
    }, { onConflict: 'user_id' })
  } catch { /* the plan change is what matters */ }
}
