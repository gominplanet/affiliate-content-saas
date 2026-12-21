// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE MVP CREATOR RANKING (Seb, 2026-12-20). TrybeDaily places creators from
// what each connected creator's own TRYBE shows. MVP does the same only for
// members who choose to share, by Seb's rules:
//
//   ranked by sales ("ranking by sales is a good idea")
//   seen only by members who share their own numbers
//   each shown by their TRYBE name and @username
//   another member's exact number is never shown: a range ("$20K+")
//   never a guess: only sales TRYBE itself shows the member. TRYBE sends no
//     sales total, but beside each brand a member earned from it writes the
//     sales behind that pay ("$6,519 sales", Seb's check, 2026-12-21: 19 of
//     23 brands, and each matched what he earned at the brand's commission).
//     Those lines, added up, are the member's sales. Brands that pay on ad
//     spend name no sales and add nothing. An estimate would need Seb to
//     approve its method first and be labelled "estimated", so there is none.
//
// SCOUT reads the member's own TRYBE in their own signed-in tab; MVP's server
// never signs in to TRYBE. Pure, so it is tested (scripts/test-trybe-ranking).

import { listOf, salesInWords } from './trybe-rank-check'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const num = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'string' && /^\s*\$?\s*[\d,]+(\.\d+)?\s*$/.test(v)) { const n = Number(v.replace(/[$,\s]/g, '')); return Number.isFinite(n) ? n : null }
  return null
}

/** A sales total as TRYBE may name it. Never earnings, payouts or spend:
 *  those are what the member was paid or what a brand paid for ads. */
export const RANK_SALES_KEYS = ['totalSales', 'total_sales', 'sales', 'gmv', 'totalGmv', 'total_gmv', 'salesAmount', 'sales_amount', 'attributedSales', 'trackedSales', 'trybeSales', 'totalRevenueGenerated', 'salesGenerated']
/** Where a total sits inside an answer, when it is not at the top. */
const TOTAL_HOLDERS = ['totals', 'total', 'summary', 'overview', 'stats', 'metrics', 'kpis']

/** The highest sales MVP keeps for one member's 30 days: past it, the read is wrong. */
export const RANK_SALES_MAX = 50_000_000
/** A member's number older than this leaves the board until SCOUT reads it again. */
export const RANK_FRESH_DAYS = 14

export interface OwnSales {
  sales: number | null
  /** Where it came from, in words the page shows. */
  from: string | null
  /** The field TRYBE named it with. */
  field: string | null
  /** From TRYBE's line beside each brand: how many named sales, of how many. */
  brands?: number
  of?: number
  /** Some of those lines were rounded by TRYBE ("$10K sales"). */
  rounded?: boolean
}

function totalIn(o: Obj): { value: number; field: string } | null {
  for (const k of RANK_SALES_KEYS) {
    const n = num(o[k])
    if (n != null && n >= 0) return { value: n, field: k }
    // { sales: { value: 1234 } } or { gmv: { amount: 1234 } }
    if (isObj(o[k])) for (const inner of ['value', 'amount', 'total', 'current']) {
      const m = num((o[k] as Obj)[inner])
      if (m != null && m >= 0) return { value: m, field: `${k}.${inner}` }
    }
  }
  return null
}

/** A sales total TRYBE sends in one answer, at its top or in a summary. Pure. */
export function salesTotal(json: unknown, label: string): OwnSales {
  const roots: Obj[] = []
  if (isObj(json)) { roots.push(json); if (isObj(json.data)) roots.push(json.data) }
  for (const r of [...roots]) for (const h of TOTAL_HOLDERS) if (isObj(r[h])) roots.push(r[h] as Obj)
  for (const r of roots) {
    const t = totalIn(r)
    if (t) return { sales: t.value, from: `${label}, TRYBE\u2019s total`, field: t.field }
  }
  return { sales: null, from: null, field: null }
}

/** The member's sales from TRYBE's line beside each brand they earned from
 *  in their own analytics ("$6,519 sales"), added up. Lines that name ad
 *  spend or nothing add nothing. Null when no line names sales. Pure. */
export function salesFromBrandLines(analytics: unknown): OwnSales {
  const a = isObj(analytics) && isObj(analytics.data) ? analytics.data : analytics
  const list = isObj(a) && Array.isArray(a.earningsByBrand) ? a.earningsByBrand.filter(isObj) : []
  let sum = 0, n = 0, rounded = false
  for (const e of list) {
    const words = typeof e.detail === 'string' ? e.detail : null
    const v = salesInWords(words)
    if (v == null) continue
    sum += v; n++
    if (/\$\s*[\d.,]+\s*[KkMm]/.test(words || '')) rounded = true
  }
  if (!n) return { sales: null, from: null, field: null }
  const rest = list.length - n
  return {
    sales: Math.round(sum * 100) / 100,
    from: `TRYBE\u2019s sales line for ${n} of the ${list.length} brand${list.length === 1 ? '' : 's'} you earned from in the last 30 days, added up${rest ? ` (the other ${rest} name${rest === 1 ? 's' : ''} no sales)` : ''}${rounded ? '; TRYBE rounds some of them' : ''}`,
    field: 'earningsByBrand[].detail',
    brands: n,
    of: list.length,
    rounded,
  }
}

/** The member's own 30-day sales in one TRYBE answer: a total TRYBE sends,
 *  else the sum of the sales on each of its rows (each video or brand), when
 *  TRYBE sends them. Null when it sends none. Pure. */
export function salesIn(json: unknown, label: string): OwnSales {
  const total = salesTotal(json, label)
  if (total.sales != null) return total
  const found = listOf(json)
  if (found) {
    let sum = 0, n = 0, field: string | null = null
    for (const row of found.list) {
      if (!isObj(row)) continue
      const t = totalIn(row) || (isObj(row.metrics) ? totalIn(row.metrics as Obj) : null) || (isObj(row.stats) ? totalIn(row.stats as Obj) : null)
      if (t) { sum += t.value; n++; field = field || t.field }
    }
    if (n) return { sales: Math.round(sum * 100) / 100, from: `${label}, added up from ${n} row${n === 1 ? '' : 's'}`, field }
  }
  return { sales: null, from: null, field: null }
}

/** The 30 days' sales from the reads SCOUT made: a total TRYBE sends, else
 *  TRYBE's sales line beside each brand, else rows that carry sales. Pure. */
export function ownSales30(analytics: unknown, brandStats: unknown): OwnSales {
  const t = salesTotal(analytics, 'Your TRYBE analytics, last 30 days')
  if (t.sales != null) return t
  const lines = salesFromBrandLines(analytics)
  if (lines.sales != null) return lines
  const a = salesIn(analytics, 'Your TRYBE analytics, last 30 days')
  if (a.sales != null) return a
  return salesIn(brandStats, 'Your TRYBE brand stats, last 30 days')
}

export interface RankIdentity { creatorId: string | null; name: string | null; username: string | null }

const NAME_KEYS = ['name', 'fullName', 'full_name', 'displayName', 'display_name', 'creatorName']
const USER_KEYS = ['username', 'userName', 'user_name', 'handle', 'tiktokUsername', 'tiktok_username', 'tiktokHandle', 'instagramUsername']
const ID_KEYS = ['id', '_id', 'creatorId', 'creator_id', 'profileId', 'profile_id', 'userId', 'user_id']

const cleanName = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''
  return s && s.length <= 80 && !/^https?:/i.test(s) ? s : null
}
export const cleanUsername = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v.trim().replace(/^@+/, '') : ''
  return /^[\w.]{2,40}$/.test(s) ? s : null
}
export const cleanCreatorId = (v: unknown): string | null => {
  const s = typeof v === 'string' || typeof v === 'number' ? String(v).trim() : ''
  return /^[\w-]{4,80}$/.test(s) ? s : null
}

/** The member's TRYBE name, @username and id, from their own profile, or
 *  from their TRYBE contexts (the accounts their login can act as) when the
 *  profile is not there (Seb's screenshot, 2026-12-21: the profile address
 *  answered 404). In a list, the creator one comes first. Pure. */
export function rankIdentity(json: unknown): RankIdentity {
  const objs: Obj[] = []
  const root = isObj(json) && isObj(json.data) ? json.data : json
  const add = (o: Obj) => {
    objs.push(o)
    for (const k of ['creator', 'profile', 'user', 'creatorProfile', 'account']) if (isObj(o[k])) objs.push(o[k] as Obj)
  }
  if (isObj(root)) add(root)
  const found = listOf(json)
  if (found) {
    const entries = found.list.filter(isObj)
    const creatorish = (o: Obj) => ['type', 'kind', 'role', 'contextType', 'accountType'].some((k) => typeof o[k] === 'string' && /creator/i.test(o[k] as string)) || isObj(o.creator)
    const pick = entries.find(creatorish) ?? (entries.length === 1 ? entries[0] : null)
    if (pick) add(pick)
  }
  let creatorId: string | null = null, name: string | null = null, username: string | null = null
  for (const o of objs) {
    if (!creatorId) for (const k of ID_KEYS) { const v = cleanCreatorId(o[k]); if (v) { creatorId = v; break } }
    if (!name) {
      for (const k of NAME_KEYS) { const v = cleanName(o[k]); if (v) { name = v; break } }
      if (!name) { const both = cleanName([o.firstName ?? o.first_name, o.lastName ?? o.last_name].filter((x) => typeof x === 'string' && x.trim()).join(' ')); if (both) name = both }
    }
    if (!username) for (const k of USER_KEYS) { const v = cleanUsername(o[k]); if (v) { username = v; break } }
  }
  return { creatorId, name, username }
}

/** A member's sales as other members see them: a range, never the number. Pure. */
export function salesRange(sales: number): string {
  const steps: Array<[number, string]> = [[1_000_000, '$1M+'], [500_000, '$500K+'], [250_000, '$250K+'], [100_000, '$100K+'], [50_000, '$50K+'], [20_000, '$20K+'], [10_000, '$10K+'], [5_000, '$5K+'], [1_000, '$1K+']]
  for (const [at, words] of steps) if (sales >= at) return words
  return 'Under $1K'
}

export interface RankRow { user_id: string; trybe_name: string | null; trybe_username: string | null; sales_30d: number | null; read_at: string | null; sales_from?: string | null }
export interface BoardRow { place: number; name: string; username: string | null; range: string; me: boolean; sales?: number }
export interface Board { rows: BoardRow[]; of: number; place: number | null; top: number | null; mySales: number | null; myReadAt: string | null; stale: boolean
  /** The member's own: where their number came from, and their name and username as kept. */
  myFrom: string | null; myName: string | null; myUsername: string | null }

/** Every sharing member, most sales first, with their places. Only the
 *  member themselves gets their exact number; everyone else is a range.
 *  Numbers older than RANK_FRESH_DAYS are left out until read again. Pure. */
export function rankBoard(rows: RankRow[], meId: string, now: number, show = 100): Board {
  const fresh = (r: RankRow) => r.read_at != null && now - Date.parse(r.read_at) <= RANK_FRESH_DAYS * 86_400_000
  const mine = rows.find((r) => r.user_id === meId) || null
  const counted = rows.filter((r) => r.sales_30d != null && Number.isFinite(Number(r.sales_30d)) && fresh(r))
    .sort((a, b) => Number(b.sales_30d) - Number(a.sales_30d) || String(a.trybe_name || a.trybe_username || '').localeCompare(String(b.trybe_name || b.trybe_username || '')) || a.user_id.localeCompare(b.user_id))
  // Equal sales share a place.
  const placed: Array<{ r: RankRow; place: number }> = []
  counted.forEach((r, i) => {
    const prev = placed[i - 1]
    placed.push({ r, place: prev && Number(prev.r.sales_30d) === Number(r.sales_30d) ? prev.place : i + 1 })
  })
  const row = (p: { r: RankRow; place: number }): BoardRow => {
    const me = p.r.user_id === meId
    const out: BoardRow = { place: p.place, name: p.r.trybe_name || (p.r.trybe_username ? `@${p.r.trybe_username}` : 'A TRYBE creator'), username: p.r.trybe_username, range: salesRange(Number(p.r.sales_30d)), me }
    if (me) out.sales = Number(p.r.sales_30d)
    return out
  }
  const shown = placed.slice(0, show).map(row)
  const myPlace = placed.find((p) => p.r.user_id === meId)
  if (myPlace && !shown.some((r) => r.me)) shown.push(row(myPlace))
  const of = placed.length
  return {
    rows: shown,
    of,
    place: myPlace?.place ?? null,
    top: myPlace && of ? Math.max(1, Math.ceil((myPlace.place / of) * 100)) : null,
    mySales: mine?.sales_30d != null ? Number(mine.sales_30d) : null,
    myReadAt: mine?.read_at ?? null,
    stale: !!mine && !myPlace,
    myFrom: mine?.sales_from ?? null,
    myName: mine?.trybe_name ?? null,
    myUsername: mine?.trybe_username ?? null,
  }
}

/** "312th". Pure. */
export function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th'
  return `${n.toLocaleString('en-US')}${s}`
}

/** What is read and kept, said before a member joins. */
export const RANK_CONSENT: readonly string[] = [
  'Read from your own TRYBE, through SCOUT in your signed-in tab, when you open Top creators: your sales for the last 30 days as TRYBE shows them to you, the sales line beside each brand you earned from, added up. Your TRYBE name and @username are TRYBE\u2019s own when TRYBE gives them, otherwise as you type them.',
  'Kept on MVP: those things and the date they were read. Nothing else from your TRYBE account, and never your earnings or payouts.',
  'Who sees it: only members who share their own numbers. They see your TRYBE name, @username, your place and your sales as a range, like \u201c$20K+\u201d. Only you see your exact number.',
  'Leave whenever you like: your row is deleted at once and you drop out of the ranking.',
]
