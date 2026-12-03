// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ACCEPT A BRAND'S INVITE FROM MVP (Seb, 2026-12-03: "be able to quickly
// accept those invites from different brands"). All of it seen in Seb's own
// Chrome on TRYBE (Network tab, 2026-12-03):
// - TRYBE's own Accept Invite button sends one request: PATCH
//   /backend/api/discovery/creators/me/invites/<invite id> with
//   { action: 'accept' }. TRYBE answered 200 and his invites went from 3 to 2.
// - The invite's id is the `id` of the invite in TRYBE's Pending Requests box
//   (/backend/api/discovery/creators/me/inbox, lib/trybe-invites-inbox):
//   EFLAME DETECTIVE's is ce3c1c59-..., the same id its brand profile names
//   as inviteRequestId.
// SCOUT 1.62.1 sends the PATCH, and only with that body.
//
// What it says is what happened: no open invite (nothing sent), TRYBE refused
// (in its own words), TRYBE said yes and the invite left the box, or TRYBE
// said yes and the box could not be read again. Never a success not seen.

import { TRYBE_INVITES_INBOX_PATH, readInboxInvites, type InboxInvite } from '@/lib/trybe-invites-inbox'

/** The one body TRYBE's own Accept Invite button sends. */
export const INVITE_ACCEPT_BODY = { action: 'accept' } as const
/** The address an invite is accepted at. Pure. */
export const inviteAcceptPath = (inviteId: string) => `/backend/api/discovery/creators/me/invites/${inviteId}`

export type AcceptResult =
  | { ok: true; inviteId: string; checked: 'gone' | 'not-read' }
  | { ok: false; why: 'no-read' | 'not-open' | 'refused' | 'still-open'; said: string; inviteId?: string }

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
type Answer = { ok: boolean; status?: number; json?: unknown; error?: string }
type Ask = (method: 'GET' | 'PATCH', path: string, body?: unknown) => Promise<Answer>

/** The open invite from this brand (or with this id) in TRYBE's box. Pure. */
export function openInvite(invites: InboxInvite[], o: { brandId: string; inviteId?: string | null }): InboxInvite | null {
  return invites.find((i) => (o.inviteId && i.inviteId === o.inviteId) || (o.brandId && i.brandId === o.brandId)) ?? null
}

/** Accept one brand's invite: TRYBE's box read for the open invite, TRYBE's
 *  own Accept sent once to its id, the box read again to see it gone. Never
 *  throws. */
export async function acceptInvite(o: { brandId: string; name: string; inviteId?: string | null; ask: Ask }): Promise<AcceptResult> {
  const name = o.name || 'the brand'
  const get = (): Promise<Answer> => o.ask('GET', TRYBE_INVITES_INBOX_PATH).catch(() => ({ ok: false, error: 'SCOUT did not answer.' }))
  const words = (r: Answer) => r.error || `TRYBE answered ${r.status ?? 'nothing'}`

  const before = await get()
  const box = before.ok ? readInboxInvites(before.json) : null
  if (!box) return { ok: false, why: 'no-read', said: `MVP could not read your invites on TRYBE (${before.ok ? 'TRYBE answered in a way MVP does not know' : words(before)}). Nothing was accepted.` }
  const inv = openInvite(box.invites, o)
  if (!inv) return { ok: false, why: 'not-open', said: `TRYBE no longer shows an open invite from ${name}. It may be accepted or declined already. Nothing was sent.` }

  const r = await o.ask('PATCH', inviteAcceptPath(inv.inviteId), INVITE_ACCEPT_BODY).catch(() => ({ ok: false, error: 'SCOUT did not answer, so MVP cannot tell whether TRYBE got it. Check TRYBE before pressing again.' } as Answer))
  const saidNo = isObj(r.json) && r.json.success === false
  if (!r.ok || saidNo) {
    const why = isObj(r.json) && typeof r.json.message === 'string' ? r.json.message.slice(0, 160) : words(r)
    return { ok: false, why: 'refused', inviteId: inv.inviteId, said: `TRYBE did not accept it: ${why}` }
  }

  // Read back: the invite gone from TRYBE's box is the proof.
  const after = await get()
  const box2 = after.ok ? readInboxInvites(after.json) : null
  if (!box2) return { ok: true, inviteId: inv.inviteId, checked: 'not-read' }
  if (box2.invites.some((i) => i.inviteId === inv.inviteId)) return { ok: false, why: 'still-open', inviteId: inv.inviteId, said: `TRYBE answered yes, but still shows ${name}'s invite as open. Check it on TRYBE.` }
  return { ok: true, inviteId: inv.inviteId, checked: 'gone' }
}
