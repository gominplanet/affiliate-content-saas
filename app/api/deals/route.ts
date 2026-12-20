// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential. No copying, redistribution, reverse-engineering, or reuse. See LICENSE.
//
// Deals Hub API.
//
// A new post type (post_type='deal') for Studio + Pro + Admin accounts. The
// user pastes an Amazon URL or ASIN, optionally provides a promo code and a
// special promo URL, picks an occasion (or "auto-detect"), and the agent:
//   1. Resolves the product (services/amazon/fetchProductFacts extended with
//      discount fields: priceWas, priceSale, dealBadge, dealEndsAt,
//      discountPct).
//   2. If no discount is detected, treats it as a "low price alert" instead
//      of refusing — per the user's product call.
//   3. Generates a deal-spotter article (~800 words) with the lib/deal-scrub
//      rules baked in (NEVER claims hands-on testing — strict scrub layer).
//   4. Renders ONE thumbnail with a baked deal badge (savings amount or
//      occasion label, e.g. "$47 OFF" or "PRIME DAY") + up to 2 body
//      images. Hard cap at 3 generated images per the spec.
//   5. Publishes to WordPress under the user's "Deals" category (auto-
//      created via the regular WP category resolution if missing).
//
// Contract:
//   GET  /api/deals
//     → { deals: [{id,title,url,asin,created_at,occasion,priceWas,priceSale,dealEndsAt}], occasions: [{slug, label, badgeLabel}] }
//
//   POST /api/deals  body: { url|asin, promoCode?, promoUrl?, occasion?, manualDealEnd?, preview? }
//     preview:true → returns { preview: true, product, deal, occasion } so the
//       UI can show the picker card before commit (Full auto vs Let me see).
//     preview:false / absent → generates + publishes, returns
//       { ok, postId, wpPostId, url, title }.
//
//   DELETE /api/deals  body: { id }  (mirrors buying-guides DELETE shape)
//
// Tier gates, and there are two because two features publish through here:
//   POST   canUseDealRadar — every PAID tier, since Deal Radar posts through
//          this endpoint. Trial → 403 'tier_not_allowed'.
//   DELETE canUseDealsHub — the paid tiers that have a blog, matching the
//          sidebar. Both read lib/feature-access rather than listing tiers.

import { dealsHubClosedFor } from '@/lib/deal-occasion'
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createWordPressService } from '@/services/wordpress'
import { isStalePostError, WP_STALE_POST_MESSAGE } from '@/lib/wp-errors'
import { getWordPressCredentials, getDefaultSite } from '@/lib/wordpress-sites'
import { applyPostFixes } from '@/lib/seo-fix'
import { createAnthropicClient } from '@/lib/anthropic'
import { recordAnthropicUsage } from '@/lib/ai-usage'
import { extractAsin, fetchProductFacts, isValidAsin, type AmazonProduct } from '@/services/amazon'
import { fetchKeepaProductStats, buildPriceContext, buildPriceSnapshotHtml } from '@/services/keepa'
import { resolveFinalUrl } from '@/lib/product-link'
import { createGeniuslinkService } from '@/services/geniuslink'
import { passportLinkForUserDetailed, passportFallbackNote, getOrCreatePassportLink, passportLinkUrl } from '@/lib/passport-links'
import { getLinkStyle, resolveLevantaLink, cloakFallbackNote } from '@/lib/link-cloak'
import { geniuslinkCreds } from '@/lib/link-style'
import { shortenBitly } from '@/lib/bitly'
import { composeWithGptImage, composeWithNanoBanana, rehostToFal, GPT_IMAGE_COMPOSE_LOW_COST_MODEL } from '@/lib/thumbnail-generators'
import { NO_BRAND_IMAGE_CLAUSE } from '@/lib/image-guard'
import { recallProductImage } from '@/lib/product-image-memory'
import {
  resolvePostDestination, styleForDestination, styleSwapNote, disclaimerForDestination,
} from '@/lib/post-destination'
import { recordUsage } from '@/lib/ai-usage'
import { scrubDealHtml, DEAL_VOICE_RULES } from '@/lib/deal-scrub'
import { scrubEmDashes } from '@/lib/html-scrub'
import { getOccasion, detectOccasion, listOccasions, type DealOccasionSlug } from '@/lib/deal-occasion'
import { dealEmbargo, type DealEmbargoVerdict } from '@/lib/deal-embargo'
import { normalizeTier, checkGenerationLimit, checkDealsUsage, TIERS } from '@/lib/tier'
import { canUseDealRadar, canUseDealsHub } from '@/lib/feature-access'
import { toUserMessage } from '@/lib/friendly-error'
import { spendGate } from '@/lib/ai-spend'
import { writeContentSchema } from '@/lib/content-schema'
import { fetchWithTimeout } from '@/lib/fetch-timeout'
import { storeOf } from '@/lib/store-name'

export const maxDuration = 300

// ─── Helpers ───────────────────────────────────────────────────────────────

/** A short-link shortener pattern. Geniuslink (geni.us), Amazon's own
 *  shorteners (amzn.to, a.co), and a few common third-party services all
 *  hash the underlying URL. We unwrap them via HEAD-follow before trying
 *  to extract the ASIN. */
const SHORT_LINK_RE = /(?:geni\.us|amzn\.to|a\.co|bit\.ly|tinyurl\.com|rebrand\.ly|rstyle\.me|shareasale\.com)/i

/** Extract an ASIN from a free-form input. Accepts:
 *    - A bare ASIN ("B0XXXXXXXX")
 *    - A direct Amazon URL (/dp/ASIN, /gp/product/ASIN)
 *    - A short link (amzn.to, a.co, geni.us, etc.) → resolved via HEAD
 *      follow, then ASIN extracted from the final URL
 *    - A Geniuslink wrapper → same as short-link path
 *  Returns null if no ASIN can be coaxed out, so the caller can surface a
 *  clear "we couldn't find an Amazon product behind that link" error. */
async function asinFromInput(raw: string): Promise<string | null> {
  const trimmed = (raw || '').trim()
  if (!trimmed) return null
  // Direct ASIN form (case-insensitive).
  if (isValidAsin(trimmed.toUpperCase())) return trimmed.toUpperCase()
  // Try ASIN extraction on the raw input first (handles direct Amazon URLs
  // without paying the HEAD round-trip).
  const directAsin = extractAsin(trimmed)
  if (directAsin) return directAsin
  // Short-link / affiliate-link unwrap. resolveFinalUrl HEAD-follows
  // redirects up to a small cap and returns the final URL string.
  if (SHORT_LINK_RE.test(trimmed)) {
    try {
      const resolved = await resolveFinalUrl(trimmed)
      const fromResolved = extractAsin(resolved)
      if (fromResolved) return fromResolved
    } catch {
      // Network/redirect failure — fall through to null. The caller's
      // error message tells the user to paste the Amazon URL directly.
    }
  }
  return null
}

/** Parse a dollar string ("$199.99") into a Number, or null. */
function dollarsToNum(s: string | null | undefined): number | null {
  if (!s) return null
  const m = String(s).match(/\$?([\d,]+(?:\.\d+)?)/)
  if (!m) return null
  const n = parseFloat(m[1].replace(/,/g, ''))
  return isFinite(n) ? n : null
}

/** Deal prices sent from a Deals Hub file, as the listing's price fields, or
 *  null when there is no usable sale price. Numbers only, within reason. */
function fileDealPrices(v: unknown): Pick<AmazonProduct, 'price' | 'priceSale' | 'priceWas' | 'discountPct'> | null {
  if (!v || typeof v !== 'object') return null
  const o = v as { sale?: unknown; was?: unknown; pct?: unknown }
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 && x < 100_000 ? x : null)
  const sale = num(o.sale)
  if (sale == null) return null
  const was = num(o.was)
  const pctRaw = num(o.pct)
  const pct = pctRaw != null && pctRaw < 100 ? Math.round(pctRaw) : (was && was > sale ? Math.round((1 - sale / was) * 100) : null)
  const usd = (n: number) => `$${n.toFixed(2)}`
  return { price: usd(sale), priceSale: usd(sale), priceWas: was && was > sale ? usd(was) : null, discountPct: pct }
}

/** Compute a savings-badge label preferring (in order):
 *    1. occasion badge (e.g. "PRIME DAY") — only when the occasion isn't 'none'
 *    2. dollars-off ("$47 OFF") when we have both prices
 *    3. percent-off ("32% OFF") when only a percent is known
 *    4. plain "DEAL" — safe fallback */
function pickBadgeLabel(opts: {
  occasionSlug: DealOccasionSlug
  priceWas: string | null
  priceSale: string | null
  discountPct: number | null
}): string {
  if (opts.occasionSlug !== 'none') return getOccasion(opts.occasionSlug).badgeLabel
  // EVERGREEN ONLY — no "$X OFF" / "N% OFF". The badge is baked into the thumbnail
  // image, which we never regenerate on an automatic price refresh, so a specific
  // savings number would go stale (and wrongly overstate the deal) the moment the
  // price moves. Keep it a timeless "this is a deal" mark instead.
  return 'DEAL'
}

/** Compute a savings string for the body copy ("save $47 (32%)").
 *  Returns null when there's nothing concrete to show — the writer prompt
 *  reads "we don't have explicit numbers" and stays grounded. */
function computeSavingsLine(p: {
  priceWas: string | null
  priceSale: string | null
  discountPct: number | null
}): string | null {
  const was = dollarsToNum(p.priceWas)
  const sale = dollarsToNum(p.priceSale)
  if (was && sale && sale < was) {
    const diff = (was - sale).toFixed(2).replace(/\.00$/, '')
    const pct = p.discountPct ?? Math.round(((was - sale) / was) * 100)
    return `Save $${diff} (~${pct}%)`
  }
  if (p.discountPct) return `Save about ${p.discountPct}%`
  return null
}

/** Reviewer-name resolution for the first-person voice. */
async function resolveReviewerName(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  userId: string,
): Promise<string> {
  // The author's name lives on brand_profiles.author_name. This used to read
  // integrations.reviewer_name, which exists on no table — so the query always
  // errored and every Deals post fell through to "the editor", writing in a
  // third-person voice that contradicts the first-person rule the rest of the
  // generator follows. Latent only because Deals Hub is paused.
  const { data, error } = await supabase
    .from('brand_profiles')
    .select('author_name')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) console.warn('[deals] author lookup failed — falling back to "the editor"', error.message)
  return (data?.author_name as string | null)?.trim() || 'the editor'
}

// ─── GET: list recent deals + occasion catalogue ───────────────────────────

export async function GET() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Resilient read: if the user hasn't applied migration 093 yet (which
  // adds the deal_meta JSONB column), the full SELECT errors and silently
  // returns nothing. We try the full query first; on the specific
  // column-missing error, we retry without deal_meta so the user at least
  // sees their deal-post titles + WP links until they run the migration.
  // Other errors get surfaced via `dbError` so the client can toast them.

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let rows: any[] | null = null
  let dbError: string | null = null
  let missingMeta = false

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const first = await (supabase as any)
    .from('blog_posts')
    .select('id, title, slug, wordpress_url, wordpress_post_id, created_at, seo_keyword, status, deal_meta')
    .eq('user_id', user.id)
    .eq('post_type', 'deal')
    .order('created_at', { ascending: false })
    .limit(25)

  if (first.error) {
    const msg = String(first.error?.message || '')
    const details = String((first.error as { details?: string })?.details || '')
    const hint = String((first.error as { hint?: string })?.hint || '')
    const code = String(first.error?.code || '')
    console.error('[deals GET] full select failed:', first.error)
    // Detect missing migration 093 from any field Postgres / Supabase
    // might surface it on: message, code (42703), details, or hint. The
    // earlier check only looked at message + code, which silently missed
    // the case where Supabase wraps the column-missing error and puts the
    // identifier in `details` instead.
    if (/deal_meta/i.test(msg) || /column .* does not exist/i.test(msg) || /deal_meta/i.test(details) || /deal_meta/i.test(hint) || code === '42703') {
      // Migration 093 not applied. Fall back to the meta-less columns so
      // the user still sees deal post titles + URLs while we tell them
      // to run the migration.
      missingMeta = true
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const fallback = await (supabase as any)
        .from('blog_posts')
        .select('id, title, slug, wordpress_url, wordpress_post_id, created_at, seo_keyword')
        .eq('user_id', user.id)
        .eq('post_type', 'deal')
        .order('created_at', { ascending: false })
        .limit(25)
      if (fallback.error) {
        console.error('[deals GET] fallback select failed:', fallback.error)
        dbError = `Couldn't load Recent deals: ${fallback.error.message || 'database error'}`
      } else {
        rows = fallback.data || []
      }
    } else {
      dbError = `Couldn't load Recent deals: ${msg || 'database error'}`
    }
  } else {
    rows = first.data || []
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const deals = (rows || []).map((r: any) => {
    const meta = (r.deal_meta || {}) as Record<string, unknown>
    return {
      id: r.id as string,
      title: r.title as string,
      slug: r.slug as string,
      url: (r.wordpress_url as string) || null,
      wpPostId: (r.wordpress_post_id as number) || null,
      asin: (meta.asin as string) || null,
      created_at: r.created_at as string,
      seo_keyword: (r.seo_keyword as string) || null,
      occasion: (meta.occasion as string) || 'none',
      priceWas: (meta.priceWas as string) || null,
      priceSale: (meta.priceSale as string) || null,
      dealEndsAt: (meta.dealEndsAt as string) || null,
      // Status surfaced for the UI's Live/Scheduled pill. Falls through
      // to 'published' for pre-feature rows (status NULL on legacy data).
      // A deal whose time is still ahead reads as scheduled, from its own
      // time, since the column now says 'published' for both.
      status: (meta.scheduledAt && new Date(String(meta.scheduledAt)).getTime() > Date.now()) ? 'scheduled' : ((r.status as string) || 'published'),
      scheduledAt: (meta.scheduledAt as string) || null,
    }
  })

  const occasions = listOccasions().map(o => ({ slug: o.slug, label: o.longLabel, badgeLabel: o.badgeLabel }))

  return NextResponse.json({
    deals,
    occasions,
    ...(dbError ? { dbError } : {}),
    ...(missingMeta ? { migrationNeeded: '093_blog_posts_deal_meta' } : {}),
  })
}

// ─── DELETE — mirrors buying-guides DELETE ─────────────────────────────────

export async function DELETE(req: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: integ } = await supabase
    .from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
  const tier = (integ?.tier as string | undefined) ?? 'trial'
  // Reads the SAME gate the sidebar does. This used to list tier names inline,
  // which is exactly how the nav and the API drift apart: opening the feature in
  // one place left the other 403ing on a menu item the creator could see.
  if (!canUseDealsHub(normalizeTier(tier))) {
    return NextResponse.json({ error: 'Deals Hub is available on paid plans with a blog.', code: 'tier_not_allowed' }, { status: 403 })
  }

  let body: { id?: string }
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Bad request' }, { status: 400 }) }
  const id = (body.id || '').trim()
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: row } = await (supabase as any)
    .from('blog_posts')
    .select('id, wordpress_post_id, wordpress_site_id, user_id, post_type')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle()
  if (!row) return NextResponse.json({ error: 'Deal not found.' }, { status: 404 })
  if (row.post_type !== 'deal') return NextResponse.json({ error: 'Not a deal row.' }, { status: 400 })

  const wpPostId = (row.wordpress_post_id as number | null) || null
  const wpSiteId = (row.wordpress_site_id as string | null) || null

  if (wpPostId) {
    try {
      const site = await getWordPressCredentials(supabase, user.id, wpSiteId)
      if (site) {
        const wpService = createWordPressService(
          site.wordpress_url,
          site.wordpress_username,
          site.wordpress_app_password,
          site.wordpress_api_token || undefined,
        )
        await wpService.deletePost(wpPostId)
      }
    } catch (err) {
      console.warn('[deals DELETE] WP delete failed:', err instanceof Error ? err.message : err)
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (supabase as any).from('blog_posts').delete().eq('id', row.id).eq('user_id', user.id)

  return NextResponse.json({ ok: true })
}

// ─── POST — generate + publish (or preview) ────────────────────────────────

export async function POST(req: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Deal posts are open to all PAID tiers (Deal Radar graduated out of Labs
  // 2026-07-27). As of the 2026-06-15 pricing model they draw from the unified
  // content-piece pool (postsPerMonth) — so a deal write-up counts against the
  // tier's normal monthly blog-post allowance, enforced by the shared cap below.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: dealIntg } = await (supabase as any)
    // select('*'), not a column list: PostgREST rejects the WHOLE statement
    // when one named column is missing, so naming tiktok_showcase_url or
    // link_destination_default here would break every deal post on any
    // database that has not run migrations 332 and 333.
    .from('integrations').select('*').eq('user_id', user.id).maybeSingle()
  const tier = normalizeTier(dealIntg?.tier)
  if (!canUseDealRadar(tier)) {
    return NextResponse.json({ error: 'Deal posts are available on paid plans.', code: 'tier_not_allowed', currentTier: tier }, { status: 403 })
  }
  // CLOSED BETWEEN SALES (DEALS_HUB_PAUSED): the page says so, and a direct
  // request is refused too, so no deal post goes out while it is closed.
  if (dealsHubClosedFor(tier)) {
    return NextResponse.json({ error: 'Deals Hub is closed until the next Amazon sale event. Nothing was made.', code: 'deals_paused' }, { status: 403 })
  }
  // NOTE: the monthly generation/deal cap is CONSUMED on the real publish path
  // only (just before the Sonnet writer runs, after the refresh + preview +
  // duplicate short-circuits). checkGenerationLimit atomically consumes a unit,
  // so running it here charged a full unit for a mere preview or an in-place
  // price refresh — a post the user never got. See the consume block below.
  const usesDealCap = TIERS[tier]?.postsPerMonth === 0

  // Monthly AI-spend circuit breaker (Sonnet writer + nano-banana thumbnails).
  const spendBlocked = await spendGate(user.id, tier)
  if (spendBlocked) return spendBlocked

  // Parse + validate body
  let body: {
    url?: string
    asin?: string
    promoCode?: string
    promoUrl?: string
    occasion?: DealOccasionSlug | 'auto'
    manualDealEnd?: string
    preview?: boolean
    /** Set to true by the client AFTER the user confirms the "you already
     *  posted this ASIN — post again?" prompt, to bypass the duplicate guard. */
    confirmDuplicate?: boolean
    /** Regenerate path: when set, ignores the other inputs and replays the
     *  generation with whatever's saved in the row's deal_meta. After the
     *  new post publishes successfully, the old row + WP post get deleted.
     *  Lets the user re-render a stale deal with the same ASIN/promo/
     *  occasion without re-typing anything. */
    regenerateId?: string
    /** Refresh-price path: light cousin of regenerate. Re-reads the
     *  product's current pricing (Creators API and Keepa, never Amazon's page), runs a cheap Sonnet patch pass that
     *  rewrites ONLY the price-bearing paragraphs (hook lead-in if it
     *  mentions a number, "The deal at a glance" section, closing CTA),
     *  and UPDATES the existing WP post in place. Keeps the same URL,
     *  the same SEO juice, all 3 images, and the rest of the body
     *  untouched. ~15s + cheap. */
    refreshPriceId?: string
    /** Schedule path: ISO 8601 timestamp at which WordPress should
     *  flip the post from 'future' → 'publish'. Generation still runs
     *  immediately so the article + images are ready well before the
     *  deal goes live; WP's native cron handles the timed publish at
     *  exactly this moment. Must be at least 60s in the future.
     *
     *  Used by the CSV-driven deals queue: the deal's start_datetime
     *  becomes the post's scheduled_at, so the post lands the moment
     *  the deal opens. */
    scheduledAt?: string
    /** The deal's own start time from the Amazon Deals Hub export.
     *
     *  Supplied so the server can tell whether the deal is LIVE. Amazon's terms
     *  allow publishing a deal only on or after it appears on amazon.com, and
     *  the Deals Hub lists deals weeks ahead: in September the queue is full of
     *  October ones. Without this the server has no way to know, and one click
     *  of Generate publishes an embargoed price. */
    dealStartsAt?: string
    /** The deal's own prices from the member's Deals Hub file (DealsHubImport).
     *  A deal that has not started shows its usual price on Amazon today, so
     *  a post written now from the listing would describe no discount. */
    dealPrices?: { sale?: number; was?: number; pct?: number }
    /** Send this post's clicks to the creator's TikTok Shop showcase instead of
     *  Amazon. showcaseUrl overrides their saved default for this post only. */
    useShowcase?: boolean
    showcaseUrl?: string
  }
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Bad request' }, { status: 400 }) }

  // ─── Refresh-price short-circuit ──────────────────────────────────────
  // Runs before the rest of the body parsing because it doesn't need
  // url/asin/promoCode/etc. — it loads everything from the saved row.
  if (typeof body.refreshPriceId === 'string' && body.refreshPriceId.trim()) {
    return refreshDealPrice(supabase, user.id, tier, body.refreshPriceId.trim())
  }

  // Regenerate replay: load the old row's deal_meta and overwrite the body
  // fields with whatever was originally used. Server-side reconstruction
  // (rather than client-side) keeps promoCode/promoUrl out of the GET
  // response payload — they only need to leave the DB when we're using
  // them again.
  let regenerateOldRow: { id: string; wpPostId: number | null; wpSiteId: string | null } | null = null
  if (typeof body.regenerateId === 'string' && body.regenerateId.trim()) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: oldRow } = await (supabase as any)
      .from('blog_posts')
      .select('id, wordpress_post_id, wordpress_site_id, deal_meta, post_type')
      .eq('id', body.regenerateId.trim())
      .eq('user_id', user.id)
      .maybeSingle()
    if (!oldRow) return NextResponse.json({ error: 'Deal to regenerate not found.', code: 'not_found' }, { status: 404 })
    if (oldRow.post_type !== 'deal') return NextResponse.json({ error: 'That row isn\'t a deal post.', code: 'wrong_type' }, { status: 400 })
    const oldMeta = (oldRow.deal_meta || {}) as Record<string, unknown>
    if (!oldMeta.asin) {
      return NextResponse.json({
        error: 'This deal was created before regenerate was supported (no saved ASIN). Delete it and re-paste the product link.',
        code: 'no_meta',
      }, { status: 400 })
    }
    body.asin = oldMeta.asin as string
    body.promoCode = (oldMeta.promoCode as string | null) || ''
    body.promoUrl = (oldMeta.promoUrl as string | null) || ''
    body.occasion = (oldMeta.occasion as DealOccasionSlug) || 'auto'
    body.manualDealEnd = (oldMeta.dealEndsAt as string | null) || ''
    body.preview = false // regenerate ALWAYS publishes — no preview step
    regenerateOldRow = {
      id: oldRow.id as string,
      wpPostId: (oldRow.wordpress_post_id as number | null) || null,
      wpSiteId: (oldRow.wordpress_site_id as string | null) || null,
    }
  }

  const rawInput = (body.url || body.asin || '').trim()
  const asin = await asinFromInput(rawInput)
  if (!asin) {
    // Tailored message: distinguish "I gave you junk" from "I gave you a
    // link we couldn't unwrap to an Amazon listing".
    const looksLikeUrl = /^https?:\/\//i.test(rawInput)
    const errorMsg = looksLikeUrl
      ? 'That link doesn\'t resolve to an Amazon product page. The Deals Hub reads Amazon listings for pricing, so paste the Amazon URL directly, an Amazon short link (amzn.to / a.co), or a Geniuslink that points to Amazon.'
      : 'Paste a product link or a 10-character Amazon ASIN.'
    return NextResponse.json({
      error: errorMsg,
      code: 'bad_input',
    }, { status: 400 })
  }
  const promoCode = (body.promoCode || '').trim().slice(0, 40) // hard cap
  const promoUrl = (body.promoUrl || '').trim().slice(0, 500)
  // AUTO PICKS THE SALE THE DEAL BELONGS TO, by the deal's own start time or
  // the time the post is scheduled for, and only then today: Amazon lists
  // Black Friday deals weeks ahead, and a post written now for one that starts
  // on Black Friday should carry that badge, not a plain DEAL.
  const occasionDay = [body.dealStartsAt, body.scheduledAt].map((v) => (v ? new Date(v) : null)).find((d) => d && !isNaN(d.getTime())) ?? new Date()
  const requestedOccasion: DealOccasionSlug = body.occasion === 'auto' || !body.occasion
    ? detectOccasion(occasionDay)
    : (body.occasion as DealOccasionSlug)
  const occasion = getOccasion(requestedOccasion)
  const manualDealEnd = (body.manualDealEnd || '').trim() || null

  // ─── Duplicate-ASIN guard ─────────────────────────────────────────────────
  // The publish path is non-idempotent: a retried / timed-out / double-submitted
  // POST re-runs the whole ~300s pipeline and inserts a SECOND deal post for the
  // same ASIN — silently burning a monthly unit (the quota is counted straight
  // off blog_posts rows, migration 131). Before generating, check whether this
  // user already has a live deal post for this ASIN. Unless they explicitly
  // confirmed, return a `duplicate` signal the client turns into a "you already
  // posted this — post again?" prompt. Regenerate / refresh intentionally re-use
  // the same ASIN, so they skip this guard. Preview doesn't publish a row, so it
  // isn't guarded — the confirm fires when they actually publish.
  if (!regenerateOldRow && body.preview !== true && body.confirmDuplicate !== true) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: existingDeal } = await (supabase as any)
      .from('blog_posts')
      .select('id, wordpress_url, title')
      .eq('user_id', user.id)
      .eq('post_type', 'deal')
      .eq('deal_meta->>asin', asin)
      .not('wordpress_url', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (existingDeal) {
      return NextResponse.json({
        duplicate: true,
        asin,
        existingUrl: (existingDeal.wordpress_url as string | null) ?? null,
        existingPostId: (existingDeal.id as string | null) ?? null,
        existingTitle: (existingDeal.title as string | null) ?? null,
      })
    }
  }

  // Schedule path: parse + validate the requested timestamp once so the
  // WP create call + the DB write share the same ISO. Falls through to
  // null when not scheduling (immediate publish, the default).
  let scheduledAtIso: string | null = null
  // Filled by the embargo check below so the response can tell the client the
  // publish was converted into a schedule, and why.
  let embargoVerdict: DealEmbargoVerdict | null = null
  if (typeof body.scheduledAt === 'string' && body.scheduledAt.trim()) {
    const when = new Date(body.scheduledAt)
    if (isNaN(when.getTime())) {
      return NextResponse.json({
        error: 'scheduledAt is not a valid ISO timestamp.',
        code: 'bad_scheduled_at',
      }, { status: 400 })
    }
    if (when.getTime() <= Date.now() + 60_000) {
      // Minimum 60s in the future so WP's cron actually picks it up
      // BEFORE we mark the row as scheduled (immediate publishes should
      // use the no-scheduledAt path).
      return NextResponse.json({
        error: 'scheduledAt must be at least 60 seconds in the future. Use the immediate Generate flow for now-or-soon posts.',
        code: 'scheduled_too_soon',
      }, { status: 400 })
    }
    scheduledAtIso = when.toISOString()
  }

  // ─── Amazon's embargo ──────────────────────────────────────────────────
  //
  // A deal that has not started on amazon.com yet cannot be published, and an
  // event whose dates Amazon has not announced cannot be named. Both are
  // Amazon's own terms, printed on the Deals Hub, and both are trivially easy to
  // breach with a tool that turns a queued deal into a live post in one click.
  //
  // This does not REFUSE the post. Writing it early is the entire point of a
  // deal queue. It converts an immediate publish into a scheduled one at the
  // moment the embargo lifts, which is what the creator wanted anyway and what
  // the scheduling path below already knows how to do.
  {
    // The occasion the post will carry, picked or auto: auto can now name the
    // sale from the scheduled date, so an embargoed one is caught either way.
    const verdict = dealEmbargo({
      dealStartsAt: body.dealStartsAt,
      occasion: requestedOccasion !== 'none' ? requestedOccasion : null,
    })
    if (verdict.blocked && verdict.publishableAt) {
      const held = new Date(verdict.publishableAt).getTime()
      // Already scheduled at or after the embargo lifts: nothing to do, the
      // creator has already made the right call.
      const alreadySafe = scheduledAtIso != null && new Date(scheduledAtIso).getTime() >= held
      if (!alreadySafe) {
        if (body.preview) {
          // A preview publishes nothing, so it is allowed. The response carries
          // the verdict so the page can show the hold before they commit.
          // (falls through)
        } else {
          scheduledAtIso = verdict.publishableAt
        }
      }
    }
    // Stashed for the response so the client can say what happened rather than
    // silently returning a scheduled post to someone who pressed Publish.
    embargoVerdict = verdict
  }

  // Resolve WP site early — we need a category-list call later anyway.
  const site = await getWordPressCredentials(supabase, user.id)
  if (!site) {
    return NextResponse.json({
      error: 'Connect a WordPress site first (Setup → Integrations).',
      code: 'no_wp',
    }, { status: 400 })
  }

  // ── 1. Resolve product ────────────────────────────────────────────────
  let product: AmazonProduct
  try {
    product = await fetchProductFacts(asin)
  } catch (err) {
    return NextResponse.json({
      // MVP no longer reads Amazon's page (lib/amazon-page-guard): the
      // product's facts come from Amazon's Creators API and Keepa, and this
      // says which failed rather than blaming a block that no longer happens.
      error: `MVP could not get this product's details from Amazon's Creators API or Keepa just now, so no post was written. Try again in a minute, or try a different product. (${err instanceof Error ? err.message.slice(0, 160) : 'no answer'})`,
      code: 'product_data_unavailable',
    }, { status: 502 })
  }
  // THE DEAL'S OWN PRICES, from the member's Deals Hub file, over the
  // listing's: for a deal that starts later, today's listing is the usual price.
  const filePrices = fileDealPrices(body.dealPrices)
  if (filePrices) product = { ...product, ...filePrices }

  // Compute deal envelope. If Amazon's manual end-date override is set, it
  // beats whatever we scraped. Otherwise we use the scraped value (may be
  // null).
  const dealEndsAt = manualDealEnd || product.dealEndsAt || null
  const badgeLabel = pickBadgeLabel({
    occasionSlug: occasion.slug,
    priceWas: product.priceWas,
    priceSale: product.priceSale ?? product.price,
    discountPct: product.discountPct,
  })
  const savingsLine = computeSavingsLine({
    priceWas: product.priceWas,
    priceSale: product.priceSale ?? product.price,
    discountPct: product.discountPct,
  })
  const hasExplicitDiscount = !!(product.priceWas || product.discountPct)

  // ── 2. Preview short-circuit ──────────────────────────────────────────
  // Surfaces what was scraped so the user can review and edit before
  // committing. Mirrors the buying-guides Let-me-see flow.
  if (body.preview) {
    return NextResponse.json({
      preview: true,
      product: {
        asin: product.asin,
        title: product.title,
        price: product.price,
        priceWas: product.priceWas,
        priceSale: product.priceSale ?? product.price,
        discountPct: product.discountPct,
        dealBadge: product.dealBadge,
        dealEndsAt,
        rating: product.rating,
        imageUrl: product.imageUrl,
      },
      deal: {
        badgeLabel,
        savingsLine,
        hasExplicitDiscount,
        // When no discount detected we fall through to "low price alert"
        // shape (per the user's product call) — the article frames it as
        // a watch-this-price piece rather than refusing to generate.
        mode: hasExplicitDiscount ? 'discount' : 'low_price_alert',
      },
      occasion: { slug: occasion.slug, label: occasion.longLabel, badgeLabel: occasion.badgeLabel },
      promo: { code: promoCode || null, url: promoUrl || null },
    })
  }

  // ── Consume the monthly cap — PUBLISH PATH ONLY ───────────────────────
  // We're past every short-circuit that returns without publishing a post
  // (refresh-price, preview, duplicate-ASIN prompt), so this is a genuine
  // publish. checkGenerationLimit atomically consumes a unit; charging it here
  // (not at the top) means a preview or a price refresh never burns a unit.
  // Amazon-style deal tiers (postsPerMonth 0) gate on their own deal cap.
  if (usesDealCap) {
    const d = await checkDealsUsage(supabase, user.id)
    if (!d.allowed) {
      return NextResponse.json({ error: d.reason, limitReached: true, cap: 'deals', currentTier: d.tier, upgrade: d.upgrade }, { status: 429 })
    }
  } else {
    const dealUsage = await checkGenerationLimit(supabase, user.id)
    if (!dealUsage.allowed) {
      return NextResponse.json({ error: dealUsage.reason, limitReached: true, cap: 'generations', currentTier: dealUsage.tier, upgrade: dealUsage.upgrade }, { status: 429 })
    }
  }

  // ── 3. Writer (Sonnet) — parallel with the thumbnail + body image
  //         renders, then WP create awaits everything via Promise.all. ─
  const client = createAnthropicClient()
  const reviewerName = await resolveReviewerName(supabase, user.id)
  const year = new Date().getUTCFullYear()

  // Affiliate disclosure — FTC-required, so it is ALWAYS injected into a deal
  // post (never left to the model). Use the creator's configured disclaimer,
  // else a compliant default.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: brandRow } = await (supabase as any)
    .from('brand_profiles').select('affiliate_disclaimer').eq('user_id', user.id).maybeSingle()

  // ── WHERE THIS POST'S LINKS GO ───────────────────────────────────────────
  // Amazon unless the creator sent this post to their TikTok Shop showcase.
  // Resolved before the price work below, because a showcase destination
  // suppresses every Amazon price claim in the post: the discount, the
  // "lowest price we've tracked" verdict and the price-check block are all
  // facts about a store the reader is no longer being sent to.
  // Explicit wins; absent inherits the account default (migration 333).
  const dealUseShowcase = typeof body.useShowcase === 'boolean'
    ? body.useShowcase
    : (dealIntg as { link_destination_default?: string | null } | null)?.link_destination_default === 'showcase'
  const dealShowcaseUrl = (body.showcaseUrl || '').trim()
    || ((dealIntg as { tiktok_showcase_url?: string | null } | null)?.tiktok_showcase_url || '')
  const dealDestination = resolvePostDestination({
    asin: product.asin,
    amazonTag: dealIntg?.amazon_associates_tag ?? null,
    useShowcase: dealUseShowcase, showcaseUrl: dealShowcaseUrl,
  })

  const affiliateDisclaimer = disclaimerForDestination(
    dealDestination.kind,
    brandRow?.affiliate_disclaimer as string | null,
    'As an Amazon Associate I earn from qualifying purchases. This post contains affiliate links, and I may earn a commission at no extra cost to you.',
  )

  // Real price-history grounding (Keepa) — turns the post from generic hype into
  // an honest "lowest price we've seen / X% below its usual" claim. Best-effort:
  // empty string when Keepa is unconfigured or has no usable history, and the
  // writer prompt drops the line cleanly. No-op cost without KEEPA_API_KEY.
  const priceAssessment = await fetchKeepaProductStats(asin)
  // Both of these are Amazon price history. On a showcase post they would be
  // claims about a price on a page the reader is never sent to, which is a
  // different thing from a stale claim: it is a claim about the wrong store.
  // Withheld rather than reworded, and the response says so.
  const priceHistory = dealDestination.suppressAmazonClaims ? '' : buildPriceContext(priceAssessment)
  // Phase 3: a visual "price check" block (Now / Typical / All-time low + bar)
  // injected into the post body — trust + AEO signal, never names a source.
  const priceSnapshot = dealDestination.suppressAmazonClaims ? '' : buildPriceSnapshotHtml(priceAssessment)

  // Affiliate CTA link — MVP attaches the creator's OWN Amazon tag (and wraps
  // it through Geniuslink when connected) itself. The engine used to emit a bare
  // /dp/ link and assume a WordPress plugin would wrap it; on sites without one
  // (or without geniuslink), those clicks earned nothing.
  // Apply the creator's ONE chosen Link style (Passport / Bitly / Geniuslink /
  // Direct), so a deal post's link matches every other surface. getLinkStyle is
  // the single source of truth; the tagged link is the fallback that always earns.
  const dealTagged = dealDestination.url
  const rawDealStyle = await getLinkStyle(supabase, user.id)
  // Geniuslink geo-routes Amazon links and nothing else, so a showcase post
  // falls to Passport (still shortened, clicks still counted) or a plain link.
  const dealStyled = styleForDestination(dealDestination, rawDealStyle.style, { passportAvailable: rawDealStyle.style === 'passport' })
  const dealStyle = { ...rawDealStyle, style: dealStyled.style }
  const dealDestinationNote = dealDestination.note || styleSwapNote(dealStyled.changedFrom, dealStyled.style)
  let dealAffiliateUrl = dealTagged
  // WHAT THE LINK TURNED OUT TO BE, when it is not what the creator's link
  // style makes (review 2026-12-07). Every branch below falls back to the
  // plain tagged link so the post still goes out, and until now none of them
  // said so: a failed Passport mint, Bitly or Geniuslink wrap published a
  // plain Amazon link under a "Deal post published" toast. Null when the
  // style was applied, or when Direct is the creator's own choice.
  let dealLinkNote: string | null = null
  const plainLinkWords = dealDestination.kind === 'showcase' ? 'your plain TikTok Shop link' : 'your plain Amazon link'
  // LEVANTA WHEN IT PAYS MORE (lib/levanta-first): null unless turned on.
  const dealLevanta = dealDestination.kind === 'showcase' ? null : await resolveLevantaLink(supabase, user.id, rawDealStyle, product.asin, { source: 'blog', channel: 'blog', label: product.title || null, destination: dealTagged })
  if (dealLevanta) {
    dealAffiliateUrl = dealLevanta.url
  } else if (dealStyle.style === 'passport') {
    // A showcase destination must NOT be minted from the ASIN: passportLinkForUser
    // geo-routes it to the reader's local Amazon, so the post would read as a
    // showcase post and send every click to Amazon anyway.
    if (dealDestination.kind === 'showcase') {
      const site = await getDefaultSite(supabase, user.id)
      const siteId = site && site.id !== 'legacy' ? (site.id as string) : null
      const code = await getOrCreatePassportLink(supabase, user.id, siteId, { destinationUrl: dealDestination.url, label: product.title || null, source: 'blog' })
      if (code) dealAffiliateUrl = passportLinkUrl(code)
      else dealLinkNote = `Passport is your link style, but a Passport link could not be created for your TikTok Shop, so this post went out with ${plainLinkWords}.`
    } else {
      const minted = await passportLinkForUserDetailed(supabase, user.id, product.asin, { source: 'blog', title: product.title })
      if (minted.url) dealAffiliateUrl = minted.url
      else dealLinkNote = passportFallbackNote(minted.reason)
    }
  } else if (dealStyle.style === 'bitly' && dealStyle.bitlyToken) {
    const short = await shortenBitly(dealStyle.bitlyToken, dealTagged)
    if (short) dealAffiliateUrl = short
    else dealLinkNote = `Bitly is your link style, but Bitly did not return a short link, so this post went out with ${plainLinkWords}.`
  } else if (dealStyle.style === 'geniuslink') {
    // getLinkStyle's keys stand in when this route's own row read came back
    // without them, so "style says Geniuslink" and "we have keys" can never
    // disagree and quietly publish a plain link.
    const dealCreds = geniuslinkCreds(dealStyle, dealIntg)
    dealAffiliateUrl = await resolveDealAffiliateUrl(
      product.asin, product.title || '',
      dealIntg?.amazon_associates_tag ?? null,
      dealCreds?.key ?? null,
      dealCreds?.secret ?? null,
    )
    if (!/geni\.us/i.test(dealAffiliateUrl)) {
      dealLinkNote = cloakFallbackNote({ url: dealAffiliateUrl, cloaked: false, reason: dealCreds ? 'geniuslink-api-failed' : 'geniuslink-no-creds' })
    }
  } else if (rawDealStyle.downgradedFrom) {
    // The saved style had no working credentials and quietly became Direct.
    dealLinkNote = cloakFallbackNote({ url: dealAffiliateUrl, cloaked: false, reason: 'style-downgraded' })
  }

  const writerPrompt = buildDealWriterPrompt({
    product,
    affiliateUrl: dealAffiliateUrl,
    destinationKind: dealDestination.kind,
    priceHistory,
    occasion: occasion.slug,
    occasionLong: occasion.longLabel,
    occasionHype: occasion.hypePhrase,
    dealEndsAt,
    badgeLabel,
    savingsLine,
    hasExplicitDiscount,
    reviewerName,
    promoCode,
    promoUrl,
    year,
    // When the post is scheduled to publish at the deal's actual start
    // time, we don't need to tell the writer "this deal opens Tuesday"
    // — by the time anyone reads the article, the deal IS open. So we
    // pass null here, even when scheduledAtIso is set. The hook reads
    // as a fresh "this deal is live" piece either way.
    scheduledStartIso: null,
  })

  // ── Image pipeline ───────────────────────────────────────────────────
  // Hard cap of 3 generated images per the user's spec: thumbnail + 2 body.
  // Thumbnail uses Nano Banana Pro for legible baked-badge text; body
  // images use regular Nano Banana.
  const mainImage = product.imageUrl
  const productRefForFal = mainImage ? await rehostToFal(mainImage) : null

  // ── The creator's own image wins over a fresh render ─────────────────
  //
  // If they already approved art for this ASIN somewhere (a Co-Pilot
  // thumbnail, or one they uploaded), that is the hero. Their design, posted
  // as they made it: the DEAL badge is NOT composited on top, because painting
  // a badge over a thumbnail somebody designed wrecks it. The response says
  // which image was used so the screen never reports a render that never ran.
  //
  // This also skips the gpt-image call, though that is a side effect and not
  // the reason — at 1.10 touches per product there was never money in it.
  const savedHero = await recallProductImage(supabase, user.id, asin)

  // Thumbnail (badge baked in)
  const thumbPrompt = buildThumbnailPrompt({
    productTitle: product.title || `the product (ASIN ${product.asin})`,
    badgeLabel,
    badgeBg: occasion.badgeBg,
    badgeFg: occasion.badgeFg,
  })
  // PRIMARY: gpt-image (unified 2026-08-13). NB Pro → NB stay as resilience
  // fallbacks so a gpt hiccup never fails the render.
  const thumbPromise: Promise<string | null> = savedHero
    ? Promise.resolve(savedHero.imageUrl)
    : productRefForFal
    ? composeWithGptImage({
        prompt: thumbPrompt,
        referenceImageUrls: [productRefForFal],
        aspectRatio: '16:9',
        numImages: 1,
        quality: 'low',
      })
        .then(async arr => {
          if (arr[0]) { recordUsage({ userId: user.id, tier, feature: 'deal_thumbnail', model: GPT_IMAGE_COMPOSE_LOW_COST_MODEL, images: 1 }); return arr[0] }
          // Fallback: regular Nano Banana ($0.039). The $0.13 Nano Banana Pro tier
          // was dropped 2026-08 — not worth 3.3x for a fallback image.
          const nb = await composeWithNanoBanana({ prompt: thumbPrompt, referenceImageUrls: [productRefForFal], aspectRatio: '16:9', numImages: 1 })
          if (nb[0]) { recordUsage({ userId: user.id, tier, feature: 'deal_thumbnail_fallback', model: 'nano-banana', images: 1 }); return nb[0] }
          return null
        })
        .catch(() => null)
    : Promise.resolve(null)

  // Body images (2)
  const bodyImagePromises: Array<Promise<string | null>> = [0, 1].map((i) => {
    if (!productRefForFal) return Promise.resolve(null)
    const prompt = buildBodyImagePrompt({
      productTitle: product.title || `the product (ASIN ${product.asin})`,
      slotIndex: i,
    })
    return composeWithGptImage({
      prompt,
      referenceImageUrls: [productRefForFal],
      aspectRatio: '4:3',
      numImages: 1,
      quality: 'low',
    })
      .then(async arr => {
        if (arr[0]) { recordUsage({ userId: user.id, tier, feature: 'deal_body_image', model: GPT_IMAGE_COMPOSE_LOW_COST_MODEL, images: 1 }); return arr[0] }
        const nb = await composeWithNanoBanana({ prompt, referenceImageUrls: [productRefForFal], aspectRatio: '4:3', numImages: 1 })
        if (nb[0]) { recordUsage({ userId: user.id, tier, feature: 'deal_body_image', model: 'nano-banana', images: 1 }); return nb[0] }
        return null
      })
      .catch(() => null)
  })

  // Writer in parallel with renders.
  const writerPromise = client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 4500,
    messages: [{ role: 'user', content: writerPrompt }],
  }).then(msg => {
    recordAnthropicUsage(msg, { userId: user.id, tier, feature: 'deal_writer', model: 'claude-sonnet-4-6' })
    const raw = (msg.content[0] as { type: string; text: string })?.text || ''
    return scrubDealHtml(raw)
  })

  // ── Category pick (Haiku) in parallel — prefers "Deals" if it exists,
  //         else the closest topical category. ──────────────────────────
  const categoryPromise: Promise<number[]> = (async () => {
    try {
      const wpBase = site.wordpress_url.replace(/\/+$/, '')
      const catRes = await fetchWithTimeout(`${wpBase}/wp-json/wp/v2/categories?per_page=100&_fields=id,name,slug`, {
        signal: AbortSignal.timeout(3000),
        headers: { Accept: 'application/json' },
        next: { revalidate: 300 },
      })
      if (!catRes.ok) return []
      const cats = (await catRes.json()) as Array<{ id: number; name: string; slug: string }>
      // Prefer an existing "Deals" category outright — it's the natural
      // home for these posts and the user will reuse it for every deal.
      const dealsCat = cats.find(c => c.slug.toLowerCase() === 'deals' || c.name.toLowerCase() === 'deals')
      if (dealsCat) return [dealsCat.id]
      // Otherwise pick the closest topical category via Haiku, same as
      // buying-guides. Falls through to uncategorized on any error.
      const candidates = cats.filter(c => !['uncategorized', 'blog', 'general'].includes(c.slug.toLowerCase()))
      if (candidates.length === 0) return []
      const catList = candidates.map((c, i) => `[${i}] ${c.name}`).join('\n')
      const pickPrompt = `Product: "${product.title}"\n\nWordPress categories on the site:\n${catList}\n\nPick the SINGLE best category for a deal post about this product. If none fits well, reply with -1. Reply with ONLY the number, nothing else.`
      const pickMsg = await client.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 10,
        messages: [{ role: 'user', content: pickPrompt }],
      })
      recordAnthropicUsage(pickMsg, { userId: user.id, tier, feature: 'deal_category_pick', model: 'claude-haiku-4-5-20251001' })
      const text = (pickMsg.content[0] as { type: string; text: string })?.text || ''
      const idx = parseInt(text.trim(), 10)
      if (!isFinite(idx) || idx < 0 || idx >= candidates.length) return []
      return [candidates[idx].id]
    } catch {
      return []
    }
  })()

  // Tag resolve in parallel — every deal post gets the 'deal' tag plus the
  // occasion slug as a secondary tag for filtering.
  const wpService = createWordPressService(
    site.wordpress_url,
    site.wordpress_username,
    site.wordpress_app_password,
    site.wordpress_api_token || undefined,
  )
  const tagPromise: Promise<number[]> = wpService
    .resolveTagIds([
      'deal',
      occasion.slug !== 'none' ? `deal-${occasion.slug.replace(/_/g, '-')}` : '',
    ].filter(Boolean) as string[])
    .catch(() => [] as number[])

  // Await the writer + image renders together so WP create can use them.
  const [html, thumbUrl, body1Url, body2Url, categoryIds, tagIds] = await Promise.all([
    writerPromise,
    thumbPromise,
    bodyImagePromises[0],
    bodyImagePromises[1],
    categoryPromise,
    tagPromise,
  ])

  if (!html || html.length < 400) {
    return NextResponse.json({ error: 'Generation returned empty body' }, { status: 500 })
  }

  // ── Upload images to WP & weave body images into the HTML ─────────────
  let featuredMediaId: number | undefined
  if (thumbUrl) {
    try {
      const media = await wpService.uploadImageFromUrl(thumbUrl, `deal-${asin}-thumb.jpg`)
      if (media?.id) featuredMediaId = media.id
    } catch { /* best-effort */ }
  }
  const uploadedBody: string[] = []
  for (const [i, url] of [body1Url, body2Url].entries()) {
    if (!url) continue
    try {
      const media = await wpService.uploadImageFromUrl(url, `deal-${asin}-body${i + 1}.jpg`)
      if (media?.source_url) uploadedBody.push(media.source_url)
    } catch { /* best-effort */ }
  }

  // Inject body images into the HTML. We splice them after the first and
  // third <h2> so they break up the article rhythm; if there aren't enough
  // headings (rare on deal posts) the leftover images get appended before
  // the FAQ/closer. Also appends the [mvp_deal_cta] big-button shortcode
  // at the END so even when the writer's inline CTA gets stripped, the
  // post still ships with a prominent buy button.
  const finalHtml = injectBodyImages({
    html,
    images: uploadedBody,
    productTitle: product.title || 'this product',
    occasionLabel: occasion.longLabel,
    badgeLabel,
    promoCode,
    promoUrl,
    dealEndsAt,
    asin: product.asin,
    affiliateUrl: dealAffiliateUrl,
    disclaimer: affiliateDisclaimer,
    priceSnapshot,
    // Where the buttons lead: the creator's TikTok Shop, a promo link's own
    // store, or Amazon.
    store: dealDestination.kind === 'showcase' ? 'TikTok Shop' : (promoUrl ? storeOf(promoUrl, null) : 'Amazon'),
  })

  // ── Title + slug ──────────────────────────────────────────────────────
  const wpTitle = buildDealTitle({
    product,
    occasion: occasion.longLabel,
    occasionSlug: occasion.slug,
    badgeLabel,
    year,
  })
  const slug = buildDealSlug(product.title || `deal-${asin}`, asin, occasion.slug, year)

  let wpPost: { id: number; link: string }
  try {
    // When scheduledAtIso is set we use WP's native future-publish:
    // status='future' + date=<ISO>. WordPress's own cron flips the post
    // from future → publish at that timestamp. No new cron on our side,
    // no risk of an AI service being down at deal-start because the
    // article + images are already baked into the post.
    wpPost = await wpService.createPost({
      title: wpTitle,
      slug,
      content: finalHtml,
      excerpt: buildExcerpt({ product, badgeLabel, savingsLine, occasionLong: occasion.longLabel }),
      ...(scheduledAtIso
        ? { status: 'future' as const, date: scheduledAtIso }
        : { status: 'publish' as const }),
      tags: tagIds,
      ...(categoryIds.length ? { categories: categoryIds } : {}),
      ...(featuredMediaId ? { featured_media: featuredMediaId } : {}),
      comment_status: 'closed',
      ping_status: 'closed',
    })
  } catch (err) {
    console.error('[deals] publish failed:', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: toUserMessage(err, "Couldn't publish to your site just now. Please try again in a moment.") }, { status: 500 })
  }

  // ── Save row ──────────────────────────────────────────────────────────
  // Deals never have a source video by definition. video_id is nullable
  // on blog_posts, and Postgres treats NULL as distinct under the
  // (user_id, video_id) unique constraint, so multiple null-video deals
  // per user are allowed.
  //
  // The earlier "fall back to most-recent video_id" hack was a leftover
  // from when video_id was NOT NULL. With nullable video_id, the
  // fallback was actively HARMFUL — it kept colliding with the existing
  // review row that owned that video_id, hitting the
  // blog_posts_user_id_video_id_key unique constraint on every deal
  // insert. Result: first deal failed, every subsequent deal failed
  // identically, the WP posts piled up un-tracked.
  const fallbackVideoId: string | null = null

  const dealMeta = {
    asin: product.asin,
    occasion: occasion.slug,
    priceWas: product.priceWas,
    priceSale: product.priceSale ?? product.price,
    discountPct: product.discountPct,
    dealBadge: product.dealBadge,
    dealEndsAt,
    promoCode: promoCode || null,
    promoUrl: promoUrl || null,
    badgeLabel,
    savingsLine,
    // Scheduled timestamp (ISO) so the UI can show "Publishes in 3 days"
    // and so the GET endpoint surfaces it on the Recent Deals list.
    scheduledAt: scheduledAtIso,
  }

  // Insert the row. Resilient to missing migration 093:
  //   - First try with deal_meta (full path).
  //   - If that errors with a "column does not exist" / deal_meta-related
  //     message, retry WITHOUT deal_meta. The WP post is already live, so
  //     leaving the user without a DB row would orphan the WP post and
  //     break Recent Deals. We keep their post and surface the migration
  //     hint via the response body.
  //   - Surfaces the actual error in the response if both fail so the
  //     user doesn't get a false success while their post is orphaned.
  // A SCHEDULED DEAL IS 'published' WITH A scheduled_for, the same way the
  // blog generator records one. blog_posts.status only allows pending,
  // draft, published and failed, so 'scheduled' was refused by the database
  // AFTER WordPress had queued the post: the deal went out untracked, and the
  // creator was told it failed. The time goes in scheduled_for (migration
  // 104), which the Library already reads for its "Scheduled" pill.
  // published_at is set anyway (to scheduledAtIso) so the dashboard's
  // "this period" counts use a consistent timestamp.
  const baseRow = {
    user_id: user.id,
    video_id: fallbackVideoId,
    title: wpTitle,
    slug,
    content: finalHtml,
    excerpt: null,
    wordpress_post_id: wpPost.id,
    wordpress_url: wpPost.link,
    wordpress_site_id: site.site_id,
    status: 'published',
    post_type: 'deal',
    seo_keyword: product.title || `deal-${asin}`,
    published_at: scheduledAtIso ?? new Date().toISOString(),
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let saved: any = null
  let migrationNeeded: string | null = null
  /** Written AFTER the insert, best-effort, so a database without migration 332
   *  still publishes the post. Recorded so the link-repair tools can tell a
   *  post that deliberately points at a showcase apart from one whose affiliate
   *  link is broken, and never offer to "fix" it back to Amazon. */
  const recordDestination = async (postId: string) => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase as any).from('blog_posts').update({
        destination_kind: dealDestination.kind,
        destination_url: dealDestination.kind === 'showcase' ? dealDestination.url : null,
      }).eq('id', postId)
    } catch { /* un-migrated column; the post is still correct */ }
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const firstInsert = await (supabase as any)
    .from('blog_posts')
    .insert({ ...baseRow, deal_meta: dealMeta })
    .select('id')
    .single()
  if (firstInsert.error) {
    const msg = String(firstInsert.error?.message || '')
    const details = String((firstInsert.error as { details?: string })?.details || '')
    const hint = String((firstInsert.error as { hint?: string })?.hint || '')
    const code = String(firstInsert.error?.code || '')
    console.error('[deals POST] insert with deal_meta failed:', firstInsert.error)
    // Detect missing migration 093 from any field Postgres / Supabase
    // might surface it on: message, code (42703), details, or hint. The
    // earlier check only looked at message + code, which silently missed
    // the case where Supabase wraps the column-missing error and puts the
    // identifier in `details` instead.
    if (/deal_meta/i.test(msg) || /column .* does not exist/i.test(msg) || /deal_meta/i.test(details) || /deal_meta/i.test(hint) || code === '42703') {
      migrationNeeded = '093_blog_posts_deal_meta'
      // Retry without deal_meta. The deal post still lives, the user just
      // loses the meta-driven pills on the Recent Deals row until they
      // run migration 093.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const fallback = await (supabase as any)
        .from('blog_posts')
        .insert(baseRow)
        .select('id')
        .single()
      if (fallback.error) {
        console.error('[deals POST] fallback insert (no deal_meta) failed:', fallback.error)
        return NextResponse.json({
          error: 'Your post was published, but we couldn’t save it to your dashboard just yet. It’s live on your site — refresh in a moment and it’ll appear here.',
          code: 'insert_failed',
          wpPostId: wpPost.id,
          wpUrl: wpPost.link,
        }, { status: 500 })
      }
      saved = fallback.data
    } else {
      return NextResponse.json({
        error: `Couldn't save the deal post to the database (the WP post was published but isn't tracked yet). DB error: ${msg}`,
        code: 'insert_failed',
        wpPostId: wpPost.id,
        wpUrl: wpPost.link,
      }, { status: 500 })
    }
  } else {
    saved = firstInsert.data
  }

  // ── SEO auto-fix ──────────────────────────────────────────────────────
  // Run the SAME engine as the "Fix all" button so a deal post ships SEO-
  // complete out of the gate: FAQ (AEO rich result), internal links to related
  // reviews, primary keyword in the intro + a subhead, and title trim. The FTC
  // disclosure is already injected above, so its fixer detects it and no-ops.
  // Awaited so the returned post is the fixed one; best-effort — the post is
  // already live, so a fixer hiccup must never fail the publish.
  if (saved?.id && wpPost.id) {
    try {
      await applyPostFixes({
        supabase, userId: user.id, wpService,
        wpBase: site.wordpress_url.replace(/\/+$/, ''),
        tier: dealIntg?.tier,
        post: {
          id: saved.id as string, title: wpTitle, slug, content: finalHtml,
          seo_keyword: product.title || `deal-${asin}`, post_type: 'deal',
          wordpress_post_id: wpPost.id,
        },
        fixes: 'all',
      })
    } catch (err) {
      console.warn('[deals] SEO auto-fix failed (post is still live):', err instanceof Error ? err.message : err)
    }
  }

  await writeContentSchema(supabase, wpService, {
    userId: user.id,
    siteUrl: site.wordpress_url,
    wpPostId: wpPost.id,
    pageUrl: wpPost.link,
    title: wpTitle,
    html: finalHtml,
    imageUrl: product.imageUrl,
    pageType: 'BlogPosting',
    category: 'Deals',
  })

  // ── Regenerate cleanup ────────────────────────────────────────────────
  // Now that the new post is safely published + the new row is in the DB,
  // delete the old WP post + DB row. Best-effort: a stuck WP delete still
  // lets the new post live — leaving an old row around is worse than the
  // duplicate WP post.
  if (regenerateOldRow) {
    if (regenerateOldRow.wpPostId) {
      try {
        const oldSite = await getWordPressCredentials(supabase, user.id, regenerateOldRow.wpSiteId)
        if (oldSite) {
          const oldWp = createWordPressService(
            oldSite.wordpress_url,
            oldSite.wordpress_username,
            oldSite.wordpress_app_password,
            oldSite.wordpress_api_token || undefined,
          )
          await oldWp.deletePost(regenerateOldRow.wpPostId)
        }
      } catch (err) {
        console.warn('[deals regenerate] old WP delete failed:', err instanceof Error ? err.message : err)
      }
    }
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase as any)
        .from('blog_posts')
        .delete()
        .eq('id', regenerateOldRow.id)
        .eq('user_id', user.id)
    } catch (err) {
      console.warn('[deals regenerate] old DB row delete failed:', err instanceof Error ? err.message : err)
    }
  }

  if (saved?.id) await recordDestination(saved.id as string)
  // THE TIME, where the Library looks for it. On its own write, so a database
  // without migration 104 keeps the post and loses only the pill.
  if (saved?.id && scheduledAtIso) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase as any).from('blog_posts').update({ scheduled_for: scheduledAtIso, schedule_mode: 'wp-native' }).eq('id', saved.id)
    } catch { /* un-migrated column; the post is still scheduled on WordPress */ }
  }

  return NextResponse.json({
    ok: true,
    postId: saved?.id ?? null,
    wpPostId: wpPost.id,
    url: wpPost.link,
    title: wpTitle,
    regenerated: !!regenerateOldRow,
    replacedPostId: regenerateOldRow?.id ?? null,
    // When the post went out on a timer rather than immediately, say so and say
    // why. A creator who pressed Generate and got back a scheduled post with no
    // explanation would reasonably think it had failed.
    scheduledAt: scheduledAtIso,
    // Report the image that was actually used, not the one the pipeline
    // intended. A reused hero and a freshly rendered one look identical on the
    // published post, so the only place the difference can be stated is here.
    // Where this post actually sends people, and why if that is not what was
    // asked. A post that requested the showcase and fell back to Amazon reads
    // 'amazon' here rather than reporting the request back as the result.
    destinationKind: dealDestination.kind,
    destinationNote: dealDestinationNote,
    // Set when the post's link is not what the creator's link style makes
    // (a failed Passport, Bitly or Geniuslink link), in words to show them.
    linkNote: dealLinkNote,
    heroImage: savedHero
      ? { reused: true, source: savedHero.source, surface: savedHero.surface, approvedAt: savedHero.approvedAt }
      : { reused: false },
    ...(embargoVerdict?.blocked ? { embargo: embargoVerdict } : {}),
    ...(migrationNeeded ? { migrationNeeded } : {}),
  })
}

/** Build the affiliate CTA link for a deal: the creator's own Amazon tag, wrapped
 *  through Geniuslink when connected. MVP attaches it directly rather than relying
 *  on a WP plugin to wrap a bare /dp/ link (which earned nothing on sites without
 *  one). Falls back to a tagged /dp/ URL, then a bare /dp/ URL. Never throws. */
async function resolveDealAffiliateUrl(
  asin: string, title: string,
  amazonTag: string | null, gKey: string | null, gSecret: string | null,
): Promise<string> {
  const tagged = amazonTag
    ? `https://www.amazon.com/dp/${asin}?tag=${encodeURIComponent(amazonTag)}`
    : `https://www.amazon.com/dp/${asin}`
  if (!gKey || !gSecret) return tagged
  // Geniuslink is configured, so it MUST be used when at all possible. Try twice
  // (its API is intermittently slow) and LOG the reason on failure instead of
  // silently degrading to the bare tagged link, so a persistent problem is
  // diagnosable rather than invisible.
  const genius = createGeniuslinkService(gKey, gSecret)
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const wrapped = await genius.createLink(tagged, title || `Deal ${asin}`)
      if (wrapped && /^https?:\/\//i.test(wrapped)) return wrapped
      console.warn(`[deals] geniuslink returned no URL for ${asin} (attempt ${attempt})`)
    } catch (err) {
      console.warn(`[deals] geniuslink wrap failed for ${asin} (attempt ${attempt}):`, err instanceof Error ? err.message : err)
    }
    if (attempt < 2) await new Promise((r) => setTimeout(r, 1500))
  }
  return tagged
}

// ─── Prompt builders ───────────────────────────────────────────────────────

interface DealWriterPromptInput {
  product: AmazonProduct
  /** Resolved affiliate CTA link (tag / Geniuslink). Used on every anchor. */
  affiliateUrl?: string
  /** 'showcase' when this post's links go to the creator's TikTok Shop, not
   *  Amazon. Every Amazon price claim and every "on Amazon" phrase has to go:
   *  they describe a store the reader is not being sent to. */
  destinationKind?: 'amazon' | 'showcase'
  occasion: DealOccasionSlug
  occasionLong: string
  occasionHype: string
  dealEndsAt: string | null
  badgeLabel: string
  savingsLine: string | null
  hasExplicitDiscount: boolean
  reviewerName: string
  promoCode: string
  promoUrl: string
  year: number
  /** One factual price-history sentence from Keepa (e.g. "the lowest price we've
   *  seen; typically $X"). Empty when unavailable — the prompt omits the line. */
  priceHistory?: string | null
  /** Reserved for future "this deal opens in X" hook framing when WP
   *  publishes well ahead of the deal start. Currently null because
   *  every scheduled post lands AT the deal start (WP's `status=future`
   *  + `date` fires at exactly the scheduled time), so by the time
   *  readers see the article the deal is live. Field kept for
   *  forward-compat if we add a "drop early as a teaser" mode. */
  scheduledStartIso?: string | null
}

function buildDealWriterPrompt(p: DealWriterPromptInput): string {
  const bulletsSummary = p.product.bullets.slice(0, 6).map(b => `- ${b}`).join('\n') || '(none known)'
  // Feed the DISCOUNT (a percentage / relative framing) but NOT exact dollar
  // amounts — exact prices go stale the moment the price moves and make an old
  // post read wrong. The writer is told to stay relative below.
  // THE NUMBER IS NOT PASSED ON: the writer only learns that a real discount
  // exists, so it cannot print one (see the price rule in the prompt).
  const dealLine = p.savingsLine
    ? 'There is a real discount on the listing right now. Frame it in RELATIVE terms only ("a genuine price drop right now", "well below its usual price"). Do NOT state any price, dollar amount or percentage.'
    : 'No explicit discount figure. Write this as a "great price right now / good time to buy" piece in relative terms. Do NOT state any price, dollar amount or percentage.'

  // A showcase post links to the creator's own TikTok Shop. Anything the writer
  // knows about Amazon pricing is about a different store, so it is banned
  // outright rather than softened: a reader who clicks through and finds a
  // different price was misled by the post, not by a stale number.
  const showcaseLine = p.destinationKind === 'showcase'
    ? `\nDESTINATION: every link in this article goes to the creator's own TikTok Shop showcase, NOT to Amazon.\n  - NEVER write the word Amazon, and never name any other retailer.\n  - NEVER state or imply a discount, a percentage off, a "was" price, a lowest-price claim, or any price at all. You do not know what it costs there.\n  - Write it as a recommendation of the product itself: who it is for, what it does well, what to know before buying.\n  - CTA anchors say "Shop it in my TikTok Shop" or "See it in my shop", never "on Amazon".`
    : ''

  const endLine = p.dealEndsAt
    ? `Deal expiration: ${p.dealEndsAt}. Mention this prominently early in the article.`
    : 'No expiration date given. Don\'t invent one. Use language like "while the price holds" instead of fake countdown urgency.'

  const occasionLine = p.occasion === 'none'
    ? 'No specific occasion (regular price drop).'
    : `This is a ${p.occasionLong} deal. Context: ${p.occasionHype}. Lean into the occasion in the hook + closing CTA, but never invent specific event-only inventory claims.`

  // Amazon Renewed has a mandatory disclosure: the buyer is getting a
  // refurbished unit, not new. Burying that detail = bait-and-switch at
  // checkout, which violates our no-deception standard. Force the writer
  // to surface it in the hook AND in "Before you buy".
  const renewedDisclosure = p.occasion === 'renewed'
    ? `\nMANDATORY RENEWED DISCLOSURE: This is an Amazon Renewed listing — the unit is professionally inspected and refurbished, NOT brand-new. The article MUST surface this fact:\n  - In the opening hook (one short sentence acknowledging refurbished status, e.g. "It's the Renewed version, professionally inspected and refurbished, not new — and that's exactly why it costs less.")\n  - In "Before you buy" (a sentence explaining the Amazon Renewed 90-day guarantee + what "refurbished" actually means here)\nDo NOT frame this like a regular deal. Buyers should know what they're getting before they click.`
    : ''

  const fallbackUrl = p.affiliateUrl || `https://www.amazon.com/dp/${p.product.asin}`
  const promoLine = (() => {
    const lines: string[] = []
    if (p.promoCode) lines.push(`Promo code: ${p.promoCode}. Use this in the deal-box CTA copy.`)
    if (p.promoUrl) lines.push(`Special promo URL: ${p.promoUrl}. Every "buy" / "see deal" anchor in the article should link to this URL.`)
    if (!lines.length) lines.push(p.destinationKind === 'showcase'
      ? `No promo code given. Use ${fallbackUrl} as the href on every CTA anchor. It is the creator's own shop link; do not describe it as an Amazon link.`
      : `No promo code or special URL given. Use the Amazon canonical URL ${fallbackUrl} as the href on every CTA anchor.`)
    return lines.join(' ')
  })()
  const ctaHref = p.promoUrl || fallbackUrl
  // The anchor's words say where it goes (Seb, 2026-10-19): the store, or the
  // creator's own TikTok Shop. A promo link that hides its store names none.
  const anchorStore = p.destinationKind === 'showcase' ? 'my TikTok Shop' : p.promoUrl ? storeOf(p.promoUrl, null) : 'Amazon'
  const anchorWords = anchorStore
    ? ` The anchor's words name where it goes: "grab it on ${anchorStore}", "check today's price on ${anchorStore}". Never a bare "click here", "buy now" or "shop now".`
    : ' The anchor\'s words say what it opens ("see the deal"). Never a bare "click here".'

  return `You are ${p.reviewerName}, writing a deal post for ${p.year}. The post is for the "Deals Hub" section of an affiliate review site.

PRODUCT
- Title: ${p.product.title || '(unknown — describe generically using the bullets)'}
- ASIN: ${p.product.asin}
- Bullets the listing surfaces:
${bulletsSummary}
- Description excerpt: ${p.product.description?.slice(0, 400) || '(none)'}
- Rating: ${p.product.rating || 'unknown'} stars

DEAL ENVELOPE
- ${dealLine}
- ${endLine}
- ${occasionLine}
- Badge text on thumbnail: ${p.badgeLabel} (don't put this exact string in the body, the thumbnail handles it)
- ${promoLine}${p.priceHistory ? `\n- PRICE CONTEXT (from this product's own price history; it is below its usual price). Say only that, in relative words: "well below its usual price", "near the lowest it has been". NEVER a number, a dollar amount or a percentage, and NEVER name a data provider such as Keepa.` : ''}${renewedDisclosure}${showcaseLine}

${DEAL_VOICE_RULES}

STRUCTURE (target ~800 words):
1. <p> Punchy opening hook. State the deal up front: what's on sale and why it matters TODAY (relative words only, never an amount or a percentage). If the occasion is set, lean into it ("Prime Day delivered a real one this year:"). Two sentences max for the hook.
2. <h2>The deal at a glance</h2> — One <p> with the deal story in RELATIVE terms only (frame it as "a genuine price drop" or "one of the best prices this has hit recently"; NO dollar amounts and NO percentages), then the expiration note if any, then a one-line CTA. Wrap the CTA anchor as <a href="${ctaHref}" rel="nofollow sponsored">${p.destinationKind === 'showcase' ? 'Shop it in my TikTok Shop' : (p.promoCode ? `Apply code ${p.promoCode} on Amazon` : 'See the deal on Amazon')}</a>.
3. <h2>Why this deal is worth your attention</h2> — 2-3 paragraphs. Confident, direct product commentary. Use the spec bullets above as known facts about the product, not as something you're citing ("The 6500 RPM motor handles X" — NOT "the listing claims a 6500 RPM motor"). Talk about who this fits and who it doesn't. Never claim hands-on time. Never cite the listing as a source.
4. <h2>What you're actually getting</h2> — Bullet list <ul><li> of 4-6 concrete specs / features. Concise. State them directly. No marketing fluff. No "the listing says" framing.
5. <h2>Before you buy</h2> — One <p> of grounded caveats: shipping windows for the occasion, return policy considerations, the kinds of buyer this would NOT fit. Keep it real.
6. <p> Final CTA paragraph: occasion-aware nudge + a clean one-line outro that ends with a single anchor to the deal. Anchor href is the same as step 2.${anchorWords}

VOICE / STYLE
- First person throughout. Match how ${p.reviewerName} writes.
- Contractions everywhere (it's, you'll, I've, can't).
- Short blunt sentences mixed with longer ones.
- ABSOLUTE BAN on em-dashes (—) and en-dashes (–). EVERYWHERE. Use a comma, a period, or parentheses.
- Never use "honest" or any variant. Never: moreover, furthermore, additionally, in conclusion, to summarize, overall, delve, tapestry, elevate, utilize, game-changer, revolutionary, cutting-edge, genuinely, actually, it's important to.
- HARD BAN on source-citing language. NEVER say: "based on the listing", "the listing says/claims/describes/shows/notes/is clearly aimed", "looking at the listing", "per the listing", "according to the spec sheet", "based on the spec sheet", "from the listing", "Amazon's listing", "the product page says". Just state product facts directly, the way a magazine editor would. If you catch yourself reaching for one of these phrases, REWRITE the sentence to lead with the product itself.
- NEVER name any price-tracking data provider, tool, or third-party service — no "Keepa", "CamelCamelCamel", "price tracker", "our data", or similar. The price numbers are simply the product's own price history / what it's been selling for; present them as fact with confident language and no attribution.
- NEVER state a price, a dollar amount or a percentage anywhere ($49.99, "$83", "under $100", "50% off", etc.). Amazon allows a price only from its own API with a time stamp, and a discount only while it lasts; this post is not updated when either changes. Speak ONLY in relative terms: "a great price right now", "well below its usual price", "near the lowest it's been", "on a deal today".
- Vary sentence openings. Don't start three paragraphs in a row the same way.
- NEVER invent specs, prices, dates, or features. Only state what's actually known.
- Output: VALID HTML only. No markdown fences. Open with <p>. Close with </p>. Use <h2>, <ul>, <li>, <a>, <p>, <strong>, <em>. Nothing else.`
}

function buildThumbnailPrompt(opts: {
  productTitle: string
  badgeLabel: string
  badgeBg: string
  badgeFg: string
}): string {
  // Nano Banana Pro handles short, legible baked text well. Keep the badge
  // short (under ~18 chars). We embed the text directly in the prompt so it
  // bakes into the image.
  return `Identity-preserving re-render of the product in the reference image for a deal-post thumbnail. Keep the product's EXACT shape, colour, materials, branding, labels IDENTICAL to the reference. Strip any overlay marketing graphics, headlines, checkmark badges, or callouts the reference may have — do not reproduce those.

Place the product naturally in a clean editorial scene with vibrant complementary lighting. Centre-right composition leaving the upper-left ~30% of the frame visually quieter so a deal badge has room.

Bake a single high-contrast deal badge in the upper-left corner:
- Badge shape: rounded rectangle ribbon, ~22% of the frame width
- Background colour: ${opts.badgeBg}
- Text colour: ${opts.badgeFg}
- Badge text (EXACT, all-caps, single line, no quotes): ${opts.badgeLabel}
- Use a heavy sans-serif font with crisp legible kerning
- Slight drop shadow under the badge so it pops against the scene

No other text anywhere in the image. No watermarks. No URL bars. No price tags or stickers ON the product itself — the badge is the only graphic overlay. Landscape 16:9 photorealistic editorial product photography for a thumbnail.

${NO_BRAND_IMAGE_CLAUSE}`
}

function buildBodyImagePrompt(opts: { productTitle: string; slotIndex: number }): string {
  // Two distinct angles: (0) clean studio-ish, (1) lifestyle in real-world use
  // context. Both identity-preserving.
  const scenes = [
    'Clean studio-magazine setting against a vibrant solid colour or soft gradient background. Soft directional lighting from the upper left. Camera distance is medium, three-quarter angle showing the product clearly. No props, no overlay text.',
    'Real-world contextual scene where this kind of product is naturally used (e.g. on a desk, kitchen counter, living room shelf, or workshop bench depending on the product category). Natural ambient lighting. Medium-close angle. Realistic shadows. No overlay text or graphics.',
  ]
  const scene = scenes[opts.slotIndex % scenes.length]

  return `Identity-preserving re-render of the product in the reference image. Keep the product's EXACT shape, colour, materials, branding/labels IDENTICAL to the reference. Strip any overlay marketing graphics, headlines, badges, callouts, or A+ content panels from the reference — do not reproduce those.

${scene}

The product is the ONLY thing carried over from the reference. The scene, lighting, camera, and surroundings must all be different from the reference and different from other images of this product. Landscape 4:3, photorealistic editorial product photography, no added text/captions/watermarks/badges anywhere.

${NO_BRAND_IMAGE_CLAUSE}`
}

// ─── HTML helpers ──────────────────────────────────────────────────────────

interface InjectBodyImagesOpts {
  html: string
  images: string[]
  productTitle: string
  occasionLabel: string
  badgeLabel: string
  promoCode: string
  promoUrl: string
  dealEndsAt: string | null
  asin: string
  /** Resolved affiliate CTA link (tag / Geniuslink). Used for the shortcode
   *  buttons + any bare-Amazon anchor cleanup. */
  affiliateUrl?: string
  /** FTC affiliate disclosure — injected near the top, always present. */
  disclaimer?: string
  /** Visual "price check" block — injected under the first H2 (the deal-at-a-
   *  glance section). Empty when there's no usable price history. */
  priceSnapshot?: string
  /** The store the buttons lead to, named on them (lib/store-name). Null when
   *  a promo link hides it. */
  store?: string | null
}

/** Splice the WP-uploaded body images into the HTML at sensible H2
 *  boundaries, wrap the post in a [mvp_deal_banner] shortcode at the top,
 *  and append the [mvp_deal_cta] big-button shortcode at the bottom so the
 *  post always ships with a prominent buy button.
 *
 *  URL fallback: when the user didn't supply a promo URL, every link
 *  defaults to amazon.com/dp/<ASIN> (the canonical product page, NOT the
 *  generic amazon.com homepage we used before — that was a dead link the
 *  user spotted). Geniuslink/Amaffsoft on the WP side wraps it on the way
 *  out, so affiliate tracking still works without code changes. */
function injectBodyImages(opts: InjectBodyImagesOpts): string {
  let out = opts.html
  const fallbackUrl = opts.affiliateUrl || `https://www.amazon.com/dp/${opts.asin}`
  const effectiveUrl = opts.promoUrl || fallbackUrl

  // 1. Substitute any leftover placeholder anchors with the resolved URL.
  // The prompt now passes the URL inline, so this is belt-and-braces.
  if (out.includes('PLACEHOLDER_DEAL_URL')) {
    out = out.replace(/PLACEHOLDER_DEAL_URL/g, effectiveUrl)
  }
  // Also catch the legacy "https://www.amazon.com" bare fallback (no /dp/)
  // that older prompt versions emitted — we want every anchor to point at
  // the actual product, not the homepage.
  out = out.replace(/href="https:\/\/www\.amazon\.com\/?"/g, `href="${effectiveUrl}"`)

  // 2. Insert body images after H2 #1 and H2 #3 if we have them.
  if (opts.images.length > 0) {
    const altText = (i: number) => `${opts.productTitle} ${opts.occasionLabel} deal image ${i + 1}`
    const h2Indices: number[] = []
    const re = /<h2\b[^>]*>[\s\S]*?<\/h2>/gi
    let m: RegExpExecArray | null
    while ((m = re.exec(out)) !== null) {
      h2Indices.push(m.index + m[0].length)
    }
    const insertions: Array<{ at: number; html: string }> = []
    if (opts.images[0] && h2Indices[0] !== undefined) {
      insertions.push({
        at: h2Indices[0],
        html: `\n<figure class="mvp-deal-image"><img src="${opts.images[0]}" alt="${altText(0)}" loading="lazy" /></figure>\n`,
      })
    }
    if (opts.images[1] && h2Indices[2] !== undefined) {
      insertions.push({
        at: h2Indices[2],
        html: `\n<figure class="mvp-deal-image"><img src="${opts.images[1]}" alt="${altText(1)}" loading="lazy" /></figure>\n`,
      })
    }
    insertions.sort((a, b) => b.at - a.at)
    for (const ins of insertions) {
      out = out.slice(0, ins.at) + ins.html + out.slice(ins.at)
    }
  }

  // 3. Prepend the deal banner shortcode (top of post). Always pass `url`
  // and (when ASIN is known) the canonical fallback as a backup so the
  // banner's CTA always has somewhere to point. Plugin renders countdown
  // / "Deal ended" client-side; if the plugin isn't installed yet the
  // shortcode prints literally — user updates the plugin once and every
  // existing deal post lights up.
  const bannerAtts: string[] = []
  if (opts.dealEndsAt) bannerAtts.push(`end_date="${escapeAttr(opts.dealEndsAt)}"`)
  if (opts.badgeLabel) bannerAtts.push(`badge="${escapeAttr(opts.badgeLabel)}"`)
  if (opts.promoCode) bannerAtts.push(`code="${escapeAttr(opts.promoCode)}"`)
  // ALWAYS pass a URL — the banner CTA is the post's primary buy button.
  bannerAtts.push(`url="${escapeAttr(effectiveUrl)}"`)
  // THE STORE, NAMED ON EVERY BUTTON (Seb, 2026-10-19: every link says where
  // it goes). The plugin said Amazon by itself, even on a TikTok Shop deal.
  if (opts.store) bannerAtts.push(`store="${escapeAttr(opts.store)}"`)
  // FTC affiliate disclosure, injected right under the banner so it's visible
  // near the top before any affiliate link — always present, never model-
  // dependent. Escaped as text.
  const disc = (opts.disclaimer || '').trim()
  const disclosureHtml = disc
    ? `<p class="mvp-affiliate-disclosure" style="font-size:13px;color:#6b6b70;font-style:italic;margin:0 0 1.25em"><em>${disc.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</em></p>\n\n`
    : ''
  out = `\n[mvp_deal_banner ${bannerAtts.join(' ')}]\n\n` + disclosureHtml + out

  // 4. Append the end-of-article CTA shortcode. This is the "proper buy
  // button at the end" — a standalone, full-width violet button that
  // matches the banner's styling so readers who scrolled past the top
  // banner still hit a clear path to the deal.
  const ctaAtts: string[] = []
  ctaAtts.push(`url="${escapeAttr(effectiveUrl)}"`)
  if (opts.promoCode) ctaAtts.push(`code="${escapeAttr(opts.promoCode)}"`)
  if (opts.badgeLabel) ctaAtts.push(`badge="${escapeAttr(opts.badgeLabel)}"`)
  // The label says the store: a plugin older than 1.1.3 shows the label as it
  // is, so even an old copy stops calling a TikTok Shop deal an Amazon one.
  const ctaLabel = opts.store
    ? (opts.promoCode ? `Apply code ${opts.promoCode} on ${opts.store}` : (opts.store === 'TikTok Shop' ? 'Shop it in my TikTok Shop' : `Get this deal on ${opts.store}`))
    : (opts.promoCode ? `Apply code ${opts.promoCode}` : 'Get this deal')
  ctaAtts.push(`label="${escapeAttr(ctaLabel)}"`)
  if (opts.store) ctaAtts.push(`store="${escapeAttr(opts.store)}"`)
  out = out + `\n\n[mvp_deal_cta ${ctaAtts.join(' ')}]\n`

  // 5. Price-check visual under the first H2 (the deal-at-a-glance section).
  //    A replacement FUNCTION, not a string, so the '$' in prices isn't treated
  //    as a capture-group reference.
  const snap = opts.priceSnapshot
  if (snap) {
    if (/<\/h2>/i.test(out)) out = out.replace(/<\/h2>/i, (m) => `${m}\n${snap}\n`)
    else out = `${snap}\n` + out
  }

  return out
}

function escapeAttr(s: string): string {
  return String(s).replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function buildExcerpt(opts: {
  product: AmazonProduct
  badgeLabel: string
  savingsLine: string | null
  occasionLong: string
}): string {
  // Amazon titles frequently contain en-dashes ("Trimmer – Weed Wacker
  // Battery..."), which sneak into the excerpt because the title is the
  // raw scraped string. Run scrubEmDashes so the excerpt + WP title
  // honour the em-dash ban end-to-end.
  const cleanTitle = scrubEmDashes(opts.product.title || 'this product')
  // NO AMOUNTS. The excerpt shows on archive pages and every social share and
  // is never rewritten while the deal runs, so "Save $47 (~32%)" outlived the
  // price it described. Amazon allows a price only from its own API with a
  // time stamp, and a discount only while the promotion lasts.
  void opts.savingsLine
  const lead = `Deal alert on ${cleanTitle}.`
  const tail = opts.occasionLong !== 'limited-time deal'
    ? ` ${opts.occasionLong} pick.`
    : ' Check today\'s price before it changes.'
  return (lead + tail).slice(0, 250)
}

function buildDealTitle(opts: {
  product: AmazonProduct
  occasion: string
  occasionSlug: DealOccasionSlug
  badgeLabel: string
  year: number
}): string {
  // En-dash scrub here too — Amazon listings carry them constantly and the
  // ban applies in the WP post title (which shows on archive pages, in
  // search results, in social shares, everywhere).
  // NEVER put the year in the title (hard rule): "(2026)" suffixes date the post
  // and read as spam. The year still lives in the slug for URL uniqueness.
  const base = scrubEmDashes(opts.product.title || `Deal on ASIN ${opts.product.asin}`)
  const trimmed = base.length > 60 ? base.slice(0, 57).replace(/\s+\S*$/, '') + '...' : base
  if (opts.occasionSlug !== 'none') {
    return `${opts.occasion} Deal: ${trimmed}`
  }
  return `Deal Alert: ${trimmed}`
}

function buildDealSlug(productTitle: string, asin: string, occasionSlug: DealOccasionSlug, year: number): string {
  const t = productTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 50)
  const occ = occasionSlug !== 'none' ? `${occasionSlug.replace(/_/g, '-')}-` : 'deal-'
  return `${occ}${t || asin.toLowerCase()}-${year}`
}

// ─── Refresh-price flow ────────────────────────────────────────────────────
//
// Cheap cousin of Regenerate. The full Regenerate runs the writer + 3 image
// renders + image uploads + WP create (~$0.25 + 45s). Refresh Price keeps
// the WP post in place (same URL, same SEO, same comments + backlinks),
// keeps the existing images entirely, and runs a single Sonnet patch pass
// that updates ONLY the price-bearing sentences. Roughly $0.02 + 15s.
//
// What the patch pass updates:
//   - The [mvp_deal_banner] shortcode atts at the top (badge, end_date,
//     code, url) — replaced verbatim with the new values.
//   - The [mvp_deal_cta] shortcode atts at the bottom — same deal.
//   - In the prose: any price numbers, savings amounts, percent-off
//     phrases, and "save while it lasts" / "while the price holds"
//     style framing. Sonnet is told to preserve sentence boundaries +
//     paragraph structure + image placeholders.
//
// What survives untouched:
//   - The product image (featured + body)
//   - Every spec, bullet, and "Why this deal" / "What you're actually
//     getting" / "Before you buy" paragraph
//   - The slug + title + WP post id
//   - The reviewer attribution

async function refreshDealPrice(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  userId: string,
  tier: string,
  rowId: string,
): Promise<NextResponse> {
  // 1. Load the row + its content + meta
  const { data: row } = await supabase
    .from('blog_posts')
    .select('id, title, slug, content, wordpress_post_id, wordpress_site_id, deal_meta, post_type')
    .eq('id', rowId)
    .eq('user_id', userId)
    .maybeSingle()

  if (!row) return NextResponse.json({ error: 'Deal not found.', code: 'not_found' }, { status: 404 })
  if (row.post_type !== 'deal') return NextResponse.json({ error: 'That row isn\'t a deal post.', code: 'wrong_type' }, { status: 400 })
  const oldMeta = (row.deal_meta || {}) as Record<string, unknown>
  const asin = oldMeta.asin as string | undefined
  if (!asin) {
    return NextResponse.json({
      error: 'This deal was created before refresh-price was supported (no saved ASIN). Regenerate it instead.',
      code: 'no_meta',
    }, { status: 400 })
  }
  // THE BODY WORDPRESS HAS NOW (Seb, 2026-12-20: "read the live post first
  // always"), so the creator's own edits there are refreshed, never reverted
  // to MVP's older copy. No read, no change.
  const site = await getWordPressCredentials(supabase, userId, (row.wordpress_site_id as string | null) || null)
  if (!site) {
    return NextResponse.json({ error: 'WordPress credentials not found. Reconnect your site in Setup.', code: 'no_wp' }, { status: 400 })
  }
  const wpService = createWordPressService(
    site.wordpress_url,
    site.wordpress_username,
    site.wordpress_app_password,
    site.wordpress_api_token || undefined,
  )
  const wpPostId = row.wordpress_post_id as number | null
  if (!wpPostId) {
    return NextResponse.json({ error: 'WordPress post id missing on row, so try Regenerate instead.', code: 'no_wp_post' }, { status: 400 })
  }
  const liveRead = await wpService.readRawPost(wpPostId)
  if (!liveRead.ok) {
    if (liveRead.status === 404 || liveRead.status === 410) return NextResponse.json({ error: WP_STALE_POST_MESSAGE, code: 'wp_post_deleted' }, { status: 410 })
    return NextResponse.json({ error: `MVP could not read this deal post as it is on WordPress now (${liveRead.reason.slice(0, 160)}), so nothing was changed. Try again in a moment.`, code: 'live_read_failed' }, { status: 502 })
  }
  const oldContent = liveRead.content
  if (!oldContent || oldContent.length < 200) {
    return NextResponse.json({ error: 'Deal content missing or too short to refresh. Regenerate it instead.', code: 'bad_content' }, { status: 400 })
  }

  // 2. Re-read the product (Creators API and Keepa, never Amazon's page).
  //    A failure is said clearly so the user can retry: we never silently
  //    update with stale data.
  let product: AmazonProduct
  try {
    product = await fetchProductFacts(asin)
  } catch (err) {
    return NextResponse.json({
      error: `MVP could not get this product's current details from Amazon's Creators API or Keepa just now, so the post was not changed. Try again in a minute. (${err instanceof Error ? err.message.slice(0, 160) : 'no answer'})`,
      code: 'product_data_unavailable',
    }, { status: 502 })
  }

  // 3. Compute new deal envelope. Re-use the same occasion + promo from
  //    the original row — refresh-price is about UPDATING THE NUMBERS, not
  //    changing the deal framing.
  const occasionSlug = (oldMeta.occasion as DealOccasionSlug) || 'none'
  const occasion = getOccasion(occasionSlug)
  const dealEndsAt = (oldMeta.dealEndsAt as string | null) || product.dealEndsAt || null
  const promoCode = ((oldMeta.promoCode as string | null) || '').trim()
  const promoUrl = ((oldMeta.promoUrl as string | null) || '').trim()

  const newBadgeLabel = pickBadgeLabel({
    occasionSlug,
    priceWas: product.priceWas,
    priceSale: product.priceSale ?? product.price,
    discountPct: product.discountPct,
  })
  const newSavingsLine = computeSavingsLine({
    priceWas: product.priceWas,
    priceSale: product.priceSale ?? product.price,
    discountPct: product.discountPct,
  })

  // 4. Strip the existing top + bottom shortcodes so the Sonnet patch
  //    pass sees only article body. We re-inject fresh ones afterwards.
  let articleBody = oldContent
  articleBody = articleBody.replace(/\[mvp_deal_banner\b[^\]]*\]\s*/i, '').trim()
  articleBody = articleBody.replace(/\[mvp_deal_cta\b[^\]]*\]\s*/i, '').trim()

  // 5. Sonnet patch pass: rewrite ONLY the price-bearing sentences.
  const client = createAnthropicClient()
  const fallbackUrl = `https://www.amazon.com/dp/${product.asin}`
  const ctaHref = promoUrl || fallbackUrl

  // NO PRICE IS WRITTEN INTO THE POST, refreshed or not. Amazon allows a price
  // on a page only from its own API with a time stamp, and this pass used to
  // tell the writer to "state the new prices directly". It now takes amounts
  // OUT and says whether the deal is still on.
  const patchPrompt = `You are updating an existing deal-post article. Update ONLY the price-related sentences so that NO price, dollar amount, percentage, saving or "was X now Y" remains anywhere — leave every other paragraph identical (same words, same order, same image tags, same headings, same anchor structure).

CURRENT (stale) ARTICLE:
\`\`\`html
${articleBody}
\`\`\`

DEAL STATUS (for wording only, never quote a number from it):
- Still discounted right now: ${newSavingsLine || product.dealBadge ? 'yes' : 'not that we can see'}
- Amazon deal badge text on the listing: ${product.dealBadge ?? 'none'}
- Deal end date: ${dealEndsAt ?? 'not specified'}
- CTA href to use on every anchor: ${ctaHref}
- Promo code (use in CTA copy if present): ${promoCode || 'none'}

WHAT TO UPDATE:
- ANY sentence that mentions a dollar amount, percent off, savings, "was X now Y", or price comparison: rewrite it with no number at all ("it is on a deal right now", "check today's price on Amazon").
- The "Deal at a glance" h2 section paragraph: rewrite to say whether the deal is still on and (if known) when it ends, with no price or percentage.
- The opening hook and the closing CTA paragraph if they cite a number.
- Every <a href="..."> in the article — update to ${ctaHref}.

WHAT TO PRESERVE (do not touch):
- All <h2>, <ul>, <li>, <figure>, <img> tags + their attributes.
- The "Why this deal is worth your attention" section in full.
- The "What you're actually getting" bullet list in full.
- The "Before you buy" section in full (unless it mentions a dollar amount).
- Paragraph order + paragraph count.
- Reviewer voice + tone.

VOICE RULES (still apply):
- First person. Confident product knowledge.
- NEVER say "based on the listing", "the listing says/shows/claims/describes/is clearly", "looking at the listing", "per the listing", "according to the spec sheet". NEVER state a price, a dollar amount or a percentage.
- ABSOLUTE BAN on em-dashes (—) and en-dashes (–). Use commas, periods, or parentheses.
- No "honest" or any variant. No moreover, furthermore, additionally, in conclusion, overall, delve, tapestry, elevate, utilize, game-changer, revolutionary, cutting-edge, genuinely, actually, it's important to.

OUTPUT: VALID HTML only. No markdown fences. Same structure as the input — just with refreshed price-bearing sentences and updated anchor hrefs.`

  let newBody = ''
  try {
    const msg = await client.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 5000,
      messages: [{ role: 'user', content: patchPrompt }],
    })
    recordAnthropicUsage(msg, { userId, tier, feature: 'deal_refresh_price', model: 'claude-sonnet-4-6' })
    const raw = (msg.content[0] as { type: string; text: string })?.text || ''
    newBody = scrubDealHtml(raw)
  } catch (err) {
    console.error('[deals] refresh failed:', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: toUserMessage(err, "Couldn't refresh that post just now. Please try again in a moment.") }, { status: 500 })
  }
  if (!newBody || newBody.length < 400) {
    return NextResponse.json({ error: 'Refresh returned empty body.' }, { status: 500 })
  }

  // 6. Re-inject the deal banner + end-of-article CTA with NEW atts.
  const bannerAtts: string[] = []
  if (dealEndsAt) bannerAtts.push(`end_date="${escapeAttr(dealEndsAt)}"`)
  if (newBadgeLabel) bannerAtts.push(`badge="${escapeAttr(newBadgeLabel)}"`)
  if (promoCode) bannerAtts.push(`code="${escapeAttr(promoCode)}"`)
  bannerAtts.push(`url="${escapeAttr(ctaHref)}"`)

  const ctaAtts: string[] = []
  ctaAtts.push(`url="${escapeAttr(ctaHref)}"`)
  if (promoCode) ctaAtts.push(`code="${escapeAttr(promoCode)}"`)
  if (newBadgeLabel) ctaAtts.push(`badge="${escapeAttr(newBadgeLabel)}"`)

  const finalHtml = `[mvp_deal_banner ${bannerAtts.join(' ')}]\n\n${newBody}\n\n[mvp_deal_cta ${ctaAtts.join(' ')}]`

  // 7. UPDATE the WP post in place. Different from regenerate which
  //    creates a new post — we keep the same URL, same id, same SEO.
  try {
    await wpService.updatePost(wpPostId, {
      content: finalHtml,
      // Title and slug stay the same — refresh-price is about updating
      // the numbers, not the URL or the page metadata.
    })
  } catch (err) {
    if (isStalePostError(err)) return NextResponse.json({ error: WP_STALE_POST_MESSAGE, code: 'wp_post_deleted' }, { status: 410 })
    console.error('[deals] update failed:', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: toUserMessage(err, "Couldn't update that post just now. Please try again in a moment.") }, { status: 500 })
  }

  // 8. Update the DB row. content + a fresh deal_meta with new prices.
  const newMeta = {
    ...oldMeta,
    priceWas: product.priceWas,
    priceSale: product.priceSale ?? product.price,
    discountPct: product.discountPct,
    dealBadge: product.dealBadge,
    dealEndsAt,
    badgeLabel: newBadgeLabel,
    savingsLine: newSavingsLine,
    lastPriceRefreshAt: new Date().toISOString(),
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (supabase as any)
    .from('blog_posts')
    .update({ content: finalHtml, deal_meta: newMeta })
    .eq('id', row.id)
    .eq('user_id', userId)

  return NextResponse.json({
    ok: true,
    refreshed: true,
    postId: row.id,
    wpPostId,
    url: null, // we don't have a guaranteed WP link from updatePost; client refetches the list to get it
    title: row.title,
    newPrice: product.priceSale ?? product.price,
    newSavings: newSavingsLine,
  })
}
