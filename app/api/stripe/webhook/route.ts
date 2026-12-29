import { NextRequest, NextResponse } from 'next/server'
import { ENDED_UNPAID } from '@/lib/billing-alert'
import { getStripe, PRICE_ID_LIST } from '@/lib/stripe'
import { createAdminClient } from '@/lib/supabase/admin'
import { alertOps } from '@/lib/ops-alert'
import { sendMetaEvent, purchaseEventId } from '@/lib/meta-capi'
import { TIERS, type Tier } from '@/lib/tier'
import { normalizeEmail, priorFreeWeek, type TrialRow, type RefundRow } from '@/lib/creator-refund'
import { periodOf, allowancePeriodOf } from '@/lib/billing-period-heal'
import { trybeIntervalOfPrice, trybePlanOf, TRYBE_PLAN_NAME, TRYBE_PLAN_PRICE } from '@/lib/trybe-plan'
import { trybePlanColumns, missingPlanColumn } from '@/lib/trybe-plan-server'
import { SIGNUP_DECLINED_WORDS } from '@/lib/stripe'
import { subCancelling } from '@/lib/sub-cancel'
import { portalCancelOf, PORTAL_OUTCOME, type PortalSub } from '@/lib/portal-cancel'

/** The statuses a new subscription is granted its plan on at checkout: paid,
 *  or in its free days. Anything else (a first charge that did not clear) is
 *  granted by invoice.payment_succeeded once a payment does. */
const GRANTED_AT_SIGNUP = new Set(['active', 'trialing'])
/** A subscription whose money is not settled. */
const UNPAID_STATUSES = new Set(['past_due', 'unpaid', 'incomplete', 'incomplete_expired'])

/**
 * A REPEAT FREE WEEK OR TRIAL WHOSE CHARGE DID NOT CLEAR. Ending the free days
 * of a card or email that had them charges the month at once; when the bank
 * declines it, Stripe leaves the subscription past_due and retries for days,
 * and the plan used to open for all of them unpaid. The subscription is
 * cancelled instead (Stripe stops collecting its invoices), nothing is
 * charged, and the reason is kept so Billing says it. Returns the status to
 * write and the words to add to the reason.
 */
async function cancelDeclinedSignup(stripe: ReturnType<typeof getStripe>, subId: string, userId: string, status: string): Promise<{ status: string; words: string }> {
  try {
    const c = await stripe.subscriptions.cancel(subId, { cancellation_details: { comment: SIGNUP_DECLINED_WORDS } })
    return { status: c.status, words: SIGNUP_DECLINED_WORDS }
  } catch (e) {
    const why = e instanceof Error ? e.message : 'unknown'
    await alertOps('A declined signup could not be cancelled', `Signup ${userId}, subscription ${subId}: the first charge was declined (status ${status}) and cancelling failed (${why}). Its plan is not granted until a payment clears; cancel it in Stripe if it should not retry.`)
    return { status, words: `The card was declined when the first month was charged, and cancelling the subscription failed (${why}), so the plan opens only once a payment clears.` }
  }
}

/**
 * A tier-write failed. Release this event's idempotency claim so Stripe's retry
 * RE-processes it (without this, the dedup gate would 200 the retry and the
 * write would never be re-attempted), alert the operator (a paid customer may
 * be stuck on their old tier), and return 500 so Stripe retries. Retries are
 * safe — the idempotency gate makes reprocessing idempotent.
 */
async function releaseAndRetry(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any, eventId: string, label: string, error: { message?: string } | null,
): Promise<NextResponse> {
  console.error(`[stripe-webhook] ${label} DB write failed`, { eventId, error: error?.message })
  try { await admin.from('stripe_webhook_events').delete().eq('event_id', eventId) } catch { /* best-effort */ }
  await alertOps(
    `Stripe webhook ${label} failed to write — a paid tier may not have applied`,
    `event_id ${eventId}: ${error?.message ?? 'unknown error'}. Stripe will retry automatically; if it keeps failing, fix the tier manually in Supabase.`,
  )
  return NextResponse.json({ error: 'write failed, will retry' }, { status: 500 })
}

// NOTE: no `export const config = { api: { bodyParser: false } }` — that's a
// Pages-Router directive and a no-op in the App Router. The raw body needed for
// signature verification comes from `await request.text()` in POST below.

// $49 Creator price = the existing STRIPE_PRICE_STARTER (renamable via
// STRIPE_PRICE_CREATOR). $99 Studio = STRIPE_PRICE_STUDIO. $199 = Pro.
// When an env var is unset, the resulting `undefined` key would silently mis-
// map a paying customer's webhook to whatever tier shared the empty slot —
// so we filter undefined keys out instead of `process.env.X!`-ing them.
// EVERY price id that maps to a paid tier, not just the current one.
//
// A STRIPE_PRICE_* var may hold a comma-separated list (see lib/stripe), and it
// has to, because Stripe prices are immutable: raising a plan's price means
// creating a new price and leaving live subscribers on the old one. Pointing
// the var at the new id alone would drop the old price out of this map, and of
// the three reads below, invoice.payment_succeeded has NO fallback — so every
// renewal for a legacy subscriber would quietly stop re-affirming their tier.
// Nothing would break that day; it would simply stop being defended.
//
// Undefined/blank entries are filtered rather than `!`-asserted: an unset var
// would otherwise put an empty key in the map and silently hand whatever tier
// shared that slot to a paying customer.
/** A PRO PLAN THAT MOVED TO TRYBE MVP PLUS (lib/cancel-flow, the cancel
 *  flow's switch): the same subscription now bills Plus, so the row's paid
 *  tier goes back to the free one Plus sits on. Asked of Stripe first, so a
 *  late or replayed event from before a later move to Pro never lowers a
 *  member who is on Pro now. Only Pro and the legacy Amazon plan are lowered;
 *  admin never. Returns an error to retry on, or null. */
async function lowerTierMovedToPlus(admin: ReturnType<typeof createAdminClient>, stripe: ReturnType<typeof getStripe>, who: { userId?: string; customerId?: string }, subId: string): Promise<{ message: string } | null> {
  try {
    const now = await stripe.subscriptions.retrieve(subId)
    if (!trybeIntervalOfPrice(now.items?.data?.[0]?.price?.id) || !['active', 'trialing'].includes(String(now.status))) return null
  } catch { return null }
  const q = (admin as any).from('integrations').update({ tier: 'trial' }).eq('stripe_subscription_id', subId).in('tier', ['pro', 'amazon']) // eslint-disable-line @typescript-eslint/no-explicit-any
  const { error } = await (who.userId ? q.eq('user_id', who.userId) : q.eq('stripe_customer_id', who.customerId))
  return error ? { message: String(error.message || error) } : null
}

const PRICE_TO_TIER: Record<string, Tier> = Object.fromEntries(
  (Object.entries(PRICE_ID_LIST) as Array<[Tier, string[]]>)
    .flatMap(([tier, ids]) => ids.map(id => [id, tier] as [string, Tier])),
)

// Sanity floors per paid tier (cents). A price BELOW its tier's floor means a
// paid tier is being granted for far less than intended — the exact failure that
// let a $49 price hand out Pro. Coupons don't matter here: we check the price's
// LIST amount (unit_amount), which discounts never change. Set below the real
// list prices ($49 / $99 / $199) so normal prices never trip it, only a price
// that's cheaper than the tier BENEATH it.
// Pro is $99 a month since 2026-12-16 (lib/price-schedule PRO_99_PRICE_IDS):
// at 15000 every $99 checkout sent a false "too cheap" alert (overnight
// audit, 2026-12-20).
const TIER_MIN_CENTS: Partial<Record<Tier, number>> = { creator: 4000, amazon: 6000, studio: 8000, pro: 9900 }

/** Best-effort alert when a paid tier is granted from a suspiciously cheap price
 *  (e.g. Pro on a $49 price). Never throws — a guard here must not fail the
 *  webhook or block the tier write. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function alertIfTierPriceTooCheap(stripe: any, tier: Tier, priceId: string | undefined, unitAmount: number | null | undefined, customer: string | null | undefined): Promise<void> {
  try {
    const min = TIER_MIN_CENTS[tier]
    if (!min || !priceId) return
    let amount = unitAmount ?? null
    if (amount == null) { const p = await stripe.prices.retrieve(priceId); amount = p?.unit_amount ?? null }
    if (amount == null || amount >= min) return
    await alertOps(
      `Paid tier "${tier}" granted from a too-cheap price ($${(amount / 100).toFixed(2)})`,
      `Price ${priceId} lists at $${(amount / 100).toFixed(2)}, but "${tier}" expects at least $${(min / 100).toFixed(0)}. This grants ${tier} for less than intended. Check STRIPE_PRICE_* in Vercel and the Stripe product prices (a duplicate/mispriced tier). Customer: ${customer || 'unknown'}.`,
    )
  } catch { /* alerting is best-effort */ }
}

/** Resolve a Supabase auth user_id from an email. Used as a LAST-RESORT link
 *  when a subscription/checkout carries no user_id metadata and we have no
 *  stripe_customer_id on file yet (e.g. a subscription created via a Stripe
 *  Payment Link, the Stripe dashboard, or a coupon link rather than MVP's own
 *  checkout). Paginates auth.users; bounded so it can't run away. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
/** A portal cancel, saved once in plan_cancellations and filled in when its
 *  reason arrives a moment later. Never throws. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function savePortalCancel(admin: any, sub: PortalSub & { id: string; customer: string; metadata?: { user_id?: string }; items?: { data?: Array<{ price?: { recurring?: { interval?: string } | null } }> } }, previous: Record<string, unknown> | undefined, plan: 'pro' | 'plus'): Promise<void> {
  try {
    const hit = portalCancelOf(sub, previous)
    if (!hit) return
    const endsAt = new Date(hit.endsAt * 1000).toISOString()
    const { data: had } = await admin.from('plan_cancellations').select('id, reason, note')
      .eq('subscription_id', sub.id).eq('outcome', PORTAL_OUTCOME).eq('ends_at', endsAt).order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (had?.id) {
      if ((hit.reason && hit.reason !== had.reason) || (hit.note && hit.note !== had.note)) {
        await admin.from('plan_cancellations').update({ reason: hit.reason ?? had.reason, note: hit.note ?? had.note }).eq('id', had.id)
      }
      return
    }
    let userId = sub.metadata?.user_id || null
    if (!userId) {
      const { data: row } = await admin.from('integrations').select('user_id').eq('stripe_customer_id', sub.customer).limit(1).maybeSingle()
      userId = row?.user_id || null
    }
    if (!userId) { console.warn('[stripe/webhook] a portal cancel with no member found for its customer, not listed'); return }
    const interval = sub.items?.data?.[0]?.price?.recurring?.interval
    const { error } = await admin.from('plan_cancellations').insert({
      user_id: userId, plan, billing_interval: interval === 'year' ? 'year' : interval === 'month' ? 'month' : null, subscription_id: sub.id,
      status_at_start: sub.status ?? null, reason: hit.reason, note: hit.note, outcome: PORTAL_OUTCOME, ends_at: endsAt,
    })
    if (error) console.warn('[stripe/webhook] a portal cancel was not listed:', error.message)
  } catch (e) {
    console.warn('[stripe/webhook] a portal cancel was not listed:', e instanceof Error ? e.message : e)
  }
}

async function findUserIdByEmail(admin: any, email: string | null | undefined): Promise<string | null> {
  const normalized = (email || '').trim().toLowerCase()
  if (!normalized) return null
  const PAGE_SIZE = 1000
  const MAX_PAGES = 50
  for (let page = 1; page <= MAX_PAGES; page++) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (admin.auth.admin as any).listUsers({ page, perPage: PAGE_SIZE })
    if (error || !data?.users) return null
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const hit = data.users.find((u: any) => (u.email ?? '').toLowerCase() === normalized)
    if (hit) return hit.id as string
    if (data.users.length < PAGE_SIZE) break
  }
  return null
}

/** The email on a Stripe customer (for the email fallback above). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function stripeCustomerEmail(stripe: any, customerId: string | null | undefined): Promise<string | null> {
  if (!customerId) return null
  try {
    const c = await stripe.customers.retrieve(customerId)
    if (c && !c.deleted) return (c.email as string | null) || null
  } catch { /* customer gone / API error — caller falls through */ }
  return null
}

/**
 * Guard against a REPLAYED or OUT-OF-ORDER subscription event overwriting the
 * row with a subscription that is no longer the current one.
 *
 * Churn-and-return: a user on sub A cancels and resubscribes as sub B. The
 * row now holds B. If Stripe then replays (or delivers late) an `.updated`
 * event for the OLD sub A, the by-user_id upsert would flip the row back to
 * A's tier/period — wrong tier, and it also re-points stripe_subscription_id at
 * A so a later real cancel of B wouldn't match the `.deleted` guard.
 *
 * We compare Stripe's immutable `created` timestamps: the event is STALE only
 * when its subscription was created BEFORE the subscription already on file.
 * Same-sub events (renewals, in-place plan swaps) and first subscriptions are
 * never stale. Fail-OPEN (returns false = apply) on any uncertainty so a real
 * update is never dropped over a transient read error.
 */
async function isStaleSubEvent(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any, stripe: any, userId: string, incomingSubId: string | null, incomingCreated: number | null,
): Promise<boolean> {
  try {
    if (!incomingSubId) return false
    const { data: row } = await admin
      .from('integrations').select('stripe_subscription_id').eq('user_id', userId).maybeSingle()
    const currentSubId = (row as { stripe_subscription_id?: string | null } | null)?.stripe_subscription_id || null
    // No subscription on file, or the SAME subscription → no conflict, apply.
    if (!currentSubId || currentSubId === incomingSubId) return false
    // A different subscription is on file. Apply only if the incoming one is
    // NEWER (created later). Retrieve the stored sub's created timestamp.
    let storedCreated = 0
    try {
      const s = await stripe.subscriptions.retrieve(currentSubId)
      storedCreated = (s?.created as number) ?? 0
    } catch {
      return false // stored sub is gone/unreadable → treat the incoming as current
    }
    if (!storedCreated || !incomingCreated) return false
    return incomingCreated < storedCreated // stale iff created before the current sub
  } catch {
    return false // never drop a real update over an unexpected error
  }
}

/**
 * Same stale-event guard as isStaleSubEvent, but keyed on the Stripe customer
 * id (used on the fallback branch for subscriptions with no user_id metadata —
 * Payment Link / dashboard / older subs). Without it a replayed or late event
 * for a churn-and-return customer's OLD subscription could overwrite the row
 * that already reflects their NEW one.
 */
async function isStaleSubEventByCustomer(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any, stripe: any, customerId: string, incomingSubId: string | null, incomingCreated: number | null,
): Promise<boolean> {
  try {
    if (!incomingSubId) return false
    const { data: row } = await admin
      .from('integrations').select('stripe_subscription_id').eq('stripe_customer_id', customerId).maybeSingle()
    const currentSubId = (row as { stripe_subscription_id?: string | null } | null)?.stripe_subscription_id || null
    if (!currentSubId || currentSubId === incomingSubId) return false
    let storedCreated = 0
    try {
      const s = await stripe.subscriptions.retrieve(currentSubId)
      storedCreated = (s?.created as number) ?? 0
    } catch {
      return false
    }
    if (!storedCreated || !incomingCreated) return false
    return incomingCreated < storedCreated
  } catch {
    return false
  }
}

export async function POST(request: NextRequest) {
  const body = await request.text()
  const sig = request.headers.get('stripe-signature')!

  const stripe = getStripe()
  let event
  try {
    event = stripe.webhooks.constructEvent(body, sig, process.env.STRIPE_WEBHOOK_SECRET!)
  } catch {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
  }

  // Use the service-role client so writes succeed regardless of RLS — Stripe
  // webhooks have no authenticated user cookie, so the SSR cookie client
  // would be blocked by row-level security on `integrations`.
  const admin = createAdminClient()

  // ── Idempotency gate (2026-06-02 audit fix) ──────────────────────────────
  // Stripe retries every webhook on 5xx (up to 3 days) and you can
  // manually replay any event from the dashboard. Without dedup, a
  // replayed `customer.subscription.deleted` after the user re-
  // subscribes would re-downgrade their NEW subscription. Same risk
  // for any other event type — replay during a partial outage can
  // produce out-of-order tier flips.
  //
  // The first INSERT for a given event_id wins; the second hits the
  // PK conflict and returns no rows. We dispatch on that signal: no
  // rows = duplicate = return 200 without doing any work.
  // Cast at the boundary — Supabase types haven't been regenerated
  // since migration 086 was added (TODO: regenerate via
  // `npx supabase gen types` after applying the migration).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: claimed, error: claimErr } = await (admin as any)
    .from('stripe_webhook_events')
    .insert({ event_id: event.id, event_type: event.type })
    .select('event_id')
    .maybeSingle()
  if (claimErr) {
    // ONLY a unique-violation (23505) means "already claimed" → safe to ack with
    // 200 and stop Stripe's retries. ANY OTHER error (transient DB, pool
    // exhaustion) must NOT be swallowed as a duplicate — returning 200 there
    // would tell Stripe to stop retrying and the tier write would be lost
    // forever. 500 so Stripe redelivers the event.
    if ((claimErr as { code?: string }).code === '23505') {
      return NextResponse.json({ ok: true, duplicate: true, event_id: event.id })
    }
    console.error('[stripe-webhook] claim insert failed (non-duplicate):', claimErr)
    return NextResponse.json({ error: 'claim insert failed' }, { status: 500 })
  }
  if (!claimed) {
    // No error but no row returned — treat as already-claimed (defensive).
    return NextResponse.json({ ok: true, duplicate: true, event_id: event.id })
  }

  // Everything past the claim is wrapped so ANY throw (Stripe API error,
  // unexpected exception) releases the claim and 500s for Stripe to retry —
  // otherwise the event stays claimed-but-unprocessed and the retry is deduped
  // to 200, silently losing the tier write. (A hard function timeout can't run
  // the catch, but MVP's own checkouts carry user_id metadata and skip the
  // expensive email scan that is the only realistic timeout source.)
  try {
  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as unknown as {
      id: string
      mode?: string
      metadata: { user_id?: string; tier?: Tier; fbp?: string; fbc?: string }
      customer: string
      subscription: string
      // The price id is the SOURCE OF TRUTH for the tier (rather than
      // trusting metadata.tier, which is attacker-influenceable if
      // anyone ever creates a session via the API with a mismatched
      // price + metadata.tier pair). Discovered in the 2026-06-02 audit.
      line_items?: { data?: { price?: { id?: string } }[] }
      customer_email?: string | null
      customer_details?: { email?: string | null }
      /** What they ACTUALLY paid, in cents, after any promo/affiliate coupon.
       *  Meta optimizes on this, so a discounted sale must not report as the
       *  list price. */
      amount_total?: number | null
    }
    // Fetch the purchased price id (Stripe doesn't expand line_items on the
    // event object; only a listLineItems call returns it).
    let priceId = session.line_items?.data?.[0]?.price?.id
    if (!priceId) {
      try {
        const li = await stripe.checkout.sessions.listLineItems(session.id, { limit: 1 })
        priceId = li.data?.[0]?.price?.id
      } catch (e) {
        console.warn('[stripe-webhook] listLineItems failed; falling back to metadata.tier', e)
      }
    }

    // ── One-time payments ──────────────────────────────────────────────────
    // The only one MVP sold was the dub credit pack, removed 2026-10-01 (none
    // was ever bought). A payment-mode session is ignored rather than treated
    // as a subscription, and said in the answer.
    if (session.mode === 'payment') {
      return NextResponse.json({ received: true, ignored: 'unrecognized_payment' })
    }
    // ── TRYBE MVP Plus (lib/trybe-plan) ──────────────────────────────────────────
    // A paid plan on a free tier: the subscription and the plan are written,
    // the tier never is, so nothing outside TRYBE opens. Written only once the
    // plan's columns exist; before that, Stripe retries and the team is told.
    const trybeInterval = trybeIntervalOfPrice(priceId)
    if (trybeInterval) {
      let tUser = session.metadata?.user_id || null
      if (!tUser) tUser = await findUserIdByEmail(admin, session.customer_details?.email || session.customer_email) || await findUserIdByEmail(admin, await stripeCustomerEmail(stripe, session.customer))
      if (!tUser) {
        await alertOps(`${TRYBE_PLAN_NAME} bought but no MVP user matched`, `customer ${session.customer}, price ${priceId}. Set trybe_plan on their integrations row by hand.`)
        return NextResponse.json({ received: true, unmatched: true })
      }
      if (!(await trybePlanColumns(admin))) {
        return releaseAndRetry(admin, event.id, 'checkout.session.completed (TRYBE MVP Plus needs its SQL: the trybe_plan columns)', { message: 'integrations.trybe_plan does not exist yet' })
      }
      let tSub: any = null // eslint-disable-line @typescript-eslint/no-explicit-any
      try { tSub = session.subscription ? await stripe.subscriptions.retrieve(session.subscription) : null } catch { /* answered below */ }
      // A subscription Stripe did not answer for is not taken as active: the
      // event is handed back for Stripe to send again, so the free days are
      // checked and recorded (one trial per creator) once it can be read
      // (overnight audit, 2026-12-20).
      if (session.subscription && !tSub) return releaseAndRetry(admin, event.id, 'checkout.session.completed (TRYBE MVP Plus: the subscription could not be read)', { message: 'stripe.subscriptions.retrieve failed' })
      let tPeriod = periodOf(tSub)
      let tStatus = String(tSub?.status || 'active')
      // THE 3 FREE DAYS (lib/trybe-plan TRYBE_TRIAL): a monthly signup arrives
      // trialing. One trial per creator: a card or email that had one is
      // charged now instead (trybeTrialAtSignup).
      if (tStatus === 'trialing' && tSub) {
        const tr = await trybeTrialAtSignup(admin, stripe, { userId: tUser, sub: tSub, customerId: String(session.customer), email: session.customer_details?.email || session.customer_email || null })
        tStatus = tr.status
        tPeriod = tr.period ?? tPeriod
      }
      const { error: tErr } = await (admin as any).from('integrations').upsert({ // eslint-disable-line @typescript-eslint/no-explicit-any
        user_id: tUser,
        stripe_customer_id: session.customer,
        stripe_subscription_id: session.subscription,
        subscription_status: subCancelling(tSub as never) ? 'canceling' : tStatus,
        ...(tPeriod ? { subscription_period_start: tPeriod.start, subscription_period_end: tPeriod.end } : {}),
        trybe_plan: trybeInterval,
        // A start whose first charge did not clear opens nothing until a
        // payment does (invoice.payment_succeeded writes the plan's status then).
        trybe_plan_status: UNPAID_STATUSES.has(tStatus) ? 'incomplete' : tStatus,
      }, { onConflict: 'user_id' })
      if (tErr) return releaseAndRetry(admin, event.id, 'checkout.session.completed (TRYBE MVP Plus)', tErr)
      if (GRANTED_AT_SIGNUP.has(tStatus) && !(typeof session.amount_total === 'number' && session.amount_total <= 0)) await sendMetaEvent({
        eventName: 'Purchase',
        eventId: purchaseEventId(session.id),
        value: typeof session.amount_total === 'number' ? session.amount_total / 100 : TRYBE_PLAN_PRICE[trybeInterval],
        currency: 'USD',
        email: session.customer_details?.email || session.customer_email,
        externalId: tUser,
        fbp: session.metadata?.fbp || null,
        fbc: session.metadata?.fbc || null,
        custom: { tier: 'trybe', content_name: TRYBE_PLAN_NAME },
      })
      return NextResponse.json({ received: true, trybePlan: trybeInterval })
    }
    const tier: Tier | undefined = (priceId && PRICE_TO_TIER[priceId]) || session.metadata?.tier
    // Runtime guard: a Payment-Link session can have empty metadata AND an
    // unmapped price, leaving this undefined. The type says so now, so the
    // narrowing below is what makes `tier` a Tier for everything after it.
    // Never write a blank tier; alert so the price→tier env mapping gets fixed.
    if (!tier) {
      console.warn('[stripe-webhook] checkout.session.completed with no resolvable tier', { priceId, customer: session.customer })
      await alertOps('Stripe checkout completed but tier could not be resolved', `customer ${session.customer}, price ${priceId} not in STRIPE_PRICE_* env map. Set their tier manually in /admin/users and add the price ID to the env mapping.`)
      return NextResponse.json({ received: true, unresolvedTier: true })
    }
    // Catch a paid tier granted from a too-cheap price (e.g. Pro on $49). The
    // event doesn't expand line-item amounts, so the helper fetches the price.
    void alertIfTierPriceTooCheap(stripe, tier, priceId, null, session.customer)
    // Resolve the user: metadata (MVP checkout) → else the checkout's email
    // (Payment Link / dashboard-created session that carries no user_id).
    let user_id = session.metadata?.user_id || null
    if (!user_id) {
      user_id = await findUserIdByEmail(admin, session.customer_details?.email || session.customer_email)
        || await findUserIdByEmail(admin, await stripeCustomerEmail(stripe, session.customer))
    }
    if (!user_id) {
      console.warn('[stripe-webhook] checkout.session.completed with no resolvable user', { customer: session.customer, priceId })
      await alertOps('Stripe checkout completed but no MVP user matched', `customer ${session.customer}, price ${priceId}. Set their tier manually in /admin/users.`)
      return NextResponse.json({ received: true, unmatched: true })
    }
    // THE FREE WEEK (lib/guarantee): a monthly signup arrives trialing. One
    // free week per creator, so a card or email that had one before, or a
    // refund, is charged now instead (freeWeekAtSignup). The status written is
    // the subscription's own, never an assumed 'active'.
    const week = await freeWeekAtSignup(admin, stripe, {
      userId: user_id,
      subscriptionId: session.subscription,
      customerId: session.customer,
      email: session.customer_details?.email || session.customer_email || null,
    })
    // THE PLAN ONLY WHEN IT IS PAID FOR OR IN ITS FREE DAYS. A repeat free week
    // whose charge was declined is cancelled (cancelDeclinedSignup) and opens
    // nothing; any other unpaid start is granted by invoice.payment_succeeded
    // once a payment clears, as the subscription events withhold a raise.
    const granted = GRANTED_AT_SIGNUP.has(week.status)
    const { error } = await admin.from('integrations').upsert(
      {
        user_id,
        ...(granted ? { tier } : {}),
        stripe_customer_id: session.customer,
        stripe_subscription_id: session.subscription,
        subscription_status: week.status,
        // The billing month too, from the subscription itself, so a missed
        // or failed subscription event never leaves a paid account counting
        // the calendar month (Douglas, 2026-10-28; lib/billing-period-heal).
        ...(week.period ? { subscription_period_start: week.period.start, subscription_period_end: week.period.end } : {}),
      },
      { onConflict: 'user_id' },
    )
    if (error) return releaseAndRetry(admin, event.id, 'checkout.session.completed', error)
    // THE START DATE AT CHECKOUT TOO (Seb, 2026-10-28: Stripe sent MVP no
    // customer.subscription.created in 30 days, so new members never got
    // one and their first week ran at full allowances). The first start on
    // file is kept, as on the subscription events. A start that was cancelled
    // unpaid is no start, so it never stands in for the real one later.
    if (granted && week.startedAt) await recordSubscribedAt(admin, { start_date: week.startedAt }, { userId: user_id })

    // ── Meta Purchase (server side) ────────────────────────────────────────
    // Fired AFTER the tier write succeeds, so we never report a sale that
    // didn't land. The browser fires the same event_id from /billing on the
    // Checkout redirect; Meta keeps whichever arrives first and drops the
    // duplicate. Awaited (not fire-and-forget) because a serverless function
    // can be frozen the moment the response is returned, which would drop the
    // request mid-flight and lose the conversion.
    // A FREE WEEK IS A TRIAL, NOT A SALE. Nothing was charged, so Meta hears
    // StartTrial now (same event id the browser sends), and Purchase on the
    // first real charge (invoice.payment_succeeded below). A signup refused
    // the free week is charged at once and reported there too.
    if (week.freeWeek) {
      await sendMetaEvent({
        eventName: 'StartTrial',
        eventId: purchaseEventId(session.id),
        value: TIERS[tier].price,
        currency: 'USD',
        email: session.customer_details?.email || session.customer_email,
        externalId: user_id,
        fbp: session.metadata?.fbp || null,
        fbc: session.metadata?.fbc || null,
        custom: { tier, content_name: TIERS[tier].label, predicted_ltv: TIERS[tier].price },
      })
    } else if (granted && !(typeof session.amount_total === 'number' && session.amount_total <= 0)) await sendMetaEvent({
      eventName: 'Purchase',
      eventId: purchaseEventId(session.id),
      // amount_total is what actually cleared, in cents. Falls back to the
      // plan's list price only if Stripe omitted it.
      value: typeof session.amount_total === 'number'
        ? session.amount_total / 100
        : TIERS[tier].price,
      currency: 'USD',
      email: session.customer_details?.email || session.customer_email,
      externalId: user_id,
      fbp: session.metadata?.fbp || null,
      fbc: session.metadata?.fbc || null,
      custom: { tier, content_name: TIERS[tier].label },
    })
  }

  // Handle .created the same as .updated so a fresh Pro signup gets
  // subscription_period_start/end populated immediately (not on the
  // next Stripe event). Without this the dashboard falls back to
  // calendar-month wording until the next renewal/portal action.
  if (event.type === 'customer.subscription.created' || event.type === 'customer.subscription.updated') {
    const sub = event.data.object as {
      id: string
      created?: number
      customer: string
      items: { data: { price: { id: string; unit_amount?: number | null }; current_period_start?: number; current_period_end?: number }[] }
      status: string
      cancel_at_period_end?: boolean
      cancel_at?: number | null
      current_period_start?: number
      current_period_end?: number
      trial_start?: number | null
      trial_end?: number | null
      metadata?: { user_id?: string; tier?: Tier }
    }
    const priceId = sub.items.data[0]?.price.id
    // TRYBE MVP Plus (lib/trybe-plan): the plan and the subscription, never a tier.
    const subTrybe = trybeIntervalOfPrice(priceId)
    // A cancel made in Stripe's portal goes in Why members cancel
    // (lib/portal-cancel). Never holds up the rest: a failure is only logged.
    if (event.type === 'customer.subscription.updated') {
      await savePortalCancel(admin, sub as never, (event.data as { previous_attributes?: Record<string, unknown> }).previous_attributes, subTrybe ? 'plus' : 'pro')
    }
    if (subTrybe) {
      let tUser = sub.metadata?.user_id || null
      if (!tUser) tUser = await findUserIdByEmail(admin, await stripeCustomerEmail(stripe, sub.customer))
      if (!(await trybePlanColumns(admin))) return releaseAndRetry(admin, event.id, `${event.type} (TRYBE MVP Plus needs its SQL: the trybe_plan columns)`, { message: 'integrations.trybe_plan does not exist yet' })
      const tPeriod = periodOf(sub as never)
      // NEVER OPENED UNPAID, as Pro is never raised unpaid below: an
      // unpaid status keeps open a plan that was open on this subscription (a
      // renewal being retried), and opens nothing that was not.
      let planStatus = sub.status
      if (UNPAID_STATUSES.has(sub.status)) {
        const { data: cur, error: curErr } = await (admin as any).from('integrations').select('trybe_plan, trybe_plan_status, stripe_subscription_id') // eslint-disable-line @typescript-eslint/no-explicit-any
          .eq(tUser ? 'user_id' : 'stripe_customer_id', tUser || sub.customer).limit(1).maybeSingle()
        if (!curErr && !(cur?.stripe_subscription_id === sub.id && trybePlanOf(cur) != null)) planStatus = 'incomplete'
      }
      const tFields = {
        stripe_customer_id: sub.customer,
        stripe_subscription_id: sub.id,
        subscription_status: subCancelling(sub) ? 'canceling' : sub.status,
        ...(tPeriod ? { subscription_period_start: tPeriod.start, subscription_period_end: tPeriod.end } : {}),
        trybe_plan: subTrybe,
        trybe_plan_status: planStatus,
      }
      if (tUser) {
        if (!(await isStaleSubEvent(admin, stripe, tUser, sub.id, sub.created ?? null))) {
          const { error } = await (admin as any).from('integrations').upsert({ user_id: tUser, ...tFields }, { onConflict: 'user_id' }) // eslint-disable-line @typescript-eslint/no-explicit-any
          if (error) return releaseAndRetry(admin, event.id, `${event.type} (TRYBE MVP Plus)`, error)
          const dropped = await lowerTierMovedToPlus(admin, stripe, { userId: tUser }, sub.id)
          if (dropped) return releaseAndRetry(admin, event.id, `${event.type} (Pro moved to TRYBE MVP Plus)`, dropped)
        }
      } else if (!(await isStaleSubEventByCustomer(admin, stripe, sub.customer, sub.id, sub.created ?? null))) {
        const { error } = await (admin as any).from('integrations').update(tFields).eq('stripe_customer_id', sub.customer) // eslint-disable-line @typescript-eslint/no-explicit-any
        if (error) return releaseAndRetry(admin, event.id, `${event.type} (TRYBE MVP Plus)`, error)
      }
      return NextResponse.json({ received: true, trybePlan: subTrybe })
    }
    // Prefer the env price→tier map; fall back to the tier we stamped on the
    // subscription at checkout so a stale/missing env mapping can't silently
    // skip the upgrade.
    const tier = PRICE_TO_TIER[priceId] ?? sub.metadata?.tier
    // Resolve the user: metadata (MVP checkout) → else the Stripe customer's
    // email. The email path links subscriptions created OUTSIDE MVP's checkout
    // (Payment Link, dashboard, coupon link) where there's no user_id metadata
    // AND the user has no stripe_customer_id on file yet — previously these
    // matched 0 rows and the paid tier silently never applied.
    let userId = sub.metadata?.user_id || null
    if (tier && !userId) {
      userId = await findUserIdByEmail(admin, await stripeCustomerEmail(stripe, sub.customer))
    }
    if (tier) {
      // Catch a paid tier granted from a too-cheap price (e.g. Pro on $49).
      void alertIfTierPriceTooCheap(stripe, tier, priceId, sub.items.data[0]?.price?.unit_amount, sub.customer)
      // Stripe moved the period onto the subscription ITEM in newer API
      // versions (the SDK here is pinned to one of them); older event payloads
      // still carry it on the subscription. Read both, item first, so the
      // quota window is the real billing period on either.
      // The first paid month after a free week starts on the free week's
      // first day (lib/billing-period-heal allowancePeriodOf; Seb, 2026-12-22).
      const allowanceMonth = allowancePeriodOf(sub as never)
      const baseFields = {
        stripe_customer_id: sub.customer,
        stripe_subscription_id: sub.id,
        subscription_status: subCancelling(sub) ? 'canceling' : sub.status,
        subscription_period_start: allowanceMonth?.start ?? null,
        subscription_period_end: allowanceMonth?.end ?? null,
      }

      // Don't RAISE the tier while the subscription's money isn't settled. A
      // failed upgrade proration (proration_behavior 'always_invoice' with a
      // declined card) can leave sub.status='active' but with an OPEN, unpaid
      // invoice — so status alone isn't enough; we check the latest invoice.
      // When unsettled we still record status + period, but leave the tier at
      // whatever's on file (the old, paid-for plan), so nobody gets the higher
      // tier for free during dunning. invoice.payment_succeeded grants the tier
      // the moment the charge clears. Never DOWNGRADES here — only withholds a
      // raise — so a transient past_due on a normal renewal can't strip access.
      const UNPAID = new Set(['past_due', 'unpaid', 'incomplete', 'incomplete_expired'])
      let settled = !UNPAID.has(sub.status)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const latestInvoiceId = (sub as any).latest_invoice
      if (settled && typeof latestInvoiceId === 'string' && latestInvoiceId) {
        try {
          const li = await stripe.invoices.retrieve(latestInvoiceId)
          const owes = (li?.amount_due ?? 0) > 0 && (li?.status === 'open' || li?.status === 'uncollectible')
          if (owes) settled = false
        } catch { /* keep the status-based decision */ }
      }
      // Apply the tier only when settled; otherwise record status + period only.
      const fields = settled ? { ...baseFields, tier } : baseFields

      // If we know the user_id (stamped on the subscription at checkout), upsert
      // by user_id — this links the row + applies the tier even when
      // checkout.session.completed hasn't run yet (no chicken-and-egg on the
      // stripe_customer_id). Otherwise fall back to matching by customer id
      // (renewals / older subscriptions without our metadata).
      if (userId) {
        // Don't let a replayed/out-of-order event for an OLD subscription
        // overwrite the current one (churn-and-return race).
        if (await isStaleSubEvent(admin, stripe, userId, sub.id, sub.created ?? null)) {
          console.warn('[stripe-webhook] ignoring stale/out-of-order subscription event', { incoming: sub.id, userId })
        } else {
          const { error } = await admin.from('integrations').upsert({ user_id: userId, ...fields }, { onConflict: 'user_id' })
          if (error) return releaseAndRetry(admin, event.id, event.type, error)
          await recordSubscribedAt(admin, sub, { userId })
          // MOVED FROM TRYBE MVP Plus TO A PLAN (lib/trybe-plan): the same
          // subscription now bills Pro, so the TRYBE plan is closed.
          if (settled && (await trybePlanColumns(admin))) await (admin as any).from('integrations').update({ trybe_plan: null, trybe_plan_status: null }).eq('user_id', userId).eq('stripe_subscription_id', sub.id)
        }
      } else {
        // Same churn-and-return stale guard, keyed on the customer id (this
        // branch has no user_id metadata). Previously unguarded.
        if (await isStaleSubEventByCustomer(admin, stripe, sub.customer, sub.id, sub.created ?? null)) {
          console.warn('[stripe-webhook] ignoring stale/out-of-order subscription event (by customer)', { incoming: sub.id, customer: sub.customer })
        } else {
          const { error } = await admin.from('integrations').update(fields).eq('stripe_customer_id', sub.customer)
          if (error) return releaseAndRetry(admin, event.id, event.type, error)
          await recordSubscribedAt(admin, sub, { customer: sub.customer })
          if (settled && (await trybePlanColumns(admin))) await (admin as any).from('integrations').update({ trybe_plan: null, trybe_plan_status: null }).eq('stripe_customer_id', sub.customer).eq('stripe_subscription_id', sub.id)
        }
      }
    } else {
      console.warn('[stripe-webhook] subscription event with no resolvable tier', { priceId, subId: sub.id, hasMetaTier: !!sub.metadata?.tier })
    }
  }

  if (event.type === 'customer.subscription.deleted') {
    const sub = event.data.object as { id: string; customer: string; cancellation_details?: { reason?: string | null } | null }
    // WHY IT ENDED, KEPT (lib/billing-alert; Seb, 2026-10-27, Douglas): a plan
    // Stripe ended because every payment failed says so on the member's screen;
    // one the member cancelled does not.
    const endedStatus = sub.cancellation_details?.reason === 'payment_failed' ? ENDED_UNPAID : 'canceled'
    // A TRYBE MVP Plus plan on this subscription ends with it (lib/trybe-plan).
    // ALWAYS TRIED, NEVER BEHIND A PROBE: the update below clears the
    // subscription id, so a skipped close here could never be matched again
    // and the cancelled member kept the plan. Only a database without the
    // plan's columns (migration 479) lets it pass; any other error retries.
    {
      const { error: tErr } = await (admin as any).from('integrations').update({ trybe_plan: null, trybe_plan_status: endedStatus }) // eslint-disable-line @typescript-eslint/no-explicit-any
        .eq('stripe_customer_id', sub.customer).eq('stripe_subscription_id', sub.id)
      if (tErr && !missingPlanColumn(tErr)) return releaseAndRetry(admin, event.id, 'customer.subscription.deleted (TRYBE MVP Plus)', tErr)
    }
    // Downgrade to the free Trial when subscription cancelled.
    //
    // BUG FIX (2026-06-02 audit): previously matched on customer id
    // alone — `eq('stripe_customer_id', sub.customer)`. That's racy:
    // if a user churns + comes back with a NEW subscription (and the
    // OLD subscription's .deleted event arrives late or is replayed),
    // we'd flip their NEW subscription to trial because the customer
    // id is the same. Now we ALSO require the subscription id to
    // match the row's current `stripe_subscription_id` — so a stale
    // delete for an old subscription is harmless.
    const { error } = await admin.from('integrations')
      .update({
        tier: 'trial',
        stripe_subscription_id: null,
        subscription_status: endedStatus,
        subscription_period_start: null,
        subscription_period_end: null,
      })
      .eq('stripe_customer_id', sub.customer)
      .eq('stripe_subscription_id', sub.id)
    if (error) return releaseAndRetry(admin, event.id, 'customer.subscription.deleted', error)
  }

  if (event.type === 'invoice.payment_failed') {
    const invoice = event.data.object as { customer: string }
    // Mark as past_due so the UI can show a warning. We do NOT downgrade
    // immediately — Stripe will retry per the dunning settings, and emit
    // customer.subscription.deleted if it eventually gives up.
    const { error } = await admin.from('integrations')
      .update({ subscription_status: 'past_due' })
      .eq('stripe_customer_id', invoice.customer)
    if (error) return releaseAndRetry(admin, event.id, 'invoice.payment_failed', error)
  }

  // Payment recovered after a failed invoice — clear the past_due flag so the
  // UI stops warning. Only touches rows we actually marked past_due; leaves a
  // 'canceling' or already-active status alone.
  if (event.type === 'invoice.payment_succeeded') {
    const invoice = event.data.object as { customer: string; subscription?: string | null; parent?: { subscription_details?: { subscription?: string | null } | null } | null }
    const { error } = await admin.from('integrations')
      .update({ subscription_status: 'active' })
      .eq('stripe_customer_id', invoice.customer)
      .eq('subscription_status', 'past_due')
    if (error) return releaseAndRetry(admin, event.id, 'invoice.payment_succeeded', error)

    // Grant the tier the customer is actually paid for now. This lands an
    // upgrade whose proration we WITHHELD until payment cleared (see the unpaid
    // guard on subscription.updated), and self-heals any tier drift. Guarded to
    // the row's CURRENT subscription so a replayed invoice for an old
    // subscription can't overwrite a newer plan. Reads the real price → tier,
    // so it can never grant more than what's paid.
    // Newer API versions moved it to parent.subscription_details.
    const subId = invoice.subscription || invoice.parent?.subscription_details?.subscription || null
    if (subId) {
      let paidTier: Tier | undefined
      let paidPeriod: ReturnType<typeof periodOf> = null
      // TRYBE MVP Plus (lib/trybe-plan): the plan and its status, read from the
      // subscription this invoice paid. The trial's end (day 4) used to be
      // written only by customer.subscription.updated, so one missed event left
      // a paying member on the trial's allowances; every paid invoice now
      // writes what Stripe says.
      let paidTrybe: { plan: 'month' | 'year'; status: string } | null = null
      try {
        const s = await stripe.subscriptions.retrieve(subId)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const pid = (s as any)?.items?.data?.[0]?.price?.id as string | undefined
        paidTier = pid ? PRICE_TO_TIER[pid] : undefined
        const tPlan = trybeIntervalOfPrice(pid)
        if (tPlan) paidTrybe = { plan: tPlan, status: String(s.status) }
        // The month this invoice paid for, written with the tier, so every
        // paid invoice also repairs a period a missed event left blank.
        // A Pro month after a free week starts on the free week's first day
        // (allowancePeriodOf); TRYBE MVP Plus keeps Stripe's own month.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        paidPeriod = tPlan ? periodOf(s as any) : allowancePeriodOf(s as any)
      } catch { /* leave tier as-is on any lookup failure */ }
      if (paidTrybe) {
        const { error: pErr } = await (admin as any).from('integrations') // eslint-disable-line @typescript-eslint/no-explicit-any
          .update({ trybe_plan: paidTrybe.plan, trybe_plan_status: paidTrybe.status })
          .eq('stripe_customer_id', invoice.customer)
          .eq('stripe_subscription_id', subId)
        if (pErr && !missingPlanColumn(pErr)) return releaseAndRetry(admin, event.id, 'invoice.payment_succeeded (TRYBE MVP Plus)', pErr)
        const dropped = await lowerTierMovedToPlus(admin, stripe, { customerId: String(invoice.customer) }, subId)
        if (dropped) return releaseAndRetry(admin, event.id, 'invoice.payment_succeeded (Pro moved to TRYBE MVP Plus)', dropped)
      }
      if (paidTier || paidPeriod) {
        const { error: tErr } = await admin.from('integrations')
          .update({
            ...(paidTier ? { tier: paidTier } : {}),
            ...(paidPeriod ? { subscription_period_start: paidPeriod.start, subscription_period_end: paidPeriod.end } : {}),
          })
          .eq('stripe_customer_id', invoice.customer)
          .eq('stripe_subscription_id', subId)
        if (tErr) return releaseAndRetry(admin, event.id, 'invoice.payment_succeeded', tErr)
      }
      // THE FIRST REAL CHARGE AFTER A FREE WEEK is the sale, so it is the
      // Purchase Meta hears (checkout reported StartTrial). Only for a
      // subscription that had a trial, and only its first paid invoice.
      await purchaseAfterFreeWeek(stripe, subId, event.data.object as { id: string; amount_paid?: number | null; customer_email?: string | null })
    }
  }

  return NextResponse.json({ received: true })
  } catch (err) {
    // A throw after the claim would otherwise leave the event claimed but
    // unprocessed; Stripe's retry would be deduped to 200 and the write lost.
    // Release the claim so the retry re-processes (all writes are idempotent).
    return releaseAndRetry(admin, event.id, event.type, { message: err instanceof Error ? err.message : String(err) })
  }
}

/**
 * WHEN THIS SUBSCRIPTION STARTED, from Stripe's own start date, for the
 * first-week quarter allowances and the 7-day refund (lib/intro-allowance,
 * lib/creator-refund). Its own write, after the billing fields are saved, so
 * a database without migration 439 still records everything else and the
 * event is never retried over this column.
 *
 * THE FIRST START IS KEPT (2026-10-28, Douglas). A member who comes back on a
 * new subscription is not a new member: writing the new start date would put
 * a paying member back on quarter allowances for a week. So an earlier date
 * already on file stays.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function recordSubscribedAt(admin: any, sub: { start_date?: number | null; created?: number | null }, who: { userId?: string; customer?: unknown }) {
  const secs = typeof sub.start_date === 'number' ? sub.start_date : typeof sub.created === 'number' ? sub.created : null
  if (secs == null) return
  const at = new Date(secs * 1000).toISOString()
  try {
    const read = admin.from('integrations').select('subscribed_at')
    const { data: cur } = who.userId ? await read.eq('user_id', who.userId).maybeSingle() : await read.eq('stripe_customer_id', who.customer).maybeSingle()
    const had = Date.parse(String((cur as { subscribed_at?: string | null } | null)?.subscribed_at ?? ''))
    if (Number.isFinite(had) && had <= secs * 1000) return
    const q = admin.from('integrations').update({ subscribed_at: at })
    const { error } = who.userId ? await q.eq('user_id', who.userId) : await q.eq('stripe_customer_id', who.customer)
    if (error && !/subscribed_at/.test(error.message || '')) console.warn('[stripe-webhook] subscribed_at not saved', error.message)
  } catch { /* the billing fields above are what matters; this never fails the event */ }
}

/**
 * THE FREE WEEK AT SIGNUP (lib/guarantee, Seb 2026-10-19). A monthly signup
 * arrives trialing. One free week per creator, matched on the card and the
 * email (lib/creator-refund priorFreeWeek) against earlier free weeks
 * (migration 444, creator_trials) and earlier refunds (creator_refunds): a
 * match ends the trial now, so Stripe charges the month today, and the reason
 * is written down. Every free week started is recorded so the next one can be
 * matched. Without migration 444 nothing can be matched, so the free week is
 * kept and the team is told once per signup rather than charged on a guess.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function freeWeekAtSignup(admin: any, stripe: ReturnType<typeof getStripe>, o: { userId: string; subscriptionId: string; customerId: string; email: string | null }): Promise<{ status: string; freeWeek: boolean; period: ReturnType<typeof periodOf>; startedAt: number | null }> {
  let sub
  try { sub = await stripe.subscriptions.retrieve(o.subscriptionId) } catch { return { status: 'active', freeWeek: false, period: null, startedAt: null } }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let period = periodOf(sub as any)
  const startedAt = (typeof sub.start_date === 'number' ? sub.start_date : null) ?? (typeof sub.created === 'number' ? sub.created : null)
  if (sub.status !== 'trialing') return { status: sub.status, freeWeek: false, period, startedAt }
  // The card it started on: the subscription's own, else the customer's.
  let card: string | null = null
  try {
    const pmId = typeof sub.default_payment_method === 'string' ? sub.default_payment_method
      : (await stripe.paymentMethods.list({ customer: o.customerId, type: 'card', limit: 1 })).data[0]?.id
    if (pmId) card = (await stripe.paymentMethods.retrieve(pmId)).card?.fingerprint ?? null
  } catch { /* matched on the email alone */ }
  const email = normalizeEmail(o.email)
  const or = [email ? `email_norm.eq.${email}` : '', card ? `card_fingerprint.eq.${card}` : ''].filter(Boolean).join(',')
  let reason: string | null = null
  let matchable = true
  if (or) {
    const [t, r] = await Promise.all([
      admin.from('creator_trials').select('user_id,email_norm,card_fingerprint').or(or).limit(20),
      admin.from('creator_refunds').select('user_id,email_norm,card_fingerprint,youtube_channel_id,amazon_tag,storefront,refunded_at').or(or).limit(20),
    ])
    if (t.error) { matchable = false; console.warn('[stripe-webhook] free week not matched (run migration 444):', t.error.message) }
    reason = priorFreeWeek(o.userId, { email, card }, (t.data ?? []) as TrialRow[], (r.data ?? []) as RefundRow[])
  }
  if (!matchable) {
    await alertOps('A free week could not be checked', `Signup ${o.userId} kept its free week because creator_trials is missing. Run migration 444 in Supabase so a second free week on the same card or email is charged instead.`)
    return { status: 'trialing', freeWeek: true, period, startedAt }
  }
  let status = 'trialing'
  if (reason) {
    try {
      const ended = await stripe.subscriptions.update(sub.id, { trial_end: 'now', proration_behavior: 'none' })
      status = ended.status
      // Charged now, so the month starts now, not when the free week would have ended.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      period = periodOf(ended as any) ?? period
      // The charge did not clear: cancelled, never a plan left open unpaid.
      if (!GRANTED_AT_SIGNUP.has(status)) {
        const d = await cancelDeclinedSignup(stripe, sub.id, o.userId, status)
        status = d.status
        reason = `${reason} ${d.words}`
      }
    } catch (e) {
      // Said, not swallowed: the member keeps a free week they should not have.
      reason = `${reason} Ending the free week failed (${e instanceof Error ? e.message : 'unknown'}), so it was kept.`
      await alertOps('A repeat free week could not be ended', `Signup ${o.userId}: ${reason}`)
    }
  }
  try {
    await admin.from('creator_trials').upsert({
      user_id: o.userId, email_norm: email, card_fingerprint: card,
      stripe_customer_id: o.customerId, stripe_subscription_id: sub.id,
      free_week: status === 'trialing', reason,
    }, { onConflict: 'user_id' })
  } catch { /* the signup itself is what matters */ }
  return { status, freeWeek: status === 'trialing', period, startedAt }
}

/**
 * THE TRYBE MVP Plus TRIAL AT SIGNUP (lib/trybe-plan TRYBE_TRIAL, Seb
 * 2026-12-03). A monthly signup arrives trialing. One trial per creator,
 * matched on the card and the email against earlier TRYBE MVP Plus trials
 * (migration 483, trybe_plan_trials): a match ends the trial now, so Stripe
 * charges the month today, and the reason is written down. Every trial
 * started is recorded. Without migration 483 nothing can be matched, so the
 * trial is kept and the team is told, as Pro's free week does.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function trybeTrialAtSignup(admin: any, stripe: ReturnType<typeof getStripe>, o: { userId: string; sub: any; customerId: string; email: string | null }): Promise<{ status: string; period: ReturnType<typeof periodOf> }> {
  const sub = o.sub
  let period = periodOf(sub)
  let card: string | null = null
  try {
    const pmId = typeof sub.default_payment_method === 'string' ? sub.default_payment_method
      : (await stripe.paymentMethods.list({ customer: o.customerId, type: 'card', limit: 1 })).data[0]?.id
    if (pmId) card = (await stripe.paymentMethods.retrieve(pmId)).card?.fingerprint ?? null
  } catch { /* matched on the email alone */ }
  const email = normalizeEmail(o.email)
  const or = [email ? `email_norm.eq.${email}` : '', card ? `card_fingerprint.eq.${card}` : ''].filter(Boolean).join(',')
  let reason: string | null = null
  if (or) {
    const t = await admin.from('trybe_plan_trials').select('user_id,email_norm,card_fingerprint,stripe_subscription_id').or(or).limit(20)
    if (t.error) {
      await alertOps(`A ${TRYBE_PLAN_NAME} trial could not be checked`, `Signup ${o.userId} kept its 3 free days because trybe_plan_trials is missing. Run migration 483 in Supabase so a second trial on the same card or email is charged instead.`)
      return { status: 'trialing', period }
    }
    const prior = ((t.data ?? []) as Array<{ card_fingerprint: string | null; email_norm: string | null; stripe_subscription_id: string | null }>).find((r) => r.stripe_subscription_id !== sub.id)
    if (prior) reason = card && prior.card_fingerprint === card ? `This card already had a ${TRYBE_PLAN_NAME} free trial.` : `This email already had a ${TRYBE_PLAN_NAME} free trial.`
  }
  let status = 'trialing'
  if (reason) {
    try {
      const ended = await stripe.subscriptions.update(sub.id, { trial_end: 'now', proration_behavior: 'none' })
      status = ended.status
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      period = periodOf(ended as any) ?? period
      // The charge did not clear: cancelled, never a plan left open unpaid.
      if (!GRANTED_AT_SIGNUP.has(status)) {
        const d = await cancelDeclinedSignup(stripe, sub.id, o.userId, status)
        status = d.status
        reason = `${reason} ${d.words}`
      }
    } catch (e) {
      reason = `${reason} Ending the trial failed (${e instanceof Error ? e.message : 'unknown'}), so it was kept.`
      await alertOps(`A repeat ${TRYBE_PLAN_NAME} trial could not be ended`, `Signup ${o.userId}: ${reason}`)
    }
  }
  try {
    await admin.from('trybe_plan_trials').upsert({
      user_id: o.userId, email_norm: email, card_fingerprint: card,
      stripe_customer_id: o.customerId, stripe_subscription_id: sub.id,
      trial: status === 'trialing', reason,
    }, { onConflict: 'user_id' })
  } catch { /* the signup itself is what matters */ }
  return { status, period }
}

/**
 * The Purchase for a subscription that started with a free week: its first
 * paid invoice, once, with the same match data the signup carried (stamped on
 * the subscription's metadata at checkout).
 */
async function purchaseAfterFreeWeek(stripe: ReturnType<typeof getStripe>, subId: string, invoice: { id: string; amount_paid?: number | null; customer_email?: string | null }) {
  if (!invoice.amount_paid || invoice.amount_paid <= 0) return
  try {
    const sub = await stripe.subscriptions.retrieve(subId)
    if (!sub.trial_end) return
    const paid = await stripe.invoices.list({ subscription: subId, status: 'paid', limit: 5 })
    if (paid.data.filter((i) => (i.amount_paid ?? 0) > 0).length !== 1) return
    const meta = (sub.metadata || {}) as { user_id?: string; tier?: Tier; fbp?: string; fbc?: string }
    const tier = meta.tier && TIERS[meta.tier] ? meta.tier : null
    await sendMetaEvent({
      eventName: 'Purchase',
      eventId: purchaseEventId(invoice.id),
      value: invoice.amount_paid / 100,
      currency: 'USD',
      email: invoice.customer_email,
      externalId: meta.user_id || null,
      fbp: meta.fbp || null,
      fbc: meta.fbc || null,
      ...(tier ? { custom: { tier, content_name: TIERS[tier].label } } : {}),
    })
  } catch (e) {
    console.warn('[stripe-webhook] Purchase after the free week not sent:', e instanceof Error ? e.message : e)
  }
}
