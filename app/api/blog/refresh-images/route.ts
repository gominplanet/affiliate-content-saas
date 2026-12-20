/**
 * POST /api/blog/refresh-images
 *
 * Re-run ONLY the in-article image step on an already-published post — for when
 * the original generation shipped text-only (image stage failed / was cut off).
 * Strips any existing body images, regenerates from real video frames (retouched)
 * or the product photo, re-inserts at section headings, and updates WordPress.
 *
 * Body: { wordpressPostId: number, capturedFrames?: string[] (jpeg data URLs) }
 */
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createWordPressService } from '@/services/wordpress'
import { isStalePostError, WP_STALE_POST_MESSAGE } from '@/lib/wp-errors'
import { composeWithGptImage, rehostToFal, GPT_IMAGE_COMPOSE_LOW_COST_MODEL } from '@/lib/thumbnail-generators'
import { fetchStoryboardFrames } from '@/lib/youtube-storyboards'
import { verifyProductMatch } from '@/lib/product-image'
import { resolveProductReference } from '@/lib/resolve-product-reference'
import { normalizeTier, allowedBlogImages, tierHas } from '@/lib/tier'
import { spendGate } from '@/lib/ai-spend'
import { NO_BRAND_IMAGE_CLAUSE, isRetailerSiteImage } from '@/lib/image-guard'
import { createAdminClient } from '@/lib/supabase/admin'
import { forgetLogoScan, checkNewPicture } from '@/lib/post-logo-sweep'
import { gutenbergImageBlock, pickBodyImageOffsets, insertImagesAtOffsets } from '@/lib/blog-body-images'
import { SHOT_PERSPECTIVES, sectionHeadings, generateBodyImagePrompts } from '@/lib/blog-image-prompts'
import { fal } from '@fal-ai/client'
import { credsForPost, checkSamePost } from '@/lib/post-site'
import { fetchWithTimeout } from '@/lib/fetch-timeout'
import { imagesStatusOf } from '@/lib/images-status'
import { readUserPhotos } from '@/lib/place-user-photos'

export const maxDuration = 300

const SHOTS = ['close-up detail shot', 'in-use lifestyle shot', 'in a clean home setting', 'three-quarter angle', 'flat-lay overhead', 'on a bright surface']

export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const reqBody = (await request.json()) as { wordpressPostId?: number; postId?: string; capturedFrames?: string[]; userImageUrls?: string[] }
  const { wordpressPostId, capturedFrames } = reqBody
  if (!wordpressPostId) return NextResponse.json({ error: 'wordpressPostId required' }, { status: 400 })
  // User-supplied in-article photos (up to 3). When present, we place THESE and
  // skip AI generation entirely — same rule as the immediate generate path. This
  // is what carries the creator's own photos onto a SCHEDULED post (the schedule
  // flow generates with images off, then calls this route). modernday.tech ticket.
  let userImageUrls: string[] = Array.isArray(reqBody.userImageUrls)
    ? reqBody.userImageUrls.filter(u => typeof u === 'string' && /^https?:\/\//.test(u)).slice(0, 3)
    : []

  // THE POST BY ITS OWN ROW when the caller knows it. WordPress numbers repeat
  // across a creator's sites, so two posts can share one; that used to error
  // as "not found", or worse, pick a row whose site was not this post's.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let q = (supabase as any)
    .from('blog_posts')
    .select('id,video_id,title,slug,content,image_prompts,wordpress_site_id,wordpress_url')
    .eq('user_id', user.id)
    .eq('wordpress_post_id', wordpressPostId)
  if (reqBody.postId) q = q.eq('id', reqBody.postId)
  const { data: postRows } = await q.limit(2)
  if ((postRows ?? []).length > 1) {
    return NextResponse.json({ error: 'Two of your posts on different sites share this WordPress number, so MVP cannot tell which one to change. Replace the pictures from the post\u2019s own row.' }, { status: 409 })
  }
  const post = (postRows ?? [])[0] as { id: string; video_id: string | null; title: string | null; slug: string | null; content: string | null; image_prompts: unknown; wordpress_site_id: string | null; wordpress_url: string | null } | undefined
  if (!post) return NextResponse.json({ error: 'Post not found.' }, { status: 404 })
  // THE CREATOR'S OWN PHOTOS, KEPT ON THE POST (migration 472, lib/place-user-photos):
  // Retry images and Add images place THOSE again rather than AI pictures
  // over them (support, 2026-11-23). Read on its own so a database without
  // the column still loads the post.
  if (!userImageUrls.length) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: keptPhotos } = await (supabase as any).from('blog_posts').select('user_image_urls').eq('id', post.id).maybeSingle()
      userImageUrls = readUserPhotos(keptPhotos?.user_image_urls)
    } catch { /* before 472: nothing kept */ }
  }

  // We STILL need the integrations row for tier + amazon_associates_tag —
  // those are per-user, not per-site. WP credentials come from the
  // wordpress_sites row associated with this post (multi-site routing:
  // refreshing a post on the Wine blog must hit Wine, not the default).
  // .maybeSingle() — trial users may not have an integrations row;
  // tier defaults to 'trial' via normalizeTier(undefined). Audit fix
  // 2026-06-02 (was throwing 500 on trial-tier image refresh attempts).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: wp } = await supabase
    .from('integrations')
    .select('tier,amazon_associates_tag')
    .eq('user_id', user.id)
    .maybeSingle()
  const tier = normalizeTier(wp?.tier)

  // Tier restructure 2026-06-04: Refresh Images is Studio+ per tier matrix.
  // (Was previously ungated — Trial/Creator could hit the route directly
  // and burn FAL credits even though /seo and Library UIs hide the button.)
  if (!tierHas(tier, 'refreshImages')) {
    return NextResponse.json({
      error: 'Refresh Images is a Pro feature. Upgrade to re-render the photos on any of your published posts.',
      code: 'tier_not_allowed',
    }, { status: 403 })
  }

  // Monthly AI-spend circuit breaker — re-rendering images burns FAL/Gemini
  // credits, so this expensive path must respect the per-account ceiling like
  // every other generation route (was the one image route still ungated).
  const spendBlocked = await spendGate(user.id, tier)
  if (spendBlocked) return spendBlocked

  // The site this post's own address is on (lib/post-site credsForPost), not
  // its saved site id alone: a post filed under the wrong site id had its whole
  // body written onto another blog's post with the same number.
  const site = await credsForPost(supabase, user.id, post)
  if (!site) {
    return NextResponse.json({ error: 'The site this post is on is not connected, so nothing was changed.' }, { status: 400 })
  }
  // Pass the proxy secret (4th arg) so the updatePost write takes the header-safe
  // proxy path — without it, proxy-only hosts (header-stripping WAF/LiteSpeed)
  // fail the write AFTER the images were generated and billed. Matches every
  // other write route.
  const wpService = createWordPressService(site.wordpress_url ?? '', site.wordpress_username ?? '', site.wordpress_app_password ?? '', site.wordpress_api_token ?? undefined)
  // And that number on that site is still this post, BEFORE anything is
  // generated or billed.
  const same = await checkSamePost(wpService, wordpressPostId, post.wordpress_url)
  if (!same.ok) return NextResponse.json({ error: same.error }, { status: 409 })
  // THE BODY WORDPRESS HAS NOW, read before anything is generated or billed
  // (Seb, 2026-12-20: "read the live post first always"): pictures are
  // replaced in the post as the creator left it, never in MVP's older copy.
  const liveRead = await wpService.readRawPost(wordpressPostId)
  if (!liveRead.ok) {
    return NextResponse.json({ error: `MVP could not read this post as it is on WordPress now (${liveRead.reason.slice(0, 160)}), so nothing was changed and nothing was charged. Try again in a moment.`, code: 'live_read_failed' }, { status: 502 })
  }
  const liveBody = liveRead.content

  // ── Resolve the product image (uploaded photo → Amazon → linked store page) ─
  let productTitle = (post.title as string) || ''
  let productImageUrl: string | null = null
  // blog_posts.video_id is the youtube_videos DB id (UUID) for single reviews,
  // but the youtube native id for comparison posts — match either.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let vid: any = null
  {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await supabase
      .from('youtube_videos').select('youtube_video_id,title,description,product_image_url')
      .eq('user_id', user.id).eq('id', post.video_id ?? '').maybeSingle()
    vid = data
  }
  if (!vid) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await supabase
      .from('youtube_videos').select('youtube_video_id,title,description,product_image_url')
      .eq('user_id', user.id).eq('youtube_video_id', post.video_id ?? '').maybeSingle()
    vid = data
  }
  const description = (vid?.description as string) || ''

  // EPC / Creator-Connections posts have no source video — the helper accepts
  // a `campaignAsin` fallback for them. Look it up so the helper can use it
  // if every other path fails.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: camp } = await supabase
    .from('campaigns').select('asin').eq('user_id', user.id).eq('blog_post_id', post.id).maybeSingle()

  // SINGLE SOURCE OF TRUTH for product-reference resolution. Every step
  // (Amazon scrape, page gallery, vision picker, junk-URL filter, retry)
  // lives in lib/resolve-product-reference — improving it improves blog
  // generation, refresh-images, thumbnails, and scripts in lockstep.
  const traceTag = `[refresh-images:${post.id.slice(0, 8)}]`
  const ref = await resolveProductReference({
    uploadedUrl: (vid?.product_image_url as string | null) ?? null,
    title: (vid?.title as string | null) ?? null,
    description,
    campaignAsin: (camp?.asin as string | null) ?? null,
    wordpressUrl: site.wordpress_url ?? null,
    traceTag,
    userId: user.id,
    tier,
  })
  productImageUrl = ref.productImageUrl
  if (ref.productTitle) productTitle = ref.productTitle

  fal.config({ credentials: process.env.FAL_KEY ?? '' })

  // Real HD frames source: first whatever the body sent (legacy / admin
  // retries), then server-side storyboard fetch from YouTube — no extension,
  // no background tab — so the in-article images get retouched FROM real
  // video scenes. Falls back to Kontext on the product photo if both fail.
  let inFrames = (Array.isArray(capturedFrames) ? capturedFrames : [])
    .filter(x => typeof x === 'string' && x.startsWith('data:image/'))
    .slice(0, 4)
  if (inFrames.length === 0 && (vid?.youtube_video_id as string | undefined)) {
    try {
      const sb = await fetchStoryboardFrames(vid!.youtube_video_id as string, { maxFrames: 4 })
      if (sb.length > 0) inFrames = sb.map(f => f.dataUrl)
    } catch { /* fall through to product re-stage */ }
  }
  const frameRefs: string[] = []
  for (const f of inFrames) {
    const u = await rehostToFal(f); if (u) frameRefs.push(u)
  }
  let falProductRef: string | null = null
  if (productImageUrl) {
    try {
      const r = await fetchWithTimeout(productImageUrl, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(12000) })
      if (!r.ok) {
        console.warn(`${traceTag} step:fetch-product-image NON-OK`, { productImageUrl, httpStatus: r.status })
      } else {
        falProductRef = await fal.storage.upload(await r.blob())
        console.log(`${traceTag} step:fal-upload ok`, { falProductRef: falProductRef?.slice(0, 100) })
      }
    } catch (e) {
      console.warn(`${traceTag} step:fetch-or-fal-upload FAILED`, { productImageUrl, error: e instanceof Error ? e.message : String(e) })
    }
  }
  if (!process.env.FAL_KEY) {
    return NextResponse.json({ error: 'Image generation is not configured.' }, { status: 500 })
  }

  // Strip the existing body images so we don't duplicate, then regenerate.
  // And any picture that is an Amazon site graphic rather than a product photo
  // (its logo, from a blocked page), wherever it sits in the post.
  const stripped = liveBody.replace(/<!-- wp:image[\s\S]*?<!-- \/wp:image -->\s*/g, '')
    .replace(/<img\b[^>]*?\ssrc=["']([^"']+)["'][^>]*>/gi, (tag, src: string) => (isRetailerSiteImage(src) ? '' : tag))
  const words = stripped.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length

  // ── User-supplied in-article photos ───────────────────────────────────────
  // When the creator uploaded their own photos, place THOSE (re-hosted on WP for
  // a permanent URL) and skip every AI step. This is the path that carries a
  // scheduled post's own photos: the schedule flow generates with images off,
  // then the client calls this route with userImageUrls. Mirrors the immediate
  // generate route's user-image block.
  if (userImageUrls.length > 0) {
    // `hosted` records whether the photo ACTUALLY LANDED on the creator's site,
    // as opposed to being embedded from wherever it already lived. Without it
    // `uploaded.length` is the same either way and this route wrote 'ready'
    // either way, which is how 186 published posts came to be pointing at
    // pictures their owners do not hold. See lib/images-status.
    const uploaded = (await Promise.all(userImageUrls.map(async (src, i) => {
      const alt = `${(post.title as string) || 'product'} — photo ${i + 1}`
      try {
        const media = await wpService.uploadImageFromUrl(src, `${post.slug || 'post'}-body${i + 1}.jpg`)
        return media?.source_url
          ? { url: media.source_url, alt, hosted: true }
          : { url: src, alt, hosted: false } // fallback: embed the public URL directly
      } catch {
        return { url: src, alt, hosted: false }
      }
    }))).filter((r): r is { url: string; alt: string; hosted: boolean } => !!r?.url)

    if (uploaded.length === 0) return NextResponse.json({ error: 'Could not attach your photos — try again in a moment.' }, { status: 502 })

    const offsets = pickBodyImageOffsets(stripped, uploaded.length)
    const finalContent = insertImagesAtOffsets(stripped, offsets, uploaded.map(img => gutenbergImageBlock(img.url, img.alt)))
    try { await wpService.updatePost(wordpressPostId, { content: finalContent }) }
    catch (err) {
      if (isStalePostError(err)) return NextResponse.json({ error: WP_STALE_POST_MESSAGE, code: 'wp_post_deleted' }, { status: 410 })
      return NextResponse.json({ error: `WordPress update failed: ${err instanceof Error ? err.message : 'unknown'}` }, { status: 502 })
    }
    const userHostedCount = uploaded.filter(u => u.hosted).length
    const userImagesStatus = imagesStatusOf(uploaded.length, userHostedCount)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    try { await (supabase as any).from('blog_posts').update({ content: finalContent, body_images_count: uploaded.length, images_hosted_count: userHostedCount, images_status: userImagesStatus }).eq('id', post.id) } catch {
      // images_hosted_count arrives with migration 339. PostgREST rejects the
      // whole statement over one unknown column, so retry without it rather
      // than lose the status too.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      try { await (supabase as any).from('blog_posts').update({ content: finalContent, body_images_count: uploaded.length, images_status: userImagesStatus }).eq('id', post.id) } catch { /* non-fatal */ }
    }
    // New pictures: the Logo check looks at this post again.
    await forgetLogoScan(createAdminClient(), post.id)
    return NextResponse.json({
      ok: true,
      count: uploaded.length,
      hostedCount: userHostedCount,
      imagesStatus: userImagesStatus,
      placed: offsets.length,
      similarPairs: [],
      userImages: true,
    })
  }

  // The user hitting Refresh / Re-roll Images / the auto-trigger
  // after generation has EXPLICITLY opted into images for this call.
  // Their Brand Profile "0 — text only" pref applies to the default
  // path (initial generation without the checkbox), NOT to this
  // route. If they explicitly invoke refresh, give them images.
  // Honor 1..4 from brand pref so they get their preferred count;
  // 0 / null falls through to word-scaled default. 2026-06-08 fix
  // for "every time I click Include photos, no images" report.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: brand } = await supabase
    .from('brand_profiles').select('blog_image_count').eq('user_id', user.id).maybeSingle()
  const rawPref = (brand as { blog_image_count?: number | null } | null)?.blog_image_count
  const userImageCount = typeof rawPref === 'number' && rawPref > 0 ? rawPref : null
  const requested = allowedBlogImages(tier, words, userImageCount)
  console.log('[refresh-images] count resolved', {
    userId: user.id, postId: post.id, brandPref: rawPref ?? null, resolvedCount: requested,
  })
  const count = Math.max(1, requested)
  const altBase = productTitle || (post.title as string) || 'product'

  // Distinct per-image scene prompts (shared with blog generation) so the
  // body photos aren't near-duplicates — each gets its own setting/use-case.
  const ip = (post.image_prompts as { hero?: string; lifestyle?: string; setting?: string } | null) || null
  const scenePrompts = await generateBodyImagePrompts({
    count,
    productTitle: altBase,
    headings: sectionHeadings(stripped),
    base: { hero: ip?.hero || '', lifestyle: ip?.lifestyle || '', setting: ip?.setting || '' },
    ctx: { userId: user.id, tier },
  })

  const results = await Promise.all(Array.from({ length: count }, async (_unused, i) => {
    const shot = SHOTS[i % SHOTS.length]
    const perspective = SHOT_PERSPECTIVES[i % SHOT_PERSPECTIVES.length]
    const slot = scenePrompts[i]
    const scene = (slot?.prompt || '').trim()
    // AI-written alt for this exact image. Falls back to the legacy
    // "<product> — <shot>" descriptor if the slot didn't ship an alt.
    const altForThisImage = (slot?.alt && slot.alt.trim()) || `${altBase} — ${shot}`
    try {
      let url: string | undefined
      // Track the engine that actually produced the image for cost telemetry.
      let bodyModel: string = GPT_IMAGE_COMPOSE_LOW_COST_MODEL
      // Primary: re-render the REAL product photo (from the affiliate/Amazon
      // link) into a fitting setting — accurate product, not a guessed frame.
      if (falProductRef) {
        // Identity-preserving re-render via Nano Banana (Gemini Imagen).
        // Mirrors the same swap done in blog/generate: Kontext drifted on
        // ~half of in-article images (showing "an office chair" rather than
        // THIS office chair). Nano Banana holds the exact reference identity
        // — same model that powers the thumbnail composer that works well.
        const prompt = `Identity-preserving re-render of the product in the reference image. Keep its EXACT shape, colour, materials, proportions, surface texture, and every on-product branding/logo/label/text element IDENTICAL to the reference — do not redesign, restyle, simplify, swap, or invent any product. Treat the reference as ground truth for what the product LOOKS LIKE, nothing more.

CRITICAL — IGNORE all overlay graphics on the reference: the reference may be an Amazon listing or A+ Content infographic with headlines like "Ultimate ___" or "Premium ___", checkmark badges, circle callouts saying things like "Non-Slip" or "Stable Frame", feature-highlight pills, arrows pointing at product parts, side-by-side panels, or any marketing text/graphic overlay. DO NOT reproduce ANY of those elements. DO NOT copy the reference's composition, layout, framing, or staging. The output must contain ZERO overlay text, ZERO badges, ZERO callouts, ZERO marketing graphics. Strip ALL of that away and use ONLY the physical product itself.

CHANGE the entire scene: brand-new background, brand-new context, brand-new lighting, brand-new camera angle and distance, brand-new product position/orientation. The product is the ONLY thing that carries over from the reference.

Render as a polished magazine-quality editorial photo shown as a ${perspective}${scene ? `: ${scene}` : ', set naturally in a real-world setting that fits how it is actually used'}. If a realistic setting truly doesn't fit, stage the unchanged product on a clean surface against a VIBRANT colour-pop / gradient background with soft studio lighting, reflections, and depth.

Realistic shadows and lighting. This must read as a COMPLETELY different photo from the article's other images — different background and environment, different surface, different lighting and time of day, different camera distance and angle. Do NOT reuse the reference photo's pose, framing, or background.

${NO_BRAND_IMAGE_CLAUSE} Landscape 4:3, photorealistic editorial product photography, no added text/captions/watermarks/badges/callouts/labels.`
        const out = await composeWithGptImage({
          prompt,
          referenceImageUrls: [falProductRef],
          aspectRatio: '4:3',
          numImages: 1,
          quality: 'low',
        })
        url = out[0]

        // Vision-verify the result against the reference. If the model
        // drifted (returned a different product), retry once with a
        // stricter prompt. If the retry still misses, fall back to the
        // bare reference photo — better the actual product than a wrong
        // one in a magazine setting. Same safety net as blog/generate.
        if (url) {
          const v = await verifyProductMatch(falProductRef, url, productTitle, { userId: user.id, tier })
          console.log('[refresh-images] verify', { i, match: v.match, reason: v.reason })
          if (!v.match) {
            const stricter = `IDENTITY-LOCKED render. The reference image is the GROUND TRUTH for what "${productTitle}" PHYSICALLY looks like — nothing else. The previous attempt rendered a DIFFERENT product, which is wrong. Copy the product from the reference EXACTLY — same shape, same colour, same cut-out / texture / pattern, same number of components, same on-product branding/text. Do NOT substitute a similar-looking product.

STRIP any overlay text, headlines, checkmark badges, callout circles, feature pills, comparison panels, or marketing graphics that may be on the reference — those are NOT part of the product, do not reproduce them.

Place the product in a COMPLETELY NEW real-world scene — do NOT copy the reference's composition/pose/framing. Vary the angle and position. Background${scene ? `: ${scene}` : ''}.

${NO_BRAND_IMAGE_CLAUSE} Landscape 4:3, photorealistic editorial product photography, no added text/captions/badges/callouts.`
            try {
              const retry = await composeWithGptImage({
                prompt: stricter,
                referenceImageUrls: [falProductRef],
                aspectRatio: '4:3',
                numImages: 1,
                quality: 'low',
              })
              const retryUrl = retry[0]
              if (retryUrl) {
                const v2 = await verifyProductMatch(falProductRef, retryUrl, productTitle, { userId: user.id, tier })
                console.log('[refresh-images] verify-retry', { i, match: v2.match, reason: v2.reason })
                if (v2.match) {
                  url = retryUrl
                } else {
                  console.warn('[refresh-images] both attempts failed verification — using bare reference', { i, reasons: [v.reason, v2.reason] })
                  url = falProductRef
                }
              }
            } catch { /* keep the unverified original */ }
          }
        }
      } else {
        // Same diagnostic as blog/generate: when this branch runs without a
        // product reference, every downstream image is text-only and prone
        // to "wrong product" output. Log so we can correlate Vercel logs
        // to the specific posts where this happens.
        console.warn('[refresh-images] NO product reference resolved — falling through to frame / text-only', { postId: post.id, productTitle })
      }
      // Fallback: retouch a real video frame only if no product photo resolved.
      if (!url && frameRefs.length > 0) {
        const prompt = `Turn this REAL video frame into a polished, magazine-quality editorial photo for a product-review article. Keep the SAME real people, product and scene EXACTLY — do not change identities, swap the product, or invent anything. Enhance: sharpen + add clarity, boost colour vibrancy and contrast, bright clean lighting, tidy/blur the background into a premium look. Frame as a ${perspective}. Make it clearly distinct from the article's other photos. Remove any burned-in text, captions, watermarks or player UI. ${NO_BRAND_IMAGE_CLAUSE} Photorealistic, landscape 4:3, no added text.`
        const out = await composeWithGptImage({ prompt, referenceImageUrls: [frameRefs[i % frameRefs.length]], aspectRatio: '4:3', numImages: 1, quality: 'low' })
        url = out[0]
      }
      if (!url) {
        // Last resort: text-to-image (no product photo, no frame) — vibrant.
        const prompt = `Editorial product photo of ${productTitle}, ${perspective}${scene ? `, ${scene}` : ', placed in a fitting real-world setting or against a vibrant, eye-catching colour-pop background with soft studio lighting that makes it shine'}. Sharp focus, photorealistic, 8K. ${NO_BRAND_IMAGE_CLAUSE} No text, no logos, no people.`
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const r = await fal.subscribe('fal-ai/flux-pro/v1.1' as any, {
          input: { prompt, image_size: 'landscape_4_3', num_inference_steps: 28, guidance_scale: 3.5, num_images: 1, output_format: 'jpeg', safety_tolerance: '2', seed: Math.floor(Math.random() * 1e9) + i },
          pollInterval: 3000,
        })
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        url = ((r.data as any)?.images as Array<{ url: string }> | undefined)?.[0]?.url
        bodyModel = 'fal-flux-pro-v1.1'
      }
      if (!url) return null
      // NEVER A STORE LOGO: a picture showing one is dropped, not placed.
      const logo = await checkNewPicture({ url }, { userId: user.id, tier: tier ?? null, feature: 'new_picture_logo_check' }, { title: productTitle })
      if (!logo.ok) { console.warn(`[refresh-images] item ${i} showed a store logo, dropped:`, logo.marks); return null }
      // Try WP media upload first; if it throws (Hostinger / WAF blocking the
      // multipart POST to /wp-json/wp/v2/media is the common case), embed the
      // fal URL directly so the image still renders.
      let finalUrl = url
      let hosted = false
      try {
        const media = await wpService.uploadImageFromUrl(url, `${post.slug || 'post'}-body${i + 1}.jpg`)
        if (media?.source_url) { finalUrl = media.source_url; hosted = true }
      } catch (e) {
        console.warn(`[refresh-images] item ${i} WP media upload failed, embedding fal URL directly:`, e instanceof Error ? e.message : String(e))
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      recordUsageSafe(user.id, tier, bodyModel)
      // `hosted` is the whole difference between a picture the creator owns and
      // one MVP is lending them until fal collects the file. See lib/images-status.
      return { url: finalUrl, alt: altForThisImage, hosted }
    } catch { return null }
  }))

  const uploaded = results.filter((r): r is { url: string; alt: string; hosted: boolean } => !!r)
  if (uploaded.length === 0) return NextResponse.json({ error: 'Image generation failed — try again in a moment.' }, { status: 502 })

  // ── Visual variety check (2026-06-07 P2.3 fix) ──────────────────────
  // The hard-assigned shot perspectives in lib/blog-image-prompts make
  // pre-generation prompts mechanically distinct. But Fal CAN still
  // produce visually similar outputs (close-up vs three-quarter shots
  // sometimes land too alike). One Haiku-Vision call verifies the set
  // and logs warnings. We don't auto-regen here (would double the cost
  // + latency on every refresh) — the user sees `similarPairs` in the
  // response and the Vercel log line tells admins how often this fires.
  let similarPairs: Array<[number, number]> = []
  if (uploaded.length >= 2) {
    try {
      const { createClaudeService } = await import('@/services/claude')
      const claude = createClaudeService()
      const result = await claude.checkImageDistinctness(
        uploaded.map(u => u.url),
        { userId: user.id, tier },
      )
      similarPairs = result.similarPairs
      if (similarPairs.length > 0) {
        console.warn('[refresh-images] visual variety check found similar pairs', {
          postId: post.id,
          uploaded: uploaded.length,
          pairs: similarPairs,
        })
      } else {
        console.log('[refresh-images] visual variety check passed', {
          postId: post.id,
          uploaded: uploaded.length,
        })
      }
    } catch (e) {
      console.warn('[refresh-images] visual variety check failed (non-fatal)', e instanceof Error ? e.message : String(e))
    }
  }

  // Spread images through the body. Prefers usable H2 anchors, falls
  // back to paragraph offsets in the 5%-90% body region with a minimum
  // byte-spacing guard so no two images land back-to-back. Returns
  // `count` offsets unless the post is too short to fit them.
  // See lib/blog-body-images.ts pickBodyImageOffsets.
  const offsets = pickBodyImageOffsets(stripped, uploaded.length)
  console.log('[refresh-images] placement', {
    postId: post.id,
    uploaded: uploaded.length,
    offsetsAssigned: offsets.length,
    docLength: stripped.length,
  })
  if (offsets.length < uploaded.length) {
    console.warn('[refresh-images] could not place all images — post structure has too few break points', {
      uploaded: uploaded.length,
      placed: offsets.length,
    })
  }
  const finalContent = insertImagesAtOffsets(
    stripped,
    offsets,
    uploaded.map(img => gutenbergImageBlock(img.url, img.alt)),
  )

  try { await wpService.updatePost(wordpressPostId, { content: finalContent }) }
  catch (err) {
    if (isStalePostError(err)) return NextResponse.json({ error: WP_STALE_POST_MESSAGE, code: 'wp_post_deleted' }, { status: 410 })
    return NextResponse.json({ error: `WordPress update failed: ${err instanceof Error ? err.message : 'unknown'}` }, { status: 502 })
  }
  // Persist the image-enriched body AND stamp body_images_count so the Content
  // page's diagnostic badge ("🖼 N") reflects the refresh result — otherwise a
  // post whose initial generation died at 0 images would keep showing the
  // orange ⚠ even after the user successfully re-rolled them.
  //
  // The status is earned from what landed, not assumed from what was asked
  // for. This line used to write 'ready' unconditionally, which meant a
  // re-roll onto a site that refuses uploads overwrote an honest 'hotlinked'
  // with a lie, on the very posts the generate route had marked correctly.
  const hostedCount = uploaded.filter(u => u.hosted).length
  const imagesStatus = imagesStatusOf(uploaded.length, hostedCount)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  try { await (supabase as any).from('blog_posts').update({ content: finalContent, body_images_count: uploaded.length, images_hosted_count: hostedCount, images_status: imagesStatus }).eq('id', post.id) } catch {
    // images_hosted_count arrives with migration 339. PostgREST rejects the
    // whole statement over one unknown column, so retry without it rather than
    // lose the status as well.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    try { await (supabase as any).from('blog_posts').update({ content: finalContent, body_images_count: uploaded.length, images_status: imagesStatus }).eq('id', post.id) } catch { /* non-fatal */ }
  }

  // New pictures: the Logo check looks at this post again.
  await forgetLogoScan(createAdminClient(), post.id)

  return NextResponse.json({
    ok: true,
    count: uploaded.length,
    // How many of `count` reached the creator's own site. The screen needs
    // both: "added 3 images" and "none of them are on your site" are the same
    // run, and only reporting the first is what hid this for four months.
    hostedCount,
    imagesStatus,
    placed: offsets.length,
    // Surfaced for the Library row's "Re-roll images" toast so the user
    // sees "added 3 images, but 2 look similar — consider re-rolling".
    similarPairsCount: similarPairs.length,
  })
}

// Lazy import to keep the hot path lean; usage logging must never block.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function recordUsageSafe(userId: string, tier: string, model: string) {
  import('@/lib/ai-usage').then(({ recordUsage }) => recordUsage({ userId, tier, feature: 'blog_body_image', model, images: 1 })).catch(() => {})
}
