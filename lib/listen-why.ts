// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
/**
 * WHY A LISTEN FELL OVER, IN WORDS (Seb's Refresh everything, 2026-12-21:
 * "0 heard, 8 could not be heard" and nothing said why). The transcription
 * service's error says only "Unprocessable Entity" in its message; the real
 * reason ("could not download the file", "balance exhausted") sits in its
 * body. This reads both, and keeps every link out: a video link can be a
 * signed address, and it never lands in a row, a log or a screen.
 *
 * No imports, so the server route, the listener and the checks share it.
 */

/** Every web address in `s` replaced by its host alone. */
export function withoutLinks(s: string): string {
  return String(s || '').replace(/\bhttps?:\/\/([^\s/?#"'<>]+)[^\s"'<>]*/gi, (_m, host: string) => `(a link on ${host.toLowerCase()})`)
}

/** The words of a transcription error: its status, its message, and the
 *  reasons in its body, links taken out, at most 220 characters. */
export function listenFailWords(e: unknown): string {
  if (!e || typeof e !== 'object') return typeof e === 'string' && e.trim() ? withoutLinks(e.trim()).slice(0, 220) : 'the transcription did not finish'
  const x = e as { message?: unknown; status?: unknown; body?: unknown }
  const message = typeof x.message === 'string' ? x.message.trim() : ''
  const status = typeof x.status === 'number' && Number.isFinite(x.status) ? x.status : null
  const body = x.body && typeof x.body === 'object' ? (x.body as Record<string, unknown>) : null
  const said: string[] = []
  const add = (v: unknown) => {
    if (typeof v !== 'string') return
    const t = v.replace(/\s+/g, ' ').trim()
    if (t && !said.some((s) => s.toLowerCase() === t.toLowerCase())) said.push(t)
  }
  if (body) {
    const detail = body.detail
    if (typeof detail === 'string') add(detail)
    else if (Array.isArray(detail)) for (const d of detail.slice(0, 3)) add(d && typeof d === 'object' ? (d as { msg?: unknown }).msg : d)
    add(body.message)
    add(body.error)
  }
  // The message only when the body said nothing better than it.
  if (message && !said.some((s) => s.toLowerCase().includes(message.toLowerCase()))) said.unshift(message)
  const words = said.join(': ') || 'the transcription did not finish'
  return withoutLinks(`${status && !words.includes(String(status)) ? `${status} ` : ''}${words}`).slice(0, 220)
}

/** "a reason; another reason" from the reasons a listen pass sent back,
 *  each said once, at most two, for the Refresh everything step. */
export function listenReasonsSaid(reasons: unknown): string {
  if (!Array.isArray(reasons)) return ''
  const seen: string[] = []
  for (const r of reasons) {
    const t = typeof r === 'string' ? withoutLinks(r).replace(/\s+/g, ' ').trim().slice(0, 160).replace(/[.\s]+$/, '') : ''
    if (t && !seen.some((s) => s.toLowerCase() === t.toLowerCase())) seen.push(t)
  }
  return seen.slice(0, 2).join('; ')
}

/** Whether a listen was refused by the service's content checker (fal's 422
 *  "flagged by a content checker"). That is about the video, not a hiccup,
 *  so trying it every run only holds up the videos behind it. */
export function refusedByChecker(s: unknown): boolean {
  return typeof s === 'string' && /content checker|content[ _]policy/i.test(s)
}
