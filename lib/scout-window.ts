// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE SCOUT BUTTON IN MVP'S TOP BAR (Seb, 2026-12-19: "how do we load scout
// window if its gone.. we should have a launch scout button manually on MVP
// no?"). SCOUT works in a window of its own, minimized, that it opens for its
// next job whenever it is closed (extension/background.js scoutWorkWindowId),
// so nothing ever has to launch it for SCOUT to work. The button is for the
// member who wants to see it: it asks SCOUT to bring the window up, opening it
// again if it was closed (SCOUT 1.74.1, MVP_SCOUT_WINDOW).
//
// WHAT HAPPENED, NOT WHAT WAS ASKED. The words say whether SCOUT answered,
// whether its window had to be opened again, and how many tabs are working in
// it, so a SCOUT that did not answer never looks like a window that came up.
// Client safe.

import { SCOUT_WINDOW_MIN_VERSION } from './scout-version'

export type ScoutWindowResult =
  | { state: 'none' }
  | { state: 'old'; version: string | null }
  | { state: 'shown'; version: string | null; reopened: boolean; working: number }
  | { state: 'failed'; version: string | null; error: string | null }

export type ScoutWindowWords = { tone: 'good' | 'warn' | 'bad'; title: string; text: string }

const tabs = (n: number) => (n === 1 ? '1 tab is' : `${n} tabs are`)

export function scoutWindowWords(r: ScoutWindowResult): ScoutWindowWords {
  if (r.state === 'none') {
    return {
      tone: 'bad',
      title: 'SCOUT did not answer',
      text: 'SCOUT did not answer in this Chrome, so it cannot work for MVP right now. Reload this page and press SCOUT again. If it still does not answer, check SCOUT is turned on at chrome://extensions, or install it again from the Chrome Web Store.',
    }
  }
  if (r.state === 'old') {
    return {
      tone: 'warn',
      title: `SCOUT ${r.version || ''} is on`.replace('  ', ' '),
      text: `SCOUT is on and answering, and its window opens by itself the next time it has work. Bringing the window up from here needs SCOUT ${SCOUT_WINDOW_MIN_VERSION}, which Chrome installs by itself once the Chrome Web Store has it.`,
    }
  }
  if (r.state === 'failed') {
    return {
      tone: 'warn',
      title: 'SCOUT answered, its window did not come up',
      text: `SCOUT ${r.version || ''} answered but could not bring up its window${r.error ? ` (it said \u201c${r.error}\u201d)` : ''}. It still opens the window by itself the next time it has work.`.replace('  ', ' '),
    }
  }
  const working = r.working > 0 ? `${tabs(r.working)} working in it.` : 'Nothing is working in it right now.'
  return {
    tone: 'good',
    title: r.reopened ? 'SCOUT\u2019s window is open again' : 'SCOUT\u2019s window is in front',
    text: r.reopened
      ? `SCOUT\u2019s window was closed, so SCOUT opened it again and brought it to the front. ${working} Minimize it whenever you like: SCOUT keeps working in it either way.`
      : `SCOUT\u2019s window was already open, minimized, and is now in front. ${working} Minimize it whenever you like: SCOUT keeps working in it either way.`,
  }
}
