// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// CLEAN SOUND ON A TALKING-HEAD TAKE (Seb, 2026-12-02: "tried the teleprompter
// with talking head video.. the sound is not working right.. it's poppy.. not
// clean" and "i just played the preview back and it sounded awful.. the phone
// was on a tripod"). Heard on the phone's own playback, so the recording:
// the microphone's own sound instead of phone-call processing, nothing else
// touching the sound or stalling the phone while a camera take records, and
// the take kept in one piece.

import { readFileSync } from 'node:fs'
import { micAsks, appleRecorder } from '../lib/voice-record'
import { readPromptSettings, PROMPT_DEFAULTS } from '../lib/teleprompter'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

check('by default the microphone’s own sound: no echo cancelling, no noise gating, no level evening', JSON.stringify(micAsks(false)) === JSON.stringify({ echoCancellation: false, noiseSuppression: false, autoGainControl: false }))
check('Reduce background noise turns the phone’s processing on; a chosen microphone is kept', JSON.stringify(micAsks(true, 'mic-2')) === JSON.stringify({ deviceId: { exact: 'mic-2' }, echoCancellation: true, noiseSuppression: true, autoGainControl: true }))
check('the switch is off unless chosen, and remembered', PROMPT_DEFAULTS.noiseCut === false && readPromptSettings({}).noiseCut === false && readPromptSettings({ noiseCut: true }).noiseCut === true && readPromptSettings({ noiseCut: 'yes' }).noiseCut === false)
const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
}
check('the Apple recorder is any iPhone browser and Safari on a Mac, not Chrome or Android', appleRecorder(UA.iphone) && appleRecorder(UA.iphoneChrome) && appleRecorder(UA.macSafari) && !appleRecorder(UA.macChrome) && !appleRecorder(UA.android) && !appleRecorder(''))

const S = read('components/labs/PromptStudio.tsx')
check('the teleprompter asks for the clean sound, or the noise cut when chosen', /const audio = micAsks\(noiseCut, mic\)/.test(S) && !/echoCancellation: true/.test(S))
check('the switch is in the settings and opens the microphone again with it', /\['noiseCut', 'Reduce background noise'/.test(S) && /if \(k === 'noiseCut' && phase === 'ready'\) void open\(facing, micId, e\.target\.checked\)/.test(S))
check('the level meter runs at the microphone’s own rate', /const rate = s\.getAudioTracks\(\)\[0\]\?\.getSettings\?\.\(\)\.sampleRate/.test(S) && /new Ctx\(\{ sampleRate: rate \}\)/.test(S))
check('on an Apple recorder the meter rests while a camera take records, and wakes after', /const meterOff = camera && appleRecorder\(navigator\.userAgent\) && !!analyser\.current/.test(S) && /analyser\.current\?\.ctx\.suspend\(\)/.test(S) && /if \(meterOff\) void analyser\.current\?\.ctx\.resume\(\)/.test(S) && /setQuiet\(meterOff \? false : hearsNothing/.test(S))
check('the light check rests while recording', /phase === 'starting' \|\| phase === 'recording'\) return/.test(S))
check('the take is kept in one-second pieces again (2026-12-03), the screen updated once a second, the frame drawn without see-through', /recorder\.start\(1000\)/.test(S) && /\}, 1000\)\n    recorder\.ondataavailable/.test(S) && /getContext\('2d', \{ alpha: false \}\)/.test(S) && /captureStream\?\.\(30\) : undefined/.test(S))
check('the plain voice recorder asks for the clean sound too', /audio: micAsks\(false, micId\)/.test(read('components/labs/VoiceRecorder.tsx')))

if (failures.length) { console.error(`clean sound: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('clean sound: the microphone’s own sound on every take, noise cutting only when chosen, nothing else touching the sound while a camera take records, in one-second pieces')
