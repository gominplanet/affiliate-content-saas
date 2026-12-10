// Every YouTube call is counted against the shared daily quota, and held
// back once YouTube refuses (lib/youtube-quota).
import { fitHashtags } from '@/lib/hashtag-engine'
import { ytFetch as fetchWithTimeout, noteTokenOwner } from '@/lib/youtube-quota'
import { isQuotaRefusalBody } from '@/lib/youtube-quota'
const BASE = 'https://www.googleapis.com/youtube/v3'

/**
 * Decode HTML entities in text the YouTube Data API returns. snippet.title and
 * snippet.description come HTML-encoded (an apostrophe is "&#39;", "&" is
 * "&amp;", etc.), so rendering them raw shows "I&#39;ve" instead of "I've".
 * Handles the named entities YouTube uses plus decimal/hex numeric refs.
 */
export function decodeHtmlEntities(s: string): string {
  if (!s || s.indexOf('&') === -1) return s || ''
  const named: Record<string, string> = {
    '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'",
    '&apos;': "'", '&#34;': '"', '&nbsp;': ' ',
  }
  return s
    .replace(/&(?:amp|lt|gt|quot|apos|nbsp|#39|#34);/g, m => named[m] ?? m)
    .replace(/&#(\d+);/g, (_, d) => { try { return String.fromCodePoint(parseInt(d, 10)) } catch { return _ } })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => { try { return String.fromCodePoint(parseInt(h, 16)) } catch { return _ } })
}

/**
 * Probe whether a video is a YouTube Short by checking the /shorts/ URL.
 *
 * YouTube's behavior:
 *   - For actual Shorts: youtube.com/shorts/<id> returns 200
 *   - For regular videos: youtube.com/shorts/<id> returns a 303 redirect
 *     to /watch?v=<id>
 *
 * This is the gold-standard detection — heuristics like duration ≤ 60s
 * or "#Shorts" in the description produce too many false positives
 * (many creators paste #shorts into every video's description for SEO).
 *
 * We use `redirect: 'manual'` so the redirect status is observable
 * instead of being followed silently. Resolves to false on network
 * failure (don't block the sync on this).
 */
export async function probeIsYouTubeShort(videoId: string): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(`https://www.youtube.com/shorts/${videoId}`, {
      method: 'HEAD',
      redirect: 'manual',
      headers: {
        // Some YT edge nodes return different bodies for headless clients
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 MVPAffiliateBot',
      },
    })
    return res.status >= 200 && res.status < 300
  } catch {
    return false
  }
}

/**
 * Classify a batch of videos as Short/not-Short in parallel.
 * Capped concurrency-wise by Promise.all on a small (≤50) array.
 */
export async function probeShortsBatch(videoIds: string[]): Promise<Record<string, boolean>> {
  const results = await Promise.all(
    videoIds.map(async id => [id, await probeIsYouTubeShort(id)] as const),
  )
  const map: Record<string, boolean> = {}
  for (const [id, isShort] of results) map[id] = isShort
  return map
}

export interface YouTubeVideo {
  youtubeVideoId: string
  title: string
  description: string
  thumbnailUrl: string
  channelId: string
  channelTitle: string
  publishedAt: string
  viewCount: number
  /** Total length in seconds (from ISO duration). 0 if unknown. */
  durationSeconds: number
  /**
   * True if this video looks like a vertical Short (≤ 180s OR has #Shorts
   * in title/description). Heuristic; not 100% accurate but good enough
   * for the Content page Vertical / Horizontal split.
   */
  isVertical: boolean
}

export class YouTubeService {
  constructor(private apiKey: string) {}

  private async get<T>(path: string, params: Record<string, string>): Promise<T> {
    const url = new URL(`${BASE}${path}`)
    url.searchParams.set('key', this.apiKey)
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))
    const res = await fetchWithTimeout(url.toString())
    if (!res.ok) {
      const body = await res.text()
      throw new Error(youTubeErrorText(res.status, body))
    }
    return res.json() as Promise<T>
  }

  private async getUploadsPlaylistId(channelId: string): Promise<string> {
    const data = await this.get<any>('/channels', {
      part: 'contentDetails',
      id: channelId,
    })
    const playlistId = data.items?.[0]?.contentDetails?.relatedPlaylists?.uploads
    if (!playlistId) throw new Error(`Channel not found: ${channelId}`)
    return playlistId
  }

  async getChannelVideos(
    channelId: string,
    maxResults = 50,
    pageToken?: string,
    // The channel sync judges Shorts itself (lib/shorts-detect, with the
    // owner's own connection), so it skips this public probe.
    opts: { probeShorts?: boolean } = {},
  ): Promise<{ videos: YouTubeVideo[]; nextPageToken?: string }> {
    const uploadsPlaylistId = await this.getUploadsPlaylistId(channelId)

    const params: Record<string, string> = {
      part: 'snippet',
      playlistId: uploadsPlaylistId,
      maxResults: String(Math.min(maxResults, 50)),
    }
    if (pageToken) params.pageToken = pageToken

    const playlistData = await this.get<any>('/playlistItems', params)

    const items = playlistData.items ?? []
    if (items.length === 0) return { videos: [] }

    const videoIds = items.map((i: any) => i.snippet.resourceId.videoId)
    const idsCsv = videoIds.join(',')
    // Pull statistics + contentDetails together — duration is used as the
    // displayed length, NOT for Short detection (we use the URL probe for that)
    const statsData = await this.get<any>('/videos', { part: 'statistics,contentDetails', id: idsCsv })

    const statsMap: Record<string, number> = {}
    const durationMap: Record<string, number> = {}
    for (const v of statsData.items ?? []) {
      statsMap[v.id] = parseInt(v.statistics?.viewCount ?? '0', 10)
      const iso: string = v.contentDetails?.duration ?? 'PT0S'
      const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/)
      const h = m?.[1] ? parseInt(m[1], 10) : 0
      const min = m?.[2] ? parseInt(m[2], 10) : 0
      const s = m?.[3] ? parseInt(m[3], 10) : 0
      durationMap[v.id] = h * 3600 + min * 60 + s
    }

    // Probe Short status via the /shorts/<id> URL behavior. Skip the probe
    // for videos with duration > 3 minutes — those can't possibly be Shorts
    // (YouTube's max Shorts length is 3 min), so the probe would waste a
    // network call.
    const candidates = videoIds.filter((id: string) => {
      const dur = durationMap[id] ?? 0
      // If duration is unknown (0) we probe anyway; if known and > 180, skip
      return dur === 0 || dur <= 180
    })
    const shortMap = opts.probeShorts === false ? {} as Record<string, boolean> : await probeShortsBatch(candidates)

    const videos = items.map((item: any) => {
      const s = item.snippet
      const videoId = s.resourceId.videoId
      const durationSeconds = durationMap[videoId] ?? 0
      return {
        youtubeVideoId: videoId,
        title: s.title ?? '',
        description: s.description ?? '',
        thumbnailUrl:
          s.thumbnails?.maxres?.url ??
          s.thumbnails?.high?.url ??
          s.thumbnails?.default?.url ??
          '',
        channelId: s.channelId,
        channelTitle: s.channelTitle,
        publishedAt: s.publishedAt,
        viewCount: statsMap[videoId] ?? 0,
        durationSeconds,
        isVertical: shortMap[videoId] === true,
      }
    })

    return { videos, nextPageToken: playlistData.nextPageToken }
  }

  /** Public view counts for a set of video ids (statistics.viewCount). API-key
   *  only — a video's view count is public. Missing/private ids are simply
   *  absent from the result. Used by Pulse to measure a Short's reach ~a day
   *  after publishing. */
  async getViewCounts(ids: string[]): Promise<Record<string, number>> {
    const out: Record<string, number> = {}
    const uniq = [...new Set((ids || []).filter(Boolean))]
    for (let i = 0; i < uniq.length; i += 50) {
      const chunk = uniq.slice(i, i + 50)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await this.get<any>('/videos', { part: 'statistics', id: chunk.join(',') })
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const v of (data.items ?? []) as any[]) {
        if (!v?.id) continue
        out[v.id] = parseInt(v.statistics?.viewCount ?? '0', 10) || 0
      }
    }
    return out
  }
}

export function createYouTubeService(apiKey: string) {
  return new YouTubeService(apiKey)
}

/**
 * Fetch snippet + duration for ONE video via the public Data API key — used when
 * a creator pastes a YouTube link for a video that isn't in their synced library
 * yet, so we can create the youtube_videos row. Returns null when YouTube has
 * no such public video.
 *
 * THROWS ON A USED-UP ALLOWANCE. Null used to cover that too, and the creator
 * was told to double-check a link that was fine.
 */
export async function fetchYouTubeVideoSnippet(
  apiKey: string,
  videoId: string,
): Promise<{
  youtubeVideoId: string
  title: string
  description: string
  tags: string[]
  channelId: string
  channelTitle: string
  publishedAt: string
  thumbnailUrl: string
  durationSeconds: number
} | null> {
  if (!apiKey || !videoId) return null
  const url = new URL(`${BASE}/videos`)
  url.searchParams.set('key', apiKey)
  url.searchParams.set('part', 'snippet,contentDetails')
  url.searchParams.set('id', videoId)
  const res = await fetchWithTimeout(url.toString()).catch(() => null)
  if (!res) return null
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    if (isQuotaRefusalBody(body)) throw new Error(youTubeErrorText(res.status, body))
    return null
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data = await res.json() as any
    const item = data.items?.[0]
    if (!item) return null
    const s = item.snippet ?? {}
    const iso: string = item.contentDetails?.duration ?? 'PT0S'
    const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/)
    const durationSeconds = (m?.[1] ? +m[1] * 3600 : 0) + (m?.[2] ? +m[2] * 60 : 0) + (m?.[3] ? +m[3] : 0)
    return {
      youtubeVideoId: videoId,
      title: s.title ?? 'Untitled',
      description: s.description ?? '',
      tags: Array.isArray(s.tags) ? s.tags.map((t: unknown) => String(t)) : [],
      channelId: s.channelId ?? '',
      channelTitle: s.channelTitle ?? '',
      publishedAt: s.publishedAt ?? new Date(0).toISOString(),
      thumbnailUrl: s.thumbnails?.maxres?.url ?? s.thumbnails?.high?.url ?? s.thumbnails?.default?.url ?? '',
      durationSeconds,
    }
  } catch {
    return null
  }
}

/**
 * Resolve a pasted YouTube channel reference to its channel ID + title, using
 * the public API key (no OAuth). Accepts a full URL or a bare value:
 *   - .../channel/UC…  or a bare UC… id   → channels.list?id=
 *   - .../@handle       or a bare @handle → channels.list?forHandle=
 *   - .../user/NAME                        → channels.list?forUsername=
 *   - .../c/NAME  or a plain search term   → search.list (first channel hit)
 *
 * This is how a creator whose channel is a Brand Account (which YouTube OAuth
 * often can't select) connects it: we read that channel's PUBLIC uploads by ID.
 * Returns null when nothing resolves.
 *
 * THROWS WHEN THE ALLOWANCE STOPPED IT. A refused lookup resolves nothing, and
 * that read as "Couldn't find a channel at that URL" for a link that was fine.
 */
export async function resolveYouTubeChannel(
  apiKey: string,
  input: string,
): Promise<{ channelId: string; title: string } | null> {
  const raw = (input || '').trim()
  if (!raw) return null
  let refused: string | null = null

  const channelsGet = async (params: Record<string, string>) => {
    try {
      const url = new URL(`${BASE}/channels`)
      url.searchParams.set('key', apiKey)
      url.searchParams.set('part', 'snippet')
      Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))
      const res = await fetchWithTimeout(url.toString())
      if (!res.ok) {
        const body = await res.text().catch(() => '')
        if (isQuotaRefusalBody(body)) refused = youTubeErrorText(res.status, body)
        return null
      }
      const data = await res.json() as any
      const item = data.items?.[0]
      return item ? { channelId: item.id as string, title: (item.snippet?.title as string) || (item.id as string) } : null
    } catch { return null }
  }

  // 1. A UC… channel id anywhere in the string (covers /channel/UC… and bare id).
  const uc = raw.match(/UC[0-9A-Za-z_-]{22}/)
  if (uc) { const r = await channelsGet({ id: uc[0] }); if (r) return r }

  // 2. A @handle (in a URL or bare).
  const handle = raw.match(/@([0-9A-Za-z._-]+)/)
  if (handle) { const r = await channelsGet({ forHandle: '@' + handle[1] }); if (r) return r }

  // 3. A legacy /user/NAME vanity URL.
  const user = raw.match(/\/user\/([0-9A-Za-z._-]+)/)
  if (user) { const r = await channelsGet({ forUsername: user[1] }); if (r) return r }

  // 4. /c/NAME custom URL, or a plain (non-URL) search term → search.list.
  //    Not asked once a lookup above was refused: it would be refused too.
  const cName = raw.match(/\/c\/([0-9A-Za-z._-]+)/)
  const term = cName ? cName[1] : (/^https?:\/\//i.test(raw) ? '' : raw)
  if (term && !refused) {
    try {
      const url = new URL(`${BASE}/search`)
      url.searchParams.set('key', apiKey)
      url.searchParams.set('part', 'snippet')
      url.searchParams.set('type', 'channel')
      url.searchParams.set('maxResults', '1')
      url.searchParams.set('q', term)
      const res = await fetchWithTimeout(url.toString())
      if (res.ok) {
        const data = await res.json() as any
        const item = data.items?.[0]
        const id = item?.id?.channelId
        if (id) return { channelId: id as string, title: (item.snippet?.title as string) || id }
      } else {
        const body = await res.text().catch(() => '')
        if (isQuotaRefusalBody(body)) refused = youTubeErrorText(res.status, body)
      }
    } catch { /* fall through */ }
  }

  if (refused) throw new Error(refused)
  return null
}

// ── OAuth-based YouTube service (read private videos + update metadata) ────────

export interface DraftVideo {
  youtubeVideoId: string
  title: string
  description: string
  thumbnailUrl: string
  status: 'private' | 'unlisted' | 'public'
  publishedAt: string
  // YouTube's scheduled-publish time (status.publishAt) — set only when a
  // private video is scheduled to go public. Non-null = "scheduled / queued",
  // which the Co-Pilot treats as done work (out of the draft to-do tabs).
  publishAt: string | null
  detectedAsin: string | null
  /** 0-based position in the channel's uploads playlist — 0 = most recently
   *  uploaded. This is the RELIABLE newest-first sort key: a never-published
   *  draft has a placeholder publishedAt, but its uploads-playlist position is
   *  always correct. null when unknown (e.g. a search.list result). */
  uploadPosition?: number | null
}

export class YouTubeOAuthService {
  constructor(private accessToken: string) {}

  private async get<T>(path: string, params: Record<string, string> = {}): Promise<T> {
    const url = new URL(`${BASE}${path}`)
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))
    const res = await fetchWithTimeout(url.toString(), {
      headers: { Authorization: `Bearer ${this.accessToken}` },
    })
    if (!res.ok) {
      const body = await res.text()
      throw new Error(youTubeErrorText(res.status, body))
    }
    return res.json() as Promise<T>
  }

  // Full-catalogue search for the authenticated user's own videos. Hits the
  // YouTube Data API's `search.list` endpoint with forMine=true, which
  // matches across the user's entire channel (any privacy status) — not
  // just the first uploads-playlist page. Used by /api/youtube/drafts when
  // a `q=` query is present so the Studio's search bar covers everything.
  //
  // Cost note: search.list is 100 quota units vs 1 for playlistItems —
  // expensive enough that we only call it for actual queries, never as
  // the default listing. The follow-up videos.list (1 unit) gets us the
  // privacy status that search.list omits.
  async searchMyVideos(
    query: string,
    maxResults = 25,
    pageToken?: string,
  ): Promise<{ videos: DraftVideo[]; nextPageToken?: string }> {
    const q = (query || '').trim()
    if (!q) return { videos: [], nextPageToken: undefined }
    const params: Record<string, string> = {
      part: 'snippet',
      forMine: 'true',
      type: 'video',
      q: q,
      maxResults: String(Math.min(maxResults, 50)),
      // YouTube requires `order` for forMine queries; date keeps results
      // newest-first (matching the default listing) instead of relevance.
      order: 'date',
    }
    if (pageToken) params.pageToken = pageToken
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const searchData = await this.get<any>('/search', params)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const hits = (searchData.items ?? []) as Array<any>
    if (hits.length === 0) return { videos: [], nextPageToken: undefined }
    // Pull full video details for the privacy status + canonical thumbnail.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const videoIds = hits.map((h: any) => h.id?.videoId).filter(Boolean).join(',')
    if (!videoIds) return { videos: [], nextPageToken: searchData.nextPageToken }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const videosData = await this.get<any>('/videos', { part: 'snippet,status', id: videoIds })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const videos = (videosData.items ?? []).map((v: any) => {
      const asinMatch = v.snippet.title.match(/\b([A-Z0-9]{10})\b/)
      return {
        youtubeVideoId: v.id,
        title: decodeHtmlEntities(v.snippet.title),
        description: decodeHtmlEntities(v.snippet.description ?? ''),
        thumbnailUrl: v.snippet.thumbnails?.high?.url ?? v.snippet.thumbnails?.default?.url ?? '',
        status: v.status?.privacyStatus ?? 'private',
        publishedAt: v.snippet.publishedAt,
        publishAt: v.status?.publishAt ?? null,
        detectedAsin: asinMatch ? asinMatch[1] : null,
      }
    }) as DraftVideo[]
    return { videos, nextPageToken: searchData.nextPageToken }
  }

  // Enumerate the authenticated user's videos via search.list?forMine (no query).
  // This is a SECOND source to the uploads playlist: on large channels the
  // uploads playlist truncates ("exhausted" well before the true count), so we
  // supplement with this. search.list pages up to ~500 results total (a hard
  // YouTube limit), newest-first by date. Each page is 100 quota units + a
  // videos.list (1 unit) for status/publishAt — callers should cache the result.
  // Returns deduped DraftVideo[] (status + publishAt included).
  async listMyVideosViaSearch(maxPages = 10): Promise<DraftVideo[]> {
    const byId: Record<string, DraftVideo> = {}
    let pageToken: string | undefined
    for (let i = 0; i < maxPages; i++) {
      const params: Record<string, string> = {
        part: 'snippet',
        forMine: 'true',
        type: 'video',
        order: 'date',
        maxResults: '50',
      }
      if (pageToken) params.pageToken = pageToken
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await this.get<any>('/search', params)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const hits = (data.items ?? []) as any[]
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ids = hits.map((h: any) => h.id?.videoId).filter(Boolean)
      if (ids.length) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const vd = await this.get<any>('/videos', { part: 'snippet,status', id: ids.join(',') })
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        for (const v of (vd.items ?? []) as any[]) {
          if (!v?.id || byId[v.id]) continue
          const asinMatch = (v.snippet?.title ?? '').match(/\b([A-Z0-9]{10})\b/)
          byId[v.id] = {
            youtubeVideoId: v.id,
            title: decodeHtmlEntities(v.snippet?.title ?? ''),
            description: decodeHtmlEntities(v.snippet?.description ?? ''),
            thumbnailUrl: v.snippet?.thumbnails?.high?.url ?? v.snippet?.thumbnails?.default?.url ?? '',
            status: v.status?.privacyStatus ?? 'private',
            publishedAt: v.snippet?.publishedAt,
            publishAt: v.status?.publishAt ?? null,
            detectedAsin: asinMatch ? asinMatch[1] : null,
            uploadPosition: null,
          }
        }
      }
      pageToken = data.nextPageToken
      if (!pageToken) break
    }
    return Object.values(byId)
  }

  // Authoritative snippet + status for specific video IDs (chunked 50/call, 1
  // unit each). Used to refresh a possibly-stale CACHED description before the
  // Co-Pilot queue classifies a video as "needs metadata" — the cache top-up
  // only adds new uploads, so a description written after the initial scan never
  // reaches the cached copy without this.
  async getVideoMetaByIds(
    ids: string[],
  ): Promise<Record<string, { description: string; status: string; publishAt: string | null }>> {
    const out: Record<string, { description: string; status: string; publishAt: string | null }> = {}
    const uniq = [...new Set((ids || []).filter(Boolean))]
    for (let i = 0; i < uniq.length; i += 50) {
      const chunk = uniq.slice(i, i + 50)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await this.get<any>('/videos', { part: 'snippet,status', id: chunk.join(',') })
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const v of (data.items ?? []) as any[]) {
        if (!v?.id) continue
        out[v.id] = {
          description: (v.snippet?.description as string) ?? '',
          status: (v.status?.privacyStatus as string) ?? 'private',
          publishAt: (v.status?.publishAt as string) ?? null,
        }
      }
    }
    return out
  }

  /** Title, description, channel and thumbnail for specific videos, as this
   *  login sees them (chunked 50 per call, 1 unit each). For videos MVP holds
   *  only by id, so what it shows and writes comes from the real video. */
  async getVideoSnippets(ids: string[]): Promise<Record<string, { title: string; description: string; channelId: string | null; channelTitle: string | null; thumbnailUrl: string | null; publishedAt: string | null }>> {
    const out: Record<string, { title: string; description: string; channelId: string | null; channelTitle: string | null; thumbnailUrl: string | null; publishedAt: string | null }> = {}
    const uniq = [...new Set((ids || []).filter(Boolean))]
    for (let i = 0; i < uniq.length; i += 50) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await this.get<any>('/videos', { part: 'snippet', id: uniq.slice(i, i + 50).join(',') })
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const v of (data.items ?? []) as any[]) {
        if (!v?.id) continue
        const t = v.snippet?.thumbnails || {}
        out[v.id] = {
          title: String(v.snippet?.title ?? ''),
          description: String(v.snippet?.description ?? ''),
          channelId: v.snippet?.channelId ?? null,
          channelTitle: v.snippet?.channelTitle ?? null,
          thumbnailUrl: (t.medium || t.high || t.default)?.url ?? null,
          publishedAt: v.snippet?.publishedAt ?? null,
        }
      }
    }
    return out
  }

  /** The channel a video is on, as YouTube says, or null when this login
   *  cannot see it (a private video on another channel reads as null). */
  async getVideoChannelId(videoId: string): Promise<string | null> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data = await this.get<any>('/videos', { part: 'snippet', id: videoId })
    return (data?.items?.[0]?.snippet?.channelId as string | undefined) ?? null
  }

  /** A video's channel and who can see it, as this login sees it. Null when
   *  the login cannot see the video at all. One quota unit. */
  async getVideoStatus(videoId: string): Promise<{ channelId: string | null; privacy: string; publishAt: string | null } | null> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data = await this.get<any>('/videos', { part: 'snippet,status', id: videoId })
    const v = data?.items?.[0]
    if (!v) return null
    return {
      channelId: (v.snippet?.channelId as string | undefined) ?? null,
      privacy: String(v.status?.privacyStatus || ''),
      publishAt: (v.status?.publishAt as string | undefined) ?? null,
    }
  }

  /** getVideoStatus for many videos: ONE QUOTA UNIT PER 50, not one each.
   *  A video this login cannot see is absent from the map. Throws, like
   *  getVideoStatus, when YouTube did not answer (quota, timeout). */
  async getVideoStatuses(videoIds: string[]): Promise<Map<string, { channelId: string | null; privacy: string; publishAt: string | null }>> {
    const out = new Map<string, { channelId: string | null; privacy: string; publishAt: string | null }>()
    const uniq = [...new Set((videoIds || []).filter(Boolean))]
    for (let i = 0; i < uniq.length; i += 50) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await this.get<any>('/videos', { part: 'snippet,status', id: uniq.slice(i, i + 50).join(',') })
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const v of (data?.items ?? []) as any[]) {
        if (!v?.id) continue
        out.set(String(v.id), {
          channelId: (v.snippet?.channelId as string | undefined) ?? null,
          privacy: String(v.status?.privacyStatus || ''),
          publishAt: (v.status?.publishAt as string | undefined) ?? null,
        })
      }
    }
    return out
  }

  /** The channel this login actually uploads to, as YouTube itself says.
   *  One quota unit. Null when the login has no channel. */
  async getMyChannel(): Promise<{ id: string; title: string; thumbnail: string | null } | null> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data = await this.get<any>('/channels', { part: 'snippet', mine: 'true' })
    const c = data?.items?.[0]
    if (!c?.id) return null
    return {
      id: String(c.id),
      title: String(c.snippet?.title || c.id),
      thumbnail: (c.snippet?.thumbnails?.default?.url as string | undefined) ?? null,
    }
  }

  // Resolve the uploads playlist ID for the authenticated user.
  // Costs 1 quota unit — callers should cache the result.
  async getUploadsPlaylistId(): Promise<string> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const channelData = await this.get<any>('/channels', { part: 'contentDetails', mine: 'true' })
    const id = channelData.items?.[0]?.contentDetails?.relatedPlaylists?.uploads as string | undefined
    if (!id) throw new Error('No uploads playlist found')
    return id
  }

  // List videos for the authenticated user (includes private/draft), with pagination.
  // Pass `cachedPlaylistId` to skip the channels.list quota call — the ID is
  // stable for the lifetime of a channel, so callers should persist it.
  async getDraftVideos(
    maxResults = 25,
    pageToken?: string,
    cachedPlaylistId?: string,
  ): Promise<{ videos: DraftVideo[]; nextPageToken?: string; uploadsPlaylistId: string }> {
    // `||` not `??`: a cached EMPTY STRING (a stale/poisoned cache row that
    // once stored '') must fall through to a fresh channels.list resolution,
    // not be used as the playlist id — otherwise every scan throws below.
    const uploadsPlaylistId = cachedPlaylistId || await this.getUploadsPlaylistId()
    if (!uploadsPlaylistId) throw new Error('No uploads playlist found')

    // List videos (includes private), one page at a time
    const params: Record<string, string> = {
      part: 'snippet,status',
      playlistId: uploadsPlaylistId,
      maxResults: String(Math.min(maxResults, 50)),
    }
    if (pageToken) params.pageToken = pageToken
    const playlistData = await this.get<any>('/playlistItems', params)

    const items = playlistData.items ?? []
    if (items.length === 0) return { videos: [], nextPageToken: undefined, uploadsPlaylistId }

    // Get full video details including status
    const videoIds = items.map((i: any) => i.snippet.resourceId.videoId).join(',')
    // The uploads playlist is returned newest-upload-first, and each item
    // carries its 0-based `position` in that playlist. That position is the
    // ONLY reliable newest-first key for drafts — a never-published video's own
    // snippet.publishedAt is a placeholder, so sorting on it scrambles the list.
    // Map both position and the item publishedAt (add-time) by video id.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const addedAt: Record<string, string> = {}
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const position: Record<string, number> = {}
    // Fallback ordinal in case the API ever omits `position`: the order items
    // arrive in IS the upload order, so the array index works as a backstop.
    items.forEach((it: any, idx: number) => {
      const vid = it?.snippet?.resourceId?.videoId
      if (!vid) return
      if (it?.snippet?.publishedAt) addedAt[vid] = it.snippet.publishedAt as string
      position[vid] = typeof it?.snippet?.position === 'number' ? it.snippet.position : idx
    })
    const videosData = await this.get<any>('/videos', {
      part: 'snippet,status',
      id: videoIds,
    })

    // videos.list does NOT preserve the requested id order — build a lookup and
    // emit in the PLAYLIST order (items), so the array itself is newest-first.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const detailById: Record<string, any> = {}
    for (const v of (videosData.items ?? []) as any[]) detailById[v.id] = v

    const videos: DraftVideo[] = []
    for (const it of items as any[]) {
      const vid = it?.snippet?.resourceId?.videoId
      const v = vid ? detailById[vid] : null
      if (!v) continue
      const asinMatch = v.snippet.title.match(/\b([A-Z0-9]{10})\b/)
      videos.push({
        youtubeVideoId: v.id,
        title: decodeHtmlEntities(v.snippet.title),
        description: decodeHtmlEntities(v.snippet.description ?? ''),
        thumbnailUrl: v.snippet.thumbnails?.high?.url ?? v.snippet.thumbnails?.default?.url ?? '',
        status: v.status?.privacyStatus ?? 'private',
        // Prefer the playlist add-time (reliable for drafts); fall back to the
        // video's own publishedAt only if the playlist item lacked one.
        publishedAt: addedAt[v.id] ?? v.snippet.publishedAt,
        publishAt: v.status?.publishAt ?? null,
        detectedAsin: asinMatch ? asinMatch[1] : null,
        uploadPosition: position[v.id] ?? null,
      })
    }

    return { videos, nextPageToken: playlistData.nextPageToken, uploadsPlaylistId }
  }

  // Update a video's title, description, and tags
  async updateVideoMetadata(
    videoId: string,
    metadata: { title: string; description: string; tags: string[] },
  ): Promise<void> {
    // First fetch the existing snippet to preserve categoryId and other required fields
    const existing = await this.get<any>('/videos', {
      part: 'snippet',
      id: videoId,
    })
    const existingSnippet = existing.items?.[0]?.snippet ?? {}
    const categoryId = existingSnippet.categoryId || '22' // 22 = People & Blogs fallback

    // Sanitize tags — YouTube API is very strict about tag content
    const sanitizedTags = metadata.tags
      // Ensure every element is actually a string
      .map(t => String(t ?? ''))
      // Split on commas in case Claude returned "tag1, tag2" as one string
      .flatMap(t => t.split(','))
      // Strip ALL non-ASCII characters (curly quotes, em-dashes, etc.)
      .map(t => t.replace(/[^\x00-\x7F]/g, ''))
      // Strip characters YouTube explicitly rejects
      .map(t => t.replace(/[<>"#\[\]{}|\\^~`]/g, '').trim())
      // Collapse multiple spaces
      .map(t => t.replace(/\s+/g, ' ').trim())
      // Drop empty or too-long tags
      .filter(t => t.length > 0 && t.length <= 100)
      // Deduplicate
      .filter((t, i, arr) => arr.indexOf(t) === i)

    // Cap at 500 chars total. YouTube counts:
    //   - the tag itself, plus
    //   - a comma separator between tags, plus
    //   - TWO quote chars around any tag that contains a space (YT stores
    //     multi-word tags as "two words" with the quotes baked in).
    // The previous calc only counted commas, so multi-word-heavy tag lists
    // were silently rejected by the API and we'd retry without ANY tags.
    const finalTags: string[] = []
    let total = 0
    for (const tag of sanitizedTags) {
      const quoted = tag.includes(' ') ? tag.length + 2 : tag.length
      const addition = (finalTags.length > 0 ? 1 : 0) + quoted
      if (total + addition > 460) break // stay safely under 500 (was 480, now tighter)
      finalTags.push(tag)
      total += addition
    }

    const putHeaders = {
      Authorization: `Bearer ${this.accessToken}`,
      'Content-Type': 'application/json',
    }

    const baseSnippet = {
      title: metadata.title.slice(0, 100),
      // THE HASHTAG SAFETY NET (lib/hashtag-engine): past 15, YouTube ignores them all.
      description: fitHashtags(metadata.description, 'youtube').slice(0, 5000),
      categoryId,
      ...(existingSnippet.defaultLanguage
        ? { defaultLanguage: existingSnippet.defaultLanguage }
        : {}),
    }

    // Attempt 1: with tags
    const res = await fetchWithTimeout(`${BASE}/videos?part=snippet`, {
      method: 'PUT',
      headers: putHeaders,
      body: JSON.stringify({ id: videoId, snippet: { ...baseSnippet, tags: finalTags } }),
    })

    if (res.ok) return

    const body1 = await res.text()

    // If tags caused the 400, retry without them so title+description still apply
    if (res.status === 400 && body1.includes('invalidTags')) {
      console.warn('[youtube] Tags rejected, retrying without tags. Tags were:', JSON.stringify(finalTags))
      const res2 = await fetchWithTimeout(`${BASE}/videos?part=snippet`, {
        method: 'PUT',
        headers: putHeaders,
        body: JSON.stringify({ id: videoId, snippet: baseSnippet }),
      })
      if (!res2.ok) {
        const body2 = await res2.text()
        throw new Error(`YouTube update failed ${res2.status}: ${ytBodySummary(body2)}`)
      }
      return
    }

    throw new Error(`YouTube update failed ${res.status}: ${ytBodySummary(body1)}`)
  }

  /**
   * Append a "Full written review" backlink to the video's description
   * (SEO #21 — video→blog cross-linking). Idempotent: no-op if the URL is
   * already present. Preserves the existing title / categoryId / tags so the
   * part=snippet update doesn't blank them. Returns true if it pushed an edit,
   * false when there was nothing to do, and throws when YouTube refused the
   * edit (a refusal used to read as "already linked" in the log).
   */
  async appendBlogLinkToDescription(videoId: string, blogUrl: string): Promise<boolean> {
    if (!blogUrl || !/^https?:\/\//.test(blogUrl)) return false
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const existing = await this.get<any>('/videos', { part: 'snippet', id: videoId })
    const snip = existing.items?.[0]?.snippet
    if (!snip) return false
    const desc: string = snip.description || ''
    if (desc.includes(blogUrl)) return false // already linked
    // Already linked under another address for the same post (the site moved
    // from a temporary domain, or www was added): the post's own path is
    // enough to say it is there.
    try {
      const path = new URL(blogUrl).pathname.replace(/\/+$/, '')
      if (path.length > 3 && desc.includes(path)) return false
    } catch { /* not a URL: compared in full above */ }
    const line = `\n\n📝 Full written review & details: ${blogUrl}`
    const newDesc = (desc + line).slice(0, 5000)

    const snippet: Record<string, unknown> = {
      title: (snip.title || '').slice(0, 100),
      description: newDesc,
      categoryId: snip.categoryId || '22',
    }
    if (Array.isArray(snip.tags) && snip.tags.length) snippet.tags = snip.tags
    if (snip.defaultLanguage) snippet.defaultLanguage = snip.defaultLanguage

    const res = await fetchWithTimeout(`${BASE}/videos?part=snippet`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${this.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: videoId, snippet }),
    })
    if (!res.ok) throw new Error(`YouTube refused the backlink edit (${res.status}): ${ytBodySummary(await res.text())}`)
    return true
  }

  /**
   * Swap one site address for another in a video's live description (lib/
   * domain-swap). The live description is read first, so whatever the creator
   * wrote since is kept; title, tags, category and language are sent back as
   * they are. Returns what happened, never a guess: 'changed', 'unchanged'
   * (the old address is not in it), or 'missing' (no such video).
   */
  async swapDescriptionDomain(videoId: string, swap: (desc: string) => string): Promise<'changed' | 'unchanged' | 'missing'> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const existing = await this.get<any>('/videos', { part: 'snippet', id: videoId })
    const snip = existing.items?.[0]?.snippet
    if (!snip) return 'missing'
    const desc: string = snip.description || ''
    const next = swap(desc)
    if (next === desc) return 'unchanged'
    const snippet: Record<string, unknown> = {
      title: (snip.title || '').slice(0, 100),
      description: next.slice(0, 5000),
      categoryId: snip.categoryId || '22',
    }
    if (Array.isArray(snip.tags) && snip.tags.length) snippet.tags = snip.tags
    if (snip.defaultLanguage) snippet.defaultLanguage = snip.defaultLanguage
    if (snip.defaultAudioLanguage) snippet.defaultAudioLanguage = snip.defaultAudioLanguage
    const res = await fetchWithTimeout(`${BASE}/videos?part=snippet`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${this.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: videoId, snippet }),
    })
    if (!res.ok) throw new Error(`YouTube refused the update (${res.status}): ${ytBodySummary(await res.text())}`)
    return 'changed'
  }

  // ── Pro batch-publish module ─────────────────────────────────────────
  // The methods below back the "Apply to YouTube" Pro feature: list the
  // creator's playlists for the dropdown, add a video to a playlist, and
  // push the full set of Studio-side toggles (privacy, schedule, made-for-
  // kids, paid promotion, etc.) in a single videos.update call.

  /** Return the authenticated user's own playlists (id + title). */
  async listMyPlaylists(): Promise<Array<{ id: string; title: string }>> {
    const all: Array<{ id: string; title: string }> = []
    let pageToken: string | undefined
    // YouTube caps maxResults at 50 — page through if the creator has more.
    do {
      const data = await this.get<{
        items?: Array<{ id: string; snippet: { title: string } }>
        nextPageToken?: string
      }>('/playlists', {
        part: 'snippet',
        mine: 'true',
        maxResults: '50',
        ...(pageToken ? { pageToken } : {}),
      })
      for (const p of data.items ?? []) {
        all.push({ id: p.id, title: p.snippet.title })
      }
      pageToken = data.nextPageToken
    } while (pageToken)
    return all
  }

  /** Post a top-level comment on a video, as the channel. Returns the new
   *  comment's id. Fifty quota units. (YouTube has no API to PIN a comment;
   *  that stays a click in Studio.) */
  async postComment(videoId: string, text: string): Promise<string> {
    const res = await fetchWithTimeout(`${BASE}/commentThreads?part=snippet`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ snippet: { videoId, topLevelComment: { snippet: { textOriginal: text } } } }),
    })
    if (!res.ok) {
      const body = await res.text()
      throw new Error(youTubeErrorText(res.status, body))
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const j = await res.json() as any
    return String(j?.id || '')
  }

  /** Edit a comment this login wrote. Its pin and replies stay. 50 quota
   *  units. Throws with the HTTP status in the message on a refusal, so a
   *  deleted comment (404) can be told from any other failure. */
  async updateComment(commentId: string, text: string): Promise<void> {
    const res = await fetchWithTimeout(`${BASE}/comments?part=snippet`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${this.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: commentId, snippet: { textOriginal: text } }),
    })
    if (!res.ok) {
      const body = await res.text()
      throw new Error(youTubeErrorText(res.status, body))
    }
  }

  /** Add a video to a playlist. No-op if it's already there. */
  async addVideoToPlaylist(playlistId: string, videoId: string): Promise<void> {
    const res = await fetchWithTimeout(`${BASE}/playlistItems?part=snippet`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        snippet: {
          playlistId,
          resourceId: { kind: 'youtube#video', videoId },
        },
      }),
    })
    // 409 conflict = video already in this playlist; treat as success.
    if (!res.ok && res.status !== 409) {
      const body = await res.text()
      throw new Error(`Add to playlist failed ${res.status}: ${ytBodySummary(body)}`)
    }
  }

  /**
   * Push the writable Studio settings in one videos.update call.
   *
   * Inputs map to YouTube fields like this:
   *   madeForKids -> status.selfDeclaredMadeForKids
   *   publishAt (ISO string) -> status.publishAt (schedules video for later
   *     and sets privacyStatus to 'private' until that time)
   *   privacyStatus -> public/unlisted/private (only used when publishAt
   *     is NOT set)
   *
   * `notifySubscribers` is passed as a URL query param to suppress the
   * "you have a new video" notification YT would otherwise send.
   *
   * NOT supported by YouTube's Data API and therefore not in this signature:
   * paidPromotion, alteredContent, monetization on/off, advertiser-friendly
   * content rating. The Studio panel surfaces those as a "Finish in Studio
   * (3 clicks)" post-apply checklist instead.
   */
  async updateVideoStatus(
    videoId: string,
    args: {
      madeForKids?: boolean
      privacyStatus?: 'public' | 'unlisted' | 'private'
      publishAt?: string | null
      /** The creator's toggle: true notifies subscribers, false does not.
       *  REQUIRED, and always sent. YouTube's own default is TRUE, so a call
       *  that leaves it out is not neutral: it notifies. That is how a
       *  creator who chose No still had their subscribers notified. */
      notifySubscribers: boolean
      /** Allow embedding. Set explicitly so a `part=status` PUT can't silently
       *  reset it to YouTube's default (the omitted-field reset gotcha). */
      embeddable?: boolean
      /** The "AI use" answer (false = No). Resent on every status PUT for the
       *  same reason as embedding: a PUT that leaves it out erases it. */
      containsSyntheticMedia?: boolean
    },
  ): Promise<void> {
    const status: Record<string, unknown> = {}
    if (typeof args.madeForKids === 'boolean') status.selfDeclaredMadeForKids = args.madeForKids
    if (typeof args.embeddable === 'boolean') status.embeddable = args.embeddable
    if (typeof args.containsSyntheticMedia === 'boolean') status.containsSyntheticMedia = args.containsSyntheticMedia

    if (args.publishAt) {
      // YouTube requires privacyStatus=private to schedule.
      status.privacyStatus = 'private'
      status.publishAt = args.publishAt
    } else if (args.privacyStatus) {
      status.privacyStatus = args.privacyStatus
    }

    if (Object.keys(status).length === 0) return

    // ── READ, MERGE, WRITE ────────────────────────────────────────────────
    //
    // A part=status PUT DELETES every status property it leaves out. Callers
    // pass only what they mean to change (a time, a visibility), so each
    // call quietly erased the rest: "Allow embedding" switched off, the
    // made-for-kids answer dropped, the AI-use answer SCOUT had just set and
    // read back wiped, a Creative Commons licence reset to Standard. So the
    // video's current settings are read first and sent back with the change
    // on top. A new visibility without a time drops the old schedule, which
    // is what choosing it means. If the read fails, the call goes ahead as
    // before rather than not at all.
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await this.get<any>('/videos', { part: 'status', id: videoId })
      const current = data?.items?.[0]?.status as Record<string, unknown> | undefined
      if (current) {
        const WRITABLE = ['privacyStatus', 'publishAt', 'embeddable', 'license', 'publicStatsViewable', 'selfDeclaredMadeForKids', 'containsSyntheticMedia']
        const merged: Record<string, unknown> = {}
        for (const k of WRITABLE) if (current[k] !== undefined && current[k] !== null) merged[k] = current[k]
        Object.assign(merged, status)
        if (!args.publishAt && args.privacyStatus) delete merged.publishAt
        if (merged.publishAt) merged.privacyStatus = 'private'
        for (const k of Object.keys(merged)) delete status[k]
        Object.assign(status, merged)
      }
    } catch (e) {
      console.warn('[youtube] status read before update failed; sending only the change', { videoId, said: e instanceof Error ? e.message : String(e) })
    }

    // THE CREATOR'S CHOICE, SAID EVERY TIME. This used to be set only when a
    // caller passed exactly `false`; anything else fell back to YouTube's
    // default, which is to notify. Now the value is required and always sent,
    // so "off" means off on every call.
    const params = new URLSearchParams({
      part: 'status',
      notifySubscribers: args.notifySubscribers === true ? 'true' : 'false',
    })

    const res = await fetchWithTimeout(`${BASE}/videos?${params.toString()}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ id: videoId, status }),
    })
    if (!res.ok) {
      const body = await res.text()
      // Log the full exchange so we can diagnose what YT rejects — Vercel
      // logs strip nothing, the thrown message is truncated for the user.
      console.error('[youtube] status update rejected', {
        videoId,
        requestStatus: status,
        responseStatus: res.status,
        responseBody: body.slice(0, 1200),
      })
      throw new Error(`YouTube status update failed ${res.status}: ${ytBodySummary(body)}`)
    }

  }

  /**
   * When MVP first tried this, YouTube accepted the request and changed
   * nothing (every Liftoff video read back No). YouTube's own docs now list
   * paidProductPlacementDetails as a writable part of videos.insert and
   * videos.update (and since 2026-11-16 an upload that leaves it out is not
   * declared at all), so MVP SETS IT IN THE UPLOAD ITSELF (uploadShort,
   * startResumableUpload: `paidPromotion`). This update is called only by
   * /api/youtube/apply when a read says No, and only the read after it
   * counts. SCOUT's Studio step stays the fallback.
   */
  async setPaidPromotion(videoId: string, has: boolean): Promise<void> {
    const res = await fetchWithTimeout(`${BASE}/videos?part=paidProductPlacementDetails`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${this.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: videoId, paidProductPlacementDetails: { hasPaidProductPlacement: has } }),
    })
    if (!res.ok) {
      const body = await res.text()
      throw new Error(`YouTube would not set paid promotion (${res.status}): ${ytBodySummary(body)}`)
    }
  }

  /** What YouTube now says about a video's disclosures and settings: read
   *  back after they are set, so a tick means YouTube kept it. null = YouTube
   *  did not say. */
  async readDisclosures(videoId: string): Promise<{
    paidPromotion: boolean | null; containsSyntheticMedia: boolean | null
    embeddable: boolean | null; madeForKids: boolean | null; privacyStatus: string | null; publishAt: string | null
  } | null> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data = await this.get<any>('/videos', { part: 'status,paidProductPlacementDetails', id: videoId })
    const v = data?.items?.[0]
    if (!v) return null
    const b = (x: unknown) => (typeof x === 'boolean' ? x : null)
    return {
      paidPromotion: b(v.paidProductPlacementDetails?.hasPaidProductPlacement),
      containsSyntheticMedia: b(v.status?.containsSyntheticMedia),
      embeddable: b(v.status?.embeddable),
      madeForKids: b(v.status?.selfDeclaredMadeForKids ?? v.status?.madeForKids),
      privacyStatus: typeof v.status?.privacyStatus === 'string' ? v.status.privacyStatus : null,
      publishAt: typeof v.status?.publishAt === 'string' ? v.status.publishAt : null,
    }
  }

  // Upload a custom thumbnail to YouTube for a video.
  // imageBuffer: raw image bytes; mimeType: 'image/jpeg' or 'image/png'
  async uploadThumbnail(videoId: string, imageBuffer: Buffer, mimeType: string): Promise<void> {
    const res = await fetchWithTimeout(
      `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${videoId}&uploadType=media`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': mimeType,
          'Content-Length': String(imageBuffer.length),
        },
        body: imageBuffer.buffer.slice(
          imageBuffer.byteOffset,
          imageBuffer.byteOffset + imageBuffer.byteLength,
        ) as ArrayBuffer,
      },
    )
    if (!res.ok) {
      const body = await res.text()
      throw new Error(`YouTube thumbnail upload failed ${res.status}: ${ytBodySummary(body)}`)
    }
  }

  /**
   * Upload a vertical video to the creator's channel as a Short. YouTube
   * auto-classifies a video as a Short from its aspect ratio + duration (≤3min),
   * so a 9:16 burner render lands as a Short. Two-step resumable upload:
   * initiate (metadata) → PUT bytes. Requires the `youtube.upload` scope — a 403
   * here means the connection predates that scope (reconnect needed).
   *
   * Returns the new video id. privacyStatus defaults to 'public' (cross-post
   * intent); pass 'unlisted'/'private' to hold it back.
   */
  // ── A RESUMABLE UPLOAD ACROSS SEVERAL RUNS ───────────────────────────────
  //
  // uploadShort sends the whole file in one request inside one function run,
  // and a 288MB video could not make it inside the five minutes a run has: all
  // three tries "stopped before they could report back". These three calls let
  // the caller open YouTube's upload session once, keep its address, and send
  // the file in pieces over as many runs as it takes. The session address is
  // the authority for that upload (no token is needed to send to it), and
  // YouTube keeps it for about a week.

  /**
   * Start a resumable upload session. The paid promotion answer rides in the
   * upload (uploadParts). If YouTube ever refuses that part at the start, the
   * session is opened again without it, once: the video still uploads, and
   * the read-back afterwards says the box was not kept rather than the upload
   * failing over a disclosure. Opening a session sends no video bytes.
   */
  private async openUpload(meta: ReturnType<typeof uploadMeta>, totalBytes: number, notify: boolean): Promise<Response> {
    const open = (m: ReturnType<typeof uploadMeta>) => fetchWithTimeout(
      `https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=${uploadParts(m)}&notifySubscribers=${notify ? 'true' : 'false'}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': 'video/*',
          'X-Upload-Content-Length': String(totalBytes),
        },
        body: JSON.stringify(m),
      },
    )
    const res = await open(meta)
    if (res.ok || !meta.paidProductPlacementDetails || res.status !== 400) return res
    const said = await res.clone().text().catch(() => '')
    if (!/paidProductPlacement|unexpectedPart|invalidPart|\bpart\b/i.test(said)) return res
    console.warn('[youtube] upload start refused the paid promotion part; opening it without', { said: ytBodySummary(said) })
    const { paidProductPlacementDetails: _dropped, ...rest } = meta
    void _dropped
    return open(rest)
  }

  /** Open a resumable upload for `totalBytes` and return its address. */
  async startResumableUpload(totalBytes: number, opts: Parameters<YouTubeOAuthService['uploadShort']>[1]): Promise<string> {
    const meta = uploadMeta(opts)
    const initRes = await this.openUpload(meta, totalBytes, opts.notifySubscribers === true)
    if (!initRes.ok) throw new Error(`YouTube upload init failed ${initRes.status}: ${ytBodySummary(await initRes.text())}`)
    const url = initRes.headers.get('location')
    if (!url) throw new Error('YouTube upload: no resumable session URL returned.')
    return url
  }

  /** How far an upload session has got: the next byte to send, done with the
   *  video's id, or gone (expired or unknown, so a new session is needed). */
  static async resumableStatus(uploadUrl: string, totalBytes: number): Promise<{ next: number } | { done: true; id: string; channelId: string | null } | { gone: true }> {
    const res = await fetchWithTimeout(uploadUrl, {
      method: 'PUT', headers: { 'Content-Length': '0', 'Content-Range': `bytes */${totalBytes}` }, timeoutMs: 30_000,
    })
    if (res.status === 200 || res.status === 201) {
      const j = await res.json().catch(() => ({})) as { id?: string; snippet?: { channelId?: string } }
      if (j.id) return { done: true, id: j.id, channelId: j.snippet?.channelId || null }
    }
    if (res.status === 308) return { next: rangeNext(res.headers.get('range')) }
    if (res.status === 404 || res.status === 410) return { gone: true }
    throw new Error(`YouTube upload status ${res.status}: ${ytBodySummary(await res.text())}`)
  }

  /** Send one piece starting at `start`. Pieces other than the last must be a
   *  multiple of 256 KiB. */
  static async putChunk(uploadUrl: string, bytes: Uint8Array, start: number, totalBytes: number, timeoutMs: number)
    : Promise<{ next: number } | { done: true; id: string; channelId: string | null }> {
    const end = start + bytes.byteLength - 1
    const res = await fetchWithTimeout(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Length': String(bytes.byteLength), 'Content-Range': `bytes ${start}-${end}/${totalBytes}` },
      body: bytes as unknown as BodyInit,
      timeoutMs,
    })
    if (res.status === 200 || res.status === 201) {
      const j = await res.json() as { id?: string; snippet?: { channelId?: string } }
      if (!j.id) throw new Error('YouTube upload: no video id in response.')
      return { done: true, id: j.id, channelId: j.snippet?.channelId || null }
    }
    if (res.status === 308) return { next: rangeNext(res.headers.get('range')) }
    throw new Error(`YouTube upload failed ${res.status}: ${ytBodySummary(await res.text())}`)
  }

  async uploadShort(
    videoBytes: Uint8Array,
    opts: {
      title: string; description?: string; tags?: string[]; privacyStatus?: 'public' | 'unlisted' | 'private'
      /** The creator's toggle. REQUIRED and always sent: see updateVideoStatus. */
      notifySubscribers: boolean
      /** How long the byte upload may take. It used to get the 30 second
       *  default, so any file that took longer to send (most of them, up to the
       *  2 GB allowed) failed every try. */
      uploadTimeoutMs?: number
      /** YouTube's "AI use" question (status.containsSyntheticMedia). false is
       *  the answer No; left out, the question is left unanswered. */
      containsSyntheticMedia?: boolean
      /** Allow embedding. Sent so the video starts with it on. */
      embeddable?: boolean
      /** YouTube's "Includes paid promotion" box (paidProductPlacementDetails), set IN THE UPLOAD. true ticks
       *  it, false declares none; left out, YouTube leaves the video undeclared (its rule since 2026-11-16),
       *  and its own detection then labels it and writes to the creator. */
      paidPromotion?: boolean
    },
  ): Promise<{ id: string; channelId: string | null }> {
    // The same metadata the resumable path sends (uploadMeta): tags trimmed
    // to YouTube's ~500 character cap, and the paid promotion answer.
    const meta = uploadMeta(opts)
    // The bytes go out as-is. This used to be
    //   videoBytes.buffer.slice(byteOffset, byteOffset + byteLength)
    // which copies the ENTIRE video a second time purely to hand fetch a plain
    // ArrayBuffer. fetch takes a Uint8Array view directly and honours its offset
    // and length, so the copy bought nothing and cost a whole video's worth of
    // memory. On a 250MB upload that copy, stacked on the caller's own, was
    // enough to have the function OOM-killed by the platform, which surfaces as
    // a 500 with an HTML body that no try/catch in the route can intercept.
    //
    // The cast is the whole reason the copy existed. TypeScript's BodyInit does
    // not admit Uint8Array<ArrayBufferLike> even though undici sends one without
    // complaint, and slicing produced a plain ArrayBuffer that satisfied it. A
    // cast is the correct price for that: it changes a type, not a byte.
    const body = videoBytes as unknown as BodyInit

    // 1) Initiate a resumable upload session — the upload URL comes back in Location.
    // notifySubscribers, ALWAYS SAID (openUpload). YouTube defaults it to TRUE
    // on insert, and this URL never set it, so every video MVP uploaded was
    // marked to notify, including ones where the creator had chosen No.
    const initRes = await this.openUpload(meta, videoBytes.byteLength, opts.notifySubscribers === true)
    if (!initRes.ok) {
      const b = await initRes.text()
      throw new Error(`YouTube upload init failed ${initRes.status}: ${ytBodySummary(b)}`)
    }
    const uploadUrl = initRes.headers.get('location')
    if (!uploadUrl) throw new Error('YouTube upload: no resumable session URL returned.')

    // 2) PUT the bytes to the session URL.
    const putRes = await fetchWithTimeout(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'video/*', 'Content-Length': String(videoBytes.byteLength) },
      body,
      timeoutMs: Math.max(30_000, opts.uploadTimeoutMs ?? 240_000),
    })
    if (!putRes.ok) {
      const b = await putRes.text()
      throw new Error(`YouTube upload failed ${putRes.status}: ${ytBodySummary(b)}`)
    }
    // part=snippet,status, so the finished resource carries the OWNING channel.
    // Callers need it to build a Studio deep link scoped to that channel — an
    // unscoped /video/<id>/edit opens under whatever channel Studio is currently
    // on and errors out when that isn't the owner.
    const json = await putRes.json() as { id?: string; snippet?: { channelId?: string } }
    if (!json.id) throw new Error('YouTube upload: no video id in response.')
    return { id: json.id, channelId: json.snippet?.channelId || null }
  }

  /**
   * Fetch the transcript for a video via the OFFICIAL YouTube Data API
   * (captions.list + captions.download). Reliable for videos the user has
   * uploaded captions on; auto-generated captions ARE listed but YouTube
   * blocks downloading them via this endpoint for non-owners (and is even
   * inconsistent for owners). Returns plain text or null on any failure /
   * empty result so the caller falls back to the next transcript source.
   *
   * Requires the `youtube.force-ssl` scope (we already request that scope
   * at the OAuth handshake). Prefers English; falls back to any available
   * track if no English one exists.
   */
  async getTranscript(videoId: string): Promise<string | null> {
    const srt = await this.getCaptionSrt(videoId)
    if (!srt) return null
    // Strip SRT framing (index lines + "00:00:00,000 --> 00:00:00,000") and
    // HTML-style tags YouTube embeds for styling, then collapse whitespace.
    const plain = srt
      .replace(/\r/g, '')
      .split('\n\n')
      .map(block => block.split('\n').slice(2).join(' '))
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim()
    return plain || null
  }

  /**
   * Download the best English caption track for a video as RAW SRT (timestamps
   * intact). Same track-selection as getTranscript, but returns the SRT so
   * callers that need TIMINGS (e.g. Shorts Studio) can parse them. This uses the
   * official Data API (force-ssl scope), so — unlike the youtube-transcript
   * scraper — it is NOT blocked from cloud/server IPs. Returns null on any
   * failure (no tracks, ASR download refused, etc.).
   */
  async getCaptionSrt(videoId: string): Promise<string | null> {
    try {
      interface CaptionItem {
        id: string
        snippet?: { language?: string; trackKind?: string; name?: string }
      }
      const list = await this.get<{ items?: CaptionItem[] }>('/captions', {
        videoId,
        part: 'snippet',
      })
      const items = list.items ?? []
      if (items.length === 0) return null

      // Prefer en/en-US, then a user-uploaded track (trackKind 'standard'),
      // then anything left.
      const score = (it: CaptionItem) => {
        let s = 0
        const lang = (it.snippet?.language || '').toLowerCase()
        if (lang === 'en' || lang.startsWith('en-')) s += 10
        if (it.snippet?.trackKind === 'standard') s += 5   // user-uploaded
        if (it.snippet?.trackKind === 'asr') s += 1        // auto-generated
        return s
      }
      const picked = items.slice().sort((a, b) => score(b) - score(a))[0]
      if (!picked?.id) return null

      const dlRes = await fetchWithTimeout(
        `https://www.googleapis.com/youtube/v3/captions/${encodeURIComponent(picked.id)}?tfmt=srt`,
        { headers: { Authorization: `Bearer ${this.accessToken}` }, signal: AbortSignal.timeout(15_000) },
      )
      if (!dlRes.ok) return null
      const srt = await dlRes.text()
      return srt || null
    } catch {
      return null
    }
  }
}

// Refresh an expired OAuth access token
export async function refreshYouTubeToken(refreshToken: string): Promise<{
  access_token: string
  expires_in: number
}> {
  const res = await fetchWithTimeout('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      grant_type: 'refresh_token',
    }).toString(),
  })
  if (!res.ok) throw new Error('Failed to refresh YouTube token')
  return res.json()
}

// Probe a stored refresh token WITHOUT throwing, to tell a genuinely-dead
// connection (Google returned invalid_grant → the user revoked us, changed their
// password, or the token aged out) apart from a transient failure (network, a
// 5xx, quota). Only `dead: true` should ever tell a creator to reconnect — a
// transient blip must NOT nag them. Used by the proactive connection-health
// probe (lib/connection-probe) and the daily cron.
export async function classifyYouTubeRefresh(refreshToken: string): Promise<{ ok: boolean; dead: boolean; reason?: string }> {
  if (!refreshToken) return { ok: false, dead: true, reason: 'no refresh token' }
  try {
    const res = await fetchWithTimeout('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        refresh_token: refreshToken,
        client_id: process.env.GOOGLE_CLIENT_ID!,
        client_secret: process.env.GOOGLE_CLIENT_SECRET!,
        grant_type: 'refresh_token',
      }).toString(),
    })
    if (res.ok) return { ok: true, dead: false }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const body: any = await res.json().catch(() => ({}))
    const err = String(body?.error || '')
    // invalid_grant = the refresh token is permanently dead (revoked / expired /
    // password change). unauthorized_client / invalid_client = our app config,
    // not the user — treat as transient so we don't tell everyone to reconnect
    // over a server-side lapse.
    const dead = err === 'invalid_grant'
    return { ok: false, dead, reason: err || `HTTP ${res.status}` }
  } catch (e) {
    // Network/transient — never a reconnect signal.
    return { ok: false, dead: false, reason: e instanceof Error ? e.message : 'network error' }
  }
}

// Get a valid access token, refreshing if needed.
//
// Defensively decrypts the token columns (2026-06-02 rollout). Most
// callers now go through decryptIntegrationRow() upstream, but a few
// older paths still pass raw rows — this guard means they keep
// working even if they haven't been swept yet.
export async function getValidYouTubeToken(integration: Record<string, unknown>): Promise<string> {
  const { maybeDecrypt } = await import('@/lib/secrets')
  const expiry = integration.youtube_oauth_token_expiry as number | null
  const accessToken = maybeDecrypt(integration.youtube_oauth_access_token as string | null | undefined)
  const refreshToken = maybeDecrypt(integration.youtube_oauth_refresh_token as string | null | undefined)

  if (!accessToken) throw new Error('YouTube OAuth not connected')

  const owner = (integration.user_id as string | null | undefined) ?? null
  // Refresh if expired or expiring within 2 minutes
  if (expiry && Date.now() > expiry - 120_000) {
    if (!refreshToken) throw new Error('YouTube token expired and no refresh token available')
    const fresh = await refreshYouTubeToken(refreshToken)
    noteTokenOwner(fresh.access_token, owner)
    return fresh.access_token
  }

  noteTokenOwner(accessToken, owner)
  return accessToken
}

export function createYouTubeOAuthService(accessToken: string) {
  return new YouTubeOAuthService(accessToken)
}


/** The next byte YouTube wants, from a 308's Range header ("bytes=0-1234"). */
/**
 * A YouTube error as one readable line, with Google's reason code first.
 * The raw body used to be cut at 300 characters, which falls before the
 * reason, and YouTube's quota message puts a link between "exceeded your"
 * and "quota". So a used-up daily quota read as an unknown 403 that told the
 * creator to reconnect YouTube, and every quota check that looked for
 * "quotaExceeded" or "exceeded your quota" missed it.
 */
/** The useful part of a YouTube error body: Google's reason code first, then
 *  the message without its HTML. Never cut before the reason, which is what
 *  hid a used-up quota. */
export function ytBodySummary(body: string): string {
  const t = youTubeErrorText(0, body).replace(/^YouTube API error 0: /, '')
  return t.slice(0, 400)
}

export function youTubeErrorText(status: number, body: string): string {
  let reason = '', message = ''
  try {
    const j = JSON.parse(body) as { error?: { message?: string; errors?: Array<{ reason?: string }> } }
    reason = j.error?.errors?.find((e) => e.reason)?.reason || ''
    message = String(j.error?.message || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
  } catch { /* not JSON */ }
  // MVP holding back optional calls to keep room for uploads (lib/youtube-quota).
  if (/^MVP is keeping/.test(message)) return `YouTube API error ${status}: quotaExceeded (held by MVP). ${message}`
  if (/quotaExceeded|dailyLimitExceeded/i.test(reason) || /exceeded your quota/i.test(message)) {
    return `YouTube API error ${status}: quotaExceeded. MVP's daily YouTube allowance is used up. It resets at midnight Pacific time; reconnecting does not help.`
  }
  return `YouTube API error ${status}: ${reason ? `${reason}. ` : ''}${(message || body).slice(0, 300)}`
}

function rangeNext(range: string | null): number {
  const m = /bytes=\d+-(\d+)/.exec(String(range || ''))
  return m ? Number(m[1]) + 1 : 0
}

/** The snippet and status an upload is opened with (shared by uploadShort and
 *  the resumable path, so the two can never send different settings). */
/** The parts an upload sends: paidProductPlacementDetails only when the paid promotion answer is in it
 *  (YouTube requires every part in the body to be named in `part`). */
function uploadParts(meta: { paidProductPlacementDetails?: unknown }): string {
  return meta.paidProductPlacementDetails ? 'snippet,status,paidProductPlacementDetails' : 'snippet,status'
}

function uploadMeta(opts: { title: string; description?: string; tags?: string[]; privacyStatus?: 'public' | 'unlisted' | 'private'; containsSyntheticMedia?: boolean; embeddable?: boolean; paidPromotion?: boolean }) {
  const tags: string[] = []
  let tagLen = 0
  for (const t of (opts.tags || [])) {
    const v = String(t).trim().slice(0, 40)
    if (!v) continue
    tagLen += v.length + 1
    if (tagLen > 480 || tags.length >= 15) break
    tags.push(v)
  }
  return {
    snippet: {
      title: (opts.title || 'Short').slice(0, 100),
      description: fitHashtags(opts.description || '', 'youtube_short').slice(0, 4900),
      ...(tags.length ? { tags } : {}),
    },
    status: {
      privacyStatus: opts.privacyStatus || 'public',
      selfDeclaredMadeForKids: false,
      ...(typeof opts.embeddable === 'boolean' ? { embeddable: opts.embeddable } : {}),
      ...(typeof opts.containsSyntheticMedia === 'boolean' ? { containsSyntheticMedia: opts.containsSyntheticMedia } : {}),
    },
    ...(typeof opts.paidPromotion === 'boolean' ? { paidProductPlacementDetails: { hasPaidProductPlacement: opts.paidPromotion } } : {}),
  }
}
