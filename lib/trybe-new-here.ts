// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// NEW HERE? (Seb, 2026-12-22, option B of the TRYBE page top: "I like B..
// go."). The tour and where to join TRYBE sit in one small row under the menu
// for a member's first days on TRYBE in this browser, then the row hides
// itself, or sooner with its X. Days, not page loads: one day of moving
// between TRYBE's pages is one visit. Pure, no imports.

/** Where the row remembers what it has seen (this browser only). */
export const NEW_HERE_KEY = 'mvp-trybe-new-here'
/** How many days the row shows before it hides itself. */
export const NEW_HERE_DAYS = 5

export interface NewHereState { days: string[]; closed: boolean }

/** What was stored, or a fresh start when nothing (or nonsense) was. */
export function parseNewHere(raw: string | null | undefined): NewHereState {
  if (!raw) return { days: [], closed: false }
  try {
    const v = JSON.parse(raw) as { days?: unknown; closed?: unknown }
    const days = Array.isArray(v?.days) ? v.days.filter((d): d is string => typeof d === 'string').slice(-(NEW_HERE_DAYS + 1)) : []
    return { days, closed: v?.closed === true }
  } catch {
    return { days: [], closed: false }
  }
}

/** Today counted once, keeping no more days than it needs. */
export function visitNewHere(s: NewHereState, today: string): NewHereState {
  if (s.days.includes(today)) return s
  return { days: [...s.days, today].slice(-(NEW_HERE_DAYS + 1)), closed: s.closed }
}

/** Shown until the member hides it or has seen it on NEW_HERE_DAYS days. */
export function newHereShows(s: NewHereState): boolean {
  return !s.closed && s.days.length <= NEW_HERE_DAYS
}

/** The day in the member's own time, as YYYY-MM-DD. */
export function dayKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
