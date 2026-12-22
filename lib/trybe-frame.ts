// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TRYBE-ONLY FRAME (Seb, 2026-12-19: "show me what TRYBE MVP would look
// like for Free and Plus users ... the left side bar would essentially not
// exist .. they would have only one MVP AFFILIATE PRO button to show them the
// features they are missing out on", then "yes build that").
//
// A TRYBE MVP Free or Plus member has TRYBE and their own account pages, and
// nothing else in MVP. So for them the app is TRYBE: no left menu of locked
// tools, a top bar with the plan, what is left this month, the bell, their
// account, and one button up to the next plan. Pro members and the legacy
// plans keep the menu as it is.
//
// ONE STEP UP AT A TIME (Seb, 2026-12-19: "If I'm on TRYBE MVP Free and only
// seeing that part and not even MVP Affiliate Pro, then I should only be asked
// to upgrade to the $39 one ... I think you've forgotten the Plus"). A TRYBE
// MVP Free member is offered TRYBE MVP Plus: the button says so, and a locked
// TRYBE page (Star brands, What changed, which Plus opens: lib/trybe-plan
// PLUS_TABS) opens the Plus panel. A Plus member, who has every TRYBE page, is
// offered MVP Affiliate Pro. While Plus is not on sale (TRYBE_PLAN_LIVE), Free
// is offered Pro, as before.
//
// Out of Labs (Seb, 2026-12-19: "turn it on for members"): every TRYBE MVP
// Free and Plus member has it. The team sees it on View as's TRYBE MVP Free
// and Plus views (lib/view-as). Pure, tested
// (scripts/test-trybe-frame.ts).

import { livePrice } from '@/lib/price-schedule'
import { FREE_WEEK_DAYS } from '@/lib/guarantee'
import { TRYBE_PLAN_NAME, PLUS_TO_PRO_WORDS, TRYBE_PLAN_PRICE, TRYBE_PLAN_LIVE, PLUS_TABS, PAID_SCRIPTS_MONTHLY, PAID_BRAND_SCRIPTS, PAID_BRIEF_READS_MONTHLY, PAID_REPLIES_MONTHLY, PAID_REPLY_READS_MONTHLY, PAID_DAILY_SENDS } from '@/lib/trybe-plan'
import { FREE_SCRIPTS_MONTHLY, FREE_DAILY_SENDS } from '@/lib/trybe-free'

/** Members on TRYBE MVP Free and Plus get the frame (on since 2026-12-19). Off: only the team, previewing it. */
export const TRYBE_FRAME_FOR_MEMBERS = true

/** Whether this account sees the TRYBE-only frame. `freeView`: the shell's
 *  TRYBE MVP Free view (a member with no plan or on Plus, or the team viewing
 *  as Free). `adminPreview`: the team picked a TRYBE-only app view in View
 *  as; viewing MVP Free with the full menu, it sees what members see today.
 *  Pure. */
export function trybeOnlyFrame(o: { freeView: boolean; isAdmin: boolean; adminPreview?: boolean; forMembers?: boolean }): boolean {
  if (!o.freeView) return false
  if (o.isAdmin) return !!o.adminPreview
  return o.forMembers ?? TRYBE_FRAME_FOR_MEMBERS
}

/** Where the frame starts: the Dashboard and the bare app address open TRYBE. Pure. */
export function frameHome(pathname: string): string | null {
  return pathname === '/dashboard' || pathname === '/' ? '/trybe' : null
}

export type FramePlan = 'free' | 'plus'

/** The plan one step up: TRYBE MVP Plus for a Free member while it is on
 *  sale, MVP Affiliate Pro for a Plus member (and for Free while Plus is not
 *  on sale). Pure. */
export type FrameUpgrade = 'plus' | 'pro'
export function frameUpgrade(plan: FramePlan, plusOnSale: boolean = TRYBE_PLAN_LIVE): FrameUpgrade {
  return plan === 'free' && plusOnSale ? 'plus' : 'pro'
}

/** The top bar's upgrade button, by the plan it offers. Pure. */
export function upgradeButton(up: FrameUpgrade): { label: string; short: string } {
  return up === 'plus' ? { label: TRYBE_PLAN_NAME, short: 'Plus' } : { label: 'MVP Affiliate Pro', short: 'Pro' }
}

/** The line at the top of the panel when a locked TRYBE page opened it, or
 *  null when it would not be true: the Plus panel names only a page Plus
 *  opens, and the Pro panel never claims a page the member's Plus plan
 *  already has (the team's Plus view draws the page under the bar as Free).
 *  Pure. */
export function lockedLine(o: { plan: FramePlan; tab: string; label: string; plusOnSale?: boolean }): string | null {
  if (!o.label) return null
  const up = frameUpgrade(o.plan, o.plusOnSale ?? TRYBE_PLAN_LIVE)
  const onPlus = PLUS_TABS.includes(o.tab)
  if (up === 'plus') return onPlus ? `${o.label} comes with ${TRYBE_PLAN_NAME}.` : null
  if (o.plan === 'plus' && onPlus) return null
  return `${o.label} comes with MVP Affiliate Pro.`
}

/** What TRYBE MVP Plus adds to TRYBE MVP Free, read from lib/trybe-plan and
 *  lib/trybe-free so the numbers match the plan. Only what works: no Video
 *  Builder while video editing is off. */
export const PLUS_ADDS: ReadonlyArray<{ key: string; title: string; line: string }> = [
  { key: 'scripts', title: 'Brand scripts', line: `${PAID_SCRIPTS_MONTHLY} sets a month (${PAID_BRAND_SCRIPTS} scripts) instead of ${FREE_SCRIPTS_MONTHLY}, each following the brand\u2019s brief, with ${PAID_BRIEF_READS_MONTHLY} brief reads` },
  { key: 'requests', title: 'More requests', line: `Up to ${PAID_DAILY_SENDS} requests a day in your own words instead of ${FREE_DAILY_SENDS}` },
  { key: 'replies', title: 'Suggested replies', line: `${PAID_REPLIES_MONTHLY} replies to brands a month, suggested in your voice` },
  { key: 'sales', title: 'Sales answers, read', line: `${PAID_REPLY_READS_MONTHLY} AI reads a month of what brands answer about how they count your sales` },
  { key: 'working', title: 'All of What\u2019s working', line: 'How the Top 100 videos open, examples to watch, how long they run, the longest running Meta ads and the hook library' },
  { key: 'stars', title: 'Star brands', line: 'The top rated TRYBE brands running the most Meta ads per review' },
  { key: 'changes', title: 'What changed', line: 'New brands, pay changes and more Meta ads on TRYBE, day by day' },
]

/** What Pro adds, in the order of MVP's own menu (lib/menu-areas). Only what
 *  Pro does today: no video editing while it is off (lib/video-editing). */
export const PRO_ADDS: ReadonlyArray<{ key: string; title: string; line: string }> = [
  { key: 'find', title: 'Find products', line: 'Product research, Deal Radar, Creator Connections campaigns and partner programs' },
  { key: 'make', title: 'Make videos', line: 'Video scripts, 75 thumbnails a month, Clip Factory and Amazon Live' },
  { key: 'post', title: 'Post videos', line: 'Drop, bulk Amazon upload, YouTube Co-Pilot and your YouTube comments' },
  { key: 'social', title: 'Social', line: '100 Instagram designs, 100 pins and 30 X posts a month, Instagram Auto-DM, Link in Bio' },
  { key: 'blog', title: 'Blog', line: '20 new blog posts a month, unlimited updates in your own words, SEO and indexing' },
  { key: 'deals', title: 'Brand deals', line: 'Brand pitches and one inbox for every brand you work with' },
  { key: 'trybe', title: 'More in TRYBE', line: `All of ${TRYBE_PLAN_NAME}, requests and follow-ups MVP writes for each brand, and the planner PDF` },
  { key: 'assistant', title: 'Your assistant', line: '400 messages a month, about your own channel and numbers' },
]

/** The panel's price and the words under it, for the plan the member is on.
 *  A Plus member moves their plan to Pro, monthly with Pro's free week when
 *  they never had Pro (lib/plus-pro-week; Seb, 2026-12-20). Pure. */
export function proOffer(plan: FramePlan, now?: number): { price: string; year: string; note: string; cta: string; href: string; plusLink: { text: string; href: string } | null } {
  const month = livePrice('pro', 'month', now), year = livePrice('pro', 'year', now)
  const money = (n: number) => `$${n.toLocaleString('en-US')}`
  if (plan === 'plus') {
    return {
      price: money(month), year: `or ${money(year)} a year`,
      note: PLUS_TO_PRO_WORDS,
      cta: 'See Pro on Billing', href: '/billing?plan=pro', plusLink: null,
    }
  }
  return {
    price: money(month), year: `or ${money(year)} a year`,
    note: `Monthly starts with ${FREE_WEEK_DAYS} days free. Cancel before day ${FREE_WEEK_DAYS + 1} and pay nothing. One free week per creator.`,
    cta: `Start ${FREE_WEEK_DAYS} days free`, href: '/billing?plan=pro',
    plusLink: { text: `${TRYBE_PLAN_NAME}, $${TRYBE_PLAN_PRICE.month} a month`, href: '/trybe-free#plans' },
  }
}

/** What the TRYBE page read of this month's allowance, for the top bar. */
export interface FrameAllowance {
  plan: FramePlan
  scriptsLeft: number | null
  scriptsMonthly: number
  sendsPerDay: number
  /** Requests sent today; null when not read. */
  sentToday: number | null
  /** Suggested replies left this month (TRYBE MVP Plus); null or absent when not read. */
  repliesLeft?: number | null
  repliesMonthly?: number
}

/** The top bar's two lines. A number not read is left out, never said as 0. Pure. */
export function allowanceLines(a: FrameAllowance | null): string[] {
  if (!a) return []
  const out: string[] = []
  if (a.scriptsLeft != null) out.push(`${a.scriptsLeft} of ${a.scriptsMonthly} script ${a.scriptsMonthly === 1 ? 'set' : 'sets'} left`)
  if (a.sentToday != null && a.sendsPerDay > 0) {
    const left = Math.max(0, a.sendsPerDay - a.sentToday)
    out.push(`${left} of ${a.sendsPerDay} requests left today`)
  }
  return out
}

/** The counter's panel (Seb, 2026-12-22, option B: the plan box left the
 *  TRYBE page for the top bar): one row per allowance that was read. A number
 *  not read is left out, never said as 0. Pure. */
export function allowanceRows(a: FrameAllowance | null): Array<{ label: string; value: string }> {
  if (!a) return []
  const out: Array<{ label: string; value: string }> = []
  if (a.scriptsLeft != null) out.push({ label: 'Brand script sets', value: `${a.scriptsLeft} of ${a.scriptsMonthly} left` })
  if (a.repliesLeft != null && a.repliesMonthly) out.push({ label: 'Suggested replies', value: `${a.repliesLeft} of ${a.repliesMonthly} left` })
  if (a.sentToday != null && a.sendsPerDay > 0) out.push({ label: 'Requests today', value: `${Math.max(0, a.sendsPerDay - a.sentToday)} of ${a.sendsPerDay} left` })
  return out
}

/** The bell's rows: only what waits, each opening its TRYBE page. Pure. */
export function bellRows(o: { unread: number; invites: number; due: number }): Array<{ text: string; href: string }> {
  const out: Array<{ text: string; href: string }> = []
  if (o.unread > 0) out.push({ text: `${o.unread} brand chat${o.unread === 1 ? '' : 's'} waiting`, href: '/trybe?tab=inbox' })
  if (o.invites > 0) out.push({ text: `${o.invites} brand${o.invites === 1 ? '' : 's'} invited you`, href: '/trybe?tab=invites' })
  if (o.due > 0) out.push({ text: `${o.due} sample video${o.due === 1 ? '' : 's'} due soon`, href: '/trybe?tab=deadlines' })
  return out
}
