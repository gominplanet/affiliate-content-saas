// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE AGAINST META, BRAND BY BRAND (Seb, 2026-12-15: "build it yes"). Two
// counts of the same thing from two places:
//   - TRYBE's Analytics (lib/trybe-ads, read from the creator's own TRYBE
//     through SCOUT): the live ads Trybe tracks, from the brands' ad accounts
//     connected to Trybe. Only those can be credited by Trybe.
//   - Ad Watch (lib/ad-watch): the ads Meta's public Ad Library shows running
//     the member's videos, by their name on a partnership ad or their Trybe ID
//     in the link.
// Where Meta shows more ads than TRYBE tracks, the rest may never be credited
// to the member: that number is the gap, and it goes into the brand's
// question in Sales tracking as two facts, never as a guess.
//
// TRYBE may only say which videos are live, not how many ads: then the two
// counts are in different units and are shown side by side, never subtracted.
// Where TRYBE tracks ads Ad Watch did not find, that is said too: it means Ad
// Watch is missing them, not that they do not run. Pure, tested in
// scripts/test-ad-gap.

import type { AdVideo } from './trybe-ads'
import { normName } from './ad-watch'

/** TRYBE's longest window, the one read here. */
export const TRYBE_GAP_DAYS = 30
/** TRYBE lists at most this many videos (by earnings), so a full list may leave some out. */
export const TRYBE_LIST_MAX = 100
/** A gap this many ads or more is said in What needs you. */
export const GAP_MIN = 5

const n = (x: number) => x.toLocaleString('en-US')
const plural = (k: number, one: string, many = `${one}s`) => `${n(k)} ${k === 1 ? one : many}`

/** One brand, as TRYBE's Analytics counts it. */
export interface TrybeLive {
  brandId: string | null
  brand: string
  /** Videos TRYBE listed with ad results at the brand in the window. */
  videos: number
  /** TRYBE's own count of live ads, added up over the videos that carried
   *  one; null when none did. */
  liveAds: number | null
  /** Videos TRYBE marked live now; null when it marked none either way. */
  liveVideos: number | null
}

/** What TRYBE's Analytics said, for the whole account. */
export interface TrybeRead {
  brands: TrybeLive[]
  /** Videos TRYBE listed. At TRYBE_LIST_MAX the list may leave some out. */
  listed: number
}

/** TRYBE's videos, per brand. Pure. */
export function trybeLiveByBrand(videos: AdVideo[]): TrybeLive[] {
  const by = new Map<string, AdVideo[]>()
  for (const v of videos) {
    const k = v.brandId ? `id:${v.brandId}` : v.brand ? `n:${normName(v.brand)}` : ''
    if (!k) continue
    by.set(k, [...(by.get(k) ?? []), v])
  }
  return Array.from(by.values()).map((list) => {
    const counted = list.filter((v) => v.liveAds != null)
    const flagged = list.filter((v) => v.live != null)
    return {
      brandId: list.find((v) => v.brandId)?.brandId ?? null,
      brand: list.find((v) => v.brand)?.brand ?? 'A brand',
      videos: list.length,
      liveAds: counted.length ? counted.reduce((a, v) => a + (v.liveAds as number), 0) : null,
      liveVideos: flagged.length ? flagged.filter((v) => v.live).length : null,
    }
  })
}

/** One brand, as Ad Watch read it in Meta's Ad Library. */
export interface MetaSide {
  brandKey: string
  brandId: string | null
  name: string
  /** Active ads running the member's videos. */
  active: number
  /** Of those, carrying one of the member's Trybe IDs. */
  withMyId: number
  /** Of those, neither yes nor no: an ID MVP saw only on ads with the
   *  member's name, or a link MVP could not see. Never counted as "no ID". */
  unsure?: number
  /** Ad Watch has read the brand at least once. */
  scanned: boolean
  complete: boolean
}

export type GapKind = 'more-on-meta' | 'none-on-trybe' | 'missing-on-meta' | 'not-read' | 'side-by-side' | 'even'

export interface AdGap {
  brandKey: string | null
  brandId: string | null
  brand: string
  /** Meta's count; null when Ad Watch has not read the brand. */
  meta: number | null
  /** TRYBE's count and its unit; null when TRYBE listed nothing live there. */
  trybe: { count: number; unit: 'ads' | 'videos' } | null
  /** Meta's ads beyond TRYBE's, when both count ads. Null when it cannot be said. */
  untracked: number | null
  kind: GapKind
  text: string
}

/** TRYBE's count in words: "12 live ads", "4 of your videos as live". */
export function trybeWords(t: { count: number; unit: 'ads' | 'videos' }): string {
  return t.unit === 'ads' ? plural(t.count, 'live ad') : `${n(t.count)} of your ${t.count === 1 ? 'video' : 'videos'} as live`
}

const trybeCount = (t: TrybeLive | undefined): AdGap['trybe'] => {
  if (!t) return null
  if (t.liveAds != null && t.liveAds > 0) return { count: t.liveAds, unit: 'ads' }
  if (t.liveVideos != null && t.liveVideos > 0) return { count: t.liveVideos, unit: 'videos' }
  return null
}

/** Every brand where the two counts say something, the biggest gaps first.
 *  `trybe` is what TRYBE's Analytics said; without it there is nothing to
 *  compare, and the page says why TRYBE was not read. Pure. */
export function adGaps(meta: MetaSide[], trybe: TrybeRead): AdGap[] {
  const days = TRYBE_GAP_DAYS
  const cut = trybe.listed >= TRYBE_LIST_MAX
  const byId = new Map(trybe.brands.filter((t) => t.brandId).map((t) => [t.brandId as string, t]))
  const byName = new Map(trybe.brands.map((t) => [normName(t.brand), t]))
  const used = new Set<TrybeLive>()
  const out: AdGap[] = []

  for (const m of meta) {
    const t = (m.brandId ? byId.get(m.brandId) : undefined) ?? byName.get(normName(m.name))
    if (t) used.add(t)
    const T = trybeCount(t)
    const brand = m.name
    const base = { brandKey: m.brandKey, brandId: m.brandId, brand, trybe: T }
    if (!m.scanned) {
      if (T) out.push({ ...base, meta: null, untracked: null, kind: 'not-read', text: `TRYBE tracks ${trybeWords(T)} at ${brand} in the last ${days} days. Ad Watch has not read ${brand}'s ads in Meta's Ad Library yet.` })
      continue
    }
    const M = m.active
    const partial = m.complete ? '' : ' The last scan of it was not complete.'
    if (M > 0 && !T) {
      // TRYBE lists nothing live there. With a full list, the brand's live videos may only be outside it.
      out.push({
        ...base, meta: M, untracked: cut ? null : M, kind: 'none-on-trybe',
        text: cut
          ? `Meta shows ${plural(M, 'ad')} running your videos at ${brand}. TRYBE's list of your top ${n(TRYBE_LIST_MAX)} videos for the last ${days} days shows none live at ${brand}, so it may leave them out.`
          : `Meta shows ${plural(M, 'ad')} running your videos at ${brand}, and TRYBE tracks none of them live in the last ${days} days. Their sales may not be credited to you.`,
      })
      continue
    }
    if (!T) continue
    if (M === 0) {
      out.push({ ...base, meta: 0, untracked: null, kind: 'missing-on-meta', text: `TRYBE tracks ${trybeWords(T)} at ${brand}, but Ad Watch found none of them in Meta's Ad Library. They may run from a page it did not read, or under a Trybe ID it does not know yet.${partial}` })
      continue
    }
    const noId = Math.max(0, M - m.withMyId - (m.unsure ?? 0))
    if (T.unit === 'videos') {
      out.push({ ...base, meta: M, untracked: null, kind: 'side-by-side', text: `Meta shows ${plural(M, 'ad')} running your videos at ${brand}; TRYBE counts ${trybeWords(T)} there. TRYBE did not say how many ads, so the two are not subtracted.${noId ? ` ${n(noId)} of Meta's ${noId === 1 ? 'ad carries' : 'ads carry'} no Trybe ID of yours.` : ''}` })
      continue
    }
    if (M > T.count && cut) {
      // A count from a cut list is a floor: the brand may have more live videos outside it.
      out.push({ ...base, meta: M, untracked: null, kind: 'side-by-side', text: `Meta shows ${plural(M, 'ad')} running your videos at ${brand}; TRYBE's list of your top ${n(TRYBE_LIST_MAX)} videos tracks ${trybeWords(T)} there, and may leave some out, so the two are not subtracted.` })
      continue
    }
    if (M > T.count) {
      const u = M - T.count
      out.push({ ...base, meta: M, untracked: u, kind: 'more-on-meta', text: `Meta shows ${plural(M, 'ad')} running your videos at ${brand}; TRYBE tracks ${n(T.count)}. The other ${n(u)} may not be credited to you.` })
    } else {
      out.push({ ...base, meta: M, untracked: 0, kind: 'even', text: `TRYBE tracks ${trybeWords(T)} at ${brand}, and Meta shows ${plural(M, 'ad')} running your videos.${M < T.count ? partial : ''}` })
    }
  }

  // Brands TRYBE tracks ads at that Ad Watch does not watch at all.
  for (const t of trybe.brands) {
    if (used.has(t)) continue
    const T = trybeCount(t)
    if (!T) continue
    out.push({ brandKey: null, brandId: t.brandId, brand: t.brand, meta: null, trybe: T, untracked: null, kind: 'not-read', text: `TRYBE tracks ${trybeWords(T)} at ${t.brand} in the last ${days} days. Ad Watch has not read ${t.brand}'s ads in Meta's Ad Library yet.` })
  }

  const rank: Record<GapKind, number> = { 'more-on-meta': 0, 'none-on-trybe': 1, 'missing-on-meta': 2, 'side-by-side': 3, 'not-read': 4, even: 5 }
  return out.sort((a, b) => rank[a.kind] - rank[b.kind] || (b.untracked ?? 0) - (a.untracked ?? 0) || (b.meta ?? 0) - (a.meta ?? 0) || (b.trybe?.count ?? 0) - (a.trybe?.count ?? 0) || a.brand.localeCompare(b.brand))
}

/** The gaps worth a line in What needs you: Meta shows at least GAP_MIN ads
 *  TRYBE does not track, or TRYBE tracks ads Ad Watch cannot find. Pure. */
export const gapAlerts = (gaps: AdGap[]): AdGap[] => gaps.filter((g) => ((g.kind === 'more-on-meta' || g.kind === 'none-on-trybe') && (g.untracked ?? 0) >= GAP_MIN) || g.kind === 'missing-on-meta')

/** TRYBE's count for a brand, for the question in Sales tracking: by Trybe
 *  brand id, else by name. Null when TRYBE tracks nothing live there. Pure. */
export function trybeCountFor(trybe: TrybeRead | null, brand: { brandId?: string | null; name: string }): { count: number; unit: 'ads' | 'videos' } | null {
  // For the scan's order only: a floor from a cut list still ranks the brand.
  return trybe ? trybeCount(trybeAt(trybe, brand)) : null
}

/** The scan's order: brands where TRYBE tracks the most live ads (or live
 *  videos) first, the likeliest to show the member's ads in Meta. Pure. */
export function trybeRank(trybe: TrybeRead | null, brand: { brandId?: string | null; name: string }): number {
  const c = trybeCountFor(trybe, brand)
  return c ? c.count : 0
}

/** TRYBE's Analytics answer (components/labs/useTrybeAds readAds) as the
 *  counts here, or why there are none: never an empty read that looks like
 *  "TRYBE tracks nothing". Pure. */
export function trybeReadOf(r: { source: 'full' | 'earnings'; videos: AdVideo[]; videosRead?: boolean; videosWhy?: string | null } | null, problem: string | null): { read: TrybeRead | null; why: string | null } {
  if (!r) return { read: null, why: problem || 'SCOUT did not answer.' }
  if (r.source !== 'full') return { read: null, why: 'Your live ads per brand need SCOUT 1.47.0 or later; this SCOUT only reads what you earned.' }
  if (r.videosRead === false) return { read: null, why: `TRYBE's list of your ad videos could not be read (${r.videosWhy || 'no reason given'}).` }
  return { read: { brands: trybeLiveByBrand(r.videos), listed: r.videos.length }, why: null }
}

/** TRYBE's count at a brand as listed, a floor when the list was cut. */
const trybeAt = (trybe: TrybeRead, brand: { brandId?: string | null; name: string }): TrybeLive | undefined =>
  (brand.brandId ? trybe.brands.find((x) => x.brandId === brand.brandId) : undefined) ?? trybe.brands.find((x) => normName(x.brand) === normName(brand.name))

/** For Sales tracking's question: TRYBE's count at a brand, null when TRYBE
 *  tracks none there, undefined when that cannot be said (TRYBE not read, or
 *  a full list, which may leave out some or all of the brand's videos: its
 *  count would only be a floor, and the question to the brand never carries
 *  a guess). Pure. */
export function trybeFactFor(trybe: TrybeRead | null, brand: { brandId?: string | null; name: string }): { count: number; unit: 'ads' | 'videos' } | null | undefined {
  if (!trybe) return undefined
  if (trybe.listed >= TRYBE_LIST_MAX) return undefined
  return trybeCount(trybeAt(trybe, brand))
}
