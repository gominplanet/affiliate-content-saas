// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EDITING WITH INTENT, STEP 1 (Seb, 2026-12-03: "start step 1, connecting
// the intent pass to the Video Builder in Labs, at one AI call per video").
// What the director chose, kept to what passes the checks, placed in the
// spots the renders use (intent-editing-prompt.pdf, page 13), laid into the
// look kit's plan, and shown on the video's card. On the real 204 and Movira
// words (docs/video-specs/examples).

import { readFileSync } from 'node:fs'
import { keepPassing, intentToKit, SLOTS, CAPTIONS_UNDER_LOW, type IntentWord, type IntentPlan } from '../lib/intent-director'
import { withIntent, intentKey, eachLimited, type IntentKept } from '../lib/intent-run'
import { canUsePreview } from '../lib/labs-preview'
import { VIDEO_EDITING_OFF } from '../lib/video-editing'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 500)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const EX = 'docs/video-specs/examples/'
const wordsOf = (f: string): IntentWord[] => read(EX + f).trim().split(' | ').map((x) => { const m = /^(.*) (\S+) (\S+)$/.exec(x.trim())!; return { text: m[1], start: Number(m[2]), end: Number(m[3]) } })
const W204 = wordsOf('204-words.txt'), WM01 = wordsOf('m01-words.txt')
const at = (ws: IntentWord[], text: string, nth = 1) => { let n = 0; return ws.findIndex((w) => w.text === text && ++n === nth) }

// ── 204: BEFORE and AFTER, the two paired labels drawable today ──
const since = at(W204, 'Since,')
const P204: IntentPlan = { beats: [], structure: { device: 'grade_split', beat: null }, inserts: [], skipped: [], moments: [
  { beat: 'b1', device: 'label_pair', style: 'tape', text: 'BEFORE', word_i: 0, dur: 2.2, pair: 'p1', pairRole: 'first' },
  { beat: 'b1', device: 'label_pair', style: 'tape', text: 'AFTER', word_i: since, dur: 2.2, pair: 'p1', pairRole: 'second' },
] }
const k204 = intentToKit(P204, W204, { seconds: 42.7, ctaFrom: 38.831, style: 'highlight' })
check('204: BEFORE from 0.1 s until AFTER lands on "Since" at 12.954 s, both high in one spot, as in the stills', k204.titles.length === 2 && k204.titles[0].text === 'BEFORE' && k204.titles[0].from === 0.1 && Math.abs(k204.titles[0].to - 12.92) < 0.02 && k204.titles[1].text === 'AFTER' && k204.titles[1].from === 12.95 && k204.titles.every((t) => t.y === SLOTS.label.y && t.x === 0.5 && t.style === 'tape'), k204)
check('204: nothing low, so the captions stay where they were', k204.captionsY === null && k204.progress === null)

// ── Movira v1-clean (the creator's pick), as a director plan of drawable moments ──
const tagAt = (n: number, word: string, sub: string): IntentPlan['moments'][number] => ({ beat: 'list', device: 'tag', text: String(n), sub, word_i: at(WM01, word), dur: 2.1 })
const PM01: IntentPlan = { beats: [], structure: { device: 'list_tags', beat: 'list' }, inserts: [], skipped: [], moments: [
  { beat: 'hook', device: 'title', style: 'highlight', text: 'LEGS SWELL BY EVENING?', word_i: 0, dur: 4.9 },
  tagAt(1, 'First', 'COMPRESSION'), tagAt(2, 'Second,', 'GLIDES ON'), tagAt(3, 'Third,', 'BAMBOO'), tagAt(4, 'Fourth,', 'TOP BAND'), tagAt(5, 'fifth,', 'ALL DAY'),
  { beat: 'deal', device: 'title', style: 'tape', text: 'BUY 2, GET 2 FREE', word_i: at(WM01, 'Buy'), dur: 3.9 },
] }
const kM = intentToKit(PM01, WM01, { seconds: 85.1, ctaFrom: 82.919, style: 'highlight' })
const hook = kM.titles[0]
check('Movira: the hook title up at 0.1 s, below the chin (as Movira\u2019s at 0.7 and K55\u2019s at 0.67), on two lines when one would run wide', hook.text === 'LEGS SWELL\nBY EVENING?' && hook.from === 0.1 && hook.y === SLOTS.hook.y && hook.y >= 0.6, hook)
const tags = kM.titles.filter((t) => t.y === SLOTS.tag.y && t.size === 0.045)
check('Movira: five list tags at the top left on their ordinals (9.79, 24.49, 34.78, 47.80, 58.99 s), small tape, as in still 04, moved in so none runs off the frame', tags.length === 5 && tags.every((t) => t.x! >= 0.2 && t.x! - (t.text.length * 0.045 * 0.9) / 2 >= 0.03) && [9.79, 24.49, 34.78, 47.8, 58.99].every((s, k) => Math.abs(tags[k].from - s) < 0.01) && tags.every((t) => t.style === 'tape' && t.size === 0.045 && t.y === SLOTS.tag.y) && tags[0].text === '1 COMPRESSION', tags)
const deal = kM.titles.find((t) => /BUY 2/.test(t.text))!
check('Movira: the deal sits low, ends before the call to action, and the captions move down under it', deal.y === SLOTS.low.y && deal.to <= 82.82 && kM.captionsY === CAPTIONS_UNDER_LOW, { deal, y: kM.captionsY })
check('two titles in one spot never overlap', (() => {
  const two = intentToKit({ ...PM01, moments: [{ beat: 'a', device: 'title', text: 'ONE', word_i: at(WM01, 'Movira'), dur: 6 }, { beat: 'b', device: 'title', text: 'TWO', word_i: at(WM01, 'swell'), dur: 2 }] }, WM01, { seconds: 85.1, ctaFrom: null, style: 'slam' })
  return two.titles.length === 2 && two.titles[0].to <= two.titles[1].from
})())
check('a progress bar: its marks named up front, ending before the call to action', (() => {
  const p = intentToKit({ ...PM01, moments: [{ beat: 'l', device: 'progress', text: 'COMPRESSION', word_i: at(WM01, 'First'), dur: 2 }, { beat: 'l', device: 'progress', text: 'BAMBOO', word_i: at(WM01, 'Third,'), dur: 2 }, { beat: 'l', device: 'progress', text: 'ALL DAY', word_i: at(WM01, 'fifth,'), dur: 2 }] }, WM01, { seconds: 85.1, ctaFrom: 82.919, style: 'slam' }).progress
  return !!p && p.marks.length === 3 && p.marks[0].text === 'COMPRESSION' && p.to <= 82.82 && p.from < p.marks[0].at
})())

// ── KEEP WHAT PASSES ──
const late: IntentPlan = { beats: [], structure: { device: 'none', beat: null }, inserts: [], skipped: [], moments: [
  { beat: 'h', device: 'title', style: 'slam', text: 'SWOLLEN BY EVENING', word_i: at(WM01, 'old'), dur: 2 },
  { beat: 'q', device: 'label_pair', style: 'tape', text: 'BEFORE', word_i: at(WM01, 'Second,'), dur: 2, pair: 'x', pairRole: 'first' },
  { beat: 'd', device: 'title', text: 'BEATS TILE', word_i: at(WM01, 'Third,'), dur: 2 },
  { beat: 'z', device: 'bubble', text: 'WHY NOT?', word_i: at(WM01, 'Fourth,'), dur: 2 },
] }
const kept = keepPassing(late, { words: WM01, rules: { neverSay: ['Tile'] } })
check('a late hook in the first sentence is moved to the first word; a BEFORE without its AFTER, a banned word and a question card without its answer are taken out, each said', !!kept.plan && kept.plan.moments.length === 1 && kept.plan.moments[0].word_i === 0 && kept.dropped.some((d) => /moved to the first word/.test(d)) && kept.dropped.some((d) => /"BEFORE" has no answer on screen/.test(d)) && kept.dropped.some((d) => /rules ban/.test(d)) && kept.dropped.some((d) => /question "WHY NOT\?" has no answer/.test(d)), kept)
check('a plan with nothing left is no plan: the video is made as before', keepPassing({ ...late, moments: [late.moments[2]] }, { words: WM01, rules: { neverSay: ['Tile'] } }).plan === null)

// ── INTO THE LOOK KIT'S PLAN ──
const base = { titles: [{ style: 'highlight', text: 'OLD HOOK', from: 0.1, to: 2 }], captions: { style: 'pop', words: [{ text: 'x', start: 0, end: 1 }] }, cta: { variant: 'pill', text: 'SHOP', from: 80, to: 85 } }
const keptM: IntentKept = { key: 'k', at: '2026-12-03T00:00:00Z', read: [], device: 'list_tags', warnings: [], dropped: [], kit: kM }
const merged = withIntent(base, keptM)!
check('the director’s hook takes the place of the old hook title; its titles, the end cue and the captions, moved down, all go', (merged.titles as Array<{ text: string }>).every((t) => t.text !== 'OLD HOOK') && (merged.titles as unknown[]).length === kM.titles.length && (merged.captions as { y: number }).y === 0.8 && (merged.cta as { text: string }).text === 'SHOP')
check('without intent the plan is untouched', withIntent(base, null) === base && withIntent(base, { ...keptM, kit: undefined, missed: 'x' }) === base)
check('a video made again from the same words and rules keeps its plan (its look and level are applied after); new words make a new key', intentKey({ words: W204, rules: {}, product: 'NOBL' }) === intentKey({ words: W204, rules: {}, product: 'NOBL' }) && intentKey({ words: W204, rules: {}, product: 'NOBL' }) !== intentKey({ words: W204.slice(1), rules: {}, product: 'NOBL' }))

// ── WIRED ──
const SRV = read('lib/review-edit-server.ts')
// Labs first (admin only), then OPEN with the look kit on 2026-12-08 to Pro and TRYBE MVP Plus (Seb: "Open the overlays to Pro and Plus").
// The team only while video editing is switched off (lib/video-editing).
check('open with the look kit: Pro and TRYBE MVP Plus', canUsePreview('intent_edit', 'admin') !== VIDEO_EDITING_OFF && canUsePreview('intent_edit', 'pro') !== VIDEO_EDITING_OFF)
check('once per video where it is put together, 8 at a time within two minutes (none started later), kept on the video, laid into its own look', /const intentAllowed = kitAllowed/.test(SRV) && /const kitAllowed = await kitOpenFor\(db, first\.user_id\)/.test(SRV) && /\}\), 8, 120_000\)/.test(SRV) && /const mix = mixFor\(cs\.kit!, kitKs\.get\(c\.id\) \?\? 0\)/.test(SRV) && /kept: c\.info\?\.intent \?\? null/.test(SRV) && /const looked = withIntent\(mix && choice \? kitPlan\(/.test(SRV) && /const packed = withPack\(looked, pack, mix\?\.color\)/.test(SRV) && /\.\.\.\(editorOff \? \{ intent: undefined \} : intent \? \{ intent \} : \{\}\)/.test(SRV))
const KR = read('ingest-service/kit-render.js')
check('the video server keeps up to 16 titles and the progress bar', /\.slice\(0, 16\)\.map\(/.test(KR) && /if \(pg && marks\.length >= 2\)/.test(KR))
const CARD = read('components/labs/TrybeStudioVideos.tsx')
check('the card says the story with the sound off, its warnings, or why there is none', /With the sound off it reads:/.test(CARD) && /No titles from what is said on this one: \{e\.studio\.intent\.missed\}/.test(CARD) && /read: r\.info\.intent\.read, warnings: r\.info\.intent\.warnings/.test(read('app/api/review-edit/route.ts')))

;(async () => {
  let live = 0, most = 0
  const r = await eachLimited(Array.from({ length: 10 }, (_, i) => async () => { live++; most = Math.max(most, live); await new Promise((x) => setTimeout(x, 15)); live--; if (i === 3) throw new Error('x'); return i }), 3, 10_000)
  check('jobs run 3 at a time, a failed one answers null, the rest their answers', most === 3 && r[3] === null && r[9] === 9 && r[0] === 0)
  const late2 = await eachLimited([async () => 1, async () => 2], 1, -1)
  check('none starts after the budget', late2.every((x) => x === null))
  if (failures.length) { console.error(`intent step 1: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
  console.log('intent step 1: placed in the renders’ spots (204’s BEFORE until "Since", Movira’s five tags on their ordinals, the deal low with the captions moved down), what fails a check taken out and said, laid into the look, open to Pro and TRYBE MVP Plus, once per video')
})()
