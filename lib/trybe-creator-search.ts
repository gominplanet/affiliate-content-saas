// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// FIND A CREATOR IN TRYBE'S TOP 100 (Seb, 2026-12-20). A member types a name
// or @username and sees that creator's place: today's from the live Top 100,
// and, from the copy MVP saves once a day, when they were last in it, their
// best place, how many of the last 30 days they were in it and how they moved
// since yesterday.
//
// WHAT THE SCREEN NEVER SAYS. Someone not found is "Not in TRYBE's Top 100
// right now", never doing badly and never "not on TRYBE": the Top 100 is 100
// videos, and almost every creator on TRYBE is outside it on any given day.
// A day MVP did not save is "not saved", never "out of the Top 100".
//
// Pure, so it is tested (scripts/test-trybe-creator-search.ts).

import type { TopVideoEntry } from '@/lib/trybe-working'
import { creatorKey, topCreators, type TopCreator } from '@/lib/trybe-creators'

// ── Search ───────────────────────────────────────────────────────────────────

/** Lower case, no accents, no @, single spaces. */
export function normalizeSearch(s: string): string {
  return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/@/g, '').replace(/\s+/g, ' ').trim()
}
const compact = (s: string) => normalizeSearch(s).replace(/[\s._-]+/g, '')

/** What the server may put in a database filter: letters, digits, spaces and
 *  . _ - only, at most 60 characters. Anything else is dropped, so the text
 *  can never change the shape of the query. */
export function searchTerm(q: string): string {
  return normalizeSearch(q).replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 60).trim()
}

/** How well a creator matches: 0 none, 1 part of a name, 2 the start, 3 exact. */
export function matchScore(c: { name: string | null; handle: string | null }, q: string): number {
  const n = normalizeSearch(q)
  if (!n) return 0
  let best = 0
  for (const v of [c.name, c.handle]) {
    const t = normalizeSearch(v || '')
    if (!t) continue
    if (t === n) best = Math.max(best, 3)
    else if (t.startsWith(n)) best = Math.max(best, 2)
    else if (t.includes(n) || (compact(n).length >= 3 && compact(t).includes(compact(n)))) best = Math.max(best, 1)
  }
  return best
}

/** Creators matching what was typed, or holding one of `ids` (Find me), best
 *  match first, then by place. */
export function matchCreators(list: TopCreator[], q: string, ids: string[] = []): TopCreator[] {
  const idSet = new Set(ids.map((x) => String(x)))
  return list
    .map((c) => ({ c, s: Math.max(matchScore(c, q), c.id && idSet.has(c.id) ? 4 : 0) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.c.place - b.c.place)
    .map((x) => x.c)
}

// ── Find me ──────────────────────────────────────────────────────────────────

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const ID_KEY = /^(id|_id|userId|user_id|creatorId|creator_id|profileId|profile_id|creatorProfileId|uuid)$/
// A username under any of the names TRYBE may give it: username, userName,
// handle, tiktokHandle, socialHandle, instagram_username...
const HANDLE_KEY = /(user_?name|handle)$/i
// A link to the member's own TikTok or Instagram, under a social or link name.
const SOCIAL_KEY = /tiktok|instagram|social|link|url/i
const SOCIAL_URL = /(?:tiktok\.com\/@|instagram\.com\/)([A-Za-z0-9._]{2,30})/i

const cleanHandle = (w: string): string | null => {
  const h = w.trim().replace(/^@/, '')
  return h && h.length <= 60 && /^[\p{L}\p{N}._-]+$/u.test(h) ? h : null
}

/** Who the member is on TRYBE, from their own profile (GET /backend/api/profile
 *  through SCOUT): its ids (two levels deep, so an id further down, of a brand
 *  or an address, is never taken for theirs) and every username it carries
 *  (three levels deep), a TikTok or Instagram link included. Only the
 *  member's own profile, read in their browser. */
export function profileIdentity(json: unknown): { ids: string[]; handles: string[] } {
  const ids = new Set<string>(), handles = new Set<string>()
  const walk = (v: unknown, depth: number) => {
    if (depth > 3) return
    if (Array.isArray(v)) { v.slice(0, 8).forEach((x) => walk(x, depth + 1)); return }
    if (!isObj(v)) return
    for (const [k, w] of Object.entries(v)) {
      if (ID_KEY.test(k) && (typeof w === 'string' || typeof w === 'number') && String(w).length >= 4) { if (depth <= 2) ids.add(String(w).slice(0, 80)) }
      else if (HANDLE_KEY.test(k) && typeof w === 'string') { const h = cleanHandle(w); if (h) handles.add(h) }
      else if (SOCIAL_KEY.test(k) && typeof w === 'string') { const m = w.match(SOCIAL_URL); if (m && m[1].toLowerCase() !== 'p' && m[1].toLowerCase() !== 'reel') handles.add(m[1]) }
      else if (isObj(w) || Array.isArray(w)) walk(w, depth + 1)
    }
  }
  walk(json, 0)
  return { ids: Array.from(ids).slice(0, 10), handles: Array.from(handles).slice(0, 6) }
}

/** The field names of the member's TRYBE profile, nested ones as
 *  `socials.{tiktok, instagram}`, never their values: for the team, when Find
 *  me found no username in it. Pure. */
export function profileFields(json: unknown): string {
  const root = isObj(json) && isObj(json.data) ? json.data : json
  if (!isObj(root)) return Array.isArray(root) ? '(a list)' : '(nothing)'
  return Object.entries(root).slice(0, 40).map(([k, v]) => {
    const inner = isObj(v) ? v : Array.isArray(v) && isObj(v[0]) ? v[0] : null
    return inner ? `${k}${Array.isArray(v) ? '[]' : ''}.{${Object.keys(inner).slice(0, 12).join(', ')}}` : k
  }).join(', ')
}

/** Why SCOUT's read of the profile gave nothing, in words. Pure. */
export function profileReadWords(r: { ok: boolean; status?: number | null; error?: string | null }): string {
  if (r.ok) return 'your TRYBE profile has no username MVP could find'
  const e = r.error || ''
  if (e === 'no-access') return 'SCOUT is not allowed on TRYBE yet'
  if (e === 'not-allowed') return 'this SCOUT does not read the TRYBE profile; update SCOUT'
  if (e === 'could-not-open-trybe') return 'SCOUT could not open TRYBE in this Chrome'
  if (e === 'timeout') return 'TRYBE took too long to answer'
  if (r.status === 401 || r.status === 403) return `TRYBE refused it (${r.status}); sign in to TRYBE in this Chrome`
  if (e) return e.slice(0, 120)
  return r.status ? `TRYBE answered ${r.status}` : 'SCOUT did not answer'
}

// ── The copy MVP saves once a day ───────────────────────────────────────────

/** One video of one saved day (table trybe_top100_days, migration 505). */
export interface SavedTopRow {
  day: string
  rank: number | null
  submission_id: string | null
  creator_id: string | null
  creator_name: string | null
  creator_username: string | null
  creator_avatar: string | null
  /** The creator's place among that day's creators, the same order as the page. */
  creator_place: number | null
  creator_videos: number | null
  brand_id: string | null
  brand_name: string | null
  category: string | null
}

const s = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null)

/** That day's rows from one read of the Top 100, each with its creator's
 *  place that day. Videos TRYBE names no creator for are kept too (the day is
 *  the whole Top 100), with no creator. */
export function topDayRows(entries: TopVideoEntry[], day: string): SavedTopRow[] {
  const placeBy = new Map(topCreators(entries).map((c) => [c.key, c]))
  return entries.slice(0, 150).map((e) => {
    const k = creatorKey(e)
    const c = k ? placeBy.get(k.key) : undefined
    return {
      day,
      rank: e.rank != null && e.rank > 0 ? Math.round(e.rank) : null,
      submission_id: s(e.id, 120),
      creator_id: s(e.creatorId, 80),
      creator_name: s(e.creator, 160),
      creator_username: s(e.creatorHandle, 80)?.replace(/^@/, '') || null,
      creator_avatar: s(e.creatorAvatar, 1000),
      creator_place: c ? c.place : null,
      creator_videos: c ? c.videos : null,
      brand_id: s(e.brandId, 80),
      brand_name: s(e.brandName, 160),
      category: s(e.category, 80),
    }
  })
}

/** YYYY-MM-DD, `n` days before `day` (UTC). */
export function dayBefore(day: string, n = 1): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10)
}

export type Move =
  | { kind: 'up' | 'down'; by: number }
  | { kind: 'same' | 'new' | 'left' | 'none' | 'not_saved' }

export interface CreatorHistory {
  key: string
  id: string | null
  name: string
  username: string | null
  avatar: string | null
  /** The last saved day they were in the Top 100. */
  lastSeen: string
  lastPlace: number | null
  lastBest: number | null
  lastVideos: number
  lastBrands: string[]
  lastCategories: string[]
  bestPlace: number | null
  bestPlaceDay: string | null
  /** Saved days of the last 30 they were in it, out of `saved30` in the summary. */
  days30: number
  /** From the day before the latest saved day to the latest saved day. */
  move: Move
}

export interface HistorySummary {
  /** The first day MVP saved, or null when it has saved none yet. */
  since: string | null
  /** The latest saved day, and the day before it, and whether that one was saved. */
  latest: string | null
  previous: string | null
  previousSaved: boolean
  /** Saved days among the last 30, counting today. */
  saved30: number
}

/** Each creator in `rows`, with their record over the saved days. `days` is
 *  every saved day of the last 31 or more (the denominator, and whether the
 *  day before was saved); `since` the first day ever saved. Pure. */
export function creatorHistory(rows: SavedTopRow[], days: string[], since: string | null, today: string): { summary: HistorySummary; creators: CreatorHistory[] } {
  const saved = new Set(days)
  const latest = days.length ? days.slice().sort().slice(-1)[0] : null
  const previous = latest ? dayBefore(latest) : null
  const from30 = dayBefore(today, 29)
  const summary: HistorySummary = {
    since, latest, previous,
    previousSaved: !!previous && saved.has(previous),
    saved30: days.filter((d) => d >= from30 && d <= today).length,
  }
  const groups = new Map<string, SavedTopRow[]>()
  for (const r of rows) {
    const k = creatorKey({ creator: r.creator_name, creatorId: r.creator_id, creatorHandle: r.creator_username })
    if (!k) continue
    groups.set(k.key, [...(groups.get(k.key) || []), r])
  }
  const creators: CreatorHistory[] = []
  for (const [key, list] of groups) {
    const byDay = new Map<string, SavedTopRow[]>()
    for (const r of list) byDay.set(r.day, [...(byDay.get(r.day) || []), r])
    const lastSeen = Array.from(byDay.keys()).sort().slice(-1)[0]
    const last = byDay.get(lastSeen) as SavedTopRow[]
    const head = last[0]
    const placeOn = (d: string) => { const x = byDay.get(d); return x ? x.find((r) => r.creator_place != null)?.creator_place ?? null : null }
    let bestPlace: number | null = null, bestPlaceDay: string | null = null
    for (const [d, rs] of byDay) {
      const p = rs.find((r) => r.creator_place != null)?.creator_place ?? null
      if (p != null && (bestPlace == null || p < bestPlace || (p === bestPlace && d > (bestPlaceDay as string)))) { bestPlace = p; bestPlaceDay = d }
    }
    let move: Move = { kind: 'none' }
    if (latest && previous) {
      const inL = byDay.has(latest), inP = byDay.has(previous)
      if (!summary.previousSaved) move = { kind: inL ? 'not_saved' : 'none' }
      else if (inL && inP) {
        const pl = placeOn(latest), pp = placeOn(previous)
        move = pl == null || pp == null ? { kind: 'none' } : pp === pl ? { kind: 'same' } : pp > pl ? { kind: 'up', by: pp - pl } : { kind: 'down', by: pl - pp }
      } else if (inL) move = { kind: 'new' }
      else if (inP) move = { kind: 'left' }
    }
    const uniq = (xs: Array<string | null>) => Array.from(new Set(xs.filter((x): x is string => !!x)))
    creators.push({
      key,
      id: head.creator_id,
      name: head.creator_name || head.creator_username || '',
      username: head.creator_username,
      avatar: last.find((r) => r.creator_avatar)?.creator_avatar ?? null,
      lastSeen,
      lastPlace: placeOn(lastSeen),
      lastBest: last.reduce<number | null>((b, r) => (r.rank != null && (b == null || r.rank < b) ? r.rank : b), null),
      lastVideos: last.length,
      lastBrands: uniq(last.map((r) => r.brand_name)),
      lastCategories: uniq(last.map((r) => r.category)),
      bestPlace, bestPlaceDay,
      days30: Array.from(byDay.keys()).filter((d) => d >= from30 && d <= today && saved.has(d)).length,
      move,
    })
  }
  creators.sort((a, b) => (b.lastSeen > a.lastSeen ? 1 : b.lastSeen < a.lastSeen ? -1 : 0) || (a.lastPlace ?? 999) - (b.lastPlace ?? 999))
  return { summary, creators }
}

/** The move of a creator in TRYBE's Top 100 as the page read it just now:
 *  today's place against the place MVP saved yesterday. When MVP has already
 *  saved today, the saved move (the same two days). Pure. */
export function liveMove(livePlace: number, hist: CreatorHistory | null, summary: HistorySummary, today: string): Move {
  const yesterday = dayBefore(today)
  if (!summary.latest) return { kind: 'none' }
  if (summary.latest === today) return hist ? hist.move : { kind: 'none' }
  if (summary.latest !== yesterday) return { kind: 'not_saved' }
  if (!hist || hist.lastSeen !== yesterday) return { kind: 'new' }
  if (hist.lastPlace == null) return { kind: 'none' }
  return hist.lastPlace === livePlace ? { kind: 'same' } : hist.lastPlace > livePlace ? { kind: 'up', by: hist.lastPlace - livePlace } : { kind: 'down', by: livePlace - hist.lastPlace }
}

/** The move, in words. `toDay` is the later of the two days compared: today
 *  for the live list, the latest saved day otherwise. Never "dropped" or
 *  "fell out": a day outside the Top 100 is said as where they were, not as
 *  a verdict. */
export function moveWords(m: Move, toDay: string | null, today: string, fmt: (d: string) => string): string | null {
  if (!toDay) return null
  const isToday = toDay === today
  const between = isToday ? 'since yesterday' : `from ${fmt(dayBefore(toDay))} to ${fmt(toDay)}`
  switch (m.kind) {
    case 'up': return `Up ${m.by} place${m.by === 1 ? '' : 's'} ${between}`
    case 'down': return `Down ${m.by} place${m.by === 1 ? '' : 's'} ${between}`
    case 'same': return `Same place ${between}`
    case 'new': return isToday ? 'In today\u2019s Top 100, not in yesterday\u2019s' : `In the Top 100 on ${fmt(toDay)}, not on ${fmt(dayBefore(toDay))}`
    case 'left': return isToday ? 'In yesterday\u2019s Top 100, not in today\u2019s' : `In the Top 100 on ${fmt(dayBefore(toDay))}, not on ${fmt(toDay)}`
    case 'not_saved': return isToday ? 'MVP did not save yesterday\u2019s Top 100, so there is no move to show' : `MVP did not save ${fmt(dayBefore(toDay))}, so there is no move to show`
    default: return null
  }
}
