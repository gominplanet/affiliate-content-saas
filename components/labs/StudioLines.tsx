'use client'

// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ONE RECORDING, THE PLANNED VIDEOS (lib/voice-lines; Seb, 2026-11-28: "i
// want MVP to work like my claude local editor works but for users of MVP").
// The creator records every line of the sheet once, in order, retakes
// welcome, the screen black if they like. MVP finds every line and its good
// takes, measures each on the sound, and shows the table: what was found,
// what was said differently, what is missing. Then each planned video
// (lib/shoot-sheet) gets its own voice, joined line by line, over the B-roll.

import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, Mic, Film, X, AlertTriangle, Check, Wand2 } from 'lucide-react'
import { createBrowserClient } from '@/lib/supabase/client'
import { readVideoFacts } from '@/lib/video-file-facts'
import { BULK_VIDEO_MAX_BYTES, tooBigWords } from '@/lib/clip-source-limits'
import { uploadTake } from '@/components/review-editor/upload-take'
import { readTable, tableWords, mixPieces } from '@/lib/voice-lines'
import { readPlan } from '@/lib/shoot-sheet'
import { VOICE_NAME } from '@/lib/studio-render'
import type { EditSettings } from '@/lib/review-edit'
import type { BuilderProject } from '@/components/labs/TrybeStudioScripts'

const ACCENT = 'var(--accent)'
const GREEN = '#16A34A'
const RED = '#DC2626'
const AMBER = '#B45309'
const soft = { color: 'var(--text-3)' }
const btn = 'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-semibold disabled:opacity-50'
const VIDEO_NAME = /\.(mov|mp4|m4v|mts|m2ts|avi|mkv|webm|3gp)$/i

export default function StudioLines({ project, brand, settings, trybeLeft, namePrefix, onProject, onAdded }: {
  project: BuilderProject
  brand: { id: string; name: string }
  settings: EditSettings
  trybeLeft: number | null
  namePrefix: string
  onProject: (p: BuilderProject) => void
  onAdded: () => Promise<void>
}) {
  const [supabase] = useState(() => createBrowserClient())
  const [busy, setBusy] = useState<string | null>(null)
  const [said, setSaid] = useState<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null)
  const [broll, setBroll] = useState<File[]>([])
  const [made, setMade] = useState<{ videos: number; waiting: string[]; failed: string[] } | null>(null)
  const table = readTable(project.options?.lines)
  const plan = readPlan(project.options?.plan, project.scripts)
  const laid = useMemo(() => (table ? plan.map((m, k) => ({ m, ...mixPieces(m, table, k) })) : []), [table, plan])
  const ready = laid.filter((x) => !x.missing.length && x.pieces.length >= 2)

  async function addRecording(list: FileList | null) {
    const f = list?.[0]
    if (!f || busy) return
    if (!f.type.startsWith('audio/') && !f.type.startsWith('video/') && !VOICE_NAME.test(f.name)) { setSaid({ tone: 'bad', text: `${f.name} is not a sound or video file.` }); return }
    if (f.size > BULK_VIDEO_MAX_BYTES) { setSaid({ tone: 'bad', text: `${f.name}: ${tooBigWords(f.size)}` }); return }
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { setSaid({ tone: 'bad', text: 'Sign in again, then add the recording.' }); return }
    setSaid(null); setMade(null)
    try {
      setBusy('Uploading your recording')
      const u = await uploadTake(supabase, user.id, f, (sent) => setBusy(`Uploading your recording (${Math.min(99, Math.round((sent / Math.max(1, f.size)) * 100))}%)`))
      setBusy('MVP is finding every line and its takes, then measuring each on the sound. Usually a minute or two.')
      const r = await fetch('/api/labs/trybe-studio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(295_000), body: JSON.stringify({ action: 'line_table', projectId: project.id, url: u.url }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || `MVP answered ${r.status}`)
      const p = j.project as BuilderProject
      onProject(p)
      const t = readTable(p.options?.lines)
      setSaid({ tone: t && (t.missing.length || t.edges !== 'waveform') ? 'warn' : 'ok', text: j.words || 'Read.' })
    } catch (e) { setSaid({ tone: 'bad', text: e instanceof Error ? (/timeout|abort/i.test(e.message) ? 'No answer in five minutes. Try again.' : e.message) : 'The recording was not read.' }) } finally { setBusy(null) }
  }

  async function addBroll(list: FileList | null) {
    const ok: File[] = []
    const bad: string[] = []
    for (const f of Array.from(list ?? [])) {
      if (!f.type.startsWith('video/') && !VIDEO_NAME.test(f.name)) { bad.push(`${f.name} is not a video.`); continue }
      if (f.size > BULK_VIDEO_MAX_BYTES) { bad.push(`${f.name}: ${tooBigWords(f.size)}`); continue }
      const facts = await readVideoFacts(f)
      if (facts.width && facts.height && facts.width > facts.height) { bad.push(`${f.name} was filmed sideways. The Video Builder takes vertical 9:16 video only.`); continue }
      ok.push(f)
    }
    setBroll((b) => [...b, ...ok.filter((f) => !b.some((x) => x.name === f.name && x.size === f.size))].slice(0, 30))
    if (bad.length) setSaid({ tone: 'warn', text: bad.join(' ') })
  }

  async function make() {
    if (busy || !ready.length || !broll.length) return
    if (trybeLeft !== null && ready.length > trybeLeft) { setSaid({ tone: 'bad', text: `You have ${trybeLeft} TRYBE ad edits left this month, and the plan has ${ready.length} videos ready.` }); return }
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { toast.error('Sign in again, then press Make.'); return }
    setSaid(null); setMade(null)
    const ups: Array<{ url: string; name: string; bytes: number }> = []
    try {
      for (let i = 0; i < broll.length; i++) {
        const f = broll[i]
        setBusy(`Uploading B-roll ${i + 1} of ${broll.length}: ${f.name}`)
        const u = await uploadTake(supabase, user.id, f, (sent) => setBusy(`Uploading B-roll ${i + 1} of ${broll.length}: ${f.name} (${Math.min(99, Math.round((sent / Math.max(1, f.size)) * 100))}%)`))
        ups.push({ url: u.url, name: f.name, bytes: f.size })
      }
      setBusy(`Joining ${ready.length} ${ready.length === 1 ? 'voice' : 'voices'} line by line and sending the videos to MVP`)
      const r = await fetch('/api/review-edit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(295_000), body: JSON.stringify({ action: 'studio_mixes', studio: { brandId: brand.id, projectId: project.id, voiceover: true }, settings, namePrefix, mixes: ready.map((x) => x.m.id), broll: ups }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || `MVP answered ${r.status}`)
      setMade({ videos: Number(j.videos) || 0, waiting: Array.isArray(j.waiting) ? j.waiting : [], failed: Array.isArray(j.failed) ? j.failed : [] })
      setBroll([])
      await onAdded()
    } catch (e) { setSaid({ tone: 'bad', text: e instanceof Error ? e.message : 'Nothing was made.' }) } finally { setBusy(null) }
  }

  if (!plan.length) return null
  const kinds: Array<['hook' | 'body' | 'cta', string]> = [['hook', 'Hooks'], ['body', 'Body lines'], ['cta', 'CTAs']]
  return (
    <section className="rounded-2xl border p-4 space-y-3" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} aria-label="One recording, the planned videos">
      <div>
        <p className="text-[15px] font-bold inline-flex items-center gap-1.5"><Wand2 size={15} style={{ color: ACCENT }} /> One recording, the {plan.length} planned {plan.length === 1 ? 'video' : 'videos'}</p>
        <p className="text-[12.5px]" style={soft}>Read every line of the sheet once, in order. Retakes are fine, and the screen can be black. MVP finds every line and its good takes, measures where each starts and stops on the sound, and joins each planned video&rsquo;s voice line by line, leveled, over your B-roll.</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className={`${btn} cursor-pointer`} style={{ background: table ? 'transparent' : ACCENT, color: table ? ACCENT : '#fff', border: table ? '1px solid var(--border)' : 'none' }}>
          {busy && !broll.length ? <Loader2 size={14} className="animate-spin" /> : <Mic size={14} />} {table ? 'Add a new recording' : 'Add the recording'}
          <input type="file" accept="audio/*,video/*,.m4a,.mp3,.wav,.aac,.caf" className="hidden" disabled={!!busy} onChange={(e) => { void addRecording(e.target.files); e.target.value = '' }} />
        </label>
        {busy && <span className="text-[12.5px]" style={soft}>{busy}</span>}
      </div>
      {said && <p className="text-[12.5px] inline-flex items-start gap-1.5" style={{ color: said.tone === 'ok' ? GREEN : said.tone === 'warn' ? AMBER : RED }}>{said.tone === 'ok' ? <Check size={13} className="mt-0.5 shrink-0" /> : <AlertTriangle size={13} className="mt-0.5 shrink-0" />} {said.text}</p>}

      {table && (
        <>
          {!said && <p className="text-[12.5px]" style={soft}>{tableWords(table)}</p>}
          <div className="grid lg:grid-cols-3 gap-2">
            {kinds.map(([k, title]) => (
              <div key={k} className="rounded-xl border p-2.5 space-y-1" style={{ borderColor: 'var(--border)' }}>
                <p className="text-[11.5px] font-bold uppercase" style={{ ...soft, letterSpacing: '0.07em' }}>{title}</p>
                {table.lines.filter((l) => l.kind === k).map((l) => (
                  <div key={l.id} className="text-[12.5px]">
                    <span className="font-bold" style={{ color: l.takes.length ? ACCENT : RED }}>{l.id}</span>{' '}
                    {l.takes.length
                      ? <span>{l.takes.length > 1 ? `${l.takes.length} takes` : '1 take'}{l.takes.some((t) => t.edges !== 'waveform') ? ', edges from the words' : ''}{l.differs ? <span style={{ color: AMBER }}>, said: &ldquo;{l.takes[l.pick].said}&rdquo;</span> : ''}</span>
                      : <span style={{ color: RED }}>not heard</span>}
                  </div>
                ))}
              </div>
            ))}
          </div>

          <div className="rounded-xl border p-3 space-y-2" style={{ borderColor: 'var(--border)' }}>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[13px] font-semibold">B-roll</p>
              <label className={`${btn} cursor-pointer`} style={{ border: '1px solid var(--border)', color: ACCENT }}>
                <Film size={14} /> Add B-roll clips
                <input type="file" multiple accept="video/*" className="hidden" disabled={!!busy} onChange={(e) => { void addBroll(e.target.files); e.target.value = '' }} />
              </label>
              <span className="text-[12px]" style={soft}>Vertical clips. The whole picture of every video.</span>
            </div>
            {broll.length > 0 && (
              <ul className="flex flex-wrap gap-1.5">
                {broll.map((f, i) => <li key={`${f.name}:${f.size}`} className="rounded-full px-2.5 py-1 text-[12px] inline-flex items-center gap-1" style={{ background: 'rgb(var(--brand-rgb) / 0.08)' }}>{f.name}<button onClick={() => setBroll((b) => b.filter((_, j) => j !== i))} disabled={!!busy} aria-label={`Remove ${f.name}`}><X size={12} /></button></li>)}
              </ul>
            )}
          </div>

          <div className="space-y-1">
            {laid.map((x) => (
              <p key={x.m.id} className="text-[12.5px]"><b>{x.m.id}</b>: {x.pieces.map((p) => p.line).join(', ')}{x.missing.length ? <span style={{ color: AMBER }}> (waiting for {x.missing.join(', ')})</span> : ''}</p>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button onClick={() => void make()} disabled={!!busy || !ready.length || !broll.length} className={btn} style={{ background: ACCENT, color: '#fff', padding: '10px 16px', fontSize: 14 }}>
              {busy && broll.length ? <Loader2 size={15} className="animate-spin" /> : <Wand2 size={15} />} Make the {ready.length} {ready.length === 1 ? 'video' : 'videos'}
            </button>
            {!broll.length && <span className="text-[12.5px]" style={soft}>Add the B-roll first.</span>}
          </div>
          {made && (
            <div className="text-[12.5px] space-y-0.5">
              <p style={{ color: made.videos ? GREEN : RED }}>{made.videos ? `${made.videos} ${made.videos === 1 ? 'video is' : 'videos are'} in line to be made, each with its own voice joined line by line. Each shows below as it goes.` : 'Nothing was made.'}</p>
              {made.waiting.length > 0 && <p style={{ color: AMBER }}>Not made yet: {made.waiting.join('; ')}. Record the missing lines and add the recording again.</p>}
              {made.failed.length > 0 && <p style={{ color: RED }}>{made.failed.join(' ')}</p>}
            </div>
          )}
        </>
      )}
    </section>
  )
}
