'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// /admin/cancellations: why members cancel (Seb, 2026-12-27: "yes add it").
// Every row MVP's own cancel flow saved (plan_cancellations, migration 508):
// counts by what happened and by reason, then each member with their plan,
// reason, note and when the plan ends, with a search box. Team only.

import { useEffect, useMemo, useState } from 'react'
import PageHero from '@/components/layout/PageHero'
import { AlertTriangle, Loader2, RotateCcw, Search } from 'lucide-react'
import { byOutcome, byReason, isCancel, inWindow, outcomeWords, reasonWords, rowMatches, OUTCOME_COLOR, PLAN_WORDS, type CancelRow } from '@/lib/cancel-reasons-report'

type Row = CancelRow & { email: string | null }

const WINDOWS: Array<{ days: number | null; words: string }> = [
  { days: 30, words: 'Last 30 days' },
  { days: 90, words: 'Last 90 days' },
  { days: null, words: 'All' },
]
const soft = { color: 'var(--text-2)' }
const cardStyle = { borderColor: 'var(--border)', background: 'var(--surface)' }
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '')

export default function AdminCancellationsPage() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [err, setErr] = useState<{ text: string; sql: boolean } | null>(null)
  const [full, setFull] = useState(false)
  const [loading, setLoading] = useState(false)
  const [days, setDays] = useState<number | null>(90)
  const [q, setQ] = useState('')

  async function load() {
    setLoading(true); setErr(null)
    try {
      const res = await fetch('/api/admin/cancellations', { cache: 'no-store', signal: AbortSignal.timeout(30_000) })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { setErr({ text: d.error || `MVP answered ${res.status}`, sql: !!d.needsSql }); setRows(null); return }
      setRows(Array.isArray(d.rows) ? d.rows : [])
      setFull(!!d.full)
    } catch (e) {
      setErr({ text: e instanceof Error ? e.message : 'MVP did not answer.', sql: false })
    } finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])

  const inRange = useMemo(() => inWindow(rows || [], days), [rows, days])
  const shown = useMemo(() => inRange.filter((r) => rowMatches(r, q)), [inRange, q])
  const outcomes = byOutcome(inRange)
  const reasons = byReason(inRange)
  const top = Math.max(1, ...reasons.map((r) => r.n))
  const TILES: Array<{ key: string; n: number }> = [
    { key: 'cancelled', n: (outcomes.cancelled ?? 0) + (outcomes.cancelled_in_stripe ?? 0) },
    { key: 'stayed', n: (outcomes.stayed ?? 0) + (outcomes.kept ?? 0) },
    { key: 'switched', n: outcomes.switched ?? 0 },
  ]
  const tileWords: Record<string, string> = { cancelled: 'Cancelled', stayed: 'Stayed (kept or undid)', switched: 'Moved to TRYBE MVP Plus' }

  return (
    <div className="max-w-5xl mx-auto flex flex-col gap-5">
      <PageHero accent="rgba(220,38,38,0.22)" title="Why members cancel"
        subtitle={'Every time a member uses Cancel on Plan & Billing: what they picked as the reason, their note, and what they did. A cancel made in Stripe\u2019s own portal is listed too, marked as such, with the reason Stripe asked for. Portal cancels from before this was added are not here.'} />

      <div className="flex flex-wrap items-center gap-2">
        {WINDOWS.map((w) => (
          <button key={w.words} onClick={() => setDays(w.days)} aria-pressed={days === w.days}
            className="rounded-full border px-3 py-1.5 text-[13px] font-semibold"
            style={{ borderColor: days === w.days ? '#DC2626' : 'var(--border)', background: days === w.days ? 'rgba(220,38,38,0.08)' : 'transparent', color: 'var(--text)' }}>{w.words}</button>
        ))}
        <button onClick={() => void load()} disabled={loading} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] disabled:opacity-50" style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>
          {loading ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />} Read again
        </button>
      </div>

      {err && (
        <div className="rounded-xl px-4 py-3 text-[13px] text-amber-800 bg-amber-500/15 dark:text-amber-200 dark:bg-amber-400/15 flex items-start gap-2">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <span>{err.text}{err.sql ? ' Run migration 508 in the Supabase SQL editor, then press Read again.' : ''}</span>
        </div>
      )}
      {!rows && !err && <p className="inline-flex items-center gap-2 text-[13px]" style={soft}><Loader2 size={14} className="animate-spin" /> Reading the cancel reasons</p>}

      {rows && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {TILES.map((t) => (
              <div key={t.key} className="rounded-2xl border p-4" style={cardStyle}>
                <span className="block text-[30px] font-black leading-none tabular-nums" style={{ color: t.n ? OUTCOME_COLOR[t.key] : 'var(--text-2)' }}>{t.n}</span>
                <span className="block text-[13px] font-bold mt-1.5" style={{ color: 'var(--text)' }}>{tileWords[t.key]}</span>
              </div>
            ))}
          </div>

          <section className="rounded-2xl border p-5" style={cardStyle} aria-label="Reasons">
            <h2 className="text-[16px] font-extrabold" style={{ color: 'var(--text)' }}>Reasons picked</h2>
            {reasons.length === 0
              ? <p className="text-[13px] mt-2" style={soft}>No member has used Cancel in this time.</p>
              : (
                <ul className="mt-3 flex flex-col gap-2">
                  {reasons.map((r) => (
                    <li key={r.reason ?? 'none'} className="grid grid-cols-[minmax(9rem,14rem)_1fr_auto] items-center gap-3 text-[13px]">
                      <span className="font-semibold truncate" style={{ color: 'var(--text)' }}>{r.words}</span>
                      <span className="h-2.5 rounded-full overflow-hidden" style={{ background: 'var(--surface-2)' }}>
                        <span className="block h-full rounded-full" style={{ width: `${Math.round((r.n / top) * 100)}%`, background: '#DC2626' }} />
                      </span>
                      <span className="tabular-nums" style={soft}>{r.n} ({r.cancelled} cancelled)</span>
                    </li>
                  ))}
                </ul>
              )}
          </section>

          <section className="rounded-2xl border p-5" style={cardStyle} aria-label="Members">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[16px] font-extrabold mr-auto" style={{ color: 'var(--text)' }}>Each member</h2>
              <label className="relative w-full sm:w-80">
                <span className="sr-only">Search</span>
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={soft} aria-hidden="true" />
                <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search email, note, reason or plan"
                  className="w-full rounded-lg border pl-8 pr-3 py-2 text-[13px] bg-transparent" style={{ borderColor: 'var(--border)', color: 'var(--text)' }} />
              </label>
            </div>
            <p className="text-[12.5px] mt-1" style={soft}>
              {q.trim() ? `${shown.length} of ${inRange.length} match.` : `${inRange.length} in this time.`}{full ? ' Only the newest 500 are read.' : ''}
            </p>
            {shown.length === 0
              ? <p className="text-[13px] mt-3" style={soft}>{q.trim() ? <>Nothing matches &ldquo;{q.trim()}&rdquo;.</> : 'Nothing in this time yet.'}</p>
              : (
                <ul className="mt-3 flex flex-col divide-y" style={{ borderColor: 'var(--border)' }}>
                  {shown.map((r) => (
                    <li key={r.id} className="py-3 flex flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-[14px] font-semibold truncate max-w-full" style={{ color: 'var(--text)' }}>{r.email || r.user_id}</span>
                        <span className="text-[11.5px] font-bold rounded-full px-2 py-0.5" style={{ background: `${OUTCOME_COLOR[r.outcome] ?? '#6B7280'}1A`, color: OUTCOME_COLOR[r.outcome] ?? 'var(--text-2)' }}>{outcomeWords(r.outcome)}</span>
                        <span className="ml-auto text-[12px]" style={soft}>{day(r.created_at)}</span>
                      </div>
                      <p className="text-[12.5px]" style={soft}>
                        {PLAN_WORDS[r.plan] ?? r.plan}{r.billing_interval ? `, ${r.billing_interval === 'year' ? 'yearly' : 'monthly'}` : ''}{r.status_at_start === 'trialing' ? ', in the free days' : ''}
                        {' \u00b7 '}{reasonWords(r.reason)}
                        {r.ends_at && isCancel(r.outcome) ? ` \u00b7 ends ${day(r.ends_at)}` : ''}
                        {r.ends_at && r.outcome === 'switched' ? ` \u00b7 Plus from ${day(r.ends_at)}` : ''}
                      </p>
                      {r.note && <p className="text-[13px] rounded-lg px-3 py-2" style={{ background: 'var(--surface-2)', color: 'var(--text)' }}>&ldquo;{r.note}&rdquo;</p>}
                    </li>
                  ))}
                </ul>
              )}
          </section>
        </>
      )}
    </div>
  )
}
