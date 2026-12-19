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
import { VIDEO_EDITING_OFF } from '../lib/video-editing'
import { canUseTrybePreview } from '../lib/labs-preview'
import { readFileSync } from 'fs'
import { join } from 'path'
import vm from 'vm'
import JSZip from 'jszip'
import {
  adWatchSheets, adWatchView, brandKeyOf, classifyScan, cleanCard, kindOf, landingOf, landingPage, matchOf, myVideosOf, pageIdOf,
  resultCount, scanComplete, scanLine, startedOn, stoppedOf, trybeIdIn, trybeIdsOfSubmission, withoutTrybeId, adLibraryAdUrl, linkHidden,
  slimCards, scanNote, emptyScanLine, heldBack, scoutWhyWords, idCheckLine, nothingFoundLine, pageFromAds, pageFoundLine, pageIdOfHref, pageNameIsBrand, siteHost,
  submissionsIn, submissionIdOf, submissionShape, pageStep, cutBrandsOf, linkRuleProven, TRYBE_PAGE, TRYBE_PAGES_MAX, idStartOf, pageLinkLine,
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
type CardOpts = { header?: string; trybe?: string | null; grouped?: number; drawing?: boolean; innerSeeMore?: () => void; noDetails?: boolean; partner?: string; pageLink?: { text: string; href: string } }
function adCard(i: number, o: CardOpts = {}): Fake {
  const id = String(2453068615500000 + i)
  const land = `https://kingsloot.com/products/chest-${i}${o.trybe === null ? '' : `?trybe=${o.trybe ?? ME_ID}&utm_source=meta`}`
  return el('div', { role: 'article' }, [
    el('span', {}, ['Active']),
    el('span', {}, [`Library ID: ${id}`]),
    el('span', {}, ['Started running on Dec 9, 2026']),
    ...(o.grouped ? [el('span', {}, [`${o.grouped} ads use this creative`])] : []),
    ...(o.noDetails ? [] : [el('div', { role: 'button' }, ['See ad details'])]),
    el('a', { href: 'https://www.facebook.com/kingsloot' }, [o.header ?? 'Gomin Planet with Kings Loot']),
    ...(o.drawing ? [] : [el('span', {}, ['Sponsored'])]),
    ...(o.partner ? [el('span', {}, [`Paid partnership with ${o.partner}`])] : []),
    ...(o.pageLink ? [el('a', { href: o.pageLink.href }, [o.pageLink.text])] : []),
    el('div', {}, [`The chest that keeps your gold safe, number ${i}.`]),
    ...(o.innerSeeMore ? [(() => { const b = el('div', { role: 'button' }, ['See more']); b.onClick = o.innerSeeMore; return b })()] : []),
    el('a', { href: wrap(land) }, ['KINGSLOOT.COM']),
    el('div', { role: 'button' }, ['Shop now']),
    el('video', { poster: `https://scontent.example.net/v/poster-${i}.jpg` }),
  ])
}
function fakeLibrary(total: number, perPage: number, extras: { innerSeeMore?: () => void; cardOf?: (i: number) => Fake; bodyText?: string; path?: string; lateAfter?: number } = {}) {
  const list = el('div', {}, [])
  const head = el('div', {}, [extras.bodyText ?? `~${total} results`])
  const body = el('body', {}, [head, list])
  let shown = 0
  let presses = 0
  const more = el('div', { role: 'button' }, ['See more'])
  const layout = () => { let y = 0; for (const n of allIn(body)) n.y = (y += 20) }
  const addPage = () => {
    const upto = Math.min(total, shown + perPage)
    for (; shown < upto; shown++) {
      const c = extras.cardOf ? extras.cardOf(shown) : adCard(shown, shown === 1 ? { innerSeeMore: extras.innerSeeMore } : shown === 3 ? { grouped: 4 } : shown === 5 ? { header: 'Kings Loot', trybe: 'a1b2c3d4' } : {})
      c.parentElement = list; list.children.push(c)
    }
    // "See more" sits under the last card while there is more to load.
    list.children = list.children.filter((x) => x !== more)
    if (shown < total) { more.parentElement = list; list.children.push(more) }
    layout()
  }
  more.onClick = () => { presses++; addPage() }
  // A page that first says "No ads match" and shows its cards a few looks later.
  let looks = 0
  if (extras.lateAfter == null) addPage()
  const window: Record<string, unknown> = {
    scrollTo: () => { if (extras.lateAfter != null && ++looks === extras.lateAfter) { head.text = `~${total} results`; addPage() } },
    location: { pathname: extras.path ?? '/ads/library/' },
  }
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
  return await (ctx.__read as (a: unknown) => Promise<{ cards: Array<Record<string, unknown>>; ended: boolean; countText: string | null; lang?: string; noAds?: boolean; blocked?: boolean }>)(args)
}
// A plain function of background.js, run on its own (no browser in it).
function bgFn<T>(header: string, name: string): T {
  const ctx = vm.createContext({ String, Number, Array, Map, Math, Object })
  vm.runInContext(`${header.includes('adWatchPagesFromCards') ? fnSource('function adWatchNorm(v) {') + '\n' : ''}${fnSource(header)}\nglobalThis.__fn = ${name}`, ctx)
  return ctx.__fn as T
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
  check('spaces and capitals aside: "gominplanet" is "Gomin Planet"', kindOf('Gomin Planet with Kings Loot', ['gominplanet']).kind === 'partnership-mine' && kindOf('Gomin Planets with Kings Loot', ['gominplanet']).kind === 'partnership-other')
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
  // Round 2 (Seb, 2026-12-17: "a real Trybe ID link"): the link is looked for deep in the answer.
  const deep = { id: '9f8e7d6c-1111-2222-3333-444455556666', campaign: { product: { offer: { links: [{ kind: 'x' }, { tracking: { url: 'https://kingsloot.com/p?trybe=5a6b7c8d' } }] } } } }
  check('a Trybe link seven levels down is found, and beats the id start', trybeIdsOfSubmission(deep).map((x) => `${x.trybeId}:${x.from}`).join() === '5a6b7c8d:link', trybeIdsOfSubmission(deep))
  check('an 8 character field deep down is not taken as the video\'s own ID', trybeIdsOfSubmission({ id: '9f8e7d6c-1111', a: { b: { c: { shortId: '7d04b275' } } } }).map((x) => x.from).join() === 'id-start')
  check('the videos found wherever TRYBE put them', submissionsIn({ data: { items: [1, 2] } }).length === 2 && submissionsIn([1]).length === 1 && submissionsIn({ results: [1, 2, 3] }).length === 3 && submissionsIn(null).length === 0)
  check('a video\'s own TRYBE id', submissionIdOf({ id: 'abc' }) === 'abc' && submissionIdOf({ submission_id: 7 }) === '7' && submissionIdOf(null) === '')
  const shape = submissionShape({ data: [{ id: 'secret-value-1', status: 'approved', product: { id: 'p', title: 'Gold chest' }, assets: [{ url: 'https://x', kind: 'v' }] }] })
  check('the field names TRYBE sends, never what is in them', shape === 'id, status, product{id, title}, assets[url, kind]' && !/secret|Gold|https/.test(shape || ''), shape)
  check('a page of 100 videos: read the next, unless TRYBE sent the same page again or MVP read the most it reads',
    TRYBE_PAGE === 100 && TRYBE_PAGES_MAX === 20 && pageStep(37, 37, 1) === 'complete' && pageStep(0, 0, 3) === 'complete'
    && pageStep(100, 100, 1) === 'more' && pageStep(100, 0, 2) === 'cut' && pageStep(100, 100, TRYBE_PAGES_MAX) === 'cut')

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
  check('the line after the scan says what was read, by creators at all, and what is the member\'s', /^Kings Loot: 105 ads read, 102 by creators \(86 carry a Trybe ID\), 82 with your name \(80 carry a Trybe ID\), 1 from the brand's own page with your Trybe ID, 3 new\.$/.test(line), line)
  const none = scanLine('NOBL', { ...c, mine: 0, mineWithId: 0 }, { complete: true, why: null, stopped: 0, newAds: 0, memberNames: ['Gomin Planet'] })
  check('"none with your name" says which name was looked for, or that none is set', /none with your name \(Gomin Planet\)/.test(none) && /none with your name \(no Meta name set\)/.test(scanLine('NOBL', { ...c, mine: 0 }, { complete: true, why: null, stopped: 0, newAds: 0 })), none)
  check('IDs learned from the member\'s own ads are said', /2 new Trybe IDs of yours learned from them/.test(scanLine('NOBL', c, { complete: true, why: null, stopped: 0, newAds: 0, learned: 2 })))
  check('an incomplete scan says so, and that nothing was called stopped', /Not complete: it read 40 of about 200 ads, so no ad was called stopped\./.test(scanLine('NOBL', c, { complete: false, why: 'it read 40 of about 200 ads', stopped: 0, newAds: 0 })))
  check('a scan that read nothing never reads like a scan that found nothing', scanLine('NOBL', { ...c, read: 0 }, { complete: false, why: null, stopped: 0, newAds: 0, error: 'no-access' }) === 'NOBL: not read (no-access).')

  console.log('\nSeb\'s first scan: what was wrong')
  // TRYBE's IDs were guesses: a brand-page ad with the ID on the member's name ad is theirs (rule 1), even read first.
  const learnCards: AdCardIn[] = [
    card('6000000000000001', 'TAO Clean', 'https://taoclean.com/a?trybe=4b6fd9fb', 'page'),
    card('6000000000000002', 'Gomin Planet with TAO Clean', 'https://taoclean.com/b?trybe=4b6fd9fb', 'page'),
    card('6000000000000003', 'TAO Clean', 'https://taoclean.com/c?trybe=deadbeef', 'page'),
    card('6000000000000004', 'Jane Doe with TAO Clean', 'https://taoclean.com/d?trybe=feedface', 'page'),
  ]
  const lc = classifyScan(learnCards, { memberNames: ['Gomin Planet'], myIds: new Set(['9f8e7d6c']), pageId: '1', pageName: 'TAO Clean' })
  check('the Trybe ID on an ad with the member\'s name is learned as theirs', lc.learnedIds.join() === '4b6fd9fb', lc.learnedIds)
  check('so the brand\'s own page running it is theirs by rule 1, even read before it', lc.kept.some((k) => k.libraryId === '6000000000000001' && k.rule === 'trybe-id') && lc.counts.brandPageMine === 1, lc.counts)
  check('another creator\'s ID and a stranger\'s are never learned', !lc.learnedIds.includes('feedface') && !lc.learnedIds.includes('deadbeef') && !lc.kept.some((k) => k.libraryId === '6000000000000003' && k.rule))
  check('an ID already known is not "learned" again', classifyScan(learnCards, { memberNames: ['Gomin Planet'], myIds: new Set(['4b6fd9fb']), pageId: '1', pageName: 'TAO Clean' }).learnedIds.length === 0)
  check('no page read is said as that, not as a page that did not finish', scanComplete({ ended: false, read: 0, expected: null, pageRead: false }).why === "the brand's Meta page was not read, only the name search")

  // Kings Loot's 2,398 cards never reached MVP: only what MVP uses is sent.
  const fat = { id: '7000000000000001', header: 'Jane Doe with Kings Loot', started: 'Dec 1, 2026', links: ['https://www.facebook.com/kingsloot', wrap('https://kingsloot.com/a'), wrap('https://kingsloot.com/b'), wrap('https://kingsloot.com/c?trybe=feedface')], text: 'x'.repeat(2000), cta: 'Shop now', media: 'https://scontent.example.net/big.jpg', grouped: null, via: 'search', pageHref: 'https://www.facebook.com/jane', pageLinks: [{ text: 'Jane', id: '123456' }] }
  const slim = slimCards([fat, { ...fat, id: '7000000000000002', links: [wrap('https://kingsloot.com/a')] }, { ...fat, id: '7000000000000003', header: 'Gomin Planet with Kings Loot' }, { ...fat, id: '7000000000000004', header: 'Kings Loot' }, { id: 7 }], ['Gomin Planet'])
  check('every card still goes, for the counts; a bad one does not', slim.length === 4)
  check('at most two links, the Trybe link first, never Facebook\'s own', slim[0].links.length === 2 && trybeIdIn(slim[0].links[0]) === 'feedface' && !slim[0].links.some((l) => /^https:\/\/www\.facebook\.com/.test(l)), slim[0].links)
  check('words and pictures only on cards that can be the member\'s', slim[1].text === null && slim[1].media === null && slim[2].text !== null && slim[2].media !== null && slim[0].text !== null)
  check('the page link only on brand-page cards, and SCOUT\'s page links never sent', slim[3].pageHref === 'https://www.facebook.com/jane' && slim[0].pageHref === null && !('pageLinks' in slim[0]))
  const slimJson = JSON.stringify(slimCards(Array.from({ length: 2400 }, (_, i) => ({ ...fat, id: String(7100000000000000 + i), links: [wrap(`https://kingsloot.com/p${i}`)] })), ['Gomin Planet']))
  check('2,400 other creators\' cards fit well under what Vercel takes in one request', slimJson.length < 1_500_000, slimJson.length)

  // What is said for a brand, and for one where nothing was read.
  check('a page found from the brand\'s ads is said', scanNote('Kings Loot', { cards: [], pageIds: ['1270039906485326'], pageFrom: 'cards' }) === 'Its Meta page (1270039906485326) was found from its ads and read.')
  check('a page not found says why, what was searched, and what to do', /^Its Meta page was not found \(more than one advertiser has that name\), so only the search for "NOBL" was read\. SCOUT looks for it again at the next scan\.$/.test(scanNote('NOBL', { cards: [], pageIds: [], pageWhy: 'several-advertisers-named-so', searched: 'NOBL' })))
  check('Meta\'s "No ads match" is said once, with the words searched', /Meta's search for "Svaha" said "No ads match"; the ads above came from its page\./.test(scanNote('Svaha USA', { cards: [{}], pageIds: ['1'], pageFrom: 'known', searched: 'Svaha', searchNote: 'no-ads' })) && !/No ads match/.test(scanNote('Svaha USA', { cards: [], pageIds: [], searched: 'Svaha', searchNote: 'no-ads' })))
  const nobl = { cards: [], pageIds: [], searched: 'NOBL', searchNote: 'no-ads' }
  check('"No ads match" at a brand read with ads before: Meta may be holding back, never "no ads"', heldBack(nobl, 1324) && !heldBack(nobl, 0) && /^NOBL: Meta's search for "NOBL" said "No ads match", yet an earlier scan read 1,324 of its ads\. Meta may be holding results back from this browser for now\./.test(emptyScanLine('NOBL', nobl, 1324)))
  const silent = { cards: [], pageIds: [], searched: 'NOBL', pageWhy: 'no-advertiser-named-so' }
  check('no ads and no message at a brand read with ads before is held back too, with nothing to add in Settings', heldBack(silent, 1324) && !heldBack({ ...silent, error: 'stopped' }, 1324) && heldBack({ cards: [], pageIds: ['169796022879530'], pageFrom: 'known' }, 1324)
    && emptyScanLine('NOBL', silent, 1324) === "NOBL: Meta's Ad Library showed no ads for it and no message, yet an earlier scan read 1,324 of its ads. Meta may be holding results back from this browser for now. Nothing was saved, so it can be scanned again."
    && scanNote('NOBL', silent, 1324) === "Meta's advertiser suggestions came back empty too, which fits." && !/Settings|not found/.test(scanNote('NOBL', silent, 1324) + emptyScanLine('NOBL', silent, 1324)))
  const AWU = read('components/labs/TrybeAdWatch.tsx')
  check('slowly: a 20 to 40 second pause between brands, said on screen, and Stop still stops it', /const BRAND_GAP_MS = 20_000/.test(AWU) && /const wait = BRAND_GAP_MS \+ Math\.floor\(Math\.random\(\) \* BRAND_GAP_MS\)/.test(AWU) && /Date\.now\(\) < until && !stopRef\.current/.test(AWU) && /so Meta is not asked too fast/.test(AWU))
  check('the stop says what Meta showed', /Ad Watch stopped: Meta showed no ads for \$\{n\(heldInRow\)\} brands in a row that had ads before/.test(AWU) && /scanNote\(t\.name, res, readBefore\)/.test(AWU))
  check('nothing read: Meta\'s "No ads match", SCOUT\'s reason, or "Meta did not say why", never silence', emptyScanLine('Svaha USA', { cards: [], pageIds: [], searched: 'Svaha', searchNote: 'no-ads' }) === 'Svaha USA: Meta\'s search for "Svaha" said "No ads match", and no page of its was found. Nothing was saved, so it can be scanned again.'
    && emptyScanLine('Vincero', { cards: [], pageIds: [] }) === "Vincero: Meta's Ad Library showed no ads for it, and no message saying why. Nothing was saved, so it can be scanned again."
    && /^Movira: not read \(you pressed Stop\)\./.test(emptyScanLine('Movira', { cards: [], pageIds: [], error: 'stopped' })))
  check('SCOUT\'s reasons in words', scoutWhyWords('meta-blocked') === 'Meta stopped showing ads to this browser for now' && /another language \(fr-fr\)/.test(scoutWhyWords('not-english (fr-fr)')) && scoutWhyWords(null) === 'SCOUT did not say why')
  check('whether the IDs from TRYBE are right: unknown until an ad with the name shows one', idCheckLine({ onNameAds: 0, fromTrybe: 469, both: 0, fromAds: 0, trybeHow: 'id-start' })?.ok === false && idCheckLine({ onNameAds: 0, fromTrybe: 3, both: 0, fromAds: 0, trybeHow: 'link' }) === null)
  check('right, wrong, or none read: each said differently', idCheckLine({ onNameAds: 5, fromTrybe: 469, both: 5, fromAds: 0, trybeHow: 'id-start' })!.ok === true
    && /^None of the 5 Trybe IDs .* MVP uses the 5 IDs from your own ads instead\.$/.test(idCheckLine({ onNameAds: 5, fromTrybe: 469, both: 0, fromAds: 5, trybeHow: 'id-start' })!.text)
    && /^MVP read no video IDs from TRYBE, so it uses the 1 Trybe ID found/.test(idCheckLine({ onNameAds: 1, fromTrybe: 0, both: 0, fromAds: 1, trybeHow: null })!.text))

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
  // The brand's page id from the cards: the link under the brand's own name carries its number.
  const brandLink = { text: 'Kings Loot', href: 'https://www.facebook.com/1270039906485326/' }
  const pl = fakeLibrary(4, 30, { cardOf: (i) => adCard(i, i === 0 ? { pageLink: brandLink } : i === 1 ? { pageLink: { text: 'Gomin Planet', href: 'https://www.facebook.com/profile.php?id=61550000000001' } } : i === 2 ? { noDetails: true, header: 'Gomin Planet', partner: 'Kings Loot', pageLink: brandLink } : { noDetails: true, header: 'Kings Loot', pageLink: brandLink }) })
  const plr = await runReader(pl, { maxMs: 30000, idleStop: 3 })
  const links0 = plr.cards[0]?.pageLinks as Array<{ text: string; id: string | null }>
  check('each card\'s Facebook page links read, with their number and words', Array.isArray(links0) && links0.some((l) => l.id === '1270039906485326' && l.text === 'Kings Loot') && links0.some((l) => l.id === null), links0)
  check('a profile.php?id= link gives its number too', (plr.cards[1]?.pageLinks as Array<{ id: string | null }>).some((l) => l.id === '61550000000001'))
  check('"Paid partnership with Kings Loot" under the name reads as "Gomin Planet with Kings Loot"', plr.cards[2]?.header === 'Gomin Planet with Kings Loot' && kindOf(String(plr.cards[2]?.header), ['Gomin Planet']).kind === 'partnership-mine', plr.cards[2]?.header)
  check('with no "See ad details", the name above "Sponsored" is the header', plr.cards[3]?.header === 'Kings Loot', plr.cards[3]?.header)
  const pagesFromCards = bgFn<(cards: unknown[], name: string) => string[]>('function adWatchPagesFromCards(cards, name) {', 'adWatchPagesFromCards')
  check('the brand\'s page id from its cards, most cards first, never a creator\'s', JSON.stringify(pagesFromCards(plr.cards, 'Kings Loot')) === '["1270039906485326"]' && pagesFromCards(plr.cards, 'Gomin Planet').join() === '61550000000001' && pagesFromCards(plr.cards, 'NOBL').length === 0)
  check('"Taste Flavor Co." finds the page named "Taste Flavor"', pagesFromCards([{ pageLinks: [{ text: 'Taste Flavor', id: '111111' }] }], 'Taste Flavor Co.').join() === '111111')
  const words = bgFn<(n: string) => string>('function adWatchSearchWords(name) {', 'adWatchSearchWords')
  check('the words searched leave off "USA", "Co." and the like, but never empty a short name', words('Svaha USA') === 'Svaha' && words('Taste Flavor Co.') === 'Taste Flavor' && words('Acme, Inc.') === 'Acme' && words("Gamblin' Golf") === "Gamblin' Golf" && words('US') === 'US' && words('GO Co') === 'GO Co')
  const empty = await runReader(fakeLibrary(0, 30, { bodyText: 'No ads match your search criteria' }), { maxMs: 30000, idleStop: 3 })
  check('Meta\'s own "No ads match" is read as no ads, and ended', empty.noAds === true && empty.ended === true && empty.cards.length === 0)
  const late = fakeLibrary(6, 30, { bodyText: 'No ads match your search criteria', lateAfter: 3 })
  const lateRead = await runReader(late, { maxMs: 30000, idleStop: 14 })
  check('"No ads match" on the first looks, then cards: every card read, never called empty (NOBL)', lateRead.cards.length === 6 && !lateRead.noAds, { n: lateRead.cards.length, noAds: lateRead.noAds })
  const wall = await runReader(fakeLibrary(0, 30, { path: '/login/' }), { maxMs: 30000, idleStop: 3 })
  const tb = await runReader(fakeLibrary(0, 30, { bodyText: "You're Temporarily Blocked" }), { maxMs: 30000, idleStop: 3 })
  check('a sign-in wall or a block is said as blocked, never as no ads', wall.blocked === true && wall.ended === false && !wall.noAds && tb.blocked === true)
  const quiet = await runReader(fakeLibrary(0, 30, { bodyText: 'Ad Library' }), { maxMs: 30000, idleStop: 3 })
  check('a page that shows nothing and says nothing is neither', !quiet.noAds && !quiet.blocked && quiet.cards.length === 0)

  console.log('\nThe wiring')
  const R = read('app/api/ad-watch/route.ts')
  check('the route exports only its handlers and Next\'s settings', (R.match(/^export /gm) || []).length === 5 && /export async function GET/.test(R) && /export async function POST/.test(R))
  // OPEN (Seb, 2026-12-15: "open all latest features to free mvp trybe users and pro").
  const who = (f: 'ad_watch' | 'attribution_check' | 'trybe_edit' | 'trybe_app_send') => ['trial', 'creator', 'studio', 'pro', 'admin', 'amazon'].map((t) => canUseTrybePreview(f, t)).join()
  check('who it is open to: TRYBE MVP Free (and the legacy Creator and Studio), Plus on a free tier, Pro; not the Amazon plan; an admin only feature stays admin; an editing one is closed to everyone while video editing is off', who('ad_watch') === 'true,true,true,true,true,false' && who('attribution_check') === 'true,true,true,true,true,false' && who('trybe_app_send') === 'false,false,false,false,true,false' && who('trybe_edit') === (VIDEO_EDITING_OFF ? 'false,false,false,false,false,false' : 'false,false,false,false,true,false'), [who('ad_watch'), who('trybe_app_send'), who('trybe_edit')])
  check('open to Pro, TRYBE MVP Free and Plus, checked on the server', /canUseTrybePreview\('ad_watch', tier\)/.test(R) && /ad_watch: 'labs'/.test(read('lib/labs-preview.ts')) && /new Set<PreviewFeature>\(\['ad_watch', 'attribution_check'(, '[a-z_]+')*\]\)/.test(read('lib/labs-preview.ts')))
  check('once a day per brand on the server too', /AD_WATCH_GAP_MS - 10 \* 60_000/.test(R) && /status: 429/.test(R))
  check('nothing read is nothing saved, so it can be tried again', /if \(!cards\.length && !ended\.page\)/.test(R) && /Nothing was saved, so it can be scanned again/.test(R))
  check('stopped only from a complete scan', /if \(comp\.complete\) \{\s*const seenNow/.test(R))
  check('first seen is never overwritten by a later scan', !/first_seen_at:/.test(R.slice(R.indexOf("action === 'ingest'"))))
  check('the export is a file named for the day', /ad-watch-\$\{stamp\}\.xlsx/.test(R))
  const M = read('supabase/migrations/493_ad_watch.sql')
  check('migration 493: safe to run twice, Library ID as text, rows only through MVP', (M.match(/create table if not exists/g) || []).length === 4 && /library_id text not null/.test(M) && (M.match(/enable row level security/g) || []).length === 4 && !/create policy/.test(M))
  const F = read('lib/extension-frame.ts')
  check('MVP asks SCOUT for one brand, polls, and needs SCOUT 1.73.2', /MVP_AD_WATCH_START/.test(F) && /MVP_AD_WATCH_POLL', take: true/.test(F) && /scoutAtLeast\(status\.version, SCOUT_AD_WATCH_MIN_VERSION\)/.test(F))
  const RUN = fnSource('async function adWatchRun(brand) {')
  check('SCOUT stops when the MVP page stops asking', /Date\.now\(\) - job\.lastPollAt > AD_WATCH_ABANDONED_MS/.test(RUN) && /job\.error = 'mvp-page-closed'/.test(RUN))
  // ── THE DEEP DIVE (Seb, 2026-12-17: "we have not mastered the way MVP TRYBE
  // is able to determine if meta ads are running properly"): no false passes.
  console.log('\nNo false passes: a learned ID, a hidden link, a name with "with" in it')
  const ck = kindOf('Cooking with Kim with Kings Loot', ['Cooking with Kim'])
  check('a member named "Cooking with Kim" is matched whole', ck.kind === 'partnership-mine' && ck.creator === 'Cooking with Kim' && ck.advertiser === 'Kings Loot', ck)
  check('another creator named "X with Y" is still another creator', kindOf('Cooking with Kim with Kings Loot', ['Gomin Planet']).kind === 'partnership-other')
  check('the brand\'s own page named "Bath with Bubbles" is its page, not a partnership', kindOf('Bath with Bubbles', ['Gomin Planet'], 'Bath with Bubbles').kind === 'brand-only' && kindOf('Gomin Planet with Bath with Bubbles', ['Gomin Planet'], 'Bath with Bubbles').kind === 'partnership-mine')
  check('a link MVP cannot see into: none, a short link, a link page, a Trybe redirect', linkHidden(null) && linkHidden('geni.us') && linkHidden('www.bit.ly') && linkHidden('linktr.ee') && linkHidden('go.jointrybe.com') && !linkHidden('kingsloot.com') && !linkHidden('lusta.co') && !linkHidden('nobl.com'))
  check('the landing page loses the Trybe ID in any case, in the query or after the #',
    withoutTrybeId('https://nobl.com/air?TRYBE=7d04b275') === 'https://nobl.com/air'
    && withoutTrybeId('https://nobl.com/air#trybe=7d04b275') === 'https://nobl.com/air'
    && withoutTrybeId('https://nobl.com/air?x=1#a=2&Trybe=7d04b275') === 'https://nobl.com/air?x=1#a=2'
    && trybeIdIn(withoutTrybeId('https://nobl.com/air?Trybe=7d04b275&trybe=7d04b275') || '') === null)
  check('a short link is never opened from MVP: it may carry the ID out of sight', withoutTrybeId('https://geni.us/abc') === null && withoutTrybeId('https://go.jointrybe.com/x') === null)
  // TRYBE's IDs were guesses (id-start) and none matched: every ID on the name ads was learned.
  const lv: MyVideo[] = [
    { trybeId: '11112222', from: 'id-start', submissionId: 's1', brandId: 'kl', brandName: 'Kings Loot', product: 'Gold chest', thumbnail: null },
    { trybeId: 'aaaa1111', from: 'ad', submissionId: '', brandId: 'kl', brandName: 'Kings Loot', product: null, thumbnail: null },
  ]
  const lrows: AdRow[] = [
    row('11', { trybeVideoId: 'aaaa1111', landingUrl: 'https://kingsloot.com/a?trybe=aaaa1111' }),
    row('12', { kind: 'brand-only', header: 'Kings Loot', trybeVideoId: 'aaaa1111', landingUrl: 'https://kingsloot.com/b?trybe=aaaa1111' }),
    row('13', { trybeVideoId: null, landingUrl: null, landingDomain: null }),
    row('14', { trybeVideoId: null, landingUrl: 'https://geni.us/abc', landingDomain: 'geni.us' }),
    row('15', { trybeVideoId: null, landingUrl: 'https://kingsloot.com/plain', landingDomain: 'kingsloot.com' }),
  ]
  const lview = adWatchView(lrows, [brand('t:kl', 'Kings Loot', {})], lv, { memberNames: ['Gomin Planet'], now })
  const st = (id: string) => lview.ads.find((a) => a.libraryId === id)!.idState
  check('an ID seen only on ads with the member\'s name is "learned", never green "yours"', st('11') === 'learned' && st('12') === 'learned', lview.ads.map((a) => `${a.libraryId}:${a.idState}`))
  check('it still ties the brand\'s own page ad with that ID to the member', lview.ads.find((a) => a.libraryId === '12')!.rule === 'trybe-id')
  check('no link on the card, or a short link: not known, never "no Trybe ID"', st('13') === 'hidden' && st('14') === 'hidden' && st('15') === 'none')
  check('the totals keep confirmed, learned and not known apart', lview.totals.withMyId === 0 && lview.totals.learned === 2 && lview.totals.hidden === 2 && lview.totals.active === 5, lview.totals)
  const lalerts = lview.alerts.map((a) => `${a.kind}:${a.ids.join('+')}`)
  check('the red "no Trybe ID" alert only for the link MVP saw; the hidden two get their own', lalerts.includes('no-id:15') && lalerts.includes('hidden-link:13+14') && !lalerts.some((a) => a.startsWith('other-id')), lalerts)
  const hid = lview.alerts.find((a) => a.kind === 'hidden-link')!
  check('the hidden-link alert says why, and never to click the link', /no link on the card, or a short link/.test(hid.text) && /is not known/.test(hid.text) && /without clicking it/.test(hid.next))
  check('a brand-page ad on a learned ID is never said to carry "yours"', /not confirmed as yours/.test(lview.alerts.find((a) => a.kind === 'brand-page')!.next))
  const lnote = lview.brands[0].note
  check('the brand line counts each apart, in words', /1 of them has a link that does not carry your Trybe ID/.test(lnote) && /2 carry a Trybe ID MVP saw only on ads with your name, which TRYBE has not confirmed as yours/.test(lnote) && /MVP could not see the link of 2/.test(lnote) && lview.brands[0].learned === 2 && lview.brands[0].hidden === 2, lnote)
  // Where TRYBE gave the IDs from the links themselves, an unknown ID on a name ad is someone else's.
  const kv: MyVideo[] = [
    { trybeId: 'bbbb2222', from: 'link', submissionId: 's2', brandId: 'kl', brandName: 'Kings Loot', product: 'Gold chest', thumbnail: null },
    { trybeId: 'cccc3333', from: 'ad', submissionId: '', brandId: 'kl', brandName: 'Kings Loot', product: null, thumbnail: null },
  ]
  const kview = adWatchView([row('21', { trybeVideoId: 'bbbb2222' }), row('22', { trybeVideoId: 'cccc3333' }), row('23', { kind: 'brand-only', header: 'Kings Loot', trybeVideoId: 'cccc3333' })], [brand('t:kl', 'Kings Loot', {})], kv, { memberNames: ['Gomin Planet'], now })
  const kst = (id: string) => kview.ads.find((a) => a.libraryId === id)!
  check('TRYBE\'s link IDs: the ID is green "yours"', kst('21').idState === 'mine')
  check('TRYBE\'s link IDs known: another ID on an ad with your name is "another Trybe ID", and alerted', kst('22').idState === 'other' && kview.alerts.some((a) => a.kind === 'other-id' && a.ids.join() === '22' && /not among the videos TRYBE lists for you there/.test(a.text)))
  check('and a brand-page ad with that ID is not tied to the member', kst('23').rule === null && kview.unmatched.some((u) => u.trybeIds.includes('cccc3333')))
  check('no IDs from TRYBE at all: the ID check is amber, never green', idCheckLine({ onNameAds: 2, fromTrybe: 0, both: 0, fromAds: 2, trybeHow: null })!.ok === false)

  console.log('\nRound 2: the Trybe link IDs proven by ads with the member\'s name')
  // TRYBE gave no links, so MVP took the first 8 characters of each video id.
  // One ad with the member's name carries one of them: that proves the rule.
  const pv: MyVideo[] = [
    { trybeId: '3e1f00aa', from: 'id-start', submissionId: '3e1f00aa-0000-4000-8000-000000000001', brandId: 'kl', brandName: 'Kings Loot', product: 'Gold chest', thumbnail: null },
    { trybeId: '3e1f00bb', from: 'id-start', submissionId: '3e1f00bb-0000-4000-8000-000000000002', brandId: 'kl', brandName: 'Kings Loot', product: 'Silver chest', thumbnail: null },
    { trybeId: '9d9d0001', from: 'ad', submissionId: '', brandId: 'kl', brandName: 'Kings Loot', product: null, thumbnail: null },
  ]
  const prows = [row('31', { trybeVideoId: '3e1f00aa' }), row('32', { trybeVideoId: '9d9d0001' }), row('33', { kind: 'brand-only', header: 'Kings Loot', trybeVideoId: '3e1f00bb' })]
  const pview = adWatchView(prows, [brand('t:kl', 'Kings Loot', {})], pv, { memberNames: ['Gomin Planet'], now })
  const pst = (id: string) => pview.ads.find((a) => a.libraryId === id)!
  check('an ad at the brand on the start of one of your TRYBE video ids proves it, with your name or on the brand\'s own page: "yours"', pview.idCheck.provenBy === 'yours' && pview.idCheck.proven === true && pview.idCheck.startMatches === 2, pview.idCheck)
  const bview = adWatchView([row('35', { kind: 'brand-only', header: 'Kings Loot', trybeVideoId: '3e1f00bb' })], [brand('t:kl', 'Kings Loot', {})], pv, { memberNames: ['Gomin Planet'], now })
  check('the brand\'s own page ad alone proves it too', bview.idCheck.provenBy === 'yours' && bview.idCheck.startMatches === 1 && /^Your Trybe link IDs are proven\. A Trybe ID on an ad at one of your brands is the first 8 characters/.test(idCheckLine(bview.idCheck)!.text), bview.idCheck)
  check('the same ID at another brand proves nothing', adWatchView([row('36', { brandKey: 't:nb', brandName: 'NOBL', kind: 'brand-only', header: 'NOBL', trybeVideoId: '3e1f00bb' })], [brand('t:kl', 'Kings Loot', {}), brand('t:nb', 'NOBL', {})], pv, { memberNames: ['Gomin Planet'], now }).idCheck.provenBy === null)
  check('proven: that ad is green, and the brand page ad on your other video is green too', pst('31').idState === 'mine' && pst('33').idState === 'mine' && pst('33').rule === 'trybe-id')
  check('proven: an ID on an ad with your name that is none of your videos there is "another Trybe ID", in red', pst('32').idState === 'other' && pview.alerts.some((a) => a.kind === 'other-id' && a.ids.join() === '32'), pview.alerts.map((a) => a.kind))
  const pline = idCheckLine(pview.idCheck)!
  check('and the line says it is proven, with the counts', pline.ok && /^Your Trybe link IDs are proven\. 2 Trybe IDs on ads at your brands are the first 8 characters of one of your TRYBE video ids there/.test(pline.text) && /the 2 video IDs read from your TRYBE are the IDs your links carry\.$/.test(pline.text), pline.text)
  // The same, but TRYBE's list of the member's Kings Loot videos may leave some out.
  const cview = adWatchView(prows, [brand('t:kl', 'Kings Loot', {})], pv, { memberNames: ['Gomin Planet'], now, cutBrands: ['Kings Loot'] })
  const cst = (id: string) => cview.ads.find((a) => a.libraryId === id)!
  check('a brand whose list may leave videos out: an unknown ID stays amber, never red', cst('32').idState === 'learned' && !cview.alerts.some((a) => a.kind === 'other-id'), cview.alerts.map((a) => a.kind))
  check('and the line says where', /At 1 brand, TRYBE's list of your videos may leave some out, so an unknown ID there stays amber\./.test(idCheckLine(cview.idCheck)!.text))
  check('a brand-page ad with an unknown ID at a cut brand is not called someone else\'s', adWatchView([row('34', { kind: 'brand-only', header: 'Kings Loot', trybeVideoId: '77777777' })], [brand('t:kl', 'Kings Loot', {})], pv, { memberNames: [], now, cutBrands: ['Kings Loot'] }).ads[0].idState === 'unknown')
  // No ad with the member's name yet, but two other members' ads proved the rule.
  const sv = pv.filter((v) => v.from === 'id-start')
  const sview = adWatchView([row('41', { kind: 'brand-only', header: 'Kings Loot', trybeVideoId: '12345678' })], [brand('t:kl', 'Kings Loot', {})], sv, { memberNames: ['Gomin Planet'], now, ruleProven: true })
  check('proven by other members\' ads: the IDs count for a member with no ad of their own yet, and another ID on the brand\'s page is someone else\'s', sview.idCheck.provenBy === 'trybe' && sview.ads[0].idState === 'other', sview.idCheck)
  check('not proven: another ID on the brand\'s page is one MVP cannot tie to you yet, never someone else\'s', adWatchView([row('42', { kind: 'brand-only', header: 'Kings Loot', trybeVideoId: '12345678' })], [brand('t:kl', 'Kings Loot', {})], sv, { memberNames: ['Gomin Planet'], now }).ads[0].idState === 'unknown')
  check('and said as proven from ads that show creators\' names, naming no one', /^TRYBE makes each video's link from the first 8 characters of its TRYBE video id\. MVP proved it from ads that show creators' names, so the 2 video IDs/.test(idCheckLine(sview.idCheck)!.text) && idCheckLine(sview.idCheck)!.ok)
  check('not proven anywhere yet: the guess is still said as a guess', adWatchView([], [brand('t:kl', 'Kings Loot', {})], sv, { memberNames: ['Gomin Planet'], now }).idCheck.provenBy === null
    && /only as the start of each TRYBE video id, which may not be the ID in your ad links/.test(idCheckLine(adWatchView([], [brand('t:kl', 'Kings Loot', {})], sv, { memberNames: ['Gomin Planet'], now }).idCheck)!.text))
  // The member's own ads say otherwise: never shown as proven for them.
  const xview = adWatchView([row('51', { trybeVideoId: '9d9d0001' })], [brand('t:kl', 'Kings Loot', {})], pv, { memberNames: ['Gomin Planet'], now, ruleProven: true })
  check('other members proved it, but your own ads at a brand read whole say otherwise: not proven for you, and said', xview.idCheck.provenBy === null && xview.idCheck.contradiction === true && xview.ads[0].idState === 'learned', xview.idCheck)
  check('said as amber, with what to check', idCheckLine(xview.idCheck)!.ok === false && /a Trybe ID on ads with your name, at brands whose list of your videos MVP read whole, is none of your videos there\. So MVP does not count your IDs as proven yet/.test(idCheckLine(xview.idCheck)!.text), idCheckLine(xview.idCheck)!.text)
  check('the rule holds for everyone only once two members\' ads proved it', !linkRuleProven(0) && !linkRuleProven(1) && linkRuleProven(2))

  console.log('\nRound 2: the Trybe link read from the video\'s own page on TRYBE')
  check('the start of a TRYBE video id', idStartOf('3E1F00AA-0000-4000-8000-000000000001') === '3e1f00aa' && idStartOf('3e1f00aa0000') === '3e1f00aa' && idStartOf('s1') === null && idStartOf(null) === null)
  const sub = (k: string) => `${k}-0000-4000-8000-000000000001`
  // The page showed the link, and its ID is the start of the video id (the link row replaced the id start row).
  const gv: MyVideo[] = [
    { trybeId: '3e1f00aa', from: 'link', submissionId: sub('3e1f00aa'), brandId: 'kl', brandName: 'Kings Loot', product: 'Gold chest', thumbnail: null },
    { trybeId: '3e1f00bb', from: 'id-start', submissionId: sub('3e1f00bb'), brandId: 'kl', brandName: 'Kings Loot', product: 'Silver chest', thumbnail: null },
  ]
  const gview = adWatchView([row('61', { kind: 'brand-only', header: 'Kings Loot', trybeVideoId: '3e1f00bb' }), row('62', { kind: 'brand-only', header: 'Kings Loot', trybeVideoId: '12345678' })], [brand('t:kl', 'Kings Loot', {})], gv, { memberNames: ['Gomin Planet'], now })
  check('TRYBE\'s own page proves it: every video ID counts, the brand is firm, another ID is someone else\'s', gview.idCheck.provenBy === 'page' && gview.ads[0].idState === 'mine' && gview.ads[1].idState === 'other', gview.idCheck)
  check('and the line says how it was proven', /^Your Trybe link IDs are proven\. TRYBE's own page for 1 video shows its Trybe link, and its ID is the first 8 characters of the video's TRYBE id/.test(idCheckLine(gview.idCheck)!.text) && idCheckLine(gview.idCheck)!.ok)
  check('TRYBE\'s page beats other members\' ads and the member\'s own', adWatchView([], [brand('t:kl', 'Kings Loot', {})], gv, { memberNames: [], now, ruleProven: true }).idCheck.provenBy === 'page')
  // The page showed a link whose ID is NOT the start of the video id.
  const wv: MyVideo[] = [
    { trybeId: '3e1f00aa', from: 'id-start', submissionId: sub('3e1f00aa'), brandId: 'kl', brandName: 'Kings Loot', product: 'Gold chest', thumbnail: null },
    { trybeId: 'c0ffee11', from: 'link', submissionId: sub('3e1f00aa'), brandId: 'kl', brandName: 'Kings Loot', product: 'Gold chest', thumbnail: null },
    { trybeId: '3e1f00bb', from: 'id-start', submissionId: sub('3e1f00bb'), brandId: 'kl', brandName: 'Kings Loot', product: 'Silver chest', thumbnail: null },
  ]
  const wview = adWatchView([row('71', { kind: 'brand-only', header: 'Kings Loot', trybeVideoId: '3e1f00bb' }), row('72', { kind: 'brand-only', header: 'Kings Loot', trybeVideoId: 'c0ffee11' })], [brand('t:kl', 'Kings Loot', {})], wv, { memberNames: ['Gomin Planet'], now, ruleProven: true })
  check('the page says the start of the video id is not the link: those IDs stop counting as yours, the link does', wview.idCheck.ruleWrong === true && wview.idCheck.provenBy === null && wview.ads[0].idState === 'unknown' && wview.ads[1].idState === 'mine' && wview.totals.myVideoIds === 1, { idc: wview.idCheck, ads: wview.ads.map((a) => a.idState) })
  check('and it is said, in amber', idCheckLine(wview.idCheck)!.ok === false && /so the start of each video id is not your link ID\. MVP uses only the 1 link IDs read from TRYBE/.test(idCheckLine(wview.idCheck)!.text), idCheckLine(wview.idCheck)!.text)
  check('a brand where only some videos have their link read is not firm: an unknown ID there is never called someone else\'s', wview.ads[0].idState !== 'other')
  const mv: MyVideo[] = [gv[0], { trybeId: 'c0ffee22', from: 'link', submissionId: sub('3e1f00bb'), brandId: 'kl', brandName: 'Kings Loot', product: null, thumbnail: null }]
  const mline = idCheckLine(adWatchView([], [brand('t:kl', 'Kings Loot', {})], mv, { memberNames: [], now }).idCheck)!
  check('pages that disagree: neither proven nor wrong, said as a guess', /^TRYBE's own pages disagree: for 1 video the link's ID is the start of the video's TRYBE id, for 1 video it is not\./.test(mline.text) && !mline.ok, mline.text)
  check('the Paid link check says what the pages showed: no link, the start of the id, not the start, or both',
    pageLinkLine({ read: 0, links: 0, agree: 0 }) === null
    && /^TRYBE's own page for the 96 videos read carries no Trybe link MVP can find/.test(pageLinkLine({ read: 96, links: 0, agree: 0 })!.text)
    && pageLinkLine({ read: 96, links: 96, agree: 96 })!.ok && /counts your video IDs as proven/.test(pageLinkLine({ read: 96, links: 96, agree: 96 })!.text)
    && !pageLinkLine({ read: 5, links: 5, agree: 0 })!.ok && /not the start of the video's TRYBE id/.test(pageLinkLine({ read: 5, links: 5, agree: 0 })!.text)
    && /disagree: for 2 videos .* for 3 videos it is not/.test(pageLinkLine({ read: 5, links: 5, agree: 2 })!.text))
  const many: MyVideo[] = Array.from({ length: 120 }, (_, i) => ({ trybeId: (0x10000000 + i).toString(16), from: 'id-start' as const, submissionId: `s${i}`, brandId: 'kl', brandName: 'Kings Loot', product: null, thumbnail: null }))
  check('a brand with 100 or more videos is cut until a read saw its list end', cutBrandsOf(many, [{ name: 'Kings Loot', videosComplete: null }]).join() === 'Kings Loot' && cutBrandsOf(many, [{ name: 'Kings Loot', videosComplete: true }]).length === 0 && cutBrandsOf(many.slice(0, 99), []).length === 0)
  check('IDs learned from ads never count toward a full list', cutBrandsOf(many.map((v) => ({ ...v, from: 'ad' as const })), []).length === 0)

  const READER = fnSource('async function adWatchReadInPage(o) {')
  check('SCOUT asks for Facebook access, and never signs in, types or reads cookies', /askFacebookAccess\(\)/.test(RUN) && !/login|cookies|password/i.test(RUN) && !/chrome\.cookies|password|\.submit\(|\.value\s*=[^=]|location\.(href|assign|replace)\s*[=(]/i.test(READER))
  check('a sign-in wall only ends the scan, said as meta-blocked; "No ads match" only after the whole wait', /if \(state === 'blocked'\) return \{ cards, ended: false, blocked: true/.test(READER) && /if \(!seenAll && st\.idle >= idleStop\) \{/.test(READER) && READER.indexOf("state === 'no-ads'") > READER.indexOf('while (Date.now() < until') && /if \(r\.blocked\) \{ job\.error = 'meta-blocked'; break \}/.test(RUN) && /job\.error === 'meta-blocked'/.test(RUN))
  check('a known page first, then the search; else the search first, then the page found from its cards', /job\.pageFrom = 'known'\s*await readPages\(wantPages\)\s*await readSearch\(\)/.test(RUN) && RUN.indexOf('await readSearch()\n      let pages = adWatchPagesFromCards') > 0 && /had\.via = 'both'/.test(RUN))
  check('Meta\'s suggestions only when the cards gave no page', /if \(!pages\.length && !stop\(\) && brand && brand\.findPage\)/.test(RUN))
  check('one scan at a time: another brand is told to wait, never handed this one\'s ads', /SCOUT is still reading ' \+ _adWatchJob\.name/.test(BG))
  check('SCOUT closes its tab when done', /if \(tab\) \{ try \{ await chrome\.tabs\.remove\(tab\.id\) \}/.test(RUN))
  const UI = read('components/labs/TrybeAdWatch.tsx')
  check('the page opens landing pages without the Trybe ID', /href=\{withoutTrybeId\(a\.landingUrl\)!\}/.test(UI) && !/href=\{a\.landingUrl\}/.test(UI))
  check('the page says how many of the member\'s Trybe video IDs MVP knows, and how', /Your Trybe video IDs known/.test(UI) && /from the first 8 characters of each TRYBE video id\. TRYBE sent no link itself/.test(UI))
  check('a failed read and a failed save say so on screen', /emptyScanLine\(t\.name, res, readBefore\)/.test(UI) && /but MVP did not save them: \$\{saved\.error\}\. It was not counted as scanned/.test(UI))
  check('a scan goes slim and gzipped, and is tried again only when the connection drops', /slimCards\(res\.cards/.test(UI) && /new CompressionStream\('gzip'\)/.test(UI) && /'X-Body-Encoding'\] = 'gzip'/.test(UI) && /if \(r\.ok\) return \{ ok: true[^\n]*\n\s*return \{ ok: false/.test(UI) && /AbortSignal\.timeout\(90_000\)/.test(UI))
  check('the server opens a gzipped scan, with a ceiling', /x-body-encoding'\) === 'gzip'/.test(R) && /maxOutputLength: 40 \* 1024 \* 1024/.test(R) && /const body = await readBody\(request\)/.test(R))
  check('IDs learned from the member\'s own ads are kept as from an ad, never over one already known', /id_from: 'ad'/.test(R) && /onConflict: 'user_id,trybe_id', ignoreDuplicates: true/.test(R) && /for \(const id of cls\.learnedIds\) myIds\.add\(id\)/.test(R))
  check('two brands in a row held back by Meta end the scan', /if \(heldInRow >= 2\) \{ say\(/.test(UI) && /emptyScanLine\(t\.name, res, readBefore\)/.test(UI))
  check('a Meta block stops the whole scan, and keeps what was read before it', /if \(!res\.cards\.length && blocked\) \{[^\n]*break \}/.test(UI) && /if \(blocked\) \{ say\(blockedLine, 'bad'\); break \}/.test(UI))
  check('the page shows a learned ID and a hidden link in amber, and the red line counts only links seen without the ID', /a\.idState === 'learned' \? <span style=\{\{ color: AMBER \}\}/.test(UI) && /a\.idState === 'hidden' \? <span style=\{\{ color: AMBER \}\}/.test(UI) && /noIdAds\(v\) > 0 &&/.test(UI) && /v\.totals\.active - v\.totals\.withMyId - v\.totals\.learned - v\.totals\.pictured - v\.totals\.hidden/.test(UI) && !/v\.totals\.active > v\.totals\.withMyId &&/.test(UI))
  check('the page says the read is the United States only', /for the United States only/.test(UI))
  check('a short link is shown, never linked', /a\.landingUrl \? <span title="A short link is never opened from MVP/.test(UI))
  check('whether the IDs read from TRYBE are right is said on the page', /idCheckLine\(v\.idCheck\)/.test(UI) && /so the ads with your name check whether these are the IDs in your links/.test(UI))
  check('round 2: every page of a brand\'s videos is read, and a list that may leave some out is said', /submissions\?page=\$\{page\}&limit=\$\{TRYBE_PAGE\}&period=all/.test(UI) && /pageStep\(rows\.length, fresh, page\)/.test(UI) && /so a Trybe ID MVP does not know there stays amber, never red/.test(UI) && /\.\.\.\(i === 0 \? \{ lists \} : \{\}\)/.test(UI))
  check('round 2: the field names TRYBE sent are said when no link was found, never their values', /TRYBE sends these fields for each video, and none held a Trybe link: \$\{found\.shape\}/.test(UI) && /found\.shape = submissionShape\(r\.json\)/.test(UI))
  check('round 2: the server keeps each brand\'s list, one row a brand, and a missing column never breaks the read', /videos_complete: l\.complete === true/.test(R) && /new Map\(listRows\.map\(\(r\) => \[r\.brand_key, r\]\)\)/.test(R) && /if \(missingListCols\(r\.error\)\) return allRows<BrandDb>\(db, 'ad_watch_brands', BRAND_COLS, userId\)/.test(R))
  check('round 2: the shared proof holds a hash of the account and the rule, nothing else, and needs two members', /adwatch:link-proof:\$\{createHash\('sha256'\)/.test(R) && /value: \{ rule: 'id-start', proven: true \}/.test(R) && /ruleProven: linkRuleProven\(await linkProofs\(db\)\)/.test(R) && /if \(view\.idCheck\.provenBy === 'yours' \|\| view\.idCheck\.provenBy === 'page' \|\| view\.idCheck\.provenBy === 'picture'\) await keepLinkProof\(db, ownerId\)/.test(R))
  check('round 2: a link read from TRYBE is never replaced by the next scan\'s id start', /const rank = \{ link: 0, 'short-id': 1, picture: 2, 'id-start': 3, ad: 4 \}/.test(R) && /filter\(\(r\) => \(keptRank\.get\(r\.trybe_id\) \?\? 9\) >= rank\[r\.id_from\]/.test(R))
  check('round 2: links from the Paid link check are kept by Ad Watch as links', /onLinks=\{\(links\) => void keepPageLinks\(links\)\}/.test(UI) && /videos: links\.map\(\(l\) => \(\{ \.\.\.l, from: 'link' \}\)\)/.test(UI))
  const M495 = read('supabase/migrations/495_ad_watch_lists.sql')
  check('migration 495 adds the list columns, safe to run twice', /add column if not exists videos_listed integer/.test(M495) && /add column if not exists videos_complete boolean/.test(M495) && /add column if not exists videos_read_at timestamptz/.test(M495) && /Safe to run twice/.test(M495))
  check('no ad tied to you says why: nothing read, or nothing read was yours, never just zeros',
    /^No ad found yet, because no scan has read any ads yet \(50 brands watched\)\./.test(nothingFoundLine({ watched: 50, read: 0, brandsRead: 0, names: ['Gomin Planet'] }))
    && nothingFoundLine({ watched: 50, read: 6994, brandsRead: 12, names: ['Gomin Planet'] }) === 'None of the 6,994 ads read at 12 brands is tied to you yet. An ad is tied to you when it says "Gomin Planet with" the brand, or when its link carries one of your Trybe IDs.'
    && /No Meta name is set in Settings/.test(nothingFoundLine({ watched: 3, read: 10, brandsRead: 1, names: [] }))
    && /^No brand scanned yet\./.test(nothingFoundLine({ watched: 0, read: 0, brandsRead: 0, names: [] }))
    && /nothingFoundLine\(\{ watched: state\?\.brands\.length \?\? 0, read: readAll, brandsRead/.test(UI) && /label="Ads read"/.test(UI) && /label="Brands running your videos"/.test(UI))
  check('the likeliest brands are read first: TRYBE\'s live ads, a known Meta page, then the most videos approved', /\.filter\(\(t\) => t\.due\)\.sort\(\(a, b\) => first\(b\) - first\(a\)\)/.test(UI)
    && /\(t\.pageIds\.length > 0 \? 1 : 0\)/.test(UI) && /\|\| \(b\.approved \?\? 0\) - \(a\.approved \?\? 0\)/.test(UI))
  check('the page never sends a message for the member', !/requestTrybeApi\('POST'/.test(UI) && !/MVP_MESSAGE_BRAND|requestMessageBrand/.test(UI))
  const O = read('components/labs/TrybeOutreach.tsx')
  const N = read('components/labs/TrybeNav.tsx')
  check('a Track page where it is open: Pro, TRYBE MVP Free and Plus', /\{ id: 'adwatch', label: 'Ad Watch'[^\n]*group: 'track'/.test(O) && /if \(t === 'adwatch' && !adWatch\) return/.test(O) && /\{tab === 'adwatch' && adWatch && <TrybeAdWatch( attribution=\{attribution\})? \/>\}/.test(O)
    && /\(adWatch \|\| !it\.tabs\.includes\('adwatch'\)\)/.test(N) && /adWatch=\{canUseTrybePreview\('ad_watch', tier\)\}/.test(read('app/(dashboard)/trybe/page.tsx')) && /adWatch=\{previewOpenToPro\('ad_watch'\)\}/.test(read('app/(dashboard)/trybe/page.tsx')))

  console.log('\nEach brand\'s Meta page found by MVP, not typed in by the member')
  const fb = (id: string) => `https://www.facebook.com/${id}/`
  const own = (id: string, header: string, link: string, page: string | null) => card(id, header, link, 'search', { pageHref: page ? fb(page) : null })
  const KL = '1270039906485326', NOBL = '169796022879530'
  check('a page number from an advertiser link, none from a name link', pageIdOfHref(fb(KL)) === KL && pageIdOfHref(`https://www.facebook.com/profile.php?id=${NOBL}`) === NOBL && pageIdOfHref('https://www.facebook.com/kingsloot/') === null)
  check('a website as its store', siteHost('https://www.NOBLtravel.com/shop') === 'nobltravel.com' && siteHost('kingsloot.com') === 'kingsloot.com' && siteHost('') === null)
  check('a page name is the brand\'s when it carries it', pageNameIsBrand('NOBL Travel', 'NOBL') && pageNameIsBrand('Kings Loot', 'kings loot') && !pageNameIsBrand('His Gift Guide', 'Kings Loot') && !pageNameIsBrand('Ca', 'Car'))
  const klFound = pageFromAds([
    own('k1', 'Kings Loot', 'https://kingsloot.com/products/chest', KL), own('k2', 'Kings Loot', 'https://kingsloot.com/', KL),
    own('k3', 'Gomin Planet with Kings Loot', 'https://kingsloot.com/?trybe=4bcfda18', KL),
  ], { name: 'Kings Loot', site: 'https://kingsloot.com', memberNames: ['Gomin Planet'] })
  check('Kings Loot: its plain ads carry its name and its page number, so its page is found and shared', klFound?.id === KL && klFound.why === 'name' && klFound.ads === 2, klFound)
  const noblFound = pageFromAds([own('n1', 'NOBL Travel', 'https://nobltravel.com/bag', NOBL), own('n2', 'Some Reseller', 'https://nobltravel.com/', '555555555')], { name: 'NOBL', site: 'nobltravel.com', memberNames: [] })
  check('NOBL: "NOBL Travel" sending people to nobltravel.com (its Trybe website) is NOBL\'s page', noblFound?.id === NOBL && noblFound.why === 'name', noblFound)
  const siteOnly = pageFromAds([own('g1', 'His Gift Guide', 'https://kingsloot.com/a', '777777777'), own('g2', 'His Gift Guide', 'https://www.kingsloot.com/b', '777777777')], { name: 'Kings Loot', site: 'kingsloot.com', memberNames: [] })
  check('a page whose ads only send people to the brand\'s website is read for the member, never shared as the brand\'s', siteOnly?.id === '777777777' && siteOnly.why === 'site', siteOnly)
  const named = pageFromAds([own('a1', 'Kings Loot', 'https://kingsloot.com/', KL), own('a2', 'Kings Loot', 'https://kingsloot.com/', KL), ...[1, 2, 3, 4].map((i) => own(`h${i}`, 'His Gift Guide', 'https://kingsloot.com/', '777777777'))], { name: 'Kings Loot', site: 'kingsloot.com', memberNames: [] })
  check('the page with the brand\'s name wins over one with more ads', named?.id === KL, named)
  check('never from one ad by name alone, a partnership, the member\'s own page or a link without a number',
    pageFromAds([own('x1', 'Kings Loot', 'https://elsewhere.com/', KL)], { name: 'Kings Loot', site: 'kingsloot.com', memberNames: [] }) === null
    && pageFromAds([own('x2', 'Gomin Planet with Kings Loot', 'https://kingsloot.com/', KL), own('x3', 'Gomin Planet with Kings Loot', 'https://kingsloot.com/', KL)], { name: 'Kings Loot', site: 'kingsloot.com', memberNames: ['Gomin Planet'] }) === null
    && pageFromAds([own('x4', 'Gomin Planet', 'https://kingsloot.com/', '888888888'), own('x5', 'GominPlanet', 'https://kingsloot.com/', '888888888')], { name: 'Kings Loot', site: 'kingsloot.com', memberNames: ['Gomin Planet'] }) === null
    && pageFromAds([own('x6', 'Kings Loot', 'https://kingsloot.com/', null), own('x7', 'Kings Loot', 'https://kingsloot.com/', null)], { name: 'Kings Loot', site: 'kingsloot.com', memberNames: [] }) === null)
  const fl = pageFoundLine('NOBL', noblFound, true)
  check('the scan says the page was found, how, and that every member gets it', /^Found NOBL's Meta page "NOBL Travel" \(169796022879530\) from its ads: 1 of its ads carries its name\. The next scan reads that page directly, for every member who works with it\.$/.test(fl) && pageFoundLine('NOBL', null, false) === '' && !/[–—]/.test(fl), fl)
  const AR = read('app/api/ad-watch/route.ts')
  check('a page found once is kept for every member, and a known page is never replaced', /if \(data\?\.value\?\.id\) return false/.test(AR) && /key: `metapage:\$\{brandId\}`|const key = `metapage:\$\{brandId\}`/.test(AR) && /found\?\.why === 'name' \? \{ id: found\.id, name: found\.name \} : null/.test(AR))
  check('only a page SCOUT found itself and read, carrying the brand\'s name, is shared', /\(pageFrom === 'cards' \|\| pageFrom === 'suggestion'\) && cls\.counts\.byPage > 0 && pageNameIsBrand\(pageName, name\)/.test(AR) && /pageFrom: res\.pageFrom \?\? null/.test(read('components/labs/TrybeAdWatch.tsx')))
  check('Settings say pages need not be added, and show the one MVP found', /You do not need to add pages\./.test(read('components/labs/TrybeAdWatch.tsx')) && /found by MVP, read at the next scan/.test(read('components/labs/TrybeAdWatch.tsx')) && /foundPageId:/.test(AR))
  const MF = JSON.parse(read('extension/manifest.json'))
  check('SCOUT 1.74.0: manifest, the app and the news agree; Ad Watch still needs 1.73.2, pictures need 1.74.0', MF.version === SCOUT_LATEST_VERSION && SCOUT_RELEASES[0].version === SCOUT_LATEST_VERSION && SCOUT_AD_WATCH_MIN_VERSION === '1.73.2' && !!SCOUT_RELEASES.find((r) => r.version === '1.74.0')?.notes.some((n) => n.gate === 'ad_watch'), MF.version)
  const STORE = read('extension/CHROME-WEB-STORE.md')
  check('the store notes say what 1.74.0, 1.73.2, 1.73.1 and 1.73.0 read, and that it never signs in', /(Latest release|Previous): \*\*1\.74\.0\*\*/.test(STORE) && /Previous: \*\*1\.73\.2\*\*/.test(STORE) && /Previous: \*\*1\.73\.1\*\*/.test(STORE) && /\*\*1\.73\.0\*\*: Ad Watch/.test(STORE) && /never signs in to Facebook/.test(STORE))

  if (failed) { console.log(`\n❌ ad-watch: ${failed} failed`); process.exit(1) }
  console.log('\n✅ ad-watch: SCOUT reads the Ad Library brand by brand, only the member\'s ads are kept, a scan that did not finish says so, and Library IDs stay exact')
}

main().catch((e) => { console.error(e); process.exit(1) })
