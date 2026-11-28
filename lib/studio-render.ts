// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHAT THE VIDEO SERVER REALLY DID WITH A VIDEO BUILDER VIDEO (Seb,
// 2026-11-27: "we need to update.."): the music bed under the voice, and a
// voiceover video's B-roll picture. Each is said from what the server
// reported, never from what was asked: music that was picked but not mixed
// reads as left out, with why, so a video without music never looks like
// one with it. Pure, so the words are tested (scripts/test-edit-studio.ts).

import { outputWords, type Line, type Placement, type Segment, type Shot } from './review-edit'
import type { BrollRange } from './studio-clips'

/** The music on one video, as it stands. `asked` while it is being made;
 *  `in` once the server says it mixed it; `missed` with the reason when not. */
export interface MusicPlaced { label: string; asked?: true; in?: true; missed?: string }

/** What the server's answer to the make says about the music: a server
 *  from before music says nothing, and makes the video without it. */
export function musicAfterAccept(asked: { label: string } | null, serverMixes: unknown): MusicPlaced | null {
  if (!asked) return null
  if (serverMixes === true) return { label: asked.label, asked: true }
  return { label: asked.label, missed: 'MVP’s video server was being updated and made this one without music. Press Make it again to add it.' }
}

/** What the finished video's report says about the music. */
export function musicAfterFinish(placed: MusicPlaced | null | undefined, reported: unknown): MusicPlaced | null {
  if (!placed) return null
  if (placed.missed) return placed
  if (reported === 'mixed') return { label: placed.label, in: true }
  const why = typeof reported === 'string' && reported.trim() ? reported.trim().replace(/^left out:\s*/i, '') : 'the video server did not say it was added'
  return { label: placed.label, missed: `The music was left out: ${why.slice(0, 200)}. Press Make it again to try once more.` }
}

/** The music in a sentence, for the video's note. */
export function musicWords(m: MusicPlaced | null | undefined): string {
  if (!m) return ''
  if (m.in) return ` Music: ${m.label || 'your music bed'}, under the voice.`
  if (m.missed) return ` ${m.missed}`
  return ''
}

/** A voiceover video's picture in words: how many shots, from how many of
 *  the clips, so a clip that was not used is not taken for one that was. */
export function voiceoverWords(vo: unknown): string {
  const v = (vo && typeof vo === 'object' ? vo : {}) as { shots?: unknown; clips?: unknown; of?: unknown }
  const shots = Number(v.shots) || 0, clips = Number(v.clips) || 0, of = Number(v.of) || 0
  if (!shots) return ''
  const from = of > clips ? `${clips} of your ${of} B-roll clips` : `${clips === 1 ? 'your B-roll clip' : `your ${clips} B-roll clips`}`
  return ` Voiceover over ${shots} ${shots === 1 ? 'shot' : 'shots'} from ${from}.`
}

/** Sound files a voiceover can be recorded as, besides any video (whose
 *  sound is used). */
export const VOICE_NAME = /\.(m4a|mp3|wav|aac|caf|ogg|opus|flac|aif|aiff|mov|mp4|m4v|webm|3gp)$/i

// ── THE VOICEOVER'S SHOTS, ON THE FINISHED TIMELINE (Seb, 2026-11-28) ─────────
/** One shot the video server lays: from `at` (seconds into the finished
 *  video) until the next one, the shot's clip from `from` (seconds into that
 *  clip), for at most `len` seconds (the shot's own length). */
export interface ShotWindow { at: number; clip: number; from: number; len: number }

/** Each matched line's shot where the line lands in the finished video (a
 *  line cut out has none), in order, at most one per moment. Pure. */
export function voiceShotWindows(o: { placements: Placement[]; lines: Line[]; shots: Shot[]; starts: number[]; segments: Segment[]; seconds: number }): ShotWindow[] {
  const out: ShotWindow[] = []
  for (const p of o.placements) {
    if (p.off) continue
    const line = o.lines.find((l) => l.i === p.line)
    const shot = o.shots.find((s) => s.n === p.shot)
    if (!line || !shot) continue
    const at = outputWords([{ start: line.start, end: line.start + 0.01, text: '' }], o.segments)[0]?.start
    if (at == null || at >= o.seconds) continue
    const clip = Number.isInteger(shot.clip) ? shot.clip! : 0
    const from = Math.max(0, shot.start - (o.starts[clip] ?? 0))
    out.push({ at: Math.round(at * 1000) / 1000, clip, from: Math.round(from * 1000) / 1000, len: Math.round(Math.max(0.5, shot.end - shot.start) * 1000) / 1000 })
  }
  out.sort((a, b) => a.at - b.at)
  return out.filter((w, i) => i === 0 || w.at - out[i - 1].at >= 0.4)
}

// ── A VOICEOVER CLIP HELD TO ITS OWN STRETCH OF B-ROLL (lib/studio-clips
// brollPlan, Seb 2026-11-28: "Fix the repeated gap shot too") ────────────────
/** The video server counts in frames. */
const FPS = 30
const frame = (s: number) => Math.round(s * FPS) / FPS
/** A filler shot runs this long at most. */
export const FILL_SHOT = 3
/** Nothing shorter than this is laid on its own: it would flash. */
const FLASH = 0.5

/** Every moment of the clip laid by MVP from its own stretches of B-roll:
 *  the matched shots where they fit, the rest filled from the stretches in
 *  turn, each carrying on where it stopped, frame exact and end to end, so
 *  the video server never fills from footage the set's other parts use.
 *  `lengths` is each file's length. Pure. */
export function rangeWindows(o: { windows: ShotWindow[]; ranges: BrollRange[]; lengths: number[]; seconds: number }): ShotWindow[] {
  const pieces = o.ranges
    .map((r, clip) => ({ clip, from: frame(r.from), to: frame(Math.min(r.to, Number(o.lengths[clip]) > 0 ? Number(o.lengths[clip]) - 0.05 : r.to)) }))
    .filter((p) => p.to - p.from >= FLASH)
  const total = frame(o.seconds)
  if (!pieces.length || !(total > 0)) return o.windows
  const pieceOf = (w: { clip: number; from: number }) => pieces.findIndex((p) => p.clip === w.clip && w.from >= p.from - 0.01 && w.from < p.to - FLASH)
  const planned = o.windows
    .map((w) => ({ ...w, at: frame(w.at), from: frame(w.from) }))
    .filter((w) => w.at < total - FLASH && pieceOf(w) >= 0)
    .sort((a, b) => a.at - b.at)
    .filter((w, i, all) => i === 0 || w.at - all[i - 1].at >= FLASH)
  // The footage each matched shot still to come will show: a filler never takes it first.
  const reserved = planned.map((w) => ({ k: pieceOf(w), a: w.from, b: frame(Math.min(w.from + w.len, pieces[pieceOf(w)].to)) }))
  const cursor = pieces.map((p) => p.from)
  /** Where filler footage from stretch k may run to from its cursor: up to
   *  the next reserved footage or the stretch's end. The cursor is moved past
   *  reserved footage, and back to the start once the stretch is used up. */
  const room = (k: number): number => {
    const p = pieces[k]
    let wrapped = false
    for (let g = 0; g < 2 * reserved.length + 4; g++) {
      const c = cursor[k]
      const inside = reserved.find((r) => r.k === k && c >= r.a - 0.001 && c < r.b - 0.001)
      if (inside) { cursor[k] = inside.b; continue }
      const stop = Math.min(p.to, ...reserved.filter((r) => r.k === k && r.a > c + 0.001).map((r) => r.a))
      if (stop - c >= FLASH) return stop
      if (stop < p.to) { cursor[k] = reserved.find((r) => r.k === k && r.a === stop)!.b; continue }
      if (wrapped) break
      cursor[k] = p.from
      wrapped = true
    }
    return Math.min(p.to, cursor[k] + FLASH)
  }
  const out: ShotWindow[] = []
  let turn = 0
  const lastEnd = () => (out.length ? frame(out[out.length - 1].at + out[out.length - 1].len) : 0)
  const fill = (to: number) => {
    let guard = 0
    while (to - lastEnd() > 0.001 && guard++ < 600) {
      const pos = lastEnd()
      const prev = out[out.length - 1]
      // Too short to stand alone: the shot before runs on, when its footage allows.
      if (prev && to - pos < FLASH) {
        const k = pieceOf(prev)
        const limit = k >= 0 ? Math.min(pieces[k].to, ...reserved.filter((r) => r.k === k && r.a >= prev.from + prev.len - 0.001).map((r) => r.a)) : 0
        if (k >= 0 && frame(prev.from + prev.len + (to - pos)) <= limit + 0.001) { prev.len = frame(prev.len + (to - pos)); cursor[k] = Math.max(cursor[k], frame(prev.from + prev.len)); continue }
      }
      let k = turn++ % pieces.length
      if (pieces.length > 1 && prev && pieceOf(prev) === k) k = turn++ % pieces.length
      const stop = room(k)
      let len = frame(Math.min(FILL_SHOT, to - pos, stop - cursor[k]))
      // Never leave a flash behind: take the rest when it fits.
      if (to - pos - len > 0 && to - pos - len < FLASH && frame(cursor[k] + (to - pos)) <= stop + 0.001) len = frame(to - pos)
      if (len <= 0) break
      out.push({ at: pos, clip: pieces[k].clip, from: cursor[k], len })
      cursor[k] = frame(cursor[k] + len)
    }
  }
  for (let i = 0; i < planned.length; i++) {
    const w = planned[i]
    if (w.at > lastEnd()) fill(w.at)
    const start = lastEnd()
    const until = i + 1 < planned.length ? planned[i + 1].at : total
    const k = pieceOf(w)
    const len = frame(Math.min(w.len, until - start, pieces[k].to - w.from))
    const r = reserved[i]
    // Laid now: its footage is free for fillers once the stretch comes round again.
    r.a = r.b = -1
    if (len < FLASH) continue
    out.push({ at: start, clip: w.clip, from: w.from, len })
    cursor[k] = Math.max(cursor[k], frame(w.from + len))
  }
  fill(total)
  // The last shot runs a little past the end, so the server's own frame count never leaves a frame to fill.
  const end = out[out.length - 1]
  if (end) { const k = pieceOf(end); const most = Number(o.lengths[end.clip]) > 0 ? Number(o.lengths[end.clip]) - 0.05 : (k >= 0 ? pieces[k].to : end.from + end.len); end.len = frame(Math.min(end.len + 0.25, Math.max(end.len, most - end.from))) }
  return out.map((w) => ({ at: Math.round(w.at * 1000) / 1000, clip: w.clip, from: Math.round(w.from * 1000) / 1000, len: Math.round(w.len * 1000) / 1000 }))
}
