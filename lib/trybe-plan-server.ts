// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// The account's TRYBE MVP Plus plan, read on the server (lib/trybe-plan). A
// database without the plan's columns yet, or a read that fails, reads as no
// plan: TRYBE MVP Free, never a paid plan granted by mistake.

import { trybePlanOf, trybePlanTrialing } from '@/lib/trybe-plan'
import { normalizeEmail } from '@/lib/creator-refund'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

export async function trybePlanFor(db: Db, userId: string): Promise<'month' | 'year' | null> {
  if (!userId) return null
  try {
    const { data, error } = await db.from('integrations').select('trybe_plan, trybe_plan_status').eq('user_id', userId).maybeSingle()
    if (error) return null
    return trybePlanOf(data as Record<string, unknown> | null)
  } catch {
    return null
  }
}

/** Whether a database refusal means the plan's columns are not there yet
 *  (migration 479): Postgres' undefined column on a read, PostgREST's schema
 *  cache miss on a write. Anything else (the network, a timeout) is not. Pure. */
export function missingPlanColumn(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false
  const msg = String(error.message || '')
  return error.code === '42703' || error.code === 'PGRST204' || (/trybe_plan/.test(msg) && /does not exist|schema cache|could not find/i.test(msg))
}

/** Whether the plan's columns exist yet. ONLY A YES IS KEPT: a probe that
 *  failed for any other reason than a missing column (a dropped connection, a
 *  timeout) used to be kept as "no columns" for the life of the server, so
 *  every TRYBE MVP Plus event there was refused, and a cancel was acknowledged
 *  without closing the plan. Such a failure now reads as yes and is asked
 *  again next time; the write that follows reports its own error. */
let columnsKnown = false
export async function trybePlanColumns(db: Db): Promise<boolean> {
  if (columnsKnown) return true
  try {
    const { error } = await db.from('integrations').select('trybe_plan').limit(1)
    if (!error) { columnsKnown = true; return true }
    return !missingPlanColumn(error)
  } catch {
    return true
  }
}

export type PlusState = {
  plan: 'month' | 'year' | null
  trialing: boolean
  trialEndsAt: string | null
  /** The subscription's current period (the 3 free days while trialing), so
   *  the allowances count from when this plan's period began. */
  periodStart: string | null
  periodEnd: string | null
}
const NO_PLAN: PlusState = { plan: null, trialing: false, trialEndsAt: null, periodStart: null, periodEnd: null }

/** The plan and whether it is in its 3 free days, and when they end (the
 *  trial's billing period end). No plan reads as none, never a trial. */
export async function trybePlanStateFor(db: Db, userId: string): Promise<PlusState> {
  if (!userId) return NO_PLAN
  try {
    const { data, error } = await db.from('integrations').select('trybe_plan, trybe_plan_status, subscription_period_start, subscription_period_end').eq('user_id', userId).maybeSingle()
    if (error) return NO_PLAN
    const row = data as Record<string, unknown> | null
    const plan = trybePlanOf(row)
    const trialing = trybePlanTrialing(row)
    return {
      plan, trialing,
      trialEndsAt: trialing ? ((row?.subscription_period_end as string | null) ?? null) : null,
      periodStart: plan ? ((row?.subscription_period_start as string | null) ?? null) : null,
      periodEnd: plan ? ((row?.subscription_period_end as string | null) ?? null) : null,
    }
  } catch {
    return NO_PLAN
  }
}

/** ONE TRIAL PER CREATOR, AT CHECKOUT (lib/trybe-plan trybeTrialAtCheckout):
 *  whether this account, or its email, already had a TRYBE MVP Plus trial in
 *  trybe_plan_trials. The card is matched by the webhook once Stripe has it.
 *  A table that cannot be read answers no: the webhook still matches the card
 *  and the email, and tells the team when it cannot. */
export async function trybeTrialHadBefore(db: Db, o: { userId: string; email: string | null | undefined }): Promise<boolean> {
  const email = normalizeEmail(o.email)
  try {
    const [byUser, byEmail] = await Promise.all([
      db.from('trybe_plan_trials').select('user_id').eq('user_id', o.userId).limit(1),
      email ? db.from('trybe_plan_trials').select('user_id').eq('email_norm', email).limit(1) : Promise.resolve({ data: [], error: null }),
    ])
    if (byUser.error || byEmail.error) return false
    return (byUser.data ?? []).length > 0 || (byEmail.data ?? []).length > 0
  } catch {
    return false
  }
}
