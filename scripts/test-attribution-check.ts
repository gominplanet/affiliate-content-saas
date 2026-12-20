/**
 * ATTRIBUTION CHECK (Seb, 2026-12-15: "ASK EVERY BRAND HOW IT COUNTS A
 * MEMBER'S SALES"). Section 12's acceptance tests on Gomin Planet's brands,
 * then the rules under them, then the wiring:
 *
 *  1. Kings Loot gets the gap question with only what MVP knows; NOBL's store
 *     flag; Svaha's ad spend question and no Trybe-link flag; TAO Clean and
 *     Coat Defense the first question; a listing parses, and its label never
 *     sets the model; "We go off Meta, standard settings" is platform with no
 *     window and asks for it; two follow-ups, then no answer.
 *  2. One message per brand at a time; answers are never overwritten; pooled
 *     facts carry no member; a draft has no dashes and no year.
 *  3. Labs only, MVP never sends, the AI read is checked against the reply.
 *
 * Run: npx tsx scripts/test-attribution-check.ts
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import {
  adviceFor, checkReplyRead, draftFactsOf, draftText, factLine, flagsOf, followUpText, nextFollowUpAt, parseListing, parseWindow,
  modelOf, planAsk, pooledFacts, programWords, ruleRead, slowToBuy, trybeCountsWords, waitingOf, windowWords,
  type AdFacts, type Answer, type ProgramIn, type Request,
} from '../lib/attribution-check'

let failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`  ✓ ${name}`)
  else { failed++; console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail).slice(0, 700)}` : ''}`) }
}
const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')

const NOW = Date.parse('2026-12-15T18:00:00Z')
const DAY = 86_400_000
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString()
const ads = (o: Partial<AdFacts>): AdFacts => ({ active: 0, firstStart: null, withoutId: 0, domains: [], otherPages: [], notConnected: false, paysOnSpend: false, ...o })
const program = (o: Partial<ProgramIn> & { listingText?: string | null }): ProgramIn => ({
  brandKey: 't:b', brandName: 'Brand', programKey: '', programName: null, listing: parseListing(o.listingText ?? '30% of GMV'),
  joinedAt: '2026-10-01', submitted: 3, words: '', price: null, ads: null, mine: [], requests: [], pooled: null, ...o,
})
const answer = (o: Partial<Answer>): Answer => ({ model: 'unknown', window: null, channels: [], stores: [], quote: null, answeredAt: iso(2 * DAY), ...o })
const sent = (o: Partial<Request>): Request => ({ brandKey: 't:b', programKey: '', kind: 'first', status: 'sent', sentAt: iso(DAY), lastSentAt: iso(DAY), followUps: 0, createdAt: iso(DAY), ...o })
const DASH = /[–—]|\s-\s/

function main() {
  console.log('\nSection 12: Gomin Planet\'s brands')

  // Kings Loot: unknown model, Ad Watch sees 76 ads; the gap question.
  const kl = program({ brandKey: 't:kl', brandName: 'Kings Loot', words: 'Luggage & Travel, carry-on suitcase', ads: ads({ active: 76, firstStart: '2026-12-01', otherPages: ['His Gift Guide', 'The Modern Carry', 'Kings Loot Voyage'], domains: ['kingsloot.com'] }) })
  const klAsk = planAsk(kl, NOW, false)
  check('Kings Loot: 76 ads and no answer asks the gap question', klAsk?.kind === 'gap', klAsk)
  const gap = draftText('gap', draftFactsOf(kl, { creditedSales: 754, weeks: 6, contact: 'Rachael Smith' }))
  check('the gap message carries 76 ads since Dec 1, $754 over 6 weeks, and the three other pages',
    /^Hi Rachael! /.test(gap) && /we count 76 active ads in Meta’s Ad Library since Dec 1\./.test(gap) && /Trybe shows \$754 in sales over the last 6 weeks/.test(gap)
    && /your other pages \(His Gift Guide, The Modern Carry and Kings Loot Voyage\)/.test(gap), gap)
  const gapBare = draftText('gap', draftFactsOf(program({ brandName: 'Kings Loot', ads: ads({ active: 30 }) })))
  check('only what MVP knows goes in: no sales, no dates, no pages when not known', !/\$|sales over|since|other pages/.test(gapBare) && /we count 30 active ads/.test(gapBare), gapBare)
  const klTrybe = { ...kl, mine: [answer({ model: 'trybe', answeredAt: iso(DAY) })] }
  const slow = flagsOf(klTrybe, NOW).find((f) => f.kind === 'slow-to-buy')
  check('answered "Trybe attribution", the card says plainly what last click means for luggage', !!slow && !slow.red && /usually won’t count/.test(slow.text) && /not wrong/.test(slow.text), slow)

  // NOBL: two stores, one not connected per Rachael.
  const nobl = program({ brandKey: 't:nobl', brandName: 'NOBL', ads: ads({ active: 51, domains: ['nobltravel.com', 'noblplus.com'] }),
    mine: [answer({ model: 'unknown', stores: [{ domain: 'nobltravel.com', connected: 'yes' }, { domain: 'noblplus.com', connected: 'no', note: 'credits those orders by hand weekly' }] })] })
  const noblFlag = flagsOf(nobl, NOW).find((f) => f.kind === 'store-not-tracked')
  check('NOBL: the red flag "an ad store isn\'t tracked", with the note that NOBL credits them by hand weekly', !!noblFlag?.red && /An ad store isn’t tracked: noblplus\.com is not connected to Trybe/.test(noblFlag.text) && /NOBL: credits those orders by hand weekly/.test(noblFlag.text), noblFlag)
  const noblKnown = { ...nobl, mine: [answer({ model: 'trybe', stores: nobl.mine[0].stores })] }
  check('NOBL: no new first question once the model is known; while unknown it is still asked', planAsk(noblKnown, NOW, false) === null && planAsk(nobl, NOW, false)?.kind === 'gap', [planAsk(noblKnown, NOW, false), planAsk(nobl, NOW, false)])

  // Svaha: pays on ad spend.
  const svaha = program({ brandKey: 't:svaha', brandName: 'Svaha', listingText: '1.25% of ad spend', ads: ads({ active: 4, withoutId: 3, paysOnSpend: true }) })
  check('Svaha: ad spend, so the 4.5 question, not 4.1', planAsk(svaha, NOW, false)?.kind === 'ad_spend' && /pays on ad spend, could you tell me how we’ll see the spend on our videos/.test(draftText('ad_spend', draftFactsOf(svaha))))
  check('Svaha: no flag for links without a Trybe ID, even with a Trybe answer', !flagsOf({ ...svaha, mine: [answer({ model: 'trybe' })] }, NOW).some((f) => f.kind === 'links-without-id'))

  // TAO Clean and Coat Defense: brand-page ads with Trybe IDs, no answer.
  for (const name of ['TAO Clean', 'Coat Defense']) {
    const p = program({ brandName: name, ads: ads({ active: 3 }) })
    const a = planAsk(p, NOW, false)
    check(`${name}: ads running and no answer drafts the first question`, a?.kind === 'first' && a.trigger === 'ads-running' && /in the Trybe settings for your program, is the Attribution Model set to Meta or to Trybe \(7-day last click\)\?/.test(draftText('first', draftFactsOf(p))) && /which attribution setting do you use in Ads Manager/.test(draftText('first', draftFactsOf(p))), a)
  }

  // Per click (Seb's count, 2026-12-18: 3,197 Trybe brands pay "$0.10 per click (max $150.00 per submission)").
  const pc = parseListing('$0.10 per click (max $150.00 per submission, Videos only)')
  check('a fee per click is read as per click, never as $150 per video', pc.basis === 'per_click' && pc.perClick === 0.1 && pc.perSubmission === null, pc)
  check('a share of sales with a fee per click is a mix', parseListing('15% of GMV · $0.10 per click').basis === 'mixed')
  const clickOnly = program({ brandName: 'Clicky', listingText: '$0.10 per click (up to $35.00 per submission)', ads: ads({ active: 3 }) })
  check('per click only: no question about how sales are counted, and advice about clicks', planAsk(clickOnly, NOW, false) === null && adviceFor('unknown', 'per_click')?.title === 'Pays per click')
  // Listings.
  const mixed = parseListing('30% of GMV (Videos) · $25.00 per submission (Videos) · 30% of GMV (Statics)')
  check('"30% of GMV (Videos) · $25.00 per submission (Videos) · 30% of GMV (Statics)" is mixed, 30%, $25, model unknown', mixed.basis === 'mixed' && mixed.pct === 30 && mixed.perSubmission === 25 && mixed.hint === null, mixed)
  const pv = parseListing('12% of Purchase Value')
  const pvP = program({ brandName: 'Bloom', listingText: '12% of Purchase Value' })
  const pvAsk = planAsk(pvP, NOW, false)
  check('"12% of Purchase Value": 12%, a hint of platform (Meta), and still asked, worded to confirm', pv.pct === 12 && pv.basis === 'pct_of_sales_or_gmv' && pv.hint === 'platform' && pvAsk?.kind === 'confirm' && /lists its pay as a share of Purchase Value, which usually means Meta’s own numbers\. Is the Attribution Model in its Trybe settings set to Meta, or to Trybe \(7-day last click\)\?/.test(draftText('confirm', draftFactsOf(pvP))), [pv, pvAsk])
  check('the label alone never sets the model: no answer, no model', flagsOf(pvP, NOW).length === 0 && adviceFor('unknown', pv.basis) === null)

  // "We go off Meta, standard settings."
  const meta = ruleRead('We go off Meta, standard settings')
  check('"We go off Meta, standard settings" reads as platform with no window', meta.model === 'platform' && meta.window === null, meta)
  const metaAi = checkReplyRead({ attribution_model: 'platform', click_days: 7, view_days: 1, platform_window_raw: '7-day click, 1-day view' }, 'We go off Meta, standard settings')
  check('an AI that guesses 7-day click, 1-day view from "standard settings" is overruled: no window', metaAi.model === 'platform' && (metaAi.window === null || (metaAi.window.clickDays === null && metaAi.window.viewDays === null)), metaAi)
  const afterMeta = program({ brandName: 'Movira', mine: [answer({ model: 'platform', window: null, answeredAt: iso(DAY) })], requests: [sent({ status: 'answered', createdAt: iso(3 * DAY) })] })
  const winAsk = planAsk(afterMeta, NOW, false)
  check('so it drafts 4.2, the window question', winAsk?.kind === 'window' && /which attribution window is set in Meta for those campaigns \(click days, and whether view-through counts\)\?/.test(draftText('window', draftFactsOf(afterMeta, { contact: 'Ana' }))), winAsk)

  // No reply: 5 days, then 7 more, then no answer.
  const r0 = sent({ sentAt: iso(4 * DAY), lastSentAt: iso(4 * DAY) })
  const r1 = sent({ sentAt: iso(5 * DAY), lastSentAt: iso(5 * DAY) })
  const r2 = sent({ sentAt: iso(12 * DAY), lastSentAt: iso(7 * DAY), followUps: 1 })
  const r3 = sent({ sentAt: iso(19 * DAY), lastSentAt: iso(7 * DAY), followUps: 2 })
  const s = [r0, r1, r2, r3].map((r) => waitingOf(r, NOW))
  check('waiting at 4 days, the first follow-up at 5, the second 7 days after it, then no answer 7 days after that',
    s[0].state === 'waiting' && s[1].state === 'follow_up_due' && (s[1] as { which: number }).which === 1 && s[2].state === 'follow_up_due' && (s[2] as { which: number }).which === 2 && s[3].state === 'no_answer', s)
  const quiet = program({ brandName: 'Vincero', requests: [r3] })
  const red = flagsOf(quiet, NOW).find((f) => f.kind === 'no-answer')
  check('no answer after two follow-ups is a red flag, said as facts', !!red?.red && /has not said how it counts sales after your question and two follow-ups/.test(red.text) && !/dishonest|lying|scam|shady/i.test(red.text + red.next))
  check('the next follow-up is due 5 days after the question, 7 after the first follow-up', nextFollowUpAt(0, NOW) === iso(-5 * DAY) && nextFollowUpAt(1, NOW) === iso(-7 * DAY))
  const fu = followUpText('first', draftFactsOf(program({ brandName: 'TAO Clean' }), { contact: 'Jo' }))
  check('the follow-up is one friendly line', /^Hi Jo, just bumping this in case it got buried: whether your program tracks sales with Trybe attribution or platform attribution/.test(fu) && fu.endsWith('? Thanks!'), fu)

  console.log('\nThe rules under them')
  check('one message per brand at a time', planAsk(kl, NOW, true) === null)
  check('a program that pays per video is not asked about sales', planAsk(program({ listingText: '$100.00 per submission' }), NOW, false) === null)
  check('an answer older than 90 days is re-confirmed, worded to confirm', planAsk(program({ brandName: 'GNGR Labs', mine: [answer({ model: 'trybe', answeredAt: iso(95 * DAY) })] }), NOW, false)?.kind === 'reconfirm'
    && /I understand your program uses Trybe attribution\. Is that still right\?/.test(draftText('reconfirm', { brand: 'GNGR Labs', understood: { model: 'trybe' } })))
  check('a store in the ads the answer did not cover is asked about', planAsk(program({ brandName: 'NOBL', ads: ads({ domains: ['noblplus.com'] }), mine: [answer({ model: 'trybe' })] }), NOW, false)?.kind === 'store'
    && /I noticed some of our ads link to noblplus\.com\. Is that store connected to Trybe/.test(draftText('store', { brand: 'NOBL', domain: 'noblplus.com' })))
  check('what other creators said is confirmed, never taken as the member\'s answer', planAsk(program({ brandName: 'Chef Preserve', pooled: pooledFacts([answer({ model: 'trybe', memberId: 'a' })], NOW) }), NOW, false)?.kind === 'confirm')
  check('Trybe attribution with ads whose links miss the Trybe link is a red flag', flagsOf(program({ brandName: 'DOUXDS', ads: ads({ active: 5, withoutId: 2 }), mine: [answer({ model: 'trybe' })] }), NOW).some((f) => f.kind === 'links-without-id' && f.red))
  check('platform with no window: a note, then a red flag once the window question went unanswered',
    flagsOf(program({ mine: [answer({ model: 'platform' })] }), NOW).find((f) => f.kind === 'platform-no-window')?.red === false
    && flagsOf(program({ mine: [answer({ model: 'platform', answeredAt: iso(30 * DAY) })], requests: [sent({ kind: 'window', sentAt: iso(25 * DAY), lastSentAt: iso(8 * DAY), followUps: 2, createdAt: iso(25 * DAY) })] }), NOW).find((f) => f.kind === 'platform-no-window')?.red === true)
  check('windows read as days; words that name none are none', JSON.stringify(parseWindow('We use 7-day click, 1-day view')) === JSON.stringify({ raw: '7-day click, 1-day view', clickDays: 7, viewDays: 1, engagedView: null })
    && parseWindow('7DC/1DV')?.clickDays === 7 && parseWindow('1 day click only')?.viewDays === 0 && parseWindow('standard settings') === null && windowWords(parseWindow('28-day click and engaged-view')) === '28-day click, engaged-view')
  check('slow to buy: luggage or jewelry, or $150 and up', slowToBuy({ words: 'Luggage & Travel' }) && slowToBuy({ words: 'fine jewelry' }) && slowToBuy({ price: 199 }) && !slowToBuy({ words: 'coffee pods', price: 24 }))
  check('the program said in a message: its own name, never the brand twice', programWords('Kings Loot', 'Kings Loot') === 'your' && programWords('NOBL', 'Creator Videos') === 'the Creator Videos program' && programWords('NOBL', 'Summer Program') === 'the Summer Program')
  const all = ['first', 'confirm', 'window', 'gap', 'store', 'ad_spend', 'reconfirm'].map((k) => draftText(k as 'first', draftFactsOf(kl, { creditedSales: 754, weeks: 6 })))
  check('no draft has a dash or a year, and none talks about the creator\'s rate', all.every((t) => !DASH.test(t) && !/\b20\d\d\b/.test(t) && !/\b(commission|rate|raise|% of)\b/i.test(t)), all.find((t) => DASH.test(t) || /\b20\d\d\b/.test(t)))

  console.log('\nWhat members know together')
  const pool = pooledFacts([
    answer({ memberId: 'a', model: 'trybe', answeredAt: '2026-12-10T00:00:00Z', stores: [{ domain: 'kingsloot.com', connected: 'yes' }], quote: 'Rachael: we use Trybe tracking', shared: true }),
    answer({ memberId: 'b', model: 'trybe', answeredAt: '2026-12-02T00:00:00Z', shared: true }),
    answer({ memberId: 'b', model: 'platform', answeredAt: '2026-10-02T00:00:00Z', supersededBy: 'x', shared: true }),
    answer({ memberId: 'c', model: 'trybe', answeredAt: '2026-11-20T00:00:00Z', shared: true }),
    answer({ memberId: 'd', model: 'platform', answeredAt: '2026-11-01T00:00:00Z', shared: false }),
  ], NOW)!
  const line = factLine(pool)
  check('"Trybe attribution (last click). Reported by 3 creators, latest Dec 2026. Stores: kingsloot.com ✓"', line.model === 'Trybe attribution (last click)' && line.reported === 'Reported by 3 creators, latest Dec 2026.' && line.stores === 'kingsloot.com ✓', line)
  check('a superseded answer and one not shared never count', !pool.conflict && pool.reports === 3)
  check('only facts about the brand: no member, no quote, no contact', !JSON.stringify(pool).includes('Rachael') && !JSON.stringify(pool).match(/memberId|quote/))
  const split = pooledFacts([answer({ memberId: 'a', model: 'platform', window: parseWindow('7-day click'), answeredAt: '2026-12-01T00:00:00Z' }), answer({ memberId: 'b', model: 'trybe', answeredAt: '2026-10-05T00:00:00Z' })], NOW)!
  check('answers that disagree are shown with their dates', split.conflict && factLine(split).conflict === 'Dec 2026: platform, 7-day click / Oct 2026: Trybe', factLine(split).conflict)
  check('a fact older than 90 days may be out of date', pooledFacts([answer({ memberId: 'a', model: 'trybe', answeredAt: iso(100 * DAY) })], NOW)!.stale && /may be out of date/.test(factLine(pooledFacts([answer({ memberId: 'a', model: 'trybe', answeredAt: iso(100 * DAY) })], NOW)!).reported))

  console.log('\nWhat it means for the videos')
  const lc = adviceFor('trybe', 'pct_of_sales_or_gmv', { active: 76, brand: 'Kings Loot' })!
  check('last click: make people tap now', /click is what pays/.test(lc.title) && lc.points.some((t) => /reason to tap now/.test(t)) && lc.points.some((t) => /Kings Loot runs 76 of your ads/.test(t)))
  check('platform: story and hook; ad spend: many hooks; per video: volume', /hook that holds attention/.test(adviceFor('platform', 'pct_of_sales_or_gmv')!.points.join(' ')) && /many distinct hooks/.test(adviceFor('unknown', 'ad_spend')!.points.join(' ')) && /Volume/.test(adviceFor('unknown', 'per_submission')!.points.join(' ')))
  check('advice is never a promise of earnings', ![lc, adviceFor('platform', 'mixed')!].some((a) => /will earn|guarantee|you'll make/i.test(a.points.join(' '))))

  console.log('\nReading the brand\'s reply')
  // Trybe's own setting words (the brand's commission rules: Attribution Model, Meta or Trybe).
  check('an answer in Trybe\'s own setting words is read', ruleRead('It\'s set to Trybe').model === 'trybe' && ruleRead('Our attribution model is Trybe').model === 'trybe' && ruleRead('We use the Trybe model').model === 'trybe' && ruleRead('Attribution model is set to Meta').model === 'platform' && ruleRead('We switched to Trybe last month').model === 'trybe')
  check('loose answers map carefully', ruleRead('we use Trybe\'s tracking').model === 'trybe' && ruleRead('Meta handles it').model === 'platform' && ruleRead('it\'s 30% of everything').model === 'unknown' && ruleRead('We pay you 1.25% of ad spend').model === 'not_applicable')
  const store = ruleRead('Orders on noblplus.com are not connected, we credit those by hand weekly. nobltravel.com is connected.')
  check('stores from the reply, with whether they are connected', store.stores.find((s) => s.domain === 'noblplus.com')?.connected === 'no' && store.stores.find((s) => s.domain === 'nobltravel.com')?.connected === 'yes', store.stores)
  const odd = checkReplyRead({ attribution_model: 'trybe', stores: [{ domain: 'madeup.com', connected: 'yes' }], quote: 'something never said', channels: ['Meta', 'Pinterest'] }, 'We use Trybe attribution on all of it.')
  check('the AI read is checked against the reply: no store or quote it made up, no field outside the list', odd.model === 'trybe' && !odd.stores.length && odd.quote === 'We use Trybe attribution on all of it.' && !odd.channels.includes('Pinterest'), odd)
  check('an AI answer that is not JSON falls back to the rules', checkReplyRead(null, 'Meta handles it').model === 'platform')

  console.log('\nThe wiring')
  const R = read('app/api/attribution/route.ts')
  check('the route exports only its handler and Next\'s settings', (R.match(/^export /gm) || []).length === 4 && /export async function POST/.test(R))
  // OPEN (Seb, 2026-12-15): Pro, TRYBE MVP Free and Plus; the AI read of a reply on Pro and Plus.
  check('open to Pro, TRYBE MVP Free and Plus, checked on the server', /canUseTrybePreview\('attribution_check', tier\)/.test(R) && /attribution_check: 'labs'/.test(read('lib/labs-preview.ts')))
  check('the AI read of a reply: Pro and Plus; Free gets the rules, and is told so', /const pro = canUsePreview\('attribution_check', tier\)/.test(R) && /let aiOpen = pro \|\| !!plus\?\.plan/.test(R) && /if \(!aiOpen\) why = `The AI read of a brand\\u2019s answer comes with \$\{TRYBE_PLAN_NAME\} \(\$\{PAID_REPLY_READS_MONTHLY\} reads a month\)`/.test(R) && !/by its own rules/.test(R) && /if \(aiOpen\) try \{/.test(R))
  // A MOST IT CAN COST (2026-12-16, TRYBE MVP Plus at $39): Plus counts its AI reads a billing month.
  check('Plus has a count of AI reads a billing month, then the rules, said so; a failed count spends nothing', /const monthly = plus\.trialing \? TRIAL_REPLY_READS : PAID_REPLY_READS_MONTHLY/.test(R) && /plusCountWindow\(\{ periodStart: plus\.periodStart, periodEnd: plus\.periodEnd \}\)\.startISO/.test(R) && /\.eq\('feature', 'attribution_reply_read'\)\.gte\('created_at', since\)/.test(R) && /if \(cErr\) \{ aiOpen = false;/.test(R) && /\(count \?\? 0\) >= monthly\) \{ aiOpen = false; why = `You have used the \$\{monthly\} AI reads/.test(R) && /feature: 'attribution_reply_read'/.test(R))
  check('MVP never sends: the route only records what the member sent', !/requestTrybeApi|sendMessage|\/messages['"]\s*,\s*\{\s*method: 'POST'|gmail|smtp/i.test(R) && /action === 'sent'/.test(R))
  check('one message per brand at a time on the server too, in each lane (the attribution question; an ad set or retainer ask)', /\.eq\('brand_key', program\.brand_key\)\.in\('kind', laneOf\(kind\)\)\.in\('status', \['drafted', 'sent'\]\)/.test(R) && /status: 409/.test(R))
  check('an answer never overwrites: the older ones are marked superseded', /update\(\{ superseded_by: added\?\.id \}\)/.test(R) && !/attribution_answers'\)\.update\(\{ attribution_model/.test(R))
  check('pooled on the server, so no member id leaves it', /pooledFacts\(shared\.filter/.test(R) && /toAnswer\(a, false\)/.test(R))
  check('the AI read has a deadline and a fallback that says it was used', /AbortSignal\.timeout\(40_000\)/.test(R) && /ruleRead\(text\)/.test(R) && /how, why/.test(R))
  const M = read('supabase/migrations/494_attribution_check.sql')
  check('migration 494: safe to run twice, rows only through MVP', (M.match(/create table if not exists/g) || []).length === 4 && (M.match(/enable row level security/g) || []).length === 4 && !/create policy/.test(M) && /unique \(brand_key, program_key\)/.test(M) && /superseded_by\s+uuid/.test(M))
  const UI = read('components/labs/TrybeAttribution.tsx')
  check('the page says MVP never sends, and "I sent it" only records', /MVP never sends anything from this page/.test(UI) && /MVP does not send this/.test(UI) && !/requestTrybeApi\('POST'/.test(UI))
  check('the sharing toggle says what is shared and what never is', /facts about the brand only/.test(UI) && /Never who asked, what you earn, your ads or the brand contact's name/.test(UI))
  check('an AI read that failed looks different from one that worked', /Read by AI\. Check each field before you save\./.test(UI) && /so MVP read it by simple rules/.test(UI))
  check('every link names where it goes', /Open \{row\.brandName\} on Trybe/.test(UI) && !/>\s*(Click here|Open|Go)\s*</.test(UI))
  const O = read('components/labs/TrybeOutreach.tsx')
  check('a Track page where it is open: Pro, TRYBE MVP Free and Plus', /\{ id: 'attribution', label: 'Sales tracking'[^\n]*group: 'track'/.test(O) && /if \(\(t === 'attribution' \|\| t === 'retainers'\) && !attribution\) return/.test(O) && /\{tab === 'attribution' && attribution && <TrybeAttribution plan=\{free \? \(paid \? 'plus' : 'free'\) : null\} \/>\}/.test(O)
    && /\(attribution \|\| \(!it\.tabs\.includes\('attribution'\) && !it\.tabs\.includes\('retainers'\)\)\)/.test(read('components/labs/TrybeNav.tsx')) && /attribution=\{canUseTrybePreview\('attribution_check', tier\)\}/.test(read('app/(dashboard)/trybe/page.tsx')) && /attribution=\{previewOpenToPro\('attribution_check'\)\}/.test(read('app/(dashboard)/trybe/page.tsx')) && /'adwatch', 'attribution', 'retainers'(, '[A-Za-z]+')*\]/.test(read('lib/trybe-free.ts')))
  check('Ad Watch\'s alerts open the brand\'s question', /Draft the question for \{a\.brand\} in Sales tracking/.test(read('components/labs/TrybeAdWatch.tsx')) && /tab=attribution&brand=/.test(read('components/labs/TrybeAdWatch.tsx')) && /<TrybeAdWatch attribution=\{attribution\} \/>/.test(O))

  console.log('\nThe brand\u2019s own pay rule on Trybe (Seb\u2019s count, 2026-12-18)')
  {
    const tr = program({ brandName: 'Hearth', trybeCounts: 'trybe' })
    check('a rule counted by Trybe settles it: 7-day last click, nothing to ask', modelOf(tr).model === 'trybe' && modelOf(tr).from === 'trybe' && planAsk(tr, NOW, false) === null, [modelOf(tr), planAsk(tr, NOW, false)])
    check('its advice is Trybe attribution\u2019s', /Trybe attribution/.test(adviceFor(modelOf(tr).model, 'pct_of_sales_or_gmv')?.title ?? ''))
    const pl = program({ brandName: 'Kestrel', trybeCounts: 'platform' })
    const plAsk = planAsk(pl, NOW, false)
    const plDraft = draftText('confirm', draftFactsOf(pl))
    check('a rule counted from Meta: confirm it and ask the window, which Trybe\u2019s rule does not show', plAsk?.kind === 'confirm' && plAsk.trigger === 'trybe-data' && /platform attribution \(Meta’s own numbers\)/.test(plDraft) && /which attribution window is set in Meta/.test(plDraft) && !DASH.test(plDraft), [plAsk, plDraft])
    check('and the missing window is flagged, amber', flagsOf(pl, NOW).some((f) => f.kind === 'platform-no-window' && !f.red))
    const plWin = program({ brandName: 'Kestrel', trybeCounts: 'platform', pooled: pooledFacts([answer({ model: 'platform', window: parseWindow('7-day click, 1-day view'), memberId: 'a' })], NOW) })
    check('members\u2019 window joins a Meta rule when they agree', !!windowWords(modelOf(plWin).window) && /other members say its window is/.test(planAsk(plWin, NOW, false)?.why ?? '') && !/which attribution window/.test(draftText('confirm', draftFactsOf(plWin))), [modelOf(plWin), planAsk(plWin, NOW, false)])
    check('a rule that counts both ways is still asked', planAsk(program({ trybeCounts: 'both' }), NOW, false)?.kind === 'first')
    check('the gap question still comes first when Meta shows many untracked ads', planAsk(program({ trybeCounts: 'trybe', ads: ads({ active: 30, trybe: null }) }), NOW, false)?.kind === 'gap')
    check('Trybe\u2019s tracking with ad links that carry no Trybe link is flagged', flagsOf(program({ trybeCounts: 'trybe', ads: ads({ active: 4, withoutId: 2 }) }), NOW).some((f) => f.kind === 'links-without-id'))
    const differs = flagsOf(program({ brandName: 'Hearth', trybeCounts: 'platform', mine: [answer({ model: 'trybe' })] }), NOW).find((f) => f.kind === 'differs-from-trybe')
    check('an answer that differs from the rule is two facts, amber, never the brand being wrong', !!differs && !differs.red && /Hearth told you Trybe attribution/.test(differs.text) && /counted with Meta’s numbers/.test(differs.text) && !/dishonest|lie|wrong|false/i.test(differs.text + differs.next), differs)
    check('an answer that agrees raises nothing', !flagsOf(program({ trybeCounts: 'trybe', mine: [answer({ model: 'trybe' })] }), NOW).some((f) => f.kind === 'differs-from-trybe'))
    check('the brand\u2019s answer still comes first', modelOf(program({ trybeCounts: 'platform', mine: [answer({ model: 'trybe' })] })).from === 'mine')
    const words = (['trybe', 'platform', 'both'] as const).map((t) => trybeCountsWords(t, 'Hearth'))
    check('the card says what the rule means, in plain words', /7-day last click/.test(words[0]) && /Meta’s own numbers/.test(words[1]) && /not show it|does not show/.test(words[1]) && /Ask which applies/.test(words[2]) && !words.some((w) => DASH.test(w)), words)
    check('a fee per purchase is pay on sales', parseListing('$0.50 per purchase').basis === 'pct_of_sales_or_gmv' && parseListing('$0.50 per purchase').perOrder === 0.5)
    const UI = read('components/labs/TrybeAttribution.tsx')
    check('the page says the rule underneath says which, and where a reading came from', /the pay rule underneath says which, and MVP reads it for each brand/.test(UI) && /Read from its pay rule in Trybe&rsquo;s brand list, not from the brand\./.test(UI) && !/Trybe no longer shows which/.test(UI))
  }

  if (failed) { console.log(`\n❌ attribution-check: ${failed} failed`); process.exit(1) }
  console.log('\n✅ attribution-check: every brand is asked how it counts sales, the member sends it, answers are kept and pooled as facts, and a label is never the answer')
}

main()
