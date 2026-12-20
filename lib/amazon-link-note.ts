// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EVERY AMAZON LINK IN A POST SAYS IT IS ONE (Seb, 2026-12-20: "If it's an
// Amazon link, we should always name after the link, little in parenthesis,
// Amazon affiliate link, something like that, just so people know that
// clicking that link will bring him to the Amazon store. That is a rule as per
// Amazon").
//
// A product link inside a post's text uses the product's name as its words
// ("the Ninja blender"), so nothing told a reader it opens Amazon. This pass
// puts a small "(Amazon affiliate link)" right after each such link, or inside
// it when the link is a button.
//
// WHICH LINKS. An anchor is an Amazon link when its address is Amazon's own
// (amazon.<country>, amzn.to, amzn.eu, a.co), or when MVP marked it
// data-store="amazon" as it made it: a Geniuslink or Passport short link hides
// the store in its address, so only the code that made the link knows.
//
// WHICH ARE LEFT ALONE, AND WHY. A link whose own words already say Amazon
// ("Check today's price on Amazon") names the store already. A link followed
// by words naming Amazon ("... on Amazon") does too. A link that is only a
// picture has no words to follow, and its product box carries a button that
// names Amazon. A link already followed by the note keeps the one it has, so
// the pass can run on every save of the same post.
//
// Pure, no imports: the WordPress service runs it on every post body it
// sends, and the inline linkers' tests read it.

/** The words, exactly. */
export const AMAZON_LINK_NOTE = '(Amazon affiliate link)'

/** The note as it goes into a post: small and muted, in the post's own font. */
export const AMAZON_LINK_NOTE_HTML = `<span class="mvp-aff-note" style="font-size:0.85em;opacity:0.75;white-space:nowrap">${AMAZON_LINK_NOTE}</span>`

/** The attribute MVP puts on a link it made for an Amazon product. */
export const AMAZON_STORE_ATTR = 'data-store="amazon"'

const AMAZON_HOST = /(?:^|\.)(?:amazon\.(?:com|ca|co\.uk|de|fr|it|es|nl|se|pl|com\.be|com\.mx|com\.br|com\.au|co\.jp|in|sg|ae|sa|eg|com\.tr)|amzn\.to|amzn\.eu|amzn\.com|a\.co)$/i

/** Does this address open Amazon. */
export function isAmazonHref(href: string | null | undefined): boolean {
  try {
    const u = new URL(String(href || '').trim().replace(/&amp;/g, '&'))
    return /^https?:$/.test(u.protocol) && AMAZON_HOST.test(u.hostname)
  } catch {
    return false
  }
}

const hrefOf = (attrs: string): string =>
  (attrs.match(/\bhref\s*=\s*"([^"]*)"/i) || attrs.match(/\bhref\s*=\s*'([^']*)'/i))?.[1] || ''

const textOf = (html: string): string =>
  html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/\s+/g, ' ').trim()

/** A link styled as a button (WordPress button block, MVP's CTA buttons). */
const BUTTON_CLASS = /\bclass\s*=\s*["'][^"']*(?:wp-block-button__link|\bbtn\b|button|gr-cta-btn)/i

/** Is this anchor an Amazon link, by its address or MVP's mark. */
export function anchorIsAmazon(attrs: string): boolean {
  return isAmazonHref(hrefOf(attrs)) || /\bdata-store\s*=\s*["']amazon["']/i.test(attrs)
}

/**
 * Put "(Amazon affiliate link)" after every Amazon link whose words do not
 * already name Amazon. Returns the post and how many notes it added, so a
 * caller can say what happened rather than assume it.
 */
export function noteAmazonLinks(html: string): { html: string; added: number } {
  if (!html || !/<a\b/i.test(html)) return { html, added: 0 }
  let added = 0
  const out = html.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (whole: string, attrs: string, inner: string, offset: number, all: string) => {
    if (!anchorIsAmazon(attrs)) return whole
    const words = textOf(inner)
    // A picture link: no words to follow.
    if (!words) return whole
    // Its own words name the store already.
    if (/\bamazon\b/i.test(words)) return whole
    const after = all.slice(offset + whole.length, offset + whole.length + 240)
    // The note is already right after it (an earlier save).
    if (/^(?:\s|&nbsp;)*<span\b[^>]*class="mvp-aff-note"/i.test(after)) return whole
    // The words right after it, up to the next link, name the store:
    // "... on Amazon", or the note's words where a theme dropped its class.
    const afterText = textOf(after.split(/<a\b/i)[0]).slice(0, 30)
    if (/^\(?\s*(?:(?:on|at|from|via)\s+)?amazon\b/i.test(afterText)) return whole
    added++
    // A button keeps the note inside it: a WordPress button block holds only
    // its link, and anything after the link breaks the block in the editor.
    if (BUTTON_CLASS.test(attrs)) return `<a${attrs}>${inner} ${AMAZON_LINK_NOTE_HTML}</a>`
    return `${whole} ${AMAZON_LINK_NOTE_HTML}`
  })
  return { html: out, added }
}
