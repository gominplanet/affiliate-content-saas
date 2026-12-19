// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE PAY WORD BAN, LIFTED (Seb, 2026-12-19: "Hi Rush Charge team!" refused
// for "charge", then "lift the pay word ban"). A member's own words are never
// refused or warned about for pay words anywhere: the core message, the
// requests written from it, the Amazon request, the upload note. MVP's AI
// drafts are not refused for pay words either. What stays: MVP never writes
// a price ("Ask, no amounts"), so a sum of money in a draft MVP wrote that
// none of the member's own words hold is written once more, then not shown.

import { readFileSync } from 'node:fs'
import { madeUpAmount, madeUpAmounts, AMOUNT_RETRY } from '../lib/trybe-outreach'

const fails: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) fails.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')

// 1. The amount check
const core = 'We built a $3.5 Million/Year business and did $250K in Amazon sales.'
check('pay words alone are never an amount', madeUpAmount('Hi Rush Charge team! We pay attention to detail. What commission do you pay?', []) === null)
check('a price MVP made up is found, with the words around it', madeUpAmount('Love that you pay $50 per video!', [core]) === 'pay $50 per video!')
check('the member\u2019s own sums are theirs to repeat', madeUpAmount('We did $250K in Amazon sales.', [core]) === null && madeUpAmount('our $3.5 million business', [core]) === null)
check('one sum written another way is the same sum', madeUpAmount('That is $5k', ['$5,000']) === null && madeUpAmount('2500 dollars', ['$2,500 a month']) === null && madeUpAmount('$250 thousand', [core]) === null)
check('a different sum is still made up', madeUpAmount('$2,600 a month', ['$2,500 a month']) != null)
check('sums in words are found', madeUpAmount('We charge 150 dollars a video', []) === 'charge 150 dollars a video')
check('counts that are not money are left alone', madeUpAmount('5 videos in 30 days, 100% honest', []) === null)
check('every made up sum is listed, at most the max', madeUpAmounts('$1, $2, $3', [], 2).length === 2)
check('the writer is told which sum and to leave it out', /\$9/.test(AMOUNT_RETRY('$9')) && /Never write an amount of money/.test(AMOUNT_RETRY('$9')))

// 2. No pay word refused anywhere
const T = read('app/api/labs/trybe/route.ts')
const A = read('app/api/labs/amazon-match/route.ts')
const UI = read('components/labs/TrybeOutreach.tsx')
const UP = read('components/labs/TrybeUploadTell.tsx')
check('no server route checks pay words', ![T, A].some((s) => /termsHits?\(|talksTerms\(/.test(s)))
check('no page checks pay words', ![UI, UP].some((s) => /termsHits?\(|talksTerms\(/.test(s)))
check('no refusal says a message reads as pay talk', ![T, A, UI, UP].some((s) => /reads as talk about (pay|rates)|TRYBE messages never talk pay/.test(s)))

// 3. Every AI writer keeps the amount check, against the member's own words
check('four writers check for a made up sum: upload note, kickoff and follow up, requests, replies', (T.match(/madeUpAmount\(text, own\)/g) || []).length >= 4 && (T.match(/AMOUNT_RETRY\(/g) || []).length === 4)
check('the requests are checked against the core message and the member\u2019s messages', /const own = \[settings\.coreMessage, \.\.\.draftVoice\.map\(\(v\) => v\.text\)\]/.test(T))
check('a reply may repeat a sum the brand wrote', /const own = \[settings\.coreMessage, \.\.\.creator, \.\.\.voice\.map\(\(v\) => v\.text\), \.\.\.messages\.map\(\(m\) => m\.text\)\]/.test(T))
check('each refusal says it is a sum the member never wrote', (T.match(/a sum of money (you never wrote|neither you nor the brand wrote)/g) || []).length === 4)

// 4. Money asks stay out of the learned voice (not a ban: lib/trybe-voice).
check('a money ask is still never learned as the everyday voice', /if \(asksMoney\(text\)\) continue/.test(read('lib/trybe-voice.ts')))

if (fails.length) { console.error(`trybe-pay-words: ${fails.length} failed`); for (const f of fails) console.error(`  \u2717 ${f}`); process.exit(1) }
console.log('trybe-pay-words: pay words refused nowhere, and MVP never writes a sum of money the member did not')
