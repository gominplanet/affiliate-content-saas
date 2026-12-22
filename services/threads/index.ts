import { describeMetaError, isThreadsNotReady } from '@/lib/meta-error'
import { fetchWithTimeout } from '@/lib/fetch-timeout'
import { discloseSocialPost } from '@/lib/social-disclaimer'
const BASE = 'https://graph.threads.net/v1.0'

// A media container is not publishable the instant it's created — Meta has to
// process it (for IMAGE posts, that means downloading the image_url). Publishing
// an unfinished container fails with an opaque "The requested resource does not
// exist", because the container node isn't resolvable yet. Meta puts processing
// at ~30s on average, so we poll. The scheduled-post cron runs on a 60s budget
// and publishes its batch concurrently, so a 35s ceiling costs nothing on the
// common path (TEXT containers come back FINISHED on the first poll).
const CONTAINER_TIMEOUT_MS = 35_000

export class ThreadsService {
  constructor(private accessToken: string, private userId: string) {}

  /** Block until Threads reports the container is FINISHED (ready to publish).
   *  Throws with Meta's own reason on ERROR/EXPIRED, so a failed image download
   *  is reported as a failed image download rather than a missing resource. */
  private async waitForContainer(containerId: string): Promise<void> {
    const deadline = Date.now() + CONTAINER_TIMEOUT_MS
    let detail = 'no status returned'
    let delay = 500

    for (;;) {
      const res = await fetchWithTimeout(
        `${BASE}/${containerId}?fields=status,error_message&access_token=${encodeURIComponent(this.accessToken)}`,
      )
      if (res.ok) {
        const d = await res.json().catch(() => ({})) as { status?: string; error_message?: string }
        // PUBLISHED shouldn't happen pre-publish, but treat it as ready rather
        // than spinning until the deadline.
        if (d.status === 'FINISHED' || d.status === 'PUBLISHED') return
        if (d.status === 'ERROR' || d.status === 'EXPIRED') {
          throw new Error(`Threads container ${d.status}: ${d.error_message || 'no detail given'}`)
        }
        detail = d.status ?? detail
      } else {
        detail = `status check HTTP ${res.status}`
      }

      if (Date.now() + delay >= deadline) {
        throw new Error(
          `Threads container not ready after ${Math.round(CONTAINER_TIMEOUT_MS / 1000)}s (${detail})`,
        )
      }
      await new Promise(r => setTimeout(r, delay))
      delay = Math.min(delay * 2, 4_000)
    }
  }

  async createPost(text: string, imageUrl?: string): Promise<{ id: string; permalink?: string }> {
    const headers = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${this.accessToken}`,
    }

    // Step 1: create media container
    // DISCLOSED AT THE LAST STEP (lib/social-disclaimer): #ad #sponsored and a
    // label naming where each link goes, on every path that reaches this call.
    const containerBody: Record<string, string> = { text: discloseSocialPost(text, 'threads') }
    if (imageUrl) {
      containerBody.media_type = 'IMAGE'
      containerBody.image_url = imageUrl
    } else {
      containerBody.media_type = 'TEXT'
    }

    const containerRes = await fetchWithTimeout(`${BASE}/me/threads`, {
      method: 'POST',
      headers,
      body: JSON.stringify(containerBody),
    })
    if (!containerRes.ok) {
      const err = await containerRes.json().catch(() => ({}))
      // Name the step AND keep Meta's diagnostic fields. Rethrowing
      // `error.message` alone produced "Threads container create failed: An
      // unknown error occurred", which cannot be told apart from a dead token,
      // a rate limit or an image Threads will not take. Those are three
      // different jobs.
      throw new Error(describeMetaError('Threads', 'container create', err, containerRes.status))
    }
    const { id: creationId } = await containerRes.json() as { id: string }

    // Step 2: wait for Meta to finish processing it (see CONTAINER_TIMEOUT_MS).
    await this.waitForContainer(creationId)

    // Step 3: publish the container.
    //
    // THREADS LAGS BEHIND ITS OWN "FINISHED" (2026-12-22): a scheduled post's
    // container read FINISHED and the publish still came back code 24/4279009,
    // "The requested resource does not exist". The same container publishes a
    // few seconds later, so this asks again twice (4s, then 8s) on that code
    // only. Any other refusal is reported at once, as before.
    let publishRes: Response | null = null
    let err: unknown = null
    for (const wait of [0, 4_000, 8_000]) {
      if (wait) await new Promise(r => setTimeout(r, wait))
      publishRes = await fetchWithTimeout(`${BASE}/me/threads_publish`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ creation_id: creationId }),
      })
      if (publishRes.ok) break
      err = await publishRes.json().catch(() => ({}))
      if (!isThreadsNotReady(err)) break
    }
    if (!publishRes || !publishRes.ok) {
      throw new Error(describeMetaError('Threads', 'publish', err, publishRes?.status ?? 0))
    }
    const { id } = await publishRes.json() as { id: string }

    // Best-effort: fetch the public permalink for this post so the brand-recap
    // can link to it. Threads gives no public URL from the opaque media id
    // alone, so we ask the Graph API for it. Never fails the publish — a missing
    // permalink just means the recap omits the Threads link (prior behaviour).
    let permalink: string | undefined
    try {
      const permRes = await fetchWithTimeout(`${BASE}/${id}?fields=permalink&access_token=${encodeURIComponent(this.accessToken)}`)
      if (permRes.ok) {
        const d = await permRes.json() as { permalink?: string }
        if (d.permalink) permalink = d.permalink
      }
    } catch { /* permalink is a nice-to-have, not required */ }

    return { id, permalink }
  }
}

/** Fetch the connected Threads profile (id + username). Best-effort —
 *  used to display "Connected as @username" after OAuth. */
export async function fetchThreadsProfile(accessToken: string): Promise<{ id: string; username: string | null }> {
  const res = await fetchWithTimeout(`${BASE}/me?fields=id,username&access_token=${encodeURIComponent(accessToken)}`)
  if (!res.ok) throw new Error(`Threads profile fetch failed: ${res.status}`)
  const data = await res.json() as { id?: string; username?: string }
  return { id: data.id ?? '', username: data.username ?? null }
}

export async function exchangeCodeForToken(code: string, redirectUri: string) {
  const res = await fetchWithTimeout('https://graph.threads.net/oauth/access_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.THREADS_APP_ID!,
      client_secret: process.env.THREADS_APP_SECRET!,
      redirect_uri: redirectUri,
      code,
      grant_type: 'authorization_code',
    }),
  })
  if (!res.ok) {
    const err = await res.json()
    throw new Error(err.error_message || err.error?.message || 'Threads token exchange failed')
  }
  const { access_token, user_id } = await res.json() as { access_token: string; user_id: string }

  // Exchange for long-lived token (60-day expiry)
  const llRes = await fetchWithTimeout(
    `https://graph.threads.net/access_token?grant_type=th_exchange_token&client_secret=${process.env.THREADS_APP_SECRET}&access_token=${access_token}`,
  )
  if (!llRes.ok) return { access_token, user_id }
  const { access_token: longLivedToken } = await llRes.json() as { access_token: string }
  return { access_token: longLivedToken, user_id }
}

/**
 * Refresh a long-lived Threads token to extend it another ~60 days. The
 * long-lived token refreshes ITSELF (no separate refresh token) via the
 * th_refresh_token grant. Requirements: the token must be valid and at least
 * 24h old; refreshing a brand-new (<24h) token errors — callers should treat
 * that as a no-op and keep the current token. Returns the new token + its
 * absolute expiry (ms epoch). Used by the daily token-refresh cron so creators
 * never have to reconnect Threads.
 */
export async function refreshThreadsToken(currentToken: string): Promise<{ accessToken: string; expiresAt: number }> {
  const res = await fetchWithTimeout(
    `https://graph.threads.net/refresh_access_token?grant_type=th_refresh_token&access_token=${encodeURIComponent(currentToken)}`,
  )
  const data = await res.json().catch(() => ({})) as { access_token?: string; expires_in?: number }
  if (!res.ok || !data.access_token) {
    // Keep Meta's code. A refresh that fails because the token is under 24h old
    // is harmless and routine; one that fails because the token was revoked
    // means this creator's Threads is dead and nobody has told them. Those two
    // used to throw the same sentence, so the cron could not tell them apart
    // and treated both as noise.
    throw new Error(describeMetaError('Threads', 'token refresh', data, res.status))
  }
  return {
    accessToken: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 60 * 24 * 60 * 60) * 1000,
  }
}
