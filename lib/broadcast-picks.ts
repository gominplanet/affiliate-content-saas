// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// PICK PEOPLE, ONE BY ONE (Seb, 2026-12-20: "i want to be able to choose the
// users who get it.. by check boxes"). The broadcast tool's segments mail a
// whole plan at once; this is the list behind its "Pick people" audience:
// every account, what plan it is on now, whether it left a paid plan, and
// whether it can be mailed at all.
//
// THE SERVER DECIDES WHO IS MAILED. The page sends back user ids, never
// addresses, and /api/admin/broadcast looks each id up again at send time: an
// account that unsubscribed between loading the list and pressing send is
// skipped and counted as skipped, never mailed.
//
// Pure: no imports, so the page and the route read the same rules.

/** What an account is on now, as the list shows it. Creator, Studio and the
 *  Amazon plan are no longer sold, so they are "older" plans here and Creator
 *  and Studio are never named (CLAUDE.md). The Amazon plan is told apart
 *  because TRYBE gives it a preview, not TRYBE MVP Free. */
export type PickPlan = 'pro' | 'plus' | 'free' | 'older' | 'olderPreview'

export const PICK_PLAN_LABEL: Record<PickPlan, string> = {
  pro: 'Pro',
  plus: 'TRYBE MVP Plus',
  free: 'No plan (TRYBE MVP Free)',
  older: 'Older paid plan',
  olderPreview: 'Older Amazon plan',
}

/** What the account can open in TRYBE today (lib/labs-preview trybeAccess):
 *  everyone has at least TRYBE MVP Free except the old Amazon plan, which has
 *  a preview to browse brands. Said on its row, so an email that says "it is
 *  already on your account" is not sent there unread. */
export const PICK_PLAN_TRYBE: Record<PickPlan, string> = {
  pro: 'All of TRYBE',
  plus: 'TRYBE MVP Plus',
  free: 'TRYBE MVP Free',
  older: 'TRYBE MVP Free',
  olderPreview: 'TRYBE preview only',
}

/** Subscription states that mean a paid plan ended (lib/billing-alert
 *  ENDED_UNPAID included). */
const ENDED = new Set(['canceled', 'canceled_unpaid', 'unpaid', 'incomplete_expired'])
/** TRYBE MVP Plus states that mean the plan is on (lib/trybe-plan OPEN). */
const PLUS_OPEN = new Set(['active', 'trialing', 'past_due'])

export type PlanRow = {
  tier?: string | null
  subscription_status?: string | null
  trybe_plan?: string | null
  trybe_plan_status?: string | null
}

/** The plan an account is on now. Admin is never asked: it is not in the list. */
export function pickPlanOf(row: PlanRow | null | undefined): PickPlan {
  const tier = String(row?.tier ?? 'trial')
  if (tier === 'pro' || tier === 'growth') return 'pro'
  if (tier === 'amazon') return 'olderPreview'
  if (tier === 'creator' || tier === 'studio' || tier === 'starter') return 'older'
  const plus = (row?.trybe_plan === 'month' || row?.trybe_plan === 'year') && PLUS_OPEN.has(String(row?.trybe_plan_status ?? ''))
  return plus ? 'plus' : 'free'
}

/** An account with no paid plan now that had one: MVP's own subscription or
 *  TRYBE MVP Plus ended. */
export function leftPaidPlan(row: PlanRow | null | undefined): boolean {
  if (pickPlanOf(row) !== 'free') return false
  return ENDED.has(String(row?.subscription_status ?? '')) || ENDED.has(String(row?.trybe_plan_status ?? ''))
}

/** One row of the list. `usedTrybe` is null when it could not be read, so the
 *  page never says "never used TRYBE" about an account it did not check. */
export type Person = {
  id: string
  email: string
  name: string | null
  plan: PickPlan
  leftPaid: boolean
  optOut: boolean
  confirmed: boolean
  joined: string | null
  lastSignIn: string | null
  usedTrybe: boolean | null
}

/** Can this person be mailed from the list? Unsubscribed people never are. */
export const pickable = (p: Pick<Person, 'optOut' | 'email'>): boolean => !p.optOut && !!p.email

/** The most ids one send takes. Well past MVP's size; a ceiling so a bad
 *  request cannot ask the server to walk an unbounded list. */
export const MAX_PICKED = 5000

/** The sender names the broadcast may use. The address is always MVP's own
 *  (EMAIL_FROM); only the name people see in their inbox changes. TRYBE MVP is
 *  MVP's own name for its TRYBE feature, never TRYBE the company. */
export const FROM_NAMES = ['MVP Affiliate', 'TRYBE MVP'] as const
export type FromName = (typeof FROM_NAMES)[number]
export const fromNameOf = (raw: unknown): FromName =>
  (FROM_NAMES as readonly string[]).includes(String(raw)) ? (raw as FromName) : 'MVP Affiliate'

/** "Name <address>" with MVP's own address and the chosen name. */
export function fromHeader(name: FromName, envFrom: string | undefined | null): string {
  const base = (envFrom || '').trim() || 'MVP Affiliate <noreply@mvpaffiliate.io>'
  const addr = (base.match(/<([^>]+)>/)?.[1] ?? base).trim()
  return `${name} <${addr}>`
}

/** The first name for {first_name}: the first word of the name on the
 *  account, or "there" ("Hi there,") when there is none worth using. */
export function firstNameOf(fullName: unknown): string {
  const first = String(fullName ?? '').trim().split(/\s+/)[0] ?? ''
  if (!first || first.length > 30 || !/\p{L}/u.test(first) || /[@<>{}]/.test(first)) return 'there'
  return first === first.toLowerCase() ? first.charAt(0).toUpperCase() + first.slice(1) : first
}

/** Fill the {first_name} merge tag. */
export const personalize = (text: string, firstName: string): string => text.replace(/\{first_name\}/g, firstName)
