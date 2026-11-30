// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ONE TRANSCRIPT PER RECORDING (Seb, 2026-11-30: "Is there a way we can save
// money here with the AI?"). A Video Builder recording with every hook, body
// and CTA is written down once to split it (app/api/labs/trybe-studio
// split_voice / split_video). Each part the video server cuts from it is cut
// at exactly the times found, so the part's own words are the recording's
// words in that stretch, moved to start at 0. They ride with the clip, and
// the clip's edit uses them instead of writing the clip down again (about
// 10 cents a clip as MVP books it). A clip from anywhere else is written down
// as before. Pure, so it is tested (scripts/test-video-builder-savings.ts).

import type { HeardWord } from '@/lib/voice-split'
export type { HeardWord }

/** The most words a clip carries; past this it is written down as before. */
export const HEARD_MAX = 2500

/** The words inside [start, end] of a recording, moved to the clip's clock. Pure. */
export function wordsWithin(words: HeardWord[], start: number, end: number): HeardWord[] {
  const r = (n: number) => Math.round(n * 1000) / 1000
  return words
    .filter((w) => w.end > start + 0.02 && w.start < end - 0.02)
    .map((w) => ({ start: r(Math.max(0, w.start - start)), end: r(Math.max(0, Math.min(end, w.end) - start)), text: String(w.text) }))
    .filter((w) => w.end > w.start && w.text.trim())
}

/** Words a clip arrived with, checked: in order, on the clip's clock, short
 *  enough. Null when there are none or they cannot be trusted, so the clip
 *  is written down as before. Pure. */
export function readHeard(raw: unknown, clipSeconds?: number | null): HeardWord[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > HEARD_MAX) return null
  const out: HeardWord[] = []
  let last = -1
  for (const w of raw) {
    if (!w || typeof w !== 'object') return null
    const s = Number((w as { start?: unknown }).start), e = Number((w as { end?: unknown }).end)
    const t = String((w as { text?: unknown }).text ?? '').slice(0, 80)
    if (!Number.isFinite(s) || !Number.isFinite(e) || s < 0 || e < s || s + 0.001 < last || !t.trim()) return null
    if (clipSeconds != null && Number.isFinite(clipSeconds) && e > clipSeconds + 1) return null
    out.push({ start: s, end: e, text: t })
    last = s
  }
  return out
}
