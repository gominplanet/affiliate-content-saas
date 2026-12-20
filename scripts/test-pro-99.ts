// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// PRO AT $99 (Seb, 2026-12-16), RUN BEFORE ITS STRIPE PRICES EXIST.
//
// PRO_99_TEST=1 gives lib/price-schedule two pretend price ids and a go-live
// time of 2026-12-20, so this file checks what members get the moment the
// real ids are filled in: $99 and $990 on every page and at checkout, the
// webhook knowing both prices, nobody's older price kept over $99, the $99
// allowances, and the rule that a billing month which began before the drop
// keeps the $199 allowances to its end (a legacy member's bigger ones too).
//
// Run: npx tsx scripts/test-pro-99.ts
import { readFileSync } from 'node:fs'

process.env.PRO_99_TEST = '1'
Object.assign(process.env, {
  STRIPE_PRICE_PRO: 'price_pro199', STRIPE_PRICE_PRO_ANNUAL: 'price_pro1999',
  STRIPE_PRICE_AMAZON: 'price_amz99', STRIPE_PRICE_AMAZON_ANNUAL: 'price_amz999',
})

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: string) => { if (!ok) failures.push(detail ? `${name}: ${detail}` : name) }

async function main() {
  const S = await import('../lib/price-schedule')
  const T = await import('../lib/tier')
  const ST = await import('../lib/stripe')
  const { X_MONTHLY_CAP } = await import('../lib/usage-cap')
  const FM = await import('../lib/find-moments-limit')
  const { ceilingForTier } = await import('../lib/ai-spend')
  const { shownPriceCents } = await import('../lib/price-guard')
  const { TIERS, effectiveCap, effectivePostCap, LEGACY_PRO_COHORT, PRO_99_CAPS, PRO_199_CAPS } = T

  // ── the price ─────────────────────────────────────────────────────────────
  check('the test switch is on', S.PRO_99_LIVE && S.PRO_99_FROM_ISO === '2026-12-20T00:00:00.000Z')
  check('Pro is $99 a month and $990 a year, with nothing struck',
    TIERS.pro.price === 99 && TIERS.pro.annualPrice === 990 && TIERS.pro.regularPrice === 99, `${TIERS.pro.price} ${TIERS.pro.annualPrice} ${TIERS.pro.regularPrice}`)
  check('the guard compares Stripe against $99 and $990', shownPriceCents('pro', 'month') === 9900 && shownPriceCents('pro', 'year') === 99000)
  check('new buyers are charged the $99 and $990 prices', ST.PRICE_IDS.pro === 'price_test_pro99' && ST.annualPriceIdFor('pro') === 'price_test_pro990')
  check('the webhook knows the new prices and still knows the old ones',
    ['price_test_pro99', 'price_test_pro990', 'price_pro199', 'price_pro1999'].every((id) => ST.PRICE_ID_LIST.pro.includes(id)))
  check('a $99 price is not a "locked in" older price', !ST.isLockedInPrice('price_test_pro99') && !ST.isLockedInPrice('price_test_pro990') && ST.isLockedInPrice('price_pro199'))
  check('a member on $199 who changes plan lands on $99, never back on $199',
    ST.planChangePriceId('pro', 'month', 'price_pro199') === 'price_test_pro99' && ST.planChangePriceId('pro', 'year', 'price_pro1999') === 'price_test_pro990'
    && ST.planChangePriceId('pro', 'month', 'price_amz99') === 'price_test_pro99')

  // ── the allowances ────────────────────────────────────────────────────────
  check('the $99 allowances', TIERS.pro.postsPerMonth === 20 && TIERS.pro.thumbnailsPerMonth === 75 && TIERS.pro.pinsPerMonth === 100
    && TIERS.pro.igPostsPerMonth === 100 && TIERS.pro.assistantMessagesPerMonth === 400 && X_MONTHLY_CAP === 30
    && FM.FIND_MOMENTS_PER_MONTH === 30 && TIERS.pro.monthlyAiSpendCeilingUsd === 75 && TIERS.pro.basePosts === 20)
  check('and the $199 set they replace', PRO_199_CAPS.postsPerMonth === 100 && PRO_199_CAPS.thumbnailsPerMonth === 200 && PRO_199_CAPS.xPostsPerMonth === 75 && PRO_199_CAPS.aiCeilingUsd === 130)
  check('what stays: scripts, photobooth, collabs, clips', TIERS.pro.scriptsPerMonth === 120 && TIERS.pro.photoboothPerMonth === 20 && TIERS.pro.collabsPerMonth === 30)
  check('full use, priced at what members cost, fits under the ceiling and the price',
    PRO_99_CAPS.postsPerMonth * 0.59 + PRO_99_CAPS.xPostsPerMonth * 0.2 + PRO_99_CAPS.thumbnailsPerMonth * 0.24 + (PRO_99_CAPS.pinsPerMonth + PRO_99_CAPS.igPostsPerMonth) * 0.05 + PRO_99_CAPS.findMomentsPerMonth * 0.2 < 99
    && PRO_99_CAPS.aiCeilingUsd < 99)

  // ── a month that began before the drop keeps the $199 allowances ──────────
  const before = '2026-12-10T00:00:00.000Z' // window began before 2026-12-20
  const after = '2027-01-10T00:00:00.000Z'
  const old = '2025-01-01T00:00:00.000Z'     // well before, to keep it ordinary
  check('posts: 100 for the month that began before, 20 from the next', effectivePostCap('pro', before) === 100 && effectivePostCap('pro', after) === 20)
  check('thumbnails: 200 then 75; a legacy member keeps 300 to the end of that month, then 75',
    effectiveCap('pro', 'thumbnailsPerMonth', TIERS.pro.thumbnailsPerMonth, before) === 200
    && effectiveCap('pro', 'thumbnailsPerMonth', TIERS.pro.thumbnailsPerMonth, before, LEGACY_PRO_COHORT) === 300
    && effectiveCap('pro', 'thumbnailsPerMonth', TIERS.pro.thumbnailsPerMonth, after, LEGACY_PRO_COHORT) === 75)
  check('X: 75 then 30 (a legacy member 100 then 30)',
    effectiveCap('pro', 'xPostsPerMonth', X_MONTHLY_CAP, before) === 75 && effectiveCap('pro', 'xPostsPerMonth', X_MONTHLY_CAP, after) === 30
    && effectiveCap('pro', 'xPostsPerMonth', X_MONTHLY_CAP, before, LEGACY_PRO_COHORT) === 100 && effectiveCap('pro', 'xPostsPerMonth', X_MONTHLY_CAP, after, LEGACY_PRO_COHORT) === 30)
  check('collabs: a legacy member keeps 100 that month, then 30 like everyone',
    effectiveCap('pro', 'collabsPerMonth', TIERS.pro.collabsPerMonth, before, LEGACY_PRO_COHORT) === 100 && effectiveCap('pro', 'collabsPerMonth', TIERS.pro.collabsPerMonth, after, LEGACY_PRO_COHORT) === 30)
  check('assistant: 800 then 400', effectiveCap('pro', 'assistantMessagesPerMonth', TIERS.pro.assistantMessagesPerMonth, before) === 800 && effectiveCap('pro', 'assistantMessagesPerMonth', TIERS.pro.assistantMessagesPerMonth, after) === 400)
  check('a member with no billing window yet gets the $99 allowances', effectivePostCap('pro', '') === 20)
  check('find moments: 60 a month (legacy 10 a day) that month, then 30 a month for everyone',
    JSON.stringify(FM.findMomentsAllowance(null, 'pro', before)) === JSON.stringify({ limit: 60, per: 'month' })
    && FM.findMomentsAllowance(LEGACY_PRO_COHORT, 'pro', before).per === 'day'
    && JSON.stringify(FM.findMomentsAllowance(LEGACY_PRO_COHORT, 'pro', after)) === JSON.stringify({ limit: 30, per: 'month' })
    && JSON.stringify(FM.findMomentsAllowance(null, 'pro', after)) === JSON.stringify({ limit: 30, per: 'month' }))
  check('the first free week still runs at a quarter', effectivePostCap('pro', after, null, new Date(Date.now() - 2 * 86_400_000).toISOString()) === 5)
  check('with no period on file the AI ceiling counts by calendar month: $130 in December, $75 from January',
    T.proAiCeilingUsd(new Date('2026-12-28T12:00:00Z')) === 130 && T.proAiCeilingUsd(new Date('2027-01-02T12:00:00Z')) === 75)
  check('the AI ceiling counts by billing month: a month that began before the drop keeps $130 to its end',
    T.proAiCeilingUsd('2026-12-10T00:00:00.000Z') === 130 && T.proAiCeilingUsd('2027-01-10T00:00:00.000Z') === 75)
  check('lib/ai-spend reads Pro’s ceiling from there, by the billing window', /if \(t === 'pro'\) return proAiCeilingUsd\(windowStartISO\)/.test(readFileSync('lib/ai-spend.ts', 'utf8')) && ceilingForTier('pro') === T.proAiCeilingUsd() && ceilingForTier('pro', '2026-12-10T00:00:00.000Z') === 130)
  check('any window that began before the drop keeps the $199 allowance', effectivePostCap('pro', old) === 100)
  check('Amazon is untouched', TIERS.amazon.price === 99 && effectiveCap('amazon', 'thumbnailsPerMonth', TIERS.amazon.thumbnailsPerMonth, after) === TIERS.amazon.thumbnailsPerMonth)

  // ── the real switch is filled in all at once ──────────────────────────────
  const src = readFileSync('lib/price-schedule.ts', 'utf8')
  const set = src.match(/const PRO_99_SET = \{ month: '([^']*)', year: '([^']*)', liveFrom: '([^']*)' \}/)
  check('the real ids and the go-live time sit together in one line', !!set)
  if (set) {
    const [, m, y, from] = set
    check('a month id needs its go-live time, and both are real', m === '' || (/^price_/.test(m) && !Number.isNaN(Date.parse(from)) && (y === '' || /^price_/.test(y))))
  }
}

main().then(() => {
  if (failures.length) {
    console.error(`\n❌ pro-99: ${failures.length} failure(s)\n`)
    for (const f of failures) console.error(`   • ${f}`)
    process.exit(1)
  }
  console.log('✓ pro-99: $99 and $990 at checkout and on the page, the webhook knows them, nobody kept on $199, the $99 allowances from each member’s next billing month, $130 ceiling the month it lands and $75 after')
}).catch((e) => { console.error(e); process.exit(1) })
