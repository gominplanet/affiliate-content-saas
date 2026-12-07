import { isRetailerSiteImage } from '@/lib/image-guard'
import { getItemDetailsByAsin, creatorsApiConfigured, type CreatorsItemDetail } from '@/services/amazon-creators'
import { fetchKeepaProductFacts, fetchKeepaSearch, fetchKeepaListingCheck, keepaConfigured, KEEPA_DOMAIN_US, type KeepaProductFacts } from '@/services/keepa'
export interface AmazonProduct {
  asin: string
  title: string
  bullets: string[]
  description: string
  price: string | null
  rating: string | null
  imageUrl: string | null
  /** All gallery hi-res images (main first). Lets a vision picker choose the
   *  cleanest isolated product shot instead of a lifestyle/collage main image. */
  images: string[]
  /** Optional deal/discount signals — populated when Amazon's listing shows a
   *  strike-through original price, a coupon, or a limited-time deal badge.
   *  Powers the Deals Hub flow; the regular review/comparison pipelines just
   *  ignore them.
   *
   *  Notes per field:
   *  - priceWas: the strike-through "list price" / "was" price as displayed
   *    (string with currency symbol, e.g. "$199.99"). Falls back to null if
   *    Amazon isn't showing a comparison price.
   *  - priceSale: the current sale price if Amazon is exposing it as a
   *    distinct lower price (often the same as `price` above, but kept
   *    separate so callers can tell discount-present vs no-discount cases
   *    without inferring from string compare).
   *  - dealBadge: the deal label Amazon shows ("Lightning Deal", "Limited
   *    time deal", "Prime Day", "Black Friday", "Coupon", "Deal of the Day",
   *    etc.) Cased exactly as scraped; downstream prompts use this as hype
   *    fuel.
   *  - dealEndsAt: ISO 8601 string (yyyy-mm-dd or full ISO) extracted when
   *    Amazon shows an expiration ("Deal ends Jun 15", coupon countdown,
   *    "Ends in 2 days"). Best-effort, frequently null.
   *  - discountPct: integer 1-99 if Amazon shows a "% off" badge inline;
   *    independent of priceWas/priceSale because some listings show only
   *    the percentage. */
  priceWas: string | null
  priceSale: string | null
  dealBadge: string | null
  dealEndsAt: string | null
  discountPct: number | null
}

/** Decode the HTML entities Amazon leaves in titles/bullets/descriptions —
 *  our regex parse strips tags but NOT entities, so without this `29&#34;`
 *  (= 29"), `&amp;`, `&#39;` etc. leak raw into the product name and the
 *  generated copy. Handles numeric (&#34; / &#x22;) + the common named ones.
 *  &amp; is decoded last so it never double-decodes another entity. */
function decodeEntities(s: string): string {
  if (!s || s.indexOf('&') === -1) return s
  return s
    .replace(/&#(\d+);/g, (_, n) => { try { return String.fromCharCode(parseInt(n, 10)) } catch { return _ } })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => { try { return String.fromCharCode(parseInt(n, 16)) } catch { return _ } })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

/** True if `token` looks like a real Amazon ASIN rather than an ordinary
 *  word. Canonical modern ASINs are `B0` + 8 chars; older/book ASINs are 10
 *  chars but ALWAYS contain at least one digit. Plain 10-letter English words
 *  ("UNDERWATER", "WATERPROOF", "TECHNOLOGY", "SMARTWATCH"…) contain no digit,
 *  so requiring a digit keeps the loose matcher from turning a title word into
 *  a fake ASIN (which produced dead amazon.com/dp/UNDERWATER affiliate links). */
export function isValidAsin(token: string): boolean {
  const t = token.toUpperCase()
  if (/^B0[A-Z0-9]{8}$/.test(t)) return true
  return /^[A-Z0-9]{10}$/.test(t) && /[0-9]/.test(t)
}

// Extract a real ASIN from free text (e.g. a YouTube title). Prefers the
// canonical B0… form; otherwise accepts a 10-char token ONLY if it contains a
// digit — so ordinary 10-letter words are never mistaken for an ASIN.
export function extractAsin(text: string): string | null {
  const up = text.toUpperCase()
  const b0 = up.match(/\b(B0[A-Z0-9]{8})\b/)
  if (b0) return b0[1]
  // Fallback: any 10-char alphanumeric token that contains at least one digit.
  for (const m of up.match(/\b[A-Z0-9]{10}\b/g) || []) {
    if (isValidAsin(m)) return m
  }
  return null
}

// ── PRODUCT FACTS, NEVER FROM AMAZON'S PAGES (owner's decision 2026-12-07) ──
//
// This file used to scrape amazon.com: the product page for the title, bullet
// points, description, price, rating, pictures and deal badges
// (fetchAmazonProduct), the search page for an ASIN (searchAmazonForAsin) and
// the product page again for a gallery video (probeCarouselVideo). MVP's
// server no longer requests any Amazon page (lib/amazon-page-guard), so the
// same facts come from the two sources MVP is allowed to read:
//
//   Amazon's Creators API  title, bullet points, brand, gallery, price, the
//                          strike-through price and saving, the deal badge
//                          and end time, star rating and review count
//                          (services/amazon-creators getItemDetailsByAsin)
//   Keepa                  title, brand, bullet points, the description,
//                          gallery, Buy Box price, list price or 90-day
//                          average, rating, reviews, a live Lightning Deal
//                          (services/keepa fetchKeepaProductFacts)
//
// The Creators API wins where both answer (it is Amazon's own current data);
// Keepa fills what it leaves out, and is the only source of the description.
// What neither has stays empty: the shape is the one every caller already
// reads, so "not known" is null or [], never invented.

/** Which source answered, for a caller that wants to say where facts came from. */
export type ProductFactsSource = 'creators-api' | 'keepa'

function centsToPrice(c: number | null | undefined): string | null {
  return c != null && Number.isFinite(c) && c > 0 ? `$${(c / 100).toFixed(2)}` : null
}

/** One product's facts from what the Creators API and Keepa returned for it,
 *  or null when neither has a title or a picture. Pure, so the merge rules
 *  are tested without a network (scripts/test-no-amazon-fetch.ts). */
export function mergeProductFacts(
  asin: string,
  creators: CreatorsItemDetail | null | undefined,
  keepa: KeepaProductFacts | null | undefined,
): (AmazonProduct & { sources: ProductFactsSource[] }) | null {
  const a = String(asin || '').trim().toUpperCase()
  const sources: ProductFactsSource[] = []
  if (creators && (creators.title || creators.imageUrl)) sources.push('creators-api')
  if (keepa && (keepa.title || keepa.images.length)) sources.push('keepa')

  const productOnly = (u: string | null | undefined): u is string => !!u && !isRetailerSiteImage(u)
  const images = [...new Set([creators?.imageUrl, ...(creators?.images ?? []), ...(keepa?.images ?? [])].filter(productOnly))].slice(0, 8)
  const imageUrl = images[0] ?? null
  const title = decodeEntities((creators?.title || keepa?.title || '').trim())
  if (!title && !imageUrl) return null

  const bullets = (creators?.features?.length ? creators.features : keepa?.features ?? []).slice(0, 6).map(decodeEntities)
  const nowCents = creators?.priceCents ?? keepa?.priceNowCents ?? null
  const price = centsToPrice(nowCents)
  // The strike-through price belongs with the price it was read beside.
  const wasCents = creators?.priceCents != null ? creators.savingBasisCents : keepa?.priceWasCents ?? null
  const priceWas = centsToPrice(wasCents)
  const ratingNum = creators?.rating ?? keepa?.rating ?? null
  const discountPct = creators?.priceCents != null ? creators.savingsPct : keepa?.discountPct ?? null
  return {
    asin: a,
    title,
    bullets,
    description: decodeEntities(keepa?.description ?? ''),
    price,
    rating: ratingNum != null ? String(Math.round(ratingNum * 10) / 10) : null,
    imageUrl,
    images,
    priceWas,
    priceSale: priceWas && price ? price : null,
    dealBadge: creators?.dealBadge ?? (keepa?.lightningDeal ? 'Lightning Deal' : null),
    dealEndsAt: creators?.dealEndsAt ?? null,
    discountPct,
    sources,
  }
}

function noDataError(a: string): Error {
  return new Error(`No product data for ASIN ${a}: neither Amazon's Creators API nor Keepa returned it${!creatorsApiConfigured() && !keepaConfigured() ? ' (neither is configured)' : ''}.`)
}

/**
 * The product facts a post is written from, by ASIN, from the Creators API and
 * Keepa together. Throws when neither has a title or a picture for it, so a
 * caller's existing catch (the one that used to fire on an Amazon bot block)
 * still fires on "MVP has no data for this product".
 */
export async function fetchProductFacts(asin: string): Promise<AmazonProduct & { sources: ProductFactsSource[] }> {
  const a = String(asin || '').trim().toUpperCase()
  if (!/^[A-Z0-9]{10}$/.test(a)) throw new Error(`Not an ASIN: ${String(asin).slice(0, 20)}`)
  const [creators, keepa] = await Promise.all([
    creatorsApiConfigured() ? getItemDetailsByAsin([a]).then((m) => m.get(a) ?? null).catch(() => null) : Promise.resolve(null),
    keepaConfigured() ? fetchKeepaProductFacts(a).catch(() => null) : Promise.resolve(null),
  ])
  const merged = mergeProductFacts(a, creators, keepa)
  if (!merged) throw noDataError(a)
  return merged
}

/**
 * The same for many products at once: one paced Creators API pass (10 a
 * request, about one request a second) and Keepa a few at a time, so a long
 * list neither floods the Creators API's rate limit nor waits on it product by
 * product. Products neither source knows are simply absent from the map.
 */
export async function fetchProductFactsMany(asins: string[]): Promise<Map<string, AmazonProduct & { sources: ProductFactsSource[] }>> {
  const list = [...new Set(asins.map((x) => String(x || '').trim().toUpperCase()).filter((x) => /^[A-Z0-9]{10}$/.test(x)))]
  const out = new Map<string, AmazonProduct & { sources: ProductFactsSource[] }>()
  if (!list.length) return out
  const keepaFacts = new Map<string, KeepaProductFacts>()
  const queue = [...list]
  const [creators] = await Promise.all([
    creatorsApiConfigured() ? getItemDetailsByAsin(list).catch(() => new Map<string, CreatorsItemDetail>()) : Promise.resolve(new Map<string, CreatorsItemDetail>()),
    keepaConfigured()
      ? Promise.all(Array.from({ length: 4 }, async () => {
        while (queue.length) {
          const a = queue.shift()!
          const k = await fetchKeepaProductFacts(a).catch(() => null)
          if (k) keepaFacts.set(a, k)
        }
      }))
      : Promise.resolve([]),
  ])
  for (const a of list) {
    const m = mergeProductFacts(a, creators.get(a), keepaFacts.get(a))
    if (m) out.set(a, m)
  }
  return out
}

/**
 * The ASIN Amazon's own search would show first for a product name, from
 * Keepa's product search (it leaves sponsored listings out). 10 Keepa tokens a
 * call. Null when the search could not run or found nothing; callers treat
 * that as "no product found", as they did when the Amazon search page blocked
 * MVP.
 */
export async function searchProductAsin(query: string): Promise<string | null> {
  const q = (query || '').trim()
  if (!q || !keepaConfigured()) return null
  const found = await fetchKeepaSearch(q, KEEPA_DOMAIN_US).catch(() => null)
  return found && found.length ? found[0].asin : null
}

// ── Carousel video and "still a product", from Keepa ─────────────────────────
//
// 'has-video' / 'no-video'  Keepa has the listing, with or without a gallery video
// 'not-found'               Keepa says the ASIN is not a product
// 'fetch-failed'            no answer, or Keepa has no data: says nothing either way
export type CarouselVideoVerdict = 'has-video' | 'no-video' | 'fetch-failed' | 'not-found'

export async function carouselVideoVerdict(asin: string): Promise<CarouselVideoVerdict> {
  const r = await fetchKeepaListingCheck(String(asin || '').toUpperCase()).catch(() => null)
  if (!r || r.state === 'unknown' || r.state === 'absent') return 'fetch-failed'
  if (r.state === 'invalid') return 'not-found'
  if (r.hasCarouselVideo === null) return 'fetch-failed'
  return r.hasCarouselVideo ? 'has-video' : 'no-video'
}
