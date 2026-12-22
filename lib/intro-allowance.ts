// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE FIRST WEEK RUNS AT A QUARTER (Seb, 2026-10-18).
//
// Every new member starts on Pro with the whole product open. The first week
// is the free week on the monthly plan (lib/guarantee, Seb 2026-10-19), and
// before it a 7-day refund: either way a full month of allowances in that
// week would be a month of AI for nothing. So for the first 7 days each
// monthly allowance is a quarter of its full amount, and the rest opens on
// day 8, which is also when a free week is charged. The billing month is not shortened: on day 8 the member has
// the full allowance for the same month, less what they already used. Since
// 2026-12-22 (Seb: "count the free week in the first month") that is what the
// counters do: the first paid month is written as starting on the free week's
// first day (lib/billing-period-heal allowancePeriodOf), where before Stripe's
// day 8 start made it a fresh month with the week's quarter on top.
//
// Only subscriptions that start after the trial ended (lib/free-trial
// NO_TRIAL_FROM) are affected. Every member from before keeps what they had,
// and a member whose start date was never recorded (no migration 439, or no
// subscription event yet) is never held back by a date we could not read.

import { FREE_WEEK_DAYS } from '@/lib/guarantee'
import { NO_TRIAL_FROM } from '@/lib/free-trial'

/** How long the quarter allowances last: the free week. */
export const INTRO_DAYS = FREE_WEEK_DAYS
/** The share of each monthly allowance open during those days. */
export const INTRO_SHARE = 0.25

const DAY_MS = 24 * 60 * 60 * 1000

/** When the full allowances open for this member, or null when they already
 *  have them (an older member, a start we never recorded). Pure. */
export function introEndsAt(subscribedAtISO: string | null | undefined, now: Date = new Date()): Date | null {
  const t = Date.parse(String(subscribedAtISO ?? ''))
  if (!Number.isFinite(t) || t < Date.parse(NO_TRIAL_FROM)) return null
  const end = t + INTRO_DAYS * DAY_MS
  return end > now.getTime() ? new Date(end) : null
}

/** The start date the first-week quarter counts from, read off the member's
 *  integrations row, or null when the quarter does not apply.
 *
 *  YEARLY MEMBERS GET THE FULL MONTH FROM DAY 1 (Seb, 2026-12-20). A yearly
 *  plan is charged at signup and has no free week, so there is no week to
 *  protect. Yearly is read from the billing period's own length (a yearly
 *  period runs about 365 days, a monthly one about 30, the free week 7), so
 *  no new column is needed and a monthly member who moves to yearly is
 *  covered from the change. Pure. */
export function introStart(row: unknown): string | null {
  if (!row || typeof row !== 'object') return null
  const r = row as { subscribed_at?: unknown; subscription_period_start?: unknown; subscription_period_end?: unknown; subscription_status?: unknown; tier?: unknown }
  const s = Date.parse(String(r.subscription_period_start ?? ''))
  const e = Date.parse(String(r.subscription_period_end ?? ''))
  if (Number.isFinite(s) && Number.isFinite(e) && e - s > YEARLY_PERIOD_MIN_DAYS * DAY_MS) return null
  const sub = typeof r.subscribed_at === 'string' && r.subscribed_at ? r.subscribed_at : null
  // A PAID PLAN IN ITS FREE DAYS STARTS ITS FIRST WEEK WITH THEM. A TRYBE MVP
  // Plus member who moves to Pro gets Pro's free week (lib/plus-pro-week;
  // Seb, 2026-12-20), but the start kept on file is their Plus start, weeks
  // before, so the week would run at full allowances. While a paid tier is
  // trialing, the trial's own start counts when it is the later one. A Plus
  // trial (tier 'trial') is not this: its allowances are its own.
  const tier = String(r.tier ?? '')
  if (r.subscription_status === 'trialing' && tier && tier !== 'trial' && tier !== 'admin' && Number.isFinite(s)) {
    const had = sub ? Date.parse(sub) : NaN
    if (!Number.isFinite(had) || s > had) return new Date(s).toISOString()
  }
  return sub
}

/** A billing period longer than this is a yearly plan. */
export const YEARLY_PERIOD_MIN_DAYS = 60

/** Is this member inside their first week? Pure. */
export function introActive(subscribedAtISO: string | null | undefined, now: Date = new Date()): boolean {
  return introEndsAt(subscribedAtISO, now) !== null
}

/** The allowance in force: a quarter during the first week, rounded down but
 *  never below 1 (a cap of 1 would otherwise read as switched off). Unlimited
 *  and switched-off allowances are left as they are. Pure. */
export function introCap(cap: number | null, subscribedAtISO: string | null | undefined, now: Date = new Date()): number | null {
  if (cap === null || cap <= 0) return cap
  if (!introActive(subscribedAtISO, now)) return cap
  return Math.max(1, Math.floor(cap * INTRO_SHARE))
}

/** A cap message with the first-week sentence after it while the member is in
 *  their first week, so "all 37 clips" never reads as the month's number. Pure. */
export function withIntroNote(message: string, subscribedAtISO: string | null | undefined, now: Date = new Date()): string {
  const note = introNote(subscribedAtISO, now)
  return note ? `${message} ${note}` : message
}

/** The sentence a member reads when a first-week allowance runs out, so a
 *  lower number never looks like a fault. */
export function introNote(subscribedAtISO: string | null | undefined, now: Date = new Date()): string | null {
  const end = introEndsAt(subscribedAtISO, now)
  if (!end) return null
  return `Your first ${INTRO_DAYS} days run at a quarter of each monthly allowance. The rest opens on ${end.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}.`
}
