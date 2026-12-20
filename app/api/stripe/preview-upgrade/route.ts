/**
 * POST /api/stripe/preview-upgrade  { tier, interval? }
 *
 * Tells an existing subscriber, BEFORE they confirm, what a plan change will
 * cost them today — the prorated amount Stripe would invoice immediately on an
 * upgrade (mirrors the checkout route's `always_invoice` behavior), or that a
 * downgrade is a deferred credit with no charge now. Read-only: it previews the
 * invoice via Stripe, it never bills. This is the fix for "why was I charged
 * $X?" — the number is shown up front.
 *
 * Returns one of:
 *   { kind: 'new' }                              new subscriber → Checkout (price shown there)
 *   { kind: 'same' }                             already on this plan
 *   { kind: 'upgrade', chargeNow, nextPrice }    immediate prorated charge (dollars); null if preview unavailable
 *     with { freeWeek: true, chargeAt } when a TRYBE MVP Plus member's first
 *     move to Pro monthly starts with Pro's free week (lib/plus-pro-week)
 *   { kind: 'downgrade', nextPrice }             credit applied to next invoice, no charge today
 * Upgrade and downgrade also carry { interval, fellBackToMonthly }: the
 * interval nextPrice is per, and whether a yearly member is being moved to
 * monthly because the plan has no yearly price.
 */
import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { getStripe, PRICE_IDS, PRICE_ID_LIST, planChangeTarget } from '@/lib/stripe'
import type { Tier } from '@/lib/tier'
import { toUserMessage } from '@/lib/friendly-error'
import { trybeIntervalOfPrice } from '@/lib/trybe-plan'
import { createAdminClient } from '@/lib/supabase/admin'
import { plusToProWeek, freeWeekEnd } from '@/lib/plus-pro-week'

export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { tier, interval } = await request.json() as { tier: Tier; interval?: unknown }
    const priceId = PRICE_IDS[tier as keyof typeof PRICE_IDS]
    if (!priceId) return NextResponse.json({ error: 'Invalid tier' }, { status: 400 })

    const stripe = getStripe()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: ig } = await (supabase as any)
      .from('integrations').select('stripe_customer_id').eq('user_id', user.id).maybeSingle()
    const customerId: string | null = ig?.stripe_customer_id ?? null
    if (!customerId) return NextResponse.json({ kind: 'new' })

    const subs = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 20 })
    const live = subs.data.find(s => ['active', 'trialing', 'past_due', 'unpaid'].includes(s.status))
    const item = live?.items.data[0]
    if (!live || !item) return NextResponse.json({ kind: 'new' })
    // SAME FUNCTION, SAME INPUTS AS CHECKOUT, so the price quoted here is the
    // price charged: current interval unless one was picked, and a member from
    // before the March 15 change keeps that price level (lib/stripe).
    const change = planChangeTarget(tier, interval, item.price)
    const changePriceId = change.priceId ?? priceId
    // Checkout treats any price this tier has had at the same interval as
    // "already on it", so the preview must too, not quote an upgrade.
    const sameInterval = (item.price?.recurring?.interval ?? 'month') === change.interval
    const tierIds = PRICE_ID_LIST[tier as keyof typeof PRICE_ID_LIST] ?? []
    if (item.price?.id === changePriceId || (sameInterval && !!item.price?.id && tierIds.includes(item.price.id))) {
      return NextResponse.json({ kind: 'same' })
    }
    const billing = { interval: change.interval, fellBackToMonthly: change.fellBackToMonthly }

    const newPrice = await stripe.prices.retrieve(changePriceId)
    const nextPrice = (newPrice.unit_amount ?? 0) / 100
    const isUpgrade = (newPrice.unit_amount ?? 0) > (item.price?.unit_amount ?? 0)

    // Downgrade → takes effect at PERIOD END. Nothing is charged now; the
    // customer keeps their current plan until the paid period lapses, then moves
    // to the lower one (the checkout route schedules this).
    if (!isUpgrade) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const effectiveAt = (live as any).current_period_end ?? null
      return NextResponse.json({ kind: 'downgrade', nextPrice, effectiveAt, ...billing })
    }

    // Upgrade → preview the invoice Stripe would raise immediately. amount_due
    // is the prorated charge (rest-of-cycle difference + the new period, as on
    // the real invoice). Best-effort: if the preview can't be built we still let
    // the UI confirm, just without a number.
    // A Plus member's first move to Pro monthly starts with Pro's free week
    // (lib/plus-pro-week), checked exactly as the change itself checks it.
    const week = await plusToProWeek(createAdminClient(), stripe, {
      userId: user.id, email: user.email, customerId, subs: subs.data, live, fromPriceId: item.price?.id, tier, interval: change.interval,
    })
    if (week.ok) return NextResponse.json({ kind: 'upgrade', chargeNow: 0, nextPrice, freeWeek: true, chargeAt: freeWeekEnd(), ...billing })

    let chargeNow: number | null = null
    try {
      // createPreview is the modern upcoming-invoice preview (Stripe ≥ 2025).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const preview = await (stripe.invoices as any).createPreview({
        customer: customerId,
        subscription: live.id,
        subscription_details: {
          items: [{ id: item.id, price: changePriceId }],
          proration_behavior: 'always_invoice',
          proration_date: Math.floor(Date.now() / 1000),
          // A TRYBE MVP Plus trial moving to Pro ends its free days now, as
          // checkout does, so the number quoted is the charge made today.
          ...(live.status === 'trialing' && trybeIntervalOfPrice(item.price?.id) != null ? { trial_end: 'now' } : {}),
        },
      })
      const due = Number(preview?.amount_due)
      if (Number.isFinite(due)) chargeNow = Math.max(0, due) / 100
    } catch (e) {
      console.error('[preview-upgrade] createPreview failed', e instanceof Error ? e.message : e)
    }

    return NextResponse.json({ kind: 'upgrade', chargeNow, nextPrice, ...billing })
  } catch (err) {
    console.error('[preview-upgrade]', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: toUserMessage(err, "Couldn't preview that change just now. Please try again in a moment.") }, { status: 500 })
  }
}
