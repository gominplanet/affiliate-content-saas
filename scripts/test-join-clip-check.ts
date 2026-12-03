// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A VIDEO FROM CLIPS THAT COULD NOT BE PUT TOGETHER, OR CAME OUT WRONG (Seb,
// 2026-12-02: "Why is it saying not edited, and why clip 3 of this video
// could not be used?", then: words cut, the wrong captions, and videos of 26
// seconds whose check said 54). Each clip's picture is measured against its
// sound; a clip the server cannot use is named and made again once; the iPhone
// take is recorded at a steady 30 frames a second again.

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { joinClipFailure, joinClipStep, joinClipNote, shortPicture, comboState, needsNewTake, REMAKE_FOR_JOIN_MS } from '../lib/studio-clips'
import { studioStage, type StudioEdit } from '../lib/studio'
import { recordCameraItself, pictureStopsEarly, pictureStopsWords } from '../lib/teleprompter'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const req = createRequire(import.meta.url)
const { clipProblem } = req('../ingest-service/clip-join.js') as { clipProblem: (info: unknown, frames: number, bytes: number) => string | null }

// ── THE VIDEO SERVER SAYS WHICH PROBLEM ──
const MB = 1024 * 1024
check('a finished clip passes', clipProblem({ w: 1080, hasAudio: true }, 300, 4 * MB) === null)
check('an empty download is said', clipProblem(null, 0, 0) === 'its file came back empty')
check('a file that is not a video is said, with its size', clipProblem(null, 0, 512 * 1024) === 'its file (512 KB) could not be opened as a video')
check('no picture is said', clipProblem({ w: 0, hasAudio: true }, 0, 2 * MB) === 'its file (2 MB) has no picture in it')
check('no sound is said', clipProblem({ w: 1080, hasAudio: false }, 300, 3.25 * MB) === 'its file (3.3 MB) has no sound track')
check('no frames is said', /no frames that could be counted/.test(String(clipProblem({ w: 1080, hasAudio: true }, 0, MB))))
const SERVER = read('ingest-service/server.js')
check('the server fetches and checks a clip twice before giving up on it', /for \(let attempt = 0; attempt < 2 && !\(got && !got\.error\); attempt\+\+\)/.test(SERVER) && /const why = clipProblem\(info, frames, bytes\)/.test(SERVER) && !/it is not a finished clip with picture and sound/.test(SERVER))
check('a clip made reports its picture, measured on the file', /const pf = await clipFrames\(files\.vertical\)/.test(SERVER) && /\.\.\.\(clipPicture != null \? \{ picture: clipPicture \} : \{\}\)/.test(SERVER))

// ── MVP NAMES THE CLIP AND MAKES IT AGAIN ONCE ──
check('the server’s message is read back', JSON.stringify(joinClipFailure('Clip 3 of this video could not be used: its file (2 MB) has no sound track.')) === JSON.stringify({ n: 3, why: 'its file (2 MB) has no sound track' }))
check('any other failure is left alone', joinClipFailure('The look: ffmpeg died') === null && joinClipFailure('Clip 0 of this video could not be used: x') === null)
const NOW = Date.UTC(2026, 11, 2, 22)
check('a clip with its takes is made again', joinClipStep({ status: 'done', raw_deleted_at: null }, NOW) === 'remake')
check('only once in six hours', joinClipStep({ status: 'done', raw_deleted_at: null, info: { remadeForJoinAt: new Date(NOW - 60_000).toISOString() } }, NOW) === 'stop' && joinClipStep({ status: 'done', raw_deleted_at: null, info: { remadeForJoinAt: new Date(NOW - REMAKE_FOR_JOIN_MS - 1).toISOString() } }, NOW) === 'remake')
check('a clip whose takes are deleted cannot be', joinClipStep({ status: 'done', raw_deleted_at: '2026-12-01T00:00:00Z' }, NOW) === 'gone')
check('a clip being made is waited for', joinClipStep({ status: 'making', raw_deleted_at: null }, NOW) === 'wait')
const n = joinClipNote('C2', 'its file (2 MB) has no sound track', 'remake')
check('the note names C2, never "Clip 3"', n === 'C2 could not be used (its file (2 MB) has no sound track), so MVP is making C2 again by itself. This video is put together once it is made.', n)
check('when it already was made again, it says what to do', /even after MVP made it again\. Watch C2 above: if it plays with sound, press Try again on this video/.test(joinClipNote('C2', 'x', 'stop')))
check('while it is made again, the video says so', (() => { const w = comboState([{ label: 'H2', status: 'done', note: null, hasOutput: true }, { label: 'C2', status: 'ready_to_make', note: 'Being made again: the video server could not use its last file (x).', hasOutput: true }]); return w.state === 'waiting' && 'note' in w && w.note === 'Waiting for its clips: H2 edited, C2 being made again.' })())
const API = read('lib/review-edit-server.ts')
check('a failed join reads the clip back before it is called failed', /if \(row\.studio_role === 'combo' && await clipNotUsable\(db, row as EditRow, userId, String\(body\.error \|\| ''\)\)\) return true/.test(API) && /remadeForJoinAt: now\(\)/.test(API))

// ── A CLIP WITH LESS PICTURE THAN SOUND IS STOPPED ──
check('as long as its sound, it passes', shortPicture('H1', 12.9, 13) === null && shortPicture('H1', undefined, 13) === null)
const half = shortPicture('B1', 13.4, 27.2)
check('half as long is stopped, both lengths said', half === 'B1’s picture came out 13.4 seconds long but its sound 27.2: the take’s picture stops before its sound, so a video from it would cut your words. Film B1 again; on a phone, reload MVP’s page before filming.', half)
check('no picture at all is stopped', /came out 0\.0 seconds long/.test(String(shortPicture('C2', 0, 9))))
check('MVP stops such a clip before any video is made from it', /const short = row\.studio_role === 'clip' \? shortPicture\(row\.studio_part \|\| 'This clip', body\.picture, secs\) : null/.test(API) && /await set\(db, id, \{ status: 'failed', outputs, made_at: now\(\), note: short \}\)/.test(API))

// ── THE CARD ──
const e = (o: Partial<StudioEdit>): StudioEdit => ({ id: 'v', name: 'V', status: 'failed', note: null, outputs: null, studio: { brandId: 'b', role: 'combo' } } as unknown as StudioEdit & typeof o)
check('a video from clips that failed says Not put together, never Not edited', studioStage(e({})).word === 'Not put together')
const VIDEOS = read('components/labs/TrybeStudioVideos.tsx')
check('and it has Try again', /e\.status === 'failed' && e\.studio\?\.role === 'combo' && !needsNewTake\(e\.note\) && <button onClick=\{\(\) => void retryClip\(e\)\}/.test(VIDEOS))

// ── THE IPHONE TAKE AND THE NAMES ──
check('the take is recorded at a steady 30 frames a second', /captureStream\?\.\(30\) : undefined/.test(read('components/labs/PromptStudio.tsx')))
check('takes are written down with the brand and the product as the hint', (API.match(/transcribeToCues\(audio\.data\.url, \{ prompt: await nameHint\(db, row\) \}\)/g) || []).length === 2 && /prompt: `\$\{project\.brand_name \|\| ''\} \$\{project\.product\}`\.trim\(\) \}\)\n    recordUsage\(\{ userId: g\.userId, tier: g\.tier, feature: 'studio_voice_split'/.test(read('app/api/labs/trybe-studio/route.ts')))

// ── A NEW TAKE, NOT TRY AGAIN (Seb, 2026-12-03: B1 at 0.0 seconds of picture, with Try again offered) ──
check('a clip short of picture needs a new take', needsNewTake(shortPicture('B1', 0, 32.9)) && !needsNewTake('MVP heard no words in B1.') && !needsNewTake(null))
check('the video says the new take mends it, never Try again', (() => { const w = comboState([{ label: 'H1', status: 'done', note: null, hasOutput: true }, { label: 'B1', status: 'failed', note: shortPicture('B1', 0, 32.9), hasOutput: true }]); return w.state === 'failed' && 'note' in w && !/Press Try again/.test(w.note) && /once the new B1 is edited\.$/.test(w.note) })())
const VID = read('components/labs/TrybeStudioVideos.tsx')
check('and no Try again is offered for it, on the clip or the video', /c\.status === 'failed' && !needsNewTake\(c\.note\) && <button/.test(VID) && /e\.studio\?\.role === 'combo' && !needsNewTake\(e\.note\) && <button/.test(VID))
check('the phone keeps a take in one-second pieces again', /recorder\.start\(1000\)/.test(read('components/labs/PromptStudio.tsx')))
check('a take with no picture at all is caught on the phone', /q && q\.totalVideoFrames === 0 && v\.currentTime > 0\.5 \? 0 : null/.test(read('components/labs/PromptStudio.tsx')))

// ── ON THE PHONE (Seb, 2026-12-03: B1's picture 5.4 seconds, its sound 29.3) ──
check('an iPhone whose camera is upright records the camera itself, never a drawn copy', recordCameraItself(true, 1080, 1920) && !recordCameraItself(true, 1920, 1080) && !recordCameraItself(false, 1080, 1920) && !recordCameraItself(true, 0, 0))
check('a picture that stops at 5 of 29 seconds is caught; a full one, a short take and an unknown are not', pictureStopsEarly(5, 29.3) && !pictureStopsEarly(28.7, 29.3) && !pictureStopsEarly(3.6, 5) && !pictureStopsEarly(null, 29.3) && !pictureStopsEarly(0.5, 1.5))
check('the take says both lengths', pictureStopsWords(5, 29.3) === 'The picture stops at 5.0 seconds, but the sound runs for 29.3, so this take would cut your words. Take it again.')
const PS = read('components/labs/PromptStudio.tsx')
check('the phone uses it, keeps a drawn copy inside the page, and reads every take back to its end', /const itself = camera && !!v && recordCameraItself\(appleRecorder\(navigator\.userAgent\), v\.videoWidth, v\.videoHeight\)/.test(PS) && /const canvas = camera && v && !itself \? document\.createElement\('canvas'\) : null/.test(PS) && /document\.body\.appendChild\(canvas\)/.test(PS) && /const end = camera \? await pictureEnd\(file, ms \/ 1000\) : null/.test(PS))
check('a take whose picture stops early cannot be kept or sent', /const unusable = wide \|\| stopsEarly/.test(PS) && /onClick=\{keepTake\} disabled=\{unusable\}/.test(PS) && /onClick=\{handAll\} disabled=\{unusable\}/.test(PS))

for (const f of ['lib/studio-clips.ts', 'ingest-service/clip-join.js']) {
  const code = read(f).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join('\n')
  check(`${f}: no long dashes in what members read`, !/[–—]/.test(code))
}

if (failures.length) { console.error(`join clip check: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('join clip check: a clip the server cannot use is named and made again, a clip shorter than its sound is stopped, the iPhone records at 30 a second')
