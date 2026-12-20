import { isSellableTier } from '@/lib/tier'
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createServerClient } from '@/lib/supabase/server'
import { getStripe, PRICE_IDS, isValidPriceId, annualPriceIdFor, type BillingInterval } from '@/lib/stripe'
import { FREE_WEEK_DAYS, FREE_WEEK_CHECKOUT_NOTE } from '@/lib/guarantee'
import { priceMismatch } from '@/lib/price-guard'
import { couponToApply } from '@/lib/coupon-guard'
import type { Tier } from '@/lib/tier'
import { SALES_PAUSED, SALES_PAUSED_MESSAGE } from '@/lib/sales-paused'
import { alertOps } from '@/lib/ops-alert'
import { reportRegistration } from '@/lib/meta-registration'
import { captchaEnforced, turnstileOk, requestIp, signupIpHash, paidSignupThrottled } from '@/lib/signup-guard'
import { PAID_SIGNUP_CONFIRMS_EMAIL, PAID_SIGNUP_CONFIRM_FIRST } from '@/lib/paid-signup'

/**
 * Paid signup in ONE flow: create the account + send the user straight to
 * Stripe — no email-confirmation interrupt.
 *
 * Why this exists: the normal /signup form requires the user to click a
 * confirmation email before they have a session, which means a visitor who
 * clicked "Get Pro" can't pay in one go — they sign up, confirm, and land on
 * trial. For a PAID plan we instead create the account already-confirmed
 * (they're about to pay, so they're real), sign them in, and hand back a Stripe
 * Checkout URL. The trial signup flow is unchanged and still confirms email.
 *
 * The tier is NOT granted here — it only applies when Stripe fires
 * checkout.session.completed / customer.subscription.* and the webhook upserts
 * it by the user_id we stamp on the session + subscription. So an abandoned
 * checkout just leaves a normal trial account, exactly like a trial signup.
 */
// Only the two plans MVP sells. Creator and Studio were in this list, so a stale
// /signup?plan=studio link rendered "Start your Studio plan" and then refused it
// as "Invalid plan." isSellableTier below would refuse them anyway.
// Pro is the one plan sold (2026-10-18). Mirrors SignupForm's list.
const PAID_TIERS: Tier[] = ['pro']

export async function POST(request: NextRequest) {
  if (SALES_PAUSED) {
    return NextResponse.json({ error: SALES_PAUSED_MESSAGE }, { status: 503 })
  }
  // A PAID SIGNUP CONFIRMS THE EMAIL FIRST (lib/paid-signup; Seb,
  // 2026-12-20). This route makes the account already confirmed, so while the
  // switch is on it makes nothing: the signup form uses Supabase's own signup
  // and its confirmation email, and the link opens checkout. A page loaded
  // before the change that still posts here is told to sign up again.
  if (PAID_SIGNUP_CONFIRMS_EMAIL) {
    return NextResponse.json({ error: PAID_SIGNUP_CONFIRM_FIRST, code: 'confirm_first' }, { status: 410 })
  }

  const { email, password, fullName, tier, referral, couponId, interval, captchaToken } = (await request.json().catch(() => ({}))) as {
    email?: string
    password?: string
    fullName?: string
    tier?: Tier
    referral?: string | null
    couponId?: string | null
    /** 'year' when they picked yearly on the pricing page (?billing=annual).
     *  This route used to ignore it, so a logged-out buyer who chose $999 a year
     *  was put on $99 a month. Same fallback as /api/stripe/checkout. */
    interval?: BillingInterval
    /** The Turnstile token the signup form collects (lib/signup-guard). */
    captchaToken?: string | null
  }

  const cleanEmail = (email || '').trim().toLowerCase()
  if (!cleanEmail || !password || password.length < 8) {
    return NextResponse.json(
      { error: 'Enter an email and a password of at least 8 characters.' },
      { status: 400 },
    )
  }
  // And only a plan MVP still sells (Creator and Studio are frozen), the same
  // rule checkout uses, so this route cannot create a new legacy subscriber.
  if (!tier || !PAID_TIERS.includes(tier) || !isSellableTier(tier)) {
    return NextResponse.json({ error: 'Invalid plan.' }, { status: 400 })
  }
  const annualId = interval === 'year' ? annualPriceIdFor(tier) : null
  if (interval === 'year' && !annualId) {
    void alertOps(
      'Yearly paid signup requested with no annual price configured',
      `Tier "${tier}" was bought with interval=year but no annual Stripe price is set. The customer was charged MONTHLY. Set it in Vercel and redeploy.`,
    )
  }
  const priceId = annualId ?? PRICE_IDS[tier as keyof typeof PRICE_IDS]
  if (!priceId) {
    return NextResponse.json({ error: 'Invalid plan.' }, { status: 400 })
  }
  // FAIL FAST on a misconfigured price env (mirrors /api/stripe/checkout). If
  // STRIPE_PRICE_<TIER> isn't a real "price_…" id, refuse BEFORE creating the
  // account so a first-time buyer gets a clear message + ops alert instead of a
  // raw 500 out of Stripe on the most fragile (first-purchase) path.
  if (!isValidPriceId(priceId)) {
    void alertOps(
      'Stripe price env misconfigured — paid signup blocked',
      `Tier "${tier}" resolved to a non-price value ("${String(priceId).slice(0, 10)}…"). STRIPE_PRICE_* must be a price_… id. Fix it in Vercel and redeploy.`,
    )
    return NextResponse.json({ error: 'Billing for this plan is temporarily unavailable. Our team has been alerted. Please try again shortly or contact support.' }, { status: 503 })
  }

  // And it must charge the price the page showed (lib/price-guard). Checked
  // BEFORE the account exists, so a refused buyer is not left half signed up.
  const mismatch = await priceMismatch(getStripe(), priceId, tier as Tier, annualId ? 'year' : 'month', 'paid signup')
  if (mismatch) return NextResponse.json({ error: mismatch.error }, { status: mismatch.status })

  const admin = createAdminClient()

  // CAPTCHA AND A PER-NETWORK CEILING BEFORE THE ACCOUNT EXISTS (2026-10-06
  // security audit). This route creates a CONFIRMED account with the service
  // key, so it skipped the captcha, the confirmation email and Supabase's own
  // signup limits: a script could mint Free accounts, each with an AI
  // allowance, from made-up addresses. See lib/signup-guard.ts.
  const ip = requestIp(request.headers)
  if (captchaEnforced() && !(await turnstileOk(captchaToken, ip))) {
    return NextResponse.json({ error: 'Please complete the captcha and try again.', code: 'captcha' }, { status: 400 })
  }
  if (await paidSignupThrottled(admin, signupIpHash(ip))) {
    return NextResponse.json({ error: 'Too many signups from this network just now. Try again in a little while.', code: 'rate_limited' }, { status: 429 })
  }

  // Create the account already email-confirmed. These users are about to pay,
  // so they're real; pre-confirming is what lets us skip the confirmation email
  // and send them straight to Stripe in a single flow.
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email: cleanEmail,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName || '' },
  })

  if (createErr || !created?.user) {
    const msg = createErr?.message || 'Could not create your account.'
    // Most common case: the email already has an account. Send them to sign in
    // and upgrade from inside the app rather than silently failing here.
    const already = /already|exists|registered/i.test(msg)
    return NextResponse.json(
      {
        error: already
          ? 'An account with this email already exists. Please sign in to upgrade.'
          : msg,
        code: already ? 'exists' : 'create_failed',
      },
      { status: already ? 409 : 400 },
    )
  }

  const userId = created.user.id

  // A paid signup is a registration too, and this is the ONLY place it can be
  // reported from. The account is created already-confirmed above, so this
  // buyer never comes back through /api/auth/callback, and Stripe's success_url
  // sends them to /billing, so they never render /onboarding either. Before
  // this, a paying customer could complete the entire flow without Meta ever
  // being told a registration happened. See lib/meta-registration.ts.
  //
  // The Purchase event still fires separately from the Stripe webhook once they
  // actually pay. This one marks the account existing, which is what the ad set
  // optimizes on, and an abandoned checkout leaves exactly that: an account.
  // AWAITED, never after(). See the same note in app/api/auth/callback: a
  // serverless function can be frozen as soon as the response is returned, so
  // an after() callback is dropped and the conversion is lost. This route is
  // about to call Stripe anyway, so a few hundred ms here is not the slow part.
  const ok = await reportRegistration({
    userId,
    email: cleanEmail,
    path: tier === 'amazon' ? 'amazon' : 'creator',
    source: 'paid-signup',
  })
  if (!ok) console.error(`[signup-paid] CompleteRegistration NOT accepted by Meta for ${userId}`)

  // Sign them in now so the session cookie is set on this response — when they
  // return from Stripe after paying they're already logged in and land on their
  // dashboard. email_confirm:true above means this isn't blocked by an
  // "email not confirmed" error. Non-fatal if it fails: the webhook still
  // applies the tier by user_id, and they can sign in afterward.
  try {
    const supabase = await createServerClient()
    await supabase.auth.signInWithPassword({ email: cleanEmail, password })
  } catch {
    /* best-effort cookie session */
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL!
  const stripe = getStripe()
  const approvedCoupon = await couponToApply(stripe, couponId, 'paid signup')
  // Meta match-quality cookies, carried to the webhook's Purchase exactly as
  // /api/stripe/checkout does. This route is where ad-driven buyers pay.
  const fbp = request.cookies.get('_fbp')?.value || ''
  const fbc = request.cookies.get('_fbc')?.value || ''
  // The account exists from here on. A Stripe failure used to escape as a raw
  // 500, the form said "try again", and the retry answered "an account with
  // this email already exists". Say what actually happened instead.
  // THE FREE WEEK (lib/guarantee, Seb 2026-10-19): the monthly plan takes the
  // card and charges nothing for 7 days; the yearly plan is charged now. The
  // webhook charges at once instead when this creator had a free week before.
  const freeWeek = !annualId
  let session
  try {
    session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      payment_method_types: ['card'],
      ...(freeWeek ? { payment_method_collection: 'always' as const } : {}),
      // The card form itself says what the card pays and when.
      ...(freeWeek ? { custom_text: { submit: { message: FREE_WEEK_CHECKOUT_NOTE } } } : {}),
      line_items: [{ price: priceId, quantity: 1 }],
      customer_email: cleanEmail,
      // Stamp BOTH the session and the subscription with user_id + tier so the
      // webhook can apply the upgrade regardless of which event arrives first
      // (mirrors /api/stripe/checkout).
      metadata: { user_id: userId, tier, ...(fbp ? { fbp } : {}), ...(fbc ? { fbc } : {}) },
      // fbp/fbc on the subscription too: the first real charge comes on day 8
      // with a free week, and the Purchase reported then needs them.
      subscription_data: {
        metadata: { user_id: userId, tier, ...(fbp ? { fbp } : {}), ...(fbc ? { fbc } : {}) },
        ...(freeWeek ? { trial_period_days: FREE_WEEK_DAYS, trial_settings: { end_behavior: { missing_payment_method: 'cancel' as const } } } : {}),
      },
      // Rewardful coupon (double-sided incentive) and manual promo codes are
      // mutually exclusive on a Checkout session — pick one.
      // Only an approved or mild coupon (lib/coupon-guard).
      ...(approvedCoupon ? { discounts: [{ coupon: approvedCoupon }] } : { allow_promotion_codes: true }),
      // Rewardful affiliate attribution.
      ...(referral ? { client_reference_id: referral } : {}),
      // Same shape as /api/stripe/checkout: `plan` gives the browser Purchase a
      // value and `cs` gives it the webhook's event id, so Meta counts the sale
      // once. Without them every paid signup was reported twice.
      success_url: `${appUrl}/billing?upgraded=1&plan=${tier}&cs={CHECKOUT_SESSION_ID}${freeWeek ? '&freeweek=1' : ''}`,
      cancel_url: `${appUrl}/pricing`,
    })
  } catch (e) {
    console.error('[signup-paid] checkout session failed', e instanceof Error ? e.message : e)
    return NextResponse.json({
      error: 'Your account is created, but checkout could not start. Sign in and open Plan & Billing to finish your purchase.',
      code: 'checkout_failed',
    }, { status: 502 })
  }

  return NextResponse.json({ url: session.url })
}
