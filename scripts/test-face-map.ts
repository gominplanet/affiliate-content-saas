// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EDITING WITH INTENT, STEP 3: THE FACE MAP (intent-editing-prompt.md
// section 6: "The face map decides where ... Measure each take. Michelle sat
// lower in K55, so its strike moved to y 0.67 and the captions to 0.79";
// "Never cover a face, the product's own packaging, or something held up to
// camera"). Boxes only, read once per clip; each title moved to the nearest
// clear spot, or left and said.

import { readFileSync } from 'node:fs'
import { faceTimes, readFaces, videoFaces, boxDuring, clearOf, faceFocus, facesSaid, FACE_SYSTEM, FACE_STILLS, BAND, type FaceSample, type Box } from '../lib/face-map'
import { intentToKit, extentOf, SLOTS, type IntentWord, type IntentPlan } from '../lib/intent-director'
import { mapClipFaces } from '../lib/face-map-ai'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 500)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

// ── THE STILLS ──
const t8 = faceTimes(8), t40 = faceTimes(40)
check('every half second in a short clip, from a quarter second in', t8.length === 16 && t8[0] === 0.25 && t8[1] === 0.75 && t8[15] === 7.75, t8)
check(`${FACE_STILLS} spread over a long clip, all inside it`, t40.length === FACE_STILLS && t40[t40.length - 1] < 40 && t40[1] - t40[0] > 1.6, t40)
check('nothing to look at in no clip', faceTimes(0).length === 0)
check('the look marks boxes only, never who anyone is', /Boxes only: never say who anyone is, and never describe a person/.test(FACE_SYSTEM) && !/[\u2013\u2014]/.test(FACE_SYSTEM))

// ── THE ANSWER, READ ──
const r = readFaces({ stills: [{ t: 0.25, face: [0.3, 0.2, 0.4, 0.3], product: null }, { t: 0.75, face: [324, 384, 432, 576], product: [0.2, 0.55, 0.3, 0.2] }, { t: 1.25, face: [0.5, 0.5, 0.01, 0.01] }] }, [0.25, 0.75, 1.25])!
check('boxes read as shares of the frame; one in pixels of a 1080 x 1920 still turned into shares; a speck is no face', r.length === 3 && JSON.stringify(r[0].face) === '[0.3,0.2,0.4,0.3]' && JSON.stringify(r[1].face) === '[0.3,0.2,0.4,0.3]' && JSON.stringify(r[1].product) === '[0.2,0.55,0.3,0.2]' && r[2].face === null, r)
check('an empty or broken answer is no map', readFaces({}, [1]) === null && readFaces(null, [1]) === null && readFaces({ stills: [] }, [1]) === null)
check('a box running off the frame is cut to it', JSON.stringify(readFaces({ stills: [{ t: 1, face: [0.8, 0.9, 0.5, 0.5] }] }, [1])![0].face) === '[0.8,0.9,0.2,0.1]')

// ── ON THE VIDEO'S TIMELINE ──
const hook: FaceSample[] = [{ t: 0.25, face: [0.3, 0.2, 0.4, 0.3], product: null }, { t: 0.75, face: [0.32, 0.22, 0.4, 0.3], product: null }]
const body: FaceSample[] = [{ t: 0.25, face: [0.25, 0.3, 0.45, 0.32], product: [0.3, 0.6, 0.35, 0.12] }]
const vf = videoFaces([{ seconds: 3.2, faces: hook }, { seconds: 5, faces: null }, { seconds: 6, faces: body }])
check('each clip’s map lands at its place in the video; a clip with no map leaves a gap', vf.length === 3 && vf[2].t === 8.45 && vf[0].t === 0.25, vf)
check('the boxes while a title is up, as one box around them', JSON.stringify(boxDuring(vf, 0, 1, 'face')) === '[0.3,0.2,0.42,0.32]' && boxDuring(vf, 3.5, 7.9, 'face') === null && JSON.stringify(boxDuring(vf, 8, 9, 'product')) === '[0.3,0.6,0.35,0.12]')
check('the punches push toward the middle of the face', JSON.stringify(faceFocus(vf)) === JSON.stringify({ x: 0.498, y: 0.393 }) && faceFocus([]) === null, faceFocus(vf))

// ── CLEAR OF THE FACE ──
// K55: Michelle sat lower; the strike (half height ~0.045) moved down under her chin, to 0.67.
const k55Face: Box = [0.28, 0.24, 0.44, 0.36]
const strike = clearOf({ y: SLOTS.hook.y, half: 0.045, xs: [0.1, 0.9], face: k55Face, product: null })
check('K55: a face whose chin is at 0.6 moves the strike below it, to 0.665 (shipped at 0.67)', strike.y === 0.665 && strike.covers === null, strike)
check('a title already clear stays where it is', clearOf({ y: 0.65, half: 0.04, xs: [0.1, 0.9], face: [0.3, 0.15, 0.4, 0.35], product: null }).y === 0.65)
const before = clearOf({ y: SLOTS.label.y, half: 0.05, xs: [0.25, 0.75], face: [0.25, 0.24, 0.5, 0.36], product: null })
check('BEFORE over a forehead: moved up into the room above the head', before.y === 0.17 && before.covers === null, before)
const noRoom = clearOf({ y: SLOTS.label.y, half: 0.05, xs: [0.25, 0.75], face: [0.25, 0.18, 0.5, 0.4], product: null })
check('BEFORE with no room above the head: moved under the chin instead', noRoom.y === 0.65 && noRoom.covers === null, noRoom)
const close = clearOf({ y: 0.65, half: 0.08, xs: [0.1, 0.9], face: [0.05, 0.12, 0.9, 0.6], product: null })
check('a face filling the frame leaves no clear spot: kept, and said as over the face', close.covers === 'face' && close.y === 0.65, close)
const held = clearOf({ y: 0.65, half: 0.04, xs: [0.1, 0.9], face: [0.3, 0.15, 0.4, 0.3], product: [0.25, 0.5, 0.5, 0.12] })
check('the product held up to the camera is kept clear too: the title goes under it', held.covers === null && held.y === 0.68 && held.y + 0.04 <= BAND.bottom, held)
check('a product held up where nothing fits is said', clearOf({ y: 0.65, half: 0.04, xs: [0.1, 0.9], face: [0.3, 0.15, 0.4, 0.3], product: [0.25, 0.5, 0.5, 0.2] }).covers === 'product')
check('a face to one side does not move a title on the other side', clearOf({ y: 0.27, half: 0.02, xs: [0.03, 0.37], face: [0.5, 0.15, 0.4, 0.35], product: null }).y === 0.27)

// ── IN THE DIRECTOR'S PLACEMENT ──
const W: IntentWord[] = 'Every December my husband tells me I do not need anything. So this year he is getting something he will use.'.split(' ').map((text, i) => ({ text, start: Math.round((0.03 + i * 0.3) * 1000) / 1000, end: Math.round((0.03 + i * 0.3 + 0.25) * 1000) / 1000 }))
const P: IntentPlan = { beats: [], structure: { device: 'strike_pairs', beat: null }, inserts: [], skipped: [], moments: [
  { beat: 'b', device: 'strike', text: "I DON'T NEED ANYTHING", word_i: 0, dur: 2.4, pair: 'p', pairRole: 'first' },
  { beat: 'b', device: 'strike', text: 'HE NEEDS THIS', word_i: 12, dur: 2.2, pair: 'p', pairRole: 'second' },
] }
const faces: FaceSample[] = Array.from({ length: 12 }, (_, i) => ({ t: i * 0.5, face: k55Face, product: null }))
const k = intentToKit(P, W, { seconds: 7, ctaFrom: null, style: 'slam', faces })
check('placed with the face map, the strike sits under the chin; without it, in its usual spot', Math.abs((k.titles[0].y ?? 0) - 0.66) < 0.02 && intentToKit(P, W, { seconds: 7, ctaFrom: null, style: 'slam' }).titles[0].y === SLOTS.hook.y, k.titles)
const kOver = intentToKit(P, W, { seconds: 7, ctaFrom: null, style: 'slam', faces: faces.map((f) => ({ ...f, face: [0.02, 0.1, 0.96, 0.66] as Box })) })
check('a title that cannot be kept off the face is said', kOver.notes.some((n) => /"I DON'T NEED ANYTHING" sits over the face at 0\.0 s/.test(n)), kOver.notes)
const e = extentOf({ style: 'strike', text: "I DON'T NEED ANYTHING", sub: 'HE NEEDS THIS', from: 0, to: 1, x: 0.5 })
check('a strike’s size, as the kit draws it: under a tenth of the frame tall, most of its width', e.half > 0.03 && e.half < 0.06 && e.xs[0] < 0.2 && e.xs[1] > 0.8, e)

// ── HOW IT WENT, SAID ──
check('said on the card: placed off the face, not at all and why, or partly', facesSaid({ clips: 3, read: 3, missed: [] }) === 'Titles placed off the face (MVP looked at all 3 clips).' && /usual spots: MVP could not see where the face is \(MVP’s video server is being updated\)/.test(facesSaid({ clips: 2, read: 0, missed: ['MVP’s video server is being updated'] })) && /on 1 of 3 clips/.test(facesSaid({ clips: 3, read: 1, missed: ['the look took too long'] })) && facesSaid({ clips: 0, read: 0, missed: [] }) === '')

// ── WIRED ──
const SRV = read('ingest-service/server.js'), RES = read('lib/review-edit-server.ts')
check('the video server takes small stills of a video in one download', /app\.post\('\/frames'/.test(SRV) && /\.slice\(0, 30\)/.test(SRV) && /scale=\$\{width\}:-2/.test(SRV))
check('each clip is looked at once (B-roll under a voice too, for the arrow at the product), beside the director’s calls, kept on the clip, tried again after ten minutes when it failed', /const faceJobs = eachLimited\(/.test(RES) && /mapClipFaces\(\{ url: String\(p\.outputs!\.vertical\.url\)/.test(RES) && /if \(!p \|\| !url \|\| looks\.has\(id\)\) continue/.test(RES) && /10 \* 60_000/.test(RES) && /await faceJobs/.test(RES) && /or is what the shot shows/.test(FACE_SYSTEM))
check('each video placed with its clips’ maps: titles off the face, punches toward it, how it went said', /faces, focus: faceFocus\(faces\)/.test(RES) && /placedBy/.test(RES))

;(async () => {
  const gone = await mapClipFaces({ url: 'https://x/y.mp4', seconds: 6, who: { userId: 'u', tier: 'admin' }, frames: async () => ({ ok: false, status: 404, error: 'not found' }) })
  check('a video server from before step 3: no map, and said why', gone.samples.length === 0 && gone.missed === 'MVP’s video server is being updated', gone)
  const none = await mapClipFaces({ url: 'https://x/y.mp4', seconds: 6, who: { userId: 'u', tier: 'admin' }, frames: async () => ({ ok: true, data: { stills: [] } }) })
  check('no stills: no call, and said', none.missed === 'its stills could not be taken', none)
  if (failures.length) { console.error(`face map: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
  console.log('face map: stills every half second, boxes only; K55’s strike moves under the chin to 0.665 (shipped 0.67), BEFORE moves off a head that fills the top, the product held up is kept clear, what cannot be kept clear is said; each clip looked at once and kept')
})()
