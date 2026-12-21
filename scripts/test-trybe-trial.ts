// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE MVP Plus, 3 DAYS FREE ON THE MONTHLY PLAN (Seb, 2026-12-03: "should we
// offer a free 3 day trial for MVP Trybe Plus? maybe with less allowance so
// users can test it out", then "build the trial like you explained it"). As
// Pro's free week: card at signup, charged on day 4, cancel before costs
// nothing, one trial per creator (card and email), the yearly plan charged at
// signup. The three days run on smaller allowances; the full month opens on day 4.

import * as React from 'react'
import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import {
  TRYBE_TRIAL, TRYBE_TRIAL_DAYS, TRIAL_BRAND_SCRIPTS, trybePlanTrialing, plusAllowances, paidCapOf, paidLeftWords, trybeTrialAtCheckout,
  TRYBE_TRIAL_HOLDS, TRYBE_TRIAL_UNDER_BUTTON, TRYBE_TRIAL_CHECKOUT_NOTE, TRYBE_TRIAL_CTA, TRYBE_TRIAL_THEN, TRYBE_TRIAL_CARD, PAID_VIDEOS_MONTHLY, PAID_SCRIPTS_MONTHLY, PAID_REPLIES_MONTHLY, PAID_BRIEF_READS_MONTHLY, PAID_MUSIC_MONTHLY, PAID_DAILY_SENDS,
} from '../lib/trybe-plan'
import TrybePlanButton from '../components/trybe/TrybePlanButton'
import { VIDEO_EDITING_OFF } from '../lib/video-editing'

;(globalThis as unknown as { React: typeof React }).React = React

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 400)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[–—]| - /

// ── what the three days hold ──
check('3 days, one whole Video Builder set and a taste of the rest', TRYBE_TRIAL_DAYS === 3 && TRYBE_TRIAL.videos === 20 && TRYBE_TRIAL.scriptSets === 2 && TRIAL_BRAND_SCRIPTS === 20 && TRYBE_TRIAL.briefReads === 10 && TRYBE_TRIAL.replies === 10 && TRYBE_TRIAL.music === 2 && TRYBE_TRIAL.dailySends === 50)
check('the trial is the monthly plan with Stripe saying trialing; the yearly plan, an active one or none is not', trybePlanTrialing({ trybe_plan: 'month', trybe_plan_status: 'trialing' }) && !trybePlanTrialing({ trybe_plan: 'month', trybe_plan_status: 'active' }) && !trybePlanTrialing({ trybe_plan: 'year', trybe_plan_status: 'trialing' }) && !trybePlanTrialing(null))
const full = plusAllowances(false), trial = plusAllowances(true)
check('every allowance: the month, or the trial', full.videos === PAID_VIDEOS_MONTHLY && full.scriptSets === PAID_SCRIPTS_MONTHLY && full.replies === PAID_REPLIES_MONTHLY && full.briefReads === PAID_BRIEF_READS_MONTHLY && full.music === PAID_MUSIC_MONTHLY && full.dailySends === PAID_DAILY_SENDS && trial.videos === 20 && trial.dailySends === 50)
check('the AI actions count the trial’s number in the free days', paidCapOf('video_plan', true)?.monthly === 2 && paidCapOf('brief_read', true)?.monthly === 10 && paidCapOf('suggest_reply', true)?.monthly === 10 && paidCapOf('video_plan', false)?.monthly === PAID_SCRIPTS_MONTHLY && paidCapOf('nothing', true) === null)
check('used up in the trial: says the full month opens on day 4', paidLeftWords(0, 10, 'suggested replies', true) === 'Your 10 suggested replies for the free trial are used. The full month opens on day 4, when your plan starts.' && /left in your free trial/.test(paidLeftWords(3, 10, 'brief reads', true)))
// ONE TRIAL PER CREATOR, MATCHED ON CARD AND EMAIL (2026-12-07): a former
// customer who never had a TRYBE trial gets one; an account or email that had
// one starts charged (lib/trybe-plan-server trybeTrialHadBefore, then the webhook's card match).
check('only the monthly plan, for an account and email with no trial before, starts with the free days', trybeTrialAtCheckout({ interval: 'month', hadTrial: false }) && !trybeTrialAtCheckout({ interval: 'year', hadTrial: false }) && !trybeTrialAtCheckout({ interval: 'month', hadTrial: true }))
check('said plainly, with no dashes', /\$0 today, then \$39 a month from day 4\. Cancel before then and you pay nothing\./.test(TRYBE_TRIAL_UNDER_BUTTON) && (VIDEO_EDITING_OFF ? /include 20 brand scripts, 10 brief reads, 10 suggested replies and 50 requests a day\. The full month opens on day 4\./ : /20 finished videos, 20 brand scripts, 10 brief reads, 10 suggested replies, 2 music tracks and 50 requests a day\. The full month opens on day 4\./).test(TRYBE_TRIAL_HOLDS) && /You pay \$0 today\. TRYBE MVP Plus is charged \$39 on day 4/.test(TRYBE_TRIAL_CHECKOUT_NOTE) && /One free trial per creator/.test(TRYBE_TRIAL_CHECKOUT_NOTE) && ![TRYBE_TRIAL_UNDER_BUTTON, TRYBE_TRIAL_HOLDS, TRYBE_TRIAL_CHECKOUT_NOTE, TRYBE_TRIAL_CTA].some((x) => DASH.test(x)))

// ── the checkout and Stripe ──
const CO = read('app/api/stripe/trybe-checkout/route.ts')
check('the checkout takes the card, says on Stripe’s page what it pays, and cancels a trial left with no card', /payment_method_collection: 'always' as const, custom_text: \{ submit: \{ message: TRYBE_TRIAL_CHECKOUT_NOTE \} \}/.test(CO) && /trial_period_days: TRYBE_TRIAL_DAYS, trial_settings: \{ end_behavior: \{ missing_payment_method: 'cancel' as const \} \}/.test(CO))
const WH = read('app/api/stripe/webhook/route.ts')
check('one trial per creator: the webhook matches the card and the email, charges a repeat at once, and writes every trial down', /if \(tStatus === 'trialing' && tSub\) \{\s*const tr = await trybeTrialAtSignup\(/.test(WH) && /from\('trybe_plan_trials'\)\.select\('user_id,email_norm,card_fingerprint,stripe_subscription_id'\)\.or\(or\)/.test(WH) && /stripe\.subscriptions\.update\(sub\.id, \{ trial_end: 'now', proration_behavior: 'none' \}\)/.test(WH) && /from\('trybe_plan_trials'\)\.upsert\(/.test(WH))
check('without the trials table nothing is matched: the trial is kept and the team told, never charged on a guess', /Signup \$\{o\.userId\} kept its 3 free days because trybe_plan_trials is missing/.test(WH))
const M = read('supabase/migrations/483_trybe_plan_trials.sql')
check('migration 483 is safe to run twice and server only', /create table if not exists public\.trybe_plan_trials/.test(M) && (M.match(/create index if not exists/g) || []).length === 2 && /revoke all on public\.trybe_plan_trials from anon, authenticated/.test(M) && /Safe to run twice/.test(M))

// ── the allowances, where they are counted ──
const R = read('app/api/labs/trybe/route.ts'), S = read('lib/review-edit-server.ts'), MU = read('app/api/music-bed/route.ts')
check('the TRYBE page counts the trial’s scripts, brief reads, replies and requests a day', /const trialing = access === 'paid' && planState\.trialing/.test(R) && /const capped = paidCapOf\(act, g\.trialing\)/.test(R) && /g\.trialing \? \{ \.\.\.base, dailyCap: plusAllowances\(true\)\.dailySends \} : base/.test(R) && /trial: g\.trialing \? \{ days: TRYBE_TRIAL_DAYS, endsAt: g\.trialEndsAt \} : null/.test(R))
check('the Video Builder’s videos and the music tracks follow the trial, never a quarter', /plusAllowances\(trybeTrial\)\.videos/.test(S) && /const cap = plus \? plusAllowances\(trial\)\.music : musicCapFor/.test(MU) && /const limit = cap === null \? null : plus \? cap : introCap\(cap, subscribedAt\)/.test(MU))

// ── the pages ──
const html = renderToString(React.createElement(TrybePlanButton, {})).replace(/<!-- -->/g, '')
check('the button: the monthly plan says 3 days free and what the card pays', /Try TRYBE MVP Plus free for 3 days/.test(html) && /\$0 today, then \$39 a month from day 4/.test(html) && /One free trial per creator/.test(html))
const SALES = read('app/trybe-free/page.tsx')
check('the sales page says what the free days hold, and no longer "no free week"', /\{TRYBE_TRIAL_HOLDS\} Cancel any time\./.test(SALES) && /\{TRYBE_TRIAL_SHORT\}\{TRYBE_PLAN_YEARLY \? ' on the monthly plan' : ''\}\. Nothing is charged until day \{TRYBE_TRIAL_DAYS \+ 1\}\./.test(SALES) && !/No free week: TRYBE MVP Free is the way to try it/.test(SALES))
// THE COPY SAYS THE TRIAL WITH CARD EVERYWHERE (Seb, 2026-12-03: "just adjust all copy on the sales page ... and the original page as well").
check('the sales page FAQ says there is a free trial, what the card does, and that a yearly plan (sold by the month only now) has none', /q: `Is there a free trial of \$\{TRYBE_PLAN_NAME\}\?`, a: `Yes: \$\{TRYBE_TRIAL_DAYS\} days free\. /.test(SALES) && /\$\{TRYBE_PLAN_YEARLY \? ` The yearly plan, \$\$\{TRYBE_PLAN_PRICE\.year\} a year, has no free trial and is charged when you join\.` : ''\}/.test(SALES) && /q: 'Why does the free trial need my card\?'/.test(SALES) && /\$\{TRYBE_TRIAL_CARD\}/.test(SALES) && !/Is there a free week on/.test(SALES) && !/is charged when you start it/.test(SALES))
check('the sales page hero, buttons and closing offer the 3 free days', (SALES.match(/\{TRYBE_TRIAL_CTA\}<\/a>/g) || []).length === 2 && /try <b style=\{\{ color: C\.text \}\}>\{TRYBE_PLAN_NAME\}<\/b> free for \{TRYBE_TRIAL_DAYS\} days, then/.test(SALES) && /\$\{TRYBE_TRIAL_THEN\}, cancel any time/.test(SALES) && /\$\{TRYBE_PLAN_NAME\}: \$\{TRYBE_TRIAL_UNDER_BUTTON\}/.test(SALES))
check('the home page TRYBE band and the pricing page say it too', /\{TRYBE_TRIAL_SHORT\}\. Nothing is charged until day \{TRYBE_TRIAL_DAYS \+ 1\}\./.test(read('app/page.tsx')) && /\{TRYBE_PLAN_NAME\}: \{TRYBE_TRIAL_THEN\}\./.test(read('app/pricing/page.tsx')))
check('the short lines say it with no dashes', TRYBE_TRIAL_THEN === '3 days free, then $39 a month' && /nothing is charged until day 4\./.test(TRYBE_TRIAL_CARD) && !DASH.test(TRYBE_TRIAL_THEN + TRYBE_TRIAL_CARD))
const O = read('components/labs/TrybeOutreach.tsx')
check('inside TRYBE, the plan card says it is the free trial, when it ends and what it holds', /\{TRYBE_PLAN_NAME\}\{paidInfo\.trial \? ', free trial' : ''\}/.test(O) && /Your free days end \$\{new Date\(paidInfo\.trial\.endsAt\)/.test(O) && /\{TRYBE_TRIAL_HOLDS\}/.test(O))
const B = read('app/(dashboard)/billing/page.tsx'), PS = read('app/api/stripe/plan-status/route.ts')
check('billing calls it the TRYBE MVP Plus free trial, never Pro’s free week, and says why when one was refused', /const plusTrial = trybeIntervalOfPrice\(livePrice\?\.id\) != null/.test(PS) && /You are in your \$\{TRYBE_PLAN_NAME\} free trial\./.test(B) && /No free trial on this account: \{plusTrialRefused\}/.test(B) && /from\('trybe_plan_trials'\)\.select\('trial,reason,stripe_subscription_id'\)/.test(PS))
check('the Terms say it', /The free trial of TRYBE MVP Plus\./.test(read('app/terms/page.tsx')) && /TRYBE MVP Plus is sold monthly only\./.test(read('app/terms/page.tsx').replace(/\s+/g, ' ')) && !/yearly TRYBE MVP Plus/.test(read('app/terms/page.tsx')))
check('CLAUDE.md says it', /the \*\*monthly\*\* plan starts with \*\*3 days free\*\*/.test(read('CLAUDE.md').replace(/\n/g, ' ').replace(/\s+/g, ' ')))

if (failures.length) { console.error(`trybe trial: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('trybe trial: 3 days free on the monthly plan, card at signup, one per creator, smaller allowances where they are counted, and said the same on every page')
