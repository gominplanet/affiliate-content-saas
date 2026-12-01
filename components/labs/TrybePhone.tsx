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
//   2 Film         the Video Builder's sets made on the computer: the scripts
//                  in big type to film from, and one recording sent from the
//                  phone, cut by MVP into its hooks, bodies and CTAs and kept
//                  for the computer's mixer (lib/voice-split phoneTakes)
//   3 Winning      the Top 100 today and this week's winning templates
//   4 Computer     what happens on the computer, said plainly, and a way to
//                  open the full page anyway
// Nothing here talks to SCOUT or TRYBE.

import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, Bell, MessageCircle, Clapperboard, Trophy, Monitor, ArrowLeft, Upload, Check, AlertTriangle, ChevronRight } from 'lucide-react'
import { createBrowserClient } from '@/lib/supabase/client'
import { uploadTake } from '@/components/review-editor/upload-take'
import { BULK_VIDEO_MAX_BYTES, tooBigWords } from '@/lib/clip-source-limits'
import type { ModularScripts } from '@/lib/studio-scripts'
import TrybeTemplates from '@/components/labs/TrybeTemplates'
import TrybePlanButton from '@/components/trybe/TrybePlanButton'
import { TRYBE_PLAN_LIVE, TRYBE_PLAN_NAME } from '@/lib/trybe-plan'
import { dueWords } from '@/lib/trybe-sample-deadlines'

const ACCENT = 'var(--accent)'
const AMBER = '#B45309'
const RED = '#DC2626'
const soft = { color: 'var(--text-3)' }
const card = 'rounded-2xl border p-4'
const cardStyle = { borderColor: 'var(--border)', background: 'var(--surface)' }
const bigBtn = 'w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-[16px] font-bold disabled:opacity-60'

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
  const [set, setSet] = useState<PhoneSet | null>(null)
  return (
    <div className="max-w-xl mx-auto space-y-4 pb-10" style={{ color: 'var(--text)' }}>
      {set ? <SetView set={set} onBack={() => setSet(null)} /> : (
        <>
          <section className={card} style={cardStyle}>
            <h1 className="text-[22px] font-extrabold leading-tight">TRYBE on your phone</h1>
            <p className="text-[15px] mt-1.5" style={{ color: 'var(--text-2, var(--text))' }}>
              SCOUT, which reaches your TRYBE, runs in Google Chrome on a computer. Here MVP shows what is waiting, the scripts to film, and takes your recordings.
            </p>
          </section>
          <Waiting />
          <Film onOpen={setSet} />
          <Winning />
          <OnComputer onFull={onFull} />
        </>
      )}
    </div>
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
      <h2 className="text-[18px] font-bold">Waiting for you</h2>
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
function Film({ onOpen }: { onOpen: (s: PhoneSet) => void }) {
  const [sets, setSets] = useState<PhoneSet[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [locked, setLocked] = useState(false)
  useEffect(() => {
    post('/api/labs/trybe-studio', { action: 'projects' }).then(({ ok, status, d }) => {
      if (status === 403) { setLocked(true); return }
      if (!ok) { setErr(String(d.error || `MVP answered ${status}`)); return }
      setSets(Array.isArray(d.projects) ? d.projects as PhoneSet[] : [])
    }).catch((e) => setErr(e instanceof Error ? e.message : 'no answer'))
  }, [])
  return (
    <section className={card} style={cardStyle} aria-label="Film">
      <h2 className="text-[18px] font-bold inline-flex items-center gap-2"><Clapperboard size={18} style={{ color: ACCENT }} /> Film</h2>
      {locked && (
        <div className="mt-2 space-y-3">
          <p className="text-[15px]">The Video Builder writes your scripts, then cuts your recordings into finished videos. It comes with {TRYBE_PLAN_NAME} and MVP Pro.</p>
          {TRYBE_PLAN_LIVE && <TrybePlanButton accent="#008080" />}
        </div>
      )}
      {err && <p className="text-[14px] mt-2 inline-flex items-start gap-1.5" style={{ color: AMBER }}><AlertTriangle size={15} className="mt-0.5 shrink-0" /> MVP could not read your video sets: {err}</p>}
      {!sets && !err && !locked && <p className="text-[14px] mt-2 inline-flex items-center gap-1.5" style={soft}><Loader2 size={14} className="animate-spin" /> Reading your video sets...</p>}
      {sets && sets.length === 0 && <p className="text-[15px] mt-2">No video sets yet. Start one in the Video Builder on your computer: pick the brand and the product, and MVP writes the scripts. They show here to film from.</p>}
      {sets && sets.length > 0 && (
        <>
          <p className="text-[14px] mt-1" style={soft}>Open a set to read its scripts while you film, then send the recording from here.</p>
          <ul className="mt-2 grid gap-2">
            {sets.map((s) => (
              <li key={s.id}>
                <button onClick={() => onOpen(s)} className="w-full text-left rounded-xl border px-3.5 py-3 flex items-center gap-3" style={{ borderColor: 'var(--border)' }}>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] font-semibold truncate">{s.brandName || 'A brand'}: {s.product}</span>
                    <span className="block text-[13px]" style={soft}>
                      {s.videoType === 'voiceover' ? 'Voiceover' : 'Talking to camera'} · {s.scripts ? `${s.scripts.hooks.length} hooks, ${s.scripts.bodies.length} bodies, ${s.scripts.ctas.length} endings` : 'No scripts yet'}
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
  const s = set.scripts
  const voice = set.videoType === 'voiceover'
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

  async function send(list: FileList | null) {
    const f = list?.[0]
    if (!f || busy) return
    setSaid(null)
    if (voice ? !f.type.startsWith('audio/') && !f.type.startsWith('video/') : !f.type.startsWith('video/')) { setSaid({ tone: 'bad', text: `${f.name} is not ${voice ? 'a sound or video file' : 'a video'}.` }); return }
    if (f.size > BULK_VIDEO_MAX_BYTES) { setSaid({ tone: 'bad', text: `${f.name}: ${tooBigWords(f.size)}` }); return }
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { setSaid({ tone: 'bad', text: 'Sign in again, then send the recording.' }); return }
    try {
      setBusy('Uploading your recording')
      const u = await uploadTake(supabase, user.id, f, (sent) => setBusy(`Uploading your recording (${Math.min(99, Math.round((sent / Math.max(1, f.size)) * 100))}%)`))
      setBusy('MVP is listening and finding each hook, body and ending. Usually under a minute.')
      const r = await post('/api/labs/trybe-studio', { action: voice ? 'split_voice' : 'split_video', projectId: set.id, brandId: set.brandId, url: u.url, from: 'phone', name: f.name }, 290_000)
      const d = r.d as { error?: string; words?: string; missing?: string[]; job?: string; parts?: Array<{ label: string; url?: string }> }
      if (!r.ok || !d.parts) { setSaid({ tone: 'bad', text: d.error || `MVP answered ${r.status}. Send it again.` }); return }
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
          if (state === 'done') { setSaid({ tone: d.missing?.length ? 'warn' : 'ok', text: `Cut: ${heard.join(', ')}.${notHeard} They are waiting in this set on your computer: open the Video Builder there and press Put them in the columns.` }); loadWaiting(); return }
          if (state === 'failed') { setSaid({ tone: 'bad', text: `The video was not cut: ${String(st?.d?.error || 'the video server gave no reason')}. Send it again.` }); return }
        }
        return
      }
      const cut = d.parts.filter((p) => p.url).length
      setSaid({ tone: d.missing?.length || cut < d.parts.length ? 'warn' : 'ok', text: `Cut: ${heard.join(', ')}.${cut < d.parts.length ? ` ${d.parts.length - cut} could not be cut.` : ''}${notHeard} They are waiting in this set on your computer: open the Video Builder there and press Put them in the columns.` })
      loadWaiting()
    } catch (e) {
      setSaid({ tone: 'bad', text: e instanceof Error ? e.message : 'The recording was not sent. Send it again.' })
    } finally { setBusy(null) }
  }

  const waitingNow = (waiting ?? []).filter((t) => t.state !== 'failed')
  return (
    <>
      <button onClick={onBack} className="inline-flex items-center gap-1.5 text-[15px] font-semibold py-1" style={{ color: ACCENT }}><ArrowLeft size={16} /> All sets</button>
      <section className={card} style={cardStyle}>
        <h1 className="text-[21px] font-extrabold leading-tight">{set.brandName || 'A brand'}: {set.product}</h1>
        <p className="text-[14px] mt-1" style={soft}>{voice ? 'Voiceover: record your voice reading the lines, then film the B-roll shots.' : 'Talking to camera, vertical. Say every hook, body and ending in one take, or in a few.'}</p>
      </section>

      <section className={card} style={cardStyle} aria-label="Send your recording">
        <h2 className="text-[18px] font-bold">Send your recording</h2>
        <p className="text-[15px] mt-1">{voice ? 'One recording with every line.' : 'One vertical video with every line.'} Read the scripts below, change them, or say it your way: MVP finds each part.</p>
        <label className={`${bigBtn} mt-3 cursor-pointer`} style={{ background: ACCENT, color: '#fff', opacity: busy ? 0.6 : 1 }}>
          {busy ? <Loader2 size={18} className="animate-spin" /> : <Upload size={18} />} {voice ? 'Send a recording' : 'Send a video'}
          <input type="file" accept={voice ? 'audio/*,video/*' : 'video/*'} className="hidden" disabled={!!busy} onChange={(e) => { void send(e.target.files); e.target.value = '' }} />
        </label>
        {busy && <p className="text-[14px] mt-2 inline-flex items-start gap-1.5" style={soft}><Loader2 size={14} className="animate-spin mt-0.5 shrink-0" /> {busy}</p>}
        {said && <p className="text-[14px] mt-2 inline-flex items-start gap-1.5" style={{ color: said.tone === 'bad' ? RED : said.tone === 'warn' ? AMBER : 'var(--text)' }}>{said.tone === 'ok' ? <Check size={15} className="mt-0.5 shrink-0" /> : <AlertTriangle size={15} className="mt-0.5 shrink-0" />} {said.text}</p>}
        {waitingNow.length > 0 && (
          <div className="mt-3 rounded-xl px-3 py-2.5" style={{ background: 'rgb(var(--brand-rgb) / 0.06)' }}>
            <p className="text-[14px] font-semibold">Waiting on your computer</p>
            <ul className="mt-1 grid gap-1">
              {waitingNow.map((t) => <li key={t.id} className="text-[13.5px]" style={soft}>{t.name}: {t.state === 'cutting' ? 'still being cut' : `${t.parts.filter((p) => p.url).length} parts`} · {agoWords(t.at)}</li>)}
            </ul>
          </div>
        )}
      </section>

      {!s && <section className={card} style={cardStyle}><p className="text-[15px]">No scripts in this set yet. Write them in the Video Builder on your computer; they show here to film from.</p></section>}
      {s && (
        <>
          <ScriptBlock title="Hooks" items={s.hooks.map((h) => ({ id: h.id, say: h.say, note: h.show || h.onScreen }))} />
          <ScriptBlock title="Bodies" items={s.bodies.map((b) => ({ id: b.id, say: b.lines.map((l) => l.say).join(' '), note: b.angle }))} />
          <ScriptBlock title="Endings" items={s.ctas.map((c) => ({ id: c.id, say: c.say, note: c.show || c.onScreen }))} />
          {s.broll.length > 0 && (
            <section className={card} style={cardStyle}>
              <h2 className="text-[18px] font-bold">B-roll to film</h2>
              <ul className="mt-2 grid gap-2">
                {s.broll.map((b, i) => <li key={i} className="text-[15px]"><b>{b.shot}</b>{b.shows ? <span style={soft}>: {b.shows}</span> : null}</li>)}
              </ul>
            </section>
          )}
        </>
      )}
    </>
  )
}

function ScriptBlock({ title, items }: { title: string; items: Array<{ id: string; say: string; note: string }> }) {
  if (!items.length) return null
  return (
    <section className={card} style={cardStyle}>
      <h2 className="text-[18px] font-bold">{title}</h2>
      <ol className="mt-2 grid gap-3">
        {items.map((x) => (
          <li key={x.id}>
            <p className="text-[12px] font-bold uppercase tracking-wider" style={{ color: ACCENT }}>{x.id}</p>
            <p className="text-[18px] leading-snug">{x.say}</p>
            {x.note && <p className="text-[13.5px] mt-0.5" style={soft}>{x.note}</p>}
          </li>
        ))}
      </ol>
    </section>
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
        <h2 className="text-[18px] font-bold inline-flex items-center gap-2"><Trophy size={18} style={{ color: ACCENT }} /> The Top 100 today</h2>
        {err && <p className="text-[14px] mt-2" style={soft}>{err}</p>}
        {!rows && !err && <p className="text-[14px] mt-2 inline-flex items-center gap-1.5" style={soft}><Loader2 size={14} className="animate-spin" /> Reading the Top 100...</p>}
        {rows && rows.length === 0 && <p className="text-[14px] mt-2" style={soft}>No Top 100 saved yet.</p>}
        {rows && rows.length > 0 && (
          <>
            {day && <p className="text-[13px] mt-0.5" style={soft}>As saved on {new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}. Brands, best placed first.</p>}
            <ol className="mt-2">
              {rows.map((b) => (
                <li key={b.id} className="flex items-baseline gap-3 py-2 border-t first:border-t-0" style={{ borderColor: 'var(--border)' }}>
                  <span className="w-9 shrink-0 text-[15px] font-bold tabular-nums" style={{ color: ACCENT }}>#{b.today}</span>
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
      <h2 className="text-[18px] font-bold inline-flex items-center gap-2"><Monitor size={18} style={{ color: ACCENT }} /> On your computer, in Chrome</h2>
      <ul className="mt-2 grid gap-1.5 text-[15px] list-disc pl-5">
        <li>Finding brands and sending your requests</li>
        <li>Answering brands in your chats</li>
        <li>Uploading finished videos to TRYBE, samples and earnings</li>
        <li>Making videos from your recordings and sending them to the brand</li>
      </ul>
      <p className="text-[13.5px] mt-2" style={soft}>They run through SCOUT, MVP&rsquo;s free Chrome extension, in your own TRYBE account. Phones cannot add Chrome extensions.</p>
      <button onClick={onFull} className="mt-3 text-[14px] font-semibold underline" style={{ color: ACCENT }}>Open the full TRYBE page here anyway</button>
    </section>
  )
}
