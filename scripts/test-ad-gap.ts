/**
 * TRYBE AGAINST META (Seb, 2026-12-15: "build it yes"): per brand, the live
 * ads TRYBE's Analytics track beside the ads Meta's Ad Library shows running
 * the member's videos. Where Meta shows more, the rest may not be credited:
 * said in Ad Watch (What needs you, TRYBE vs Meta) and put in the brand's
 * question in Sales tracking as two facts.
 *
 * Run: npx tsx scripts/test-ad-gap.ts
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { adGaps, gapAlerts, trybeFactFor, trybeLiveByBrand, trybeRank, trybeReadOf, trybeWords, GAP_MIN, TRYBE_LIST_MAX, type MetaSide, type TrybeRead } from '../lib/ad-gap'
import { readAdVideos, type AdVideo } from '../lib/trybe-ads'
import { draftFactsOf, draftText, parseListing, planAsk, untrackedOf, GAP_UNTRACKED, type AdFacts, type ProgramIn } from '../lib/attribution-check'

let failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`  ✓ ${name}`)
  else { failed++; console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail).slice(0, 700)}` : ''}`) }
}
const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')
const DASH = /[–—]|\s-\s/

const video = (o: Partial<AdVideo>): AdVideo => ({ id: Math.random().toString(36).slice(2), title: null, brand: 'Kings Loot', brandId: 'kl1', thumbnail: null, live: null, earned: null, liveAds: null, impressions: null, clicks: null, ctr: null, hookRate: null, avgWatchSec: null, avgWatchPct: null, spend: null, ...o })
const meta = (o: Partial<MetaSide>): MetaSide => ({ brandKey: 't:kl1', brandId: 'kl1', name: 'Kings Loot', active: 0, withMyId: 0, scanned: true, complete: true, ...o })

function main() {
  console.log('\nTRYBE\'s live ads, per brand')
  const live = trybeLiveByBrand([
    video({ liveAds: 8 }), video({ liveAds: 4 }), video({ liveAds: 0, live: false }),
    video({ brand: 'NOBL', brandId: 'nobl1', live: true }), video({ brand: 'NOBL', brandId: 'nobl1', live: true }), video({ brand: 'NOBL', brandId: 'nobl1', live: false }),
    video({ brand: 'BRYN', brandId: 'bryn1' }),
  ])
  const kl = live.find((t) => t.brandId === 'kl1')!, nobl = live.find((t) => t.brandId === 'nobl1')!, bryn = live.find((t) => t.brandId === 'bryn1')!
  check('a count of ads where TRYBE sent one, added up', kl.liveAds === 12 && kl.videos === 3, kl)
  check('only live flags: live videos, no ad count', nobl.liveAds === null && nobl.liveVideos === 2, nobl)
  check('neither: nothing said, never 0', bryn.liveAds === null && bryn.liveVideos === null, bryn)
  check('TRYBE\'s rows as read by lib/trybe-ads carry their brand', trybeLiveByBrand(readAdVideos({ data: [{ id: 's1', brandId: 'kl1', brandName: 'Kings Loot', activeAds: 5 }] }))[0]?.liveAds === 5)
  check('in words: ads, or videos as live', trybeWords({ count: 12, unit: 'ads' }) === '12 live ads' && trybeWords({ count: 1, unit: 'ads' }) === '1 live ad' && trybeWords({ count: 2, unit: 'videos' }) === '2 of your videos as live')

  console.log('\nThe gap, brand by brand')
  const trybe: TrybeRead = { brands: live, listed: 7 }
  const gaps = adGaps([
    meta({ active: 76, withMyId: 70 }),
    meta({ brandKey: 't:nobl1', brandId: 'nobl1', name: 'NOBL', active: 9, withMyId: 5 }),
    meta({ brandKey: 't:tao', brandId: 'tao1', name: 'TAO Clean', active: 6, withMyId: 6 }),
    meta({ brandKey: 't:svaha', brandId: 'sv1', name: 'Svaha', active: 0 }),
  ], { brands: [...live, { brandId: 'sv1', brand: 'Svaha', videos: 2, liveAds: 3, liveVideos: null }, { brandId: 'gg1', brand: "Gamblin' Golf", videos: 1, liveAds: 2, liveVideos: null }], listed: 9 })
  const g = (b: string) => gaps.find((x) => x.brand === b)!
  check('Kings Loot: Meta 76, TRYBE 12, so 64 may not be credited', g('Kings Loot').kind === 'more-on-meta' && g('Kings Loot').untracked === 64
    && g('Kings Loot').text === 'Meta shows 76 ads running your videos at Kings Loot; TRYBE tracks 12. The other 64 may not be credited to you.', g('Kings Loot'))
  check('NOBL: TRYBE says live videos, not ads: side by side, never subtracted', g('NOBL').kind === 'side-by-side' && g('NOBL').untracked === null
    && /TRYBE counts 2 of your videos as live there\. TRYBE did not say how many ads, so the two are not subtracted\. 4 of Meta's ads carry no Trybe ID of yours\./.test(g('NOBL').text), g('NOBL'))
  check('TAO Clean: Meta shows ads and TRYBE tracks none live: all may not be credited', g('TAO Clean').kind === 'none-on-trybe' && g('TAO Clean').untracked === 6 && /TRYBE tracks none of them live in the last 30 days/.test(g('TAO Clean').text), g('TAO Clean'))
  check('Svaha: TRYBE tracks ads Ad Watch found none of: Ad Watch is missing them, said so', g('Svaha').kind === 'missing-on-meta' && /Ad Watch found none of them in Meta's Ad Library\. They may run from a page it did not read/.test(g('Svaha').text), g('Svaha'))
  check("Gamblin' Golf: TRYBE tracks ads at a brand Ad Watch never read", g("Gamblin' Golf").kind === 'not-read' && g("Gamblin' Golf").meta === null && /has not read Gamblin' Golf's ads/.test(g("Gamblin' Golf").text), g("Gamblin' Golf"))
  check('BRYN: TRYBE listed it with nothing live, and Ad Watch has nothing there: no line', !gaps.some((x) => x.brand === 'BRYN'))
  check('the biggest gap first', gaps[0].brand === 'Kings Loot', gaps.map((x) => x.brand))
  check('What needs you: the gaps of at least five ads, and the ads Ad Watch cannot find', GAP_MIN === 5 && gapAlerts(gaps).map((x) => x.brand).sort().join() === ['Kings Loot', 'Svaha', 'TAO Clean'].join(), gapAlerts(gaps).map((x) => x.brand))
  const even = adGaps([meta({ active: 10, withMyId: 10 })], { brands: [{ brandId: 'kl1', brand: 'Kings Loot', videos: 3, liveAds: 12, liveVideos: null }], listed: 3 })[0]
  check('TRYBE tracks as many or more: even, nothing untracked', even.kind === 'even' && even.untracked === 0 && !gapAlerts([even]).length, even)
  const partial = adGaps([meta({ active: 4, complete: false })], { brands: [{ brandId: 'kl1', brand: 'Kings Loot', videos: 3, liveAds: 12, liveVideos: null }], listed: 3 })[0]
  check('fewer on Meta from an incomplete scan says the scan was not complete', /The last scan of it was not complete\./.test(partial.text), partial)
  const byName = adGaps([meta({ brandId: null, brandKey: 'n:kings loot', name: 'KINGS LOOT', active: 20 })], { brands: [{ brandId: 'kl1', brand: 'Kings Loot', videos: 1, liveAds: 5, liveVideos: null }], listed: 1 })
  check('a brand Ad Watch knows only by name matches TRYBE\'s by name', byName.length === 1 && byName[0].untracked === 15, byName)
  const cut = adGaps([meta({ brandKey: 't:x', brandId: 'x1', name: 'Vincero', active: 7 })], { brands: [], listed: TRYBE_LIST_MAX })[0]
  check('a full TRYBE list (100 videos) that leaves the brand out: never "TRYBE tracks none"', cut.kind === 'none-on-trybe' && cut.untracked === null && /top 100 videos/.test(cut.text) && !gapAlerts([cut]).length, cut)
  const cutHere = adGaps([meta({ brandKey: 't:x', brandId: 'x1', name: 'Vincero', active: 30 })], { brands: [{ brandId: 'x1', brand: 'Vincero', videos: 2, liveAds: 4, liveVideos: null }], listed: TRYBE_LIST_MAX })[0]
  check('a full list that has the brand: its count is a floor, never subtracted', cutHere.kind === 'side-by-side' && cutHere.untracked === null && /may leave some out/.test(cutHere.text) && !gapAlerts([cutHere]).length, cutHere)
  const unsure = adGaps([meta({ active: 10, withMyId: 2, unsure: 5 })], { brands: [{ brandId: 'kl1', brand: 'Kings Loot', videos: 3, liveVideos: 2, liveAds: null }], listed: 3 })[0]
  check('an ID seen only on your ads or a hidden link is never "no Trybe ID of yours"', /3 of Meta's ads carry no Trybe ID of yours/.test(unsure.text), unsure.text)
  check('nothing to compare with Meta unread and TRYBE silent', adGaps([meta({ scanned: false })], { brands: [], listed: 0 }).length === 0)
  check('no dashes in what the gaps say', !gaps.some((x) => DASH.test(x.text)))

  console.log('\nReading TRYBE: a failure is never "TRYBE tracks nothing"')
  check('SCOUT did not answer, or TRYBE refused: the reason', trybeReadOf(null, 'TRYBE says you are signed out.').why === 'TRYBE says you are signed out.' && trybeReadOf(null, null).read === null)
  check('an older SCOUT that reads only earnings: said', /SCOUT 1\.47\.0/.test(trybeReadOf({ source: 'earnings', videos: [] }, null).why || ''))
  check('the videos list not read: said with TRYBE\'s reason', /could not be read \(TRYBE answered 500\)/.test(trybeReadOf({ source: 'full', videos: [], videosRead: false, videosWhy: 'TRYBE answered 500' }, null).why || ''))
  const ok = trybeReadOf({ source: 'full', videos: [video({ liveAds: 3 })], videosRead: true }, null)
  check('read: the counts, and how many videos TRYBE listed', ok.why === null && ok.read?.listed === 1 && ok.read.brands[0].liveAds === 3, ok)
  check('for Sales tracking: a count, none (null), or cannot say (undefined)', trybeFactFor(trybe, { brandId: 'kl1', name: 'Kings Loot' })?.count === 12 && trybeFactFor(trybe, { brandId: 'bryn1', name: 'BRYN' }) === null
    && trybeFactFor(trybe, { brandId: 'zz', name: 'Unknown' }) === null && trybeFactFor({ brands: [], listed: TRYBE_LIST_MAX }, { brandId: 'zz', name: 'Unknown' }) === undefined && trybeFactFor(null, { name: 'Kings Loot' }) === undefined)
  const cutList: TrybeRead = { brands: [{ brandId: 'kl1', brand: 'Kings Loot', videos: 3, liveAds: 12, liveVideos: null }], listed: TRYBE_LIST_MAX }
  check('a cut list: no TRYBE count goes into the brand question (a floor would be a guess), but it still orders the scan', trybeFactFor(cutList, { brandId: 'kl1', name: 'Kings Loot' }) === undefined && trybeRank(cutList, { brandId: 'kl1', name: 'Kings Loot' }) === 12)
  check('the scan reads the brands where TRYBE tracks most first', trybeRank(trybe, { brandId: 'kl1', name: 'Kings Loot' }) === 12 && trybeRank(trybe, { brandId: 'nobl1', name: 'NOBL' }) === 2 && trybeRank(null, { name: 'Kings Loot' }) === 0)

  console.log('\nSales tracking: the question carries both counts, only as facts')
  const ads = (o: Partial<AdFacts>): AdFacts => ({ active: 0, firstStart: null, withoutId: 0, domains: [], otherPages: [], notConnected: false, paysOnSpend: false, ...o })
  const program = (o: Partial<ProgramIn>): ProgramIn => ({ brandKey: 't:kl1', brandName: 'Kings Loot', programKey: '', programName: null, listing: parseListing('30% of GMV'), joinedAt: '2026-10-01', submitted: 3, words: '', price: null, ads: null, mine: [], requests: [], pooled: null, ...o })
  const NOW = Date.parse('2026-12-15T18:00:00Z')
  check('untracked: Meta less TRYBE when both count ads; all when TRYBE tracks none; unknown otherwise', untrackedOf(ads({ active: 76, trybe: { count: 12, unit: 'ads' } })) === 64 && untrackedOf(ads({ active: 8, trybe: null })) === 8
    && untrackedOf(ads({ active: 8, trybe: { count: 2, unit: 'videos' } })) === null && untrackedOf(ads({ active: 8 })) === null && untrackedOf(null) === null)
  const small = program({ ads: ads({ active: 8, trybe: { count: 2, unit: 'ads' } }) })
  const smallAsk = planAsk(small, NOW, false)
  check('a gap of 6 ads asks the gap question, though 8 ads alone would not', GAP_UNTRACKED === 5 && smallAsk?.kind === 'gap' && smallAsk.why === 'Meta shows 8 of your ads running at Kings Loot, and TRYBE tracks 2 of them. How it counts sales is not known.'
    && planAsk(program({ ads: ads({ active: 8 }) }), NOW, false)?.kind === 'first', smallAsk)
  const msg = draftText('gap', draftFactsOf(program({ ads: ads({ active: 76, firstStart: '2026-12-01', trybe: { count: 12, unit: 'ads' } }) })))
  check('the message: Meta\'s count, then TRYBE\'s', /we count 76 active ads in Meta’s Ad Library since Dec 1, while Trybe’s analytics show 12 live ads for us there\./.test(msg) && !DASH.test(msg), msg)
  const none = draftText('gap', draftFactsOf(program({ ads: ads({ active: 30, trybe: null }) })))
  check('TRYBE tracks none: said so', /we count 30 active ads in Meta’s Ad Library, while Trybe’s analytics show no live ads for us there\./.test(none), none)
  const unread = draftText('gap', draftFactsOf(program({ ads: ads({ active: 30 }) })))
  const videos = draftText('gap', draftFactsOf(program({ ads: ads({ active: 30, trybe: { count: 4, unit: 'videos' } }) })))
  const more = draftText('gap', draftFactsOf(program({ ads: ads({ active: 30, trybe: { count: 40, unit: 'ads' } }) })))
  check('TRYBE not read, counting videos, or tracking as many: nothing about TRYBE (no guess)', [unread, videos, more].every((t) => /we count 30 active ads in Meta’s Ad Library\./.test(t) && !/analytics/.test(t)), [unread, videos, more])

  console.log('\nThe wiring')
  const AW = read('components/labs/TrybeAdWatch.tsx')
  const AT = read('components/labs/TrybeAttribution.tsx')
  check('Ad Watch reads TRYBE\'s 30 days once, and says why when it could not', /readAds\('30d', fresh\)/.test(AW) && /trybeReadOf\(r\.read, r\.problem\?\.text \?\? null\)/.test(AW) && /TRYBE&rsquo;s live ads were not read, so nothing is compared: \{trybe\.why\}/.test(AW) && /Read TRYBE again/.test(AW))
  check('a TRYBE vs Meta view, and its gaps first in What needs you', /\['gap', 'TRYBE vs Meta'\]/.test(AW) && /gapAlerts\(gaps\)/.test(AW) && /v && pane === 'alerts' && gapNeeds\.length > 0/.test(AW) && /'Not tracked'/.test(AW))
  check('the gap opens the brand\'s question in Sales tracking', /g\.kind === 'more-on-meta' \|\| g\.kind === 'none-on-trybe'\) && <a href=\{`\/trybe\?tab=attribution&brand=/.test(AW))
  check('the scan reads where TRYBE tracks live ads first, then known pages', /const first = \(t: Target\) => \(trybeRank\(live, t\) > 0 \? 2 : 0\) \+ \(t\.pageIds\.length > 0 \? 1 : 0\)/.test(AW) && /await scanTargets\(t\.data!\.targets, live\)/.test(AW) && /rank\(b\) - rank\(a\) \|\| \(b\.approved \?\? 0\)/.test(AW))
  check('Sales tracking reads TRYBE beside the brands, and gives each program TRYBE\'s count', /readAds\('30d'\)/.test(AT) && /trybe: trybeFactFor\(trybe, \{ brandId: v\.brandId, name: v\.brandName \}\)/.test(AT) && /programIn\(v, trybe\)/.test(AT) && /\[data, now, focus, trybe\]/.test(AT))
  check('nothing is sent and nothing posted to TRYBE', !/requestTrybeApi\('POST'/.test(AW + AT))

  if (failed) { console.log(`\n❌ ad-gap: ${failed} failed`); process.exit(1) }
  console.log('\n✅ ad-gap: TRYBE\'s live ads beside Meta\'s, the gap said and asked about as facts, and a failed read never looks like "TRYBE tracks nothing"')
}
main()
