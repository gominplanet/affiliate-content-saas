'use client'

// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE EDIT STUDIO'S VIDEOS (phase 2). Tick the options, drop vertical takes
// from this computer or Google Drive, and MVP edits each one as a TRYBE ad
// for this brand (the review editor's own queue, kind 'trybe'), checks the
// finished video against the brand's rules, and sends it to the brand on
// TRYBE in one press: the same record and send as Upload (/api/drop, then
// lib/drop-run sendDropToTrybe through SCOUT).
//
// WHAT FAILURE LOOKS LIKE: a video that breaks a rule is red with the moment
// it happens and asks before it is sent; a send TRYBE did not confirm says
// so; nothing reads as sent that did not go (lib/studio).

import { VIDEO_EDITING_OFF } from '@/lib/video-editing'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, AlertTriangle, Check, Download, Film, UploadCloud, HardDrive, RotateCcw, Send, SlidersHorizontal } from 'lucide-react'
import ComputerBatch from '@/components/review-editor/ComputerBatch'
import DriveBatch from '@/components/review-editor/DriveBatch'
import { driveConnectHref } from '@/lib/drive-return'
import StudioMixer from '@/components/labs/StudioMixer'
import StudioMusic from '@/components/labs/StudioMusic'
import StudioLines from '@/components/labs/StudioLines'
import StudioLook from '@/components/labs/StudioLook'
import IntentReview from '@/components/labs/IntentReview'
import { DEFAULT_KIT, mixFor, type KitChoice } from '@/lib/look-kit'
import type { BuilderProject } from '@/components/labs/TrybeStudioScripts'
import { VIDEO_TYPES } from '@/lib/studio-scripts'
import { readPlan } from '@/lib/shoot-sheet'
import type { DriveState } from '@/components/review-editor/drive-picker'
import DropTrybePicker, { emptyChoice, choiceBlocker, type TrybeChoice } from '@/components/labs/DropTrybePicker'
import { DEFAULT_SETTINGS, TITLE_LOOKS, TITLE_COLORS, cleanSettings, joinsOf, JOIN_CUTS, JOIN_WORDS, type JoinCuts, type EditSettings, type TitleLook, type TitleColor, type LogoSize } from '@/lib/review-edit'
import { browserHttp, sendDropToTrybe } from '@/lib/drop-run'
import { requestTrybeApi, requestTrybePutFile } from '@/lib/extension-frame'
import type { MyBrand } from '@/lib/trybe-mybrands'
import { studioStage, canSendNow, needsConfirm, outputOf, cleanOf, studioFileName, allowanceWords, clipWord, byLabel, type StudioEdit, type StudioTone } from '@/lib/studio'
import { needsNewTake } from '@/lib/studio-clips'
import { deleteWords, videoDeleteAt } from '@/lib/edited-videos'

const ACCENT = 'var(--accent)'
const GREEN = '#16A34A'
const RED = '#DC2626'
const AMBER = '#B45309'
const soft = { color: 'var(--text-3)' }
const btn = 'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-semibold disabled:opacity-50'
const btnSoft = { border: '1px solid var(--border)', color: 'var(--text)' }
const TONE: Record<StudioTone, string> = { ok: GREEN, warn: AMBER, bad: RED, wait: 'var(--text-3)' }
const LOOK_WORDS: Record<TitleLook, string> = { clean: 'Clean', bold: 'Bold', caps: 'Caps', highlight: 'Highlight', marker: 'Marker', tech: 'Tech', fun: 'Fun' }

interface Allowance { used: number; limit: number | null; left: number | null; resetLabel: string }

function Toggle({ on, onChange, label, says }: { on: boolean; onChange: (v: boolean) => void; label: string; says: string }) {
  return (
    <label className="flex items-start gap-2 cursor-pointer rounded-xl border px-3 py-2" style={{ borderColor: on ? ACCENT : 'var(--border)' }}>
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="mt-1" style={{ accentColor: 'var(--accent)' }} />
      <span><span className="text-[13.5px] font-semibold block">{label}</span><span className="text-[12px]" style={soft}>{says}</span></span>
    </label>
  )
}

export default function TrybeStudioVideos({ brand, brands, brandsError, canSend, hasRules, rulesWorking = false, onRules, project = null, onProject, takeAll = false }: {
  brand: { id: string; name: string }
  /** Opened from Current edits: what the phone sent goes into the columns by itself. */
  takeAll?: boolean
  /** The brands this creator works with on TRYBE (for the send's program and product). */
  brands: MyBrand[] | null
  brandsError: string | null
  /** SCOUT can send to TRYBE. */
  canSend: boolean
  /** The brand's rules are read: finished videos are checked against them. */
  hasRules: boolean
  /** MVP is still reading the brand's rules (they are read on their own). */
  rulesWorking?: boolean
  /** Open the Rules step. */
  onRules?: () => void
  /** The Video Builder set (one brand and product): its options, music and videos. */
  project?: BuilderProject | null
  onProject?: (p: BuilderProject) => void
}) {
  const [edits, setEdits] = useState<StudioEdit[] | null>(null)
  const [allowance, setAllowance] = useState<Allowance | null>(null)
  // Quick hooks and CTAs: only for those its Labs switch lets in (lib/labs-preview quick_clips).
  const [canQuick, setCanQuick] = useState(false)
  // THE LOOK KIT (lib/look-kit): the picker, for those its Labs switch lets in, and their saved look.
  const [canKit, setCanKit] = useState(false)
  const [canIntent, setCanIntent] = useState(false)
  const [canPacks, setCanPacks] = useState(false)
  // Sound effects (lib/sfx): Labs, admin first (app/api/review-edit GET soundEffects).
  const [canSfx, setCanSfx] = useState(false)
  // Product pop-outs (lib/product-cutout): Labs, admin first (app/api/review-edit GET productCutouts).
  const [canCutout, setCanCutout] = useState(false)
  // The Review Editor is Pro: TRYBE MVP Plus is never sent there (app/api/review-edit GET reviewEditor).
  const [hasEditor, setHasEditor] = useState(false)
  const [savedKit, setSavedKit] = useState<KitChoice | null>(null)
  const [look, setLook] = useState<EditSettings>({ ...DEFAULT_SETTINGS, kind: 'trybe', formats: ['vertical'], logo: null })
  const [err, setErr] = useState<string | null>(null)
  const [from, setFrom] = useState<'computer' | 'drive' | null>(null)
  const [drive, setDrive] = useState<DriveState | null>(null)
  const [choice, setChoice] = useState<TrybeChoice>(() => ({ ...emptyChoice(), brandId: brand.id, brandName: brand.name }))
  const [sending, setSending] = useState<Record<string, string>>({})
  // Your saved look from the Review Editor, taken once as the starting options.
  const adopted = useRef(false)

  useEffect(() => { setChoice({ ...emptyChoice(), brandId: brand.id, brandName: brand.name }) }, [brand.id, brand.name])

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/review-edit?studio=${encodeURIComponent(brand.id)}${project ? `&project=${encodeURIComponent(project.id)}` : ''}`, { cache: 'no-store', signal: AbortSignal.timeout(60_000) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) { setErr(d.error || 'Your videos for this brand could not be read.'); return }
      setErr(null)
      setEdits((d.edits || []) as StudioEdit[])
      if (d.trybeAllowance) setAllowance(d.trybeAllowance)
      setCanQuick(d.quickClips === true)
      setCanKit(d.lookKit === true)
      setCanIntent(d.intentEdit === true)
      setCanPacks(d.eventPacks === true)
      setCanSfx(d.soundEffects === true)
      setCanCutout(d.productCutouts === true)
      setHasEditor(d.reviewEditor === true)
      setSavedKit(d.defaults?.kit ?? null)
      // Your saved look's style (title look, colour, size) is kept, but not its
      // words or pictures: a disclosure like "Product provided in exchange for
      // review #ad" is for your own reviews, not a TRYBE ad the brand runs
      // (Seb, 2026-11-26: "This is not necessary").
      // The options kept with this video set win; else your saved look's style.
      const kept = project?.options?.settings
      if (kept && !adopted.current) { adopted.current = true; setLook({ ...cleanSettings(kept), kind: 'trybe', formats: ['vertical'], logo: null, pictures: [], callouts: [] }) }
      if (d.defaults && !adopted.current) { adopted.current = true; const saved = cleanSettings(d.defaults); setLook({ ...saved, kind: 'trybe', formats: ['vertical'], logo: null, pictures: [], callouts: [], captions: true, title: { ...saved.title, on: false, text: '' } }) }
    } catch { setErr('Your videos for this brand could not be read. Check your connection.') }
  }, [brand.id, project?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setEdits(null); void load() }, [load])
  // A video still being made, or made with its captions or pictures still being checked (lib/caption-check, lib/picture-rules).
  const busy = (edits ?? []).some((e) => (e.status !== 'done' && e.status !== 'failed') || e.studio?.captions?.tone === 'wait' || e.studio?.pictures?.tone === 'wait')
  // CLIP FIRST (lib/studio-clips): the clips each video is put together from, and the videos.
  const clipRows = byLabel((edits ?? []).filter((e) => e.studio?.role === 'clip'))
  const videos = (edits ?? []).filter((e) => e.studio?.role !== 'clip')
  const [retrying, setRetrying] = useState<string | null>(null)
  const retryClip = async (e: StudioEdit) => {
    setRetrying(e.id)
    try {
      const r = await fetch('/api/review-edit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'retry', id: e.id }), signal: AbortSignal.timeout(30_000) })
      const d = await r.json().catch(() => ({})) as { error?: string }
      if (!r.ok) toast.error(d.error || `MVP answered ${r.status}.`)
      await load()
    } catch { toast.error('No answer from MVP. Check your connection.') }
    setRetrying(null)
  }
  useEffect(() => {
    if (!busy) return
    const t = setInterval(() => { void load() }, 20_000)
    return () => clearInterval(t)
  }, [busy, load])

  // Google Drive is connected from this page and comes back to it (lib/drive-return), for Pro and TRYBE MVP Plus alike.
  const connectDrive = () => { window.location.href = driveConnectHref(`${window.location.pathname}${window.location.search}`) }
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

  const set = (patch: Partial<EditSettings>) => setLook((l) => ({ ...l, ...patch }))
  // A set with no look yet starts on the member's saved look, else Auto (the kit's rotation).
  useEffect(() => {
    if (canKit && adopted.current && !look.kit) setLook((l) => (l.kit ? l : { ...l, kit: savedKit ?? { ...DEFAULT_KIT, own: { ...DEFAULT_KIT.own } } }))
  }, [canKit, look.kit, savedKit])
  const kitOn = canKit && !!look.kit && look.kit.mode !== 'classic'
  const saveKit = async (k: KitChoice): Promise<boolean> => {
    try {
      const r = await fetch('/api/review-edit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'save_kit', kit: k }), signal: AbortSignal.timeout(20_000) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) { toast.error(d.error || `MVP answered ${r.status}.`); return false }
      setSavedKit(d.kit ?? k)
      toast.success('Saved: every new set starts with this look.')
      return true
    } catch { toast.error('No answer from MVP. Check your connection.'); return false }
  }
  const setTitle = (patch: Partial<EditSettings['title']>) => setLook((l) => ({ ...l, title: { ...l.title, ...patch } }))
  // Every studio video: a vertical TRYBE ad, no logo, with the options ticked.
  const settings = cleanSettings({ ...look, kind: 'trybe', formats: ['vertical'], logo: null })
  // THE OPTIONS AND MUSIC, KEPT WITH THE VIDEO SET (migration 477), a moment
  // after the last change, so the set opens the same way after the shoot.
  const music = project?.options?.music ?? null
  const saveOptions = useCallback(async (next: { settings: EditSettings; music: { bedId: string; label: string } | null }) => {
    if (!project) return
    try {
      const r = await fetch('/api/labs/trybe-studio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'options', projectId: project.id, videoType: project.videoType, options: next }), signal: AbortSignal.timeout(20_000) })
      const j = await r.json().catch(() => ({}))
      if (r.ok && j.project) onProject?.(j.project as BuilderProject)
    } catch { /* kept on this page; saved with the next change */ }
  }, [project, onProject])
  const lookKey = JSON.stringify(settings)
  useEffect(() => {
    if (!project || !adopted.current) return
    const t = setTimeout(() => { void saveOptions({ settings, music }) }, 1200)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookKey])
  const voiceover = project?.videoType === 'voiceover'

  const saveSend = async (id: string, send: Record<string, unknown>) => {
    try { await fetch('/api/review-edit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'studio_sent', id, send }), signal: AbortSignal.timeout(20_000) }) } catch { /* said on the card; the record in Drop has it too */ }
  }

  async function sendOne(e: StudioEdit, n: number) {
    const out = outputOf(e)
    if (!out) return
    const block = choiceBlocker(choice)
    if (block) { toast.error(`${block} first, above the list.`); return }
    if (needsConfirm(e) && !window.confirm(`This video breaks one of ${brand.name}'s rules. Send it anyway?`)) return
    const say = (t: string) => setSending((m) => ({ ...m, [e.id]: t }))
    say('Checking the file')
    try {
      // The file's size, which TRYBE asks for before it takes the upload.
      const head = await fetch(out.url, { method: 'HEAD', signal: AbortSignal.timeout(20_000) })
      const size = Number(head.headers.get('content-length'))
      if (!head.ok || !(size > 0)) throw new Error('MVP could not find the finished file. Make it again in the Review Editor.')
      say('Making the record')
      const made = await browserHttp('/api/drop', { method: 'POST', body: {
        action: 'create', name: `Studio ${brand.name}`.slice(0, 80),
        items: [{ fileName: studioFileName(brand.name, e.name, n), sourceUrl: out.url, mimeType: 'video/mp4', sizeBytes: size, durationSeconds: Math.round(out.seconds), width: 1080, height: 1920,
          kind: 'vertical', toLiftoff: false, toBlog: false, toTrybe: true, places: [], trybe: choice }],
      } })
      const itemId = (made.json.items as Array<{ id: string }> | undefined)?.[0]?.id
      if (!made.ok || !itemId) throw new Error(String(made.json.error || 'MVP could not keep the record of this send.'))
      await saveSend(e.id, { state: 'sending', itemId })
      const res = await sendDropToTrybe({
        id: itemId, source_url: out.url, file_name: studioFileName(brand.name, e.name, n), mime_type: 'video/mp4', size_bytes: size,
        trybe_brand_id: choice.brandId, trybe_program_id: choice.programId, trybe_angle_id: choice.angleId,
        trybe_product_ids: choice.productIds, trybe_exclusive: choice.exclusive, trybe_notes: choice.notes,
      }, browserHttp, { api: requestTrybeApi, put: requestTrybePutFile, onStep: (t, done, total) => say(total && total > 1 ? `${t} (${done ?? 0} of ${total})` : t) })
      if (!res) { await saveSend(e.id, { state: 'failed', itemId, note: 'Another tab is already sending this one.' }); toast.error('Another tab is already sending this one.') }
      else if (res.state === 'in_review') { await saveSend(e.id, { state: 'in_review', itemId }); toast.success(`${brand.name} has it, waiting on their review.`) }
      else if (res.state === 'sent_unconfirmed') { await saveSend(e.id, { state: 'sent_unconfirmed', itemId, note: `TRYBE took it, but it is not in your ${brand.name} submissions yet. Check TRYBE before sending it again.` }) }
      else { await saveSend(e.id, { state: 'failed', itemId, note: res.error || 'TRYBE did not take it.' }); toast.error(`Not sent: ${res.error || 'TRYBE did not take it.'}`) }
    } catch (x) {
      const why = x instanceof Error ? x.message : 'The send stopped.'
      await saveSend(e.id, { state: 'failed', note: why })
      toast.error(why)
    } finally {
      setSending((m) => { const n2 = { ...m }; delete n2[e.id]; return n2 })
      await load()
    }
  }

  const aw = allowanceWords(allowance)
  const brandAsMine = (brands ?? []).filter((b) => b.id === brand.id)
  return (
    <section className="rounded-2xl border p-5 space-y-4" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} aria-label="Your videos">
      <div data-tour="vb-make" className="flex flex-wrap items-start gap-2">
        <div className="flex-1 min-w-[16rem]">
          <h3 className="text-[17px] font-bold inline-flex items-center gap-1.5"><Film size={17} style={{ color: ACCENT }} /> Your {brand.name} videos</h3>
          <p className="text-[12.5px]" style={soft}>Tick what you want, add your hooks, bodies, CTAs and B-roll, and MVP puts them together into every combination, edits each as a TRYBE ad{hasRules ? `, checks it against ${brand.name}'s rules` : ''} and sends it to {brand.name} when you press Send.</p>
        </div>
        {aw && <span className="rounded-full px-3 py-1 text-[12px] font-bold" style={allowance?.left === 0 ? { background: 'rgb(220 38 38 / 0.10)', color: RED } : { background: 'rgb(var(--brand-rgb) / 0.10)', color: ACCENT }}>{aw}</span>}
      </div>
      {/* THE BRAND'S RULES, NEVER MISSED (Seb, 2026-12-01: "brand rules and briefs
          are important notes that users should always have"). */}
      {!hasRules && (
        <div className="rounded-xl border-2 p-3 flex flex-wrap items-center gap-3" style={{ borderColor: AMBER, background: 'rgba(180,83,9,0.06)' }} role="status">
          <p className="flex-1 min-w-[14rem] text-[13px] inline-flex items-start gap-1.5" style={{ color: AMBER }}>
            {rulesWorking ? <Loader2 size={14} className="mt-0.5 shrink-0 animate-spin" /> : <AlertTriangle size={14} className="mt-0.5 shrink-0" />}
            <span>{rulesWorking ? `MVP is still reading ${brand.name}’s brief and rules. Videos made before it finishes are not checked against them.` : `${brand.name}’s rules are not read, so these videos cannot be checked against its brief.`}</span>
          </p>
          {onRules && <button type="button" onClick={onRules} className="rounded-xl px-3 py-2 text-[13px] font-semibold" style={{ border: `1px solid ${AMBER}`, color: AMBER }}>{rulesWorking ? 'See the rules' : 'Read the rules'}</button>}
        </div>
      )}

      {/* THE OPTIONS, ticked by the creator, on every video added below. */}
      <div>
        <p className="text-[11.5px] font-bold uppercase mb-2 inline-flex items-center gap-1.5" style={{ ...soft, letterSpacing: '0.07em' }}><SlidersHorizontal size={12} /> Options for every video you add</p>
        <div className="grid sm:grid-cols-2 gap-2">
          <Toggle on={look.captions} onChange={(v) => set({ captions: v })} label="Captions" says="Word by word, from what is said." />
          <Toggle on={look.broll} onChange={(v) => set({ broll: v })} label="B-roll over the talk" says="When you add B-roll files with the takes." />
          <Toggle on={look.zooms} onChange={(v) => set({ zooms: v })} label="Zooms" says="Slow push-ins on the key lines." />
          <Toggle on={look.smoothCuts !== false} onChange={(v) => set({ smoothCuts: v })} label="Smooth cuts" says="A cut inside a take blends instead of jumping." />
          <label className="flex items-start gap-2 rounded-xl border px-3 py-2" style={{ borderColor: 'var(--border)' }}>
            <span className="flex-1"><span className="text-[13.5px] font-semibold block">Where clips meet</span><span className="text-[12px]" style={soft}>Hook to body to CTA. Jump cuts are normal in UGC; mixed keeps a set from looking alike.</span>
              <select aria-label="Where clips meet" value={joinsOf(look)} onChange={(e) => set({ joins: e.target.value as JoinCuts })} className="mt-1.5 rounded-lg border bg-transparent px-2 py-1 text-[12.5px]" style={{ borderColor: 'var(--border)' }}>
                {JOIN_CUTS.map((j) => <option key={j} value={j}>{JOIN_WORDS[j]}</option>)}
              </select>
            </span>
          </label>
          {canQuick && <Toggle on={look.quickClips === true} onChange={(v) => set({ quickClips: v })} label="Quick hooks and CTAs (Labs)" says="Cut from their words alone, kept as said with the dead air out. Bodies keep MVP's plan." />}
          <Toggle on={look.color} onChange={(v) => set({ color: v })} label="Colour boost" says="A gentle lift to colour and contrast." />
          {!kitOn && <Toggle on={look.title.on} onChange={(v) => setTitle({ on: v })} label="Title" says="On screen at the start. Left empty, MVP writes one for each video." />}
        </div>
        {kitOn && look.kit && mixFor(look.kit, 0)?.title !== 'none' && (
          <label className="mt-2 flex flex-col gap-1 text-[12.5px]">
            <span className="font-semibold">Title words <span className="font-normal" style={soft}>(drawn in the look&rsquo;s title style; empty: MVP writes one for each video)</span></span>
            <input id="look-title-words" value={look.title.text} onChange={(e) => setTitle({ text: e.target.value.slice(0, 60) })} placeholder="Empty for one each" className="rounded-xl border bg-transparent px-3 py-1.5 text-[13px]" style={{ borderColor: 'var(--border)' }} />
          </label>
        )}
        {!kitOn && look.title.on && (
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-[12.5px]">
            <input value={look.title.text} onChange={(e) => setTitle({ text: e.target.value.slice(0, 80) })} placeholder="Title for every video, or empty for one each" className="flex-1 min-w-[14rem] rounded-xl border bg-transparent px-3 py-1.5 text-[13px]" style={{ borderColor: 'var(--border)' }} />
            <label className="inline-flex items-center gap-1.5">Look <select value={look.title.look} onChange={(e) => setTitle({ look: e.target.value as TitleLook })} className="rounded-lg border bg-transparent px-2 py-1" style={{ borderColor: 'var(--border)' }}>{TITLE_LOOKS.map((l) => <option key={l} value={l}>{LOOK_WORDS[l]}</option>)}</select></label>
            <label className="inline-flex items-center gap-1.5">Colour <select value={look.title.color} onChange={(e) => setTitle({ color: e.target.value as TitleColor })} className="rounded-lg border bg-transparent px-2 py-1" style={{ borderColor: 'var(--border)' }}>{(Object.keys(TITLE_COLORS) as TitleColor[]).map((c) => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}</select></label>
            <label className="inline-flex items-center gap-1.5">Size <select value={look.title.size} onChange={(e) => setTitle({ size: e.target.value as LogoSize })} className="rounded-lg border bg-transparent px-2 py-1" style={{ borderColor: 'var(--border)' }}>{(['small', 'medium', 'large'] as LogoSize[]).map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}</select></label>
            <label className="inline-flex items-center gap-1.5">Where <select value={look.title.position} onChange={(e) => setTitle({ position: e.target.value as 'top' | 'bottom' })} className="rounded-lg border bg-transparent px-2 py-1" style={{ borderColor: 'var(--border)' }}><option value="top">Top</option><option value="bottom">Bottom</option></select></label>
            <label className="inline-flex items-center gap-1.5">For <select value={look.title.seconds} onChange={(e) => setTitle({ seconds: Number(e.target.value) })} className="rounded-lg border bg-transparent px-2 py-1" style={{ borderColor: 'var(--border)' }}>{[2, 3, 4, 5, 6, 8, 0].map((n) => <option key={n} value={n}>{n === 0 ? 'the whole video' : `${n} seconds`}</option>)}</select></label>
          </div>
        )}
        {canKit && look.kit
          ? <div className="mt-3"><StudioLook kit={look.kit} onChange={(k) => set({ kit: k })} brand={brand.name} title={look.title.text} savedKit={savedKit} onSaveDefault={saveKit} intent={canIntent} packs={canPacks} sfx={canSfx} cutouts={canCutout} captions={look.captions} /></div>
          : <p className="text-[12px] mt-2" style={soft}>Coming next: caption styles, end cues and fine print.</p>}
      </div>

      {/* HOOKS × BODIES × CTAs, WITH B-ROLL (Seb, 2026-11-26): the studio's way in. */}
      {/* MUSIC (Seb, 2026-11-27: "this is also where we choose if we want music or not and what type of music"). */}
      <StudioMusic picked={music} onPick={(m) => void saveOptions({ settings, music: m })} disabled={!project} brandId={brand.id} brandName={brand.name} />

      {/* VOICEOVER SETS (Seb, 2026-11-27: "we need to update.."): your voice for each part, your B-roll for the picture. */}
      {/* ONE RECORDING, THE PLANNED VIDEOS (lib/voice-lines; Seb, 2026-11-28): each planned video's voice joined line by line. */}
      {project && <StudioLines project={project} brand={brand} settings={settings} trybeLeft={allowance?.left ?? null} onProject={(p) => onProject?.(p)} onAdded={load} namePrefix={project.product.toLowerCase().startsWith(brand.name.toLowerCase()) ? project.product : `${brand.name} ${project.product}`} />}
      {voiceover && <p className="text-[12.5px]" style={soft}>This set is {VIDEO_TYPES.voiceover.label.toLowerCase()}: add your recorded voice for each hook, body and CTA, and the B-roll that makes the picture. To make talking to camera videos instead, pick {VIDEO_TYPES.talking.label} in the Scripts step.</p>}
      <StudioMixer key={voiceover ? 'voiceover' : 'talking'} takeAll={takeAll} voiceover={voiceover} hasScripts={!!project?.scripts} scripts={project?.scripts ?? null} plan={readPlan(project?.options?.plan, project?.scripts ?? null)} brand={brand} settings={settings} trybeLeft={allowance?.left ?? null} onAdded={load} projectId={project?.id ?? null} namePrefix={project ? (project.product.toLowerCase().startsWith(brand.name.toLowerCase()) ? project.product : `${brand.name} ${project.product}`) : brand.name} />

      {/* A WHOLE VIDEO IN ONE TAKE: the review editor's own batch, vertical only. */}
      <details className="rounded-xl border px-3 py-2" style={{ borderColor: 'var(--border)' }}>
      <summary className="cursor-pointer text-[13px] font-semibold">A whole video filmed in one take? Add it here instead</summary>
      <div className="flex flex-wrap gap-2 mt-2">
        <button className={btn} style={from === 'computer' ? { background: 'rgb(var(--brand-rgb) / 0.10)', color: ACCENT, border: '1px solid transparent' } : btnSoft} onClick={() => setFrom(from === 'computer' ? null : 'computer')} aria-expanded={from === 'computer'}><UploadCloud size={14} /> From this computer</button>
        <button className={btn} style={from === 'drive' ? { background: 'rgb(var(--brand-rgb) / 0.10)', color: ACCENT, border: '1px solid transparent' } : btnSoft} onClick={() => setFrom(from === 'drive' ? null : 'drive')} aria-expanded={from === 'drive'}><HardDrive size={14} /> From Google Drive</button>
      </div>
      {from === 'computer' && <ComputerBatch settings={settings} onAdded={load} left={null} trybeLeft={allowance?.left ?? null} studio={{ brandId: brand.id, projectId: project?.id ?? null }} />}
      {from === 'drive' && (drive === null
        ? <p className="text-[13px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={13} className="animate-spin" /> Checking Google Drive...</p>
        : drive.connected
          ? <DriveBatch drive={drive} loadDrive={loadDrive} settings={settings} onAdded={load} left={null} trybeLeft={allowance?.left ?? null} studio={{ brandId: brand.id, projectId: project?.id ?? null }} />
          : <p className="text-[13px]" style={soft}>{drive.error ? `${drive.error} ` : ''}Google Drive is not connected yet. <button type="button" onClick={() => connectDrive()} className="font-semibold underline" style={{ color: ACCENT }}>Connect Google Drive</button>: Google asks which account, then you come back to this page.</p>)}
      </details>

      {err && <p className="text-[13px] inline-flex items-start gap-1.5" style={{ color: AMBER }}><AlertTriangle size={14} className="mt-0.5 shrink-0" /> {err} <button onClick={() => void load()} className="ml-1 inline-flex items-center gap-1 font-semibold" style={{ color: ACCENT }}><RotateCcw size={12} /> Try again</button></p>}
      {!edits && !err && <p className="text-[13px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={13} className="animate-spin" /> Reading your {brand.name} videos...</p>}
      {edits && edits.length === 0 && <p className="text-[13px]" style={soft}>No {brand.name} videos yet. Add your hooks and bodies above, then press Process.</p>}

      {/* THE CLIPS (clip first): each edited once, every video below put together from them. */}
      {clipRows.length > 0 && (
        <div className="rounded-xl border p-3 space-y-2" style={{ borderColor: 'var(--border)' }}>
          <p className="text-[13px] font-semibold">Clips: {clipRows.filter((c) => c.status === 'done').length} of {clipRows.length} edited{clipRows.some((c) => c.status === 'failed') ? `, ${clipRows.filter((c) => c.status === 'failed').length} not` : ''}</p>
          <p className="text-[12px]" style={soft}>Each hook, body and CTA is edited once, and every video below is put together from them. {VIDEO_EDITING_OFF ? null : hasEditor
            ? <>To change a clip&rsquo;s cuts, open it in the <a href="/review-editor" className="font-semibold underline" style={{ color: ACCENT }}>Review Editor</a> and press Make it again: every video with it is put together again by itself, except one already sent.</>
            : <>A clip that was not edited has Try again. Changing a clip&rsquo;s cuts by hand is part of the Review Editor, which comes with MVP Pro.</>}</p>
          <ul className="flex flex-wrap gap-2">
            {clipRows.map((c) => {
              const w = clipWord(c.status)
              const out = outputOf(c)
              return (
                <li key={c.id} className="rounded-lg border px-2 py-1 text-[12.5px] inline-flex items-center gap-1.5" style={{ borderColor: w.tone === 'bad' ? RED : 'var(--border)' }} title={c.note || undefined}>
                  <span className="font-bold" style={{ color: ACCENT }}>{c.studio?.part}</span>
                  {w.tone === 'wait' && <Loader2 size={11} className="animate-spin" style={soft} />}
                  <span style={{ color: TONE[w.tone] }}>{w.word}</span>
                  {out && <a href={out.url} target="_blank" rel="noopener noreferrer" className="font-semibold" style={{ color: ACCENT }}>Watch</a>}
                  {c.status === 'failed' && !needsNewTake(c.note) && <button onClick={() => void retryClip(c)} disabled={retrying === c.id} className="font-semibold underline" style={{ color: ACCENT }}>{retrying === c.id ? 'Trying' : 'Try again'}</button>}
                </li>
              )
            })}
          </ul>
          {clipRows.filter((c) => c.status === 'failed' && c.note).map((c) => <p key={c.id} className="text-[12.5px]" style={{ color: RED }}>{c.studio?.part}: {c.note}</p>)}
        </div>
      )}

      {videos.some((e) => canSendNow(e)) && (
        <div className="rounded-xl border p-3 space-y-2" style={{ borderColor: 'var(--border)' }}>
          <p className="text-[13px] font-semibold inline-flex items-center gap-1.5"><Send size={14} style={{ color: ACCENT }} /> How they go to {brand.name}</p>
          {!canSend
            ? <p className="text-[12.5px]" style={{ color: AMBER }}>Sending needs SCOUT on TRYBE: install or update it, sign in to TRYBE in this Chrome, then reload.</p>
            : <DropTrybePicker brands={brandAsMine.length ? brandAsMine : brands} brandsError={brandsError} value={choice} onChange={setChoice} />}
        </div>
      )}

      {videos.length > 0 && (
        <ul className="space-y-2">
          {videos.map((e, i) => {
            const st = studioStage(e, brand.name)
            const out = outputOf(e)
            const now = sending[e.id]
            return (
              <li key={e.id} className="rounded-xl border px-3 py-2.5 space-y-1.5" style={{ borderColor: st.tone === 'bad' ? RED : 'var(--border)' }}>
                {e.studio?.variation && e.status === 'done' && project && <RejectWhy editId={e.id} name={e.name || ''} projectId={project.id} onDone={load} />}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-[14px] font-semibold">{e.name || `Video ${videos.length - i}`}</span>
                  <span className="text-[11.5px] font-bold rounded-full px-2 py-0.5" style={{ background: 'var(--surface-2)', color: TONE[st.tone] }}>{now ?? st.word}</span>
                  {out && <span className="text-[12px] tabular-nums" style={soft}>{Math.round(out.seconds)}s</span>}
                  <span className="ml-auto inline-flex items-center gap-3">
                    {out && <a href={out.url} target="_blank" rel="noopener noreferrer" className="text-[12.5px] font-semibold inline-flex items-center gap-1" style={{ color: ACCENT }}><Film size={12} /> Watch</a>}
                    {out && <a href={out.url} download={studioFileName(brand.name, e.name, videos.length - i)} className="text-[12.5px] font-semibold inline-flex items-center gap-1" style={{ color: ACCENT }}><Download size={12} /> Download</a>}
                    {/* The stills before the render, one link per look: amber when that look found something, so a fixed look never reads as a clean one. */}
                    {(e.studio?.stills ?? []).filter((s) => s.made && s.sheet).map((s) => <a key={s.round} href={s.sheet!} target="_blank" rel="noopener noreferrer" className="text-[12.5px] font-semibold" style={{ color: s.pass === true ? ACCENT : AMBER }} title={s.pass === true ? 'It works' : s.pass == null ? 'MVP could not look at it' : s.fixed.length ? 'Something was found and fixed before the next look' : 'Something was found that a make cannot fix'}>Stills {s.round}</a>)}
                    {e.studio?.qaSheet && <a href={e.studio.qaSheet} target="_blank" rel="noopener noreferrer" className="text-[12.5px] font-semibold" style={{ color: e.studio.viewer?.pass === false ? AMBER : ACCENT }}>QA sheet</a>}
                    {cleanOf(e) && <a href={cleanOf(e)!.url} download={studioFileName(brand.name, `${e.name || 'video'} no captions`, videos.length - i)} className="text-[12.5px] font-semibold inline-flex items-center gap-1" style={{ color: ACCENT }}><Download size={12} /> Without captions</a>}
                    {canSendNow(e) && canSend && <button disabled={!!now} onClick={() => void sendOne(e, videos.length - i)} className={btn} style={{ background: ACCENT, color: '#fff', padding: '6px 12px' }}>{now ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Send to {brand.name}</button>}
                  </span>
                </div>
                {e.status !== 'done' && e.note && <p className="text-[12.5px] inline-flex items-center gap-1.5" style={{ color: e.status === 'failed' ? RED : 'var(--text-3)' }}>{e.status !== 'failed' && <Loader2 size={12} className="animate-spin" />} {e.note}</p>}
                {/* A video that could not be put together is put together again from its clips as they are now. */}
                {e.status === 'failed' && e.studio?.role === 'combo' && !needsNewTake(e.note) && <button onClick={() => void retryClip(e)} disabled={retrying === e.id} className="text-[12.5px] font-semibold inline-flex items-center gap-1 underline" style={{ color: ACCENT }}>{retrying === e.id ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />} {retrying === e.id ? 'Trying' : 'Try again'}</button>}
                {/* WHAT WAS MADE, said from what the video server reported: music left out reads amber, never as in (lib/studio-render). */}
                {e.status === 'done' && e.note && <p className="text-[12.5px]" style={{ color: e.placed?.music?.missed ? AMBER : 'var(--text-3)' }}>{e.note}</p>}
                {/* ITS CAPTIONS AGAINST ITS OWN FINISHED SOUND (lib/caption-check): a match, what to look at (amber), could not be checked (amber, said), or being checked. */}
                {e.status === 'done' && e.studio?.captions && <p className="text-[12.5px] inline-flex items-start gap-1.5" style={{ color: e.studio.captions.tone === 'ok' ? GREEN : e.studio.captions.tone === 'wait' ? 'var(--text-3)' : AMBER }}>{e.studio.captions.tone === 'wait' ? <Loader2 size={12} className="animate-spin mt-[3px] shrink-0" /> : e.studio.captions.tone === 'ok' ? <Check size={12} className="mt-[3px] shrink-0" /> : <AlertTriangle size={12} className="mt-[3px] shrink-0" />}<span>{e.studio.captions.text}</span></p>}
                {/* THE BRIEF'S PICTURE RULES ON THE FINISHED VIDEO (lib/picture-rules, Labs): each rule kept, not kept, or not told. */}
                {e.status === 'done' && e.studio?.pictures && <PictureRules p={e.studio.pictures} />}
                {e.studio?.send?.note && <p className="text-[12.5px]" style={{ color: e.studio.send.state === 'failed' ? RED : AMBER }}>{e.studio.send.note}</p>}
                {/* WHEN MVP DELETES IT (lib/edited-videos; Seb, 2026-12-02: 14 days after sent, 30 if never sent). */}
                {e.status === 'done' && e.createdAt && (() => { const d = deleteWords(videoDeleteAt({ madeAt: e.madeAt ?? null, createdAt: e.createdAt, send: e.studio?.send ?? null })); return <p className="text-[12.5px]" style={{ color: d.tone === 'ok' ? 'var(--text-3)' : AMBER }}>{d.text}</p> })()}
                {/* EDITING WITH INTENT (lib/intent-run): the story with the sound off, or why there is none, never silence. */}
                {e.studio?.intent && (e.studio.intent.missed
                  ? <p className="text-[12.5px] inline-flex items-start gap-1" style={{ color: AMBER }}><AlertTriangle size={12} className="mt-0.5 shrink-0" /> No titles from what is said on this one: {e.studio.intent.missed}. It has its hook title and captions, as before.</p>
                  : e.studio.intent.read.length > 0 && (
                    <div className="text-[12.5px] space-y-0.5">
                      <p><span className="font-semibold">With the sound off it reads:</span> <span style={soft}>{e.studio.intent.read.join(' \u203a ')}</span></p>
                      {e.studio.intent.placedBy && <p style={soft}>{e.studio.intent.placedBy}</p>}
                      {e.studio.intent.warnings.map((w) => <p key={w} className="inline-flex items-start gap-1" style={{ color: AMBER }}><AlertTriangle size={12} className="mt-0.5 shrink-0" /> {w}</p>)}
                      {/* What the checks or the placement left out, said, never silently gone. */}
                      {e.studio.intent.dropped.length > 0 && (
                        <details>
                          <summary className="cursor-pointer" style={{ color: e.studio.intent.dropped.some((d) => d.startsWith('Your change: ')) ? AMBER : 'var(--text-3)' }}>What MVP left out ({e.studio.intent.dropped.length})</summary>
                          <ul className="mt-1 space-y-0.5 list-disc pl-5" style={soft}>{e.studio.intent.dropped.map((d) => <li key={d}>{d}</li>)}</ul>
                        </details>
                      )}
                    </div>
                  ))}
                {/* THE MEMBER'S REVIEW (lib/intent-review, step 7): how much shows, each title to change or take out, made again with no new call. */}
                {canIntent && e.studio?.role === 'combo' && e.studio.intent?.plan && (
                  <IntentReview editId={e.id} plan={e.studio.intent.plan} packed={e.studio.intent.words ?? null} edits={e.studio.intent.edits ?? null} intensity={e.studio.intent.intensity ?? null}
                    busy={['making', 'waiting', 'ready_to_make'].includes(e.status)} onDone={load} />
                )}
                {e.studio?.check && (
                  <ul className="flex flex-wrap gap-x-4 gap-y-1">
                    {e.studio.check.items.map((it) => (
                      <li key={it.text} className="text-[12.5px] inline-flex items-start gap-1" style={{ color: it.tone === 'ok' ? GREEN : it.tone === 'bad' ? RED : AMBER }}>
                        {it.tone === 'ok' ? <Check size={12} className="mt-0.5 shrink-0" /> : <AlertTriangle size={12} className="mt-0.5 shrink-0" />} {it.text}
                      </li>
                    ))}
                  </ul>
                )}
                {e.status === 'done' && !VIDEO_EDITING_OFF && (e.studio?.role === 'combo'
                  ? <p className="text-[12px]" style={soft}>To change its cuts, change its clips in the Review Editor; it is put together again by itself.</p>
                  : <a href="/review-editor" className="text-[12px] font-semibold" style={{ color: ACCENT }}>Change the cuts in the Review Editor</a>)}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** NOT GOOD ENOUGH? SAY WHY (lib/studio-learned; Seb's method, step 11): the
 *  reason becomes one of the creator's rules, read by every later hook check,
 *  shot plan and viewer check. */
function RejectWhy({ editId, name, projectId, onDone }: { editId: string; name: string; projectId: string; onDone: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [why, setWhy] = useState('')
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  async function send() {
    if (busy || why.trim().length < 8) return
    setBusy(true); setSaid(null)
    try {
      const r = await fetch('/api/labs/trybe-studio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'reject', projectId, editId, name, reason: why }), signal: AbortSignal.timeout(30_000) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || `MVP answered ${r.status}`)
      setSaid(`Kept as one of your rules (${j.rules} in all). MVP follows it from the next check on.`)
      setOpen(false); setWhy('')
      await onDone()
    } catch (e) { setSaid(e instanceof Error ? e.message : 'Not kept.') } finally { setBusy(false) }
  }
  return (
    <div className="order-last text-[12.5px]">
      {!open && <button onClick={() => setOpen(true)} className="underline" style={{ color: 'var(--text-3)' }}>Not good enough to post? Say why</button>}
      {open && (
        <div className="flex flex-wrap items-center gap-2">
          <input value={why} onChange={(ev) => setWhy(ev.target.value.slice(0, 400))} placeholder="e.g. The hook promises a secret and the body never says what it is." className="flex-1 min-w-[16rem] rounded-lg border bg-transparent px-2.5 py-1.5" style={{ borderColor: 'var(--border)' }} />
          <button onClick={() => void send()} disabled={busy || why.trim().length < 8} className="rounded-lg px-3 py-1.5 font-semibold disabled:opacity-50" style={{ background: 'var(--accent)', color: '#fff' }}>Keep as a rule</button>
          <button onClick={() => setOpen(false)} className="underline" style={{ color: 'var(--text-3)' }}>Cancel</button>
        </div>
      )}
      {said && <p style={{ color: 'var(--text-3)' }}>{said}</p>}
    </div>
  )
}

/** The brief's picture rules as checked on the finished video (lib/picture-rules): the line, green only when every
 *  rule was kept; each rule under it, what was not kept or not told first; all kept folds the list away. */
function PictureRules({ p }: { p: NonNullable<NonNullable<StudioEdit['studio']>['pictures']> }) {
  const color = p.tone === 'ok' ? GREEN : p.tone === 'wait' || p.tone === 'none' ? 'var(--text-3)' : AMBER
  const icon = p.tone === 'wait' ? <Loader2 size={12} className="animate-spin mt-[3px] shrink-0" /> : p.tone === 'ok' ? <Check size={12} className="mt-[3px] shrink-0" /> : p.tone === 'none' ? null : <AlertTriangle size={12} className="mt-[3px] shrink-0" />
  const list = (
    <ul className="space-y-0.5 pl-4">
      {p.items.map((it, k) => <li key={k} className="text-[12.5px] inline-flex items-start gap-1.5 w-full" style={{ color: it.tone === 'ok' ? 'var(--text-3)' : AMBER }}>{it.tone === 'ok' ? <Check size={11} className="mt-[3px] shrink-0" style={{ color: GREEN }} /> : <AlertTriangle size={11} className="mt-[3px] shrink-0" />}<span>{it.text}</span></li>)}
    </ul>
  )
  return (
    <div className="space-y-1">
      <p className="text-[12.5px] inline-flex items-start gap-1.5" style={{ color }}>{icon}<span>{p.text}</span></p>
      {p.items.length > 0 && (p.tone === 'ok'
        ? <details><summary className="text-[12px] font-semibold cursor-pointer pl-4" style={{ color: ACCENT }}>See each rule</summary>{list}</details>
        : list)}
    </div>
  )
}
