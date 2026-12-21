// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TOP OF THE TRYBE HOME (Seb, 2026-12-21: TrybeDaily's dashboard, "things
// that tribedaily does that we may want to visually do as well", then "yes
// build as shown" on MVP's own mockup). Worked out only from the member's own
// TRYBE, read through SCOUT, and MVP's own copy of TRYBE's brand list:
//   1. the money cards: the last 7 days next to the 7 before (TRYBE gives 7,
//      14 and 30 day windows and refuses a 1 day one, so the 7 before are the
//      14 days less the 7), and the month's pace a day;
//   2. how much a brand's pay went up or down, when its old and new pay are
//      the same kind (dollars to dollars, a percent to a percent);
//   3. where to focus: your top brand and the one to film more for, judged
//      the way My brands judges (lib/trybe-mybrands judgeBrands), and the best
//      bet to try next;
//   4. why a best bet is on your list, in words, from facts MVP holds: the
//      category of brands that approved your videos, pay against the middle
//      of what TRYBE brands pay (lib/trybe-home payIndex), how few creators it
//      has, its Meta ads.
// A figure MVP could not read gives no words, never a guess or a zero. Pure,
// tested (scripts/test-trybe-home-top.ts).

import { readTerms } from '@/lib/trybe-pay'
import { judgeBrands, type MyBrand } from '@/lib/trybe-mybrands'

const usd = (n: number) => (n < 10 && !Number.isInteger(n)
  ? `$${n.toFixed(2)}`
  : `$${Math.round(n).toLocaleString('en-US')}`)
const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

// ── 1. THE MONEY CARDS ───────────────────────────────────────────────────────

export interface WeekChange {
  /** What you earned the 7 days before the last 7; null when not read. */
  before: number | null
  /** The change in percent; null with nothing before, or nothing read. */
  pct: number | null
  /** The line under the figure; empty when it cannot be said. */
  words: string
  tone: 'up' | 'down' | 'flat' | null
}

/** The last 7 days next to the 7 before, from TRYBE's 7 and 14 day totals.
 *  Two windows that do not add up (14 days under 7, read a moment apart)
 *  say nothing rather than a wrong change. Pure. */
export function weekChange(last7: number | null | undefined, last14: number | null | undefined): WeekChange {
  const none: WeekChange = { before: null, pct: null, words: '', tone: null }
  if (!fin(last7) || !fin(last14)) return none
  const raw = Math.round((last14 - last7) * 100) / 100
  if (raw < -0.5) return none
  const before = Math.max(0, raw)
  if (before === 0) {
    return last7 > 0
      ? { before, pct: null, words: 'Nothing the 7 days before', tone: 'up' }
      : { before, pct: null, words: 'Nothing this week or the 7 days before', tone: 'flat' }
  }
  // Under a dollar before: a percent would read as thousands, so say it in dollars.
  if (before < 1) return { before, pct: null, words: `Almost nothing the 7 days before (${usd(before)})`, tone: last7 > before ? 'up' : 'flat' }
  const pct = Math.round(((last7 - before) / before) * 100)
  if (pct === 0) return { before, pct, words: 'The same as the 7 days before', tone: 'flat' }
  return { before, pct, words: `${pct > 0 ? 'Up' : 'Down'} ${Math.abs(pct)}% on the 7 days before (${usd(before)})`, tone: pct > 0 ? 'up' : 'down' }
}

/** The month a day, and how the last 7 days ran against it. Pure. */
export function paceWords(last30: number | null | undefined, last7: number | null | undefined): { perDay30: number | null; perDay7: number | null; words: string; tone: 'up' | 'down' | 'flat' | null } {
  if (!fin(last30)) return { perDay30: null, perDay7: null, words: '', tone: null }
  const perDay30 = last30 / 30
  const head = `${usd(perDay30)} a day.`
  if (!fin(last7)) return { perDay30, perDay7: null, words: head, tone: null }
  const perDay7 = last7 / 7
  if (perDay30 <= 0) return { perDay30, perDay7, words: perDay7 > 0 ? `${head} Your last 7 days ran at ${usd(perDay7)} a day.` : head, tone: perDay7 > 0 ? 'up' : null }
  const ratio = perDay7 / perDay30
  const how = ratio >= 1.1 ? 'faster than your month' : ratio <= 0.9 ? 'slower than your month' : 'about the same as your month'
  return { perDay30, perDay7, words: `${head} Your last 7 days ran at ${usd(perDay7)} a day, ${how}.`, tone: ratio >= 1.1 ? 'up' : ratio <= 0.9 ? 'down' : 'flat' }
}

// ── 2. A PAY CHANGE, IN PERCENT ──────────────────────────────────────────────

/** The dollars a video pays and the percent of sales, from TRYBE's pay words
 *  (the same reading as What TRYBE brands pay). Pure. */
export function payFigures(text: string | null | undefined): { flat: number | null; sales: number | null } {
  if (!text) return { flat: null, sales: null }
  const { terms } = readTerms(String(text).split(/\s*[+;\n]\s*|\s+and\s+/i).filter(Boolean))
  const flats = terms.filter((t) => t.kind === 'flat' && t.amount > 0 && t.amount <= 5000).map((t) => t.amount)
  const sales = terms.filter((t) => t.kind === 'gmv' && t.amount > 0 && t.amount <= 80).map((t) => t.amount)
  return { flat: flats.length ? Math.max(...flats) : null, sales: sales.length ? Math.max(...sales) : null }
}

/** How much a pay change moved: the fee a video and the percent of sales,
 *  each against its own kind. One that moved alone gives its percent; both
 *  moving the same way give the way but no single percent; moving opposite
 *  ways, or a fee that became a percent, give neither, only the old and new
 *  words. Pure. */
export function payChangePct(before: string | null | undefined, after: string | null | undefined): { pct: number | null; dir: 'up' | 'down' | null } {
  const a = payFigures(before), b = payFigures(after)
  const move = (x: number | null, y: number | null): number | null | undefined => (x == null && y == null ? undefined : x == null || y == null || x <= 0 ? null : Math.round(((y - x) / x) * 100))
  const flat = move(a.flat, b.flat), sales = move(a.sales, b.sales)
  if (flat === null || sales === null) return { pct: null, dir: null }
  const moved = [flat, sales].filter((m): m is number => m !== undefined && m !== 0)
  if (!moved.length) return { pct: (flat ?? sales) === 0 ? 0 : null, dir: null }
  if (moved.length === 1) return { pct: moved[0], dir: moved[0] > 0 ? 'up' : 'down' }
  return moved[0] > 0 === moved[1] > 0 ? { pct: null, dir: moved[0] > 0 ? 'up' : 'down' } : { pct: null, dir: null }
}

// ── 3. WHERE TO FOCUS ────────────────────────────────────────────────────────

/** One of your brands over the window, from TRYBE's totals. */
export interface WindowBrand { id: string; name: string; earned: number | null; sent: number | null; approved: number | null; pending: number | null; rejected: number | null }
export type FocusTag = 'top' | 'more' | 'next'
export interface FocusPick { id: string; name: string; tag: FocusTag; why: string }

export const FOCUS_TAG_WORDS: Record<FocusTag, string> = { top: 'Your top brand', more: 'Film more', next: 'Try next' }

/** Your top brand (the focus brand that paid you most), the focus brand
 *  that pays most an approved video to film more for, and the best bet to
 *  try next. Only brands My brands would call Focus; none is a guess. Pure. */
export function focusPicks(mine: WindowBrand[], next: { id: string; name: string; why: string } | null, days = 30): FocusPick[] {
  const list: MyBrand[] = mine.map((b) => ({ id: b.id, name: b.name, logo: null, earnings: b.earned, submitted: b.sent, approved: b.approved, pending: b.pending, rejected: b.rejected, enrolledAt: null, programs: [] }))
  const judged = judgeBrands(list)
  const focus = judged.filter((j) => j.verdict === 'focus').sort((a, b) => (b.brand.earnings ?? 0) - (a.brand.earnings ?? 0))
  const total = mine.reduce((n, b) => n + (fin(b.earned) && b.earned > 0 ? b.earned : 0), 0)
  const out: FocusPick[] = []
  const top = focus[0]
  if (top) {
    const bits = [
      total > 0 ? `${Math.round(((top.brand.earnings ?? 0) / total) * 100)}% of your pay in ${days} days` : '',
      top.perVideo != null ? `${usd(top.perVideo)} an approved video` : '',
      top.rate != null ? `${Math.round(top.rate * 100)}% approved` : '',
    ].filter(Boolean)
    out.push({ id: top.brand.id, name: top.brand.name, tag: 'top', why: `${bits.join(', ')}.` })
  }
  const more = focus.slice(1).filter((j) => j.perVideo != null && (j.rate == null || j.rate >= 0.5))
    .sort((a, b) => (b.perVideo ?? 0) - (a.perVideo ?? 0))[0]
  if (more && more.perVideo != null) {
    const rate = more.rate == null ? '' : more.rate >= 1 ? ' and every video approved' : `, ${Math.round(more.rate * 100)}% approved`
    const sent = more.brand.submitted != null ? `, from ${more.brand.submitted} sent in ${days} days` : ''
    out.push({ id: more.brand.id, name: more.brand.name, tag: 'more', why: `${usd(more.perVideo)} an approved video${rate}${sent}.` })
  }
  if (next && !out.some((p) => p.id === next.id)) out.push({ id: next.id, name: next.name, tag: 'next', why: next.why })
  return out
}

// ── 4. WHY A BEST BET ────────────────────────────────────────────────────────

export interface BetIn {
  categories?: string[] | null
  pay_text?: string | null
  total_creators?: number | null
  crowd?: { level: 'open' | 'filling' | 'crowded' | null; why: string } | null
  meta_ads?: number | null
  meta_fresh?: boolean
}
export interface BetContext {
  /** Your brands that approved videos in the window, counted per category. */
  approvedIn: Record<string, number>
  /** The window those were counted over, in days. */
  days: number
  /** The middle flat fee and percent of sales of TRYBE's listed brands. */
  flatMiddle: number | null
  salesMiddle: number | null
}
export type BetTag = 'pays' | 'few' | 'room'
export const BET_TAG_WORDS: Record<BetTag, string> = { pays: 'Pays more than most', few: 'Few creators', room: 'Room for you' }

/** Why a best bet is here, in one line, and its tags. Each part only when
 *  MVP holds the fact behind it. Pure. */
export function betReason(b: BetIn, ctx: BetContext): { line: string; tags: BetTag[] } {
  const parts: string[] = []
  const tags: BetTag[] = []
  const cats = (b.categories || []).filter(Boolean)
  const shared = cats.map((c) => [c, ctx.approvedIn[c] ?? 0] as const).filter(([, n]) => n > 0).sort((x, y) => y[1] - x[1])[0]
  if (shared) parts.push(`${shared[0]}, like ${shared[1]} of the brand${shared[1] === 1 ? '' : 's'} that approved your videos in the last ${ctx.days} days.`)
  const pay = payFigures(b.pay_text)
  if (pay.flat != null && ctx.flatMiddle != null && pay.flat > ctx.flatMiddle) {
    parts.push(`Pays ${usd(pay.flat)} a video, more than most TRYBE brands (the middle one pays ${usd(ctx.flatMiddle)}).`)
    tags.push('pays')
  } else if (pay.sales != null && ctx.salesMiddle != null && pay.sales > ctx.salesMiddle) {
    const p = (n: number) => `${Math.round(n * 10) / 10}%`
    parts.push(`Pays ${p(pay.sales)} of sales, more than most TRYBE brands (the middle one pays ${p(ctx.salesMiddle)}).`)
    tags.push('pays')
  }
  if (b.crowd?.level === 'open') {
    const why = b.crowd.why.trim().replace(/[.:]?\s*room for you\.?$/i, '')
    if (why) parts.push(`${why.charAt(0).toUpperCase()}${why.slice(1)}: room for you.`)
    tags.push(fin(b.total_creators) ? 'few' : 'room')
  }
  if (fin(b.meta_ads) && b.meta_ads > 0 && b.meta_fresh) parts.push(`Running ${b.meta_ads.toLocaleString('en-US')} Meta ad${b.meta_ads === 1 ? '' : 's'} now.`)
  return { line: parts.join(' '), tags }
}

/** Your approved brands counted per category, from their categories in MVP's
 *  copy of TRYBE's list. A brand MVP has no categories for is left out. Pure. */
export function approvedCategories(mine: WindowBrand[], catsOf: Record<string, string[]>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const b of mine) {
    if (!fin(b.approved) || b.approved <= 0) continue
    for (const c of Array.from(new Set(catsOf[b.id] || []))) if (c) out[c] = (out[c] ?? 0) + 1
  }
  return out
}

// ── MY BRANDS: PAY PER APPROVED VIDEO AND SHARE OF EARNINGS ─────────────────

/** Pay per approved video and each brand's share of what you earned in the
 *  window. A brand with no figure has no share; the total counts only
 *  figures TRYBE gave. Pure. */
export function brandShares<T extends { id: string; earned: number | null; approved: number | null }>(rows: T[]): Array<T & { perVideo: number | null; share: number | null }> {
  const total = rows.reduce((n, r) => n + (fin(r.earned) && r.earned > 0 ? r.earned : 0), 0)
  return rows.map((r) => ({
    ...r,
    perVideo: fin(r.earned) && fin(r.approved) && r.approved > 0 ? r.earned / r.approved : null,
    share: total > 0 && fin(r.earned) ? Math.max(0, r.earned) / total : null,
  }))
}
