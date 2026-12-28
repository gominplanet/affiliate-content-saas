// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TOP OF TRYBE, MENU FIRST (Seb, 2026-12-22: "there is too much information
// on the top of page before seeing the main menus", then "I like B.. go.").
// The menu is the first thing on the page; Your week sits under it; the Video
// Kit is one button; the tour and the join link sit in a New here? row for a
// member's first days; the plan box opens from the top bar's counter.
import { readFileSync } from 'node:fs'
import { parseNewHere, visitNewHere, newHereShows, dayKey, NEW_HERE_DAYS } from '../lib/trybe-new-here'
import { allowanceRows } from '../lib/trybe-frame'

const fails: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) fails.push(name) }

// ── the New here? row ──
let s = parseNewHere(null)
check('a member new to this browser sees the New here? row', newHereShows(visitNewHere(s, '2026-12-22')))
for (let d = 1; d <= NEW_HERE_DAYS; d++) s = visitNewHere(s, `2026-12-${String(10 + d).padStart(2, '0')}`)
check('it shows on its first days', s.days.length === NEW_HERE_DAYS && newHereShows(s))
check('a day counts once, however many pages are opened', visitNewHere(s, '2026-12-11') === s)
s = visitNewHere(s, '2026-12-30')
check('then it hides itself', !newHereShows(s) && !newHereShows(visitNewHere(s, '2026-12-31')))
check('its X hides it for good', !newHereShows({ days: ['2026-12-22'], closed: true }))
check('what is stored survives a reload, and nonsense starts afresh', newHereShows(parseNewHere(JSON.stringify({ days: ['2026-12-22'], closed: false }))) && !newHereShows(parseNewHere(JSON.stringify({ days: [], closed: true }))) && parseNewHere('{oops').days.length === 0 && parseNewHere('{"days":[1,"2026-12-01"]}').days.length === 1)
check('the day is the member\u2019s own', dayKey(new Date(2026, 11, 2, 23, 30)) === '2026-12-02')

// ── the counter's panel ──
check('the counter\u2019s panel lists what was read, and leaves out what was not', JSON.stringify(allowanceRows({ plan: 'plus', scriptsLeft: 48, scriptsMonthly: 50, sendsPerDay: 200, sentToday: 12, repliesLeft: 240, repliesMonthly: 250 }))
  === JSON.stringify([{ label: 'Brand script sets', value: '48 of 50 left' }, { label: 'Suggested replies', value: '240 of 250 left' }, { label: 'Requests today', value: '188 of 200 left' }])
  && allowanceRows({ plan: 'free', scriptsLeft: null, scriptsMonthly: 3, sendsPerDay: 20, sentToday: null }).length === 0 && allowanceRows(null).length === 0)

// ── the page, in order ──
const O = readFileSync('components/labs/TrybeOutreach.tsx', 'utf8')
const at = (needle: string) => O.indexOf(needle)
const order = [
  '<h1 className="sr-only">TRYBE</h1>',
  '{/* START HERE: SCOUT',
  '{/* TRYBE OPEN FIRST:',
  '? <TrybeNav tab={tab}',
  '{/* YOUR WEEK, ONE BAR AT THE TOP',
  '{/* NEW HERE? (Seb, 2026-12-22',
  '{/* TRYBE MVP Plus: what the plan has',
  '{/* What the daily refresh is doing',
  '{/* SETUP CHECK:',
  '{/* Where you are, and what it is for. */}',
]
check('the menu comes first, with only what must be done before TRYBE works above it, then Your week, New here?, the plan box, the team box and the setup check',
  order.every((n) => at(n) >= 0) && order.every((n, i) => i === 0 || at(order[i - 1]) < at(n)))
check('no big header, picture or Video Kit banner above the menu', !/<PageHero/.test(O) && !/<VideoKitBanner/.test(O) && !/New to TRYBE\? Join free on TRYBE/.test(O))
check('New here? holds the tour and the join link, which names TRYBE and says it is MVP\u2019s referral link',
  /\{!preview && newHere && \(/.test(O) && /<span className="text-\[14px\] font-semibold">New here\?<\/span>\s*<TourButton \/>/.test(O)
  && /rel="sponsored noopener noreferrer" title="MVP's referral link"[\s\S]{0,200}Join free on TRYBE <span className="font-normal">\(MVP&rsquo;s referral link\)<\/span>/.test(O)
  && /onClick=\{closeNewHere\}/.test(O) && /visitNewHere\(parseNewHere\(localStorage\.getItem\(NEW_HERE_KEY\)\), dayKey\(new Date\(\)\)\)/.test(O))
check('in the TRYBE-only app the plan box is drawn in the counter\u2019s panel, never above the menu',
  /\{paid && paidInfo && \(!frame \|\| planSlot\) && wrapPlan\(/.test(O) && /const wrapPlan = \(node: React\.ReactNode\) => \(frame \? \(planSlot \? createPortal\(node, planSlot\) : null\) : node\)/.test(O))
check('the team\u2019s Refresh everything button lives in the team box', /\{isAdmin && !preview && \(\n\s*<section/.test(O) && at('REFRESH EVERYTHING, the team') > at('{/* What the daily refresh is doing') && at('REFRESH EVERYTHING, the team') < at('{/* SETUP CHECK:'))

const F = readFileSync('components/layout/TrybeFrame.tsx', 'utf8')
check('the top bar counter opens what is left and the plan, with the way to the next plan',
  /onClick=\{\(\) => planBox\.setOpen\(\(o\) => !o\)\}/.test(F) && /<div ref=\{setPlanSlot\} className="mt-3 empty:hidden" \/>/.test(F) && /planRows\.map/.test(F) && /frame\?\.openUpgrade\(\) \}\}[^\n]*\n\s*\{upKind === 'plus' \? `See what \$\{TRYBE_PLAN_NAME\} adds` : 'See what MVP Affiliate Pro adds'\}/.test(F))
check('TRYBE tells the top bar the replies left too', /repliesLeft: paidInfo\.repliesLeft, repliesMonthly: paidInfo\.repliesMonthly/.test(O))

if (fails.length) { console.error(`trybe top: ${fails.length} failed\n - ${fails.join('\n - ')}`); process.exit(1) }
console.log('trybe top: the menu first, Your week, New here?, the plan box in the top bar')
