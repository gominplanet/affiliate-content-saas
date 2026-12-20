// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// AD WATCH (Seb, 2026-12-14, from the manual audit of Gomin Planet's ads in
// Meta's Ad Library): every Meta ad that runs one of a member's TRYBE videos,
// whether its link carries their Trybe video ID, and what looks wrong.
//
// HOW IT IS READ. Meta's Ad Library cannot be searched by creator: a search
// for "Gomin Planet" finds nothing, though 152 ads carry that name. So SCOUT
// reads it brand by brand, in the member's own browser, when the member
// presses Scan (each brand at most once a day): every card on the brand's
// advertiser page, then a search for the brand's name, merged by Library ID.
// The page finds ads a name search misses (Kings Loot: 76 against 49), and
// the search finds a few the page drops (NOBL's 2453068615500680).
//
// WHICH ADS ARE THE MEMBER'S, and how it is known (stored with each ad):
//   1. trybe-id: the link's trybe= ID is one of the member's Trybe video IDs.
//      This also finds ads a brand runs from its own page under its own name.
//   2. header: the card says "<one of the member's Meta names> with <Brand>".
// Nothing else is called "yours". Other creators' ads are only counted, for
// the brand's tracking score; their names, words and pictures are not kept.
//
// Pure, so it is tested (scripts/test-ad-watch.ts).

import { PICTURE_RULE_MIN, cleanPicHash, type PicAd, type PicVideo } from './ad-picture'

/** A brand is read again no sooner than this (the spec: slow, once a day). */
export const AD_WATCH_GAP_MS = 24 * 3600_000
/** Under this share of creators' ads carrying a Trybe ID, a brand is flagged. */
export const LOW_TRACKING = 0.5
/** Fewer creators' ads than this say too little to score a brand. */
export const TRACKING_MIN_ADS = 10
/** A scan that read less than this share of what Meta said it had is not
 *  complete, so ads missing from it are not called stopped. */
export const COMPLETE_SHARE = 0.9

const LIBRARY_ID = /^\d{10,20}$/
const TRYBE_ID = /^[0-9a-f]{8}$/

export type AdKind = 'partnership-mine' | 'partnership-other' | 'brand-only'
export type MatchRule = 'trybe-id' | 'header'
export type FoundBy = 'page' | 'search' | 'both'

/** One ad card as SCOUT read it (extension/background.js adWatchReadInPage). */
export interface AdCardIn {
  /** Meta's Library ID. A string always: 15 to 17 digits do not fit a number. */
  id: string
  header: string | null
  started: string | null
  links: string[]
  text: string | null
  cta: string | null
  media: string | null
  /** "N ads use this creative": Meta shows N ads as this one card. */
  grouped: number | null
  via: FoundBy
  /** The advertiser's Facebook link on the card, when there is one. */
  pageHref: string | null
}

const s = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null
  const t = v.replace(/\s+/g, ' ').trim()
  return t ? t.slice(0, max) : null
}

/** A card from SCOUT, checked: no Library ID, no card. */
export function cleanCard(raw: unknown): AdCardIn | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const id = typeof r.id === 'number' ? '' : String(r.id ?? '').trim()
  if (!LIBRARY_ID.test(id)) return null
  const links = Array.isArray(r.links) ? r.links.filter((x): x is string => typeof x === 'string' && /^https?:\/\//i.test(x)).map((x) => x.slice(0, 2000)).slice(0, 6) : []
  const grouped = typeof r.grouped === 'number' && Number.isFinite(r.grouped) && r.grouped > 1 ? Math.min(10_000, Math.round(r.grouped)) : null
  const via: FoundBy = r.via === 'search' || r.via === 'both' ? r.via : 'page'
  const media = typeof r.media === 'string' && /^https:\/\//.test(r.media) ? r.media.slice(0, 1500) : null
  const pageHref = typeof r.pageHref === 'string' && /^https:\/\/([a-z]+\.)?facebook\.com\//i.test(r.pageHref) ? r.pageHref.slice(0, 300) : null
  return { id, header: s(r.header, 200), started: s(r.started, 40), links, text: s(r.text, 300), cta: s(r.cta, 40), media, grouped, via, pageHref }
}

/** The Trybe video ID a link carries (trybe=4bcfda18), or null. */
export function trybeIdIn(url: string | null | undefined): string | null {
  if (!url) return null
  let u = String(url)
  // A link Meta wrapped (l.facebook.com/l.php?u=...) carries the real one inside.
  for (let i = 0; i < 2; i++) {
    const inner = /[?&]u=([^&]+)/.exec(u)
    if (!inner || !/l\.facebook\.com|l\.instagram\.com/i.test(u)) break
    try { u = decodeURIComponent(inner[1]) } catch { break }
  }
  const m = /[?&#]trybe=([0-9a-f]{8})(?![0-9a-z])/i.exec(u)
  return m ? m[1].toLowerCase() : null
}

const SOCIAL = /(^|\.)(facebook|fb|instagram|messenger|whatsapp|meta)\.(com|me)$/i

/** A link as the page it leads to: Meta's wrapper (l.facebook.com) opened,
 *  and null for Facebook's, Instagram's and Meta's own pages. */
function outsideLink(l: string): { real: string; host: string } | null {
  let real = l
  const inner = /l\.facebook\.com\/l\.php\?[^#]*?\bu=([^&]+)/i.exec(l)
  if (inner) { try { real = decodeURIComponent(inner[1]) } catch { /* as it is */ } }
  let host = ''
  try { host = new URL(real).hostname.toLowerCase() } catch { return null }
  if (!host || SOCIAL.test(host)) return null
  return { real, host }
}

/** The page an ad sends people to: its address, the store's domain, and the
 *  Trybe video ID in it. A link that carries a Trybe ID is preferred. */
export function landingOf(links: string[]): { url: string | null; domain: string | null; trybeId: string | null } {
  const outside = links.map((l) => {
    const o = outsideLink(l)
    if (!o) return null
    return { url: o.real.slice(0, 1500), domain: o.host.replace(/^www\./, ''), trybeId: trybeIdIn(o.real) }
  }).filter((x): x is { url: string; domain: string; trybeId: string | null } => !!x)
  const best = outside.find((x) => x.trybeId) ?? outside[0]
  return best ?? { url: null, domain: null, trybeId: null }
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 }

/** "Started running on Dec 9, 2026" (or just "Dec 9, 2026") as 2026-12-09. */
export function startedOn(text: string | null | undefined): string | null {
  const m = /([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(String(text || ''))
    || null
  if (!m) return null
  const mo = MONTHS[m[1].toLowerCase()] ?? MONTHS[m[1].toLowerCase().slice(0, 3)]
  const d = Number(m[2]), y = Number(m[3])
  if (!mo || d < 1 || d > 31 || y < 2015 || y > 2100) return null
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** A name compared the way people write it: case, accents and punctuation aside. */
export function normName(v: string | null | undefined): string {
  return String(v || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[’'`]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()
}

/** What a card's header says: "<Creator> with <Brand>" is a paid partnership,
 *  a name alone is the brand's own page. Mine when the creator is one of the
 *  member's Meta names. */
export function kindOf(header: string | null, memberNames: string[], pageName?: string | null): { kind: AdKind; creator: string | null; advertiser: string | null } {
  const h = String(header || '').trim()
  // Spaces aside too (Seb, 2026-12-15: his name was saved as "gominplanet",
  // his Instagram handle, and "Gomin Planet with Kings Loot" never matched).
  const key = (v: string) => normName(v).replace(/ /g, '')
  // The brand's own page, even when its name has "with" in it ("Bath with Bubbles").
  if (!h || (pageName && key(pageName) && key(h) === key(pageName))) return { kind: 'brand-only', creator: null, advertiser: h || null }
  // Every place the header can split, so a member named "Cooking with Kim"
  // is matched whole and never read as "Cooking" with a brand "Kim with ...".
  const splits: Array<{ creator: string; advertiser: string }> = []
  const re = /\s+with\s+/gi
  for (let m = re.exec(h); m; m = re.exec(h)) {
    const creator = h.slice(0, m.index).trim(), advertiser = h.slice(m.index + m[0].length).trim()
    if (creator && advertiser) splits.push({ creator, advertiser })
  }
  if (!splits.length) return { kind: 'brand-only', creator: null, advertiser: h }
  const mine = new Set(memberNames.map(key).filter(Boolean))
  const own = splits.find((x) => mine.has(key(x.creator)))
  return own ? { kind: 'partnership-mine', ...own } : { kind: 'partnership-other', ...splits[0] }
}

/** Link hosts that hide where they lead: short links, link pages, and
 *  Trybe's own redirects. MVP never opens one (that would count a click on
 *  the member's video), so an ad whose link is one of these, or that shows
 *  no outside link at all, is "MVP could not see the link", never "no
 *  Trybe ID". */
const HIDING_HOSTS = /(^|\.)(bit\.ly|geni\.us|tinyurl\.com|t\.co|linktr\.ee|rebrand\.ly|ow\.ly|buff\.ly|shorturl\.at|amzn\.to|a\.co|cutt\.ly|lnk\.to|lnk\.bio|tiny\.cc|is\.gd|mvpl\.ink|beacons\.ai|bio\.link|stan\.store|shopmy\.us|smarturl\.it|hyperurl\.co|rstyle\.me|liketk\.it)$/i
export function linkHidden(domain: string | null | undefined): boolean {
  const d = String(domain || '').trim().toLowerCase().replace(/^www\./, '')
  return !d || HIDING_HOSTS.test(d) || /(^|\.)[a-z0-9-]*trybe[a-z0-9-]*\.[a-z.]+$/.test(d)
}

/** How an ad is tied to the member, rule 1 first. */
export function matchOf(kind: AdKind, trybeId: string | null, myIds: ReadonlySet<string>): MatchRule | null {
  if (trybeId && myIds.has(trybeId)) return 'trybe-id'
  if (kind === 'partnership-mine') return 'header'
  return null
}

/** An ad Ad Watch keeps for a member. */
export interface KeptAd {
  libraryId: string
  pageId: string | null
  header: string | null
  kind: AdKind
  /** The creator on a partnership card; only ever the member's own name. */
  creator: string | null
  startedOn: string | null
  landingUrl: string | null
  landingDomain: string | null
  trybeVideoId: string | null
  adText: string | null
  cta: string | null
  /** The poster or picture; left out of an ad not tied to the member. */
  mediaUrl: string | null
  rule: MatchRule | null
  foundBy: FoundBy
  grouped: number | null
}

export interface ScanCounts {
  /** Cards read in all, and how they were found. */
  read: number
  byPage: number
  bySearch: number
  /** Partnership ads with the member's name, and how many carry a Trybe ID. */
  mine: number
  mineWithId: number
  /** Ads from the brand's own page carrying one of the member's Trybe IDs. */
  brandPageMine: number
  /** Ads from the brand's own page carrying a Trybe ID MVP cannot tie to the member. */
  brandPageOtherIds: number
  /** Every creator's partnership ads, and those carrying a Trybe ID (the tracking score). */
  creatorAds: number
  creatorAdsWithId: number
  /** Cards that stand for more than one ad ("N ads use this creative"). */
  grouped: number
}

export interface Classified {
  kept: KeptAd[]
  counts: ScanCounts
  /** Trybe IDs carried by ads with the member's own name: theirs by rule 2,
   *  so brand-page ads with the same ID are theirs by rule 1 (Seb, 2026-12-15:
   *  the IDs read from TRYBE could only be guessed). */
  learnedIds: string[]
  /** Advertisers in the name search that send people to the same store, but
   *  are not the page read: the brand's other pages, to add and read too. */
  otherAdvertisers: Array<{ name: string; href: string | null; ads: number }>
}

/** Sort one brand's scan into what is kept and what is only counted. */
export function classifyScan(cards: AdCardIn[], o: { memberNames: string[]; myIds: ReadonlySet<string>; pageId?: string | null; pageName?: string | null }): Classified {
  const counts: ScanCounts = { read: 0, byPage: 0, bySearch: 0, mine: 0, mineWithId: 0, brandPageMine: 0, brandPageOtherIds: 0, creatorAds: 0, creatorAdsWithId: 0, grouped: 0 }
  const kept: KeptAd[] = []
  const seen = new Set<string>()
  const storeDomains = new Set<string>()
  const pageAdvertisers = new Map<string, { name: string; href: string | null; ads: number; domains: Set<string>; viaSearchOnly: boolean }>()
  const mainName = normName(o.pageName)
  // First: the IDs on the member's own name ads, so a brand-page ad read
  // before them in the list is still tied to the member.
  const myIds = new Set(o.myIds)
  const learned = new Set<string>()
  for (const c of cards) {
    if (kindOf(c.header, o.memberNames, o.pageName).kind !== 'partnership-mine') continue
    const t = landingOf(c.links).trybeId
    if (t && !o.myIds.has(t)) learned.add(t)
    if (t) myIds.add(t)
  }
  for (const c of cards) {
    if (seen.has(c.id)) continue
    seen.add(c.id)
    counts.read++
    if (c.via === 'page' || c.via === 'both') counts.byPage++
    if (c.via === 'search' || c.via === 'both') counts.bySearch++
    if (c.grouped) counts.grouped++
    const k = kindOf(c.header, o.memberNames, o.pageName)
    const land = landingOf(c.links)
    const rule = matchOf(k.kind, land.trybeId, myIds)
    if (k.kind !== 'brand-only') {
      counts.creatorAds++
      if (land.trybeId) counts.creatorAdsWithId++
    }
    if (k.kind === 'partnership-mine') { counts.mine++; if (land.trybeId) counts.mineWithId++ }
    if (k.kind === 'brand-only' && land.trybeId) { if (rule) counts.brandPageMine++; else counts.brandPageOtherIds++ }
    if (rule && land.domain) storeDomains.add(land.domain)
    if (k.kind === 'brand-only' && c.header) {
      const key = normName(c.header)
      const a = pageAdvertisers.get(key) ?? { name: c.header, href: c.pageHref, ads: 0, domains: new Set<string>(), viaSearchOnly: true }
      a.ads++
      if (land.domain) a.domains.add(land.domain)
      if (c.via !== 'search') a.viaSearchOnly = false
      pageAdvertisers.set(key, a)
    }
    // Kept: the member's ads, and brand-page ads with a Trybe ID (so they can be
    // tied to the member once MVP knows that ID). Other creators' ads are not.
    if (rule || (k.kind === 'brand-only' && land.trybeId)) {
      kept.push({
        libraryId: c.id, pageId: o.pageId ?? null, header: c.header, kind: k.kind,
        creator: k.kind === 'partnership-mine' ? k.creator : null,
        startedOn: startedOn(c.started), landingUrl: land.url, landingDomain: land.domain, trybeVideoId: land.trybeId,
        adText: c.text, cta: c.cta, mediaUrl: rule ? c.media : null, rule, foundBy: c.via, grouped: c.grouped,
      })
    }
  }
  // The brand's other pages: advertisers seen only in the name search, sending
  // people to a store the member's ads use, under another name.
  const otherAdvertisers = Array.from(pageAdvertisers.entries())
    .filter(([key, a]) => a.viaSearchOnly && key !== mainName && Array.from(a.domains).some((d) => storeDomains.has(d)))
    .map(([, a]) => ({ name: a.name, href: a.href, ads: a.ads }))
    .sort((x, y) => y.ads - x.ads)
    .slice(0, 8)
  return { kept, counts, otherAdvertisers, learnedIds: Array.from(learned).sort() }
}

// ── THE BRAND'S OWN META PAGE, FROM ITS ADS ──────────────────────────────────

/** The page number in an advertiser link: facebook.com/123456789/ or
 *  facebook.com/profile.php?id=123456789. A link by name carries none. */
export function pageIdOfHref(href: string | null | undefined): string | null {
  const m = /facebook\.com\/(?:profile\.php\?id=)?(\d{5,30})(?:[/?#&]|$)/i.exec(String(href || ''))
  return m ? m[1] : null
}

/** "https://www.nobltravel.com/shop" or "nobltravel.com" as nobltravel.com. */
export function siteHost(site: string | null | undefined): string | null {
  const t = String(site || '').trim()
  if (!t) return null
  try {
    const h = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`).hostname.toLowerCase().replace(/^www\./, '')
    return h.includes('.') ? h : null
  } catch { return null }
}
const sameStore = (a: string, b: string) => a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`)
const squash = (v: string | null | undefined) => normName(v).replace(/ /g, '')

/** Does a page name say it is the brand's? "NOBL" is "NOBL" and "NOBL Travel";
 *  "Kings Loot" is not "His Gift Guide". */
export function pageNameIsBrand(pageName: string | null | undefined, brand: string | null | undefined): boolean {
  const a = squash(pageName), b = squash(brand)
  if (!a || !b) return false
  if (a === b) return true
  return Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a))
}

export interface PageFound {
  id: string
  name: string | null
  /** 'name': its ads carry the brand's name, so it is shared with every member
   *  as the brand's page. 'site': its ads only send people to the brand's
   *  website, so it is read for this member and not shared. */
  why: 'name' | 'site'
  ads: number
}

/** The brand's own Meta page, from the ads a scan read, when no page is known
 *  yet: its plain ads (not paid partnerships) whose advertiser link carries a
 *  page number, and that carry the brand's name or send people to its website
 *  (the one on its Trybe listing). The member's own names never count. Pure. */
export function pageFromAds(cards: AdCardIn[], o: { name: string; site?: string | null; memberNames: string[] }): PageFound | null {
  const site = siteHost(o.site)
  const want = squash(o.name)
  const mine = new Set(o.memberNames.map(squash).filter(Boolean))
  const tally = new Map<string, { name: string | null; ads: number; exact: number; loose: number; bySite: number; seen: Set<string> }>()
  for (const c of cards) {
    if (kindOf(c.header, o.memberNames, o.name).kind !== 'brand-only') continue
    const id = pageIdOfHref(c.pageHref)
    const head = squash(c.header)
    if (!id || !head || mine.has(head)) continue
    const exact = !!want && head === want
    const loose = !exact && pageNameIsBrand(c.header, o.name)
    const dom = landingOf(c.links).domain
    const bySite = !!site && !!dom && sameStore(dom, site)
    if (!exact && !bySite) continue
    const t = tally.get(id) ?? { name: c.header, ads: 0, exact: 0, loose: 0, bySite: 0, seen: new Set<string>() }
    if (t.seen.has(c.id)) continue
    t.seen.add(c.id)
    t.ads++
    if (exact) t.exact++
    if (loose) t.loose++
    if (bySite) t.bySite++
    tally.set(id, t)
  }
  const named = (t: { exact: number; loose: number; bySite: number }) => t.exact > 0 || (t.loose > 0 && t.bySite > 0)
  const ok = (t: { ads: number; exact: number; loose: number; bySite: number }) =>
    (t.exact > 0 && (t.ads >= 2 || t.bySite > 0)) || (t.loose > 0 && t.bySite > 0) || t.bySite >= 2
  const best = Array.from(tally.entries())
    .filter(([, t]) => ok(t))
    .sort((x, y) => Number(named(y[1])) - Number(named(x[1])) || y[1].ads - x[1].ads)[0]
  if (!best) return null
  return { id: best[0], name: best[1].name, why: named(best[1]) ? 'name' : 'site', ads: best[1].ads }
}

/** What the scan line says about a page found from the ads. */
export function pageFoundLine(name: string, f: PageFound | null, shared: boolean): string {
  if (!f) return ''
  const n = f.ads.toLocaleString('en-US'), one = f.ads === 1
  const how = f.why === 'name' ? `${n} of its ads ${one ? 'carries' : 'carry'} its name` : `${n} of its ads ${one ? 'sends' : 'send'} people to its website`
  return `Found ${name}'s Meta page${f.name && squash(f.name) !== squash(name) ? ` "${f.name}"` : ''} (${f.id}) from its ads: ${how}. The next scan reads that page directly${shared ? ', for every member who works with it' : ''}.`
}

/** "~2,300 results", "1 result", "~1.2K results" as a number. */
export function resultCount(text: string | null | undefined): number | null {
  const m = /~?\s*([\d.,]+)\s*([KkMm]?)\s+results?\b/.exec(String(text || ''))
  if (!m) return null
  const n = Number(m[1].replace(/,/g, ''))
  if (!Number.isFinite(n)) return null
  const mul = /k/i.test(m[2]) ? 1000 : /m/i.test(m[2]) ? 1_000_000 : 1
  return Math.round(n * mul)
}

/** Did the page read reach the end? Only then can a missing ad be called stopped. */
export function scanComplete(o: { ended: boolean; read: number; expected: number | null; error?: string | null; pageRead?: boolean }): { complete: boolean; why: string | null } {
  if (o.error) return { complete: false, why: `the scan stopped (${o.error})` }
  // No page read is not "a page that did not finish": said as what it is.
  if (o.pageRead === false) return { complete: false, why: "the brand's Meta page was not read, only the name search" }
  if (!o.ended) return { complete: false, why: 'the page did not finish loading' }
  if (o.expected && o.expected > 0 && o.read < o.expected * COMPLETE_SHARE) return { complete: false, why: `it read ${o.read.toLocaleString('en-US')} of about ${o.expected.toLocaleString('en-US')} ads` }
  return { complete: true, why: null }
}

/** The member's ads at a brand that a complete scan no longer saw. */
export function stoppedOf(active: Array<{ libraryId: string }>, seenNow: ReadonlySet<string>): string[] {
  return active.filter((a) => !seenNow.has(a.libraryId)).map((a) => a.libraryId)
}

// ── THE MEMBER'S TRYBE VIDEO IDS ─────────────────────────────────────────────

/** 'picture' (Seb, 2026-12-17): the ID on a brand-page ad whose picture is
 *  one of the member's TRYBE thumbnails there (lib/ad-picture). Never counted
 *  as confirmed by TRYBE. */
export type IdFrom = 'link' | 'short-id' | 'id-start' | 'ad' | 'picture'
export interface MyVideo { trybeId: string; from: IdFrom; submissionId: string; brandId: string | null; brandName: string | null; product: string | null; thumbnail: string | null }

/** The 8-character Trybe video IDs a TRYBE submission carries, strongest
 *  evidence first: a link with trybe= in it, a field that is exactly such an
 *  ID, then the start of the submission's own id. Which one is kept, so the
 *  page can say how MVP knows. */
export function trybeIdsOfSubmission(raw: unknown): Array<{ trybeId: string; from: IdFrom }> {
  if (!raw || typeof raw !== 'object') return []
  const out: Array<{ trybeId: string; from: IdFrom }> = []
  const add = (id: string, from: IdFrom) => { const v = id.toLowerCase(); if (TRYBE_ID.test(v) && !out.some((x) => x.trybeId === v)) out.push({ trybeId: v, from }) }
  // A Trybe link is looked for anywhere in the video's answer, eight levels
  // down (round 2, Seb, 2026-12-17: "a real Trybe ID link"); a field that is
  // exactly an ID counts only near the top, where it is the video's own.
  const walk = (v: unknown, key: string, depth: number) => {
    if (depth > 8 || v == null) return
    if (typeof v === 'string') {
      const t = trybeIdIn(v)
      if (t) add(t, 'link')
      else if (depth <= 3 && /short|code|track|ref|slug|video_?id|public_?id/i.test(key) && TRYBE_ID.test(v.trim().toLowerCase())) add(v.trim(), 'short-id')
      return
    }
    if (Array.isArray(v)) { v.slice(0, 50).forEach((x) => walk(x, key, depth + 1)); return }
    if (typeof v === 'object') for (const [k, x] of Object.entries(v as Record<string, unknown>).slice(0, 120)) walk(x, k, depth + 1)
  }
  walk(raw, '', 0)
  // Only when TRYBE gave nothing stronger: the start of the submission's own
  // id, which is a guess the page says out loud ("from the start of each
  // TRYBE video id"), never mixed in beside an ID read from a link.
  if (out.length) return out
  const head = idStartOf(submissionIdOf(raw))
  if (head) add(head, 'id-start')
  return out
}

/** The first 8 characters of a TRYBE video id, when it is one. Pure. */
export function idStartOf(id: string | null | undefined): string | null {
  const m = /^([0-9a-f]{8})(?:-?[0-9a-f]{4})/.exec(String(id ?? '').trim().toLowerCase())
  return m ? m[1] : null
}

/** The videos in a brand's submissions answer, wherever TRYBE put them. Pure. */
export function submissionsIn(json: unknown): unknown[] {
  const root = json && typeof json === 'object' && 'data' in (json as Record<string, unknown>) ? (json as Record<string, unknown>).data : json
  return Array.isArray(root) ? root
    : root && typeof root === 'object' ? ([(root as Record<string, unknown>).items, (root as Record<string, unknown>).submissions, (root as Record<string, unknown>).data, (root as Record<string, unknown>).results].find(Array.isArray) as unknown[] | undefined) || [] : []
}

/** A video's own TRYBE id, as myVideosOf reads it. Pure. */
export function submissionIdOf(raw: unknown): string {
  if (!raw || typeof raw !== 'object') return ''
  const r = raw as Record<string, unknown>
  return String(r.id ?? r.submissionId ?? r.submission_id ?? r._id ?? '').trim().slice(0, 80)
}

/** What TRYBE sends for one video, as field names only ("id, status,
 *  product{id, title}"), never a value: said on the page when TRYBE sent no
 *  Trybe link, so where the link lives can be found without DevTools. Pure. */
export function submissionShape(json: unknown): string | null {
  const first = submissionsIn(json).find((x) => x && typeof x === 'object' && !Array.isArray(x)) as Record<string, unknown> | undefined
  if (!first) return null
  return Object.keys(first).slice(0, 40).map((k) => {
    const v = first[k]
    if (v && typeof v === 'object' && !Array.isArray(v)) return `${k}{${Object.keys(v as Record<string, unknown>).slice(0, 14).join(', ')}}`
    if (Array.isArray(v)) return `${k}[${v[0] && typeof v[0] === 'object' && !Array.isArray(v[0]) ? Object.keys(v[0] as Record<string, unknown>).slice(0, 10).join(', ') : ''}]`
    return k
  }).join(', ')
}

/** A brand's videos on TRYBE come 100 to a page; MVP reads up to 20 pages. */
export const TRYBE_PAGE = 100
export const TRYBE_PAGES_MAX = 20
/** After one page of a brand's videos: the list is whole, it may leave some
 *  out (TRYBE sent a page again, so it does not page, or MVP read the most
 *  it reads), or there is more to read. Pure. */
export function pageStep(rows: number, fresh: number, page: number): 'complete' | 'cut' | 'more' {
  if (rows < TRYBE_PAGE) return 'complete'
  if (fresh === 0 || page >= TRYBE_PAGES_MAX) return 'cut'
  return 'more'
}

/** Every video in a brand's submissions answer, with its Trybe video IDs. */
export function myVideosOf(json: unknown, brand: { id: string; name: string }): MyVideo[] {
  const list = submissionsIn(json)
  const out: MyVideo[] = []
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const submissionId = String(r.id ?? r.submissionId ?? r.submission_id ?? r._id ?? '').trim().slice(0, 80)
    if (!submissionId) continue
    const product = r.product && typeof r.product === 'object' ? (r.product as Record<string, unknown>) : null
    const meta = r.metadata && typeof r.metadata === 'object' ? (r.metadata as Record<string, unknown>) : null
    const productName = s(product?.title ?? product?.name ?? r.productName ?? r.product_name ?? r.productTitle, 120)
    const thumb = s(r.thumbnailUrl ?? r.thumbnail_url ?? meta?.thumbnailUrl ?? r.thumbnail, 1500)
    for (const t of trybeIdsOfSubmission(raw)) {
      out.push({ trybeId: t.trybeId, from: t.from, submissionId, brandId: brand.id || null, brandName: brand.name || null, product: productName, thumbnail: thumb && /^https:\/\//.test(thumb) ? thumb : null })
    }
  }
  return out
}

// ── WHAT THE MEMBER SEES ─────────────────────────────────────────────────────

/** An ad as kept (ad_watch_ads). */
export interface AdRow {
  libraryId: string
  brandKey: string
  brandName: string
  pageId: string | null
  header: string | null
  kind: AdKind
  startedOn: string | null
  firstSeenAt: string
  lastSeenAt: string
  stoppedOn: string | null
  landingUrl: string | null
  landingDomain: string | null
  trybeVideoId: string | null
  adText: string | null
  cta: string | null
  mediaUrl: string | null
  foundBy: FoundBy
  grouped: number | null
}

/** A brand as kept (ad_watch_brands). */
export interface BrandRow {
  brandKey: string
  brandId: string | null
  name: string
  pageIds: string[]
  lastScannedAt: string | null
  /** The scan before the last one, so "new" means new since then. */
  prevScannedAt: string | null
  read: number
  expected: number | null
  complete: boolean
  incompleteWhy: string | null
  creatorAds: number
  creatorAdsWithId: number
  paysOnSpend: boolean
  notConnected: boolean
  otherAdvertisers: Array<{ name: string; href: string | null; ads: number }>
  /** How many of the member's videos TRYBE listed here, and whether that list was whole (migration 495). */
  videosListed?: number | null
  videosComplete?: boolean | null
}

/** Brands where TRYBE's list of the member's videos may leave some out: a
 *  full page or more of videos, and no read that saw the list end. Pure. */
export function cutBrandsOf(videos: MyVideo[], brands: Array<Pick<BrandRow, 'name' | 'videosComplete'>>): string[] {
  const count = new Map<string, { name: string; n: number }>()
  for (const v of videos) {
    const k = normName(v.brandName)
    if (!k || v.from === 'ad' || v.from === 'picture') continue
    const c = count.get(k) ?? { name: v.brandName || k, n: 0 }
    c.n++
    count.set(k, c)
  }
  const whole = new Set(brands.filter((b) => b.videosComplete === true).map((b) => normName(b.name)))
  return Array.from(count.entries()).filter(([k, c]) => c.n >= TRYBE_PAGE && !whole.has(k)).map(([, c]) => c.name)
}

export interface ShownAd extends AdRow {
  rule: MatchRule | null
  /** The member's video this ad runs, when MVP knows it. */
  video: { product: string | null; thumbnail: string | null } | null
  daysRunning: number | null
  /** The link carries a Trybe ID, and whose: 'mine' when TRYBE lists the ID
   *  as the member's; 'learned' when MVP saw it only on ads with the
   *  member's name (never green: TRYBE has not confirmed it); 'hidden' when
   *  the card shows no outside link or a short link MVP cannot see into. */
  idState: 'mine' | 'learned' | 'picture' | 'other' | 'unknown' | 'none' | 'hidden'
  isNew: boolean
}

export interface BrandSummary {
  brandKey: string
  name: string
  active: number
  /** Carrying a Trybe ID TRYBE lists as the member's. */
  withMyId: number
  /** Carrying an ID MVP saw only on ads with the member's name. */
  learned: number
  /** Carrying an ID from a brand-page ad whose picture is one of the member's videos. */
  pictured: number
  /** Whose link MVP could not see (no outside link, or a short link). */
  hidden: number
  brandPage: number
  firstStart: string | null
  lastStart: string | null
  landings: Array<{ page: string; ads: number }>
  store: 'not connected' | 'pays on ad spend' | 'not checked'
  tracking: { creatorAds: number; withId: number; share: number | null; low: boolean }
  lastScannedAt: string | null
  complete: boolean
  note: string
  /** Where the brand stands (Seb, 2026-12-20: "we should have a stopped state
   *  when ads stop for a brand"). running: ads with the member's videos run
   *  now. stopped: some ran, a complete scan found none now. none: none seen
   *  yet. not scanned: never read. */
  state: BrandState
  /** The member's ads at this brand that stopped, and the day the last did. */
  stopped: number
  lastStopped: string | null
}

export type BrandState = 'running' | 'stopped' | 'none' | 'not scanned'

/** Running brands first, then stopped ones, then the rest. */
const STATE_ORDER: Record<BrandState, number> = { running: 0, stopped: 1, none: 2, 'not scanned': 3 }

/** A brand's state, from its scan and the member's ads there. Pure. */
export function brandStateOf(o: { scanned: boolean; running: number; stopped: number }): BrandState {
  if (!o.scanned) return 'not scanned'
  if (o.running > 0) return 'running'
  return o.stopped > 0 ? 'stopped' : 'none'
}

/** A day as words without the year ("Dec 18"). */
const dayWords = (d: string): string => {
  const t = Date.parse(`${d.slice(0, 10)}T00:00:00Z`)
  return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : d.slice(0, 10)
}

export type AlertKind = 'no-id' | 'other-id' | 'hidden-link' | 'not-connected' | 'brand-page' | 'new' | 'stopped' | 'low-tracking' | 'other-pages' | 'incomplete'
export interface Alert { kind: AlertKind; brand: string; text: string; next: string; ids: string[]; /** The brand, to open its question in Sales tracking (lib/attribution-check). */ brandKey?: string }

export interface AdWatchView {
  ads: ShownAd[]
  brands: BrandSummary[]
  /** Brand-page ads with a Trybe ID MVP cannot tie to the member, by brand: IDs only. */
  unmatched: Array<{ brand: string; trybeIds: string[]; ads: number }>
  alerts: Alert[]
  /** myVideoIds: the member's Trybe IDs MVP knows, guesses left out; guessedIds: the
   *  starts of TRYBE video ids not proven to be link IDs; picturedIds: IDs known by picture. */
  totals: { /** Brands where the member's ads ran and none runs now. */ stoppedBrands: number; active: number; withMyId: number; learned: number; pictured: number; hidden: number; brands: number; brandPage: number; stopped: number; myVideoIds: number; guessedIds: number; picturedIds: number }
  /** Whether the IDs read from TRYBE are the IDs in the ads' links: the IDs on
   *  ads with the member's name, and how many of them TRYBE's read also had. */
  idCheck: IdCheck
}

/** Whether the IDs read from TRYBE are the IDs in the ads' links. The proof
 *  (round 2, Seb, 2026-12-17): an ad with the member's name whose Trybe ID is
 *  the first 8 characters of one of their TRYBE video ids. By chance that is
 *  about 1 in 4.3 billion per pair, so one such ad proves how TRYBE makes
 *  every video's link, for every member. */
export interface IdCheck {
  onNameAds: number; fromTrybe: number; both: number; fromAds: number; trybeHow: IdFrom | null
  /** Trybe IDs on ads with the member's name that are the start of one of their TRYBE video ids. */
  startMatches?: number
  /** The rule is proven: by the member's own ads, or by other members' ads. */
  proven?: boolean
  provenBy?: 'page' | 'picture' | 'yours' | 'trybe' | null
  /** Brands whose list of videos on TRYBE may leave some out. */
  cutBrands?: number
  /** Other members' ads prove the rule, but this member's own ads with their
   *  name, at brands read whole, carry IDs that are none of their videos. */
  contradiction?: boolean
  /** Trybe IDs on ads with the member's name, at brands read whole, that are none of their videos there. */
  misses?: number
  /** Videos whose own TRYBE page showed a Trybe link: its ID is the start of the video id, or not. */
  pageLinks?: number
  pageAgree?: number
  pageDiffer?: number
  /** TRYBE's pages, or the ads matched by picture, show the start of the video id is not the link's ID. */
  ruleWrong?: boolean
  /** Trybe IDs known by picture, and how many are, or are not, the start of the video's TRYBE id. */
  pictureIds?: number
  pictureAgree?: number
  pictureDiffer?: number
}

/** The rule is taken as proven for every member once ads have proven it for
 *  two members, so one account alone can never set it for everyone. */
export const LINK_RULE_MEMBERS = 2
export const linkRuleProven = (members: number) => members >= LINK_RULE_MEMBERS

const dayMs = 86_400_000
const daysBetween = (from: string | null, to: number): number | null => {
  if (!from) return null
  const t = Date.parse(`${from}T00:00:00Z`)
  return Number.isFinite(t) ? Math.max(0, Math.floor((to - t) / dayMs)) : null
}
const n = (x: number) => x.toLocaleString('en-US')
const plural = (k: number, one: string, many = `${one}s`) => `${n(k)} ${k === 1 ? one : many}`

/** The landing page's path, short: "luggage-collection", "nobl-air", or the domain's home. */
export function landingPage(url: string | null, domain: string | null): string {
  if (!url) return domain || 'no link'
  try {
    const u = new URL(url)
    const parts = u.pathname.split('/').filter(Boolean)
    const last = parts[parts.length - 1]
    return `${u.hostname.replace(/^www\./, '')}${last ? `/${parts.length > 1 ? '…/' : ''}${last}` : ''}`
  } catch { return domain || 'no link' }
}

/** Everything the Ads view shows, from what is kept. `now` for tests. */
export function adWatchView(rows: AdRow[], brands: BrandRow[], videos: MyVideo[], o: { memberNames: string[]; now?: number; ruleProven?: boolean; cutBrands?: string[] }): AdWatchView {
  const now = o.now ?? Date.now()
  // TRYBE's own list of the member's videos, kept apart from the IDs MVP
  // learned from ads with their name: those tie brand-page ads to the member,
  // but are never shown as confirmed (Seb, 2026-12-17: "we have not mastered
  // ... if users have their own videos on meta").
  // TRYBE'S OWN PAGE FOR A VIDEO, when it shows the video's Trybe link
  // (the Paid link check reads it): the link's ID beside the start of the
  // video's TRYBE id settles how TRYBE makes links, one way or the other.
  const pageLinks = videos.filter((v) => v.from === 'link' && idStartOf(v.submissionId))
  const pageAgree = pageLinks.filter((v) => idStartOf(v.submissionId) === v.trybeId).length
  const pageDiffer = pageLinks.length - pageAgree
  // THE PROOF BY ADS: an ad at a brand whose Trybe ID is the start of one of
  // the member's TRYBE video ids there (any ad: with their name, or the
  // brand's own page running their video). Or other members' ads, unless the
  // member's own ads, at brands whose list was read whole, say otherwise.
  const cut = new Set((o.cutBrands ?? []).map(normName).filter(Boolean))
  const startBrandOf = new Map(videos.filter((v) => v.from === 'id-start').map((v) => [v.trybeId, normName(v.brandName)]))
  const startIds = new Set(startBrandOf.keys())
  const listed = new Set(videos.filter((v) => v.from !== 'ad' && v.from !== 'picture').map((v) => normName(v.brandName)).filter((b) => b && !cut.has(b)))
  const startMatches = new Set(rows.filter((r) => r.trybeVideoId && startBrandOf.has(r.trybeVideoId) && startBrandOf.get(r.trybeVideoId) === normName(r.brandName)).map((r) => r.trybeVideoId as string)).size
  // THE ADS MATCHED BY PICTURE (lib/ad-picture): their ID beside the start
  // of the matched video's TRYBE id. One that agrees proves the rule (a
  // picture match and an 8 character ID agreeing by chance is about 1 in 4.3
  // billion); several that differ, with nothing anywhere agreeing, say the
  // start of the id is not the link's ID.
  const picRows = videos.filter((v) => v.from === 'picture' && idStartOf(v.submissionId))
  const pictureAgree = picRows.filter((v) => idStartOf(v.submissionId) === v.trybeId).length
  const pictureDiffer = picRows.length - pictureAgree
  // The start of each video id is not the link: those IDs are not the member's.
  const ruleWrong = (pageDiffer > 0 && pageAgree === 0)
    || (pictureDiffer >= PICTURE_RULE_MIN && pictureAgree === 0 && pageAgree === 0 && startMatches === 0)
  const fromTrybe = new Set(videos.filter((v) => v.from !== 'ad' && v.from !== 'picture' && !(ruleWrong && v.from === 'id-start')).map((v) => v.trybeId))
  const picIds = new Set(videos.filter((v) => v.from === 'picture' && !fromTrybe.has(v.trybeId)).map((v) => v.trybeId))
  // The member's own ads that say otherwise: an ID on an ad with their name,
  // at a brand whose list of their videos was read whole from the start of
  // each video id, that is none of those videos.
  const startBrands = new Set(Array.from(startBrandOf.values()).filter((b) => b && listed.has(b)))
  const misses = new Set(rows.filter((r) => r.kind === 'partnership-mine' && r.trybeVideoId && startBrands.has(normName(r.brandName)) && !fromTrybe.has(r.trybeVideoId)).map((r) => r.trybeVideoId as string)).size
  const provenBy: IdCheck['provenBy'] = pageDiffer > 0 ? null
    : pageAgree > 0 ? 'page'
      : pictureAgree > 0 ? 'picture'
        : startMatches > 0 ? 'yours'
          : o.ruleProven && startIds.size > 0 && misses === 0 && !ruleWrong ? 'trybe' : null
  const proven = provenBy !== null
  const contradiction = !proven && !ruleWrong && pageDiffer === 0 && !!o.ruleProven && misses > 0
  // A brand where every one of the member's videos has a firm ID (its link,
  // TRYBE's own short ID field, or the start of its video id once that is
  // proven) and the list was read
  // whole: there an ID seen only on an ad is not one of the member's videos,
  // the "another Trybe ID" case, the one that costs the member their sales.
  const linkSubs = new Set(videos.filter((v) => v.from === 'link' && v.submissionId).map((v) => v.submissionId))
  const firm = new Map<string, boolean>()
  for (const v of videos) {
    const b = normName(v.brandName)
    // A picture match ties one ad to one video; it never makes a brand's list firm.
    if (!b || v.from === 'ad' || v.from === 'picture') continue
    const ok = v.from === 'link' || v.from === 'short-id' || (v.from === 'id-start' && (proven || linkSubs.has(v.submissionId)))
    firm.set(b, (firm.get(b) ?? true) && ok)
  }
  const linkBrands = new Set(Array.from(firm.entries()).filter(([b, ok]) => ok && !cut.has(b)).map(([b]) => b))
  const learnedIds = new Set(videos.filter((v) => v.from === 'ad' && !fromTrybe.has(v.trybeId) && !picIds.has(v.trybeId) && !linkBrands.has(normName(v.brandName))).map((v) => v.trybeId))
  const myIds = new Set([...Array.from(fromTrybe), ...Array.from(picIds), ...Array.from(learnedIds)])
  const videoOf = new Map(videos.filter((v) => myIds.has(v.trybeId)).map((v) => [v.trybeId, v]))
  // Only at those brands can an ID that is not the member's be called
  // someone else's. Elsewhere it stays "an ID MVP cannot tie to you yet".
  const knownBrands = linkBrands
  const brandOf = new Map(brands.map((b) => [b.brandKey, b]))

  const ads: ShownAd[] = rows.map((r) => {
    const rule = matchOf(r.kind, r.trybeVideoId, myIds)
    const v = r.trybeVideoId ? videoOf.get(r.trybeVideoId) : undefined
    const idState: ShownAd['idState'] = !r.trybeVideoId ? (linkHidden(r.landingDomain) ? 'hidden' : 'none')
      : fromTrybe.has(r.trybeVideoId) ? 'mine' : picIds.has(r.trybeVideoId) ? 'picture' : learnedIds.has(r.trybeVideoId) ? 'learned'
        : knownBrands.has(normName(r.brandName)) ? 'other' : 'unknown'
    const b = brandOf.get(r.brandKey)
    const isNew = !r.stoppedOn && !!b?.prevScannedAt && Date.parse(r.firstSeenAt) > Date.parse(b.prevScannedAt)
    return { ...r, rule, video: v ? { product: v.product, thumbnail: v.thumbnail } : null, daysRunning: r.stoppedOn ? null : daysBetween(r.startedOn, now), idState, isNew }
  })
  const mine = ads.filter((a) => a.rule)
  const active = mine.filter((a) => !a.stoppedOn)

  const unmatchedBy = new Map<string, { brand: string; ids: Set<string>; ads: number }>()
  for (const a of ads) {
    if (a.rule || a.stoppedOn || a.kind !== 'brand-only' || !a.trybeVideoId) continue
    const u = unmatchedBy.get(a.brandKey) ?? { brand: a.brandName, ids: new Set<string>(), ads: 0 }
    u.ids.add(a.trybeVideoId); u.ads++
    unmatchedBy.set(a.brandKey, u)
  }

  const summaries: BrandSummary[] = brands.map((b) => {
    const mineHere = active.filter((a) => a.brandKey === b.brandKey)
    const stoppedHere = mine.filter((a) => a.brandKey === b.brandKey && a.stoppedOn)
    const lastStopped = stoppedHere.map((a) => a.stoppedOn as string).sort().pop() ?? null
    const state = brandStateOf({ scanned: !!b.lastScannedAt, running: mineHere.length, stopped: stoppedHere.length })
    const starts = mineHere.map((a) => a.startedOn).filter((x): x is string => !!x).sort()
    const land = new Map<string, number>()
    for (const a of mineHere) { const p = landingPage(a.landingUrl, a.landingDomain); land.set(p, (land.get(p) ?? 0) + 1) }
    const share = b.creatorAds >= TRACKING_MIN_ADS ? b.creatorAdsWithId / b.creatorAds : null
    const withMyId = mineHere.filter((a) => a.idState === 'mine').length
    const learned = mineHere.filter((a) => a.idState === 'learned').length
    const pictured = mineHere.filter((a) => a.idState === 'picture').length
    const hidden = mineHere.filter((a) => a.idState === 'hidden').length
    const off = mineHere.length - withMyId - learned - pictured - hidden
    const brandPage = mineHere.filter((a) => a.kind === 'brand-only').length
    const store: BrandSummary['store'] = b.notConnected ? 'not connected' : b.paysOnSpend ? 'pays on ad spend' : 'not checked'
    const note = !b.lastScannedAt ? 'Not scanned yet.'
      : state === 'stopped' ? `Stopped: ${stoppedHere.length === 1 ? 'the 1 ad' : `all ${n(stoppedHere.length)} ads`} that ran your videos here ${stoppedHere.length === 1 ? 'has' : 'have'} stopped, the last seen running on ${dayWords(lastStopped as string)}. None runs now${b.complete ? '' : `, as far as the last scan read (${b.incompleteWhy || 'it stopped early'})`}.`
      : !mineHere.length ? `No ads running your videos were found${b.complete ? '' : `, but the scan was not complete (${b.incompleteWhy || 'it stopped early'})`}.`
        : b.notConnected ? `${plural(mineHere.length, 'ad')} send buyers to a store you marked as not connected to Trybe, so their sales may not be credited to you.`
          : withMyId === mineHere.length ? `${plural(mineHere.length, 'ad')}, and every link carries your Trybe ID.`
            : `${plural(mineHere.length, 'ad')}; ${[
              off ? `${n(off)} of them ${off === 1 ? 'has' : 'have'} a link that does not carry your Trybe ID, so sales from ${off === 1 ? 'it' : 'them'} pay you nothing` : '',
              learned ? `${n(learned)} ${learned === 1 ? 'carries' : 'carry'} a Trybe ID MVP saw only on ads with your name, which TRYBE has not confirmed as yours` : '',
              pictured ? `${n(pictured)} ${pictured === 1 ? 'is' : 'are'} the brand's own ${pictured === 1 ? 'ad' : 'ads'} whose picture is one of your videos, so ${pictured === 1 ? 'its' : 'their'} Trybe ID is taken as yours, which TRYBE has not confirmed` : '',
              hidden ? `MVP could not see the link of ${n(hidden)} (no link on the card, or a short link)` : '',
            ].filter(Boolean).join('; ')}.`
    return {
      brandKey: b.brandKey, name: b.name, active: mineHere.length, withMyId, learned, pictured, hidden, brandPage,
      firstStart: starts[0] ?? null, lastStart: starts[starts.length - 1] ?? null,
      landings: Array.from(land.entries()).map(([page, k]) => ({ page, ads: k })).sort((x, y) => y.ads - x.ads),
      store, tracking: { creatorAds: b.creatorAds, withId: b.creatorAdsWithId, share, low: share != null && share < LOW_TRACKING && !b.paysOnSpend },
      lastScannedAt: b.lastScannedAt, complete: b.complete, note,
      state, stopped: stoppedHere.length, lastStopped,
    }
  }).sort((x, y) => STATE_ORDER[x.state] - STATE_ORDER[y.state] || y.active - x.active || x.name.localeCompare(y.name))

  const alerts: Alert[] = []
  for (const b of brands) {
    const here = active.filter((a) => a.brandKey === b.brandKey)
    const name = b.name
    const noId = here.filter((a) => a.kind === 'partnership-mine' && a.idState === 'none')
    if (noId.length) alerts.push({ brandKey: b.brandKey, kind: 'no-id', brand: name, ids: noId.map((a) => a.libraryId), text: `${name} runs ${plural(noId.length, 'ad')} with your name whose link does not carry your Trybe ID, so Trybe cannot credit their sales to you.`, next: `Ask ${name} to relaunch ${noId.length === 1 ? 'it' : 'them'} with your Trybe link.` })
    const otherId = here.filter((a) => a.kind === 'partnership-mine' && a.idState === 'other')
    if (otherId.length) alerts.push({ brandKey: b.brandKey, kind: 'other-id', brand: name, ids: otherId.map((a) => a.libraryId), text: `${name} runs ${plural(otherId.length, 'ad')} with your name whose link carries a Trybe ID that is not among the videos TRYBE lists for you there.`, next: `Check the IDs in Trybe, then ask ${name} to relaunch ${otherId.length === 1 ? 'it' : 'them'} with your Trybe link.` })
    // No link shown, or a short link: unknown, never "no Trybe ID" (a red alert would be a guess).
    const hid = here.filter((a) => a.kind === 'partnership-mine' && a.idState === 'hidden')
    if (hid.length) {
      const short = hid.filter((a) => a.landingDomain).length
      const one = hid.length === 1
      alerts.push({ brandKey: b.brandKey, kind: 'hidden-link', brand: name, ids: hid.map((a) => a.libraryId), text: `${name} runs ${plural(hid.length, 'ad')} with your name whose link MVP could not see (${short === hid.length ? (one ? 'a short link' : 'short links') : short ? 'no link on the card, or a short link' : 'no link on the card'}), so whether ${one ? 'it carries' : 'they carry'} your Trybe ID is not known.`, next: `Open ${one ? 'it' : 'them'} in Meta's Ad Library to read the link without clicking it. If you cannot tell, ask ${name} which Trybe link ${one ? 'it uses' : 'they use'}.` })
    }
    if (b.notConnected && here.length) alerts.push({ brandKey: b.brandKey, kind: 'not-connected', brand: name, ids: here.map((a) => a.libraryId), text: `${plural(here.length, 'ad')} at ${name} send buyers to a store you marked as not connected to Trybe.`, next: `Ask ${name} to connect that store to Trybe, or to credit the orders by hand.` })
    const fromPage = here.filter((a) => a.kind === 'brand-only')
    if (fromPage.length) {
      const byPicture = fromPage.filter((a) => a.idState === 'picture').length
      alerts.push({ brandKey: b.brandKey, kind: 'brand-page', brand: name, ids: fromPage.map((a) => a.libraryId), text: `${name} runs ${plural(fromPage.length, 'of your videos', 'of your videos')} from its own page, under its own name.`, next: fromPage.every((a) => a.idState === 'mine') ? 'This is normal. Commission still comes through the Trybe ID in the link, and these links carry yours.'
        : byPicture === fromPage.length ? `This is normal. Commission still comes through the Trybe ID in the link. MVP knows ${byPicture === 1 ? 'this ad is' : 'these ads are'} yours because ${byPicture === 1 ? 'its picture is' : 'their pictures are'} one of your videos; TRYBE has not confirmed ${byPicture === 1 ? 'its ID' : 'their IDs'}, so check the earnings on Trybe for this brand.`
          : 'This is normal. Commission still comes through the Trybe ID in the link. Some of these links carry an ID MVP saw on ads with your name or matched by picture, which TRYBE has not confirmed as yours.' })
    }
    const fresh = here.filter((a) => a.isNew)
    if (fresh.length) alerts.push({ brandKey: b.brandKey, kind: 'new', brand: name, ids: fresh.map((a) => a.libraryId), text: `${name} started ${plural(fresh.length, 'new ad')} with your videos since the last scan.`, next: 'Nothing to do. Watch the earnings on Trybe for this brand.' })
    const ended = mine.filter((a) => a.brandKey === b.brandKey && a.stoppedOn && b.lastScannedAt && a.stoppedOn >= (b.prevScannedAt ?? '').slice(0, 10))
    if (ended.length && b.prevScannedAt) {
      const allGone = !here.length
      alerts.push({ brandKey: b.brandKey, kind: 'stopped', brand: name, ids: ended.map((a) => a.libraryId),
        text: allGone ? `${name} stopped: ${ended.length === 1 ? 'the ad' : `all ${n(ended.length)} ads`} running your videos there stopped since the last scan, and none runs now.` : `${plural(ended.length, 'ad')} at ${name} stopped running since the last scan.`,
        next: allGone ? 'Nothing to do, unless the brand told you it would keep running them. If it did, ask whether the ads are paused or ended.' : 'Nothing to do, unless the brand told you it would keep running them.' })
    }
    const sum = summaries.find((x) => x.brandKey === b.brandKey)
    if (sum?.tracking.low) alerts.push({ brandKey: b.brandKey, kind: 'low-tracking', brand: name, ids: [], text: `Only ${n(b.creatorAdsWithId)} of ${n(b.creatorAds)} creators' ads at ${name} carry a Trybe ID.`, next: 'Before you make more for this brand, ask how it credits sales from ads that do not carry a Trybe link.' })
    if (b.otherAdvertisers.length) alerts.push({ brandKey: b.brandKey, kind: 'other-pages', brand: name, ids: [], text: `${b.otherAdvertisers.map((x) => x.name).join(', ')} also advertise${b.otherAdvertisers.length === 1 ? 's' : ''} for ${name}'s store and ${b.otherAdvertisers.length === 1 ? 'was' : 'were'} not read page by page.`, next: 'Add those pages to this brand in Settings so the next scan reads them too.' })
    if (b.lastScannedAt && !b.complete) alerts.push({ brandKey: b.brandKey, kind: 'incomplete', brand: name, ids: [], text: `The last scan of ${name} was not complete: ${b.incompleteWhy || 'it stopped early'}. No ad was called stopped from it.`, next: 'Scan again tomorrow.' })
  }
  const rank: Record<AlertKind, number> = { 'not-connected': 0, 'no-id': 1, 'other-id': 2, 'hidden-link': 3, 'low-tracking': 4, 'other-pages': 5, incomplete: 6, new: 7, stopped: 8, 'brand-page': 9 }
  alerts.sort((x, y) => rank[x.kind] - rank[y.kind] || x.brand.localeCompare(y.brand))

  const onNameAds = new Set(ads.filter((a) => a.kind === 'partnership-mine' && a.trybeVideoId).map((a) => a.trybeVideoId as string))
  const hows = (['link', 'short-id', 'id-start'] as IdFrom[]).filter((h) => videos.some((x) => x.from === h))
  const idCheck: IdCheck = {
    onNameAds: onNameAds.size, fromTrybe: fromTrybe.size,
    both: Array.from(onNameAds).filter((id) => fromTrybe.has(id)).length,
    fromAds: videos.filter((x) => x.from === 'ad').length,
    trybeHow: hows[0] ?? null,
    startMatches, proven, provenBy, cutBrands: cut.size, contradiction, misses, pageAgree, pageDiffer, ruleWrong,
    pageLinks: pageLinks.length, pictureIds: picIds.size, pictureAgree, pictureDiffer,
  }
  // The starts of TRYBE video ids that nothing has proven are the link IDs: guesses, counted apart.
  const guessedIds = proven ? 0 : videos.filter((v) => v.from === 'id-start' && fromTrybe.has(v.trybeId)).length
  return {
    ads, brands: summaries, idCheck,
    unmatched: Array.from(unmatchedBy.values()).map((u) => ({ brand: u.brand, trybeIds: Array.from(u.ids).sort(), ads: u.ads })),
    alerts,
    totals: { stoppedBrands: summaries.filter((x) => x.state === 'stopped').length, active: active.length, withMyId: active.filter((a) => a.idState === 'mine').length, learned: active.filter((a) => a.idState === 'learned').length, pictured: active.filter((a) => a.idState === 'picture').length, hidden: active.filter((a) => a.idState === 'hidden').length, brands: summaries.filter((x) => x.active > 0).length, brandPage: active.filter((a) => a.kind === 'brand-only').length, stopped: mine.filter((a) => a.stoppedOn).length, myVideoIds: Math.max(0, myIds.size - guessedIds), guessedIds, picturedIds: picIds.size },
  }
}

/** The line said after one brand's scan: what was read, what is the member's,
 *  and whether the scan was complete. Failure never reads like success. */
export function scanLine(name: string, c: ScanCounts, o: { complete: boolean; why: string | null; stopped: number; newAds: number; error?: string | null; memberNames?: string[]; learned?: number }): string {
  if (o.error && !c.read) return `${name}: not read (${o.error}).`
  const parts = [`${name}: ${n(c.read)} ads read`]
  // Creators' ads seen at all: none of 1,000 ads read as "<Creator> with
  // <Brand>" says the cards were not read right, not that there are none.
  parts.push(`${n(c.creatorAds)} by creators (${n(c.creatorAdsWithId)} carry a Trybe ID)`)
  const names = (o.memberNames ?? []).filter(Boolean)
  parts.push(c.mine ? `${n(c.mine)} with your name (${n(c.mineWithId)} carry a Trybe ID)` : names.length ? `none with your name (${names.join(', ')})` : 'none with your name (no Meta name set)')
  if (o.learned) parts.push(`${n(o.learned)} new Trybe ${o.learned === 1 ? 'ID' : 'IDs'} of yours learned from them`)
  if (c.brandPageMine) parts.push(`${n(c.brandPageMine)} from the brand's own page with your Trybe ID`)
  if (o.newAds) parts.push(`${n(o.newAds)} new`)
  if (o.stopped) parts.push(`${n(o.stopped)} stopped`)
  const tail = o.complete ? '' : ` Not complete: ${o.why || 'it stopped early'}, so no ad was called stopped.`
  return `${parts.join(', ')}.${tail}`
}

/** The landing page without the Trybe ID, to open from MVP: a visit from MVP
 *  is never counted as a click on the member's video (spec section 9). */
export function withoutTrybeId(url: string | null): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    if (!/^https?:$/.test(u.protocol)) return null
    // A short link or a Trybe redirect may carry the ID where MVP cannot see
    // it: never opened from MVP at all.
    if (linkHidden(u.hostname)) return null
    // Any case, in the query or after the #: trybeIdIn reads both.
    for (const k of Array.from(u.searchParams.keys())) if (k.toLowerCase() === 'trybe') u.searchParams.delete(k)
    if (/trybe=/i.test(u.hash)) {
      const h = new URLSearchParams(u.hash.slice(1))
      for (const k of Array.from(h.keys())) if (k.toLowerCase() === 'trybe') h.delete(k)
      const left = h.toString()
      u.hash = left ? `#${left}` : ''
    }
    const out = u.toString()
    // Never a link that still carries an ID MVP reads as a Trybe ID.
    return trybeIdIn(out) ? null : out
  } catch { return null }
}

/** A Library ID's own page in the Ad Library. */
export function adLibraryAdUrl(libraryId: string): string {
  return `https://www.facebook.com/ads/library/?id=${encodeURIComponent(libraryId)}`
}

/** A Meta page id from a pasted Ad Library address (view_all_page_id=...) or the bare number. */
export function pageIdOf(v: string): string | null {
  const t = String(v || '').trim()
  if (/^\d{5,30}$/.test(t)) return t
  const m = /[?&]view_all_page_id=(\d{5,30})/.exec(t)
  return m ? m[1] : null
}

/** A brand's key: its TRYBE id when known, else its name. */
export function brandKeyOf(b: { brandId?: string | null; name: string }): string {
  return b.brandId ? `t:${String(b.brandId).slice(0, 80)}` : `n:${normName(b.name).slice(0, 80)}`
}

// ── WHAT A SCAN SAYS, AND WHAT IT SENDS (Seb's first scan, 2026-12-15) ──────

/** The cards sent to MVP, only what MVP uses. Kings Loot's 2,398 cards, sent
 *  whole, never reached MVP: words and pictures go only for cards that can be
 *  the member's (their name on it, or a Trybe ID in its link), at most two
 *  links each, and the page link only on brand-page cards (their other
 *  pages). Every card still goes, for the counts. Pure. */
export function slimCards(raw: unknown[], memberNames: string[]): AdCardIn[] {
  const out: AdCardIn[] = []
  for (const r of raw) {
    const c = cleanCard(r)
    if (!c) continue
    const kind = kindOf(c.header, memberNames).kind
    // Sent as the page each link leads to (Meta's wrapper opened, which
    // also makes it shorter), Facebook's own pages left out.
    const links = c.links
      .map((l) => outsideLink(l)?.real ?? null)
      .filter((l): l is string => !!l)
      .map((l) => ({ l, t: trybeIdIn(l) }))
      .sort((a, b) => (b.t ? 1 : 0) - (a.t ? 1 : 0))
      .slice(0, 2).map((x) => x.l.slice(0, 800))
    const maybeMine = kind === 'partnership-mine' || links.some((l) => trybeIdIn(l))
    out.push({
      id: c.id, header: c.header, started: c.started, links, via: c.via, grouped: c.grouped, cta: c.cta,
      text: maybeMine ? c.text : null, media: maybeMine ? c.media : null, pageHref: kind === 'brand-only' ? c.pageHref : null,
    })
  }
  return out
}

/** The fingerprints SCOUT sent with a brand's scan (1.74.0), as the brand's
 *  own ads carrying a Trybe ID and the member's videos, for lib/ad-picture.
 *  An ad SCOUT sent that is not a brand-page ad with a Trybe ID is dropped
 *  here too. Pure. */
export function pictureInputs(raw: unknown, cards: AdCardIn[], memberNames: string[]): { ads: PicAd[]; videos: PicVideo[] } {
  const r = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const byId = new Map(cards.map((c) => [c.id, c]))
  const ads: PicAd[] = []
  const seen = new Set<string>()
  for (const a of (Array.isArray(r.ads) ? r.ads : []).slice(0, 400)) {
    const x = a && typeof a === 'object' ? a as Record<string, unknown> : {}
    const id = typeof x.id === 'string' ? x.id : ''
    const c = byId.get(id)
    const h = cleanPicHash(x.h)
    if (!c || !h || seen.has(id) || kindOf(c.header, memberNames).kind !== 'brand-only') continue
    const t = landingOf(c.links).trybeId
    if (!t) continue
    seen.add(id)
    ads.push({ libraryId: id, trybeId: t, h })
  }
  const videos: PicVideo[] = []
  for (const v of (Array.isArray(r.thumbs) ? r.thumbs : []).slice(0, 500)) {
    const x = v && typeof v === 'object' ? v as Record<string, unknown> : {}
    const sid = typeof x.sid === 'string' ? x.sid.trim().slice(0, 80) : ''
    const h = cleanPicHash(x.h)
    if (sid && h) videos.push({ submissionId: sid, h })
  }
  return { ads, videos }
}

const PAGE_WHY: Record<string, string> = {
  'not-found': 'Meta suggested no advertiser with that name',
  'no-advertiser-named-so': 'Meta suggested no advertiser with that name',
  'several-advertisers-named-so': 'more than one advertiser has that name',
  'no-suggestions': 'Meta showed no suggestions',
  'no-search-box': "SCOUT did not find Meta's search box",
  'could-not-look': 'SCOUT could not look',
  'no-name': 'the brand has no name to look for',
}
const SCOUT_WHY: Record<string, string> = {
  'no-access': 'SCOUT was not allowed to open Facebook',
  'mvp-page-closed': 'this page stopped asking, so SCOUT stopped',
  stopped: 'you pressed Stop',
  'page-not-read': "SCOUT could not read Meta's page",
  'meta-blocked': 'Meta stopped showing ads to this browser for now',
}
/** SCOUT's reason in words. Pure. */
export function scoutWhyWords(code: string | null | undefined): string {
  const c = String(code || '')
  if (!c) return 'SCOUT did not say why'
  if (SCOUT_WHY[c]) return SCOUT_WHY[c]
  const lang = /^not-english \((.+)\)$/.exec(c)
  if (lang) return `Facebook is showing in another language (${lang[1]}); switch it to English and scan again`
  return c
}

export interface BrandScanResult { cards: unknown[]; error?: string | null; pageIds: string[]; pageFrom?: string | null; pageWhy?: string | null; searched?: string | null; searchNote?: string | null }

/** Meta said "No ads match" for a brand an earlier scan read ads at: Meta
 *  may be holding results back from this browser, so it is never said as
 *  "this brand has no ads". Pure. */
export function heldBack(r: BrandScanResult, readBefore: number): boolean {
  // Any empty read of a brand that had ads before: Meta's "No ads match", or
  // no ads and no message at all (Seb, 2026-12-15: NOBL, read with 1,324 ads
  // that morning, showed neither), whether its page or only the search was read.
  return !r.cards.length && !r.error && readBefore > 0
}

/** What is said about the brand's page and the search, after the line MVP
 *  writes about the ads. Pure. */
export function scanNote(name: string, r: BrandScanResult, readBefore = 0): string {
  const said: string[] = []
  const ids = r.pageIds.join(', ')
  // Held back: Meta's empty name suggestions say nothing about the brand's
  // page, so no "not found" and nothing for the member to add.
  if (heldBack(r, readBefore)) return !r.pageIds.length && r.pageWhy ? "Meta's advertiser suggestions came back empty too, which fits." : ''
  if (r.pageIds.length && r.pageFrom === 'cards') said.push(`Its Meta page (${ids}) was found from its ads and read.`)
  else if (r.pageIds.length && r.pageFrom === 'suggestion') said.push(`Its Meta page (${ids}) was found in Meta's suggestions and read.`)
  else if (!r.pageIds.length && r.searched) said.push(`Its Meta page was not found (${PAGE_WHY[String(r.pageWhy || '')] || r.pageWhy || 'no advertiser link with its name on its ads'}), so only the search for "${r.searched}" was read. SCOUT looks for it again at the next scan.`)
  // With no cards at all, the line before it already says so.
  if (r.searchNote === 'no-ads' && r.cards.length) said.push(`Meta's search for "${r.searched || name}" said "No ads match"; the ads above came from its page.`)
  return said.join(' ')
}

/** The line for a brand where SCOUT read no cards: never "no ads" unless Meta
 *  said so. Nothing is saved, so it can be scanned again. Pure. */
export function emptyScanLine(name: string, r: BrandScanResult, readBefore = 0): string {
  const lead = r.error ? `${name}: not read (${scoutWhyWords(r.error)}).`
    : heldBack(r, readBefore) ? `${name}: ${r.searchNote === 'no-ads' ? `Meta's search for "${r.searched || name}" said "No ads match"` : "Meta's Ad Library showed no ads for it and no message"}, yet an earlier scan read ${n(readBefore)} of its ads. Meta may be holding results back from this browser for now.`
    : r.searchNote === 'no-ads' && !r.pageIds.length ? `${name}: Meta's search for "${r.searched || name}" said "No ads match", and no page of its was found.`
      : `${name}: Meta's Ad Library showed no ads for it, and no message saying why.`
  return `${lead} Nothing was saved, so it can be scanned again.`
}

/** What the page says while no ad is tied to the member: whether nothing
 *  was found because nothing could be read, or because nothing read was
 *  theirs. A page of zeros looks the same either way (Seb, 2026-12-15: "this
 *  doesn't work at all right?"). Pure. */
export function nothingFoundLine(o: { watched: number; read: number; brandsRead: number; names: string[] }): string {
  if (!o.watched) return 'No brand scanned yet. Press Scan my ads to read your brands’ ads in Meta’s Ad Library.'
  if (!o.read) return `No ad found yet, because no scan has read any ads yet (${n(o.watched)} ${o.watched === 1 ? 'brand' : 'brands'} watched). Until one does, Ad Watch cannot say whether your videos run as ads.`
  const lead = `None of the ${n(o.read)} ads read at ${n(o.brandsRead)} ${o.brandsRead === 1 ? 'brand' : 'brands'} is tied to you yet.`
  return o.names.length
    ? `${lead} An ad is tied to you when it says "${o.names[0]} with" the brand, or when its link carries one of your Trybe IDs.`
    : `${lead} No Meta name is set in Settings, so only a Trybe ID in an ad’s link can tie it to you.`
}

/** Whether MVP's video IDs are the ones in the ads' links, in words. Null
 *  until an ad with the member's name has shown an ID. Pure. */
export function idCheckLine(c: AdWatchView['idCheck']): { text: string; ok: boolean } | null {
  const cutWords = c.cutBrands ? ` At ${c.cutBrands === 1 ? '1 brand' : `${n(c.cutBrands)} brands`}, TRYBE's list of your videos may leave some out, so an unknown ID there stays amber.` : ''
  const vids = (k: number) => (k === 1 ? '1 video' : `${n(k)} videos`)
  if (c.provenBy === 'page') return { text: `Your Trybe link IDs are proven. TRYBE's own page for ${vids(c.pageAgree ?? 0)} shows its Trybe link, and its ID is the first 8 characters of the video's TRYBE id, which is how TRYBE makes each video's link. So the ${n(c.fromTrybe)} video IDs read from your TRYBE are the IDs your links carry.${cutWords}`, ok: true }
  if (c.provenBy === 'picture') return { text: `Your Trybe link IDs are proven. ${c.pictureAgree === 1 ? 'A brand-page ad whose picture is one of your videos carries' : `${n(c.pictureAgree ?? 0)} brand-page ads whose pictures are your videos carry`} the first 8 characters of that video's TRYBE id as ${c.pictureAgree === 1 ? 'its' : 'their'} Trybe ID, which is how TRYBE makes each video's link. So the ${n(c.fromTrybe)} video IDs read from your TRYBE are the IDs your links carry.${cutWords}`, ok: true }
  if (c.ruleWrong && (c.pageDiffer ?? 0) > 0) return { text: `TRYBE's own page for ${vids(c.pageDiffer ?? 0)} shows a Trybe link whose ID is not the start of the video's TRYBE id, so the start of each video id is not your link ID. MVP uses only the ${n(c.fromTrybe)} link IDs read from TRYBE, the IDs matched by picture and the IDs on ads with your name.${cutWords}`, ok: false }
  if (c.ruleWrong) return { text: `${n(c.pictureDiffer ?? 0)} brand-page ads whose pictures are your videos carry Trybe IDs that are not the start of those videos' TRYBE ids, and no ad read carries one that is. So the start of each video id is not your link ID, and MVP no longer counts those guesses. It uses the ${n(c.pictureIds ?? 0)} IDs matched by picture${c.fromTrybe ? `, the ${n(c.fromTrybe)} read from TRYBE` : ''} and the IDs on ads with your name.${cutWords}`, ok: false }
  if ((c.pageAgree ?? 0) > 0 && (c.pageDiffer ?? 0) > 0) return { text: `TRYBE's own pages disagree: for ${vids(c.pageAgree ?? 0)} the link's ID is the start of the video's TRYBE id, for ${vids(c.pageDiffer ?? 0)} it is not. So MVP keeps the IDs from the start of each video id as a guess.`, ok: false }
  if (c.provenBy === 'yours') return { text: `Your Trybe link IDs are proven. ${c.startMatches === 1 ? 'A Trybe ID on an ad at one of your brands is' : `${n(c.startMatches ?? 0)} Trybe IDs on ads at your brands are`} the first 8 characters of one of your TRYBE video ids there, which is how TRYBE makes each video's link. So the ${n(c.fromTrybe)} video IDs read from your TRYBE are the IDs your links carry.${cutWords}`, ok: true }
  if (c.provenBy === 'trybe') return { text: `TRYBE makes each video's link from the first 8 characters of its TRYBE video id. MVP proved it from ads that show creators' names, so the ${n(c.fromTrybe)} video IDs read from your TRYBE are the IDs your links carry.${cutWords}`, ok: true }
  if (c.contradiction) return { text: `Ads from other creators prove TRYBE makes each video's link from the first 8 characters of its TRYBE video id, but ${c.misses === 1 ? 'a Trybe ID' : `${n(c.misses ?? 0)} Trybe IDs`} on ads with your name, at brands whose list of your videos MVP read whole, ${c.misses === 1 ? 'is' : 'are'} none of your videos there. So MVP does not count your IDs as proven yet: check one of those ads' links against your videos in Trybe.`, ok: false }
  if (c.pictureIds) return { text: `MVP knows ${c.pictureIds === 1 ? '1 of your Trybe IDs' : `${n(c.pictureIds)} of your Trybe IDs`} by picture: ${c.pictureIds === 1 ? 'a brand-page ad whose picture is' : 'brand-page ads whose pictures are'} one of your videos. Those ads count as yours, in amber, because TRYBE has not confirmed the IDs. ${c.trybeHow === 'id-start' ? 'The start of each TRYBE video id is still only a guess at your link IDs.' : ''}`.trim(), ok: false }
  if (!c.onNameAds) {
    return c.trybeHow === 'id-start' && c.fromTrybe
      ? { text: `MVP read ${n(c.fromTrybe)} video IDs from TRYBE, but only as the start of each TRYBE video id, which may not be the ID in your ad links. The first ad with your name will show whether they are.`, ok: false }
      : null
  }
  if (c.both) return { text: `${n(c.both)} of the ${n(c.onNameAds)} Trybe IDs on ads with your name are among the video IDs read from TRYBE, so those IDs are right.`, ok: true }
  if (!c.fromTrybe) return { text: `MVP read no video IDs from TRYBE, so it uses the ${n(c.fromAds)} Trybe ${c.fromAds === 1 ? 'ID' : 'IDs'} found on ads with your name, which TRYBE has not confirmed as yours.`, ok: false }
  return { text: `None of the ${n(c.onNameAds)} Trybe IDs on ads with your name is among the ${n(c.fromTrybe)} video IDs read from TRYBE, so those are not the IDs in your links. MVP uses the ${n(c.fromAds)} IDs from your own ads instead.`, ok: false }
}

/** What TRYBE's own pages said about each video's Trybe link, for the Paid
 *  link check that reads them. `read` pages read, `links` that showed one,
 *  `agree` whose ID is the start of the video's TRYBE id. Pure. */
export function pageLinkLine(c: { read: number; links: number; agree: number }): { text: string; ok: boolean } | null {
  if (!c.read) return null
  const vids = (k: number) => (k === 1 ? '1 video' : `${n(k)} videos`)
  const differ = c.links - c.agree
  if (!c.links) return { text: `TRYBE's own page for the ${vids(c.read)} read carries no Trybe link MVP can find, so Ad Watch keeps checking your video IDs against ads.`, ok: false }
  if (!differ) return { text: `TRYBE's own page for ${vids(c.links)} shows its Trybe link, and each link's ID is the first 8 characters of the video's TRYBE id. That is how TRYBE makes your links, so Ad Watch counts your video IDs as proven.`, ok: true }
  if (!c.agree) return { text: `TRYBE's own page for ${vids(c.links)} shows its Trybe link, and its ID is not the start of the video's TRYBE id. So Ad Watch uses the link IDs read from TRYBE's pages, not the start of each video id.`, ok: false }
  return { text: `TRYBE's own pages disagree: for ${vids(c.agree)} the link's ID is the start of the video's TRYBE id, for ${vids(differ)} it is not. Ad Watch keeps the IDs from the start of each video id as a guess.`, ok: false }
}

// ── THE .XLSX EXPORT (the audit spreadsheet's tabs) ──────────────────────────

type XCell = string | number | null | { text: string; link: string }

const RULE_WORDS: Record<MatchRule, string> = { 'trybe-id': 'Your Trybe video ID in the link', header: 'Your name on the ad' }
const ID_WORDS: Record<ShownAd['idState'], string> = { mine: 'Yes, yours', learned: 'An ID seen only on ads with your name, not confirmed by TRYBE', picture: 'An ID on an ad whose picture is one of your videos, not confirmed by TRYBE', other: 'Another Trybe ID', unknown: 'A Trybe ID MVP cannot tie to you yet', none: 'No', hidden: 'Not known: no link on the card, or a short link' }

/** The sheets of the export, from the view. `scannedOn` for the Read me. */
export function adWatchSheets(view: AdWatchView, o: { memberNames: string[]; scannedOn: string | null }): Array<{ name: string; rows: XCell[][]; widths: number[] }> {
  const mine = view.ads.filter((a) => a.rule && !a.stoppedOn)
  const adRow = (a: ShownAd): XCell[] => [
    a.brandName,
    a.trybeVideoId ?? '',
    a.video?.product ?? '',
    { text: a.libraryId, link: adLibraryAdUrl(a.libraryId) },
    a.startedOn ?? '',
    a.daysRunning ?? '',
    // Linked without the Trybe ID: opening it from the sheet is not a click on the video.
    a.landingUrl ? (withoutTrybeId(a.landingUrl) ? { text: landingPage(a.landingUrl, a.landingDomain), link: withoutTrybeId(a.landingUrl)! } : landingPage(a.landingUrl, a.landingDomain)) : '',
    ID_WORDS[a.idState],
    a.kind === 'brand-only' ? "The brand's own page" : 'Partnership with your name',
    a.rule ? RULE_WORDS[a.rule] : '',
    a.adText ?? '',
    a.foundBy === 'both' ? 'Page and search' : a.foundBy === 'search' ? 'Name search only' : 'Brand page',
    a.grouped ? `Meta shows ${a.grouped} ads as this card` : '',
  ]
  const head = ['Brand', 'Trybe video ID', 'Product', 'Meta Library ID', 'Started', 'Days running', 'Landing page', 'The link carries your Trybe ID', 'Runs as', 'How MVP knows it is yours', 'Ad text (start)', 'Found by', 'Note']
  const widths = [18, 14, 24, 20, 12, 8, 40, 22, 22, 26, 50, 16, 26]
  return [
    {
      name: 'By brand',
      rows: [['Brand', 'Active ads', 'Carry your Trybe ID', 'From the brand page', 'First start', 'Last start', 'Landing pages', 'Store', "Creators' ads with a Trybe ID", 'Last scan', 'Note'],
        ...view.brands.map((b): XCell[] => [b.name, b.active, b.withMyId, b.brandPage, b.firstStart ?? '', b.lastStart ?? '', b.landings.map((l) => `${l.page} (${l.ads})`).join(', '), b.store, b.tracking.creatorAds ? `${b.tracking.withId} of ${b.tracking.creatorAds}` : '', b.lastScannedAt ? b.lastScannedAt.slice(0, 10) : 'Not scanned', b.note])],
      widths: [18, 10, 12, 12, 12, 12, 50, 18, 18, 12, 60],
    },
    { name: 'All ads', rows: [head, ...mine.sort((x, y) => x.brandName.localeCompare(y.brandName) || (x.trybeVideoId ?? '').localeCompare(y.trybeVideoId ?? '')).map(adRow)], widths },
    { name: 'Brand-page ads', rows: [head, ...mine.filter((a) => a.kind === 'brand-only').map(adRow)], widths },
    {
      name: "Brands' tracking",
      rows: [['Brand', "Creators' partnership ads", 'Carry a Trybe ID', 'Share', 'Pays on ad spend', 'Marked not connected'],
        ...view.brands.map((b): XCell[] => [b.name, b.tracking.creatorAds, b.tracking.withId, b.tracking.share == null ? 'Too few ads to say' : `${Math.round(b.tracking.share * 100)}%`, b.store === 'pays on ad spend' ? 'Yes' : '', b.store === 'not connected' ? 'Yes' : ''])],
      widths: [18, 20, 16, 16, 16, 18],
    },
    {
      name: 'Read me',
      rows: [
        ['Ad Watch, from MVP Affiliate'],
        [`Meta names searched: ${o.memberNames.join(', ') || 'none set'}`],
        [`Last scan: ${o.scannedOn ?? 'none yet'}`],
        [`${view.totals.active} active ads run your videos at ${view.totals.brands} brands; ${view.totals.withMyId} of them carry your Trybe ID.`],
        ['Read brand by brand from Meta’s public Ad Library (United States, active ads): each brand’s advertiser page, then a search for its name, merged by Library ID.'],
        ['An ad is called yours only when its link carries one of your Trybe video IDs, or it shows your name as "<your name> with <brand>".'],
        ['Meta shows no spend, views or sales for these ads. Ad Watch shows where your videos run, not what they earn.'],
        ['Only active ads can be seen, so history starts with the first scan. Meta groups some ads under one card, so a few can be missed.'],
        ['Not covered: TikTok and other networks, ads that stopped before the first scan, and brand-page ads whose link carries no Trybe ID.'],
      ],
      widths: [120],
    },
  ]
}
