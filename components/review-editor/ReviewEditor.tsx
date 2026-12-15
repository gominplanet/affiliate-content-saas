'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE REVIEW EDITOR (Labs). Two takes in: the review in one go, the B-roll in
// another. MVP cuts the mistakes, puts the B-roll where it is talked about,
// adds the logo, title, zooms and colour, and makes it wide (Amazon and
// YouTube) and or vertical (TRYBE, TikTok). Add a batch and leave it: each
// video moves through the queue by itself (lib/review-edit-server), and
// every card says where it is and what MVP did, so a video still being read
// never looks like one that failed, and a cut is never silent.
//
// THE PAGE IN THREE PARTS (Seb, 2026-10-30: "Can we clean this up?"):
//   1. Your look: the logo, title, pictures and edit choices, set and saved
//      once (migration 462), shown as a short summary until edited.
//   2. Add videos: a batch from Google Drive, or one video.
//   3. Your videos: one card each, its state in one line, the finished video
//      with Send to Drop beside it, and everything to change folded away.
//
// THE NEW LOOK (lib/look, behind Labs; Seb, 2026-11-03: "I like the new
// design... We can continue with that"): a header card that says what the
// editor does with Add videos and How to shoot it as buttons, the three steps,
// filters over Your videos, coloured status tags, a progress bar while a video
// is made, and round teal buttons. The old look is drawn as it was.

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, UploadCloud, Check, AlertTriangle, Film, Scissors, Clapperboard, Download, Send, Trash2, RotateCcw, Wand2, ImagePlus, HardDrive, Pencil, ChevronDown, Layers, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useLook, useSection } from '@/components/layout/shell-nav-context'
import { createBrowserClient } from '@/lib/supabase/client'
import { BULK_VIDEO_MAX_BYTES, tooBigWords } from '@/lib/clip-source-limits'
import { uploadTake } from '@/components/review-editor/upload-take'
import { pickFromDrive, pickVideosFromDrive, type DriveState } from '@/components/review-editor/drive-picker'
import { MAX_FILES } from '@/lib/review-edit-batch'
import DriveBatch from '@/components/review-editor/DriveBatch'
import ComputerBatch from '@/components/review-editor/ComputerBatch'
import CalloutPicker from '@/components/review-editor/CalloutPicker'
import { BURN_KEEP_DAYS } from '@/lib/burn-retention'
import { normalizeAsinInput } from '@/lib/asin'
import {
  DEFAULT_SETTINGS, FORMAT_WORDS, KIND_WORDS, LOGO_OPACITY, LOGO_SIZES, LOGO_WHEN_WORDS, LOGO_WIDTH, MAX_PICTURES, SHOW_SECONDS, PICTURE_WHEN_WORDS, PICTURE_WIDTH, POSITIONS, POSITION_WORDS, SPOTS,
  TITLE_COLORS, TITLE_LOOKS, TITLE_LOOK_WORDS, TITLE_SECONDS, CALLOUT_SECONDS_CHOICES, calloutSpot, clock, cleanSettings, downloadLink, kindLine,
  type CalloutLook, type CalloutTime, type EditSettings, type Format, type LogoSize, type LogoWhen, type Picture, type PictureTime, type PictureWhen, type Position, type Spot, type TitleColor, type VideoKind,
} from '@/lib/review-edit'
import { TealArt } from '@/components/layout/teal-ui'
import { lookParts, shownPart, type LookPart } from '@/lib/look-parts'
import { IDEA_MAX, ideaWords } from '@/lib/video-idea'
import MoreBroll from '@/components/review-editor/MoreBroll'
import VideoEditingOff from '@/components/ui/VideoEditingOff'
import { bannerFor } from '@/lib/banner-art'

// The brand colour: violet in the old look, teal in the new one (globals.css).
const PURPLE = 'var(--accent)'
const GREEN = '#15803D'
const AMBER = '#B45309'
const RED = '#B91C1C'
const BLUE = '#1a73e8'
const soft = { color: 'var(--text-3)' }
const card = 'rounded-2xl border p-4 sm:p-5'
const cardStyle = { borderColor: 'var(--border-2)', background: 'var(--surface)' }
const mb = (n: number) => `${Math.round(n / 1048576)} MB`

/** A take: uploading to MVP (url once up), or picked in Google Drive (driveId). */
interface Upl { name: string; bytes: number; sent: number; url: string | null; driveId?: string; error: string | null; /** A file from this computer: a link to it, to show its first frame. */ preview?: string }
interface EditView {
  id: string; name: string | null; status: string; note: string | null; product: string | null
  createdAt: string; madeAt: string | null; rawDeleted: boolean; hasBroll: boolean
  /** When the step it is on began. */
  since: string
  /** While being made: what the video server says it is doing with it. */
  onServer: { stage: string; pct: number | null; since: string; ahead: number; others: number } | { missing: true } | null
  /** Takes uploaded to MVP that are still kept; a Drive take is never kept by MVP. */
  rawInMvp: boolean; fromDrive: boolean
  /** The files each take is joined from, in order (one each, usually). */
  files?: { talk: string[]; broll: string[] }
  /** Waiting: how many videos go before it (turns between members). */
  turn?: number | null
  /** What its file is called when downloaded (lib/review-edit keepName). */
  keep?: { base: string; asin: string | null; product: string | null }
  settings: EditSettings
  review: { duration: number; width: number; height: number } | null
  outputs: Partial<Record<Format, { url: string; seconds: number }>> | null
  /** When MVP removed its copy, 30 days after it was made (lib/review-edit-retention); outputs is then null. */
  outputsRemovedAt?: string | null
  cuts: { k: number; kind: string; why: string; restored: boolean; at: string; text: string }[]
  broll: { k: number; off: boolean; why: string; shot: string; file?: string | null; line: string; at: string }[]
  /** Which B-roll files went in, and why any did not (several files only). */
  brollFiles?: string
  zooms: number
  /** What went on the video when it was last sent to be made, and what was left out. */
  placed: { title: { from: number; to: number } | { missed: string } | null; pictures: PictureTime[]; callouts?: CalloutTime[] } | null
  brollCheck: { fits: boolean; talk: string; shows: string } | null
  /** The creator's idea for it, and what MVP said it did with it (lib/video-idea). */
  idea?: string | null; followed?: string | null
  /** MVP has read it and decided its cuts. */
  planned?: boolean
}

/** What the idea box shows before anything is typed. */
const IDEA_EXAMPLE = 'For example: Open on the close-up of the lid. Keep it under a minute. Show it folding when I talk about storage. Title: Worth it for $30?'

/** The new look's status tag colours: teal while it moves, green when ready,
 *  red when it stopped, grey while it waits its turn. */
const TAG: Record<string, { ink: string; bg: string }> = {
  queued: { ink: 'var(--text-3)', bg: 'var(--surface-2)' },
  reading: { ink: 'var(--accent-text)', bg: 'rgb(var(--brand-rgb) / 0.12)' },
  ready_to_make: { ink: 'var(--accent-text)', bg: 'rgb(var(--brand-rgb) / 0.12)' },
  making: { ink: 'var(--accent-text)', bg: 'rgb(var(--brand-rgb) / 0.12)' },
  done: { ink: 'var(--earn)', bg: 'var(--earn-bg)' },
  failed: { ink: 'var(--fix)', bg: 'var(--fix-bg)' },
}

/** A button in the new look: round, teal and bold for the main one, outlined
 *  for the rest. Added after a button's own classes, which it overrides. */
const PILL = 'rounded-full px-5 font-extrabold'
const PILL_LINE = 'rounded-full px-4 border-[1.5px] font-bold'

const STATUS: Record<string, { words: string; color: string; busy?: boolean }> = {
  queued: { words: 'In line', color: 'var(--text-3)', busy: true },
  reading: { words: 'Reading your takes', color: PURPLE, busy: true },
  ready_to_make: { words: 'Waiting to be made', color: PURPLE, busy: true },
  making: { words: 'Being made', color: PURPLE, busy: true },
  done: { words: 'Ready', color: GREEN },
  failed: { words: 'Stopped', color: RED },
}

/** The video server's step, in words. */
function serverWords(s: { stage: string; pct: number | null; since: string; ahead: number; others: number }): string {
  const pct = s.pct != null ? ` (${s.pct}%)` : ''
  const mins = Math.max(0, Math.floor((Date.now() - Date.parse(s.since)) / 60_000))
  const for_ = mins >= 1 ? `, for ${mins} ${mins === 1 ? 'minute' : 'minutes'}` : ''
  switch (s.stage) {
    case 'wait': {
      const n = s.ahead + s.others
      return n ? `On the video server: waiting behind ${n} other ${n === 1 ? 'video' : 'videos'}${for_}.` : `On the video server: about to start${for_}.`
    }
    case 'download': return `On the video server: getting your talking take${pct}${for_}.`
    case 'broll': return `On the video server: getting your B-roll take${pct}${for_}.`
    case 'cut': return `On the video server: cutting the B-roll moments${pct}${for_}.`
    case 'look': return `On the video server: drawing the look (titles, captions, end cue)${pct}${for_}.`
    case 'make': return `On the video server: making the video${pct}${for_}.`
    case 'save': return `On the video server: saving the finished video${for_}.`
    default: return 'On the video server.'
  }
}

async function api(body: Record<string, unknown>) {
  const r = await fetch('/api/review-edit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || 'That did not work.')
  return d
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className="rounded-full border px-3 py-1 text-[12.5px] font-semibold"
      style={on ? { background: PURPLE, borderColor: PURPLE, color: '#fff' } : { borderColor: 'var(--border-2)', color: 'var(--text-2)' }}>{children}</button>
  )
}

function Toggle({ on, set, label, hint }: { on: boolean; set: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex items-start gap-2 text-[13px] cursor-pointer">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="mt-0.5" style={{ accentColor: PURPLE }} />
      <span><b className="font-semibold">{label}</b>{hint && <span className="block text-[12px]" style={soft}>{hint}</span>}</span>
    </label>
  )
}

/** A labelled group of choices, with a line under the one above. */
function Group({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <div className="py-4 border-t first:border-t-0 first:pt-0" style={{ borderColor: 'var(--border-2)' }}>
      <p className="text-[13.5px] font-bold">{title}</p>
      {note && <p className="text-[12px] mt-0.5" style={soft}>{note}</p>}
      <div className="mt-2">{children}</div>
    </div>
  )
}

/** A row of choices with its label in front. */
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 mt-2">
      <span className="text-[12px] w-16 shrink-0" style={soft}>{label}</span>
      {children}
    </div>
  )
}

/** The creator's picture library, shared by every video's choices. */
interface Library { pictures: string[]; busy: boolean; add: (f: File) => Promise<string | null>; forget: (url: string) => Promise<void> }
const checker = { background: 'repeating-conic-gradient(#ddd 0% 25%, #fff 0% 50%) 50% / 12px 12px' }
const newPicture = (url: string): Picture => ({ url, on: true, position: 'lower-right', size: 'medium', opacity: 1, when: 'whole', seconds: SHOW_SECONDS, say: '' })
const sizeWords = (z: LogoSize) => (z === 'small' ? 'Small' : z === 'medium' ? 'Medium' : 'Large')
const selectStyle = { borderColor: 'var(--border-2)', background: 'var(--surface)', color: 'var(--text)' }
const inputCls = 'w-full rounded-lg border px-3 py-1.5 text-[13px] bg-transparent'
const inputStyle = { borderColor: 'var(--border-2)', color: 'var(--text)' }

/** The title exactly as MVP draws it for the video (/api/review-edit/title),
 *  a moment after the typing stops. */
function useTitleUrl(t: EditSettings['title']): string {
  const want = `/api/review-edit/title?${new URLSearchParams({ text: t.text || 'Your title here', look: t.look, color: t.color, size: t.size, position: t.position })}`
  const [url, setUrl] = useState(want)
  useEffect(() => { const h = setTimeout(() => setUrl(want), 450); return () => clearTimeout(h) }, [want])
  return url
}

/** A product title exactly as MVP draws it for the video, in its own look. */
function useCalloutUrl(cl: CalloutLook, text: string, spot: Spot): string {
  const want = `/api/review-edit/title?${new URLSearchParams({ text, look: cl.look, color: cl.color, size: cl.size, position: spot === 'center' ? 'top' : spot })}`
  const [url, setUrl] = useState(want)
  useEffect(() => { const h = setTimeout(() => setUrl(want), 450); return () => clearTimeout(h) }, [want])
  return url
}

/** Where an overlay sits on a frame, the same spots the video server uses
 *  (edit-filters placeAt: 4% in from the side, 5% from the top or bottom). */
function spotStyle(p: Spot, widthPct: number, opacity = 1): React.CSSProperties {
  const left = p.includes('left'), right = p.includes('right'), mid = p === 'top' || p === 'bottom' || p === 'center'
  const up = p.startsWith('upper') || p === 'top', down = p.startsWith('lower') || p === 'bottom'
  return {
    position: 'absolute', width: `${Math.round(widthPct * 1000) / 10}%`, height: 'auto', opacity,
    ...(left ? { left: '4%' } : right ? { right: '4%' } : { left: '50%' }),
    ...(up ? { top: '5%' } : down ? { bottom: '5%' } : { top: '50%' }),
    transform: `${mid ? 'translateX(-50%)' : ''} ${p === 'center' ? 'translateY(-50%)' : ''}`.trim() || undefined,
  }
}

/** Everything that goes on the video, in its place on a blank frame, at its
 *  real size. Each shows at its own moment on the video; here, all at once. */
function FramePreview({ s, titleUrl, vertical, callout }: { s: EditSettings; titleUrl: string; vertical: boolean; callout?: { url: string; spot: Spot } | null }) {
  const [titleW, setTitleW] = useState<number | null>(null)
  const [calloutW, setCalloutW] = useState<number | null>(null)
  const share = titleW ? Math.min(0.9, Math.max(0.1, titleW / 1920)) : 0.4
  const cShare = calloutW ? Math.min(0.85, Math.max(0.08, calloutW / 1920)) : 0.3
  const logo = !vertical && s.logo?.on ? s.logo : null
  const pics = s.pictures.filter((p) => p.on)
  return (
    <div className="relative overflow-hidden rounded-lg mx-auto" aria-label="How it sits on your video"
      style={{ width: vertical ? 160 : '100%', aspectRatio: vertical ? '9 / 16' : '16 / 9', background: 'radial-gradient(circle at 35% 40%, #cdb8a0, #7d6a5c 55%, #2b2623)' }}>
      {pics.map((p, i) => <img key={i} src={p.url} alt="" style={spotStyle(p.position, PICTURE_WIDTH[p.size][vertical ? 'vertical' : 'wide'], p.opacity)} />)}
      {logo && <img src={logo.url} alt="" style={spotStyle(logo.position, LOGO_WIDTH[logo.size].wide, logo.opacity)} />}
      {s.title.on && <img src={titleUrl} alt="" onLoad={(ev) => setTitleW(ev.currentTarget.naturalWidth)} style={spotStyle(s.title.position, vertical ? Math.min(0.9, share * 1.5) : share)} />}
      {callout && <img src={callout.url} alt="" onLoad={(ev) => setCalloutW(ev.currentTarget.naturalWidth)} style={spotStyle(callout.spot, vertical ? Math.min(0.9, cShare * 1.5) : cShare)} />}
    </div>
  )
}

/** One picture on this video: where, how big, how solid, and when. */
function PictureRow({ p, set, remove }: { p: Picture; set: (p: Picture) => void; remove: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border p-2 text-[12.5px]" style={{ borderColor: 'var(--border-2)' }}>
      <img src={p.url} alt="" className="h-9 w-auto max-w-[4.5rem] rounded" style={checker} />
      <Toggle on={p.on} set={(v) => set({ ...p, on: v })} label="Show" />
      <select aria-label="Where" value={p.position} onChange={(ev) => set({ ...p, position: ev.target.value as Spot })} className="rounded border px-1 py-0.5" style={selectStyle}>
        {SPOTS.map((x) => <option key={x} value={x}>{POSITION_WORDS[x]}</option>)}
      </select>
      <select aria-label="Size" value={p.size} onChange={(ev) => set({ ...p, size: ev.target.value as LogoSize })} className="rounded border px-1 py-0.5" style={selectStyle}>
        {LOGO_SIZES.map((z) => <option key={z} value={z}>{sizeWords(z)}</option>)}
      </select>
      <select aria-label="Look" value={p.opacity} onChange={(ev) => set({ ...p, opacity: Number(ev.target.value) })} className="rounded border px-1 py-0.5" style={selectStyle}>
        {LOGO_OPACITY.map((o) => <option key={o} value={o}>{o === 1 ? 'Solid' : `See-through ${Math.round(o * 100)}%`}</option>)}
      </select>
      <select aria-label="When" value={p.when} onChange={(ev) => set({ ...p, when: ev.target.value as PictureWhen })} className="rounded border px-1 py-0.5" style={selectStyle}>
        {(Object.keys(PICTURE_WHEN_WORDS) as PictureWhen[]).map((w) => <option key={w} value={w}>{PICTURE_WHEN_WORDS[w]}</option>)}
      </select>
      {p.when === 'say' && <input value={p.say} onChange={(ev) => set({ ...p, say: ev.target.value.slice(0, 60) })} placeholder="the words, e.g. link below" className="rounded border px-2 py-0.5 w-40 bg-transparent" style={inputStyle} />}
      {p.when !== 'whole' && (
        <select aria-label="For how long" value={p.seconds} onChange={(ev) => set({ ...p, seconds: Number(ev.target.value) })} className="rounded border px-1 py-0.5" style={selectStyle}>
          {[2, 3, 4, 5, 6, 8, 10, 15].map((n) => <option key={n} value={n}>for {n} seconds</option>)}
        </select>
      )}
      <button type="button" onClick={remove} className="underline ml-auto" style={soft}>Take it off</button>
    </div>
  )
}

/** The logo, title and pictures in a few words each, for the look's summary. */
function lookLines(s: EditSettings): { label: string; value: string; part: LookPart }[] {
  const op = (o: number) => (o === 1 ? 'solid' : `see-through ${Math.round(o * 100)}%`)
  const logo = !s.logo ? 'None added' : !s.logo.on ? 'Off'
    : `${POSITION_WORDS[s.logo.position]}, ${op(s.logo.opacity)}, ${s.logo.when === 'whole' ? 'the whole video' : s.logo.when === 'start' ? `the first ${s.logo.seconds} seconds` : `the last ${s.logo.seconds} seconds`}`
  const t = s.title
  const title = !t.on ? 'Off'
    : `${TITLE_LOOK_WORDS[t.look]}, ${t.color}, ${POSITION_WORDS[t.position].toLowerCase()}, ${t.seconds === 0 ? 'the whole video' : `${t.seconds} seconds`}${t.text ? `: “${t.text}”` : ', written by MVP for each video'}`
  const pics = s.pictures.filter((p) => p.on).length
  // Settings from before the product titles had a look of their own follow the title (lib/review-edit cleanSettings).
  const cl = s.calloutLook ?? cleanSettings(s).calloutLook
  const edit = [s.broll ? 'B-roll on' : 'B-roll off', s.color ? 'colour boost on' : 'colour boost off', s.zooms ? 'slow zooms on' : 'slow zooms off', s.captions ? 'captions on TRYBE ads' : 'no captions'].join(', ')
  return [
    { label: 'Logo', value: logo, part: 'logo' },
    { label: 'Title', value: title, part: 'title' },
    { label: 'Product titles', part: 'callouts', value: `${TITLE_LOOK_WORDS[cl.look]}, ${cl.color}, ${sizeWords(cl.size).toLowerCase()}, ${cl.spot === 'auto' ? 'placed automatically' : POSITION_WORDS[cl.spot].toLowerCase()}, ${cl.seconds} seconds each` },
    { label: 'Pictures', value: pics ? `${pics} on every video` : 'None', part: 'pictures' },
    { label: 'Editing', value: edit.charAt(0).toUpperCase() + edit.slice(1), part: 'editing' },
  ]
}

/** The choices for a video, or for the look every new video starts from
 *  (kind null: both a review and a TRYBE ad). The preview sits beside them.
 *  ONE PART AT A TIME (lib/look-parts; Seb, 2026-12-13: "make it easier to
 *  understand"): the parts as tiles, each saying how it is set now, and only
 *  the one picked below them. */
function Choices({ s, set, onLogo, logoBusy, lib, kind, start }: { s: EditSettings; set: (s: EditSettings) => void; onLogo: (f: File) => void; logoBusy: boolean; lib: Library; kind: VideoKind | null; start?: LookPart }) {
  const ad = kind === 'trybe'
  const parts = lookParts(s, kind)
  const [want, setWant] = useState<LookPart>(start ?? 'editing')
  const part = shownPart(parts, want)
  const titleUrl = useTitleUrl(s.title)
  const [titleBad, setTitleBad] = useState(false)
  useEffect(() => setTitleBad(false), [titleUrl])
  const t = s.title
  const setT = (v: Partial<EditSettings['title']>) => set({ ...s, title: { ...t, ...v } })
  const cl = s.calloutLook ?? cleanSettings(s).calloutLook
  const setC = (v: Partial<CalloutLook>) => set({ ...s, calloutLook: { ...cl, ...v } })
  // Where they land on this kind of video (the look itself is for both kinds: shown as a review).
  const cSpot = calloutSpot({ kind: ad ? 'trybe' : 'review', title: t, calloutLook: cl })
  const calloutUrl = useCalloutUrl(cl, (s.callouts ?? [])[0] || 'Projects on any flat surface', cSpot)
  const [calloutBad, setCalloutBad] = useState(false)
  useEffect(() => setCalloutBad(false), [calloutUrl])
  const pos = (cur: Position, pick: (p: Position) => void) => (
    <div className="flex flex-wrap gap-1.5">{POSITIONS.map((p) => <Chip key={p} on={cur === p} onClick={() => pick(p)}>{POSITION_WORDS[p]}</Chip>)}</div>
  )
  const unused = lib.pictures.filter((u) => !s.pictures.some((p) => p.url === u))
  const full = s.pictures.length >= MAX_PICTURES
  const addPicture = async (f: File) => {
    const url = await lib.add(f)
    if (url && !full) set({ ...s, pictures: [...s.pictures, newPicture(url)] })
  }
  const anything = s.title.on || s.pictures.some((p) => p.on) || (!ad && s.logo?.on)
  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_300px] gap-6 items-start">
      <div>
        <div role="tablist" aria-label="The parts of the look" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 mb-1">
          {parts.map((p) => (
            <button key={p.key} type="button" role="tab" aria-selected={part === p.key} onClick={() => setWant(p.key)}
              className="text-left rounded-xl border px-3 py-2 min-w-0" style={part === p.key ? { borderColor: PURPLE, background: 'rgb(var(--brand-rgb) / 0.07)' } : { borderColor: 'var(--border-2)' }}>
              <span className="block text-[13px] font-bold" style={part === p.key ? { color: PURPLE } : undefined}>{p.name}</span>
              <span className="block text-[11.5px] truncate" style={soft} title={p.state}>{p.state}</span>
            </button>
          ))}
        </div>
        {part === 'editing' && (
        <Group title="Editing" note="How MVP cuts your take and moves the picture. Nothing is drawn on top of the video here.">
          <div className="grid sm:grid-cols-2 gap-2.5">
            <Toggle on={s.broll} set={(v) => set({ ...s, broll: v })} label="B-roll over the talk" hint="Your B-roll shots where you talk about what they show." />
            <Toggle on={s.color} set={(v) => set({ ...s, color: v })} label="Colour boost" hint="A little more colour and contrast." />
            <Toggle on={s.zooms} set={(v) => set({ ...s, zooms: v })} label="Slow zooms" hint="A slow push in on your strongest points." />
            <Toggle on={s.smoothCuts !== false} set={(v) => set({ ...s, smoothCuts: v })} label="Smooth cuts" hint="Each cut inside your take blends over a sixth of a second instead of jumping." />
            {kind !== 'review' && <Toggle on={s.captions} set={(v) => set({ ...s, captions: v })} label={kind === null ? 'Captions on TRYBE ads' : 'Captions'} hint="Word by word, the way ads are watched with the sound off." />}
          </div>
        </Group>
        )}

        {!ad && part === 'logo' && (
          <Group title="Logo" note={kind === null ? 'Your logo in a corner of the video, on reviews. A TRYBE ad never carries it: the brand runs it as its own ad.' : 'Your logo in a corner of the video.'}>
            {s.logo && (
              <div className="flex items-center gap-3">
                <img src={s.logo.url} alt="Your logo" className="h-9 w-auto rounded" style={checker} />
                <Toggle on={s.logo.on} set={(v) => set({ ...s, logo: { ...s.logo!, on: v } })} label="Show my logo" />
              </div>
            )}
            {s.logo?.on && (
              <>
                <Row label="Where">{pos(s.logo.position, (p) => set({ ...s, logo: { ...s.logo!, position: p } }))}</Row>
                <Row label="Look">{LOGO_OPACITY.map((o) => <Chip key={o} on={s.logo!.opacity === o} onClick={() => set({ ...s, logo: { ...s.logo!, opacity: o } })}>{o === 1 ? 'Solid' : `See-through ${Math.round(o * 100)}%`}</Chip>)}</Row>
                <Row label="Size">{LOGO_SIZES.map((z) => <Chip key={z} on={s.logo!.size === z} onClick={() => set({ ...s, logo: { ...s.logo!, size: z } })}>{sizeWords(z)}</Chip>)}</Row>
                <Row label="When">
                  {(Object.keys(LOGO_WHEN_WORDS) as LogoWhen[]).map((w) => <Chip key={w} on={s.logo!.when === w} onClick={() => set({ ...s, logo: { ...s.logo!, when: w } })}>{w === 'whole' ? LOGO_WHEN_WORDS.whole : w === 'start' ? `The first ${s.logo!.seconds} seconds` : `The last ${s.logo!.seconds} seconds`}</Chip>)}
                  {s.logo.when !== 'whole' && (
                    <select aria-label="How many seconds" value={s.logo.seconds} onChange={(ev) => set({ ...s, logo: { ...s.logo!, seconds: Number(ev.target.value) } })} className="rounded border px-1 py-0.5 text-[12.5px]" style={selectStyle}>
                      {[3, 4, 5, 6, 8, 10, 15].map((n) => <option key={n} value={n}>{n} seconds</option>)}
                    </select>
                  )}
                </Row>
                <p className="text-[12px] mt-2" style={soft}>{s.logo.when === 'whole' ? 'It stays in its corner for the whole video.' : s.logo.when === 'start' ? `It shows for the first ${s.logo.seconds} seconds, then goes.` : `It comes in for the last ${s.logo.seconds} seconds.`} Untick Show my logo for none.</p>
              </>
            )}
            <label className="mt-2 inline-flex items-center gap-1.5 text-[12.5px] font-semibold underline cursor-pointer" style={{ color: PURPLE }}>
              {logoBusy ? <Loader2 size={13} className="animate-spin" /> : <ImagePlus size={13} />} {s.logo ? 'Use another logo' : 'Add your logo (a PNG)'}
              <input type="file" accept="image/png,image/webp,image/jpeg" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onLogo(f); e.target.value = '' }} />
            </label>
          </Group>
        )}

        {part === 'title' && (
        <Group title={ad ? 'Hook on screen' : 'Title'} note={ad ? 'Your hook as words on screen in the first seconds.' : 'Words on screen at the start: the product’s name, or a line such as your disclosure.'}>
          <Toggle on={t.on} set={(v) => setT({ on: v })} label={ad ? 'Show the hook as text' : 'Show it'} />
          {t.on && (
            <>
              <input value={t.text} onChange={(e) => setT({ text: e.target.value.slice(0, 80) })} placeholder={ad ? 'Leave empty and MVP writes the hook from what you say' : 'Leave empty and MVP writes one for each video'}
                className={`mt-2 ${inputCls}`} style={inputStyle} />
              <Row label="Style">{TITLE_LOOKS.map((l) => <Chip key={l} on={t.look === l} onClick={() => setT({ look: l })}>{TITLE_LOOK_WORDS[l]}</Chip>)}</Row>
              <Row label="Colour">
                {(Object.keys(TITLE_COLORS) as TitleColor[]).map((c) => (
                  <button key={c} type="button" onClick={() => setT({ color: c })} aria-pressed={t.color === c} aria-label={c} title={c}
                    className="h-6 w-6 rounded-full border" style={{ background: TITLE_COLORS[c], borderColor: 'var(--border-2)', boxShadow: t.color === c ? `0 0 0 2px var(--surface), 0 0 0 4px ${PURPLE}` : undefined }} />
                ))}
              </Row>
              <Row label="Size">{LOGO_SIZES.map((z) => <Chip key={z} on={t.size === z} onClick={() => setT({ size: z })}>{sizeWords(z)}</Chip>)}</Row>
              <Row label="Where">{pos(t.position, (p) => setT({ position: p }))}</Row>
              <Row label="How long">
                <select value={t.seconds} onChange={(e) => setT({ seconds: Number(e.target.value) })} className="rounded border px-1 py-0.5 text-[12.5px]" style={selectStyle}>
                  {TITLE_SECONDS.map((n) => <option key={n} value={n}>{n === 0 ? 'the whole video' : `${n} seconds`}</option>)}
                </select>
              </Row>
            </>
          )}
        </Group>
        )}

        {part === 'callouts' && (
        <Group title="Product titles" note="Short feature names, like “Folds flat”, that you pick for each video from its ASIN or link. Each shows when you talk about that feature, or spread through the video if you never do. Here you set how they look.">
          <Row label="Style">{TITLE_LOOKS.map((l) => <Chip key={l} on={cl.look === l} onClick={() => setC({ look: l })}>{TITLE_LOOK_WORDS[l]}</Chip>)}</Row>
          <Row label="Colour">
            {(Object.keys(TITLE_COLORS) as TitleColor[]).map((c) => (
              <button key={c} type="button" onClick={() => setC({ color: c })} aria-pressed={cl.color === c} aria-label={`Product titles ${c}`} title={c}
                className="h-6 w-6 rounded-full border" style={{ background: TITLE_COLORS[c], borderColor: 'var(--border-2)', boxShadow: cl.color === c ? `0 0 0 2px var(--surface), 0 0 0 4px ${PURPLE}` : undefined }} />
            ))}
          </Row>
          <Row label="Size">{LOGO_SIZES.map((z) => <Chip key={z} on={cl.size === z} onClick={() => setC({ size: z })}>{sizeWords(z)}</Chip>)}</Row>
          <Row label="Where">
            <div className="flex flex-wrap gap-1.5">
              <Chip on={cl.spot === 'auto'} onClick={() => setC({ spot: 'auto' })}>Automatic</Chip>
              {POSITIONS.map((p) => <Chip key={p} on={cl.spot === p} onClick={() => setC({ spot: p })}>{POSITION_WORDS[p]}</Chip>)}
            </div>
          </Row>
          {cl.spot === 'auto' && <p className="text-[12px] mt-1" style={soft}>Automatic: bottom middle on a review, top middle on a TRYBE ad (clear of its captions), and away from a title kept on for the whole video.</p>}
          <Row label="How long">{CALLOUT_SECONDS_CHOICES.map((n) => <Chip key={n} on={cl.seconds === n} onClick={() => setC({ seconds: n })}>{n} seconds</Chip>)}</Row>
        </Group>
        )}

        {part === 'pictures' && (
        <Group title="Pictures on screen" note="Your own PNGs: a badge, an arrow, a second logo. A see-through background sits best. Calls to action are added in Drop, so Amazon gets a clean copy.">
          <div className="flex flex-col gap-1.5">
            {s.pictures.map((p, i) => (
              <PictureRow key={p.url} p={p} set={(v) => set({ ...s, pictures: s.pictures.map((x, j) => (j === i ? v : x)) })} remove={() => set({ ...s, pictures: s.pictures.filter((_, j) => j !== i) })} />
            ))}
          </div>
          {unused.length > 0 && (
            <div className="mt-2">
              <p className="text-[12px]" style={soft}>{full ? `Up to ${MAX_PICTURES} on one video. Take one off to use another.` : 'Your library: tap one to use it.'}</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {unused.map((u) => (
                  <div key={u} className="flex flex-col items-center gap-0.5">
                    <button type="button" disabled={full} onClick={() => set({ ...s, pictures: [...s.pictures, newPicture(u)] })} className="rounded border p-1 disabled:opacity-40" style={{ borderColor: 'var(--border-2)' }}>
                      <img src={u} alt="A picture from your library" className="h-10 w-auto max-w-[5rem] rounded" style={checker} />
                    </button>
                    <button type="button" onClick={() => void lib.forget(u)} className="text-[11px] underline" style={soft}>Delete</button>
                  </div>
                ))}
              </div>
            </div>
          )}
          <label className={`mt-2 inline-flex items-center gap-1.5 text-[12.5px] font-semibold underline ${full ? 'opacity-50' : 'cursor-pointer'}`} style={{ color: PURPLE }}>
            {lib.busy ? <Loader2 size={13} className="animate-spin" /> : <ImagePlus size={13} />} Add a PNG
            <input type="file" accept="image/png,image/webp" className="hidden" disabled={full || lib.busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void addPicture(f); e.target.value = '' }} />
          </label>
        </Group>
        )}
      </div>

      {/* THE PREVIEW, BESIDE THE CHOICES: where everything sits, and the
          title drawn by the same code that puts it on the video. */}
      <div className="lg:sticky lg:top-4 flex flex-col gap-2">
        <p className="text-[12px] font-bold uppercase tracking-wider" style={soft}>Preview</p>
        <FramePreview s={s} titleUrl={titleUrl} vertical={ad} callout={{ url: calloutUrl, spot: cSpot }} />
        <p className="text-[11.5px]" style={soft}>{anything ? 'All at once here. On the video, each shows at its own time.' : 'Nothing on top of the video yet.'}</p>
        {t.on && (
          <div className="mt-1">
            <div className="rounded-lg p-2.5 flex justify-center" style={{ background: '#3a3330' }}>
              {titleBad
                ? <p className="text-[12.5px]" style={{ color: '#FCA5A5' }}>The preview could not be drawn. Try another style, or check your connection.</p>
                : <img src={titleUrl} alt={`The title as it will look: ${t.text || 'Your title here'}`} onError={() => setTitleBad(true)} className="max-w-full h-auto" style={{ maxHeight: 48 }} />}
            </div>
            <p className="text-[11.5px] mt-1" style={soft}>This is the picture MVP puts on the video, drawn the same way.</p>
          </div>
        )}
        <div className="mt-1">
          <p className="text-[11.5px] mb-1" style={soft}>A product title{(s.callouts ?? [])[0] ? '' : ' (an example)'}:</p>
          <div className="rounded-lg p-2.5 flex justify-center" style={{ background: '#3a3330' }}>
            {calloutBad
              ? <p className="text-[12.5px]" style={{ color: '#FCA5A5' }}>The preview could not be drawn. Try another style, or check your connection.</p>
              : <img src={calloutUrl} alt={`A product title as it will look: ${(s.callouts ?? [])[0] || 'Projects on any flat surface'}`} onError={() => setCalloutBad(true)} className="max-w-full h-auto" style={{ maxHeight: 44 }} />}
          </div>
        </div>
      </div>
    </div>
  )
}

/** The day MVP's copy of a finished video is deleted: 30 days after it was
 *  made (lib/burn-retention BURN_KEEP_DAYS), or null when that is not known. */
function keptUntil(madeAt: string | null): string | null {
  const t = madeAt ? Date.parse(madeAt) : NaN
  return Number.isFinite(t) ? new Date(t + BURN_KEEP_DAYS * 86400_000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : null
}

/** editingOff: video editing is switched off for this member (lib/video-editing). The page says why, offers no
 *  new edit and no look to set, and keeps the videos already made to watch, download and send. */
export default function ReviewEditor({ editingOff = false }: { editingOff?: boolean } = {}) {
  const supabase = createBrowserClient()
  const [edits, setEdits] = useState<EditView[] | null>(null)
  const [needsSql, setNeedsSql] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  /** The look every new video starts from. */
  const [settings, setSettings] = useState<EditSettings>(DEFAULT_SETTINGS)
  /** The look as last saved, to put back on Cancel and to tell a change. */
  const [savedLook, setSavedLook] = useState<EditSettings | null>(null)
  const [lookSaved, setLookSaved] = useState(false)
  /** The month's edited videos (100 a month on Pro, 25 in the first week). */
  const [allowance, setAllowance] = useState<{ used: number; limit: number | null; left: number | null; resetLabel: string; introNote: string | null } | null>(null)
  /** TRYBE ads edited, their own allowance (250 a month on Pro, 62 in the first week). */
  const [trybeAllowance, setTrybeAllowance] = useState<{ used: number; limit: number | null; left: number | null; resetLabel: string; introNote: string | null } | null>(null)
  const [lookNeedsSql, setLookNeedsSql] = useState(false)
  const [lookOpen, setLookOpen] = useState(false)
  const [savingLook, setSavingLook] = useState(false)
  const [showTips, setShowTips] = useState(false)
  const [tab, setTab] = useState<'drive' | 'computer' | 'one'>('drive')
  const [kind, setKind] = useState<VideoKind>('review')
  const [review, setReview] = useState<Upl | null>(null)
  // SEVERAL B-ROLL FILES FOR ONE VIDEO (Seb, 2026-11-04: "upload more than one
  // file for b roll.. and let mvp use them all together as it sees fit"):
  // joined in order into one B-roll take, every shot in any of them free to
  // go under the line that talks about it. Each keeps its own key while it
  // uploads.
  const [brolls, setBrollsState] = useState<(Upl & { key: string })[]>([])
  // The list as it is right now, for the steps that run across awaits.
  const brollsNow = useRef<(Upl & { key: string })[]>([])
  const setBrolls = useCallback((next: (Upl & { key: string })[] | ((list: (Upl & { key: string })[]) => (Upl & { key: string })[])) => {
    brollsNow.current = typeof next === 'function' ? next(brollsNow.current) : next
    setBrollsState(brollsNow.current)
  }, [])
  const [product, setProduct] = useState('')
  const [callouts, setCallouts] = useState<string[]>([])
  /** YOUR IDEA FOR THIS VIDEO (lib/video-idea): given to MVP when it reads the takes. */
  const [idea, setIdea] = useState('')
  /** Which take box a file is being dragged over. */
  const [dragOn, setDragOn] = useState<'review' | 'broll' | null>(null)
  /** The part of the look the editor opens on (lib/look-parts). */
  const [lookPart, setLookPart] = useState<LookPart>('editing')
  const [adding, setAdding] = useState(false)
  const [logoBusy, setLogoBusy] = useState(false)
  const [library, setLibrary] = useState<string[]>([])
  const [picBusy, setPicBusy] = useState(false)
  const [drive, setDrive] = useState<DriveState | null>(null)
  const [picking, setPicking] = useState<'review' | 'broll' | null>(null)
  const seeded = useRef(false)
  // The new look (lib/look): the header card, steps and filters below.
  const teal = useLook() === 'teal'
  const section = useSection('Make videos')
  const [show, setShow] = useState<'all' | 'ready' | 'moving' | 'stopped'>('all')
  const addRef = useRef<HTMLElement>(null)

  // GOOGLE DRIVE (Seb, 2026-10-30): the takes stay in the creator's Drive.
  const loadDrive = useCallback(async (): Promise<DriveState | null> => {
    try {
      const r = await fetch('/api/review-edit/drive', { cache: 'no-store' })
      const d = await r.json().catch(() => ({}))
      const st: DriveState = r.ok ? d : { connected: false, appId: null, key: null, error: d.error || 'Google Drive could not be checked.' }
      setDrive(st)
      return st
    } catch { setDrive({ connected: false, appId: null, key: null, error: 'Google Drive could not be checked. Check your connection.' }); return null }
  }, [])
  useEffect(() => {
    void loadDrive()
    // Back from Google: say how the connect went, then tidy the address.
    const q = new URLSearchParams(window.location.search)
    if (q.get('drive') === 'connected') toast.success('Google Drive is connected. Choose your A-roll and B-roll folders.')
    const bad = q.get('drive_error') || (q.get('youtube_error') ? `Google did not connect Drive (${q.get('youtube_error')}). Press Connect Google Drive again.` : null)
    if (bad) toast.error(bad, { duration: 15000 })
    if (q.has('drive') || q.has('drive_error') || q.has('youtube_error')) window.history.replaceState(null, '', window.location.pathname)
  }, [loadDrive])

  const fromDrive = async (which: 'review' | 'broll') => {
    setPicking(which)
    try {
      // A fresh token each time: the last one may be over an hour old.
      const st = await loadDrive()
      if (!st?.connected || !st.token) { toast.error(st?.error || 'Connect Google Drive first.'); return }
      if (!st.appId) { toast.error('MVP’s Google project number is missing, so the picker cannot open.'); return }
      if (which === 'broll') {
        const picked = await pickVideosFromDrive({ token: st.token, appId: st.appId, key: st.key, title: `Choose your B-roll (up to ${MAX_FILES} files: Shift or Ctrl to pick several)` })
        const videos = picked.filter((f) => f.mimeType.startsWith('video/'))
        if (videos.length < picked.length) toast.error(`${picked.length - videos.length === 1 ? 'One file is' : `${picked.length - videos.length} files are`} not a video and ${picked.length - videos.length === 1 ? 'was' : 'were'} left out.`)
        addBrolls(videos.map((f) => ({ key: `d:${f.id}`, name: f.name, bytes: f.bytes ?? 0, sent: f.bytes ?? 0, url: null, driveId: f.id, error: null })))
        return
      }
      const f = await pickFromDrive({ token: st.token, appId: st.appId, key: st.key, title: which === 'review' ? 'Choose your talking take' : 'Choose your B-roll take' })
      if (!f) return
      if (!f.mimeType.startsWith('video/')) { toast.error(`${f.name} is not a video.`); return }
      setReview({ name: f.name, bytes: f.bytes ?? 0, sent: f.bytes ?? 0, url: null, driveId: f.id, error: null })
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Google’s picker did not open.') } finally { setPicking(null) }
  }
  const disconnectDrive = async () => {
    if (!confirm('Disconnect Google Drive? Videos already in the queue from Drive will stop until you connect it again.')) return
    await fetch('/api/review-edit/drive', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'disconnect' }) })
    await loadDrive()
  }

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/review-edit', { cache: 'no-store' })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) { setNeedsSql(!!d.needsSql); setLoadError(d.error || 'Your videos could not be read.'); return }
      setLoadError(null); setNeedsSql(false)
      setEdits(d.edits || [])
      if (d.allowance) setAllowance(d.allowance)
      if (d.trybeAllowance) setTrybeAllowance(d.trybeAllowance)
      if (Array.isArray(d.pictures)) setLibrary(d.pictures)
      setLookNeedsSql(!!d.lookNeedsSql)
      if (!seeded.current && d.defaults) { setSettings(d.defaults); setSavedLook(d.defaults); setLookSaved(!!d.lookSaved); seeded.current = true }
    } catch { setLoadError('Your videos could not be read. Check your connection.') }
  }, [])
  useEffect(() => { void load() }, [load])
  // While anything is moving, look again every ten seconds.
  const busy = (edits || []).some((e) => STATUS[e.status]?.busy)
  useEffect(() => { if (!busy) return; const t = setInterval(() => void load(), 10_000); return () => clearInterval(t) }, [busy, load])

  // YOUR LOOK, SAVED (migration 462): what every new video starts from.
  const lookChanged = !!savedLook && JSON.stringify(cleanSettings(settings)) !== JSON.stringify(cleanSettings(savedLook))
  const saveLook = async () => {
    setSavingLook(true)
    try {
      const d = await api({ action: 'save_look', settings })
      const next = cleanSettings(d.settings ?? settings)
      setSettings(next); setSavedLook(next); setLookSaved(true); setLookOpen(false)
      toast.success('Your look is saved. Every new video starts with it.')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Your look was not saved.') } finally { setSavingLook(false) }
  }
  const cancelLook = () => { if (savedLook) setSettings(savedLook); setLookOpen(false) }

  /** B-roll files added to the list: each once, up to MAX_FILES, the rest said. */
  const addBrolls = (items: (Upl & { key: string })[]): (Upl & { key: string })[] => {
    const list = brollsNow.current
    const fresh = items.filter((x) => !list.some((y) => y.key === x.key))
    const added = fresh.slice(0, Math.max(0, MAX_FILES - list.length))
    setBrolls([...list, ...added])
    const over = fresh.length - added.length
    if (over > 0) toast.error(`One video takes up to ${MAX_FILES} B-roll files, so ${over === 1 ? 'one was' : `${over} were`} left out.`)
    return added
  }
  const setBrollItem = (key: string, f: (u: Upl & { key: string }) => Upl & { key: string }) => setBrolls((list) => list.map((u) => (u.key === key ? f(u) : u)))
  /** B-roll files from the computer: each checked, then uploaded one after the other. */
  const uploadBrolls = async (files: File[]) => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { toast.error('Sign in again, then add the B-roll.'); return }
    const items = files.map((file) => ({
      key: `u:${file.name}:${file.size}:${file.lastModified}`, name: file.name, bytes: file.size, sent: 0, url: null as string | null,
      error: !file.type.startsWith('video/') ? 'That is not a video file.' : file.size > BULK_VIDEO_MAX_BYTES ? tooBigWords(file.size) : null,
      // Its first frame on the list, so each shot is known by sight.
      preview: file.type.startsWith('video/') ? URL.createObjectURL(file) : undefined,
      file,
    }))
    const added = addBrolls(items.map(({ file: _f, ...u }) => u))
    for (const it of items) if (it.preview && !added.some((a) => a.key === it.key)) URL.revokeObjectURL(it.preview)
    for (const it of items) {
      // Taken out while the ones before it went up: not uploaded.
      if (it.error || !added.some((a) => a.key === it.key) || !brollsNow.current.some((b) => b.key === it.key)) continue
      try {
        const { url } = await uploadTake(supabase, user.id, it.file, (sent) => setBrollItem(it.key, (u) => ({ ...u, sent })))
        setBrollItem(it.key, (u) => ({ ...u, sent: it.bytes, url }))
      } catch (e) {
        setBrollItem(it.key, (u) => ({ ...u, error: e instanceof Error ? e.message : 'The upload failed.' }))
      }
    }
  }

  const upload = async (file: File, which: 'review') => {
    const setU = setReview
    if (!file.type.startsWith('video/')) { toast.error('That is not a video file.'); return }
    if (file.size > BULK_VIDEO_MAX_BYTES) { setU({ name: file.name, bytes: file.size, sent: 0, url: null, error: `${tooBigWords(file.size)} Split it into two files and add them as a batch: MVP joins them into one video.` }); return }
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { toast.error('Sign in again, then add the take.'); return }
    setU({ name: file.name, bytes: file.size, sent: 0, url: null, error: null })
    try {
      const { url } = await uploadTake(supabase, user.id, file, (sent) => setU((u) => (u ? { ...u, sent } : u)))
      setU((u) => (u ? { ...u, sent: file.size, url } : u))
    } catch (e) {
      setU((u) => (u ? { ...u, error: e instanceof Error ? e.message : 'The upload failed.' } : u))
    }
  }

  const uploadLogo = async (file: File, then: (url: string) => void) => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { toast.error('Sign in again, then add the logo.'); return }
    if (file.size > 5 * 1048576) { toast.error('That logo is over 5 MB.'); return }
    setLogoBusy(true)
    try {
      const path = `${user.id}/logo-${crypto.randomUUID()}.${file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'}`
      const { error } = await supabase.storage.from('instagram-videos').upload(path, file, { contentType: file.type, upsert: false })
      if (error) throw new Error(error.message)
      then(supabase.storage.from('instagram-videos').getPublicUrl(path).data.publicUrl)
    } catch (e) { toast.error(`The logo was not saved: ${e instanceof Error ? e.message : 'upload failed'}`) } finally { setLogoBusy(false) }
  }
  const withLogo = (x: EditSettings, url: string): EditSettings => ({ ...x, logo: { url, position: x.logo?.position ?? 'upper-left', on: true, opacity: x.logo?.opacity ?? 1, size: x.logo?.size ?? 'medium', when: x.logo?.when ?? 'whole', seconds: x.logo?.seconds ?? SHOW_SECONDS } })

  // THE PICTURE LIBRARY (Seb, 2026-10-30: "add things to the screen by
  // uploads, like PNGs"): each PNG is kept in the creator's folder as pic-*,
  // for every video after.
  const addPicture = async (file: File): Promise<string | null> => {
    if (!/^image\/(png|webp)$/.test(file.type)) { toast.error('Use a PNG (or WebP), so the see-through parts stay see-through.'); return null }
    if (file.size > 5 * 1048576) { toast.error('That picture is over 5 MB.'); return null }
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { toast.error('Sign in again, then add the picture.'); return null }
    setPicBusy(true)
    try {
      const path = `${user.id}/pic-${crypto.randomUUID()}.${file.type === 'image/png' ? 'png' : 'webp'}`
      const { error } = await supabase.storage.from('instagram-videos').upload(path, file, { contentType: file.type, upsert: false })
      if (error) throw new Error(error.message)
      const url = supabase.storage.from('instagram-videos').getPublicUrl(path).data.publicUrl
      setLibrary((l) => [url, ...l])
      return url
    } catch (e) { toast.error(`The picture was not saved: ${e instanceof Error ? e.message : 'upload failed'}`); return null } finally { setPicBusy(false) }
  }
  const forgetPicture = async (url: string) => {
    if (!confirm('Delete this picture from your library? Videos already made keep it.')) return
    try { const d = await api({ action: 'forget_picture', url }); if (Array.isArray(d.pictures)) setLibrary(d.pictures) } catch (e) { toast.error(e instanceof Error ? e.message : 'Not deleted.') }
  }
  const lib: Library = { pictures: library, busy: picBusy, add: addPicture, forget: forgetPicture }

  const ready = (u: Upl | null) => !!u && !u.error && (!!u.url || !!u.driveId)
  const asTake = (u: Upl) => (u.driveId ? { driveId: u.driveId, name: u.name, bytes: u.bytes } : { url: u.url, name: u.name, bytes: u.bytes })
  const add = async () => {
    if (!review || !ready(review)) return
    setAdding(true)
    try {
      const look = cleanSettings({ ...settings, kind, callouts }, settings)
      // Every B-roll file, joined in the order shown: the first, then `more`.
      const rolls = brolls.filter(ready)
      const brollTake = rolls.length ? { ...asTake(rolls[0]), ...(rolls.length > 1 ? { more: rolls.slice(1).map(asTake) } : {}) } : undefined
      await api({ action: 'add', name: review.name.replace(/\.[^.]+$/, ''), review: asTake(review), broll: brollTake, product, settings: look, ...(idea.trim() ? { idea } : {}) })
      toast.success('Added. MVP works on it in the background; you can add the next one now.')
      dropPreviews(brolls)
      setReview(null); setBrolls([]); setProduct(''); setCallouts([]); setIdea('')
      await load()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Not added.') } finally { setAdding(false) }
  }

  /** The links to computer files' first frames, let go once the files leave the list. */
  const dropPreviews = (list: Upl[]) => { for (const u of list) if (u.preview) URL.revokeObjectURL(u.preview) }
  /** Files dragged onto a take box: only videos, and what was not one is said. */
  const dropped = (ev: React.DragEvent, which: 'review' | 'broll') => {
    ev.preventDefault(); setDragOn(null)
    const all = Array.from(ev.dataTransfer.files ?? [])
    const videos = all.filter((f) => f.type.startsWith('video/'))
    if (videos.length < all.length) toast.error(`${all.length - videos.length === 1 ? 'One file is' : `${all.length - videos.length} files are`} not a video and ${all.length - videos.length === 1 ? 'was' : 'were'} left out.`)
    if (!videos.length) return
    if (which === 'review') {
      if (videos.length > 1) toast.error('One talking take here. For a take in several files, use A batch from this computer.')
      void upload(videos[0], 'review')
    } else void uploadBrolls(videos)
  }
  /** What a take box does while a file is dragged over it. */
  const dropZone = (which: 'review' | 'broll') => ({
    onDragOver: (ev: React.DragEvent) => { ev.preventDefault(); if (dragOn !== which) setDragOn(which) },
    onDragLeave: (ev: React.DragEvent) => { if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) setDragOn(null) },
    onDrop: (ev: React.DragEvent) => dropped(ev, which),
  })
  const zoneStyle = (which: 'review' | 'broll') => (dragOn === which ? { borderColor: PURPLE, background: 'rgb(var(--brand-rgb) / 0.06)' } : { borderColor: 'var(--border-2)' })
  const uploading = (review && !ready(review) && !review.error) || brolls.some((b) => !ready(b) && !b.error)
  // A B-roll file that did not come is never quietly left out of the video.
  const brollBad = brolls.some((b) => !!b.error)
  /** One take's box: what is in it, or the buttons to fill it. */
  const takeBox = (which: 'review', label: string, hint: string) => {
    const u = review
    const clear = () => setReview(null)
    return (
      <div className="rounded-xl border border-dashed p-3 flex flex-col gap-2" {...dropZone(which)} style={zoneStyle(which)}>
        <p className="text-[13px] font-semibold">{label} <span className="font-normal" style={soft}>{hint}</span></p>
        {!u && <p className="text-[12px]" style={soft}>Drop the video here, or pick it below.</p>}
        {u ? (
          u.error ? <p className="text-[12.5px]" style={{ color: RED }}>{u.name}: {u.error}</p>
          : u.driveId ? <p className="text-[12.5px] inline-flex items-center gap-1" style={{ color: GREEN }}><Check size={13} /> {u.name}, from Google Drive{u.bytes ? ` (${mb(u.bytes)})` : ''}. It stays in your Drive.</p>
          : u.url ? <p className="text-[12.5px] inline-flex items-center gap-1" style={{ color: GREEN }}><Check size={13} /> {u.name} is up ({mb(u.bytes)})</p>
          : <p className="text-[12.5px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={12} className="animate-spin" /> Uploading {u.name}: {Math.round((u.sent / Math.max(1, u.bytes)) * 100)}%</p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {drive?.connected && (
            <button type="button" onClick={() => void fromDrive(which)} disabled={!!picking}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold text-white disabled:opacity-50" style={{ background: BLUE }}>
              {picking === which ? <Loader2 size={13} className="animate-spin" /> : <HardDrive size={13} />} {u ? 'Another from Drive' : 'From Google Drive'}
            </button>
          )}
          <label className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold cursor-pointer" style={{ borderColor: 'var(--border-2)' }}>
            <UploadCloud size={13} /> {u ? 'Upload another' : 'Upload from this computer'}
            <input type="file" accept="video/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f, which); e.target.value = '' }} />
          </label>
          {u && <button type="button" onClick={clear} className="text-[12px] underline" style={soft}>Clear</button>}
        </div>
      </div>
    )
  }
  /** The B-roll box: every file in it, each with how it is going, and the
   *  buttons to add more (several at once from either place). */
  const brollBox = () => {
    const full = brolls.length >= MAX_FILES
    return (
      <div className="rounded-xl border border-dashed p-3 flex flex-col gap-2" {...dropZone('broll')} style={zoneStyle('broll')}>
        <p className="text-[13px] font-semibold">Your B-roll shots <span className="font-normal" style={soft}>(optional: the product on its own, up to {MAX_FILES} files, {kind === 'trybe' ? 'filmed upright' : 'filmed sideways'})</span></p>
        {!brolls.length && <p className="text-[12px]" style={soft}>Drop your shot files here, several at once, or pick them below. Hold each shot 3 to 5 seconds: the front, the details, it in use.</p>}
        {brolls.length > 0 && (
          <ul className="flex flex-col gap-1">
            {brolls.map((u) => (
              <li key={u.key} className="flex items-center gap-2 text-[12.5px]">
                {u.preview ? <video src={`${u.preview}#t=0.5`} muted playsInline preload="metadata" aria-hidden className="h-9 w-14 rounded object-cover bg-black shrink-0" />
                  : <span className="h-9 w-14 rounded shrink-0 flex items-center justify-center" style={{ background: 'var(--surface-2)' }}><HardDrive size={14} style={soft} /></span>}
                <span className="flex-1 min-w-0">
                  {u.error ? <span style={{ color: RED }}>{u.name}: {u.error}</span>
                    : u.driveId ? <span className="inline-flex items-center gap-1" style={{ color: GREEN }}><Check size={13} /> {u.name}, from Google Drive{u.bytes ? ` (${mb(u.bytes)})` : ''}</span>
                    : u.url ? <span className="inline-flex items-center gap-1" style={{ color: GREEN }}><Check size={13} /> {u.name} is up ({mb(u.bytes)})</span>
                    : <span className="inline-flex items-center gap-1.5" style={soft}><Loader2 size={12} className="animate-spin" /> {u.sent > 0 ? `Uploading ${u.name}: ${Math.round((u.sent / Math.max(1, u.bytes)) * 100)}%` : `${u.name}: waiting its turn to upload`}</span>}
                </span>
                <button type="button" onClick={() => { dropPreviews([u]); setBrolls((list) => list.filter((x) => x.key !== u.key)) }} className="text-[12px] underline shrink-0" style={soft} aria-label={`Take ${u.name} out`}>Take out</button>
              </li>
            ))}
          </ul>
        )}
        {brolls.filter((b) => !b.error).length > 1 && <p className="text-[12px]" style={soft}>MVP looks through all {brolls.filter((b) => !b.error).length} and puts each shot where you talk about what it shows.</p>}
        <div className="flex flex-wrap gap-2">
          {drive?.connected && (
            <button type="button" onClick={() => void fromDrive('broll')} disabled={!!picking || full}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold text-white disabled:opacity-50" style={{ background: BLUE }}>
              {picking === 'broll' ? <Loader2 size={13} className="animate-spin" /> : <HardDrive size={13} />} {brolls.length ? 'More from Drive' : 'From Google Drive'}
            </button>
          )}
          <label className={cn('inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold', full ? 'opacity-50 pointer-events-none' : 'cursor-pointer')} style={{ borderColor: 'var(--border-2)' }}>
            <Film size={13} /> {brolls.length ? 'Upload more' : 'Upload from this computer'}
            <input type="file" accept="video/*" multiple className="hidden" disabled={full} onChange={(e) => { const fs = Array.from(e.target.files ?? []); if (fs.length) void uploadBrolls(fs); e.target.value = '' }} />
          </label>
          {brolls.length > 0 && <button type="button" onClick={() => { dropPreviews(brolls); setBrolls([]) }} className="text-[12px] underline" style={soft}>Clear all</button>}
        </div>
      </div>
    )
  }

  const list = edits || []
  const counts = {
    ready: list.filter((e) => e.status === 'done').length,
    moving: list.filter((e) => STATUS[e.status]?.busy).length,
    stopped: list.filter((e) => e.status === 'failed').length,
  }
  // The filter in force: back to All once nothing is left in the one picked.
  const showing = show !== 'all' && counts[show] === 0 ? 'all' : show
  const shown = showing === 'all' ? list
    : list.filter((e) => (showing === 'ready' ? e.status === 'done' : showing === 'stopped' ? e.status === 'failed' : !!STATUS[e.status]?.busy))
  const h2 = teal ? 'text-[20px] font-extrabold' : 'text-[16px] font-bold'
  const tips = showTips && (
    <ul className="text-[13px] flex flex-col gap-1.5 list-disc rounded-xl border p-3 pl-8" style={{ color: 'var(--text-2)', borderColor: 'var(--border-2)', background: 'var(--surface)' }}>
      <li><b>Talk it through in one go.</b> Prop up your phone or camera. Made a mistake? Pause, and say the sentence again. MVP keeps the last good try.</li>
      <li><b>The B-roll:</b> a second take of just the product, without stopping. Hold each shot three to five seconds: the front, the details, it in use.</li>
      <li><b>An Amazon and YouTube review</b> is filmed sideways (landscape). Its Shorts, TikTok and Reels come from the finished review later, through Drop.</li>
      <li><b>A TRYBE ad</b> is filmed upright (portrait). It is an ad the brand runs, not a review: open on the hook, keep it tight, and film the B-roll upright too.</li>
      <li>1080p is plenty. Each file can be up to {mb(BULK_VIDEO_MAX_BYTES)}.</li>
    </ul>
  )
  const goAdd = () => { addRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }

  return (
    <div className="max-w-5xl mx-auto px-1 sm:px-4 py-4 flex flex-col gap-5">
      {editingOff && <VideoEditingOff feature="The Review Editor" kept />}
      {teal ? (
        <>
          {/* THE HEADER CARD: what it does, and the two ways in, as buttons. */}
          <header className="rounded-[22px] border p-6 sm:p-8 flex flex-wrap items-center gap-6" style={{ background: 'var(--surface)', borderColor: 'var(--border-2)' }}>
            <div className="flex-[1_1_380px] min-w-0 flex flex-col gap-3">
              <p className="text-[12.5px] font-bold uppercase tracking-[0.08em]" style={{ color: section?.color ?? 'var(--text-3)' }}>Make videos</p>
              <h1 className="text-[32px] sm:text-[42px] font-extrabold leading-[1.05]">Review Editor</h1>
              <p className="text-[16px] leading-relaxed max-w-[560px]" style={{ color: 'var(--text-2)' }}>
                Your talking take and your B-roll in, an edited review out. MVP cuts the mistakes and dead air, puts your B-roll where you talk about it, and adds your look. Add a batch tonight; it is ready in the morning.
              </p>
              <div className="mt-1 flex flex-wrap gap-2.5">
                {!editingOff && (
                <button type="button" onClick={goAdd} className="inline-flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-extrabold text-white transition-colors bg-[color:var(--accent)] hover:bg-[rgb(var(--brand-strong-rgb))]">
                  <Plus size={16} strokeWidth={2.6} /> Add videos
                </button>
                )}
                <button type="button" onClick={() => setShowTips((v) => !v)} aria-expanded={showTips} className="inline-flex items-center rounded-full border-[1.5px] px-5 py-3 text-[15px] font-bold transition-colors hover:border-[color:var(--accent)]" style={{ borderColor: 'var(--border-2)', color: 'var(--text)' }}>
                  How to shoot it
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {/* What is true now: the month's count as read, Drive only once connected. */}
                {allowance && (
                  <span className="rounded-full px-3 py-1 text-[12.5px] font-bold" style={allowance.left === 0 ? { background: 'var(--fix-bg)', color: 'var(--fix)' } : { background: 'rgb(var(--brand-rgb) / 0.12)', color: 'var(--accent-text)' }}>
                    {allowance.limit === null ? `${allowance.used} edited this month` : allowance.left === 0 ? `All ${allowance.limit} edits used this month` : `${allowance.used} of ${allowance.limit} edited this month`}
                  </span>
                )}
                {/* TRYBE ads count on their own (Seb, 2026-11-16: 200 a month). */}
                {trybeAllowance && (
                  <span className="rounded-full px-3 py-1 text-[12.5px] font-bold" style={trybeAllowance.left === 0 ? { background: 'var(--fix-bg)', color: 'var(--fix)' } : { background: 'rgb(var(--brand-rgb) / 0.12)', color: 'var(--accent-text)' }}>
                    {trybeAllowance.limit === null ? `${trybeAllowance.used} TRYBE ads this month` : trybeAllowance.left === 0 ? `All ${trybeAllowance.limit} TRYBE ad edits used` : `${trybeAllowance.used} of ${trybeAllowance.limit} TRYBE ads this month`}
                  </span>
                )}
                {drive?.connected && <span className="rounded-full px-3 py-1 text-[12.5px] font-bold" style={{ background: 'var(--surface-2)', color: 'var(--text-2)' }}>Takes stay in your Google Drive</span>}
              </div>
            </div>
            <TealArt tint={section?.tint} color={section?.color} banner={bannerFor('Review Editor')} />
          </header>
          {tips}
          {/* THE THREE STEPS, in the order they happen. */}
          {!editingOff && (
          <section data-tour="re-steps" aria-label="How it works" className="grid sm:grid-cols-3 gap-3">
            {[
              ['Film two takes', 'You talking about the product, then the product on its own.'],
              ['Add them', 'A batch from Google Drive, or one video. MVP pairs each talk with its B-roll.'],
              ['Get your edit', 'Watch it, change anything, then send it to Drop or download it.'],
            ].map(([t, d], i) => (
              <div key={t} className="flex items-start gap-3 rounded-2xl border p-4" style={{ background: 'var(--surface)', borderColor: 'var(--border-2)' }}>
                <span className="flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-white font-extrabold" style={{ background: 'var(--accent)', fontFamily: 'var(--font-sora), sans-serif' }}>{i + 1}</span>
                <span><span className="block font-extrabold">{t}</span><span className="block text-[13.5px]" style={{ color: 'var(--text-3)' }}>{d}</span></span>
              </div>
            ))}
          </section>
          )}
        </>
      ) : (
      <header>
        <h1 className="text-[22px] font-bold flex items-center gap-2"><Clapperboard size={20} /> Review editor
          <span className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded" style={{ background: 'var(--surface-2)', color: 'var(--text-3)' }}>Labs</span></h1>
        <p className="text-[13.5px] mt-1 max-w-2xl" style={{ color: 'var(--text-2)' }}>
          Your talking take and your B-roll in, a finished review out. MVP cuts the mistakes and dead air, puts your B-roll where you talk about it, and adds your look. Add a batch tonight; it is ready in the morning.{' '}
          <button type="button" onClick={() => setShowTips((v) => !v)} className="underline font-semibold" style={{ color: PURPLE }} aria-expanded={showTips}>How to shoot it</button>
        </p>
        {tips && <div className="mt-3">{tips}</div>}
      </header>
      )}

      {needsSql && <p className="text-[13px] rounded-xl border p-3" style={{ borderColor: AMBER, color: AMBER }}>{loadError}</p>}

      {/* VIDEO EDITING SWITCHED OFF (lib/video-editing): no look to set and nothing to add; the videos already made stay below. */}
      {!editingOff && (<>
      {/* 1. YOUR LOOK: set once, saved, shown as a summary until edited. */}
      <section data-tour="re-look" className={card} style={cardStyle} aria-label="Your look">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className={h2}>Your look</h2>
            <p className="text-[12.5px] mt-0.5" style={soft}>Every new video starts with this. You can still change any one video after it is made.</p>
          </div>
          {!lookOpen && (
            <button type="button" onClick={() => { setLookPart('editing'); setLookOpen(true) }} className={cn('inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-semibold', teal && PILL_LINE)} style={{ borderColor: 'var(--border-2)' }}>
              <Pencil size={13} /> Edit your look
            </button>
          )}
        </div>
        {!lookOpen ? (
          <div className="mt-4 grid sm:grid-cols-[220px_minmax(0,1fr)] gap-4 items-start">
            <LookThumb s={settings} />
            <dl className="grid grid-cols-[96px_minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 text-[13px]">
              {lookLines(settings).map((l) => (
                <div key={l.label} className="contents">
                  <dt className="font-semibold" style={soft}>{l.label}</dt>
                  <dd style={{ color: 'var(--text-2)' }}>{l.value}</dd>
                  <dd><button type="button" onClick={() => { setLookPart(l.part); setLookOpen(true) }} aria-label={`Change the ${l.label.toLowerCase()}`} className="text-[12px] font-semibold underline" style={{ color: PURPLE }}>Change</button></dd>
                </div>
              ))}
            </dl>
            {(!lookSaved || lookNeedsSql) && (
              <p className="sm:col-span-2 text-[12px]" style={{ color: lookNeedsSql ? AMBER : 'var(--text-3)' }}>
                {lookNeedsSql ? 'Saving your look needs migration 462 in Supabase. Until then, new videos start from the last video you added.' : 'Not saved yet: this is the look of the last video you added. Press Edit your look, then Save, to keep it.'}
              </p>
            )}
          </div>
        ) : (
          <div className="mt-4">
            <Choices s={settings} set={setSettings} lib={lib} kind={null} start={lookPart} logoBusy={logoBusy} onLogo={(f) => void uploadLogo(f, (url) => setSettings((s) => withLogo(s, url)))} />
            <div className="mt-4 pt-4 border-t flex flex-wrap items-center gap-2" style={{ borderColor: 'var(--border-2)' }}>
              <button type="button" onClick={() => void saveLook()} disabled={savingLook}
                className={cn('inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[13.5px] font-semibold text-white disabled:opacity-50', teal && PILL)} style={{ background: PURPLE }}>
                {savingLook ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save my look
              </button>
              <button type="button" onClick={cancelLook} className="rounded-lg border px-3 py-2 text-[13px] font-semibold" style={{ borderColor: 'var(--border-2)' }}>Cancel</button>
              <span className="text-[12px]" style={{ color: lookChanged ? AMBER : 'var(--text-3)' }}>{lookChanged ? 'Not saved yet.' : lookSaved ? 'Saved.' : 'Not saved yet.'}</span>
            </div>
          </div>
        )}
      </section>

      {/* 2. ADD VIDEOS: a batch from Google Drive or from this computer, or one video. */}
      <section data-tour="re-add" ref={addRef} id="add-videos" className={cn(card, 'scroll-mt-20')} style={cardStyle} aria-label="Add videos">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className={h2}>Add videos</h2>
            {/* THE MONTH'S EDITED VIDEOS: what is used, and when more come. */}
            {allowance && allowance.limit !== null && (
              <p className="text-[12px] mt-0.5" style={{ color: allowance.left === 0 ? AMBER : 'var(--text-3)' }}>
                {allowance.left === 0
                  ? `All ${allowance.limit} edited reviews used this month${allowance.resetLabel ? `. More on ${allowance.resetLabel}` : ''}.`
                  : `${allowance.used} of ${allowance.limit} edited reviews used this month${allowance.resetLabel ? `, resets ${allowance.resetLabel}` : ''}.`}
                {trybeAllowance && trybeAllowance.limit !== null ? ` TRYBE ads count on their own: ${trybeAllowance.used} of ${trybeAllowance.limit}.` : ''}
                {allowance.introNote ? ` ${allowance.introNote}` : ''}
              </p>
            )}
          </div>
          <div className="inline-flex flex-wrap rounded-lg border p-0.5" role="tablist" style={{ borderColor: 'var(--border-2)', background: 'var(--surface-2)' }}>
            {([['drive', 'A batch from Google Drive'], ['computer', 'A batch from this computer'], ['one', 'One video']] as const).map(([k, w]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                className="rounded-md px-3 py-1.5 text-[12.5px] font-semibold"
                style={tab === k ? { background: 'var(--surface)', color: 'var(--text)', boxShadow: '0 1px 2px rgba(0,0,0,0.08)' } : { color: 'var(--text-3)' }}>{w}</button>
            ))}
          </div>
        </div>

        {tab === 'drive' && (
          <div className="mt-4">
            {drive === null ? <p className="text-[13px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={12} className="animate-spin" /> Checking Google Drive</p>
              : !drive.connected ? (
                <div className="rounded-xl border p-4 flex flex-wrap items-center gap-3" style={{ borderColor: `${BLUE}40`, background: `${BLUE}08` }}>
                  <HardDrive size={20} style={{ color: BLUE }} />
                  <div className="flex-1 min-w-[14rem]">
                    <p className="text-[13.5px] font-semibold">{drive.needsSql ? 'Google Drive is not set up yet' : 'Connect your Google Drive'}</p>
                    <p className="text-[12.5px] mt-0.5" style={{ color: 'var(--text-2)' }}>{drive.needsSql ? drive.error : 'Keep your takes in Drive and add a whole batch at once. MVP opens only the files you choose, nothing else in your Drive.'}</p>
                    {drive.error && !drive.needsSql && <p className="text-[12px] mt-1" style={{ color: AMBER }}>{drive.error}</p>}
                  </div>
                  {!drive.needsSql && <a href="/api/auth/google-drive" className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[13px] font-semibold text-white" style={{ background: BLUE }}>Connect Google Drive</a>}
                </div>
              ) : null}
            {drive?.connected && <DriveBatch drive={drive} loadDrive={loadDrive} settings={settings} onAdded={load} left={allowance?.left ?? null} trybeLeft={trybeAllowance?.left ?? null} />}
            {drive?.connected && (
              <p className="text-[12px] mt-3" style={soft}>
                Google Drive is connected{drive.email ? ` as ${drive.email}` : ''}. Your takes stay in your Drive.{' '}
                <button type="button" onClick={() => void disconnectDrive()} className="underline">Disconnect</button>
              </p>
            )}
          </div>
        )}

        {tab === 'computer' && (
          <div className="mt-4">
            <ComputerBatch settings={settings} onAdded={load} left={allowance?.left ?? null} trybeLeft={trybeAllowance?.left ?? null} />
          </div>
        )}

        {tab === 'one' && (
          <div className="mt-4 flex flex-col gap-3">
            <div>
              <p className="text-[13px] font-semibold">What is this video for?</p>
              <div className="grid sm:grid-cols-2 gap-2 mt-1.5" role="group" aria-label="What this video is for">
                {(['review', 'trybe'] as VideoKind[]).map((k) => (
                  <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k}
                    className="text-left rounded-xl border p-3" style={kind === k ? { borderColor: PURPLE, background: 'rgb(var(--brand-rgb) / 0.07)' } : { borderColor: 'var(--border-2)' }}>
                    <p className="text-[13.5px] font-bold" style={kind === k ? { color: PURPLE } : undefined}>{KIND_WORDS[k].name}</p>
                    <p className="text-[12px] mt-0.5" style={soft}>{kindLine(k, settings.captions)}</p>
                  </button>
                ))}
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              {takeBox('review', 'Your talking take', kind === 'trybe' ? '(filmed upright)' : '(filmed sideways)')}
              {brollBox()}
            </div>
            <label className="text-[13px] font-semibold">Your idea for this video <span className="font-normal" style={soft}>(optional: what you want it to be, in your own words)</span>
              <textarea value={idea} onChange={(ev) => setIdea(ev.target.value.slice(0, IDEA_MAX))} rows={3} placeholder={IDEA_EXAMPLE} aria-describedby="idea-help"
                className={`mt-1 font-normal resize-y ${inputCls}`} style={inputStyle} />
            </label>
            <p id="idea-help" className="text-[12px] -mt-2" style={soft}>MVP follows it when it picks what to keep, where each B-roll shot goes, the zooms and the title. It works with what you filmed: it cannot add footage, music or a voiceover. The card says what it did with your idea.{idea.length > IDEA_MAX - 100 ? ` ${IDEA_MAX - idea.length} characters left.` : ''}</p>
            <p className="text-[12px] -mt-1" style={soft}>Your talking take is in two or more files? Use <button type="button" onClick={() => setTab('computer')} className="underline font-semibold" style={{ color: PURPLE }}>A batch from this computer</button> or one from Google Drive: you say which video each file is for, and MVP joins them.</p>
            <label className="text-[13px] font-semibold">The product <span className="font-normal" style={soft}>(optional: its Amazon ASIN, a link to it, or {kind === 'trybe' ? 'the brand and product' : 'its name'})</span>
              <input value={product} onChange={(e) => setProduct(e.target.value)} placeholder="B0FR4RHHXF" className={`mt-1 max-w-md font-normal ${inputCls}`} style={inputStyle} />
            </label>
            <CalloutPicker product={product} value={callouts} onChange={setCallouts} disabled={adding} />
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => void add()} disabled={!ready(review) || !!uploading || brollBad || adding}
                className={cn('inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[13.5px] font-semibold text-white disabled:opacity-50', teal && PILL)} style={{ background: PURPLE }}>
                {adding ? <Loader2 size={14} className="animate-spin" /> : <Scissors size={14} />} Add to the queue
              </button>
              <span className="text-[12.5px]" style={review && !uploading && brollBad ? { color: RED } : soft}>{!review ? 'Add your talking take first.' : uploading ? 'Waiting for the uploads to finish.' : brollBad ? 'A B-roll file did not come in. Take it out, or add it again.' : idea.trim() ? 'It uses your look above and your idea.' : 'It uses your look above.'}</span>
            </div>
          </div>
        )}
      </section>
      </>)}

      {/* 3. YOUR VIDEOS */}
      <section data-tour="re-videos" aria-label="Your videos" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={h2}>Your videos</h2>
          {list.length > 0 && (teal ? (
            // FILTERS, each with its count; a stage with nothing in it is not offered.
            <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
              {([['all', 'All', list.length], ['ready', 'Ready', counts.ready], ['moving', 'In progress', counts.moving], ['stopped', 'Stopped', counts.stopped]] as const)
                .filter(([k, , n]) => k === 'all' || n > 0)
                .map(([k, w, n]) => (
                  <button key={k} type="button" onClick={() => setShow(k)} aria-pressed={showing === k}
                    className="rounded-full border-[1.5px] px-3.5 py-1.5 text-[13.5px] font-bold transition-colors hover:border-[color:var(--accent)]"
                    style={showing === k ? { background: 'var(--accent)', borderColor: 'var(--accent)', color: '#fff' } : { borderColor: 'var(--border-2)', background: 'var(--surface)', color: 'var(--text)' }}>
                    {w} {n}
                  </button>
                ))}
            </div>
          ) : (
            <p className="text-[12.5px]" style={soft}>
              {[counts.ready && `${counts.ready} ready`, counts.moving && `${counts.moving} in progress`, counts.stopped && `${counts.stopped} stopped`].filter(Boolean).join(', ')}
            </p>
          ))}
        </div>
        {loadError && !needsSql && <p className="text-[13px]" style={{ color: RED }}>{loadError}</p>}
        {edits === null && !loadError && <p className="text-[13px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={13} className="animate-spin" /> Reading your videos</p>}
        {edits?.length === 0 && <p className="text-[13px] rounded-2xl border border-dashed p-6 text-center" style={{ ...soft, borderColor: 'var(--border-2)' }}>None yet. Add your first one above.</p>}
        {(teal ? shown : list).map((e) => <EditCard key={e.id} e={e} reload={load} uploadLogo={uploadLogo} withLogo={withLogo} logoBusy={logoBusy} lib={lib} teal={teal} drive={drive} loadDrive={loadDrive} />)}
      </section>
    </div>
  )
}

/** The look's small preview: logo, title and pictures on a blank frame. */
function LookThumb({ s }: { s: EditSettings }) {
  const titleUrl = useTitleUrl(s.title)
  return <FramePreview s={s} titleUrl={titleUrl} vertical={false} />
}

function EditCard({ e, reload, uploadLogo, withLogo, logoBusy, lib, teal = false, drive, loadDrive }: {
  e: EditView; reload: () => Promise<void>; uploadLogo: (f: File, then: (url: string) => void) => Promise<void>
  withLogo: (x: EditSettings, url: string) => EditSettings; logoBusy: boolean; lib: Library; teal?: boolean
  drive: DriveState | null; loadDrive: () => Promise<DriveState | null>
}) {
  const st = STATUS[e.status] || { words: e.status, color: 'var(--text-3)' }
  const [s, setS] = useState<EditSettings>(e.settings)
  const [changed, setChanged] = useState(false)
  const [prompt, setPrompt] = useState('')
  const [work, setWork] = useState<string | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  /** Adding more B-roll to it (MoreBroll). */
  const [moreBroll, setMoreBroll] = useState(false)
  /** Its idea as being changed under Edit this video (lib/video-idea). */
  const [ideaIn, setIdeaIn] = useState(e.idea ?? '')
  useEffect(() => { setIdeaIn(e.idea ?? '') }, [e.idea])
  const ideaChanged = ideaIn.trim() !== (e.idea ?? '').trim()
  // WHAT MVP DID WITH THE IDEA, in its own words; still to be read, or not said, is said as that.
  const iw = ideaWords({ idea: e.idea ?? null, followed: e.followed, read: !!e.planned, reading: e.status === 'queued' || e.status === 'reading' })
  const [asinIn, setAsinIn] = useState('')
  useEffect(() => { if (!changed) setS(e.settings) }, [e.settings, changed])
  /** The ASIN, typed or pasted as an Amazon link, kept with the product: the
   *  downloaded file is then named with it. */
  const addAsin = async () => {
    const asin = normalizeAsinInput(asinIn)
    if (!asin) { toast.error('That is not an ASIN or an Amazon product link.'); return }
    const d = await act('asin', { action: 'product', id: e.id, product: [e.keep?.product ?? '', asin].filter(Boolean).join(' ') }, `Added: ${asin}.`)
    if (d) setAsinIn('')
  }

  const act = async (what: string, body: Record<string, unknown>, ok?: string) => {
    setWork(what)
    try {
      const d = await api(body)
      if (d.said) setSaid(d.said)
      if (ok) toast.success(ok)
      await reload()
      return d
    } catch (err) { toast.error(err instanceof Error ? err.message : 'That did not work.'); return null } finally { setWork(null) }
  }
  const save = async () => { const d = await act('save', { action: 'change', id: e.id, settings: s }); if (d) setChanged(false); return !!d }
  const makeAgain = async () => { if (changed && !(await save())) return; await act('make', { action: 'make', id: e.id }, 'In line to be made again.'); setOpen(false) }
  const sendToDrop = async () => {
    if (!e.outputs) return
    setWork('drop')
    try {
      const r = await fetch('/api/drop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'draft_start', name: 'Drop' }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok || !d.id) throw new Error(d.error || 'Drop did not open.')
      for (const f of Object.keys(e.outputs) as Format[]) {
        const o = e.outputs[f]!
        const ar = await fetch('/api/drop', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'draft_add', dropId: d.id, item: { fileName: `${e.name || 'Review'} (${f}).mp4`, sourceUrl: o.url, mimeType: 'video/mp4', durationSeconds: o.seconds, width: f === 'wide' ? 1920 : 1080, height: f === 'wide' ? 1080 : 1920, kind: f === 'wide' ? 'long' : 'vertical', asin: e.keep?.asin || e.product || undefined, title: e.keep?.product || e.name || undefined } }),
        })
        const ad = await ar.json().catch(() => ({}))
        if (!ar.ok) throw new Error(ad.error || 'Drop did not take it.')
      }
      toast.success(e.settings.kind === 'trybe'
        ? <span>In your Drop. <a href="/drop" className="underline font-semibold">Open Drop</a> and pick the TRYBE brand it is for.</span>
        : <span>In your Drop. <a href="/drop" className="underline font-semibold">Open Drop</a> to send it to Amazon and YouTube, and to make its Shorts, TikTok and Reels.</span>, { duration: 12000 })
    } catch (err) { toast.error(`Not sent to Drop: ${err instanceof Error ? err.message : 'unknown'}`) } finally { setWork(null) }
  }
  const outs = (Object.entries(e.outputs || {}) as [Format, { url: string; seconds: number }][])
  const editable = ['done', 'failed', 'ready_to_make'].includes(e.status) && !e.rawDeleted
  const mins = Math.max(0, Math.floor((Date.now() - Date.parse(e.since)) / 60_000))
  const missing = e.status === 'making' && e.onServer && 'missing' in e.onServer
  // A video the video server still has (in its line, or being made) is never
  // offered to be started again: that made it twice and replaced the first.
  const onServerNow = e.status === 'making' && !!e.onServer && !('missing' in e.onServer)
  const stuck = (e.status === 'reading' || e.status === 'making') && mins >= 20 && !onServerNow
  // ONE LINE FOR WHERE IT IS: the video server's own words while it is being
  // made, the step's note otherwise.
  const line = e.status === 'making' && e.onServer && !('missing' in e.onServer) ? serverWords(e.onServer) : e.note
  // WHERE IT STANDS IN LINE: MVP takes turns between members, one at a time.
  const waitWords = typeof e.turn === 'number'
    ? e.turn === 0 ? 'It is next.' : `${e.turn} ${e.turn === 1 ? 'video goes' : 'videos go'} before it. MVP takes turns between members, one video at a time.`
    : 'It starts when the videos before it are done.'
  const normal = e.status === 'reading' ? 'Reading takes 1 to 3 minutes.' : e.status === 'making' ? 'Making takes 2 to 10 minutes, longer for a long or 4K take.' : waitWords
  const footer = editable || e.status === 'failed'
  const remove = (
    <button type="button" onClick={() => { if (confirm('Remove this video, its takes and its finished files?')) void act('remove', { action: 'remove', id: e.id }, 'Removed.') }} disabled={!!work || e.status === 'making'} className="inline-flex items-center gap-1 text-[12px] underline disabled:opacity-40" style={soft}><Trash2 size={12} /> Remove</button>
  )
  const facts = [
    outs[0] ? `${clock(outs[0][1].seconds)} long` : null,
    e.cuts.length ? `${e.cuts.filter((c) => !c.restored).length} cuts` : null,
    e.hasBroll ? `${e.broll.filter((b) => !b.off).length} B-roll moments` : null,
    e.settings.zooms && e.zooms ? `${e.zooms} zooms` : null,
  ].filter(Boolean).join(', ')

  return (
    <article className={cn(card, teal && 'rounded-[18px] transition-shadow hover:shadow-[0_8px_22px_rgba(15,30,31,0.08)]')} style={cardStyle}>
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[15px] font-bold mr-1">{e.name || 'Review'}</p>
        <span className={cn('text-[11.5px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1', teal && 'text-[12px] font-extrabold px-2.5')} style={teal && TAG[e.status] ? { color: TAG[e.status].ink, background: TAG[e.status].bg } : { color: st.color, background: 'var(--surface-2)' }}>
          {st.busy && <Loader2 size={11} className="animate-spin" />}{e.status === 'done' && <Check size={11} />}{e.status === 'failed' && <AlertTriangle size={11} />} {st.words}
        </span>
        <span className="text-[11.5px] px-2 py-0.5 rounded-full" style={{ background: 'var(--surface-2)', color: 'var(--text-3)' }}>{KIND_WORDS[e.settings.kind].name}</span>
        <span className="text-[11.5px] ml-auto" style={soft}>added {new Date(e.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
        {/* No other buttons yet: Remove sits up here, and not at all while it is being made. */}
        {!footer && e.status !== 'making' && remove}
      </div>
      {/* Several files joined into one video: which, in the order they play. */}
      {e.files && (e.files.talk.length > 1 || e.files.broll.length > 1) && (
        <p className="text-[12px] mt-1" style={soft}>
          {e.files.talk.length > 1 ? `Talking: ${e.files.talk.join(' + ')}, joined into one.` : ''}
          {e.files.talk.length > 1 && e.files.broll.length > 1 ? ' ' : ''}
          {e.files.broll.length > 1 ? `B-roll: ${e.files.broll.join(' + ')}, joined into one.` : ''}
        </p>
      )}

      {/* WHERE IT IS, IN ONE LINE (Seb, 2026-10-30: "I don't know if it's stuck
          somewhere"), how long the step has run against what is normal, and
          a way to start it again once it is far too long. */}
      {e.status !== 'done' && line && <p className="text-[13px] mt-1.5" style={{ color: e.status === 'failed' ? RED : e.status === 'making' && !missing ? PURPLE : 'var(--text-2)' }}>{line}</p>}
      {e.status === 'done' && e.outputsRemovedAt && <p className="text-[13px] mt-1.5" style={{ color: AMBER }}>MVP removed its copy of this video on {new Date(e.outputsRemovedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, 30 days after it was made, to save space. {e.rawDeleted ? 'Its takes are deleted too, so add them again to make it again.' : 'Press Make it again to get a new copy.'}</p>}
      {e.status === 'done' && e.note && !outs.length && !e.outputsRemovedAt && <p className="text-[13px] mt-1.5" style={{ color: 'var(--text-2)' }}>{e.note}</p>}
      {/* How far along, when the video server says (new look). */}
      {teal && e.status === 'making' && e.onServer && !('missing' in e.onServer) && e.onServer.pct != null && (
        <div className="mt-2 h-2 max-w-md rounded-full overflow-hidden" style={{ background: 'var(--surface-2)' }} role="progressbar" aria-valuenow={e.onServer.pct} aria-valuemin={0} aria-valuemax={100} aria-label="How far along">
          <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.min(100, Math.max(2, e.onServer.pct))}%`, background: '#14B8A6' }} />
        </div>
      )}
      {missing && <p className="mt-1 text-[12.5px] font-semibold" style={{ color: AMBER }}>The video server does not have this one right now. MVP sends it again within a few minutes.</p>}
      {st.busy && (
        <p className="mt-0.5 text-[12px]" style={{ color: stuck ? AMBER : 'var(--text-3)' }}>
          {mins < 1 ? 'This step just started.' : `This step started ${mins} ${mins === 1 ? 'minute' : 'minutes'} ago.`} {normal}
          {onServerNow && mins >= 20 && <>{' '}MVP&rsquo;s video server still has it in its line, so it finishes by itself.</>}
          {stuck && (
            <>
              {' '}That is far longer than it should take.{' '}
              <button type="button" onClick={() => void act('retry', { action: 'retry', id: e.id }, 'Started again.')} disabled={!!work} className="underline font-semibold" style={{ color: PURPLE }}>Start it again</button>
            </>
          )}
        </p>
      )}

      {/* YOUR IDEA, AND WHAT MVP DID WITH IT (lib/video-idea): an idea it could not follow never looks like one it did. */}
      {iw && (
        <div className="mt-2 rounded-lg p-2.5 text-[12.5px]" style={{ background: 'var(--surface-2)' }}>
          <p className="whitespace-pre-line"><span className="font-semibold">Your idea:</span> <span style={{ color: 'var(--text-2)' }}>{iw.idea}</span></p>
          <p className="mt-1" style={{ color: iw.said ? 'var(--text-2)' : 'var(--text-3)' }}>{iw.said ? <><span className="font-semibold" style={{ color: 'var(--text)' }}>What MVP did with it:</span> {iw.result}</> : iw.result}</p>
        </div>
      )}

      {/* A B-ROLL OF ANOTHER PRODUCT (a batch paired wrong) is said, and left out until the creator says it is right. */}
      {e.brollCheck && !e.brollCheck.fits && (
        <p className="mt-2 text-[12.5px] flex items-start gap-1.5 rounded-lg p-2.5" style={{ color: AMBER, background: 'rgba(180,83,9,0.07)' }}>
          <AlertTriangle size={13} className="mt-0.5 shrink-0" />
          <span>The B-roll looks like a different product{e.brollCheck.shows ? <>: it shows {e.brollCheck.shows}</> : null}{e.brollCheck.talk ? <>, and you talk about {e.brollCheck.talk}</> : null}. MVP left it out of this video. If it is the right B-roll after all, press Use it on its moments under Edit this video, and Make it again.</span>
        </p>
      )}

      {e.status === 'done' && outs.length > 0 && (
        <div className="mt-3 grid md:grid-cols-[minmax(0,440px)_minmax(0,1fr)] gap-4 items-start">
          <div className="flex flex-col gap-2">
            {outs.map(([f, o]) => <video key={f} src={o.url} controls preload="metadata" className="w-full rounded-lg bg-black" style={{ maxHeight: 380 }} aria-label={FORMAT_WORDS[f]} />)}
          </div>
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => void sendToDrop()} disabled={!!work} className={cn('inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[13.5px] font-semibold text-white disabled:opacity-50', teal && PILL)} style={{ background: PURPLE }}>
                {work === 'drop' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Send to Drop
              </button>
              {/* A real download: saved as a file under the video's name, not played in a new tab. */}
              {outs.map(([f, o]) => {
                const d = downloadLink(o.url, e.keep?.base ?? e.name, f, outs.length > 1)
                return (
                  <a key={f} href={d.href} download={d.file} className={cn('inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 text-[13.5px] font-semibold', teal && PILL_LINE)}
                    style={teal ? { borderColor: 'var(--border-2)', color: 'var(--text)' } : { borderColor: PURPLE, color: PURPLE }}><Download size={14} /> Download{outs.length > 1 ? ` ${f === 'wide' ? 'wide' : 'vertical'}` : ''}</a>
                )
              })}
            </div>
            {/* The file's name as it will be saved: an Amazon review with no ASIN known says so, and takes one. */}
            <p className="text-[12px] -mt-1" style={{ color: 'var(--text-2)' }}>Saves as <b className="font-semibold">{outs.map(([f]) => downloadLink('', e.keep?.base ?? e.name, f, outs.length > 1).file).join(' and ')}</b></p>
            {e.settings.kind === 'review' && !e.keep?.asin && (
              <div className="flex flex-wrap items-center gap-1.5 -mt-1">
                <span className="text-[12px]" style={soft}>No ASIN yet, so it is not in the name.</span>
                <input value={asinIn} onChange={(ev) => setAsinIn(ev.target.value)} onKeyDown={(ev) => { if (ev.key === 'Enter') void addAsin() }} placeholder="ASIN or Amazon link"
                  aria-label="The product's ASIN or Amazon link" className="rounded-lg border px-2 py-1 text-[12px] bg-transparent w-44" style={{ borderColor: 'var(--border-2)', color: 'var(--text)' }} />
                <button type="button" onClick={() => void addAsin()} disabled={!asinIn.trim() || !!work} className="rounded-lg border px-2.5 py-1 text-[12px] font-semibold disabled:opacity-50" style={{ borderColor: PURPLE, color: PURPLE }}>
                  {work === 'asin' ? <Loader2 size={12} className="animate-spin inline" /> : null} Add
                </button>
              </div>
            )}
            {/* MVP's copy goes 30 days after it is made (lib/burn-retention), so the date is said. */}
            <p className="text-[12px] -mt-1" style={soft}>{keptUntil(e.madeAt)
              ? `MVP keeps its copy until ${keptUntil(e.madeAt)}, 30 days after it was made. Download it to keep it for good.`
              : 'MVP keeps its copy for 30 days after it was made. Download it to keep it for good.'}</p>
            {facts && <p className="text-[12.5px]" style={{ color: 'var(--text-2)' }}>{facts}</p>}
            {/* WHAT IS ON THE VIDEO, AS MADE: a title that could not be drawn or a
                picture waiting for words never said shows as missing, not as done. */}
            {e.placed && (e.placed.title || e.placed.pictures.length > 0 || (e.placed.callouts?.length ?? 0) > 0) && (
              <ul className="flex flex-col gap-1 text-[12px]" style={{ color: 'var(--text-2)' }}>
                {e.placed.title && ('missed' in e.placed.title
                  ? <li className="inline-flex items-center gap-1.5" style={{ color: AMBER }}><AlertTriangle size={12} /> {e.placed.title.missed}</li>
                  : <li>{e.settings.kind === 'trybe' ? 'Hook' : 'Title'} on screen {clock(e.placed.title.from)} to {clock(e.placed.title.to)}</li>)}
                {e.placed.pictures.map((p) => (
                  <li key={p.k} className="inline-flex items-center gap-1.5">
                    <img src={p.url} alt="" className="h-5 w-auto rounded" style={checker} />
                    {'missed' in p ? <span style={{ color: AMBER }}>{p.missed}</span> : <span>On screen {clock(p.from)} to {clock(p.to)}</span>}
                  </li>
                ))}
                {(e.placed.callouts ?? []).map((c) => ('missed' in c
                  ? <li key={`c${c.k}`} className="inline-flex items-start gap-1.5" style={{ color: AMBER }}><AlertTriangle size={12} className="mt-0.5 shrink-0" /> “{c.text}”: {c.missed}</li>
                  : <li key={`c${c.k}`}>“{c.text}” on screen {clock(c.from)} to {clock(c.to)}{c.heard ? `, when you said “${c.heard}”` : ', spread through the video (you did not mention it)'}</li>))}
              </ul>
            )}
            {e.fromDrive && !e.rawInMvp && <p className="text-[12px]" style={soft}>Your takes stay in your Google Drive; MVP kept no copy.</p>}
            {e.rawInMvp && <button type="button" onClick={() => void act('finish', { action: 'finish', id: e.id }, 'Your uploaded takes are deleted. The finished video stays.')} disabled={!!work} className="self-start text-[12px] underline" style={soft}>I am happy with it: delete the uploaded takes</button>}
            {e.rawDeleted && <p className="text-[12px]" style={soft}>The raw takes are deleted, so this one cannot be changed now. The finished video stays for 30 days.</p>}
          </div>
        </div>
      )}
      {e.status === 'making' && e.placed && (e.placed.pictures.some((p) => 'missed' in p) || (e.placed.callouts ?? []).some((c) => 'missed' in c)) && (
        <ul className="mt-2 text-[12px]">
          {e.placed.pictures.map((p) => ('missed' in p ? <li key={p.k} style={{ color: AMBER }}>{p.missed}</li> : null))}
          {(e.placed.callouts ?? []).map((c) => ('missed' in c ? <li key={`c${c.k}`} style={{ color: AMBER }}>“{c.text}”: {c.missed}</li> : null))}
        </ul>
      )}

      {footer && <div className="mt-3 pt-3 border-t flex flex-wrap items-center gap-2" style={{ borderColor: 'var(--border-2)' }}>
        {e.status === 'failed' && (
          <button type="button" onClick={() => void act('retry', { action: 'retry', id: e.id }, 'Trying again.')} disabled={!!work || e.rawDeleted} className={cn('inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold', teal && 'rounded-full px-4 border-0 font-extrabold text-white')} style={teal ? { background: 'var(--accent)' } : { borderColor: 'var(--border-2)' }}><RotateCcw size={13} /> Try again</button>
        )}
        {editable && (
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={cn('inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold', teal && PILL_LINE)} style={{ borderColor: 'var(--border-2)' }}>
            <Pencil size={13} /> Edit this video <ChevronDown size={13} style={{ transform: open ? 'rotate(180deg)' : undefined }} />
          </button>
        )}
        {/* MORE SHOTS (Seb, 2026-12-13: "easier to add shots"): new B-roll on a video already made. */}
        {editable && !moreBroll && (
          <button type="button" onClick={() => setMoreBroll(true)} className={cn('inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold', teal && PILL_LINE)} style={{ borderColor: 'var(--border-2)' }}>
            <Film size={13} /> {e.hasBroll ? 'Add more B-roll' : 'Add B-roll'}
          </button>
        )}
        <span className="ml-auto">{remove}</span>
      </div>}
      {moreBroll && editable && (
        <MoreBroll id={e.id} has={e.files?.broll.length ?? (e.hasBroll ? 1 : 0)} upright={e.settings.kind === 'trybe'} drive={drive} loadDrive={loadDrive} onDone={reload} onClose={() => setMoreBroll(false)} />
      )}

      {/* EVERYTHING TO CHANGE, FOLDED AWAY until asked for. */}
      {open && editable && (
        <div className="mt-3 flex flex-col gap-4">
          {(e.cuts.length > 0 || e.broll.length > 0) && (
            <div>
              <p className="text-[13.5px] font-bold">What MVP cut ({e.cuts.filter((c) => !c.restored).length}){e.hasBroll ? ` and where the B-roll went (${e.broll.filter((b) => !b.off).length})` : ''}</p>
              {e.brollFiles && <p className="text-[12.5px] mt-0.5" style={soft}>{e.brollFiles}</p>}
              <ul className="mt-2 flex flex-col gap-1.5 max-h-80 overflow-y-auto pr-1">
                {e.cuts.map((c) => (
                  <li key={`c${c.k}`} className="rounded-lg border p-2 text-[12.5px]" style={{ borderColor: 'var(--border-2)' }}>
                    <span className="font-semibold">{c.at}</span> <span style={{ textDecoration: c.restored ? 'none' : 'line-through', color: 'var(--text-2)' }}>&ldquo;{c.text}&rdquo;</span>
                    <span className="block" style={soft}>{c.restored ? 'You put this back.' : c.why}</span>
                    <button type="button" disabled={!!work} onClick={() => void act('cut', { action: 'change', id: e.id, ...(c.restored ? { cut: [c.k] } : { restore: [c.k] }) })} className="mt-0.5 underline font-semibold" style={{ color: PURPLE }}>{c.restored ? 'Cut it again' : 'Put it back'}</button>
                  </li>
                ))}
                {e.broll.map((b) => (
                  <li key={`b${b.k}`} className="rounded-lg border p-2 text-[12.5px]" style={{ borderColor: 'var(--border-2)' }}>
                    <span className="font-semibold">{b.at}</span> B-roll: <b>{b.shot}</b>{b.file && <span style={soft}>, from {b.file}</span>}{b.line && <span style={soft}> over &ldquo;{b.line}&rdquo;</span>}
                    <button type="button" disabled={!!work} onClick={() => void act('broll', { action: 'change', id: e.id, ...(b.off ? { placementOn: [b.k] } : { placementOff: [b.k] }) })} className="ml-2 underline font-semibold" style={{ color: PURPLE }}>{b.off ? 'Use it' : 'Take it out'}</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <p className="text-[13.5px] font-bold mb-2">The look of this video</p>
            <Choices s={s} set={(v) => { setS(v); setChanged(true) }} lib={lib} kind={e.settings.kind} logoBusy={logoBusy} onLogo={(f) => void uploadLogo(f, (url) => { setS((x) => withLogo(x, url)); setChanged(true) })} />
          </div>
          <div>
            <CalloutPicker product={e.product || e.keep?.asin || ''} value={s.callouts ?? []} onChange={(callouts) => { setS((x) => ({ ...x, callouts })); setChanged(true) }} />
          </div>
          <div>
            <p className="text-[13.5px] font-bold">Or tell MVP</p>
            <div className="flex flex-wrap gap-2 mt-1.5">
              <input value={prompt} onChange={(ev) => setPrompt(ev.target.value)} placeholder={'"logo top left", "keep the part about the price"'}
                className="flex-1 min-w-[14rem] rounded-lg border px-3 py-1.5 text-[13px] bg-transparent" style={inputStyle} />
              <button type="button" disabled={!prompt.trim() || !!work} onClick={() => void act('prompt', { action: 'change', id: e.id, prompt }).then((d) => { if (d) { setPrompt(''); setChanged(false) } })}
                className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold disabled:opacity-50" style={{ borderColor: 'var(--border-2)' }}>
                {work === 'prompt' ? <Loader2 size={13} className="animate-spin" /> : <Wand2 size={13} />} Change it
              </button>
            </div>
            {said && <p className="text-[12.5px] mt-1" style={{ color: 'var(--text-2)' }}>MVP: {said}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void makeAgain()} disabled={!!work} className={cn('inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[13px] font-semibold text-white disabled:opacity-50', teal && PILL)} style={{ background: PURPLE }}>
              {work === 'make' || work === 'save' ? <Loader2 size={13} className="animate-spin" /> : <Layers size={13} />} Make it again{changed ? ' with your changes' : ''}
            </button>
            <span className="text-[12px]" style={soft}>Changes here show once you press Make it again.</span>
          </div>
          {!e.rawDeleted && (
            <div className="flex flex-col gap-2">
              <label className="text-[13.5px] font-bold">Your idea for this video <span className="font-normal text-[12px]" style={soft}>(optional: MVP follows it when it cuts the video again)</span>
                <textarea value={ideaIn} onChange={(ev) => setIdeaIn(ev.target.value.slice(0, IDEA_MAX))} rows={2} placeholder={IDEA_EXAMPLE}
                  className={`mt-1 font-normal text-[13px] resize-y ${inputCls}`} style={inputStyle} />
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" disabled={!!work} onClick={() => void act('reread', { action: 'reread', id: e.id, idea: ideaIn }, ideaChanged ? 'In line to be read and cut again with your idea.' : 'In line to be read and cut again.').then((d) => { if (d) setOpen(false) })}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold disabled:opacity-50" style={ideaChanged ? { borderColor: PURPLE, color: PURPLE } : { borderColor: 'var(--border-2)' }}>
                  {work === 'reread' ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />} {ideaChanged ? (ideaIn.trim() ? 'Cut it again with your idea' : 'Cut it again without an idea') : 'Cut it again from the start'}
                </button>
                <span className="text-[12px]" style={soft}>MVP listens to and watches your takes again and decides every cut afresh. Your look stays. Cuts you put back are decided again too.</span>
              </div>
            </div>
          )}
        </div>
      )}
    </article>
  )
}
