// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE'S OWN SAMPLE SCORE, READ STRAIGHT FROM TRYBE (Seb, 2026-12-04: "let's
// read it straight from Tribe. So we are exact"). TRYBE's sample-score answer
// as Seb captured it (logos left out, two of its 88 brands kept), read by
// lib/trybe-sample-score; then where the pages use it, and SCOUT 1.63.0.

import { readFileSync } from 'node:fs'
import { readTrybeSampleScore, asSampleScore, withoutYear, dueFromDaysLeft, trybeDueDates, applyTrybeDue, trybeAttentionRows, SAMPLE_SCORE_PATH } from '../lib/trybe-sample-score'
import { scoreLine, scoreLift } from '../lib/trybe-look'
import { dueState, type SampleDeadline } from '../lib/trybe-sample-deadlines'
import { SCOUT_LATEST_VERSION, scoutAtLeast } from '../lib/scout-version'
import { SCOUT_RELEASES } from '../lib/scout-news'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 400)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[–—]| - /

const att = (id: string, brandId: string, name: string, product: string, items: number, day: number, long: string, left: number) => ({
  sampleRequestId: id, brand: { id: brandId, name, logoUrl: null }, productTitle: product, itemCount: items, state: 'in_grace',
  label: `Submission due by Dec. ${day}`, detail: `Submit a video for this brand by ${long}, 2026. ${left} days left.`, daysLeft: left,
  cta: { label: 'Submit video', action: 'submit_video', brandId },
})
// Seb's answer on Dec 4.
const SEB = {
  state: 'scored', score: 84, numerator: 31, denominator: 37,
  summary: { headline: '31 of 37 samples fulfilled', impact: '6 samples impacting your score' },
  attention: [
    att('75938c4c-9cd9-4cca-ad29-b0322f8237fd', '583a6e94-10c3-48e9-bbd3-55e2f5276f62', 'Cheeky', 'Custom Night Guard', 4, 7, 'December 7', 3),
    att('051cee6b-649c-4a13-b6da-c40bde56fdd0', 'ca6ceb24-06c4-4ff6-9853-444706072baf', 'Concept Global', 'Crossbody Bag 2.0', 5, 7, 'December 7', 3),
    att('76701132-1151-4e0f-91c6-de2ad22dbfc3', '431cc1b1-85c0-4169-8d4e-6ab2d806ad07', 'Softari Loungewear', 'softari™ Cozyline Set', 2, 9, 'December 9', 5),
    att('f578e831-d8a7-464d-87d3-6785a003c0b4', 'a98616cb-c173-4b1d-97bf-1fad63626ffa', 'Lucky Toothpicks', 'Lucky Toothpicks - Cool Mint Energy (3 Pack Bundle)', 2, 9, 'December 9', 5),
    att('c6e9bca7-5f1f-440c-ab2e-8ca288af4e04', '87930414-ed29-4714-949e-1b925ee5c39e', 'Ekster', 'Cardholder Pro for MagSafe', 1, 9, 'December 9', 5),
  ],
  explainer: {
    title: 'How it works',
    body: 'Your Sample Score is the share of your approved samples you delivered a video for. It is what brands see when they decide who to send products to.',
    rules: [
      { title: 'Submit content for every sample you receive', body: 'A sample only counts as fulfilled once you submit a video to that brand on Trybe.' },
      { title: 'Submit fast', body: "Submit within 14 days of your sample's delivery, or 21 days of approval when the brand doesn't share tracking. Each sample shows its due date. If you have not received your sample, our support team can help." },
      { title: "Don't wait too long", body: "Content submitted more than 180 days after the sample was approved won't count." },
      { title: 'Get it approved', body: "Approved content always counts. Unreviewed content counts in your favor after 21 days, but denied or revision-requested content doesn't until you resubmit." },
    ],
  },
  brands: [{ id: '583a6e94-10c3-48e9-bbd3-55e2f5276f62', name: 'Cheeky', logoUrl: null }, { id: '9743c213-8e6f-4f7c-83a1-c6cd86ee2f43', name: 'NOBL', logoUrl: null }],
  earlyDeadlineAt: null,
}

// ── read exactly ──
const r = readTrybeSampleScore(SEB)
check('TRYBE’s score and counts, as TRYBE sent them', r?.state === 'scored' && r.score === 84 && r.fulfilled === 31 && r.total === 37 && r.headline === '31 of 37 samples fulfilled' && r.impact === '6 samples impacting your score', r)
check('as TRYBE sends it, inside its wrapper', readTrybeSampleScore({ success: true, data: SEB, message: 'Sample score retrieved successfully', requestId: 'e01207d0-fbb9-4983-b7ab-60640a8b80a2' })?.score === 84)
check('each sample that needs attention: its request, brand, product, box, state, TRYBE’s words and days left', r?.attention.length === 5 && r.attention[0].sampleRequestId === '75938c4c-9cd9-4cca-ad29-b0322f8237fd' && r.attention[0].brand === 'Cheeky' && r.attention[0].brandId === '583a6e94-10c3-48e9-bbd3-55e2f5276f62' && r.attention[0].product === 'Custom Night Guard' && r.attention[0].itemCount === 4 && r.attention[0].state === 'in_grace' && r.attention[0].label === 'Submission due by Dec. 7' && r.attention[0].daysLeft === 3, r?.attention[0])
check('TRYBE’s sentence without its year (MVP never writes the year)', r?.attention[0].detail === 'Submit a video for this brand by December 7. 3 days left.' && !(r?.attention ?? []).some((a) => /20\d\d/.test(a.detail + a.label)), r?.attention[0].detail)
check('TRYBE’s own rules, all four', r?.rules.length === 4 && r.rules[1].title === 'Submit fast' && /21 days of approval/.test(r.rules[1].body) && /share of your approved samples/.test(r.explainer))
check('withoutYear leaves other numbers alone', withoutYear('Due Dec. 7, 2026 for 3 items') === 'Due Dec. 7 for 3 items' && withoutYear('3 days left.') === '3 days left.' && withoutYear('a — b') === 'a, b')

// ── not a score ──
check('nothing, or another answer, is not a score', readTrybeSampleScore(null) === null && readTrybeSampleScore({ data: [] }) === null && readTrybeSampleScore({ success: true, data: { items: [] } }) === null)
const unscored = readTrybeSampleScore({ state: 'not_enough_samples', score: null, numerator: 1, denominator: 2, attention: [] })
check('not scored yet: read, but no score drawn', unscored?.state === 'not_enough_samples' && unscored.score === null && asSampleScore(unscored) === null)
check('a score outside 0 to 100 is not one', readTrybeSampleScore({ state: 'scored', score: 140 })?.score === null)

// ── the page's numbers ──
const sc = asSampleScore(r)
const sl = scoreLine(sc)
check('the ring is TRYBE’s 84, “31 of 37 samples fulfilled”, named as TRYBE’s', sc?.from === 'trybe' && sl.score === 84 && sl.line === '31 of 37 samples fulfilled' && sl.from === 'TRYBE’s own score', sl)
const lift = scoreLift(sc, r!.attention.length)
check('send the 5 TRYBE lists and the score goes to 97 (36 of 37)', lift?.n === 5 && lift.after === 97, lift)

// ── TRYBE's dates on MVP's samples ──
const now = new Date(2026, 11, 4, 15, 30).getTime()
const due = dueFromDaysLeft(3, now)
check('3 days left on Dec 4 is Dec 7, and MVP counts it as 3 days left', new Date(due).getDate() === 7 && dueState(due, now)?.days === 3, due)
check('every listed sample has its date', trybeDueDates(r, now).size === 5)
const mine: Array<SampleDeadline & { settledBy?: unknown }> = [
  { id: '75938c4c-9cd9-4cca-ad29-b0322f8237fd', brandId: 'b', brand: 'Cheeky', product: 'Custom Night Guard', status: 'delivered', requestedAt: null, approvedAt: null, shippedAt: null, deliveredAt: '2026-11-20T00:00:00Z', dueAt: '2026-12-04T00:00:00Z', dueFromTrybe: false, fulfilled: true, settledBy: { submissionId: 'x', status: 'approved', at: null } },
  { id: 'other', brandId: 'c', brand: 'NOBL', product: 'Knee sleeve', status: 'delivered', requestedAt: null, approvedAt: null, shippedAt: null, deliveredAt: '2026-11-25T00:00:00Z', dueAt: '2026-12-09T00:00:00Z', dueFromTrybe: false, fulfilled: null },
]
const exact = applyTrybeDue(mine, r, now)
check('a sample TRYBE lists is owed by TRYBE’s date, even one MVP had settled', exact[0].dueFromTrybe && exact[0].fulfilled === false && new Date(exact[0].dueAt!).getDate() === 7)
check('a sample TRYBE does not list is left as it was', exact[1] === mine[1])
check('no TRYBE answer changes nothing', applyTrybeDue(mine, null, now) === mine)

// ── Needs attention, TRYBE's list ──
const items = [{ key: 'k', brand: 'Cheeky', brandId: 'b', product: 'Custom Night Guard', dueAt: due, fromTrybe: true, deliveredAt: null, rowId: 'row-1', filmed: false, bucket: 'soon' as const, days: 3 }]
const rows = trybeAttentionRows(r!, items, 5)
check('TRYBE’s five, soonest first, in TRYBE’s words, tied to MVP’s saved sample', rows.total === 5 && rows.rows.length === 5 && rows.rows[0].due === 'Submission due by Dec. 7' && rows.rows[0].detail === 'Submit a video for this brand by December 7. 3 days left.' && rows.rows[0].tone === 'soon' && rows.rows[0].rowId === 'row-1' && rows.rows[0].fromTrybe && rows.rows[4].brand === 'Ekster' && rows.rows[4].tone === 'later', rows.rows.map((x) => [x.brand, x.tone, x.rowId]))
check('a late one is late', trybeAttentionRows({ ...r!, attention: [{ ...r!.attention[0], daysLeft: -2, state: 'overdue', label: '' }] }, [], 5).rows[0].tone === 'late')
check('nothing MVP writes here has a dash', !rows.rows.some((x) => DASH.test(x.due + x.detail)))

// ── where it is read ──
const RD = read('components/labs/trybe-sample-score-read.ts')
check('read through SCOUT at TRYBE’s own address, an old SCOUT said as such, never throwing', SAMPLE_SCORE_PATH === '/backend/api/creator/v2/sample-score' && /requestTrybeApi\('GET', SAMPLE_SCORE_PATH\)/.test(RD) && /r\.error === 'not-allowed'\) return \{ read: null, why: 'update-scout' \}/.test(RD) && /catch \{\s*return \{ read: null, why: 'failed'/.test(RD))
const D = read('components/labs/TrybeDeadlines.tsx')
check('Deadlines reads it beside the samples and puts TRYBE first', /Promise\.all\(\[requestTrybeApi\('GET', '\/backend\/api\/creator\/sample-requests\?limit=100'\)\.catch\(\(\) => null\), readTrybeScore\(\)\]\)/.test(D) && /const exact = applyTrybeDue\(settled\.samples, exactScore\)/.test(D) && /setScore\(asSampleScore\(exactScore\) \?\? sampleScoreOf\(r\.json, settled\.samples\)\)/.test(D))
check('Needs attention is TRYBE’s list when TRYBE answered, and says whose', /tread \? trybeAttentionRows\(tread, items, 5\) : needsAttention\(items, 5\)/.test(D) && /TRYBE’s own list, with TRYBE’s due dates\./.test(D) && /Worked out by MVP from your samples\./.test(D))
check('the score card says TRYBE’s impact line, why a count is MVP’s, and TRYBE’s rules', /tread\?\.impact && score\?\.from === 'trybe'/.test(D) && /score\?\.from === 'mvp' && whyNot/.test(D) && /How TRYBE counts it/.test(D))
const W = read('components/labs/TrybeWeek.tsx')
check('This week uses it too (score and dates for the menu, Today and the phone)', /readTrybeScore\(\)\]\)/.test(W) && /applyTrybeDue\(\(await settleWithTrybe\(/.test(W) && /const sc = asSampleScore\(exactScore\) \?\? sampleScoreOf\(r\.json, dl\)/.test(W))

// ── SCOUT 1.63.0 allows that one read, and nothing else new ──
const BG = read('extension/background.js'), MF = JSON.parse(read('extension/manifest.json'))
const allow = BG.slice(BG.indexOf('const TRYBE_API_ALLOW = ['), BG.indexOf('\n]\n', BG.indexOf('const TRYBE_API_ALLOW = [')))
const scoreRule = "{ method: 'GET', re: /^\\/backend\\/api\\/creator\\/(v2\\/)?(sample-requests\\/)?sample-score(\\?[\\w=&%.-]*)?$/ },"
check('SCOUT allows reading the sample score, GET only', allow.includes(scoreRule))
const re = /^\/backend\/api\/creator\/(v2\/)?(sample-requests\/)?sample-score(\?[\w=&%.-]*)?$/
check('the address MVP reads is allowed, and nothing next to it', re.test(SAMPLE_SCORE_PATH) && !re.test('/backend/api/creator/sample-score/x') && !re.test('/backend/api/creator/samples-score') && !re.test('/backend/api/brand/sample-score'))
const r163 = SCOUT_RELEASES.find((x) => x.version === '1.63.0')
check('SCOUT 1.63.0 or later everywhere it is named, and 1.63.0 kept in the news', scoutAtLeast(MF.version, '1.63.0') && MF.version === SCOUT_LATEST_VERSION && SCOUT_RELEASES[0]?.version === SCOUT_LATEST_VERSION && !!r163 && /\*\*1\.63\.0\*\*: the creator's TRYBE sample score/.test(read('extension/CHROME-WEB-STORE.md')))
check('its news line is short and has no dashes', !!r163 && r163.notes.every((n) => n.text.length <= 110 && !DASH.test(n.text)))

if (failures.length) { console.error(`trybe sample score: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('trybe sample score: TRYBE’s own score, counts, Needs attention and rules read exactly, its dates put on MVP’s samples, and read through SCOUT 1.63.0')
