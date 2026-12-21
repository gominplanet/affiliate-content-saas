// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TOP SELLERS FOR A BRAND ON TRYBE (Seb, 2026-12-21: "yes add the top
// sellers.. great idea"). A brand's leaderboard on TRYBE, the address TRYBE's
// own brand page reads (GET /backend/api/creator/v2/brands/{id}/leaderboard,
// read through the member's own SCOUT): its top creators, each with a name, a
// photo, a place and the product they sell most. It tells a member which
// product is selling for that brand before they film.
//
// What TRYBE sends is all it shows: no sales, no range, no TRYBE id or
// username (Seb's check of three leaderboards, 2026-12-21). So MVP shows
// places and products only, never a number of sales, and cannot tell whether
// the member is on it. Nothing here is saved to MVP. Pure, no imports.

export interface TopSeller {
  /** TRYBE's own place, else the order TRYBE listed them in. */
  place: number
  name: string
  /** An https link only, else none. */
  photo: string | null
  /** The product TRYBE says they sell most for this brand. */
  product: string | null
}

export interface TopSellersRead {
  sellers: TopSeller[]
  /** The products the top sellers sell most, the most sellers first. */
  products: { name: string; sellers: number }[]
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')

/** The address of a brand's leaderboard, or null for an id SCOUT would refuse. */
export function topSellersPath(brandId: string | null | undefined): string | null {
  return typeof brandId === 'string' && /^[A-Za-z0-9-]{6,80}$/.test(brandId) ? `/backend/api/creator/v2/brands/${brandId}/leaderboard` : null
}

/** The leaderboard in TRYBE's answer: data.leaderboard as TRYBE sends it,
 *  or a plain list. Null when the answer holds no list at all, so "TRYBE
 *  sent something MVP cannot read" is never shown as "nobody". */
export function readTopSellers(json: unknown): TopSellersRead | null {
  const root = isObj(json) && 'data' in json ? json.data : json
  const list = Array.isArray(root) ? root
    : isObj(root) ? [root.leaderboard, root.items, root.creators, root.entries].find(Array.isArray) as unknown[] | undefined
    : undefined
  if (!list) return null
  const sellers: TopSeller[] = []
  list.forEach((raw, i) => {
    if (!isObj(raw)) return
    const name = str(raw.name ?? raw.creatorName ?? raw.displayName, 80)
    if (!name) return
    const p = Number(raw.place ?? raw.rank ?? raw.position)
    const photo = str(raw.photoUrl ?? raw.avatarUrl ?? raw.imageUrl, 1000)
    const product = str(raw.topSellingProductName ?? raw.topProductName ?? raw.productName, 120)
    sellers.push({ place: Number.isFinite(p) && p > 0 ? Math.round(p) : i + 1, name, photo: /^https:\/\//i.test(photo) ? photo : null, product: product || null })
  })
  sellers.sort((a, b) => a.place - b.place)
  const byProduct = new Map<string, { name: string; sellers: number; best: number }>()
  for (const s of sellers) {
    if (!s.product) continue
    const k = s.product.toLowerCase()
    const got = byProduct.get(k)
    if (got) { got.sellers++; got.best = Math.min(got.best, s.place) } else byProduct.set(k, { name: s.product, sellers: 1, best: s.place })
  }
  const products = Array.from(byProduct.values()).sort((a, b) => b.sellers - a.sellers || a.best - b.best).map(({ name, sellers: n }) => ({ name, sellers: n }))
  return { sellers, products }
}

/** Why TRYBE's leaderboard was not read, in a member's words. */
export function topSellersWhy(r: { status?: number; error?: string }): string {
  if (r.error === 'not-allowed') return 'This needs a newer SCOUT, which Chrome installs by itself within a day.'
  if (r.status === 404) return 'TRYBE has no leaderboard for this brand.'
  if (r.status === 401 || r.status === 403) return `TRYBE did not show its leaderboard to this login (${r.status}).`
  if (r.status) return `MVP could not read its leaderboard on TRYBE just now (TRYBE answered ${r.status}).`
  return `MVP could not read its leaderboard on TRYBE just now (${r.error || 'SCOUT did not answer'}).`
}
