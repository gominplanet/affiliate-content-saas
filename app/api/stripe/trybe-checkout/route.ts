// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// POST /api/stripe/trybe-checkout: starts TRYBE MVP Plus (lib/trybe-plan), at
// TRYBE_PLAN_PRICE ($45 a month or $450 a year), no free week. Its own route, so Pro's checkout is not
// touched. Refused for an account already on TRYBE MVP Plus, on Pro, or with any
// live plan (no second subscription is ever started), and, until the plan is
// on sale (TRYBE_PLAN_LIVE), for everyone but an admin. The Stripe price must
// charge what the page shows, or nothing starts and the team is told.

import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getStripe, isValidPriceId } from '@/lib/stripe'
import { SALES_PAUSED, SALES_PAUSED_MESSAGE } from '@/lib/sales-paused'
import { alertOps } from '@/lib/ops-alert'
import { sendMetaEvent } from '@/lib/meta-capi'
import { normalizeTier } from '@/lib/tier'
import { trybePriceIds, trybePlanOf, trybeCheckoutRefusal, TRYBE_PLAN_PRICE, TRYBE_PLAN_NAME } from '@/lib/trybe-plan'

export async function POST(request: NextRequest) {
  if (SALES_PAUSED) return NextResponse.json({ error: SALES_PAUSED_MESSAGE }, { status: 503 })
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
  const body = await request.json().catch(() => ({})) as { interval?: string }
  const interval: 'month' | 'year' = body.interval === 'year' ? 'year' : 'month'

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
      hasLiveSubscription = subs.data.some((s) => ['active', 'trialing', 'past_due', 'unpaid'].includes(s.status))
    } catch {
      return NextResponse.json({ error: 'MVP could not check your account with Stripe just now. Try again in a minute.' }, { status: 503 })
    }
  }
  const refusal = trybeCheckoutRefusal({ tier, isAdmin: tier === 'admin', hasLiveSubscription, onTrybePlan: trybePlanOf(row) != null })
  if (refusal) return NextResponse.json({ error: refusal }, { status: 400 })

  const priceId = trybePriceIds()[interval]
  if (!isValidPriceId(priceId)) {
    void alertOps(`${TRYBE_PLAN_NAME} price misconfigured, checkout blocked`, `The ${interval} price resolved to "${String(priceId).slice(0, 12)}". Set STRIPE_PRICE_TRYBE${interval === 'year' ? '_ANNUAL' : ''} to a price_ id.`)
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
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    payment_method_types: ['card'],
    line_items: [{ price: priceId, quantity: 1 }],
    ...(customerId ? { customer: customerId } : { customer_email: user.email }),
    metadata: meta,
    subscription_data: { metadata: meta },
    allow_promotion_codes: true,
    success_url: `${appUrl}/trybe?trybe_plan=1`,
    cancel_url: `${appUrl}/trybe-free`,
  })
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
