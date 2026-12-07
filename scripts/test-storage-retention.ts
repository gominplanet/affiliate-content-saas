// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// HOW LONG MVP KEEPS A VIDEO FILE (Seb, 2026-12-01, picking the recommended
// keep-times): TRYBE and Drop uploads 14 days after they were sent, 30 if
// never sent; CTA copies 7 days; dubs 14; Liftoff files nothing points at,
// 2. Never a kept original, never a file a Liftoff video still points at.

import { readFileSync } from 'node:fs'
import { kindOf, decide, dropDoneAt, pathOfUrl, sizeWords, removedWords, KEEP_DAYS, NO_REFS, type Refs, type DropRef } from '../lib/storage-retention'
import { readCatalog, catalogKept, catalogRemovedWords, CATALOG_KEEP_DAYS } from '../lib/shot-catalog'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const NOW = Date.parse('2026-12-01T12:00:00Z')
const DAY = 86_400_000
const ago = (d: number) => new Date(NOW - d * DAY).toISOString()
const U = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const id = '0f0e0d0c-1b1a-4c2d-8e3f-405162738495'
const refs = (r: Partial<Refs>): Refs => ({ ...NO_REFS, drops: [], ...r })
const drop = (d: Partial<DropRef>): DropRef => ({ to_trybe: false, trybe_state: 'off', trybe_at: null, to_blog: false, blog_state: 'off', blog_at: null, to_liftoff: false, updated_at: null, ...d })
const at = (path: string, createdDays: number, r: Partial<Refs> = {}) => decide({ path, createdAt: ago(createdDays), refs: refs(r), now: NOW })

// ── WHICH FILES THE RULES TOUCH ──
check('the kinds, by their names', kindOf(`${U}/trybe-${id}.mp4`) === 'trybe' && kindOf(`${U}/drop-${id}.mov`) === 'drop' && kindOf(`${U}/batch-${id}.mp4`) === 'liftoff' && kindOf(`${U}/cta-1795297164180.mp4`) === 'cta-copy' && kindOf(`${U}/dub-1791491949355.mp4`) === 'dub')
check('never: a creator’s own CTA upload, a Short, a dub’s voice, a thumbnail', [`${U}/cta-${id}.mp4`, `${U}/short-1791491949355.mp4`, `${U}/dub-job-de-1791491949355.mp3`, `${U}/liftoff-thumb-x.png`, `${U}/edit-1791491949355-vertical.mp4`].every((p) => kindOf(p) === null))

// ── TRYBE AND DROP UPLOADS ──
const sentTrybe = drop({ to_trybe: true, trybe_state: 'in_review', trybe_at: ago(15) })
check('TRYBE upload: 14 days after it was sent, gone', at(`${U}/trybe-${id}.mp4`, 16, { drops: [sentTrybe] }).remove)
check('TRYBE upload: sent 13 days ago, kept', !at(`${U}/trybe-${id}.mp4`, 40, { drops: [drop({ to_trybe: true, trybe_state: 'sent_unconfirmed', trybe_at: ago(13) })] }).remove)
check('TRYBE upload: never sent, kept 30 days, then gone', !at(`${U}/trybe-${id}.mp4`, 29, { drops: [drop({ to_trybe: true, trybe_state: 'failed' })] }).remove && at(`${U}/trybe-${id}.mp4`, 31, { drops: [drop({ to_trybe: true, trybe_state: 'failed' })] }).remove)
check('an upload no drop points at: 30 days', !at(`${U}/trybe-${id}.mp4`, 20).remove && at(`${U}/drop-${id}.mp4`, 31).remove)
check('a drop is done only when every place it was asked for is', dropDoneAt(drop({ to_trybe: true, trybe_state: 'in_review', trybe_at: ago(20), to_blog: true, blog_state: 'writing' })) === null && dropDoneAt(drop({ to_trybe: true, trybe_state: 'in_review', trybe_at: ago(20), to_blog: true, blog_state: 'scheduled', blog_at: ago(16) })) === NOW - 16 * DAY)
check('a drop sent on to Liftoff is Liftoff’s to clean, up to 60 days', !at(`${U}/drop-${id}.mp4`, 40, { drops: [drop({ to_liftoff: true })] }).remove && at(`${U}/drop-${id}.mp4`, KEEP_DAYS.liftoffBackstop + 1, { drops: [drop({ to_liftoff: true })] }).remove)

// ── CTA COPIES, DUBS, LIFTOFF LEFTOVERS ──
check('a CTA copy: 7 days', !at(`${U}/cta-1795297164180.mp4`, 6).remove && at(`${U}/cta-1795297164180.mp4`, 8).remove)
check('a dub: 14 days', !at(`${U}/dub-1795297164180.mp4`, 13).remove && at(`${U}/dub-1795297164180.mp4`, 15).remove)
check('a Liftoff file nothing points at: 2 days', at(`${U}/batch-${id}.mp4`, 3).remove && !at(`${U}/batch-${id}.mp4`, 3, { youtube: true }).remove)

// ── NEVER ──
check('never a kept original for Clip Factory, whatever its age', ![`${U}/batch-${id}.mp4`, `${U}/cta-1795297164180.mp4`, `${U}/trybe-${id}.mp4`].some((p) => at(p, 400, { kept: true }).remove))
check('never a file a Liftoff video points at (Liftoff’s own rules)', ![`${U}/batch-${id}.mp4`, `${U}/cta-1795297164180.mp4`, `${U}/drop-${id}.mp4`].some((p) => at(p, 400, { liftoff: true }).remove))

// ── ADDRESSES, SIZES, WORDS ──
check('a public address to its storage path, its query dropped', pathOfUrl(`https://x.supabase.co/storage/v1/object/public/instagram-videos/${U}/trybe-${id}.mp4?v=3`) === `${U}/trybe-${id}.mp4` && pathOfUrl('https://elsewhere.com/a.mp4') === null)
check('sizes in words', sizeWords(33e9) === '33.0 GB' && sizeWords(646e6) === '646 MB')
check('a removed upload says so, and how to get it back', /^The video file was removed on Dec 1 to save space, after its sends were done\. Add the video again/.test(removedWords('2026-12-01T09:00:00Z')))

// ── THE DAILY RUN ──
const R = read('app/api/cron/storage-retention/route.ts')
const crons = (JSON.parse(read('vercel.json')).crons ?? []) as Array<{ path: string; schedule: string }>
check('daily, behind the cron secret', crons.some((c) => c.path === '/api/cron/storage-retention' && c.schedule === '23 4 * * *') && /Bearer \$\{secret\}/.test(R))
check('every table that can point at a file is read; a creator whose reads fail is skipped whole', ['drop_items', 'launch_items', 'video_masters', 'youtube_videos', 'global_sync_targets'].every((t) => R.includes(`from('${t}')`)) && /skippedUsers\+\+; kept \+= list\.length; continue/.test(R))
check('uploads are removed only when their card can say so', /let dropColumnMissing = !!probe\.error && \/file_removed_at\//.test(R) && /dropColumnMissing && dropIds\.has\(f\.name\)\) \{ kept\+\+; continue \}/.test(R))
check('only what storage confirms gone is counted, and its pointers cleared', /if \(!goneSet\.has\(f\.name\)\) \{ failed\+\+; continue \}/.test(R) && /update\(\{ source_url: null, file_removed_at: now/.test(R) && /update\(\{ source_video_url: null \}\)/.test(R) && /The dubbed video file was removed after 14 days to save space/.test(R))
check('the run is reported in counts and sizes, never file names', /REPORT_KEY = 'storage_retention_last'/.test(R) && !/report[^\n]*f\.name/.test(R))
const M = read('supabase/migrations/482_storage_retention.sql')
check('the migration: the removed date, and the candidate list for the service role only, safe to run twice', /add column if not exists file_removed_at timestamptz/.test(M) && /create or replace function public\.storage_retention_candidates/.test(M) && /revoke all on function public\.storage_retention_candidates\(int\) from public, anon, authenticated/.test(M) && /grant execute on function public\.storage_retention_candidates\(int\) to service_role/.test(M))
check('the candidates are only the kinds the rules know, at least 2 days old', /interval '2 days'/.test(M) && /\(trybe\|drop\|batch\)-/.test(M) && /\(cta\|dub\)-\[0-9\]\{10,\}\\\.mp4\$/.test(M))

// ── THE CARD ──
const D = read('components/labs/DropResults.tsx')
check('a drop card says its file was removed, and offers no send it cannot do', /\{it\.file_removed_at && <p[^>]*>\{removedWords\(it\.file_removed_at\)\}<\/p>\}/.test(D) && /it\.to_trybe && !it\.file_removed_at && !sending\[it\.id\]/.test(D))
check('the drop list reads the removed date, and still works before the migration', /select\(`\$\{ITEM_COLS\},file_removed_at`\)/.test(read('app/api/drop/route.ts')))

// ── A VIDEO BUILDER SET'S FOOTAGE (Seb, 2026-12-02: "7 days") ──
check('a set\u2019s footage is kept while it is worked on and 7 days after, by its last change or the last video made from it', CATALOG_KEEP_DAYS === 7 && catalogKept([ago(6.9), null], NOW) && catalogKept([ago(30), ago(2)], NOW) && !catalogKept([ago(7.1), ago(8)], NOW) && !catalogKept([null, undefined], NOW))
check('the set says its footage was removed, and how to get it back', catalogRemovedWords({ at: '2026-12-09T05:00:00Z', n: 3 }) === '3 B-roll clips were removed on Dec 9, 7 days after this set was last worked on, to save space. Add the footage again to use it.' && /^1 B-roll clip was removed/.test(catalogRemovedWords({ at: '2026-12-09T05:00:00Z', n: 1 })))
check('a removed list is read back; adding footage again clears it', readCatalog({ clips: [], check: null, removed: { at: '2026-12-09T05:00:00Z', n: 3 } }).removed?.n === 3 && readCatalog({ clips: [] }).removed === null)
const P = read('app/api/cron/purge-shorts-sources/route.ts')
check('the daily sweep keeps a set\u2019s footage within the 7 days, by its own clips\u2019 paths in the creator\u2019s folder', /if \(catalogKept\(\[p\.updated_at, madeFrom\.get\(p\.id\)\]\)\) \{ for \(const x of paths\) excluded\.add\(x\)/.test(P) && /x\.split\('\/'\)\[0\] === p\.user_id/.test(P))
check('after the 7 days the list is emptied first, only if the set was not touched since; when it cannot be, the clips are kept', /\.eq\('id', p\.id\)\.eq\('updated_at', p\.updated_at\)\.select\('id'\)/.test(P) && /if \(!cleared \|\| cleared\.error \|\| !\(cleared\.data \|\| \[\]\)\.length\) \{ for \(const x of paths\) excluded\.add\(x\)/.test(P) && /removed: \{ at: nowIso, n: clips\.length \}/.test(P))
check('when the sets cannot be read, no take is swept', /catalogSets\+\+[\s\S]{0,2000}recordingsRemoved\+\+[\s\S]{0,40}\} catch \{ editTakesKnown = false \}/.test(P) && P.indexOf("from('studio_projects')") < P.indexOf('let sweptFiles = 0'))
check('the set shows the removal instead of clips whose files are gone', /\{!catalog\.clips\.length && catalog\.removed && <p[^>]*>\{catalogRemovedWords\(catalog\.removed\)\}<\/p>\}/.test(read('components/labs/StudioLines.tsx')))

if (failures.length) { console.error(`storage retention: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('storage retention: each kind of video file kept as long as Seb chose, never a kept original or a Liftoff file, each removal said on its card')
