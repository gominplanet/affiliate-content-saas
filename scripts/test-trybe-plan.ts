// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE MVP Plus (Seb, 2026-11-30: first "$24 for the tribe feature per month and
// $240 per year", then $45 and $450, Michelle's call, "250 a month", "No free week", requests "at its simplest"). A
// paid plan on a free tier: TRYBE opens further, nothing else in MVP does, the
// webhook never writes a tier for it, and Pro replaces it in place. On sale
// since 2026-11-30 (TRYBE_PLAN_LIVE).

import * as React from 'react'
import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { trybePlanOf, trybeIntervalOfPrice, trybePriceIds, paidAllows, trybeCheckoutRefusal, PAID_CAPPED, PAID_VIDEOS_MONTHLY, PAID_SCRIPTS_MONTHLY, PAID_REPLIES_MONTHLY, PAID_BRIEF_READS_MONTHLY, PAID_DAILY_SENDS, PAID_MUSIC_MONTHLY, TRYBE_PLAN_PRICE, TRYBE_PLAN_INCLUDES, TRYBE_PLAN_LIVE, TRYBE_PLAN_AI_CEILING_USD, trybePlanLine, videoBuilderOpen, videoBuilderHad } from '../lib/trybe-plan'
import { trybeAccess } from '../lib/labs-preview'
import { VIDEO_EDITING_OFF } from '../lib/video-editing'

;(globalThis as unknown as { React: typeof React }).React = React

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

async function main() {
  // ── The plan ──
  check('$45 a month, $450 a year, and what it includes', TRYBE_PLAN_PRICE.month === 45 && TRYBE_PLAN_PRICE.year === 450 && trybePlanLine('month') === 'TRYBE MVP Plus, $45 a month' && trybePlanLine('year') === 'TRYBE MVP Plus, $450 a year')
  check('250 Video Builder videos, 25 sets of scripts, 250 brief reads, 250 replies, 200 requests a day, 20 new tracks (Seb, 2026-12-03)', PAID_VIDEOS_MONTHLY === 250 && PAID_SCRIPTS_MONTHLY === 25 && PAID_BRIEF_READS_MONTHLY === 250 && PAID_REPLIES_MONTHLY === 250 && PAID_DAILY_SENDS === 200 && PAID_MUSIC_MONTHLY === 20 && TRYBE_PLAN_INCLUDES.some((x) => /250 finished videos a month/.test(x)))
  check('a monthly circuit breaker above full use, never shown in dollars', TRYBE_PLAN_AI_CEILING_USD === 35)
  check('the prices Seb’s Stripe holds, and an env value wins', trybePriceIds().month === 'price_1Uhcg12KmjmdOzcfnzxzBYmu' && trybePriceIds().year === 'price_1Uhcg42KmjmdOzcfQPeV0kvz' && trybeIntervalOfPrice('price_1Uhcg42KmjmdOzcfQPeV0kvz') === 'year' && trybeIntervalOfPrice('price_other') === null && trybeIntervalOfPrice(null) === null)
  check('the first $24 and $240 prices still read as TRYBE MVP Plus, so no subscription loses its plan', trybeIntervalOfPrice('price_1UhVd92KmjmdOzcfzUojVoxv') === 'month' && trybeIntervalOfPrice('price_1UhVdG2KmjmdOzcfF1rSYDHg') === 'year')
  process.env.STRIPE_PRICE_TRYBE = 'price_env_month'
  check('an env price replaces the monthly one', trybeIntervalOfPrice('price_env_month') === 'month' && trybeIntervalOfPrice('price_1Uhcg12KmjmdOzcfnzxzBYmu') === null)
  delete process.env.STRIPE_PRICE_TRYBE

  // ── On the account ──
  check('on while paid or a payment is retried; off when canceled, unknown or before the SQL', trybePlanOf({ trybe_plan: 'month', trybe_plan_status: 'active' }) === 'month' && trybePlanOf({ trybe_plan: 'year', trybe_plan_status: 'past_due' }) === 'year'
    && trybePlanOf({ trybe_plan: 'month', trybe_plan_status: 'canceled' }) === null && trybePlanOf({ trybe_plan: 'pro', trybe_plan_status: 'active' }) === null && trybePlanOf({ tier: 'trial' }) === null && trybePlanOf(null) === null)
  check('a free account with the plan is TRYBE MVP Plus; Pro stays full; no plan stays Free', trybeAccess('trial', { trybePlan: 'month' }) === 'paid' && trybeAccess('creator', { trybePlan: 'year' }) === 'paid' && trybeAccess('pro', { trybePlan: 'month' }) === 'full' && trybeAccess('trial') === 'free' && trybeAccess('amazon', { trybePlan: 'month' }) === 'preview')

  // ── What it may do ──
  check('Free’s actions and suggested replies; AI-written requests stay Pro', paidAllows('browse').ok && paidAllows('draft').ok && paidAllows('suggest_reply').ok && paidAllows('video_plan').ok && !paidAllows('kickoff').ok && !paidAllows('match').ok && !paidAllows('daily_refresh').ok && /part of MVP Pro/.test((paidAllows('kickoff') as { error: string }).error))
  check('scripts, briefs and replies are counted against the month', PAID_CAPPED.video_plan.monthly === 25 && PAID_CAPPED.suggest_reply.feature === 'trybe_outreach_reply' && PAID_CAPPED.brief_read.monthly === 250 && PAID_CAPPED.suggest_reply.monthly === 250)

  // ── Checkout ──
  const base = { tier: 'trial', isAdmin: false, hasLiveSubscription: false, onTrybePlan: false }
  check('on sale (Seb, 2026-11-30: "make it all public") while video editing is on: any free account can start it, a legacy Creator or Studio account too', VIDEO_EDITING_OFF || (TRYBE_PLAN_LIVE === true && trybeCheckoutRefusal(base) === null && trybeCheckoutRefusal({ ...base, tier: 'creator' }) === null && trybeCheckoutRefusal({ ...base, tier: 'admin', isAdmin: true }) === null))
  // NOT ON SALE WHILE VIDEO EDITING IS OFF (lib/video-editing; Seb, 2026-12-15): the Video Builder is most of it.
  check('not on sale while video editing is switched off: a member is told why and pointed to TRYBE MVP Free; the team can still start it', !VIDEO_EDITING_OFF || (TRYBE_PLAN_LIVE === false && /not on sale while video editing is switched off in MVP\. TRYBE MVP Free is open now\./.test(trybeCheckoutRefusal(base) || '') && trybeCheckoutRefusal({ ...base, tier: 'admin', isAdmin: true }) === null))
  check('never a second plan: already on it, on Pro, or any live subscription', /already on TRYBE MVP Plus/.test(trybeCheckoutRefusal({ ...base, isAdmin: true, onTrybePlan: true }) || '') && /Pro already includes/.test(trybeCheckoutRefusal({ ...base, isAdmin: true, tier: 'pro' }) || '') && /second one is not started/.test(trybeCheckoutRefusal({ ...base, isAdmin: true, hasLiveSubscription: true }) || ''))
  const CO = read('app/api/stripe/trybe-checkout/route.ts')
  // THREE DAYS FREE ON THE MONTHLY PLAN since 2026-12-03 (test-trybe-trial); the checkout keeps the rest.
  check('the checkout: 3 free days only on the monthly plan for a creator with no trial before, the price must charge what the page shows, the customer kept', /trial_period_days: TRYBE_TRIAL_DAYS/.test(CO) && /const trial = trybeTrialAtCheckout\(\{ interval, hadTrial \}\)/.test(CO) && /price\.unit_amount !== want \|\| interv !== interval/.test(CO) && /customerId \? \{ customer: customerId \} : \{ customer_email: user\.email \}/.test(CO) && /mvp_plan: 'trybe'/.test(CO) && /success_url: `\$\{appUrl\}\/trybe\?trybe_plan=1\$\{trial \? '&trial=1' : ''\}`/.test(CO))

  // ── The webhook ──
  const W = read('app/api/stripe/webhook/route.ts')
  const tBlock = W.slice(W.indexOf('const trybeInterval = trybeIntervalOfPrice(priceId)'), W.indexOf('const tier: Tier | undefined = (priceId && PRICE_TO_TIER[priceId])'))
  check('a TRYBE MVP Plus purchase writes the plan and the subscription, never a tier', tBlock.length > 200 && /trybe_plan: trybeInterval/.test(tBlock) && !/\btier:/.test(tBlock.replace(/custom: \{ tier: 'trybe'/, '')) && /stripe_subscription_id: session\.subscription/.test(tBlock))
  check('before its SQL, the purchase is retried and the team told, never lost', /if \(!\(await trybePlanColumns\(admin\)\)\) \{\s*return releaseAndRetry/.test(tBlock))
  const sBlock = W.slice(W.indexOf('const subTrybe = trybeIntervalOfPrice(priceId)'), W.indexOf('// Prefer the env price→tier map; fall back to the tier we stamped on the'))
  check('its subscription events keep the plan current, stale ones ignored, never a tier', /trybe_plan: subTrybe/.test(sBlock) && /isStaleSubEvent\(admin, stripe, tUser/.test(sBlock) && !/\btier\b/.test(sBlock.replace(/PRICE_TO_TIER/g, '')))
  check('moved to Pro in place: the TRYBE plan on that subscription closes', (W.match(/if \(settled && \(await trybePlanColumns\(admin\)\)\) await \(admin as any\)\.from\('integrations'\)\.update\(\{ trybe_plan: null, trybe_plan_status: null \}\)/g) || []).length === 2)
  check('ended: the plan on that subscription ends with it', /update\(\{ trybe_plan: null, trybe_plan_status: endedStatus \}\)[^\n]*\n\s*\.eq\('stripe_customer_id', sub\.customer\)\.eq\('stripe_subscription_id', sub\.id\)/.test(W))

  // ── The server opens TRYBE further, and only TRYBE ──
  const R = read('app/api/labs/trybe/route.ts')
  check('the TRYBE route reads the plan and gates TRYBE MVP Plus by action and month', /const planState = await trybePlanStateFor\(admin, user\.id\)/.test(R) && /trybeAccess\(intg\?\.tier, \{ trybePlan: planState\.plan \}\)/.test(R) && /if \(g\.access === 'paid'\) \{\s*const v = paidAllows\(action\)/.test(R) && /const capped = paidCapOf\(action, g\.trialing\)/.test(R))
  check('requests from the creator’s own message on TRYBE MVP Plus, as on Free', /if \(g\.access === 'free' \|\| g\.access === 'paid' \|\| body\.template === true\) \{/.test(R))
  const E = read('app/api/review-edit/route.ts'), S = read('lib/review-edit-server.ts')
  check('the Video Builder opens; the Review Editor, batch edits and Dead Space stay Pro', /if \(g\.trybePlan && !canUsePreview\('review_edit', g\.tier\) && !\(body\.studio/.test(E) && /!videoBuilderOpen\(g\.tier, g\.trybePlan\)/.test(E) && /trybePlan \? \(kind === 'trybe' \? plusAllowances\(trybeTrial\)\.videos : 0\)/.test(S))
  check('its Video Builder, Drive takes and music routes let it in', /videoBuilderOpen\(intg\?\.tier, await trybePlanFor\(supabase, user\.id\)\)/.test(read('app/api/labs/trybe-studio/route.ts')) && /!\(await trybePlanFor\(supabase, user\.id\)\)/.test(read('app/api/review-edit/drive/route.ts')) && /const cap = plus \? plusAllowances\(trial\)\.music : musicCapFor/.test(read('app/api/music-bed/route.ts')))
  check('its AI ceiling is a month’s, never the free account’s one-off window', /if \(onTrybePlan\) ceiling = TRYBE_PLAN_AI_CEILING_USD\s*\n\s*if \(t === 'trial' && !onTrybePlan\) \{/.test(read('lib/ai-spend.ts')))

  // ── The pages ──
  const O = read('components/labs/TrybeOutreach.tsx')
  check('TRYBE says TRYBE MVP Plus, opens its Video Builder and replies, and shows its own numbers', /setPaidInfo\(d\.access === 'paid' && d\.paid \? d\.paid : null\)/.test(O) && /!\(paid && (t === 'studio'|\(t === 'studio'( \|\| t === '[a-z]+')+\))\)/.test(O) && /canSuggest=\{paid\}/.test(O) && /plan: TRYBE_PLAN_NAME/.test(O) && /\{free && !paid && \(/.test(O))
  check('Billing shows the plan, its manage button, and that Pro replaces it with the difference', /trybePlanLine\(trybePlan\)/.test(read('app/(dashboard)/billing/page.tsx')) && /charges only the difference/.test(read('app/(dashboard)/billing/page.tsx')) && /trybePlan \}\)/.test(read('app/api/stripe/plan-status/route.ts')))
  const P = read('app/trybe-free/page.tsx')
  check('the sales page shows TRYBE MVP Plus once on sale, or to the team with ?preview=mvp', /const showPlan = TRYBE_PLAN_LIVE \|\| sp\.preview === 'mvp'/.test(P) && /\{showPlan && \(/.test(P))
  const M = read('supabase/migrations/479_trybe_mvp_plan.sql')
  check('the SQL is safe to run twice', /add column if not exists trybe_plan text/.test(M) && /add column if not exists trybe_plan_status text/.test(M) && /create index if not exists/.test(M))

  // ── Drawn ──
  const btnMod = await import('../components/trybe/TrybePlanButton')
  // tsx hands a new folder's default export back wrapped once more.
  const TrybePlanButton = ((btnMod.default as unknown as { default?: unknown }).default ?? btnMod.default) as typeof btnMod.default
  try { const html = renderToString(React.createElement(TrybePlanButton, {})); check('the button draws both prices', /\$45 a month/.test(html) && /\$450 a year/.test(html) && /Try TRYBE MVP Plus free for 3 days/.test(html) && /\$0 today, then \$45 a month from day 4/.test(html)) } catch (e) { failures.push(`the button threw: ${e instanceof Error ? e.message : String(e)}`) }

  // ── No dashes ──
  check('no dashes in what the creator reads', ![...TRYBE_PLAN_INCLUDES, (paidAllows('kickoff') as { error: string }).error, trybeCheckoutRefusal(base) || ''].join(' ').match(/[–—]| - /))

  // ── The Video Builder: Pro, the team and TRYBE MVP Plus (Seb, 2026-11-30: "Yes, open it to Pro") ──
  check('Pro and the team had the Video Builder, as does a free account on TRYBE MVP Plus; nobody else', videoBuilderHad('pro', null) && videoBuilderHad('admin', null) && videoBuilderHad('trial', 'month') && videoBuilderHad(null, 'year') && !videoBuilderHad('trial', null) && !videoBuilderHad('creator', null) && !videoBuilderHad('studio', null) && !videoBuilderHad('amazon', null) && !videoBuilderHad(undefined, undefined))
  // VIDEO EDITING SWITCHED OFF (lib/video-editing): no one may build while it is off, the team included since 2026-12-16; with it on, whoever had it.
  check('the Video Builder is open to whoever had it while video editing is on, and to no one while it is off', VIDEO_EDITING_OFF
    ? !videoBuilderOpen('admin', null) && !videoBuilderOpen('pro', null) && !videoBuilderOpen('trial', 'month') && !videoBuilderOpen(null, 'year')
    : videoBuilderOpen('pro', null) && videoBuilderOpen('trial', 'month') && !videoBuilderOpen('trial', null))
  {
    const gates: [string, RegExp][] = [
      ['app/api/labs/trybe-studio/route.ts', /if \(!videoBuilderOpen\(intg\?\.tier, await trybePlanFor\(supabase, user\.id\)\)\)/],
      ['app/api/review-edit/route.ts', /if \(!videoBuilderOpen\(g\.tier, g\.trybePlan\)\)/],
      ['app/api/music-bed/route.ts', /!videoBuilderOpen\(intg\?\.tier, await trybePlanFor\(supabase, user\.id\)\)/],
      // The page shows the Video Builder's tabs to whoever had it; editingOff then closes the builder and keeps Edited videos.
      ['app/(dashboard)/trybe/page.tsx', /studio=\{videoBuilderHad\(tier, null\)\} editingOff=\{!videoEditingOpen\(tier\)\}/],
    ]
    for (const [f, re] of gates) check(`${f} lets in whoever videoBuilderOpen does`, re.test(read(f)) && !/canUsePreview\('trybe_studio'/.test(read(f)))
    check('a refusal names both plans, never a test only the team is in', /The Video Builder comes with MVP Pro and TRYBE MVP Plus\./.test(read('app/api/review-edit/route.ts')) && !/Video Builder is still being tested/.test(read('app/api/labs/trybe-studio/route.ts') + read('app/api/review-edit/route.ts')))
  }

  if (failures.length) { console.error(`trybe plan: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
  console.log('trybe plan: $45 or $450, TRYBE opened further and nothing else, never a tier, Pro in place, on sale')
}
void main()
