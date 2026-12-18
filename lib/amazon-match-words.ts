// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Match my Amazon's words and types the page shows (components/labs/
// TrybeAmazonMatch). Apart from lib/amazon-trybe-match so the page never loads
// the matcher's English word list. Pure.

/** How MVP knows a product in your Amazon video is the brand's:
 *  cc     the product is in a Creator Connections campaign under the brand's name
 *  brand  Amazon lists the product under the brand's name
 *  title  the product's name on Amazon starts with the brand's name */
export type AmazonHow = 'cc' | 'brand' | 'title'
export type AmazonSureness = 'sure' | 'likely' | 'maybe'

/** The matches the page counts as brands you filmed: sure and likely. Maybes
 *  are shown apart and never counted. */
export const isAmazonMatch = (m: { sureness: AmazonSureness | string }) => m.sureness !== 'maybe'

export const AMAZON_SURENESS_WORDS: Record<AmazonSureness, { label: string; says: string }> = {
  sure: { label: 'Sure', says: 'Amazon itself ties the product in your video to this brand: its Creator Connections campaign, or the brand Amazon lists the product under.' },
  likely: { label: 'Likely', says: 'The product\u2019s name on Amazon starts with the brand\u2019s name, or Amazon lists it under a brand named after an everyday word. Check the product.' },
  maybe: { label: 'Maybe', says: 'The brand is named after an everyday word, and only the product\u2019s name starts with it. Check the product before you count it.' },
}

export interface AmazonMatchProduct {
  asin: string
  title: string | null
  /** Your Amazon videos showing it (ACI), most recent first where known. */
  acis: string[]
  how: AmazonHow
}

export interface AmazonMatch {
  brandId: string
  name: string
  sureness: AmazonSureness
  /** One line for each way MVP knows, strongest first. */
  how: Array<{ kind: AmazonHow; text: string }>
  /** Every product of the brand in your videos, most videos first. */
  products: AmazonMatchProduct[]
  /** Your Amazon videos showing any of them. */
  videos: number
}

/** The product's Amazon name, short enough for a line: cut at a word near
 *  60 characters. A $ amount is never kept (house rule: no prices). */
export function shortTitle(title: string | null | undefined, max = 60): string {
  const t = String(title || '').replace(/\$\s?\d[\d,.]*/g, '').replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max)
  const at = cut.lastIndexOf(' ')
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:(\-]+$/, '')}\u2026`
}

// ── THE REQUEST TO A BRAND YOU FILMED ON AMAZON ─────────────────────────────
// Like Match my TikTok's line (lib/tiktok-match-words filmedLine): one line of
// MVP's own after the greeting, with the video's Amazon address, so a brand
// sees the work before it answers. Only for a sure or likely match, and only a
// video Amazon shows publicly (amazon.com/vdp/...).

/** "I already made an Amazon video featuring your Atom ONE hearing aids:
 *  <url>", in the core message's voice (we or I). Null without an Amazon video
 *  address. Never a price. */
export function amazonFilmedLine(o: { core: string; url: string | null | undefined; product?: string | null; brand: string }): string | null {
  const url = String(o.url || '').trim()
  if (!/^https:\/\/www\.amazon\.[a-z.]+\/vdp\/[a-z0-9]+$/i.test(url)) return null
  const we = /\b(we|we're|we've|our|us)\b/i.test(o.core) && !/\b(I|I'm|I've|my)\b/.test(o.core)
  // The product's own words: the brand's name at its start is dropped, and a
  // long Amazon title gives way to the brand's name.
  const brand = o.brand.trim()
  let product = String(o.product || '').replace(/\$\s?\d[\d,.]*/g, '').replace(/\s+/g, ' ').trim()
  if (brand && product.toLowerCase().startsWith(brand.toLowerCase())) product = product.slice(brand.length).replace(/^[\s,:\-|]+/, '').trim()
  const what = product && product.length <= 50 ? `your ${product}` : brand || 'your brand'
  return `${we ? 'We' : 'I'} already made an Amazon video featuring ${what}: ${url}`
}

/** Why the page has no answer, in words: a request that dropped is not one that timed out or one MVP refused. */
export function loadFailWords(e: unknown, waitedMs: number): string {
  const s = Math.max(1, Math.round(waitedMs / 1000))
  const name = e instanceof Error ? e.name : ''
  if (name === 'TimeoutError' || name === 'AbortError') return `MVP had not answered after ${s} seconds, so the page stopped waiting. Press Match again.`
  if (e instanceof TypeError) return `The connection to MVP dropped after ${s} seconds, before an answer came back (your browser said \u201c${e.message}\u201d). Press Match again.`
  return `${e instanceof Error ? e.message : 'No answer came back.'}`
}
