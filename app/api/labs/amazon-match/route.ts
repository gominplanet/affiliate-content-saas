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
// Open to Pro, TRYBE MVP Plus and TRYBE MVP Free since 2026-12-19 (labs-preview amazon_match, TRYBE_FREE_ALSO).

import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAuthAndOwner } from '@/lib/agency-auth'
import { canUseTrybePreview } from '@/lib/labs-preview'
import { getWorkedWithBrands } from '@/lib/creator-brands'
import { amazonVideoPage } from '@/lib/brand-content'
import { brandIndex, matchAmazonVideos, asinsOf, titleStarts, type AmazonVideoRow, type TrybeBrandRow } from '@/lib/amazon-trybe-match'
import { brandKey } from '@/lib/brand-normalize'
import { isAmazonMatch } from '@/lib/amazon-match-words'
import { brandFactsOf, FACT_COLS, FACT_COLS_BASE, type AmazonBrandFacts } from '@/lib/amazon-match-facts'
import { amazonAskText, productWords, AMAZON_ASK_MAX, AMAZON_ASK_MAX_VIDEOS } from '@/lib/amazon-request'
import { amazonPickedVideos, type PickRefusal } from '@/lib/amazon-filmed'
import { termsHits, termsHit, quoteHits } from '@/lib/trybe-outreach'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

/** Creator Connections answers kept this long before a product is read again. */
const CC_KEEP_DAYS = 30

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
  if (!canUseTrybePreview('amazon_match', me?.tier)) return NextResponse.json({ error: 'Match my Amazon is part of TRYBE. Open TRYBE MVP Free (free, no card) to use it.' }, { status: 403 })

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
  //    product data), and what MVP already read from Creator Connections, side
  //    by side.
  const amazonBrandOf = new Map<string, string>()
  const amazonTitleOf = new Map<string, string>()
  const ccBrandsOf = new Map<string, string[]>()
  let brandReadFailed = false
  let brandRanOut = false
  let ccFailed = false
  let noKeep = false
  const ccRead = new Set<string>()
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
    // What MVP already read from Creator Connections (cc_asin_brands,
    // migration 499), read again after 30 days.
    timed('ccKept', async () => {
      const fresh = new Date(Date.now() - CC_KEEP_DAYS * 86_400_000).toISOString()
      await inGroups(chunks(asins, 500), 4, async (part) => {
        if (noKeep) return
        try {
          const { data, error } = await admin.from('cc_asin_brands').select('asin, brands').in('asin', part).gte('checked_at', fresh).abortSignal(stop)
          if (error) { if (/cc_asin_brands|PGRST205|does not exist|schema cache/i.test(`${error.code || ''} ${error.message || ''}`)) noKeep = true; else ccFailed = true; return }
          for (const r of (data || []) as Array<{ asin: string; brands: string[] | null }>) { ccRead.add(r.asin); for (const b of r.brands || []) addCc(r.asin, b) }
        } catch { ccFailed = true }
      })
    }),
  ])
  if (brandReadFailed) notes.push('The brand Amazon lists some products under could not be read, so those were matched by their names only.')
  if (brandRanOut) notes.push('MVP ran out of time reading the brand Amazon lists some products under, so those were matched by their names only. Press Match again.')

  // A product the video list gave no name keeps Amazon's own name for it.
  const named = rows.map((r) => (r.title || !amazonTitleOf.has(r.asin) ? r : { ...r, title: amazonTitleOf.get(r.asin) || null }))

  // 3. CREATOR CONNECTIONS, A PART AT A TIME, KEPT AS IT COMES. The catalog
  //    holds about 800,000 campaigns and cc_brands_for_asins (migration 381)
  //    looks products up one at a time on its index, so 7,265 products do not
  //    fit in one page load (Seb, 2026-12-19: the SQL editor gave up too).
  //    The products not read yet go in 100 at a time, most useful first, until
  //    the time is up; each part is kept (migration 499), so the next Match
  //    reads on from there and the page carries on by itself.
  //    Most useful first: a name that starts with a TRYBE brand Amazon has not
  //    confirmed (Creator Connections can make it sure), then a product with no
  //    brand from Amazon, then one under a brand not on TRYBE, last one Amazon
  //    already ties to a TRYBE brand (sure already).
  const keys = new Set(index.keys())
  const startsOf = new Map<string, string[]>()
  for (const r of named) if (!startsOf.has(r.asin)) startsOf.set(r.asin, titleStarts(r.title))
  const usefulness = (a: string): number => {
    const ab = amazonBrandOf.get(a)
    const k = ab ? brandKey(ab) : ''
    if (k && keys.has(k)) return 3
    if ((startsOf.get(a) || []).some((x) => keys.has(x))) return 0
    return ab ? 2 : 1
  }
  const todo = asins.filter((a) => !ccRead.has(a)).sort((a, b) => usefulness(a) - usefulness(b))
  let missingFn = false
  await timed('creatorConnections', () => inGroups(chunks(todo, 100), 5, async (part) => {
    if (missingFn || late()) return
    try {
      const { data, error } = await admin.rpc('cc_brands_for_asins', { p_asins: part }).abortSignal(stop)
      if (error) {
        if (/cc_brands_for_asins|PGRST202|could not find the function/i.test(`${error.code || ''} ${error.message || ''}`)) missingFn = true
        else if (!/abort/i.test(String(error.message || ''))) ccFailed = true
        return
      }
      const got = new Map<string, string[]>()
      for (const r of (data || []) as Array<{ asin: string; brand_name: string | null }>) {
        addCc(r.asin, r.brand_name)
        if (r.brand_name) { const l = got.get(r.asin) || []; if (!l.includes(r.brand_name)) l.push(r.brand_name); got.set(r.asin, l) }
      }
      for (const a of part) ccRead.add(a)
      if (!noKeep) {
        const at = new Date().toISOString()
        const { error: keepErr } = await admin.from('cc_asin_brands').upsert(part.map((a) => ({ asin: a, brands: got.get(a) || [], checked_at: at })), { onConflict: 'asin' }).abortSignal(stop)
        if (keepErr && /cc_asin_brands|PGRST205|does not exist|schema cache/i.test(`${keepErr.code || ''} ${keepErr.message || ''}`)) noKeep = true
      }
    } catch { /* cut off by the time limit: read again next time */ }
  }))
  const ccLeft = asins.filter((a) => !ccRead.has(a)).length
  if (missingFn) notes.push('Creator Connections cannot be read until migration 381 is in Supabase, so no match says Creator Connections.')
  if (ccFailed) notes.push('Amazon\u2019s Creator Connections list could not all be read just now, so some matches it would make sure show as likely or are missing.')
  // Said only when it cost something: products left unread this time.
  if (noKeep && ccLeft > 0) notes.push(`MVP ran out of time with ${ccLeft.toLocaleString()} products not looked up in Creator Connections, and cannot keep what it read until migration 499 is in Supabase, so each Match starts that read over.`)

  const t = Date.now()
  const matches = matchAmazonVideos({ rows: named, index, amazonBrandOf, ccBrandsOf }).slice(0, 600)
  took.matching = Date.now() - t

  // 4. The videos the matches point at, newest first, 6 a product.
  const byAci = new Map(videoRows.map((v) => [v.aci, v]))
  const showAcis = new Set<string>()
  for (const m of matches) for (const p of m.products) {
    p.acis.sort((a, b) => String(byAci.get(b)?.published_at || '').localeCompare(String(byAci.get(a)?.published_at || '')))
    for (const aci of p.acis.slice(0, 6)) showAcis.add(aci)
  }

  // 5. Those videos' public pages and words, the brands' TRYBE details, where
  //    the creator stands with each, and the storefront, read side by side.
  const videos: Record<string, { aci: string; url: string | null; words: string | null; views: number | null; publishedAt: string | null }> = {}
  const ids = matches.map((m) => m.brandId)
  const details: Record<string, { website: string | null; categories: string[]; requested: string | null; facts: AmazonBrandFacts | null }> = {}
  const facts: Record<string, AmazonBrandFacts> = {}
  let factsFailed = false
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
    // WHAT EACH BRAND IS ON TRYBE (lib/amazon-match-facts): its pay terms,
    // creators, payouts, Meta ads, Top 100 and rating, as Find brands shows.
    timed('brandFacts', () => inGroups(chunks(ids, 150), 3, async (part) => {
      try {
        let f = await admin.from('trybe_directory').select(FACT_COLS).in('brand_id', part).abortSignal(last)
        if (f.error && /does not exist|schema cache/i.test(f.error.message || '')) f = await admin.from('trybe_directory').select(FACT_COLS_BASE).in('brand_id', part).abortSignal(last)
        if (f.error) { factsFailed = true; return }
        const now = Date.now()
        for (const r of (f.data || []) as unknown as Array<Record<string, any>>) facts[String(r.brand_id)] = brandFactsOf(r, now) // eslint-disable-line @typescript-eslint/no-explicit-any
      } catch { factsFailed = true }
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
  for (const id of ids) details[id] = { website: site[id]?.website ?? null, categories: site[id]?.categories ?? [], requested: status[id] ?? null, facts: facts[id] ?? null }
  // THE AMAZON REQUEST (migration 500, lib/amazon-request): the member's own
  // words, and whether MVP can keep them yet.
  const ask = await (async () => {
    try {
      const { data, error } = await admin.from('trybe_outreach_settings').select('*').eq('user_id', ownerId).maybeSingle().abortSignal(last)
      if (error || !data) return { message: null, kept: null as boolean | null }
      return { message: typeof data.amazon_message === 'string' && data.amazon_message.trim() ? data.amazon_message as string : null, kept: Object.prototype.hasOwnProperty.call(data, 'amazon_message') }
    } catch { return { message: null, kept: null as boolean | null } }
  })()
  if (factsFailed) notes.push('Some brands’ TRYBE facts (pay, creators, payouts, ads) could not be read just now, so those cards show none. Press Match again.')
  if (videosFailed) notes.push('Some of your videos\u2019 Amazon pages could not be read just now, so they show as not read. Press Match again.')
  if (detailsFailed) notes.push('Some brands\u2019 TRYBE details, or whether you already asked them, could not be read just now.')
  storefront.sort((a, b) => b.products - a.products || a.name.localeCompare(b.name))

  return NextResponse.json({
    ok: true,
    library: { ...library, brandsChecked: brands.length, brandsComplete, amazonBrands: amazonBrandOf.size, ccProducts: ccBrandsOf.size, ccRead: library.products - ccLeft, ccLeft, ccKept: !noKeep && !missingFn },
    matches, videos, brands: details, storefront: storefront.slice(0, 300), ask,
    counts: { sure: matches.filter((m) => m.sureness === 'sure').length, likely: matches.filter((m) => m.sureness === 'likely').length, maybe: matches.filter((m) => !isAmazonMatch(m)).length },
    notes, tookMs: Date.now() - started, took,
  })
}

// THE AMAZON REQUEST (Seb, 2026-12-19): keep the member's words, and write
// the request for brands they filmed for Amazon. The member's own message, no
// AI, the same way TRYBE MVP Free writes from the core message.
//   save_message  { message }                         kept in migration 500's column
//   draft         { brandIds, message, videos: { [brandId]: aci[] } }
// A video is linked only when it is one of the member's own public Amazon
// videos of a product Amazon ties to that brand (lib/amazon-filmed
// amazonTiedVideos), whatever the page sends; none ticked is the most watched.
export async function POST(req: Request) {
  const supabase = await createServerClient()
  const auth = await getAuthAndOwner(supabase)
  if ('error' in auth && auth.error) return auth.error
  const { user, ownerId } = auth as { user: { id: string }; ownerId: string }
  const admin = createAdminClient() as Db
  const { data: me } = await admin.from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
  if (!canUseTrybePreview('amazon_match', me?.tier)) return NextResponse.json({ error: 'Match my Amazon is part of TRYBE. Open TRYBE MVP Free (free, no card) to use it.' }, { status: 403 })
  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  const message = String(body.message ?? '').replace(/\r\n/g, '\n').slice(0, AMAZON_ASK_MAX).trim()
  // NEVER RATES (house rule): the message is refused before anything is kept
  // or written, naming the words.
  const hits = termsHits(message)
  if (hits.length) return NextResponse.json({ error: `Your Amazon message says ${quoteHits(hits)}, which reads as talk about pay or rates. TRYBE brands set the pay, so nothing was ${body.action === 'save_message' ? 'saved' : 'written'}. Take ${hits.length === 1 ? 'that part' : 'those parts'} out and try again.` }, { status: 400 })

  if (body.action === 'save_message') {
    const { error } = await admin.from('trybe_outreach_settings').upsert({ user_id: ownerId, amazon_message: message || null, updated_at: new Date().toISOString() })
    if (error) {
      const missing = /amazon_message|does not exist|schema cache/i.test(error.message || '')
      return NextResponse.json({ error: missing ? 'MVP cannot keep your Amazon message until migration 500 is in Supabase. Requests still use the words in the box.' : `Your Amazon message was not saved: ${error.message}`, missing }, { status: missing ? 409 : 500 })
    }
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'draft') {
    if (!message) return NextResponse.json({ error: 'Write your Amazon message first.' }, { status: 400 })
    const ids = (Array.isArray(body.brandIds) ? body.brandIds : []).map(String).slice(0, 4)
    if (!ids.length) return NextResponse.json({ ok: true, results: [] })
    const picks = (body.videos && typeof body.videos === 'object' ? body.videos : {}) as Record<string, unknown>
    const { data: settings } = await admin.from('trybe_outreach_settings').select('core_message').eq('user_id', ownerId).maybeSingle()
    const core = String(settings?.core_message || '')
    const { data: trows } = await admin.from('trybe_brands').select('brand_id, name, status').eq('user_id', ownerId).in('brand_id', ids)
    const rows = (trows || []) as Array<{ brand_id: string; name: string | null; status: string }>
    const want: Record<string, string[]> = {}
    for (const r of rows) want[r.brand_id] = Array.isArray(picks[r.brand_id]) ? (picks[r.brand_id] as unknown[]).map(String).slice(0, AMAZON_ASK_MAX_VIDEOS) : []
    const checked = await amazonPickedVideos(admin, ownerId, rows.map((r) => ({ id: r.brand_id, name: String(r.name || '') })), want)
    // Why nothing was linked, in words (lib/amazon-filmed PickRefusal).
    const WHY: Record<PickRefusal, (n: string) => string> = {
      none_ticked: (n) => `No video was ticked for ${n}, so the Amazon message was not written. Tick one on its card.`,
      not_yours: (n) => `The videos ticked for ${n} are not among your Amazon videos in MVP, so the Amazon message was not written. Press Match again.`,
      not_public: (n) => `Amazon does not show the videos ticked for ${n} publicly, so there was nothing to link and the Amazon message was not written.`,
      not_tied: (n) => `Amazon does not tie the products in the videos ticked to ${n} (by its Creator Connections campaign or the brand it lists them under), so the Amazon message was not written. Request partnership with your usual message instead.`,
      everyday_only: (n) => `Amazon ties the videos ticked to ${n} only by a brand name that is also an everyday word, so MVP is not sure they are this brand\u2019s and the Amazon message was not written. Tick a video of a product in its Creator Connections campaign, or use your usual message.`,
      not_read: (n) => `MVP could not check the videos ticked for ${n} just now, so the Amazon message was not written. Try again.`,
    }
    const results: Array<{ brandId: string; ok: boolean; error?: string; videos?: number }> = []
    for (const r of rows) {
      if (r.status === 'sent' || r.status === 'sending' || r.status === 'already') { results.push({ brandId: r.brand_id, ok: false, error: 'Already requested.' }); continue }
      if (r.status === 'removed' || r.status === 'skipped') { results.push({ brandId: r.brand_id, ok: false, error: 'You took this brand off your list.' }); continue }
      // NEVER A GUESS IN A MEMBER'S MESSAGE: only ticked videos Amazon ties to the brand, and public.
      const got = checked.get(r.brand_id) ?? 'not_read'
      if (typeof got === 'string') { results.push({ brandId: r.brand_id, ok: false, error: WHY[got](r.name || 'this brand') }); continue }
      const chosen = got.slice(0, AMAZON_ASK_MAX_VIDEOS)
      const text = amazonAskText({ message, brand: String(r.name || ''), core, videos: chosen })
      // The brand's own name and its products' names are never pay talk ("Rush Charge").
      const hit = termsHit(text, { names: [r.name, ...chosen.map((v) => v.product), ...chosen.map((v) => productWords(v.product, String(r.name || '')))] })
      if (hit) { results.push({ brandId: r.brand_id, ok: false, error: `The message for ${r.name || 'this brand'} says \u201c${hit}\u201d, which reads as talk about pay or rates, so it was not written.` }); continue }
      const at = new Date().toISOString()
      const { data: saved, error } = await admin.from('trybe_brands').update({ draft: text, drafted_at: at, status: 'drafted', error: null, updated_at: at })
        .eq('user_id', ownerId).eq('brand_id', r.brand_id).in('status', ['new', 'drafted', 'failed', 'not_fit']).select('brand_id')
      if (error) results.push({ brandId: r.brand_id, ok: false, error: `The message was not saved: ${error.message}` })
      else if (!(saved || []).length) results.push({ brandId: r.brand_id, ok: false, error: 'This brand was sent or changed just now, so the message was not saved.' })
      else results.push({ brandId: r.brand_id, ok: true, videos: chosen.length })
    }
    const got = new Set(rows.map((r) => r.brand_id))
    for (const id of ids) if (!got.has(id)) results.push({ brandId: id, ok: false, error: 'That brand is not on your list, so it was not written. Load the page again and pick it again.' })
    return NextResponse.json({ ok: true, results })
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
}
