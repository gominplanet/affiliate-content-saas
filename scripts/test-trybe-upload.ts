// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE > Create > Upload videos (components/labs/TrybeUpload; Seb,
// 2026-10-18: "upload your video directly to trybe in this page as well..
// what the DROP feature does but directly here").
//
// The send itself is Drop's: same storage, same record, same SCOUT upload.
// What this file guards is that it stayed Drop's, and that the shortcut taken
// to put it on the TRYBE page cannot damage a drop the creator is setting up
// on the Drop page.
import { readFileSync, existsSync } from 'node:fs'
import { canUsePreview, trybeAccess } from '../lib/labs-preview'
import { dropGroups, DROP_MAX, TRYBE_DROP_MAX, trybeAlone } from '../lib/drop-plan'

const fails: string[] = []
const check = (name: string, ok: boolean | undefined, detail?: unknown) => {
  if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`)
}
const read = (f: string) => readFileSync(f, 'utf8')
const U = read('components/labs/TrybeUpload.tsx')
const O = read('components/labs/TrybeOutreach.tsx')

// ── It is on the page, where Seb asked for it ────────────────────────────────
check('the component exists', existsSync('components/labs/TrybeUpload.tsx'))
check('Upload videos is a tab in Create, beside Make videos',
  /\{ id: 'upload', label: 'Upload videos', icon: UploadCloud, group: 'create'/.test(O))
check('the tab is a real tab, not a label with nothing behind it',
  /type Tab = [^\n]*'upload'/.test(O) && /\{tab === 'upload' && <TrybeUpload[ >]/.test(O))
check('it sits under Make videos rather than after This week',
  O.indexOf("id: 'upload'") > O.indexOf("id: 'create', label: 'Make videos'")
  && O.indexOf("id: 'upload'") < O.indexOf("id: 'week'"))

// ── ONE IMPLEMENTATION OF SENDING TO TRYBE ───────────────────────────────────
// Drop already does this. A second copy would drift, and the one that drifts
// is the one nobody is watching.
check('the send is Drop’s own, through SCOUT', /sendDropToTrybe\(/.test(U)
  && /from '@\/lib\/drop-run'/.test(U) && /api: requestTrybeApi, put: requestTrybePutFile/.test(U))
check('the brand, program, angle and products are Drop’s own picker',
  /DropTrybePicker/.test(U) && /from '@\/components\/labs\/DropTrybePicker'/.test(U))
check('TRYBE’s own upload API is not reimplemented here',
  !/upload-url|\/submissions|backend\/api\/creator\/v2\/submissions/.test(U))

// ── IT MUST NOT TOUCH THE DROP PAGE'S DRAFT ──────────────────────────────────
// /api/drop draft_launch deletes every video in the draft that the caller did
// not send it. If this page launched the shared draft, a creator part way
// through setting up a drop over there would lose those videos without being
// asked. `create` makes its own drop from these videos alone.
check('it makes its own drop', /action: 'create'/.test(U))
check('it never starts or launches the shared draft',
  !/draft_start|draft_launch|draft_add|draft_item|draft_remove/.test(U))
check('nothing in it goes to Liftoff or the blog, so a drop made here is TRYBE only',
  /toLiftoff: false, toBlog: false, toTrybe: true/.test(U) && /places: \[\]/.test(U))

// ── WHAT FAILURE LOOKS LIKE ──────────────────────────────────────────────────
// A post that "used Passport" while holding a geni.us link, a garment check
// whose silence looked like a pass: this codebase keeps shipping screens that
// report the plan instead of the result. Each stage here is its own sentence.
const STAGES = ['uploading', 'ready', 'sending', 'in_review', 'sent_unconfirmed', 'failed']
check('every stage is drawn, so none of them is silent', STAGES.every((st) => U.includes(`v.stage === '${st}'`)),
  STAGES.filter((st) => !U.includes(`v.stage === '${st}'`)))
check('a video is in review only once TRYBE said so',
  /res\.state === 'in_review'[\s\S]{0,200}stage: 'in_review'/.test(U))
check('TRYBE taking it is not the same card as the brand having it',
  /sent_unconfirmed[\s\S]{0,260}not in your [^\n]*submissions yet/.test(U))
check('a failed card never has an empty reason', /v\.note \|\| 'It did not go, and MVP did not record why\.'/.test(U))
check('no answer at all from the send is a failure, not a success',
  /if \(!res\) \{\s*\n\s*mark\([^\n]*stage: 'failed'/.test(U))
check('a send that throws still lands on the card', /catch \(e\) \{[\s\S]{0,160}stage: 'failed'/.test(U))
check('the three outcomes are told apart by colour as well as words',
  /#15803D/.test(U) && /#B45309/.test(U) && /#B91C1C/.test(U))

// ── Nothing goes without a brand ─────────────────────────────────────────────
check('a video with no brand picked is not sent', /v\.queued && v\.stage === 'ready' && v\.url && !choiceBlocker\(v\.choice\)/.test(U) && /if \(!b \|\| b\.launched \|\| choiceBlocker\(b\.choice\)\) return/.test(U))
check('and the page says what still stops the batch going', /\$\{blocker\.replace\(\/ it shows\$\/, ' they show'\)\} before these can go\./.test(U) && /disabled=\{!going \|\| !!blocker \|\| !canSend\}/.test(U))
// The rule itself is Drop's, imported rather than copied: a second copy of
// "is this video ready for TRYBE" is a second answer waiting to disagree.
const P = read('components/labs/DropTrybePicker.tsx')
check('the readiness rule is imported from Drop, not written again here',
  /import DropTrybePicker, \{ emptyChoice, choiceBlocker/.test(U) && !/function choiceBlocker/.test(U))
check('and that rule still asks for a brand, and for a product when the brand wants one',
  /if \(!c\?\.brandId\) return 'Pick the TRYBE brand'/.test(P) && /if \(c\.needsProduct && c\.productIds\.length === 0\)/.test(P))

// ── The upload ───────────────────────────────────────────────────────────────
// /api/drop refuses any file that is not this creator's own upload in MVP's
// storage, so the path has to carry their user id.
check('videos go to this creator’s own storage path', /\$\{user\.id\}\/trybe-\$\{crypto\.randomUUID\(\)\}/.test(U))
check('a file over the limit says so instead of failing in the upload',
  /BULK_VIDEO_MAX_BYTES/.test(U) && /tooBigWords\(r\.size\)/.test(U))
check('a sign-in that ran out mid upload is said in words a creator can act on',
  /saysExpired\(msg\)/.test(U) && /Refresh the page and add it again/.test(U))
check('SCOUT missing is said, and the videos are kept rather than refused',
  /needs SCOUT \{SCOUT_TRYBE_SUBMIT_MIN_VERSION\}/.test(U) && /they stay until SCOUT is ready/.test(U))
check('a video that is not vertical is pointed out, not blocked',
  /not a vertical video, which is what TRYBE brands ask for/.test(U) && !/if \(!v\.vertical\) return/.test(U))

// ── TRYBE MVP Free and Plus can send (review 2026-12-07) ─────────────────────
// The send keeps its record in /api/drop, which was Pro only: Free and Plus
// members uploaded the video, pressed Send and read "Not sent yet: Drop is
// part of Pro." (the Video Builder's Send to TRYBE too). A TRYBE account now
// gets the TRYBE part of Drop and nothing else.
{
  const D = read('app/api/drop/route.ts')
  const S = read('components/labs/TrybeStudioVideos.tsx')
  const R = read('lib/drop-run.ts')
  const tier = (t: string) => ({ drop: canUsePreview('drop', t), trybe: trybeAccess(t) })
  check('TRYBE MVP Free and Plus accounts are TRYBE accounts, not Drop accounts', ['trial', 'creator', 'studio'].every((t) => !tier(t).drop && tier(t).trybe === 'free') && tier('pro').drop && tier('amazon').trybe === 'preview')
  check('the Drop gate lets a TRYBE account in as TRYBE only, everyone else still Pro',
    /if \(canUsePreview\('drop', intg\?\.tier\)\) return \{[^}]*trybeOnly: false \}/.test(D)
    && /if \(trybeAccess\(intg\?\.tier\) === 'free'\) return \{[^}]*trybeOnly: true \}/.test(D)
    && /return \{ error: NextResponse\.json\(\{ error: 'Drop is part of Pro\.' \}, \{ status: 403 \}\) \}/.test(D))
  const allowed = (D.match(/TRYBE_ONLY_ACTIONS = new Set\(\[([^\]]*)\]\)/)?.[1] ?? '').match(/'[a-z_]+'/g)?.map((x) => x.slice(1, -1)).sort() ?? []
  check('a TRYBE account may make a drop and record its TRYBE sends, nothing else', JSON.stringify(allowed) === JSON.stringify(['create', 'trybe_claim', 'trybe_done', 'trybe_set', 'trybe_step']), allowed)
  const sendActs = [...R.matchAll(/dropApi\(http, \{ action: '(trybe_[a-z]+)'/g)].map((m) => m[1])
  check('every record call the TRYBE send makes is one a TRYBE account may make', sendActs.length >= 3 && sendActs.every((a) => allowed.includes(a)), sendActs)
  check('both TRYBE pages make their record with create', /browserHttp\('\/api\/drop', \{ method: 'POST', body: \{\s*action: 'create'/.test(U) && /browserHttp\('\/api\/drop', \{ method: 'POST', body: \{\s*action: 'create'/.test(S))
  check('a new drop from a TRYBE account goes to a TRYBE brand and to nothing else: no Liftoff, no blog, no other place',
    /i\.toTrybe !== true/.test(D) && /!s\(i\.trybe\?\.brandId, 80\)/.test(D) && /i\.toLiftoff === true/.test(D) && /i\.toBlog === true/.test(D) && /Array\.isArray\(i\.places\) && i\.places\.length > 0/.test(D))
  check('the TRYBE only check runs before any action does anything',
    D.indexOf('const refused = trybeOnlyRefusal(action, body)') > 0 && D.indexOf('const refused = trybeOnlyRefusal(action, body)') < D.indexOf("if (action === 'create') {"))
  check('the Drop page list stays Pro', /if \(g\.trybeOnly\) return NextResponse\.json\(\{ error: 'Drop is part of Pro\.' \}, \{ status: 403 \}\)/.test(D) && D.indexOf('if (g.trybeOnly) return') < D.indexOf("from('drops').select(DROP_COLS)"))
  check('what a TRYBE account is told has no dashes', !/[–—]| - /.test(D.match(/TRYBE_ONLY_WORDS = '([^']*)'/)?.[1] ?? '-'))
}

// ── Any number of videos, in groups a drop holds (Seb, 2026-12-09) ───────────
{
  // "What does this mean when trying to upload many videos inside of trybe: A
  // drop holds 20 videos." The page took any number, then sent them as one
  // drop, which the server refuses past 20, so nothing went.
  const sizes = (n: number) => dropGroups(Array.from({ length: n }, (_, i) => i)).map((g) => g.length)
  check('45 videos go as 20, 20 and 5', JSON.stringify(sizes(45)) === '[20,20,5]', sizes(45))
  check('20 go as one, 21 as two, none as none', JSON.stringify(sizes(20)) === '[20]' && JSON.stringify(sizes(21)) === '[20,1]' && JSON.stringify(sizes(0)) === '[]')
  check('in the order they were added, none lost or repeated', dropGroups(Array.from({ length: 47 }, (_, i) => i)).flat().join(',') === Array.from({ length: 47 }, (_, i) => i).join(','))
  check('a group is never more than a drop holds', dropGroups(Array.from({ length: 103 }, (_, i) => i)).every((g) => g.length <= DROP_MAX && g.length > 0))
  check('Upload videos sends each group as its own drop, one video at a time', /const groups = dropGroups\(go\)/.test(U) && /items: group\.map\(\(v\) => \(\{/.test(U) && /const v = group\[m\.position\]/.test(U) && !/items: go\.map/.test(U))
  check('a group the record refuses sends it and every group after it back to ready, saying why', /for \(const v of groups\.slice\(gi\)\.flat\(\)\) mark\(v\.key, \{ stage: 'ready', step: null, note: `Not sent yet: \$\{why\}` \}\)/.test(U))
  check('videos waiting for an earlier group say so', /'Waiting for the videos before it'/.test(U))
  const DB = read('components/labs/DropBoard.tsx')
  // A page already open, on the old code, sends all of them as one drop: the server takes it.
  const v = { toTrybe: true, toLiftoff: false, toBlog: false, places: [] }
  check('a send of videos for TRYBE alone counts as TRYBE alone', trybeAlone(Array.from({ length: 45 }, () => v)))
  check('a video also for Liftoff, the blog or another place does not', !trybeAlone([v, { ...v, toLiftoff: true }]) && !trybeAlone([v, { ...v, toBlog: true }]) && !trybeAlone([{ ...v, places: ['tiktok'] }]) && !trybeAlone([{ ...v, toTrybe: false }]) && !trybeAlone([]))
  check('the server holds a TRYBE-only drop to 100, any other to 20', TRYBE_DROP_MAX === 100 && /const cap = trybeAlone\(list\) \? TRYBE_DROP_MAX : DROP_MAX/.test(read('app/api/drop/route.ts')) && /if \(list\.length > cap\)/.test(read('app/api/drop/route.ts')))
  check('the Drop page says what to do with the videos past 20, not only the limit', /launch these, then drop the other \$\{picked\.length - room\} in the next one/.test(DB) && /This drop is full at \$\{DROP_MAX\} videos\. Launch it, then drop the other/.test(DB))
}

// ── One brand for the whole batch (Seb, 2026-12-27: "drop videos in a box,
// pick a brand and send videos to that brand") ─────────────────────────────
{
  const P = read('components/labs/DropTrybePicker.tsx'), TH = read('components/labs/DropThumb.tsx'), TOUR = read('lib/tours/trybe-b.ts')
  check('videos are dropped into a box, or chosen, many at once', /onDrop: \(e: DragEvent<HTMLElement>\) => \{ e\.preventDefault\(\); setOver\(false\); onFiles\(e\.dataTransfer\.files\) \}/.test(U) && /Drop your videos here/.test(U) && /accept="video\/\*" multiple/.test(U))
  check('a dropped file that is not a video is said, not silently dropped', /files are not videos, so they were left out/.test(U))
  check('one pick per batch: the picker is the batch\u2019s, shown once, in plural words', /<DropTrybePicker plural brands=\{brands\} brandsError=\{brandsError\} value=\{b\.choice\} preferProduct=\{b\.prefer\} onChange=\{\(c\) => markBatch\(b\.id, \{ choice: c, \.\.\.\(c\.brandId !== b\.choice\.brandId \? \{ prefer: undefined \} : \{\}\) \}\)\} \/>/.test(U) && (U.match(/<DropTrybePicker/g) || []).length === 1 && /plural \? 'Pick the brand these videos are for'/.test(P))
  check('Send copies the batch\u2019s pick onto every video in it, still uploading or uploaded', /v\.batch === b\.id && \(v\.stage === 'uploading' \|\| v\.stage === 'ready'\) \? \{ \.\.\.v, queued: true, choice: b\.choice, note: null \}/.test(U) && /markBatch\(b\.id, \{ launched: true \}\)/.test(U))
  check('a video still uploading at Send goes the moment it is done, without a second press', /if \(vids\.some\(\(v\) => v\.queued && v\.stage === 'ready' && v\.url\)\) void sendAll\(\)/.test(U) && /\}, \[vids, sending, canSend\]\)/.test(U))
  check('a send never runs twice at once, and a sent video leaves the queue', /if \(sendingRef\.current\) return/.test(U) && /mark\(v\.key, \{ queued: false, stage: 'sending'/.test(U))
  check('the button names the count and the brand, and says what is still uploading', /`Send \$\{going\} \$\{going === 1 \? 'video' : 'videos'\} to \$\{brand \|\| 'TRYBE'\}`/.test(U) && /still uploading\. \$\{stillUp === 1 \? 'It goes as soon as it is' : 'They go as soon as they are'\} done\./.test(U))
  check('a record refused puts its videos back to Not sent yet, with a button to send them again', /Send the \{unsent\} not sent again/.test(U) && /v\.batch === batchId && v\.stage === 'ready' && !v\.queued \? \{ \.\.\.v, queued: true, note: null \}/.test(U))
  check('a failed video\u2019s reason is written under the tiles, with Try this one again', /v\.stage === 'failed' && v\.url && v\.itemId && \(/.test(U) && /onClick=\{\(\) => void retry\(v\)\}/.test(U))
  check('This week is ticked once per batch TRYBE took, not once per video', /Array\.from\(new Set\(took\)\)\.forEach\(\(id\) => \{ void tickWeek\(id\) \}\)/.test(U) && /if \(!b \|\| b\.week \|\| ticking\.current\.has\(batchId\)\) return/.test(U) && !/tickSubmitted\(v\.choice\)/.test(U))
  check('after Send the batch says how many are in the brand\u2019s review, and the next batch starts empty', /in \$\{brand\}\\u2019s review\./.test(U) && /Start the next batch/.test(U) && /const newBatch = \(\): Batch => \(\{ id: crypto\.randomUUID\(\), choice: emptyChoice\(\), launched: false, week: null \}\)/.test(U))
  check('the preview tile fills its grid cell', /size === 'fill'\n    \? \(vertical \? 'aspect-\[9\/16\] w-full' : 'aspect-video w-full'\)/.test(TH))
  check('the tour points at the drop box and the one pick', /target: \['upl-add'\], title: 'Drop your videos'/.test(TOUR) && /target: \['upl-pick'\], title: 'Pick the brand once'/.test(TOUR) && /data-tour="upl-pick"/.test(U))
}

// ── House style ──────────────────────────────────────────────────────────────
const copy = (U.match(/"[^"]{12,}"|>[^<>{}\n]{12,}</g) ?? []).join(' ')
check('no dashes in anything a creator reads', !/[–—]| - /.test(copy), (copy.match(/[–—]| - /g) ?? []).slice(0, 3))
check('no year typed into the copy', !/\b20\d\d\b/.test(copy))

if (fails.length) {
  console.error(`\n❌ trybe-upload: ${fails.length} failure(s)\n`)
  for (const f of fails) console.error(`   • ${f}`)
  process.exit(1)
}
console.log('✅ trybe-upload: Upload videos sends through Drop’s own send, makes its own drop, and every card says where its video actually got to')
