// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// FREE TO PLUS, SAID WHERE IT HAPPENS (lib/trybe-upsell; Seb, 2026-12-20: "if
// something is blocked because they're not on Plus, it should be locked, and
// it should tell them what they would be seeing if they were on Plus. And if
// something is capped ... it should tell them what they would have if they
// were on Plus.")
// Pinned: every number is the plan's own; every lock says what Plus shows;
// every Free cap and lock in TRYBE is wired to say so; and nothing Pro-only is
// offered to a Free member inside the TRYBE-only app.
import { readFileSync } from 'node:fs'
import { PLUS_CAPS, PLUS_LOCKS, PLUS_ONLY_ACTIONS, CAP_OF_ACTION, PLUS_OFFERED, PLUS_TOPBAR_LINE, capPlusLine, capCompare, freeCapUsed, lockOfTab, lockTitle } from '../lib/trybe-upsell'
import { TRYBE_PLAN_NAME, TRYBE_PLAN_LIVE, PLUS_TABS, PAID_EXTRA_ACTIONS, PAID_SCRIPTS_MONTHLY, PAID_BRAND_SCRIPTS, PAID_BRIEF_READS_MONTHLY, PAID_REPLIES_MONTHLY, PAID_REPLY_READS_MONTHLY, PAID_DAILY_SENDS } from '../lib/trybe-plan'
import { FREE_SCRIPTS_MONTHLY, FREE_BRAND_SCRIPTS, FREE_BRIEF_READS_MONTHLY, FREE_DAILY_SENDS, FREE_CAPPED, FREE_TABS, WORKING_PLUS_PARTS, freeAllows } from '../lib/trybe-free'

const fails: string[] = []
const check = (name: string, ok: boolean | undefined) => { if (!ok) fails.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[\u2013\u2014]| - /
const YEAR = /\b20\d\d\b/

// The words.
check('offered only while Plus is on sale', PLUS_OFFERED === TRYBE_PLAN_LIVE)
check('each cap says Free\u2019s own number and Plus\u2019s own number',
  PLUS_CAPS.scripts.free.includes(`${FREE_SCRIPTS_MONTHLY} sets`) && PLUS_CAPS.scripts.free.includes(`${FREE_BRAND_SCRIPTS} scripts`)
  && PLUS_CAPS.scripts.plus.includes(`${PAID_SCRIPTS_MONTHLY} sets`) && PLUS_CAPS.scripts.plus.includes(`${PAID_BRAND_SCRIPTS} scripts`)
  && PLUS_CAPS.briefReads.free.startsWith(`${FREE_BRIEF_READS_MONTHLY} `) && PLUS_CAPS.briefReads.plus.startsWith(`${PAID_BRIEF_READS_MONTHLY} `)
  && PLUS_CAPS.sends.free.startsWith(`${FREE_DAILY_SENDS} `) && PLUS_CAPS.sends.plus.includes(`${PAID_DAILY_SENDS} requests a day`))
check('Plus gives more than Free on every cap', PAID_SCRIPTS_MONTHLY > FREE_SCRIPTS_MONTHLY && PAID_BRIEF_READS_MONTHLY > FREE_BRIEF_READS_MONTHLY && PAID_DAILY_SENDS > FREE_DAILY_SENDS)
check('a cap line names TRYBE MVP Plus and its number', capPlusLine('scripts') === `With ${TRYBE_PLAN_NAME}: ${PLUS_CAPS.scripts.plus}.`)
check('a cap comparison says Free first, then Plus', capCompare('sends') === `TRYBE MVP Free: ${PLUS_CAPS.sends.free}. With ${TRYBE_PLAN_NAME}: ${PLUS_CAPS.sends.plus}.`)
check('a used cap says what it was, when it comes back, and what Plus gives', /^Your 3 free sets of brand scripts for this month are used\. They come back on the 1st\. With TRYBE MVP Plus: /.test(freeCapUsed('scripts', 3)) && freeCapUsed('briefReads', 10).includes(`${PAID_BRIEF_READS_MONTHLY} brief reads a month`))
check('the top bar line says Plus\u2019s scripts and requests', PLUS_TOPBAR_LINE.includes(PLUS_CAPS.scripts.plus) && PLUS_TOPBAR_LINE.includes(PLUS_CAPS.sends.plus))
check('every lock has a name, a line naming Plus, and what it shows', Object.values(PLUS_LOCKS).every((l) => l.name && l.line.includes(TRYBE_PLAN_NAME) && l.shows.length > 0))
check('suggested replies and the AI read of an answer say Plus\u2019s monthly number', PLUS_LOCKS.replies.line.includes(`${PAID_REPLIES_MONTHLY} a month`) && PLUS_LOCKS.salesReads.line.includes(`${PAID_REPLY_READS_MONTHLY} reads a month`))
check('the AI read says what Free does instead, first', /^On TRYBE MVP Free, MVP reads the brand\u2019s answer by simple rules\./.test(PLUS_LOCKS.salesReads.line))
check('What\u2019s working shows each part Plus opens, no more', PLUS_LOCKS.working.shows.length === WORKING_PLUS_PARTS.length)
check('lock titles read as sentences', lockTitle('stars') === `Star brands comes with ${TRYBE_PLAN_NAME}` && lockTitle('replies') === `Suggested replies come with ${TRYBE_PLAN_NAME}`)
const words = [...Object.values(PLUS_CAPS).flatMap((c) => [c.free, c.plus]), ...Object.values(PLUS_LOCKS).flatMap((l) => [l.name, l.line, ...l.shows]), PLUS_TOPBAR_LINE, capCompare('scripts'), capCompare('briefReads'), capCompare('sends'), freeCapUsed('scripts', 3), freeCapUsed('briefReads', 10)]
check('no dashes in any of it', !words.some((w) => DASH.test(w)))
check('no year in any of it', !words.some((w) => YEAR.test(w)))
check('no amounts or prices in the lines (the checkout says the price)', !words.some((w) => /\$\d/.test(w)))

// The locks are true: Free cannot open them, Plus can.
check('the locked TRYBE pages are exactly the ones Plus opens and Free does not', ['stars', 'changes'].every((t) => PLUS_TABS.includes(t) && !FREE_TABS.includes(t) && lockOfTab(t) === t) && lockOfTab('find') === null)
check('suggested replies: Free is refused, Plus has them', Object.keys(PLUS_ONLY_ACTIONS).every((a) => !freeAllows(a).ok && PAID_EXTRA_ACTIONS.has(a)))
check('every server cap on Free maps to a Plus cap', Object.keys(FREE_CAPPED).every((a) => !!CAP_OF_ACTION[a]) && Object.keys(CAP_OF_ACTION).every((a) => !!FREE_CAPPED[a]))
check('the server cap numbers are the ones said', FREE_CAPPED.video_plan.monthly === FREE_SCRIPTS_MONTHLY && FREE_CAPPED.brief_read.monthly === FREE_BRIEF_READS_MONTHLY)

// The wiring.
{
  const n = read('components/trybe/PlusNudge.tsx')
  check('PlusNudge draws nothing while Plus is not on sale', (n.match(/if \(!PLUS_OFFERED\) return null/g) || []).length === 3)
  check('a locked part says what it would show and has Plus\u2019s own checkout', /On \{TRYBE_PLAN_NAME\} you would see/.test(n) && /<TrybePlanButton /.test(n) && /data-plus-lock=\{k\}/.test(n))
  check('inside the TRYBE-only app, the way to Plus opens its Plus panel with the reason', /frame\.openUpgrade\(why \? \{ tab: '', label: '', line: why \} : undefined\)/.test(n) && /frame\.openUpgrade\(\{ tab: '', label: '', line: lock\.line \}\)/.test(n))

  const f = read('components/layout/TrybeFrame.tsx')
  check('the Plus panel opens with the reason it was opened', /const why = page\?\.line \? \(kind === 'plus' \? page\.line : null\)/.test(f))
  check('the account menu says what Plus adds to a Free member', /PLUS_TOPBAR_LINE/.test(f))

  const o = read('components/labs/TrybeOutreach.tsx')
  check('Star brands and What changed open locked in place on Free, saying what Plus shows', /if \(proOnly\(t\) && plusLockOf\(t\)\) \{ setLockedTab\(t\); setTab\(t\);/.test(o) && /<PlusLocked k=\{lockOfTab\(lockedTab\)!\}/.test(o))
  check('a locked page never draws its own content behind the lock', /tab === 'changes' && !lockedTab && layout/.test(o) && /tab === 'stars' && !lockedTab/.test(o))
  check('every "sends used" message on Free says Plus\u2019s daily number', (o.match(/\$\{sendsMore\}/g) || []).length >= 5 && /const sendsMore = free && !paid && PLUS_OFFERED \? ` \$\{capPlusLine\('sends'\)\}` : ''/.test(o))
  check('Ready to send compares Free\u2019s daily requests with Plus\u2019s', /\{free && !paid && <PlusCapNote className="mb-3" line=\{capCompare\('sends'\)\} \/>\}/.test(o))
  check('one step up: Pro-only asks are hidden from a Free member in the TRYBE-only app', /free && !\(frame && !paid\)/.test(o) && /proAsk=\{!\(frame && free && !paid\)\}/.test(o) && /\{free \? \(proAsk &&\s*<a /.test(read('components/labs/TrybeWeek.tsx')))

  check('a Plus member is never told they are on TRYBE MVP Free', !/>On TRYBE MVP Free (you search|each brand gets)/.test(o) && (o.match(/On \{paid \? TRYBE_PLAN_NAME : 'TRYBE MVP Free'\}/g) || []).length === 2)
  check('the Plus box says every TRYBE page is open, and the AI reads of brand answers', /\{PAID_REPLY_READS_MONTHLY\} AI reads of what brands answer about your sales/.test(o) && /Every TRYBE page is open to you, including What&rsquo;s working, Star brands and What changed\./.test(o))
  const w = read('components/labs/TrybeWorking.tsx')
  check('What\u2019s working: the locked rest says what Plus shows', /<PlusLocked k="working" /.test(w))

  const i = read('components/labs/TrybeInbox.tsx')
  check('Inbox: where a suggested reply would be, Free sees it come with Plus', /<PlusLockButton k="replies" \/>/.test(i))

  const c = read('components/labs/TrybeCreate.tsx')
  check('Brand scripts: Free is told Plus\u2019s sets and brief reads, and offered Plus, not Pro', /const plusUp = !!free && !free\.plan && !free\.trial && PLUS_OFFERED/.test(c) && /freeScriptsLine\(free\.left, free\.monthly, VIDEO_IDEAS, plusMore\)/.test(c) && /capCompare\('briefReads'\)/.test(c) && (c.match(/<SeePlus /g) || []).length === 2 && /freeLeftWords\(free\.left, free\.monthly, 'sets of brand scripts', plusMore\)/.test(c))

  const a = read('components/labs/TrybeAttribution.tsx')
  check('Sales tracking: Free sees what the AI read on Plus does, beside the rules read', /<PlanCtx\.Provider value=\{plan\}>/.test(a) && /\{plan === 'free' && <PlusCapNote line=\{PLUS_LOCKS\.salesReads\.line\} \/>\}/.test(a) && /<TrybeAttribution plan=\{free \? \(paid \? 'plus' : 'free'\) : null\} \/>/.test(o))
  const ar = read('app/api/attribution/route.ts')
  check('the server\u2019s reason for the rules read names Plus, and is not said twice', /comes with \$\{TRYBE_PLAN_NAME\} \(\$\{PAID_REPLY_READS_MONTHLY\} reads a month\)/.test(ar) && !/by its own rules/.test(ar) && /, so MVP read it by simple rules\./.test(a))

  const r = read('app/api/labs/trybe/route.ts')
  check('the server: a refused Plus action says what Plus gives; a used cap says Plus\u2019s number', /error: plusLock \? PLUS_LOCKS\[plusLock\]\.line : v\.error/.test(r) && /error: cap \? freeCapUsed\(cap, capped\.monthly\) : freeLeftWords\(0, capped\.monthly, capped\.words\)/.test(r))
  check('the visible words in PlusNudge have no dashes', !DASH.test((n.match(/>[^<>{}]*[A-Za-z][^<>{}]*</g) || []).join(' ')))
}

if (fails.length) { console.error('trybe-upsell FAILED:\n  ' + fails.join('\n  ')); process.exit(1) }
console.log('trybe-upsell: all checks passed')
