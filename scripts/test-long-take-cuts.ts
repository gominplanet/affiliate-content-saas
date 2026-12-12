// Run: npx tsx scripts/test-long-take-cuts.ts
// A LONG TAKE, EDITED (Seb, 2026-12-12: "too many jump cuts ... it also did
// not use the broll footage i had given it"). His body clip kept a 0.2 second
// "my" between a cut mistake and a cut pause, and its CTA opened on a 0.1
// second sliver: two stutters. Its four B-roll moments were all switched off
// by a check that called "glove wipes for cleaning coats" and "cleaning gloves
// for washing dogs" different products, and nothing on the card said so.
// Here: no piece under half a second where a short pause can be given back,
// B-roll slid over the jump cuts, the check that knows a glove is a glove, the
// card saying where B-roll went missing, and clips made before keeping the
// rules they were made with.
import { readFileSync } from 'node:fs'
import {
  keepSegments, withoutSilences, bridgeShort, insertsFor, overCut, renderSpec, linesOf, sharesProductWord, cleanSettings,
  PACE, MIN_PIECE, MAX_BRIDGE, COVER_REACH, CUT_RULES,
  type Word, type Segment, type Plan, type Shot,
} from '../lib/review-edit'
import { brollLeftWords, partBrollWhy, partBrollOf } from '../lib/studio-clips'

let fails = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`  ok  ${name}`)
  else { fails++; console.log(`  FAIL ${name}`, detail ?? '') }
}
const r2 = (n: number) => Math.round(n * 100) / 100
const show = (s: Segment[]) => s.map(([a, b]) => [r2(a), r2(b)])

/** Words said one after another from `from`, each 0.3 s with a 0.04 s gap. */
function say(text: string, from: number): Word[] {
  return text.split(' ').map((t, i) => ({ text: t, start: r2(from + i * 0.34), end: r2(from + i * 0.34 + 0.3) }))
}

console.log('No stutters')
{
  check('the rules', MIN_PIECE === 0.5 && MAX_BRIDGE === 0.8 && COVER_REACH === 1.2 && CUT_RULES === 2)
  // A line, a mistake (cut), then "my", a 0.45 s pause, and the rest: his body clip.
  const words = [...say('These glove wipes are awesome.', 0.5), ...say('My dog hates baths no wait.', 3.0), { text: 'my', start: 5.0, end: 5.15 }, ...say('vet actually loves them.', 5.6)]
  const lines = linesOf(words)
  const bad = lines.findIndex((l) => /wait/.test(l.text))
  check('the made up take reads as four lines, the mistake its own', lines.length === 4 && bad === 1, lines.map((l) => l.text))
  const cuts = [{ from: bad, to: bad, kind: 'mistake' as const, why: '' }]
  const before = keepSegments(words, lines, cuts, 8, PACE.trybe, [])
  const tidy = keepSegments(words, lines, cuts, 8, PACE.trybe, [], { tidy: true })
  const myPiece = (s: Segment[]) => s.find(([a, b]) => a <= 5.0 && b >= 5.1 && b < 5.5)
  check('before: "my" was a piece of its own, under half a second, between two cuts', before.length === 3 && !!myPiece(before) && myPiece(before)![1] - myPiece(before)![0] < MIN_PIECE, show(before))
  check('now: "my" runs on into "vet actually", the short pause kept', tidy.length === 2 && !myPiece(tidy) && tidy[1][0] <= 5.0 && tidy[1][1] > 6.5, show(tidy))
  // The same with the sound's own silence there: still one piece.
  const sil: Segment[] = [[5.15, 5.6]]
  const tidyS = keepSegments(words, lines, cuts, 8, PACE.trybe, sil, { tidy: true })
  check('and the silence in that pause is not cut again', tidyS.length === 2 && tidyS[1][0] <= 5.0 && tidyS[1][1] > 6.5, show(tidyS))
  check('without the rules, nothing changes for a video made before', JSON.stringify(keepSegments(words, lines, cuts, 8, PACE.trybe, sil)) === JSON.stringify(keepSegments(words, lines, cuts, 8, PACE.trybe, sil, { tidy: false })))
}
{
  // bridgeShort on its own.
  const j = bridgeShort([[0, 2], [3, 3.3], [3.6, 6]], [false, false, true])
  check('a short piece after a cut joins the next across a short pause', JSON.stringify(j) === JSON.stringify([[0, 2], [3, 6]]), j)
  const k = bridgeShort([[0, 2], [2.5, 2.8], [4, 6]], [false, true, true])
  check('it joins across the shorter of the two pauses', JSON.stringify(k) === JSON.stringify([[0, 2.8], [4, 6]]), k)
  const n = bridgeShort([[0, 2], [3, 3.3], [4.5, 6]], [false, false, true])
  check('a pause over MAX_BRIDGE is never given back', JSON.stringify(n) === JSON.stringify([[0, 2], [3, 3.3], [4.5, 6]]), n)
  const c = bridgeShort([[0, 2], [2.2, 2.5], [2.7, 6]], [false, false, false])
  check('a piece between two cuts (a mistake on each side) is never joined across a cut', c.length === 3, c)
  const m = bridgeShort([[0, 0.2], [0.4, 0.6], [0.8, 3]], [false, true, true])
  check('short pieces in a row join until each is long enough', JSON.stringify(m) === JSON.stringify([[0, 0.6], [0.8, 3]]), m)
}
{
  // The sound's own silences (withoutSilences).
  const cta: Segment[] = [[0.03, 5.0]]
  const sil: Segment[] = [[0.0, 0.5]]
  check('before: a CTA could open on a 0.1 second sliver', withoutSilences(cta, sil, PACE.trybe).length === 2, show(withoutSilences(cta, sil, PACE.trybe)))
  check('now: that pause is kept, so it opens on the words', withoutSilences(cta, sil, PACE.trybe, true).length === 1, show(withoutSilences(cta, sil, PACE.trybe, true)))
  const long = withoutSilences([[0, 5]], [[0.2, 1.8]], PACE.trybe, true)
  check('a long pause (over MAX_BRIDGE) is still cut, even beside a short piece', long.length === 2, show(long))
  const mid = withoutSilences([[0, 5]], [[2.0, 2.6]], PACE.trybe, true)
  check('a pause with plenty either side is cut as before', mid.length === 2 && r2(mid[0][1]) === 2.13 && r2(mid[1][0]) === 2.52, show(mid))
  const two = withoutSilences([[0, 6]], [[1.0, 1.5], [1.7, 2.2]], PACE.trybe, true)
  check('of two pauses close together, the one that would leave a sliver between them is kept', two.length === 2 && r2(two[1][0]) === 1.42, show(two))
  const apart = withoutSilences([[0, 6]], [[1.0, 1.5], [1.9, 2.4]], PACE.trybe, true)
  check('two pauses with more than half a second between them are both cut', apart.length === 3, show(apart))
}

console.log('B-roll over the jump cuts')
{
  const pace = PACE.trybe
  check('a moment with a cut under it stays where it is', overCut(4.5, 3, [6.0], 20, pace) === 4.5)
  const x = overCut(6.5, 3, [6.0], 20, pace)
  check('a moment just after a cut slides back the least it can to cover it', x < 6.5 && x >= 6.5 - COVER_REACH && 6.0 > x + 0.25 && 6.0 < x + 3 - 0.25, x)
  const y = overCut(4.0, 2, [6.6], 20, pace)
  check('a moment just before a cut slides on to cover it', y > 4.0 && 6.6 > y + 0.25 && 6.6 < y + 2 - 0.25, y)
  check('a cut out of reach leaves it where it is', overCut(4.0, 2, [9.0], 20, pace) === 4.0)
  check('never into the opening', overCut(2.0, 3, [1.0], 20, pace) === 2.0)
  check('never past the end', overCut(16.5, 3, [19.8], 20, pace) === 16.5)
  // Through insertsFor: one placement under a line near a cut.
  const words = [...say('one two three four five six seven eight', 0.2), ...say('nine ten eleven twelve thirteen fourteen', 5.0)]
  const lines = linesOf(words)
  const segs: Segment[] = [[0, 3.0], [4.8, 7.4]]
  const shots: Shot[] = [{ n: 0, start: 0, end: 6, what: 'the glove' }]
  const placements = [{ shot: 0, line: 1, why: '' }]
  const old = insertsFor(placements, shots, lines, segs, pace)
  const now = insertsFor(placements, shots, lines, segs, pace, true)
  check('before: the moment started after the jump cut, which showed on the face', old.length === 1 && old[0].at > 3.0, old)
  check('now: it slides back over the jump cut at 3 seconds', now.length === 1 && now[0].at < 3.0 - 0.25 && now[0].at + now[0].len > 3.25, now)
}

console.log('The rules a clip was made with')
{
  const words = [...say('These glove wipes are awesome.', 0.5), ...say('My dog hates baths no wait.', 3.0), { text: 'my', start: 5.0, end: 5.15 }, ...say('vet actually loves them.', 5.6)]
  const lines = linesOf(words)
  const plan: Plan = { cuts: [{ from: 1, to: 1, kind: 'mistake', why: '' }], keys: [], placements: [], title: '' }
  const settings = cleanSettings({ kind: 'trybe' })
  const base = { words, lines, plan, shots: [], duration: 8, settings, hasBroll: false, silences: [[5.15, 5.6]] as Segment[] }
  const old = renderSpec(base)
  const made = renderSpec({ ...base, rules: CUT_RULES })
  check('a clip that does not say its rules is worked out as before (its picture was cut that way)', old.segments.length === 3, old.segments)
  check('a clip made now is cut by the new rules', made.segments.length === 2, made.segments)
  check('and its captions follow its own cuts', made.words.length === words.length - 6 && old.words.length === made.words.length)
}

console.log('The same product, by its name')
{
  check('"glove wipes for cleaning coats" and "cleaning gloves for washing dogs" are the same', sharesProductWord('glove wipes for cleaning coats', 'cleaning gloves for washing dogs'))
  check('a fishing reel and a hoodie are not', !sharesProductWord('fishing reel', 'fishing hoodie on a boat'))
  check('sharing only what it does is not enough', !sharesProductWord('cleaning spray', 'cleaning brush'))
  check('sharing only who it is for is not enough', !sharesProductWord('dog shampoo', 'dog leash'))
  check('plurals and singulars meet (brushes, brush)', sharesProductWord('hair brushes', 'a brush on a table'))
  check('the product name also counts', sharesProductWord('PawkieTalkie Soft Bathing Glove Wipes', 'cleaning gloves for washing dogs'))
}

console.log('Where the B-roll went, said on the card')
{
  const b1 = partBrollOf({ studio_part: 'B1', broll_src: { url: 'x', name: 'broll.mp4' }, shots: [1, 2, 3, 4, 5, 6], plan: { placements: [{ off: true }, { off: true }, { off: true }, { off: true }] }, info: { brollCheck: { fits: false, talk: 'glove wipes for cleaning coats', shows: 'cleaning gloves for washing dogs' } } })
  const c1 = partBrollOf({ studio_part: 'C1', broll_src: { url: 'x' }, shots: [1, 2], plan: { placements: [] }, info: { brollCheck: { fits: true } } })
  const h1 = partBrollOf({ studio_part: 'H1', broll_src: null, shots: [], plan: { placements: [] }, info: {} })
  const said = brollLeftWords([h1, b1, c1])
  check('his video now says why its body and CTA show no B-roll', said === ' B-roll not used: B1, MVP judged the B-roll to be a different product (it saw cleaning gloves for washing dogs, you talk about glove wipes for cleaning coats); C1, MVP found no line in it to lay B-roll under.', said)
  check('a hook with no B-roll given says nothing', partBrollWhy(h1) === '')
  const used = partBrollOf({ studio_part: 'B2', broll_src: { url: 'x' }, shots: [1], plan: { placements: [{}, { off: true }] }, info: {} })
  check('some left off where the product is held up is said with how many', partBrollWhy(used) === '1 of its 2 B-roll moments left off where you hold the product up to the camera', partBrollWhy(used))
  const all = partBrollOf({ studio_part: 'B3', broll_src: { url: 'x' }, shots: [1], plan: { placements: [{}] }, info: {} })
  check('a part that used all of its B-roll says nothing', brollLeftWords([all]) === '')
  const vo = partBrollOf({ studio_part: 'B4', broll_src: { url: 'x' }, shots: [], plan: { placements: [] }, info: { voiceover: true } })
  check('a voiceover (its B-roll is its picture) is never said to be missing B-roll', partBrollWhy(vo) === '')
  const single = brollLeftWords([partBrollOf({ broll_src: { url: 'x' }, shots: [], plan: { placements: [] }, info: {} })])
  check('a video made on its own names no part', single === ' B-roll not used: MVP found no shots it could use in its B-roll.', single)
  check('no dashes in what is said', !/[–—]|\s-\s/.test(said + single))
}

console.log('Wired in')
{
  const S = readFileSync('lib/review-edit-server.ts', 'utf8')
  const P = readFileSync('lib/review-edit-plan.ts', 'utf8')
  check('the product check is not run in a Video Builder set', /shots\.length && !row\.studio_brand_id \? await brollFits\(/.test(S))
  check('the check keeps B-roll that names the same kind of thing', /sharesProductWord\(talk, shows\)/.test(P) && /fits: raw\.same !== false \|\| named/.test(P))
  check('a video is made by the current rules and says so', /rules: CUT_RULES(, whole: makingLong)? \}\)/.test(S) && /captionCheck: undefined, cutRules: CUT_RULES \}/.test(S))
  check('a video put together from clips works each out by the rules it was made with', /silences: p\.info\?\.review\?\.silences \?\? \[\], rules: p\.info\?\.cutRules(, whole: !!p\.info\?\.longTake && !vo)? \}\)/.test(S))
  check('the finished note says where B-roll went missing', /const brollLeft = await brollLeftOf\(db, row as EditRow, userId\)/.test(S) && /\$\{from\}(\$\{longNote\})?\$\{brollLeft\}/.test(S))
}

console.log(fails ? `\n${fails} failed` : '\nall passed')
process.exit(fails ? 1 : 0)
