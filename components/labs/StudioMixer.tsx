'use client'

// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// HOOKS, BODIES, CTAs AND B-ROLL, PUT TOGETHER BY MVP (Seb, 2026-11-26: "I'm
// uploading 3 different hooks, and then ... 3 different bodies, and then ...
// 3 different CTAs, and then I could upload some B-roll, beauty shots of the
// product ... and then having MVP put together everything"). Vertical clips
// only. On Process, each clip is uploaded once, then every combination
// chosen (lib/studio-mix) becomes one video in the review editor's queue: its
// hook, body and CTA joined in that order, B-roll laid over it, the ticked
// options on it, checked against the brand's rules when it is made.
//
// CLIP FIRST (Seb, 2026-11-27: "start the faster clip first method"): each
// hook, body and CTA a video uses is uploaded and edited once, as a clip, and
// every video is its clips joined on the video server (lib/studio-clips).
// B-roll goes over the bodies and CTAs; a talking hook stays on the face.
//
// A VOICEOVER SET (Seb, 2026-11-26: "only voiceover type videos"): the hooks,
// bodies and CTAs are the creator's voice (a voice memo, or a video whose
// sound is used), and the B-roll is required, because it is the whole
// picture: the video server lays the clips over the cut voice, taking turns
// (lib/studio-render, ingest-service voiceoverShots).
//
// A MIXED SET (Seb, 2026-12-10: "a lot of beauty shots of the product ... some
// voiceover work with no video ... and also talking head video. And then I want
// MVP to create variation of videos like that"): each hook, body and CTA is
// either on camera (it keeps the face) or voice over B-roll (a sound file, or
// a video whose sound is used). A sound file is always voice; a video follows
// the set and can be switched. B-roll is needed once any clip is voice.

import { useEffect, useMemo, useRef, useState } from 'react'
import VoiceRecorder from '@/components/labs/VoiceRecorder'
import PromptStudio from '@/components/labs/PromptStudio'
import { promptParts, cueParts } from '@/lib/teleprompter'
import type { ModularScripts } from '@/lib/studio-scripts'
import { downloadHref, downloadName } from '@/lib/storage-url'
import { toast } from 'sonner'
import { Loader2, Plus, X, AlertTriangle, Wand2, Film, Mic, Check, Download } from 'lucide-react'
import { createBrowserClient } from '@/lib/supabase/client'
import { readVideoFacts } from '@/lib/video-file-facts'
import { BULK_VIDEO_MAX_BYTES, tooBigWords } from '@/lib/clip-source-limits'
import { uploadTake } from '@/components/review-editor/upload-take'
import { mixCombos, mixCounts, MIX_WORDS, type MixMode } from '@/lib/studio-mix'
import { neededClips, brollPlan, apartWords } from '@/lib/studio-clips'
import type { EditSettings } from '@/lib/review-edit'
import { VOICE_NAME } from '@/lib/studio-render'
import { isDropped, DROPPED_WORDS, fetchFresh } from '@/lib/dropped'
import type { Mix } from '@/lib/shoot-sheet'

const ACCENT = 'var(--accent)'
const RED = '#DC2626'
const AMBER = '#B45309'
const soft = { color: 'var(--text-3)' }
const btn = 'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-semibold disabled:opacity-50'
const VIDEO_NAME = /\.(mov|mp4|m4v|mts|m2ts|avi|mkv|webm|3gp)$/i
/** A sound file with no picture: always voice over B-roll. */
const SOUND_NAME = /\.(m4a|mp3|wav|aac|caf|ogg|opus|flac|aif|aiff)$/i
const isSound = (f: File) => f.type.startsWith('audio/') || (!f.type.startsWith('video/') && SOUND_NAME.test(f.name))
const VOICE_ACCEPT = 'audio/*,video/*,.m4a,.mp3,.wav,.aac,.caf,.mov,.mp4'

type Part = 'hook' | 'body' | 'cta' | 'broll'
/** A clip from this computer (file), or one already in MVP: a part cut from
 *  one recording (up), lib/voice-split. */
interface Clip { key: string; file: File | null; name: string; seconds: number | null; up?: { url: string; bytes: number; name: string }; /** Voice over B-roll (true) or on camera (false); unset follows the set. */ voice?: boolean; /** A sound file or a cut sound: it has no picture to show. */ soundOnly?: boolean; /** The video is upright (9:16), so it can be shown on camera. */ upright?: boolean; /** Its line on the scripts (H2, B1), when cut from one recording. */ label?: string
  /** Its words from the one recording, on its own clock, so MVP does not write it down again (lib/heard-words). */
  heard?: Array<{ start: number; end: number; text: string }>
  /** The one long take it was cut from, so a video whose parts all come from it can be edited as one (lib/studio-clips longTakeCombos). */
  take?: string }
const PARTS: Array<{ id: Part; title: string; short: string; says: string; voice: string }> = [
  { id: 'hook', title: 'Hooks', short: 'H', says: 'The openings. Each one is tested against the others.', voice: 'Your voice for each opening: a voice memo, or a video whose sound is used.' },
  { id: 'body', title: 'Bodies', short: 'B', says: 'The middle: the product shown and talked about.', voice: 'Your voice for the middle, about the product.' },
  { id: 'cta', title: 'CTAs', short: 'C', says: 'The endings: what to do next. Optional when a body ends on its own.', voice: 'Your voice for the endings. Optional when a body ends on its own.' },
  { id: 'broll', title: 'B-roll', short: 'R', says: 'Optional: beauty shots and the product in use, laid over the talk.', voice: 'Needed: the whole picture. The clips take turns over your voice, a few seconds each.' },
]

/** Shape and length from the browser's player, when the file's own box could not be read. */
function playerFacts(file: File): Promise<{ seconds: number | null; width: number | null; height: number | null }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const v = document.createElement('video')
    let t: ReturnType<typeof setTimeout> | null = null
    const done = (f: { seconds: number | null; width: number | null; height: number | null }) => { if (t) clearTimeout(t); v.removeAttribute('src'); URL.revokeObjectURL(url); resolve(f) }
    t = setTimeout(() => done({ seconds: null, width: null, height: null }), 8000)
    v.preload = 'metadata'
    v.onloadedmetadata = () => done({ seconds: Number.isFinite(v.duration) ? Math.round(v.duration * 10) / 10 : null, width: v.videoWidth || null, height: v.videoHeight || null })
    v.onerror = () => done({ seconds: null, width: null, height: null })
    v.src = url
  })
}

const LETTER: Record<'hook' | 'body' | 'cta', string> = { hook: 'H', body: 'B', cta: 'C' }

export default function StudioMixer({ brand, settings, trybeLeft, onAdded, projectId = null, namePrefix, voiceover = false, plan = [], hasScripts = true, scripts = null, takeAll = false }: {
  brand: { id: string; name: string }
  /** Opened from Current edits (Seb, 2026-12-02): what the phone sent goes into its columns by itself. */
  takeAll?: boolean
  /** The options ticked above, on every video. */
  settings: EditSettings
  /** TRYBE ad edits left this month, or null for no limit. */
  trybeLeft: number | null
  onAdded: () => Promise<void>
  /** The Video Builder set these videos belong to (migration 477). */
  projectId?: string | null
  /** What each video's name starts with: the brand and product. */
  namePrefix?: string
  /** A voiceover set: voice files, and B-roll for the whole picture. */
  voiceover?: boolean
  /** The set's planned videos, every hook and body checked (lib/shoot-sheet). */
  plan?: Mix[]
  /** MVP wrote this set's scripts. Without them, the takes are the creator's own. */
  hasScripts?: boolean
  /** The set's scripts, for the teleprompter (PromptStudio). */
  scripts?: ModularScripts | null
}) {
  const [supabase] = useState(() => createBrowserClient())
  const [clips, setClips] = useState<Record<Part, Clip[]>>({ hook: [], body: [], cta: [], broll: [] })
  const [problems, setProblems] = useState<string[]>([])
  const [reading, setReading] = useState<Part | null>(null)
  const [mode, setMode] = useState<MixMode | 'plan'>(plan.length ? 'plan' : 'all')
  // A plan made after this opened is the one used.
  useEffect(() => { if (plan.length) setMode('plan') }, [plan.length])
  const [running, setRunning] = useState<string | null>(null)
  const [result, setResult] = useState<{ added: number; clips: number; failed: string[]; skipped: number; apart?: string; longTakes?: number } | null>(null)
  const stop = useRef(false)
  // ONE RECORDING, EVERY PART (lib/voice-split): uploading, then MVP listening.
  const [splitting, setSplitting] = useState<string | null>(null)
  const [splitSaid, setSplitSaid] = useState<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null)

  // Left the page while a long cut runs: stop asking.
  const gone = useRef(false)
  useEffect(() => () => { gone.current = true }, [])

  // RECORDINGS SENT FROM A PHONE (lib/voice-split phoneTakes; Seb, 2026-12-01:
  // TRYBE on a phone is a companion). Cut on MVP's server while away from the
  // computer, kept 7 days, offered here until put in the columns or set aside.
  type PhoneTake = { id: string; at: string; name: string; words: string; missing: string[]; state: 'cutting' | 'done' | 'failed'; recorded?: boolean; parts: Array<{ label: string; kind: Part; url?: string; seconds?: number; bytes?: number; words?: Clip['heard'] }> }
  const [phoneTakes, setPhoneTakes] = useState<PhoneTake[] | null>(null)
  const [phoneErr, setPhoneErr] = useState<string | null>(null)
  useEffect(() => {
    if (!projectId) return
    let live = true
    fetch('/api/labs/trybe-studio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'takes', projectId }), signal: AbortSignal.timeout(20_000) })
      .then(async (r) => { const d = await r.json().catch(() => ({})); if (!live) return; if (r.ok) setPhoneTakes(Array.isArray(d.takes) ? d.takes : []); else setPhoneErr(d.error || `MVP answered ${r.status}`) })
      .catch((e) => { if (live) setPhoneErr(e instanceof Error ? e.message : 'no answer') })
    return () => { live = false }
  }, [projectId])
  // PUT IN THE COLUMNS IS NOT USED YET: the columns live only on this page,
  // so a phone recording is marked used (and stops being kept for 7 days)
  // only once Process has made its clips. Before that, a reload or leaving the
  // page offers it again instead of losing it.
  const placedTakes = useRef<Set<string>>(new Set())
  async function markUsed(id: string): Promise<boolean> {
    const r = await fetch('/api/labs/trybe-studio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'take_used', projectId, take: id }), signal: AbortSignal.timeout(20_000) }).catch(() => null)
    return !!r && r.ok
  }
  async function takePhone(t: PhoneTake, put: boolean, quiet = false) {
    if (put) fillParts(t.parts, t.name, `phone-${t.id}`)
    setPhoneTakes((xs) => (xs || []).filter((x) => x.id !== t.id))
    if (put) {
      placedTakes.current.add(t.id)
      if (!quiet) toast.success(`${t.parts.filter((p) => p.url).length} parts from your phone are in their columns. They stay kept for you until you press Process.`)
      return
    }
    if (!(await markUsed(t.id))) toast.error('MVP could not set that recording aside, so it may be offered again next time.')
  }
  // FROM CURRENT EDITS (Seb, 2026-12-02: "a continuation of what the phone was
  // doing"): everything the phone sent that is ready goes into its columns at
  // once, said in one line; a take still being cut stays offered below.
  const tookAll = useRef(false)
  useEffect(() => {
    if (!takeAll || tookAll.current || !phoneTakes) return
    tookAll.current = true
    const ready = phoneTakes.filter((t) => t.state === 'done' && t.parts.some((p) => p.url))
    if (!ready.length) return
    const n = ready.reduce((k, t) => k + t.parts.filter((p) => p.url).length, 0)
    for (const t of ready) void takePhone(t, true, true)
    toast.success(`Everything your phone sent is in its columns: ${n} ${n === 1 ? 'part' : 'parts'}${ready.length > 1 ? ` from ${ready.length} recordings` : ''}.`)
  }, [takeAll, phoneTakes]) // eslint-disable-line react-hooks/exhaustive-deps

  /** The parts, in their columns, each already in MVP. */
  function fillParts(parts: Array<{ label: string; kind: Part; url?: string; seconds?: number; bytes?: number; words?: Clip['heard'] }>, from: string, path: string, voice?: boolean) {
    const add: Record<Part, Clip[]> = { hook: [], body: [], cta: [], broll: [] }
    for (const p of parts) {
      // B-roll filmed on the phone (Seb, 2026-12-02) goes in the B-roll column as it is.
      if ((p.kind !== 'hook' && p.kind !== 'body' && p.kind !== 'cta' && p.kind !== 'broll') || !p.url) continue
      const name = `${p.label} from ${from}`.slice(0, 120)
      // Cut as sound (split_voice) it is voice only; cut from a talking video it is on camera.
      const how = p.kind === 'broll' || voice === undefined ? {} : voice ? { voice: true, soundOnly: true } : { voice: false, upright: true }
      add[p.kind].push({ key: `${p.kind}:split:${p.label}:${path}`, file: null, name, seconds: p.seconds ?? null, up: { url: p.url, bytes: p.bytes ?? 0, name }, label: p.label, take: path, ...how, ...(Array.isArray(p.words) && p.words.length ? { heard: p.words } : {}) })
    }
    // In the scripts' order (H1, H2, H3), so each column reads like the sheet.
    const byLine = (xs: Clip[]) => (xs.every((x) => x.label) ? [...xs].sort((a, b) => Number(a.label!.slice(1)) - Number(b.label!.slice(1))) : xs)
    setClips((c) => {
      const have = new Set(c.broll.map((x) => x.key))
      return { hook: byLine([...c.hook, ...add.hook]), body: byLine([...c.body, ...add.body]), cta: byLine([...c.cta, ...add.cta]), broll: [...c.broll, ...add.broll.filter((x) => !have.has(x.key))] }
    })
  }

  // YOUR OWN TAKES, AS MANY AS YOU FILMED (Seb, 2026-12-01: "just upload
  // their takes ... could MVP, without a script created by MVP, be able to
  // understand those takes and create videos from the ground up?"). Each take
  // is a whole video or one part; each is heard and sorted into hooks, bodies
  // and CTAs by what is said (lib/voice-split: scripts, else part names said
  // aloud, else meaning, else shape), one after another, each said on its own.
  type Said = { tone: 'ok' | 'warn' | 'bad'; text: string }
  async function splitOne(list: FileList | File[] | null): Promise<boolean> {
    const files = Array.from(list ?? [])
    if (!files.length || splitting) return false
    setSplitSaid(null)
    if (!projectId) { setSplitSaid({ tone: 'bad', text: 'Pick the product first, so the parts belong to this set.' }); return false }
    const said: Said[] = []
    try {
      for (let i = 0; i < files.length && !gone.current; i++) {
        const f = files[i]
        const many = files.length > 1
        const r = await splitFile(f, many ? `${f.name} (${i + 1} of ${files.length}): ` : '')
        said.push(many ? { ...r, text: `${f.name}: ${r.text}` } : r)
        const tone: Said['tone'] = said.some((x) => x.tone === 'bad') ? (said.every((x) => x.tone === 'bad') ? 'bad' : 'warn') : said.some((x) => x.tone === 'warn') ? 'warn' : 'ok'
        setSplitSaid({ tone, text: said.map((x) => x.text).join('\n') })
      }
    } finally { setSplitting(null) }
    return said.length > 0 && !said.some((x) => x.tone === 'bad')
  }

  /** A file only in this browser (a voice recorded here), saved to the computer. */
  function saveLocal(f: File) {
    const url = URL.createObjectURL(f)
    const a = document.createElement('a')
    a.href = url; a.download = f.name
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 30_000)
  }
  /** A voice recorded in MVP, straight into its column (lib/voice-record): its length is known from the recording. */
  // THE TELEPROMPTER ON THE COMPUTER (Seb, 2026-12-02): the script scrolls
  // while the voice is recorded; in one go it is split like any recording,
  // one by one each part goes straight into its column.
  const [prompter, setPrompter] = useState(false)
  // A TELEPROMPTER RECORDING KEPT when it could not be split (Seb, 2026-12-10: no answer came back, and the
  // recording was gone with the teleprompter): sent again, or saved to the computer, never recorded twice.
  const [keptTake, setKeptTake] = useState<File | null>(null)
  const splitKept = (f: File) => { setKeptTake(null); void splitOne([f]).then((ok) => { if (!ok) setKeptTake(f) }) }

  function addRecorded(part: Part, f: File, seconds: number): boolean {
    const sound = part !== 'broll' && isSound(f)
    setClips((c) => ({ ...c, [part]: [...c[part], { key: `${part}:rec:${f.name}:${f.size}:${f.lastModified}`, file: f, name: f.name, seconds: Math.round(seconds * 10) / 10, ...(sound ? { voice: true, soundOnly: true } : {}) }] }))
    return true
  }

  /** B-ROLL ADDED AS A RECORDING (Seb, 2026-12-10: "trying to upload some
   *  b-roll without voice.. now it all failed"): MVP heard no voice in it
   *  (lib/voice-split noVoiceHeard), so it goes in the B-roll column, as
   *  Add b-roll would put it, instead of failing. */
  async function addAsBroll(f: File): Promise<Said> {
    if (!f.type.startsWith('video/') && !VIDEO_NAME.test(f.name)) return { tone: 'bad', text: 'MVP heard no voice in it, and it is not a video, so it was left out.' }
    let facts = await readVideoFacts(f)
    if (!facts.width || !facts.height) { const p = await playerFacts(f); facts = { ...facts, seconds: facts.seconds ?? p.seconds, width: p.width, height: p.height } }
    if (facts.width && facts.height && facts.width > facts.height) return { tone: 'bad', text: 'MVP heard no voice in it, so it is B-roll, but it was filmed sideways. The Video Builder takes vertical 9:16 video only.' }
    const key = `broll:${f.name}:${f.size}:${f.lastModified}`
    setClips((c) => (c.broll.some((x) => x.key === key) ? c : { ...c, broll: [...c.broll, { key, file: f, name: f.name, seconds: facts.seconds }] }))
    return { tone: 'ok', text: 'MVP heard no voice in it, so it went in the B-roll column.' }
  }

  async function splitFile(f: File, tag: string): Promise<Said> {
    // A sound file is cut as a voice in any set (a mixed set); a video follows the set.
    const asVoice = voiceover || isSound(f)
    if (asVoice && !f.type.startsWith('audio/') && !f.type.startsWith('video/') && !VOICE_NAME.test(f.name)) return { tone: 'bad', text: `${f.name} is not a sound or video file.` }
    if (!asVoice && !f.type.startsWith('video/') && !VIDEO_NAME.test(f.name)) return { tone: 'bad', text: `${f.name} is not a video file.` }
    if (f.size > BULK_VIDEO_MAX_BYTES) return { tone: 'bad', text: `${f.name}: ${tooBigWords(f.size)}` }
    if (!asVoice) {
      // Vertical 9:16 only, as every clip in the Video Builder.
      let facts = await readVideoFacts(f)
      if (!facts.width || !facts.height) { const pf = await playerFacts(f); facts = { ...facts, width: pf.width, height: pf.height } }
      if (facts.width && facts.height && facts.width > facts.height) return { tone: 'bad', text: `${f.name} was filmed sideways. The Video Builder takes vertical 9:16 video only.` }
    }
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { tone: 'bad', text: 'Sign in again, then add the recording.' }
    try {
      setSplitting(`${tag}Uploading`)
      const u = await uploadTake(supabase, user.id, f, (sent) => setSplitting(`${tag}Uploading (${Math.min(99, Math.round((sent / Math.max(1, f.size)) * 100))}%)`))
      setSplitting(`${tag}MVP is listening and finding each hook, body and CTA. Usually under a minute.`)
      const ask = (b: Record<string, unknown>, ms: number) => fetchFresh('/api/labs/trybe-studio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(ms), body: JSON.stringify({ projectId, brandId: brand.id, ...b }) })
      // IN THE BACKGROUND (Seb, 2026-12-10: "when I say send to MVP, no answer comes back from MVP"): MVP
      // answers at once with a job and listens after; this page asks how it is going every few seconds,
      // each question short and new, so a connection cut on the way costs one question, not the recording.
      const r = await ask({ action: asVoice ? 'split_voice' : 'split_video', url: u.url, background: true }, 60_000)
      type SplitPartOut = { label: string; kind: Part; url?: string; seconds?: number; bytes?: number; words?: Clip['heard'] }
      type SplitAnswer = { error?: string; words?: string; missing?: string[]; job?: string; parts?: SplitPartOut[]; noVoice?: boolean; state?: string; listening?: boolean }
      const d = await r.json().catch(() => ({})) as SplitAnswer
      if (d.noVoice) return await addAsBroll(f)
      if (!r.ok || (!d.parts && !d.job)) return { tone: 'bad', text: d.error || `MVP answered ${r.status}. Try again.` }
      let parts: SplitPartOut[] = d.parts ?? []
      let found: SplitAnswer = d
      if (d.job) {
        // Listened to on MVP's server, then (a talking take) cut by the video server: asked how it goes.
        let done: SplitAnswer = {}
        let cutting = false
        for (let i = 0; i < 400 && !gone.current; i++) {
          await new Promise((ok) => setTimeout(ok, i < 40 ? 3000 : 5000))
          const st = await ask({ action: 'split_status', job: d.job }, 30_000).then((x) => (x.ok ? x.json() : null)).catch(() => null) as SplitAnswer | null
          if (!st) continue
          if (st.state === 'done' || st.state === 'failed') { done = st; break }
          if (!cutting && !st.listening && st.parts?.length) {
            cutting = true
            const n = st.parts.length
            setSplitting(`${tag}${st.words || `Found ${n} parts.`} The video server is cutting ${n === 1 ? 'it' : `all ${n}`} now: a long video takes a few minutes. Keep this tab open.`)
          }
        }
        if (gone.current) return { tone: 'bad', text: 'Stopped: you left the page before it was cut.' }
        if (done.noVoice) return await addAsBroll(f)
        if (done.state !== 'done' || !done.parts) {
          if (done.state === 'failed' && done.error) return { tone: 'bad', text: done.listening ? done.error : `The video was not cut: ${done.error}` }
          return { tone: 'bad', text: 'MVP did not finish in 30 minutes. Add it again.' }
        }
        parts = done.parts
        found = done
      }
      fillParts(parts, f.name, u.path, asVoice)
      const cut = parts.filter((p) => p.url).length
      if (!cut) return { tone: 'bad', text: `${found.words || ''} None of the parts could be cut. Add it again.`.trim() }
      return { tone: found.missing?.length || cut < parts.length ? 'warn' : 'ok', text: `${found.words || ''}${cut < parts.length ? ` ${parts.length - cut} could not be cut.` : ''} Each part is in its column below: press ${asVoice ? 'Listen' : 'Watch'} to check where it was cut.` }
    } catch (e) {
      // The browser's own words for no answer at all ("Failed to fetch"), said plainly (the upload says its own).
      const msg = e instanceof Error ? e.message : ''
      if (e instanceof Error && e.name === 'TimeoutError') return { tone: 'bad', text: 'MVP did not answer in time, so it was stopped. Add it again.' }
      if (isDropped(msg)) return { tone: 'bad', text: DROPPED_WORDS }
      return { tone: 'bad', text: msg || 'The recording was not split. Try again.' }
    }
  }

  async function pick(part: Part, list: FileList | null) {
    const chosen = Array.from(list ?? [])
    if (!chosen.length) return
    setReading(part); setResult(null)
    const bad: string[] = []
    const ok: Clip[] = []
    for (const f of chosen) {
      // A sound file in any set: voice over B-roll (a mixed set).
      if (part !== 'broll' && isSound(f)) {
        if (f.size > BULK_VIDEO_MAX_BYTES) { bad.push(`${f.name}: ${tooBigWords(f.size)}`); continue }
        const p = await playerFacts(f)
        ok.push({ key: `${part}:${f.name}:${f.size}:${f.lastModified}`, file: f, name: f.name, seconds: p.seconds, voice: true, soundOnly: true })
        continue
      }
      if (voiceover && part !== 'broll') {
        // A video whose sound is used; its shape does not matter, unless it is switched to on camera.
        if (!f.type.startsWith('video/') && !VOICE_NAME.test(f.name)) { bad.push(`${f.name}: not a sound or video file.`); continue }
        if (f.size > BULK_VIDEO_MAX_BYTES) { bad.push(`${f.name}: ${tooBigWords(f.size)}`); continue }
        let vf = await readVideoFacts(f)
        const p = await playerFacts(f)
        if (!vf.width || !vf.height) vf = { ...vf, width: p.width, height: p.height }
        ok.push({ key: `${part}:${f.name}:${f.size}:${f.lastModified}`, file: f, name: f.name, seconds: vf.seconds ?? p.seconds, voice: true, upright: !!(vf.width && vf.height && vf.height >= vf.width) })
        continue
      }
      if (!f.type.startsWith('video/') && !VIDEO_NAME.test(f.name)) { bad.push(`${f.name}: not a video file.`); continue }
      if (f.size > BULK_VIDEO_MAX_BYTES) { bad.push(`${f.name}: ${tooBigWords(f.size)}`); continue }
      let facts = await readVideoFacts(f)
      if (!facts.width || !facts.height) { const p = await playerFacts(f); facts = { ...facts, seconds: facts.seconds ?? p.seconds, width: p.width, height: p.height } }
      // Vertical 9:16 only (Seb, 2026-11-26): a sideways clip is left out and named.
      if (facts.width && facts.height && facts.width > facts.height) { bad.push(`${f.name}: filmed sideways. The Video Builder takes vertical 9:16 video only.`); continue }
      ok.push({ key: `${part}:${f.name}:${f.size}:${f.lastModified}`, file: f, name: f.name, seconds: facts.seconds, ...(part === 'broll' ? {} : { voice: false, upright: true }) })
    }
    setClips((c) => {
      const have = new Set(c[part].map((x) => x.key))
      return { ...c, [part]: [...c[part], ...ok.filter((x) => !have.has(x.key))] }
    })
    setProblems(bad)
    setReading(null)
  }

  const counts = mixCounts(clips.hook.length, clips.body.length, clips.cta.length)
  // Each clip's line: its own (H3) when every clip of its column has one, else its place.
  const lineOf = (part: 'hook' | 'body' | 'cta', i: number) => {
    const col = clips[part]
    const own = col.every((c) => c.label && c.label[0] === LETTER[part]) && new Set(col.map((c) => c.label)).size === col.length
    return own ? col[i].label! : `${LETTER[part]}${i + 1}`
  }
  // MVP'S PLAN (lib/shoot-sheet): the planned videos whose lines are all here.
  const planned = useMemo(() => {
    const at = (part: 'hook' | 'body' | 'cta', id: string) => clips[part].findIndex((_, i) => lineOf(part, i) === id)
    const made: Array<{ h: number; b: number; c: number | null; label: string }> = []
    const waiting: string[] = []
    for (const m of plan) {
      const h = at('hook', m.hook), b = at('body', m.body), c = m.cta ? at('cta', m.cta) : null
      if (h < 0 || b < 0 || c === -1) { waiting.push(`${m.id} needs ${[h < 0 ? m.hook : '', b < 0 ? m.body : '', c === -1 ? m.cta : ''].filter(Boolean).join(' and ')}`); continue }
      made.push({ h, b, c, label: `${m.id} ${m.hook} · ${m.body}${m.cta ? ` · ${m.cta}` : ''}` })
    }
    return { made, waiting }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, clips])
  const combos = useMemo(() => (mode === 'plan' ? planned.made : mixCombos(clips.hook.length, clips.body.length, clips.cta.length, mode)), [clips.hook.length, clips.body.length, clips.cta.length, mode, planned])
  const tooMany = trybeLeft !== null && combos.length > trybeLeft
  const need = useMemo(() => neededClips(trybeLeft !== null ? combos.slice(0, Math.max(0, trybeLeft)) : combos), [combos, trybeLeft])
  /** Voice over B-roll, or on camera: the clip's own choice, else the set's. */
  const voiceOf = (c: Clip) => c.voice ?? voiceover
  const talkClips = [...clips.hook, ...clips.body, ...clips.cta]
  const voiceCount = talkClips.filter(voiceOf).length
  const mixed = voiceCount > 0 && voiceCount < talkClips.length
  const ready = clips.hook.length > 0 && clips.body.length > 0 && (voiceCount === 0 || clips.broll.length > 0)

  async function process() {
    if (!ready || running) return
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { toast.error('Sign in again, then press Process.'); return }
    stop.current = false
    setResult(null)
    const list = trybeLeft !== null ? combos.slice(0, Math.max(0, trybeLeft)) : combos
    const skipped = combos.length - list.length
    // 1. The clips the videos use (lib/studio-clips), and their B-roll, each file uploaded once.
    const need = neededClips(list)
    // No shot twice in one video: hooks, bodies and CTAs each their own B-roll (lib/studio-clips brollPlan).
    // Each clip voice over B-roll or on camera (a mixed set), said per clip.
    const voiceFlags = need.map((c) => voiceOf(clips[c.part][c.i]))
    const shared = brollPlan(need, clips.broll.map((c) => c.seconds), false, voiceFlags)
    const brollOf = shared.clips.map((b) => b.files)
    const needed = new Set<string>()
    need.forEach((c, k) => { needed.add(clips[c.part][c.i].key); for (const r of brollOf[k]) needed.add(clips.broll[r].key) })
    const every = [...clips.hook, ...clips.body, ...clips.cta, ...clips.broll]
    // Parts cut from one recording are in MVP already.
    const all = every.filter((c) => needed.has(c.key) && !c.up && c.file)
    const up = new Map<string, { url: string; bytes: number; name: string }>(every.filter((c) => c.up).map((c) => [c.key, c.up!]))
    for (let i = 0; i < all.length; i++) {
      if (stop.current) { setRunning(null); setResult({ added: 0, clips: 0, failed: ['Nothing was made: you stopped.'], skipped }); return }
      const c = all[i]
      setRunning(`Uploading ${i + 1} of ${all.length}: ${c.name}`)
      try {
        const file = c.file!
        const u = await uploadTake(supabase, user.id, file, (sent) => setRunning(`Uploading ${i + 1} of ${all.length}: ${c.name} (${Math.min(99, Math.round((sent / Math.max(1, file.size)) * 100))}%)`))
        up.set(c.key, { url: u.url, bytes: file.size, name: c.name })
      } catch (e) {
        setRunning(null)
        toast.error(`${c.name}: ${e instanceof Error ? e.message : 'the upload failed.'} Nothing was made: press Process again.`)
        return
      }
    }
    // 2. One call: the clips, each edited once, and the videos put together from them.
    setRunning(`Sending ${need.length} clips and ${list.length} ${list.length === 1 ? 'video' : 'videos'} to MVP`)
    const take = (fs: Array<{ url: string; bytes: number; name: string }>) => ({ url: fs[0].url, name: fs[0].name, bytes: fs[0].bytes, ...(fs.length > 1 ? { more: fs.slice(1).map((f) => ({ url: f.url, name: f.name, bytes: f.bytes })) } : {}) })
    let added = 0, made = 0, longTakes = 0
    const failed: string[] = []
    try {
      const r = await fetch('/api/review-edit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(180_000),
        body: JSON.stringify({
          action: 'studio_set', namePrefix: namePrefix || brand.name, settings,
          studio: { brandId: brand.id, ...(projectId ? { projectId } : {}), ...(voiceover ? { voiceover: true } : {}) },
          clips: need.map((c, k) => ({ label: lineOf(c.part, c.i), voice: voiceFlags[k], review: take([up.get(clips[c.part][c.i].key)!]), ...(clips[c.part][c.i].heard ? { heard: clips[c.part][c.i].heard } : {}), ...(clips[c.part][c.i].take ? { take: clips[c.part][c.i].take } : {}), ...(brollOf[k].length ? { broll: take(brollOf[k].map((x) => up.get(clips.broll[x].key)!)) } : {}), ...(shared.clips[k].ranges ? { brollRanges: shared.clips[k].ranges } : {}) })),
          combos: list.map((cb) => ({ label: cb.label, parts: [lineOf('hook', cb.h), lineOf('body', cb.b), ...(cb.c != null ? [lineOf('cta', cb.c)] : [])] })),
        }),
      })
      const d = await r.json().catch(() => ({})) as { error?: string; clips?: number; videos?: number; longTakes?: number }
      if (r.ok) {
        added = d.videos ?? list.length; made = d.clips ?? need.length; longTakes = d.longTakes ?? 0
        // The phone's recordings are in clips now: only now are they marked used.
        const ids = Array.from(placedTakes.current)
        const marked = await Promise.all(ids.map((id) => markUsed(id)))
        ids.forEach((id, i) => { if (marked[i]) placedTakes.current.delete(id) })
        if (marked.some((ok) => !ok)) toast.error('Your videos were made, but MVP could not mark every phone recording as used, so one may be offered again next time.')
      }
      else failed.push(d.error || `MVP answered ${r.status}. Nothing was made: press Process again.`)
    } catch (e) { failed.push(`${e instanceof Error ? e.message : 'No answer from MVP'}. Nothing may have been made: reload this page before pressing Process again.`) }
    setRunning(null)
    setResult({ added, clips: made, failed, skipped, apart: added ? apartWords(shared.apart) : '', longTakes })
    await onAdded()
  }

  return (
    <div className="space-y-3">
      {phoneErr && <p className="text-[12.5px] inline-flex items-start gap-1.5" style={{ color: AMBER }}><AlertTriangle size={13} className="mt-0.5 shrink-0" /> MVP could not check for recordings sent from your phone: {phoneErr}</p>}
      {(phoneTakes ?? []).map((t) => {
        const cut = t.parts.filter((p) => p.url && (p.kind === 'hook' || p.kind === 'body' || p.kind === 'cta' || p.kind === 'broll'))
        const brollOnly = cut.length > 0 && cut.every((p) => p.kind === 'broll')
        return (
          <div key={t.id} className="rounded-2xl border-2 p-3 flex flex-wrap items-center gap-3" style={{ borderColor: ACCENT, background: 'rgb(var(--brand-rgb) / 0.05)' }}>
            <div className="flex-1 min-w-[16rem]">
              <p className="text-[14px] font-bold">From your phone: {t.name}</p>
              <p className="text-[12.5px]" style={soft}>
                Sent {new Date(t.at).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.{' '}
                {t.state === 'cutting' ? 'MVP is still cutting it on its server: come back in a few minutes.' : brollOnly ? `${cut.length} B-roll clip${cut.length === 1 ? '' : 's'} filmed on your phone, ready for the B-roll column.` : t.recorded ? `${cut.length} part${cut.length === 1 ? '' : 's'} recorded one by one with the teleprompter: ${cut.map((p) => p.label).join(', ')}.` : `${cut.length} part${cut.length === 1 ? '' : 's'} cut: ${cut.map((p) => p.label).join(', ') || 'none'}.`}
                {t.state !== 'cutting' && t.missing.length ? ` Not heard: ${t.missing.join(', ')}.` : ''}
              </p>
            </div>
            {t.state === 'done' && cut.length > 0 && <button onClick={() => void takePhone(t, true)} className={btn} style={{ background: ACCENT, color: '#fff' }}><Check size={14} /> Put them in the columns</button>}
            {t.state !== 'cutting' && <button onClick={() => void takePhone(t, false)} className="text-[12.5px] font-semibold underline" style={soft}>Set aside</button>}
          </div>
        )
      })}
      {/* ONE FILE, EVERY PART (lib/voice-split): a voiceover recording, or a long talking take (Seb, 2026-11-28). */}
      <div className="rounded-2xl border p-3 flex flex-wrap items-center gap-3" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
        <div className="flex-1 min-w-[16rem]">
          <p className="text-[14px] font-bold">{!hasScripts ? (voiceover ? 'Add your recordings' : 'Add your takes') : voiceover ? 'Recorded it all in one go?' : 'Filmed it all in one long take?'}</p>
          {!hasScripts && <p className="text-[12.5px]" style={soft}>No MVP script needed. Add every {voiceover ? 'recording' : 'take'} you made, as many as you like: whole videos, or single hooks, bodies and endings. MVP listens to each one and puts every part in its column.</p>}
          <p className="text-[12.5px]" style={soft}>{voiceover ? 'Add the one recording.' : 'Add the one video, vertical, or a voice recording to play over your B-roll.'} Say it your way: read the scripts, change them, or just talk. MVP listens to what you say, finds the openings, the middle and the endings, keeps the last good take of a line said twice, {voiceover ? 'and puts every part in its column' : 'cuts each one out cleanly, and puts every part in its column'}.</p>
        </div>
        <label className={`${btn} cursor-pointer`} style={{ border: '1px solid var(--border)', color: ACCENT }}>
          {splitting ? <Loader2 size={14} className="animate-spin" /> : voiceover ? <Mic size={14} /> : <Film size={14} />} {!hasScripts ? (voiceover ? 'Add recordings' : 'Add takes') : voiceover ? 'Add one recording' : 'Add one video'}
          <input type="file" multiple accept={VOICE_ACCEPT} className="hidden" disabled={!!splitting || !!running} onChange={(e) => { void splitOne(e.target.files); e.target.value = '' }} />
        </label>
        {/* RECORD IT HERE (Seb, 2026-12-02): the voice from this computer's microphone, then split like an added file. */}
        {voiceover && (
          <div className="flex flex-col gap-2">
            <button type="button" onClick={() => setPrompter(true)} disabled={!!splitting || !!running} className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-semibold self-start disabled:opacity-50" style={{ background: '#DC2626', color: '#fff' }}><Mic size={14} /> Record with the teleprompter</button>
            <VoiceRecorder label="Record here" disabled={!!splitting || !!running} onUse={(f) => splitOne([f])} hint="Or record it here without the script on screen: every hook, body and ending in one go, and MVP puts each part in its column." />
          </div>
        )}
        {prompter && (
          <PromptStudio
            title={namePrefix || brand.name}
            subtitle="Voiceover"
            parts={scripts ? promptParts(scripts) : cueParts()}
            camera={false}
            onAll={(t) => { setPrompter(false); void splitOne([t.file]).then((ok) => { if (!ok) setKeptTake(t.file) }) }}
            onParts={async (takes) => { for (const t of takes) if (t.kind) addRecorded(t.kind, t.file, t.seconds); setPrompter(false); return null }}
            onClose={() => setPrompter(false)}
          />
        )}
        {splitting && <p className="w-full text-[12.5px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={12} className="animate-spin" /> {splitting}</p>}
        {splitSaid && <p className="w-full text-[12.5px] inline-flex items-start gap-1.5 whitespace-pre-line" style={{ color: splitSaid.tone === 'bad' ? RED : splitSaid.tone === 'warn' ? AMBER : 'var(--text)' }}>{splitSaid.tone === 'ok' ? <Check size={13} className="mt-0.5 shrink-0" /> : <AlertTriangle size={13} className="mt-0.5 shrink-0" />} {splitSaid.text}</p>}
        {keptTake && !splitting && (
          <p className="w-full text-[12.5px] flex flex-wrap items-center gap-2" style={{ color: 'var(--text)' }}>
            Your recording is kept on this page, so you do not have to record it again.
            <button type="button" onClick={() => splitKept(keptTake)} disabled={!!running} className="font-semibold disabled:opacity-50" style={{ color: ACCENT }}>Send it again</button>
            <button type="button" onClick={() => saveLocal(keptTake)} className="font-semibold inline-flex items-center gap-1" style={{ color: ACCENT }}><Download size={12} /> Save it to this computer</button>
          </p>
        )}
      </div>
      {/* A MIXED SET (Seb, 2026-12-10): each hook, body and CTA says Face or Voice, and a video can be switched. */}
      <p className="text-[12.5px]" style={soft}>Mix them in one set: a clip marked <b>Face</b> shows you talking, a clip marked <b>Voice</b> plays over your B-roll. A sound file is always Voice; press the mark on a video to switch it.</p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {PARTS.map((p) => (
          <div key={p.id} className="rounded-2xl border p-3 flex flex-col gap-2" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg inline-flex items-center justify-center text-[12px] font-bold" style={{ background: 'rgb(var(--brand-rgb) / 0.10)', color: ACCENT }}>{p.short}</span>
              <p className="text-[14px] font-bold flex-1">{p.title}</p>
              <span className="text-[12px] tabular-nums" style={soft}>{clips[p.id].length}</span>
            </div>
            <p className="text-[12px]" style={soft}>{voiceover ? p.voice : p.says}</p>
            <ul className="space-y-1">
              {clips[p.id].map((c, i) => (
                <li key={c.key} className="flex items-center gap-1.5 text-[12.5px]">
                  <span className="font-semibold tabular-nums" style={{ color: ACCENT }}>{p.id === 'broll' ? '' : `${p.short}${i + 1}`}</span>
                  <span className="truncate flex-1" title={c.name}>{c.name}</span>
                  {c.seconds != null && <span className="tabular-nums" style={soft}>{Math.round(c.seconds)}s</span>}
                  {p.id !== 'broll' && (() => {
                    const v = voiceOf(c)
                    // A sound has no picture; a sideways video cannot fill an upright frame on camera.
                    const fixed = c.soundOnly || (v && c.upright !== true)
                    const why = c.soundOnly ? 'A sound file: it plays over your B-roll.' : v && c.upright !== true ? 'Plays over your B-roll. Only an upright video can be shown on camera.' : v ? 'Plays over your B-roll. Press to show you talking instead.' : 'Shows you talking. Press to play it over your B-roll instead.'
                    return (
                      <button type="button" disabled={!!running || !!fixed} onClick={() => setClips((x) => ({ ...x, [p.id]: x[p.id].map((y) => (y.key === c.key ? { ...y, voice: !v } : y)) }))} title={why} aria-label={`${c.name}: ${v ? 'voice over B-roll' : 'on camera'}. ${why}`} className="rounded-md px-1.5 py-0.5 text-[11px] font-bold disabled:cursor-default" style={v ? { background: 'rgb(var(--brand-rgb) / 0.10)', color: ACCENT } : { border: '1px solid var(--border)', color: 'var(--text)' }}>{v ? 'Voice' : 'Face'}</button>
                    )
                  })()}
                  {c.up && <a href={c.up.url} target="_blank" rel="noopener noreferrer" className="font-semibold" style={{ color: ACCENT }}>{p.id !== 'broll' && (c.soundOnly || (c.voice === undefined && voiceover)) ? 'Listen' : 'Watch'}</a>}
                  {/* KEEP A COPY (Seb, 2026-12-02): a part in MVP, or a voice recorded here, saved to this computer. */}
                  {c.up ? <a href={downloadHref(c.up.url, downloadName(c.name, c.up.url))} className="font-semibold" style={{ color: ACCENT }} aria-label={`Download ${c.name}`}><Download size={12} /></a>
                    : c.file && c.key.includes(':rec:') ? <button type="button" onClick={() => saveLocal(c.file!)} className="font-semibold" style={{ color: ACCENT }} aria-label={`Download ${c.name}`}><Download size={12} /></button> : null}
                  <button onClick={() => setClips((x) => ({ ...x, [p.id]: x[p.id].filter((y) => y.key !== c.key) }))} disabled={!!running} aria-label={`Remove ${c.name}`} style={soft}><X size={12} /></button>
                </li>
              ))}
            </ul>
            <label className={`${btn} justify-center cursor-pointer mt-auto`} style={{ border: '1px dashed var(--border)', color: ACCENT }}>
              {reading === p.id ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Add {p.title.toLowerCase()}
              <input type="file" accept={p.id !== 'broll' ? VOICE_ACCEPT : 'video/*,.mov,.mp4,.m4v'} multiple className="hidden" disabled={!!running || !!reading} onChange={(e) => { void pick(p.id, e.target.files); e.target.value = '' }} />
            </label>
            {p.id !== 'broll' && <VoiceRecorder label={`Record a ${voiceover ? '' : 'voice '}${p.id === 'hook' ? 'hook' : p.id === 'body' ? 'body' : 'CTA'}`} disabled={!!running} onUse={async (f, secs) => addRecorded(p.id, f, secs)} />}
            {p.id === 'broll' && <p className="text-[11.5px]" style={soft}>On your phone? Open TRYBE there and film B-roll straight into this set.</p>}
          </div>
        ))}
      </div>
      {problems.length > 0 && <ul className="text-[12.5px] space-y-0.5" style={{ color: AMBER }}>{problems.map((t) => <li key={t} className="inline-flex items-start gap-1.5"><AlertTriangle size={12} className="mt-0.5 shrink-0" /> {t}</li>)}</ul>}

      {ready && (
        <div className="rounded-2xl border p-3 space-y-2" style={{ borderColor: 'var(--border)' }}>
          <p className="text-[13px] font-semibold">Which videos to make</p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Which videos to make">
            {plan.length > 0 && (
              <button role="radio" aria-checked={mode === 'plan'} onClick={() => setMode('plan')} disabled={!!running} className="rounded-xl px-3 py-2 text-left text-[13px] max-w-[18rem]" style={mode === 'plan' ? { border: `2px solid ${ACCENT}`, background: 'rgb(var(--brand-rgb) / 0.06)' } : { border: '1px solid var(--border)' }}>
                <span className="font-bold block">MVP&rsquo;s plan: {planned.made.length} {planned.made.length === 1 ? 'video' : 'videos'}</span>
                <span className="text-[12px]" style={soft}>Every hook and body read as one script first: only pairs that work.{planned.waiting.length ? ` Waiting for lines: ${planned.waiting.slice(0, 3).join('; ')}.` : ''}</span>
              </button>
            )}
            {(['all', 'pairs', 'once'] as MixMode[]).map((m) => (
              <button key={m} role="radio" aria-checked={mode === m} onClick={() => setMode(m)} disabled={!!running} className="rounded-xl px-3 py-2 text-left text-[13px] max-w-[18rem]" style={mode === m ? { border: `2px solid ${ACCENT}`, background: 'rgb(var(--brand-rgb) / 0.06)' } : { border: '1px solid var(--border)' }}>
                <span className="font-bold block">{MIX_WORDS[m].label}: {counts[m]} {counts[m] === 1 ? 'video' : 'videos'}</span>
                <span className="text-[12px]" style={soft}>{MIX_WORDS[m].says}</span>
              </button>
            ))}
          </div>
          <p className="text-[12.5px]" style={soft}>
            {combos.slice(0, 12).map((c) => c.label).join(', ')}{combos.length > 12 ? ` and ${combos.length - 12} more` : ''}.
            {' '}MVP edits each hook, body and CTA once ({need.length} {need.length === 1 ? 'clip' : 'clips'}), then puts every video together from them.
            {mixed
              ? ` Voice clips play over your B-roll as the whole picture; talking clips keep your face, with B-roll cut in over talking bodies and CTAs${clips.broll.length > 6 ? ', 6 clips each, taking turns' : ''}. No B-roll shot shows twice in one video.`
              : voiceCount > 0
              ? ` Your B-roll is the whole picture, the clips taking turns over your voice${clips.broll.length > 6 ? ', 6 for each part' : ''}.`
              : clips.broll.length > 0 ? ` B-roll goes over the bodies and CTAs${clips.broll.length > 6 ? ', 6 clips each, taking turns' : ''}; the hooks stay on your face.` : ''}
            {' '}Each video uses one of your TRYBE ad edits.
          </p>
          {tooMany && <p className="text-[12.5px]" style={{ color: AMBER }}>You have {trybeLeft} TRYBE ad edits left this month, so only the first {trybeLeft} of these {combos.length} will be made.</p>}
          <div className="flex flex-wrap items-center gap-3">
            <button onClick={() => void process()} disabled={!!running || (trybeLeft !== null && trybeLeft <= 0)} className={btn} style={{ background: ACCENT, color: '#fff', padding: '10px 16px', fontSize: 14 }}>
              {running ? <Loader2 size={15} className="animate-spin" /> : <Wand2 size={15} />} Process {tooMany ? trybeLeft : combos.length} {combos.length === 1 ? 'video' : 'videos'}
            </button>
            {running && <><span className="text-[12.5px]" style={soft}>{running}. Keep this tab open.</span><button onClick={() => { stop.current = true }} className="text-[12.5px] font-semibold underline" style={{ color: RED }}>Stop</button></>}
          </div>
        </div>
      )}
      {!ready && <p className="text-[12.5px] inline-flex items-center gap-1.5" style={soft}><Film size={13} /> {clips.hook.length > 0 && clips.body.length > 0 ? `${voiceCount === 1 ? 'One clip is' : `${voiceCount} clips are`} marked Voice and play over B-roll: add at least one B-roll clip to start.` : voiceover ? 'Add at least one hook, one body and one B-roll clip to start. CTAs are optional.' : 'Add at least one hook and one body to start. CTAs and B-roll are optional. A voice clip needs B-roll to play over.'}</p>}
      {result && (
        <div className="text-[13px] space-y-1">
          <p style={{ color: result.added ? 'var(--text)' : RED }}>{result.added ? `${result.clips} ${result.clips === 1 ? 'clip is' : 'clips are'} in line to be edited, then ${result.added} ${result.added === 1 ? 'video is' : 'videos are'} put together from them. Each shows below as it goes` : 'Nothing was made'}{result.skipped ? `; ${result.skipped} not made, no TRYBE ad edits left` : ''}.</p>
          {/* ONE LONG TAKE AS ONE VIDEO (Labs): said only when it really happened. */}
          {!!result.longTakes && <p className="text-[12.5px]" style={{ color: 'var(--text)' }}>{result.longTakes === result.added ? (result.added === 1 ? 'It is' : `All ${result.added} are`) : `${result.longTakes} of them ${result.longTakes === 1 ? 'is' : 'are'}`} edited from your long take as one video: the last good try of each line kept whole, cut only between lines, with B-roll under the lines it shows (Labs).</p>}
          {result.apart && <p className="text-[12.5px]" style={{ color: /too little/.test(result.apart) ? AMBER : 'var(--text-3)' }}>{result.apart}</p>}
          {result.failed.length > 0 && <ul className="text-[12.5px] space-y-0.5" style={{ color: RED }}>{result.failed.map((t) => <li key={t}>{t}</li>)}</ul>}
        </div>
      )}
    </div>
  )
}
