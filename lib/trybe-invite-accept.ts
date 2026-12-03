// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ACCEPT A BRAND'S INVITE FROM MVP (Seb, 2026-12-03: "be able to quickly
// accept those invites from different brands"). All of it seen in Seb's own
// Chrome on TRYBE (Network tab, 2026-12-03):
// - TRYBE's own Accept Invite button sends one request: PATCH
//   /backend/api/discovery/creators/me/invites/<invite id> with
//   { action: 'accept' }. TRYBE answered 200 and his invites went from 3 to 2.
// - The invite's id is the brand profile's `inviteRequestId`. Opening an
//   invite on TRYBE reads that profile: GET
//   /backend/api/discovery/brands/<brand id>/profiles/<profile id>?context=desktop,
//   whose data holds hasPendingInvite and inviteRequestId. The profile id is
//   the `id` of the brand's entry in TRYBE's brand list, which MVP reads for
//   the invites anyway (lib/trybe-invites), and that entry may carry the
//   inviteRequestId itself.
// SCOUT 1.62.1 reads that profile and sends the PATCH, only with that body.
//
// What it says is what happened: no open invite, TRYBE refused (in its own
// words), TRYBE said yes and the profile no longer shows the invite, or TRYBE
// said yes and it could not be read again. Never a success that was not seen.

import { refsBrand } from '@/lib/trybe-invite-detail'

/** Where the creator's own invites may be listed, each with its id: read only
 *  when the brand's profile could not give the id (never seen answering). */
export const INVITES_LIST_PATH = '/backend/api/discovery/creators/me/invites'
/** The one body TRYBE's own Accept Invite button sends. */
export const INVITE_ACCEPT_BODY = { action: 'accept' } as const
/** The address an invite is accepted at. Pure. */
export const inviteAcceptPath = (inviteId: string) => `${INVITES_LIST_PATH}/${inviteId}`

const ID_OK = /^[A-Za-z0-9-]{6,80}$/
/** The brand's profile, as TRYBE's own invite window reads it. Null for ids
 *  that are not ids. Pure. */
export const profilePath = (brandId: string, profileId: string) =>
  ID_OK.test(brandId) && ID_OK.test(profileId) ? `/backend/api/discovery/brands/${brandId}/profiles/${profileId}?context=desktop` : null

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')

/** What a brand's profile says about its invite: still open or not (null
 *  when it does not say), and the invite's id. Pure. */
export function readProfileInvite(json: unknown): { pending: boolean | null; inviteId: string | null } {
  const d = isObj(json) && isObj(json.data) ? json.data : isObj(json) ? json : null
  if (!d) return { pending: null, inviteId: null }
  const id = str(d.inviteRequestId)
  return { pending: d.hasPendingInvite === true ? true : d.hasPendingInvite === false ? false : null, inviteId: ID_OK.test(id) ? id : null }
}

const ID_KEY = /^(id|_id|invite_?id|invitation_?id|invite_?request_?id)$/i
/** An invite TRYBE already settled: not one to accept. */
const SETTLED = /accept|declin|reject|expire|cancel|withdraw/i

/** The id of the brand's open invite in a list of the creator's invites: the
 *  entry about that brand, never the brand's own id, never a settled one.
 *  Null when the list holds none. Pure. */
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
  | { ok: false; why: 'no-read' | 'no-id' | 'not-open' | 'refused' | 'still-open'; said: string; inviteId?: string }

type Answer = { ok: boolean; status?: number; json?: unknown; error?: string }
type Ask = (method: 'GET' | 'PATCH', path: string, body?: unknown) => Promise<Answer>

/** Accept one brand's invite: its id from the brand's profile (or the list
 *  entry, or the creator's invites), TRYBE's own Accept sent once, then the
 *  profile read again to see the invite gone. Never throws. */
export async function acceptInvite(o: { brandId: string; name: string; profileId?: string | null; inviteId?: string | null; ask: Ask }): Promise<AcceptResult> {
  const name = o.name || 'the brand'
  const get = (path: string): Promise<Answer> => o.ask('GET', path).catch(() => ({ ok: false, error: 'SCOUT did not answer.' }))
  const words = (r: Answer) => r.error || `TRYBE answered ${r.status ?? 'nothing'}`
  const profile = o.profileId ? profilePath(o.brandId, o.profileId) : null
  let inviteId = o.inviteId && ID_OK.test(o.inviteId) ? o.inviteId : null
  let readFailed: string | null = null

  // The brand's profile first: it says whether the invite is still open, and its id now.
  if (profile) {
    const r = await get(profile)
    if (r.ok) {
      const p = readProfileInvite(r.json)
      if (p.pending === false) return { ok: false, why: 'not-open', said: `TRYBE no longer shows an open invite from ${name}. It may be accepted or declined already. Nothing was sent.` }
      inviteId = p.inviteId ?? inviteId
    } else readFailed = words(r)
  }
  // Then the creator's own invites, only when nothing else gave the id.
  if (!inviteId) {
    const r = await get(INVITES_LIST_PATH)
    if (r.ok) inviteId = findInviteId(r.json, o.brandId)
    else readFailed = readFailed ?? words(r)
  }
  if (!inviteId) {
    return readFailed
      ? { ok: false, why: 'no-read', said: `MVP could not read ${name}'s invite on TRYBE (${readFailed}). Nothing was accepted.` }
      : { ok: false, why: 'no-id', said: `MVP could not find the id of ${name}'s invite on TRYBE. Press Check again, then Accept, or open it on TRYBE. Nothing was sent.` }
  }

  const r = await o.ask('PATCH', inviteAcceptPath(inviteId), INVITE_ACCEPT_BODY).catch(() => ({ ok: false, error: 'SCOUT did not answer, so MVP cannot tell whether TRYBE got it. Check TRYBE before pressing again.' } as Answer))
  const saidNo = isObj(r.json) && r.json.success === false
  if (!r.ok || saidNo) {
    const why = isObj(r.json) && typeof r.json.message === 'string' ? r.json.message.slice(0, 160) : words(r)
    return { ok: false, why: 'refused', inviteId, said: `TRYBE did not accept it: ${why}` }
  }

  // Read back: the profile no longer showing the invite is the proof.
  if (!profile) return { ok: true, inviteId, checked: 'not-read' }
  const after = await get(profile)
  if (!after.ok) return { ok: true, inviteId, checked: 'not-read' }
  const p = readProfileInvite(after.json)
  if (p.pending === true) return { ok: false, why: 'still-open', inviteId, said: `TRYBE answered yes, but still shows ${name}'s invite as open. Check it on TRYBE.` }
  return { ok: true, inviteId, checked: p.pending === false ? 'gone' : 'not-read' }
}
