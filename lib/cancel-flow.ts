// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// MVP'S OWN CANCEL FLOW (Seb, 2026-12-25: "yes build with the add on").
// Until now Plan & Billing sent every member straight to Stripe's portal to
// cancel, so MVP never knew why anyone left and never said what a member keeps.
// This is the card at the top of Plan & Billing and the Before you go box:
//
//   1. one line on where the member stands (free days left and the first
//      charge, or the next charge, or the day a cancelled plan ends)
//   2. Before you go: what they keep, what ends with the plan, an optional
//      reason, Keep my plan / Cancel anyway
//   3. the result, with Keep my plan after all until the plan ends
//
// The add on: a Pro member who only uses TRYBE (or finds Pro too expensive)
// may move to TRYBE MVP Plus at $39 a month instead. Pro stays on to the end
// of what they paid for (or the end of the free week), then the same
// subscription bills Plus (app/api/stripe/cancel, a Stripe schedule).
//
// EVERY LINE IS TRUE OR NOT SHOWN: no "price locked in" box for Pro, which is
// $99 for everyone; it appears only when a member's own price is below today's.
// A paying member is told plainly that what they paid is not refunded.
//
// Pure: the page and the route both read it, and scripts/test-cancel-flow.ts
// checks the words.

import { livePrice } from './price-schedule'
import { PRO_CAPS, TIERS, normalizeTier } from './tier'
import {
  TRYBE_PLAN_NAME, TRYBE_PLAN_PRICE, PAID_BRAND_SCRIPTS, PAID_BRIEF_READS_MONTHLY,
  PAID_REPLIES_MONTHLY, PAID_REPLY_READS_MONTHLY, PAID_DAILY_SENDS,
} from './trybe-plan'
import { FREE_DAILY_SENDS, FREE_SCRIPTS_MONTHLY, PRO_SCRIPTS_MONTHLY } from './trybe-free'

/** Open to every member with a Pro or TRYBE MVP Plus plan (Seb, 2026-12-25:
 *  "open it to all"). The team, whose account has no plan, sees sample
 *  members to try it on. A legacy plan keeps Stripe's portal. */
export const CANCEL_FLOW_OPEN = true

export function cancelFlowFor(rawTier: unknown): boolean {
  return CANCEL_FLOW_OPEN || normalizeTier(rawTier) === 'admin'
}

export const PRO_NAME = 'MVP Affiliate Pro'

export type CancelPlanKind = 'pro' | 'plus'

/** What the card knows about the member's plan, read from Stripe by
 *  app/api/stripe/cancel. Times are unix seconds. */
export interface CancelPlan {
  kind: CancelPlanKind
  interval: 'month' | 'year'
  status: 'trialing' | 'active' | 'past_due' | 'unpaid'
  /** The price's list amount, before any discount. */
  amountUsd: number | null
  trialEnd: number | null
  periodEnd: number | null
  cancelAtPeriodEnd: boolean
  /** When a cancelled plan ends, as Stripe says (a portal cancel sets this). */
  cancelAt?: number | null
  /** A Pro plan already moving to TRYBE MVP Plus: when Plus starts. */
  switchToPlusAt: number | null
  /** Whether MVP can move this Pro plan to TRYBE MVP Plus now. */
  canSwitchToPlus: boolean
}

export const REASONS = [
  { id: 'too_expensive', label: 'Too expensive', sub: 'It costs more than it\u2019s worth to me right now', plans: ['pro', 'plus'] },
  { id: 'only_trybe', label: 'I only use TRYBE', sub: 'The rest of MVP isn\u2019t for me', plans: ['pro'] },
  { id: 'not_using', label: 'Not using it enough', sub: 'I haven\u2019t had time to get much out of it', plans: ['pro', 'plus'] },
  { id: 'cant_connect', label: 'Something wouldn\u2019t connect', sub: 'SCOUT, WordPress or a social account', plans: ['pro', 'plus'] },
  { id: 'no_results', label: 'No results yet', sub: 'No sales, approvals or brand replies yet', plans: ['pro', 'plus'] },
  { id: 'other', label: 'Other', sub: 'Tell us in a few words, if you like', plans: ['pro', 'plus'] },
] as const

export type ReasonId = typeof REASONS[number]['id']

export function reasonsFor(kind: CancelPlanKind): ReadonlyArray<typeof REASONS[number]> {
  return REASONS.filter((r) => (r.plans as readonly string[]).includes(kind))
}

export function isReasonId(v: unknown): v is ReasonId {
  return typeof v === 'string' && REASONS.some((r) => r.id === v)
}

/** A member's note, kept short and plain. */
export function cleanNote(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const t = v.replace(/\s+/g, ' ').trim().slice(0, 300)
  return t || null
}

const DAY = 86_400

/** "December 30", with the year only when it is not this year's. */
export function dayWords(sec: number, nowMs: number = Date.now()): string {
  const d = new Date(sec * 1000)
  const sameYear = d.getFullYear() === new Date(nowMs).getFullYear()
  return d.toLocaleDateString('en-US', sameYear ? { month: 'long', day: 'numeric' } : { month: 'long', day: 'numeric', year: 'numeric' })
}

export function planName(kind: CancelPlanKind): string {
  return kind === 'pro' ? PRO_NAME : TRYBE_PLAN_NAME
}

/** The short name inside a sentence: "Pro stays on until ...". */
function shortName(kind: CancelPlanKind): string {
  return kind === 'pro' ? 'Pro' : TRYBE_PLAN_NAME
}

function money(n: number): string {
  return `$${Number.isInteger(n) ? n.toLocaleString('en-US') : n.toFixed(2)}`
}

function per(interval: 'month' | 'year'): string {
  return interval === 'year' ? 'a year' : 'a month'
}

/** The day the plan's paid time (or free days) runs out. */
export function endsAt(p: CancelPlan): number | null {
  if (p.cancelAtPeriodEnd && p.cancelAt) return p.cancelAt
  return p.status === 'trialing' && p.trialEnd ? p.trialEnd : p.periodEnd
}

function freeWord(kind: CancelPlanKind): string {
  return kind === 'pro' ? 'free week' : 'free trial'
}

/** The chip beside the plan's name. */
export function planChip(p: CancelPlan): { words: string; tone: 'good' | 'warn' | 'plain' } {
  if (p.status === 'past_due' || p.status === 'unpaid') return { words: 'Payment failed', tone: 'warn' }
  if (p.cancelAtPeriodEnd) return { words: 'Cancelled', tone: 'warn' }
  if (p.switchToPlusAt) return { words: `Moving to ${TRYBE_PLAN_NAME}`, tone: 'plain' }
  if (p.status === 'trialing') return { words: p.kind === 'pro' ? 'Free week' : 'Free trial', tone: 'good' }
  return { words: 'Active', tone: 'good' }
}

/** The one line on the card: where the member stands, with dates. */
export function planLine(p: CancelPlan, nowMs: number = Date.now()): string {
  const end = endsAt(p)
  const when = end ? dayWords(end, nowMs) : null
  const name = shortName(p.kind)
  if (p.status === 'past_due' || p.status === 'unpaid') {
    return 'Your last payment did not go through. Update your card in Card and invoices to keep your plan.'
  }
  if (p.switchToPlusAt) {
    return `${name} stays on until ${dayWords(p.switchToPlusAt, nowMs)}. Then ${TRYBE_PLAN_NAME} starts at $${TRYBE_PLAN_PRICE.month} a month, first charged that day.`
  }
  if (p.cancelAtPeriodEnd) {
    if (p.status === 'trialing') return `You cancelled, so nothing is charged. Your ${freeWord(p.kind)} ends ${when ?? 'soon'}.`
    return `Cancelled. ${name} stays on until ${when ?? 'the end of what you paid for'}. Nothing more is charged.`
  }
  const price = p.amountUsd != null ? money(p.amountUsd) : null
  if (p.status === 'trialing' && end) {
    const days = Math.max(1, Math.ceil((end - nowMs / 1000) / DAY))
    const left = `${days} ${days === 1 ? 'day' : 'days'} left.`
    if (!price) return `${left} Your first payment is on ${when}. Cancel before then and you won\u2019t be charged.`
    return `${left} Your first payment of ${price} is on ${when}, then ${price} ${per(p.interval)}. Cancel before then and you won\u2019t be charged.`
  }
  if (when) return price ? `Your next payment of ${price} is on ${when}.` : `Your plan renews on ${when}.`
  return 'Your plan is active.'
}

/** Today's price of the member's plan, at their interval. Plus is sold by the
 *  month only, so a yearly Plus member is compared with its monthly price. */
export function todayPrice(p: CancelPlan): { amountUsd: number; interval: 'month' | 'year' } {
  if (p.kind === 'plus') return { amountUsd: TRYBE_PLAN_PRICE.month, interval: 'month' }
  return { amountUsd: livePrice('pro', p.interval), interval: p.interval }
}

/** The "your price is kept" box, only when the member really pays less than
 *  today's price (a month's worth compared, so a yearly price counts fairly).
 *  Never for Pro at $99, which everyone pays. */
export function keptPrice(p: CancelPlan): { yours: { amountUsd: number; interval: 'month' | 'year' }; today: { amountUsd: number; interval: 'month' | 'year' } } | null {
  if (p.amountUsd == null || p.amountUsd <= 0) return null
  const today = todayPrice(p)
  const monthly = (a: number, i: 'month' | 'year') => (i === 'year' ? a / 12 : a)
  if (monthly(p.amountUsd, p.interval) >= monthly(today.amountUsd, today.interval) - 0.005) return null
  return { yours: { amountUsd: p.amountUsd, interval: p.interval }, today }
}

/** What stays the member's after cancelling. */
export function keepList(p: CancelPlan, nowMs: number = Date.now()): string[] {
  const end = endsAt(p)
  const when = end ? dayWords(end, nowMs) : null
  const out: string[] = []
  if (p.status === 'trialing') out.push(`No charge. Your ${freeWord(p.kind)} ends ${when ?? 'soon'}.`)
  else out.push(`${shortName(p.kind)} until ${when ?? 'the end of what you paid for'}. Nothing more is charged.`)
  out.push(`TRYBE MVP Free: find brands, ${FREE_DAILY_SENDS} requests a day, the inbox, uploads, earnings, the Top 100, Ad Watch, Sales tracking and ${FREE_SCRIPTS_MONTHLY} sets of brand scripts a month.`)
  out.push('Your TRYBE brands, messages and records stay in your account.')
  if (p.kind === 'pro') out.push('Posts already on your WordPress site stay there.')
  return out
}

/** What ends with the plan, from the plan's own numbers. */
export function endsList(p: CancelPlan): string[] {
  if (p.kind === 'pro') {
    const articles = TIERS.pro.articlesPerMonth
    return [
      `${PRO_CAPS.postsPerMonth} new blog posts a month${articles ? ` and ${articles} informational articles` : ''}, and post updates`,
      `${PRO_CAPS.pinsPerMonth} pins, ${PRO_CAPS.igPostsPerMonth} Instagram designs, ${PRO_CAPS.thumbnailsPerMonth} thumbnails and ${PRO_CAPS.xPostsPerMonth} X posts a month`,
      `Clip Factory, with ${PRO_CAPS.findMomentsPerMonth} find moments a month`,
      `${PRO_CAPS.assistantMessagesPerMonth} assistant messages a month`,
      `${TRYBE_PLAN_NAME}\u2019s TRYBE tools: ${PRO_SCRIPTS_MONTHLY} sets of brand scripts a month, suggested replies and AI reads of brand replies`,
    ]
  }
  return [
    `${PAID_BRAND_SCRIPTS} brand scripts a month (TRYBE MVP Free has ${FREE_SCRIPTS_MONTHLY} sets)`,
    `${PAID_BRIEF_READS_MONTHLY} brief reads and ${PAID_REPLIES_MONTHLY} suggested replies a month`,
    `${PAID_REPLY_READS_MONTHLY} AI reads of brand replies a month`,
    `Requests from your own message, up to ${PAID_DAILY_SENDS} a day (TRYBE MVP Free has ${FREE_DAILY_SENDS})`,
    'What\u2019s working, Star brands and What changed',
  ]
}

/** The help line under a chosen reason: a real offer, a real link, or none. */
export type ReasonHelp =
  | { kind: 'switch'; words: string }
  | { kind: 'link'; words: string; href: string; linkWords: string }
  | null

export function reasonHelp(reason: ReasonId | null, p: CancelPlan): ReasonHelp {
  if (!reason) return null
  if ((reason === 'too_expensive' || reason === 'only_trybe') && p.kind === 'pro' && p.canSwitchToPlus) {
    return { kind: 'switch', words: `${TRYBE_PLAN_NAME} is $${TRYBE_PLAN_PRICE.month} a month and has every TRYBE page and tool you use now. Pro stays on until ${p.status === 'trialing' ? 'your free week ends' : 'the end of what you paid for'}, then Plus starts.` }
  }
  if (reason === 'cant_connect') {
    return { kind: 'link', words: 'Tell us what would not connect and on which page. The team answers help requests and can often fix it the same day.', href: '/support', linkWords: 'Open a help request' }
  }
  if (reason === 'no_results') {
    return { kind: 'link', words: 'The free guide walks through what to post first, step by step.', href: '/freeguide', linkWords: 'Open the free guide' }
  }
  return null
}

/** What the result screen says after Cancel anyway. */
export function cancelledWords(p: CancelPlan, nowMs: number = Date.now()): string {
  const end = endsAt(p)
  const when = end ? dayWords(end, nowMs) : 'the end of what you paid for'
  const name = shortName(p.kind)
  if (p.status === 'trialing') return `${name} stays on until ${when}. Nothing is charged. After that your account moves to TRYBE MVP Free.`
  return `${name} stays on until ${when}. Nothing more is charged, and payments already made are not refunded. After that your account moves to TRYBE MVP Free.`
}

/** What the result screen says after Switch to Plus. */
export function switchedWords(p: CancelPlan, nowMs: number = Date.now()): string {
  const end = p.switchToPlusAt ?? endsAt(p)
  const when = end ? dayWords(end, nowMs) : 'the end of what you paid for'
  return `Pro stays on until ${when}. Then ${TRYBE_PLAN_NAME} starts at $${TRYBE_PLAN_PRICE.month} a month, first charged on ${when}. Your TRYBE brands, messages and records come with you.`
}

/** Sample members for the team's preview (no Stripe call is made). */
export function samplePlans(nowMs: number = Date.now()): Array<{ id: string; label: string; plan: CancelPlan }> {
  const now = Math.floor(nowMs / 1000)
  const base = { amountUsd: 99, interval: 'month' as const, cancelAtPeriodEnd: false, switchToPlusAt: null, canSwitchToPlus: true }
  return [
    { id: 'pro_week', label: 'Pro, free week', plan: { ...base, kind: 'pro', status: 'trialing', trialEnd: now + 5 * DAY, periodEnd: now + 5 * DAY } },
    { id: 'pro_paying', label: 'Pro, paying', plan: { ...base, kind: 'pro', status: 'active', trialEnd: null, periodEnd: now + 20 * DAY } },
    { id: 'pro_cancelled', label: 'Pro, cancelled', plan: { ...base, kind: 'pro', status: 'active', trialEnd: null, periodEnd: now + 20 * DAY, cancelAtPeriodEnd: true } },
    { id: 'pro_switching', label: 'Pro, moving to Plus', plan: { ...base, kind: 'pro', status: 'active', trialEnd: null, periodEnd: now + 20 * DAY, switchToPlusAt: now + 20 * DAY } },
    { id: 'plus_trial', label: 'Plus, free trial', plan: { ...base, kind: 'plus', amountUsd: TRYBE_PLAN_PRICE.month, status: 'trialing', trialEnd: now + 2 * DAY, periodEnd: now + 2 * DAY, canSwitchToPlus: false } },
    { id: 'plus_kept', label: 'Plus at an older $24', plan: { ...base, kind: 'plus', amountUsd: 24, status: 'active', trialEnd: null, periodEnd: now + 12 * DAY, canSwitchToPlus: false } },
  ]
}
