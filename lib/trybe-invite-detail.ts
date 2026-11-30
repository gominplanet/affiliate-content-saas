// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHAT THE BRAND SAID WHEN IT INVITED YOU (Seb, 2026-11-30: "Yes, do number
// 1"). TRYBE's invite shows the brand's own message ("3 free tins + 15%
// commission, and approved videos run as ads") and what it pays. MVP's read of
// TRYBE's brand list only flags the invite (lib/trybe-invites), so the words
// are looked for, through SCOUT in the creator's own Chrome, in the addresses
// SCOUT already allows (extension/background.js TRYBE_API_ALLOW): the lists
// that may hold the creator's invites, read once for all of them, then each
// brand's own details and its entry in TRYBE's list. All of it is reading.
//
// TRYBE's invite fields were never seen by MVP, so a message is found by the
// names it is likely to have, only inside something that is about that brand,
// and, in a brand's own details, only under an invite. Every address tried is
// kept with what it answered (`tried`), so the team can see which one holds
// the invite and a miss is told apart from a read that failed.

import { trybeSearchPath, brandsNamed } from '@/lib/trybe-name-lookup'
import type { BrandFlags } from '@/lib/trybe-invites'

export interface InviteDetail {
  /** The brand's own words, as TRYBE holds them; null when not found. */
  message: string | null
  /** When it was sent, when TRYBE says. */
  sentAt: string | null
  /** What TRYBE's list says the brand pays ("15% of sales"), when it says. */
  pay: string | null
  /** The address the message came from. */
  from: string | null
}

export interface InviteTry {
  path: string
  result: 'found' | 'nothing' | 'refused' | 'failed'
  /** What happened, in words. */
  note: string
  /** The answer's top level field names (never values), for the team. */
  keys: string[]
}

export interface InviteDetailsRead { at: number; byBrand: Record<string, InviteDetail>; tried: InviteTry[] }

/** The shape of SCOUT's answer (lib/extension-frame TrybeApiResult). */
export type TrybeAsk = (method: 'GET', path: string) => Promise<{ ok: boolean; status?: number; json?: unknown; error?: string }>

/** Addresses that may list the creator's invites, each read once for all of
 *  them. Every one is inside SCOUT's TRYBE_API_ALLOW (test-trybe-invite-detail). */
export const INVITE_LIST_PATHS: readonly string[] = [
  '/backend/api/discovery/creators/me/invites',
  '/backend/api/discovery/invites',
  '/backend/api/discovery/invitations',
  '/backend/api/discovery/pending-requests',
  '/backend/api/invitations',
]

/** How many invited brands are looked up one by one, at most. */
export const INVITE_DETAIL_MAX = 10
const MESSAGE_MAX = 1500

const ID_OK = /^[A-Za-z0-9-]{6,80}$/

/** One brand's own addresses: TRYBE's details for it, and its entry in
 *  TRYBE's brand list as the creator sees it. Pure. */
export function brandInvitePaths(brandId: string, name: string): string[] {
  const out: string[] = []
  if (ID_OK.test(brandId)) out.push(`/backend/api/creator/v2/brands/${brandId}/details`)
  if (name.trim().length >= 2) out.push(trybeSearchPath('search', name))
  return out
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')

const MSG = /^(message|invite_?message|invitation_?message|personal_?message|custom_?message|invite_?note|note|pitch|intro_?message)$/i
const INV = /invit/i
const DATE = /^(invited_?at|sent_?at|created_?at)$/i
const BRAND_ID = /^(brand_?id)$/i

/** Does this object stand for (or point at) the brand. Pure. */
export function refsBrand(o: Obj, brandId: string): boolean {
  for (const [k, v] of Object.entries(o)) {
    if (BRAND_ID.test(k) && str(v) === brandId) return true
    if (/^brand$/i.test(k) && isObj(v) && [v.id, v.brandId, v._id].some((x) => str(x) === brandId)) return true
  }
  return false
}

/** A message inside `o` (three levels at most). With `underInvite`, only one
 *  whose path names an invite: a brand's details hold other words too. Pure. */
function messageIn(o: Obj, underInvite: boolean, path: string[] = [], depth = 3): { message: string; sentAt: string | null } | null {
  const date = Object.entries(o).find(([k, v]) => DATE.test(k) && typeof v === 'string')?.[1] as string | undefined
  for (const [k, v] of Object.entries(o)) {
    if (typeof v !== 'string') continue
    const words = v.replace(/\s+/g, ' ').trim()
    if (words.length < 4) continue
    const named = MSG.test(k) || (INV.test(k) && /message|note|text/i.test(k))
    if (!named) continue
    if (underInvite && ![...path, k].some((x) => INV.test(x))) continue
    return { message: words.slice(0, MESSAGE_MAX), sentAt: date ?? null }
  }
  if (depth <= 0) return null
  for (const [k, v] of Object.entries(o)) {
    if (isObj(v)) { const m = messageIn(v, underInvite, [...path, k], depth - 1); if (m) return m }
  }
  return null
}

/** The brand's invite message in one answer from TRYBE. 'list': an answer
 *  that may list invites, so anything about this brand that carries a message.
 *  'brand': the brand's own details or its list entry, so only a message under
 *  an invite. Pure. */
export function findInvite(json: unknown, brandId: string, scope: 'list' | 'brand'): { message: string; sentAt: string | null } | null {
  let hit: { message: string; sentAt: string | null } | null = null
  const walk = (v: unknown, depth: number, path: string[]) => {
    if (hit || depth > 7) return
    if (Array.isArray(v)) { for (const x of v.slice(0, 500)) walk(x, depth + 1, path); return }
    if (!isObj(v)) return
    if (refsBrand(v, brandId)) { const m = messageIn(v, scope === 'brand'); if (m) { hit = m; return } }
    for (const [k, x] of Object.entries(v)) walk(x, depth + 1, [...path, k])
  }
  walk(json, 0, [])
  // A brand's details are about that brand as a whole, with no id beside the message.
  if (!hit && scope === 'brand' && isObj(json)) {
    const root = isObj(json.data) ? json.data : json
    if (!Array.isArray(root)) hit = messageIn(root, true, [], 4)
  }
  return hit
}

/** The answer's top level field names, for the team's report. Pure. */
export function topKeys(json: unknown): string[] {
  const root = isObj(json) && (isObj(json.data) || Array.isArray(json.data)) ? json.data : json
  if (Array.isArray(root)) return [`list of ${root.length}`, ...(isObj(root[0]) ? Object.keys(root[0]).slice(0, 14) : [])]
  return isObj(root) ? Object.keys(root).slice(0, 16) : []
}

const blank = (): InviteDetail => ({ message: null, sentAt: null, pay: null, from: null })

/** Read what each invited brand said: the invite lists first, once, then each
 *  brand still without words, its details and its list entry. SCOUT not
 *  answering stops the read, said as such. */
export async function readInviteDetails(invites: BrandFlags[], ask: TrybeAsk): Promise<InviteDetailsRead> {
  const want = invites.filter((f) => f.brandId).slice(0, INVITE_DETAIL_MAX)
  const byBrand: Record<string, InviteDetail> = {}
  for (const f of want) byBrand[f.brandId] = blank()
  const tried: InviteTry[] = []
  const missing = () => want.filter((f) => !byBrand[f.brandId].message)
  let gone = false
  const get = async (path: string) => {
    const r = await ask('GET', path).catch(() => ({ ok: false as const, error: 'SCOUT did not answer.' }))
    if (!r.ok) {
      const e = ('error' in r && r.error) || ''
      if (/SCOUT/i.test(e)) gone = true
      const status = 'status' in r ? r.status : undefined
      tried.push({ path, result: status && status < 500 ? 'refused' : 'failed', note: e || `TRYBE answered ${status ?? 'nothing'}`, keys: [] })
      return null
    }
    return r.json
  }

  for (const path of INVITE_LIST_PATHS) {
    if (gone || !missing().length) break
    const json = await get(path)
    if (json === null) continue
    let found = 0
    for (const f of missing()) {
      const m = findInvite(json, f.brandId, 'list')
      if (m) { byBrand[f.brandId] = { ...byBrand[f.brandId], ...m, from: path }; found++ }
    }
    tried.push({ path, result: found ? 'found' : 'nothing', note: found ? `${found} message${found === 1 ? '' : 's'} found` : 'Answered, with no message for these brands', keys: topKeys(json) })
  }

  for (const f of want) {
    for (const path of brandInvitePaths(f.brandId, f.name)) {
      if (gone) break
      const d = byBrand[f.brandId]
      const isSearch = !path.includes('/details')
      // The list entry is still read for what the brand pays.
      if (d.message && !isSearch) continue
      if (d.message && d.pay) continue
      const json = await get(path)
      if (json === null) continue
      const pay = isSearch ? (brandsNamed(json, f.name).find((b) => b.brandId === f.brandId)?.payText ?? null) : null
      const m = d.message ? null : findInvite(json, f.brandId, 'brand')
      byBrand[f.brandId] = { ...d, ...(m ? { ...m, from: path } : {}), pay: d.pay ?? pay }
      tried.push({ path, result: m ? 'found' : 'nothing', note: m ? `Message for ${f.name || 'the brand'} found` : `Answered, with no message for ${f.name || 'the brand'}${pay ? ` (pays ${pay})` : ''}`, keys: topKeys(json) })
    }
  }
  return { at: Date.now(), byBrand, tried }
}
