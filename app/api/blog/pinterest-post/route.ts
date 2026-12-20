/**
 * POST /api/blog/pinterest-post
 * Publishes a pin from assets the user reviewed in the preview modal.
 * Publish logic is shared via lib/pin-publish.
 */
import { trackPost } from '@/lib/reach-pulse'
import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { getPublishContext } from '@/lib/agency-publish'
import { tierAllowsSocial, type Tier } from '@/lib/tier'
import { publishPinForPost, PinPublishError } from '@/lib/pin-publish'
import { isDesignedPin, describePinDowngrade, pinDesignTag } from '@/lib/pin-design-outcome'
import { buildPinAssets } from '@/lib/pin-assets'
import { getAccountHeadlineStyle } from '@/lib/thumbnail-style'
import { decryptIntegrationRow } from '@/lib/integration-secrets'
import { readSocialCount, incrementSocialCount, evaluateSocialCap, SOCIAL_CAP } from '@/lib/social-cap'
import { getWordPressCredentials } from '@/lib/wordpress-sites'
import { resolveBlogPostId } from '@/lib/resolve-post-id'
import { recordSocialPermalink } from '@/lib/social-permalink'
import { socialPermalink } from '@/lib/brand-recap'
import { syntheticWpPost } from '@/lib/wp-post-fallback'
import { blogPinLink } from '@/lib/pin-product-link'
import { spendGate } from '@/lib/ai-spend'
import { blogPinCapBlock, recordBlogPin } from '@/lib/blog-pin-cap'

export const maxDuration = 60

export async function POST(request: NextRequest) {
  // A Virtual Assistant publishes through the owner's accounts (lib/agency-publish).
  const pub = await getPublishContext(await createServerClient())
  if ('error' in pub) return pub.error
  const { supabase, user } = pub

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: tierRow } = await supabase
    .from('integrations').select('tier').eq('user_id', user.id).single()
  const tier = (tierRow?.tier as Tier) ?? 'trial'
  if (!tierAllowsSocial(tier, 'pinterest')) {
    return NextResponse.json(
      { error: 'Pinterest auto-publish is on the Pro plan. Upgrade to pin to Pinterest.' },
      { status: 403 },
    )
  }

  const gate = await spendGate(user.id, tier)
  if (gate) return gate
  // A blog pin is one of the month's pins (lib/blog-pin-cap).
  const pinsLeft = await blogPinCapBlock(user.id)
  if (pinsLeft) return NextResponse.json({ error: pinsLeft, capExceeded: true, cap: 'pins' }, { status: 429 })

  const { postId: rawPostId, title, description, imageBase64, mediaType, fallbackImageUrl, postUrl, linkTarget } = await request.json()
  if (!rawPostId) return NextResponse.json({ error: 'postId required' }, { status: 400 })
  if (!description) return NextResponse.json({ error: 'description required' }, { status: 400 })
  // Video-less rows send the WordPress post id — resolve to the blog_posts UUID.
  const postId = (await resolveBlogPostId(supabase, user.id, rawPostId, postUrl)) || rawPostId

  // .maybeSingle so a missing row → null (WordPress-only post falls through to
  // the synthetic-post path) rather than erroring.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [{ data: post }, { data: integration }] = await Promise.all([
    supabase.from('blog_posts').select('id,user_id,title,wordpress_url,wordpress_post_id,wordpress_site_id,social_publish_counts,video_id,content').eq('id', postId).eq('user_id', user.id).maybeSingle(),
    supabase.from('integrations').select('user_id,pinterest_access_token,pinterest_board_id,pinterest_pin_target,pinterest_fallback_board,amazon_associates_tag,geniuslink_api_key,geniuslink_api_secret').eq('user_id', user.id).single(),
  ])
  // No MVP record → pin straight from the WordPress post. `hasRow` gates the
  // post-publish DB writes (there's no row to persist pin id / cap counts on).
  const hasRow = !!post
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let p: any = post
  if (!p) {
    if (!postUrl) return NextResponse.json({ error: 'Post not found' }, { status: 404 })
    p = syntheticWpPost({ wpPostId: rawPostId, url: postUrl, title, image: fallbackImageUrl })
  }

  // Multi-site: resolve WP credentials for the SAME site the post lives on
  // so the Pinterest pin's category-board lookup hits the right WP install.
  const wpSite = await getWordPressCredentials(
    supabase,
    user.id,
    (p as { wordpress_site_id?: string | null }).wordpress_site_id,
  )

  const pinSocialCount = readSocialCount(p, 'pinterest')
  const pinCap = evaluateSocialCap(pinSocialCount)
  if (pinCap.exceeded) {
    return NextResponse.json({
      error: `You've published this post to Pinterest ${SOCIAL_CAP} times. That's the per-post cap on re-publishing. Edit the post or use a different post.`,
      socialCapReached: true,
      platform: 'pinterest',
    }, { status: 429 })
  }

  // If the caller didn't send a pre-composed pin image (the manual preview
  // modal does; a bulk "push a few socials at once" action does NOT — it only
  // passes the horizontal thumbnail as fallbackImageUrl), build the SAME
  // vertical 2:3 pin the preview makes, server-side. Otherwise Pinterest gets
  // the raw landscape thumbnail — the exact off-brand pin a creator reported.
  let effImageBase64 = imageBase64
  let effMediaType = mediaType
  // Null when the caller supplied a pre-composed image: we did not make it, so
  // we do not know how it was made and must not guess. Recording a confident
  // 'art-director' there would rebuild the exact blind spot being closed.
  let builtDesign: string | null = null
  if (!effImageBase64 && hasRow) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: fullPost } = await (supabase as any)
        .from('blog_posts').select('*').eq('id', postId).eq('user_id', user.id).maybeSingle()
      if (fullPost) {
        const a = await buildPinAssets(fullPost, { userId: user.id, tier: null }, { artDirector: true, headlineStyle: await getAccountHeadlineStyle(supabase, user.id) })
        if (a.imageBase64) { effImageBase64 = a.imageBase64; effMediaType = a.mediaType }
        // Record what we actually built, same as the two crons. This route is
        // the manual + bulk path and it had the identical blind spot: it asked
        // for the designed pin, took whatever bytes came back, and wrote down
        // nothing. A pin posted from here looked exactly like a designed one in
        // the database.
        builtDesign = pinDesignTag(a.outcome)
        if (!isDesignedPin(a.outcome.design)) {
          console.warn(`[pinterest-post] post ${postId}: shipping ${builtDesign}. ${describePinDowngrade(a.outcome, true) ?? ''}`)
        }
      }
    } catch { /* compose failed — fall back to fallbackImageUrl (thumbnail) */ }
  }

  try {
    // Decrypt the integrations row before handing it to publishPinForPost
    // (2026-06-02 rollout — the pin lib reads pinterest_access_token raw).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const decIg = decryptIntegrationRow(integration as any)
    // Blog/Product toggle: when the creator chose "Product", resolve the direct
    // product link server-side (the full tagged Amazon URL, never a short
    // link) so the pin links there instead of the blog. The disclosure is
    // already in `description`. Falls back to the blog link if none resolves.
    // Where the pin goes: the per-pin choice (Blog / Product / Link in Bio),
    // else the creator's setting (migration 382). Not available falls back to
    // the blog post, and the answer says so.
    const target = linkTarget === 'product' || linkTarget === 'shop' || linkTarget === 'blog' ? linkTarget : 'default'
    const chosen = await blogPinLink(supabase, user.id, p, decIg, target).catch(() => ({ url: null, target: 'blog' as const, note: null }))
    const linkOverride: string | null = chosen.url
    const { pinId } = await publishPinForPost({
      p, ig: decIg, site: wpSite, title, description,
      imageBase64: effImageBase64, mediaType: effMediaType, fallbackImageUrl,
      linkOverride,
    })
    // Counted once it is on Pinterest (lib/blog-pin-cap).
    recordBlogPin(user.id, tier)
    // Persist pin id + bump the per-post cap counter — only when there's a real
    // blog_posts row (a synthetic WP-only post has no id to write to).
    if (hasRow) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await supabase.from('blog_posts')
        .update(builtDesign ? { pinterest_pin_id: pinId, pin_design: builtDesign } : { pinterest_pin_id: pinId })
        .eq('id', postId).eq('user_id', user.id)
      // Record the canonical pin URL so the brand-recap links straight to it.
      await recordSocialPermalink(supabase, postId, 'pinterest', socialPermalink.pinterest(pinId))
      await incrementSocialCount(supabase, postId, 'pinterest')
    }
    // PULSE ON EVERY PLATFORM (lib/reach-pulse trackPost): this post's tags, for what earns reach.
    await trackPost({ userId: user.id, platform: 'pinterest', postId: pinId, caption: description, productText: title })
    return NextResponse.json({
      ok: true,
      pinId,
      // Where the pin actually went, and why when it is not what was chosen.
      pinTarget: chosen.target, pinTargetNote: chosen.note,
      publishCount: pinSocialCount + 1,
      isLastAllowed: pinCap.willBeLast,
    })
  } catch (e) {
    if (e instanceof PinPublishError) return NextResponse.json({ error: e.message }, { status: e.status })
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Pinterest pin failed' }, { status: 500 })
  }
}
