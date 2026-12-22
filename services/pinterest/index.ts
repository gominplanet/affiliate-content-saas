import { fetchWithTimeout } from '@/lib/fetch-timeout'
import { discloseSocialPost } from '@/lib/social-disclaimer'
// Pinterest API host. Trial-access apps may NOT create pins against
// production (api.pinterest.com) — Pinterest requires the Sandbox host
// for that until Standard access is granted. Flip this via env to
// record the approval demo against sandbox, then remove it (back to
// production) once Standard access is approved. Both the API calls and
// the OAuth token exchange below use BASE, so one switch moves the
// whole flow consistently.
//   Production (default): https://api.pinterest.com/v5
//   Sandbox (for demo):   set PINTEREST_API_BASE=https://api-sandbox.pinterest.com/v5
const BASE = (process.env.PINTEREST_API_BASE || 'https://api.pinterest.com/v5').replace(/\/+$/, '')


/** PINTEREST'S REFUSAL, NAMED AS PINTEREST'S, WITH ITS STATUS (2026-12-22).
 *  Pinterest's own text for a fault on its servers is "Something went wrong on
 *  our end. Sorry about that.", which a member read as MVP apologising, and
 *  without the status code the scheduler could not tell it was a passing
 *  Pinterest fault, so it never tried again. The status keeps it retried
 *  (process-scheduled TRANSIENT_RE) and Pinterest's words stay at the end. */
export function pinterestError(step: string, status: number, body: unknown): Error {
  const m = (body as { message?: unknown } | null)?.message
  const said = typeof m === 'string' ? m.trim() : ''
  if (status >= 500) {
    return new Error(`Pinterest had a problem on its side (HTTP ${status}) at the ${step} step, so nothing was posted. Nothing is wrong with your connection. Try again in a little while.${said ? ` Pinterest said: "${said}"` : ''}`)
  }
  return new Error(`Pinterest refused the ${step} (HTTP ${status})${said ? `: ${said}` : ''}`)
}

export class PinterestService {
  constructor(private accessToken: string) {}

  /** EVERY BOARD, page by page (Pinterest gives 100 a page and a bookmark for
   *  the next). One page only left a creator with more than 100 boards unable
   *  to find a category board on page two, and the create that followed failed
   *  because the board exists (overnight audit, 2026-12-20). At most 10 pages. */
  async getBoards(): Promise<{ id: string; name: string }[]> {
    const all: { id: string; name: string }[] = []
    let bookmark: string | null = null
    for (let page = 0; page < 10; page++) {
      const q: string = bookmark ? `&bookmark=${encodeURIComponent(bookmark)}` : ''
      const res = await fetchWithTimeout(`${BASE}/boards?page_size=100${q}`, {
        headers: { Authorization: `Bearer ${this.accessToken}` },
      })
      if (!res.ok) throw new Error(`Pinterest boards error: ${res.status}`)
      const data = await res.json() as { items?: { id: string; name: string }[]; bookmark?: string | null }
      all.push(...(data.items ?? []))
      bookmark = data.bookmark || null
      if (!bookmark || !(data.items ?? []).length) break
    }
    return all
  }

  /** Find a board by name (case-insensitive) or create it. Used so each
   *  blog-post category gets its own board automatically. */
  async findOrCreateBoard(name: string): Promise<{ id: string; name: string }> {
    const wanted = name.trim()
    const boards = await this.getBoards()
    const match = boards.find(b => b.name.trim().toLowerCase() === wanted.toLowerCase())
    if (match) return match
    const res = await fetch(`${BASE}/boards`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: wanted, privacy: 'PUBLIC' }),
      signal: AbortSignal.timeout(30_000),
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw pinterestError('board create', res.status, err)
    }
    return res.json() as Promise<{ id: string; name: string }>
  }

  async createPin(opts: {
    boardId: string
    title: string
    description: string
    imageUrl: string
    link: string
  }): Promise<{ id: string }> {
    const res = await fetch(`${BASE}/pins`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        board_id: opts.boardId,
        title: opts.title,
        description: discloseSocialPost(opts.description, 'pinterest'),
        link: opts.link,
        media_source: {
          source_type: 'image_url',
          url: opts.imageUrl,
        },
      }),
      signal: AbortSignal.timeout(45_000),
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw pinterestError('pin', res.status, err)
    }
    return res.json() as Promise<{ id: string }>
  }
  // Pinterest rejects a real pin on a board that was created while the app was
  // in Trial/Sandbox access ("Cannot add non-sandbox pins on sandbox boards").
  // Those boards stay sandbox forever, so even a Standard-approved app fails on
  // them. MVP froze the first board at connect time, which for anyone who
  // connected during trial is a permanent sandbox board.
  static isSandboxBoardError(msg: string): boolean {
    return /non-?sandbox pins on sandbox boards|sandbox board/i.test(String(msg || ''))
  }

  // A dedicated recovery board. Created fresh (so it's a real, non-sandbox board
  // on a Standard app) and reused by name thereafter, so we never spam boards.
  static RECOVERY_BOARD = 'MVP Picks'

  /** createPin, but if the target board is a stale sandbox board, retry once on a
   *  freshly-created real board. Returns the board id actually used so the caller
   *  can persist it and skip the failing board next time. */
  async createPinResilient(opts: { boardId: string; title: string; description: string; imageUrl: string; link: string }): Promise<{ id: string; boardId: string; recovered: boolean }> {
    try {
      const r = await this.createPin(opts)
      return { id: r.id, boardId: opts.boardId, recovered: false }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (!PinterestService.isSandboxBoardError(msg)) throw e
      const board = await this.findOrCreateBoard(PinterestService.RECOVERY_BOARD)
      const r = await this.createPin({ ...opts, boardId: board.id })
      return { id: r.id, boardId: board.id, recovered: true }
    }
  }

  /** Base64 variant of createPinResilient. */
  async createPinWithBase64Resilient(opts: { boardId: string; title: string; description: string; imageBase64: string; mediaType: string; link: string }): Promise<{ id: string; boardId: string; recovered: boolean }> {
    try {
      const r = await this.createPinWithBase64(opts)
      return { id: r.id, boardId: opts.boardId, recovered: false }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (!PinterestService.isSandboxBoardError(msg)) throw e
      const board = await this.findOrCreateBoard(PinterestService.RECOVERY_BOARD)
      const r = await this.createPinWithBase64({ ...opts, boardId: board.id })
      return { id: r.id, boardId: board.id, recovered: true }
    }
  }

  async createPinWithBase64(opts: {
    boardId: string
    title: string
    description: string
    imageBase64: string
    mediaType: string
    link: string
  }): Promise<{ id: string }> {
    const res = await fetch(`${BASE}/pins`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        board_id: opts.boardId,
        title: opts.title,
        description: discloseSocialPost(opts.description, 'pinterest'),
        link: opts.link,
        media_source: {
          source_type: 'image_base64',
          data: opts.imageBase64,
          content_type: opts.mediaType,
        },
      }),
      signal: AbortSignal.timeout(50_000),
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw pinterestError('pin', res.status, err)
    }
    return res.json() as Promise<{ id: string }>
  }

  /**
   * Create a VIDEO pin. Pinterest's v5 video flow is 4 steps:
   *   1. Register media (POST /media, media_type=video) → media_id + S3 upload form.
   *   2. Upload the bytes to the returned bucket (multipart form, fields + file).
   *   3. Poll GET /media/{id} until status='succeeded' (processing takes seconds).
   *   4. Create the pin with media_source.source_type='video_id' + a cover image
   *      (Pinterest requires a cover for video pins).
   */
  async createVideoPin(opts: {
    boardId: string
    title: string
    description: string
    /** Optional destination. Pinterest allows a pin with no link — a creator
     *  without a blog (e.g. a Clip Factory user) still gets a valid video pin. */
    link?: string
    videoBytes: Uint8Array
    contentType?: string
    coverImageUrl: string
  }): Promise<{ id: string }> {
    const mediaId = await this.startVideoMedia(opts.videoBytes, opts.contentType)
    // Pinterest's async video ingest routinely takes 1-3 min.
    let status = 'registered'
    for (let i = 0; i < 60 && status !== 'succeeded'; i++) {
      await new Promise(r => setTimeout(r, 2500))
      status = await this.videoMediaStatus(mediaId, status)
      if (status === 'failed') throw new Error('Pinterest could not process the video.')
    }
    if (status !== 'succeeded') throw new Error('Pinterest is still processing the video — try again shortly.')
    return this.pinFromVideoMedia({ ...opts, mediaId })
  }

  /** Steps 1 and 2 of a video pin: register the upload and send the bytes.
   *  Answers Pinterest's media id, which it then processes on its own. */
  async startVideoMedia(videoBytes: Uint8Array, contentType?: string): Promise<string> {
    const auth = { Authorization: `Bearer ${this.accessToken}` }
    const reg = await fetch(`${BASE}/media`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ media_type: 'video' }),
      signal: AbortSignal.timeout(30_000),
    })
    if (!reg.ok) {
      const err = await reg.json().catch(() => ({}))
      throw pinterestError('video upload', reg.status, err)
    }
    const media = await reg.json() as { media_id: string; upload_url: string; upload_parameters: Record<string, string> }
    // The (S3) bucket takes the fields first, the file LAST.
    const form = new FormData()
    for (const [k, v] of Object.entries(media.upload_parameters || {})) form.append(k, String(v))
    form.append('file', new Blob([videoBytes as unknown as BlobPart], { type: contentType || 'video/mp4' }))
    const up = await fetch(media.upload_url, { method: 'POST', body: form, signal: AbortSignal.timeout(120_000) })
    if (!up.ok && up.status !== 204) {
      throw new Error(`Pinterest media upload failed: ${up.status}`)
    }
    return String(media.media_id)
  }

  /** Where Pinterest is with an uploaded video: registered, processing,
   *  succeeded or failed. A read that fails answers `fallback`. */
  async videoMediaStatus(mediaId: string, fallback = 'processing'): Promise<string> {
    try {
      const st = await fetchWithTimeout(`${BASE}/media/${encodeURIComponent(mediaId)}`, { headers: { Authorization: `Bearer ${this.accessToken}` } })
      if (!st.ok) return fallback
      const j = await st.json() as { status?: string }
      return j.status || fallback
    } catch { return fallback }
  }

  /** Step 4: the pin, from a processed video and a cover image. */
  async pinFromVideoMedia(opts: { boardId: string; title: string; description: string; link?: string; mediaId: string; coverImageUrl: string }): Promise<{ id: string }> {
    const res = await fetch(`${BASE}/pins`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        board_id: opts.boardId,
        title: opts.title,
        description: discloseSocialPost(opts.description, 'pinterest'),
        // Only send a link when we actually have one — Pinterest rejects an
        // empty string but is happy with the field omitted.
        ...(opts.link ? { link: opts.link } : {}),
        media_source: {
          source_type: 'video_id',
          media_id: opts.mediaId,
          cover_image_url: opts.coverImageUrl,
        },
      }),
      signal: AbortSignal.timeout(45_000),
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw pinterestError('video pin', res.status, err)
    }
    return res.json() as Promise<{ id: string }>
  }
}

export async function exchangeCodeForToken(code: string, redirectUri: string) {
  const appId = process.env.PINTEREST_APP_ID!
  const appSecret = process.env.PINTEREST_APP_SECRET!
  const credentials = Buffer.from(`${appId}:${appSecret}`).toString('base64')

  const res = await fetchWithTimeout(`${BASE}/oauth/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
    }),
  })
  if (!res.ok) {
    // Surface the real reason — body may be JSON or text (sandbox can
    // return non-JSON). Include status + host so a sandbox/prod mismatch
    // is obvious instead of a generic "callback_failed".
    const raw = await res.text().catch(() => '')
    let detail = raw
    try { const j = JSON.parse(raw); detail = j.message || j.error_description || j.error || raw } catch { /* keep raw */ }
    const host = BASE.replace(/^https?:\/\//, '').split('/')[0]
    throw new Error(`Token exchange ${res.status} @ ${host}: ${String(detail).slice(0, 200)}`)
  }
  return res.json() as Promise<{ access_token: string; refresh_token: string; expires_in: number }>
}

/**
 * Refresh a Pinterest access token using the stored refresh token. Pinterest
 * access tokens are short-lived (~30 days) while the refresh token lasts ~1
 * year, so the daily token-refresh cron calls this to keep the access token
 * alive without the creator ever reconnecting. Pinterest's refresh token is
 * NOT rotated on refresh (continuous refresh), so the caller keeps the same
 * refresh_token unless one is returned. Returns the new access token + expiry.
 */
export async function refreshPinterestToken(refreshToken: string): Promise<{ access_token: string; refresh_token?: string; expires_in: number }> {
  const appId = process.env.PINTEREST_APP_ID!
  const appSecret = process.env.PINTEREST_APP_SECRET!
  const credentials = Buffer.from(`${appId}:${appSecret}`).toString('base64')

  const res = await fetchWithTimeout(`${BASE}/oauth/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    }),
  })
  if (!res.ok) {
    const raw = await res.text().catch(() => '')
    let detail = raw
    try { const j = JSON.parse(raw); detail = j.message || j.error_description || j.error || raw } catch { /* keep raw */ }
    throw new Error(`Pinterest token refresh ${res.status}: ${String(detail).slice(0, 200)}`)
  }
  return res.json() as Promise<{ access_token: string; refresh_token?: string; expires_in: number }>
}
