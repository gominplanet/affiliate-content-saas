// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EDITED VIDEOS (Seb, 2026-12-02: "If I leave the editing ... and I haven't
// downloaded anything, I haven't pushed anything to the brand, how do I get
// back to that page? ... the last few videos that we've done and be able to
// trash them, and also have a notice that says ... how much time do we have
// until MVP deletes the videos ... we also have to have edited videos").

import { readFileSync } from 'node:fs'
import { takesWindow, takesWords, sentWords, bySet, KEEP_NOTICE, TAKES_KEEP_MS, videoDeleteAt, deleteWords, dueToGo, KEEP_SENT_DAYS, KEEP_UNSENT_DAYS, KEEP_CLIP_DAYS, SWEEP_FROM } from '../lib/edited-videos'
import { kindOf, KEEP_DAYS } from '../lib/storage-retention'
import { GROUPS_V3 } from '../components/labs/TrybeNav'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

// ── THE NOTICE TELLS THE TRUTH ──
check('the takes are kept as long as the editor keeps them (2 days after the video is made)', TAKES_KEEP_MS === 48 * 3600_000 && /export const RAW_KEEP_MS = 48 \* 3600_000/.test(read('lib/review-edit-server.ts')))
check('only the keep-time sweep deletes a finished video: the storage sweep takes only burner, clip and source files, and the upload keep-times never name an edit', /if \(!\/\^\(burner\|clip\|source\)-\/\.test\(f\.name\)\) return false/.test(read('app/api/cron/purge-shorts-sources/route.ts')) && kindOf('u1/edit-1733150000000-vertical.mp4') === null)
check('the notice says 14 days after sent, 30 if never sent, the takes 2 days, phone recordings 7 days', /14 days after it is sent to the brand, or 30 days after it is made if it is never sent/.test(KEEP_NOTICE) && /download any you want to keep/.test(KEEP_NOTICE) && /deleted 2 days after it is made/.test(KEEP_NOTICE) && /kept 7 days/.test(KEEP_NOTICE))

// ── 14 DAYS AFTER SENT, 30 IF NEVER SENT (Seb, 2026-12-02: "yes do the 14 days and 30 days if never sent") ──
check('the same keep-times as TRYBE uploads', KEEP_SENT_DAYS === 14 && KEEP_UNSENT_DAYS === 30 && KEEP_DAYS.trybeSent === KEEP_SENT_DAYS && KEEP_DAYS.trybeUnsent === KEEP_UNSENT_DAYS && KEEP_CLIP_DAYS === 30)
const day = 86_400_000
const LATE = '2027-01-10T12:00:00.000Z'
const sent = videoDeleteAt({ madeAt: LATE, createdAt: LATE, send: { state: 'in_review', at: '2027-01-12T12:00:00.000Z' } })
check('sent to the brand: 14 days after it was sent', sent.basis === 'sent' && sent.at === new Date(Date.parse('2027-01-12T12:00:00.000Z') + 14 * day).toISOString(), sent)
const never = videoDeleteAt({ madeAt: LATE, createdAt: '2027-01-09T00:00:00.000Z', send: null })
check('never sent (or a send that failed): 30 days after it was made', never.basis === 'made' && never.at === new Date(Date.parse(LATE) + 30 * day).toISOString() && videoDeleteAt({ madeAt: LATE, createdAt: LATE, send: { state: 'failed', at: LATE } }).basis === 'made')
check('a video already past its time when this began gets a week: nothing before Dec 9', videoDeleteAt({ madeAt: '2026-10-01T00:00:00.000Z', createdAt: '2026-10-01T00:00:00.000Z', send: null }).at === SWEEP_FROM && Date.parse(SWEEP_FROM) - Date.parse('2026-12-02T17:00:00.000Z') === 7 * day)
const dNow = Date.parse('2027-01-20T12:00:00.000Z')
check('its date in days left, amber with a download nudge in the last 3, said today when due', /MVP deletes it on Jan 26, in 6 days \(14 days after it was sent to the brand\)\./.test(deleteWords(sent, dNow).text) && deleteWords(sent, dNow).tone === 'ok' && deleteWords(sent, Date.parse('2027-01-24T12:00:00.000Z')).tone === 'warn' && /Download it to keep a copy/.test(deleteWords(sent, Date.parse('2027-01-24T12:00:00.000Z')).text) && /deletes it today/.test(deleteWords(sent, Date.parse('2027-02-01T00:00:00.000Z')).text), deleteWords(sent, dNow).text)
const base = { madeAt: '2026-11-01T00:00:00.000Z', createdAt: '2026-11-01T00:00:00.000Z', send: null }
const due = dueToGo([{ ...base, id: 'done', status: 'done' }, { ...base, id: 'failed', status: 'failed' }, { ...base, id: 'making', status: 'making' }, { ...base, id: 'sending', status: 'done', send: { state: 'sending', at: base.madeAt } }, { ...base, id: 'new', status: 'done', madeAt: '2027-01-01T00:00:00.000Z' }], Date.parse('2027-01-02T00:00:00.000Z'))
check('due: made or failed past its time; never one being made or being sent, never one inside its time', due.map((x) => x.id).join() === 'done,failed', due.map((x) => x.id))
check('nothing is due before Dec 9', dueToGo([{ ...base, status: 'done' }], Date.parse('2026-12-08T00:00:00.000Z')).length === 0)

const SRV = read('lib/review-edit-server.ts')
check('the queue removes due videos as Remove does, a few each run, and says how many', /const swept = await sweepBuilderVideos\(db, t\)/.test(SRV) && /removedVideos: swept\.videos, removedClips: swept\.clips/.test(SRV) && /for \(const d of due\.slice\(0, max\)\) \{ await removeEdit\(db, d\.row\); videos\+\+ \}/.test(SRV) && /if \(t < Date\.parse\(SWEEP_FROM\)\) return \{ videos: 0, clips: 0 \}/.test(SRV))
check('a clip goes only when no video uses it and it is 30 days old', /\.eq\('studio_role', 'combo'\)\.contains\('studio_parts', \[c\.id\]\)/.test(SRV) && /KEEP_CLIP_DAYS \* 86_400_000\) continue/.test(SRV))
check('Remove and the sweep delete the same things (files, row, clips no video uses)', /export async function removeEdit\(db: Db, row: EditRow\)/.test(SRV) && /await removeEdit\(db, row\)/.test(read('app/api/review-edit/route.ts')) && !/edit-thumbcut-\$\{row\.id\}/.test(read('app/api/review-edit/route.ts')))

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
check('Edited videos sits under Videos, after the Video Builder', videos.items.map((i) => i.label).join() === 'Current edits,Video Builder,Edited videos,Script writer,Upload videos,Submissions' && /!it\.tabs\.includes\('edited'\)/.test(read('components/labs/TrybeNav.tsx')))
const API = read('app/api/review-edit/route.ts')
check('the list: every Video Builder video of this creator, not its clips, with its set and its takes', /searchParams\.get\('builder'\) === 'all'/.test(API) && /\.eq\('user_id', g\.userId\)\.not\('studio_brand_id', 'is', null\)\s*\.or\('studio_role\.is\.null,studio_role\.neq\.clip'\)/.test(API) && /r\.studio_role === 'combo' \? \(r\.studio_parts \?\? \[\]\)\.map\(\(id\) => clips\.get\(id\)\)/.test(API) && /takes: takesWindow\(from\)/.test(API))
const PAGE = read('components/labs/TrybeEditedVideos.tsx')
check('each video: watch, download, remove after asking, and its set opened to change or send it', /fetch\('\/api\/review-edit\?builder=all'/.test(PAGE) && /downloadHref\(out\.url, downloadName\(v\.keep \|\| name, out\.url\)\)/.test(PAGE) && /Remove it for good\?/.test(PAGE) && /action: 'remove', id: v\.id/.test(PAGE) && /Change or send in the Video Builder/.test(PAGE) && /<video src=\{out\.url\} controls playsInline/.test(PAGE))
check('each video says when MVP deletes it, on Edited videos and in the Video Builder', /deleteAt: videoDeleteAt\(\{ madeAt: r\.made_at, createdAt: r\.created_at/.test(API) && /deleteWords\(v\.deleteAt\)/.test(PAGE) && /deleteWords\(videoDeleteAt\(\{ madeAt: e\.madeAt \?\? null, createdAt: e\.createdAt/.test(read('components/labs/TrybeStudioVideos.tsx')))
check('the notice is on the page, and what happened is said', /\{KEEP_NOTICE\}/.test(PAGE) && /its file is deleted from MVP/.test(PAGE) && /Not removed: /.test(PAGE) && /MVP could not read your videos/.test(PAGE))
const OUT = read('components/labs/TrybeOutreach.tsx')
check('opening a set from here goes to Make without taking in phone recordings; Current edits takes them in', /<TrybeEditedVideos editingOff=\{editingOff\} onBuilder=\{\(\) => go\('studio'\)\}\s*onOpen=\{\(x\) => \{ setStudioStart\(\(p\) => \(\{ brandId: x\.brandId, brand: x\.brandName, product: x\.product, n: \(p\?\.n \?\? 0\) \+ 1, step: 'make' \}\)\)/.test(OUT) && /step: 'make', takePhone: true/.test(OUT) && /setFromPhone\(!!start\.takePhone\)/.test(read('components/labs/TrybeStudio.tsx')))

for (const f of ['lib/edited-videos.ts', 'components/labs/TrybeEditedVideos.tsx']) {
  const code = read(f).split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n')
  check(`${f}: no long dashes in what members read`, !/[–—]/.test(code))
}

if (failures.length) { console.error(`edited videos: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('edited videos: every Video Builder video under Videos, watch, download, change or send, remove, and a true notice of what MVP keeps and for how long')
