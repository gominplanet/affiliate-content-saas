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
// account, and one MVP Affiliate Pro button that opens a panel listing what
// Pro adds. A locked TRYBE page (Star brands, What changed) opens that same
// panel. Pro members and the legacy plans keep the menu as it is.
//
// Out of Labs (Seb, 2026-12-19: "turn it on for members"): every TRYBE MVP
// Free and Plus member has it. The team sees it on View as's TRYBE MVP Free
// and Plus views (lib/view-as). Pure, tested
// (scripts/test-trybe-frame.ts).

import { livePrice } from '@/lib/price-schedule'
import { FREE_WEEK_DAYS } from '@/lib/guarantee'
import { TRYBE_PLAN_NAME, TRYBE_PLAN_PRICE } from '@/lib/trybe-plan'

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

/** What Pro adds, in the order of MVP's own menu (lib/menu-areas). Only what
 *  Pro does today: no video editing while it is off (lib/video-editing). */
export const PRO_ADDS: ReadonlyArray<{ key: string; title: string; line: string }> = [
  { key: 'find', title: 'Find products', line: 'Product research, Deal Radar, Creator Connections campaigns and partner programs' },
  { key: 'make', title: 'Make videos', line: 'Video scripts, 75 thumbnails a month, Clip Factory and Amazon Live' },
  { key: 'post', title: 'Post videos', line: 'Drop, bulk Amazon upload, YouTube Co-Pilot and your YouTube comments' },
  { key: 'social', title: 'Social', line: '100 Instagram designs, 100 pins and 30 X posts a month, Instagram Auto-DM, Link in Bio' },
  { key: 'blog', title: 'Blog', line: '20 new blog posts a month, unlimited updates in your own words, SEO and indexing' },
  { key: 'deals', title: 'Brand deals', line: 'Brand pitches and one inbox for every brand you work with' },
  { key: 'trybe', title: 'More in TRYBE', line: 'Star brands, What changed, and requests MVP writes for you' },
  { key: 'assistant', title: 'Your assistant', line: '400 messages a month, about your own channel and numbers' },
]

/** The panel's price and the words under it, for the plan the member is on.
 *  A Plus member moves their plan to Pro (Billing charges only the
 *  difference), so the free week is never promised to them. Pure. */
export function proOffer(plan: FramePlan, now?: number): { price: string; year: string; note: string; cta: string; href: string; plusLink: { text: string; href: string } | null } {
  const month = livePrice('pro', 'month', now), year = livePrice('pro', 'year', now)
  const money = (n: number) => `$${n.toLocaleString('en-US')}`
  if (plan === 'plus') {
    return {
      price: money(month), year: `or ${money(year)} a year`,
      note: `Going Pro moves your ${TRYBE_PLAN_NAME} plan to Pro, and Billing charges only the difference.`,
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

/** The bell's rows: only what waits, each opening its TRYBE page. Pure. */
export function bellRows(o: { unread: number; invites: number; due: number }): Array<{ text: string; href: string }> {
  const out: Array<{ text: string; href: string }> = []
  if (o.unread > 0) out.push({ text: `${o.unread} brand chat${o.unread === 1 ? '' : 's'} waiting`, href: '/trybe?tab=inbox' })
  if (o.invites > 0) out.push({ text: `${o.invites} brand${o.invites === 1 ? '' : 's'} invited you`, href: '/trybe?tab=invites' })
  if (o.due > 0) out.push({ text: `${o.due} sample video${o.due === 1 ? '' : 's'} due soon`, href: '/trybe?tab=deadlines' })
  return out
}
