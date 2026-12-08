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
check('the Plus button reads the referral once Rewardful is ready', /window\.rewardful\('ready', \(\) => setReferral\(window\.Rewardful\?\.referral \?\? null\)\)/.test(BTN))
check('and sends it with the checkout, even if Ready came late', /body: JSON\.stringify\(\{ interval: period, referral: referral \?\? window\.Rewardful\?\.referral \?\? null \}\)/.test(BTN))
check('the Plus checkout keeps only a Rewardful UUID', /\/\^\[0-9a-f\]\{8\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{12\}\$\/i\.test\(body\.referral\.trim\(\)\)/.test(ROUTE))
check('and hands it to Stripe the way Pro does', /\.\.\.\(referral \? \{ client_reference_id: referral \} : \{\}\)/.test(ROUTE) && /\.\.\.\(referral \? \{ client_reference_id: referral \} : \{\}\)/.test(PRO))

if (fails.length) { console.error('trybe-referral failed:\n - ' + fails.join('\n - ')); process.exit(1) }
console.log('✅ trybe-referral: a TRYBE MVP Plus checkout carries the affiliate’s Rewardful referral to Stripe, like Pro')
