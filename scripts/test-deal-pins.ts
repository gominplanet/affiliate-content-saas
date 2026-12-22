// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// DEAL RADAR PINS COUNT IN THE 100 PINS (Seb, 2026-12-22: "yes it should").
// A Deal Radar pin, posted now or on a schedule, is refused once the month's
// pins are used, and each one that reaches Pinterest is written down as a pin.
// Team members in Sales tracking stay on the owner's plan, on purpose.
import { readFileSync } from 'node:fs'
import { PIN_FEATURES } from '../lib/usage-cap'
import { countsOnOwnPlan, allCountOnOwnPlan } from '../lib/team-allowance'

const fails: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) fails.push(name) }

check('the pins allowance counts Deal Radar pins with product and blog pins', PIN_FEATURES.includes('deal_pin') && PIN_FEATURES.includes('amazon_pin') && PIN_FEATURES.includes('blog_pin'))
check('a team member\u2019s Deal Radar pin comes out of the owner\u2019s pins', !countsOnOwnPlan('deal_pin') && !allCountOnOwnPlan(PIN_FEATURES))

const Q = readFileSync('lib/deal-quick-post.ts', 'utf8'), B = readFileSync('lib/blog-pin-cap.ts', 'utf8')
const capAt = Q.indexOf("await pinCapBlock(userId, 'deal')"), publishAt = Q.indexOf('await publishDealPin(')
check('a Deal Radar pin checks the month\u2019s pins before it is designed or posted', capAt > 0 && publishAt > capAt && /const pinRes = pinsFull\s*\?\s*\{ ok: false as const/.test(Q))
check('each Deal Radar pin that reaches Pinterest is written down as a pin', /if \(pinRes\.ok\) recordDealPin\(userId, tier\)/.test(Q) && /feature: 'deal_pin'/.test(B))
check('the refusal names Deal Radar pins, and blog pins keep their own words', /Pins made from Deal Radar/.test(B) && /Pins made from blog posts/.test(B) && /export async function blogPinCapBlock\(callerId: string\)[\s\S]{0,80}return pinCapBlock\(callerId, 'blog'\)/.test(B))
check('both the Post button and scheduled deal posts go through that one pin step', /executeDealQuickPost\(/.test(readFileSync('app/api/deal-radar/social-post/route.ts', 'utf8')) && /executeDealQuickPost\(/.test(readFileSync('app/api/cron/process-deal-schedules/route.ts', 'utf8')))
check('Sales tracking on the owner\u2019s plan is written down as kept on purpose', /SALES TRACKING STAYS ON THE OWNER'S PLAN/.test(readFileSync('lib/team-allowance.ts', 'utf8')))

if (fails.length) { console.error(`deal pins: ${fails.length} failed\n - ${fails.join('\n - ')}`); process.exit(1) }
console.log('deal pins: Deal Radar pins count in the 100 pins, refused once they are used')
