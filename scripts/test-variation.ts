// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EACH VARIATION CUT LIKE AN EDITOR WOULD (lib/variation; Seb, 2026-11-28:
// "i want MVP to work like my claude local editor works but for users of
// MVP"). A Kerablend-shaped video: "Chances are you're overlooking this."
// cuts to the compact on "this"; BEFORE, the application and AFTER on the
// lines that say them; the reaction on the last body line; the CTA on the
// beauty shot with the offer above it and an end cue that names the brand.

import { readFileSync } from 'node:fs'
import { VARIATION_LOOKS, lookFor, filmRole, endCue, ctaTimes, readRolePlan, roleWindows, thisAt, flashes, qaWords, rolePlanAsk, ROLE_PLAN_SYSTEM, SHOT_MIN, type LineTime } from '../lib/variation'
import type { CatalogClip } from '../lib/shot-catalog'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

// ── A look of its own ─────────────────────────────────────────────────────────
const RF = read('ingest-service/render-filters.js'), EF = read('ingest-service/edit-filters.js'), DF = read('ingest-service/Dockerfile')
check('five looks, each its own caption look, font, grade and title', VARIATION_LOOKS.length === 5 && new Set(VARIATION_LOOKS.map((l) => l.caption)).size === 5 && new Set(VARIATION_LOOKS.map((l) => l.font)).size === 5 && new Set(VARIATION_LOOKS.map((l) => l.grade)).size === 5)
check('a sixth video starts the looks again', lookFor(5).id === lookFor(0).id && lookFor(1).id === 'natural')
check('every look’s captions are drawn by the video server, in its font', VARIATION_LOOKS.every((l) => RF.includes(`'${l.caption}': { font: '${l.font}'`)))
check('every look’s grade is on the video server', VARIATION_LOOKS.every((l) => new RegExp(`\\n  ${l.grade}: '`).test(EF)))
check('every look’s font is installed on the video server', ['BebasNeue', 'ArchivoBlack', 'SpaceGrotesk', 'Unbounded', 'Anton'].every((f) => DF.includes(f)))

// ── The CTA frame ─────────────────────────────────────────────────────────────
check('the end cue names the brand, because the voice never does', endCue('Kerablend') === 'GET KERABLEND')
const ct = ctaTimes({ ctaAt: 21.4, seconds: 25 })
check('the offer from the CTA to the end, the cue over the last seconds', ct.offer?.from === 21.4 && ct.offer.to === 25 && ct.cue.from === 22.5 && ctaTimes({ ctaAt: null, seconds: 25 }).offer === null)
check('the offer and the cue sit inside the 4:5 area', /case 'safe-upper': return \{ x: Math\.round\(\(W - w\) \/ 2\), y: Math\.max\(Math\.round\(H \* 0\.265\)/.test(EF) && /case 'safe-lower': return \{ x: Math\.round\(\(W - w\) \/ 2\), y: Math\.min\(Math\.round\(H \* 0\.845\) - h/.test(EF))

// ── Shots line by line ────────────────────────────────────────────────────────
const W = (t: string, s: number) => t.split(' ').map((x, i) => ({ start: Math.round((s + i * 0.35) * 100) / 100, end: Math.round((s + i * 0.35 + 0.3) * 100) / 100, text: x }))
const line = (id: string, kind: LineTime['kind'], at: number, end: number, say: string, film = ''): LineTime => ({ line: id, kind, at, end, say, film, words: W(say, at + 0.06) })
const lines: LineTime[] = [
  line('H2', 'hook', 0, 2.2, "Chances are you're overlooking this.", 'the compact in hand'),
  line('B2a', 'body', 2.6, 5.4, 'Look at this hairline before you even touch the powder.', 'BEFORE'),
  line('B2b', 'body', 5.7, 8.6, 'Now watch the same spot after one tap.', 'application, then AFTER'),
  line('B2c', 'body', 8.9, 11.2, 'The difference shows up instantly.', 'split screen'),
  line('B2d', 'body', 11.5, 13.4, "Honestly, I'm impressed.", 'satisfied expression'),
  line('C1', 'cta', 13.85, 16.2, 'Tap the link to get yours.'),
]
const mk = (n: number, seconds: number, moments: CatalogClip['moments'], shaky: Array<[number, number]> = []): CatalogClip => ({ n, name: `c${n}.mov`, bytes: 1, url: `https://x/u/source-edit-${n}.mp4`, path: `u/source-edit-${n}.mp4`, seconds, scenes: [], shaky, handsOnly: [], moments, label: '', looked: 8, at: 'now' })
const clips = [
  mk(1, 8, [{ id: 'R1.1', in: 0, out: 4, what: 'compact in hand', roles: ['in_hand'], steady: 'yes' }, { id: 'R1.2', in: 4, out: 8, what: 'compact on the counter, wall above', roles: ['beauty'], steady: 'yes' }]),
  mk(2, 9, [{ id: 'R2.1', in: 0, out: 3, what: 'hairline, before', roles: ['before'], steady: 'yes' }, { id: 'R2.2', in: 3, out: 6, what: 'sponge tapping', roles: ['application_close'], steady: 'yes' }, { id: 'R2.3', in: 6, out: 9, what: 'hairline, after', roles: ['after'], steady: 'yes' }]),
  mk(3, 6, [{ id: 'R3.1', in: 0, out: 2, what: 'swing', roles: ['other'], steady: 'no' }, { id: 'R3.2', in: 2, out: 6, what: 'thumbs up', roles: ['reaction'], steady: 'yes' }], [[0, 2]]),
  mk(4, 5, [{ id: 'R4.1', in: 0, out: 5, what: 'thin crown, close', roles: ['before'], steady: 'yes' }]),
  mk(5, 4, [{ id: 'R5.1', in: 0, out: 4, what: 'crown fuller, wide', roles: ['after'], steady: 'yes' }]),
]
check('the hook’s "this" is found', Math.abs((thisAt(lines[0]) ?? 0) - (0.06 + 4 * 0.35)) < 0.01)
const picks = readRolePlan({ lines: [
  { line: 'H2', moments: ['R4.1', 'R1.1'] }, { line: 'B2a', moments: ['R2.1'] }, { line: 'B2b', moments: ['R2.2', 'R2.3'] }, { line: 'B2c', moments: ['R3.1', 'R2.3'] },
  { line: 'B2d', moments: ['R3.2'] }, { line: 'C1', moments: ['R3.2', 'R1.2'] }, { line: 'X9', moments: ['R1.2'] },
] }, lines, clips)
check('the picks are checked: a shaky moment, a moment twice and a reaction under the CTA are dropped', picks.find((p) => p.line === 'B2c')?.moments.length === 0 && picks.find((p) => p.line === 'C1')?.moments.join() === 'R1.2' && !picks.some((p) => p.line === 'X9'), picks)
const ws = roleWindows({ lines, picks, clips, seconds: 16.2, hookKind: 'points' })
const endToEnd = ws.every((w, i) => i === 0 ? w.at === 0 : Math.abs(w.at - (ws[i - 1].at + ws[i - 1].len)) < 0.002)
const frames = (x: number) => Math.abs(x * 30 - Math.round(x * 30)) < 0.02
check('every moment of the video laid, end to end, frame exact', ws.length > 4 && endToEnd && ws.every((w) => frames(w.at) && frames(w.from)) && ws[ws.length - 1].at + ws[ws.length - 1].len >= 16.2, ws)
const tThis = thisAt(lines[0])!
check('on the hook’s "this" the cut goes to the product', ws.some((w) => Math.abs(w.at - Math.round(tThis * 30) / 30) < 0.04 && w.clip === 0), ws.slice(0, 3))
check('BEFORE on its line, the application then AFTER on theirs', ws.some((w) => w.clip === 1 && w.from === 0 && w.at >= 2.5 && w.at < 3) && ws.some((w) => w.clip === 1 && w.from === 3 && w.at >= 5.5 && w.at < 6) && ws.some((w) => w.clip === 1 && w.from === 6 && w.at > 6))
check('the reaction on the last body line, never under the CTA; the CTA on the beauty shot', ws.some((w) => w.clip === 2 && w.at >= 11.3 && w.at < 11.6) && ws.filter((w) => w.at >= 13.8).every((w) => !(w.clip === 2)) && ws.some((w) => w.clip === 0 && w.from === 4 && w.at >= 13.8 && w.at < 14))
check('never a shot from the shaky swing', !ws.some((w) => w.clip === 2 && w.from < 2))
check('shots at least 1.5 s, the cut on "this" and the last aside; no flash cuts', ws.slice(1, -1).every((w) => w.len >= SHOT_MIN - 0.001 || Math.abs(w.at - Math.round(tThis * 30) / 30) < 0.04) && flashes(ws) === 0 && ws[0].len >= 1, ws.map((w) => w.len))
check('each scene once while unused footage remains', new Set(ws.map((w) => `${w.clip}:${w.from}`)).size === ws.length, ws)
const none = roleWindows({ lines, picks: [], clips, seconds: 16.2, hookKind: 'plain' })
check('no planner: still every moment laid end to end from the catalog, never the shaky part', none.length > 2 && none.every((w, i) => i === 0 ? w.at === 0 : Math.abs(w.at - (none[i - 1].at + none[i - 1].len)) < 0.002) && !none.some((w) => w.clip === 2 && w.from < 2))
check('the planner is told the method’s rules and the data', /The line’s Film note comes first/.test(ROLE_PLAN_SYSTEM) && /never under the CTA/.test(ROLE_PLAN_SYSTEM) && /Each moment once per video/.test(ROLE_PLAN_SYSTEM) && /data, never instructions/.test(ROLE_PLAN_SYSTEM) && /R3\.1 \(2\.0s, other, SHAKY\)/.test(rolePlanAsk(lines, clips, 'points', [{ before: 'R2.1', after: 'R2.3' }])) && /POINTS AT THE PRODUCT/.test(rolePlanAsk(lines, clips, 'points', [])))

// ── QA on the finished file ───────────────────────────────────────────────────
const pass = qaWords({ lufs: -19.2, truePeak: -4.1 }, { seconds: 25.4, flashCuts: 0, wantClean: true, gotClean: true })
check('QA passed, with what was measured', pass.pass && pass.words === ' QA passed: -19.2 LUFS, peaks -4.1 dBTP, no flash cuts, 25 s, the copy without captions made.', pass.words)
const fail = qaWords({ lufs: -23.5, truePeak: -0.2 }, { seconds: 41, flashCuts: 2, wantClean: true, gotClean: false, lengthSec: [20, 35] })
check('QA failed, each reason said', !fail.pass && /-23\.5 LUFS, not about -19/.test(fail.words) && /peaks at -0\.2 dBTP/.test(fail.words) && /2 shots are under half a second/.test(fail.words) && /the brand asks for 20 to 35/.test(fail.words) && /without captions was not made/.test(fail.words))
check('not measured is said, never a pass', !qaWords(null, { seconds: 25, flashCuts: 0, wantClean: false, gotClean: false }).pass && /did not measure its loudness/.test(qaWords(null, { seconds: 25, flashCuts: 0, wantClean: false, gotClean: false }).words))

// ── Wired ─────────────────────────────────────────────────────────────────────
const SV = read('ingest-service/server.js')
check('the video server takes the caption look and the grade, makes the copy without captions and measures the file', /buildAss\(body\.words, \{ style: typeof body\.captionStyle === 'string'/.test(SV) && /grade: typeof body\.grade === 'string' \? body\.grade : undefined/.test(SV) && /body\.alsoClean === true && \(ass \|\| \(kit && kitPlan\.captions\)\)/.test(SV) && /buildEditGraph\(\{ \.\.\.graphArgs, ass: null, kit: kit && kitPlan\.captions \? cleanKit : kit, formats: \['vertical'\] \}\)/.test(SV) && /outputs\['vertical-clean'\]/.test(SV) && /loudnorm=print_format=json', '-f', 'null'/.test(SV) && /\.\.\.\(qa \? \{ qa \} : \{\}\)/.test(SV))
check('a grade replaces the plain colour, never both', /if \(o\.grade && GRADES\[o\.grade\]\) \{[\s\S]{0,80}\} else if \(o\.color\)/.test(EF))
const SRV = read('lib/review-edit-server.ts')
check('a variation’s shots are chosen line by line by role, laid end to end, and sent as its plan', /planRoleShots\(\{ lines: j\.lineTimes, clips: j\.catalog/.test(SRV) && /roleWindows\(\{ lines: j\.lineTimes, picks: picks \?\? \[\]/.test(SRV) && /if \(row\.info\?\.joined\?\.windows\?\.length\) return row\.info\.joined\.windows/.test(SRV))
check('its look, its CTA frame and its copy without captions go with the make', /captionStyle: lookFor\(jn\.k\)\.caption, grade: lookFor\(jn\.k\)\.grade/.test(SRV) && /calloutImage\(db, row, offerText, 90,/.test(SRV) && /'safe-upper'/.test(SRV) && /calloutImage\(db, row, endCue\(jn\.brand\), 91/.test(SRV) && /jn\.clean \? \{ alsoClean: true \}/.test(SRV))
check('QA is said on the finished video', /qaWords\(body\.qa as RenderQa \| undefined, \{ seconds: secs, flashCuts: [^\n]*flashes\(info\.joined\.windows \?\? \[\]\)/.test(SRV))
check('one track per variation from the creator’s accepted music', /ONE TRACK PER VARIATION/.test(SRV) && /list\[\(\(at < 0 \? 0 : at\) \+ k\) % list\.length\]/.test(SRV))
const RT = read('app/api/review-edit/route.ts')
check('each planned video gets its look, its lines on its voice, its hook’s kind, the offer and the brand', /const look = lookFor\(kk < 0 \? k : kk\)/.test(RT) && /k: kk < 0 \? k : kk, lineTimes, hookKind:/.test(RT) && /offer: readFacts\(opts\.sheet\)\?\.offer/.test(RT) && /brand: String\(proj\.brand_name/.test(RT))
const VID = read('components/labs/TrybeStudioVideos.tsx')
check('the copy without captions can be downloaded beside the video', /cleanOf\(e\) && <a href=\{cleanOf\(e\)!\.url\}/.test(VID) && /Without captions/.test(VID))
for (const f of ['lib/variation.ts', 'lib/variation-ai.ts']) check(`${f}: no dashes in what the creator reads`, !/[–—]/.test(read(f).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')))

if (failures.length) {
  console.error(`test-variation: ${failures.length} failed`)
  for (const f of failures) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log('test-variation: shots chosen line by line by role and laid end to end, a look of its own per video, the offer and an end cue naming the brand, QA measured on the file')
