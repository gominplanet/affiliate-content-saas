// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE AMAZON VIDEO A REQUEST NAMES (Match my Amazon, Seb 2026-12-18). For a
// request to a brand the creator already filmed for Amazon: the newest public
// video of its product, for one line in the request (lib/amazon-match-words
// amazonFilmedLine), the way Match my TikTok's line works.
//
// NEVER A GUESS IN A MEMBER'S MESSAGE: the line is added only for a sure
// match, where Amazon itself ties the product to the brand (its Creator
// Connections campaign, or the brand Amazon lists the product under), never
// for a product matched by its name alone. The matcher is loaded only here,
// when a request is written, so the TRYBE route never carries its word list.

import { amazonVideoPage } from './brand-content'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

/** Name variants an exact brand_name lookup should try (Amazon writes "AUDIEN" or "Audien"). */
const variants = (name: string): string[] => {
  const n = name.replace(/\s+/g, ' ').trim()
  if (!n) return []
  return Array.from(new Set([n, n.toUpperCase(), n.toLowerCase(), n.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase())]))
}

/** Brand id to the video to name and its product's Amazon title, for the
 *  brands given that the creator filmed for Amazon, sure matches only. */
export async function amazonFilmedVideos(admin: Db, userId: string, brands: Array<{ id: string; name: string }>): Promise<Map<string, { url: string; product: string | null }>> {
  const out = new Map<string, { url: string; product: string | null }>()
  // A deadline on every read (a library can hold thousands of videos): past
  // it the request is written without the line, never held up by it.
  const stop = AbortSignal.timeout(12_000)
  try { return await filmed(admin, userId, brands, out, stop) } catch { return out }
}

async function filmed(admin: Db, userId: string, brands: Array<{ id: string; name: string }>, out: Map<string, { url: string; product: string | null }>, stop: AbortSignal): Promise<Map<string, { url: string; product: string | null }>> {
  const want = brands.filter((b) => b.id && b.name.trim()).slice(0, 10)
  if (!want.length) return out
  const { brandIndex, titleStarts, matchAmazonVideos } = await import('./amazon-trybe-match')
  const index = brandIndex(want)
  if (!index.size) return out

  // The creator's video products, paged (one read stops at 1,000): the first
  // page says how many there are, then the rest 4 pages at a time.
  type Row = { aci: string; asin: string; title: string | null }
  const page = (from: number, to: number) => admin.from('amazon_video_products').select('aci, asin, title', { count: 'exact' }).eq('user_id', userId).order('aci').order('asin').range(from, to).abortSignal(stop)
  const first = await page(0, 999)
  if (first.error) return out
  const rows: Row[] = [...((first.data || []) as Row[])]
  const upTo = Math.min(60_000, typeof first.count === 'number' ? first.count : rows.length)
  const starts: number[] = []
  for (let from = 1000; from < upTo; from += 1000) starts.push(from)
  for (let i = 0; i < starts.length; i += 4) {
    const got = await Promise.all(starts.slice(i, i + 4).map((from) => page(from, Math.min(upTo, from + 1000) - 1)))
    for (const g of got) { if (g.error) return out; rows.push(...((g.data || []) as Row[])) }
  }
  if (!rows.length) return out

  // Creator Connections campaigns under these brands' names.
  const ccBrandsOf = new Map<string, string[]>()
  const mine = new Set(rows.map((r) => r.asin))
  const { data: cc } = await admin.from('cc_campaign_catalog').select('brand_name, asins').in('brand_name', want.flatMap((b) => variants(b.name))).limit(1000).abortSignal(stop)
  for (const c of (cc || []) as Array<{ brand_name: string | null; asins: string[] | null }>) {
    if (!c.brand_name) continue
    for (const a of c.asins || []) if (mine.has(a)) { const l = ccBrandsOf.get(a) || []; if (!l.includes(c.brand_name)) l.push(c.brand_name); ccBrandsOf.set(a, l) }
  }
  // The products that could be these brands', then the brand Amazon lists each under.
  const keys = new Set(index.keys())
  const cand = rows.filter((r) => ccBrandsOf.has(r.asin) || titleStarts(r.title).some((k) => keys.has(k)))
  if (!cand.length) return out
  const asins = Array.from(new Set(cand.map((r) => r.asin))).slice(0, 600)
  const amazonBrandOf = new Map<string, string>()
  for (let i = 0; i < asins.length; i += 300) {
    const { data } = await admin.from('epc_catalog').select('asin, brand').in('asin', asins.slice(i, i + 300)).abortSignal(stop)
    for (const r of (data || []) as Array<{ asin: string; brand: string | null }>) if (r.brand) amazonBrandOf.set(r.asin, r.brand)
  }
  const left = asins.filter((a) => !amazonBrandOf.has(a))
  for (let i = 0; i < left.length; i += 300) {
    const { data } = await admin.from('epc_products').select('asin, brand').eq('user_id', userId).in('asin', left.slice(i, i + 300)).abortSignal(stop)
    for (const r of (data || []) as Array<{ asin: string; brand: string | null }>) if (r.brand && !amazonBrandOf.has(r.asin)) amazonBrandOf.set(r.asin, r.brand)
  }

  const sure = matchAmazonVideos({ rows: cand, index, amazonBrandOf, ccBrandsOf }).filter((m) => m.sureness === 'sure')
  if (!sure.length) return out
  // The videos of each brand's Amazon-confirmed products, newest public one first.
  const picks = sure.map((m) => ({ m, products: m.products.filter((p) => p.how === 'cc' || p.how === 'brand') }))
  const acis = Array.from(new Set(picks.flatMap((x) => x.products.flatMap((p) => p.acis)))).slice(0, 600)
  const vids = new Map<string, { url: string | null; at: string }>()
  for (let i = 0; i < acis.length; i += 200) {
    const { data } = await admin.from('amazon_videos').select('aci, state, media_url, published_at').eq('user_id', userId).in('aci', acis.slice(i, i + 200)).abortSignal(stop)
    for (const v of (data || []) as Array<{ aci: string; state: string | null; media_url: string | null; published_at: string | null }>) {
      vids.set(v.aci, { url: amazonVideoPage(v.aci, v.media_url, v.state)?.url ?? null, at: String(v.published_at || '') })
    }
  }
  for (const { m, products } of picks) {
    let best: { url: string; at: string; product: string | null } | null = null
    for (const p of products) for (const aci of p.acis) {
      const v = vids.get(aci)
      if (v?.url && (!best || v.at > best.at)) best = { url: v.url, at: v.at, product: p.title }
    }
    if (best) out.set(m.brandId, { url: best.url, product: best.product })
  }
  return out
}
