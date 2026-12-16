// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// HUNTR'S SIX (Seb, 2026-11-30: "Let's do number 1 ... number 6"). A plain
// verdict on every brand, your niches inside Best bets, ad momentum, Today's
// Hunt, your core brands, and For You one brand at a time. Each says what it
// does not know, and each new card is drawn here so one that throws fails
// the build.

import * as React from 'react'
import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { pickScore, weighScore, verdictOf, verdictLine, VERDICT_WORDS, VERDICT_FROM, FACTORS, DEFAULT_PRIORITIES, readPriorities, type PickInput } from '../lib/trybe-pick'
import { momentumOf, addAdRead, readAdReads, readsFromChanges, trendWords, longWords, momentumPoints, AD_READS_MAX, type AdRead } from '../lib/trybe-momentum'
import { isNewWithin, readFilters } from '../lib/trybe-finder'
import { coreBrands, coreWords, coreShareWords, CORE_MIN } from '../lib/trybe-core'
import { deckOf, swipeOf, SWIPE_PX } from '../lib/trybe-foryou'
import type { MyBrand } from '../lib/trybe-mybrands'

;(globalThis as unknown as { React: typeof React }).React = React
const h = React.createElement

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const D = 86_400_000
const NOW = Date.parse('2026-11-30T12:00:00Z')
const iso = (daysAgo: number) => new Date(NOW - daysAgo * D).toISOString()
const base: PickInput = { totalCreators: 12, metaAds: 20, top100Hits: 0, tiktokShop: false }

async function main() {
  const R = read('app/api/labs/trybe/route.ts'), O = read('components/labs/TrybeOutreach.tsx'), C = read('components/labs/TrybeFinderControls.tsx')

  // ── 1. A plain verdict on every brand ────────────────────────────────────────
  check('five verdicts in Huntr’s words', VERDICT_WORDS.strong === 'Strong pick' && VERDICT_WORDS.good === 'Good fit' && VERDICT_WORDS.look === 'Worth a look' && VERDICT_WORDS.skip === 'Skip it' && VERDICT_WORDS.unknown === 'Limited data so far')
  check('cut at 40, 25 and 12; fewer than two signals read is limited data, never a skip', verdictOf(40, 3) === 'strong' && verdictOf(39, 3) === 'good' && verdictOf(25, 2) === 'good' && verdictOf(24, 2) === 'look' && verdictOf(12, 2) === 'look' && verdictOf(11, 2) === 'skip' && verdictOf(90, 1) === 'unknown' && VERDICT_FROM.strong === 40)
  check('a strong pick you have not asked yet says apply now; one you asked does not', verdictLine('strong', true) === 'Strong pick, apply now' && verdictLine('strong', false) === 'Strong pick' && verdictLine('good', true) === 'Good fit')
  check('on every card, the table, a brand’s page and the new brands, with where it stands', (O.match(/<VerdictChip [^>]*untouched=\{b\.standing === 'untouched'\}/g) || []).length === 2 && /verdictLine\(v, b\.standing === 'untouched', notFit, !!b\.is_new\)/.test(read('components/labs/TrybeBrandTable.tsx')) && /untouched=\{brand\.standing === 'untouched'\}/.test(read('components/labs/TrybeBrandPeek.tsx')) && /untouched=\{b\.standing === 'untouched'\}/.test(read('components/labs/TrybeBestNew.tsx')))

  // ── 2. Your niches inside Best bets ──────────────────────────────────────────
  const niche = (n: number | null) => pickScore({ ...base, niche: n })
  check('a close match counts most, a match counts, a touch a little, outside is marked down', niche(60).parts.niche === 20 && niche(20).parts.niche === 12 && niche(6).parts.niche === 4 && niche(0).parts.niche === -15 && niche(0).reasons.some((r) => r.text === 'Outside your niches' && r.tone === 'bad'))
  check('no niches set, or nothing to match: not counted at all', niche(null).parts.niche === undefined && niche(null).read === niche(60).read - 1)
  check('the same brand scores differently for two creators', niche(60).score - niche(0).score === 35)
  check('a factor of its own, weighed by its slider', FACTORS.some((f) => f.id === 'niche') && DEFAULT_PRIORITIES.niche === 1 && weighScore(niche(60), { ...DEFAULT_PRIORITIES, niche: 0 }) === weighScore(niche(null), DEFAULT_PRIORITIES) && readPriorities({ niche: 2 }).niche === 2)
  check('the search’s niches, else Your setup’s, and a brand with nothing it sells is not marked down', /const nicheCats = searchNiche \? cats : settings\.categories, nicheKws = searchNiche \? kws : settings\.keywords/.test(R) && /if \(!\(r\.categories \|\| \[\]\)\.length && !r\.about && !r\.site_text && !\(r\.site_products \|\| \[\]\)\.length\) return null/.test(R) && /niche: nicheOf\(r\),/.test(R))

  // ── 3. Ad momentum ───────────────────────────────────────────────────────────
  const reads: AdRead[] = [{ at: iso(60), n: 8 }, { at: iso(31), n: 10 }, { at: iso(3), n: 26 }]
  const up = momentumOf(reads, { n: 30, at: iso(0) }, [], NOW)
  check('more ads than about a month ago: the read closest to 30 days back', up.trend === 'rising' && up.from === 10 && up.to === 30 && up.days === 31, up)
  check('fewer, started and stopped, and about the same', momentumOf([{ at: iso(30), n: 40 }], { n: 12, at: iso(0) }, [], NOW).trend === 'falling'
    && momentumOf([{ at: iso(20), n: 0 }], { n: 7, at: iso(0) }, [], NOW).trend === 'started'
    && momentumOf([{ at: iso(25), n: 25 }], { n: 0, at: iso(0) }, [], NOW).trend === 'stopped'
    && momentumOf([{ at: iso(30), n: 20 }], { n: 22, at: iso(0) }, [], NOW).trend === 'steady')
  check('no read a week or more back, or none in three months, or no count now: not known, never steady', momentumOf([{ at: iso(3), n: 5 }], { n: 30, at: iso(0) }, [], NOW).trend === null && momentumOf([{ at: iso(120), n: 5 }], { n: 30, at: iso(0) }, [], NOW).trend === null && momentumOf(reads, { n: null, at: null }, [], NOW).trend === null)
  const ran = momentumOf([], { n: null, at: null }, [{ started: '2026-07-01', readAt: '2026-11-20T00:00:00Z' }, { started: null, readAt: iso(1) }, { started: '2026-11-10', readAt: '2026-11-20T00:00:00Z' }], NOW)
  check('how long its ads ran: the longest, as of when it was read, an undated ad left out', ran.longestDays === 142 && ran.adsRead === 2 && ran.longAds === 1, ran)
  check('said in words: more, fewer, and an ad that lasts is selling', /More Meta ads: from 10 to 30 in 31 days/.test(trendWords(up)!.text) && trendWords(up)!.tone === 'good' && /Fewer Meta ads/.test(trendWords(momentumOf([{ at: iso(30), n: 40 }], { n: 12, at: iso(0) }, [], NOW))!.text) && /has run 142 days: ads that last are selling/.test(longWords(ran)!.text) && trendWords(momentumOf([], { n: 5, at: iso(0) }, [], NOW)) === null)
  check('it weighs the pick under its own factor', momentumPoints(up) === 8 && momentumPoints(ran) === 8 && pickScore({ ...base, momentum: up }).parts.momentum === 8 && pickScore({ ...base, momentum: up }).reasons.some((r) => /More Meta ads/.test(r.text)) && FACTORS.some((f) => f.id === 'momentum'))
  const kept = addAdRead(null, { at: iso(0), n: 30 }, { n: 12, at: iso(9) })
  check('each read kept with the count before it, one a day, the newest few', kept.reads.length === 2 && kept.reads[0].n === 12 && addAdRead(kept, { at: new Date(NOW + 3600_000).toISOString(), n: 31 }).reads.length === 2 && addAdRead({ reads: Array.from({ length: 40 }, (_, i) => ({ at: iso(40 - i), n: i })) }, { at: iso(0), n: 99 }).reads.length === AD_READS_MAX && readAdReads({ reads: [{ at: 'x', n: 1 }, { at: iso(1), n: -1 }] }).length === 0)
  check('the changes log reads as reads too', JSON.stringify(readsFromChanges([{ before: '4', after: '20', at: iso(10) }]).map((r) => r.n)) === '[4,20]')
  check('the server keeps every read and weighs every search with them', /addAdRead\(had\?\.value, \{ at: now, n, \.\.\.\(basis === 'page' \? \{ page: true \} : \{\}\) \}/.test(R) && /momentumOf\(reads, \{ n: fresh \? metaUsable\(r\) : null/.test(R) && /momentum: momentumBy\.get\(r\.brand_id\) \?\? null,\n\s+momentum/.test(R) === false && /momentum: momentumBy\.get\(r\.brand_id\) \?\? null/.test(R) && /<MomentumChip m=\{b\.momentum\} \/>/.test(O))

  // ── 4. Today's Hunt ──────────────────────────────────────────────────────────
  const first = iso(300)
  check('joined in the last 24 hours, from TRYBE’s date or MVP’s first sighting', isNewWithin({ joinedAt: iso(0.5), firstSeen: null, firstEver: first, now: NOW }, 24) && !isNewWithin({ joinedAt: iso(2), firstSeen: iso(0.2), firstEver: first, now: NOW }, 24) && isNewWithin({ joinedAt: null, firstSeen: iso(0.5), firstEver: first, now: NOW }, 24) && !isNewWithin({ joinedAt: null, firstSeen: iso(0.5), firstEver: iso(1), now: NOW }, 24))
  check('the hours ride with the filters, kept between an hour and two weeks', readFilters({ newHours: 24 }).newHours === 24 && readFilters({ newHours: 9999 }).newHours === 336 && readFilters({}).newHours === null)
  check('the server looks up brands that new, and judges new by the hours', /filters\.newHours \? filters\.newHours \* 3_600_000 : 14 \* 86_400_000/.test(R) && /filters\.newHours \? isNewWithin\(at, filters\.newHours\) : isNewBrand\(at\)/.test(R))
  const BN = read('components/labs/TrybeBestNew.tsx'), HM = read('components/labs/TrybeHome.tsx')
  check('on TRYBE’s home, Today first, with when MVP last read TRYBE’s list, and the last 2 weeks a press away', /hunt=\{<TrybeBestNew today /.test(O) && /\{mine && hunt\}/.test(HM) && /newHours: HUNT_HOURS/.test(BN) && /MVP last read TRYBE\\u2019s whole list/.test(BN) && /See the last 2 weeks/.test(BN))

  // ── 5. Your core brands ──────────────────────────────────────────────────────
  const mb = (id: string, earnings: number | null): MyBrand => ({ id, name: id.toUpperCase(), logo: null, earnings, submitted: 1, approved: 1, pending: 0, rejected: 0, enrolledAt: null, programs: [] })
  const all = [mb('a', 900), mb('b', 300), mb('c', 60), mb('d', 400), mb('e', null), mb('f', 10)]
  const month = [mb('a', 300), mb('b', 120), mb('c', 60), mb('f', 10)]
  const core = coreBrands(all, month)
  check('core: paid in the last 30 days and before them, most this month first', JSON.stringify(core.core.map((r) => r.id)) === '["a","b"]' && core.core[0].month === 300 && core.core[0].before === 600, core)
  check('could become core: paid this month for the first time; went quiet: paid before, nothing now', JSON.stringify(core.rising.map((r) => r.id)) === '["c"]' && JSON.stringify(core.quiet.map((r) => r.id)) === '["d"]')
  check('a brand TRYBE gave no earnings for is counted as left out, never as nothing', core.unread === 1 && core.monthTotal === 490 && Math.abs((core.core[0].share ?? 0) - 300 / 490) < 1e-9)
  check('against the goal, in words', /^2 of 4 core brands\. 2 more to go\. One brand paid you for the first time this month/.test(coreWords(core, 4)) && /past your goal of 2/.test(coreWords(core, 2)) && coreShareWords(core) === 'Your core brands paid 86% of the last 30 days.' && CORE_MIN === 25)
  const CB = read('components/labs/TrybeCoreBrands.tsx')
  check('read from TRYBE, all time and the last 30 days, on My brands; a failed read says so', /brands\/stats\?period=all/.test(CB) && /brands\/stats\?period=30d/.test(CB) && /MVP could not read what your brands paid you/.test(CB) && /tab === 'brands' && <TrybeCoreBrands canRead=\{canMyBrands\} \/>/.test(O))

  // ── 6. For You, one brand at a time ──────────────────────────────────────────
  check('the deck: brands not messaged, joined or passed, in the list’s order', JSON.stringify(deckOf([{ id: 1, status: null, standing: 'untouched' }, { id: 2, status: 'sent' }, { id: 3, status: 'skipped' }, { id: 4, status: null, standing: 'joined' }, { id: 5, status: 'new' }]).map((b) => b.id)) === '[1,5]')
  check('right requests, left passes, up stars, a short drag does nothing', swipeOf(SWIPE_PX, 0) === 'request' && swipeOf(-SWIPE_PX - 1, 10) === 'pass' && swipeOf(10, -SWIPE_PX - 5) === 'star' && swipeOf(SWIPE_PX + 50, -SWIPE_PX) === 'request' && swipeOf(30, -20) === null && swipeOf(NaN, 0) === null)
  const FY = read('components/labs/TrybeForYou.tsx')
  check('a view of Find brands; Request ticks the brand for Write messages; star and pass say when they failed', /\(\['table', 'cards', 'deck'\] as const\)/.test(O) && /listView === 'deck' \? \(/.test(O) && /onRequest=\{\(id\) => (setLivePick\(p => new Set\(p\)\.add\(id\)\)|pickLive\(id, true\))\}/.test(O) && /async function star\(b: LiveBrand\): Promise<boolean>/.test(O) && /async function pass\(b: LiveBrand\): Promise<boolean>/.test(O) && /the save failed\. It is still here/.test(FY))
  check('the deck is set when the search loads, so a pass moves to the next card and Undo goes back', /const ids = useMemo\(\(\) => deckOf\(brands\)\.map\(\(b\) => b\.brand_id\), \[allKey\]\)/.test(FY) && /const undo = useCallback/.test(FY) && /ArrowRight/.test(FY))

  check('never locked by work in the background: only the preview locks the deck, buttons, swipes and keys alike', !/disabled=\{busy\}/.test(FY) && (FY.match(/disabled=\{!!locked( \|\| !!cardBlocked)?\}/g) || []).length === 3 && /if \(locked\) \{ setNote\(\{ text: locked, tone: 'bad' \}\); return \}/.test(FY) && /locked=\{preview \? '/.test(O) && !/<TrybeForYou[^>]*busy=/.test(O))
  check('the picks lead to Write messages under the card; it says what it waits for and keeps the picks', /onWrite=\{\(\) => void draftPicked\(\)\}/.test(O) && /Write messages for \{picked\.size\} picked/.test(FY) && /disabled=\{!!writeWait \|\| !!locked\}/.test(FY) && /your picks are kept/.test(O) && /Press Write messages below/.test(FY))

  // ── Drawn, as the page draws them ────────────────────────────────────────────
  const draws = (name: string, el: Parameters<typeof renderToString>[0], expect?: RegExp) => {
    try { const html = renderToString(el); if (expect && !expect.test(html)) failures.push(`${name}: drew, but without ${expect}`) } catch (e) { failures.push(`${name} threw: ${e instanceof Error ? e.message : String(e)}`) }
  }
  const { VerdictChip, MomentumChip } = await import('../components/labs/TrybeFinderControls')
  const { default: TrybeForYou } = await import('../components/labs/TrybeForYou')
  const { default: TrybeCoreBrands } = await import('../components/labs/TrybeCoreBrands')
  const { default: TrybeBestNew } = await import('../components/labs/TrybeBestNew')
  const { default: TrybeBrandTable } = await import('../components/labs/TrybeBrandTable')
  draws('a strong pick you have not asked', h(VerdictChip, { score: 52, read: 4, untouched: true }), /Strong pick, apply now/)
  draws('limited data', h(VerdictChip, { score: 52, read: 1 }), /Limited data so far/)
  draws('momentum, more ads', h(MomentumChip, { m: up }), /More ads: 10 to 30/)
  draws('momentum, not known', h(MomentumChip, { m: momentumOf([], { n: 5, at: iso(0) }, [], NOW) }))
  const brand = { brand_id: 'b1', name: 'Glowly', website: 'https://glowly.example', categories: ['Beauty'], about: 'Serums.', products: ['Serum'], status: null, standing: 'untouched', pick: 48, pick_read: 4, pick_reasons: [{ text: 'Matches your niches', tone: 'good' as const }], pay_text: '$50 per video', momentum: up }
  const noop = () => {}
  const yes = async () => true
  draws('For you with a brand', h(TrybeForYou, { brands: [brand], picked: new Set<string>(), onRequest: noop, onUnrequest: noop, onStar: yes, onPass: yes, onUnpass: yes, niche: 'Beauty' }), /Strong pick, apply now/)
  draws('For you, two picked, writing waits', h(TrybeForYou, { brands: [brand], picked: new Set<string>(['b1', 'b2']), onRequest: noop, onUnrequest: noop, onStar: yes, onPass: yes, onUnpass: yes, onWrite: noop, writeWait: 'Busy: collecting TRYBE (2 of 9). Writing unlocks when this finishes; your picks are kept.', niche: 'Beauty' }), /Write messages for <!-- -->2<!-- --> picked[\s\S]*Busy: collecting TRYBE/)
  draws('For you in the preview', h(TrybeForYou, { brands: [brand], picked: new Set<string>(), onRequest: noop, onUnrequest: noop, onStar: yes, onPass: yes, onUnpass: yes, locked: 'This is a preview.', niche: '' }), /This is a preview\./)
  draws('For you with nothing left', h(TrybeForYou, { brands: [{ ...brand, status: 'sent' }], picked: new Set<string>(), onRequest: noop, onUnrequest: noop, onStar: yes, onPass: yes, onUnpass: yes, niche: '' }), /No brands left in this search/)
  draws('core brands, SCOUT not allowed', h(TrybeCoreBrands, { canRead: false }), /Allow SCOUT on TRYBE/)
  draws('core brands, reading', h(TrybeCoreBrands, { canRead: true }), /Reading what your brands paid you/)
  draws('Today’s Hunt, before it loads', h(TrybeBestNew, { today: true, scoutOpens: false }), /Today’s Hunt/)
  draws('the table with a verdict', h(TrybeBrandTable, { brands: [{ ...brand, crowd: null, room_pay: null }], picked: new Set<string>(), onPick: noop, taken: [], preview: false, whereOf: () => null }), /Strong pick, apply now/)

  // ── No dashes in what the creator reads ──────────────────────────────────────
  const shown = (src: string) => { const c = src.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '').replace(/\$\{[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, ' '); return [...c.matchAll(/'([^'\n]*)'|`([^`\n]*)`|>([^<>{}\n]+)</g)].map((m) => m[1] ?? m[2] ?? m[3] ?? '').join('\n') }
  const noDash = (s: string) => !/[–—]| - /.test(shown(s))
  check('no dashes in what the creator reads', [FY, CB, BN].every(noDash) && ![trendWords(up)?.text, longWords(ran)?.text, coreWords(core, 4), coreShareWords(core), verdictLine('strong', true)].join(' ').match(/[\u2013\u2014]| - /) && FACTORS.every((f) => !/[–—]/.test(f.says)) && !/[–—]/.test(C.slice(C.indexOf('export function momentumShort'), C.indexOf('export function AdsChip'))))

  // Seb, 2026-12-01: "Where is ad momentum?" The table, the view most members open on, shows it too.
  check('ad momentum shows in the brand table, under the Meta ads count, as on the cards', /\{b\.momentum && <div className="mt-1"><MomentumChip m=\{b\.momentum\} \/><\/div>\}/.test(read('components/labs/TrybeBrandTable.tsx')))
  if (failures.length) { console.error(`huntr six: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
  console.log('huntr six: verdicts, your niches, ad momentum, Today’s Hunt, core brands and For you, each saying what it does not know')
}
void main()
