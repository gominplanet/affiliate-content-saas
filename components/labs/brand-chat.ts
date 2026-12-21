// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE BRAND'S CHAT, READ THROUGH SCOUT (lib/studio-chat). Used by the Video
// Builder's rules step, by Script writer (Seb, 2026-12-02: "the scripts are
// able to be influenced by the latest information in the chat") and by Save
// brand info to memory (Seb, 2026-12-02: "a button that sends to memory all
// the brand's information"): the chat with a brand found on TRYBE in the
// creator's own Chrome, and the brand's messages in it, oldest first. MVP's
// server never reads TRYBE; what could not be read comes back as a sentence.

import { requestTrybeApi } from '@/lib/extension-frame'
import { listOf, readConversation, readMessage, myIds, savedMe, meFromConvos } from '@/components/labs/TrybeInbox'
import { findBrandChat, brandLines, type ChatLine } from '@/lib/studio-chat'

export type BrandChatRead = { ok: true; name: string; lines: ChatLine[] } | { ok: false; why: string }
export type TrybeChat = NonNullable<ReturnType<typeof readConversation>>

/** Your latest chats on TRYBE (up to pages x 100) and your own ids, read once. */
export async function listChats(pages = 3): Promise<{ ok: true; chats: TrybeChat[]; me: string[] } | { ok: false; why: string }> {
  const chats: TrybeChat[] = []
  for (let page = 1; page <= pages; page++) {
    const r = await requestTrybeApi('GET', `/backend/api/channels?page=${page}&limit=100`)
    if (!r.ok) return { ok: false, why: `MVP could not read your chats on TRYBE (${r.error || `TRYBE answered ${r.status}`}). Try again in a moment.` }
    const list = listOf(r.json).map(readConversation).filter((c): c is TrybeChat => !!c)
    chats.push(...list)
    if (list.length < 100) break
  }
  // Whose each message is: your own ids from TRYBE's profile, the ids learned
  // from replies you sent through MVP, and, when neither gives any (TRYBE's
  // profile answers 404 since about 2026-12-20), who wrote last in your own
  // chats (lib/trybe-me). Without them your own messages would be read as
  // the brand's, and Script writer and Save brand info would take your
  // words for the brand's.
  const p = await requestTrybeApi('GET', '/backend/api/profile')
  const known = Array.from(new Set([...(p.ok ? myIds(p.json) : []), ...savedMe()]))
  return { ok: true, chats, me: known.length ? known : meFromConvos(chats) }
}

/** The brand's messages in one chat, oldest first. */
export async function readChatMessages(chat: TrybeChat, me: string[], brandName: string): Promise<BrandChatRead> {
  const msgs: NonNullable<ReturnType<typeof readMessage>>[] = []
  for (let page = 1; page <= 2; page++) {
    const r = await requestTrybeApi('GET', `/backend/api/channels/${encodeURIComponent(chat.id)}/messages?page=${page}&limit=50`)
    if (!r.ok) return { ok: false, why: `MVP found your chat with ${brandName} but could not read its messages (${r.error || `TRYBE answered ${r.status}`}). Try again in a moment.` }
    const got = listOf(r.json).map((m) => readMessage(m, me)).filter((m): m is NonNullable<typeof m> => !!m)
    msgs.push(...got)
    if (got.length < 50) break
  }
  return { ok: true, name: chat.name, lines: brandLines(msgs) }
}

export async function readBrandChat(brand: { id: string; name: string }): Promise<BrandChatRead> {
  const all = await listChats(3)
  if (!all.ok) return all
  const chat = findBrandChat(all.chats, brand)
  if (!chat) return { ok: false, why: `MVP looked through your ${all.chats.length} latest chats on TRYBE and found none with ${brand.name}. When they write to you, press this again, or paste what they sent.` }
  return readChatMessages(chat, all.me, brand.name)
}
