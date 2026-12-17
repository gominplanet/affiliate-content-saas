// The retainer question in the messages that go to many brands (Seb, 2026-12-17).
// Run: npx tsx scripts/test-retainer-ask.ts
import { readFileSync } from 'node:fs'
import { retainerAsk, retainerCommit, amountIn, mentionsRetainer, RETAINER_COMMIT_MAX } from '../lib/retainer-ask'
import { ASKS, ASK_WORDS, ASK_SAYS, DEFAULT_ASKS, messageProblems } from '../lib/reconnect'
import { retainerList, dealDraft, RETAINER_SENDABLE, type DealAnswer } from '../lib/brand-deals'
import type { Request } from '../lib/attribution-check'

const failures: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) failures.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')

// ── the number the member could commit to ──
check('an empty or odd number is no number', retainerCommit('') === null && retainerCommit(null) === null && retainerCommit('abc') === null && retainerCommit(0) === null && retainerCommit(-3) === null && retainerCommit(RETAINER_COMMIT_MAX + 1) === null)
check('a number typed is kept whole', retainerCommit('4') === 4 && retainerCommit(4.4) === 4 && retainerCommit(RETAINER_COMMIT_MAX) === RETAINER_COMMIT_MAX)

// ── what the writer is told ──
const plain = retainerAsk(null)
check('the ask is about monthly retainers for a set number of videos', /monthly retainers/.test(plain) && /set number of videos a month/.test(plain))
check('the ask tells the writer never to name an amount and to let the brand say the terms', /never name an amount, a rate, a fee, a budget or a price/.test(plain) && /let the brand say the terms/.test(plain))
check('the ask itself names no number at all, so there is none to copy', !/\d/.test(plain))
check('the videos a month are said when given', /could commit to 4 videos a month/.test(retainerAsk(4)) && /could commit to 1 video a month/.test(retainerAsk(1)))
check('a number out of range is not said', !/\d/.test(retainerAsk(500)))

// ── amounts ──
for (const t of ['$500 a month', 'for 300 dollars', '€200', '1,000 USD', 'a 20% bonus', '£ 50', '$2k', '10 percent'])
  check(`"${t}" names an amount`, amountIn(t) !== null)
for (const t of ['I could commit to 4 videos a month', 'Hi [[BRAND]], do you offer monthly retainers?', 'I have made 12 videos so far', 'ASIN B0ABC12345'])
  check(`"${t}" names no amount`, amountIn(t) === null)
check('the retainer question is found in a message', mentionsRetainer('Do you offer monthly retainers?') && mentionsRetainer('a retainer') && !mentionsRetainer('we retain creators'))

// ── Reconnect, the nightly message to Creator Connections brands ──
check('Reconnect offers the retainer question as a tick, off by default', (ASKS as readonly string[]).includes('retainer') && !DEFAULT_ASKS.includes('retainer' as never) && /retainer/i.test(ASK_WORDS.retainer) && /no amounts/.test(ASK_WORDS.retainer))
check('the tick tells the writer the same rule', ASK_SAYS.retainer === retainerAsk(null))
check('a Reconnect message that names money in any currency is refused', messageProblems(['Hi, retainers from €200?']).some((p) => /price/.test(p)) && messageProblems(['300 dollars a month']).some((p) => /price/.test(p)) && messageProblems(['only $20']).some((p) => /price/.test(p)))
check('a Reconnect message with a plain count of videos is fine', messageProblems(['Hi [[BRAND]], do you offer monthly retainers? I could commit to 4 videos a month.']).length === 0)
const RT = read('app/api/cc/reconnect/route.ts')
check('the writer gets the number the member gave, only with the tick', /const retainer = asks\.includes\('retainer'\), commit = retainer \? retainerCommit\(body\.commit\) : null/.test(RT) && /a === 'retainer' \? retainerAsk\(commit\)/.test(RT))
check('the commitment is the one exception to "never a promise"', /or a promise\$\{commit \? ` \(the one exception: the creator could commit to/.test(RT))
check('a version that names an amount or skips the ticked question is left out, and the page is told how many', /written\.filter\(\(v\) => !amountIn\(v\) && \(!retainer \|\| mentionsRetainer\(v\)\)\)/.test(RT) && /left, leftWhy/.test(RT))
const PP = read('components/campaigns/ReconnectBrands.tsx')
check('the page asks for the videos a month when the tick is on, and sends it', /asks\.includes\('retainer'\) && \(/.test(PP) && /Videos a month you could commit to \(optional\)/.test(PP) && /commit: commit\.trim\(\)/.test(PP))
check('the page says how many versions were left out and why', /it left out \$\{left\} that \$\{j\.leftWhy/.test(PP))

// ── Message Brand, one brand or many (the message group sent on Amazon) ──
const OR = read('app/api/campaigns/outreach/route.ts')
check('Message Brand asks the retainer question in the close, with the same rule', /askRetainer\) asks\.push\(`In the CLOSE message, before the sign-off, \$\{retainerAsk\(retainerCommit\(o\.retainerCommit\)\)\}/.test(OR))
check('a draft whose retainer question names an amount is not used', /const money = asking\.map\(amountIn\)\.find\(Boolean\)/.test(OR) && /did not use it\. Press Regenerate\./.test(OR))
check('a draft that skipped the question says so', /warn: 'This draft left out the retainer question/.test(OR))
check('direct messages (Levanta, PartnerBoost) do not carry it', /const askRetainer = channel !== 'direct' && o\.askRetainer === true/.test(OR))
for (const f of ['components/campaigns/MessageBrandModal.tsx', 'components/campaigns/BulkMessageBrandModal.tsx']) {
  const M = read(f)
  check(`${f}: the tick is there, off by default, and sends the videos a month`, /key: 'askRetainer', label: 'Ask about a monthly retainer \(no amounts\)', msg: 'Msg 5'/.test(M) && /askRetainer: false,/.test(M) && /retainerCommit: Number\(retainerVideos\)/.test(M))
  check(`${f}: a skipped question is said on screen`, /if \(d\.warn\) toast\.warning\(d\.warn\)/.test(M))
}

// ── TRYBE: one list with the retainer message for every brand (Seb, 2026-12-17: "Yes, add the retainer tribe list") ──
{
  const now = Date.parse('2026-12-17T12:00:00Z')
  const day = (d: number) => new Date(now - d * 86_400_000).toISOString()
  const req = (o: Partial<Request>): Request => ({ id: String(Math.random()), brandKey: 'x', programKey: 'p', kind: 'retainer', status: 'sent', sentAt: day(2), lastSentAt: day(2), followUps: 0, createdAt: day(2), ...o })
  const said = (o: Partial<DealAnswer>): DealAnswer => ({ kind: 'retainer', campaign: 'unknown', ownAdSet: 'unknown', videosMin: null, videosMax: null, retainer: 'yes', videosPerMonth: null, quote: null, answeredAt: day(5), ...o })
  const brand = (key: string, o: Partial<{ approved: number | null; mine: DealAnswer[]; requests: Request[]; programId: string }> = {}) => ({ programId: o.programId ?? key, brandKey: key, brandName: key.toUpperCase(), approved: o.approved ?? null, mine: o.mine ?? [], requests: o.requests ?? [] })
  const list = retainerList([
    brand('calm', { approved: 20, mine: [said({ videosPerMonth: 6 })] }),
    brand('glow', { approved: 7, requests: [req({ brandKey: 'glow' })] }),
    brand('due', { approved: 9, requests: [req({ brandKey: 'due', sentAt: day(6), lastSentAt: day(6), createdAt: day(6) })] }),
    brand('sun', { approved: 4, requests: [req({ brandKey: 'sun', kind: 'ad_set' })] }),
    brand('zest', { requests: [req({ brandKey: 'zest', status: 'dismissed', sentAt: null, lastSentAt: null, createdAt: day(10) })] }),
    brand('old', { approved: 3, requests: [req({ brandKey: 'old', status: 'dismissed', sentAt: null, lastSentAt: null, createdAt: day(90) })] }),
    brand('quiet', { approved: 5, requests: [req({ brandKey: 'quiet', followUps: 2, sentAt: day(30), lastSentAt: day(20), createdAt: day(30) })] }),
    brand('nobl', { approved: 12 }),
    brand('nobl', { approved: 2, programId: 'nobl-2' }),
    brand('hydroh', { approved: 0 }),
  ], now)
  const of = (k: string) => list.find((r) => r.brandKey === k)
  check('every brand the member works with is listed once, a brand with two programs once', list.length === 9 && list.filter((r) => r.brandKey === 'nobl').length === 1 && of('nobl')?.approved === 12 && of('nobl')?.programId === 'nobl')
  check('brands not asked yet come first, most approved first', list[0].brandKey === 'nobl' && list[0].state === 'ready' && list[1].brandKey === 'old' && list[2].brandKey === 'hydroh')
  check('a put off more than 60 days ago is ready again; a recent one says when', of('old')?.state === 'ready' && of('zest')?.state === 'put-off' && /You put this off on Dec 7\./.test(of('zest')?.words ?? ''))
  check('a retainer ask still open says it is waiting, or that a follow-up is due, and cannot be sent again', of('glow')?.state === 'waiting' && /Asked Dec 15, waiting for a reply\./.test(of('glow')?.words ?? '') && of('due')?.state === 'follow-up-due' && !RETAINER_SENDABLE.has('waiting') && !RETAINER_SENDABLE.has('follow-up-due'))
  check('an ad set ask still open holds the brand: one ask at a brand at a time', of('sun')?.state === 'ad-set-waiting' && !RETAINER_SENDABLE.has('ad-set-waiting') && /record the answer or close it/.test(of('sun')?.words ?? ''))
  check('no answer after two follow-ups can be closed and asked again', of('quiet')?.state === 'no-answer' && !!of('quiet')?.openId && RETAINER_SENDABLE.has('no-answer'))
  check('a brand that answered shows its answer and is not asked again', of('calm')?.state === 'answered' && of('calm')?.said === 'yes' && /Yes, it offers a monthly retainer, 6 videos a month\. CALM told you on Dec 12\./.test(of('calm')?.words ?? '') && !RETAINER_SENDABLE.has('answered') && list.at(-1)?.brandKey === 'calm')
  check('the ready line says only what Trybe shows', of('nobl')?.words === 'Trybe: 12 of your videos approved.' && of('zest')?.state === 'put-off')
  const zero = dealDraft('retainer', { brand: 'Hydroh', approved: 0, commit: 8 })
  check('a brand with no approved videos gets no "I’ve really enjoyed making videos for you"', !/enjoyed making videos/.test(zero) && /I’d love to make videos for Hydroh every month\./.test(zero) && /I could commit to 8 videos a month\./.test(zero))
  check('a brand with approved videos keeps the count', /I’ve really enjoyed making videos for NOBL, and you’ve approved 12 of mine so far\./.test(dealDraft('retainer', { brand: 'NOBL', approved: 12 })))
  check('no retainer message names an amount', list.every((r) => amountIn(dealDraft('retainer', { brand: r.brandName, approved: r.approved, commit: 8 })) === null))
  const TA = read('components/labs/TrybeAttribution.tsx')
  check('Sales tracking shows the list, with one videos-a-month field for every message', /<RetainerList programs=\{data\.programs\} now=\{now\} onChanged=\{load\} \/>/.test(TA) && /Videos a month you could commit to \(optional, goes in every message\)/.test(TA) && /dealDraft\('retainer', dealFactsOf\(v, \{ contact, commit \}\)\)/.test(TA))
  check('each brand: copy, open on Trybe, I sent it (recorded as from the list), not now', /action: 'sent', programId: v\.programId, kind: 'retainer', trigger: 'retainer-list'/.test(TA) && /action: 'not-now', programId: v\.programId, kind: 'retainer', trigger: 'retainer-list'/.test(TA) && /Open \{v\.brandName\} on Trybe/.test(TA))
  check('MVP sends nothing from the list', /MVP does not send these\. Copy each one, send it to the brand on Trybe/.test(TA) && !/requestTrybeApi\('POST'/.test(TA))
}

// ── words ──
const said = [plain, retainerAsk(4), ASK_WORDS.retainer, ...[PP, OR, read('components/labs/TrybeAttribution.tsx'), read('lib/brand-deals.ts'), read('components/campaigns/MessageBrandModal.tsx'), read('components/campaigns/BulkMessageBrandModal.tsx')].flatMap((t) => t.match(/[^\n]*retainer[^\n]*/gi) || [])]
check('no long dash in anything about the retainer question', said.every((t) => !/[\u2013\u2014]/.test(t)))

if (failures.length) { console.error(`retainer-ask: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('retainer-ask: all checks passed')
