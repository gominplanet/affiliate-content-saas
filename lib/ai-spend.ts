/**
 * Per-account monthly AI-spend circuit breaker.
 *
 * Sums the real AI cost (from the `ai_usage` telemetry table) an account has
 * burned in the member's CURRENT billing month (the calendar month when no
 * subscription period is on file) and compares it against the tier's
 * `monthlyAiSpendCeilingUsd`. When the account is over the ceiling, expensive
 * generation is paused with an upgrade nudge.
 *
 * This sits ON TOP of the per-feature monthly caps (postsPerMonth etc.) as a
 * hard dollar backstop — it catches:
 *   - a runaway loop / unattended "generate all" left running overnight,
 *   - uncapped internal/admin testing accounts (postsPerMonth: null), which is
 *     exactly what produced the overnight-$60 spike.
 *
 * Reads use the service-role client so RLS never hides a user's own rows from
 * the sum. The ceiling check is best-effort: if the lookup throws, we FAIL
 * OPEN (allow generation) — a telemetry hiccup must never hard-block a paying
 * user. The breaker only ever trips on a confident over-ceiling read.
 */
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { costOf, type UsageRow } from '@/lib/ai-usage'
import { TIERS, normalizeTier, proAiCeilingUsd, billingWindow, type Tier } from '@/lib/tier'
import { freeTrialWindow, freeTrialExpiredBlock, FREE_TRIAL_OVER_MESSAGE, signedUpWithoutTrial } from '@/lib/free-trial'
import { accountSignupISO } from '@/lib/free-trial-signup'
import { introCap, introStart } from '@/lib/intro-allowance'
import { integrationsRowFor } from '@/lib/intro-allowance-server'
import { allowanceOwnerOf } from '@/lib/billing-owner'
import { TRYBE_PLAN_AI_CEILING_USD, TRYBE_PLAN_NAME, trybePlanOf } from '@/lib/trybe-plan'
import { pastDueLimits, PAST_DUE_PAUSE, PLUS_PAST_DUE_PAUSE } from '@/lib/billing-alert'

/** First instant of the current calendar month, UTC, as an ISO string. */
function startOfMonthUtcIso(): string {
  const now = new Date()
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
}

/** First instant of the current UTC day, as an ISO string. */
function startOfDayUtcIso(): string {
  const now = new Date()
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString()
}

/**
 * Platform-wide AI spend for the current UTC day, in USD. This is the global
 * backstop: the per-user ceiling can't stop a coordinated flood of free-trial
 * signups (1,000 trials × $5 = $5,000) from running up an aggregate bill, so
 * spendGate also checks this when GLOBAL_DAILY_SPEND_CEILING_USD is set.
 *
 * Uses the DB-side admin_ai_cost_rollup RPC (migration 129) — a GROUP BY that
 * returns a few rows priced in TS, NOT a full-table scan. Cached in-process for
 * 60s so concurrent generations don't each re-run the platform-wide sum.
 * Returns 0 on any error (fail-open). Reads cross-user totals → service-role.
 */
let globalSpendCache: { at: number; usd: number } | null = null
const GLOBAL_SPEND_CACHE_MS = 60_000
export async function globalDailySpendUsd(): Promise<number> {
  const now = Date.now()
  if (globalSpendCache && now - globalSpendCache.at < GLOBAL_SPEND_CACHE_MS) {
    return globalSpendCache.usd
  }
  try {
    const admin = createAdminClient()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (admin as any)
      .rpc('admin_ai_cost_rollup', { p_since: startOfDayUtcIso() })
    if (error || !Array.isArray(data)) return 0
    let total = 0
    for (const r of data as UsageRow[]) total += costOf(r)
    globalSpendCache = { at: now, usd: total }
    return total
  } catch {
    return 0 // fail-open: a telemetry hiccup must never hard-block generation
  }
}

/** The platform-wide daily ceiling in USD, or null if unset (guard disabled). */
export function globalDailyCeilingUsd(): number | null {
  const raw = Number(process.env.GLOBAL_DAILY_SPEND_CEILING_USD || '')
  return Number.isFinite(raw) && raw > 0 ? raw : null
}

/**
 * Total USD of AI cost this account has incurred since the start of the
 * current calendar month. Returns 0 on any error (fail-open).
 */
export async function monthlyAiSpendUsd(userId: string, sinceISO?: string): Promise<number> {
  if (!userId) return 0
  const since = sinceISO || startOfMonthUtcIso()
  try {
    const admin = createAdminClient()

    // Fast path: the DB groups this month's rows by model (≤~20 rows back) and
    // we price the grouped token sums in TS. Cost is linear per model, so this
    // is exact parity with per-row pricing — but it never ships thousands of
    // ai_usage rows over the wire on the hot generation path. See migration 134.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: grouped, error: rpcErr } = await (admin as any)
      .rpc('user_ai_cost_rollup', { p_user: userId, p_since: since })
    if (!rpcErr && Array.isArray(grouped)) {
      let total = 0
      for (const r of grouped as UsageRow[]) total += costOf(r)
      return total
    }

    // Fallback for a pre-migration-134 DB (RPC missing): the original row scan.
    const { data, error } = await admin
      .from('ai_usage')
      .select('model, input_tokens, output_tokens, web_searches, images')
      .eq('user_id', userId)
      .gte('created_at', since)
    if (error || !data) return 0
    let total = 0
    for (const r of data as UsageRow[]) total += costOf(r)
    return total
  } catch {
    return 0 // fail-open: never hard-block on a telemetry read failure
  }
}

export interface SpendStatus {
  /** USD spent this calendar month. */
  spent: number
  /** Tier ceiling in USD, or null if the tier has no ceiling. */
  ceiling: number | null
  /** True when spent >= ceiling (and a ceiling exists). */
  exceeded: boolean
  /** Fraction 0–1 of the ceiling used (0 when no ceiling). */
  fraction: number
  tier: Tier
  /** True when a free account's trial window has closed. Counts as exceeded:
   *  an expired trial gets no more free AI from any gated route. */
  trialOver: boolean
  /** What that account reads: the trial is over, or (made since the trial
   *  ended) Pro has not been started yet. */
  trialOverMessage?: string
  /** On TRYBE MVP Plus (a paid plan on the free tier): its pause is a month's
   *  and comes back with the next billing month, never the free trial's
   *  one-off window. */
  plus?: boolean
  /** When the paused AI comes back: the next billing day ("Jan 5"), or "your
   *  next billing date" when Stripe gave no end. Said in every pause message,
   *  never "the 1st", since the ceiling counts by the billing month. */
  resetsOn: string
  /** The plan's last payment failed (lib/billing-alert pastDueLimits): new AI
   *  work is paused until it is paid, whatever is left of the ceiling. */
  pastDue?: boolean
}

/** The tier's monthly AI-spend ceiling, or null if uncapped. */
export function ceilingForTier(tier: unknown, windowStartISO?: string | null): number | null {
  const t = normalizeTier(tier)
  // Pro's is by billing month: $130 through a billing month that began before
  // the $99 drop, $75 after (lib/tier proAiCeilingUsd).
  if (t === 'pro') return proAiCeilingUsd(windowStartISO)
  const c = (TIERS[t] as { monthlyAiSpendCeilingUsd?: number | null }).monthlyAiSpendCeilingUsd
  return typeof c === 'number' ? c : null
}

/**
 * Full spend status for an account — used both by the gate (server-side
 * generation routes) and by the billing-page meter. Single round-trip.
 */
/** `own`: count on this user's own plan even when they are a team member.
 *  Only TRYBE passes it: a team member stays on their own plan there (Seb,
 *  2026-12-20; lib/team-allowance). */
export async function spendStatus(userId: string, tier: unknown, opts: { own?: boolean } = {}): Promise<SpendStatus> {
  // A TEAM MEMBER SPENDS FROM THE OWNER'S CEILING (Seb, 2026-12-20: "they are
  // going to use your allowance, not their own made up new allowance"). Their
  // AI use is recorded under the owner (lib/ai-usage), so the spend, the plan,
  // the billing month and a failed payment are all read from the owner's row.
  const billUser = opts.own ? userId : await allowanceOwnerOf(userId)
  const forOwner = billUser !== userId
  // THE CEILING COUNTS BY THE BILLING MONTH (Seb, 2026-12-20), the window every
  // other allowance counts in: a member who joined on the 20th has a month
  // from the 20th, and a pause comes back on their billing day, not the 1st.
  // A yearly plan is sliced into months from its own start (billingWindow).
  // One read gives the period, the first week and the plan; a read that fails
  // falls back to the calendar month, as billingWindow does with no period.
  const row = await integrationsRowFor(billUser)
  // The owner's row could not be read: let the work go, as every other read
  // here fails open, rather than judge the owner's account by the member's.
  if (forOwner && !row) {
    return { spent: 0, ceiling: null, exceeded: false, fraction: 0, tier: normalizeTier(tier), trialOver: false, resetsOn: 'your next billing date' }
  }
  const t = forOwner ? normalizeTier(row?.tier) : normalizeTier(tier)
  const win = billingWindow({
    periodStart: (row?.subscription_period_start as string | null | undefined) ?? null,
    periodEnd: (row?.subscription_period_end as string | null | undefined) ?? null,
  })
  let ceiling = ceilingForTier(t, win.startISO)
  // THE FIRST WEEK RUNS AT A QUARTER, dollars included (lib/intro-allowance):
  // this ceiling is what bounds what a refunded first week can cost. A yearly
  // plan has no first week (introStart answers null for it).
  if (t !== 'trial' && t !== 'admin' && ceiling != null) {
    ceiling = introCap(ceiling, introStart(row))
  }

  // THE FREE TRIAL IS ONE WINDOW, NOT A MONTH. Two leaks lived here while the
  // trial ceiling was summed per calendar month and nothing but the thumbnail,
  // photobooth and face routes asked whether the trial had ended:
  //   - a trial that spans the 1st got its $15 twice, and
  //   - an EXPIRED trial kept every text route (captions, scripts, the
  //     assistant, pin copy...) at $15 a month for as long as the account
  //     existed, which with a paid video ad buying signups is the leak that
  //     scales with every abandoned account.
  // So a trial sums its spend from signup, and an expired trial is exceeded.
  // An unreadable signup date keeps the calendar month and never expires, as
  // freeTrialWindow promises: a lookup failure must not lock an account.
  let since: string | undefined = t === 'trial' ? undefined : win.startISO
  let trialOver = false
  let trialOverMessage: string | undefined
  // TRYBE MVP Plus (lib/trybe-plan): a paid plan on a free tier. Its ceiling is a
  // billing month's (the 3 free days, then each month of the plan, as
  // lib/trybe-plan plusCountWindow counts its allowances), above what full use
  // of its allowances costs, never the free account's one-off window.
  const onTrybePlan = t === 'trial' && trybePlanOf(row) != null
  if (onTrybePlan) {
    ceiling = TRYBE_PLAN_AI_CEILING_USD
    since = win.startISO
  }
  if (t === 'trial' && !onTrybePlan) {
    const signupISO = await accountSignupISO(billUser)
    // A team member joins free and works on the owner's Pro account. With no
    // trial for accounts made since NO_TRIAL_FROM, their own free window is
    // zero days, so without this every AI call a new team member made would
    // read as a trial that had already ended.
    const teamMember = signupISO != null && signedUpWithoutTrial(signupISO)
      && (await allowanceOwnerOf(billUser)) !== billUser
    if (signupISO && !teamMember) {
      since = freeTrialWindow(signupISO).startISO
      const block = freeTrialExpiredBlock({ tier: t, signupISO })
      trialOver = block != null
      trialOverMessage = block ?? undefined
    }
  }

  // A PAID PLAN WHOSE CARD FAILED IS LIMITED UNTIL IT IS PAID (Seb,
  // 2026-12-20). Read from the same row; a row that could not be read limits
  // nobody, as every other read here fails open.
  // TRYBE MVP Plus too (Seb, 2026-12-20: "The cards that are failed should be
  // paused to any card"): its own status, on the same row.
  const pastDue = pastDueLimits({
    tier: t,
    status: (row?.subscription_status as string | null | undefined) ?? null,
    trybePlan: (row?.trybe_plan as string | null | undefined) ?? null,
    trybePlanStatus: (row?.trybe_plan_status as string | null | undefined) ?? null,
  })

  const spent = await monthlyAiSpendUsd(billUser, since)
  const exceeded = trialOver || pastDue || (ceiling != null && spent >= ceiling)
  const fraction = trialOver ? 1 : ceiling != null && ceiling > 0 ? Math.min(1, spent / ceiling) : 0
  return { spent, ceiling, exceeded, fraction, tier: t, trialOver, trialOverMessage, plus: onTrybePlan, resetsOn: win.resetLabel, pastDue }
}

/**
 * Gate helper for generation routes. Returns `{ allowed: false, ... }` only
 * when the account is confidently over its ceiling; otherwise allows.
 * Fails open on any error (monthlyAiSpendUsd already returns 0 on failure).
 */
export async function checkSpendCeiling(
  userId: string,
  tier: unknown,
  opts: { own?: boolean } = {},
): Promise<{ allowed: boolean; status: SpendStatus }> {
  const status = await spendStatus(userId, tier, opts)
  return { allowed: !status.exceeded, status }
}

/**
 * Which plan the spend pause offers. ONLY THE TWO PLANS ON SALE: the blog
 * ladder in nextTierFor sent a free account nowhere ("contact support") and a
 * legacy Creator account to Studio, a plan nobody can buy. Free goes to Amazon,
 * everything below Pro goes to Pro, Pro and admin have nowhere to go.
 */
export function spendUpgradeFor(tier: unknown): { tier: Tier; label: string; limit: number | null } | null {
  const t = normalizeTier(tier)
  if (t === 'pro' || t === 'admin') return null
  // Pro is the one plan on sale (2026-10-18).
  const to: Tier = 'pro'
  // limit stays null: the ceiling is dollars, and dollars never reach the user.
  return { tier: to, label: TIERS[to].label, limit: null }
}

/**
 * Drop-in gate for any expensive generation route. Returns a ready-to-return
 * 403 NextResponse when the account is over its monthly AI-spend ceiling, or
 * `null` to proceed. Usage at the top of a POST handler, right after the tier
 * is known:
 *
 *   const gate = await spendGate(userId, tier)
 *   if (gate) return gate
 *
 * Fails open (returns null) on any telemetry error — never hard-blocks on a
 * read failure. Keep the gate AFTER auth but BEFORE the model call.
 */
/** `counted`: an allowance the caller already counted, TRYBE MVP Free's few sets
 *  of brand scripts a month (lib/trybe-free FREE_CAPPED). An account with no
 *  plan reads as an ended trial, which would refuse them; only the platform-wide
 *  daily backstop applies to it. NEVER FOR TRYBE MVP PLUS (2026-12-16): its
 *  counted sets and brief reads also pass its monthly ceiling, so what a Plus
 *  member can cost in a month has a real top, below the $39 they pay. */
export async function spendGate(userId: string, tier: unknown, opts: { counted?: boolean; own?: boolean } = {}): Promise<NextResponse | null> {
  if (!userId) return null

  // Platform-wide daily backstop (off unless GLOBAL_DAILY_SPEND_CEILING_USD is
  // set). Catches a coordinated trial-signup flood that the per-user ceiling
  // can't — admins are exempt so the operator can still work past a paused day.
  const globalCeiling = globalDailyCeilingUsd()
  if (globalCeiling != null && normalizeTier(tier) !== 'admin') {
    const globalSpent = await globalDailySpendUsd()
    if (globalSpent >= globalCeiling) {
      return NextResponse.json({
        error: 'Generation is paused for a short while due to unusually high platform-wide demand. Please try again later. Your usage limits are unaffected.',
        limitReached: true,
        cap: 'global',
      }, { status: 503 })
    }
  }

  if (opts.counted) return null

  // `own`: TRYBE, where a team member stays on their own plan (spendStatus).
  const status = await spendStatus(userId, tier, { own: opts.own })
  if (!status.exceeded) return null
  // A failed payment is said as one, with the card to update, never as a
  // ceiling reached or an upgrade to buy.
  if (status.pastDue) {
    return NextResponse.json({ error: status.plus ? PLUS_PAST_DUE_PAUSE : PAST_DUE_PAUSE, limitReached: true, cap: 'past_due', currentTier: status.tier, upgrade: null }, { status: 403 })
  }
  const next = spendUpgradeFor(status.tier)
  // NEVER surface the underlying AI cost/ceiling to the user — no dollars, no
  // "AI usage", no spend object. Keep the pause message about generation only.
  // A TRIAL NEVER "COMES BACK": its window is one-off, so saying so
  // promised free AI that was never coming back.
  // TRYBE MVP PLUS IS PAID BY THE MONTH, so its pause does come back with its
  // next billing month, and it never reads as a free trial that ran out.
  if (status.plus && !status.trialOver) {
    return NextResponse.json({
      error: `MVP has paused AI writing on your ${TRYBE_PLAN_NAME} account until ${status.resetsOn}. ${next ? `${next.label} writes more each month.` : ''}`.trim(),
      limitReached: true,
      cap: 'spend',
      currentTier: status.tier,
      upgrade: next,
    }, { status: 403 })
  }
  if (status.tier === 'trial') {
    return NextResponse.json({
      error: status.trialOver
        ? (status.trialOverMessage ?? FREE_TRIAL_OVER_MESSAGE)
        : `You have used the free AI on this trial. ${next ? `Upgrade to ${next.label} to keep making designs.` : 'Upgrade to keep making designs.'}`,
      limitReached: true,
      cap: status.trialOver ? 'trial' : 'spend',
      currentTier: status.tier,
      upgrade: next,
    }, { status: 403 })
  }
  return NextResponse.json({
    error:
      `Generation is paused on this account for now. It comes back on ${status.resetsOn}. ` +
      `${next ? `Upgrade to ${next.label} for a higher monthly limit.` : 'Contact support if you need it raised sooner.'}`,
    limitReached: true,
    cap: 'spend',
    currentTier: status.tier,
    upgrade: next,
  }, { status: 403 })
}
