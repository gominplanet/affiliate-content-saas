// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A BRAND'S PUBLIC PAGE ON TRYBE, READ ONLY THROUGH SCOUT (owner's decision,
// 2026-12-07: TRYBE data reaches MVP only through members' SCOUT). TRYBE's
// public brand page and its product list,
//   GET /backend/api/public/brand/<id>
//   GET /backend/api/public/brand/<id>/products
// used to be read by MVP's server: the overnight job for every brand, a brand
// page, its products, and My top 100. Now the member's SCOUT reads them from
// the member's own TRYBE tab (SCOUT 1.66.0 allows exactly these two GETs and
// nothing else on that address), the page hands what SCOUT read to MVP's
// server, and the server keeps it exactly as it kept its own reads:
//   samples:<id>      the product list counted (lib/trybe-top100 catalogSamples), a week
//   dossier_pub:<id>  logo, description and products for the brand page (a day)
//   products2:<id>    TRYBE's catalog for Make videos (a day)
// No MVP server asks TRYBE for anything.
//
// WHAT FAILURE LOOKS LIKE: an older SCOUT answers not-allowed, said as
// "comes with the newest SCOUT"; a read that failed is said as failed, never
// kept, and a copy kept earlier is shown with its date, never as fresh.

import { catalogSamples, type CatalogSamples } from '@/lib/trybe-top100'
import { dossierProducts, type DossierProduct } from '@/lib/trybe-dossier'
import { readTrybeCatalog } from '@/lib/trybe-brand-page'
import { websiteOf, directorySearchText } from '@/lib/trybe-directory'

/** A TRYBE brand id as SCOUT and MVP accept it. */
export const PUBLIC_BRAND_ID = /^[A-Za-z0-9-]{6,80}$/
export const publicBrandPath = (id: string) => `/backend/api/public/brand/${encodeURIComponent(id)}`
export const publicProductsPath = (id: string) => `${publicBrandPath(id)}/products`

/** Brands' product lists handed to MVP in one request, at most. */
export const PUBLIC_BATCH_MAX = 20
/** Products kept of one brand's list, at most (the parsers read fewer). */
const PRODUCTS_MAX = 200

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const s = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : typeof v === 'number' && Number.isFinite(v) ? v : undefined)

/** One product with only the fields MVP's readers use, so a whole list fits in
 *  one request to MVP. Pure. */
function slimProduct(p: unknown): Obj | null {
  if (!isObj(p)) return null
  const meta = isObj(p.metadata) ? p.metadata : {}
  const edges = isObj(meta.variants) && Array.isArray(meta.variants.edges) ? meta.variants.edges : []
  const range = isObj(meta.priceRangeV2) && isObj(meta.priceRangeV2.minVariantPrice) ? meta.priceRangeV2.minVariantPrice : null
  const featured = isObj(meta.featuredImage) ? meta.featuredImage : null
  const out: Obj = {
    id: s(p.id, 120), title: s(p.title, 300), name: s(p.name, 300),
    isActive: typeof p.isActive === 'boolean' ? p.isActive : undefined,
    allowSamples: typeof p.allowSamples === 'boolean' ? p.allowSamples : undefined,
    isFeatured: typeof p.isFeatured === 'boolean' ? p.isFeatured : undefined,
    imageUrl: s(p.imageUrl, 1000), image: s(p.image, 1000),
    metadata: {
      variants: { edges: edges.slice(0, 40).map((e) => ({ node: { price: isObj(e) && isObj(e.node) ? s(e.node.price, 40) : undefined } })) },
      ...(range ? { priceRangeV2: { minVariantPrice: { amount: s(range.amount, 40) } } } : {}),
      ...(featured ? { featuredImage: { url: s(featured.url, 1000) } } : {}),
    },
  }
  return out
}

/** TRYBE's product list answer, slimmed, in the same shape it came in
 *  ({ data: [...] }, { data: { products: [...] } } or [...]), so every reader
 *  reads it exactly as it read TRYBE's own answer. Null when it is not a list. Pure. */
export function slimPublicProducts(json: unknown): unknown {
  const slim = (list: unknown[]) => list.slice(0, PRODUCTS_MAX).map(slimProduct).filter(Boolean)
  if (Array.isArray(json)) return slim(json)
  if (!isObj(json)) return null
  if (Array.isArray(json.data)) return { data: slim(json.data) }
  if (isObj(json.data) && Array.isArray(json.data.products)) return { data: { products: slim(json.data.products) } }
  return null
}

/** TRYBE's public brand answer, kept to what the brand page shows: the logo,
 *  the About text and the brand's own website (TRYBE's popup shows "Visit
 *  website" from it; Seb, 2026-12-16), plus the names of the fields TRYBE
 *  sent, never their values, so the team can see where a website is kept
 *  when MVP finds none. Pure. */
export function slimPublicBrand(json: unknown): unknown {
  const d = isObj(json) && isObj(json.data) ? json.data : null
  if (!d) return null
  const website = websiteOf(d)
  const fields = Object.keys(d).filter((k) => /^[A-Za-z0-9_]{1,40}$/.test(k)).slice(0, 40)
  return { data: { logoUrl: s(d.logoUrl, 1000), description: s(d.description, 2000), ...(website ? { website } : {}), ...(fields.length ? { fields } : {}) } }
}

/** What SCOUT read of one brand. `status` is TRYBE's answer to the product
 *  list (404: TRYBE has no public list for it). */
export interface PublicRead { brandId: string; brand?: unknown; products: unknown; status: number | null }

export type PublicWhy = 'ok' | 'update-scout' | 'not-found' | 'failed'
export type PublicResult = { why: PublicWhy; read: PublicRead | null; status?: number; error?: string }

type Answer = { ok: boolean; status?: number; json?: unknown; error?: string }
type Ask = (method: 'GET', path: string) => Promise<Answer>

/** Read one brand's public product list (and, with `brand`, its public page)
 *  through SCOUT. An older SCOUT answers not-allowed: said as update-scout.
 *  TRYBE's 404 is an answer: TRYBE has no public list. Never throws. */
export async function readTrybePublic(ask: Ask, brandId: string, o: { brand?: boolean } = {}): Promise<PublicResult> {
  if (!PUBLIC_BRAND_ID.test(brandId)) return { why: 'failed', read: null, error: 'not a TRYBE brand id' }
  const none = (e: unknown): Answer => ({ ok: false, error: e instanceof Error ? e.message : 'SCOUT did not answer' })
  const [p, b] = await Promise.all([
    ask('GET', publicProductsPath(brandId)).catch(none),
    o.brand ? ask('GET', publicBrandPath(brandId)).catch(none) : Promise.resolve(null),
  ])
  if (!p.ok && p.error === 'not-allowed') return { why: 'update-scout', read: null }
  if (!p.ok && p.status === 404) return { why: 'not-found', read: { brandId, products: null, status: 404, ...(b && b.ok ? { brand: slimPublicBrand(b.json) } : {}) }, status: 404 }
  const products = p.ok ? slimPublicProducts(p.json) : null
  if (!p.ok || products == null) return { why: 'failed', read: null, status: p.status, error: p.ok ? 'TRYBE answered in a way MVP does not know' : (p.error || `TRYBE answered ${p.status ?? 'nothing'}`) }
  return { why: 'ok', read: { brandId, products, status: p.status ?? 200, ...(b && b.ok ? { brand: slimPublicBrand(b.json) } : {}) }, status: p.status }
}

/** Why a brand's products on TRYBE are not fresh, in one sentence; empty when they are. */
export function publicWhyWords(r: { why: PublicWhy; status?: number; error?: string } | null): string {
  if (!r || r.why === 'ok' || r.why === 'not-found') return ''
  if (r.why === 'update-scout') return 'The brand’s products on TRYBE refresh with the newest SCOUT.'
  return `SCOUT could not read the brand’s products on TRYBE${r.status ? ` (TRYBE answered ${r.status})` : r.error ? ` (${r.error})` : ''}.`
}

// ── on MVP's server: kept exactly as MVP's own reads were ───────────────────

export interface PublicPub {
  logo: string | null; description: string | null; products: DossierProduct[]; read: boolean; error: string | null
  /** The brand's own website as TRYBE's public page gives it; null when it gives none. */
  website?: string | null
  /** Whether TRYBE's public brand page itself was read (not only its products). */
  pageRead?: boolean
  /** The names of the fields TRYBE's public brand page sent (for the team). */
  fields?: string[]
}

/** The brand page's part from what SCOUT read: the same object the server
 *  used to make from its own read. Pure. */
export function pubOf(r: PublicRead): PublicPub {
  const bd = isObj(r.brand) && isObj(r.brand.data) ? r.brand.data : null
  const logo = typeof bd?.logoUrl === 'string' && /^https:\/\//i.test(bd.logoUrl) ? bd.logoUrl : null
  const read = r.products != null
  const products = read ? dossierProducts(r.products) : []
  const website = bd ? websiteOf(bd) : null
  const fields = Array.isArray(bd?.fields) ? (bd!.fields as unknown[]).filter((k): k is string => typeof k === 'string').slice(0, 40) : []
  return { logo, description: typeof bd?.description === 'string' ? bd.description.slice(0, 600) : null, products, read,
    error: read ? null : r.status === 404 ? 'TRYBE has no public product list for this brand.' : 'TRYBE’s product list did not answer.',
    website, pageRead: !!bd, fields }
}

/** A product list SCOUT handed over, checked: a brand id MVP accepts, a list
 *  or TRYBE's 404. Null when it is not one. Pure. */
export function readPublicItem(v: unknown): PublicRead | null {
  if (!isObj(v)) return null
  const brandId = typeof v.brandId === 'string' ? v.brandId : ''
  if (!PUBLIC_BRAND_ID.test(brandId)) return null
  const status = typeof v.status === 'number' && Number.isFinite(v.status) ? v.status : null
  const products = v.products == null ? null : slimPublicProducts(v.products)
  if (products == null && status !== 404) return null
  return { brandId, products, status, ...(v.brand != null ? { brand: slimPublicBrand(v.brand) } : {}) }
}

/** The samples count kept per brand: the list counted, or none for TRYBE's 404 (as the overnight job did). Pure. */
export function samplesOfRead(r: PublicRead): CatalogSamples {
  return r.products != null ? catalogSamples(r.products) : { open: 0, total: 0 }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

/** Keep what SCOUT read of brands, as MVP's server kept its own reads:
 *  `samples:<id>` for each, and for one read with its page, `dossier_pub:<id>`
 *  and TRYBE's catalog under `products2:<id>` when it lists products. Says
 *  what was kept and what could not be. Never throws. */
export async function keepTrybePublic(db: Db, items: PublicRead[], now: string, o: { pub?: boolean; catalog?: boolean } = {}): Promise<{ kept: number; error: string | null; pub: PublicPub | null; catalog: ReturnType<typeof readTrybeCatalog> | null }> {
  const rows: Array<{ key: string; value: unknown; updated_at: string }> = items.map((r) => ({ key: `samples:${r.brandId}`, value: samplesOfRead(r), updated_at: now }))
  let pub: PublicPub | null = null
  let catalog: ReturnType<typeof readTrybeCatalog> | null = null
  const one = items.length === 1 ? items[0] : null
  if (one && o.pub) {
    pub = pubOf(one)
    // Kept only when the product list was read: a failed read is asked again next time.
    if (pub.read) rows.push({ key: `dossier_pub:${one.brandId}`, value: pub, updated_at: now })
    // ITS WEBSITE AND ABOUT, KEPT IN THE DIRECTORY when the directory has
    // none (Seb, 2026-12-16): every list, search and script then has them,
    // and MVP's overnight reader reads the website. Never replaces one kept.
    if (pub.website || pub.description) await fillDirectory(db, one.brandId, pub.website ?? null, pub.description)
  }
  if (one && o.catalog && one.products != null) {
    catalog = readTrybeCatalog(one.products)
    if (catalog.length) rows.push({ key: `products2:${one.brandId}`, value: { products: catalog, error: null, source: 'trybe' }, updated_at: now })
  }
  try {
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await db.from('trybe_directory_meta').upsert(rows.slice(i, i + 200))
      if (error) return { kept: i, error: String(error.message || 'not kept'), pub, catalog }
    }
  } catch (e) {
    return { kept: 0, error: e instanceof Error ? e.message : 'not kept', pub, catalog }
  }
  return { kept: items.length, error: null, pub, catalog }
}

/** Fill a brand's website and About in the shared directory from its public
 *  page on TRYBE, only where the directory has none. Best effort: a brand
 *  page that shows them still does when this fails. Never throws. */
async function fillDirectory(db: Db, brandId: string, website: string | null, about: string | null): Promise<void> {
  try {
    const { data: row } = await db.from('trybe_directory').select('name, categories, website, about').eq('brand_id', brandId).maybeSingle()
    if (!row) return
    const set: Record<string, unknown> = {}
    if (website && !row.website) set.website = website
    if (about && !row.about) {
      set.about = about.replace(/\s+/g, ' ').trim().slice(0, 2000)
      set.search_text = directorySearchText({ name: String(row.name || ''), categories: Array.isArray(row.categories) ? row.categories : [], about: set.about as string })
    }
    if (Object.keys(set).length) await db.from('trybe_directory').update(set).eq('brand_id', brandId)
  } catch { /* best effort */ }
}

// ── on the page: many brands' lists, gently, through SCOUT ──────────────────

export interface CatalogRun {
  /** Lists SCOUT read (TRYBE's 404 counts: TRYBE answered it has none). */
  read: number
  /** Of those, kept by MVP. */
  kept: number
  /** Lists TRYBE did not answer for, tried again next time. */
  failed: number
  /** This SCOUT does not read TRYBE's public pages yet: nothing was read. */
  updateScout: boolean
  /** TRYBE asked to slow down (429) or refused (403): the run stopped there. */
  refused: boolean
  /** MVP could not keep what was read, in its words. */
  keptError: string | null
  stopped: boolean
}

/** Product lists SCOUT reads for one ranking (My top 100, Sends samples). */
export const CATALOG_ROUND = 100
/** Rankings in a row that may read product lists before the list stands. */
export const CATALOG_ROUNDS_MAX = 3

/** A pause between reads, so a run never hammers TRYBE from the member's tab. */
export const CATALOG_READ_GAP_MS = 350

/** Read brands' product lists through SCOUT, two at a time with a pause, and
 *  hand them to MVP in batches (`keep`). Stops at once on an older SCOUT, on
 *  TRYBE asking to slow down, or when `stop` says so. Never throws. */
export async function readCatalogsThroughScout(ids: string[], o: {
  ask: Ask
  keep: (items: PublicRead[]) => Promise<{ ok: boolean; kept?: number; error?: string }>
  stop?: () => boolean
  onProgress?: (done: number, total: number) => void
  gapMs?: number
}): Promise<CatalogRun> {
  const run: CatalogRun = { read: 0, kept: 0, failed: 0, updateScout: false, refused: false, keptError: null, stopped: false }
  const list = ids.filter((id) => PUBLIC_BRAND_ID.test(id))
  const gap = o.gapMs ?? CATALOG_READ_GAP_MS
  let batch: PublicRead[] = []
  const flush = async () => {
    if (!batch.length) return
    const items = batch; batch = []
    const r: { ok: boolean; kept?: number; error?: string } = await o.keep(items).catch((e: unknown) => ({ ok: false, error: e instanceof Error ? e.message : 'MVP did not answer' }))
    if (r.ok) run.kept += r.kept ?? items.length
    else run.keptError = r.error || 'MVP did not keep them'
  }
  let next = 0, done = 0
  const halt = () => run.updateScout || run.refused || (o.stop?.() ?? false)
  const worker = async () => {
    while (next < list.length && !halt()) {
      const id = list[next++]
      const r = await readTrybePublic(o.ask, id)
      if (r.why === 'update-scout') { run.updateScout = true; break }
      if (r.read) { run.read++; batch.push(r.read) } else if (r.status === 429 || r.status === 403) { run.refused = true; break } else run.failed++
      done++
      o.onProgress?.(done, list.length)
      if (batch.length >= PUBLIC_BATCH_MAX) await flush()
      if (gap > 0) await new Promise((ok) => setTimeout(ok, gap))
    }
  }
  await Promise.all([worker(), worker()])
  await flush()
  run.stopped = !run.updateScout && !run.refused && (o.stop?.() ?? false) && done < list.length
  return run
}

/** One run's outcome in a sentence for the page. Pure. */
export function catalogRunWords(r: CatalogRun, total: number): string {
  if (r.updateScout) return 'The brands’ products on TRYBE refresh with the newest SCOUT, so none were read this time.'
  const parts = [`SCOUT read ${r.read} of ${total} brand${total === 1 ? '' : 's'}’ products on TRYBE`]
  if (r.failed) parts.push(`${r.failed} did not answer and are tried again next time`)
  if (r.refused) parts.push('TRYBE asked to slow down, so it stopped there')
  if (r.keptError) parts.push(`MVP could not keep some of them (${r.keptError})`)
  return `${parts.join('; ')}.`
}
