// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE FREE WEEK COUNTS IN THE FIRST MONTH (Seb, 2026-12-22). Stripe starts
// the first paid month on day 8, so allowances counted from day 8 started
// fresh with the free week's quarter on top. The first paid month is now
// written from the free week's first day, so day 8 brings the full month less
// what the week used, and the free week says when the month really resets.
import { readFileSync } from 'node:fs'
import { allowancePeriodOf, periodOf } from '../lib/billing-period-heal'
import { billingWindow } from '../lib/tier'
import { introStart } from '../lib/intro-allowance'
import { FREE_WEEK_DAYS } from '../lib/guarantee'

const fails: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) fails.push(name) }

const DAY = 86_400
const signup = Date.UTC(2027, 0, 5, 15, 0, 0) / 1000 // made-up dates
const day8 = signup + FREE_WEEK_DAYS * DAY
const month2 = Date.UTC(2027, 1, 12, 15, 0, 0) / 1000
const month3 = Date.UTC(2027, 2, 12, 15, 0, 0) / 1000
const iso = (s: number) => new Date(s * 1000).toISOString()
const sub = (start: number, end: number, extra: Record<string, unknown> = {}) => ({ id: 'sub_x', status: 'active', items: { data: [{ current_period_start: start, current_period_end: end }] }, ...extra })

// The first paid month after the free week starts on the free week's first day.
const first = allowancePeriodOf(sub(day8, month2, { trial_start: signup, trial_end: day8 }) as never)
check('the first paid month starts on the free week\u2019s first day', first?.start === iso(signup) && first?.end === iso(month2))
// The free week itself, a renewal, no trial, a free week ended at once, and a 3 day trial are Stripe's own.
const inWeek = sub(signup, day8, { status: 'trialing', trial_start: signup, trial_end: day8 })
check('the free week itself is written as Stripe has it', JSON.stringify(allowancePeriodOf(inWeek as never)) === JSON.stringify(periodOf(inWeek as never)))
const renewal = sub(month2, month3, { trial_start: signup, trial_end: day8 })
check('a renewal is written as Stripe has it', allowancePeriodOf(renewal as never)?.start === iso(month2))
check('a subscription with no free week is written as Stripe has it', allowancePeriodOf(sub(signup, month2) as never)?.start === iso(signup))
const endedEarly = sub(signup + 60, month2, { trial_start: signup, trial_end: signup + 60 })
check('a free week ended at once (a repeat one, charged now) is written as Stripe has it', allowancePeriodOf(endedEarly as never)?.start === iso(signup + 60))
const threeDays = sub(signup + 3 * DAY, month2, { trial_start: signup, trial_end: signup + 3 * DAY })
check('a 3 day trial is not a free week', allowancePeriodOf(threeDays as never)?.start === iso(signup + 3 * DAY))
check('no period, nothing written', allowancePeriodOf(null) === null && allowancePeriodOf({ id: 'x', status: 'active' } as never) === null)

// The counters: one month from the signup, reset a month after the first charge.
const now = new Date((day8 + 3 * DAY) * 1000)
const w = billingWindow({ periodStart: first!.start, periodEnd: first!.end, now })
check('on day 11 the month is still counted from the signup', w.startISO === iso(signup))
const fmt = (s: number) => new Date(s * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
check('it resets on the first renewal', w.resetLabel === fmt(month2))
const wk = billingWindow({ periodStart: iso(signup), periodEnd: iso(day8), now: new Date((signup + 2 * DAY) * 1000) })
check('in the free week the reset is a month after the first charge, never day 8', wk.startISO === iso(signup) && wk.resetLabel !== fmt(day8) && wk.resetLabel === new Date(Date.UTC(2027, 1, 12, 15)).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))
const plus = billingWindow({ periodStart: iso(signup), periodEnd: iso(signup + 3 * DAY) })
check('a TRYBE MVP Plus 3 day trial still resets on day 4', plus.resetLabel === fmt(signup + 3 * DAY))
check('a normal month is unchanged', billingWindow({ periodStart: iso(month2), periodEnd: iso(month3), now: new Date((month2 + DAY) * 1000) }).resetLabel === fmt(month3))
check('the longer first month is never taken for a yearly plan', introStart({ subscribed_at: iso(signup), subscription_period_start: first!.start, subscription_period_end: first!.end, subscription_status: 'active', tier: 'pro' }) === iso(signup))

// Where the month is written.
const W = readFileSync('app/api/stripe/webhook/route.ts', 'utf8'), H = readFileSync('lib/billing-period-heal.ts', 'utf8')
check('a Pro subscription event writes the allowance month', /const allowanceMonth = allowancePeriodOf\(sub as never\)/.test(W) && /subscription_period_start: allowanceMonth\?\.start \?\? null/.test(W))
check('a paid invoice writes it for Pro, Stripe\u2019s own month for Plus', /paidPeriod = tPlan \? periodOf\(s as any\) : allowancePeriodOf\(s as any\)/.test(W))
check('TRYBE MVP Plus events keep Stripe\u2019s own month (its full month opens on day 4)', /const tPeriod = periodOf\(sub as never\)/.test(W) && /let tPeriod = periodOf\(tSub\)/.test(W))
check('the period repair from Stripe writes the allowance month too', /const period = allowancePeriodOf\(sub\)/.test(H))

if (fails.length) { console.error(`free week month: ${fails.length} failed\n - ${fails.join('\n - ')}`); process.exit(1) }
console.log('free week month: the free week and the first paid month are one allowance month')
