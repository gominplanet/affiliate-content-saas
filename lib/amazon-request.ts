// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE AMAZON REQUEST (Seb, 2026-12-19, on Match my Amazon: "what if coming
// from Match My Amazon, we could actually request a partnership and the
// message that is sent is a different message ... we've produced content
// before for you over on Amazon. We're now on Tribe. We'd love to continue
// ... And then we would be able to select the videos that we want them to be
// reminded that we actually made ... maybe we can send the most popular video
// that we created for them, if there's multiple").
//
// The member's own message, no AI: {brand} becomes the brand's name (the same
// tokens as lib/trybe-free templateRequest), and the Amazon videos they ticked
// go at the end, each with its Amazon address and the sentence naming Amazon
// (CLAUDE.md "Links say where they go"). Pure, so the page's preview and the
// message MVP saves are written by the same words.
//
// NEVER A GUESS IN A MEMBER'S MESSAGE: it is written only for a brand Amazon
// itself ties to the products (its Creator Connections campaign, or the brand
// Amazon lists them under), with videos Amazon shows publicly, and the default
// says only what MVP knows: you made videos of its products for Amazon. It
// never says you were paid, never names an amount (lib/trybe-outreach
// termsHit), and the member can change every word.

import { templateRequest } from '@/lib/trybe-free'

/** Videos one request links, at most. */
export const AMAZON_ASK_MAX_VIDEOS = 3
/** The member's message, at most, in characters. */
export const AMAZON_ASK_MAX = 1200

/** Where the videos go when the member puts them somewhere other than the end. */
const VIDEOS_TOKEN = /\{\{\s*videos?\s*\}\}|\{\s*videos?\s*\}|\[\s*videos?\s*\]/gi

/** The core message speaks as "we" (and never as "I"). Pure. */
export const speaksAsWe = (core: string): boolean => /\b(we|we're|we've|our|us)\b/i.test(core) && !/\b(I|I'm|I've|my)\b/.test(core)

/** The message a member starts from, in their core message's voice. Pure. */
export function amazonAskDefault(core: string): string {
  return speaksAsWe(core)
    ? 'Hi {brand} team! We\u2019ve already made videos of your products for Amazon, and we\u2019re now on TRYBE too. We\u2019d love to keep creating for you here and to start on the products you want to push next.'
    : 'Hi {brand} team! I\u2019ve already made videos of your products for Amazon, and I\u2019m now on TRYBE too. I\u2019d love to keep creating for you here and to start on the products you want to push next.'
}

/** A product's name for the line: the brand's name at its start dropped, cut
 *  at Amazon's first separator ("| Discovery Set"), and none when still long.
 *  Never a price. Pure. */
export function productWords(title: string | null | undefined, brand: string): string | null {
  let t = String(title || '').replace(/\$\s?\d[\d,.]*/g, '').replace(/\s+/g, ' ').trim()
  const b = brand.trim()
  if (b && t.toLowerCase().startsWith(b.toLowerCase())) t = t.slice(b.length).replace(/^[\s,:\-|\u2013\u2014]+/, '').trim()
  t = t.split(/\s[|\u2013\u2014-]\s|,\s|\s\(|\s\//)[0].trim()
  return t && t.length <= 60 ? t : null
}

const AMAZON_VIDEO = /^https:\/\/www\.amazon\.[a-z.]+\/vdp\/[a-z0-9]+$/i

/** The lines naming the videos, each with its Amazon address. Pure. */
export function amazonVideoLines(o: { videos: Array<{ url: string; product: string | null }>; brand: string; we: boolean }): string {
  const vids = o.videos.filter((v) => AMAZON_VIDEO.test(String(v.url || '').trim())).slice(0, AMAZON_ASK_MAX_VIDEOS)
  if (!vids.length) return ''
  const mine = o.we ? 'our' : 'my'
  if (vids.length === 1) {
    const p = productWords(vids[0].product, o.brand)
    return `Here is ${mine} video of your ${p || 'product'} on Amazon: ${vids[0].url.trim()}`
  }
  const Mine = o.we ? 'Our' : 'My'
  return [`${Mine} videos of your products on Amazon:`, ...vids.map((v, i) => `${productWords(v.product, o.brand) || `Video ${i + 1}`}: ${v.url.trim()}`)].join('\n')
}

/** The request MVP saves: the member's message with the brand's name, and the
 *  videos where {videos} is, else at the end. Empty without a message. Pure. */
export function amazonAskText(o: { message: string; brand: string; core: string; videos: Array<{ url: string; product: string | null }> }): string {
  const msg = String(o.message || '').replace(/\r\n/g, '\n').slice(0, AMAZON_ASK_MAX).trim()
  if (!msg) return ''
  // The lines speak as the message does ("my video" or "our video"); a message with neither follows the core message.
  const voiced = /\b(we|we're|we've|our|us)\b/i.test(msg) || /\b(I|I'm|I've|my)\b/.test(msg)
  const lines = amazonVideoLines({ videos: o.videos, brand: o.brand, we: voiced ? speaksAsWe(msg) : speaksAsWe(o.core) })
  const hasSpot = VIDEOS_TOKEN.test(msg)
  VIDEOS_TOKEN.lastIndex = 0
  const body = templateRequest(hasSpot ? msg.replace(VIDEOS_TOKEN, '\u0000') : msg, o.brand)
  const text = hasSpot ? body.replace(/\u0000/g, lines) : lines ? `${body}\n\n${lines}` : body
  return text.replace(/\n{3,}/g, '\n\n').trim()
}

/** The video a card ticks first: its most watched public one, newest on a tie. Pure. */
export function topVideo<T extends { aci: string; views: number | null; publishedAt: string | null; url: string | null }>(videos: T[]): string | null {
  const pub = videos.filter((v) => v.url)
  pub.sort((a, b) => (b.views ?? -1) - (a.views ?? -1) || String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')))
  return pub[0]?.aci ?? null
}
