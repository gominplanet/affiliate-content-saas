'use client'

// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE VIDEOS TO MAKE, EVERY HOOK AND BODY READ AS ONE SCRIPT FIRST (the KB01
// rule, lib/shoot-sheet; Seb, 2026-11-28). Each hook's kind (it points at a
// thing, it promises information, or it stands alone), every hook and body
// pair with whether it works and why, a bridge line to record for a pair that
// does not, and the planned videos: every hook, body and CTA used, no two
// alike, never a pair that does not work. The Make step makes this plan.

import { useState } from 'react'
import { Loader2, AlertTriangle, Check, X, ListChecks, RefreshCw } from 'lucide-react'
import { proposeMixes, readKeptCheck, planWords, type HookKind } from '@/lib/shoot-sheet'
import type { BuilderProject } from '@/components/labs/TrybeStudioScripts'
import { isDropped, DROPPED_WORDS, savedSince, fetchFresh } from '@/lib/dropped'

const ACCENT = 'var(--accent)'
const GREEN = '#16A34A'
const RED = '#DC2626'
const AMBER = '#B45309'
const soft = { color: 'var(--text-3)' }
const btn = 'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-semibold disabled:opacity-50'
const KIND: Record<HookKind, { label: string; says: string }> = {
  points: { label: 'Points at it', says: 'Paid off by showing the product on "this".' },
  promises: { label: 'Promises information', says: 'The body has to answer it in words, right after.' },
  plain: { label: 'Stands alone', says: 'The body carries on its thought.' },
}

export default function StudioPlan({ project, onProject }: { project: BuilderProject; onProject: (p: BuilderProject) => void }) {
  const s = project.scripts
  const check = readKeptCheck(project.options?.pairs, s)
  const kept = (project.options?.plan ?? null) as { count?: number } | null
  const [count, setCount] = useState<number>(kept?.count || 0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  if (!s) return null
  const plan = check ? proposeMixes(s, check, count || kept?.count || 0) : null
  const say = (id: string) => [...s.hooks.map((h) => [h.id, h.say]), ...s.bodies.map((b) => [b.id, b.lines[0]?.say || '']), ...s.ctas.map((c) => [c.id, c.say])].find((x) => x[0] === id)?.[1] || ''

  async function run(o: { count?: number; again?: boolean }) {
    setBusy(true); setErr(null)
    const since = project.updatedAt
    try {
      const r = await fetchFresh('/api/labs/trybe-studio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'mix_plan', projectId: project.id, ...o }), signal: AbortSignal.timeout(200_000) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || `MVP answered ${r.status}`)
      const p = j.project as BuilderProject
      setCount(((p.options?.plan ?? null) as { count?: number } | null)?.count || 0)
      onProject(p)
    } catch (e) {
      // NO ANSWER (lib/dropped): MVP may still be checking them; the plan it saves is picked up.
      if (e instanceof Error && isDropped(e.message)) {
        setErr('The connection dropped. MVP is probably still checking them: looking for what it saves...')
        const p = await savedSince<BuilderProject>({ brandId: project.brandId, product: project.product, since })
        if (p?.options?.plan) { setErr(null); setCount(((p.options.plan ?? null) as { count?: number } | null)?.count || 0); onProject(p); return }
        setErr(DROPPED_WORDS); return
      }
      setErr(e instanceof Error ? (e.name === 'TimeoutError' ? 'No answer in three minutes. Try again.' : e.message) : 'No answer')
    } finally { setBusy(false) }
  }

  return (
    <div className="rounded-2xl border p-4 space-y-3" style={{ borderColor: 'var(--border)' }} aria-label="The videos to make">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-[16rem]">
          <p className="text-[14px] font-bold inline-flex items-center gap-1.5"><ListChecks size={15} style={{ color: ACCENT }} /> The videos to make</p>
          <p className="text-[12.5px]" style={soft}>Before anything is made, MVP reads every hook followed by every body as one script, the way a viewer hears it. A hook that promises information has to be answered in words right after it, and a pair that never pays it off is not made.</p>
        </div>
        {!check
          ? <button onClick={() => void run({})} disabled={busy} className={btn} style={{ background: ACCENT, color: '#fff' }}>{busy ? <Loader2 size={14} className="animate-spin" /> : <ListChecks size={14} />} Check the hooks and plan the videos</button>
          : <button onClick={() => void run({ again: true, count: count || undefined })} disabled={busy} className={btn} style={{ border: '1px solid var(--border)', color: 'var(--text)' }}>{busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Check again</button>}
      </div>
      {busy && <p className="text-[12.5px]" style={soft}>Reading every hook and body pair. Usually under a minute.</p>}
      {err && <p className="text-[12.5px] inline-flex items-start gap-1.5" style={{ color: RED }}><AlertTriangle size={13} className="mt-0.5 shrink-0" /> {err}</p>}

      {check && plan && (
        <>
          <div className="grid sm:grid-cols-2 gap-2">
            {check.hooks.map((h) => (
              <div key={h.id} className="rounded-xl border p-2.5" style={{ borderColor: 'var(--border)' }}>
                <p className="text-[12px] font-bold"><span style={{ color: ACCENT }}>{h.id}</span> <span className="rounded-full px-2 py-0.5 text-[11px]" style={{ background: h.kind === 'promises' ? 'rgba(180,83,9,0.12)' : 'rgb(var(--brand-rgb) / 0.10)', color: h.kind === 'promises' ? AMBER : ACCENT }}>{KIND[h.kind].label}</span></p>
                <p className="text-[12.5px] mt-0.5">&ldquo;{say(h.id)}&rdquo;</p>
                <p className="text-[11.5px] mt-0.5" style={soft}>{h.why || KIND[h.kind].says}</p>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="text-[12.5px] border-collapse">
              <thead><tr><th className="p-1.5" />{s.bodies.map((b) => <th key={b.id} className="p-1.5 text-left font-bold" style={{ color: ACCENT }}>{b.id}</th>)}</tr></thead>
              <tbody>
                {s.hooks.map((h) => (
                  <tr key={h.id}>
                    <th className="p-1.5 text-left font-bold" style={{ color: ACCENT }}>{h.id}</th>
                    {s.bodies.map((b) => {
                      const p = check.pairs.find((x) => x.hook === h.id && x.body === b.id)
                      return (
                        <td key={b.id} className="p-1.5 align-top max-w-[16rem]" title={p?.why || ''}>
                          <span className="inline-flex items-center gap-1 font-semibold" style={{ color: p?.ok === false ? RED : p?.ok ? GREEN : AMBER }}>{p?.ok === false ? <X size={13} /> : <Check size={13} />} {p?.ok === false ? 'Does not work' : p?.ok ? 'Works' : 'Not checked'}</span>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {plan.rejected.length > 0 && (
            <ul className="space-y-1.5">
              {plan.rejected.map((p) => (
                <li key={`${p.hook}+${p.body}`} className="rounded-xl p-2.5 text-[12.5px]" style={{ background: 'rgba(220,38,38,0.06)' }}>
                  <p><b>{p.hook} with {p.body} is not made.</b> {p.why}</p>
                  {p.bridge && <p className="mt-0.5" style={soft}>A bridge line that would answer {p.hook}: <span style={{ color: 'var(--text)' }}>&ldquo;{p.bridge}&rdquo;</span> Until it is recorded and added, this pair is left out.</p>}
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <label className="text-[13px] font-semibold inline-flex items-center gap-1.5">Videos
              <select value={count || plan.mixes.length} onChange={(e) => { const n = Number(e.target.value); setCount(n); void run({ count: n }) }} disabled={busy} className="rounded-lg border bg-transparent px-2 py-1" style={{ borderColor: 'var(--border)' }}>
                {Array.from({ length: Math.max(1, plan.most) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <span className="text-[12.5px]" style={soft}>{planWords(plan, check)}</span>
          </div>
          <ol className="space-y-1">
            {plan.mixes.map((m) => (
              <li key={m.id} className="text-[12.5px]"><b>{m.id}</b>: {m.hook} &rarr; {m.body}{m.cta ? ` → ${m.cta}` : ''} <span style={soft}>&ldquo;{say(m.hook)}&rdquo; then &ldquo;{say(m.body).slice(0, 70)}{say(m.body).length > 70 ? '...' : ''}&rdquo;</span></li>
            ))}
          </ol>
          <p className="text-[12px]" style={soft}>The Make step makes these videos, once each line is recorded.</p>
        </>
      )}
    </div>
  )
}
