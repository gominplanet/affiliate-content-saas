// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// SHORT OR NOT, AFTER A CHANNEL SYNC (app/api/youtube/sync). A fresh answer
// (lib/shorts-detect: YouTube's API with the owner's connection, else the
// public page) wins. "Could not tell" keeps what MVP knew before, and a
// video never judged stays unknown, never "not a Short". The old sync wrote
// false for anything youtube.com would not answer from MVP's server, over a
// true it had, so new Shorts never reached Clip Factory (Seb, 2026-12-03).

/** A Short is at most this long (lib/shorts-detect SHORT_MAX_SECONDS; kept
 *  here so Clip Factory's bundle does not pull the server detector in). */
export const SHORT_MAX = 180

/** Each video's Short flag to save, and how many were Shorts or unknown. A
 *  video longer than three minutes is never a Short, whatever else said. Pure. */
export function shortsAfterSync(
  ids: string[],
  detected: Map<string, boolean | null>,
  previous: Map<string, boolean | null>,
  seconds: Map<string, number> = new Map(),
): { vertical: Map<string, boolean | null>; shorts: number; unknown: number } {
  const vertical = new Map<string, boolean | null>()
  let shorts = 0, unknown = 0
  for (const id of ids) {
    const now = detected.get(id)
    const long = (seconds.get(id) ?? 0) > SHORT_MAX
    const v = long ? false : now === true || now === false ? now : (previous.get(id) ?? null)
    vertical.set(id, v)
    if (v === true) shorts++
    if (v === null) unknown++
  }
  return { vertical, shorts, unknown }
}

/** What Clip Factory says after asking YouTube for new uploads: what came
 *  in, what could not be judged, or that it could not look at all. Pure. */
export function shortsCheckNote(
  s: { error?: string; newCount?: number; shortsUnknown?: number } | null,
  at: Date,
): { ok: boolean; text: string } {
  const when = at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  if (!s) return { ok: false, text: `MVP could not reach YouTube at ${when}, so these are the Shorts it had before. New ones may be missing.` }
  if (s.error) return { ok: false, text: `MVP could not check YouTube for new Shorts: ${s.error.trim().replace(/\.?$/, '.')} These are the Shorts it had before.` }
  const n = Number(s.newCount || 0), u = Number(s.shortsUnknown || 0)
  const base = `Checked YouTube at ${when}: ${n ? `${n} new upload${n === 1 ? '' : 's'}` : 'no new uploads'}.`
  if (!u) return { ok: true, text: base }
  return { ok: false, text: `${base} MVP could not tell whether ${u} of your latest videos ${u === 1 ? 'is a Short' : 'are Shorts'}, so ${u === 1 ? 'it is' : 'they are'} not listed.` }
}
