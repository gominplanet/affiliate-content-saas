// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// MVP'S SERVER NEVER FETCHES AN AMAZON PAGE (owner's decision, 2026-12-07).
//
// Product data comes from Keepa (services/keepa), Amazon's Creators API
// (services/amazon-creators) and MVP's own tables, never from amazon.com's
// product, search, video (/vdp), Live or storefront pages, and never by
// following a short link's redirects onto one. This file is the one answer to
// "is this an Amazon page?", used by every place that fetches a URL it did not
// write itself (lib/fetch-timeout, lib/product-link resolveFinalUrl, the
// og:image reader, ...). scripts/test-no-amazon-fetch.ts holds the codebase
// to it.
//
// KEPT ON PURPOSE (Seb confirmed both, 2026-12-07): reading where an amzn.to
// or a.co short link points (its one redirect, never the page it leads to),
// and Amazon's search suggestions as a member types (completion.amazon.com,
// a JSON list of keywords, not a page).
//
// NOT pages, so not refused here:
//   - api.amazon.com / api.amazon.co.uk / api.amazon.co.jp: the Login with
//     Amazon token endpoint the Creators API authenticates against
//   - creatorsapi.amazon: the Creators API itself (a .amazon host, not amazon.*)
//   - m.media-amazon.com and the other image servers: product photos, not pages
//   - amzn.to / a.co / amzn.eu / amzn.asia: Amazon's link shortener. Reading
//     the one redirect it answers with (redirect: 'manual') is how a short link
//     becomes an ASIN; following that redirect onto amazon.* is what is refused.
//
// Pure, with no imports, so client and server code can both use it.

/** Amazon's retail storefronts, by the registrable part of the host. */
const AMAZON_RETAIL = /(^|\.)amazon\.(com|ca|com\.mx|com\.br|co\.uk|de|fr|it|es|nl|se|pl|ie|com\.be|com\.tr|ae|sa|eg|in|co\.jp|com\.au|sg|cn|co\.za)$/i

/** Hosts under an Amazon retail domain that are APIs, not pages. */
const AMAZON_API_HOSTS = /^(api|completion)\.amazon\.(com|co\.uk|co\.jp)$/i

/** Amazon's link shorteners: one redirect, read without following it. */
const AMAZON_SHORTENERS = /(^|\.)(amzn\.to|a\.co|amzn\.eu|amzn\.asia)$/i

function hostOf(url: string | URL): string {
  try { return (typeof url === 'string' ? new URL(url) : url).hostname.toLowerCase().replace(/\.$/, '') } catch { return '' }
}

/** True for any page on an Amazon retail site (amazon.com, amazon.co.uk, ...):
 *  product, search, video, Live, storefront, idea list. False for the API and
 *  image hosts above, and for anything that is not a URL. */
export function isAmazonPageUrl(url: string | URL | null | undefined): boolean {
  if (!url) return false
  const host = hostOf(url)
  if (!host) return false
  if (AMAZON_API_HOSTS.test(host)) return false
  return AMAZON_RETAIL.test(host)
}

/** True for Amazon's own link shorteners (amzn.to, a.co, ...). */
export function isAmazonShortLink(url: string | URL | null | undefined): boolean {
  if (!url) return false
  return AMAZON_SHORTENERS.test(hostOf(url))
}

/** The sentence an error carries when something tried to fetch an Amazon page. */
export function amazonPageRefusal(url: string | URL): string {
  return `MVP does not fetch Amazon pages (${hostOf(url) || 'amazon'}). Product data comes from Keepa and Amazon's Creators API.`
}

/** Thrown instead of fetching an Amazon page, so a caller's catch sees a
 *  readable reason rather than a silent empty result. */
export class AmazonPageRefused extends Error {
  constructor(url: string | URL) {
    super(amazonPageRefusal(url))
    this.name = 'AmazonPageRefused'
  }
}
