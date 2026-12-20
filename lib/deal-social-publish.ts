// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
/**
 * Deal Radar "Quick post" — publish ONE deal (image + caption + direct
 * affiliate link) straight to the link-friendly social platforms, skipping the
 * blog. Reuses the same per-platform services the scheduled cron uses; this is
 * just a blog-independent orchestrator for a deal.
 *
 * PLATFORMS: X, Facebook, Threads, LinkedIn, Telegram, Bluesky. Deliberately
 * NOT Instagram/TikTok (their captions can't carry a clickable link — those use
 * the comment→DM / link-in-bio mechanic instead), and NOT Pinterest (our pins
 * link to the blog per Amazon+Pinterest ToS, see lib/pin-publish).
 *
 * Each platform runs in its own try/catch and returns an independent result, so
 * one failure never blocks the others.
 */
import { checkPageLinkPost, recordPageLinkPost } from '@/lib/facebook-link-budget'
import {
  decryptIntegrationRow, encryptIntegrationWrite,
} from '@/lib/integration-secrets'
import { resolveSocialAccount } from '@/lib/social-accounts'
import { capSocialText, SOCIAL_LIMITS } from '@/lib/social-cap'
import { pickForPlatforms } from '@/lib/hashtag-data'
import { withTags, type TagPlatform } from '@/lib/hashtag-engine'
import { createTweet, refreshAccessToken as refreshTwitter } from '@/services/twitter'
import { resolveXMedia, rememberXScopes } from '@/lib/x-media'
import { tierAllowsSocial, type Tier } from '@/lib/tier'
import { postToXWithOneRetry, xPostKey, xFailedAttempts, xDroppedMessage, X_ATTEMPTS_PER_POST } from '@/lib/x-retry'
import { createFacebookService } from '@/services/facebook'
import { queueForGroup } from '@/lib/facebook-queue'
import { QUEUED_NOTE, queuedWords, type QueueSource } from '@/lib/facebook-queue-words'
import { createAdminClient } from '@/lib/supabase/admin'
import { ThreadsService } from '@/services/threads'
import { createLinkedInService } from '@/services/linkedin'
import { sendPhoto, sendMessage, escapeMarkdownV2 } from '@/services/telegram'
import { createSession as blueskySession, createPost as blueskyPost } from '@/services/bluesky'

export type QuickPostPlatform = 'twitter' | 'facebook' | 'threads' | 'linkedin' | 'telegram' | 'bluesky'
export const QUICK_POST_PLATFORMS: QuickPostPlatform[] = ['twitter', 'facebook', 'threads', 'linkedin', 'telegram', 'bluesky']
export const QUICK_POST_LABELS: Record<QuickPostPlatform, string> = {
  twitter: 'X', facebook: 'Facebook', threads: 'Threads', linkedin: 'LinkedIn', telegram: 'Telegram', bluesky: 'Bluesky',
}

export interface DealForPost { asin: string; title: string; imageUrl: string | null }
export interface PlatformResult {
  platform: QuickPostPlatform
  ok: boolean
  url?: string
  error?: string
  /** A post that SUCCEEDED but is not what was asked for — today, an X post
   *  whose image could not be attached. Distinct from `error`, which means the
   *  post never went out, because folding the two together would either hide a
   *  missing image or report a live post as a failure. */
  note?: string
  /** Facebook only: not posted, waiting in the creator's Facebook queue to go
   *  Group first (lib/facebook-queue). Never shown as posted. */
  queued?: boolean
}

interface PublishOpts {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any
  userId: string
  deal: DealForPost
  /** Fallback tagged affiliate URL (…/dp/ASIN?tag=…), used when a platform has
   *  no per-platform link. */
  link: string
  /** Per-platform affiliate links — a Geniuslink short URL wrapped into that
   *  platform's own tracking group (FACEBOOK, TWITTER, …). Missing entries fall
   *  back to `link`. */
  links?: Partial<Record<QuickPostPlatform, string>>
  /** Price-safe base caption — no link, no disclosure (composed per platform). */
  baseCaption: string
  disclaimer: string
  platforms: QuickPostPlatform[]
  /** Retailer named in the "Grab it on X" CTA. Defaults to Amazon. */
  retailerLabel?: string
  /** What a Facebook post waiting for the Group is called in the queue. */
  queueSource?: QueueSource
  /** The engine picks each platform's hashtags. False when the creator wrote
   *  or edited the caption: what they wrote is what posts (safety net only). */
  pickTags?: boolean
}

/** Compose the final text for a platform: the affiliate link leads (a shopper
 *  can buy without reading), then the caption, then the disclosure — all capped
 *  to the platform's limit. */
function composeText(base: string, platform: QuickPostPlatform, link: string, disclaimer: string, retailer = 'Amazon'): string {
  // The retailer is named beside the link on every platform (Amazon policy
  // 6(w)): the link is a short or cloaked one that cannot say it.
  if (platform === 'twitter') return capSocialText(base, SOCIAL_LIMITS.twitter, ` #ad`, `🛒 On ${retailer}: ${link}\n\n`)
  if (platform === 'bluesky') return capSocialText(base, SOCIAL_LIMITS.bluesky, `\n#ad`, `🛒 On ${retailer}: ${link}\n\n`)
  const limit = (SOCIAL_LIMITS as Record<string, number>)[platform] ?? 1000
  return capSocialText(base, limit, `\n\n${disclaimer}`, `🛒 Grab it on ${retailer} 👉 ${link}\n\n`)
}

/** The engine's platform for each deal platform. */
const TAG_PLATFORM: Record<QuickPostPlatform, TagPlatform> = { twitter: 'x', facebook: 'facebook', threads: 'threads', linkedin: 'linkedin', telegram: 'telegram', bluesky: 'bluesky' }

export async function publishDealToSocials(opts: PublishOpts): Promise<PlatformResult[]> {
  const { supabase, userId, deal, disclaimer } = opts
  const retailer = opts.retailerLabel || 'Amazon'
  const platforms = opts.platforms.filter((p) => QUICK_POST_PLATFORMS.includes(p))
  const results: PlatformResult[] = []
  if (!platforms.length) return results
  // THE HASHTAG ENGINE picks each platform's tags (lib/hashtag-data
  // pickForPlatforms, Seb 2026-10-20: "anything that MVP creates as far as
  // tagging and hashtags ... runs through this kind of engine"): researched
  // live once for the deal, then each platform by its own rule and counts.
  // The writer's one hashtag is a suggestion. A pick that failed leaves that
  // platform's caption as written, and the safety net still runs when it is sent.
  const picks = opts.pickTags === false ? {} : await pickForPlatforms({ text: opts.baseCaption, about: deal.title, brand: deal.title, userId }, platforms.map((p) => TAG_PLATFORM[p]))
  const captionFor = (p: QuickPostPlatform): string => {
    const pick = picks[TAG_PLATFORM[p]]
    return pick ? withTags(opts.baseCaption, pick.tags.map((t) => t.tag)) : opts.baseCaption
  }
  // The affiliate link for a platform: its own Geniuslink (per-platform group)
  // when we built one, else the shared tagged fallback.
  const linkFor = (p: QuickPostPlatform) => opts.links?.[p] || opts.link

  // Read the FULL row, not an explicit column list: if any named column is
  // absent from the live schema, Postgres rejects the whole SELECT, intRaw comes
  // back null, and every platform that reads from it throws "not connected" even
  // though the tokens are there. '*' can't hit that. Surface a real read error
  // instead of silently degrading to "not connected".
  const { data: intRaw, error: intErr } = await supabase
    .from('integrations')
    .select('*')
    .eq('user_id', userId).maybeSingle()
  if (intErr) console.error('[deal-social-publish] integrations read failed:', intErr.message)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ig = decryptIntegrationRow(intRaw as any) || {}
  const img = deal.imageUrl || null

  // Publish every platform CONCURRENTLY (audit P3). The old for…await ran ~24s
  // for 6 platforms on the user's request; the blocks are independent (different
  // APIs, no shared mutable state) and the X cap is reserved atomically per call,
  // so fan-out is safe. Each block returns its own result; errors are caught per
  // platform so one failure never rejects the batch.
  const runOne = async (platform: QuickPostPlatform): Promise<PlatformResult> => {
    try {
      const link = linkFor(platform)
      if (platform === 'twitter') {
        // X is a Pro channel (TIERS socials), and the one that costs us per
        // request. The blog X route checked the plan; this deal path did not,
        // so a plan without X could still post deals to it.
        if (!tierAllowsSocial(ig.tier as Tier, 'twitter')) throw new Error('Posting to X is part of the Pro plan.')
        let token = ig.twitter_access_token as string | undefined
        if (!token) throw new Error('X is not connected.')
        // Refresh the token BEFORE reserving the paid slot. A refresh failure
        // (expired refresh token) must not burn a cap unit — reserving first, as
        // this used to, leaked a slot on every failed refresh because the outer
        // catch doesn't refund. Sibling paths (process-scheduled, blog/twitter-
        // post) also refresh-then-reserve.
        const expiry = ig.twitter_expires_at ? new Date(ig.twitter_expires_at).getTime() : 0
        let twScopes = (ig.twitter_scopes as string | null) ?? null
        if (expiry && Date.now() > expiry - 60_000 && ig.twitter_refresh_token) {
          const r = await refreshTwitter(ig.twitter_refresh_token as string)
          token = r.access_token
          const { error: xSaveErr } = await supabase.from('integrations').update(encryptIntegrationWrite({
            twitter_access_token: r.access_token,
            twitter_refresh_token: r.refresh_token ?? ig.twitter_refresh_token,
            twitter_expires_at: new Date(Date.now() + r.expires_in * 1000).toISOString(),
          })).eq('user_id', userId)
          // X spends the old refresh token on every renewal. A save that failed
          // unread posted once and then broke every later renewal, so X looked
          // disconnected a day later with nothing pointing at why. Said here,
          // as process-scheduled and blog/twitter-post do (overnight audit).
          if (xSaveErr) throw new Error(`X renewed its sign-in but MVP could not save it, so X needs reconnecting: ${xSaveErr.message}`)
          if (r.scope) { twScopes = r.scope; await rememberXScopes(supabase, userId, r.scope) }
        }
        // The deal's product photo, which every other platform here already
        // attaches. X was the only one posting a bare link and hoping the card
        // rendered. Resolved BEFORE the cap reservation so a slow image download
        // cannot widen the window a concurrent post races through.
        // A deal X already refused twice today is not sent again, and that is
        // checked before the image upload, itself a request to X.
        const xKey = xPostKey('deal', `${deal.asin}:${new Date().toISOString().slice(0, 10)}`)
        if (await xFailedAttempts(userId, xKey) >= X_ATTEMPTS_PER_POST) throw new Error(xDroppedMessage())
        const xMedia = await resolveXMedia({ accessToken: token!, imageUrl: img, grantedScopes: twScopes })
        // X is the only paid-per-post channel. postToXWithOneRetry reserves a
        // cap slot per request, refunds a failure, and sends one re-attempt at
        // most (lib/x-retry). A deal is one post per product per UTC day.
        const t = await postToXWithOneRetry({
          supabase, userId, key: xKey,
          tweet: () => createTweet(token!, composeText(captionFor('twitter'), 'twitter', link, disclaimer, retailer), xMedia.mediaIds),
        })
        // The reservation already counted this post (no recordXPost).
        // ok:true AND a note: the post went out, and it went out without the
        // picture the creator saw in the preview. Neither half is the whole
        // truth on its own.
        return { platform, ok: true, url: `https://x.com/i/web/status/${t.id}`, note: xMedia.note ?? undefined }

      } else if (platform === 'facebook') {
        // Facebook Pages live in social_accounts (modern connect flow), with the
        // legacy integrations columns as a zero-migration fallback — resolve the
        // same way every other MVP post route does, or a user connected via the
        // new flow reads as "not connected".
        const acct = await resolveSocialAccount(supabase, userId, 'facebook', {
          socialAccountId: null,
          allowSelection: false,
          legacy: {
            externalId: ig.facebook_page_id as string | undefined,
            accessToken: ig.facebook_page_access_token as string | undefined,
            displayName: (ig.facebook_page_name as string | undefined) ?? null,
          },
        })
        if (!acct) throw new Error('Facebook Page is not connected.')
        const caption = composeText(captionFor('facebook'), 'facebook', link, disclaimer, retailer)
        // GROUP FIRST (lib/facebook-queue): with a Group saved, the post waits
        // in the creator's Facebook queue instead of going on the Page with
        // the link. Not posted, and said so.
        const q = await queueForGroup(createAdminClient(), {
          userId, tier: ig.tier, source: opts.queueSource || 'deal', sourceId: null,
          title: deal.title, body: caption, link, imageUrl: img,
        })
        if (q.queued) return { platform, ok: true, queued: true, note: queuedWords(QUEUED_NOTE) }
        // A deal post always carries its Amazon link: the first thing Meta's
        // monthly link limit stops. Past it, not posted, and said why.
        const linkCheck = await checkPageLinkPost({ userId, pageId: acct.externalId, pageName: acct.displayName, text: caption, link: img ? null : link })
        if (!linkCheck.ok) throw new Error(linkCheck.error)
        const fb = createFacebookService(acct.accessToken, acct.externalId)
        let id: string
        if (img) { const r = await fb.postPhoto({ imageUrl: img, caption }); id = r.post_id || r.id }
        else { const r = await fb.postLink({ message: caption, link }); id = r.id }
        if (linkCheck.counts) await recordPageLinkPost({ userId, pageId: acct.externalId, postId: id, source: 'deal' })
        return { platform, ok: true, url: `https://www.facebook.com/${id}` }

      } else if (platform === 'threads') {
        // Same story as Facebook — Threads profiles live in social_accounts with
        // the legacy threads_* columns as fallback.
        const acct = await resolveSocialAccount(supabase, userId, 'threads', {
          socialAccountId: null,
          allowSelection: false,
          legacy: {
            externalId: ig.threads_user_id as string | undefined,
            accessToken: ig.threads_access_token as string | undefined,
            displayName: null,
          },
        })
        if (!acct) throw new Error('Threads is not connected.')
        const r = await new ThreadsService(acct.accessToken, acct.externalId).createPost(composeText(captionFor('threads'), 'threads', link, disclaimer, retailer), img || undefined)
        return { platform, ok: true, url: r.permalink }

      } else if (platform === 'linkedin') {
        const token = ig.linkedin_access_token as string | undefined
        const person = ig.linkedin_person_id as string | undefined
        if (!token || !person) throw new Error('LinkedIn is not connected.')
        const li = createLinkedInService(token, person)
        const text = composeText(captionFor('linkedin'), 'linkedin', link, disclaimer, retailer)
        if (img) await li.createImagePost({ text, imageUrl: img, title: deal.title })
        else await li.createPost({ text, articleUrl: link, articleTitle: deal.title, articleDescription: deal.title })
        return { platform, ok: true }

      } else if (platform === 'telegram') {
        const token = (ig.telegram_bot_token as string | undefined) || process.env.TELEGRAM_BOT_TOKEN || ''
        const channel = ig.telegram_channel_id as string | undefined
        if (!token || !channel) throw new Error('Telegram is not connected.')
        // MarkdownV2: escape the body + disclosure; the link rides in a link span
        // (dp + geni.us URLs contain no ')' so the destination is safe unescaped).
        // Link leads so a shopper can buy without reading.
        const body = escapeMarkdownV2(capSocialText(captionFor('telegram'), 700))
        const caption = `🛒 [Grab it on ${retailer}](${link})\n\n${body}\n\n${escapeMarkdownV2(disclaimer)}`
        if (img) await sendPhoto(token, channel, img, caption)
        else await sendMessage(token, channel, caption)
        return { platform, ok: true }

      } else if (platform === 'bluesky') {
        const handle = ig.bluesky_handle as string | undefined
        const appPw = ig.bluesky_app_password as string | undefined
        if (!handle || !appPw) throw new Error('Bluesky is not connected.')
        const session = await blueskySession(handle, appPw)
        const text = composeText(captionFor('bluesky'), 'bluesky', link, disclaimer, retailer)
        await blueskyPost(session, {
          text, linkUrl: link, linkText: link,
          embed: { url: link, title: deal.title, description: '', imageUrl: img || undefined },
        })
        return { platform, ok: true, url: `https://bsky.app/profile/${handle}` }
      }
      // Filtered above, so this is unreachable — satisfy the return type.
      return { platform, ok: false, error: 'Unsupported platform' }
    } catch (err) {
      return { platform, ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }

  const settled = await Promise.all(platforms.map(runOne))
  results.push(...settled)
  return results
}
