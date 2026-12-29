// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHICH STRIPE PORTAL OPENS (Seb: "yes add the second portal"). The cancel
// card's own button opens the portal with no cancel button; every backup door
// keeps the default, so a member can always cancel somewhere.

import { readFileSync } from 'node:fs'
import { portalSetupFor, PORTAL_NO_CANCEL_ID } from '../lib/portal-setup'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (f: string) => readFileSync(f, 'utf8')

check('the cancel card asks for the no-cancel portal', portalSetupFor({ cancelInMvp: true }) === PORTAL_NO_CANCEL_ID)
check('anything else gets Stripe\u2019s default', portalSetupFor(null) === null && portalSetupFor({}) === null && portalSetupFor({ cancelInMvp: 'true' }) === null && portalSetupFor('x') === null)

const R = read('app/api/stripe/portal/route.ts')
check('a refused setup falls back to the default portal', /catch \(e\) \{\n\s+console\.warn\('\[stripe\/portal\] the no-cancel setup was refused/.test(R) && /const session = await stripe\.billingPortal\.sessions\.create\(base\)/.test(R))
check('the route exports only its handler', (R.match(/^export /gm) || []).length === 1)

const C = read('components/billing/PlanCancelCard.tsx')
check('the cancel card\u2019s Card and invoices button says cancelling is in MVP', /cancelInMvp: true/.test(C))
const B = read('app/(dashboard)/billing/page.tsx')
check('the page\u2019s backup button keeps the default portal', /fetch\('\/api\/stripe\/portal', \{ method: 'POST' \}\)/.test(B) && !/cancelInMvp/.test(B))
check('the backup shows only when the cancel card has no plan', /!flowHasPlan && <button type="button" onClick=\{openPortal\}/.test(B))
check('the failed card alert keeps the default portal', !/cancelInMvp/.test(read('components/layout/BillingAlert.tsx')))
check('no imports', !/^import /m.test(read('lib/portal-setup.ts')))

if (failures.length) { console.error(`FAIL (${failures.length})`); for (const f of failures) console.error('  \u2717 ' + f); process.exit(1) }
console.log('ALL PASS')
