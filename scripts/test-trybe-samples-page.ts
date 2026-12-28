// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE > Home > Samples (Seb, 2026-12-27: "a place where users can go to
// tick the products they received in the mail as samples.. this tells mvp
// how to organize the next steps and also organizes the creator with things
// to do next"). What came in the mail lists every sample on the way, late
// first; Next steps puts each sample's steps in order, soonest deadline
// first; Upload opens with the sample's brand and product picked; the brand
// note never talks pay; and the page is in the menu on every plan.

import { readFileSync } from 'node:fs'
import { mailList, stepsList, stepsOf, nowStep, sampleCounts, isLate, isStale, matchesSearch, requestPages, chaseNote, deliveredChaseNote, trybeSays, trybeSaysDelivered, toCheck, missingThoughDelivered, matchProduct, daysSince, STALE_DAYS, type PageSample } from '../lib/trybe-samples-page'
import { stageOf } from '../lib/trybe-week'
import { GROUPS_V3, PAGE_LINES, pageLabelV3 } from '../components/labs/TrybeNav'
import { FREE_TABS } from '../lib/trybe-free'
import { TOURS } from '../lib/tours'

const fails: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) fails.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')

const NOW = new Date(2026, 11, 27, 12, 0, 0).getTime()
const DAY = 86_400_000
const iso = (daysAgo: number) => new Date(NOW - daysAgo * DAY).toISOString()
const at = (daysAhead: number) => new Date(NOW + daysAhead * DAY).toISOString()
const s = (id: string, over: Partial<PageSample>): PageSample => ({ id, brand_id: 'b1', brand_name: 'Lumo', product: `Product ${id}`, videos_planned: 3, requested_at: iso(3), received_at: null, filmed_at: null, submitted_at: null, ...over })

const rows: PageSample[] = [
  s('new', { requested_at: iso(2) }),
  s('late', { requested_at: iso(9) }),
  s('cameToday', { received_at: iso(0) }),
  s('cameLastWeek', { received_at: iso(6), due_at: at(5) }),
  s('dueSoon', { received_at: iso(4), due_at: at(1) }),
  s('filmed', { received_at: iso(8), filmed_at: iso(1) }),
  s('sent', { received_at: iso(20), filmed_at: iso(10), submitted_at: iso(2) }),
  s('sentLastMonth', { received_at: iso(60), filmed_at: iso(50), submitted_at: iso(40) }),
]

// 1. What came in the mail?
const mail = mailList(rows, NOW).map((r) => r.id)
check('the mail list: every sample on the way, the oldest ask first, then ones that came in the last day', mail.join() === 'late,new,cameToday')
check('a sample asked 7 days ago or more and not here is late', isLate(rows[1], NOW) && !isLate(rows[0], NOW) && !isLate(rows[2], NOW))

// 2. Next steps
const steps = stepsList(rows, NOW).map((r) => r.id)
check('next steps: here or filmed, soonest deadline first, then the one waiting longest, then late ones still on the way', steps.join() === 'dueSoon,cameLastWeek,filmed,cameToday,late')
check('a sent sample leaves next steps', !steps.includes('sent') && !steps.includes('sentLastMonth'))
const st = stepsOf(rows[3]).map((x) => `${x.key}:${x.done ? 1 : 0}`).join()
check('the four steps in order: came, scripts, film, upload', st === 'came:1,scripts:0,film:0,upload:0')
check('the step to do now: the first not done', nowStep(rows[3]) === 'scripts' && nowStep(rows[1]) === 'came' && nowStep(rows[5]) === 'upload' && nowStep(rows[6]) === null)
check('scripts count as done once it is filmed, with or without MVP\u2019s scripts', stepsOf(rows[5])[1].done && stepsOf({ ...rows[3], ideas: { videos: [] } })[1].done)
check('the words name the brand and the number of videos', stepsOf(rows[3])[1].words === 'Write 3 scripts from Lumo\u2019s brief' && stepsOf(rows[3])[2].words === 'Film the 3 videos' && stepsOf({ ...rows[3], videos_planned: 1 })[2].words === 'Film the video' && stepsOf(rows[3])[3].words === 'Upload them to Lumo')

// 2b. Too many to go through (Seb, 2026-12-27: 252 on the way, "could we have a search bar")
const old = s('old', { requested_at: iso(88) })
check('a sample asked 45 days ago or more is folded away, and kept out of Next steps', STALE_DAYS === 45 && isStale(old, NOW) && !isStale(rows[1], NOW) && !stepsList([...rows, old], NOW).some((r) => r.id === 'old') && mailList([...rows, old], NOW).some((r) => r.id === 'old'))
check('search: every word typed is in the product or the brand, any case', matchesSearch({ product: 'Ridge Power Bank', brand_name: 'Ridge' }, 'power ridge') && !matchesSearch({ product: 'Ridge Power Bank', brand_name: 'Ridge' }, 'power lumo') && matchesSearch({ product: 'x', brand_name: 'y' }, '  '))
check('more pages are read only when TRYBE says it has them', requestPages({ data: [], pagination: { totalPages: 3 } }) === 3 && requestPages({ data: [] }) === null && requestPages([]) === null && requestPages({ meta: { totalPages: 0 } }) === null)

// 2c. TRYBE's "delivered" is a question (Seb, 2026-12-27: "trybe saying delivered means nothing to some.. make sure to ask the user to double check that the sample is in their hand in reality")
const tryTick = s('tryTick', { received_at: iso(0), received_by: 'trybe' })
const mine = s('mine', { received_at: iso(0), received_by: 'member' })
const word = s('word', { delivered_at: iso(1) })
const says = s('says', { trybe_status: 'Delivered' })
const notHere = s('notHere', { delivered_at: iso(1), received_by: 'not_here', requested_at: iso(9) })
check('a tick MVP once made from TRYBE\u2019s word is still on the way until the member checks it; theirs is here', stageOf(tryTick) === 'on_the_way' && stageOf(mine) === 'to_film' && stageOf({ ...tryTick, filmed_at: iso(0) }) === 'to_submit')
check('to check: TRYBE\u2019s delivered date, its status, or an old MVP tick; never a refusal word, never one the member answered', toCheck(tryTick) && toCheck(word) && toCheck(says) && toCheck(s('live', {}), 'delivered') && !toCheck(s('undelivered', { trybe_status: 'Undelivered' })) && !toCheck(mine) && !toCheck(notHere) && !toCheck(s('plain', {})))
check('said not here though TRYBE says delivered: asked about with its own note, no pay words', missingThoughDelivered(notHere) && !missingThoughDelivered(word) && /TRYBE shows the Blender sample as delivered, but it has not reached me/.test(deliveredChaseNote('Lumo', 'Blender')) && !/\$|pay|rate|fee/i.test(deliveredChaseNote('Lumo', 'Blender')))
check('one to check stays out of Next steps; one said not here is chased there', !stepsList([tryTick, s('late9', { delivered_at: iso(1), requested_at: iso(9) }), notHere], NOW).some((r) => r.id !== 'notHere') && stepsList([notHere], NOW).length === 1)
check('the step It came is done only when the member said so', !stepsOf(tryTick)[0].done && stepsOf(mine)[0].done)
check('counts: one to check counts as on the way, and as to check', sampleCounts([tryTick, word, mine], NOW).onWay === 2 && sampleCounts([tryTick, word, mine], NOW).toCheck === 2 && sampleCounts([tryTick, word, mine], NOW).toFilm === 1)
check('trybeSaysDelivered reads TRYBE\u2019s own words only', trybeSaysDelivered({ delivered_at: null, trybe_status: 'completed', received_by: null }) && !trybeSaysDelivered({ delivered_at: null, trybe_status: 'shipped', received_by: null }))
{
  const R = readFileSync('app/api/labs/trybe/samples/route.ts', 'utf8')
  const W = readFileSync('components/labs/TrybeWeek.tsx', 'utf8')
  const H = readFileSync('components/labs/TrybeHome.tsx', 'utf8')
  const M = readFileSync('supabase/migrations/509_trybe_sample_received_by.sql', 'utf8')
  check('every tick is the member\u2019s own (received_by member), and Not here yet takes an old MVP tick off', /if \(on\) patch\.received_by = 'member'/.test(R) && /action === 'not_here'/.test(R) && /received_at: null, received_by: 'not_here'/.test(R) && /received_at: now, received_by: 'member'/.test(R))
  check('before migration 509 the list and ticks still work, without who said it came', /if \(first\.error && byMissing\(first\.error\.message\)\) first = await read\(DUE_COLS\)/.test(R) && /delete rest\.received_by/.test(R))
  check('TRYBE\u2019s word is kept without touching the deadlines This week works out', /action === 'word'/.test(R) && /delivered_at: date\(it\.deliveredAt\), trybe_status: text\(it\.status, 40\) \|\| null, trybe_fulfilled/.test(R) && /action: 'word', items/.test(readFileSync('components/labs/TrybeSamples.tsx', 'utf8')))
  check('This week no longer ticks Received from TRYBE\u2019s word, and says how many to tick on Samples', !/received: stage === 'here'/.test(W) && !/ticked Received \(TRYBE says delivered\)/.test(W) && /tick each on Samples once it is in your hands/.test(W) && /at: r\.received_by === 'trybe' \? null : r\.received_at/.test(W))
  check('Home counts an unchecked TRYBE tick as on the way', /const came = \(s: \(typeof list\)\[number\]\) => !!s\.received_at && s\.received_by !== 'trybe'/.test(H))
  check('migration 509: safe to run twice, marks only rows with nothing done since', /add column if not exists received_by text/.test(M) && /where received_by is null/.test(M) && /filmed_at is null/.test(M) && /ideas is null/.test(M))
}

// 3. Counts
const c = sampleCounts(rows, NOW)
check('the four counts: on the way, here to film, filmed to upload, sent this month', c.onWay === 2 && c.toFilm === 3 && c.toUpload === 1 && c.sentThisMonth === 1)
check('days since a date, null without one', daysSince(iso(3), NOW) === 3 && daysSince(null, NOW) === null)

// 4. The note to the brand: the creator's voice, no amounts, never sent by MVP.
const note = chaseNote('Lumo', 'Glow Serum')
check('the note asks about the sample by name and never talks pay', /Lumo/.test(note) && /Glow Serum/.test(note) && !/\$|\bpay\b|\brate\b|price|commission/i.test(note) && !/[\u2013\u2014]| - /.test(note))
check('what TRYBE says, in plain words', trybeSays('IN_TRANSIT') === 'TRYBE says in transit' && trybeSays('') === '')

// 5. Upload opens with the product picked when exactly one fits.
const prods = [{ id: 'p1', name: 'Glow Serum 30ml' }, { id: 'p2', name: 'Night Cream' }, { id: 'p3', name: 'Night Cream Travel' }]
check('the product a sample names is picked: the same name, or one holding the other', matchProduct(prods, 'glow serum')?.id === 'p1' && matchProduct(prods, 'Night Cream')?.id === 'p2')
check('no pick when none or several fit', matchProduct(prods, 'Lip Balm') === null && matchProduct(prods, 'Cream') === null && matchProduct(prods, '') === null)
const UP = read('components/labs/TrybeUpload.tsx')
const PICK = read('components/labs/DropTrybePicker.tsx')
check('Upload takes the sample\u2019s brand into the batch being filled, or a new batch when one is sending', /preset\?: UploadPreset \| null/.test(UP) && /if \(cur && !cur\.launched\) return list\.map/.test(UP) && /return \[\.\.\.list, \{ \.\.\.newBatch\(\), \.\.\.pick \}\]/.test(UP) && /onPresetUsed\?\.\(\)/.test(UP))
check('the picker picks the product once the brand\u2019s products are read, never over the creator\u2019s own pick', /const wanted = !kept\.length && preferProduct \? matchProduct\(o\.products, preferProduct\) : null/.test(PICK) && /preferProduct=\{b\.prefer\}/.test(UP))
check('a new brand picked by hand drops the sample\u2019s product', /c\.brandId !== b\.choice\.brandId \? \{ prefer: undefined \}/.test(UP))

// 6. The page
const P = read('components/labs/TrybeSamples.tsx')
check('Save ticks each box as here and says what failed', /action: 'tick', id: r\.id, field: 'received', on: true/.test(P) && /MVP could not save \$\{failed\.join/.test(P) && /Saved: \$\{ok\} came today/.test(P))
check('TRYBE\u2019s delivered never ticks a box: the sync adds as on the way and ticks nothing', !/received: came/.test(P) && !/field: 'received', on: true \}\)[^\n]*\n[^\n]*ticked/.test(P) && !/so MVP ticked it/.test(P) && /Added as on the way, whatever TRYBE says: the member ticks it/.test(P))
check('a change from TRYBE that did not save is said, never shown as nothing new', /catch \{ notSaved\+\+/.test(P) && /notSaved \? '\.' : ', and nothing new\.'/.test(P) && /ok: !pagesMissed && !notSaved/.test(P))
check('a failed read of TRYBE is said, never shown as nothing new', /MVP could not read your sample requests on TRYBE/.test(P))
check('a sample TRYBE says was delivered is asked about first, with Not here yet, and Tick all never covers it', /TRYBE says \{check\.length === 1 \? 'this one was' : `these \$\{check\.length\} were`\} delivered/.test(P) && /TRYBE marks some samples delivered before they arrive, and some never do\. Tick only the ones you have in your hands/.test(P) && /'Not here yet'/.test(P) && /!toCheck\(r, liveOf\(r\)\)\)/.test(P) && /chip\('TRYBE says delivered\. Is it in your hands\?', BLUE\)/.test(P))
check('TRYBE\u2019s video-sent word is shown, never ticked; the member presses I already sent it', /TRYBE says a video went to \{r\.brand_name\}\. If you sent it, press I already sent it\./.test(P) && !/videoSent/.test(P))
check('every page TRYBE says it has is read, and a page that did not load is said', /const pages = requestPages\(r\.json\) \?\? 1/.test(P) && /page\$\{pagesMissed === 1 \? '' : 's'\} of them did not load/.test(P))
check('the search box filters both lists and says how many match; old asks fold unless searching', /placeholder="Search your samples by product or brand"/.test(P) && /\{matched\} of \{rows\.length\} sample/.test(P) && /const steps = stepsList\(rows\)\.filter\(shown\)/.test(P) && /\(oldOpen \|\| searching\) && <ul/.test(P))
check('after a search, all shown can be ticked at once; never the whole list unsearched', /\{searching && tickable\.length > 1 && \(/.test(P))
check('Upload opens with the brand and product, and Ask opens the brand\u2019s chat for the creator to send', /onUpload\(\{ brandId: r\.brand_id \|\| '', brandName: r\.brand_name, product: r\.product \}\)/.test(P) && /You read it and press Send yourself/.test(P))
check('scripts open inline on the sample, as on This week', /<TrybeVideoIdeas brandId=\{r\.brand_id \|\| ''\} sampleId=\{r\.id\}/.test(P))
check('no dashes in the page\u2019s words (the copyright line aside)', !/[\u2013\u2014]/.test(P.split('\n').slice(2).join('\n')))

// 7. In the menu, on every plan
const home = GROUPS_V3[0].items
const i = home.findIndex((x) => x.tabs[0] === 'samples')
check('Samples sits under Home right after Deadlines, with the samples-on-the-way number', i > 0 && home[i - 1].tabs[0] === 'deadlines' && home[i].count === 'samples' && pageLabelV3('samples') === 'Samples')
check('its line says what it is', !!PAGE_LINES.samples && PAGE_LINES.samples.length <= 48)
check('open on TRYBE MVP Free', FREE_TABS.includes('samples'))
const O = read('components/labs/TrybeOutreach.tsx')
check('the TRYBE page draws it and passes the pick to Upload', /\{tab === 'samples' && \(\s*<TrybeSamples /.test(O) && /preset=\{uploadPreset\} onPresetUsed=\{\(\) => setUploadPreset\(null\)\}/.test(O) && /samples=\{preview \? 0 : samplesWaiting\}/.test(O))
check('the menu number is orange, not the red of late', /it\.count === 'samples' \? <WaitDot n=\{n\} \/>/.test(read('components/labs/TrybeNav.tsx')))
check('a tour for the page', !!TOURS['trybe:samples'])

if (fails.length) { console.error(`\u274c trybe-samples-page: ${fails.length} failure(s)\n${fails.map((f) => `   \u2022 ${f}`).join('\n')}`); process.exit(1) }
console.log('\u2705 trybe-samples-page: tick what came, each sample\u2019s next steps in order, Upload opens with the brand and product picked')
