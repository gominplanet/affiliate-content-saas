// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHAT A VIDEO PAYS, HOW CROWDED, NEW, STATICS (Seb, 2026-10-14, after Rob's
// Oink Suite video: "build all 4"). The figure per approved video comes from
// real results first and never turns a % of sales into a made-up dollar
// amount; OPEN, FILLING or CROWDED says why; NEW does not call every brand
// new the week MVP started collecting.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ruleText, payLines, readTerm, estimatePay, payReadOf, payCurrency, USD_PER, salesCountedBy } from '../lib/trybe-pay'
import { readDirectoryItem } from '../lib/trybe-directory'
import { payPasses, BROWSE_SORTS } from '../lib/trybe-outreach'
import { crowdOf, mergeSnapshot, pickBaseline, isNewBrand, readFilters, filterCheck, readDirStats } from '../lib/trybe-finder'
import { pickScore, staticsOf, readPriorities, DEFAULT_PRIORITIES, weighScore } from '../lib/trybe-pick'

let failed = 0
function check(name: string, ok: boolean, detail = '') {
  if (ok) console.log(`  ok  ${name}`)
  else { failed++; console.error(`  FAIL ${name}${detail ? `: ${detail}` : ''}`) }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

// ── TRYBE's own pay lines ──
check('a rule is displayValue + displayLabel, as TRYBE\'s page shows it', ruleText({ displayValue: '15%', displayLabel: 'of GMV' }) === '15% of GMV' && ruleText({ displayText: '$40 per approved video' }) === '$40 per approved video' && ruleText({ text: 'old shape' }) === 'old shape')
const dir = readDirectoryItem({ brandId: 'abc12345', brandName: 'Glow', commissionRules: [{ displayValue: '$50', displayLabel: 'per submission' }, { displayValue: '10%', displayLabel: 'of GMV' }] })
check('the directory now keeps those rules as its pay line (it read none before)', !!dir && dir.payText === '$50 per submission · 10% of GMV', dir?.payText || '')
const lines = payLines({ commissionRules: [{ displayValue: '12%', displayLabel: 'of ad spend' }], programs: [{ commissionRules: [{ displayText: 'Guaranteed $600 this period if you submit 12 videos' }] }] }, '12% of ad spend')
check('pay lines come from the entry, its programs, and the kept line, once each', lines.length === 2 && lines[0] === '12% of ad spend' && /Guaranteed \$600/.test(lines[1]), JSON.stringify(lines))

// ── Every way TRYBE pays ──
const t = (s: string) => readTerm(s)
check('% of GMV, % of ad spend, per order, flat, bonus and retainer are each read', t('15% of GMV')?.kind === 'gmv' && t('10% of ad spend')?.kind === 'adSpend' && t('$3 per order')?.kind === 'perOrder'
  && t('$50 per video')?.kind === 'flat' && t('$100 bonus at 20 videos')?.kind === 'bonus' && t('Guaranteed $500 if you submit 10 videos')?.kind === 'retainer' && t('Guaranteed $500 if you submit 10 videos')?.videos === 10)
check('a cap is read and never taken as the amount', t('20% of GMV, up to $150 per video')?.cap === 150 && t('20% of GMV, up to $150 per video')?.amount === 20 && t('$80 per video, capped at $60')?.amount === 80 && t('$80 per video, capped at $60')?.cap === 60)
check('"up to 10 videos" is not a cap, and a line with no number is not a term', t('$40 per video, up to 10 videos')?.cap === null && t('Paid every 14 days') === null)

// ── One figure per approved video ──
const flat = estimatePay({ lines: ['$50 per video', '10% of GMV'] })
check('a flat fee is the figure; the % of sales is said on top, never as dollars', flat.dollars === 50 && flat.basis === 'terms' && flat.guaranteed && flat.plus.some(p => /10% of the sales/.test(p)) && /\+$/.test(flat.short))
const ret = estimatePay({ lines: ['Guaranteed $600 this period if you submit 12 videos'] })
check('a retainer is spread over the videos it asks for', ret.dollars === 50 && ret.math.some(m => /\$600 guaranteed for 12 videos: \$50 a video/.test(m)))
const capped = estimatePay({ lines: ['$80 per video, capped at $60'] })
check('a cap holds the figure down and says so', capped.dollars === 60 && capped.capped)
const pctOnly = estimatePay({ lines: ['15% of GMV'] })
check('% of sales only reads "depends on sales", never $0', pctOnly.dollars === null && pctOnly.basis === 'variable' && pctOnly.short === 'Depends on sales')
const ads = estimatePay({ lines: ['8% of ad spend'] })
check('% of ad spend only reads "depends on ad spend"', ads.dollars === null && ads.short === 'Depends on ad spend')
const members = estimatePay({ lines: ['15% of GMV'], members: 37.5 })
check('members\' pooled results give a figure where the terms cannot', members.dollars === 37.5 && members.basis === 'members' && /members/.test(members.short))
const yours = estimatePay({ lines: ['$20 per video'], yours: { earnings: 900, approved: 12 }, members: 30 })
check('your own results with the brand come first', yours.dollars === 75 && yours.basis === 'yours' && /yours/.test(yours.short))
const unclear = estimatePay({ lines: ['Commission program'] })
check('terms MVP cannot read say so, and no pay at all says that', unclear.dollars === null && unclear.short === 'Pay terms unclear' && estimatePay({ lines: [] }).short === 'Pay not listed')

// ── The pay filter ──
const pr = payReadOf(['Guaranteed $500 if you submit 10 videos', '10% of ad spend'])
check('the pay filter reads ad spend and guaranteed pay term by term', payPasses(pr, 'adspend') && payPasses(pr, 'guaranteed') && !payPasses(payReadOf(['$50 per video']), 'guaranteed') && pr.dollars === 50)
check('a retainer\'s whole amount never passes as a fee per video', payReadOf(['Guaranteed $500 if you submit 10 videos']).dollars === 50)

// ── OPEN, FILLING, CROWDED ──
check('few creators and little going on is OPEN', crowdOf({ creators: 8, then: [6, 20], videosNow: 35, days: 30 }).level === 'open')
const filling = crowdOf({ creators: 25, then: [10, 100], videosNow: 150, days: 30 })
check('creators joining fast is FILLING, with why', filling.level === 'filling' && /15 joined in 30 days/.test(filling.why), filling.why)
check('many creators, or many videos a month, is CROWDED', crowdOf({ creators: 400 }).level === 'crowded' && crowdOf({ creators: 60, recent30: 900 }).level === 'crowded')
check('a short window is scaled to a month, not read as a quiet one', crowdOf({ creators: 20, then: [15, null], days: 10 }).level === 'filling')
check('no creator count is not judged', crowdOf({ creators: null }).level === null)
check('no creator count but recent videos is judged by the videos (TRYBE gives no creator counts now)', crowdOf({ creators: null, recent30: 500 }).level === 'crowded' && crowdOf({ creators: null, recent30: 150 }).level === 'filling' && crowdOf({ creators: null, recent30: 12 }).level === 'open' && /TRYBE gives no creator count/.test(crowdOf({ creators: null, recent30: 12 }).why))
check('30 day videos come from TRYBE\'s entry when it sends them', readDirStats({ brandId: 'abc12345', videosLast30Days: 44 }).videos30d === 44)
const snap = mergeSnapshot({ a: [1, 2] }, [{ brand_id: 'a', total_creators: 9, raw: {} }, { brand_id: 'b', total_creators: 3, raw: { approvedVideos: 7 } }], false)
check('a member\'s collection fills the day\'s snapshot, never rewrites it', snap.a[0] === 1 && snap.b[0] === 3 && snap.b[1] === 7 && mergeSnapshot({ a: [1, 2] }, [{ brand_id: 'a', total_creators: 9, raw: {} }], true).a[0] === 9)
check('the baseline is the snapshot nearest a month back, and never under a week', pickBaseline(['snap:2026-09-13', 'snap:2026-09-20', 'snap:2026-10-10'], '2026-10-14')?.key === 'snap:2026-09-13' && pickBaseline(['snap:2026-10-10'], '2026-10-14') === null)
check('Open only hides crowded brands and lists unknown ones after', filterCheck({ perVideo: null, creators: 5, stats: readDirStats({}), earningsBucket: null, amazon: null, starred: false, crowd: 'crowded' }, readFilters({ openOnly: true })).pass === false
  && filterCheck({ perVideo: null, creators: null, stats: readDirStats({}), earningsBucket: null, amazon: null, starred: false, crowd: null }, readFilters({ openOnly: true })).unknown.includes('openOnly'))

// ── NEW ──
const now = Date.parse('2026-10-14T12:00:00Z')
check('a brand TRYBE says joined this month is NEW', isNewBrand({ joinedAt: '2026-10-01T00:00:00Z', firstSeen: null, firstEver: null, now }))
check('every brand is not NEW the week MVP started collecting', !isNewBrand({ joinedAt: null, firstSeen: '2026-10-06T10:00:00Z', firstEver: '2026-10-06T09:00:00Z', now })
  && isNewBrand({ joinedAt: null, firstSeen: '2026-10-12T10:00:00Z', firstEver: '2026-10-06T09:00:00Z', now }))

// ── Statics ──
check('statics are read from format fields or the brand\'s own words, never said "no"', staticsOf({ contentTypes: ['VIDEO', 'STATIC'] }, null) === true && staticsOf({}, 'We want UGC photos and videos') === true && staticsOf({}, 'Video creators only') === null && staticsOf({}, 'no static electricity here') === null)
const pri = readPriorities({})
check('statics do not count until you say you make them', pri.statics === 0 && DEFAULT_PRIORITIES.statics === 0)
const p = pickScore({ totalCreators: 10, metaAds: null, top100Hits: null, tiktokShop: null, statics: true })
check('What you make weighs statics', weighScore(p, { ...pri, statics: 2 }) - weighScore(p, pri) === 20)
const q = pickScore({ totalCreators: 10, metaAds: null, top100Hits: null, tiktokShop: null, perVideo: 37.5, perVideoBasis: 'members', guaranteed: true })
check('Best bets says where the figure comes from, and guaranteed pay counts', q.reasons.some(r => /Members earn about \$37\.5/.test(r.text)) && q.reasons.some(r => /Guaranteed pay/.test(r.text)))

// ── Wiring ──
const R = read('app/api/labs/trybe/route.ts')
check('Find brands reads pay from the kept entry, with your and members\' results', /payLines\(r\.raw, r\.pay_text\)/.test(R) && /estimatePay\(\{ lines: linesBy\.get\(r\.brand_id\) \|\| \[\], yours: results\.yours\.get/.test(R) && /perVideo: estBy\.get\(x\.r\.brand_id\)\?\.dollars \?\? null/.test(R))
check('each collection writes the day\'s snapshot and a failure never fails it', /mergeSnapshot\(\(snapRow\?\.value \?\? null\) as Snapshot \| null, rows, trusted\)/.test(R) && /catch \{ \/\* the snapshot is extra/.test(R))
const O = read('components/labs/TrybeOutreach.tsx')
check('brand cards show NEW, the crowd word (with the pay, as Room and pay), the pay figure and statics', /<NewChip on=\{b\.is_new\} \/>/.test(O) && /<RoomPayChip roomPay=\{b\.room_pay\} crowd=\{b\.crowd\}/.test(O) && /<PayChip est=\{b\.pay_est\} payText=\{b\.pay_text\} basis=\{b\.pay_basis\} \/>/.test(O) && /<StaticsChip on=\{b\.statics\} \/>/.test(O))
check('the pay figure never goes into a message to a brand', /never put a rate in a message to a TRYBE brand/.test(read('components/labs/TrybeFinderControls.tsx')) && !/pay_est|estimatePay/.test(read('lib/trybe-outreach.ts')))

// ── TRYBE'S PAY UNDER program.rules (Seb's check, 2026-11-06: 0 of 8,354
// brands had a pay line, because TRYBE keeps pay there now). The shapes are
// the ones his query returned.
{
  const entry = (currency: string, rules: unknown[]) => ({ id: 'p-1', brandId: 'b-123456', brand: { id: 'b-123456', name: 'Kestrel', currency }, program: { id: 'p-1', name: 'Base', rules }, creatorEarningsBucket: '$10K+' })
  const flat = { type: 'FLAT_PER_APPROVED_SUBMISSION', value: '100', isActive: true, metricType: null, displayText: '$100.00 per submission' }
  const gmv = { type: 'PERCENTAGE_GMV', value: '15', isActive: true, metricType: null, displayText: '15% of GMV', displayLabel: 'of GMV' }
  const order = { type: 'FLAT_PER_ORDER', value: '25', isActive: true, metricType: null, displayText: '$25.00 per order (Videos only)' }
  const off = { type: 'FLAT_PER_APPROVED_SUBMISSION', value: '999', isActive: false, displayText: '$999.00 per submission' }
  const usd = entry('USD', [flat, gmv, order, off])
  const lines = payLines(usd)
  check('program.rules is read: TRYBE\'s own words, every active rule', lines.includes('$100.00 per submission') && lines.includes('15% of GMV') && lines.includes('$25.00 per order (Videos only)'))
  check('a rule TRYBE switched off is not pay', !lines.some((l) => /999/.test(l)))
  const e = estimatePay({ lines })
  check('a USD brand reads $100 a video, plus 15% of sales and $25 per order', e.dollars === 100 && e.basis === 'terms' && e.plus.some((p) => /15% of the sales/.test(p)) && e.plus.some((p) => /\$25 per order/.test(p)))
  check('the kept pay line is written at collection', /\$100\.00 per submission/.test(readDirectoryItem(usd)?.payText || ''))
  // Another currency: never read as dollars.
  const gbp = payLines(entry('GBP', [flat]))
  check('a GBP brand\'s fee is said in pounds with about how many dollars', gbp[0] === '£100 per approved video (about $127)' && estimatePay({ lines: gbp }).dollars === 127)
  const cad = payLines(entry('CAD', [{ ...order, value: '30' }]))
  check('a CAD fee per order is never read as $30', cad[0] === '30 CAD per order (about $21.60)' && readTerm(cad[0])?.kind === 'perOrder' && readTerm(cad[0])?.amount === 21.6)
  const odd = payLines(entry('XYZ', [flat]))
  check('a currency MVP has no rate for stays out of the dollar figure, in words', odd[0] === '100 XYZ per approved video, not counted in dollars' && estimatePay({ lines: odd }).dollars == null)
  check('a percent is the same in any currency: TRYBE\'s words kept', payLines(entry('EUR', [gmv]))[0] === '15% of GMV')
  // No words from TRYBE: built from the type and value.
  check('a rule without words is read from its type and value', payLines(entry('USD', [{ type: 'FLAT_PER_APPROVED_SUBMISSION', value: '40', isActive: true }]))[0] === '$40 per approved video'
    && payLines(entry('USD', [{ type: 'META_ANALYTICS', value: '20', isActive: true, metricType: 'purchase_value_percentage' }]))[0] === '20% of sales from its ads')
  check('an entry with no brand currency is taken as USD', payCurrency({ program: { rules: [] } }) === 'USD' && payCurrency(entry('gbp', [])) === 'GBP')
  check('the rates cover every currency in Seb\'s list', ['TRY', 'ILS', 'NOK', 'AUD', 'INR', 'CHF', 'MAD', 'MXN', 'CAD', 'EUR', 'ZAR', 'NZD', 'PLN', 'SEK', 'JPY', 'GBP', 'AED', 'DKK', 'USD', 'PHP'].every((c) => USD_PER[c] > 0))
  const J = read('lib/trybe-directory-refresh.ts') + read('app/api/cron/trybe-directory/route.ts')
  check('the directory job fills empty pay lines from the kept entry, never made up', /async function payLinePass/.test(J) && /\.is\('pay_text', null\)\.is\('left_at', null\)/.test(J) && /readDirectoryItem\(r\.raw\)\?\.payText \?\? null/.test(J) && /\.filter\(\(r\) => !!r\.pay_text && !!r\.name\)/.test(J) && /const pay = await payLinePass\(sb, new Date\(\)\.getUTCMinutes\(\) < 10 \? 12 : 1\)/.test(J) && /if \(after\) q = q\.gt\('brand_id', after\)/.test(J))
  check('an empty pay index is never kept for 12 hours', /if \(index\.read > 0\) \{ try \{ await admin\.from\('trybe_directory_meta'\)\.upsert\(\{ key: 'pay_index'/.test(R) && /Number\(\(hit\.value as \{ read\?: unknown \} \| null\)\?\.read\) > 0/.test(R))
}

// ── PER CLICK (Seb's count, 2026-12-18: 17 brands, TRYBE's META_ANALYTICS
// link_clicks rules, "$0.10 per click (max $150.00 per submission)"). Read
// before as a flat $0.10 a video, guaranteed.
{
  const t = readTerm('$0.10 per click (max $150.00 per submission, Videos only)')
  check('a fee per click is read as per click, its cap as the most per video', t?.kind === 'perClick' && t.amount === 0.1 && t.cap === 150, JSON.stringify(t))
  check('"up to" caps too, and a cost per click', readTerm('$0.10 per click (up to $500.00 per submission, Videos)')?.cap === 500 && readTerm('$0.25 CPC')?.kind === 'perClick')
  const only = estimatePay({ lines: ['$0.10 per click (up to $35.00 per submission)'] })
  check('per click only: no dollar figure, nothing guaranteed, depends on clicks, capped per video', only.dollars == null && only.basis === 'variable' && only.short === 'Depends on clicks' && !only.guaranteed && only.maxPer === 35 && only.plus.some((p) => /\$0\.10 for each click on your video’s ad, up to \$35 a video/.test(p)), JSON.stringify(only))
  const both = estimatePay({ lines: ['$50.00 per submission', '$0.10 per click (max $150.00 per submission)'] })
  check('a flat fee with per click: the fee is the figure, the clicks are on top', both.dollars === 50 && both.basis === 'terms' && both.plus.some((p) => /for each click/.test(p)) && both.kinds.includes('perClick'))
  const r = payReadOf(['$0.10 per click'])
  check('the pay filter: per click is its own kind, never a flat fee', r.kind === null && r.dollars === null && !!r.kinds?.includes('perClick') && payPasses(r, 'perclick') && !payPasses(r, 'flat') && !payPasses(payReadOf(['$50 per submission']), 'perclick'))
  const entry = (rules: unknown[]) => ({ id: 'p-1', brandId: 'b-1', brand: { id: 'b-1', name: 'Kestrel', currency: 'USD' }, program: { id: 'p-1', name: 'Base', rules } })
  check('a Meta rule without words is read by its metric: per click, or a share of sales', payLines(entry([{ type: 'META_ANALYTICS', value: '0.10', isActive: true, metricType: 'link_clicks' }]))[0] === '$0.10 per click'
    && payLines(entry([{ type: 'META_ANALYTICS', value: '20', isActive: true, metricType: 'purchase_value_percentage' }]))[0] === '20% of sales from its ads')
}

// ── PER RESULT (Seb's count, 2026-12-18: "$0.50 per 1K impressions" 14
// brands, "$1.00 per trial started" 10, and a fee per lead or per app
// conversion). Read before as a flat fee a video, guaranteed.
{
  const lines = ['$0.50 per 1K impressions', '$1.00 per trial started', '$1.00 per Lead: Salon Suite', '$2.00 per App Conversion (Meta only)', '$100.00 per Profile & Intake Conversion (Meta only)', '$5 per 1,000 views (max $200 per submission)']
  for (const l of lines) check(`"${l}" is a fee per result, not a flat fee`, readTerm(l)?.kind === 'perResult', JSON.stringify(readTerm(l)))
  check('a fee per result keeps its cap as the most per video', readTerm('$5 per 1,000 views (max $200 per submission)')?.cap === 200)
  check('a fee per video, per order, per purchase and per click stay what they were',
    readTerm('$50 per video with 10k views')?.kind === 'flat' && readTerm('$100.00 per submission')?.kind === 'flat' && readTerm('$1.00 per order/purchase')?.kind === 'perOrder'
    && readTerm('$0.50 per purchase')?.kind === 'perOrder' && readTerm('$0.10 per click')?.kind === 'perClick' && readTerm('$40 per approved video')?.kind === 'flat')
  const only = estimatePay({ lines: ['$1.00 per trial started'] })
  check('per result only: no dollar figure, nothing guaranteed, depends on results', only.dollars == null && only.basis === 'variable' && only.short === 'Depends on results' && !only.guaranteed && only.plus[0] === 'plus $1 per trial started', JSON.stringify(only))
  const capd = estimatePay({ lines: ['$40 per approved video', '$5 per 1,000 views (max $200 per submission)'] })
  check('a flat fee with a fee per result: the fee is the figure, the result is on top with its cap', capd.dollars === 40 && capd.maxPer === 200 && capd.plus[0] === 'plus $5 per 1,000 views, up to $200 a video', JSON.stringify(capd.plus))
  const r = payReadOf(['$0.50 per 1K impressions'])
  check('the pay filter: a fee per result is never a flat fee', r.dollars === null && !payPasses(r, 'flat') && !!r.kinds?.includes('perResult'))
}

// ── WHO COUNTS THE SALES (Seb's count of TRYBE's brand list, 2026-12-18):
// PERCENTAGE_GMV and FLAT_PER_ORDER are Trybe's own tracking; META_ANALYTICS
// with a purchase value metric or conversions is Meta's numbers, though both
// read "% of GMV".
{
  const R = (type: string, metricType?: string, extra: Record<string, unknown> = {}) => ({ type, value: '10', displayText: '10% of GMV', isActive: true, ...(metricType ? { metricType } : {}), ...extra })
  check('% of GMV counted by Trybe', salesCountedBy([R('PERCENTAGE_GMV')]) === 'trybe' && salesCountedBy([R('FLAT_PER_ORDER')]) === 'trybe')
  check('the same words counted from Meta', salesCountedBy([R('META_ANALYTICS', 'purchase_value_percentage')]) === 'platform' && salesCountedBy([R('META_ANALYTICS', 'conversions')]) === 'platform'
    && salesCountedBy([R('META_ANALYTICS', 'customEvent_appstack_purchase_value')]) === 'platform')
  check('pay that is no sale says nothing', salesCountedBy([R('META_ANALYTICS', 'spend_percentage'), R('META_ANALYTICS', 'link_clicks'), R('META_ANALYTICS', 'impressions'), R('META_ANALYTICS', 'trials_started'), R('FLAT_PER_APPROVED_SUBMISSION')]) === null)
  check('both kinds in one offer read as both', salesCountedBy([R('PERCENTAGE_GMV'), R('META_ANALYTICS', 'purchase_value_percentage')]) === 'both')
  check('a switched-off rule does not count', salesCountedBy([R('PERCENTAGE_GMV', undefined, { isActive: false }), R('META_ANALYTICS', 'purchase_value_percentage')]) === 'platform'
    && salesCountedBy([R('PERCENTAGE_GMV', undefined, { deactivatedAt: '2026-12-01T00:00:00Z' })]) === null)
  check('no rules, or not a list, is unknown', salesCountedBy(null) === null && salesCountedBy({}) === null && salesCountedBy([]) === null)
  const A = read('app/api/attribution/route.ts')
  // FIND BRANDS: the badge and the filter (Seb, 2026-12-18: "add badges and filters").
  const row = (countedBy: 'trybe' | 'platform' | 'both' | null) => ({ perVideo: null, creators: null, stats: readDirStats(null), earningsBucket: null, amazon: null, starred: false, countedBy })
  check('the filter is read safely', readFilters({ countedBy: 'platform' }).countedBy === 'platform' && readFilters({ countedBy: 'trybe' }).countedBy === 'trybe' && readFilters({ countedBy: 'both' }).countedBy === null && readFilters(null).countedBy === null)
  const want = readFilters({ countedBy: 'platform' })
  check('Meta\u2019s numbers: a Meta brand passes, a Trybe brand fails, a brand counting both passes',
    filterCheck(row('platform'), want).pass && !filterCheck(row('trybe'), want).pass && filterCheck(row('both'), want).pass && filterCheck(row('trybe'), readFilters({ countedBy: 'trybe' })).pass)
  const none = filterCheck(row(null), want)
  check('a brand paying nothing on sales is left out and counted apart, never called the other kind', !none.pass && none.blank.includes('countedBy') && filterCheck(row(null), readFilters(null)).pass)
  const T = read('app/api/labs/trybe/route.ts'), FC = read('components/labs/TrybeFinderControls.tsx'), FIN = read('lib/trybe-finder.ts')
  check('Find brands reads it per brand from the rule and sends it with each brand', /countedBy\.set\(x\.r\.brand_id, salesCountedBy\(x\.r\.raw\?\.program\?\.rules\)\)/.test(T) && /countedBy: countedBy\.get\(x\.r\.brand_id\) \?\? null/.test(T) && /counted_by: countedBy\.get\(r\.brand_id\) \?\? null/.test(T))
  check('the badge is on the brand cards, the brand page and the peek', /<CountedByChip by=\{b\.counted_by\} \/>/.test(read('components/labs/TrybeOutreach.tsx')) && /<CountedByChip by=\{listing\?\.counted_by\} \/>/.test(read('components/labs/TrybeDossier.tsx')) && /<CountedByChip by=\{brand\.counted_by\} \/>/.test(read('components/labs/TrybeBrandPeek.tsx')))
  check('the filter is in the column and the toolbar, with a chip to clear it', /section\('Sales counted by'/.test(FC) && /<Picker label="Sales counted by"/.test(FC) && /key: 'countedBy'/.test(FC) && /countedBy: null \}/.test(FC))
  const said = FIN.slice(FIN.indexOf('export const COUNTED_BY_WORDS'), FIN.indexOf('\n', FIN.indexOf('export const COUNTED_BY_FROM')))
  check('its words say where the reading comes from, with no dashes', /the rule underneath says who counts the sales/.test(said) && /7-day last click/.test(said) && !/[\u2013\u2014]|\s-\s/.test(said))
  check('Sales tracking reads the rules from TRYBE\u2019s brand list, only the rules and the offer name', /from\('trybe_directory'\)\.select\('brand_id, rules:raw->program->rules, offer:raw->program->>name'\)/.test(A) && /salesCountedBy\(r\.rules\)/.test(A) && /trybeCounts: p\.trybeCounts/.test(A))
}

// ── META-COUNTED SALES FIRST (Seb, 2026-12-18: "sort by meta counted brands
// first"). Meta's numbers, then both, then Trybe's own tracking, then brands
// paying nothing on sales, best match within each, over the wider pool.
{
  const R2 = read('app/api/labs/trybe/route.ts')
  check('the sort is one the browse accepts', (BROWSE_SORTS as readonly string[]).includes('metaCounted'))
  check('it ranks Meta, then both, then Trybe, then none, best match within each', /const COUNTED_RANK = \{ platform: 3, both: 2, trybe: 1 \} as const/.test(R2) && /sort === 'metaCounted' \? countedRank\(b\) - countedRank\(a\) \|\| byMatch\(a, b\)/.test(R2))
  check('it reads the wider pool, like the other sorts that reorder', /sort === 'adsPerCreator' \|\| sort === 'metaCounted' \|\|[^\n]*\? 1200 : 400/.test(R2))
  const O2 = read('components/labs/TrybeOutreach.tsx')
  const entry = (O2.match(/\{ id: 'metaCounted', label: 'Meta-counted sales first', says: '[^\n]*\}/) || [''])[0]
  check('Find brands offers it by name and says the order', !!entry && /Meta\\u2019s own numbers first/.test(entry) && /then brands counting both ways, then Trybe\\u2019s own tracking \(7-day last click\), then brands paying nothing on sales\. Best match within each\./.test(entry) && !/[\u2013\u2014]|\s-\s/.test(entry), entry)
  check('it is the default: first in the sort list, and what Find brands opens on', /const SORTS: Array<\{ id: LiveSort; label: string; says: string \}> = \[\n(?:  \/\/[^\n]*\n)*  \{ id: 'metaCounted'/.test(O2) && /useState<LiveSort>\(SORTS\[0\]\.id\)/.test(O2))
  check('the daily list names it too', /metaCounted: 'Meta-counted sales first'/.test(read('components/labs/TrybeDailyBrands.tsx')))
}

if (failed) { console.error(`\n${failed} TRYBE pay check(s) failed`); process.exit(1) }
console.log('\nALL PASS')
