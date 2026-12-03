// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ACCEPT A BRAND'S INVITE FROM MVP (Seb, 2026-12-03: "be able to quickly
// accept those invites from different brands"). Seen in Seb's own Chrome on
// TRYBE (Network tab, 2026-12-03), TRYBE's own Accept Invite button sends one
// request: PATCH /backend/api/discovery/creators/me/invites/<invite id> with
// { action: 'accept' }, and TRYBE answered 200 (the invites went from 3 to 2).
// The invite's id is not the brand's id, so it is looked up first in the
// creator's own invites (/backend/api/discovery/creators/me/invites, which
// SCOUT already reads). SCOUT 1.62.0 sends the PATCH, and only with that body.
//
// What it says is what happened: no id found, TRYBE refused, TRYBE said yes,
// and whether TRYBE still lists the invite afterwards. Never a success that
// was not seen.

import { refsBrand } from '@/lib/trybe-invite-detail'

/** Where the creator's own invites are listed, each with its id. */
export const INVITES_LIST_PATH = '/backend/api/discovery/creators/me/invites'
/** The one body TRYBE's own Accept Invite button sends. */
export const INVITE_ACCEPT_BODY = { action: 'accept' } as const
/** The address an invite is accepted at. Pure. */
export const inviteAcceptPath = (inviteId: string) => `${INVITES_LIST_PATH}/${inviteId}`

const ID_OK = /^[A-Za-z0-9-]{6,80}$/
const ID_KEY = /^(id|_id|invite_?id|invitation_?id)$/i
/** An invite TRYBE already settled: not one to accept. */
const SETTLED = /accept|declin|reject|expire|cancel|withdraw/i

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')

/** The id of the brand's pending invite in TRYBE's list of the creator's
 *  invites: the entry about that brand (its brandId, or a brand inside it),
 *  never the brand's own id, never one TRYBE marks as settled. Null when
 *  the list holds none. Pure. */
export function findInviteId(json: unknown, brandId: string): string | null {
  let hit: string | null = null
  const walk = (v: unknown, depth: number) => {
    if (hit || depth > 6) return
    if (Array.isArray(v)) { for (const x of v.slice(0, 500)) walk(x, depth + 1); return }
    if (!isObj(v)) return
    if (refsBrand(v, brandId)) {
      const status = str(v.status ?? v.state)
      const id = Object.entries(v).find(([k, x]) => ID_KEY.test(k) && ID_OK.test(str(x)) && str(x) !== brandId)?.[1]
      if (id && !(status && SETTLED.test(status))) { hit = str(id); return }
    }
    for (const x of Object.values(v)) walk(x, depth + 1)
  }
  walk(json, 0)
  return hit
}

export type AcceptResult =
  | { ok: true; inviteId: string; checked: 'gone' | 'not-read' }
  | { ok: false; why: 'no-list' | 'no-id' | 'refused' | 'still-listed'; said: string; inviteId?: string }

type Ask = (method: 'GET' | 'PATCH', path: string, body?: unknown) => Promise<{ ok: boolean; status?: number; json?: unknown; error?: string }>

/** Accept one brand's invite: find its id, send TRYBE's own Accept, then
 *  read the list again to see it gone. Never throws. */
export async function acceptInvite(o: { brandId: string; name: string; ask: Ask }): Promise<AcceptResult> {
  const name = o.name || 'the brand'
  const failed = (r: { status?: number; error?: string }) => r.error || `TRYBE answered ${r.status ?? 'nothing'}`
  const list = await o.ask('GET', INVITES_LIST_PATH).catch(() => ({ ok: false, error: 'SCOUT did not answer.' } as { ok: boolean; status?: number; error?: string; json?: unknown }))
  if (!list.ok) return { ok: false, why: 'no-list', said: `MVP could not read your invites on TRYBE (${failed(list)}). Nothing was accepted.` }
  const inviteId = findInviteId(list.json, o.brandId)
  if (!inviteId) return { ok: false, why: 'no-id', said: `TRYBE's list of your invites has no open invite from ${name}. It may be accepted already. Nothing was sent.` }
  const r = await o.ask('PATCH', inviteAcceptPath(inviteId), INVITE_ACCEPT_BODY).catch(() => ({ ok: false, error: 'SCOUT did not answer.' } as { ok: boolean; status?: number; error?: string; json?: unknown }))
  const said = isObj(r.json) && r.json.success === false
  if (!r.ok || said) {
    const words = isObj(r.json) && typeof r.json.message === 'string' ? r.json.message.slice(0, 160) : failed(r)
    return { ok: false, why: 'refused', inviteId, said: `TRYBE did not accept it: ${words}` }
  }
  const after = await o.ask('GET', INVITES_LIST_PATH).catch(() => null)
  if (!after || !after.ok) return { ok: true, inviteId, checked: 'not-read' }
  if (findInviteId(after.json, o.brandId) === inviteId) return { ok: false, why: 'still-listed', inviteId, said: `TRYBE answered yes, but still lists ${name}'s invite as open. Check it on TRYBE.` }
  return { ok: true, inviteId, checked: 'gone' }
}
