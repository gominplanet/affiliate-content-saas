// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHERE DOES TRYBE SHOW A CREATOR'S PLACE? (Seb, 2026-12-20: "TrybeDaily is
// able to have someone search their name and ... see where you stand ... 4,000th
// or ... 125th".) Before MVP builds a place beyond the Top 100, the team checks
// what TRYBE itself shows a signed-in creator, through their own SCOUT, at
// addresses TRYBE's own pages ask for: their profile, their stats, their
// sample score, and a brand's leaderboard. Seb's rules for this: look only at
// what TRYBE already shows that login, never guess at hidden addresses, never
// copy a tracker's data.
//
// What it says: the shape of each answer (field names and counts), and values
// only from the member's own records. Another creator's values are never
// shown, kept or sent anywhere. Pure, so it is tested
// (scripts/test-trybe-creator-search.ts).

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

/** Field names that may hold a place among creators, or the sales range
 *  TRYBE gives a creator (Seb, 2026-12-20: TrybeDaily lists creators outside
 *  the Top 100 with a range like "$20K+", so the check looks for one in the
 *  member's own records). Values are only ever read from the member's own. */
export const RANKISH = /rank|position|place|percentile|leaderboard|standing|tier|level|badge|sales|gmv|revenue|range/i

export interface Shape {
  /** The answer's own field names (inside `data` when it has one). */
  topKeys: string[]
  /** Where the list is, when the answer has one ('data', 'data.items'...). */
  listAt: string | null
  /** How many entries the list has in this answer. */
  count: number
  /** The first entry's field names, nested ones as `creator.{id, name}`. */
  firstFields: string
  /** Counts the answer gives about itself (total, pages, limit...): numbers only. */
  totals: Array<{ key: string; value: number }>
}

const fieldsOf = (e: Obj) => Object.entries(e).slice(0, 30).map(([k, v]) => {
  const inner = isObj(v) ? v : Array.isArray(v) && isObj(v[0]) ? v[0] : null
  return inner ? `${k}${Array.isArray(v) ? '[]' : ''}.{${Object.keys(inner).slice(0, 12).join(', ')}}` : k
}).join(', ')

/** The list in an answer: the answer itself, `data`, or a list one or two
 *  names down (`data.items`, `leaderboard`). */
export function listOf(json: unknown): { at: string; list: unknown[] } | null {
  if (Array.isArray(json)) return { at: '(the answer)', list: json }
  if (!isObj(json)) return null
  const tries: Array<[string, unknown]> = [['data', json.data]]
  for (const [k, v] of Object.entries(json)) if (k !== 'data') tries.push([k, v])
  if (isObj(json.data)) for (const [k, v] of Object.entries(json.data)) tries.push([`data.${k}`, v])
  for (const [at, v] of tries) if (Array.isArray(v) && (v.length === 0 || v.some(isObj))) return { at, list: v }
  return null
}

/** The shape of one answer: names and counts, never another creator's values. Pure. */
export function shapeOf(json: unknown): Shape {
  const root = isObj(json) && isObj(json.data) ? json.data : json
  const found = listOf(json)
  const first = found?.list.find(isObj)
  const totals: Array<{ key: string; value: number }> = []
  for (const o of [json, root]) {
    if (!isObj(o)) continue
    for (const [k, v] of Object.entries(o)) {
      if (/total|count|pages?$|size|limit|offset/i.test(k) && typeof v === 'number' && Number.isFinite(v) && !totals.some((t) => t.key === k)) totals.push({ key: k, value: v })
      if (isObj(v) && /meta|pagination|paging/i.test(k)) for (const [k2, v2] of Object.entries(v)) if (typeof v2 === 'number' && Number.isFinite(v2)) totals.push({ key: `${k}.${k2}`, value: v2 })
    }
  }
  return {
    topKeys: isObj(root) ? Object.keys(root).slice(0, 30) : Array.isArray(root) ? ['(a list)'] : [],
    listAt: found?.at ?? null,
    count: found?.list.length ?? 0,
    firstFields: first ? fieldsOf(first) : '',
    totals: totals.slice(0, 10),
  }
}

/** Fields in the member's OWN record whose names may hold a place, with their
 *  values (numbers and short words only, never a link). Pure. */
export function rankishFields(json: unknown, max = 20): Array<{ path: string; value: string }> {
  const out: Array<{ path: string; value: string }> = []
  const walk = (v: unknown, path: string, depth: number) => {
    if (depth > 4 || out.length >= max) return
    if (Array.isArray(v)) { v.slice(0, 3).forEach((x, i) => walk(x, `${path}[${i}]`, depth + 1)); return }
    if (!isObj(v)) return
    for (const [k, w] of Object.entries(v)) {
      const at = path ? `${path}.${k}` : k
      if (RANKISH.test(k) && (typeof w === 'number' || (typeof w === 'string' && w.length <= 40 && !/^https?:/i.test(w)))) out.push({ path: at, value: String(w) })
      else if (RANKISH.test(k) && w == null) out.push({ path: at, value: '(empty)' })
      else if (typeof w === 'object' && w) walk(w, at, depth + 1)
      if (out.length >= max) return
    }
  }
  walk(json, '', 0)
  return out
}

/** The member in a list (a leaderboard): matched by one of their TRYBE ids,
 *  or a username field equal to theirs. Their place in the list and the
 *  place-like fields of their own entry. Pure. */
export function selfIn(json: unknown, ids: string[], handles: string[]): { at: number; of: number; fields: Array<{ path: string; value: string }> } | null {
  const found = listOf(json)
  if (!found) return null
  const idSet = new Set(ids.map(String))
  const hs = new Set(handles.map((h) => h.toLowerCase().replace(/^@/, '')))
  const mine = (v: unknown, depth: number): boolean => {
    if (depth > 3 || !isObj(v)) return false
    for (const [k, w] of Object.entries(v)) {
      if ((typeof w === 'string' || typeof w === 'number') && /^_?id$|_id$|Id$/.test(k) && idSet.has(String(w))) return true
      if (typeof w === 'string' && /(user_?name|handle)$/i.test(k) && hs.has(w.toLowerCase().replace(/^@/, ''))) return true
      if (isObj(w) && mine(w, depth + 1)) return true
    }
    return false
  }
  const i = found.list.findIndex((e) => mine(e, 0))
  return i < 0 ? null : { at: i + 1, of: found.list.length, fields: rankishFields(found.list[i], 10) }
}

/** What happened to one read, in words: TRYBE's answer or why there was none. Pure. */
export function readWords(r: { ok: boolean; status?: number | null; error?: string | null }): string {
  if (r.ok) return `TRYBE answered${r.status ? ` (${r.status})` : ''}`
  const e = r.error || ''
  if (e === 'no-access') return 'SCOUT is not allowed on TRYBE yet'
  if (e === 'not-allowed') return 'this SCOUT does not allow this address; update SCOUT'
  if (e === 'could-not-open-trybe') return 'SCOUT could not open TRYBE in this Chrome'
  if (e === 'timeout') return 'TRYBE took too long to answer'
  if (r.status === 404) return 'TRYBE has no page at this address (404)'
  if (r.status === 401 || r.status === 403) return `TRYBE refused it (${r.status})`
  if (e) return e.slice(0, 120)
  return r.status ? `TRYBE answered ${r.status}` : 'SCOUT did not answer'
}

/** The brands to look at: the first few distinct ones in today's Top 100, by rank. Pure. */
export function rankCheckBrands(entries: Array<{ rank: number; brandId: string | null; brandName: string | null }>, max = 3): Array<{ id: string; name: string }> {
  const out: Array<{ id: string; name: string }> = []
  for (const e of [...entries].sort((a, b) => a.rank - b.rank)) {
    if (!e.brandId || !/^[A-Za-z0-9-]{6,80}$/.test(e.brandId) || out.some((b) => b.id === e.brandId)) continue
    out.push({ id: e.brandId, name: e.brandName || 'A brand' })
    if (out.length >= max) break
  }
  return out
}

/** The member's OWN numbers under some names of one answer (their own
 *  analytics, Seb's screenshot, 2026-12-21: no field named sales anywhere,
 *  so the team sees everything the answer holds under metrics, spend and
 *  earnings to tell whether a sales total hides under another name). Numbers
 *  and short words as they are; long text as "(text)"; a list shows its
 *  first entry only, so a chart is not dumped. Never a link. Pure. */
export function ownNumbers(json: unknown, keys: string[], max = 40): Array<{ path: string; value: string }> {
  const root = isObj(json) && isObj(json.data) ? json.data : json
  const out: Array<{ path: string; value: string }> = []
  if (!isObj(root)) return out
  const walk = (v: unknown, path: string, depth: number) => {
    if (out.length >= max || depth > 4) return
    if (Array.isArray(v)) {
      if (!v.length) { out.push({ path, value: '(empty list)' }); return }
      out.push({ path, value: `(a list of ${v.length})` })
      walk(v[0], `${path}[0]`, depth + 1)
      return
    }
    if (isObj(v)) { for (const [k, w] of Object.entries(v)) { walk(w, `${path}.${k}`, depth + 1); if (out.length >= max) return } return }
    if (typeof v === 'number' || typeof v === 'boolean') out.push({ path, value: String(v) })
    else if (typeof v === 'string') out.push({ path, value: /^https?:/i.test(v) ? '(link)' : v.length > 40 ? '(text)' : v })
    else if (v == null) out.push({ path, value: '(empty)' })
  }
  for (const k of keys) if (k in root) walk(root[k], k, 0)
  return out
}

/** The member's own brands, most earned first, from the earnings by brand in
 *  their own analytics: their leaderboards are where they may be listed.
 *  Pure. */
export function ownBrands(json: unknown, max = 3): Array<{ id: string; name: string }> {
  const root = isObj(json) && isObj(json.data) ? json.data : json
  const list = isObj(root) && Array.isArray(root.earningsByBrand) ? root.earningsByBrand : []
  const amount = (e: Obj): number => {
    const v = e.earnings
    if (typeof v === 'number') return v
    if (isObj(v)) for (const k of ['amount', 'value', 'total']) if (typeof v[k] === 'number') return v[k] as number
    return 0
  }
  const out: Array<{ id: string; name: string; n: number }> = []
  for (const e of list) {
    if (!isObj(e)) continue
    const b = isObj(e.brand) ? e.brand : e
    const id = typeof b.id === 'string' || typeof b.id === 'number' ? String(b.id) : ''
    // The ids SCOUT lets a leaderboard read use.
    if (!/^[A-Za-z0-9-]{6,80}$/.test(id) || out.some((o) => o.id === id)) continue
    out.push({ id, name: typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 60) : 'A brand', n: amount(e) })
  }
  return out.sort((a, b) => b.n - a.n).slice(0, max).map(({ id, name }) => ({ id, name }))
}

/** Whether a list's entries say who each creator is (an id or a username),
 *  so MVP can tell whether the member is in it. A brand's leaderboard lists
 *  only a name, a photo, a place and a product (Seb's check, 2026-12-21), so
 *  "you are not in it" cannot be said from it. Pure. */
export function listCarriesWho(json: unknown): boolean {
  const found = listOf(json)
  if (!found) return false
  const has = (v: unknown, depth: number): boolean => {
    if (depth > 2 || !isObj(v)) return false
    return Object.entries(v).some(([k, w]) => ((/^_?id$|_id$|Id$/.test(k) || /(user_?name|handle)$/i.test(k)) && (typeof w === 'string' || typeof w === 'number')) || (isObj(w) && has(w, depth + 1)))
  }
  return found.list.some((e) => has(e, 0))
}

/** "$10K sales · Bonus" as a number: 10000. "$1.2M sales" is 1200000. Null
 *  when the words name no sales. TRYBE rounds these. Pure. */
export function salesInWords(s: unknown): number | null {
  if (typeof s !== 'string') return null
  const m = s.match(/\$\s*([\d,]+(?:\.\d+)?)\s*([KkMm])?\+?\s*(?:in\s+)?sales\b/i)
  if (!m) return null
  const n = Number(m[1].replace(/,/g, '')) * (m[2] ? (/k/i.test(m[2]) ? 1_000 : 1_000_000) : 1)
  return Number.isFinite(n) ? n : null
}

export interface OwnBrandRow {
  id: string
  name: string
  /** What the member earned from the brand in the period, as TRYBE says. */
  earned: number | null
  /** TRYBE's own words beside it ("$10K sales · Bonus"). */
  words: string | null
  /** Sales named in those words, when they name any. */
  salesInWords: number | null
  /** The brand's commission percentage, when it pays a percentage. */
  commission: number | null
}

/** The member's own brands in one table: what they earned and TRYBE's words
 *  for each (their analytics' earnings by brand), and each brand's commission
 *  percentage (their brand stats). Most earned first. Pure. */
export function ownBrandTable(analytics: unknown, brandStats: unknown): OwnBrandRow[] {
  const a = isObj(analytics) && isObj(analytics.data) ? analytics.data : analytics
  const list = isObj(a) && Array.isArray(a.earningsByBrand) ? a.earningsByBrand : []
  const s = isObj(brandStats) && isObj(brandStats.data) ? brandStats.data : brandStats
  const stats = isObj(s) ? s.brandStats : null
  const statsOf = (id: string): Obj | null => {
    if (isObj(stats) && isObj(stats[id])) return stats[id] as Obj
    if (Array.isArray(stats)) return (stats.find((x) => isObj(x) && (String(x.brandId ?? x.id ?? '') === id)) as Obj | undefined) ?? null
    return null
  }
  const pct = (st: Obj | null): number | null => {
    if (!st) return null
    const enr = [st.commissionEnrollment, ...(Array.isArray(st.commissionEnrollments) ? st.commissionEnrollments : [])]
    for (const e of enr) {
      const p = isObj(e) && isObj(e.program) ? e.program : null
      if (p && (p.type == null || /percent/i.test(String(p.type))) && typeof p.commissionPercentage === 'number' && Number.isFinite(p.commissionPercentage)) return p.commissionPercentage
    }
    return null
  }
  const money = (v: unknown): number | null => {
    if (typeof v === 'number' && Number.isFinite(v)) return v
    if (isObj(v)) for (const k of ['amount', 'value', 'total']) if (typeof v[k] === 'number' && Number.isFinite(v[k])) return v[k] as number
    return null
  }
  const rows: OwnBrandRow[] = []
  for (const e of list) {
    if (!isObj(e)) continue
    const b = isObj(e.brand) ? e.brand : e
    const id = typeof b.id === 'string' || typeof b.id === 'number' ? String(b.id) : ''
    if (!id || rows.some((r) => r.id === id)) continue
    const words = typeof e.detail === 'string' && e.detail.trim() && !/^https?:/i.test(e.detail) ? e.detail.trim().slice(0, 80) : null
    rows.push({ id, name: typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 60) : 'A brand', earned: money(e.earnings), words, salesInWords: salesInWords(words), commission: pct(statsOf(id)) })
  }
  return rows.sort((x, y) => (y.earned ?? -1) - (x.earned ?? -1))
}
