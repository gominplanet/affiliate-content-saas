// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TOP 100 STRIP ON THE SALES PAGE (Seb, 2026-11-30: "it's nice to be able
// to see like blurred figures ... how MVP and Tribe ... can offer some insight
// on numbers"; "Numbers only"). The brands in TRYBE's Top 100 on MVP's last
// saved day, each as what MVP sees in it: its place, how it moved, how many
// days in a row it has held on, its category, and MVP's verdict and score.
//
// NO NAME EVER LEAVES THE SERVER: an item carries no brand name, id, website
// or picture, so the page has nothing to un-blur; the blur on the page is a
// drawn bar. No creator's video or face is used. Pure, so it is tested
// (scripts/test-trybe-strip.ts).

import { pickScore, verdictOf, verdictLine, metaUsable, META_ADS_FRESH_MS, type Verdict } from '@/lib/trybe-pick'
import { readPay } from '@/lib/trybe-outreach'
import { readSavedParts } from '@/lib/trybe-score'
import { ratingOf } from '@/lib/trybe-finder'
import type { BoardBrand } from '@/lib/trybe-topboard'

export interface StripItem {
  /** Its best place in the Top 100 on the latest saved day. */
  rank: number
  /** Places climbed in the week (negative when it fell); null when not known. */
  move: number | null
  /** Saved days in a row in the Top 100, up to the latest. */
  days: number
  /** Its videos in the list that day. */
  videos: number
  /** TRYBE's first category for it, or null. */
  category: string | null
  verdict: Verdict
  /** The verdict as a creator reads it ("Strong pick, apply now"). */
  verdictWords: string
  /** MVP's Best bet score, rounded. */
  score: number
  /** What TRYBE says creators have earned with it ("$10K+"), or null. */
  paid: string | null
}

/** One strip item from the board and MVP's copy of the brand. Pure. */
export function stripItem(b: Pick<BoardBrand, 'today' | 'move' | 'runNow' | 'videos'>, r: Record<string, unknown>, now = Date.now()): StripItem | null {
  if (b.today == null) return null
  const fresh = typeof r.meta_ads === 'number' && typeof r.meta_ads_checked_at === 'string' && now - Date.parse(r.meta_ads_checked_at) < 4 * META_ADS_FRESH_MS
  const parts = readSavedParts(r.trybe_score_parts)
  const rating = ratingOf(r as { rating?: unknown; raw?: unknown })
  const pick = pickScore({
    totalCreators: typeof r.total_creators === 'number' ? r.total_creators : null,
    metaAds: fresh ? metaUsable(r) : null,
    top100Hits: b.videos,
    tiktokShop: typeof r.tiktok_shop === 'boolean' ? r.tiktok_shop : null,
    earningsBucket: typeof r.earnings_bucket === 'string' ? r.earnings_bucket : null,
    commissionPct: readPay(typeof r.pay_text === 'string' ? r.pay_text : null).percent ?? null,
    trybeScore: { overall: typeof r.trybe_score === 'number' ? r.trybe_score : null, reviews: parts?.reviews ?? null, ads: parts?.ads ?? null, chat: parts?.chat ?? null },
    rating: rating?.stars ?? null,
    ratingCount: rating?.reviews ?? null,
  })
  const verdict = verdictOf(pick.score, pick.read)
  const cats = Array.isArray(r.categories) ? (r.categories as unknown[]).map((c) => String(c ?? '').trim()).filter(Boolean) : []
  return {
    rank: b.today,
    move: b.move ?? null,
    days: b.runNow,
    videos: b.videos,
    category: cats[0] ?? null,
    verdict,
    verdictWords: verdictLine(verdict, true),
    score: Math.round(pick.score),
    paid: typeof r.earnings_bucket === 'string' && r.earnings_bucket.trim() ? r.earnings_bucket.trim() : null,
  }
}

/** The strip: best place first, at most `n`. Pure. */
export function stripOf(items: Array<StripItem | null>, n = 24): StripItem[] {
  return items.filter((x): x is StripItem => !!x).sort((a, b) => a.rank - b.rank).slice(0, n)
}

/** The strip's caption date, as people say it ("Nov 29"), never the year. Pure. */
export function stripDay(date: string | null): string | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}
