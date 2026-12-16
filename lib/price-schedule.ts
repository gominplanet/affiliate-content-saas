// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE PRICES, AND WHY THERE IS NO MARCH 15 RISE ANY MORE.
//
// Seb, 2026-10-05: new members were to pay Amazon $159 and Pro $299 a month
// ($1,590 and $2,990 a year) from March 15, and anyone who joined before kept
// $99 or $199 for good.
//
// Seb, 2026-12-16: the rise is CANCELLED, and Pro drops to $99 a month ($990 a
// year) for everyone, the members who joined at $199 included. Pro's monthly
// AI was measured at $16 to $75 a member, so $99 covers the heaviest member,
// and its allowances were cut to match (lib/tier, PRO_99_CAPS). The drop goes
// live the moment its Stripe prices are in PRO_99_PRICE_IDS below: until then
// every page and checkout stays at $199, so no page quotes a price checkout
// cannot charge, and no member loses allowances before their price falls.
//
// Every price read goes through livePrice(), so the pages, checkout and the
// assistant turn over together. Pure: no server-only imports, so client
// components read it too.

/** Seb, 2026-12-16: "cancel the raise". Nothing below March 15 happens. */
export const PRICE_RISE_CANCELLED = true

/** Midnight at the start of March 15, Pacific time (PDT, UTC-7: the clocks
 *  go forward on March 14). The last US midnight, so nobody in the US loses
 *  the old price before their own March 15 begins. Seb, 2026-10-16: moved
 *  from November 1 to January 1; 2026-11-30: "Pro should go to $299 for new
 *  sign ups on March 15th 2027.. till then keep it at $199". */
export const PRICE_CHANGE_AT = '2027-03-15T07:00:00.000Z'
/** The day in words, for the pages: no year, as every page says it. */
export const PRICE_CHANGE_DAY = 'March 15'

export type PricedTier = 'amazon' | 'pro'
export type PriceInterval = 'month' | 'year'

/** Today's prices until the $99 drop: Pro $199 ($1,999 a year), and the
 *  legacy Amazon plan's $99. */
export const PRICES_BEFORE = { amazon: { month: 99, year: 999 }, pro: { month: 199, year: 1999 } } as const
/** The cancelled rise's prices. Never charged; kept because their Stripe
 *  prices exist and the webhook must still recognise them. */
export const NEW_MEMBER_PRICES = { amazon: { month: 159, year: 1590 }, pro: { month: 299, year: 2990 } } as const

/** Pro at $99 ($990 a year), from 2026-12-16 (Seb). The Stripe price ids,
 *  which are not secrets: the month price switches the whole drop on, and the
 *  year price adds the yearly option. Webhook, checkout, the pages and the
 *  plan allowances all follow PRO_99_LIVE. */
export const PRO_99 = { month: 99, year: 990 } as const
/** FILL ALL THREE TOGETHER: the $99 month price id, the $990 year price id,
 *  and the moment they went live (an ISO time). */
const PRO_99_SET = { month: 'price_1UnLQ12KmjmdOzcfhf52Cjm8', year: 'price_1UnLQP2KmjmdOzcfoTrKwdkE', liveFrom: '2026-12-16T17:12:01.000Z' }
// scripts/test-pro-99 sets PRO_99_TEST=1 to run the $99 plan before its prices
// exist. Nothing in Vercel sets it, and the browser never sees it.
const PRO_99_TEST = typeof process !== 'undefined' && process.env?.PRO_99_TEST === '1'
export const PRO_99_PRICE_IDS: { month: string; year: string } = PRO_99_TEST
  ? { month: 'price_test_pro99', year: 'price_test_pro990' }
  : { month: PRO_99_SET.month, year: PRO_99_SET.year }
export const PRO_99_LIVE = PRO_99_PRICE_IDS.month !== ''
/** The moment the drop went live. A member's billing month that began before
 *  it keeps the $199 allowances to its end (lib/tier steppedCap): allowances
 *  fall from the next bill, with the price. */
export const PRO_99_FROM_ISO: string = PRO_99_TEST ? '2026-12-20T00:00:00.000Z' : PRO_99_SET.liveFrom

export function newPricesLive(now: number = Date.now()): boolean {
  if (PRICE_RISE_CANCELLED) return false
  const override = process.env.NEXT_PUBLIC_NEW_MEMBER_PRICES
  if (override === 'on') return true
  if (override === 'off') return false
  return now >= Date.parse(PRICE_CHANGE_AT)
}

/** The price a NEW buyer is shown and charged right now. */
export function livePrice(tier: PricedTier, interval: PriceInterval, now?: number): number {
  if (tier === 'pro' && PRO_99_LIVE) return PRO_99[interval]
  return (newPricesLive(now) ? NEW_MEMBER_PRICES : PRICES_BEFORE)[tier][interval]
}

/** Time left before the change, or null once it has happened (or is postponed
 *  indefinitely by the override). */
export function timeUntilPriceChange(now: number = Date.now()): { ms: number; days: number; hours: number; minutes: number; seconds: number } | null {
  if (PRICE_RISE_CANCELLED) return null
  if (process.env.NEXT_PUBLIC_NEW_MEMBER_PRICES === 'off' || newPricesLive(now)) return null
  const ms = Date.parse(PRICE_CHANGE_AT) - now
  const s = Math.max(0, Math.floor(ms / 1000))
  return { ms, days: Math.floor(s / 86400), hours: Math.floor((s % 86400) / 3600), minutes: Math.floor((s % 3600) / 60), seconds: s % 60 }
}

/** Is a price rise still ahead? Decides the countdown, the struck "$299 from
 *  March 15" and the tour video whose last lines announce the rise. False
 *  since the rise was cancelled. */
export function priceRiseAhead(now: number = Date.now()): boolean {
  return !PRICE_RISE_CANCELLED && !newPricesLive(now)
}

/** The struck-through "regular" price beside today's price: the price new
 *  members would pay after a rise, or today's price when no rise is ahead (so
 *  the pages show no strike at all). */
export function regularPrice(tier: PricedTier): number {
  return priceRiseAhead() ? NEW_MEMBER_PRICES[tier].month : livePrice(tier, 'month')
}
