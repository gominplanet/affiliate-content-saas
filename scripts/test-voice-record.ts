// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// RECORD IN MVP, FILM B-ROLL FROM THE PHONE, DOWNLOAD IT BACK (Seb,
// 2026-12-02): the voice recorded in the browser on a computer or a phone and
// saved to the set; B-roll filmed on the phone straight into the set; every
// file a creator added can be downloaded back to keep; the phone page laid out
// as steps, big enough to use with a thumb.

import { readFileSync } from 'node:fs'
import { pickMime, needsWav, savedAs, toMono, encodeWav, clockWords, recordingName, micWords, levelOf, hearsNothing, MAX_RECORD_SECONDS, WAV_RATE } from '../lib/voice-record'
import { downloadHref, downloadName } from '../lib/storage-url'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

// ── WHAT THE BROWSER RECORDS, AND WHAT IS SAVED ──
check('Chrome, Edge, Firefox, Android: Opus in WebM', pickMime((t) => t.startsWith('audio/webm')) === 'audio/webm;codecs=opus')
check('Safari and iPhone: AAC in MP4', pickMime((t) => t.startsWith('audio/mp4')) === 'audio/mp4;codecs=mp4a.40.2')
check('a browser that names none, or throws when asked, lets the browser pick', pickMime(() => false) === '' && pickMime(() => { throw new Error('old') }) === '')
check('WebM and Ogg say no length, so they are saved as WAV; MP4 is kept as it is', needsWav('audio/webm;codecs=opus') && needsWav('audio/ogg') && !needsWav('audio/mp4') && savedAs('audio/webm').ext === 'wav' && savedAs('audio/mp4;codecs=mp4a.40.2').ext === 'm4a')
check('the longest recording is 15 minutes, saved at 48 kHz', MAX_RECORD_SECONDS === 900 && WAV_RATE === 48_000)

// ── THE WAV FILE ──
const wav = encodeWav(new Float32Array([0, 0.5, -1, 2, -2]), 48_000)
const v = new DataView(wav)
const tag = (at: number) => String.fromCharCode(...new Uint8Array(wav, at, 4))
check('a WAV header any player and the video server read', tag(0) === 'RIFF' && tag(8) === 'WAVE' && tag(12) === 'fmt ' && tag(36) === 'data' && v.getUint16(20, true) === 1 && v.getUint16(22, true) === 1 && v.getUint32(24, true) === 48_000 && v.getUint16(34, true) === 16)
check('its sizes match its samples, so its length is exact', wav.byteLength === 44 + 5 * 2 && v.getUint32(40, true) === 10 && v.getUint32(4, true) === 36 + 10)
check('samples as 16-bit, loud ones held at full scale', v.getInt16(44, true) === 0 && v.getInt16(46, true) === Math.trunc(0.5 * 0x7fff) && v.getInt16(48, true) === -0x8000 && v.getInt16(50, true) === 0x7fff && v.getInt16(52, true) === -0x8000)
const mono = toMono([new Float32Array([1, 0, 0.5]), new Float32Array([0, 0, -0.5, 9])])
check('two channels become one (their average, as long as the shorter)', mono.length === 3 && mono[0] === 0.5 && mono[2] === 0 && toMono([]).length === 0)

// ── WORDS ON SCREEN ──
check('the clock', clockWords(0) === '0:00' && clockWords(67.9) === '1:07' && clockWords(900) === '15:00')
check('a recording named by when it was made', recordingName(new Date(2026, 11, 2, 14, 5), 'wav') === 'Voice Dec 2 14.05.wav')
check('a microphone that is blocked, missing or busy says what to do', /Allow it from the icon in the address bar/.test(micWords({ name: 'NotAllowedError' })) && /No microphone was found/.test(micWords({ name: 'NotFoundError' })) && /Another app is using the microphone/.test(micWords({ name: 'NotReadableError' })) && /Use Chrome, Edge or Safari/.test(micWords({ name: 'NoRecorder' })))
check('the meter: silence is 0, a full swing is 1', levelOf(new Uint8Array([128, 128])) === 0 && levelOf(new Uint8Array([0, 255])) === 1)
check('"MVP hears nothing" waits for 3 quiet seconds, so a pause between lines is not a muted microphone', !hearsNothing(2, 9000) && !hearsNothing(10, 2500) && hearsNothing(10, 3500))
const dash = /[\u2013\u2014]| - /
check('no dashes in the words', ![micWords({ name: 'NotAllowedError' }), micWords({ name: 'NotFoundError' }), micWords({}), recordingName(new Date(2026, 0, 9, 9, 3), 'wav')].some((s) => dash.test(s)))

// ── DOWNLOADS ──
check('a stored file downloads under its own name', downloadHref('https://x.supabase.co/a.mp4', 'Voice Dec 2 14.05 H1.m4a') === 'https://x.supabase.co/a.mp4?download=Voice%20Dec%202%2014.05%20H1.m4a' && downloadHref('https://x/a.mp4?v=2', 'a/b: c') === 'https://x/a.mp4?v=2&download=a%20b%20c')
check('the saved name ends as the stored file does; a time is not a file ending', downloadName('Voice Dec 2 14.05.wav', 'https://x/a.m4a') === 'Voice Dec 2 14.05.m4a' && downloadName('Voice Dec 2 14.05', 'https://x/a.wav?v=1') === 'Voice Dec 2 14.05.wav' && downloadName('R1 from 3 B-roll clips', 'https://x/a.mp4') === 'R1 from 3 B-roll clips.mp4')

// ── THE RECORDER ──
const R = read('components/labs/VoiceRecorder.tsx')
const F = read('components/labs/record-files.ts')
check('WebM is turned into WAV in the browser before it is saved', /audioFile\(blob, \(ext\) => recordingName\(at, ext\)\)/.test(R) && /if \(!needsWav\(blob\.type\)\) return new File/.test(F) && /decodeAudioData/.test(F) && /encodeWav\(toMono\(channels\), audio\.sampleRate\)/.test(F))
// The microphone's own clean sound since 2026-12-02 (scripts/test-clean-sound.ts); the chosen microphone kept.
check('the microphone\u2019s own clean sound; the microphone can be picked', /audio: micAsks\(false, micId\)/.test(R) && /aria-label="Microphone"/.test(R))
check('the phone stays awake while it records, and stops at the longest', /wakeLock\?\.request\('screen'\)/.test(R) && /s >= MAX_RECORD_SECONDS && recorder\.state === 'recording'\) recorder\.stop\(\)/.test(R))
check('listen before it is used; a save that fails keeps the recording here', /<audio controls/.test(R) && /Use this recording/.test(R) && /Record again/.test(R) && /if \(ok\) \{[^}]*setTake\(null\)[^}]*\} else setStage\('review'\)/.test(R))
check('a copy can be kept straight from the browser', /download=\{take\.file\.name\}[^>]*>[\s\S]{0,80}Keep a copy/.test(R))

// ── THE COMPUTER: THE MIXER ──
const M = read('components/labs/StudioMixer.tsx')
check('voiceover sets: one recording for every part, split by MVP, with or without the teleprompter', /<VoiceRecorder label="Record here"[^>]*onUse=\{\(f\) => splitOne\(\[f\]\)\}/.test(M) && /Record with the teleprompter/.test(M))
check('or one part at a time, in its own column (never the B-roll column)', /\{voiceover && p\.id !== 'broll' && <VoiceRecorder label=\{`Record a \$\{/.test(M) && /addRecorded\(p\.id, f, secs\)/.test(M))
check('every added file downloads back; a recording not yet uploaded is saved from the browser', /href=\{downloadHref\(c\.up\.url, downloadName\(c\.name, c\.up\.url\)\)\}/.test(M) && /onClick=\{\(\) => saveLocal\(c\.file!\)\}/.test(M))
check('B-roll from the phone is offered for the B-roll column', /p\.kind === 'broll'/.test(M) && /B-roll clip\$\{[^}]*\} filmed on your phone, ready for the B-roll column/.test(M) && /On your phone\? Open TRYBE there and film B-roll straight into this set\./.test(M))

// ── THE PHONE ──
const P = read('components/labs/TrybePhone.tsx')
check('the phone records the voice with the teleprompter (test-teleprompter)', /Record with the teleprompter/.test(P) && /<PromptStudio/.test(P))
check('B-roll is filmed with the back camera, or picked from the phone', /accept="video\/\*" capture="environment"[^\n]{0,120}sendBroll/.test(P) && /accept="video\/\*" multiple/.test(P))
check('a sideways clip is turned away before it is uploaded', /facts\.width > facts\.height\) \{ bad\.push\(`\$\{f\.name\}: filmed sideways/.test(P))
check('B-roll is kept for the set, and the computer step is said', /action: 'phone_broll', projectId: set\.id, clips/.test(P) && /open Videos, Current edits there and press Make the videos/.test(P))
check('every saved part downloads back, named for the set', /href=\{downloadHref\(p\.url!, downloadName\(/.test(P) && /aria-label=\{`Download \$\{p\.label\}`\}/.test(P))
check('laid out as steps, big enough for a thumb', /Record your voice/.test(P) && /Film B-roll/.test(P) && /Saved in this set/.test(P) && /min-h-\[4[0-9]px\]/.test(P))

// ── THE SERVER ──
const S = read('app/api/labs/trybe-studio/route.ts')
check('phone B-roll: only the creator’s own uploads, upright only', /if \(action === 'phone_broll'\)/.test(S) && /const own = ownPath\(url, g\.userId\)/.test(S) && /!\/\\\/source-edit-\/\.test\(own\)/.test(S) && /w > h\) return NextResponse\.json\(\{ error: 'A clip was filmed sideways/.test(S))
check('kept as a phone take of B-roll, which the computer lists', /kind: 'broll' as const/.test(S) && /phone: true/.test(S) && /action === 'phone_broll' \|\|/.test(S))
check('a part can be B-roll', /kind: SplitKind \| 'broll'/.test(read('lib/voice-split.ts')))

if (failures.length) { console.error(`voice record: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('voice record: the voice recorded in MVP on a computer or a phone and saved as a file anything reads, B-roll filmed on the phone into the set, every file downloadable back, the phone page in steps')
