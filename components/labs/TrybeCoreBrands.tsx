'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// YOUR CORE BRANDS, on My brands (Seb, 2026-11-30, from Huntr: "let's do
// number 5"). The brands that paid you in the last 30 days and before them,
// against your goal, then the ones that could become core and the ones that
// went quiet (lib/trybe-core). Read fresh from TRYBE through SCOUT; the goal
// is kept in this browser. A read that failed says so, never "0 core brands".

import { useCallback, useEffect, useState } from 'react'
import { Loader2, RotateCcw, Target, TrendingUp, Moon } from 'lucide-react'
import { requestTrybeApi } from '@/lib/extension-frame'
import { readBrandStats } from '@/lib/trybe-mybrands'
import { coreBrands, coreWords, coreShareWords, CORE_GOAL, CORE_GOALS, CORE_MIN, type CoreRead, type CoreRow } from '@/lib/trybe-core'
import { BrandName } from '@/components/labs/trybe-dossier-context'

const GREEN = '#15803D'
const AMBER = '#B45309'
const KEY = 'mvp.trybe.coreGoal'
const usd = (n: number) => `$${n.toLocaleString(undefined, { maximumFractionDigits: n >= 100 ? 0 : 2 })}`

export default function TrybeCoreBrands({ canRead }: { canRead: boolean }) {
  const [goal, setGoal] = useState(CORE_GOAL)
  const [read, setRead] = useState<CoreRead | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  useEffect(() => { try { const g = Number(localStorage.getItem(KEY)); if (CORE_GOALS.includes(g)) setGoal(g) } catch { /* the default */ } }, [])
  const choose = (g: number) => { setGoal(g); try { localStorage.setItem(KEY, String(g)) } catch { /* this visit only */ } }

  const load = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const [all, month] = await Promise.all([
        requestTrybeApi('GET', '/backend/api/creator/v2/brands/stats?period=all'),
        requestTrybeApi('GET', '/backend/api/creator/v2/brands/stats?period=30d'),
      ])
      if (!all.ok || !month.ok) { setRead(null); setError(`MVP could not read what your brands paid you from TRYBE just now (${!all.ok ? (all.status ? `TRYBE answered ${all.status}` : all.error || 'SCOUT did not answer') : (month.status ? `TRYBE answered ${month.status}` : month.error || 'SCOUT did not answer')}).`); return }
      const a = readBrandStats(all.json), m = readBrandStats(month.json)
      if (a.length && a.every((b) => b.earnings == null)) { setRead(null); setError('TRYBE did not say what each brand paid you, so MVP cannot tell which brands pay you every month.'); return }
      setRead(coreBrands(a, m))
    } catch (e) {
      setRead(null); setError(`MVP could not read what your brands paid you from TRYBE just now (${e instanceof Error ? e.message : 'no answer'}).`)
    } finally { setLoading(false) }
  }, [])
  useEffect(() => { if (canRead) void load() }, [canRead, load])

  const soft = { color: 'var(--text-soft)' }
  const row = (r: CoreRow, kind: 'core' | 'rising' | 'quiet') => (
    <li key={r.id} className="py-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
      <BrandName id={r.id} name={r.name} className="text-[13.5px] font-semibold min-w-[8rem] flex-1" />
      {kind !== 'quiet'
        ? <span className="text-[12.5px] tabular-nums font-semibold" style={{ color: GREEN }}>{usd(r.month)} in the last 30 days{r.share != null ? ` (${Math.round(r.share * 100)}%)` : ''}</span>
        : <span className="text-[12.5px] tabular-nums" style={{ color: AMBER }}>Nothing in the last 30 days</span>}
      <span className="text-[12px] tabular-nums" style={soft}>{r.before > 0 ? `${usd(r.before)} before` : 'Nothing before'}</span>
    </li>
  )
  return (
    <section data-tour="cb-core" className="rounded-2xl border p-4 mb-4" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} aria-label="Your core brands">
      <div className="flex flex-wrap items-center gap-2 mb-1">
        <Target size={16} style={{ color: 'var(--accent)' }} />
        <p className="text-[15px] font-semibold flex-1">Your core brands{read ? `: ${read.core.length} of ${goal}` : ''}</p>
        <label data-tour="cb-goal" className="text-[12px] inline-flex items-center gap-1.5" style={soft}>
          Goal
          <select value={goal} onChange={(e) => choose(Number(e.target.value))} className="rounded-lg border px-2 py-1 text-[12.5px] bg-transparent" style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>
            {CORE_GOALS.map((n) => <option key={n} value={n}>{n} brands</option>)}
          </select>
        </label>
        {canRead && <button type="button" onClick={() => void load()} disabled={loading} aria-label="Read again from TRYBE" className="rounded-lg border p-1.5 disabled:opacity-50" style={{ borderColor: 'var(--border)' }}>{loading ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}</button>}
      </div>
      <p className="text-[12.5px] mb-2 max-w-[75ch]" style={soft}>A steady TRYBE income comes from a few brands that pay you every month. A core brand paid you at least {usd(CORE_MIN)} in the last 30 days and at least {usd(CORE_MIN)} before them, from your own TRYBE numbers.</p>
      {!canRead ? <p className="text-[13px]" style={soft}>Allow SCOUT on TRYBE and MVP reads what each brand paid you.</p>
        : error ? <p className="text-[13px]" style={{ color: AMBER }}>{error}</p>
          : !read ? <p className="text-[13px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={12} className="animate-spin" /> Reading what your brands paid you on TRYBE...</p>
            : (
              <>
                <p className="text-[13px] font-semibold mb-1" style={{ color: read.core.length >= goal ? GREEN : 'var(--text)' }}>{coreWords(read, goal)}</p>
                {coreShareWords(read) && <p className="text-[12.5px] mb-1" style={soft}>{coreShareWords(read)}</p>}
                {read.core.length > 0 && <ul data-tour="cb-list" className="divide-y" style={{ borderColor: 'var(--border)' }}>{read.core.map((r) => row(r, 'core'))}</ul>}
                {read.rising.length > 0 && (
                  <>
                    <p className="text-[12px] font-bold uppercase mt-3 mb-0.5 inline-flex items-center gap-1" style={{ ...soft, letterSpacing: '0.08em' }}><TrendingUp size={12} /> Could become core</p>
                    <p className="text-[12px] mb-0.5" style={soft}>Paid you in the last 30 days for the first time.</p>
                    <ul className="divide-y" style={{ borderColor: 'var(--border)' }}>{read.rising.slice(0, 6).map((r) => row(r, 'rising'))}</ul>
                  </>
                )}
                {read.quiet.length > 0 && (
                  <>
                    <p className="text-[12px] font-bold uppercase mt-3 mb-0.5 inline-flex items-center gap-1" style={{ ...soft, letterSpacing: '0.08em' }}><Moon size={12} /> Went quiet</p>
                    <p className="text-[12px] mb-0.5" style={soft}>Paid you before, nothing in the last 30 days: a new batch of videos, or a message to the brand, may bring it back.</p>
                    <ul className="divide-y" style={{ borderColor: 'var(--border)' }}>{read.quiet.slice(0, 6).map((r) => row(r, 'quiet'))}</ul>
                  </>
                )}
                {!read.core.length && !read.rising.length && !read.quiet.length && <p className="text-[13px]" style={soft}>No brand has paid you {usd(CORE_MIN)} or more on TRYBE yet. Your first core brands come from the ones that approve your videos and run them as ads.</p>}
                {read.unread > 0 && <p className="text-[12px] mt-2" style={soft}>{read.unread} brand{read.unread === 1 ? '' : 's'} left out: TRYBE gave no earnings for {read.unread === 1 ? 'it' : 'them'}.</p>}
              </>
            )}
    </section>
  )
}
