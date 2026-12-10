// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE PHONE STUDIO WITH THE TELEPROMPTER (Seb, 2026-12-02: "they select their
// brand, they select their item, they get, if they want, a script. The script
// is teleprompted. They can record their vocals one by one or in one go ...
// then send it to MVP. And then right after that, they can do their B-roll ...
// or the talking head with the teleprompter as well ... a full production,
// high valued production setup").

import { readFileSync } from 'node:fs'
import { promptParts, cueParts, addCue, readSeconds, scrollPxPerSecond, clampWpm, lengthWords, paceWords, readPromptSettings, nextToRecord, keptWords, takeName, tooDark, partsSummary, onItsSide, takeSideways, uprightCrop, cameraAsks, cutWords, TAKE_W, TAKE_H, PROMPT_DEFAULTS, WPM_MIN, WPM_MAX, CUE_TEXT } from '../lib/teleprompter'
import { setWebmDuration, webmDurationMs } from '../lib/webm-duration'
import { pickVideoMime, videoSavedAs, camWords } from '../lib/voice-record'
import { brandsForPhone, recordedParts, recordedName } from '../lib/phone-studio'
import { freshBlock, applyScriptEdits, scriptsInput, type ModularScripts } from '../lib/studio-scripts'
import { readSheet } from '../lib/studio-rules'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const dash = /[\u2013\u2014]| - /

// ── THE SCRIPT AS CARDS ──
const scripts: ModularScripts = {
  type: 'voiceover',
  hooks: [{ id: 'H1', style: 'q', say: 'Still squeezing lemons by hand?', show: '', onScreen: '' }, { id: 'H2', style: 'c', say: '', show: '', onScreen: '' }],
  bodies: [{ id: 'B1', angle: 'a', lines: [{ say: 'I used a fork.', show: '' }, { say: 'This takes one squeeze.', show: '' }] }],
  ctas: [{ id: 'C1', say: 'It is on Amazon, link in my bio.', show: '', onScreen: '' }],
  broll: [],
}
const parts = promptParts(scripts)
check('every hook, body and CTA, in order, named as the computer names them; an empty one left out', parts.map((p) => p.label).join() === 'H1,B1,C1' && parts.map((p) => p.title).join() === 'Hook 1,Body 1,CTA 1' && parts.every((p) => !p.cue), parts.map((p) => p.label))
check('a body read line by line', parts[1].text === 'I used a fork.\nThis takes one squeeze.' && parts[1].words === 8)
check('no script: one cue card of each, saying what the part is for', cueParts().map((p) => `${p.label}:${p.cue}`).join() === 'H1:true,B1:true,C1:true' && cueParts()[0].text === CUE_TEXT.hook && cueParts({ hooks: 3, bodies: 1, ctas: 0 }).length === 4)
const more = addCue(addCue(cueParts(), 'hook'), 'cta')
check('one more cue card goes after the last of its kind, with the next name', more.map((p) => p.label).join() === 'H1,H2,B1,C1,C2', more.map((p) => p.label))
check('the parts in words', partsSummary(parts) === '1 hook, 1 body, 1 CTA' && partsSummary(more) === '2 hooks, 1 body, 2 CTAs')
check('no dashes in the cue cards', !Object.values(CUE_TEXT).some((t) => dash.test(t)))

// ── THE PACE ──
check('the pace stays between 90 and 220 words a minute', clampWpm(10) === WPM_MIN && clampWpm(999) === WPM_MAX && clampWpm(Number.NaN) === 140)
check('140 words take a minute at 140', readSeconds(140, 140) === 60 && readSeconds(70, 140) === 30)
check('the text moves its height in the time its words take to say', scrollPxPerSecond(600, 140, 140) === 10 && scrollPxPerSecond(0, 10, 140) === 0 && scrollPxPerSecond(500, 0, 140) === 0)
check('lengths and paces in words', lengthWords(29) === 'about 29 s' && lengthWords(80) === 'about 1 min 20 s' && lengthWords(120) === 'about 2 min' && paceWords(100) === '100 words a minute, slow' && paceWords(140) === '140 words a minute' && paceWords(190) === '190 words a minute, fast')
check('settings read back from the device, anything odd put back', JSON.stringify(readPromptSettings(null)) === JSON.stringify(PROMPT_DEFAULTS) && readPromptSettings({ wpm: 500, size: 'huge', countdown: false, mirror: 'yes' }).wpm === 220 && readPromptSettings({ size: 'huge' }).size === 'l' && readPromptSettings({ countdown: false }).countdown === false && readPromptSettings({ mirror: 'yes' }).mirror === false)

// ── ONE BY ONE ──
const kept = new Set(['H1'])
check('after a part is kept, the next one not yet recorded; then from the top', nextToRecord(parts, kept, 'H1') === 'B1' && nextToRecord(parts, new Set(['B1', 'C1']), 'C1') === 'H1' && nextToRecord(parts, new Set(['H1', 'B1', 'C1']), 'C1') === null)
check('how many are recorded', keptWords(parts, kept) === '1 of 3 recorded' && keptWords(parts, new Set(['H1', 'B1', 'C1'])) === 'All 3 recorded')
check('a take named by its part and when', takeName('Hook 1', new Date(2026, 11, 2, 14, 5), 'mp4') === 'Hook 1 Dec 2 14.05.mp4' && takeName(null, new Date(2026, 11, 2, 9, 3), 'wav') === 'Every part Dec 2 09.03.wav')
const px = (v: number) => new Uint8Array(Array.from({ length: 40 }, (_, i) => (i % 4 === 3 ? 255 : v)))
check('a picture too dark to use is said', tooDark(px(20)) && !tooDark(px(140)))

// ── UPRIGHT (Seb, 2026-12-02, on an iPhone: told to hold it upright while it was) ──
const ST = read('components/labs/PromptStudio.tsx')
check('upright is read from how the phone is turned, not the camera picture', !onItsSide(390, 844, 'portrait-primary') && onItsSide(844, 390, 'landscape-primary') && !onItsSide(390, 844, null) && onItsSide(844, 390, undefined) && !onItsSide(844, 390, 'portrait-primary'))
check('a take is sideways only when the recorded file is wider than tall', takeSideways(1920, 1080) && !takeSideways(1080, 1920) && !takeSideways(null, 1080) && !takeSideways(0, 0))
check('the live camera picture\u2019s size is never used to say sideways', !/videoWidth > v\.videoHeight/.test(ST) && /setSideways\(onItsSide\(window\.innerWidth, window\.innerHeight/.test(ST) && !/onLoadedMetadata=\{checkShape\}/.test(ST))
check('a take that really came out sideways says its size and cannot be kept or sent', /const wide = !!take && camera && takeSideways\(take\.width, take\.height\)/.test(ST) && /This take came out sideways \(\{take\.width\} by \{take\.height\}\)/.test(ST) && /const unusable = wide \|\| stopsEarly/.test(ST) && /onClick=\{keepTake\} disabled=\{unusable\}/.test(ST) && /onClick=\{handAll\} disabled=\{unusable\}/.test(ST))
check('the controls fit a narrow screen (or a page zoomed in): nothing pushes the studio past the edge', (ST.match(/grid-cols-\[minmax\(0,1fr\)\]/g) || []).length >= 3 && /max-\[369px\]:hidden/.test(ST))

// ── ALWAYS UPRIGHT 9:16 (Seb, 2026-12-02: an iPhone held upright recorded 1920 by 1080) ──
check('each take is a 1080 by 1920 frame', TAKE_W === 1080 && TAKE_H === 1920)
check('a wide picture keeps its upright middle; a tall one is kept whole', JSON.stringify(uprightCrop(1920, 1080)) === JSON.stringify({ sx: 656, sy: 0, sw: 608, sh: 1080 }) && JSON.stringify(uprightCrop(1080, 1920)) === JSON.stringify({ sx: 0, sy: 0, sw: 1080, sh: 1920 }) && JSON.stringify(uprightCrop(1080, 2400)) === JSON.stringify({ sx: 0, sy: 240, sw: 1080, sh: 1920 }))
check('an iPhone is asked for the wide size first (Safari turns it upright), every other phone the tall one; the other is tried next', JSON.stringify(cameraAsks('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)')) === JSON.stringify([{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }]) && JSON.stringify(cameraAsks('Mozilla/5.0 (Linux; Android 14)')) === JSON.stringify([{ width: 1080, height: 1920 }, { width: 1920, height: 1080 }]))
check('a take cut from a wide picture says so, and how to get a sharper one', /^Your camera gave MVP a wide picture \(1920 by 1080\), so this take is the upright middle of it/.test(cutWords(1920, 1080) ?? '') && cutWords(1080, 1920) === null && cutWords(null, null) === null)
const SU = read('components/labs/PromptStudio.tsx')
check('the take is drawn upright onto a 1080 by 1920 frame and that frame is recorded, with the microphone', /captureStream\?\.\(30\)/.test(SU) && /const k = uprightCrop\(v\.videoWidth, v\.videoHeight\); try \{ g\.drawImage\(v, k\.sx, k\.sy, k\.sw, k\.sh, 0, 0, TAKE_W, TAKE_H\)/.test(SU) && /input = new MediaStream\(\[\.\.\.frames\.getVideoTracks\(\), \.\.\.s\.getAudioTracks\(\)\]\)/.test(SU) && /stopFrames\?\.\(\)/.test(SU))
check('a wide picture while the phone is upright gets the other size asked for, once', /const other = cameraAsks\(navigator\.userAgent\)\[1\]/.test(SU) && /applyConstraints\(\{ width: \{ ideal: other\.width \}, height: \{ ideal: other\.height \}/.test(SU))

// ── A NEW SCRIPT, OR ONE PART CHANGED, ON THE PHONE (Seb, 2026-12-02) ──
const fb = freshBlock(scripts, 'Funnier, in a kitchen')
check('a new script is told what the creator wants different and what was already written', /What they want different: Funnier, in a kitchen/.test(fb) && /Hook: Still squeezing lemons by hand\?/.test(fb) && /Body angle: a\. It opened: I used a fork\./.test(fb) && /repeating none of these/.test(fb) && /new B-roll list/.test(fb))
check('the writer gets it only when a new script was asked for', /A NEW SCRIPT/.test(scriptsInput({ brandName: 'Z', product: 'P', sheet: readSheet({}), fresh: fb })) && !/A NEW SCRIPT/.test(scriptsInput({ brandName: 'Z', product: 'P', sheet: readSheet({}) })))
const ed = applyScriptEdits(scripts, [{ id: 'H1', say: '  New hook\nhere  ' }, { id: 'B1', say: 'Line one\n\nLine two\nLine three' }])
check('one part changed by hand: a hook\u2019s words on one line, a body line by line keeping each line\u2019s shot', 'scripts' in ed && ed.scripts.hooks[0].say === 'New hook here' && ed.scripts.bodies[0].lines.map((l) => l.say).join('|') === 'Line one|Line two|Line three' && ed.scripts.ctas[0].say === scripts.ctas[0].say && scripts.hooks[0].say === 'Still squeezing lemons by hand?')
check('an empty part or one not in the script is turned away', 'error' in applyScriptEdits(scripts, [{ id: 'H1', say: '  ' }]) && 'error' in applyScriptEdits(scripts, [{ id: 'H9', say: 'x' }]) && 'error' in applyScriptEdits(scripts, []))
const RT = read('app/api/labs/trybe-studio/route.ts')
check('the server: a new script when asked, a part saved and checked against the brand\u2019s rules', /const fresh = body\.fresh === true \? freshBlock\(readScripts\(project\.scripts\)/.test(RT) && /scriptsInput\(\{ brandName, product: project\.product, sheet, context, templates, fix, fresh, brandAsks \}\)/.test(RT) && /if \(action === 'scripts_edit'\)/.test(RT) && /checkScripts\(next\.scripts, readSheet\(row\.sheet\)\)/.test(RT) && /action === 'scripts_edit' \|\|/.test(RT))
const PH = read('components/labs/TrybePhone.tsx')
check('the phone: edit any part where it is, or ask for a new script with a new B-roll list', /action: 'scripts_edit', projectId: set\.id, edits: \[\{ id, say: draft \}\]/.test(PH) && /New script, and new B-roll to film/.test(PH) && /fresh: true, direction: context\.trim\(\)/.test(PH) && /What should be different\?/.test(PH) && /Keep the script I have/.test(PH))

// ── THE VIDEO FORMAT ──
check('MP4 first (it says its length), then WebM', pickVideoMime((t) => t === 'video/mp4' || t.startsWith('video/webm')) === 'video/mp4' && pickVideoMime((t) => t.startsWith('video/webm')) === 'video/webm;codecs=vp9,opus' && pickVideoMime(() => false) === '')
check('a WebM video is marked to be given its length', videoSavedAs('video/webm;codecs=vp8,opus').webm && videoSavedAs('video/webm').ext === 'webm' && !videoSavedAs('video/mp4;codecs=avc1').webm && videoSavedAs('video/mp4').ext === 'mp4')
check('a blocked, missing or busy camera says what to do', /Allow both from the icon in the address bar/.test(camWords({ name: 'NotAllowedError' })) && /No camera was found/.test(camWords({ name: 'NotFoundError' })) && /Another app is using the camera/.test(camWords({ name: 'NotReadableError' })) && /film with your camera app/.test(camWords({ name: 'NoRecorder' })))

// ── A BROWSER'S WEBM, GIVEN ITS LENGTH ──
const bytes = (...xs: Array<number | number[] | string>) => new Uint8Array(xs.flatMap((x) => (typeof x === 'string' ? [...x].map((c) => c.charCodeAt(0)) : Array.isArray(x) ? x : [x])))
const header = bytes([0x1a, 0x45, 0xdf, 0xa3], 0x87, [0x42, 0x82], 0x84, 'webm')
const info = (extra: number[] = []) => { const kids = bytes([0x2a, 0xd7, 0xb1], 0x83, [0x0f, 0x42, 0x40], [0x4d, 0x80], 0x86, 'Chrome', extra); return bytes([0x15, 0x49, 0xa9, 0x66], 0x80 | kids.length, [...kids]) }
const tail = bytes([0x16, 0x54, 0xae, 0x6b], 0x80, [0x1f, 0x43, 0xb6, 0x75], 0x83, [0xe7, 0x81, 0x00])
const webm = (inf: Uint8Array, known: number | null = null) => {
  const body = bytes([...inf], [...tail])
  const size = known == null ? [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff] : [0x01, 0, 0, 0, 0, 0, 0, body.length]
  return bytes([...header], [0x18, 0x53, 0x80, 0x67], size, [...body]).buffer
}
const plain = webm(info())
check('a WebM as Chrome writes it says no length', webmDurationMs(plain) === null)
const fixed = setWebmDuration(plain, 3210)
check('it is given its length, the rest of the file as it was', !!fixed && webmDurationMs(fixed) === 3210 && Buffer.from(new Uint8Array(fixed!).slice(-tail.length)).equals(Buffer.from(tail)) && fixed!.byteLength === plain.byteLength + 18)
check('a file that already says its length is kept as it is', !!fixed && setWebmDuration(fixed!, 9999) === fixed)
const zero = webm(info([0x44, 0x89, 0x88, 0, 0, 0, 0, 0, 0, 0, 0]))
check('a length of 0 is written over', webmDurationMs(setWebmDuration(zero, 1500)!) === 1500 && setWebmDuration(zero, 1500)!.byteLength === zero.byteLength)
const known = webm(info(), 1)
const grown = setWebmDuration(known, 2000)
check('a Segment of known size grows by what was added', !!grown && webmDurationMs(grown!) === 2000)
check('not a WebM, or no length to give: nothing written', setWebmDuration(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]).buffer, 1000) === null && setWebmDuration(plain, 0) === null)

// ── THE PHONE'S BRANDS ──
const day = (d: number) => new Date(Date.UTC(2026, 11, 2 + d)).toISOString()
const brands = brandsForPhone(
  [
    { brand_id: 'zest01', brand_name: 'Zestara', product: 'Citrus Press Pro', due_at: day(2), due_estimated: true, submitted_at: null, created_at: day(-5) },
    { brand_id: 'zest01', brand_name: 'Zestara', product: 'Lemon Zester', due_at: null, submitted_at: day(-1), created_at: day(-9) },
    { brand_id: 'glow01', brand_name: 'Glowberry', product: 'Cooling Eye Roller', due_at: day(1), submitted_at: null, created_at: day(-2) },
    { brand_id: null, brand_name: 'No id', product: 'X', created_at: day(-1) },
  ],
  [{ brand_id: 'lume01', brand_name: 'Lumenly', built_at: day(-3), updated_at: day(-3) }, { brand_id: 'zest01', brand_name: 'Zestara', built_at: null, updated_at: day(-4) }],
  [{ brand_id: 'zest01', brand_name: 'Zestara', product: 'citrus press pro', updated_at: day(-1) }, { brand_id: 'lume01', brand_name: 'Lumenly', product: 'Desk Lamp', updated_at: day(-1) }],
)
check('the brands: samples due soonest first, then the latest worked on; a sample with no brand id left out', brands.map((b) => b.id).join() === 'glow01,zest01,lume01', brands.map((b) => b.id))
const zest = brands.find((b) => b.id === 'zest01')!
check('a brand’s products: samples to film first, one row per product whatever its case, the due date and whether it was worked out', zest.products.map((p) => p.name).join() === 'Citrus Press Pro,Lemon Zester' && zest.products[0].sample && zest.products[0].due === day(2) && zest.products[0].estimated && !zest.products[1].sample, zest.products)
check('scripts can be written where the rules were read', brands.find((b) => b.id === 'lume01')!.rules && !zest.rules)

// ── PARTS RECORDED ONE BY ONE ──
const own = (u: string) => u.startsWith('https://x/u/source-edit-')
const ok = recordedParts([
  { label: 'h1', kind: 'hook', url: 'https://x/u/source-edit-1.mp4', seconds: 4.26, bytes: 1000, width: 1080, height: 1920, video: true },
  { label: 'H1', kind: 'hook', url: 'https://x/u/source-edit-2.mp4', seconds: 3, bytes: 900, video: true },
  { label: 'B1', kind: 'body', url: 'https://x/u/source-edit-3.wav', seconds: 18, bytes: 5000, width: 0, height: 0, video: false },
], own)
check('each part kept as it is: its name, its kind, its length; one per name', 'parts' in ok && ok.parts.map((p) => `${p.label}:${p.kind}:${p.seconds}`).join() === 'H1:hook:4.3,B1:body:18', ok)
check('only the creator’s own uploads', 'error' in recordedParts([{ label: 'H1', kind: 'hook', url: 'https://elsewhere/a.mp4' }], own))
check('a video filmed sideways is turned away, saying which', (() => { const r = recordedParts([{ label: 'H2', kind: 'hook', url: 'https://x/u/source-edit-4.mp4', width: 1920, height: 1080, video: true }], own); return 'error' in r && /^H2 was filmed sideways/.test(r.error) })())
check('a part with no name or kind, or none at all, is turned away', 'error' in recordedParts([{ label: 'Hook one', kind: 'hook', url: 'https://x/u/source-edit-5.wav' }], own) && 'error' in recordedParts([{ label: 'H1', kind: 'intro', url: 'https://x/u/source-edit-5.wav' }], own) && 'error' in recordedParts([], own))
check('the computer’s banner name', recordedName([{ label: 'H1' }, { label: 'B1' }]) === 'Recorded one by one: H1, B1')

// ── THE SERVER ──
const R = read('app/api/labs/trybe-studio/route.ts')
check('phone parts: checked, kept for the computer as recorded, never cut', /if \(action === 'phone_parts'\)/.test(R) && /recordedParts\(body\.parts, \(url\) => \{ const own = ownPath\(url, g\.userId\); return !!own && \/\\\/source-edit-\/\.test\(own\) \}\)/.test(R) && /phone: true, recorded: true/.test(R) && /action === 'phone_parts' \|\|/.test(R))
check('the computer is told which phone takes were recorded one by one', /\.\.\.\(job\.recorded \? \{ recorded: true \} : \{\}\)/.test(R))
check('the phone’s brands from what MVP keeps: samples, rules, sets; and said when one could not be read', /if \(action === 'phone_brands'\)/.test(R) && /from\('trybe_samples'\)/.test(R) && /brandsForPhone\(/.test(R) && /so some brands may be missing/.test(R))

// ── THE STUDIO ──
const S = read('components/labs/PromptStudio.tsx')
check('on top of the whole page', /createPortal\(<Studio \{\.\.\.props\} \/>, document\.body\)/.test(S))
check('one by one or all in one go, chosen first', /'One by one'/.test(S) && /'All in one go'/.test(S) && /const \[oneByOne, setOneByOne\] = useState\(true\)/.test(S))
check('the front camera, upright, with the words at the top by the lens', /facingMode: face, width: \{ ideal: ask\.width \}, height: \{ ideal: ask\.height \}/.test(S) && /const ask = cameraAsks\(navigator\.userAgent\)\[0\]/.test(S) && /LINE_CAMERA = 0\.22/.test(S) && /The words at the top, by the lens/.test(S))
check('the text moves at the pace set, over the script alone; tap pauses it, drag moves it', /scrollPxPerSecond\(height, st\.words, st\.wpm\)/.test(S) && /const height = content\.current\?\.offsetHeight/.test(S) && /if \(d && !d\.moved && \(phase === 'recording' \|\| rehearsing\)\) setPaused/.test(S))
check('3, 2, 1, then the take; the screen kept awake; MP4 or WebM given its length', /setCount\(n\); setPhase\('countdown'\)/.test(S) && /wakeLock\?\.request\('screen'\)/.test(S) && /videoBitsPerSecond: 8_000_000/.test(S) && /await videoFile\(blob, ms, nameFor\) : await audioFile\(blob, nameFor\)/.test(S))
check('a phone on its side, a dark room and a silent microphone are said before they spoil the take', /if \(camera && sideways\) \{ setErr\('Turn the phone upright first/.test(S) && /Too dark: face a window or turn on a light/.test(S) && /MVP hears nothing: check the microphone is on and not muted/.test(S))
check('each take heard or watched before it is kept; taken again any time', /Keep \{take\.label\}/.test(S) && /Take again/.test(S) && /<video src=\{take\.url\} controls playsInline/.test(S))
check('recorded parts are never dropped without asking', /not sent to MVP yet\. Leave without sending/.test(S))
check('a pace, a size, a countdown, a mirror and framing lines, kept on this device', /SETTINGS_KEY/.test(S) && /'Mirror the text'/.test(S) && /'Framing lines'/.test(S) && /try \{ window\.localStorage\.setItem/.test(S))
const code = (t: string) => t.split('\n').filter((x) => !/^\s*\/\//.test(x)).join('\n')
check('no dashes in the studio’s or the phone’s words', ![S, read('components/labs/PhoneNewSet.tsx'), read('components/labs/TrybePhone.tsx'), read('lib/phone-studio.ts')].some((t) => /[\u2013\u2014]/.test(code(t))))
const F = read('components/labs/record-files.ts')
check('a WebM video is given its length before upload, or the reason is said', /setWebmDuration\(await blob\.arrayBuffer\(\), ms\)/.test(F) && /cannot measure/.test(F))

// ── THE PHONE ──
const P = read('components/labs/TrybePhone.tsx')
check('a new video starts on the phone: brand, product, how', /<PhoneNewSet onBack=/.test(P) && /New video/.test(P))
const N = read('components/labs/PhoneNewSet.tsx')
check('the set is the computer’s set for that brand and product, made the way picked', /action: 'phone_brands'/.test(N) && /action: 'project', brandId: brand\.id, brandName: brand\.name, product: chosen/.test(N) && /action: 'video_type', projectId: p\.id, videoType/.test(N))
check('a script if wanted: from the brand’s rules, or a pasted brief read first', /function GetScripts/.test(P) && /action: 'source', brandId: set\.brandId, brandName: set\.brandName, kind: 'text'/.test(P) && /action: 'build', brandId: set\.brandId/.test(P) && /action: 'scripts', projectId: set\.id, videoType: set\.videoType/.test(P) && /Record without a script/.test(P))
check('the teleprompter on the phone: the camera for talking sets, the voice for voiceovers', /<PromptStudio[\s\S]{0,200}parts=\{s \? promptParts\(s\) : cueParts\(\)\}[\s\S]{0,40}camera=\{!voice\}/.test(P))
check('one by one: each part uploaded, then kept for the set', /action: 'phone_parts', projectId: set\.id, parts/.test(P) && /video: !voice/.test(P))
check('in one go: split like any recording; kept here to send again when it fails', /const ok = await send\(\[t\.file\]\)/.test(P) && /else setUnsent\(t\)/.test(P) && /Send it again/.test(P))
check('then straight on to the B-roll', /Next: film B-roll/.test(P) && /rollRef\.current\?\.scrollIntoView/.test(P))

// ── THE COMPUTER ──
const M = read('components/labs/StudioMixer.tsx')
check('the Mixer has the teleprompter for voiceovers: in one go split, one by one into the columns', /Record with the teleprompter/.test(M) && /onAll=\{\(t\) => \{ setPrompter\(false\); void splitOne\(\[t\.file\]\)\.then\(\(ok\) => \{ if \(!ok\) setKeptTake\(t\.file\) \}\) \}\}/.test(M) && /if \(t\.kind\) addRecorded\(t\.kind, t\.file, t\.seconds\)/.test(M) && /scripts=\{project\?\.scripts \?\? null\}/.test(read('components/labs/TrybeStudioVideos.tsx')))
check('parts recorded one by one are said as such on the computer', /recorded one by one with the teleprompter/.test(M))

// ── EACH PHONE SCREEN OPENS AT ITS TOP (Seb, 2026-12-02: "every time I go to the next page ... brings me to the bottom") ──
const ST2 = read('components/labs/scroll-top.ts')
check('the panel that scrolls the page (the dashboard scrolls its main, not the window) and the window go back to the top', /overflowY/.test(ST2) && /p\.scrollTop = 0/.test(ST2) && /window\.scrollTo\(0, 0\)/.test(ST2))
check('opening a set, starting a new video, going back, and picking the brand each start at the top', /useEffect\(\(\) => \{ if \(firstView\.current\) \{ firstView\.current = false; return \} scrollToTop\(root\.current\) \}, \[view\]\)/.test(read('components/labs/TrybePhone.tsx')) && /scrollToTop\(top\.current\) \}, \[brand\?\.id\]\)/.test(read('components/labs/PhoneNewSet.tsx')))

if (failures.length) { console.error(`teleprompter: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('teleprompter: brand, product and a script on the phone; the script scrolling at your pace over the voice or the front camera; each part one by one or all in one go; a WebM given its length; then B-roll')
