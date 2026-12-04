// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE'S NEW LOOK, BROUGHT IN (Seb, 2026-12-04: "the row of tiles at the top
// ... The samples, scoring, 30 out of 37 fulfilled, needs attention list ...
// a submit video button on every row ... an approval rate gauge"):
// lib/trybe-look and where it is drawn.

import * as React from 'react'
import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { gaugeArcs, arcPath, decidedApproval, scoreLine, scoreLift, needsAttention, samplePill, SUB_COLORS } from '../lib/trybe-look'
import { StatTiles, SegmentGauge, StatusPill } from '../components/labs/trybe-look'
import type { DeadlineItem } from '../lib/trybe-deadline-board'

;(globalThis as unknown as { React: typeof React }).React = React

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 400)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[–—]| - /

// ── the gauge ──
const arcs = gaugeArcs([{ key: 'a', value: 80, color: 'g' }, { key: 'p', value: 10, color: 'b' }, { key: 'r', value: 3, color: 'y' }, { key: 'x', value: 0, color: 'r' }])
check('a part of 0 takes no room; the rest fill the half circle in order, left to right', arcs.length === 3 && arcs[0].from === 0 && arcs[2].to === 180 && arcs[0].to < arcs[1].from && arcs[1].to < arcs[2].from, arcs)
check('each part takes its share: 80 of 93 is the most of it', Math.abs((arcs[0].to - arcs[0].from) - (80 / 93) * 175) < 0.01)
check('nothing to draw draws nothing', gaugeArcs([{ key: 'a', value: 0, color: 'g' }]).length === 0)
check('the half circle runs from the left end over the top to the right end', arcPath(100, 100, 90, 0, 180) === 'M 10 100 A 90 90 0 0 1 190 100' && arcPath(100, 100, 90, 0, 90) === 'M 10 100 A 90 90 0 0 1 100 10')

// ── approval, as TRYBE counts it ──
check('80 approved, 3 revision, 0 rejected is 96%, as TRYBE shows, whatever is pending', Math.round((decidedApproval({ approved: 80, revision: 3, rejected: 0 }) as number) * 100) === 96)
check('none decided yet is no rate, never 0%', decidedApproval({ approved: 0, revision: 0, rejected: 0 }) === null)
check('the four colours: green, blue, amber, red', SUB_COLORS.approved === '#16A34A' && SUB_COLORS.pending === '#2563EB' && SUB_COLORS.revision === '#F59E0B' && SUB_COLORS.rejected === '#DC2626')

// ── the sample score ──
const trybeScore = { score: 81, fulfilled: 30, total: 37, from: 'trybe' as const }
check('"30 of 37 samples fulfilled", and said as TRYBE’s own', scoreLine(trybeScore).line === '30 of 37 samples fulfilled' && scoreLine(trybeScore).from === 'TRYBE’s own score' && scoreLine(trybeScore).score === 81)
check('MVP’s own count says it is MVP’s', /Counted by MVP/.test(scoreLine({ ...trybeScore, from: 'mvp' }).from))
check('no score read says Not read yet, never 0', scoreLine(null).score === null && scoreLine(null).line === 'Not read yet')
check('sending the 5 owed takes 30 of 37 to 35 of 37: 95', JSON.stringify(scoreLift(trybeScore, 5)) === JSON.stringify({ after: 95, n: 5 }))
check('never past every sample, and nothing when nothing is owed or the counts are unknown', scoreLift({ ...trybeScore, fulfilled: 36 }, 5)?.n === 1 && scoreLift(trybeScore, 0) === null && scoreLift({ score: 81, fulfilled: null, total: null, from: 'trybe' }, 3) === null)

// ── needs attention ──
const now = Date.now(), day = 86_400_000
const iso = (d: number) => new Date(now + d * day).toISOString()
const item = (k: string, days: number, fromTrybe = true): DeadlineItem => ({ key: k, brand: `Brand ${k}`, brandId: k, product: `Product ${k}`, dueAt: iso(days), fromTrybe, deliveredAt: iso(days - 14), rowId: k, filmed: false, bucket: days < 0 ? 'late' : days === 0 ? 'today' : days <= 3 ? 'soon' : 'week', days })
const att = needsAttention([item('c', 5), item('a', -2), item('b', 3, false), item('d', 0), item('e', 9), item('f', 12)], 5)
check('soonest first, five shown, all counted', att.total === 6 && att.rows.map((r) => r.key).join('') === 'adbce', att.rows.map((r) => r.key))
check('a late one says how late and what to do', /^2 days late, due /.test(att.rows[0].due) && /ask the brand for a few more days/.test(att.rows[0].detail) && att.rows[0].tone === 'late')
check('today says today', att.rows[1].due === 'Submission due today' && att.rows[1].tone === 'today')
check('a date MVP worked out says about; TRYBE’s own date does not', /^Submission due by about /.test(att.rows[2].due) && /^Submission due by [A-Z][a-z]{2} \d+$/.test(att.rows[3].due))
check('the days left, as TRYBE says them, and never the year', /3 days left\.$/.test(att.rows[2].detail) && /5 days left\.$/.test(att.rows[3].detail) && !att.rows.some((r) => /20\d\d/.test(r.due + r.detail)))
check('no dashes in any of it', !att.rows.some((r) => DASH.test(r.due + r.detail)))

// ── each sample's status ──
check('pending, approved and waiting to ship, on its way, delivered and owed', samplePill({ status: 'pending' }).label === 'Pending' && samplePill({ status: 'approved' }).ship === 'Waiting for brand to ship' && samplePill({ status: 'approved', shippedAt: iso(-1) }).ship === 'On its way' && samplePill({ status: 'shipped' }).ship === 'On its way' && samplePill({ status: 'delivered' }).ship === 'Delivered, video owed')
check('denied, cancelled, and a sample whose video went to the brand', samplePill({ status: 'rejected' }).label === 'Denied' && samplePill({ status: 'declined' }).tone === 'denied' && samplePill({ status: 'cancelled' }).label === 'Cancelled' && samplePill({ status: 'delivered', fulfilled: true }).label === 'Video sent')

// ── the pieces, drawn ──
const tiles = renderToString(React.createElement(StatTiles, { tiles: [
  { key: 'e', icon: null, label: 'Earned', value: '$1,453', line: '$400 in the last 7 days', onClick: () => {} },
  { key: 's', icon: null, label: 'Submissions', value: null },
] })).replace(/<!-- -->/g, '')
check('a tile that opens a page is a button; a number not read says Not read, never 0', /<button[^>]*>[\s\S]*Earned[\s\S]*\$1,453[\s\S]*\$400 in the last 7 days/.test(tiles) && /Submissions[\s\S]*Not read/.test(tiles))
const gauge = renderToString(React.createElement(SegmentGauge, { parts: [{ key: 'a', value: 80, color: SUB_COLORS.approved }, { key: 'p', value: 10, color: SUB_COLORS.pending }], big: '93', caption: '96% approval rate', label: '93 submissions' }))
check('the gauge draws each part and says the number, its rate and what it shows', (gauge.match(/<path /g) || []).length === 3 && /96% approval rate/.test(gauge) && /aria-label="93 submissions"/.test(gauge) && gauge.includes(SUB_COLORS.approved))
check('a status pill says its word', /Approved/.test(renderToString(React.createElement(StatusPill, { pill: samplePill({ status: 'approved' }) }))))

// ── where it is ──
const ADS = read('components/labs/TrybeAds.tsx')
check('Analytics: the gauge with the four counts, and the rate counted as TRYBE counts it', /const rate = !brand && ex\?\.approvalRate != null && subs\.read\?\.source === 'analytics' \? ex\.approvalRate \/ 100 : decidedApproval\(counts\)/.test(ADS) && /<SegmentGauge size=\{220\}/.test(ADS) && /% approval rate`/.test(ADS) && !/approved out of all sent/.test(ADS) && /Approval rate \(approved out of the videos brands decided, as TRYBE counts it\)/.test(ADS) && /still in review are not in it yet/.test(ADS))
const HOME = read('components/labs/TrybeHome.tsx')
check('Home: the row of tiles first, earned, submissions, brands, invites and videos owed, each opening its page', /Your last 30 days on TRYBE<\/p>[\s\S]{0,700}?<div data-tour=\"home-tiles\"><StatTiles tiles=\{tiles\} \/><\/div>/.test(HOME) && ["key: 'earned'", "key: 'subs'", "key: 'brands'", "key: 'invites'", "key: 'owed'"].every((k) => HOME.includes(k)) && /go\('deadlines'\)/.test(HOME) && /go\('invites'\)/.test(HOME))
check('Home: the submissions are the same shared read as Analytics', /useTrybeSubmissions\(canMoney && view !== 'market', '30d'\)/.test(HOME))
const OUT = read('components/labs/TrybeOutreach.tsx')
check('Home gets the invites from TRYBE’s own inbox and the videos due soon', /inviteCount=\{boxInvites \? boxInvites\.invites\.length : null\} owedSoon=\{dueSoon\}/.test(OUT))
const DL = read('components/labs/TrybeDeadlines.tsx')
check('Deadlines: the score, TRYBE’s own when sent, how far it rises, Needs attention with Submit video on every row, and every sample with its status', /setScore\(asSampleScore\(exactScore\) \?\? sampleScoreOf\(r\.json, settled\.samples\)\)/.test(DL) && /<ScoreRing score=\{sl\.score\}/.test(DL) && /Send the \{lift\.n\} video/.test(DL) && /Needs attention/.test(DL) && /<UploadCloud size=\{14\} \/> Submit video<\/button>/.test(DL) && /Make it with MVP/.test(DL) && /Write the scripts/.test(DL) && /<StatusPill pill=\{x\.pill\} \/>/.test(DL))
check('free members get Write the scripts; Plus and Pro make it in the Video Builder', /onScripts=\{\(\) => setTab\('create'\)\}/.test(OUT))

if (failures.length) { console.error(`trybe look: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('trybe look: the tiles, the approval gauge counted as TRYBE counts it, the sample score and how far it rises, Needs attention with Submit video, and every sample with its status')
