// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Is a given ASIN a real product in a given Amazon marketplace? Passport routes a
// visitor to their local store with the SAME ASIN, but ASINs aren't listed in
// every marketplace — a US product can 404 on amazon.ca. Before routing local we
// check this and fall back to the US store when the product isn't there, so a
// shopper never lands on a dead page. Cached per (asin, marketplace) in
// passport_asin_market (migration 294) so only the first click pays the lookup.
//
// ASKED OF KEEPA, NEVER OF AMAZON'S PAGE (owner's decision 2026-12-07;
// lib/amazon-page-guard). This used to GET <host>/dp/<asin> on the local
// store. Keepa's catalogue answers the same question for the marketplaces it
// covers; a marketplace it does not cover, or no answer in time, is
// "not known", which sends the visitor to the US store as before.

import { fetchKeepaListingCheck, keepaConfigured } from '@/services/keepa'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

/** Amazon store host to Keepa's domain id, for the stores Keepa covers. */
const KEEPA_DOMAIN_BY_HOST: Record<string, number> = {
  'www.amazon.com': 1,
  'www.amazon.co.uk': 2,
  'www.amazon.de': 3,
  'www.amazon.fr': 4,
  'www.amazon.co.jp': 5,
  'www.amazon.ca': 6,
  'www.amazon.it': 8,
  'www.amazon.es': 9,
  'www.amazon.in': 10,
  'www.amazon.com.mx': 11,
  'www.amazon.com.br': 12,
}

/** Keepa's domain id for a store host, or null when Keepa does not cover it. Pure. */
export function keepaDomainForHost(host: string): number | null {
  const h = (host || '').trim().toLowerCase()
  return KEEPA_DOMAIN_BY_HOST[h] ?? KEEPA_DOMAIN_BY_HOST[`www.${h.replace(/^www\./, '')}`] ?? null
}

/**
 * True if `asin` is a real product on `host` (e.g. www.amazon.ca), from the
 * cache, else from Keepa's catalogue for that marketplace, bounded so it can't
 * stall the redirect. A definitive answer (listed, or not a product) is cached;
 * no answer, an uncovered marketplace or a timeout returns false (the caller
 * falls back to the US store) WITHOUT caching, so it is asked again next time.
 * Never throws, and never requests an Amazon page.
 */
export async function localAsinAvailable(admin: Db, asin: string, host: string): Promise<boolean> {
  const a = (asin || '').trim().toUpperCase()
  const h = (host || '').trim().toLowerCase()
  if (!/^[A-Z0-9]{10}$/.test(a) || !h) return false

  // 1) Cache.
  try {
    const { data } = await admin.from('passport_asin_market').select('available').eq('asin', a).eq('marketplace', h).maybeSingle()
    if (data && typeof data.available === 'boolean') return data.available
  } catch { /* table missing → skip cache, do the live check */ }

  // 2) Keepa, for the marketplaces it covers.
  const domain = keepaDomainForHost(h)
  if (domain == null || !keepaConfigured()) return false
  const r = await fetchKeepaListingCheck(a, domain, 2500).catch(() => null)
  if (!r || r.state === 'unknown') return false // no answer: US store this click, not cached

  // 'listed' and 'invalid' are definitive; 'absent' (Keepa answered and holds
  // nothing for it in this store) is a fair "not here", and caching it keeps a
  // popular link from asking Keepa on every click.
  const available = r.state === 'listed'
  try {
    await admin.from('passport_asin_market').upsert(
      { asin: a, marketplace: h, available, checked_at: new Date().toISOString() },
      { onConflict: 'asin,marketplace' },
    )
  } catch { /* cache write is best-effort */ }
  return available
}
