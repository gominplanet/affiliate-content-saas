/**
 * POST /api/levanta/generate — turn ONE Levanta product (an Amazon ASIN) into a
 * published WordPress post. Admin-only (Labs). Mirrors the Brand Boost pipeline:
 *   1. mint a commissionable Levanta tracking link for the ASIN (POST /links),
 *   2. enrich the ASIN via the existing Amazon scraper (title/bullets/desc/imgs),
 *   3. light 2-search research brief (scrape-only fallback),
 *   4. campaign writer (Opus, informational) → scrub → WordPress publish,
 *   5. vision-picked hero + CTA image, inline affiliate links.
 * Geniuslink cloaks the Levanta link when the user has creds.
 *
 * Body: { product: { asin, title?, image?, price?, category?, brandName?, marketplace? }, draft?: boolean }
 */
import { scheduledCaptions } from '@/lib/hashtag-data'
import { postTags } from '@/lib/post-tags'
import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { getWordPressCredentials } from '@/lib/wordpress-sites'
import { fetchWpProxySecret } from '@/lib/wp-proxy'
import { createWordPressService } from '@/services/wordpress'
import { createClaudeService, type BrandProfile } from '@/services/claude'
import { createGeniuslinkService } from '@/services/geniuslink'
import { getLinkStyle } from '@/lib/link-cloak'
import { geniuslinkCreds } from '@/lib/link-style'
import { shortenBitly } from '@/lib/bitly'
import { createLevantaLink } from '@/services/levanta'
import { getExternalKey } from '@/lib/external-keys'
import { fetchProductFacts, isValidAsin, type AmazonProduct } from '@/services/amazon'
import { researchProduct } from '@/services/research'
import { rebuildCtaCard } from '@/lib/cta-thumb'
import { injectInlineAffiliateLinks } from '@/lib/inline-affiliate'
import { buildCampaignHero } from '@/lib/hero-image'
import { pickProductReferenceImage } from '@/lib/product-image'
import { scrubBanned, scrubTitle } from '@/lib/scrub'
import { spendGate } from '@/lib/ai-spend'
import { partnerPostLimit, recordPartnerPost } from '@/lib/partner-post-limit'
import { partnerKey, partnerMeta, partnerAlreadyMade } from '@/lib/partner-made-before'
import { type Tier, normalizeTier, tierAllowsSocial } from '@/lib/tier'
import { getConnectedPlatforms } from '@/lib/channel-health'
import { DEFAULT_SOCIAL_OFFSETS_MIN, type SchedulableSocial } from '@/lib/schedule-types'
import { freeTierGenerationBlock } from '@/lib/free-tier-gate'
import { writeContentSchema } from '@/lib/content-schema'

const AUTOPILOT_SOCIALS: SchedulableSocial[] = ['facebook', 'threads', 'twitter', 'linkedin', 'bluesky', 'telegram', 'pinterest']

export const dynamic = 'force-dynamic'
export const maxDuration = 300

interface LevantaProductInput {
  asin?: string
  title?: string
  image?: string | null
  price?: number | string | null
  category?: string | null
  brandName?: string | null
  marketplace?: string
}

function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 70)
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 })

    const { data: intRow } = await supabase
      .from('integrations')
      .select('tier,geniuslink_api_key,geniuslink_api_secret')
      .eq('user_id', user.id)
      .maybeSingle()
    const tier = (intRow?.tier as Tier) ?? 'trial'
    // The Levanta FINDER is open to every tier, but turning a find into a
    // published post is content generation — so it follows the same rule as all
    // content: paid tiers pass; Free Trial must have WordPress + YouTube connected
    // first. (WordPress is also re-checked below, since publishing needs it.)
    const contentBlock = await freeTierGenerationBlock(supabase, user.id, tier)
    if (contentBlock) {
      return NextResponse.json({ ok: false, error: contentBlock }, { status: 403 })
    }

    // Monthly AI-spend circuit breaker.
    const gate = await spendGate(user.id, tier)
    if (gate) return gate
    // One LTK, Levanta, Walmart or Wayward post a day (lib/partner-post-limit).
    const daily = await partnerPostLimit(user.id, tier)
    if (daily) return daily

    const token = await getExternalKey(supabase, user.id, 'levanta')
    if (!token) {
      return NextResponse.json({ ok: false, error: 'Connect your Levanta API key in External Integrations.' }, { status: 400 })
    }

    const body = await request.json() as {
      product?: LevantaProductInput
      draft?: boolean
      again?: boolean
      options?: { format?: 'review' | 'guide' | 'listicle'; length?: 'standard' | 'deep'; heroStyle?: 'scene' | 'photo'; socials?: string[] }
    }
    const opts = body.options || {}
    const p = body.product || {}
    const asin = (p.asin || '').trim()
    if (!asin || !isValidAsin(asin)) {
      return NextResponse.json({ ok: false, error: 'A valid Amazon ASIN is required.' }, { status: 400 })
    }
    const madeKey = partnerKey('levanta', asin)
    const made = await partnerAlreadyMade(supabase, user.id, madeKey, body.again)
    if (made) return made
    const marketplace = p.marketplace || 'amazon.com'

    // ── WordPress creds (decrypted) + live proxy secret ──────────────────────
    const wpCreds = await getWordPressCredentials(supabase, user.id)
    if (!wpCreds?.wordpress_url || !wpCreds?.wordpress_username || !wpCreds?.wordpress_app_password) {
      return NextResponse.json({ ok: false, error: 'Connect a WordPress site first (Set up → WordPress).' }, { status: 400 })
    }
    let proxyToken = wpCreds.wordpress_api_token || undefined
    try {
      const liveSecret = await fetchWpProxySecret({
        siteUrl: wpCreds.wordpress_url, username: wpCreds.wordpress_username, appPassword: wpCreds.wordpress_app_password,
      })
      if (liveSecret) proxyToken = liveSecret
    } catch { /* non-fatal */ }
    const wpService = createWordPressService(
      wpCreds.wordpress_url, wpCreds.wordpress_username, wpCreds.wordpress_app_password, proxyToken,
    )

    // ── Brand profile (writer voice) ─────────────────────────────────────────
    const { data: brandRow } = await supabase
      .from('brand_profiles').select('*').eq('user_id', user.id).maybeSingle()
    if (!brandRow) {
      return NextResponse.json({ ok: false, error: 'Set up your Brand Profile first (Set up → Brand Profile).' }, { status: 400 })
    }
    const brand = brandRow as unknown as BrandProfile

    // ── Enrich the ASIN via the existing Amazon scraper ──────────────────────
    let amz: AmazonProduct | null = null
    try { amz = await fetchProductFacts(asin) } catch { amz = null }
    const effTitle = amz?.title || p.title || asin
    const effDescription = amz?.description || ''
    const effBullets = amz?.bullets ?? []
    const effRating = amz?.rating || null
    const priceDisplay = amz?.price || (p.price != null && p.price !== '' ? `$${String(p.price).replace(/^\$/, '')}` : null)

    // ── Levanta tracking link → Geniuslink cloak (optional) ──────────────────
    let affiliateUrl = ''
    let linkSource: 'levanta' | 'bare_url' = 'bare_url'
    try {
      const { url } = await createLevantaLink(token, { asin, marketplace, subid1: 'mvp' })
      if (url) { affiliateUrl = url; linkSource = 'levanta' }
    } catch { /* fall back to the bare Amazon URL below (un-monetized — flagged) */ }
    if (!affiliateUrl) affiliateUrl = `https://www.${marketplace}/dp/${asin}`
    // Cloak per the creator's ONE chosen Link style. Geniuslink → wrap; Bitly →
    // shorten; Direct → keep the Levanta link. Passport is skipped: it would drop
    // Levanta's own attribution that is the point of this link.
    const lvStyle = await getLinkStyle(supabase, user.id)
    let cloaked = false
    const lvCreds = geniuslinkCreds(lvStyle, intRow)
    if (lvStyle.style === 'geniuslink' && lvCreds) {
      try {
        const genius = createGeniuslinkService(lvCreds.key, lvCreds.secret)
        const { url } = await genius.createLinkWithCode(affiliateUrl, effTitle.slice(0, 80))
        if (url) { affiliateUrl = url; cloaked = true }
      } catch { /* non-fatal — fall back to the Levanta link */ }
    } else if (lvStyle.style === 'bitly' && lvStyle.bitlyToken) {
      try {
        const short = await shortenBitly(lvStyle.bitlyToken, affiliateUrl)
        if (short) { affiliateUrl = short; cloaked = true }
      } catch { /* non-fatal — keep the Levanta link */ }
    }

    // ── Research brief: light 2-search pass, scrape-only fallback ────────────
    let researchBrief = [
      `Product: ${effTitle}`,
      p.brandName ? `Brand: ${p.brandName}` : '',
      p.category ? `Category: ${p.category}` : '',
      priceDisplay ? `Price: ${priceDisplay}` : '',
      effDescription ? `Manufacturer description: ${effDescription.slice(0, 1800)}` : '',
      `Sold on Amazon. Write for a shopper deciding whether this is the right pick: who it suits, what it solves, common buyer questions, and the real trade-offs before buying.`,
    ].filter(Boolean).join('\n')
    try {
      const researchInput: AmazonProduct = amz || {
        asin, title: effTitle, bullets: [], description: '', price: priceDisplay, rating: null,
        imageUrl: p.image || null, images: p.image ? [p.image] : [], priceWas: null, priceSale: null,
        dealBadge: null, dealEndsAt: null, discountPct: null,
      }
      const research = await researchProduct(researchInput, { userId: user.id, tier }, { maxSearches: 2, timeoutMs: 120_000 })
      if (research?.brief) researchBrief = research.brief
    } catch { /* keep the scrape-only brief */ }

    // Post-options: fold the creator's Format + Length choices into the brief so
    // the writer honors them (appended AFTER the research pass so they survive).
    const styleHints: string[] = []
    if (opts.format === 'guide') styleHints.push('Write this as a BUYING GUIDE: what to look for in this kind of product, the features that matter most, and how this pick measures up on each.')
    else if (opts.format === 'listicle') styleHints.push('Write this in a SCANNABLE LISTICLE style: short punchy sections under clear subheadings, each highlighting a standout feature and who it suits.')
    if (opts.length === 'deep') styleHints.push('Go IN-DEPTH: cover more buyer questions and trade-offs in more detail — a longer, more thorough post than usual.')
    if (styleHints.length) researchBrief += `\n\nStyle instructions (follow these): ${styleHints.join(' ')}`

    // ── Generate (reuses the campaign writer — informational, no fake testing) ─
    const claude = createClaudeService()
    const generated = await claude.generateCampaignBlogPost(
      brand,
      {
        product: { asin, title: effTitle, bullets: effBullets, description: effDescription, price: priceDisplay, rating: effRating },
        researchBrief,
        affiliateUrl,
        retailer: { isAmazon: true, label: 'Amazon' },
      },
      { userId: user.id, tier },
    )

    const title = scrubTitle(generated.title)
    const excerpt = scrubBanned(generated.excerpt)
    let content = scrubBanned(generated.content)
    const slug = generated.slug || slugify(title)
    // A Levanta product sells on Amazon: its links carry MVP's mark for the
    // "(Amazon affiliate link)" note, short links included.
    content = injectInlineAffiliateLinks(content, effTitle, affiliateUrl, { max: 3, amazon: true })

    // ── Publish to WordPress ─────────────────────────────────────────────────
    let tagIds: number[] = []
    try { tagIds = await wpService.resolveTagIds(postTags({ tags: generated.tags, title: generated.title, content: generated.content, keyword: (generated as { seoKeyword?: string }).seoKeyword, max: 10 })) } catch { /* non-fatal */ }
    let categoryIds: number[] = []
    if (generated.category) {
      try { categoryIds = [await wpService.createCategory(generated.category)] } catch { /* non-fatal */ }
    }
    const status: 'publish' | 'draft' = body.draft ? 'draft' : 'publish'
    let wpPost
    try {
      wpPost = await wpService.createPost({
        title, slug, content, excerpt, status,
        tags: tagIds, categories: categoryIds, comment_status: 'closed', ping_status: 'closed',
      })
    } catch (err) {
      return NextResponse.json({ ok: false, error: `WordPress publish failed: ${err instanceof Error ? err.message : 'unknown'}` }, { status: 502 })
    }

    // ── Hero + CTA image (vision-picked clean shot → 16:9 hero, photo floor) ──
    const galleryImages = (amz?.images?.length ? amz.images : (p.image ? [p.image] : []))
      .filter((u): u is string => !!u && /^https?:\/\//i.test(u))
    let cleanProductImage: string | null = null
    try {
      cleanProductImage = (await pickProductReferenceImage(galleryImages, effTitle, { userId: user.id, tier })) || galleryImages[0] || null
    } catch { cleanProductImage = galleryImages[0] || null }

    let heroMediaId: number | null = null
    let heroUrl: string | null = null
    // Hero-style option: 'photo' skips the AI scene and uses the product's own
    // image directly (the photo floor below). Default 'scene' renders the styled hero.
    if (opts.heroStyle !== 'photo') {
      try {
        const hero = await buildCampaignHero({ heroPrompt: generated.imagePrompts?.hero, productImageUrl: cleanProductImage, productTitle: effTitle, ctx: { userId: user.id, tier } })
        if (hero) {
          const media = await wpService.uploadImageFromBase64(hero.b64, `${asin}-hero.jpg`, hero.mime)
          heroMediaId = media.id ?? null; heroUrl = media.source_url || null
        }
      } catch { /* fall through to the photo floor */ }
    }
    if (!heroUrl && cleanProductImage) {
      try {
        const media = await wpService.uploadImageFromUrl(cleanProductImage, `${asin}-product.jpg`)
        heroMediaId = media.id ?? null; heroUrl = media.source_url || null
      } catch { /* non-fatal */ }
    }

    const ctaImage = heroUrl || cleanProductImage || null
    let contentChanged = false
    // Rebuild the CTA card fully inline-styled (video-less posts drop the
    // stylesheet). Levanta is Amazon-sourced → yellow "Get the best price on
    // Amazon" button + image in the right column.
    const rebuilt = rebuildCtaCard(content, {
      productName: effTitle,
      url: affiliateUrl,
      retailerLabel: 'Amazon',
      imageUrl: ctaImage,
    })
    if (rebuilt !== content) { content = rebuilt; contentChanged = true }
    if (heroMediaId || contentChanged) {
      try {
        await wpService.updatePost(wpPost.id, {
          ...(heroMediaId ? { featured_media: heroMediaId } : {}),
          ...(contentChanged ? { content } : {}),
        })
      } catch { /* non-fatal */ }
    }

    // ── Persist a blog_posts row (Library + social fan-out) ──────────────────
    // slug is NOT NULL on blog_posts — omitting it made this INSERT fail
    // SILENTLY (supabase-js returns {error}, it doesn't throw, and the old
    // try/catch swallowed nothing useful). No row meant "Share with brand" and
    // every social action 404'd with "Post not found". Include slug + content +
    // excerpt (matching the comparison route) and surface any error.
    let blogPostId: string | null = null
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: bpRow, error: bpErr } = await (supabase as any).from('blog_posts').insert({
        user_id: user.id, title, slug, content, excerpt,
        status: status === 'draft' ? 'draft' : 'published',
        post_type: 'review', wordpress_url: wpPost.link, wordpress_post_id: wpPost.id,
        deal_meta: partnerMeta('levanta', madeKey),
        published_at: status === 'draft' ? null : new Date().toISOString(),
      }).select('id').single()
      if (bpErr) console.error('[levanta] blog_posts insert failed:', bpErr.message)
      blogPostId = (bpRow?.id as string) ?? null
    } catch (e) { console.error('[levanta] blog_posts insert threw:', e instanceof Error ? e.message : String(e)) }

    // ── Social push (options.socials) ─────────────────────────────────────────
    // When the creator picked channels AND the post published LIVE, schedule each
    // one a couple minutes out (the process-scheduled cron fires them). Same
    // tier + connected gating as auto-pilot, so only channels that can actually
    // publish get queued. Draft posts skip this — nothing to share until it's live.
    const chosenSocials = Array.isArray(opts.socials) ? opts.socials : []
    if (status !== 'draft' && blogPostId && chosenSocials.length) {
      try {
        const { data: integSoc } = await supabase.from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
        const socTier = normalizeTier((integSoc as { tier?: string } | null)?.tier)
        const connected = await getConnectedPlatforms(supabase, user.id)
        const caption = `${title}\n\n${wpPost.link}`.slice(0, 900)
        const now = Date.now()
        const chosen = chosenSocials
          .filter((p): p is SchedulableSocial => AUTOPILOT_SOCIALS.includes(p as SchedulableSocial))
          .filter(pl => tierAllowsSocial(socTier, pl) && connected.has(pl))
        // Each platform's hashtags picked by the engine (lib/hashtag-data).
        const captions = await scheduledCaptions(caption, { title, userId: user.id }, chosen)
        const rows = chosen
          .map(pl => ({
            user_id: user.id,
            blog_post_id: blogPostId,
            platform: pl,
            scheduled_at: new Date(now + Math.max(2, DEFAULT_SOCIAL_OFFSETS_MIN[pl] ?? 2) * 60_000).toISOString(),
            body_text: captions[pl] ?? caption,
            status: 'pending' as const,
            kind: 'social' as const,
            parent_id: null,
          }))
        if (rows.length) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          let { error: schErr } = await (supabase as any).from('scheduled_posts').insert(rows)
          if (schErr && /column .* does not exist|does not exist|unknown column/i.test(schErr.message || '')) {
            const legacy = rows.map(({ kind, parent_id, ...r }) => r)
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            schErr = (await (supabase as any).from('scheduled_posts').insert(legacy)).error
          }
          if (schErr) console.warn('[levanta] social cascade insert failed:', schErr.message)
        }
      } catch (e) { console.warn('[levanta] social cascade skipped:', e instanceof Error ? e.message : String(e)) }
    }

    await writeContentSchema(supabase, wpService, {
      userId: user.id,
      siteUrl: wpCreds.wordpress_url,
      wpPostId: wpPost.id,
      pageUrl: wpPost.link,
      title,
      description: excerpt,
      html: content,
      imageUrl: heroUrl,
      pageType: 'BlogPosting',
      category: generated.category || null,
    })

    const editUrl = `${wpCreds.wordpress_url.replace(/\/+$/, '')}/wp-admin/post.php?post=${wpPost.id}&action=edit`
    recordPartnerPost(user.id, tier)
    return NextResponse.json({ ok: true, wordpressUrl: wpPost.link, editUrl, draft: status === 'draft', affiliateUrl, cloaked, linkSource, title })
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : 'Unexpected error' }, { status: 500 })
  }
}
