// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// YOUR OWN HOOKS THAT STOPPED PEOPLE, INTO THE SCRIPT WRITER (Seb, 2026-12-04:
// "We could do better with hook rate per video"). TRYBE shows each video's
// hook rate (GET /backend/api/creator/v2/analytics/submissions: hookRate per
// video, Seb's paste) and stops there. MVP takes the creator's videos with
// the best hook rate, reads how each one opens (its script, the same read as
// a brand's best videos), and hands those opening lines to the brand script
// writer: open the same way, in the same voice, never with the same words.
// Pure, tested (scripts/test-trybe-my-hooks.ts); the reads are
// components/labs/trybe-my-hooks-read.ts.

export interface MyHook { line: string; hookRate: number; brand: string | null }

/** At most this many hooks go to the writer. */
export const MY_HOOKS_MAX = 5

/** The videos worth reading, best hook rate first (earnings break a tie).
 *  A video with no hook rate (TikTok and AppLovin do not report one) is
 *  never a candidate. Pure. */
export function hookCandidates<T extends { id: string; hookRate: number | null; earned: number | null }>(videos: T[], n = 8): T[] {
  return videos.filter((v) => v.hookRate != null && v.hookRate > 0)
    .sort((a, b) => (b.hookRate as number) - (a.hookRate as number) || (b.earned ?? 0) - (a.earned ?? 0))
    .slice(0, n)
}

/** How a script opens: its first sentence, or its first line, when it is a
 *  real line (8 to 160 characters). Pure. */
export function openingLine(script: string | null | undefined): string | null {
  const text = String(script || '').replace(/\r/g, '').trim()
  if (!text) return null
  const firstLine = text.split('\n').map((l) => l.trim()).find((l) => l.length > 0) || ''
  const sentence = (/^(.+?[.!?])(\s|$)/.exec(firstLine)?.[1] ?? firstLine).trim()
  const line = sentence.length > 160 ? `${sentence.slice(0, 157).replace(/\s+\S*$/, '')}...` : sentence
  return line.length >= 8 ? line : null
}

/** The hooks a page sent, checked on the server: real lines with a real hook
 *  rate, at most MY_HOOKS_MAX. Pure. */
export function myHooksForPlan(raw: unknown): MyHook[] {
  if (!Array.isArray(raw)) return []
  const out: MyHook[] = []
  for (const h of raw) {
    if (!h || typeof h !== 'object') continue
    const o = h as Record<string, unknown>
    const line = typeof o.line === 'string' ? o.line.replace(/\s+/g, ' ').trim().slice(0, 200) : ''
    const rate = typeof o.hookRate === 'number' && Number.isFinite(o.hookRate) && o.hookRate > 0 && o.hookRate <= 100 ? o.hookRate : null
    if (line.length < 8 || rate == null) continue
    out.push({ line, hookRate: Math.round(rate * 10) / 10, brand: typeof o.brand === 'string' && o.brand.trim() ? o.brand.trim().slice(0, 80) : null })
    if (out.length >= MY_HOOKS_MAX) break
  }
  return out
}

/** The writer's note: open like these, never with their words. Pure. */
export function myHooksBlock(hooks: MyHook[]): string {
  return [
    `THE CREATOR'S OWN HOOKS THAT STOPPED PEOPLE (the openings of their videos with the best hook rate on TRYBE's ads, last 30 days). Their audience stops for these. Open this brand's videos in the same way and the same voice: the same kind of first line, the same length, the same energy. Never reuse their words.`,
    ...hooks.map((h, i) => `${i + 1}. "${h.line}" (${h.hookRate}% hook rate${h.brand ? `, ${h.brand}` : ''})`),
  ].join('\n')
}
