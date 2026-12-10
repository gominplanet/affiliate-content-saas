/**
 * POST /api/youtube/apply
 *
 * Pro-only "Apply to YouTube" batch endpoint. Pushes everything a creator
 * normally toggles in YouTube Studio after generation, in one shot:
 *
 *   - Updates title, description, tags (and optionally thumbnail)
 *   - Sets madeForKids flag
 *   - Schedules the video for `publishAt` (ISO 8601) or publishes
 *     immediately as `privacyStatus` (public/unlisted/private)
 *   - Suppresses subscriber notifications via the notifySubscribers
 *     query param
 *   - Adds the video to a playlist (if `playlistId` provided)
 *
 * The AI-use answer (status.containsSyntheticMedia) is set here. Paid
 * promotion is READ here first: SCOUT sets it in Studio before this runs. When
 * the read says No, MVP asks YouTube to set it (YouTube's docs now list
 * paidProductPlacementDetails as writable on videos.update; an earlier try was
 * accepted and changed nothing) and reads it again. Nothing is scheduled or
 * made public unless it reads back as Yes.
 *
 * Things YouTube does NOT expose to apps (SCOUT does them in Studio):
 *   - Monetization access policy (only available with youtubepartner scope,
 *     which Google doesn't grant to general third-party tools)
 *   - The advertiser-friendly content rating questionnaire — Studio-only
 *   - End-screens
 *   - Pinned comments (we can post a comment, can't pin it)
 */

import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createYouTubeOAuthService } from '@/services/youtube'
import { getChannelOAuthToken } from '@/lib/youtube-channels'
import { tierAllowsPublishAll, type Tier } from '@/lib/tier'
import { resolveThumbnailInput } from '@/lib/youtube-thumbnail-input'
import { rememberProductImage } from '@/lib/product-image-memory'
import { bustYouTubeCache } from '@/app/api/youtube/drafts/route'

export const maxDuration = 60

// Turn YouTube's raw 403 JSON into a plain instruction the user can act on. The
// two common secondary-channel failures look scary but each has a one-step fix:
//   - thumbnail 403 "can't be set / not authorized" = the channel isn't verified
//     for custom thumbnails (metadata still applies fine).
//   - video-edit 403 "Forbidden" = the connection is authorized to a DIFFERENT
//     YouTube channel than the one that owns the video (wrong channel picked at
//     Google's chooser, common with Brand Accounts).
function explainYouTubeError(raw: string): string {
  const m = String(raw || '')
  // QUOTA FIRST: YouTube answers quota with a 403 too, and the 403 advice
  // below (reconnect the channel) fixes nothing for it. The words keep
  // "quotaExceeded" so the page's quota check still sees it.
  if (/quotaExceeded|dailyLimitExceeded|exceeded your quota/i.test(m)) {
    return 'quotaExceeded: YouTube\u2019s daily upload quota is used up, so this did not change on YouTube. It resets at midnight Pacific time; push again after that.'
  }
  if (/thumbnail can'?t be set|custom thumbnail|set.*thumbnail.*(forbidden|authoriz)/i.test(m)) {
    return 'Thumbnail not applied: YouTube only allows custom thumbnails on a verified channel. Verify this channel at youtube.com/verify (phone verification), then re-publish. Your title, description and tags are not affected by this.'
  }
  if (/\b403\b|forbidden/i.test(m)) {
    return 'YouTube refused edits to this video (403 Forbidden). The YouTube connection for this channel is authorized to a different channel than the one that owns this video. Fix it in Set Up > YouTube: disconnect this channel, reconnect, and at Google’s "choose a channel" step pick the exact channel these videos are on (leave every permission checked). If it is a Brand Account, confirm your Google login has Owner or Manager access to it.'
  }
  return m
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    // Note: paidPromotion, alteredContent, monetization, and content-rating
    // questionnaire fields are intentionally NOT in this signature. YouTube's
    // Data API doesn't accept them. The Studio panel surfaces them as a
    // post-apply "Finish in Studio (3 clicks)" callout instead.
    const body = await request.json() as {
      videoId: string
      title?: string
      description?: string
      tags?: string[]
      thumbnailDataUri?: string
      /** The product this video is about. Only used to remember the approved
       *  thumbnail against the product so other composers can offer it back
       *  (lib/product-image-memory). Nothing about the YouTube push depends
       *  on it, and it is absent for videos with no detected product. */
      asin?: string
      /** True when the creator uploaded their own file rather than generating.
       *  Worth distinguishing: an upload is the one image regenerating can
       *  never reproduce, and the composers label it differently. */
      thumbnailUploaded?: boolean
      playlistId?: string | null
      madeForKids?: boolean
      notifySubscribers?: boolean
      /** ISO 8601 timestamp. When set, video is scheduled (private until then). */
      publishAt?: string | null
      privacyStatus?: 'public' | 'unlisted' | 'private'
      /** Allow embedding (status.embeddable). Passed explicitly so a status PUT
       *  doesn't reset it — matters for the two-phase finish flow. */
      embeddable?: boolean
      /** Paid promotion Yes and AI use No, through YouTube's own API, then
       *  read back. The page sends true; the gate below depends on it. */
      disclosures?: boolean
    }
    if (!body.videoId) return NextResponse.json({ error: 'videoId required' }, { status: 400 })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: intRow } = await supabase
      .from('integrations')
      .select('tier,youtube_oauth_access_token,youtube_oauth_refresh_token,youtube_oauth_token_expiry')
      .eq('user_id', user.id)
      .single()
    const intData = (intRow as Record<string, unknown> | null) ?? {}
    const tier = (intData.tier as Tier) ?? 'trial'
    if (!tierAllowsPublishAll(tier)) {
      return NextResponse.json(
        { error: 'One-click YouTube apply is a Pro plan feature. Upgrade to Pro to unlock it.' },
        { status: 403 },
      )
    }
    // Resolve the OAuth token for the channel THIS video belongs to (migration
    // 127 multi-channel). getChannelOAuthToken refreshes + persists the token,
    // and falls back to the legacy integrations token for the default channel —
    // so single-channel users are unaffected, and a Pro user can push to a
    // secondary channel's video using that channel's own token.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: vidRow } = await (supabase as any)
      .from('youtube_videos')
      .select('channel_id')
      .eq('user_id', user.id)
      .eq('youtube_video_id', body.videoId)
      .maybeSingle()
    const token = await getChannelOAuthToken(supabase, user.id, vidRow?.channel_id ?? null)
    if (!token) {
      return NextResponse.json({ error: 'That video’s YouTube channel isn’t connected. Reconnect it under Set Up → YouTube and try again.' }, { status: 400 })
    }

    const yt = createYouTubeOAuthService(token)

    // 1. Snippet update (title / description / tags) + thumbnail in parallel.
    //    Same path the existing /api/youtube/update-metadata uses.
    const tasks: Array<Promise<void>> = []
    const metadataSent = !!(body.title && body.description && body.tags)
    if (metadataSent) {
      tasks.push(
        yt.updateVideoMetadata(body.videoId, {
          title: body.title as string,
          description: body.description as string,
          tags: body.tags as string[],
        }),
      )
    }
    // Normalize the thumbnail input via the shared resolver — handles
    // both `data:image/...;base64,...` URIs (user-uploaded files) AND
    // `https://...` URLs (AI-generated thumbnails uploaded to fal/
    // Supabase Storage). Until 2026-06-07 this regex-matched only data
    // URIs and silently skipped HTTPS URLs — the user reported their
    // generated thumbnail never landed on YouTube. The resolver throws
    // on a recognized-but-broken URL (fetch failure, oversized) so the
    // warning surfaces; null = unrecognized format, warn separately.
    // Held outside the task so the product-image memory below can keep the
    // exact bytes YouTube accepted, rather than re-fetching a fal.media URL
    // that will have expired by the time anyone wants to reuse it.
    let appliedThumb: { buffer: Buffer; mimeType: string } | null = null
    if (body.thumbnailDataUri) {
      const userInput = body.thumbnailDataUri  // closure-capture so the catch sees it
      tasks.push((async () => {
        const resolved = await resolveThumbnailInput(userInput)
        if (!resolved) {
          throw new Error(`Thumbnail input wasn't a data URI or HTTPS URL: ${userInput.slice(0, 80)}`)
        }
        await yt.uploadThumbnail(body.videoId, resolved.buffer, resolved.mimeType)
        appliedThumb = { buffer: resolved.buffer, mimeType: resolved.mimeType }
      })())
    }

    // 2. THE DISCLOSURES, THEN THE STATUS, IN THAT ORDER (the same steps
    //    Liftoff's uploader takes). Paid promotion is read back (only Studio
    //    can set it); the AI-use answer rides on the status call.
    //
    //    NOTHING GOES OUT WITHOUT IT. A time or a public/unlisted setting is
    //    only sent once paid promotion reads back as Yes. Otherwise the
    //    video's visibility is left as it was and the answer says why.
    //
    //    A DRAFT IS LEFT A DRAFT. The page sends no status fields for a draft
    //    (SCOUT answers its questions in Studio), so the AI-use answer and
    //    embedding are only added to a status call that is happening anyway.
    const sendingStatus = body.madeForKids !== undefined || !!body.privacyStatus || !!body.publishAt
    const goesOut = !!body.publishAt || body.privacyStatus === 'public' || body.privacyStatus === 'unlisted'
    const disclosures: {
      asked: boolean; paidPromotion: boolean | null; aiUseNo: boolean | null; error: string | null
      /** MVP asked YouTube to tick paid promotion because the first read said No. */
      setByMvp: boolean
    } = { asked: body.disclosures === true, paidPromotion: null, aiUseNo: null, error: null, setByMvp: false }
    let heldBack: string | null = null
    const statusUpdate = (async () => {
      if (disclosures.asked) {
        // Read first: SCOUT normally ticked it in Studio already (see the top).
        try {
          const rb = await yt.readDisclosures(body.videoId)
          disclosures.paidPromotion = rb?.paidPromotion ?? null
          disclosures.aiUseNo = rb ? rb.containsSyntheticMedia === false : null
        } catch (re) {
          disclosures.error = disclosures.error ?? `could not read the video back: ${(re instanceof Error ? re.message : String(re)).slice(0, 160)}`
        }
        // A clear No: ask YouTube to tick it, then read again. Only the read
        // decides; a set YouTube accepts but does not keep still reads No.
        if (disclosures.paidPromotion === false && !disclosures.error) {
          disclosures.setByMvp = true
          try {
            await yt.setPaidPromotion(body.videoId, true)
            const rb3 = await yt.readDisclosures(body.videoId)
            if (rb3) disclosures.paidPromotion = rb3.paidPromotion
          } catch (se) {
            disclosures.error = `YouTube would not take paid promotion: ${(se instanceof Error ? se.message : String(se)).slice(0, 160)}`
          }
        }
        // NOT ASKED IS NOT "NOT CONFIRMED". A read refused for the shared
        // allowance said "YouTube did not confirm paid promotion" about a
        // video YouTube was never asked about.
        if (goesOut && disclosures.paidPromotion !== true && /quotaExceeded|dailyLimitExceeded/.test(disclosures.error || '')) {
          heldBack = `YouTube’s daily allowance is used up, so MVP could not ask YouTube whether paid promotion is ticked, and the video was not ${body.publishAt ? 'scheduled' : `set to ${body.privacyStatus}`}. Its visibility was left exactly as it was. Push again after midnight Pacific.`
        } else if (goesOut && disclosures.paidPromotion !== true) {
          heldBack = `YouTube did not confirm paid promotion on this video${disclosures.error ? ` (${disclosures.error})` : ''}, so it was not ${body.publishAt ? 'scheduled' : `set to ${body.privacyStatus}`}. YouTube only takes paid promotion in Studio; once it is ticked there, push again. Its visibility was left exactly as it was.`
        }
      }
      if (!sendingStatus) return
      await yt.updateVideoStatus(body.videoId, {
        madeForKids: body.madeForKids,
        // HELD MEANS UNTOUCHED, not forced private: this route also serves
        // videos that are already public, and taking one down is not a hold.
        privacyStatus: heldBack ? undefined : body.privacyStatus,
        publishAt: heldBack ? null : body.publishAt ?? null,
        // The creator's toggle, as an explicit boolean. Anything but `true`
        // (including a page that did not send it) is No: YouTube's own default
        // is to notify, so leaving it undefined is what used to ring the bell.
        notifySubscribers: body.notifySubscribers === true,
        embeddable: body.embeddable ?? (disclosures.asked ? true : undefined),
        ...(disclosures.asked ? { containsSyntheticMedia: false } : {}),
      })
      if (disclosures.asked) {
        try {
          const rb2 = await yt.readDisclosures(body.videoId)
          if (rb2) disclosures.aiUseNo = rb2.containsSyntheticMedia === false
        } catch { /* the first read stands */ }
      }
    })()

    // 3. Playlist add — independent, run in parallel with status.
    const playlistTask = body.playlistId
      ? yt.addVideoToPlaylist(body.playlistId, body.videoId)
      : Promise.resolve()

    const results = await Promise.allSettled([
      Promise.allSettled(tasks),
      statusUpdate,
      playlistTask,
    ])

    const warnings: string[] = []
    // Did YouTube take the title, description and tags. The bundle is an
    // allSettled, so it is always "fulfilled"; the answer is inside it.
    const bundle = results[0].status === 'fulfilled' ? (results[0] as PromiseFulfilledResult<PromiseSettledResult<void>[]>).value : null
    const metadataOk = !metadataSent || (bundle?.[0]?.status === 'fulfilled')
    // Drill into the metadata/thumbnail bundle for any individual failure.
    if (results[0].status === 'fulfilled') {
      for (const r of (results[0] as PromiseFulfilledResult<PromiseSettledResult<void>[]>).value) {
        if (r.status === 'rejected') {
          warnings.push(explainYouTubeError(r.reason instanceof Error ? r.reason.message : String(r.reason)))
        }
      }
    } else {
      warnings.push(explainYouTubeError((results[0] as PromiseRejectedResult).reason instanceof Error
        ? ((results[0] as PromiseRejectedResult).reason as Error).message
        : String((results[0] as PromiseRejectedResult).reason)))
    }
    if (results[1].status === 'rejected') {
      warnings.push('Status update failed: ' + (results[1].reason instanceof Error ? results[1].reason.message : String(results[1].reason)))
    }
    if (results[2].status === 'rejected') {
      warnings.push('Playlist add failed: ' + (results[2].reason instanceof Error ? results[2].reason.message : String(results[2].reason)))
    }

    // Record that we successfully pushed metadata for this video. Powers
    // the "🚀 Pushed via Co-Pilot" tab on the YouTube Co-Pilot page so the
    // user can see which videos they've already shipped through our system.
    // Best-effort: even if the metadata update succeeded on YouTube, a DB
    // hiccup here shouldn't fail the user's request.
    //
    // 2026-06-08: write goes to youtube_copilot_pushes (migration 109)
    // NOT youtube_videos. Earlier attempt wrote to youtube_videos but that
    // table has NOT NULL channel_id/channel_title/title/published_at which
    // aren't populated until /api/youtube/sync runs — so for Co-Pilot
    // users who never sync, the INSERT silently failed and the
    // "Pushed via Co-Pilot" tab always showed 0. The dedicated table has
    // only the fields we need.
    if (metadataSent && metadataOk) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (supabase as any)
          .from('youtube_copilot_pushes')
          .upsert({
            user_id: user.id,
            youtube_video_id: body.videoId,
            pushed_at: new Date().toISOString(),
          }, { onConflict: 'user_id,youtube_video_id' })
      } catch (err) {
        console.warn('[yt-apply] failed to record copilot push:', err instanceof Error ? err.message : String(err))
      }
      // Bust the video cache so the next Co-Pilot load reflects the pushed
      // video's new title/status/thumbnail rather than serving stale data.
      try { await bustYouTubeCache(supabase, user.id) } catch { /* non-fatal */ }
    }

    // statusOk reflects whether the videos.update STATUS call (the one that sets
    // privacy / publishAt — i.e. what actually schedules or publishes the video)
    // succeeded. The UI gates its "Scheduled / Applied" success state on this so
    // it can't show green when every write 403'd on quota. quotaHit lets the UI
    // render a friendly "quota's used up, try after it resets" message instead of
    // the raw 403 JSON.
    // A push whose title and description YouTube refused is not applied,
    // whatever the status call did: the page shows green only on statusOk.
    const statusOk = results[1].status === 'fulfilled' && metadataOk
    const quotaHit = warnings.some((w) => /quotaExceeded|exceeded your/i.test(w))

    // Remember the approved thumbnail against the PRODUCT, so posting the same
    // ASIN to Facebook next week can offer it back. Only on a thumbnail that
    // actually landed on YouTube — approval means it shipped, not that it was
    // generated. Best-effort and never fails the push; `productImageSaved`
    // reports what happened rather than what was attempted.
    let productImageSaved = false
    if (appliedThumb && body.asin) {
      const thumb = appliedThumb as { buffer: Buffer; mimeType: string }
      productImageSaved = !!(await rememberProductImage({
        db: supabase, userId: user.id, asin: body.asin,
        buffer: thumb.buffer, mimeType: thumb.mimeType,
        source: body.thumbnailUploaded ? 'upload' : 'generated',
        surface: 'YouTube Co-Pilot',
      }))
    }

    return NextResponse.json({
      ok: warnings.length === 0 && !heldBack, warnings, statusOk, metadataOk, quotaHit, productImageSaved,
      // What YouTube reports after the push, and whether the time was held.
      disclosures, heldBack,
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
