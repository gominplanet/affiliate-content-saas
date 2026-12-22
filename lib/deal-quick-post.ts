// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Shared core for Deal Radar "Quick post to socials", used by BOTH the immediate
// POST route and the scheduled-post cron. Given an ASIN + platforms (+ optional
// caption / story), it resolves the deal, the creator's affiliate link (wrapped
// per-platform via Geniuslink when connected), a price-safe caption, and fires
// the post. Extracted so scheduling reuses the exact same publish path instead
// of a divergent copy.

import { researchedTags } from '@/lib/hashtag-data'
import { recordProductPostLinks } from '@/lib/product-post-links'
import { createAnthropicClient } from '@/lib/anthropic'
import { recordAnthropicUsage } from '@/lib/ai-usage'
import { scrubBanned } from '@/lib/scrub'
import { AFFILIATE_DISCLAIMER_DEFAULT } from '@/lib/social-disclaimer'
import {
  resolvePostDestination, styleForDestination, styleSwapNote, disclaimerForDestination,
} from '@/lib/post-destination'
import { publishDealToSocials, QUICK_POST_PLATFORMS, type QuickPostPlatform, type PlatformResult } from '@/lib/deal-social-publish'
import { publishDealStory } from '@/lib/deal-story-publish'
import { buildDealCardImage } from '@/lib/deal-card'
import { createGeniuslinkService } from '@/services/geniuslink'
import { resolveCloakedLinkDetailed, cloakFallbackNote, getLinkStyle } from '@/lib/link-cloak'
import { CHANNEL_GROUP_NAMES, channelKey } from '@/lib/geniuslink-group'
import type { Tier } from '@/lib/tier'
import { fetchProductFacts } from '@/services/amazon'
import { autoDmWords } from '@/lib/ig-auto-dm'

/** A deal from the member's own Deals Hub file (components/deals/DealsHubImport),
 *  stored on its scheduled row (migration 445, deal_known). Deal Radar never
 *  saw it, so the file's own window says whether it is live at post time. */
export interface KnownDeal {
  source: 'deals_hub'
  title: string
  brand?: string | null
  imageUrl?: string | null
  discountPct?: number | null
  /** The deal price is at or under the lowest price this year. */
  belowYtd?: boolean
  startsAt: string
  endsAt?: string | null
}

/** Live at `now` by the file's own window: started (a minute's grace for the
 *  clock) and not yet ended. */
export function knownDealLive(k: Pick<KnownDeal, 'startsAt' | 'endsAt'>, now = Date.now()): boolean {
  const starts = Date.parse(k.startsAt), ends = k.endsAt ? Date.parse(k.endsAt) : NaN
  if (Number.isFinite(starts) && now < starts - 60_000) return false
  if (Number.isFinite(ends) && now >= ends) return false
  return true
}

export interface DealQuickPostInput {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any                 // a Supabase client — the user's server client OR the admin client
  userId: string
  tier: Tier
  intRow: {
    user_id?: string | null
    amazon_associates_tag?: string | null
    geniuslink_api_key?: string | null
    geniuslink_api_secret?: string | null
    // Pinterest publish (only needed when `pinterest` is set).
    pinterest_access_token?: string | null
    pinterest_board_id?: string | null
    pinterest_pin_target?: string | null
  } | null
  asin: string
  platforms: QuickPostPlatform[]
  /** Pinterest is a separate pipeline (designed pin → affiliate link), not one of
   *  the caption-link QuickPostPlatforms. When true, also publish a deal pin. */
  pinterest?: boolean
  story: boolean
  /** Instagram FEED post (the grid), separate from `story`. Both can be on. */
  instagram?: boolean
  caption?: string        // user override; blank ⇒ we auto-write a price-safe caption
  title?: string | null   // fallback title when the ASIN has rotated out of the live cache
  imageUrl?: string | null
  /** An image the creator already approved for this ASIN elsewhere (a Co-Pilot
   *  thumbnail, or one they uploaded), chosen in the quick-post modal. When set
   *  it REPLACES the product photo on every channel AND skips the deal-card
   *  overlay: painting a deal badge over art the creator designed themselves
   *  wrecks it, and the modal says as much before they post. */
  imageOverride?: string | null
  /** Send clicks to the creator's TikTok Shop showcase instead of Amazon.
   *  The showcase URL is resolved by the CALLER (from the per-post box or the
   *  saved default) so this function never has to guess which one won. */
  useShowcase?: boolean
  showcaseUrl?: string | null
  // When true (scheduled posts), REFUSE to post if the deal is no longer live on
  // the radar — a scheduled deal that has since ended must not go out. The
  // immediate path keeps false so a re-share from Price Alerts still works.
  requireLiveDeal?: boolean
  /** The deal as the member's Deals Hub file gave it, for a deal Deal Radar
   *  never carried. Its window decides "live" when requireLiveDeal is set. */
  knownDeal?: KnownDeal | null
}

export interface DealQuickPostOutput {
  results: Array<{ platform: string; ok: boolean; url?: string; error?: string; note?: string; queued?: boolean }>
  caption: string | null
  geniuslinkNote: string | null
  // Set only when requireLiveDeal blocked the whole post because the deal ended.
  dealEnded?: boolean
  // Set when the caller didn't supply a tag (nothing was posted).
  missingTag?: boolean
  /** Where the clicks actually went. 'showcase' only when a valid showcase link
   *  was used; a post that asked for one and fell back reads 'amazon' here and
   *  carries the reason in destinationNote. */
  destinationKind?: 'amazon' | 'showcase'
  /** Why the destination or the link style is not what was asked for. */
  destinationNote?: string | null
}

/**
 * Run a Deal Radar quick post. Errors on individual platforms are captured per
 * platform (never thrown); only setup problems (missing tag, ended deal when
 * requireLiveDeal) short-circuit with a flag so the caller can message it.
 */
export async function executeDealQuickPost(input: DealQuickPostInput): Promise<DealQuickPostOutput> {
  const { db, userId, tier, intRow, platforms, story: wantStory, requireLiveDeal } = input
  const asin = (input.asin || '').trim().toUpperCase()

  let { data: deal } = await db.from('deal_radar_cache')
    .select('asin,title,brand,image_url,discount_pct,deal_quality,lowest_label')
    .eq('asin', asin).maybeSingle()

  // A DEAL FROM THE MEMBER'S OWN DEALS HUB FILE: its own start and end say
  // whether it is live, not the radar, which never carried it.
  const known = input.knownDeal && input.knownDeal.source === 'deals_hub' ? input.knownDeal : null
  if (known) {
    if (requireLiveDeal && !knownDealLive(known)) return { results: [], caption: null, geniuslinkNote: null, dealEnded: true }
    if (!deal) {
      let image = (known.imageUrl || '').trim() || null
      // The file may carry no picture: the listing's own, best effort.
      if (!image) {
        try {
          const p = await Promise.race([fetchProductFacts(asin), new Promise<null>((r) => setTimeout(() => r(null), 20_000))])
          image = p?.imageUrl || p?.images?.[0] || null
        } catch { /* posted without a product photo; the platform results say so */ }
      }
      deal = {
        asin, title: known.title, brand: known.brand ?? null, image_url: image,
        discount_pct: known.discountPct ?? null, deal_quality: null,
        lowest_label: known.belowYtd ? 'Lowest price this year' : null,
      }
    }
  }

  if (!deal) {
    // Scheduled posts: an ASIN that has dropped out of the radar means the deal
    // is over. Do NOT post a stale deal — that's the whole caveat behind
    // scheduling deals. Immediate re-shares fall back to the supplied title.
    if (requireLiveDeal) {
      return { results: [], caption: null, geniuslinkNote: null, dealEnded: true }
    }
    const fbTitle = (input.title || '').trim()
    if (!fbTitle) return { results: [], caption: null, geniuslinkNote: null, dealEnded: true }
    deal = { asin, title: fbTitle, brand: null, image_url: input.imageUrl || null, discount_pct: null, deal_quality: null, lowest_label: null }
  }
  const dealImage = (deal.image_url as string | null) || null
  const override = (input.imageOverride || '').trim() || null

  const results: Array<{ platform: string; ok: boolean; url?: string; error?: string }> = []
  // The designed deal card, built inside the text-platform branch below. Held
  // here so the Instagram branch can reuse the SAME image rather than posting
  // the bare product photo when no text platform was selected.
  let postImageForIg: string | null = override
  let baseCaption: string | null = null
  let geniuslinkNote: string | null = null

  const dealTitle = (deal.title as string) || null
  const tag = (intRow?.amazon_associates_tag || '').trim()
  // The creator's Link style, resolved ONCE, then applied per channel through the
  // single resolver — Passport / Geniuslink / Bitly / Direct all cloak the same
  // way. One link per platform so each channel's clicks attribute to its own group.
  const linkStyle = await getLinkStyle(db, userId)

  // WHERE THE CLICKS GO. Amazon unless this post opted into the creator's
  // TikTok Shop showcase. See lib/post-destination for why the ASIN is dropped
  // on a showcase post (Passport would geo-route it back to Amazon and the post
  // would look right while doing the opposite of what was asked).
  const destination = resolvePostDestination({
    asin, amazonTag: tag,
    useShowcase: input.useShowcase === true,
    showcaseUrl: input.showcaseUrl,
  })
  const styled = styleForDestination(destination, linkStyle.style, { passportAvailable: linkStyle.style === 'passport' })
  const effectiveStyle = { ...linkStyle, style: styled.style }
  let destinationNote: string | null = destination.note || styleSwapNote(styled.changedFrom, styled.style)

  const taggedLink = destination.url
  const cloakAsin = destination.asinForCloak
  const platformLinks: Partial<Record<QuickPostPlatform, string>> = {}
  if (platforms.length) {
    await Promise.all(platforms.map(async (p) => {
      const r = await resolveCloakedLinkDetailed({ supabase: db, userId, destination: taggedLink, asin: cloakAsin, channel: p, source: p, label: dealTitle, config: effectiveStyle })
      platformLinks[p] = r.url
      // SAY IT WHEN THE LINK IS NOT THE ONE THEY ASKED FOR. This used to call
      // resolveCloakedLink, which returns a bare string, so a failed Geniuslink
      // wrap published a raw amazon.com/dp/...?tag=... link and told nobody. A
      // paying creator found out from her own live Facebook post and had been
      // editing links by hand on Facebook ever since, one at a time, believing
      // that was the product.
      //
      // First reason wins: with several platforms failing for one cause, six
      // copies of the same sentence is not six times the information.
      if (!geniuslinkNote) {
        const note = cloakFallbackNote(r)
        if (note) geniuslinkNote = note
      }
    }))
  }
  // Pinterest is a separate pipeline — its own cloaked link (MVP-PINTEREST group).
  let pinLink: string | null = null
  if (input.pinterest) {
    const r = await resolveCloakedLinkDetailed({ supabase: db, userId, destination: taggedLink, asin: cloakAsin, channel: 'pinterest', source: 'pinterest', label: dealTitle, config: effectiveStyle })
    pinLink = r.url
    if (!geniuslinkNote) {
      const note = cloakFallbackNote(r)
      if (note) geniuslinkNote = note
    }
  }

  // ── Link-friendly text platforms ──
  if (platforms.length) {
    // Passport builds its own per-country tags; every other style needs the US
    // tag. A showcase post needs neither: no part of its link is Amazon's, so
    // demanding an Associates tag would block a creator who does not sell on
    // Amazon at all from posting.
    if (!tag && effectiveStyle.style !== 'passport' && destination.kind !== 'showcase') {
      return { results: [], caption: null, geniuslinkNote: null, missingTag: true }
    }
    const link = platformLinks[platforms[0]] || taggedLink

    const { data: brand } = await db.from('brand_profiles')
      .select('affiliate_disclaimer,name,logo_url').eq('user_id', userId).maybeSingle()
    // The default names Amazon Associates. On a showcase post that is a false
    // statement about where the money comes from, so the disclosure still ships
    // but stops naming the wrong programme. A creator's own wording always wins.
    const disclaimer = disclaimerForDestination(
      destination.kind,
      brand?.affiliate_disclaimer as string | null,
      AFFILIATE_DISCLAIMER_DEFAULT,
    )

    let cap = (input.caption || '').trim()
    if (!cap) {
      try {
        const anthropic = createAnthropicClient()
        const msg = await anthropic.messages.create({
          model: 'claude-haiku-4-5-20251001',
          max_tokens: 220,
          messages: [{ role: 'user', content: `Write a punchy social caption for this ${destination.kind === 'showcase' ? 'product' : 'Amazon deal'}.

Product: ${deal.title}${deal.brand ? ` (${deal.brand})` : ''}
${destination.suppressAmazonClaims
  // The price signal is Amazon price history. Over a TikTok showcase link it is
  // a claim about a store the reader is not being sent to, so it is withheld
  // rather than reworded.
  ? 'This post links to the creator\'s own TikTok Shop showcase, NOT to Amazon. Do NOT mention Amazon, Amazon prices, discounts, percentages off, or any "lowest price" claim — you do not know what it costs there.'
  : (deal.lowest_label ? `Price signal: ${deal.lowest_label}.` : '')}

Rules:
- 1-2 short sentences. A strong hook + why it's worth grabbing now.
- Say it's on sale / a great price RIGHT NOW. Do NOT state any specific price or "was" price, and do NOT invent a percentage — the number changes and the post lives forever.
- Do NOT include a link or the word "link" — we append the link ourselves.
- At most ONE hashtag, only if natural. Plain text, no markdown.
- Never claim you personally tested or own the product.

Return ONLY the caption text.` }],
        })
        cap = ((msg.content[0] as { type: string; text: string }).text || '').trim()
        recordAnthropicUsage(msg, { userId, tier, feature: 'deal_social_caption', model: 'claude-haiku-4-5-20251001' })
      } catch (capErr) {
        console.warn('[deal-quick-post] caption generation failed — using a simple fallback:', capErr instanceof Error ? capErr.message : capErr)
      }
    }
    cap = scrubBanned(cap).slice(0, 600)
    if (!cap) cap = (deal.title as string).slice(0, 200)
    baseCaption = cap

    // Turn the bare product photo into a designed deal card (product + a bold
    // qualitative hook + brand chip). Best-effort — falls back to the raw photo.
    const postImage = override || (await buildDealCardImage(dealImage, {
      dealQuality: deal.deal_quality as string | null,
      lowestLabel: deal.lowest_label as string | null,
      discountPct: deal.discount_pct as number | null,
      brandName: (brand?.name as string | null) ?? (deal.brand as string | null),
      logoUrl: brand?.logo_url as string | null,
    })) || dealImage
    postImageForIg = postImage

    const textResults: PlatformResult[] = await publishDealToSocials({
      // The engine picks the hashtags unless the creator wrote the caption.
      pickTags: !(input.caption || '').trim(),
      supabase: db, userId,
      deal: { asin, title: deal.title as string, imageUrl: postImage },
      // Passport on → each platform's own MVP-<CHANNEL> geo link; off → the
      // per-platform Geniuslink map (or the shared tagged fallback via `link`).
      link, links: platformLinks, baseCaption: cap, disclaimer, platforms,
      // THE STORE THE LINK GOES TO (Seb, 2026-10-19: every link says where it
      // goes). A showcase post links to the creator's TikTok Shop, and said
      // "Grab it on Amazon" because no store was passed.
      retailerLabel: destination.kind === 'showcase' ? 'TikTok Shop' : 'Amazon',
      // A scheduled deal post is one nobody is there for.
      queueSource: requireLiveDeal ? 'deal_scheduled' : 'deal',
    })
    results.push(...textResults)
  }

  // ── Pinterest (designed pin → geni.us affiliate link) ──
  // Separate pipeline from the caption-link platforms above: reuses the
  // Amazon-Influencer pin path (design the pin, point it at the affiliate link,
  // FTC disclosure + board handled). A tag is what makes the pin earn, so require
  // one, matching the text-platform behaviour.
  if (input.pinterest) {
    const tag = (intRow?.amazon_associates_tag || '').trim()
    // Same reasoning as the text platforms: a pin pointing at a TikTok showcase
    // earns through TikTok, so an Associates tag is not what makes it earn.
    if (!tag && destination.kind !== 'showcase' && !results.length && !wantStory) {
      return { results: [], caption: baseCaption, geniuslinkNote, missingTag: true }
    }
    // A DEAL RADAR PIN IS ONE OF THE MONTH'S PINS (Seb, 2026-12-22; lib/blog-
    // pin-cap). Used up, the pin is not designed or posted and the member reads
    // why; the other platforms in the same post still go.
    const { pinCapBlock, recordDealPin } = await import('@/lib/blog-pin-cap')
    const pinsFull = await pinCapBlock(userId, 'deal')
    const { publishDealPin } = await import('@/lib/deal-pin')
    const pinRes = pinsFull
      ? { ok: false as const, url: undefined, error: pinsFull, note: undefined, needsLinkPage: undefined, setupPath: undefined }
      : await publishDealPin({
        userId, tier, intRow: intRow ?? null,
        asin, title: deal.title as string, productImageUrl: override || dealImage,
        linkOverride: pinLink,
      })
    if (pinRes.ok) recordDealPin(userId, tier)
    // needsLinkPage rides along so the modal can offer "Set up Link in Bio" as
    // a step rather than printing a sentence and leaving them to find it. A pin
    // refused for this reason is one setup away from working, which reads very
    // differently from a platform rejecting your content.
    results.push({
      platform: 'pinterest', ok: pinRes.ok, url: pinRes.url, error: pinRes.error,
      ...(pinRes.needsLinkPage ? { needsLinkPage: true, setupPath: pinRes.setupPath } : {}),
    })
    if (pinRes.note && !geniuslinkNote) geniuslinkNote = pinRes.note
  }

  // ── Instagram FEED post (designed deal card + caption) ──
  //
  // Its own branch, not a QUICK_POST_PLATFORMS entry, for the same reason
  // Pinterest has one: those six are the text-caption path, where the link is
  // IN the caption. Instagram needs an image and puts no clickable link in the
  // caption at all, so it shares the story's shape rather than the tweet's.
  //
  // Reuses publishToInstagram, the same publisher the Amazon hub uses, so the
  // affiliate-link resolution, the FTC disclosure and the note on a failed
  // link cloak are identical on both surfaces rather than a second copy that
  // drifts.
  if (input.instagram) {
    try {
      if (!postImageForIg && !dealImage) throw new Error('Instagram needs a product image and Amazon did not return one for this deal.')
      const { publishToInstagram } = await import('@/lib/amazon-social-publish')
      const ig = await publishToInstagram({
        db, userId, tier: tier as never,
        intRow: (intRow ?? {}) as never,
        // dealImage is the bare product photo and can be null when Amazon gave
        // us nothing. Instagram cannot post without an image, so refuse clearly
        // rather than let the publisher throw an opaque Meta error.
        imageUrl: (postImageForIg || dealImage) as string,
        asin, productTitle: deal.title as string,
        // The engine picks Instagram's tags for a caption MVP wrote; the creator's own goes as written.
        caption: baseCaption ? ((input.caption || '').trim() ? baseCaption : (await researchedTags(baseCaption, { platform: 'instagram', about: deal.title as string, brand: deal.title as string, userId })).text) : undefined,
        postType: 'feed',
        // THE SAME DESTINATION AS EVERY OTHER CHANNEL IN THIS POST. Without it a
        // showcase deal put an Amazon tile on Link in Bio, so the "Link in bio"
        // caption sent Instagram shoppers to the store the creator opted out of.
        useShowcase: destination.kind === 'showcase',
        showcaseUrl: destination.kind === 'showcase' ? destination.url : null,
      })
      // The post's own Auto-DM (lib/ig-auto-dm): one that failed or waits on
      // Instagram is in ig.note, said below like every other note. A note is
      // a warning on this window, so one that is on is not put here.
      results.push({ platform: 'instagram', ok: true, url: ig.url ?? undefined })
      if (ig.note && !geniuslinkNote) geniuslinkNote = ig.note
      // An earlier note must not hide one about the Auto-DM.
      const dmNote = ig.autoDm && (!ig.autoDm.ok || !ig.autoDm.ready) ? autoDmWords(ig.autoDm) : null
      if (dmNote && geniuslinkNote && !geniuslinkNote.includes(dmNote)) geniuslinkNote = `${geniuslinkNote} ${dmNote}`
    } catch (e) {
      results.push({ platform: 'instagram', ok: false, error: e instanceof Error ? e.message : 'Instagram post failed.' })
    }
  }

  // ── Instagram Story (baked-in "LINK IN BIO" CTA) ──
  if (wantStory) {
    const headline = deal.deal_quality === 'excellent' ? 'HOT DEAL' : 'ON SALE NOW'
    const s = await publishDealStory({
      supabase: db, userId,
      deal: { asin, title: deal.title as string, imageUrl: override || dealImage },
      headline,
    })
    results.push({ platform: 'instagram_story', ok: s.ok, url: s.ok ? 'https://www.instagram.com/' : undefined, error: s.error })
  }

  // Keep each live post's address, so Brand recap can show it to the brand
  // later (migration 379). Best effort: it never changes what is reported.
  await recordProductPostLinks(userId, asin, results, 'deal_post')

  // Report where the clicks ACTUALLY went, not where they were meant to. A post
  // that asked for the showcase and fell back to Amazon returns 'amazon' here,
  // with destinationNote carrying the reason.
  return {
    results, caption: baseCaption, geniuslinkNote,
    destinationKind: destination.kind,
    destinationNote,
  }
}

/**
 * For each selected platform, wrap the tagged Amazon URL into a Geniuslink short
 * URL routed to a group named after the platform (FACEBOOK, TWITTER, …), creating
 * the group on first use. Best-effort throughout — anything we can't wrap keeps
 * the bare tagged link, which still earns.
 */
export async function buildPlatformGeniuslinks(
  gKey: string,
  gSecret: string,
  destination: string,
  title: string,
  platforms: QuickPostPlatform[],
): Promise<{ links: Partial<Record<QuickPostPlatform, string>>; note: string | null }> {
  const out: Partial<Record<QuickPostPlatform, string>> = {}
  let note: string | null = null
  const capture = (msg: string) => { if (!note) note = msg }
  if (!gKey || !gSecret) return { links: out, note }
  const svc = createGeniuslinkService(gKey, gSecret)

  let groupsByName = new Map<string, number>()
  try {
    const groups = await svc.listGroups()
    groupsByName = new Map(groups.map((g) => [String(g.Name || '').trim().toLowerCase(), g.Id]))
  } catch (err) {
    const m = err instanceof Error ? err.message : String(err)
    console.warn('[deal-quick-post] geniuslink listGroups failed — will still try default-group links:', m)
    capture(`Geniuslink: ${m}`)
  }

  for (const p of platforms) {
    // Unified per-channel group name (MVP-FACEBOOK, …) so deal posts land in the
    // SAME buckets as the rest of MVP's per-channel attribution, not a separate
    // bare-named group.
    const name = CHANNEL_GROUP_NAMES[channelKey(p) || ''] || `MVP-${p.toUpperCase()}`.slice(0, 20)
    try {
      let groupId = groupsByName.get(name.toLowerCase()) ?? null
      if (!groupId) {
        try {
          groupId = await svc.createGroup(name)
          if (groupId) groupsByName.set(name.toLowerCase(), groupId)
        } catch (gErr) {
          console.warn(`[deal-quick-post] geniuslink createGroup(${name}) failed — using default group:`, gErr instanceof Error ? gErr.message : gErr)
        }
      }
      const label = `${title} — ${name}`.slice(0, 120)
      let url: string
      try {
        url = await svc.createLink(destination, label, groupId ? { groupId, note: `Deal Radar | ${name}` } : {})
      } catch (linkErr) {
        console.warn(`[deal-quick-post] geniuslink grouped createLink for ${p} failed — retrying in default group:`, linkErr instanceof Error ? linkErr.message : linkErr)
        url = await svc.createLink(destination, label, {})
      }
      if (url && /^https?:\/\//i.test(url)) out[p] = url
    } catch (err) {
      const m = err instanceof Error ? err.message : String(err)
      console.warn(`[deal-quick-post] geniuslink wrap failed for ${p} — using tagged link:`, m)
      capture(`Geniuslink: ${m}`)
    }
  }
  return { links: out, note }
}
