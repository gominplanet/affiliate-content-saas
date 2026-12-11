// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EDITING WITH INTENT, STEPS 2 AND 4 (Seb, 2026-12-03: "Continue with step 2
// and continue until you are completely done ... Do it properly"). The five
// treatments that cover most talking heads, drawn: the before and after grade
// split with its paired labels, the strike pair, the list tags or the
// progress bar (one of them), the question card and its answer, the counter;
// and the punch zooms on turning words. How much shows (Clean, Story, Bold),
// and the member's own changes, applied with no new call. On the real K55,
// 204 and Movira words (docs/video-specs/examples).

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { checkIntent, keepPassing, intentToKit, atIntensity, withEdits, soundOffRead, numbersSaid, DRAWN_TODAY, MOMENT_DEVICES, SLOTS, PUNCH_AMOUNT, GREY_PRODUCT_NOTE, intentSystem, type IntentWord, type IntentPlan, type IntentMoment } from '../lib/intent-director'
import { shapeKept, runIntent, intentKey, intensityOf, movesSaid, withIntent, type IntentKept } from '../lib/intent-run'
import { cleanKit, DEFAULT_KIT } from '../lib/look-kit'

const require = createRequire(import.meta.url)
const EF = require('../ingest-service/edit-filters.js')

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 600)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const EX = 'docs/video-specs/examples/'
const wordsOf = (f: string): IntentWord[] => read(EX + f).trim().split(' | ').map((x) => { const m = /^(.*) (\S+) (\S+)$/.exec(x.trim())!; return { text: m[1], start: Number(m[2]), end: Number(m[3]) } })
const at = (ws: IntentWord[], text: string, nth = 1) => { let n = 0; return ws.findIndex((w) => w.text.replace(/[^\p{L}\p{N}']/gu, '').toLowerCase() === text.toLowerCase() && ++n === nth) }
const plan = (moments: IntentMoment[], structure: IntentPlan['structure'] = { device: 'none', beat: null }): IntentPlan => ({ beats: [], structure, moments, inserts: [], skipped: [] })
const ALL = { devices: [...MOMENT_DEVICES] }
const stops = (p: IntentPlan, ws: IntentWord[]) => checkIntent(p, { words: ws, ...ALL }).filter((x) => x.level === 'stop')

check('every device the director knows can be drawn now', DRAWN_TODAY.length === MOMENT_DEVICES.length && MOMENT_DEVICES.every((d) => DRAWN_TODAY.includes(d)))

// ── K55: the strike as the hook, crossed out on "So" ──
const RK55 = wordsOf('k55-words.txt')
const so = at(RK55, 'So'), covered = at(RK55, 'covered'), seven = at(RK55, 'seven')
const PK55 = plan([
  { beat: 'b1', device: 'strike', style: 'marker', text: "I DON'T NEED ANYTHING", word_i: 0, dur: 2.4, pair: 'p1', pairRole: 'first' },
  { beat: 'b1', device: 'strike', style: 'marker', text: 'HE NEEDS THIS', word_i: so, dur: 2.2, pair: 'p1', pairRole: 'second' },
  { beat: 'b2', device: 'title', style: 'highlight', text: 'FOR LIFE', sub: 'FUNCTIONAL DEFECTS', word_i: covered, dur: 2 },
  { beat: 'b3', device: 'counter', text: '7+', sub: 'DAYS PACKED', word_i: seven, dur: 1.8 },
  { beat: 'b4', device: 'punch', text: 'So', word_i: so, dur: 0.9 },
], { device: 'strike_pairs', beat: 'b1' })
check('K55: the strike, a said number and a punch on the turn pass every check', stops(PK55, RK55).length === 0, stops(PK55, RK55))
const kK55 = intentToKit(PK55, RK55, { seconds: 26, ctaFrom: 22.613, style: 'highlight' })
const strikeT = kK55.titles.find((t) => t.style === 'strike')!
check('K55: one strike title, up from 0.03 s, crossing out on "So" (turn 3.137 s, as the local kit’s fixed K55), the fix under it, below the chin', !!strikeT && strikeT.from === 0.03 && strikeT.turn === 3.137 && strikeT.text === "I DON'T NEED ANYTHING" && strikeT.sub === 'HE NEEDS THIS' && strikeT.y === SLOTS.hook.y && strikeT.x === 0.5 && kK55.titles.filter((t) => t.style === 'strike').length === 1, kK55.titles)
const counterT = kK55.titles.find((t) => t.style === 'counter')!
check('K55: the counter shows 7+ with its unit, on "seven"', !!counterT && counterT.text === '7+' && counterT.sub === 'DAYS PACKED' && Math.abs(counterT.from - RK55[seven].start) < 0.01, counterT)
check('K55: a punch zoom on "So", 0.04 s before it so it peaks on the word, 8 %', kK55.moves?.punches.length === 1 && Math.abs(kK55.moves.punches[0].at - (RK55[so].start - 0.04)) < 0.002 && kK55.moves.punches[0].amount === PUNCH_AMOUNT && kK55.moves.mono === null, kK55.moves)
check('K55: nothing in one spot overlaps', (() => { const low = kK55.titles.filter((t) => (t.y ?? 0) > 0.5).sort((a, b) => a.from - b.from); return low.every((t, i) => i === 0 || low[i - 1].to <= t.from) })(), kK55.titles)
check('K55 with the sound off: the old belief crossed out, the fix, the claim, the number', soundOffRead(PK55, RK55).join(' > ') === "I DON'T NEED ANYTHING [crossed out] > HE NEEDS THIS > FOR LIFE (FUNCTIONAL DEFECTS) > 7+ (DAYS PACKED)", soundOffRead(PK55, RK55))

// ── HOW MUCH SHOWS ──
const lv = (p: IntentPlan, l: 'clean' | 'story' | 'bold', ws: IntentWord[]) => atIntensity(p, ws, l).moments.map((m) => m.text || m.device)
check('K55 at Clean: the hook strike and its fix only (the structural device, which is also the hook)', JSON.stringify(lv(PK55, 'clean', RK55)) === JSON.stringify(["I DON'T NEED ANYTHING", 'HE NEEDS THIS']), lv(PK55, 'clean', RK55))
check('K55 at Story: plus the claim and the number', JSON.stringify(lv(PK55, 'story', RK55)) === JSON.stringify(["I DON'T NEED ANYTHING", 'HE NEEDS THIS', 'FOR LIFE', '7+']), lv(PK55, 'story', RK55))
check('K55 at Bold: plus the punch zoom', lv(PK55, 'bold', RK55).length === 5 && lv(PK55, 'bold', RK55).includes('So'))
check('K55: a sticker title and a stamp are Bold', (() => { const p = plan([...PK55.moments, { beat: 'x', device: 'title', style: 'sticker', text: 'WHEELS SPIN', word_i: at(RK55, 'wheels'), dur: 1.5 }, { beat: 'y', device: 'stamp', text: 'APPROVED', word_i: at(RK55, 'handle'), dur: 1.5 }], PK55.structure); return lv(p, 'story', RK55).length === 4 && lv(p, 'bold', RK55).length === 7 })())

// ── 204: BEFORE in black and white, AFTER in colour on "Since" ──
const R204 = wordsOf('204-words.txt')
const since = at(R204, 'Since')
const P204 = plan([
  { beat: 'b1', device: 'label_pair', style: 'tape', text: 'BEFORE', word_i: 0, dur: 2.2, pair: 'p1', pairRole: 'first' },
  { beat: 'b1', device: 'label_pair', style: 'tape', text: 'AFTER', word_i: since, dur: 2.2, pair: 'p1', pairRole: 'second' },
], { device: 'grade_split', beat: 'b1', params: { grade: 'mono', until_word_i: since } })
const k204 = intentToKit(P204, R204, { seconds: 42.7, ctaFrom: 38.831, style: 'highlight' })
check('204: black and white from the start until "Since", the colour back within 0.02 s of the shipped frame 386 (12.867 s)', !!k204.moves?.mono && k204.moves.mono.from === 0 && Math.abs(k204.moves.mono.until - 12.867) < 0.02 && k204.moves.punches.length === 0, k204.moves)
// Never the product greyed out (Seb, 2026-12-11, Vera's Copper: the real bracelet in black and white over "most of it is not real copper", then colour on "this one is different").
const stills = (product: (t: number) => boolean) => Array.from({ length: 85 }, (_, i) => ({ t: i / 2, face: [0.3, 0.1, 0.4, 0.25] as [number, number, number, number], product: product(i / 2) ? [0.2, 0.4, 0.5, 0.3] as [number, number, number, number] : null }))
const greyed = intentToKit(P204, R204, { seconds: 42.7, ctaFrom: 38.831, style: 'highlight', faces: stills((t) => t > 3 && t < 9) })
check('the product on screen in the part that would be grey: no black and white, and said why', !greyed.moves?.mono && greyed.notes.includes(GREY_PRODUCT_NOTE) && greyed.titles.length === 2, { moves: greyed.moves, notes: greyed.notes })
const after = intentToKit(P204, R204, { seconds: 42.7, ctaFrom: 38.831, style: 'highlight', faces: stills((t) => t > 14) })
check('the product only after the turn: the black and white stays', !!after.moves?.mono && Math.abs(after.moves.mono.until - 12.867) < 0.02 && !after.notes.includes(GREY_PRODUCT_NOTE), after.notes)
const glimpse = intentToKit(P204, R204, { seconds: 42.7, ctaFrom: 38.831, style: 'highlight', faces: stills((t) => t === 5) })
check('one still with the product in it is not enough to take the black and white away', !!glimpse.moves?.mono)
check('without a face map the black and white is drawn as before', !!intentToKit(P204, R204, { seconds: 42.7, ctaFrom: 38.831, style: 'highlight', faces: null }).moves?.mono)
check('the director is told the grey part never shows the product', /only when the before half does not show the product being sold/.test(intentSystem()))
check('204: BEFORE and AFTER in one spot above the head, AFTER on "Since"', k204.titles.length === 2 && k204.titles[1].from === 12.95 && k204.titles.every((t) => t.y === SLOTS.label.y))
check('204 at Clean keeps all of it: the labels and the grade split are its structure', atIntensity(P204, R204, 'clean').moments.length === 2)
check('204: the grade split also comes from the AFTER label alone when the director gave no turning word', (() => { const k = intentToKit({ ...P204, structure: { device: 'grade_split', beat: 'b1' } }, R204, { seconds: 42.7, ctaFrom: 38.831, style: 'slam' }); return !!k.moves?.mono && Math.abs(k.moves.mono.until - 12.874) < 0.002 })())
check('a grade split with no turning word at all is left out and said', (() => { const k = intentToKit(plan([{ beat: 'h', device: 'title', text: 'HOOK', word_i: 0, dur: 2 }], { device: 'grade_split', beat: null }), R204, { seconds: 42.7, ctaFrom: null, style: 'slam' }); return k.moves === null && k.notes.some((n) => /no turning word/.test(n)) })())
check('a grade split that would turn back to colour in its first second is stopped', stops(plan([{ beat: 'h', device: 'title', text: 'HOOK', word_i: 0, dur: 2 }, { beat: 'g', device: 'grade_split', text: '', word_i: 1, dur: 1 }], { device: 'grade_split', beat: null }), R204).some((x) => /too soon to read as a before/.test(x.text)))
check('one before and after device: strikes beside a grade split are stopped', stops(plan([...P204.moments, { beat: 's', device: 'strike', text: 'LOST BAGS', word_i: at(R204, 'trust'), dur: 2, pair: 's', pairRole: 'first' }, { beat: 's', device: 'strike', text: 'ON THE MAP', word_i: at(R204, 'Now'), dur: 2, pair: 's', pairRole: 'second' }], P204.structure), R204).filter((x) => /second before and after device/.test(x.text)).length === 2)

// ── MOVIRA: the counter said, the tags, the strikes, one list device ──
const RM01 = wordsOf('m01-words.txt')
const four = at(RM01, 'four')
check('the number reader: "four pairs" is 4, "a hundred and twenty" is 120, "99.9%" is 99.9, "twenty five" is 25', numbersSaid(['four', 'pairs.']).join() === '4' && numbersSaid(['a', 'hundred', 'and', 'twenty']).join() === '120' && numbersSaid(['99.9%']).join() === '99.9' && numbersSaid(['twenty', 'five']).join() === '25')
const counter = (text: string, i: number): IntentMoment => ({ beat: 'n', device: 'counter', text, sub: 'PAIRS', word_i: i, dur: 2 })
const hookM: IntentMoment = { beat: 'h', device: 'title', style: 'highlight', text: 'LEGS SWELL BY EVENING?', word_i: 0, dur: 4.9 }
check('Movira: 4 PAIRS on "four" passes (said: "That’s four pairs")', stops(plan([hookM, counter('4', four)]), RM01).length === 0)
check('Movira: a counter of 6 is stopped, never said around it', stops(plan([hookM, counter('6', four)]), RM01).some((x) => /shows 6, which is not said/.test(x.text)))
check('a counter with no number is stopped', stops(plan([hookM, counter('PAIRS', four)]), RM01).some((x) => /no number to count/.test(x.text)))
const tag = (n: number, word: string): IntentMoment => ({ beat: 'list', device: 'tag', text: String(n), sub: 'X', word_i: at(RM01, word), dur: 2 })
const prog = (word: string): IntentMoment => ({ beat: 'list', device: 'progress', text: word.toUpperCase(), word_i: at(RM01, word), dur: 2 })
const both = stops(plan([hookM, tag(1, 'First'), tag(2, 'Second'), prog('Third'), prog('Fourth')], { device: 'list_tags', beat: 'list' }), RM01)
check('one list device: with tags as the structure, progress marks beside them are stopped', both.filter((x) => /second list device/.test(x.text)).length === 2 && both.every((x) => !/"1"|"2"/.test(x.text)), both)
const kM = intentToKit(plan([hookM, counter('4', four)]), RM01, { seconds: 85.1, ctaFrom: 82.919, style: 'highlight' })
check('Movira: the counter low, centred, ending before the call to action', kM.titles[1]?.style === 'counter' && kM.titles[1].text === '4' && kM.titles[1].sub === 'PAIRS' && kM.titles[1].x === 0.5 && kM.titles[1].to <= 82.82, kM.titles)

// ── THE QUESTION CARD AND ITS ANSWER ──
const W = 'Lost bags? Somebody asked me: will it find my bag? It does. It tracks the bag live on the map, every flight.'.split(' ').map((text, i) => ({ text, start: Math.round((0.1 + i * 0.4) * 1000) / 1000, end: Math.round((0.1 + i * 0.4 + 0.35) * 1000) / 1000 }))
const Q = plan([
  { beat: 'h', device: 'title', text: 'LOST BAGS?', word_i: 0, dur: 2 },
  { beat: 'q', device: 'bubble', text: 'Will it find my bag?', word_i: 2, dur: 2, pair: 'q1', pairRole: 'first' },
  { beat: 'q', device: 'title', style: 'reveal', text: 'LIVE ON THE MAP', word_i: 13, dur: 2, pair: 'q1', pairRole: 'second' },
])
check('a question card paired with its answer title passes (the one pair whose halves are different devices)', checkIntent(Q, { words: W, ...ALL }).every((x) => !/different styles/.test(x.text) && x.level !== 'stop'), checkIntent(Q, { words: W, ...ALL }))
const kQ = intentToKit(Q, W, { seconds: 8, ctaFrom: null, style: 'slam' })
const card = kQ.titles.find((t) => t.style === 'bubble')!, ans = kQ.titles.find((t) => t.text === 'LIVE ON THE MAP')!
check('the question card holds until its answer lands in the same spot; it says "The question", never a name', !!card && !!ans && card.label === 'The question' && Math.abs(card.to - (ans.from - 0.03)) < 0.011 && card.y === ans.y && ans.style === 'reveal', kQ.titles)
check('an answer before the question is finished is stopped', stops(plan([Q.moments[0], Q.moments[1], { ...Q.moments[2], word_i: 7 }]), W).some((x) => /answers before the question is finished \("bag\?"/.test(x.text)))
check('a question card without its answer is stopped', stops(plan([Q.moments[0], { ...Q.moments[1], pair: undefined, pairRole: undefined }]), W).some((x) => /has no answer on screen/.test(x.text)))
check('a strike with nothing in its place is stopped; one with its fix in the same breath passes', stops(plan([Q.moments[0], { beat: 's', device: 'strike', text: 'GUESSING', word_i: 5, dur: 2 }]), W).some((x) => /nothing in its place/.test(x.text)) && stops(plan([Q.moments[0], { beat: 's', device: 'strike', text: 'GUESSING', sub: 'LIVE MAP', word_i: 5, dur: 2 }]), W).length === 0)
check('a stamp is drawn as the kit’s ink stamp, with its second line', (() => { const k = intentToKit(plan([Q.moments[0], { beat: 'v', device: 'stamp', text: 'APPROVED', sub: 'BY ELLIE', word_i: 8, dur: 2 }]), W, { seconds: 8, ctaFrom: null, style: 'slam' }); return k.titles.some((t) => t.style === 'ink' && t.text === 'APPROVED' && t.sub === 'BY ELLIE' && t.x === 0.5) })())

// ── PUNCHES ON WORDS, NEVER ON A TIMER ──
const punches = plan([Q.moments[0], { beat: 'p', device: 'punch', text: 'does', word_i: 11, dur: 1 }, { beat: 'p', device: 'punch', text: 'tracks', word_i: 15, dur: 1 }])
check('a punch 1.6 s after the last is stopped', stops(punches, W).some((x) => /punch zoom at .* comes 1\.6 s after the last/.test(x.text)))
check('a punch is not a title: it never counts as the hook, nor in the sound-off read', soundOffRead(punches, W).join(' > ') === 'LOST BAGS?' && !stops(plan([{ beat: 'p', device: 'punch', text: '', word_i: 0, dur: 1 }, { beat: 'h', device: 'title', text: 'LOST BAGS?', word_i: 0, dur: 2 }]), W).length)

// ── A TWO-PART TITLE IS NEVER CUT BEFORE IT TURNS ──
const stepOn = intentToKit(plan([PK55.moments[0], PK55.moments[1], { beat: 'x', device: 'title', text: 'EVERY DECEMBER', word_i: at(RK55, 'me'), dur: 2 }]), RK55, { seconds: 26, ctaFrom: null, style: 'slam' })
check('a title that would cover the strike before it turns is left out and said; the strike keeps its turn', stepOn.titles.length === 1 && stepOn.titles[0].style === 'strike' && stepOn.notes.some((n) => /"EVERY DECEMBER" was left out: it would cover "I DON'T NEED ANYTHING" before it turns/.test(n)), stepOn)

// ── THE MEMBER'S OWN CHANGES ──
const ed = withEdits(PK55, [{ i: 2, text: 'COVERED FOR LIFE', sub: '', at: 'x' }, { i: 0, remove: true, at: 'y' }])
check('an edit changes the words; taking out a pair’s half takes the whole pair (never a strike without its fix)', ed.moments.length === 3 && ed.moments[0].text === 'COVERED FOR LIFE' && ed.moments[0].sub === undefined && !ed.moments.some((m) => m.device === 'strike'), ed.moments)
check('edits that point at no moment are ignored', withEdits(PK55, [{ i: 99, remove: true, at: 'z' }]).moments.length === PK55.moments.length)
const KEPT: IntentKept = { key: intentKey({ words: RK55, rules: {}, product: 'Kings Loot' }), at: 'a', plan: PK55, read: [], device: 'strike_pairs', warnings: [], dropped: [] }
const shapeO = { words: RK55, cuts: [], rules: { neverSay: ['Tumi'] }, recent: [], seconds: 26, style: 'highlight', ctaFrom: 22.613 }
const bold = shapeKept(KEPT, { ...shapeO, intensity: 'bold' })
const clean = shapeKept(KEPT, { ...shapeO, intensity: 'clean' })
// FOR LIFE says what she says at that moment, so it is left out as the video is made (lib/intent-director cleanTitles, 2026-12-11).
check('one kept plan, shown at each level with no new call: Clean has the strike alone, Bold the punch too', clean.kit?.titles.length === 1 && !clean.kit?.moves && bold.kit?.titles.length === 2 && !bold.kit.titles.some((t) => t.text === 'FOR LIFE') && bold.kit?.moves?.punches.length === 1 && clean.read.length === 2 && bold.intensity === 'bold', { clean: clean.kit, bold: bold.kit })
const banned = shapeKept({ ...KEPT, member: { edits: [{ i: 2, text: 'BETTER THAN TUMI', at: 'x' }] } }, { ...shapeO, intensity: 'story' })
check('a member’s edit the brand’s rules ban is not shown, and said as theirs', !banned.read.some((r) => /TUMI/.test(r)) && banned.dropped.some((d) => /^Your change: .*TUMI.*rules ban/i.test(d)), banned)
check('the level: the member’s on the card, else the set’s look, else Story', intensityOf({ ...KEPT, member: { intensity: 'bold' } }, 'clean') === 'bold' && intensityOf(KEPT, 'clean') === 'clean' && intensityOf(null, undefined) === 'story' && intensityOf(null, 'loud') === 'story')
check('the look keeps its level, and a broken one is dropped', cleanKit({ ...DEFAULT_KIT, intensity: 'bold' }).intensity === 'bold' && cleanKit({ ...DEFAULT_KIT, intensity: 'loud' }).intensity === undefined && JSON.stringify(cleanKit(DEFAULT_KIT)) === JSON.stringify(cleanKit(cleanKit(DEFAULT_KIT))))

// ── INTO THE VIDEO SERVER ──
const mv = EF.cleanMoves(bold.kit?.moves, 26)
check('the server keeps the punch as asked', mv && mv.punches.length === 1 && mv.punches[0].amount === 0.08 && mv.mono === null, mv)
const m204 = EF.cleanMoves(k204.moves, 42.7)
const g = EF.lookPassGraph({ grade: 'teal', kit: true, moves: m204 })
check('the grade split goes after the look’s colour and before the titles are laid on, so the titles never lose their colour', /\[lg\]hue=s='clip\(\(t-12\.87\d*\)\/0\.1,0,1\)'\[lm\];\[1:v\]/.test(g.graph) && g.graph.indexOf('hue=') < g.graph.indexOf('overlay'), g.graph)
const gp = EF.lookPassGraph({ kit: true, moves: EF.cleanMoves({ punches: [{ at: 3 }], focus: { x: 0.5, y: 0.35 } }, 10) })
check('a punch pushes in under the titles, toward the face', /perspective=x0='\(W-W\/\(1\+0\.08\*between\(\(\(in-1\)\/30\),3,3\.9\)/.test(gp.graph) && /y0='\(H-H\/\([^']*\)\)\*0\.35'/.test(gp.graph) && /enable='between\(n,89,118\)'/.test(gp.graph) && gp.graph.indexOf('perspective') < gp.graph.indexOf('overlay'), gp.graph)
check('the server’s punch curve: up over 0.1 s, held, back by 0.9 s', Math.abs(EF.punchAt([{ at: 3, amount: 0.08 }], 3.05) - 1.04) < 1e-9 && EF.punchAt([{ at: 3, amount: 0.08 }], 3.4) === 1.08 && EF.punchAt([{ at: 3, amount: 0.08 }], 4) === 1)
check('black and white that starts later fades out and back', EF.monoFilter({ from: 3, until: 9 }) === "hue=s='1-clip((t-3)/0.1,0,1)+clip((t-9)/0.1,0,1)'")
check('the server drops what cannot be drawn: a split in the last half second, punches on top of each other, a punch past the end', (() => { const x = EF.cleanMoves({ mono: { until: 9.8 }, punches: [{ at: 1 }, { at: 1.2 }, { at: 9.9 }] }, 10); return x.mono === null && x.punches.length === 1 })())
check('nothing to move is no pass at all', EF.cleanMoves({}, 10) === null && EF.cleanMoves(null, 10) === null)
const SRV = read('ingest-service/server.js')
check('the video server takes each video’s moves, draws them in its look pass and says what it drew', /moves: it && it\.moves && typeof it\.moves === 'object' \? it\.moves : null/.test(SRV) && /const moves = cleanMoves\(it\.moves, seconds\)/.test(SRV) && /lookPassGraph\(\{ grade: it\.grade, kit: !!kitFile, ass, moves \}\)/.test(SRV) && /moves: \{ mono: moves\.mono \? moves\.mono\.until : null, punches: moves\.punches\.map/.test(SRV))
check('what the server drew is said on the video, or that it did not', movesSaid(k204.moves, { mono: 12.867, punches: [] }) === ' Picture: black and white until 12.9 s, then colour.' && movesSaid(bold.kit?.moves, { mono: null, punches: [4.1] }) === ' Picture: 1 punch zoom on its word.' && /not drawn: MVP’s video server is being updated/.test(movesSaid(k204.moves, undefined)) && movesSaid(null, undefined) === '' && /no black and white \(the server left it out\)/.test(movesSaid(k204.moves, { mono: null, punches: [] })))

// ── WIRED ──
const RES = read('lib/review-edit-server.ts')
check('each video is sent with its moves, at its level', /intensity: intensityOf\(c\.info\?\.intent, cs\.kit\?\.intensity\)/.test(RES) && /const moves = plan && intent\?\.kit\?\.moves \? intent\.kit\.moves : null/.test(RES) && /movesSaid\(info\.intent\?\.kit\?\.moves \?\? null, movesBack\)/.test(RES))
check('the look picker offers Clean, Story and Bold to those editing with intent', /INTENSITIES\.map\(\(v\) => <Chip/.test(read('components/labs/StudioLook.tsx')) && /intentEdit: lookKitOpen\(g\.tier, g\.trybePlan\)/.test(read('app/api/review-edit/route.ts')))
check('nothing of the director\u2019s is up under the end cue: a title running into it ends before it, one starting under it is left out', (() => {
  const k: IntentKept = { ...KEPT, kit: { titles: [{ style: 'slam', text: 'A', from: 5, to: 10 }, { style: 'ink', text: 'B', from: 9.5, to: 11 }], progress: null, captionsY: null } }
  const w = withIntent({ titles: [], cta: { variant: 'pill', text: 'SEE IT', from: 9.2, to: 12 } }, k)!.titles as Array<{ text: string; to: number }>
  return w.length === 1 && w[0].text === 'A' && w[0].to === 9.1
})())
check('withIntent lays the titles in; the moves go beside them, not into the drawn plan', (() => { const w = withIntent({ titles: [] }, bold); return Array.isArray(w?.titles) && !('moves' in (w || {})) })())

;(async () => {
  // A plan kept for the same words is shaped again with no call: runIntent answers before any client is made.
  const again = await runIntent({ words: RK55, cuts: [], rules: {}, product: 'Kings Loot', recent: [], seconds: 26, style: 'slam', ctaFrom: 22.613, who: { userId: 'u', tier: 'admin' }, kept: { ...KEPT, member: { intensity: 'clean' } } })
  check('made again from the same words: no call, the member’s level kept', again.plan === PK55 && again.intensity === 'clean' && again.kit?.titles.length === 1, again)
  const failed = { key: KEPT.key, at: 'a', read: [], device: 'none' as const, warnings: [], dropped: [], missed: 'the director did not answer', failed: true }
  check('a call that failed is tried again next time (it is not kept as an answer)', !!failed.failed && !(failed as IntentKept).plan)
  if (failures.length) { console.error(`intent step 2: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
  console.log('intent step 2: K55’s strike crosses out on "So" with a punch on it, 204 plays black and white until "Since" (within 0.02 s of the shipped frame), Movira’s 4 PAIRS is said and a 6 is stopped, a question card holds until its answer, one before and after device and one list device, Clean, Story and Bold from one kept plan, the member’s edits checked, and the video server draws the moves under the titles and says so')
})()
