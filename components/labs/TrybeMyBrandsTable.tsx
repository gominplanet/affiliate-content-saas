'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// MY BRANDS AT A GLANCE (the mockup Seb approved, 2026-12-21: "yes build as
// shown"): one row a brand with what it paid, sent, approved, the approval
// rate, pay per approved video and its share of your earnings, and what MVP
// says, for the last 7 days, 30 days or all time. All time is the read My
// brands already made; 7 and 30 days are read from TRYBE when chosen. A
// figure TRYBE did not give says "not read", never 0.

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { requestTrybeApi } from '@/lib/extension-frame'
import { readBrandStats, approvalRate, type MyBrand, type Verdict } from '@/lib/trybe-mybrands'
import { brandShares } from '@/lib/trybe-home-top'
import { BrandName } from '@/components/labs/trybe-dossier-context'

type Win = '7d' | '30d' | 'all'
const WIN_WORDS: Record<Win, string> = { '7d': '7 days', '30d': '30 days', all: 'All time' }
const NA = 'not read'
const usd = (n: number | null) => (n == null ? NA : `$${n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`)
const cnt = (n: number | null) => (n == null ? NA : n.toLocaleString('en-US'))
const GREEN = '#16A34A'
const RED = '#DC2626'
const SAYS: Record<Verdict, { label: string; color: string; bg: string }> = {
  focus: { label: 'Focus', color: GREEN, bg: 'rgba(22,163,74,0.12)' },
  keep: { label: 'Keep', color: 'var(--text-2, var(--text-soft))', bg: 'var(--surface-2, rgba(0,0,0,0.05))' },
  early: { label: 'Too early', color: 'var(--text-2, var(--text-soft))', bg: 'var(--surface-2, rgba(0,0,0,0.05))' },
  drop: { label: 'Drop', color: RED, bg: 'rgba(220,38,38,0.10)' },
}
// A window read from TRYBE is kept while the page is open, until Read again.
const kept = new Map<Win, { list: MyBrand[]; at: number }>()

export default function TrybeMyBrandsTable({ allTime, verdictOf, again = 0 }: { allTime: MyBrand[]; verdictOf: Record<string, Verdict>; again?: number }) {
  const [win, setWin] = useState<Win>('all')
  const [rows, setRows] = useState<Partial<Record<Win, { list: MyBrand[]; at: number }>>>({})
  const [busy, setBusy] = useState<Partial<Record<Win, boolean>>>({})
  const [err, setErr] = useState<Partial<Record<Win, string>>>({})
  // My brands' Read again: the 7 and 30 day windows are read afresh too.
  useEffect(() => {
    if (!again) return
    kept.clear(); setRows({}); setErr({})
    setWin((w) => { if (w !== 'all') void read(w); return w })
  }, [again]) // eslint-disable-line react-hooks/exhaustive-deps

  // Each window is read on its own, so pressing 30 days while 7 days is
  // still reading reads 30 days too, never a spinner that stays.
  async function read(w: Win) {
    if (w === 'all') return
    setBusy((b) => ({ ...b, [w]: true })); setErr((e) => ({ ...e, [w]: undefined }))
    try {
      const r = await requestTrybeApi('GET', `/backend/api/creator/v2/brands/stats?period=${w}`)
      if (!r.ok) throw new Error(r.error || `TRYBE answered ${r.status}`)
      const got = { list: readBrandStats(r.json), at: Date.now() }
      kept.set(w, got)
      setRows((x) => ({ ...x, [w]: got }))
    } catch (e) { setErr((x) => ({ ...x, [w]: e instanceof Error ? e.message : 'SCOUT did not answer' })) } finally { setBusy((b) => ({ ...b, [w]: false })) }
  }
  const choose = (w: Win) => {
    setWin(w)
    if (w === 'all' || rows[w] || busy[w]) return
    const k = kept.get(w)
    if (k) { setRows((r) => ({ ...r, [w]: k })); return }
    void read(w)
  }

  const list = win === 'all' ? allTime : rows[win]?.list || null
  const shown = list ? brandShares(list.map((b) => ({ ...b, earned: b.earnings })))
    .filter((b) => win === 'all' || (b.submitted ?? 0) > 0 || (b.earnings ?? 0) > 0)
    .sort((a, b) => (b.earnings ?? -1) - (a.earnings ?? -1) || (b.approved ?? 0) - (a.approved ?? 0)) : null
  const th = 'px-4 py-2 text-[12px] font-normal whitespace-nowrap'
  const td = 'px-4 h-11 text-[13px] whitespace-nowrap'

  return (
    <section className="rounded-2xl border" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} aria-label="Your brands at a glance">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 pb-3">
        <div>
          <p className="text-[16px] font-semibold">Your brands at a glance</p>
          <p className="text-[12px] mt-0.5" style={{ color: 'var(--text-soft)' }}>From your TRYBE through SCOUT{win !== 'all' && rows[win] ? `, read at ${new Date(rows[win]!.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}. MVP says goes by all time.</p>
        </div>
        <div className="inline-flex rounded-lg p-0.5" role="group" aria-label="Window" style={{ background: 'var(--surface-2, rgba(0,0,0,0.05))' }}>
          {(['7d', '30d', 'all'] as Win[]).map((w) => (
            <button key={w} type="button" onClick={() => choose(w)} aria-pressed={win === w} className="rounded-md px-3 min-h-[36px] text-[12px] font-medium"
              style={win === w ? { background: 'var(--surface)', color: 'var(--text)', boxShadow: 'inset 0 0 0 1px var(--border)' } : { color: 'var(--text-soft)' }}>
              {busy[w] ? <Loader2 size={12} className="animate-spin inline" /> : WIN_WORDS[w]}
            </button>
          ))}
        </div>
      </div>
      {err[win] ? <p className="px-4 pb-4 text-[13px]" style={{ color: RED }}>MVP could not read the last {WIN_WORDS[win]} from TRYBE: {err[win]}. Press {WIN_WORDS[win]} again to try.</p>
        : !shown ? <p className="px-4 pb-4 text-[13px] inline-flex items-center gap-1.5" style={{ color: 'var(--text-soft)' }}><Loader2 size={13} className="animate-spin" /> Reading the last {WIN_WORDS[win]} from TRYBE&hellip;</p>
        : shown.length === 0 ? <p className="px-4 pb-4 text-[13px]" style={{ color: 'var(--text-soft)' }}>No brand paid you or got a video from you in the last {WIN_WORDS[win]}.</p>
        : (
          <div className="overflow-x-auto">
            <table className="w-full text-left" style={{ fontVariantNumeric: 'tabular-nums' }}>
              <thead>
                <tr style={{ color: 'var(--text-soft)', borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)' }}>
                  <th className={th}>Brand</th>
                  <th className={`${th} text-right`}>Earned</th>
                  <th className={`${th} text-right`}>Sent</th>
                  <th className={`${th} text-right`}>Approved</th>
                  <th className={`${th} text-right`}>Approval rate</th>
                  <th className={`${th} text-right`}>Pay per approved video</th>
                  <th className={th}>Share of your earnings</th>
                  <th className={th}>MVP says</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((b, i) => {
                  const r = approvalRate(b)
                  const says = verdictOf[b.id]
                  return (
                    <tr key={b.id} style={{ borderTop: i ? '1px solid var(--border)' : undefined }}>
                      <td className={`${td} font-medium max-w-[220px] truncate`}><BrandName id={b.id} name={b.name} /></td>
                      <td className={`${td} text-right`}>{usd(b.earnings)}</td>
                      <td className={`${td} text-right`}>{cnt(b.submitted)}</td>
                      <td className={`${td} text-right`}>{cnt(b.approved)}</td>
                      <td className={`${td} text-right`} title={r.exact ? 'Of the videos the brand decided' : 'Of the videos sent, some may still be in review'}>{r.rate == null ? NA : `${Math.round(r.rate * 100)}%${r.exact ? '' : ' of sent'}`}</td>
                      <td className={`${td} text-right`}>{b.perVideo == null ? (b.approved === 0 ? 'none approved' : NA) : usd(Math.round(b.perVideo * 100) / 100)}</td>
                      <td className={td}>
                        {b.share == null || b.share === 0 ? <span style={{ color: 'var(--text-soft)' }}>{b.earnings === 0 || b.share === 0 ? '0%' : NA}</span> : (
                          <span className="inline-flex items-center gap-2">
                            <span className="w-24 h-1 rounded-full overflow-hidden" style={{ background: 'var(--surface-2, rgba(0,0,0,0.06))' }} aria-hidden="true"><span className="block h-full rounded-full" style={{ width: `${Math.max(2, b.share * 100)}%`, background: i === 0 ? 'var(--accent)' : 'var(--text-3, #71717A)' }} /></span>
                            {b.share >= 0.001 ? `${Math.round(b.share * 1000) / 10}%` : 'under 0.1%'}
                          </span>
                        )}
                      </td>
                      <td className={td}>{says ? <span className="inline-flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full" style={{ background: SAYS[says].color }} aria-hidden="true" />{SAYS[says].label}</span> : <span style={{ color: 'var(--text-soft)' }}>not judged</span>}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
    </section>
  )
}
