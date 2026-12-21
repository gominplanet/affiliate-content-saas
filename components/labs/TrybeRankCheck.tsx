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
import { shapeOf, rankishFields, selfIn, readWords, rankCheckBrands, ownNumbers, ownBrands, type Shape } from '@/lib/trybe-rank-check'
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
}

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
    for (const [label, path, keys] of [
      ['Your brand stats, last 30 days', '/backend/api/creator/v2/brands/stats?period=30d', ['brandStats']],
      ['Your analytics, last 30 days', '/backend/api/creator/v2/analytics?period=30d', ['metrics', 'spendSummary', 'spendShare', 'earnings', 'activeAds', 'metricTooltips', 'unreportedMetrics', 'earningsByBrand']],
      ['Your sample score', SAMPLE_SCORE_PATH, []],
    ] as const) {
      const r = await requestTrybeApi('GET', path)
      // Your own brands' leaderboards are where you may be listed.
      if (r.ok && path.includes('/analytics?')) { const mine = ownBrands(r.json); if (mine.length) brands = mine }
      push({ label, path, words: readWords(r), ok: r.ok, shape: r.ok ? shapeOf(r.json) : undefined, own: r.ok ? rankishFields(r.json) : undefined, detail: r.ok && keys.length ? ownNumbers(r.json, [...keys]) : undefined })
    }
    // A brand's leaderboard holds other creators: its shape only, and where
    // the member is in it, if they are.
    for (const b of brands) {
      const path = `/backend/api/creator/v2/brands/${b.id}/leaderboard`
      const r = await requestTrybeApi('GET', path)
      const s = r.ok ? selfIn(r.json, me.ids, me.handles) : null
      push({
        label: `${b.name} leaderboard`, path, words: readWords(r), ok: r.ok, shape: r.ok ? shapeOf(r.json) : undefined,
        own: s?.fields,
        self: !r.ok ? undefined : s ? `You are entry ${s.at} of the ${s.of} in this answer.` : `You are not among the ${shapeOf(r.json).count} entries in this answer.`,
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
      <button onClick={run} disabled={busy} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-semibold text-white disabled:opacity-60" style={{ background: '#7c3aed' }}>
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
              {r.own && <p className="break-words">{r.own.length ? `Place or sales range fields in your own record: ${r.own.map((f) => `${f.path} = ${f.value}`).join(', ')}` : 'No place or sales range field in your own record.'}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
