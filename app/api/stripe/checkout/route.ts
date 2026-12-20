import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { couponToApply } from '@/lib/coupon-guard'
import { getStripe, PRICE_IDS, PRICE_ID_LIST, isValidPriceId, annualPriceIdFor, planChangeTarget, liveSubscriptionForEmail, UNLINKED_SUBSCRIPTION_WORDS, type BillingInterval } from '@/lib/stripe'
import { trybeIntervalOfPrice } from '@/lib/trybe-plan'
import { plusToProWeek, recordPlusProWeek, freeWeekEnd } from '@/lib/plus-pro-week'
import { FREE_WEEK_DAYS, FREE_WEEK_CHECKOUT_NOTE } from '@/lib/guarantee'
import { priceMismatch } from '@/lib/price-guard'
import { SALES_PAUSED, SALES_PAUSED_MESSAGE } from '@/lib/sales-paused'
import { alertOps } from '@/lib/ops-alert'
import { sendMetaEvent, purchaseEventId } from '@/lib/meta-capi'
import { TIERS, isSellableTier, type Tier } from '@/lib/tier'
import { SIGNUP_META, metaId } from '@/lib/paid-signup'

export async function POST(request: NextRequest) {
  // Hard stop: bulletproof gate that runs no matter how the user got
  // here (homepage CTA, direct /pricing URL, stale referrer link).
  if (SALES_PAUSED) {
    return NextResponse.json({ error: SALES_PAUSED_MESSAGE }, { status: 503 })
  }

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { tier, referral, couponId, promoCode, interval } = await request.json() as {
    tier: Tier
    referral?: string | null
    couponId?: string | null
    /** 'year' buys the annual price for this tier. For a NEW subscription
     *  anything else, including absent, means monthly. For an in-place plan
     *  change, absent means the member's CURRENT interval (lib/stripe
     *  planChangeTarget), which is what the upgrade preview quoted. */
    interval?: BillingInterval
    /** Customer-facing promotion code the user typed (e.g. "EARLY20"), NOT a
     *  Stripe promo_… object id. Only used by the in-place swap below — fresh
     *  Checkout sessions get Stripe's own "Add promotion code" field. */
    promoCode?: string | null
  }
  // FROZEN PLANS CANNOT BE BOUGHT. Creator and Studio still exist everywhere
  // else — renewals, the portal, and the webhook's price-to-tier mapping all
  // still resolve them, because five paying subscribers would otherwise break
  // at their next billing date. What stops is starting a NEW subscription.
  //
  // Gated here rather than only by removing the cards, because a stale link, a
  // cached page or a bookmarked /signup?plan=studio would otherwise create a
  // sixth legacy subscriber on a plan we have decided not to support.
  if (!isSellableTier(tier)) {
    return NextResponse.json({
      error: TIERS[tier as Tier]
        ? 'That plan is no longer available. Pro is the plan MVP sells now.'
        : 'Invalid tier',
    }, { status: 400 })
  }

  // ── MONTHLY UNLESS YEARLY WAS ASKED FOR AND IS ACTUALLY CONFIGURED ──────
  //
  // A yearly request for a tier with no annual price falls back to monthly
  // rather than failing. The alternative is a customer who clicked "pay yearly"
  // being shown an error they cannot act on, and the fallback is the thing they
  // were going to get anyway. It is logged, because a yearly button that
  // quietly charges monthly is its own small lie and somebody should know the
  // env var is missing.
  const wantsAnnual = interval === 'year'
  const annualId = wantsAnnual ? annualPriceIdFor(tier) : null
  if (wantsAnnual && !annualId) {
    void alertOps(
      'Yearly checkout requested with no annual price configured',
      `Tier "${tier}" was bought with interval=year but STRIPE_PRICE_${String(tier).toUpperCase()}_ANNUAL is not set. The customer was charged MONTHLY. Set it in Vercel and redeploy.`,
    )
  }
  const priceId = annualId ?? PRICE_IDS[tier as keyof typeof PRICE_IDS]
  if (!priceId) {
    // A plan we sell, with no price env set, is a configuration fault and not a
    // bad request — and it is the LIKELIER fault on a plan added recently.
    //
    // This branch used to answer "Invalid tier" and page nobody, while the
    // malformed-price branch below alerted ops. So a blank STRIPE_PRICE_AMAZON
    // in Vercel would take the checkout the ads are buying, tell the customer
    // they had chosen an invalid plan, and leave no trace anywhere. Whoever
    // added the tier gets told; the customer is not blamed for it.
    if (tier in PRICE_IDS) {
      void alertOps(
        'Stripe price env missing — checkout blocked',
        `Tier "${tier}" has no STRIPE_PRICE_* value set. Set it in Vercel and redeploy; until then this plan cannot be bought.`,
      )
      return NextResponse.json({
        error: 'Billing for this plan is temporarily unavailable. Our team has been alerted. Please try again shortly or contact support.',
      }, { status: 503 })
    }
    return NextResponse.json({ error: 'Invalid tier' }, { status: 400 })
  }
  // FAIL FAST on a misconfigured price env. If STRIPE_PRICE_<TIER> isn't a
  // "price_…" id (mis-pasted secret key / product id / blank), don't proceed —
  // starting checkout with a bad price either 500s at Stripe or, worse, falls
  // through to the metadata.tier path and grants the tier at the wrong price.
  // Refuse with a clear message and page ops so it gets fixed in Vercel.
  if (!isValidPriceId(priceId)) {
    void alertOps(
      'Stripe price env misconfigured — checkout blocked',
      `Tier "${tier}" resolved to a non-price value ("${String(priceId).slice(0, 10)}…"). STRIPE_PRICE_* must be a price_… id. Fix it in Vercel and redeploy.`,
    )
    return NextResponse.json({ error: 'Billing for this plan is temporarily unavailable. Our team has been alerted. Please try again shortly or contact support.' }, { status: 503 })
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL!

  const stripe = getStripe()
  // The Stripe price must charge what the page showed (lib/price-guard).
  const mismatch = await priceMismatch(stripe, priceId, tier as Tier, annualId ? 'year' : 'month', 'checkout')
  if (mismatch) return NextResponse.json({ error: mismatch.error }, { status: mismatch.status })
  // A paid signup confirms its email first (lib/paid-signup), so the
  // affiliate referral and coupon it arrived with were saved on the account.
  // Used when this page sent none, for instance when the confirmation email
  // was opened on another device. The coupon is still vetted below.
  const meta = (user.user_metadata || {}) as Record<string, unknown>
  const refId = referral || metaId(meta[SIGNUP_META.referral])
  const approvedCoupon = await couponToApply(stripe, couponId || metaId(meta[SIGNUP_META.coupon]), 'checkout')

  // Meta match-quality signals. `_fbp` is the pixel's browser id and `_fbc`
  // encodes the ad click that brought them here. Server-side Purchase events
  // sent without these match far fewer people back to an ad, which is what
  // makes a campaign look unprofitable when it isn't. Read them here (the last
  // point where we still have the user's cookies) and carry them to Stripe so
  // the webhook, which has no cookies at all, can attach them.
  const fbp = request.cookies.get('_fbp')?.value || ''
  const fbc = request.cookies.get('_fbc')?.value || ''
  const clientUserAgent = request.headers.get('user-agent') || ''
  const clientIp = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || ''

  // ── Existing subscriber → change plan IN PLACE with proration ────────────
  // Spinning up a fresh Checkout subscription for someone who already pays
  // would leave them with TWO live subscriptions (double-billed) and throw
  // away the money they've already paid this cycle. Instead, if they have a
  // live subscription, swap its price and let Stripe prorate: the unused
  // portion of the current plan is credited toward the new one, so they only
  // pay the difference. The customer.subscription.updated webhook maps the new
  // price → new tier; we also flip the tier here so access is instant.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: ig } = await (supabase as any)
    .from('integrations')
    .select('stripe_customer_id')
    .eq('user_id', user.id)
    .maybeSingle()
  const customerId: string | null = ig?.stripe_customer_id ?? null

  if (customerId) {
    try {
      const subs = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 20 })
      const live = subs.data.find(s => ['active', 'trialing', 'past_due', 'unpaid'].includes(s.status))
      const item = live?.items.data[0]
      if (live && item) {
        // SAME PRICE THE PREVIEW QUOTED: the member's current interval unless
        // they picked one, and a member who joined before the March 15 price
        // change keeps that price level on whichever plan they move to
        // (lib/stripe planChangeTarget). Everyone else moves to the new-member
        // price.
        const change = planChangeTarget(tier, interval, item.price)
        const changePriceId = change.priceId ?? priceId
        // A yearly member kept on yearly with no yearly price for this tier is
        // moved to monthly. The preview told them; ops should know too. (An
        // explicit yearly request was already reported above.)
        if (change.fellBackToMonthly && !wantsAnnual) {
          void alertOps(
            'Yearly plan change with no annual price configured',
            `A yearly member moved to "${tier}" but no yearly price resolves for it, so they were moved to MONTHLY. Set STRIPE_PRICE_${String(tier).toUpperCase()}_ANNUAL in Vercel and redeploy.`,
          )
        }
        // Resolve a typed promotion code FIRST — before both the
        // already-on-plan short-circuit and any subscription write. Two
        // reasons: a bad code becomes a clean 400 with nothing changed, and
        // someone ALREADY on the right plan can still redeem one. That second
        // case is why this sits above the check below: handing a customer a
        // code they physically cannot enter (because they're on the plan
        // already) is the same dead end the promo field was added to remove.
        //
        // Existing subscribers get no promo field from Stripe at all — the
        // "Add promotion code" box only exists on Checkout, which this whole
        // branch skips because a second Checkout subscription would
        // double-bill them.
        let promotionCodeId: string | null = null
        const typedCode = (promoCode || '').trim()
        if (typedCode) {
          const found = await stripe.promotionCodes.list({ code: typedCode, active: true, limit: 1 })
          promotionCodeId = found.data[0]?.id ?? null
          if (!promotionCodeId) {
            return NextResponse.json({
              error: `"${typedCode}" isn't an active promo code. Check for typos, and note it's the short code (like SAVE20), not the promo_… id from Stripe.`,
            }, { status: 400 })
          }
        }

        // If a scheduled change is attached (e.g. a queued end-of-period
        // downgrade), any new plan action supersedes it — release the schedule
        // so we act on the live subscription. Re-selecting the CURRENT plan
        // therefore simply CANCELS a pending downgrade.
        let releasedSchedule = false
        if (live.schedule) {
          try {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            await stripe.subscriptionSchedules.release(typeof live.schedule === 'string' ? live.schedule : (live.schedule as any).id)
            releasedSchedule = true
          } catch { /* already released or completed — fine */ }
        }

        // Already on this plan → no plan change to make. Apply the discount
        // on its own if they supplied one, rather than saying nothing happened.
        // "This plan" is ANY price the tier has had at the same interval, not
        // just today's: a member who joined Pro at $199 and re-selects Pro (to
        // cancel a queued downgrade, say) keeps $199 rather than being moved to
        // the $299 new-member price as if it were an upgrade.
        const tierIds = PRICE_ID_LIST[tier as keyof typeof PRICE_ID_LIST] ?? []
        const sameInterval = (item.price?.recurring?.interval ?? 'month') === change.interval
        if (item.price?.id === changePriceId || (sameInterval && !!item.price?.id && tierIds.includes(item.price.id))) {
          if (promotionCodeId) {
            await stripe.subscriptions.update(live.id, {
              discounts: [{ promotion_code: promotionCodeId }],
              // Don't re-prorate: the price isn't moving, only the discount.
              proration_behavior: 'none',
            })
            return NextResponse.json({ updated: true, tier, alreadyOnPlan: true, discountApplied: true, ...(releasedSchedule ? { downgradeCancelled: true } : {}) })
          }
          return NextResponse.json({ updated: true, tier, alreadyOnPlan: true, ...(releasedSchedule ? { downgradeCancelled: true } : {}) })
        }

        // Upgrade or downgrade? Compare real Stripe amounts rather than
        // assuming tier order, so a future price change can't invert this.
        const newPrice = await stripe.prices.retrieve(changePriceId)
        // The same price is a move sideways, not a downgrade: nothing was paid
        // for that has to run out first, so it applies now (a $0 proration).
        // Queued to period end, a legacy $99 member who chose Pro at $99 was
        // told their plan would change next month (overnight audit, 2026-12-20).
        const isUpgrade = (newPrice.unit_amount ?? 0) >= (item.price?.unit_amount ?? 0)
        const canSchedule = ['active', 'trialing'].includes(live.status)

        // ── DOWNGRADE (on a healthy sub) → take effect at PERIOD END ──────────
        // The customer already paid for the current cycle at the higher plan, so
        // they keep it until the period lapses, THEN drop to the lower tier —
        // consistent with how cancellation behaves. Implemented with a Stripe
        // subscription schedule: phase 1 keeps the current price to period end,
        // phase 2 switches to the lower price (no proration — it's a clean swap
        // at renewal). We deliberately do NOT flip the local tier now; the
        // customer.subscription.updated webhook maps the lower tier when phase 2
        // activates. Delinquent subs (past_due/unpaid) skip scheduling and
        // downgrade immediately, since a schedule on a delinquent sub is fragile.
        if (!isUpgrade && canSchedule) {
          const schedule = await stripe.subscriptionSchedules.create({ from_subscription: live.id })
          const p0 = schedule.phases[0]
          const effectiveAt = p0?.end_date ?? null // unix seconds — current period end
          await stripe.subscriptionSchedules.update(schedule.id, {
            end_behavior: 'release', // hand control back to the subscription after phase 2 starts
            phases: [
              {
                items: [{ price: item.price!.id, quantity: 1 }],
                start_date: p0.start_date,
                end_date: p0.end_date,
              },
              {
                items: [{ price: changePriceId, quantity: 1 }],
                proration_behavior: 'none',
                // Stamp so the webhook resolves user + tier directly when this
                // phase activates and fires customer.subscription.updated.
                metadata: { user_id: user.id, tier },
                ...(promotionCodeId ? { discounts: [{ promotion_code: promotionCodeId }] } : {}),
              },
            ],
            metadata: { mvp_downgrade_to: tier, user_id: user.id },
          })
          // Local tier stays as-is until the schedule lands — access is unchanged
          // until period end.
          return NextResponse.json({ updated: true, scheduledDowngrade: true, tier, effectiveAt })
        }

        // A TRYBE MVP Plus member in the 3 free days moving to Pro: the free
        // days end now and Pro is charged today. Changing the price alone
        // kept the trial running, so Pro opened for $0 until day 4 and a
        // cancel before then cost nothing (lib/trybe-plan TRYBE_TRIAL).
        const endsTrybeTrial = live.status === 'trialing' && trybeIntervalOfPrice(item.price?.id) != null
        // A PLUS MEMBER'S FIRST MOVE TO PRO MONTHLY STARTS WITH PRO'S FREE WEEK
        // (lib/plus-pro-week; Seb, 2026-12-20): Pro opens now with 7 free days,
        // the unused Plus time is credited, and the first Pro charge is on day
        // 8. One free week per creator, matched as a signup's is; anything that
        // cannot be checked is charged now, as before.
        const week = await plusToProWeek(createAdminClient(), stripe, {
          userId: user.id, email: user.email, customerId, subs: subs.data, live, fromPriceId: item.price?.id, tier, interval: change.interval,
        })
        const weekEnd = week.ok ? freeWeekEnd() : null
        const updated = await stripe.subscriptions.update(live.id, {
          items: [{ id: item.id, price: changePriceId }],
          ...(weekEnd ? { trial_end: weekEnd } : endsTrybeTrial ? { trial_end: 'now' as const } : {}),
          // UPGRADE → bill the difference NOW. With 'create_prorations' the
          // charge was deferred to the next invoice, so someone could move to
          // a higher plan, get the bigger limits instantly, and pay nothing
          // until the next billing date — or drop back down before it and
          // largely avoid paying at all. Generation is real AI spend, so that
          // window had teeth. It also made the eventual invoice look like it
          // came out of nowhere, which is exactly what confused the customer
          // who prompted this.
          //
          // DOWNGRADE → keep deferring. The proration is a CREDIT; invoicing
          // it immediately would raise a negative invoice instead of simply
          // reducing what they owe next time.
          // The free week: nothing is billed now; the unused Plus time is a
          // credit on the first Pro invoice.
          proration_behavior: weekEnd ? 'create_prorations' : isUpgrade ? 'always_invoice' : 'create_prorations',
          // Applied in the SAME update as the price swap so the two can't land
          // half-done — Stripe either accepts both or neither.
          ...(promotionCodeId ? { discounts: [{ promotion_code: promotionCodeId }] } : {}),
          // Stamp so the webhook resolves user + tier directly.
          metadata: { user_id: user.id, tier },
          expand: ['latest_invoice'],
        })

        // Did the immediate charge actually clear? The price change sticks
        // either way (Stripe has moved the subscription), and the webhook is
        // the source of truth for tier — but a silent decline would leave them
        // on the new plan with an unpaid invoice and no idea, so surface it.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const inv = updated.latest_invoice as any
        const chargeCleared = !isUpgrade || !!weekEnd || !inv || inv.status === 'paid' || (inv.amount_due ?? 0) === 0
        if (weekEnd) await recordPlusProWeek(createAdminClient(), { userId: user.id, customerId, subscriptionId: live.id, week })
        const chargedAmount = isUpgrade && !weekEnd && inv?.amount_paid ? inv.amount_paid / 100 : 0

        // Reflect the new tier immediately ONLY if the upgrade charge cleared
        // (webhook re-confirms it). On a decline we DON'T grant the higher tier
        // locally — that would hand the user the bigger limits (real AI spend)
        // for free during Stripe's dunning window. We flag past_due so the UI
        // warns, and the webhook grants the tier the moment payment succeeds
        // (invoice.payment_succeeded). Downgrades and non-upgrades always have
        // chargeCleared true, so their tier flip is unchanged.
        // With the server key: plan and billing fields are server-managed
        // (migration 393 stops a signed-in session from writing them).
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (createAdminClient() as any).from('integrations')
          .update(chargeCleared ? { tier } : { subscription_status: 'past_due' })
          .eq('user_id', user.id)

        // ── Meta Purchase for an IN-PLACE upgrade ──────────────────────────
        // This branch never touches Checkout, so it produces no
        // checkout.session.completed and no /billing?upgraded=1 redirect.
        // Before this, every upgrade (Creator → Studio → Pro) was invisible to
        // Meta, which meant ad optimization only ever saw first-time buyers and
        // none of the expansion revenue they lead to.
        //
        // Only fires when the proration charge actually CLEARED. Reporting a
        // declined upgrade as revenue would teach Meta to buy more of exactly
        // the traffic that fails to pay.
        if (isUpgrade && chargeCleared && chargedAmount > 0) {
          await sendMetaEvent({
            eventName: 'Purchase',
            // Keyed on the proration invoice: stable, and unique per upgrade.
            eventId: purchaseEventId(inv?.id || `${live.id}_${changePriceId}`),
            value: chargedAmount,
            currency: 'USD',
            email: user.email,
            externalId: user.id,
            fbp, fbc,
            clientIpAddress: clientIp,
            clientUserAgent,
            custom: { tier, content_name: TIERS[tier].label, upgrade: true },
          })
        }
        return NextResponse.json({
          updated: true,
          tier,
          chargedNow: chargedAmount || undefined,
          // Said on Billing: the free week and the day the first charge falls.
          ...(weekEnd ? { freeWeek: true, chargeAt: weekEnd } : {}),
          ...(chargeCleared ? {} : {
            warning: "Your plan is switched, but the payment for the difference didn't go through. Update your card in Manage subscription so the invoice clears.",
          }),
        })
      }
      // customerId exists but no live subscription (cancelled/expired) → fall
      // through to a fresh Checkout below.
    } catch (err) {
      // If the in-place swap fails for any reason, don't fall through to a new
      // subscription (that would double-bill). Surface the error instead.
      const msg = err instanceof Error ? err.message : 'Could not change your plan. Please try again or use Manage subscription.'
      return NextResponse.json({ error: msg }, { status: 500 })
    }
  }

  // THE FREE WEEK (lib/guarantee, Seb 2026-10-19): the monthly plan takes the
  // card and charges nothing for 7 days, for an account that was never a
  // Stripe customer. A returning member, and the yearly plan, are charged now.
  // The webhook also charges at once when the card or email had one before.
  const freeWeek = !annualId && !customerId
  // NOTHING LIVE ON FILE, BUT STRIPE MAY HAVE ONE: a checkout finished seconds
  // ago (every Pro checkout makes a new Stripe customer) is not on the account
  // until its webhook lands. Asked by email so a second subscription never starts.
  if (await liveSubscriptionForEmail(stripe, user.email)) {
    return NextResponse.json({ error: UNLINKED_SUBSCRIPTION_WORDS }, { status: 409 })
  }
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    payment_method_types: ['card'],
    ...(freeWeek ? { payment_method_collection: 'always' as const } : {}),
    // The card form itself says what the card pays and when.
    ...(freeWeek ? { custom_text: { submit: { message: FREE_WEEK_CHECKOUT_NOTE } } } : {}),
    line_items: [{ price: priceId, quantity: 1 }],
    customer_email: user.email,
    // fbp/fbc ride along so the webhook can attach them to the server-side
    // Purchase. Empty strings are omitted rather than stored blank.
    metadata: { user_id: user.id, tier, ...(fbp ? { fbp } : {}), ...(fbc ? { fbc } : {}) },
    // Also stamp the SUBSCRIPTION with the same metadata. Stripe does NOT copy
    // checkout-session metadata onto the subscription, so without this the
    // customer.subscription.created/updated events carry no user_id and the
    // webhook can only match by stripe_customer_id — which isn't linked yet on
    // a first purchase. Stamping the subscription lets the webhook upsert by
    // user_id directly, so the upgrade applies even if checkout.session.completed
    // is delayed or not subscribed in the dashboard.
    subscription_data: {
      metadata: { user_id: user.id, tier, ...(fbp ? { fbp } : {}), ...(fbc ? { fbc } : {}) },
      ...(freeWeek ? { trial_period_days: FREE_WEEK_DAYS, trial_settings: { end_behavior: { missing_payment_method: 'cancel' as const } } } : {}),
    },
    // Rewardful double-sided incentives vs manual promo codes —
    // Stripe makes these mutually exclusive on a Checkout session
    // (passing both 422s the request). So if Rewardful sent us a
    // coupon from the affiliate cookie (the visitor arrived via an
    // affiliate link and the campaign has the incentive enabled),
    // auto-apply that coupon. Otherwise show the "Add promotion code"
    // field for manual entry — same UX everyone else gets.
    // Only an approved or mild coupon (lib/coupon-guard): the id comes from
    // the browser, and any id on the account would otherwise be honoured.
    ...(approvedCoupon
      ? { discounts: [{ coupon: approvedCoupon }] }
      : { allow_promotion_codes: true }),
    // Rewardful affiliate attribution — the referral UUID lives in
    // client_reference_id, which Rewardful's Stripe webhook reads to
    // attribute the conversion to the correct affiliate.
    ...(refId ? { client_reference_id: refId } : {}),
    // `cs` carries the Checkout session id back so the browser can derive the
    // SAME Meta event_id the webhook uses and the two Purchase events
    // deduplicate. `plan` lets the browser report a real value instead of the
    // valueless Purchase it fired before.
    success_url: `${appUrl}/billing?upgraded=1&plan=${tier}&cs={CHECKOUT_SESSION_ID}${freeWeek ? '&freeweek=1' : ''}`,
    cancel_url: `${appUrl}/pricing`,
  })

  // Reaching Stripe's card form is the strongest pre-purchase intent signal we
  // have, and there are far more of these than sales. At MVP's volume that
  // matters: Purchase alone will never reach the ~50/week an ad set needs to
  // leave Meta's learning phase, so this is the event campaigns can optimize
  // on while Purchase stays the one we judge them by.
  await sendMetaEvent({
    eventName: 'InitiateCheckout',
    eventId: `cs_init_${session.id}`,
    value: TIERS[tier].price,
    currency: 'USD',
    email: user.email,
    externalId: user.id,
    fbp, fbc,
    clientIpAddress: clientIp,
    clientUserAgent,
    custom: { tier, content_name: TIERS[tier].label },
  })

  return NextResponse.json({ url: session.url })
}
