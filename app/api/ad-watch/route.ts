// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// AD WATCH (lib/ad-watch; Seb, 2026-12-14): every Meta ad that runs one of
// the member's TRYBE videos. SCOUT reads Meta's public Ad Library in the
// member's own browser, brand by brand, when they press Scan; this keeps what
// it read, per member, and answers the Ads view and its .xlsx export.
//
//   GET                       the view
//   GET ?export=xlsx          the spreadsheet
//   POST { action: 'settings', metaNames }
//   POST { action: 'brand', brandKey, name, paysOnSpend?, notConnected?, addPage?, removePage? }
//   POST { action: 'videos', videos, lists? }  the member's Trybe video IDs, read from TRYBE by SCOUT,
//                                              and per brand how many TRYBE listed and whether the list was whole
//   POST { action: 'targets', brands }         which brands to read now, and their Meta pages
//   POST { action: 'ingest', ... }             one brand's scan
//
// A brand is read at most once a day. Other creators' ads are only counted.

import { NextResponse } from 'next/server'
import { gunzipSync } from 'zlib'
import { createHash } from 'crypto'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAuthAndOwner } from '@/lib/agency-auth'
import { canUseTrybePreview } from '@/lib/labs-preview'
import { buildXlsx } from '@/lib/xlsx-lite'
import {
  AD_WATCH_GAP_MS, LINK_RULE_MEMBERS, adWatchView, adWatchSheets, brandKeyOf, classifyScan, cleanCard, cutBrandsOf, linkRuleProven, normName, pageFoundLine, pageFromAds, pageIdOf, pageNameIsBrand, scanComplete, scanLine, stoppedOf,
  type AdCardIn, type AdKind, type AdRow, type BrandRow, type FoundBy, type MyVideo, type PageFound,
} from '@/lib/ad-watch'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

type Db = ReturnType<typeof createAdminClient>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const anyDb = (db: Db) => db as any

const NOT_SET_UP = 'Ad Watch needs a database update first: run migration 493 (ad_watch) in Supabase.'
const missingTable = (e: { message?: string; code?: string } | null | undefined) => !!e && (e.code === '42P01' || (/ad_watch_/.test(String(e.message || '')) && /does not exist|schema cache/i.test(String(e.message || ''))))

async function who() {
  const supabase = await createServerClient()
  const auth = await getAuthAndOwner(supabase)
  if ('error' in auth) return { error: auth.error }
  const db = createAdminClient()
  const { data } = await (createAdminClient() as any).from('integrations').select('tier').eq('user_id', auth.ownerId).maybeSingle()
  const tier = String(data?.tier || 'free')
  if (!canUseTrybePreview('ad_watch', tier)) return { error: NextResponse.json({ error: 'Ad Watch is not open on your plan yet.' }, { status: 403 }) }
  return { ownerId: auth.ownerId as string, db }
}

/** Every row of a member's table, a thousand at a time (the server stops each read at 1,000). */
async function allRows<T>(db: Db, table: string, cols: string, userId: string, extra?: (q: unknown) => unknown): Promise<{ rows: T[]; error: { message?: string; code?: string } | null }> {
  const out: T[] = []
  for (let from = 0; from < 50_000; from += 1000) {
    let q = anyDb(db).from(table).select(cols).eq('user_id', userId)
    if (extra) q = extra(q)
    const { data, error } = await q.range(from, from + 999)
    if (error) return { rows: out, error }
    out.push(...((data ?? []) as T[]))
    if (!data || data.length < 1000) break
  }
  return { rows: out, error: null }
}

async function settingsOf(db: Db, userId: string): Promise<{ metaNames: string[]; error: { message?: string; code?: string } | null }> {
  const { data, error } = await anyDb(db).from('ad_watch_settings').select('meta_names').eq('user_id', userId).maybeSingle()
  return { metaNames: Array.isArray(data?.meta_names) ? data.meta_names.filter((x: unknown) => typeof x === 'string') : [], error }
}

// ── EACH BRAND'S META PAGE, SHARED ──────────────────────────────────────────
// A brand's own advertiser page is a fact about the brand, kept once for every
// member as `metapage:<brand id>` in trybe_directory_meta (the same row the Top
// 100 and Star brands counts use). Ad Watch reads it and, when a scan finds a
// page no one had, adds it. A known page is never replaced.

/** The Meta pages MVP knows for these brands, by Trybe brand id. */
async function sharedPagesOf(db: Db, brandIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  for (let i = 0; i < brandIds.length; i += 200) {
    const { data } = await anyDb(db).from('trybe_directory_meta').select('key, value').in('key', brandIds.slice(i, i + 200).map((id) => `metapage:${id}`))
    for (const r of (data ?? []) as Array<{ key: string; value: { id?: string | null } | null }>) if (r.value?.id && /^\d{5,30}$/.test(r.value.id)) out.set(r.key.slice('metapage:'.length), r.value.id)
  }
  return out
}

/** Keep a brand's page for every member, unless one is known already. */
async function sharePage(db: Db, brandId: string, page: { id: string; name: string | null }): Promise<boolean> {
  try {
    const key = `metapage:${brandId}`
    const { data } = await anyDb(db).from('trybe_directory_meta').select('value').eq('key', key).maybeSingle()
    if (data?.value?.id) return false
    const { error } = await anyDb(db).from('trybe_directory_meta').upsert({ key, value: { id: page.id, name: page.name, why: null }, updated_at: new Date().toISOString() })
    return !error
  } catch { return false }
}

// ── HOW TRYBE MAKES A VIDEO'S LINK, PROVEN ONCE FOR EVERY MEMBER ───────────
// An ad with a member's name whose Trybe ID is the first 8 characters of one
// of their TRYBE video ids proves how TRYBE makes every video's link. Each
// member whose ads prove it is kept as `adwatch:link-proof:<hash>` in
// trybe_directory_meta: a one-way hash of the account, the rule and a date,
// nothing else (no names, no IDs, no counts). The rule holds for everyone
// once two members' ads have proven it, so no one account can set it alone.

const proofKey = (userId: string) => `adwatch:link-proof:${createHash('sha256').update(`ad-watch-link-rule:${userId}`).digest('hex').slice(0, 24)}`

/** How many members' ads have proven the rule (stops counting past what the rule needs). */
async function linkProofs(db: Db): Promise<number> {
  try {
    const { data, error } = await anyDb(db).from('trybe_directory_meta').select('key').like('key', 'adwatch:link-proof:%').limit(LINK_RULE_MEMBERS + 1)
    return error || !Array.isArray(data) ? 0 : data.length
  } catch { return 0 }
}

async function keepLinkProof(db: Db, userId: string): Promise<void> {
  try {
    await anyDb(db).from('trybe_directory_meta').upsert({ key: proofKey(userId), value: { rule: 'id-start', proven: true }, updated_at: new Date().toISOString() }, { onConflict: 'key', ignoreDuplicates: true })
  } catch { /* the member's own view is proven either way */ }
}

/** The brand's website from its Trybe listing: the shared directory first,
 *  then the member's own copy. */
async function siteOf(db: Db, brandId: string, userId: string): Promise<string | null> {
  try {
    const { data } = await anyDb(db).from('trybe_directory').select('website').eq('brand_id', brandId).maybeSingle()
    if (typeof data?.website === 'string' && data.website) return data.website
    const { data: mine } = await anyDb(db).from('trybe_brands').select('website').eq('user_id', userId).eq('brand_id', brandId).maybeSingle()
    return typeof mine?.website === 'string' && mine.website ? mine.website : null
  } catch { return null }
}

type VideoDb = { trybe_id: string; id_from: string; submission_id: string | null; brand_id: string | null; brand_name: string | null; product: string | null; thumbnail: string | null }
const toVideo = (v: VideoDb): MyVideo => ({ trybeId: v.trybe_id, from: (v.id_from === 'link' || v.id_from === 'short-id' || v.id_from === 'ad' || v.id_from === 'picture' ? v.id_from : 'id-start'), submissionId: v.submission_id || '', brandId: v.brand_id, brandName: v.brand_name, product: v.product, thumbnail: v.thumbnail })

type BrandDb = { brand_key: string; brand_id: string | null; name: string; page_ids: string[] | null; last_scanned_at: string | null; prev_scanned_at: string | null; ads_read: number | null; ads_expected: number | null; complete: boolean | null; incomplete_why: string | null; creator_ads: number | null; creator_ads_with_id: number | null; pays_on_spend: boolean | null; not_connected: boolean | null; other_advertisers: unknown; videos_listed?: number | null; videos_complete?: boolean | null }
const toBrand = (b: BrandDb): BrandRow => ({
  brandKey: b.brand_key, brandId: b.brand_id, name: b.name, pageIds: Array.isArray(b.page_ids) ? b.page_ids : [],
  lastScannedAt: b.last_scanned_at, prevScannedAt: b.prev_scanned_at, read: b.ads_read ?? 0, expected: b.ads_expected,
  complete: !!b.complete, incompleteWhy: b.incomplete_why, creatorAds: b.creator_ads ?? 0, creatorAdsWithId: b.creator_ads_with_id ?? 0,
  paysOnSpend: !!b.pays_on_spend, notConnected: !!b.not_connected,
  otherAdvertisers: Array.isArray(b.other_advertisers) ? (b.other_advertisers as BrandRow['otherAdvertisers']).slice(0, 8) : [],
  videosListed: b.videos_listed ?? null, videosComplete: b.videos_complete ?? null,
})

type AdDb = { library_id: string; brand_key: string; meta_page_id: string | null; header: string | null; kind: string; started_on: string | null; first_seen_at: string; last_seen_at: string; stopped_on: string | null; landing_url: string | null; landing_domain: string | null; trybe_video_id: string | null; ad_text: string | null; cta: string | null; media_url: string | null; found_by: string | null; grouped: number | null }
const AD_COLS = 'library_id, brand_key, meta_page_id, header, kind, started_on, first_seen_at, last_seen_at, stopped_on, landing_url, landing_domain, trybe_video_id, ad_text, cta, media_url, found_by, grouped'
const toAd = (a: AdDb, names: Map<string, string>): AdRow => ({
  libraryId: String(a.library_id), brandKey: a.brand_key, brandName: names.get(a.brand_key) ?? a.brand_key.replace(/^[tn]:/, ''),
  pageId: a.meta_page_id, header: a.header, kind: (['partnership-mine', 'partnership-other', 'brand-only'].includes(a.kind) ? a.kind : 'brand-only') as AdKind,
  startedOn: a.started_on, firstSeenAt: a.first_seen_at, lastSeenAt: a.last_seen_at, stoppedOn: a.stopped_on,
  landingUrl: a.landing_url, landingDomain: a.landing_domain, trybeVideoId: a.trybe_video_id, adText: a.ad_text, cta: a.cta,
  mediaUrl: a.media_url, foundBy: (a.found_by === 'search' || a.found_by === 'both' ? a.found_by : 'page') as FoundBy, grouped: a.grouped,
})

const BRAND_COLS = 'brand_key, brand_id, name, page_ids, last_scanned_at, prev_scanned_at, ads_read, ads_expected, complete, incomplete_why, creator_ads, creator_ads_with_id, pays_on_spend, not_connected, other_advertisers'
/** Migration 495's columns are missing (the brand lists are then not kept). */
const missingListCols = (e: { message?: string; code?: string } | null | undefined) => !!e && (e.code === '42703' || e.code === 'PGRST204' || /videos_(listed|complete|read_at)/.test(String(e.message || '')))

/** The member's brands, with whether each TRYBE list was whole when migration 495 is run. */
async function brandsOf(db: Db, userId: string) {
  const r = await allRows<BrandDb>(db, 'ad_watch_brands', `${BRAND_COLS}, videos_listed, videos_complete`, userId)
  if (missingListCols(r.error)) return allRows<BrandDb>(db, 'ad_watch_brands', BRAND_COLS, userId)
  return r
}

async function loadAll(db: Db, userId: string) {
  const [s, b, a, v] = await Promise.all([
    settingsOf(db, userId),
    brandsOf(db, userId),
    allRows<AdDb>(db, 'ad_watch_ads', AD_COLS, userId),
    allRows<VideoDb>(db, 'ad_watch_videos', 'trybe_id, id_from, submission_id, brand_id, brand_name, product, thumbnail', userId),
  ])
  const error = s.error || b.error || a.error || v.error
  const brands = b.rows.map(toBrand)
  const names = new Map(brands.map((x) => [x.brandKey, x.name]))
  return { error, metaNames: s.metaNames, brands, ads: a.rows.map((x) => toAd(x, names)), videos: v.rows.map(toVideo) }
}

export async function GET(request: Request) {
  const w = await who()
  if ('error' in w) return w.error
  const { db, ownerId } = w
  const all = await loadAll(db, ownerId)
  if (all.error) return NextResponse.json({ error: missingTable(all.error) ? NOT_SET_UP : `Could not read Ad Watch: ${all.error.message}` }, { status: missingTable(all.error) ? 503 : 500 })
  // Brands whose TRYBE list may leave videos out, and whether ads or TRYBE's
  // own pages have proven how TRYBE makes each video's link (for this member,
  // or for two others).
  const view = adWatchView(all.ads, all.brands, all.videos, { memberNames: all.metaNames, cutBrands: cutBrandsOf(all.videos, all.brands), ruleProven: linkRuleProven(await linkProofs(db)) })
  if (view.idCheck.provenBy === 'yours' || view.idCheck.provenBy === 'page' || view.idCheck.provenBy === 'picture') await keepLinkProof(db, ownerId)
  const shared = await sharedPagesOf(db, all.brands.map((b) => b.brandId).filter((x): x is string => !!x))
  const last = all.brands.map((b) => b.lastScannedAt).filter((x): x is string => !!x).sort().pop() ?? null

  if (new URL(request.url).searchParams.get('export') === 'xlsx') {
    const bytes = await buildXlsx(adWatchSheets(view, { memberNames: all.metaNames, scannedOn: last ? last.slice(0, 10) : null }))
    const stamp = new Date().toISOString().slice(0, 10)
    return new Response(Buffer.from(bytes), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="ad-watch-${stamp}.xlsx"`,
        'Cache-Control': 'no-store',
      },
    })
  }

  return NextResponse.json({
    ok: true, metaNames: all.metaNames, lastScannedAt: last, view,
    brands: all.brands.map((b) => ({ brandKey: b.brandKey, brandId: b.brandId, name: b.name, pageIds: b.pageIds,
      foundPageId: b.brandId && shared.get(b.brandId) && !b.pageIds.includes(shared.get(b.brandId)!) ? shared.get(b.brandId)! : null, lastScannedAt: b.lastScannedAt, paysOnSpend: b.paysOnSpend, notConnected: b.notConnected, read: b.read, expected: b.expected, complete: b.complete })),
    videos: all.videos.length,
  })
}

const cleanName = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 120) : '')

/** The body, gzipped by the page when it is a big scan (Kings Loot's 2,398
 *  cards did not reach MVP whole). Never more than 40 MB once opened. */
async function readBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const text = request.headers.get('x-body-encoding') === 'gzip'
      ? gunzipSync(Buffer.from(await request.arrayBuffer()), { maxOutputLength: 40 * 1024 * 1024 }).toString('utf8')
      : await request.text()
    const v = JSON.parse(text)
    return v && typeof v === 'object' ? v as Record<string, unknown> : {}
  } catch { return {} }
}

export async function POST(request: Request) {
  const w = await who()
  if ('error' in w) return w.error
  const { db, ownerId } = w
  const body = await readBody(request)
  const action = String(body.action || '')
  const now = new Date().toISOString()

  if (action === 'settings') {
    const names = (Array.isArray(body.metaNames) ? body.metaNames : []).map(cleanName).filter(Boolean)
    const metaNames = Array.from(new Set(names)).slice(0, 6)
    const { error } = await anyDb(db).from('ad_watch_settings').upsert({ user_id: ownerId, meta_names: metaNames, updated_at: now })
    if (error) return NextResponse.json({ error: missingTable(error) ? NOT_SET_UP : `Could not save your names: ${error.message}` }, { status: missingTable(error) ? 503 : 500 })
    return NextResponse.json({ ok: true, metaNames })
  }

  if (action === 'brand') {
    const brandKey = typeof body.brandKey === 'string' ? body.brandKey.slice(0, 90) : ''
    const name = cleanName(body.name)
    if (!brandKey || !name) return NextResponse.json({ error: 'Which brand?' }, { status: 400 })
    const { data: had, error: readErr } = await anyDb(db).from('ad_watch_brands').select('page_ids').eq('user_id', ownerId).eq('brand_key', brandKey).maybeSingle()
    if (readErr) return NextResponse.json({ error: missingTable(readErr) ? NOT_SET_UP : readErr.message }, { status: missingTable(readErr) ? 503 : 500 })
    let pages: string[] = Array.isArray(had?.page_ids) ? had.page_ids : []
    if (typeof body.addPage === 'string') {
      const id = pageIdOf(body.addPage)
      if (!id) return NextResponse.json({ error: 'Paste the brand’s Ad Library page address (it has view_all_page_id= in it) or its page number.' }, { status: 400 })
      if (!pages.includes(id)) pages = [...pages, id].slice(0, 4)
    }
    if (typeof body.removePage === 'string') pages = pages.filter((p) => p !== body.removePage)
    const row: Record<string, unknown> = { user_id: ownerId, brand_key: brandKey, name, page_ids: pages, updated_at: now }
    if (typeof body.paysOnSpend === 'boolean') row.pays_on_spend = body.paysOnSpend
    if (typeof body.notConnected === 'boolean') row.not_connected = body.notConnected
    const { error } = await anyDb(db).from('ad_watch_brands').upsert(row)
    if (error) return NextResponse.json({ error: `Could not save: ${error.message}` }, { status: 500 })
    return NextResponse.json({ ok: true, pageIds: pages })
  }

  if (action === 'videos') {
    const list = (Array.isArray(body.videos) ? body.videos : []).slice(0, 5000) as Array<Record<string, unknown>>
    const rows = list.map((v) => ({
      user_id: ownerId,
      trybe_id: typeof v.trybeId === 'string' && /^[0-9a-f]{8}$/.test(v.trybeId) ? v.trybeId : '',
      // 'picture': the page matched a brand-page ad's picture to this video (lib/ad-picture).
      id_from: v.from === 'link' || v.from === 'short-id' || v.from === 'picture' ? v.from : 'id-start',
      submission_id: typeof v.submissionId === 'string' ? v.submissionId.slice(0, 80) : null,
      brand_id: typeof v.brandId === 'string' ? v.brandId.slice(0, 80) : null,
      brand_name: cleanName(v.brandName) || null,
      product: cleanName(v.product) || null,
      thumbnail: typeof v.thumbnail === 'string' && /^https:\/\//.test(v.thumbnail) ? v.thumbnail.slice(0, 1500) : null,
      seen_at: now,
    })).filter((r) => r.trybe_id)
    // One row per ID; the strongest evidence wins when a submission gave two,
    // and never replaces stronger evidence already kept (a link read from the
    // video's own TRYBE page is not undone by the next scan's id start).
    const rank = { link: 0, 'short-id': 1, picture: 2, 'id-start': 3, ad: 4 } as Record<string, number>
    const byId = new Map<string, typeof rows[number]>()
    for (const r of rows) { const had = byId.get(r.trybe_id); if (!had || rank[r.id_from] < rank[had.id_from]) byId.set(r.trybe_id, r) }
    const kept = await allRows<{ trybe_id: string; id_from: string; submission_id: string | null }>(db, 'ad_watch_videos', 'trybe_id, id_from, submission_id', ownerId)
    if (kept.error) return NextResponse.json({ error: missingTable(kept.error) ? NOT_SET_UP : `Could not read your video IDs: ${kept.error.message}` }, { status: missingTable(kept.error) ? 503 : 500 })
    const keptRank = new Map(kept.rows.map((k) => [k.trybe_id, rank[k.id_from] ?? 4]))
    // A picture match never moves an ID kept for another video to this one.
    const keptSub = new Map(kept.rows.map((k) => [k.trybe_id, k.submission_id]))
    const unique = Array.from(byId.values()).filter((r) => (keptRank.get(r.trybe_id) ?? 9) >= rank[r.id_from]
      && !(r.id_from === 'picture' && keptSub.get(r.trybe_id) && keptSub.get(r.trybe_id) !== r.submission_id))
    for (let i = 0; i < unique.length; i += 500) {
      const { error } = await anyDb(db).from('ad_watch_videos').upsert(unique.slice(i, i + 500))
      if (error) return NextResponse.json({ error: missingTable(error) ? NOT_SET_UP : `Could not save your video IDs: ${error.message}` }, { status: missingTable(error) ? 503 : 500 })
    }
    // Per brand: how many videos TRYBE listed and whether MVP read to the end
    // of the list. A brand whose list may leave some out keeps unknown IDs amber.
    const lists = (Array.isArray(body.lists) ? body.lists : []).slice(0, 400) as Array<Record<string, unknown>>
    const listRows = lists.map((l) => {
      const brandId = typeof l.brandId === 'string' ? l.brandId.slice(0, 80) : null
      const name = cleanName(l.name)
      return { user_id: ownerId, brand_key: brandKeyOf({ brandId, name }), brand_id: brandId, name, videos_listed: typeof l.listed === 'number' && Number.isFinite(l.listed) ? Math.max(0, Math.round(l.listed)) : null, videos_complete: l.complete === true, videos_read_at: now, updated_at: now }
    }).filter((r) => r.name)
    // One row per brand, or the database refuses the whole write.
    const oneEach = Array.from(new Map(listRows.map((r) => [r.brand_key, r])).values())
    let listsSaved: boolean | null = null
    if (oneEach.length) {
      const { error } = await anyDb(db).from('ad_watch_brands').upsert(oneEach)
      listsSaved = !error
    }
    return NextResponse.json({ ok: true, saved: unique.length, listsSaved })
  }

  // The member's TRYBE thumbnails at one brand, for SCOUT to compare with the
  // pictures on the brand's own ads (lib/ad-picture). One per video.
  if (action === 'thumbs') {
    const brandId = typeof body.brandId === 'string' && body.brandId ? body.brandId.slice(0, 80) : null
    const name = normName(cleanName(body.name))
    if (!brandId && !name) return NextResponse.json({ error: 'Which brand?' }, { status: 400 })
    const v = await allRows<{ submission_id: string | null; brand_id: string | null; brand_name: string | null; thumbnail: string | null; product: string | null; id_from: string }>(db, 'ad_watch_videos', 'submission_id, brand_id, brand_name, thumbnail, product, id_from', ownerId, (q) => (q as { not: (c: string, op: string, v: null) => unknown }).not('thumbnail', 'is', null))
    if (v.error) return NextResponse.json({ error: missingTable(v.error) ? NOT_SET_UP : v.error.message }, { status: missingTable(v.error) ? 503 : 500 })
    const seen = new Set<string>()
    const thumbs: Array<{ sid: string; url: string; product: string | null }> = []
    // A video's thumbnail as TRYBE gave it on the latest read first: rows from
    // a picture match or an ad keep the link they were saved with.
    const fresh = (r: { id_from: string }) => (r.id_from === 'picture' || r.id_from === 'ad' ? 1 : 0)
    for (const r of [...v.rows].sort((x, y) => fresh(x) - fresh(y))) {
      if (!r.submission_id || !r.thumbnail || !/^https:\/\//.test(r.thumbnail) || seen.has(r.submission_id)) continue
      if (!((brandId && r.brand_id === brandId) || (name && normName(r.brand_name) === name))) continue
      seen.add(r.submission_id)
      thumbs.push({ sid: r.submission_id, url: r.thumbnail, product: r.product })
      if (thumbs.length >= 400) break
    }
    return NextResponse.json({ ok: true, thumbs })
  }

  if (action === 'targets') {
    const list = (Array.isArray(body.brands) ? body.brands : []).slice(0, 300) as Array<{ brandId?: unknown; name?: unknown }>
    const brands = list.map((b) => ({ brandId: typeof b.brandId === 'string' ? b.brandId.slice(0, 80) : null, name: cleanName(b.name) })).filter((b) => b.name)
    const keys = brands.map((b) => brandKeyOf(b))
    const { data: kept, error } = await anyDb(db).from('ad_watch_brands').select('brand_key, page_ids, last_scanned_at').eq('user_id', ownerId).in('brand_key', keys.length ? keys : ['-'])
    if (error) return NextResponse.json({ error: missingTable(error) ? NOT_SET_UP : error.message }, { status: missingTable(error) ? 503 : 500 })
    const byKey = new Map(((kept ?? []) as Array<{ brand_key: string; page_ids: string[] | null; last_scanned_at: string | null }>).map((k) => [k.brand_key, k]))
    // The brand's Page MVP already keeps for every member (Star brands, the Top 100).
    const shared = await sharedPagesOf(db, brands.map((b) => b.brandId).filter((x): x is string => !!x))
    const targets = brands.map((b, i) => {
      const k = byKey.get(keys[i])
      const pages = Array.from(new Set([...(Array.isArray(k?.page_ids) ? k!.page_ids : []), ...(b.brandId && shared.get(b.brandId) ? [shared.get(b.brandId)!] : [])])).slice(0, 4)
      const last = k?.last_scanned_at ?? null
      const nextAt = last ? new Date(Date.parse(last) + AD_WATCH_GAP_MS).toISOString() : null
      return { brandKey: keys[i], brandId: b.brandId, name: b.name, pageIds: pages, findPage: !pages.length, lastScannedAt: last, due: !nextAt || Date.parse(nextAt) <= Date.now(), nextAt }
    })
    // Kept as "not scanned yet", so the view lists every brand being watched.
    const fresh = targets.filter((t) => !byKey.has(t.brandKey)).map((t) => ({ user_id: ownerId, brand_key: t.brandKey, brand_id: t.brandId, name: t.name, updated_at: now }))
    if (fresh.length) await anyDb(db).from('ad_watch_brands').upsert(fresh)
    return NextResponse.json({ ok: true, targets })
  }

  if (action === 'ingest') {
    const name = cleanName(body.name)
    const brandId = typeof body.brandId === 'string' ? body.brandId.slice(0, 80) : null
    const brandKey = typeof body.brandKey === 'string' && /^[tn]:/.test(body.brandKey) ? body.brandKey.slice(0, 90) : brandKeyOf({ brandId, name })
    if (!name) return NextResponse.json({ error: 'Which brand?' }, { status: 400 })
    const cards = (Array.isArray(body.cards) ? body.cards : []).slice(0, 8000).map(cleanCard).filter((c): c is AdCardIn => !!c)
    const ended = (body.ended && typeof body.ended === 'object' ? body.ended : {}) as { page?: unknown; search?: unknown }
    const expected = typeof body.expected === 'number' && Number.isFinite(body.expected) && body.expected > 0 ? Math.round(body.expected) : null
    const scanError = typeof body.error === 'string' ? body.error.slice(0, 160) : null
    const pageIds = (Array.isArray(body.pageIds) ? body.pageIds : []).filter((p): p is string => typeof p === 'string' && /^\d{5,30}$/.test(p)).slice(0, 4)
    const pageName = cleanName(body.pageName) || name
    const pageFrom = typeof body.pageFrom === 'string' ? body.pageFrom.slice(0, 20) : null

    const { data: had, error: hadErr } = await anyDb(db).from('ad_watch_brands').select('page_ids, last_scanned_at').eq('user_id', ownerId).eq('brand_key', brandKey).maybeSingle()
    if (hadErr) return NextResponse.json({ error: missingTable(hadErr) ? NOT_SET_UP : hadErr.message }, { status: missingTable(hadErr) ? 503 : 500 })
    // Once a day per brand, kept on the server too (ten minutes' grace for a slow page).
    if (had?.last_scanned_at && Date.now() - Date.parse(had.last_scanned_at) < AD_WATCH_GAP_MS - 10 * 60_000) {
      return NextResponse.json({ error: `${name} was read in the last day. It can be read again after ${new Date(Date.parse(had.last_scanned_at) + AD_WATCH_GAP_MS).toISOString().slice(11, 16)} UTC tomorrow.` }, { status: 429 })
    }
    // Nothing read: said, and not counted as a scan, so it can be tried again today.
    if (!cards.length && !ended.page) {
      return NextResponse.json({ ok: false, saved: false, line: `${name}: not read${scanError ? ` (${scanError})` : ''}. Nothing was saved, so it can be scanned again.` })
    }

    const [s, v] = await Promise.all([
      settingsOf(db, ownerId),
      allRows<{ trybe_id: string }>(db, 'ad_watch_videos', 'trybe_id', ownerId),
    ])
    const myIds = new Set(v.rows.map((x) => x.trybe_id))
    const cls = classifyScan(cards, { memberNames: s.metaNames, myIds, pageId: pageIds[0] ?? null, pageName })
    for (const id of cls.learnedIds) myIds.add(id)
    const comp = scanComplete({ ended: !!ended.page, read: cls.counts.byPage, expected, error: scanError, pageRead: pageIds.length > 0 })
    // The Trybe IDs on ads with the member's name are theirs: kept with the
    // others, said as learned from an ad, so every brand's page ads with them match.
    if (cls.learnedIds.length) {
      const { error: lErr } = await anyDb(db).from('ad_watch_videos').upsert(cls.learnedIds.map((id) => ({ user_id: ownerId, trybe_id: id, id_from: 'ad', brand_id: brandId, brand_name: name, seen_at: now })), { onConflict: 'user_id,trybe_id', ignoreDuplicates: true })
      if (lErr) return NextResponse.json({ error: `Could not keep the Trybe IDs learned from your ads: ${lErr.message}` }, { status: 500 })
    }

    const before = await allRows<{ library_id: string; stopped_on: string | null; last_seen_at: string; rule: string | null; kind: string; trybe_video_id: string | null }>(db, 'ad_watch_ads', 'library_id, stopped_on, last_seen_at, rule, kind, trybe_video_id', ownerId, (q) => (q as { eq: (c: string, v: string) => unknown }).eq('brand_key', brandKey))
    if (before.error) return NextResponse.json({ error: missingTable(before.error) ? NOT_SET_UP : before.error.message }, { status: missingTable(before.error) ? 503 : 500 })
    const known = new Set(before.rows.map((r) => String(r.library_id)))
    const newAds = cls.kept.filter((k) => k.rule && !known.has(k.libraryId)).length

    const rows = cls.kept.map((k) => ({
      user_id: ownerId, library_id: k.libraryId, brand_key: brandKey, meta_page_id: k.pageId, header: k.header, kind: k.kind, creator_name: k.creator,
      started_on: k.startedOn, last_seen_at: now, stopped_on: null, landing_url: k.landingUrl, landing_domain: k.landingDomain,
      trybe_video_id: k.trybeVideoId, ad_text: k.adText, cta: k.cta, media_url: k.mediaUrl, rule: k.rule, found_by: k.foundBy, grouped: k.grouped,
    }))
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await anyDb(db).from('ad_watch_ads').upsert(rows.slice(i, i + 500))
      if (error) return NextResponse.json({ error: `Could not save the ads read: ${error.message}` }, { status: 500 })
    }

    // Gone from a complete scan: stopped, dated the last scan that saw it.
    let stoppedMine = 0
    if (comp.complete) {
      const seenNow = new Set(cards.map((c) => c.id))
      const active = before.rows.filter((r) => !r.stopped_on).map((r) => ({ libraryId: String(r.library_id), lastSeenAt: r.last_seen_at, mine: !!r.rule || (r.kind === 'brand-only' && !!r.trybe_video_id && myIds.has(r.trybe_video_id)) }))
      const gone = new Set(stoppedOf(active, seenNow))
      const byDay = new Map<string, string[]>()
      for (const a of active) if (gone.has(a.libraryId)) { const d = a.lastSeenAt.slice(0, 10); byDay.set(d, [...(byDay.get(d) ?? []), a.libraryId]); if (a.mine) stoppedMine++ }
      for (const [day, ids] of byDay) {
        for (let i = 0; i < ids.length; i += 200) await anyDb(db).from('ad_watch_ads').update({ stopped_on: day }).eq('user_id', ownerId).in('library_id', ids.slice(i, i + 200))
      }
    }

    // The brand's own page, when none is known yet: found from the ads just
    // read (its plain ads that carry its name or send people to its website on
    // Trybe), kept so the next scan reads it directly. Shared with every member
    // as a fact about the brand when its name says it is the brand's: a page
    // SCOUT found and read this scan, or one found here by name.
    const hadPages: string[] = Array.isArray(had?.page_ids) ? had.page_ids : []
    let found: PageFound | null = null
    if (!hadPages.length && !pageIds.length && cards.length) {
      found = pageFromAds(cards, { name, site: brandId ? await siteOf(db, brandId, ownerId) : null, memberNames: s.metaNames })
    }
    const toShare = pageIds.length && (pageFrom === 'cards' || pageFrom === 'suggestion') && cls.counts.byPage > 0 && pageNameIsBrand(pageName, name) ? { id: pageIds[0], name: pageName }
      : found?.why === 'name' ? { id: found.id, name: found.name } : null
    const shared = brandId && toShare ? await sharePage(db, brandId, toShare) : false

    const { error: bErr } = await anyDb(db).from('ad_watch_brands').upsert({
      user_id: ownerId, brand_key: brandKey, brand_id: brandId, name,
      page_ids: Array.from(new Set([...hadPages, ...pageIds, ...(found ? [found.id] : [])])).slice(0, 4),
      last_scanned_at: now, prev_scanned_at: had?.last_scanned_at ?? null, ads_read: cls.counts.read, ads_expected: expected,
      complete: comp.complete, incomplete_why: comp.why, creator_ads: cls.counts.creatorAds, creator_ads_with_id: cls.counts.creatorAdsWithId,
      other_advertisers: cls.otherAdvertisers, updated_at: now,
    })
    if (bErr) return NextResponse.json({ error: `The ads were saved, but the brand's scan was not: ${bErr.message}` }, { status: 500 })

    return NextResponse.json({
      ok: true, saved: true, counts: cls.counts, complete: comp.complete, why: comp.why, stopped: stoppedMine, newAds, kept: rows.length,
      learned: cls.learnedIds.length, pageFound: found, pageShared: shared,
      line: `${scanLine(name, cls.counts, { complete: comp.complete, why: comp.why, stopped: stoppedMine, newAds, error: scanError, memberNames: s.metaNames, learned: cls.learnedIds.length })} ${pageFoundLine(name, found, shared)}`.trim(),
    })
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}
