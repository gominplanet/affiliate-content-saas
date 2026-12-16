// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE VIDEO REVIEW FIXES (2026-12-07): ten things a member could hit in the
// Video Builder, the Review Editor and their clean-ups, each checked so it
// cannot come back. Pure functions are run; the rest are checked in the source.

import { readFileSync } from 'node:fs'
import { safeReturnPath, driveReturnUrl, driveConnectHref, DRIVE_RETURN_DEFAULT } from '../lib/drive-return'
import { editFilesToGo, isEditOutput, outputsRemovedAt, removedNote, DROP_RECENT_DAYS, type EditOwner } from '../lib/review-edit-retention'
import { isBurnedVideo } from '../lib/burn-retention'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const PURGE = read('app/api/cron/purge-shorts-sources/route.ts')
const ROUTE = read('app/api/review-edit/route.ts')
const SERVER = read('lib/review-edit-server.ts')
const MIXER = read('components/labs/StudioMixer.tsx')
const STUDIO = read('components/labs/TrybeStudioVideos.tsx')
const BATCH = read('components/labs/TrybeBatchEdits.tsx')
const DRIVE_START = read('app/api/auth/google-drive/route.ts')
const CALLBACK = read('app/api/auth/youtube/callback/route.ts')
const EDITOR = read('components/review-editor/ReviewEditor.tsx')
const CTA = read('app/api/youtube-studio/cta/route.ts')
const BURNED = read('app/api/cron/purge-burned-videos/route.ts')

// 1. THE SET'S ONE RECORDING IS KEPT AS LONG AS ITS FOOTAGE.
check('1: the nightly sweep reads each set’s line table', /select\('id,user_id,updated_at,lines:options->lines'\)/.test(PURGE) && /import \{ readTable \} from '@\/lib\/voice-lines'/.test(PURGE))
check('1: a set worked on in the last 7 days keeps its recording', /if \(catalogKept\(\[p\.updated_at, madeFrom\.get\(p\.id\)\]\)\) \{ excluded\.add\(path\); recordingsKept\+\+; continue \}/.test(PURGE))
check('1: an idle set forgets the recording before its file goes, else keeps it', /options: \{ \.\.\.options, lines: null \}/.test(PURGE) && /eq\('options->lines->>path', path\)/.test(PURGE))
check('1: a read that fails keeps every take', /if \(recordings\.error\) throw recordings\.error/.test(PURGE))
check('1: Make says the recording is gone instead of a join error', /if \(await storedBytes\(table\.url\) === 0\) return NextResponse\.json\(\{ error: `MVP no longer has your one/.test(ROUTE))

// 2. PHONE RECORDINGS ARE MARKED USED ONLY ONCE PROCESS MADE THEIR CLIPS.
const takePhone = MIXER.slice(MIXER.indexOf('async function takePhone'), MIXER.indexOf('const tookAll'))
check('2: putting a phone recording in the columns does not mark it used', /if \(put\) \{\s*placedTakes\.current\.add\(t\.id\)/.test(takePhone) && /return\s*\n\s*\}/.test(takePhone))
check('2: set aside still marks it used at once', /if \(!\(await markUsed\(t\.id\)\)\)/.test(takePhone))
const proc = MIXER.slice(MIXER.indexOf('async function process()'))
check('2: Process marks the placed recordings used only after MVP took the set', /if \(r\.ok\) \{[\s\S]*?Array\.from\(placedTakes\.current\)[\s\S]*?markUsed\(id\)/.test(proc))

// 3. TRYBE MVP PLUS CONNECTS DRIVE FROM THE VIDEO BUILDER AND COMES BACK THERE.
check('3: the Drive connect lets TRYBE MVP Plus in', /if \(!pro && !\(await trybePlanFor\(supabase, user\.id\)\)\)/.test(DRIVE_START))
check('3: the return path is kept in the signed state, same-site only', /safeReturnPath\(new URL\(req\.url\)\.searchParams\.get\('returnTo'\)\)/.test(DRIVE_START) && /startOAuthState\('youtube', user\.id, redirectUri, \{ drive: true, rt: back \}\)/.test(DRIVE_START))
check('3: the callback returns a Drive connect to where it began', /driveReturnUrl\(appUrl, verified\.data\.rt,/.test(CALLBACK) && !/redirect\(`\$\{appUrl\}\/review-editor\?\$\{done\.ok/.test(CALLBACK))
check('3: same-site paths only', safeReturnPath('/trybe?step=make') === '/trybe?step=make' && safeReturnPath('//evil.com') === null && safeReturnPath('/\\evil.com') === null && safeReturnPath('https://evil.com') === null && safeReturnPath('/a\nb') === null && safeReturnPath(42) === null && safeReturnPath('') === null)
check('3: the return address carries what happened', driveReturnUrl('https://x.io', '/trybe?a=1', { ok: true }) === 'https://x.io/trybe?a=1&drive=connected' && driveReturnUrl('https://x.io', '//evil.com', { ok: false, error: 'no' }) === `https://x.io${DRIVE_RETURN_DEFAULT}?drive_error=no`)
check('3: the page button asks to come back to itself', driveConnectHref('/trybe?x=1') === '/api/auth/google-drive?returnTo=%2Ftrybe%3Fx%3D1' && driveConnectHref('//bad') === '/api/auth/google-drive')
check('3: the Video Builder and a TRYBE batch connect Drive themselves, not through the Review Editor', !/Connect it in the Review Editor/.test(STUDIO) && !/Connect it in the Review Editor/.test(BATCH) && /driveConnectHref/.test(STUDIO) && /driveConnectHref/.test(BATCH))
check('3: TRYBE MVP Plus is never told to change a clip in the Pro-only Review Editor', /reviewEditor: canUsePreview\('review_edit', g\.tier\)/.test(ROUTE) && /setHasEditor\(d\.reviewEditor === true\)/.test(STUDIO) && /\{(VIDEO_EDITING_OFF \? null : )?hasEditor\s*\n?\s*\?/.test(STUDIO))

// 4. A SET'S VIDEOS COUNT THEIR TRIES, AND ONE STILL ON THE SERVER IS NOT SENT AGAIN.
const assemble = SERVER.slice(SERVER.indexOf('async function startAssembling'), SERVER.indexOf('async function clipNotUsable'))
check('4: each send of a video put together from clips is a try', /for \(const c of combos\) await db\.from\('review_edits'\)\.update\(\{ attempts: \(c\.attempts \|\| 0\) \+ 1 \}\)/.test(assemble))
const queue = SERVER.slice(SERVER.indexOf('export async function moveQueue'))
check('4: the stuck sweep leaves a video the server still has', /let jobs: ServerView \| null = null/.test(queue) && /if \(s\.status === 'making' && jobs\?\.edits\.has\(`edit-\$\{s\.id\}`\)\) continue/.test(queue))
check('4: a new clip starts its videos’ tries again', /remakeOnClip\(r, madeAt\)\) await set\(db, r\.id, \{ status: 'ready_to_make', attempts: 0/.test(SERVER))

// 5. NO "START IT AGAIN" FOR A VIDEO THE SERVER STILL HAS.
check('5: the route refuses to start again a video the server still has', (ROUTE.match(/if \(await stillOnServer\(row\)\) return NextResponse\.json\(\{ error: ON_SERVER_WORDS/g) || []).length >= 3 && /sj\?\.edits\.has\(`edit-\$\{row\.id\}`\)/.test(ROUTE))
check('5: the card offers Start it again only when the server does not have it', /const stuck = \(e\.status === 'reading' \|\| e\.status === 'making'\) && mins >= 20 && !onServerNow/.test(EDITOR))

// 6. A VIDEO FROM THE ONE RECORDING COUNTS ONCE.
check('6: studio_mixes rows are counted when made, never pending as well', /info: \{ counted: true, \.\.\.\(talking \? \{\} : \{ voiceover: true \}\), joined:/.test(ROUTE))

// 7. A SERVER BEING UPDATED IS NOT A TRY.
check('7: a 404 or no answer gives the claim’s try back', /if \(sent\.status === 404 \|\| sent\.status === 0\) return set\(db, row\.id, \{ status: 'ready_to_make', attempts: row\.attempts \|\| 0,/.test(SERVER) && /attempts: combos\.find\(\(c\) => c\.id === id\)\?\.attempts \|\| 0/.test(SERVER))

// 8. MAKE IT AGAIN KEEPS THE OLD FILE WHILE DROP SENDS IT.
check('8: the old copy a Drop item points at is not removed', /const held = await keptForDrop\(db, userId, staleUrls\)/.test(SERVER) && /export async function keptForDrop/.test(SERVER) && /if \(error\) return new Set\(urls\)/.test(SERVER))

// 9. THE CTA RENDER ENDS INSIDE ITS ROUTE'S TIME.
check('9: renderCta gets a deadline under maxDuration', /export const maxDuration = 300/.test(CTA) && /\}, user\.id, 280_000\)/.test(CTA))

// 10. THE REVIEW EDITOR'S VIDEOS GO AT 30 DAYS, AND SAY SO.
check('10: the clean-up lists edit- files as well as burned- ones', /for \(const search of \['burned-', 'edit-'\]\)/.test(BURNED))
check('10: Video Builder files are left to their own keep rules', (() => {
  const owners: EditOwner[] = [
    { id: 'r1', studio_brand_id: null, outputs: { wide: { url: 'https://s.co/storage/v1/object/public/instagram-videos/u1/edit-1-wide.mp4' } }, info: null },
    { id: 's1', studio_brand_id: 'b1', outputs: { vertical: { url: 'https://s.co/storage/v1/object/public/instagram-videos/u1/edit-2-vertical.mp4' } }, info: null },
  ]
  const now = Date.parse('2027-02-01T00:00:00Z')
  const drops = [{ source_url: 'https://s.co/storage/v1/object/public/instagram-videos/u1/edit-3-vertical.mp4', updated_at: new Date(now - 2 * 86_400_000).toISOString() }]
  const r = editFilesToGo(['u1/edit-1-wide.mp4', 'u1/edit-2-vertical.mp4', 'u1/edit-3-vertical.mp4', 'u1/edit-4-wide.mp4'], owners, drops, now)
  return r.go.join() === 'u1/edit-1-wide.mp4,u1/edit-4-wide.mp4' && r.kept === 2 && r.mark.map((m) => m.id).join() === 'r1' && DROP_RECENT_DAYS === 14
})())
check('10: only edit outputs take these rules', isEditOutput('u1/edit-1-wide.mp4') && !isEditOutput('u1/burned-1.mp4') && isBurnedVideo('edit-1-wide.mp4'))
check('10: a removed copy is said, until the video is made again', outputsRemovedAt({ outputsRemovedAt: '2027-02-01T00:00:00Z' }, '2027-01-01T00:00:00Z') === '2027-02-01T00:00:00Z' && outputsRemovedAt({ outputsRemovedAt: '2027-02-01T00:00:00Z' }, '2027-02-02T00:00:00Z') === null && outputsRemovedAt(null, null) === null)
check('10: its note says so once', /MVP removed its copy of this video on Feb 1, 30 days after it was made/.test(removedNote('Made: 0:42 long.', '2027-02-01T12:00:00Z')) && removedNote(removedNote('x', '2027-02-01T12:00:00Z'), '2027-02-01T12:00:00Z').match(/MVP removed its copy/g)?.length === 1)
check('10: the video is marked and its Drop item told', /outputsRemovedAt: at \}, note: removedNote\(r\.note, at\)/.test(BURNED) && /file_removed_at: at/.test(BURNED) && /outputs: removedAt \? null : r\.outputs \?\? null/.test(ROUTE) && /MVP removed its copy of this video on/.test(EDITOR))

// No dashes in what members read.
for (const [name, src] of [['drive-return', read('lib/drive-return.ts')], ['review-edit-retention', read('lib/review-edit-retention.ts')]] as const) {
  // The copyright line aside, which every file carries.
  check(`${name}: no em or en dashes`, !/[\u2013\u2014]/.test(src.split('\n').slice(1).join('\n')))
}

if (failures.length) {
  console.error(`test-video-review-fixes: ${failures.length} failed\n  - ${failures.join('\n  - ')}`)
  process.exit(1)
}
console.log('test-video-review-fixes: the set’s recording kept with its footage, phone recordings kept until Process, Drive for TRYBE MVP Plus, tries counted, no second render, counted once, a server update is not a try, Drop’s file kept, the CTA in time, Review Editor copies removed at 30 days and said')
