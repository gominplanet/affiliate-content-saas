// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// MATCH MY AMAZON (Seb, 2026-12-18: "Build the match my Amazon page and see
// what it does"). Every TRYBE brand in the creator's own Amazon videos
// (lib/amazon-trybe-match), read from what MVP already keeps: the videos and
// their products (amazon_videos, amazon_video_products, loaded on Earnings),
// Amazon's product data (epc_catalog, epc_products) and the Creator
// Connections catalog. MVP reads no Amazon page for it. Read only: no AI,
// nothing written.
//
//   GET   the library as MVP holds it, the matches with their products and
//         videos, the brands' TRYBE details, and the storefront brands on
//         TRYBE that no video shows
//
// Labs (labs-preview amazon_match) while loading Amazon videos is Labs too.

import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAuthAndOwner } from '@/lib/agency-auth'
import { canUsePreview } from '@/lib/labs-preview'
import { getWorkedWithBrands } from '@/lib/creator-brands'
import { amazonVideoPage } from '@/lib/brand-content'
import { brandIndex, matchAmazonVideos, asinsOf, type AmazonVideoRow, type TrybeBrandRow } from '@/lib/amazon-trybe-match'
import { isAmazonMatch } from '@/lib/amazon-match-words'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

/** Rows past 1,000, read a page at a time (one read stops at 1,000). */
async function allRows<T>(make: () => any, max: number): Promise<{ rows: T[]; error: string | null }> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const rows: T[] = []
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await make().range(from, Math.min(max, from + 1000) - 1)
    if (error) return { rows, error: String(error.message || error) }
    rows.push(...((data || []) as T[]))
    if (!data || data.length < 1000) break
  }
  return { rows, error: null }
}

/** Run the reads `size` at a time. */
async function inGroups<T>(items: T[], size: number, run: (x: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(run))
}
const chunks = <T,>(xs: T[], n: number): T[][] => { const out: T[][] = []; for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n)); return out }

export async function GET() {
  const supabase = await createServerClient()
  const auth = await getAuthAndOwner(supabase)
  if ('error' in auth && auth.error) return auth.error
  const { user, ownerId } = auth as { user: { id: string }; ownerId: string }
  const admin = createAdminClient() as Db
  const { data: me } = await admin.from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
  if (!canUsePreview('amazon_match', me?.tier)) return NextResponse.json({ error: 'Match my Amazon is in Labs and not open on your plan yet.' }, { status: 403 })

  const started = Date.now()
  const deadline = started + 45_000
  const notes: string[] = []

  // 1. The videos, and which of them MVP has read the products of.
  const vids = await allRows<{ aci: string; description: string | null; state: string | null; media_url: string | null; views: number | null; published_at: string | null; product_count: number | null; products_synced_at: string | null; synced_at: string | null }>(
    () => admin.from('amazon_videos').select('aci, description, state, media_url, views, published_at, product_count, products_synced_at, synced_at').eq('user_id', ownerId).order('aci'), 20_000)
  if (vids.error) {
    const missing = /amazon_videos/.test(vids.error) && /does not exist|schema cache/.test(vids.error)
    return NextResponse.json({ error: missing ? 'Match my Amazon needs the Amazon video tables (migration 313) in Supabase first.' : `Your Amazon videos could not be read: ${vids.error}` }, { status: 500 })
  }
  const videoRows = vids.rows
  const library = {
    videos: videoRows.length,
    productsRead: videoRows.filter((v) => v.products_synced_at).length,
    // Videos with products MVP has not read yet: their brands cannot match yet.
    productsWaiting: videoRows.filter((v) => !v.products_synced_at && (v.product_count ?? 1) > 0).length,
    lastLoadedAt: videoRows.reduce<string | null>((m, v) => (v.synced_at && (!m || v.synced_at > m) ? v.synced_at : m), null),
    productRows: 0, products: 0,
  }

  // 2. The products in them.
  const prods = await allRows<AmazonVideoRow>(() => admin.from('amazon_video_products').select('aci, asin, title').eq('user_id', ownerId).order('aci').order('asin'), 60_000)
  if (prods.error) notes.push(`The products in your Amazon videos could not all be read: ${prods.error}`)
  const rows = prods.rows
  const asins = asinsOf(rows)
  library.productRows = rows.length
  library.products = asins.length

  // 3. The brands on TRYBE now.
  const brands: TrybeBrandRow[] = []
  let brandsComplete = true
  for (let from = 0; ; from += 1000) {
    if (Date.now() > deadline) { brandsComplete = false; break }
    const { data, error } = await admin.from('trybe_directory').select('brand_id, name').is('left_at', null).order('brand_id').range(from, from + 999)
    if (error) { notes.push(`The brands on TRYBE could not all be read: ${error.message}`); brandsComplete = false; break }
    for (const r of (data || []) as Array<{ brand_id: string; name: string | null }>) if (r.name) brands.push({ id: String(r.brand_id), name: String(r.name) })
    if (!data || data.length < 1000) break
  }
  if (!brandsComplete && !notes.length) notes.push('MVP ran out of time reading the brands on TRYBE, so some brands were not checked. Load the page again.')
  const index = brandIndex(brands)

  // 4. The brand Amazon lists each product under (MVP's copy of Amazon's product data).
  const amazonBrandOf = new Map<string, string>()
  let brandReadFailed = false
  await inGroups(chunks(asins, 300), 4, async (part) => {
    if (Date.now() > deadline) return
    const { data, error } = await admin.from('epc_catalog').select('asin, brand').in('asin', part)
    if (error) { brandReadFailed = true; return }
    for (const r of (data || []) as Array<{ asin: string; brand: string | null }>) if (r.brand && !amazonBrandOf.has(r.asin)) amazonBrandOf.set(r.asin, r.brand)
  })
  await inGroups(chunks(asins.filter((a) => !amazonBrandOf.has(a)), 300), 4, async (part) => {
    if (Date.now() > deadline) return
    const { data, error } = await admin.from('epc_products').select('asin, brand').eq('user_id', ownerId).in('asin', part)
    if (error) { brandReadFailed = true; return }
    for (const r of (data || []) as Array<{ asin: string; brand: string | null }>) if (r.brand && !amazonBrandOf.has(r.asin)) amazonBrandOf.set(r.asin, r.brand)
  })
  if (brandReadFailed) notes.push('The brand Amazon lists some products under could not be read, so those were matched by their names only.')

  // 5. The Creator Connections campaigns listing them.
  const ccBrandsOf = new Map<string, string[]>()
  let ccFailed = false
  const mine = new Set(asins)
  await inGroups(chunks(asins, 100), 5, async (part) => {
    if (Date.now() > deadline) return
    const { data, error } = await admin.from('cc_campaign_catalog').select('brand_name, asins').overlaps('asins', part).limit(2000)
    if (error) { ccFailed = true; return }
    for (const r of (data || []) as Array<{ brand_name: string | null; asins: string[] | null }>) {
      if (!r.brand_name) continue
      for (const a of r.asins || []) {
        if (!mine.has(a)) continue
        const l = ccBrandsOf.get(a) || []
        if (!l.includes(r.brand_name)) l.push(r.brand_name)
        ccBrandsOf.set(a, l)
      }
    }
  })
  if (ccFailed) notes.push('Amazon\u2019s Creator Connections list could not be read just now, so no match says Creator Connections.')
  if (Date.now() > deadline) notes.push('MVP ran out of time reading Amazon\u2019s product data, so some products were matched by their names only. Load the page again.')

  const matches = matchAmazonVideos({ rows, index, amazonBrandOf, ccBrandsOf }).slice(0, 600)

  // 6. The videos the matches point at, with their public Amazon address.
  const byAci = new Map(videoRows.map((v) => [v.aci, v]))
  const videos: Record<string, { aci: string; url: string | null; words: string | null; views: number | null; publishedAt: string | null }> = {}
  for (const m of matches) for (const p of m.products) {
    // Newest video first for each product.
    p.acis.sort((a, b) => String(byAci.get(b)?.published_at || '').localeCompare(String(byAci.get(a)?.published_at || '')))
    for (const aci of p.acis.slice(0, 6)) {
      if (videos[aci]) continue
      const v = byAci.get(aci)
      videos[aci] = { aci, url: amazonVideoPage(aci, v?.media_url ?? null, v?.state ?? null)?.url ?? null, words: v?.description ? v.description.replace(/\s+/g, ' ').trim().slice(0, 140) : null, views: v?.views ?? null, publishedAt: v?.published_at ?? null }
    }
  }

  // 7. The brands' TRYBE details, and where the creator already stands with each.
  const ids = matches.map((m) => m.brandId)
  const details: Record<string, { website: string | null; categories: string[]; requested: string | null }> = {}
  await inGroups(chunks(ids, 200), 3, async (part) => {
    const { data } = await admin.from('trybe_directory').select('brand_id, website, categories').in('brand_id', part)
    for (const r of (data || []) as Array<{ brand_id: string; website: string | null; categories: string[] | null }>) details[r.brand_id] = { website: r.website ?? null, categories: r.categories || [], requested: details[r.brand_id]?.requested ?? null }
  })
  await inGroups(chunks(ids, 200), 3, async (part) => {
    const { data } = await admin.from('trybe_brands').select('brand_id, status').eq('user_id', ownerId).in('brand_id', part)
    for (const r of (data || []) as Array<{ brand_id: string; status: string }>) details[r.brand_id] = { website: details[r.brand_id]?.website ?? null, categories: details[r.brand_id]?.categories ?? [], requested: r.status }
  })

  // 8. Storefront brands on TRYBE that none of the videos shows.
  const matched = new Set(ids)
  const storefront: Array<{ brandId: string; name: string; products: number }> = []
  try {
    for (const [k, w] of Array.from((await getWorkedWithBrands(admin, ownerId)).entries())) {
      if (!(w.amazon > 0) || k.length < 3) continue
      for (const b of index.get(k) || []) if (!matched.has(b.id)) storefront.push({ brandId: b.id, name: b.name, products: w.amazon })
    }
  } catch { notes.push('Your Amazon storefront could not be read just now.') }
  storefront.sort((a, b) => b.products - a.products || a.name.localeCompare(b.name))

  return NextResponse.json({
    ok: true,
    library: { ...library, brandsChecked: brands.length, brandsComplete, amazonBrands: amazonBrandOf.size, ccProducts: ccBrandsOf.size },
    matches, videos, brands: details, storefront: storefront.slice(0, 300),
    counts: { sure: matches.filter((m) => m.sureness === 'sure').length, likely: matches.filter((m) => m.sureness === 'likely').length, maybe: matches.filter((m) => !isAmazonMatch(m)).length },
    notes, tookMs: Date.now() - started,
  })
}
