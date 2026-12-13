// THE REVIEW EDITOR, EASIER (Seb, 2026-12-13: "make it easier to understand
// as far as editing the look, easier to add shots, and a little box of a
// prompt... have MVP use that prompt to create the video as well with the
// shots"). Three parts:
//   1. Your idea for this video: kept on the video, given to the planner that
//      decides the cuts, the B-roll, the zooms and the title, and what MVP did
//      with it said back on the card (lib/video-idea).
//   2. The look one part at a time: tiles that say how each part is set now,
//      only the picked part below, and Change beside each summary line
//      (lib/look-parts).
//   3. Shots: drop files on the take boxes, each B-roll file's first frame on
//      the list, and more B-roll added to a video already made (add_broll).
import { readFileSync } from 'node:fs'
import { cleanIdea, ideaOf, ideaPart, ideaWords, IDEA_MAX, IDEA_RULES } from '../lib/video-idea'
import { lookParts, shownPart } from '../lib/look-parts'
import { cleanSettings, DEFAULT_SETTINGS, type EditSettings } from '../lib/review-edit'
import { moreBrollSrc, MAX_TAKE_FILES, type Src } from '../lib/review-edit-server'

const fails: string[] = []
let n = 0
function check(name: string, ok: boolean, detail?: unknown) {
  n++
  if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`)
}
const read = (p: string) => readFileSync(p, 'utf8')

// ── 1. The idea, as kept ──────────────────────────────────────────────────────
check('no idea is no idea', cleanIdea('') === null && cleanIdea('   \n ') === null && cleanIdea(undefined) === null && cleanIdea(42) === null && cleanIdea({ idea: 'x' }) === null)
check('the idea is kept as typed, spaces tidied', cleanIdea('  Open on the lid.   Keep it short. ') === 'Open on the lid. Keep it short.')
check('its lines stay, blank runs close up', cleanIdea('Open on the lid.\n\n\n\nTitle: Worth it?') === 'Open on the lid.\n\nTitle: Worth it?')
check('control characters go', cleanIdea('Open\u0000 on\u0007 the lid') === 'Open on the lid')
check('never longer than IDEA_MAX', (cleanIdea('x'.repeat(2000)) ?? '').length === IDEA_MAX && IDEA_MAX === 600)
check('read off the video', ideaOf({ idea: ' Keep the price part ' }) === 'Keep the price part' && ideaOf(null) === null && ideaOf({}) === null)
check('put before the planner as the creator’s words', ideaPart('Keep the price part').startsWith('THE CREATOR\'S IDEA FOR THIS VIDEO') && ideaPart('Keep the price part').includes('Keep the price part') && ideaPart('') === '' && ideaPart(null) === '')
check('the rules ask for "followed" in the reply', /"followed" \(a field of the JSON reply\)/.test(IDEA_RULES))
check('the rules keep it to what was filmed', /never invent words/.test(IDEA_RULES) && /never put a B-roll shot over a line it does not fit/.test(IDEA_RULES) && /cannot add music, a voiceover, new footage/.test(IDEA_RULES))
check('the rules say what it cannot do, and to say so', /anything in it you could not do and why/.test(IDEA_RULES) && /Captions, the logo and how the title looks are set in the creator\\?'s look/.test(IDEA_RULES))
check('the rules carry no dashes', !/[–—]|\s-\s/.test(IDEA_RULES))

// ── What the card says ────────────────────────────────────────────────────────
check('no idea, nothing on the card', ideaWords({ idea: null, followed: 'x', read: true, reading: false }) === null)
const waiting = ideaWords({ idea: 'Keep it short', followed: null, read: false, reading: true })
check('still to be read says so, never as followed', !!waiting && !waiting.said && /when it reads your takes/.test(waiting.result))
const stale = ideaWords({ idea: 'Keep it short', followed: 'Old answer', read: true, reading: true })
check('being read again does not show the last answer', !!stale && !stale.said && stale.result !== 'Old answer')
const done = ideaWords({ idea: 'Keep it short', followed: 'You asked for under a minute, so the two retakes and the unboxing went.', read: true, reading: false })
check('read: what MVP did with it, in its words', !!done && done.said && done.result.startsWith('You asked for under a minute'))
const silent = ideaWords({ idea: 'Keep it short', followed: '', read: true, reading: false })
check('read without an answer is said as that, not as followed', !!silent && !silent.said && /did not say what it changed/.test(silent.result))

// ── The planner ───────────────────────────────────────────────────────────────
const PLAN = read('lib/review-edit-plan.ts')
check('the planner takes the idea', /idea\?: string \| null \}\): Promise<Plan>/.test(PLAN))
check('the idea sits before what was said', /\$\{idea\}WHAT THEY SAID:/.test(PLAN) && /const idea = ideaPart\(o\.idea\)/.test(PLAN))
check('its rules are added only with an idea, so other videos are planned as before', /\+ \(idea \? `\\n\$\{IDEA_RULES\}` : ''\)/.test(PLAN))
check('the plan’s shape asks for "followed" only with an idea', /schema: idea \? IDEA_PLAN_SCHEMA : PLAN_SCHEMA/.test(PLAN) && /required: \[\.\.\.PLAN_SCHEMA\.required, 'followed'\]/.test(PLAN))
check('"followed" is kept from both planners, dashes taken out', /const followedOf = \(raw: Record<string, unknown> \| null\) => \(idea && raw \? noDash\(raw\.followed, 400\) : ''\)/.test(PLAN) && (PLAN.match(/followedOf\(raw\)/g) || []).length === 2)
check('the plan has a place for it', /followed\?: string/.test(read('lib/review-edit.ts')))
const SERVER = read('lib/review-edit-server.ts')
check('the reading gives the planner the video’s idea', /longTake: !!lt, idea: ideaOf\(row\.info\) \}\)/.test(SERVER))
check('the reading keeps the idea on the video when it writes what it read', /\.\.\.\(ideaOf\(row\.info\) \? \{ idea: ideaOf\(row\.info\)! \} : \{\}\)/.test(SERVER))

// ── The route ─────────────────────────────────────────────────────────────────
const R = read('app/api/review-edit/route.ts')
check('an added video keeps its idea', /const idea = cleanIdea\(body\.idea\)/.test(R) && /\.\.\.\(Object\.keys\(info\)\.length \? \{ info \} : \{\}\)/.test(R) && /\.\.\.\(studio\?\.voiceover \? \{ voiceover: true \} : \{\}\), \.\.\.\(idea \? \{ idea \} : \{\}\)/.test(R))
check('cut it again takes a new idea, and an empty one takes it off', /const ideaNow = 'idea' in body \? cleanIdea\(body\.idea\) : ideaOf\(row\.info\)/.test(R) && /const info = \{ \.\.\.rest, \.\.\.\(ideaNow \? \{ idea: ideaNow \} : \{\}\) \}/.test(R))
check('the card is sent the idea, what MVP did with it, and whether it was read', /idea: ideaOf\(r\.info\), followed: r\.plan\?\.followed \?\? null, planned: !!r\.plan,/.test(R))

// ── 2. The look one part at a time ────────────────────────────────────────────
const base = cleanSettings(DEFAULT_SETTINGS)
const keys = (s: EditSettings, k: Parameters<typeof lookParts>[1]) => lookParts(s, k).map((p) => p.key).join(',')
check('your look has five parts', keys(base, null) === 'editing,logo,title,callouts,pictures')
check('a review has the same five', keys(base, 'review') === 'editing,logo,title,callouts,pictures')
check('a TRYBE ad has no logo part', keys(base, 'trybe') === 'editing,title,callouts,pictures')
check('an ad calls its title the hook', lookParts(base, 'trybe').find((p) => p.key === 'title')?.name === 'Hook on screen')
const partState = (s: EditSettings, k: string, kind: Parameters<typeof lookParts>[1] = null) => lookParts(s, kind).find((p) => p.key === k)?.state
check('no logo yet says None added', partState({ ...base, logo: null }, 'logo') === 'None added')
const logo = { url: 'https://x/logo.png', position: 'upper-left' as const, on: true, opacity: 1, size: 'medium' as const, when: 'whole' as const, seconds: 5 }
check('a logo on says where', partState({ ...base, logo }, 'logo') === 'Top left', partState({ ...base, logo }, 'logo'))
check('a logo off says Off', partState({ ...base, logo: { ...logo, on: false } }, 'logo') === 'Off')
check('a title off says Off', partState({ ...base, title: { ...base.title, on: false } }, 'title') === 'Off')
check('an empty title says MVP writes it', partState({ ...base, title: { ...base.title, on: true, text: '' } }, 'title') === 'Written by MVP')
check('a typed title is quoted, a long one shortened', partState({ ...base, title: { ...base.title, on: true, text: 'Worth it?' } }, 'title') === '“Worth it?”'
  && (partState({ ...base, title: { ...base.title, on: true, text: 'This is the best camping lantern I have ever owned' } }, 'title') ?? '').length <= 24)
check('pictures say how many are on', partState({ ...base, pictures: [] }, 'pictures') === 'None'
  && partState({ ...base, pictures: [{ url: 'a', on: true, position: 'lower-right', size: 'medium', opacity: 1, when: 'whole', seconds: 5, say: '' }, { url: 'b', on: false, position: 'lower-right', size: 'medium', opacity: 1, when: 'whole', seconds: 5, say: '' }] }, 'pictures') === '1 on')
check('editing lists what is on', partState({ ...base, broll: true, smoothCuts: true, zooms: false, color: true, captions: false }, 'editing', 'review') === 'B-roll, smooth cuts, colour boost')
check('editing with everything off says so', partState({ ...base, broll: false, smoothCuts: false, zooms: false, color: false, captions: false }, 'editing', 'review') === 'Plain cuts only')
check('captions are only listed where they go on', /captions on ads/.test(partState({ ...base, captions: true }, 'editing', null) ?? '') && !/captions/.test(partState({ ...base, captions: true }, 'editing', 'review') ?? ''))
check('the part asked for opens; one an ad has not falls back to Editing', shownPart(lookParts(base, null), 'logo') === 'logo' && shownPart(lookParts(base, 'trybe'), 'logo') === 'editing' && shownPart(lookParts(base, null), undefined) === 'editing')

const E = read('components/review-editor/ReviewEditor.tsx')
check('the look shows tiles for its parts, each with how it is set', /role="tablist" aria-label="The parts of the look"/.test(E) && /\{parts\.map\(\(p\) => \(/.test(E) && /title=\{p\.state\}>\{p\.state\}<\/span>/.test(E))
check('only the picked part is shown', ["part === 'editing' &&", "!ad && part === 'logo' &&", "part === 'title' &&", "part === 'callouts' &&", "part === 'pictures' &&"].every((x) => E.includes(x)))
check('each part says what it is for in plain words', /How MVP cuts your take and moves the picture/.test(E) && /Your logo in a corner of the video/.test(E) && /Words on screen at the start/.test(E) && /Short feature names, like “Folds flat”/.test(E))
check('each summary line has Change, opening the editor on that part', /onClick=\{\(\) => \{ setLookPart\(l\.part\); setLookOpen\(true\) \}\}/.test(E) && /start=\{lookPart\}/.test(E) && /part: 'callouts'/.test(E))

// ── 1b. The idea box on the page ──────────────────────────────────────────────
check('One video has the idea box, as long as MVP keeps', /Your idea for this video <span/.test(E) && /setIdea\(ev\.target\.value\.slice\(0, IDEA_MAX\)\)/.test(E))
check('the idea is sent only when typed, and cleared after', /\.\.\.\(idea\.trim\(\) \? \{ idea \} : \{\}\) \}\)/.test(E) && /setCallouts\(\[\]\); setIdea\(''\)/.test(E))
check('the box says what MVP does with it and what it cannot', /MVP follows it when it picks what to keep, where each B-roll shot goes, the zooms and the title\. It works with what you filmed: it cannot add footage, music or a voiceover\./.test(E))
check('the card shows the idea and what MVP did with it', /const iw = ideaWords\(\{ idea: e\.idea \?\? null, followed: e\.followed, read: !!e\.planned, reading: e\.status === 'queued' \|\| e\.status === 'reading' \}\)/.test(E) && /What MVP did with it:/.test(E))
check('the idea can be changed on the card, and goes with Cut it again', /action: 'reread', id: e\.id, idea: ideaIn/.test(E) && /'Cut it again with your idea'/.test(E) && /Cut it again from the start/.test(E))
const BC = read('components/review-editor/BatchCheck.tsx')
check('each video in a batch has its idea too', /change\(i, \{ idea: e\.target\.value\.slice\(0, IDEA_MAX\) \}\)/.test(BC))
check('both batches send it', [read('components/review-editor/DriveBatch.tsx'), read('components/review-editor/ComputerBatch.tsx')].every((x) => /settings: look, \.\.\.\(v\.idea\?\.trim\(\) \? \{ idea: v\.idea \} : \{\}\)/.test(x)))

// ── 3. Shots ──────────────────────────────────────────────────────────────────
check('files can be dropped on both take boxes', /\{\.\.\.dropZone\(which\)\}/.test(E) && /\{\.\.\.dropZone\('broll'\)\}/.test(E) && /onDrop: \(ev: React\.DragEvent\) => dropped\(ev, which\)/.test(E))
check('a drop takes videos only and says what it left out', /const videos = all\.filter\(\(f\) => f\.type\.startsWith\('video\/'\)\)/.test(E) && /not a video and \$\{/.test(E))
check('several dropped on the talking take box is said, not quietly used', /One talking take here\. For a take in several files, use A batch from this computer\./.test(E))
check('a computer B-roll file shows its first frame', /preview: file\.type\.startsWith\('video\/'\) \? URL\.createObjectURL\(file\) : undefined/.test(E) && /src=\{`\$\{u\.preview\}#t=0\.5`\}/.test(E))
check('the frames are let go when files leave the list', /dropPreviews\(\[u\]\)/.test(E) && /dropPreviews\(brolls\); setBrolls\(\[\]\)/.test(E) && /dropPreviews\(brolls\)\n/.test(E) && /URL\.revokeObjectURL\(it\.preview\)/.test(E))
check('the B-roll box says what B-roll is', /Your B-roll shots <span/.test(E) && /the product on its own, up to \{MAX_FILES\} files/.test(E))

// More B-roll on a made video
const has = (n: number): Src | null => (n === 0 ? null : { kind: 'upload', url: 'u0', path: 'p0', name: 'B1.mp4', ...(n > 1 ? { more: Array.from({ length: n - 1 }, (_, i) => ({ kind: 'upload' as const, url: `u${i + 1}`, path: `p${i + 1}`, name: `B${i + 2}.mp4` })) } : {}) })
const one = moreBrollSrc(null, { kind: 'drive', fileId: 'd1', name: 'Lid.mp4' })
check('a video with no B-roll gets its first file', one.ok && one.added === 1 && one.files === 1 && !('more' in (one.ok ? one.src : {})))
const two = moreBrollSrc(has(2), { kind: 'drive', fileId: 'd1', name: 'Lid.mp4', more: [{ kind: 'upload', url: 'n', path: 'pn', name: 'Fold.mp4' }] })
check('new files go after the ones it has, in order', two.ok && two.files === 4 && two.added === 2 && two.src.kind === 'upload' && (two.src.more ?? []).map((f) => f.name).join(',') === 'B2.mp4,Lid.mp4,Fold.mp4')
check('no file carries a list of its own', two.ok && (two.src.more ?? []).every((f) => !('more' in f)))
const full = moreBrollSrc(has(MAX_TAKE_FILES - 1), { kind: 'drive', fileId: 'a', name: 'A', more: [{ kind: 'drive', fileId: 'b', name: 'B' }] })
check('never past the most one video takes, said with how many fit', !full.ok && /up to 6 B-roll files, and this one has 5\. Add up to 1 more\./.test(full.ok ? '' : full.error))
const again = moreBrollSrc(has(2), { kind: 'upload', url: 'u1', path: 'p1', name: 'B2.mp4' })
check('a file it already has is said by name', !again.ok && /B2\.mp4 is already this video’s B-roll\./.test(again.ok ? '' : again.error))
const twiceNew = moreBrollSrc(null, { kind: 'drive', fileId: 'x', name: 'X.mp4', more: [{ kind: 'drive', fileId: 'x', name: 'X.mp4' }] })
check('the same new file twice is said', !twiceNew.ok)
check('the route adds it and reads the video again, keeping its look and idea', /if \(action === 'add_broll'\) \{/.test(R) && /const merged = moreBrollSrc\(row\.broll_src, got\)/.test(R) && /update\(\{ broll_src: merged\.src, status: 'queued', attempts: 0/.test(R) && !/add_broll[\s\S]{0,2500}settings:/.test(R.slice(R.indexOf("action === 'add_broll'"), R.indexOf("action === 'add_broll'") + 2600)))
check('not on a Video Builder video, not once its takes are deleted, not while it is worked on', (() => { const a = R.slice(R.indexOf("if (action === 'add_broll')"), R.indexOf("if (action === 'add_broll')") + 1400); return /row\.studio_brand_id \|\| row\.info\?\.joined \|\| row\.info\?\.voiceover/.test(a) && /row\.raw_deleted_at && hasUpload\(row\)/.test(a) && /\['reading', 'making'\]\.includes\(row\.status\) && !stuck/.test(a) && /stillOnServer\(row\)/.test(a) && /spendGate\(/.test(a) })())
check('each new file is checked the way an added take is', /const got = await src\(body\.broll\)/.test(R) && R.indexOf('const src = async') < R.indexOf("if (action === 'add' || action === 'studio_set'"))
const MB = read('components/review-editor/MoreBroll.tsx')
check('the card offers Add more B-roll', /\{e\.hasBroll \? 'Add more B-roll' : 'Add B-roll'\}/.test(E) && /<MoreBroll id=\{e\.id\} has=\{e\.files\?\.broll\.length \?\? \(e\.hasBroll \? 1 : 0\)\}/.test(E))
check('its box takes drops, the computer and Drive, several at once', /onDrop=\{\(ev\) => \{/.test(MB) && /<input type="file" accept="video\/\*" multiple/.test(MB) && /pickVideosFromDrive\(/.test(MB))
check('it sends one take, the first then the rest', /action: 'add_broll', id, broll: \{ \.\.\.asTake\(good\[0\]\), \.\.\.\(good\.length > 1 \? \{ more: good\.slice\(1\)\.map\(asTake\) \} : \{\}\) \}/.test(MB))
check('a file that did not come stops it and says so', /disabled=\{!good\.length \|\| uploading \|\| bad \|\| sending\}/.test(MB) && /A file did not come in\. Take it out, or add it again\./.test(MB))
check('a video with all its B-roll files says so', /This video already has \{MAX_FILES\} B-roll files/.test(MB))
check('the result says what happens next', /MVP reads it again with all \$\{d\.files\} B-roll files and cuts it afresh\./.test(MB))

// ── Words ─────────────────────────────────────────────────────────────────────
const shown = (src: string) => { const c = src.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '').replace(/\$\{[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, ' '); return [...c.matchAll(/'([^'\n]*)'|`([^`\n]*)`|>([^<>{}\n]+)</g)].map((m) => m[1] ?? m[2] ?? m[3] ?? '').join('\n') }
for (const [name, src] of [['MoreBroll', MB], ['video-idea', read('lib/video-idea.ts')], ['look-parts', read('lib/look-parts.ts')]] as const) {
  check(`${name}: no em or en dashes, no spaced hyphens`, !/[–—]/.test(shown(src)) && !/\s-\s[A-Za-z]/.test(shown(src)))
}

if (fails.length) { console.error(`✗ ${fails.length} of ${n} failed:\n  ${fails.join('\n  ')}`); process.exit(1) }
console.log(`✓ the Review Editor's idea box, look parts and B-roll adding: ${n} checks pass`)
