// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Per-channel share links. When a post/product goes out to a specific social
// channel, its link is minted into that channel's Geniuslink group (MVP-FACEBOOK,
// MVP-PINTEREST, …) so the Geniuslink dashboard shows clicks BY SOURCE — Facebook
// vs Pinterest vs X vs the blog. One geni.us link belongs to one group, so
// "per channel" means a separate short code per channel (same destination).
//
// Two entry points:
//   channelShareUrl  — the blog URL for a blog_posts row, cached per (post,
//                      channel) on blog_posts.geniuslink_channel_urls.
//   channelWrapLink  — any destination (a direct product/affiliate link, a deal
//                      URL) wrapped in the channel group, no per-post cache.
//
// Everything is best-effort: with no Geniuslink creds or an API hiccup, these
// return the plain URL so a post NEVER fails to go out. A channel with no group
// of its own (the blog, Link in Bio) is wrapped without a group.

import { createGeniuslinkService } from '@/services/geniuslink'
import { decryptIntegrationRow } from '@/lib/integration-secrets'
import { resolveGeniuslinkChannelGroupId, channelKey } from '@/lib/geniuslink-group'
import { canUsePassport } from '@/lib/feature-access'
import { normalizeTier } from '@/lib/tier'
import { pickLinkStyle, geniuslinkCreds } from '@/lib/link-style'
import { rememberBlogUrl, rememberLinkDestination } from '@/lib/social-disclaimer'

/** The Geniuslink credentials to wrap this share with, or null when Geniuslink
 *  is not the creator's chosen style. The rule is lib/link-style pickLinkStyle,
 *  the same function getLinkStyle uses, so a share link and a YouTube
 *  description can never disagree about a creator's style. Only the read is
 *  local: link-cloak imports this module, so calling back into it would be a
 *  cycle. Answering with the credentials rather than a yes/no is what stops the
 *  other half of the bug: a caller that passed no keys used to get the plain URL
 *  even when the creator's row had a perfectly good pair sitting in it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function geniuslinkStyleCreds(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any, userId: string,
  apiKey?: string | null, apiSecret?: string | null,
): Promise<{ key: string; secret: string } | null> {
  try {
    // select('*') so a database missing migration 274 (blog_social_link_mode)
    // costs that one column rather than failing the whole read and silently
    // making every creator 'direct'. See getLinkStyle for the full story.
    const { data: rawIg } = await supabase
      .from('integrations')
      .select('*')
      .eq('user_id', userId).maybeSingle()
    if (!rawIg) return null
    // DECRYPT before the keys are handed to geniuslinkCreds, which hands them
    // to the Geniuslink API. Reading the ciphertext produced a key Geniuslink
    // rejects, so the wrap failed and a plain tagged Amazon link went out.
    // Same omission as getLinkStyle, found by scanning for the other half.
    const ig = (decryptIntegrationRow(rawIg) ?? rawIg) as Record<string, unknown>
    if (!!ig.passport_links_enabled && canUsePassport(normalizeTier(ig.tier as string | null))) return null // Passport wins
    const creds = geniuslinkCreds(
      { geniuslinkKey: ig.geniuslink_api_key as string | null, geniuslinkSecret: ig.geniuslink_api_secret as string | null },
      { geniuslink_api_key: apiKey, geniuslink_api_secret: apiSecret },
    )
    const style = pickLinkStyle({
      passportEligible: false, // already ruled out above
      mode: (ig.blog_social_link_mode as string | null) || (ig.wrap_blog_geniuslink === true ? 'geniuslink' : ''),
      hasBitly: false, // irrelevant: this only asks "is it geniuslink?"
      hasGeniuslink: !!creds,
    })
    return style === 'geniuslink' ? creds : null
  } catch { return null }
}

interface SharePost {
  id: string
  wordpress_url?: string | null
  geniuslink_blog_url?: string | null
  geniuslink_channel_urls?: Record<string, string> | null
  title?: string | null
}

interface ChannelShareOpts {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any
  post: SharePost
  channel: string
  userId: string
  apiKey: string | null | undefined
  apiSecret: string | null | undefined
}

/**
 * The link to share for THIS blog post on THIS channel. Returns a geni.us link
 * for the blog URL minted in the channel's group (cached per post+channel), or
 * the best available plain URL when per-channel routing isn't possible.
 */
export async function channelShareUrl(opts: ChannelShareOpts): Promise<string | null> {
  const url = await channelShareUrlFor(opts)
  // EVERY ANSWER HERE IS THE BLOG, however it is wrapped. Recorded so the label
  // in front of it says so (lib/social-disclaimer): a geni.us or a cached link
  // cannot say where it lands, and "Check it out here" is not "my blog".
  rememberBlogUrl(opts.post.wordpress_url)
  rememberLinkDestination(opts.post.geniuslink_blog_url, 'blog')
  rememberLinkDestination(url, 'blog')
  return url
}

async function channelShareUrlFor(opts: ChannelShareOpts): Promise<string | null> {
  const { supabase, post, userId, apiKey, apiSecret } = opts
  const base = post.wordpress_url || null
  const fallback = post.geniuslink_blog_url || base
  const key = channelKey(opts.channel)
  // The style decides FIRST, before the creds and channel checks below.
  // `fallback` prefers a geni.us cached on the post, and a creator who has since
  // moved to Passport still has that cached value sitting on every post they
  // generated back then. Reaching the old ordering with no Geniuslink keys (the
  // exact state after disconnecting Geniuslink) handed that stale link straight
  // back, which is how a Passport creator kept sharing geni.us links.
  const creds = await geniuslinkStyleCreds(supabase, userId, apiKey, apiSecret)
  if (!creds) return base || fallback
  // No destination or a channel we don't group → best plain URL.
  if (!base || !key) return fallback

  // Cached per-channel short link on the post.
  const cache = (post.geniuslink_channel_urls && typeof post.geniuslink_channel_urls === 'object')
    ? post.geniuslink_channel_urls : {}
  const cached = cache[key]
  if (cached && /geni\.us/i.test(cached)) return cached

  try {
    const groupId = await resolveGeniuslinkChannelGroupId({ supabase, userId, channel: key, apiKey: creds.key, apiSecret: creds.secret })
    if (!groupId) return fallback
    const svc = createGeniuslinkService(creds.key, creds.secret)
    const url = await svc.createLink(base, (post.title || 'Blog post').slice(0, 120), { groupId })
    if (url && /geni\.us/i.test(url)) {
      // Merge into the per-channel cache on the row (best-effort).
      await supabase.from('blog_posts')
        .update({ geniuslink_channel_urls: { ...cache, [key]: url } })
        .eq('id', post.id)
        .then(() => undefined, () => undefined)
      return url
    }
  } catch { /* fall through to the plain URL */ }
  return fallback
}

interface ChannelWrapOpts {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any
  destination: string
  channel: string
  userId: string
  apiKey: string | null | undefined
  apiSecret: string | null | undefined
  label?: string
}

/**
 * Wrap an arbitrary destination (a direct product/affiliate link, a deal URL) in
 * the channel's Geniuslink group. Returns a geni.us link on success, otherwise
 * the destination unchanged. No per-post cache — use for one-off/quick-post links.
 * Skips wrapping a link that's already a geni.us link.
 */
/** Why a wrap did or did not happen. Every value except 'ok' and
 *  'already-wrapped' means a PLAIN link is about to be published. */
export type WrapReason =
  | 'ok'               // a geni.us link was created
  | 'already-wrapped'  // the destination was already a geni.us link
  | 'no-destination'
  | 'no-creds'         // Geniuslink is not this creator's style, or keys missing
  | 'no-group'         // the channel's Geniuslink group could not be resolved
  | 'api-failed'       // createLink returned nothing, or not a geni.us URL
  | 'error'            // the call threw

/** Which way a geni.us link was minted, when one was:
 *   'channel-group' into the channel's MVP-<CHANNEL> group (social channels),
 *   'ungrouped'     with no group, for a channel that has none ('blog',
 *                   'linkbio', or none given), the way lib/weekly-digest
 *                   resolveAffiliateUrl has always wrapped.
 *  null when no link was minted here. */
export type WrapPath = 'channel-group' | 'ungrouped' | null

export interface WrapResult { url: string; reason: WrapReason; path: WrapPath }

/**
 * The same wrap, but it says what happened.
 *
 * channelWrapLink has SEVEN exits that return the plain destination and six of
 * them are failures. A creator whose Geniuslink keys stopped working got a
 * published Facebook post carrying a raw amazon.com/dp/...?tag=... link, with
 * nothing anywhere to say the wrap had been attempted and lost — reported by a
 * paying customer on 2026-09-12 with a screenshot of the post.
 *
 * Best-effort behaviour is unchanged and deliberate: a post must never fail to
 * go out because a link shortener is down. What changes is that the caller can
 * now tell the creator, instead of everyone finding out from the live post.
 */
export async function channelWrapLinkDetailed(opts: ChannelWrapOpts): Promise<WrapResult> {
  const { supabase, destination, userId, apiKey, apiSecret, label } = opts
  if (!destination) return { url: destination, reason: 'no-destination', path: null }
  if (/geni\.us/i.test(destination)) return { url: destination, reason: 'already-wrapped', path: null }
  // A CHANNEL WITH NO GROUP IS STILL WRAPPED (review 2026-12-07). Only the
  // social channels have an MVP-<CHANNEL> group, so 'blog', 'linkbio' and a
  // call with no channel used to stop here as 'unknown-channel' and publish a
  // plain link: every hand-added Link in Bio tile, every buying guide Buy
  // button and every link the Fix affiliate links tool touched, for every
  // Geniuslink creator. Those are wrapped without a group now, as
  // resolveAffiliateUrl (lib/weekly-digest) does, and `path` says which.
  const key = channelKey(opts.channel)
  // Only geni.us-wrap when Geniuslink is the creator's chosen style; otherwise
  // (Passport / Bitly / Direct) return the destination as-is.
  const creds = await geniuslinkStyleCreds(supabase, userId, apiKey, apiSecret)
  if (!creds) return { url: destination, reason: 'no-creds', path: null }
  try {
    let groupId: number | null = null
    if (key) {
      groupId = await resolveGeniuslinkChannelGroupId({ supabase, userId, channel: key, apiKey: creds.key, apiSecret: creds.secret })
      if (!groupId) return { url: destination, reason: 'no-group', path: null }
    }
    const svc = createGeniuslinkService(creds.key, creds.secret)
    const url = await svc.createLink(destination, (label || 'Link').slice(0, 120), groupId ? { groupId } : {})
    return (url && /geni\.us/i.test(url))
      ? { url, reason: 'ok', path: groupId ? 'channel-group' : 'ungrouped' }
      : { url: destination, reason: 'api-failed', path: null }
  } catch {
    return { url: destination, reason: 'error', path: null }
  }
}

/** Unchanged contract for the callers that only want the URL. */
export async function channelWrapLink(opts: ChannelWrapOpts): Promise<string> {
  return (await channelWrapLinkDetailed(opts)).url
}
