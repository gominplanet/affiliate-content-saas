'use client'

import { useRef, useState, useEffect } from 'react'
import Link from 'next/link'
import { parseOnboardingPath, confirmationLandingFor, type OnboardingPath } from '@/lib/onboarding-path'
import { trackMeta } from '@/lib/meta-pixel'

// Mirrors PAID_TIERS in app/api/auth/signup-paid/route.ts. The two lists
// disagreeing is what sent every logged-out "Get Amazon Influencer" click down
// the free path instead of to checkout, so scripts/test-signup-intent.ts fails
// the build if they drift again.
import { createBrowserClient } from '@/lib/supabase/client'
import { useRouter } from 'next/navigation'
import { SALES_PAUSED, SALES_PAUSED_MESSAGE } from '@/lib/sales-paused'
import TurnstileField, { captchaRequired, type TurnstileHandle } from '@/components/auth/TurnstileField'
import { friendlyAuthError, isExistingAccount } from '@/lib/auth-error'
import { safeNextPath } from '@/lib/safe-next'
import { FREE_WEEK_CTA, FREE_WEEK_ON_US } from '@/lib/guarantee'
import FreeWeekSteps from '@/components/landing/FreeWeekSteps'
import { PAID_SIGNUP_CONFIRMS_EMAIL, paidCheckoutPath, SIGNUP_META } from '@/lib/paid-signup'
import { TRYBE_FREE_LIVE, TRYBE_FREE_LANDING } from '@/lib/trybe-free'

// PRO ONLY, NO TRIAL (Seb, 2026-10-18): every signup is a Pro checkout. A
// link that still says ?tier=amazon or carries no plan at all buys Pro, and
// only an invited team member joins without paying.
const PAID_SIGNUP_TIERS = ['pro']

export default function SignupForm() {
  const router = useRouter()
  const supabase = createBrowserClient()

  // Hard stop: no new accounts during a pause. Existing users sign in
  // via /login as normal. Also recommended to flip Supabase Auth's
  // "Allow new users to sign up" off as a belt-and-suspenders measure.
  if (SALES_PAUSED) {
    return (
      <div className="card p-8 text-center">
        <h2 className="text-lg font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-2">Sign-ups paused</h2>
        <p className="text-sm text-[#6e6e73] dark:text-[#ebebf0] mb-4">{SALES_PAUSED_MESSAGE}</p>
        <p className="text-sm text-[#6e6e73] dark:text-[#ebebf0]">
          Already have an account?{' '}
          <Link href="/login" className="text-[#7C3AED] hover:underline font-medium">Sign in</Link>
        </p>
      </div>
    )
  }
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  // AN ADDRESS THAT ALREADY HAS AN ACCOUNT (Seb's win-back email, 2026-12-20).
  // Supabase sends no email for it and returns no error, so this page said
  // "Check your inbox" for an email that never came. It says so instead.
  const [alreadyMember, setAlreadyMember] = useState(false)
  const [paidTier, setPaidTier] = useState<string | null>(null)
  // Yearly chosen on the pricing page (?billing=annual). Was dropped here, so a
  // logged-out buyer who picked yearly was checked out monthly.
  const [annual, setAnnual] = useState(false)
  const [path, setPath] = useState<OnboardingPath | null>(null)
  // WHERE AN INVITE WAS GOING. /agency/accept/[token] sends a logged-out team
  // member here as ?next=, and this form used to drop it, so they confirmed
  // their email and landed in trial onboarding with the invite never accepted.
  const [nextPath, setNextPath] = useState<string | null>(null)
  // AN INVITED TEAM MEMBER is joining someone else's account, not starting a
  // trial: the trial pitch told them about free designs they are not getting.
  const invited = !!nextPath && nextPath.startsWith('/agency/accept/')
  // TRYBE MVP FREE (lib/trybe-free; Seb, 2026-11-19 "ok go live"): /signup?for=trybe
  // makes an account with no card, confirmed by email, that lands in TRYBE.
  const [trybeFree, setTrybeFree] = useState(false)
  const [captchaToken, setCaptchaToken] = useState<string | null>(null)
  const captchaRef = useRef<TurnstileHandle>(null)
  // Queue the submit until Turnstile mints a token instead of erroring when the
  // user clicks during its verify/retry window (the spurious "complete the
  // captcha" bug). See LoginForm for the same pattern.
  const [pendingSubmit, setPendingSubmit] = useState(false)
  const pendingTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  function clearPending() {
    setPendingSubmit(false)
    if (pendingTimer.current) { clearTimeout(pendingTimer.current); pendingTimer.current = null }
  }
  // Fire the queued submit once the token lands. In an effect (not the widget
  // callback) so it reads fresh `pendingSubmit` — TurnstileField captures its
  // onVerify closure once, which would otherwise go stale.
  useEffect(() => {
    if (captchaToken && pendingSubmit) { clearPending(); void doSignup(captchaToken) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [captchaToken, pendingSubmit])

  // A logged-out visitor who clicked a paid plan ("Get Pro") arrives as
  // /signup?tier=pro. In that case this form runs the PAID flow: create the
  // account + go straight to Stripe, no email confirmation. Read it once on
  // mount so the heading + button reflect "you're buying", not "free trial".
  useEffect(() => {
    // Accept BOTH ?tier= (the /pricing CheckoutButton) and ?plan= (the homepage
    // pricing cards link to /signup?plan=pro). Either should trigger the paid
    // flow — otherwise a homepage "Get Pro" click falls back to trial + email.
    const sp = new URLSearchParams(window.location.search)
    const t = sp.get('tier') || sp.get('plan')
    // 'amazon' belongs in this list. It was missing, and the consequence was not
    // cosmetic: a logged-out visitor who clicked "Get Amazon Influencer" arrived
    // here as /signup?tier=amazon, failed this check, and was quietly given the
    // FREE flow instead. They confirmed an email and landed in onboarding having
    // never seen a checkout. The API has always accepted the tier; only this
    // list did not.
    const next = safeNextPath(sp.get('next'))
    const joiningTeam = !!next && next.startsWith('/agency/accept/')
    const forTrybe = TRYBE_FREE_LIVE && !joiningTeam && (sp.get('for') || '').trim().toLowerCase() === 'trybe'
    setTrybeFree(forTrybe)
    if (!joiningTeam && !forTrybe) setPaidTier(t && PAID_SIGNUP_TIERS.includes(t) ? t : 'pro')
    setAnnual(sp.get('billing') === 'annual')
    // Which onboarding they came for. Carried in the URL because it has to
    // survive a round trip through their inbox.
    setPath(parseOnboardingPath(sp.get('for')) ?? (t === 'amazon' ? 'amazon' : null))
    // Same-origin paths only: it ends up in the post-confirmation redirect.
    setNextPath(safeNextPath(sp.get('next')) ?? (forTrybe ? TRYBE_FREE_LANDING : null))
    // Carried from the ad landing, where they already typed it. Asking for the
    // same address twice on consecutive screens is a drop-off for no reason.
    // Only shape-checked, never trusted: Supabase validates it for real and the
    // field stays editable.
    const e = (sp.get('email') || '').trim()
    if (e && e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) setEmail(e)
  }, [])
  const tierLabel = paidTier ? paidTier.charAt(0).toUpperCase() + paidTier.slice(1) : ''

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    // Not ready? Queue it — don't error — and fire when the token arrives.
    if (captchaRequired && !captchaToken) {
      setError(null)
      setPendingSubmit(true)
      if (pendingTimer.current) clearTimeout(pendingTimer.current)
      pendingTimer.current = setTimeout(() => {
        setPendingSubmit(false)
        setError('Couldn’t verify you’re human. Please try again.')
        captchaRef.current?.reset()
        setCaptchaToken(null)
      }, 15000)
      return
    }
    await doSignup(captchaToken)
  }

  async function doSignup(token: string | null) {
    setLoading(true)
    setError(null)

    // PAID PLAN, THE OLD ONE STEP FLOW: create the account already confirmed
    // and go straight to Stripe. Off while PAID_SIGNUP_CONFIRMS_EMAIL is on
    // (Seb, 2026-12-20): a paid signup then takes the signup below, with its
    // confirmation email, and the link opens checkout (lib/paid-signup).
    if (paidTier && !PAID_SIGNUP_CONFIRMS_EMAIL) {
      try {
        const rw = (window as unknown as {
          Rewardful?: { referral?: string | null; coupon?: { id?: string } | null }
        }).Rewardful
        const res = await fetch('/api/auth/signup-paid', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email,
            password,
            fullName,
            tier: paidTier,
            interval: annual ? 'year' : 'month',
            referral: rw?.referral ?? null,
            couponId: rw?.coupon?.id ?? null,
            // Verified server side: this route creates a confirmed account, so
            // it cannot lean on Supabase's own captcha check.
            captchaToken: token,
          }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data.url) {
          setError(data.error || 'Could not start checkout. Please try again.')
          setLoading(false)
          captchaRef.current?.reset()
          setCaptchaToken(null)
          return
        }
        window.location.href = data.url as string // → Stripe Checkout
      } catch {
        setError('Connection error. Please try again.')
        setLoading(false)
      }
      return
    }

    // Normal email-confirmation signup: free accounts into the onboarding
    // funnel, and paid plans too, whose link opens checkout. The plan, its
    // interval and the affiliate referral and coupon (the Rewardful cookie set
    // when the visitor came through an affiliate link) ride in the account's
    // metadata, so they reach checkout even when the email is opened on
    // another device.
    const rwPaid = paidTier ? (window as unknown as {
      Rewardful?: { referral?: string | null; coupon?: { id?: string } | null }
    }).Rewardful : undefined
    const paidMeta = paidTier ? {
      [SIGNUP_META.plan]: paidTier,
      [SIGNUP_META.interval]: annual ? 'year' : 'month',
      ...(rwPaid?.referral ? { [SIGNUP_META.referral]: rwPaid.referral } : {}),
      ...(rwPaid?.coupon?.id ? { [SIGNUP_META.coupon]: rwPaid.coupon.id } : {}),
    } : {}
    const { data: signedUp, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        // signup_for: a TRYBE MVP Free account is sent back to TRYBE, not to Billing
        // (app/(dashboard)/layout.tsx).
        data: { full_name: fullName, ...(trybeFree ? { signup_for: 'trybe' } : {}), ...paidMeta },
        captchaToken: token ?? undefined,
        // Send the confirmation link through our auth callback (which exchanges
        // the code for a session) and on to onboarding. window.origin keeps it
        // correct across preview + prod. NOTE: the Supabase Auth → URL
        // Configuration redirect allow-list must include <site>/api/auth/callback.
        // The confirmation link comes back through our callback and on to the
        // onboarding that matches what they signed up FOR. An Amazon influencer
        // sent to the default funnel meets "Connect YouTube", required, with
        // every later step locked, which is the end of the road for them.
        // An explicit ?next= (an agency invite) outranks the onboarding landing.
        // A paid plan's link lands on Billing, which opens its checkout.
        emailRedirectTo: `${window.location.origin}/api/auth/callback?next=${encodeURIComponent(nextPath ?? (paidTier ? paidCheckoutPath(paidTier, annual ? 'year' : 'month') : confirmationLandingFor(path ?? 'creator')))}`,
      },
    })

    if (error) {
      setError(friendlyAuthError(error.message))
      setLoading(false)
      // hCaptcha tokens are single-use — reset so the user can retry.
      captchaRef.current?.reset()
      setCaptchaToken(null)
    } else if (isExistingAccount(signedUp?.user)) {
      setAlreadyMember(true)
      setLoading(false)
      captchaRef.current?.reset()
      setCaptchaToken(null)
    } else {
      // The middle of the funnel, which was not measured at all.
      //
      // Meta saw a page view and then CompleteRegistration, which only fires
      // once they come back through the email link. Everyone who typed their
      // address and never confirmed was invisible, so a broken confirmation
      // email and a bad audience looked identical. This is the step that tells
      // those two apart, tagged with the door they came through.
      // An invited team member is not a lead from the ads.
      if (!invited) trackMeta('Lead', { content_name: trybeFree ? 'TRYBE MVP Free signup' : paidTier ? `${tierLabel || 'Pro'} signup` : path === 'amazon' ? 'Amazon signup' : 'Creator signup', content_category: trybeFree ? 'trybe' : paidTier ? 'paid' : path ?? 'creator' })
      setSuccess(true)
    }
  }

  if (alreadyMember) {
    const signInNext = trybeFree ? '/trybe' : nextPath
    return (
      <div className="card p-8 text-center" role="status">
        <h2 className="text-lg font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-2">You already have an MVP account</h2>
        <p className="text-sm text-[#6e6e73] dark:text-[#ebebf0] mb-5">
          <strong>{email}</strong> already has an account, so no new one was made and no email was sent.{' '}
          {trybeFree ? 'Sign in with it and you land in TRYBE, free.' : 'Sign in with it instead.'}{' '}
          Forgot the password? Press &ldquo;Forgot password?&rdquo; on the sign in page and we email you a link to set a new one.
        </p>
        <Link href={signInNext ? `/login?next=${encodeURIComponent(signInNext)}` : '/login'} className="btn-primary inline-flex justify-center px-6 py-2.5">
          Sign in
        </Link>
      </div>
    )
  }

  if (success) {
    return (
      <div className="card p-8 text-center">
        <div className="w-12 h-12 rounded-full bg-[#34c759]/10 flex items-center justify-center mx-auto mb-4">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
            <path d="M20 6L9 17l-5-5" stroke="#34c759" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </div>
        <h2 className="text-lg font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-2">Check your inbox</h2>
        <p className="text-sm text-[#6e6e73] dark:text-[#ebebf0]">
          We sent a confirmation link to <strong>{email}</strong>.{' '}
          {invited
            ? 'Click it and you go straight back to your team invite to accept it.'
            : trybeFree ? <>Click it on your computer, in Google Chrome, and you land in TRYBE. The first step there is adding SCOUT, our free Chrome extension: it connects your TRYBE account.</>
            : paidTier ? <>Click it to confirm this is your email, and MVP opens secure checkout for {tierLabel || 'Pro'}. Nothing is charged before you finish checkout.</>
            : <>Click it to finish signing in.</>}
          (Check spam if it doesn&apos;t show in a minute.)
        </p>
      </div>
    )
  }

  return (
    <div className="card p-8">
      {/* The pitch has to match the door they came through. Promising a branded
          review site and a YouTube autopilot to someone who clicked an Amazon
          ad describes a product they did not come for and cannot use. */}
      {/* THE FREE WEEK, said where the card is about to be asked for: the
          monthly signup is headed with it and shows what the card pays on
          each day. The yearly plan has none, so its signup never says it. */}
      <h2 className="text-lg font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-1">{invited
        ? 'Create your account to join the team'
        : trybeFree ? 'Start TRYBE free'
        : annual ? `Start ${tierLabel || 'Pro'} yearly` : FREE_WEEK_CTA}</h2>
      <p className={`text-sm text-[#6e6e73] dark:text-[#ebebf0] ${!invited && !annual && !trybeFree ? 'mb-3' : 'mb-6'}`}>{invited
        ? 'Confirm your email and you come straight back to the invite to accept it.'
        : trybeFree
          ? 'No card. Find TRYBE brands, request them with your own message, upload your videos and track your earnings. Confirm your email and you land in TRYBE, where MVP shows you how to add SCOUT, our free Chrome extension that connects your TRYBE account.'
        : annual
          ? (PAID_SIGNUP_CONFIRMS_EMAIL
            ? 'Create your account and confirm your email, then continue to secure checkout. Everything in MVP opens today, and the yearly plan is charged when you join.'
            : 'Create your account, then continue to secure checkout. Everything in MVP opens today, and the yearly plan is charged when you join.')
          : PAID_SIGNUP_CONFIRMS_EMAIL
            ? `${FREE_WEEK_ON_US}. Create your account and confirm your email, then add your card at secure checkout. Everything in MVP opens today.`
            : `${FREE_WEEK_ON_US}. Create your account, then add your card at secure checkout. Everything in MVP opens today.`}</p>
      {!invited && !annual && !trybeFree && (
        <div className="mb-6">
          <FreeWeekSteps compact />
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div>
          <label htmlFor="signup-fullname" className="block text-sm font-medium text-[#1d1d1f] dark:text-[#f5f5f7] mb-1.5">Full name</label>
          <input
            id="signup-fullname"
            name="name"
            autoComplete="name"
            type="text"
            required
            value={fullName}
            onChange={e => setFullName(e.target.value)}
            placeholder="Jane Smith"
            className="input-field"
          />
        </div>

        <div>
          <label htmlFor="signup-email" className="block text-sm font-medium text-[#1d1d1f] dark:text-[#f5f5f7] mb-1.5">Email</label>
          <input
            id="signup-email"
            name="email"
            autoComplete="email"
            type="email"
            required
            value={email}
            onChange={e => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="input-field"
          />
        </div>

        <div>
          <label htmlFor="signup-password" className="block text-sm font-medium text-[#1d1d1f] dark:text-[#f5f5f7] mb-1.5">Password</label>
          <input
            id="signup-password"
            name="password"
            autoComplete="new-password"
            type="password"
            required
            minLength={8}
            value={password}
            onChange={e => setPassword(e.target.value)}
            placeholder="Min. 8 characters"
            className="input-field"
          />
        </div>

        {error && (
          <p className="text-sm text-[#ff3b30] bg-[#ff3b30]/5 border border-[#ff3b30]/20 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        <TurnstileField ref={captchaRef} onVerify={setCaptchaToken} onExpire={() => setCaptchaToken(null)} />

        <button type="submit" disabled={loading || pendingSubmit} className="btn-primary w-full mt-1">
          {pendingSubmit
            ? 'Verifying…'
            : loading
            ? (paidTier ? 'Starting checkout…' : 'Creating account…')
            : (paidTier ? (annual ? 'Continue to payment →' : 'Start my free week →') : trybeFree ? 'Start TRYBE free' : 'Create my account')}
        </button>
        <p className="text-[11px] text-[#86868b] dark:text-[#8e8e93] text-center mt-1">
          {invited
            ? 'No credit card needed to join a team'
            : trybeFree ? 'No credit card needed for TRYBE MVP Free. Sending requests and replies needs Google Chrome on a computer.'
            : annual ? 'Secure checkout by Stripe · Cancel anytime' : 'Secure checkout by Stripe · $0 today · Cancel anytime'}
        </p>
      </form>

      <p className="text-sm text-center text-[#6e6e73] dark:text-[#ebebf0] mt-5">
        Already have an account?{' '}
        <Link href={nextPath ? `/login?next=${encodeURIComponent(nextPath)}` : '/login'} className="text-[#7C3AED] hover:underline font-medium">
          Sign in
        </Link>
      </p>
    </div>
  )
}
