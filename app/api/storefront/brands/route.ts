// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// GET /api/storefront/brands — the brands a creator has worked with, scouted from
// their OWN connected Amazon storefront. SCOUT walks the public storefront and
// records every featured product in storefront_catalog (asin + title); this
// derives the brand from each product title (deriveProductName, deterministic —
// no API cost) and aggregates them into a deduped, ranked list. Each brand carries
// its products (asin + title + image) and a Creator Connections flag: whether any
// of the brand's products has a LIVE CC campaign, so the UI can offer a "Message
// the brand" action. Own data only (RLS on storefront_catalog + user_id filter).
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { deriveProductName, cleanBrand } from '@/lib/product-name'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

interface BrandProduct { asin: string; title: string | null; image: string | null }
interface BrandOut {
  brand: string
  count: number
  image: string | null
  products: BrandProduct[]
  cc: boolean                       // any product live on Creator Connections
  ccCommissionPct: number | null    // best commission % seen across matched campaigns
  ccAsin: string | null             // a representative in-CC ASIN (deep-link target)
}

const PRODUCTS_PER_BRAND = 24 // cap the product list we return per brand

export async function GET() {
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabase as any

    // Page by page: Supabase hands back at most 1,000 rows a read, so the old
    // .limit(5000) counted the first 1,000 products of a bigger storefront as
    // all of them. A failed read is said, never shown as no storefront
    // (overnight audit, 2026-12-20).
    const rows: Array<{ asin: string; title: string | null; image_url: string | null; brand: string | null }> = []
    for (let from = 0; from < 5000; from += 1000) {
      const { data: cat, error: catErr } = await sb
        .from('storefront_catalog')
        .select('asin,title,image_url,brand')
        .eq('user_id', user.id)
        .order('id', { ascending: true })
        .range(from, from + 999)
      if (catErr) return NextResponse.json({ ok: false, error: `MVP could not read your storefront products (${catErr.message}).` }, { status: 500 })
      rows.push(...((cat ?? []) as typeof rows))
      if ((cat ?? []).length < 1000) break
    }
    if (!rows.length) return NextResponse.json({ ok: true, hasData: false, brands: [], totalProducts: 0, uniqueBrands: 0, unknown: 0 })

    // Brand per product: prefer the enriched brand column, else derive from the
    // title. Both go through cleanBrand so a doubled scrape ("GoveeLife GoveeLife")
    // and "…Store" scaffolding are normalized the same way. Aggregate into
    // brand → { count, products, thumbnail }.
    const map = new Map<string, { brand: string; count: number; products: BrandProduct[]; image: string | null }>()
    const asinToBrandKey = new Map<string, string>() // for the CC match pass
    let unknown = 0
    for (const r of rows) {
      const brand = cleanBrand(r.brand) || deriveProductName(r.title).brand
      if (!brand) { unknown++; continue }
      const key = brand.toLowerCase()
      const cur = map.get(key) || { brand, count: 0, products: [], image: null }
      cur.count += 1
      if (cur.products.length < PRODUCTS_PER_BRAND) cur.products.push({ asin: r.asin, title: r.title, image: r.image_url })
      if (!cur.image && r.image_url) cur.image = r.image_url
      map.set(key, cur)
      if (!asinToBrandKey.has(r.asin)) asinToBrandKey.set(r.asin, key)
    }

    // Creator Connections match: which of these products has a LIVE campaign? One
    // GIN-indexed anti-join over the shared catalog (cc_campaign_catalog.asins),
    // instead of a per-ASIN lookup. Mark each brand cc=true when any of its
    // products is covered, and keep the best commission % seen for the card.
    const ccByBrandKey = new Map<string, { commissionPct: number | null; asin: string | null }>()
    try {
      const allAsins = [...asinToBrandKey.keys()]
      if (allAsins.length) {
        const admin = createAdminClient()
        const today = new Date().toISOString().slice(0, 10)
        // A few hundred ASINs a read keeps the request short, and each read is
        // paged, since one storefront can match more than 1,000 campaigns.
        const camps: Array<{ asins: string[] | null; commission_pct: number | null }> = []
        for (let i = 0; i < allAsins.length; i += 200) {
          const chunk = allAsins.slice(i, i + 200)
          for (let from = 0; from < 10_000; from += 1000) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const { data: page } = await (admin as any)
              .from('cc_campaign_catalog')
              .select('campaign_id, asins, brand_name, commission_pct, ends_at')
              .overlaps('asins', chunk)
              .gte('ends_at', today)
              .order('campaign_id', { ascending: true })
              .range(from, from + 999)
            camps.push(...((page ?? []) as typeof camps))
            if ((page ?? []).length < 1000) break
          }
        }
        for (const c of camps) {
          const pct = typeof c.commission_pct === 'number' ? c.commission_pct : null
          for (const a of (c.asins ?? [])) {
            const key = asinToBrandKey.get(a)
            if (!key) continue
            const prev = ccByBrandKey.get(key)
            const best = Math.max(prev?.commissionPct ?? 0, pct ?? 0) || null
            // Keep a representative in-CC ASIN so the "Message the brand" button can
            // deep-link to that exact campaign (searching by ASIN in the CC browser).
            ccByBrandKey.set(key, { commissionPct: best, asin: prev?.asin || a })
          }
        }
      }
    } catch { /* CC catalog absent or query failed → no CC badges, list still works */ }

    const brands: BrandOut[] = [...map.entries()]
      .map(([key, v]) => {
        const cc = ccByBrandKey.get(key)
        return {
          brand: v.brand,
          count: v.count,
          image: v.image,
          products: v.products,
          cc: !!cc,
          ccCommissionPct: cc?.commissionPct ?? null,
          ccAsin: cc?.asin ?? null,
        }
      })
      .sort((a, b) => b.count - a.count || a.brand.localeCompare(b.brand))

    return NextResponse.json({
      ok: true,
      hasData: true,
      totalProducts: rows.length,
      uniqueBrands: brands.length,
      unknown,
      ccCount: brands.filter(b => b.cc).length,
      brands,
    })
  } catch (e) {
    console.warn('[storefront/brands] GET error:', e instanceof Error ? e.message : String(e))
    return NextResponse.json({ ok: false, error: 'MVP could not read your storefront brands just now.' }, { status: 500 })
  }
}
