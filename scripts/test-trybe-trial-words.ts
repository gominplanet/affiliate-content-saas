// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE MVP PLUS IN ITS 3 FREE DAYS, SAID WITH THE RIGHT NUMBERS (review
// 2026-12-07). In the free days the server sends the trial's allowances
// (2 sets of brand scripts, 10 suggested replies, 50 requests a day), and the
// TRYBE page said them as "From day 4: ... 20 brand scripts a month ... 10
// suggested replies a month ... 50 a day", and Make videos said "TRYBE MVP
// Plus includes 2 sets of brand scripts a month ... a fresh 2 on the 1st".
// What opens on day 4 is the whole month (lib/trybe-plan); what the trial
// holds is said as the trial's.

import { readFileSync } from 'node:fs'
import { VIDEO_EDITING_OFF } from '../lib/video-editing'
import { plusAllowances, TRYBE_TRIAL_HOLDS, TRYBE_TRIAL_DAYS, PAID_BRAND_SCRIPTS, paidLeftWords } from '../lib/trybe-plan'
import { SCRIPTS_PER_SET } from '../lib/trybe-free'
import { trialScriptsTitle, trialScriptsLine } from '../components/labs/TrybeCreate'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 400)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[–—]| - /

// ── the numbers themselves ──
const full = plusAllowances(false), trial = plusAllowances(true)
check('the full Plus month (Option A, $39): 50 sets (500 brand scripts), 500 brief reads, 250 replies, 200 a day; the Video Builder’s 250 videos and 20 music tracks only while editing is on',
  full.videos === 250 && full.scriptSets === 50 && full.scriptSets * SCRIPTS_PER_SET === 500 && PAID_BRAND_SCRIPTS === 500 && full.briefReads === 500 && full.replies === 250 && full.music === 20 && full.dailySends === 200, full)
check('the trial: 20 videos, 2 sets (20 brand scripts), 10 brief reads, 10 replies, 2 music tracks, 50 a day',
  trial.videos === 20 && trial.scriptSets === 2 && trial.scriptSets * SCRIPTS_PER_SET === 20 && trial.briefReads === 10 && trial.replies === 10 && trial.music === 2 && trial.dailySends === 50, trial)
check('what the trial holds is said with the trial numbers', (VIDEO_EDITING_OFF ? /include 20 brand scripts, 10 brief reads, 10 suggested replies and 50 requests a day/ : /20 finished videos, 20 brand scripts, 10 brief reads, 10 suggested replies, 2 music tracks and 50 requests a day/).test(TRYBE_TRIAL_HOLDS) && (!VIDEO_EDITING_OFF || !/videos|music/.test(TRYBE_TRIAL_HOLDS)) && TRYBE_TRIAL_DAYS === 3, TRYBE_TRIAL_HOLDS)

// ── the TRYBE page's Plus card ──
const O = read('components/labs/TrybeOutreach.tsx')
const card = O.slice(O.indexOf('TRYBE MVP Plus: what the plan has'), O.indexOf('TRYBE MVP FREE: what is open'))
check('the card says the month from lib/trybe-plan, never the numbers the server sent for the trial',
  /const full = plusAllowances\(false\)/.test(card)
  && /\{VIDEO_EDITING_OFF \? '' : `the Video Builder \(\$\{full\.videos\} videos a month, each with its script\), `\}/.test(card) && /\{full\.scriptSets \* SCRIPTS_PER_SET\} brand scripts a month\{VIDEO_EDITING_OFF \? '' : ' for ideas'\} \(\{full\.scriptSets\} sets of \{SCRIPTS_PER_SET\}/.test(card)
  && /\{full\.briefReads\} brief reads, \{full\.replies\} suggested replies/.test(card) && /\{VIDEO_EDITING_OFF \? ' a month' : ` and \$\{full\.music\} new music tracks a month`\}/.test(card) && /\{full\.dailySends\} a day/.test(card)
  && !/paidInfo\.scriptsMonthly \* SCRIPTS_PER_SET\} brand scripts a month/.test(card) && !/\{paidInfo\.repliesMonthly\} suggested replies a month/.test(card) && !/\{paidInfo\.sendsPerDay\} a day/.test(card))
check('in the free days the month is said as from day 4, and what is left is said as the trial’s',
  /\{t \? `From day \$\{TRYBE_TRIAL_DAYS \+ 1\}: ` : ''\}/.test(card) && /Left in your free days: \{leftNow\}/.test(card)
  && /`\$\{paidInfo\.scriptsLeft\} of \$\{paidInfo\.scriptsMonthly\}/.test(card) && /`\$\{paidInfo\.repliesLeft\} of \$\{paidInfo\.repliesMonthly\} suggested replies`/.test(card)
  && /!t && paidInfo\.scriptsLeft != null/.test(card) && /!t && paidInfo\.repliesLeft != null/.test(card))
check('the card still says what the free days hold, and when they end', /\{TRYBE_TRIAL_HOLDS\}/.test(card) && /Your free days end /.test(card))

// ── Make videos' brand scripts card ──
check('Make videos is told when the sets are the trial’s', /plan: TRYBE_PLAN_NAME, trial: !!paidInfo\.trial, resetsOn: paidInfo\.resetsOn \?\? null \}/.test(O))
const C = read('components/labs/TrybeCreate.tsx')
check('in the free days Make videos says the trial’s sets, never "a month" or "on the 1st"',
  /free\.trial \? trialScriptsTitle\(free\.monthly, VIDEO_IDEAS, free\.plan\) : freeScriptsTitle/.test(C) && /free\.trial \? trialScriptsLine\(free\.left, free\.monthly, VIDEO_IDEAS, free\.plan\)[\s\S]{0,900}: freeScriptsLine/.test(C)
  && /paidLeftWords\(free\.left, free\.monthly, 'sets of brand scripts', !!free\.trial, free\.resetsOn \?\? null\)/.test(C))
const title = trialScriptsTitle(2, 10, 'TRYBE MVP Plus')
check('the trial title', title === 'Your 3 free days of TRYBE MVP Plus include 2 sets of brand scripts (20 scripts)', title)
const lines = [trialScriptsLine(1, 2, 10), trialScriptsLine(0, 2, 10), trialScriptsLine(null, 2, 10)]
check('what is left of the trial, and the month from day 4', lines[0].startsWith('1 of 2 left in your free days.') && lines[1].startsWith('You have used all 2 for your free days.') && lines.every((l) => /From day 4, TRYBE MVP Plus has 50 sets a month \(500 brand scripts\)\./.test(l)) && lines.every((l) => !/a month, and only|on the 1st/.test(l.split('From day 4')[0])), lines)
check('the line under Write quick scripts says the trial’s words in the free days', /free trial/.test(paidLeftWords(1, 2, 'sets of brand scripts', true)) && !/this month/.test(paidLeftWords(1, 2, 'sets of brand scripts', true)))
check('no dashes in any of it', ![title, ...lines].some((x) => DASH.test(x)))

if (failures.length) {
  console.error(`test-trybe-trial-words: ${failures.length} failed`)
  for (const f of failures) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log('test-trybe-trial-words: the Plus trial is said with the trial’s numbers, and day 4 with the whole month’s')
