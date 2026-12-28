'use client'

// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE ON A PHONE (Seb, 2026-12-01: "because scout cannot be run on chrome
// for phone im not sure how viable trybe is with mvp on mobile"; he chose the
// phone companion). SCOUT, the only way MVP reaches a member's TRYBE, is a
// Chrome extension for a computer, and MVP's server never signs in to TRYBE.
// So on a phone or tablet the TRYBE page is this one, built for a phone:
//   1 Waiting      brand invites and unread chats, as SCOUT last read them on
//                  the computer, with when (never a count passed off as live)
//   2 Film         a new video started here (brand, product, how: PhoneNewSet)
//                  or a set made on the computer; a script if wanted
//                  (GetScripts); then the teleprompter (PromptStudio), voice
//                  or front camera, each part one by one or all in one go,
//                  kept for the computer's mixer (lib/voice-split phoneTakes);
//                  then B-roll filmed straight into the set
//   3 Winning      the Top 100 today and this week's winning templates
//   4 Computer     what happens on the computer, said plainly, and a way to
//                  open the full page anyway
// Nothing here talks to SCOUT or TRYBE.

import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, Bell, MessageCircle, Clapperboard, Trophy, Monitor, ArrowLeft, Upload, Check, AlertTriangle, ChevronRight, Camera, Download, Mic, Video, Plus, Minus, Wand2, ScrollText, RotateCcw, Pencil } from 'lucide-react'
import PromptStudio, { type StudioTake } from '@/components/labs/PromptStudio'
import PhoneNewSet from '@/components/labs/PhoneNewSet'
import StudioFromWriter from '@/components/labs/StudioFromWriter'
import { scrollToTop } from '@/components/labs/scroll-top'
import { promptParts, cueParts } from '@/lib/teleprompter'
import { deadlineItems, countdownWords, BUCKET_COLOR, type SavedSample } from '@/lib/trybe-deadline-board'
import { downloadHref, downloadName, FILE_END } from '@/lib/storage-url'
import { createBrowserClient } from '@/lib/supabase/client'
import { uploadTake } from '@/components/review-editor/upload-take'
import { BULK_VIDEO_MAX_BYTES, tooBigWords } from '@/lib/clip-source-limits'
import type { ModularScripts } from '@/lib/studio-scripts'
import { readDirectionFrom, directionWords, rulesStale, type DirectionFrom } from '@/lib/brand-direction'
import TrybeTemplates from '@/components/labs/TrybeTemplates'
import TrybePlanButton from '@/components/trybe/TrybePlanButton'
import { TRYBE_PLAN_LIVE, TRYBE_PLAN_NAME } from '@/lib/trybe-plan'
import { VIDEO_EDITING_OFF_CODE } from '@/lib/video-editing'
import { dueWords } from '@/lib/trybe-sample-deadlines'
import TrybeUpload from '@/components/labs/TrybeUpload'
import { isMvpApp } from '@/lib/mvp-app'
import { useEffectiveTier } from '@/lib/useEffectiveTier'
import { canUsePreview } from '@/lib/labs-preview'

const ACCENT = 'var(--accent)'
const AMBER = '#B45309'
const RED = '#DC2626'
const GREEN = '#15803D'
const soft = { color: 'var(--text-3)' }
const card = 'rounded-2xl border p-4'
const cardStyle = { borderColor: 'var(--border)', background: 'var(--surface)' }
const bigBtn = 'w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-[16px] font-semibold disabled:opacity-60'

/** A clip's length and shape, read by the phone's own player (an upright phone video reads taller than wide). */
/** "2 hooks, 1 body, 1 ending". */
function partsWords(hooks: number, bodies: number, endings: number): string {
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`
  return `${n(hooks, 'hook', 'hooks')}, ${n(bodies, 'body', 'bodies')}, ${n(endings, 'ending', 'endings')}`
}

function clipFacts(file: File): Promise<{ seconds: number | null; width: number | null; height: number | null }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const v = document.createElement('video')
    let done = false
    const finish = (r: { seconds: number | null; width: number | null; height: number | null }) => { if (done) return; done = true; URL.revokeObjectURL(url); resolve(r) }
    v.preload = 'metadata'; v.muted = true; v.playsInline = true
    v.onloadedmetadata = () => finish({ seconds: Number.isFinite(v.duration) ? v.duration : null, width: v.videoWidth || null, height: v.videoHeight || null })
    v.onerror = () => finish({ seconds: null, width: null, height: null })
    setTimeout(() => finish({ seconds: null, width: null, height: null }), 8000)
    v.src = url
  })
}

/** "3 hours ago", for what SCOUT last read on the computer. */
export function agoWords(at: string | null, now = Date.now()): string {
  const t = at ? Date.parse(at) : NaN
  if (!Number.isFinite(t)) return ''
  const m = Math.max(0, Math.round((now - t) / 60_000))
  if (m < 2) return 'just now'
  if (m < 60) return `${m} minutes ago`
  const h = Math.round(m / 60)
  if (h < 48) return `${h} hour${h === 1 ? '' : 's'} ago`
  return `${Math.round(h / 24)} days ago`
}

async function post(url: string, body: Record<string, unknown>, ms = 30_000) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) })
  const d = await r.json().catch(() => ({}))
  return { ok: r.ok, status: r.status, d: d as Record<string, unknown> }
}

interface Alerts { unread: number | null; names: string[]; checkedAt: string | null; invites: number | null; inviteNames: string[]; invitesCheckedAt: string | null; invitesError?: string; error?: string; samplesDue?: number | null; dueNames?: string[]; nextDueAt?: string | null; nextDueEstimated?: boolean; dueError?: string; sampleScore?: { score: number; fulfilled: number | null; total: number | null; from: 'trybe' | 'mvp'; checkedAt: string | null } | null }
interface PhoneSet { id: string; brandId: string; brandName: string | null; product: string; videoType: 'talking' | 'voiceover'; scripts: ModularScripts | null; updatedAt: string }
interface WaitingTake { id: string; at: string; name: string; state: 'cutting' | 'done' | 'failed'; missing: string[]; parts: Array<{ label: string; kind: string; url?: string }> }
interface TopRow { id: string; today: number | null; runNow: number; move: number | null }

export default function TrybePhone({ onFull }: { onFull: () => void }) {
  // Inside MVP Creator Studio the app stands in for SCOUT, so a finished
  // video can go to a brand from here (lib/mvp-app). Admin only for now.
  const tier = useEffectiveTier()
  const [inApp, setInApp] = useState(false)
  useEffect(() => { setInApp(isMvpApp()) }, [])
  const appSend = inApp && tier !== null && canUsePreview('trybe_app_send', tier)
  const [set, setSet] = useState<PhoneSet | null>(null)
  const [starting, setStarting] = useState(false)
  // Each screen opens at its top, never as far down as the last one was scrolled.
  const root = useRef<HTMLDivElement | null>(null)
  const view = set ? `set:${set.id}` : starting ? 'new' : 'home'
  const firstView = useRef(true)
  useEffect(() => { if (firstView.current) { firstView.current = false; return } scrollToTop(root.current) }, [view])
  return (
    <div ref={root} className="max-w-xl mx-auto space-y-4 pb-10" style={{ color: 'var(--text)' }}>
      {set ? <SetView key={set.id} set={set} onBack={() => setSet(null)} /> : starting ? <PhoneNewSet onBack={() => setStarting(false)} onMade={(s) => { setStarting(false); setSet(s) }} /> : (
        <>
          <section className={card} style={cardStyle}>
            <h1 className="text-[22px] font-semibold leading-tight">TRYBE on your phone</h1>
            <p className="text-[15px] mt-1.5" style={{ color: 'var(--text-2, var(--text))' }}>
              Start a video, get a script, and record it with the teleprompter: your voice, or you on camera. Then film the B-roll. {appSend ? 'Send a finished video to a brand below, right from this app.' : 'Sending to brands happens on your computer, where SCOUT runs.'}
            </p>
          </section>
          <Deadlines />
          <Film onOpen={setSet} onNew={() => setStarting(true)} />
          {appSend && <AppSend />}
          <Waiting />
          <Winning />
          <OnComputer onFull={onFull} />
        </>
      )}
    </div>
  )
}

/** DEADLINES FIRST (Seb, 2026-12-02: "super important and needs to be
 *  prominent"): the sample videos owed within 7 days or late, soonest first,
 *  as MVP kept them from TRYBE (lib/trybe-deadline-board). Shown only when
 *  something is due; a read that failed is said. */
function Deadlines() {
  const [rows, setRows] = useState<SavedSample[] | null>(null)
  const [err, setErr] = useState(false)
  useEffect(() => {
    fetch('/api/labs/trybe/samples', { cache: 'no-store', signal: AbortSignal.timeout(20_000) })
      .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok || !Array.isArray(d.samples)) throw new Error('not read'); setRows(d.samples as SavedSample[]) })
      .catch(() => setErr(true))
  }, [])
  if (err) return <p className="text-[13px] px-1" style={{ color: AMBER }}>MVP could not read your sample deadlines just now.</p>
  const items = rows ? deadlineItems(rows, null).filter((x) => x.days <= 7) : []
  if (!items.length) return null
  const urgent = items.filter((x) => x.days <= 3).length
  return (
    <section className={card} style={{ ...cardStyle, borderColor: urgent ? '#DC2626' : 'var(--border)', borderWidth: urgent ? 2 : 1 }} aria-label="Deadlines">
      <h2 className="text-[18px] font-semibold" style={{ color: urgent ? '#DC2626' : 'var(--text)' }}>Deadlines: {urgent ? `${urgent} late or due within 3 days` : `${items.length} due this week`}</h2>
      <ul className="mt-2.5 grid gap-2">
        {items.slice(0, 6).map((x) => (
          <li key={x.key} className="flex items-center gap-3 rounded-xl border px-3 py-2.5" style={{ borderColor: x.days <= 3 ? BUCKET_COLOR[x.bucket] : 'var(--border)' }}>
            <span className="shrink-0 rounded-lg px-2 py-1 text-[13px] font-semibold text-center min-w-[6.2rem]" style={{ background: BUCKET_COLOR[x.bucket], color: '#fff' }}>{countdownWords(x.days)}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold truncate">{x.product}</span>
              <span className="block text-[13px]" style={soft}>{x.brand}</span>
            </span>
          </li>
        ))}
      </ul>
      {items.length > 6 && <p className="text-[13px] mt-2" style={soft}>And {items.length - 6} more. Every deadline is under Home, Deadlines, on your computer.</p>}
    </section>
  )
}

/** 1. What is waiting, as SCOUT last read it on the computer. */
function Waiting() {
  const [a, setA] = useState<Alerts | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    fetch('/api/labs/trybe/alerts', { signal: AbortSignal.timeout(20_000) })
      .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) setErr(d.error || `MVP answered ${r.status}`); else setA(d as Alerts) })
      .catch((e) => setErr(e instanceof Error ? e.message : 'no answer'))
  }, [])
  const row = (icon: React.ReactNode, label: string, n: number | null, names: string[], at: string | null, extra?: string) => (
    <li className="flex gap-3 py-2.5 border-t first:border-t-0" style={{ borderColor: 'var(--border)' }}>
      <span className="mt-0.5 shrink-0" style={{ color: ACCENT }}>{icon}</span>
      <div className="min-w-0">
        <p className="text-[16px] font-semibold">{label}: {n == null ? <span style={soft}>not read lately</span> : n === 0 ? 'none' : n}</p>
        {n ? <p className="text-[14px]" style={soft}>{names.slice(0, 4).join(', ')}{names.length > 4 ? ` and ${names.length - 4} more` : ''}</p> : null}
        <p className="text-[13px]" style={soft}>
          {extra || (n == null
            ? (at ? `Last read by SCOUT on your computer ${agoWords(at)}. Open TRYBE on your computer to read them again.` : 'Not read yet. Open TRYBE on your computer once and SCOUT reads them.')
            : `As SCOUT read them on your computer ${agoWords(at)}.`)}
        </p>
      </div>
    </li>
  )
  return (
    <section className={card} style={cardStyle} aria-label="Waiting for you">
      <h2 className="text-[18px] font-semibold">Waiting for you</h2>
      {err && <p className="text-[14px] mt-2 inline-flex items-start gap-1.5" style={{ color: AMBER }}><AlertTriangle size={15} className="mt-0.5 shrink-0" /> MVP could not read what is waiting: {err}</p>}
      {!a && !err && <p className="text-[14px] mt-2 inline-flex items-center gap-1.5" style={soft}><Loader2 size={14} className="animate-spin" /> Reading...</p>}
      {a && (
        <ul className="mt-1">
          {row(<Bell size={18} />, 'Brand invites', a.invites, a.inviteNames || [], a.invitesCheckedAt, a.invitesError)}
          {row(<MessageCircle size={18} />, 'Unread chats', a.unread, a.names || [], a.checkedAt, a.error)}
          {/* SAMPLE VIDEOS DUE (lib/trybe-sample-deadlines; Seb, 2026-12-01). */}
          <li className="flex gap-3 py-2.5 border-t" style={{ borderColor: 'var(--border)' }}>
            <span className="mt-0.5 shrink-0" style={{ color: ACCENT }}><Clapperboard size={18} /></span>
            <div className="min-w-0">
              <p className="text-[16px] font-semibold">Sample videos due: {a.samplesDue == null ? <span style={soft}>not read yet</span> : a.samplesDue === 0 ? 'none soon' : a.samplesDue}</p>
              {a.samplesDue ? <p className="text-[14px]" style={{ color: AMBER }}>{dueWords(a.nextDueAt ?? null, !a.nextDueEstimated)}{a.dueNames?.[0] ? ` for ${a.dueNames[0]}` : ''}{a.samplesDue > 1 ? `, and ${a.samplesDue - 1} more` : ''}</p> : null}
              <p className="text-[13px]" style={soft}>{a.dueError || (a.samplesDue == null ? 'Open This week on TRYBE on your computer once and MVP keeps each sample\u2019s due date.' : 'Due within 3 days, from your TRYBE sample requests. Send a recording above, or upload on your computer.')}</p>
              {a.sampleScore && <p className="text-[13px] mt-0.5" style={soft}>{a.sampleScore.from === 'trybe' ? 'Your sample score on TRYBE' : 'Your sample score, as MVP counts it'}: <b style={{ color: 'var(--text)' }}>{a.sampleScore.score}</b>{a.sampleScore.fulfilled != null && a.sampleScore.total != null ? ` (${a.sampleScore.fulfilled} of ${a.sampleScore.total})` : ''}{a.sampleScore.checkedAt ? `, read ${agoWords(a.sampleScore.checkedAt)}` : ''}.</p>}
            </div>
          </li>
        </ul>
      )}
      <p className="text-[13px] mt-2" style={soft}>Answering them happens on your computer, where SCOUT opens each chat on TRYBE.</p>
    </section>
  )
}

/** 2. The Video Builder's sets, to film from. */
function Film({ onOpen, onNew }: { onOpen: (s: PhoneSet) => void; onNew: () => void }) {
  const [sets, setSets] = useState<PhoneSet[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [locked, setLocked] = useState(false)
  // Video editing switched off (lib/video-editing): said as that, never as a plan to buy.
  const [off, setOff] = useState<string | null>(null)
  useEffect(() => {
    post('/api/labs/trybe-studio', { action: 'projects' }).then(({ ok, status, d }) => {
      if (status === 403 && d.code === VIDEO_EDITING_OFF_CODE) { setOff(String(d.error || '')); return }
      if (status === 403) { setLocked(true); return }
      if (!ok) { setErr(String(d.error || `MVP answered ${status}`)); return }
      setSets(Array.isArray(d.projects) ? d.projects as PhoneSet[] : [])
    }).catch((e) => setErr(e instanceof Error ? e.message : 'no answer'))
  }, [])
  return (
    <section className={card} style={cardStyle} aria-label="Film">
      <h2 className="text-[18px] font-semibold inline-flex items-center gap-2"><Clapperboard size={18} style={{ color: ACCENT }} /> Film</h2>
      {locked && (
        <div className="mt-2 space-y-3">
          <p className="text-[15px]">The Video Builder writes your scripts, then cuts your recordings into finished videos. It comes with {TRYBE_PLAN_NAME} and MVP Pro.</p>
          {TRYBE_PLAN_LIVE && <TrybePlanButton accent="#008080" />}
        </div>
      )}
      {off && <p className="text-[15px] mt-2">{off}</p>}
      {err && <p className="text-[14px] mt-2 inline-flex items-start gap-1.5" style={{ color: AMBER }}><AlertTriangle size={15} className="mt-0.5 shrink-0" /> MVP could not read your video sets: {err}</p>}
      {!sets && !err && !locked && !off && <p className="text-[14px] mt-2 inline-flex items-center gap-1.5" style={soft}><Loader2 size={14} className="animate-spin" /> Reading your video sets...</p>}
      {/* START HERE (Seb, 2026-12-02): brand, product, script, teleprompter, all on the phone. */}
      {!locked && !err && !off && (
        <button onClick={onNew} className={`${bigBtn} mt-3`} style={{ background: ACCENT, color: '#fff' }}><Plus size={19} /> New video</button>
      )}
      {sets && sets.length === 0 && <p className="text-[14px] mt-2" style={soft}>Pick the brand and the product, get a script if you want one, and record with the teleprompter.</p>}
      {sets && sets.length > 0 && (
        <>
          <p className="text-[14px] mt-4" style={soft}>Or open a set to record into it:</p>
          <ul className="mt-2 grid gap-2">
            {sets.map((s) => (
              <li key={s.id}>
                <button onClick={() => onOpen(s)} className="w-full text-left rounded-xl border px-3.5 py-3 min-h-[64px] flex items-center gap-3" style={{ borderColor: 'var(--border)' }}>
                  <span className="w-10 h-10 shrink-0 rounded-full inline-flex items-center justify-center" style={{ background: 'rgb(var(--brand-rgb) / 0.10)', color: ACCENT }} aria-hidden>{s.videoType === 'voiceover' ? <Mic size={18} /> : <Video size={18} />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] font-semibold truncate">{s.brandName || 'A brand'}: {s.product}</span>
                    <span className="block text-[13px]" style={soft}>
                      {s.videoType === 'voiceover' ? 'Voiceover' : 'Talking to camera'} · {s.scripts ? partsWords(s.scripts.hooks.length, s.scripts.bodies.length, s.scripts.ctas.length) : 'No scripts yet'}
                    </span>
                  </span>
                  <ChevronRight size={18} style={soft} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

/** One set: its scripts to film from, and the recording sent from the phone. */
function SetView({ set, onBack }: { set: PhoneSet; onBack: () => void }) {
  const [s, setScripts] = useState<ModularScripts | null>(set.scripts)
  // What a script written here followed: the brand's brief and chat (lib/brand-direction).
  const [followed, setFollowed] = useState<DirectionFrom | null>(null)
  const voice = set.videoType === 'voiceover'
  const [studio, setStudio] = useState(false)
  // A take recorded in one go whose sending failed, kept here to send again or save.
  const [unsent, setUnsent] = useState<StudioTake | null>(null)
  const [nextRoll, setNextRoll] = useState(false)
  const rollRef = useRef<HTMLElement | null>(null)
  // Changing the script on the phone: one part edited, or a new script.
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [editBusy, setEditBusy] = useState(false)
  const [editNote, setEditNote] = useState<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null)
  const [newScript, setNewScript] = useState(false)
  async function saveEdit(id: string) {
    setEditBusy(true); setEditNote(null)
    try {
      const r = await post('/api/labs/trybe-studio', { action: 'scripts_edit', projectId: set.id, edits: [{ id, say: draft }] }, 30_000)
      const d = r.d as { error?: string; project?: { scripts?: ModularScripts | null }; broken?: string[] }
      if (!r.ok || !d.project?.scripts) throw new Error(d.error || `MVP answered ${r.status}`)
      setScripts(d.project.scripts); setEditing(null)
      setEditNote(d.broken?.length ? { tone: 'warn', text: `Saved, on your computer too. The script now breaks a brand rule: ${d.broken.join(' ')}` } : { tone: 'ok', text: `${id} saved, on your computer too. The teleprompter reads it from now on.` })
    } catch (e) { setEditNote({ tone: 'bad', text: `Not saved: ${e instanceof Error ? e.message : 'no answer'}. Try again.` }) } finally { setEditBusy(false) }
  }
  const [supabase] = useState(() => createBrowserClient())
  const [busy, setBusy] = useState<string | null>(null)
  const [said, setSaid] = useState<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null)
  const [waiting, setWaiting] = useState<WaitingTake[] | null>(null)
  const gone = useRef(false)
  useEffect(() => () => { gone.current = true }, [])

  const loadWaiting = useCallback(() => {
    post('/api/labs/trybe-studio', { action: 'takes', projectId: set.id }).then(({ ok, d }) => { if (ok && !gone.current) setWaiting(Array.isArray(d.takes) ? d.takes as WaitingTake[] : []) }).catch(() => null)
  }, [set.id])
  useEffect(() => { loadWaiting() }, [loadWaiting])

  /** Sends one recording to be split; true once MVP has its parts (a voice recorded here is then cleared). */
  async function send(list: FileList | File[] | null): Promise<boolean> {
    const f = list?.[0]
    if (!f || busy) return false
    setSaid(null)
    if (voice ? !f.type.startsWith('audio/') && !f.type.startsWith('video/') : !f.type.startsWith('video/')) { setSaid({ tone: 'bad', text: `${f.name} is not ${voice ? 'a sound or video file' : 'a video'}.` }); return false }
    if (f.size > BULK_VIDEO_MAX_BYTES) { setSaid({ tone: 'bad', text: `${f.name}: ${tooBigWords(f.size)}` }); return false }
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { setSaid({ tone: 'bad', text: 'Sign in again, then send the recording.' }); return false }
    try {
      setBusy('Uploading your recording')
      const u = await uploadTake(supabase, user.id, f, (sent) => setBusy(`Uploading your recording (${Math.min(99, Math.round((sent / Math.max(1, f.size)) * 100))}%)`))
      setBusy('MVP is listening and finding each hook, body and ending. Usually under a minute.')
      const r = await post('/api/labs/trybe-studio', { action: voice ? 'split_voice' : 'split_video', projectId: set.id, brandId: set.brandId, url: u.url, from: 'phone', name: f.name }, 290_000)
      const d = r.d as { error?: string; words?: string; missing?: string[]; job?: string; parts?: Array<{ label: string; url?: string }> }
      if (!r.ok || !d.parts) { setSaid({ tone: 'bad', text: d.error || `MVP answered ${r.status}. Send it again.` }); return false }
      const heard = d.parts.map((p) => p.label)
      const notHeard = d.missing?.length ? ` Not heard: ${d.missing.join(', ')}. Film ${d.missing.length === 1 ? 'it' : 'them'} again and send that recording too.` : ''
      if (d.job) {
        // A talking take is cut on MVP's server in the background; it waits for the computer either way.
        setSaid({ tone: d.missing?.length ? 'warn' : 'ok', text: `MVP heard ${heard.join(', ')}.${notHeard} The video server is cutting them now. You can close this: the parts wait in this set on your computer for 7 days.` })
        setBusy(null)
        for (let i = 0; i < 120 && !gone.current; i++) {
          await new Promise((ok) => setTimeout(ok, 5000))
          const st = await post('/api/labs/trybe-studio', { action: 'split_status', projectId: set.id, job: d.job }).catch(() => null)
          const state = st?.d?.state
          if (state === 'done') { setSaid({ tone: d.missing?.length ? 'warn' : 'ok', text: `Cut: ${heard.join(', ')}.${notHeard} They are waiting in this set on your computer: open Videos, Current edits there and press Make the videos.` }); loadWaiting(); return true }
          if (state === 'failed') { setSaid({ tone: 'bad', text: `The video was not cut: ${String(st?.d?.error || 'the video server gave no reason')}. Send it again.` }); return false }
        }
        return true
      }
      const cut = d.parts.filter((p) => p.url).length
      setSaid({ tone: d.missing?.length || cut < d.parts.length ? 'warn' : 'ok', text: `Cut: ${heard.join(', ')}.${cut < d.parts.length ? ` ${d.parts.length - cut} could not be cut.` : ''}${notHeard} They are waiting in this set on your computer: open Videos, Current edits there and press Make the videos.` })
      loadWaiting()
      return true
    } catch (e) {
      setSaid({ tone: 'bad', text: e instanceof Error ? e.message : 'The recording was not sent. Send it again.' })
      return false
    } finally { setBusy(null) }
  }

  // B-ROLL FILMED HERE (Seb, 2026-12-02: "shoot broll with their phone and
  // record right away to the project on mvp"): each clip uploaded to this
  // set and kept for the computer's B-roll column (action phone_broll),
  // vertical only, as every Video Builder clip.
  const [rollBusy, setRollBusy] = useState<string | null>(null)
  const [rollSaid, setRollSaid] = useState<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null)
  async function sendBroll(list: FileList | null) {
    const files = Array.from(list ?? []).slice(0, 20)
    if (!files.length || rollBusy) return
    setRollSaid(null)
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { setRollSaid({ tone: 'bad', text: 'Sign in again, then add the B-roll.' }); return }
    const bad: string[] = []
    const clips: Array<{ url: string; name: string; seconds: number | null; bytes: number; width: number | null; height: number | null }> = []
    try {
      for (const [i, f] of files.entries()) {
        const of = files.length > 1 ? ` ${i + 1} of ${files.length}` : ''
        if (!f.type.startsWith('video/') && !/\.(mov|mp4|m4v)$/i.test(f.name)) { bad.push(`${f.name}: not a video.`); continue }
        if (f.size > BULK_VIDEO_MAX_BYTES) { bad.push(`${f.name}: ${tooBigWords(f.size)}`); continue }
        const facts = await clipFacts(f)
        if (facts.width && facts.height && facts.width > facts.height) { bad.push(`${f.name}: filmed sideways. Hold the phone upright and film it again.`); continue }
        setRollBusy(`Uploading B-roll${of}`)
        const u = await uploadTake(supabase, user.id, f, (sent) => setRollBusy(`Uploading B-roll${of} (${Math.min(99, Math.round((sent / Math.max(1, f.size)) * 100))}%)`))
        clips.push({ url: u.url, name: f.name, seconds: facts.seconds, bytes: f.size, width: facts.width, height: facts.height })
      }
      if (!clips.length) { setRollSaid({ tone: 'bad', text: bad.join(' ') || 'No clip was added.' }); return }
      setRollBusy('Saving to this set')
      const r = await post('/api/labs/trybe-studio', { action: 'phone_broll', projectId: set.id, clips }, 30_000)
      if (!r.ok) { setRollSaid({ tone: 'bad', text: String((r.d as { error?: string }).error || `MVP answered ${r.status}. Add it again.`) }); return }
      setRollSaid({ tone: bad.length ? 'warn' : 'ok', text: `${clips.length} B-roll clip${clips.length === 1 ? '' : 's'} saved to this set. On your computer, open the Video Builder and press Put them in the columns.${bad.length ? ` Left out: ${bad.join(' ')}` : ''}` })
      loadWaiting()
    } catch (e) {
      setRollSaid({ tone: 'bad', text: `${e instanceof Error ? e.message : 'The B-roll was not saved.'}${clips.length ? ` ${clips.length} clip${clips.length === 1 ? ' was' : 's were'} uploaded but not saved to the set: add ${clips.length === 1 ? 'it' : 'them'} again.` : ''}` })
    } finally { setRollBusy(null) }
  }

  // THE TELEPROMPTER'S TAKES (components/labs/PromptStudio).
  // In one go: the one take, sent to be split, kept here when it fails.
  async function sendAll(t: StudioTake) {
    setStudio(false); setUnsent(null); setNextRoll(false)
    const ok = await send([t.file])
    if (ok) { URL.revokeObjectURL(t.url); setNextRoll(true) } else setUnsent(t)
  }
  // One by one: each part uploaded, then kept for the set as it is (nothing to cut).
  async function sendRecorded(takes: StudioTake[], progress: (text: string) => void): Promise<string | null> {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return 'Sign in again, then send the parts.'
    const parts: Array<Record<string, unknown>> = []
    try {
      for (const [i, t] of takes.entries()) {
        if (!t.label || !t.kind) continue
        if (t.file.size > BULK_VIDEO_MAX_BYTES) return `${t.title}: ${tooBigWords(t.file.size)}`
        const of = `${i + 1} of ${takes.length}`
        progress(`Uploading ${t.title} (${of})`)
        const u = await uploadTake(supabase, user.id, t.file, (sent) => progress(`Uploading ${t.title} (${of}), ${Math.min(99, Math.round((sent / Math.max(1, t.file.size)) * 100))}%`))
        parts.push({ label: t.label, kind: t.kind, url: u.url, seconds: t.seconds, bytes: t.file.size, width: t.width, height: t.height, video: !voice })
      }
    } catch (e) {
      return `${e instanceof Error ? e.message : 'The upload stopped.'}${parts.length ? ` ${parts.length} of ${takes.length} uploaded, none saved to the set yet: send them again.` : ''}`
    }
    progress('Saving to this set')
    const r = await post('/api/labs/trybe-studio', { action: 'phone_parts', projectId: set.id, parts }, 30_000).catch(() => null)
    if (!r || !r.ok) return String((r?.d as { error?: string } | undefined)?.error || 'MVP did not answer. Send them again.')
    setStudio(false)
    setSaid({ tone: 'ok', text: `${parts.length} part${parts.length === 1 ? '' : 's'} saved to this set: ${parts.map((p) => p.label).join(', ')}. They wait on your computer: open Videos, Current edits there and press Make the videos.` })
    for (const t of takes) URL.revokeObjectURL(t.url)
    setNextRoll(true)
    loadWaiting()
    return null
  }

  const waitingNow = (waiting ?? []).filter((t) => t.state !== 'failed')
  const rollTakes = waitingNow.filter((t) => t.parts.length > 0 && t.parts.every((p) => p.kind === 'broll'))
  const voiceTakes = waitingNow.filter((t) => !rollTakes.includes(t))
  const rollCount = rollTakes.reduce((n, t) => n + t.parts.filter((p) => p.url).length, 0)
  const voiceParts = voiceTakes.filter((t) => t.state === 'done').flatMap((t) => t.parts.filter((p) => p.url).map((p) => p.label))
  const shots = s?.broll ?? []
  const lines = s ? [
    ...s.hooks.map((h) => ({ id: h.id, kind: 'Hook', say: h.say })),
    ...s.bodies.map((b) => ({ id: b.id, kind: 'Body', say: b.lines.map((l) => l.say).join('\n') })),
    ...s.ctas.map((c) => ({ id: c.id, kind: 'Ending', say: c.say })),
  ] : []
  const chip = (done: boolean, text: string) => (
    <span className="shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[13px] font-semibold" style={done ? { background: 'rgb(var(--brand-rgb) / 0.12)', color: ACCENT } : { background: 'var(--surface-2, rgba(0,0,0,.05))', color: 'var(--text-3)' }}>
      {done && <Check size={13} />} {text}
    </span>
  )
  const step = (n: number, title: string, status: React.ReactNode) => (
    <div className="flex items-center gap-3">
      <span className="w-8 h-8 shrink-0 rounded-full inline-flex items-center justify-center text-[15px] font-semibold" style={{ background: ACCENT, color: '#fff' }} aria-hidden>{n}</span>
      <h2 className="text-[19px] font-semibold leading-tight flex-1 min-w-0">{title}</h2>
      {status}
    </div>
  )
  const note = (x: { tone: 'ok' | 'warn' | 'bad'; text: string } | null) => x && (
    <p className="text-[14px] mt-3 flex items-start gap-1.5 rounded-xl px-3 py-2.5" style={{ color: x.tone === 'bad' ? RED : x.tone === 'warn' ? AMBER : 'var(--text)', background: x.tone === 'ok' ? 'rgb(var(--brand-rgb) / 0.07)' : 'transparent', border: x.tone === 'ok' ? 'none' : '1px solid currentColor' }}>
      {x.tone === 'ok' ? <Check size={16} className="mt-0.5 shrink-0" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0" />} <span>{x.text}</span>
    </p>
  )
  const working = (text: string | null) => text && <p className="text-[14px] mt-3 flex items-start gap-1.5" style={soft}><Loader2 size={15} className="animate-spin mt-0.5 shrink-0" /> <span>{text}</span></p>
  const pill = 'inline-flex items-center gap-1.5 rounded-full border px-3.5 min-h-[42px] text-[14px] font-semibold'

  return (
    <>
      {/* THE SET ON A PHONE (Seb, 2026-12-02: "make it look better and easy to use on a phone browser"):
          three steps, each with one big button, the lines to read right above the record button. */}
      <div className="flex items-center gap-2">
        <button onClick={onBack} aria-label="All sets" className="w-11 h-11 -ml-2 shrink-0 inline-flex items-center justify-center rounded-full" style={{ color: ACCENT }}><ArrowLeft size={22} /></button>
        <div className="min-w-0">
          <h1 className="text-[20px] font-semibold leading-tight truncate">{set.brandName || 'A brand'}: {set.product}</h1>
          <p className="text-[13px]" style={soft}>{voice ? 'Voiceover video' : 'Talking to camera, vertical'}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5" aria-label="Progress">
        {chip(voiceParts.length > 0, voice ? (voiceParts.length ? 'Voice recorded' : 'Voice') : (voiceParts.length ? 'Take sent' : 'Take'))}
        {chip(rollCount > 0, rollCount ? `${rollCount} B-roll clip${rollCount === 1 ? '' : 's'}` : 'B-roll')}
        {chip(false, 'Then Current edits on your computer')}
      </div>

      <section className={card} style={cardStyle} aria-label={voice ? 'Record your voice' : 'Film your take'}>
        {step(1, voice ? 'Record your voice' : 'Film your take', voiceParts.length ? chip(true, voiceParts.join(' ')) : null)}
        {/* THE SCRIPT (Seb, 2026-12-02: "they get, if they want, a script"). */}
        {!s && <GetScripts set={set} onScripts={(x, f) => { setScripts(x); setFollowed(f) }} />}
        {/* CHANGE IT ON THE PHONE (Seb, 2026-12-02: "to be able to change the
            script and update it, or at least get a new script"): each part
            edited where it is, or a whole new script with a new B-roll list. */}
        {lines.length > 0 && !newScript && (
          <details className="mt-3 rounded-xl" style={{ background: 'rgb(var(--brand-rgb) / 0.05)' }}>
            <summary className="cursor-pointer px-3.5 py-3 text-[15px] font-semibold" style={{ color: ACCENT }}>The script ({lines.length} parts): read it or change it</summary>
            <ol className="px-3.5 pb-3.5 grid gap-3">
              {lines.map((l) => (
                <li key={l.id}>
                  <div className="flex items-center gap-2">
                    <p className="text-[12px] font-semibold flex-1" style={{ color: ACCENT }}>{l.id} · {l.kind}</p>
                    {editing !== l.id && <button onClick={() => { setEditing(l.id); setDraft(l.say); setEditNote(null) }} disabled={!!editBusy} className="inline-flex items-center gap-1 rounded-full border px-3 min-h-[34px] text-[13px] font-semibold" style={{ borderColor: 'var(--border)', color: ACCENT }}><Pencil size={13} /> Edit</button>}
                  </div>
                  {editing === l.id ? (
                    <div className="mt-1.5 grid gap-2">
                      <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={l.kind === 'Body' ? 6 : 3} className="w-full rounded-xl border px-3 py-2.5 text-[16px] leading-snug bg-transparent" style={{ borderColor: ACCENT }} autoFocus />
                      {l.kind === 'Body' && <p className="text-[13px]" style={soft}>One line per line: each is read on its own.</p>}
                      <div className="grid grid-cols-2 gap-2">
                        <button onClick={() => { setEditing(null); setEditNote(null) }} disabled={!!editBusy} className="rounded-xl border min-h-[46px] text-[15px] font-semibold" style={{ borderColor: 'var(--border)' }}>Cancel</button>
                        <button onClick={() => void saveEdit(l.id)} disabled={!!editBusy || !draft.trim()} className="rounded-xl min-h-[46px] text-[15px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50" style={{ background: ACCENT, color: '#fff' }}>{editBusy ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} Save</button>
                      </div>
                    </div>
                  ) : <p className="text-[17px] leading-snug whitespace-pre-line">{l.say}</p>}
                </li>
              ))}
            </ol>
          </details>
        )}
        {!newScript && note(editNote)}
        {/* WHAT THE SCRIPT FOLLOWED: the brand's brief and chat, or that MVP had none. */}
        {s && !newScript && followed && (() => {
          const w = directionWords(followed, set.brandName || 'the brand')
          return <p className="text-[13px] mt-2 flex items-start gap-1.5" style={{ color: w.tone === 'ok' ? GREEN : AMBER }}>{w.tone === 'ok' ? <MessageCircle size={15} className="mt-0.5 shrink-0" /> : <AlertTriangle size={15} className="mt-0.5 shrink-0" />} <span>{w.text}</span></p>
        })()}
        {s && !newScript && (
          <button onClick={() => { setNewScript(true); setEditing(null) }} className="mt-2 w-full inline-flex items-center justify-center gap-2 min-h-[44px] text-[15px] font-semibold" style={{ color: ACCENT }}><Wand2 size={16} /> New script, and new B-roll to film</button>
        )}
        {s && newScript && <GetScripts set={set} fresh counts={{ hooks: s.hooks.length || 3, bodies: s.bodies.length || 3, ctas: s.ctas.length }} onCancel={() => setNewScript(false)} onScripts={(x, f) => { setScripts(x); setFollowed(f); setNewScript(false); setEditNote({ tone: 'ok', text: 'New script written, with a new B-roll list below. It is the script on your computer too. Parts you already sent stay in this set.' }) }} />}
        {/* THE TELEPROMPTER (Seb, 2026-12-02: "the script is teleprompted ... one by one or in one go"). */}
        <button onClick={() => { setSaid(null); setStudio(true) }} disabled={!!busy} className={`${bigBtn} mt-3 min-h-[58px] text-[17px]`} style={{ background: RED, color: '#fff' }}>
          {voice ? <Mic size={20} /> : <Video size={20} />} {voice ? 'Record with the teleprompter' : 'Film with the teleprompter'}
        </button>
        <p className="text-[13px] mt-2 text-center" style={soft}>{s ? 'The script scrolls at your pace while you record' : 'No script: each card says what to say, in your words'}. One part at a time, or every part in one go.</p>
        {!voice && (
          <label className="mt-2 w-full inline-flex items-center justify-center gap-2 min-h-[44px] text-[15px] font-semibold cursor-pointer" style={{ color: ACCENT, opacity: busy ? 0.6 : 1 }}>
            <Camera size={16} /> Or film with your camera app
            <input type="file" accept="video/*" capture="user" className="hidden" disabled={!!busy} onChange={(e) => { void send(e.target.files); e.target.value = '' }} />
          </label>
        )}
        <label className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] text-[15px] font-semibold cursor-pointer" style={{ color: ACCENT, opacity: busy ? 0.6 : 1 }}>
          <Upload size={16} /> {voice ? 'Or send a recording you already made' : 'Or send a video you already made'}
          <input type="file" accept={voice ? 'audio/*,video/*' : 'video/*'} className="hidden" disabled={!!busy} onChange={(e) => { void send(e.target.files); e.target.value = '' }} />
        </label>
        {working(busy)}
        {note(said)}
        {/* A take that was not sent stays here: sent again, or saved to the phone. */}
        {unsent && !busy && (
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button onClick={() => void sendAll(unsent)} className="rounded-xl min-h-[48px] text-[15px] font-semibold inline-flex items-center justify-center gap-1.5" style={{ background: ACCENT, color: '#fff' }}><RotateCcw size={16} /> Send it again</button>
            <a href={unsent.url} download={unsent.file.name} className="rounded-xl min-h-[48px] text-[15px] font-semibold inline-flex items-center justify-center gap-1.5 border" style={{ borderColor: 'var(--border)', color: ACCENT }}><Download size={16} /> Keep a copy</a>
          </div>
        )}
        {nextRoll && !busy && (
          <button onClick={() => rollRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className={`${bigBtn} mt-3`} style={{ border: `2px solid ${ACCENT}`, color: ACCENT }}>
            <Camera size={18} /> Next: film B-roll{voice ? '' : ' (if you want it)'}
          </button>
        )}
      </section>

      {studio && (
        <PromptStudio
          title={`${set.brandName || 'A brand'}: ${set.product}`}
          subtitle={voice ? 'Voiceover' : 'Talking to camera'}
          parts={s ? promptParts(s) : cueParts()}
          camera={!voice}
          onAll={(t) => void sendAll(t)}
          onParts={sendRecorded}
          onClose={() => setStudio(false)}
        />
      )}

      <section ref={rollRef} className={`${card} scroll-mt-4`} style={cardStyle} aria-label="Film B-roll">
        {step(2, 'Film B-roll', rollCount ? chip(true, `${rollCount} saved`) : null)}
        {shots.length > 0 && (
          <ul className="mt-3 grid gap-2">
            {shots.map((b, i) => (
              <li key={i} className="flex items-start gap-2.5 text-[15px]">
                <Camera size={16} className="mt-1 shrink-0" style={{ color: ACCENT }} />
                <span><b>{b.shot}</b>{b.shows ? <span style={soft}>: {b.shows}</span> : null}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-[14px] mt-3" style={soft}>Hold the phone upright. Each shot goes straight into this set.</p>
        <label className={`${bigBtn} mt-3 cursor-pointer`} style={{ background: ACCENT, color: '#fff', opacity: rollBusy ? 0.6 : 1 }}>
          {rollBusy ? <Loader2 size={18} className="animate-spin" /> : <Camera size={18} />} Film a shot
          <input type="file" accept="video/*" capture="environment" className="hidden" disabled={!!rollBusy} onChange={(e) => { void sendBroll(e.target.files); e.target.value = '' }} />
        </label>
        <label className="mt-2 w-full inline-flex items-center justify-center gap-2 min-h-[44px] text-[15px] font-semibold cursor-pointer" style={{ color: ACCENT, opacity: rollBusy ? 0.6 : 1 }}>
          <Upload size={16} /> Or add clips from your videos
          <input type="file" accept="video/*" multiple className="hidden" disabled={!!rollBusy} onChange={(e) => { void sendBroll(e.target.files); e.target.value = '' }} />
        </label>
        {working(rollBusy)}
        {note(rollSaid)}
      </section>

      <section className={card} style={cardStyle} aria-label="Saved in this set">
        {step(3, 'Saved in this set', null)}
        {waitingNow.length === 0 ? <p className="text-[15px] mt-2" style={soft}>Nothing yet. What you record and film shows here, ready to download.</p> : (
          <ul className="mt-3 grid gap-3">
            {waitingNow.map((t) => {
              const roll = rollTakes.includes(t)
              const got = t.parts.filter((p) => p.url)
              return (
                <li key={t.id} className="rounded-xl border px-3.5 py-3" style={{ borderColor: 'var(--border)' }}>
                  <p className="text-[15px] font-semibold inline-flex items-center gap-1.5">{roll ? <Camera size={15} style={{ color: ACCENT }} /> : voice ? <Mic size={15} style={{ color: ACCENT }} /> : <Video size={15} style={{ color: ACCENT }} />} {t.name}</p>
                  <p className="text-[13px]" style={soft}>{t.state === 'cutting' ? 'Still being cut' : roll ? `${got.length} B-roll clip${got.length === 1 ? '' : 's'}` : `${got.length} part${got.length === 1 ? '' : 's'}: ${got.map((p) => p.label).join(', ')}`} · {agoWords(t.at)}</p>
                  {/* KEEP A COPY (Seb, 2026-12-02): each part, saved to this phone. */}
                  {t.state !== 'cutting' && got.length > 0 && (
                    <div className="flex flex-wrap gap-2 mt-2.5">
                      {got.map((p) => <a key={p.label} href={downloadHref(p.url!, downloadName(`${t.name.replace(FILE_END, '')} ${p.label}`, p.url!))} className={pill} style={{ borderColor: 'var(--border)', color: ACCENT }} aria-label={`Download ${p.label}`}><Download size={15} /> {p.label}</a>)}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        <p className="text-[13px] mt-3" style={soft}>Download keeps a copy on this phone: a clip filmed from the browser is not always saved to your camera roll.</p>
        <div className="mt-3 rounded-xl px-3.5 py-3 flex items-start gap-2.5" style={{ background: 'rgb(var(--brand-rgb) / 0.06)' }}>
          <Monitor size={18} className="mt-0.5 shrink-0" style={{ color: ACCENT }} />
          <p className="text-[14px]"><b>Then, on your computer:</b> open <b>Videos, Current edits</b>. This set is there with what you sent, and <b>Make the videos</b> opens it ready to make.</p>
        </div>
      </section>
    </>
  )
}

/** No script yet (Seb, 2026-12-02: "they get, if they want, a script"): MVP
 *  writes one from the brand's rules, as on the computer, checked against
 *  them. With no rules read for the brand, a brief pasted here is read first. */
function GetScripts({ set, onScripts, fresh = false, counts: startCounts, onCancel }: {
  set: PhoneSet
  onScripts: (s: ModularScripts, followed: DirectionFrom | null) => void
  /** A new script for a set that has one: different from it, as the creator asks (Seb, 2026-12-02). */
  fresh?: boolean
  counts?: { hooks: number; bodies: number; ctas: number }
  onCancel?: () => void
}) {
  const [rules, setRules] = useState<boolean | null>(null)
  // What MVP has from the brand (its brief, its chat), as SCOUT last read them on the computer.
  const [follows, setFollows] = useState<DirectionFrom | null>(null)
  // The saved brand info changed since the rules were written from it.
  const [stale, setStale] = useState(false)
  const [open, setOpen] = useState(fresh)
  const [brief, setBrief] = useState('')
  const [context, setContext] = useState('')
  const [counts, setCounts] = useState(startCounts ?? { hooks: 3, bodies: 3, ctas: 3 })
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  // Where MVP found the brand's brief when none was kept for this set (adopt), said on screen.
  const [found, setFound] = useState<string | null>(null)
  // WHAT THE PRODUCT IS, asked when MVP knows nothing about it (Seb, 2026-12-03: a silicone ring written up as a smart tracker).
  const [needFacts, setNeedFacts] = useState<string | null>(null)
  const [facts, setFacts] = useState('')
  useEffect(() => {
    let gone = false
    const known = (f: DirectionFrom | null) => !!f && !!(f.brief || f.briefDoc || f.chat || f.chatLinks || f.added)
    ;(async () => {
      try {
        const r = await fetch(`/api/labs/trybe-studio?brand=${encodeURIComponent(set.brandId)}`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) })
        const j = await r.json().catch(() => ({}))
        if (gone) return
        let f = r.ok ? readDirectionFrom(j.follows) : null
        // NEVER ASK FOR A BRIEF MVP ALREADY HAS (Seb, 2026-12-02: "it shouldn't be
        // asking me this since you already know"): nothing kept for this brand,
        // so MVP looks wherever it holds the brief (trybe-studio adopt) first.
        if (r.ok && !j.sheet && !known(f)) {
          const a = await post('/api/labs/trybe-studio', { action: 'adopt', brandId: set.brandId, brandName: set.brandName }, 60_000)
          if (gone) return
          if (a.ok) { f = readDirectionFrom(a.d.follows); if (typeof a.d.found === 'string' && a.d.found !== 'kept') setFound(a.d.found) }
        }
        setFollows(f); setStale(r.ok && !!j.sheet && rulesStale(j)); setRules(r.ok ? !!j.sheet : false)
      } catch { if (!gone) setRules(false) }
    })()
    return () => { gone = true }
  }, [set.brandId, set.brandName])
  const brand = set.brandName || 'the brand'
  // BRAND INFO IN MEMORY (Seb, 2026-12-02: "sent to memory for later use"):
  // the brief or chat saved from the computer is enough to write the rules here.
  const inMemory = !!follows && !!(follows.brief || follows.briefDoc || follows.chat || follows.chatLinks || follows.added)

  async function write() {
    setErr(null)
    try {
      if ((!rules && inMemory) || (rules && stale)) {
        setBusy(rules ? `${brand} sent something new since its rules were written: writing them again first (about 30 seconds)` : `Turning ${brand}\u2019s brief and chat from memory into its rules (about 30 seconds)`)
        const b = await post('/api/labs/trybe-studio', { action: 'build', brandId: set.brandId, brandName: set.brandName }, 200_000)
        if (!b.ok || !b.d.sheet) throw new Error(String(b.d.error || `MVP could not write ${brand}\u2019s rules from what is in memory. Try again.`))
        setRules(true); setStale(false)
      } else if (!rules) {
        if (brief.trim().length < 40) { setErr('Paste the brief first: what the brand asks for, in their words.'); return }
        setBusy('Reading the brief')
        const a = await post('/api/labs/trybe-studio', { action: 'source', brandId: set.brandId, brandName: set.brandName, kind: 'text', text: brief.trim(), label: 'Brief pasted on the phone' }, 90_000)
        if (!a.ok) throw new Error(String(a.d.error || `MVP answered ${a.status}`))
        setBusy(`Turning the brief into ${brand}\u2019s rules (about 30 seconds)`)
        const b = await post('/api/labs/trybe-studio', { action: 'build', brandId: set.brandId, brandName: set.brandName }, 200_000)
        if (!b.ok || !b.d.sheet) throw new Error(String(b.d.error || 'MVP could not read the brand\u2019s rules from that brief. Paste more of it.'))
        setRules(true)
      }
      setBusy('MVP is writing your scripts and checking them against the brand\u2019s rules. Usually 1 to 2 minutes: keep this screen open.')
      const told = needFacts ? { facts: facts.trim() } : {}
      const c = await post('/api/labs/trybe-studio', fresh
        ? { action: 'scripts', projectId: set.id, videoType: set.videoType, ...counts, fresh: true, direction: context.trim(), ...told }
        : { action: 'scripts', projectId: set.id, videoType: set.videoType, ...counts, context: context.trim(), ...told }, 290_000)
      if (c.status === 422 && c.d.needsFacts) { setNeedFacts(String(c.d.error || '')); return }
      setNeedFacts(null)
      const p = c.d.project as { scripts?: ModularScripts | null; check?: { from?: unknown } | null } | undefined
      if (!c.ok || !p?.scripts) throw new Error(String(c.d.error || `MVP answered ${c.status}`))
      onScripts(p.scripts, readDirectionFrom(p.check?.from))
    } catch (e) {
      setErr(e instanceof Error ? (e.name === 'TimeoutError' ? 'MVP took too long to answer. Try again.' : e.message) : 'No answer. Try again.')
    } finally { setBusy(null) }
  }

  const stepper = (k: 'hooks' | 'bodies' | 'ctas', label: string, lo: number) => (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[15px] font-semibold">{label}</span>
      <span className="inline-flex items-center gap-1">
        <button type="button" onClick={() => setCounts((c) => ({ ...c, [k]: Math.max(lo, c[k] - 1) }))} disabled={counts[k] <= lo || !!busy} className="w-10 h-10 rounded-full border inline-flex items-center justify-center disabled:opacity-40" style={{ borderColor: 'var(--border)' }} aria-label={`Fewer ${label.toLowerCase()}`}><Minus size={16} /></button>
        <span className="w-7 text-center text-[16px] font-semibold tabular-nums">{counts[k]}</span>
        <button type="button" onClick={() => setCounts((c) => ({ ...c, [k]: Math.min(6, c[k] + 1) }))} disabled={counts[k] >= 6 || !!busy} className="w-10 h-10 rounded-full border inline-flex items-center justify-center disabled:opacity-40" style={{ borderColor: 'var(--border)' }} aria-label={`More ${label.toLowerCase()}`}><Plus size={16} /></button>
      </span>
    </div>
  )

  return (
    <div className="mt-3 rounded-xl p-3.5" style={{ background: 'rgb(var(--brand-rgb) / 0.06)' }}>
      <p className="text-[16px] font-semibold inline-flex items-center gap-2"><ScrollText size={18} style={{ color: ACCENT }} /> {fresh ? 'A new script' : 'Want a script?'}</p>
      <p className="text-[14px] mt-1" style={{ color: 'var(--text-2, var(--text))' }}>
        {fresh ? 'MVP writes new hooks, bodies and CTAs, none of them like the ones this set has, and a new list of B-roll to film. It replaces the script on this set, on your computer too. Parts you already sent stay in the set.'
          : rules == null ? 'Checking what MVP knows about this brand...'
          : rules ? `MVP writes the hooks, bodies and CTAs from ${brand}\u2019s rules, and checks them against those rules.`
            : inMemory ? (found ? `MVP found what ${brand} asked for: ${found}. It turns that into the brand\u2019s rules, then writes the scripts.` : `${brand}\u2019s brief and chat are in memory from your computer: MVP turns them into its rules, then writes the scripts.`)
            : `MVP looked everywhere it keeps briefs and has none for ${brand} yet. On your computer, open ${brand} once in Script writer or the Video Builder (MVP keeps every brief it reads), or press Save brand info to memory on TRYBE\u2019s Today page. Or paste the brief here.`}
      </p>
      {/* WHAT IT WILL FOLLOW (lib/brand-direction; Seb, 2026-12-02: the brief "always", the chat's latest hooks and ideas): the phone cannot read TRYBE, so how fresh it is is said. */}
      {(rules || inMemory) && follows && (() => {
        const w = directionWords(follows, brand, true)
        return <p className="text-[13px] mt-2 flex items-start gap-1.5" style={{ color: w.tone === 'ok' ? GREEN : AMBER }}>{w.tone === 'ok' ? <MessageCircle size={15} className="mt-0.5 shrink-0" /> : <AlertTriangle size={15} className="mt-0.5 shrink-0" />} <span>{w.text}{w.tone === 'ok' ? ' Saved to memory from your computer: if they sent something newer, press Save brand info to memory on TRYBE\u2019s Today page there first.' : ''}</span></p>
      })()}
      {/* SCRIPTS ALREADY WRITTEN IN SCRIPT WRITER, ready to take in (Seb, 2026-12-02). */}
      <div className="mt-3"><StudioFromWriter<{ scripts: ModularScripts | null }> big hideEmpty projectId={set.id} brandName={brand} product={set.product} videoType={set.videoType} onProject={(p) => { if (p.scripts) onScripts(p.scripts, null) }} /></div>
      {!open ? (
        <button onClick={() => setOpen(true)} disabled={rules == null} className={`${bigBtn} mt-3`} style={{ background: ACCENT, color: '#fff' }}><Wand2 size={18} /> Get a script</button>
      ) : (
        <div className="mt-3 grid gap-3">
          {!rules && !inMemory && (
            <label className="grid gap-1">
              <span className="text-[14px] font-semibold">The brief</span>
              <textarea value={brief} onChange={(e) => setBrief(e.target.value)} rows={6} disabled={!!busy} placeholder="Paste what the brand asks for: the product, what to show and say, what not to. No brief? Say what the product is." className="w-full rounded-xl border px-3 py-2.5 text-[16px] bg-transparent" style={{ borderColor: 'var(--border)' }} />
            </label>
          )}
          <div className="grid gap-2">
            {stepper('hooks', 'Hooks', 1)}
            {stepper('bodies', 'Bodies', 1)}
            {stepper('ctas', 'CTAs', 0)}
          </div>
          <label className="grid gap-1">
            <span className="text-[14px] font-semibold">{fresh ? 'What should be different?' : 'Anything MVP should know'} <span style={soft}>(if you want)</span></span>
            <textarea value={context} onChange={(e) => setContext(e.target.value)} rows={fresh ? 3 : 2} disabled={!!busy} placeholder={fresh ? 'Another angle, funnier, shorter hooks, show it in the kitchen.' : 'An angle, a feature to show, how you use it.'} className="w-full rounded-xl border px-3 py-2.5 text-[16px] bg-transparent" style={{ borderColor: 'var(--border)' }} maxLength={2000} />
          </label>
          {needFacts && (
            <label className="grid gap-1.5 rounded-xl p-3" style={{ background: 'rgba(180,83,9,.08)', border: `1px solid ${AMBER}` }}>
              <span className="text-[14px] font-semibold flex items-start gap-1.5" style={{ color: AMBER }}><AlertTriangle size={15} className="mt-0.5 shrink-0" /> {needFacts}</span>
              <textarea value={facts} onChange={(e) => setFacts(e.target.value)} rows={4} disabled={!!busy} maxLength={2000} placeholder="e.g. A black silicone ring, the toughest and most durable silicone ring they make. Not a smart ring: no app, no tracking." className="w-full rounded-xl border px-3 py-2.5 text-[16px] bg-transparent" style={{ borderColor: 'var(--border)' }} />
              <span className="text-[13px]" style={soft}>Kept with {brand}&rsquo;s rules, so MVP never asks again.</span>
            </label>
          )}
          <button onClick={() => void write()} disabled={!!busy || (!!needFacts && facts.trim().length < 15)} className={bigBtn} style={{ background: ACCENT, color: '#fff' }}>{busy ? <Loader2 size={18} className="animate-spin" /> : <Wand2 size={18} />} {fresh ? (rules === false && !inMemory ? 'Read it and write a new script' : 'Write a new script') : rules || inMemory ? 'Write my scripts' : 'Read it and write my scripts'}</button>
          {busy && <p className="text-[14px] flex items-start gap-1.5" style={soft}><Loader2 size={15} className="animate-spin mt-0.5 shrink-0" /> {busy}</p>}
          {err && <p className="text-[14px] flex items-start gap-1.5" style={{ color: RED }}><AlertTriangle size={15} className="mt-0.5 shrink-0" /> {err}</p>}
          {!busy && <button onClick={() => (fresh ? onCancel?.() : setOpen(false))} className="min-h-[40px] text-[14px] font-semibold" style={soft}>{fresh ? 'Keep the script I have' : 'Record without a script'}</button>}
        </div>
      )}
    </div>
  )
}

/** 3. What is winning: the Top 100 today and this week's templates. */
function Winning() {
  const [rows, setRows] = useState<Array<TopRow & { name: string }> | null>(null)
  const [day, setDay] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    post('/api/labs/trybe', { action: 'top_board' }, 60_000).then(({ ok, status, d }) => {
      if (!ok) { setErr(String(d.error || `MVP answered ${status}`)); return }
      const info = (d.info || {}) as Record<string, { name?: string }>
      const brands = (Array.isArray(d.brands) ? d.brands : []) as TopRow[]
      setDay(typeof d.latest === 'string' ? d.latest : null)
      setRows(brands.filter((b) => b.today != null && info[b.id]?.name).sort((a, b) => (a.today as number) - (b.today as number)).slice(0, 15).map((b) => ({ ...b, name: String(info[b.id].name) })))
    }).catch((e) => setErr(e instanceof Error ? e.message : 'no answer'))
  }, [])
  return (
    <section className="space-y-3" aria-label="What is winning on TRYBE">
      <div className={card} style={cardStyle}>
        <h2 className="text-[18px] font-semibold inline-flex items-center gap-2"><Trophy size={18} style={{ color: ACCENT }} /> The Top 100 today</h2>
        {err && <p className="text-[14px] mt-2" style={soft}>{err}</p>}
        {!rows && !err && <p className="text-[14px] mt-2 inline-flex items-center gap-1.5" style={soft}><Loader2 size={14} className="animate-spin" /> Reading the Top 100...</p>}
        {rows && rows.length === 0 && <p className="text-[14px] mt-2" style={soft}>No Top 100 saved yet.</p>}
        {rows && rows.length > 0 && (
          <>
            {day && <p className="text-[13px] mt-0.5" style={soft}>As saved on {new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}. Brands, best placed first.</p>}
            <ol className="mt-2">
              {rows.map((b) => (
                <li key={b.id} className="flex items-baseline gap-3 py-2 border-t first:border-t-0" style={{ borderColor: 'var(--border)' }}>
                  <span className="w-9 shrink-0 text-[15px] font-semibold tabular-nums" style={{ color: ACCENT }}>#{b.today}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] font-semibold truncate">{b.name}</span>
                    <span className="block text-[13px]" style={soft}>{b.runNow > 1 ? `${b.runNow} days in a row` : b.move != null ? 'Back in today' : 'New today'}{b.runNow > 1 && b.move ? ` · ${b.move > 0 ? `up ${b.move}` : `down ${-b.move}`} this week` : ''}</span>
                  </span>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
      <TrybeTemplates startOpen />
    </section>
  )
}

/** 4. What happens on the computer, said plainly. */
function OnComputer({ onFull }: { onFull: () => void }) {
  return (
    <section className={card} style={cardStyle} aria-label="On your computer">
      <h2 className="text-[18px] font-semibold inline-flex items-center gap-2"><Monitor size={18} style={{ color: ACCENT }} /> On your computer, in Chrome</h2>
      <ul className="mt-2 grid gap-1.5 text-[15px] list-disc pl-5">
        <li>Finding brands and sending your requests</li>
        <li>Answering brands in your chats</li>
        <li>Uploading finished videos to TRYBE, samples and earnings</li>
        <li>Making videos from your recordings and sending them to the brand</li>
      </ul>
      <p className="text-[13px] mt-2" style={soft}>They run through SCOUT, MVP&rsquo;s free Chrome extension, in your own TRYBE account. Phones cannot add Chrome extensions.</p>
      <button onClick={onFull} className="mt-3 text-[14px] font-semibold underline" style={{ color: ACCENT }}>Open the full TRYBE page here anyway</button>
    </section>
  )
}

/** MVP CREATOR STUDIO: Send to a brand from the phone. The same upload and
 *  send as TRYBE > Create > Upload videos on the computer (TrybeUpload), with
 *  the app in SCOUT's place: the app asks the creator to sign in to TRYBE the
 *  first time, inside the app, and uploads from the phone. */
function AppSend() {
  return (
    <section className={card} style={cardStyle} aria-label="Send to a brand">
      <h2 className="text-[18px] font-semibold inline-flex items-center gap-2"><Upload size={18} style={{ color: ACCENT }} /> Send to a brand</h2>
      <p className="text-[13px] mt-1 mb-3" style={soft}>Pick a finished video, choose the brand, and send it to TRYBE from this phone. The first time, the app asks you to sign in to TRYBE.</p>
      <TrybeUpload />
    </section>
  )
}
