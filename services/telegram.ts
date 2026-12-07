/**
 * Telegram service module.
 *
 * Posts reviews to a user's Telegram channel via the Bot API.
 *
 * Architecture:
 * - One shared bot for the whole MVP Affiliate app (token in env:
 *   TELEGRAM_BOT_TOKEN). Created once via @BotFather.
 * - Each user creates their own Telegram channel and adds our bot as
 *   an admin with "Post Messages" permission, then pastes their channel
 *   ID into MVP's Integrations page.
 * - Channel ID can be either:
 *     - Public username form: "@theirchannel"
 *     - Numeric form: "-1001234567890" (works for both public and private)
 *
 * Bot API docs: https://core.telegram.org/bots/api
 */
import { fetchWithTimeout } from '@/lib/fetch-timeout'
import { discloseSocialPost } from '@/lib/social-disclaimer'

const TG_BASE = 'https://api.telegram.org'

export interface TelegramPostResult {
  messageId: number
  chatId: number | string
  channelPostUrl?: string
  /** Set when the post went out, but not as asked (a photo post sent as text). */
  note?: string
}

/** Telegram's limits, counted on the text a reader sees AFTER MarkdownV2 is
 *  parsed: an escape like \. is one character, a link is its label. */
export const TG_CAPTION_MAX = 1024
export const TG_MESSAGE_MAX = 4096

interface MdPiece { raw: string; vis: number; locked: boolean }

const MD_LINK = /\[((?:\\.|[^\]\\])*)\]\(((?:\\.|[^)\\])*)\)/y

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff

/** The MarkdownV2 text as pieces that can be dropped without breaking it: an
 *  escape pair, a whole [label](url) link, or one character (a surrogate pair
 *  kept together). */
function mdPieces(md: string): MdPiece[] {
  const out: MdPiece[] = []
  let i = 0
  while (i < md.length) {
    const c = md[i]
    if (c === '[') {
      MD_LINK.lastIndex = i
      const m = MD_LINK.exec(md)
      if (m) {
        out.push({ raw: m[0], vis: markdownV2VisibleLength(m[1]), locked: true })
        i += m[0].length
        continue
      }
    }
    if (c === '\\' && i + 1 < md.length) {
      const n = isHighSurrogate(md.charCodeAt(i + 1)) && i + 2 < md.length ? 3 : 2
      out.push({ raw: md.slice(i, i + n), vis: n - 1, locked: false })
      i += n
      continue
    }
    const n = isHighSurrogate(md.charCodeAt(i)) && i + 1 < md.length ? 2 : 1
    out.push({ raw: md.slice(i, i + n), vis: n, locked: false })
    i += n
  }
  return out
}

/** How long Telegram counts this MarkdownV2 text. Pure. */
export function markdownV2VisibleLength(md: string): number {
  return mdPieces(md).reduce((n, p) => n + p.vis, 0)
}

/** Lines that disclose, which are never shortened. */
const DISCLOSURE_LINE = /amazon associate|affiliate|commission|paid link|\\#ad\b|\\#sponsored\b/i

/**
 * Fit MarkdownV2 text to `max` characters as Telegram counts them, by
 * shortening the longest stretch of plain words. Links, the disclosure line and
 * the #ad #sponsored tags are never cut, and nothing is cut inside an escape or
 * a link. Pure.
 *
 * WHY. sendPhoto used to cut the RAW text at 1024. The raw text is longer than
 * what Telegram counts (every escape is two characters, every link carries its
 * address), so a caption Telegram would have taken was cut in the middle of its
 * last link, and Telegram refused the whole post: "can't parse entities". A post
 * with the affiliate link and the blog link both on (Link settings) reached it.
 */
export function fitMarkdownV2(md: string, max: number): { text: string; fits: boolean } {
  if (markdownV2VisibleLength(md) <= max) return { text: md, fits: true }
  const pieces = mdPieces(md)
  // Lock every piece on a disclosure line.
  let pos = 0
  const lines = md.split('\n')
  const lineStarts: number[] = []
  for (const l of lines) { lineStarts.push(pos); pos += l.length + 1 }
  const lockedLine = lines.map((l) => DISCLOSURE_LINE.test(l))
  let off = 0
  let li = 0
  for (const p of pieces) {
    while (li + 1 < lineStarts.length && lineStarts[li + 1] <= off) li++
    if (lockedLine[li]) p.locked = true
    off += p.raw.length
  }
  for (let guard = 0; guard < 40; guard++) {
    const total = pieces.reduce((n, p) => n + p.vis, 0)
    let over = total - max
    if (over <= 0) break
    // Runs of unlocked, non-blank pieces.
    const runs: Array<[number, number]> = []
    let a = -1
    for (let k = 0; k <= pieces.length; k++) {
      const free = k < pieces.length && !pieces[k].locked && pieces[k].raw !== '\n'
      if (free && a < 0) a = k
      if (!free && a >= 0) { runs.push([a, k]); a = -1 }
    }
    const visOf = ([s, e]: [number, number]) => pieces.slice(s, e).reduce((n, p) => n + p.vis, 0)
    const candidates = runs.filter((r) => visOf(r) > 1)
    if (!candidates.length) break
    const [s, e] = candidates.reduce((x, y) => (visOf(y) > visOf(x) ? y : x))
    const runVis = visOf([s, e])
    const keepVis = runVis - over - 1 // one for the ellipsis
    if (keepVis <= 3) {
      for (let k = s; k < e; k++) { over -= pieces[k].vis; pieces[k] = { raw: '', vis: 0, locked: false } }
      continue
    }
    let used = 0
    let cut = s
    while (cut < e && used + pieces[cut].vis <= keepVis) { used += pieces[cut].vis; cut++ }
    // Back to a word boundary when one is near.
    let back = cut
    while (back > s && pieces[back - 1].raw !== ' ') back--
    if (back > s && (back - s) > (cut - s) * 0.6) cut = back
    // No trailing space or punctuation before the ellipsis.
    while (cut > s && /^(?: |\\[.!,;:]|[,;:])$/.test(pieces[cut - 1].raw)) cut--
    for (let k = cut; k < e; k++) pieces[k] = { raw: '', vis: 0, locked: false }
    pieces[cut < e ? cut : e - 1] = { raw: '\u2026', vis: 1, locked: true }
  }
  const text = pieces.map((p) => p.raw).join('')
  return { text, fits: markdownV2VisibleLength(text) <= max }
}

/**
 * Send a photo with caption to a Telegram channel.
 *
 * Uses sendPhoto so the post lands with the review thumbnail as the
 * lead visual. Telegram takes 1024 characters of caption, counted after
 * MarkdownV2 is parsed; fitMarkdownV2 shortens the words to fit and never cuts
 * a link. A caption that still cannot fit (all links and disclosure) goes as a
 * text post instead, which takes 4096, and the result's note says so.
 *
 * @param botToken — Bot API token from @BotFather
 * @param chatId   — Channel ID ("@handle" or numeric "-100…")
 * @param photoUrl — Public URL of the image to send
 * @param caption  — Optional caption (max 1024 chars). Markdown supported.
 */
export async function sendPhoto(
  botToken: string,
  chatId: string,
  photoUrl: string,
  caption: string,
): Promise<TelegramPostResult> {
  const fitted = fitMarkdownV2(discloseSocialPost(caption, 'telegram'), TG_CAPTION_MAX)
  if (!fitted.fits) {
    const sent = await sendMessage(botToken, chatId, caption)
    return { ...sent, note: 'Posted as a text post without the picture: the links and disclosure alone were longer than Telegram allows on a photo.' }
  }
  const res = await fetchWithTimeout(`${TG_BASE}/bot${botToken}/sendPhoto`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      photo: photoUrl,
      caption: fitted.text,
      parse_mode: 'MarkdownV2',
    }),
  })

  const data = await res.json() as { ok: boolean; result?: { message_id: number; chat: { id: number; username?: string } }; description?: string }
  if (!res.ok || !data.ok) {
    throw new Error(`Telegram sendPhoto failed: ${data.description || `HTTP ${res.status}`}`)
  }

  const result = data.result!
  const messageId = result.message_id
  const chat = result.chat
  // For public channels we can build a t.me deep link to the post.
  const channelPostUrl = chat.username
    ? `https://t.me/${chat.username}/${messageId}`
    : undefined

  return { messageId, chatId: chat.id, channelPostUrl }
}

/**
 * Plain text fallback (no photo). Used when the blog post has no
 * featured image we can reach as a public URL.
 */
export async function sendMessage(
  botToken: string,
  chatId: string,
  text: string,
): Promise<TelegramPostResult> {
  const res = await fetchWithTimeout(`${TG_BASE}/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      // Fitted, never cut raw: a cut inside a link fails the whole post.
      text: fitMarkdownV2(discloseSocialPost(text, 'telegram'), TG_MESSAGE_MAX).text,
      parse_mode: 'MarkdownV2',
      disable_web_page_preview: false,
    }),
  })

  const data = await res.json() as { ok: boolean; result?: { message_id: number; chat: { id: number; username?: string } }; description?: string }
  if (!res.ok || !data.ok) {
    throw new Error(`Telegram sendMessage failed: ${data.description || `HTTP ${res.status}`}`)
  }

  const result = data.result!
  const channelPostUrl = result.chat.username
    ? `https://t.me/${result.chat.username}/${result.message_id}`
    : undefined

  return { messageId: result.message_id, chatId: result.chat.id, channelPostUrl }
}

/**
 * Escape a string for Telegram MarkdownV2.
 *
 * Telegram's MarkdownV2 reserves these chars and requires they be
 * escaped with a backslash whenever they appear in plain text:
 *   _ * [ ] ( ) ~ ` > # + - = | { } . !
 *
 * Without this you get a confusing 400 from the API on certain
 * punctuation. Apply this to any user-derived text BEFORE wrapping it
 * in Markdown syntax (bold, links, etc.).
 */
export function escapeMarkdownV2(text: string): string {
  return text.replace(/[_*[\]()~`>#+\-=|{}.!]/g, '\\$&')
}

/**
 * Verify the bot can actually post to the given channel.
 *
 * Calls getChat — succeeds if the bot is a member of the channel,
 * 400/403 if it isn't yet added (or isn't an admin). Use this in the
 * Integrations setup flow to give users a clear "✅ Bot is connected"
 * vs "❌ Add @BotName as admin first" signal before they try to publish.
 */
export async function verifyBotInChannel(botToken: string, chatId: string): Promise<{ ok: true; title: string } | { ok: false; error: string }> {
  const res = await fetchWithTimeout(`${TG_BASE}/bot${botToken}/getChat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId }),
  })
  const data = await res.json() as { ok: boolean; result?: { title?: string; type?: string }; description?: string }
  if (!res.ok || !data.ok) {
    return { ok: false, error: data.description || `HTTP ${res.status}` }
  }
  return { ok: true, title: data.result?.title || chatId }
}
