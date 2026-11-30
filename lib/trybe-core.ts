// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// YOUR CORE BRANDS (Seb, 2026-11-30, from Huntr: "let's do number 5"). A
// steady TRYBE income comes from a few brands that pay you month after month,
// not from one good month with many. From the creator's own TRYBE numbers,
// read through SCOUT (brands/stats, all time and the last 30 days):
//   - core: paid you in the last 30 days AND before them;
//   - could become core: paid you in the last 30 days only, the first time;
//   - went quiet: paid you before, nothing in the last 30 days.
// Against a goal of a few core brands (CORE_GOAL, the creator can change it).
// A brand TRYBE gave no earnings for is not counted either way, and a read
// that failed is said, never shown as no core brands. Pure, so it is tested
// (scripts/test-trybe-huntr-six.ts).

import type { MyBrand } from '@/lib/trybe-mybrands'

/** Core brands to aim for. */
export const CORE_GOAL = 4
export const CORE_GOALS: readonly number[] = [3, 4, 5, 6]
/** Dollars a brand must have paid in a window to count as paying in it. */
export const CORE_MIN = 25

export interface CoreRow {
  id: string
  name: string
  logo: string | null
  /** Paid in the last 30 days. */
  month: number
  /** Paid before the last 30 days (all time less the last 30 days). */
  before: number
  /** Its share of what every brand paid you in the last 30 days, 0 to 1; null when that total is 0. */
  share: number | null
}

export interface CoreRead {
  core: CoreRow[]
  rising: CoreRow[]
  quiet: CoreRow[]
  /** What every brand paid in the last 30 days, from the brands TRYBE gave a figure for. */
  monthTotal: number
  /** Brands TRYBE gave no earnings for in either read, left out. */
  unread: number
}

const money = (n: number | null | undefined) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0)

/** Sorts the creator's brands into core, could become core and went quiet. Pure. */
export function coreBrands(all: MyBrand[], month: MyBrand[], min = CORE_MIN): CoreRead {
  const monthBy = new Map(month.map((b) => [b.id, b]))
  const ids = new Set([...all.map((b) => b.id), ...month.map((b) => b.id)])
  const allBy = new Map(all.map((b) => [b.id, b]))
  let unread = 0
  const rows: CoreRow[] = []
  for (const id of ids) {
    const a = allBy.get(id), m = monthBy.get(id)
    if ((a?.earnings ?? null) == null && (m?.earnings ?? null) == null) { unread++; continue }
    const inMonth = money(m?.earnings)
    // All time includes the last 30 days; what is left was paid before them.
    const before = Math.max(0, Math.round((money(a?.earnings) - inMonth) * 100) / 100)
    rows.push({ id, name: (a ?? m)!.name, logo: (a ?? m)!.logo ?? null, month: Math.round(inMonth * 100) / 100, before, share: null })
  }
  const monthTotal = Math.round(rows.reduce((n, r) => n + r.month, 0) * 100) / 100
  for (const r of rows) r.share = monthTotal > 0 ? r.month / monthTotal : null
  const byMonth = (x: CoreRow, y: CoreRow) => y.month - x.month || y.before - x.before
  return {
    core: rows.filter((r) => r.month >= min && r.before >= min).sort(byMonth),
    rising: rows.filter((r) => r.month >= min && r.before < min).sort(byMonth),
    quiet: rows.filter((r) => r.month < min && r.before >= min).sort((x, y) => y.before - x.before),
    monthTotal,
    unread,
  }
}

/** Where the creator stands against the goal, in one line. Pure. */
export function coreWords(read: CoreRead, goal = CORE_GOAL): string {
  const n = read.core.length
  if (n >= goal) return `${n} core brand${n === 1 ? '' : 's'}: past your goal of ${goal}. Keep them fed with new videos every week.`
  const need = goal - n
  const from = read.rising.length ? ` ${read.rising.length === 1 ? 'One brand' : `${read.rising.length} brands`} paid you for the first time this month: keep ${read.rising.length === 1 ? 'it' : 'them'} paying and ${read.rising.length === 1 ? 'it becomes' : 'they become'} core.` : ''
  return `${n} of ${goal} core brands. ${need} more to go.${from}`
}

/** How much of the month the core brands carry, in words; null with no month total. Pure. */
export function coreShareWords(read: CoreRead): string | null {
  if (!(read.monthTotal > 0) || !read.core.length) return null
  const s = read.core.reduce((n, r) => n + r.month, 0) / read.monthTotal
  return `Your core brands paid ${Math.round(s * 100)}% of the last 30 days.`
}
