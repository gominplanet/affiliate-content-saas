// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TOP CREATORS IN TRYBE'S TOP 100 (Seb, 2026-10-17: "do ... four", after
// TrybeDaily's "Trybe 25"). The creators behind the videos TRYBE picked for
// its Top 100 right now, from the same read as What's working: how many of
// their videos are in it, their best place, the brands, and the videos to
// watch. TRYBE's own sales range for a creator shows only when TRYBE sends
// it with the Top 100; MVP never estimates a creator's sales. Pure, so it is
// tested (scripts/test-trybe-board.ts, scripts/test-trybe-creator-search.ts).
//
// ONE CREATOR, ONE ROW (Seb, 2026-12-20: "group by creatorId, not by name").
// TRYBE's own id for the creator when it sends one; else their username; the
// name only when TRYBE sends neither. `keyKind` says which, so the screen can
// tell the team how the grouping was done.
//
// THEIR PLACE: most videos in the Top 100 first, ties broken by their best
// video's place. Two creators can never share a best place (one video holds
// each place), so the order is total once TRYBE sends places.

import type { TopVideoEntry } from '@/lib/trybe-working'

export type CreatorKeyKind = 'id' | 'username' | 'name'

export interface TopCreator {
  /** What the creator is grouped under: `id:`, `u:` or `n:` and the value. */
  key: string
  keyKind: CreatorKeyKind
  /** TRYBE's id for them, when sent. */
  id: string | null
  name: string
  handle: string | null
  avatar: string | null
  /** TRYBE's sales range for them, when sent. */
  sales: string | null
  videos: number
  best: number | null
  /** Their place among the creators of this list, 1 first. */
  place: number
  brands: Array<{ id: string | null; name: string }>
  /** The categories of their videos, most videos first. */
  categories: string[]
  clips: Array<{ id: string | null; rank: number | null; thumbnail: string | null; video: string | null; brand: string | null }>
}

const clean = (v: string | null | undefined) => (v || '').trim()

/** The key a video's creator is grouped under, or null when TRYBE named no
 *  creator at all (such a video is left out, never filed as "Unknown"). */
export function creatorKey(e: Pick<TopVideoEntry, 'creator' | 'creatorId' | 'creatorHandle'>): { key: string; kind: CreatorKeyKind } | null {
  const id = clean(e.creatorId)
  if (id) return { key: `id:${id}`, kind: 'id' }
  const handle = clean(e.creatorHandle).replace(/^@/, '').toLowerCase()
  if (handle) return { key: `u:${handle}`, kind: 'username' }
  const name = clean(e.creator).toLowerCase().replace(/\s+/g, ' ')
  if (name) return { key: `n:${name}`, kind: 'name' }
  return null
}

/** Videos grouped by creator, in place order (above). A video with no creator
 *  is left out, not filed under "Unknown". `catsOf` gives a video's
 *  categories; without it, the Top 100's own category word. Pure. */
export function topCreators(entries: TopVideoEntry[], catsOf?: (e: TopVideoEntry) => string[]): TopCreator[] {
  type Building = TopCreator & { catCount: Map<string, { name: string; n: number }> }
  const by = new Map<string, Building>()
  for (const e of entries) {
    const k = creatorKey(e)
    const name = clean(e.creator) || clean(e.creatorHandle).replace(/^@/, '')
    if (!k || !name) continue
    const c: Building = by.get(k.key) ?? {
      key: k.key, keyKind: k.kind, id: clean(e.creatorId) || null, name,
      handle: clean(e.creatorHandle).replace(/^@/, '') || null, avatar: e.creatorAvatar ?? null, sales: e.creatorSales ?? null,
      videos: 0, best: null, place: 0, brands: [], categories: [], clips: [], catCount: new Map(),
    }
    c.videos++
    if (e.rank != null && (c.best == null || e.rank < c.best)) c.best = e.rank
    if (!c.avatar && e.creatorAvatar) c.avatar = e.creatorAvatar
    if (!c.sales && e.creatorSales) c.sales = e.creatorSales
    if (!c.handle && e.creatorHandle) c.handle = clean(e.creatorHandle).replace(/^@/, '') || null
    const brand = e.brandName || null
    if (brand && !c.brands.some((b) => b.name.toLowerCase() === brand.toLowerCase())) c.brands.push({ id: e.brandId, name: brand })
    for (const cat of (catsOf ? catsOf(e) : e.category ? [e.category] : [])) {
      const ck = cat.toLowerCase(); const cur = c.catCount.get(ck) ?? { name: cat, n: 0 }; cur.n++; c.catCount.set(ck, cur)
    }
    c.clips.push({ id: e.id, rank: e.rank, thumbnail: e.thumbnail, video: e.video, brand })
    by.set(k.key, c)
  }
  return Array.from(by.values())
    .map(({ catCount, ...c }) => ({
      ...c,
      categories: Array.from(catCount.values()).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).map((x) => x.name),
      clips: c.clips.sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999)),
    }))
    .sort((a, b) => b.videos - a.videos || (a.best ?? 999) - (b.best ?? 999) || a.name.localeCompare(b.name))
    .map((c, i) => ({ ...c, place: i + 1 }))
}

/** Each creator's place within each category: the same order, counted among
 *  the creators with a video in that category only. Keyed by lower-case
 *  category, then creator key. `of` is how many creators that category has. Pure. */
export function placesByCategory(entries: TopVideoEntry[], catsOf: (e: TopVideoEntry) => string[]): Map<string, { name: string; of: number; places: Map<string, number> }> {
  const cats = new Map<string, { name: string; list: TopVideoEntry[] }>()
  for (const e of entries) for (const c of catsOf(e)) {
    const k = c.toLowerCase(); const cur = cats.get(k) ?? { name: c, list: [] }; cur.list.push(e); cats.set(k, cur)
  }
  const out = new Map<string, { name: string; of: number; places: Map<string, number> }>()
  for (const [k, { name, list }] of cats) {
    const ranked = topCreators(list)
    out.set(k, { name, of: ranked.length, places: new Map(ranked.map((c) => [c.key, c.place])) })
  }
  return out
}
