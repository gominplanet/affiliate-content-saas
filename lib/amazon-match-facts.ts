// WHAT EACH MATCHED BRAND IS ON TRYBE (Seb, 2026-12-19, on Match my Amazon:
// "would be great to have more info from each brand matched.. especially
// number of creators and type of payment structure.. ad spend, gmv, etc.").
//
// Read from MVP's copy of TRYBE's list (trybe_directory), with what the
// brand's own TRYBE page said laid over it (lib/trybe-score withPageFacts):
// the same facts Find brands shows. Each one TRYBE did not give is said as not
// shown, never guessed, so a brand with no figures never looks like a brand
// with none.

import { readTerms, payLines, salesCountedBy, type PayTerm, type TermKind, type SalesCountedBy } from '@/lib/trybe-pay'
import { readDirStats, ratingOf } from '@/lib/trybe-finder'
import { metaTrustOf, metaZeroByName, META_ADS_FRESH_MS, bucketDollars } from '@/lib/trybe-pick'
import { withPageFacts } from '@/lib/trybe-score'
import { retainerOf, retainerSource } from '@/lib/trybe-evidence'

/** The directory columns the facts are read from. */
export const FACT_COLS = 'brand_id, pay_text, raw, about, total_creators, rating, earnings_bucket, trybe_page, meta_ads, meta_ads_checked_at, meta_ads_own, meta_ads_sample, meta_ads_basis, top100_hits'
/** The same, for a database without the later columns. */
export const FACT_COLS_BASE = 'brand_id, pay_text, raw, about, total_creators, rating'

export type MetaState = 'counted' | 'old' | 'unclear' | 'none'

export interface AmazonBrandFacts {
  /** Its pay terms on TRYBE, one each, in short words ("5% of ad spend"),
   *  with TRYBE's own words for the title. A line MVP could not read keeps
   *  TRYBE's words as they are. */
  pay: Array<{ kind: TermKind | 'other'; words: string; text: string }>
  /** A retainer in its TRYBE terms, or only in its own words there, with
   *  where MVP read it (lib/trybe-evidence retainerSource). */
  retainer: { source: 'terms' | 'about' | 'website'; says: string } | null
  /** Who counts the sales a % of sales is paid on (lib/trybe-pay). */
  countedBy: SalesCountedBy | null
  /** Creators working with it, as TRYBE says. */
  creators: number | null
  /** What its creators have earned, as TRYBE says it ("$50K+"). */
  earned: string | null
  /** TRYBE shows it as new, with no earnings yet. */
  earnedNew: boolean
  /** Videos it approved on TRYBE, all time and in the last 30 days. */
  videosApproved: number | null
  videos30d: number | null
  /** Meta ads with its name: a count MVP can use, when, and how sure. */
  metaAds: number | null
  metaAt: string | null
  metaState: MetaState
  /** Its videos in TRYBE's Top 100 when last read; null when never read. */
  top100: number | null
  /** TRYBE's stars of 5 and how many creators rated it. */
  rating: { stars: number; reviews: number | null } | null
  /** It takes sample requests, as TRYBE says. */
  samples: boolean | null
}

const money = (n: number): string => n >= 1000 ? `$${Math.round(n / 100) / 10}K` : Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`

/** One pay term in a few words. Pure. */
export function payTermWords(t: PayTerm): string {
  const cap = t.cap != null ? `, up to ${money(t.cap)} a video` : ''
  switch (t.kind) {
    case 'flat': return `${money(t.amount)} a video`
    case 'gmv': return `${t.amount}% of sales (GMV)${cap}`
    case 'adSpend': return `${t.amount}% of ad spend${cap}`
    case 'perOrder': return `${money(t.amount)} an order${cap}`
    case 'perClick': return `${money(t.amount)} a click${cap}`
    case 'perResult': return `${money(t.amount)} a result${cap}`
    case 'retainer': return `${money(t.amount)} retainer${t.videos ? ` for ${t.videos} videos` : ''}`
    case 'bonus': return `${money(t.amount)} bonus`
  }
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** The facts for one directory row (FACT_COLS). Pure: `now` is passed in. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function brandFactsOf(row: Record<string, any>, now: number): AmazonBrandFacts {
  const r = withPageFacts(row)
  const lines = payLines(r.raw, r.pay_text ?? null)
  const { terms, unread } = readTerms(lines)
  const pay: AmazonBrandFacts['pay'] = [
    ...terms.map((t) => ({ kind: t.kind as TermKind, words: payTermWords(t), text: t.text })),
    ...unread.map((l) => ({ kind: 'other' as const, words: l.length > 60 ? `${l.slice(0, 59).trim()}\u2026` : l, text: l })),
  ]
  const stats = readDirStats(r.raw)
  const bucket = typeof r.earnings_bucket === 'string' ? r.earnings_bucket.trim() : ''
  const earned = bucketDollars(bucket) != null ? bucket : stats.paidOut != null && stats.paidOut > 0 ? money(stats.paidOut) : null
  const count = num(r.meta_ads)
  const at = typeof r.meta_ads_checked_at === 'string' ? r.meta_ads_checked_at : null
  const trust = metaTrustOf({ count, own: num(r.meta_ads_own), sample: num(r.meta_ads_sample) })
  const usable = count != null && !metaZeroByName(r) && (trust === 'own' || trust === 'unchecked')
  const fresh = !!at && now - Date.parse(at) < 4 * META_ADS_FRESH_MS
  const metaState: MetaState = count == null ? 'none' : !usable ? 'unclear' : fresh ? 'counted' : 'old'
  return {
    pay,
    retainer: (() => { const k = retainerOf({ payLines: lines, about: r.about ?? null, siteText: null }); return k ? { source: k.source, says: retainerSource(k) } : null })(),
    countedBy: salesCountedBy(r.raw?.program?.rules),
    creators: num(r.total_creators) != null && (r.total_creators as number) >= 0 ? Math.round(r.total_creators) : null,
    earned,
    earnedNew: !earned && /\bnew\b/i.test(bucket),
    videosApproved: stats.videosApproved,
    videos30d: stats.videos30d ?? null,
    metaAds: usable ? count : null,
    metaAt: at,
    metaState,
    top100: num(r.top100_hits),
    rating: ratingOf(r),
    samples: stats.samples,
  }
}
