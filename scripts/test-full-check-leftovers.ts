// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE LEFTOVERS OF THE FULL CHECK (Seb, 2026-12-07: "Can we fix what is not
// fixed?"). The app side, pinned so none comes back.

import { readFileSync } from 'node:fs'
import { isBurnedVideo } from '../lib/burn-retention'
import { passportShopFallbackNote } from '../lib/link-cloak'

const failures: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) failures.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /—|–| - /

// 1. Assistants see the group queue on the owner's plan, as the server checks it.
const WHO = read('app/api/agency/whoami/route.ts')
const HOOK = read('lib/useAccountTier.ts')
const GQ = read('app/(dashboard)/group-queue/page.tsx')
check('whoami says the owner\'s plan, read by the server, null when unread', /ownerTier = data\?\.tier \? normalizeTier\(data\.tier\) : null/.test(WHO) && /ownerTier, canPublish/.test(WHO))
check('the account plan hook uses the owner\'s plan for an assistant, with a deadline', /j\?\.isVa && j\.ownerTier \? j\.ownerTier : null/.test(HOOK) && /AbortSignal\.timeout\(15_000\)/.test(HOOK))
check('the group queue page gates on the account plan', /const tier = useAccountTier\(\)/.test(GQ) && !/useEffectiveTier\(\)/.test(GQ))

// 2. Still finishing is amber, and the request has a deadline past the server's.
const SM = read('components/content/ScheduleModal.tsx')
check('Still finishing shows as a warning, not a failure', /if \(json\.pending\) \{\s*toast\.warning\(/.test(SM) && SM.indexOf('if (json.pending)') < SM.indexOf("toast.error(json.error || `Schedule failed"))
check('the schedule request waits longer than the server does', /signal: AbortSignal\.timeout\(620_000\)/.test(SM))

// 3. Shop and Levanta links say when Passport did not make them.
const LC = read('lib/link-cloak.ts')
check('shop and Levanta links mint through the detailed Passport call and keep its reason', (LC.match(/notes\?\.push\(passportShopFallbackNote\(minted\.reason, '(shop|Levanta)'\)\)/g) || []).length === 2)
check('the reason reaches the per-product shop link and the Levanta link', /note: \[styleSwapNote\(swap\.changedFrom, swap\.style\), \.\.\.notes\]/.test(LC) && /note: notes\[0\] \?\? null/.test(LC))
check('the words say what went out and that clicks are not counted', /not a public web page/.test(passportShopFallbackNote('unsafe-destination', 'shop')) && /Levanta link went out as it is/.test(passportShopFallbackNote('mint-failed', 'Levanta')) && !DASH.test(passportShopFallbackNote('rate-limited', 'shop')))

// 4. Passport group counts say when some could not be read.
const PG = read('components/passport/PassportGroups.tsx')
check('the groups list reads countsIncomplete and says the totals are a floor', /setCountsIncomplete\(!!d\.countsIncomplete\)/.test(PG) && /Some link counts could not be read just now/.test(PG))

// 5. The brand scripts card says the real day the sets come back.
check('the plan\'s reset date reaches the brand scripts card', /resetsOn: paidInfo\.resetsOn \?\? null/.test(read('components/labs/TrybeOutreach.tsx')) && /paidLeftWords\(free\.left, free\.monthly, 'sets of brand scripts', !!free\.trial, free\.resetsOn \?\? null\)/.test(read('components/labs/TrybeCreate.tsx')))

// 6. The copy without captions and the check sheet go after 30 days too.
check('captionless copies and check sheets are cleaned up', isBurnedVideo('edit-1793210034614-vertical-clean.mp4') && isBurnedVideo('edit-1793210034614-1a2b3c4d-qa.jpg') && !isBurnedVideo('source-edit-1.mp4'))

// 7. Usage shows TRYBE requests a day, counted like the send cap.
const UD = read('app/api/usage/daily/route.ts')
check('the daily usage lists TRYBE requests with the plan\'s own cap', /key: 'trybe_requests', label: 'TRYBE requests'/.test(UD) && /access === 'free' \? FREE_DAILY_SENDS : trialing \? plusAllowances\(true\)\.dailySends : MAX_DAILY_CAP/.test(UD) && /countsTowardCap\(r, now\)/.test(UD))
check('a TRYBE count that fails is left out, never 0', /catch \{ \/\* left out, never shown as 0 used \*\/ \}/.test(UD))

if (failures.length) { console.error(`full check leftovers: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('full check leftovers: assistants on the owner\'s plan, Still finishing in amber, Passport misses said for shop and Levanta links, group counts said when incomplete, the real reset date, captionless copies cleaned, TRYBE requests on Usage')
