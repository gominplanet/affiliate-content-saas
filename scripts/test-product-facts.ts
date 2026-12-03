// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// NOTHING KNOWN, NOTHING GUESSED (Seb, 2026-12-03: the Groove Alpha Ring, a
// silicone ring, was written up as "a smart rechargeable ring that was a
// tracker": no brief, no chat, no website, only its name. "Should we give MVP
// the power of stopping and saying, I don't know what this is, ask for more
// information?"). The scripts writer asks what the product is when it has no
// words about it, keeps the answer with the brand's rules, and never adds a
// fact it was not given.

import { readFileSync } from 'node:fs'
import { directionParts, productWords, knowsProduct, factsAsk, KNOWS_PRODUCT_WORDS } from '../lib/brand-direction'
import type { RuleSource } from '../lib/studio-rules'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const src = (id: string, kind: RuleSource['kind'], text: string): RuleSource => ({ id, kind, label: id, text, readAt: '2026-12-03T01:00:00Z', hash: id })
const PRODUCT = 'Groove Alpha Ring - Black'

// ── WHAT COUNTS ──
const none = directionParts([])
check('no brief, no chat, no notes: nothing known', productWords(none, '', PRODUCT) === 0 && !knowsProduct(none, '', PRODUCT))
check('the product’s own name never counts as knowing it', !knowsProduct(directionParts([src('text:x', 'text', 'Groove Alpha Ring Black groove alpha ring')]), '', PRODUCT))
const brief = directionParts([src('trybe_brief', 'trybe_brief', 'The toughest silicone ring we have ever made. Show it on your hand at work, at the gym and outdoors. Say it is lifetime guaranteed.')])
check('a brief is enough', knowsProduct(brief, '', PRODUCT))
check('the creator’s own words are enough', knowsProduct(none, 'A black silicone ring, the most durable one they make. Not a smart ring, no app, no tracking.', PRODUCT))
check(`fewer than ${KNOWS_PRODUCT_WORDS} words is not`, !knowsProduct(none, 'nice black ring', PRODUCT))
check('the question names the product and asks for facts, never guessing', factsAsk('Groove Life', PRODUCT) === 'MVP knows nothing about Groove Alpha Ring - Black yet: Groove Life has no brief, no chat with you and no website or notes in its rules, so it would only be guessing. Say in a sentence or two what it is and what is true about it (what it is made of, what it does, what makes it different), and MVP writes from that and nothing else.')

// ── WIRED ──
const API = read('app/api/labs/trybe-studio/route.ts')
check('the writer stops and asks before writing about a product it knows nothing about', /if \(!knowsProduct\(dir, `\$\{context\} \$\{facts\}`, project\.product\)\) return NextResponse\.json\(\{ error: factsAsk\(brandName, project\.product\), needsFacts: true \}, \{ status: 422 \}\)/.test(API))
check('the answer is kept with the brand’s rules, so it is never asked again', /id: 'facts', kind: 'text', label: `What you said \$\{project\.product\} is`/.test(API) && /if \(facts\.length >= 15\)/.test(API))
check('the writer never adds a fact it was not given, nor takes one from the templates', /THE PRODUCT'S FACTS: say only what the brief, the chat, the rules or the creator's words say about the product\. Never add a feature/.test(read('lib/studio-scripts.ts')))
const PHONE = read('components/labs/TrybePhone.tsx')
const PC = read('components/labs/TrybeStudioScripts.tsx')
for (const [name, f] of [['the phone', PHONE], ['the computer', PC]] as const) {
  check(`${name} shows the question with a box for the answer, and sends it`, /needsFacts\) \{ setNeedFacts\(String\((c\.d|j)\.error \|\| ''\)\); return \}/.test(f) && /facts: facts\.trim\(\)/.test(f) && /Kept with \{brand(\.name)?\}&rsquo;s rules, so MVP never asks again\./.test(f) && /\(!!needFacts && facts\.trim\(\)\.length < 15\)/.test(f))
}

if (failures.length) { console.error(`product facts: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('product facts: with nothing known about a product MVP asks what it is, keeps the answer, and never adds a fact it was not given')
