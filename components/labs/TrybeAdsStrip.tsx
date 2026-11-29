'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// YOUR ADS, TODAY VS YESTERDAY, OVER FIND BRANDS (Seb, 2026-11-29, Oink
// Blue's strip: "build all five"). Live ads, earned, impressions and clicks,
// then the hook rate, average watch and click rate, each with how much it
// moved. Read from the creator's own TRYBE through SCOUT (lib/trybe-ads): the
// last day against the day before (TRYBE's last 2 days less today), or this
// week against last (the last 14 days less this week).
//
// WHAT FAILURE LOOKS LIKE: a window TRYBE will not give says so and the strip
// offers the one it does; a number TRYBE did not send says not read, never 0; the
// rates worked back from the impressions say "about".

import { useCallback, useEffect, useState } from 'react'
import { Loader2, RotateCcw, ArrowUp, ArrowDown } from 'lucide-react'
import { requestTrybeApi } from '@/lib/extension-frame'
import { readAdTotals, priorTotals, changePct, COMPARES, type AdTotals, type CompareId } from '@/lib/trybe-ads'

const GREEN = '#15803D'
const RED = '#B91C1C'
const AMBER = '#B45309'
const soft = { color: 'var(--text-3)' }

/** Each window read once per visit (five minutes), so switching is instant. */
const kept = new Map<string, { at: number; totals: AdTotals | null; why: string | null }>()
async function totalsFor(period: string): Promise<{ totals: AdTotals | null; why: string | null }> {
  const k = kept.get(period)
  if (k && Date.now() - k.at < 5 * 60_000) return k
  const r = await requestTrybeApi('GET', `/backend/api/creator/v2/analytics?period=${period}`)
  const out = r.ok ? { totals: readAdTotals(r.json), why: null } : { totals: null, why: r.status ? `TRYBE answered ${r.status}` : (r.error || 'SCOUT did not answer') }
  kept.set(period, { ...out, at: Date.now() })
  return out
}

const money = (n: number | null) => (n == null ? 'not read' : `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
const count = (n: number | null) => (n == null ? 'not read' : Math.round(n).toLocaleString())
const pct = (n: number | null) => (n == null ? 'not read' : `${n.toFixed(1)}%`)
const secs = (n: number | null) => (n == null ? 'not read' : `${n.toFixed(1)}s`)

function Move({ now, before, about }: { now: number | null; before: number | null; about?: boolean }) {
  const c = changePct(now, before)
  if (c == null) return <span className="text-[11.5px]" style={soft}>no change to show</span>
  const up = c >= 0
  return (
    <span className="text-[11.5px] font-semibold inline-flex items-center gap-0.5 tabular-nums" style={{ color: up ? GREEN : RED }} title={about ? 'Worked back from the impressions, so close rather than exact.' : undefined}>
      {up ? <ArrowUp size={11} /> : <ArrowDown size={11} />}{about ? 'about ' : ''}{Math.abs(c)}%
    </span>
  )
}

export default function TrybeAdsStrip({ canRead }: { canRead: boolean }) {
  const [compare, setCompare] = useState<CompareId>('day')
  const [state, setState] = useState<{ now: AdTotals | null; before: AdTotals | null; note: string | null; loading: boolean }>({ now: null, before: null, note: null, loading: true })

  const load = useCallback(async (which: CompareId, fresh = false) => {
    const c = COMPARES.find((x) => x.id === which)!
    if (fresh) { kept.delete(c.now); kept.delete(c.longer) }
    setState((s) => ({ ...s, loading: true }))
    const [a, b, week] = await Promise.all([totalsFor(c.now), totalsFor(c.longer), which === 'day' ? totalsFor('7d') : Promise.resolve(null)])
    // A DAY TRYBE DID NOT REALLY GIVE: the same answer for one day, two days
    // and seven means it ignored the window, so it is never shown as today.
    const same = (x: AdTotals | null, y: AdTotals | null) => !!x && !!y && JSON.stringify(x) === JSON.stringify(y)
    if (which === 'day' && week?.totals && (week.totals.impressions ?? 0) > 0 && same(a.totals, week.totals) && same(b.totals, week.totals)) {
      setCompare('week'); setState({ now: null, before: null, note: 'TRYBE answered the same for one day as for seven, so it does not give a day on its own. This compares this week with last.', loading: true }); return
    }
    if (!a.totals) {
      // TRYBE will not give a day on its own: said, and the week offered.
      if (which === 'day') { setCompare('week'); setState({ now: null, before: null, note: `TRYBE would not give today on its own (${a.why}), so this compares this week with last.`, loading: true }); return }
      setState({ now: null, before: null, note: `MVP could not read your ad results from TRYBE just now (${a.why}). Press the arrow to read again.`, loading: false })
      return
    }
    setState((s) => ({ now: a.totals, before: b.totals ? priorTotals(b.totals, a.totals!) : null, note: b.totals ? (which === 'week' && (s.note?.startsWith('TRYBE would not') || s.note?.startsWith('TRYBE answered the same')) ? s.note : null) : `TRYBE did not give the ${which === 'day' ? 'day' : 'week'} before (${b.why}), so there is nothing to compare with yet.`, loading: false }))
  }, [])

  useEffect(() => { if (canRead) void load(compare) }, [canRead, compare, load])
  if (!canRead) return null
  const { now, before, note, loading } = state
  const tile = (label: string, value: string, color: string) => (
    <div className="min-w-0">
      <p className="text-[10.5px] font-bold uppercase" style={{ color: 'var(--text-3)', letterSpacing: '0.08em' }}>{label}</p>
      <p className="text-[19px] font-bold tabular-nums leading-tight" style={{ color }}>{value}</p>
    </div>
  )
  return (
    <section className="rounded-2xl border px-4 py-3 mb-3" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} aria-label="Your ads, compared">
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-2">
          {tile('Live ads', count(now?.liveAds ?? null), 'var(--text)')}
          {tile('Earned', money(now?.earned ?? null), GREEN)}
          {tile('Impressions', count(now?.impressions ?? null), 'var(--accent)')}
          {tile('Clicks', count(now?.clicks ?? null), '#BE185D')}
        </div>
        <div className="flex-1 min-w-[16rem] rounded-xl border px-3 py-2 grid grid-cols-3 gap-3" style={{ borderColor: 'var(--border-2)' }}>
          <div><p className="text-[10.5px] font-bold uppercase" style={soft}>Hook rate</p><p className="text-[17px] font-bold tabular-nums">{pct(now?.hookRate ?? null)}</p><Move now={now?.hookRate ?? null} before={before?.hookRate ?? null} about /></div>
          <div><p className="text-[10.5px] font-bold uppercase" style={soft}>Avg watch</p><p className="text-[17px] font-bold tabular-nums">{secs(now?.avgWatchSec ?? null)}</p><Move now={now?.avgWatchSec ?? null} before={before?.avgWatchSec ?? null} about /></div>
          <div><p className="text-[10.5px] font-bold uppercase" style={soft}>CTR</p><p className="text-[17px] font-bold tabular-nums">{pct(now?.ctr ?? null)}</p><Move now={now?.ctr ?? null} before={before?.ctr ?? null} /></div>
        </div>
        <div className="flex items-center gap-2">
          <select value={compare} onChange={(e) => setCompare(e.target.value as CompareId)} aria-label="Compare" className="rounded-lg border px-2 py-1.5 text-[13px] font-semibold bg-transparent" style={{ borderColor: 'var(--border-2)', color: 'var(--text)' }}>
            {COMPARES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <button type="button" onClick={() => void load(compare, true)} disabled={loading} aria-label="Read again from TRYBE" className="rounded-lg border p-1.5 disabled:opacity-50" style={{ borderColor: 'var(--border-2)' }}>
            {loading ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
          </button>
        </div>
      </div>
      {now && <p className="text-[11.5px] mt-2" style={soft}>{compare === 'day' ? 'The last day on TRYBE against the day before.' : 'The last 7 days on TRYBE against the 7 before.'} Earned, impressions and clicks are for that window; live ads is how many run now.</p>}
      {note && <p className="text-[12px] mt-1.5" style={{ color: AMBER }}>{note}</p>}
    </section>
  )
}
