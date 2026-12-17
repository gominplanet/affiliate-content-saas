/**
 * PAID LINK CHECK (Seb, 2026-12-15: "how do we know if they're running with
 * the right attribution? ... is that little Trybe tracked enough?"). TRYBE
 * support: an order pays when someone clicks your Trybe link and completes it
 * within 7 days; Meta's count does not pay; send the brand name and
 * approximate dates and TRYBE checks the brand's ad tracking.
 *
 * Run: npx tsx scripts/test-paid-link.ts
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { NO_TOTALS, rowShape, readAdVideos, readVideoNumbers, type AdVideo } from '../lib/trybe-ads'
import { trackingWordsLine, paidVideo, paidCheck, metaLine, settledWindow, trybeNote, nothingParts, TRYBE_PAY_RULE, TRYBE_SUPPORT_URL, TRYBE_SUPPORT_STEPS, CHECK_CLICKS, PAY_WINDOW_DAYS, type OwnNumbers } from '../lib/paid-link'

let failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`  ✓ ${name}`)
  else { failed++; console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail).slice(0, 700)}` : ''}`) }
}
const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')
const DASH = /[–—]|\s-\s/
const vid = (id: string, brand: string, o: Partial<AdVideo> = {}): AdVideo => ({ ...NO_TOTALS, id, title: `Video ${id}`, brand, brandId: `b-${brand.toLowerCase().replace(/\W+/g, '')}`, thumbnail: null, live: true, liveAds: 2, ...o })

function main() {
  console.log('\nOne video, from TRYBE\'s own numbers')
  check('TRYBE\'s window is 7 days; 100 clicks past it with no order is the flag', PAY_WINDOW_DAYS === 7 && CHECK_CLICKS === 100)
  const earning = paidVideo(vid('a', 'Kings Loot', { clicks: 400, earned: 31.5 }), 50)
  check('earned anything: paying, said as orders through your link, never "Paying. Paying:"', earning.state === 'earning' && /^TRYBE recorded \$31\.50 earned on it in 30 days, so orders come through your Trybe link\.$/.test(earning.text), earning)
  const flag = paidVideo(vid('b', 'Kings Loot', { clicks: 640, earned: 0 }), 40)
  check('600 clicks past their 7 days and $0: check the link, with the newer ones said', flag.state === 'check' && flag.settled === 600 && /^600 link clicks more than 7 days old and not one paid order\. Check that this brand's ads send people through your Trybe link\. 40 newer clicks can still turn into an order\.$/.test(flag.text), flag)
  const few = paidVideo(vid('c', 'BRYN', { clicks: 60, earned: 0 }), 20)
  check('fewer than 100 past their window: no paid order yet, too few to say', few.state === 'few' && few.settled === 40 && /too few to say/.test(few.text), few)
  const early = paidVideo(vid('d', 'BRYN', { clicks: 300, earned: 0 }), 300)
  check('every click under 7 days old: too early, never flagged', early.state === 'waiting' && early.settled === 0 && /can still count/.test(early.text), early)
  const none = paidVideo(vid('e', 'NOBL', { clicks: 0, earned: 0 }), 0)
  check('running with no clicks: said as no clicks', none.state === 'no-clicks' && /^Running, with no link clicks recorded yet\.$/.test(none.text))
  const noRecent = paidVideo(vid('f', 'NOBL', { clicks: 900, earned: 0 }), null)
  check('the 7 day clicks not known: never flagged, and said so', noRecent.state === 'few' && noRecent.settled === null && /could not read how many are under 7 days old/.test(noRecent.text), noRecent)
  const noEarn = paidVideo(vid('g', 'NOBL', { clicks: 900, earned: null }), 10)
  const noClicks = paidVideo(vid('h', 'NOBL', { clicks: null, earned: 0 }), null)
  check('TRYBE sent no earnings: not known, never "paying"', noEarn.state === 'unknown' && /no earnings/.test(noEarn.text))
  // Seb's first read: TRYBE's list sent earnings but no clicks for any video.
  check('earned nothing, no clicks sent: said as earned nothing, never called a link problem', noClicks.state === 'zero' && /^Earned nothing in 30 days\. TRYBE sent no link clicks for it, so MVP cannot tell a link that is not yours from no one clicking\.$/.test(noClicks.text), noClicks)

  // SEB'S SECOND READ (2026-12-15): a row carries ctr, createdAt and
  // platforms[] but no clicks, so a video that earned nothing is told apart by them.
  console.log('\nWhat the list does send, when it sends no clicks')
  const T = Date.parse('2026-12-15T12:00:00Z')
  const DAY = 86_400_000
  const old = new Date(T - 20 * DAY).toISOString()
  const clicked = paidVideo(vid('k1', 'NOBL', { earned: 0, ctr: 1.24, createdAt: old, platforms: ['meta'] }), null, T)
  check('clicked with nothing earned: said with its click rate, never called a link problem', clicked.state === 'clicked' && /^Earned nothing in 30 days, while people clicked its ads \(click rate 1\.2%\)\. TRYBE did not send how many clicks, so MVP cannot say how many are past their 7 days\.$/.test(clicked.text), clicked)
  const zeroCtr = paidVideo(vid('k2', 'NOBL', { earned: 0, ctr: 0, createdAt: old }), null, T)
  check('a click rate of 0: no clicks, nothing to pay on', zeroCtr.state === 'no-clicks' && /click rate 0%/.test(zeroCtr.text), zeroCtr)
  const idle = paidVideo(vid('k3', 'NOBL', { earned: 0, platforms: [], createdAt: old }), null, T)
  check('no ad platform listed: may not be running as an ad', idle.state === 'idle' && /lists no ad platform for it, so it may not be running as an ad/.test(idle.text), idle)
  const young = paidVideo(vid('k4', 'NOBL', { earned: 0, ctr: 2, createdAt: new Date(T - 3 * DAY).toISOString() }), null, T)
  check('sent under 7 days ago: too early, every click on it can still count', young.state === 'waiting' && young.ageDays === 3 && /^Sent 3 days ago, so every click on it is under 7 days old/.test(young.text), young)
  const youngClicks = paidVideo(vid('k5', 'NOBL', { earned: 0, clicks: 500, createdAt: new Date(T - 2 * DAY).toISOString() }), null, T)
  check('a young video with clicks: all of them under 7 days, never flagged', youngClicks.state === 'waiting' && youngClicks.settled === 0, youngClicks)
  const rows = readAdVideos({ success: true, data: [
    { id: 'r1', brand: { id: 'b1', name: 'NOBL' }, earnings: 0, ctr: 0.8, createdAt: '2026-11-20T10:00:00Z', platforms: ['META', { name: 'TikTok' }] },
    { id: 'r2', brand: { id: 'b1', name: 'NOBL' }, earnings: 0, createdAt: 'not a date', platforms: [] },
    { id: 'r3', brand: { id: 'b1', name: 'NOBL' }, earnings: 1 },
  ] })
  check('the list: createdAt as a date, platforms by name, an empty list kept empty, not sent is null', rows[0].createdAt === '2026-11-20T10:00:00.000Z' && rows[0].platforms!.join() === 'meta,tiktok' && rows[0].ctr === 0.8 && rows[1].createdAt === null && Array.isArray(rows[1].platforms) && rows[1].platforms!.length === 0 && rows[2].platforms === null && rows[2].createdAt === null, rows)

  // EACH VIDEO'S OWN PAGE on TRYBE: its link clicks, orders and Trybe tracking.
  console.log('\nOne video\'s own page on TRYBE')
  const page = readVideoNumbers({ success: true, data: { id: 's1', metrics: { linkClicks: 640, impressions: 90000, linkCtr: 0.71 }, orders: 0, trybeTracked: true, activeAds: 2, brand: { name: 'Secret' } } })
  check('its link clicks, orders, tracking and live ads, found where TRYBE puts them', page.clicks === 640 && page.orders === 0 && page.tracked === true && page.liveAds === 2 && page.ctr === 0.71, page)
  check('its field names, one level down, never a value', page.shape === 'id, metrics{linkClicks, impressions, linkCtr}, orders, trybeTracked, activeAds, brand{name}' && !/Secret|640|s1/.test(page.shape || ''), page.shape)
  check('tracking said in words: untracked is false, tracked is true, anything else not known', readVideoNumbers({ data: { trackingStatus: 'NOT_TRACKED' } }).tracked === false && readVideoNumbers({ data: { tracking: 'trybe_tracked' } }).tracked === true && readVideoNumbers({ data: { trackingStatus: 'pending' } }).tracked === null)
  check('one level in (analytics or submission), and nothing sent is null, never 0', readVideoNumbers({ data: { analytics: { linkClicks: 12, totalOrders: 1 } } }).clicks === 12 && readVideoNumbers({ data: { analytics: { linkClicks: 12, totalOrders: 1 } } }).orders === 1 && readVideoNumbers({ data: { foo: 1 } }).clicks === null && readVideoNumbers({ data: { foo: 1 } }).orders === null && readVideoNumbers(null).shape === null)
  // Seb's page (2026-12-17): tracking and the money card sit in videoSheet.
  const sheetPage = readVideoNumbers({ data: { submissionId: 'abc', metrics: { linkClicks: 147 }, byPlatform: { meta: { spend: 'secret-12' } }, videoSheet: { tracked: false, moneyCard: { orders: 0, title: 'Hidden title' }, creative: { url: 'https://brand.example/p?trybe=5a6b7c8d&x=1' }, whereAdsRan: [{ platform: 'meta' }] } } })
  check('round 2: Trybe tracking and orders read inside videoSheet', sheetPage.tracked === false && sheetPage.orders === 0 && sheetPage.clicks === 147, sheetPage)
  check('round 2: tracking said as a card or a word', readVideoNumbers({ data: { videoSheet: { tracked: { state: 'NOT_TRACKED' } } } }).tracked === false && readVideoNumbers({ data: { videoSheet: { tracked: { label: 'Trybe tracked' } } } }).tracked === true && readVideoNumbers({ data: { videoSheet: { tracked: 'Tracked' } } }).tracked === true && readVideoNumbers({ data: { videoSheet: { tracked: { label: 'Pending' } } } }).tracked === null)
  check('round 2: the video\'s Trybe link found anywhere on its page', sheetPage.trybeId === '5a6b7c8d' && readVideoNumbers({ data: { a: 'https://x.example/?trybe=11112222', b: 'https://x.example/?trybe=33334444' } }).trybeId === null && readVideoNumbers({ data: { a: 1 } }).trybeId === null)
  check('round 2: what is inside the page as names and kinds, never a value', sheetPage.deepShape === 'videoSheet{tracked: yes/no, moneyCard: {orders: number, title: text}, creative: {url: link}, whereAdsRan: [{platform: text}]}; byPlatform{meta: {spend: text}}' && !/secret|Hidden|brand\.example|5a6b7c8d|147/.test(sheetPage.deepShape || ''), sheetPage.deepShape)
  // Seb's page as it really came (2026-12-17): the tracking card, the money card's paid-on lines, where the ads ran.
  const realPage = readVideoNumbers({ data: { submissionId: 'abc', byPlatform: { meta: { activeAds: 4, linkClicks: 90 } }, metrics: { linkClicks: 90 }, videoSheet: {
    tracked: { label: 'Trybe tracked', detail: 'Your link is on 2 live ads.', lastRanOn: 'Dec 14', lastSyncedAt: 'Dec 15', liveAds: 2 },
    moneyCard: { displayCurrency: 'USD', earned: { display: '$0.00', usd: 0 }, paidOn: [{ amount: '$0.00', kind: 'commission', label: '10% of sales', orders: 0 }, { amount: '$0.00', kind: 'bonus', orders: '1' }] },
    whereAdsRan: { platforms: [{ platform: 'meta', liveAds: 3, totalAds: 5 }] } } } })
  check('round 2: the tracking card read as TRYBE words it, its live ads first', realPage.tracked === true && realPage.trackedWords === 'Trybe tracked' && realPage.liveAds === 2, realPage)
  check('round 2: orders added up from the money card\'s paid-on lines', realPage.orders === 1)
  check('round 2: live ads from where the ads ran, else Meta\'s count, when the card has none', readVideoNumbers({ data: { videoSheet: { tracked: { label: 'x' }, whereAdsRan: { platforms: [{ liveAds: 3 }, { liveAds: 1 }] } } } }).liveAds === 4 && readVideoNumbers({ data: { byPlatform: { meta: { activeAds: 5 } } } }).liveAds === 5)
  check('round 2: a card that says not tracked, in a sentence, is not tracked; a title alone is not known',
    readVideoNumbers({ data: { videoSheet: { tracked: { label: 'Not Trybe tracked yet' } } } }).tracked === false
    && readVideoNumbers({ data: { videoSheet: { tracked: { label: 'Trybe tracking', detail: 'Tracking is paused' } } } }).tracked === false
    && readVideoNumbers({ data: { videoSheet: { tracked: { label: 'Trybe tracking' } } } }).tracked === null
    && readVideoNumbers({ data: { videoSheet: { tracked: { label: 'Trybe tracking' } } } }).trackedWords === 'Trybe tracking')
  check('round 2: TRYBE\'s tracking words counted and said, most common first', trackingWordsLine({ 'Not tracked': 6, 'Trybe tracked': 90 }) === 'TRYBE’s tracking card on the pages read says “Trybe tracked” on 90 videos, “Not tracked” on 6 videos.' && trackingWordsLine({}) === null)
  const own = (o: Partial<OwnNumbers>): OwnNumbers => ({ clicks: null, orders: null, tracked: null, liveAds: null, windowed: true, ...o })
  const flagOwn = paidVideo(vid('o1', 'Kings Loot', { earned: 0, createdAt: old }), null, T, own({ clicks: 640, recent: 40, orders: 0 }))
  check('its own 30 days: 600 past their window, 0 orders: check the link, with TRYBE’s 0 orders said', flagOwn.state === 'check' && flagOwn.settled === 600 && /^600 link clicks more than 7 days old and not one paid order, and TRYBE counts 0 orders on it\. Check that/.test(flagOwn.text) && flagOwn.ownRead, flagOwn)
  const untracked = paidVideo(vid('o2', 'Kings Loot', { earned: 0, liveAds: 2, createdAt: old }), null, T, own({ tracked: false }))
  check('TRYBE shows it as not Trybe tracked: said first, in its words, with the ads that run it', untracked.state === 'untracked' && /^TRYBE shows this video as not Trybe tracked, while 2 ads run it\. Sales from an untracked video do not pay you\. Ask TRYBE support why\.$/.test(untracked.text), untracked)
  const ordered = paidVideo(vid('o3', 'BRYN', { earned: 0, createdAt: old }), null, T, own({ orders: 3 }))
  check('orders counted and nothing earned yet: the link works, said so', ordered.state === 'ordered' && /^TRYBE counts 3 orders on it in 30 days, so people buy through your Trybe link\./.test(ordered.text), ordered)
  const allTime = paidVideo(vid('o4', 'BRYN', { earned: 0, ctr: 1, createdAt: old }), null, T, own({ clicks: 2000, windowed: false }))
  check('clicks over a window MVP does not know: said, never counted as 30 days', allTime.state === 'clicked' && allTime.clicks === null && / TRYBE's page for this video counts 2,000 link clicks in all\.$/.test(allTime.text), allTime)
  const withOwn = paidCheck([vid('o1', 'Kings Loot', { earned: 0, createdAt: old }), vid('o2', 'Kings Loot', { earned: 0, createdAt: old }), vid('o5', 'Kings Loot', { earned: 4 })], [], true, { now: T, own: new Map([['o1', own({ clicks: 640, recent: 40, orders: 0 })], ['o2', own({ tracked: false })]]) })
  const klOwn = withOwn.brands[0]
  check('a brand rolls up its own pages: clicks to check, and the videos not tracked', klOwn.check === 1 && klOwn.settled === 600 && klOwn.untracked === 1 && klOwn.earnedNothing === 2 && klOwn.state === 'untracked' && withOwn.clicksKnown === 1, klOwn)
  const noteOwn = trybeNote(withOwn.brands, new Date(T))
  check('the note asks about the clicks and the videos shown as not tracked', /Kings Loot: about 600 link clicks on one of my videos from Nov 15 to Dec 8, with no attributed order\. One other video of mine with it did earn in the last 30 days\./.test(noteOwn) && /Kings Loot: one of my videos shows as not Trybe tracked\./.test(noteOwn) && !DASH.test(noteOwn), noteOwn)
  const onlyUntracked = trybeNote(paidCheck([vid('u', 'BRYN', { earned: 0, createdAt: old })], [], true, { now: T, own: new Map([['u', own({ tracked: false })]]) }).brands, new Date(T))
  check('only videos not tracked: the note never claims clicks it did not see', /^Hi,\n\nCould you check the ad tracking setup for this brand\?\n\nBRYN: one of my videos shows as not Trybe tracked\./.test(onlyUntracked) && !/link clicks that are more than 7 days old/.test(onlyUntracked), onlyUntracked)

  console.log('\nThe videos that earned nothing at one brand, split')
  const nobl = paidCheck([
    vid('n1', 'NOBL', { earned: 0, ctr: 1.1, createdAt: old }), vid('n2', 'NOBL', { earned: 0, ctr: 0.4, createdAt: old }),
    vid('n3', 'NOBL', { earned: 0, ctr: 0, createdAt: old }), vid('n4', 'NOBL', { earned: 0, platforms: [], createdAt: old }),
    vid('n5', 'NOBL', { earned: 0, createdAt: new Date(T - DAY).toISOString() }), vid('n6', 'NOBL', { earned: 85 }),
  ], [], true, { now: T })
  const nb = nobl.brands[0]
  check('NOBL: the clicked ones first, then the rest, each counted', nb.state === 'clicked' && nb.clicked === 2 && nb.noClicks === 1 && nb.idle === 1 && nb.waiting === 1 && nb.earnedNothing === 5 && nb.earning === 1 && nobl.videos[0].id === 'n1', nb)
  check('said in a line: clicked, no clicks, no ad platform, too new', nothingParts(nb) === 'Of those, 2 were clicked (click rate above 0), 1 had no clicks, 1 lists no ad platform and 1 was sent under 7 days ago.', nothingParts(nb))
  check('one video: said of it; nothing to split: no line', nothingParts(paidCheck([vid('z1', 'A', { earned: 0, ctr: 3, createdAt: old })], [], true, { now: T }).brands[0]) === 'It was clicked (click rate above 0).' && nothingParts(paidCheck([vid('z2', 'A', { earned: 0 }), vid('z3', 'A', { earned: 0 })], [], true, { now: T }).brands[0]) === '')

  // SEB'S NOBL READ (2026-12-15): 3 videos past 100 clicks, 78 under 100
  // each, every one too few alone. The brand adds them up.
  console.log('\nA brand, added up')
  const many = paidCheck(Array.from({ length: 12 }, (_, i) => vid(`m${i}`, 'NOBL', { earned: 0, createdAt: old })).concat([vid('mp', 'NOBL', { earned: 40 })]), [], true, { now: T, own: new Map(Array.from({ length: 12 }, (_, i) => [`m${i}`, own({ clicks: 60, recent: 20 })] as [string, OwnNumbers])) })
  const mb = many.brands[0]
  check('12 videos with 40 clicks past 7 days each: no video flagged alone, the brand flagged at 480', many.counts.check === 0 && many.counts.few === 12 && mb.flagged && mb.settled === 480 && mb.check === 12 && mb.state === 'check' && mb.clicks === 720 && mb.earning === 1, mb)
  check('each video says it is too few for that video alone', /too few to say for this video alone\./.test(many.videos[0].text))
  check('the note names the brand total, and that another video with it did earn', /NOBL: about 480 link clicks on 12 of my videos from Nov 15 to Dec 8, with no attributed order\. One other video of mine with it did earn in the last 30 days\./.test(trybeNote(many.brands, new Date(T))))
  check('the split says under 100 each, never "a few"', nothingParts(mb) === 'Of those, 12 have fewer than 100 link clicks past 7 days each.', nothingParts(mb))
  const small = paidCheck([vid('s1', 'BRYN', { earned: 0, createdAt: old }), vid('s2', 'BRYN', { earned: 0, createdAt: old })], [], true, { now: T, own: new Map([['s1', own({ clicks: 40, recent: 0 })], ['s2', own({ clicks: 50, recent: 0 })]]) }).brands[0]
  check('under 100 added up: not flagged, no note', !small.flagged && small.check === 0 && small.settled === 90 && small.state === 'few' && trybeNote([small], new Date(T)) === '', small)
  const ran = metaLine({ active: 0, withMyId: 0, scanned: true }, 'NOBL', 1203)
  check('Meta found none while TRYBE counts clicks on the ads: said as Meta not showing them, never "no ads"', /^Ad Watch found no ad running your videos at NOBL in Meta's Ad Library, though TRYBE counts 1,203 link clicks on their ads in 30 days\. So the ads ran, and Meta's search did not show them; a scan another day may\.$/.test(ran.text) && metaLine({ active: 0, withMyId: 0, scanned: true }, 'NOBL').text === "Ad Watch found no ad running your videos at NOBL in Meta's Ad Library.", ran)

  console.log('\nEvery video, by brand')
  const month = [
    vid('1', 'Kings Loot', { clicks: 640, earned: 0 }), vid('2', 'Kings Loot', { clicks: 200, earned: 0 }), vid('3', 'Kings Loot', { clicks: 50, earned: 12 }),
    vid('4', 'BRYN', { clicks: 300, earned: 0 }), vid('5', 'Chef Preserve', { clicks: 8, earned: 0 }),
    vid('6', 'Idle', { clicks: 0, earned: 0, live: false, liveAds: 0 }), vid('1', 'Kings Loot', { clicks: 1, earned: 0 }),
  ]
  const week = [vid('1', 'Kings Loot', { clicks: 40 }), vid('4', 'BRYN', { clicks: 300 })]
  const whole = paidCheck(month, week, true)
  check('every video TRYBE listed is kept, earning or not, and a video listed twice counts once', whole.videos.length === 6 && whole.videos.find((v) => v.brand === 'Idle')!.state === 'no-clicks' && whole.videos.filter((v) => v.id === '1').length === 1 && paidCheck([{ ...vid('z', 'Empty'), live: null, liveAds: null }], [], true).videos.length === 0)
  check('missing from a whole 7 day list: no clicks in those 7 days, so all past the window', whole.videos.find((v) => v.id === '2')!.state === 'check' && whole.videos.find((v) => v.id === '2')!.settled === 200 && whole.videos.find((v) => v.id === '5')!.recent === 0)
  check('what needs you first: check, then too few, then too early, then paying', whole.videos[0].state === 'check' && whole.videos.at(-1)!.state === 'earning', whole.videos.map((v) => v.state))
  const kl = whole.brands.find((b) => b.brand === 'Kings Loot')!
  check('a brand rolls up its videos to check and their clicks past 7 days', whole.brands[0].brand === 'Kings Loot' && kl.check === 2 && kl.settled === 800 && kl.earning === 1 && kl.state === 'check', kl)
  check('counts per state, and how many videos came with clicks', whole.counts.check === 2 && whole.counts.waiting === 1 && whole.counts.few === 1 && whole.counts.earning === 1 && whole.counts['no-clicks'] === 1 && whole.clicksKnown === 6, whole.counts)
  const blind = paidCheck([vid('p', 'NOBL', { earned: 2011.01 }), vid('q', 'Chef Preserve', { earned: 0 }), vid('r', 'Chef Preserve', { earned: 0 }), vid('s', 'Chef Preserve', { earned: 29.25 })], [], true)
  check('no clicks for any video: none flagged to check, the ones that earned nothing counted by brand', blind.clicksKnown === 0 && blind.counts.check === 0 && blind.counts.zero === 2 && blind.brands[0].brand === 'Chef Preserve' && blind.brands[0].zero === 2 && blind.brands[0].earning === 1 && trybeNote(blind.brands, new Date()) === '', blind.brands)
  const cut = paidCheck(month, week, false)
  check('a 7 day list that was cut: a video missing from it is not known, never flagged', cut.videos.find((v) => v.id === '2')!.state === 'few' && cut.videos.find((v) => v.id === '2')!.recent === null)
  const noWeek = paidCheck(month, null, false)
  check('no 7 day list at all: nothing flagged, and the read says so', noWeek.counts.check === 0 && noWeek.recentKnown === false)

  console.log('\nWhat Meta shows, beside it')
  check('not scanned yet: says a scan shows each link', /^Not read in Meta's Ad Library yet\. A scan shows, ad by ad, whether each link carries your Trybe ID\.$/.test(metaLine(null, 'BRYN').text) && metaLine({ active: 3, withMyId: 0, scanned: false }, 'BRYN').tone === 'none')
  check('every link carries your ID: said', metaLine({ active: 4, withMyId: 4, scanned: true }, 'Kings Loot').tone === 'ok')
  const unsure = metaLine({ active: 5, withMyId: 0, learned: 3, hidden: 2, scanned: true }, 'Kings Loot')
  check('an ID seen only on your ads, or a link MVP could not see: neither ok nor "pays you nothing"', unsure.tone === 'none' && /3 carry a Trybe ID MVP saw only on ads with your name/.test(unsure.text) && /could not see the link of 2/.test(unsure.text) && !/pay you nothing/.test(unsure.text), unsure)
  const mixed = metaLine({ active: 6, withMyId: 2, learned: 1, hidden: 0, scanned: true }, 'Kings Loot')
  check('only the links seen without your ID are said to pay nothing', mixed.tone === 'bad' && /3 of them do not carry your Trybe ID/.test(mixed.text) && /Of the rest, 1 carries/.test(mixed.text), mixed)
  const off = metaLine({ active: 5, withMyId: 2, scanned: true }, 'Kings Loot')
  check('ads without your ID: they pay you nothing', off.tone === 'bad' && /^Ad Watch found 5 ads running your videos at Kings Loot; 3 of them do not carry your Trybe ID, so sales from those pay you nothing\.$/.test(off.text), off)
  check('one without: singular', /1 of them does not carry your Trybe ID, so sales from it pay you nothing/.test(metaLine({ active: 2, withMyId: 1, scanned: true }, 'X').text))

  console.log('\nThe note TRYBE support asked for')
  const now = new Date('2026-12-15T12:00:00Z')
  check('the dates: the days whose clicks have had their whole 7 days, no year', settledWindow(now) === 'Nov 15 to Dec 8' && !/20\d\d/.test(settledWindow(now)))
  const note = trybeNote(whole.brands, now)
  check('names each brand to check, about its clicks, and the dates', /^Hi,\n/.test(note) && /Kings Loot: about 800 link clicks on 2 of my videos from Nov 15 to Dec 8, with no attributed order\. One other video of mine with it did earn in the last 30 days\./.test(note) && !/BRYN|Chef Preserve/.test(note) && /Some of my videos with it have link clicks that are more than 7 days old and no attributed order\./.test(note), note)
  check('asks the one question that saves the most checking', /are the link clicks shown on my videos counted on my Trybe link, or reported by Meta\?/.test(note))
  check('no rates, no amounts, no dashes, no year', !/%|\$|rate|commission/i.test(note) && !DASH.test(note) && !/20\d\d/.test(note))
  check('nothing to check: no note', trybeNote(paidCheck([vid('x', 'A', { clicks: 10, earned: 5 })], [], true).brands, now) === '')
  check('the rule, in words with no dashes and no year', /clicks your Trybe link and completes the order within 7 days/.test(TRYBE_PAY_RULE) && !DASH.test(TRYBE_PAY_RULE) && !/20\d\d/.test(TRYBE_PAY_RULE))

  console.log('\nOn the page')
  const W = read('components/labs/TrybeAdWatch.tsx')
  const P = read('components/labs/TrybePaidLink.tsx')
  check('round 2: each page\'s Trybe link is counted against the start of the video id, handed to Ad Watch, and said', /if \(idStartOf\(v\.id\) === x\.trybeId\) tally\.agree\+\+/.test(P) && /if \(l\.length && onLinks\) onLinks\(l\)/.test(P) && /setOwnRun\(\(o\) => \(\{ \.\.\.o, state: 'stopped' \}\)\); sendLinks\(\)/.test(P) && /pageLinkLine\(\{ read: ownRun\.done, links: ownRun\.links, agree: ownRun\.agree \}\)/.test(P) && /Inside one video&rsquo;s page \(field names and kinds, never values\)/.test(P))
  check('the video table: Not read when MVP did not ask, Not sent only when TRYBE was asked, money to the cent, platforms by name', /\{v\.ownRead \? 'Not sent' : 'Not read'\}/.test(P) && /\{v\.ownRead \? 'Not known' : 'Not read'\}/.test(P) && /minimumFractionDigits: 2, maximumFractionDigits: 2 \}\)\}`\}<\/td>/.test(P) && /v\.platforms\.map\(platformName\)/.test(P) && /meta: 'Meta'/.test(P) && /tiktok: 'TikTok'/.test(P) && /which MVP reads only for videos that earned nothing/.test(P))
  check('Ad Watch has the tab, and scans just one brand from it', /\['paid', 'Paid link check'\]/.test(W) && /<TrybePaidLink metaOf=\{metaOf\} onScan=\{\(b\) => void scan\(b\)\} scanning=\{scanning\} onLinks=\{\(links\) => void keepPageLinks\(links\)\} \/>/.test(W) && /const scan = async \(only\?: \{ brandId: string \| null; name: string \}\)/.test(W))
  check('Ad Watch says what an ad without your ID costs', /Sales from \{[^}]+\} pay you nothing, even when Meta counts them\./.test(W) && /so sales from \$\{[^}]+\} pay you nothing/.test(read('lib/ad-watch.ts')))
  check('the note is read only, copied, and sent by you: MVP never does', /<textarea readOnly value=\{note\}/.test(P) && /You send it; MVP never does\./.test(P) && !/fetch\(/.test(P))
  // WHERE TO SEND IT (Seb's screenshot of TRYBE's Settings, Contact support).
  check('beside the note: a link that names TRYBE Settings, and the steps to Contact support', TRYBE_SUPPORT_URL === 'https://jointrybe.com/creator/settings' && /href=\{TRYBE_SUPPORT_URL\} target="_blank" rel="noopener noreferrer"/.test(P) && /Open TRYBE Settings to contact support<\/a>/.test(P) && /\{TRYBE_SUPPORT_STEPS\}/.test(P) && /^On TRYBE, open Settings, then Contact support under Account\. Paste the note in Message and press Send message\.$/.test(TRYBE_SUPPORT_STEPS) && !DASH.test(TRYBE_SUPPORT_STEPS))
  check('the earnings list and the hook list both: the videos that earned nothing are reached', /readHookVideos\('30d', fresh\)/.test(P) && /readHookVideos\('7d', fresh\)/.test(P) && /complete: r\.limit != null && rows < r\.limit/.test(read('components/labs/useTrybeAds.ts')))
  check('what one video entry carries: field names one level down, never a value', rowShape({ data: [{ earnings: 31.5, submission: { id: 'abc', title: 'Secret title' }, ads: [{ adId: 9 }] }] }) === 'earnings, submission{id, title}, ads[adId]' && !/Secret|31\.5|abc/.test(rowShape({ data: [{ earnings: 31.5, submission: { id: 'abc', title: 'Secret title' } }] }) || '') && rowShape({ data: [] }) === null)
  check('no clicks from TRYBE: said, with the field names it sent, and no green all clear', /No link clicks came from TRYBE, so no brand could be checked by its clicks\./.test(P) && /What TRYBE sends for each video \(field names only\): \{base\.shape\}/.test(P) && /\{!noClicks && toCheck\.length === 0 && !reading && \(/.test(P) && /TRYBE&rsquo;s list may leave out videos that earned nothing, so this does not show that all of them pay\./.test(P) && /shape: v\.ok \? rowShape\(v\.json\) : null/.test(read('components/labs/useTrybeAds.ts')))
  check('a failed read is said, never zeros', /Nothing was checked: \{why\}/.test(P) && /TRYBE&rsquo;s 7 day list did not read, so no click is known to be past its window/.test(P))
  // THE ANSWER FIRST (Seb, same day, mid scan: "I don't know what I'm supposed to be seeing").
  check('Ad Watch opens on Paid link check, first of the tabs, and says to start there', /useState<Pane>\('paid'\)/.test(W) && /\(\[\['paid', 'Paid link check'\], \['alerts', `Meta alerts/.test(W) && /Start with Paid link check\./.test(W))
  check('the scan shows the step running now and its last line, the rest folded', /\(showLog \? lines : lines\.slice\(-1\)\)/.test(W) && /Show every step \(\$\{n\(lines\.length\)\}\)/.test(W))
  check('no row of zeros: Meta numbers show once an ad of yours was found, and never on Paid link check', /\{v && pane !== 'paid' && v\.totals\.active > 0 && \(/.test(W) && /\{v && pane !== 'paid' && !v\.totals\.active && !scanning && \(/.test(W))
  // EACH VIDEO'S OWN PAGE, read through SCOUT: one first, then two at a time.
  const U = read('components/labs/useTrybeAds.ts')
  check('own page: the v2 path asked for the period, then without one, then without v2; the form learned once', /`\/backend\/api\/creator\/v2\/submissions\/\$\{id\}\/analytics\?period=\$\{p\}`, windowed: true/.test(U) && /`\/backend\/api\/creator\/v2\/submissions\/\$\{id\}\/analytics`, windowed: false/.test(U) && /`\/backend\/api\/creator\/submissions\/\$\{id\}\/analytics\?period=\$\{p\}`, windowed: true/.test(U) && /ownForm = i/.test(U))
  check('own page: stops at signed out or an older SCOUT, and only for a real TRYBE video ID', /if \(r\.status === 401 \|\| r\.status === 403 \|\| r\.error === 'not-allowed'\) break/.test(U) && /if \(!\/\^\[A-Za-z0-9-\]\{6,80\}\$\/\.test\(id\)\) return \{ ok: false/.test(U))
  const bg = readFileSync(join(__dirname, '..', 'extension/background.js')).toString('utf8')
  check('SCOUT already allows it: GET only, a video ID, a period', bg.includes("{ method: 'GET', re: /^\\/backend\\/api\\/creator\\/(v2\\/)?submissions\\/[A-Za-z0-9-]{6,80}\\/analytics(\\?[\\w=&%.-]*)?$/ }"))
  check('the page asks one first, and stops when it does not answer or sends nothing MVP reads', /const first = await one\(targets\[0\]\)/.test(P) && /setOwnRun\(\{ \.\.\.tally, state: 'failed', why: first\.why \}\)/.test(P) && /answeredEmpty >= OWN_PROBE && got\.size === 0/.test(P) && /Promise\.all\(\[worker\(\), worker\(\)\]\)/.test(P))
  check('what the own pages gave is said, a failure and an empty answer each in their own words', /and it did not answer: \{ownRun\.why\}/.test(P) && /but with no link clicks, orders or tracking MVP reads/.test(P) && /link clicks came for \{n\(ownRun\.clicks\)\}, orders for \{n\(ownRun\.orders\)\}, Trybe tracking for \{n\(ownRun\.tracked\)\}/.test(P) && /What TRYBE sends for one video&rsquo;s page \(field names only\)/.test(P))
  check('each video shows its picture (https only), when it was sent, and its click rate', /v\.thumbnail && \/\^https:\\\/\\\/\/\.test\(v\.thumbnail\)/.test(P) && /`Sent \$\{dayOf\(v\.createdAt\)\}`/.test(P) && /\.\.\.\(anyCtr \? \['Click rate'\] : \[\]\)/.test(P) && !/year: 'numeric'/.test(P))
  check('the 7 day read for every video with clicks, not only those past 100', /if \(r\.windowed && \(x\.clicks \?\? 0\) > 0 && !young\) \{/.test(P))
  check('orders or tracking that did not come are said, with the names that did', /did not come under any name MVP reads\. What TRYBE sends for one video&rsquo;s page \(field names only\): \{ownRun\.shape\}/.test(P) && /ownRun\.orders === 0 \|\| ownRun\.tracked === 0/.test(P))
  check('a flagged brand lists its top videos and says how many more', /flaggedVideos\(b\)\.slice\(0, FLAG_LIST\)/.test(P) && /more, in Every video below/.test(P) && /metaLine\(metaOf\(b\.brandId, b\.brand\), b\.brand, b\.clicks\)/.test(P))
  check('the page never writes to TRYBE', !/requestTrybeApi\('(POST|DELETE|PATCH)'/.test(P) && !/'(POST|DELETE|PATCH)'/.test(U))
  check('Sales tracking shows what TRYBE says pays', /\{TRYBE_PAY_RULE\} <span style=\{soft\}>\{TRYBE_PAY_RULE_FROM\}/.test(read('components/labs/TrybeAttribution.tsx')))

  if (failed) { console.log(`\n❌ paid-link: ${failed} failed`); process.exit(1) }
  console.log('\n✅ paid-link: per video, from TRYBE’s own clicks and earnings, whether orders come through your Trybe link, and the note to TRYBE for the brands to check')
}
main()
