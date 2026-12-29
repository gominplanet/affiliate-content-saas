// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHY MEMBERS CANCEL (/admin/cancellations; Seb, 2026-12-27: "yes add it").
// The team's read of plan_cancellations (migration 508), the rows MVP's own
// cancel flow saves (lib/cancel-flow, app/api/stripe/cancel), and the rows
// the Stripe webhook saves for a cancel made in Stripe's own portal
// (lib/portal-cancel), marked as such. Pure: the words and the counts,
// nothing fetched.

import { REASONS } from './cancel-flow'

export interface CancelRow {
  id: string
  user_id: string
  plan: string
  billing_interval: string | null
  status_at_start: string | null
  reason: string | null
  note: string | null
  outcome: string
  ends_at: string | null
  created_at: string
}

/** What each outcome means, in the team's words. */
export const OUTCOME_WORDS: Record<string, string> = {
  cancelled: 'Cancelled',
  cancelled_in_stripe: 'Cancelled in Stripe\u2019s portal',
  stayed: 'Kept their plan at Before you go',
  kept: 'Undid their cancel',
  switched: 'Moved Pro to TRYBE MVP Plus',
  switch_undone: 'Undid the move to Plus',
}

export const OUTCOME_COLOR: Record<string, string> = {
  cancelled: '#DC2626',
  cancelled_in_stripe: '#B45309',
  stayed: '#16A34A',
  kept: '#16A34A',
  switched: '#7C3AED',
  switch_undone: '#2563EB',
}

export function outcomeWords(o: string): string {
  return OUTCOME_WORDS[o] ?? o
}

/** Either kind of cancel: in MVP's flow, or in Stripe's portal. */
export function isCancel(outcome: string): boolean {
  return outcome === 'cancelled' || outcome === 'cancelled_in_stripe'
}

/** Stripe's own reasons that MVP's flow does not ask. */
const STRIPE_REASON_WORDS: Record<string, string> = {
  switched_service: 'Switched to another service (asked by Stripe)',
  missing_features: 'Missing features (asked by Stripe)',
  customer_service: 'Customer service (asked by Stripe)',
  low_quality: 'Quality (asked by Stripe)',
  too_complex: 'Too hard to use (asked by Stripe)',
}

export function reasonWords(r: string | null): string {
  if (!r) return 'No reason picked'
  if (r.startsWith('stripe:')) return STRIPE_REASON_WORDS[r.slice(7)] ?? `${r.slice(7).replace(/_/g, ' ')} (asked by Stripe)`
  return REASONS.find((x) => x.id === r)?.label ?? r
}

export const PLAN_WORDS: Record<string, string> = { pro: 'Pro', plus: 'TRYBE MVP Plus' }

/** Rows from the last `days` days (all when null). */
export function inWindow<T extends Pick<CancelRow, 'created_at'>>(rows: T[], days: number | null, now = Date.now()): T[] {
  if (days == null) return rows
  const from = now - days * 86_400_000
  return rows.filter((r) => Date.parse(r.created_at) >= from)
}

/** Counts by reason, most first, each with how many ended in a cancel. */
export function byReason(rows: CancelRow[]): Array<{ reason: string | null; words: string; n: number; cancelled: number }> {
  const m = new Map<string, { reason: string | null; n: number; cancelled: number }>()
  for (const r of rows) {
    const k = r.reason ?? ''
    const cur = m.get(k) ?? { reason: r.reason, n: 0, cancelled: 0 }
    cur.n++
    if (isCancel(r.outcome)) cur.cancelled++
    m.set(k, cur)
  }
  return Array.from(m.values()).map((x) => ({ ...x, words: reasonWords(x.reason) })).sort((a, b) => b.n - a.n || a.words.localeCompare(b.words))
}

/** Counts by outcome. */
export function byOutcome(rows: CancelRow[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const r of rows) out[r.outcome] = (out[r.outcome] ?? 0) + 1
  return out
}

/** The search box: every word typed is in the email, the note, the reason or the plan. */
export function rowMatches(r: CancelRow & { email?: string | null }, q: string): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = [r.email, r.note, reasonWords(r.reason), outcomeWords(r.outcome), PLAN_WORDS[r.plan] ?? r.plan].filter(Boolean).join(' ').toLowerCase()
  return words.every((w) => hay.includes(w))
}
