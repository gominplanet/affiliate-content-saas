// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
/**
 * Amazon Creators API client — the OAuth 2.0 replacement for PA-API 5.0 (which
 * retired May 2026). We use it as an OPERATOR-level media source: one set of
 * credentials (the account owner's) fetches product images/titles/prices by
 * ASIN to enrich the shared Creator Connections catalog for every user. Product
 * images aren't user-specific, so a single key is the right model (same posture
 * as the Keepa operator key).
 *
 * ENTIRELY env-gated: with the credentials unset every function is a safe no-op
 * (creatorsApiConfigured() === false, lookups return empty), so it ships dark
 * and lights up the moment the env vars exist.
 *
 * Env:
 *   AMAZON_CREATORS_CLIENT_ID      OAuth credential id  (amzn1.application-oa2-client.…)
 *   AMAZON_CREATORS_CLIENT_SECRET  OAuth credential secret (kept ONLY in the env)
 *   AMAZON_PARTNER_TAG             Associates tracking tag (e.g. gomin0e-20)
 *   AMAZON_MARKETPLACE             optional, default www.amazon.com
 *
 * Spec verified against affiliate-program.amazon.com/creatorsapi/docs
 * (get-started/using-curl + api-reference/get-items). GetItems returns NO video
 * data — carousel-video presence still comes from SCOUT.
 */

const GETITEMS_URL = 'https://creatorsapi.amazon/catalog/v1/getItems'

export function creatorsApiConfigured(): boolean {
  return !!(process.env.AMAZON_CREATORS_CLIENT_ID && process.env.AMAZON_CREATORS_CLIENT_SECRET && process.env.AMAZON_PARTNER_TAG)
}

function marketplace(): string {
  return (process.env.AMAZON_MARKETPLACE || 'www.amazon.com').trim()
}

/** Login-with-Amazon token host is regional; default NA (US/CA/MX/BR). */
function tokenEndpoint(mkt: string): string {
  if (/amazon\.(co\.uk|de|fr|it|es|nl|se|pl|ie|com\.be|com\.tr)$/i.test(mkt)) return 'https://api.amazon.co.uk/auth/o2/token'
  if (/amazon\.(co\.jp|com\.au|sg|ae|sa|in|eg)$/i.test(mkt)) return 'https://api.amazon.co.jp/auth/o2/token'
  return 'https://api.amazon.com/auth/o2/token'
}

// ── OAuth: client_credentials → bearer token, cached for its lifetime ────────
let _token: { value: string; expiresAt: number } | null = null

async function getAccessToken(): Promise<string | null> {
  const id = (process.env.AMAZON_CREATORS_CLIENT_ID || '').trim()
  const secret = (process.env.AMAZON_CREATORS_CLIENT_SECRET || '').trim()
  if (!id || !secret) return null
  // Reuse until ~1 min before expiry (never fetch a token per request).
  if (_token && Date.now() < _token.expiresAt - 60_000) return _token.value

  const url = tokenEndpoint(marketplace())
  const params = { grant_type: 'client_credentials', client_id: id, client_secret: secret, scope: 'creatorsapi::default' }
  try {
    // Official example uses a JSON body; fall back to form-encoded on a 415.
    let res = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params), signal: AbortSignal.timeout(15_000),
    })
    if (res.status === 415) {
      res = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(params).toString(), signal: AbortSignal.timeout(15_000),
      })
    }
    if (!res.ok) { console.error('[creators-api token]', res.status); return null }
    const data = await res.json() as { access_token?: string; expires_in?: number }
    if (!data.access_token) return null
    const ttl = Number.isFinite(data.expires_in) ? (data.expires_in as number) : 3600
    _token = { value: data.access_token, expiresAt: Date.now() + ttl * 1000 }
    return _token.value
  } catch (e) {
    console.error('[creators-api token]', e instanceof Error ? e.message : e)
    return null
  }
}

export interface CreatorsItem {
  asin: string
  imageUrl: string | null
  title: string | null
  priceCents: number | null
  detailPageUrl: string | null
}

/**
 * Fetch product cards by ASIN (image / title / price / tagged link). Batches of
 * 10 (the GetItems cap), paced ~1 req/sec to respect the rate limit. Returns a
 * Map keyed by ASIN; never throws — a failure just yields fewer entries.
 */
export async function getItemsByAsin(asins: string[]): Promise<Map<string, CreatorsItem>> {
  const out = new Map<string, CreatorsItem>()
  if (!creatorsApiConfigured()) return out
  const clean = [...new Set(asins.map(a => String(a || '').toUpperCase()).filter(a => /^[A-Z0-9]{10}$/.test(a)))]
  if (!clean.length) return out
  const token = await getAccessToken()
  if (!token) return out

  const mkt = marketplace()
  const partnerTag = (process.env.AMAZON_PARTNER_TAG || '').trim()
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'x-marketplace': mkt }

  for (let i = 0; i < clean.length; i += 10) {
    const chunk = clean.slice(i, i + 10)
    const body = {
      itemIds: chunk,
      itemIdType: 'ASIN',
      marketplace: mkt,
      partnerTag,
      resources: ['images.primary.large', 'itemInfo.title', 'offersV2.listings.price', 'parentASIN'],
    }
    try {
      const res = await fetch(GETITEMS_URL, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) })
      if (res.status === 429) { console.warn('[creators-api getItems] 429 rate-limited'); break } // back off; caller retries later
      if (!res.ok) { console.error('[creators-api getItems]', res.status); continue }
      // The live response key is `itemsResult` (confirmed against the API), not
      // `itemResults`; keep the old key as a defensive fallback. Item + field
      // casings are read defensively (asin/ASIN, offersV2/offers).
      const data = await res.json() as { itemsResult?: { items?: unknown[] }; itemResults?: { items?: unknown[] } }
      const items = (data.itemsResult?.items ?? data.itemResults?.items ?? []) as unknown[]
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const raw of items as any[]) {
        const asin = String(raw?.asin || raw?.ASIN || '').toUpperCase()
        if (!/^[A-Z0-9]{10}$/.test(asin)) continue
        const primary = raw?.images?.primary
        out.set(asin, {
          asin,
          imageUrl: primary?.large?.url || primary?.medium?.url || primary?.small?.url || null,
          title: raw?.itemInfo?.title?.displayValue || raw?.itemInfo?.title?.value || null,
          priceCents: parsePriceCents(raw?.offersV2?.listings?.[0]?.price ?? raw?.offers?.listings?.[0]?.price),
          detailPageUrl: raw?.detailPageURL || raw?.detailPageUrl || null,
        })
      }
    } catch (e) {
      console.error('[creators-api getItems]', e instanceof Error ? e.message : e)
    }
    if (i + 10 < clean.length) await new Promise(r => setTimeout(r, 1100)) // ~1 req/sec
  }
  return out
}

/**
 * THE PRODUCT DETAIL MVP WRITES FROM (owner's decision 2026-12-07: the server
 * never reads an Amazon page, so this and Keepa are where product facts come
 * from). Everything getItemsByAsin returns, plus the bullet points
 * (itemInfo.features), the brand (itemInfo.byLineInfo), the gallery
 * (images.variants), the strike-through price and saving (offersV2 price
 * savingBasis / savings), the deal badge and end time (offersV2 dealDetails)
 * and the star rating and review count (customerReviews).
 *
 * The resource names follow PA-API 5 in the Creators API's lowerCamelCase.
 * GetItems refuses the WHOLE request over one resource it does not accept,
 * so a refusal steps down a ladder (the full set, then without the deal and
 * review resources, then the basic set getItemsByAsin uses), and whatever
 * the account is allowed still comes back. Never throws.
 */
export interface CreatorsItemDetail extends CreatorsItem {
  images: string[]
  features: string[]
  brand: string | null
  /** The strike-through ("was" / list) price, in cents, when Amazon shows one. */
  savingBasisCents: number | null
  /** The saving as a whole percent (1 to 99), when Amazon shows one. */
  savingsPct: number | null
  dealBadge: string | null
  dealEndsAt: string | null
  rating: number | null
  reviewCount: number | null
}

const DETAIL_RESOURCE_LADDER: string[][] = [
  ['images.primary.large', 'images.variants.large', 'itemInfo.title', 'itemInfo.features', 'itemInfo.byLineInfo', 'offersV2.listings.price', 'offersV2.listings.dealDetails', 'customerReviews.starRating', 'customerReviews.count', 'parentASIN'],
  ['images.primary.large', 'images.variants.large', 'itemInfo.title', 'itemInfo.features', 'itemInfo.byLineInfo', 'offersV2.listings.price', 'parentASIN'],
  ['images.primary.large', 'itemInfo.title', 'offersV2.listings.price', 'parentASIN'],
]
/** The rung that last worked, so a refused resource is not asked for again. */
let detailRung = 0

export async function getItemDetailsByAsin(asins: string[]): Promise<Map<string, CreatorsItemDetail>> {
  const out = new Map<string, CreatorsItemDetail>()
  if (!creatorsApiConfigured()) return out
  const clean = [...new Set(asins.map(a => String(a || '').toUpperCase()).filter(a => /^[A-Z0-9]{10}$/.test(a)))]
  if (!clean.length) return out
  const token = await getAccessToken()
  if (!token) return out

  const mkt = marketplace()
  const partnerTag = (process.env.AMAZON_PARTNER_TAG || '').trim()
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'x-marketplace': mkt }

  for (let i = 0; i < clean.length; i += 10) {
    const chunk = clean.slice(i, i + 10)
    for (let rung = detailRung; rung < DETAIL_RESOURCE_LADDER.length; rung++) {
      const body = { itemIds: chunk, itemIdType: 'ASIN', marketplace: mkt, partnerTag, resources: DETAIL_RESOURCE_LADDER[rung] }
      try {
        const res = await fetch(GETITEMS_URL, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) })
        if (res.status === 429) { console.warn('[creators-api getItems detail] 429 rate-limited'); return out }
        // A refused resource set: step down and ask again with fewer.
        if (res.status === 400 && rung < DETAIL_RESOURCE_LADDER.length - 1) {
          console.warn(`[creators-api getItems detail] 400 on resource set ${rung}, stepping down`)
          detailRung = rung + 1
          continue
        }
        if (!res.ok) { console.error('[creators-api getItems detail]', res.status); break }
        const data = await res.json() as { itemsResult?: { items?: unknown[] }; itemResults?: { items?: unknown[] } }
        const items = (data.itemsResult?.items ?? data.itemResults?.items ?? []) as unknown[]
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        for (const raw of items as any[]) {
          const d = parseItemDetail(raw)
          if (d) out.set(d.asin, d)
        }
        break
      } catch (e) {
        console.error('[creators-api getItems detail]', e instanceof Error ? e.message : e)
        break
      }
    }
    if (i + 10 < clean.length) await new Promise(r => setTimeout(r, 1100)) // ~1 req/sec
  }
  return out
}

/** One GetItems item, read defensively (casings and nesting vary). Pure. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseItemDetail(raw: any): CreatorsItemDetail | null {
  const asin = String(raw?.asin || raw?.ASIN || '').toUpperCase()
  if (!/^[A-Z0-9]{10}$/.test(asin)) return null
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  const primary = raw?.images?.primary
  const imageUrl = str(primary?.large?.url) || str(primary?.medium?.url) || str(primary?.small?.url)
  const variants = Array.isArray(raw?.images?.variants) ? raw.images.variants : []
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const variantUrls = variants.map((v: any) => str(v?.large?.url) || str(v?.medium?.url)).filter((u: string | null): u is string => !!u)
  const images = [...new Set([imageUrl, ...variantUrls].filter((u): u is string => !!u))].slice(0, 8)
  const info = raw?.itemInfo || {}
  const featureVals = info?.features?.displayValues ?? info?.features?.values ?? []
  const features = (Array.isArray(featureVals) ? featureVals : [])
    .map((f: unknown) => str(f)).filter((f: string | null): f is string => !!f && f.length > 5).slice(0, 8)
  const brand = str(info?.byLineInfo?.brand?.displayValue) || str(info?.byLineInfo?.manufacturer?.displayValue)
  const listing = (raw?.offersV2?.listings ?? raw?.offers?.listings ?? [])[0] || {}
  const price = listing?.price || null
  const priceCents = parsePriceCents(price?.money ?? price)
  const savingBasisCents = parsePriceCents(price?.savingBasis?.money ?? price?.savingBasis)
  const pctRaw = Number(price?.savings?.percentage)
  const savingsPct = Number.isFinite(pctRaw) && pctRaw >= 1 && pctRaw <= 99
    ? Math.round(pctRaw)
    : (priceCents != null && savingBasisCents != null && savingBasisCents > priceCents
      ? Math.min(99, Math.max(1, Math.round(((savingBasisCents - priceCents) / savingBasisCents) * 100))) : null)
  const deal = listing?.dealDetails || null
  const endRaw = str(deal?.endTime)
  const dealEndsAt = endRaw && Number.isFinite(Date.parse(endRaw)) ? new Date(Date.parse(endRaw)).toISOString() : null
  const starRaw = Number(raw?.customerReviews?.starRating?.value ?? raw?.customerReviews?.starRating)
  const countRaw = Number(raw?.customerReviews?.count)
  return {
    asin,
    imageUrl,
    images,
    title: str(info?.title?.displayValue) || str(info?.title?.value),
    priceCents,
    detailPageUrl: str(raw?.detailPageURL) || str(raw?.detailPageUrl),
    features,
    brand,
    savingBasisCents: savingBasisCents != null && priceCents != null && savingBasisCents > priceCents ? savingBasisCents : null,
    savingsPct,
    dealBadge: str(deal?.badge),
    dealEndsAt,
    rating: Number.isFinite(starRaw) && starRaw > 0 && starRaw <= 5 ? starRaw : null,
    reviewCount: Number.isFinite(countRaw) && countRaw >= 0 ? Math.round(countRaw) : null,
  }
}

/** Price shape is community-sourced (offers-v2 doc 404'd) — read amount or a
 *  "$19.99" displayAmount defensively. Returns integer cents, or null. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parsePriceCents(price: any): number | null {
  if (!price || typeof price !== 'object') return null
  if (Number.isFinite(price.amount)) return Math.round(Number(price.amount) * 100)
  const disp = typeof price.displayAmount === 'string' ? price.displayAmount : ''
  const n = Number(disp.replace(/[^0-9.]/g, ''))
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null
}
