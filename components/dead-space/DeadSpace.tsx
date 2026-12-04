'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// DEAD SPACE (Seb, 2026-11-29: "someone uploads a talking head of literally
// word vomit, and MVP cuts all the dead space, all the mistakes. If someone
// goes over the same line, it'll take the last proper line instead of
// multiple of the same line ... and produce a proper talking head video out
// of it"). The review editor's engine with a talking head's own rules
// (lib/review-edit-plan DEADSPACE_SYSTEM): a line said again keeps its last
// proper take, restarts, mistakes, filler and chatter go, every pause over
// 0.3 seconds is cut, and the cuts blend smooth. Made in the shape filmed.
//
// WHAT FAILURE LOOKS LIKE: a take still being read or made says where it
// is; one that failed says why in red; a finished video says what was taken
// out and lists every cut with its reason, so nothing reads as done, or as
// cleaned, when it is not.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, AlertTriangle, Download, Film, UploadCloud, HardDrive, RotateCcw, Scissors } from 'lucide-react'
import ComputerBatch from '@/components/review-editor/ComputerBatch'
import DriveBatch from '@/components/review-editor/DriveBatch'
import type { DriveState } from '@/components/review-editor/drive-picker'
import { DEFAULT_SETTINGS, cleanSettings, deadSpaceReport, type EditSettings } from '@/lib/review-edit'

const ACCENT = 'var(--accent)'
const GREEN = '#16A34A'
const AMBER = '#B45309'
const RED = '#DC2626'
const soft = { color: 'var(--text-3)' }
const btn = 'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-semibold disabled:opacity-50'
const btnSoft = { border: '1px solid var(--border)', color: 'var(--text)' }

/** One Dead Space video, as the editor lists it (app/api/review-edit view). */
interface DeadEdit {
  id: string; name: string | null; status: string; note: string | null; madeAt: string | null
  outputs: Record<string, { url: string; seconds: number }> | null
  review: { duration: number; width: number; height: number } | null
  cuts: Array<{ k: number; kind: string; why: string; restored: boolean; at: string; text: string }>
}
interface Allowance { used: number; limit: number | null; left: number | null; resetLabel: string; introNote: string | null }

const KIND_SAYS: Record<string, string> = { restart: 'Retake', repeat: 'Said again', mistake: 'Mistake', chatter: 'Not for the viewer' }

/** Where a video stands, in words, and its colour. Pure. */
function stage(e: DeadEdit): { word: string; tone: 'ok' | 'bad' | 'wait' } {
  if (e.status === 'failed') return { word: 'Not made', tone: 'bad' }
  if (e.status === 'done') return { word: 'Cleaned up', tone: 'ok' }
  return { word: e.status === 'making' ? 'Being made' : e.status === 'ready_to_make' ? 'Waiting its turn' : 'Being read', tone: 'wait' }
}
const TONE = { ok: GREEN, bad: RED, wait: 'var(--text-3)' } as const
const outOf = (e: DeadEdit) => (e.outputs ? Object.values(e.outputs)[0] ?? null : null)

function Switch({ on, set, label, hint }: { on: boolean; set: (v: boolean) => void; label: string; hint: string }) {
  return (
    <label className="flex items-start gap-2.5 rounded-xl border px-3 py-2.5 cursor-pointer" style={{ borderColor: on ? ACCENT : 'var(--border)' }}>
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="mt-0.5 accent-[var(--accent)]" />
      <span><span className="block text-[13.5px] font-semibold">{label}</span><span className="block text-[12px]" style={soft}>{hint}</span></span>
    </label>
  )
}

export default function DeadSpace() {
  const [edits, setEdits] = useState<DeadEdit[] | null>(null)
  const [allowance, setAllowance] = useState<Allowance | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [from, setFrom] = useState<'computer' | 'drive' | null>(null)
  const [drive, setDrive] = useState<DriveState | null>(null)
  // Dead Space's own choices: no logo, no title, no B-roll; captions off unless asked.
  const [captions, setCaptions] = useState(false)
  const [zooms, setZooms] = useState(true)
  const [smooth, setSmooth] = useState(true)

  const settings: EditSettings = useMemo(() => cleanSettings({
    ...DEFAULT_SETTINGS, kind: 'deadspace', logo: null, broll: false, color: false, captions, zooms, smoothCuts: smooth,
    title: { ...DEFAULT_SETTINGS.title, on: false, text: '' }, pictures: [], callouts: [],
  }), [captions, zooms, smooth])

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/review-edit?kind=deadspace', { cache: 'no-store', signal: AbortSignal.timeout(60_000) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) { setErr(d.error || 'Your Dead Space videos could not be read.'); return }
      setErr(null)
      setEdits((d.edits || []) as DeadEdit[])
      if (d.allowance) setAllowance(d.allowance)
    } catch { setErr('Your Dead Space videos could not be read. Check your connection.') }
  }, [])
  useEffect(() => { void load() }, [load])
  // Videos still being read or made: looked at again every 20 seconds.
  const busy = (edits ?? []).some((e) => e.status !== 'done' && e.status !== 'failed')
  useEffect(() => {
    if (!busy) return
    const t = setInterval(() => { void load() }, 20_000)
    return () => clearInterval(t)
  }, [busy, load])

  const loadDrive = useCallback(async (): Promise<DriveState | null> => {
    try {
      const r = await fetch('/api/review-edit/drive', { cache: 'no-store', signal: AbortSignal.timeout(30_000) })
      const d = await r.json().catch(() => ({}))
      const st: DriveState = r.ok ? d : { connected: false, appId: null, key: null, error: d.error || 'Google Drive could not be checked.' }
      setDrive(st)
      return st
    } catch { setDrive({ connected: false, appId: null, key: null, error: 'Google Drive could not be checked. Check your connection.' }); return null }
  }, [])
  useEffect(() => { if (from === 'drive' && !drive) void loadDrive() }, [from, drive, loadDrive])

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-2xl border p-4 space-y-3" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} aria-label="Add talking takes">
        <div className="flex flex-wrap items-start gap-2">
          <p className="flex-1 min-w-[16rem] text-[13.5px]" style={{ color: 'var(--text-2)' }}>
            Upload a talking head, mistakes and all. MVP cuts the pauses, the restarts, the mistakes and the filler, and when you said a line more than once it keeps the last proper take. You get back a clean video in the shape you filmed it.
          </p>
          {allowance && (
            <span className="rounded-full px-3 py-1 text-[12px] font-bold" style={allowance.left === 0 ? { background: 'rgb(220 38 38 / 0.10)', color: RED } : { background: 'rgb(var(--brand-rgb) / 0.10)', color: ACCENT }}>
              {allowance.limit === null ? `${allowance.used} edited videos this month` : allowance.left === 0 ? `All ${allowance.limit} edited videos used${allowance.resetLabel ? `, more on ${allowance.resetLabel}` : ''}` : `${allowance.used} of ${allowance.limit} edited videos this month`}
            </span>
          )}
        </div>
        {allowance?.introNote && <p className="text-[12px]" style={soft}>{allowance.introNote}</p>}

        <div data-tour="ds-options" className="grid sm:grid-cols-3 gap-2">
          <Switch on={smooth} set={setSmooth} label="Smooth cuts" hint="Each cut blends over a sixth of a second instead of jumping." />
          <Switch on={zooms} set={setZooms} label="Slow zooms" hint="A slow push in on your strongest points." />
          <Switch on={captions} set={setCaptions} label="Captions" hint="Word by word, on upright videos." />
        </div>

        <div data-tour="ds-add" className="flex flex-wrap gap-2">
          <button className={btn} style={from === 'computer' ? { background: 'rgb(var(--brand-rgb) / 0.10)', color: ACCENT, border: '1px solid transparent' } : btnSoft} onClick={() => setFrom(from === 'computer' ? null : 'computer')} aria-expanded={from === 'computer'}><UploadCloud size={14} /> From this computer</button>
          <button className={btn} style={from === 'drive' ? { background: 'rgb(var(--brand-rgb) / 0.10)', color: ACCENT, border: '1px solid transparent' } : btnSoft} onClick={() => setFrom(from === 'drive' ? null : 'drive')} aria-expanded={from === 'drive'}><HardDrive size={14} /> From Google Drive</button>
        </div>
        {from === 'computer' && <ComputerBatch settings={settings} onAdded={load} left={allowance?.left ?? null} deadSpace />}
        {from === 'drive' && (drive === null
          ? <p className="text-[13px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={13} className="animate-spin" /> Checking Google Drive...</p>
          : drive.connected
            ? <DriveBatch drive={drive} loadDrive={loadDrive} settings={settings} onAdded={load} left={allowance?.left ?? null} deadSpace />
            : <p className="text-[13px]" style={soft}>{drive.error ? `${drive.error} ` : ''}Google Drive is not connected yet. <a href="/review-editor" className="font-semibold underline" style={{ color: ACCENT }}>Connect it in the Review Editor</a>, then come back here.</p>)}
      </section>

      {err && (
        <p className="text-[13px] inline-flex items-start gap-1.5" style={{ color: AMBER }}>
          <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {err}
          <button onClick={() => void load()} className="ml-1 inline-flex items-center gap-1 font-semibold" style={{ color: ACCENT }}><RotateCcw size={12} /> Try again</button>
        </p>
      )}
      {!edits && !err && <p className="text-[13px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={13} className="animate-spin" /> Reading your videos...</p>}
      {edits && edits.length === 0 && <p className="text-[13px]" style={soft}>No videos yet. Add a talking take above.</p>}
      {edits && edits.length > 0 && (
        <ul data-tour="ds-videos" className="space-y-2" aria-label="Your Dead Space videos">
          {edits.map((e) => {
            const st = stage(e)
            const out = outOf(e)
            const live = e.cuts.filter((c) => !c.restored)
            const report = e.status === 'done' && out ? deadSpaceReport(live, e.review?.duration ?? 0, out.seconds) : null
            return (
              <li key={e.id} className="rounded-xl border px-3 py-2.5 space-y-1.5" style={{ borderColor: st.tone === 'bad' ? RED : 'var(--border)', background: 'var(--surface)' }}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-[14px] font-semibold">{e.name || 'A talking take'}</span>
                  <span className="text-[11.5px] font-bold rounded-full px-2 py-0.5" style={{ background: 'var(--surface-2)', color: TONE[st.tone] }}>{st.word}</span>
                  {out && <span className="text-[12px] tabular-nums" style={soft}>{Math.round(out.seconds)}s</span>}
                  <span className="ml-auto inline-flex items-center gap-3">
                    {out && <a href={out.url} target="_blank" rel="noopener noreferrer" className="text-[12.5px] font-semibold inline-flex items-center gap-1" style={{ color: ACCENT }}><Film size={12} /> Watch</a>}
                    {out && <a href={out.url} download className="text-[12.5px] font-semibold inline-flex items-center gap-1" style={{ color: ACCENT }}><Download size={12} /> Download</a>}
                  </span>
                </div>
                {e.status !== 'done' && e.note && <p className="text-[12.5px] inline-flex items-center gap-1.5" style={{ color: e.status === 'failed' ? RED : 'var(--text-3)' }}>{e.status !== 'failed' && <Loader2 size={12} className="animate-spin" />} {e.note}</p>}
                {report?.words && <p className="text-[12.5px]" style={{ color: 'var(--text-2)' }}>{report.words}</p>}
                {e.status === 'done' && e.note && <p className="text-[12px]" style={soft}>{e.note}</p>}
                {e.status === 'done' && live.length > 0 && (
                  <details className="text-[12.5px]">
                    <summary className="cursor-pointer font-semibold inline-flex items-center gap-1" style={{ color: ACCENT }}><Scissors size={12} /> What was cut ({live.length})</summary>
                    <ul className="mt-1.5 space-y-1">
                      {live.map((c) => (
                        <li key={c.k} className="grid grid-cols-[3.2rem_1fr] gap-2">
                          <span className="tabular-nums" style={soft}>{c.at}</span>
                          <span><b>{KIND_SAYS[c.kind] || 'Cut'}</b>: {c.why}{c.text ? <span style={soft}> &ldquo;{c.text.slice(0, 160)}{c.text.length > 160 ? '...' : ''}&rdquo;</span> : null}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1.5" style={soft}>Want something back? <a href="/review-editor" className="font-semibold underline" style={{ color: ACCENT }}>Put a cut back in the Review Editor</a>, then make it again.</p>
                  </details>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
