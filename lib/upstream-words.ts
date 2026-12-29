// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A SERVER'S ERROR PAGE, IN WORDS (Seb, 2026-11-10: Refresh everything's Meta
// ads step said "<html> <head><title>502 Bad Gateway</title></head> <body>
// <center><h1>502 Bad Gateway</h1></center> <hr><center>cloudflare</center>
// </body> </html>"). A service MVP's server relies on answered with a gateway
// page instead of an answer; the page was shown as it came. Said in words
// here, and told apart from a real refusal, so a passing one is asked again
// instead of ending a run that takes hours. Pure.

import { ownWords } from './fetch-words'

/** Whether a text is a web page rather than words. */
export function looksLikeHtml(text: string): boolean {
  return /<\s*(html|head|body|title|h1|center)\b/i.test(String(text || ''))
}

/** An error's words, with a gateway's HTML page turned into one sentence. */
export function plainServerError(text: string, status?: number | null): string {
  const t = String(text || '').trim()
  if (!looksLikeHtml(t)) return t.slice(0, 600) || (status ? `The server answered ${status}.` : 'The server did not answer.')
  const title = (/<title>([\s\S]*?)<\/title>/i.exec(t)?.[1] || /<h1>([\s\S]*?)<\/h1>/i.exec(t)?.[1] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  const what = title || (status ? `error ${status}` : 'an error page')
  const via = /cloudflare/i.test(t) ? ', through Cloudflare' : /vercel/i.test(t) ? ', through Vercel' : ''
  return `A service MVP's server relies on did not answer (${what}${via}). This is usually over within a minute.`.slice(0, 600)
}

/** Trouble that passes on its own: a gateway that did not answer, a timeout,
 *  a dropped connection. Never a refusal or a mistake in what was asked. */
export function isPassingTrouble(status: number | null | undefined, text: string): boolean {
  if (status === 408 || status === 425 || status === 429 || status === 502 || status === 503 || status === 504 || (status != null && status >= 520 && status <= 524)) return true
  return /\b(502|503|504|52[0-4])\b[^.]{0,40}(gateway|unavailable|time-?out|origin)|bad gateway|gateway time-?out|service unavailable|failed to fetch|fetch failed|networkerror|network request failed|econnreset|etimedout|socket hang up|timed out|did not send a proper answer/i.test(String(text || ''))
}

/** How long to wait before each try again of a passing trouble. */
export const PASSING_WAITS_MS = [2000, 5000, 10000, 20000] as const

/** The browser's own words for a request that got no answer at all. */
const DROPPED_WORDS = /failed to fetch|networkerror|load failed|network request failed|network error/i

/** "The connection to MVP's server dropped before it answered (Failed to
 *  fetch, asked 3 times over 9 seconds; each try failed at once)": what a
 *  dropped request looked like, so "no connection at all" (at once) reads
 *  apart from "cut partway" (after some seconds). */
export function droppedSaid(why: string, tries: number[], beganAt: number, now = Date.now()): string {
  const avg = tries.length ? tries.reduce((a, b) => a + b, 0) / tries.length / 1000 : 0
  const how = !tries.length ? '' : avg < 2 ? `; ${tries.length > 1 ? 'each try' : 'it'} failed at once` : `; ${tries.length > 1 ? 'each try' : 'it'} failed after about ${Math.round(avg)} seconds`
  const asked = tries.length > 1 ? `, asked ${tries.length} times over ${Math.max(1, Math.round((now - beganAt) / 1000))} seconds` : ''
  return `The connection to MVP\u2019s server dropped before it answered (${why}${asked}${how}).`
}

/** A POST that only reads, asked again when the connection drops before any
 *  answer (Seb, 2026-12-24: Today's Hunt said only "Failed to fetch"). A
 *  drop that lasts is thrown in words (droppedSaid); a timeout says so. */
export async function postAgain(url: string, body: unknown, opts: { timeoutMs?: number; waits?: readonly number[] } = {}): Promise<Response> {
  const waits = opts.waits ?? [2000, 5000]
  const began = Date.now()
  const tries: number[] = []
  for (let n = 0; ; n++) {
    const t0 = Date.now()
    try {
      return await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), ...(opts.timeoutMs ? { signal: AbortSignal.timeout(opts.timeoutMs) } : {}) })
    } catch (e) {
      const why = ownWords(e instanceof Error ? e.message : 'no answer')
      if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw new Error(`MVP\u2019s server did not answer within ${Math.round((opts.timeoutMs || 0) / 1000)} seconds.`)
      if (!DROPPED_WORDS.test(why)) throw e
      tries.push(Date.now() - t0)
      if (n >= waits.length) throw new Error(droppedSaid(why, tries, began))
      await new Promise((res) => setTimeout(res, waits[n]))
    }
  }
}
