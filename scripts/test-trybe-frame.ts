// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TRYBE-ONLY FRAME (lib/trybe-frame; Seb, 2026-12-19: "yes build that").
// Pinned: only the team sees it until it is switched on for members, and
// never outside the Free view; the Dashboard opens TRYBE; the Pro panel says
// the live prices, promises the free week only to a Free member and points
// Free members at Plus; what Pro adds sells no video editing; the top bar
// never says a number it did not read; the bell lists only what waits; and
// the shell, layout and TRYBE page are wired to it.
// ONE STEP UP (Seb, 2026-12-19: "I should only be asked to upgrade to the $39
// one"): a Free member is offered TRYBE MVP Plus while it is on sale, a Plus
// member Pro; Plus opens every TRYBE page, so a lock on Free offers Plus
// truthfully; the Plus list says Plus's own numbers and no video editing.
import { readFileSync } from 'node:fs'
import { trybeOnlyFrame, frameHome, proOffer, PRO_ADDS, PLUS_ADDS, frameUpgrade, upgradeButton, lockedLine, allowanceLines, bellRows, TRYBE_FRAME_FOR_MEMBERS } from '../lib/trybe-frame'
import { livePrice } from '../lib/price-schedule'
import { TRYBE_PLAN_PRICE, TRYBE_PLAN_LIVE, PLUS_TABS, PAID_SCRIPTS_MONTHLY, PAID_DAILY_SENDS, PAID_REPLIES_MONTHLY, TRYBE_PLAN_INCLUDES } from '../lib/trybe-plan'
import { FREE_TABS, FREE_SCRIPTS_MONTHLY, FREE_DAILY_SENDS } from '../lib/trybe-free'

const fails: string[] = []
const check = (name: string, ok: boolean | undefined) => { if (!ok) fails.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[\u2013\u2014]| - /

// Who sees it.
check('every TRYBE MVP Free and Plus member has it (Seb, 2026-12-19: "turn it on for members")', TRYBE_FRAME_FOR_MEMBERS === true && trybeOnlyFrame({ freeView: true, isAdmin: false }) === true)
check('switched off again, a member in the Free view would not see it', trybeOnlyFrame({ freeView: true, isAdmin: false, forMembers: false }) === false)
check('the team sees it on a TRYBE-only app view', trybeOnlyFrame({ freeView: true, isAdmin: true, adminPreview: true }) === true)
check('the team sees it only through View as, never just for being on the team', trybeOnlyFrame({ freeView: true, isAdmin: true }) === false && trybeOnlyFrame({ freeView: true, isAdmin: true, adminPreview: false, forMembers: true }) === false)
check('switched on, a Free or Plus member sees it', trybeOnlyFrame({ freeView: true, isAdmin: false, forMembers: true }) === true)
check('never outside the Free view, team or not', trybeOnlyFrame({ freeView: false, isAdmin: true, adminPreview: true, forMembers: true }) === false && trybeOnlyFrame({ freeView: false, isAdmin: false, forMembers: true }) === false)

// Where it starts.
check('the Dashboard opens TRYBE', frameHome('/dashboard') === '/trybe' && frameHome('/') === '/trybe')
check('every other page stays where it is', frameHome('/trybe') === null && frameHome('/settings') === null && frameHome('/billing') === null && frameHome('/dashboard/x') === null)

// The Pro panel.
{
  const free = proOffer('free'), plus = proOffer('plus')
  const m = livePrice('pro', 'month'), y = livePrice('pro', 'year')
  check('the live Pro prices', free.price === `$${m}` && free.year === `or $${y.toLocaleString('en-US')} a year` && plus.price === free.price && plus.year === free.year)
  check('a Free member is promised the 7 day free week, a Plus member only if they never had Pro', /7 days free/.test(free.note) && /Start 7 days free/.test(free.cta) && /7 days free if you never had Pro/.test(plus.note) && !/free/i.test(plus.cta))
  check('a Plus member hears that Billing moves the plan and charges only the difference', /only the difference/.test(plus.note) && /TRYBE MVP Plus/.test(plus.note))
  check('both go to Pro on Billing', free.href === '/billing?plan=pro' && plus.href === '/billing?plan=pro')
  check('a Free member is shown Plus at its price, on the TRYBE page that sells it', free.plusLink?.href === '/trybe-free#plans' && free.plusLink?.text === `TRYBE MVP Plus, $${TRYBE_PLAN_PRICE.month} a month` && plus.plusLink === null)
  const words = [free, plus].flatMap((o) => [o.price, o.year, o.note, o.cta, o.plusLink?.text || ''])
  check('no dashes and no year in the panel', words.every((w) => !DASH.test(w) && !/\b20\d\d\b/.test(w)))
}
{
  const all = PRO_ADDS.map((a) => `${a.title} ${a.line}`).join(' ')
  check('eight groups, in the menu order', PRO_ADDS.map((a) => a.key).join(',') === 'find,make,post,social,blog,deals,trybe,assistant')
  check('no video editing sold while it is off', !/Video Builder|Review Editor|Dead Space|editing|edit your/i.test(all))
  check('Pro\u2019s own allowances', /20 new blog posts/.test(all) && /75 thumbnails/.test(all) && /100 Instagram designs/.test(all) && /100 pins/.test(all) && /30 X posts/.test(all) && /400 messages/.test(all))
  check('no dashes and no year in what Pro adds', !DASH.test(all) && !/\b20\d\d\b/.test(all))
}

// One step up.
check('Plus is on sale, so a Free member is offered Plus', TRYBE_PLAN_LIVE === true && frameUpgrade('free') === 'plus')
check('a Plus member is offered Pro', frameUpgrade('plus') === 'pro' && frameUpgrade('plus', true) === 'pro')
check('while Plus is not on sale, Free is offered Pro', frameUpgrade('free', false) === 'pro')
check('the button names the plan it offers', upgradeButton('plus').label === 'TRYBE MVP Plus' && upgradeButton('plus').short === 'Plus' && upgradeButton('pro').label === 'MVP Affiliate Pro' && upgradeButton('pro').short === 'Pro')
{
  const ui = read('components/labs/TrybeOutreach.tsx')
  const tabIds = [...ui.slice(ui.indexOf('const TABS: Array<'), ui.indexOf('const TABS: Array<') + 8000).matchAll(/\{ id: '([a-zA-Z0-9]+)', label: '/g)].map((m) => m[1])
  check('the TRYBE tabs were read', tabIds.length >= 20 && tabIds.includes('stars') && tabIds.includes('changes'))
  check('Plus opens every TRYBE page Free does not, so every lock on Free can offer Plus', tabIds.every((t) => FREE_TABS.includes(t) || PLUS_TABS.includes(t)))
  check('Star brands and What changed open on Plus (Seb, 2026-12-19)', PLUS_TABS.includes('stars') && PLUS_TABS.includes('changes'))
}
check('a lock on Free says the page comes with Plus', lockedLine({ plan: 'free', tab: 'stars', label: 'Star brands', plusOnSale: true }) === 'Star brands comes with TRYBE MVP Plus.')
check('a lock on Free while Plus is not on sale says Pro', lockedLine({ plan: 'free', tab: 'stars', label: 'Star brands', plusOnSale: false }) === 'Star brands comes with MVP Affiliate Pro.')
check('the Pro panel never claims a page Plus already has', lockedLine({ plan: 'plus', tab: 'changes', label: 'What changed', plusOnSale: true }) === null)
check('no page named, no line', lockedLine({ plan: 'free', tab: 'stars', label: '' }) === null)
{
  const all = PLUS_ADDS.map((a) => `${a.title} ${a.line}`).join(' ')
  check('what Plus adds, with Plus\u2019s own numbers beside Free\u2019s', all.includes(`${PAID_SCRIPTS_MONTHLY} sets a month`) && all.includes(`instead of ${FREE_SCRIPTS_MONTHLY}`) && all.includes(`Up to ${PAID_DAILY_SENDS} requests a day`) && all.includes(`instead of ${FREE_DAILY_SENDS}`) && all.includes(`${PAID_REPLIES_MONTHLY} replies`))
  check('Star brands, What changed and all of What\u2019s working are in the Plus list', /Star brands/.test(all) && /What changed/.test(all) && /What\u2019s working/.test(all))
  check('no video editing sold in the Plus list', !/Video Builder|Review Editor|Dead Space|editing|edit your/i.test(all))
  check('no dashes and no year in what Plus adds', !DASH.test(all) && !/\b20\d\d\b/.test(all))
  check('the plan\u2019s own list says Star brands and What changed too', TRYBE_PLAN_INCLUDES.some((l) => /^Star brands/.test(l)) && TRYBE_PLAN_INCLUDES.some((l) => /^What changed/.test(l)))
  check('Pro no longer claims Star brands or What changed', !/Star brands|What changed/.test(PRO_ADDS.map((a) => a.line).join(' ')))
}

// The top bar's allowance.
check('nothing read, nothing said', allowanceLines(null).length === 0)
{
  const l = allowanceLines({ plan: 'free', scriptsLeft: 2, scriptsMonthly: 3, sendsPerDay: 20, sentToday: 5 })
  check('sets and requests left, as read', l[0] === '2 of 3 script sets left' && l[1] === '15 of 20 requests left today')
  const n = allowanceLines({ plan: 'plus', scriptsLeft: null, scriptsMonthly: 50, sendsPerDay: 200, sentToday: null })
  check('a number not read is left out, never said as 0', n.length === 0)
  const o = allowanceLines({ plan: 'free', scriptsLeft: 0, scriptsMonthly: 1, sendsPerDay: 20, sentToday: 30 })
  check('one set is a set, and over the cap is 0 left, not below', o[0] === '0 of 1 script set left' && o[1] === '0 of 20 requests left today')
}

// The bell.
check('nothing waiting, no rows', bellRows({ unread: 0, invites: 0, due: 0 }).length === 0)
{
  const r = bellRows({ unread: 1, invites: 2, due: 3 })
  check('each row opens its TRYBE page', r.map((x) => x.href).join(',') === '/trybe?tab=inbox,/trybe?tab=invites,/trybe?tab=deadlines')
  check('the rows say what waits, one and many', r[0].text === '1 brand chat waiting' && r[1].text === '2 brands invited you' && r[2].text === '3 sample videos due soon')
}

// Wiring.
{
  const shell = read('components/layout/DashboardShellV2.tsx')
  check('the shell decides the frame from the Free view and the team\u2019s View as', /const trybeFrame = trybeOnlyFrame\(\{ freeView, isAdmin, adminPreview: !!viewFrame \}\)/.test(shell) && /const framePlan: FramePlan = isAdmin \? \(viewFrame \?\? 'free'\)/.test(shell))
  check('no left menu in the frame', /\{!trybeFrame && <>\s*\{mobileOpen && \(/.test(shell))
  check('the frame top bar replaces the usual one', /\{trybeFrame \? \(\s*<TrybeFrameBar /.test(shell))
  check('the frame wraps the main column', /<TrybeFrameProvider on=\{trybeFrame\} plan=\{framePlan\}>/.test(shell))
  check('the Dashboard is sent to TRYBE in the frame', /const to = frameHome\(pathname\)/.test(shell) && /router\.replace\(to\)/.test(shell))
  check('the bell reads TRYBE\u2019s alerts in the frame', /useTrybeAlerts\(canUsePreview\('trybe_outreach', effectiveTier\) \|\| trybeFrame, pathname\)/.test(shell))
  check('no usage strip, Amazon tag nudge or section strip in the frame', /!trybeFrame && <UsageBar \/>/.test(shell) && /\{!trybeFrame && <AmazonTagNudge \/>\}/.test(shell) && /!amazonLocked && !trybeFrame && sectionNav/.test(shell))
  check('the free view is worked out once', (shell.match(/const freeView = /g) || []).length === 1)

  const layout = read('app/(dashboard)/layout.tsx')
  check('a member opening the Dashboard is sent to TRYBE before it draws', /if \(freeLocks && TRYBE_FRAME_FOR_MEMBERS\) \{\s*const to = frameHome\(\(await headers\(\)\)\.get\('x-pathname'\) \|\| ''\)\s*if \(to\) redirect\(to\)/.test(layout))
  check('the layout reads the Plus plan safely, only for the frame', /const trybePlan = freeLocks && TRYBE_FRAME_FOR_MEMBERS \? await trybePlanFor\(supabase, user\.id\) : null/.test(layout) && /trybePlan=\{trybePlan\}/.test(layout))

  const o = read('components/labs/TrybeOutreach.tsx')
  check('a locked page opens the upgrade panel in the frame, naming the page', (o.match(/if \(frame\) openUp\(t( as Tab)?\); else setLockedTab\(/g) || []).length === 2 && /frame\?\.openUpgrade\(\{ tab: t, label: TABS\.find\(\(x\) => x\.id === t\)\?\.label \|\| '' \}\)/.test(o))
  check('Plus opens its pages on the TRYBE page', /!\(paid && PLUS_TABS\.includes\(t\)\)/.test(o))
  check('outside the frame, a Plus page on Free offers Plus', /const plusOpens = !!lockedTab && free && !paid && TRYBE_PLAN_LIVE && PLUS_TABS\.includes\(lockedTab\)/.test(o) && /comes with \$\{TRYBE_PLAN_NAME\}/.test(o))
  check('TRYBE tells the frame its pages and its allowance', /frame\.setPages\(navGroups\(/.test(o) && /frame\.setAllowance\(a\)/.test(o))
  check('no Free box and no second See Pro in the frame', /\{free && !paid && !frame && \(/.test(o) && /\{!frame && <a href="\/billing\?plan=pro"/.test(o))

  const nav = read('components/labs/TrybeNav.tsx')
  check('the TRYBE menu and the page search share one list', /export function navGroups\(/.test(nav) && /const groups = navGroups\(\{ layout, topBoard, adWatch, amazonMatch, attribution, studio, editingOff \}\)/.test(nav))

  const f = read('components/layout/TrybeFrame.tsx')
  check('the upgrade panel is a dialog that Escape closes', /role="dialog" aria-modal="true"/.test(f) && /e\.key === 'Escape'\) onClose\(\)/.test(f))
  check('off, the frame is not found and draws no panel', /on \? \{ openUpgrade, setAllowance, setPages \} : null/.test(f) && /\{on && panel && <UpgradePanel /.test(f))
  check('the Plus panel checks out through Plus\u2019s own button (its free days and what the card pays)', /kind === 'plus' \? <PlusFooter \/> : <ProFooter /.test(f) && /<TrybePlanButton /.test(f))
  check('the top bar button names the plan one step up', /const upKind = frameUpgrade\(plan\)\n  const up = upgradeButton\(upKind\)/.test(f) && /\{up\.label\}/.test(f))
  check('the SCOUT link names the Chrome Web Store', /SCOUT in the Chrome Web Store/.test(f))
  check('the team can always get back to the admin view, and switch views, with no left menu', /Back to the admin view/.test(f) && /chooseViewAs\('admin'\)/.test(f) && /VIEW_AS_OPTIONS\.map\(\(o\) => <option/.test(f))
  check('no app tour markers in the frame (that tour describes full MVP)', !/data-tour="app-/.test(f))
  const visible = (f.match(/>[^<>{}]*[A-Za-z][^<>{}]*</g) || []).join(' ')
  check('no dashes in the frame\u2019s words', !DASH.test(visible))
}

if (fails.length) { console.error('trybe-frame FAILED:\n  ' + fails.join('\n  ')); process.exit(1) }
console.log('trybe-frame: all checks passed')
