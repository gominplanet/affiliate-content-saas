// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE CREATOR'S INVITES, AS TRYBE'S OWN PENDING REQUESTS BOX READS THEM (seen
// in Seb's Chrome, 2026-12-03). TRYBE's Discover Brands page fills its
// "Pending Requests: 2 Invites, 181 Requested" box from one request:
//   GET /backend/api/discovery/creators/me/inbox
//   -> { success, data: { invites: [{ id, type: 'BRAND_INVITE', status: 'PENDING', ...brand }],
//        requested: [{ id, type: 'CREATOR_REQUEST', status: 'PENDING', ... }], inquiries: [],
//        totals: { invites: 2, requested: 181, inquiries: 0 }, hasUnread: {...} } }
// TRYBE's brand list did not flag those invites (MVP read all 129 pages and
// found none while TRYBE showed 2), so this is where invites are read now:
// one request, which SCOUT already reads, instead of 129 pages.
//
// Each invite's id is what TRYBE's own Accept sends its PATCH to
// (lib/trybe-invite-accept). Field names beyond those seen are looked for by
// what they say; a field not found is left out, never made up.

export const TRYBE_INVITES_INBOX_PATH = '/backend/api/discovery/creators/me/inbox'

export interface InboxInvite {
  /** The invite's own id: TRYBE's Accept goes to it. */
  inviteId: string
  /** The brand's id, when the invite says (MVP's read of the brand, scripts). */
  brandId: string
  name: string
  /** The brand's own words with the invite, when MVP can find them. */
  message: string | null
  /** What it pays, as TRYBE words it ("10% of GMV (Videos only)"), when found. */
  pay: string | null
  sentAt: string | null
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')
const ID_OK = /^[A-Za-z0-9-]{6,80}$/
const MSG = /^(message|invite_?message|invitation_?message|personal_?message|custom_?message|note|pitch|intro_?message)$/i
const DATE = /^(created_?at|sent_?at|invited_?at)$/i
/** A pay line as TRYBE writes it: "10% of GMV", "11.5% of sales", "$20 per video". */
const PAY = /\d(?:\.\d+)?\s*%\s*of\s+\w|\$\s?\d[\d,.]*\s*(?:per|\/)\s*\w/i

/** The first value under a key `key` matches, here or a level or two down,
 *  never inside the brand itself (whose description is not the brand's
 *  message to the creator). Pure. */
function find(o: Obj, key: RegExp, depth = 2): string | null {
  for (const [k, v] of Object.entries(o)) if (key.test(k) && typeof v === 'string' && v.trim().length >= 2) return v.replace(/\s+/g, ' ').trim()
  if (depth <= 0) return null
  for (const [k, v] of Object.entries(o)) if (isObj(v) && !/^brand$/i.test(k)) { const x = find(v, key, depth - 1); if (x) return x }
  return null
}
/** The first pay line anywhere in the invite (its program, its offer). Pure. */
function payIn(v: unknown, depth = 3): string | null {
  if (typeof v === 'string') return PAY.test(v) && v.length <= 120 ? v.replace(/\s+/g, ' ').trim() : null
  if (depth < 0) return null
  if (Array.isArray(v)) { for (const x of v.slice(0, 20)) { const p = payIn(x, depth - 1); if (p) return p } return null }
  if (isObj(v)) for (const [k, x] of Object.entries(v)) { if (/description|message|note|pitch/i.test(k)) continue; const p = payIn(x, depth - 1); if (p) return p }
  return null
}

/** TRYBE's answer read into the open invites, and TRYBE's own count. Null
 *  when the answer is not the shape seen (never "no invites" by mistake). Pure. */
export function readInboxInvites(json: unknown): { invites: InboxInvite[]; total: number | null } | null {
  const d = isObj(json) && isObj(json.data) ? json.data : isObj(json) && Array.isArray(json.invites) ? json : null
  if (!d || !Array.isArray(d.invites)) return null
  const invites: InboxInvite[] = []
  for (const raw of d.invites.slice(0, 200)) {
    if (!isObj(raw)) continue
    const status = str(raw.status), type = str(raw.type)
    if (status && !/pending/i.test(status)) continue
    if (type && !/invite/i.test(type)) continue
    const inviteId = str(raw.id)
    if (!ID_OK.test(inviteId)) continue
    const brand = isObj(raw.brand) ? raw.brand : null
    const brandId = str(raw.brandId ?? raw.brand_id ?? brand?.id)
    invites.push({
      inviteId,
      brandId: ID_OK.test(brandId) ? brandId : '',
      name: str(brand?.name ?? brand?.brandName ?? raw.brandName ?? raw.name).slice(0, 120),
      message: find(raw, MSG)?.slice(0, 1500) ?? null,
      pay: payIn(raw),
      sentAt: find(raw, DATE, 0),
    })
  }
  const t = isObj(d.totals) ? Number(d.totals.invites) : NaN
  return { invites, total: Number.isFinite(t) ? t : null }
}
