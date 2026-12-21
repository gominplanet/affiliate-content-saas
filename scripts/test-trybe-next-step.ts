// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// DO THIS NEXT, AND YOUR WEEK IN ONE LINE (Seb, 2026-12-04: "yes to Do this
// next and the Your week line"). lib/trybe-next-step, then where TRYBE's
// home shows them.

import { readFileSync } from 'node:fs'
import { nextSteps, restStep, yourWeek, dueWords, type NextInput } from '../lib/trybe-next-step'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 400)}` : ''}`) }
const DASH = /[–—]| - /

const base: NextInput = { soonest: null, urgent: 0, invites: 0, unread: 0, toFilm: 0, queue: 0, bestBet: null }

// ── what comes first ──
// Seb's Dec 4: Cheeky due in 3 days, 5 due within the week (2 within 3 days), 1 invite, 2 chats.
const seb = nextSteps({ ...base, soonest: { brand: 'Cheeky', product: 'Custom Night Guard', days: 3 }, urgent: 2, invites: 1, unread: 2, toFilm: 4, queue: 3, bestBet: { name: 'NOBL' } })
check('a sample video due within 3 days comes first, by name, with how many more', seb[0].key === 'due' && seb[0].title === 'Cheeky: video due in 3 days' && seb[0].line === 'Custom Night Guard. 1 more sample video is late or due within 3 days.' && seb[0].tab === 'deadlines' && seb[0].tone === 'soon', seb[0])
check('then brand chats, then invites, then requests to send, then the best bet', seb.map((s) => s.key).join(',') === 'due,chats,invites,queue,bet', seb.map((s) => s.key))
check('the words for each', seb[1].title === '2 brand chats waiting' && seb[2].title === '1 brand invited you' && seb[3].title === '3 requests ready to send' && seb[4].title === 'Send NOBL a request')
const late = nextSteps({ ...base, soonest: { brand: 'Ekster', product: 'Cardholder', days: -2 }, urgent: 1 })
check('late is said as late, in red, and alone it says why it matters', late[0].title === 'Ekster: video 2 days late' && late[0].tone === 'late' && /keeps your sample score up/.test(late[0].line))
check('due today', dueWords(0) === 'video due today' && dueWords(1) === 'video due in 1 day' && dueWords(-1) === 'video 1 day late')
const later = nextSteps({ ...base, soonest: { brand: 'Softari', product: 'Cozyline Set', days: 9 }, unread: 1, toFilm: 3 })
check('a date further off waits behind the chats, and stands for the samples to film', later.map((s) => s.key).join(',') === 'chats,due-later' && later[1].title === 'Softari: video due in 9 days' && later[1].tone === 'calm', later.map((s) => s.key))
check('with no date at all, the samples here to film are a step', nextSteps({ ...base, toFilm: 2 })[0]?.title === '2 samples here to film')

// ── nothing read is never nothing waiting ──
check('a count MVP could not read is never a step', nextSteps({ ...base, invites: null, unread: null, toFilm: null }).length === 0)
check('all read and nothing waits: all caught up', restStep({ unread: 0, invites: 0, toFilm: 0 }).title === 'You are all caught up')
check('something not read: never said as caught up', restStep({ unread: null, invites: 0, toFilm: 0 }).title === 'Nothing urgent that MVP can see' && /not read yet/.test(restStep({ unread: 0, invites: null, toFilm: 0 }).line))
check('no step says a dash', ![...seb, ...late, ...later, restStep({ unread: 0, invites: 0, toFilm: 0 }), restStep({ unread: null, invites: null, toFilm: null })].some((s) => DASH.test(`${s.title} ${s.line} ${s.cta}`)))

// ── your week ──
const w = yourWeek([{ brand_id: 'a' }, { brand_id: 'a' }, { brand_id: 'b' }, { brand_id: 'c' }], 3)
check('brands counted once however many changes each had, and the best bets', w?.brands === 3 && w.picks === 3, w)
check('nothing changed and no best bets: no line', yourWeek([], 0) === null && yourWeek([], 2)?.brands === 0)

// ── on TRYBE's home ──
const H = readFileSync('components/labs/TrybeHome.tsx', 'utf8')
check('Home works the steps out once the samples are read, from what it already reads', /const steps = samples === undefined \? null : nextSteps\(\{/.test(H) && /invites: inviteCount, unread: inboxRead \? unread : null, toFilm: samples \? samples\.here : null/.test(H) && /const owed = deadlineItems\(j\.samples as SavedSample\[\], null\)/.test(H))
check('Do this next: one step big with its button, two under Then, each opening its page', /aria-label="Do this next"/.test(H) && /onClick=\{\(\) => go\(first\.tab\)\}/.test(H) && /steps\.slice\(1, 3\)\.map/.test(H) && />Then</.test(H))
// One Your week bar at the top of every TRYBE page (Seb, 2026-12-19: "merge them into one bar at the top").
const O = readFileSync('components/labs/TrybeOutreach.tsx', 'utf8')
check('Your week is one bar at the top, never a second line on Today', (O.match(/data-tour="your-week"/g) || []).length === 1 && !/data-tour="your-week"/.test(H) && !/yourWeek/.test(H))
check('the bar counts the best bets Today lists, from the same list', /const bestBets = \(live\?\.brands \|\| \[\]\)\.filter/.test(O) && /forYou=\{bestBets\}/.test(O) && /if \(v2 && bestBets\.length\) parts\.push\(\{ text: `\$\{bestBets\.length\} best bet/.test(O))
check('best bets opens Today and scrolls to the list once drawn; the rest open their pages', /if \(tab !== 'home'\) go\('home'\)/.test(O) && /getElementById\('trybe-best-bets'\)/.test(O) && /open: \(\) => go\('changes'\)/.test(O) && /open: \(\) => go\('inbox'\)/.test(O) && /open: \(\) => go\('queue'\)/.test(O) && /<section id="trybe-best-bets"/.test(readFileSync('components/labs/TrybeHomeTop.tsx', 'utf8')) && /<BetCards /.test(H) && /<Section id="trybe-your-brands"/.test(H))
check('each part is its own pill, so a long week wraps cleanly on a phone', /for \(const text of changesParts\(changes\)\) parts\.push/.test(O) && /aria-label="Your week" className="flex flex-wrap items-center gap-2 rounded-2xl border/.test(O) && /className="rounded-full px-3 py-1 text-\[13\.5px\] font-semibold/.test(O))
check('the scroll keeps still for people who ask for less motion', /prefers-reduced-motion: reduce[\s\S]{0,200}behavior: still \? 'auto' : 'smooth'/.test(O))

if (failures.length) { console.error(`trybe next step: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('trybe next step: the one thing to do first (a sample video close to its date, then chats, invites, requests, the best bet), never "caught up" on a count not read, and your week in one line')
