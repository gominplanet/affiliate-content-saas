// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE BILLING REVIEW OF 2026-12-07, HELD. Each check is one thing a member hit
// as wrong: a TRYBE MVP Plus cancel that never closed the plan, a declined
// repeat free week left open unpaid, "$0 today" said to an account the
// checkout charged, a second subscription started before the first one's
// webhook landed, Pro for $0 in a TRYBE trial, allowances counted from the
// 1st instead of the plan's own month, and a usage page with none of TRYBE
// MVP Plus's limits. Pure functions run; routes are read as source.

import { readFileSync } from 'node:fs'
import { trybeTrialAtCheckout, plusCountWindow, paidLeftWords, TRYBE_NO_TRIAL_CTA, TRYBE_NO_TRIAL_UNDER_BUTTON, TRYBE_TRIAL_ONCE, TRYBE_PLAN_PRICE } from '../lib/trybe-plan'
import { trybePlanColumns, trybeTrialHadBefore } from '../lib/trybe-plan-server'
import { liveSubscriptionForEmail, SIGNUP_DECLINED_WORDS, UNLINKED_SUBSCRIPTION_WORDS } from '../lib/stripe'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 300)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[–—]| - /

const W = read('app/api/stripe/webhook/route.ts')
const CO = read('app/api/stripe/checkout/route.ts')
const TC = read('app/api/stripe/trybe-checkout/route.ts')
const PV = read('app/api/stripe/preview-upgrade/route.ts')
const PS = read('app/api/stripe/plan-status/route.ts')
const B = read('app/(dashboard)/billing/page.tsx')
const BTN = read('components/trybe/TrybePlanButton.tsx')
const R = read('app/api/labs/trybe/route.ts')
const U = read('app/api/usage/summary/route.ts')
const SRV = read('lib/trybe-plan-server.ts')

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

async function main() {
  // ── 2. A probe that failed is never kept as "no columns" ──
  {
    const answers: Array<{ error: { code?: string; message: string } | null }> = [
      { error: { code: '42703', message: 'column integrations.trybe_plan does not exist' } },
      { error: { code: '', message: 'TypeError: fetch failed' } },
      { error: null },
    ]
    let i = 0
    const db: Any = { from: () => ({ select: () => ({ limit: async () => answers[Math.min(i++, answers.length - 1)] }) }) }
    const missing = await trybePlanColumns(db)
    const transient = await trybePlanColumns(db)
    const healthy = await trybePlanColumns(db)
    check('the plan columns: missing reads no, a dropped connection reads yes and is asked again, a yes is kept', missing === false && transient === true && healthy === true && i === 3, { missing, transient, healthy, i })
  }
  const del = W.slice(W.indexOf("if (event.type === 'customer.subscription.deleted')"), W.indexOf("if (event.type === 'invoice.payment_failed')"))
  check('a cancel always closes TRYBE MVP Plus: no probe in front of it, only a missing column lets it pass',
    !/trybePlanColumns/.test(del) && /update\(\{ trybe_plan: null, trybe_plan_status: endedStatus \}\)/.test(del) && /if \(tErr && !missingPlanColumn\(tErr\)\) return releaseAndRetry/.test(del))

  // ── 3. A repeat free week or trial whose charge was declined opens nothing ──
  check('a declined repeat free week or trial is cancelled, in both helpers', (W.match(/const d = await cancelDeclinedSignup\(stripe, sub\.id, o\.userId, status\)/g) || []).length === 2 && /stripe\.subscriptions\.cancel\(subId, \{ cancellation_details: \{ comment: SIGNUP_DECLINED_WORDS \} \}\)/.test(W))
  check('Pro is granted at checkout only when paid for or in its free days', /const granted = GRANTED_AT_SIGNUP\.has\(week\.status\)/.test(W) && /\.\.\.\(granted \? \{ tier \} : \{\}\)/.test(W) && /const GRANTED_AT_SIGNUP = new Set\(\['active', 'trialing'\]\)/.test(W))
  check('TRYBE MVP Plus never opens unpaid: at checkout, and on a subscription event that was not open before',
    /trybe_plan_status: UNPAID_STATUSES\.has\(tStatus\) \? 'incomplete' : tStatus/.test(W) && /trybe_plan_status: planStatus,/.test(W) && /if \(!curErr && !\(cur\?\.stripe_subscription_id === sub\.id && trybePlanOf\(cur\) != null\)\) planStatus = 'incomplete'/.test(W))
  check('Billing says why no plan started, instead of waiting for one', /signupDeclined/.test(PS) && /String\(r\.reason \|\| ''\)\.includes\(SIGNUP_DECLINED_WORDS\)/.test(PS) && /No plan was started: \{signupDeclined\}/.test(B) && /realTier !== 'admin' && !signupDeclined/.test(B))
  check('the declined words say what happened, with no dashes', /declined/.test(SIGNUP_DECLINED_WORDS) && /nothing was charged/.test(SIGNUP_DECLINED_WORDS) && !DASH.test(SIGNUP_DECLINED_WORDS))

  // ── 4 and B. One trial per creator, and the button says what checkout does ──
  check('the trial: monthly, unless this account or email had one; a former customer is no longer refused it',
    trybeTrialAtCheckout({ interval: 'month', hadTrial: false }) && !trybeTrialAtCheckout({ interval: 'month', hadTrial: true }) && !trybeTrialAtCheckout({ interval: 'year', hadTrial: false }))
  {
    const db = (rows: { byUser?: unknown[]; byEmail?: unknown[]; error?: boolean }): Any => ({
      from: () => ({ select: () => ({ eq: (col: string) => ({ limit: async () => (rows.error ? { data: null, error: { message: 'x' } } : { data: col === 'user_id' ? rows.byUser ?? [] : rows.byEmail ?? [], error: null }) }) }) }),
    })
    const a = await trybeTrialHadBefore(db({ byUser: [{ user_id: 'u' }] }), { userId: 'u', email: 'A@x.com' })
    const b = await trybeTrialHadBefore(db({ byEmail: [{ user_id: 'v' }] }), { userId: 'u', email: 'A@x.com' })
    const c = await trybeTrialHadBefore(db({}), { userId: 'u', email: 'A@x.com' })
    const d = await trybeTrialHadBefore(db({ error: true }), { userId: 'u', email: 'A@x.com' })
    check('a trial before, on this account or this email, is found; none, or an unreadable table, is not', a && b && !c && !d, { a, b, c, d })
  }
  check('checkout and its GET ask the same rule', /export async function GET\(\)/.test(TC) && /trybeTrialAtCheckout\(\{ interval: 'month', hadTrial \}\)/.test(TC) && /const trial = trybeTrialAtCheckout\(\{ interval, hadTrial \}\)/.test(TC) && !/trybeTrialAtCheckout\(\{ interval, customerId \}\)/.test(TC))
  check('the button asks the server and says the charged words when there is no trial',
    /fetch\('\/api\/stripe\/trybe-checkout', \{ redirect: 'manual'/.test(BTN) && /trial \? TRYBE_TRIAL_CTA : TRYBE_NO_TRIAL_CTA/.test(BTN) && /trial \? `\$\{TRYBE_TRIAL_UNDER_BUTTON\} \$\{TRYBE_TRIAL_ONCE\}` : TRYBE_NO_TRIAL_UNDER_BUTTON/.test(BTN))
  check('the charged words name the price and never say $0', TRYBE_NO_TRIAL_UNDER_BUTTON.includes(`$${TRYBE_PLAN_PRICE.month}`) && !/\$0/.test(TRYBE_NO_TRIAL_UNDER_BUTTON + TRYBE_NO_TRIAL_CTA) && ![TRYBE_NO_TRIAL_UNDER_BUTTON, TRYBE_NO_TRIAL_CTA, TRYBE_TRIAL_ONCE].some((x) => DASH.test(x)))
  check('the Terms say the same rule: one trial per creator, card or email', /One free trial per creator: a card or email address that already had one is\s+charged on the day it subscribes\./.test(read('app/terms/page.tsx')))

  // ── 5. No second subscription before the first one's webhook lands ──
  {
    const stripe = (subsBy: Record<string, string[]>, fail = false): Any => ({
      customers: { list: async () => { if (fail) throw new Error('down'); return { data: Object.keys(subsBy).map((id) => ({ id })) } } },
      subscriptions: { list: async ({ customer }: { customer: string }) => ({ data: (subsBy[customer] ?? []).map((status, n) => ({ id: `sub_${customer}_${n}`, status })) }) },
    })
    const live = await liveSubscriptionForEmail(stripe({ cus_a: ['canceled'], cus_b: ['trialing'] }), 'a@x.com')
    const none = await liveSubscriptionForEmail(stripe({ cus_a: ['canceled', 'incomplete_expired'] }), 'a@x.com')
    const down = await liveSubscriptionForEmail(stripe({}, true), 'a@x.com')
    check('a live subscription under the email is found on any customer; none, or Stripe down, lets checkout go ahead', live?.customerId === 'cus_b' && none === null && down === null, { live, none, down })
  }
  check('TRYBE checkout asks Stripe by email when nothing live is on file', /if \(!hasLiveSubscription && await liveSubscriptionForEmail\(stripe, user\.email\)\) \{\s*return NextResponse\.json\(\{ error: UNLINKED_SUBSCRIPTION_WORDS \}, \{ status: 409 \}\)/.test(TC))
  check('Pro checkout asks too, before a fresh Checkout', CO.indexOf('if (await liveSubscriptionForEmail(stripe, user.email))') > 0 && CO.indexOf('if (await liveSubscriptionForEmail(stripe, user.email))') < CO.indexOf('const session = await stripe.checkout.sessions.create('))
  check('the refusal says nothing was started, with no dashes', /No second subscription was started\./.test(UNLINKED_SUBSCRIPTION_WORDS) && !DASH.test(UNLINKED_SUBSCRIPTION_WORDS))

  // ── 6. A TRYBE trial moving to Pro is charged now, and the preview says so ──
  check('the move ends the TRYBE free days and charges Pro today', /const endsTrybeTrial = live\.status === 'trialing' && trybeIntervalOfPrice\(item\.price\?\.id\) != null/.test(CO) && /\.\.\.\((weekEnd \? \{ trial_end: weekEnd \} : )?endsTrybeTrial \? \{ trial_end: 'now' as const \} : \{\}\)/.test(CO))
  check('the preview quotes the same charge', /live\.status === 'trialing' && trybeIntervalOfPrice\(item\.price\?\.id\) != null \? \{ trial_end: 'now' \} : \{\}/.test(PV))

  // ── 7 and A. TRYBE MVP Plus counts in its own period ──
  {
    const trial = plusCountWindow({ periodStart: '2026-12-29T10:00:00.000Z', periodEnd: '2027-01-01T10:00:00.000Z', now: new Date('2026-12-31T12:00:00Z') })
    const month = plusCountWindow({ periodStart: '2027-01-01T10:00:00.000Z', periodEnd: '2027-02-01T10:00:00.000Z', now: new Date('2027-01-20T12:00:00Z') })
    const year = plusCountWindow({ periodStart: '2026-12-05T10:00:00.000Z', periodEnd: '2027-12-05T10:00:00.000Z', now: new Date('2027-03-20T12:00:00Z') })
    const none = plusCountWindow({ periodStart: null, periodEnd: null, now: new Date('2027-01-20T12:00:00Z') })
    check('the trial counts from its own first day, not the 1st, so Free’s use before it does not count', trial.startISO === '2026-12-29T10:00:00.000Z', trial)
    check('the full month counts from day 4, the first day of the billing month', month.startISO === '2027-01-01T10:00:00.000Z', month)
    check('a yearly plan counts each month of its year', year.startISO === '2027-03-05T10:00:00.000Z', year)
    check('with no period on file, the calendar month', none.startISO === '2027-01-01T00:00:00.000Z', none)
  }
  check('the TRYBE route reads the plan’s period and counts Plus from it; Free keeps the calendar month',
    /const plusWin = access === 'paid' \? plusCountWindow\(\{ periodStart: planState\.periodStart, periodEnd: planState\.periodEnd \}\) : null/.test(R)
    && /const left = await freeLeft\(admin, userId, capped\.feature, capped\.monthly, g\.plusSince\)/.test(R)
    && /freeLeft\(admin, g\.userId, PAID_CAPPED\.video_plan\.feature, caps\.scriptSets, g\.plusSince\)/.test(R)
    && /freeLeft\(admin, g\.userId, PAID_CAPPED\.suggest_reply\.feature, caps\.replies, g\.plusSince\)/.test(R)
    && /since: string = monthStartUtc\(\)/.test(R)
    && /select\('trybe_plan, trybe_plan_status, subscription_period_start, subscription_period_end'\)/.test(SRV))
  check('used up, a Plus member is told the plan’s next billing date, never the 1st', /They come back on Jan 5, or Pro has more\./.test(paidLeftWords(0, 25, 'sets of brand scripts', false, 'Jan 5')) && /when your next billing month starts/.test(paidLeftWords(0, 25, 'sets', false)) && !/the 1st/.test(paidLeftWords(0, 25, 'sets', false)))

  // ── 8. The usage page shows TRYBE MVP Plus its own limits ──
  check('usage: a Plus member gets the Video Builder, scripts, brief reads, replies and music, counted as the gates count them',
    /if \(tier === 'trial' && trybePlanOf\(ig\)\) \{/.test(U) && /editAllowance\(db, allowanceId, 'trial', 'trybe'\)/.test(U) && /plusCountWindow\(/.test(U)
    && /lifetime: false, introNote: trialing \? TRYBE_TRIAL_HOLDS : null/.test(U) && /if \(typeof used === 'number'\)/.test(U))

  // ── Hardening: invoice.payment_succeeded, the Meta value, plan-status ──
  check('every paid invoice writes the TRYBE plan and its status', /if \(tPlan\) paidTrybe = \{ plan: tPlan, status: String\(s\.status\) \}/.test(W) && /\.update\(\{ trybe_plan: paidTrybe\.plan, trybe_plan_status: paidTrybe\.status \}\)/.test(W))
  check('Meta’s fallback value is today’s TRYBE price, never $24 or $240', /TRYBE_PLAN_PRICE\[trybeInterval\]/.test(W) && !/\? 240 : 24/.test(W))
  check('plan-status answers the same fields every time, TRYBE MVP Plus included', (PS.match(/\.\.\.base/g) || []).length === 4 && /const base = \{ paying, freeWeek, freeWeekRefused, plusTrialRefused, signupDeclined, freeWeekOffered, trybePlan \}/.test(PS))

  // ── Route files export handlers only ──
  for (const [f, src] of [['webhook', W], ['checkout', CO], ['trybe-checkout', TC], ['preview-upgrade', PV], ['plan-status', PS], ['usage/summary', U], ['labs/trybe', R]] as const) {
    const bad = [...src.matchAll(/^export (?:async )?(?:function|const|let|class|type|interface) (\w+)/gm)].map((m) => m[1]).filter((n) => !['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'dynamic', 'runtime', 'maxDuration', 'revalidate'].includes(n))
    check(`${f}/route.ts exports only handlers`, bad.length === 0, bad)
  }

  if (failures.length) { console.error(`billing-fixes: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
  console.log('✅ billing-fixes: cancels close TRYBE MVP Plus, nothing opens unpaid, the trial is one per creator and said as checkout does it, no second subscription, TRYBE trials pay for Pro, Plus counts its own month, and usage shows it')
}
void main()
