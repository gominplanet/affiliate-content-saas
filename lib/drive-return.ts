// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHERE A GOOGLE DRIVE CONNECT COMES BACK TO (app/api/auth/google-drive and
// its callback, app/api/auth/youtube/callback). The Review Editor is Pro; a
// TRYBE MVP Plus member connects Drive from the Video Builder, so the connect
// returns to the page it started on. Only a path on MVP's own site is taken.
//
// Pure, so it is tested (scripts/test-video-review-fixes.ts).

/** The page a Drive connect returns to when none (or no safe one) was given. */
export const DRIVE_RETURN_DEFAULT = '/review-editor'

/** A same-site path ("/trybe?x=1"), or null: never "//host", "/\host", a
 *  scheme, a control character, or anything over 400 characters. Pure. */
export function safeReturnPath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const p = raw.trim()
  if (!p || p.length > 400) return null
  if (!p.startsWith('/') || p.startsWith('//') || p.startsWith('/\\')) return null
  if (/[\u0000-\u001f\u007f\\]/.test(p)) return null
  return p
}

/** The address a finished Drive connect goes to, with what happened. Pure. */
export function driveReturnUrl(appUrl: string, rt: unknown, result: { ok: true } | { ok: false; error: string }): string {
  const path = safeReturnPath(rt) ?? DRIVE_RETURN_DEFAULT
  const said = result.ok ? 'drive=connected' : `drive_error=${encodeURIComponent(result.error)}`
  return `${appUrl}${path}${path.includes('?') ? '&' : '?'}${said}`
}

/** Where the page's Connect Google Drive button goes, to come back to `here`
 *  (the page's own path and query). Pure. */
export function driveConnectHref(here: string): string {
  const back = safeReturnPath(here)
  return back ? `/api/auth/google-drive?returnTo=${encodeURIComponent(back)}` : '/api/auth/google-drive'
}
