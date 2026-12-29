'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TEAM ONLY: WHERE DOES TRYBE SHOW A CREATOR'S PLACE? (Seb, 2026-12-20: "Tribe
// Daily is able to have someone search their name and ... see where you stand
// ... 4,000th or ... 125th".) One press reads, through the team member's own
// SCOUT, the addresses TRYBE's own pages ask for, and says what each answer
// holds: field names and counts, and values only from the member's own
// records (lib/trybe-rank-check). Another creator's values are never shown.
// Nothing is saved or sent to MVP's server.

import { useState } from 'react'
import { Loader2, Search } from 'lucide-react'
import { requestTrybeApi } from '@/lib/extension-frame'
import { SAMPLE_SCORE_PATH } from '@/lib/trybe-sample-score'
import { profileIdentity } from '@/lib/trybe-creator-search'
import { shapeOf, rankishFields, selfIn, readWords, rankCheckBrands, ownNumbers, ownBrands, listCarriesWho, ownBrandTable, type Shape, type OwnBrandRow } from '@/lib/trybe-rank-check'
import { rankIdentity } from '@/lib/trybe-ranking'

interface Row {
  label: string
  path: string
  words: string
  ok: boolean
  shape?: Shape
  own?: Array<{ path: string; value: string }>
  self?: string
  /** Who the answer says you are: your own TRYBE id, name and username. */
  who?: string
  /** Everything your own answer holds under some names, value by value. */
  detail?: Array<{ path: string; value: string }>
  /** Your brands: earned, TRYBE's words and commission, from your own two answers. */
  table?: OwnBrandRow[]
}

const usd = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`

const whoWords = (json: unknown) => {
  const i = rankIdentity(json)
  return i.creatorId || i.name || i.username ? `You, as this answer has you: id ${i.creatorId || 'none'}, name ${i.name || 'none'}, username ${i.username ? `@${i.username}` : 'none'}.` : 'This answer does not say who you are.'
}

export default function TrybeRankCheck({ entries }: { entries: Array<{ rank: number | null; brandId: string | null; brandName: string | null }> }) {
  const [rows, setRows] = useState<Row[]>([])
  const [busy, setBusy] = useState(false)
  const topBrands = rankCheckBrands(entries.map((e, i) => ({ rank: e.rank ?? i + 1, brandId: e.brandId, brandName: e.brandName })))

  const run = async () => {
    setBusy(true)
    setRows([])
    const out: Row[] = []
    const push = (r: Row) => { out.push(r); setRows([...out]) }
    // The member's own records: their values are theirs to see.
    const me: { ids: string[]; handles: string[] } = { ids: [], handles: [] }
    const learn = (json: unknown) => {
      const p = profileIdentity(json)
      const i = rankIdentity(json)
      for (const id of [...p.ids, i.creatorId]) if (id && !me.ids.includes(id)) me.ids.push(id)
      for (const h of [...p.handles, i.username]) if (h && !me.handles.includes(h)) me.handles.push(h)
    }
    // Who you are: the profile, and the contexts your login can act as
    // (the profile answered 404 in Seb's check, 2026-12-21).
    for (const [label, path] of [
      ['Your TRYBE profile', '/backend/api/profile'],
      ['Your TRYBE contexts', '/backend/api/contexts'],
    ] as const) {
      const r = await requestTrybeApi('GET', path)
      if (r.ok) learn(r.json)
      push({ label, path, words: readWords(r), ok: r.ok, shape: r.ok ? shapeOf(r.json) : undefined, own: r.ok ? rankishFields(r.json) : undefined, who: r.ok ? whoWords(r.json) : undefined })
    }
    let brands = topBrands
    const kept: Record<string, unknown> = {}
    for (const [label, path, keys] of [
      ['Your brand stats, last 30 days', '/backend/api/creator/v2/brands/stats?period=30d', []],
      ['Your analytics, last 30 days', '/backend/api/creator/v2/analytics?period=30d', ['metrics', 'spendSummary', 'spendShare', 'earnings', 'activeAds', 'unreportedMetrics', 'notReportedBy', 'notReportedReasons']],
      ['Your sample score', SAMPLE_SCORE_PATH, []],
    ] as const) {
      const r = await requestTrybeApi('GET', path)
      // Your own brands' leaderboards are where you may be listed.
      if (r.ok && path.includes('/analytics?')) { const mine = ownBrands(r.json); if (mine.length) brands = mine }
      if (r.ok) kept[path.includes('/analytics?') ? 'analytics' : path.includes('/stats?') ? 'stats' : 'other'] = r.json
      push({ label, path, words: readWords(r), ok: r.ok, shape: r.ok ? shapeOf(r.json) : undefined, own: r.ok ? rankishFields(r.json) : undefined, detail: r.ok && keys.length ? ownNumbers(r.json, [...keys]) : undefined })
    }
    // Your brands in one table: what you earned, TRYBE's words beside it
    // ("$10K sales \u00b7 Bonus"), and each brand's commission.
    if (kept.analytics) {
      const table = ownBrandTable(kept.analytics, kept.stats)
      push({ label: 'Your brands, last 30 days', path: 'your analytics and brand stats above', words: `${table.length} brand${table.length === 1 ? '' : 's'} you earned from`, ok: true, table })
    }
    // A brand's leaderboard holds other creators: its shape only, and where
    // the member is in it, if they are.
    for (const b of brands) {
      const path = `/backend/api/creator/v2/brands/${b.id}/leaderboard`
      const r = await requestTrybeApi('GET', path)
      const s = r.ok ? selfIn(r.json, me.ids, me.handles) : null
      // Only say you are not in it when its entries say who each creator is.
      const canTell = r.ok && listCarriesWho(r.json) && (me.ids.length > 0 || me.handles.length > 0)
      push({
        label: `${b.name} leaderboard`, path, words: readWords(r), ok: r.ok, shape: r.ok ? shapeOf(r.json) : undefined,
        own: s?.fields,
        self: !r.ok ? undefined : s ? `You are entry ${s.at} of the ${s.of} in this answer.` : canTell ? `You are not among the ${shapeOf(r.json).count} entries in this answer.` : !listCarriesWho(r.json) ? 'This leaderboard lists only names, photos and places, no TRYBE id or username, so MVP cannot tell whether you are in it.' : 'MVP does not know your TRYBE id or username, so it cannot tell whether you are in this leaderboard.',
      })
    }
    setBusy(false)
  }

  return (
    <section className="rounded-2xl border px-5 py-4 space-y-3" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
      <div>
        <p className="text-[15px] font-semibold">Team only: where does TRYBE show a creator&rsquo;s place?</p>
        <p className="text-[12px] mt-1" style={{ color: 'var(--text-soft)' }}>
          Reads, through your own SCOUT, the addresses TRYBE&rsquo;s own pages ask for: your profile, your stats, your sample score and the contexts your login can act as, and the leaderboards of the three brands you earned most from in the last 30 days (or, failing that, of brands in today&rsquo;s Top 100). It shows field names and counts, and values only from your own records, so you can see whether TRYBE gives you a place or a sales range like &ldquo;$20K+&rdquo;. Nothing is saved or sent to MVP.
        </p>
      </div>
      <button onClick={run} disabled={busy} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-semibold text-white disabled:opacity-60" style={{ background: 'rgb(var(--brand-rgb))' }}>
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
        {busy ? 'Reading TRYBE\u2026' : 'Check what TRYBE shows about creator places'}
      </button>
      {rows.length > 0 && (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.path} className="rounded-lg border px-3 py-2 text-[12px] space-y-1" style={{ borderColor: 'var(--border)' }}>
              <p><span className="font-semibold">{r.label}</span> <span style={{ color: r.ok ? '#15803d' : '#b45309' }}>{r.words}</span></p>
              <p className="font-mono text-[11px] break-all" style={{ color: 'var(--text-soft)' }}>{r.path}</p>
              {r.shape && <p className="break-words">Fields: {r.shape.topKeys.join(', ') || 'none'}</p>}
              {r.shape?.listAt && <p className="break-words">List at {r.shape.listAt}: {r.shape.count} entr{r.shape.count === 1 ? 'y' : 'ies'}{r.shape.firstFields ? `. Each has ${r.shape.firstFields}` : ''}</p>}
              {r.shape && r.shape.totals.length > 0 && <p>Counts in the answer: {r.shape.totals.map((t) => `${t.key} ${t.value}`).join(', ')}</p>}
              {r.self && <p className="font-semibold">{r.self}</p>}
              {r.who && <p className="font-semibold">{r.who}</p>}
              {r.detail && r.detail.length > 0 && <p className="break-words">Your own values: {r.detail.map((f) => `${f.path} = ${f.value}`).join(', ')}</p>}
              {r.table && r.table.length > 0 && (() => {
                const named = r.table.filter((t) => t.salesInWords != null)
                const sum = named.reduce((n, t) => n + (t.salesInWords ?? 0), 0)
                const earned = r.table.reduce((n, t) => n + (t.earned ?? 0), 0)
                return (
                  <div className="space-y-1">
                    <p>Earned in all: <span className="font-semibold tabular-nums">{usd(earned)}</span>. TRYBE&rsquo;s own words name sales for {named.length} of {r.table.length} brands{named.length ? <>, adding up to <span className="font-semibold tabular-nums">{usd(sum)}</span> as TRYBE rounds them</> : ''}.</p>
                    <div className="overflow-x-auto">
                      <table className="w-full text-[12px]">
                        <thead><tr className="text-left" style={{ color: 'var(--text-soft)' }}><th className="pr-3 font-semibold">Brand</th><th className="pr-3 font-semibold text-right">Earned</th><th className="pr-3 font-semibold">TRYBE&rsquo;s words</th><th className="font-semibold text-right">Commission</th></tr></thead>
                        <tbody>
                          {r.table.map((t) => (
                            <tr key={t.id} className="border-t" style={{ borderColor: 'var(--border)' }}>
                              <td className="pr-3 py-0.5">{t.name}</td>
                              <td className="pr-3 py-0.5 text-right tabular-nums">{t.earned != null ? usd(t.earned) : 'not sent'}</td>
                              <td className="pr-3 py-0.5">{t.words || 'none'}</td>
                              <td className="py-0.5 text-right tabular-nums">{t.commission != null ? `${t.commission}%` : 'none'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )
              })()}
              {r.own && <p className="break-words">{r.own.length ? `Place or sales range fields in your own record: ${r.own.map((f) => `${f.path} = ${f.value}`).join(', ')}` : 'No place or sales range field in your own record.'}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
