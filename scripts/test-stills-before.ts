// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE STILLS BEFORE THE RENDER, IN THE APP (Seb, 2026-11-29: "Check the
// stills before, like my local editor does"). Before a shoot sheet video is
// made, the video server makes a still at every title and at the CTA from the
// render's own pieces (ingest-service/test-stills.js), MVP looks at the sheet
// as a viewer, fixes what a make can fix, draws the titles again and looks
// again, up to three looks, then makes the video once. Each look is said and
// linked, and a look that could not be made never reads as a pass.

import { readFileSync } from 'node:fs'
import { stillsWords, nextFix, LOOK_ROUNDS, STILLS_BUDGET_MS, STILL_ROUND_MS, type StillRound } from '../lib/studio-learned'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

// ── Said as it happened ───────────────────────────────────────────────────────
const sheet = 'https://x/u/edit-stills-1.jpg'
check('no stills, nothing said', stillsWords(undefined) === '' && stillsWords([]) === '')
check('one look that works', stillsWords([{ round: 1, made: true, sheet, pass: true, problems: [] }]) === ' Stills checked before the render, 1 look: look 1: it works.')
const fixed: StillRound[] = [{ round: 1, made: true, sheet, pass: false, problems: ['The offer is hard to read'], fixed: ['offerBig'] }, { round: 2, made: true, sheet, pass: true, problems: [] }]
check('a look that found something says what and what was fixed, then the next look', stillsWords(fixed) === ' Stills checked before the render, 2 looks: look 1: The offer is hard to read, fixed (the offer bolder). look 2: it works.', stillsWords(fixed))
check('a problem no make fixes is said as such', /nothing a make can fix/.test(stillsWords([{ round: 1, made: true, sheet, pass: false, problems: ['The body never answers the hook'] }])))
check('a look MVP could not look at never reads as a pass', /look 1: MVP could not look at it/.test(stillsWords([{ round: 1, made: true, sheet, pass: null }])) && !/it works/.test(stillsWords([{ round: 1, made: true, sheet, pass: null }])))
check('stills that could not be made are counted', /2 stills could not be made/.test(stillsWords([{ round: 1, made: true, sheet, pass: true, missed: [1, 2] }])))
check('no sheet at all says the finished video is checked instead', stillsWords([{ round: 1, made: false, why: 'the video server is being updated' }]) === ' The stills could not be made before the render (the video server is being updated), so they were checked on the finished video instead.')
check('a later look cut short for time is said, and not counted as a look', /1 look: look 1: [^.]*\. look 2: not made \(out of time/.test(stillsWords([{ round: 1, made: true, sheet, pass: false, problems: ['The title covers her face'], fixed: ['lower'] }, { round: 2, made: false, why: 'out of time for another look; the finished video is checked instead' }])))
check('three looks at most, a round only when a whole one fits', LOOK_ROUNDS === 3 && STILLS_BUDGET_MS <= 150_000 && STILL_ROUND_MS <= STILLS_BUDGET_MS / 2)
const r1 = nextFix(undefined, ['The offer is too small'])
check('the fixes of the stills carry into the make and its rounds', !!r1 && nextFix(r1.fix, ['The offer still does not read']) === null)

// ── Wired before the render ───────────────────────────────────────────────────
const SRV = read('lib/review-edit-server.ts')
const mk = SRV.slice(SRV.indexOf('export async function startMaking'), SRV.indexOf('// ── CLIP FIRST'))
check('the stills are made and looked at before the video is sent to be made', mk.indexOf("videoServer<{ sheet?: string; at?: number[]; missed?: number[] }>('/stills'") > 0 && mk.indexOf("'/stills'") < mk.indexOf("voiceover ? '/render-voiceover' : '/render-edit'") && mk.indexOf('watchAsViewer({ sheetUrl: r.data.sheet') < mk.indexOf("'/render-voiceover'"))
check('each look is fixed and drawn again before the next one', /const next = v && !v\.pass \? nextFix\(fix, v\.problems\) : null/.test(mk) && /fix = next\.fix\n\s*frame = await framePics\(fix\)/.test(mk) && /for \(let round = 1; round <= LOOK_ROUNDS; round\+\+\)/.test(mk))
check('the stills show what the render lays: the same pictures, logo, title, plan, captions, look and grade', /pictures: \[\.\.\.ownPictures, \.\.\.calloutPics, \.\.\.frame\]/.test(mk) && /calloutPics\.push\(\.\.\.frame\)/.test(mk) && /pictures: \[\.\.\.ownPictures, \.\.\.calloutPics\],/.test(mk) && /logo: logoSpec,\n\s*title: titleSpec,/.test(mk) && /logo: logoSpec, title: titleSpec/.test(mk) && /plan: voPlan, labelStyle: look\.id/.test(mk) && /plan: voPlan, \.\.\.\(row\.info\?\.joined\?\.k != null/.test(mk) && /words: spec\.words, zooms: spec\.zooms/.test(mk) && /captionStyle: look\.caption, grade: kitMix \? \(kitMix\.grade === 'none' \? undefined : kitMix\.grade\) : look\.grade/.test(mk))
check('the fixes reach every title: the accents, the offer card and the end cue', /drawAccent\(a, look, \{ big: !!fix\?\.offerBig, small: !!fix\?\.smaller \}\)/.test(mk) && /lower: !!fix\?\.lower/.test(mk) && /fix\?\.offerBig \? \{ look: 'highlight' as const, color: 'yellow' as const \}/.test(mk) && /size: fix\?\.smaller \? 'small' : 'medium'/.test(mk))
check('a look only starts when a whole round still fits', /if \(round > 1 && Date\.now\(\) - started > STILLS_BUDGET_MS - STILL_ROUND_MS\)/.test(mk) && /'\/stills', \{ \.\.\.base, pictures: [^\n]*\}, STILL_ROUND_MS\)/.test(mk))
check('a video server without stills yet is said, and the video is still made', /r\.status === 404 \? 'the video server is being updated'/.test(mk) && /break \}/.test(mk))
check('the stills and the fix are kept on the video before it is sent', mk.indexOf('info = { ...info, joined: { ...jn, fix, ...(canStill ? { stills } : {}) } }') > 0 && mk.indexOf('info = { ...info, joined: { ...jn, fix') < mk.indexOf('await set(db, row.id, { info: { ...info, placed } })'))
check('the creator sees which look MVP is on, and when it is done', /Checking the stills before the render \(look \$\{round\} of \$\{LOOK_ROUNDS\}\)/.test(mk) && /Stills checked \(/.test(mk))
check('last make’s sheets are removed, so they do not pile up', /oldSheets/.test(mk) && /storage\.from\(EDIT_BUCKET\)\.remove\(oldSheets\)/.test(mk))
check('talking to camera gets stills too, its take and B-roll in one file or several', /const canStill = !!jn && !!look && \(voiceover \? !!src\.broll : !!jn\.talking\)/.test(mk) && /joined\(src\.review\) \? \{ mainParts: src\.review\.parts \} : \{ mainUrl: src\.review\.url, mainAuth: src\.review\.auth \}/.test(mk) && /joined\(brollNow\) \? \{ brollParts: brollNow\.parts \}/.test(mk) && /inserts: spec\.inserts/.test(mk))
check('the finished video’s report says each look of the stills', /\$\{stillsWords\(info\.joined\?\.stills\)\}\$\{viewer\}/.test(SRV))
const RT = read('app/api/review-edit/route.ts'), VID = read('components/labs/TrybeStudioVideos.tsx')
check('each look’s sheet is linked on the video, amber when that look found something', /stills: \(r\.info\.joined\.stills \?\? \[\]\)\.map/.test(RT) && />Stills \{s\.round\}<\/a>/.test(VID) && /color: s\.pass === true \? ACCENT : AMBER/.test(VID))

if (failures.length) { console.error(`stills before: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('stills before: made from the render’s own pieces, looked at, fixed and looked at again up to three times, then made once')
