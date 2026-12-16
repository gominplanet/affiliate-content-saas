// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// POST /api/stripe/trybe-checkout: starts TRYBE MVP Plus (lib/trybe-plan), at
// TRYBE_PLAN_PRICE ($39 a month, monthly only since 2026-12-16: a yearly
// checkout is refused while TRYBE_PLAN_YEARLY is off). Its own route, so Pro's checkout is not
// touched. THREE DAYS FREE on the monthly plan, ONE TRIAL PER CREATOR matched
// on card and email (lib/trybe-plan TRYBE_TRIAL, Seb 2026-12-03): an account
// or email already in trybe_plan_trials starts charged here, and the webhook
// charges at once a card that had a trial. The card is taken, nothing is
// charged until day 4. The yearly plan is charged at signup. Refused for an account already on TRYBE MVP Plus, on Pro, or with any
// live plan (no second subscription is ever started, including one Stripe
// holds under the member's email that the webhook has not linked yet), and,
// until the plan is on sale (TRYBE_PLAN_LIVE), for everyone but an admin. The
// Stripe price must charge what the page shows, or nothing starts and the team is told.
//
// A REFERRED BUYER GETS THE AFFILIATE'S DISCOUNT (Seb, 2026-12-08: "Yes, give
// the referred plus buyers the 20%"), as on Pro: Rewardful's coupon from the
// browser, applied only when lib/coupon-guard approves it (Seb's list, or mild:
// at most 30% and never forever). A coupon Stripe will not take on this price
// never stops the sale: the checkout opens without it and the team is told.
//
// GET /api/stripe/trybe-checkout: whether the monthly plan starts with the
// free days for this account, so the button says what the checkout will do.

import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getStripe, isValidPriceId, liveSubscriptionForEmail, LIVE_CHECKOUT_STATUSES, UNLINKED_SUBSCRIPTION_WORDS } from '@/lib/stripe'
import { SALES_PAUSED, SALES_PAUSED_MESSAGE } from '@/lib/sales-paused'
import { alertOps } from '@/lib/ops-alert'
import { couponToApply } from '@/lib/coupon-guard'
import { sendMetaEvent } from '@/lib/meta-capi'
import { normalizeTier } from '@/lib/tier'
import { trybePriceIds, trybePlanOf, trybeCheckoutRefusal, trybeTrialAtCheckout, TRYBE_PLAN_PRICE, TRYBE_PLAN_YEARLY, TRYBE_PLAN_NAME, TRYBE_TRIAL_DAYS, TRYBE_TRIAL_CHECKOUT_NOTE } from '@/lib/trybe-plan'
import { trybeTrialHadBefore } from '@/lib/trybe-plan-server'

export async function GET() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
  const hadTrial = await trybeTrialHadBefore(createAdminClient(), { userId: user.id, email: user.email })
  return NextResponse.json({ trial: trybeTrialAtCheckout({ interval: 'month', hadTrial }) })
}

export async function POST(request: NextRequest) {
  if (SALES_PAUSED) return NextResponse.json({ error: SALES_PAUSED_MESSAGE }, { status: 503 })
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
  const body = await request.json().catch(() => ({})) as { interval?: string; referral?: unknown; couponId?: unknown }
  // Rewardful's referral id (a UUID) from the affiliate's link, read in the
  // browser; anything else is ignored, never passed to Stripe.
  const referral = typeof body.referral === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.referral.trim()) ? body.referral.trim() : null
  const interval: 'month' | 'year' = body.interval === 'year' ? 'year' : 'month'
  if (interval === 'year' && !TRYBE_PLAN_YEARLY) return NextResponse.json({ error: `${TRYBE_PLAN_NAME} is sold by the month only, at $${TRYBE_PLAN_PRICE.month} a month.` }, { status: 400 })

  const admin = createAdminClient() as any // eslint-disable-line @typescript-eslint/no-explicit-any
  const { data: row } = await admin.from('integrations').select('*').eq('user_id', user.id).maybeSingle()
  const tier = normalizeTier(row?.tier)
  const customerId: string | null = row?.stripe_customer_id ?? null
  const stripe = getStripe()

  // A live plan on this customer means no second subscription is started.
  let hasLiveSubscription = false
  if (customerId) {
    try {
      const subs = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 20 })
      hasLiveSubscription = subs.data.some((s) => (LIVE_CHECKOUT_STATUSES as readonly string[]).includes(s.status))
    } catch {
      return NextResponse.json({ error: 'MVP could not check your account with Stripe just now. Try again in a minute.' }, { status: 503 })
    }
  }
  const refusal = trybeCheckoutRefusal({ tier, isAdmin: tier === 'admin', hasLiveSubscription, onTrybePlan: trybePlanOf(row) != null })
  if (refusal) return NextResponse.json({ error: refusal }, { status: 400 })
  // NOTHING LIVE ON FILE: a checkout that finished seconds ago (Pro's makes a
  // new Stripe customer) is not linked until its webhook lands, so Stripe is
  // asked by email before a second subscription starts.
  if (!hasLiveSubscription && await liveSubscriptionForEmail(stripe, user.email)) {
    return NextResponse.json({ error: UNLINKED_SUBSCRIPTION_WORDS }, { status: 409 })
  }

  const priceId = trybePriceIds()[interval]
  if (!isValidPriceId(priceId)) {
    void alertOps(`${TRYBE_PLAN_NAME} price misconfigured, checkout blocked`, `The ${interval} price resolved to "${String(priceId).slice(0, 12)}". Set STRIPE_PRICE_TRYBE_${interval === 'year' ? 'ANNUAL' : 'MONTH'} to a price_ id, or TRYBE_MONTH_PRICE_ID in lib/trybe-plan.`)
    return NextResponse.json({ error: 'Billing for TRYBE MVP Plus is unavailable for a moment. The team has been told.' }, { status: 503 })
  }
  // THE PRICE MUST CHARGE WHAT THE PAGE SHOWS.
  const want = TRYBE_PLAN_PRICE[interval] * 100
  try {
    const price = await stripe.prices.retrieve(priceId)
    const interv = price.recurring?.interval
    if (price.unit_amount !== want || interv !== interval || price.currency !== 'usd' || !price.active) {
      void alertOps(`${TRYBE_PLAN_NAME} price does not match the page, checkout blocked`, `${priceId} charges ${price.unit_amount} ${price.currency} every ${interv} (active ${price.active}); the page shows ${want} usd every ${interval}.`)
      return NextResponse.json({ error: 'Checkout is paused while the price is checked. The team has been told.' }, { status: 503 })
    }
  } catch (e) {
    return NextResponse.json({ error: `MVP could not reach Stripe just now (${e instanceof Error ? e.message : 'no answer'}). Try again in a minute.` }, { status: 503 })
  }

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://www.mvpaffiliate.io').replace(/\/+$/, '')
  const fbp = request.cookies.get('_fbp')?.value || ''
  const fbc = request.cookies.get('_fbc')?.value || ''
  const meta = { user_id: user.id, mvp_plan: 'trybe', ...(fbp ? { fbp } : {}), ...(fbc ? { fbc } : {}) }
  // THE 3 FREE DAYS: the card is always taken, Stripe's own page says what it
  // pays and when, and a trial that ends with no card is cancelled, never billed.
  // One per creator: this account or its email in trybe_plan_trials starts charged.
  const hadTrial = interval === 'month' ? await trybeTrialHadBefore(admin, { userId: user.id, email: user.email }) : false
  const trial = trybeTrialAtCheckout({ interval, hadTrial })
  const couponId = typeof body.couponId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(body.couponId.trim()) ? body.couponId.trim() : null
  const approvedCoupon = await couponToApply(stripe, couponId, 'trybe-checkout')
  const open = (coupon: string | null) => stripe.checkout.sessions.create({
    mode: 'subscription',
    payment_method_types: ['card'],
    ...(trial ? { payment_method_collection: 'always' as const, custom_text: { submit: { message: TRYBE_TRIAL_CHECKOUT_NOTE } } } : {}),
    line_items: [{ price: priceId, quantity: 1 }],
    ...(customerId ? { customer: customerId } : { customer_email: user.email }),
    metadata: meta,
    subscription_data: {
      metadata: meta,
      ...(trial ? { trial_period_days: TRYBE_TRIAL_DAYS, trial_settings: { end_behavior: { missing_payment_method: 'cancel' as const } } } : {}),
    },
    // The affiliate's discount applied, or the promotion code box (Stripe takes one or the other).
    ...(coupon ? { discounts: [{ coupon }] } : { allow_promotion_codes: true }),
    // Rewardful affiliate attribution, exactly as Pro's checkout: Rewardful's
    // Stripe webhook reads client_reference_id to credit the affiliate.
    ...(referral ? { client_reference_id: referral } : {}),
    success_url: `${appUrl}/trybe?trybe_plan=1${trial ? '&trial=1' : ''}`,
    cancel_url: `${appUrl}/trybe-free`,
  })
  let session: Awaited<ReturnType<typeof open>>
  try {
    session = await open(approvedCoupon)
  } catch (e) {
    if (!approvedCoupon) throw e
    void alertOps(`${TRYBE_PLAN_NAME} checkout opened without the affiliate's discount`, `Stripe would not apply coupon ${approvedCoupon} to the ${interval} price (${e instanceof Error ? e.message.slice(0, 200) : 'no answer'}). The buyer saw the normal price with the promotion code box; the affiliate is still credited.`)
    session = await open(null)
  }
  await sendMetaEvent({
    eventName: 'InitiateCheckout',
    eventId: `cs_init_${session.id}`,
    value: TRYBE_PLAN_PRICE[interval],
    currency: 'USD',
    email: user.email,
    externalId: user.id,
    fbp, fbc,
    clientIpAddress: request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '',
    clientUserAgent: request.headers.get('user-agent') || '',
    custom: { tier: 'trybe', content_name: TRYBE_PLAN_NAME },
  })
  return NextResponse.json({ url: session.url })
}
