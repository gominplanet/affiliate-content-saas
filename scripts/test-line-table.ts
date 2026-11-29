// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ONE RECORDING BECOMES A LINE TABLE, EACH PLANNED VIDEO ITS OWN VOICE
// (lib/voice-lines; Seb, 2026-11-28: "i want MVP to work like my claude local
// editor works"). A Kerablend-shaped sheet read once into one recording: a
// fluffed first take of H1 then a good one, H2 said well twice (alternates),
// H4 said differently from the sheet, C2 never said.

import { readFileSync } from 'node:fs'
import { findLineTakes, edgeAsk, withEdges, mixPieces, mixWords, captionGate, readTable, tableWords, GAP_AFTER_HOOK, GAP_BODY, GAP_BEFORE_CTA, type LineTable } from '../lib/voice-lines'
import { renderSpec, DEFAULT_SETTINGS, linesOf } from '../lib/review-edit'
import type { ModularScripts } from '../lib/studio-scripts'
import type { HeardWord } from '../lib/voice-split'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

const S = {
  type: 'voiceover',
  hooks: [
    { id: 'H1', style: '', say: 'Nobody mentions this about thinning hair.', show: '', onScreen: '' },
    { id: 'H2', style: '', say: "Chances are you're overlooking this.", show: '', onScreen: '' },
    { id: 'H3', style: '', say: 'You need to start doing this instead.', show: '', onScreen: '' },
    { id: 'H4', style: '', say: 'Your part gets wider every year.', show: '', onScreen: '' },
  ],
  bodies: [
    { id: 'B1', angle: '', lines: [{ say: 'Watch what happens when you apply this powder right onto your hair.', show: '' }, { say: 'No chemicals, no mess.', show: '' }, { say: 'In seconds, the fibers cling to every strand.', show: '' }, { say: 'It looks fuller instantly.', show: '' }] },
    { id: 'B2', angle: '', lines: [{ say: 'Look at this hairline before you even touch the powder.', show: '' }, { say: 'Now watch the same spot after one tap.', show: '' }, { say: 'The difference shows up instantly.', show: '' }, { say: "Honestly, I'm impressed.", show: '' }] },
  ],
  ctas: [{ id: 'C1', say: 'Tap the link to get yours.', show: '', onScreen: '' }, { id: 'C2', say: 'Order two and save forty percent.', show: '', onScreen: '' }, { id: 'C3', say: 'Grab Kerablend before the deal ends.', show: '', onScreen: '' }],
  broll: [],
} as unknown as ModularScripts

// The recording: each phrase said from `at`, a word every 0.35 s.
const words: HeardWord[] = []
let at = 0.5
const say = (t: string, pause = 1.2) => { for (const w of t.split(' ')) { words.push({ start: Math.round(at * 100) / 100, end: Math.round((at + 0.28) * 100) / 100, text: w }); at += 0.35 } at += pause }
say('Nobody mentions this about uh')
say('Nobody mentions this about thinning hair.')
say("Chances are you're overlooking this.")
say("Chances are you're overlooking this.")
say('You need to start doing this instead.')
say('Your hair gets thinner every year.')
say('Watch what happens when you apply this powder right onto your hair.', 0.6)
say('No chemicals, no mess.', 0.6)
say('In seconds, the fibers cling to every strand.', 0.6)
say('It looks fuller instantly.')
say('Look at this hairline before you even touch the powder.', 0.6)
say('Now watch the same spot after one tap.', 0.6)
say('The difference shows up instantly.', 0.6)
say("Honestly, I'm impressed.")
say('Tap the link to get yours.')
say('Grab Kerablend before the deal ends.')
const duration = at + 1

const found = findLineTakes(words, S, duration)
const L = (id: string) => found.lines.find((l) => l.id === id)!
check('every line of the sheet is in the table, by its own id', found.lines.map((l) => l.id).join() === 'H1,H2,H3,H4,B1a,B1b,B1c,B1d,B2a,B2b,B2c,B2d,C1,C2,C3', found.lines.map((l) => l.id))
check('a line never said is named', found.missing.join() === 'C2' && L('C2').takes.length === 0)
check('a fluffed take is left out; the good take is used', L('H1').takes.length === 1 && L('H1').takes[0].said === 'Nobody mentions this about thinning hair.', L('H1').takes)
check('a line said well twice keeps both: the last first, the other an alternate', L('H2').takes.length === 2 && L('H2').pick === 1 && L('H2').takes[1].start > L('H2').takes[0].start)
check('what was said is kept as said, and the difference is shown', L('H4').differs && L('H4').takes[0].said === 'Your hair gets thinner every year.' && !L('H3').differs)
check('body lines said one after another are each their own, never overlapping', ['B1a', 'B1b', 'B1c', 'B1d'].every((id, i, a) => L(id).takes.length === 1 && (i === 0 || L(a[i - 1]).takes[0].end <= L(id).takes[0].start)))
check('edges from the words get 60 ms before and 120 ms after, never into the next line', Math.abs(L('B1b').takes[0].start - (L('B1b').takes[0].words[0].start - 0.06)) < 0.002 && L('B1a').takes[0].end <= L('B1b').takes[0].start && L('B1a').takes[0].edges === 'transcript')

const ask = edgeAsk(found.lines)
check('the video server measures every take, each knowing its neighbours', ask.length === found.lines.reduce((n, l) => n + l.takes.length, 0) && ask.every((t, i) => i === 0 || (t.prevEnd !== undefined && t.prevEnd <= t.start)) && ask[0].prevEnd === undefined && ask[ask.length - 1].nextStart === undefined && ask.some((t) => t.id === 'H2.1'))
const measured = withEdges(found.lines, [{ id: 'B1b.0', start: 20.1, end: 21.9, edges: 'waveform', silences: [[20.9, 21.1], 'x'] }, { id: 'H9.0', start: 1, end: 2 }, { id: 'B1c.0', start: 5, end: 4 }])
const b1b = measured.find((l) => l.id === 'B1b')!.takes[0]
check('the measured edges and silences are put on the take; nonsense is ignored', b1b.start === 20.1 && b1b.edges === 'waveform' && b1b.silences.length === 1 && measured.find((l) => l.id === 'B1c')!.takes[0].edges === 'transcript')

const table: LineTable = { url: 'https://x.supabase.co/storage/v1/object/public/review-edits/u1/source-edit-a.m4a', path: 'u1/source-edit-a.m4a', duration, lines: found.lines, missing: found.missing, at: 'now', edges: 'transcript' }
const v1 = mixPieces({ id: 'V1', hook: 'H2', body: 'B1', cta: 'C3' }, table, 0)
check('a video’s voice: its hook, its body’s lines in order, its CTA', v1.missing.length === 0 && v1.pieces.map((p) => p.line).join() === 'H2,B1a,B1b,B1c,B1d,C3')
check('the method’s gaps: 0.4 s after the hook, 0.3 s between body lines, 0.45 s before the CTA, none at the end', v1.pieces.map((p) => p.gap).join() === [GAP_AFTER_HOOK, GAP_BODY, GAP_BODY, GAP_BODY, GAP_BEFORE_CTA, 0].join() && GAP_AFTER_HOOK === 0.4 && GAP_BODY === 0.3 && GAP_BEFORE_CTA === 0.45)
const v2 = mixPieces({ id: 'V2', hook: 'H2', body: 'B2', cta: 'C1' }, table, 1)
check('the next video uses the other good take of a line said twice', v1.pieces[0].take === 1 && v2.pieces[0].take === 0)
check('a video needing a line not recorded says which', mixPieces({ id: 'V3', hook: 'H3', body: 'B2', cta: 'C2' }, table, 2).missing.join() === 'C2')
check('a line cut from a video is left out of its voice', !mixPieces({ id: 'V1', hook: 'H2', body: 'B1', cta: 'C3' }, table, 0, ['B1b']).pieces.some((p) => p.line === 'B1b'))
const noCta = mixPieces({ id: 'V4', hook: 'H3', body: 'B2', cta: null }, table, 0)
check('no CTA: the last body line ends it', noCta.pieces[noCta.pieces.length - 1].line === 'B2d' && noCta.pieces[noCta.pieces.length - 1].gap === 0)

// Where the server put each piece: each after the one before and its silence.
let t0 = 0
const offsets = v1.pieces.map((p) => { const o = t0; t0 += (p.end - p.start) + p.gap; return Math.round(o * 1000) / 1000 })
const cap = mixWords(v1.pieces, table, offsets)
check('the captions are the takes’ own words, moved onto the joined voice', cap.length === v1.pieces.reduce((n, p) => n + (table.lines.find((l) => l.id === p.line)!.takes[p.take].words.length), 0) && cap[0].text === 'Chances' && cap[0].start >= 0 && cap[0].start < 0.2 && cap.every((w, i) => i === 0 || w.start >= cap[i - 1].start))
check('the caption gate passes when every word has its time inside its piece', captionGate(v1.pieces, table, offsets, cap).ok)
check('and fails, said, when a word would fall outside', !captionGate(v1.pieces, table, offsets.map((o) => o + 50), cap).ok && /fall outside/.test(captionGate(v1.pieces, table, offsets.map((o) => o + 50), cap).why))
check('a kept table reads back; junk does not', readTable(table)?.lines.length === 15 && readTable({}) === null && readTable(null) === null)
const tw = tableWords(table)
check('the table in words: found, alternates, not heard, said differently, how the edges were measured', /Found 14 of the sheet's 15 lines, 1 said well more than once \(H2\)/.test(tw) && /Not heard: C2/.test(tw) && /Said differently from the sheet: H4/.test(tw) && /The edges come from the words this time/.test(tw), tw)

// A joined voice is made whole: nothing trimmed, its silences kept.
const plan = { cuts: [], keys: [], placements: [], title: '' }
const spec = renderSpec({ words: cap, lines: linesOf(cap), plan, shots: [], duration: t0, settings: { ...DEFAULT_SETTINGS, kind: 'trybe' }, hasBroll: false, keepAll: true })
const trimmed = renderSpec({ words: cap, lines: linesOf(cap), plan, shots: [], duration: t0, settings: { ...DEFAULT_SETTINGS, kind: 'trybe' }, hasBroll: false })
check('a joined voice keeps its 0.3 to 0.45 s silences: one piece, the whole length', spec.segments.length === 1 && Math.abs(spec.seconds - t0) < 0.05 && trimmed.seconds < spec.seconds - 0.3, [spec.segments.length, spec.seconds, trimmed.seconds, t0])

// ── Wired ─────────────────────────────────────────────────────────────────────
const API = read('app/api/labs/trybe-studio/route.ts')
check('the recording is written down, every line found, its edges measured on the sound, and kept for joining', /action === 'line_table'/.test(API) && /findLineTakes\(words, scripts, duration\)/.test(API) && /'\/voice-lines', \{ url, takes: edgeAsk\(found\.lines\) \}/.test(API) && /withEdges\(found\.lines, m\.data\.takes\)/.test(API) && /options: \{ \.\.\.was, lines: table \}/.test(API))
check('the recording it replaces is deleted', /old\.path !== own\) await db\.storage\.from\(BUCKET\)\.remove\(\[old\.path\]\)/.test(API))
const RT = read('app/api/review-edit/route.ts')
check('each planned video gets its own voice, joined by the video server, its captions gated, one video each', /action === 'studio_mixes'/.test(RT) && /'\/join-voice'/.test(RT) && /mixWords\(x\.pieces, table, j\.offsets\)/.test(RT) && /captionGate\(x\.pieces, table, j\.offsets, words\)/.test(RT) && /joined: \{ \.\.\.\(talking \? \{ talking: true(, \.\.\.\(Array\.isArray\(j\.jumps\) \? \{ jumps: j\.jumps \} : \{\}\))? \} : \{\}\), words, seconds: j\.seconds, lufs: j\.lufs/.test(RT) && /brollFor\(k, bfiles\.length, MAX_TAKE_FILES\)/.test(RT))
check('each video uses one of the month’s TRYBE ad edits, checked before and counted after', /if \(allowance\.left !== null && ready\.length > allowance\.left\)/.test(RT) && /for \(let k = 0; k < vids\.length; k\+\+\) recordUsage/.test(RT.slice(RT.indexOf("action === 'studio_mixes'"))))
check('a video that needs a line not recorded, or whose words fail the gate, is said and not made', /waiting = laid\.filter\(\(x\) => x\.missing\.length\)/.test(RT) && /failed\.push\(`\$\{x\.m\.id\}: \$\{gate\.why\}`\)/.test(RT))
const SRV = read('lib/review-edit-server.ts')
check('a joined voice is read without writing it down again, nothing cut, and made whole', /if \(row\.info\?\.joined\) return await readJoined\(/.test(SRV) && /const plan: Plan = \{ cuts: \[\], keys: \[\], placements, title: j\.title \|\| '', read: 'words' \}/.test(SRV) && /keepAll: !!row\.info\?\.joined/.test(SRV) && !/transcribeToCues/.test(SRV.slice(SRV.indexOf('async function readJoined'), SRV.indexOf('/** The music picked for a Video Builder set'))))
check('its note says the level its voice came out at, as measured', /Its voice came out at \$\{j\.lufs\} LUFS/.test(SRV) && /did not report the voice\\u2019s level/.test(SRV))
const VID = read('components/labs/TrybeStudioVideos.tsx')
check('the Make step offers one recording for the planned videos', /<StudioLines project=\{project\}/.test(VID) && /plan=\{readPlan\(project\?\.options\?\.plan/.test(VID))
const LN = read('components/labs/StudioLines.tsx')
check('the panel builds the table, shows it, takes the B-roll and makes the ready videos', /action: 'line_table'/.test(LN) && /action: 'studio_mixes'/.test(LN) && /mixes: \[x\.m\.id\]/.test(LN) && /waiting for \{x\.missing\.join/.test(LN))
for (const f of ['lib/voice-lines.ts', 'components/labs/StudioLines.tsx']) check(`${f}: no dashes in what the creator reads`, !/[–—]/.test(read(f).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')))

if (failures.length) {
  console.error(`test-line-table: ${failures.length} failed`)
  for (const f of failures) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log('test-line-table: every line and its good takes found, each video’s voice laid out with the method’s gaps, its captions the takes’ own words')
