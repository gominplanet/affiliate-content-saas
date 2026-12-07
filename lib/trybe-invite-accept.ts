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
// DECLINE (SCOUT 1.65.0; Seb, 2026-12-07: "message the brand back from their
// invite here or reject"): TRYBE's own Decline, seen in Seb's Chrome the same
// day, goes to the same address with { action: 'decline' }. Sent the same
// way and said the same way: declined only when TRYBE's box no longer lists it.
//
// What it says is what happened: no open invite (nothing sent), TRYBE refused
// (in its own words), TRYBE said yes and the invite left the box, or TRYBE
// said yes and the box could not be read again. Never a success not seen.

import { TRYBE_INVITES_INBOX_PATH, readInboxInvites, type InboxInvite } from '@/lib/trybe-invites-inbox'

/** The one body TRYBE's own Accept Invite button sends. */
export const INVITE_ACCEPT_BODY = { action: 'accept' } as const
/** The one body TRYBE's own Decline button sends (seen 2026-12-07). */
export const INVITE_DECLINE_BODY = { action: 'decline' } as const
/** Accept or decline: the two answers TRYBE's own buttons send. */
export type InviteAnswer = 'accept' | 'decline'
const BODY: Record<InviteAnswer, { action: InviteAnswer }> = { accept: INVITE_ACCEPT_BODY, decline: INVITE_DECLINE_BODY }
const DONE: Record<InviteAnswer, string> = { accept: 'accepted', decline: 'declined' }
/** The address an invite is accepted at. Pure. */
export const inviteAcceptPath = (inviteId: string) => `/backend/api/discovery/creators/me/invites/${inviteId}`

export type AcceptResult =
  | { ok: true; inviteId: string; checked: 'gone' | 'not-read' }
  | { ok: false; why: 'no-read' | 'not-open' | 'refused' | 'still-open' | 'not-sent' | 'unknown'; said: string; inviteId?: string }

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
type Answer = { ok: boolean; status?: number; json?: unknown; error?: string }
type Ask = (method: 'GET' | 'PATCH', path: string, body?: unknown) => Promise<Answer>

/** Why no answer came back from TRYBE, in a few plain words. Pure. */
function heardOf(r: Answer): string {
  const e = String(r.error || '')
  if (e === 'timeout') return 'SCOUT ran out of time waiting for TRYBE'
  if (/connection to TRYBE dropped/i.test(e)) return 'the connection to TRYBE dropped'
  return e.replace(/[.\s]+$/, '').slice(0, 160) || 'no answer came back'
}

/** The open invite from this brand (or with this id) in TRYBE's box. Pure. */
export function openInvite(invites: InboxInvite[], o: { brandId: string; inviteId?: string | null }): InboxInvite | null {
  return invites.find((i) => (o.inviteId && i.inviteId === o.inviteId) || (o.brandId && i.brandId === o.brandId)) ?? null
}

/** Accept one brand's invite: TRYBE's box read for the open invite, TRYBE's
 *  own Accept sent once to its id, the box read again to see it gone. Never
 *  throws. */
export function acceptInvite(o: { brandId: string; name: string; inviteId?: string | null; ask: Ask }): Promise<AcceptResult> {
  return answerInvite({ ...o, answer: 'accept' })
}

/** Decline one brand's invite the same way, with TRYBE's own Decline. Never throws. */
export function declineInvite(o: { brandId: string; name: string; inviteId?: string | null; ask: Ask }): Promise<AcceptResult> {
  return answerInvite({ ...o, answer: 'decline' })
}

async function answerInvite(o: { brandId: string; name: string; inviteId?: string | null; ask: Ask; answer: InviteAnswer }): Promise<AcceptResult> {
  const name = o.name || 'the brand'
  const done = DONE[o.answer]
  const get = (): Promise<Answer> => o.ask('GET', TRYBE_INVITES_INBOX_PATH).catch(() => ({ ok: false, error: 'SCOUT did not answer.' }))
  const words = (r: Answer) => r.error || `TRYBE answered ${r.status ?? 'nothing'}`

  const before = await get()
  const box = before.ok ? readInboxInvites(before.json) : null
  if (!box) return { ok: false, why: 'no-read', said: `MVP could not read your invites on TRYBE (${before.ok ? 'TRYBE answered in a way MVP does not know' : words(before)}). Nothing was ${done}.` }
  const inv = openInvite(box.invites, o)
  if (!inv) return { ok: false, why: 'not-open', said: `TRYBE no longer shows an open invite from ${name}. It may be accepted or declined already. Nothing was sent.` }

  const r = await o.ask('PATCH', inviteAcceptPath(inv.inviteId), BODY[o.answer]).catch(() => ({ ok: false, error: 'SCOUT did not answer' } as Answer))
  const saidNo = isObj(r.json) && r.json.success === false
  // TRYBE'S OWN ANSWER is a status from TRYBE, or its { success: false }.
  const trybeAnswered = saidNo || (typeof r.status === 'number' && r.status > 0)
  // SCOUT itself would not send it (an older SCOUT): nothing went to TRYBE.
  if (!r.ok && !trybeAnswered && r.error === 'not-allowed') return { ok: false, why: 'not-sent', inviteId: inv.inviteId, said: `SCOUT did not send it: this SCOUT cannot ${o.answer} invites yet. Nothing was sent to TRYBE.` }
  if (trybeAnswered && (!r.ok || saidNo)) {
    const why = isObj(r.json) && typeof r.json.message === 'string' ? r.json.message.slice(0, 160) : words(r)
    return { ok: false, why: 'refused', inviteId: inv.inviteId, said: `TRYBE did not ${o.answer} it: ${why}` }
  }
  // NO ANSWER IS NOT A NO (review 2026-12-07): SCOUT ran out of time, the
  // connection dropped, or SCOUT did not answer. The request may have reached
  // TRYBE, so TRYBE's box is read again and what it shows is said.
  if (!r.ok) {
    const heard = heardOf(r)
    const press = o.answer === 'accept' ? 'Accept' : 'Decline'
    const again = await get()
    const box3 = again.ok ? readInboxInvites(again.json) : null
    if (!box3) return { ok: false, why: 'unknown', inviteId: inv.inviteId, said: `MVP did not get TRYBE's answer (${heard}) and could not read your invites again, so it cannot tell whether ${name}'s invite was ${done}. Check it on TRYBE before pressing ${press} again.` }
    if (box3.invites.some((i) => i.inviteId === inv.inviteId)) return { ok: false, why: 'unknown', inviteId: inv.inviteId, said: `MVP did not get TRYBE's answer (${heard}). TRYBE still shows ${name}'s invite as open, so it is not ${done} yet. SCOUT may still be sending it: press Check again in a minute before pressing ${press} again.` }
    return { ok: true, inviteId: inv.inviteId, checked: 'gone' }
  }

  // Read back: the invite gone from TRYBE's box is the proof.
  const after = await get()
  const box2 = after.ok ? readInboxInvites(after.json) : null
  if (!box2) return { ok: true, inviteId: inv.inviteId, checked: 'not-read' }
  if (box2.invites.some((i) => i.inviteId === inv.inviteId)) return { ok: false, why: 'still-open', inviteId: inv.inviteId, said: `TRYBE answered yes, but still shows ${name}'s invite as open. Check it on TRYBE.` }
  return { ok: true, inviteId: inv.inviteId, checked: 'gone' }
}
