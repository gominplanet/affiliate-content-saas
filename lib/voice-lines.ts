// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ONE RECORDING BECOMES A LINE TABLE (Seb, 2026-11-28: "i want MVP to work
// like my claude local editor works"). The creator reads every line of the
// brand's sheet once into one file, with retakes. Every line of the sheet
// (H1, B1a, B1b, C3: lib/shoot-sheet sheetLines) is found in the words, with
// every good take kept: the last one first (a creator re-reads a line they
// fluffed), the others as alternates, so different videos can use different
// takes. What was said is kept as said: when it differs from the sheet the
// captions follow the voice, and the difference is shown. The video server
// then measures each take's real edges on the waveform and the silences
// inside it (ingest-service voice-lines.js).
//
// Then each planned video's voice is laid out: its hook, its body's lines in
// order and its CTA, 0.4 s after the hook, 0.3 s between body lines and
// 0.45 s before the CTA; and its captions are the words of those takes, moved
// onto the joined voice, every word with a time from the transcript.
// Pure, so it is tested (scripts/test-voice-lines.ts).

import { align, norm, MATCH_MIN, type HeardWord } from './voice-split'
import { sheetLines, flat, type Mix } from './shoot-sheet'
import type { ModularScripts } from './studio-scripts'

/** One take of one line, in the recording's seconds. */
export interface LineTake {
  start: number; end: number; score: number; said: string; words: HeardWord[]
  /** Where the edges came from: the waveform, or the words (padded). */
  edges: 'waveform' | 'transcript'
  /** Silences inside the take: the only places it may be cut. */
  silences: Array<[number, number]>
}
export interface TableLine {
  id: string; kind: 'hook' | 'body' | 'cta'; part: string
  /** The sheet's words for it. */
  sheet: string
  /** Every good take in time order; `pick` is the one used first. */
  takes: LineTake[]; pick: number
  /** What was said differs from the sheet (the captions follow the voice). */
  differs: boolean
}
export interface LineTable { url: string; path: string; duration: number; lines: TableLine[]; missing: string[]; at: string; edges: 'waveform' | 'transcript' }

/** Gaps in the joined voice, from the method. */
export const GAP_AFTER_HOOK = 0.4
export const GAP_BODY = 0.3
export const GAP_BEFORE_CTA = 0.45
/** A take this close to the best take of its line is a good take too. */
export const ALT_WITHIN = 0.1
/** Edges from the words alone get this much room, before and after. */
export const WORD_PAD_BEFORE = 0.06
export const WORD_PAD_AFTER = 0.12
/** A take runs at most this many words past its line, and never holds a pause this long. */
export const TAKE_EXTRA = 3
export const TAKE_PAUSE = 1

const tokensOf = (t: string) => norm(t).split(' ').filter(Boolean)

/** The line's words found in the window as EARLY as they can be, so a line
 *  said twice in one window is found as its first take here and its second
 *  from the next start (align, read backwards). Pure. */
function alignEarly(p: string[], w: string[]): { m: number; first: number; last: number } {
  const r = align([...p].reverse(), [...w].reverse())
  if (!r.m) return r
  return { m: r.m, first: w.length - 1 - r.last, last: w.length - 1 - r.first }
}

/** Every line of the sheet found in the words, each with its good takes.
 *  Takes of two lines never overlap: the better match keeps the words. Pure. */
export function findLineTakes(words: HeardWord[], scripts: ModularScripts, duration = Infinity): { lines: TableLine[]; missing: string[] } {
  const T = words.map((w) => norm(w.text).split(' ')[0] || '')
  type Cand = { line: string; i0: number; i1: number; score: number }
  const all: Cand[] = []
  const lines = sheetLines(scripts)
  for (const l of lines) {
    const p = tokensOf(l.say)
    if (p.length < 1) continue
    const L = p.length
    const span = Math.ceil(L * 1.4) + 3
    const heads = new Set(p.slice(0, Math.min(3, L)))
    const starts = T.map((t, i) => (heads.has(t) ? i : -1)).filter((i) => i >= 0)
    const cands: Cand[] = []
    for (const s of starts) {
      const a = alignEarly(p, T.slice(s, s + span))
      if (a.m < Math.min(2, L)) continue
      const score = a.m / L
      const dense = a.m / (a.last - a.first + 1)
      // A restart ("Nobody mentions this about, uh. Nobody mentions...") is two
      // takes, never one: a take runs at most a few words past its line, with
      // no long pause inside it. A reworded line still counts.
      const i0 = s + a.first, i1 = s + a.last
      const paused = words.slice(i0, i1).some((w, j) => words[i0 + j + 1].start - w.end > TAKE_PAUSE)
      if (score >= MATCH_MIN && dense >= 0.5 && i1 - i0 + 1 <= L + TAKE_EXTRA && !paused) cands.push({ line: l.id, i0, i1, score })
    }
    // Overlapping matches of one line are one take, kept at its best.
    const takes: Cand[] = []
    for (const c of [...cands].sort((a, b) => b.score - a.score || a.i0 - b.i0)) if (!takes.some((t) => c.i0 <= t.i1 && c.i1 >= t.i0)) takes.push(c)
    const best = takes.length ? takes[0].score : 0
    all.push(...takes.filter((t) => t.score >= best - ALT_WITHIN))
  }
  // Two lines on the same words: the better match keeps them.
  const kept: Cand[] = []
  for (const c of [...all].sort((a, b) => b.score - a.score || (b.i1 - b.i0) - (a.i1 - a.i0))) if (!kept.some((k) => c.i0 <= k.i1 && c.i1 >= k.i0)) kept.push(c)
  kept.sort((a, b) => a.i0 - b.i0)
  const r = (x: number) => Math.round(x * 1000) / 1000
  const out: TableLine[] = lines.map((l) => {
    const mine = kept.filter((k) => k.line === l.id)
    const takes: LineTake[] = mine.map((k) => {
      const ws = words.slice(k.i0, k.i1 + 1)
      const prev = kept[kept.indexOf(k) - 1], next = kept[kept.indexOf(k) + 1]
      const lo = prev ? words[prev.i1].end + 0.02 : 0, hi = next ? words[next.i0].start - 0.02 : duration
      return { start: r(Math.max(lo, ws[0].start - WORD_PAD_BEFORE)), end: r(Math.min(hi, ws[ws.length - 1].end + WORD_PAD_AFTER)), score: Math.round(k.score * 100) / 100, said: ws.map((w) => w.text).join(' '), words: ws, edges: 'transcript' as const, silences: [] }
    })
    // The last good take first; the others are alternates.
    const pick = takes.length ? takes.length - 1 : 0
    return { id: l.id, kind: l.kind, part: l.part, sheet: l.say, takes, pick, differs: takes.length > 0 && flat(takes[pick].said) !== flat(l.say) }
  })
  return { lines: out, missing: out.filter((l) => !l.takes.length).map((l) => l.id) }
}

/** What the video server is asked to measure: every take, with its
 *  neighbours' times so no edge reaches into another line. Pure. */
export function edgeAsk(lines: TableLine[]): Array<{ id: string; start: number; end: number; prevEnd?: number; nextStart?: number }> {
  const flatTakes = lines.flatMap((l) => l.takes.map((t, k) => ({ id: `${l.id}.${k}`, start: t.words[0]?.start ?? t.start, end: t.words[t.words.length - 1]?.end ?? t.end })))
    .sort((a, b) => a.start - b.start)
  return flatTakes.map((t, i) => ({ ...t, ...(i > 0 ? { prevEnd: flatTakes[i - 1].end } : {}), ...(i + 1 < flatTakes.length ? { nextStart: flatTakes[i + 1].start } : {}) }))
}

/** The server's measured edges put on the takes. A take it did not measure
 *  keeps the padded word edges, said as such. Pure. */
export function withEdges(lines: TableLine[], measured: Array<{ id: string; start: number; end: number; edges?: string; silences?: unknown }>): TableLine[] {
  const by = new Map(measured.map((m) => [m.id, m]))
  return lines.map((l) => ({
    ...l,
    takes: l.takes.map((t, k) => {
      const m = by.get(`${l.id}.${k}`)
      if (!m || !Number.isFinite(m.start) || !Number.isFinite(m.end) || m.end <= m.start) return t
      const sil = (Array.isArray(m.silences) ? m.silences : []).filter((x): x is [number, number] => Array.isArray(x) && x.length === 2 && x.every(Number.isFinite))
      return { ...t, start: m.start, end: m.end, edges: m.edges === 'waveform' ? 'waveform' as const : 'transcript' as const, silences: sil }
    }),
  }))
}

/** One piece of a video's voice: a take of a line, and the silence after it. */
export interface Piece { line: string; take: number; start: number; end: number; gap: number }

/** One planned video's voice laid out from the table: the hook, the body's
 *  lines in order, the CTA, with the method's gaps. Video `k` of the plan uses
 *  take k of a line said well more than once, so videos differ. `skip` names
 *  lines left out (a claim cut). Pure. */
export function mixPieces(mix: Mix, table: LineTable, k = 0, skip: string[] = []): { pieces: Piece[]; missing: string[] } {
  const want = [mix.hook, ...table.lines.filter((l) => l.part === mix.body && !skip.includes(l.id)).map((l) => l.id), ...(mix.cta ? [mix.cta] : [])]
  const pieces: Piece[] = []
  const missing: string[] = []
  for (const id of want) {
    const l = table.lines.find((x) => x.id === id)
    if (!l || !l.takes.length) { missing.push(id); continue }
    const take = l.takes.length > 1 ? (l.pick + k) % l.takes.length : l.pick
    const t = l.takes[take]
    pieces.push({ line: id, take, start: t.start, end: t.end, gap: 0 })
  }
  return { pieces: regap(pieces, table), missing }
}

/** The method's gaps put on the pieces: after the hook, between body lines,
 *  before the CTA, none after the last. Pure. */
export function regap(pieces: Piece[], table: LineTable): Piece[] {
  const kind = (id: string) => table.lines.find((x) => x.id === id)?.kind
  return pieces.map((p, i) => {
    const next = pieces[i + 1]
    return { ...p, gap: !next ? 0 : kind(p.line) === 'hook' ? GAP_AFTER_HOOK : kind(next.line) === 'cta' ? GAP_BEFORE_CTA : GAP_BODY }
  })
}

/** The video's captions: each take's words moved onto the joined voice.
 *  `offsets` is where the server put each piece. Pure. */
export function mixWords(pieces: Piece[], table: LineTable, offsets: number[]): HeardWord[] {
  const out: HeardWord[] = []
  pieces.forEach((p, i) => {
    const t = table.lines.find((l) => l.id === p.line)?.takes[p.take]
    const at = offsets[i] ?? 0
    const len = p.end - p.start
    for (const w of t?.words ?? []) {
      const s = Math.max(0, w.start - p.start), e = Math.min(len, w.end - p.start)
      if (e > s) out.push({ start: Math.round((s + at) * 1000) / 1000, end: Math.round((e + at) * 1000) / 1000, text: w.text })
    }
  })
  return out
}

/** THE CAPTION GATE: every piece has its words, every word a time from the
 *  transcript inside its piece, none guessed into a gap. Pure. */
export function captionGate(pieces: Piece[], table: LineTable, offsets: number[], words: HeardWord[]): { ok: boolean; why: string } {
  for (const [i, p] of pieces.entries()) {
    const t = table.lines.find((l) => l.id === p.line)?.takes[p.take]
    // The take's words this piece keeps (a claim cut keeps fewer).
    const kept = (t?.words ?? []).filter((w) => w.end > p.start + 0.001 && w.start < p.end - 0.001)
    if (!kept.length) return { ok: false, why: `${p.line} has no words to caption.` }
    const from = offsets[i] ?? 0, to = from + (p.end - p.start)
    const mine = words.filter((w) => w.start >= from - 0.001 && w.end <= to + 0.001)
    if (mine.length < kept.length) return { ok: false, why: `${p.line}: ${kept.length - mine.length} of its words fall outside its take.` }
  }
  return { ok: true, why: '' }
}

/** THE SECOND LISTEN (Seb's method, step 4: "When a word is uncertain,
 *  transcribe just that snippet again"): the lines whose words came out
 *  different from the sheet, up to `max`, each take's own stretch. Pure. */
export function relistenAsk(lines: TableLine[], hint: string, max = 6): Array<{ id: string; start: number; end: number; prompt: string }> {
  // The hint is the brand and the product, never the sheet's line: a hint of
  // the line could make the second listen hear the sheet instead of the voice.
  return lines.filter((l) => l.differs && l.takes.length).slice(0, max).map((l) => ({ id: `${l.id}.${l.pick}`, start: l.takes[l.pick].start, end: l.takes[l.pick].end, prompt: hint }))
}

/** The snippet heard again, put on the take when it is closer to what was
 *  said on the sheet: still the voice's own words, only heard better. Its
 *  words are moved back onto the recording's time. Pure. */
export function withRelisten(lines: TableLine[], heard: Array<{ id: string; start: number; words: HeardWord[] }>): { lines: TableLine[]; fixed: string[] } {
  const fixed: string[] = []
  const score = (said: string, sheet: string) => {
    const a = tokensOf(said), b = tokensOf(sheet)
    if (!a.length || !b.length) return 0
    return align(b, a).m / Math.max(a.length, b.length)
  }
  const out = lines.map((l) => {
    const h = heard.find((x) => x.id === `${l.id}.${l.pick}`)
    if (!h || !h.words.length) return l
    const t = l.takes[l.pick]
    const words = h.words.map((w) => ({ start: Math.round((w.start + h.start) * 1000) / 1000, end: Math.round((w.end + h.start) * 1000) / 1000, text: w.text })).filter((w) => w.end <= t.end + 0.05 && w.start >= t.start - 0.05)
    const said = words.map((w) => w.text).join(' ')
    if (!words.length || score(said, l.sheet) <= score(t.said, l.sheet)) return l
    fixed.push(l.id)
    const takes = l.takes.map((x, k) => (k === l.pick ? { ...x, words, said } : x))
    return { ...l, takes, differs: flat(said) !== flat(l.sheet) }
  })
  return { lines: out, fixed }
}

/** A kept table, read safely. Pure. */
export function readTable(raw: unknown): LineTable | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as LineTable
  if (typeof o.url !== 'string' || !Array.isArray(o.lines)) return null
  return o
}

/** The table in words. Pure. */
export function tableWords(t: LineTable): string {
  const found = t.lines.filter((l) => l.takes.length)
  const alts = found.filter((l) => l.takes.length > 1)
  const diff = found.filter((l) => l.differs)
  return [
    `Found ${found.length} of the sheet's ${t.lines.length} lines${alts.length ? `, ${alts.length} said well more than once (${alts.map((l) => l.id).join(', ')}): different videos use different takes` : ''}.`,
    t.missing.length ? `Not heard: ${t.missing.join(', ')}. A video that needs ${t.missing.length === 1 ? 'it' : 'one of them'} waits until you record it.` : '',
    diff.length ? `Said differently from the sheet: ${diff.map((l) => l.id).join(', ')}. The captions follow what you said.` : '',
    t.edges === 'waveform' ? 'Every edge measured on the sound itself.' : 'The edges come from the words this time, with a little room either side: the video server could not measure them.',
  ].filter(Boolean).join(' ')
}
