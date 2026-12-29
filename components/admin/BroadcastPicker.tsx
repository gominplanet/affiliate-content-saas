// © 2026 Gominplanet / MVP Affiliate. Proprietary and confidential.
//
// The "Pick people" list on /admin/broadcast (Seb, 2026-12-20: "i want to be
// able to choose the users who get it.. by check boxes"). Every account with
// its plan now, whether it left a paid plan, what it can open in TRYBE, and
// whether it ever used TRYBE in MVP. Tick people one by one, or filter and
// pick everyone shown.
//
// Unsubscribed people are listed with the box greyed out, so the list says
// why they are not picked instead of hiding them. The server checks every
// picked id again at send time (lib/broadcast-picks), so this list being a
// few minutes old never mails someone who unsubscribed since.
'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw, Search } from 'lucide-react'
import {
  PICK_PLAN_LABEL, PICK_PLAN_TRYBE, pickable, MAX_PICKED, type Person, type PickPlan,
} from '@/lib/broadcast-picks'

type PlanFilter = 'all' | 'leftPaid' | PickPlan
type TrybeFilter = 'any' | 'used' | 'never'

const PLAN_FILTERS: { id: PlanFilter; label: string }[] = [
  { id: 'all', label: 'Everyone' },
  { id: 'free', label: 'No plan' },
  { id: 'leftPaid', label: 'Left a paid plan' },
  { id: 'plus', label: 'TRYBE MVP Plus' },
  { id: 'pro', label: 'Pro' },
  { id: 'older', label: 'Older paid plan' },
  { id: 'olderPreview', label: 'Older Amazon plan' },
]

const PAGE = 300

const day = (iso: string | null): string => {
  if (!iso) return 'Never'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? 'Never' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function matchesPlan(p: Person, f: PlanFilter): boolean {
  if (f === 'all') return true
  if (f === 'leftPaid') return p.leftPaid
  return p.plan === f
}

export default function BroadcastPicker({
  picked, onPickedChange,
}: {
  picked: Set<string>
  onPickedChange: (next: Set<string>) => void
}) {
  const [people, setPeople] = useState<Person[] | null>(null)
  const [usedTrybeRead, setUsedTrybeRead] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [plan, setPlan] = useState<PlanFilter>('all')
  const [trybe, setTrybe] = useState<TrybeFilter>('any')
  const [q, setQ] = useState('')
  const [showUnconfirmed, setShowUnconfirmed] = useState(false)
  const [limit, setLimit] = useState(PAGE)

  const load = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const res = await fetch('/api/admin/broadcast', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'people' }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data.error || `Could not load the list (${res.status}).`); return }
      setPeople(Array.isArray(data.people) ? data.people : [])
      setUsedTrybeRead(data.usedTrybeRead !== false)
    } catch { setError('Network error while loading the list.') }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { load() }, [load])

  // The base list: confirmed accounts only unless asked, then the search.
  const base = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (people ?? []).filter((p) =>
      (showUnconfirmed || p.confirmed)
      && (!needle || p.email.toLowerCase().includes(needle) || (p.name ?? '').toLowerCase().includes(needle)))
  }, [people, q, showUnconfirmed])

  const counts = useMemo(() => {
    const c: Record<PlanFilter, number> = { all: 0, free: 0, leftPaid: 0, plus: 0, pro: 0, older: 0, olderPreview: 0 }
    for (const p of base) for (const f of PLAN_FILTERS) if (matchesPlan(p, f.id)) c[f.id]++
    return c
  }, [base])

  const shown = useMemo(() => base.filter((p) =>
    matchesPlan(p, plan)
    && (trybe === 'any' || (trybe === 'used' ? p.usedTrybe === true : p.usedTrybe === false))), [base, plan, trybe])

  const shownPickable = useMemo(() => shown.filter(pickable), [shown])
  const pickedShown = useMemo(() => shownPickable.filter((p) => picked.has(p.id)).length, [shownPickable, picked])
  const hiddenPicked = picked.size - pickedShown
  const unconfirmedCount = (people ?? []).filter((p) => !p.confirmed).length

  useEffect(() => { setLimit(PAGE) }, [plan, trybe, q, showUnconfirmed])

  const toggle = (id: string) => {
    const next = new Set(picked)
    if (next.has(id)) next.delete(id)
    else if (next.size < MAX_PICKED) next.add(id)
    onPickedChange(next)
  }
  const pickAllShown = () => {
    const next = new Set(picked)
    for (const p of shownPickable) { if (next.size >= MAX_PICKED) break; next.add(p.id) }
    onPickedChange(next)
  }
  const unpickShown = () => {
    const next = new Set(picked)
    for (const p of shown) next.delete(p.id)
    onPickedChange(next)
  }

  const chip = (active: boolean) => (active
    ? { borderColor: 'rgb(var(--brand-rgb))', background: 'rgb(var(--brand-rgb) / 0.08)', color: 'var(--text)' }
    : { borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text-soft)' })

  return (
    <div className="mt-3 flex flex-col gap-3" data-broadcast-picker>
      <div className="flex flex-wrap gap-1.5">
        {PLAN_FILTERS.map((f) => (
          <button key={f.id} type="button" onClick={() => setPlan(f.id)}
            className="rounded-full border px-3 py-1 text-[12px] font-semibold transition-colors"
            style={chip(plan === f.id)}>
            {f.label} <span style={{ color: 'var(--text-faint)', fontWeight: 500 }}>{people ? counts[f.id].toLocaleString() : ''}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-faint)' }} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search email or name"
            className="w-full rounded-lg pl-8 pr-3 py-1.5 text-[13px]"
            style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }} />
        </div>
        <select value={trybe} onChange={(e) => setTrybe(e.target.value as TrybeFilter)} disabled={!usedTrybeRead}
          className="rounded-lg px-2 py-1.5 text-[12px]"
          style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }}
          title={usedTrybeRead ? '' : 'Could not read who used TRYBE in MVP, so this filter is off'}>
          <option value="any">TRYBE: anyone</option>
          <option value="used">Used TRYBE in MVP</option>
          <option value="never">Never used TRYBE in MVP</option>
        </select>
        <label className="inline-flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--text-soft)' }}>
          <input type="checkbox" checked={showUnconfirmed} onChange={(e) => setShowUnconfirmed(e.target.checked)} />
          Show never confirmed ({unconfirmedCount.toLocaleString()})
        </label>
        <button type="button" onClick={load} title="Load the list again"
          className="inline-flex items-center gap-1 text-[11px] font-semibold hover:underline" style={{ color: 'var(--accent)' }}>
          <RefreshCw size={11} className={loading ? 'animate-spin' : ''} /> Reload
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]" style={{ color: 'var(--text-soft)' }}>
        <span><b style={{ color: 'var(--text)' }}>{picked.size.toLocaleString()}</b> picked{hiddenPicked > 0 ? ` (${hiddenPicked.toLocaleString()} not shown by this filter)` : ''}</span>
        <button type="button" onClick={pickAllShown} disabled={!shownPickable.length}
          className="font-semibold hover:underline disabled:opacity-40" style={{ color: 'var(--accent)' }}>
          Pick all {shownPickable.length.toLocaleString()} shown
        </button>
        <button type="button" onClick={unpickShown} disabled={!pickedShown}
          className="font-semibold hover:underline disabled:opacity-40" style={{ color: 'var(--accent)' }}>
          Unpick shown
        </button>
        <button type="button" onClick={() => onPickedChange(new Set())} disabled={!picked.size}
          className="font-semibold hover:underline disabled:opacity-40" style={{ color: 'var(--accent)' }}>
          Clear picks
        </button>
        {picked.size >= MAX_PICKED && <span style={{ color: '#b45309' }}>One send takes at most {MAX_PICKED.toLocaleString()} people.</span>}
      </div>

      {!usedTrybeRead && (
        <p className="text-[11px]" style={{ color: '#b45309' }}>
          Could not read who used TRYBE in MVP, so that column says &ldquo;Not known&rdquo; and its filter is off.
        </p>
      )}

      {error ? (
        <p className="text-[12px] rounded-lg px-3 py-2" style={{ background: 'rgba(220,38,38,0.06)', color: '#dc2626' }}>{error}</p>
      ) : people === null ? (
        <p className="text-[12px]" style={{ color: 'var(--text-faint)' }}>{loading ? 'Loading every account…' : 'Not loaded.'}</p>
      ) : shown.length === 0 ? (
        <p className="text-[12px]" style={{ color: 'var(--text-faint)' }}>Nobody matches this filter.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg" style={{ border: '1px solid var(--border)' }}>
          <table className="w-full text-[12px] border-collapse">
            <thead>
              <tr className="text-left" style={{ color: 'var(--text-faint)', background: 'var(--surface)' }}>
                <th className="w-8 py-2 pl-3" aria-label="Picked" />
                <th className="font-semibold py-2 pr-3">Person</th>
                <th className="font-semibold py-2 pr-3">Plan now</th>
                <th className="font-semibold py-2 pr-3">In TRYBE they get</th>
                <th className="font-semibold py-2 pr-3">Joined</th>
                <th className="font-semibold py-2 pr-3">Last sign in</th>
              </tr>
            </thead>
            <tbody style={{ color: 'var(--text-soft)' }}>
              {shown.slice(0, limit).map((p) => {
                const can = pickable(p)
                const on = picked.has(p.id)
                return (
                  <tr key={p.id} style={{ borderTop: '1px solid var(--border)', opacity: can ? 1 : 0.55, background: on ? 'rgb(var(--brand-rgb) / 0.05)' : undefined }}>
                    <td className="py-2 pl-3 align-top">
                      <input type="checkbox" checked={on} disabled={!can} onChange={() => toggle(p.id)}
                        aria-label={`Pick ${p.email}`} />
                    </td>
                    <td className="py-2 pr-3 align-top">
                      <span className="block font-semibold break-all" style={{ color: 'var(--text)' }}>{p.email}</span>
                      {p.name && <span className="block" style={{ color: 'var(--text-faint)' }}>{p.name}</span>}
                      <span className="flex flex-wrap gap-1 mt-1">
                        {p.leftPaid && <Flag tone="amber">Left a paid plan</Flag>}
                        {!p.confirmed && <Flag tone="grey">Never confirmed</Flag>}
                        {p.optOut && <Flag tone="red">Unsubscribed</Flag>}
                        {p.usedTrybe === true && <Flag tone="teal">Used TRYBE in MVP</Flag>}
                        {p.usedTrybe === null && <Flag tone="grey">TRYBE use not known</Flag>}
                      </span>
                    </td>
                    <td className="py-2 pr-3 align-top whitespace-nowrap">{PICK_PLAN_LABEL[p.plan]}</td>
                    <td className="py-2 pr-3 align-top whitespace-nowrap"
                      style={p.plan === 'olderPreview' ? { color: '#b45309', fontWeight: 600 } : undefined}>
                      {PICK_PLAN_TRYBE[p.plan]}
                    </td>
                    <td className="py-2 pr-3 align-top whitespace-nowrap">{day(p.joined)}</td>
                    <td className="py-2 pr-3 align-top whitespace-nowrap">{day(p.lastSignIn)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div className="flex flex-wrap items-center gap-3 px-3 py-2 text-[11px]" style={{ borderTop: '1px solid var(--border)', color: 'var(--text-faint)' }}>
            <span>
              Showing {Math.min(limit, shown.length).toLocaleString()} of {shown.length.toLocaleString()} who match.
              {limit < shown.length ? ` "Pick all shown" picks all ${shownPickable.length.toLocaleString()} who match and can be mailed, the rows not drawn yet included.` : ''}
            </span>
            {limit < shown.length && (
              <button type="button" onClick={() => setLimit((n) => n + PAGE)} className="font-semibold hover:underline" style={{ color: 'var(--accent)' }}>
                Show {Math.min(PAGE, shown.length - limit).toLocaleString()} more
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Flag({ tone, children }: { tone: 'amber' | 'grey' | 'red' | 'teal'; children: React.ReactNode }) {
  const c = {
    amber: { bg: 'rgba(217,119,6,0.10)', fg: '#b45309' },
    grey: { bg: 'rgba(120,120,128,0.12)', fg: 'var(--text-soft)' },
    red: { bg: 'rgba(220,38,38,0.08)', fg: '#dc2626' },
    teal: { bg: 'rgba(12,110,107,0.10)', fg: '#0C6E6B' },
  }[tone]
  return <span className="rounded-full px-1.5 py-px text-[10px] font-semibold" style={{ background: c.bg, color: c.fg }}>{children}</span>
}
