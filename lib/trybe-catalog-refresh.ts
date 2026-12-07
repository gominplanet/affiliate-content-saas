// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EVERY BRAND'S PRODUCTS ON TRYBE, KEPT FRESH (Seb, 2026-11-06: "even if it's
// once a day ... gather all the information we need from Tribe ... to be able
// to have it accessed really quickly by users throughout the day until the
// next update the next morning").
//
// TRYBE's public product list of a brand says which products take sample
// requests and what they are. MVP keeps it a week in trybe_directory_meta as
// `samples:<brand id>`, and every member's search, My top 100 and brand page
// read MVP's copy.
//
// READ THROUGH SCOUT ONLY (owner's decision, 2026-12-07: TRYBE data reaches
// MVP only through members' SCOUT). MVP's server used to read these lists
// itself, overnight and in the Daily refresh. Now this only names the listed
// brands whose list is missing or older than a week; the team's Daily refresh
// (and the every-morning run SCOUT starts) has SCOUT read each from the
// team's own TRYBE tab, at a gentle pace, and hands them to MVP
// ('trybe_public', lib/trybe-public), which keeps them as before. The
// overnight job is gone: nothing reads TRYBE when nobody's computer is on.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

import { CATALOG_KEEP_DAYS } from '@/lib/trybe-top100'

export interface CatalogTodo {
  ok: true
  /** Brands on TRYBE's list (MVP's copy). */
  listed: number
  /** Of those, read within CATALOG_KEEP_DAYS. */
  fresh: number
  /** The next ones for SCOUT to read, oldest unknown first, up to `chunk`. */
  toRead: string[]
  /** All still to read, these included. */
  left: number
}

/** The listed brands whose product list is missing or older than a week, up
 *  to `chunk` of them, for SCOUT to read. Reads only MVP's own tables. */
export async function catalogTodo(admin: Db, o: { chunk: number }): Promise<CatalogTodo | { ok: false; error: string }> {
  const listed: string[] = []
  for (let from = 0; from < 50_000; from += 1000) {
    const { data, error } = await admin.from('trybe_directory').select('brand_id').is('left_at', null).order('brand_id').range(from, from + 999)
    if (error) return { ok: false, error: `MVP could not read its copy of TRYBE's brand list: ${error.message}` }
    listed.push(...((data || []) as Array<{ brand_id: string }>).map((r) => String(r.brand_id)))
    if (!data || data.length < 1000) break
  }
  const since = new Date(Date.now() - CATALOG_KEEP_DAYS * 86_400_000).toISOString()
  const fresh = new Set<string>()
  for (let from = 0; from < 50_000; from += 1000) {
    const { data, error } = await admin.from('trybe_directory_meta').select('key').like('key', 'samples:%').gte('updated_at', since).order('key').range(from, from + 999)
    if (error) return { ok: false, error: `MVP could not read which product lists it has: ${error.message}` }
    for (const r of (data || []) as Array<{ key: string }>) fresh.add(r.key.slice('samples:'.length))
    if (!data || data.length < 1000) break
  }
  const todo = listed.filter((id) => !fresh.has(id) && /^[A-Za-z0-9-]{6,80}$/.test(id))
  return { ok: true, listed: listed.length, fresh: fresh.size, toRead: todo.slice(0, Math.max(0, o.chunk)), left: todo.length }
}
