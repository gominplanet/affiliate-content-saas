// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// SAMPLE DEADLINES AND THE SAMPLE SCORE (Seb, 2026-12-01, with TRYBE's own
// screens: "is there a way to see the sample score and have mvp alert users
// when submission deadlines are approaching.. and be able to deal with it").

import { readFileSync } from 'node:fs'
import { readSampleDeadlines, sampleScoreOf, dueState, dueWords, needsAlert, moreTimeNote, sampleFieldNames, SAMPLE_SUBMIT_DAYS } from '../lib/trybe-sample-deadlines'
import { trybeBadge } from '../lib/trybe-alerts'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const NOW = Date.parse('2026-12-01T13:00:00Z')

// ── the dates, whatever TRYBE calls them ──
const json = { data: [
  { id: 's1', status: 'delivered', brand: { id: 'pw', name: 'Pawever' }, product: { title: 'Pawever Plus for Cats' }, createdAt: '2026-11-03T10:00:00Z', approvedAt: '2026-11-10T10:00:00Z', shipment: { shippedAt: '2026-11-11T10:00:00Z', deliveredAt: '2026-11-23T10:00:00Z' }, submissionDeadline: '2026-12-07T23:59:00Z' },
  { id: 's2', status: 'delivered', brandName: 'Glowberry', productTitle: 'Night Serum', delivered_at: '2026-11-20T10:00:00Z' },
  { id: 's3', status: 'fulfilled', brandName: 'Oros', productTitle: 'Snack Box', deliveredAt: '2026-11-01T10:00:00Z' },
  { id: 's4', status: 'shipped', brandName: 'Zestara', productTitle: 'Citrus Press' },
] }
const dl = readSampleDeadlines(json)
const pw = dl.find((d) => d.id === 's1')!
check('TRYBE’s own due date is used, with the timeline', pw.dueAt === '2026-12-07T23:59:00.000Z' && pw.dueFromTrybe && pw.deliveredAt === '2026-11-23T10:00:00.000Z' && pw.shippedAt === '2026-11-11T10:00:00.000Z' && pw.approvedAt === '2026-11-10T10:00:00.000Z' && pw.brand === 'Pawever', pw)
const gb = dl.find((d) => d.id === 's2')!
check(`without one, ${SAMPLE_SUBMIT_DAYS} days from delivery, said as worked out`, gb.dueAt === '2026-12-04T10:00:00.000Z' && !gb.dueFromTrybe, gb)
check('no delivery, no due date, never a guess', dl.find((d) => d.id === 's4')!.dueAt === null)
check('a fulfilled sample is known as one', dl.find((d) => d.id === 's3')!.fulfilled === true)

// ── the score: TRYBE's when sent, else MVP's count, else nothing ──
check('TRYBE’s own score when its answer has one', JSON.stringify(sampleScoreOf({ ...json, sampleScore: 83, fulfilledCount: 29, totalCount: 35 }, dl)) === JSON.stringify({ score: 83, fulfilled: 29, total: 35, from: 'trybe' }))
check('a rate from 0 to 1 is read as a percent', sampleScoreOf({ data: [], fulfillmentRate: 0.83 }, [])?.score === 83)
const mine = sampleScoreOf(json, dl)
check('else MVP’s count of delivered samples with a video, said as MVP’s', mine?.from === 'mvp' && mine.fulfilled === 1 && mine.total === 3, mine)
check('nothing when TRYBE says nothing about fulfilment', sampleScoreOf({ data: [{ status: 'delivered', productTitle: 'X', deliveredAt: '2026-11-01T00:00:00Z' }] }, readSampleDeadlines({ data: [{ status: 'delivered', productTitle: 'X', deliveredAt: '2026-11-01T00:00:00Z' }] })) === null)

// ── due soon, said plainly ──
check('6 days left, and a worked-out date says about', dueWords(pw.dueAt, true, NOW) === 'Due Dec 7: 6 days left' && /^Due about Dec 4: 3 days left$/.test(dueWords(gb.dueAt, false, NOW)))
check('late is said as late', dueWords('2026-11-28T10:00:00Z', true, NOW) === 'Due Nov 28: 3 days late' && dueState('2026-11-28T10:00:00Z', NOW)?.state === 'late')
check('alerts: due within 3 days or a little late, never done ones, never long gone', needsAlert(gb.dueAt, false, NOW) && !needsAlert(pw.dueAt, false, NOW) && !needsAlert(gb.dueAt, true, NOW) && !needsAlert('2026-10-01T00:00:00Z', false, NOW))
check('the note to the brand asks for a few days, never about pay', /Could I send it to you by December 10\?/.test(moreTimeNote('Pawever', 'Pawever Plus for Cats', pw.dueAt)) && !/\$|rate|pay/i.test(moreTimeNote('Pawever', 'Pawever Plus for Cats', pw.dueAt)) && !/[–—]/.test(moreTimeNote('A', 'B', null)))
check('the team sees which fields TRYBE sent', sampleFieldNames(json).includes('shipment.deliveredAt') && sampleFieldNames(json).includes('submissionDeadline'))
check('the menu badge says what is due beside chats and invites', trybeBadge(0, 0, 2) === '2 due' && trybeBadge(3, 1, 1) === '3 + 1 invite + 1 due' && trybeBadge(3, 0) === 3 && trybeBadge(0, 0, 0) === null)

// ── wired ──
const W = read('components/labs/TrybeWeek.tsx')
check('This week reads the deadlines and the score from the same read, and keeps them', /const dl = applyTrybeDue\(\(await settleWithTrybe\(readSampleDeadlines\(r\.json\), requestTrybeApi\)\)\.samples, exactScore\)/.test(W) && /action: 'due', items/.test(W) && /kind: 'samples', score: sc\.score/.test(W))
check('the score and what is due, first on the page, said whose the score is', /0\. YOUR SAMPLE SCORE AND WHAT IS DUE/.test(W) && /Your sample score on TRYBE/.test(W) && /Your sample score, as MVP counts it/.test(W))
check('each sample due can be dealt with: make, upload, ask for more time', /Make the videos/.test(W) && /Upload to TRYBE/.test(W) && /Ask the brand for more time/.test(W) && /MVP cannot send that one for you\./.test(W))
check('a save that fails is said, the migration named', /until migration 481 is run/.test(W))
const O = read('components/labs/TrybeOutreach.tsx')
check('Make opens the Video Builder on the brand and product; Ask opens the brand’s chat with the note in', /setStudioStart\(/.test(O) && /<TrybeStudio canRead=\{canMyBrands\} start=\{studioStart\} \/>/.test(O) && /brand: \{ id: x\.brandId, name: x\.brand \}, draft: x\.note/.test(O))
const I = read('components/labs/TrybeInbox.tsx')
check('Replies finds the brand’s chat and writes the note in, or says it found none and copies it', /void open\(c\)\.then\(\(\) => \{ if \(draft\) setReply\(draft\) \}\)/.test(I) && /among your latest chats on TRYBE\./.test(I))
check('the Video Builder starts on the sample’s brand and product', /void pickBrand\(b\)\.then\(\(\) => pickProduct\(start\.product, b\)\)/.test(read('components/labs/TrybeStudio.tsx')))
const S = read('app/api/labs/trybe/samples/route.ts')
check('the list still shows before migration 481', /dueNeedsSql: true/.test(S) && /if \(action === 'due'\) \{/.test(S))
const A = read('app/api/labs/trybe/alerts/route.ts')
check('the alerts carry what is due and the score', /samplesDue: list\.length/.test(A) && /if \(body\.kind === 'samples'\) \{/.test(A))
check('Today says what is due and links to This week', /item\('trybe_samples_due', 'money'/.test(read('lib/today-list.ts')) && /'\/trybe\?tab=week', 'See what is due'/.test(read('lib/today-list.ts')))
check('the phone page says what is due and the score', /Sample videos due:/.test(read('components/labs/TrybePhone.tsx')))
check('the migration adds every field, safe to run twice', /add column if not exists due_at timestamptz/.test(read('supabase/migrations/481_trybe_sample_deadlines.sql')) && /add column if not exists sample_score integer/.test(read('supabase/migrations/481_trybe_sample_deadlines.sql')))

// ── the red number on the TRYBE tabs (Seb, 2026-12-01: "just like messages has a little, red number") ──
const NAV = read('components/labs/TrybeNav.tsx')
check('Deadlines carries the deadlines count, in both layouts (Seb, 2026-12-02); This week no longer does', (NAV.match(/\{ label: 'Deadlines', icon: CalendarClock, tabs: \['deadlines'\], count: 'due' \}/g) || []).length === 2 && !/label: 'This week'[^}]*count: 'due'/.test(NAV))
check('in the same red as unread replies, on the tab and on its group', /it\.count === 'due' \? <UnreadDot n=\{n\} what="due" \/>/.test(NAV) && /g\.items\.some\(\(it\) => it\.count === 'due'\) && due > 0 && <UnreadDot n=\{due\} what="due" \/>/.test(NAV) && /sample video\$\{n === 1 \? '' : 's'\} due soon/.test(NAV))
check('the number: as kept, until This week reads TRYBE and says it now', /const dueSoon = liveDue \?\? savedAlerts\.due/.test(O) && /due=\{dueSoon\}/.test(O) && /onDue=\{setLiveDue\}/.test(O) && /needsAlert\(d\.dueAt, d\.fulfilled === true\)\)\.length\)/.test(W))

if (failures.length) { console.error(`trybe sample deadlines: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('trybe sample deadlines: due dates read or worked out, the score said whose it is, alerts on the menu, Today and the phone, and each one dealt with')
