// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHERE YOU ALREADY STAND WITH A BRAND (Seb, 2026-12-05, on Star brands:
// "users that are already working with brands ... either don't show up, or
// if they show up ... a little badge that says already working with, or ...
// already requested and another badge already messaged").
//
// Read from the creator's own TRYBE through SCOUT, on the TRYBE page:
//   working   the brands in their TRYBE brand stats (they send it videos),
//   invited   TRYBE's own Pending Requests box (lib/trybe-invites-inbox),
//   requested TRYBE's brand list flags a request still waiting,
//   messaged  a chat with the brand in their TRYBE inbox (by its name, the
//             way Ready to send finds replies).
// Brands written to, sent or passed on through MVP already leave Star brands
// on the server. A source not read yet is said, never taken as "none".
// Pure, tested (scripts/test-trybe-standing.ts).

export type Standing = 'working' | 'invited' | 'requested' | 'messaged'

/** Most important first: the first one is the badge that leads. */
export const STANDING_ORDER: Standing[] = ['working', 'invited', 'requested', 'messaged']

export const STANDING_WORDS: Record<Standing, { label: string; why: string; color: string; bg: string }> = {
  working: { label: 'Already working with', why: 'You already send this brand videos on TRYBE.', color: '#15803D', bg: 'rgba(22,163,74,0.13)' },
  invited: { label: 'Invited you', why: 'This brand invited you on TRYBE: accept it on Invites instead of sending a request.', color: '#7C3AED', bg: 'rgba(124,58,237,0.12)' },
  requested: { label: 'Already requested', why: 'You asked this brand on TRYBE and it has not answered yet.', color: '#B45309', bg: 'rgba(180,83,9,0.12)' },
  messaged: { label: 'Already messaged', why: 'You have a chat with this brand in your TRYBE inbox.', color: '#2563EB', bg: 'rgba(37,99,235,0.11)' },
}

export interface StandingSources {
  /** Brand ids the creator works with on TRYBE; null when not read. */
  working: string[] | null
  /** Brand ids inviting the creator; null when not read. */
  invited: string[] | null
  /** Brand ids with the creator's request still waiting; null when not read. */
  requested: string[] | null
  /** The names of the creator's TRYBE chats; null when not read. */
  chats: string[] | null
}

/** A brand's name as its chat is named: case, "(DM)", "team" and "official" left out. Pure. */
export function chatKey(name: string): string {
  return name.toLowerCase().replace(/\(dm\)/g, ' ').replace(/[^a-z0-9()]+/g, ' ').replace(/\b(team|official)\b/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Every standing a brand has, most important first. A chat counts by the
 *  brand's whole name, a group chat named after it included. Pure. */
export function standingOf(b: { brand_id: string; name: string }, s: StandingSources): Standing[] {
  const out: Standing[] = []
  if (s.working?.includes(b.brand_id)) out.push('working')
  if (s.invited?.includes(b.brand_id)) out.push('invited')
  if (s.requested?.includes(b.brand_id)) out.push('requested')
  const key = chatKey(b.name)
  // A group chat named after the brand is its chat too ("Jack Abrahams (group)",
  // with its team in it; Seb, 2026-12-28): only the whole name counts.
  if (key.length >= 2 && s.chats?.some((c) => chatKey(c.replace(/\(group\)/gi, ' ')) === key)) out.push('messaged')
  return out
}

/** No new request for a brand you work with, that invited you, or that you
 *  already asked (one request each, as TRYBE allows). A chat alone does not
 *  stop one. Pure. */
export function noNewRequest(st: Standing[]): boolean {
  return st.includes('working') || st.includes('invited') || st.includes('requested')
}

/** The list with the brands you already work with left out (unless asked to
 *  show them), and how many were left out. Pure. */
export function withoutWorking<T extends { brand_id: string; name: string }>(brands: T[], of: (b: T) => Standing[], show: boolean): { shown: T[]; working: number } {
  const working = brands.filter((b) => of(b).includes('working')).length
  return { shown: show ? brands : brands.filter((b) => !of(b).includes('working')), working }
}

/** What was not read, in words, so a missing badge is never taken as "none". Pure. */
export function standingGaps(s: StandingSources): string | null {
  const gaps = [
    s.working == null ? 'the brands you work with' : null,
    s.invited == null ? 'your invites' : null,
    s.requested == null ? 'your requests' : null,
    s.chats == null ? 'your chats' : null,
  ].filter(Boolean) as string[]
  if (!gaps.length) return null
  const list = gaps.length === 1 ? gaps[0] : `${gaps.slice(0, -1).join(', ')} and ${gaps[gaps.length - 1]}`
  return `MVP has not read ${list} on TRYBE yet, so a brand there may show without its badge.`
}
