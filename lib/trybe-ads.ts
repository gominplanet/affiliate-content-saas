// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// YOUR ADS, LIVE (Seb, 2026-10-14, after Rob's Oink Suite video: "build all
// 4"). Brands on TRYBE run creators' videos as ads, and TRYBE shows each
// creator how theirs do: earned, live ads, impressions, link clicks, hook
// rate, average watch time and click rate, for the last 7, 14 or 30 days.
// SCOUT 1.47.0 reads them from the creator's own signed-in TRYBE
// (GET /backend/api/creator/v2/analytics and /analytics/submissions, read
// only), and this reads the answer.
//
// TRYBE's names come from its own page code where they were seen (a video's
// metrics.thumbstopRate is the hook rate, metrics.linkCtr, metrics.avgWatched
// in seconds, metrics.avgWatchPercent, metrics.linkClicks; a row's hookRate,
// ctr and earnings). The totals were not seen, so each one is found by the
// names it is likely to have, and when TRYBE sends no total it is added up
// from the videos. A number TRYBE did not send is null, "not sent", never 0.
//
// Then the winners: the brands where your videos earn in the window and hook
// people, so the double down stage means videos that work as ads, not only
// approvals. Pure, so it is tested (scripts/test-trybe-ads).

import { trybeIdIn } from './ad-watch'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '')
const num = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'string' && v.trim() !== '') { const n = Number(v.replace(/[$,%\s]/g, '')); return Number.isFinite(n) ? n : null }
  return null
}

export const AD_PERIODS = ['7d', '14d', '30d'] as const
export type AdPeriod = typeof AD_PERIODS[number]
export const PERIOD_DAYS: Record<AdPeriod, number> = { '7d': 7, '14d': 14, '30d': 30 }

export interface AdTotals {
  earned: number | null
  liveAds: number | null
  impressions: number | null
  clicks: number | null
  /** Link click rate, in percent. */
  ctr: number | null
  /** Hook rate (TRYBE's thumbstop rate), in percent. */
  hookRate: number | null
  /** Average watch time, in seconds, and as a percent of the video. */
  avgWatchSec: number | null
  avgWatchPct: number | null
  /** What brands spent running your videos as ads. */
  spend: number | null
}
export const NO_TOTALS: AdTotals = { earned: null, liveAds: null, impressions: null, clicks: null, ctr: null, hookRate: null, avgWatchSec: null, avgWatchPct: null, spend: null }

const KEYS: Record<keyof AdTotals, string[]> = {
  earned: ['earnings', 'totalEarnings', 'earned', 'totalEarned', 'periodEarnings', 'revenue', 'payout', 'totalPayout'],
  liveAds: ['activeAds', 'liveAds', 'activeAdsCount', 'liveAdsCount', 'adsLive', 'runningAds', 'activeAdCount'],
  impressions: ['impressions', 'totalImpressions', 'views', 'totalViews'],
  clicks: ['linkClicks', 'clicks', 'totalClicks', 'totalLinkClicks'],
  ctr: ['linkCtr', 'ctr', 'clickThroughRate', 'avgCtr'],
  hookRate: ['thumbstopRate', 'hookRate', 'thumbStopRate', 'avgHookRate', 'avgThumbstopRate'],
  avgWatchSec: ['avgWatched', 'avgWatchTime', 'averageWatchTime', 'avgWatchSeconds'],
  avgWatchPct: ['avgWatchPercent', 'avgWatchPct', 'averageWatchPercent'],
  spend: ['spend', 'adSpend', 'totalSpend', 'totalAdSpend', 'amountSpent'],
}

/** The value under the first of these keys, on the object or inside its
 *  metrics, totals, summary or overview. Pure. */
const placesOf = (o: Obj): Obj[] => [o, ...['metrics', 'totals', 'summary', 'overview', 'stats', 'kpis'].map((k) => o[k]).filter(isObj)] as Obj[]

/** The first of these names in these objects, as sent. */
function rawAt(places: Obj[], keys: string[]): unknown {
  for (const key of keys) for (const p of places) {
    const k = Object.keys(p).find((n) => n.toLowerCase() === key.toLowerCase())
    if (k && p[k] != null && p[k] !== '') return p[k]
  }
  return undefined
}

function findAt(places: Obj[], keys: string[]): unknown {
  const v = rawAt(places, keys)
  // { value: 12.3 } or { current: 12.3 }, as dashboards often send.
  return isObj(v) ? (v.value ?? v.current ?? v.total ?? v.amount) : v
}

function find(o: Obj, keys: string[]): unknown {
  return findAt(placesOf(o), keys)
}

/** The answer's own object: TRYBE answers {success, data}. */
const rootOf = (json: unknown): unknown => (isObj(json) && (isObj(json.data) || Array.isArray(json.data)) ? json.data : json)

function totalsOf(o: Obj): AdTotals {
  const out = { ...NO_TOTALS }
  for (const k of Object.keys(KEYS) as Array<keyof AdTotals>) out[k] = num(find(o, KEYS[k]))
  // Earnings in cents when the key says so.
  const cents = Object.keys(o).find((k) => /earnings.*cents|cents.*earn/i.test(k))
  if (out.earned == null && cents && num(o[cents]) != null) out.earned = (num(o[cents]) as number) / 100
  return out
}

/** THE EARLIER WINDOW, from a longer one and the shorter one inside it (Seb,
 *  2026-11-29, Oink's "Today vs Yesterday": "build all five"). Yesterday is
 *  the last 2 days less today; last week is the last 14 days less this week.
 *  Counts subtract; the hook rate, click rate and average watch are worked
 *  back from the impressions, so they are close, not exact, and said so.
 *  Null where TRYBE did not give what it takes. Pure. */
export function priorTotals(longer: AdTotals, shorter: AdTotals): AdTotals {
  const minus = (a: number | null, b: number | null) => (a != null && b != null ? Math.max(0, Math.round((a - b) * 100) / 100) : null)
  const imp = minus(longer.impressions, shorter.impressions)
  const back = (rl: number | null, rs: number | null) => {
    if (rl == null || rs == null || longer.impressions == null || shorter.impressions == null || !imp) return null
    return Math.max(0, Math.round(((rl * longer.impressions - rs * shorter.impressions) / imp) * 10) / 10)
  }
  const clicks = minus(longer.clicks, shorter.clicks)
  return {
    earned: minus(longer.earned, shorter.earned), liveAds: null, impressions: imp, clicks,
    ctr: clicks != null && imp ? Math.round((clicks / imp) * 1000) / 10 : back(longer.ctr, shorter.ctr),
    hookRate: back(longer.hookRate, shorter.hookRate), avgWatchSec: back(longer.avgWatchSec, shorter.avgWatchSec), avgWatchPct: back(longer.avgWatchPct, shorter.avgWatchPct),
    spend: minus(longer.spend, shorter.spend),
  }
}

/** How much a number moved, in percent of what it was before; null when
 *  either side is missing or it was 0 before. Pure. */
export function changePct(now: number | null, before: number | null): number | null {
  if (now == null || before == null || before === 0) return null
  return Math.round(((now - before) / before) * 1000) / 10
}

/** The comparisons the strip offers, and the TRYBE windows each one reads.
 *  Only windows TRYBE gives (AD_PERIODS): it answers 400 to a day ('1d' and
 *  '2d'), so "today vs yesterday" was never read, for anyone (Seb,
 *  2026-12-01: "why would this notice happen?"). */
export const COMPARES = [
  { id: 'week', label: 'This week vs last', now: '7d', longer: '14d' },
] as const
export type CompareId = typeof COMPARES[number]['id']

/** GET /backend/api/creator/v2/analytics?period=: the creator's totals. */
export function readAdTotals(json: unknown): AdTotals {
  const root = rootOf(json)
  return isObj(root) ? totalsOf(root) : { ...NO_TOTALS }
}

export interface AdVideo extends AdTotals {
  id: string
  title: string | null
  brand: string | null
  brandId: string | null
  thumbnail: string | null
  /** Running as an ad now, when TRYBE says. */
  live: boolean | null
  /** When the video was sent (TRYBE's createdAt), and the ad platforms TRYBE
   *  lists for it (Paid link check, Seb's screenshot, 2026-12-15: a row
   *  carries createdAt and platforms[], with no clicks). Absent when not sent. */
  createdAt?: string | null
  platforms?: string[] | null
}

/** GET /backend/api/creator/v2/analytics/submissions?period=&sort=earnings
 *  (sort is required: earnings or hook): one entry per
 *  video, with its results. Pure. */
/** The list of videos in an answer, wherever TRYBE put it: the answer
 *  itself, its data, a named list in it, or any list of objects one level
 *  down. Pure. */
export function adVideoRows(json: unknown): unknown[] {
  const root = rootOf(json)
  if (Array.isArray(root)) return root
  if (!isObj(root)) return []
  const named = [root.items, root.submissions, root.videos, root.data, root.results, root.rows, root.ads].find(Array.isArray) as unknown[] | undefined
  if (named) return named
  return (Object.values(root).find((v) => Array.isArray(v) && v.some(isObj)) as unknown[] | undefined) || []
}

export function readAdVideos(json: unknown): AdVideo[] {
  const list = adVideoRows(json)
  const out: AdVideo[] = []
  list.forEach((raw, i) => {
    if (!isObj(raw)) return
    const sub = isObj(raw.submission) ? raw.submission : isObj(raw.video) ? raw.video : null
    const brand = isObj(raw.brand) ? raw.brand : isObj(sub?.brand) ? sub!.brand as Obj : null
    const meta = isObj(raw.metadata) ? raw.metadata : isObj(sub?.metadata) ? sub!.metadata as Obj : null
    const brandId = str(raw.brandId ?? raw.brand_id ?? brand?.id ?? sub?.brandId) || null
    // A row with no id TRYBE named but with results is still a video: it
    // gets one from its place in the list. A row with neither is skipped.
    const results = totalsOf(raw)
    const named = str(raw.id ?? raw.submissionId ?? raw.submission_id ?? raw._id ?? raw.videoId ?? raw.adId ?? raw.creativeId ?? sub?.id)
    if (!named && !Object.values(results).some((x) => x != null)) return
    const id = named || `${brandId || 'video'}-${i + 1}`
    const liveRaw = raw.isActive ?? raw.active ?? raw.isLive ?? raw.live ?? raw.hasActiveAds ?? raw.activeAd
    const liveCount = num(raw.activeAds ?? raw.liveAds)
    out.push({
      ...results,
      id,
      title: str(raw.title ?? raw.caption ?? sub?.title ?? meta?.title ?? raw.productName ?? (isObj(raw.product) ? raw.product.title ?? raw.product.name : '')) || null,
      brand: str(raw.brandName ?? raw.brand_name ?? brand?.name ?? sub?.brandName) || null,
      brandId,
      thumbnail: str(raw.thumbnailUrl ?? raw.thumbnail ?? meta?.thumbnailUrl ?? sub?.thumbnailUrl) || null,
      live: typeof liveRaw === 'boolean' ? liveRaw : liveCount != null ? liveCount > 0 : null,
      createdAt: dateOf(raw.createdAt ?? raw.created_at ?? sub?.createdAt ?? raw.submittedAt),
      platforms: platformsOf(raw.platforms ?? sub?.platforms),
    })
  })
  return out
}

/** A date TRYBE sent, as ISO, or null when it is not a date. Pure. */
function dateOf(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? new Date(v > 1e12 ? v : v * 1000).toISOString() : ''
  if (!s) return null
  const t = Date.parse(s)
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

/** The ad platforms TRYBE lists for a video: names, or objects with one.
 *  An empty list stays empty (TRYBE listed none); not sent is null. Pure. */
function platformsOf(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null
  return Array.from(new Set(v.map((p) => (isObj(p) ? str(p.name ?? p.platform ?? p.key ?? p.id) : str(p)).toLowerCase()).filter(Boolean))).slice(0, 12)
}

/** ONE VIDEO'S OWN NUMBERS, from its page on TRYBE (GET
 *  /backend/api/creator/v2/submissions/<id>/analytics, allowed by SCOUT since
 *  1.47.0 and first read for the Paid link check, Seb, 2026-12-15). The list
 *  of videos sends no link clicks; TRYBE's panel for one video shows link
 *  clicks, orders and whether it is Trybe tracked. The answer was never seen
 *  before, so each number is found by the names it is likely to have, and
 *  its field names are kept (never values) to say what came when one is
 *  missing. A number not sent is null, never 0. Pure. */
export interface VideoNumbers extends AdTotals {
  /** Orders TRYBE attributes to the video. */
  orders: number | null
  /** Sales TRYBE attributes to it, in dollars. */
  sales: number | null
  /** TRYBE's own "Trybe tracked": true, false, or not sent. */
  tracked: boolean | null
  /** Field names of the answer, one level down. */
  shape: string | null
  /** The video's own Trybe link ID, when its page carries one link (round 2, Seb, 2026-12-17). */
  trybeId: string | null
  /** TRYBE's own words on the video's tracking card (videoSheet.tracked.label), as sent. */
  trackedWords: string | null
  /** What videoSheet, byPlatform and spendSummary hold, three levels down,
   *  as field names and kinds ("tracked: yes/no"), never a value. */
  deepShape: string | null
}

const ORDER_KEYS = ['orders', 'totalOrders', 'orderCount', 'ordersCount', 'attributedOrders', 'trackedOrders', 'trybeOrders', 'numOrders']
const SALES_KEYS = ['sales', 'totalSales', 'gmv', 'totalGmv', 'salesAmount', 'attributedSales', 'trackedSales', 'trybeSales']
const TRACKED_KEYS = ['trybeTracked', 'isTrybeTracked', 'isTracked', 'tracked', 'trackingEnabled', 'hasTracking', 'isTrackingEnabled']
const TRACKING_WORD_KEYS = ['trackingStatus', 'tracking', 'attributionStatus', 'trackingType']

/** "Trybe tracked" said as yes or no, a word, or a small card ({ state }). Pure. */
export function trackedOf(v: unknown, depth = 0): boolean | null {
  if (typeof v === 'boolean') return v
  if (typeof v === 'string') {
    // TRYBE's card says it in a few words ("Trybe tracked", "Not tracked").
    // A title such as "Trybe tracking" says neither, and stays not known.
    const w = v.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
    if (/^(none|off|disabled|no|false|inactive)$/.test(w) || /\bnot\b[^.]*\btrack|\buntracked\b|\bno tracking\b|\btracking (is )?(off|paused|disabled|inactive)\b/.test(w)) return false
    if (/^(on|enabled|active|yes|true)$/.test(w) || /\btracked\b|\btracking (is )?(on|active|live|enabled)\b/.test(w)) return true
    return null
  }
  if (isObj(v) && depth < 2) {
    for (const k of ['value', 'tracked', 'isTracked', 'enabled', 'isEnabled', 'active', 'state', 'status', 'label']) {
      const t = trackedOf(v[k], depth + 1)
      if (t !== null) return t
    }
  }
  return null
}

/** The Trybe link IDs anywhere in an answer, eight levels down. Pure. */
function linkIdsIn(v: unknown, out: Set<string>, depth = 0): void {
  if (depth > 8 || v == null || out.size > 4) return
  if (typeof v === 'string') { const t = trybeIdIn(v); if (t) out.add(t); return }
  if (Array.isArray(v)) { v.slice(0, 50).forEach((x) => linkIdsIn(x, out, depth + 1)); return }
  if (isObj(v)) for (const x of Object.values(v).slice(0, 120)) linkIdsIn(x, out, depth + 1)
}

/** Field names and kinds, never values ("tracked: yes/no, card{label: text}"). Pure. */
function kindsOf(v: unknown, depth: number): string {
  if (v == null) return 'empty'
  if (typeof v === 'boolean') return 'yes/no'
  if (typeof v === 'number') return 'number'
  if (typeof v === 'string') return /^https?:\/\//i.test(v.trim()) ? 'link' : 'text'
  if (Array.isArray(v)) return depth <= 0 ? `list of ${v.length}` : v.length ? `[${kindsOf(v[0], depth - 1)}]` : '[]'
  if (!isObj(v)) return typeof v
  if (depth <= 0) return `{${Object.keys(v).slice(0, 14).join(', ')}}`
  return `{${Object.keys(v).slice(0, 14).map((k) => `${k}: ${kindsOf(v[k], depth - 1)}`).join(', ')}}`
}

export function readVideoNumbers(json: unknown): VideoNumbers {
  let root = rootOf(json)
  // { analytics: {...} } or { submission: {...} }: the numbers one level in.
  if (isObj(root)) for (const k of ['analytics', 'submission', 'video', 'result']) if (isObj(root[k])) { root = { ...(root[k] as Obj), ...root }; break }
  if (!isObj(root)) return { ...NO_TOTALS, orders: null, sales: null, tracked: null, shape: null, trybeId: null, trackedWords: null, deepShape: null }
  const o = root
  const totals = totalsOf(o)
  // TRYBE's panel for one video keeps "Trybe tracked" and its money card in
  // videoSheet (Seb's screenshot, 2026-12-17), so those are read there too.
  const sheet = isObj(o.videoSheet) ? o.videoSheet : null
  const places = [...placesOf(o), ...(sheet ? [sheet, ...['moneyCard', 'performance', 'tracked'].map((k) => sheet[k]).filter(isObj)] as Obj[] : [])]
  let tracked = trackedOf(rawAt(places, TRACKED_KEYS))
  if (tracked === null) tracked = trackedOf(rawAt(places, TRACKING_WORD_KEYS))
  // The tracking card (Seb's page, 2026-12-17: tracked{label, detail,
  // lastRanOn, lastSyncedAt, liveAds}): its label in TRYBE's own words, and
  // its live ads when nothing else gave them.
  const card = sheet && isObj(sheet.tracked) ? sheet.tracked : null
  if (tracked === null && card) tracked = trackedOf(card.detail)
  const trackedWords = card ? (str(card.label) || null)?.slice(0, 80) ?? null : null
  // Orders: by name, else added up from the money card's "paid on" lines
  // (moneyCard.paidOn[{orders}]), when they send a number.
  let orders = num(findAt(places, ORDER_KEYS))
  const paidOn = sheet && isObj(sheet.moneyCard) && Array.isArray(sheet.moneyCard.paidOn) ? sheet.moneyCard.paidOn.filter(isObj) as Obj[] : []
  if (orders == null) { const each = paidOn.map((p) => num(p.orders)).filter((x): x is number => x != null); if (each.length) orders = each.reduce((a, b) => a + b, 0) }
  // Live ads: by name, else the tracking card, else where its ads ran, else Meta's own count.
  const ran = sheet && isObj(sheet.whereAdsRan) && Array.isArray(sheet.whereAdsRan.platforms) ? (sheet.whereAdsRan.platforms as unknown[]).filter(isObj).map((p) => num((p as Obj).liveAds)).filter((x): x is number => x != null) : []
  const metaLive = isObj(o.byPlatform) && isObj(o.byPlatform.meta) ? num(o.byPlatform.meta.activeAds) : null
  const liveAds = totals.liveAds ?? (card ? num(card.liveAds) : null) ?? (ran.length ? ran.reduce((a, b) => a + b, 0) : null) ?? metaLive
  const links = new Set<string>()
  linkIdsIn(o, links)
  const deep = ['videoSheet', 'byPlatform', 'spendSummary'].filter((k) => o[k] != null).map((k) => `${k}${kindsOf(o[k], 3)}`)
  return {
    ...totals, liveAds, orders, sales: num(findAt(places, SALES_KEYS)), tracked, shape: shapeOf(o),
    trybeId: links.size === 1 ? Array.from(links)[0] : null, trackedWords,
    deepShape: deep.length ? deep.join('; ') : null,
  }
}

/** Field names one level down ("earnings, metrics{linkClicks}"), never a value. Pure. */
function shapeOf(row: Obj): string {
  return Object.keys(row).slice(0, 30).map((k) => {
    const v = row[k]
    if (isObj(v)) return `${k}{${Object.keys(v).slice(0, 12).join(', ')}}`
    if (Array.isArray(v)) return `${k}[${isObj(v[0]) ? Object.keys(v[0]).slice(0, 8).join(', ') : ''}]`
    return k
  }).join(', ')
}

/** WHAT ONE VIDEO ENTRY CARRIES, as field names only, one level down
 *  ("earnings, submission{id, title}"), never a value (Paid link check, Seb,
 *  2026-12-15: every video read "Not sent" for link clicks). Said when a
 *  number MVP needs is missing, so the right field can be read next. Pure. */
export function rowShape(json: unknown): string | null {
  const row = adVideoRows(json).find(isObj)
  return row ? shapeOf(row) : null
}

/** Totals from the videos, for whatever TRYBE's totals left out: sums for
 *  counts and money, rates weighted by impressions (a plain average when no
 *  video has impressions). A total TRYBE sent always wins. Pure. */
export function fillTotals(t: AdTotals, videos: AdVideo[]): AdTotals {
  if (!videos.length) return t
  const sum = (k: keyof AdTotals) => { const v = videos.map((x) => x[k]).filter((n): n is number => n != null); return v.length ? v.reduce((a, b) => a + b, 0) : null }
  const rate = (k: keyof AdTotals) => {
    const w = videos.filter((x) => x[k] != null)
    if (!w.length) return null
    const weighed = w.filter((x) => (x.impressions ?? 0) > 0)
    if (weighed.length === w.length) { const tot = weighed.reduce((a, x) => a + (x.impressions as number), 0); return weighed.reduce((a, x) => a + (x[k] as number) * (x.impressions as number), 0) / tot }
    return w.reduce((a, x) => a + (x[k] as number), 0) / w.length
  }
  const liveKnown = videos.filter((v) => v.live != null)
  return {
    earned: t.earned ?? sum('earned'),
    liveAds: t.liveAds ?? (liveKnown.length ? liveKnown.filter((v) => v.live).length : null),
    impressions: t.impressions ?? sum('impressions'),
    clicks: t.clicks ?? sum('clicks'),
    ctr: t.ctr ?? rate('ctr'),
    hookRate: t.hookRate ?? rate('hookRate'),
    avgWatchSec: t.avgWatchSec ?? rate('avgWatchSec'),
    avgWatchPct: t.avgWatchPct ?? rate('avgWatchPct'),
    spend: t.spend ?? sum('spend'),
  }
}

/** How many of the numbers were read: 0 means TRYBE's answer had none MVP
 *  knows, which is said, never shown as a row of zeros. Pure. */
export const readCount = (t: AdTotals) => Object.values(t).filter((v) => v != null).length

/** Earned a day in the last 7 days against the last 30: up, down or steady.
 *  Null when either is not known or the month earned nothing. Pure. */
export function paceOf(earned7: number | null, earned30: number | null): { dir: 'up' | 'down' | 'steady'; pct: number } | null {
  if (earned7 == null || earned30 == null || earned30 <= 0) return null
  const a = earned7 / 7, b = earned30 / 30
  const pct = Math.round(((a - b) / b) * 100)
  return { dir: pct >= 15 ? 'up' : pct <= -15 ? 'down' : 'steady', pct }
}

export interface AdBrand {
  brand: string
  brandId: string | null
  /** Videos TRYBE listed with ad results for this brand in the window. */
  videos: number
  /** Of those, running as an ad now (TRYBE's live flag). */
  live: number
  earned: number
  hookRate: number | null
  ctr: number | null
  /** DELIVERY (Seb, 2026-11-20): the strongest signal in the data. Null when
   *  no video of the brand carried the number, never 0. */
  impressions: number | null
  clicks: number | null
  /** Its active ads: TRYBE's per video count where sent, else its live videos;
   *  null when TRYBE said neither. */
  activeAds: number | null
}

/** Your results per brand, most earned first. Pure. */
export function adBrands(videos: AdVideo[]): AdBrand[] {
  const by = new Map<string, AdVideo[]>()
  for (const v of videos) {
    const k = (v.brandId || v.brand || '').toLowerCase()
    if (!k) continue
    by.set(k, [...(by.get(k) || []), v])
  }
  const out: AdBrand[] = []
  for (const list of by.values()) {
    const f = fillTotals({ ...NO_TOTALS }, list)
    // Active ads: TRYBE's own count per video when it sent one, else the
    // videos it said are live; null when it said neither for any of them.
    const counted = list.filter((v) => v.liveAds != null)
    const flagged = list.filter((v) => v.live != null)
    const activeAds = counted.length ? counted.reduce((a, v) => a + (v.liveAds as number), 0) : flagged.length ? flagged.filter((v) => v.live).length : null
    out.push({ brand: list.find((v) => v.brand)?.brand || 'A brand', brandId: list.find((v) => v.brandId)?.brandId ?? null, videos: list.length, live: list.filter((v) => v.live).length, earned: f.earned ?? 0, hookRate: f.hookRate, ctr: f.ctr, impressions: f.impressions, clicks: f.clicks, activeAds })
  }
  return out.sort((a, b) => b.earned - a.earned || (b.hookRate ?? -1) - (a.hookRate ?? -1))
}

/** Your best videos as ads: most earned, then the best hook rate. Pure. */
export function bestVideos(videos: AdVideo[], n = 5): AdVideo[] {
  return [...videos].filter((v) => (v.earned ?? 0) > 0 || v.hookRate != null)
    .sort((a, b) => (b.earned ?? 0) - (a.earned ?? 0) || (b.hookRate ?? -1) - (a.hookRate ?? -1)).slice(0, n)
}

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null }

export interface AdWinner { brand: string; brandId: string | null; why: string }

/** The brands winning on ads: your videos for them earned in the window,
 *  and hook at least as well as your typical video (when hook rates are
 *  known). At most five, most earned first. Pure. */
export function adWinners(brands: AdBrand[], days: number): AdWinner[] {
  const mid = median(brands.map((b) => b.hookRate).filter((n): n is number => n != null))
  const money = (n: number) => `$${n >= 100 ? Math.round(n).toLocaleString('en-US') : n.toFixed(2).replace(/\.00$/, '')}`
  return brands
    .filter((b) => b.earned > 0 && (mid == null || b.hookRate == null || b.hookRate >= mid))
    .slice(0, 5)
    .map((b) => ({
      brand: b.brand, brandId: b.brandId,
      why: `${money(b.earned)} from your ads in ${days} days${b.hookRate != null ? `, hook rate ${b.hookRate.toFixed(1)}%` : ''}${b.live ? `, ${b.live} live now` : ''}`,
    }))
}

// ── DIDN'T RUN? MOVE ON (Keighly Hart's $15K month, Seb 2026-10-14). Her
// member never got attached to a video a brand did not run: she moved to the
// next brand or the next angle. Videos TRYBE lists with no ad results at all
// in the window, by brand. Only videos TRYBE sent impressions for count, so
// "no numbers" is never read as "did not run". Pure.

export interface NotRun { brand: string; brandId: string | null; videos: number; says: string }

export function notRunning(videos: AdVideo[], days: number): NotRun[] {
  const by = new Map<string, AdVideo[]>()
  for (const v of videos) {
    if (v.impressions !== 0 || v.live === true || (v.earned ?? 0) > 0) continue
    const k = (v.brandId || v.brand || '').toLowerCase()
    if (!k) continue
    by.set(k, [...(by.get(k) || []), v])
  }
  const ranWith = new Set(videos.filter((v) => (v.impressions ?? 0) > 0).map((v) => (v.brandId || v.brand || '').toLowerCase()))
  return Array.from(by.values()).map((list) => {
    const brand = list[0].brand || 'A brand'
    const k = (list[0].brandId || list[0].brand || '').toLowerCase()
    const n = list.length
    return {
      brand, brandId: list[0].brandId, videos: n,
      says: ranWith.has(k)
        ? `${n} of your videos for ${brand} got no ad results in ${days} days while others did: try a new hook or angle from its brief for the next ones.`
        : `None of your ${n} video${n === 1 ? '' : 's'} for ${brand} ran as an ad in ${days} days. Do not wait on it: move your next videos to a brand that runs ads.`,
    }
  }).sort((a, b) => b.videos - a.videos)
}

// ── HOOK RATE AGAINST CLICK RATE (Colin Reich, Seb 2026-10-14: "build 1, 2,
// 3, and 4"). Read together they say what to fix: "55% hook rate and a 0.1%
// click through rate" is a hook that stops the wrong people; a low hook rate
// with a good click rate is a good body behind a weak hook. Then remix: the
// hook of your best stopper with the body of your best clicker. Pure.

export type Diagnosis = 'winner' | 'wrong_people' | 'weak_hook' | 'weak' | 'early'
export const DIAGNOSIS_WORDS: Record<Diagnosis, { label: string; fix: string }> = {
  winner: { label: 'Winner', fix: 'Make more like it: same hook style, new angles.' },
  wrong_people: { label: 'Hook stops the wrong people', fix: 'People stop but do not click: make the hook about the problem the product solves, not shock value.' },
  weak_hook: { label: 'Good body, weak hook', fix: 'People who stay click: keep this body and try a stronger first 3 seconds.' },
  weak: { label: 'Neither works yet', fix: 'Try a different angle from the brief.' },
  early: { label: 'Too early to judge', fix: 'Fewer than 1,000 impressions: give it time.' },
}
/** Below this many impressions a video is not judged. */
export const MIN_IMPRESSIONS = 1000

/** One video's hook rate (percent) against its click rate (percent). Pure. */
export function diagnose(v: Pick<AdTotals, 'hookRate' | 'ctr' | 'impressions'>): Diagnosis | null {
  if (v.hookRate == null || v.ctr == null) return null
  if (v.impressions != null && v.impressions < MIN_IMPRESSIONS) return 'early'
  const hookHigh = v.hookRate >= 25, clickHigh = v.ctr >= 1
  if (hookHigh && clickHigh) return 'winner'
  if (v.hookRate >= 40 && v.ctr < 0.5) return 'wrong_people'
  if (!hookHigh && clickHigh) return 'weak_hook'
  if (hookHigh) return v.ctr < 0.5 ? 'wrong_people' : 'winner'
  return 'weak'
}

export interface Remix { hookFrom: AdVideo; bodyFrom: AdVideo; says: string }

/** The remix: the opening of your video that stops people best (among ones
 *  with a fair click rate) with the body of the one that clicks best, when
 *  they are two different videos. Pure. */
export function remixOf(videos: AdVideo[]): Remix | null {
  const judged = videos.filter((v) => v.hookRate != null && v.ctr != null && (v.impressions == null || v.impressions >= MIN_IMPRESSIONS))
  if (judged.length < 2) return null
  const hook = [...judged].filter((v) => (v.ctr as number) >= 0.3).sort((a, b) => (b.hookRate as number) - (a.hookRate as number))[0]
  const body = [...judged].sort((a, b) => (b.ctr as number) - (a.ctr as number))[0]
  if (!hook || !body || hook.id === body.id) return null
  const name = (v: AdVideo) => `"${(v.title || 'a video').slice(0, 60)}"`
  return { hookFrom: hook, bodyFrom: body, says: `Remix: open with the first 3 seconds of ${name(hook)} (hook rate ${(hook.hookRate as number).toFixed(1)}%), then the body of ${name(body)} (click rate ${(body.ctr as number).toFixed(2)}%).` }
}


// ── WHO ACTUALLY PAYS YOU (Seb, 2026-11-20, from his own week: $49.05 earned,
// 4 videos from 2 brands made 91.4% of it, and NOBL, 35% of GMV, 57 approved
// videos and the best hook, click and watch numbers on the account, paid
// $0.00 while holding 54% of the active ads and 10.7% of the impressions).
// Four things the screen could not say: which brands pay per approved video,
// whether a brand is actually running the videos, whether a $0 means anything
// yet, and how far the advertised rate is from what was paid. Every threshold
// is the creator's own median; a number TRYBE did not send stays null and
// never becomes a verdict. Pure, so it is tested (scripts/test-trybe-ads).

/** Impressions per active ad. Null when either is not known or no ad is active. Pure. */
export function impressionsPerAd(b: Pick<AdBrand, 'impressions' | 'activeAds'>): number | null {
  if (b.impressions == null || b.activeAds == null || b.activeAds <= 0) return null
  return b.impressions / b.activeAds
}

/** The middle of a list, or null when it is empty. Pure. */
export function medianOf(xs: Array<number | null | undefined>): number | null {
  return median(xs.filter((n): n is number => n != null && Number.isFinite(n)))
}

export type Delivery = 'running' | 'light' | 'shelved' | 'unknown'
/** Fewer active ads than this and a brand's delivery is not judged: one ad
 *  launched yesterday is not a shelf. */
export const DELIVERY_MIN_ADS = 3

/** A brand's impressions per active ad against the creator's own median:
 *  'shelved' at a fifth of it or less, 'light' at half or less. 'unknown'
 *  when a number is missing or there are too few ads to say. Pure. */
export function deliveryOf(b: Pick<AdBrand, 'impressions' | 'activeAds'>, medianPerAd: number | null): Delivery {
  const per = impressionsPerAd(b)
  if (per == null || medianPerAd == null || medianPerAd <= 0 || (b.activeAds ?? 0) < DELIVERY_MIN_ADS) return 'unknown'
  const r = per / medianPerAd
  return r <= 0.2 ? 'shelved' : r <= 0.5 ? 'light' : 'running'
}

export type ZeroRead = 'too_early' | 'not_converting' | 'not_run'
/** The conversion rate a zero is weighed against: 1 click in 100 buys. */
export const ZERO_CVR = 0.01
/** A zero less likely than this, at that rate, says the clicks are not buying. */
export const ZERO_SURPRISE = 0.05

/** How likely no sale at all is from this many clicks when 1 in 100 buys:
 *  (1 - cvr) ^ clicks. Pure. */
export function zeroChance(clicks: number, cvr = ZERO_CVR): number {
  return Math.pow(1 - cvr, Math.max(0, clicks))
}

/** What a $0 brand's zero means. 'not_run': no clicks to judge. 'too_early':
 *  at this many clicks no sale is unremarkable (about 300 clicks at 1 in
 *  100). 'not_converting': a zero this long would be rare, so these clicks
 *  are not buying. Null when it earned, or TRYBE sent no clicks. Pure. */
export function zeroRead(clicks: number | null, earned: number): ZeroRead | null {
  if (earned > 0 || clicks == null) return null
  if (clicks <= 0) return 'not_run'
  return zeroChance(clicks) > ZERO_SURPRISE ? 'too_early' : 'not_converting'
}

export interface Concentration { videos: number; of: number; share: number; brands: string[]; total: number }

/** How few videos made most of the money: the videos that each made at
 *  least a tenth of the window's earnings, their share and their brands.
 *  Said only when it is worth saying: they made half or more of it, and are
 *  half of the videos that earned or fewer. Null otherwise, or under 5
 *  videos. Pure. */
export function concentrationOf(videos: AdVideo[]): Concentration | null {
  const paid = videos.filter((v) => (v.earned ?? 0) > 0).sort((a, b) => (b.earned as number) - (a.earned as number))
  const total = paid.reduce((a, v) => a + (v.earned as number), 0)
  if (total <= 0 || videos.length < 5) return null
  const top = paid.filter((v) => (v.earned as number) >= total * 0.1)
  const sum = top.reduce((a, v) => a + (v.earned as number), 0)
  if (!top.length || sum / total < 0.5 || top.length > Math.max(1, Math.floor(paid.length / 2))) return null
  const brands = Array.from(new Set(top.map((v) => v.brand || 'A brand')))
  return { videos: top.length, of: videos.length, share: sum / total, brands, total }
}

/** "4 of your 103 videos made 91.4% of your earnings, all for Taste Flavor
 *  Co. and BRYN." Pure. */
export function concentrationWords(c: Concentration): string {
  const names = c.brands.length <= 1 ? c.brands[0] || 'one brand' : `${c.brands.slice(0, -1).join(', ')} and ${c.brands[c.brands.length - 1]}`
  return `${c.videos} of your ${c.of} videos made ${(c.share * 100).toFixed(1)}% of your earnings, all for ${names}.`
}

/** What MVP knows of a brand apart from its ads: TRYBE's own approved count
 *  and earnings for the window, and its advertised pay (lib/trybe-pay). */
export interface PayFact { brand: string; brandId: string | null; approved?: number | null; earned?: number | null; advertised?: string | null; advertisedPct?: number | null }

export interface PayRow {
  brand: string
  brandId: string | null
  earned: number
  /** The honest denominator: TRYBE's approved count when it was read, else
   *  the videos it listed with ad results, said in `perBasis`. */
  perVideo: number | null
  perBasis: 'approved' | 'ad_videos' | null
  approved: number | null
  adVideos: number
  impressions: number | null
  clicks: number | null
  activeAds: number | null
  perAd: number | null
  delivery: Delivery
  zero: ZeroRead | null
  advertised: string | null
  advertisedPct: number | null
  /** The advertised rate against what was paid, when the gap is worth saying. */
  gap: string | null
  says: string[]
}

const keyOf = (b: { brandId: string | null; brand: string }) => (b.brandId || b.brand).trim().toLowerCase()
const dollars = (n: number) => `$${n >= 1000 ? Math.round(n).toLocaleString('en-US') : n.toFixed(2)}`
const whole = (n: number) => Math.round(n).toLocaleString('en-US')

/** Who actually pays you: one row per brand, ranked by dollars per approved
 *  video, then earned. Each row says, in its own numbers, whether the brand is
 *  running the videos (against your typical brand), what a $0 means at its
 *  clicks, and how its advertised rate compares with what it paid. Pure. */
export function whoPays(brands: AdBrand[], facts: PayFact[] = []): { rows: PayRow[]; medianPerAd: number | null } {
  const factBy = new Map(facts.map((f) => [keyOf(f), f]))
  const byName = new Map(facts.map((f) => [f.brand.trim().toLowerCase(), f]))
  const seen = new Set<string>()
  const base = brands.map((b) => {
    const f = factBy.get(keyOf(b)) || byName.get(b.brand.trim().toLowerCase())
    if (f) seen.add(keyOf(f))
    return { b, f }
  })
  // A brand with approved videos and no ad rows at all is still a row.
  for (const f of facts) if (!seen.has(keyOf(f)) && (f.approved ?? 0) > 0) base.push({ b: { brand: f.brand, brandId: f.brandId, videos: 0, live: 0, earned: 0, hookRate: null, ctr: null, impressions: null, clicks: null, activeAds: null }, f })
  const medianPerAd = medianOf(base.filter(({ b }) => (b.activeAds ?? 0) >= DELIVERY_MIN_ADS).map(({ b }) => impressionsPerAd(b)))
  const pre = base.map(({ b, f }) => {
    const earned = f?.earned ?? b.earned
    const approved = f?.approved ?? null
    const denom = approved != null && approved > 0 ? approved : b.videos > 0 ? b.videos : null
    return {
      b, f, earned, approved,
      perVideo: denom ? earned / denom : null,
      perBasis: (approved != null && approved > 0 ? 'approved' : b.videos > 0 ? 'ad_videos' : null) as PayRow['perBasis'],
    }
  })
  const medianPer = medianOf(pre.filter((r) => r.perBasis === 'approved').map((r) => r.perVideo))
  const pcts = pre.map((r) => r.f?.advertisedPct).filter((n): n is number => n != null)
  const topPct = pcts.length ? Math.max(...pcts) : null
  const medianPct = medianOf(pcts)
  const rows: PayRow[] = pre.map(({ b, f, earned, approved, perVideo, perBasis }) => {
    const perAd = impressionsPerAd(b)
    const delivery = deliveryOf(b, medianPerAd)
    const zero = zeroRead(b.clicks, earned)
    const advertised = f?.advertised ?? null
    const advertisedPct = f?.advertisedPct ?? null
    const says: string[] = []
    if ((delivery === 'shelved' || delivery === 'light') && perAd != null && medianPerAd != null) {
      says.push(`${b.brand}: ${whole(perAd)} impressions per active ad. Your typical brand gets ${whole(medianPerAd)}. ${delivery === 'shelved' ? 'It is barely running your videos.' : 'It is running your videos less than your other brands.'}`)
    }
    if (zero === 'too_early' && b.clicks != null) says.push(`$0 so far from ${whole(b.clicks)} clicks. Even if 1 click in 100 buys, no sale at all happens ${Math.round(zeroChance(b.clicks) * 100)}% of the time at this many clicks: too early to judge.`)
    if (zero === 'not_converting' && b.clicks != null) says.push(`$0 from ${whole(b.clicks)} clicks. If 1 click in 100 bought, a zero this long would happen ${(zeroChance(b.clicks) * 100).toFixed(1).replace(/\.0$/, '')}% of the time: these clicks are not buying.`)
    if (zero === 'not_run') says.push('No clicks yet, so nothing to judge.')
    // The gap: a rate at or above your middle one, a real sample of approved
    // videos, and paid below your middle brand per approved video.
    let gap: string | null = null
    if (advertised && advertisedPct != null && medianPct != null && advertisedPct >= medianPct && approved != null && approved >= 5 && perVideo != null && (medianPer == null ? earned === 0 : perVideo < medianPer)) {
      gap = `${b.brand} advertises ${advertised}${topPct != null && advertisedPct >= topPct && pcts.length > 1 ? ', the highest you have' : ''}. It has paid ${dollars(earned)} across ${whole(approved)} approved video${approved === 1 ? '' : 's'}.`
      says.push(gap)
    }
    return { brand: b.brand, brandId: b.brandId, earned, perVideo, perBasis, approved, adVideos: b.videos, impressions: b.impressions, clicks: b.clicks, activeAds: b.activeAds, perAd, delivery, zero, advertised, advertisedPct, gap, says }
  })
  rows.sort((a, b) => (b.perVideo ?? -1) - (a.perVideo ?? -1) || b.earned - a.earned)
  return { rows, medianPerAd }
}
