// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Storefront catalog: every product the creator features on their PUBLIC
// storefront (past the ~100-row earnings cap). SCOUT walks the public
// storefront's idea lists and POSTs the ASIN/title/image set here (session
// cookie auth, service-role write). GET returns the full catalog with the
// creator's REAL earnings overlaid (from storefront_earnings, ytd, all sources).
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const CORS = {
  'Access-Control-Allow-Origin': 'https://www.amazon.com',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Credentials': 'true',
}
export function OPTIONS() { return new NextResponse(null, { status: 204, headers: CORS }) }

const ASIN_RE = /^[A-Z0-9]{10}$/
interface CatalogIn { asin?: string; title?: string; image?: string; listTitle?: string }

export async function POST(request: Request) {
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401, headers: CORS })

    const body = await request.json().catch(() => ({})) as { products?: CatalogIn[] }
    const products = Array.isArray(body.products) ? body.products : []
    const rows = products
      .map((p) => {
        const asin = String(p.asin ?? '').trim().toUpperCase()
        if (!ASIN_RE.test(asin)) return null
        return {
          user_id: user.id,
          asin,
          title: (p.title ?? '').toString().trim().slice(0, 300) || null,
          image_url: (p.image ?? '').toString().trim().slice(0, 1000) || null,
          list_title: (p.listTitle ?? '').toString().trim().slice(0, 200) || null,
          synced_at: new Date().toISOString(),
        }
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .slice(0, 5000)
    if (!rows.length) return NextResponse.json({ ok: true, upserted: 0 }, { headers: CORS })

    const admin = createAdminClient()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (admin as any)
      .from('storefront_catalog')
      .upsert(rows, { onConflict: 'user_id,asin' })
    if (error) {
      console.warn('[storefront/catalog] upsert failed:', error.message)
      return NextResponse.json({ error: 'Could not save catalog.' }, { status: 500, headers: CORS })
    }
    return NextResponse.json({ ok: true, upserted: rows.length }, { headers: CORS })
  } catch (e) {
    console.warn('[storefront/catalog] POST error:', e instanceof Error ? e.message : String(e))
    return NextResponse.json({ error: 'Catalog ingest failed.' }, { status: 500, headers: CORS })
  }
}

// A figure Amazon did not report (below its reporting minimum) stays null,
// never $0 or 0: sums add only what was reported.
const money = (c: number | null | undefined) => (c == null ? null : Math.round(c) / 100)

/** PostgREST answers 1,000 rows at most, whatever .limit() asks for. */
const ROW_PAGE = 1000
/** The most products a catalog keeps (the POST's cap). */
const CATALOG_MAX = 5000

/** Every row of a read, page by page (review 2026-12-07). These reads said
 *  .limit(5000) and got the first 1,000, so a storefront of 1,500 products
 *  showed 1,000 and called that its total. `build` returns a fresh query with
 *  a stable order each call. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function readAllRows<T>(build: () => any, max: number): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; from < max; from += ROW_PAGE) {
    const { data, error } = await build().range(from, Math.min(from + ROW_PAGE, max) - 1)
    if (error || !Array.isArray(data)) break
    out.push(...(data as T[]))
    if (data.length < ROW_PAGE) break
  }
  return out
}
const addN = (a: number | null, b: number | null) => (b == null ? a : (a ?? 0) + b)

export async function GET() {
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabase as any

    const catalog = await readAllRows<{ asin: string; title: string | null; image_url: string | null; list_title: string | null; has_video?: boolean }>(() => sb
      .from('storefront_catalog')
      .select('asin,title,image_url,list_title,has_video')
      .eq('user_id', user.id)
      .order('asin', { ascending: true }), CATALOG_MAX)
    if (!catalog.length) return NextResponse.json({ ok: true, hasData: false, products: [], total: 0 })

    // Overlay the creator's REAL earnings (ytd, all sources summed per ASIN).
    // Several sources per product, so this can run past the catalog's own size.
    const earn = await readAllRows<{ asin: string; units: number | null; revenue_cents: number | null; commission_cents: number | null; clicks: number | null }>(() => sb
      .from('storefront_earnings')
      .select('asin,units,revenue_cents,commission_cents,clicks')
      .eq('user_id', user.id)
      .eq('period_type', 'ytd')
      .order('asin', { ascending: true })
      .order('period_start', { ascending: true })
      .order('source', { ascending: true }), CATALOG_MAX * 4)
    const byAsin = new Map<string, { earnings: number | null; revenue: number | null; units: number | null; clicks: number | null }>()
    for (const r of earn) {
      const cur = byAsin.get(r.asin) || { earnings: null, revenue: null, units: null, clicks: null }
      cur.earnings = addN(cur.earnings, money(r.commission_cents))
      cur.revenue = addN(cur.revenue, money(r.revenue_cents))
      cur.units = addN(cur.units, r.units)
      cur.clicks = addN(cur.clicks, r.clicks)
      byAsin.set(r.asin, cur)
    }

    const products = catalog.map((c) => {
      const e = byAsin.get(c.asin)
      const earnings = e?.earnings != null ? Math.round(e.earnings * 100) / 100 : null
      const clicks = e?.clicks ?? null
      const units = e?.units ?? null
      return {
        asin: c.asin,
        title: c.title || c.asin,
        image: c.image_url,
        listTitle: c.list_title,
        earnings,
        revenue: e?.revenue != null ? Math.round(e.revenue * 100) / 100 : null,
        units,
        clicks,
        conversion: clicks != null && clicks > 0 && units != null ? Math.round((units / clicks) * 1000) / 10 : null,
        epc: clicks != null && clicks > 0 && earnings != null ? Math.round((earnings / clicks) * 100) / 100 : null,
        hasEarnings: !!e,
        hasVideo: !!c.has_video,
        amazonUrl: `https://www.amazon.com/dp/${c.asin}`,
      }
    }).sort((a, b) => (b.earnings ?? -1) - (a.earnings ?? -1) || (a.title || '').localeCompare(b.title || ''))

    const withEarnings = products.filter((p) => p.hasEarnings).length
    const withVideo = products.filter((p) => p.hasVideo).length
    return NextResponse.json({ ok: true, hasData: true, total: products.length, withEarnings, withVideo, products })
  } catch (e) {
    console.warn('[storefront/catalog] GET error:', e instanceof Error ? e.message : String(e))
    return NextResponse.json({ ok: true, hasData: false, products: [], total: 0 })
  }
}
