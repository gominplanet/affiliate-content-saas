// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A BRAND'S OWN TRYBE CHAT, GROUP CHATS INCLUDED (Seb, 2026-12-28: "it says
// that I do not have a chat with Jack Abrahams ... But I do have a chat with
// Jack Abrahams. And if I open it, it's there"). TRYBE names a chat with more
// than two people in it "<Brand> (group)": a brand's chat with its team, or
// with both members of a creator pair, is one. MVP left out every group so it
// would never post into a creators' room ("Audien Creator Vault", 400
// creators), and so it missed the brand's own chat. Now a group named exactly
// after the brand is its chat, unless TRYBE says it has more than
// ROOM_MEMBERS people in it. A name that only looks like the brand's is
// offered to the member to pick, never used by itself. Pure, no imports.

export interface ChatLike { id: string; name: string; at: number; raw?: unknown }

/** More people than this in a group: a room of creators, not the brand's chat. */
export const ROOM_MEMBERS = 12

export function isGroupName(name: string): boolean {
  return /\(group\)/i.test(name)
}

/** A chat's or brand's name for matching: case, "(group)", "(DM)", "team"
 *  and "official" left out. */
export function chatNameKey(name: string): string {
  return name.toLowerCase().replace(/\((group|dm)\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').replace(/\b(team|official)\b/g, ' ').replace(/\s+/g, ' ').trim()
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** How many people TRYBE says are in the chat, or null when it does not say. */
export function memberCount(raw: unknown): number | null {
  if (!isObj(raw)) return null
  for (const o of [raw, raw.channel, raw.data].filter(isObj)) {
    for (const k of ['memberCount', 'membersCount', 'member_count', 'members_count', 'participantCount', 'participantsCount', 'participant_count', 'participants_count', 'usersCount', 'numMembers']) {
      const n = Number(o[k])
      if (typeof o[k] !== 'boolean' && Number.isFinite(n) && n > 0) return Math.floor(n)
    }
    for (const k of ['members', 'participants', 'users', 'memberIds', 'member_ids']) {
      const v = o[k]
      if (Array.isArray(v) && v.length) return v.length
    }
  }
  return null
}

/** A group with more than ROOM_MEMBERS people: a creators' room. */
export function isRoom(c: ChatLike): boolean {
  const n = memberCount(c.raw)
  return isGroupName(c.name) && n != null && n > ROOM_MEMBERS
}

/** The brand's chat: its whole name, a DM or a group, never a creators'
 *  room. The latest one wins. */
export function brandChat<T extends ChatLike>(brand: string, convos: T[]): T | null {
  const b = chatNameKey(brand)
  if (b.length < 2) return null
  return convos.filter((c) => !isRoom(c) && chatNameKey(c.name) === b).sort((x, y) => y.at - x.at)[0] || null
}

/** Chats whose name holds the brand's name, or the other way round ("Jack
 *  Abrahams Wallets"), for the member to pick from. Never used without a
 *  press. Rooms and the exact match are left out. */
export function nearChats<T extends ChatLike>(brand: string, convos: T[], max = 5): T[] {
  const b = chatNameKey(brand)
  if (b.length < 3) return []
  const words = (t: string) => ` ${t} `
  return convos.filter((c) => {
    const k = chatNameKey(c.name)
    if (k.length < 3 || k === b || isRoom(c)) return false
    return words(k).includes(words(b)) || words(b).includes(words(k))
  }).sort((x, y) => y.at - x.at).slice(0, max)
}

// SUGGEST A REPLY AND ASK ABOUT ADS IN A BRAND'S GROUP CHAT (Seb,
// 2026-12-28: "yes do it there too"). In the Inbox the open chat has no brand
// name to match, so a group chat counts as the brand's when TRYBE says it has
// ROOM_MEMBERS people or fewer; when TRYBE does not say, when its name does
// not read as a creators' room and the messages read show FEW_SENDERS people
// or fewer besides the member. Anything else stays a room: a reply there goes
// to every creator in it.
export const FEW_SENDERS = 4
const ROOM_WORDS = /\b(creators?|community|vault|club|squad|lounge|collective|program|ambassadors?|affiliates?|insiders?|hub|tribe|trybe|members|news|announcements?|tips)\b/i

/** Whether the open chat is a brand's chat, not a room. `others`: who wrote
 *  each message read that is not the member's (an id, else a name). */
export function brandGroupChat(c: ChatLike, others: string[]): boolean {
  if (!isGroupName(c.name)) return true
  const n = memberCount(c.raw)
  if (n != null) return n <= ROOM_MEMBERS
  if (ROOM_WORDS.test(c.name.replace(/\(group\)/gi, ' '))) return false
  const people = new Set(others.map((x) => x.trim().toLowerCase()).filter(Boolean))
  return people.size > 0 && people.size <= FEW_SENDERS
}

