// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// YOUR SALES BY BRAND (Seb, 2026-12-21: "let's do your sales by brand page for
// members, 100%"). For each brand that paid the member in the period: the
// sales TRYBE counted (the line TRYBE writes beside each brand in the
// member's own analytics, "$6,519 sales", "$10K sales · Bonus"), the brand's
// commission and what the member earned. Brands TRYBE shows ad spend for
// instead of sales say so. Only what TRYBE itself shows the member: MVP adds
// up TRYBE's lines and never estimates a sale (CLAUDE.md). Nothing is kept;
// it is read fresh through SCOUT (components/labs/TrybeSalesByBrand). Pure.

import { ownBrandTable, type OwnBrandRow } from './trybe-rank-check'

export const SALES_PERIODS = ['7d', '14d', '30d'] as const
export type SalesPeriod = (typeof SALES_PERIODS)[number]

export interface SalesRow extends OwnBrandRow {
  /** What TRYBE's line beside the brand names: sales, ad spend, or neither. */
  basis: 'sales' | 'spend' | 'none'
  /** Ad spend TRYBE names instead of sales, when it does. */
  spend: number | null
  /** TRYBE wrote the sales rounded ("$10K"), so they are close, not exact. */
  rounded: boolean
  /** TRYBE's line says Bonus. */
  bonus: boolean
  /** This brand's part of all the sales TRYBE named, 0 to 1. */
  share: number | null
}

export interface SalesRead {
  rows: SalesRow[]
  /** What the member earned in all, as TRYBE says (its total, else the rows added up). */
  earned: number | null
  /** TRYBE's sales lines added up. */
  sales: number
  /** Brands whose line names sales, of all the brands that paid. */
  withSales: number
  ofBrands: number
  /** Brands whose line names ad spend instead. */
  spendBrands: number
  /** Any line was rounded by TRYBE, so the total is close, not exact. */
  rounded: boolean
  /** The part of the sales the biggest three brands made, when four or more name sales. */
  top3Share: number | null
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

/** Ad spend named in TRYBE's words ("$978.36 ad spend"). Pure. */
export function spendInWords(s: unknown): number | null {
  if (typeof s !== 'string') return null
  const m = s.match(/\$\s*([\d,]+(?:\.\d+)?)\s*([KkMm])?\+?\s*(?:in\s+)?ad\s*spend\b/i)
  if (!m) return null
  const n = Number(m[1].replace(/,/g, '')) * (m[2] ? (/k/i.test(m[2]) ? 1_000 : 1_000_000) : 1)
  return Number.isFinite(n) ? n : null
}

/** The member's sales by brand from their own TRYBE analytics and brand
 *  stats for one period. Brands with sales first, most sales first; then the
 *  rest by what they paid. Pure. */
export function salesByBrand(analytics: unknown, brandStats: unknown): SalesRead {
  const base = ownBrandTable(analytics, brandStats)
  const sales = base.reduce((t, r) => t + (r.salesInWords ?? 0), 0)
  const rows: SalesRow[] = base.map((r) => {
    const spend = r.salesInWords == null ? spendInWords(r.words) : null
    return {
      ...r,
      basis: r.salesInWords != null ? 'sales' : spend != null ? 'spend' : 'none',
      spend,
      rounded: r.salesInWords != null && /\$\s*[\d,.]+\s*[KkMm]/.test(r.words || ''),
      bonus: /\bbonus\b/i.test(r.words || ''),
      share: r.salesInWords != null && sales > 0 ? r.salesInWords / sales : null,
    }
  })
  rows.sort((x, y) => (y.salesInWords ?? -1) - (x.salesInWords ?? -1) || (y.earned ?? -1) - (x.earned ?? -1))
  const a = isObj(analytics) && isObj(analytics.data) ? analytics.data : analytics
  const total = isObj(a) && typeof a.earnings === 'number' && Number.isFinite(a.earnings) ? a.earnings : null
  const summed = rows.some((r) => r.earned != null) ? rows.reduce((t, r) => t + (r.earned ?? 0), 0) : null
  const named = rows.filter((r) => r.basis === 'sales')
  return {
    rows,
    earned: total ?? summed,
    sales,
    withSales: named.length,
    ofBrands: rows.length,
    spendBrands: rows.filter((r) => r.basis === 'spend').length,
    rounded: rows.some((r) => r.rounded),
    top3Share: named.length >= 4 && sales > 0 ? named.slice(0, 3).reduce((t, r) => t + (r.salesInWords ?? 0), 0) / sales : null,
  }
}

/** Money as a member reads it: whole dollars from $1,000 up. Pure. */
export function salesMoney(n: number): string {
  return `$${n >= 1000 ? Math.round(n).toLocaleString('en-US') : n.toFixed(2).replace(/\.00$/, '')}`
}
