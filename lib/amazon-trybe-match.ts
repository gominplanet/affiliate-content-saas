// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// MATCH MY AMAZON (Seb, 2026-12-18: "Build the match my Amazon page and see
// what it does"). Match my TikTok's Amazon twin, the other way round from the
// Amazon match on each brand card (lib/trybe-finder amazonOf): that one asks
// "did you film this brand?" for the brands on screen; this one takes every
// product in every Amazon video MVP holds for the creator and finds each TRYBE
// brand among them.
//
// HOW IT KNOWS, strongest first, and said on the page for each brand:
//   cc     the product's ASIN is in a Creator Connections campaign whose brand
//          name is the TRYBE brand's (Amazon's own list of who pays for it)
//   brand  Amazon lists the product under the TRYBE brand's name (MVP's copy
//          of Amazon's product data: epc_catalog, epc_products)
//   title  the product's name on Amazon starts with the brand's name, as
//          whole words (lib/trybe-finder titleIsBrand's rule)
//
// A product whose Amazon brand is known and is another brand is never matched
// by its title alone: "Pure Encapsulations Magnesium" is not TRYBE's "Pure".
// A brand named after an everyday word ("Glow", "Pure") matched by title alone
// is a maybe, shown apart (lib/tiktok-match nameForm). Pure, so it is tested
// (scripts/test-amazon-trybe-match.ts).

import { brandKey } from '@/lib/brand-normalize'
import { nameForm } from '@/lib/tiktok-match'
import { shortTitle, type AmazonHow, type AmazonMatch, type AmazonMatchProduct, type AmazonSureness } from '@/lib/amazon-match-words'

export interface AmazonVideoRow { aci: string; asin: string; title: string | null }
export interface TrybeBrandRow { id: string; name: string }

/** A brand key long enough to match on: 3 characters or more. */
const MIN_KEY = 3

/** The brand keys a product title can start with: its first five words
 *  joined, one more word each time ("audien", "audienatom", ...), and the same
 *  without a leading "the". Pure. */
export function titleStarts(title: string | null | undefined): string[] {
  const words = String(title || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).slice(0, 6)
  const out = new Set<string>()
  const run = (ws: string[]) => { let acc = ''; for (const w of ws.slice(0, 5)) { acc += w; if (acc.length >= MIN_KEY) out.add(acc) } }
  run(words)
  if (words[0] === 'the') run(words.slice(1))
  return Array.from(out)
}

/** TRYBE's brands by key. Two TRYBE entries with one key both match. Pure. */
export function brandIndex(brands: TrybeBrandRow[]): Map<string, TrybeBrandRow[]> {
  const by = new Map<string, TrybeBrandRow[]>()
  for (const b of brands) {
    const k = brandKey(b.name)
    if (k.length < MIN_KEY) continue
    const l = by.get(k)
    if (l) { if (!l.some((x) => x.id === b.id)) l.push(b) } else by.set(k, [b])
  }
  return by
}

/** Amazon brand fields that name no brand: never a match, never a veto. */
const NO_BRAND = new Set(['generic', 'unbranded', 'unknown', 'na', 'none', 'nobrand', 'amazon'])

const RANK: Record<AmazonHow, number> = { cc: 3, brand: 2, title: 1 }
const SURE_RANK: Record<AmazonSureness, number> = { sure: 3, likely: 2, maybe: 1 }

/** Every TRYBE brand in the creator's Amazon videos, sure first, then most
 *  videos. `amazonBrandOf`: ASIN to the brand Amazon lists it under.
 *  `ccBrandsOf`: ASIN to the brand names of Creator Connections campaigns
 *  listing it. Pure. */
export function matchAmazonVideos(input: {
  rows: AmazonVideoRow[]
  index: Map<string, TrybeBrandRow[]>
  amazonBrandOf?: Map<string, string>
  ccBrandsOf?: Map<string, string[]>
}): AmazonMatch[] {
  const { rows, index } = input
  const amazonBrandOf = input.amazonBrandOf ?? new Map<string, string>()
  const ccBrandsOf = input.ccBrandsOf ?? new Map<string, string[]>()
  // Per brand: its products, each with the strongest way known, and the
  // brand names Amazon gave (for the words).
  const found = new Map<string, { brand: TrybeBrandRow; products: Map<string, AmazonMatchProduct>; ccName: string | null; amazonName: string | null }>()
  const add = (b: TrybeBrandRow, row: AmazonVideoRow, how: AmazonHow, said: string | null) => {
    let f = found.get(b.id)
    if (!f) { f = { brand: b, products: new Map(), ccName: null, amazonName: null }; found.set(b.id, f) }
    if (how === 'cc' && said && !f.ccName) f.ccName = said
    if (how === 'brand' && said && !f.amazonName) f.amazonName = said
    const p = f.products.get(row.asin)
    if (!p) f.products.set(row.asin, { asin: row.asin, title: row.title, acis: [row.aci], how })
    else {
      if (!p.acis.includes(row.aci)) p.acis.push(row.aci)
      if (!p.title && row.title) p.title = row.title
      if (RANK[how] > RANK[p.how]) p.how = how
    }
  }
  for (const row of rows) {
    if (!row.asin || !row.aci) continue
    const hits = new Map<string, { b: TrybeBrandRow; how: AmazonHow; said: string | null }>()
    const keep = (b: TrybeBrandRow, how: AmazonHow, said: string | null) => { const h = hits.get(b.id); if (!h || RANK[how] > RANK[h.how]) hits.set(b.id, { b, how, said }) }
    for (const n of ccBrandsOf.get(row.asin) || []) for (const b of index.get(brandKey(n)) || []) keep(b, 'cc', n)
    const amazonBrand = amazonBrandOf.get(row.asin) || null
    const amazonKey = amazonBrand && !NO_BRAND.has(brandKey(amazonBrand)) ? brandKey(amazonBrand) : ''
    for (const b of (amazonKey ? index.get(amazonKey) : null) || []) keep(b, 'brand', amazonBrand)
    for (const k of titleStarts(row.title)) {
      // Amazon says the product is another brand's: the title alone never overrules it.
      if (amazonKey && amazonKey !== k) continue
      for (const b of index.get(k) || []) keep(b, 'title', null)
    }
    for (const h of Array.from(hits.values())) add(h.b, row, h.how, h.said)
  }
  const out: AmazonMatch[] = []
  for (const f of Array.from(found.values())) {
    const products = Array.from(f.products.values()).sort((a, b) => RANK[b.how] - RANK[a.how] || b.acis.length - a.acis.length)
    const kinds = new Set(products.map((p) => p.how))
    const everyday = nameForm(f.brand.name).strength === 'everyday'
    const sureness: AmazonSureness = kinds.has('cc') || (kinds.has('brand') && !everyday) ? 'sure'
      : kinds.has('brand') || !everyday ? 'likely' : 'maybe'
    // The example is a product MVP holds a name for when there is one; a
    // product with none is called by its ASIN, never quoted as if it were a name.
    const first = (k: AmazonHow) => products.find((p) => p.how === k && shortTitle(p.title)) || products.find((p) => p.how === k)
    const call = (p: { asin: string; title: string | null }, start: boolean) => { const t = shortTitle(p.title); return t ? `\u201C${t}\u201D` : `${start ? 'The' : 'the'} product ${p.asin}` }
    const how: AmazonMatch['how'] = []
    const cc = first('cc'), br = first('brand'), ti = first('title')
    if (cc) how.push({ kind: 'cc', text: `${call(cc, true)} is in a Creator Connections campaign on Amazon under ${f.ccName || f.brand.name}` })
    if (br) how.push({ kind: 'brand', text: `Amazon lists ${call(br, false)} under the brand ${f.amazonName || f.brand.name}` })
    if (ti) how.push({ kind: 'title', text: `The product\u2019s name on Amazon starts with ${f.brand.name}: \u201C${shortTitle(ti.title)}\u201D` })
    out.push({ brandId: f.brand.id, name: f.brand.name, sureness, how, products, videos: new Set(products.flatMap((p) => p.acis)).size })
  }
  return out.sort((a, b) => SURE_RANK[b.sureness] - SURE_RANK[a.sureness] || b.videos - a.videos || a.name.localeCompare(b.name))
}

/** The ASINs in the rows, once each. Pure. */
export const asinsOf = (rows: AmazonVideoRow[]): string[] => Array.from(new Set(rows.map((r) => r.asin).filter(Boolean)))
