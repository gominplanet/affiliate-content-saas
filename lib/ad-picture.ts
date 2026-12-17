/**
 * AD WATCH PICTURE MATCH (Seb, 2026-12-17: "Automatic picture match").
 *
 * TRYBE never shows a member the Trybe link of a video, and the start of a
 * TRYBE video id is not it (0 of 112 brand-page ads matched one). A brand's
 * own page runs creators' videos under its own name, each with that video's
 * Trybe link, so the one way left to tell which of those ads runs the
 * member's video is its picture.
 *
 * SCOUT (1.74.0, extension/background.js adPicStep) reads, in the member's
 * browser, the picture on each brand-page ad that carries a Trybe link and
 * the member's TRYBE thumbnails at that brand, and hands MVP a fingerprint of
 * each: a 256-bit difference hash of the whole picture and of its centre
 * square, never the picture. This file decides the matches. Pure, no I/O.
 *
 * A match is only said when one of the member's videos is close and every
 * other video at the brand is clearly further: the member's videos for one
 * brand often look alike (same product, same room). Close but not sure is
 * counted and said, never used. How accurate it is will only be known from
 * the first real scans, so every count is shown.
 */

export interface PicHash {
  /** The whole picture, 16 by 16 difference hash, as 64 hex characters. */
  f: string
  /** Which of its bits are sure: the two greys differ by 3 levels or more.
   *  A bit between two nearly equal greys (a wall, the sky) can flip when
   *  the picture is recompressed, so it is left out. All sure when missing. */
  fm: string
  /** The centre square (side = the shorter edge), the same way. */
  s: string
  sm: string
  /** Width over height. */
  ar: number
  /** Nearly one colour (a black first frame, a blank card): never compared. */
  flat: boolean
}

export const PIC_BITS = 256
// Measured (2026-12-17) with SCOUT's own fingerprint code in Chromium: the
// same picture at another size and JPEG quality, cut to a centre square or
// to 4:5 the way Meta crops a tall video, is 0 sure bits apart; different
// product thumbnails in the same bold style are 94 to 159 of 256 apart; two
// drawn videos in the same room with different things in front, 26 to 32
// (0.10 to 0.125). So a match is far under the look-alikes, and the next
// video must be clearly further.
/** A match: at most this share of the sure bits apart (about 15 of 256). */
export const PICTURE_MATCH = 0.06
/** And every other video at the brand at least this much further. */
export const PICTURE_MARGIN = 0.05
/** Close, but not a match: counted and said, never used. */
export const PICTURE_NEAR = 0.15
/** Pictures whose shapes differ by more than this share are compared by their centre squares only. */
const SAME_SHAPE = 0.06
/** Matches whose IDs are not the start of the video's TRYBE id, with none
 *  that is, before the start of the id is taken as not the link's ID. */
export const PICTURE_RULE_MIN = 3

const HEX64 = /^[0-9a-f]{64}$/
const ALL = 'f'.repeat(64)
/** Fewer bits sure in both pictures than this, and all 256 are compared. */
const MIN_SURE = 64

/** A fingerprint from SCOUT, checked: anything else is no fingerprint. */
export function cleanPicHash(raw: unknown): PicHash | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const f = typeof r.f === 'string' ? r.f.toLowerCase() : ''
  const s = typeof r.s === 'string' ? r.s.toLowerCase() : ''
  const mask = (v: unknown) => (typeof v === 'string' && HEX64.test(v.toLowerCase()) ? v.toLowerCase() : ALL)
  const ar = typeof r.ar === 'number' && Number.isFinite(r.ar) && r.ar > 0.05 && r.ar < 20 ? r.ar : 0
  if (!HEX64.test(f) || !HEX64.test(s) || !ar) return null
  return { f, fm: mask(r.fm), s, sm: mask(r.sm), ar, flat: r.flat === true }
}

const POP = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4]
/** How many bits two hex hashes of the same length differ in. */
export function bitsApart(a: string, b: string): number {
  let d = 0
  for (let i = 0; i < a.length && i < b.length; i++) d += POP[parseInt(a[i], 16) ^ parseInt(b[i], 16)]
  return d + Math.abs(a.length - b.length) * 4
}

/** The share of the bits sure in both hashes that differ, 0 to 1. When too
 *  few are sure in both (a plain picture), every bit counts. */
export function sureApart(a: string, am: string, b: string, bm: string): number {
  let diff = 0, sure = 0
  for (let i = 0; i < 64; i++) {
    const m = parseInt(am[i] ?? 'f', 16) & parseInt(bm[i] ?? 'f', 16)
    diff += POP[(parseInt(a[i], 16) ^ parseInt(b[i], 16)) & m]
    sure += POP[m]
  }
  return sure >= MIN_SURE ? diff / sure : bitsApart(a, b) / PIC_BITS
}

/** How far apart two pictures are, 0 (the same) to 1: their centre squares,
 *  and their whole pictures too when they are the same shape. A crop Meta
 *  makes of a tall video keeps its width, so the centre squares still line up. */
export function picDistance(a: PicHash, b: PicHash): number {
  const sq = sureApart(a.s, a.sm, b.s, b.sm)
  const sameShape = Math.abs(a.ar - b.ar) / Math.max(a.ar, b.ar) <= SAME_SHAPE
  return sameShape ? Math.min(sq, sureApart(a.f, a.fm, b.f, b.fm)) : sq
}

export interface PicAd { libraryId: string; trybeId: string; h: PicHash }
export interface PicVideo { submissionId: string; h: PicHash }
export interface PicMatch {
  trybeId: string
  submissionId: string
  /** The closest of its ads, 0 to 1. */
  distance: number
  /** The ads carrying this ID whose picture matched. */
  ads: string[]
}
export interface PicResult {
  matches: PicMatch[]
  /** Ad pictures compared with at least one of the member's thumbnails. */
  compared: number
  /** Ads close to one of the member's videos, but not close enough to say. */
  near: number
  /** IDs left out because their ads matched different videos, or a video matched two IDs. */
  conflicts: number
  /** Pictures of one colour, not compared. */
  flat: number
}

/** The brand-page ads whose picture is one of the member's videos, by Trybe
 *  ID. One ID is one video, and one video has one ID: an ID whose ads point
 *  at different videos, or a video two IDs point at, is left out. Pure. */
export function pictureMatches(ads: PicAd[], videos: PicVideo[]): PicResult {
  const vids: PicVideo[] = []
  const seenSub = new Set<string>()
  let flat = 0
  for (const v of videos) {
    if (!v.submissionId || seenSub.has(v.submissionId)) continue
    seenSub.add(v.submissionId)
    if (v.h.flat) { flat++; continue }
    vids.push(v)
  }
  const out: PicResult = { matches: [], compared: 0, near: 0, conflicts: 0, flat }
  if (!vids.length) {
    out.flat += ads.filter((a) => a.h.flat).length
    return out
  }
  // Each ad's closest video, when it is clearly the closest.
  const byId = new Map<string, Array<{ libraryId: string; submissionId: string | null; distance: number }>>()
  for (const a of ads) {
    if (!/^[0-9a-f]{8}$/.test(a.trybeId)) continue
    if (a.h.flat) { out.flat++; continue }
    out.compared++
    let best = Infinity, second = Infinity, bestSub = ''
    for (const v of vids) {
      const d = picDistance(a.h, v.h)
      if (d < best) { second = best; best = d; bestSub = v.submissionId } else if (d < second) second = d
    }
    const sure = best <= PICTURE_MATCH && second - best >= PICTURE_MARGIN
    if (!sure && best <= PICTURE_NEAR) out.near++
    const list = byId.get(a.trybeId) ?? []
    list.push({ libraryId: a.libraryId, submissionId: sure ? bestSub : null, distance: best })
    byId.set(a.trybeId, list)
  }
  // One ID, one video.
  const picked: PicMatch[] = []
  for (const [trybeId, list] of Array.from(byId.entries())) {
    const subs = new Set(list.map((x) => x.submissionId).filter((x): x is string => !!x))
    if (!subs.size) continue
    if (subs.size > 1) { out.conflicts++; continue }
    const submissionId = Array.from(subs)[0]
    const hit = list.filter((x) => x.submissionId === submissionId)
    picked.push({ trybeId, submissionId, distance: Math.min(...hit.map((x) => x.distance)), ads: hit.map((x) => x.libraryId).sort() })
  }
  // One video, one ID.
  const idsOf = new Map<string, number>()
  for (const m of picked) idsOf.set(m.submissionId, (idsOf.get(m.submissionId) ?? 0) + 1)
  for (const m of picked) {
    if ((idsOf.get(m.submissionId) ?? 0) > 1) out.conflicts++
    else out.matches.push(m)
  }
  out.matches.sort((x, y) => x.distance - y.distance || x.trybeId.localeCompare(y.trybeId))
  return out
}

/** What SCOUT says about one brand's pictures (extension/background.js adPicStep). */
export interface PicReport {
  /** Brand-page ads with a Trybe link and a picture, and how many SCOUT read. */
  adsTried: number
  adsRead: number
  /** The member's thumbnails at this brand, and how many SCOUT read. */
  thumbsTried: number
  thumbsRead: number
  /** Chrome was not allowed to read the pictures. */
  notAllowed: boolean
  /** Servers SCOUT has no way to read pictures from (host names only). */
  hostsMissing: string[]
  /** Why pictures could not be read, with how many. */
  failed: Record<string, number>
  /** SCOUT ran out of the time it gives pictures. */
  cut: boolean
}

/** SCOUT's picture report, checked. */
export function cleanPicReport(raw: unknown): PicReport | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0)
  const failed: Record<string, number> = {}
  if (r.failed && typeof r.failed === 'object') {
    for (const [k, v] of Object.entries(r.failed as Record<string, unknown>).slice(0, 12)) if (num(v)) failed[String(k).slice(0, 40)] = num(v)
  }
  const hostsMissing = (Array.isArray(r.hostsMissing) ? r.hostsMissing : []).filter((h): h is string => typeof h === 'string' && /^[a-z0-9.-]{3,120}$/i.test(h)).slice(0, 6)
  return { adsTried: num(r.adsTried), adsRead: num(r.adsRead), thumbsTried: num(r.thumbsTried), thumbsRead: num(r.thumbsRead), notAllowed: r.notAllowed === true, hostsMissing, failed, cut: r.cut === true }
}

const n = (x: number) => x.toLocaleString('en-US')
const pics = (k: number, one = 'picture', many = 'pictures') => `${n(k)} ${k === 1 ? one : many}`

/** The line said after one brand's pictures were compared, or null when there
 *  was nothing to compare. A picture that could not be read is never a "no
 *  match": the counts say which is which. Pure. */
export function pictureLine(name: string, o: { report: PicReport | null; result: PicResult | null; thumbsKnown: number; saved: number | null; saveError?: string | null }): { text: string; tone: 'ok' | 'warn' | 'bad' | 'info' } | null {
  const r = o.report
  if (!r || !r.adsTried) return null
  if (!o.thumbsKnown) return { text: `${name}: ${pics(r.adsTried, 'brand-page ad', 'brand-page ads')} with a Trybe link, but TRYBE gave MVP no thumbnails of your videos here, so no picture was compared.`, tone: 'warn' }
  if (r.notAllowed) return { text: `${name}: pictures were not compared, because Chrome was not allowed to let SCOUT read them. Press Scan again and allow it to match the brand's own ads to your videos.`, tone: 'warn' }
  if (r.hostsMissing.length && !r.thumbsRead) return { text: `${name}: pictures were not compared. Your TRYBE thumbnails are kept on ${r.hostsMissing.join(', ')}, which SCOUT cannot read pictures from yet.`, tone: 'warn' }
  const reasons = Object.entries(r.failed).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${n(v)} ${k}`).join(', ')
  if (!r.adsRead || !r.thumbsRead) {
    return { text: `${name}: pictures were not compared. SCOUT read ${n(r.adsRead)} of ${pics(r.adsTried, 'ad picture', 'ad pictures')} and ${n(r.thumbsRead)} of ${pics(r.thumbsTried, 'thumbnail', 'thumbnails')}${reasons ? ` (not read: ${reasons})` : ''}.`, tone: 'warn' }
  }
  const res = o.result
  const m = res?.matches.length ?? 0
  const parts = [`${name}: SCOUT compared ${pics(res?.compared ?? 0, 'brand-page ad picture', 'brand-page ad pictures')} with ${pics(r.thumbsRead, 'of your TRYBE thumbnails', 'of your TRYBE thumbnails')}`]
  parts.push(m ? `${n(m)} Trybe ${m === 1 ? 'ID is' : 'IDs are'} on ads whose picture is one of your videos` : 'none is clearly one of your videos')
  if (res?.near) parts.push(`${n(res.near)} ${res.near === 1 ? 'was' : 'were'} close to one but not close enough to say`)
  if (res?.conflicts) parts.push(`${n(res.conflicts)} left out because ${res.conflicts === 1 ? 'its pictures pointed' : 'their pictures pointed'} at different videos`)
  const unread = (r.adsTried - r.adsRead) + (r.thumbsTried - r.thumbsRead)
  if (unread > 0) parts.push(`${pics(unread)} not read${reasons ? ` (${reasons})` : ''}`)
  if (r.cut) parts.push('SCOUT ran out of time for the rest')
  let tail = ''
  if (m && o.saveError) tail = ` The matches were not saved: ${o.saveError}.`
  else if (m && o.saved === 0) tail = ' MVP already knew them.'
  return { text: `${parts.join('; ')}.${tail}`, tone: m && o.saveError ? 'bad' : m ? 'ok' : 'info' }
}
