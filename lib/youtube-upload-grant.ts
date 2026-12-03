// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// "DO YOU KNOW WHY IT'S ASKING TO RECONNECT YOUTUBE EVERY TIME TOO?" (Seb,
// 2026-12-03). Posting a Short sent the member to Google for upload access
// whenever YouTube refused the upload with a 403, whatever the 403 was for,
// and the page they came back to never showed what Google answered. So a
// refusal that upload access cannot fix, an upload grant that landed on
// another channel, or a box left unticked on Google's page all ended the same
// way: back on the page, press Post, off to Google again.
//
// Now: MVP asks Google which permissions the connection really holds before
// it uploads, and sends the member to Google only when upload is missing. It
// sends them at most once in ten minutes; a second ask in that time says what
// happened instead. And whatever Google answered is said on the page they
// come back to (YouTubeReturnNotice in the dashboard shell).

/** Lets MVP upload a video to the channel. */
export const UPLOAD_SCOPE = 'https://www.googleapis.com/auth/youtube.upload'
/** The full YouTube scope, granted by older connects; it uploads too. */
const FULL_SCOPE = 'https://www.googleapis.com/auth/youtube'

/** Can a connection holding these scopes upload? Pure. */
export function canUpload(scope: string | string[] | null | undefined): boolean {
  const list = Array.isArray(scope) ? scope : String(scope || '').split(/\s+/)
  return list.some((s) => s === UPLOAD_SCOPE || s === FULL_SCOPE)
}

export const UPLOAD_GRANT_KEY = 'mvp.yt.uploadGrant.v1'
/** One trip to Google for upload access in this long. */
export const UPLOAD_GRANT_WINDOW_MS = 10 * 60_000

/** Where a member is sent to add upload access, then brought back. */
export function uploadGrantUrl(returnTo: string): string {
  return `/api/auth/youtube?intent=upload&returnTo=${encodeURIComponent(returnTo)}`
}

/** Was the member sent to Google for upload access in the last ten minutes? Pure. */
export function grantRecentlyStarted(stamp: string | null | undefined, now = Date.now()): boolean {
  const t = Number(stamp)
  return Number.isFinite(t) && t > 0 && now - t >= 0 && now - t < UPLOAD_GRANT_WINDOW_MS
}

export const GRANT_LOOP_MESSAGE = 'You gave MVP upload access on Google a few minutes ago, and YouTube still says this connection cannot upload, so MVP did not send you to Google again. Open Connect YouTube to see which channel MVP posts to, connect that channel, then press Post again.'

/** Send the member to Google for upload access, unless they were sent in the
 *  last ten minutes: then nothing happens and the message says why. */
export function startUploadGrant(returnTo: string): { redirected: true } | { redirected: false; message: string } {
  let stamp: string | null = null
  try { stamp = window.sessionStorage.getItem(UPLOAD_GRANT_KEY) } catch { /* no storage: allow the trip */ }
  if (grantRecentlyStarted(stamp)) return { redirected: false, message: GRANT_LOOP_MESSAGE }
  try { window.sessionStorage.setItem(UPLOAD_GRANT_KEY, String(Date.now())) } catch { /* the trip still happens */ }
  window.location.href = uploadGrantUrl(returnTo)
  return { redirected: true }
}

/** Google answered with something the member can fix (another channel, an
 *  unticked box): the next press may go to Google again. The guard is for
 *  silent repeats, where Google said yes and YouTube still refused. */
export function clearUploadGrant(): void {
  try { window.sessionStorage.removeItem(UPLOAD_GRANT_KEY) } catch { /* nothing to clear */ }
}

/** The pages that say Google's answer themselves. */
export const OWN_NOTICE_PATHS = ['/connect-youtube', '/review-editor', '/onboarding']

const ERROR_WORDS: Record<string, string> = {
  access_denied: 'You closed Google’s page without allowing access, so nothing changed on your YouTube connection.',
  no_code: 'Google sent you back without an answer, so nothing changed on your YouTube connection. Try again.',
  multi_channel_is_pro: 'A second YouTube channel is part of Pro. Your connected channel was not changed.',
  same_channel: 'Google handed back the channel you already have connected, so no channel was added. To add another, choose it in Google’s list of channels.',
  va_owner_connects: 'The account owner connects YouTube. As an assistant, use Connect it by link on Connect YouTube.',
}

/** What Google answered, read from the address MVP came back to. Pure. */
export function youtubeReturnNotice(search: string): { kind: 'error' | 'ok'; text: string } | null {
  const q = new URLSearchParams(search)
  const err = q.get('youtube_error')
  if (err) return { kind: 'error', text: ERROR_WORDS[err] || err }
  if (q.get('youtube_oauth_connected') === '1') {
    const ch = (q.get('yt_ch') || '').trim()
    if (q.get('yt_up') === '1') return { kind: 'ok', text: `Upload access is on for ${ch || 'your channel'}. Press Post again.` }
    return { kind: 'ok', text: `YouTube is connected${ch ? `: ${ch}` : ''}.` }
  }
  return null
}

/** The address without the notice, so a reload does not say it twice. Pure. */
export function withoutReturnNotice(search: string): string {
  const q = new URLSearchParams(search)
  for (const k of ['youtube_error', 'youtube_oauth_connected', 'yt_ch', 'yt_up']) q.delete(k)
  const s = q.toString()
  return s ? `?${s}` : ''
}
