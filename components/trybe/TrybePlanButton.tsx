'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// GET TRYBE MVP Plus (lib/trybe-plan): monthly or yearly, then Stripe Checkout.
// The monthly plan starts with 3 days free (TRYBE_TRIAL, Seb 2026-12-03): the
// button says so and the line under it says what the card pays and when; the
// yearly plan says it is charged when they join.
// Signed out, it sends the creator to the free sign-up first. A refusal from
// the server (already on a plan, not on sale yet) is shown as it was said.
// ONE TRIAL PER CREATOR, SAID BEFORE THEY PAY: a signed-in account the server
// says already had its trial (GET /api/stripe/trybe-checkout) is shown the
// charged-today words, never "$0 today" for a checkout that charges $45.

import { useEffect, useState } from 'react'
import { Loader2, ArrowRight } from 'lucide-react'
import { TRYBE_PLAN_NAME, TRYBE_PLAN_PRICE, TRYBE_PLAN_YEARLY, TRYBE_TRIAL_CTA, TRYBE_TRIAL_UNDER_BUTTON, TRYBE_TRIAL_ONCE, TRYBE_NO_TRIAL_CTA, TRYBE_NO_TRIAL_UNDER_BUTTON } from '@/lib/trybe-plan'
import { TRYBE_FREE_SIGNUP } from '@/lib/trybe-free'

export default function TrybePlanButton({ accent = 'rgb(var(--brand-rgb))', compact = false }: { accent?: string; compact?: boolean }) {
  const [period, setPeriod] = useState<'month' | 'year'>('month')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Whether the monthly plan starts with the free days for this account. A
  // signed-out visitor signs up new, so the free days apply until told otherwise.
  const [trial, setTrial] = useState(true)
  // THE AFFILIATE'S REFERRAL (Seb, 2026-12-08: "does the rewardful affiliate
  // scheme work with users sharing their code for mvptrybe plus users?"). It
  // did not: Pro's checkout passed Rewardful's referral to Stripe and this one
  // did not, so a referred TRYBE MVP Plus sale credited nobody. Rewardful's
  // script (app/layout) keeps the referral from the affiliate's link for its
  // cookie window, so a creator who signs up first and buys later still counts.
  const [referral, setReferral] = useState<string | null>(null)
  // And the affiliate's discount for the people they send (Seb, 2026-12-08:
  // "Yes, give the referred plus buyers the 20%"): Rewardful's coupon, applied
  // by the checkout when it is the approved kind, as on Pro.
  const [couponId, setCouponId] = useState<string | null>(null)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.rewardful) return
    window.rewardful('ready', () => {
      setReferral(window.Rewardful?.referral ?? null)
      setCouponId(window.Rewardful?.coupon?.id ?? null)
    })
  }, [])
  useEffect(() => {
    let live = true
    fetch('/api/stripe/trybe-checkout', { redirect: 'manual', signal: AbortSignal.timeout(15_000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (live && d && typeof d.trial === 'boolean') setTrial(d.trial) })
      .catch(() => { /* signed out or no answer: the server still decides at checkout */ })
    return () => { live = false }
  }, [])
  const start = async () => {
    setBusy(true); setError(null)
    try {
      const r = await fetch('/api/stripe/trybe-checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ interval: period, referral: referral ?? window.Rewardful?.referral ?? null, couponId: couponId ?? window.Rewardful?.coupon?.id ?? null }), signal: AbortSignal.timeout(30_000) })
      if (r.status === 401 || r.redirected) { window.location.href = TRYBE_FREE_SIGNUP; return }
      const d = await r.json().catch(() => ({}))
      if (r.ok && typeof d.url === 'string') { window.location.href = d.url; return }
      setError(d.error || `Checkout did not start (${r.status}).`)
    } catch (e) {
      setError(e instanceof Error ? `Checkout did not start: ${e.message}` : 'Checkout did not start.')
    } finally { setBusy(false) }
  }
  return (
    <div className={compact ? 'inline-flex flex-col gap-1.5' : 'flex flex-col gap-2'}>
      {/* MONTHLY ONLY since 2026-12-16 (lib/trybe-plan TRYBE_PLAN_YEARLY): no choice to show. */}
      {TRYBE_PLAN_YEARLY && <div className="inline-flex rounded-full p-1 self-start" style={{ border: '1px solid rgba(0,0,0,0.12)' }} role="group" aria-label="Pay monthly or yearly">
        {(['month', 'year'] as const).map((iv) => (
          <button key={iv} type="button" onClick={() => setPeriod(iv)} aria-pressed={period === iv} className="rounded-full px-3.5 py-2 min-h-[40px] text-[13.5px] font-semibold"
            style={period === iv ? { background: accent, color: '#fff' } : { color: 'inherit' }}>
            {iv === 'month' ? `$${TRYBE_PLAN_PRICE.month} a month` : `$${TRYBE_PLAN_PRICE.year} a year`}
          </button>
        ))}
      </div>}
      <button type="button" onClick={() => void start()} disabled={busy} className={`inline-flex items-center justify-center gap-2 rounded-full font-bold text-white disabled:opacity-60 ${compact ? 'px-4 py-2 text-[13px]' : 'px-6 py-3 text-[15.5px]'}`} style={{ backgroundColor: accent }}>
        {busy ? <Loader2 size={15} className="animate-spin" /> : null} {period === 'month' ? (trial ? TRYBE_TRIAL_CTA : TRYBE_NO_TRIAL_CTA) : `Get ${TRYBE_PLAN_NAME}`} <ArrowRight size={15} />
      </button>
      <p className="text-[12.5px]" style={{ opacity: 0.75 }}>{period === 'month' ? (trial ? `${TRYBE_TRIAL_UNDER_BUTTON} ${TRYBE_TRIAL_ONCE}` : TRYBE_NO_TRIAL_UNDER_BUTTON) : `Charged $${TRYBE_PLAN_PRICE.year} when you join. The yearly plan has no free trial.`}</p>
      {error && <p className="text-[12.5px]" role="alert" style={{ color: '#B45309' }}>{error}</p>}
    </div>
  )
}
