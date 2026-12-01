// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// YOUR OWN TAKES (Seb, 2026-12-01: "what if it said brand and click on the
// product and then just upload their own video without having MVP creating
// the script or the hooks ... could MVP, without a script created by MVP, be
// able to understand those takes and create videos from the ground up?").
// After the product, the Video Builder asks how the videos are being made:
// your own takes go straight to Make, as many at once as you filmed, each
// heard and sorted into hooks, bodies and endings with no script; or MVP's
// scripts first, as before.

import { readFileSync } from 'node:fs'
import { splitVoice, needsMeaning } from '../lib/voice-split'

const failures: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) failures.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')

// ── no script: the recording is read by what is said ──
const none = splitVoice([], null)
check('with no script, nothing is matched to lines, so the meaning reader runs', none.how !== 'scripts' && needsMeaning(none, []))
const API = read('app/api/labs/trybe-studio/route.ts')
check('the splitter falls back to meaning, then shape, with or without scripts', /const meaning = needsMeaning\(first, words\) \? await splitByMeaning\(\{ words, scripts: project\.scripts as ModularScripts \| null/.test(API) && /const split = pickSplit\(first, meaning, words, duration\)/.test(API))

// ── the steps ──
const S = read('components/labs/TrybeStudio.tsx')
check('picking the product no longer jumps to the rules', !/setProject\(j\.project as BuilderProject\)\s*setStep\('rules'\)/.test(S))
check('the product step asks how the videos are being made', /how are you making these videos\?/.test(S) && /I filmed my own takes/.test(S) && /Upload them, no script needed\./.test(S))
check('your own takes: how you filmed, saved, then straight to Make', /onClick=\{\(\) => void ownTakes\('talking'\)\}/.test(S) && /onClick=\{\(\) => void ownTakes\('voiceover'\)\}/.test(S) && /action: 'video_type', projectId: project\.id, videoType/.test(S) && /setProject\(j\.project as BuilderProject\)\s*setStep\('make'\)/.test(S))
check('or MVP’s scripts first, or the ones it already wrote', /setStep\(project\.scripts \? 'scripts' : 'rules'\)/.test(S) && /Have MVP write the scripts/.test(S) && /Use the scripts MVP wrote/.test(S))
check('one main choice on the product step, no Next beside it', /step !== 'product' && \(stepDone/.test(S))
check('a save that fails is said', /MVP could not save how you filmed: \{typeErr\}/.test(S))
check('the set’s video type is saved on its own', /if \(action === 'video_type'\) \{/.test(API) && /action === 'video_type'\) return projectAction/.test(API))

// ── as many takes as you filmed ──
const M = read('components/labs/StudioMixer.tsx')
check('several takes at once, each heard in turn', /<input type="file" multiple accept=\{voiceover \? 'audio/.test(M) && /for \(let i = 0; i < files\.length && !gone\.current; i\+\+\)/.test(M) && /const r = await splitFile\(f, many \?/.test(M))
check('each take said on its own, a bad one never hiding the good ones', /said\.push\(many \? \{ \.\.\.r, text: `\$\{f\.name\}: \$\{r\.text\}` \} : r\)/.test(M) && /whitespace-pre-line/.test(M))
check('a set with no MVP script asks for your takes, said plainly', /!hasScripts \? \(voiceover \? 'Add your recordings' : 'Add your takes'\)/.test(M) && /No MVP script needed\. Add every/.test(M) && /hasScripts=\{!!project\?\.scripts\}/.test(read('components/labs/TrybeStudioVideos.tsx')))
check('without the rules read, the video says it cannot be checked, and where to read them', /cannot be checked against them\. Open the Rules step to read them\./.test(read('components/labs/TrybeStudioVideos.tsx')))

if (failures.length) { console.error(`video builder own takes: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('video builder own takes: brand, product, your own takes, no MVP script needed, each take heard and sorted into hooks, bodies and endings')
