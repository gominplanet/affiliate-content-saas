// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// FINDING BRANDS, THE CREATOR'S WAY (Seb, 2026-10-14, after Rob's "Oink Blue
// for Trybe" video: "build all 4").
//
//   1. The brand on Amazon. Every MVP member is an Amazon influencer, so a
//      TRYBE brand they already filmed on Amazon is paid work with no new
//      filming. Read from what MVP already keeps: their own Amazon videos and
//      the products in them, their storefront, and Amazon's Creator
//      Connections catalog (which brands pay Amazon creators, and how much).
//   2. Their priorities weigh the Best bets score (lib/trybe-pick weighScore).
//   3. More filters: pay per video, creators, videos approved, has paid
//      creators, samples, on Amazon, starred, a brand's name.
//   4. Their stage: volume first, then double down. Seb: "especially at
//      first, it is good to understand how brands work and stick to volume..
//      once you see your winners with MVP, then you can focus on those and
//      really double and triple down on what matters and what pays."
//
// TRYBE's brand list was seen only in part, so each number below is found by
// the names it is likely to have, and a number TRYBE did not send is null:
// "not known", never zero. A filter says how many brands it could not check.

import { readSells, type Sells, type SellsRead } from '@/lib/trybe-sells'
import type { SalesCountedBy } from '@/lib/trybe-pay'
import { brandKey } from '@/lib/brand-normalize'
import { metaUsable, META_ADS_FRESH_MS } from '@/lib/trybe-pick'
import type { Judged } from '@/lib/trybe-mybrands'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const NESTED = /brand|profile|company|stats|metrics|analytics|summary|counts|program|offer/i

/** The value under the first of these keys, on the entry or one level down
 *  in a brand or stats object. Pure. */
function find(o: Obj, keys: string[]): unknown {
  const at = (x: Obj, key: string) => {
    const k = Object.keys(x).find((n) => n.toLowerCase() === key.toLowerCase())
    const v = k ? x[k] : undefined
    return v == null || v === '' ? undefined : v
  }
  for (const key of keys) { const v = at(o, key); if (v !== undefined) return v }
  const nested = Object.entries(o).filter(([k, v]) => NESTED.test(k) && isObj(v)).map(([, v]) => v as Obj)
  for (const key of keys) for (const n of nested) { const v = at(n, key); if (v !== undefined) return v }
  return undefined
}
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v.replace(/[^0-9.]/g, '')) : NaN
  return Number.isFinite(n) && n >= 0 ? n : null
}
const bool = (v: unknown): boolean | null => (v === true || v === 'true' ? true : v === false || v === 'false' ? false : null)

export interface DirStats {
  /** Videos the brand approved on TRYBE. */
  videosApproved: number | null
  /** What TRYBE says it has paid creators, in dollars. */
  paidOut: number | null
  /** Whether it takes sample requests. */
  samples: boolean | null
  /** When it joined TRYBE (ISO), when TRYBE says. */
  joinedAt: string | null
  /** Videos in the last 30 days, when TRYBE's entry says. */
  videos30d?: number | null
}

const APPROVED_KEYS = ['approvedVideos', 'approvedVideosCount', 'videosApproved', 'approvedSubmissions', 'approvedSubmissionsCount', 'acceptedVideos', 'videosAccepted', 'totalApprovedVideos', 'totalApprovedSubmissions', 'approvedCount', 'approved_videos', 'approved_submissions']
const PAID_KEYS = ['totalPaid', 'totalPaidOut', 'paidOut', 'totalPayout', 'totalPayouts', 'creatorPayouts', 'totalCreatorPayouts', 'paidToCreators', 'amountPaid', 'totalCreatorEarnings', 'creatorEarningsTotal', 'total_paid', 'paid_out']
const SAMPLE_KEYS = ['anySampleRequestsEnabled', 'sampleRequestsEnabled', 'allowSamples', 'samplesEnabled', 'offersSamples', 'hasSamples', 'samplesAvailable', 'allow_samples', 'samples_enabled']
const RECENT_KEYS = ['videosLast30Days', 'last30DaysVideos', 'videos30d', 'videos_30d', 'recentVideos', 'recentSubmissions', 'submissionsLast30Days', 'last30DaysSubmissions', 'approvedLast30Days', 'videosThisMonth', 'monthlyVideos', 'videos_last_30_days']
const JOINED_KEYS = ['joinedAt', 'joinedTrybeAt', 'onboardedAt', 'launchedAt', 'createdAt', 'created_at', 'joined_at']

/** The numbers Oink shows per brand, from TRYBE's own list entry. Pure. */
export function readDirStats(raw: unknown): DirStats {
  if (!isObj(raw)) return { videosApproved: null, paidOut: null, samples: null, joinedAt: null, videos30d: null }
  const when = find(raw, JOINED_KEYS)
  const t = typeof when === 'string' || typeof when === 'number' ? Date.parse(String(when)) : NaN
  const paid = find(raw, PAID_KEYS)
  // A paid-out figure in cents (a whole number field named *Cents) is dollars / 100.
  const centsKey = Object.keys(raw).find((k) => /paid.*cents|payout.*cents/i.test(k))
  return {
    videosApproved: num(find(raw, APPROVED_KEYS)),
    paidOut: centsKey && num(raw[centsKey]) != null ? (num(raw[centsKey]) as number) / 100 : num(paid),
    samples: bool(find(raw, SAMPLE_KEYS)),
    joinedAt: Number.isFinite(t) && t > Date.UTC(2020, 0, 1) ? new Date(t).toISOString() : null,
    videos30d: num(find(raw, RECENT_KEYS)),
  }
}

// ── HOW CROWDED: OPEN, FILLING, CROWDED (Seb, 2026-10-14, after Rob's Oink
// Suite video). One word for "would I be early, or the 40th creator": how
// many creators it has, how many joined in the last 30 days, and how many
// videos it got in the last 30 days. TRYBE's list gives the totals; the 30
// days come from MVP's own daily copy of them (a snapshot a day, kept 40
// days), so the first month says "in the last N days" with the days it has.

/** A day's snapshot: brand id to [creators, videos approved], null when
 *  TRYBE did not say. */
export type Snapshot = Record<string, [number | null, number | null]>
/** Snapshots are kept this many days. */
export const SNAPSHOT_KEEP_DAYS = 40
export const snapshotKey = (isoDay: string) => `snap:${isoDay.slice(0, 10)}`

/** Today's snapshot with these brands in it. A member's collection fills a
 *  brand the day does not have yet; an admin's may correct one. Pure. */
export function mergeSnapshot(had: Snapshot | null | undefined, rows: Array<{ brand_id: string; total_creators: number | null | undefined; raw: unknown }>, trusted: boolean): Snapshot {
  const out: Snapshot = { ...(had || {}) }
  for (const r of rows) {
    if (!r.brand_id) continue
    if (!trusted && out[r.brand_id]) continue
    const c = typeof r.total_creators === 'number' && Number.isFinite(r.total_creators) ? Math.round(r.total_creators) : null
    const v = readDirStats(r.raw).videosApproved
    if (c == null && v == null) continue
    out[r.brand_id] = [c, v == null ? null : Math.round(v)]
  }
  return out
}

/** The snapshot to compare today with: the one closest to 30 days ago, and
 *  never one less than 7 days old (too short to say anything). Pure. */
export function pickBaseline(keys: string[], today: string): { key: string; days: number } | null {
  const t0 = Date.parse(today.slice(0, 10))
  let best: { key: string; days: number } | null = null
  for (const k of keys) {
    const t = Date.parse(k.replace(/^snap:/, ''))
    if (!Number.isFinite(t)) continue
    const days = Math.round((t0 - t) / 86_400_000)
    if (days < 7 || days > SNAPSHOT_KEEP_DAYS) continue
    if (!best || Math.abs(days - 30) < Math.abs(best.days - 30)) best = { key: k, days }
  }
  return best
}

export type Crowd = 'open' | 'filling' | 'crowded'
export interface CrowdRead {
  level: Crowd | null
  /** Creators who joined it in the window, when known. */
  newCreators: number | null
  /** Videos it approved in the window, when known. */
  newVideos: number | null
  /** The window in days (30 once MVP has a month of snapshots). */
  days: number | null
  why: string
}

export const CROWD_WORDS: Record<Crowd, string> = { open: 'OPEN', filling: 'FILLING', crowded: 'CROWDED' }

/** How crowded a brand is, from its creators and recent videos, or its
 *  videos alone when TRYBE gives no creator count. Pure. */
export function crowdOf(input: { creators: number | null; recent30?: number | null; then?: [number | null, number | null] | null; videosNow?: number | null; days?: number | null }): CrowdRead {
  const c = input.creators
  const days = input.then && input.days ? input.days : input.recent30 != null ? 30 : null
  const newCreators = input.then && c != null && input.then[0] != null ? Math.max(0, c - input.then[0]) : null
  const newVideos = input.recent30 != null ? input.recent30
    : input.then && input.videosNow != null && input.then[1] != null ? Math.max(0, input.videosNow - input.then[1]) : null
  // TRYBE's list gives no creator count for any brand now, so a brand is
  // judged by its videos alone when they are known: Open only used to call
  // every brand "not known" and hide nothing.
  if (c == null) {
    const nv0 = newVideos == null || !days ? null : (newVideos * 30) / days
    if (nv0 == null) return { level: null, newCreators, newVideos, days, why: 'TRYBE gives no creator count and no recent videos for it.' }
    const vw = `${newVideos!.toLocaleString('en-US')} video${newVideos === 1 ? '' : 's'} in ${days} days (TRYBE gives no creator count)`
    if (nv0 >= 400) return { level: 'crowded', newCreators, newVideos, days, why: `${vw}: the budget is split many ways.` }
    if (nv0 >= 100) return { level: 'filling', newCreators, newVideos, days, why: `${vw}: creators are finding it, so ask soon.` }
    return { level: 'open', newCreators, newVideos, days, why: `${vw}: room for you.` }
  }
  // Per 30 days, so a 12 day window is not read as a quiet month.
  const per30 = (n: number | null) => (n == null || !days ? null : (n * 30) / days)
  const nc = per30(newCreators), nv = per30(newVideos)
  const parts: string[] = [`${c.toLocaleString('en-US')} creator${c === 1 ? '' : 's'}`]
  if (newCreators != null && days) parts.push(`${newCreators} joined in ${days} days`)
  if (newVideos != null && days) parts.push(`${newVideos.toLocaleString('en-US')} video${newVideos === 1 ? '' : 's'} in ${days} days`)
  const why = parts.join(', ')
  if (c >= 150 || (nv != null && nv >= 400)) return { level: 'crowded', newCreators, newVideos, days, why: `${why}: the budget is split many ways.` }
  if (c >= 40 || (nc != null && nc >= 10) || (nv != null && nv >= 100)) return { level: 'filling', newCreators, newVideos, days, why: `${why}: creators are finding it, so ask soon.` }
  return { level: 'open', newCreators, newVideos, days, why: `${why}: room for you.` }
}

// ── WHAT IT PAYS CREATORS A MONTH (Seb, 2026-10-16: "for Trybe, could we
// find out ad spend budget each brand has monthly?"). No platform publishes
// a brand's ad budget for product ads: Meta's Ad Library gives spend only for
// political and social-issue ads, TikTok's gives none, TRYBE gives none. What
// MVP can work out honestly is what a brand pays TRYBE creators: the videos
// it approved in the last 30 days times what it pays per approved video.
// Both are figures MVP already has (crowdOf, lib/trybe-pay estimatePay);
// when either is missing there is no estimate, never a guess or a zero.

const BASIS_SAID: Record<string, string> = {
  yours: 'from your own results with it', members: 'from MVP members\u2019 results with it', terms: 'from its pay terms on TRYBE',
}
const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`
const shortUsd = (n: number) => n >= 10_000 ? `$${Math.round(n / 1000)}K` : n >= 1000 ? `$${(n / 1000).toFixed(1).replace(/\.0$/, '')}K` : `$${Math.round(n)}`

export interface SpendRead {
  /** Dollars a month to TRYBE creators, estimated; null when it cannot be. */
  dollars: number | null
  /** 'recent': its last 30 days. 'lifetime': its average since it joined TRYBE. */
  basis: 'recent' | 'lifetime' | null
  /** Videos approved, scaled to 30 days (recent only). */
  videos: number | null
  perVideo: number | null
  /** The window the videos were counted over (recent only). */
  days: number | null
  /** For the chip; null when there is no estimate. */
  short: string | null
  why: string
}

const FOR_CHOOSING = ' An estimate, for choosing brands only: never put it in a message to a brand.'

/** What a brand pays TRYBE creators a month, estimated. Pure.
 *
 *  1. RECENT, when MVP can: its videos approved in the last 30 days times
 *     its pay per approved video.
 *  2. LIFETIME, until then (Seb, 2026-10-16: "i'm not seeing what it would
 *     say next to each brand": MVP's own daily copies of TRYBE's list only
 *     began on Oct 14, and the 30 days need a week of them): what TRYBE shows
 *     creators have earned with it, over its months on TRYBE. TRYBE's
 *     earnings bucket is a floor ("$10K+"), so that figure says "+".
 *  Neither known: no estimate, and why. */
export function creatorSpendOf(input: {
  crowd: Pick<CrowdRead, 'newVideos' | 'days'> | null | undefined
  perVideo: number | null | undefined
  basis?: string | null
  /** What creators have earned with it on TRYBE, all time. */
  earned?: number | null
  /** The earned figure is TRYBE's bucket, a floor. */
  earnedFloor?: boolean
  /** When it joined TRYBE, as TRYBE says. */
  joinedAt?: string | null
  now?: number
}): SpendRead {
  const per = typeof input.perVideo === 'number' && Number.isFinite(input.perVideo) && input.perVideo > 0 ? input.perVideo : null
  const n = input.crowd?.newVideos
  const days = input.crowd?.days ?? null
  if (per != null && n != null && days && days >= 7) {
    const videos = Math.round((n * 30) / days)
    const dollars = Math.round(videos * per)
    const scaled = days !== 30 ? ` Counted over ${days} days and scaled to 30.` : ''
    const basis = input.basis && BASIS_SAID[input.basis] ? ` (${BASIS_SAID[input.basis]})` : ''
    if (!videos) return { dollars: 0, basis: 'recent', videos: 0, perVideo: per, days, short: 'No videos approved lately', why: `No videos approved in the last ${days} days: it is not paying TRYBE creators for videos right now.` }
    return {
      dollars, basis: 'recent', videos, perVideo: per, days,
      short: `~${shortUsd(dollars)}/mo to creators`,
      why: `About ${usd(dollars)} a month to TRYBE creators: ${videos.toLocaleString('en-US')} video${videos === 1 ? '' : 's'} approved a month, about ${usd(per)} each${basis}.${scaled} Pay on top, like a % of sales or of ad spend, is not in it.${FOR_CHOOSING}`,
    }
  }
  const earned = typeof input.earned === 'number' && Number.isFinite(input.earned) && input.earned > 0 ? input.earned : null
  const joined = input.joinedAt ? Date.parse(input.joinedAt) : NaN
  const daysOn = Number.isFinite(joined) ? Math.floor(((input.now ?? Date.now()) - joined) / 86_400_000) : null
  if (earned != null && daysOn != null && daysOn >= 14) {
    // Under a month on TRYBE: what it paid so far, never scaled up.
    const months = Math.max(daysOn, 30.44) / 30.44
    const dollars = Math.round(earned / months)
    const floor = !!input.earnedFloor
    const age = daysOn < 60 ? `${daysOn} days` : `${Math.round(daysOn / 30.44)} months`
    return {
      dollars, basis: 'lifetime', videos: null, perVideo: per, days: null,
      short: `${floor ? '' : '~'}${shortUsd(dollars)}${floor ? '+' : ''}/mo avg to creators`,
      why: `${floor ? 'At least' : 'About'} ${usd(dollars)} a month to TRYBE creators on average: TRYBE shows creators have earned ${floor ? 'at least ' : ''}${usd(earned)} with it since it joined TRYBE ${age} ago. An average over all its time on TRYBE, so this month may be higher or lower. Once MVP has a week of its own daily copies of TRYBE\u2019s list, it counts the last 30 days instead.${FOR_CHOOSING}`,
    }
  }
  const missing = per == null && earned == null ? 'No pay per approved video and no creator earnings are known for it'
    : per == null ? 'No pay per approved video is known for it, and TRYBE gives no join date to average its earnings over'
      : 'MVP does not yet know how many videos it approved in the last 30 days'
  return { dollars: null, basis: null, videos: null, perVideo: per, days, short: null, why: `${missing}, so MVP cannot estimate what it pays creators yet.` }
}

// ── ROOM AND PAY, IN ONE VERDICT (Seb, 2026-11-06, a TRYBE creator showing
// TrybeDaily's brand lookup: "this one right here is crowded but paying, so
// this might be one to look at"). MVP already shows how crowded a brand is
// (crowdOf) and what it pays (estimatePay, creatorSpendOf, TRYBE's payout
// range), but in separate chips, so a creator had to put the two together.
// This puts them together, in plain words, with what to do. Pay is judged by
// what one video pays first (what the creator earns), then by what the brand
// pays all its creators a month, then by what it has paid out in all.
// Either side not known: no verdict, never a guess.

export type PayLevel = 'paying' | 'some' | 'low'
export type RoomPay = `${Crowd}_${PayLevel}`
export interface RoomPayRead {
  key: RoomPay | null
  crowd: Crowd | null
  pay: PayLevel | null
  /** "Crowded but paying"; null when either side is not known. */
  words: string | null
  /** For the dot and the chip. */
  tone: 'strong' | 'fair' | 'weak' | null
  /** For sorting: higher is better, 0 not known. */
  rank: number
  /** What to do about it. */
  advice: string | null
  /** The figures behind it, for the hover. */
  why: string
}

export const ROOM_PAY_WORDS: Record<RoomPay, string> = {
  open_paying: 'Room and paying',
  filling_paying: 'Paying, filling up',
  crowded_paying: 'Crowded but paying',
  open_some: 'Room, fair pay',
  filling_some: 'Filling, fair pay',
  crowded_some: 'Crowded, fair pay',
  open_low: 'Room, low pay',
  filling_low: 'Filling, low pay',
  crowded_low: 'Crowded, low pay',
}

const ROOM_PAY_ADVICE: Record<RoomPay, string> = {
  open_paying: 'The best kind: real pay and few creators. Ask now.',
  filling_paying: 'Real pay, and creators are finding it. Ask soon.',
  crowded_paying: 'Real pay, shared by many creators. Worth it when your videos stand out from theirs.',
  open_some: 'Few creators and fair pay. Worth a try.',
  filling_some: 'Fair pay, and creators are finding it.',
  crowded_some: 'Many creators for fair pay. Only if you like the product.',
  open_low: 'Easy to get into, but each video pays little.',
  filling_low: 'Creators are coming in for little pay. Only if the samples are worth it to you.',
  crowded_low: 'Many creators, little pay. Skip it unless you love the product.',
}

const ROOM_RANK: Record<Crowd, number> = { open: 3, filling: 2, crowded: 1 }
const PAY_RANK: Record<PayLevel, number> = { paying: 3, some: 2, low: 1 }

/** Paying, fair or low, and the figure that decided it. Pure. */
export function payLevelOf(input: {
  perVideo: number | null | undefined
  spend?: Pick<SpendRead, 'dollars' | 'basis'> | null
  /** What it has paid creators on TRYBE in all: TRYBE's range or its paid-out figure. */
  paidOut?: number | null
  /** The paid-out figure is TRYBE's range, a floor ("$10K+"). */
  paidOutFloor?: boolean
}): { level: PayLevel | null; why: string } {
  const per = typeof input.perVideo === 'number' && Number.isFinite(input.perVideo) && input.perVideo > 0 ? input.perVideo : null
  const month = input.spend?.dollars ?? null
  const recent = input.spend?.basis === 'recent'
  const total = typeof input.paidOut === 'number' && Number.isFinite(input.paidOut) && input.paidOut > 0 ? input.paidOut : null
  const monthWords = month == null ? '' : recent ? `about ${usd(month)} a month to creators lately` : `about ${usd(month)} a month to creators on average`
  const parts = [per != null ? `about ${usd(per)} a video` : '', monthWords, total != null ? `${input.paidOutFloor ? 'at least ' : ''}${usd(total)} paid out to creators in all` : ''].filter(Boolean)
  const said = parts.join(', ')
  // Approving nothing lately: not paying now, whatever it pays a video.
  if (recent && month === 0) return { level: 'low', why: 'No videos approved in the last 30 days: it is not paying creators for videos right now.' }
  if (per != null) {
    if (per >= 40) return { level: 'paying', why: said }
    if (per >= 20) return { level: (month != null && month >= 3_000) || (total != null && total >= 25_000) ? 'paying' : 'some', why: said }
    return { level: 'low', why: said }
  }
  if (month != null) return { level: month >= 5_000 ? 'paying' : month >= 500 ? 'some' : 'low', why: said }
  if (total != null) return { level: total >= 50_000 ? 'paying' : total >= 5_000 ? 'some' : 'low', why: said }
  return { level: null, why: 'MVP knows no pay per video, monthly payouts or total payouts for it.' }
}

/** How crowded it is and what it pays, as one verdict. Pure. */
export function roomPayOf(input: {
  crowd: Pick<CrowdRead, 'level' | 'why'> | null | undefined
  perVideo: number | null | undefined
  spend?: Pick<SpendRead, 'dollars' | 'basis'> | null
  paidOut?: number | null
  paidOutFloor?: boolean
}): RoomPayRead {
  const level = input.crowd?.level ?? null
  const pay = payLevelOf(input)
  const roomWhy = level ? `${CROWD_WORDS[level][0]}${CROWD_WORDS[level].slice(1).toLowerCase()}: ${input.crowd?.why || ''}`.trim() : 'How crowded it is: not known.'
  const payWhy = pay.level ? `${pay.level === 'paying' ? 'Paying' : pay.level === 'some' ? 'Fair pay' : 'Low pay'}: ${pay.why.replace(/\.$/, '')}.` : `Pay: ${pay.why}`
  if (!level || !pay.level) {
    return { key: null, crowd: level, pay: pay.level, words: null, tone: null, rank: 0, advice: null, why: `${roomWhy} ${payWhy}` }
  }
  const key = `${level}_${pay.level}` as RoomPay
  const score = PAY_RANK[pay.level] * ROOM_RANK[level]
  const tone = score >= 6 ? 'strong' : score >= 3 ? 'fair' : 'weak'
  return {
    key, crowd: level, pay: pay.level, words: ROOM_PAY_WORDS[key], tone,
    // Pay first among equals: crowded but paying above room with low pay.
    rank: score * 10 + PAY_RANK[pay.level],
    advice: ROOM_PAY_ADVICE[key],
    why: `${ROOM_PAY_ADVICE[key]} ${roomWhy} ${payWhy}${FOR_CHOOSING}`,
  }
}

/** Every key TRYBE's entries carry, one level deep, for the admin box: so
 *  what TRYBE sends is seen, not guessed. Pure. */
export function rawKeys(raws: unknown[], max = 60): string[] {
  const seen = new Set<string>()
  for (const r of raws.slice(0, 50)) {
    if (!isObj(r)) continue
    for (const [k, v] of Object.entries(r)) {
      seen.add(k)
      if (isObj(v)) for (const k2 of Object.keys(v)) seen.add(`${k}.${k2}`)
    }
  }
  return Array.from(seen).sort().slice(0, max)
}

// ── 1. THE BRAND ON AMAZON ──────────────────────────────────────────────────

export interface AmazonVideoProduct { aci: string; asin: string; title: string | null }
export interface CcCampaign { brand_name: string | null; asins: string[]; commission_pct: number | null; ends_at: string | null }
export interface AmazonOf {
  /** The creator's Amazon videos showing its products. */
  yourVideos: number
  /** Up to three of them (aci), for links. */
  videoAcis: string[]
  /** Products of it in the creator's storefront. */
  storefront: number
  /** Creator Connections campaigns running now. */
  ccCampaigns: number
  ccBestPct: number | null
  /** One of its products on Amazon, for a link. */
  asin: string | null
  /** The products of it the creator filmed, by ASIN, most videos first: the
   *  product's name on Amazon and the creator's videos of it (aci). Seb,
   *  2026-10-15: show the ASIN, the product and the videos, not a count. */
  products: AmazonFilmed[]
}
export interface AmazonFilmed { asin: string; title: string | null; acis: string[] }

/** Videos grouped by product: at most `max` products, 3 videos each, the
 *  products with most videos first. Pure. */
export function filmedProducts(videos: AmazonVideoProduct[], max = 6): AmazonFilmed[] {
  const by = new Map<string, AmazonFilmed>()
  for (const v of videos) {
    if (!v.asin) continue
    const p = by.get(v.asin) ?? { asin: v.asin, title: v.title, acis: [] }
    if (!p.title && v.title) p.title = v.title
    if (!p.acis.includes(v.aci)) p.acis.push(v.aci)
    by.set(v.asin, p)
  }
  return Array.from(by.values()).sort((a, b) => b.acis.length - a.acis.length).slice(0, max).map((p) => ({ ...p, acis: p.acis.slice(0, 3) }))
}

/** Name variants an exact brand_name lookup should try (Amazon writes
 *  "AUDIEN" or "Audien"). Pure. */
export function nameVariants(name: string): string[] {
  const n = name.replace(/\s+/g, ' ').trim()
  if (!n) return []
  const title = n.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase())
  return Array.from(new Set([n, n.toUpperCase(), n.toLowerCase(), title]))
}

/** The brand at the start of an Amazon product title: true when the title
 *  begins with the brand's name as whole words ("Audien Atom ONE..." for
 *  Audien). A name of under 3 letters never matches this way. Pure. */
export function titleIsBrand(title: string | null | undefined, brand: string): boolean {
  const key = brandKey(brand)
  if (key.length < 3) return false
  const words = String(title || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).slice(0, 5)
  let acc = ''
  for (const w of words) { acc += w; if (acc === key) return true; if (acc.length >= key.length) break }
  return false
}

/** What MVP knows of a TRYBE brand on Amazon, from the creator's own videos,
 *  their storefront brands, and the Creator Connections campaigns found for
 *  its name. A video counts when one of its products is one of the brand's
 *  campaign ASINs, or its title starts with the brand's name. Pure. */
export function amazonOf(name: string, input: { videos: AmazonVideoProduct[]; storefront: Map<string, number>; campaigns: CcCampaign[]; today: string }): AmazonOf {
  const key = brandKey(name)
  const mine = input.campaigns.filter((c) => brandKey(c.brand_name) === key && key.length >= 2)
  const live = mine.filter((c) => !c.ends_at || c.ends_at >= input.today)
  const ccAsins = new Set(mine.flatMap((c) => c.asins || []))
  const acis = new Set<string>()
  const filmed: AmazonVideoProduct[] = []
  let asin: string | null = null
  for (const v of input.videos) {
    if (ccAsins.has(v.asin) || titleIsBrand(v.title, name)) { acis.add(v.aci); filmed.push(v); asin = asin || v.asin }
  }
  const pcts = live.map((c) => Number(c.commission_pct)).filter((n) => Number.isFinite(n) && n > 0)
  return {
    yourVideos: acis.size,
    videoAcis: Array.from(acis).slice(0, 3),
    storefront: input.storefront.get(key) ?? 0,
    ccCampaigns: live.length,
    ccBestPct: pcts.length ? Math.round(Math.max(...pcts) * 10) / 10 : null,
    asin: asin || (live.find((c) => c.asins?.length)?.asins[0] ?? null),
    products: filmedProducts(filmed),
  }
}

/** Words too common in product names to tell two products apart. */
const PRODUCT_STOP = new Set(['the', 'and', 'for', 'with', 'new', 'pack', 'set', 'kit', 'pro', 'max', 'mini', 'plus', 'one', 'two', 'men', 'women', 'mens', 'womens', 'unisex', 'size', 'color', 'black', 'white', 'edition', 'version', 'original', 'premium', 'official'])

/** A TRYBE product's own words: lowercased, the brand's words and common
 *  words left out, 3 letters or more. Pure. */
export function productWords(product: string, brand: string): string[] {
  const brandW = new Set(String(brand).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))
  return Array.from(new Set(String(product).toLowerCase().split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !brandW.has(w) && !PRODUCT_STOP.has(w) && !/^\d+$/.test(w))))
}

/** The creator's Amazon videos of ONE TRYBE product: a video product of the
 *  same brand (one of its campaign ASINs, or a title starting with its name)
 *  whose title has every one of the product's own words. A product with no
 *  words of its own ("Kings Loot") is never matched this way: that would be
 *  the brand, not the product. Pure. */
export function productOnAmazon(product: string, brand: string, videos: AmazonVideoProduct[], brandAsins: Set<string>): string[] {
  const words = productWords(product, brand)
  if (!words.length) return []
  const acis = new Set<string>()
  for (const v of videos) {
    if (!(brandAsins.has(v.asin) || titleIsBrand(v.title, brand))) continue
    const t = String(v.title || '').toLowerCase()
    if (words.every((w) => new RegExp(`\\b${w}`).test(t))) acis.add(v.aci)
  }
  return Array.from(acis)
}

export const onAmazon = (a: AmazonOf | null | undefined) => !!a && (a.yourVideos > 0 || a.storefront > 0 || a.ccCampaigns > 0)

// ── 3. FILTERS ──────────────────────────────────────────────────────────────

export interface FinderFilters {
  minPerVideo?: number | null
  maxCreators?: number | null
  maxVideos?: number | null
  paidCreators?: boolean
  samples?: boolean
  onAmazon?: boolean
  starred?: boolean
  /** OPEN brands only (crowdOf). */
  openOnly?: boolean
  /** Spending on ads: Meta ads running or videos in TRYBE's Top 100. */
  spending?: boolean
  /** NEW on TRYBE only (isNewBrand). */
  newOnly?: boolean
  /** TODAY'S HUNT (Huntr's, Seb 2026-11-30): new only within this many hours
   *  (isNewWithin), not the usual weeks. Null for the usual. */
  newHours?: number | null
  /** Decides videos within FAST_REVIEW_DAYS (members' review speed). */
  fastReview?: boolean
  /** What it sells (lib/trybe-sells): one kind, or any. */
  sells?: Sells | null
  /** Pays TRYBE creators at least this a month (creatorSpendOf). */
  minSpend?: number | null
  /** On TikTok Shop, from its own website (Seb, 2026-10-17: "do ... seven"). */
  tiktokShop?: boolean
  /** TRYBE's payout tier for it went up in the last 30 days (MVP's changes log). */
  tierUp?: boolean
  /** TRYBE's rating, at least this many stars of 5 (Seb, 2026-10-21: "only
   *  have brands that have a Tribe rating of over 90"). TRYBE's list has no
   *  score out of 100: its rating is creators' reviews, 3.1 to 4.9 stars on
   *  the 604 brands with reviews that day, so 90% is 4.5 stars. */
  minRating?: number | null
  /** MVP members' videos with it are mostly approved (APPROVES_MIN or more),
   *  from the pooled results (lib/trybe-changes poolBrands). Seb, 2026-11-08:
   *  "use all that information that Tribe is giving us". */
  approves?: boolean
  /** Has room and pays well: not crowded, and its pay reads as paying
   *  (roomPayOf), the best two rows of the Room and pay verdict. */
  roomAndPay?: boolean
  /** Offers retainers, in its TRYBE terms or its own words (lib/trybe-evidence). */
  retainer?: boolean
  /** You already filmed it on TikTok (Match my TikTok, lib/tiktok-match): sure
   *  and likely matches only. */
  filmed?: boolean
  /** CATEGORIES YOU DON'T WANT (Oink's list of that name): a brand in any of
   *  them is hidden and counted. Set from Your priorities, not the URL. */
  hideCats?: string[]
  /** NO CAP (Oink's "No cap"): nothing caps what one video can earn. */
  noCap?: boolean
  /** WHERE IT STANDS WITH YOU (Oink's Untouched, Requested, Joined, Passed):
   *  when any is picked, only brands that stand there are listed. */
  statuses?: BrandStatus[]
  /** WHO COUNTS ITS SALES (Seb, 2026-12-18: "add badges and filters"):
   *  Trybe's own tracking (7-day last click) or Meta's numbers, read from its
   *  pay rule on TRYBE (lib/trybe-pay salesCountedBy). Null for either. */
  countedBy?: 'trybe' | 'platform' | null
}

/** The badge and the filter's words, for who counts a brand's sales. */
export const COUNTED_BY_WORDS: Record<SalesCountedBy, { chip: string; label: string; says: string }> = {
  trybe: {
    chip: 'Sales: Trybe, last click', label: 'Trybe (7-day last click)',
    says: 'Trybe tracks its sales itself: a sale counts when your ad is the last thing the buyer clicked within 7 days. Videos that give a reason to tap now do best here.',
  },
  platform: {
    chip: 'Sales: Meta\u2019s numbers', label: 'Meta\u2019s numbers',
    says: 'Its sales are counted with Meta\u2019s own numbers, as in its Ads Manager, often with a 7-day click and 1-day view window, so views and later buys can count. Story-led videos can earn too. Sales tracking asks the brand for its exact window.',
  },
  both: {
    chip: 'Sales: Trybe and Meta', label: 'Both',
    says: 'Its pay rules on TRYBE count some sales with Trybe\u2019s own tracking (7-day last click) and some with Meta\u2019s numbers. Sales tracking asks the brand which applies to your videos.',
  },
}
/** Where the reading comes from, said with every badge. */
export const COUNTED_BY_FROM = 'Read from its pay rule on TRYBE: the words say \u201c% of GMV\u201d either way, but the rule underneath says who counts the sales.'

/** Where a brand stands with this creator. */
export type BrandStatus = 'untouched' | 'requested' | 'joined' | 'passed'
export const BRAND_STATUSES: Array<{ id: BrandStatus; label: string; says: string }> = [
  { id: 'untouched', label: 'Untouched', says: 'Not messaged, joined or passed on yet.' },
  { id: 'requested', label: 'Requested', says: 'You asked to join it on TRYBE, with or without a message, or MVP is sending that now.' },
  { id: 'joined', label: 'Joined', says: 'You work with it on TRYBE, as SCOUT read your brands.' },
  { id: 'passed', label: 'Passed', says: 'You passed on it or took it off your list.' },
]

/** Where a brand stands, from its row on the creator's list and the brands
 *  SCOUT read they joined. Joined wins: a brand you work with is joined
 *  whatever the list says. A message written but not sent is untouched. Pure. */
export function statusOf(listStatus: string | null | undefined, joined: boolean): BrandStatus {
  if (joined || listStatus === 'already') return 'joined'
  if (listStatus === 'sent' || listStatus === 'sending') return 'requested'
  if (listStatus === 'skipped' || listStatus === 'removed') return 'passed'
  return 'untouched'
}

/** MVP's preset of Categories you don't want: brands that do not sell a
 *  product you film (apps and software, courses and coaching, money,
 *  services, books and media), picked from the categories on the list. Pure. */
export const HIDE_PRESET = /\b(apps?|software|saas|courses?|coaching|mentor(ing)?|services?|financ(e|ial)|insurance|crypto|loans?|gambling|betting|dating|books?|media|education|e-?learning)\b/i
export function presetHidden(options: string[]): string[] {
  return options.filter((c) => HIDE_PRESET.test(c))
}
/** "Approves most videos": members' approval rate at or over this. */
export const APPROVES_MIN = 0.6
/** Is this brand spending on ads: true, false, or null when MVP cannot say.
 *
 *  NOT IN THE TOP 100 IS NOT "NOT SPENDING" (Seb, 2026-10-18: GentGolfers,
 *  with about 2,100 Meta ads running, was hidden by "Spending on ads"). Reading
 *  TRYBE's Top 100 stamps every brand, and the hundreds outside it get 0 hits.
 *  Taking that 0 as a no hid every brand MVP had not yet counted Meta ads for,
 *  which is most of them, because that count is read 25 brands at a time. The
 *  Top 100 can only say yes. A no takes a Meta Ad Library read that found no
 *  ads; anything else is not known, and is listed after the brands that pass.
 *  Pure. */
export function spendingOf(r: { meta_ads?: unknown; meta_ads_checked_at?: unknown; meta_ads_own?: unknown; meta_ads_sample?: unknown; meta_ads_basis?: unknown; top100_hits?: unknown; top100_checked_at?: unknown }, now = Date.now()): boolean | null {
  // A count that is not the brand's (a common-word name, lib/trybe-pick
  // metaUsable) says nothing either way, and neither does one over four
  // weeks old: the window Best bets and Star brands use, so a brand is never
  // "spending" on one page and "too little read" on the next.
  const at = typeof r.meta_ads_checked_at === 'string' ? Date.parse(r.meta_ads_checked_at) : NaN
  const ads = Number.isFinite(at) && now - at < 4 * META_ADS_FRESH_MS ? metaUsable(r) : null
  const top = r.top100_checked_at && typeof r.top100_hits === 'number' ? r.top100_hits : null
  if ((ads ?? 0) > 0 || (top ?? 0) > 0) return true
  return ads === 0 ? false : null
}

/** TRYBE's rating of a brand, stars of 5 from creators' reviews, and how
 *  many reviews: the kept column, else TRYBE's own reviewRating and
 *  reviewCount in the entry MVP kept. null when it has none. Pure. */
export function ratingOf(r: { rating?: unknown; raw?: unknown }): { stars: number; reviews: number | null } | null {
  const raw = isObj(r.raw) ? r.raw : {}
  const n = (v: unknown) => { const x = typeof v === 'string' ? parseFloat(v) : typeof v === 'number' ? v : NaN; return Number.isFinite(x) ? x : null }
  const stars = n(r.rating) ?? n(raw.reviewRating) ?? n(raw.reviewRatingLabel)
  if (stars == null || stars <= 0 || stars > 5) return null
  const reviews = n(raw.reviewCount)
  return { stars: Math.round(stars * 10) / 10, reviews: reviews != null && reviews >= 0 ? Math.round(reviews) : null }
}

/** "Decides fast": members' middle figure at or under this many days. */
export const FAST_REVIEW_DAYS = 5

/** A filter body from the page, read safely. Pure. */
/** Whether any finder filter is on (the page's filtersOn, for the server). Pure. */
export function anyFilterOn(f: FinderFilters): boolean {
  return !!(f.minPerVideo || f.maxCreators || f.maxVideos || f.paidCreators || f.samples || f.onAmazon || f.starred || f.openOnly || f.spending || f.newOnly || f.fastReview || f.sells || f.minSpend || f.tiktokShop || f.tierUp || f.minRating || f.approves || f.roomAndPay || f.retainer || f.filmed || f.countedBy)
}

export function readFilters(v: unknown): FinderFilters {
  const o = isObj(v) ? v : {}
  const pos = (x: unknown) => { const n = Number(x); return Number.isFinite(n) && n > 0 ? Math.min(n, 1_000_000) : null }
  return {
    minPerVideo: pos(o.minPerVideo), maxCreators: pos(o.maxCreators), maxVideos: pos(o.maxVideos),
    paidCreators: o.paidCreators === true, samples: o.samples === true, onAmazon: o.onAmazon === true, starred: o.starred === true,
    openOnly: o.openOnly === true, spending: o.spending === true, newOnly: o.newOnly === true, fastReview: o.fastReview === true,
    sells: readSells(o.sells), minSpend: pos(o.minSpend),
    tiktokShop: o.tiktokShop === true, tierUp: o.tierUp === true,
    minRating: (() => { const n = pos(o.minRating); return n == null ? null : Math.min(5, Math.round(n * 10) / 10) })(),
    approves: o.approves === true, roomAndPay: o.roomAndPay === true, retainer: o.retainer === true, filmed: o.filmed === true,
    noCap: o.noCap === true,
    newHours: (() => { const n = pos(o.newHours); return n == null ? null : Math.max(1, Math.min(336, Math.round(n))) })(),
    countedBy: o.countedBy === 'trybe' || o.countedBy === 'platform' ? o.countedBy : null,
    statuses: Array.isArray(o.statuses) ? Array.from(new Set((o.statuses as unknown[]).filter((x): x is BrandStatus => x === 'untouched' || x === 'requested' || x === 'joined' || x === 'passed'))) : [],
  }
}

export interface FilterRow {
  perVideo: number | null
  creators: number | null
  stats: DirStats
  earningsBucket: string | null
  amazon: AmazonOf | null
  /** A read behind the Amazon match failed: a brand not found is not known. */
  amazonUnknown?: boolean
  starred: boolean
  crowd?: Crowd | null
  /** Meta ads or Top 100 read: true spending, false not, null not read. */
  spending?: boolean | null
  isNew?: boolean
  reviewDays?: number | null
  /** What it sells (lib/trybe-sells sellsOf). */
  sells?: SellsRead | null
  /** Dollars a month to TRYBE creators (creatorSpendOf), null when not known. */
  spend?: number | null
  /** On TikTok Shop: true, false, or null when its website was not checked. */
  tiktokShop?: boolean | null
  /** Its payout tier went up lately; null when the changes log could not be read. */
  tierUp?: boolean | null
  /** TRYBE's rating, stars of 5 from creators' reviews; null when it has none. */
  rating?: number | null
  /** Members' approval rate, 0 to 1; null below the pool's minimum. */
  approval?: number | null
  /** The Room and pay verdict (roomPayOf). */
  roomPay?: Pick<RoomPayRead, 'crowd' | 'pay'> | null
  /** It offers a retainer, in its terms or its own words. */
  retainer?: boolean
  /** You filmed it on TikTok, as Match my TikTok matched it. */
  filmed?: boolean
  /** Its categories on TRYBE, for Categories you don't want. */
  categories?: string[]
  /** Something caps what one video earns: true, false, or null when its pay is not read. */
  capped?: boolean | null
  /** Who counts its sales, from its pay rule on TRYBE; null when no rule pays on sales. */
  countedBy?: SalesCountedBy | null
}
export type FilterId = 'minPerVideo' | 'maxCreators' | 'maxVideos' | 'paidCreators' | 'samples' | 'onAmazon' | 'starred' | 'openOnly' | 'spending' | 'newOnly' | 'fastReview' | 'sells' | 'minSpend' | 'tiktokShop' | 'tierUp' | 'minRating' | 'approves' | 'roomAndPay' | 'retainer' | 'filmed' | 'hideCats' | 'noCap' | 'countedBy'

/** Where a brand stands with each filter that is on: passes, fails, or not
 *  known (TRYBE did not say). Pure.
 *
 *  A MINIMUM PAY NEEDS A FIGURE (Seb, 2026-10-16: "i asked to show me brands
 *  that pay $25+ per video.. if there is no data it should simply not show
 *  up there"). A brand with no pay per video is hidden by "At least $X a
 *  video", not listed after, and counted apart in `blank` so the page can say
 *  how many had no figure rather than calling them underpaying. */
export function filterCheck(r: FilterRow, f: FinderFilters): { pass: boolean; unknown: FilterId[]; failed: FilterId[]; blank: FilterId[] } {
  const unknown: FilterId[] = []
  const failed: FilterId[] = []
  const blank: FilterId[] = []
  const judge = (id: FilterId, v: boolean | null) => { if (v === null) unknown.push(id); else if (!v) failed.push(id) }
  if (f.minPerVideo) { if (r.perVideo == null) { failed.push('minPerVideo'); blank.push('minPerVideo') } else judge('minPerVideo', r.perVideo >= f.minPerVideo) }
  if (f.maxCreators) judge('maxCreators', r.creators == null ? null : r.creators <= f.maxCreators)
  if (f.maxVideos) judge('maxVideos', r.stats.videosApproved == null ? null : r.stats.videosApproved <= f.maxVideos)
  if (f.paidCreators) judge('paidCreators', r.stats.paidOut != null ? r.stats.paidOut > 0 : r.earningsBucket ? true : null)
  if (f.samples) judge('samples', r.stats.samples)
  // Not found on Amazon is a no when MVP looked (its catalog, your videos);
  // when one of those reads failed, a brand not found is not known.
  if (f.onAmazon) judge('onAmazon', onAmazon(r.amazon) ? true : r.amazonUnknown ? null : false)
  if (f.starred) judge('starred', r.starred)
  if (f.openOnly) judge('openOnly', r.crowd == null ? null : r.crowd === 'open')
  if (f.spending) judge('spending', r.spending ?? null)
  // NEW is known for every brand (TRYBE's join date or MVP's first sighting).
  if (f.newOnly) judge('newOnly', !!r.isNew)
  if (f.fastReview) judge('fastReview', r.reviewDays == null ? null : r.reviewDays <= FAST_REVIEW_DAYS)
  // WHAT IT SELLS: a brand MVP cannot tell is left out and counted, not listed after.
  if (f.sells) { if (!r.sells?.kind) { failed.push('sells'); blank.push('sells') } else judge('sells', r.sells.kinds.includes(f.sells)) }
  // WHAT IT PAYS CREATORS: like a pay minimum, no estimate is left out and counted.
  if (f.minSpend) { if (r.spend == null) { failed.push('minSpend'); blank.push('minSpend') } else judge('minSpend', r.spend >= f.minSpend) }
  // ON TIKTOK SHOP: a website not checked yet is not known, listed after.
  if (f.tiktokShop) judge('tiktokShop', r.tiktokShop ?? null)
  if (f.tierUp) judge('tierUp', r.tierUp ?? null)
  // A RATING MINIMUM NEEDS A RATING, like a pay minimum: a brand with no
  // reviews yet is left out and counted, never listed as if it passed.
  if (f.minRating) { if (r.rating == null) { failed.push('minRating'); blank.push('minRating') } else judge('minRating', r.rating >= f.minRating) }
  // APPROVES MOST VIDEOS: known once 5 members have results, listed after otherwise.
  if (f.approves) judge('approves', r.approval == null ? null : r.approval >= APPROVES_MIN)
  // ROOM AND PAYS WELL: both sides read, or not known.
  if (f.roomAndPay) judge('roomAndPay', !r.roomPay?.crowd || !r.roomPay?.pay ? null : r.roomPay.crowd !== 'crowded' && r.roomPay.pay === 'paying')
  // OFFERS RETAINERS: a brand that says nothing of one is left out and
  // counted apart, never called a no (it can still offer one in chat).
  if (f.retainer && !r.retainer) { failed.push('retainer'); blank.push('retainer') }
  // ALREADY FILMED ON TIKTOK: a brand Match my TikTok did not match is left
  // out and counted apart (a video it could not read may still show it).
  if (f.filmed && !r.filmed) { failed.push('filmed'); blank.push('filmed') }
  // CATEGORIES YOU DON'T WANT: a brand in any of them is hidden; one with no category on TRYBE stays.
  if (f.hideCats?.length) { const h = new Set(f.hideCats.map((c) => c.toLowerCase())); if ((r.categories ?? []).some((c) => h.has(String(c).toLowerCase()))) failed.push('hideCats') }
  // NO CAP: a brand whose pay is not read is not known, listed after.
  if (f.noCap) judge('noCap', r.capped == null ? null : !r.capped)
  // WHO COUNTS ITS SALES: a brand with no rule paying on sales (per video, on
  // ad spend, per click) is left out and counted apart; one counting both
  // ways passes either.
  if (f.countedBy) { if (!r.countedBy) { failed.push('countedBy'); blank.push('countedBy') } else judge('countedBy', r.countedBy === f.countedBy || r.countedBy === 'both') }
  return { pass: !failed.length, unknown, failed, blank }
}

export const FILTER_WORDS: Record<FilterId, string> = {
  minPerVideo: 'pay per video', maxCreators: 'creator count', maxVideos: 'videos approved',
  paidCreators: 'what it has paid creators', samples: 'samples', onAmazon: 'Amazon', starred: 'stars',
  openOnly: 'how crowded', spending: 'ad spend', newOnly: 'new on TRYBE', fastReview: 'how fast it decides', sells: 'what it sells', minSpend: 'what it pays creators a month',
  tiktokShop: 'TikTok Shop', tierUp: 'payout tier', minRating: 'TRYBE rating',
  approves: 'how often it approves', roomAndPay: 'room and pay', retainer: 'retainers', filmed: 'filmed on TikTok',
  hideCats: 'categories you hid', noCap: 'a cap on what a video earns', countedBy: 'who counts its sales',
}

// ── 4. YOUR STAGE: VOLUME FIRST, THEN DOUBLE DOWN ──────────────────────────

export type Stage = 'start' | 'volume' | 'double'
export interface StageRead {
  stage: Stage
  title: string
  says: string
  winners: string[]
  /** Brands winning on ads (lib/trybe-ads adWinners), with why. */
  adWins: Array<{ brand: string; why: string }>
  /** Brands joined, and videos decided across them: how much has been learned. */
  joined: number
  decided: number
  /** ROAD TO 500: videos sent to TRYBE in all; null when TRYBE gave no count. */
  sent: number | null
}

/** Seb, 2026-10-14: "road to 500 is better". Keighly Hart: one of TRYBE's
 *  founders sees creators take off around 300 videos; her member made $15K
 *  in a month at 400+. */
export const ROAD_GOAL = 500

/** Videos sent across every brand, when TRYBE says for any. Pure. */
export function sentOf(judged: Judged[]): number | null {
  const known = judged.map((j) => j.brand.submitted).filter((n): n is number => typeof n === 'number')
  return known.length ? known.reduce((a, b) => a + b, 0) : null
}

/** The road in words. Pure. */
export function roadWords(sent: number | null): string | null {
  if (sent == null) return null
  if (sent >= ROAD_GOAL) return `${sent.toLocaleString('en-US')} videos sent: past ${ROAD_GOAL}. Now it is about doubling down on what works.`
  const left = ROAD_GOAL - sent
  return `${sent.toLocaleString('en-US')} of ${ROAD_GOAL} videos sent, ${left.toLocaleString('en-US')} to go. Creators who keep going past a few hundred are the ones who take off.`
}

/** Seb's way: ask many brands and film for each that says yes until MVP sees
 *  winners (brands that pay and approve: judgeBrands' focus), then put most
 *  of the videos into those, still asking new brands at a lower pace to find
 *  the next one. Pure. */
export function stageOf(judged: Judged[], ads?: Array<{ brand: string; why: string }> | null): StageRead {
  const joined = judged.length
  const decided = judged.reduce((n, j) => n + (j.brand.approved ?? 0) + (j.brand.rejected ?? 0), 0)
  // Winners: brands that pay and approve (judgeBrands' focus), and brands
  // where your videos win as ads (earned in the last 30 days, hooking
  // people). Your ads, live (SCOUT 1.47.0) adds the second kind.
  const focus = judged.filter((j) => j.verdict === 'focus').map((j) => j.brand.name)
  const adWins = (ads || []).filter((a) => a.brand)
  const winners = [...focus, ...adWins.map((a) => a.brand).filter((b) => !focus.some((f) => f.toLowerCase() === b.toLowerCase()))]
  if (!joined) {
    return { stage: 'start', title: 'Start with volume', says: 'Ask many brands that fit your channel. Each one that says yes teaches you how brands approve and pay. MVP finds your winners from your own numbers as they come in.', winners, adWins, joined, decided, sent: sentOf(judged) }
  }
  if (!winners.length) {
    return {
      stage: 'volume', title: 'Volume: learn what pays',
      says: `You are in ${joined} brand${joined === 1 ? '' : 's'}${decided ? `, ${decided} video${decided === 1 ? '' : 's'} decided` : ''}. Keep asking new brands and film for every one that says yes. Once a brand pays you and approves your videos, MVP marks it a winner here.`,
      winners, adWins, joined, decided, sent: sentOf(judged),
    }
  }
  const few = winners.length < 3
  return {
    stage: 'double', title: few ? 'Winners found: double down, keep testing' : 'Double down on your winners',
    says: few
      ? `${winners.join(' and ')} ${winners.length === 1 ? 'pays' : 'pay'} you. Put most of your videos into ${winners.length === 1 ? 'it' : 'them'} (This week plans 30 a month each), and keep asking new brands to find your next winner.`
      : `${winners.slice(0, 5).join(', ')} pay you. Put most of your videos into them: This week plans 30 a month each. Ask new brands at a slower pace, to replace any that slow down.`,
    winners, adWins, joined, decided, sent: sentOf(judged),
  }
}

// ── NEW ON TRYBE ────────────────────────────────────────────────────────────

/** A brand is NEW when TRYBE says it joined in the last 30 days, or MVP
 *  first saw it in the last 14 days. MVP's own first sighting counts only
 *  after its first ever collection (two days in), or every brand would read
 *  new the week MVP started collecting. Pure. */
export function isNewBrand(input: { joinedAt: string | null | undefined; firstSeen: string | null | undefined; firstEver: string | null | undefined; now: number }): boolean {
  const DAY = 86_400_000
  const j = input.joinedAt ? Date.parse(input.joinedAt) : NaN
  if (Number.isFinite(j) && input.now - j <= 30 * DAY && input.now >= j) return true
  const f = input.firstSeen ? Date.parse(input.firstSeen) : NaN
  const e = input.firstEver ? Date.parse(input.firstEver) : NaN
  if (!Number.isFinite(f) || !Number.isFinite(e)) return false
  return f - e > 2 * DAY && input.now - f <= 14 * DAY
}

/** NEW WITHIN A NUMBER OF HOURS, for Today's Hunt: TRYBE says it joined in
 *  that time, or MVP first saw it in that time after its first ever
 *  collection (two days in). Pure. */
export function isNewWithin(input: { joinedAt: string | null | undefined; firstSeen: string | null | undefined; firstEver: string | null | undefined; now: number }, hours: number): boolean {
  const H = 3_600_000, DAY = 86_400_000
  const j = input.joinedAt ? Date.parse(input.joinedAt) : NaN
  if (Number.isFinite(j)) return input.now >= j && input.now - j <= hours * H
  const f = input.firstSeen ? Date.parse(input.firstSeen) : NaN
  const e = input.firstEver ? Date.parse(input.firstEver) : NaN
  if (!Number.isFinite(f) || !Number.isFinite(e)) return false
  return f - e > 2 * DAY && input.now - f <= hours * H
}

// ── A MIX OF BIG AND SMALL (Keighly Hart's $15K month, Seb 2026-10-14: "a
// mix is a great idea"). Big brands have a proven product and ad spend, but
// are crowded and slow; small and new brands are where you become a top
// creator. Every batch MVP finds keeps both, and Find brands shows your mix.

export type BrandSize = 'small' | 'mid' | 'big' | 'unknown'
export const SMALL_MAX = 40
export const BIG_MIN = 150
/** At least this share of a batch is small brands, and this share big, when there are enough of each. */
export const MIX_SMALL = 0.4
export const MIX_BIG = 0.2

export const sizeOf = (creators: number | null | undefined): BrandSize =>
  typeof creators !== 'number' || !Number.isFinite(creators) ? 'unknown' : creators < SMALL_MAX ? 'small' : creators >= BIG_MIN ? 'big' : 'mid'

/** The best `want` of a ranked list, keeping a mix: small brands get at
 *  least MIX_SMALL of the places and big ones MIX_BIG, when there are that
 *  many; the rest go by rank. Rank order is kept in the result. Pure. */
export function mixPick<T>(ranked: T[], want: number, creatorsOf: (x: T) => number | null | undefined): T[] {
  if (ranked.length <= want) return ranked.slice()
  const chosen = new Set<number>()
  const take = (size: BrandSize, n: number) => {
    for (let i = 0; i < ranked.length && n > 0; i++) if (!chosen.has(i) && sizeOf(creatorsOf(ranked[i])) === size) { chosen.add(i); n-- }
  }
  take('small', Math.ceil(want * MIX_SMALL))
  take('big', Math.floor(want * MIX_BIG))
  for (let i = 0; i < ranked.length && chosen.size < want; i++) chosen.add(i)
  return ranked.filter((_, i) => chosen.has(i))
}

export interface MixRead { small: number; mid: number; big: number; unknown: number; says: string | null }

/** Your asks so far, by size, and what to do about it. Pure. */
export function mixOf(creators: Array<number | null | undefined>): MixRead {
  const m = { small: 0, mid: 0, big: 0, unknown: 0 }
  for (const c of creators) m[sizeOf(c)]++
  const known = m.small + m.mid + m.big
  let says: string | null = null
  if (known >= 10) {
    const small = m.small / known, big = m.big / known
    if (small < 0.25) says = `Only ${Math.round(small * 100)}% of the brands you asked are small. Ask more small and new brands: that is where you become a top creator. Try the New this week and Untapped lists.`
    else if (big < 0.1 && m.big + m.mid > 0) says = `Almost all the brands you asked are small. Add a few big ones too: a proven product and real ad spend.`
    else says = `A good mix: ${Math.round(small * 100)}% small brands, ${Math.round(big * 100)}% big.`
  }
  return { ...m, says }
}
