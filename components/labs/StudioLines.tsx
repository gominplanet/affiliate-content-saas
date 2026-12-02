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
import { Loader2, Mic, Film, X, AlertTriangle, Check, Wand2 } from 'lucide-react'
import { createBrowserClient } from '@/lib/supabase/client'
import { readVideoFacts } from '@/lib/video-file-facts'
import { BULK_VIDEO_MAX_BYTES, tooBigWords } from '@/lib/clip-source-limits'
import { uploadTake } from '@/components/review-editor/upload-take'
import { readTable, tableWords, mixPieces } from '@/lib/voice-lines'
import { readPlan } from '@/lib/shoot-sheet'
import { readCatalog, checkWords, claimFix, ROLE_WORDS, catalogRemovedWords } from '@/lib/shot-catalog'
import { VOICE_NAME } from '@/lib/studio-render'
import type { EditSettings } from '@/lib/review-edit'
import { lookFor, LOOK_MUSIC } from '@/lib/variation'
import { readKeptCheck } from '@/lib/shoot-sheet'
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
  const [made, setMade] = useState<{ videos: number; waiting: string[]; failed: string[] } | null>(null)
  const table = readTable(project.options?.lines)
  const plan = readPlan(project.options?.plan, project.scripts)
  const laid = useMemo(() => (table ? plan.map((m, k) => ({ m, ...mixPieces(m, table, k) })) : []), [table, plan])
  const ready = laid.filter((x) => !x.missing.length && x.pieces.length >= 2)
  const catalog = readCatalog(project.options?.catalog)
  const decisions = ((project.options?.decisions ?? null) as { claims?: Record<string, string> } | null)?.claims ?? {}
  const call = async (body: Record<string, unknown>, ms: number) => {
    const r = await fetch('/api/labs/trybe-studio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(ms), body: JSON.stringify({ projectId: project.id, ...body }) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.error || `MVP answered ${r.status}`)
    if (j.project) onProject(j.project as BuilderProject)
    return j
  }

  // TALKING TO CAMERA (Seb, 2026-11-28): one long vertical take on camera instead of a voice recording.
  const talking = project.videoType === 'talking'
  async function addRecording(list: FileList | null) {
    const f = list?.[0]
    if (!f || busy) return
    if (talking && !f.type.startsWith('video/') && !VIDEO_NAME.test(f.name)) { setSaid({ tone: 'bad', text: `${f.name} is not a video. A talking set takes your one take on camera.` }); return }
    if (talking) { const facts = await readVideoFacts(f); if (facts.width && facts.height && facts.width > facts.height) { setSaid({ tone: 'bad', text: `${f.name} was filmed sideways. The Video Builder takes vertical 9:16 video only.` }); return } }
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
    const files = Array.from(list ?? [])
    if (!files.length || busy) return
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { setSaid({ tone: 'bad', text: 'Sign in again, then add the clips.' }); return }
    setSaid(null)
    const notes: string[] = []
    let tone: 'ok' | 'warn' = 'ok'
    try {
      for (let i = 0; i < files.length; i++) {
        const f = files[i]
        if (!f.type.startsWith('video/') && !VIDEO_NAME.test(f.name)) { notes.push(`${f.name} is not a video.`); tone = 'warn'; continue }
        if (f.size > BULK_VIDEO_MAX_BYTES) { notes.push(`${f.name}: ${tooBigWords(f.size)}`); tone = 'warn'; continue }
        const facts = await readVideoFacts(f)
        if (facts.width && facts.height && facts.width > facts.height) { notes.push(`${f.name} was filmed sideways. The Video Builder takes vertical 9:16 video only.`); tone = 'warn'; continue }
        setBusy(`Clip ${i + 1} of ${files.length}: uploading ${f.name}`)
        const u = await uploadTake(supabase, user.id, f, (sent) => setBusy(`Clip ${i + 1} of ${files.length}: uploading ${f.name} (${Math.min(99, Math.round((sent / Math.max(1, f.size)) * 100))}%)`))
        setBusy(`Clip ${i + 1} of ${files.length}: MVP is making ${f.name} ready and looking at it. Under a minute for a short clip.`)
        const j = await call({ action: 'clip_intake', url: u.url, name: f.name, bytes: f.size }, 295_000)
        if (j.words) notes.push(j.words)
        if (j.tone === 'warn') tone = 'warn'
      }
      setSaid({ tone, text: notes.join(' ') || 'Added.' })
    } catch (e) { setSaid({ tone: 'bad', text: [...notes, e instanceof Error ? e.message : 'The clip was not added.'].join(' ') }) } finally { setBusy(null) }
  }

  // A TRACK FOR EACH LOOK (lib/variation LOOK_MUSIC; Seb's method, step 9): one
  // instrumental per variation, each in its own genre, made at the length of
  // the longest video, kept when the voice check hears no voice in it.
  const musicLooks = ((project.options?.musicLooks ?? null) as Record<string, string> | null) ?? {}
  const looksUsed = Array.from(new Set(plan.map((_, k) => lookFor(k).id)))
  const longest = Math.max(15, ...laid.map((x) => x.pieces.reduce((t, p) => t + (p.end - p.start) + p.gap, 0) + 3))
  async function musicForLooks() {
    if (busy) return
    const map: Record<string, string> = {}
    const notes: string[] = []
    try {
      for (const [i, id] of looksUsed.entries()) {
        if (musicLooks[id]) continue
        const m = LOOK_MUSIC[id]
        setBusy(`Track ${i + 1} of ${looksUsed.length}: ${m.says}, about a minute`)
        const r = await fetch('/api/music-bed', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(170_000), body: JSON.stringify({ action: 'make', moods: m.moods, tempo: m.tempo, styles: m.styles, seconds: Math.min(45, Math.ceil(longest)), autoAccept: true }) })
        const j = await r.json().catch(() => ({}))
        if (!r.ok) { notes.push(`${m.says}: ${j.error || `MVP answered ${r.status}`}`); if (r.status === 429) break; continue }
        if (j.bed?.status === 'accepted') map[id] = j.bed.id
        else notes.push(`${m.says}: the voice check heard a voice in it, so it was not used`)
      }
      if (Object.keys(map).length) await call({ action: 'music_looks', map }, 30_000)
      setSaid({ tone: notes.length ? 'warn' : 'ok', text: `${Object.keys(map).length} ${Object.keys(map).length === 1 ? 'track' : 'tracks'} made, one per look, each checked for voices.${notes.length ? ` ${notes.join('. ')}.` : ''}` })
    } catch (e) { setSaid({ tone: 'bad', text: e instanceof Error ? e.message : 'No track was made.' }) } finally { setBusy(null) }
  }

  async function removeClip(path: string) {
    if (busy) return
    try { await call({ action: 'catalog_remove', path }, 30_000) } catch (e) { setSaid({ tone: 'bad', text: e instanceof Error ? e.message : 'Not removed.' }) }
  }

  async function checkFootage() {
    if (busy) return
    setBusy('Checking the footage against the sheet: claims against the label, and every shot the sheet asks for.')
    setSaid(null)
    try { const j = await call({ action: 'catalog_check' }, 200_000); setSaid({ tone: 'ok', text: j.words || 'Checked.' }) } catch (e) { setSaid({ tone: 'bad', text: e instanceof Error ? e.message : 'Not checked.' }) } finally { setBusy(null) }
  }

  async function decide(line: string, v: 'cut' | 'keep') {
    try { await call({ action: 'decide', claims: { [line]: v } }, 30_000) } catch (e) { setSaid({ tone: 'bad', text: e instanceof Error ? e.message : 'Not saved.' }) }
  }

  async function make() {
    if (busy || !ready.length || (!talking && !catalog.clips.length)) return
    if (trybeLeft !== null && ready.length > trybeLeft) { setSaid({ tone: 'bad', text: `You have ${trybeLeft} TRYBE ad edits left this month, and the plan has ${ready.length} videos ready.` }); return }
    setSaid(null); setMade(null)
    try {
      // One video per call, so a long set never runs out of time.
      let videos = 0
      const failed: string[] = []
      for (const [i, x] of ready.entries()) {
        setBusy(`Video ${i + 1} of ${ready.length}: joining ${x.m.id} line by line`)
        const r = await fetch('/api/review-edit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(295_000), body: JSON.stringify({ action: 'studio_mixes', studio: { brandId: brand.id, projectId: project.id, ...(talking ? {} : { voiceover: true }) }, settings, namePrefix, mixes: [x.m.id] }) })
        const j = await r.json().catch(() => ({}))
        if (!r.ok) { failed.push(`${x.m.id}: ${j.error || `MVP answered ${r.status}`}`); if (r.status === 429) break; continue }
        videos += Number(j.videos) || 0
        if (Array.isArray(j.failed)) failed.push(...j.failed)
      }
      setMade({ videos, waiting: laid.filter((x) => x.missing.length).map((x) => `${x.m.id} needs ${x.missing.join(', ')}`), failed })
      await onAdded()
    } catch (e) { setSaid({ tone: 'bad', text: e instanceof Error ? e.message : 'Nothing was made.' }) } finally { setBusy(null) }
  }

  if (!plan.length) return null
  const kinds: Array<['hook' | 'body' | 'cta', string]> = [['hook', 'Hooks'], ['body', 'Body lines'], ['cta', 'CTAs']]
  return (
    <section className="rounded-2xl border p-4 space-y-3" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} aria-label="One recording, the planned videos">
      <div>
        <p className="text-[15px] font-bold inline-flex items-center gap-1.5"><Wand2 size={15} style={{ color: ACCENT }} /> One recording, the {plan.length} planned {plan.length === 1 ? 'video' : 'videos'}</p>
        <p className="text-[12.5px]" style={soft}>{talking
          ? 'Film every line of the sheet once, on camera, vertical, in order. Retakes are fine. MVP finds every line and its good takes, measures where each starts and stops on the sound, joins each planned video line by line with your face on the hook, and lays your B-roll where the sheet\u2019s Film notes ask for it.'
          : 'Read every line of the sheet once, in order. Retakes are fine, and the screen can be black. MVP finds every line and its good takes, measures where each starts and stops on the sound, and joins each planned video\u2019s voice line by line, leveled, over your B-roll.'}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className={`${btn} cursor-pointer`} style={{ background: table ? 'transparent' : ACCENT, color: table ? ACCENT : '#fff', border: table ? '1px solid var(--border)' : 'none' }}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Mic size={14} />} {talking ? (table ? 'Add a new take' : 'Add your take on camera') : table ? 'Add a new recording' : 'Add the recording'}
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
              <span className="text-[12px]" style={soft}>Vertical clips. Each is made ready once and looked at, never judged by its name. Kept for 7 days after you last work on this set.</span>
            </div>
            {/* FOOTAGE REMOVED (lib/shot-catalog): said, never a list of clips whose files are gone. */}
            {!catalog.clips.length && catalog.removed && <p className="text-[12.5px]" style={{ color: AMBER }}>{catalogRemovedWords(catalog.removed)}</p>}
            {catalog.clips.length > 0 && (
              <ul className="space-y-1.5">
                {catalog.clips.map((c) => (
                  <li key={c.path} className="text-[12.5px] rounded-lg p-2" style={{ background: 'rgb(var(--brand-rgb) / 0.05)' }}>
                    <div className="flex items-start gap-2">
                      <span className="font-bold" style={{ color: ACCENT }}>R{c.n}</span>
                      <span className="flex-1"><b>{c.name}</b> <span style={soft}>{c.seconds}s{c.looked ? `, looked at in ${c.looked} stills` : ', not looked at yet'}{c.shaky.length ? `, camera moves at ${c.shaky.map(([a, b]) => `${a} to ${b}s`).join(', ')}` : ''}</span></span>
                      <button onClick={() => void removeClip(c.path)} disabled={!!busy} aria-label={`Remove ${c.name}`}><X size={13} /></button>
                    </div>
                    {c.moments.map((m) => (
                      <p key={m.id} className="ml-7" style={{ color: m.steady === 'no' ? AMBER : 'var(--text)' }}>{m.in} to {m.out}s: {m.roles.filter((r) => r !== 'other').map((r) => ROLE_WORDS[r]).join(', ') || 'Other'}. <span style={soft}>{m.what}{m.steady === 'no' ? ' (the camera moves: not used)' : m.steady === 'hands' ? ' (hands moving, camera still: usable)' : ''}{m.avoid ? ` Avoid: ${m.avoid}` : ''}</span></p>
                    ))}
                    {c.label && <p className="ml-7" style={soft}>Packaging text: &ldquo;{c.label.slice(0, 160)}{c.label.length > 160 ? '...' : ''}&rdquo;</p>}
                  </li>
                ))}
              </ul>
            )}
            {catalog.clips.length > 0 && (
              <button onClick={() => void checkFootage()} disabled={!!busy} className={btn} style={{ border: '1px solid var(--border)', color: 'var(--text)' }}>{catalog.check ? 'Check the footage again' : 'Check the claims and the shots'}</button>
            )}
            {catalog.check && (
              <div className="space-y-1.5 text-[12.5px]">
                <p style={soft}>{checkWords(catalog.check)}</p>
                {catalog.check.claims.map((c) => {
                  const line = table.lines.find((l) => l.id === c.line)
                  const fix = line?.takes[line.pick] ? claimFix(line.takes[line.pick], c.words) : null
                  const how = !fix ? '' : fix.kind === 'skip' ? 'Cutting it leaves the whole line out.' : fix.kind === 'none' ? fix.why : 'It can be cut cleanly at a pause, so nothing has to be recorded again.'
                  const v = decisions[c.line]
                  return (
                    <div key={c.line} className="rounded-lg p-2" style={{ background: 'rgba(180,83,9,0.08)' }}>
                      <p><b>{c.line}</b> says &ldquo;{c.words}&rdquo;. {c.conflict}</p>
                      <p style={soft}>{how} MVP recommends cutting it.</p>
                      <div className="flex gap-2 mt-1">
                        {(['cut', 'keep'] as const).map((k) => <button key={k} onClick={() => void decide(c.line, k)} className="rounded-lg px-2.5 py-1 text-[12px] font-semibold" style={v === k ? { background: ACCENT, color: '#fff' } : { border: '1px solid var(--border)' }}>{k === 'cut' ? 'Cut the words' : 'Keep them as the brand wrote them'}</button>)}
                      </div>
                    </div>
                  )
                })}
                {catalog.check.missing.map((m) => <p key={m.line}><b>{m.line}</b> asks for &ldquo;{m.film}&rdquo;, which was not filmed. {m.standIn ? `${m.standIn} stands in: ${m.how}` : 'Nothing in the footage can stand in for it.'}</p>)}
              </div>
            )}
          </div>

          {/* ONE ROUND OF QUESTIONS (Seb's method, step 2e): only what is the creator's to decide, each with what MVP recommends. */}
          <div className="rounded-xl border p-3 space-y-1.5 text-[12.5px]" style={{ borderColor: 'var(--border)' }} aria-label="Before MVP makes them">
            <p className="text-[13px] font-semibold">Before MVP makes them</p>
            {(() => {
              const claims = catalog.check?.claims ?? []
              const open = claims.filter((c) => !decisions[c.line])
              const pc = readKeptCheck(project.options?.pairs, project.scripts)
              const rejected = pc?.pairs.filter((p) => p.ok === false).length ?? 0
              const tracks = looksUsed.filter((id) => musicLooks[id]).length
              return (
                <>
                  <p><b>1. Claims:</b> {!catalog.check ? 'check the footage first (above), so MVP can read the label.' : claims.length ? `${claims.length - open.length} of ${claims.length} decided${open.length ? `: ${open.map((c) => c.line).join(', ')} still open, MVP recommends cutting` : ''}.` : 'none conflicts with the label.'}</p>
                  <p className="flex flex-wrap items-center gap-2"><b>2. Music:</b> {tracks ? `${tracks} of ${looksUsed.length} looks have their own track.` : 'one track per look, each in its own genre (recommended), or the set\u2019s own music, or voice only.'}
                    {tracks < looksUsed.length && <button onClick={() => void musicForLooks()} disabled={!!busy} className="rounded-lg px-2.5 py-1 text-[12px] font-semibold" style={{ border: '1px solid var(--border)', color: ACCENT }}>Make a track for each look</button>}
                  </p>
                  <p><b>3. Versions:</b> 1080x1920, {settings.captions ? 'each with captions and a copy without (recommended).' : 'without captions. Turn captions on in the options above to get both versions.'}</p>
                  <p><b>4. The mix:</b> {plan.length} {plan.length === 1 ? 'video' : 'videos'}{rejected ? `, ${rejected} hook and body ${rejected === 1 ? 'pair' : 'pairs'} left out because the body never answers the hook` : ''}. Change it in the Scripts step.</p>
                </>
              )
            })()}
          </div>
          <div className="space-y-1">
            {laid.map((x) => (
              <p key={x.m.id} className="text-[12.5px]"><b>{x.m.id}</b>: {x.pieces.map((p) => p.line).join(', ')}{x.missing.length ? <span style={{ color: AMBER }}> (waiting for {x.missing.join(', ')})</span> : ''}</p>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button onClick={() => void make()} disabled={!!busy || !ready.length || (!talking && !catalog.clips.length)} className={btn} style={{ background: ACCENT, color: '#fff', padding: '10px 16px', fontSize: 14 }}>
              <Wand2 size={15} /> Make the {ready.length} {ready.length === 1 ? 'video' : 'videos'}
            </button>
            {!catalog.clips.length && <span className="text-[12.5px]" style={soft}>{talking ? 'No B-roll yet: the videos are all on your face until you add some.' : 'Add the B-roll first.'}</span>}
            {catalog.check?.claims.some((c) => !decisions[c.line]) && <span className="text-[12.5px]" style={{ color: AMBER }}>Decide each claim above first, or it is kept as the brand wrote it.</span>}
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
