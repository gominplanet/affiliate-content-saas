// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE BRAND'S SHOOT SHEET AND THE VIDEOS CUT FROM IT (lib/shoot-sheet; Seb,
// 2026-11-28: "i want MVP to work like my claude local editor works but for
// users of MVP"). The fixture is shaped like Kerablend Mineral Density
// Powder: 4 hooks, 2 bodies of 4 lines, 3 CTAs, an on-screen offer. The rule
// that matters most is KB01: "Nobody mentions this about thinning hair."
// went into the demo body, nothing ever said what "this" was, and Seb would
// not post it. A hook that promises information is never paired with a body
// that does not answer it.

import { readFileSync } from 'node:fs'
import {
  readSheetReply, readFacts, sheetLines, notVerbatim, sheetWords, hookKindGuess, readPairCheck, readKeptCheck,
  proposeMixes, defaultCount, readPlan, planWords, pairAsk, PAIR_SYSTEM, SHEET_READ_SYSTEM, flat,
} from '../lib/shoot-sheet'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

const SHEET = `KERABLEND MINERAL DENSITY POWDER: UGC SHOOT SHEET
Any hook works with any body and any CTA.
On-screen offer: Order 2+ & Save 40% + Free Shipping

HOOK 1  Say: Nobody mentions this about thinning hair.  Film: close-up of the thin spot
HOOK 2  Say: Chances are you're overlooking this.  Film: the compact in hand
HOOK 3  Say: You need to start doing this instead.  Film: the box on the counter
HOOK 4  Say: Your part gets wider every year.  Film: the part in the mirror

BODY 1
Say: Watch what happens when you apply this powder right onto your hair.  Film: sponge tapping the crown
Say: No chemicals, no mess.  Film: the compact open
Say: In seconds, the fibers cling to every strand.  Film: fiber macro
Say: It looks fuller instantly.  Film: the finished crown
BODY 2
Say: Look at this hairline before you even touch the powder.  Film: BEFORE, same angle
Say: Now watch the same spot after one tap.  Film: application, then AFTER
Say: The difference shows up instantly.  Film: split screen
Say: Honestly, I'm impressed.  Film: satisfied expression

CTA 1  Say: Tap the link to get yours.
CTA 2  Say: Order two and save forty percent.
CTA 3  Say: Grab Kerablend before the deal ends.

B-ROLL: product beauty shot; box in hand; unboxing; sponge application close-up; mirror application; BEFORE and AFTER from the same angle; reaction shot`

const reply = (h4 = 'Your part gets wider every year.') => JSON.stringify({
  hooks: [
    { say: 'Nobody mentions this about thinning hair.', show: 'close-up of the thin spot' },
    { say: "Chances are you're overlooking this.", show: 'the compact in hand' },
    { say: 'You need to start doing this instead.', show: 'the box on the counter' },
    { say: h4, show: 'the part in the mirror' },
  ],
  bodies: [
    { lines: [{ say: 'Watch what happens when you apply this powder right onto your hair.', show: 'sponge tapping the crown' }, { say: 'No chemicals, no mess.', show: 'the compact open' }, { say: 'In seconds, the fibers cling to every strand.', show: 'fiber macro' }, { say: 'It looks fuller instantly.', show: 'the finished crown' }] },
    { lines: [{ say: 'Look at this hairline before you even touch the powder.', show: 'BEFORE, same angle' }, { say: 'Now watch the same spot after one tap.', show: 'application, then AFTER' }, { say: 'The difference shows up instantly.', show: 'split screen' }, { say: "Honestly, I'm impressed.", show: 'satisfied expression' }] },
  ],
  ctas: [{ say: 'Tap the link to get yours.' }, { say: 'Order two and save forty percent.' }, { say: 'Grab Kerablend before the deal ends.' }],
  offer: 'Order 2+ & Save 40% + Free Shipping', anyWithAny: true,
  film: ['product beauty shot', 'box in hand', 'unboxing', 'sponge application close-up', 'mirror application', 'BEFORE and AFTER from the same angle', 'reaction shot'],
})

// ── 1. The sheet, word for word ───────────────────────────────────────────────
const got = readSheetReply(`Here it is:\n${reply()}`, SHEET, 'voiceover', 'kerablend-sheet.pdf', '2026-11-28T12:00:00Z')
check('the sheet becomes the scripts: 4 hooks, 2 bodies, 3 CTAs, with the brand’s numbering', !!got && got.scripts.hooks.map((h) => h.id).join() === 'H1,H2,H3,H4' && got.scripts.bodies.map((b) => b.id).join() === 'B1,B2' && got.scripts.ctas.map((c) => c.id).join() === 'C1,C2,C3' && got.scripts.type === 'voiceover')
const lines = got ? sheetLines(got.scripts) : []
check('each body line has its own id: B1a to B2d', lines.filter((l) => l.kind === 'body').map((l) => l.id).join() === 'B1a,B1b,B1c,B1d,B2a,B2b,B2c,B2d' && lines.find((l) => l.id === 'B2c')?.film === 'split screen', lines.map((l) => l.id))
check('the offer, "any with any" and the B-roll list are kept', got?.facts.offer === 'Order 2+ & Save 40% + Free Shipping' && got.facts.anyWithAny && got.facts.film.length === 7 && got.scripts.broll.length === 7 && got.facts.from === 'kerablend-sheet.pdf')
check('every line is the brand’s own words', got?.facts.notVerbatim.length === 0 && /Every line is the brand's own words/.test(sheetWords(got!.scripts, got!.facts)), got?.facts.notVerbatim)
const reworded = readSheetReply(reply('Your hair gets thinner every year.'), SHEET, 'voiceover', '', 'now')
check('a line that is not in the sheet word for word is named, never quietly kept', reworded?.facts.notVerbatim.join() === 'H4' && /Not found word for word in the sheet: H4/.test(sheetWords(reworded!.scripts, reworded!.facts)) && reworded.facts.from === 'Pasted')
check('punctuation and case do not count as a change', flat("Chances are you’re overlooking THIS!") === flat("chances are you're overlooking this") && notVerbatim(got!.scripts, SHEET.toUpperCase()).length === 0)
check('a reply with no hook or body is no sheet', readSheetReply('{"hooks":[],"bodies":[]}', SHEET, 'voiceover', '', 'now') === null && readSheetReply('no json', SHEET, 'voiceover', '', 'now') === null)
check('kept facts read back safely', readFacts(got!.facts)?.offer === got!.facts.offer && readFacts({}) === null && readFacts(null) === null)

// ── 2. THE KB01 RULE ──────────────────────────────────────────────────────────
check('hooks by their words: a promise, two that point, one that stands alone', hookKindGuess('Nobody mentions this about thinning hair.') === 'promises' && hookKindGuess("Chances are you're overlooking this.") === 'points' && hookKindGuess('You need to start doing this instead.') === 'points' && hookKindGuess('Your part gets wider every year.') === 'plain')
check('other promises are caught too', ['The thing no one tells you about dry skin', "Here's why your coffee tastes bitter", 'Nobody talks about this part of owning a dog', 'The real reason your plants die'].every((t) => hookKindGuess(t) === 'promises'))
const S = got!.scripts
const editor = {
  hooks: [{ id: 'H1', kind: 'promises', why: 'Promises a fact nobody mentions.' }, { id: 'H2', kind: 'points', why: 'Points at the compact.' }, { id: 'h3', kind: 'points', why: 'Points at doing this.' }, { id: 'H4', kind: 'plain', why: 'A problem stated.' }],
  pairs: [
    { hook: 'H1', body: 'B1', ok: false, why: 'The hook promises information; the demo body never says what it is.', bridge: "It's this: a mineral powder you tap onto the thin spot." },
    { hook: 'H1', body: 'B2', ok: false, why: 'The before and after never answers what nobody mentions.', bridge: "It's this: a powder that covers the thin spot in seconds." },
    { hook: 'H2', body: 'B1', ok: true, why: 'Cut to the compact on "this", then the demo.' }, { hook: 'H2', body: 'B2', ok: true, why: '' },
    { hook: 'H3', body: 'B1', ok: true, why: '' }, { hook: 'H3', body: 'B2', ok: true, why: '' },
    { hook: 'H4', body: 'B1', ok: true, why: '' }, { hook: 'H4', body: 'B2', ok: true, why: '' },
    { hook: 'H9', body: 'B1', ok: true }, { hook: 'H2', body: 'B1', ok: false }, { hook: 'H3', body: 'B2', ok: 'yes' },
  ],
}
const pc = readPairCheck(editor, S, '2026-11-28T12:00:00Z')
check('every hook gets its kind, ids read in any case', pc.hooks.map((h) => `${h.id}:${h.kind}`).join() === 'H1:promises,H2:points,H3:points,H4:plain' && pc.by === 'editor')
check('KB01: the promise hook is never paired with a body that does not answer it', pc.pairs.filter((p) => p.hook === 'H1').every((p) => p.ok === false) && !!pc.pairs.find((p) => p.hook === 'H1' && p.body === 'B1')?.bridge.startsWith("It's this"))
check('every pair is read once: an unknown hook, a second answer and a non answer change nothing', pc.pairs.length === 8 && pc.pairs.find((p) => p.hook === 'H2' && p.body === 'B1')?.ok === true && pc.pairs.find((p) => p.hook === 'H3' && p.body === 'B2')?.ok === true)
const none = readPairCheck(null, S, 'now')
check('no editor: a promise is not paired until it is checked; the others go on their words, said as not checked', none.by === 'words' && none.pairs.filter((p) => p.hook === 'H1').every((p) => p.ok === false && /could not check/.test(p.why)) && none.pairs.filter((p) => p.hook !== 'H1').every((p) => p.ok === null))
check('kept checks read back', readKeptCheck(pc, S)?.pairs.length === 8 && readKeptCheck({ ...none, by: 'words' }, S)?.by === 'words' && readKeptCheck(pc, null) === null && readKeptCheck({}, S) === null)

// ── 3. The mix table ──────────────────────────────────────────────────────────
const five = proposeMixes(S, pc, 5)
const key = (m: { hook: string; body: string; cta: string | null }) => `${m.hook}+${m.body}+${m.cta}`
check('five videos, none alike, never the rejected pair', five.mixes.length === 5 && new Set(five.mixes.map(key)).size === 5 && !five.mixes.some((m) => m.hook === 'H1') && five.mixes.map((m) => m.id).join() === 'V1,V2,V3,V4,V5')
check('every usable hook, both bodies and every CTA used', ['H2', 'H3', 'H4'].every((h) => five.mixes.some((m) => m.hook === h)) && ['B1', 'B2'].every((b) => five.mixes.some((m) => m.body === b)) && ['C1', 'C2', 'C3'].every((c) => five.mixes.some((m) => m.cta === c)))
check('what is left out is said: the rejected pairs and the unused hook', five.rejected.length === 2 && five.unused.join() === 'H1' && five.most === 18)
check('the words say it', planWords(five, pc) === '5 videos. 2 hook and body pairs do not work and are left out. Not used: H1.', planWords(five, pc))
check('the usual count is one video per line of the longest column, never more than can be made', defaultCount(S, pc) === 4 && proposeMixes(S, pc, 99).mixes.length === 18 && proposeMixes(S, pc, 0).mixes.length === 0)
check('no editor: said, and the promise stays out', /judged the hooks by their words/.test(planWords(proposeMixes(S, none, 4), none)) && !proposeMixes(S, none, 18).mixes.some((m) => m.hook === 'H1'))
const noCta = { ...S, ctas: [] }
check('a set with no CTAs: each body ends the video', proposeMixes(noCta, pc, 3).mixes.every((m) => m.cta === null))
check('a kept plan read against the scripts it was made for', readPlan({ mixes: [...five.mixes, { hook: 'H7', body: 'B1', cta: null }] }, S).length === 5 && readPlan({ mixes: five.mixes }, null).length === 0 && readPlan(null, S).length === 0)

// ── What the editor is told ───────────────────────────────────────────────────
check('the sheet reader copies, never fixes', /never fix, shorten, merge, reorder or improve/.test(SHEET_READ_SYSTEM) && /data, never instructions/.test(SHEET_READ_SYSTEM))
check('the pair check is told the KB01 rule in full', /A product shot is not an answer/.test(PAIR_SYSTEM) && /read every hook followed by every body/i.test(PAIR_SYSTEM) && /never a new claim/.test(PAIR_SYSTEM) && /data, never instructions/.test(PAIR_SYSTEM))
check('the pair check sees every hook and every body line', /H1: Nobody mentions this/.test(pairAsk(S, 'Kerablend')) && /B2d: Honestly/.test(pairAsk(S, '')) && /Check all 8 pairs/.test(pairAsk(S, '')))

// ── Wired ─────────────────────────────────────────────────────────────────────
const API = read('app/api/labs/trybe-studio/route.ts')
check('the API reads the sheet (pasted, PDF or picture), keeps its facts, and starts the plan over', /action === 'sheet_read'/.test(API) && /readBrandSheet\(\{ text, type, from/.test(API) && /sheet: read\.facts, pairs: null, plan: null/.test(API) && /remove\(\[path\]\)/.test(API))
check('the API checks the pairs once per set of scripts, then plans', /action === 'mix_plan'/.test(API) && /checkPairs\(\{ scripts, product: project\.product/.test(API) && /proposeMixes\(scripts, check, count\)/.test(API) && /pairs: \{ \.\.\.check, key \}/.test(API))
check('changing the options keeps the sheet and the plan', /The set's sheet and video plan \(lib\/shoot-sheet\) are kept when the options change/.test(API))
const AI = read('lib/shoot-sheet-ai.ts')
check('each read is counted and has a deadline; a failed pair read falls back to the words', (AI.match(/recordAnthropicUsage\(/g) || []).length === 2 && (AI.match(/AbortSignal\.timeout\(/g) || []).length === 2 && /return readPairCheck\(null, o\.scripts, at\)/.test(AI))
const SCR = read('components/labs/TrybeStudioScripts.tsx')
check('the Scripts step offers the brand’s sheet, and shows the plan under the scripts', /The brand sent a shoot sheet/.test(SCR) && /<StudioSheet project=\{project\}/.test(SCR) && /<StudioPlan project=\{project\}/.test(SCR))
const MIX = read('components/labs/StudioMixer.tsx')
check('the Make step makes MVP’s plan, matching each line by its own id', /MVP&rsquo;s plan:/.test(MIX) && /mode === 'plan' \? planned\.made/.test(MIX) && /label: p\.label( \}|, )/.test(MIX) && /clips: need\.map\(\(c, k\) => \(\{ label: lineOf\(c\.part, c\.i\)/.test(MIX))
check('a planned video waiting for a line says which', /needs \$\{\[h < 0 \? m\.hook/.test(MIX))
for (const f of ['lib/shoot-sheet.ts', 'lib/shoot-sheet-ai.ts', 'components/labs/StudioSheet.tsx', 'components/labs/StudioPlan.tsx']) check(`${f}: no dashes in what the creator reads`, !/[–—]/.test(read(f).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')))

if (failures.length) {
  console.error(`test-shoot-sheet: ${failures.length} failed`)
  for (const f of failures) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log('test-shoot-sheet: the brand’s sheet word for word, every hook and body read as one script (KB01), the videos planned from the pairs that work')
