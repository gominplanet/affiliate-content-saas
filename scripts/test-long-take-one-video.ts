// ONE LONG TAKE AS ONE VIDEO (Seb, 2026-12-12: "yes go ahead and build it"):
// the hook, body and CTA cut from one long take joined back and edited as one
// clip, the best try of each line kept whole, cut only between lines, every
// other face shot punched in, and B-roll under whole lines (lib/review-edit
// LINE_PACE, lib/studio-clips LongTake, Labs long_take).
import { readFileSync } from 'node:fs'
import {
  lineSegments, wholeLineCuts, lineInserts, punchHolds, longTakeMarks, longTakeWords, holdsWords, keptLineCount, outputAtOrAfter, jumpsOf,
  keepSegments, renderSpec, editLength, linesOf, PACE, LINE_PACE, FACE_MIN, cleanSettings, type Word, type Line, type Cut, type Shot, type Plan,
} from '../lib/review-edit'
import { longTakeCombos, longTakeLabel, longTakeOf, joinHeard, takeSpans, brollUnion } from '../lib/studio-clips'

const fails: string[] = []
let n = 0
function check(name: string, ok: boolean, detail?: unknown) {
  n++
  if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`)
}
const near = (a: number, b: number, e = 0.02) => Math.abs(a - b) <= e

// A long take: the hook said twice (the first try cut), a pause inside the kept hook, the body right after it,
// a second body line after a long pause, and the CTA.
const W: Word[] = [
  { start: 0.5, end: 0.9, text: 'hey' }, { start: 0.95, end: 1.3, text: 'pet' }, { start: 1.35, end: 1.7, text: 'owners' },
  { start: 3.0, end: 3.3, text: 'hey' }, { start: 3.35, end: 3.7, text: 'pet' }, { start: 4.3, end: 4.6, text: 'owners' }, { start: 4.65, end: 4.9, text: 'look' },
  { start: 5.2, end: 5.5, text: 'these' }, { start: 5.55, end: 6.0, text: 'gloves' }, { start: 6.05, end: 6.5, text: 'work' },
  { start: 7.4, end: 7.8, text: 'slide' }, { start: 7.85, end: 8.0, text: 'it' }, { start: 8.05, end: 8.4, text: 'on' },
  { start: 9.5, end: 9.9, text: 'grab' }, { start: 9.95, end: 10.3, text: 'them' }, { start: 10.35, end: 10.8, text: 'now' },
]
const line = (i: number, w0: number, w1: number): Line => ({ i, start: W[w0].start, end: W[w1].end, text: W.slice(w0, w1 + 1).map((w) => w.text).join(' '), w0, w1 })
const L: Line[] = [line(0, 0, 2), line(1, 3, 6), line(2, 7, 9), line(3, 10, 12), line(4, 13, 15)]
const CUTS: Cut[] = [{ from: 0, to: 0, kind: 'restart', why: 'said again' }]

// ── Cut only between lines ───────────────────────────────────────────────────
const segs = lineSegments(W, L, CUTS, 12)
check('long take: the earlier try is cut, and the rest is three shots', segs.length === 3, segs)
check('long take: the kept hook starts 0.12 s before its first word, never in the cut try', near(segs[0][0], 2.867), segs[0])
check('long take: a 0.6 s pause inside a line is kept, and the body right after the hook stays in the same shot', near(segs[0][1], 6.7), segs[0])
check('long take: a 0.9 s pause between two lines is a cut, the next line kept whole with its room', near(segs[1][0], 7.267) && near(segs[1][1], 8.6), segs[1])
check('long take: the last line keeps its tail', near(segs[2][0], 9.367) && near(segs[2][1], 11.3), segs[2])
const old = keepSegments(W, L, CUTS, 12, PACE.trybe, [], { tidy: true })
check('long take: fewer cuts than the old way, which cut inside the hook', old.length > segs.length, { old: old.length, now: segs.length })
// A quiet stretch the sound shows inside a kept line: only a long one goes.
check('long take: a 0.6 s quiet stretch inside a line stays', lineSegments(W, L, CUTS, 12, [[3.7, 4.3]]).length === 3)
// THE TRANSCRIPT'S LINES split at any pause over 0.4 s (linesOf): a pause inside a sentence is still not a cut;
// a pause after a sentence ends is, from 0.45 s.
const S: Word[] = [
  { start: 1, end: 1.3, text: 'These' }, { start: 1.35, end: 1.7, text: 'gloves' }, { start: 2.3, end: 2.6, text: 'really' }, { start: 2.65, end: 3, text: 'work.' },
  { start: 3.5, end: 3.8, text: 'Slide' }, { start: 3.85, end: 4.2, text: 'it' }, { start: 4.25, end: 4.6, text: 'on.' },
]
const SL = linesOf(S)
check('sentences: the transcript splits "these gloves | really work." at the pause', SL.length === 3, SL.map((l) => l.text))
const ss = lineSegments(S, SL, [], 6)
check('sentences: the 0.6 s pause inside the sentence stays, the 0.5 s pause after "work." is a cut', ss.length === 2 && near(ss[0][1], 3.2) && near(ss[1][0], 3.367), ss)
check('sentences: B-roll on the first half of a sentence runs to its end', (() => { const x = lineInserts([{ shot: 1, line: 0, why: '' }], [{ n: 1, start: 0, end: 9, what: '' }], SL, ss); return x.length === 1 && x[0].at === 0 && near(x[0].at + x[0].len, 2.2 + 0.15, 0.05) })(), lineInserts([{ shot: 1, line: 0, why: '' }], [{ n: 1, start: 0, end: 9, what: '' }], SL, ss))
check('long take: a 1.5 s quiet stretch inside a line is taken out', lineSegments(W.map((w, k) => (k >= 5 ? { ...w, start: w.start + 0.9, end: w.end + 0.9 } : w)), L, CUTS, 13, [[3.7, 5.2]]).length === 4)

// ── Never cut inside a kept line ─────────────────────────────────────────────
const mid: Cut = { from: 1, to: 1, kind: 'restart', why: 'um', words: [4, 4] }
const head: Cut = { from: 1, to: 1, kind: 'restart', why: 'false start', words: [3, 4] }
const tail: Cut = { from: 1, to: 1, kind: 'restart', why: 'trailing', words: [6, 6] }
const kept = wholeLineCuts([...CUTS, mid, head, tail], L)
check('long take: a word cut from the middle of a kept line is put back', !kept.includes(mid), kept)
check('long take: a false start at the start of a line, and words at its end, stay cut', kept.includes(head) && kept.includes(tail) && kept.includes(CUTS[0]))
check('long take: lines kept, counted', keptLineCount(L, CUTS) === 4 && keptLineCount(L, [...CUTS, { from: 3, to: 3, kind: 'repeat', why: '' }]) === 3)

// ── B-roll under whole lines, on the cuts ────────────────────────────────────
const shots: Shot[] = [{ n: 1, start: 0, end: 10, what: 'glove on a paw' }, { n: 2, start: 0, end: 2, what: 'dirty glove held up' }]
const ins = lineInserts([{ shot: 1, line: 3, why: '' }, { shot: 2, line: 2, why: '' }], shots, L, segs)
const jumps = jumpsOf(segs)
check('long take B-roll: two moments, in order', ins.length === 2 && ins[0].at < ins[1].at, ins)
check('long take B-roll: a line after a cut gets its shot exactly on the cut', ins.some((x) => near(x.at, jumps[0], 0.001)), { ins, jumps })
check('long take B-roll: the body line runs on to meet the next moment, so no face flashes between them', near(ins[0].at + ins[0].len, ins[1].at, 0.04), ins)
check('long take B-roll: a moment is never longer than its shot has footage', ins.every((x) => x.len <= 10 + 0.001) && ins[0].from + ins[0].len <= 2 + 0.001, ins)
// The second moment would end a frame or so before the next cut: it runs on to the cut instead.
check('long take B-roll: never a split second of face before a cut', ins.every((x) => { const end = x.at + x.len; return !jumps.some((c) => c > end + 0.001 && c - end < FACE_MIN) }), { ins, jumps })
const opening = lineInserts([{ shot: 1, line: 1, why: '' }], shots, L, segs)
check('long take B-roll: the first line may open the video on its shot', opening.length === 1 && opening[0].at === 0, opening)
check('long take B-roll: a moment on a cut line is not placed', lineInserts([{ shot: 1, line: 0, why: '' }], shots, L, segs).length === 0)
check('long take B-roll: a moment left off stays off', lineInserts([{ shot: 1, line: 3, why: '', off: true }], shots, L, segs).length === 0)
check('long take B-roll: two moments never overlap', (() => { const x = lineInserts([{ shot: 1, line: 2, why: '' }, { shot: 2, line: 2, why: '' }], shots, L, segs); return x.every((a, i) => i === 0 || a.at >= x[i - 1].at + x[i - 1].len - 0.001) })())

// ── Punch-ins on every other face shot ───────────────────────────────────────
const holds = punchHolds(segs, [])
check('punch-ins: with no B-roll, the second of three face shots is pushed in, the first is not', holds.length === 1 && near(holds[0][0], jumps[0], 0.001) && near(holds[0][1], jumps[1], 0.001), { holds, jumps })
const holdsB = punchHolds(segs, ins)
check('punch-ins: never under B-roll', holdsB.every(([a, b]) => !ins.some((x) => (a + b) / 2 > x.at && (a + b) / 2 < x.at + x.len)), { holdsB, ins })
check('punch-ins: they alternate (no two pushed-in shots side by side with nothing between)', holdsB.every((h, i) => i === 0 || h[0] > holdsB[i - 1][1] + 0.001))

// ── The hook and CTA times in the finished clip ──────────────────────────────
const spans = takeSpans([{ label: 'H1', kind: 'hook' }, { label: 'B1', kind: 'body' }, { label: 'C1', kind: 'cta' }], [5.1, 4.1, 2.8])
check('long take: each part\'s place in the joined take', JSON.stringify(spans.map((x) => [x.start, x.end])) === JSON.stringify([[0, 5.1], [5.1, 9.2], [9.2, 12]]), spans)
const marks = longTakeMarks(spans, segs)
check('long take: the hook ends where the body starts in the finished clip', marks.hookEnd != null && near(marks.hookEnd, 5.1 - 2.867, 0.01), marks)
check('long take: the CTA starts where its part does, at the next kept moment when that was cut', marks.ctaFrom != null && near(marks.ctaFrom, jumps[1], 0.01), { marks, jumps })
check('long take: output time of a cut moment is the next kept one; past the end, none', outputAtOrAfter(segs, 1) === 0 && outputAtOrAfter(segs, 50) === null)

// ── Said on the card from the edit itself ────────────────────────────────────
const said = longTakeWords({ lines: 4, segs, inserts: ins, holds: holdsB, hadBroll: true })
check('the card: lines kept whole, the cuts, the B-roll share, from the edit', /4 lines kept whole, cut only between lines \(2 cuts\)/.test(said) && /B-roll over \d+\.\d of 7\.1 seconds \(\d+%\)/.test(said), said)
check('the card: no B-roll in the set is said as that', /no B-roll in this set/.test(longTakeWords({ lines: 4, segs, inserts: [], holds, hadBroll: false })))
check('the card: B-roll given but none placed is said, not hidden', /no B-roll placed/.test(longTakeWords({ lines: 4, segs, inserts: [], holds, hadBroll: true })))
check('the card: no dashes', !/[–—]| - /.test(said))
check('punch-ins drawn: all drawn says nothing; fewer, or not reported, is said', holdsWords(2, 2) === '' && /1 of the 2/.test(holdsWords(2, 1)) && /did not say/.test(holdsWords(2, undefined)) && holdsWords(0, undefined) === '')

// ── renderSpec ───────────────────────────────────────────────────────────────
const settings = { ...cleanSettings({ kind: 'trybe' }), zooms: true, broll: true }
const plan: Plan = { cuts: CUTS, keys: [1, 3], placements: [{ shot: 1, line: 3, why: '' }], title: '' }
const whole = renderSpec({ words: W, lines: L, plan, shots, duration: 12, settings, hasBroll: true, whole: true })
const before = renderSpec({ words: W, lines: L, plan, shots, duration: 12, settings, hasBroll: true, rules: 2 })
check('renderSpec whole: lines kept whole', whole.segments.length === 3 && before.segments.length > 3, { whole: whole.segments.length, before: before.segments.length })
check('renderSpec whole: punch-ins instead of slow zooms', whole.zooms.length === 0 && whole.holds.length >= 1 && before.holds.length === 0)
check('renderSpec whole: B-roll under its line', whole.inserts.length === 1 && near(whole.inserts[0].at, jumpsOf(whole.segments)[0], 0.001), whole.inserts)
check('renderSpec whole: its length is the edit', near(whole.seconds, editLength(whole.segments), 0.001))

// ── Which videos are one long take ───────────────────────────────────────────
const clips = [
  { label: 'H1', take: 'u/a.mov', voice: false }, { label: 'H2', take: 'u/a.mov', voice: false }, { label: 'B1', take: 'u/a.mov', voice: false }, { label: 'C1', take: 'u/a.mov', voice: false },
  { label: 'H3', take: 'u/b.mov', voice: false }, { label: 'B2', take: null, voice: false }, { label: 'C2', take: 'u/a.mov', voice: true },
]
const long = longTakeCombos(clips, [
  { label: 'v1', parts: ['H1', 'B1', 'C1'] }, { label: 'v2', parts: ['H2', 'B1'] }, { label: 'v3', parts: ['H3', 'B1', 'C1'] },
  { label: 'v4', parts: ['H1', 'B2', 'C1'] }, { label: 'v5', parts: ['H1', 'B1', 'C2'] }, { label: 'v6', parts: ['B1', 'H1'] },
])
check('long take videos: every part from the same take, on camera, hook first', JSON.stringify(long) === JSON.stringify([true, true, false, false, false, false]), long)
check('long take label', longTakeLabel(['H1', 'B1', 'C1']) === 'H1 · B1 · C1')
const lt = longTakeOf(['H1', 'B1', 'C1'], [[{ start: 0.1, end: 0.5, text: 'hey' }], [{ start: 0, end: 0.4, text: 'these' }], null])
check('long take kept: parts and kinds, and each part\'s words', JSON.stringify(lt.parts) === JSON.stringify([{ label: 'H1', kind: 'hook' }, { label: 'B1', kind: 'body' }, { label: 'C1', kind: 'cta' }]) && Array.isArray(lt.heard))
const jh = joinHeard([[{ start: 0.1, end: 0.5, text: 'hey' }], [{ start: 0, end: 0.4, text: 'these' }], [{ start: 0.2, end: 0.6, text: 'grab' }]], [2, 3, 1.5])
check('joined words: each part moved by the parts before it', JSON.stringify(jh) === JSON.stringify([{ start: 0.1, end: 0.5, text: 'hey' }, { start: 2, end: 2.4, text: 'these' }, { start: 5.2, end: 5.6, text: 'grab' }]), jh)
check('joined words: a part with none, a count that does not match, or words past a part, are written down afresh', joinHeard([[{ start: 0, end: 1, text: 'a' }], null], [2, 2]) === null && joinHeard([[{ start: 0, end: 1, text: 'a' }]], [2, 2]) === null && joinHeard([[{ start: 0, end: 4, text: 'a' }]], [2]) === null && joinHeard(undefined, [2]) === null)
const bu = brollUnion([[{ url: 'a' }, { url: 'b' }], [{ url: 'b' }, { url: 'c' }], [{ url: 'd' }]], 3)
check('the long take\'s B-roll: every file its parts had, each once, up to the most', JSON.stringify(bu.map((x) => x.url)) === JSON.stringify(['a', 'b', 'c']), bu)
check('LINE_PACE: 0.12 s before a line and 0.2 s after, as Seb\'s own edit', LINE_PACE.padIn === 0.12 && LINE_PACE.padOut === 0.2)

// ── Wired in ─────────────────────────────────────────────────────────────────
const route = readFileSync('app/api/review-edit/route.ts', 'utf8')
const server = readFileSync('lib/review-edit-server.ts', 'utf8')
const plan_ = readFileSync('lib/review-edit-plan.ts', 'utf8')
const mixer = readFileSync('components/labs/StudioMixer.tsx', 'utf8')
const labs = readFileSync('lib/labs-preview.ts', 'utf8')
const filters = readFileSync('ingest-service/edit-filters.js', 'utf8')
const vserver = readFileSync('ingest-service/server.js', 'utf8')
check('wired: Process makes long takes where the Video Builder is open (Pro and TRYBE MVP Plus)', /builderFeatureOpen\('long_take', g\.tier, g\.trybePlan\)\s*\?\s*longTakeCombos\(/.test(route) && /long_take: 'labs'/.test(labs))
check('wired: a long take video is one clip, its parts joined in order', /studio_parts: longLabel\.has\(i\) \? \[idOf\.get\(longLabel\.get\(i\)!\)\]/.test(route) && /info: \{ counted: true, longTake \}/.test(route))
check('wired: Process says how many were made as one long take', /longTakes: longLabel\.size/.test(route) && /longTakes = d\.longTakes \?\? 0/.test(mixer) && /!!result\.longTakes &&/.test(mixer))
check('wired: the Mixer sends the long take each part came from', /take: path, \.\.\.how/.test(mixer) && /\{ take: clips\[c\.part\]\[c\.i\]\.take \}/.test(mixer))
check('wired: read with its parts\' words joined, never as a quick clip, planned as a long take', /const known = lt \? joinHeard\(lt\.heard, lengths\)/.test(server) && /row\.studio_role === 'clip' && !lt && quickPlanFor/.test(server) && /longTake: !!lt(, idea: ideaOf\(row\.info\))? \}\)/.test(server))
check('wired: the planner gets the long take rules', /\+ \(o\.longTake \? `\\n\$\{LONG_TAKE_RULES\}` : ''\)/.test(plan_))
check('wired: made whole, punch-ins sent, its cuts left hard', /rules: CUT_RULES, whole: makingLong \}\)/.test(server) && /\.\.\.\(spec\.holds\.length \? \{ holds: spec\.holds \} : \{\}\)/.test(server) && /smoothCuts: settings\.smoothCuts !== false && !makingLong/.test(server))
check('wired: put together with its hook and CTA where its parts start', /whole: !!p\.info\?\.longTake && !vo \}\)/.test(server) && (server.match(/hookEnd: hookEndOf\(mine as PartRow\[\], each\)/g) || []).length === 3 && (server.match(/ctaFrom: ctaFromOf\(mine, each\)/g) || []).length === 2)
check('wired: the finished note says what the long take edit did', /\$\{from\}\$\{longNote\}\$\{brollLeft\}/.test(server))
check('wired: the video server draws the punch-ins and reports them', /holds: body\.holds, color/.test(vserver) && /holds: built\.holds\.length/.test(vserver) && /const zoomed = pictureZoom\(zooms, holds\)/.test(filters))

if (fails.length) {
  console.error(`❌ long take as one video: ${fails.length} of ${n} failed`)
  for (const f of fails) console.error(`   ${f}`)
  process.exit(1)
}
console.log(`✅ long take as one video: ${n} checks (lines kept whole, cuts only between lines, B-roll on the cuts under whole lines, no face flashes, punch-ins, the hook and CTA times, the card, Labs)`)
