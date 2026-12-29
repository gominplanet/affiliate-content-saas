'use client'

// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// FROM SCRIPT WRITER (Seb, 2026-12-02: "whatever MVP creates as far as
// scripts on the scriptwriter side, it should also be available and show up
// and pop up in the Video Builder if they want to go back to that, so it's
// not lost"). The sets Script writer kept for this brand, the same product
// first; the creator ticks the videos to use (up to 5) and they become the
// set's hooks, bodies, CTAs and B-roll (lib/studio-scripts ideasToScripts),
// checked against the brand's rules like any script. On the computer's
// Video Builder and on the phone.

import { useEffect, useState } from 'react'
import { Loader2, AlertTriangle, ScrollText, Check } from 'lucide-react'
import type { ModularScripts } from '@/lib/studio-scripts'

const ACCENT = 'var(--accent)'
const AMBER = '#B45309'
const MAX = 5

export interface WriterSet { id: string; product: string | null; at: string; same: boolean; videos: Array<{ i: number; angle: string; hook: string }> }

async function post(body: Record<string, unknown>, ms = 30_000) {
  const r = await fetch('/api/labs/trybe-studio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) })
  const d = await r.json().catch(() => ({}))
  return { ok: r.ok, status: r.status, d: d as Record<string, unknown> }
}

export default function StudioFromWriter<P extends { scripts: ModularScripts | null }>({ projectId, brandName, product, videoType, onProject, big = false, hideEmpty = false }: {
  projectId: string
  brandName: string
  product: string
  videoType?: 'talking' | 'voiceover'
  onProject: (p: P) => void
  /** The phone's sizes. */
  big?: boolean
  /** Say nothing when Script writer has no sets for this brand. */
  hideEmpty?: boolean
}) {
  const [sets, setSets] = useState<WriterSet[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [picks, setPicks] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)

  useEffect(() => {
    post({ action: 'writer_sets', projectId }).then(({ ok, status, d }) => {
      if (!ok) { setErr(String(d.error || `MVP answered ${status}`)); return }
      const list = Array.isArray(d.sets) ? d.sets as WriterSet[] : []
      setSets(list)
      if (list[0]) { setOpen(list[0].id); setPicks(list[0].videos.slice(0, MAX).map((v) => v.i)) }
    }).catch((e) => setErr(e instanceof Error ? e.message : 'no answer'))
  }, [projectId])

  async function take(set: WriterSet) {
    if (!picks.length || busy) return
    setBusy(true); setErr(null); setSaid(null)
    try {
      const r = await post({ action: 'scripts_import', projectId, ideaId: set.id, picks, ...(videoType ? { videoType } : {}) })
      const p = r.d.project as P | undefined
      if (!r.ok || !p) throw new Error(String(r.d.error || `MVP answered ${r.status}`))
      const n = r.d.parts as { hooks: number; bodies: number; ctas: number } | undefined
      setSaid(n ? `Taken in: ${n.hooks} hook${n.hooks === 1 ? '' : 's'}, ${n.bodies} bod${n.bodies === 1 ? 'y' : 'ies'}, ${n.ctas} CTA${n.ctas === 1 ? '' : 's'}.` : 'Taken in.')
      onProject(p)
    } catch (e) { setErr(e instanceof Error ? e.message : 'Not taken in. Try again.') } finally { setBusy(false) }
  }

  const t = big ? { head: 'text-[16px]', body: 'text-[14px]', small: 'text-[13px]', btn: 'min-h-[48px] text-[15px] px-4' } : { head: 'text-[14px]', body: 'text-[13px]', small: 'text-[12px]', btn: 'min-h-[36px] text-[13px] px-3' }
  if (!sets && !err) return big || hideEmpty ? null : <p className={`${t.body} inline-flex items-center gap-1.5`} style={{ color: 'var(--text-soft)' }}><Loader2 size={13} className="animate-spin" /> Looking for scripts you wrote in Script writer...</p>
  if (err && !sets) return <p className={`${t.body} inline-flex items-start gap-1.5`} style={{ color: AMBER }}><AlertTriangle size={13} className="mt-0.5 shrink-0" /> MVP could not read your Script writer scripts: {err}</p>
  if (!sets?.length) return hideEmpty ? null : <p className={t.body} style={{ color: 'var(--text-soft)' }}>No scripts from Script writer for {brandName} yet. Scripts you write there show here, ready to take in.</p>

  return (
    <div className="rounded-xl p-3 grid gap-2.5" style={{ background: 'rgb(var(--brand-rgb) / 0.05)', border: '1px solid rgb(var(--brand-rgb) / 0.2)' }} aria-label="From Script writer">
      <p className={`${t.head} font-semibold inline-flex items-center gap-1.5`}><ScrollText size={big ? 17 : 15} style={{ color: ACCENT }} /> From Script writer</p>
      <p className={t.small} style={{ color: 'var(--text-soft)' }}>Scripts you wrote for {brandName}. Tick up to {MAX} videos: each one&rsquo;s hook, body and CTA become this set&rsquo;s, with its B-roll, checked against the brand&rsquo;s rules. It replaces the set&rsquo;s script.</p>
      {sets.slice(0, 6).map((s) => {
        const on = open === s.id
        return (
          <div key={s.id} className="rounded-xl border" style={{ borderColor: on ? ACCENT : 'var(--border)', background: 'var(--surface)' }}>
            <button onClick={() => { setOpen(on ? null : s.id); if (!on) setPicks(s.videos.slice(0, MAX).map((v) => v.i)) }} className={`w-full text-left px-3 py-2.5 ${t.body}`} aria-expanded={on}>
              <b>{s.product || product}</b>{s.same ? <span className="ml-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: 'rgb(var(--brand-rgb) / 0.12)', color: ACCENT }}>this product</span> : null}
              <span className="block" style={{ color: 'var(--text-soft)' }}>{s.videos.length} video{s.videos.length === 1 ? '' : 's'} · written {new Date(s.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
            </button>
            {on && (
              <div className="px-3 pb-3 grid gap-1.5">
                {s.videos.map((v) => {
                  const ticked = picks.includes(v.i)
                  return (
                    <label key={v.i} className={`flex items-start gap-2 ${t.body} cursor-pointer`}>
                      <input type="checkbox" checked={ticked} disabled={!ticked && picks.length >= MAX} onChange={() => setPicks((p) => (ticked ? p.filter((x) => x !== v.i) : [...p, v.i].slice(0, MAX)))} className="mt-0.5" style={{ accentColor: 'var(--accent)' }} />
                      <span>{v.angle ? <b>{v.angle}: </b> : null}{v.hook}</span>
                    </label>
                  )
                })}
                <button onClick={() => void take(s)} disabled={busy || !picks.length} className={`mt-1 rounded-xl font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 ${t.btn}`} style={{ background: ACCENT, color: '#fff' }}>
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Use these {picks.length} in this set
                </button>
              </div>
            )}
          </div>
        )
      })}
      {said && <p className={`${t.body} inline-flex items-center gap-1.5`}><Check size={14} style={{ color: '#16A34A' }} /> {said}</p>}
      {err && <p className={`${t.body} inline-flex items-start gap-1.5`} style={{ color: AMBER }}><AlertTriangle size={13} className="mt-0.5 shrink-0" /> {err}</p>}
    </div>
  )
}
