// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// MVP'S OWN CANCEL FLOW (lib/cancel-flow; Seb, 2026-12-25).
//
// GET  /api/stripe/cancel  the member's plan as the Plan & Billing card shows
//      it, read live from Stripe: Pro or TRYBE MVP Plus, free days or paid,
//      the next charge, a cancel already made, a move to Plus already queued.
//
// POST /api/stripe/cancel  { action, reason?, note? }
//      cancel       cancel at the end of the free days or of what was paid for
//                   (Stripe's cancel_at_period_end; a cancel made in Stripe's
//                   portal is a cancel_at date, lib/sub-cancel, and counts
//                   the same). Nothing more is charged and
//                   nothing is refunded. A queued move to Plus is dropped.
//      keep         undo that cancel while the plan is still on
//      switch       Pro moves to TRYBE MVP Plus ($39 a month) when Pro's paid
//                   time or free week ends: a Stripe schedule keeps today's Pro
//                   price to that day, then the same subscription bills Plus.
//                   The webhook lowers the tier when Plus starts.
//      undo_switch  drop that queued move; Pro carries on
//      stay         the member pressed Keep my plan in Before you go; only the
//                   reason is saved
//
// Every reason is saved in plan_cancellations (migration 508), and with a
// cancel it is also put on Stripe's own cancellation details, so it is kept
// even before that table exists. A failed save never stops the cancel.
//
// Only active and free-days plans are handled here. A plan whose payment
// failed is cancelled in Stripe's portal (Card and invoices), where the unpaid
// invoice is shown too. Until CANCEL_FLOW_OPEN only the team may act.

import { NextRequest, NextResponse } from 'next/server'
import type Stripe from 'stripe'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getStripe, PRICE_ID_LIST } from '@/lib/stripe'
import { normalizeTier } from '@/lib/tier'
import { trybeIntervalOfPrice, trybePriceIds, TRYBE_PLAN_PRICE, TRYBE_PLAN_LIVE, TRYBE_PLAN_NAME } from '@/lib/trybe-plan'
import { cancelFlowFor, isReasonId, cleanNote, endsAt, type CancelPlan, type ReasonId } from '@/lib/cancel-flow'
import { alertOps } from '@/lib/ops-alert'
import { subCancelling, subCancelAt } from '@/lib/sub-cancel'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const LIVE = ['active', 'trialing', 'past_due', 'unpaid']
const T = { timeout: 20_000 }
// Stripe's own reasons, so the dashboard shows ours too.
const STRIPE_FEEDBACK: Record<ReasonId, Stripe.SubscriptionUpdateParams.CancellationDetails.Feedback> = {
  too_expensive: 'too_expensive', only_trybe: 'missing_features', not_using: 'unused',
  cant_connect: 'too_complex', no_results: 'low_quality', other: 'other',
}

type Ctx = { userId: string; tier: string; customerId: string | null }

async function who(): Promise<Ctx | NextResponse> {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'You are signed out of MVP. Sign in again, then try once more.' }, { status: 401 })
  const { data: row } = await (createAdminClient() as any) // eslint-disable-line @typescript-eslint/no-explicit-any
    .from('integrations').select('tier, stripe_customer_id').eq('user_id', user.id).maybeSingle()
  return { userId: user.id, tier: normalizeTier(row?.tier), customerId: row?.stripe_customer_id ?? null }
}

function kindOf(priceId: string | undefined): CancelPlan['kind'] | null {
  if (!priceId) return null
  if (trybeIntervalOfPrice(priceId)) return 'plus'
  return PRICE_ID_LIST.pro.includes(priceId) ? 'pro' : null
}

async function liveSub(stripe: Stripe, customerId: string): Promise<Stripe.Subscription | null> {
  const subs = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 20 }, T)
  return subs.data.find((s) => LIVE.includes(s.status)) ?? null
}

/** The queued move to Plus on this subscription, as the day Plus starts. */
async function switchAt(stripe: Stripe, sub: Stripe.Subscription): Promise<{ at: number | null; scheduleId: string | null }> {
  if (!sub.schedule) return { at: null, scheduleId: null }
  const id = typeof sub.schedule === 'string' ? sub.schedule : sub.schedule.id
  try {
    const sched = await stripe.subscriptionSchedules.retrieve(id, {}, T)
    if (sched.metadata?.mvp_switch_to !== 'trybe_plus' || (sched.status !== 'active' && sched.status !== 'not_started')) return { at: null, scheduleId: id }
    const now = Math.floor(Date.now() / 1000)
    const next = (sched.phases || []).find((p) => (p.start_date ?? 0) > now)
    return { at: next?.start_date ?? null, scheduleId: id }
  } catch { return { at: null, scheduleId: id } }
}

async function summarize(stripe: Stripe, sub: Stripe.Subscription): Promise<CancelPlan | null> {
  const item = sub.items.data[0]
  const kind = kindOf(item?.price?.id)
  if (!kind || !LIVE.includes(sub.status)) return null
  const sw = kind === 'pro' ? await switchAt(stripe, sub) : { at: null }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const periodEnd = (item as any)?.current_period_end ?? (sub as any).current_period_end ?? null
  const status = sub.status as CancelPlan['status']
  return {
    kind,
    interval: item?.price?.recurring?.interval === 'year' ? 'year' : 'month',
    status,
    amountUsd: item?.price?.unit_amount != null ? item.price.unit_amount / 100 : null,
    trialEnd: sub.status === 'trialing' ? sub.trial_end ?? null : null,
    periodEnd: typeof periodEnd === 'number' ? periodEnd : null,
    cancelAtPeriodEnd: subCancelling(sub),
    cancelAt: subCancelAt(sub),
    switchToPlusAt: sw.at,
    canSwitchToPlus: kind === 'pro' && TRYBE_PLAN_LIVE && (status === 'active' || status === 'trialing') && !sw.at,
  }
}

async function record(userId: string, plan: CancelPlan, subId: string, outcome: string, reason: ReasonId | null, note: string | null, at: number | null): Promise<boolean> {
  try {
    const { error } = await (createAdminClient() as any).from('plan_cancellations').insert({ // eslint-disable-line @typescript-eslint/no-explicit-any
      user_id: userId, plan: plan.kind, billing_interval: plan.interval, subscription_id: subId,
      status_at_start: plan.status, reason, note, outcome, ends_at: at ? new Date(at * 1000).toISOString() : null,
    })
    return !error
  } catch { return false }
}

/** Undo a cancel the way it was made: the flag MVP sets, or the cancel_at
 *  date Stripe's portal sets (Stripe takes one of the two, never both). */
function uncancel(sub: Stripe.Subscription): Stripe.SubscriptionUpdateParams {
  return sub.cancel_at_period_end ? { cancel_at_period_end: false } : { cancel_at: '' }
}

function stripeWords(e: unknown): string {
  return (e instanceof Error ? e.message : 'no answer').slice(0, 160)
}

export async function GET() {
  const ctx = await who()
  if (ctx instanceof NextResponse) return ctx
  const open = cancelFlowFor(ctx.tier)
  const admin = ctx.tier === 'admin'
  if (!open) return NextResponse.json({ open: false, plan: null, admin })
  if (!ctx.customerId) return NextResponse.json({ open, plan: null, admin })
  try {
    const stripe = getStripe()
    const sub = await liveSub(stripe, ctx.customerId)
    const plan = sub ? await summarize(stripe, sub) : null
    // A live plan this flow does not handle (a legacy plan): the page keeps
    // Stripe's portal for it.
    return NextResponse.json({ open, plan, admin, otherPlan: !!sub && !plan })
  } catch (e) {
    return NextResponse.json({ open, plan: null, admin, error: `MVP could not read your plan from Stripe just now (${stripeWords(e)}).` }, { status: 503 })
  }
}

export async function POST(request: NextRequest) {
  const ctx = await who()
  if (ctx instanceof NextResponse) return ctx
  if (!cancelFlowFor(ctx.tier)) return NextResponse.json({ error: 'Cancelling here is not open yet. Use Card and invoices.' }, { status: 403 })
  const body = await request.json().catch(() => ({})) as { action?: unknown; reason?: unknown; note?: unknown }
  const action = String(body.action || '')
  if (!['cancel', 'keep', 'switch', 'undo_switch', 'stay'].includes(action)) return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
  const reason = isReasonId(body.reason) ? body.reason : null
  const note = cleanNote(body.note)
  if (!ctx.customerId) return NextResponse.json({ error: 'MVP has no plan on file for this account.' }, { status: 400 })

  const stripe = getStripe()
  let sub: Stripe.Subscription | null
  let plan: CancelPlan | null
  try {
    sub = await liveSub(stripe, ctx.customerId)
    plan = sub ? await summarize(stripe, sub) : null
  } catch (e) {
    return NextResponse.json({ error: `MVP could not reach Stripe just now (${stripeWords(e)}). Nothing was changed. Try again in a minute.` }, { status: 503 })
  }
  if (!sub) return NextResponse.json({ error: 'No plan is running on this account.' }, { status: 400 })
  if (!plan) return NextResponse.json({ error: 'This plan is managed in Card and invoices.' }, { status: 400 })
  const healthy = plan.status === 'active' || plan.status === 'trialing'
  const fresh = async () => summarize(stripe, await stripe.subscriptions.retrieve(sub!.id, {}, T))

  if (action === 'stay') {
    const saved = await record(ctx.userId, plan, sub.id, 'stayed', reason, note, null)
    return NextResponse.json({ ok: true, plan, reasonSaved: saved })
  }

  if (action === 'cancel') {
    if (!healthy) return NextResponse.json({ error: 'Your last payment did not go through, so this plan is cancelled in Card and invoices, where the unpaid bill is shown too.' }, { status: 400 })
    // Already set to end (here, or in Stripe's portal): nothing to do.
    if (subCancelling(sub)) return NextResponse.json({ ok: true, plan, already: true })
    try {
      // A queued move to Plus (or any queued change) ends with the cancel.
      const sw = await switchAt(stripe, sub)
      if (sw.scheduleId) { try { await stripe.subscriptionSchedules.release(sw.scheduleId, {}, T) } catch { /* already released */ } }
      await stripe.subscriptions.update(sub.id, {
        cancel_at_period_end: true,
        ...(reason || note ? { cancellation_details: { ...(reason ? { feedback: STRIPE_FEEDBACK[reason] } : {}), ...(note ? { comment: note } : {}) } } : {}),
      }, T)
    } catch (e) {
      return NextResponse.json({ error: `Stripe did not take the cancel (${stripeWords(e)}). Your plan is unchanged. Try again, or use Card and invoices.` }, { status: 502 })
    }
    const after = (await fresh().catch(() => null)) ?? { ...plan, cancelAtPeriodEnd: true, switchToPlusAt: null }
    if (!after.cancelAtPeriodEnd) return NextResponse.json({ error: 'Stripe answered, but the plan does not show as cancelled. Nothing is cancelled yet. Try again, or use Card and invoices.' }, { status: 502 })
    const saved = await record(ctx.userId, plan, sub.id, 'cancelled', reason, note, endsAt(after))
    return NextResponse.json({ ok: true, plan: after, reasonSaved: saved })
  }

  if (action === 'keep') {
    if (!subCancelling(sub)) return NextResponse.json({ ok: true, plan, already: true })
    try {
      await stripe.subscriptions.update(sub.id, uncancel(sub), T)
    } catch (e) {
      return NextResponse.json({ error: `Stripe did not take it (${stripeWords(e)}). Your plan is still cancelled. Try again in a minute.` }, { status: 502 })
    }
    const after = (await fresh().catch(() => null)) ?? { ...plan, cancelAtPeriodEnd: false, cancelAt: null }
    if (after.cancelAtPeriodEnd) return NextResponse.json({ error: 'Stripe answered, but the plan still shows as cancelled. Try again in a minute.' }, { status: 502 })
    const saved = await record(ctx.userId, plan, sub.id, 'kept', reason, note, null)
    return NextResponse.json({ ok: true, plan: after, reasonSaved: saved })
  }

  if (action === 'undo_switch') {
    const sw = await switchAt(stripe, sub)
    if (!sw.at || !sw.scheduleId) return NextResponse.json({ ok: true, plan, already: true })
    try {
      await stripe.subscriptionSchedules.release(sw.scheduleId, {}, T)
    } catch (e) {
      return NextResponse.json({ error: `Stripe did not take it (${stripeWords(e)}). Your move to ${TRYBE_PLAN_NAME} is still set. Try again in a minute.` }, { status: 502 })
    }
    const after = (await fresh().catch(() => null)) ?? { ...plan, switchToPlusAt: null }
    const saved = await record(ctx.userId, plan, sub.id, 'switch_undone', reason, note, null)
    return NextResponse.json({ ok: true, plan: after, reasonSaved: saved })
  }

  // action === 'switch': Pro to TRYBE MVP Plus when Pro's time runs out.
  if (plan.kind !== 'pro') return NextResponse.json({ error: `This plan is already ${TRYBE_PLAN_NAME}.` }, { status: 400 })
  if (plan.switchToPlusAt) return NextResponse.json({ ok: true, plan, already: true })
  if (!healthy) return NextResponse.json({ error: 'Your last payment did not go through. Update your card in Card and invoices first.' }, { status: 400 })
  if (!TRYBE_PLAN_LIVE) return NextResponse.json({ error: `${TRYBE_PLAN_NAME} is not on sale just now.` }, { status: 400 })
  const plusId = trybePriceIds().month
  // THE PRICE MUST CHARGE WHAT THE PAGE SAYS, as at Plus's own checkout.
  try {
    const price = await stripe.prices.retrieve(plusId, {}, T)
    if (price.unit_amount !== TRYBE_PLAN_PRICE.month * 100 || price.recurring?.interval !== 'month' || price.currency !== 'usd' || !price.active) {
      void alertOps(`${TRYBE_PLAN_NAME} price does not match the page, Pro to Plus move blocked`, `${plusId} charges ${price.unit_amount} ${price.currency} every ${price.recurring?.interval} (active ${price.active}); the page says ${TRYBE_PLAN_PRICE.month * 100} usd a month.`)
      return NextResponse.json({ error: 'The move is paused while the price is checked. The team has been told. Your plan is unchanged.' }, { status: 503 })
    }
  } catch (e) {
    return NextResponse.json({ error: `MVP could not reach Stripe just now (${stripeWords(e)}). Your plan is unchanged.` }, { status: 503 })
  }
  const item = sub.items.data[0]
  let scheduleId: string | null = null
  try {
    // Moving replaces a cancel: the plan carries on, as Plus.
    if (subCancelling(sub)) await stripe.subscriptions.update(sub.id, uncancel(sub), T)
    if (sub.schedule) {
      try { await stripe.subscriptionSchedules.release(typeof sub.schedule === 'string' ? sub.schedule : sub.schedule.id, {}, T) } catch { /* already released */ }
    }
    const schedule = await stripe.subscriptionSchedules.create({ from_subscription: sub.id }, T)
    scheduleId = schedule.id
    const p0 = schedule.phases[0]
    await stripe.subscriptionSchedules.update(schedule.id, {
      end_behavior: 'release',
      phases: [
        {
          items: [{ price: item.price.id, quantity: item.quantity ?? 1 }],
          start_date: p0.start_date,
          end_date: p0.end_date,
          // The free week stays free to its last day.
          ...(p0.trial_end ? { trial_end: p0.trial_end } : {}),
        },
        {
          items: [{ price: plusId, quantity: 1 }],
          proration_behavior: 'none',
          // So the webhook knows whose plan this is when Plus starts.
          metadata: { user_id: ctx.userId, mvp_plan: 'trybe', tier: 'trial' },
        },
      ],
      metadata: { mvp_switch_to: 'trybe_plus', user_id: ctx.userId },
    }, T)
  } catch (e) {
    // Never leave a half-made schedule on the plan.
    if (scheduleId) { try { await stripe.subscriptionSchedules.release(scheduleId, {}, T) } catch { /* nothing to undo */ } }
    return NextResponse.json({ error: `Stripe did not take the move (${stripeWords(e)}). Your Pro plan is unchanged. Try again in a minute.` }, { status: 502 })
  }
  const after = (await fresh().catch(() => null))
  if (!after?.switchToPlusAt) {
    return NextResponse.json({ error: 'Stripe answered, but the move does not show on your plan yet. Reload the page in a minute to check before trying again.' }, { status: 502 })
  }
  const saved = await record(ctx.userId, plan, sub.id, 'switched', reason, note, after.switchToPlusAt)
  return NextResponse.json({ ok: true, plan: after, reasonSaved: saved })
}
