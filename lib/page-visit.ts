// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// SIGNED OUT, ASKED BY CODE (2026-12-24). middleware.ts sent every signed-out
// request that is not public to /login, the app's own data calls included.
// fetch follows that redirect and gets the login page's HTML with a 200, so a
// screen read `{}` as an empty answer ("no brands", "nothing yet") and SCOUT
// took its uploads as saved. A failure looked like success. Now a call made
// by code is answered 401 in words, and only a page the browser opens is
// still sent to the sign-in page. No imports: middleware and its check share it.

/** What a signed-out call made by code is told. */
export const SIGNED_OUT_WORDS = 'You are signed out of MVP. Sign in again, then try once more.'

/** Whether a request is the browser opening a page (a link, the address bar,
 *  a form), not a call made by code. Browsers mark a page visit with
 *  Sec-Fetch-Mode: navigate; an older browser without it is a GET asking for
 *  HTML. fetch() asks for anything (*\/*) and is never a navigation. */
export function isPageVisit(method: string, headers: { get(name: string): string | null }): boolean {
  const mode = (headers.get('sec-fetch-mode') || '').toLowerCase()
  if (mode) return mode === 'navigate'
  return method.toUpperCase() === 'GET' && /text\/html/i.test(headers.get('accept') || '')
}

/** A signed-out request to MVP's API that is answered 401 instead of being
 *  sent to /login: any /api path a page visit did not open. */
export function signedOutApiCall(pathname: string, method: string, headers: { get(name: string): string | null }): boolean {
  return pathname.startsWith('/api/') && !isPageVisit(method, headers)
}
