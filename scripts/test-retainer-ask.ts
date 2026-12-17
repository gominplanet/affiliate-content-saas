// The retainer question in the messages that go to many brands (Seb, 2026-12-17).
// Run: npx tsx scripts/test-retainer-ask.ts
import { readFileSync } from 'node:fs'
import { retainerAsk, retainerCommit, amountIn, mentionsRetainer, RETAINER_COMMIT_MAX } from '../lib/retainer-ask'
import { ASKS, ASK_WORDS, ASK_SAYS, DEFAULT_ASKS, messageProblems } from '../lib/reconnect'
import { retainerList, askList, dealDraft, RETAINER_SENDABLE, type DealAnswer } from '../lib/brand-deals'
import { cleanRetainer, moneyWords, payWords, monthlyPay, nextDue, retainerLine, retainerTotals, monthOnTrybe, sortRetainers, RETAINER_SEND_DAY_MAX, RETAINER_SEND_GAP_S, type Retainer } from '../lib/retainers'
import type { Request } from '../lib/attribution-check'

const failures: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) failures.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')

// ── the number the member could commit to ──
check('an empty or odd number is no number', retainerCommit('') === null && retainerCommit(null) === null && retainerCommit('abc') === null && retainerCommit(0) === null && retainerCommit(-3) === null && retainerCommit(RETAINER_COMMIT_MAX + 1) === null)
check('a number typed is kept whole', retainerCommit('4') === 4 && retainerCommit(4.4) === 4 && retainerCommit(RETAINER_COMMIT_MAX) === RETAINER_COMMIT_MAX)

// ── what the writer is told ──
const plain = retainerAsk(null)
check('the ask is plainly whether the brand would work with the creator on a monthly retainer, for a set number of videos', /interested in working with the creator on a monthly retainer/.test(plain) && /set number of videos a month/.test(plain))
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
  check('an ad set ask still open holds the brand: one ask at a brand at a time', of('sun')?.state === 'other-waiting' && !RETAINER_SENDABLE.has('other-waiting') && /Your own ad set ask, sent Dec 15, is still waiting\./.test(of('sun')?.words ?? '') && /record the answer or close it/.test(of('sun')?.words ?? ''))
  check('no answer after two follow-ups can be closed and asked again', of('quiet')?.state === 'no-answer' && !!of('quiet')?.openId && RETAINER_SENDABLE.has('no-answer'))
  check('a brand that answered shows its answer and is not asked again', of('calm')?.state === 'answered' && of('calm')?.said === 'yes' && /Yes, it offers a monthly retainer, 6 videos a month\. CALM told you on Dec 12\./.test(of('calm')?.words ?? '') && !RETAINER_SENDABLE.has('answered') && list.at(-1)?.brandKey === 'calm')
  check('the ready line says only what Trybe shows', of('nobl')?.words === 'Trybe: 12 of your videos approved.' && of('zest')?.state === 'put-off')
  const zero = dealDraft('retainer', { brand: 'Hydroh', approved: 0, commit: 8 })
  check('a brand with no approved videos gets no "I’ve really enjoyed making videos for you"', !/enjoyed making videos/.test(zero) && /I’d love to make videos for Hydroh every month\./.test(zero) && /I could commit to 8 videos a month\./.test(zero))
  check('a brand with approved videos keeps the count', /I’ve really enjoyed making videos for NOBL, and you’ve approved 12 of mine so far\./.test(dealDraft('retainer', { brand: 'NOBL', approved: 12 })))
  check('the message asks plainly whether they would work with the member on a retainer', /Would you be interested in working with me on a monthly retainer, where I commit to a set number of videos for you each month\?/.test(dealDraft('retainer', { brand: 'NOBL', approved: 12 })))
  // The same list for the own ad set question: the retainer ask open at a brand holds it the other way round.
  const ads = askList([
    brand('glow', { approved: 7, requests: [req({ brandKey: 'glow' })] }),
    brand('sun', { approved: 4, requests: [req({ brandKey: 'sun', kind: 'ad_set' })] }),
    brand('nobl', { approved: 12 }),
  ], now, 'ad_set')
  const ad = (k: string) => ads.find((r) => r.brandKey === k)
  check('the ad set list: its own ask waiting, a retainer ask holding the brand, a brand not asked ready', ad('sun')?.state === 'waiting' && ad('glow')?.state === 'other-waiting' && /Your retainer ask, sent Dec 15, is still waiting\./.test(ad('glow')?.words ?? '') && ad('nobl')?.state === 'ready')
  check('no retainer message names an amount', list.every((r) => amountIn(dealDraft('retainer', { brand: r.brandName, approved: r.approved, commit: 8 })) === null))
  const TA = read('components/labs/TrybeAttribution.tsx')
  check('Sales tracking points to Retainers and sends nothing itself', /href="\/trybe\?tab=retainers"/.test(TA) && !/RetainerList/.test(TA) && !/requestTrybeApi\('POST'/.test(TA) && !/sendInTrybeChat/.test(TA))
}

// ── THE RETAINERS PAGE (Seb, 2026-12-17: "a retainers section or submenu just for retainers") ──
{
  // What the member keeps about each retainer.
  const bad = (o: Record<string, unknown>) => { const r = cleanRetainer(o); return r.ok ? '' : r.error }
  check('a retainer needs its brand; numbers and dates must be real', /Say which brand/.test(bad({})) && /whole number from 1 to 500/.test(bad({ brandName: 'NOBL', videosPerMonth: 0 })) && /1 to 31/.test(bad({ brandName: 'NOBL', dueDay: 32 })) && /not a real date/.test(bad({ brandName: 'NOBL', startsOn: '2026-02-30' })) && /before the start/.test(bad({ brandName: 'NOBL', startsOn: '2026-05-01', endsOn: '2026-04-01' })) && /The pay is a number/.test(bad({ brandName: 'NOBL', payAmount: 'lots' })))
  const ok = cleanRetainer({ brandName: ' NOBL ', videosPerMonth: '8', payAmount: '$1,200', payCurrency: 'eur', payPer: 'month', dueDay: '25', status: 'nonsense', id: 'not-a-uuid', deliverables: '  8 videos\r\n raw files ' })
  check('what is typed is kept clean: pay without its symbol, a known currency, a known status, no stray id', ok.ok && ok.value.brandName === 'NOBL' && ok.value.videosPerMonth === 8 && ok.value.payAmount === 1200 && ok.value.payCurrency === 'EUR' && ok.value.status === 'active' && ok.value.id === undefined && ok.value.deliverables === '8 videos\n raw files' && ok.ok && cleanRetainer({ brandName: 'X', payCurrency: 'XYZ' }).ok && (cleanRetainer({ brandName: 'X', payCurrency: 'XYZ' }) as { value: { payCurrency: string } }).value.payCurrency === 'USD')
  const base: Retainer = { id: 'a', brandKey: 't:1', brandName: 'NOBL', trybeBrandId: '1', status: 'active', videosPerMonth: 8, payAmount: 1200, payCurrency: 'USD', payPer: 'month', startsOn: '2026-12-01', endsOn: null, dueDay: 25, deliverables: null, usageRights: null, paymentTerms: null, contact: null, notes: null, createdAt: '', updatedAt: '' }
  const R = (o: Partial<Retainer>): Retainer => ({ ...base, ...o })
  check('the pay is said in its own currency, a month and a video', payWords(base) === '$1,200 a month ($150 a video)' && payWords(R({ payAmount: 100, payPer: 'video' })) === '$100 a video ($800 a month)' && moneyWords(1200.5, 'EUR') === '€1,200.50' && payWords(R({ payAmount: null })) === null)
  check('a total over the months is a pay a month only when both dates are known', monthlyPay(R({ payAmount: 3000, payPer: 'total', startsOn: '2026-01-01', endsOn: '2026-04-01' })) === 1000 && monthlyPay(R({ payAmount: 3000, payPer: 'total', endsOn: null })) === null && /about \$1,000 a month/.test(payWords(R({ payAmount: 3000, payPer: 'total', startsOn: '2026-01-01', endsOn: '2026-04-01' })) ?? ''))
  check('the next videos are due on the day of the month, a 31st falling on the last day of a short month', JSON.stringify(nextDue(R({ dueDay: 31, startsOn: null }), '2026-11-15')) === '{"date":"2026-11-30","days":15}' && JSON.stringify(nextDue(R({ dueDay: 5 }), '2026-12-20')) === '{"date":"2027-01-05","days":16}' && JSON.stringify(nextDue(R({ dueDay: 25 }), '2026-12-25')) === '{"date":"2026-12-25","days":0}')
  check('nothing is due on a paused or ended retainer, after it ends, or before it starts', nextDue(R({ status: 'paused' }), '2026-12-17') === null && nextDue(R({ status: 'ended' }), '2026-12-17') === null && nextDue(R({ endsOn: '2026-12-20' }), '2026-12-21') === null && nextDue(R({ dueDay: 5, startsOn: '2027-02-10' }), '2026-12-17')?.date === '2027-03-05' && nextDue(R({ dueDay: null }), '2026-12-17') === null)
  check('the one line says the videos, pay, due day and dates', retainerLine(R({ endsOn: '2027-06-01' }), '2026-12-17') === '8 videos a month, $1,200 a month ($150 a video), due by the 25th, started Dec 1, ends or renews Jun 1' && /^1 video a month, .*starts Jan 3/.test(retainerLine(R({ videosPerMonth: 1, startsOn: '2027-01-03' }), '2026-12-17')) && retainerLine(R({ videosPerMonth: null, payAmount: null, dueDay: null, startsOn: null }), '2026-12-17') === 'No details yet.')
  const t = retainerTotals([R({ id: 'a', payAmount: 1000 }), R({ id: 'b', status: 'starting', payAmount: 150, payPer: 'video' }), R({ id: 'c', payAmount: 500, payCurrency: 'EUR', videosPerMonth: null }), R({ id: 'd', status: 'ended', payAmount: 9999 }), R({ id: 'e', payAmount: null })])
  check('the totals count what runs, a month, in each currency, and say how many had no pay', t.count === 4 && t.videos === 24 && t.videosUnknown === 1 && JSON.stringify(t.pay) === '[{"currency":"USD","amount":2200},{"currency":"EUR","amount":500}]' && t.payUnknown === 1)
  const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime()
  check('this month on Trybe counts the videos sent to the brand and approved in the member’s own month', JSON.stringify(monthOnTrybe([{ at: at(2026, 12, 2), status: 'approved' }, { at: at(2026, 12, 16), status: 'pending' }, { at: at(2026, 11, 30), status: 'approved' }, { at: null, status: 'approved' }], '2026-12-17')) === '{"sent":2,"approved":1}')
  check('active first, then agreed, paused, ended; by brand within each', sortRetainers([R({ brandName: 'Zest', status: 'ended' }), R({ brandName: 'Bolt', status: 'paused' }), R({ brandName: 'Calm', status: 'starting' }), R({ brandName: 'Oslo' }), R({ brandName: 'Alba' })]).map((r) => r.brandName).join() === 'Alba,Oslo,Calm,Bolt,Zest')
  check('sending keeps a person’s pace', RETAINER_SEND_GAP_S[0] >= 30 && RETAINER_SEND_GAP_S[1] >= RETAINER_SEND_GAP_S[0] && RETAINER_SEND_DAY_MAX <= 50)

  // The page.
  const P = read('components/labs/TrybeRetainersPage.tsx')
  const one = P.slice(P.indexOf('const sendOne = async'), P.indexOf('const sendPicked = async'))
  check('a send refuses a message with an amount, then checks the day’s room, before anything goes', one.indexOf('amountIn(text)') > 0 && one.indexOf("action: 'room'") > one.indexOf('amountIn(text)') && one.indexOf('sendInTrybeChat(') > one.indexOf("action: 'room'"))
  check('it goes into the brand’s own Trybe chat and counts as sent only when seen there, then is recorded for follow-ups', /findBrandChat\(chats\.current\.chats, \{ id: v\.brandId/.test(one) && /if \(!sent\.sent\) return \{ ok: false, why: sent\.text \}/.test(one) && /action: 'sent', programId: v\.programId, kind, trigger: PAGE_TRIGGER, text, channel: 'trybe'/.test(one) && /const PAGE_TRIGGER = 'retainers-page'/.test(P))
  check('no chat found says so, and how to send it by hand', /MVP found no chat with \$\{v\.brandName\}/.test(one))
  check('MVP posts to Trybe only through the checked chat send', !/requestTrybeApi\('POST'/.test(P))
  check('several at once wait 30 to 60 seconds between brands, can be stopped, and stop after failures or at the daily most', /RETAINER_SEND_GAP_S\[0\] \+ Math\.floor\(Math\.random\(\)/.test(P) && /stop\.current = true/.test(P) && /fails >= RETAINER_SEND_STOP_AFTER/.test(P) && /the most for a day/.test(P))
  check('nothing goes without a press: no send on load or on a timer', !/useEffect\([^)]*sendPicked/.test(P) && !/useEffect\([^)]*sendOne/.test(P) && /onClick=\{\(\) => void sendPicked\(\)\}/.test(P) && /onClick=\{\(\) => void send\(\)\}/.test(P))
  check('both questions, the retainer one and the own ad set one', /Would you work with me on a monthly retainer\?/.test(P) && /Do you run ABO, and could I have my own ad set\?/.test(P) && /ad_set: 'ad-set-asked'/.test(P))
  check('copy, I sent it myself and not now are kept, and a put off is not counted as a send', /trigger: 'retainers-copied'/.test(P) && /trigger: 'retainers-put-off'/.test(P) && /Copy/.test(P))
  check('without SCOUT the page says why and still offers the copy', /You can still copy each message and send it on Trybe yourself\./.test(P))
  check('every link names where it goes', /Open \{v\.brandName\} on Trybe/.test(P) && /Open \{v\.brandName\} in Sales tracking/.test(P) && !/>\s*(Click here|Open|Go|Send now)\s*</.test(P))
  check('a retainer keeps its videos, pay, dates, due day, deliverables, usage rights, payment terms, contact and notes', ['Videos a month', 'Pay', 'Currency', 'Videos due by (day of the month)', 'Starts', 'Ends or renews', 'Contact at the brand', 'What you deliver', 'Usage rights', 'How and when you are paid', 'Notes'].every((w) => P.includes(w)))
  check('a brand that said yes in Sales tracking, and a deal tracked in My brands, are offered for their details', /said yes to a retainer/.test(P) && /tracked in My brands since/.test(P) && /action: 'retainers'/.test(P))
  check('the page reads what was sent this month from the member’s own Trybe submissions', /submissions\?period=all&page=1&limit=100/.test(P) && /monthOnTrybe\(readSubmissions\(x\.json\), todayHere\(\)\)/.test(P))
  check('a failed read looks different from an empty one', /MVP could not read your Trybe submissions to this brand just now\./.test(P) && /SCOUT could not read your brands from Trybe/.test(P))

  // The server.
  const RR = read('app/api/retainers/route.ts')
  check('the route exports only its handler and settings', (RR.match(/^export /gm) || []).length === (RR.match(/^export (async function POST|const (runtime|dynamic|maxDuration))/gm) || []).length)
  check('the route is open where Sales tracking is, and each member reads and changes only their own', /canUseTrybePreview\('attribution_check', tier\)/.test(RR) && (RR.match(/\.eq\('user_id', /g) || []).length >= 4)
  check('the daily most counts what this page sent in the last 24 hours', /\.eq\('trigger', PAGE_TRIGGER\)/.test(RR) && /PAGE_TRIGGER = 'retainers-page'/.test(RR) && /RETAINER_SEND_DAY_MAX/.test(RR) && /24 \* 3600_000|86_400_000/.test(RR))
  const M = read('supabase/migrations/497_retainers.sql')
  check('migration 497: safe to run twice, rows only through MVP', /create table if not exists public\.retainers/.test(M) && /create index if not exists/.test(M) && /enable row level security/.test(M) && !/create policy/.test(M) && !/drop table/.test(M))

  // The menu.
  const O = read('components/labs/TrybeOutreach.tsx'), N = read('components/labs/TrybeNav.tsx')
  check('Retainers is its own page under Earnings, where Sales tracking is, sending where the Inbox can', /\{ id: 'retainers', label: 'Retainers'[^\n]*group: 'track'/.test(O) && /\{tab === 'retainers' && attribution && <TrybeRetainersPage canSend=\{canInbox\}/.test(O) && (N.match(/\{ label: 'Retainers', icon: Handshake, tabs: \['retainers'\] \}/g) || []).length === 2)
  const OLD = read('components/labs/TrybeRetainers.tsx')
  check('the smart retainer in My brands is kept, still copy only, and points to Retainers', /export default function TrybeRetainers\(\{ canRead, scoutOpens \}/.test(OLD) && /<TrybeRetainers canRead=\{canMyBrands\} scoutOpens=\{scoutOpens\} \/>/.test(O) && /MVP never sends this for you/.test(OLD) && /href="\/trybe\?tab=retainers"/.test(OLD))
}

// ── words ──
const said = [plain, retainerAsk(4), ASK_WORDS.retainer, ...[PP, OR, read('components/labs/TrybeAttribution.tsx'), read('components/labs/TrybeRetainersPage.tsx'), read('lib/retainers.ts'), read('lib/brand-deals.ts'), read('components/campaigns/MessageBrandModal.tsx'), read('components/campaigns/BulkMessageBrandModal.tsx')].flatMap((t) => t.match(/[^\n]*retainer[^\n]*/gi) || [])]
check('no long dash in anything about the retainer question', said.every((t) => !/[\u2013\u2014]/.test(t)))

if (failures.length) { console.error(`retainer-ask: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('retainer-ask: all checks passed')
