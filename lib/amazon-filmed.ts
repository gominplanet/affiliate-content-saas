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
  for (const [id, list] of Array.from((await tiedVideos(admin, userId, brands)).entries())) {
    const best = list.slice().sort((a, b) => b.at.localeCompare(a.at))[0]
    if (best) out.set(id, { url: best.url, product: best.product })
  }
  return out
}

/** One public Amazon video of a product Amazon ties to the brand. */
export interface AmazonTiedVideo { aci: string; url: string; product: string | null; views: number | null; at: string }

/** Brand id to every public video of the products Amazon itself ties to it (sure matches only). */
async function tiedVideos(admin: Db, userId: string, brands: Array<{ id: string; name: string }>): Promise<Map<string, AmazonTiedVideo[]>> {
  const out = new Map<string, AmazonTiedVideo[]>()
  // A deadline on every read (a library can hold thousands of videos): past
  // it the request is written without the videos, never held up by them.
  const stop = AbortSignal.timeout(12_000)
  try { return await filmed(admin, userId, brands, out, stop) } catch { return out }
}

async function filmed(admin: Db, userId: string, brands: Array<{ id: string; name: string }>, out: Map<string, AmazonTiedVideo[]>, stop: AbortSignal): Promise<Map<string, AmazonTiedVideo[]>> {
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
  const amazonTitleOf = new Map<string, string>()
  for (let i = 0; i < asins.length; i += 300) {
    const { data } = await admin.from('epc_catalog').select('asin, brand, title').in('asin', asins.slice(i, i + 300)).abortSignal(stop)
    for (const r of (data || []) as Array<{ asin: string; brand: string | null; title: string | null }>) { if (r.brand) amazonBrandOf.set(r.asin, r.brand); if (r.title && !amazonTitleOf.has(r.asin)) amazonTitleOf.set(r.asin, r.title) }
  }
  const left = asins.filter((a) => !amazonBrandOf.has(a))
  for (let i = 0; i < left.length; i += 300) {
    const { data } = await admin.from('epc_products').select('asin, brand').eq('user_id', userId).in('asin', left.slice(i, i + 300)).abortSignal(stop)
    for (const r of (data || []) as Array<{ asin: string; brand: string | null }>) if (r.brand && !amazonBrandOf.has(r.asin)) amazonBrandOf.set(r.asin, r.brand)
  }

  // A product the video list gave no name keeps Amazon's own name for it.
  const named = cand.map((r) => (r.title || !amazonTitleOf.has(r.asin) ? r : { ...r, title: amazonTitleOf.get(r.asin) || null }))
  const sure = matchAmazonVideos({ rows: named, index, amazonBrandOf, ccBrandsOf }).filter((m) => m.sureness === 'sure')
  if (!sure.length) return out
  // The videos of each brand's Amazon-confirmed products, newest public one first.
  const picks = sure.map((m) => ({ m, products: m.products.filter((p) => p.how === 'cc' || p.how === 'brand') }))
  const acis = Array.from(new Set(picks.flatMap((x) => x.products.flatMap((p) => p.acis)))).slice(0, 600)
  const vids = new Map<string, { url: string | null; at: string; views: number | null }>()
  for (let i = 0; i < acis.length; i += 200) {
    const { data } = await admin.from('amazon_videos').select('aci, state, media_url, published_at, views').eq('user_id', userId).in('aci', acis.slice(i, i + 200)).abortSignal(stop)
    for (const v of (data || []) as Array<{ aci: string; state: string | null; media_url: string | null; published_at: string | null; views: number | null }>) {
      vids.set(v.aci, { url: amazonVideoPage(v.aci, v.media_url, v.state)?.url ?? null, at: String(v.published_at || ''), views: typeof v.views === 'number' ? v.views : null })
    }
  }
  for (const { m, products } of picks) {
    const list: AmazonTiedVideo[] = []
    for (const p of products) for (const aci of p.acis) {
      const v = vids.get(aci)
      if (v?.url && !list.some((x) => x.aci === aci)) list.push({ aci, url: v.url, product: p.title, views: v.views, at: v.at })
    }
    if (list.length) out.set(m.brandId, list)
  }
  return out
}

// THE VIDEOS AN AMAZON REQUEST LINKS (lib/amazon-request). Whatever the page
// sends, each ticked video is checked on its own: it is the member's, Amazon
// shows it publicly, and its product is tied to the brand by Amazon itself
// (its Creator Connections campaign, or the brand Amazon lists it under), as a
// sure match. Products with no name in the video list are checked the same
// way, by Amazon's brand for them.

/** Why a brand's ticked videos were not linked, in words, or null when some were. */
export type PickRefusal = 'none_ticked' | 'not_yours' | 'not_public' | 'not_tied' | 'everyday_only' | 'not_read'

/** Brand id to the ticked videos MVP can link, in the order ticked, or why none. */
export async function amazonPickedVideos(admin: Db, userId: string, brands: Array<{ id: string; name: string }>, picks: Record<string, string[]>): Promise<Map<string, AmazonTiedVideo[] | PickRefusal>> {
  const out = new Map<string, AmazonTiedVideo[] | PickRefusal>()
  const want = brands.filter((b) => b.id && b.name.trim())
  for (const b of want) out.set(b.id, (picks[b.id] || []).length ? 'not_read' : 'none_ticked')
  const acis = Array.from(new Set(want.flatMap((b) => (picks[b.id] || []).slice(0, 10)))).slice(0, 200)
  if (!acis.length) return out
  const stop = AbortSignal.timeout(12_000)
  try {
    const { brandIndex, matchAmazonVideos } = await import('./amazon-trybe-match')
    type Row = { aci: string; asin: string; title: string | null }
    const [prods, vids] = await Promise.all([
      admin.from('amazon_video_products').select('aci, asin, title').eq('user_id', userId).in('aci', acis).abortSignal(stop),
      admin.from('amazon_videos').select('aci, state, media_url, published_at, views').eq('user_id', userId).in('aci', acis).abortSignal(stop),
    ])
    if (prods.error || vids.error) return out
    const rows = (prods.data || []) as Row[]
    const video = new Map<string, { url: string | null; at: string; views: number | null }>()
    for (const v of (vids.data || []) as Array<{ aci: string; state: string | null; media_url: string | null; published_at: string | null; views: number | null }>) {
      video.set(v.aci, { url: amazonVideoPage(v.aci, v.media_url, v.state)?.url ?? null, at: String(v.published_at || ''), views: typeof v.views === 'number' ? v.views : null })
    }
    const asins = Array.from(new Set(rows.map((r) => r.asin))).slice(0, 600)
    // Amazon's brand and name for each product, and its Creator Connections
    // brands: what MVP kept (migration 499), then 381's function for the rest.
    const amazonBrandOf = new Map<string, string>(), amazonTitleOf = new Map<string, string>(), ccBrandsOf = new Map<string, string[]>()
    const addCc = (a: string, n: string | null) => { if (!n) return; const l = ccBrandsOf.get(a) || []; if (!l.includes(n)) l.push(n); ccBrandsOf.set(a, l) }
    const [cat, kept] = await Promise.all([
      asins.length ? admin.from('epc_catalog').select('asin, brand, title').in('asin', asins).abortSignal(stop) : { data: [] },
      asins.length ? admin.from('cc_asin_brands').select('asin, brands').in('asin', asins).abortSignal(stop) : { data: [] },
    ])
    // A read that failed leaves every ticked brand as "not read", never as
    // "not tied": a missing brand list is not proof the video is not theirs
    // (overnight audit, 2026-12-20).
    const failed = (x: unknown) => !!(x as { error?: unknown }).error
    if (failed(cat) || failed(kept)) return out
    for (const r of ((cat as { data: unknown }).data || []) as Array<{ asin: string; brand: string | null; title: string | null }>) { if (r.brand && !amazonBrandOf.has(r.asin)) amazonBrandOf.set(r.asin, r.brand); if (r.title && !amazonTitleOf.has(r.asin)) amazonTitleOf.set(r.asin, r.title) }
    const read = new Set<string>()
    for (const r of ((kept as { data: unknown }).data || []) as Array<{ asin: string; brands: string[] | null }>) { read.add(r.asin); for (const n of r.brands || []) addCc(r.asin, n) }
    const noBrand = asins.filter((a) => !amazonBrandOf.has(a))
    const rest = asins.filter((a) => !read.has(a))
    const [own, cc] = await Promise.all([
      noBrand.length ? admin.from('epc_products').select('asin, brand, title').eq('user_id', userId).in('asin', noBrand).abortSignal(stop) : { data: [] },
      rest.length ? admin.rpc('cc_brands_for_asins', { p_asins: rest }).abortSignal(stop) : { data: [] },
    ])
    if (failed(own) || failed(cc)) return out
    for (const r of ((own as { data: unknown }).data || []) as Array<{ asin: string; brand: string | null; title: string | null }>) { if (r.brand && !amazonBrandOf.has(r.asin)) amazonBrandOf.set(r.asin, r.brand); if (r.title && !amazonTitleOf.has(r.asin)) amazonTitleOf.set(r.asin, r.title) }
    for (const r of ((cc as { data: unknown }).data || []) as Array<{ asin: string; brand_name: string | null }>) addCc(r.asin, r.brand_name)

    for (const b of want) {
      const ticked = (picks[b.id] || []).slice(0, 10)
      if (!ticked.length) continue
      const mine = rows.filter((r) => ticked.includes(r.aci)).map((r) => (r.title || !amazonTitleOf.has(r.asin) ? r : { ...r, title: amazonTitleOf.get(r.asin) || null }))
      if (!mine.length) { out.set(b.id, 'not_yours'); continue }
      const m = matchAmazonVideos({ rows: mine, index: brandIndex([b]), amazonBrandOf, ccBrandsOf }).find((x) => x.brandId === b.id)
      const tiedProducts = (m?.products || []).filter((p) => p.how === 'cc' || p.how === 'brand')
      if (!m || !tiedProducts.length) { out.set(b.id, 'not_tied'); continue }
      if (m.sureness !== 'sure') { out.set(b.id, 'everyday_only'); continue }
      const list: AmazonTiedVideo[] = []
      for (const aci of ticked) {
        const p = tiedProducts.find((x) => x.acis.includes(aci))
        const v = video.get(aci)
        if (p && v?.url && !list.some((x) => x.aci === aci)) list.push({ aci, url: v.url, product: p.title, views: v.views, at: v.at })
      }
      out.set(b.id, list.length ? list : 'not_public')
    }
    return out
  } catch { return out }
}
