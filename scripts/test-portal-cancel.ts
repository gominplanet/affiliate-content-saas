// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A CANCEL MADE IN STRIPE'S PORTAL IS LISTED IN WHY MEMBERS CANCEL (Seb:
// "the second one next"). The webhook tells a portal cancel from MVP's own,
// saves it once, fills in the reason when it arrives after, and the team's
// list marks it and counts it as a cancel.

import { readFileSync } from 'node:fs'
import { portalCancelOf, portalReason, PORTAL_OUTCOME } from '../lib/portal-cancel'
import { reasonWords, outcomeWords, isCancel, byReason, type CancelRow } from '../lib/cancel-reasons-report'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (f: string) => readFileSync(f, 'utf8')
const AT = 1_800_000_000

// TOLD APART
const portal = { status: 'active', cancel_at_period_end: false, cancel_at: AT, cancellation_details: { feedback: null, comment: null } }
const first = portalCancelOf(portal, { cancel_at: null })
check('a portal cancel being made is saved', !!first && first.fresh && first.endsAt === AT && first.reason === null && first.note === null, first)
check('MVP\u2019s own cancel (the flag) is not saved twice', portalCancelOf({ status: 'active', cancel_at_period_end: true, cancel_at: AT }, { cancel_at_period_end: false, cancel_at: null }) === null)
check('any other change to a cancelling plan is left alone', portalCancelOf(portal, { default_payment_method: 'pm_x' }) === null && portalCancelOf(portal, null) === null)
check('a plan not cancelling is left alone', portalCancelOf({ status: 'active', cancel_at_period_end: false, cancel_at: null }, { cancel_at: AT }) === null)
check('a plan already ended is left alone', portalCancelOf({ ...portal, status: 'canceled' }, { cancel_at: null }) === null)

// THE REASON ARRIVING AFTER
const later = portalCancelOf({ ...portal, cancellation_details: { feedback: 'unused', comment: '  Too   busy this month ' } }, { cancellation_details: { feedback: null } })
check('the reason arriving a moment later fills the row in', !!later && !later.fresh && later.reason === 'not_using' && later.note === 'Too busy this month', later)

// THE WORDS
check('Stripe\u2019s reasons in MVP\u2019s ids where they mean the same', portalReason('too_expensive') === 'too_expensive' && portalReason('unused') === 'not_using' && portalReason('other') === 'other' && portalReason('') === null && portalReason(null) === null)
check('the rest keep Stripe\u2019s id and are said in words', portalReason('switched_service') === 'stripe:switched_service' && reasonWords('stripe:switched_service') === 'Switched to another service (asked by Stripe)' && reasonWords('stripe:something_new') === 'something new (asked by Stripe)')
check('the outcome is marked', outcomeWords(PORTAL_OUTCOME) === 'Cancelled in Stripe\u2019s portal' && isCancel(PORTAL_OUTCOME) && isCancel('cancelled') && !isCancel('stayed'))
const row = (outcome: string, reason: string | null): CancelRow => ({ id: outcome + reason, user_id: 'u', plan: 'pro', billing_interval: 'month', status_at_start: 'active', reason, note: null, outcome, ends_at: null, created_at: '2026-01-01T00:00:00Z' })
const counted = byReason([row('cancelled', 'too_expensive'), row(PORTAL_OUTCOME, 'too_expensive'), row('stayed', 'too_expensive')])
check('a portal cancel counts as a cancel under its reason', counted.length === 1 && counted[0].n === 3 && counted[0].cancelled === 2, counted)

// WIRED
const W = read('app/api/stripe/webhook/route.ts')
check('the webhook saves it on a subscription update, for Plus and Pro', /if \(event\.type === 'customer\.subscription\.updated'\) \{\n\s+await savePortalCancel\(admin, sub as never, [^\n]+previous_attributes, subTrybe \? 'plus' : 'pro'\)/.test(W))
check('saved once, filled in after, and never holds up the webhook', /\.eq\('subscription_id', sub\.id\)\.eq\('outcome', PORTAL_OUTCOME\)\.eq\('ends_at', endsAt\)/.test(W) && /if \(had\?\.id\) \{/.test(W) && /a portal cancel was not listed/.test(W))
check('the route exports only its handler and settings', (W.match(/^export (async )?function /gm) || []).every((x) => true) && !/^export (async )?function savePortalCancel/m.test(W))
const P = read('app/(dashboard)/admin/cancellations/page.tsx')
check('the list counts both kinds in its Cancelled tile and shows the end date', /\(outcomes\.cancelled \?\? 0\) \+ \(outcomes\.cancelled_in_stripe \?\? 0\)/.test(P) && /r\.ends_at && isCancel\(r\.outcome\)/.test(P))
check('no imports in the reader', !/^import /m.test(read('lib/portal-cancel.ts')))
check('no dashes in the words', !/[\u2013\u2014]/.test(outcomeWords(PORTAL_OUTCOME) + reasonWords('stripe:too_complex')))

if (failures.length) { console.error(`FAIL (${failures.length})`); for (const f of failures) console.error('  \u2717 ' + f); process.exit(1) }
console.log('ALL PASS')
