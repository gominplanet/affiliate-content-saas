/**
 * Twitter / X service module.
 *
 * Uses OAuth 2.0 with PKCE (required by X for confidential clients).
 *
 * Scopes we request:
 *   - tweet.read       — read user info
 *   - tweet.write      — post tweets on the user's behalf
 *   - media.write      — upload the image that goes WITH the tweet
 *   - users.read       — fetch the connected user's @handle / display name
 *   - offline.access   — receive a refresh_token for long-lived sessions
 */
import { fetchWithTimeout, UPLOAD_TIMEOUT_MS } from '@/lib/fetch-timeout'
import { discloseSocialPost } from '@/lib/social-disclaimer'
// Re-exported so existing importers of services/twitter keep working, and so
// the browser-safe copy stays the only definition.
export { MEDIA_SCOPE, mediaCapability, type MediaCapability } from '@/lib/x-scopes'
import { MEDIA_SCOPE } from '@/lib/x-scopes'

const TWITTER_API = 'https://api.twitter.com'
/** Media upload lives on the x.com host. api.twitter.com still answers for the
 *  rest of v2, so the two are kept apart rather than swapped wholesale. */
const X_API = 'https://api.x.com'

/**
 * A SCOPE IS FIXED AT AUTHORIZATION. Adding media.write here changes nothing
 * for anyone already connected: refreshing a token re-issues the same grant, so
 * every existing creator keeps a token that cannot upload until they reconnect.
 * lib/x-media is built around that fact rather than assuming it away.
 */
export const TWITTER_SCOPES = ['tweet.read', 'tweet.write', MEDIA_SCOPE, 'users.read', 'offline.access']

/** Build the auth header for Twitter's token endpoint (Basic client_id:client_secret). */
function basicAuth(): string {
  const id = process.env.TWITTER_CLIENT_ID!
  const secret = process.env.TWITTER_CLIENT_SECRET!
  return 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64')
}

export type TwitterTokenResponse = {
  token_type: 'bearer'
  expires_in: number
  access_token: string
  scope: string
  refresh_token?: string
}

/** Exchange an authorization code + PKCE verifier for an access token. */
export async function exchangeCodeForToken(
  code: string,
  codeVerifier: string,
  redirectUri: string,
): Promise<TwitterTokenResponse> {
  const params = new URLSearchParams({
    code,
    grant_type: 'authorization_code',
    client_id: process.env.TWITTER_CLIENT_ID!,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
  })

  const res = await fetchWithTimeout(`${TWITTER_API}/2/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: basicAuth(),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params.toString(),
  })

  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Twitter token exchange failed (${res.status}): ${text.slice(0, 300)}`)
  }

  return res.json() as Promise<TwitterTokenResponse>
}

/** Refresh an expired access token. */
export async function refreshAccessToken(refreshToken: string): Promise<TwitterTokenResponse> {
  const params = new URLSearchParams({
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
    client_id: process.env.TWITTER_CLIENT_ID!,
  })

  const res = await fetchWithTimeout(`${TWITTER_API}/2/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: basicAuth(),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params.toString(),
  })

  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Twitter token refresh failed (${res.status}): ${text.slice(0, 300)}`)
  }

  return res.json() as Promise<TwitterTokenResponse>
}

export type TwitterUserProfile = {
  id: string
  name: string
  username: string
}

/** Fetch the authenticated user's basic profile (@handle, display name, ID). */
export async function getProfile(accessToken: string): Promise<TwitterUserProfile> {
  const res = await fetchWithTimeout(`${TWITTER_API}/2/users/me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Twitter /users/me failed (${res.status}): ${text.slice(0, 200)}`)
  }
  const json = await res.json() as { data: TwitterUserProfile }
  return json.data
}

/**
 * Upload one image and return its media id.
 *
 * Single-request multipart, which X supports for stills; the INIT/APPEND/
 * FINALIZE dance is only needed for video and for files past 5 MB, and
 * lib/x-media refuses those before we get here.
 *
 * Content-Type is deliberately NOT set: fetch derives it from the FormData and
 * appends the multipart boundary, and a hand-written header loses the boundary
 * and makes X reject a body it cannot split.
 */
export async function uploadMedia(
  accessToken: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<string> {
  const form = new FormData()
  form.append('media', new Blob([bytes as unknown as BlobPart], { type: contentType }), 'image')
  form.append('media_category', 'tweet_image')

  const res = await fetchWithTimeout(`${X_API}/2/media/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: form,
    timeoutMs: UPLOAD_TIMEOUT_MS,
  })
  if (!res.ok) {
    const errText = await res.text()
    // The status is kept IN the message on purpose: lib/x-media reads it to tell
    // "this token has no media.write" apart from "this file is wrong", and those
    // two get different sentences on screen.
    throw new Error(`X media upload failed (${res.status}): ${errText.slice(0, 300)}`)
  }
  const json = await res.json() as { data?: { id?: string; media_key?: string } }
  const id = json?.data?.id
  if (!id) throw new Error('X accepted the image but returned no media id.')
  return id
}

/**
 * Create a single tweet on the authenticated user's behalf.
 *
 * `mediaIds` are ids from uploadMedia. Omitted or empty, the payload is exactly
 * what it was before media existed, so a text-only post is byte-identical to
 * the call this function has always made.
 */
export async function createTweet(
  accessToken: string,
  text: string,
  mediaIds?: string[],
): Promise<{ id: string; text: string }> {
  // DISCLOSED AT THE LAST STEP (lib/social-disclaimer): #ad #sponsored and a
  // label naming where each link goes, on every path that reaches this call.
  const payload: { text: string; media?: { media_ids: string[] } } = { text: discloseSocialPost(text, 'twitter') }
  if (mediaIds && mediaIds.length) payload.media = { media_ids: mediaIds }

  const res = await fetchWithTimeout(`${TWITTER_API}/2/tweets`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const errText = await res.text()
    // X's free API tier has a very low post cap (a handful/day, ~500/month).
    // Once it's hit, every tweet 429s until the window resets. Surface that as
    // a clear, user-facing message (with the reset time when X gives us one),
    // tagged RATE_LIMIT: so the route can return a proper 429. Everything else
    // keeps the raw diagnostic.
    if (res.status === 429) {
      const resetHdr =
        res.headers.get('x-user-limit-24hour-reset') ||
        res.headers.get('x-app-limit-24hour-reset') ||
        res.headers.get('x-rate-limit-reset')
      const resetSec = resetHdr ? parseInt(resetHdr, 10) : NaN
      let when = 'later'
      if (!isNaN(resetSec) && resetSec > 0) {
        const mins = Math.max(1, Math.round((resetSec * 1000 - Date.now()) / 60_000))
        when = mins >= 90 ? `in about ${Math.round(mins / 60)} hour${Math.round(mins / 60) === 1 ? '' : 's'}` : `in about ${mins} min`
      }
      throw new Error(`RATE_LIMIT: X's daily post limit is reached, so X won't accept more posts right now. Try again ${when}.`)
    }
    throw new Error(`Twitter tweet failed (${res.status}): ${errText.slice(0, 300)}`)
  }
  const json = await res.json() as { data: { id: string; text: string } }
  return json.data
}

// ─── PKCE helpers ──────────────────────────────────────────────────────────

/** Generate a cryptographically random URL-safe code_verifier (length 43-128). */
export function generateCodeVerifier(length = 64): string {
  // Use Web Crypto when available (edge runtime), fall back to Node crypto.
  const bytes = new Uint8Array(length)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes)
  } else {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const nodeCrypto = require('crypto') as typeof import('crypto')
    nodeCrypto.randomFillSync(bytes)
  }
  return base64UrlFromBytes(bytes).slice(0, length)
}

/** Hash a code_verifier into a base64url-encoded SHA-256 code_challenge. */
export async function codeChallengeFromVerifier(verifier: string): Promise<string> {
  // Browser/edge: SubtleCrypto
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(verifier)
    const hash = await crypto.subtle.digest('SHA-256', data)
    return base64UrlFromBytes(new Uint8Array(hash))
  }
  // Node fallback
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeCrypto = require('crypto') as typeof import('crypto')
  const hash = nodeCrypto.createHash('sha256').update(verifier).digest()
  return base64UrlFromBytes(new Uint8Array(hash))
}

function base64UrlFromBytes(bytes: Uint8Array): string {
  // btoa on a binary string in browser; Buffer in Node.
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  const b64 = typeof btoa === 'function'
    ? btoa(bin)
    : Buffer.from(bytes).toString('base64')
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
