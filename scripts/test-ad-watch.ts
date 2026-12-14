/**
 * AD WATCH (Seb, 2026-12-14: "AD WATCH: SCOUT FINDS EVERY META AD THAT RUNS A
 * MEMBER'S TRYBE VIDEO"; "scout can do it on behalf of every user one by one
 * slowly"; "When pressed, max daily").
 *
 *  1. The pure rules in lib/ad-watch: which ads are the member's (only by
 *     their Trybe video ID in the link, or their name on the card), what is
 *     kept and what is only counted, when a scan is complete, what is stopped.
 *  2. SCOUT's real in-page reader from extension/background.js, run against a
 *     fake Ad Library: 75 cards over three "See more" presses, each card's
 *     fields, a "See more" inside a card never pressed, a non-English page.
 *  3. The .xlsx export: a 16 or 17 digit Library ID stays exact text.
 *  4. The wiring: Labs only, once a day on the server too, nothing read is
 *     nothing saved, stopped only from a complete scan, SCOUT one brand at a
 *     time and stopping when the page stops asking.
 *
 * Run: npx tsx scripts/test-ad-watch.ts
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import vm from 'vm'
import JSZip from 'jszip'
import {
  adWatchSheets, adWatchView, brandKeyOf, classifyScan, cleanCard, kindOf, landingOf, landingPage, matchOf, myVideosOf, pageIdOf,
  resultCount, scanComplete, scanLine, startedOn, stoppedOf, trybeIdIn, trybeIdsOfSubmission, withoutTrybeId, adLibraryAdUrl,
  type AdCardIn, type AdRow, type BrandRow, type MyVideo,
} from '../lib/ad-watch'
import { buildXlsx, colName, sheetName } from '../lib/xlsx-lite'
import { SCOUT_AD_WATCH_MIN_VERSION, SCOUT_LATEST_VERSION } from '../lib/scout-version'
import { SCOUT_RELEASES } from '../lib/scout-news'

let failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`  ✓ ${name}`)
  else { failed++; console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail).slice(0, 600)}` : ''}`) }
}
const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')

// ── A FAKE AD LIBRARY PAGE, enough DOM for adWatchReadInPage ─────────────────
type Fake = {
  tag: string; attrs: Record<string, string>; children: Fake[]; parentElement: Fake | null; text: string; y: number
  onClick?: () => void
}
function el(tag: string, attrs: Record<string, string> = {}, children: Array<Fake | string> = []): Fake {
  const node: Fake = { tag, attrs, children: [], parentElement: null, text: '', y: 0 }
  for (const c of children) {
    if (typeof c === 'string') node.text += c
    else { c.parentElement = node; node.children.push(c) }
  }
  return node
}
const textOf = (n: Fake): string => (n.children.length ? n.children.map(textOf).filter(Boolean).join('\n') : n.text)
function allIn(root: Fake): Fake[] { const out: Fake[] = []; const walk = (n: Fake) => { for (const c of n.children) { out.push(c); walk(c) } }; walk(root); return out }
function matches(n: Fake, sel: string): boolean {
  return sel.split(',').map((x) => x.trim()).some((one) => {
    const m = /^([a-z]*)(?:\[([a-z]+)(?:(\*?=)"([^"]*)")?\])?$/.exec(one)
    if (!m) throw new Error(`fake DOM: selector ${one}`)
    const [, tag, attr, op, val] = m
    if (tag && n.tag !== tag) return false
    if (attr) {
      const have = attr === 'href' ? n.attrs.href : n.attrs[attr]
      if (have == null) return false
      if (op === '=' && have !== val) return false
      if (op === '*=' && !have.includes(val)) return false
    }
    return !!(tag || attr)
  })
}
// What the script sees of a node: a proxy-free object with the DOM members it uses.
const views = new WeakMap<Fake, Record<string, unknown>>()
function view(n: Fake | null): Record<string, unknown> | null {
  if (!n) return null
  const had = views.get(n)
  if (had) return had
  const v: Record<string, unknown> = {
    get childElementCount() { return n.children.length },
    get textContent() { return textOf(n).replace(/\n/g, ' ') },
    get innerText() { return textOf(n) },
    get parentElement() { return view(n.parentElement) },
    get href() { return n.attrs.href ?? '' },
    get src() { return n.attrs.src ?? '' },
    get poster() { return n.attrs.poster ?? '' },
    get naturalWidth() { return Number(n.attrs.width || 0) },
    get width() { return Number(n.attrs.width || 0) },
    querySelectorAll: (sel: string) => allIn(n).filter((x) => matches(x, sel)).map(view),
    querySelector: (sel: string) => view(allIn(n).find((x) => matches(x, sel)) ?? null),
    getBoundingClientRect: () => ({ top: n.y, bottom: n.y + 10 }),
    click: () => { if (n.onClick) n.onClick() },
  }
  views.set(n, v)
  return v
}

const ME_ID = '4bcfda18'
const wrap = (u: string) => `https://l.facebook.com/l.php?u=${encodeURIComponent(u)}&h=AT0x`
function adCard(i: number, o: { header?: string; trybe?: string | null; grouped?: number; drawing?: boolean; innerSeeMore?: () => void } = {}): Fake {
  const id = String(2453068615500000 + i)
  const land = `https://kingsloot.com/products/chest-${i}${o.trybe === null ? '' : `?trybe=${o.trybe ?? ME_ID}&utm_source=meta`}`
  return el('div', { role: 'article' }, [
    el('span', {}, ['Active']),
    el('span', {}, [`Library ID: ${id}`]),
    el('span', {}, ['Started running on Dec 9, 2026']),
    ...(o.grouped ? [el('span', {}, [`${o.grouped} ads use this creative`])] : []),
    el('div', { role: 'button' }, ['See ad details']),
    el('a', { href: 'https://www.facebook.com/kingsloot' }, [o.header ?? 'Gomin Planet with Kings Loot']),
    ...(o.drawing ? [] : [el('span', {}, ['Sponsored'])]),
    el('div', {}, [`The chest that keeps your gold safe, number ${i}.`]),
    ...(o.innerSeeMore ? [(() => { const b = el('div', { role: 'button' }, ['See more']); b.onClick = o.innerSeeMore; return b })()] : []),
    el('a', { href: wrap(land) }, ['KINGSLOOT.COM']),
    el('div', { role: 'button' }, ['Shop now']),
    el('video', { poster: `https://scontent.example.net/v/poster-${i}.jpg` }),
  ])
}
function fakeLibrary(total: number, perPage: number, extras: { innerSeeMore?: () => void } = {}) {
  const list = el('div', {}, [])
  const body = el('body', {}, [el('div', {}, [`~${total} results`]), list])
  let shown = 0
  let presses = 0
  const more = el('div', { role: 'button' }, ['See more'])
  const layout = () => { let y = 0; for (const n of allIn(body)) n.y = (y += 20) }
  const addPage = () => {
    const upto = Math.min(total, shown + perPage)
    for (; shown < upto; shown++) {
      const c = adCard(shown, shown === 1 ? { innerSeeMore: extras.innerSeeMore } : shown === 3 ? { grouped: 4 } : shown === 5 ? { header: 'Kings Loot', trybe: 'a1b2c3d4' } : {})
      c.parentElement = list; list.children.push(c)
    }
    // "See more" sits under the last card while there is more to load.
    list.children = list.children.filter((x) => x !== more)
    if (shown < total) { more.parentElement = list; list.children.push(more) }
    layout()
  }
  more.onClick = () => { presses++; addPage() }
  addPage()
  const window: Record<string, unknown> = { scrollTo: () => {} }
  const document = {
    documentElement: { lang: 'en-US' },
    get body() { return Object.assign(view(body)!, { scrollHeight: 99999 }) },
    querySelectorAll: (sel: string) => allIn(body).filter((x) => matches(x, sel)).map(view),
  }
  return { window, document, presses: () => presses }
}
const BG = read('extension/background.js')
function fnSource(header: string): string {
  const start = BG.indexOf(header)
  if (start < 0) throw new Error(`not found: ${header}`)
  return BG.slice(start, BG.indexOf('\n}\n', start) + 2)
}
async function runReader(page: { window: Record<string, unknown>; document: unknown }, args: Record<string, unknown>) {
  const ctx = vm.createContext({ window: page.window, document: page.document, URL, Promise, setTimeout: (f: () => void) => setImmediate(f), Date, Number, String, Array, Object, Math })
  vm.runInContext(`${fnSource('async function adWatchReadInPage(o) {')}\nglobalThis.__read = adWatchReadInPage`, ctx)
  return await (ctx.__read as (a: unknown) => Promise<{ cards: Array<Record<string, unknown>>; ended: boolean; countText: string | null; lang?: string }>)(args)
}

async function main() {
  console.log('\nThe rules')
  check('a Trybe ID read from a plain link', trybeIdIn('https://kingsloot.com/x?trybe=4bcfda18') === '4bcfda18')
  check('and from inside a link Meta wrapped', trybeIdIn(wrap('https://nobl.com/air?utm=1&trybe=7D04B275')) === '7d04b275')
  check('never from nine characters or a lookalike', trybeIdIn('https://x.com/?trybe=4bcfda189') === null && trybeIdIn('https://x.com/?notrybe=4bcfda18') === null && trybeIdIn('https://x.com/') === null)
  const land = landingOf(['https://www.facebook.com/kingsloot', wrap('https://kingsloot.com/a'), wrap('https://kingsloot.com/b?trybe=4bcfda18')])
  check('the landing page: never Facebook, and a link with a Trybe ID first', land.domain === 'kingsloot.com' && land.trybeId === '4bcfda18' && /\/b\?/.test(land.url || ''), land)
  check('start dates as Meta writes them', startedOn('Dec 9, 2026') === '2026-12-09' && startedOn('Started running on Sept 3, 2026') === '2026-09-03' && startedOn('soon') === null)
  check('"<name> with <brand>" with the member\'s name is theirs', kindOf('Gomin Planet with Kings Loot', ['gomin planet']).kind === 'partnership-mine')
  check('another creator\'s name is not, and a name alone is the brand\'s page', kindOf('Jane Doe with Kings Loot', ['Gomin Planet']).kind === 'partnership-other' && kindOf('Kings Loot', ['Gomin Planet']).kind === 'brand-only')
  const mine = new Set([ME_ID])
  check('called the member\'s only by rule 1 (their Trybe ID) or rule 2 (their name)', matchOf('brand-only', ME_ID, mine) === 'trybe-id' && matchOf('partnership-mine', null, mine) === 'header' && matchOf('partnership-other', 'ffffffff', mine) === null && matchOf('brand-only', null, mine) === null)
  check('a Library ID is kept as text, 17 digits exact; a number is refused', cleanCard({ id: '12345678901234567', header: 'x' })?.id === '12345678901234567' && cleanCard({ id: 2453068615500680 }) === null && cleanCard({ id: 'abc' }) === null)
  check('Meta\'s result count read', resultCount('~2,300 results') === 2300 && resultCount('1 result') === 1 && resultCount('~1.2K results') === 1200 && resultCount('none') === null)
  check('a scan is complete only when the page ended and read about all Meta said',
    !scanComplete({ ended: false, read: 10, expected: null }).complete && !scanComplete({ ended: true, read: 150, expected: 200 }).complete
    && scanComplete({ ended: true, read: 185, expected: 200 }).complete && !scanComplete({ ended: true, read: 200, expected: 200, error: 'stopped' }).complete)
  check('stopped: what a complete scan no longer saw', stoppedOf([{ libraryId: '1' }, { libraryId: '2' }], new Set(['2'])).join() === '1')
  check('a pasted Ad Library address or page number', pageIdOf('https://www.facebook.com/ads/library/?active_status=active&view_all_page_id=104512345678') === '104512345678' && pageIdOf('104512345678') === '104512345678' && pageIdOf('kings loot') === null)
  check('a brand\'s key: its TRYBE id, else its name', brandKeyOf({ brandId: 'b1', name: 'X' }) === 't:b1' && brandKeyOf({ name: 'Kings Loot!' }) === 'n:kings loot')
  check('the landing page opened from MVP never carries the Trybe ID', withoutTrybeId('https://nobl.com/air?utm=1&trybe=7d04b275') === 'https://nobl.com/air?utm=1' && withoutTrybeId('javascript:alert(1)') === null)
  check('the landing page said short', landingPage('https://www.kingsloot.com/collections/luggage/chest?x=1', null) === 'kingsloot.com/…/chest')

  console.log('\nThe member\'s Trybe video IDs')
  check('from a link first', trybeIdsOfSubmission({ id: '9f8e7d6c-1111-2222-3333-444455556666', trackingUrl: 'https://kingsloot.com/?trybe=4bcfda18' }).map((x) => `${x.trybeId}:${x.from}`).join() === '4bcfda18:link')
  check('then a field that is exactly such an ID', trybeIdsOfSubmission({ id: 'sub_1', shortId: '7D04B275' }).map((x) => `${x.trybeId}:${x.from}`).join() === '7d04b275:short-id')
  check('the start of the submission id only when nothing stronger, and said so', trybeIdsOfSubmission({ id: '9f8e7d6c-1111-2222-3333-444455556666' }).map((x) => `${x.trybeId}:${x.from}`).join() === '9f8e7d6c:id-start')
  const vids = myVideosOf({ data: { items: [{ id: 's1', shortId: '4bcfda18', product: { title: 'Gold chest' }, thumbnailUrl: 'https://cdn.example/t.jpg' }, { id: 's2' }] } }, { id: 'b1', name: 'Kings Loot' })
  check('a brand\'s submissions answer read, with product and picture', vids.length === 1 && vids[0].product === 'Gold chest' && vids[0].brandName === 'Kings Loot' && vids[0].thumbnail === 'https://cdn.example/t.jpg', vids)

  console.log('\nOne brand\'s scan (Kings Loot: the page finds more than the search, NOBL\'s ad only the search)')
  const card = (id: string, header: string, link: string | null, via: AdCardIn['via'], extra: Partial<AdCardIn> = {}): AdCardIn => ({ id, header, started: 'Dec 1, 2026', links: link ? [wrap(link)] : [], text: 'words', cta: 'Shop now', media: `https://scontent.example.net/${id}.jpg`, grouped: null, via, pageHref: null, ...extra })
  const cards: AdCardIn[] = []
  // 76 of the member's ads on the brand's page, 45 of them also in the name search; 4 more only in the search.
  for (let i = 0; i < 76; i++) cards.push(card(String(1000000000000000 + i), 'Gomin Planet with Kings Loot', `https://kingsloot.com/p${i}?trybe=${ME_ID}`, i < 45 ? 'both' : 'page'))
  for (let i = 0; i < 4; i++) cards.push(card(String(1000000000000100 + i), 'Gomin Planet with Kings Loot', `https://kingsloot.com/q${i}?trybe=${ME_ID}`, 'search'))
  // Two with the member's name and no Trybe ID; one the brand runs from its own page with the member's ID.
  cards.push(card('1000000000000200', 'Gomin Planet with Kings Loot', 'https://kingsloot.com/no-id', 'page'))
  cards.push(card('1000000000000201', 'Gomin Planet with Kings Loot', null, 'page'))
  cards.push(card('2453068615500680', 'Kings Loot', `https://kingsloot.com/chest?trybe=${ME_ID}`, 'search'))
  // Other creators: 20 ads, 6 with a Trybe ID; the brand's page with someone else's ID; another advertiser sending people to the same store.
  for (let i = 0; i < 20; i++) cards.push(card(String(3000000000000000 + i), `Creator ${i} with Kings Loot`, `https://kingsloot.com/c${i}${i < 6 ? `?trybe=c${String(i).padStart(7, '0')}` : ''}`, 'page'))
  cards.push(card('4000000000000001', 'Kings Loot', 'https://kingsloot.com/z?trybe=aaaabbbb', 'page'))
  cards.push(card('5000000000000001', 'Kings Loot Voyage', 'https://kingsloot.com/v', 'search'))
  cards.push(cards[0])
  const cls = classifyScan(cards, { memberNames: ['Gomin Planet'], myIds: mine, pageId: '104512345678', pageName: 'Kings Loot' })
  const c = cls.counts
  check('each Library ID counted once, page and search apart', c.read === 105 && c.byPage === 99 && c.bySearch === 51, c)
  check('the member\'s ads with their name, and how many carry a Trybe ID', c.mine === 82 && c.mineWithId === 80, c)
  check('the brand\'s own page running the member\'s video, found by search only, kept', c.brandPageMine === 1 && cls.kept.some((k) => k.libraryId === '2453068615500680' && k.rule === 'trybe-id' && k.foundBy === 'search' && k.kind === 'brand-only'))
  check('other creators\' ads only counted, for the tracking score', c.creatorAds === 102 && c.creatorAdsWithId === 86 && !cls.kept.some((k) => /^Creator \d/.test(k.header || '')), c)
  check('a brand-page ad with someone else\'s Trybe ID kept without its picture, tied to no one', cls.kept.some((k) => k.libraryId === '4000000000000001' && k.rule === null && k.mediaUrl === null) && c.brandPageOtherIds === 1)
  check('the brand\'s other page found: another advertiser sending people to the same store', cls.otherAdvertisers.map((x) => x.name).join() === 'Kings Loot Voyage', cls.otherAdvertisers)
  check('the creator kept on a card is only ever the member\'s own name', cls.kept.every((k) => k.creator === null || k.creator === 'Gomin Planet'))
  const line = scanLine('Kings Loot', c, { complete: true, why: null, stopped: 0, newAds: 3 })
  check('the line after the scan says what was read and what is the member\'s', /^Kings Loot: 105 ads read, 82 with your name \(80 carry a Trybe ID\), 1 from the brand's own page with your Trybe ID, 3 new\.$/.test(line), line)
  check('an incomplete scan says so, and that nothing was called stopped', /Not complete: it read 40 of about 200 ads, so no ad was called stopped\./.test(scanLine('NOBL', c, { complete: false, why: 'it read 40 of about 200 ads', stopped: 0, newAds: 0 })))
  check('a scan that read nothing never reads like a scan that found nothing', scanLine('NOBL', { ...c, read: 0 }, { complete: false, why: null, stopped: 0, newAds: 0, error: 'no-access' }) === 'NOBL: not read (no-access).')

  console.log('\nThe Ads view')
  const now = Date.parse('2026-12-14T18:00:00Z')
  const row = (id: string, o: Partial<AdRow>): AdRow => ({ libraryId: id, brandKey: 't:kl', brandName: 'Kings Loot', pageId: null, header: 'Gomin Planet with Kings Loot', kind: 'partnership-mine', startedOn: '2026-12-01', firstSeenAt: '2026-12-10T10:00:00Z', lastSeenAt: '2026-12-14T17:00:00Z', stoppedOn: null, landingUrl: `https://kingsloot.com/a?trybe=${ME_ID}`, landingDomain: 'kingsloot.com', trybeVideoId: ME_ID, adText: null, cta: null, mediaUrl: null, foundBy: 'page', grouped: null, ...o })
  const rows: AdRow[] = [
    row('1', {}),
    row('2', { trybeVideoId: null, landingUrl: 'https://kingsloot.com/a' }),
    row('3', { kind: 'brand-only', header: 'Kings Loot' }),
    row('4', { firstSeenAt: '2026-12-14T17:00:00Z' }),
    row('5', { stoppedOn: '2026-12-13' }),
    row('6', { kind: 'brand-only', header: 'Kings Loot', trybeVideoId: 'aaaabbbb' }),
    row('7', { kind: 'partnership-other', header: 'Jane with Kings Loot', trybeVideoId: 'ccccdddd' }),
    row('8', { brandKey: 't:nobl', brandName: 'NOBL', landingUrl: 'https://nobl.com/air' }),
  ]
  const brand = (k: string, name: string, o: Partial<BrandRow>): BrandRow => ({ brandKey: k, brandId: k.slice(2), name, pageIds: [], lastScannedAt: '2026-12-14T17:00:00Z', prevScannedAt: '2026-12-13T12:00:00Z', read: 100, expected: 100, complete: true, incompleteWhy: null, creatorAds: 20, creatorAdsWithId: 5, paysOnSpend: false, notConnected: false, otherAdvertisers: [], ...o })
  const videos: MyVideo[] = [{ trybeId: ME_ID, from: 'short-id', submissionId: 's1', brandId: 'kl', brandName: 'Kings Loot', product: 'Gold chest', thumbnail: null }]
  const v = adWatchView(rows, [brand('t:kl', 'Kings Loot', {}), brand('t:nobl', 'NOBL', { notConnected: true, complete: false, incompleteWhy: 'the page did not finish loading', creatorAds: 3 })], videos, { memberNames: ['Gomin Planet'], now })
  const kinds = v.alerts.map((a) => `${a.kind}:${a.brand}`)
  check('the store marked not connected comes first', kinds[0] === 'not-connected:NOBL', kinds)
  check('an ad with the member\'s name and no Trybe ID: ask the brand to relaunch it', v.alerts.some((a) => a.kind === 'no-id' && a.ids.join() === '2' && /relaunch it with your Trybe link/.test(a.next)))
  check('a brand running the member\'s video from its own page: normal, said so', v.alerts.some((a) => a.kind === 'brand-page' && a.ids.join() === '3' && /This is normal/.test(a.next)))
  check('new since the last scan, and stopped since then', v.alerts.some((a) => a.kind === 'new' && a.ids.join() === '4') && v.alerts.some((a) => a.kind === 'stopped' && a.ids.join() === '5'))
  check('a brand whose creators\' ads mostly carry no Trybe ID is flagged; too few ads to say is not', v.alerts.some((a) => a.kind === 'low-tracking' && a.brand === 'Kings Loot') && !v.alerts.some((a) => a.kind === 'low-tracking' && a.brand === 'NOBL'))
  check('an incomplete scan is an alert, never silence', v.alerts.some((a) => a.kind === 'incomplete' && a.brand === 'NOBL'))
  const v2 = adWatchView(rows, [brand('t:kl', 'Kings Loot', { paysOnSpend: true })], videos, { memberNames: ['Gomin Planet'], now })
  check('a brand that pays on ad spend is not flagged for tracking', !v2.alerts.some((a) => a.kind === 'low-tracking'))
  check('never called the member\'s without a rule: another creator\'s card and a stranger\'s ID', v.ads.find((a) => a.libraryId === '7')!.rule === null && v.ads.find((a) => a.libraryId === '6')!.rule === null)
  check('a brand-page ID MVP cannot tie to the member listed as IDs only', v.unmatched.length === 1 && v.unmatched[0].trybeIds.join() === 'aaaabbbb' && v.ads.find((a) => a.libraryId === '6')!.idState === 'other')
  check('the totals count active ads that are the member\'s', v.totals.active === 5 && v.totals.withMyId === 4 && v.totals.brandPage === 1 && v.totals.stopped === 1 && v.totals.myVideoIds === 1, v.totals)
  check('days running from the start date', v.ads.find((a) => a.libraryId === '1')!.daysRunning === 13)
  check('the brand line says what is wrong in words', /4 ads; 1 of them has a link that does not carry your Trybe ID/.test(v.brands.find((b) => b.name === 'Kings Loot')!.note), v.brands[0].note)

  console.log('\nThe .xlsx export')
  const big = [...rows, row('2453068615500680', { brandKey: 't:nobl', brandName: 'NOBL', kind: 'brand-only', header: 'NOBL' }), row('12345678901234567', {})]
  const vx = adWatchView(big, [brand('t:kl', 'Kings Loot', {}), brand('t:nobl', 'NOBL', {})], videos, { memberNames: ['Gomin Planet'], now })
  const bytes = await buildXlsx(adWatchSheets(vx, { memberNames: ['Gomin Planet'], scannedOn: '2026-12-14' }))
  const zip = await JSZip.loadAsync(bytes)
  const wb = await zip.file('xl/workbook.xml')!.async('string')
  check('the audit\'s tabs', /name="By brand"/.test(wb) && /name="All ads"/.test(wb) && /name="Brand-page ads"/.test(wb) && /name="Brands&apos;|name="Brands' tracking"/.test(wb) && /name="Read me"/.test(wb), wb)
  const all = await zip.file('xl/worksheets/sheet2.xml')!.async('string')
  check('Library IDs written as text, exactly: 16 and 17 digits', /<t xml:space="preserve">2453068615500680<\/t>/.test(all) && /<t xml:space="preserve">12345678901234567<\/t>/.test(all) && !/<v>2453068615500680<\/v>/.test(all) && !/E\+1[56]/.test(all))
  const rels = await zip.file('xl/worksheets/_rels/sheet2.xml.rels')!.async('string')
  check('each Library ID links to its ad in the Ad Library', rels.includes(adLibraryAdUrl('2453068615500680')))
  check('the landing page links never carry the member\'s Trybe ID', /kingsloot\.com\/a/.test(rels) && !/trybe=/.test(rels))
  check('only the member\'s active ads in All ads', !/>7<\/t>/.test(all) && !/Jane/.test(all))
  check('column and sheet names Excel takes', colName(0) === 'A' && colName(25) === 'Z' && colName(26) === 'AA' && sheetName('a/b:c', new Set()) === 'a b c')

  console.log('\nSCOUT\'s reader, against a fake Ad Library')
  let innerPressed = false
  const page = fakeLibrary(75, 30, { innerSeeMore: () => { innerPressed = true } })
  const got = await runReader(page, { maxMs: 30000, idleStop: 3 })
  check('every card read across the "See more" presses, and the end seen', got.cards.length === 75 && got.ended === true && page.presses() === 2, { n: got.cards.length, ended: got.ended, presses: page.presses() })
  check('Meta\'s count read for "complete"', resultCount(got.countText) === 75, got.countText)
  const first = got.cards.find((x) => x.id === '2453068615500000')!
  check('a card\'s fields: header, start, the real link, button, poster', first && first.header === 'Gomin Planet with Kings Loot' && first.started === 'Dec 9, 2026' && (first.links as string[])[0] === `https://kingsloot.com/products/chest-0?trybe=${ME_ID}&utm_source=meta` && first.cta === 'Shop now' && /poster-0\.jpg$/.test(String(first.media)), first)
  check('the Library ID is read as text', typeof first.id === 'string' && first.id.length === 16)
  check('"N ads use this creative" kept', got.cards.find((x) => x.id === '2453068615500003')?.grouped === 4)
  check('a brand-page card reads as the brand alone', got.cards.find((x) => x.id === '2453068615500005')?.header === 'Kings Loot')
  check('a "See more" inside an ad\'s text is never pressed', innerPressed === false)
  const cleaned = got.cards.map(cleanCard).filter(Boolean) as AdCardIn[]
  check('what SCOUT hands over passes the server\'s check', cleaned.length === got.cards.length)
  const again = await runReader(page, { maxMs: 30000, idleStop: 3 })
  check('a second call carries on where the first stopped, nothing twice', again.cards.length === 0)
  const fr = fakeLibrary(5, 30); (fr.document.documentElement as { lang: string }).lang = 'fr-FR'
  const french = await runReader(fr, { maxMs: 30000, idleStop: 3 })
  check('a page not in English is said, not misread', french.lang === 'fr-fr' && french.cards.length === 0)

  console.log('\nThe wiring')
  const R = read('app/api/ad-watch/route.ts')
  check('the route exports only its handlers and Next\'s settings', (R.match(/^export /gm) || []).length === 5 && /export async function GET/.test(R) && /export async function POST/.test(R))
  check('Labs only, checked on the server', /canUsePreview\('ad_watch', tier\)/.test(R) && /ad_watch: 'admin'/.test(read('lib/labs-preview.ts')))
  check('once a day per brand on the server too', /AD_WATCH_GAP_MS - 10 \* 60_000/.test(R) && /status: 429/.test(R))
  check('nothing read is nothing saved, so it can be tried again', /if \(!cards\.length && !ended\.page\)/.test(R) && /Nothing was saved, so it can be scanned again/.test(R))
  check('stopped only from a complete scan', /if \(comp\.complete\) \{\s*const seenNow/.test(R))
  check('first seen is never overwritten by a later scan', !/first_seen_at:/.test(R.slice(R.indexOf("action === 'ingest'"))))
  check('the export is a file named for the day', /ad-watch-\$\{stamp\}\.xlsx/.test(R))
  const M = read('supabase/migrations/493_ad_watch.sql')
  check('migration 493: safe to run twice, Library ID as text, rows only through MVP', (M.match(/create table if not exists/g) || []).length === 4 && /library_id text not null/.test(M) && (M.match(/enable row level security/g) || []).length === 4 && !/create policy/.test(M))
  const F = read('lib/extension-frame.ts')
  check('MVP asks SCOUT for one brand, polls, and needs SCOUT 1.73.0', /MVP_AD_WATCH_START/.test(F) && /MVP_AD_WATCH_POLL', take: true/.test(F) && /scoutAtLeast\(status\.version, SCOUT_AD_WATCH_MIN_VERSION\)/.test(F))
  const RUN = fnSource('async function adWatchRun(brand) {')
  check('SCOUT stops when the MVP page stops asking', /Date\.now\(\) - job\.lastPollAt > AD_WATCH_ABANDONED_MS/.test(RUN) && /job\.error = 'mvp-page-closed'/.test(RUN))
  check('SCOUT asks for Facebook access, and never signs in or reads cookies', /askFacebookAccess\(\)/.test(RUN) && !/login|cookies|password/i.test(RUN) && !/login|chrome\.cookies/i.test(fnSource('async function adWatchReadInPage(o) {')))
  check('SCOUT reads the page first, then the name search, merged by Library ID', RUN.indexOf("readAll('page'") < RUN.indexOf("readAll('search'") && /had\.via = 'both'/.test(RUN))
  check('one scan at a time: another brand is told to wait, never handed this one\'s ads', /SCOUT is still reading ' \+ _adWatchJob\.name/.test(BG))
  check('SCOUT closes its tab when done', /if \(tab\) \{ try \{ await chrome\.tabs\.remove\(tab\.id\) \}/.test(RUN))
  const UI = read('components/labs/TrybeAdWatch.tsx')
  check('the page opens landing pages without the Trybe ID', /href=\{withoutTrybeId\(a\.landingUrl\)!\}/.test(UI) && !/href=\{a\.landingUrl\}/.test(UI))
  check('the page says how many of the member\'s Trybe video IDs MVP knows, and how', /Your Trybe video IDs known/.test(UI) && /from the start of each TRYBE video id/.test(UI))
  check('a failed read and a failed save say so on screen', /not read \(\$\{res\.error/.test(UI) && /but MVP did not save them/.test(UI))
  check('the page never sends a message for the member', !/requestTrybeApi\('POST'/.test(UI) && !/MVP_MESSAGE_BRAND|requestMessageBrand/.test(UI))
  const O = read('components/labs/TrybeOutreach.tsx')
  const N = read('components/labs/TrybeNav.tsx')
  check('a Track page only where Labs opens it', /\{ id: 'adwatch', label: 'Ad Watch'[^\n]*group: 'track'/.test(O) && /if \(t === 'adwatch' && !adWatch\) return/.test(O) && /\{tab === 'adwatch' && adWatch && <TrybeAdWatch \/>\}/.test(O)
    && /\(adWatch \|\| !it\.tabs\.includes\('adwatch'\)\)/.test(N) && /adWatch=\{canUsePreview\('ad_watch', tier\)\}/.test(read('app/(dashboard)/trybe/page.tsx')))
  const MF = JSON.parse(read('extension/manifest.json'))
  check('SCOUT 1.73.0: manifest, the app and the news agree', MF.version === SCOUT_LATEST_VERSION && SCOUT_AD_WATCH_MIN_VERSION === '1.73.0' && SCOUT_RELEASES.some((r) => r.version === '1.73.0' && r.notes.some((n) => n.gate === 'ad_watch')), MF.version)
  check('the store notes say what 1.73.0 reads, and that it never signs in', /\*\*1\.73\.0\*\*: Ad Watch/.test(read('extension/CHROME-WEB-STORE.md')) && /never signs in to Facebook/.test(read('extension/CHROME-WEB-STORE.md')))

  if (failed) { console.log(`\n❌ ad-watch: ${failed} failed`); process.exit(1) }
  console.log('\n✅ ad-watch: SCOUT reads the Ad Library brand by brand, only the member\'s ads are kept, a scan that did not finish says so, and Library IDs stay exact')
}

main().catch((e) => { console.error(e); process.exit(1) })
