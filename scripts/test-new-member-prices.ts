// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE MARCH 15 RISE IS CANCELLED, AND NOBODY IS CHARGED A PRICE THE PAGE DID
// NOT SHOW.
//
// Seb, 2026-10-05: new members were to pay Amazon $159 and Pro $299 from March
// 15, and anyone who joined before kept $99 or $199. Seb, 2026-12-16: "cancel
// the raise", and Pro drops to $99 ($990 a year) for everyone once its Stripe
// prices exist (lib/price-schedule PRO_99_PRICE_IDS). Until then the price is
// $199 on every page and at checkout, before and after March 15, with no
// countdown and no struck price.
//
// Run: npx tsx scripts/test-new-member-prices.ts
import { readFileSync } from 'node:fs'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: string) => { if (!ok) failures.push(detail ? `${name}: ${detail}` : name) }
const r = (p: string) => readFileSync(p, 'utf8')

// Ids as they will sit in Vercel: today's prices in the existing vars, the new
// ones in the *_NEW vars.
Object.assign(process.env, {
  STRIPE_PRICE_AMAZON: 'price_amz99,price_amz79', STRIPE_PRICE_AMAZON_ANNUAL: 'price_amz999',
  STRIPE_PRICE_PRO: 'price_pro199', STRIPE_PRICE_PRO_ANNUAL: 'price_pro1999',
  STRIPE_PRICE_AMAZON_NEW: 'price_amz159', STRIPE_PRICE_AMAZON_ANNUAL_NEW: 'price_amz1590',
  STRIPE_PRICE_PRO_NEW: 'price_pro299', STRIPE_PRICE_PRO_ANNUAL_NEW: 'price_pro2990',
})
delete process.env.NEXT_PUBLIC_NEW_MEMBER_PRICES

let pro99Live = false

async function main() {
  const S = await import('../lib/price-schedule')
  pro99Live = S.PRO_99_LIVE
  const { TIERS } = await import('../lib/tier')
  const ST = await import('../lib/stripe')
  const { shownPriceCents, PRICE_MISMATCH_ERROR } = await import('../lib/price-guard')

  // MARCH 15 (Seb, 2026-11-30: "Pro should go to $299 for new sign ups on March 15th 2027"), first January 1.
  const BEFORE = Date.parse('2027-03-15T06:59:59Z') // 11:59:59 pm March 14, Pacific (PDT)
  const AFTER = Date.parse('2027-03-15T07:00:00Z')  // midnight March 15, Pacific (PDT)
  const realNow = Date.now
  const at = <T>(t: number, f: () => T): T => { Date.now = () => t; try { return f() } finally { Date.now = realNow } }

  // ── the schedule: no rise, by date or by switch ───────────────────────────
  check('the rise is cancelled', S.PRICE_RISE_CANCELLED === true && !S.priceRiseAhead(BEFORE) && !S.priceRiseAhead(AFTER))
  check('the pages still say the day with no year, for the line that says it was cancelled', S.PRICE_CHANGE_DAY === 'March 15')
  check('the prices before the drop: $199 and $1,999 for Pro', S.PRICES_BEFORE.pro.month === 199 && S.PRICES_BEFORE.pro.year === 1999)
  if (S.PRO_99_LIVE) {
    check('March 15 changes nothing: $99 the second before and the second after',
      !S.newPricesLive(BEFORE) && !S.newPricesLive(AFTER) && S.livePrice('pro', 'month', BEFORE) === 99 && S.livePrice('pro', 'month', AFTER) === 99 && S.livePrice('pro', 'year', AFTER) === 990)
  } else {
    check('March 15 changes nothing: $199 the second before and the second after',
      !S.newPricesLive(BEFORE) && !S.newPricesLive(AFTER) && S.livePrice('pro', 'month', BEFORE) === 199 && S.livePrice('pro', 'month', AFTER) === 199 && S.livePrice('pro', 'year', AFTER) === 1999)
  }
  check('there is no countdown', S.timeUntilPriceChange(BEFORE) === null && S.timeUntilPriceChange(AFTER) === null)
  process.env.NEXT_PUBLIC_NEW_MEMBER_PRICES = 'on'
  check("the old 'on' switch cannot bring the rise back", !S.newPricesLive(BEFORE) && !S.priceRiseAhead(BEFORE))
  delete process.env.NEXT_PUBLIC_NEW_MEMBER_PRICES
  check('the $99 drop waits for its Stripe price', S.PRO_99.month === 99 && S.PRO_99.year === 990 && (S.PRO_99_LIVE === (S.PRO_99_PRICE_IDS.month !== '')))

  // ── the page reads the price at the moment it is asked ────────────────────
  if (!S.PRO_99_LIVE) {
    check('TIERS shows $199 before and after March 15, with nothing struck',
      at(BEFORE, () => TIERS.pro.price === 199 && TIERS.pro.regularPrice === 199) && at(AFTER, () => TIERS.pro.price === 199 && TIERS.pro.annualPrice === 1999 && TIERS.pro.regularPrice === 199))
    check('the guard compares against the same number', at(AFTER, () => shownPriceCents('pro', 'month') === 19900 && shownPriceCents('pro', 'year') === 199900))
    check('after March 15 new buyers are still charged today’s prices', at(AFTER, () => ST.PRICE_IDS.amazon === 'price_amz99' && ST.PRICE_IDS.pro === 'price_pro199' && ST.annualPriceIdFor('pro') === 'price_pro1999'))
    check('a member moving plans after March 15 moves at today’s prices', at(AFTER, () => ST.planChangePriceId('pro', 'month', 'price_amz159') === 'price_pro199'))
  }
  check('the refusal says what is happening, without dash punctuation', /checkout is paused/.test(PRICE_MISMATCH_ERROR) && !/[—–]| - /.test(PRICE_MISMATCH_ERROR))
  check('the webhook still knows every price a member may be on',
    ['price_amz99', 'price_amz79', 'price_amz999', 'price_amz159', 'price_amz1590'].every((id) => ST.PRICE_ID_LIST.amazon.includes(id))
    && ['price_pro199', 'price_pro1999', 'price_pro299', 'price_pro2990'].every((id) => ST.PRICE_ID_LIST.pro.includes(id)))
  if (S.PRO_99_LIVE) {
    check('the webhook knows the real $99 and $990 prices as Pro, so a member moved onto one keeps Pro',
      /^price_/.test(S.PRO_99_PRICE_IDS.month) && /^price_/.test(S.PRO_99_PRICE_IDS.year)
        && ST.PRICE_ID_LIST.pro.includes(S.PRO_99_PRICE_IDS.month) && ST.PRICE_ID_LIST.pro.includes(S.PRO_99_PRICE_IDS.year))
  }

  // ── members on an older price keep it when they change plan ───────────────
  if (S.PRO_99_LIVE) {
    // At $99 nobody's older Pro price is a better deal: everyone moves to $99.
    check('an early Amazon member moving to Pro pays $99', at(AFTER, () => ST.planChangePriceId('pro', 'month', 'price_amz99') === S.PRO_99_PRICE_IDS.month))
  } else {
    check('an early Amazon member moving to Pro pays $199', at(AFTER, () => ST.planChangePriceId('pro', 'month', 'price_amz99') === 'price_pro199'))
  }
  check('an early Pro member moving to Amazon pays $99', at(AFTER, () => ST.planChangePriceId('amazon', 'month', 'price_pro199') === 'price_amz99'))
  check('yearly too', at(AFTER, () => ST.planChangePriceId('pro', 'year', 'price_amz999') === (S.PRO_99_LIVE ? S.PRO_99_PRICE_IDS.year : 'price_pro1999')))
  check('the lock is told apart from the never-used rise prices', ST.isLockedInPrice('price_amz79') && !ST.isLockedInPrice('price_pro299') && !ST.isLockedInPrice(null))

  const CO = r('app/api/stripe/checkout/route.ts')
  check('checkout uses the locked price for every plan change',
    /const change = planChangeTarget\(tier, interval, item\.price\)/.test(CO) && /const changePriceId = change\.priceId \?\? priceId/.test(CO)
    && /items: \[\{ id: item\.id, price: changePriceId \}\]/.test(CO) && /items: \[\{ price: changePriceId, quantity: 1 \}\]/.test(CO)
    && !/items: \[\{ id: item\.id, price: priceId \}\]/.test(CO))
  const PU = r('app/api/stripe/preview-upgrade/route.ts')
  check('and the upgrade preview quotes that same price', /planChangeTarget\(tier, interval, item\.price\)/.test(PU) && /items: \[\{ id: item\.id, price: changePriceId \}\]/.test(PU))
  const guardAt = CO.indexOf("await priceMismatch(stripe, priceId, tier as Tier, annualId ? 'year' : 'month', 'checkout')")
  check('checkout compares the Stripe price with the shown one before it changes anything',
    guardAt > 0 && guardAt < CO.indexOf('stripe.subscriptions.update(') && guardAt < CO.indexOf('stripe.checkout.sessions.create('))
  const SP = r('app/api/auth/signup-paid/route.ts')
  // Was pinned to 'month'. Paid signup now honours ?billing=annual (it used to
  // check out a yearly buyer monthly), so it compares at the interval it bills.
  const spAt = SP.indexOf("await priceMismatch(getStripe(), priceId, tier as Tier, annualId ? 'year' : 'month', 'paid signup')")
  check('paid signup checks it before the account is created', spAt > 0 && spAt < SP.indexOf('admin.auth.admin.createUser('))
  check('re-selecting your own plan keeps the price you pay',
    /\(sameInterval && !!item\.price\?\.id && tierIds\.includes\(item\.price\.id\)\)/.test(CO))

  // ── the member sees what they pay ─────────────────────────────────────────
  const PS = r('app/api/stripe/plan-status/route.ts')
  check('plan-status reports the live price and whether it is locked in', /lockedIn: isLockedInPrice\(livePrice\.id\)/.test(PS))
  const BP = r('app/(dashboard)/billing/page.tsx')
  check('billing shows that amount', /paying \? ` · \$\$\{paying\.amountUsd\.toLocaleString\('en-US'\)\}\/\$\{paying\.interval\}` : ''/.test(BP))
  // Pro is $99 for everyone once its prices are live, members who joined at
  // $199 included (checkout charges them $99), so only Amazon keeps a locked
  // price there (overnight audit, 2026-12-20).
  check('and a locked-in member’s plan picker shows the price checkout charges', /price: paying\?\.lockedIn && \(t === 'amazon' \|\| \(t === 'pro' && !PRO_99_LIVE\)\) \? PRICES_BEFORE\[t\]\.month : TIERS\[t\]\.price/.test(BP))

  // ── the sales pages count down and explain the lock ───────────────────────
  const C = r('components/landing/PriceLockCountdown.tsx')
  const jsx = C.slice(C.indexOf('  return ('))
  // 2026-10-07: the founding-price cards read both plans from the schedule too.
  // 2026-10-18: Pro is the one plan sold, so the countdown shows Pro alone.
  check('the countdown reads its numbers from the schedule', /PRICES_BEFORE\.pro\.month/.test(C) && /\$\{NEW_MEMBER_PRICES\.pro\.month\}/.test(C) && /timeUntilPriceChange\(\)/.test(C) && !/\$(99|159|199|299)\b/.test(jsx) && !/PRICES_BEFORE\.amazon|NEW_MEMBER_PRICES\.amazon/.test(C))
  check('it explains the lock in plain words', /locked for as long as you stay subscribed/.test(C) && /Every feature we add is included at that price/.test(C))
  check('it names no year and no dash punctuation', !/20\d\d/.test(jsx) && !/[—–]| - /.test(jsx))
  check('it disappears once the change happens', /if \(over\) return null/.test(C))
  for (const p of ['app/page.tsx', 'app/pricing/page.tsx', 'app/amazon-influencer/page.tsx', 'app/run-your-storefront/page.tsx']) {
    check(`${p} shows the countdown only while a rise is ahead (none now)`, /\{priceRiseAhead\(\) && <PriceLockCountdown /.test(r(p)) && !/newPricesLive\(\) && <PriceLockCountdown/.test(r(p)))
  }
  // Its ending was voiced anew on 2026-12-17: "MVP Pro is $99 a month", no March 15 (scripts/test-mvp-tour).
  check('the hero tour plays only while its $99 ending is the price', /if \(!PRO_99_LIVE \|\| walkthrough\) return <SalesVideo/.test(r('components/landing/islands.tsx')))
  const PL = r('app/partner/page.tsx')
  check('the partner letter quotes one price and no rise', /const later = !priceRiseAhead\(\)/.test(PL) && /const proNow = TIERS\.pro\.price/.test(PL))
  const AD = r('lib/assistant-features-doc.ts')
  check('the assistant says the rise was cancelled', /was cancelled/.test(AD) && /priceRiseAhead\(\)/.test(AD))
  // own-your-blog added: it prints both prices through AdPricingTable and was fully static.
  for (const p of ['app/page.tsx', 'app/amazon-influencer/page.tsx', 'app/run-your-storefront/page.tsx', 'app/own-your-blog/page.tsx']) {
    check(`${p} re-renders on its own, so the new price shows without a deploy`, /export const revalidate = 600/.test(r(p)))
  }

  // ── static copy cannot follow a date, so it quotes no price ───────────────
  const FG = r('public/freeguide/index.html')
  check('the free guide sends readers to the pricing page instead of quoting a price', FG.includes('on the pricing page') && !/plan is \$\d+\/month/.test(FG))
}

main().then(() => {
  if (failures.length) {
    console.error(`\n❌ new-member-prices: ${failures.length} failure(s)\n`)
    for (const f of failures) console.error(`   • ${f}`)
    process.exit(1)
  }
  console.log(pro99Live
    ? '✓ new-member-prices: the March 15 rise is cancelled (no countdown, no struck price); Pro is $99 and $990 before and after March 15, and the webhook knows both prices; early Amazon members keep their price; checkout never charges a price the page did not show'
    : '✓ new-member-prices: the March 15 rise is cancelled (no countdown, no struck price, $199 after March 15 too); Pro $99 waits for its Stripe price; early members keep their price on either plan; checkout never charges a price the page did not show')
})
