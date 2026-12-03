// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EDITING WITH INTENT (docs/video-specs/intent-editing-prompt.md, section 14):
// the director's contract and checks, on the three worked examples of section
// 10. The words are the quoted transcripts, timed evenly (204's "Since" put at
// 13.0 s as quoted); Movira's is put together from the lines quoted in
// sections 4.2 and 10.3. What was shipped is each example's "Shown", as
// quoted. With the real words.json the times change, not the checks.

import { spotBeats, ctaStart, intentSystem, intentInput, INTENT_TOOL, readIntent, checkIntent, soundOffRead, DRAWN_TODAY, MOMENT_DEVICES, type IntentWord, type IntentPlan, type SpottedBeat } from '../lib/intent-director'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 400)}` : ''}`) }

/** Words of a transcript, timed evenly from 0.1 s, `at` putting word `i` at `t`. */
function timed(text: string, at?: { i: number; t: number }, wps = 2.7): IntentWord[] {
  const toks = text.split(/\s+/).filter(Boolean)
  const step = at ? (at.t - 0.1) / at.i : 1 / wps
  return toks.map((x, i) => ({ text: x, start: Math.round((0.1 + i * step) * 100) / 100, end: Math.round((0.1 + i * step + step * 0.85) * 100) / 100 }))
}
const idx = (ws: IntentWord[], word: string, nth = 1) => { let n = 0; return ws.findIndex((w) => w.text.toLowerCase().replace(/[^a-z0-9+]/g, '') === word.toLowerCase() && ++n === nth) }
const find = (spotted: SpottedBeat[], type: string) => spotted.find((b) => b.type === type)

// ── 204 (Seb, selfie): BEFORE in black and white, AFTER in colour on "Since" ──
const T204 = "Before, I dropped our suitcase at the counter, and that was the last I knew of it, until we landed. Two flights, a connection, and a lot of trust in people I've never met. I'd walk the baggage claim with my fingers crossed the whole way. Since, it's a totally different trip for me. The bridge was a NOBL Air Tracker. Set up in under a minute, tab out, paired in the app and into the suitcase. Now I can see the bag live on the map. I get an alert when it moves and when it arrives. It works on iPhone and Android. You got a trip coming up? Don't sleep on this."
const since = T204.split(/\s+/).findIndex((w) => w === 'Since,')
const W204 = timed(T204, { i: since, t: 13.0 })
const s204 = spotBeats(W204)
const ba = find(s204, 'before_after')
check('204: the word cues find the before and after, turning on "Since" at 13.0 s, as shipped', !!ba && ba.anchors[0].i === 0 && W204[ba.anchors[1].i].text === 'Since,' && Math.abs(W204[ba.anchors[1].i].start - 13) < 0.01, s204)
check('204: no belief to turn is read into "a lot of trust"', !s204.some((b) => b.type === 'myth_truth'), s204)
check('204: the question near the end is found', s204.some((b) => b.type === 'question' && /got|you/i.test(b.anchors[0].word)), s204.map((b) => b.type))
const P204: IntentPlan = {
  beats: [{ id: 'b1', role: 'hook', type: 'before_after', start: 0.1, end: 13, anchors: [{ role: 'before', word: 'Before', i: 0 }, { role: 'after', word: 'Since', i: since }], why: 'Before/Since turn at 13.0 s' }],
  structure: { device: 'grade_split', beat: 'b1', params: { grade: 'mono', until_word_i: since } },
  moments: [{ beat: 'b1', device: 'label_pair', style: 'tape', text: 'BEFORE', word_i: 0, dur: 2.2, pair: 'p1', pairRole: 'first' }, { beat: 'b1', device: 'label_pair', style: 'tape', text: 'AFTER', word_i: since, dur: 2.2, pair: 'p1', pairRole: 'second' }],
  inserts: [], skipped: [],
}
const i204 = checkIntent(P204, { words: W204, devices: [...MOMENT_DEVICES] })
check('204 as shipped passes every check', !i204.some((x) => x.level === 'stop'), i204)
check('204 read with the sound off: BEFORE, AFTER', soundOffRead(P204, W204).join(' > ') === 'BEFORE > AFTER')

// ── K55 (Michelle, selfie with B-roll): the strike as the hook ──
const TK55 = "Every December my husband tells me I don't need anything. So this year he's getting something he'll use every trip, the Kings Loot Carry-On Plus. Kings Loot has it covered for life against functional defects. It packs seven plus days, with mesh divider on one side and compression straps on the other. The handle adjusts to his height and the four wheels spin in a full circle. For the guy who doesn't need anything: KingsLoot.com."
const WK55 = timed(TK55)
const sK55 = spotBeats(WK55)
check('K55: the belief to turn is found on "tells", where the shipped strike starts', sK55.some((b) => b.type === 'myth_truth' && b.anchors[0].word === 'tells'), sK55)
check('K55: "covered for life" is found as a claim with terms (fine print from that word)', sK55.some((b) => b.type === 'claim_terms' && b.anchors[0].word === 'covered'))
check('K55: "seven plus days" is found as a number (shipped as a 7+ DAYS sticker)', sK55.some((b) => b.type === 'number' && b.anchors[0].word === 'seven'))
const PK55: IntentPlan = {
  beats: [{ id: 'b1', role: 'hook', type: 'myth_truth', start: 0.1, end: 6, anchors: [{ role: 'myth', word: 'tells', i: idx(WK55, 'tells') }, { role: 'truth', word: 'something', i: idx(WK55, 'something') }], why: 'I do not need anything, turned' }],
  structure: { device: 'strike_pairs', beat: 'b1' },
  moments: [
    { beat: 'b1', device: 'strike', style: 'marker', text: "I DON'T NEED ANYTHING", word_i: idx(WK55, 'tells'), dur: 2.4, pair: 'p1', pairRole: 'first' },
    { beat: 'b1', device: 'strike', style: 'marker', text: 'HE NEEDS THIS', word_i: idx(WK55, 'something'), dur: 2.2, pair: 'p1', pairRole: 'second' },
    { beat: 'b2', device: 'title', style: 'highlight', text: 'COVERED FOR LIFE', word_i: idx(WK55, 'covered'), dur: 2, },
    { beat: 'b3', device: 'title', style: 'sticker', text: '7+ DAYS', word_i: idx(WK55, 'seven'), dur: 1.8 },
  ],
  inserts: [], skipped: [{ beat: 'b5', why: 'the callback CTA already says it in words' }],
}
const iK55 = checkIntent(PK55, { words: WK55, devices: [...MOMENT_DEVICES], rules: { noPrices: true } })
check('K55 as shipped passes (the strike repeats the words on purpose: it is shown crossed out)', !iK55.some((x) => x.level === 'stop') && !iK55.some((x) => /repeats what is said/.test(x.text) && /NEED ANYTHING/.test(x.text)), iK55)
check('K55 has no title on its first words, and the check says so (the shipped strike starts on "tells", word 4)', iK55.some((x) => /No title on the hook/.test(x.text)), iK55)
check('K55 read with the sound off', soundOffRead(PK55, WK55).join(' > ') === "I DON'T NEED ANYTHING [crossed out] > HE NEEDS THIS > COVERED FOR LIFE > 7+ DAYS")

// ── MOVIRA M01 v2 (85 s, the creator's cut): 1 OF 5 tags and five strike pairs ──
const TM01 = "If your legs swell by evening, listen. These are my old compression socks. These are the Movira Bamboo. Let me show you the five main differences. First and the biggest, the compression. My old socks squeezed everywhere. These give gentle, graduated compression. Second, my old ones were a fight every morning. These just glide right up. Third, the old ones are stiff and scratchy. These are soft and breathable bamboo. Fourth, the old bands dig in. These leave no red marks. And fifth, my old ones come off by midday. And these stay on all day. Buy 2 pairs and get 2 completely free. That's four pairs. Link below."
const WM01 = timed(TM01, { i: TM01.split(/\s+/).length - 1, t: 84 })
const sM01 = spotBeats(WM01)
const list = find(sM01, 'list')
check('Movira: the count of five is found with all five ordinals, where the 1 OF 5 to 5 OF 5 tags were shipped', !!list && list.anchors.length === 6 && ['First', 'Second,', 'Third,', 'Fourth,', 'fifth,'].every((o, k) => list.anchors[k + 1].word === o), list)
check('Movira: the old against new pairs are found (the shipped strikes)', sM01.filter((b) => b.type === 'old_new').length >= 4, sM01.filter((b) => b.type === 'old_new').map((b) => b.anchors.map((a) => a.word)))
check('Movira: the deal’s numbers are found (shipped as a 4 / PAIRS counter)', sM01.some((b) => b.type === 'number' && /^(2|four)$/i.test(b.anchors[0].word)))
check('Movira: the call to action is found near the end', (ctaStart(WM01) ?? 0) > WM01[WM01.length - 10].start)
const tag = (n: number, word: string): IntentPlan['moments'][number] => ({ beat: 'list', device: 'tag', style: 'tape', text: `${n} OF 5`, word_i: idx(WM01, word), dur: 2 })
const strike = (pair: string, first: [string, string, number], second: [string, string, number]): IntentPlan['moments'] => [
  { beat: pair, device: 'strike', style: 'marker', text: first[0], word_i: idx(WM01, first[1], first[2]), dur: 2, pair, pairRole: 'first' },
  { beat: pair, device: 'strike', style: 'marker', text: second[0], word_i: idx(WM01, second[1], second[2]), dur: 2, pair, pairRole: 'second' },
]
const PM01: IntentPlan = {
  beats: [{ id: 'list', role: 'proof', type: 'list', start: 9, end: 60, anchors: list?.anchors ?? [], why: 'five differences' }],
  structure: { device: 'list_tags', beat: 'list' },
  moments: [
    { beat: 'hook', device: 'title', style: 'typewriter', text: 'IF YOUR LEGS SWELL BY EVENING...', word_i: 0, dur: 2.6 },
    tag(1, 'first'), ...strike('s1', ['SQUEEZES', 'squeezed', 1], ['gentle, ankle up', 'gentle', 1]),
    tag(2, 'second'), ...strike('s2', ['A FIGHT', 'fight', 1], ['glides right up', 'glide', 1]),
    tag(3, 'third'), ...strike('s3', ['SCRATCHY', 'scratchy', 1], ['soft bamboo', 'soft', 1]),
    tag(4, 'fourth'), ...strike('s4', ['DIGS IN', 'dig', 1], ['no red marks', 'leave', 1]),
    tag(5, 'fifth'), ...strike('s5', ['OFF BY MIDDAY', 'come', 1], ['on all day', 'stay', 1]),
    { beat: 'deal', device: 'counter', style: 'counter', text: '4', sub: 'PAIRS', word_i: idx(WM01, 'four'), dur: 2 },
  ],
  inserts: [], skipped: [],
}
const iM01 = checkIntent(PM01, { words: WM01, devices: [...MOMENT_DEVICES] })
check('Movira as shipped: no stop, 12 moments in 85 s (a pair counted once) is within the dose', !iM01.some((x) => x.level === 'stop') && !iM01.some((x) => /is busy/.test(x.text)), iM01)
check('Movira as shipped: the tags run past the call to action? No: the last tag ends before it', !iM01.some((x) => /runs into the call to action/.test(x.text)), iM01)

// ── WHAT THE CHECKS STOP ──
const bad = (p: Partial<IntentPlan>): IntentPlan => ({ beats: [], structure: { device: 'none', beat: null }, moments: [], inserts: [], skipped: [], ...p })
check('a BEFORE without its AFTER is stopped', checkIntent(bad({ moments: [{ beat: 'b', device: 'label_pair', style: 'tape', text: 'BEFORE', word_i: 0, dur: 2, pair: 'p', pairRole: 'first' }] }), { words: W204 }).some((x) => x.level === 'stop' && /no answer on screen/.test(x.text)))
check('an AFTER before its BEFORE is stopped', checkIntent(bad({ moments: [{ beat: 'b', device: 'label_pair', style: 'tape', text: 'BEFORE', word_i: since, dur: 2, pair: 'p', pairRole: 'first' }, { beat: 'b', device: 'label_pair', style: 'tape', text: 'AFTER', word_i: 3, dur: 2, pair: 'p', pairRole: 'second' }] }), { words: W204 }).some((x) => /lands before/.test(x.text)))
check('a word the video does not have is stopped', checkIntent(bad({ moments: [{ beat: 'b', device: 'title', text: 'X Y', word_i: 999, dur: 2 }] }), { words: W204 }).some((x) => x.level === 'stop' && /does not have/.test(x.text)))
check('a device MVP cannot draw yet is stopped', checkIntent(bad({ moments: [{ beat: 'b', device: 'bubble', text: 'WHAT IF?', word_i: 3, dur: 2 }] }), { words: W204, devices: DRAWN_TODAY }).some((x) => x.level === 'stop' && /cannot draw yet/.test(x.text)))
check('a title that repeats the words said then is flagged', checkIntent(bad({ moments: [{ beat: 'b', device: 'title', style: 'slam', text: 'BAGGAGE CLAIM', word_i: idx(W204, 'baggage'), dur: 2 }] }), { words: W204 }).some((x) => /repeats what is said/.test(x.text)))
check('a banned word, a price, a percent off and "free" are stopped', (() => {
  const r = checkIntent(bad({ moments: [{ beat: 'b', device: 'title', text: 'BEATS TILE', word_i: 2, dur: 2 }, { beat: 'b', device: 'title', text: 'ONLY $20', word_i: 3, dur: 2 }, { beat: 'b', device: 'title', text: '30% OFF', word_i: 4, dur: 2 }, { beat: 'b', device: 'title', text: 'GET 2 FREE', word_i: 5, dur: 2 }] }), { words: W204, rules: { neverSay: ['Tile'], noPrices: true, noPercentOff: true, noFree: true } }).filter((x) => x.level === 'stop').map((x) => x.text).join(' | ')
  return /rules ban\./.test(r) && /a price/.test(r) && /percent off/.test(r) && /"free"/.test(r)
})())
check('the same structural device as the last video is flagged', checkIntent({ ...P204 }, { words: W204, devices: [...MOMENT_DEVICES], recent: ['grade_split'] }).some((x) => /last video also used grade split/.test(x.text)))
check('too many moments is flagged as busy', checkIntent(bad({ moments: Array.from({ length: 12 }, (_, k) => ({ beat: 'b', device: 'title' as const, text: `T${k}`, word_i: k * 3, dur: 1 })) }), { words: W204 }).some((x) => /is busy/.test(x.text)))
check('a beat whose anchor word is not the word at its index is flagged', checkIntent(bad({ beats: [{ id: 'b1', role: 'turn', type: 'before_after', start: 0, end: 1, anchors: [{ role: 'after', word: 'Since', i: 5 }], why: '' }] }), { words: W204 }).some((x) => /fire on the wrong word/.test(x.text)))

// ── THE MODEL CALL ──
const sys = intentSystem()
check('the director is offered only what can be drawn today, and anchors by index', /Each moment is one device from this list only: title, label_pair, progress\./.test(sys) && /Anchor every moment by "word_i"/.test(sys) && /Never the device the last video used/.test(sys))
const inp = intentInput({ words: W204, cuts: [4.2, 13], rules: { neverSay: ['Tile'], noPrices: true }, product: 'NOBL Air Tracker', recent: ['strike_pairs'] })
check('its input: indexed, timed words, the cuts, the rules, the hints, no B-roll said, the last device', /0:Before,@0\.10/.test(inp) && /THE CUTS \(seconds\): 4\.20, 13\.00/.test(inp) && /never say Tile; no prices/.test(inp) && /before_after at 0\.10 s/.test(inp) && /NO B-ROLL/.test(inp) && /THE LAST VIDEOS USED: strike_pairs/.test(inp))
check('its answer is a tool, its required parts named', INTENT_TOOL.name === 'edit_with_intent' && JSON.stringify(INTENT_TOOL.input_schema.required) === '["beats","structure","moments"]')
const read = readIntent({ beats: [{ id: 'b1', role: 'nonsense', type: 'made_up', start: '1', end: 2, anchors: [{ word: 'Since', i: '46' }] }], structure: { device: 'fireworks' }, moments: [{ device: 'laser', text: 'A \u2014 B', word_i: 3.4, dur: 99 }, { device: 'title', text: '', word_i: 1 }] })
check('an answer is read and cleaned, never trusted', !!read && read.beats[0].role === 'proof' && read.beats[0].type === null && read.beats[0].anchors[0].i === 46 && read.structure.device === 'none' && read.moments.length === 1 && read.moments[0].device === 'title' && read.moments[0].text === 'A , B' && read.moments[0].word_i === 3 && read.moments[0].dur === 8)
check('an empty or broken answer is no plan', readIntent('not json') === null && readIntent({}) === null)

if (failures.length) { console.error(`intent director: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('intent director: the word cues find 204’s turn, K55’s belief, claim and number, Movira’s count of five and its old against new; the shipped plans pass the checks; a broken pair, a banned word, a repeated caption and an undrawable device are stopped')
