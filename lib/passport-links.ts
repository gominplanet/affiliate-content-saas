// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Passport Links — MVP-native geo-routing affiliate links (migration 282).
//
// One short link per product resolves, at click time, to the visitor's own
// country's Amazon store with the creator's tag for that country. This module
// holds the country → marketplace map, the destination builder, and the
// get-or-create for a link's short code. The redirect route (app/go/[code]) and
// the link-builders (blog / social) use it.

import { createAdminClient } from '@/lib/supabase/admin'
import { canUsePassport } from '@/lib/feature-access'
import { mintVerdict } from '@/lib/passport-abuse'
import { normalizeTier } from '@/lib/tier'
import { rememberLinkDestination } from '@/lib/social-disclaimer'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

/** ISO-3166 alpha-2 country → the Amazon marketplace to send that visitor to.
 *  Only the marketplaces with an Associates program are listed; a country not
 *  here falls back to the US store + US tag (so the click still earns). Vercel's
 *  x-vercel-ip-country gives us the alpha-2 code on every request. */
export const AMAZON_MARKETPLACES: Record<string, { host: string; code: string }> = {
  US: { host: 'www.amazon.com', code: 'US' },
  CA: { host: 'www.amazon.ca', code: 'CA' },
  GB: { host: 'www.amazon.co.uk', code: 'GB' },
  IE: { host: 'www.amazon.ie', code: 'IE' },
  DE: { host: 'www.amazon.de', code: 'DE' },
  FR: { host: 'www.amazon.fr', code: 'FR' },
  IT: { host: 'www.amazon.it', code: 'IT' },
  ES: { host: 'www.amazon.es', code: 'ES' },
  NL: { host: 'www.amazon.nl', code: 'NL' },
  SE: { host: 'www.amazon.se', code: 'SE' },
  PL: { host: 'www.amazon.pl', code: 'PL' },
  BE: { host: 'www.amazon.com.be', code: 'BE' },
  JP: { host: 'www.amazon.co.jp', code: 'JP' },
  AU: { host: 'www.amazon.com.au', code: 'AU' },
  IN: { host: 'www.amazon.in', code: 'IN' },
  MX: { host: 'www.amazon.com.mx', code: 'MX' },
  BR: { host: 'www.amazon.com.br', code: 'BR' },
  SG: { host: 'www.amazon.sg', code: 'SG' },
  AE: { host: 'www.amazon.ae', code: 'AE' },
  SA: { host: 'www.amazon.sa', code: 'SA' },
  TR: { host: 'www.amazon.com.tr', code: 'TR' },
}

/** mvpl.ink is THE Passport domain. Not a configured option that happens to be
 *  set today: every Passport link is on it, and PASSPORT_LINK_BASE exists only
 *  to point a different environment somewhere else.
 *
 *  It used to be the other way round, with the env var required and the app's
 *  own origin as the fallback. That fallback is the failure this default
 *  removes: one deploy, cron or preview without the variable mints links on
 *  www.mvpaffiliate.io/go/<code> instead, and those links are already published
 *  in descriptions by the time anyone notices the domain changed halfway down a
 *  creator's channel. Both shapes keep resolving, so nothing already out there
 *  breaks, but nothing new should be minted on the wrong one.
 *
 *  A BARE APEX (a host with a single label before the TLD, e.g. mvpl.ink) is
 *  upgraded to its www host: the apex is a redirect-only domain that times out
 *  for many visitors (ERR_TIMED_OUT), while www.<domain> serves the redirect
 *  directly in one clean hop. A base that already carries a subdomain
 *  (https://www.mvpl.ink) is used as-is, so this stays overridable. */
const PASSPORT_DOMAIN = 'https://www.mvpl.ink'

function brandedShortBase(): string {
  const explicit = (process.env.PASSPORT_LINK_BASE || '').trim().replace(/\/+$/, '') || PASSPORT_DOMAIN
  try {
    const u = new URL(explicit)
    if (u.hostname.split('.').length === 2) {
      u.hostname = `www.${u.hostname}`
      return u.origin
    }
  } catch { /* not a parseable URL → fall through to the raw value */ }
  return explicit
}

/** The base URL a Passport Link is built on: www.mvpl.ink, or whatever
 *  PASSPORT_LINK_BASE points a non-production environment at. No trailing
 *  slash. */
export function passportLinkBase(): string {
  return brandedShortBase()
}

/** Full public URL for a link code: www.mvpl.ink/x7k. The redirect is served at
 *  the root via a host rewrite, so there is no /go segment. The app's own
 *  /go/<code> route stays alive for links minted before the domain existed. */
export function passportLinkUrl(code: string): string {
  return `${brandedShortBase()}/${code}`
}

/** Extract a Passport link CODE from a URL, or null if it isn't one. Recognizes
 *  both shapes: the branded short domain at the root (www.mvpl.ink/<code>) and
 *  the app-origin fallback (/go/<code>). Used to resolve a pasted Passport link
 *  back to its product without following the geo-routing redirect. */
export function passportCodeFromUrl(raw: string | null | undefined): string | null {
  const s = (raw || '').trim()
  if (!s) return null
  let u: URL
  try { u = new URL(s) } catch { return null }
  const host = u.hostname.toLowerCase().replace(/^www\./, '')
  const codeRe = /^([A-Za-z0-9]{4,16})$/
  // /go/<code> on any host (the app-origin fallback shape).
  const go = u.pathname.match(/^\/go\/([A-Za-z0-9]{4,16})\/?$/)
  if (go) return go[1]
  // Branded short domain (from env, else the known mvpl.ink): code at the root.
  let brandedHost = ''
  try { brandedHost = new URL(passportLinkBase()).hostname.toLowerCase().replace(/^www\./, '') } catch { /* ignore */ }
  const isBranded = host === 'mvpl.ink' || (!!brandedHost && host === brandedHost)
  if (isBranded) {
    const seg = u.pathname.replace(/^\/+/, '').replace(/\/+$/, '')
    const m = seg.match(codeRe)
    if (m) return m[1]
  }
  return null
}

/** Normalize a visitor country header to an alpha-2 key we map on. UK → GB. */
export function normalizeCountry(raw: string | null | undefined): string {
  const c = (raw || '').trim().toUpperCase()
  if (c === 'UK') return 'GB'
  return /^[A-Z]{2}$/.test(c) ? c : 'US'
}

/**
 * Best-effort device / browser / OS from a User-Agent string, for the dashboard
 * breakdowns (the same slices Geniuslink shows). Deliberately lightweight: a few
 * ordered regex checks, no dependency. Returns null fields for an empty/unknown
 * UA so the analytics side can bucket them as "Unknown".
 */
/**
 * What kind of visitor was that?
 *
 * THE BOT TEST RUNS FIRST, AND THAT IS THE WHOLE POINT. It used to run last,
 * after Chrome and Safari. Modern Googlebot, Bingbot, AhrefsBot and most
 * scrapers carry "Chrome/" in their user agent, so every one of them matched
 * Chrome and was counted as a human click. The bot tally only ever caught the
 * naive ones like facebookexternalhit, and the headline "real clicks" number a
 * creator uses to judge their own channel was inflated by an unknown amount.
 * Anything that says it is a bot is a bot, whatever else it claims to be.
 *
 * AND AN UNRECOGNISED AGENT IS NOT A DESKTOP. Device used to fall through to
 * 'Desktop' for any user agent that was not mobile-shaped, so curl,
 * python-requests, headless tooling and empty agents were all filed as desktop
 * visitors. On one real account that was 329 of 453 clicks. Now a device is
 * only claimed when an actual browser was identified; everything else returns
 * null and is reported as unclassified, which is the true answer.
 */
export function parseUserAgent(ua: string | null | undefined): { device: string | null; browser: string | null; os: string | null } {
  const s = (ua || '').trim()
  if (!s) return { device: null, browser: null, os: null }

  // ── Bots, first, before anything can mistake one for Chrome ───────────────
  // Two families: things that announce themselves as crawlers or previewers,
  // and non-browser HTTP clients. Both are traffic; neither is a reader.
  const BOT = new RegExp([
    // self-declared crawlers and link previewers
    // (not Cubot, a phone maker: "CUBOT X30" is a person on an Android phone)
    '(?<!cu)bot\\b', '\\bbots\\b', 'crawler', 'spider', 'slurp', 'archiver', 'scraper',
    'facebookexternalhit', 'whatsapp', 'slackbot', 'discordbot', 'telegrambot',
    'twitterbot', 'linkedinbot', 'pinterestbot', 'redditbot', 'embedly', 'quora link preview',
    'applebot', 'googlebot', 'bingbot', 'bingpreview', 'yandex', 'duckduckbot', 'duckassistbot', 'baiduspider',
    'semrush', 'ahrefs', 'mj12', 'dotbot', 'petalbot', 'dataforseo', 'screaming frog',
    'google-inspectiontool', 'chrome-lighthouse', 'gptbot', 'ccbot', 'claudebot', 'perplexity',
    // headless and scripted clients
    'headlesschrome', 'phantomjs', 'puppeteer', 'playwright', 'selenium',
    'python-requests', 'python-urllib', 'aiohttp', 'httpx', 'scrapy',
    'curl/', 'wget', 'libwww', 'go-http-client', 'okhttp', 'axios', 'node-fetch',
    'java/', 'apache-httpclient', 'postmanruntime', 'insomnia', 'guzzle', 'restsharp',
    // a WordPress site fetching the link itself (pingbacks, link checkers):
    // "WordPress/7.1; https://site.com". Thousands a week on a busy site.
    '^wordpress/', 'wp-cron', 'jetpack',
    // link scanners seen in the click log
    'google-safety', 'lightpanda', 'skywatch', 'linkring', 'piiksi',
    // a client that names itself with a bare runtime or a single word
    '^node$', '^google$',
    // self-declared tools carry their own home page: "(compatible; X/1.0; +https://...)"
    '\\+https?://',
    // browsers that have not existed for twenty years
    'msie [1-6]\\.', 'windows 9[58]',
  ].join('|'), 'i')
  if (BOT.test(s)) return { device: null, browser: 'Bot', os: null }

  // ── Browser. Order matters: Edge, Brave and Opera all masquerade as Chrome,
  // and every Chrome user agent also carries "Safari". ─────────────────────
  let browser: string | null = null
  if (/Edg[eA]?\//i.test(s)) browser = 'Edge'
  else if (/OPR\/|Opera/i.test(s)) browser = 'Opera'
  else if (/SamsungBrowser/i.test(s)) browser = 'Samsung Internet'
  else if (/Firefox\/|FxiOS/i.test(s)) browser = 'Firefox'
  else if (/CriOS|Chrome\//i.test(s)) browser = 'Chrome'
  else if (/Safari\//i.test(s) && /AppleWebKit/i.test(s)) browser = 'Safari'

  // No browser identified means we genuinely do not know what this was. Saying
  // "Desktop" here is how a dashboard reports 414 desktop visitors it never saw.
  if (!browser) return { device: null, browser: null, os: null }

  let os: string | null = null
  if (/iPhone|iPad|iPod/i.test(s)) os = 'iOS'
  else if (/Android/i.test(s)) os = 'Android'
  else if (/Windows NT/i.test(s)) os = 'Windows'
  else if (/Mac OS X|Macintosh/i.test(s)) os = 'macOS'
  else if (/CrOS/i.test(s)) os = 'ChromeOS'
  else if (/Linux/i.test(s)) os = 'Linux'

  // A tablet is an iPad, or an Android without the "Mobile" token.
  let device: string
  if (/iPad|Tablet|PlayBook|Silk/i.test(s) || (/Android/i.test(s) && !/Mobile/i.test(s))) device = 'Tablet'
  else if (/Mobi|iPhone|iPod|Android.*Mobile|Windows Phone/i.test(s)) device = 'Mobile'
  else device = 'Desktop'

  return { device, browser, os }
}

export interface PassportDestination {
  url: string
  marketplace: string // amazon host we chose
  country: string     // resolved alpha-2
  usedFallback: boolean
}

/**
 * Build the destination Amazon URL for a click: the visitor's marketplace + the
 * creator's tag there. Falls back to the US store + US tag for any country the
 * creator has no tag in, so a click is never wasted.
 *   countryTags: { GB: "brand-21", DE: "brand-21", ... }  (US omitted — that's defaultTag)
 */
export function buildPassportDestination(
  asin: string,
  visitorCountry: string,
  countryTags: Record<string, string> | null | undefined,
  defaultTag: string | null,
): PassportDestination {
  const country = normalizeCountry(visitorCountry)
  const tags = countryTags || {}
  const localTag = (tags[country] || '').trim()
  const usTag = (defaultTag || '').trim()
  const mkt = AMAZON_MARKETPLACES[country]

  // Send them local ONLY if we have both a marketplace AND a tag for it — a local
  // store with no valid local tag wouldn't track, so fall back to US instead.
  if (mkt && localTag) {
    return {
      url: `https://${mkt.host}/dp/${asin}${localTag ? `?tag=${encodeURIComponent(localTag)}` : ''}`,
      marketplace: mkt.host, country, usedFallback: false,
    }
  }
  const usHost = AMAZON_MARKETPLACES.US.host
  return {
    url: `https://${usHost}/dp/${asin}${usTag ? `?tag=${encodeURIComponent(usTag)}` : ''}`,
    marketplace: usHost, country, usedFallback: true,
  }
}

/**
 * Why a Passport mint did not produce a link.
 *
 *   off            Passport Links is switched off. Nothing is wrong.
 *   tier           The flag is set but the plan does not include Passport.
 *   bad-asin       Not a 10-character ASIN, so there is nothing to route.
 *   mint-failed    Passport IS on and we could not produce a link.
 *   error          The lookup itself threw.
 *
 * The last two are the ones that matter. Everything below used to collapse into
 * a bare `null`, which made "the creator has Passport off" and "the creator has
 * Passport on and we just published a plain Amazon link instead" the same value.
 * Every caller read that null as the first one and said nothing, so the second
 * one has never once appeared on a screen.
 */
export type PassportMintReason = 'ok' | 'off' | 'tier' | 'bad-asin' | 'mint-failed' | 'error'

export interface PassportMintResult {
  url: string | null
  reason: PassportMintReason
}

/**
 * The one gate every content surface uses: return the creator's Passport Link URL
 * for a product WHEN Passport Links is ON, else null. A null means "not enabled" —
 * the caller then falls through to its existing behavior (Geniuslink, plain tag,
 * whatever is configured). So turning Passport Links off changes nothing anywhere.
 *
 * `source` is baked into the short code (its own clean link per surface), stored
 * on the row, and read back at redirect time for analytics + the Amazon ascsubtag
 * (per-video / per-surface attribution). `db` can be the user's session client or
 * the admin client.
 *
 * Callers that need to tell a switched-off Passport apart from a broken one call
 * passportLinkForUserDetailed below. This stays the plain form so the twenty-odd
 * existing call sites keep their exact behaviour.
 */
export async function passportLinkForUser(
  _db: Db, userId: string, asin: string, opts?: { source?: string | null; title?: string | null },
): Promise<string | null> {
  return (await passportLinkForUserDetailed(_db, userId, asin, opts)).url
}

/** passportLinkForUser, plus WHY it came back empty. See PassportMintReason. */
export async function passportLinkForUserDetailed(
  _db: Db, userId: string, asin: string, opts?: { source?: string | null; title?: string | null },
): Promise<PassportMintResult> {
  const a = (asin || '').trim().toUpperCase()
  if (!/^[A-Z0-9]{10}$/.test(a)) return { url: null, reason: 'bad-asin' }
  try {
    // SERVICE ROLE, not the caller's client, and this is the whole reason
    // Passport never reached a single blog post.
    //
    // Blog generation runs through the job queue, which calls /api/blog/generate
    // internally with a service header and NO user session. The client handed in
    // here therefore has no auth.uid(), so RLS on integrations returned nothing,
    // the eligibility check read that as "Passport is off", and the route fell
    // back to a plain tagged Amazon link. The insert into passport_links would
    // have failed the same way a moment later.
    //
    // Nothing was logged and nothing was on screen. One creator with Passport ON
    // had 113 working Geniuslink posts, switched Passport on, and every post
    // after that shipped a bare Amazon URL. His Co-Pilot said Passport Links was
    // his style the whole time, because THAT path already used the admin client
    // (see generate-metadata) and minted fine.
    //
    // Minting a link is a system action taken on the creator's behalf, so it
    // belongs on the service role in every caller, exactly as the YouTube path
    // has always done it. userId is resolved from auth by every caller before it
    // reaches here.
    const db = createAdminClient() as unknown as Db
    const { data: ig } = await db.from('integrations').select('passport_links_enabled, tier').eq('user_id', userId).maybeSingle()
    if (!ig?.passport_links_enabled) return { url: null, reason: 'off' }
    // Every PAID plan, per canUsePassport / NAV_ACCESS.passport: Creator, Amazon,
    // Studio, Pro and admin. (This comment used to read "Studio + Pro only",
    // which stopped being true when the Amazon plan shipped and would have sent
    // the next reader looking for a tier bug that is not there.)
    if (!canUsePassport(normalizeTier(ig?.tier))) return { url: null, reason: 'tier' }
    // limit(1), not maybeSingle(): two rows flagged default is a data quirk, not
    // a reason to fail the whole mint and drop the creator to a plain link.
    const { data: siteRows } = await db.from('wordpress_sites').select('id').eq('user_id', userId).eq('is_default', true).limit(1)
    const site = Array.isArray(siteRows) ? siteRows[0] : null
    const siteId = (site?.id as string | undefined) ?? null
    // The source is baked into its own code, so the URL stays clean (no ?s= tail).
    const code = await getOrCreatePassportLink(db, userId, siteId, { asin: a, label: opts?.title ?? null, source: opts?.source ?? null })
    if (!code) return { url: null, reason: 'mint-failed' }
    return { url: passportLinkUrl(code), reason: 'ok' }
  } catch {
    return { url: null, reason: 'error' }
  }
}

/**
 * The sentence to show when Passport was the creator's chosen link style and the
 * post went out without a Passport link anyway.
 *
 * A complete sentence, because every caller prints it as-is. It names what the
 * post actually shipped rather than what the setting says, which is the whole
 * point: the Affiliate setup panel on /amazon/social will keep reporting
 * "Passport Links" for as long as the toggle is on, and it is right to — the
 * setting IS Passport. Only the post can say what the link turned out to be.
 *
 * Returns null for the reasons that are not faults ('ok', and 'off' when the
 * creator simply is not using Passport).
 */
export function passportFallbackNote(reason: PassportMintReason): string | null {
  switch (reason) {
    case 'ok':
    case 'off':
      return null
    case 'tier':
      return 'Passport Links is switched on but is not part of your current plan, so this post used your plain Amazon link instead.'
    case 'bad-asin':
      return 'Passport Links needs an Amazon product (an ASIN) to geo-route, and this post did not have one, so it used the link as given.'
    case 'mint-failed':
    case 'error':
      return 'Passport Links is on, but a Passport link could not be created just now, so this post went out with your plain Amazon link. Your tag still earns; shoppers outside the US will land on the US store.'
  }
}

/**
 * Passport for ANY affiliate destination that ISN'T an Amazon ASIN — a non-Amazon
 * store/brand link, or a geni.us/short link already resolved to its underlying
 * store page. Passport cloaks + tracks it and 302s the visitor straight through
 * (forwarded as-is, so the destination must already carry the creator's own
 * affiliate params). Same gate as passportLinkForUser: returns the Passport URL
 * when Passport Links is ON (and the tier allows it) and the destination passes
 * the open-redirect guard, else null so the caller keeps its existing behavior.
 */
/**
 * What a Passport code actually points at: its ASIN, or its plain destination.
 *
 * Needed because a published post carries the creator's Passport link in its
 * body, and that link is opaque by design. Sharing it on Facebook re-posts the
 * BLOG-attributed link, so every social click lands in the analytics under
 * 'blog' and the per-surface breakdown the creator is reading is wrong. With the
 * target recovered, the share path can mint the same product under 'facebook'
 * instead.
 *
 * Service role for the same reason as everything else in this file: the
 * generation job has no user session, so RLS would hide the creator's own links
 * from their own post. Scoped to the owner regardless, so one creator can never
 * read another's target. Returns null on anything unexpected: the caller's
 * fallback is to post the link unchanged, which is correct, just less precise.
 */
export async function passportTargetForCode(
  userId: string,
  code: string,
): Promise<{ asin: string | null; destinationUrl: string | null } | null> {
  const c = (code || '').trim()
  if (!/^[A-Za-z0-9]{4,16}$/.test(c)) return null
  try {
    const db = createAdminClient() as unknown as Db
    const { data } = await db
      .from('passport_links')
      .select('asin, destination_url')
      .eq('user_id', userId)
      .eq('code', c)
      .limit(1)
    const row = Array.isArray(data) ? data[0] : null
    if (!row) return null
    return {
      asin: (row.asin as string | null) ?? null,
      destinationUrl: (row.destination_url as string | null) ?? null,
    }
  } catch {
    return null
  }
}

export async function passportLinkForDestination(
  _db: Db, userId: string, destinationUrl: string, opts?: { source?: string | null; title?: string | null },
): Promise<string | null> {
  const dest = (destinationUrl || '').trim()
  if (!isSafePassportDestination(dest)) return null
  try {
    // Service role, for the same reason as passportLinkForUser above: the blog
    // job has no user session, so RLS hides the creator's own row from their own
    // generation and Passport silently never happens.
    const db = createAdminClient() as unknown as Db
    const { data: ig } = await db.from('integrations').select('passport_links_enabled, tier').eq('user_id', userId).maybeSingle()
    if (!ig?.passport_links_enabled) return null
    if (!canUsePassport(normalizeTier(ig?.tier))) return null
    // limit(1), not maybeSingle(): two rows flagged default is a data quirk, not
    // a reason to fail the whole mint and drop the creator to a plain link.
    const { data: siteRows } = await db.from('wordpress_sites').select('id').eq('user_id', userId).eq('is_default', true).limit(1)
    const site = Array.isArray(siteRows) ? siteRows[0] : null
    const siteId = (site?.id as string | undefined) ?? null
    const code = await getOrCreatePassportLink(db, userId, siteId, { destinationUrl: dest, label: opts?.title ?? null, source: opts?.source ?? null })
    if (!code) return null
    return passportLinkUrl(code)
  } catch {
    return null
  }
}

const CODE_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789' // no look-alikes (0/o/1/l)
function randomCode(len = 7): string {
  let s = ''
  for (let i = 0; i < len; i++) {
    // crypto for uniform, collision-resistant codes. Fall back to Math.random if
    // crypto is somehow absent — a fixed 0 would make every code "aaaaaaa" and
    // collide on the unique index forever (mint would 500 on every new link).
    const r = globalThis.crypto?.getRandomValues
      ? globalThis.crypto.getRandomValues(new Uint32Array(1))[0] / 0x100000000
      : Math.random()
    const n = Math.floor(r * CODE_ALPHABET.length)
    s += CODE_ALPHABET[n] || CODE_ALPHABET[0]
  }
  return s
}

/**
 * Guardrail for a non-Amazon "branded short link" destination. A Passport link
 * 302s the visitor to this URL under our own domain, so we refuse to point it at
 * anything but a normal public web page: http/https only, a real external host,
 * never a private/loopback/link-local address, our own domains (no self-referential
 * loops or auth-path abuse), or a userinfo-in-URL phishing trick. This keeps the
 * feature (any retailer or brand page) while stopping mvpl.ink from being turned
 * into an open redirector to internal hosts or credential-harvest pages.
 */
export function isSafePassportDestination(raw: string): boolean {
  let u: URL
  try { u = new URL((raw || '').trim()) } catch { return false }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
  if (u.username || u.password) return false // https://amazon.com@evil.tld/ trick
  const host = u.hostname.toLowerCase()
  if (!host || !host.includes('.')) return false // no bare hosts / "localhost"
  // Our own domains — never redirect back to the app (auth pages, redirect loops).
  if (/(^|\.)(mvpaffiliate\.io|mvpl\.ink)$/.test(host)) return false
  // Raw IPs: block loopback / private / link-local / reserved ranges.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    const [a, b] = host.split('.').map(Number)
    if (a === 10 || a === 127 || a === 0 || a === 169 && b === 254) return false
    if (a === 192 && b === 168) return false
    if (a === 172 && b >= 16 && b <= 31) return false
    if (a >= 224) return false // multicast / reserved
  }
  if (host === '[::1]' || host.startsWith('[fc') || host.startsWith('[fd') || host.startsWith('[fe80')) return false
  if (/\.(local|internal|localhost|lan|corp|home)$/.test(host)) return false
  return true
}

/** Sanitize a source token: URL-safe, short, or null for "no source". */
export function normalizeSource(source: string | null | undefined): string | null {
  const s = (source || '').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 40)
  return s || null
}

/**
 * Map a link's attribution source to a default channel group name, so every new
 * Passport Link lands in a per-channel group automatically — the same MVP-<CHANNEL>
 * scheme MVP uses for Geniuslink groups (lib/geniuslink-group CHANNEL_GROUP_NAMES),
 * so a creator's Passport groups read just like their Geniuslink ones. Each social
 * platform gets its OWN group (MVP-FACEBOOK, MVP-PINTEREST, …) rather than a single
 * lumped "Social". Creators can rename / delete / reassign afterwards; this only
 * picks the starting bucket. Kept in sync with the SQL backfill (migrations 292/293)
 * and covered by scripts/test-passport-groups.ts.
 */
export function channelForSource(source: string | null | undefined): string {
  const s = normalizeSource(source)
  if (!s) return 'MVP-GENERAL'
  const l = s.toLowerCase()
  const perPlatform: Record<string, string> = {
    facebook: 'MVP-FACEBOOK',
    pinterest: 'MVP-PINTEREST',
    twitter: 'MVP-TWITTER',
    x: 'MVP-TWITTER',
    threads: 'MVP-THREADS',
    linkedin: 'MVP-LINKEDIN',
    bluesky: 'MVP-BLUESKY',
    telegram: 'MVP-TELEGRAM',
    tiktok: 'MVP-TIKTOK',
    instagram: 'MVP-INSTAGRAM',
    blog: 'MVP-BLOG',
    epc: 'MVP-EPC',
    scout: 'MVP-SCOUT',
    social: 'MVP-SOCIAL', // legacy blanket source (links minted before per-channel split)
  }
  if (perPlatform[l]) return perPlatform[l]
  // 'video' / 'youtube', or a bare 11-char YouTube video id used as the source.
  if (l === 'video' || l === 'youtube' || /^[A-Za-z0-9_-]{11}$/.test(s)) return 'MVP-YOUTUBE'
  return 'MVP-GENERAL'
}

/** Clean a user-supplied group name: trimmed, single-spaced, capped at 60. */
export function cleanGroupName(name: string | null | undefined): string {
  return (name || '').replace(/\s+/g, ' ').trim().slice(0, 60)
}

/**
 * Get the id of this creator's group by (case-insensitive) name, creating it if
 * missing. Small per-creator set, so we read them all and match in JS rather than
 * risk ilike wildcard surprises on user text. Returns null on empty name / failure.
 */
export async function getOrCreateGroup(db: Db, userId: string, name: string): Promise<string | null> {
  const n = cleanGroupName(name)
  if (!n) return null
  const findByName = async (): Promise<string | null> => {
    const { data } = await db.from('passport_groups').select('id, name').eq('user_id', userId)
    const rows = (data ?? []) as { id: string; name: string }[]
    const hit = rows.find((r) => (r.name || '').toLowerCase() === n.toLowerCase())
    return hit?.id ?? null
  }
  try {
    const existing = await findByName()
    if (existing) return existing
    const { data } = await db.from('passport_groups').insert({ user_id: userId, name: n }).select('id').maybeSingle()
    if (data?.id) return data.id as string
    // Lost a create race (unique index) → re-read.
    return await findByName()
  } catch {
    return null
  }
}

export interface PassportTarget {
  asin?: string | null            // Amazon product → geo-routed
  destinationUrl?: string | null  // any other link → cloaked + tracked redirect
  label?: string | null           // display label (dashboard)
  source?: string | null          // baked into the code for per-surface attribution
}

/**
 * Get the existing Passport Link code for (user, site, target, source), or mint a
 * new one. `target` is either an Amazon ASIN (geo-routed) OR a destination URL
 * (any other link, forwarded as-is). Uses the admin client so it works from
 * server routes; the unique index keeps one stable link per (user, site, target,
 * source). Returns the code, or null on invalid input / failure.
 */
export async function getOrCreatePassportLink(
  admin: Db, userId: string, siteId: string | null, target: PassportTarget,
): Promise<string | null> {
  return (await getOrCreatePassportLinkDetailed(admin, userId, siteId, target)).code
}

/** Why a Passport code was or was not produced.
 *   ok                  the code (existing or new)
 *   bad-target          neither a 10-character ASIN nor an http(s) address
 *   unsafe-destination  refused by isSafePassportDestination: a private or
 *                       raw-IP host, a username in the address, an MVP
 *                       address. The branded domain never forwards there.
 *   rate-limited        the account's mint limit (lib/passport-abuse)
 *   mint-failed         the database would not give or take a code */
export type PassportCodeReason = 'ok' | 'bad-target' | 'unsafe-destination' | 'rate-limited' | 'mint-failed'

/** getOrCreatePassportLink, plus why it came back empty. */
export async function getOrCreatePassportLinkDetailed(
  admin: Db, userId: string, siteId: string | null, target: PassportTarget,
): Promise<{ code: string | null; reason: PassportCodeReason }> {
  const r = await findOrMintPassportCode(admin, userId, siteId, target)
  // A Passport link cannot say where it lands; this is the code that knows. An
  // ASIN geo-routes to an Amazon store, anything else forwards to its URL.
  // Recorded for the label in front of it (lib/social-disclaimer).
  if (r.code) {
    const asinTarget = /^[A-Z0-9]{10}$/.test((target.asin || '').trim().toUpperCase())
    rememberLinkDestination(passportLinkUrl(r.code), asinTarget ? 'amazon' : (target.destinationUrl || '').trim())
  }
  return r
}

async function findOrMintPassportCode(
  admin: Db, userId: string, siteId: string | null, target: PassportTarget,
): Promise<{ code: string | null; reason: PassportCodeReason }> {
  const asin = (target.asin || '').trim().toUpperCase()
  const hasAsin = /^[A-Z0-9]{10}$/.test(asin)
  const dest = (target.destinationUrl || '').trim()
  const hasDest = /^https?:\/\/\S+$/i.test(dest)
  // Exactly one target kind. Amazon ASIN wins if somehow both were passed.
  if (!hasAsin && !hasDest) return { code: null, reason: 'bad-target' }
  const a: string | null = hasAsin ? asin : null
  const d: string | null = hasAsin ? null : dest.slice(0, 2048)
  // THE OPEN-REDIRECT GUARD, HERE FOR EVERY PATH (review 2026-12-07). It used
  // to run only in /api/passport/link and passportLinkForDestination, so a
  // Link in Bio tile, a showcase or a Levanta link minted through link-cloak
  // could point the shared branded domain at a raw IP, a
  // https://amazon.com@evil.tld/ address or an MVP auth page. Checked before
  // the existing-link lookup too, so a link minted before this guard is never
  // handed out again.
  if (d !== null && !isSafePassportDestination(d)) return { code: null, reason: 'unsafe-destination' }
  const src = normalizeSource(target.source)

  // Find this creator's existing link for the same target + source (Supabase
  // needs .is for null columns and .eq otherwise).
  //
  // ORDER + LIMIT 1, never maybeSingle(). maybeSingle() treats a second matching
  // row as an ERROR, and duplicates are reachable here: two generations racing on
  // the same product each insert before the other's read lands. Once that has
  // happened the read fails forever, the insert below then hits the unique index,
  // the retry re-reads and fails again, and this returns null on every future
  // call for that target. The caller reads null as "Passport is not available"
  // and quietly publishes a plain Amazon link instead of the creator's chosen
  // geo-routing link, with nothing logged and nothing on screen. Any of the
  // duplicates is a correct answer; the oldest keeps the link stable.
  const findExisting = async (): Promise<string | null> => {
    let q = admin.from('passport_links').select('code').eq('user_id', userId)
    q = a === null ? q.is('asin', null) : q.eq('asin', a)
    q = d === null ? q.is('destination_url', null) : q.eq('destination_url', d)
    q = siteId === null ? q.is('site_id', null) : q.eq('site_id', siteId)
    q = src === null ? q.is('source', null) : q.eq('source', src)
    const { data, error } = await q.order('created_at', { ascending: true }).limit(1)
    if (error) console.warn('[passport] existing-link lookup failed:', error.message)
    return ((Array.isArray(data) ? data[0]?.code : null) as string | undefined) || null
  }

  try {
    const existing = await findExisting()
    if (existing) return { code: existing, reason: 'ok' }

    // ── RATE LIMIT, and only here ─────────────────────────────────────────
    // Checked after findExisting, so re-using a link a creator already has
    // costs nothing and can never be blocked. The limit exists to stop one
    // account minting thousands of links and getting the shared domain
    // blocklisted, which would break every other creator's published links.
    //
    // Fails OPEN. If the count cannot be read, the link is minted. Refusing to
    // create links because a COUNT query failed would break a working feature
    // to prevent an abuse that is not happening, which is the wrong trade in
    // the same way a garment check that rejects on a hedge is.
    try {
      const since = (ms: number) => new Date(Date.now() - ms).toISOString()
      const [{ count: hourCount }, { count: dayCount }, { data: ig }] = await Promise.all([
        admin.from('passport_links').select('code', { count: 'exact', head: true })
          .eq('user_id', userId).gte('created_at', since(3_600_000)),
        admin.from('passport_links').select('code', { count: 'exact', head: true })
          .eq('user_id', userId).gte('created_at', since(86_400_000)),
        admin.from('integrations').select('tier').eq('user_id', userId).maybeSingle(),
      ])
      const verdict = mintVerdict(
        { lastHour: hourCount ?? 0, lastDay: dayCount ?? 0 },
        normalizeTier(ig?.tier),
      )
      if (!verdict.allowed) {
        // Loudly, and with the numbers, because this is also the alarm that
        // says an account is compromised or a loop is running.
        console.error(`[passport] mint refused for ${userId}: ${verdict.window} limit, ${hourCount ?? 0}/h ${dayCount ?? 0}/day`)
        return { code: null, reason: 'rate-limited' }
      }
    } catch (e) {
      console.warn('[passport] rate check skipped:', e instanceof Error ? e.message : e)
    }

    // Auto-assign the link to a channel group derived from its source (YouTube /
    // Blog / Social / …), so the groups analytics segment with no manual setup.
    // Best-effort: a grouping failure never blocks minting the link.
    let groupId: string | null = null
    try { groupId = await getOrCreateGroup(admin, userId, channelForSource(src)) } catch { groupId = null }

    // Mint a new code, retrying on the small chance of a code collision or a
    // concurrent create (the unique index catches the latter).
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = randomCode()
      const { data, error } = await admin.from('passport_links').insert({
        code, user_id: userId, site_id: siteId, asin: a, destination_url: d, source: src,
        label: (target.label || '').slice(0, 300) || null, group_id: groupId,
      }).select('code').maybeSingle()
      if (data?.code) return { code: data.code as string, reason: 'ok' }
      const race = await findExisting()
      if (race) return { code: race, reason: 'ok' }
      // Say why. A Passport link that cannot be minted downgrades the creator to
      // a plain Amazon link, and until now that happened in complete silence, so
      // a missing column or a broken policy looked identical to working fine.
      if (error) console.warn(`[passport] mint failed (attempt ${attempt + 1}):`, error.message)
    }
    return { code: null, reason: 'mint-failed' }
  } catch {
    return { code: null, reason: 'mint-failed' }
  }
}
