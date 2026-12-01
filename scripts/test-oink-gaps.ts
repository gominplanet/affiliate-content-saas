// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE FIVE THINGS OINK BLUE DID THAT MVP DID NOT (Seb, 2026-11-29: "ok build
// all five"). 1. Your priorities on 0 to 100 sliders, with guaranteed pay and
// low recent output as factors of their own and samples counting more, the
// same or less. 2. Categories you don't want. 3. Your ads, today vs yesterday,
// over Find brands. 4. Where each brand stands with you, and the list in one
// line. 5. Paid by any of several kinds, per order, and no cap.

import { readFileSync } from 'node:fs'
import { pickScore, weighScore, readPriorities, DEFAULT_PRIORITIES, FACTORS, sliderOfWeight, weightOfSlider, SAMPLES_WAYS, type PickInput } from '../lib/trybe-pick'
import { filterCheck, readFilters, statusOf, presetHidden, BRAND_STATUSES, FILTER_WORDS, type FilterRow } from '../lib/trybe-finder'
import { parsePayTypes, payPassesAny, payPasses, PAY_TYPES } from '../lib/trybe-outreach'
import { priorTotals, changePct, COMPARES, NO_TOTALS, AD_PERIODS } from '../lib/trybe-ads'
import { readDailySearch } from '../lib/trybe-daily'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

// ── 1. Sliders and the new factors ────────────────────────────────────────────
check('guaranteed pay and low recent output are factors of their own', ['guaranteed', 'quiet'].every((id) => FACTORS.some((f) => f.id === id)) && DEFAULT_PRIORITIES.guaranteed === 1 && DEFAULT_PRIORITIES.quiet === 1)
check('a slider of 0 to 100: 0 leaves a factor out, 50 is normal, 100 counts double', sliderOfWeight(1) === 50 && sliderOfWeight(2) === 100 && sliderOfWeight(0) === 0 && weightOfSlider(75) === 1.5 && weightOfSlider(25) === 0.5 && weightOfSlider(150) === 2)
check('Skip, Normal and A lot saved before read as 0, 50 and 100', readPriorities({ perVideo: 0, amazon: 2 }).perVideo === 0 && sliderOfWeight(readPriorities({ amazon: 2 }).amazon) === 100)
check('a weight between the steps is kept, an odd one is normal', readPriorities({ adSpend: 1.35 }).adSpend === 1.35 && readPriorities({ adSpend: 7 }).adSpend === 1 && readPriorities({ adSpend: 'x' }).adSpend === 1)
const base: PickInput = { totalCreators: 10, metaAds: null, top100Hits: null, tiktokShop: null, perVideo: 50, perVideoBasis: 'terms', guaranteed: true, samples: true, videos30d: 2 }
const p = pickScore(base)
check('a retainer is booked to Guaranteed pay, not Pay per video', (p.parts.guaranteed ?? 0) === 6 && p.reasons.some((r) => /Guaranteed pay/.test(r.text)))
check('a flat fee in its terms counts as guaranteed too', (pickScore({ ...base, guaranteed: false }).parts.guaranteed ?? 0) === 4)
check('few videos in the last 30 days: room to stand out', (p.parts.quiet ?? 0) === 8 && p.reasons.some((r) => /room to stand out/.test(r.text)))
check('hundreds of videos in the last 30 days counts against it', (pickScore({ ...base, videos30d: 450 }).parts.quiet ?? 0) === -10)
check('a weight scales its factor', weighScore(p, { ...DEFAULT_PRIORITIES, quiet: 1.5 }) === Math.round((p.score + (p.parts.quiet ?? 0) * 0.5) * 100) / 100)
check('samples count for a brand, not at all, or against it', SAMPLES_WAYS.map((w) => w.way).join() === 'more,same,less' && weighScore(p, { ...DEFAULT_PRIORITIES, samplesWay: 'same' }) === p.score - (p.parts.samples ?? 0) && weighScore(p, { ...DEFAULT_PRIORITIES, samplesWay: 'less' }) === p.score - 2 * (p.parts.samples ?? 0))
check('the samples choice is saved and read safely', readPriorities({ samplesWay: 'less' }).samplesWay === 'less' && readPriorities({ samplesWay: 'nope' }).samplesWay === 'more')
const UI = read('components/labs/TrybeFinderControls.tsx')
check('the panel is sliders that rank again when let go, not on every step', /type="range" min=\{0\} max=\{100\}/.test(UI) && /onPointerUp=\{commit\} onKeyUp=\{commit\} onBlur=\{commit\}/.test(UI) && /latest\.current/.test(UI) && /A brand that sends free product is worth/.test(UI))
check('Back to normal keeps the categories you hid', /\.\.\.DEFAULT_PRIORITIES, statics: priorities\.statics, hideCats: priorities\.hideCats/.test(UI))

// ── 2. Categories you don't want ──────────────────────────────────────────────
const row = (cats: string[], extra: Partial<FilterRow> = {}): FilterRow => ({ perVideo: null, creators: null, stats: { videosApproved: null, paidOut: null, samples: null, joinedAt: null, videos30d: null }, earningsBucket: null, amazon: null, starred: false, categories: cats, ...extra })
check('a brand in a hidden category is hidden, case aside', !filterCheck(row(['Apps & Software', 'Tech']), { hideCats: ['apps & software'] }).pass && filterCheck(row(['Beauty']), { hideCats: ['Apps & Software'] }).pass)
check('a brand with no category on TRYBE stays', filterCheck(row([]), { hideCats: ['Beauty'] }).pass)
check('the brands hidden are counted and named', filterCheck(row(['Beauty']), { hideCats: ['Beauty'] }).failed.includes('hideCats') && FILTER_WORDS.hideCats === 'categories you hid')
check('kept with Your priorities, cleaned, one of each', JSON.stringify(readPriorities({ hideCats: [' Beauty ', 'beauty', 'Coaching & Mentoring', 7] }).hideCats) === '["Beauty","Coaching & Mentoring","7"]' && DEFAULT_PRIORITIES.hideCats.length === 0)
check('MVP’s preset hides what is not a product you film', JSON.stringify(presetHidden(['Apps & Software', 'Beauty', 'Coaching & Mentoring', 'Books & Media', 'Pets', 'Financial Services'])) === '["Apps & Software","Coaching & Mentoring","Books & Media","Financial Services"]')
const API = read('app/api/labs/trybe/route.ts')
check('the search applies them from Your priorities, and a name search is never narrowed by them', /const asked = \{ \.\.\.readFilters\(body\.filters\), hideCats: priorities\.hideCats \}/.test(API) && /const filters = nameOnly \|\| top100 \? readFilters\(null\) : asked/.test(API) && /categories: Array\.isArray\(x\.r\.categories\) \? x\.r\.categories : \[\]/.test(API))
check('in the column, with the preset and Clear all', /section\('Categories you don\\u2019t want', hideCats\.length/.test(UI) && /Use MVP&rsquo;s preset/.test(UI) && />Clear all</.test(UI) && /nothing hidden/.test(UI) && /hideCats=\{priorities\.hideCats\} onHideCats=\{\(c\) => changePriorities\(\{ \.\.\.priorities, hideCats: c \}\)\}/.test(read('components/labs/TrybeOutreach.tsx')))

// ── 3. Today vs yesterday ─────────────────────────────────────────────────────
const two = { ...NO_TOTALS, earned: 300, impressions: 20000, clicks: 900, hookRate: 40, avgWatchSec: 9 }
const one = { ...NO_TOTALS, earned: 200, impressions: 9600, clicks: 492, hookRate: 45.3, avgWatchSec: 10.4 }
const y = priorTotals(two, one)
check('yesterday is the last two days less today: counts subtract', y.earned === 100 && y.impressions === 10400 && y.clicks === 408)
check('the rates are worked back from the impressions', y.ctr === 3.9 && Math.abs((y.hookRate ?? 0) - 35.1) < 0.11 && Math.abs((y.avgWatchSec ?? 0) - 7.7) < 0.11, y)
check('a number TRYBE did not send stays not known, never 0', priorTotals({ ...NO_TOTALS }, one).earned === null && priorTotals(two, one).liveAds === null)
check('how much each moved, and nothing when there is nothing before', changePct(45.3, 35.1) === 29.1 && changePct(5, 0) === null && changePct(null, 3) === null)
// TRYBE answers 400 to a one-day window (Seb, 2026-12-01), so only the week.
check('this week vs last, only windows TRYBE gives', COMPARES.map((c) => `${c.now}/${c.longer}`).join() === '7d/14d' && COMPARES.every((c) => (AD_PERIODS as readonly string[]).includes(c.now) && (AD_PERIODS as readonly string[]).includes(c.longer)))
const STRIP = read('components/labs/TrybeAdsStrip.tsx')
check('read from your own TRYBE through SCOUT, each window once a visit', /requestTrybeApi\('GET', `\/backend\/api\/creator\/v2\/analytics\?period=\$\{period\}`\)/.test(STRIP) && /5 \* 60_000/.test(STRIP))
check('no day is asked for, so no member sees a fallback warning; a week TRYBE will not give is said with its answer', !/'1d'|'2d'|Today vs yesterday|TRYBE would not give today/.test(STRIP) && /MVP could not read your ad results from TRYBE just now \(\$\{a\.why\}\)/.test(STRIP))
check('rates worked back say about; a missing number says not read', /about /.test(STRIP) && /'not read'/.test(STRIP))
check('over Find brands, for a creator SCOUT can read for', /<TrybeAdsStrip canRead=\{canMyBrands\} \/>/.test(read('components/labs/TrybeOutreach.tsx')))

// ── 4. Where each brand stands, and the list in one line ──────────────────────
check('joined wins, requested is sent, passed is passed or removed, a draft is untouched', statusOf('sent', false) === 'requested' && statusOf('sending', false) === 'requested' && statusOf('skipped', false) === 'passed' && statusOf('removed', false) === 'passed' && statusOf('drafted', false) === 'untouched' && statusOf(null, false) === 'untouched' && statusOf('sent', true) === 'joined' && statusOf('already', false) === 'joined')
check('four standings, each with words', BRAND_STATUSES.map((b) => b.id).join() === 'untouched,requested,joined,passed' && BRAND_STATUSES.every((b) => b.label && b.says))
check('the standings asked are read safely', JSON.stringify(readFilters({ statuses: ['joined', 'joined', 'nope', 'passed'] }).statuses) === '["joined","passed"]')
check('picking a standing lists only brands that stand there, and the usual list hides nothing else then', /const byStatus = !!filters\.statuses\?\.length && !top100/.test(API) && /byStatus \? ranked\.filter\(x => filters\.statuses!\.includes\(standing\(x\.r\.brand_id\)\)\)/.test(API) && /includeMine \|\| top100 \|\| byStatus \? 0/.test(API))
check('joined comes from the brands SCOUT read you joined, sent with the search', /joinedIds: joinedIds \?\? \[\], joinedRead: !!joinedIds/.test(read('components/labs/TrybeOutreach.tsx')) && /readJoinedBrandIds\(\)\.then/.test(read('components/labs/TrybeOutreach.tsx')) && /const joinedSet = new Set\(Array\.isArray\(body\.joinedIds\)/.test(API))
check('the one line: catalogue, how many fit, how fresh, joined, requested, passed; a count not read is left out', /catalog: cat\.error \? null/.test(API) && /fit: ranked\.length/.test(API) && /joined: body\.joinedRead === true \? joinedSet\.size : null/.test(API) && /fit your filters/.test(UI) && /tally\.joined != null/.test(UI))
check('the chips say how many brands stand where, and The usual list goes back', /tally\?\.byStatus\?\.\[b\.id\]/.test(UI) && /The usual list/.test(UI))

// ── 5. Paid by any of these, per order, no cap ────────────────────────────────
check('several kinds at once, as a list or "flat,percent"; any and unknown kinds dropped', JSON.stringify(parsePayTypes('flat,percent,any,junk')) === '["flat","percent"]' && JSON.stringify(parsePayTypes(['adspend', 'perorder'])) === '["adspend","perorder"]' && parsePayTypes('any').length === 0)
const flatOnly = { kind: 'flat' as const, dollars: 50, percent: null, kinds: ['flat'] }
const adOnly = { kind: null, dollars: null, percent: null, kinds: ['adSpend'] }
check('a brand passes when it pays any kind asked', payPassesAny(flatOnly, ['percent', 'flat']) && !payPassesAny(adOnly, ['percent', 'flat']) && payPassesAny(adOnly, []))
check('per order is a kind of its own', PAY_TYPES.includes('perorder') && payPasses({ kind: null, dollars: null, percent: null, kinds: ['perOrder'] }, 'perorder'))
check('no cap: capped fails, uncapped passes, pay not read is not known', !filterCheck(row([], { capped: true }), { noCap: true }).pass && filterCheck(row([], { capped: false }), { noCap: true }).pass && filterCheck(row([], { capped: null }), { noCap: true }).unknown.includes('noCap'))
check('the saved daily search keeps several kinds', readDailySearch({ categories: ['x'], keywords: [], payType: 'flat,percent', filters: {}, sort: 'picks', savedAt: '2026-11-29T00:00:00Z' })?.payType === 'flat,percent')
check('the column ticks as many kinds as you like, and No cap', /Paid by any of these/.test(UI) && /type="checkbox" className=\{box\} checked=\{on\}/.test(UI) && /tick\('noCap'/.test(UI) && /noCap: 'No cap'/.test(UI))
check('the search uses any of them', /let payTypes: PayType\[\] = parsePayTypes\(body\.payTypes \?\? body\.payType\)/.test(API) && /payPassesAny\(x\.pay, payTypes\)/.test(API))

const noDash = (src: string) => !/[\u2013\u2014]| - /.test(src.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '').replace(/\$\{[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, ' ').match(/'([^'\n]*)'|`([^`\n]*)`|>([^<>{}\n]+)</g)?.join('\n') ?? '')
check('no dashes in what the creator reads', noDash(STRIP) && FACTORS.every((f) => !/[\u2013\u2014]/.test(f.says)) && BRAND_STATUSES.every((b) => !/[\u2013\u2014]/.test(b.says)))

if (failures.length) { console.error(`oink gaps: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('oink gaps: sliders and the new factors, hidden categories, this week vs last, where each brand stands, and several pay kinds with no cap')
