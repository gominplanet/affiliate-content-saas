'use client'

import { VIDEO_EDITING_OFF, VIDEO_EDITING_OFF_WORDS } from '@/lib/video-editing'
import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import PageHero from '@/components/layout/PageHero'
import { LegacyCapsNotice } from '@/components/newsletter/LegacyCapsNotice'
import { Zap, CheckCircle, Loader2, PartyPopper } from 'lucide-react'
import { createBrowserClient } from '@/lib/supabase/client'
import { trackMeta } from '@/lib/meta-pixel'
import { TIERS, normalizeTier, SELLABLE_TIERS, PRICES_BEFORE, NOT_ARTICLE, type Tier } from '@/lib/tier'
import { PRO_99_LIVE } from '@/lib/price-schedule'
import { effectiveTier, getViewAsTier, getViewAsFrame, chooseViewAs, viewAsValue, viewAsOption, VIEW_AS_OPTIONS } from '@/lib/view-as'
import { FREE_WEEK_SENTENCE, FREE_WEEK_CTA_SHORT, FREE_WEEK_DAYS } from '@/lib/guarantee'
import { checkoutFromQuery, type PaidInterval } from '@/lib/paid-signup'
import { TRYBE_FREE_LIVE } from '@/lib/trybe-free'
import { trybePlanLine, TRYBE_PLAN_INCLUDES_NOW, TRYBE_PLAN_NAME, PLUS_TO_PRO_WORDS, TRYBE_TRIAL_HOLDS, TRYBE_TRIAL_ONCE } from '@/lib/trybe-plan'
import { cancelFlowFor } from '@/lib/cancel-flow'
import PlanCancelCard from '@/components/billing/PlanCancelCard'

export default function BillingPage() {
  const supabase = createBrowserClient()
  const [tier, setTier] = useState<Tier>('trial')
  // Real DB tier (never overridden by view-as). Used to decide whether to
  // show the admin-only tier switcher card at the top of this page.
  const [realTier, setRealTier] = useState<Tier>('trial')
  // Current view-as override (admin only). null = "My view (Admin)".
  const [viewAs, setViewAsState] = useState<string>('admin')
  const [postsUsed, setPostsUsed] = useState(0)
  // The blog post allowance as the gate counts it (/api/usage/summary): the
  // billing month, the stepped cap and the first week's quarter. The page's
  // own count below is only the fallback when that read fails, because it
  // counts the calendar month against the plan's full number and named
  // the 1st as the reset day to members whose month starts on their billing day
  // (overnight audit, 2026-12-20).
  const [genBucket, setGenBucket] = useState<{ used: number; limit: number; resetLabel: string | null; lifetime: boolean; tier: string; introNote: string | null } | null>(null)
  const [socialCounts, setSocialCounts] = useState({ facebook: 0, threads: 0, pinterest: 0 })
  const [loading, setLoading] = useState(true)
  const [upgraded, setUpgraded] = useState(false)
  // THE FREE WEEK (lib/guarantee): when the card is charged, from Stripe.
  const [freeWeek, setFreeWeek] = useState<{ chargeAt: number; amountUsd: number | null; cancelled: boolean; plusTrial?: boolean } | null>(null)
  const [plusTrialRefused, setPlusTrialRefused] = useState<string | null>(null)
  // A signup cancelled because its first charge was declined (plan-status
  // signupDeclined): said instead of "Activating your plan" forever.
  const [signupDeclined, setSignupDeclined] = useState<string | null>(null)
  // null while unknown (plan-status not read): then the rule is described, not
  // promised to this account.
  const [freeWeekOffered, setFreeWeekOffered] = useState<boolean | null>(null)
  const [freeWeekRefused, setFreeWeekRefused] = useState<string | null>(null)
  // The plan Stripe's success URL says they just bought, and how many times we
  // have re-read the row waiting for the webhook to grant it (see below).
  const [boughtPlan, setBoughtPlan] = useState<Tier | null>(null)
  const [confirmTries, setConfirmTries] = useState(0)
  const [portalLoading, setPortalLoading] = useState(false)
  // MVP's own cancel flow (lib/cancel-flow): when its card shows the member's
  // plan, the card says the free week and holds Cancel plan and Card and
  // invoices, so the older note and portal buttons below step aside.
  const [flowHasPlan, setFlowHasPlan] = useState(false)
  const [checkoutLoading, setCheckoutLoading] = useState<string | null>(null)
  const [promoCode, setPromoCode] = useState('')
  // Upgrade-cost preview (shown BEFORE we bill, so the charge is never a surprise).
  const [previewLoading, setPreviewLoading] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ tier: string; kind: string; chargeNow: number | null; nextPrice: number | null; effectiveAt?: number | null; interval: 'month' | 'year'; fellBackToMonthly: boolean; freeWeek?: boolean; chargeAt?: number | null } | null>(null)
  // A queued end-of-period downgrade (Stripe schedule), if any — shown as a note.
  const [pendingDowngrade, setPendingDowngrade] = useState<{ tier: string; effectiveAt: number } | null>(null)
  // What this member is really charged, from their live Stripe subscription.
  // Members who joined before a price change keep their old price, so the
  // new-member price in lib/tier is never shown as theirs.
  const [paying, setPaying] = useState<{ amountUsd: number; interval: 'month' | 'year'; lockedIn?: boolean } | null>(null)
  // TRYBE MVP Plus (lib/trybe-plan): the paid TRYBE plan, from plan-status.
  const [trybePlan, setTrybePlan] = useState<'month' | 'year' | null>(null)

  const load = useCallback(async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = await supabase
        .from('integrations')
        .select('tier')
        .eq('user_id', user.id)
        .maybeSingle()

      const real = normalizeTier(data?.tier)
      setRealTier(real)
      const userTier = effectiveTier(data?.tier as string)
      setTier(userTier)
      // Hydrate the view-as dropdown from localStorage so the picker
      // accurately reflects the active override on first paint.
      setViewAsState(viewAsValue(getViewAsTier(), getViewAsFrame()))

      // Count posts used — lifetime for free, current month for paid.
      // Build monthStart in UTC so users west of UTC don't see wrong
      // numbers for the first/last few hours of every month.
      const limits = TIERS[userTier]
      const now = new Date()
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()

      if (limits.lifetimeMax !== null) {
        const { count } = await supabase
          .from('blog_posts')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', user.id)
          .or(NOT_ARTICLE)
        setPostsUsed(count ?? 0)
      } else if (limits.postsPerMonth !== null) {
        const { count } = await supabase
          .from('blog_posts')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', user.id)
          .or(NOT_ARTICLE)
          .gte('published_at', monthStart)
        setPostsUsed(count ?? 0)
      }

      // Social post counts this month
      const [fbRes, thRes, pinRes] = await Promise.all([
        supabase.from('blog_posts').select('id', { count: 'exact', head: true }).eq('user_id', user.id).not('facebook_post_id', 'is', null).gte('published_at', monthStart),
        supabase.from('blog_posts').select('id', { count: 'exact', head: true }).eq('user_id', user.id).not('threads_post_id', 'is', null).gte('published_at', monthStart),
        supabase.from('blog_posts').select('id', { count: 'exact', head: true }).eq('user_id', user.id).not('pinterest_pin_id', 'is', null).gte('published_at', monthStart),
      ])
      setSocialCounts({ facebook: fbRes.count ?? 0, threads: thRes.count ?? 0, pinterest: pinRes.count ?? 0 })

      try {
        const ctl = new AbortController()
        const timer = setTimeout(() => ctl.abort(), 15000)
        const sum = await fetch('/api/usage/summary', { signal: ctl.signal })
          .then((r) => (r.ok ? r.json() : null))
          .finally(() => clearTimeout(timer))
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const g = Array.isArray(sum?.buckets) ? sum.buckets.find((b: any) => b?.key === 'generations') : null
        setGenBucket(g && typeof g.used === 'number' && typeof g.limit === 'number'
          ? { used: g.used, limit: g.limit, resetLabel: typeof sum.resetLabel === 'string' ? sum.resetLabel : null, lifetime: !!sum.lifetime, tier: String(sum.tier ?? ''), introNote: typeof sum.introNote === 'string' ? sum.introNote : null }
          : null)
      } catch { setGenBucket(null) }

      // Any queued end-of-period downgrade? (read live from Stripe, best-effort)
      try {
        const ps = await fetch('/api/stripe/plan-status').then(r => (r.ok ? r.json() : null))
        setPendingDowngrade(ps?.pendingDowngrade ?? null)
        setPaying(ps?.paying ?? null)
        setTrybePlan(ps?.trybePlan === 'month' || ps?.trybePlan === 'year' ? ps.trybePlan : null)
        setFreeWeek(ps?.freeWeek ?? null)
        setFreeWeekOffered(typeof ps?.freeWeekOffered === 'boolean' ? ps.freeWeekOffered : null)
        setFreeWeekRefused(ps?.freeWeekRefused ?? null)
        setPlusTrialRefused(ps?.plusTrialRefused ?? null)
        setSignupDeclined(typeof ps?.signupDeclined === 'string' ? ps.signupDeclined : null)
      } catch { /* non-fatal — just don't show the note */ }
    } finally {
      // Always exit the loading state — without this finally a thrown
      // supabase error or `!user` early return left the page on the
      // spinner forever.
      setLoading(false)
    }
  }, [supabase])

  useEffect(() => { load() }, [load])

  // Show upgrade success banner from Stripe redirect
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search.includes('upgraded=1')) {
      setUpgraded(true)
      // Meta Pixel: this is the purchase-completion page (Stripe redirects here
      // after a successful subscription). Fire once — the param is stripped below
      // so a refresh won't re-fire.
      //
      // The checkout route puts the plan and the Checkout session id in the
      // success URL. `plan` gives this event a real value (a $49 Creator and a
      // $199 Pro used to look identical to Meta, so it could not optimize for
      // revenue). `cs` produces the same event id the Stripe webhook uses for
      // its server-side Purchase, so Meta counts the sale once rather than
      // twice. Both are absent on an older link, and the event still fires.
      const q = new URLSearchParams(window.location.search)
      const plan = q.get('plan') as Tier | null
      const cs = q.get('cs')
      if (plan && TIERS[plan]) setBoughtPlan(plan)
      const value = plan && TIERS[plan] ? TIERS[plan].price : undefined
      // A FREE WEEK IS A TRIAL, NOT A SALE: StartTrial now, with the event id
      // the webhook uses; the Purchase comes from the server on the first
      // real charge.
      trackMeta(
        q.get('freeweek') === '1' ? 'StartTrial' : 'Purchase',
        { currency: 'USD', ...(value ? { value } : {}), ...(plan ? { tier: plan } : {}) },
        cs ? `stripe_${cs}` : undefined,
      )
      window.history.replaceState({}, '', '/billing')
    }
  }, [])

  // Deep-link from a locked-feature "Upgrade to X" CTA (FeatureLockedCard sends
  // ?plan=creator|studio|pro). Highlight that plan's card and scroll to it once
  // the page has loaded, so the button actually lands the user on the plan they
  // asked for instead of a generic picker.
  const planPickerRef = useRef<HTMLDivElement>(null)
  const [highlightPlan, setHighlightPlan] = useState<string | null>(null)
  // ?start=1: the dashboard sent an account made since the trial ended here
  // because it has not started Pro yet (app/(dashboard)/layout.tsx). Without a
  // line saying so, it lands on a page that calls it "Free" and says nothing.
  const [mustStart, setMustStart] = useState(false)
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (new URLSearchParams(window.location.search).get('start') === '1') setMustStart(true)
    const p = new URLSearchParams(window.location.search).get('plan')
    if (p && (SELLABLE_TIERS as readonly string[]).includes(p)) {
      setHighlightPlan(p)
      window.history.replaceState({}, '', '/billing')
    }
  }, [])
  useEffect(() => {
    if (loading || !highlightPlan) return
    planPickerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [loading, highlightPlan])

  // THE CONFIRMATION LINK OPENS CHECKOUT (lib/paid-signup). A paid signup's
  // email lands here with ?checkout=pro&interval=..., and the plan's checkout
  // starts by itself once the page knows the member's plan. It goes through
  // the same preview as a press of the plan's button, so a member who already
  // has a subscription sees the confirm box instead of a charge.
  const [askedCheckout, setAskedCheckout] = useState<{ tier: string; interval: PaidInterval } | null>(null)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const ask = checkoutFromQuery(new URLSearchParams(window.location.search), SELLABLE_TIERS as readonly string[])
    if (ask) {
      setAskedCheckout(ask)
      window.history.replaceState({}, '', '/billing')
    }
  }, [])
  useEffect(() => {
    if (loading || !askedCheckout) return
    const ask = askedCheckout
    setAskedCheckout(null)
    void selectPlan(ask.tier, ask.interval)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, askedCheckout])

  // BACK FROM STRIPE BEFORE THE WEBHOOK. Stripe redirects here the moment the
  // card clears, and the tier is only written when its webhook lands, usually a
  // few seconds later. Until then this page said "You're on the Free plan.
  // Welcome aboard!" and offered the Upgrade buttons again; with no Stripe
  // customer on file yet, clicking one opened a SECOND checkout and a second
  // subscription. So: re-read every few seconds, keep the picker hidden, and
  // say plainly if it never arrives.
  const awaitingWebhook = upgraded && !loading && realTier !== 'admin' && !signupDeclined
    && (boughtPlan ? realTier !== boughtPlan : realTier === 'trial')
  const confirmGaveUp = awaitingWebhook && confirmTries >= 12
  useEffect(() => {
    if (!awaitingWebhook || confirmGaveUp) return
    const t = setTimeout(() => { setConfirmTries((n) => n + 1); void load() }, 2500)
    return () => clearTimeout(t)
  }, [awaitingWebhook, confirmGaveUp, confirmTries, load])

  const currentTier = TIERS[tier]
  const isPaid = tier !== 'trial' && tier !== 'admin'
  // The gate's own numbers when they were read for this same plan (a team
  // member previewing another plan keeps the plan's numbers).
  const gate = genBucket && genBucket.tier === tier ? genBucket : null
  const limit = gate ? gate.limit : (currentTier.postsPerMonth ?? currentTier.lifetimeMax ?? null)
  const postsShown = gate ? gate.used : postsUsed
  const planLimit = currentTier.postsPerMonth ?? currentTier.lifetimeMax ?? null
  const usagePct = limit ? Math.min((postsShown / limit) * 100, 100) : 0
  const usageLabel = currentTier.lifetimeMax
    ? 'posts used (lifetime)'
    : gate
      ? `posts used this billing month · resets ${gate.resetLabel ?? 'with your next billing date'}`
      : 'posts used this month'

  // Read from lib/tier.ts rather than restated here. This was the third hand-kept
  // copy of the price list (homepage, /pricing, and this), and the homepage copy
  // had already drifted from what the server enforces. A number a customer reads
  // has to be the number they get.
  //
  // SELLABLE_TIERS, not a hand-written list. Creator and Studio are frozen: a
  // legacy subscriber keeps their plan and their price, but the picker must not
  // offer either to anyone, including to the legacy subscriber themselves —
  // re-buying a frozen plan is how you end up with a sixth account on it.
  //
  // Amazon was missing from the old hardcoded list entirely, so an Amazon
  // customer saw three plans and none of them was theirs, and a trial user had
  // no way to reach the $99 plan from inside the app at all.
  //
  // The label is per-plan because "posts / month" is meaningless on Amazon,
  // which has no blog by design.
  const planDetails = SELLABLE_TIERS.map((t) => ({
    tier: t,
    limit: (TIERS[t].postsPerMonth ?? 0) > 0
      ? `${TIERS[t].postsPerMonth} posts / month`
      : `${TIERS[t].thumbnailsPerMonth} designs / month`,
    // A member who joined before the March 15 change switches plans at the
    // price they locked in, which is what checkout charges them (lib/stripe).
    // Pro is $99 for everyone since 2026-12-16, members who joined at $199
    // included, and checkout charges $99 (lib/stripe): showing them $199 here
    // was a price nobody is charged (overnight audit, 2026-12-20).
    price: paying?.lockedIn && (t === 'amazon' || (t === 'pro' && !PRO_99_LIVE)) ? PRICES_BEFORE[t].month : TIERS[t].price,
    regularPrice: TIERS[t].regularPrice,
  }))

  async function openPortal() {
    setPortalLoading(true)
    try {
      const res = await fetch('/api/stripe/portal', { method: 'POST' })
      const { url, error } = await res.json().catch(() => ({} as { url?: string; error?: string }))
      // No url and no error used to send the browser to /undefined.
      if (error || !url) { toast.error(error || 'The billing portal did not open. Try again.'); return }
      window.location.href = url
    } catch { toast.error('Something went wrong. Please try again.') }
    finally { setPortalLoading(false) }
  }

  // Step 1 of a plan change: preview what it costs today, then show a confirm
  // box. New subscribers skip straight to Checkout (Stripe shows the price there).
  async function selectPlan(t: string, interval?: PaidInterval) {
    setPreview(null)
    setPreviewLoading(t)
    try {
      const res = await fetch('/api/stripe/preview-upgrade', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tier: t }),
      })
      const data = await res.json()
      if (data.error) { toast.error(data.error); return }
      if (data.kind === 'new') { void upgrade(t, interval); return }
      if (data.kind === 'same') { toast.success("You're already on this plan."); return }
      setPreview({ tier: t, kind: data.kind, chargeNow: data.chargeNow ?? null, nextPrice: data.nextPrice ?? null, effectiveAt: data.effectiveAt ?? null, interval: data.interval === 'year' ? 'year' : 'month', fellBackToMonthly: data.fellBackToMonthly === true, freeWeek: data.freeWeek === true, chargeAt: typeof data.chargeAt === 'number' ? data.chargeAt : null })
    } catch { toast.error('Something went wrong. Please try again.') }
    finally { setPreviewLoading(null) }
  }

  async function upgrade(t: string, interval?: PaidInterval) {
    setCheckoutLoading(t)
    try {
      const res = await fetch('/api/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // promoCode only matters for existing subscribers: their plan is
        // swapped in place (no Checkout), so Stripe's own "Add promotion code"
        // field never appears. New subscribers get that field on Checkout and
        // leave this blank.
        body: JSON.stringify({ tier: t, promoCode: promoCode.trim() || null, ...(interval ? { interval } : {}) }),
      })
      const { url, updated, alreadyOnPlan, chargedNow, discountApplied, warning, error, scheduledDowngrade, effectiveAt, downgradeCancelled, freeWeek: startedFreeWeek, chargeAt } = await res.json()
      if (error) { toast.error(error, { duration: 8_000 }); return }
      // Existing subscriber → plan was switched in place (prorated), no
      // redirect. New subscriber → a Checkout URL to visit.
      if (updated) {
        const label = t.charAt(0).toUpperCase() + t.slice(1)
        // Downgrade queued for period end — keep the current plan until then.
        if (scheduledDowngrade) {
          const when = effectiveAt
            ? new Date(effectiveAt * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
            : 'the end of your billing period'
          toast.success(`You'll keep your current plan until ${when}, then move to ${label}. Undo any time before then by re-selecting your current plan.`, { duration: 9_000 })
          setTimeout(() => window.location.reload(), 2_200)
          return
        }
        // Say plainly when money just moved. Upgrades now bill the difference
        // immediately, and a charge nobody was told about is exactly what made
        // the next invoice look wrong to the customer who prompted this.
        const msg = alreadyOnPlan
          ? downgradeCancelled
            // Re-selecting the current plan released a queued downgrade.
            ? `Your scheduled downgrade was cancelled. You're staying on ${label}.`
            : discountApplied
            // They were already on the plan and redeemed a code — say the code
            // landed, not "nothing to do", which is what it used to report.
            ? `Promo code applied to your ${label} plan: you'll see it on your next invoice.`
            : `You're already on ${label}.`
          : startedFreeWeek
            // A Plus member's first move to Pro monthly (lib/plus-pro-week).
            ? `Switched to ${label} with ${FREE_WEEK_DAYS} days free. Your first ${label} charge is on ${chargeAt ? new Date(chargeAt * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : `day ${FREE_WEEK_DAYS + 1}`}, less your unused ${TRYBE_PLAN_NAME} time.`
          : chargedNow
            ? `Switched to ${label}: we charged $${Number(chargedNow).toFixed(2)} now for the rest of this billing period, with your unused time credited.`
            : `Switched to ${label}: your unused time is credited against your next invoice.`
        toast.success(msg, { duration: 7_000 })
        if (warning) toast.warning(warning, { duration: 10_000 })
        setTimeout(() => window.location.reload(), warning ? 3_000 : 1400)
        return
      }
      if (url) { window.location.href = url; return }
      toast.error('Something went wrong. Please try again.')
    } catch {
      // A timed-out reply may still have switched the plan, so a blind retry
      // could change it twice. Say what to check first.
      toast.error('Billing did not answer in time. Refresh this page to see your current plan before trying again.', { duration: 10_000 })
    }
    finally { setCheckoutLoading(null) }
  }

  return (
    <>
      <PageHero title="Plan & Billing" subtitle="See where you are this month, swap plans, or cancel, all in one place." />

      {/* Legacy-Creator grandfather banner. Self-hides for non-Creator
          users and Creators not on the legacy flag. Renders before the
          plan picker so it's the first thing they see when shopping. */}
      <LegacyCapsNotice />

      {pendingDowngrade && (
        <div className="mb-4 rounded-xl border border-[#FF9500]/30 bg-[#FF9500]/[0.08] px-4 py-3 text-[13px] text-[#1d1d1f] dark:text-[#f5f5f7]">
          <strong>Scheduled change:</strong> your plan moves to{' '}
          {TIERS[pendingDowngrade.tier as Tier]?.label ?? pendingDowngrade.tier} on{' '}
          {new Date(pendingDowngrade.effectiveAt * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}.{' '}
          You keep your current plan until then. Re-select your current plan below to keep it.
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-[#86868b] dark:text-[#8e8e93] py-8">
          <Loader2 size={16} className="animate-spin" /> Loading…
        </div>
      ) : (
        <div className="max-w-xl flex flex-col gap-5">

          {cancelFlowFor(realTier) && <PlanCancelCard onPlan={setFlowHasPlan} />}

          {/* TRYBE MVP Plus (lib/trybe-plan): what this member pays for, how to
              manage it, and that Pro replaces it with the difference charged. */}
          {trybePlan && (
            <div data-tour="bill-trybe" className="rounded-2xl p-5 border" style={{ borderColor: 'rgb(var(--brand-rgb) / .30)', background: 'rgb(var(--brand-rgb) / .05)' }}>
              <p className="text-xs font-semibold uppercase tracking-wide text-[#7C3AED] mb-1">Your plan</p>
              <p className="text-[15px] font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">{trybePlanLine(trybePlan)}</p>
              <ul className="mt-2 text-[13px] text-[#3a3a3c] dark:text-[#ebebf0] list-disc pl-5 space-y-0.5">
                {TRYBE_PLAN_INCLUDES_NOW.map((x) => <li key={x}>{x}</li>)}
              </ul>
              {/* Said, not hidden: the plan's main part is off (lib/video-editing). */}
              {VIDEO_EDITING_OFF && <p className="mt-2 text-[12.5px] text-[#6e6e73] dark:text-[#ebebf0]">{VIDEO_EDITING_OFF_WORDS} Videos the Video Builder already made are still in TRYBE, under Edited videos.</p>}
              <p className="mt-2 text-[12.5px] text-[#6e6e73] dark:text-[#ebebf0]">Everything outside TRYBE stays on Pro. {PLUS_TO_PRO_WORDS}</p>
              <div className="flex flex-wrap gap-2 mt-3">
                {!flowHasPlan && <button type="button" onClick={openPortal} className="rounded-lg px-4 py-2 text-[13px] font-semibold border border-[#d2d2d7] dark:border-[#3a3a3c]">Manage or cancel {TRYBE_PLAN_NAME}</button>}
                <a href="/trybe" className="rounded-lg px-4 py-2 text-[13px] font-semibold text-white" style={{ background: '#7C3AED' }}>Open TRYBE</a>
              </div>
            </div>
          )}

          {/* Admin tier preview switcher.
              Real DB tier is admin → show a prominent card with a tier picker so
              the admin can see every page as Trial / Creator / Studio / Pro. This
              mirrors the sidebar dropdown (which lives under the System nav and
              can be hard to find). Switching reloads so every page re-reads tier
              through effectiveTier(). Visual only, real admin access is unchanged. */}
          {realTier === 'admin' && (
            <div
              className="rounded-2xl p-5 border"
              style={{
                background: 'linear-gradient(135deg, rgb(var(--brand-rgb) / .10), rgb(var(--brand-rgb) / .04))',
                borderColor: 'rgb(var(--brand-rgb) / .30)',
              }}
            >
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#7C3AED] mb-1">Admin preview</p>
                  <p className="text-sm font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                    View this app as another plan
                  </p>
                  <p className="text-xs text-[#6e6e73] dark:text-[#ebebf0] mt-0.5">
                    Visual only. Your real admin access is unchanged. Reloads every page through the override.
                  </p>
                </div>
                <select
                  value={viewAs}
                  onChange={(e) => {
                    setViewAsState(e.target.value)
                    chooseViewAs(e.target.value)
                    window.location.reload()
                  }}
                  className="text-sm rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-[#1c1c1e] px-3 py-2 font-medium shrink-0"
                  title="Preview the UI as each tier sees it. Visual only, your real admin access is unchanged."
                >
                  {/* Built from VIEW_AS_OPTIONS (lib/view-as), derived from the
                      list getViewAsTier reads back, like the sidebar's. A
                      stored value it does not list is cleared rather than left
                      to render as the first option here. */}
                  {VIEW_AS_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </div>
              {viewAs !== 'admin' && (
                <p className="text-xs text-[#ff9500] mt-3 font-medium">
                  {viewAsOption(viewAs).hint} Pick &quot;My view (Admin)&quot; to flip back.
                </p>
              )}
            </div>
          )}

          {/* Upgrade success banner, only once the plan is really on the account */}
          {awaitingWebhook && !confirmGaveUp && (
            <div className="flex items-center gap-3 p-4 rounded-xl bg-[#7C3AED]/10 border border-[#7C3AED]/20">
              <Loader2 size={18} className="text-[#7C3AED] flex-shrink-0 animate-spin" />
              <p className="text-sm font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">
                Checkout complete. Activating your <strong>{boughtPlan ? TIERS[boughtPlan].label : 'new'}</strong> plan now, which usually takes a few seconds.
              </p>
            </div>
          )}
          {confirmGaveUp && (
            <div className="flex items-center gap-3 p-4 rounded-xl bg-[#FF9500]/10 border border-[#FF9500]/30">
              <Zap size={18} className="text-[#FF9500] flex-shrink-0" />
              <p className="text-sm font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">
                Checkout finished, but your plan has not switched over yet. Refresh this page in a minute. Please do not buy again: if it still shows {currentTier.label} after that, contact support and we will fix it.
              </p>
            </div>
          )}
          {upgraded && !awaitingWebhook && !signupDeclined && (
            <div className="flex items-center gap-3 p-4 rounded-xl bg-[#34c759]/10 border border-[#34c759]/20">
              <PartyPopper size={18} className="text-[#34c759] flex-shrink-0" />
              <p className="text-sm font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">
                You&apos;re on the <strong>{currentTier.label}</strong> plan. Welcome aboard!
              </p>
            </div>
          )}

          {/* THE FREE WEEK, said with its date: when the card is charged, or
              that it will not be because they cancelled. */}
          {freeWeek && !flowHasPlan && (
            <div className="flex items-center gap-3 p-4 rounded-xl bg-[#7C3AED]/10 border border-[#7C3AED]/25">
              <Zap size={18} className="text-[#7C3AED] flex-shrink-0" />
              <p className="text-sm font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">
                {freeWeek.plusTrial
                  ? (freeWeek.cancelled
                    ? `Your ${TRYBE_PLAN_NAME} free trial ends ${new Date(freeWeek.chargeAt * 1000).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}. You cancelled, so your card will not be charged.`
                    : `You are in your ${TRYBE_PLAN_NAME} free trial. Your card is charged${freeWeek.amountUsd != null ? ` $${freeWeek.amountUsd.toLocaleString()}` : ''} on ${new Date(freeWeek.chargeAt * 1000).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })} unless you cancel before then. ${TRYBE_TRIAL_HOLDS}`)
                  : freeWeek.cancelled
                  ? `Your free week ends ${new Date(freeWeek.chargeAt * 1000).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}. You cancelled, so your card will not be charged.`
                  : `You are in your free week. Your card is charged${freeWeek.amountUsd != null ? ` $${freeWeek.amountUsd.toLocaleString()}` : ''} on ${new Date(freeWeek.chargeAt * 1000).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })} unless you cancel before then in Manage subscription.`}
              </p>
            </div>
          )}

          {/* NO PLAN STARTED: a repeat free week or trial was charged at once,
              the bank declined it, and the subscription was cancelled. */}
          {signupDeclined && (
            <div className="flex items-center gap-3 p-4 rounded-xl bg-[#ff9500]/10 border border-[#ff9500]/30" role="alert">
              <Zap size={18} className="text-[#ff9500] flex-shrink-0" />
              <p className="text-sm font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">
                No plan was started: {signupDeclined} Subscribe again with a card that works.
              </p>
            </div>
          )}

          {/* NO TRYBE MVP Plus TRIAL, said with why, as the free week below. */}
          {plusTrialRefused && (
            <div className="flex items-center gap-3 p-4 rounded-xl bg-[#ff9500]/10 border border-[#ff9500]/30">
              <p className="text-sm font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">
                No free trial on this account: {plusTrialRefused} {TRYBE_TRIAL_ONCE}
              </p>
            </div>
          )}

          {/* NO FREE WEEK, said with why: a card or email that had one before
              is charged on the day it joins, after a checkout that showed $0. */}
          {freeWeekRefused && (
            <div className="flex items-center gap-3 p-4 rounded-xl bg-[#ff9500]/10 border border-[#ff9500]/30">
              <Zap size={18} className="text-[#ff9500] flex-shrink-0" />
              <p className="text-sm font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">
                No free week on this account: {freeWeekRefused} One free week per creator, so your first month was charged when you joined.
              </p>
            </div>
          )}

          {mustStart && realTier === 'trial' && !awaitingWebhook && (
            <div className="flex items-center gap-3 p-4 rounded-xl bg-[#7C3AED]/10 border border-[#7C3AED]/25">
              <Zap size={18} className="text-[#7C3AED] flex-shrink-0" />
              <p className="text-sm font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">
                Your account is ready. MVP opens when you start Pro below.{' '}
                {freeWeekOffered === false
                  ? 'This account had a subscription before, so Pro is charged when you start.'
                  : FREE_WEEK_SENTENCE}
                {TRYBE_FREE_LIVE && <> TRYBE is free without a plan: <a href="/trybe" className="font-semibold underline text-[#7C3AED]">open TRYBE</a>.</>}
              </p>
            </div>
          )}

          {/* Current plan + usage */}
          <div data-tour="bill-current" className="card p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">Current Plan</h2>
              {isPaid && !flowHasPlan && (
                <button
                  onClick={openPortal}
                  disabled={portalLoading}
                  className="text-xs text-[#7C3AED] hover:underline disabled:opacity-60 flex items-center gap-1"
                >
                  {portalLoading && <Loader2 size={11} className="animate-spin" />}
                  Manage subscription
                </button>
              )}
            </div>

            <div className="flex items-center gap-3 mb-5">
              <div className="w-10 h-10 rounded-xl bg-[#7C3AED]/10 flex items-center justify-center">
                <Zap size={18} className="text-[#7C3AED]" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">{currentTier.label}</p>
                <p className="text-xs text-[#6e6e73] dark:text-[#ebebf0]">
                  {planLimit ? `${planLimit} posts / ${currentTier.lifetimeMax ? 'lifetime' : 'month'}` : 'Unlimited'}
                  {paying ? ` · $${paying.amountUsd.toLocaleString('en-US')}/${paying.interval}` : ''}
                </p>
              </div>
            </div>

            {/* Usage bar — only for capped tiers */}
            {limit !== null && tier !== 'admin' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs text-[#6e6e73] dark:text-[#ebebf0]">{postsShown} of {limit} {usageLabel}</span>
                  <span className={`text-xs font-semibold ${usagePct >= 90 ? 'text-[#ff3b30]' : usagePct >= 70 ? 'text-[#ff9500]' : 'text-[#34c759]'}`}>
                    {Math.round(usagePct)}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-gray-100 dark:bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      usagePct >= 90 ? 'bg-[#ff3b30]' : usagePct >= 70 ? 'bg-[#ff9500]' : 'bg-[#34c759]'
                    }`}
                    style={{ width: `${usagePct}%` }}
                  />
                </div>
                {gate?.introNote && (
                  <p className="text-xs text-[#6e6e73] dark:text-[#ebebf0] mt-2">{gate.introNote}</p>
                )}
                {usagePct >= 90 && (
                  <p className="text-xs text-[#ff3b30] mt-2">
                    {tier === 'pro'
                      // Pro is the top plan: there is nothing to upgrade to,
                      // so say when new posts open again instead.
                      ? (usagePct >= 100
                        ? `You've written every new post for this billing month. New posts open again ${gate?.resetLabel ? `on ${gate.resetLabel}` : 'with your next billing month'}; updating your posts in your own words has no limit.`
                        : 'You are close to this month\'s new posts. Updating your posts in your own words has no limit.')
                      : (usagePct >= 100 ? 'You\'ve used every post on this plan. Upgrade to keep generating.' : 'You\'re close to your cap. Upgrade now to avoid being blocked mid-generation.')}
                  </p>
                )}

                {/* Social breakdown */}
                {(socialCounts.facebook > 0 || socialCounts.threads > 0 || socialCounts.pinterest > 0) && (
                  <div className="flex items-center gap-4 mt-3 pt-3 border-t border-gray-100 dark:border-white/10">
                    {socialCounts.facebook > 0 && (
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-[#1877f2]" />
                        <span className="text-xs text-[#6e6e73] dark:text-[#ebebf0]">{socialCounts.facebook} Facebook</span>
                      </div>
                    )}
                    {socialCounts.threads > 0 && (
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-[#1d1d1f] dark:bg-white" />
                        <span className="text-xs text-[#6e6e73] dark:text-[#ebebf0]">{socialCounts.threads} Threads</span>
                      </div>
                    )}
                    {socialCounts.pinterest > 0 && (
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-[#e60023]" />
                        <span className="text-xs text-[#6e6e73] dark:text-[#ebebf0]">{socialCounts.pinterest} Pinterest</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Internal AI-cost guardrail intentionally NOT surfaced here — users
                should only ever see their content-piece allowance (the meter
                above), never underlying AI cost/spend. The circuit breaker still
                runs server-side (lib/ai-spend.ts); it's just invisible in the UI. */}
          </div>

          {/* Plans */}
          {/* Not for Pro, the one plan sold: the card was a "Change plan"
              heading over an empty list and a promo box for a plan it could not
              pick (overnight audit, 2026-12-20). */}
          {tier !== 'admin' && !awaitingWebhook && planDetails.some(p => p.tier !== tier) && (
            <div ref={planPickerRef} data-tour="bill-plans" className="card p-6">
              <h2 className="text-sm font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-4">
                {isPaid ? 'Change plan' : 'Upgrade your plan'}
              </h2>
              <div className="flex flex-col gap-3">
                {planDetails.filter(p => p.tier !== tier).map((plan) => (
                  <div key={plan.tier} className={`rounded-xl border transition-colors overflow-hidden ${highlightPlan === plan.tier ? 'border-[#7C3AED] ring-2 ring-[#7C3AED]/40' : 'border-gray-200 dark:border-white/10 hover:border-[#7C3AED]/40'}`}>
                    <div className="flex items-center justify-between p-4">
                      <div>
                        <p className="text-sm font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">{TIERS[plan.tier].label}</p>
                        <p className="text-xs text-[#6e6e73] dark:text-[#ebebf0]">
                          {plan.limit} ·{' '}
                          {/* Struck only when it is higher: "$99 $99" read as a sale that is not one. */}
                          {plan.regularPrice > plan.price && <><span className="line-through text-[#86868b]">${plan.regularPrice}</span>{' '}</>}
                          <span className="text-[#34c759] font-semibold">${plan.price}/month</span>
                        </p>
                      </div>
                      <button
                        onClick={() => selectPlan(plan.tier)}
                        disabled={previewLoading === plan.tier || checkoutLoading === plan.tier}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#7C3AED] text-white hover:bg-[#6D28D9] disabled:opacity-60 transition-colors"
                      >
                        {previewLoading === plan.tier
                          ? <><Loader2 size={11} className="animate-spin" /> Checking…</>
                          : <><CheckCircle size={11} /> {!isPaid && freeWeekOffered ? FREE_WEEK_CTA_SHORT : 'Select'}</>}
                      </button>
                    </div>

                    {/* Preview + confirm — shows the cost BEFORE billing. */}
                    {preview?.tier === plan.tier && (
                      <div className="px-4 pb-4 pt-3 border-t border-gray-100 dark:border-white/10 bg-[#7C3AED]/[0.035]">
                        <p className="text-xs text-[#1d1d1f] dark:text-[#f5f5f7] leading-relaxed">
                          {preview.kind === 'upgrade' ? (
                            preview.freeWeek ? (
                              <><strong>{TIERS[plan.tier].label} starts today with {FREE_WEEK_DAYS} days free.</strong> Nothing is charged until <strong>{preview.chargeAt ? new Date(preview.chargeAt * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : `day ${FREE_WEEK_DAYS + 1}`}</strong>. Then it&apos;s <strong>${preview.nextPrice}/{preview.interval}</strong>, and the first charge takes off your unused {TRYBE_PLAN_NAME} time. Cancel before then and nothing more is charged. One free week per creator.</>
                            ) : preview.chargeNow != null ? (
                              <>You&apos;ll be charged <strong>about ${preview.chargeNow.toFixed(2)} today</strong>: the prorated difference for the rest of your current billing period plus your first {preview.interval} of <strong>{TIERS[plan.tier].label}</strong>. After that it&apos;s <strong>${preview.nextPrice}/{preview.interval}</strong>.</>
                            ) : (
                              <>You&apos;ll be charged the <strong>prorated difference</strong> for upgrading today, then <strong>${preview.nextPrice}/{preview.interval}</strong>.</>
                            )
                          ) : (
                            <>You keep your current plan until <strong>{preview.effectiveAt ? new Date(preview.effectiveAt * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'the end of this billing period'}</strong>, then move to <strong>{TIERS[plan.tier].label}</strong> (<strong>${preview.nextPrice}/{preview.interval}</strong>). <strong>No charge today</strong>. You keep everything you&apos;ve paid for until then.</>
                          )}
                        </p>
                        {/* SAY IT when a yearly member is moved to monthly, so a
                            different number is never a silent surprise. */}
                        {preview.fellBackToMonthly && (
                          <p className="mt-2 text-xs text-[#B45309] dark:text-[#FBBF24] leading-relaxed">
                            Yearly billing isn&apos;t available for {TIERS[plan.tier].label} right now, so this change moves you to <strong>monthly billing</strong>.
                          </p>
                        )}
                        <div className="flex items-center gap-2 mt-3">
                          <button
                            onClick={() => upgrade(plan.tier)}
                            disabled={checkoutLoading === plan.tier}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#7C3AED] text-white hover:bg-[#6D28D9] disabled:opacity-60 transition-colors"
                          >
                            {checkoutLoading === plan.tier
                              ? <><Loader2 size={11} className="animate-spin" /> Processing…</>
                              : preview.kind === 'upgrade' ? <><CheckCircle size={11} /> Confirm &amp; pay</> : <><CheckCircle size={11} /> Confirm change</>}
                          </button>
                          <button
                            onClick={() => setPreview(null)}
                            disabled={checkoutLoading === plan.tier}
                            className="px-3 py-2 rounded-lg text-xs font-medium text-[#6e6e73] dark:text-[#ebebf0] hover:bg-gray-100 dark:hover:bg-white/5 disabled:opacity-60"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Promo code. Only meaningful for people who already pay: their
                  plan is swapped in place (prorated, no Checkout), so Stripe's
                  own "Add promotion code" field never appears for them — which
                  used to make promo codes impossible on any upgrade. New
                  subscribers get that field on the Checkout page instead. */}
              <div data-tour="bill-promo" className="mt-4 pt-4 border-t border-gray-100 dark:border-white/10">
                <label htmlFor="promo-code" className="block text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7] mb-1.5">
                  Have a promo code?
                </label>
                <input
                  id="promo-code"
                  value={promoCode}
                  onChange={e => setPromoCode(e.target.value.toUpperCase())}
                  placeholder="e.g. EARLY20"
                  autoCapitalize="characters"
                  spellCheck={false}
                  className="w-full sm:max-w-xs px-3 py-2 rounded-lg text-sm font-mono tracking-wide border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 text-[#1d1d1f] dark:text-[#f5f5f7] placeholder:font-sans placeholder:tracking-normal placeholder:text-[#86868b] focus:outline-none focus:border-[#7C3AED]"
                />
                <p className="text-[11px] text-[#6e6e73] dark:text-[#8e8e93] mt-1.5">
                  Enter it before picking a plan and it&apos;s applied to that change. Use the short code, not the <code>promo_…</code> id.
                </p>
              </div>
            </div>
          )}

        </div>
      )}
    </>
  )
}
