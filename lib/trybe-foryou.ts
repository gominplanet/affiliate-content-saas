// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// FOR YOU, ONE BRAND AT A TIME (Seb, 2026-11-30, from Huntr). What the deck
// holds and what a swipe means, kept here so it is tested
// (scripts/test-trybe-huntr-six.ts). The card itself is
// components/labs/TrybeForYou.tsx.

export type DeckMove = 'request' | 'pass' | 'star'

/** How far a card must move before a swipe counts, in pixels. */
export const SWIPE_PX = 80

/** Statuses that keep a brand out of the deck: already written, sent,
 *  joined, passed, removed, or judged not a fit for this search. */
const OFF_DECK = new Set(['drafted', 'sending', 'sent', 'already', 'failed', 'removed', 'skipped', 'not_fit'])

/** The brands for the deck, in the list's own order: the ones you have not
 *  messaged, joined or passed on yet. Pure. */
export function deckOf<T extends { status: string | null; standing?: string }>(brands: T[]): T[] {
  return brands.filter((b) => !OFF_DECK.has(String(b.status || '')) && (b.standing == null || b.standing === 'untouched'))
}

/** What a drag of the card means: right requests, left passes, up stars,
 *  anything shorter than SWIPE_PX nothing. Up wins only when the drag is
 *  more up than sideways. Pure. */
export function swipeOf(dx: number, dy: number): DeckMove | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null
  if (-dy >= SWIPE_PX && Math.abs(dy) > Math.abs(dx)) return 'star'
  if (dx >= SWIPE_PX) return 'request'
  if (dx <= -SWIPE_PX) return 'pass'
  return null
}
