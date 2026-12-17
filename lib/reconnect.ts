// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// RECONNECT WITH BRANDS (Seb, 2026-12-10: "send a mass message to all of the
// brands they've ever communicated with, or even better, all of the brands
// that are on their active accepted campaigns ... I'm accepting new samples,
// or I'm accepting new collaborations right now. What do you have in the
// pipeline ... reigniting that connection"). One message per BRAND, never per
// campaign, sent by SCOUT inside the member's own Amazon session through the
// same path as the bulk message (lib/extension-frame requestSendByAsin).
//
// THE NIGHT RUN (Seb, same day: "we need to stretch that time out ... let
// people know not to browse amazon pages and let MVP do its thing ...
// preferably at night ... message 500 brands with a specific message through
// a 6 hour period"). Each day's brands go out spread evenly across a window,
// 11 PM for 6 hours by default, at most 1,000 a day, never two closer than 30
// seconds, a little uneven so it is not machine regular. Brands messaged in
// the last 90 days and brands the member marks "don't contact" are skipped.
//
// Pure, so it is tested (scripts/test-reconnect.ts).

// 1,000 since 2026-12-12 (Seb; migration 492 lets the database hold it). 500 stays the starting choice.
import { retainerAsk, amountIn } from '@/lib/retainer-ask'

export const RECONNECT_MAX_PER_DAY = 1000
export const RECONNECT_DEFAULT_PER_DAY = 500
// 10 and 12 hours (2026-12-11): a member at work all day can send through the working day with Chrome left on.
export const WINDOW_HOURS = [4, 6, 8, 10, 12] as const
export const DEFAULT_WINDOW_HOURS = 6
/** When the night run starts, in the member's own time: hour of the day, 0 to 23. */
export const DEFAULT_START_HOUR = 23
/** Never two sends closer than this. */
export const MIN_GAP_S = 30
export const SKIP_DAYS_DEFAULT = 90
/** Amazon's chat takes up to 1000 characters a message; MVP keeps under it. */
export const MESSAGE_MAX = 950

export const AUDIENCES = ['chats', 'accepted', 'messaged', 'never'] as const
export type Audience = typeof AUDIENCES[number]
export const AUDIENCE_WORDS: Record<Audience, { name: string; says: string }> = {
  chats: { name: 'Every brand in my Amazon messages', says: 'Every brand you have a chat with in Creator Connections Messages, read by SCOUT' },
  accepted: { name: 'Every brand on my accepted campaigns', says: 'One message to each brand behind a campaign you have accepted' },
  messaged: { name: 'Brands I have talked with before', says: 'Brands you messaged through MVP or chatted with on Amazon' },
  never: { name: 'Accepted, but never messaged', says: 'Brands whose campaigns you accepted and never wrote to' },
}

/** What the message can say, ticked by the member. A RECONNECT IS A GENERAL HELLO (Seb, 2026-12-10): most
 *  brands never talked with the creator, and the ones that did work with thousands of creators, so nothing
 *  claims past work, and a product is named only when the member ticks it. */
export const ASKS = ['back', 'help', 'collabs', 'samples', 'platforms', 'plans', 'retainer', 'product', 'links'] as const
export type Ask = typeof ASKS[number]
export const ASK_WORDS: Record<Ask, string> = {
  back: 'We are back creating content',
  help: 'We would love to see where we can help their brand',
  collabs: 'Open to new collaborations',
  samples: 'Accepting new samples right now',
  platforms: 'We make videos for Amazon and YouTube',
  plans: 'Ask what they have planned for the months ahead',
  retainer: 'Ask if they offer monthly retainers (no amounts named)',
  product: 'Name one of their products from my campaigns',
  links: 'Include my links (storefront, media kit)',
}
/** What each tick tells the writer. */
export const ASK_SAYS: Record<Ask, string> = {
  back: 'the creator is back at it and creating content again',
  help: 'they would love to see where they can help the brand',
  collabs: 'they are open to new collaborations',
  samples: 'they are accepting new samples right now',
  platforms: 'they make videos for Amazon (listings and their storefront) and YouTube',
  plans: 'ask what the brand has planned for the months ahead',
  // RETAINERS (Seb, 2026-12-17): ask, no amounts; the videos a month the member could commit to is added by the
  // route (lib/retainer-ask).
  retainer: retainerAsk(null),
  product: 'name [[PRODUCT]] once, neutrally (for example that it caught their eye), never as past work together',
  links: 'include the links given',
}
export const DEFAULT_ASKS: Ask[] = ['back', 'help', 'collabs']

/** A brand's name made plain, so "CN1 Fragrance" and "cn1 fragrance " are one brand. */
export function brandKey(name: string | null | undefined): string {
  return String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').replace(/\b(llc|inc|ltd|co|corp|official|store|shop)\b/g, ' ').replace(/\s+/g, ' ').trim()
}

export interface CampaignLite {
  asin: string | null
  brand_name: string | null
  cc_campaign_id: string | null
  product_title: string | null
  accepted_at: string | null
  amazon_joined_at: string | null
  messaged_at: string | null
  ends_at: string | null
}
/** One brand, ready to message: the campaign whose chat the message goes through. */
export interface BrandTarget {
  key: string
  brand: string
  /** The product the message goes through; null for a brand known only by Amazon's brand id. */
  asin: string | null
  /** Amazon's brand id, from the Messages brand list (SCOUT 1.67.0). */
  gcorId?: string | null
  campaignId: string | null
  product: string
  acceptedAt: string | null
  lastTalked: string | null
}
export interface Audiences {
  /** Filled by chatAudience from SCOUT's brand list; empty from the campaigns alone. */
  chats: BrandTarget[]
  accepted: BrandTarget[]
  messaged: BrandTarget[]
  never: BrandTarget[]
  /** Brands left out because they were talked with in the skip window, or marked don't contact, or have nothing to send through. */
  recent: number
  blocked: number
  noChat: number
  /** How many accepted campaigns MVP holds for this member (a window of a very large account). */
  campaigns: number
}

const validAsin = (a: string | null | undefined) => /^[A-Z0-9]{10}$/.test(String(a || '').toUpperCase())
const later = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b)

/** The member's brands in three lists, one target each: the newest accepted
 *  campaign still running when there is one, with an ASIN to send through.
 *  `talked` adds when each brand was last talked with outside the campaigns
 *  table (MVP's sent messages, the Amazon inbox). Pure. */
export function buildAudiences(rows: CampaignLite[], o: { now: Date; skipDays?: number; talked?: Map<string, string>; blocked?: Set<string> }): Audiences {
  const skipDays = o.skipDays ?? SKIP_DAYS_DEFAULT
  const cutoff = new Date(o.now.getTime() - skipDays * 864e5).toISOString()
  const today = o.now.toISOString().slice(0, 10)
  const byKey = new Map<string, { brand: string; rows: CampaignLite[] }>()
  let campaigns = 0
  for (const r of rows) {
    const key = brandKey(r.brand_name)
    if (!key) continue
    if (r.accepted_at || r.amazon_joined_at) campaigns++
    const g = byKey.get(key) ?? { brand: String(r.brand_name).trim(), rows: [] }
    g.rows.push(r)
    byKey.set(key, g)
  }
  const out: Audiences = { chats: [], accepted: [], messaged: [], never: [], recent: 0, blocked: 0, noChat: 0, campaigns }
  for (const [key, g] of byKey) {
    if (o.blocked?.has(key)) { out.blocked++; continue }
    const accepted = g.rows.filter((r) => r.accepted_at || r.amazon_joined_at)
    let lastTalked: string | null = o.talked?.get(key) ?? null
    for (const r of g.rows) lastTalked = later(lastTalked, r.messaged_at)
    if (lastTalked && lastTalked >= cutoff) { out.recent++; continue }
    // The campaign to send through: accepted, with an ASIN; still running first, then the newest.
    const pool = (accepted.length ? accepted : g.rows).filter((r) => validAsin(r.asin))
    if (!pool.length) { out.noChat++; continue }
    const running = (r: CampaignLite) => !r.ends_at || r.ends_at >= today
    const firstIf = (x: boolean, y: boolean) => (x === y ? 0 : x ? -1 : 1)
    const pick = [...pool].sort((a, b) => firstIf(running(a), running(b)) || String(later(b.accepted_at, b.amazon_joined_at) || '').localeCompare(String(later(a.accepted_at, a.amazon_joined_at) || '')) || firstIf(!!a.cc_campaign_id, !!b.cc_campaign_id))[0]
    const t: BrandTarget = {
      key, brand: g.brand, asin: String(pick.asin).toUpperCase(), campaignId: pick.cc_campaign_id || null,
      product: String(pick.product_title || '').replace(/\s+/g, ' ').trim().slice(0, 120),
      acceptedAt: accepted.reduce<string | null>((m, r) => later(m, later(r.accepted_at, r.amazon_joined_at)), null), lastTalked,
    }
    if (accepted.length) out.accepted.push(t)
    if (lastTalked) out.messaged.push(t)
    if (accepted.length && !lastTalked) out.never.push(t)
  }
  // The warmest first: the newest accepted, and for brands talked with, the most recent conversation.
  out.accepted.sort((a, b) => String(b.acceptedAt || '').localeCompare(String(a.acceptedAt || '')))
  out.never.sort((a, b) => String(b.acceptedAt || '').localeCompare(String(a.acceptedAt || '')))
  out.messaged.sort((a, b) => String(b.lastTalked || '').localeCompare(String(a.lastTalked || '')))
  return out
}

/** EVERY BRAND IN THE CREATOR'S MESSAGES (SCOUT 1.67.0 reads Amazon's own list: { gcorId, brand }). One
 *  target each, minus the talked with lately and the don't contact. A brand MVP also holds a campaign for
 *  goes through that campaign (and names its product); the rest go by Amazon's brand id, SCOUT finding one
 *  of the creator's campaigns with it. Known brands first, newest accepted first, then Amazon's order. Pure. */
export function chatAudience(brands: Array<{ gcorId: string; brand: string }>, rows: CampaignLite[], o: { now: Date; skipDays?: number; talked?: Map<string, string>; blocked?: Set<string> }): { list: BrandTarget[]; recent: number; blocked: number } {
  const skipDays = o.skipDays ?? SKIP_DAYS_DEFAULT
  const cutoff = new Date(o.now.getTime() - skipDays * 864e5).toISOString()
  const known = buildAudiences(rows, o)
  const byKey = new Map<string, BrandTarget>()
  for (const t of [...known.accepted, ...known.messaged]) if (!byKey.has(t.key)) byKey.set(t.key, t)
  // Brands the campaigns table says were talked with lately (buildAudiences left them out of its lists).
  const lastFromRows = new Map<string, string>()
  for (const r of rows) { const k = brandKey(r.brand_name); if (k && r.messaged_at) lastFromRows.set(k, later(lastFromRows.get(k) ?? null, r.messaged_at)!) }
  const seen = new Set<string>()
  const front: BrandTarget[] = [], back: BrandTarget[] = []
  let recent = 0, blocked = 0
  for (const b of brands) {
    const key = brandKey(b.brand)
    if (!key || seen.has(key) || !/^[0-9]{1,12}$/.test(String(b.gcorId))) continue
    seen.add(key)
    if (o.blocked?.has(key)) { blocked++; continue }
    const last = later(o.talked?.get(key) ?? null, lastFromRows.get(key) ?? null)
    if (last && last >= cutoff) { recent++; continue }
    const t = byKey.get(key)
    if (t) front.push({ ...t, gcorId: String(b.gcorId), lastTalked: last })
    else back.push({ key, brand: b.brand.trim().slice(0, 200), asin: null, gcorId: String(b.gcorId), campaignId: null, product: '', acceptedAt: null, lastTalked: last })
  }
  front.sort((a, b) => String(b.acceptedAt || '').localeCompare(String(a.acceptedAt || '')))
  return { list: [...front, ...back], recent, blocked }
}

/** EVERY BRAND IN MESSAGES, FROM THE CHATS TOO (SCOUT 1.70.0; Seb, 2026-12-11): Amazon's brand list behind
 *  Messages came back with 40 brands the morning after Reconnect sent to 330, so the brands of the chats SCOUT
 *  read are added, by the brand id in each chat's channel. Those ids are trusted only when they agree with
 *  Amazon's own list: three or more listed brands found in the chats under the same id, and no more than one in
 *  ten under another. Otherwise the list stays as Amazon gave it. Pure. */
export function mergeChatBrands(listed: Array<{ gcorId: string; brand: string }>, chats: Array<{ brand: string; gcorId?: string }>): { brands: Array<{ gcorId: string; brand: string }>; added: number; idsAgree: boolean } {
  const listedId = new Map<string, string>()
  for (const b of listed) { const k = brandKey(b.brand); if (k && !listedId.has(k)) listedId.set(k, String(b.gcorId)) }
  let same = 0, other = 0
  const checked = new Set<string>()
  for (const c of chats) {
    const k = brandKey(c.brand), id = String(c.gcorId || '')
    if (!k || !id || !listedId.has(k) || checked.has(`${k}|${id}`)) continue
    checked.add(`${k}|${id}`)
    if (listedId.get(k) === id) same++
    else other++
  }
  const idsAgree = same >= 3 && other * 10 <= same
  if (!idsAgree) return { brands: listed, added: 0, idsAgree }
  const out = [...listed]
  const ids = new Set(listed.map((b) => String(b.gcorId))), keys = new Set(listed.map((b) => brandKey(b.brand)))
  for (const c of chats) {
    const k = brandKey(c.brand), id = String(c.gcorId || '')
    if (!k || !/^[0-9]{1,12}$/.test(id) || ids.has(id) || keys.has(k)) continue
    ids.add(id); keys.add(k)
    out.push({ gcorId: id, brand: c.brand.trim().slice(0, 200) })
  }
  return { brands: out, added: out.length - listed.length, idsAgree }
}

// ── SAVED MESSAGES (Seb, 2026-12-11: "save the outgoing message so users can go back and use it.. save up to
// 5 different messages"; migration 491) ──
/** How many messages a member can keep. */
export const SAVED_MAX = 5
/** A saved message as the member keeps it: its versions, in order. */
export interface SavedMessage { id: string; name: string; versions: string[]; updated_at: string }
/** The versions worth keeping: text, trimmed, the empty ones out, at most five, each within 5,000 characters. Pure. */
export function cleanSaved(versions: unknown): string[] {
  return (Array.isArray(versions) ? versions : []).map((v) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, 5000)).filter(Boolean).slice(0, 5)
}
/** The name a saved message shows: the member's own (60 characters at most), or the opening words of its first
 *  version. Pure. */
export function savedName(name: unknown, versions: string[]): string {
  const own = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)
  if (own) return own
  const first = (versions[0] || '').replace(/\s+/g, ' ').trim()
  if (first.length <= 48) return first || 'Saved message'
  const cut = first.slice(0, 48)
  return `${cut.slice(0, cut.lastIndexOf(' ') > 24 ? cut.lastIndexOf(' ') : 48)}…`
}

// ── THE NIGHT RUN ──
/** Minutes from midnight in the member's time zone. */
export function localMinutes(now: Date, timeZone: string): number {
  try {
    const p = new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now)
    const h = Number(p.find((x) => x.type === 'hour')?.value ?? 0), m = Number(p.find((x) => x.type === 'minute')?.value ?? 0)
    return (h % 24) * 60 + m
  } catch { return now.getUTCHours() * 60 + now.getUTCMinutes() }
}
/** Where now sits against tonight's window: in it (and how many minutes are left), or how long until it opens. Pure. */
export function inWindow(now: Date, o: { timeZone: string; startHour: number; hours: number }): { open: boolean; minutesLeft: number; opensIn: number } {
  const m = localMinutes(now, o.timeZone), start = ((o.startHour % 24) + 24) % 24 * 60, len = o.hours * 60
  const since = (m - start + 1440) % 1440
  if (since < len) return { open: true, minutesLeft: len - since, opensIn: 0 }
  return { open: false, minutesLeft: 0, opensIn: 1440 - since }
}
/** How many more can go out: at most the day's amount in any 24 hours. Pure. */
export function allowance(sentAt: string[], perDay: number, now: Date): { left: number; sentToday: number } {
  const since = now.getTime() - 864e5
  const sentToday = sentAt.filter((t) => Date.parse(t) > since).length
  return { left: Math.max(0, Math.min(RECONNECT_MAX_PER_DAY, perDay) - sentToday), sentToday }
}
/** The wait before the next brand, so what is left of the day's amount spreads across what is left of the
 *  window: never under MIN_GAP_S, uneven by up to a fifth either way (`r` is 0 to 1). Pure. */
export function gapSeconds(o: { left: number; minutesLeft: number; r: number }): number {
  const even = o.left > 0 ? (o.minutesLeft * 60) / o.left : MIN_GAP_S
  return Math.max(MIN_GAP_S, Math.round(even * (0.8 + 0.4 * Math.min(1, Math.max(0, o.r)))))
}
/** An hour of the day in words: 0 is 12:00 AM, 13 is 1:00 PM. Pure. */
export const hourWords = (h: number) => { const x = ((Math.round(h) % 24) + 24) % 24; return `${((x + 11) % 12) + 1}:00 ${x < 12 ? 'AM' : 'PM'}` }
/** The window as the member reads it: "11:00 PM to 5:00 AM". Pure. */
export const windowWords = (startHour: number, hours: number) => `${hourWords(startHour)} to ${hourWords(startHour + hours)}`
/** When the day's amount next has room: null when it has room now. The amount counts every send in the last
 *  24 hours, earlier reconnects too, so after a big run the next sends wait for those to be a day old. Pure. */
export function roomAt(sentAt: string[], perDay: number, now: Date): Date | null {
  const cap = Math.max(1, Math.min(RECONNECT_MAX_PER_DAY, perDay))
  const since = now.getTime() - 864e5
  const recent = sentAt.map((t) => Date.parse(t)).filter((t) => t > since).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  if (recent.length < cap) return null
  return new Date(recent[recent.length - cap] + 864e5 + 60_000)
}
/** When the next brand can go: the day's amount has room and the window is open. Now, when both hold. Pure. */
export function nextSendAt(o: { now: Date; sentAt: string[]; perDay: number; timeZone: string; startHour: number; hours: number }): Date {
  const room = roomAt(o.sentAt, o.perDay, o.now)
  const t = room && room > o.now ? room : o.now
  const w = inWindow(t, { timeZone: o.timeZone, startHour: o.startHour, hours: o.hours })
  if (w.open) return t
  // To the top of the hour the window opens (the local minutes leave the seconds out).
  const at = new Date(t.getTime() + w.opensIn * 60_000)
  at.setUTCSeconds(0, 0)
  return at
}

/** At most how many brands one window holds, never two closer than MIN_GAP_S: 120 an hour. Pure. */
export const windowFits = (hours: number) => Math.floor((hours * 3600) / MIN_GAP_S)
/** The shortest window that holds a day's amount, or null when none does. Pure. */
export const hoursFor = (perDay: number) => WINDOW_HOURS.find((h) => windowFits(h) >= perDay) ?? null
/** How many go out a day: the day's amount, or what the window holds when that is fewer. Pure. */
export const perDayIn = (perDay: number, hours?: number) => Math.max(1, Math.min(RECONNECT_MAX_PER_DAY, perDay, hours ? windowFits(hours) : Infinity))
/** About how many nights a list takes at a day's amount (and in a window that size, when given). Pure. */
export const nightsFor = (queued: number, perDay: number, hours?: number) => (queued <= 0 ? 0 : Math.ceil(queued / perDayIn(perDay, hours)))

// ── THE MESSAGE ──
/** One brand's message: its version (the versions take turns), its name and product filled in. Pure. */
export function messageFor(versions: string[][], i: number, t: { brand: string; product: string; asin: string | null }): string[] {
  const v = versions.length ? versions[((i % versions.length) + versions.length) % versions.length] : []
  return v.map((seg) => seg.replace(/\[\[BRAND\]\]/g, t.brand).replace(/\[\[PRODUCT\]\]/g, t.product || 'your products').replace(/\[\[ASIN\]\]/g, t.asin || '').replace(/\s+([,.!?])/g, '$1').trim()).filter(Boolean)
}
/** What is wrong with a version, in plain words (empty when it is fine). Pure. */
export function messageProblems(segs: string[]): string[] {
  const out: string[] = []
  const all = segs.join(' ')
  if (!all.trim()) out.push('The message is empty.')
  if (segs.some((s) => s.length > MESSAGE_MAX)) out.push(`A part of the message is over ${MESSAGE_MAX} characters (Amazon’s chat takes 1000).`)
  if (/[\u2013\u2014]/.test(all)) out.push('It has a long dash; MVP’s messages use none.')
  // Any money amount, not only dollars (2026-12-17, with the retainer question): "€200", "300 dollars".
  const money = amountIn(all.replace(/\b\d+(?:[.,]\d+)?\s?(?:%|percent\b)/gi, ''))
  if (money) out.push(`It names a price (${money}); reconnect messages never do.`)
  const odd = all.match(/\[\[(?!BRAND\]\]|PRODUCT\]\]|ASIN\]\])[A-Z_]+\]\]/)
  if (odd) out.push(`It has ${odd[0]}, which MVP cannot fill in.`)
  return out
}
/** The parts of the message the member pasted or edited: split on blank lines, at most four. Pure. */
export function splitMessage(text: string): string[] {
  return String(text || '').replace(/\r/g, '').split(/\n\s*\n+/).map((s) => s.trim()).filter(Boolean).slice(0, 4)
}

// ── UPDATE BRAND LIST (Seb, 2026-12-10) ─────────────────────────────────────
// MVP holds a window of a large account's accepted campaigns (867 of about
// 211,000 for Seb), so "Every brand on my accepted campaigns" counted 409.
// SCOUT reads Amazon's accepted campaigns page by page and MVP keeps one row
// per brand (reconnect_brands); SCOUT 1.69.0 carries on from where it stopped.

/** The SCOUT that carries a read on from where it stopped (lib/scout-version SCOUT_CC_BRAND_READ_MIN_VERSION). */
export const READ_ON_VERSION = '1.69.0'

export interface ReadCampaign { campaignId?: unknown; asin?: unknown; brand?: unknown; name?: unknown }
export interface BrandRow { brand_key: string; brand_name: string; asin: string | null; cc_campaign_id: string | null; product: string | null }
export interface BrandRead { status: string; campaigns_read: number; amazon_total: number | null; brands: number; updated_at: string | null; next_token?: string | null; next_page?: number | null }

/** One row per brand from the campaigns SCOUT read: the first campaign with an ASIN wins. Pure. */
export function campaignBrands(list: ReadCampaign[]): BrandRow[] {
  const by = new Map<string, BrandRow>()
  for (const c of list) {
    const name = String(c?.brand || '').replace(/\s+/g, ' ').trim().slice(0, 200)
    const key = brandKey(name)
    if (!key) continue
    const asin = String(c?.asin || '').toUpperCase()
    const row: BrandRow = { brand_key: key, brand_name: name, asin: validAsin(asin) ? asin : null, cc_campaign_id: String(c?.campaignId || '').slice(0, 80) || null, product: String(c?.name || '').replace(/\s+/g, ' ').trim().slice(0, 160) || null }
    const had = by.get(key)
    if (!had || (!had.asin && row.asin)) by.set(key, row)
  }
  return [...by.values()]
}

/** Read brands as campaign rows, so the lists treat them as accepted campaigns. Pure. */
export function brandRowsAsCampaigns(rows: Array<BrandRow & { seen_at?: string | null }>): CampaignLite[] {
  return rows.map((r) => ({ asin: r.asin, brand_name: r.brand_name, cc_campaign_id: r.cc_campaign_id, product_title: r.product, accepted_at: null, amazon_joined_at: r.seen_at || '2000-01-01T00:00:00.000Z', messaged_at: null, ends_at: null }))
}

/** Amazon's count of the creator's accepted campaigns, when there really is one. When Amazon sends no
 *  count, SCOUT answers with the number it read, so a "total" equal to the part just read while the part
 *  says there is more is SCOUT's own count (Seb, 2026-12-10: "4,500 of the 4,500" stopped the read and
 *  threw its place away). A count below what has been read is not Amazon's either. Pure. */
export function amazonTotalOf(total: unknown, o: { part: number; readSoFar: number; more: boolean }): number | null {
  if (total == null || total === '') return null
  const n = Math.round(Number(total))
  if (!Number.isFinite(n) || n <= 0) return null
  if (o.more && n === o.part) return null
  if (n < o.readSoFar) return null
  return n
}

/** What the brand read has done, in one sentence for the page. `canCarryOn`: the creator's SCOUT carries a
 *  read on (READ_ON_VERSION or newer); false only when MVP knows it does not. Pure. */
export function readSaid(r: BrandRead | null, canCarryOn?: boolean): string {
  if (!r) return 'SCOUT has not read your accepted campaigns on Amazon yet. Update brand list reads them.'
  const of = typeof r.amazon_total === 'number' && r.amazon_total > 0 ? ` of the ${r.amazon_total.toLocaleString('en-US')} Amazon lists` : ''
  const head = `SCOUT has read ${r.campaigns_read.toLocaleString('en-US')}${of} accepted campaigns: ${r.brands.toLocaleString('en-US')} brands.`
  if (r.status === 'done') return `${head} That is all of them.`
  if (r.status === 'stuck') return `${head} Amazon started over instead of carrying on, so the read stopped there.`
  if (!r.next_token && !r.next_page) return canCarryOn === false
    ? `${head} SCOUT ${READ_ON_VERSION} or newer reads the rest; this SCOUT reads the first part each time.`
    : `${head} Amazon has more, but this read did not keep its place, so Update brand list starts again from the first campaign and keeps going.`
  return `${head} Update brand list carries on from there.`
}

