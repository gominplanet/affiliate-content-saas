// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A REFERRED TRYBE MVP PLUS SALE CREDITS ITS AFFILIATE (Seb, 2026-12-08:
// "does the rewardful affiliate scheme work with users sharing their code for
// mvptrybe plus users?"). It did not: only Pro's checkout passed Rewardful's
// referral to Stripe. Both checkouts now do, the same way.
//
// Run: npx tsx scripts/test-trybe-referral.ts
import { readFileSync } from 'node:fs'

const read = (p: string) => readFileSync(p, 'utf8')
const fails: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) fails.push(name) }

const BTN = read('components/trybe/TrybePlanButton.tsx')
const ROUTE = read('app/api/stripe/trybe-checkout/route.ts')
const PRO = read('app/api/stripe/checkout/route.ts')
const LAYOUT = read('app/layout.tsx')

check('Rewardful loads on every page, the TRYBE page included', /src="https:\/\/r\.wdfl\.co\/rw\.js"/.test(LAYOUT))
check('the Plus button reads the referral once Rewardful is ready', /window\.rewardful\('ready', \(\) => \{\s*setReferral\(window\.Rewardful\?\.referral \?\? null\)/.test(BTN))
check('and sends it with the checkout, even if Ready came late', /body: JSON\.stringify\(\{ interval: period, referral: referral \?\? window\.Rewardful\?\.referral \?\? null,/.test(BTN))
check('the Plus checkout keeps only a Rewardful UUID', /\/\^\[0-9a-f\]\{8\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{12\}\$\/i\.test\(body\.referral\.trim\(\)\)/.test(ROUTE))
check('and hands it to Stripe the way Pro does', /\.\.\.\(referral \? \{ client_reference_id: referral \} : \{\}\)/.test(ROUTE) && /\.\.\.\(refId \? \{ client_reference_id: refId \} : \{\}\)/.test(PRO) && /const refId = referral \|\|/.test(PRO))

// THE REFERRED BUYER'S 20% (Seb, 2026-12-08: "Yes, give the referred plus buyers the 20%").
check('the Plus button reads the affiliate\u2019s coupon with the referral, and sends it', /setCouponId\(window\.Rewardful\?\.coupon\?\.id \?\? null\)/.test(BTN) && /couponId: couponId \?\? window\.Rewardful\?\.coupon\?\.id \?\? null/.test(BTN))
check('the Plus checkout applies it only when the coupon guard approves it, as Pro does', /couponToApply\(stripe, couponId, 'trybe-checkout'\)/.test(ROUTE) && /\.\.\.\(coupon \? \{ discounts: \[\{ coupon \}\] \} : \{ allow_promotion_codes: true \}\)/.test(ROUTE) && /couponToApply\(stripe, couponId( \|\| metaId\(meta\[SIGNUP_META\.coupon\]\))?, 'checkout'\)/.test(PRO))
check('a coupon id from the browser is a plain id, nothing else', /\/\^\[A-Za-z0-9_-\]\{1,64\}\$\/\.test\(body\.couponId\.trim\(\)\)/.test(ROUTE))
check('a coupon Stripe will not take never stops the sale: opened without it, and the team told', /session = await open\(approvedCoupon\)/.test(ROUTE) && /session = await open\(null\)/.test(ROUTE) && /checkout opened without the affiliate\u2019s discount|checkout opened without the affiliate's discount/.test(ROUTE))
check('the affiliates page promises the discount to anyone who signs up through the link, so it is now true of Plus', /Anyone who signs up through your referral link automatically gets \$\{CAMPAIGN\.audienceDiscount\}/.test(read('app/affiliates/affiliates-client.tsx')))

// THE AFFILIATES PAGE TELLS AFFILIATES HOW TO PROMOTE PLUS (Seb, 2026-12-08).
const AFF = read('app/affiliates/affiliates-client.tsx'), MW = read('lib/trybe-free.ts')
check('the affiliates page shows the TRYBE page link format, as text to copy, with Plus\u2019s prices from lib/trybe-plan', /id="trybe-plus"/.test(AFF) && /<code>trybemvp\.com\/\?via=yourname<\/code>/.test(AFF) && /<code>www\.mvpaffiliate\.io\/trybe-free\?via=yourname<\/code>/.test(AFF) && /TRYBE_PLAN_PRICE\.month/.test(AFF) && /TRYBE_PLAN_PRICE\.year/.test(AFF) && !/href="[^"]*via=yourname/.test(AFF))
check('and trybemvp.com keeps the code when it forwards to the TRYBE page', /return `\$\{base\}\$\{TRYBE_SALES_PAGE\}\$\{q \? `\?\$\{q\}` : ''\}`/.test(MW))

if (fails.length) { console.error('trybe-referral failed:\n - ' + fails.join('\n - ')); process.exit(1) }
console.log('✅ trybe-referral: a TRYBE MVP Plus checkout carries the affiliate’s Rewardful referral to Stripe and gives the referred buyer the affiliate’s approved discount, like Pro; a coupon Stripe refuses never stops the sale')
