// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EDITING WITH INTENT, STEP 7: THE MEMBER'S REVIEW (intent-editing-prompt.md
// section 13: "The member can accept it, swap the device, edit the text, or
// remove it. Show the sound-off read ... before a render is spent. An
// intensity setting ... Log every change a member makes to a treatment. When
// the same change repeats, it becomes a rule"). On the real K55 words.

import { readFileSync } from 'node:fs'
import { reviewRows, previewRead, cleanEdits, logEntries, learnedRules, packWords, unpackWords, editLogKey, RULE_AFTER, DEVICE_WORDS, type EditLogEntry } from '../lib/intent-review'
import { withEdits, intentInput, MOMENT_DEVICES, type IntentWord, type IntentPlan } from '../lib/intent-director'
import { stillsAt } from '../lib/intent-run'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 600)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const wordsOf = (f: string): IntentWord[] => read('docs/video-specs/examples/' + f).trim().split(' | ').map((x) => { const m = /^(.*) (\S+) (\S+)$/.exec(x.trim())!; return { text: m[1], start: Number(m[2]), end: Number(m[3]) } })
const at = (ws: IntentWord[], t: string) => ws.findIndex((w) => w.text.replace(/[^\p{L}\p{N}']/gu, '').toLowerCase() === t.toLowerCase())

const RK = wordsOf('k55-words.txt')
const so = at(RK, 'So')
const P: IntentPlan = { beats: [{ id: 'b1', role: 'hook', type: 'myth_truth', start: 0.03, end: 5.1, anchors: [], why: 'turned on So' }], structure: { device: 'strike_pairs', beat: 'b1' }, inserts: [], skipped: [], moments: [
  { beat: 'b1', device: 'strike', text: "I DON'T NEED ANYTHING", word_i: 0, dur: 2.4, pair: 'p', pairRole: 'first' },
  { beat: 'b1', device: 'strike', text: 'HE NEEDS THIS', word_i: so, dur: 2.2, pair: 'p', pairRole: 'second' },
  { beat: 'b2', device: 'title', style: 'highlight', text: 'FOR LIFE', word_i: at(RK, 'covered'), dur: 2 },
  { beat: 'b3', device: 'counter', text: '7+', sub: 'DAYS PACKED', word_i: at(RK, 'seven'), dur: 1.8 },
  { beat: 'b1', device: 'punch', text: 'So', word_i: so, dur: 1 },
] }

// ── THE ROWS ON THE CARD ──
const rows = reviewRows(P, RK, 'story', [])
check('every moment the editor chose, in time order, named as the member reads it', rows.map((r) => r.name).join(', ') === 'Strike, Strike, Punch zoom, Title, Counter' && rows[0].at === 0 && rows.every((r, k) => k === 0 || rows[k - 1].at <= r.at), rows.map((r) => [r.name, r.at]))
check('each says its level, and whether it shows at the video’s level (the punch is Bold, so not at Story)', rows[0].level === 'clean' && rows[0].shows && rows.find((r) => r.device === 'punch')!.level === 'bold' && !rows.find((r) => r.device === 'punch')!.shows && rows.find((r) => r.device === 'counter')!.level === 'story')
check('a pair’s halves point at each other; only a plain title can be swapped for a stamp or restyled', rows[0].pairWith === 1 && rows[1].pairWith === 0 && rows[0].swap.length === 0 && rows.find((r) => r.device === 'title')!.swap.join() === 'title,stamp' && rows.find((r) => r.device === 'title')!.styles.length === 7 && rows.find((r) => r.device === 'counter')!.swap.length === 0)
check('every device has a name for the member', MOMENT_DEVICES.every((d) => !!DEVICE_WORDS[d]))

// ── THE READ BEFORE ANYTHING IS MADE ──
// FOR LIFE says what she says at that moment: left out as the video is made, so not in the preview (cleanTitles, 2026-12-11).
check('the read at Story', previewRead(P, RK, 'story', []).join(' > ') === "I DON'T NEED ANYTHING [crossed out] > HE NEEDS THIS > 7+ (DAYS PACKED)", previewRead(P, RK, 'story', []))
check('the read at Clean: the strike alone', previewRead(P, RK, 'clean', []).join(' > ') === "I DON'T NEED ANYTHING [crossed out] > HE NEEDS THIS")
const edited = [{ i: 2, text: 'COVERED FOR LIFE', at: '' }, { i: 3, remove: true, at: '' }]
check('the read with the member’s changes, as they type', previewRead(P, RK, 'story', edited).join(' > ') === "I DON'T NEED ANYTHING [crossed out] > HE NEEDS THIS > COVERED FOR LIFE")
const r2 = reviewRows(P, RK, 'story', [{ i: 1, remove: true, at: '' }])
check('taking out one half of a pair shows both as out', r2[0].removed && r2[1].removed && !r2.find((r) => r.device === 'title')!.removed)

// ── THE CHANGES, CLEANED ──
const ce = cleanEdits([{ i: 2, text: 'FOR LIFE \u2014 COVERED', style: 'slam' }, { i: 99, remove: true }, { i: 3, text: '7+' }, { i: 0, device: 'stamp' }, { i: 2, device: 'stamp' }, { i: 4, remove: true }, 'nonsense', { i: 3, sub: 'x'.repeat(90) }], P, 't')
check('cleaned: no dashes, no moment the plan lacks, nothing unchanged, a swap only where offered, words at most 60', ce.length === 4 && ce[0].text === 'FOR LIFE , COVERED' && ce[0].style === 'slam' && !ce.some((e) => e.i === 99) && !ce.some((e) => e.i === 0) && ce.some((e) => e.i === 2 && e.device === 'stamp') && ce.some((e) => e.i === 4 && e.remove) && ce.find((e) => e.i === 3)!.sub!.length === 60, ce)
const sw = withEdits(P, [{ i: 2, device: 'stamp', at: '' }, { i: 0, style: 'slam', at: '' }])
check('a title made a stamp is drawn as a stamp; a pair keeps its own device', sw.moments[2].device === 'stamp' && sw.moments[0].device === 'strike' && sw.moments[0].style === undefined)

// ── LOGGED, AND LEARNED FROM ──
const e1 = logEntries({ plan: P, edits: [{ i: 4, remove: true, at: 'a' }, { i: 2, text: 'COVERED', at: 'a' }], before: [], level: 'bold', levelBefore: 'story', video: 'v1', at: 'a' })
check('each change logged once: the removal, the new words, the level', e1.length === 3 && e1.some((x) => x.change === 'remove' && x.device === 'punch') && e1.some((x) => x.change === 'words' && x.before === 'FOR LIFE' && x.after === 'COVERED') && e1.some((x) => x.change === 'level' && x.after === 'bold'), e1)
check('saving again logs nothing new', logEntries({ plan: P, edits: [{ i: 4, remove: true, at: 'b' }, { i: 2, text: 'COVERED', at: 'b' }], before: [{ i: 4, remove: true, at: 'a' }, { i: 2, text: 'COVERED', at: 'a' }], level: 'bold', levelBefore: 'bold', video: 'v1', at: 'b' }).length === 0)
const punchOut = (video: string): EditLogEntry => ({ at: 'x', video, change: 'remove', device: 'punch' })
check(`a change becomes a rule once seen on ${RULE_AFTER} different videos, never from one video three times`, learnedRules([punchOut('a'), punchOut('b')]).length === 0 && learnedRules([punchOut('a'), punchOut('a'), punchOut('a')]).length === 0 && /took out the punch zoom on 3 videos/.test(learnedRules([punchOut('a'), punchOut('b'), punchOut('c')]).join()))
const many: EditLogEntry[] = [
  ...['a', 'b', 'c'].map((v) => ({ at: 'x', video: v, change: 'style' as const, device: 'title' as const, before: 'slam', after: 'tape' })),
  ...['a', 'b', 'c'].map((v) => ({ at: 'x', video: v, change: 'level' as const, device: null, before: 'story', after: 'clean' })),
  ...['a', 'b', 'c'].map((v, k) => ({ at: 'x', video: v, change: 'words' as const, device: 'title' as const, before: `THE BEST ONE EVER ${k}`, after: `BEST ${k}` })),
]
const lr = learnedRules(many)
check('a style kept, a level kept, shorter words, and their own rewrites as examples', lr.some((x) => /prefer tape for plain titles/.test(x)) && lr.some((x) => /chose Clean on 3 videos/.test(x)) && lr.some((x) => /keep titles shorter/.test(x)) && lr.some((x) => /"THE BEST ONE EVER 0" became "BEST 0"/.test(x)) && lr.every((x) => !/[\u2013\u2014]/.test(x)), lr)
check('the director reads the creator’s rules', /WHAT THIS CREATOR CHANGED ON EARLIER VIDEOS[^]*- They took out the punch zoom/.test(intentInput({ words: RK, cuts: [], rules: {}, product: 'X', learned: learnedRules([punchOut('a'), punchOut('b'), punchOut('c')]) })) && !/WHAT THIS CREATOR/.test(intentInput({ words: RK, cuts: [], rules: {}, product: 'X' })))
check('the log is kept per creator', editLogKey('u1') === 'intentedits:u1')

// ── THE WORDS KEPT SMALL, THE STILLS SHEET ──
const back = unpackWords(packWords(RK))
check('the words kept small come back the same', back.length === RK.length && back[so].text === 'So' && back[so].start === RK[so].start && unpackWords(null).length === 0)
check('the stills sheet: 0.7 s into each title, 0.3 s after the colour returns, at most 8, inside the video', JSON.stringify(stillsAt({ titles: [{ style: 'a', text: 'A', from: 0.1, to: 5 }, { style: 'b', text: 'B', from: 9, to: 9.5 }], progress: null, captionsY: null, moves: { mono: { from: 0, until: 12.87 }, punches: [] } }, 20)) === '[0.8,9.45,13.17]' && stillsAt({ titles: Array.from({ length: 12 }, (_, k) => ({ style: 'a', text: 'A', from: k, to: k + 2 })), progress: null, captionsY: null }, 30).length === 8)

// ── WIRED ──
const API = read('app/api/review-edit/route.ts'), RES = read('lib/review-edit-server.ts'), SRV = read('ingest-service/server.js'), CARD = read('components/labs/TrybeStudioVideos.tsx'), PANEL = read('components/labs/IntentReview.tsx')
check('the card’s action: changes cleaned, kept on the video, logged for the creator, made again from the kept plan on request', /if \(action === 'intent'\) \{/.test(API) && /cleanEdits\(body\.edits, kept\.plan, at\)/.test(API) && /editLogKey\(g\.userId\)/.test(API) && /\.slice\(-LOG_MAX\)/.test(API) && /status: 'waiting', attempts: 0/.test(API) && /sweepCombos\(db, \{ userId: g\.userId, ids: \[row\.id\] \}\)/.test(API))
check('the card gets the plan, the words and the member’s changes, and the stills sheet', /plan: r\.info\.intent\.plan \?\? null, words: r\.info\.intent\.words \?\? null, edits: r\.info\.intent\.member\?\.edits \?\? null/.test(API) && /r\.studio_role === 'combo' && r\.info\?\.qa\?\.sheet \? \{ qaSheet/.test(API))
check('the director gets the creator’s learned rules; the video server takes the stills sheet', /intensity: intensityOf\(c\.info\?\.intent, cs\.kit\?\.intensity\), learned,/.test(RES) && /qaStills: Array\.isArray\(it && it\.qaStills\)/.test(SRV) && /qaSheetArgs\(out, at, sheet\)/.test(SRV) && /stillsAt\(intent\.kit, all\.seconds\)/.test(RES))
check('the panel on the card, for those editing with intent, on videos with a plan', /canIntent && e\.studio\?\.role === 'combo' && e\.studio\.intent\?\.plan && \(/.test(CARD) && /action: 'intent', id: editId, intensity: level/.test(PANEL) && /Save and make it again/.test(PANEL) && /no new AI call/.test(PANEL) && !/[\u2013\u2014]/.test(PANEL.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')))
check('what MVP left out is listed on the card, never silently gone', /What MVP left out \(/.test(CARD))

if (failures.length) { console.error(`intent review: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('intent review: every moment on the card with its level, the read with the sound off before anything is made, changes cleaned (a pair goes whole, a swap only where offered), logged, and a change seen on three videos becomes a rule the director reads; made again from the kept plan, with a stills sheet')
