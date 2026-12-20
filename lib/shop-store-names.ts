// © 2026 Gominplanet / MVP Affiliate. Proprietary and confidential.
//
// The store behind each shop tile whose link is an MVP Passport short link
// (overnight audit, 2026-12-20). A tile made from a Walmart, Target or brand
// page is saved with its mvpl.ink link, which hides the store, so its button
// read "Shop now". Every link a customer can see names where it goes (Seb,
// 2026-10-19): the Passport row keeps the destination, and its store is named
// from there. Server only (it reads passport_links).

import { passportCodeFromUrl } from '@/lib/passport-links'
import { storeOf } from '@/lib/store-name'

type Tile = { url?: string | null; asin?: string | null }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function withStoreNames<T extends Tile>(admin: any, items: T[]): Promise<Array<T & { store?: string | null }>> {
  const codes = [...new Set(items.map((i) => passportCodeFromUrl(i.url)).filter((c): c is string => !!c))]
  if (!codes.length) return items
  const dest = new Map<string, string>()
  for (let i = 0; i < codes.length; i += 100) {
    const { data, error } = await admin.from('passport_links').select('code, destination_url').in('code', codes.slice(i, i + 100))
    if (error) break // the button falls back to what the tile's own link says
    for (const r of (data ?? []) as Array<{ code: string; destination_url: string | null }>) if (r.destination_url) dest.set(r.code, r.destination_url)
  }
  return items.map((it) => {
    const code = passportCodeFromUrl(it.url)
    const d = code ? dest.get(code) : undefined
    const store = d ? storeOf(d, it.asin) : null
    return store ? { ...it, store } : it
  })
}
