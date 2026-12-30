// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A SAMPLE THAT NEVER CAME (Seb: "a way to let the system know that the item
// was NEVER received and to forget about it or to remind the brand about
// never sending it"), and late samples kept for 30 days after the deadline.

import { readFileSync } from 'node:fs'
import { NEVER, neverKey, splitNever, neverKeys, isForgotten, neverCameNote, forgottenWords, FORGET_WORDS, NOT_NEVER } from '../lib/trybe-sample-never'
import { OVERDUE_KEEP_DAYS, needsAlert } from '../lib/trybe-sample-deadlines'
import { deadlineItems, type SavedSample } from '../lib/trybe-deadline-board'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (f: string) => readFileSync(f, 'utf8')
const NOW = Date.parse('2026-06-15T12:00:00Z'), DAY = 86_400_000
const at = (d: number) => new Date(NOW + d * DAY).toISOString()

// 30 DAYS AFTER THE DEADLINE
check('a late sample is kept for 30 days', OVERDUE_KEEP_DAYS === 30)
const row = (id: string, product: string, days: number): SavedSample => ({ id, brand_name: 'Groove', product, due_at: at(days) })
const kept = deadlineItems([row('1', 'Ring', -29), row('2', 'Old Ring', -31)], null, NOW)
check('29 days late is listed, 31 days late is not', kept.map((x) => x.product).join() === 'Ring', kept.map((x) => x.product))
check('and alerted the same way', needsAlert(at(-29), false, NOW) && !needsAlert(at(-31), false, NOW))

// THE SPLIT
const rows = [{ id: 'a', received_by: 'member' }, { id: 'b', received_by: NEVER }, { id: 'c', received_by: null }, { id: 'd' }]
const sp = splitNever(rows)
check('forgotten samples are kept apart from the list every page reads', sp.samples.map((r) => r.id).join() === 'a,c,d' && sp.never.map((r) => r.id).join() === 'b')

// THE KEY, HOWEVER EACH PAGE SPELLS IT
const keys = neverKeys([{ brand_name: 'Sugar Splash', product: 'Deep Gag Suppressing Suckers' }])
check('TRYBE\u2019s spelling matches the forgotten one', isForgotten(keys, 'sugar splash ', 'Deep-Gag Suppressing  Suckers!') && !isForgotten(keys, 'Sugar Splash', 'Other') && !isForgotten(new Set(), 'Sugar Splash', 'Deep Gag Suppressing Suckers'))
check('one key per brand and product', neverKey('A B', 'X (2-Pack)') === 'a b|x 2 pack')

// THE WORDS
const note = neverCameNote('Lumineux', 'Whitening Strips')
check('the reminder asks to send it again or cancel it, and never talks pay', /never reached me/.test(note) && /send it again, or cancel the sample request/.test(note) && !/\$|\bpay|rate|commission|fee\b/i.test(note))
check('forgetting says what TRYBE still counts', /TRYBE still counts it against your sample score until the brand cancels/.test(FORGET_WORDS) && /TRYBE still counts it until Lumineux cancels the request/.test(forgottenWords('Lumineux', 'Whitening Strips')))
check('no dashes', !/[\u2013\u2014]| - /.test(note + FORGET_WORDS + forgottenWords('A', 'B')))

// THE SERVER
const R = read('app/api/labs/trybe/samples/route.ts')
check('the list answer keeps forgotten ones apart', /const split = splitNever\(/.test(R) && /samples: split\.samples, never: split\.never/.test(R))
check('forgetting is kept on the row, and one filmed or sent is never forgotten', /if \(action === 'never'\) \{/.test(R) && /received_at: null, received_by: NEVER/.test(R) && /so it came\. Untick that first\./.test(R))
check('with nowhere to keep it, nothing is called forgotten', /if \(!kept\) return NextResponse\.json\(\{ error:/.test(R))
check('TRYBE\u2019s list, read again, does not bring it back', /if \(typeof body\.requestedAt === 'string' && body\.received !== true\) return NextResponse\.json\(\{ ok: true, sample: null, existing: true, never: true \}\)/.test(R))
check('the menu alert and Today leave forgotten ones out', /dueRead\(\)\.or\(NOT_NEVER\)/.test(read('app/api/labs/trybe/alerts/route.ts')) && /dueRead\(\)\.or\(NOT_NEVER\)/.test(read('lib/today-list.ts')) && NOT_NEVER === 'received_by.is.null,received_by.neq.never')

// THE SCREENS
const D = read('components/labs/TrybeDeadlines.tsx')
check('Deadlines: Never got it on TRYBE\u2019s own list and on each card', /neverBtn\(`att:\$\{x\.key\}`/.test(D) && /\{neverBtn\(x\.key, btn\)\}/.test(D))
check('Deadlines: two choices, remind the brand or forget it', /Remind \{x\.brand\}/.test(D) && /Forget it<\/button>/.test(D) && /neverCameNote\(x\.brand, x\.product\)/.test(D))
check('Deadlines: the member sends the reminder themselves', /You read it and press Send yourself\./.test(D))
check('Deadlines: forgotten ones leave TRYBE\u2019s list, the cards and Your samples', /treadAll\.attention\.filter\(\(a\) => !isForgotten\(gone, a\.brand, a\.product\)\)/.test(D) && /deadlineItems\(saved, liveKept\)/.test(D))
check('Deadlines: a Never came list with Bring it back', /Never came \(\{never\.length\}\)/.test(D) && /Bring it back/.test(D))
const S = read('components/labs/TrybeSamples.tsx')
check('Samples: the same button, choices and list', /Never got it<\/button>/.test(S) && /setNeverCame\(r, true\)/.test(S) && /Never came \(\{never\.length\}\)/.test(S) && /if \(d\.never\) continue/.test(S))
const W = read('components/labs/TrybeWeek.tsx')
check('This week: forgotten ones stay off Needs attention and are not brought back', /!isForgotten\(gone, d\.brand, d\.product\)/.test(W) && /if \(res\.ok && d\.never\) continue/.test(W))
check('no imports in the rules', !/^import /m.test(read('lib/trybe-sample-never.ts')))

if (failures.length) { console.error(`FAIL (${failures.length})`); for (const f of failures) console.error('  \u2717 ' + f); process.exit(1) }
console.log('ALL PASS')
