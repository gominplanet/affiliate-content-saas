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
import { NO_TOTALS, rowShape, type AdVideo } from '../lib/trybe-ads'
import { paidVideo, paidCheck, metaLine, settledWindow, trybeNote, TRYBE_PAY_RULE, CHECK_CLICKS, PAY_WINDOW_DAYS } from '../lib/paid-link'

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
  const off = metaLine({ active: 5, withMyId: 2, scanned: true }, 'Kings Loot')
  check('ads without your ID: they pay you nothing', off.tone === 'bad' && /^Ad Watch found 5 ads running your videos at Kings Loot; 3 of them do not carry your Trybe ID, so sales from those pay you nothing\.$/.test(off.text), off)
  check('one without: singular', /1 of them does not carry your Trybe ID, so sales from it pay you nothing/.test(metaLine({ active: 2, withMyId: 1, scanned: true }, 'X').text))

  console.log('\nThe note TRYBE support asked for')
  const now = new Date('2026-12-15T12:00:00Z')
  check('the dates: the days whose clicks have had their whole 7 days, no year', settledWindow(now) === 'Nov 15 to Dec 8' && !/20\d\d/.test(settledWindow(now)))
  const note = trybeNote(whole.brands, now)
  check('names each brand to check, about its clicks, and the dates', /^Hi,\n/.test(note) && /Kings Loot: about 800 link clicks on my 2 videos from Nov 15 to Dec 8, with no attributed order\./.test(note) && !/BRYN|Chef Preserve/.test(note) && /Some of my videos with it have link clicks that are more than 7 days old and no attributed order\./.test(note), note)
  check('asks the one question that saves the most checking', /are the link clicks shown on my videos counted on my Trybe link, or reported by Meta\?/.test(note))
  check('no rates, no amounts, no dashes, no year', !/%|\$|rate|commission/i.test(note) && !DASH.test(note) && !/20\d\d/.test(note))
  check('nothing to check: no note', trybeNote(paidCheck([vid('x', 'A', { clicks: 10, earned: 5 })], [], true).brands, now) === '')
  check('the rule, in words with no dashes and no year', /clicks your Trybe link and completes the order within 7 days/.test(TRYBE_PAY_RULE) && !DASH.test(TRYBE_PAY_RULE) && !/20\d\d/.test(TRYBE_PAY_RULE))

  console.log('\nOn the page')
  const W = read('components/labs/TrybeAdWatch.tsx')
  const P = read('components/labs/TrybePaidLink.tsx')
  check('Ad Watch has the tab, and scans just one brand from it', /\['paid', 'Paid link check'\]/.test(W) && /<TrybePaidLink metaOf=\{metaOf\} onScan=\{\(b\) => void scan\(b\)\} scanning=\{scanning\} \/>/.test(W) && /const scan = async \(only\?: \{ brandId: string \| null; name: string \}\)/.test(W))
  check('Ad Watch says what an ad without your ID costs', /Sales from \{[^}]+\} pay you nothing, even when Meta counts them\./.test(W) && /so sales from \$\{[^}]+\} pay you nothing\./.test(read('lib/ad-watch.ts')))
  check('the note is read only, copied, and sent by you: MVP never sends it', /<textarea readOnly value=\{note\}/.test(P) && /MVP never sends it/.test(P) && !/fetch\(/.test(P))
  check('the earnings list and the hook list both: the videos that earned nothing are reached', /readHookVideos\('30d', fresh\)/.test(P) && /readHookVideos\('7d', fresh\)/.test(P) && /complete: r\.limit != null && rows < r\.limit/.test(read('components/labs/useTrybeAds.ts')))
  check('what one video entry carries: field names one level down, never a value', rowShape({ data: [{ earnings: 31.5, submission: { id: 'abc', title: 'Secret title' }, ads: [{ adId: 9 }] }] }) === 'earnings, submission{id, title}, ads[adId]' && !/Secret|31\.5|abc/.test(rowShape({ data: [{ earnings: 31.5, submission: { id: 'abc', title: 'Secret title' } }] }) || '') && rowShape({ data: [] }) === null)
  check('no clicks from TRYBE: said, with the field names it sent, and no green all clear', /No link clicks came from TRYBE, so no brand could be checked by its clicks\./.test(P) && /What TRYBE sends for each video \(field names only\): \{r\.shape\}/.test(P) && /\{!noClicks && \(toCheck\.length === 0/.test(P) && /TRYBE&rsquo;s list may leave out videos that earned nothing, so this does not show that all of them pay\./.test(P) && /shape: v\.ok \? rowShape\(v\.json\) : null/.test(read('components/labs/useTrybeAds.ts')))
  check('a failed read is said, never zeros', /Nothing was checked: \{r\.why\}/.test(P) && /TRYBE&rsquo;s 7 day list did not read, so no click is known to be past its window/.test(P))
  // THE ANSWER FIRST (Seb, same day, mid scan: "I don't know what I'm supposed to be seeing").
  check('Ad Watch opens on Paid link check, first of the tabs, and says to start there', /useState<Pane>\('paid'\)/.test(W) && /\(\[\['paid', 'Paid link check'\], \['alerts', `Meta alerts/.test(W) && /Start with Paid link check\./.test(W))
  check('the scan shows the step running now and its last line, the rest folded', /\(showLog \? lines : lines\.slice\(-1\)\)/.test(W) && /Show every step \(\$\{n\(lines\.length\)\}\)/.test(W))
  check('no row of zeros: Meta numbers show once an ad of yours was found, and never on Paid link check', /\{v && pane !== 'paid' && v\.totals\.active > 0 && \(/.test(W) && /\{v && pane !== 'paid' && !v\.totals\.active && !scanning && \(/.test(W))
  check('Sales tracking shows what TRYBE says pays', /\{TRYBE_PAY_RULE\} <span style=\{soft\}>\{TRYBE_PAY_RULE_FROM\}/.test(read('components/labs/TrybeAttribution.tsx')))

  if (failed) { console.log(`\n❌ paid-link: ${failed} failed`); process.exit(1) }
  console.log('\n✅ paid-link: per video, from TRYBE’s own clicks and earnings, whether orders come through your Trybe link, and the note to TRYBE for the brands to check')
}
main()
