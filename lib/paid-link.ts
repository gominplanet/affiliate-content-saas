// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// PAID LINK CHECK (Seb, 2026-12-15: "how do we know if they're running with
// the right attribution? ... is that little Trybe tracked enough?"). TRYBE's
// support wrote what pays (two emails, same day): an order counts when
// someone clicks your tracked Trybe link and completes the order within 7
// days. Meta's own count (someone who saw the ad without clicking, or bought
// on another device) does not pay. TRYBE has no tool that puts the two side
// by side, and asks for the brand name and approximate dates to check a
// brand's ad tracking.
//
// So, per video of yours TRYBE lists, from TRYBE's own numbers only (read by
// SCOUT, 30 days and 7 days): clicks older than 7 days have had their whole
// window, and on a brand that pays on sales, many of them with not one paid
// order is the sign to check that brand's link. Clicks under 7 days old can
// still turn into an order. Pure: the page reads, this decides and words.

import type { AdVideo } from './trybe-ads'
import { normName } from './ad-watch'

/** TRYBE's window: an order completed within 7 days of the click counts. */
export const PAY_WINDOW_DAYS = 7
/** The read the clicks are counted over. */
export const PAID_READ_DAYS = 30
/** Clicks past their 7 days with no paid order before a brand is flagged. */
export const CHECK_CLICKS = 100

/** What pays, in TRYBE support's words, said where the check is shown. */
export const TRYBE_PAY_RULE = 'TRYBE pays on an order when someone clicks your Trybe link and completes the order within 7 days. Meta counts more than that: people who saw the ad without clicking, or bought on another device. Those sales do not pay you, even when the brand sees them in its Meta numbers.'
export const TRYBE_PAY_RULE_FROM = 'From TRYBE support.'

export type PaidState = 'check' | 'few' | 'zero' | 'waiting' | 'no-clicks' | 'earning' | 'unknown'

export interface PaidVideo {
  id: string
  title: string | null
  brand: string
  brandId: string | null
  thumbnail: string | null
  live: boolean | null
  liveAds: number | null
  /** Link clicks over the last 30 days, and the 7 days of them. */
  clicks: number | null
  recent: number | null
  /** Clicks whose 7 days have passed: clicks minus recent. Null when not known. */
  settled: number | null
  earned: number | null
  spend: number | null
  state: PaidState
  text: string
}

export interface PaidBrand {
  brandKey: string
  brandId: string | null
  brand: string
  videos: PaidVideo[]
  /** Videos to check, and their clicks past 7 days with no paid order. */
  check: number
  settled: number
  /** Videos that earned nothing in 30 days while TRYBE sent no clicks for them. */
  zero: number
  earning: number
  state: PaidState
}

export interface PaidRead {
  videos: PaidVideo[]
  brands: PaidBrand[]
  counts: Record<PaidState, number>
  /** The 7 day list could not be read: no clicks are known to be past their window. */
  recentKnown: boolean
  /** Videos TRYBE sent link clicks for. None: nothing could be checked by clicks. */
  clicksKnown: number
}

const plural = (x: number, one: string, many = `${one}s`) => `${x.toLocaleString('en-US')} ${x === 1 ? one : many}`
const money = (x: number) => `$${x.toLocaleString('en-US', { minimumFractionDigits: x % 1 ? 2 : 0, maximumFractionDigits: 2 })}`

/** The order a list is shown in: what needs you first. */
export const PAID_ORDER: PaidState[] = ['check', 'few', 'zero', 'waiting', 'no-clicks', 'unknown', 'earning']

export const PAID_WORDS: Record<PaidState, string> = {
  check: 'Check the link',
  few: 'No paid order yet',
  zero: 'Earned nothing',
  waiting: 'Too early',
  'no-clicks': 'No clicks yet',
  unknown: 'Not known',
  earning: 'Paying',
}

/** One video: TRYBE's 30 days, with its 7 days beside it. */
export function paidVideo(v: AdVideo, recent: number | null): PaidVideo {
  const clicks = v.clicks
  const earned = v.earned
  const settled = clicks != null && recent != null ? Math.max(0, clicks - recent) : null
  const base = { id: v.id, title: v.title, brand: v.brand || 'A brand', brandId: v.brandId, thumbnail: v.thumbnail, live: v.live, liveAds: v.liveAds, clicks, recent, settled, earned, spend: v.spend }
  if (earned != null && earned > 0) return { ...base, state: 'earning', text: `TRYBE recorded ${money(earned)} earned on it in ${PAID_READ_DAYS} days, so orders come through your Trybe link.` }
  if (earned == null) return { ...base, state: 'unknown', text: 'TRYBE sent no earnings for this video, so MVP cannot say whether it pays.' }
  // NOTHING EARNED, NO CLICKS SENT (Seb's first read, 2026-12-15): said as
  // what it is. Without clicks, a link that is not yours and no one clicking
  // look the same, so it is never called a link problem.
  if (clicks == null) return { ...base, state: 'zero', text: `Earned nothing in ${PAID_READ_DAYS} days. TRYBE sent no link clicks for it, so MVP cannot tell a link that is not yours from no one clicking.` }
  if (clicks === 0) return { ...base, state: 'no-clicks', text: v.live || (v.liveAds ?? 0) > 0 ? 'Running, with no link clicks recorded yet.' : `No link clicks recorded in ${PAID_READ_DAYS} days.` }
  if (settled == null) return { ...base, state: 'few', text: `${plural(clicks, 'link click')} in ${PAID_READ_DAYS} days and no paid order yet. MVP could not read how many are under 7 days old, so some may still count.` }
  const newer = recent ? ` ${plural(recent, 'newer click')} can still turn into an order.` : ''
  if (settled >= CHECK_CLICKS) return { ...base, state: 'check', text: `${plural(settled, 'link click')} more than 7 days old and not one paid order. Check that this brand's ads send people through your Trybe link.${newer}` }
  if (settled > 0) return { ...base, state: 'few', text: `${plural(settled, 'link click')} more than 7 days old and no paid order yet, too few to say.${newer}` }
  return { ...base, state: 'waiting', text: `All ${plural(clicks, 'link click')} are under 7 days old, so an order from them can still count.` }
}

const brandKeyFor = (v: { brandId: string | null; brand: string }) => (v.brandId ? `t:${String(v.brandId).slice(0, 80)}` : `n:${normName(v.brand).slice(0, 80)}`)

/** Every video TRYBE listed for 30 days, its 7 day clicks beside it, by brand.
 *  recentComplete: the 7 day list was read whole, so a video missing from it
 *  had no clicks in those 7 days. Otherwise a missing one is not known. */
export function paidCheck(month: AdVideo[], week: AdVideo[] | null, recentComplete: boolean): PaidRead {
  const weekBy = new Map((week ?? []).map((v) => [v.id, v]))
  const seen = new Set<string>()
  const videos: PaidVideo[] = []
  for (const v of month) {
    if (seen.has(v.id)) continue
    seen.add(v.id)
    // Every video TRYBE listed is kept, earning or not: the ones that earned
    // nothing are the ones to look at (Seb's first read listed only earners).
    // Only an entry with nothing at all in it is left out.
    if (v.live == null && v.liveAds == null && v.clicks == null && v.earned == null) continue
    const w = weekBy.get(v.id)
    const recent = !week ? null : w ? w.clicks : recentComplete ? 0 : null
    videos.push(paidVideo(v, recent))
  }
  const rank = (s: PaidState) => PAID_ORDER.indexOf(s)
  videos.sort((a, b) => rank(a.state) - rank(b.state) || (b.settled ?? b.clicks ?? 0) - (a.settled ?? a.clicks ?? 0))
  const by = new Map<string, PaidVideo[]>()
  for (const v of videos) by.set(brandKeyFor(v), [...(by.get(brandKeyFor(v)) ?? []), v])
  const brands: PaidBrand[] = Array.from(by.entries()).map(([brandKey, list]) => {
    const checks = list.filter((v) => v.state === 'check')
    return {
      brandKey, brandId: list.find((v) => v.brandId)?.brandId ?? null, brand: list[0].brand, videos: list,
      check: checks.length, settled: checks.reduce((a, v) => a + (v.settled ?? 0), 0),
      zero: list.filter((v) => v.state === 'zero').length,
      earning: list.filter((v) => v.state === 'earning').length,
      state: list.map((v) => v.state).sort((a, b) => rank(a) - rank(b))[0],
    }
  }).sort((a, b) => rank(a.state) - rank(b.state) || b.settled - a.settled || b.zero - a.zero)
  const counts = Object.fromEntries(PAID_ORDER.map((s) => [s, videos.filter((v) => v.state === s).length])) as Record<PaidState, number>
  return { videos, brands, counts, recentKnown: !!week, clicksKnown: videos.filter((v) => v.clicks != null).length }
}

/** What Ad Watch read in Meta for one brand, beside TRYBE's numbers. */
export function metaLine(m: { active: number; withMyId: number; scanned: boolean } | null, brand: string): { text: string; tone: 'ok' | 'bad' | 'none' } {
  if (!m || !m.scanned) return { text: `Not read in Meta's Ad Library yet. A scan shows, ad by ad, whether each link carries your Trybe ID.`, tone: 'none' }
  if (!m.active) return { text: `Ad Watch found no ad running your videos at ${brand} in Meta's Ad Library.`, tone: 'none' }
  if (m.withMyId >= m.active) return { text: `Ad Watch found ${plural(m.active, 'ad')} running your videos at ${brand}, and every link carries your Trybe ID.`, tone: 'ok' }
  const off = m.active - m.withMyId
  return { text: `Ad Watch found ${plural(m.active, 'ad')} running your videos at ${brand}; ${plural(off, 'of them does', 'of them do')} not carry your Trybe ID, so sales from ${off === 1 ? 'it' : 'those'} pay you nothing.`, tone: 'bad' }
}

/** "Nov 15 to Dec 8": the days whose clicks have had their whole 7 days. No year. */
export function settledWindow(now: Date): string {
  const day = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
  const from = new Date(now.getTime() - PAID_READ_DAYS * 86_400_000)
  const to = new Date(now.getTime() - PAY_WINDOW_DAYS * 86_400_000)
  return `${day(from)} to ${day(to)}`
}

/** The note TRYBE support asked for: the brand names and approximate dates.
 *  The member sends it; MVP never does. No rates, no amounts, no one else. */
export function trybeNote(brands: PaidBrand[], now: Date): string {
  const list = brands.filter((b) => b.check > 0)
  if (!list.length) return ''
  const when = settledWindow(now)
  const lines = list.map((b) => `${b.brand}: about ${plural(b.settled, 'link click')} on my ${b.check === 1 ? 'video' : `${b.check} videos`} from ${when}, with no attributed order.`)
  return [
    'Hi,',
    '',
    `Could you check the ad tracking setup for ${list.length === 1 ? 'this brand' : 'these brands'}? Some of my videos with ${list.length === 1 ? 'it' : 'them'} have link clicks that are more than 7 days old and no attributed order.`,
    '',
    ...lines,
    '',
    'Also, are the link clicks shown on my videos counted on my Trybe link, or reported by Meta?',
    '',
    'Thank you',
  ].join('\n')
}
