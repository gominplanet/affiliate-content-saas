// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// DEADLINES, UNDER HOME (Seb, 2026-12-02: "call it Deadlines and have it a
// sub menu of Home .. super important and needs to be prominent .. when users
// have multiple brands we need to be able to alert them of submission
// deadlines easily and quickly and very visually").

import { readFileSync } from 'node:fs'
import { deadlineItems, bucketOf, bucketCounts, headline, countdownWords, dueLine, deadlineStrip, byBrand, initials, BUCKETS, BUCKET_WORDS, type SavedSample } from '../lib/trybe-deadline-board'
import type { SampleDeadline } from '../lib/trybe-sample-deadlines'
import { FREE_TABS } from '../lib/trybe-free'
import { GROUPS_V3 } from '../components/labs/TrybeNav'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DAY = 86_400_000
const NOW = new Date(2026, 11, 2, 12, 0).getTime()
const at = (d: number) => new Date(NOW + d * DAY).toISOString()
const row = (id: string, brand: string, product: string, d: number | null, extra: Partial<SavedSample> = {}): SavedSample => ({ id, brand_id: `b-${brand}`, brand_name: brand, product, due_at: d == null ? null : at(d), due_estimated: true, delivered_at: d == null ? null : at(d - 14), filmed_at: null, submitted_at: null, trybe_fulfilled: null, ...extra })

// ── WHICH SAMPLES ARE OWED ──
const saved = [
  row('1', 'Groove', 'Alpha Ring', -2), row('2', 'Svaha', 'Twirl Dress', -2), row('3', 'Reflex', 'Sticks', 0, { due_estimated: false, filmed_at: at(-1) }),
  row('4', 'TAO', 'Toothbrush', 2), row('5', 'Cheeky', 'Night Guard', 5), row('6', 'Groove', 'Life Belt', 11),
  row('7', 'Ekster', 'Cardholder', 3, { submitted_at: at(-1) }), row('8', 'Oros', 'Lamp', 1, { trybe_fulfilled: true }),
  row('9', 'Old', 'Gone', -20), row('10', 'NoDate', 'Thing', null),
]
const items = deadlineItems(saved, null, NOW)
check('from what MVP kept: one ticked Submitted, one TRYBE says was fulfilled, one closed (over 14 days late) and one with no date are left out', items.map((x) => x.product).join() === 'Alpha Ring,Twirl Dress,Sticks,Toothbrush,Night Guard,Life Belt', items.map((x) => x.product))
check('soonest first, each in its bucket with its days', items.map((x) => `${x.bucket}:${x.days}`).join() === 'late:-2,late:-2,today:0,soon:2,week:5,later:11')
check('the saved sample is carried, to tick Submitted; filmed is said', items[2].rowId === '3' && items[2].filmed && items[2].fromTrybe && !items[0].fromTrybe)
const live: Array<SampleDeadline & { cancelled?: boolean }> = [
  { id: 'a', brandId: 'b-Groove', brand: 'Groove', product: 'Alpha Ring', status: 'delivered', requestedAt: null, approvedAt: null, shippedAt: null, deliveredAt: at(-15), dueAt: at(-1), dueFromTrybe: true, fulfilled: false },
  { id: 'b', brandId: 'b-New', brand: 'New Brand', product: 'Mug', status: 'delivered', requestedAt: null, approvedAt: null, shippedAt: null, deliveredAt: at(-10), dueAt: at(4), dueFromTrybe: false, fulfilled: null },
  { id: 'c', brandId: 'b-X', brand: 'X', product: 'Cancelled thing', status: 'cancelled', requestedAt: null, approvedAt: null, shippedAt: null, deliveredAt: null, dueAt: at(1), dueFromTrybe: true, fulfilled: null, cancelled: true },
  { id: 'd', brandId: 'b-Ekster', brand: 'Ekster', product: 'Cardholder', status: 'delivered', requestedAt: null, approvedAt: null, shippedAt: null, deliveredAt: at(-11), dueAt: at(3), dueFromTrybe: true, fulfilled: false },
]
const fresh = deadlineItems(saved, live, NOW)
check('read from TRYBE this visit, TRYBE’s dates win; cancelled left out; one ticked Submitted on MVP still done', fresh.map((x) => `${x.product}:${x.days}`).join() === 'Alpha Ring:-1,Mug:4' && fresh[0].rowId === '1' && fresh[1].rowId === null, fresh.map((x) => `${x.product}:${x.days}`))

// ── HOW IT IS SAID ──
check('the buckets', bucketOf(-1) === 'late' && bucketOf(0) === 'today' && bucketOf(1) === 'soon' && bucketOf(3) === 'soon' && bucketOf(4) === 'week' && bucketOf(7) === 'week' && bucketOf(8) === 'later' && BUCKETS.map((b) => BUCKET_WORDS[b]).join() === 'Late,Due today,Next 3 days,This week,Later')
const c = bucketCounts(items)
check('counts per bucket and across how many brands', c.late.n === 2 && c.late.brands === 2 && c.today.n === 1 && c.soon.n === 1 && c.week.n === 1 && c.later.n === 1)
check('the headline says what is pressing first, then the whole', headline(items) === '2 late, 1 due today, 1 in the next 3 days. 6 sample videos owed to 5 brands.' && headline([]) === 'Nothing due: no sample video is owed right now.'.replace('owed right now', 'owed to a brand right now') && /^Nothing due in the next 3 days\. 1 sample video owed to 1 brand\.$/.test(headline(items.filter((x) => x.bucket === 'week'))), headline(items))
check('the countdown on each card', countdownWords(-2) === '2 days late' && countdownWords(-1) === '1 day late' && countdownWords(0) === 'Due today' && countdownWords(1) === '1 day left' && countdownWords(9) === '9 days left')
check('the date line says when it was delivered, and when the date was worked out', /^Delivered [A-Z][a-z]{2} \d+\. Due about [A-Z][a-z]{2} \d+: 2 days late \(14 days from delivery; TRYBE did not send the date\)$/.test(dueLine(items[0], NOW)) && /: today$/.test(dueLine(items[2], NOW)), dueLine(items[0], NOW))

// ── THE STRIP AND BY BRAND ──
const strip = deadlineStrip(items, NOW)
check('the strip: late in one cell, then today and the next 13 days', strip.length === 15 && strip[0].label === 'Late' && strip[0].items.length === 2 && strip[0].worst === 'late' && strip[1].label === 'Today' && strip[1].today && strip[1].items.length === 1 && strip[3].items.length === 1 && strip[3].worst === 'soon' && strip[6].items.length === 1 && strip[12].items.length === 1 && strip[12].worst === 'later')
const brands = byBrand(items)
check('by brand: the brand with the most pressing sample first, each with its samples', brands[0].brand === 'Groove' && brands[0].items.length === 2 && brands[0].late === 1 && brands[0].next.product === 'Alpha Ring' && brands.map((b) => b.brand).join() === 'Groove,Svaha,Reflex,TAO,Cheeky', brands.map((b) => b.brand))
check('a brand badge', initials('Svaha USA') === 'SU' && initials('Groove') === 'GR' && initials('TAO Clean') === 'TC')

// ── WHERE IT SITS ──
const home = GROUPS_V3[0]
check('Deadlines is under Home, after Today and Invites, and carries the red number', home.items.map((i) => i.label).join() === 'Today,Brand invites,Deadlines,Samples,This week,What changed' && home.items[2].tabs[0] === 'deadlines' && home.items[2].count === 'due')
check('open on TRYBE MVP Free too', FREE_TABS.includes('deadlines'))
const O = read('components/labs/TrybeOutreach.tsx')
check('the page, with every way to deal with a sample', /\{tab === 'deadlines' && \(\s*<TrybeDeadlines canRead=\{canMyBrands\} onDue=\{setLiveDue\}/.test(O) && /onAsk=\{\(x\) => \{ setOpenChat/.test(O.slice(O.indexOf("tab === 'deadlines'"))))
check('first on Today when anything is late or due within 3 days, one press away', /tab === 'home' && v2 && !preview && dueSoon > 0 && \(\s*<button type="button" onClick=\{\(\) => go\('deadlines'\)\}/.test(O) && /late or due within 3 days/.test(O))
const D = read('components/labs/TrybeDeadlines.tsx')
check('read fresh from TRYBE through SCOUT and kept for the menu, Today and the phone; else said as MVP kept it', /requestTrybeApi\('GET', '\/backend\/api\/creator\/sample-requests\?limit=100'\)/.test(D) && /action: 'due', items/.test(D) && /As MVP last kept them from TRYBE/.test(D) && /Showing what MVP kept last time/.test(D))
check('each bucket and each day is a filter; by date or by brand', /setFilter\(on \? null : \{ kind: 'bucket', b \}\)/.test(D) && /setFilter\(on \? null : \{ kind: 'day'/.test(D) && /By date/.test(D) && /By brand/.test(D))
check('I sent it ticks the sample Submitted, with an undo', /field: 'submitted', on/.test(D) && /Undo/.test(D) && /TRYBE's own count changes once TRYBE has the video/.test(D))
check('more time is asked in the brand’s chat, never through TRYBE’s own form', /moreTimeNote\(x\.brand, x\.product, x\.dueAt\)/.test(D) && /MVP cannot send that one for you/.test(D))
const P = read('components/labs/TrybePhone.tsx')
check('the phone shows the deadlines first when something is due within 7 days', /<Deadlines \/>\s*<Film/.test(P) && /deadlineItems\(rows, null\)\.filter\(\(x\) => x\.days <= 7\)/.test(P))
const code = (t: string) => t.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
check('no dashes in the words', ![D, read('lib/trybe-deadline-board.ts')].some((t) => /[–—]/.test(code(t))))

if (failures.length) { console.error(`trybe deadlines: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('trybe deadlines: every sample video owed, under Home with the red number, by bucket, on a 14 day strip and by brand, first on Today and the phone, each one dealt with')
