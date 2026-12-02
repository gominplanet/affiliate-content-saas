// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EDITED VIDEOS (Seb, 2026-12-02: "If I leave the editing ... and I haven't
// downloaded anything, I haven't pushed anything to the brand, how do I get
// back to that page? ... the last few videos that we've done and be able to
// trash them, and also have a notice that says ... how much time do we have
// until MVP deletes the videos ... we also have to have edited videos").

import { readFileSync } from 'node:fs'
import { takesWindow, takesWords, sentWords, bySet, KEEP_NOTICE, TAKES_KEEP_MS } from '../lib/edited-videos'
import { kindOf } from '../lib/storage-retention'
import { GROUPS_V3 } from '../components/labs/TrybeNav'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

// ── THE NOTICE TELLS THE TRUTH ──
check('the takes are kept as long as the editor keeps them (2 days after the video is made)', TAKES_KEEP_MS === 48 * 3600_000 && /export const RAW_KEEP_MS = 48 \* 3600_000/.test(read('lib/review-edit-server.ts')))
check('no sweep deletes a finished video: the storage sweep takes only burner, clip and source files, and the keep-times never name an edit', /if \(!\/\^\(burner\|clip\|source\)-\/\.test\(f\.name\)\) return false/.test(read('app/api/cron/purge-shorts-sources/route.ts')) && kindOf('u1/edit-1733150000000-vertical.mp4') === null)
check('the notice says the video stays until removed, the takes 2 days, phone recordings 7 days', /stay here until you remove them: MVP does not delete them/.test(KEEP_NOTICE) && /deleted 2 days after each video is made/.test(KEEP_NOTICE) && /kept 7 days/.test(KEEP_NOTICE))

// ── UNTIL WHEN ITS CUTS CAN BE CHANGED ──
const MADE = '2026-12-02T18:00:00.000Z'
check('a video: 2 days after it was made', takesWindow([{ madeAt: MADE, rawDeletedAt: null, status: 'done' }]).until === '2026-12-04T18:00:00.000Z')
check('a video put together from clips: its earliest clip decides; any clip’s takes gone means none can change', takesWindow([{ madeAt: MADE, rawDeletedAt: null, status: 'done' }, { madeAt: '2026-12-01T10:00:00.000Z', rawDeletedAt: null, status: 'done' }]).until === '2026-12-03T10:00:00.000Z' && takesWindow([{ madeAt: MADE, rawDeletedAt: null, status: 'done' }, { madeAt: MADE, rawDeletedAt: '2026-12-04T19:00:00.000Z', status: 'done' }]).gone)
check('not made yet, or nothing known, says nothing', takesWindow([{ madeAt: null, rawDeletedAt: null, status: 'making' }]).until === null && takesWindow([]).until === null)
const now = Date.parse('2026-12-03T18:00:00.000Z')
const w1 = takesWords({ until: '2026-12-04T18:00:00.000Z', gone: false }, now)!
check('time left is said, with what happens after', w1.tone === 'ok' && /24 hours left/.test(w1.text) && /the video itself stays/.test(w1.text), w1)
check('under 12 hours left is amber; past is said; gone says what can still be done', takesWords({ until: '2026-12-03T23:00:00.000Z', gone: false }, now)!.tone === 'warn' && /being deleted now/.test(takesWords({ until: '2026-12-03T10:00:00.000Z', gone: false }, now)!.text) && /You can still watch, download and send it as it is/.test(takesWords({ until: null, gone: true }, now)!.text))

// ── WHERE IT STANDS WITH THE BRAND ──
check('sent, unconfirmed, failed and not sent are each said', sentWords({ state: 'in_review', at: MADE }, 'Vincero').text === 'Sent to Vincero on TRYBE Dec 2, in review' && /not confirmed by TRYBE yet/.test(sentWords({ state: 'sent_unconfirmed' }, 'V').text) && sentWords({ state: 'failed', note: 'no program' }, 'V').text === 'Sending to V failed: no program' && sentWords(null, 'Vincero').text === 'Not sent to Vincero yet')

// ── BY BRAND AND PRODUCT ──
const v = (id: string, setId: string | null, at: string) => ({ id, setId, brandId: 'b', brandName: 'Vincero', product: setId ? 'Bracelet' : null, createdAt: at })
const g = bySet([v('a', 's1', '2026-12-01T00:00:00Z'), v('b', 's2', '2026-12-02T00:00:00Z'), v('c', 's1', '2026-12-03T00:00:00Z')])
check('videos by their set, the set with the newest video first, newest first inside', g.map((x) => x.setId).join() === 's1,s2' && g[0].videos.map((x) => x.id).join() === 'c,a')

// ── WIRED ──
const videos = GROUPS_V3.find((x) => x.id === 'videos')!
check('Edited videos sits under Videos, after the Video Builder', videos.items.map((i) => i.label).join() === 'Current edits,Video Builder,Edited videos,Script writer,Upload,Submissions' && /!it\.tabs\.includes\('edited'\)/.test(read('components/labs/TrybeNav.tsx')))
const API = read('app/api/review-edit/route.ts')
check('the list: every Video Builder video of this creator, not its clips, with its set and its takes', /searchParams\.get\('builder'\) === 'all'/.test(API) && /\.eq\('user_id', g\.userId\)\.not\('studio_brand_id', 'is', null\)\s*\.or\('studio_role\.is\.null,studio_role\.neq\.clip'\)/.test(API) && /r\.studio_role === 'combo' \? \(r\.studio_parts \?\? \[\]\)\.map\(\(id\) => clips\.get\(id\)\)/.test(API) && /takes: takesWindow\(from\)/.test(API))
const PAGE = read('components/labs/TrybeEditedVideos.tsx')
check('each video: watch, download, remove after asking, and its set opened to change or send it', /fetch\('\/api\/review-edit\?builder=all'/.test(PAGE) && /downloadHref\(out\.url, downloadName\(v\.keep \|\| name, out\.url\)\)/.test(PAGE) && /Remove it for good\?/.test(PAGE) && /action: 'remove', id: v\.id/.test(PAGE) && /Change or send in the Video Builder/.test(PAGE) && /<video src=\{out\.url\} controls playsInline/.test(PAGE))
check('the notice is on the page, and what happened is said', /\{KEEP_NOTICE\}/.test(PAGE) && /its file is deleted from MVP/.test(PAGE) && /Not removed: /.test(PAGE) && /MVP could not read your videos/.test(PAGE))
const OUT = read('components/labs/TrybeOutreach.tsx')
check('opening a set from here goes to Make without taking in phone recordings; Current edits takes them in', /<TrybeEditedVideos onBuilder=\{\(\) => go\('studio'\)\}\s*onOpen=\{\(x\) => \{ setStudioStart\(\(p\) => \(\{ brandId: x\.brandId, brand: x\.brandName, product: x\.product, n: \(p\?\.n \?\? 0\) \+ 1, step: 'make' \}\)\)/.test(OUT) && /step: 'make', takePhone: true/.test(OUT) && /setFromPhone\(!!start\.takePhone\)/.test(read('components/labs/TrybeStudio.tsx')))

for (const f of ['lib/edited-videos.ts', 'components/labs/TrybeEditedVideos.tsx']) {
  const code = read(f).split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n')
  check(`${f}: no long dashes in what members read`, !/[–—]/.test(code))
}

if (failures.length) { console.error(`edited videos: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('edited videos: every Video Builder video under Videos, watch, download, change or send, remove, and a true notice of what MVP keeps and for how long')
