// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE MVP FREE TO PLUS, SAID WHERE IT HAPPENS (Seb, 2026-12-20: "We have to
// be very clear on what people get from Tribe Free to Tribe Plus ... if
// something is blocked because they're not on Plus, it should be locked, and
// it should tell them what they would be seeing if they were on Plus. And if
// something is capped because they're not on Plus, it should tell them what
// ... they would have if they were on Plus.")
//
// One list of every difference between TRYBE MVP Free and TRYBE MVP Plus, read
// by every page that meets one: a cap (what Free has, and what Plus gives) or
// a lock (what the member would see on Plus). The numbers come from
// lib/trybe-free and lib/trybe-plan, so a page can never say a number the plan
// does not have. Said only while Plus is on sale (TRYBE_PLAN_LIVE); a Plus
// member, who has all of it, is offered Pro instead (lib/trybe-frame).
//
// What stays Pro on Plus too (messages MVP writes for each brand, follow-ups,
// fit checks, the daily brands, the planner PDF) is not offered to a Free
// member at all: one step up at a time (Seb, 2026-12-19). Pure, tested
// (scripts/test-trybe-upsell.ts).

import { TRYBE_PLAN_NAME, TRYBE_PLAN_LIVE, PAID_SCRIPTS_MONTHLY, PAID_BRAND_SCRIPTS, PAID_BRIEF_READS_MONTHLY, PAID_REPLIES_MONTHLY, PAID_REPLY_READS_MONTHLY, PAID_DAILY_SENDS } from '@/lib/trybe-plan'
import { FREE_SCRIPTS_MONTHLY, FREE_BRAND_SCRIPTS, FREE_BRIEF_READS_MONTHLY, FREE_DAILY_SENDS, WORKING_PLUS_PARTS } from '@/lib/trybe-free'

/** Whether a Free member is offered TRYBE MVP Plus at all. */
export const PLUS_OFFERED = TRYBE_PLAN_LIVE

/** What TRYBE MVP Free has less of. */
export type PlusCap = 'scripts' | 'briefReads' | 'sends'

/** Each cap: what Free has, and what Plus gives instead. */
export const PLUS_CAPS: Readonly<Record<PlusCap, { free: string; plus: string }>> = {
  scripts: {
    free: `${FREE_SCRIPTS_MONTHLY} sets of brand scripts a month (${FREE_BRAND_SCRIPTS} scripts)`,
    plus: `${PAID_SCRIPTS_MONTHLY} sets of brand scripts a month (${PAID_BRAND_SCRIPTS} scripts)`,
  },
  briefReads: {
    free: `${FREE_BRIEF_READS_MONTHLY} brief reads a month`,
    plus: `${PAID_BRIEF_READS_MONTHLY} brief reads a month`,
  },
  sends: {
    free: `${FREE_DAILY_SENDS} requests a day`,
    plus: `up to ${PAID_DAILY_SENDS} requests a day`,
  },
}

/** "With TRYBE MVP Plus: 50 sets of brand scripts a month (500 scripts)." Pure. */
export function capPlusLine(k: PlusCap): string {
  return `With ${TRYBE_PLAN_NAME}: ${PLUS_CAPS[k].plus}.`
}

/** "TRYBE MVP Free: 3 sets of ... . With TRYBE MVP Plus: 50 sets of ... ." Pure. */
export function capCompare(k: PlusCap): string {
  return `TRYBE MVP Free: ${PLUS_CAPS[k].free}. ${capPlusLine(k)}`
}

/** What the server says when a Free cap is used up: what it was, when it
 *  comes back, and what Plus gives. `monthly`: the number counted. Pure. */
export function freeCapUsed(k: Exclude<PlusCap, 'sends'>, monthly: number): string {
  const what = k === 'scripts' ? 'sets of brand scripts' : 'brief reads'
  return `Your ${monthly} free ${what} for this month are used. They come back on the 1st. ${capPlusLine(k)}`
}

/** The server's capped actions (lib/trybe-free FREE_CAPPED) and the cap each
 *  is counted against. */
export const CAP_OF_ACTION: Readonly<Record<string, Exclude<PlusCap, 'sends'>>> = { video_plan: 'scripts', brief_read: 'briefReads' }

/** The server's AI actions TRYBE MVP Free is refused that TRYBE MVP Plus
 *  has, and the lock each falls under. */
export const PLUS_ONLY_ACTIONS: Readonly<Record<string, PlusLock>> = { suggest_reply: 'replies' }

/** The top bar's account menu, under what is left on TRYBE MVP Free. */
export const PLUS_TOPBAR_LINE = `With ${TRYBE_PLAN_NAME}: ${PLUS_CAPS.scripts.plus} and ${PLUS_CAPS.sends.plus}.`

/** What TRYBE MVP Free cannot open, and Plus can. */
export type PlusLock = 'replies' | 'salesReads' | 'working' | 'stars' | 'changes'

/** Each lock: its name, the one line a button or tooltip says, and what the
 *  member would see on Plus. Only what the page really shows. */
export const PLUS_LOCKS: Readonly<Record<PlusLock, { name: string; line: string; shows: readonly string[] }>> = {
  replies: {
    name: 'Suggested replies',
    line: `Suggested replies come with ${TRYBE_PLAN_NAME}: ${PAID_REPLIES_MONTHLY} a month, written in your voice for you to edit and send.`,
    shows: [
      'A reply to the brand\u2019s latest message, written in your voice',
      'You edit it, then send it from MVP as you do now',
      `${PAID_REPLIES_MONTHLY} a month`,
    ],
  },
  salesReads: {
    name: 'The AI read of a brand\u2019s answer',
    line: `On TRYBE MVP Free, MVP reads the brand\u2019s answer by simple rules. With ${TRYBE_PLAN_NAME}, AI reads it and fills in each field for you to check: ${PAID_REPLY_READS_MONTHLY} reads a month.`,
    shows: [
      'AI reads what the brand answered about how it counts your sales',
      'Each field filled in for you to check before you save',
      `${PAID_REPLY_READS_MONTHLY} reads a month`,
    ],
  },
  working: {
    name: 'The rest of What\u2019s working',
    line: `The rest of What\u2019s working comes with ${TRYBE_PLAN_NAME}.`,
    shows: WORKING_PLUS_PARTS.map((t) => t.charAt(0).toUpperCase() + t.slice(1)),
  },
  stars: {
    name: 'Star brands',
    line: `Star brands comes with ${TRYBE_PLAN_NAME}.`,
    shows: [
      'The TRYBE brands creators rate 4.5 stars or more, from all of TRYBE, not just your niche',
      'Ranked by how many Meta ads each one runs for every creator it works with',
      'How known each brand is: its website\u2019s rank and whether people search Google for it',
      'Where you already stand with each one, and a request in your own words to the ones you pick',
    ],
  },
  changes: {
    name: 'What changed',
    line: `What changed comes with ${TRYBE_PLAN_NAME}.`,
    shows: [
      'Every change MVP saw on TRYBE, day by day: new brands, pay changes, more Meta ads and the Top 100, with your brands marked',
      'Most active brands: the brands creators are joining fastest, with TRYBE\u2019s payout range, Top 100 videos and Meta ads',
      'Not on Discover: the brands creators cannot find on TRYBE\u2019s Discover',
    ],
  },
}

/** The lock a TRYBE tab is behind on Free, or null. Pure. */
export function lockOfTab(tab: string): PlusLock | null {
  return tab === 'stars' || tab === 'changes' ? tab : null
}

/** A lock's title: "Star brands comes with TRYBE MVP Plus". Pure. */
export function lockTitle(k: PlusLock): string {
  return `${PLUS_LOCKS[k].name} ${k === 'replies' ? 'come' : 'comes'} with ${TRYBE_PLAN_NAME}`
}
