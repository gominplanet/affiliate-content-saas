'use client'

// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// CURRENT EDITS (lib/current-edits; Seb, 2026-12-02: "why would I have to
// click on Video Builder and then the brand and then the product all over
// again if I've already done that on the phone? So maybe like a continuation
// of what the phone was doing ... a submenu says current edits, maybe with a
// little notification number"). Under Videos: every set with something from
// the phone the computer has not used yet, each one press from its Make step.

import { useCallback, useEffect, useState } from 'react'
import { Loader2, AlertTriangle, Smartphone, Wand2, Video, Mic, RefreshCw, ScrollText } from 'lucide-react'
import { editWords, editWhen, type EditSet } from '@/lib/current-edits'

const ACCENT = 'var(--accent)'
const AMBER = '#B45309'
const soft = { color: 'var(--text-3)' }

export default function TrybeCurrentEdits({ onOpen, onBuilder, onCount }: {
  /** Open the Video Builder at this set's Make step. */
  onOpen: (e: EditSet) => void
  /** The Video Builder from the start. */
  onBuilder: () => void
  /** How many sets wait, for the menu's number. */
  onCount?: (n: number) => void
}) {
  const [edits, setEdits] = useState<EditSet[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setBusy(true); setErr(null)
    try {
      const r = await fetch('/api/labs/trybe-studio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'current_edits' }), signal: AbortSignal.timeout(30_000) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || `MVP answered ${r.status}`)
      const list = Array.isArray(j.edits) ? j.edits as EditSet[] : []
      setEdits(list); onCount?.(list.length)
    } catch (e) { setErr(e instanceof Error ? (e.name === 'TimeoutError' ? 'MVP took too long to answer' : e.message) : 'No answer') } finally { setBusy(false) }
  }, [onCount])
  useEffect(() => { void load() }, [load])

  return (
    <section className="rounded-2xl border p-5 space-y-4" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} aria-label="Current edits">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-[16rem]">
          <h2 className="text-[20px] font-semibold inline-flex items-center gap-2"><Smartphone size={19} style={{ color: ACCENT }} /> Current edits</h2>
          <p className="text-[13px]" style={soft}>What you filmed on your phone and sent to MVP, set by set. Pick one to go straight to making its videos: the brand and product are already chosen.</p>
        </div>
        <button data-tour="ced-check" onClick={() => void load()} disabled={busy} className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[13px] font-semibold disabled:opacity-50" style={{ borderColor: 'var(--border)' }}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Check again
        </button>
      </div>

      {!edits && !err && <p className="text-[13px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={14} className="animate-spin" /> Looking for what your phone sent...</p>}
      {err && <p className="text-[13px] inline-flex items-start gap-1.5" style={{ color: AMBER }}><AlertTriangle size={15} className="mt-0.5 shrink-0" /> MVP could not read what your phone sent: {err}. Press Check again.</p>}
      {edits && edits.length === 0 && (
        <div data-tour="ced-empty" className="rounded-xl p-4" style={{ background: 'rgb(var(--brand-rgb) / 0.05)' }}>
          <p className="text-[14px] font-semibold">Nothing from your phone is waiting.</p>
          <p className="text-[13px] mt-1" style={soft}>Takes and B-roll you film on the phone show here as soon as they are sent, ready to make into videos. What you already put into videos is not listed again.</p>
          <button onClick={onBuilder} className="mt-3 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[14px] font-semibold" style={{ background: ACCENT, color: '#fff' }}><Wand2 size={15} /> Open the Video Builder</button>
        </div>
      )}
      {edits && edits.length > 0 && (
        <ul data-tour="ced-list" className="grid gap-3">
          {edits.map((e) => (
            <li key={e.projectId} className="rounded-xl border p-4 flex flex-wrap items-center gap-4" style={{ borderColor: 'var(--border)' }}>
              <div className="flex-1 min-w-[16rem]">
                <p className="text-[16px] font-semibold">{e.brandName}<span className="font-normal" style={soft}> · </span>{e.product}</p>
                <p className="text-[13px] mt-0.5">{editWords(e)}.</p>
                <p className="text-[13px] mt-1 flex flex-wrap items-center gap-x-3 gap-y-1" style={soft}>
                  <span className="inline-flex items-center gap-1">{e.videoType === 'voiceover' ? <Mic size={13} /> : <Video size={13} />} {e.videoType === 'voiceover' ? 'Voiceover' : 'Talking to camera'}</span>
                  <span className="inline-flex items-center gap-1"><ScrollText size={13} /> {e.hasScript ? 'With its script' : 'No script'}</span>
                  <span>{editWhen(e)}</span>
                </p>
              </div>
              <button onClick={() => onOpen(e)} className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-[14px] font-semibold" style={{ background: ACCENT, color: '#fff' }}>
                <Wand2 size={15} /> Make the videos
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
