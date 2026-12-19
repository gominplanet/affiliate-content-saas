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

const why = (e: unknown): string => {
  const m = String((e as { message?: string })?.message || e || '')
  return /abort/i.test(m) ? 'MVP ran out of time' : m
}

/** Rows past 1,000 (one read stops at 1,000): the first page says how many
 *  there are, then the rest are read 4 pages at a time. `make` selects with
 *  count 'exact'. Every read ends when `stop` fires. */
async function allRows<T>(make: () => any, max: number, stop: AbortSignal): Promise<{ rows: T[]; total: number; error: string | null }> { // eslint-disable-line @typescript-eslint/no-explicit-any
  let first
  try { first = await make().range(0, 999).abortSignal(stop) } catch (e) { return { rows: [], total: 0, error: why(e) } }
  if (first.error) return { rows: [], total: 0, error: why(first.error) }
  const rows: T[] = [...((first.data || []) as T[])]
  const total = typeof first.count === 'number' ? first.count : rows.length
  const upTo = Math.min(max, total)
  const starts: number[] = []
  for (let from = 1000; from < upTo; from += 1000) starts.push(from)
  const pages: T[][] = []
  let error: string | null = null
  await inGroups(starts.map((from, i) => ({ from, i })), 4, async ({ from, i }) => {
    try {
      const { data, error: e } = await make().range(from, Math.min(upTo, from + 1000) - 1).abortSignal(stop)
      if (e) { error = error || why(e); return }
      pages[i] = (data || []) as T[]
    } catch (e) { error = error || why(e) }
  })
  for (const p of pages) if (p) rows.push(...p)
  return { rows, total, error }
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

  // THE TIME IT MAY TAKE (Seb, 2026-12-18: the page's request dropped on a
  // library of 8,023 videos). No new batch of reads starts after `deadline`,
  // every read ends when `stop` fires, and the answer goes back well inside
  // the function's 60 seconds, saying what was left unread.
  // The last step (the videos' pages, the brands' details and the
  // storefront) has time of its own: on Seb's first run Creator Connections
  // took 45 of the 46 seconds and the last step was skipped, so every video
  // read as not public.
  const started = Date.now()
  const deadline = started + 28_000
  const stop = AbortSignal.timeout(34_000)
  const late = () => Date.now() > deadline
  const took: Record<string, number> = {}
  const timed = async <T,>(name: string, run: () => Promise<T>): Promise<T> => { const t = Date.now(); try { return await run() } finally { took[name] = Date.now() - t } }
  const notes: string[] = []

  // 1. The videos, the products in them and the brands on TRYBE, read side by side.
  type VideoRow = { aci: string; views: number | null; published_at: string | null; product_count: number | null; products_synced_at: string | null; synced_at: string | null }
  const [vids, prods, dir] = await Promise.all([
    timed('videos', () => allRows<VideoRow>(() => admin.from('amazon_videos').select('aci, views, published_at, product_count, products_synced_at, synced_at', { count: 'exact' }).eq('user_id', ownerId).order('aci'), 20_000, stop)),
    timed('products', () => allRows<AmazonVideoRow>(() => admin.from('amazon_video_products').select('aci, asin, title', { count: 'exact' }).eq('user_id', ownerId).order('aci').order('asin'), 60_000, stop)),
    timed('trybeBrands', () => allRows<{ brand_id: string; name: string | null }>(() => admin.from('trybe_directory').select('brand_id, name', { count: 'exact' }).is('left_at', null).order('brand_id'), 30_000, stop)),
  ])
  if (vids.error && !vids.rows.length) {
    const missing = /amazon_videos/.test(vids.error) && /does not exist|schema cache/.test(vids.error)
    return NextResponse.json({ error: missing ? 'Match my Amazon needs the Amazon video tables (migration 313) in Supabase first.' : `Your Amazon videos could not be read: ${vids.error}` }, { status: 500 })
  }
  if (vids.error) notes.push(`Only ${vids.rows.length.toLocaleString()} of your ${vids.total.toLocaleString()} Amazon videos could be read (${vids.error}).`)
  const videoRows = vids.rows
  const library = {
    videos: Math.max(vids.total, videoRows.length),
    productsRead: videoRows.filter((v) => v.products_synced_at).length,
    // Videos with products MVP has not read yet: their brands cannot match yet.
    productsWaiting: videoRows.filter((v) => !v.products_synced_at && (v.product_count ?? 1) > 0).length,
    lastLoadedAt: videoRows.reduce<string | null>((m, v) => (v.synced_at && (!m || v.synced_at > m) ? v.synced_at : m), null),
    productRows: 0, products: 0,
  }
  if (prods.error) notes.push(`Only ${prods.rows.length.toLocaleString()} of the ${prods.total.toLocaleString()} products in your Amazon videos could be read (${prods.error}), so brands in the rest were not checked. Press Match again.`)
  const rows = prods.rows
  const asins = asinsOf(rows)
  library.productRows = rows.length
  library.products = asins.length

  const brands: TrybeBrandRow[] = []
  for (const r of dir.rows) if (r.name) brands.push({ id: String(r.brand_id), name: String(r.name) })
  const brandsComplete = !dir.error
  if (dir.error) notes.push(`Only ${dir.rows.length.toLocaleString()} of the ${dir.total.toLocaleString()} brands on TRYBE could be read (${dir.error}), so the rest were not checked. Press Match again.`)
  const index = brandIndex(brands)

  // 2. Amazon's brand and name for each product (MVP's copy of Amazon's
  //    product data), and the Creator Connections campaigns listing them, read
  //    side by side.
  const amazonBrandOf = new Map<string, string>()
  const amazonTitleOf = new Map<string, string>()
  const ccBrandsOf = new Map<string, string[]>()
  let brandReadFailed = false
  let brandRanOut = false
  let ccFailed = false
  let ccRanOut = false
  let ccSlow = false
  const mine = new Set(asins)
  const addCc = (asin: string, brand: string | null) => {
    if (!brand || !mine.has(asin)) return
    const l = ccBrandsOf.get(asin) || []
    if (!l.includes(brand)) l.push(brand)
    ccBrandsOf.set(asin, l)
  }
  await Promise.all([
    timed('amazonBrands', async () => {
      await inGroups(chunks(asins, 300), 4, async (part) => {
        if (late()) { brandRanOut = true; return }
        try {
          const { data, error } = await admin.from('epc_catalog').select('asin, brand, title').in('asin', part).abortSignal(stop)
          if (error) { brandReadFailed = true; return }
          for (const r of (data || []) as Array<{ asin: string; brand: string | null; title: string | null }>) {
            if (r.brand && !amazonBrandOf.has(r.asin)) amazonBrandOf.set(r.asin, r.brand)
            if (r.title && !amazonTitleOf.has(r.asin)) amazonTitleOf.set(r.asin, r.title)
          }
        } catch { brandReadFailed = true }
      })
      await inGroups(chunks(asins.filter((a) => !amazonBrandOf.has(a) || !amazonTitleOf.has(a)), 300), 4, async (part) => {
        if (late()) { brandRanOut = true; return }
        try {
          const { data, error } = await admin.from('epc_products').select('asin, brand, title').eq('user_id', ownerId).in('asin', part).abortSignal(stop)
          if (error) { brandReadFailed = true; return }
          for (const r of (data || []) as Array<{ asin: string; brand: string | null; title: string | null }>) {
            if (r.brand && !amazonBrandOf.has(r.asin)) amazonBrandOf.set(r.asin, r.brand)
            if (r.title && !amazonTitleOf.has(r.asin)) amazonTitleOf.set(r.asin, r.title)
          }
        } catch { brandReadFailed = true }
      })
    }),
    // CREATOR CONNECTIONS IN ONE FAST READ: cc_brands_for_asins, the function
    // migration 381 made for Brand Recap, looks each product up on the
    // catalog's index (up to 3 campaigns each) and hands back rows of product,
    // brand and campaign, never a campaign's whole product list. Read by
    // overlapping lists instead, the shared catalog took 45 seconds for 7,265
    // products on Seb's first run and still did not finish.
    timed('creatorConnections', async () => {
      const parts = chunks(asins, 1500)
      let missing = false
      await inGroups(parts, 3, async (part) => {
        if (missing) return
        if (late()) { ccRanOut = true; return }
        try {
          const { data, error } = await admin.rpc('cc_brands_for_asins', { p_asins: part }).abortSignal(stop)
          if (error) {
            if (/cc_brands_for_asins|PGRST202|could not find the function/i.test(`${error.code || ''} ${error.message || ''}`)) missing = true
            else if (/abort/i.test(String(error.message || ''))) ccRanOut = true
            else ccFailed = true
            return
          }
          for (const r of (data || []) as Array<{ asin: string; brand_name: string | null }>) addCc(r.asin, r.brand_name)
        } catch { ccFailed = true }
      })
      if (!missing) return
      // Without migration 381's function: the slow way, for at most 15 seconds.
      ccSlow = true
      const until = Math.min(deadline, Date.now() + 15_000)
      await inGroups(chunks(asins, 100), 6, async (part) => {
        if (Date.now() > until) { ccRanOut = true; return }
        try {
          const { data, error } = await admin.from('cc_campaign_catalog').select('brand_name, asins').overlaps('asins', part).limit(1000).abortSignal(stop)
          if (error) { if (/abort/i.test(String(error.message || ''))) ccRanOut = true; else ccFailed = true; return }
          for (const r of (data || []) as Array<{ brand_name: string | null; asins: string[] | null }>) for (const a of r.asins || []) addCc(a, r.brand_name)
        } catch { ccFailed = true }
      })
    }),
  ])
  if (brandReadFailed) notes.push('The brand Amazon lists some products under could not be read, so those were matched by their names only.')
  if (brandRanOut) notes.push('MVP ran out of time reading the brand Amazon lists some products under, so those were matched by their names only. Press Match again.')
  if (ccSlow) notes.push('Creator Connections is read the slow way until migration 381 is in Supabase, so only part of it was read.')
  if (ccFailed) notes.push('Amazon\u2019s Creator Connections list could not all be read just now, so some matches it would make sure show as likely or are missing.')
  if (ccRanOut && !ccSlow) notes.push('MVP ran out of time reading Creator Connections, so some matches it would make sure show as likely or are missing. Press Match again.')

  // A product the video list gave no name keeps Amazon's own name for it.
  const named = rows.map((r) => (r.title || !amazonTitleOf.has(r.asin) ? r : { ...r, title: amazonTitleOf.get(r.asin) || null }))

  const t = Date.now()
  const matches = matchAmazonVideos({ rows: named, index, amazonBrandOf, ccBrandsOf }).slice(0, 600)
  took.matching = Date.now() - t

  // 3. The videos the matches point at, newest first, 6 a product.
  const byAci = new Map(videoRows.map((v) => [v.aci, v]))
  const showAcis = new Set<string>()
  for (const m of matches) for (const p of m.products) {
    p.acis.sort((a, b) => String(byAci.get(b)?.published_at || '').localeCompare(String(byAci.get(a)?.published_at || '')))
    for (const aci of p.acis.slice(0, 6)) showAcis.add(aci)
  }

  // 4. Those videos' public pages and words, the brands' TRYBE details, where
  //    the creator stands with each, and the storefront, read side by side.
  const videos: Record<string, { aci: string; url: string | null; words: string | null; views: number | null; publishedAt: string | null }> = {}
  const ids = matches.map((m) => m.brandId)
  const details: Record<string, { website: string | null; categories: string[]; requested: string | null }> = {}
  const site: Record<string, { website: string | null; categories: string[] }> = {}
  const status: Record<string, string> = {}
  const storefront: Array<{ brandId: string; name: string; products: number }> = []
  const matched = new Set(ids)
  let videosFailed = false
  let detailsFailed = false
  const last = AbortSignal.timeout(Math.max(8_000, 52_000 - (Date.now() - started)))
  await Promise.all([
    timed('videoPages', () => inGroups(chunks(Array.from(showAcis), 200), 4, async (part) => {
      try {
        const { data, error } = await admin.from('amazon_videos').select('aci, state, media_url, description').eq('user_id', ownerId).in('aci', part).abortSignal(last)
        if (error) { videosFailed = true; return }
        for (const v of (data || []) as Array<{ aci: string; state: string | null; media_url: string | null; description: string | null }>) {
          const row = byAci.get(v.aci)
          videos[v.aci] = { aci: v.aci, url: amazonVideoPage(v.aci, v.media_url, v.state)?.url ?? null, words: v.description ? v.description.replace(/\s+/g, ' ').trim().slice(0, 140) : null, views: row?.views ?? null, publishedAt: row?.published_at ?? null }
        }
      } catch { videosFailed = true }
    })),
    timed('brandDetails', () => inGroups(chunks(ids, 200), 3, async (part) => {
      try {
        const [d, s] = await Promise.all([
          admin.from('trybe_directory').select('brand_id, website, categories').in('brand_id', part).abortSignal(last),
          admin.from('trybe_brands').select('brand_id, status').eq('user_id', ownerId).in('brand_id', part).abortSignal(last),
        ])
        if (d.error || s.error) detailsFailed = true
        for (const r of (d.data || []) as Array<{ brand_id: string; website: string | null; categories: string[] | null }>) site[r.brand_id] = { website: r.website ?? null, categories: r.categories || [] }
        for (const r of (s.data || []) as Array<{ brand_id: string; status: string }>) status[r.brand_id] = r.status
      } catch { detailsFailed = true }
    })),
    timed('storefront', async () => {
      try {
        const worked = await Promise.race([getWorkedWithBrands(admin, ownerId), new Promise<null>((r) => setTimeout(() => r(null), 8_000))])
        if (!worked) { notes.push('Your Amazon storefront took too long to read just now.'); return }
        for (const [k, w] of Array.from(worked.entries())) {
          if (!(w.amazon > 0) || k.length < 3) continue
          for (const b of index.get(k) || []) if (!matched.has(b.id)) storefront.push({ brandId: b.id, name: b.name, products: w.amazon })
        }
      } catch { notes.push('Your Amazon storefront could not be read just now.') }
    }),
  ])
  for (const id of ids) details[id] = { website: site[id]?.website ?? null, categories: site[id]?.categories ?? [], requested: status[id] ?? null }
  if (videosFailed) notes.push('Some of your videos\u2019 Amazon pages could not be read just now, so they show as not read. Press Match again.')
  if (detailsFailed) notes.push('Some brands\u2019 TRYBE details, or whether you already asked them, could not be read just now.')
  storefront.sort((a, b) => b.products - a.products || a.name.localeCompare(b.name))

  return NextResponse.json({
    ok: true,
    library: { ...library, brandsChecked: brands.length, brandsComplete, amazonBrands: amazonBrandOf.size, ccProducts: ccBrandsOf.size },
    matches, videos, brands: details, storefront: storefront.slice(0, 300),
    counts: { sure: matches.filter((m) => m.sureness === 'sure').length, likely: matches.filter((m) => m.sureness === 'likely').length, maybe: matches.filter((m) => !isAmazonMatch(m)).length },
    notes, tookMs: Date.now() - started, took,
  })
}
