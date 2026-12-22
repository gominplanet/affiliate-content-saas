// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE MVP Plus, THE PAID TRYBE PLAN (Seb, 2026-11-30: "$24 for the tribe feature
// per month and $240 per year"; "250 a month"; "No free week"; "people that
// are just paying the $24 from Tribe a month, let's keep the core message at
// its simplest with just kind of like, hey, naming the brand").
//
// $45 A MONTH, $450 A YEAR (Seb, 2026-11-30: "My wife, Michelle, decided that
// we should sell it at $45 a month for Tribe MVP, not 24"; the year at ten
// months' price, as before). Nobody had subscribed at $24 or $240, and those
// two prices are still recognised below, so no account could lose its plan.
//
// $39 A MONTH, MONTHLY ONLY, NO VIDEO BUILDER (Seb, 2026-12-16: "Let's make
// the final price of Tribe MVP at $39 per month. no sale. just straight up
// priced at $39/month", and "go for A": 500 brand scripts and 500 brief reads
// a month). Video editing is off (lib/video-editing), so the plan is sold on
// what works: scripts, brief reads, replies and requests. No yearly plan is
// offered. Nobody had bought it at $45 or $450, and both prices stay
// recognised, so no account could lose its plan.
//
// Everything in TRYBE MVP Free (lib/trybe-free), and:
//   - PAID_SCRIPTS_MONTHLY sets of brand scripts a month, ten scripts a set (Free has 3);
//   - PAID_BRIEF_READS_MONTHLY brief reads a month (Free has 10);
//   - PAID_REPLIES_MONTHLY suggested replies a month;
//   - PAID_REPLY_READS_MONTHLY AI reads of a brand's reply in Sales tracking a month;
//   - requests from their own message, PAID_DAILY_SENDS a day (Free has 20);
//   - the Video Builder, PAID_VIDEOS_MONTHLY videos a month, while video editing is on.
// AI-written requests stay Pro. Everything outside TRYBE stays as on TRYBE
// Free: a locked preview with the way to Pro.
//
// THREE DAYS FREE ON THE MONTHLY PLAN (Seb, 2026-12-03: "should we offer a
// free 3 day trial for MVP Trybe Plus? maybe with less allowance so users can
// test it out", then "build the trial like you explained it"). As Pro's free
// week (lib/guarantee): the card is taken at signup, nothing is charged until
// day 4, and cancelling before then costs nothing. One trial per creator,
// matched on the card and the email (app/api/stripe/webhook, table
// trybe_plan_trials). The yearly plan has no trial and is charged at signup.
// The three days run on smaller allowances, enough for one whole Video
// Builder set from one take (TRYBE_TRIAL); the full month opens on day 4.
//
// NOT A TIER. The account's tier stays 'trial', so no gate anywhere else in
// MVP can open by mistake; TRYBE reads the plan from integrations.trybe_plan
// (migration in the commit that added this file). Its Stripe subscription
// sits in stripe_subscription_id like any plan's, so Pro's checkout moves a
// TRYBE MVP Plus member to Pro in place, charging the difference, never twice.
// Pure, so it is tested (scripts/test-trybe-plan.ts).

import { FREE_ACTIONS, SCRIPTS_PER_SET, PRO_SCRIPTS_MONTHLY } from '@/lib/trybe-free'
import { normalizeTier, billingWindow } from '@/lib/tier'
import { canUsePreview, previewOpenToPro, type PreviewFeature } from '@/lib/labs-preview'
import { VIDEO_EDITING_OFF, videoEditingOpen } from '@/lib/video-editing'
import { FREE_WEEK_DAYS } from '@/lib/guarantee'

export const TRYBE_PLAN_NAME = 'TRYBE MVP Plus'

/** HOW PLUS MOVES TO PRO, said wherever the move is offered (lib/plus-pro-week;
 *  Seb, 2026-12-20: "A Plus member who upgrades to Pro should get a free
 *  week"). The same subscription becomes Pro: on the monthly plan with Pro's
 *  free week for a creator who never had Pro, its first charge on day 8 less
 *  the unused Plus time; on the yearly plan charged now, less that time. */
export const PLUS_TO_PRO_WORDS = `Going Pro moves this same subscription to Pro. Pro monthly starts with ${FREE_WEEK_DAYS} days free if you never had Pro (one free week per creator), and its first charge, on day ${FREE_WEEK_DAYS + 1}, takes off your unused ${TRYBE_PLAN_NAME} time. Pro yearly charges only the difference now.`
/** $39 a month (2026-12-16). `year` is the yearly plan's Stripe price,
 *  $450, which is no longer offered (TRYBE_PLAN_YEARLY): kept so the checkout
 *  check and a record of it read right. */
export const TRYBE_PLAN_PRICE = { month: 39, year: 450 } as const
/** Sold by the month only (Seb, 2026-12-16: "just straight up priced at
 *  $39/month"). No page offers the year and checkout refuses it. */
export const TRYBE_PLAN_YEARLY = false

/** The $39 monthly price in Stripe, on the product MVP AFFILIATE TRYBE. Empty
 *  until it is made in Stripe: checkout refuses a price that does not charge
 *  what the page shows, so the plan goes on sale (TRYBE_PLAN_LIVE) the moment
 *  this holds the price's id. Price ids are not secrets. */
export const TRYBE_MONTH_PRICE_ID: string = 'price_1UnLQS2KmjmdOzcfRCWYYn9j'

/** On sale to everyone (Seb, 2026-11-30: "make it all public"). Off, only an
 *  admin can start its checkout and see it on the pages (?preview=mvp), so the
 *  path is tested on the live site first. It was off from 2026-12-15 while
 *  video editing went off, as the Video Builder was most of what it sold; it
 *  is sold again at $39 a month without the Video Builder (Seb, 2026-12-16)
 *  once its Stripe price is in (TRYBE_MONTH_PRICE_ID). */
export const TRYBE_PLAN_LIVE = TRYBE_MONTH_PRICE_ID !== ''

/** THE TOUR'S TRYBE MVP Plus PART (scripts/trybe-tour/part2.html, the
 *  trybe-free-tour-full videos). It showed the Video Builder at $45 a month and
 *  played nowhere from 2026-12-16; made again on 2026-12-17 for the plan as it
 *  is sold now ($39 a month, 3 days free, 500 brand scripts ten at a time, 500
 *  brief reads, 250 suggested replies, 200 requests a day, no Video Builder),
 *  so the sales page and the homepage band play the whole tour again while the
 *  plan is on sale. scripts/test-trybe-tour.ts checks it says these numbers. */
export const TRYBE_PLUS_TOUR = true

/** The Stripe prices: the $39 month (TRYBE_MONTH_PRICE_ID) and the $450 year
 *  on MVP AFFILIATE TRYBE ANNUAL (created 2026-11-30, no longer offered). An
 *  env value wins, so a price can be replaced without a deploy. The month's
 *  env name is new with the $39 price, so an old value holding the $45 price
 *  can never win over it. */
export function trybePriceIds(): { month: string; year: string } {
  return {
    month: (process.env.STRIPE_PRICE_TRYBE_MONTH || TRYBE_MONTH_PRICE_ID).trim(),
    year: (process.env.STRIPE_PRICE_TRYBE_ANNUAL || 'price_1Uhcg42KmjmdOzcfQPeV0kvz').trim(),
  }
}

/** Earlier prices, still read as TRYBE MVP Plus so a subscription on one keeps
 *  its plan: $24 a month and $240 a year (2026-11-30, never bought), and $45 a
 *  month (2026-11-30 to 2026-12-16, never bought). */
export const TRYBE_LEGACY_PRICES: Readonly<Record<string, 'month' | 'year'>> = {
  price_1UhVd92KmjmdOzcfzUojVoxv: 'month',
  price_1UhVdG2KmjmdOzcfF1rSYDHg: 'year',
  price_1Uhcg12KmjmdOzcfnzxzBYmu: 'month',
}

/** Which TRYBE MVP Plus price this is, or null for any other price. */
export function trybeIntervalOfPrice(priceId: string | null | undefined): 'month' | 'year' | null {
  if (!priceId) return null
  const ids = trybePriceIds()
  // The $39 price in code is always Plus, even while an env value names
  // another month price (overnight audit, 2026-12-20): members already on
  // it keep their plan whatever STRIPE_PRICE_TRYBE_MONTH later says.
  return (ids.month && priceId === ids.month) || priceId === TRYBE_MONTH_PRICE_ID ? 'month' : priceId === ids.year ? 'year' : TRYBE_LEGACY_PRICES[priceId] ?? null
}

export const PAID_VIDEOS_MONTHLY = 250
// Raised 2026-12-16 (Seb: "go for A", with video editing off: "We have a little bit more wiggle room to add
// some brand scripts"), from 25 sets and 250 brief reads, off the real cost per use in ai_usage over 30 days:
// a set of brand scripts $0.137 to $0.15, a brief read $0.019 to $0.023, a suggested reply $0.0075.
export const PAID_SCRIPTS_MONTHLY = 50
/** Brand scripts a month as the pages say it: 500, ten to a set. One set is
 *  one press of Write quick scripts: ten videos for one product, each with its
 *  hook, the lines to say, the B-roll and its call to action (lib/trybe-playbook
 *  VIDEO_IDEAS). There are no batches since 2026-12-16 (Seb: "just let people
 *  do 10 quick scripts at a time"). */
export const PAID_BRAND_SCRIPTS = PAID_SCRIPTS_MONTHLY * SCRIPTS_PER_SET
export const PAID_BRIEF_READS_MONTHLY = 500
/** PRO'S BRAND SCRIPTS (Seb, 2026-12-20): 100 sets a billing month, 1,000
 *  scripts, a quarter of them in a new member's first 7 days
 *  (lib/intro-allowance), counted from the same ai_usage rows as Plus's. The
 *  team is not counted. Pro's brief reads and replies have no count; its AI
 *  ceiling holds them. */
export { PRO_SCRIPTS_MONTHLY }
export const PRO_BRAND_SCRIPTS = PRO_SCRIPTS_MONTHLY * SCRIPTS_PER_SET
/** What is left of Pro's sets of brand scripts, in words. `left` null: MVP
 *  could not count them, so it says the allowance and no number. Pure. */
export function proScriptsWords(left: number | null, monthly: number, resetLabel?: string | null): string {
  if (left == null) return `Pro: ${monthly} sets of brand scripts a month.`
  return left > 0
    ? `${left} of ${monthly} sets of brand scripts left this billing month.`
    : `Your ${monthly} sets of brand scripts for this billing month are used. They come back ${resetLabel ? `on ${resetLabel}` : 'when your next billing month starts'}.`
}
/** The line at the top of Brand scripts for Pro (Seb, 2026-12-20: "add the
 *  line at the top for pro"), said before a brand is picked. Pure. */
export function proTopLine(left: number | null, monthly: number, resetLabel?: string | null): string {
  if (left == null) return `Pro: ${monthly} sets of brand scripts a month.`
  return left > 0
    ? `Pro: ${left} of ${monthly} sets of brand scripts left this billing month.`
    : `Pro: all ${monthly} sets of brand scripts for this billing month are used. They come back ${resetLabel ? `on ${resetLabel}` : 'when your next billing month starts'}.`
}
export const PAID_REPLIES_MONTHLY = 250
/** AI reads of a brand's reply in Sales tracking (app/api/attribution
 *  read-reply) a billing month, then MVP's own rules read it, and say so. It
 *  had no count, so the plan had no most it could cost (2026-12-16). The
 *  free days hold TRIAL_REPLY_READS. */
export const PAID_REPLY_READS_MONTHLY = 100
export const TRIAL_REPLY_READS = 10
export const PAID_DAILY_SENDS = 200
/** New music tracks a month; the shared library is open on top. */
export const PAID_MUSIC_MONTHLY = 20
/** A circuit breaker on AI spend a calendar month, where spendGate applies
 *  it. Full use of every allowance with video editing off, at the highest
 *  cost per use measured (2026-12-16): 50 sets $7.50, 500 brief reads $11.50,
 *  250 replies $1.90, 100 reply reads about $1.60, about $22.50 in all. The
 *  breaker counts a calendar month and the allowances a billing month, so it
 *  sits above full use with room for the two to overlap. With video editing
 *  on, the Video Builder added $12 to $34 and music $1.60. Never shown in
 *  dollars. */
export const TRYBE_PLAN_AI_CEILING_USD = VIDEO_EDITING_OFF ? 30 : 60

// ── THE 3-DAY FREE TRIAL ────────────────────────────────────────────────
export const TRYBE_TRIAL_DAYS = 3
/** What the three free days hold: one whole Video Builder set from one take
 *  (3 hooks, 3 bodies, 2 endings make 18), and a taste of the rest. At full
 *  use about $2 to $3 of AI, from the costs measured 2026-12-03. */
export const TRYBE_TRIAL = {
  videos: 20,
  /** Sets of brand scripts (10 scripts each): 20 brand scripts. */
  scriptSets: 2,
  briefReads: 10,
  replies: 10,
  music: 2,
  dailySends: 50,
} as const
export const TRIAL_BRAND_SCRIPTS = TRYBE_TRIAL.scriptSets * SCRIPTS_PER_SET

/** TRYBE MVP Plus in its free days: the monthly plan, Stripe saying trialing. Pure. */
export function trybePlanTrialing(row: Record<string, unknown> | null | undefined): boolean {
  return trybePlanOf(row) === 'month' && String(row?.trybe_plan_status ?? '') === 'trialing'
}

/** Every TRYBE MVP Plus allowance in force: the month's, or the trial's. Pure. */
export function plusAllowances(trialing: boolean): { videos: number; scriptSets: number; briefReads: number; replies: number; music: number; dailySends: number } {
  return trialing
    ? { ...TRYBE_TRIAL }
    : { videos: PAID_VIDEOS_MONTHLY, scriptSets: PAID_SCRIPTS_MONTHLY, briefReads: PAID_BRIEF_READS_MONTHLY, replies: PAID_REPLIES_MONTHLY, music: PAID_MUSIC_MONTHLY, dailySends: PAID_DAILY_SENDS }
}

/** WHAT THE TEAM'S "VIEW AS TRYBE MVP PLUS" DRAWS (Seb, 2026-12-22: "when I
 *  click on suggested replies, it pops up that I need MVP Affiliate Pro").
 *  The preview drew the Plus bar over a TRYBE page drawn as Free, since Plus
 *  allowances are read from a real Plus account, so the team met Free's locks
 *  inside the Plus frame, and the lock there opened the Pro panel. The page
 *  is drawn as Plus now, with a fresh month's allowances; what the team
 *  presses still runs on their own account. Same shape as the TRYBE route's
 *  `paid`. Pure. */
export function plusPreviewAllowances(): { scriptsLeft: number; scriptsMonthly: number; repliesLeft: number; repliesMonthly: number; sendsPerDay: number; resetsOn: null; trial: null } {
  const a = plusAllowances(false)
  return { scriptsLeft: a.scriptSets, scriptsMonthly: a.scriptSets, repliesLeft: a.replies, repliesMonthly: a.replies, sendsPerDay: a.dailySends, resetsOn: null, trial: null }
}

/** A capped AI action's count, with the trial's number in the free days. Pure. */
export function paidCapOf(action: string, trialing: boolean): { feature: string; monthly: number; words: string } | null {
  const c = PAID_CAPPED[action]
  if (!c) return null
  if (!trialing) return c
  const a = plusAllowances(true)
  const monthly = action === 'video_plan' ? a.scriptSets : action === 'brief_read' ? a.briefReads : action === 'suggest_reply' ? a.replies : c.monthly
  return { ...c, monthly }
}

/** Whether a checkout starts with the three free days: the monthly plan, for
 *  an account whose own row and email have no TRYBE MVP Plus trial in
 *  trybe_plan_trials (lib/trybe-plan-server trybeTrialHadBefore). ONE TRIAL
 *  PER CREATOR, MATCHED ON CARD AND EMAIL, as CLAUDE.md and the Terms say it.
 *  It used to refuse every account that had ever been a Stripe customer, so
 *  a former Pro member who never had a TRYBE trial read "$0 today" on the
 *  button and was charged $45 at checkout. The webhook still charges at once
 *  a card that had a trial (trybeTrialAtSignup). Pure. */
export function trybeTrialAtCheckout(o: { interval: 'month' | 'year'; hadTrial: boolean }): boolean {
  return o.interval === 'month' && !o.hadTrial
}

/** The window a TRYBE MVP Plus allowance is counted in: the subscription's
 *  current period (the 3 free days while trialing; each month of the plan,
 *  a yearly plan sliced into months), never the calendar month. A trial
 *  counts only what was used in the trial, whatever TRYBE MVP Free used
 *  before it, and the full month on day 4 starts from nothing. With no period
 *  on file it falls back to the calendar month (lib/tier billingWindow). Pure. */
export function plusCountWindow(o: { periodStart: string | null | undefined; periodEnd: string | null | undefined; now?: Date }): { startISO: string; resetLabel: string } {
  return billingWindow({ periodStart: o.periodStart ?? null, periodEnd: o.periodEnd ?? null, now: o.now })
}

/** The trial in a few words, for a badge. */
export const TRYBE_TRIAL_SHORT = `${TRYBE_TRIAL_DAYS} days free`
/** What happens to the card, in one line (Seb, 2026-12-03: "the trial is
 *  now a 3-day trial with card"). */
export const TRYBE_TRIAL_CARD = `Your card is taken when you start and nothing is charged until day ${TRYBE_TRIAL_DAYS + 1}.`
/** The sales pages' short line: free days, then the price. */
export const TRYBE_TRIAL_THEN = `${TRYBE_TRIAL_DAYS} days free, then $${TRYBE_PLAN_PRICE.month} a month`
/** The button that starts it, on the monthly plan only. */
export const TRYBE_TRIAL_CTA = `Try ${TRYBE_PLAN_NAME} free for ${TRYBE_TRIAL_DAYS} days`
/** One trial per creator, said before anyone pays. */
export const TRYBE_TRIAL_ONCE = 'One free trial per creator: if your card or email already had one, your first month is charged the day you join.'
/** The line under the button: what happens to the card. */
export const TRYBE_TRIAL_UNDER_BUTTON = `$0 today, then $${TRYBE_PLAN_PRICE.month} a month from day ${TRYBE_TRIAL_DAYS + 1}. Cancel before then and you pay nothing.`
/** What the free days hold, said the same everywhere: only what works, so no
 *  videos or music while video editing is off (lib/video-editing). */
export const TRYBE_TRIAL_HOLDS = VIDEO_EDITING_OFF
  ? `Your ${TRYBE_TRIAL_DAYS} free days include ${TRIAL_BRAND_SCRIPTS} brand scripts, ${TRYBE_TRIAL.briefReads} brief reads, ${TRYBE_TRIAL.replies} suggested replies and ${TRYBE_TRIAL.dailySends} requests a day. The full month opens on day ${TRYBE_TRIAL_DAYS + 1}.`
  : `Your ${TRYBE_TRIAL_DAYS} free days include ${TRYBE_TRIAL.videos} finished videos, ${TRIAL_BRAND_SCRIPTS} brand scripts, ${TRYBE_TRIAL.briefReads} brief reads, ${TRYBE_TRIAL.replies} suggested replies, ${TRYBE_TRIAL.music} music tracks and ${TRYBE_TRIAL.dailySends} requests a day. The full month opens on day ${TRYBE_TRIAL_DAYS + 1}.`
/** THE BUTTON FOR AN ACCOUNT THAT ALREADY HAD ITS TRIAL (the server says so,
 *  app/api/stripe/trybe-checkout GET): it starts charged, and says it before
 *  anyone pays, instead of promising "$0 today". */
export const TRYBE_NO_TRIAL_CTA = `Get ${TRYBE_PLAN_NAME}`
export const TRYBE_NO_TRIAL_UNDER_BUTTON = `Charged $${TRYBE_PLAN_PRICE.month} when you join, then every month. This account or its email already had its free trial, so there is no second one.`
/** Said on Stripe's own checkout page, beside the pay button. */
export const TRYBE_TRIAL_CHECKOUT_NOTE =`You pay $0 today. ${TRYBE_PLAN_NAME} is charged $${TRYBE_PLAN_PRICE.month} on day ${TRYBE_TRIAL_DAYS + 1} unless you cancel before then from Billing in MVP. ${TRYBE_TRIAL_ONCE}`

/** The server actions TRYBE MVP Plus adds to TRYBE MVP Free's. */
// meta_ads (overnight audit, 2026-12-20): Star brands, a Plus page, has the
// member's SCOUT count each brand's Meta ads and saves the counts here; the
// save was refused on Plus, so every count Plus ran was lost. No AI: SCOUT
// reads Meta's Ad Library in the member's own Chrome, and a count kept less
// than six days is never replaced by a member.
// off_discover and meta_targets (audit, 2026-12-21): What changed's Not on
// Discover view, sold to Free as a Plus page (lib/trybe-upsell), and the
// brand's own Meta page for each count Plus runs from Find brands. Both read
// MVP's own copy, no AI; both were refused on Plus.
export const PAID_EXTRA_ACTIONS: ReadonlySet<string> = new Set(['suggest_reply', 'meta_ads', 'off_discover', 'meta_targets'])

/** The TRYBE pages TRYBE MVP Plus opens beyond TRYBE MVP Free's (lib/trybe-free
 *  FREE_TABS). Star brands and What changed since 2026-12-19 (Seb: "If I'm on
 *  TRYBE MVP Free ... I should only be asked to upgrade to the $39 one"): both
 *  read MVP's own copy of TRYBE with no AI, and with them Plus has every TRYBE
 *  page, so each lock a Free member meets can truthfully offer Plus. The Video
 *  Builder's three stay listed for when video editing is back on. */
export const PLUS_TABS: readonly string[] = ['stars', 'changes', 'studio', 'edits', 'edited']

/** The AI actions TRYBE MVP Plus may call a number of times a billing month
 *  (plusCountWindow), counted from the AI use MVP records under `feature`. */
export const PAID_CAPPED: Record<string, { feature: string; monthly: number; words: string }> = {
  video_plan: { feature: 'trybe_video_plan', monthly: PAID_SCRIPTS_MONTHLY, words: 'sets of brand scripts' },
  brief_read: { feature: 'trybe_brief_read', monthly: PAID_BRIEF_READS_MONTHLY, words: 'brief reads' },
  suggest_reply: { feature: 'trybe_outreach_reply', monthly: PAID_REPLIES_MONTHLY, words: 'suggested replies' },
}

/** The statuses that keep the plan open: paid, or a payment being retried. */
const OPEN = new Set(['active', 'trialing', 'past_due'])

/** The account's TRYBE MVP Plus plan from its integrations row: 'month', 'year',
 *  or null. A row from before the migration (no columns) reads as none. Pure. */
export function trybePlanOf(row: Record<string, unknown> | null | undefined): 'month' | 'year' | null {
  if (!row) return null
  const plan = row.trybe_plan, status = String(row.trybe_plan_status ?? '')
  if ((plan === 'month' || plan === 'year') && OPEN.has(status)) return plan
  return null
}

export type PaidVerdict = { ok: true } | { ok: false; error: string }

/** Whether TRYBE MVP Plus may run this action, before any count. Pure. */
export function paidAllows(action: string): PaidVerdict {
  if (FREE_ACTIONS.has(action) || PAID_EXTRA_ACTIONS.has(action)) return { ok: true }
  return { ok: false, error: `${PRO_ONLY_WORDS[action] || 'This part of TRYBE'} is part of MVP Pro. ${TRYBE_PLAN_NAME} has Find brands, your own requests, the Inbox with suggested replies, ${VIDEO_EDITING_OFF ? '' : 'the Video Builder, '}brand scripts, Upload, Earnings, the Top 100 and What\u2019s working.` }
}

const PRO_ONLY_WORDS: Record<string, string> = {
  match: 'Checking each brand’s fit from its website',
  kickoff: 'A message written for each brand',
  followup: 'A follow-up written for each brand',
  message_links: 'Reading what a brand sent you',
  top100_profile: 'Reading a top creator’s profile',
  intro_script: 'MVP writing the words for your intro video',
  daily_refresh: 'The daily brands',
}

/** What is left of a TRYBE MVP Plus allowance, in words. `resetLabel`: the
 *  day the plan's next month starts (plusCountWindow), since the allowance
 *  follows the billing month, not the 1st. Pure. */
export function paidLeftWords(left: number, monthly: number, words: string, trialing = false, resetLabel?: string | null): string {
  if (trialing) {
    return left > 0
      ? `${left} of ${monthly} ${words} left in your free trial.`
      : `Your ${monthly} ${words} for the free trial are used. The full month opens on day ${TRYBE_TRIAL_DAYS + 1}, when your plan starts.`
  }
  return left > 0
    ? `${left} of ${monthly} ${words} left this month.`
    : `Your ${monthly} ${words} for this month are used. They come back ${resetLabel ? `on ${resetLabel}` : 'when your next billing month starts'}, or Pro has more.`
}

/** The plan in one line, for the billing page and the sales page. Pure. */
export function trybePlanLine(interval: 'month' | 'year'): string {
  return interval === 'year'
    ? `${TRYBE_PLAN_NAME}, $${TRYBE_PLAN_PRICE.year} a year`
    : `${TRYBE_PLAN_NAME}, $${TRYBE_PLAN_PRICE.month} a month`
}

/** What TRYBE MVP Plus includes, said the same on every page: only what
 *  works, so no Video Builder while video editing is off (lib/video-editing). */
export const TRYBE_PLAN_INCLUDES: readonly string[] = [
  'Everything in TRYBE MVP Free',
  ...(VIDEO_EDITING_OFF ? [] : [
    `The Video Builder: ${PAID_VIDEOS_MONTHLY} finished videos a month`,
    'Scripts for every video: the Video Builder writes the hooks, bodies and CTAs for each set',
  ]),
  `${PAID_BRAND_SCRIPTS} brand scripts a month, ${SCRIPTS_PER_SET} at a time, each with its hook, lines, B-roll and call to action`,
  // Seb, 2026-12-19 ("yes go"): the whole What's working tab (TRYBE MVP Free has its Top creators).
  'What\u2019s working: how TRYBE\u2019s Top 100 videos open, with examples to watch, how long they run, who made them, the ads TRYBE brands run longest on Meta and the hook library',
  // Seb, 2026-12-19: Plus holds every TRYBE page (PLUS_TABS).
  'Star brands: the top rated TRYBE brands running the most Meta ads per review',
  'What changed: new brands, pay changes and more Meta ads on TRYBE, day by day',
  `${PAID_BRIEF_READS_MONTHLY} brief reads a month, so the scripts follow each brand\u2019s brief`,
  `${PAID_REPLIES_MONTHLY} replies to brands suggested in your voice a month`,
  `Requests from your own message, up to ${PAID_DAILY_SENDS} a day`,
  `${PAID_REPLY_READS_MONTHLY} AI reads a month of what brands answer about how they count your sales`,
]

/** What a member on TRYBE MVP Plus has today, for the Billing page: the
 *  same list, which already says only what works. */
export const TRYBE_PLAN_INCLUDES_NOW: readonly string[] = TRYBE_PLAN_INCLUDES

/** Why a checkout for TRYBE MVP Plus cannot start, or null when it can. Pure. */
export function trybeCheckoutRefusal(o: { tier: string; isAdmin: boolean; hasLiveSubscription: boolean; onTrybePlan: boolean }): string | null {
  if (!TRYBE_PLAN_LIVE && !o.isAdmin) return `${TRYBE_PLAN_NAME} opens soon. TRYBE MVP Free is open now.`
  if (o.onTrybePlan) return `You are already on ${TRYBE_PLAN_NAME}. Manage it on the Billing page.`
  if (o.tier === 'pro') return `Pro already includes everything in ${TRYBE_PLAN_NAME}, with more.`
  if (o.hasLiveSubscription) return 'Your account already has a plan, so a second one is not started. Manage it on the Billing page.'
  return null
}

/** WHO MAY USE THE VIDEO BUILDER (Seb, 2026-11-30: "Yes, open it to Pro"):
 *  Pro and the MVP team, and a free account on TRYBE MVP Plus. Pro includes all of
 *  TRYBE MVP Plus, so the pages can say so and moving up to Pro keeps the Builder.
 *  Its videos count in the TRYBE allowance of each (lib/review-edit-server
 *  editAllowance). Every gate reads this: the TRYBE page, the Video Builder's
 *  API, its edits and its music. Pure. */
export function videoBuilderOpen(tier: unknown, trybePlan: 'month' | 'year' | null | undefined): boolean {
  // Video editing switched off (lib/video-editing): no one, the team included.
  if (!videoEditingOpen(tier)) return false
  return videoBuilderHad(tier, trybePlan)
}

/** Whether the plan has the Video Builder, video editing switch or not: who
 *  may still watch, download, send and remove the videos it already made. */
export function videoBuilderHad(tier: unknown, trybePlan: 'month' | 'year' | null | undefined): boolean {
  const t = normalizeTier(tier)
  return t === 'pro' || t === 'admin' || !!trybePlan
}

/** A VIDEO BUILDER FEATURE THAT LEFT LABS (Seb, 2026-12-15: "yes open to pro
 *  and free user", of sound effects, MVP's eyes on every clip, the brief's
 *  picture rules check and one long take as one video): everyone the Video
 *  Builder is open to, Pro and TRYBE MVP Plus. TRYBE MVP Free has no Video
 *  Builder, so none of it. One still in Labs stays admin only. */
export function builderFeatureOpen(feature: PreviewFeature, tier: unknown, trybePlan: 'month' | 'year' | null | undefined): boolean {
  return canUsePreview(feature, tier) || (previewOpenToPro(feature) && videoBuilderOpen(tier, trybePlan))
}

/** THE LOOK KIT AND ITS OVERLAYS (Seb, 2026-12-08: "Open the overlays to Pro
 *  and Plus"): the look picker, editing with intent (titles that follow what
 *  is said) and the overlays (an arrow at the product, a call to action
 *  mid-video, reaction stickers), wherever the Video Builder is: Pro, the
 *  team, and TRYBE MVP Plus. A video gets them once its look is not Classic. */
export function lookKitOpen(tier: unknown, trybePlan: 'month' | 'year' | null | undefined): boolean {
  return videoBuilderOpen(tier, trybePlan)
}
