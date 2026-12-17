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
//
// TRYBE's list sends no link clicks (Seb's screen, 2026-12-15: each row
// carries earnings, ctr, createdAt and platforms[]). So a video that earned
// nothing is told apart by what the list does send: clicked (a click rate
// above 0), no clicks (0%), no ad platform listed, or too new (sent under 7
// days ago). And each such video's own page on TRYBE is read (its link
// clicks, orders and "Trybe tracked", when TRYBE sends them).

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

/** WHERE THE NOTE GOES (Seb, 2026-12-15, a screenshot of TRYBE's Settings:
 *  "add this next to the note so users know where to contact trybe
 *  support"). TRYBE's Contact support form is under Settings; the page has
 *  no address of its own, so the steps are said beside the link. */
export const TRYBE_SUPPORT_URL = 'https://jointrybe.com/creator/settings'
export const TRYBE_SUPPORT_STEPS = 'On TRYBE, open Settings, then Contact support under Account. Paste the note in Message and press Send message.'

export type PaidState = 'untracked' | 'check' | 'clicked' | 'few' | 'zero' | 'idle' | 'ordered' | 'waiting' | 'no-clicks' | 'earning' | 'unknown'

/** One video's own page on TRYBE (lib/trybe-ads readVideoNumbers), as the
 *  check uses it. windowed: asked for 30 days and answered so; otherwise the
 *  numbers cover a window MVP does not know, and its clicks are only said. */
export interface OwnNumbers {
  clicks: number | null
  /** Its link clicks in the last 7 days, when read. */
  recent?: number | null
  orders: number | null
  tracked: boolean | null
  liveAds: number | null
  windowed: boolean
}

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
  /** Click rate in percent, from TRYBE's list. */
  ctr: number | null
  /** When it was sent, ISO, and its age in whole days. */
  createdAt: string | null
  ageDays: number | null
  /** Ad platforms TRYBE lists for it; [] when it lists none. */
  platforms: string[] | null
  /** From its own page on TRYBE, when read. */
  orders: number | null
  tracked: boolean | null
  ownRead: boolean
  state: PaidState
  text: string
}

export interface PaidBrand {
  brandKey: string
  brandId: string | null
  brand: string
  videos: PaidVideo[]
  /** THE BRAND'S TOTAL (Seb's NOBL read, 2026-12-15: 3 videos past 100
   *  clicks and 78 with a few each, every one too few alone): link clicks
   *  past their 7 days on the brand's videos that earned nothing and have no
   *  order, added up. flagged: 100 or more, the sign to check the brand. check:
   *  the videos those clicks are on, when flagged; 0 otherwise. */
  settled: number
  flagged: boolean
  check: number
  /** Link clicks TRYBE counts on the brand's videos in 30 days, added up. */
  clicks: number
  /** Videos that earned nothing in 30 days while TRYBE sent no clicks for them. */
  zero: number
  /** Of the videos that earned nothing: clicked (click rate above 0), no
   *  clicks, no ad platform listed, too new, and shown as not Trybe tracked. */
  clicked: number
  noClicks: number
  idle: number
  waiting: number
  untracked: number
  /** Every video that earned nothing in 30 days, whatever the reason. */
  earnedNothing: number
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
export const PAID_ORDER: PaidState[] = ['untracked', 'check', 'clicked', 'few', 'zero', 'idle', 'ordered', 'waiting', 'no-clicks', 'unknown', 'earning']

export const PAID_WORDS: Record<PaidState, string> = {
  untracked: 'Not Trybe tracked',
  check: 'Check the link',
  clicked: 'Clicked, not paid',
  few: 'No paid order yet',
  zero: 'Earned nothing',
  idle: 'No ad platform listed',
  ordered: 'Orders, no earnings yet',
  waiting: 'Too early',
  'no-clicks': 'No clicks',
  unknown: 'Not known',
  earning: 'Paying',
}

const DAY = 86_400_000
const pct = (x: number) => `${x.toLocaleString('en-US', { maximumFractionDigits: x < 1 ? 2 : 1 })}%`

/** One video: TRYBE's 30 days, with its 7 days beside it, and its own page
 *  on TRYBE when that was read. now: for how old the video is. */
export function paidVideo(v: AdVideo, recent: number | null, now: number = Date.now(), own: OwnNumbers | null = null): PaidVideo {
  const mine = own && own.windowed ? own : null
  const clicks = v.clicks ?? mine?.clicks ?? null
  const sent = v.createdAt ? Date.parse(v.createdAt) : NaN
  const ageDays = Number.isFinite(sent) ? Math.max(0, Math.floor((now - sent) / DAY)) : null
  // A video sent under 7 days ago: every click on it is under 7 days old.
  const young = ageDays != null && ageDays < PAY_WINDOW_DAYS
  const recentKnown = recent ?? (v.clicks == null ? mine?.recent ?? null : null) ?? (young && clicks != null ? clicks : null)
  const earned = v.earned
  const orders = own?.orders ?? null
  const settled = clicks != null && recentKnown != null ? Math.max(0, clicks - recentKnown) : null
  const liveAds = v.liveAds ?? own?.liveAds ?? null
  const base = {
    id: v.id, title: v.title, brand: v.brand || 'A brand', brandId: v.brandId, thumbnail: v.thumbnail, live: v.live, liveAds, clicks, recent: recentKnown, settled, earned, spend: v.spend,
    ctr: v.ctr, createdAt: v.createdAt ?? null, ageDays, platforms: v.platforms ?? null, orders, tracked: own?.tracked ?? null, ownRead: !!own,
  }
  // What its own page said that the check could not use: clicks over a
  // window MVP does not know are said, never counted as 30 days.
  const aside = own && !own.windowed && own.clicks != null ? ` TRYBE's page for this video counts ${plural(own.clicks, 'link click')} in all.` : ''
  if (earned != null && earned > 0) return { ...base, state: 'earning', text: `TRYBE recorded ${money(earned)} earned on it in ${PAID_READ_DAYS} days, so orders come through your Trybe link.` }
  // TRYBE'S OWN WORD that it is not tracked: said first, in its words.
  if (own?.tracked === false) return { ...base, state: 'untracked', text: `TRYBE shows this video as not Trybe tracked${(liveAds ?? 0) > 0 ? `, while ${plural(liveAds as number, 'ad')} ${liveAds === 1 ? 'runs' : 'run'} it` : ''}. Sales from an untracked video do not pay you. Ask TRYBE support why.${aside}` }
  if (orders != null && orders > 0) return { ...base, state: 'ordered', text: `TRYBE counts ${plural(orders, 'order')} on it${own?.windowed ? ` in ${PAID_READ_DAYS} days` : ''}, so people buy through your Trybe link. No earnings show for it in ${PAID_READ_DAYS} days yet.` }
  if (earned == null) return { ...base, state: 'unknown', text: `TRYBE sent no earnings for this video, so MVP cannot say whether it pays.${aside}` }
  if (young) return { ...base, state: 'waiting', text: `Sent ${ageDays === 0 ? 'today' : ageDays === 1 ? 'yesterday' : `${ageDays} days ago`}, so every click on it is under 7 days old and an order from it can still count.${aside}` }
  // NOTHING EARNED, NO CLICKS SENT (Seb's first read, 2026-12-15): told
  // apart by what TRYBE's list does send. Without a count of clicks, a link
  // that is not yours and too few buyers look the same, so it is never
  // called a link problem.
  if (clicks == null) {
    if (v.ctr != null && v.ctr > 0) return { ...base, state: 'clicked', text: `Earned nothing in ${PAID_READ_DAYS} days, while people clicked its ads (click rate ${pct(v.ctr)}). TRYBE did not send how many clicks, so MVP cannot say how many are past their 7 days.${aside}` }
    if (v.ctr === 0) return { ...base, state: 'no-clicks', text: `No one clicked its ads in ${PAID_READ_DAYS} days (click rate 0%), so there was nothing to pay on.${aside}` }
    if (v.platforms && v.platforms.length === 0) return { ...base, state: 'idle', text: `Earned nothing in ${PAID_READ_DAYS} days, and TRYBE lists no ad platform for it, so it may not be running as an ad.${aside}` }
    return { ...base, state: 'zero', text: `Earned nothing in ${PAID_READ_DAYS} days. TRYBE sent no link clicks for it, so MVP cannot tell a link that is not yours from no one clicking.${aside}` }
  }
  const noOrders = orders === 0 ? ', and TRYBE counts 0 orders on it' : ''
  if (clicks === 0) return { ...base, state: 'no-clicks', text: v.live || (liveAds ?? 0) > 0 ? 'Running, with no link clicks recorded yet.' : `No link clicks recorded in ${PAID_READ_DAYS} days.` }
  if (settled == null) return { ...base, state: 'few', text: `${plural(clicks, 'link click')} in ${PAID_READ_DAYS} days and no paid order yet${noOrders}. MVP could not read how many are under 7 days old, so some may still count.` }
  const newer = recentKnown ? ` ${plural(recentKnown, 'newer click')} can still turn into an order.` : ''
  if (settled >= CHECK_CLICKS) return { ...base, state: 'check', text: `${plural(settled, 'link click')} more than 7 days old and not one paid order${noOrders}. Check that this brand's ads send people through your Trybe link.${newer}` }
  if (settled > 0) return { ...base, state: 'few', text: `${plural(settled, 'link click')} more than 7 days old and no paid order yet, too few to say for this video alone.${newer}` }
  return { ...base, state: 'waiting', text: `All ${plural(clicks, 'link click')} are under 7 days old, so an order from them can still count.` }
}

const brandKeyFor = (v: { brandId: string | null; brand: string }) => (v.brandId ? `t:${String(v.brandId).slice(0, 80)}` : `n:${normName(v.brand).slice(0, 80)}`)

/** Every video TRYBE listed for 30 days, its 7 day clicks beside it, by brand.
 *  recentComplete: the 7 day list was read whole, so a video missing from it
 *  had no clicks in those 7 days. Otherwise a missing one is not known. */
export function paidCheck(month: AdVideo[], week: AdVideo[] | null, recentComplete: boolean, opts: { now?: number; own?: Map<string, OwnNumbers> } = {}): PaidRead {
  const now = opts.now ?? Date.now()
  const weekBy = new Map((week ?? []).map((v) => [v.id, v]))
  const seen = new Set<string>()
  const videos: PaidVideo[] = []
  for (const v of month) {
    if (seen.has(v.id)) continue
    seen.add(v.id)
    // Every video TRYBE listed is kept, earning or not: the ones that earned
    // nothing are the ones to look at (Seb's first read listed only earners).
    // Only an entry with nothing at all in it is left out.
    const own = opts.own?.get(v.id) ?? null
    if (v.live == null && v.liveAds == null && v.clicks == null && v.earned == null && !own) continue
    const w = weekBy.get(v.id)
    // The 7 day list's clicks count only beside the list's own 30 day clicks.
    const recent = v.clicks == null ? null : !week ? null : w ? w.clicks : recentComplete ? 0 : null
    videos.push(paidVideo(v, recent, now, own))
  }
  const rank = (s: PaidState) => PAID_ORDER.indexOf(s)
  videos.sort((a, b) => rank(a.state) - rank(b.state) || (b.settled ?? b.clicks ?? 0) - (a.settled ?? a.clicks ?? 0) || (b.ctr ?? 0) - (a.ctr ?? 0))
  const by = new Map<string, PaidVideo[]>()
  for (const v of videos) by.set(brandKeyFor(v), [...(by.get(brandKeyFor(v)) ?? []), v])
  const brands: PaidBrand[] = Array.from(by.entries()).map(([brandKey, list]) => {
    const of = (s: PaidState) => list.filter((v) => v.state === s).length
    // Clicks past their 7 days on videos that earned nothing, with no order
    // and not shown as untracked (said on their own), added up.
    const dry = list.filter((v) => v.earned === 0 && !((v.orders ?? 0) > 0) && v.state !== 'untracked' && (v.settled ?? 0) > 0)
    const settled = dry.reduce((a, v) => a + (v.settled as number), 0)
    const flagged = settled >= CHECK_CLICKS
    const worst = list.map((v) => v.state).sort((a, b) => rank(a) - rank(b))[0]
    return {
      brandKey, brandId: list.find((v) => v.brandId)?.brandId ?? null, brand: list[0].brand, videos: list,
      settled, flagged, check: flagged ? dry.length : 0, clicks: list.reduce((a, v) => a + (v.clicks ?? 0), 0),
      zero: of('zero'), clicked: of('clicked'), noClicks: of('no-clicks'), idle: of('idle'), waiting: of('waiting'), untracked: of('untracked'),
      earnedNothing: list.filter((v) => v.earned === 0).length,
      earning: of('earning'),
      state: flagged && rank('check') < rank(worst) ? 'check' : worst,
    }
  }).sort((a, b) => rank(a.state) - rank(b.state) || b.settled - a.settled || b.clicked - a.clicked || b.earnedNothing - a.earnedNothing)
  const counts = Object.fromEntries(PAID_ORDER.map((s) => [s, videos.filter((v) => v.state === s).length])) as Record<PaidState, number>
  return { videos, brands, counts, recentKnown: !!week, clicksKnown: videos.filter((v) => v.clicks != null).length }
}

/** What the videos that earned nothing at one brand have, in words: "Of
 *  those, 12 were clicked (click rate above 0), 70 had no clicks and 8 list
 *  no ad platform." Empty when there is nothing to split. Pure. */
export function nothingParts(b: PaidBrand): string {
  const nothing = b.videos.filter((v) => v.earned === 0)
  const of = (s: PaidState) => nothing.filter((v) => v.state === s).length
  const parts = [
    [of('untracked'), (x: number) => `${x === 1 ? 'is' : 'are'} shown as not Trybe tracked`],
    [of('check'), (x: number) => `${x === 1 ? 'has' : 'have'} ${CHECK_CLICKS} or more link clicks past 7 days`],
    [of('clicked'), (x: number) => `${x === 1 ? 'was' : 'were'} clicked (click rate above 0)`],
    [of('few'), (x: number) => `${x === 1 ? 'has' : 'have'} fewer than ${CHECK_CLICKS} link clicks past 7 days${x === 1 ? '' : ' each'}`],
    [of('ordered'), (x: number) => `${x === 1 ? 'has' : 'have'} orders counted`],
    [of('no-clicks'), () => 'had no clicks'],
    [of('idle'), (x: number) => `${x === 1 ? 'lists' : 'list'} no ad platform`],
    [of('waiting'), (x: number) => `${x === 1 ? 'was' : 'were'} sent under 7 days ago`],
    [of('zero'), (x: number) => `${x === 1 ? 'has' : 'have'} nothing more from TRYBE`],
  ].filter(([x]) => (x as number) > 0).map(([x, w]) => `${(x as number).toLocaleString('en-US')} ${(w as (x: number) => string)(x as number)}`)
  if (parts.length < 2 && !nothing.some((v) => v.state !== 'zero')) return ''
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
  return nothing.length === 1 ? `It ${parts[0].replace(/^1 /, '')}.` : `Of those, ${list}.`
}

/** What Ad Watch read in Meta for one brand, beside TRYBE's numbers. */
export function metaLine(m: { active: number; withMyId: number; learned?: number; pictured?: number; hidden?: number; scanned: boolean } | null, brand: string, trybeClicks = 0): { text: string; tone: 'ok' | 'bad' | 'none' } {
  if (!m || !m.scanned) return { text: `Not read in Meta's Ad Library yet. A scan shows, ad by ad, whether each link carries your Trybe ID.`, tone: 'none' }
  // None found while TRYBE counts clicks on the ads (Seb's NOBL read): the
  // ads ran, so Meta's search did not show them. Never "no ads".
  if (!m.active && trybeClicks > 0) return { text: `Ad Watch found no ad running your videos at ${brand} in Meta's Ad Library, though TRYBE counts ${plural(trybeClicks, 'link click')} on their ads in ${PAID_READ_DAYS} days. So the ads ran, and Meta's search did not show them; a scan another day may.`, tone: 'none' }
  if (!m.active) return { text: `Ad Watch found no ad running your videos at ${brand} in Meta's Ad Library.`, tone: 'none' }
  if (m.withMyId >= m.active) return { text: `Ad Watch found ${plural(m.active, 'ad')} running your videos at ${brand}, and every link carries your Trybe ID.`, tone: 'ok' }
  // Neither yes nor no: an ID seen only on ads with the member's name, or a link MVP could not see.
  const learned = m.learned ?? 0, hidden = m.hidden ?? 0, pictured = m.pictured ?? 0
  const off = Math.max(0, m.active - m.withMyId - learned - pictured - hidden)
  const unsure = [
    learned ? `${plural(learned, 'carries', 'carry')} a Trybe ID MVP saw only on ads with your name, which TRYBE has not confirmed as yours` : '',
    pictured ? `${plural(pictured, 'is the brand’s own ad', 'are the brand’s own ads')} whose picture is one of your videos, with a Trybe ID TRYBE has not confirmed as yours` : '',
    hidden ? `MVP could not see the link of ${hidden.toLocaleString('en-US')} (no link on the card, or a short link)` : '',
  ].filter(Boolean)
  if (!off) return { text: `Ad Watch found ${plural(m.active, 'ad')} running your videos at ${brand}; ${unsure.join('; ')}.`, tone: 'none' }
  return { text: `Ad Watch found ${plural(m.active, 'ad')} running your videos at ${brand}; ${plural(off, 'of them does', 'of them do')} not carry your Trybe ID, so sales from ${off === 1 ? 'it' : 'those'} pay you nothing.${unsure.length ? ` Of the rest, ${unsure.join('; ')}.` : ''}`, tone: 'bad' }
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
  const list = brands.filter((b) => b.check > 0 || b.untracked > 0)
  if (!list.length) return ''
  const when = settledWindow(now)
  const one = list.length === 1
  const lines = list.flatMap((b) => [
    ...(b.check > 0 ? [`${b.brand}: about ${plural(b.settled, 'link click')} on ${b.check === 1 ? 'one of my videos' : `${b.check} of my videos`} from ${when}, with no attributed order.${b.earning ? ` ${b.earning === 1 ? 'One other video' : `${b.earning} other videos`} of mine with it did earn in the last ${PAID_READ_DAYS} days.` : ''}`] : []),
    ...(b.untracked > 0 ? [`${b.brand}: ${b.untracked === 1 ? 'one of my videos shows' : `${b.untracked} of my videos show`} as not Trybe tracked.`] : []),
  ])
  const why = list.some((b) => b.check > 0) ? ` Some of my videos with ${one ? 'it' : 'them'} have link clicks that are more than 7 days old and no attributed order.` : ''
  return [
    'Hi,',
    '',
    `Could you check the ad tracking setup for ${one ? 'this brand' : 'these brands'}?${why}`,
    '',
    ...lines,
    '',
    'Also, are the link clicks shown on my videos counted on my Trybe link, or reported by Meta?',
    '',
    'Thank you',
  ].join('\n')
}

/** TRYBE's tracking card words, the most common first: “Trybe tracked” on 90 videos. Pure. */
export function trackingWordsLine(words: Record<string, number>): string | null {
  const all = Object.entries(words).sort((a, b) => b[1] - a[1])
  if (!all.length) return null
  const shown = all.slice(0, 4).map(([w, k]) => `“${w}” on ${k === 1 ? '1 video' : `${k.toLocaleString('en-US')} videos`}`)
  return `TRYBE’s tracking card on the pages read says ${shown.join(', ')}${all.length > 4 ? `, and ${all.length - 4} other wordings` : ''}.`
}
