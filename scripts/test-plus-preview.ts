// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TEAM'S "VIEW AS TRYBE MVP PLUS" DRAWS TRYBE AS PLUS (Seb, 2026-12-22:
// "when I click on suggested replies, it pops up that I need MVP Affiliate
// Pro"). The preview showed the Plus bar over a page drawn as Free, so the
// inbox showed Free's lock, which in the Plus frame opened the Pro panel.
import { readFileSync } from 'node:fs'
import { plusPreviewAllowances, plusAllowances } from '../lib/trybe-plan'

const fails: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) fails.push(name) }

const p = plusPreviewAllowances(), a = plusAllowances(false)
check('the preview has a fresh month of Plus suggested replies', p.repliesLeft === a.replies && p.repliesMonthly === a.replies && a.replies > 0)
check('the preview has a fresh month of Plus brand scripts and Plus sends', p.scriptsLeft === a.scriptSets && p.scriptsMonthly === a.scriptSets && p.sendsPerDay === a.dailySends)
check('the preview is not a trial', p.trial === null)

const O = readFileSync('components/labs/TrybeOutreach.tsx', 'utf8')
check('only the team, in the Plus view, gets the preview allowances', /d\.isAdmin === true && getViewAsFrame\(\) === 'plus' \? plusPreviewAllowances\(\)/.test(O))
check('a real Plus member still reads their own allowances first', /setPaidInfo\(d\.access === 'paid' && d\.paid \? d\.paid :/.test(O))
check('the inbox opens suggested replies whenever the page is Plus', /free=\{free\} canSuggest=\{paid\}/.test(O) && /const paid = free && !!paidInfo/.test(O))

const V = readFileSync('lib/view-as.ts', 'utf8'), F = readFileSync('components/layout/TrybeFrame.tsx', 'utf8')
check('the preview no longer says the page is drawn as Free', !/drawn as Free/.test(V) && !/drawn as Free/.test(F))

if (fails.length) { console.error(`plus preview: ${fails.length} failed\n - ${fails.join('\n - ')}`); process.exit(1) }
console.log('plus preview: the team\u2019s Plus view draws TRYBE as Plus, suggested replies open')
