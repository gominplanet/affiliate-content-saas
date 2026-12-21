/**
 * POST /api/blog/comparison
 *
 * Multi-product COMPARISON or BUYING GUIDE generator. The user pastes 1–10
 * YouTube URLs (each a product they reviewed); MVP resolves each product,
 * ranks them (comparison → names a winner; guide → "best for" use-cases),
 * writes ~500 words selling each, generates a per-product image (the real
 * product re-staged in a new setting, no people, no packaging text), inserts
 * affiliate links, and publishes one post to WordPress.
 *
 * All paid tiers. Counts as ONE post against the cap (it's one blog_posts row).
 */
import { createAdminClient } from '@/lib/supabase/admin'
import { videosNotPublic, notPublicMessage } from '@/lib/video-public'
import { NextResponse } from 'next/server'
import { clickableTitleRulesForComparison } from '@/lib/clickable-titles'
import { stripTitleYear as stripYear } from '@/lib/title-year'
import { createServerClient } from '@/lib/supabase/server'
import { stripHashtagBlock, withProvenanceNote, comparisonProvenanceText } from '@/lib/post-provenance'
import { YoutubeTranscript } from 'youtube-transcript'
import { createAnthropicClient } from '@/lib/anthropic'
import { toUserMessage } from '@/lib/friendly-error'
import { createClaudeService } from '@/services/claude'
import { createWordPressService } from '@/services/wordpress'
import { resolveFinalUrl } from '@/lib/product-link'
import { storeOf, priceCta } from '@/lib/store-name'
import { createGeniuslinkService } from '@/services/geniuslink'
import { fetchProductFacts, extractAsin } from '@/services/amazon'
import { deriveProductName } from '@/lib/product-name'
import { researchProductFromUrl } from '@/services/research'
import { checkUsageLimit, checkGenerationLimit, normalizeTier } from '@/lib/tier'
import { scrubBanned, BANNED_RULE } from '@/lib/scrub'
import { creatorVoiceBlock } from '@/lib/creator-voice'
import { recordUsage, usageFromAnthropic } from '@/lib/ai-usage'
import { pingIndexNowForUrl } from '@/lib/seo-on-publish'
import { NO_BRAND_IMAGE_CLAUSE } from '@/lib/image-guard'
import { composeWithGptImage, composeWithNanoBanana, rehostToFal, GPT_IMAGE_COMPOSE_COST_MODEL, NANO_BANANA_COST_MODEL } from '@/lib/thumbnail-generators'
import { getWordPressCredentials } from '@/lib/wordpress-sites'
import { passportLinkForUser } from '@/lib/passport-links'
import { getLinkStyle, resolveShowcaseLink, resolveLevantaLink } from '@/lib/link-cloak'
import { SHOWCASE_DISCLAIMER } from '@/lib/post-destination'
import { geniuslinkCreds } from '@/lib/link-style'
import { shortenBitly } from '@/lib/bitly'
import { preflightWpPublish } from '@/lib/wp-preflight'
import { listYouTubeChannels } from '@/lib/youtube-channels'
import { getAuthAndOwner } from '@/lib/agency-auth'
import { spendGate } from '@/lib/ai-spend'
import { fal } from '@fal-ai/client'
import { fetchWithTimeout } from '@/lib/fetch-timeout'

export const maxDuration = 300

/** Pull the 11-char video id out of any common YouTube URL form. */
function extractVideoId(url: string): string | null {
  if (!url) return null
  const u = url.trim()
  // Bare id
  if (/^[A-Za-z0-9_-]{11}$/.test(u)) return u
  const m = u.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/|embed\/|live\/))([A-Za-z0-9_-]{11})/)
  return m?.[1] ?? null
}

interface ResolvedProduct {
  videoId: string
  videoTitle: string
  productName: string
  description: string
  bullets: string[]
  transcript: string
  affiliateUrl: string | null
  /** The store affiliateUrl opens, for the buttons (lib/store-name): Amazon
   *  for an ASIN, else the store page's own name. Null when not known. */
  store: string | null
  /** True when the source video is the MVP user's OWN upload (synced library
   *  row, or a channel that matches one of their connected channels). False =
   *  a public/third-party video the user is curating — write it third-person
   *  and credit the original creator. */
  isOwn: boolean
  /** Original creator's channel title + URL, for crediting public videos. */
  sourceChannelName: string | null
  sourceChannelUrl: string | null
  /** Clean Amazon main product image, when the product resolved to an ASIN —
   *  used as a reference to composite the "product VS product" hero. */
  imageUrl: string | null
}

const slugify = (s: string) =>
  s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70)

/** Remove a calendar year (and its connective) from a title/meta. MVP never
 *  stamps a year in a round-up title — a dated title ages badly and reads as
 *  churned-out. Handles "... for 2026", "in 2026", "(2026)", "2026 Edition",
 *  and any stray standalone year, then tidies the leftover punctuation/spacing.
 *  Only 4-digit years 2000–2039 with a word boundary, so a model number like
 *  "5000mAh" is never touched. */
// The year stripper lives in lib/title-year now. The copy that was here ended
// with `.replace(/\b20[0-3]\d\b/g, '')` — "any remaining standalone year" —
// which stripped a year from ANYWHERE in the string, so it published:
//
//   "Snailax 2026 Upgraded Neck and Back Massager"  → "Snailax Upgraded ..."
//   "Kismile 2026 Ice Maker vs the 2025 Model"      → "Kismile Ice Maker vs the Model"
//   "The Best Laptops of 2014, Revisited"           → "The Best Laptops, Revisited"
//
// A manufacturer's model year is part of the product's name. Removing it
// corrupts the product, breaks the match against the listing, and reads as a
// bug. The shared version only removes a year used as DECORATION (bracketed,
// leading, or trailing), which is why it leaves all three of those alone.


/** Strip affiliate/tracking query params from a resolved product URL so that
 *  re-cloaking a PUBLIC creator's link under the MVP user's Geniuslink doesn't
 *  carry the original creator's attribution (their ?ref/?tag/?utm_*). Keeps any
 *  functional params (variant, etc.). */
function stripTrackingParams(raw: string): string {
  try {
    const u = new URL(raw)
    const drop = /^(tag|ref|ref_|aff|affiliate|affid|aff_id|irclickid|irgwc|clickid|subid|sub_id|pid|sid|cjevent|gclid|fbclid|mc_cid|mc_eid|epn|ascsubtag)$/i
    const keep = new URLSearchParams()
    for (const [k, v] of u.searchParams) {
      if (!drop.test(k) && !/^utm_/i.test(k)) keep.set(k, v)
    }
    u.search = keep.toString()
    return u.toString()
  } catch {
    return raw
  }
}

/** Wrap the FIRST plain-text mention of `name` in `html` with an affiliate
 *  link, so each product earns a natural in-prose link (not only the button).
 *  The model's body_html contains no anchors of its own, so the first hit is
 *  always safe to wrap. Case-insensitive match; preserves the original casing;
 *  no-ops when name/url is missing or not found. */
function linkifyFirstMention(html: string, name: string, url: string): string {
  if (!html || !name || !url) return html
  const idx = html.toLowerCase().indexOf(name.toLowerCase())
  if (idx === -1) return html
  const actual = html.slice(idx, idx + name.length)
  return (
    html.slice(0, idx) +
    `<a href="${url}" target="_blank" rel="nofollow sponsored noopener">${actual}</a>` +
    html.slice(idx + name.length)
  )
}

/** All candidate product URLs in a description (dedup, socials/own-site skipped),
 *  in order. Descriptions often list several affiliate links — we resolve each
 *  and keep only the one that matches the video. */
function allProductLinks(description: string, ownSite?: string | null): string[] {
  const skip = /(youtu\.?be|youtube\.com|instagram\.com|tiktok\.com|facebook\.com|fb\.com|twitter\.com|x\.com|linktr\.ee|linkedin\.com|pinterest\.|threads\.net|bsky\.|t\.me|discord\.|patreon\.|paypal\.)/i
  const own = ownSite ? ownSite.replace(/^https?:\/\//, '').replace(/\/.*$/, '') : ''
  const out: string[] = []
  for (const raw of description.match(/https?:\/\/[^\s)>\]"']+/gi) || []) {
    const clean = raw.replace(/[.,;:)\]>"']+$/, '')
    if (skip.test(clean)) continue
    if (own && clean.includes(own)) continue
    if (!out.includes(clean)) out.push(clean)
    if (out.length >= 5) break
  }
  return out
}

/** Identify the single product a video reviews, from its title + transcript —
 *  the ground truth we match candidate links against. */
async function identifyProduct(
  title: string, transcript: string,
  ctx: { userId: string | null; tier: string | null },
): Promise<{ name: string; category: string } | null> {
  try {
    const anthropic = createAnthropicClient()
    const msg = await anthropic.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 120,
      messages: [{
        role: 'user',
        content: `What single physical product does this video review? Return ONLY JSON: {"name":"brand + model","category":"2-3 word product category e.g. robot vacuum, cordless stick vacuum"}.\n\nTITLE: ${title}\nTRANSCRIPT (start): ${(transcript || '').slice(0, 1400)}`,
      }],
    })
    recordUsage({ ...usageFromAnthropic(msg), userId: ctx.userId, tier: ctx.tier, feature: 'comparison_identify', model: 'claude-haiku-4-5-20251001' })
    const raw = (msg.content[0] as { type: string; text: string }).text
    const j = raw.match(/\{[\s\S]*\}/)
    if (!j) return null
    const p = JSON.parse(j[0]) as { name?: string; category?: string }
    if (!p?.name) return null
    return { name: String(p.name), category: String(p.category || '') }
  } catch { return null }
}

export async function POST(request: Request) {
  const supabase = await createServerClient()
  // 2026-06-09 Phase 2 (VA): resources go through ownerId. Since 2026-12-20
  // the caps and counts are the owner's too (a team member uses the owner's
  // allowance), counted on ownerId where the posts are saved.
  const auth = await getAuthAndOwner(supabase)
  if (auth.error) return auth.error
  const { user, ownerId } = auth

  const { videoUrls, format, topic, heroImageDataUrl, siteId, rebuildPostId } = (await request.json()) as {
    videoUrls?: string[]
    format?: 'comparison' | 'guide'
    topic?: string
    /** Optional user-uploaded hero image (data URL). When present we use it as
     *  the featured image instead of generating one. */
    heroImageDataUrl?: string
    /** Multi-site (Pro): target wordpress_sites row. Omit → default site. */
    siteId?: string | null
    /** Rebuild an existing guide/comparison IN PLACE (same WP post + URL) — to
     *  repair an old post (bad links, missing hero, no CTA, wrong year) without
     *  delete+regenerate and WITHOUT creating a duplicate. The line-up is read
     *  from the row's stored video set (affiliate_keywords). */
    rebuildPostId?: string
  }

  // Rebuild-in-place: load the existing row and derive the line-up + target
  // from it. Skips the dedup guard + post-cap (it's editing, not creating) and
  // UPDATES the same WP post at the end instead of publishing a new one.
  let rebuildWpPostId: number | null = null
  let rebuildRowId: string | null = null
  let rebuildSlug: string | null = null
  let effVideoUrls = videoUrls
  let effFormat = format
  let effSiteId = siteId
  if (rebuildPostId) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: row } = await (supabase as any)
      .from('blog_posts')
      .select('id, wordpress_post_id, wordpress_site_id, post_type, affiliate_keywords, slug')
      .eq('id', rebuildPostId)
      .eq('user_id', ownerId)
      .in('post_type', ['guide', 'comparison'])
      .maybeSingle()
    if (!row?.wordpress_post_id || !Array.isArray(row.affiliate_keywords) || row.affiliate_keywords.length < 2) {
      return NextResponse.json({ error: 'Can\'t rebuild this post — its source videos aren\'t on record (it predates video-set tracking). Delete it and generate a fresh one.' }, { status: 404 })
    }
    effVideoUrls = row.affiliate_keywords as string[]
    effFormat = row.post_type as 'guide' | 'comparison'
    effSiteId = (row.wordpress_site_id as string | null) ?? siteId
    rebuildWpPostId = row.wordpress_post_id as number
    rebuildRowId = row.id as string
    rebuildSlug = (row.slug as string) || null
  }

  const mode = effFormat === 'guide' ? 'guide' : 'comparison'
  const currentYear = new Date().getUTCFullYear()
  const ids = Array.from(new Set((effVideoUrls || []).map(extractVideoId).filter((x): x is string => !!x))).slice(0, 10)
  if (ids.length < 2) {
    return NextResponse.json({ error: 'Please add at least 2 valid YouTube URLs (up to 10).' }, { status: 400 })
  }
  // Stable signature of the submitted line-up (sorted) — the dedup key that
  // stops the same set of videos being published as a second post.
  const videoIdSig = [...ids].sort()

  // ONLY PUBLIC VIDEOS (lib/video-public), the same hard rule as a single
  // review. A comparison embeds every video it names, so one that is private
  // or scheduled is a player nobody can press. Other creators' videos are
  // asked too: YouTube answers for any video.
  {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: own } = await (supabase as any).from('youtube_videos').select('youtube_video_id, published_at, title')
      .eq('user_id', ownerId).in('youtube_video_id', ids)
    const byId = new Map(((own ?? []) as Array<{ youtube_video_id: string; published_at: string | null; title: string | null }>).map((r) => [r.youtube_video_id, r]))
    const bad = await videosNotPublic(ids.map((id) => ({ youtubeVideoId: id, publishedAt: byId.get(id)?.published_at ?? null })))
    if (bad.length) {
      return NextResponse.json({
        error: bad.map((b) => notPublicMessage(b, byId.get(b.youtubeVideoId)?.title ?? `The video ${b.youtubeVideoId}`)).join(' '),
        code: 'video_not_public',
      }, { status: 409 })
    }
  }

  // ── Integration + brand context ────────────────────────────────────────────
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: wp } = await (createAdminClient() as any)
    .from('integrations')
    .select('tier,wordpress_url,wordpress_username,wordpress_app_password,geniuslink_api_key,geniuslink_api_secret,amazon_associates_tag')
    .eq('user_id', ownerId)
    .maybeSingle()
  const tier = normalizeTier(wp?.tier)

  // Tier restructure 2026-06-04: Comparison + Buying Guides are Pro-only.
  // (Was previously only blocking trial — Creator + Studio could curl the
  // route and burn the Comparison/Guide path. Cross-checked vs tier matrix:
  // comparisonPosts + buyingGuides are both Pro-tier-only booleans.)
  if (tier !== 'pro' && tier !== 'admin') {
    return NextResponse.json({
      error: 'Comparisons and Buying Guides are a Pro feature. Upgrade to unlock multi-product reviews and "best for ___" round-ups.',
      limitReached: true, cap: 'posts', currentTier: tier, code: 'tier_not_allowed',
    }, { status: 403 })
  }

  // Monthly AI-spend circuit breaker (Sonnet writer + hero image).
  const spendBlocked = await spendGate(ownerId, tier)
  if (spendBlocked) return spendBlocked

  // Multi-site: resolve target site (default if siteId omitted). See
  // app/api/blog/generate for the full pattern; comparison is a thin
  // variant that follows it.
  const site = await getWordPressCredentials(supabase, ownerId, effSiteId)
  if (!site) {
    return NextResponse.json({ error: 'Connect your WordPress site first (Site & Integrations).' }, { status: 400 })
  }

  // Posts cap — one comparison = one post. Skipped on rebuild (editing an
  // existing post, not creating a new one).
  if (!rebuildPostId) {
    const usage = await checkUsageLimit(createAdminClient() as any, ownerId)
    if (!usage.allowed) {
      return NextResponse.json({
        error: usage.reason, limitReached: true, cap: 'posts',
        currentTier: usage.tier, upgrade: usage.upgrade,
      }, { status: 429 })
    }
    // One comparison = one content piece against the monthly pool.
    const gen = await checkGenerationLimit(createAdminClient() as any, ownerId)
    if (!gen.allowed) {
      return NextResponse.json({
        error: gen.reason, limitReached: true, cap: 'generations',
        currentTier: gen.tier, upgrade: gen.upgrade,
      }, { status: 429 })
    }
  }

  // WordPress publish pre-flight — verify the site can accept a write before
  // the (billed) comparison generation runs; block at the door with the
  // Connection Doctor otherwise. Shared with blog + campaigns.
  {
    const block = await preflightWpPublish(supabase, ownerId, effSiteId)
    if (block) return NextResponse.json(block, { status: 422 })
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: brand } = await (supabase as any)
    .from('brand_profiles')
    .select('learn_profile,affiliate_disclaimer,name,niches,author_name,voice_fingerprint')
    .eq('user_id', ownerId)
    .single()
  const learnBlock = creatorVoiceBlock(brand)
  const disclaimer = (brand?.affiliate_disclaimer as string) ||
    '📌 As an Amazon Associate I earn from qualifying purchases. This post contains affiliate links — I may earn a small commission at no extra cost to you.'

  // The user's connected YouTube channels — used to tell their OWN videos apart
  // from PUBLIC videos they're curating. A pasted URL is "own" when it's in
  // their synced library OR its channel matches one of these. Best-effort: if
  // this fails, library-row presence alone still flags synced own uploads.
  let ownChannelTitles = new Set<string>()
  let ownChannelIds = new Set<string>()
  try {
    const chans = await listYouTubeChannels(supabase, ownerId)
    ownChannelTitles = new Set(chans.map(c => (c.channelTitle || '').toLowerCase().trim()).filter(Boolean))
    ownChannelIds = new Set(chans.map(c => (c.channelId || '').toLowerCase().trim()).filter(Boolean))
  } catch { /* treat everything not-in-library as public */ }

  const ctx = { userId: user.id, tier }
  // wp may be null if the integrations row exists but doesn't have geniuslink
  // creds — the WP credential check is now on `site` (see above), so we
  // optional-chain wp here for the per-user Geniuslink fields.
  // The creator's ONE chosen Link style. Geniuslink is used ONLY when they
  // picked it (not merely because keys exist), so a Bitly/Direct creator is
  // never silently geni.us-wrapped. Passport calls below are self-gating
  // (passportLinkForUser returns null unless Passport is on + eligible, which is
  // exactly when the style resolves to 'passport').
  const cmpStyle = await getLinkStyle(supabase, ownerId)
  // A creator whose account points at their own TikTok Shop (migration 333):
  // resolved once, then used for every product link in the comparison. Null on
  // an Amazon account, which leaves the chain below completely untouched.
  const cmpShowcase = await resolveShowcaseLink(supabase, ownerId, cmpStyle, { source: 'blog' })
  const cmpCreds = geniuslinkCreds(cmpStyle, wp)
  const genius = (cmpStyle.style === 'geniuslink' && cmpCreds)
    ? createGeniuslinkService(cmpCreds.key, cmpCreds.secret)
    : null
  // Wrap an Amazon-tagged fallback in Bitly when that's the creator's style.
  const cmpBitly = async (url: string): Promise<string> => {
    if (cmpStyle.style !== 'bitly' || !cmpStyle.bitlyToken) return url
    const short = await shortenBitly(cmpStyle.bitlyToken, url)
    return short || url
  }

  // ── Duplicate guard ─────────────────────────────────────────────────────────
  // Never publish the same line-up of videos twice — as a guide OR a comparison
  // (the user's complaint: one set of videos posted "in two different ways").
  // We record the sorted source video-id set on each multi-video post and match
  // on it here, BEFORE any AI spend. Storage reuses the existing
  // `affiliate_keywords` text[] column (migration-free — it's only ever READ
  // for post_type='review' rows, never guides/comparisons, so reusing it for
  // the dedup key on guide/comparison rows is invisible to everything else).
  // Skipped on rebuild — we're updating THIS post, so it would match itself.
  if (!rebuildPostId) try {
    // `contains` (@>) finds posts whose set is a superset of this line-up;
    // the JS length check then confirms it's the SAME set (not a superset),
    // so ordering never matters. Robust + a well-supported PostgREST operator.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: dups } = await (supabase as any)
      .from('blog_posts')
      .select('title,wordpress_url,post_type,affiliate_keywords')
      .eq('user_id', ownerId)
      .in('post_type', ['guide', 'comparison'])
      .contains('affiliate_keywords', videoIdSig)
      .not('wordpress_url', 'is', null)
      .limit(5)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const dup = (dups || []).find((d: any) => Array.isArray(d.affiliate_keywords) && d.affiliate_keywords.length === videoIdSig.length)
    if (dup?.wordpress_url) {
      return NextResponse.json({
        error: `You already published a ${dup.post_type === 'comparison' ? 'comparison' : 'guide'} from these exact videos: "${dup.title}". Edit or delete that one instead of posting a duplicate.`,
        duplicate: true,
        existingUrl: dup.wordpress_url,
      }, { status: 409 })
    }
  } catch { /* dedup check failed — never block publishing on it */ }

  // ── Resolve every product in parallel ──────────────────────────────────────
  async function resolveOne(videoId: string): Promise<ResolvedProduct | null> {
    try {
      // Prefer the synced row (title + description + transcript); fall back to oEmbed.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: vid } = await supabase
        .from('youtube_videos')
        .select('title,description,transcript')
        .eq('user_id', user!.id)
        .eq('youtube_video_id', videoId)
        .maybeSingle()
      let videoTitle = (vid?.title as string) || ''
      const description = (vid?.description as string) || ''
      let transcript = (vid?.transcript as string) || ''

      // ── Ownership: own video vs public video the user is curating ──────────
      // A synced library row = the user's own upload. When there's no row we
      // hit oEmbed below (for the title) and ALSO read the channel so an
      // unsynced own video is still recognised — and a public one keeps its
      // creator for crediting.
      let isOwn = !!vid
      let sourceChannelName: string | null = null
      let sourceChannelUrl: string | null = null
      if (!videoTitle) {
        try {
          const o = await fetchWithTimeout(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`)
          if (o.ok) {
            const j = (await o.json()) as { title?: string; author_name?: string; author_url?: string }
            videoTitle = j?.title || ''
            const author = (j?.author_name || '').trim()
            const authorUrl = (j?.author_url || '').trim()
            const authorMatches =
              (!!author && ownChannelTitles.has(author.toLowerCase())) ||
              (!!authorUrl && [...ownChannelIds].some(id => authorUrl.toLowerCase().includes(id)))
            if (authorMatches) {
              isOwn = true
            } else if (author) {
              sourceChannelName = author
              sourceChannelUrl = authorUrl || null
            }
          }
        } catch { /* ignore */ }
      }
      if (!transcript) {
        try {
          const t = await YoutubeTranscript.fetchTranscript(videoId)
          transcript = t.map(x => x.text).join(' ').slice(0, 4000)
        } catch { /* no transcript — rely on product data */ }
      }
      if (!videoTitle && !transcript) return null

      // ── Product resolution: IDENTIFY then MATCH ─────────────────────────────
      // 1) Identify what the video actually reviews (ground truth from the
      //    title + transcript). 2) Among the (often many) links in the
      //    description, pick the one whose product MATCHES — so a cross-promo
      //    link (e.g. an iPhone in a vacuum video) can never slip in.
      const identity = await identifyProduct(videoTitle, transcript, ctx)
      const catWords = (identity?.category || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 4)
      const nameWords = (identity?.name || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 3)
      const matchesVideo = (productTitle: string): boolean => {
        if (!identity) return true // no ground truth → can't reject; accept the link
        const t = productTitle.toLowerCase()
        return catWords.some(w => t.includes(w)) || nameWords.some(w => t.includes(w))
      }

      let productName = identity?.name || videoTitle
      let productImageUrl: string | null = null
      let pDescription = ''
      let bullets: string[] = []
      let affiliateUrl: string | null = null
      let asin: string | null = null
      let store: string | null = null
      let matched = false

      const titleAsin = extractAsin((videoTitle || '').toUpperCase())
      // site is narrowed non-null by the early-return above, but TS loses the
      // narrowing inside this async closure — re-assert it here. Same pattern
      // applies wherever `site` is used inside resolveOne.
      const candidates = allProductLinks(description, site!.wordpress_url ?? null)
      // Walk the candidate links in order; keep the first whose product matches
      // what the video reviews. Title ASIN is tried first when present.
      const ordered = titleAsin ? [`https://www.amazon.com/dp/${titleAsin}`, ...candidates] : candidates
      for (const rawLink of ordered.slice(0, 5)) {
        let finalUrl = rawLink
        if (/(?:geni\.us|amzn\.to|a\.co|bit\.ly|tinyurl\.com|rebrand\.ly|fkbms\.|lddy\.no|shrsl\.|sovrn\.|go\.magik)/i.test(rawLink)) {
          try { finalUrl = await resolveFinalUrl(rawLink) } catch { finalUrl = rawLink }
        }
        const a = extractAsin(finalUrl) || extractAsin(rawLink)
        if (a) {
          let amazonTitle = ''
          try {
            const p = await fetchProductFacts(a)
            amazonTitle = p.title || ''
            if (matchesVideo(amazonTitle || '')) {
              asin = a
              // Clean the keyword-stuffed listing title into "Brand + short name"
              // (never "<Brand> Store"). This feeds the prompt's per-product Name
              // line, the short_name fallbacks, the button labels and the schema
              // — so a comparison names each product the same clean way the
              // single-product posts do. See lib/product-name.ts.
              if (p.title) productName = deriveProductName(p.title).canonical || p.title
              pDescription = p.description || ''
              bullets = p.bullets || []
              if (p.imageUrl) productImageUrl = p.imageUrl // clean product shot for the VS hero
              matched = true
            }
          } catch { /* skip unreadable product */ }
          if (matched) {
            // LEVANTA WHEN IT PAYS MORE (lib/levanta-first): null unless turned on.
            const cmpLevanta = await resolveLevantaLink(supabase, ownerId, cmpStyle, asin, { source: 'blog', channel: 'blog', label: productName })
            if (cmpLevanta) affiliateUrl = cmpLevanta.url
            // Passport Links (geo-routing) wins WHEN ON; else Geniuslink, else tag.
            const passport = affiliateUrl ? null : await passportLinkForUser(supabase, ownerId, asin!, { source: 'blog', title: productName })
            if (passport) affiliateUrl = passport
            if (!affiliateUrl && genius) {
              try { affiliateUrl = (await genius.createAsinLinkWithCode(asin!, productName)).url } catch { /* ignore */ }
            }
            if (!affiliateUrl) {
              affiliateUrl = await cmpBitly(wp?.amazon_associates_tag
                ? `https://www.amazon.com/dp/${asin}?tag=${wp.amazon_associates_tag}`
                : `https://www.amazon.com/dp/${asin}`)
            }
            if (affiliateUrl) store = 'Amazon'
            break
          }
        } else if (!matched && identity) {
          // Non-Amazon store link — research the page and accept only if it matches.
          try {
            const research = await researchProductFromUrl(finalUrl, identity.name, ctx)
            if (research && matchesVideo(research)) {
              pDescription = research
              if (isOwn) {
                // The user's own video → their own (already-cloaked) link.
                affiliateUrl = rawLink
              } else if (genius) {
                // PUBLIC video: never route the reader through the original
                // creator's affiliate link. Re-cloak the RESOLVED product URL
                // (their tracking params stripped) under the USER's Geniuslink,
                // so the link points to the ACTUAL product but earns the USER.
                try { affiliateUrl = await genius.createLink(stripTrackingParams(finalUrl), productName) } catch { /* leave unlinked */ }
              } else {
                // Non-geniuslink style (Passport/Bitly/Direct): still link the
                // ACTUAL product with the original creator's tracking stripped,
                // Bitly-shortened when that's the style. Never leave the product
                // unlinked — that was the pre-unification behavior for anyone
                // with Geniuslink keys, and dropping to null loses the click.
                affiliateUrl = await cmpBitly(stripTrackingParams(finalUrl))
              }
              if (affiliateUrl) store = storeOf(finalUrl)
              matched = true
              break
            }
          } catch { /* skip */ }
        }
      }

      // Every emitted link must point to the ACTUAL product, cloaked under the
      // USER's Geniuslink. If nothing resolved but the video TITLE carries an
      // ASIN, cloak that (a real product).
      if (!affiliateUrl && titleAsin) {
        const titleLevanta = await resolveLevantaLink(supabase, ownerId, cmpStyle, titleAsin, { source: 'blog', channel: 'blog', label: productName })
        if (titleLevanta) affiliateUrl = titleLevanta.url
        const passport = affiliateUrl ? null : await passportLinkForUser(supabase, ownerId, titleAsin, { source: 'blog', title: productName })
        if (passport) affiliateUrl = passport
        if (!affiliateUrl && genius) {
          try { affiliateUrl = (await genius.createAsinLinkWithCode(titleAsin, productName)).url } catch { /* fall through */ }
        }
        if (!affiliateUrl) {
          const tag = wp?.amazon_associates_tag
          affiliateUrl = await cmpBitly(tag
            ? `https://www.amazon.com/dp/${titleAsin}?tag=${tag}`
            : `https://www.amazon.com/dp/${titleAsin}`)
        }
        if (affiliateUrl) store = 'Amazon'
      }

      // LAST RESORT: no specific product URL/ASIN could be resolved (e.g. a
      // public video whose creator didn't link the product). Rather than leave
      // it unlinked, build an Amazon SEARCH for the product name — but CLOAK it
      // through the user's Geniuslink so it's a branded geni.us link carrying
      // the user's attribution (NOT a raw ?tag= search). Raw tagged search only
      // when Geniuslink isn't configured.
      if (!affiliateUrl && identity?.name) {
        const searchUrl = `https://www.amazon.com/s?k=${encodeURIComponent(identity.name)}`
        if (genius) {
          try { affiliateUrl = await genius.createLink(searchUrl, productName) } catch { /* fall through */ }
        }
        if (!affiliateUrl && wp?.amazon_associates_tag) {
          affiliateUrl = await cmpBitly(`${searchUrl}&tag=${wp.amazon_associates_tag}`)
        }
        if (affiliateUrl) store = 'Amazon'
      }

      // Nothing in the description matched this video's product. We still KNOW
      // the product (identity from the video), so include it from the transcript
      // alone — but never attach a wrong link. Drop only if we know nothing.
      if (!matched && !identity) return null

      return { videoId, videoTitle, productName, description: pDescription, bullets, transcript, affiliateUrl, store: affiliateUrl ? store : null, isOwn, sourceChannelName, sourceChannelUrl, imageUrl: productImageUrl }
    } catch {
      return null
    }
  }

  const resolved = (await Promise.all(ids.map(resolveOne))).filter((p): p is ResolvedProduct => !!p)
  if (resolved.length < 2) {
    return NextResponse.json({ error: 'Could not resolve enough products from those videos. Make sure each links to a clear product.' }, { status: 422 })
  }
  // THE SHOWCASE, USED (overnight audit; Seb, 2026-12-20: "I think it should
  // be used"). It was resolved above and never applied, so a creator whose
  // links go to their TikTok Shop showcase still sent every reader to Amazon.
  // Each Amazon product's link becomes the showcase, as in the video to blog
  // writer, and its buttons name TikTok Shop. A product on another store keeps
  // its own link: the creator's showcase is their Amazon replacement.
  if (cmpShowcase) {
    for (const r of resolved) if (r.store === 'Amazon') { r.affiliateUrl = cmpShowcase; r.store = 'TikTok Shop' }
  }
  // The line naming Amazon Associates is untrue once no link goes to Amazon.
  // The creator's own saved line still wins.
  const shownDisclaimer = !(brand?.affiliate_disclaimer as string) && cmpShowcase && !resolved.some((r) => r.store === 'Amazon') && resolved.some((r) => r.store === 'TikTok Shop')
    ? SHOWCASE_DISCLAIMER : disclaimer

  // ── The creator's own review post for each product, when one exists ────────
  //
  // A comparison section already has the video and a buy button. What it had no
  // way to offer was the long version: the full review this creator already
  // wrote about that exact product, sitting on the same blog. Linking it keeps
  // the undecided reader on the site instead of losing them at the section, and
  // it is the same internal link the buying guides lean on.
  //
  // Best-effort and non-fatal: a comparison built from public videos has no own
  // reviews to link, and that is a normal outcome, not a failure.
  const reviewUrlByVideo = new Map<string, string>()
  try {
    const ytIds = resolved.map(r => r.videoId).filter(Boolean)
    if (ytIds.length) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: vidRows } = await (supabase as any)
        .from('youtube_videos')
        .select('id, youtube_video_id')
        .eq('user_id', ownerId)
        .in('youtube_video_id', ytIds)
      const uuidToYt = new Map<string, string>()
      for (const v of (vidRows ?? []) as Array<{ id: string; youtube_video_id: string }>) {
        uuidToYt.set(v.id, v.youtube_video_id)
      }
      if (uuidToYt.size) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: postRows } = await (supabase as any)
          .from('blog_posts')
          .select('video_id, wordpress_url, post_type')
          .eq('user_id', ownerId)
          .in('video_id', [...uuidToYt.keys()])
          .not('wordpress_url', 'is', null)
        for (const r of (postRows ?? []) as Array<{ video_id: string; wordpress_url: string; post_type: string | null }>) {
          if (r.post_type && r.post_type !== 'review') continue
          const yt = uuidToYt.get(r.video_id)
          if (yt && !reviewUrlByVideo.has(yt)) reviewUrlByVideo.set(yt, r.wordpress_url)
        }
      }
    }
  } catch { /* no own reviews to link — the section still has video + buy button */ }

  // ── Claude: rank + write each product section (structured, voice-applied) ───
  const anthropic = createAnthropicClient()
  const productBlocks = resolved.map((p, i) => `PRODUCT ${i + 1}:
- Name: ${p.productName}
- Video title: ${p.videoTitle}
- Source: ${p.isOwn
    ? 'YOUR OWN video — you tested this one hands-on. Write it in FIRST PERSON, in the blog\'s own voice, drawing on your real experience with it.'
    : `Sourced from research + other coverage — you did NOT personally film a hands-on test of this one. Still write it in FIRST PERSON, in the blog\'s own voice, but frame it as what you found comparing/researching it ("we looked at…", "what stood out to us…", "on paper it…") — do NOT claim you personally tested it on camera, and never write in the third person or name the other creator.`}
- Marketing description: ${(p.description || '').slice(0, 600)}
- Key features: ${(p.bullets || []).slice(0, 6).join(' · ') || 'n/a'}
- Transcript excerpt (${p.isOwn ? 'your REAL first-hand experience' : `${p.sourceChannelName || 'the creator'}'s coverage`} — only use facts actually stated here): ${(p.transcript || '').slice(0, 1500) || 'n/a'}`).join('\n\n')

  const formatRules = mode === 'comparison'
    ? `This is a head-to-head COMPARISON. RANK all ${resolved.length} products from best to worst and name a clear WINNER (#1 pick). Each product's heading should reflect its rank + a short superlative ("Best Overall", "Best Value", "Best for Beginners", "Runner-Up", etc.). Open the post by teasing the line-up and that one stood out (do NOT claim you personally tested the products marked as PUBLIC videos). Include a short verdict line per product.`
    : `This is a BUYING GUIDE. Assign each product a distinct "Best for ___" use-case (best for small spaces, best on a budget, best premium pick, etc.) — no single loser, help the reader self-select. Open with what matters when choosing in this category.`

  const anyPublic = resolved.some(p => !p.isOwn)
  const sys = `You are writing this ${mode} AS the author of this personal review blog — in their own first-person voice. VOICE + PERSPECTIVE: always FIRST PERSON. Match the exact first-person pronoun the writing-style sample below uses — if the sample says "we", write "we"; if it says "I", write "I". NEVER write in the third person about yourself, NEVER refer to yourself by name (e.g. never "Seb and Michelle tested…" — write "we tested…"), and never say "the reviewer". ${anyPublic
    ? `Each "PRODUCT N" block is tagged with its Source: some you tested hands-on, some you compared from research/other coverage. Write ALL of them in that same first-person voice. For the ones you did not personally film, frame them honestly as what you found comparing/researching them ("we looked at…", "what stood out to us…") — do NOT fabricate a hands-on on-camera test, but stay first person and never switch to third person or credit another creator by name.`
    : `You tested these hands-on, so write from your real first-hand experience.`} Only state facts that appear in each product's transcript excerpt or marketing description — NEVER invent specs, numbers, test results, or experiences. CRITICAL: each entry is ONE specific product (the exact one named in "PRODUCT N" below); write that section about ONLY that product — never substitute a different product, confuse two products, or attribute one product's features/specs to another. If a product's data is thin, write only what its own transcript supports rather than borrowing from another. ${BANNED_RULE}\n${learnBlock}`

  const userPrompt = `Write a ${mode === 'comparison' ? 'product comparison' : 'buying guide'} blog post covering these ${resolved.length} products.

${topic?.trim() ? `TOPIC (use this): ${topic.trim()}` : `Infer the shared product CATEGORY from the products and create a compelling, SEO-friendly title for the ${mode} (e.g. "Which Wine Travel Protector Should You Actually Buy?").`}
${clickableTitleRulesForComparison()}
NO YEARS: NEVER put a calendar year or date in the title, the meta description, or any heading (no "2026", no "in 2026", no "2026 Edition"). A dated title ages badly — keep it evergreen.

${formatRules}

${productBlocks}

Return ONLY valid JSON (no markdown fences) with this exact shape:
{
  "title": "SEO title for the whole post (<= 65 chars, no banned words)",
  "meta_description": "150-160 char meta description, compelling, no banned words",
  "hero_prompt": "one vivid sentence describing an editorial HERO photo for this article's product category — a clean, aspirational, magazine-style scene (NO people required, NO text). e.g. 'A row of modern cordless vacuums on a sunlit living-room floor'",
  "intro_html": "1-2 short intro paragraphs as raw HTML <p>...</p> blocks (first person, hook the reader, set up the ${mode})",
  "winner_index": ${mode === 'comparison' ? '<0-based index of your #1 pick among the products above>' : 'null'},
  "products": [
    {
      "index": <0-based index matching the PRODUCT N above>,
      "short_name": "A SHORT product label: brand + model only, 2-4 words, NO marketing fluff or specs (e.g. 'DREAME L50 Ultra', 'Anker Stick Vacuum')",
      "heading": "Short heading with rank/use-case, e.g. '1. Acme Pro — Best Overall'",
      "body_html": "About 450-500 words as raw HTML <p>...</p> (and optional <ul><li>) blocks. Use the VOICE from this product's Source tag above (first person for YOUR OWN videos; third person + credit the original creator for PUBLIC ones). Mention the product by its short_name at least once in the body. Sell this product's real features + benefits from its data. Concrete, specific, no fabricated claims.",
      "pros": ["2-4 short concrete pros, grounded in this product's real data/transcript"],
      "cons": ["1-3 short, real drawbacks/limitations, grounded in the data (every product has trade-offs)"],
      "verdict": "one punchy sentence — the bottom line for this product"
    }
    // ... one object per product, ORDERED by your ranking (best first for comparison)
  ],
  "winner_blurb": ${mode === 'comparison' ? '"one sentence on WHY the #1 pick wins — for the quick-verdict box at the top"' : 'null'},
  "recommended_index": <0-based index of the ONE product you'd tell a reader to buy first — your top overall pick.${mode === 'comparison' ? ' Usually the same as winner_index.' : ' Choose the best all-round option even though this is a use-case guide.'} A prominent "Check price" button linking to THIS product is rendered right after the conclusion>,
  "conclusion_html": "1 short closing paragraph as <p> blocks. Name your top pick (the recommended_index product) and tell the reader to check its current price/availability using the button below.",
  "feature_table": {
    "features": ["5-8 short feature/capability labels relevant to THIS product category that differentiate the products, e.g. 'Cordless', 'HEPA filter', 'Self-emptying', 'Pet-hair tool', 'App control', '2yr+ warranty'"],
    "rows": [ { "index": <0-based product index>, "values": ["yes" | "no" | "partial", ...] } ]
  },
  "faq": [ { "q": "question", "a": "2-4 sentence answer, answer-first" } ]  // 4-5 FAQs
}

For "feature_table": pick features that actually DIFFERENTIATE these products. For each product, mark "yes" ONLY if its data/transcript shows it has that feature, "no" if it clearly lacks it, "partial" if limited/uncertain. NEVER mark "yes" to fill the grid — be truthful. "values" MUST be in the SAME ORDER as "features", one entry per feature, and include one row per product.`

  let parsed: {
    title: string; meta_description: string; hero_prompt?: string; intro_html: string; winner_index: number | null
    winner_blurb?: string | null; recommended_index?: number | null
    products: Array<{ index: number; short_name?: string; heading: string; body_html: string; verdict: string; pros?: string[]; cons?: string[] }>
    conclusion_html: string; faq: Array<{ q: string; a: string }>
    feature_table?: { features: string[]; rows: Array<{ index: number; values: string[] }> }
  }
  try {
    const msg = await anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 8000,
      system: sys,
      messages: [{ role: 'user', content: userPrompt }],
    })
    recordUsage({ ...usageFromAnthropic(msg), userId: user.id, tier, feature: mode === 'comparison' ? 'comparison_post' : 'guide_post', model: 'claude-sonnet-4-6' })
    const raw = (msg.content[0] as { type: string; text: string }).text
    const j = raw.match(/\{[\s\S]*\}/)
    parsed = JSON.parse(j?.[0] ?? raw)
    // Strip any calendar year the model stamped on the title/meta — MVP titles
    // stay evergreen. Belt-and-suspenders with the NO YEARS rule in the prompt.
    parsed.title = stripYear(parsed.title)
    if (parsed.meta_description) parsed.meta_description = stripYear(parsed.meta_description)
  } catch (err) {
    console.error('[blog/comparison] writing', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: toUserMessage(err, 'Couldn’t write the comparison just now. Please try again in a moment.') }, { status: 502 })
  }

  // ── Assemble the WordPress (Gutenberg) HTML ─────────────────────────────────
  const wpService = createWordPressService(site.wordpress_url ?? '', site.wordpress_username ?? '', site.wordpress_app_password ?? '')
  const para = (html: string) => `<!-- wp:paragraph -->${html}<!-- /wp:paragraph -->`
  const scrub = (s: string) => scrubBanned(s || '')
  // Responsive YouTube embed block — shows the video thumbnail + plays inline.
  const ytEmbed = (videoId: string) => {
    const url = `https://www.youtube.com/watch?v=${videoId}`
    return `<!-- wp:embed {"url":"${url}","type":"video","providerNameSlug":"youtube","responsive":true,"className":"wp-embed-aspect-16-9 wp-has-aspect-ratio"} -->\n<figure class="wp-block-embed is-type-video is-provider-youtube wp-block-embed-youtube wp-embed-aspect-16-9 wp-has-aspect-ratio"><div class="wp-block-embed__wrapper">\n${url}\n</div></figure>\n<!-- /wp:embed -->\n`
  }

  let body = ''
  // Affiliate disclaimer banner
  body += `<!-- wp:group {"style":{"color":{"background":"#fffbe6"},"spacing":{"padding":{"top":"16px","bottom":"16px","left":"20px","right":"20px"}},"border":{"left":{"color":"#FFC200","width":"4px"}}},"layout":{"type":"constrained"}} -->\n<div class="wp-block-group has-background" style="border-left-color:#FFC200;border-left-width:4px;background-color:#fffbe6;padding:16px 20px"><!-- wp:paragraph {"style":{"typography":{"fontSize":"13px"}}} --><p style="font-size:13px">${scrub(shownDisclaimer)}</p><!-- /wp:paragraph --></div>\n<!-- /wp:group -->\n`
  body += `${scrub(parsed.intro_html)}\n` // intro — already <p> blocks

  // ── Quick-verdict winner box (comparison mode) ──────────────────────────────
  if (mode === 'comparison' && typeof parsed.winner_index === 'number') {
    const wItem = parsed.products.find(p => p.index === parsed.winner_index)
    const wProd = resolved[parsed.winner_index]
    if (wItem && wProd) {
      const wName = scrub(wItem.short_name || wProd.productName.split(',')[0] || wProd.productName)
      const wWhy = scrub(parsed.winner_blurb || wItem.verdict || '')
      const wBtn = wProd.affiliateUrl
        ? ` <a href="${wProd.affiliateUrl}" target="_blank" rel="nofollow sponsored noopener"><strong>${scrub(priceCta(wProd.store))} →</strong></a>`
        : ''
      body += `<!-- wp:group {"style":{"color":{"background":"#f0f7ff"},"spacing":{"padding":{"top":"16px","bottom":"16px","left":"20px","right":"20px"}},"border":{"left":{"color":"#7C3AED","width":"4px"}}},"layout":{"type":"constrained"}} -->\n<div class="wp-block-group has-background" style="border-left-color:#7C3AED;border-left-width:4px;background-color:#f0f7ff;padding:16px 20px"><!-- wp:paragraph --><p>🏆 <strong>Our #1 pick: ${wName}.</strong> ${wWhy}${wBtn}</p><!-- /wp:paragraph --></div>\n<!-- /wp:group -->\n`
    }
  }

  // Order products by Claude's ranking (it returns them ordered); guard indexes.
  for (const item of parsed.products) {
    const p = resolved[item.index]
    if (!p) continue
    body += `<!-- wp:heading --><h2>${scrub(item.heading)}</h2><!-- /wp:heading -->\n`
    // Embed the source review video — readers see the thumbnail + can watch it.
    body += ytEmbed(p.videoId)
    // Credit the original creator when this is a PUBLIC video (not the user's).
    if (!p.isOwn && p.sourceChannelName) {
      const credit = p.sourceChannelUrl
        ? `<a href="${p.sourceChannelUrl}" target="_blank" rel="noopener nofollow">${scrub(p.sourceChannelName)}</a>`
        : scrub(p.sourceChannelName)
      body += `<!-- wp:paragraph {"style":{"typography":{"fontSize":"13px"}}} --><p style="font-size:13px">📺 Video by ${credit}, featured here with an overview of what they cover.</p><!-- /wp:paragraph -->\n`
    }
    // Inline contextual affiliate link on the product's first mention (in
    // addition to the button below) so links appear naturally through the prose.
    const sectionBody = p.affiliateUrl
      ? linkifyFirstMention(scrub(item.body_html), scrub(item.short_name || p.productName.split(',')[0] || ''), p.affiliateUrl)
      : scrub(item.body_html)
    body += `${sectionBody}\n`
    // Pros / cons lists.
    const pros = (item.pros || []).filter(Boolean)
    const cons = (item.cons || []).filter(Boolean)
    if (pros.length || cons.length) {
      const li = (arr: string[]) => arr.map(x => `<li>${scrub(x)}</li>`).join('')
      const prosCol = pros.length ? `<!-- wp:column --><div class="wp-block-column"><!-- wp:paragraph --><p><strong>👍 Pros</strong></p><!-- /wp:paragraph --><!-- wp:list --><ul>${li(pros)}</ul><!-- /wp:list --></div><!-- /wp:column -->` : ''
      const consCol = cons.length ? `<!-- wp:column --><div class="wp-block-column"><!-- wp:paragraph --><p><strong>👎 Cons</strong></p><!-- /wp:paragraph --><!-- wp:list --><ul>${li(cons)}</ul><!-- /wp:list --></div><!-- /wp:column -->` : ''
      body += `<!-- wp:columns --><div class="wp-block-columns">${prosCol}${consCol}</div><!-- /wp:columns -->\n`
    }
    if (item.verdict) {
      body += `<!-- wp:paragraph {"style":{"typography":{"fontStyle":"italic"}}} --><p><em>👉 ${scrub(item.verdict)}</em></p><!-- /wp:paragraph -->\n`
    }
    // Buy now, and read the whole thing. Two buttons because they answer two
    // different readers: one is decided, one still has a question, and offering
    // only the first loses the second.
    const ownReviewUrl = reviewUrlByVideo.get(p.videoId)
    if (p.affiliateUrl || ownReviewUrl) {
      const btnName = scrub(item.short_name || p.productName.split(',')[0] || p.productName).slice(0, 40)
      const buyBtn = p.affiliateUrl
        ? `<!-- wp:button {"backgroundColor":"vivid-amber"} --><div class="wp-block-button"><a class="wp-block-button__link wp-element-button" href="${p.affiliateUrl}" target="_blank" rel="nofollow sponsored noopener">${p.store ? `See ${btnName} on ${scrub(p.store)} →` : `Check price → ${btnName}`}</a></div><!-- /wp:button -->`
        : ''
      const readBtn = ownReviewUrl
        ? `<!-- wp:button {"className":"is-style-outline"} --><div class="wp-block-button is-style-outline"><a class="wp-block-button__link wp-element-button" href="${ownReviewUrl}">Read the full review →</a></div><!-- /wp:button -->`
        : ''
      body += `<!-- wp:buttons --><div class="wp-block-buttons">${buyBtn}${readBtn}</div><!-- /wp:buttons -->\n`
    }
  }

  // ── Feature comparison chart (checkmarks) ───────────────────────────────────
  const ft = parsed.feature_table
  if (ft && Array.isArray(ft.features) && ft.features.length && Array.isArray(ft.rows) && ft.rows.length) {
    const mark = (v: string) => v === 'yes' ? '✅' : v === 'partial' ? '➖' : '❌'
    // Rows in the ranked product order, products down the side, features across.
    const orderedRows = parsed.products
      .map(pr => ft.rows.find(r => r.index === pr.index))
      .filter((r): r is { index: number; values: string[] } => !!r)
    // Short, affiliate-linked product label for the first column.
    const shortNameFor = (i: number) =>
      scrub(parsed.products.find(p => p.index === i)?.short_name || resolved[i]?.productName?.split(',')[0]?.slice(0, 40) || `Product ${i + 1}`)
    const headCells = `<th>Product</th>${ft.features.map(f => `<th>${scrub(f)}</th>`).join('')}`
    const bodyRows = orderedRows.map(r => {
      const label = shortNameFor(r.index)
      const aff = resolved[r.index]?.affiliateUrl
      const nameCell = aff
        ? `<a href="${aff}" target="_blank" rel="nofollow sponsored noopener"><strong>${label}</strong></a>`
        : `<strong>${label}</strong>`
      const cells = ft.features.map((_, ci) => `<td style="text-align:center">${mark(r.values?.[ci] || 'no')}</td>`).join('')
      return `<tr><td>${nameCell}</td>${cells}</tr>`
    }).join('')
    body += `<!-- wp:heading --><h2>Feature comparison at a glance</h2><!-- /wp:heading -->\n`
    body += `<!-- wp:table {"className":"is-style-stripes"} --><figure class="wp-block-table is-style-stripes" style="overflow-x:auto"><table style="min-width:560px"><thead><tr>${headCells}</tr></thead><tbody>${bodyRows}</tbody></table><figcaption class="wp-element-caption">✅ yes · ➖ limited · ❌ no</figcaption></figure><!-- /wp:table -->\n`
  }

  // Conclusion
  body += `<!-- wp:heading --><h2>The bottom line</h2><!-- /wp:heading -->\n${scrub(parsed.conclusion_html)}\n`

  // Closing CTA button → the single recommended product. The conclusion ends
  // with "…using the button below", so ALWAYS render a prominent button here.
  // Pick order: the model's recommended_index → the comparison winner → the
  // first product that actually has a (cloaked) link.
  const hasLink = (i: number | null | undefined): i is number =>
    typeof i === 'number' && !!resolved[i]?.affiliateUrl
  const recIdx: number | null =
    hasLink(parsed.recommended_index) ? parsed.recommended_index
      : (mode === 'comparison' && hasLink(parsed.winner_index)) ? parsed.winner_index
      : (parsed.products.find(p => hasLink(p.index))?.index ?? null)
  const recProduct = recIdx !== null ? resolved[recIdx] : undefined
  if (recProduct?.affiliateUrl) {
    const recItem = parsed.products.find(p => p.index === recIdx)
    const recName = scrub(recItem?.short_name || recProduct.productName.split(',')[0] || recProduct.productName).slice(0, 48)
    body += `<!-- wp:buttons {"layout":{"type":"flex","justifyContent":"center"}} -->\n<div class="wp-block-buttons" style="justify-content:center"><!-- wp:button {"backgroundColor":"vivid-amber","style":{"typography":{"fontSize":"18px"},"spacing":{"padding":{"top":"14px","bottom":"14px","left":"32px","right":"32px"}}}} --><div class="wp-block-button"><a class="wp-block-button__link wp-element-button" href="${recProduct.affiliateUrl}" target="_blank" rel="nofollow sponsored noopener">👉 Check today's price for ${recName}${recProduct.store ? ` on ${scrub(recProduct.store)}` : ''}</a></div><!-- /wp:button --></div>\n<!-- /wp:buttons -->\n`
  }

  // FAQ
  if (Array.isArray(parsed.faq) && parsed.faq.length) {
    body += `<!-- wp:heading --><h2>Frequently Asked Questions</h2><!-- /wp:heading -->\n`
    for (const f of parsed.faq) {
      body += `<!-- wp:heading {"level":3} --><h3>${scrub(f.q)}</h3><!-- /wp:heading -->\n${para(scrub(f.a))}\n`
    }
  }

  const title = scrub(parsed.title) || (mode === 'comparison' ? 'Product Comparison' : 'Buying Guide')
  // On rebuild keep the EXISTING slug so the post's URL never changes.
  const slug = rebuildSlug || slugify(title)

  // ── Hero / featured image ───────────────────────────────────────────────────
  // User-uploaded design wins; otherwise generate a category-themed AI hero
  // (text-free, no brands). Upload to WP and set as featured_media. Best-effort
  // — a failed hero must not block publishing.
  let featuredMedia: number | undefined
  try {
    let heroSrc: string | null = null
    if (heroImageDataUrl && /^data:image\//.test(heroImageDataUrl)) {
      heroSrc = heroImageDataUrl
    } else if (process.env.FAL_KEY) {
      fal.config({ credentials: process.env.FAL_KEY })

      // COMPARISON → a "product VS product" hero built from the REAL product
      // images (up to 4), so the reader sees the actual line-up head-to-head,
      // like a YouTube comparison thumbnail. Only when we resolved ≥2 clean
      // product shots; otherwise fall through to the category editorial hero.
      if (mode === 'comparison') {
        const shots = resolved.map(r => r.imageUrl).filter((u): u is string => !!u).slice(0, 4)
        if (shots.length >= 2) {
          const refs = (await Promise.all(shots.map(u => rehostToFal(u).catch(() => null)))).filter((u): u is string => !!u)
          if (refs.length >= 2) {
            const n = refs.length
            const layout = n === 2 ? 'side by side — one on the left, one on the right'
              : n === 3 ? 'three across in a single row, evenly spaced'
              : 'in a balanced 2x2 grid'
            const vsPrompt = `A bold, eye-catching "VERSUS" comparison HERO image for a product comparison. Show ALL ${n} products from the reference images ${layout}, each rendered large, crisp and TRUE TO ITS REFERENCE (exact shape, colour, materials and proportions). Place a bold stylised "VS" graphic between them. Energetic studio comparison background with dynamic light streaks, depth and premium contrast, modern and clean. Photorealistic product photography, dramatic lighting, landscape 16:9.
CRITICAL RULES:
- Reproduce each product EXACTLY as in its reference image. Do NOT swap, merge, redesign or invent products, and do NOT add any brand names, logos, labels, buttons or made-up text onto the products.
- The ONLY text allowed anywhere in the whole image is the single word "VS". Nothing else.
- Absolutely NO years, NO dates, NO numbers, NO percentages, NO captions, NO titles, NO watermarks, NO price tags, NO badges.`
            // PRIMARY: gpt-image ($0.06). Nano Banana Pro ($0.13) stays as the
            // fallback only, matching the deals / articles / thumbnail paths — so
            // the common case costs ~half without losing the multi-reference hero.
            let composed = await composeWithGptImage({ prompt: vsPrompt, referenceImageUrls: refs, aspectRatio: '16:9', numImages: 1 })
            let heroModel = GPT_IMAGE_COMPOSE_COST_MODEL
            if (!composed[0]) {
              composed = await composeWithNanoBanana({ prompt: vsPrompt, referenceImageUrls: refs, aspectRatio: '16:9', numImages: 1 })
              heroModel = NANO_BANANA_COST_MODEL
            }
            heroSrc = composed[0] || null
            if (heroSrc) recordUsage({ userId: user.id, tier, feature: 'comparison_hero_image', model: heroModel, images: 1 })
          }
        }
      }

      // Fallback (buying guides, or a comparison with <2 product shots / a failed
      // compose): the category-themed editorial hero. Text-free, no brands.
      if (!heroSrc) {
        const heroPrompt = `${parsed.hero_prompt || `An editorial hero photo representing ${title}`}. Bright, aspirational, magazine-style editorial photography, clean composition, premium lighting, high quality, photorealistic. ${NO_BRAND_IMAGE_CLAUSE} No text, no words, no letters, no numbers, no years, no logos anywhere.`
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const r = await fal.subscribe('fal-ai/flux-pro/v1.1' as any, {
          // A deadline: with none, a stuck image held the whole request to its
          // limit and the post never published (overnight audit).
          abortSignal: AbortSignal.timeout(90_000),
          input: { prompt: heroPrompt, image_size: 'landscape_16_9', num_inference_steps: 28, guidance_scale: 3.5, num_images: 1, output_format: 'jpeg', safety_tolerance: '2' },
          pollInterval: 3000,
        })
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        heroSrc = ((r.data as any)?.images as Array<{ url: string }> | undefined)?.[0]?.url ?? null
        if (heroSrc) recordUsage({ userId: user.id, tier, feature: 'comparison_hero_image', model: 'fal-flux-pro-v1.1', images: 1 })
      }
    }
    if (heroSrc) {
      const media = await wpService.uploadImageFromUrl(heroSrc, `${slug}-hero.jpg`)
      if (media?.id) featuredMedia = media.id
    }
  } catch { /* fall through to the thumbnail fallback below */ }

  // Guaranteed-hero fallback: AI generation is the slow, flaky step (timeout /
  // transient fal error / missing FAL_KEY) and a guide MUST NOT publish with an
  // empty featured image. When we still have no hero, use the first product's
  // YouTube thumbnail (always public + fast; the WP upload path is the same one
  // reviews use successfully). maxres first, hqdefault as a guaranteed backup.
  if (!featuredMedia) {
    const fallbackVideoId = resolved[0]?.videoId
    if (fallbackVideoId) {
      for (const q of ['maxresdefault', 'hqdefault'] as const) {
        try {
          const media = await wpService.uploadImageFromUrl(`https://i.ytimg.com/vi/${fallbackVideoId}/${q}.jpg`, `${slug}-hero.jpg`)
          if (media?.id) { featuredMedia = media.id; break }
        } catch { /* try the next quality, then publish without a hero */ }
      }
    }
  }

  // ── JSON-LD: BlogPosting + ItemList (ranked products) + FAQPage ─────────────
  // Rendered in <head> by the MVP plugin via the mvp_jsonld post meta.
  const siteBase = (site.wordpress_url || '').replace(/\/$/, '')
  const postUrl = `${siteBase}/${slug}/`
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const graph: any[] = [
    {
      '@type': 'BlogPosting',
      headline: title,
      description: scrub(parsed.meta_description),
      datePublished: new Date().toISOString(),
      mainEntityOfPage: postUrl,
      author: { '@type': 'Person', name: (brand?.author_name as string) || (brand?.name as string) || 'Editor' },
    },
    {
      '@type': 'ItemList',
      itemListOrder: 'https://schema.org/ItemListOrderDescending',
      itemListElement: parsed.products.map((it, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: scrub(it.short_name || resolved[it.index]?.productName || `Product ${i + 1}`),
        ...(resolved[it.index]?.affiliateUrl ? { url: resolved[it.index]!.affiliateUrl } : {}),
      })),
    },
  ]
  if (Array.isArray(parsed.faq) && parsed.faq.length) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: parsed.faq.map(f => ({ '@type': 'Question', name: scrub(f.q), acceptedAnswer: { '@type': 'Answer', text: scrub(f.a) } })),
    })
  }
  const jsonld = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph })

  // Dedicated category per format: comparisons → "We Compare", guides →
  // "Shopping Guide". Find-or-create; non-fatal if it fails.
  let categoryIds: number[] = []
  try {
    const catId = await wpService.createCategory(mode === 'comparison' ? 'We Compare' : 'Shopping Guide')
    if (catId) categoryIds = [catId]
  } catch { /* publish uncategorized rather than fail */ }

  // HOW IT WAS MADE, said on the post: from the creator's own videos, some of
  // them, or research and other creators' public videos (lib/post-provenance).
  body = withProvenanceNote(stripHashtagBlock(body), null, null,
    comparisonProvenanceText(resolved.filter((p) => p.isOwn).length, resolved.length, (brand?.author_name as string) || null))

  let wpPost
  try {
    if (rebuildWpPostId) {
      // Rebuild: UPDATE the existing post in place (same id + slug + URL). Keep
      // the slug stable; refresh title/content/excerpt/hero/meta.
      wpPost = await wpService.updatePost(rebuildWpPostId, {
        title,
        content: body,
        excerpt: scrub(parsed.meta_description),
        ...(featuredMedia ? { featured_media: featuredMedia } : {}),
        meta: { mvp_meta_description: scrub(parsed.meta_description), mvp_jsonld: jsonld },
      })
    } else {
      wpPost = await wpService.createPost({
        title,
        content: body,
        excerpt: scrub(parsed.meta_description),
        slug,
        status: 'publish',
        ...(categoryIds.length ? { categories: categoryIds } : {}),
        ...(featuredMedia ? { featured_media: featuredMedia } : {}),
        meta: { mvp_meta_description: scrub(parsed.meta_description), mvp_jsonld: jsonld },
      })
    }
  } catch (err) {
    console.error('[blog/comparison] wp publish', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: toUserMessage(err, 'Couldn’t publish to WordPress just now. Please check your site connection and try again.') }, { status: 502 })
  }

  // Fire IndexNow (Bing / Copilot / Yandex) — best-effort, non-blocking.
  void pingIndexNowForUrl(supabase, ownerId, wpPost.link, siteId).catch(() => {})

  // ── Save the blog_posts row FIRST — right after publish, BEFORE the ────────
  //    post-publish fact-check pass.
  //
  // Why the order matters: a multi-product guide runs the resolver N times +
  // the writer + a hero image, so a 7-product guide can burn most of the 300s
  // function budget BEFORE we even get here. The old order published to WP and
  // THEN (after an ~18K-char factCheckAndGuard Haiku call + a possible second
  // WP write) inserted the row last — so if the function was killed anywhere in
  // that window, the post went live on WordPress but never got a local row.
  // Result: an orphaned guide (no Library entry, no dedup key, no Rebuild),
  // exactly the "published fine but missing from the app" symptom. Saving here
  // guarantees the row exists the instant the post is live; the fact-check
  // below then patches BOTH WordPress and this row in place if it changes text.
  //
  // video_id is a uuid FK to youtube_videos — a multi-video guide/comparison
  // has no single canonical video, so it's NULL (like campaign posts; migration
  // 024 made it nullable). The real line-up lives in affiliate_keywords (the
  // sorted source video-id set — the dedup key).
  let savedRowId: string | null = rebuildRowId
  if (rebuildRowId) {
    // Rebuild: UPDATE the existing row in place (don't insert a duplicate).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (supabase as any).from('blog_posts').update({
      title,
      content: body,
      excerpt: scrub(parsed.meta_description),
      affiliate_keywords: videoIdSig,
      ai_model: 'claude-sonnet-4-6',
      generation_prompt_version: 'comparison-v2',
      published_at: new Date().toISOString(),
    }).eq('id', rebuildRowId).eq('user_id', ownerId)
  } else {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: savedRow } = await (supabase as any).from('blog_posts').insert({
      user_id: ownerId,
      video_id: null,
      title,
      slug,
      content: body,
      excerpt: scrub(parsed.meta_description),
      status: 'published',
      post_type: mode,
      wordpress_post_id: wpPost.id,
      wordpress_url: wpPost.link,
      // The sorted source video-id set — the dedup key (see the duplicate guard
      // above). Reuses affiliate_keywords (migration-free; never read for
      // guide/comparison rows elsewhere).
      affiliate_keywords: videoIdSig,
      // Tag with site (skip legacy sentinel — that means no wordpress_sites
      // row exists yet, can't FK-write to a uuid column).
      ...(site.site_id !== 'legacy' ? { wordpress_site_id: site.site_id } : {}),
      ai_model: 'claude-sonnet-4-6',
      generation_prompt_version: 'comparison-v2',
      published_at: new Date().toISOString(),
    }).select('id').maybeSingle()
    savedRowId = (savedRow?.id as string) || null
  }

  // ── Hallucination guard pass (parity with blog/generate, 2026-06-09) ───────
  // Multi-product comparison posts have the SAME hallucination risk as a
  // single-product review — the writer can invent specs, accessory lists, or
  // "multi-function" claims for any of the N products. factCheckAndGuard runs
  // both layers in ONE Haiku call (cost #2, 2026-06-14): the broad pass
  // (identity + price + spec lies) AND the narrow cite-or-omit classes (numeric
  // specs, model numbers, materials, certs, accessory lists, 2-in-1 identity
  // claims).
  //
  // Source budget concatenates all transcripts + descriptions across the
  // products. Same per-source slicing as the helpers expect (transcript +
  // productResearch are passed as concatenated strings). Best-effort: any
  // failure leaves the original body (already live + saved). Both helpers have
  // internal length + affiliate-link safety guards.
  try {
    const claudeSvc = createClaudeService()
    // Concatenate per-product transcripts with a separator so the model can
    // tell them apart. Same for productResearch (descriptions + bullets).
    const combinedTranscript = resolved
      .map(p => `── ${p.productName} ──\n${(p.transcript || '').slice(0, 4500)}`)
      .join('\n\n')
      .slice(0, 18000)
    const combinedResearch = resolved
      .map(p => `── ${p.productName} ──\nDescription: ${(p.description || '').slice(0, 600)}\nBullets:\n${(p.bullets || []).slice(0, 10).join('\n')}`)
      .join('\n\n')
      .slice(0, 2500)

    let bodyAfterChecks = body
    try {
      const checked = await claudeSvc.factCheckAndGuard(body, combinedTranscript, combinedResearch, { userId: user.id, tier })
      if (checked && checked !== body) bodyAfterChecks = scrub(checked)
    } catch { /* non-fatal */ }

    // Only push the corrected text back if something actually changed — patch
    // BOTH the live WP post and the row we already saved above (so the Library
    // copy stays in sync). Avoids an unnecessary write on the common clean pass.
    if (bodyAfterChecks !== body) {
      try { await wpService.updatePost(wpPost.id, { content: bodyAfterChecks }) } catch { /* keep prior text */ }
      if (savedRowId) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        try { await (supabase as any).from('blog_posts').update({ content: bodyAfterChecks }).eq('id', savedRowId).eq('user_id', ownerId) } catch { /* keep prior text */ }
      }
    }
  } catch { /* non-fatal — published post + saved row stand */ }

  return NextResponse.json({
    ok: true,
    url: wpPost.link,
    title,
    productCount: resolved.length,
    mode,
  })
}
