// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// One source of truth for the FTC affiliate disclosure on every public social
// post MVP publishes, whether it goes out from the scheduled cron or an
// immediate, bulk or quick post.
//
// Two layers:
//   ensureDisclaimer   the long-form Amazon Associates SENTENCE (LinkedIn,
//                      Telegram, Facebook, Threads), appended when missing.
//   discloseSocialPost the #ad #sponsored TAGS plus a destination LABEL before
//                      every link, applied at the last step before each
//                      platform's API (services/*), so no publish path can miss
//                      it. scripts/test-social-disclosure pins both.

import { fitHashtags, type TagPlatform } from '@/lib/hashtag-engine'
import { SOCIAL_LIMITS } from '@/lib/social-cap'
import { isFacebookGroupLink } from '@/lib/facebook-group-link'
import { retailerForItem } from '@/lib/link-in-bio'

export const AFFILIATE_DISCLAIMER_DEFAULT =
  '📌 As an Amazon Associate I earn from qualifying purchases. This post may contain affiliate links, and I may earn a small commission at no extra cost to you.'

/** Append the disclaimer to a caption ONLY if it isn't already disclosed — so
 *  every post carries it and a body that already discloses never doubles up.
 *  Per-alternative word boundaries: a leading \b fails before "#" (space→# is
 *  not a boundary), so "#adventure" is correctly NOT treated as "#ad".
 *
 *  THE TAGS ARE NOT PART OF THAT SKIP. A body that said "affiliate" anywhere
 *  used to return untouched, so it shipped with no #ad and no #sponsored. The
 *  sentence still skips; the tags are ensured either way. */
export function ensureDisclaimer(text: string, disclaimer = AFFILIATE_DISCLAIMER_DEFAULT): string {
  const t = (text || '').trim()
  if (/\baffiliate\b|#ad\b|\bamazon associate\b/i.test(t)) return ensureAdTags(t)
  return ensureAdTags(`${t}\n\n${disclaimer}`)
}

// ─── #ad #sponsored ──────────────────────────────────────────────────────────

/** WHERE THE TAGS GO, PER PLATFORM (the one place this is decided):
 *    X, Bluesky, Threads, Instagram, Pinterest, Telegram: the FIRST LINE.
 *      Short posts and captions cut at a line or two ("more"), so the start is
 *      the only place that is clear and conspicuous for the FTC.
 *    Facebook, LinkedIn: anywhere in the first AD_TAG_FOLD characters, where
 *      they already sit beside the link and the Associates line that lead a
 *      Facebook caption; long-form keeps the sentence at the end as before.
 *  A tag that is missing, or that sits outside its platform's place (a " #ad" a
 *  caller appended at the end), goes to the START of the post. */
export const AD_TAG_FOLD = 100

const tagRe = (name: 'ad' | 'sponsored') =>
  // Not after a word char, "#" or "\" (so "x#ad" and "##ad" are not it); the
  // optional backslash is Telegram MarkdownV2's escaped "\#ad". \b after the
  // word, so "#adventure" and "#ads" are not "#ad".
  new RegExp(`(?<![\\w#\\\\])\\\\?#${name}\\b`, 'gi')

function tidy(s: string): string {
  return s
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+(?=\n)/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Both #ad and #sponsored, each exactly once, both inside the fold. Each tag
 *  is checked on its own: "#ad" present does not satisfy "#sponsored".
 *  INSTAGRAM, #ad ONLY (Seb, 2026-10-16: "on Instagram, we should just have
 *  hashtag ad ... a single hashtag ad is still meeting the FTC rule").
 *  Instagram takes 5 hashtags a post, and #sponsored would take one that
 *  helps people find it; onlyAd drops it and keeps #ad first. */
export function ensureAdTags(text: string, opts: { markdownV2?: boolean; firstLine?: boolean; afterLinkLead?: boolean; onlyAd?: boolean } = {}): string {
  const md = opts.markdownV2 === true
  const tag = (n: string) => (md ? `\\#${n}` : `#${n}`)
  let t = (text || '').trim()
  if (opts.onlyAd) {
    t = tidy(t.replace(tagRe('sponsored'), ''))
    const all = [...t.matchAll(tagRe('ad'))]
    const nl = t.indexOf('\n')
    const keep = all.length && (all[0].index ?? 0) < AD_TAG_FOLD && (!opts.firstLine || nl < 0 || (all[0].index ?? 0) < nl)
    let seen = 0
    if (all.length) t = tidy(t.replace(tagRe('ad'), (m) => (keep && seen++ === 0 ? m : '')))
    return keep ? t : (t ? `${tag('ad')}\n\n${t}` : tag('ad'))
  }
  // FACEBOOK (Seb, 2026-10-15): a post that opens with its link (and the
  // disclaimer under it) carries the tags right after that opening: the fold
  // reaches to the end of the opening plus the tags, and missing tags go
  // there, not above the link.
  const leadEnd = (s: string) => {
    if (!opts.afterLinkLead) return -1
    const p = s.indexOf('\n\n')
    const first = p < 0 ? s : s.slice(0, p)
    return /https?:\/\//i.test(first) ? first.length : -1
  }
  const fold = (s: string) => Math.max(AD_TAG_FOLD, leadEnd(s) >= 0 ? leadEnd(s) + 40 : 0)

  for (const name of ['ad', 'sponsored'] as const) {
    const all = [...t.matchAll(tagRe(name))]
    if (!all.length) continue
    // Out of its place, every copy goes (re-added at the start below). In it,
    // the first stays and any later copy goes, so it appears exactly once.
    const at = all[0].index ?? 0
    const nl = t.indexOf('\n')
    const keepFirst = at < fold(t) && (!opts.firstLine || nl < 0 || at < nl)
    let seen = 0
    t = t.replace(tagRe(name), (m) => (keepFirst && seen++ === 0 ? m : ''))
    t = tidy(t)
  }

  const ad = tagRe('ad').exec(t)
  const sp = tagRe('sponsored').exec(t)
  if (ad && sp) return t
  if (ad) {
    const at = (ad.index ?? 0) + ad[0].length
    return `${t.slice(0, at)} ${tag('sponsored')}${t.slice(at)}`
  }
  if (sp) {
    const at = sp.index ?? 0
    return `${t.slice(0, at)}${tag('ad')} ${t.slice(at)}`
  }
  const lead = leadEnd(t)
  if (t && lead >= 0) return tidy(`${t.slice(0, lead)}\n\n${tag('ad')} ${tag('sponsored')}\n\n${t.slice(lead).replace(/^\s+/, '')}`)
  return t ? `${tag('ad')} ${tag('sponsored')}\n\n${t}` : `${tag('ad')} ${tag('sponsored')}`
}

// ─── Where a link goes ───────────────────────────────────────────────────────

export type LinkDestination = 'amazon' | 'walmart' | 'ltk' | 'blog' | 'youtube' | 'tiktok' | 'fbgroup'

/** The store or place a link lands on, as a reader would name it. */
export const DEST_NAME: Record<LinkDestination, string> = {
  amazon: 'Amazon', walmart: 'Walmart', ltk: 'LTK', blog: 'my blog', youtube: 'YouTube', tiktok: 'TikTok Shop',
  fbgroup: 'my Facebook group',
}
/** The label put before a link that has none. No dashes of any kind. */
export const DEST_LABEL: Record<LinkDestination, string> = {
  amazon: 'Check it out here on Amazon:',
  walmart: 'See it on Walmart:',
  ltk: 'Shop it on LTK:',
  blog: 'Read the full review on my blog:',
  youtube: 'Watch it on YouTube:',
  tiktok: 'Shop it on TikTok Shop:',
  fbgroup: 'Join the conversation in my Facebook group:',
}
export const UNKNOWN_LINK_LABEL = 'Check it out here:'
/** Words that already name the destination, so it is never named twice. */
export const DEST_SAID: Record<LinkDestination, RegExp> = {
  amazon: /amazon/i, walmart: /walmart/i, ltk: /\bltk\b/i, blog: /\bblog\b/i, youtube: /youtube/i, tiktok: /tiktok/i,
  fbgroup: /\bgroup\b/i,
}

// A cloaked link (Passport, geni.us) cannot say where it lands, so the code
// that MINTS one records it here (lib/passport-links, services/geniuslink,
// lib/channel-share-url). Keyed by URL or by blog host, both of which mean the
// same thing for every request, so a module-level map shared across requests
// is safe. Bounded, oldest out first.
const remembered = new Map<string, LinkDestination | string>()
const blogHosts = new Set<string>()
const MAX_REMEMBERED = 5000

function urlKey(url: string): string {
  return url.trim().replace(/#.*$/, '').replace(/\/+$/, '').replace(/^https?:\/\/(www\.)?/i, '').toLowerCase()
}
function hostOf(url: string): string {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, '') } catch { return '' }
}

/** Record where a short or cloaked link lands: a kind, or the URL it redirects
 *  to (classified when asked, so a geni.us wrapping the blog reads as blog). */
export function rememberLinkDestination(url: string | null | undefined, target: LinkDestination | string | null | undefined): void {
  if (!url || !target || !/^https?:\/\//i.test(url)) return
  if (remembered.size >= MAX_REMEMBERED) remembered.delete(remembered.keys().next().value as string)
  remembered.set(urlKey(url), target)
}

/** Record a creator's blog: every URL on its host is "my blog". */
export function rememberBlogUrl(url: string | null | undefined): void {
  const h = url ? hostOf(url) : ''
  if (h && !classifyHost(h)) blogHosts.add(h)
}

function classifyHost(h: string): LinkDestination | null {
  if (/(^|\.)amazon\.[a-z.]+$/.test(h) || /^(amzn\.(to|com|eu|asia)|a\.co)$/.test(h)) return 'amazon'
  if (/(^|\.)walmart\.com$/.test(h) || h === 'walmrt.us') return 'walmart'
  if (/(^|\.)shopltk\.com$/.test(h) || h === 'liketk.it' || /(^|\.)ltk\.app$/.test(h)) return 'ltk'
  if (/(^|\.)youtube\.com$/.test(h) || h === 'youtu.be') return 'youtube'
  if (/(^|\.)tiktok\.com$/.test(h)) return 'tiktok'
  return null
}

/** Where a link lands, as MVP knows it, or null when it truly does not know.
 *  Never guesses Amazon: a geni.us or Passport link MVP did not see minted is
 *  unknown, not Amazon. */
export function linkDestination(url: string, known?: Record<string, LinkDestination | string>, depth = 0): LinkDestination | null {
  if (depth > 3) return null
  const fromKnown = known && (known[url] ?? Object.entries(known).find(([k]) => urlKey(k) === urlKey(url))?.[1])
  const target = fromKnown || remembered.get(urlKey(url))
  if (target) {
    if (target in DEST_NAME) return target as LinkDestination
    if (/^https?:\/\//i.test(target)) return linkDestination(target, known, depth + 1)
  }
  const h = hostOf(url)
  if (!h) return null
  if (/(^|\.)facebook\.com$/.test(h) && /^https?:\/\/[^/]+\/groups\//i.test(url)) return 'fbgroup'
  return classifyHost(h) ?? (blogHosts.has(h) ? 'blog' : null)
}

/** A store outside the kinds above (Best Buy, Target, Home Depot and the
 *  rest of lib/link-in-bio's list), read from the address, or from where a
 *  short link was recorded to land. Null when it is no known store. Before
 *  this (overnight audit, 2026-12-20) a Best Buy or Target link, plain or
 *  cloaked, was labelled "Check it out here:" without its store. */
export function otherStoreOf(url: string, known?: Record<string, LinkDestination | string>): string | null {
  const fromKnown = known && (known[url] ?? Object.entries(known).find(([k]) => urlKey(k) === urlKey(url))?.[1])
  const target = fromKnown || remembered.get(urlKey(url))
  const final = typeof target === 'string' && /^https?:\/\//i.test(target) ? target : url
  return retailerForItem({ url: final })
}
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
export const storeSaid = (store: string, context: string) => squash(context).includes(squash(store))

const URL_RE = /https?:\/\/[^\s<>"'\])]+/g
// A label that already introduces the link but names no store: "Get it here 👉".
const SEPARATOR_END = /\s*(?::|👉|→|➡️?|⬇️?)\s*$/u

/** Precede every URL with a plain label naming where the click goes. A link
 *  whose line (or the line above, when the link starts its own line) already
 *  names the destination is left alone, so nothing is ever labelled twice.
 *  markdownV2: Telegram text, where links are [text](url) spans and the span
 *  text is the label. */
export function labelLinks(text: string, known?: Record<string, LinkDestination | string>, opts: { markdownV2?: boolean } = {}): string {
  let t = text || ''
  if (opts.markdownV2) {
    return t.replace(/\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g, (whole, label: string, url: string) => {
      const plain = url.replace(/\\(.)/g, '$1')
      const dest = linkDestination(plain, known)
      if (!dest) {
        const store = otherStoreOf(plain, known)
        return store && !storeSaid(store, label) ? `[${label.replace(SEPARATOR_END, '').trim()} on ${store}](${url})` : whole
      }
      if (DEST_SAID[dest].test(label)) return whole
      return `[${label.replace(SEPARATOR_END, '').trim()} on ${DEST_NAME[dest]}](${url})`
    })
  }
  const matches = [...t.matchAll(URL_RE)].reverse()
  for (const m of matches) {
    const idx = m.index ?? 0
    const url = m[0].replace(/[.,!?;:]+$/, '')
    const dest = linkDestination(url, known)
    const lineStart = t.lastIndexOf('\n', idx - 1) + 1
    const before = t.slice(lineStart, idx)
    let context = before
    if (!/[A-Za-z]/.test(before)) {
      // The link starts its own line: the line above is its label.
      const prev = t.slice(0, lineStart).replace(/\s+$/, '')
      context = `${prev.slice(prev.lastIndexOf('\n') + 1)} ${before}`
    }
    const sep = SEPARATOR_END.exec(before)
    const labelled = /[A-Za-z]/.test(before) && !!sep
    // MID-SENTENCE, THE LABEL JOINS THE SENTENCE. "and grab it url" becomes
    // "and grab it here on Amazon: url", not "and grab it Check it out here
    // on Amazon: url". A link on its own line gets the full label.
    const midLine = /[A-Za-z0-9]\s*$/.test(before) && !labelled
    if (!dest) {
      const store = otherStoreOf(url, known)
      if (store) {
        if (storeSaid(store, context)) continue
        if (labelled && sep) {
          const at = lineStart + (sep.index ?? 0)
          t = `${t.slice(0, at)} on ${store}${t.slice(at)}`
          continue
        }
        t = `${t.slice(0, idx)}${midLine ? `here on ${store}:` : `See it on ${store}:`} ${t.slice(idx)}`
        continue
      }
      if (labelled || /[A-Za-z].*(?::|👉|→)\s*$/u.test(context.trim()) || /check it out here/i.test(context)) continue
      t = `${t.slice(0, idx)}${midLine ? 'here:' : UNKNOWN_LINK_LABEL} ${t.slice(idx)}`
      continue
    }
    if (DEST_SAID[dest].test(context)) continue
    // A LABEL LINE ABOVE ("Full review:") is given the store, rather than a
    // second label under it: "Full review on my blog:".
    if (!/[A-Za-z]/.test(before)) {
      const prevEnd = t.slice(0, lineStart).replace(/\s+$/, '').length
      const prevLine = t.slice(t.lastIndexOf('\n', prevEnd - 1) + 1, prevEnd)
      if (/[A-Za-z]\s*:$/.test(prevLine)) {
        const colon = prevEnd - 1
        t = `${t.slice(0, colon).replace(/\s+$/, '')} on ${DEST_NAME[dest]}${t.slice(colon)}`
        continue
      }
    }
    if (labelled && sep) {
      // "Get it here 👉 url" becomes "Get it here on Amazon 👉 url".
      const at = lineStart + (sep.index ?? 0)
      t = `${t.slice(0, at)} on ${DEST_NAME[dest]}${t.slice(at)}`
      continue
    }
    t = `${t.slice(0, idx)}${midLine ? `here on ${DEST_NAME[dest]}:` : DEST_LABEL[dest]} ${t.slice(idx)}`
  }
  return t
}

// ─── Per platform ────────────────────────────────────────────────────────────

export type DisclosurePlatform = 'twitter' | 'bluesky' | 'threads' | 'instagram' | 'pinterest' | 'facebook' | 'linkedin' | 'telegram'

/** Hard limits the post has to fit AFTER the tags and labels are in. The body
 *  is what gets cut, never a tag, a label or a link. Telegram is MarkdownV2 and
 *  is not cut here (its tags lead, so its own length slice cannot reach them). */
export const DISCLOSURE_LIMITS: Record<DisclosurePlatform, { maxChars: number | null; maxHashtags: number | null }> = {
  twitter: { maxChars: SOCIAL_LIMITS.twitter, maxHashtags: null },
  bluesky: { maxChars: SOCIAL_LIMITS.bluesky, maxHashtags: null },
  threads: { maxChars: SOCIAL_LIMITS.threads, maxHashtags: null },
  // Instagram's own cap since its 2025 change: 5 hashtags a post, #ad included.
  instagram: { maxChars: 2200, maxHashtags: 5 },
  pinterest: { maxChars: SOCIAL_LIMITS.pinterest, maxHashtags: null },
  facebook: { maxChars: null, maxHashtags: null },
  linkedin: { maxChars: SOCIAL_LIMITS.linkedin, maxHashtags: null },
  telegram: { maxChars: null, maxHashtags: null },
}

/** The hashtag rulebook's name for each platform here (lib/hashtag-engine). */
const DISCLOSURE_TAG_PLATFORM: Record<DisclosurePlatform, TagPlatform> = {
  twitter: 'x', bluesky: 'bluesky', threads: 'threads', instagram: 'instagram', pinterest: 'pinterest', facebook: 'facebook', linkedin: 'linkedin', telegram: 'telegram',
}

const TAGS_ON_FIRST_LINE = new Set<DisclosurePlatform>(['twitter', 'bluesky', 'threads', 'instagram', 'pinterest', 'telegram'])

const HASHTAG_RE = /(?<![\w#\\])#[\p{L}\p{N}_]+/gu
const isAdTag = (h: string) => /^#(ad|sponsored)$/i.test(h)

/** Drop topical hashtags from the end until the post (with #ad #sponsored)
 *  is within the platform's hashtag limit. The disclosure tags never go. */
function capHashtags(text: string, max: number): string {
  const tags = [...text.matchAll(HASHTAG_RE)]
  const topical = tags.filter((m) => !isAdTag(m[0]))
  // The disclosure tags present count toward the cap and always stay.
  let excess = topical.length + (tags.length - topical.length) - max
  if (excess <= 0) return text
  let t = text
  for (const m of topical.reverse()) {
    if (excess <= 0) break
    const i = m.index ?? 0
    t = `${t.slice(0, i)}${t.slice(i + m[0].length)}`
    excess--
  }
  return tidy(t)
}

/** Cut the prose so the whole post fits `max`, protecting every link with its
 *  label and every #ad / #sponsored. */
function fitBody(text: string, max: number): string {
  if (text.length <= max) return text
  const protect: Array<[number, number]> = []
  for (const m of text.matchAll(URL_RE)) {
    const i = m.index ?? 0
    const lineStart = text.lastIndexOf('\n', i - 1) + 1
    protect.push([Math.max(lineStart, i - 48), i + m[0].length])
  }
  for (const name of ['ad', 'sponsored'] as const) {
    for (const m of text.matchAll(tagRe(name))) protect.push([m.index ?? 0, (m.index ?? 0) + m[0].length])
  }
  protect.sort((a, b) => a[0] - b[0])
  const pieces: Array<{ s: string; locked: boolean }> = []
  let pos = 0
  for (const [a, b] of protect) {
    if (b <= pos) continue
    const start = Math.max(a, pos)
    if (start > pos) pieces.push({ s: text.slice(pos, start), locked: false })
    pieces.push({ s: text.slice(start, b), locked: true })
    pos = b
  }
  if (pos < text.length) pieces.push({ s: text.slice(pos), locked: false })

  for (let guard = 0; guard < 20; guard++) {
    const total = pieces.reduce((n, p) => n + p.s.length, 0)
    let over = total - max
    if (over <= 0) break
    const free = pieces.filter((p) => !p.locked && p.s.trim().length > 1)
    if (!free.length) break
    const p = free.reduce((a, b) => (b.s.trim().length > a.s.trim().length ? b : a))
    const lead = /^\s*/.exec(p.s)?.[0] ?? ''
    const trail = /\s*$/.exec(p.s)?.[0] ?? ''
    const core = p.s.trim()
    const keep = core.length - over - 1 // one for the ellipsis
    if (keep <= 3) { p.s = lead || trail ? ' ' : ''; over -= core.length; continue }
    let cut = core.slice(0, keep)
    const sp = cut.lastIndexOf(' ')
    if (sp > keep * 0.6) cut = cut.slice(0, sp)
    p.s = `${lead}${cut.replace(/[\s.,;:!?]+$/, '')}…${trail || ''}`
  }
  const out = tidy(pieces.map((p) => p.s).join(''))
  // Last resort, never expected: the links alone outgrow the limit. The tags
  // lead, so a slice from the end still keeps them.
  return out.length <= max ? out : out.slice(0, max)
}

/**
 * The one call every social publisher makes on the text it is about to send:
 * a label naming the destination before every link, #ad and #sponsored once
 * each inside the fold, and the whole thing back inside the platform's limits
 * by trimming the body. Idempotent: running it twice changes nothing.
 */
/** Every link in the post goes to a Facebook Group (and there is one): no
 *  affiliate or outside link in it. */
export function onlyGroupLinks(text: string): boolean {
  const links = String(text || '').match(/https?:\/\/[^\s<>()]+/gi) || []
  return links.length > 0 && links.every((l) => isFacebookGroupLink(l.replace(/[.,!?;:]+$/, '')))
}

/** Both tags once, closing the post. */
function tagsLast(text: string): string {
  const t = tidy(String(text || '').replace(tagRe('ad'), '').replace(tagRe('sponsored'), ''))
  return t ? `${t}\n\n#ad #sponsored` : '#ad #sponsored'
}

export function discloseSocialPost(
  text: string,
  platform: DisclosurePlatform,
  opts: { known?: Record<string, LinkDestination | string>; tagsLast?: boolean } = {},
): string {
  const md = platform === 'telegram'
  let t = labelLinks(text || '', opts.known, { markdownV2: md })
  // THE GROUP THEN PAGE POST (Seb, 2026-10-20: "I just don't want the hashtag
  // ad and sponsored the first thing they see ... then have the Facebook
  // group permalink for that post. And then after that, under there, you can
  // put hashtag ad"). Only a Facebook Page post whose every link is the
  // creator's own Group: the affiliate link and its disclosure are in the
  // Group post, which still opens with them. A post with any other link keeps
  // the tags where the rule below puts them.
  if (platform === 'facebook' && opts.tagsLast && onlyGroupLinks(t)) t = tagsLast(t)
  else t = ensureAdTags(t, { markdownV2: md, firstLine: TAGS_ON_FIRST_LINE.has(platform), afterLinkLead: platform === 'facebook', onlyAd: platform === 'instagram' })
  // THE HASHTAG SAFETY NET (lib/hashtag-engine fitHashtags), on every post:
  // duplicates, spam and years out, and no more than the platform takes.
  // Telegram is MarkdownV2, where every # is written \#: the tags are read
  // unescaped, netted, and every # escaped again (it had no net at all).
  if (!md) t = fitHashtags(t, DISCLOSURE_TAG_PLATFORM[platform])
  else t = fitHashtags(t.replace(/\\#(?=\d*[A-Za-z])/g, '#'), DISCLOSURE_TAG_PLATFORM[platform]).replace(/(?<!\\)#(?=\d*[A-Za-z])/g, '\\#')
  const lim = DISCLOSURE_LIMITS[platform]
  if (lim.maxHashtags) t = capHashtags(t, lim.maxHashtags)
  if (lim.maxChars) t = fitBody(t, lim.maxChars)
  return t
}
