// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EVERY SORT IN FIND BRANDS EITHER MOVES THE ROWS OR SAYS WHY NOT (Seb,
// 2026-12-16: room, samples, approves, answers and decides "do not move the
// needle at all"). They sorted; MVP had the value for none of the brands on
// screen, so every row tied and the list looked untouched. Now the table says
// how many brands each sort can order, says so plainly when it is none, and
// decides and answers sort by what the row shows, TRYBE's own scores included.

import * as React from 'react'
import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import TrybeBrandTable, { sortKeyOf, sortNote } from '../components/labs/TrybeBrandTable'
;(globalThis as unknown as { React: typeof React }).React = React

const fails: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 300)}` : ''}`) }
const DASH = /[–—]| - /

// Decides and answers: members' results first, then TRYBE's own score, as the row shows them.
const fastMembers = { review: { reviewDays: 3 } }, slowMembers = { review: { reviewDays: 20 } }
const trybeFast = { trybe_parts: { reviews: 90, chat: 80 } }, trybeSlow = { trybe_parts: { reviews: 20, chat: 10 } }
const d = (b: object) => sortKeyOf(b as Record<string, unknown>, 'decides') as number
check('decides: members’ fastest first, then TRYBE’s own review score, unknown last', d(fastMembers) > d(slowMembers) && d(slowMembers) > d(trybeFast) && d(trybeFast) > d(trybeSlow) && sortKeyOf({}, 'decides') === null)
const a = (b: object) => sortKeyOf(b as Record<string, unknown>, 'answers') as number
check('answers: members’ answer rate first, then TRYBE’s own chat score, unknown last', a({ replies: { rate: 0.1 } }) > a(trybeFast) && a(trybeFast) > a(trybeSlow) && a({ replies: { rate: 0.6 } }) > a({ replies: { rate: 0.1 } }) && sortKeyOf({}, 'answers') === null)

// The words.
const none = sortNote('approves', 0, 50) || ''
check('none known: says the order did not change, and why', /^None of these 50 brands has an approval rate yet, so the order did not change\. An approval rate shows once 5 MVP members have results with a brand\.$/.test(none), none)
const some = sortNote('room', 3, 50) || ''
check('some known: they lead, the rest keep their order', some === '3 of 50 brands have a room read, so they come first. The other 47 keep their order below.', some)
check('one known reads as one', (sortNote('samples', 1, 9) || '').startsWith('1 of 9 brands has a samples read, so it comes first.'))
check('all known: nothing to say', sortNote('rating', 50, 50) === null && sortNote('rating', 0, 0) === null)
const all = (['room', 'samples', 'approves', 'answers', 'decides', 'rating', 'meta', 'pay'] as const).map((c) => sortNote(c, 0, 12) || '').join(' ')
check('every one of the five Seb named says why, with no dashes', ['room', 'samples', 'approves', 'answers', 'decides'].every((c) => (sortNote(c as 'room', 0, 5) || '').split('.').length > 2) && !DASH.test(all), all)

// Drawn: the count is on each button, and the line sits over the table.
const brands = [{ brand_id: '1', name: 'Alpha', review_rating: 4.5 }, { brand_id: '2', name: 'Beta' }]
const html = renderToString(React.createElement(TrybeBrandTable, { brands, picked: new Set<string>(), onPick: () => {}, taken: [], preview: false, whereOf: () => null })).replace(/<!-- -->/g, '')
check('each sort button says how many brands it can order', /title="How many of MVP members’ videos it approved, once 5 members have results\. None of these 2 brands has it yet\. Press to sort\."/.test(html) && /title="Creators’ stars on TRYBE\. 1 of 2 brands have it\. Press to sort\."/.test(html), html.slice(0, 200))
const T = readFileSync('components/labs/TrybeBrandTable.tsx', 'utf8')
check('the line is a status over the table, said as Sorted by', /<p role="status"[^>]*>\s*\{note && sort \? <><span className="font-semibold">Sorted by \{colOf\(sort\.col\)\.short\}:<\/span> \{note\}<\/> : null\}/.test(T))
check('a sort with nothing to order is dimmed, still pressable', /opacity: known === 0 && brands\.length \? 0\.55 : 1/.test(T))

// Meta-counted sales first (Seb, 2026-12-18): Meta's numbers, then both, then Trybe's own tracking, then none.
const k = (by: string | null) => sortKeyOf({ counted_by: by } as Record<string, unknown>, 'counted')
check('counted: Meta first, then both, then Trybe, brands paying nothing on sales last', (k('platform') as number) > (k('both') as number) && (k('both') as number) > (k('trybe') as number) && k(null) === null && sortKeyOf({}, 'counted') === null)
const noneCounted = sortNote('counted', 0, 7) || ''
check('counted, none known: says why without a "yet", since there is no rule to wait for', noneCounted === 'None of these 7 brands has a rule paying on sales, so the order did not change. They pay only per video, on ad spend or per click, so no one counts their sales for pay.', noneCounted)
check('counted sits under Pay and goes in the sheet', /facts: \['pay', 'month', 'paidOut', 'retainer', 'counted'\]/.test(T) && /'Sales counted by'/.test(T) && /short: 'Meta-counted sales first'/.test(T))

if (fails.length) { console.error(`trybe-table-sorts: ${fails.length} failed\n  ${fails.join('\n  ')}`); process.exit(1) }
console.log('trybe-table-sorts: every sort orders the rows or says why it cannot, and decides and answers sort by what the row shows')
