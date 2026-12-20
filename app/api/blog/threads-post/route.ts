import { trackPost } from '@/lib/reach-pulse'
import { NextRequest, NextResponse } from 'next/server'
import { scrubBanned } from '@/lib/scrub'
import { createServerClient } from '@/lib/supabase/server'
import { getPublishContext } from '@/lib/agency-publish'
import { decryptIntegrationRow } from '@/lib/integration-secrets'
import { channelShareUrl } from '@/lib/channel-share-url'
import { ThreadsService } from '@/services/threads'
import { createAnthropicClient } from '@/lib/anthropic'
import { tierAllowsSocial, type Tier } from '@/lib/tier'
import { capSocialText, SOCIAL_LIMITS } from '@/lib/social-cap'
import { creatorVoiceBlock } from '@/lib/creator-voice'
import { recordAnthropicUsage } from '@/lib/ai-usage'
import { readSocialCount, incrementSocialCount, evaluateSocialCap, SOCIAL_CAP } from '@/lib/social-cap'
import { metaEnabledForUser } from '@/lib/feature-flags'
import { resolveBlogPostId } from '@/lib/resolve-post-id'
import { recordSocialPermalink } from '@/lib/social-permalink'
import { spendGate } from '@/lib/ai-spend'
import { discloseSocialPost } from '@/lib/social-disclaimer'
import { parseLinkPrefs, linkPrefFor, shortPostLinks, youtubeWatchUrl, threadsLinkLines } from '@/lib/social-link-mode'
import { socialAffiliateLink } from '@/lib/social-affiliate'
import { stripBlogLinks, oneDisclosure, alreadyDiscloses } from '@/lib/social-caption-clean'
import { researchedTags } from '@/lib/hashtag-data'

// ONE DISCLOSURE, as the scheduled path writes it (lib/social-caption-clean
// oneDisclosure): the creator's own line from Brand, else Amazon's sentence
// only when an Amazon link is in the post. #ad #sponsored come from
// services/threads. Every Threads post used to say "As an Amazon Associate"
// even with no Amazon link in it (overnight audit, 2026-12-20).

export async function POST(request: NextRequest) {
  try {
    // A Virtual Assistant publishes through the owner's accounts (lib/agency-publish).
    const pub = await getPublishContext(await createServerClient())
    if ('error' in pub) return pub.error
    const { supabase, user } = pub
    if (!(await metaEnabledForUser(supabase, user))) return NextResponse.json({ error: 'Threads publishing is temporarily unavailable while our Meta integration is under review.' }, { status: 503 })

    // Threads auto-publish is Creator+ (Creator, Pro, Admin).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: tierRow } = await supabase
      .from('integrations')
      .select('tier')
      .eq('user_id', user.id)
      .single()
    const tier = (tierRow?.tier as Tier) ?? 'trial'
    if (!tierAllowsSocial(tier, 'threads')) {
      return NextResponse.json(
        { error: 'Threads auto-publish is on the Pro plan. Upgrade to Pro to post to Threads.' },
        { status: 403 },
      )
    }

    const body = await request.json() as { postId?: string; dryRun?: boolean; text?: string; postUrl?: string }
    const rawPostId = body.postId
    const dryRun = body.dryRun === true
    const overrideText = body.text?.trim()
    if (!rawPostId) return NextResponse.json({ error: 'postId required' }, { status: 400 })
    // Video-less "Published Posts" rows send the WordPress post id — resolve to
    // the blog_posts UUID so the lookup/update below don't 404 ("Post not found").
    const postId = (await resolveBlogPostId(supabase, user.id, rawPostId, body.postUrl)) || rawPostId

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const [{ data: post }, { data: integration }] = await Promise.all([
      supabase.from('blog_posts').select('*, youtube_videos(thumbnail_url, youtube_video_id)').eq('id', postId).eq('user_id', user.id).single(),
      supabase.from('integrations').select('*').eq('user_id', user.id).single(),
    ])

    const p = post as any
    // Decrypt secret columns transparently (2026-06-02 rollout).
    const ig = decryptIntegrationRow(integration as any)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: brandRow } = await supabase
      .from('brand_profiles')
      .select('learn_profile,voice_fingerprint,affiliate_disclaimer')
      .eq('user_id', user.id)
      .single()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const brand = brandRow as any

    if (!p) return NextResponse.json({ error: 'Post not found' }, { status: 404 })

    // Per-channel Geniuslink: the Threads link lands in MVP-THREADS. We resolve
    // it up front and feed it INTO the prompt so the model bakes the right link.
    const thShareUrl = (await channelShareUrl({
      supabase, post: p, channel: 'threads', userId: user.id,
      apiKey: ig?.geniuslink_api_key, apiSecret: ig?.geniuslink_api_secret,
    })) || (p.geniuslink_blog_url || p.wordpress_url)

    const thSocialCount = readSocialCount(p, 'threads')
    const thCap = evaluateSocialCap(thSocialCount)
    if (!dryRun && thCap.exceeded) {
      return NextResponse.json({
        error: `You've published this post to Threads ${SOCIAL_CAP} times. That's the per-post cap on re-publishing. Edit the post or use a different post.`,
        socialCapReached: true,
        platform: 'threads',
      }, { status: 429 })
    }

    if (!dryRun && !ig?.threads_access_token) return NextResponse.json({ error: 'Threads not connected' }, { status: 400 })
    if (!dryRun && !ig?.threads_user_id) return NextResponse.json({ error: 'Threads user ID missing. Try reconnecting Threads in Settings.' }, { status: 400 })

    let bodyText: string
    if (overrideText) {
      bodyText = overrideText
    } else {
      const gate = await spendGate(user.id, tier)
      if (gate) return gate
      const anthropic = createAnthropicClient()
      const learnBlock = creatorVoiceBlock(brand)
      const msg = await anthropic.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 300,
        messages: [{
          role: 'user',
          content: `Write a Threads post for this blog article. Make it punchy and conversational — like a creator sharing a genuine find. Start with a hook that stops the scroll. Include the blog URL. End with ONE topic tag about this exact product or subject (Threads links one tag a post), never a generic tag like #fyp or #amazonfinds. Keep the ENTIRE post under 450 characters (leave room for the disclaimer).${learnBlock ? `\n\n${learnBlock}` : ''}

Blog title: ${p.title}
Blog excerpt: ${p.excerpt || p.content?.substring(0, 300) || ''}
Blog URL: ${thShareUrl}

Write ONLY the post text, nothing else. Do not include a disclaimer or #ad tag.`,
        }],
      })
      bodyText = (msg.content[0] as { type: string; text: string }).text
      // THE ENGINE PICKS THE TAGS from the research (lib/hashtag-data
      // researchedTags); the writer's own are candidates. A post the creator
      // edited keeps their tags.
      bodyText = (await researchedTags(bodyText, { platform: 'threads', about: `${p.title || ''}\n${p.excerpt || ''}`, brand: p.title || null, userId: user.id, maxChars: 440 })).text
      recordAnthropicUsage(msg, {
        userId: user.id, tier,
        feature: 'social_threads_caption', model: 'claude-haiku-4-5-20251001',
      })
    }

    // Threads API hard caps body text at 500 chars. Cap defensively then append disclaimer.
    const sep = '\n\n'
    // Scrub BEFORE composing, so the dry-run preview returns exactly what
    // gets published. It used to scrub only inline at composition, so the
    // text handed back to the modal — and saved as scheduled_posts.body_text
    // — still contained banned words.
    bodyText = scrubBanned(bodyText)
    // THE CREATOR'S LINK CHOICE FOR THREADS (Link settings, 2026-11-23). The
    // writer is asked to include the blog URL; it comes out of the text and
    // the chosen links go after it, one per line, the store named.
    const thPref = linkPrefFor(parseLinkPrefs(ig?.social_link_modes), 'threads')
    const thAff = thPref.product ? await socialAffiliateLink(supabase, { post: p, userId: user.id, source: 'threads', apiKey: ig?.geniuslink_api_key, apiSecret: ig?.geniuslink_api_secret }) : { link: null, amazon: false }
    bodyText = stripBlogLinks(bodyText, { urls: [thShareUrl, p.wordpress_url, p.geniuslink_blog_url], siteUrls: [p.wordpress_url] })
    const thLinks = shortPostLinks(thPref, { blogUrl: thShareUrl, videoUrl: youtubeWatchUrl(p.youtube_videos?.youtube_video_id), affiliateLink: thAff.link, amazonDestination: thAff.amazon })
    const thAmazon = thLinks.some((l) => l.kind === 'product') && thAff.amazon
    const thDisclosure = alreadyDiscloses(bodyText) ? '' : `${sep}${oneDisclosure(brand?.affiliate_disclaimer, thAmazon)}`
    const fullText = capSocialText(bodyText, SOCIAL_LIMITS.threads, `${thLinks.length ? `${sep}${threadsLinkLines(thLinks)}` : ''}${thDisclosure}`)

    if (dryRun) {
      // THE PREVIEW IS WHAT POSTS: services/threads discloses the text it sends.
      return NextResponse.json({ ok: true, dryRun: true, text: bodyText.trim(), finalText: discloseSocialPost(fullText, 'threads') })
    }

    // Use YouTube thumbnail (hero image with person + product)
    const imageUrl = p.youtube_videos?.thumbnail_url || null

    const threads = new ThreadsService(ig.threads_access_token, ig.threads_user_id)
    const result = await threads.createPost(fullText, imageUrl ?? undefined)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await supabase.from('blog_posts').update({ threads_post_id: result.id }).eq('id', postId).eq('user_id', user.id)
    // Store the real public permalink (Threads has none derivable from the id),
    // so the brand-recap can actually link to the Threads post. Best-effort.
    if (result.permalink) await recordSocialPermalink(supabase, postId!, 'threads', result.permalink)
    // PULSE ON EVERY PLATFORM (lib/reach-pulse trackPost): this post's tags, for what earns reach.
    await trackPost({ userId: user.id, platform: 'threads', postId: result.id, caption: fullText, productText: p.title, postUrl: result.permalink || null })
    await incrementSocialCount(supabase, postId!, 'threads')

    return NextResponse.json({
      ok: true,
      postId: result.id,
      publishCount: thSocialCount + 1,
      isLastAllowed: thCap.willBeLast,
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unknown error'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
