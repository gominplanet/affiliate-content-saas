// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE ONLY TRYBE REQUESTS THE APP MAKES. MVP Creator Studio is for making
// videos and sending them to brands the creator already works with, so this
// is SCOUT's list (extension/background.js TRYBE_API_ALLOW) cut down to that:
// reading the creator's own brands, briefs and products, and TRYBE's own
// submission upload. No requests to join, no chats, no invites. A page that
// asks for anything else is refused with 'not-allowed' before TRYBE is touched.

const ID = '[A-Za-z0-9-]{6,80}'
const Q = '(\\?[\\w=&%.,-]*)?'
const re = (s: string) => new RegExp(`^${s}$`)

export const TRYBE_APP_ALLOW: Array<{ method: string; re: RegExp }> = [
  // The creator's brands, with their totals (the brand picker).
  { method: 'GET', re: re(`/backend/api/creator/v2/brands/stats${Q}`) },
  { method: 'GET', re: re(`/backend/api/creator/v2/brands/${ID}/(details|products|products/samples|submissions|earnings)${Q}`) },
  { method: 'GET', re: re(`/backend/api/creator/v2/submissions/${ID}/script`) },
  { method: 'GET', re: re(`/backend/api/public/brand/${ID}(/products)?`) },
  // TRYBE's own submission upload: a link (or one per part), the finish, the read back.
  { method: 'POST', re: re('/backend/api/creator/submissions/upload-url') },
  { method: 'POST', re: re('/backend/api/creator/submissions/multipart/(initiate|part-url|complete|abort)') },
  { method: 'POST', re: re(`/backend/api/creator/submissions/${ID}/complete`) },
  { method: 'GET', re: re(`/backend/api/creator/submissions${Q}`) },
  // A half-sent submission taken back.
  { method: 'DELETE', re: re(`/backend/api/creator/submissions/${ID}`) },
]

export function trybeAllowed(method: string, path: string, body: unknown): boolean {
  const m = String(method || '').toUpperCase()
  const p = String(path || '')
  if (!TRYBE_APP_ALLOW.some((a) => a.method === m && a.re.test(p))) return false
  if (m === 'GET' && body != null) return false
  if (body != null && JSON.stringify(body).length > 20000) return false
  return true
}
