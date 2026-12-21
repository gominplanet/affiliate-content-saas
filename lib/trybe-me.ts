// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHO YOU ARE ON TRYBE, FROM YOUR OWN CHATS (overnight audit, 2026-12-21).
// MVP told a member's own messages from a brand's by the ids in TRYBE's
// profile (Seb, 2026-10-07). TRYBE's profile address now answers 404 (Seb's
// check, 2026-12-21), so those ids are gone: every message of the member's
// then read as nobody's, showed on the brand's side of the Inbox, and was
// handed to Script writer and Save brand info as if the brand had said it.
//
// In one-to-one chats each brand writes with its own people, and the member
// is the one person writing in many different brands' chats. So the sender
// who wrote last in the most one-to-one chats is the member, but only when
// that is clear: in at least 3 chats, twice as many as anyone else, and at
// least a fifth of the chats whose last sender is known. Otherwise no one:
// an unknown sender is better than a brand's words shown as the member's.
// Group chats, where other creators write, are left out. Pure, no imports.

export interface ChatLastSender {
  /** The chat's own id. */
  chatId: string
  /** The chat's name: a group chat is named "... (group)". */
  name: string
  /** Every id the last message's sender carries (id, userId, ...). */
  senderIds: string[]
}

export const ME_MIN_CHATS = 3

/** The ids of the member, from who wrote last in their own chats, or none
 *  when that is not clear. Pure. */
export function meFromChats(chats: ChatLastSender[]): string[] {
  // One sender may carry several ids: the ids seen together are one person.
  const people: Array<{ ids: Set<string>; chats: Set<string> }> = []
  let known = 0
  for (const c of chats) {
    if (!c.chatId || /\(group\)/i.test(c.name)) continue
    const ids = c.senderIds.map(String).filter((id) => id.length >= 4)
    if (!ids.length) continue
    known++
    let p = people.find((x) => ids.some((id) => x.ids.has(id)))
    if (!p) { p = { ids: new Set(), chats: new Set() }; people.push(p) }
    for (const id of ids) p.ids.add(id)
    p.chats.add(c.chatId)
  }
  const ranked = [...people].sort((a, b) => b.chats.size - a.chats.size)
  const top = ranked[0]
  if (!top) return []
  const next = ranked[1]?.chats.size ?? 0
  const n = top.chats.size
  if (n < ME_MIN_CHATS || n < 2 * next || n * 5 < known) return []
  return Array.from(top.ids)
}
