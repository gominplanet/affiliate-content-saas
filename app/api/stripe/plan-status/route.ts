/**
 * GET /api/stripe/plan-status
 *
 * Read-only. Tells the billing page whether the subscriber has a PENDING
 * end-of-period downgrade queued (via a Stripe subscription schedule, set by
 * the checkout route). Used to show a "Scheduled: moving to X on <date>" note so
 * a downgrade the user queued is visible on every visit, not just at the moment
 * they clicked it. Returns { pendingDowngrade: { tier, effectiveAt } | null }.
 *
 * effectiveAt is unix seconds (the current period end / phase-2 start).
 *
 * Also returns `paying`: what this member is actually charged ({ amountUsd,
 * interval }, from the live subscription's price, after no discounts). The
 * billing page shows that, not the new-member price in lib/tier, because a
 * member who joined Pro at $199 still pays $199 after Pro went to $299.
 *
 * And the free week (lib/guarantee): `freeWeekOffered` is true for an account
 * that was never a Stripe customer, so its start button can say "free week";
 * `freeWeek` is the one running now; `freeWeekRefused` is why this
 * subscription started without one (a card or email that had one before), so
 * a charge after a "$0 today" checkout is explained on the page.
 * `signupDeclined`: why the newest subscription was cancelled at signup, when
 * a repeat free week or trial was charged at once and the card was declined.
 */
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getStripe, isLockedInPrice, SIGNUP_DECLINED_WORDS } from '@/lib/stripe'
import type { Tier } from '@/lib/tier'
import { trybePlanFor } from '@/lib/trybe-plan-server'
import { plusToProWeek } from '@/lib/plus-pro-week'
import { trybeIntervalOfPrice } from '@/lib/trybe-plan'
import { subCancelling } from '@/lib/sub-cancel'

export async function GET() {
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: ig } = await (supabase as any)
      .from('integrations').select('stripe_customer_id').eq('user_id', user.id).maybeSingle()
    const customerId: string | null = ig?.stripe_customer_id ?? null
    // TRYBE MVP Plus (lib/trybe-plan): the paid TRYBE plan on a free tier.
    const trybePlan = await trybePlanFor(createAdminClient(), user.id)
    if (!customerId) return NextResponse.json({ pendingDowngrade: null, paying: null, freeWeekOffered: true, trybePlan })

    const stripe = getStripe()
    const subs = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 20 })
    const live = subs.data.find(s => ['active', 'trialing', 'past_due', 'unpaid'].includes(s.status))
    const livePrice = live?.items?.data?.[0]?.price
    // lockedIn: on a price from before the March 15 change, so plan changes
    // keep that price level (lib/stripe planChangePriceId).
    const paying = livePrice?.unit_amount != null
      ? { amountUsd: livePrice.unit_amount / 100, interval: livePrice.recurring?.interval === 'year' ? 'year' : 'month', lockedIn: isLockedInPrice(livePrice.id) }
      : null
    // THE FREE WEEK (lib/guarantee): when the card is charged, and whether they
    // already cancelled, so the billing page says it in words.
    // A TRYBE MVP Plus subscription in its 3 free days (lib/trybe-plan
    // TRYBE_TRIAL) is said as that plan's free trial, never as Pro's free week.
    const plusTrial = trybeIntervalOfPrice(livePrice?.id) != null
    const freeWeek = live?.status === 'trialing' && live.trial_end
      ? { chargeAt: live.trial_end, amountUsd: livePrice?.unit_amount != null ? livePrice.unit_amount / 100 : null, cancelled: subCancelling(live), plusTrial }
      : null
    let freeWeekRefused: string | null = null
    let plusTrialRefused: string | null = null
    if (live && !freeWeek) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        if (plusTrial) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const { data: row } = await (createAdminClient() as any)
            .from('trybe_plan_trials').select('trial,reason,stripe_subscription_id').eq('user_id', user.id).maybeSingle()
          if (row && row.trial === false && row.stripe_subscription_id === live.id) plusTrialRefused = row.reason || 'This card or email already had a free trial.'
        } else {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: row } = await (createAdminClient() as any)
          .from('creator_trials').select('free_week,reason,stripe_subscription_id').eq('user_id', user.id).maybeSingle()
        if (row && row.free_week === false && row.stripe_subscription_id === live.id) freeWeekRefused = row.reason || 'This card or email already had a free week.'
        }
      } catch { /* the note is extra; the billing page works without it */ }
    }
    // A SIGNUP CANCELLED BECAUSE ITS CARD WAS DECLINED (app/api/stripe/webhook
    // cancelDeclinedSignup): a repeat free week or trial whose first charge did
    // not clear. Said on Billing, so "$0 today" followed by no plan is explained.
    let signupDeclined: string | null = null
    if (!live && subs.data[0]?.status === 'canceled') {
      try {
        const db = createAdminClient() as any // eslint-disable-line @typescript-eslint/no-explicit-any
        const [w, t] = await Promise.all([
          db.from('creator_trials').select('reason,stripe_subscription_id').eq('user_id', user.id).maybeSingle(),
          db.from('trybe_plan_trials').select('reason,stripe_subscription_id').eq('user_id', user.id).maybeSingle(),
        ])
        const hit = [w.data, t.data].find((r: { reason?: string | null; stripe_subscription_id?: string | null } | null) => !!r && r.stripe_subscription_id === subs.data[0].id && String(r.reason || '').includes(SIGNUP_DECLINED_WORDS))
        if (hit) signupDeclined = String(hit.reason)
      } catch { /* the note is extra; the billing page works without it */ }
    }
    // The same fields on every answer, so the TRYBE MVP Plus card and the
    // trial notes never vanish because a subscription has a schedule.
    // A TRYBE MVP Plus member whose first move to Pro monthly would start with
    // Pro's free week (lib/plus-pro-week): the Pro button says so.
    let freeWeekOffered = false
    if (live && plusTrial) {
      try {
        freeWeekOffered = (await plusToProWeek(createAdminClient(), stripe, {
          userId: user.id, email: user.email, customerId, subs: subs.data, live, fromPriceId: livePrice?.id, tier: 'pro', interval: 'month',
        })).ok
      } catch { /* the button then says Select, and Billing's preview says the rest */ }
    }
    const base = { paying, freeWeek, freeWeekRefused, plusTrialRefused, signupDeclined, freeWeekOffered, trybePlan }
    if (!live?.schedule) return NextResponse.json({ pendingDowngrade: null, ...base })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const schedId = typeof live.schedule === 'string' ? live.schedule : (live.schedule as any).id
    const sched = await stripe.subscriptionSchedules.retrieve(schedId)
    if (sched.status !== 'active' && sched.status !== 'not_started') {
      return NextResponse.json({ pendingDowngrade: null, ...base })
    }
    const targetTier = (sched.metadata?.mvp_downgrade_to as Tier | undefined) || null
    const nowSec = Math.floor(Date.now() / 1000)
    // The next phase that hasn't started yet is the queued downgrade.
    const nextPhase = (sched.phases || []).find(p => (p.start_date ?? 0) > nowSec)
    if (!targetTier || !nextPhase) return NextResponse.json({ pendingDowngrade: null, ...base })

    return NextResponse.json({ pendingDowngrade: { tier: targetTier, effectiveAt: nextPhase.start_date }, ...base })
  } catch (err) {
    // Best-effort — never break the billing page over a Stripe hiccup.
    console.error('[plan-status]', err instanceof Error ? err.message : err)
    return NextResponse.json({ pendingDowngrade: null, paying: null })
  }
}
