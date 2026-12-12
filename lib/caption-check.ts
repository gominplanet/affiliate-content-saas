// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
/**
 * THE CAPTIONS AGAINST THE FINISHED VIDEO'S OWN SOUND (Seb's method, spec
 * 3.3 and 5.5 step 7: "re-transcribe the finished render and diff it against
 * the captions").
 *
 * The captions a video is made with come from each take's transcript, moved
 * onto the finished video's clock (lib/review-edit outputWords, lib/studio-
 * clips joinWords). That is the plan. What the viewer hears is the finished
 * file. When the two disagree, something went wrong between them: a word cut
 * off where two clips meet, a restart kept in, a stretch of speech with no
 * caption, or captions that drift ahead of or behind the voice.
 *
 * So once a captioned video is made, its sound is written down again (one
 * Whisper listen) and compared here, word by word. Pure: no I/O.
 *
 * Whisper is not perfect, and the finished file has music under the voice,
 * so small differences are expected: a filler word dropped, "okay" written
 * "OK". Those are never called a problem. What is called one is a word that
 * carries meaning, or one at a cut, where clipping actually happens.
 */

export interface CapWord { text: string; start: number; end: number }

/** The caption words kept on the video's row when it is sent to be made:
 *  [text, start, end] each, the cuts on the finished clock, and its length. */
export interface CaptionWordsKept { words: Array<[string, number, number]>; cuts: number[]; seconds: number }

export interface CaptionMiss { at: number; text: string; cut?: boolean }
export interface CaptionDiff { at: number; captions: string; heard: string; counts: boolean }
export interface CaptionDrift { from: number; by: number }

export interface CaptionCompare {
  state: 'pass' | 'warn'
  captioned: number
  heard: number
  matched: number
  /** Captioned, but not heard where it shows. */
  unheard: CaptionMiss[]
  /** Said twice in a row: a restart kept, or the same words at the end of one clip and the start of the next. */
  doubled: CaptionMiss[]
  /** Said, with no caption. */
  uncaptioned: CaptionMiss[]
  /** Where the captions run early or late against the voice (by > 0: they show before the words are said). */
  drift: CaptionDrift[]
  /** Where the captions and the sound say different things. Only `counts` ones are called a problem. */
  differs: CaptionDiff[]
}

/** What is kept on the row: the comparison, or why it could not be made. */
export type CaptionCheck = { url: string; at: string; tries?: number } & (
  | ({ state: 'pass' | 'warn' } & CaptionCompare)
  | { state: 'checking' }
  | { state: 'missed'; missed: string }
)

export const CAPTION_WORDS_MAX = 2500
export const CAPTION_TRIES = 3
/** A check started this long ago and never finished is started again. */
export const CAPTION_CHECKING_STALE_MS = 10 * 60_000

const r2 = (n: number) => Math.round(n * 100) / 100

/** The caption words in the small form kept on the row. */
export function keepCaptionWords(words: CapWord[], o: { cuts?: number[]; seconds: number }): CaptionWordsKept | undefined {
  const w = words.filter((x) => x && typeof x.text === 'string' && x.text.trim() && Number.isFinite(x.start) && Number.isFinite(x.end)).slice(0, CAPTION_WORDS_MAX)
  if (!w.length) return undefined
  return {
    words: w.map((x) => [x.text.trim().slice(0, 60), r2(x.start), r2(Math.max(x.start, x.end))]),
    cuts: (o.cuts ?? []).filter((c) => Number.isFinite(c) && c > 0 && c < o.seconds).map(r2),
    seconds: r2(o.seconds),
  }
}

/** The kept caption words read back, or null when there are none (or they are not in the kept form). */
export function readCaptionWords(x: unknown): { words: CapWord[]; cuts: number[]; seconds: number } | null {
  if (!x || typeof x !== 'object') return null
  const k = x as Partial<CaptionWordsKept>
  if (!Array.isArray(k.words)) return null
  const words: CapWord[] = []
  for (const t of k.words.slice(0, CAPTION_WORDS_MAX)) {
    if (!Array.isArray(t) || typeof t[0] !== 'string') continue
    const start = Number(t[1]); const end = Number(t[2])
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue
    words.push({ text: t[0], start, end: Math.max(start, end) })
  }
  if (!words.length) return null
  const seconds = Number(k.seconds)
  return { words, cuts: Array.isArray(k.cuts) ? k.cuts.map(Number).filter((c) => Number.isFinite(c)) : [], seconds: Number.isFinite(seconds) ? seconds : words[words.length - 1].end }
}

/** Where a video's pieces meet on the finished clock: the end of each piece but the last. */
export function cutsOf(lengths: number[]): number[] {
  const out: number[] = []
  let t = 0
  for (let i = 0; i < lengths.length - 1; i++) { t += Math.max(0, lengths[i]); out.push(r2(t)) }
  return out
}

/** The same for kept segments of a take ([from, to] on the take's clock). */
export function segmentCuts(segments: Array<[number, number]>): number[] {
  return cutsOf(segments.map(([a, b]) => b > a ? b - a : 0))
}

// Words whose loss changes nothing a viewer reads: never called a problem on their own.
const FILLER = new Set(('uh um umm uhm uhh ah ahh oh er erm hmm mm mhm hm like so and the a an i to of it is in on you that this its im ive id '
  + 'yeah yes okay well just but or for with my your we be was are at as me do dont go get got its thats theres there here').split(' '))

const NUMBER: Record<string, string> = {
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10',
  eleven: '11', twelve: '12', fifteen: '15', twenty: '20', thirty: '30', forty: '40', fifty: '50', hundred: '100', ok: 'okay',
}

/** A word as it is compared: lower case, no accents, letters and digits only, numbers as digits. */
export function normWord(t: string): string {
  const s = String(t || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]/g, '')
  return NUMBER[s] ?? s
}

interface Tok { n: string; raw: string; start: number; end: number; w: number }

/** Each word split into the tokens it is written with ("skin-care" is two), each on the word's time. */
function tokens(words: CapWord[]): Tok[] {
  const out: Tok[] = []
  words.forEach((w, wi) => {
    const parts = String(w.text || '').split(/[\s\-‐-―/]+/).filter(Boolean)
    const n = parts.length || 1
    const span = Math.max(0, w.end - w.start)
    parts.forEach((p, k) => {
      const norm = normWord(p)
      if (!norm) return
      out.push({ n: norm, raw: p.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''), start: w.start + (span * k) / n, end: w.start + (span * (k + 1)) / n, w: wi })
    })
  })
  return out
}

const isContent = (t: Tok) => !FILLER.has(t.n) && t.n.length >= 3
const contentOf = (ts: Tok[]) => ts.filter(isContent).length

/** How alike two strings are, 0 to 1 (edit distance over the longer). */
function alike(a: string, b: string): number {
  if (a === b) return 1
  if (!a || !b) return 0
  const m = a.length; const n = b.length
  let prev = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return 1 - prev[n] / Math.max(m, n)
}

/** Two tokens are the same word said: the same letters, or one a short form of the other ("gonna", "going"). */
function same(a: Tok, b: Tok): boolean {
  if (a.n === b.n) return true
  if (a.n.length >= 4 && b.n.length >= 4 && (a.n.startsWith(b.n) || b.n.startsWith(a.n))) return true
  return a.n.length >= 6 && b.n.length >= 6 && alike(a.n, b.n) >= 0.8
}

/** How far apart a caption and the sound may be and still be the same word. */
const MATCH_WINDOW = 1.5
/** How near a cut a missing word must be to be called cut off there. */
const NEAR_CUT = 0.6
/** Captions this far off the voice, on a stretch, are said. */
const DRIFT_SAID = 0.35
const MAX_TOKENS = 1500

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)); const h = Math.floor(s.length / 2); return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2 }
const textOf = (ts: Tok[]) => ts.map((t) => t.raw || t.n).join(' ')

/** Runs of consecutive indexes. */
function runs(idx: number[]): number[][] {
  const out: number[][] = []
  for (const i of idx) {
    const last = out[out.length - 1]
    if (last && last[last.length - 1] === i - 1) last.push(i)
    else out.push([i])
  }
  return out
}

/**
 * The captions a video was made with, against what its finished file says.
 * cuts: where its pieces meet, on the finished clock.
 */
export function compareCaptions(captions: CapWord[], heard: CapWord[], o: { cuts?: number[] } = {}): CaptionCompare {
  const C = tokens(captions).slice(0, MAX_TOKENS)
  const H = tokens(heard).slice(0, MAX_TOKENS)
  const cuts = (o.cuts ?? []).filter((c) => Number.isFinite(c))
  const nearCut = (a: number, b: number) => cuts.some((c) => c >= a - NEAR_CUT && c <= b + NEAR_CUT)
  const base = { captioned: C.length, heard: H.length }

  // Nothing heard at all, with captions on screen: the loudest problem there is.
  if (!H.length) {
    return { state: C.length ? 'warn' : 'pass', ...base, matched: 0, unheard: C.length ? [{ at: r2(C[0].start), text: `all ${C.length} captioned words` }] : [], doubled: [], uncaptioned: [], drift: [], differs: [] }
  }

  // THE LONGEST RUN OF THE SAME WORDS IN THE SAME ORDER, each pair near in time.
  const n = C.length; const m = H.length
  const W = m + 1
  const L = new Uint16Array((n + 1) * W)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const ok = Math.abs(C[i].start - H[j].start) <= MATCH_WINDOW && same(C[i], H[j])
      L[i * W + j] = ok ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1])
    }
  }
  const pairs: Array<[number, number]> = []
  const cHit = new Uint8Array(n); const hHit = new Uint8Array(m)
  for (let i = 0, j = 0; i < n && j < m;) {
    const ok = Math.abs(C[i].start - H[j].start) <= MATCH_WINDOW && same(C[i], H[j])
    if (ok && L[i * W + j] === L[(i + 1) * W + j + 1] + 1) { pairs.push([i, j]); cHit[i] = 1; hHit[j] = 1; i++; j++ }
    else if (L[(i + 1) * W + j] >= L[i * W + j + 1]) i++
    else j++
  }

  // WHAT IS LEFT ON EACH SIDE, in runs, set against each other by time.
  const cRuns = runs(C.map((_, i) => i).filter((i) => !cHit[i])).map((r) => r.map((i) => C[i]))
  const hRuns = runs(H.map((_, j) => j).filter((j) => !hHit[j])).map((r) => r.map((j) => H[j]))
  const hUsed = new Set<number>()
  const unheard: CaptionMiss[] = []
  const differs: CaptionDiff[] = []
  const far: CaptionDrift[] = []
  for (const cr of cRuns) {
    const a = cr[0].start; const b = cr[cr.length - 1].end
    const over = hRuns.map((hr, k) => ({ hr, k })).filter(({ hr }) => hr[0].start <= b + 0.4 && hr[hr.length - 1].end >= a - 0.4)
    const cut = nearCut(a, b)
    if (!over.length) {
      // Said nowhere near where it shows: cut off, or never in the finished sound.
      if (contentOf(cr) >= 2 || (contentOf(cr) >= 1 && cut)) unheard.push({ at: r2(a), text: textOf(cr), ...(cut ? { cut: true } : {}) })
      continue
    }
    over.forEach(({ k }) => hUsed.add(k))
    const hr = over.flatMap(({ hr }) => hr)
    // The same words, too far from their captions to be paired: the captions
    // are that far off the voice here (beyond what a pair may be apart).
    const gap = hr[0].start - cr[0].start
    if (alike(cr.map((t) => t.n).join(''), hr.map((t) => t.n).join('')) >= 0.7) {
      if (Math.abs(gap) > 1 && contentOf(cr) >= 2) far.push({ from: r2(a), by: r2(gap) })
      // Otherwise the same said, written another way ("skincare" and "skin care"): nothing to say.
      continue
    }
    const counts = contentOf(cr) >= 2 && contentOf(hr) >= 2
    if (counts || contentOf(cr) >= 1) differs.push({ at: r2(a), captions: textOf(cr), heard: textOf(hr), counts })
  }
  const uncaptioned: CaptionMiss[] = []
  hRuns.forEach((hr, k) => {
    if (hUsed.has(k)) return
    const cut = nearCut(hr[0].start, hr[hr.length - 1].end)
    if (contentOf(hr) >= 2 || (contentOf(hr) >= 1 && cut)) uncaptioned.push({ at: r2(hr[0].start), text: textOf(hr), ...(cut ? { cut: true } : {}) })
  })

  // SAID TWICE IN A ROW: a restart kept, or a clip's last words again at the next clip's start.
  const doubled: CaptionMiss[] = []
  for (let i = 0; i < m; i++) {
    for (let len = 5; len >= 1; len--) {
      if (i + 2 * len > m) continue
      let rep = true
      for (let k = 0; k < len; k++) if (H[i + k].n !== H[i + len + k].n) { rep = false; break }
      if (!rep) continue
      const first = H.slice(i, i + len)
      if (H[i + 2 * len - 1].end - H[i].start > len * 2.5 + 1) continue
      // The cut falls between the two times it is said.
      const atCut = cuts.some((c) => c >= H[i + len - 1].start - 0.3 && c <= H[i + len].end + 0.3)
      const c = contentOf(first)
      if ((len >= 2 && c >= 1) || (len === 1 && c === 1 && atCut)) {
        doubled.push({ at: r2(H[i].start), text: textOf(first), ...(atCut ? { cut: true } : {}) })
        i += 2 * len - 1
        break
      }
    }
  }

  // EARLY OR LATE: on each stretch between cuts, how far the voice is from its captions.
  const edges = [0, ...cuts, Infinity]
  const drift: CaptionDrift[] = []
  for (let s = 0; s < edges.length - 1; s++) {
    const off = pairs.filter(([i]) => C[i].start >= edges[s] && C[i].start < edges[s + 1]).map(([i, j]) => H[j].start - C[i].start)
    if (off.length < 4) continue
    const by = median(off)
    if (Math.abs(by) >= DRIFT_SAID) drift.push({ from: r2(edges[s]), by: r2(by) })
  }
  for (const f of far) if (!drift.some((d) => Math.abs(d.from - f.from) < 1)) drift.push(f)
  drift.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))

  const problems = unheard.length + doubled.length + uncaptioned.length + drift.length + differs.filter((d) => d.counts).length
  return { state: problems ? 'warn' : 'pass', ...base, matched: pairs.length, unheard, doubled, uncaptioned, drift, differs }
}

const clockAt = (s: number) => { const t = Math.max(0, Math.round(s)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}` }
const q = (s: string) => `“${s.length > 48 ? `${s.slice(0, 46).trim()}…` : s}”`

/** How long after a make a check is still looked for (captionChecksDue). */
export const CAPTION_CHECK_WINDOW_MS = 6 * 3600_000

const WAITING = 'Checking the captions against the finished video’s sound.'

/** What the card says about the check, from what it found. tone: 'ok' it
 *  matches, 'warn' something to look at, 'missed' it could not be checked,
 *  'wait' it is being checked. Null when the video has no captions to check,
 *  or was made before checks and never had one. A check that started and
 *  never finished is said as that once it is plainly not running. */
export function captionCheckWords(c: CaptionCheck | null | undefined, o: { captioned: boolean; madeAt?: string | null; nowMs?: number }): { tone: 'ok' | 'warn' | 'missed' | 'wait'; text: string } | null {
  const nowMs = o.nowMs ?? Date.now()
  const made = o.madeAt ? Date.parse(o.madeAt) : NaN
  if (!c) return o.captioned && (!Number.isFinite(made) || nowMs - made < CAPTION_CHECK_WINDOW_MS) ? { tone: 'wait', text: WAITING } : null
  if (c.state === 'checking') {
    const gone = nowMs - Date.parse(c.at) > CAPTION_CHECKING_STALE_MS && (c.tries ?? 1) >= CAPTION_TRIES
    return gone || nowMs - Date.parse(c.at) > CAPTION_CHECK_WINDOW_MS
      ? { tone: 'missed', text: 'The captions could not be checked against the finished video’s sound: the check started and did not finish.' }
      : { tone: 'wait', text: WAITING }
  }
  if (c.state === 'missed') return { tone: 'missed', text: `The captions could not be checked against the finished video’s sound: ${c.missed}.` }
  const pct = c.captioned ? Math.round((c.matched / c.captioned) * 100) : 0
  if (c.state === 'pass') return { tone: 'ok', text: `Captions checked against the finished video’s sound: they match what is said (${pct}% of ${c.captioned} words heard where they show).` }
  if (!c.heard && c.captioned) return { tone: 'warn', text: `Captions checked against the finished video’s sound: MVP heard no words in it, though it has ${c.captioned} captioned words. Play it with the sound on before you send it.` }
  const said: string[] = [
    ...c.unheard.map((x) => ({ at: x.at, t: `${q(x.text)} shows at ${clockAt(x.at)} but is not heard${x.cut ? ' (cut off where two pieces meet)' : ''}` })),
    ...c.doubled.map((x) => ({ at: x.at, t: `${q(x.text)} is said twice at ${clockAt(x.at)}${x.cut ? ', once each side of a cut' : ''}` })),
    ...c.uncaptioned.map((x) => ({ at: x.at, t: `${q(x.text)} is said at ${clockAt(x.at)} with no caption` })),
    ...c.differs.filter((x) => x.counts).map((x) => ({ at: x.at, t: `at ${clockAt(x.at)} the captions say ${q(x.captions)} but MVP heard ${q(x.heard)}` })),
    ...c.drift.map((x) => ({ at: x.from, t: `from ${clockAt(x.from)} the captions show ${Math.abs(x.by).toFixed(1)}s ${x.by > 0 ? 'before' : 'after'} the words are said` })),
  ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).map((x) => x.t)
  const shown = said.slice(0, 4)
  const more = said.length > shown.length ? `, and ${said.length - shown.length} more` : ''
  return { tone: 'warn', text: `Captions checked against the finished video’s sound: ${shown.join('; ')}${more}. Watch those moments before you send it.` }
}

/** Whether a video needs its captions checked now: captioned, made, and not
 *  yet checked on this file (or a check that could not run, with tries left,
 *  or one that started and never finished). */
export function captionCheckDue(check: CaptionCheck | null | undefined, url: string, nowMs: number): boolean {
  if (!url) return false
  if (!check || check.url !== url) return true
  if (check.state === 'checking') return (check.tries ?? 1) < CAPTION_TRIES && nowMs - Date.parse(check.at) > CAPTION_CHECKING_STALE_MS
  if (check.state === 'missed') return (check.tries ?? 1) < CAPTION_TRIES && nowMs - Date.parse(check.at) > 2 * 60_000
  return false
}
