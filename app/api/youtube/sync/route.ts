import { NextResponse } from 'next/server'
import { keepOwnThumbnail } from '@/lib/own-thumbnail'
import { createServerClient } from '@/lib/supabase/server'
import { createYouTubeService } from '@/services/youtube'
import { getAuthAndOwner } from '@/lib/agency-auth'
import { resolveSyncChannelId, getChannelOAuthToken } from '@/lib/youtube-channels'
import { detectShorts } from '@/lib/shorts-detect'
import { shortsAfterSync } from '@/lib/shorts-sync-merge'

const SYNC_CACHE_TTL_MS = 5 * 60 * 1000 // 5 min to prevent spam while allowing fresh data

interface SyncCacheRow {
  page_token: string | null
  synced_count: number
  next_page_token: string | null
  cached_at: string
}

async function readSyncCache(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  userId: string,
): Promise<SyncCacheRow | null> {
  const { data } = await (supabase as any)
    .from('youtube_sync_cache')
    .select('page_token,synced_count,next_page_token,cached_at')
    .eq('user_id', userId)
    .maybeSingle()
  return data ?? null
}

async function writeSyncCache(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  userId: string,
  pageToken: string | null,
  syncedCount: number,
  nextPageToken: string | null,
): Promise<void> {
  await (supabase as any)
    .from('youtube_sync_cache')
    .upsert({
      user_id: userId,
      page_token: pageToken,
      synced_count: syncedCount,
      next_page_token: nextPageToken,
      cached_at: new Date().toISOString(),
    }, { onConflict: 'user_id,page_token' })
}

export async function POST(request: Request) {
  const supabase = await createServerClient()
  // 2026-06-09 Phase 2 (VA): syncing pulls the OWNER's channel videos and
  // writes them under ownerId so the Library reflects the owner's workspace
  // regardless of who triggered the sync.
  const auth = await getAuthAndOwner(supabase)
  if (auth.error) return auth.error
  const { ownerId } = auth

  const apiKey = process.env.YOUTUBE_API_KEY
  if (!apiKey) {
    return NextResponse.json({ error: 'YouTube API key not configured on the server. Contact support.', code: 'no_api_key' }, { status: 400 })
  }

  // Read per-user channel ID from integrations table. Use maybeSingle so a
  // missing integrations row (rare but possible right after signup) doesn't
  // throw the silent .single() error that the empty-catch on the client
  // then swallows.
  let pageToken: string | undefined
  let bodyChannelId: string | undefined
  let bodySiteId: string | undefined
  let bodyFresh = false
  try {
    const body = await request.json().catch(() => ({}))
    pageToken = body.pageToken || undefined
    bodyChannelId = body.channelId || undefined
    bodySiteId = body.siteId || undefined
    bodyFresh = body.fresh === true
  } catch { /* no body */ }

  // Resolve which channel to sync. Multi-channel (Pro, migration 127): the
  // request may pass an explicit `channelId` (UC…) to pull a specific connected
  // channel, or a `siteId` to use that WordPress site's default channel.
  // Resolver falls back to the user's default channel, then the legacy
  // integrations.youtube_channel_id. The channel is PER-USER only — there is NO
  // shared/env fallback (2026-06-12 cross-tenant leak fix): an account with no
  // channel connected gets the clear error below and syncs nothing.
  const channelId = await resolveSyncChannelId(supabase, ownerId, { channelId: bodyChannelId, siteId: bodySiteId })
  if (!channelId) {
    return NextResponse.json({
      error: 'No YouTube channel connected yet. Open Set Up → YouTube and connect your channel, then try Sync again.',
      code: 'no_channel_id',
    }, { status: 400 })
  }

  // The sync cache is keyed per-user (not per-channel), so only the DEFAULT
  // channel path uses it. An explicit channel pick bypasses the cache to avoid
  // returning another channel's cached page. A `fresh` request (the header
  // "Refresh" pulling brand-new uploads) also bypasses it so a video posted
  // seconds ago isn't hidden behind the 5-min TTL.
  const useCache = !bodyChannelId && !bodyFresh

  try {
    // Check cache for this page (only when no pageToken — first page)
    if (!pageToken && useCache) {
      const cached = await readSyncCache(supabase, ownerId)
      if (cached) {
        const cacheAge = Date.now() - new Date(cached.cached_at).getTime()
        if (cacheAge < SYNC_CACHE_TTL_MS) {
          // Cache fresh — return it (0 units)
          return NextResponse.json({
            synced: cached.synced_count,
            nextPageToken: cached.next_page_token ?? null,
            channelId,
            fromCache: true,
          })
        }
      }
    }

    const youtube = createYouTubeService(apiKey)
    const { videos, nextPageToken } = await youtube.getChannelVideos(channelId, 50, pageToken, { probeShorts: false })

    if (videos.length === 0) {
      return NextResponse.json({ synced: 0, message: 'No videos found', nextPageToken: null })
    }

    const rows = videos.map((v) => ({
      user_id: ownerId,
      youtube_video_id: v.youtubeVideoId,
      title: v.title,
      description: v.description,
      thumbnail_url: v.thumbnailUrl,
      channel_id: v.channelId,
      channel_title: v.channelTitle,
      published_at: v.publishedAt,
      view_count: v.viewCount,
      duration_seconds: v.durationSeconds,
      is_vertical: null as boolean | null,
    }))

    // Detect truly new videos (not already in DB) before upsert
    const incomingIds = videos.map(v => v.youtubeVideoId)
    const { data: existing } = await supabase
      .from('youtube_videos')
      .select('youtube_video_id,thumbnail_url,is_vertical')
      .eq('user_id', ownerId)
      .in('youtube_video_id', incomingIds)
    const existingIds = new Set((existing ?? []).map((r: { youtube_video_id: string }) => r.youtube_video_id))
    // MVP's own thumbnail is not replaced by YouTube's copy (lib/own-thumbnail).
    const ownThumb = new Map(((existing ?? []) as Array<{ youtube_video_id: string; thumbnail_url: string | null }>).map((r) => [r.youtube_video_id, r.thumbnail_url]))
    for (const row of rows) row.thumbnail_url = keepOwnThumbnail(ownThumb.get(row.youtube_video_id), row.thumbnail_url) ?? row.thumbnail_url
    const newVideos = videos.filter(v => !existingIds.has(v.youtubeVideoId))

    // WHICH ARE SHORTS (Seb, 2026-12-03: "New Shorts are not being updated
    // using clip factory"). This asked youtube.com/shorts/<id> from MVP's
    // server and wrote "not a Short" for anything youtube.com did not answer
    // with a page, over what was known before; Clip Factory lists only Shorts,
    // so new Shorts never reached it. Now YouTube's API answers first, with
    // the channel's own connection (the real frame size, lib/shorts-detect),
    // the public page only for what it could not, and an answer neither gave
    // keeps what MVP knew (lib/shorts-sync-merge).
    let ownerToken: string | null = null
    try { ownerToken = await getChannelOAuthToken(supabase, ownerId, channelId) } catch { /* the public page answers alone */ }
    const detected = await detectShorts(incomingIds, ownerToken).catch(() => new Map<string, boolean | null>())
    const prevVertical = new Map(((existing ?? []) as Array<{ youtube_video_id: string; is_vertical: boolean | null }>).map((r) => [r.youtube_video_id, r.is_vertical]))
    const shorts = shortsAfterSync(incomingIds, detected, prevVertical, new Map(videos.map((v) => [v.youtubeVideoId, v.durationSeconds])))
    for (const row of rows) row.is_vertical = shorts.vertical.get(row.youtube_video_id) ?? null

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await supabase
      .from('youtube_videos')
      .upsert(rows, { onConflict: 'user_id,youtube_video_id' })

    if (error) throw error

    // Cache this page's results to prevent repeated API calls (5 min TTL).
    // Default channel only — the cache is keyed per-user, not per-channel.
    if (!pageToken && useCache) {
      try {
        await writeSyncCache(supabase, ownerId, null, videos.length, nextPageToken ?? null)
      } catch { /* non-fatal */ }
    }

    return NextResponse.json({ synced: videos.length, newCount: newVideos.length, nextPageToken: nextPageToken ?? null, channelId, shortsFound: shorts.shorts, shortsUnknown: shorts.unknown })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    // Surface a stable error code when the YouTube API itself rejected us
    // (bad channel id, quota exhausted, key revoked). Lets the client show
    // a more useful nudge than the raw API error string.
    const lower = message.toLowerCase()
    const code = lower.includes('quota') ? 'youtube_quota'
      : lower.includes('not found') || lower.includes('channelnotfound') ? 'channel_not_found'
      : lower.includes('forbidden') || lower.includes('keyinvalid') ? 'api_key_bad'
      : 'youtube_error'
    return NextResponse.json({ error: message, code, channelId }, { status: 500 })
  }
}
