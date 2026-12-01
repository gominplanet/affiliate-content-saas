'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// GET TRYBE MVP Plus (lib/trybe-plan): monthly or yearly, then Stripe Checkout.
// Signed out, it sends the creator to the free sign-up first. A refusal from
// the server (already on a plan, not on sale yet) is shown as it was said.

import { useState } from 'react'
import { Loader2, ArrowRight } from 'lucide-react'
import { TRYBE_PLAN_NAME, TRYBE_PLAN_PRICE } from '@/lib/trybe-plan'
import { TRYBE_FREE_SIGNUP } from '@/lib/trybe-free'

export default function TrybePlanButton({ accent = '#7C3AED', compact = false }: { accent?: string; compact?: boolean }) {
  const [period, setPeriod] = useState<'month' | 'year'>('month')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const start = async () => {
    setBusy(true); setError(null)
    try {
      const r = await fetch('/api/stripe/trybe-checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ interval: period }), signal: AbortSignal.timeout(30_000) })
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
      <div className="inline-flex rounded-full p-1 self-start" style={{ border: '1px solid rgba(0,0,0,0.12)' }} role="group" aria-label="Pay monthly or yearly">
        {(['month', 'year'] as const).map((iv) => (
          <button key={iv} type="button" onClick={() => setPeriod(iv)} aria-pressed={period === iv} className="rounded-full px-3.5 py-2 min-h-[40px] text-[13.5px] font-semibold"
            style={period === iv ? { background: accent, color: '#fff' } : { color: 'inherit' }}>
            {iv === 'month' ? `$${TRYBE_PLAN_PRICE.month} a month` : `$${TRYBE_PLAN_PRICE.year} a year`}
          </button>
        ))}
      </div>
      <button type="button" onClick={() => void start()} disabled={busy} className={`inline-flex items-center justify-center gap-2 rounded-full font-bold text-white disabled:opacity-60 ${compact ? 'px-4 py-2 text-[13px]' : 'px-6 py-3 text-[15.5px]'}`} style={{ backgroundColor: accent }}>
        {busy ? <Loader2 size={15} className="animate-spin" /> : null} Get {TRYBE_PLAN_NAME} <ArrowRight size={15} />
      </button>
      {error && <p className="text-[12.5px]" role="alert" style={{ color: '#B45309' }}>{error}</p>}
    </div>
  )
}
