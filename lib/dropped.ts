// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// NO ANSWER AT ALL (Seb, 2026-12-10: the Video Builder said "Failed to fetch"
// on two uploads and on Write the scripts, then worked when pressed again).
// The browser's own words for a request that never came back: the connection
// dropped on the way (the internet blinking, a laptop waking up). Not an answer
// from MVP, so it is said plainly with what to do. Pure, so it is tested
// (scripts/test-dropped.ts).

/** The browser's words for a request with no answer: Chrome, Safari, Firefox. */
export function isDropped(message: string | null | undefined): boolean {
  return /failed to fetch|load failed|networkerror|network error|network request failed|the network connection was lost/i.test(String(message || ''))
}

export const DROPPED_WORDS = 'No answer came back from MVP: the connection dropped on the way (your internet blinked, or the computer slept). Nothing is wrong with what you added. Try it again.'

/** Whether the set was saved after the press: MVP finished the work even
 *  though its answer never reached the browser. Pure. */
export function savedAfter(updatedAt: string | null | undefined, since: string | null | undefined): boolean {
  const a = Date.parse(String(updatedAt || '')), b = Date.parse(String(since || ''))
  return Number.isFinite(a) && (!Number.isFinite(b) || a > b)
}

/** AFTER NO ANSWER: MVP keeps working when the browser loses the line, and
 *  saves what it made on the set. So the set is read again every few
 *  seconds, for up to three minutes, until it was saved after the press;
 *  null when it never was. Never throws. */
export async function savedSince<P extends { updatedAt?: string }>(o: { brandId: string; product: string; since: string | null | undefined; tries?: number; waitMs?: number }): Promise<P | null> {
  for (let i = 0; i < (o.tries ?? 30); i++) {
    await new Promise((ok) => setTimeout(ok, o.waitMs ?? 6000))
    try {
      const r = await fetch('/api/labs/trybe-studio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20_000), body: JSON.stringify({ action: 'project', brandId: o.brandId, product: o.product }) })
      const j = await r.json().catch(() => ({})) as { project?: P }
      if (r.ok && j.project && savedAfter(j.project.updatedAt, o.since)) return j.project
    } catch { /* still no line: the next try */ }
  }
  return null
}

// ── A LINE GONE STALE WHILE QUIET (Seb, 2026-12-10: four "Failed to fetch"
// in a row, each the first request after the page had sat talking to no one:
// an upload going to storage, a voice being recorded, scripts being read; the
// same press again worked). A router or VPN drops a connection that has been
// quiet for a while without telling the browser, and Chrome does not send a
// POST again by itself, so the request never reaches MVP. Failed that fast,
// it is sent once more on a fresh line. Failed after longer, MVP may have it,
// so it is not sent again (the caller looks for what MVP saved).
export const STALE_MS = 10_000

/** fetch, sent once more when it failed with no answer within STALE_MS. */
export async function fetchFresh(input: string, init: RequestInit = {}, now: () => number = Date.now, send: typeof fetch = fetch): Promise<Response> {
  const started = now()
  try {
    return await send(input, init)
  } catch (e) {
    if (!(e instanceof Error) || !isDropped(e.message) || now() - started > STALE_MS || init.signal?.aborted) throw e
    return await send(input, init)
  }
}
