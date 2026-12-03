// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TELEPROMPTER (Seb, 2026-12-02: "if they use a script and are recording
// their whole scripted voice over.. can we also add the teleprompter scrolling
// so they can read, do voice and record"; then: "they can record their vocals
// one by one or in one go ... or they could also have the talking head with
// the teleprompter as well ... make it like a full production, high valued
// production setup").
//
// The set's scripts as cards to read: every hook, body and CTA, in order.
// One by one, each card is its own take (kept as that part, nothing to cut);
// in one go, every card in one take, which MVP splits by what was said. A set
// with no scripts gets cue cards (what each part is for), read in your words.
// The text scrolls at the speed a person speaks, set in words per minute.
//
// Pure, so it is tested (scripts/test-teleprompter.ts).

import type { ModularScripts } from '@/lib/studio-scripts'

export type PromptKind = 'hook' | 'body' | 'cta'
export interface PromptPart {
  /** The part's name in the set (H1, B2, C1): what the computer's columns call it. */
  label: string
  kind: PromptKind
  /** "Hook 1". */
  title: string
  /** What to read; a body's lines one per line. */
  text: string
  words: number
  /** A cue card (no script): what the part is for, said in your own words. */
  cue: boolean
}

export const KIND_WORDS: Record<PromptKind, string> = { hook: 'Hook', body: 'Body', cta: 'CTA' }
const LETTER: Record<PromptKind, string> = { hook: 'H', body: 'B', cta: 'C' }

export function wordCount(text: string): number {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length
}

const part = (label: string, kind: PromptKind, n: number, text: string, cue = false): PromptPart =>
  ({ label, kind, title: `${KIND_WORDS[kind]} ${n}`, text: String(text || '').trim(), words: cue ? CUE_WORDS[kind] : wordCount(text), cue })

/** Every hook, body and CTA of the set's scripts, in order, each its own card. Pure. */
export function promptParts(s: ModularScripts | null | undefined): PromptPart[] {
  if (!s) return []
  return [
    ...s.hooks.map((h, i) => part(h.id || `H${i + 1}`, 'hook', i + 1, h.say)),
    ...s.bodies.map((b, i) => part(b.id || `B${i + 1}`, 'body', i + 1, b.lines.map((l) => l.say).filter(Boolean).join('\n'))),
    ...s.ctas.map((c, i) => part(c.id || `C${i + 1}`, 'cta', i + 1, c.say)),
  ].filter((p) => p.words > 0)
}

/** What a part is for, when there is no script: said in your own words. */
export const CUE_TEXT: Record<PromptKind, string> = {
  hook: 'Your opening line. Stop the scroll: a question, a bold claim, or the problem it fixes.',
  body: 'What it is, what it does for you, and why it is worth it. Talk about it like you would to a friend.',
  cta: 'Tell them where to get it, in your own words.',
}
/** About how long each part runs when said in your own words, in words (for the pace only). */
const CUE_WORDS: Record<PromptKind, number> = { hook: 12, body: 70, cta: 12 }

/** A Script writer video (its lines, the hook first and the close last) as
 *  the teleprompter's parts: the hook, the middle as one body, the close. Pure. */
export function lineParts(say: string[]): PromptPart[] {
  const lines = say.map((x) => String(x || '').trim()).filter(Boolean)
  if (!lines.length) return []
  if (lines.length === 1) return [part('B1', 'body', 1, lines[0])]
  const hook = part('H1', 'hook', 1, lines[0])
  if (lines.length === 2) return [hook, part('B1', 'body', 1, lines[1])]
  return [hook, part('B1', 'body', 1, lines.slice(1, -1).join('\n')), part('C1', 'cta', 1, lines[lines.length - 1])]
}

/** Cue cards for a set with no scripts: one of each by default, more when asked. Pure. */
export function cueParts(counts: { hooks?: number; bodies?: number; ctas?: number } = {}): PromptPart[] {
  const n = (v: number | undefined) => Math.max(0, Math.min(10, Math.round(v ?? 1)))
  const make = (kind: PromptKind, k: number) => Array.from({ length: k }, (_, i) => part(`${LETTER[kind]}${i + 1}`, kind, i + 1, CUE_TEXT[kind], true))
  return [...make('hook', n(counts.hooks)), ...make('body', n(counts.bodies)), ...make('cta', n(counts.ctas))]
}

/** One more cue card of a kind, after the last of that kind (one by one, with no script). Pure. */
export function addCue(parts: PromptPart[], kind: PromptKind): PromptPart[] {
  const mine = parts.filter((p) => p.kind === kind)
  const next = part(`${LETTER[kind]}${mine.length + 1}`, kind, mine.length + 1, CUE_TEXT[kind], true)
  const at = parts.reduce((last, p, i) => (p.kind === kind ? i : last), -1)
  const order: PromptKind[] = ['hook', 'body', 'cta']
  const before = at >= 0 ? at + 1 : parts.findIndex((p) => order.indexOf(p.kind) > order.indexOf(kind))
  const i = before < 0 ? parts.length : before
  return [...parts.slice(0, i), next, ...parts.slice(i)]
}

/** "3 hooks, 1 body, 3 CTAs". Pure. */
export function partsSummary(parts: PromptPart[]): string {
  const many: Record<PromptKind, [string, string]> = { hook: ['hook', 'hooks'], body: ['body', 'bodies'], cta: ['CTA', 'CTAs'] }
  return (['hook', 'body', 'cta'] as const).map((k) => { const n = parts.filter((p) => p.kind === k).length; return n ? `${n} ${many[k][n === 1 ? 0 : 1]}` : null }).filter(Boolean).join(', ')
}

// ── THE PACE ──
export const WPM_MIN = 90
export const WPM_MAX = 220
export const WPM_DEFAULT = 140
export const WPM_STEP = 10
export const clampWpm = (n: number) => Math.max(WPM_MIN, Math.min(WPM_MAX, Math.round(Number(n) || WPM_DEFAULT)))

/** How long the words take to say at this pace, in seconds. Pure. */
export function readSeconds(words: number, wpm: number): number {
  return Math.max(0, words) / clampWpm(wpm) * 60
}

/** How fast the text moves past the reading line, in pixels a second: the
 *  text's height over the time its words take to say. Pure. */
export function scrollPxPerSecond(textPx: number, words: number, wpm: number): number {
  const s = readSeconds(words, wpm)
  return textPx > 0 && s > 0 ? textPx / s : 0
}

/** "About 1 min 20 s" to read. Pure. */
export function lengthWords(seconds: number): string {
  const s = Math.max(1, Math.round(seconds))
  if (s < 60) return `about ${s} s`
  const m = Math.floor(s / 60), r = s % 60
  return `about ${m} min${r ? ` ${r} s` : ''}`
}

/** A pace in words a person knows. Pure. */
export function paceWords(wpm: number): string {
  const w = clampWpm(wpm)
  return `${w} words a minute${w <= 115 ? ', slow' : w >= 175 ? ', fast' : ''}`
}

// ── THE SETTINGS (kept on this device only) ──
export type TextSize = 's' | 'm' | 'l' | 'xl'
export const TEXT_PX: Record<TextSize, number> = { s: 24, m: 32, l: 40, xl: 52 }
export interface PromptSettings {
  wpm: number
  size: TextSize
  /** 3, 2, 1 before each take. */
  countdown: boolean
  /** The text flipped left to right, for a teleprompter glass. */
  mirror: boolean
  /** Thirds lines over the camera, to frame the shot. */
  grid: boolean
  /** The phone's call-style sound processing (noise and echo cut, level
   *  evened), for a noisy room. Off: the microphone's own clean sound. */
  noiseCut: boolean
}
export const PROMPT_DEFAULTS: PromptSettings = { wpm: WPM_DEFAULT, size: 'l', countdown: true, mirror: false, grid: false, noiseCut: false }
export const SETTINGS_KEY = 'mvp-teleprompter'

/** Settings read back from this device, anything odd put back to its default. Pure. */
export function readPromptSettings(raw: unknown): PromptSettings {
  const o = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  return {
    wpm: typeof o.wpm === 'number' ? clampWpm(o.wpm) : PROMPT_DEFAULTS.wpm,
    size: o.size === 's' || o.size === 'm' || o.size === 'l' || o.size === 'xl' ? o.size : PROMPT_DEFAULTS.size,
    countdown: typeof o.countdown === 'boolean' ? o.countdown : PROMPT_DEFAULTS.countdown,
    mirror: typeof o.mirror === 'boolean' ? o.mirror : PROMPT_DEFAULTS.mirror,
    grid: typeof o.grid === 'boolean' ? o.grid : PROMPT_DEFAULTS.grid,
    noiseCut: typeof o.noiseCut === 'boolean' ? o.noiseCut : PROMPT_DEFAULTS.noiseCut,
  }
}

// ── ONE BY ONE ──
/** The next part still to record: after the one just done, then from the top. Pure. */
export function nextToRecord(parts: PromptPart[], kept: ReadonlySet<string>, after: string | null = null): string | null {
  const i = after ? parts.findIndex((p) => p.label === after) : -1
  const order = [...parts.slice(i + 1), ...parts.slice(0, i + 1)]
  return order.find((p) => !kept.has(p.label))?.label ?? null
}

/** "4 of 7 recorded". Pure. */
export function keptWords(parts: PromptPart[], kept: ReadonlySet<string>): string {
  const n = parts.filter((p) => kept.has(p.label)).length
  return n === parts.length && n > 0 ? `All ${n} recorded` : `${n} of ${parts.length} recorded`
}

/** A take's file name: "Hook 1 Dec 2 14.05.mp4", or "Every part Dec 2 14.05.wav". Pure. */
export function takeName(title: string | null, at: Date, ext: string): string {
  const day = at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const hh = String(at.getHours()).padStart(2, '0'), mm = String(at.getMinutes()).padStart(2, '0')
  return `${title || 'Every part'} ${day} ${hh}.${mm}.${ext}`
}

/** Whether the phone is held on its side, from how the screen is turned
 *  (never from the camera's picture size: iPhone Safari reports a front
 *  camera as wide even while the phone is upright; found by Seb, 2026-12-02). Pure. */
export function onItsSide(width: number, height: number, orientation?: string | null): boolean {
  if (orientation && /^(landscape|portrait)/.test(orientation)) return orientation.startsWith('landscape')
  return width > height
}

/** A recorded take's real shape, as players show it: wider than tall is sideways. Pure. */
export function takeSideways(width: number | null, height: number | null): boolean {
  return !!width && !!height && width > height
}

// ── AN UPRIGHT 9:16 TAKE, WHATEVER THE CAMERA SENDS (Seb, 2026-12-02: an
// iPhone held upright recorded 1920 by 1080, "it has to be vertical, 9:16") ──
export const TAKE_W = 1080
export const TAKE_H = 1920

/** The upright 9:16 frame cut from the middle of the camera's picture (as
 *  the screen shows it): all of a tall picture, the middle of a wide one. Pure. */
export function uprightCrop(w: number, h: number): { sx: number; sy: number; sw: number; sh: number } {
  if (!(w > 0) || !(h > 0)) return { sx: 0, sy: 0, sw: Math.max(0, w), sh: Math.max(0, h) }
  const want = TAKE_W / TAKE_H
  if (w / h > want) { const sw = Math.round(h * want); return { sx: Math.round((w - sw) / 2), sy: 0, sw, sh: h } }
  const sh = Math.round(w / want)
  return { sx: 0, sy: Math.round((h - sh) / 2), sw: w, sh }
}

/** The picture sizes to ask the camera for, in order. iPhone Safari reads a
 *  size as if the phone were on its side, so on an iPhone the wide one is
 *  asked first; if the picture still comes wide, the other is tried. Pure. */
export function cameraAsks(userAgent: string): Array<{ width: number; height: number }> {
  const tall = { width: TAKE_W, height: TAKE_H }, wide = { width: TAKE_H, height: TAKE_W }
  return /iPhone|iPad|iPod/.test(userAgent) ? [wide, tall] : [tall, wide]
}

/** How much of the camera's picture an upright take keeps, as words when it
 *  is a cut from a wide picture (softer than the camera app). Pure. */
export function cutWords(w: number | null, h: number | null): string | null {
  if (!w || !h || h >= w) return null
  return `Your camera gave MVP a wide picture (${w} by ${h}), so this take is the upright middle of it, a little softer than your camera app. For the sharpest picture, film with your camera app and send the file.`
}

// ── A TAKE WHOSE PICTURE STOPS BEFORE ITS SOUND (Seb, 2026-12-03: B1's
// picture came out 5.4 seconds long and its sound 29.3) ──

/** Record the camera itself, not a drawn copy of it: on an iPhone, iPad or
 *  Safari whose camera picture is already upright. Safari can stop recording
 *  a drawn copy a few seconds into a take. Pure. */
export function recordCameraItself(apple: boolean, videoW: number, videoH: number): boolean {
  return apple && videoW > 0 && videoH > videoW
}

/** Whether a take's picture stops well before its sound: the last frame's
 *  time (read back on the device) against the take's length. Unknown is never
 *  short. Pure. */
export function pictureStopsEarly(pictureEnd: number | null, seconds: number): boolean {
  return pictureEnd != null && Number.isFinite(pictureEnd) && seconds > 2 && pictureEnd < seconds * 0.9 - 1
}

/** What the creator is told about it. Pure. */
export function pictureStopsWords(pictureEnd: number, seconds: number): string {
  return `The picture stops at ${pictureEnd.toFixed(1)} seconds, but the sound runs for ${seconds.toFixed(1)}, so this take would cut your words. Take it again.`
}

/** Whether the camera's picture is too dark to use, from the average brightness of a small frame (0 to 255). Pure. */
export function tooDark(rgba: Uint8ClampedArray | Uint8Array): boolean {
  let sum = 0, n = 0
  for (let i = 0; i + 2 < rgba.length; i += 4) { sum += 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]; n++ }
  return n > 0 && sum / n < 55
}
