// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// CLIP FIRST (Seb, 2026-11-27: "start the faster clip first method. So we can
// render faster"). A Video Builder set's hooks, bodies and CTAs are each read
// and edited once, as a clip (a review_edits row, studio_role 'clip', named
// by its label: H1, B2, C3), and every video of the set (studio_role 'combo')
// is its clips joined one after another on the video server
// (ingest-service /assemble-edit), not made again from the start. Three
// hooks, three bodies and three CTAs are nine edits and twenty-seven joins,
// where they were twenty-seven edits.
//
// A clip made again (its cuts changed in the Review Editor) puts its videos
// together again, except one already sent to the brand.
//
// Pure, so it is tested (scripts/test-edit-studio.ts).

import { brollFor, type MixCombo } from './studio-mix'
import type { EditSettings, Plan } from './review-edit'

export type ClipPart = 'hook' | 'body' | 'cta'
export const PART_LETTER: Record<ClipPart, string> = { hook: 'H', body: 'B', cta: 'C' }

/** A clip a set needs: its part, its place in its column, and its label. */
export interface NeededClip { part: ClipPart; i: number; label: string }

/** The clips the chosen videos use, each once, hooks then bodies then CTAs.
 *  A clip no video uses is not edited. Pure. */
export function neededClips(combos: Pick<MixCombo, 'h' | 'b' | 'c'>[]): NeededClip[] {
  const seen = new Set<string>()
  const out: NeededClip[] = []
  const add = (part: ClipPart, i: number | null | undefined) => {
    if (i == null || i < 0) return
    const label = `${PART_LETTER[part]}${i + 1}`
    if (seen.has(label)) return
    seen.add(label)
    out.push({ part, i, label })
  }
  for (const part of ['hook', 'body', 'cta'] as ClipPart[]) for (const cb of combos) add(part, part === 'hook' ? cb.h : part === 'body' ? cb.b : cb.c)
  const order = { hook: 0, body: 1, cta: 2 }
  return out.sort((a, b) => order[a.part] - order[b.part] || a.i - b.i)
}

/** The labels of one video's clips, in order. Pure. */
export function comboLabels(cb: Pick<MixCombo, 'h' | 'b' | 'c'>): string[] {
  return [`H${cb.h + 1}`, `B${cb.b + 1}`, ...(cb.c != null ? [`C${cb.c + 1}`] : [])]
}

/** Which B-roll clips go with a clip (indices into the set's B-roll), the
 *  set's clips taking turns so each part opens on a different one. A hook
 *  in a talking video has none: the opening is the creator's face. A
 *  voiceover clip always has them: they are its picture. Pure. */
export function clipBroll(k: number, part: ClipPart, brollCount: number, voiceover: boolean): number[] {
  if (!brollCount) return []
  if (!voiceover && part === 'hook') return []
  // Started at a different clip each time, so each part opens on its own shot.
  const list = brollFor(k, brollCount)
  const r = k % list.length
  return [...list.slice(r), ...list.slice(0, r)]
}

// ── NO SHOT TWICE IN ONE VIDEO (Seb, 2026-11-28: "Fix the repeated gap shot
// too") ──────────────────────────────────────────────────────────────────────
// Every hook of a set is joined to every body and every CTA, and each clip is
// made once. So the only way a video never shows the same footage twice is
// for the hooks, the bodies and the CTAs to draw on different footage: two
// hooks never meet in one video, so they may share, but a hook and a body
// may not. With enough B-roll files each part gets its own files, spread
// through the upload order; with fewer files than parts, each part gets its
// own stretch of the footage, and a voiceover clip is laid second by second
// from it (lib/studio-render rangeWindows). With too little of either the
// parts share, and that is said.

/** How much of the B-roll each part takes: the bodies carry the video. */
export const BROLL_SHARE: Record<ClipPart, number> = { hook: 0.25, body: 0.55, cta: 0.2 }
/** Talking to camera: the hook is the face, so only the bodies and CTAs share. */
export const TALK_SHARE: Record<ClipPart, number> = { hook: 0, body: 0.7, cta: 0.3 }
/** Seconds kept off a file's end, so a stretch never runs past its last frame. */
export const RANGE_MARGIN = 0.15
/** The shortest stretch of footage a part is given. */
export const RANGE_MIN = 2

/** A stretch of one B-roll file, in that file's own seconds. */
export interface BrollRange { from: number; to: number }
/** One clip's B-roll: which of the set's files, and (sharing files) which
 *  stretch of each. */
export interface ClipBroll { files: number[]; ranges?: BrollRange[] }
/** How the parts were kept apart: by file, by stretch of footage, not at all
 *  (too little B-roll), or no need (one part takes B-roll, or none). */
export type BrollApart = 'files' | 'time' | 'shared' | 'one'

/** Each clip's B-roll, the parts kept apart. `seconds` is each B-roll file's
 *  length (null when unknown). A MIXED SET (Seb, 2026-12-10: beauty shots,
 *  voiceover with no video and talking heads in one set): `voice[k]` marks a
 *  clip that is sound only, whose picture is its B-roll, in a set where the
 *  others keep the face. A talking hook still opens on the face. Pure. */
export function brollPlan(need: NeededClip[], seconds: Array<number | null | undefined>, voiceover: boolean, voice: boolean[] = []): { clips: ClipBroll[]; apart: BrollApart } {
  const n = seconds.length
  const isVoice = (k: number) => voiceover || voice[k] === true
  const voiceHook = need.some((c, k) => c.part === 'hook' && isVoice(k))
  const takes = (p: ClipPart) => p !== 'hook' || voiceHook
  const gets = (c: NeededClip, k: number) => c.part !== 'hook' || isVoice(k)
  const kinds = (['hook', 'body', 'cta'] as ClipPart[]).filter((p) => takes(p) && need.some((c) => c.part === p))
  const old = (): ClipBroll[] => need.map((c, k) => ({ files: clipBroll(k, c.part, n, isVoice(k)) }))
  if (!n) return { clips: need.map(() => ({ files: [] })), apart: 'one' }
  if (kinds.length <= 1) return { clips: old(), apart: 'one' }
  const share = voiceHook ? BROLL_SHARE : TALK_SHARE
  // The place of each clip among the clips of its part, so each opens on its own file.
  const nth = need.map((c, k) => need.slice(0, k).filter((d) => d.part === c.part).length)

  if (n >= kinds.length) {
    const quota: Record<ClipPart, number> = { hook: 0, body: 0, cta: 0 }
    for (const p of kinds) if (p !== 'body') quota[p] = Math.max(1, Math.round(n * share[p]))
    const others = () => kinds.reduce((t, p) => t + (p === 'body' ? 0 : quota[p]), 0)
    while (others() > n - 1) {
      const big = kinds.filter((p) => p !== 'body' && quota[p] > 1).sort((a, b) => quota[b] - quota[a])[0]
      if (!big) break
      quota[big]--
    }
    quota.body = n - others()
    // Each file to the part furthest from its share, so every part's files
    // come from across the upload order.
    const pools: Record<ClipPart, number[]> = { hook: [], body: [], cta: [] }
    const order: ClipPart[] = ['body', 'hook', 'cta']
    for (let i = 0; i < n; i++) {
      const p = order.filter((q) => kinds.includes(q) && pools[q].length < quota[q])
        .sort((a, b) => (quota[b] - pools[b].length) / quota[b] - (quota[a] - pools[a].length) / quota[a] || order.indexOf(a) - order.indexOf(b))[0]
      if (p) pools[p].push(i)
    }
    return {
      apart: 'files',
      clips: need.map((c, k) => {
        if (!gets(c, k)) return { files: [] }
        const pool = pools[c.part]
        const list = brollFor(nth[k], pool.length).map((x) => pool[x])
        const r = nth[k] % Math.max(1, list.length)
        return { files: [...list.slice(r), ...list.slice(0, r)] }
      }),
    }
  }

  // Fewer files than parts: each part its own stretch of the footage.
  if (seconds.some((s) => !(Number(s) > RANGE_MARGIN + 0.5))) return { clips: old(), apart: 'shared' }
  const lens = seconds.map((s) => Number(s) - RANGE_MARGIN)
  const offs = lens.map((_, i) => lens.slice(0, i).reduce((t, x) => t + x, 0))
  const T = lens.reduce((t, x) => t + x, 0)
  const weight = kinds.reduce((t, p) => t + share[p], 0)
  const stretch: Partial<Record<ClipPart, { a: number; b: number }>> = {}
  let at = 0
  for (const p of kinds) { const len = (T * share[p]) / weight; stretch[p] = { a: at, b: at + len }; at += len }
  if (kinds.some((p) => stretch[p]!.b - stretch[p]!.a < RANGE_MIN)) return { clips: old(), apart: 'shared' }
  const r2 = (x: number) => Math.round(x * 100) / 100
  const pieces = (p: ClipPart): ClipBroll => {
    const s = stretch[p]!
    const files: number[] = [], ranges: BrollRange[] = []
    for (let i = 0; i < n; i++) {
      const lo = Math.max(s.a, offs[i]), hi = Math.min(s.b, offs[i] + lens[i])
      if (hi - lo >= 0.5) { files.push(i); ranges.push({ from: r2(lo - offs[i]), to: r2(hi - offs[i]) }) }
    }
    return { files, ranges }
  }
  return { apart: 'time', clips: need.map((c, k) => (gets(c, k) ? pieces(c.part) : { files: [] })) }
}

/** The stretches a clip was given, as MVP's server takes them from the
 *  browser: one per B-roll file, each a real stretch, else none. Pure. */
export function cleanRanges(raw: unknown, files: number): BrollRange[] | undefined {
  if (!Array.isArray(raw) || raw.length !== files || !files) return undefined
  const out: BrollRange[] = []
  for (const x of raw) {
    const from = Number((x as BrollRange)?.from), to = Number((x as BrollRange)?.to)
    if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to > 7200 || to - from < 0.5) return undefined
    out.push({ from: Math.round(from * 100) / 100, to: Math.round(to * 100) / 100 })
  }
  return out
}

/** A clip held to stretches of its B-roll: only the shots inside them, cut
 *  to fit. Shots are in the clip's joined B-roll seconds (`starts`, each
 *  file's start). Pure. */
export function shotsInRanges<S extends { start: number; end: number; clip?: number }>(shots: S[], ranges: BrollRange[] | undefined, starts: number[]): S[] {
  if (!ranges?.length) return shots
  const out: S[] = []
  for (const s of shots) {
    const k = Number.isInteger(s.clip) ? s.clip! : 0
    const r = ranges[k]
    if (!r) continue
    const a = (starts[k] ?? 0) + r.from, b = (starts[k] ?? 0) + r.to
    const lo = Math.max(s.start, a), hi = Math.min(s.end, b)
    if (hi - lo >= 0.5) out.push({ ...s, start: Math.round(lo * 1000) / 1000, end: Math.round(hi * 1000) / 1000 })
  }
  return out
}

/** What the set's B-roll split means for its videos, said after Process. */
export function apartWords(apart: BrollApart): string {
  if (apart === 'files') return 'Hooks, bodies and CTAs each got their own B-roll files, so no video shows the same shot twice.'
  if (apart === 'time') return 'Hooks, bodies and CTAs each got their own stretch of your B-roll, so no video shows the same shot twice.'
  if (apart === 'shared') return 'There was too little B-roll to give hooks, bodies and CTAs their own, so a shot can show twice in one video. Add more B-roll clips to keep them apart.'
  return ''
}

/** The options a clip is made with. The title is on the hook, where the
 *  video starts; a title on for the whole video is on every clip. Pure. */
export function clipSettings(s: EditSettings, part: ClipPart): EditSettings {
  if (part === 'hook' || (s.title.on && s.title.seconds === 0)) return s
  return { ...s, title: { ...s.title, on: false } }
}

/** One clip as a video waiting for it sees it. */
export interface ClipState { label: string; status: string; note: string | null; hasOutput: boolean }

/** Where a video waiting for its clips stands: ready to be put together,
 *  still waiting (and on what), or stopped by a clip that failed. Pure. */
export function comboState(parts: (ClipState | null)[]): { state: 'ready' } | { state: 'waiting'; note: string } | { state: 'failed'; note: string } {
  const missing = parts.findIndex((p) => !p)
  if (missing >= 0) return { state: 'failed', note: `Clip ${missing + 1} of this video was removed, so it cannot be put together. Add its clips again.` }
  const ps = parts as ClipState[]
  const bad = ps.find((p) => p.status === 'failed')
  // A clip whose take has less picture than sound needs a new take; Try again would make the same clip.
  if (bad && needsNewTake(bad.note)) return { state: 'failed', note: `${bad.label} could not be edited: ${String(bad.note).replace(/\.$/, '')}. This video is put together once the new ${bad.label} is edited.` }
  if (bad) return { state: 'failed', note: `${bad.label} could not be edited${bad.note ? `: ${bad.note.replace(/\.$/, '')}` : ''}. Press Try again on ${bad.label} below, and this video is put together once it is edited.` }
  if (ps.every((p) => p.status === 'done' && p.hasOutput)) return { state: 'ready' }
  // One MVP is making again because the video server could not use it says so (joinClipNote).
  const word = (p: ClipState) => (p.status === 'done' ? 'edited' : p.status === 'ready_to_make' && /^Being made again: /.test(p.note || '') ? 'being made again' : p.status === 'making' ? 'being made' : p.status === 'ready_to_make' ? 'waiting its turn' : p.status === 'reading' ? 'being read' : 'in line')
  return { state: 'waiting', note: `Waiting for its clips: ${ps.map((p) => `${p.label} ${word(p)}`).join(', ')}.` }
}

/** A video already put together is put together again when one of its clips
 *  is made again, unless it was sent to the brand (or is being sent). Pure. */
export function remakeOnClip(combo: { status: string; made_at: string | null; studio_send?: { state?: string } | null }, clipMadeAt: string | null): boolean {
  if (combo.status !== 'done' || !clipMadeAt) return false
  const s = combo.studio_send?.state
  if (s === 'in_review' || s === 'sent_unconfirmed' || s === 'sending') return false
  return !combo.made_at || Date.parse(clipMadeAt) > Date.parse(combo.made_at)
}

/** A CLIP THE VIDEO SERVER COULD NOT USE (Seb, 2026-12-02: "Why is it
 *  saying not edited, and why clip 3 of this video could not be used?"). The
 *  server's "Clip 3 of this video could not be used: why" read back: which
 *  clip of the video (1 based) and why. Null for any other failure. Pure. */
export function joinClipFailure(error: string): { n: number; why: string } | null {
  const m = /^Clip (\d+) of this video could not be used: ([\s\S]+)$/.exec(String(error || '').trim())
  const n = m ? Number(m[1]) : 0
  return m && n >= 1 ? { n, why: m[2].trim().replace(/\.$/, '') } : null
}

/** MVP makes such a clip again by itself at most once in this long; after that the creator decides. */
export const REMAKE_FOR_JOIN_MS = 6 * 3600_000

/** What MVP does about it: makes the clip again (its takes are still here and
 *  it was not just made again for this), waits for it (it is being made),
 *  or stops and says what to do. Pure. */
export function joinClipStep(clip: { status: string; raw_deleted_at: string | null; info?: { remadeForJoinAt?: string } | null }, now = Date.now()): 'remake' | 'wait' | 'gone' | 'stop' {
  if (clip.status !== 'done') return 'wait'
  if (clip.raw_deleted_at) return 'gone'
  const at = Date.parse(String(clip.info?.remadeForJoinAt || ''))
  return Number.isFinite(at) && now - at < REMAKE_FOR_JOIN_MS ? 'stop' : 'remake'
}

/** The video's line about it, naming the clip (H2, B1, C2), never its place. Pure. */
export function joinClipNote(label: string, why: string, step: 'remake' | 'wait' | 'gone' | 'stop'): string {
  const said = `${label} could not be used (${why})`
  if (step === 'remake') return `${said}, so MVP is making ${label} again by itself. This video is put together once it is made.`
  if (step === 'wait') return `${said}. ${label} is being made again, and this video is put together once it is made.`
  if (step === 'gone') return `${said}, and its takes are deleted, so MVP cannot make it again. Add ${label}\u2019s take again.`
  return `${said}, even after MVP made it again. Watch ${label} above: if it plays with sound, press Try again on this video; if not, open ${label} in the Review Editor and press Make it again.`
}

/** Whether a clip failed because its take has less picture than sound
 *  (shortPicture): only a new take mends it, never Try again. Pure. */
export const needsNewTake = (note: string | null | undefined) => /picture came out [\d.]+ seconds long but its sound/.test(String(note || ''))

/** A clip whose picture came out shorter than its sound (the video server
 *  measures it: a take whose picture stops before its sound), in words, or
 *  null when it is as long. Joined into a video, its sound would be cut to its
 *  picture: words cut and the captions off (Seb, 2026-12-02). Pure. */
export function shortPicture(label: string, picture: unknown, seconds: number): string | null {
  const p = Number(picture)
  if (picture == null || !Number.isFinite(p) || !(seconds > 0)) return null
  if (p >= seconds * 0.95 - 0.2) return null
  return `${label}\u2019s picture came out ${p.toFixed(1)} seconds long but its sound ${seconds.toFixed(1)}: the take\u2019s picture stops before its sound, so a video from it would cut your words. Film ${label} again; on a phone, reload MVP\u2019s page before filming.`
}

/** One video's words on its own timeline: each clip's words (already on the
 *  clip's finished timeline) moved by the length of the clips before it, for
 *  the brand rules check of the whole video. Pure. */
export function joinWords<W extends { start: number; end: number }>(clips: { words: W[]; seconds: number }[]): { words: W[]; seconds: number } {
  const words: W[] = []
  let at = 0
  for (const c of clips) {
    for (const w of c.words) words.push({ ...w, start: Math.round((w.start + at) * 1000) / 1000, end: Math.round((w.end + at) * 1000) / 1000 })
    at += Number(c.seconds) || 0
  }
  return { words, seconds: Math.round(at * 1000) / 1000 }
}

/** The SQL the clip-first Video Builder and the shared music library need
 *  (migration 478), said where it is missing. Safe to run twice. */
export const CLIP_SQL = 'The faster Video Builder needs migration 478 (clip first, and the shared music library). Run it in the Supabase SQL editor, then press Process again.'

// ── QUICK HOOKS AND CTAS (Seb, 2026-11-30: "Where can we save some money so
// we can add more volume for users?"; lib/labs-preview quick_clips) ────────
// A hook or CTA is a line or two said once. Ticked on a set, it is edited from
// its words alone: kept as said, the dead air out (renderSpec), and no AI plan
// (about 3 cents a clip). Bodies keep MVP's plan. A clip with B-roll to place
// over the talk, or a hook whose title MVP is to write, keeps it too.

/** Whether this clip is edited from its words alone. Pure. */
export function quickPlanFor(o: { part: string | null | undefined; settings: Pick<EditSettings, 'quickClips' | 'title'>; allowed: boolean; shots: number }): boolean {
  if (!o.allowed || o.settings.quickClips !== true) return false
  const p = String(o.part || '').charAt(0)
  if (p !== 'H' && p !== 'C') return false
  if (o.shots > 0) return false
  if (p === 'H' && o.settings.title.on && !o.settings.title.text.trim()) return false
  return true
}

/** The quick plan: nothing cut but the dead air, no zooms, no title. Pure. */
export function quickPlan(): Plan {
  return { cuts: [], keys: [], placements: [], title: '', read: 'words' }
}

/** Said on a clip made the quick way, so it never reads as one MVP planned. */
export const QUICK_NOTE = ' Quick edit (Labs): kept as you said it with the dead air out. MVP did not plan its cuts.'

// ── WHERE THE B-ROLL WENT ────────────────────────────────────────────────────
// Seb, 2026-12-12: "it also did not use the broll footage i had given it". The
// body's four B-roll moments had all been switched off by the check that the
// B-roll shows the same product, and nothing on the finished video said so: its
// card read like one made with B-roll. Now each part that was given B-roll and
// shows none says why, on the clip and on every video it is put into.

/** One part's B-roll, as it was read. */
export interface PartBroll {
  /** H1, B1, C1; '' for a video made on its own. */
  label: string
  /** It was given B-roll to lay over the talk (not a voiceover, whose B-roll is its picture). */
  given: boolean
  /** The shots MVP found in its stretch of the B-roll. */
  shots: number
  /** The moments its plan put B-roll on, and how many of them were switched off. */
  planned: number
  off: number
  /** The check that the B-roll is the same product, when it ran. */
  check?: { fits: boolean; talk?: string; shows?: string } | null
}

/** Why one part shows none of its B-roll, or only some, in plain words; '' when it used it. Pure. */
export function partBrollWhy(p: PartBroll): string {
  if (!p.given) return ''
  if (p.check && p.check.fits === false) {
    const saw = p.check.shows ? ` (it saw ${p.check.shows}${p.check.talk ? `, you talk about ${p.check.talk}` : ''})` : ''
    return `MVP judged the B-roll to be a different product${saw}`
  }
  if (!p.shots) return 'MVP found no shots it could use in its B-roll'
  if (!p.planned) return 'MVP found no line in it to lay B-roll under'
  if (p.off >= p.planned) return `all ${p.planned} of its B-roll ${p.planned === 1 ? 'moment was' : 'moments were'} left off where you hold the product up to the camera`
  if (p.off > 0) return `${p.off} of its ${p.planned} B-roll moments left off where you hold the product up to the camera`
  return ''
}

/** Said on a finished video (or a clip) after its other words: each part with
 *  B-roll it does not show, and why. '' when every part used its B-roll. Pure. */
export function brollLeftWords(parts: PartBroll[]): string {
  const said = parts.map((p) => ({ label: p.label, why: partBrollWhy(p) })).filter((x) => x.why)
  if (!said.length) return ''
  return ` B-roll not used: ${said.map((x) => (x.label ? `${x.label}, ${x.why}` : x.why)).join('; ')}.`
}

/** A part's B-roll from its stored read (review_edits row). Pure. */
export function partBrollOf(p: { studio_part?: string | null; broll_src?: unknown; shots?: unknown; plan?: unknown; info?: unknown }): PartBroll {
  const info = (p.info && typeof p.info === 'object' ? p.info : {}) as { voiceover?: boolean; brollCheck?: { fits: boolean; talk?: string; shows?: string } }
  const placements = Array.isArray((p.plan as { placements?: unknown } | null)?.placements) ? (p.plan as { placements: Array<{ off?: boolean }> }).placements : []
  return {
    // A video made on its own has no part to name.
    label: p.studio_part || '',
    given: !!p.broll_src && info.voiceover !== true,
    shots: Array.isArray(p.shots) ? p.shots.length : 0,
    planned: placements.length,
    off: placements.filter((x) => x && x.off === true).length,
    check: info.brollCheck ?? null,
  }
}

// ── ONE LONG TAKE AS ONE VIDEO (Seb, 2026-12-12: "yes go ahead and build it";
// lib/labs-preview long_take) ──────────────────────────────────────────────
// A hook, body and CTA cut from one long take are put back together, in that
// order, and edited as ONE clip: the best try of each line kept whole, cut
// only between lines (lib/review-edit LINE_PACE). The video is that one clip,
// finished like any other (its look, titles, sounds). Pure helpers.

type HeardList = Array<{ start: number; end: number; text: string }>
/** A clip as Process sends it: its line, the long take it was cut from (the
 *  recording's path) and whether it is on camera. */
export interface TakeClip { label: string; take?: string | null; voice?: boolean | null }
/** One long take, kept on its clip's row (info.longTake). */
export interface LongTake {
  /** Its parts, in the order they are joined. */
  parts: Array<{ label: string; kind: ClipPart }>
  /** Each part's words on its own clock, from the long take's one transcript (lib/heard-words). */
  heard?: Array<HeardList | null>
  /** Where each part starts and ends in the joined take, once read. */
  spans?: Array<{ label: string; kind: ClipPart; start: number; end: number }>
  /** Where the body and the call to action start in the finished clip, once made. */
  marks?: { hookEnd: number | null; ctaFrom: number | null }
  /** The face shots pushed in, as sent to the video server, once made. */
  holds?: number
  /** What its edit did, for the cards (lib/review-edit longTakeWords), once made. */
  said?: string
}

const kindOfLabel = (l: string): ClipPart => (l[0] === 'H' ? 'hook' : l[0] === 'B' ? 'body' : 'cta')

/** The long take's clip label, from its parts: "H1 · B1 · C1". Pure. */
export function longTakeLabel(parts: string[]): string {
  return parts.join(' · ')
}

/** The videos to edit as one long take: every part cut from the SAME long
 *  take, all on camera, a hook first and a body. Each such video becomes one
 *  clip of its own; the rest are made from their clips as before. Pure. */
export function longTakeCombos(clips: TakeClip[], combos: Array<{ label: string; parts: string[] }>): boolean[] {
  const by = new Map(clips.map((c) => [c.label, c]))
  return combos.map((cb) => {
    const ps = cb.parts.map((l) => by.get(l))
    if (ps.length < 2 || ps.some((p) => !p || !p.take || p.voice !== false)) return false
    if (new Set(ps.map((p) => p!.take)).size !== 1) return false
    return kindOfLabel(cb.parts[0]) === 'hook' && kindOfLabel(cb.parts[1]) === 'body' && (cb.parts.length < 3 || kindOfLabel(cb.parts[2]) === 'cta')
  })
}

/** A long take's parts, in order, as kept on its clip. Pure. */
export function longTakeOf(parts: string[], heard: Array<HeardList | null>): LongTake {
  return { parts: parts.map((label) => ({ label, kind: kindOfLabel(label) })), ...(heard.some((h) => h && h.length) ? { heard } : {}) }
}

/** The long take's words on the joined take's clock: each part's words moved
 *  by the length of the parts before it (the video server's own lengths, from
 *  its probe). Null when a part has none, or its words do not fit its length,
 *  so the joined take is written down afresh. Pure. */
export function joinHeard(heard: Array<HeardList | null> | undefined, lengths: number[]): HeardList | null {
  if (!Array.isArray(heard) || heard.length !== lengths.length || !lengths.every((x) => x > 0)) return null
  const out: HeardList = []
  let at = 0
  for (let i = 0; i < heard.length; i++) {
    const ws = heard[i]
    if (!Array.isArray(ws) || !ws.length) return null
    for (const w of ws) {
      const s = Number(w?.start), e = Number(w?.end)
      if (!Number.isFinite(s) || !Number.isFinite(e) || s < 0 || e < s || e > lengths[i] + 1 || !String(w?.text ?? '').trim()) return null
      out.push({ start: Math.round((at + s) * 1000) / 1000, end: Math.round((at + Math.min(e, lengths[i])) * 1000) / 1000, text: String(w.text).slice(0, 80) })
    }
    at += lengths[i]
  }
  return out
}

/** Where each part of a long take starts and ends once joined. Pure. */
export function takeSpans(parts: LongTake['parts'], lengths: number[]): NonNullable<LongTake['spans']> {
  let at = 0
  return parts.map((p, i) => {
    const len = Number(lengths[i]) || 0
    const span = { label: p.label, kind: p.kind, start: Math.round(at * 1000) / 1000, end: Math.round((at + len) * 1000) / 1000 }
    at += len
    return span
  })
}

/** The B-roll of a long take's video: every file its parts were given, each
 *  once, in order, up to `max` files (a shot is then placed once in the
 *  video, under the line it fits). Pure. */
export function brollUnion<T extends { url: string }>(lists: Array<T[]>, max: number): T[] {
  const out: T[] = []
  const seen = new Set<string>()
  for (const list of lists) for (const f of list) {
    if (!f || !f.url || seen.has(f.url) || out.length >= max) continue
    seen.add(f.url)
    out.push(f)
  }
  return out
}
