// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Build a post's featured thumbnail, and say what actually happened.
//
// WHY THIS IS A MODULE AND NOT SIXTY LINES INSIDE A ROUTE. It was sixty lines
// inside a route: the Art Director hero block, two thousand four hundred lines
// into /api/blog/generate. That made it reachable exactly one way, by
// regenerating the whole post, so a creator who only wanted a new thumbnail had
// to rewrite an article that was already fine. One reported a misspelled
// headline and asked for a way to redo just the image; there was none.
//
// SO BOTH CALLERS SHARE THIS. The generate route still runs it as part of a
// rewrite, and the rebuild button runs it on its own. A second copy would have
// been two paths that agree about the cap, the product lookup and the upload
// until the first time one of them learned something.
//
// IT REPORTS WHAT HAPPENED. The old block wrote three different console
// warnings and returned nothing, so every outcome looked the same from
// outside: over the cap, no product image, and a generator that returned null
// were one silent shrug. A button needs to tell somebody which of those it was.

import { checkNewPicture } from '@/lib/post-logo-sweep'
import { resolveProductReference } from '@/lib/resolve-product-reference'
import { generateArtDirectorBlogHero, generateArtDirectorRoundupHero } from '@/lib/art-director-pin'
import { getBrandPresetId } from '@/lib/brand-preset'
import { getAccountHeadlineStyle } from '@/lib/thumbnail-style'
import { checkUsageCap, PRIMARY_FEATURE } from '@/lib/usage-cap'
import { thumbnailCap } from '@/lib/thumb-cap'
import { checkSpendCeiling } from '@/lib/ai-spend'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Wp = any

export type HeroOutcome =
  | { ok: true; imageUrl: string | null; mediaId: number }
  /** Every one of these was a console warning and nothing else before. */
  | { ok: false; reason: 'over_cap' | 'paused' | 'no_product_image' | 'generator_failed' | 'upload_failed' | 'store_logo' | 'error'; message: string }

/** What a creator should read, per outcome. Kept beside the outcomes so a new
 *  one cannot be added without a sentence for it. */
export function heroOutcomeMessage(o: HeroOutcome): string {
  if (o.ok) return 'New thumbnail built and set on the post. It can take a minute to show.'
  switch (o.reason) {
    case 'over_cap':
      return 'You have used all your thumbnails for this billing period, so the current one is being kept.'
    case 'paused':
      return 'Generation is paused on this account, so the current thumbnail is being kept. Upgrade your plan to keep designing.'
    case 'no_product_image':
      return 'No product photo could be found for this post, and the designed thumbnail is built from one. Set the product on the video and try again.'
    case 'generator_failed':
      return 'The thumbnail could not be designed this time. Nothing changed on the post, so try again in a moment.'
    case 'upload_failed':
      return 'The thumbnail was designed but WordPress would not accept it. The old one is still on the post.'
    case 'store_logo':
      return 'The new thumbnail came back with a store logo on it, so MVP threw it away. The old one is still on the post; try again.'
    default:
      // NEVER THE RAW EXCEPTION. `message` is whatever an SDK threw, which is
      // for the log, not for somebody deciding what to do next. The sentence
      // says the one thing they actually need: the post is as it was.
      return 'The thumbnail could not be rebuilt, so the current one is still on the post. Try again in a moment.'
  }
}

/**
 * Design a new featured image for a post and set it.
 *
 * NOTHING IS REMOVED ON FAILURE. Every exit leaves whatever the post already
 * had, because a post with the wrong thumbnail is better than a post with none,
 * and that is the state a half-finished rebuild would leave behind.
 */
export async function rebuildPostHero(opts: {
  supabase: Sb
  wpService: Wp
  userId: string
  tier: string | null
  /** The WordPress post to set the image on. */
  wpPostId: number
  /** The video this post was written from, for the product photo. */
  video: { id?: string | null; title?: string | null; product_image_url?: string | null } | null
  description?: string | null
  asin?: string | null
  /** Every product the video covers (a comparison, migration 375). Two or
   *  more make a hero that shows all of them (Seb, 2026-10-12). */
  asins?: string[] | null
  wordpressUrl?: string | null
  fallbackTitle: string
  slug: string
  periodStart?: string | null
  periodEnd?: string | null
  traceTag?: string
}): Promise<HeroOutcome> {
  const tag = opts.traceTag || '[blog-adthumb]'
  try {
    // PAID ACTION, SO IT COUNTS AGAINST THE SAME ALLOWANCE the Thumbnail
    // Generator enforces. A rebuild button that did not count would be a way to
    // spend without a cap simply by pressing it repeatedly.
    // The allowance as the generator counts it (lib/thumb-cap).
    const tc = await thumbnailCap(opts.supabase, opts.userId, opts.tier)
    const thumbCapLimit = tc.limit
    if (typeof thumbCapLimit === 'number') {
      const cap = await checkUsageCap(
        opts.supabase, opts.userId,
        [...PRIMARY_FEATURE.thumbnail, 'yt_thumb_graphic'],
        thumbCapLimit,
        opts.periodStart ?? tc.periodStart,
        opts.periodEnd ?? tc.periodEnd,
      )
      if (cap?.exceeded) {
        console.warn(`${tag} thumbnail cap reached for tier ${opts.tier} — keeping the current thumb`)
        return { ok: false, reason: 'over_cap', message: 'thumbnail cap reached' }
      }
    }

    // THE THUMBNAIL CAP ALONE IS A CALENDAR-MONTH COUNT, so for a free account
    // it renewed on the 1st and never noticed the trial had ended. The spend
    // ceiling closes an expired trial and every over-budget account here too.
    const spend = await checkSpendCeiling(opts.userId, opts.tier)
    if (!spend.allowed) {
      console.warn(`${tag} spend ceiling or closed trial for tier ${opts.tier}, keeping the current thumb`)
      return { ok: false, reason: 'paused', message: 'spend ceiling reached or trial over' }
    }

    // TWO OR MORE PRODUCTS: one hero that shows them all, built from each
    // product's own photo. Fewer than two photos found falls back to the
    // single-product hero below, so the post is never left without one.
    const many = [...new Set((opts.asins ?? []).map((a) => String(a || '').trim().toUpperCase()).filter((a) => /^[A-Z0-9]{10}$/.test(a)))].slice(0, 4)
    if (many.length >= 2) {
      const refs = await Promise.all(many.map((a) => resolveProductReference({
        title: null, description: null, asin: a, traceTag: `${tag}[${a}]`, userId: opts.userId, tier: opts.tier,
      }).catch(() => null)))
      const products = refs.map((r, i) => r?.productImageUrl ? { imageUrl: r.productImageUrl, title: (r.productTitle || `Product ${i + 1}`).split(/[,|(\[]/)[0].trim().slice(0, 80) } : null)
        .filter((x): x is { imageUrl: string; title: string } => !!x)
      if (products.length >= 2) {
        const multi = await generateArtDirectorRoundupHero({
          presetId: await getBrandPresetId(opts.userId),
          products, category: opts.fallbackTitle, kind: 'guide',
          userId: opts.userId, tier: opts.tier,
        })
        if (multi) return await placeHero(opts, multi, products.map((p) => p.title).join(' vs '), tag)
        console.warn(`${tag} comparison hero failed, falling back to the single-product hero`)
      }
    }

    const ref = await resolveProductReference({
      uploadedUrl: (opts.video?.product_image_url || '')?.trim() || null,
      title: opts.video?.title ?? null,
      description: opts.description ?? null,
      asin: opts.asin ?? null,
      wordpressUrl: opts.wordpressUrl ?? null,
      traceTag: tag,
      userId: opts.userId,
      tier: opts.tier,
    })
    if (!ref.productImageUrl) {
      console.warn(`${tag} no product image resolved — keeping the current thumb`)
      return { ok: false, reason: 'no_product_image', message: 'no product image resolved' }
    }

    const hero = await generateArtDirectorBlogHero({
      presetId: await getBrandPresetId(opts.userId),
      productImageUrl: ref.productImageUrl,
      productTitle: ref.productTitle || opts.fallbackTitle,
      productContext: (opts.description || '').slice(0, 700),
      userId: opts.userId,
      tier: opts.tier,
      headlineStyle: await getAccountHeadlineStyle(opts.supabase, opts.userId),
    })
    if (!hero) {
      console.warn(`${tag} hero generation returned null — keeping the current thumb`)
      return { ok: false, reason: 'generator_failed', message: 'hero generation returned null' }
    }
    return await placeHero(opts, hero, ref.productTitle || opts.fallbackTitle, tag)
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    console.warn(`${tag} failed — keeping the current thumb:`, message)
    return { ok: false, reason: 'error', message }
  }
}

/** Check a designed hero for store logos, upload it and set it on the post.
 *  Shared by the single-product and the comparison hero, so both keep the
 *  current thumb on any failure. */
async function placeHero(
  opts: { wpService: Wp; wpPostId: number; slug: string; userId: string; tier: string | null },
  hero: { data: string; mediaType: string },
  title: string,
  tag: string,
): Promise<HeroOutcome> {
  // NEVER A STORE LOGO (lib/post-logo-sweep checkNewPicture): thrown away,
  // and the current thumb is kept.
  const logo = await checkNewPicture({ base64: hero.data, mediaType: hero.mediaType }, { userId: opts.userId, tier: opts.tier ?? null, feature: 'new_picture_logo_check' }, { title })
  if (!logo.ok) {
    console.warn(`${tag} hero had a store logo (${logo.marks.join(', ')}) — thrown away, keeping the current thumb`)
    return { ok: false, reason: 'store_logo', message: `the picture showed ${logo.marks.join(', ')}, so it was not used` }
  }
  const media = await opts.wpService.uploadImageFromBase64(hero.data, `${opts.slug}-adhero.jpg`, hero.mediaType)
  if (!media?.id) {
    return { ok: false, reason: 'upload_failed', message: 'WordPress did not return a media id' }
  }
  await opts.wpService.updatePost(opts.wpPostId, { featured_media: media.id })
  console.log(`${tag} set Art Director hero`, { mediaId: media.id })
  return { ok: true, imageUrl: media.source_url || null, mediaId: media.id }
}
