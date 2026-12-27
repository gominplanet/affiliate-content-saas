// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// MVP's own cancel flow (lib/cancel-flow, app/api/stripe/cancel,
// components/billing/PlanCancelCard): every line on the card and in Before
// you go is true for the member's plan, the price box shows only when the
// member really pays less, the Pro to TRYBE MVP Plus move keeps Pro to the
// end of what was paid, and the webhook lowers the tier only when Stripe
// says the plan now bills Plus.

import { readFileSync, existsSync } from 'node:fs'
import {
  cancelFlowFor, planLine, planChip, keptPrice, keepList, endsList, reasonsFor, reasonHelp,
  cancelledWords, switchedWords, samplePlans, cleanNote, isReasonId, endsAt, REASONS, type CancelPlan,
} from '../lib/cancel-flow'
import { PRO_CAPS } from '../lib/tier'
import { subCancelling, subCancelAt } from '../lib/sub-cancel'
import { byReason, byOutcome, inWindow, outcomeWords, reasonWords, rowMatches, type CancelRow } from '../lib/cancel-reasons-report'

const fails: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) fails.push(name) }

const NOW = Date.UTC(2026, 11, 25, 12, 0, 0)
const now = Math.floor(NOW / 1000)
const DAY = 86_400
const base: CancelPlan = { kind: 'pro', interval: 'month', status: 'active', amountUsd: 99, trialEnd: null, periodEnd: now + 20 * DAY, cancelAtPeriodEnd: false, switchToPlusAt: null, canSwitchToPlus: true }
const week: CancelPlan = { ...base, status: 'trialing', trialEnd: now + 5 * DAY, periodEnd: now + 5 * DAY }
const plus: CancelPlan = { ...base, kind: 'plus', amountUsd: 39, canSwitchToPlus: false }

// Who sees it.
check('the team always sees the flow', cancelFlowFor('admin'))
check('open to every member (Seb, 2026-12-25: "open it to all")', cancelFlowFor('pro') && cancelFlowFor('trial'))

// The line on the card.
const wl = planLine(week, NOW)
check(`free week: days left, first payment, then monthly, cancel before (${wl})`, wl === '5 days left. Your first payment of $99 is on December 30, then $99 a month. Cancel before then and you won\u2019t be charged.')
check('one day left says day', planLine({ ...week, trialEnd: now + 3600 }, NOW).startsWith('1 day left.'))
check('paying: the next payment', planLine(base, NOW) === 'Your next payment of $99 is on January 14, 2027.')
check('cancelled while paying: stays on until the paid time ends', planLine({ ...base, cancelAtPeriodEnd: true }, NOW) === 'Cancelled. Pro stays on until January 14, 2027. Nothing more is charged.')
check('cancelled in the free week: nothing is charged', planLine({ ...week, cancelAtPeriodEnd: true }, NOW) === 'You cancelled, so nothing is charged. Your free week ends December 30.')
check('Plus says free trial, not free week', planLine({ ...plus, status: 'trialing', trialEnd: now + 2 * DAY, cancelAtPeriodEnd: true }, NOW).includes('free trial'))
check('moving to Plus: Pro until the day, then $39', planLine({ ...base, switchToPlusAt: base.periodEnd }, NOW) === 'Pro stays on until January 14, 2027. Then TRYBE MVP Plus starts at $39 a month, first charged that day.')
check('a failed payment points at Card and invoices', planLine({ ...base, status: 'past_due' }, NOW).includes('Card and invoices'))
check('a yearly plan says a year', planLine({ ...week, interval: 'year', amountUsd: 990 }, NOW).includes('then $990 a year'))
check('chips: free week, cancelled, moving, payment failed', planChip(week).words === 'Free week' && planChip({ ...base, cancelAtPeriodEnd: true }).words === 'Cancelled' && planChip({ ...base, switchToPlusAt: now }).words.startsWith('Moving to') && planChip({ ...base, status: 'past_due' }).words === 'Payment failed')
check('the plan ends at the free week\u2019s end, else the paid time\u2019s end', endsAt(week) === week.trialEnd && endsAt(base) === base.periodEnd)

// The price box: only when the member really pays less.
check('no kept price for Pro at $99 (everyone pays it)', keptPrice(base) === null)
check('no kept price for Pro at an older $199', keptPrice({ ...base, amountUsd: 199 }) === null)
check('no kept price for Pro yearly at $990', keptPrice({ ...base, interval: 'year', amountUsd: 990 }) === null)
const k24 = keptPrice({ ...plus, amountUsd: 24 })
check('Plus at $24 shows $24 against today\u2019s $39', !!k24 && k24.yours.amountUsd === 24 && k24.today.amountUsd === 39 && k24.today.interval === 'month')
check('Plus at $45 pays more than today, so no box', keptPrice({ ...plus, amountUsd: 45 }) === null)
check('Plus at $39 is today\u2019s price, so no box', keptPrice(plus) === null)
check('Plus yearly at $240 counts as $20 a month, so the box shows', !!keptPrice({ ...plus, interval: 'year', amountUsd: 240 }))

// You keep / Ends with your plan.
const kw = keepList(week, NOW)
check('free week keeps: no charge with the day', kw[0] === 'No charge. Your free week ends December 30.')
check('paying keeps: the plan to its end, nothing more charged', keepList(base, NOW)[0] === 'Pro until January 14, 2027. Nothing more is charged.')
check('everyone keeps TRYBE MVP Free with its real numbers', kw.some((x) => x.startsWith('TRYBE MVP Free:') && x.includes('20 requests a day') && x.includes('3 sets of brand scripts')))
check('Pro keeps its WordPress posts; Plus is not told about WordPress', kw.some((x) => x.includes('WordPress')) && !keepList(plus, NOW).some((x) => x.includes('WordPress')))
const ends = endsList(base)
check('Pro\u2019s ends list uses Pro\u2019s own numbers', ends[0].startsWith(`${PRO_CAPS.postsPerMonth} new blog posts a month`) && ends.some((x) => x.includes(`${PRO_CAPS.pinsPerMonth} pins`)))
check('Plus\u2019s ends list names its scripts and requests', endsList(plus).some((x) => x.includes('500 brand scripts')) && endsList(plus).some((x) => x.includes('200 a day')))

// Reasons and their help lines.
check('only Pro is asked "I only use TRYBE"', reasonsFor('pro').some((r) => r.id === 'only_trybe') && !reasonsFor('plus').some((r) => r.id === 'only_trybe'))
check('every plan has Other last', reasonsFor('pro').slice(-1)[0].id === 'other' && reasonsFor('plus').slice(-1)[0].id === 'other')
check('too expensive on Pro offers TRYBE MVP Plus', reasonHelp('too_expensive', base)?.kind === 'switch')
check('only TRYBE on Pro offers TRYBE MVP Plus', reasonHelp('only_trybe', week)?.kind === 'switch')
check('no Plus offer when the move is not possible', reasonHelp('too_expensive', { ...base, canSwitchToPlus: false }) === null)
check('no offer to a Plus member who finds it too expensive', reasonHelp('too_expensive', plus) === null)
const cc = reasonHelp('cant_connect', plus)
check('could not connect points at a help request', !!cc && cc.kind === 'link' && cc.href === '/support')
const nr = reasonHelp('no_results', base)
check('no results points at the free guide', !!nr && nr.kind === 'link' && nr.href === '/freeguide')
check('not using it and Other offer nothing', reasonHelp('not_using', base) === null && reasonHelp('other', base) === null && reasonHelp(null, base) === null)
check('reasons are checked', isReasonId('too_expensive') && !isReasonId('pause') && !isReasonId(3))
check('a note is trimmed and kept short', cleanNote('  a   b  ') === 'a b' && (cleanNote('x'.repeat(400)) || '').length === 300 && cleanNote('   ') === null && cleanNote(5) === null)

// After the press.
check('paying member is told past payments are not refunded', cancelledWords(base, NOW).includes('not refunded'))
check('a free week cancel never mentions refunds', !cancelledWords(week, NOW).includes('refund') && cancelledWords(week, NOW).includes('Nothing is charged'))
check('both say the account moves to TRYBE MVP Free', cancelledWords(base, NOW).includes('TRYBE MVP Free') && cancelledWords(week, NOW).includes('TRYBE MVP Free'))
check('the move says Pro until the day, then Plus at $39', switchedWords({ ...base, switchToPlusAt: base.periodEnd }, NOW).startsWith('Pro stays on until January 14, 2027. Then TRYBE MVP Plus starts at $39 a month'))

// Every word on the card: no dashes, no cancelled price rise, no old plan names.
const all: string[] = []
for (const s of samplePlans(NOW)) {
  const p = s.plan
  all.push(s.label, planLine(p, NOW), planChip(p).words, ...keepList(p, NOW), ...endsList(p), cancelledWords(p, NOW), switchedWords(p, NOW))
  for (const r of REASONS) { const h = reasonHelp(r.id, p); if (h) all.push(h.words) }
}
for (const r of REASONS) all.push(r.label, r.sub)
check('no em or en dashes, or spaced hyphens', !all.some((x) => /[\u2013\u2014]| - /.test(x)))
check('no $299, March, Creator, Studio or Amazon plan', !all.some((x) => /\$299|March|Creator plan|Studio plan|Amazon plan/.test(x)))
check('no year written by the copy itself (only dates of next year)', !all.some((x) => /\b2026\b/.test(x)))
check('six samples for the team', samplePlans(NOW).length === 6)

// A cancel made in Stripe's portal (2026-12-27): on MVP's API version it is
// a cancel_at date with cancel_at_period_end false, as every portal cancel
// in Stripe so far. Shown as renewing, a cancelled member read "Your next
// payment of $99 is on ...".
const portalCancel = { status: 'active', cancel_at_period_end: false, cancel_at: now + 2 * DAY }
check('a portal cancel (cancel_at date, flag false) counts as cancelling', subCancelling(portalCancel) && subCancelAt(portalCancel) === now + 2 * DAY)
check('MVP’s own cancel (the flag) counts as cancelling', subCancelling({ status: 'trialing', cancel_at_period_end: true, cancel_at: null }))
check('an ended subscription is cancelled, not cancelling', !subCancelling({ status: 'canceled', cancel_at_period_end: false, cancel_at: now - DAY }))
check('a plan with neither renews', !subCancelling({ status: 'active', cancel_at_period_end: false, cancel_at: null }) && !subCancelling(null))
const portalPlan: CancelPlan = { ...base, cancelAtPeriodEnd: true, cancelAt: now + 2 * DAY }
check('the card says a portal cancel ends on its cancel date, never a next payment', planLine(portalPlan, NOW) === 'Cancelled. Pro stays on until December 27. Nothing more is charged.')
check('a cancel date counts only on a cancelled plan', endsAt({ ...base, cancelAt: now + 2 * DAY }) === base.periodEnd)

// The route.
const R = readFileSync('app/api/stripe/cancel/route.ts', 'utf8')
const exported = Array.from(R.matchAll(/^export (?:const|async function|function) ([A-Za-z_]+)/gm)).map((m) => m[1])
check(`the route exports only handlers and settings (${exported.join(', ')})`, exported.every((n) => ['GET', 'POST', 'dynamic', 'maxDuration'].includes(n || '')))
check('the route acts only for the open flow (team until opened)', /if \(!cancelFlowFor\(ctx\.tier\)\) return NextResponse\.json\(\{ error: 'Cancelling here is not open yet/.test(R))
check('cancel is at the end of the period, never at once', R.includes('cancel_at_period_end: true') && !/subscriptions\.cancel\(/.test(R))
check('a cancel that does not show on Stripe is not reported as done', R.includes("if (!after.cancelAtPeriodEnd) return NextResponse.json({ error: 'Stripe answered, but the plan does not show as cancelled."))
check('the reason also goes on Stripe\u2019s cancel details', R.includes('cancellation_details:') && R.includes('STRIPE_FEEDBACK[reason]'))
check('a failed payment is not cancelled here', R.includes("if (!healthy) return NextResponse.json({ error: 'Your last payment did not go through, so this plan is cancelled in Card and invoices"))
check('the move checks the Plus price charges $39 a month first', R.includes('price.unit_amount !== TRYBE_PLAN_PRICE.month * 100'))
check('the move keeps Pro to the phase end, keeps the free week, then Plus with no proration', R.includes('end_date: p0.end_date') && R.includes('trial_end: p0.trial_end') && /price: plusId, quantity: 1 \}\],\s*proration_behavior: 'none'/.test(R))
check('the schedule is marked as the move to Plus and hands back after', R.includes("metadata: { mvp_switch_to: 'trybe_plus'") && R.includes("end_behavior: 'release'"))
check('a half-made schedule is released', R.includes('if (scheduleId) { try { await stripe.subscriptionSchedules.release(scheduleId'))
check('a move that does not show on the plan is not reported as done', R.includes('if (!after?.switchToPlusAt)'))
check('cancel drops a queued move', /action === 'cancel'[\s\S]{0,600}subscriptionSchedules\.release\(sw\.scheduleId/.test(R))
check('every Stripe call has a deadline', (R.match(/stripe\.[a-zA-Z.]+\(/g) || []).length === (R.match(/, T\)/g) || []).length)
check('the route reads a portal cancel as cancelled, and undoes it the way it was made', R.includes('cancelAtPeriodEnd: subCancelling(sub),') && R.includes("return sub.cancel_at_period_end ? { cancel_at_period_end: false } : { cancel_at: '' }") && R.includes('await stripe.subscriptions.update(sub.id, uncancel(sub), T)') && !/if \(!?sub\.cancel_at_period_end\)/.test(R))
check('a plan already set to end is not cancelled twice', R.includes('if (subCancelling(sub)) return NextResponse.json({ ok: true, plan, already: true })'))
check('the free week note and every canceling status read both ways', readFileSync('app/api/stripe/plan-status/route.ts', 'utf8').includes('cancelled: subCancelling(live),') && (readFileSync('app/api/stripe/webhook/route.ts', 'utf8').match(/subCancelling\((sub|tSub as never)\) \? 'canceling'/g) || []).length === 3 && readFileSync('lib/billing-period-heal.ts', 'utf8').includes("subscription_status: subCancelling(sub) ? 'canceling' : sub.status,"))
check('nothing reads the old flag alone any more', !/\.cancel_at_period_end \? 'canceling'/.test(readFileSync('app/api/stripe/webhook/route.ts', 'utf8') + readFileSync('lib/billing-period-heal.ts', 'utf8')) && !readFileSync('app/api/stripe/plan-status/route.ts', 'utf8').includes('!!live.cancel_at_period_end'))
check('lib/sub-cancel has no imports', !/^import /m.test(readFileSync('lib/sub-cancel.ts', 'utf8')))
check('a failed reason save never stops the cancel', /async function record[\s\S]{0,700}catch \{ return false \}/.test(R))

// The webhook.
const W = readFileSync('app/api/stripe/webhook/route.ts', 'utf8')
check('the webhook asks Stripe before lowering a tier', /async function lowerTierMovedToPlus[\s\S]{0,700}stripe\.subscriptions\.retrieve\(subId\)[\s\S]{0,200}trybeIntervalOfPrice/.test(W))
check('only Pro and the old Amazon plan are lowered, on that subscription', W.includes(".update({ tier: 'trial' }).eq('stripe_subscription_id', subId).in('tier', ['pro', 'amazon'])"))
check('both Plus paths lower a moved Pro plan', (W.match(/await lowerTierMovedToPlus\(/g) || []).length === 2)

// The page.
const P = readFileSync('app/(dashboard)/billing/page.tsx', 'utf8')
check('Plan & Billing shows the card under the open switch', P.includes('{cancelFlowFor(realTier) && <PlanCancelCard onPlan={setFlowHasPlan} />}'))
check('the older free week note and portal buttons step aside for the card', P.includes('{freeWeek && !flowHasPlan && (') && P.includes('{isPaid && !flowHasPlan && (') && P.includes('{!flowHasPlan && <button type="button" onClick={openPortal}'))
const C = readFileSync('components/billing/PlanCancelCard.tsx', 'utf8')
check('every fetch on the card has a deadline', (C.match(/await fetch\(|fetch\('/g) || []).length === (C.match(/signal: /g) || []).length)
check('a sample never calls the server', /if \(preview\) \{[\s\S]{0,120}A sample: show what happens, change nothing/.test(C))
check('the price box shows only from keptPrice', C.includes('{kept && !plan.cancelAtPeriodEnd && ('))

// The table.
const M = 'supabase/migrations/508_plan_cancellations.sql'
check('migration 508 makes the reasons table, safe to run twice, team only', existsSync(M) && /create table if not exists public\.plan_cancellations/.test(readFileSync(M, 'utf8')) && /enable row level security/.test(readFileSync(M, 'utf8')))

// WHY MEMBERS CANCEL (/admin/cancellations; Seb, 2026-12-27: "yes add it").
{
  const T = Date.UTC(2026, 11, 27, 12, 0, 0)
  const ago = (d: number) => new Date(T - d * 86_400_000).toISOString()
  const r = (id: string, outcome: string, reason: string | null, d: number, note: string | null = null): CancelRow & { email: string | null } => ({ id, user_id: `u${id}`, plan: 'pro', billing_interval: 'month', status_at_start: 'active', reason, note, outcome, ends_at: null, created_at: ago(d), email: `member${id}@example.com` })
  const list = [r('1', 'cancelled', 'too_expensive', 2, 'Money is tight this month'), r('2', 'stayed', 'too_expensive', 5), r('3', 'switched', 'only_trybe', 40), r('4', 'cancelled', null, 100)]
  const reasons = byReason(list)
  check('cancel reasons: counted most first, each with how many ended in a cancel', reasons[0].reason === 'too_expensive' && reasons[0].n === 2 && reasons[0].cancelled === 1 && reasons[0].words === 'Too expensive')
  check('cancel reasons: a row with no reason says so', reasonWords(null) === 'No reason picked' && reasons.some((x) => x.reason === null && x.words === 'No reason picked'))
  check('cancel reasons: the time window', inWindow(list, 30, T).length === 2 && inWindow(list, 90, T).length === 3 && inWindow(list, null, T).length === 4)
  check('cancel reasons: outcomes in the team\u2019s words', outcomeWords('switched') === 'Moved Pro to TRYBE MVP Plus' && byOutcome(list).cancelled === 2)
  check('cancel reasons: the search finds a note, a reason or an email', rowMatches(list[0], 'money tight') && rowMatches(list[2], 'trybe') && rowMatches(list[3], 'member4') && !rowMatches(list[1], 'tight'))
  const API = readFileSync('app/api/admin/cancellations/route.ts', 'utf8')
  const PAGE = readFileSync('app/(dashboard)/admin/cancellations/page.tsx', 'utf8')
  check('cancel reasons: team only, and a missing table is said, never shown as no cancels', /caller\?\.tier !== 'admin'/.test(API) && /needsSql: missing/.test(API) && /Run migration 508/.test(PAGE))
  check('cancel reasons: the page says portal cancels are not in it, and has a search box', /Stripe\\u2019s own portal does not pass through MVP\\u2019s flow/.test(PAGE) && /placeholder="Search email, note, reason or plan"/.test(PAGE))
  check('cancel reasons: in the Admin menu', /href: '\/admin\/cancellations'/.test(readFileSync('components/layout/DashboardShellV2.tsx', 'utf8')))
}

if (fails.length) { console.error(`\u274c cancel-flow: ${fails.length} failure(s)\n${fails.map((f) => `   \u2022 ${f}`).join('\n')}`); process.exit(1) }
console.log('\u2705 cancel-flow: the plan card, Before you go and the move to TRYBE MVP Plus say only what is true')
