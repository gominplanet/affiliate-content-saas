// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// "FAILED TO FETCH", SAID IN WORDS ON EVERY SCREEN (Seb: "fix all of the
// errors"). Those three words are the browser's own for a request that got no
// answer at all. Refresh everything and Today's Hunt each learned to ask again
// and say it plainly, but some seventy other buttons still showed the words as
// they came. So the app's own requests go through one place:
//   1. A request to MVP that fails at once is sent once more on a fresh line
//      (a router or VPN drops a line that sat quiet, and the same press again
//      works). One that failed after longer may have reached MVP, so it is
//      not sent twice.
//   2. A drop that lasts is thrown in words, with the browser's own kept in
//      brackets so every screen that already tells a drop apart still does.
// Requests to other sites (storage uploads, a member's own blog) are left as
// they are. Pure but for install().

import { isDropped } from './dropped'

/** A request that failed faster than this never reached MVP. */
export const AT_ONCE_MS = 2000
/** How long before the one fresh try. */
export const FRESH_WAIT_MS = 600

const SAID = 'The connection dropped before MVP answered'

/** The words thrown for a drop that lasted. */
export function droppedInWords(own: string): string {
  return `${SAID} (${String(own || 'no answer').slice(0, 80)}). Your internet may have blinked, or the computer slept. Press it again.`
}

/** The browser's own words back out of ours, for a screen that counts tries. */
export function ownWords(message: string): string {
  const m = /^The connection dropped before MVP answered \(([^)]*)\)/.exec(String(message || ''))
  return m ? m[1] : String(message || '')
}

/** Whether a request goes to MVP itself. */
export function toMvp(input: unknown, origin: string): boolean {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : ''
  if (!url) return false
  if (url.startsWith('/') && !url.startsWith('//')) return true
  return !!origin && url.startsWith(origin + '/')
}

/** fetch for MVP's own addresses: one fresh try for a drop at once, then words. */
export function wordedFetch(send: typeof fetch, origin: string, now: () => number = Date.now, wait: (ms: number) => Promise<void> = (ms) => new Promise((ok) => setTimeout(ok, ms))): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!toMvp(input, origin)) return send(input, init)
    const started = now()
    try {
      return await send(input, init)
    } catch (e) {
      if (!(e instanceof Error) || e.name === 'AbortError' || e.name === 'TimeoutError' || init?.signal?.aborted || !isDropped(e.message)) throw e
      const resendable = init?.body == null || typeof init.body === 'string' || (typeof FormData !== 'undefined' && init.body instanceof FormData)
      if (resendable && now() - started <= AT_ONCE_MS) {
        await wait(FRESH_WAIT_MS)
        try {
          return await send(input, init)
        } catch (e2) {
          if (!(e2 instanceof Error) || !isDropped(e2.message)) throw e2
          throw new TypeError(droppedInWords(e2.message))
        }
      }
      throw new TypeError(droppedInWords(e.message))
    }
  }) as typeof fetch
}

/** Put it in place once, in the browser. */
export function installWordedFetch(): void {
  if (typeof window === 'undefined') return
  const w = window as unknown as { __mvpWordedFetch?: boolean }
  if (w.__mvpWordedFetch) return
  w.__mvpWordedFetch = true
  window.fetch = wordedFetch(window.fetch.bind(window), window.location.origin)
}
