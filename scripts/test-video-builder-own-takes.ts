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
check('the splitter falls back to meaning, then shape, with or without scripts', /const meaning = needsMeaning\(first, words\) \? await splitByMeaning\(\{ words, scripts: project\.scripts as ModularScripts \| null/.test(API) && /const split = pickSplit\(first, meaning\?\.result \?\? null, words, duration, meaning && !meaning\.result \? meaning\.why : undefined\)/.test(API))

// ── the steps ──
const S = read('components/labs/TrybeStudio.tsx')
check('picking the product no longer jumps to the rules', !/setProject\(j\.project as BuilderProject\)\s*setStep\('rules'\)/.test(S))
check('the product step asks how the videos are being made', /how are you making these videos\?/.test(S) && /I filmed my own takes/.test(S) && /Upload them, no script needed\./.test(S))
check('your own takes: how you filmed, saved, then the brand\u2019s rules, then Make, with no Scripts between', /onClick=\{\(\) => void ownTakes\('talking'\)\}/.test(S) && /onClick=\{\(\) => void ownTakes\('voiceover'\)\}/.test(S) && /action: 'video_type', projectId: project\.id, videoType/.test(S) && /setOwnPath\(true\)\s*setStep\('rules'\)/.test(S) && /const next = ownPath && step === 'rules' \? byId\('make'\) : STEPS\[idx \+ 1\]/.test(S) && /const prev = ownPath && step === 'make' \? byId\('rules'\) : STEPS\[idx - 1\]/.test(S))
check('or MVP’s scripts first, or the ones it already wrote', /setStep\(project\.scripts \? 'scripts' : 'rules'\)/.test(S) && /Have MVP write the scripts/.test(S) && /Use the scripts MVP wrote/.test(S))
check('one main choice on the product step, no Next beside it', /step !== 'product' && !rulesBusy && \(stepDone/.test(S))
check('a save that fails is said', /MVP could not save how you filmed: \{typeErr\}/.test(S))
check('the set’s video type is saved on its own', /if \(action === 'video_type'\) \{/.test(API) && /action === 'video_type'\) return projectAction/.test(API))

// ── as many takes as you filmed ──
const M = read('components/labs/StudioMixer.tsx')
check('several takes at once, each heard in turn', /<input type="file" multiple accept=\{VOICE_ACCEPT\}/.test(M) && /for \(let i = 0; i < files\.length && !gone\.current; i\+\+\)/.test(M) && /const r = await splitFile\(f, many \?/.test(M))
check('each take said on its own, a bad one never hiding the good ones', /said\.push\(many \? \{ \.\.\.r, text: `\$\{f\.name\}: \$\{r\.text\}` \} : r\)/.test(M) && /whitespace-pre-line/.test(M))
check('a set with no MVP script asks for your takes, said plainly', /!hasScripts \? \(voiceover \? 'Add your recordings' : 'Add your takes'\)/.test(M) && /No MVP script needed\. Add every/.test(M) && /hasScripts=\{!!project\?\.scripts\}/.test(read('components/labs/TrybeStudioVideos.tsx')))
// ── the brand's rules, always (Seb, 2026-12-01: "brand rules and briefs are important notes that users should always have") ──
const RU = read('components/labs/TrybeStudioRules.tsx')
check('the rules are read on their own: the brief, then the chat, then the do\u2019s and don\u2019ts written, no button needed', /await readBrief\(had\)/.test(RU) && /if \(canRead \|\| !latest\.current\?\.sources\.some\(\(s\) => s\.kind === 'chat'\)\) await readChat\(true\)/.test(RU) && /if \(readable\.length && \(!now\?\.sheet \|\| newer\)\) await run\('build', \{ action: 'build' \}, 200_000\)/.test(RU))
check('written again when something new was read since, never over your own changes', /const newer = !!now\?\.sheet && !now\.editedAt && !!now\.builtAt/.test(RU))
check('a brand that never wrote is a note, not a red error, when read on its own', /const fail = \(t: string\) => \(quiet \? setChatNote\(t\) : setErr\(t\)\)/.test(RU))
check('the rules are mounted as soon as the product is picked, on either path', /\{brand && project && <div hidden=\{step !== 'rules'\}><TrybeStudioRules brand=\{brand\} canRead=\{canRead\} onSheet=\{setSheet\} onState=\{setRulesState\} \/><\/div>\}/.test(S))
check('no going on while MVP is still reading them; after, going on without them is said for what it is', /const rulesBusy = step === 'rules' && !sheet && rulesState\.working/.test(S) && /!rulesBusy && \(stepDone/.test(S) && /Go on without the rules \(videos are not checked\)/.test(S) && !/Skip the rules for now/.test(S))
const VI = read('components/labs/TrybeStudioVideos.tsx')
check('Make shows missing rules in a box you cannot miss, with a way to read them', /THE BRAND'S RULES, NEVER MISSED/.test(VI) && /rules are not read, so these videos cannot be checked against its brief\./.test(VI) && /onClick=\{onRules\}/.test(VI) && /MVP is still reading \$\{brand\.name\}’s brief and rules\./.test(VI))

if (failures.length) { console.error(`video builder own takes: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('video builder own takes: brand, product, your own takes, no MVP script needed, each take heard and sorted into hooks, bodies and endings')
