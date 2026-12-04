// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A SAMPLE IS DONE WHEN ITS VIDEO WENT TO THE BRAND (Seb, 2026-12-03: "check
// alejandro.. Says 25 late but he delivered and got those approved and
// everything so it shouldn't show up"). TRYBE's sample requests do not say a
// video was sent, so the creator's own submissions to each brand settle them
// (lib/trybe-sample-settle), on Deadlines and on This week alike, before
// either saves the samples back to MVP.

import { readFileSync } from 'node:fs'
import { settleBySubmissions, settleWithTrybe, sameProduct, SETTLE_BRANDS_MAX } from '../lib/trybe-sample-settle'
import type { SampleDeadline } from '../lib/trybe-sample-deadlines'
import type { Submission } from '../lib/trybe-mybrands'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 400)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

const day = (n: number) => new Date(Date.UTC(2026, 10, n, 12)).toISOString()
const ms = (n: number) => Date.parse(day(n))
const sample = (id: string, brandId: string, product: string, delivered: number | null, extra: Partial<SampleDeadline> = {}): SampleDeadline => ({
  id, brandId, brand: null, product, status: 'delivered', requestedAt: day(1), approvedAt: day(2), shippedAt: day(3),
  deliveredAt: delivered == null ? null : day(delivered), dueAt: delivered == null ? null : day(delivered + 7), dueFromTrybe: false, fulfilled: null, ...extra,
})
const sub = (id: string, at: number | null, status: Submission['status'] = 'approved', product: string | null = null): Submission => ({
  id, status, rawStatus: status.toUpperCase(), at: at == null ? null : ms(at), product, thumbnail: null,
})

// ── products ──
check('a product named either way round matches; two letters never do', sameProduct('Ruvimend Knee Brace, Black', 'ruvimend knee brace') && sameProduct('knee brace', 'Ruvimend Knee Brace') && !sameProduct('ab', 'ab cd') && !sameProduct('Ruvimend Knee Brace', 'EFLAME Heater') && !sameProduct(null, 'x y z'))

// ── Alejandro: every delivered sample had its video approved ──
const ale = [sample('s1', 'b1', 'Knee Brace', 5), sample('s2', 'b1', 'Back Brace', 6), sample('s3', 'b2', 'Space Heater', 4)]
const aleSubs = new Map<string, Submission[]>([
  ['b1', [sub('v1', 8, 'approved'), sub('v2', 9, 'pending')]],
  ['b2', [sub('v3', 7, 'approved', 'Space Heater 1500W')]],
])
const aleOut = settleBySubmissions(ale, aleSubs)
check('a sample whose video went to the brand is fulfilled, approved or still in review', aleOut.every((d) => d.fulfilled === true), aleOut.map((d) => [d.id, d.fulfilled, d.settledBy?.submissionId]))
check('one video settles one sample: the oldest sample takes the oldest video', aleOut[0].settledBy?.submissionId === 'v1' && aleOut[1].settledBy?.submissionId === 'v2' && aleOut[2].settledBy?.submissionId === 'v3')
check('it says which video settled it and TRYBE’s own word for it', aleOut[0].settledBy?.status === 'APPROVED' && aleOut[0].settledBy?.at === ms(8))
check('the samples handed in are left as they were', ale.every((d) => d.fulfilled === null))

// ── what does not settle ──
const two = [sample('a', 'b1', 'Knee Brace', 5), sample('b', 'b1', 'Back Brace', 6)]
const oneVideo = settleBySubmissions(two, new Map([['b1', [sub('v1', 8)]]]))
check('two samples and one video: one is settled, the other is still owed', oneVideo.filter((d) => d.fulfilled === true).length === 1 && oneVideo.find((d) => d.fulfilled !== true)?.id === 'b')
check('a video the brand rejected settles nothing', settleBySubmissions([sample('a', 'b1', 'Knee Brace', 5)], new Map([['b1', [sub('v1', 8, 'rejected')]]]))[0].fulfilled !== true)
check('a video sent well before the sample arrived is for something else', settleBySubmissions([sample('a', 'b1', 'Knee Brace', 10)], new Map([['b1', [sub('old', 5)]]]))[0].fulfilled !== true)
check('a video sent the day before TRYBE marked it delivered still counts', settleBySubmissions([sample('a', 'b1', 'Knee Brace', 10)], new Map([['b1', [sub('v', 9.5)]]]))[0].fulfilled === true)
check('a brand whose videos could not be read is left as it was, never settled on a guess', settleBySubmissions([sample('a', 'b9', 'Knee Brace', 5)], new Map())[0].fulfilled === null)
check('a video for another brand settles nothing here', settleBySubmissions([sample('a', 'b1', 'Knee Brace', 5)], new Map([['b1', []], ['b2', [sub('v', 8)]]]))[0].fulfilled !== true)

// ── the product named on the video wins over age ──
const named = settleBySubmissions([sample('old', 'b1', 'Knee Brace', 5), sample('new', 'b1', 'Back Brace', 6)], new Map([['b1', [sub('v1', 8, 'approved', 'Back Brace XL')]]]))
check('a video naming the newer sample’s product settles that one, not the older', named.find((d) => d.id === 'new')?.fulfilled === true && named.find((d) => d.id === 'old')?.fulfilled !== true)

// ── reading TRYBE ──
const asked: string[] = []
const ask = async (_m: 'GET', path: string) => {
  asked.push(path)
  if (path.includes('/brands/b2/')) return { ok: false, status: 500 }
  if (path.includes('/brands/b1/')) return { ok: true, json: { data: { items: [{ id: 'v1', status: 'APPROVED', submittedAt: day(8) }, { id: 'v2', status: 'PENDING_REVIEW', submittedAt: day(9) }] } } }
  return { ok: true, json: { data: { items: [] } } }
}
;(async () => {
  const done = sample('done', 'b3', 'Lamp', 5, { fulfilled: true })
  const r = await settleWithTrybe([...ale, done, sample('nodate', 'b4', 'Fan', null, { dueAt: null })], ask)
  check('reads only brands with an open sample that has a date: one request each', asked.length === 2 && asked.every((p) => /^\/backend\/api\/creator\/v2\/brands\/b[12]\/submissions\?period=all&page=1&limit=50$/.test(p)), asked)
  check('says how many brands were read and how many could not be', r.read === 1 && r.failed === 1, { read: r.read, failed: r.failed })
  check('the readable brand is settled; the unreadable one is left owed, and an already fulfilled sample is untouched', r.samples.filter((d) => d.brandId === 'b1').every((d) => d.fulfilled === true) && r.samples.find((d) => d.id === 's3')?.fulfilled === null && r.samples.find((d) => d.id === 'done')?.fulfilled === true && !r.samples.find((d) => d.id === 'done')?.settledBy)
  const thrown = await settleWithTrybe(ale, async () => { throw new Error('SCOUT went away') })
  check('a request that throws counts as a brand not read, never a crash', thrown.failed === 2 && thrown.samples.every((d) => d.fulfilled === null))
  check('at most SETTLE_BRANDS_MAX brands per check', SETTLE_BRANDS_MAX === 40 && /\.slice\(0, SETTLE_BRANDS_MAX\)/.test(read('lib/trybe-sample-settle.ts')))

  // ── both pages settle before they save ──
  const DL = read('components/labs/TrybeDeadlines.tsx'), WK = read('components/labs/TrybeWeek.tsx')
  check('Deadlines settles the samples before showing and saving them', /const settled = await settleWithTrybe\(before, requestTrybeApi\)/.test(DL) && /const exact = applyTrybeDue\(settled\.samples, exactScore\)/.test(DL) && /const dl: Live = exact\.map\(/.test(DL))
  check('Deadlines says how many were settled and how many brands could not be read', /already have a video on TRYBE, so/.test(DL) && /MVP could not read your videos for \$\{settled\.failed\} brand/.test(DL) && /ok: settled\.failed === 0/.test(DL))
  check('This week settles too, so it never saves a settled sample back as owed', /const dl = applyTrybeDue\(\(await settleWithTrybe\(readSampleDeadlines\(r\.json\), requestTrybeApi\)\)\.samples, exactScore\)\.map\(/.test(WK))
  check('what both pages save carries fulfilled, which the alerts read', /fulfilled: d\.fulfilled/.test(DL) && /fulfilled: d\.fulfilled/.test(WK))

  if (failures.length) { console.error(`trybe sample settle: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
  console.log('trybe sample settle: a sample whose video went to the brand is no longer late, matched one video to one sample, rejected videos and unread brands left owed, on Deadlines and This week')
})()
