'use client'

// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE PLAN CARD AND BEFORE YOU GO (lib/cancel-flow; Seb, 2026-12-25). The top
// of Plan & Billing: where the member stands in one line, Cancel plan, and the
// box that says what they keep and what ends before Cancel anyway. A Pro
// member who only uses TRYBE (or finds Pro too expensive) can move to TRYBE
// MVP Plus instead. The team sees sample members when its own account has no
// plan; a sample never calls Stripe.

import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, Lock, X, Check } from 'lucide-react'
import {
  planName, planChip, planLine, keptPrice, keepList, endsList, reasonsFor, reasonHelp,
  cancelledWords, switchedWords, samplePlans, type CancelPlan, type ReasonId,
} from '@/lib/cancel-flow'
import { TRYBE_PLAN_NAME } from '@/lib/trybe-plan'

type Answer = { ok?: boolean; plan?: CancelPlan | null; error?: string; reasonSaved?: boolean; already?: boolean }
type Done = { kind: 'cancelled' | 'switched'; plan: CancelPlan; reasonSaved: boolean | null }

async function call(body: Record<string, unknown>): Promise<Answer> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), 45_000)
  try {
    const r = await fetch('/api/stripe/cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal })
    const d = (await r.json().catch(() => ({}))) as Answer
    if (!r.ok || !d.ok) return { error: d.error || `MVP\u2019s server answered ${r.status}. Nothing was changed.` }
    return d
  } catch (e) {
    return { error: e instanceof Error && e.name === 'AbortError' ? 'Stripe did not answer within 45 seconds. Reload the page to see whether it went through before trying again.' : 'The connection dropped before MVP answered. Reload the page to see where your plan stands.' }
  } finally { clearTimeout(timer) }
}

function money(n: number, interval: 'month' | 'year') {
  return <><strong className="text-[24px]">${Number.isInteger(n) ? n : n.toFixed(2)}</strong><span className="block text-[12px] text-[#6e6e73] dark:text-[#a1a1a6]">/{interval}</span></>
}

export default function PlanCancelCard({ onPlan }: { onPlan?: (hasPlan: boolean) => void }) {
  const [loaded, setLoaded] = useState(false)
  const [open, setOpen] = useState(false)
  const [isAdmin, setIsAdmin] = useState(false)
  const [real, setReal] = useState<CancelPlan | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [sampleId, setSampleId] = useState<string>('pro_week')
  const [sampleOverride, setSampleOverride] = useState<CancelPlan | null>(null)
  const [modal, setModal] = useState(false)
  const [reason, setReason] = useState<ReasonId | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const [portalBusy, setPortalBusy] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let live = true
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 25_000)
    fetch('/api/stripe/cancel', { signal: ctl.signal })
      .then(async (r) => ({ ok: r.ok, d: await r.json().catch(() => ({})) }))
      .then(({ d }) => {
        if (!live) return
        setOpen(!!d.open); setIsAdmin(!!d.admin); setReal(d.plan ?? null)
        if (d.error) setLoadError(String(d.error))
        onPlan?.(!!d.open && !!d.plan)
      })
      .catch(() => { if (live) setLoadError('MVP could not read your plan just now. Reload the page to try again.') })
      .finally(() => { clearTimeout(timer); if (live) setLoaded(true) })
    return () => { live = false; ctl.abort(); clearTimeout(timer) }
  }, [onPlan])

  const preview = !real && isAdmin
  const samples = preview ? samplePlans() : []
  const plan: CancelPlan | null = real ?? (preview ? (sampleOverride ?? samples.find((s) => s.id === sampleId)?.plan ?? null) : null)

  const closeModal = useCallback(() => { if (!busy) { setModal(false); setErr(null); setDone(null); setReason(null); setNote('') } }, [busy])
  useEffect(() => {
    if (!modal) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeModal() }
    window.addEventListener('keydown', onKey)
    dialogRef.current?.focus()
    return () => window.removeEventListener('keydown', onKey)
  }, [modal, closeModal])

  if (!loaded || !open) return null
  if (!plan) {
    return loadError ? <p className="text-[13px] text-[#b45309]">{loadError}</p> : null
  }

  const chip = planChip(plan)
  const kept = keptPrice(plan)
  const help = reasonHelp(reason, plan)
  const canCancel = (plan.status === 'active' || plan.status === 'trialing') && !plan.cancelAtPeriodEnd

  async function act(action: 'cancel' | 'keep' | 'switch' | 'undo_switch' | 'stay') {
    setErr(null)
    if (preview) {
      // A sample: show what happens, change nothing.
      const p = plan!
      const next: CancelPlan = action === 'cancel' ? { ...p, cancelAtPeriodEnd: true, switchToPlusAt: null }
        : action === 'keep' ? { ...p, cancelAtPeriodEnd: false, cancelAt: null }
        : action === 'switch' ? { ...p, cancelAtPeriodEnd: false, switchToPlusAt: p.status === 'trialing' ? p.trialEnd : p.periodEnd, canSwitchToPlus: false }
        : action === 'undo_switch' ? { ...p, switchToPlusAt: null, canSwitchToPlus: true }
        : p
      setSampleOverride(next)
      if (action === 'cancel') setDone({ kind: 'cancelled', plan: next, reasonSaved: null })
      else if (action === 'switch') setDone({ kind: 'switched', plan: next, reasonSaved: null })
      else { setModal(false); setDone(null) }
      return
    }
    setBusy(action)
    const d = await call({ action, reason, note: reason === 'other' ? note : undefined })
    setBusy(null)
    if (d.error) { setErr(d.error); return }
    if (d.plan) setReal(d.plan)
    if (action === 'cancel' && d.plan) setDone({ kind: 'cancelled', plan: d.plan, reasonSaved: d.reasonSaved ?? null })
    else if (action === 'switch' && d.plan) setDone({ kind: 'switched', plan: d.plan, reasonSaved: d.reasonSaved ?? null })
    else { setModal(false); setDone(null); setReason(null); setNote('') }
  }

  async function openPortal() {
    if (preview) { setErr(null); return }
    setPortalBusy(true)
    try {
      const r = await fetch('/api/stripe/portal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cancelInMvp: true }), signal: AbortSignal.timeout(20_000) })
      const d = await r.json().catch(() => ({} as { url?: string; error?: string }))
      if (d.url) { window.location.href = d.url; return }
      setLoadError(d.error || 'The billing portal did not open. Try again.')
    } catch { setLoadError('The billing portal did not open. Try again.') }
    finally { setPortalBusy(false) }
  }

  const toneClass = chip.tone === 'good'
    ? 'bg-[#e8f6ef] text-[#0f7a4a] dark:bg-[#0f7a4a]/20 dark:text-[#6ee7b7]'
    : chip.tone === 'warn' ? 'bg-[#fff4d6] text-[#8a5a00] dark:bg-[#8a5a00]/25 dark:text-[#fcd34d]'
    : 'bg-[#7C3AED]/10 text-[#6d28d9] dark:text-[#c4b5fd]'

  return (
    <div className="flex flex-col gap-3">
      {preview && (
        <div className="rounded-xl border border-dashed border-[#7C3AED]/40 bg-[#7C3AED]/[0.04] px-4 py-3">
          <p className="text-[13px] text-[#3a3a3c] dark:text-[#ebebf0]"><strong>Team preview.</strong> Your account has no plan, so this shows a sample member. Nothing you press here reaches Stripe. A member with a plan sees their own plan here.</p>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {samples.map((s) => (
              <button key={s.id} type="button" onClick={() => { setSampleId(s.id); setSampleOverride(null); setModal(false); setDone(null) }}
                className={`rounded-full px-3 py-1 text-[12px] font-semibold border ${s.id === sampleId ? 'bg-[#7C3AED] text-white border-[#7C3AED]' : 'border-[#d2d2d7] dark:border-[#3a3a3c] text-[#3a3a3c] dark:text-[#ebebf0]'}`}>{s.label}</button>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-[#e5e5ea] dark:border-[#3a3a3c] bg-white dark:bg-[#1c1c1e] p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#7C3AED]/10 text-[#7C3AED] flex items-center justify-center font-extrabold flex-shrink-0">{plan.kind === 'pro' ? 'P' : 'T'}</div>
            <h2 className="text-[17px] font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] truncate">{planName(plan.kind)}</h2>
          </div>
          <span className={`rounded-full px-3 py-1 text-[12px] font-semibold flex-shrink-0 ${toneClass}`}>{chip.words}</span>
        </div>
        <p className="mt-3 text-[14px] leading-relaxed text-[#1d1d1f] dark:text-[#f5f5f7]">{planLine(plan)}</p>

        {kept && !plan.cancelAtPeriodEnd && (
          <div className="mt-4 rounded-xl border border-[#7C3AED]/35 bg-[#7C3AED]/[0.05] p-3">
            <p className="text-[13px] font-bold text-[#7C3AED] flex items-center gap-1.5"><Lock size={13} /> Your price is kept</p>
            <div className="grid grid-cols-2 gap-2 my-2">
              <div className="rounded-lg bg-white dark:bg-[#2c2c2e] border border-[#7C3AED] px-3 py-2 text-[#7C3AED]"><span className="block text-[12px] text-[#6e6e73] dark:text-[#a1a1a6]">Your price</span>{money(kept.yours.amountUsd, kept.yours.interval)}</div>
              <div className="rounded-lg bg-white dark:bg-[#2c2c2e] border border-[#e5e5ea] dark:border-[#3a3a3c] px-3 py-2 text-[#1d1d1f] dark:text-[#f5f5f7]"><span className="block text-[12px] text-[#6e6e73] dark:text-[#a1a1a6]">Today&rsquo;s price</span>{money(kept.today.amountUsd, kept.today.interval)}</div>
            </div>
            <p className="text-[13px] text-[#6e6e73] dark:text-[#a1a1a6]">Kept only while your plan stays on. If you cancel and come back later, you pay the price at that time.</p>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-4">
          {canCancel && !plan.switchToPlusAt && (
            <button type="button" onClick={() => { setModal(true); setDone(null); setErr(null) }} className="text-[13px] font-semibold underline underline-offset-4 text-[#1d1d1f] dark:text-[#f5f5f7]">Cancel plan</button>
          )}
          {plan.cancelAtPeriodEnd && (
            <button type="button" disabled={!!busy} onClick={() => act('keep')} className="rounded-lg px-4 py-2 text-[13px] font-semibold text-white bg-[#7C3AED] disabled:opacity-60 inline-flex items-center gap-1.5">
              {busy === 'keep' && <Loader2 size={13} className="animate-spin" />}Keep my plan
            </button>
          )}
          {plan.switchToPlusAt && (
            <button type="button" disabled={!!busy} onClick={() => act('undo_switch')} className="rounded-lg px-4 py-2 text-[13px] font-semibold border border-[#d2d2d7] dark:border-[#3a3a3c] text-[#1d1d1f] dark:text-[#f5f5f7] disabled:opacity-60 inline-flex items-center gap-1.5">
              {busy === 'undo_switch' && <Loader2 size={13} className="animate-spin" />}Stay on Pro
            </button>
          )}
          <button type="button" onClick={openPortal} disabled={portalBusy} className="text-[13px] underline underline-offset-4 text-[#6e6e73] dark:text-[#a1a1a6] disabled:opacity-60 inline-flex items-center gap-1">
            {portalBusy && <Loader2 size={12} className="animate-spin" />}Card and invoices
          </button>
        </div>
        {!modal && err && <p className="mt-3 text-[13px] text-[#b42318] dark:text-[#fca5a5]" role="alert">{err}</p>}
        {loadError && <p className="mt-3 text-[13px] text-[#b45309]">{loadError}</p>}
      </div>

      {modal && (
        <div className="fixed inset-0 z-[80] bg-black/40 flex items-start sm:items-center justify-center p-3 overflow-y-auto" onMouseDown={(e) => { if (e.target === e.currentTarget) closeModal() }}>
          <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="cancel-title"
            className="w-full max-w-[560px] rounded-2xl bg-white dark:bg-[#1c1c1e] border border-[#e5e5ea] dark:border-[#3a3a3c] shadow-2xl outline-none my-6">
            <div className="flex items-center justify-between px-6 pt-5">
              <div className="flex gap-1.5" aria-hidden>
                <span className={`h-2 rounded-full ${done ? 'w-2 bg-[#d2d2d7] dark:bg-[#48484a]' : 'w-7 bg-[#7C3AED]'}`} />
                <span className={`h-2 rounded-full ${done ? 'w-7 bg-[#7C3AED]' : 'w-2 bg-[#d2d2d7] dark:bg-[#48484a]'}`} />
              </div>
              <button type="button" onClick={closeModal} aria-label="Close" className="p-1 rounded-md text-[#6e6e73] hover:bg-black/5 dark:hover:bg-white/10"><X size={18} /></button>
            </div>

            {!done ? (
              <div className="px-6 pb-5">
                <h3 id="cancel-title" className="text-[24px] font-bold tracking-tight text-[#1d1d1f] dark:text-[#f5f5f7] mt-2">Before you go</h3>
                <p className="text-[14px] text-[#6e6e73] dark:text-[#a1a1a6] mt-1">Here&rsquo;s what changes if you cancel. You can still cancel in one step, right here.</p>
                <div className="grid sm:grid-cols-2 gap-3 mt-4">
                  <div className="rounded-xl bg-[#f7f7f9] dark:bg-[#2c2c2e] border border-[#e5e5ea] dark:border-[#3a3a3c] p-3.5">
                    <p className="text-[11px] font-bold text-[#6e6e73] dark:text-[#a1a1a6] mb-2">You keep</p>
                    <ul className="space-y-2">
                      {keepList(plan).map((x) => (
                        <li key={x} className="flex gap-2 text-[13px] leading-snug text-[#1d1d1f] dark:text-[#f5f5f7]"><span className="mt-0.5 w-4 h-4 rounded-full bg-[#e8f6ef] text-[#0f7a4a] flex items-center justify-center flex-shrink-0"><Check size={10} strokeWidth={3} /></span>{x}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-xl border border-[#e5e5ea] dark:border-[#3a3a3c] p-3.5">
                    <p className="text-[11px] font-bold text-[#6e6e73] dark:text-[#a1a1a6] mb-2">Ends with your plan</p>
                    <ul className="space-y-2">
                      {endsList(plan).map((x) => (
                        <li key={x} className="flex gap-2 text-[13px] leading-snug text-[#1d1d1f] dark:text-[#f5f5f7]"><span className="mt-0.5 w-4 h-4 rounded-full bg-[#f0f0f3] dark:bg-[#3a3a3c] text-[#6e6e73] flex items-center justify-center flex-shrink-0"><X size={10} strokeWidth={3} /></span>{x}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="flex items-center gap-2 mt-5">
                  <p className="text-[15px] font-bold text-[#1d1d1f] dark:text-[#f5f5f7]">What&rsquo;s the main reason?</p>
                  <span className="text-[11px] font-bold tracking-wider rounded-full px-2 py-0.5 bg-[#f0f0f3] dark:bg-[#3a3a3c] text-[#6e6e73] dark:text-[#a1a1a6]">OPTIONAL</span>
                </div>
                <div role="radiogroup" className="mt-2 rounded-xl border border-[#e5e5ea] dark:border-[#3a3a3c] overflow-hidden divide-y divide-[#e5e5ea] dark:divide-[#3a3a3c]">
                  {reasonsFor(plan.kind).map((r) => {
                    const on = reason === r.id
                    return (
                      <button key={r.id} type="button" role="radio" aria-checked={on} onClick={() => setReason(on ? null : r.id)}
                        className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-left ${on ? 'bg-[#7C3AED]/[0.07]' : 'hover:bg-black/[0.02] dark:hover:bg-white/[0.03]'}`}>
                        <span className={`w-4 h-4 rounded-full border-2 flex-shrink-0 ${on ? 'border-[#7C3AED] bg-[#7C3AED] shadow-[inset_0_0_0_3px_#fff]' : 'border-[#c7c7cc] dark:border-[#636366]'}`} />
                        <span><span className="block text-[13px] font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">{r.label}</span><span className="block text-[12px] text-[#6e6e73] dark:text-[#a1a1a6]">{r.sub}</span></span>
                      </button>
                    )
                  })}
                </div>
                {reason === 'other' && (
                  <textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, 300))} rows={2} placeholder="A few words, if you like"
                    className="mt-2 w-full rounded-lg border border-[#d2d2d7] dark:border-[#3a3a3c] bg-white dark:bg-[#2c2c2e] px-3 py-2 text-[13px] text-[#1d1d1f] dark:text-[#f5f5f7]" />
                )}
                {help && (
                  <div className="mt-2.5 rounded-xl bg-[#7C3AED]/[0.07] px-3.5 py-3 text-[13px] leading-snug text-[#1d1d1f] dark:text-[#f5f5f7]">
                    {help.words}{' '}
                    {help.kind === 'switch' ? (
                      <button type="button" disabled={!!busy} onClick={() => act('switch')} className="font-semibold underline underline-offset-2 text-[#7C3AED] disabled:opacity-60 inline-flex items-center gap-1">
                        {busy === 'switch' && <Loader2 size={12} className="animate-spin" />}Switch to {TRYBE_PLAN_NAME} instead
                      </button>
                    ) : (
                      <a href={help.href} className="font-semibold underline underline-offset-2 text-[#7C3AED]">{help.linkWords}</a>
                    )}
                  </div>
                )}
                {err && <p className="mt-3 text-[13px] text-[#b42318] dark:text-[#fca5a5]" role="alert">{err}</p>}
                <div className="flex gap-2.5 mt-4 pt-4 border-t border-[#e5e5ea] dark:border-[#3a3a3c]">
                  <button type="button" disabled={!!busy} onClick={() => (reason ? act('stay') : closeModal())} className="flex-1 rounded-xl py-3 text-[14px] font-bold text-white bg-[#7C3AED] disabled:opacity-60 inline-flex items-center justify-center gap-1.5">
                    {busy === 'stay' && <Loader2 size={14} className="animate-spin" />}Keep my plan
                  </button>
                  <button type="button" disabled={!!busy} onClick={() => act('cancel')} className="flex-1 rounded-xl py-3 text-[14px] font-bold border border-[#d2d2d7] dark:border-[#3a3a3c] text-[#1d1d1f] dark:text-[#f5f5f7] disabled:opacity-60 inline-flex items-center justify-center gap-1.5">
                    {busy === 'cancel' && <Loader2 size={14} className="animate-spin" />}Cancel anyway
                  </button>
                </div>
              </div>
            ) : (
              <div className="px-6 pb-5">
                <h3 id="cancel-title" className="text-[24px] font-bold tracking-tight text-[#1d1d1f] dark:text-[#f5f5f7] mt-2">{done.kind === 'cancelled' ? 'Your plan is cancelled' : `Moving to ${TRYBE_PLAN_NAME}`}</h3>
                <p className="text-[14px] leading-relaxed text-[#1d1d1f] dark:text-[#f5f5f7] mt-2">{done.kind === 'cancelled' ? cancelledWords(done.plan) : switchedWords(done.plan)}</p>
                <div className="mt-3 rounded-xl bg-[#7C3AED]/[0.07] px-3.5 py-3 text-[13px] text-[#1d1d1f] dark:text-[#f5f5f7]">
                  {done.kind === 'cancelled' ? 'Changed your mind before then? Press Keep my plan and nothing changes.' : 'Changed your mind before then? Press Stay on Pro and Pro carries on as before.'}
                </div>
                {preview && <p className="mt-2 text-[12px] text-[#6e6e73]">Sample only: nothing was sent to Stripe.</p>}
                {isAdmin && done.reasonSaved === false && <p className="mt-2 text-[12px] text-[#b45309]">The reason was not saved in MVP (the plan_cancellations table is missing; it is on Stripe&rsquo;s cancel details instead).</p>}
                {err && <p className="mt-3 text-[13px] text-[#b42318] dark:text-[#fca5a5]" role="alert">{err}</p>}
                <div className="flex gap-2.5 mt-4 pt-4 border-t border-[#e5e5ea] dark:border-[#3a3a3c]">
                  <button type="button" disabled={!!busy} onClick={() => act(done.kind === 'cancelled' ? 'keep' : 'undo_switch')} className="flex-1 rounded-xl py-3 text-[14px] font-bold border border-[#d2d2d7] dark:border-[#3a3a3c] text-[#1d1d1f] dark:text-[#f5f5f7] disabled:opacity-60 inline-flex items-center justify-center gap-1.5">
                    {(busy === 'keep' || busy === 'undo_switch') && <Loader2 size={14} className="animate-spin" />}{done.kind === 'cancelled' ? 'Keep my plan after all' : 'Stay on Pro'}
                  </button>
                  <button type="button" disabled={!!busy} onClick={closeModal} className="flex-1 rounded-xl py-3 text-[14px] font-bold text-white bg-[#7C3AED] disabled:opacity-60">Done</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
