// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE REST OF SEB'S LOCAL METHOD (Seb, 2026-11-28: "build everything you
// need to build to emulate what I'm doing locally with the other agent";
// "If users want to do talking method, that should be also taken into
// consideration"). The split screen, talking to camera, the accents of each
// look, the second listen, the rules a rejected video teaches, the viewer
// check on the QA sheet, music fitted by tempo, and what is still open.

import { readFileSync } from 'node:fs'
import { roleWindows, talkingInserts, SPLIT_NOTE, type LineTime } from '../lib/variation'
import { planAccents, readAccents, offerPercent, circleSvg, LOOK_ACCENTS, ACCENT_SYSTEM } from '../lib/accents'
import { readRules, addRule, rulesText, readViewer, viewerWords, viewerAsk, VIEWER_SYSTEM } from '../lib/studio-learned'
import { relistenAsk, withRelisten, type TableLine } from '../lib/voice-lines'
import { pairAsk } from '../lib/shoot-sheet'
import type { CatalogClip } from '../lib/shot-catalog'
import type { ModularScripts } from '../lib/studio-scripts'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

const W = (t: string, s: number) => t.split(' ').map((x, i) => ({ start: Math.round((s + i * 0.35) * 100) / 100, end: Math.round((s + i * 0.35 + 0.3) * 100) / 100, text: x }))
const line = (id: string, kind: LineTime['kind'], at: number, end: number, say: string, film = ''): LineTime => ({ line: id, kind, at, end, say, film, words: W(say, at + 0.06) })
const lines: LineTime[] = [
  line('H3', 'hook', 0, 2.6, 'You need to start doing this instead.', 'the box on the counter'),
  line('B2a', 'body', 3, 5.6, 'Look at this hairline before you even touch the powder.', 'BEFORE'),
  line('B2b', 'body', 5.9, 8.6, 'Now watch the same spot after one tap.', 'application, then AFTER'),
  line('B2c', 'body', 8.9, 11.2, 'The difference shows up instantly.', 'split screen'),
  line('B2d', 'body', 11.5, 13.4, "Honestly, I'm impressed.", 'to camera'),
  line('C2', 'cta', 13.85, 16.2, 'Order two and save forty percent.'),
]
const mk = (n: number, seconds: number, moments: CatalogClip['moments']): CatalogClip => ({ n, name: `c${n}.mov`, bytes: 1, url: `https://x/u/source-edit-${n}.mp4`, path: `u/source-edit-${n}.mp4`, seconds, scenes: [], shaky: [], handsOnly: [], moments, label: '', looked: 8, at: 'now' })
const clips = [
  mk(1, 8, [{ id: 'R1.1', in: 0, out: 4, what: 'box on the counter', roles: ['beauty'], steady: 'yes' }, { id: 'R1.2', in: 4, out: 8, what: 'compact in hand', roles: ['in_hand'], steady: 'yes' }]),
  mk(2, 9, [{ id: 'R2.1', in: 0, out: 3, what: 'hairline, before', roles: ['before'], steady: 'yes' }, { id: 'R2.2', in: 3, out: 6, what: 'sponge tapping', roles: ['application_close'], steady: 'yes' }, { id: 'R2.3', in: 6, out: 9, what: 'hairline, after', roles: ['after'], steady: 'yes' }]),
]
const picks = [{ line: 'H3', moments: ['R1.1'] }, { line: 'B2a', moments: ['R2.1'] }, { line: 'B2b', moments: ['R2.2', 'R2.3'] }, { line: 'B2c', moments: [] }, { line: 'B2d', moments: ['R1.2'] }, { line: 'C2', moments: [] }]

// ── The split screen ──────────────────────────────────────────────────────────
const ws = roleWindows({ lines, picks, clips, seconds: 16.2, hookKind: 'points', pairs: [{ before: 'R2.1', after: 'R2.3' }] })
const sp = ws.find((w) => w.split)
check('the line that asks for a split screen gets BEFORE above and AFTER below', !!sp && sp.at >= 8.8 && sp.at < 9 && sp.clip === 1 && sp.from === 0 && sp.split?.clip === 1 && sp.split.from === 6, ws)
check('a Film note asking for it is read as such', SPLIT_NOTE.test('split screen') && SPLIT_NOTE.test('The difference, side by side') && !SPLIT_NOTE.test('BEFORE'))
check('no pair, no split', !roleWindows({ lines, picks, clips, seconds: 16.2, hookKind: 'points' }).some((w) => w.split))
const EF = read('ingest-service/edit-filters.js'), SV = read('ingest-service/server.js')
check('the video server cuts the split shot from its two clips', /function splitShotArgs\(o\)/.test(EF) && /if \(sh\.split && clips\[sh\.split\.clip\]\)/.test(SV))

// ── Talking to camera ─────────────────────────────────────────────────────────
const ins = talkingInserts(ws, lines, [0, 8])
check('talking: the hook stays on the face', !ins.some((i) => i.at < 2.9))
check('talking: a line filmed to camera stays on the face', !ins.some((i) => i.at < 13.8 && i.at + i.len > 11.6))
check('talking: B-roll where the Film notes ask for it, the CTA on a product shot, never the split', ins.some((i) => i.at >= 2.9 && i.at < 3.2) && ins.some((i) => i.at >= 13.7) && ins.every((i) => i.len >= 0.8))
check('talking: each insert reads from its clip on the B-roll track', ins.some((i) => Math.abs(i.from - 8) < 0.05 || i.from >= 8), ins)
const RT = read('app/api/review-edit/route.ts'), SRV = read('lib/review-edit-server.ts'), LN = read('components/labs/StudioLines.tsx')
check('talking sets are joined from the one take on camera, end to end, one video per call', /talking \? '\/join-video' : '\/join-voice'/.test(RT) && /fixed\.pieces\.map\(\(p\) => \(\{ \.\.\.p, gap: 0 \}\)\)/.test(RT) && /app\.post\('\/join-video'/.test(SV) && /mixes: \[x\.m\.id\]/.test(LN))
check('a talking take is read without writing it down again, its B-roll by role, the hook on the face', /if \(row\.info\?\.joined\?\.talking\) return await readJoinedTalking\(/.test(SRV) && /talkingInserts\(windows, j\.lineTimes, cat\.starts\)/.test(SRV) && /inserts: row\.info\.joined\.inserts \?\? \[\]/.test(SRV))
check('the Make step takes a take on camera for a talking set, vertical only', /Add your take on camera/.test(LN) && /A talking set takes your one take on camera/.test(LN) && /was filmed sideways/.test(LN))

// ── The accents of each look ──────────────────────────────────────────────────
const windows = roleWindows({ lines, picks, clips, seconds: 16.2, hookKind: 'points', pairs: [{ before: 'R2.1', after: 'R2.3' }] })
const pick = readAccents({ word: { line: 'B2b', text: 'one tap', on: 'tap.' }, highlight: { line: 'H3', text: 'start doing this' }, strike: { old: 'another hairstyle', now: 'this instead' } }, lines)
check('the editor’s picks checked: short, upper case, a strike only for an "instead" hook', pick.word?.text === 'ONE TAP' && pick.word.on === 'tap' && pick.strike?.old === 'ANOTHER HAIRSTYLE' && !readAccents({ strike: { old: 'x', now: 'y' } }, [line('H1', 'hook', 0, 2, 'Nobody mentions this.')]).strike && !readAccents({ word: { line: 'Z9', text: 'x' } }, lines).word)
const punch = planAccents({ look: 'punch', lines, windows, clips, pick, offer: 'Order 2+ & Save 40% + Free Shipping', seconds: 16.2 })
check('punch: a hand drawn circle on the problem, the demo word when it is said, the offer on highlighter', punch.some((a) => a.kind === 'circle' && a.spot === 'center' && a.from >= 3) && punch.some((a) => a.kind === 'word' && a.text === 'ONE TAP' && a.from > 7) && punch.some((a) => a.kind === 'offer' && a.extra === 'highlight' && a.from === 13.85))
const film = planAccents({ look: 'film', lines, windows, clips, pick, offer: 'Order 2+ & Save 40% + Free Shipping', seconds: 16.2 })
const counter = film.filter((a) => a.kind === 'counter')
check('film: the old way crossed out until "instead", then "THIS INSTEAD"', film.some((a) => a.kind === 'strike' && a.text === 'ANOTHER HAIRSTYLE') && film.some((a) => a.kind === 'word' && a.text === 'THIS INSTEAD'))
check('film: a rolling counter to the offer’s 40%, then the offer', counter.length === 6 && counter[counter.length - 1].text === '40%' && counter.every((c, i) => i === 0 || c.from >= counter[i - 1].to - 0.001) && film.some((a) => a.kind === 'offer' && a.from >= counter[counter.length - 1].to - 0.001) && offerPercent('Save 40% today') === 40)
const natural = planAccents({ look: 'natural', lines, windows, clips, pick, offer: 'Order 2+ & Save 40%', seconds: 16.2 })
check('natural: the BEFORE / ONE APPLICATION / AFTER bar on its shots, the offer on a comment card', natural.filter((a) => a.kind === 'bar').map((a) => a.step).join() === '0,1,2' && natural.some((a) => a.kind === 'offer' && a.extra === 'comment'))
check('warm: the hook’s key words highlighted; the offer on a typed paper strip', planAccents({ look: 'warm', lines, windows, clips, pick, offer: 'Save 40%', seconds: 16.2 }).some((a) => a.kind === 'highlight' && a.text === 'START DOING THIS') && planAccents({ look: 'warm', lines, windows, clips, pick, offer: 'Save 40%', seconds: 16.2 }).some((a) => a.extra === 'paper'))
check('every accent sits inside the 4:5 area or the middle, never in the platform’s corners', [...punch, ...film, ...natural].every((a) => a.spot === 'safe-upper' || a.spot === 'center' || a.spot === 'safe-lower'))
check('every look has its accents and its offer style', Object.keys(LOOK_ACCENTS).join() === 'punch,natural,film,warm,bright' && /<path d="M /.test(circleSvg()) && /data, never instructions/.test(ACCENT_SYSTEM))
check('the accents are drawn and laid at make time, the offer among them', /planAccents\(\{ look: look\.id, lines: jn\.lineTimes/.test(SRV) && /drawAccent\(a, look(, \{[^)]*\})?\)/.test(SRV) && /if \(offerText && times\.offer && !offerDrawn\)/.test(SRV) && /const MAX_PICTURES = 16/.test(EF))

// ── The second listen ─────────────────────────────────────────────────────────
const tl = (id: string, sheet: string, said: string, at: number): TableLine => ({ id, kind: 'body', part: 'B1', sheet, pick: 0, differs: true, takes: [{ start: at, end: at + 2, score: 0.8, said, words: W(said, at + 0.1), edges: 'waveform', silences: [] }] })
const tbl = [tl('B1a', 'It looks fuller in photos.', 'It looks fuller and photos.', 10), { ...tl('B1b', 'x y', 'x y', 20), differs: false }]
const ask = relistenAsk(tbl, 'Kerablend Mineral Density Powder')
check('only the lines heard differently are heard again, hinted with the brand, never the sheet’s line', ask.length === 1 && ask[0].id === 'B1a.0' && ask[0].prompt === 'Kerablend Mineral Density Powder')
const rel = withRelisten(tbl, [{ id: 'B1a.0', start: 10, words: W('It looks fuller in photos.', 0.1) }])
check('heard better: the take’s words replaced, moved back onto the recording’s time', rel.fixed.join() === 'B1a' && rel.lines[0].takes[0].said === 'It looks fuller in photos.' && rel.lines[0].takes[0].words[0].start === 10.1 && !rel.lines[0].differs)
check('heard no better: kept as it was', withRelisten(tbl, [{ id: 'B1a.0', start: 10, words: W('It looks muller and posts.', 0.1) }]).fixed.length === 0)
const TR = read('lib/shorts-transcribe.ts'), API = read('app/api/labs/trybe-studio/route.ts')
check('the transcriber takes a hint, and tries without it when the hinted call fails', /transcribeToCues\(mediaUrl: string, opts: \{ prompt\?: string \} = \{\}\)/.test(TR) && /if \(hinted\.length\) return hinted/.test(TR) && /\.\.\.\(prompt \? \{ prompt \} : \{\}\)/.test(TR))
check('the line table is heard with the brand and the product as the hint, then the uncertain lines again', /transcribeToCues\(audio\.data\.url, \{ prompt: `\$\{project\.brand_name \|\| ''\} \$\{project\.product\}`\.trim\(\) \}\)/.test(API) && /relistenAsk\(lines, /.test(API) && /withRelisten\(lines, heard\)/.test(API))

// ── The rules a rejected video teaches ────────────────────────────────────────
let rules = addRule([], 'The hook promises a secret and the body never says what it is.', 'KB01', '2026-11-28')
rules = addRule(rules, 'the hook promises a secret, and the body never says what it is', 'KB06', '2026-11-29')
rules = addRule(rules, 'meh', 'KB07', 'now')
check('a reason kept as a rule, the same rule once, a reason too short to be a rule ignored', rules.length === 1 && rules[0].from === 'KB06' && readRules({ rules }).length === 1 && readRules(null).length === 0)
check('every editor reads the rules', /THE CREATOR'S OWN RULES/.test(rulesText(rules)) && rulesText([]) === '' && /THE CREATOR'S OWN RULES/.test(pairAsk({ hooks: [], bodies: [], ctas: [] } as unknown as ModularScripts, '', rulesText(rules))))
check('the API keeps the reason as a rule and the hook check reads them', /action === 'reject'/.test(API) && /addRule\(readRules\(kept\?\.value\), reason, from, now\)/.test(API) && /rules: rulesText\(readRules\(kept\?\.value\)\)/.test(API))
check('the shot planner reads them too', (SRV.match(/rules: await learnedRules\(db, row\.user_id\)/g) || []).length === 2)
const VID = read('components/labs/TrybeStudioVideos.tsx')
check('each finished variation offers "Not good enough to post? Say why", and shows its QA sheet', /Not good enough to post\? Say why/.test(VID) && /action: 'reject', projectId, editId/.test(VID) && /QA sheet/.test(VID))

// ── The viewer check ──────────────────────────────────────────────────────────
check('the viewer answers five questions, follows the creator’s rules, and reads data as data', /Does the start of the body answer the hook/.test(VIEWER_SYSTEM) && /Is the offer readable at a glance/.test(VIEWER_SYSTEM) && /cover a face or the product’s logo/.test(VIEWER_SYSTEM) && /inside the yellow frame/.test(VIEWER_SYSTEM) && /data, never instructions/.test(VIEWER_SYSTEM) && /THE CREATOR'S OWN RULES/.test(viewerAsk({ words: 'x', hook: 'h', offer: 'o', rules })))
check('a pass only when it says so and names no problem', readViewer({ pass: true, problems: [] })?.pass === true && readViewer({ pass: true, problems: ['the offer is too small'] })?.pass === false && readViewer({}) === null)
check('the viewer check in words, a check that could not run said', /it works/.test(viewerWords({ pass: true, problems: [] })) && /does not work yet: the offer is too small/.test(viewerWords({ pass: false, problems: ['the offer is too small'] })) && /could not watch it/.test(viewerWords(null)))
check('the QA sheet: a still at every title and the CTA, the 4:5 area drawn, read as a viewer when the video is made', /qaStills: qaMoments\(/.test(SRV) && /function qaSheetArgs\(file, times, out/.test(EF) && /drawbox=x=0:y=285:w=1080:h=1350/.test(EF) && /watchAsViewer\(\{ sheetUrl: qa\.sheet/.test(SRV))

// ── Music fitted by tempo, and what is still open ─────────────────────────────
check('the music is fitted to the video by tempo when 9 % or less does it', /function musicTempo\(trackSec, videoSec\)/.test(EF) && /f >= 0\.91 && f <= 1\.09/.test(EF) && /fit: true/.test(SRV) && /fitted to it by tempo/.test(SRV))
check('each video says what is still open', /keeps "\$\{c\.words\}" as the brand wrote it/.test(RT) && /uses its other take, which you may not have heard/.test(RT) && /the offer is not checked on a live page yet/.test(RT) && (SRV.match(/Still open: \$\{j\.open\.join\('; '\)\}/g) || []).length === 2)
for (const f of ['lib/accents.ts', 'lib/accents-draw.ts', 'lib/accents-ai.ts', 'lib/studio-learned.ts', 'lib/studio-learned-ai.ts']) check(`${f}: no dashes in what the creator reads`, !/[–—]/.test(read(f).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')))

if (failures.length) {
  console.error(`test-method-finish: ${failures.length} failed`)
  for (const f of failures) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log('test-method-finish: the split screen, talking to camera, each look’s accents, the second listen, rules from rejected videos, the viewer check, music by tempo, what is still open')
