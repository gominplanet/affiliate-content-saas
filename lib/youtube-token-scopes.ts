// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Which permissions a YouTube connection really holds, asked of Google
// before an upload (lib/youtube-upload-grant). Server only. The token goes
// only to Google's own token endpoint and is never logged.

import { fetchWithTimeout } from '@/lib/fetch-timeout'

/** The scopes Google says this access token holds, or null when Google did
 *  not answer (then the caller decides from the upload's own result). */
export async function grantedScopes(accessToken: string): Promise<string[] | null> {
  try {
    // The same call lib/gsc makes for Search Console.
    const res = await fetchWithTimeout(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`, { timeoutMs: 8_000 })
    if (!res.ok) return null
    const j = await res.json() as { scope?: string }
    return typeof j.scope === 'string' ? j.scope.split(/\s+/).filter(Boolean) : null
  } catch {
    return null
  }
}
