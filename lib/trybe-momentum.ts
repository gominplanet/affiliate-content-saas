// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// AD MOMENTUM (Seb, 2026-11-30, from Huntr: "let's do number 3"). Two things
// a count of Meta ads today does not say: whether the brand runs more ads
// than before or fewer, and how long its ads have run. An ad that has run for
// months is selling, or the brand would have turned it off.
//   - More or fewer: the Meta ad counts MVP read for the brand over time (each
//     read SCOUT hands MVP is kept, with the changes log from before that),
//     the count now against the read closest to a month before it.
//   - How long: the brand's own ads in MVP's Meta ads gallery, each with the
//     day Meta says it started running.
// A brand with one read only, or reads too close together, has no trend:
// that is said as not known, never as steady. Pure, so it is tested
// (scripts/test-trybe-momentum.ts).

/** The trybe_directory_meta key that keeps a brand's Meta ad reads. */
export const AD_READS_PREFIX = 'adreads:'
/** Reads kept per brand, newest last. */
export const AD_READS_MAX = 16
/** The trend compares the count now with the read closest to this long before it. */
export const MOMENTUM_WINDOW_DAYS = 30
/** A read closer to now than this is too close to call a trend from. */
export const MOMENTUM_MIN_DAYS = 7
/** A read older than this is too old to compare with. */
export const MOMENTUM_MAX_DAYS = 90
/** An ad running this long is one that sells. */
export const LONG_AD_DAYS = 30

const DAY = 86_400_000

/** One Meta count. `page`: taken on the brand's own Page (migration 486). A 0
 *  without it was found by the brand's name and says nothing of its ads
 *  (lib/trybe-pick metaZeroByName), so it is never kept or read as a read. */
export interface AdRead { at: string; n: number; page?: boolean }
export type AdTrend = 'rising' | 'falling' | 'steady' | 'started' | 'stopped'

export interface AdMomentum {
  /** Null when MVP has no read far enough back to compare with. */
  trend: AdTrend | null
  /** The earlier count and when it was read. */
  from: number | null
  fromAt: string | null
  /** The count now and when it was read. */
  to: number | null
  toAt: string | null
  /** Days between the two reads. */
  days: number | null
  /** The longest any of its own ads had run when MVP read it, in days; null when none was read. */
  longestDays: number | null
  /** Its own ads MVP read, and how many had run LONG_AD_DAYS or more. */
  adsRead: number
  longAds: number
}

const whole = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null)

/** The kept reads, as stored: dated, whole, oldest first. Pure. */
export function readAdReads(raw: unknown): AdRead[] {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { reads?: unknown }).reads) ? (raw as { reads: unknown[] }).reads : []
  const out: AdRead[] = []
  for (const r of list) {
    if (!r || typeof r !== 'object') continue
    const at = String((r as { at?: unknown }).at ?? ''), n = whole((r as { n?: unknown }).n)
    const page = (r as { page?: unknown }).page === true
    // A 0 not taken on the brand's own Page is no read (Seb, 2026-12-09).
    if (n === 0 && !page) continue
    if (n != null && Number.isFinite(Date.parse(at))) out.push({ at: new Date(Date.parse(at)).toISOString(), n, ...(page ? { page: true } : {}) })
  }
  return out.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}

/** A new read added to the kept ones: the read before it is kept too (the
 *  count MVP had, when it had one), one read a day at most (the day's last),
 *  the newest AD_READS_MAX. Pure. */
export function addAdRead(had: unknown, read: AdRead, before?: { n: number | null; at: string | null } | null): { reads: AdRead[] } {
  const all = readAdReads(had)
  // The count before, unless it was a 0 found by name (no read of its ads).
  if (before && before.n != null && before.n > 0 && before.at && Number.isFinite(Date.parse(before.at)) && !all.length) all.push({ at: new Date(Date.parse(before.at)).toISOString(), n: Math.round(before.n) })
  if (Math.round(read.n) === 0 && !read.page) return { reads: all.slice(-AD_READS_MAX) }
  all.push({ at: new Date(Date.parse(read.at)).toISOString(), n: Math.round(read.n), ...(read.page ? { page: true } : {}) })
  const byDay = new Map<string, AdRead>()
  for (const r of all.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) byDay.set(r.at.slice(0, 10), r)
  return { reads: Array.from(byDay.values()).slice(-AD_READS_MAX) }
}

/** The reads in MVP's changes log ("ads" from before to after), so a brand
 *  read before reads were kept has a history too. Pure. */
export function readsFromChanges(changes: Array<{ before: string | null; after: string | null; at: string }>): AdRead[] {
  const out: AdRead[] = []
  const num = (v: string | null) => { const n = Number(v); return v != null && v !== '' && Number.isFinite(n) && n >= 0 ? Math.round(n) : null }
  for (const c of changes) {
    const t = Date.parse(c.at)
    if (!Number.isFinite(t)) continue
    const a = num(c.after), b = num(c.before)
    // The log does not say how a count was taken, so a 0 in it may be one
    // found by name: left out (Seb, 2026-12-09). The reads kept say it.
    // The count before the change was read before it: a day earlier at most.
    if (b != null && b > 0) out.push({ at: new Date(t - DAY).toISOString(), n: b })
    if (a != null && a > 0) out.push({ at: new Date(t).toISOString(), n: a })
  }
  return out.sort((x, y) => Date.parse(x.at) - Date.parse(y.at))
}

/** More ads than before, fewer, about the same, started or stopped, and how
 *  long its ads have run. `now` is the count MVP has today (null when it has
 *  none fresh enough to trust). Pure. */
export function momentumOf(
  reads: AdRead[],
  now: { n: number | null; at: string | null },
  ads: Array<{ started: string | null; readAt: string }>,
  nowMs = Date.now(),
): AdMomentum {
  // HOW LONG: days each ad had run when it was read (Meta lists running ads only).
  const ran = ads.map((a) => {
    const s = a.started ? Date.parse(a.started) : NaN, r = Date.parse(a.readAt)
    return Number.isFinite(s) && Number.isFinite(r) ? Math.max(0, Math.floor((Math.min(r, nowMs) - s) / DAY)) : null
  }).filter((d): d is number => d != null)
  const longestDays = ran.length ? Math.max(...ran) : null
  const base: AdMomentum = { trend: null, from: null, fromAt: null, to: null, toAt: null, days: null, longestDays, adsRead: ran.length, longAds: ran.filter((d) => d >= LONG_AD_DAYS).length }
  const toT = now.at ? Date.parse(now.at) : NaN
  if (now.n == null || !Number.isFinite(toT)) return base
  // THE EARLIER READ: the one closest to a month before now, at least a week
  // before and at most three months.
  const earlier = reads.filter((r) => { const age = toT - Date.parse(r.at); return age >= MOMENTUM_MIN_DAYS * DAY && age <= MOMENTUM_MAX_DAYS * DAY })
  if (!earlier.length) return { ...base, to: now.n, toAt: now.at }
  const aim = toT - MOMENTUM_WINDOW_DAYS * DAY
  const pick = earlier.reduce((best, r) => (Math.abs(Date.parse(r.at) - aim) < Math.abs(Date.parse(best.at) - aim) ? r : best))
  const from = pick.n, to = now.n
  const days = Math.max(1, Math.round((toT - Date.parse(pick.at)) / DAY))
  const trend: AdTrend = from === 0 && to > 0 ? 'started'
    : from > 0 && to === 0 ? 'stopped'
      : to - from >= 3 && to >= from * 1.25 ? 'rising'
        : from - to >= 3 && to <= from * 0.75 ? 'falling'
          : 'steady'
  return { ...base, trend, from, fromAt: pick.at, to, toAt: now.at, days }
}

/** The trend in words, for a chip and the pick's reasons; null when there is
 *  none to say. Pure. */
export function trendWords(m: AdMomentum | null | undefined): { text: string; tone: 'good' | 'bad' | 'info' } | null {
  if (!m || !m.trend || m.from == null || m.to == null || m.days == null) return null
  const span = `in ${m.days} day${m.days === 1 ? '' : 's'}`
  switch (m.trend) {
    case 'started': return { text: `Started running Meta ads: none ${m.days} days ago, ${m.to} now`, tone: 'good' }
    case 'stopped': return { text: `Stopped its Meta ads: ${m.from} ${m.days} days ago, none now`, tone: 'bad' }
    case 'rising': return { text: `More Meta ads: from ${m.from} to ${m.to} ${span}`, tone: 'good' }
    case 'falling': return { text: `Fewer Meta ads: from ${m.from} to ${m.to} ${span}`, tone: 'bad' }
    default: return m.to > 0 ? { text: `Meta ads steady: ${m.from} then ${m.to} ${span}`, tone: 'info' } : null
  }
}

/** How long its ads have run, in words; null when MVP read none of its ads. Pure. */
export function longWords(m: AdMomentum | null | undefined): { text: string; tone: 'good' | 'info' } | null {
  if (!m || m.longestDays == null) return null
  if (m.longestDays >= LONG_AD_DAYS) return { text: `An ad of its has run ${m.longestDays} days: ads that last are selling`, tone: 'good' }
  return { text: `Its longest ad MVP read had run ${m.longestDays} day${m.longestDays === 1 ? '' : 's'}`, tone: 'info' }
}

/** What the pick score adds for momentum, under its own factor. Pure. */
export function momentumPoints(m: AdMomentum | null | undefined): number {
  if (!m) return 0
  let n = 0
  if (m.trend === 'rising') n += 8
  else if (m.trend === 'started') n += 6
  else if (m.trend === 'falling') n -= 6
  else if (m.trend === 'stopped') n -= 8
  if (m.longestDays != null) n += m.longestDays >= 90 ? 8 : m.longestDays >= LONG_AD_DAYS ? 5 : 0
  return n
}
