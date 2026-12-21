import { checkNewPicture } from '@/lib/post-logo-sweep'
import { postTags } from '@/lib/post-tags'
import { shortSlug } from '@/lib/short-slug'
import { ensureSponsoredRel, untaggedAffiliateLinks } from '@/lib/sponsored-rel'
import { videosNotPublic, notPublicMessage } from '@/lib/video-public'
import { uploadVideoThumbnail } from '@/lib/video-thumbnail-upload'
import { rebuildPostHero } from '@/lib/blog-hero'
import { NextResponse, after } from 'next/server'
import { getBrandPresetId } from '@/lib/brand-preset'
import { findAiTells, AI_TELL_HOLD_AT } from '@/lib/ai-tells'
import { stripHashtagBlock, withProvenanceNote, scrubDisclosureTestingClaims } from '@/lib/post-provenance'
import type { ExperienceSource } from '@/lib/experience-source'
import { clickableTitleRulesForBlog } from '@/lib/clickable-titles'
import { checkSamePost, slugOfUrl, titleFitsSlug } from '@/lib/post-site'
import { titleNamesProduct, plainProductTitle } from '@/lib/title-product'
import { fixBrandSpelling, fixBrandInSlug } from '@/lib/brand-spelling'
import { fetchKeepaIdentity } from '@/services/keepa'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { queueCascade, type CascadeResult } from '@/lib/schedule-cascade'
import { placeUserPhotos } from '@/lib/place-user-photos'
import type { SocialScheduleEntry } from '@/lib/schedule-types'
import { fetchKeepaBasicsCached } from '@/lib/keepa-cache'
import type { KeepaFacts } from '@/lib/product-signals-brief'
import { getAuthAndOwner } from '@/lib/agency-auth'
import { getAccountHeadlineStyle } from '@/lib/thumbnail-style'
import { maybeCreateBlogShortlink, type BlogSocialLinkMode } from '@/lib/blog-share-url'
import { createClaudeService } from '@/services/claude'
import { createWordPressService } from '@/services/wordpress'
import { getValidYouTubeToken, createYouTubeOAuthService } from '@/services/youtube'
import { getChannelOAuthToken } from '@/lib/youtube-channels'
import { ingestConfigured, ingestAudio } from '@/lib/youtube-ingest'
import { transcriptionConfigured, transcribeToCues } from '@/lib/shorts-transcribe'
import { cuesToText } from '@/lib/shorts-transcript'
import { storagePathFromPublicUrl } from '@/lib/storage-url'
import { YoutubeTranscript } from 'youtube-transcript'
import { checkUsageLimit, checkGenerationLimit, TIERS, nextTierFor, allowedBlogImages, normalizeTier, type Tier } from '@/lib/tier'
import { checkUsageCap, PRIMARY_FEATURE } from '@/lib/usage-cap'
import { spendGate } from '@/lib/ai-spend'
import { saveJobCheckpoint, loadJobCheckpoint } from '@/lib/generation-jobs'
import { scrubBanned } from '@/lib/scrub'
import { scrubAiHtml } from '@/lib/html-scrub'
import { enforceSeoBasics } from '@/lib/seo-autofix'
import { scrubVoicePatterns } from '@/lib/blog-voice-scrub'
import { selfCheckBlogPost, selfCritiqueBlogPost } from '@/lib/blog-self-check'
import { discoverProductForVideo } from '@/lib/product-detect'
import { firstProductUrl, resolveFinalUrl, asinFromAmazonUrl, isAmazonNonProductUrl } from '@/lib/product-link'
import { leadingWalmartLink } from '@/lib/store-link'
import { createGeniuslinkService } from '@/services/geniuslink'
import { passportLinkForUser, passportLinkForDestination, isSafePassportDestination } from '@/lib/passport-links'
import { getLinkStyle, cloakFallbackNote, resolveLevantaLink } from '@/lib/link-cloak'
import { showcaseOverrideFor } from '@/lib/post-destination'
import { stripTitleYear } from '@/lib/title-year'
import { geniuslinkCreds, styleOfUrl } from '@/lib/link-style'
import { shortenBitly } from '@/lib/bitly'
import { resolveGeniuslinkGroupId, appendAmazonSubtag, groupNameForSiteUrl } from '@/lib/geniuslink-group'
import { extractAsin, fetchProductFacts } from '@/services/amazon'
import { deriveProductName } from '@/lib/product-name'
import { verifyProductMatch } from '@/lib/product-image'
import { researchProductFromUrl, researchProductByWebSearch } from '@/services/research'
import { resolveProductReference } from '@/lib/resolve-product-reference'
import { researchKeyword } from '@/lib/keyword-research'
import { earlierPostSource } from '@/lib/earlier-work'
import { getValidGscToken, querySearchAnalytics } from '@/lib/gsc'
import { maybeEvolveLearnProfile } from '@/lib/learn-evolve'
import { maybeDistillFeedback } from '@/lib/feedback-distill'
import { maybeLearnFromEdits } from '@/lib/edit-learning'
import { maybeUpdateVoiceFingerprint, maybeUpdateChannelVoiceFingerprints, resolveVoiceFingerprint } from '@/lib/voice-fingerprint'
import { gutenbergImageBlock, pickBodyImageOffsets, insertImagesAtOffsets } from '@/lib/blog-body-images'
import { composeWithGptImage, rehostToFal, GPT_IMAGE_COMPOSE_LOW_COST_MODEL } from '@/lib/thumbnail-generators'
import { fetchStoryboardFrames } from '@/lib/youtube-storyboards'
import { NO_BRAND_IMAGE_CLAUSE } from '@/lib/image-guard'
import { pickRelatedPosts, renderRelatedLinksBlock, insertRelatedLinks, type LinkCandidate } from '@/lib/internal-links'
import { injectPriceStrip } from '@/lib/price-strip'
import { enrichMultiProductLinks, multiProductFallbackNote } from '@/lib/multi-product'
import { storeOf } from '@/lib/store-name'
import { injectInlineAffiliateLinks } from '@/lib/inline-affiliate'
import { buildReviewSchemaGraph, parseRating, extractFaqFromHtml } from '@/lib/seo-schema'
import { scoreAio } from '@/lib/aio-score'
import { fal } from '@fal-ai/client'
import { recordUsage } from '@/lib/ai-usage'
import { pingIndexNowForUrl } from '@/lib/seo-on-publish'
import { SHOT_PERSPECTIVES, sectionHeadings, generateBodyImagePrompts } from '@/lib/blog-image-prompts'
import { getWordPressCredentials } from '@/lib/wordpress-sites'
import { toUserMessage } from '@/lib/friendly-error'
import { freeTierGenerationBlock } from '@/lib/free-tier-gate'
import { fetchWithTimeout } from '@/lib/fetch-timeout'
import { imagesStatusOf } from '@/lib/images-status'

/** Distinct camera perspectives cycled across a post's in-body images so
 *  no two shots look alike — each Kontext/flux call gets a different angle
 *  + framing even though the product reference is the same. */
// SHOT_PERSPECTIVES, sectionHeadings, generateBodyImagePrompts now live in
// lib/blog-image-prompts.ts (shared with the "Refresh images" route so the
// two image paths can't drift apart).

// firstProductUrl + resolveFinalUrl now live in lib/product-link.ts (shared
// with YouTube Co-Pilot) so the description→product-link resolution can't
// drift between the two pipelines. Imported at the top of this file.

/** Race a promise against a timeout, resolving to `fallback` if it doesn't
 *  settle in time. Used to keep best-effort enrichment (web research) from
 *  consuming the generation function's limited time budget. The underlying
 *  work keeps running but its result is ignored once we've moved on. */
function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise.catch(() => fallback),
    new Promise<T>(resolve => setTimeout(() => resolve(fallback), ms)),
  ])
}

/** Resolve a Geniuslink (or any short URL) to its TRUE product destination,
 *  unwrapping the affiliate redirectors Geniuslink routes through (Sovrn
 *  go.redirectingat.com, Skimlinks, VigLink) which carry the real target in
 *  a `url=`/`u=` query param. Used to VERIFY a freshly-created Geniuslink
 *  actually points where we intended before we publish it. */
async function resolveTrueDestination(url: string): Promise<string> {
  const final = await resolveFinalUrl(url)
  try {
    const u = new URL(final)
    if (/(?:go\.redirectingat\.com|go\.skimresources\.com|redirect\.viglink\.com)$/i.test(u.hostname)) {
      const inner = u.searchParams.get('url') || u.searchParams.get('u')
      if (inner) return decodeURIComponent(inner)
    }
  } catch { /* not parseable — fall through */ }
  return final
}

/** Does `resolved` point at the same product we `intended`? For Amazon we
 *  accept any Amazon locale (geni.us localizes amazon.com → amazon.co.uk
 *  etc.); for a direct store link we require the same registrable host. */
function pointsToIntendedProduct(intended: string, resolved: string, isAmazon: boolean): boolean {
  try {
    const host = (s: string) => new URL(s).hostname.replace(/^www\./i, '').toLowerCase()
    const ih = host(intended)
    const rh = host(resolved)
    if (isAmazon) return /(?:^|\.)amazon\.[a-z.]+$/.test(rh)
    // Walmart Creator's walmrt.us short links land on walmart.com.
    const walmart = (h: string) => /(?:^|\.)(?:walmart\.(?:com|ca)|walmrt\.us|wlmrt\.us)$/.test(h)
    if (walmart(ih) && walmart(rh)) return true
    return rh === ih || rh.endsWith('.' + ih) || ih.endsWith('.' + rh)
  } catch {
    return false
  }
}

/** Plain-text word count of Gutenberg block markup (strips wp comments,
 *  HTML tags, and collapses whitespace). Used to scale image count. */
function bodyWordCount(content: string): number {
  const text = content
    .replace(/<!--[\s\S]*?-->/g, ' ')   // wp block comments
    .replace(/<[^>]+>/g, ' ')           // html tags
    .replace(/&[a-z]+;/gi, ' ')         // entities
    .trim()
  if (!text) return 0
  return text.split(/\s+/).filter(Boolean).length
}


// Phase 1: Claude generation + WordPress text publish only.
// Images are generated separately via /api/blog/images.
//
// Opus 4.8 + the stacked quality passes now push generation to ~250-290s, which
// was brushing the old 300s cap and forcing near-every async job into a timeout
// + checkpoint-resume retry (see lib/generation-jobs.ts). 600s gives attempt #1
// the headroom to finish in one pass. NOTE: Vercel enforces the plan limit —
// without Fluid Compute enabled this is silently clamped back to 300 (so it's
// safe to ship ahead of that toggle; it simply has no effect until Fluid is on).
export const maxDuration = 600

/** Turn anything thrown into a human-readable string. Plain objects used
 *  to stringify as "[object Object]" via String(err), hiding the real
 *  cause (e.g. Fal / fetch rejections that aren't Error instances). */
function errToMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'string') return err
  if (err && typeof err === 'object') {
    const maybe = err as { message?: unknown; error?: unknown; detail?: unknown }
    if (typeof maybe.message === 'string') return maybe.message
    if (typeof maybe.error === 'string') return maybe.error
    if (typeof maybe.detail === 'string') return maybe.detail
    try { return JSON.stringify(err) } catch { /* fall through */ }
  }
  return 'Unknown server error'
}

export async function POST(request: Request) {
  try {
    return await handleGenerate(request)
  } catch (err: unknown) {
    console.error('[blog/generate]', errToMessage(err))
    return NextResponse.json({ error: toUserMessage(err, 'Couldn’t generate the post just now. Please try again in a moment.') }, { status: 500 })
  }
}

async function handleGenerate(request: Request) {
  // WHY THE LINK IN THIS POST IS NOT THE STYLE THEY CHOSE.
  //
  // Every fallback in the link-style chain below can publish a plain tagged
  // Amazon link, and every one of them used to do it in silence. A creator
  // reported that generation "ignores the link-style setting entirely". It does
  // not. It tried, his Geniuslink keys came back 401, the catch swallowed it,
  // and the post published with a plain link and no explanation anywhere. From
  // his side those are the same thing, and only one of them is something he can
  // fix in a minute.
  //
  // cloakFallbackNote already writes the exact sentence for each cause,
  // including "your API key and secret are not working, re-enter them". It was
  // wired into the deal path and never into this one. Declared at the top of the
  // handler so it survives to the response rather than dying in the block that
  // set it.
  let linkFallbackNote: string | null = null
  // For the fact-check before publishing: it runs only while there is time.
  const routeStartedAt = Date.now()
  // 2026-06-09 Phase 2: resolve the effective owner so a VA's generation
  // reads + writes under the OWNER's user_id (their workspace), while
  // usage caps + generation tracking still bill the caller (the VA).
  // For account owners, ownerId === user.id and behavior is unchanged.
  //
  // 2026-06-09 Phase 4: the generation-job worker invokes this route
  // INTERNALLY (off the user's request) carrying the shared secret + the job's
  // identity in headers. In that service mode we authenticate via the
  // service-role client + the header identity instead of a cookie session.
  // Everything downstream is byte-identical — queries are already scoped by
  // ownerId and caps are billed to user.id — so the whole handler is reused
  // for both the synchronous request and the async worker, with zero
  // duplication of the generation logic.
  const svcSecret = request.headers.get('x-mvp-service')
  const isServiceCall = !!svcSecret && svcSecret === process.env.CRON_SECRET

  let supabase: Awaited<ReturnType<typeof createServerClient>>
  let user: { id: string }
  let ownerId: string
  // Set only on the async worker's service call — the generation_jobs row id we
  // checkpoint the writer output onto (migration 149). null for interactive calls.
  let serviceJobId: string | null = null
  if (isServiceCall) {
    const svcUser = request.headers.get('x-mvp-service-user') || ''
    if (!svcUser) return NextResponse.json({ error: 'Service call missing identity' }, { status: 400 })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    supabase = createAdminClient() as unknown as Awaited<ReturnType<typeof createServerClient>>
    user = { id: svcUser }
    ownerId = request.headers.get('x-mvp-service-owner') || svcUser
    // Job id (migration 149) → checkpoint the Opus output before the WP publish
    // so a retry after a publish timeout reuses it instead of re-billing.
    serviceJobId = request.headers.get('x-mvp-service-job') || null
  } else {
    supabase = await createServerClient()
    const auth = await getAuthAndOwner(supabase)
    if (auth.error) return auth.error
    user = auth.user
    ownerId = auth.ownerId
  }

  const body = (await request.json()) as {
    videoId?: string
    rewriteFeedback?: string
    includeImages?: boolean
    /** Optional: replace the post's featured image with an Art Director-designed
     *  16:9 blog hero (uses a thumbnail token). For old videos whose YouTube
     *  thumb the creator wants upgraded. */
    artDirectorThumbnail?: boolean
    /** Optional: user-supplied in-article image URLs (public). When present,
     *  these are placed throughout the article INSTEAD of AI-generated ones. */
    userImageUrls?: string[]
    /** Optional: real HD video frames captured by the extension (jpeg data
     *  URLs). When present, in-article photos are these REAL frames retouched
     *  by Nano Banana into editorial, clickable images — not product re-stages. */
    capturedFrames?: string[]
    /** Power-user escape hatch for the no-transcript gate. When true and the
     *  transcript fetch yields nothing, we proceed with empty transcript instead
     *  of returning 422. The article quality will be lower (no lived experiences
     *  to ground on), but it's there if the user really wants to force it. */
    allowEmptyTranscript?: boolean
    /** Multi-site (Pro): UUID of the wordpress_sites row to publish this post
     *  to. Omit / null → the user's default site (same behaviour as before
     *  multi-site existed). Single-site users never send this. */
    siteId?: string | null
    /** Schedule mode — when present, the post is GENERATED now but its WP
     *  status is NOT 'publish'. See lib/schedule-types.ts for the two modes.
     *    - 'wp-native' → WP gets status=future + post_date=scheduledFor.
     *      WordPress's own cron flips it to publish.
     *    - 'draft-flip' → WP gets status=draft. Our cron flips it later.
     *  Either mode requires `scheduledFor`. Omitted entirely → immediate
     *  publish, same as always. */
    scheduleMode?: 'wp-native' | 'draft-flip'
    /** ISO 8601 timestamp the post should go live. Required when
     *  scheduleMode is set. */
    scheduledFor?: string
    /** Set by /api/blog/schedule-publish: queue the schedule's cascade (the
     *  draft-flip parent and these socials) right after the post is saved,
     *  here, where it cannot be lost (lib/schedule-cascade). */
    queueCascade?: boolean
    socials?: SocialScheduleEntry[]
    /** Set by /api/blog/schedule-publish: place the creator's own photos
     *  (userImageUrls) right after the post is saved, here, instead of leaving
     *  them to a browser request that a slow write used to lose
     *  (lib/place-user-photos). */
    placePhotosNow?: boolean
    /** Set by the daily auto-pilot. Its posts go out with nobody looking, so
     *  they are the ones the quality gate holds as drafts. */
    autopilot?: boolean
    /** Build on a post MVP already wrote about this product (lib/made-before):
     *  its facts go to the writer as source material and the paid web
     *  research is skipped. The new post is still written fresh. */
    basedOnPostId?: string
  }
  const { videoId, rewriteFeedback, allowEmptyTranscript, siteId } = body
  // An admin repair of a live post (app/api/admin/rebuild-posts). Honoured
  // only on the job worker's service call, which the admin route queues.
  const isRepair = isServiceCall && (body as { repair?: unknown }).repair === true
  const scheduleMode = body.scheduleMode
  const scheduledForIso = body.scheduledFor

  // Validate scheduling input early — bad input is an immediate 400.
  if (scheduleMode && !scheduledForIso) {
    return NextResponse.json(
      { error: 'scheduledFor is required when scheduleMode is set' },
      { status: 400 },
    )
  }
  if (scheduleMode && !['wp-native', 'draft-flip'].includes(scheduleMode)) {
    return NextResponse.json(
      { error: `scheduleMode must be 'wp-native' or 'draft-flip' (got ${scheduleMode})` },
      { status: 400 },
    )
  }
  if (scheduledForIso) {
    const t = new Date(scheduledForIso).getTime()
    if (isNaN(t)) {
      return NextResponse.json({ error: 'scheduledFor is not a valid ISO timestamp' }, { status: 400 })
    }
    if (t <= Date.now() + 60_000) {
      return NextResponse.json(
        { error: 'scheduledFor must be at least 1 minute in the future' },
        { status: 400 },
      )
    }
  }
  // Resolve the effective WP status. Default 'publish' (current behaviour).
  // wp-native scheduling carries the date through. draft-flip leaves date
  // unset — the post sits as a plain draft until our cron flips it.
  let wpStatus: 'publish' | 'future' | 'draft' =
    scheduleMode === 'wp-native' ? 'future' :
    scheduleMode === 'draft-flip' ? 'draft' :
    'publish'
  const isScheduled = scheduleMode !== undefined
  // OPT-IN (2026-06-12 cost control): images only when the caller EXPLICITLY
  // asks. Was `!== false` (default ON when omitted), which meant rewrites,
  // retries, and any caller that didn't send the field silently generated a
  // full set of fal images every time. The Content page's "Include photos"
  // box sends the explicit choice; the SEO rebuild sends includeImages:true.
  const includeImages = body.includeImages === true
  const artDirectorThumb = body.artDirectorThumbnail === true
  const userImageUrls = Array.isArray(body.userImageUrls)
    ? body.userImageUrls.filter(u => typeof u === 'string' && /^https?:\/\//.test(u)).slice(0, 3)
    : []
  // `capturedFrames` are HD video frames the in-article images get retouched
  // FROM. They used to come from a Chrome extension that opened a YouTube tab
  // in the background to scrub frames — which the user kept noticing. The
  // server now fetches storyboard tiles from YouTube directly (no tabs, no
  // extension) via lib/youtube-storyboards as the default source; the body
  // field is kept for forward compatibility / admin retries that still want to
  // pass their own frames.
  let capturedFrames = Array.isArray(body.capturedFrames)
    ? body.capturedFrames.filter(f => typeof f === 'string' && f.startsWith('data:image/')).slice(0, 4)
    : []
  if (!videoId) return NextResponse.json({ error: 'videoId is required' }, { status: 400 })

  // ── Detect rewrite vs fresh generation ────────────────────────────────────
  // We also pull wordpress_post_id + slug here so the WP push below can UPDATE
  // an existing live post (legacy posts attached via /api/blog/attach-video,
  // or any prior generate run) instead of creating a duplicate that fights the
  // old one for the same slug.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: existingForLimit } = await supabase
    .from('blog_posts')
    .select('id, rewrite_count, wordpress_post_id, slug, wordpress_site_id, wordpress_url')
    .eq('user_id', ownerId)
    .eq('video_id', videoId)
    .limit(1)
    .maybeSingle()

  const isRewrite = !!existingForLimit
  // A repair rewrites a live post in place and never makes a new one.
  if (isRepair && !existingForLimit?.wordpress_post_id) {
    return NextResponse.json({ error: 'This video has no live post on record to repair, so nothing was written.', reason: 'repair_no_post' }, { status: 409 })
  }
  // When set: skip createPost and updatePost(existingWpPostId) instead, so the
  // live URL + Google indexing history are preserved across the rebuild.
  let existingWpPostId: number | null = existingForLimit?.wordpress_post_id ?? null
  // True when existingWpPostId is the post an earlier attempt of THIS job
  // created. The quality gate still applies to it: a retry must not publish a
  // draft the first attempt held.
  let existingIsThisJobsPost = false
  const existingSlug: string | null = existingForLimit?.slug ?? null
  // Multi-site: if this is a rewrite and the existing post is tied to a
  // specific wordpress_sites row, ROUTE THE REGENERATE TO THE SAME SITE
  // regardless of which is currently default. Without this, a /content
  // "Generate post" click on a Wine-blog post would re-publish to Main
  // because that's the current default. body.siteId still wins when the
  // caller explicitly picks a different site (we trust the caller's intent).
  const existingSiteId: string | null =
    (existingForLimit as { wordpress_site_id?: string | null } | null)?.wordpress_site_id ?? null

  // ── Monthly AI-spend circuit breaker ───────────────────────────────────────
  // Hard dollar backstop on top of the per-feature caps. Trips when the account
  // has burned more than its tier's `monthlyAiSpendCeilingUsd` in real AI cost
  // this calendar month — catching runaway loops and uncapped admin testing
  // (the overnight-$60 case) that the postsPerMonth caps can't, since admin is
  // unlimited there. Skipped for the worker self-call: that job already passed
  // this gate at enqueue, and we don't want a half-finished queue to wedge.
  // Fails open on any telemetry error (checkSpendCeiling returns allowed=true).
  if (!isServiceCall) {
    const { data: spendTierRow } = await (createAdminClient() as any)
      .from('integrations')
      .select('tier')
      .eq('user_id', ownerId)
      .maybeSingle()
    const gate = await spendGate(ownerId, spendTierRow?.tier)
    if (gate) return gate
  }

  if (isServiceCall) {
    // Queued async job (Phase 4 increment C). The interactive gates do NOT apply:
    // the Generations quota was consumed ONCE at enqueue (not per worker attempt),
    // and a retry that finds an existing row must UPDATE it in place (the isRewrite
    // logic above already set existingWpPostId, preserving the live URL) rather
    // than 403 as a user-initiated "rewrite". Skip both gates.
  } else if (isRewrite) {
    // ── Rewrite gate (Pro-only, once per post) ──────────────────────────────
    // Manual editing in WordPress is always available; this gate stops the
    // expensive AI rewrite path from being triggered by non-Pro tiers.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: intRow } = await (createAdminClient() as any)
      .from('integrations')
      .select('tier')
      .eq('user_id', ownerId)
      .single()
    const tier = normalizeTier(intRow?.tier)
    if (tier !== 'pro' && tier !== 'admin') {
      const next = nextTierFor(tier, 'postsPerMonth')
      return NextResponse.json({
        error: `Rewrite is a Pro feature. You can still manually edit the post in WordPress.${next ? ` Upgrade to ${next.label} to unlock AI rewrites.` : ''}`,
        limitReached: true,
        cap: 'rewrites',
        currentTier: tier,
        upgrade: next,
      }, { status: 403 })
    }
    // Admin (the owner) is unlimited — never capped at one rewrite per post.
    // Pro still gets a single AI rewrite per post.
    const usedRewrites = (existingForLimit.rewrite_count as number) ?? 0
    const REBUILD_CAP = 3
    if (tier !== 'admin' && usedRewrites >= REBUILD_CAP) {
      return NextResponse.json({
        error: `You've rebuilt this post ${REBUILD_CAP} times — that's the limit per post. Make further tweaks directly in WordPress, or generate a fresh post.`,
        limitReached: true,
        cap: 'rewrites',
        rebuildsUsed: usedRewrites,
        rebuildCap: REBUILD_CAP,
        currentTier: tier,
        upgrade: null,
      }, { status: 403 })
    }
  } else {
    // Fresh generation.
    // Connect-gate BEFORE consuming quota. A free user only needs a connected
    // YouTube channel to be in the app, but publishing their first post needs a
    // WordPress site — so we require it here, at the moment they spend a post.
    // This MUST run before checkUsageLimit (which atomically CONSUMES one of the
    // 5 lifetime posts): otherwise a not-yet-connected free user's blocked
    // attempt would silently burn a free post. (freeTierGenerationBlock is a
    // no-op for paid tiers.)
    const { data: cgRow } = await (createAdminClient() as any).from('integrations').select('tier').eq('user_id', ownerId).maybeSingle()
    const cgTier = normalizeTier(cgRow?.tier)
    const preBlock = await freeTierGenerationBlock(supabase, ownerId, cgTier)
    if (preBlock) return NextResponse.json({ error: preBlock, code: 'connect_required', currentTier: cgTier }, { status: 403 })

    // Gate against the unified Generations cap that bundles blog + thumbnail +
    // metadata into one bucket per billing period (migration 101). Trial users
    // still hit the lifetime gate first via checkUsageLimit; paid tiers go
    // straight through the unified RPC.
    const trialUsage = await checkUsageLimit(createAdminClient() as any, ownerId)
    if (!trialUsage.allowed) {
      return NextResponse.json({
        error: trialUsage.reason,
        limitReached: true,
        cap: 'posts',
        currentTier: trialUsage.tier,
        upgrade: trialUsage.upgrade,
      }, { status: 403 })
    }
    const usage = await checkGenerationLimit(createAdminClient() as any, ownerId)
    if (!usage.allowed) {
      return NextResponse.json({
        error: usage.reason,
        limitReached: true,
        cap: 'generations',
        currentTier: usage.tier,
        upgrade: usage.upgrade,
      }, { status: 403 })
    }
  }
  // Hide-warning for unused references — used below for the prompt.
  void TIERS

  // ── 1-3. Fetch video + brand + integration in parallel ──────────────────
  // Perf (audit 2026-06-02): these three reads were sequential and
  // each ~150-250ms — 600ms wasted before the AI call could even
  // start. They're fully independent (different tables, different
  // PKs), so Promise.all is safe.
  const [
    { data: video, error: videoErr },
    { data: brand },
    { data: integration },
  ] = await Promise.all([
    supabase.from('youtube_videos').select('*').eq('user_id', ownerId).eq('id', videoId).maybeSingle(),
    supabase.from('brand_profiles').select('*').eq('user_id', ownerId).maybeSingle(),
    (createAdminClient() as any).from('integrations').select('*').eq('user_id', ownerId).maybeSingle(),
  ])

  if (videoErr || !video) {
    return NextResponse.json({ error: 'Video not found' }, { status: 404 })
  }

  // ── ONLY FROM A VIDEO THE PUBLIC CAN WATCH (lib/video-public) ────────────
  // A hard rule, here where every path ends: auto-pilot, the Generate button,
  // Schedule publish and the job queue. Before any AI is spent. The one
  // exception is a post scheduled to go live no earlier than a scheduled video
  // does, which never shows before the video exists.
  {
    const vr = video as Record<string, unknown>
    const ytId = String(vr.youtube_video_id || '')
    const [np] = await videosNotPublic([{ youtubeVideoId: ytId, publishedAt: (vr.published_at as string | null) ?? null }])
    const afterVideo = !!np && np.reason === 'scheduled' && !!np.goesLiveAt && !!scheduledForIso
      && new Date(scheduledForIso).getTime() >= new Date(np.goesLiveAt).getTime()
    if (np && !afterVideo) {
      return NextResponse.json({ error: notPublicMessage(np, vr.title as string | null), code: 'video_not_public', goesLiveAt: np.goesLiveAt }, { status: 409 })
    }
  }

  if (!brand) {
    return NextResponse.json(
      { error: 'Brand profile not set up. Complete your brand profile first.' },
      { status: 400 },
    )
  }

  const wp = integration as Record<string, string> | null
  // Function-scope tier (the rewrite gate above has its own narrow copy).
  // Drives the per-tier in-body image ceiling via allowedBlogImages.
  const tier = normalizeTier(wp?.tier)

  // Free plan: require a connected YouTube channel + WordPress site before any
  // AI spend (qualification bar / abuse control). Paid tiers pass instantly.
  const freeBlock = await freeTierGenerationBlock(supabase, ownerId, tier)
  if (freeBlock) return NextResponse.json({ error: freeBlock, code: 'connect_required', currentTier: tier }, { status: 403 })
  // Multi-site: resolve which WordPress site this generation publishes to.
  // Priority order:
  //   1. body.siteId — caller explicitly picked a site (UI dropdown).
  //   2. existingSiteId — REWRITE of an existing post → stay on that site.
  //   3. default site — fresh generation, no preference.
  // The helper falls back to legacy integrations.wordpress_* if
  // wordpress_sites hasn't been backfilled yet, so single-site users see
  // no behaviour change.
  const effectiveSiteId = siteId ?? existingSiteId
  const site = await getWordPressCredentials(supabase, ownerId, effectiveSiteId)
  if (!site) {
    return NextResponse.json(
      { error: 'WordPress not connected. Add your WordPress credentials in Settings.' },
      { status: 400 },
    )
  }

  // ── 4. Fetch transcript ───────────────────────────────────────────────────
  // Layered: cached on the row → YouTube Data API (official, force-ssl scope
  // the user already granted) → YoutubeTranscript scraper as last resort.
  // The Data API is the most reliable for caption tracks the creator uploaded
  // themselves; the scraper picks up auto-captions YouTube generates (which
  // the Data API often refuses to download). transcriptSource is reported
  // back to the client so the UI can show what we used.
  // Pull the cached transcript + ID off the row. We type-narrow with
  // Record<string, unknown> rather than the strict typed row because
  // the column list here is dynamic (different code paths select
  // different subsets of `youtube_videos`).
  const videoRow = video as Record<string, unknown>
  // A scrap is not a transcript: under 80 characters reads as none, so saved
  // word cues and the other sources are still tried.
  let transcript = ((videoRow.transcript as string | null) || '').trim().length >= 80 ? (videoRow.transcript as string) : ''
  let transcriptSource: 'cache' | 'youtube_api' | 'scraper' | 'whisper' | 'none' = transcript ? 'cache' : 'none'
  // Word-timed cues already saved for this video (Shorts transcribes the same
  // videos), so a post never pays for words MVP already has.
  if (!transcript) {
    const rawCues = (videoRow as { transcript_cues?: unknown }).transcript_cues
    const saved = (Array.isArray(rawCues) ? rawCues : [])
      .map((c: { start?: unknown; end?: unknown; text?: unknown }) => ({ start: Number(c?.start), end: Number(c?.end), text: String(c?.text ?? '').trim() }))
      .filter((c) => Number.isFinite(c.start) && Number.isFinite(c.end) && c.text)
    const text = saved.length ? cuesToText(saved) : ''
    if (text.trim().length >= 80) { transcript = text; transcriptSource = 'cache' }
  }
  // Only a REAL YouTube id is worth asking YouTube about. A Launchpad master is
  // an uploaded file stored under a synthetic "upload-…" id, so the two fetch
  // layers below would spend a token refresh and a scrape on a video YouTube has
  // never heard of, purely to fail. Its transcript is written to the row when the
  // master is created, so the cache above is the real source for those.
  const rawVideoId = (videoRow.youtube_video_id as string | undefined) ?? ''
  const youtubeVideoIdForTranscript = /^[A-Za-z0-9_-]{11}$/.test(rawVideoId) ? rawVideoId : ''

  // Layer 1: the YoutubeTranscript scraper. Free (no quota, no cost); it
  // handles auto-captions, but YouTube blocks it from many cloud addresses.
  if (!transcript && youtubeVideoIdForTranscript) {
    try {
      const segments = await YoutubeTranscript.fetchTranscript(youtubeVideoIdForTranscript, { lang: 'en' })
      const text = segments.map((s: { text: string }) => s.text).join(' ')
      if (text && text.trim().length >= 80) {
        transcript = text
        transcriptSource = 'scraper'
      }
    } catch { /* leave empty */ }
  }

  // Layer 2: the video's own audio, transcribed (the path Shorts uses). No
  // YouTube quota at all, which is why it comes before the Data API. It
  // pulls only the audio and runs Whisper on it. Capped at an hour.
  let whisperCues: Array<{ start: number; end: number; text: string }> = []
  if (!transcript && youtubeVideoIdForTranscript && ingestConfigured() && transcriptionConfigured()
    && (Number(videoRow.duration_seconds) || 0) <= 3600) {
    try {
      const audioUrl = await ingestAudio(youtubeVideoIdForTranscript, ownerId)
      if (audioUrl) {
        whisperCues = await transcribeToCues(audioUrl)
        if (whisperCues.length) {
          recordUsage({ userId: user.id, tier: ((integration as Record<string, unknown> | null)?.tier as string | null) ?? null, feature: 'blog_transcribe', model: 'fal-whisper', images: 1 })
          const text = cuesToText(whisperCues)
          if (text.trim().length >= 80) { transcript = text; transcriptSource = 'whisper' }
        }
        const p = storagePathFromPublicUrl(audioUrl, 'instagram-videos')
        if (p) { try { await createAdminClient().storage.from('instagram-videos').remove([p]) } catch { /* non-fatal */ } }
      }
    } catch { /* leave empty */ }
  }

  // Layer 3, LAST: the official YouTube Data API. It is the dearest thing a
  // post can spend from the one daily YouTube quota every MVP account shares:
  // a caption list (50 units) and a download (200), 250 a post. Once it used
  // the token of the channel that owns the video it started succeeding, and
  // a day of posts took the whole quota, so playlists and uploads stopped for
  // everyone. The audio above costs no quota, so this only runs when that
  // could not be used (no video service, or a video over an hour).
  // Perf (audit 2026-06-02): reuses the `integration` row already
  // loaded in the Promise.all above — was previously re-fetching
  // the same row a second time (~80ms saved).
  if (!transcript && youtubeVideoIdForTranscript) {
    try {
      const integ = integration as Record<string, unknown> | null
      // THE CHANNEL THAT OWNS THE VIDEO. YouTube only hands captions to their
      // owner, and this used the account's first token whatever channel the
      // video was on, so a second channel or a Brand Account was refused every
      // time and the post was written without the creator's words.
      const owned = await getChannelOAuthToken(supabase, ownerId, (videoRow.channel_id as string | null) ?? null).catch(() => null)
      const token = owned || (integ?.youtube_oauth_access_token ? await getValidYouTubeToken(integ as Record<string, unknown>) : null)
      if (token) {
        const yt = createYouTubeOAuthService(token)
        const apiTranscript = await yt.getTranscript(youtubeVideoIdForTranscript)
        if (apiTranscript && apiTranscript.trim().length >= 80) {
          transcript = apiTranscript
          transcriptSource = 'youtube_api'
        }
      }
    } catch { /* leave empty */ }
  }

  // Cache whatever we got so the next regen / rewrite is instant.
  if (transcript && transcriptSource !== 'cache') {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase as any)
        .from('youtube_videos')
        .update({ transcript, transcript_fetched_at: new Date().toISOString(), ...(whisperCues.length ? { transcript_cues: whisperCues } : {}) })
        .eq('id', videoId)
    } catch { /* non-fatal */ }
  }

  // NOTE: no standalone empty-transcript gate here. The layered fetcher above
  // tries every source, and the voice-
  // betrayal scrub + prompt rule 8 keep "we don't have a transcript" patterns
  // out of the body. The REVIEW-WORTHINESS gate below (§5.2) refuses only the
  // truly contentless case: no resolvable product AND a thin transcript.
  // allowEmptyTranscript is that gate's explicit "generate anyway" override.
  const transcriptUsed = !!transcript && transcript.trim().length >= 80

  // AN ADMIN REPAIR (app/api/admin/rebuild-posts) exists to put the creator's
  // own words into a post that was written without them. Without a transcript
  // it would only write the same research post again over a live one, so it
  // stops here and the post is left exactly as it was.
  if (isRepair && !transcriptUsed) {
    return NextResponse.json({
      error: 'No transcript could be read from this video (captions refused and the audio could not be transcribed), so the post was left as it was.',
      reason: 'repair_no_transcript',
    }, { status: 422 })
  }

  // ── 5. Resolve the product / affiliate link ───────────────────────────────
  // Priority:
  //   1. Amazon ASIN in the title or an Amazon product URL in the
  //      description → Amazon path (Geniuslink/Associates).
  //   2. NO Amazon link, but the creator linked the product directly on a
  //      store/brand site (e.g. "Check Today's Price and Availability here:
  //      <store URL>") → USE THAT LINK. Do NOT blindly search Amazon for a
  //      lookalike — the creator isn't selling it on Amazon.
  //   3. Only when there's no usable link at all → fall back to Amazon
  //      product discovery (search by name).
  const v = video as Record<string, unknown>
  const rawTitle = v.title as string
  const rawDescription = (v.description as string) || ''
  let asinOverride: string | null = null
  let affiliateUrlOverride: string | null = null

  // Step 1 — find the RAW destination the creator points buyers to.
  const titleAsin = extractAsin(rawTitle.toUpperCase())
  const descAsin = asinFromAmazonUrl(rawDescription)
  let destination: string | null = null
  let alreadyGeniuslink = false
  // THE STORE THE CREATOR LINKS FIRST (Jarrett, 2026-10-12). A description
  // that leads with a Walmart link sells on Walmart: the post links there and
  // its buttons say Walmart, even when the title carries an Amazon ASIN.
  const walmartLead = leadingWalmartLink(rawDescription, site.wordpress_url ?? null)
  if (walmartLead) {
    destination = walmartLead
  } else if (titleAsin || descAsin) {
    asinOverride = titleAsin || descAsin || null
    destination = `https://www.amazon.com/dp/${asinOverride}`
  } else {
    const directProductUrl = firstProductUrl(rawDescription, site.wordpress_url ?? null)
    if (directProductUrl) {
      if (/(?:geni\.us|\bgnz\.)/i.test(directProductUrl)) {
        // Geniuslink found in the description. Two paths:
        //
        // (a) User has their own Geniuslink keys connected. UNWRAP it to
        //     the underlying destination so we can RE-WRAP under the
        //     per-site group. Critical for tracking: the existing
        //     geni.us link likely came from MVP's YouTube Co-Pilot
        //     (MVP-YOUTUBE group) — reusing it on the blog would lump
        //     blog clicks into the YouTube bucket and defeat per-source
        //     attribution. Unwrapping + re-wrapping creates a NEW link
        //     in the site's own group with the same final destination.
        //
        // (b) No Geniuslink keys connected. Can't re-wrap, so keep as-is
        //     (still drives traffic to the product, just no MVP routing).
        if (wp?.geniuslink_api_key && wp?.geniuslink_api_secret) {
          const finalUrl = await resolveTrueDestination(directProductUrl)
          const asinFromFinal = asinFromAmazonUrl(finalUrl)
          if (asinFromFinal) {
            asinOverride = asinFromFinal.toUpperCase()
            destination = `https://www.amazon.com/dp/${asinOverride}`
          } else {
            // Geniuslink resolved to a non-Amazon URL — use that as the
            // raw destination so the new wrapper still points to the
            // same product.
            destination = finalUrl
          }
        } else {
          destination = directProductUrl
          alreadyGeniuslink = true
          // THE PRODUCT, STILL. Re-wrapping needs the creator's Geniuslink
          // keys, but finding out WHICH product the link points at does not:
          // the geni.us redirect is public. Without this, a creator who links
          // with Geniuslink got posts with no product facts, no listing and no
          // ASIN. Their own geni.us link is still the one the post uses.
          try {
            const finalUrl = await resolveTrueDestination(directProductUrl)
            const asinFromFinal = asinFromAmazonUrl(finalUrl)
            if (asinFromFinal) asinOverride = asinFromFinal.toUpperCase()
          } catch { /* the link still works; the product is found by title below */ }
        }
      } else if (/(?:amzn\.to|a\.co|bit\.ly|tinyurl\.com|rebrand\.ly)/i.test(directProductUrl)) {
        // A short link — LOOK IT UP before assuming. If it lands on an
        // Amazon product, treat it as Amazon (extract the ASIN); otherwise
        // use whatever store it actually points to.
        const finalUrl = await resolveFinalUrl(directProductUrl)
        const asinFromFinal = asinFromAmazonUrl(finalUrl)
        if (asinFromFinal) {
          asinOverride = asinFromFinal
          destination = `https://www.amazon.com/dp/${asinOverride}`
        } else if (isAmazonNonProductUrl(finalUrl)) {
          // Short link resolved to an Amazon storefront/search page (no ASIN),
          // not a product — discover the real product by title so we tag a
          // /dp/ link instead of linking readers to a generic storefront.
          const discovered = await discoverProductForVideo(rawTitle, rawDescription, { userId: user.id, tier: (wp?.tier as string) ?? null })
          if (discovered.asin) {
            asinOverride = discovered.asin
            destination = `https://www.amazon.com/dp/${discovered.asin}`
          }
        } else {
          destination = finalUrl
        }
      } else {
        // A direct link on any domain. If it's an Amazon product URL, normalize
        // to /dp/ASIN so the Associates tag gets applied downstream. A
        // NON-Amazon URL is a real store product page — keep it as-is.
        // (firstProductUrl already dropped Amazon storefront/search pages, so
        // an Amazon URL reaching here carries a real product ASIN.)
        const directAsin = asinFromAmazonUrl(directProductUrl)
        if (directAsin) {
          asinOverride = directAsin
          destination = `https://www.amazon.com/dp/${directAsin}`
        } else {
          destination = directProductUrl
        }
      }
    } else {
      // No usable link anywhere → last-resort Amazon product discovery.
      const discovered = await discoverProductForVideo(rawTitle, rawDescription, { userId: user.id, tier: (wp?.tier as string) ?? null })
      if (discovered.asin) {
        asinOverride = discovered.asin
        destination = `https://www.amazon.com/dp/${discovered.asin}`
      }
    }
  }

  // THE STORE THE BUTTONS NAME (Seb, 2026-10-19: "they need to know where
  // they're going to end up"). A creator's own store or brand link got "Get
  // the best price today", which names nowhere. The destination says it now:
  // Walmart, Best Buy, or the brand's site by its address. Amazon keeps the
  // Amazon path (its disclosure hangs on it), and a link that still hides its
  // store names none rather than a wrong one.
  const destinationStore = walmartLead ? 'Walmart' : asinOverride ? null : storeOf(destination)
  const retailerLabel: string | null = destinationStore && destinationStore !== 'Amazon' ? destinationStore : null

  // Step 2 — turn the destination into the link used throughout the post.
  // If the user has Geniuslink connected, wrap ANY destination with it
  // (Geniuslink is NOT Amazon-only — it tracks/redirects any URL). If the
  // creator's link is already a Geniuslink, keep it. Else fall back to the
  // Amazon Associates tag (Amazon only) or the raw URL.
  if (destination) {
    // 2026-06-09: TRACKING ENHANCEMENT
    //   1. Per-blog grouping — resolve (and auto-create) a Geniuslink group
    //      named after the site's domain so the user's dashboard shows
    //      clicks segmented by blog instead of all jumbled into "YouTube
    //      Links". Cached on wordpress_sites.geniuslink_group_id.
    //   2. Per-post Amazon attribution — append ascsubtag={videoId} so the
    //      user sees EARNINGS broken down per video in the Amazon
    //      Associates Tracking Report. Rides through the Geniuslink
    //      redirect; safe no-op on non-Amazon destinations.
    //   3. Richer Geniuslink note ("{videoId} | {domain}") so the
    //      dashboard's link list is filterable per post.
    const linkVideoId = youtubeVideoIdForTranscript || null
    const linkDomain = groupNameForSiteUrl(site.wordpress_url || '') || ''
    const linkNote = linkVideoId && linkDomain
      ? `${linkVideoId} | ${linkDomain}`
      : (linkVideoId || rawTitle)
    const destinationWithSubtag = appendAmazonSubtag(destination, linkVideoId)

    // The non-Geniuslink fallback link. CRITICAL: when we have an Amazon ASIN
    // AND the user's Associates tag, this applies the tag so the link still
    // EARNS. Used whenever Geniuslink is absent, throws (e.g. a 401 on rejected
    // API keys), or produces a wrong-destination link — previously the catch
    // path dropped to an UNTAGGED /dp link, so a user with valid keys that were
    // failing got product links that earned nothing. (2026-07-11)
    const tagFallback = (asinOverride && wp?.amazon_associates_tag)
      ? appendAmazonSubtag(`https://www.amazon.com/dp/${asinOverride}?tag=${wp.amazon_associates_tag}`, linkVideoId)
      : destinationWithSubtag

    // Apply the creator's ONE chosen Link style (Passport / Bitly / Geniuslink /
    // Direct) so blog-body links match every other surface. getLinkStyle is the
    // single source of truth; a style with missing creds falls back to Direct.
    // We keep this route's richer Geniuslink handling (per-site group, note,
    // subtag, and the destination-verification guard) inside the geniuslink case.
    const blogAsin = destination.match(/\/dp\/([A-Z0-9]{10})/i)?.[1]?.toUpperCase() || null
    const blogLinkStyle = await getLinkStyle(supabase, ownerId)
    const blogCreds = geniuslinkCreds(blogLinkStyle, wp)


    // ── A creator who sells on TikTok, not Amazon ────────────────────────────
    // Their whole account points at their own shop (migration 333), so every
    // link in this article does too. Handled before the style chain below
    // because the ASIN must NOT reach Passport: it would geo-route every click
    // to Amazon on a post that reads as a shop post.
    const blogShowcase = showcaseOverrideFor(blogLinkStyle)
    // LEVANTA WHEN IT PAYS MORE (lib/levanta-first): null unless the creator
    // turned it on and Levanta has this product for them at a better rate.
    const blogLevanta = blogShowcase ? null : await resolveLevantaLink(supabase, ownerId, blogLinkStyle, blogAsin, { source: 'blog', channel: 'blog', label: rawTitle, destination })
    if (blogShowcase) {
      if (blogShowcase.style === 'passport') {
        const p = await passportLinkForDestination(supabase, ownerId, blogShowcase.url, { source: 'blog', title: rawTitle })
        affiliateUrlOverride = p || blogShowcase.url
      } else if (blogShowcase.style === 'bitly' && blogLinkStyle.bitlyToken) {
        affiliateUrlOverride = (await shortenBitly(blogLinkStyle.bitlyToken, blogShowcase.url)) || blogShowcase.url
      } else {
        affiliateUrlOverride = blogShowcase.url
      }
    } else if (blogLevanta) {
      affiliateUrlOverride = blogLevanta.url
    } else if (blogLinkStyle.style === 'passport') {
      // Passport cloaks ANY affiliate destination, not just Amazon ASINs.
      //   1) Amazon: geo-route by ASIN. Recover the ASIN when it's a direct /dp
      //      link, or by unwrapping a geni.us / short link via its PUBLIC redirect
      //      (no API keys needed) — so a creator with Passport ON but no Geniuslink
      //      keys stops shipping the original geni.us link.
      //   2) Non-Amazon (a store/brand link, or a geni.us that resolves to one):
      //      cloak the destination URL as-is (it already carries the creator's own
      //      affiliate params). This is what makes Passport wrap EVERY link type.
      let passportAsin = blogAsin
      let passportDest: string | null = null
      const isShortish = /(?:geni\.us|\bgnz\.|amzn\.to|a\.co|bit\.ly|tinyurl\.com|rebrand\.ly)/i.test(destination)
      if (!passportAsin && isShortish) {
        try {
          const finalUrl = await resolveTrueDestination(destination)
          passportAsin = asinFromAmazonUrl(finalUrl)
          // geni.us / short link that resolves to a NON-Amazon store → cloak that.
          if (!passportAsin && !/amazon\.[a-z.]+/i.test(finalUrl) && isSafePassportDestination(finalUrl)) passportDest = finalUrl
        } catch { /* redirect unreachable — falls back below */ }
      } else if (!passportAsin && !alreadyGeniuslink && !/amazon\.[a-z.]+/i.test(destination) && isSafePassportDestination(destination)) {
        // A direct non-Amazon store link the creator used in the description.
        passportDest = destination
      }
      const passportBlog = passportAsin
        ? await passportLinkForUser(supabase, ownerId, passportAsin, { source: 'blog', title: rawTitle })
        : passportDest
          ? await passportLinkForDestination(supabase, ownerId, passportDest, { source: 'blog', title: rawTitle })
          : null
      // Fallback when Passport can't mint: a tagged Amazon link if we recovered an
      // ASIN, else the tag fallback, else (last resort) the original geni.us link.
      const passportFallback = (passportAsin && wp?.amazon_associates_tag)
        ? appendAmazonSubtag(`https://www.amazon.com/dp/${passportAsin}?tag=${wp.amazon_associates_tag}`, linkVideoId)
        : (alreadyGeniuslink ? destination : tagFallback)
      affiliateUrlOverride = passportBlog || passportFallback
    } else if (alreadyGeniuslink) {
      // Source material already carries a geni.us link — never break it.
      affiliateUrlOverride = destination
    } else if (blogLinkStyle.style === 'bitly') {
      const short = blogLinkStyle.bitlyToken ? await shortenBitly(blogLinkStyle.bitlyToken, tagFallback) : null
      affiliateUrlOverride = short || tagFallback
    } else if (blogLinkStyle.style === 'geniuslink' && blogCreds) {
      // Resolve the per-site group (creates it on first use, caches the
      // ID on the row).
      //
      // 2026-06-09 BUG FIX: was using `effectiveSiteId` here, which is
      // null on fresh generations where the caller didn't pick a site
      // in the UI. Result: the resolver was skipped, groupId stayed
      // null, the wrap call fell back to getDefaultGroupId() which
      // matches /youtube/i and returns MVP-YOUTUBE. Every blog link
      // landed in the YouTube bucket. Use `site.site_id` instead —
      // `getWordPressCredentials` always returns a non-null site, so
      // its id is reliable. Skip resolution only for 'legacy' (pre-
      // multi-site users with no wordpress_sites row).
      const resolvedSiteId = site.site_id !== 'legacy' ? site.site_id : null
      const groupId = resolvedSiteId
        ? await resolveGeniuslinkGroupId({
            supabase,
            siteId: resolvedSiteId,
            siteUrl: site.wordpress_url,
            apiKey: blogCreds.key,
            apiSecret: blogCreds.secret,
          })
        : null
      try {
        const genius = createGeniuslinkService(blogCreds.key, blogCreds.secret)
        const wrapped = await genius.createLink(destinationWithSubtag, rawTitle, {
          groupId: groupId ?? undefined,
          note: linkNote,
        })
        // GUARDRAIL: a misconfigured/duplicate Geniuslink can resolve to an
        // UNRELATED destination (e.g. the account's default Hostinger promo
        // link) instead of this product. Verify the created link actually
        // points at the product we intended before publishing it — if it
        // doesn't, never use it; fall back to the real product URL so the
        // post can't link readers somewhere irrelevant.
        const trueDest = await resolveTrueDestination(wrapped)
        if (pointsToIntendedProduct(destination, trueDest, !!asinOverride)) {
          affiliateUrlOverride = wrapped
        } else {
          console.warn(`[blog/generate] Geniuslink ${wrapped} resolved to "${trueDest}", not the intended product "${destination}" — falling back to the tagged product URL.`)
          affiliateUrlOverride = tagFallback
          // Its own sentence: this is not a broken key, it is a Geniuslink that
          // points somewhere else, and telling them to re-enter credentials
          // would send them to fix something that is not wrong.
          linkFallbackNote = 'Geniuslink is your link style, but the short link it created pointed at a different product, so this post uses your plain Amazon link instead. Check for a duplicate or default link in your Geniuslink account.'
        }
      } catch {
        // Geniuslink threw (e.g. rejected/401 API keys). Fall back to the
        // TAGGED product link so the user's Associates commission still applies,
        // and SAY SO. A 401 here is almost always a key that was stored wrong,
        // which the creator can fix in a minute once somebody tells them.
        affiliateUrlOverride = tagFallback
        linkFallbackNote = cloakFallbackNote({ cloaked: false, reason: 'geniuslink-api-failed', url: tagFallback } as Parameters<typeof cloakFallbackNote>[0])
      }
    } else {
      affiliateUrlOverride = tagFallback
      // Saved a style, and it could not be used at all. downgradedFrom is set
      // by pickLinkStyleDetailed when the credentials for the chosen style are
      // missing, which is a different fix from "the API rejected them".
      if (blogLinkStyle.downgradedFrom) {
        linkFallbackNote = cloakFallbackNote({ cloaked: false, reason: 'style-downgraded', url: tagFallback } as Parameters<typeof cloakFallbackNote>[0])
      }
    }
  }

  // ── 5.1. Resolve the product URL we'll surface in the dashboard so the
  //         creator can click through and confirm it's the right product
  //         (this same ASIN drives the in-body image rendering). Prefer the
  //         discovery-built affiliate URL; otherwise build a plain Amazon
  //         /dp link with the Associates tag when set. No extra Geniuslink
  //         call here — this is a "visit the product" link, not a tracked
  //         click target.
  const effectiveAsin =
    extractAsin(rawTitle.toUpperCase()) ||
    asinFromAmazonUrl(rawDescription) ||
    asinOverride ||
    null
  let productUrl: string | null = affiliateUrlOverride
  if (!productUrl && effectiveAsin) {
    productUrl = wp?.amazon_associates_tag
      ? `https://www.amazon.com/dp/${effectiveAsin}?tag=${wp.amazon_associates_tag}`
      : `https://www.amazon.com/dp/${effectiveAsin}`
  }
  if (productUrl || effectiveAsin) {
    // Persist product_url AND the resolved ASIN (migration 204) so the CC-campaign
    // badge works even when the visible link is a geni.us short link.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await supabase.from('youtube_videos').update({
      ...(productUrl ? { product_url: productUrl } : {}),
      ...(effectiveAsin ? { asin: effectiveAsin } : {}),
    } as any).eq('id', videoId)
  }

  // ── 5.2. Review-worthiness gate ────────────────────────────────────────────
  // A review needs SOMETHING to ground on: a resolved product (link/ASIN) or
  // real spoken content. Short clips with neither (one-word title, no
  // description link) used to sail through and publish 2,000 scrupulously
  // honest words of "the clip doesn't say" — no affiliate link to earn with,
  // and thin content that drags the whole site's rankings (the
  // lizonajourney.com hair-straightener case, 2026-06-11). Refuse HERE, before
  // the research + writer spend. The same check protects rebuilds: rebuilding
  // one of these without first attaching a product would reproduce the same
  // empty post. allowEmptyTranscript is the explicit "generate anyway"
  // override from the UI confirm — the user keeps the final say.
  if (!productUrl && (transcript || '').trim().length < 500 && !allowEmptyTranscript) {
    return NextResponse.json({
      error: 'This looks like a short clip with no product attached — no Amazon or product link in the video\'s title or description, and not enough spoken content to ground a review. Add the product link to the first lines of the video\'s YouTube description, then try again — or generate anyway to publish a general post without an affiliate link.',
      reason: 'not_reviewable',
    }, { status: 422 })
  }

  // ── Persistent feedback: every "what was missing" note this user
  // has ever typed into the Rewrite modal. These accumulate over time
  // and apply to every new generation — the AI keeps learning what
  // this user actually wants.
  //
  // Sprint 3 (2026-06-09): prefer the DISTILLED feedback when available.
  // lib/feedback-distill.ts collapses the raw notes into a deduplicated,
  // weighted rule set cached on brand_profiles.distilled_feedback — so
  // "make the intro shorter" × 5 becomes ONE strong rule instead of 5
  // redundant lines. Falls back to the raw notes when no distilled cache
  // exists yet (new users, or pre-migration). The distilled text is a
  // bullet list; split it into lines (stripping the "- " prefix) so it
  // renders cleanly as the numbered standing-feedback list downstream.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const distilledFeedbackRaw = ((brand as Record<string, unknown> | null)?.distilled_feedback as string | null | undefined)?.trim() || ''
  let persistentFeedback: string[]
  if (distilledFeedbackRaw) {
    persistentFeedback = distilledFeedbackRaw
      .split('\n')
      .map(l => l.replace(/^\s*[-•*]\s*/, '').trim())
      .filter(s => s.length > 0)
      .slice(0, 10)
  } else {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: feedbackRows } = await supabase
      .from('blog_posts')
      .select('last_rewrite_feedback,published_at')
      .eq('user_id', ownerId)
      .not('last_rewrite_feedback', 'is', null)
      .order('published_at', { ascending: false, nullsFirst: false })
      .limit(8)
    persistentFeedback = (feedbackRows as Array<{ last_rewrite_feedback: string | null }> | null)
      ?.map(r => (r.last_rewrite_feedback || '').trim())
      .filter(s => s.length > 0)
      .slice(0, 8) ?? []
  }

  // Sprint 3 Part 2: fold in the IMPLICIT edit-pattern rules learned from the
  // diff between our drafts and the creator's edited WordPress versions
  // (lib/edit-learning.ts → brand_profiles.edit_pattern_feedback). Same bullet
  // format as distilled_feedback; appended so BOTH the explicit Rewrite notes
  // and the implicit edit signal shape every new draft. Capped so it stays tight.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const editPatternRaw = ((brand as Record<string, unknown> | null)?.edit_pattern_feedback as string | null | undefined)?.trim() || ''
  if (editPatternRaw) {
    const editRules = editPatternRaw
      .split('\n')
      .map(l => l.replace(/^\s*[-•*]\s*/, '').trim())
      .filter(s => s.length > 0)
      .slice(0, 6)
    persistentFeedback = [...persistentFeedback, ...editRules].slice(0, 14)
  }

  // ── Voice anchors: pull the user's 2 most-recently-published posts
  // so Claude can match their voice on every new generation. This is
  // the feedback loop — the more they ship, the more "them" each new
  // draft sounds. Excluded: the post being rewritten (would self-
  // mirror) and posts without content. Shortened to ~1200 chars each
  // to keep the prompt budget reasonable.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  // nullsFirst: false is doing real work here. published_at is nullable with no
  // database default, and Postgres sorts NULLs FIRST on `desc`, so a single
  // published row without a date would take both of these two slots and keep
  // them. Every draft this creator ever generated afterwards would be voice
  // matched against that one post, and nothing on screen would say so.
  const { data: priorRows } = await supabase
    .from('blog_posts')
    .select('title,content,video_id')
    .eq('user_id', ownerId)
    .eq('status', 'published')
    .neq('video_id', videoId)
    .order('published_at', { ascending: false, nullsFirst: false })
    .limit(2)
  // The shapes this creator recently shipped, so the planner can avoid handing
  // them another one. Separate query from priorExamples on purpose: that one is
  // two PUBLISHED posts used as voice anchors, this one wants a wider window and
  // counts drafts too, because a draft's shape is already spoken for.
  //
  // A failure here must not block generation. An empty list means the plan is
  // varied but unchecked, which is strictly better than no post, and the column
  // is nullable so every post written before migration 341 simply has nothing to
  // contribute rather than a guessed value.
  let recentStructures: string[] = []
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: sigRows } = await (supabase as any)
      .from('blog_posts')
      .select('structure_signature')
      .eq('user_id', ownerId)
      .not('structure_signature', 'is', null)
      .neq('video_id', videoId)
      .order('created_at', { ascending: false })
      .limit(12)
    recentStructures = ((sigRows ?? []) as Array<{ structure_signature: string | null }>)
      .map(r => r.structure_signature)
      .filter((s): s is string => !!s)
  } catch { /* no signatures yet, so nothing to avoid */ }

  const priorExamples = (priorRows as Array<{ title: string; content: string }> | null)?.map(p => ({
    title: p.title,
    // Strip WP blocks + HTML tags so the example reads as the prose
    // Claude originally produced, not a wall of markup.
    excerpt: (p.content || '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1200),
  })).filter(ex => ex.excerpt.length > 100) ?? []

  // ── Internal-link candidates (SEO #15): the user's recent published posts
  // with a public URL. We score these by topical overlap against the new post
  // AFTER it's written and surface the best 2–3 as a "Related reviews" block —
  // real topical internal linking, not random related. Best-effort.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: linkRows } = await supabase
    .from('blog_posts')
    .select('title,wordpress_url,seo_keyword,post_type,content')
    .eq('user_id', ownerId)
    .eq('status', 'published')
    .neq('video_id', videoId)
    .not('wordpress_url', 'is', null)
    .order('published_at', { ascending: false, nullsFirst: false })
    .limit(20)
  // Include a stripped content snippet + post_type so the topical matcher has
  // body-text and type signal to score on, not just title overlap (which is
  // too narrow when many posts have no seo_keyword and short titles).
  const stripSnippet = (html: string | null | undefined): string => {
    if (!html) return ''
    return String(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 800)
  }
  const linkCandidates: LinkCandidate[] = (linkRows as Array<{ title: string; wordpress_url: string; seo_keyword: string | null; post_type: string | null; content: string | null }> | null)
    ?.filter(r => r.title && r.wordpress_url)
    .map(r => ({
      title: r.title,
      url: r.wordpress_url,
      keyword: r.seo_keyword,
      contentSnippet: stripSnippet(r.content),
      postType: r.post_type || undefined,
    })) ?? []

  // ── 5.9. Web product research — scrape the product/brand site the
  //         creator linked in the description for factual product info,
  //         the open-web equivalent of an Amazon scrape. The transcript
  //         still drives the voice; this just gives the writer real
  //         product facts. Creator/Pro/Admin (not Trial); best-effort.
  //
  //  COST (2026-06-12): SKIP this entirely for Amazon products. When we have an
  //  ASIN, §5.95 below already does ONE fetchProductFacts() and feeds the
  //  authoritative listing (title + bullets) to the writer — so the web search
  //  here was redundant AND expensive (it was the $28/mo, ~36k-input-tokens/call
  //  `blog_web_product_search` line). Only run it for NON-Amazon products
  //  (direct-store links) where we have no listing to fall back on.
  // ── 5.89. BUILD ON WHAT IS ALREADY WRITTEN (Seb, 2026-10-05). A post MVP
  //          already published about this product carries its researched
  //          facts. Handed to the writer as source material, it replaces the
  //          paid web research below, and the new post links back to it.
  const earlier = await earlierPostSource(supabase, user.id, body.basedOnPostId, 'This new post is about a different video, so take the angle this video takes.')
  let productResearch: string | null = null
  if (!earlier && !asinOverride && (tier === 'creator' || tier === 'pro' || tier === 'admin')) {
    const pUrl = firstProductUrl(rawDescription, site.wordpress_url ?? null)
    if (pUrl) {
      // HARD TIME BUDGET: research is best-effort enrichment, but the
      // fallback web_search can run 60–90s with no cap. Left unbounded it
      // starves the main generation of the function's 300s budget, so the
      // streamed Claude call gets cut off mid-flight ("terminated"). Cap the
      // whole research step; on timeout we proceed transcript-only.
      productResearch = await withTimeout(
        (async () => {
          let r = (await researchProductFromUrl(pUrl, rawTitle, { userId: user.id, tier })) || null
          // Direct fetch came back empty (JS-rendered / scraper-blocked page).
          // Fall back to web search by product name. Pricier, so only here.
          if (!r) r = (await researchProductByWebSearch(rawTitle, pUrl, { userId: user.id, tier })) || null
          return r
        })(),
        55000,
        null,
      )
    }
  }

  if (earlier) productResearch = productResearch ? `${productResearch}\n\n${earlier}` : earlier

  // ── 5.94. MVP's own product signals, for the writer.
  //
  // Price against its 90 day average and its record low, sales rank, rank
  // trend, monthly units. MVP has fetched and paid for this on every product it
  // touches for months and never sent a byte of it to the writer, which is why
  // a generated post had nothing on it that the Amazon listing did not already
  // have, and why Google kept declining to index them.
  //
  // Cache-first, so this costs nothing on a product MVP has already seen. The
  // row's age matters as much as its contents: lib/product-signals-brief.ts
  // refuses to make a present-tense claim off data it cannot date, so the
  // fetched_at timestamp is read alongside the numbers rather than assumed.
  //
  // Entirely best-effort. Keepa being down means a post without price context,
  // never a post that fails to generate.
  let keepaFacts: KeepaFacts | null = null
  let keepaFetchedAt: string | null = null
  if (asinOverride) {
    try {
      const admin = createAdminClient()
      const map = await fetchKeepaBasicsCached(admin, [asinOverride])
      const basic = map.get(asinOverride.toUpperCase())
      if (basic) {
        keepaFacts = {
          salesRank: basic.salesRank ?? null,
          salesRankAvg90: basic.salesRankAvg90 ?? null,
          salesRankCategory: basic.salesRankCategory ?? null,
          monthlySold: basic.monthlySold ?? null,
          priceNowCents: basic.priceNowCents ?? null,
          priceAvg90Cents: basic.priceAvg90Cents ?? null,
          priceLowestCents: basic.priceLowestCents ?? null,
        }
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: cacheRow } = await (admin as any)
          .from('keepa_product_cache')
          .select('fetched_at')
          .eq('asin', asinOverride.toUpperCase())
          .maybeSingle()
        keepaFetchedAt = cacheRow?.fetched_at ?? null
      }
    } catch (e) {
      console.log('[blog/generate] keepa signals unavailable', e instanceof Error ? e.message : e)
    }
  }

  // ── 5.95. Keyword research (Phase 2 — FREE). The Amazon seller already did
  //          the keyword research for us: the listing TITLE is packed with the
  //          highest-converting buyer search terms (strongest signal), the
  //          "about this item" bullets second. Mine those + validate real
  //          demand with FREE Amazon + Google autocomplete, and hand the writer
  //          a researched target keyword instead of letting it guess. Best-
  //          effort + time-boxed; on any failure the model derives its own
  //          keyword (prior behavior) so generation never blocks. No paid APIs,
  //          no user accounts (see lib/keyword-research.ts).
  let targetKeyword: string | null = null
  let supportingKeywords: string[] = []
  // Which search boxes confirmed the keyword (people type it), and from what:
  // said in the answer, so an unconfirmed keyword never reads as a confirmed one.
  let keywordResearch: { keyword: string | null; from: 'listing' | 'video'; confirmedBy: string[]; asked: number; answered: number } | null = null
  // The product the Amazon listing names, kept for the title check before publishing.
  let titleProduct: { brand: string | null; canonical: string | null } | null = null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let amazonStep: any = null
  if (asinOverride) {
    // ONE Amazon fetch, two jobs: (a) the AUTHORITATIVE product identity + specs
    // for the writer — the listing TITLE carries the real brand and the bullets
    // carry real specs; (b) the keyword-research seed. Best-effort + time-boxed;
    // on any failure we fall back to prior behavior (model derives everything).
    amazonStep = await withTimeout(
      (async () => {
        const product = await fetchProductFacts(asinOverride!).catch(() => null)
        if (!product?.title) return null
        const research = await researchKeyword({
          amazonTitle: product.title,
          amazonBullets: product.bullets,
          videoTitle: rawTitle,
          brandName: (brand as Record<string, unknown>).name as string | undefined,
          contentText: `${rawDescription.slice(0, 1500)}\n${transcript.slice(0, 4000)}`,
          admin: createAdminClient(),
        }).catch(() => null)
        return { product, research }
      })(),
      15000,
      null,
    )
    if (amazonStep?.product?.title) {
      titleProduct = deriveProductName(amazonStep.product.title as string)
      // Hand the writer the seller's listing as GROUND TRUTH for the product's
      // brand + specs. This is what stops the writer inventing a brand from a
      // generic transcript/web phrase (e.g. titling a PURRUGS mat "Muddy Mat").
      // It's the user's Amazon-listing rule applied to the BODY, not just the
      // keyword. Prepended so it leads the product info the writer reads — and
      // the title fact-check (§5.6) reads the same productResearch, so it gains
      // the real brand too.
      const a = amazonStep.product
      // Distil the keyword-stuffed listing title into a clean, searchable name
      // (brand + short core name) the writer should use in the title/H1/first
      // mention. Shoppers and Google match on "Xprite 42 LED Rooftop Beacon
      // Strobe Light Bar", not the 30-word listing. Same rule the from-link
      // route applies — see lib/product-name.ts.
      const pn = deriveProductName(a.title as string)
      const nameRules = pn.canonical
        ? [
            `PREFERRED PRODUCT NAME (use this exact string): "${pn.canonical}"`,
            pn.brand ? `Brand: "${pn.brand}" — never write it as "${pn.brand} Store"/"${pn.brand} Shop"; "Store"/"Shop"/"Official" is Amazon storefront scaffolding, not the brand.` : '',
            'NAMING RULES:',
            `- The blog title MUST contain "${pn.canonical}" plus a clickable angle — keep the whole title under ~65 chars.`,
            clickableTitleRulesForBlog(),
            `- The H1 and the FIRST in-body mention use the full "${pn.canonical}".`,
            pn.shortName ? `- After the first mention you may shorten to "${pn.shortName}" or the brand.` : '',
            '- Mention the full listing title verbatim at most ONCE (e.g. a specs line); never use it as the blog title or a heading.',
          ].filter(Boolean).join('\n')
        : ''
      const amazonFacts = [
        'AUTHORITATIVE PRODUCT LISTING (Amazon) — the exact item the affiliate link sells. Use THIS for the product\'s real brand + name; it overrides any generic descriptor the creator used on camera.',
        `Title: ${a.title}`,
        a.bullets.length ? `About this item:\n${a.bullets.map((b: string) => `- ${b}`).join('\n')}` : '',
        nameRules,
      ].filter(Boolean).join('\n')
      productResearch = productResearch ? `${amazonFacts}\n\n${productResearch}` : amazonFacts
    }
    if (amazonStep?.research?.primary) {
      targetKeyword = amazonStep.research.primary
      supportingKeywords = amazonStep.research.supporting
      console.log('[blog/generate] keyword research', { primary: targetKeyword, supporting: supportingKeywords })
    }
    if (amazonStep?.research) keywordResearch = { keyword: amazonStep.research.primary, from: 'listing', confirmedBy: amazonStep.research.confirmedBy, asked: amazonStep.research.asked, answered: amazonStep.research.answered }
  }
  // NO LISTING, ONLY THE VIDEO (Seb, 2026-10-20: "check the main keyword
  // against Google search suggestion ... It'll expand our reach"): the
  // video's topic, asked of Google's and Amazon's search boxes, kept only when
  // a box suggests it and it is about the video. Otherwise the writer picks
  // its own, as before, and the answer says no search confirmed one.
  if (!targetKeyword && !asinOverride) {
    const research = await withTimeout(researchKeyword({
      videoTitle: rawTitle,
      brandName: (brand as Record<string, unknown>).name as string | undefined,
      contentText: `${rawDescription.slice(0, 1500)}\n${transcript.slice(0, 4000)}`,
      admin: createAdminClient(),
    }).catch(() => null), 8000, null)
    if (research?.primary && research.confirmedBy.length) {
      targetKeyword = research.primary
      supportingKeywords = research.supporting
    }
    keywordResearch = { keyword: research?.primary && research.confirmedBy.length ? research.primary : null, from: 'video', confirmedBy: research?.confirmedBy || [], asked: research?.asked || 0, answered: research?.answered || 0 }
  }

  // ── 5.97. GSC feedback loop (Phase 3 — rebuilds only). When this video
  //          already has a LIVE post, Google Search Console knows the exact
  //          queries it ranks for. Feed the top ones back into the rewrite so
  //          striking-distance queries (pos 4-20) get worked into subheads/
  //          FAQs — the cheapest page-2 → page-1 push there is. Best-effort +
  //          time-boxed: any failure (GSC not connected, no data yet, slow
  //          API) silently degrades to the Phase-2-only behavior.
  let gscQueries: Array<{ query: string; position: number; impressions: number }> = []
  const livePostUrl = (existingForLimit as { wordpress_url?: string | null } | null)?.wordpress_url || null
  if (isRewrite && livePostUrl) {
    gscQueries = await withTimeout(
      (async () => {
        const { data: gscRow } = await (createAdminClient() as any)
          .from('integrations').select('gsc_property').eq('user_id', ownerId).maybeSingle()
        const property = (gscRow as { gsc_property?: string | null } | null)?.gsc_property
        if (!property) return []
        const token = await getValidGscToken(supabase, ownerId)
        if (!token) return []
        const end = new Date(); end.setDate(end.getDate() - 3)   // GSC ~3-day lag
        const start = new Date(); start.setDate(start.getDate() - 31)
        const ymd = (d: Date) => d.toISOString().slice(0, 10)
        const rows = await querySearchAnalytics(token, property, {
          startDate: ymd(start), endDate: ymd(end), dimensions: ['query'], page: livePostUrl, rowLimit: 25,
        })
        return rows
          .filter(r => (r.impressions ?? 0) >= 3 && r.keys?.[0])
          .sort((a, b) => (b.impressions ?? 0) - (a.impressions ?? 0))
          .slice(0, 8)
          .map(r => ({
            query: String(r.keys![0]),
            position: Math.round((r.position ?? 0) * 10) / 10,
            impressions: Math.round(r.impressions ?? 0),
          }))
      })(),
      8000,
      [] as Array<{ query: string; position: number; impressions: number }>,
    )
    if (gscQueries.length) {
      console.log('[blog/generate] gsc rebuild targeting', { post: existingForLimit?.id, queries: gscQueries.map(q => q.query) })
      // Populate the (previously dormant) post_seo.top_queries cache so the
      // SEO dashboard can show the same data without another GSC call.
      try {
        await supabase.from('post_seo').upsert({
          post_id: existingForLimit!.id,
          user_id: ownerId,
          top_queries: gscQueries,
        }, { onConflict: 'post_id' })
      } catch { /* non-fatal */ }
    }
  }

  // ── 6. Generate blog post with Claude ─────────────────────────────────────
  const claude = createClaudeService()
  let generated
  // MONEY-SAFETY (migration 149): on an async worker RETRY, reuse the Opus output
  // this job already produced instead of paying for a fresh generation. The
  // writer runs BEFORE the slow WP publish, so a publish-timeout retry used to
  // re-bill a full Opus generation (up to max_attempts times). If a prior attempt
  // checkpointed its output, load it and skip the writer entirely; only the cheap
  // post-processing + the publish re-run — which also frees the whole worker
  // budget for the publish so a slow-host post finally lands. serviceJobId is
  // null for interactive calls, so this is a pure no-op outside the queue.
  const checkpointGen = serviceJobId
    ? await loadJobCheckpoint(createAdminClient(), serviceJobId)
    : null
  if (checkpointGen) {
    console.log('[blog/generate] reusing checkpointed generation for job', serviceJobId, '(skipping Opus call)')
    // ── A POST THIS JOB ALREADY PUBLISHED IS NOT PUBLISHED AGAIN ────────────
    //
    // THE BUG THIS EXISTS FOR. A creator found three near-identical posts on
    // his site on two days running, a minute apart — and MVP's own database
    // held ONE row for each day. WordPress had three, we had one.
    //
    // max_attempts is 3. The checkpoint was written before the WP publish so a
    // retry would not re-pay for Opus, and NOTHING was written after it. So an
    // attempt that published successfully and then died on the way home (the
    // worker's abort, a failed blog_posts insert) was requeued, resumed from
    // the checkpoint, and created a SECOND post. Three attempts, three posts,
    // and the single surviving row is why nothing downstream ever noticed.
    //
    // existingWpPostId already means "update this post instead of creating
    // one". It was only ever populated from blog_posts.wordpress_post_id,
    // which on this path does not exist yet, precisely when it is needed most.
    const priorWpId = (checkpointGen as { __wpPostId?: unknown }).__wpPostId
    if (typeof priorWpId === 'number' && priorWpId > 0 && !existingWpPostId) {
      console.log('[blog/generate] job', serviceJobId, 'already published WP post', priorWpId, '— updating it instead of creating another')
      existingWpPostId = priorWpId
      existingIsThisJobsPost = true
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    generated = checkpointGen as any
  } else {
  try {
    generated = await claude.generateBlogPost(
      {
        name: (brand as Record<string, unknown>).name as string || '',
        author_name: (brand as Record<string, unknown>).author_name as string | null,
        tagline: (brand as Record<string, unknown>).tagline as string | null,
        website_url: (brand as Record<string, unknown>).website_url as string | null,
        niches: ((brand as Record<string, unknown>).niches as string[]) || [],
        tone: ((brand as Record<string, unknown>).tone as string[]) || [],
        post_length: (brand as Record<string, unknown>).post_length as string || 'medium',
        cta_style: (brand as Record<string, unknown>).cta_style as string || 'soft_recommendation',
        // Brand colors → the in-post CTA button is painted with secondary_color
        // (primary fallback) so each site's buy button matches its brand.
        primary_color: (brand as Record<string, unknown>).primary_color as string | null,
        secondary_color: (brand as Record<string, unknown>).secondary_color as string | null,
        affiliate_disclaimer: (brand as Record<string, unknown>).affiliate_disclaimer as string | null,
        writing_sample: (brand as Record<string, unknown>).writing_sample as string | null,
        author_bio: (brand as Record<string, unknown>).author_bio as string | null,
        target_audience: (brand as Record<string, unknown>).target_audience as string | null,
        words_to_avoid: (brand as Record<string, unknown>).words_to_avoid as string | null,
        learn_profile: (brand as Record<string, unknown>).learn_profile,
        // Continually-learned voice fingerprint (migration 301). Undefined until
        // the column exists / the learner has run — a safe no-op in the prompt.
        voice_fingerprint: resolveVoiceFingerprint(
          brand as { voice_fingerprint?: string | null; channel_voice_fingerprints?: unknown },
          (video as Record<string, unknown>)?.channel_id as string | null,
        ),
        // 2026-06-08 (#14): opt-in "What we'd improve" section. Read from
        // brand_profiles.include_improvements_section (migration 110).
        // Falls back to false when the column is missing so the toggle is
        // opt-in by default.
        include_improvements_section: !!(brand as Record<string, unknown>).include_improvements_section,
        // 2026-06-09: per-brand section toggles (migration 111). Each
        // defaults to true when the column is missing OR when the value
        // is explicitly true — only an explicit false disables the section.
        // This preserves existing behavior for users who haven't yet
        // opted any sections out.
        include_quick_verdict: (brand as Record<string, unknown>).include_quick_verdict !== false,
        include_pros_cons:     (brand as Record<string, unknown>).include_pros_cons !== false,
        include_scorecard:     (brand as Record<string, unknown>).include_scorecard !== false,
        include_faq:           (brand as Record<string, unknown>).include_faq !== false,
      },
      {
        videoId: v.youtube_video_id as string,
        title: rawTitle,
        description: rawDescription,
        tags: (v as Record<string, string[]>).tags || [],
        transcript,
        asinOverride,
        affiliateUrlOverride,
        retailerLabelOverride: retailerLabel,
        productResearch,
        keepaFacts,
        keepaFetchedAt,
        targetKeyword,
        targetKeywordFrom: keywordResearch?.from ?? null,
        supportingKeywords,
        gscQueries,
      },
      // writerSeed: the A/B arm is hashed off the VIDEO id, not the user or the
      // clock, so a rewrite or a retry of the same post always lands in the same
      // arm. Otherwise a model that fails more often would quietly move its
      // failures into the other arm's results.
      { userId: user.id, tier: (wp?.tier as string) ?? null, writerSeed: videoId },
      isRewrite ? (rewriteFeedback?.trim() || null) : null,
      priorExamples,
      persistentFeedback,
      recentStructures,
    )
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : (errToMessage(err) || 'generation failed')
    await logFailure(supabase, user.id, videoId, 'blog_generation', rawMsg)
    // The raw cause is kept in logs (logFailure above) only — never returned to
    // the user. A transient network/timeout gets a retry-friendly nudge; every
    // other error maps through toUserMessage so no provider/billing/internal
    // detail can ever surface.
    const transient = /terminated|fetch failed|socket|ECONNRESET|aborted|network|timeout|overloaded|internal server error|^\s*5\d{2}\s*$|52\d|50[023]/i.test(rawMsg)
    const msg = transient
      ? 'That timed out partway through. It’s almost always temporary — please hit Retry.'
      : toUserMessage(err, 'Couldn’t generate the post just now. Please try again in a moment.')
    return NextResponse.json({ error: msg }, { status: 500 })
  }
    // Fresh generation succeeded → checkpoint the writer output NOW, before the
    // slow WP publish, so a publish-timeout retry reuses it instead of paying for
    // a whole new Opus generation (migration 149). Best-effort; never blocks.
    if (serviceJobId) await saveJobCheckpoint(createAdminClient(), serviceJobId, generated as unknown as Record<string, unknown>)
  }

  // ── 5.5. Hard-enforce the banned-word rule on every user-facing field.
  //         LLM instructions aren't a guarantee; this is the last line of
  //         defense before anything is published or persisted.
  // The year comes off the TITLE only, never the excerpt or the body: a year in
  // a sentence is legitimate and this is not the layer to touch it. Prompt
  // rules have never held for the other bans, and they did not hold for this
  // one either — a published post carried "(2026)" written by the model, with
  // no code anywhere appending it.
  generated.title = stripTitleYear(scrubBanned(generated.title))
  generated.excerpt = scrubBanned(generated.excerpt)
  // scrubAiHtml: strip ```html fence if Sonnet wrapped + replace every
  // em-dash with a comma. The user's hard rule, enforced at the
  // application boundary so it can't slip through the prompt.
  generated.content = scrubAiHtml(scrubBanned(generated.content))
  // Phase 2 / Track A SEO fields (may be absent on an older prompt parse).
  generated.metaDescription = scrubBanned(generated.metaDescription || '')
  generated.seoKeyword = scrubBanned(generated.seoKeyword || '')
  generated.imagePrompts = {
    hero: scrubBanned(generated.imagePrompts.hero),
    lifestyle: scrubBanned(generated.imagePrompts.lifestyle),
    setting: scrubBanned(generated.imagePrompts.setting),
  }

  // ── 5.6. Title identity fact-check (critical path — tiny, fast Haiku call) ──
  //         The title seeds the slug, the URL, and every section, so an invented
  //         product IDENTITY here (e.g. a plain water bottle titled "2-in-1 Water
  //         Bottle LED Lantern") poisons the whole post. Catch it BEFORE publish
  //         so we can also re-derive a clean slug — no live-URL churn later. The
  //         body fact-check (in after()) then strips any matching invented claims.
  //         Best-effort: factCheckTitle returns the original on any failure.
  try {
    const checkedTitle = scrubBanned(await claude.factCheckTitle(
      generated.title,
      transcript,
      productResearch,
      { userId: user.id, tier: (wp?.tier as string) ?? null },
    ))
    if (checkedTitle && checkedTitle.trim() && checkedTitle.trim() !== generated.title.trim()) {
      console.log('[blog-factcheck-title] corrected invented identity', { from: generated.title, to: checkedTitle.trim() })
      generated.title = checkedTitle.trim()
      // Re-derive the slug from the corrected title so no invented term
      // (e.g. "lantern") leaks into the URL/slug.
      const reslug = generated.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')
        .slice(0, 60)
      if (reslug) generated.slug = reslug
    }
  } catch { /* non-fatal — keep the generated title/slug */ }

  // ── 6. Clean any vestigial placeholders (the prompt no longer emits
  //        these, but strip defensively in case an old prompt variant does) ─
  let content = generated.content
    .replace('{{LIFESTYLE_IMAGE}}', '')
    .replace('{{SETTING_IMAGE}}', '')

  // Deterministic voice-betrayal scrub — drops paragraphs that violate the
  // "you ARE the person in the video" rule (the prompt forbids these but the
  // model occasionally slips past). Belt-and-suspenders so the WP publish
  // below never ships an article with "from what we see in the video…" or
  // "watch the full video before deciding…" filler.
  {
    const channelUrl = ((brand as Record<string, unknown> | null)?.youtube_channel_url as string | null) ?? null
    const scrub = scrubVoicePatterns(content, { channelUrl, ownVideo: true })
    content = scrub.content
    if (scrub.paragraphsRemoved + scrub.phrasesRewritten + scrub.handlesWrapped > 0) {
      console.log(`[blog/generate] voice scrub: dropped ${scrub.paragraphsRemoved} paragraph(s), rewrote ${scrub.phrasesRewritten} phrase(s), wrapped ${scrub.handlesWrapped} @handle(s)`)
    }
  }

  // Haiku self-check pass — last line of defence against catalogue-level
  // style tics that slip past the writing-time prompt: "nobody talks about",
  // "small thing but matters", "I don't throw that word around lightly",
  // "like genuinely ___" compounds, em-dash in headings, conclusion
  // crescendos, "Some users…" hedges. Costs ~$0.001/post; ships the
  // original content unchanged on any failure (defensive — this is polish,
  // not a hard gate).
  try {
    const selfCheck = await selfCheckBlogPost({
      content,
      productTitle: generated.title || '',
      ctx: { userId: user.id, tier: (wp?.tier as string) ?? null },
    })
    if (selfCheck.fixesApplied > 0) {
      console.log(`[blog/generate] self-check: applied ${selfCheck.fixesApplied}/${selfCheck.violations.length} fixes`,
        selfCheck.violations.map(v => ({ pattern: v.pattern, applied: v.applied })))
      content = selfCheck.content
    } else if (selfCheck.violations.length > 0) {
      // Haiku flagged violations but none of the `original` strings
      // matched verbatim — log so we can see what's drifting. Most
      // common cause: Haiku paraphrased the original instead of
      // copying the exact sentence.
      console.log(`[blog/generate] self-check: ${selfCheck.violations.length} flagged but 0 applied (paraphrase mismatch)`)
    }
    // RULE 11 directional signal: warn when the post ships with fewer
    // than 3 product-specific numbers. Doesn't block publish — some
    // transcripts genuinely lack measurable specs — but lets us spot
    // posts where the model didn't bother to surface what was there.
    if (selfCheck.numbersDetected < 3) {
      console.warn(`[blog/generate] self-check: only ${selfCheck.numbersDetected} product-specific number(s) in post (RULE 11 target = 3). Either transcript lacked specs or model didn't surface them.`)
    } else {
      console.log(`[blog/generate] self-check: ${selfCheck.numbersDetected} product-specific numbers detected`)
    }
    // Persist the check results for /admin/blog-quality so trends are
    // visible across the catalogue. Best-effort write — a failed insert
    // never blocks the post. Uses admin client because the table's
    // user-context insert policy isn't set up (avoid leaking RLS surface
    // for a write-only telemetry row).
    try {
      const base = {
        user_id: user.id,
        video_id: videoId,
        violations_found: selfCheck.violations.length,
        fixes_applied: selfCheck.fixesApplied,
        numbers_detected: selfCheck.numbersDetected,
        // Pattern labels Haiku returned — already short strings like
        // "ai-emphasis-defense" or "em-dash heading". Cap at 20 to
        // avoid runaway arrays from a misbehaving Haiku response.
        violation_patterns: selfCheck.violations.slice(0, 20).map(v => v.pattern || 'unknown'),
      }
      // WHICH MODEL WROTE THIS POST. This is what makes the writer trial
      // readable: violations and fixes are a per-post prose signal, and without
      // these two columns the arms are indistinguishable in the data.
      //
      // Added by migration 330, and written through a guarded retry because
      // PostgREST rejects the WHOLE insert when one named column is missing.
      // Until the migration is run, the unguarded version would lose the entire
      // telemetry row rather than just the arm label, which is the worse trade.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const admin = createAdminClient() as any
      const { error: insErr2 } = await admin.from('blog_quality_checks').insert({
        ...base,
        writer_model: generated.writerModel ?? null,
        writer_arm: generated.writerArm ?? null,
      })
      if (insErr2) {
        console.warn('[blog/generate] quality row without writer columns (run migration 330):', insErr2.message)
        await admin.from('blog_quality_checks').insert(base)
      }
    } catch (insErr) {
      console.warn('[blog/generate] failed to persist blog_quality_check:', insErr instanceof Error ? insErr.message : insErr)
    }
  } catch (err) {
    console.warn('[blog/generate] self-check threw — shipping unchanged:', err instanceof Error ? err.message : err)
  }

  // ── Holistic self-critique pass (Sprint 3, 2026-06-09) ───────────────────
  // The self-check above is a PATTERN matcher (11 enumerated tics). This pass
  // is an OPEN-ENDED harsh editor: it reads the whole post and rewrites the 3
  // weakest passages — flat verdicts, vague claims, generic "solid choice"
  // filler — the kind of weakness nobody pre-enumerated. Runs on Sonnet (a
  // critic should match the writer) but emits only targeted patches, so the
  // cost is ~half a cent per post. Modifies `content` in place BEFORE the WP
  // publish + blog_posts insert below, so its edits flow through naturally.
  // Best-effort: any failure ships the de-ticked text unchanged.
  try {
    const critique = await selfCritiqueBlogPost({
      content,
      productTitle: generated.title || '',
      maxEdits: 3,
      ctx: { userId: user.id, tier: (wp?.tier as string) ?? null },
    })
    if (critique.editsApplied > 0) {
      console.log(`[blog/generate] self-critique: applied ${critique.editsApplied}/${critique.edits.length} edits`,
        critique.edits.map(e => ({ weakness: e.weakness, applied: e.applied })))
      // Re-scrub — the critique rewrites can reintroduce banned voice/words.
      const channelUrlForRescrub = ((brand as Record<string, unknown> | null)?.youtube_channel_url as string | null) ?? null
      content = scrubVoicePatterns(scrubBanned(critique.content), { channelUrl: channelUrlForRescrub, ownVideo: true }).content
    } else if (critique.edits.length > 0) {
      console.log(`[blog/generate] self-critique: ${critique.edits.length} flagged but 0 applied (verbatim mismatch)`)
    }
  } catch (err) {
    console.warn('[blog/generate] self-critique threw — shipping unchanged:', err instanceof Error ? err.message : err)
  }

  // ── 6.1. Topical internal linking (SEO #15) — pick the 2–3 most relevant of
  //         the user's existing posts by token overlap and splice a "Related
  //         reviews" block before the FAQ. Skipped when nothing is relevant.
  try {
    const related = pickRelatedPosts(
      {
        title: generated.title,
        keyword: generated.seoKeyword || null,
        contentSnippet: content.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 800),
        postType: (generated as { postType?: string | null }).postType || null,
        tags: generated.tags || [],
        niches: ((brand as Record<string, unknown>).niches as string[]) || [],
        category: generated.category || null,
      },
      linkCandidates,
      3,
    )
    if (related.length > 0) {
      content = insertRelatedLinks(content, renderRelatedLinksBlock(related))
    }
  } catch { /* internal links are best-effort; never block generation */ }

  // (Reviewer Trust Block intentionally NOT injected here — it's rendered
  // by the MVP plugin via a the_content filter at request time. That way
  // every existing post gets the block immediately on plugin upgrade, AND
  // edits in /customize → Reviewer Trust Block apply instantly without
  // re-generating posts. See wp-plugin/mvpaffiliate-platform.php section 7b.)

  // ── 6.2. High-intent CTA strip immediately under the Quick Verdict.
  //         Single biggest click target on the page — shown before the reader
  //         has to scroll past the verdict bullets. Colors + copy switch
  //         based on whether the affiliate URL points at Amazon vs. a direct
  //         brand link, and we always render an above-the-fold disclaimer.
  //         Idempotent — safe on rebuild (won't double-stack).
  try {
    if (productUrl) {
      // The ASIN decides this, not the URL. productUrl is the creator's CLOAKED
      // link (Passport, geni.us, Bitly), and a cloaked link by definition does
      // not read as Amazon, so this regex said "not Amazon" for exactly the
      // creators MVP steers toward. The button then said "Get the best price
      // today" and the disclaimer said "the seller's website", on a link that
      // goes to Amazon: unclear placement under Associates policy 6(w), and the
      // "As an Amazon Associate we earn from qualifying purchases" line dropped
      // off the page with it. If we resolved an ASIN, it is Amazon.
      // A post that sells on Walmart says Walmart, whatever ASIN the title has.
      const stripIsAmazon = !retailerLabel && (!!effectiveAsin || /^https?:\/\/(www\.)?amazon\.[a-z.]+\//i.test(productUrl))
      content = injectPriceStrip(content, {
        affiliateUrl: productUrl,
        isAmazon: stripIsAmazon,
        retailerLabel,
        productName: (generated as { productName?: string | null }).productName || null,
        // Per-site CTA style: content-only "bring your own theme" sites can opt
        // for a plain themed text link instead of MVP's gradient button.
        ctaStyle: site.cta_style,
      })
    }
  } catch { /* price strip is best-effort; never block generation */ }

  // Weave the affiliate link into the body a few times (on the product name),
  // not just the CTA + price strip. Same helper the campaign/PartnerBoost paths
  // use. Idempotent (no-ops if the writer already placed >=2 inline links);
  // runs on both fresh generation and rebuilds (operates on the final content).
  try {
    if (productUrl) {
      // The product's own name first: the post title ("Can this vacuum...")
      // gave a one word anchor, and MVP linked the word "can" across the post.
      content = injectInlineAffiliateLinks(
        content,
        (generated as { productName?: string | null }).productName || titleProduct?.canonical || generated.title,
        productUrl,
        // An Amazon product's links carry MVP's mark for the "(Amazon
        // affiliate link)" note, short links included.
        { max: 3, amazon: !retailerLabel && (!!effectiveAsin || /^https?:\/\/(www\.)?amazon\.[a-z.]+\//i.test(productUrl)) },
      )
    }
  } catch { /* inline links are best-effort; never block generation */ }

  // ── 6.3. Multi-product enrichment. Many videos review SEVERAL products (a
  //         full routine, a haul, "my 5 favourites"). The steps above linked
  //         only the hero product; this links EVERY OTHER product reviewed —
  //         a contextual link on each one's first mention + a "Shop everything
  //         in this video" recap box — so the creator earns on all of them, not
  //         just one. No-op for single-product videos (nothing extra extracted).
  //         Best-effort: any failure leaves the single-product post untouched.
  try {
    const mpStyle = await getLinkStyle(supabase, ownerId)
    const mp = await enrichMultiProductLinks({
      content,
      transcript,
      videoTitle: rawTitle,
      primaryName: (generated as { productName?: string | null }).productName || null,
      primaryUrl: productUrl || null,
      // The store its row names: Walmart when the post sells there, Amazon for
      // an ASIN or an Amazon link, else what the link itself shows.
      primaryStore: retailerLabel || (effectiveAsin || /^https?:\/\/(www\.)?amazon\.[a-z.]+\//i.test(productUrl || '') ? 'Amazon' : null),
      amazonTag: wp?.amazon_associates_tag ?? null,
      geniuslinkKey: geniuslinkCreds(mpStyle, wp)?.key ?? null,
      geniuslinkSecret: geniuslinkCreds(mpStyle, wp)?.secret ?? null,
      linkStyle: mpStyle.style,
      bitlyToken: mpStyle.bitlyToken,
      userId: user.id,
      tier,
    })
    content = mp.content
    // The recap links get the same treatment the hero link has had since the
    // Gina case. Without this a post could carry eight plain Amazon links and
    // say nothing, which reads exactly like the link style being ignored.
    // The hero note wins when both fired: it is the link most people click.
    const mpNote = multiProductFallbackNote(mp)
    if (mpNote && !linkFallbackNote) linkFallbackNote = mpNote
  } catch { /* multi-product enrichment is best-effort; never block generation */ }

  // ── BRAND NAMES ARE NEVER ALTERED (lib/brand-spelling) ──────────────────
  // The text is written from the transcript, which spells a brand the way it
  // sounds (COOFANDY came out "Kofandi" in the title, the address, the text
  // and the shop list). The brand as Amazon lists it, from Keepa by the ASIN,
  // else the listing, is put back everywhere before anything is saved. After
  // the multi-product step so its shop list is covered, before the slug.
  let officialBrand: string | null = null
  if (effectiveAsin) {
    const ids = await withTimeout(fetchKeepaIdentity([effectiveAsin]), 8000, new Map())
    officialBrand = (ids.get(String(effectiveAsin).toUpperCase())?.brand || '').trim() || null
  }
  if (!officialBrand && titleProduct?.brand) officialBrand = titleProduct.brand
  const brandFixes = new Set<string>()
  const byBrand = (t: string | null | undefined): string => {
    if (!t || !officialBrand) return t || ''
    const r = fixBrandSpelling(t, officialBrand)
    r.replaced.forEach((x) => brandFixes.add(x))
    return r.text
  }
  if (officialBrand) {
    generated.title = byBrand(generated.title)
    content = byBrand(content)
    generated.excerpt = byBrand(generated.excerpt)
    generated.metaDescription = byBrand(generated.metaDescription)
    generated.seoKeyword = byBrand(generated.seoKeyword)
    if (!existingSlug && generated.slug) generated.slug = fixBrandInSlug(generated.slug, officialBrand)
    if (brandFixes.size) console.warn('[blog-generate] brand spelling put back to the listing', { brand: officialBrand, from: [...brandFixes] })
  }

  // Preserve the slug of any existing live WP post so rebuilds keep the same
  // URL (and the same Google indexing history). Only fall through to the
  // freshly-generated slug for genuinely new posts.
  // Only while the record still points at a post: a record unlinked from a
  // post it never should have had (the baskets video filed on the Jikasho
  // review) would otherwise carry that post's address into its new post, and
  // the adoption below would find the old post by it and overwrite it again.
  const slug = (existingForLimit?.wordpress_post_id ? existingSlug : null) || shortSlug(generated.slug, 60)

  // ── 7. Resolve tag IDs ────────────────────────────────────────────────────
  // Credentials come from `site` (multi-site resolver), not the legacy `wp`
  // bag. This is how we route a generate to a specific WordPress site when
  // siteId is provided in the body — the rest of `wp` (tier, amazon tag,
  // geniuslink keys) is still per-user, not per-site.
  const wpService = createWordPressService(
    site.wordpress_url,
    site.wordpress_username,
    site.wordpress_app_password,
    site.wordpress_api_token || undefined,
  )

  // ── 7.05. Auto in-body images are generated AFTER the response is sent
  //          (see the `after()` block near the end). They used to run here,
  //          on the critical path before publish — a deep post + several Fal
  //          images + WordPress media uploads could push the request past
  //          the 300s function limit (504). Now we publish the text post
  //          immediately with correct links, then splice images in via a
  //          follow-up updatePost, so a slow image stage can never fail the
  //          whole generation.

  let tagIds: number[] = []
  try {
    // Cap at 6 tags (was 10): fewer thin auto-generated tag archives for Google
    // to crawl. Tags are noindexed by the plugin (v1.0.64+) anyway; keeping the
    // count modest also trims crawl waste at the source.
    // Checked against the post (lib/post-tags): its confirmed keyword and
    // searches first, then the writer's tags that are about the post.
    tagIds = await wpService.resolveTagIds(postTags({ tags: generated.tags, title: generated.title, content: generated.content, keyword: generated.seoKeyword, supporting: supportingKeywords, max: 6 }))
  } catch (err) {
  }

  // ── 7.1. Resolve category — priority order:
  //         1. User's explicit pick on youtube_videos.selected_category
  //            (set via the dropdown next to "Generate post" on Content page)
  //         2. AI's pick from generated.category, if it matches a brand niche
  //         3. First brand niche as a fallback
  let categoryIds: number[] = []
  try {
    const niches = ((brand as Record<string, unknown>).niches as string[]) || []
    const userPick = ((video as Record<string, unknown>).selected_category as string | null)?.trim() || ''
    const aiPick = (generated.category || '').trim()
    // Find the niche label in a case-insensitive way so minor casing drift
    // ("home & kitchen" vs "Home & Kitchen") still resolves cleanly.
    const matched = userPick
      ? userPick // honor user pick verbatim — they may have picked outside niches
      : (niches.find(n => n.toLowerCase() === aiPick.toLowerCase()) || niches[0] || '')
    if (matched) {
      const catId = await wpService.createCategory(matched)
      categoryIds = [catId]
    }
  } catch { /* non-fatal */ }

  // ── 7.5. Sync author profile to WordPress (E-E-A-T #16) ───────────────────
  // Push display name + bio + website so the byline-linked author archive page
  // becomes a real author-authority page. Only what the user actually provided
  // (no fabrication). Social profiles ride along in each post's Person schema.
  const authorName = (brand as Record<string, unknown>).author_name as string | null
  const authorBio = (brand as Record<string, unknown>).author_bio as string | null
  const authorWebsite = (brand as Record<string, unknown>).website_url as string | null
  if (authorName || authorBio || authorWebsite) {
    try {
      await wpService.updateCurrentUserProfile({ displayName: authorName, bio: authorBio, url: authorWebsite })
    } catch { /* non-fatal */ }
  }

  // ── 7.9. Brand tags/keywords — inserted VERBATIM at the very top ─────────
  // Creators can enter up to 5 tags/keywords a brand asked them to include (the
  // input next to the category dropdown on the Content page → youtube_videos
  // .brand_tags). We prepend them EXACTLY as typed at the very top of the
  // article — a deterministic string prepend, no LLM in the loop, so nothing
  // rewords them. Done AFTER all the scrub/critique/self-check passes so those
  // can't strip them, and before publish so every path (WP + the DB copy) ships
  // with them.
  try {
    const rawTags = ((video as Record<string, unknown>).brand_tags as string | null)?.trim() || ''
    if (rawTags) {
      const items = rawTags.split(',').map(t => t.trim()).filter(Boolean).slice(0, 5)
      if (items.length) {
        const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        // Rendered as rounded PILLS (like the theme's tag chips at the bottom of
        // a post) instead of a bare comma line, which read like debug output.
        // Inline styles so it looks right on ANY theme, incl. BYO. Deliberately
        // plain <span>s — NOT links, NOT WP post tags: tag archives are the thin
        // pages we just noindexed (tag-sprawl fix), and hashtags carry no SEO on
        // a blog. The tag TEXT stays verbatim in the HTML, which is what the
        // brand deal requires.
        const pill = (t: string) =>
          `<span style="display:inline-block;padding:4px 12px;margin:0 6px 6px 0;border-radius:999px;background:#f2f2f4;color:#4b4b50;font-size:0.8em;font-weight:600;line-height:1.4">${esc(t)}</span>`
        const line = items.map(pill).join('')
        content = `<!-- wp:paragraph {"className":"mvp-brand-tags"} -->\n<p class="mvp-brand-tags">${line}</p>\n<!-- /wp:paragraph -->\n\n${content}`
      }
    }
  } catch { /* non-fatal — publish without the tags line */ }

  // ── 7.95. Duplicate prevention (adopt-by-slug) ───────────────────────────
  // The same-video lookup above catches re-generating one video. It MISSES the
  // other duplicate paths: a different video reviewing the SAME product (same
  // title → same slug), or a lost blog_posts row while the WP post still lives.
  // Both otherwise publish a colliding "-2" that cannibalises the original in
  // search. So when we're about to create fresh, first check WP for a published
  // post already owning our slug — and if one exists, ADOPT it (update in place)
  // instead of making a duplicate. WordPress itself only ever lets one post own
  // a slug, so this matches its own model. createPost's 5-minute self-heal only
  // covers same-call retries; this covers the days-apart case.
  if (!existingWpPostId) {
    try {
      const owner = await wpService.findPublishedPostBySlug(slug)
      if (owner?.id) {
        // Never adopt a post that is another video's in MVP: updating it would
        // replace that video's review with this one. A second post on the same
        // product is a duplicate to tidy later; an overwritten one is lost.
        const { data: claimed } = await supabase.from('blog_posts')
          .select('id,video_id').eq('user_id', ownerId).eq('wordpress_post_id', owner.id)
          .neq('video_id', videoId).limit(1)
        if (claimed && claimed.length) {
          console.warn(`[blog-generate] slug "${slug}" is live as WP post ${owner.id}, which belongs to another video in MVP; creating a new post instead of adopting it`)
        } else {
          existingWpPostId = owner.id
          console.log(`[blog-generate] slug "${slug}" is already live (WP post ${owner.id}) — updating it in place instead of publishing a duplicate`)
        }
      }
    } catch { /* lookup failed — fall through to a normal create */ }
  }

  // Guarantee the mechanical SEO checks (answer-first lead + image alt) on the
  // final body before publish, so a review never lands with a fixable SEO gap.
  content = enforceSeoBasics(content, { title: generated.title, seoKeyword: generated.seoKeyword })

  // ── FACT-CHECK BEFORE PUBLISHING, NOT AFTER ────────────────────────────
  // It used to run in after(), once the post was already live, so a wrong
  // spec was public until the check caught up (and stayed public when it did
  // not run). Now it runs here whenever there is time, and the corrected text
  // is what publishes; the after() pass only runs when this one could not.
  let factCheckedPrePublish = false
  if (Date.now() - routeStartedAt < 400_000) {
    try {
      const checked = await claude.factCheckAndGuard(content, transcript, productResearch, { userId: user.id, tier: (wp?.tier as string) ?? null })
      factCheckedPrePublish = true
      if (checked && checked !== content) {
        const channelUrlForRescrub = ((brand as Record<string, unknown> | null)?.youtube_channel_url as string | null) ?? null
        content = scrubVoicePatterns(scrubBanned(checked), { channelUrl: channelUrlForRescrub, ownVideo: true }).content
      }
    } catch { /* not checked here; the after() pass tries once more */ }
  }

  // ── THE LINK, THE VIDEO AND THE POST ARE ABOUT THE SAME PRODUCT ─────────
  // Three things decide what a post is about: the product link (from the
  // video's description, or found by search), the video, and the text written
  // from the video. A baskets video whose description linked a car phone
  // holder published as a baskets review at a phone-holder address, selling
  // the phone holder. So, before publishing (lib/title-product):
  //   - the body never names the linked product: the link is not this
  //     video's product. The post is held as a draft with that reason, and
  //     the title is left alone (renaming it to the linked product would make
  //     a baskets article claim to be a phone-holder review).
  //   - the body names it but the title does not: the title is the thing that
  //     is wrong, and gets the title-vs-body correction, else the product's
  //     own name.
  let titleFix: { from: string; to: string; how: 'ai' | 'product-name' } | null = null
  let productMismatch: string | null = null
  if (titleProduct?.canonical) {
    const bodyText = content.replace(/<[^>]+>/g, ' ')
    const bodyNames = titleNamesProduct(bodyText, titleProduct).ok
    if (!bodyNames) {
      productMismatch = `The post MVP wrote from your video never mentions the product it links to (${titleProduct.canonical}). The link in the video's description, or the product MVP found for it, is probably for a different product. Check the link in the video's description, then generate again or publish this draft yourself.`
      console.warn('[blog-generate] linked product not in the post; holding', { product: titleProduct.canonical, title: generated.title })
    } else if (!titleNamesProduct(generated.title, titleProduct).ok) {
      const before = generated.title
      try {
        const fixed = scrubBanned(((await claude.factCheckTitleVsBody(generated.title, content, { userId: user.id, tier: (wp?.tier as string) ?? null })) || '').trim())
        if (fixed && titleNamesProduct(fixed, titleProduct).ok) { generated.title = fixed; titleFix = { from: before, to: fixed, how: 'ai' } }
      } catch { /* the product-name fallback below */ }
      if (!titleFix) { generated.title = plainProductTitle(titleProduct.canonical); titleFix = { from: before, to: generated.title, how: 'product-name' } }
      console.warn('[blog-generate] title did not name the product; corrected before publishing', titleFix)
    }
  }

  // ── THE QUALITY GATE ─────────────────────────────────────────────────────
  // What still reads as machine-written after every pass is counted (lib/
  // ai-tells). An auto-pilot post, which goes out with nobody looking, is
  // held as a WordPress draft when it has no first-hand source at all or
  // carries AI_TELL_HOLD_AT tells or more, and the reason is kept on the post
  // for the Content page to show with Publish anyway. A post the creator
  // generated themselves publishes as they asked; the count is kept either way.
  const tells = findAiTells(content)
  const heldReasons: string[] = []
  // Wrong product: held whoever pressed Generate, since publishing it would
  // sell a product the post is not about.
  if (productMismatch) heldReasons.push(productMismatch)
  if (body.autopilot === true) {
    const src = (generated as { experienceSource?: ExperienceSource }).experienceSource ?? null
    // NO WORDS FROM THE VIDEO: the writer marks every blog post as from the
    // creator's own video, so 'none' never came back and this hold never ran.
    // Whether a transcript was used is the real question.
    if (src === 'none' || !transcriptUsed) heldReasons.push('It has no first-hand source: no transcript from your video and no notes, so it could only be a research post, and an auto-pilot research post is the kind Google treats as mass-produced.')
    if (tells.length >= AI_TELL_HOLD_AT) heldReasons.push(`It still reads as machine-written in ${tells.length} places: ${tells.slice(0, 5).map((t) => t.kind.replace(/^word: /, '"') + (t.kind.startsWith('word: ') ? '"' : '')).join(', ')}.`)
  }
  // Never on a post that is already live (a rebuild or an adopted slug), whose
  // status the gate does not get to take back; always on this job's own retry.
  const heldForReview = heldReasons.length > 0 && (!existingWpPostId || existingIsThisJobsPost)

  // A REBUILD THAT WOULD PUT THE WRONG THING IN A LIVE POST IS REFUSED, not
  // published and not held (a live post cannot be taken back to a draft
  // unasked). Two ways it goes wrong:
  //   - the link and the text disagree (productMismatch above);
  //   - the post on file is about another product altogether: its address,
  //     made from its first title and never changed, shares nothing with this
  //     video's product or new title. That is a video attached to the wrong
  //     post, and rebuilding would replace that post with this one.
  if (existingWpPostId && !existingIsThisJobsPost) {
    const onFile = (existingForLimit?.wordpress_url as string | null) || null
    if (productMismatch) {
      return NextResponse.json({ error: `${productMismatch} Your live post${onFile ? ` at ${onFile}` : ''} was left as it was.` }, { status: 409 })
    }
    const fileSlug = existingSlug || slugOfUrl(onFile) || ''
    if (fileSlug && fileSlug.split('-').filter((w) => w.length >= 3).length >= 2
      && titleFitsSlug(generated.title, fileSlug) === 0
      && !(titleProduct && titleNamesProduct(fileSlug.replace(/-/g, ' '), titleProduct).ok)) {
      return NextResponse.json({
        error: `This video is linked to the post at ${onFile || fileSlug}, which is about something else, so it was not rebuilt and nothing was changed. Generate this video as a new post, or fix which post it is linked to.`,
      }, { status: 409 })
    }
  }

  // HOW IT WAS MADE, SAID ON THE POST; NO HASHTAG BLOCK (lib/post-provenance).
  content = stripHashtagBlock(content)
  content = withProvenanceNote(content, (generated as { experienceSource?: ExperienceSource }).experienceSource ?? null, authorName)
  // On a review from the creator's own video, their disclosure may not claim
  // it was never tested (lib/post-provenance scrubDisclosureTestingClaims).
  {
    const src = (generated as { experienceSource?: ExperienceSource }).experienceSource ?? null
    if (src === 'video' || src === 'own-video') content = scrubDisclosureTestingClaims(content)
  }

  // EVERY AFFILIATE LINK CARRIES rel="sponsored" BEFORE IT IS PUBLISHED.
  //
  // Every link MVP constructs already did. That is a claim about the code
  // paths we know about, and this body is assembled from several of them plus
  // prose written by a model. "Every link we build is tagged" and "every link
  // in the published post is tagged" are different statements, and only the
  // second is what somebody means when they say the posts are compliant.
  // Sweeping the finished HTML once is what makes the second one true.
  {
    const before = untaggedAffiliateLinks(content)
    content = ensureSponsoredRel(content)
    if (before > 0) {
      console.warn(`[blog] tagged ${before} affiliate link(s) that reached the final body without rel="sponsored"`)
    }
  }

  // A held post goes to WordPress as a draft, whatever was asked.
  if (heldForReview) wpStatus = 'draft'

  // The brand once more, on the final text: steps after the first pass (the
  // title correction, the notes) can bring the heard spelling back.
  if (officialBrand) { content = byBrand(content); generated.title = byBrand(generated.title) }

  // A REBUILD WRITES TO THE POST MVP HAS ON FILE, AND ONLY THAT ONE. The number
  // came from blog_posts, and filed under the wrong site it names another post
  // there: the rebuild would replace a stranger post's title and body. Checked
  // against the address on file before anything is written (lib/post-site).
  // Numbers that came from this job's own earlier attempt or from the slug
  // adoption above were just read from this site, so they are not rechecked.
  if (existingWpPostId && !existingIsThisJobsPost && existingWpPostId === (existingForLimit?.wordpress_post_id ?? null) && existingForLimit?.wordpress_url) {
    const same = await checkSamePost(wpService, existingWpPostId, existingForLimit.wordpress_url as string)
    if (!same.ok) {
      return NextResponse.json({ error: `${same.error} Nothing was published. Pick the site this post is on in the site picker, then rebuild.` }, { status: 409 })
    }
  }

  // ── 8. Publish text post to WordPress ────────────────────────────────────
  // For posts that already exist on WP (legacy posts attached via
  // /api/blog/attach-video, or any prior generate run on the same video) we
  // PATCH the live post in place so the URL + Google indexing history don't
  // reset. Slug is intentionally left alone in the update path even if WP
  // would accept a new one — that's the whole point of preserving it.
  let wpPost
  try {
    if (existingWpPostId) {
      // Rebuilds preserve the live URL + indexing history — the existing
      // status is whatever the user already had (publish or otherwise).
      // We don't override status on rebuilds even when a schedule is
      // present: scheduling a REGENERATE of a live post would be
      // surprising. If you need that, use a fresh post.
      try {
        wpPost = await wpService.updatePost(existingWpPostId, {
          title: generated.title,
          content,
          excerpt: generated.excerpt,
          // A LIVE POST'S STATUS IS THE CREATOR'S. This sent 'publish' on
          // every rebuild, so a held draft went live unreviewed and a post
          // scheduled for next week went out today. Only this job's own post
          // (an earlier attempt of it) gets the status it was asked for.
          ...(heldForReview ? { status: 'draft' as const } : existingIsThisJobsPost ? { status: wpStatus, ...(wpStatus === 'future' && scheduledForIso ? { date: scheduledForIso } : {}) } : {}),
          tags: tagIds,
          categories: categoryIds,
        })
      } catch (err: unknown) {
        // The stored wordpress_post_id no longer exists on WP — the post was
        // deleted on the site (or the DB drifted), so WP returns 404
        // rest_post_invalid_id "Invalid post ID". Don't fail the whole
        // generation: fall back to creating a FRESH post. The blog_posts upsert
        // below repoints wordpress_post_id to the new one (self-healing), and
        // the thumbnail/backlink steps now treat it as fresh (existingWpPostId
        // cleared). This was the #1 cause of "Internal Server Error" on
        // re-generates against a deleted post.
        const m = err instanceof Error ? err.message : String(err)
        // An admin repair never makes a new post (app/api/admin/rebuild-posts).
        if (isRepair && /rest_post_invalid_id|invalid post id|"status":\s*404/i.test(m)) {
          return NextResponse.json({ error: 'The post is no longer on the site (WordPress says it does not exist), so the repair made nothing.', reason: 'repair_post_gone' }, { status: 409 })
        }
        if (/rest_post_invalid_id|invalid post id|"status":\s*404/i.test(m)) {
          console.warn(`[blog-generate] stored WP post ${existingWpPostId} is gone — creating fresh instead:`, m)
          existingWpPostId = null
          wpPost = await wpService.createPost({
            title: generated.title,
            slug,
            content,
            excerpt: generated.excerpt,
            status: wpStatus,
            ...(wpStatus === 'future' && scheduledForIso ? { date: scheduledForIso } : {}),
            tags: tagIds,
            categories: categoryIds,
            comment_status: 'closed',
            ping_status: 'closed',
          })
        } else {
          throw err // a real WP error (auth / 403 WAF / etc.) — keep failing loudly
        }
      }
    } else {
      // Fresh post — honor the requested wpStatus. 'future' requires a
      // `date` field (the scheduled publish time); 'draft' and 'publish'
      // both ignore it. wpService.createPost passes `date` straight to
      // the WP REST `date` field, which WP interprets in the site's
      // timezone — we send ISO 8601 with a Z (UTC) so there's no
      // ambiguity. The MVP plugin records it in the post's post_date
      // column and WP's internal cron handles the flip.
      wpPost = await wpService.createPost({
        title: generated.title,
        slug,
        content,
        excerpt: generated.excerpt,
        status: wpStatus,
        ...(wpStatus === 'future' && scheduledForIso ? { date: scheduledForIso } : {}),
        tags: tagIds,
        categories: categoryIds,
        comment_status: 'closed',
        ping_status: 'closed',
      })
      // THE MOMENT WordPress accepts it, before anything else can fail. Every
      // line between here and the blog_posts insert is a chance for this
      // attempt to die, and without this the retry makes another post.
      // Merged onto the existing checkpoint so the writer output it already
      // holds is not lost, which would re-bill the Opus call.
      if (serviceJobId && wpPost?.id) {
        await saveJobCheckpoint(createAdminClient(), serviceJobId, {
          ...(generated as unknown as Record<string, unknown>),
          __wpPostId: wpPost.id,
        })
      }
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : (errToMessage(err) || 'WordPress publish failed')
    await logFailure(supabase, user.id, videoId, 'wp_publish', msg)
    return NextResponse.json({ error: msg }, { status: 500 })
  }

  // Fire IndexNow (Bing / Copilot / Yandex) for near-instant crawling of the new
  // URL — fire-and-forget so a slow or rejected ping NEVER blocks the response.
  // Google doesn't participate; the daily GSC sweep covers Google.
  // Multi-site: ping the SPECIFIC site's IndexNow key (each WP install has
  // its own key). Pass effectiveSiteId so a Wine-blog post pings Wine's key.
  // SKIP when scheduled — the URL isn't live yet (status=future or draft).
  // For wp-native: WP's own cron will publish at the scheduled time; we
  // don't currently re-ping IndexNow then (a follow-up could subscribe to
  // WP's transition_post_status hook).
  // For draft-flip: the cron worker will fire IndexNow when it flips the
  // post to publish.
  // A held draft is not live either: no ping until it is published.
  if (!isScheduled && !heldForReview) {
    void pingIndexNowForUrl(supabase, ownerId, wpPost.link, effectiveSiteId).catch(() => {})
  }

  // ── 8.5. Upload YouTube thumbnail as featured image ───────────────────────
  // Skip for rebuilds on legacy WP posts — the creator already has a featured
  // image they hand-picked, and the rebuild's value is the body rewrite, not
  // a thumbnail swap. (Fresh generates still get the YT thumb as featured.)
  const youtubeVideoId = (v as Record<string, unknown>).youtube_video_id as string
  // Optional per-video custom blog hero the creator uploaded on the Library
  // card. When present it overrides the YouTube thumbnail as the featured
  // image. Either way the hero is set as featured_media ONLY — never inserted
  // into the article body, because the post already embeds the YouTube video
  // and a duplicate image at the top would be redundant.
  const customBlogThumb = ((v as Record<string, unknown>).blog_thumbnail_url as string | null)?.trim() || null
  // MVP's own copy, for a video YouTube has no public thumbnail for yet.
  const storedThumb = ((v as Record<string, unknown>).thumbnail_url as string | null)?.trim() || null
  // Surfaced in the response (below) so a blocked thumbnail is VISIBLE instead
  // of vanishing. If the host rejects the media upload (WAF/security plugin
  // blocking /wp/v2/media, or the connected WP user losing the upload_files
  // capability), the old code swallowed it and published a thumbnail-less post
  // with zero signal — invisible for days (see jdtheot.com, 2026-07). We now
  // retry once, then flag it; /api/blog/reattach-thumbnails heals the backlog
  // once the host is unblocked.
  let thumbnailBlocked = false
  // A post that already exists on WordPress used to skip this step outright.
  // That is right for a rebuild of a post with a hand-picked image, and wrong
  // for the two cases that leave a post with NO image: an attempt that
  // published and then ran out of time (the retry reuses the saved post id),
  // and a post adopted by its slug. Autopilot published posts with no
  // thumbnail and no flag that way. So an existing post is asked: no featured
  // image (0) means set one now. "Could not tell" (null) leaves it alone, as
  // before, rather than replacing an image that may be there.
  let attemptThumb = !existingWpPostId
  if (existingWpPostId) {
    const current = await wpService.getFeaturedMedia(wpPost.id).catch(() => null)
    attemptThumb = current === 0
    if (attemptThumb) console.warn('[blog-thumbnail] existing post has no featured image; setting it now', { ownerId, wpPostId: wpPost.id })
  }
  if (attemptThumb) {
    // One upload+attach attempt. CRITICAL: preserve the WP status from
    // createPost. When the post was created as 'future' (wp-native scheduling)
    // or 'draft' (draft-flip), hardcoding 'publish' here would force the post
    // live immediately, breaking the schedule. For 'future' status, re-send
    // `date` so WordPress doesn't reset the scheduled timestamp (a REST PATCH
    // without a date on a future post can drift post_date to "now" on some WP
    // versions).
    const setFeaturedThumb = async (): Promise<void> => {
      const media = await uploadVideoThumbnail(wpService, { youtubeVideoId, customUrl: customBlogThumb, storedUrl: storedThumb })
      await wpService.updatePost(wpPost.id, {
        title: generated.title, slug, content, excerpt: generated.excerpt,
        // An existing post keeps its own status here too (see the rebuild above).
        ...(existingWpPostId && !existingIsThisJobsPost ? {} : {
          status: wpStatus,
          ...(wpStatus === 'future' && scheduledForIso ? { date: scheduledForIso } : {}),
        }),
        tags: tagIds, featured_media: media.id,
      })
    }
    try {
      await setFeaturedThumb()
    } catch {
      // Retry once — a single transient WAF rate-limit / write-pacing hiccup
      // is common on an image-heavy publish, and a short wait usually clears
      // it. This alone recovers the flaky cases for everyone.
      await new Promise((r) => setTimeout(r, 1500))
      try {
        await setFeaturedThumb()
      } catch (err) {
        // Still failing after a retry — the host is almost certainly rejecting
        // the media upload. Do NOT swallow it: log it (observable in prod) and
        // flag the response so the UI can tell the user + offer the re-attach.
        thumbnailBlocked = true
        let host = ''
        try { host = new URL(site.wordpress_url || '').host } catch { /* ignore */ }
        console.error('[blog-thumbnail] featured-image upload BLOCKED — post published without a thumbnail', {
          ownerId, wpPostId: wpPost.id, host,
          reason: (err instanceof Error ? err.message : String(err)).slice(0, 200),
        })
      }
    }
  }

  // ── 9. Save to blog_posts (upsert so re-generates update the WP post ID) ──
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: existingPost } = await supabase
    .from('blog_posts')
    .select('id,published_at')
    .eq('user_id', ownerId)
    .eq('video_id', videoId)
    .order('created_at', { ascending: false })
    .limit(1)
    // maybeSingle (not single) — first generate against a video has zero
    // rows in blog_posts. single() throws PGRST116 on the zero-row case,
    // which we logged but didn't act on, leaving existingPost undefined
    // implicitly. Switching to maybeSingle returns { data: null, error: null }
    // cleanly so the downstream "if (existingPost) update else insert"
    // logic actually works on fresh videos.
    .maybeSingle()

  // Extract the Geniuslink shortcode from the YouTube description so we can
  // tie it back to this post in /api/analytics/clicks. The link itself is
  // already created upstream (during generate-metadata) and lives in the
  // YouTube description; we just persist the code here for join purposes.
  const geniuslinkCode = extractGeniuslinkCode(
    (video as Record<string, unknown>).description as string | null | undefined,
  )

  const blogPayload = {
    user_id: ownerId,
    video_id: videoId,
    // When this post was last written: how the admin repair tells a rewrite
    // that finished after the worker stopped waiting from one that did not.
    updated_at: new Date().toISOString(),
    title: generated.title,
    slug,
    content,
    excerpt: generated.excerpt,
    // The shape this post was written to, so the next one can avoid it.
    // Stripped and retried below when the column is missing, same as the
    // schedule keys: PostgREST rejects the WHOLE statement when one named
    // column does not exist, so an un-migrated database would lose the post
    // rather than lose the signature.
    structure_signature: (generated as { structureSignature?: string }).structureSignature ?? null,
    // ── WHAT THE LINK ACTUALLY TURNED OUT TO BE ──────────────────────────────
    //
    // Read off the published URL, not off the setting. linkFallbackNote has
    // existed for a while and went exactly one place: the HTTP response, where
    // GenerateButton showed it as a 14-second toast. Scheduled and queued
    // generation has no browser at all, and schedule-publish parses four keys
    // out of that response and drops the rest, so for every post that was not
    // made with somebody watching, a downgrade was recorded nowhere.
    //
    // That is what let a credential bug run: two creators on the Geniuslink
    // style had every post since their keys were encrypted publish a plain
    // tagged Amazon link, their settings screen kept saying Geniuslink, and
    // nothing in the product disagreed. It was found by opening one of their
    // posts and hovering the button.
    //
    // styleOfUrl answers "what did they get", which is the only question a post
    // can answer honestly. Paired with the note, a downgrade is now a row.
    link_style_used: styleOfUrl(affiliateUrlOverride) ?? null,
    link_fallback_note: linkFallbackNote,
    // The blog_posts.status column is the MVP-side lifecycle, separate
    // from the WP-side status. We use 'published' even for scheduled
    // posts so the Library's status='published' filter still picks them
    // up — the "is it live yet?" question is answered by scheduled_for
    // being in the past, not by this column. (Previously we considered
    // a separate 'scheduled' status here, but it would have required
    // touching every status='published' filter in the codebase. The
    // scheduled_for column does the same job without the blast radius.)
    status: 'published',
    wordpress_post_id: wpPost.id,
    wordpress_url: wpPost.link,
    // Set ONLY when the generate call was scheduled (scheduleMode +
    // scheduledFor were on the body). Live publishes leave both at null.
    // The Library reads scheduled_for to render the "Scheduled · X" pill
    // and to hide the Schedule/Publish-to-all buttons on rows that are
    // already queued.
    // A held draft carries no schedule: the draft-flip cron publishes any
    // draft whose time has come, which would release it unreviewed.
    ...(isScheduled && scheduledForIso && !heldForReview
      ? {
          scheduled_for: scheduledForIso,
          schedule_mode: scheduleMode,
        }
      : {}),
    // Tag the post with the wordpress_sites row it was published to so
    // /content can show "Wine Reviews" badges and per-site filters. Skip
    // the 'legacy' sentinel (Phase-3 bridge): that means the user is still
    // on legacy integrations.wordpress_* with no wordpress_sites row yet,
    // and writing 'legacy' to a uuid column would error.
    ...(site.site_id !== 'legacy' ? { wordpress_site_id: site.site_id } : {}),
    // The model that really wrote it (lib/blog-writer), not a fixed label: this
    // said Opus 4.8 through two writer changes.
    ai_model: generated.writerModel ?? 'unknown',
    generation_prompt_version: 'v3.0',
    // THE FIRST PUBLICATION STAYS THE FIRST PUBLICATION. A rebuild used to
    // stamp now here, and this value is the schema's datePublished, so every
    // rebuild told search engines the post was brand new while WordPress kept
    // its real date. A rebuild is a modification, said as dateModified.
    published_at: ((existingPost as { published_at?: string | null } | null)?.published_at) || new Date().toISOString(),
    // Record the thumbnail-upload outcome, but ONLY when this run attempted the
    // upload (a fresh generate, or an existing post found with no image).
    // Runs that skipped it must not clobber a prior post's flag. Cleared by the re-attach
    // heal once the image finally lands.
    ...(attemptThumb ? { thumbnail_blocked: thumbnailBlocked } : {}),
    image_prompts: generated.imagePrompts,
    ...(geniuslinkCode ? { geniuslink_code: geniuslinkCode } : {}),
    // Track rewrite usage so the next attempt on the same post can be
    // blocked (Pro gets one AI rewrite per post). Only mutate these
    // fields when this *is* a rewrite — fresh generations leave them
    // at the defaults (0 / null).
    // An admin repair is ours to pay for, so it does not use up one of the
    // creator's rebuilds of this post.
    ...(isRewrite && !isRepair
      ? {
          // Increment (not set) so the 3-per-post rebuild cap actually counts up.
          rewrite_count: ((existingForLimit?.rewrite_count as number) ?? 0) + 1,
          last_rewrite_feedback: rewriteFeedback?.trim() || null,
        }
      : {}),
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ep = existingPost as any
  let savedPost
  // `scheduled_for` + `schedule_mode` were added in migration 104. The
  // supabase-generated types haven't been regenerated yet, so an `as any`
  // cast on the table reference bypasses the strict shape check. Drop the
  // cast after `npx supabase gen types` runs.
  //
  // Defensive retry 2026-06-07: if the DB doesn't have migration 104 yet,
  // the insert fails with "column does not exist" on scheduled_for /
  // schedule_mode. Retry once without those keys so the schedule still
  // works (the post gets generated, the Library badge just won't appear
  // until the migration is run + page reloads).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const stripScheduleKeys = (p: any) => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { scheduled_for, schedule_mode, thumbnail_blocked, structure_signature,
      link_style_used, link_fallback_note, ...rest } = p
    return rest
  }
  // Also matches thumbnail_blocked (migration 177) — same drift safety net: if a
  // DB hasn't run the migration yet, strip the optional column and retry so the
  // post still saves (the flag just won't persist until the migration runs).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const isMissingColumn104 = (err: any) =>
    err && typeof err.message === 'string' && /column .* (scheduled_for|schedule_mode|thumbnail_blocked|structure_signature|link_style_used|link_fallback_note).* does not exist/i.test(err.message)
  if (ep?.id) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let { data, error: upErr } = await (supabase as any)
      .from('blog_posts')
      .update(blogPayload)
      .eq('id', ep.id)
      .select()
      .single()
    if (upErr && isMissingColumn104(upErr)) {
      console.warn('[blog-generate] migration 104 not applied, retrying update without scheduled_for/schedule_mode')
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const retry = await (supabase as any)
        .from('blog_posts')
        .update(stripScheduleKeys(blogPayload))
        .eq('id', ep.id)
        .select()
        .single()
      data = retry.data
      upErr = retry.error
    }
    if (upErr) {
      console.error('[blog-generate] blog_posts update failed', upErr.message)
      await logFailure(supabase, user.id, videoId, 'blog_generation', `blog_posts update: ${upErr.message}`)
      return NextResponse.json({ error: `Failed to save post record: ${upErr.message}` }, { status: 500 })
    }
    savedPost = data
  } else {
    // Insert with the same defensive retry as the update branch above —
    // gracefully degrade if migration 104 isn't applied yet.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let { data, error: insErr } = await (supabase as any)
      .from('blog_posts')
      .insert(blogPayload)
      .select()
      .single()
    if (insErr && isMissingColumn104(insErr)) {
      console.warn('[blog-generate] migration 104 not applied, retrying insert without scheduled_for/schedule_mode')
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const retry = await (supabase as any)
        .from('blog_posts')
        .insert(stripScheduleKeys(blogPayload))
        .select()
        .single()
      data = retry.data
      insErr = retry.error
    }
    if (insErr) {
      console.error('[blog-generate] blog_posts insert failed', insErr.message)
      await logFailure(supabase, user.id, videoId, 'blog_generation', `blog_posts insert: ${insErr.message}`)
      return NextResponse.json({ error: `Failed to save post record: ${insErr.message}` }, { status: 500 })
    }
    savedPost = data
  }

  // ── THE SCHEDULE'S CASCADE, QUEUED HERE (lib/schedule-cascade) ──────────
  // schedule-publish used to write these rows after this route answered, and
  // when writing ran past its budget it never did: the post went live and
  // its socials were never queued (support, 2026-11-20). Queued in the same
  // invocation that saved scheduled_for, they cannot be lost that way. A held
  // draft carries no schedule, so it queues nothing.
  let cascade: CascadeResult | null = null
  if (body.queueCascade === true && savedPost?.id && isScheduled && !heldForReview && scheduleMode && scheduledForIso) {
    cascade = await queueCascade(createAdminClient(), { userId: ownerId, blogPostId: savedPost.id as string, scheduleMode, scheduledFor: scheduledForIso, title: generated.title, socials: Array.isArray(body.socials) ? body.socials : [] })
    if (cascade.error) console.error('[blog-generate] schedule cascade not queued', { postId: savedPost.id, error: cascade.error })
  }

  // ── THE CREATOR'S OWN PHOTOS, PLACED HERE (lib/place-user-photos) ────────
  // Support, 2026-11-23: photos added in the Schedule window never reached the
  // post when scheduling ran long, because the browser placed them only after
  // this route answered. Kept on the post first (migration 472) so Retry
  // images can place them again; the outcome is the post's images_status.
  let photos: { placed: number; hosted: number; status: string } | { error: string } | null = null
  if (body.placePhotosNow === true && userImageUrls.length > 0 && savedPost?.id && !heldForReview) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pdb = supabase as any
    try {
      const kept = await pdb.from('blog_posts').update({ user_image_urls: userImageUrls, images_status: 'pending' }).eq('id', savedPost.id)
      if (kept?.error) await pdb.from('blog_posts').update({ images_status: 'pending' }).eq('id', savedPost.id)
    } catch { /* before 472: placed anyway, just not kept for a retry */ }
    const placedNow = await placeUserPhotos({ site: wpService, wordpressPostId: wpPost.id, content, title: generated.title, slug, urls: userImageUrls })
    if (placedNow.ok) {
      // Later steps in this route rebuild from `content`; they keep the photos.
      content = placedNow.content
      photos = { placed: placedNow.placed, hosted: placedNow.hosted, status: placedNow.status }
      try {
        const w = await pdb.from('blog_posts').update({ content: placedNow.content, body_images_count: placedNow.count, images_hosted_count: placedNow.hosted, images_status: placedNow.status }).eq('id', savedPost.id)
        if (w?.error) await pdb.from('blog_posts').update({ content: placedNow.content, body_images_count: placedNow.count, images_status: placedNow.status }).eq('id', savedPost.id)
      } catch { /* WordPress has them; the row catches up on the next refresh */ }
    } else {
      photos = { error: placedNow.error }
      console.error('[blog-generate] own photos not placed', { postId: savedPost.id, error: placedNow.error })
      try { await pdb.from('blog_posts').update({ images_status: 'failed' }).eq('id', savedPost.id) } catch { /* non-fatal */ }
    }
  }

  // ── Shorten the blog link for social, per the creator's ONE Link style ────
  // direct = plain WordPress URL (free); geniuslink = branded geni.us (tracked,
  // costs per click); bitly = free Bitly short link. Passport maps to 'direct'
  // here: it geo-routes Amazon product links, but a blog URL has no ASIN to
  // route, so it stays the plain URL. getLinkStyle is the single source of truth
  // (it already honors the legacy wrap_blog_geniuslink flag). Best-effort with a
  // plain-URL fallback — never blocks or breaks the publish.
  if (savedPost?.id) {
    const wpAny = wp as Record<string, unknown> | null
    const shareStyle = await getLinkStyle(supabase, ownerId)
    const mode: BlogSocialLinkMode = shareStyle.style === 'geniuslink' ? 'geniuslink'
      : shareStyle.style === 'bitly' ? 'bitly'
      : 'direct'
    await maybeCreateBlogShortlink(supabase, {
      postId: savedPost.id as string,
      blogUrl: wpPost.link,
      title: generated.title,
      mode,
      geniuslinkKey: geniuslinkCreds(shareStyle, wp)?.key ?? null,
      geniuslinkSecret: geniuslinkCreds(shareStyle, wp)?.secret ?? null,
      bitlyToken: (wpAny?.bitly_access_token as string) || shareStyle.bitlyToken || null,
    })
  }

  // ── Persist Phase 2 / Track A SEO fields (best-effort) ────────────────────
  // Separate from the core payload so a deploy that lands BEFORE migration 065
  // runs can never fail the post save — once the columns exist these populate
  // for the re-optimise loop. The rendered <head> meta does NOT depend on this
  // (it's written via WP post meta in the after() block above).
  if (savedPost?.id && (generated.seoKeyword || generated.metaDescription)) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await supabase
        .from('blog_posts')
        .update({
          seo_keyword: generated.seoKeyword || null,
          meta_description: ((generated.metaDescription || generated.excerpt) || '').slice(0, 300) || null,
        })
        .eq('id', savedPost.id)
    } catch { /* columns may not exist until migration 065 runs — non-fatal */ }
  }

  // Fire-and-forget LEARN-profile evolution. Reads the user's last 5
  // posts + current profile, fills empty slots with AI-inferred
  // suggestions (never overwrites manual entries). Debounced 6h so a
  // burst of publishes doesn't hammer Haiku. No await — request keeps
  // moving so the user's blog-publish flow stays fast.
  void maybeEvolveLearnProfile(supabase, { userId: ownerId, tier: (wp?.tier as string) ?? null })

  // Fire-and-forget feedback distillation (Sprint 3). When this generation
  // included a fresh Rewrite note (or notes have accumulated), collapse the
  // raw notes into a deduplicated, weighted standing-rule set cached on
  // brand_profiles.distilled_feedback. Debounced 6h. No await — same pattern
  // as the LEARN evolution above. Reads + writes the OWNER's profile.
  void maybeDistillFeedback(supabase, { userId: ownerId, tier: (wp?.tier as string) ?? null })

  // Fire-and-forget IMPLICIT edit-pattern learning (Sprint 3 Part 2). Diffs our
  // stored drafts against the creator's edited WordPress versions and distills
  // the recurring changes into brand_profiles.edit_pattern_feedback. Debounced
  // 24h (edits trickle in over days). No await — reads + writes the OWNER's
  // profile. Safe no-op until migration 118 runs (catches missing column).
  void maybeLearnFromEdits(supabase, { userId: ownerId, tier: (wp?.tier as string) ?? null })

  // Fire-and-forget CONTINUAL VOICE LEARNING. Folds any YouTube transcripts it
  // hasn't seen yet into a persistent voice fingerprint (how the creator
  // actually sounds), refining it over time so every future post reads more
  // like them. Debounced 12h. No await — reads + writes the OWNER's profile.
  // Safe no-op until migration 301 runs (catches missing column).
  void maybeUpdateVoiceFingerprint(supabase, { userId: ownerId, tier: (wp?.tier as string) ?? null })

  // And the per-channel fingerprints, but only for creators with more than one
  // connected channel (the function returns early otherwise). Same fire-and-
  // forget, debounced-per-channel pattern. Safe no-op until migration 302.
  void maybeUpdateChannelVoiceFingerprints(supabase, { userId: ownerId, tier: (wp?.tier as string) ?? null })

  // ── 10. Body images + cache purge ─────────────────────────────────────────
  // Heavy follow-up: title/body fact-checks, schema, and IN-ARTICLE IMAGES.
  // Defined once here, then run one of two ways (see just below the definition):
  //   • Interactive request → DEFERRED via Next.js after() so the user gets the
  //     published text instantly; images stream in within the remaining budget.
  //     (If the function is cut off, the post simply keeps its text — never 504s.)
  //   • Async job (isServiceCall) → awaited INLINE so the job only completes once
  //     images are attached. No after()-cutoff → reliable images. (#255 follow-up.)
  const deferredWork = async () => {
    // ── Video→blog backlink (SEO #21) ──────────────────────────────────────
    // Append a "Full written review" link to the source YouTube video's
    // description so the video drives authority to the post (and vice versa).
    // User-controllable (integrations.yt_backlink_enabled, default true) since
    // it writes to their own channel; needs YouTube OAuth. Fully best-effort.
    //
    // SKIP when scheduled — wpPost.link points to the eventual URL, but it
    // 404s until the post goes live. Linking from YouTube to a 404 would
    // be worse than no link. For draft-flip the cron will fire this when
    // it flips the post; for wp-native it's just skipped (future: post-
    // status-transition webhook from WP could fire it at publish time).
    // Not on an admin repair: the post was linked when it was first made, and
    // a second line costs quota and clutters the creator's description.
    if (!isScheduled && !isRepair) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: ytRow } = await (createAdminClient() as any)
          .from('integrations')
          .select('youtube_oauth_access_token,youtube_oauth_refresh_token,youtube_oauth_token_expiry,yt_backlink_enabled')
          .eq('user_id', ownerId)
          .single()
        if (ytRow?.yt_backlink_enabled !== false && ytRow?.youtube_oauth_access_token && youtubeVideoId && wpPost.link) {
          const token = await getValidYouTubeToken(ytRow as Record<string, unknown>)
          const yt = createYouTubeOAuthService(token)
          const pushed = await yt.appendBlogLinkToDescription(youtubeVideoId, wpPost.link as string)
          console.log('[blog-backlink]', pushed ? `linked ${youtubeVideoId} → ${wpPost.link}` : 'skipped (already linked or no snippet)')
        }
      } catch (err) {
        console.warn('[blog-backlink] failed (non-fatal):', err instanceof Error ? err.message : String(err))
      }
    }

    const ytThumb = `https://img.youtube.com/vi/${youtubeVideoId}/maxresdefault.jpg`
    const initialProductImage = ((v as Record<string, unknown>).product_image_url as string | null)?.trim() || null

    // Descriptive, keyword-bearing alt text for in-body images (image SEO +
    // accessibility) — replaces the old "<title> — 2" placeholder. Varies the
    // descriptor per slot so each image's alt is distinct.
    const altBase = (generated.seoKeyword || generated.title || '').trim()
    // DESCRIBES THE PICTURE, NEVER CLAIMS A USE. These images are composed,
    // so "in use" or "hands-on" would describe a scene nobody photographed,
    // and the old separator was an em dash.
    const ALT_DESCRIPTORS = ['product view', 'detail view', 'design and features', 'side view', 'key feature', 'overview']
    const altFor = (i: number) => altBase ? `${altBase}, ${ALT_DESCRIPTORS[i % ALT_DESCRIPTORS.length]}` : `Product review image ${i + 1}`

    // ── SEO/AEO structured data writer (idempotent — safe to call twice) ─────
    // Builds the JSON-LD @graph + meta and writes them as post meta; the MVP
    // plugin renders them in <head>. Called FIRST below (guaranteed delivery —
    // before the fact-check or image gen, which are the things that can hang or
    // exhaust the after() budget), then optionally again once images resolve to
    // upgrade og:image to the AI hero + the real product name/image. Non-fatal.
    const writeSeoMeta = async (ogImage: string, productName: string, productImage: string | null, productPrice: string | null = null) => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const bc = brand as Record<string, any>
        const blogCustom = (bc?.blog_customizations ?? {}) as Record<string, any>
        // NEVER A PRICE IN THE REVIEW DATA. It was read off amazon.com and
        // shown in Google results and the site's /products.json, refreshed
        // only by hand. Amazon allows a price only from its own API with a
        // time stamp. The setting is kept and ignored.
        void blogCustom
        const includePrice = false
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const b = brand as Record<string, any>
        const vrow = v as Record<string, unknown>
        const wpBaseUrl = (site.wordpress_url || '').replace(/\/$/, '')
        const catSlug = (generated.category || '').toLowerCase().replace(/&/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
        const graph = buildReviewSchemaGraph({
          pageUrl: wpPost.link,
          title: generated.title,
          description: generated.excerpt,
          datePublished: (savedPost?.published_at as string) || new Date().toISOString(),
          // A rebuild of a post that already existed is a real change to it.
          ...(existingPost ? { dateModified: new Date().toISOString() } : {}),
          imageUrl: ogImage,
          // Author-authority + entity signals (2026 E-E-A-T): bio, headshot,
          // job title, expertise topics, brand socials. All optional/additive.
          author: {
            name: (b.author_name as string) || (b.name as string) || 'Editor',
            channelUrl: (b.youtube_url as string) || null,
            bio: (b.author_bio as string) || null,
            imageUrl: (b.headshot_url as string) || null,
            jobTitle: 'Product Reviewer',
            knowsAbout: Array.isArray(b.niches) ? (b.niches as string[]).slice(0, 8) : null,
          },
          publisher: {
            name: (b.name as string) || 'MVP Affiliate',
            url: site.wordpress_url,
            logoUrl: (b.logo_url as string) || null,
            sameAs: [b.youtube_url, b.instagram_url, b.tiktok_url, b.website_url]
              .filter((u): u is string => typeof u === 'string' && /^https?:\/\//.test(u)),
          },
          wordCount: content ? content.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').trim().split(/\s+/).filter(Boolean).length : null,
          category: generated.category || null,
          inLanguage: 'en',
          product: (effectiveAsin || productUrl)
            ? {
                name: productName,
                url: productUrl || null,
                imageUrl: productImage,
                reviewBody: (generated.excerpt || '').slice(0, 600),
                ...(includePrice && productPrice ? {
                  price: productPrice,
                  priceCurrency: 'USD',
                  priceValidUntil: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
                } : {}),
              }
            : null,
          rating: parseRating(generated.rating),
          thirdPartyProduct: true,
          video: {
            youtubeId: youtubeVideoId,
            name: (vrow.title as string) || generated.title,
            description: ((vrow.description as string) || generated.excerpt || '').slice(0, 500),
            uploadDate: (vrow.published_at as string) || (savedPost?.published_at as string) || new Date().toISOString(),
            thumbnailUrl: ytThumb,
            durationSeconds: (vrow.duration_seconds as number) || null,
          },
          faq: extractFaqFromHtml(content),
          breadcrumb: [
            { name: 'Home', url: wpBaseUrl || site.wordpress_url },
            ...(generated.category && catSlug ? [{ name: generated.category, url: `${wpBaseUrl}/category/${catSlug}/` }] : []),
            { name: generated.title, url: wpPost.link },
          ],
        })
        await wpService.updatePost(wpPost.id, {
          meta: {
            mvp_jsonld: JSON.stringify(graph),
            mvp_meta_description: ((generated.metaDescription || generated.excerpt) || '').slice(0, 300),
            mvp_og_image: ogImage,
          },
        })
        console.log('[seo-schema] wrote', { postId: wpPost.id, nodes: graph['@graph'].length, og: ogImage === ytThumb ? 'yt' : 'hero' })
      } catch (e) { console.warn('[seo-schema] skipped:', e instanceof Error ? e.message : String(e)) }
    }

    // GUARANTEED early write — runs before anything that can hang.
    await writeSeoMeta(ytThumb, generated.title, initialProductImage, amazonStep?.product?.price ?? null)

    // ── Fact-check pass (post-response so the main request never 504s) ───────
    // Strip any product spec/price the transcript + product info don't support,
    // re-publish the corrected text, and use it as the base for images.
    // Combined pass: broad fact-check (identity + general facts + prices) AND
    // the narrow cite-or-omit claim classes (numeric specs, dimensions, model
    // numbers, named materials, accessory lists, certs, multi-function identity,
    // numbered comparisons) in ONE Haiku call (cost #2 — was two sequential
    // calls re-sending the same sources). Subjective voice + lived-experience
    // anecdotes are left untouched. Safety rails (length floor + affiliate-link
    // preservation) live inside factCheckAndGuard().
    if (!factCheckedPrePublish) try {
      const checked = await claude.factCheckAndGuard(content, transcript, productResearch, { userId: user.id, tier: (wp?.tier as string) ?? null })
      if (checked && checked !== content) {
        // Re-scrub for voice patterns too — fact-check rewrites can occasionally
        // re-introduce "from what we see in the video" language while editing
        // out a bogus spec. Pass the channel URL again so any bare @handles the
        // fact-check leaves behind also get wrapped.
        const channelUrlForRescrub = ((brand as Record<string, unknown> | null)?.youtube_channel_url as string | null) ?? null
        content = scrubVoicePatterns(scrubBanned(checked), { channelUrl: channelUrlForRescrub, ownVideo: true }).content
        try { await wpService.updatePost(wpPost.id, { content }) } catch { /* keep prior text */ }
        if (savedPost?.id) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          try { await supabase.from('blog_posts').update({ content }).eq('id', savedPost.id) } catch { /* non-fatal */ }
        }
      }
    } catch { /* non-fatal — keep the generated text */ }

    // ── Title-vs-body identity fact-check (2026-06-07 fix) ───────────────────
    // After the body has settled (above body fact-check may have corrected it),
    // verify the title still names the SAME product. The original WagComb
    // incident had title="WagComb Electric Flea Comb" with body about "Woyamay
    // 4-in-1 chews" — passed both the title-only fact-check (title appeared
    // somewhere in the transcript) and the body-only fact-check (body matched
    // the transcript) because each only saw one half of the post. Now we ground
    // the title against the body directly. If they disagree, update the live WP
    // post + blog_posts row (slug stays the same so the URL doesn't churn).
    try {
      const newTitle = await claude.factCheckTitleVsBody(
        generated.title,
        content,
        { userId: user.id, tier: (wp?.tier as string) ?? null },
      )
      const cleaned = scrubBanned((newTitle || '').trim())
      if (cleaned && cleaned !== generated.title.trim()) {
        console.warn('[blog-factcheck-title-vs-body] title/body mismatch corrected', {
          from: generated.title,
          to: cleaned,
          postId: savedPost?.id,
          wpPostId: wpPost.id,
        })
        generated.title = cleaned
        try { await wpService.updatePost(wpPost.id, { title: cleaned }) } catch (err) {
          console.warn('[blog-factcheck-title-vs-body] WP updatePost failed', err instanceof Error ? err.message : String(err))
        }
        if (savedPost?.id) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          try { await (supabase as any).from('blog_posts').update({ title: cleaned }).eq('id', savedPost.id) } catch { /* non-fatal */ }
        }
      }
    } catch { /* non-fatal — keep the prior title */ }

    let finalContent = content
    // Captured across the image branches; used to upgrade the SEO meta at the end.
    let heroImageUrl: string | null = null
    let schemaProductName = generated.title
    let schemaProductImage: string | null = initialProductImage
    console.log('[blog-images] after() running', { includeImages, userImgs: userImageUrls.length, hasFal: !!process.env.FAL_KEY })

    // ── Art Director blog hero (opt-in; uses a thumbnail token) ────────────────
    // Replace the default (YouTube) featured image with a designed 16:9 product
    // hero. Runs deferred so publish stays fast; on ANY failure the YouTube thumb
    // set synchronously above stands, so the post is never left thumbnail-less.
    // Runs on BOTH new AND existing posts — the checkbox literally says "Update
    // my post thumbnail", so a re-generate against a live post must apply it too
    // (it was previously gated to new posts only, which silently did nothing on
    // regenerations — the "it didn't work" report).
    if (artDirectorThumb) {
      // THE SAME BUILDER THE REBUILD BUTTON USES, from lib/blog-hero. This was
      // sixty lines here, which is why the only way to get a new thumbnail was
      // to rewrite the whole post: the logic was not reachable from anywhere
      // else. Every failure still leaves the YouTube thumb set above, so the
      // post is never left without one.
      const outcome = await rebuildPostHero({
        supabase, wpService,
        userId: user.id,
        tier: (wp?.tier as string | null) ?? null,
        wpPostId: wpPost.id,
        video: v as { id?: string | null; title?: string | null; product_image_url?: string | null },
        description: rawDescription,
        asin: effectiveAsin ?? null,
        // A comparison video's post shows every product it covers.
        asins: Array.isArray((v as Record<string, unknown>).asins) ? ((v as Record<string, unknown>).asins as string[]) : null,
        wordpressUrl: site.wordpress_url ?? null,
        fallbackTitle: generated.title,
        slug: youtubeVideoId || slug,
        periodStart: (wp?.subscription_period_start as string | undefined) ?? null,
        periodEnd: (wp?.subscription_period_end as string | undefined) ?? null,
        traceTag: `[blog-adthumb:${v.id?.toString().slice(0, 8) ?? 'video'}]`,
      })
      if (outcome.ok && outcome.imageUrl) {
        heroImageUrl = outcome.imageUrl
        schemaProductImage = outcome.imageUrl
      }
    }

    // Mark the image pass as in-flight so the dashboard can show "generating…"
    // and, if this pass dies before writing a terminal status, the row stays
    // 'pending' (retryable) rather than silently null. Best-effort.
    if (includeImages && savedPost?.id) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      try { await (supabase as any).from('blog_posts').update({ images_status: 'pending', images_status_at: new Date().toISOString() }).eq('id', savedPost.id) } catch { /* non-fatal */ }
    }

    // ── User-supplied in-article images ───────────────────────────────────
    // When the user uploaded their own images, place THOSE throughout the
    // article (re-hosted on WP for a permanent URL) and skip AI generation.
    if (includeImages && userImageUrls.length > 0) {
      try {
        // Parallel uploads — was sequential ~700ms each → 4 images = 2.8s.
        // The AI-generated path (further down at ~line 1288) already does
        // this; aligning here closes the gap.
        // `hosted` records whether the picture ACTUALLY LANDED on the
        // creator's site, or whether we fell back to pointing his post at the
        // URL we generated it from.
        //
        // That distinction was missing and it cost a real diagnosis. Every
        // element of this array was non-null either way, so `uploaded.length >
        // 0` was true either way, and images_status was written 'ready' either
        // way. A creator whose site had stopped accepting uploads entirely had
        // 23 posts marked 'ready', and reading that as "the images are on his
        // site" sent the investigation in exactly the wrong direction. The
        // status described what we attempted, not what happened.
        const uploaded = await Promise.all(userImageUrls.map(async (src, i) => {
          try {
            const media = await wpService.uploadImageFromUrl(src, `${slug}-body${i + 1}.jpg`)
            return media?.source_url
              ? { url: media.source_url, alt: altFor(i), hosted: true }
              : { url: src, alt: altFor(i), hosted: false } // fallback: embed the public URL directly
          } catch {
            return { url: src, alt: altFor(i), hosted: false }
          }
        }))
        heroImageUrl = uploaded[0]?.url ?? heroImageUrl
        if (uploaded.length > 0) {
          // Spread images strictly at usable H2 boundaries — skip first H2
          // (opener), skip last (closer/tail boundary), skip Quick Verdict /
          // Related / FAQ / About tail. The original 2026-05 rule the user
          // asked to restore. See lib/blog-body-images.ts pickBodyImageOffsets.
          const offsets = pickBodyImageOffsets(content, uploaded.length)
          finalContent = insertImagesAtOffsets(
            content,
            offsets,
            uploaded.map(img => gutenbergImageBlock(img.url, img.alt)),
          )
          try { await wpService.updatePost(wpPost.id, { content: finalContent }) } catch { /* keep text-only post */ }
          if (savedPost?.id) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            // 'ready' ONLY when every picture is on the creator's own site.
            // 'hotlinked' when one or more had to point at the URL we made it
            // from: the post looks right today and the creator does not own the
            // picture, so it is a site problem being reported as a success.
            const hostedCount = uploaded.filter(u => u.hosted).length
            const imagesStatus = imagesStatusOf(uploaded.length, hostedCount)
            try { await (supabase as any).from('blog_posts').update({ content: finalContent, body_images_count: uploaded.length, images_hosted_count: hostedCount, images_status: imagesStatus }).eq('id', savedPost.id) } catch {
              // images_hosted_count arrives with migration 339. Until it runs,
              // record what the old columns can hold rather than losing the
              // status write entirely.
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              try { await (supabase as any).from('blog_posts').update({ content: finalContent, body_images_count: uploaded.length, images_status: imagesStatus }).eq('id', savedPost.id) } catch { /* non-fatal */ }
            }
          }
        }
      } catch {
        // The published text post stands, but the user's images didn't attach —
        // write a terminal status so the row doesn't sit on 'pending' forever.
        if (savedPost?.id) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          try { await (supabase as any).from('blog_posts').update({ images_status: 'failed' }).eq('id', savedPost.id) } catch { /* non-fatal */ }
        }
      }
    } else if (includeImages) {
      try {
        const falKey = process.env.FAL_KEY
        if (falKey) {
          fal.config({ credentials: falKey })

          // Server-side fallback: when no client-supplied frames came in (the
          // common case now that the browser-extension capture has been removed),
          // pull a handful of evenly-spaced storyboard frames from YouTube
          // directly — no tabs, no extension. Best-effort; if it fails we just
          // fall through to the existing product-re-stage path.
          if (capturedFrames.length === 0) {
            const ytId = (v as Record<string, string>).youtube_video_id
            if (ytId) {
              try {
                const sb = await fetchStoryboardFrames(ytId, { maxFrames: 4 })
                if (sb.length > 0) capturedFrames = sb.map(f => f.dataUrl)
              } catch { /* keep capturedFrames = [] */ }
            }
          }

          // Real video frames → re-host so we can retouch them. When present,
          // these drive the in-article images (real scene, AI-enhanced)
          // instead of product re-stages.
          const frameRefs: string[] = []
          for (const f of capturedFrames) {
            const u = await rehostToFal(f)
            if (u) frameRefs.push(u)
          }
          // The SECOND leg, counted for the same reason as the product one
          // below. A body image falls through to text-only (no ground truth at
          // all, the model invents the product) ONLY when the product reference
          // failed AND there are no frames either. Frames come from YouTube
          // storyboards, so a post with no youtube_video_id — an upload-first
          // Launchpad run, a campaign post, a from-link post — never has any.
          // As that workflow grows, the text-only share grows with it, and
          // without this row the two causes are impossible to separate.
          recordUsage({
            userId: user.id, tier: (wp?.tier as string) ?? null,
            feature: frameRefs.length > 0 ? 'blog_body_frames_ok' : 'blog_body_frames_none',
            model: 'diagnostic', images: 0,
          })

          // Resolve the REAL product image through the SINGLE SOURCE OF
          // TRUTH (`lib/resolve-product-reference`). Every improvement to
          // any step (Amazon retry, vision picker, junk-URL filter, etc.)
          // automatically applies here, in refresh-images, in the
          // thumbnail route, and anywhere else that needs the canonical
          // product photo — no more drift between routes.
          let falProductImageUrl: string | null = null
          let productTitleForPrompts = generated.title

          const traceTag = `[blog-generate:${v.id?.toString().slice(0, 8) ?? 'video'}]`
          const ref = await resolveProductReference({
            uploadedUrl: (v.product_image_url as string | null)?.trim() || null,
            title: v.title as string | null ?? null,
            description: rawDescription,
            asin: effectiveAsin ?? null,
            wordpressUrl: site.wordpress_url ?? null,
            traceTag,
            userId: user.id,
            tier: (wp?.tier as string) ?? null,
          })
          if (ref.productTitle) {
            productTitleForPrompts = ref.productTitle
            schemaProductName = ref.productTitle
          }
          if (ref.productImageUrl) {
            schemaProductImage = schemaProductImage || ref.productImageUrl
            try {
              const imgRes = await fetchWithTimeout(ref.productImageUrl, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(12000) })
              if (imgRes.ok) falProductImageUrl = await fal.storage.upload(await imgRes.blob())
              console.log(`${traceTag} step:fal-upload`, { ok: !!falProductImageUrl })
            } catch (e) {
              console.warn(`${traceTag} step:fal-upload FAILED`, { error: e instanceof Error ? e.message : String(e) })
            }
          }

          // WHICH LEG OF THE CHAIN WON, as a countable row.
          //
          // resolveProductReference has returned a `source` since it was
          // written, and its own comment says the field exists so we can "see
          // how often each path is winning". Nothing ever read it. So when the
          // share of body images generated with NO product reference went from
          // 5% in July to 33% in September, there was no way to ask which step
          // broke — the six distinct outcomes all collapsed into one null.
          //
          // Two different failures also looked identical and are now separate:
          // the chain finding nothing, and the chain finding a photo that we
          // then failed to download or hand to fal (hotlink protection, a
          // timeout, a dead CDN). The second one is a post that HAD ground
          // truth and lost it, which is a different bug with a different fix.
          //
          // images:0 — these cost nothing, they exist to be counted.
          {
            const leg = falProductImageUrl
              ? ref.source
              : ref.productImageUrl ? 'upload-failed' : 'none'
            recordUsage({
              userId: user.id, tier: (wp?.tier as string) ?? null,
              feature: `blog_product_ref_${leg}`, model: 'diagnostic', images: 0,
            })
          }

          // Image count resolution. Two inputs:
          //   - includeImages (this request) = user TICKED the "Include
          //     photos" checkbox on THIS generation. Authoritative for
          //     this single post.
          //   - brand.blog_image_count = persistent default they set in
          //     Brand Profile.
          //
          // We're inside the `else if (includeImages)` branch, so the
          // user explicitly opted in for THIS post. If their Brand
          // Profile pref is 0 (or null), fall through to the word-scaled
          // default — never let the persisted "0" silently override
          // the explicit checkbox. 2026-06-08: user reported "every
          // time I click Include photos, no images" — root cause was
          // brand pref of 0 silently winning.
          const words = bodyWordCount(content)
          const rawPref = (brand as { blog_image_count?: number | null } | null)?.blog_image_count
          // Per-post checkbox override: treat 0 / null the same — use
          // the word-scaled default. Only honor 1..4 from brand pref.
          const userImageCount = typeof rawPref === 'number' && rawPref > 0 ? rawPref : null
          const imageCount = allowedBlogImages(tier, words, userImageCount)
          console.log('[generate] in-body image count resolved', {
            userId: user.id,
            includeImages: true,
            brandPref: rawPref ?? null,
            resolvedCount: imageCount,
          })
          if (imageCount === 0) {
            // Should be impossible given the override above, but kept
            // as a tripwire — surface clearly in logs.
            console.warn('[generate] image count resolved to 0 despite includeImages=true', { userId: user.id })
            if (savedPost?.id) {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              try { await (supabase as any).from('blog_posts').update({ body_images_count: 0, images_status: 'skipped' }).eq('id', savedPost.id) } catch { /* non-fatal */ }
            }
            throw new Error('__skip_in_body_images__')
          }
          const slots = await generateBodyImagePrompts({
            count: imageCount,
            productTitle: productTitleForPrompts,
            headings: sectionHeadings(content),
            base: generated.imagePrompts,
            ctx: { userId: user.id, tier: (wp?.tier as string) ?? null },
          })

          const tier2 = (wp?.tier as string) ?? null
          let firstImgError: string | null = null
          console.log('[blog-images] generating', { count: slots.length, falProduct: !!falProductImageUrl })
          const results = await Promise.all(slots.map(async (slot, i) => {
            const prompt = slot.prompt
            if (!prompt || !prompt.trim()) return null
            // The AI-written alt for this specific image. Falls back to the
            // descriptor-style altFor(i) if the slot somehow shipped without one.
            const altForThisImage = (slot.alt && slot.alt.trim()) || altFor(i)
            const perspective = SHOT_PERSPECTIVES[i % SHOT_PERSPECTIVES.length]
            const seed = Math.floor(Math.random() * 1_000_000_000) + i
            try {
              let falUrl: string | undefined
              // ── Primary in-body shot: use the REAL product photo DIRECTLY, no
              // AI re-render. Re-rendering the product tends to garble on-product
              // brand text (e.g. "EUHOMY" → "EHHOMY") and physics — so the single
              // most important "here's the product" image is the actual Amazon
              // photo: accurate branding, zero hallucination. The ADDITIONAL
              // images (i>0) still AI-render for lifestyle/scene variety.
              if (i === 0 && falProductImageUrl) {
                falUrl = falProductImageUrl
              } else if (falProductImageUrl) {
                // Identity-preserving re-render via Nano Banana (Gemini Imagen).
                //
                // We previously used Flux Kontext here. Kontext is great at
                // RESTYLING but drifts on IDENTITY — ~half the in-article images
                // ended up showing "an office chair", not THIS office chair.
                // Nano Banana (the same model that powers identity-preserving
                // thumbnail composition) holds the exact product shape/colour/
                // branding from the reference image with high fidelity, then
                // only changes the background/scene to match the slot prompt.
                //
                // Prompt language is tighter than Kontext's: lead with the
                // identity contract ("keep IDENTICAL"), then the scene change.
                // Nano Banana follows directional instructions better when the
                // identity clause comes first.
                const nanoBananaInstruction = `Identity-preserving re-render of the product in the reference image. Keep its EXACT shape, colour, materials, proportions, surface texture, and every on-product branding/logo/label/text element IDENTICAL to the reference — do not redesign, restyle, simplify, swap, or invent any product. Treat the reference as ground truth for what the product LOOKS LIKE, nothing more.

CRITICAL — IGNORE all overlay graphics on the reference: the reference may be an Amazon listing or A+ Content infographic with headlines like "Ultimate ___" or "Premium ___", checkmark badges, circle callouts saying things like "Non-Slip" or "Stable Frame", feature-highlight pills, arrows pointing at product parts, side-by-side panels, or any kind of marketing text/graphic overlay. DO NOT reproduce ANY of those elements. DO NOT copy the reference's composition, layout, framing, or staging. The output image must contain ZERO overlay text, ZERO badges, ZERO callouts, ZERO marketing graphics. Strip ALL of that away and use ONLY the physical product itself.

CHANGE the entire scene: a brand-new background, a brand-new context where this product would actually be used, brand-new lighting, brand-new camera angle and distance. The product is the ONLY thing that carries over from the reference. Pose, position, orientation, and surroundings must all be different. Place the product naturally in a real-world setting (the actual location it would be used in everyday life). Vary the product's position/orientation/angle across renders so multiple images of the same product never look like the same shot.

Render as a polished magazine-quality editorial photo shown as a ${perspective}: ${prompt}. If a realistic setting truly doesn't fit, stage the unchanged product on a clean surface against a VIBRANT colour-pop / gradient background with soft studio lighting, reflections, and depth.

Realistic shadows and lighting. This must read as a COMPLETELY different photo from the article's other images — different background and environment, different surface, different lighting and time of day, different camera distance and angle. Do NOT reuse the reference photo's pose, framing, or background.

${NO_BRAND_IMAGE_CLAUSE} Landscape 4:3, photorealistic editorial product photography, no added text/captions/watermarks/badges/callouts/labels.`
                try {
                  const out = await composeWithGptImage({
                    prompt: nanoBananaInstruction,
                    referenceImageUrls: [falProductImageUrl],
                    aspectRatio: '4:3',
                    numImages: 1,
                    quality: 'low',
                  })
                  falUrl = out[0]
                  // Keeps the original feature name on purpose: this is the
                  // dominant path and the only one that retries, so leaving it
                  // alone keeps the historical line comparable while
                  // blog_body_image_retry / this becomes an exact miss rate.
                  if (falUrl) recordUsage({ userId: user.id, tier: tier2, feature: 'blog_body_image', model: GPT_IMAGE_COMPOSE_LOW_COST_MODEL, images: 1 })

                  // ── Vision verification — second line of defense against the
                  // "wrong product" bug. The image model occasionally drifts
                  // even with strict identity prompts; ask Haiku vision whether
                  // the rendered image is actually the same product as the
                  // reference. If not, retry ONCE with a stricter prompt. If
                  // the retry still fails, fall back to the bare reference
                  // photo (it's not stylized but at least it's the actual
                  // product — much better than a wrong product in a fancy scene).
                  if (falUrl) {
                    const v = await verifyProductMatch(falProductImageUrl, falUrl, productTitleForPrompts, { userId: user.id, tier: tier2 })
                    console.log('[blog-images] verify', { i, match: v.match, reason: v.reason })
                    if (!v.match) {
                      const stricter = `IDENTITY-LOCKED render. The reference image is the GROUND TRUTH for what this product PHYSICALLY looks like — nothing else. The product in the reference is "${productTitleForPrompts}". The previous attempt rendered a DIFFERENT product, which is wrong. Copy the product from the reference EXACTLY — same shape, same colour, same cut-out / texture / pattern, same number of components, same on-product branding/text. Do NOT substitute a similar-looking product.

STRIP any overlay text, headlines, checkmark badges, callout circles, feature pills, comparison panels, or marketing graphics that may be on the reference — those are NOT part of the product, do not reproduce them. Use the reference ONLY to understand the product itself.

Place the product in a COMPLETELY NEW real-world scene — do NOT copy the reference's composition/pose/framing/background. Vary the angle and position. Background: ${prompt}.

${NO_BRAND_IMAGE_CLAUSE} Landscape 4:3, photorealistic editorial product photography, no added text/captions/badges/callouts.`
                      try {
                        const retry = await composeWithGptImage({
                          prompt: stricter,
                          referenceImageUrls: [falProductImageUrl],
                          aspectRatio: '4:3',
                          numImages: 1,
                          quality: 'low',
                        })
                        const retryUrl = retry[0]
                        if (retryUrl) {
                          recordUsage({ userId: user.id, tier: tier2, feature: 'blog_body_image_retry', model: GPT_IMAGE_COMPOSE_LOW_COST_MODEL, images: 1 })
                          const v2 = await verifyProductMatch(falProductImageUrl, retryUrl, productTitleForPrompts, { userId: user.id, tier: tier2 })
                          console.log('[blog-images] verify-retry', { i, match: v2.match, reason: v2.reason })
                          if (v2.match) {
                            falUrl = retryUrl
                          } else {
                            // Both attempts produced a wrong product. Use the
                            // bare reference image as the in-article image —
                            // unstylized but correct identity. Better signal
                            // to the reader than a wrong product.
                            console.warn('[blog-images] both attempts failed verification — using bare reference', { i, reasons: [v.reason, v2.reason] })
                            // Count the give-up. A console.warn is invisible to
                            // everyone who is not reading Vercel logs at the
                            // moment it happens, so "we shipped an unstyled
                            // stock photo" looked exactly like "we shipped a
                            // designed one". images:0 — this costs nothing, the
                            // renders above were already billed; the row exists
                            // so the rate is answerable.
                            recordUsage({ userId: user.id, tier: tier2, feature: 'blog_body_image_unverified', model: 'diagnostic', images: 0 })
                            falUrl = falProductImageUrl
                          }
                        }
                      } catch { /* keep the unverified original, last-resort */ }
                    }
                  }
                } catch { /* fall through to frame / text-to-image */ }
              } else {
                // Diagnostic: when we end up here, the product reference image
                // chain (uploaded photo → Amazon ASIN → page scrape) ALL fell
                // through. The image will be generated text-only against the
                // slot prompt, which on review-style articles often produces a
                // similar-but-wrong product (the exact failure surfaced by
                // gominreviews.com/plug-in-wax-melt-warmer-review). Log so we
                // can correlate Vercel logs to bad articles.
                console.warn('[blog-images] NO product reference resolved — falling through to text-only', { i, productTitleForPrompts, hasAsin: !!effectiveAsin })
                // Count it. The comment above names a real published article
                // this path ruined, and until now the only record that it had
                // happened at all was this line in a log nobody tails. This is
                // the highest-risk image path in the product (no ground truth
                // to copy, so the model invents a plausible wrong product), and
                // it was the one path with no number attached. images:0 — the
                // text-only render below bills itself.
                recordUsage({ userId: user.id, tier: tier2, feature: 'blog_body_image_no_reference', model: 'diagnostic', images: 0 })
              }
              // ── Fallback: no product photo resolved → retouch a real video
              // frame (keeps genuine footage). Secondary because frames don't
              // always cleanly show the product.
              if (!falUrl && frameRefs.length > 0) {
                const frame = frameRefs[i % frameRefs.length]
                const retouchPrompt = `Turn this REAL video frame into a polished, magazine-quality editorial photo for a product-review article. Keep the SAME real people, the SAME product and the SAME scene EXACTLY — do not change anyone's identity, swap the product, or invent anything new. Enhance it: substantially sharpen + add clarity, boost colour vibrancy, saturation and contrast, add bright clean cinematic lighting so the subject pops, and tidy/softly blur the background into a premium look. Frame it as a ${perspective}. REMOVE any burned-in on-screen text, captions, channel names, watermarks or video-player UI. ${NO_BRAND_IMAGE_CLAUSE} Photorealistic, landscape 4:3, no added text.`
                try {
                  const out = await composeWithGptImage({ prompt: retouchPrompt, referenceImageUrls: [frame], aspectRatio: '4:3', numImages: 1, quality: 'low' })
                  falUrl = out[0]
                  // Its own feature name. All three body-image paths used to
                  // record 'blog_body_image', and only the first one can retry,
                  // so dividing retries by that total understated the miss rate
                  // by however many images came from here or from text-only.
                  if (falUrl) recordUsage({ userId: user.id, tier: tier2, feature: 'blog_body_image_frame', model: GPT_IMAGE_COMPOSE_LOW_COST_MODEL, images: 1 })
                } catch { /* fall through to text-to-image */ }
              }
              // ── Last resort: text-to-image (no product photo, no frame). Make
              // it vibrant so the product still pops off the page.
              if (!falUrl) {
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const result = await fal.subscribe('fal-ai/flux-pro/v1.1' as any, {
                  input: { prompt: `${prompt}. Shown as a ${perspective}. Place the product in a fitting real-world setting, or against a vibrant, eye-catching colour-pop background with soft studio lighting that makes it shine. Editorial product photography, sharp focus, photorealistic, 8K. ${NO_BRAND_IMAGE_CLAUSE} no added text.`, image_size: 'landscape_4_3', num_inference_steps: 28, guidance_scale: 3.5, num_images: 1, output_format: 'jpeg', safety_tolerance: '2', seed },
                  pollInterval: 3000,
                })
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                falUrl = ((result.data as any)?.images as Array<{ url: string }> | undefined)?.[0]?.url
                // Its own feature name too, and this is the one to watch: no
                // reference image at all means nothing anchors the product's
                // identity, so whatever it draws is a guess. 'blog_body_image'
                // hid these among the renders that did have ground truth.
                if (falUrl) recordUsage({ userId: user.id, tier: tier2, feature: 'blog_body_image_textonly', model: 'fal-flux-pro-v1.1', images: 1 })
              }
              if (!falUrl) return null
              // NEVER A STORE LOGO: a picture showing one is dropped, not placed. Checked
              // BEFORE the upscale, which can make the hero too large to check.
              {
                const logo = await checkNewPicture({ url: falUrl }, { userId: user.id, tier: tier2 ?? null, feature: 'new_picture_logo_check' }, { title: productTitleForPrompts })
                if (!logo.ok) {
                  if (!firstImgError) firstImgError = `store logo in picture ${i + 1} (${logo.marks.join(', ')}), dropped`
                  console.warn(`[blog-images] item ${i} showed a store logo, dropped:`, logo.marks)
                  return null
                }
              }
              // HERO ONLY (i === 0): 4x super-resolution for a crisp lead image.
              // AuraSR is cheap (~$0.012) and runs once per post; the rest of
              // the in-body images stay at base resolution to bound cost.
              if (i === 0) {
                try {
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  const up = await fal.subscribe('fal-ai/aura-sr' as any, {
                    input: { image_url: falUrl, checkpoint: 'v2' },
                    pollInterval: 3000,
                  })
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  const d = up.data as any
                  const upUrl = (d?.image?.url as string | undefined) || (d?.images?.[0]?.url as string | undefined) || null
                  if (upUrl) {
                    falUrl = upUrl
                    recordUsage({ userId: user.id, tier: tier2, feature: 'blog_hero_upscale', model: 'fal-aura-sr', images: 1 })
                  }
                } catch { /* keep the un-upscaled hero */ }
              }
              // Try uploading to WP media first so the image lives on the user's
              // own domain. If that fails (Hostinger / WAF often blocks the
              // multipart POST to /wp-json/wp/v2/media even when the regular
              // posts endpoint is open), fall back to the fal storage URL
              // directly — the image still renders in the article via <img>,
              // it's just hosted on fal.media instead of the user's wp-uploads.
              let mediaUrl: string | null = null
              try {
                const media = await wpService.uploadImageFromUrl(falUrl, `${slug}-body${i + 1}.jpg`)
                mediaUrl = media?.source_url || null
              } catch (e) {
                const msg = e instanceof Error ? e.message : String(e)
                if (!firstImgError) firstImgError = `wp-media: ${msg}`
                console.warn(`[blog-images] item ${i} WP media upload failed, embedding fal URL directly:`, msg)
              }
              // `hosted` is the whole difference between a picture the creator
              // owns and one borrowed from our generation CDN. The comment
              // above already said the fallback "still renders", and it does,
              // which is exactly why nothing noticed a site that had stopped
              // accepting uploads altogether.
              return { url: mediaUrl || falUrl, alt: altForThisImage, hosted: !!mediaUrl }
            } catch (e) {
              const msg = e instanceof Error ? e.message : String(e)
              if (!firstImgError) firstImgError = msg
              console.warn(`[blog-images] item ${i} failed:`, msg)
              return null
            }
          }))
          const uploaded = results.filter((r): r is { url: string; alt: string; hosted: boolean } => !!r)
          heroImageUrl = uploaded[0]?.url ?? heroImageUrl
          console.log('[blog-images] result', { produced: uploaded.length, of: slots.length, firstError: firstImgError, falProduct: !!falProductImageUrl, frames: frameRefs.length })
          if (uploaded.length === 0) {
            try { await logFailure(supabase, user.id, videoId, 'blog_body_images', `0/${slots.length} images. falProduct=${!!falProductImageUrl}. frames=${frameRefs.length}. firstError=${firstImgError || 'none'}`) } catch { /* non-fatal */ }
          }
          if (uploaded.length > 0) {
            // See the user-images branch (~line 1215) for the picker
            // rationale — H2-only spread, skip opener + closer + tail
            // blocks, no paragraph fallback (it caused clustering).
            const placementOffsets = pickBodyImageOffsets(content, uploaded.length)
            finalContent = insertImagesAtOffsets(
              content,
              placementOffsets,
              uploaded.map(img => gutenbergImageBlock(img.url, img.alt)),
            )
            // Push the image-enriched body into the live WP post + our DB.
            // updatePost with only `content` leaves the featured image / tags
            // / status untouched (WP REST partial update).
            try { await wpService.updatePost(wpPost.id, { content: finalContent }) } catch (e) {
              console.warn('[blog-images] WP updatePost (insert images) failed:', e instanceof Error ? e.message : String(e))
            }
            if (savedPost?.id) {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              try { await supabase.from('blog_posts').update({ content: finalContent }).eq('id', savedPost.id) } catch { /* non-fatal */ }
            }
          }

          // Diagnostic: write the produced count back to the row so the
          // Content page can render a small "🖼 N body images" badge and we
          // stop having to grep Vercel logs to know if image-gen worked.
          if (savedPost?.id) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            // 'ready' ONLY when every picture is on the creator's own site.
            // This is the path that produced 23 posts marked 'ready' for a
            // creator whose site had not accepted an image since August: every
            // one of them was pointing at fal.media, which renders fine today
            // and is not his.
            const hostedCount = uploaded.filter(u => u.hosted).length
            const imagesStatus = imagesStatusOf(uploaded.length, hostedCount)
            try { await (supabase as any).from('blog_posts').update({ body_images_count: uploaded.length, images_hosted_count: hostedCount, images_status: imagesStatus }).eq('id', savedPost.id) } catch {
              // images_hosted_count arrives with migration 339; until it runs,
              // still record the status rather than losing the write.
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              try { await (supabase as any).from('blog_posts').update({ body_images_count: uploaded.length, images_status: imagesStatus }).eq('id', savedPost.id) } catch { /* non-fatal */ }
            }
          }
        } else if (savedPost?.id) {
          // No FAL_KEY on the server — the image pass can't run. Write a terminal
          // status so the row never sits on 'pending' forever (eternal "Images…"
          // spinner). Best-effort.
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          try { await (supabase as any).from('blog_posts').update({ body_images_count: 0, images_status: 'failed' }).eq('id', savedPost.id) } catch { /* non-fatal */ }
        }
      } catch (e) {
        // Sentinel "user set 0 images" — already handled above (count
        // written, log emitted). Swallow quietly so we don't log a
        // misleading "branch threw" line for an intentional opt-out.
        if (e instanceof Error && e.message === '__skip_in_body_images__') {
          // intentional skip — no further action needed
        } else {
          // The published text post stands — but log what blew up so we can see
          // it instead of staring at "no images" with zero signal.
          console.warn('[blog-images] AI-generation branch threw:', e instanceof Error ? e.message : String(e))
          if (savedPost?.id) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            try { await (supabase as any).from('blog_posts').update({ body_images_count: 0, images_status: 'failed' }).eq('id', savedPost.id) } catch { /* non-fatal */ }
          }
        }
      }
    }

    // Upgrade the SEO meta now that images + product have resolved — promote the
    // AI hero to og:image and use the real Amazon product name/image. Skipped
    // when nothing improved over the guaranteed early write. Best-effort.
    if (heroImageUrl || schemaProductName !== generated.title || schemaProductImage !== initialProductImage) {
      await writeSeoMeta(heroImageUrl || ytThumb, schemaProductName, schemaProductImage, amazonStep?.product?.price ?? null)
    }

    // Purge the page cache LAST — now content + images + SEO meta are all
    // written — so the JSON-LD/meta render immediately. Uses the same proven
    // path as the dashboard "Purge All" button (re-POST customizations →
    // litespeed_purge_all + wp_cache_flush), WITH auth, so it purges even on a
    // site with no customizations saved. Best-effort.
    await wpService.purgeCache((wp as Record<string, unknown> | null)?.blog_customizations)
  }

  if (isServiceCall) {
    // Async job — nobody is waiting on latency, so run the image/fact-check work
    // INLINE. The job then completes only once images are attached (the runner
    // waits for this response), eliminating the after()-cutoff that left async
    // posts image-less. Best-effort: the post is already published, so a failure
    // here must never fail the job — log and move on.
    try {
      await deferredWork()
    } catch (e) {
      console.warn('[blog-generate] inline deferred work failed (post already published):', e instanceof Error ? e.message : String(e))
    }
  } else {
    // Interactive request: defer so the response returns immediately.
    after(deferredWork)
  }

  // ── AIO readiness score (AI-answer visibility) ────────────────────────────
  // Score the final post for how quotable it is by AI answer engines, persist it
  // (blog_posts.aio jsonb, migration 266 — best-effort so an older DB never fails
  // the publish), and return it so the composer can badge it immediately.
  let aio: ReturnType<typeof scoreAio> | null = null
  try {
    aio = scoreAio({
      html: content,
      faqCount: extractFaqFromHtml(content).length,
      // The Product node is emitted exactly when there is a product to name
      // (writeSeoMeta above); a post with none has no product facts to score.
      hasProductSchema: !!(effectiveAsin || productUrl),
      hasAuthorAuthority: !!(authorBio && authorBio.trim()),
      // True today because the post is new. It is judged again whenever it is
      // read (lib/aio-score withFreshnessNow), so it expires with the post.
      hasFreshness: true,
    })
  } catch { /* scoring is best-effort — never block a publish */ }
  if (savedPost?.id) {
    // The gate's findings travel with the score: what still reads as AI, and,
    // for a held post, why it is a draft. Written even when scoring failed,
    // because a hold with no record is a draft nobody is told about.
    const record = { ...(aio ?? {}), tells: tells.slice(0, 12), ...(titleFix ? { titleFix } : {}), ...(brandFixes.size ? { brandFix: { brand: officialBrand, from: [...brandFixes] } } : {}), ...(heldForReview ? { held: { at: new Date().toISOString(), reasons: heldReasons } } : {}) }
    // A REBUILD KEEPS THE HOLD. The post's status is left as it was (a held
    // draft stays a draft), so the reason it is held stays on screen with it.
    if (!heldForReview && existingWpPostId && !existingIsThisJobsPost) {
      try {
        const { data: prior } = await (supabase as any).from('blog_posts').select('aio').eq('id', savedPost.id).maybeSingle()
        const priorHeld = (prior?.aio as { held?: unknown } | null)?.held
        if (priorHeld) (record as Record<string, unknown>).held = priorHeld
      } catch { /* nothing to keep */ }
    }
    try { await (supabase as any).from('blog_posts').update({ aio: record }).eq('id', savedPost.id) } catch { /* column absent pre-266 */ }
  }

  // ── THE IMAGE, CHECKED LAST, ON WORDPRESS ─────────────────────────────────
  // Step 8.5 sets the featured image early, and a lot happens after it. Posts
  // (autopilot's above all) still turned up live with none, and the only thing
  // that ever put one back was the heal job. So the post is read back once the
  // run is done: no image means set it now, from the same source 8.5 uses.
  // Only featured_media is written, never status or date, so a scheduled or
  // held post is not disturbed. "Could not tell" (null) is left alone.
  if (wpPost?.id && youtubeVideoId && !thumbnailBlocked) {
    const finalMedia = await wpService.getFeaturedMedia(wpPost.id).catch(() => null)
    if (finalMedia === 0) {
      console.warn('[blog-thumbnail] no featured image at the end of the run; setting it now', { ownerId, wpPostId: wpPost.id, attempted: attemptThumb })
      try {
        const media = await uploadVideoThumbnail(wpService, { youtubeVideoId, customUrl: customBlogThumb, storedUrl: storedThumb })
        await wpService.updatePost(wpPost.id, { featured_media: media.id })
      } catch (err) {
        thumbnailBlocked = true
        console.error('[blog-thumbnail] end-of-run featured image failed', { ownerId, wpPostId: wpPost.id, reason: (err instanceof Error ? err.message : String(err)).slice(0, 200) })
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        try { if (savedPost?.id) await (supabase as any).from('blog_posts').update({ thumbnail_blocked: true }).eq('id', savedPost.id) } catch { /* column absent pre-177 */ }
      }
    }
  }

  return NextResponse.json({
    success: true,
    postId: savedPost?.id,
    aio,
    // The post's main keyword and which search boxes confirmed people type it
    // (lib/keyword-research); confirmedBy empty means none did.
    keywordResearch: keywordResearch ? { ...keywordResearch, used: generated.seoKeyword || null } : null,
    // HELD, said as held: a draft on WordPress, with the reasons.
    held: heldForReview ? { reasons: heldReasons } : null,
    // The title was changed before publishing because it did not name the product.
    titleFix,
    // Heard spellings of the brand put back to the listing's.
    brandFix: brandFixes.size ? { brand: officialBrand, from: [...brandFixes] } : null,
    aiTells: tells.length,
    wordpressPostId: wpPost.id,
    wordpressUrl: wpPost.link,
    title: generated.title,
    productUrl,
    hasImages: includeImages,
    // True when the post published but the featured thumbnail could NOT be
    // uploaded to WordPress (host WAF/plugin blocking /wp/v2/media, or the
    // connected WP user lost the upload_files cap). The UI surfaces this so it
    // isn't silent; /api/blog/reattach-thumbnails heals it once unblocked.
    thumbnailBlocked,
    // Set when the post published with a PLAIN Amazon link because the
    // creator's chosen link style could not be used. Named rather than silent:
    // a creator reported that generation "ignores the link-style setting
    // entirely" when what actually happened was a 401 from Geniuslink that the
    // catch swallowed. From his side those look the same, and only one of them
    // is something he can fix.
    linkFallbackNote,
    // false when both transcript sources failed; the article was grounded on
    // description + product info only. The client can show a soft notice —
    // the post is fine, just a bit shorter / less specific.
    transcriptUsed,
    // Which source supplied the transcript so the UI can surface it
    // (cache / youtube_api / scraper / none).
    transcriptSource,
    // Schedule echo — the schedule-publish route uses these to wire the
    // social cascade rows back to this post. Clients can also surface
    // "Scheduled for X" on the success toast.
    scheduled: isScheduled
      ? { mode: scheduleMode, scheduledFor: scheduledForIso ?? null, wpStatus }
      : null,
    // What the cascade queued here, when schedule-publish asked (null otherwise).
    cascade,
    // The creator's own photos placed here, when schedule-publish asked.
    photos,
  })
}

async function logFailure(
  supabase: Awaited<ReturnType<typeof import('@/lib/supabase/server').createServerClient>>,
  userId: string,
  videoId: string,
  jobType: 'blog_generation' | 'wp_publish' | 'blog_body_images',
  errorMessage: string,
) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await supabase.from('job_failures').insert({
    user_id: userId,
    video_id: videoId,
    job_type: jobType,
    error_message: errorMessage,
    retry_count: 0,
    // 'open' = needs attention, matching the failures API/UI vocabulary
    // (open/resolved/dismissed). The old 'pending_retry' implied an auto-retry
    // worker that never existed, so rows sat forever in a status nothing drained
    // (audit #13).
    status: 'open',
  })
}

/** Pull the shortcode out of a Geniuslink URL embedded in text.
 *  e.g. "https://geni.us/y2ClyW" -> "y2ClyW". Returns null if not found. */
function extractGeniuslinkCode(text: string | null | undefined): string | null {
  if (!text) return null
  const m = text.match(/https?:\/\/(?:www\.)?geni\.us\/([A-Za-z0-9]+)/)
  return m ? m[1] : null
}

