// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE BRAND'S CHAT, READ THROUGH SCOUT (lib/studio-chat). Used by the Video
// Builder's rules step and by Script writer (Seb, 2026-12-02: "the scripts
// are able to be influenced by the latest information in the chat"): the
// chat with this brand found on TRYBE in the creator's own Chrome, and the
// brand's messages in it, oldest first. MVP's server never reads TRYBE; what
// could not be read comes back as a sentence to show.

import { requestTrybeApi } from '@/lib/extension-frame'
import { listOf, readConversation, readMessage, myIds } from '@/components/labs/TrybeInbox'
import { findBrandChat, brandLines, type ChatLine } from '@/lib/studio-chat'

export type BrandChatRead = { ok: true; name: string; lines: ChatLine[] } | { ok: false; why: string }

export async function readBrandChat(brand: { id: string; name: string }): Promise<BrandChatRead> {
  let chat: NonNullable<ReturnType<typeof readConversation>> | null = null
  let looked = 0
  for (let page = 1; page <= 3 && !chat; page++) {
    const r = await requestTrybeApi('GET', `/backend/api/channels?page=${page}&limit=100`)
    if (!r.ok) return { ok: false, why: `MVP could not read your chats on TRYBE (${r.error || `TRYBE answered ${r.status}`}). Try again in a moment.` }
    const list = listOf(r.json).map(readConversation).filter((c): c is NonNullable<typeof c> => !!c)
    looked += list.length
    chat = findBrandChat(list, brand)
    if (list.length < 100) break
  }
  if (!chat) return { ok: false, why: `MVP looked through your ${looked} latest chats on TRYBE and found none with ${brand.name}. When they write to you, press this again, or paste what they sent.` }
  // Whose each message is: your own ids from TRYBE's profile.
  const p = await requestTrybeApi('GET', '/backend/api/profile')
  const me = p.ok ? myIds(p.json) : []
  const msgs: NonNullable<ReturnType<typeof readMessage>>[] = []
  for (let page = 1; page <= 2; page++) {
    const r = await requestTrybeApi('GET', `/backend/api/channels/${encodeURIComponent(chat.id)}/messages?page=${page}&limit=50`)
    if (!r.ok) return { ok: false, why: `MVP found your chat with ${brand.name} but could not read its messages (${r.error || `TRYBE answered ${r.status}`}). Try again in a moment.` }
    const got = listOf(r.json).map((m) => readMessage(m, me)).filter((m): m is NonNullable<typeof m> => !!m)
    msgs.push(...got)
    if (got.length < 50) break
  }
  return { ok: true, name: chat.name, lines: brandLines(msgs) }
}
