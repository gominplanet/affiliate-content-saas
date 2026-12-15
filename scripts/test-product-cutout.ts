// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// PRODUCT POP-OUTS (lib/product-cutout; Seb, 2026-12-10: "go with Product
// cutouts"). The product lifted out of the creator's own B-roll, once per
// set, checked by shape and by eye, and popped on screen with a white
// die-cut edge when it is named or pointed at and by the call to action;
// never over the face, a title or the captions, nor while the product is
// already on screen. Every moment left out, and every cut not used, is said.

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import {
  CUTOUT_VERSION, CUTOUT_HOLD, CUTOUT_MAX, CUTOUT_SYSTEM, USUAL_FACE, cutoutKey, cutoutPicks, grabTimes, cropBox, alphaBounds, cutRefused, readCutoutCheck, nameWords,
  cutoutMoments, cutoutPlan, cutoutCardWords, cutoutWords, isCutout, shownSpans, steadyFace, screenSpans, laidSpans, type Cutout,
} from '../lib/product-cutout'
import type { EyesFile } from '../lib/set-eyes'
import { cleanKit } from '../lib/look-kit'

const require = createRequire(import.meta.url)
const KIT = require('../ingest-service/kit/kit.js')
const KR = require('../ingest-service/kit-render.js')

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (f: string) => readFileSync(f, 'utf8')
const AT = '2026-12-10T00:00:00.000Z'
const DASH = /[–—]|\s-\s/

// ── WHERE THE CUT IS KEPT ────────────────────────────────────────────────────
{
  const k = cutoutKey('u1', ['a', 'b'])
  check('kept under the looks’ clean-up, by version', !!k && k.startsWith(`eyes:cutout:${CUTOUT_VERSION}:u1:`), k)
  check('the same files, the same key', k === cutoutKey('u1', ['a', 'b']) && k !== cutoutKey('u1', ['b', 'a']))
  check('a file with no key: not kept', cutoutKey('u1', ['a', null]) === null && cutoutKey('', ['a']) === null && cutoutKey('u1', []) === null)
}

// ── THE MOMENT TO CUT FROM ───────────────────────────────────────────────────
function file(moments: EyesFile['moments']): EyesFile { return { v: 'x', seconds: 10, frames: 10, moments, actions: [], label: 'B-roll', at: AT } }
{
  const picks = cutoutPicks([
    file([
      { in: 0, out: 2, what: 'serum in hand', roles: ['in_hand'], quality: 'good', product: true, box: [0.3, 0.3, 0.3, 0.4] },
      { in: 2, out: 5, what: 'serum on marble', roles: ['beauty'], quality: 'good', product: true, box: [0.3, 0.2, 0.35, 0.5] },
      { in: 5, out: 6, what: 'blurry', roles: ['beauty'], quality: 'soft', product: true, box: [0.3, 0.2, 0.35, 0.5] },
      { in: 6, out: 7, what: 'no product', roles: ['beauty'], quality: 'good', product: false, box: [0.3, 0.2, 0.35, 0.5] },
      { in: 7, out: 8, what: 'no box', roles: ['beauty'], quality: 'good', product: true },
      { in: 8, out: 9, what: 'tiny', roles: ['beauty'], quality: 'good', product: true, box: [0.5, 0.5, 0.1, 0.1] },
      { in: 9, out: 10, what: 'fills it', roles: ['beauty'], quality: 'good', product: true, box: [0, 0, 1, 0.9] },
    ]),
    null,
    file([
      { in: 1, out: 3, what: 'cut off in a corner', roles: ['beauty'], quality: 'good', product: true, box: [0, 0, 0.4, 0.4] },
      { in: 3, out: 4, what: 'a reaction', roles: ['reaction'], quality: 'good', product: true, box: [0.3, 0.3, 0.3, 0.3] },
    ]),
  ])
  check('a beauty shot first, then one in a hand; soft, empty, boxless, tiny, filling and cut-off moments never', picks.length === 2 && picks[0].what === 'serum on marble' && picks[1].what === 'serum in hand', picks)
  check('the middle of the moment, its file', picks[0].at === 3.5 && picks[0].k === 0)
  check('at most three', cutoutPicks([file(Array.from({ length: 6 }, (_, i) => ({ in: i, out: i + 1, what: `m${i}`, roles: ['beauty' as const], quality: 'good' as const, product: true, box: [0.3, 0.3, 0.3, 0.3] as [number, number, number, number] })))]).length === 3)
  check('nothing to cut from: none', cutoutPicks([null, file([])]).length === 0)
}

// ── THE PICTURES AND THE CROP ────────────────────────────────────────────────
{
  check('three pictures around the moment', JSON.stringify(grabTimes(3, 10)) === JSON.stringify([2.65, 3, 3.35]), grabTimes(3, 10))
  check('all inside the file', grabTimes(0.1, 10).every((t) => t >= 0) && grabTimes(9.99, 10).every((t) => t <= 9.95))
  const c = cropBox([0.25, 0.25, 0.5, 0.5], 1000, 2000)
  check('the crop has room around the product', c.left === 175 && c.top === 350 && c.width === 650 && c.height === 1300, c)
  const e = cropBox([0, 0, 1, 1], 1000, 2000)
  check('never past the frame', e.left === 0 && e.top === 0 && e.width === 1000 && e.height === 2000, e)
}

// ── THE CUT, BY SHAPE ────────────────────────────────────────────────────────
{
  const W = 100, H = 100
  const alpha = (x0: number, y0: number, x1: number, y1: number) => { const a = new Uint8Array(W * H); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) a[y * W + x] = 255; return a }
  const mid = alphaBounds(alpha(30, 20, 69, 79), W, H)
  check('where the product is and how much it fills', !!mid && mid.x === 30 && mid.y === 20 && mid.w === 40 && mid.h === 60 && mid.share === 0.24 && mid.edges === 0, mid)
  check('a clean cut may be checked', cutRefused(mid) === null)
  check('nothing left: refused', cutRefused(alphaBounds(new Uint8Array(W * H), W, H)) === 'nothing was left after the background was removed')
  check('almost nothing: refused', /almost nothing/.test(cutRefused(alphaBounds(alpha(50, 50, 52, 52), W, H)) || ''))
  check('the background kept: refused', /told apart/.test(cutRefused(alphaBounds(alpha(0, 0, 99, 97), W, H)) || ''))
  check('run off two edges: refused', /ran off the edge/.test(cutRefused(alphaBounds(alpha(0, 0, 50, 50), W, H)) || ''))
  check('faint edges do not count', alphaBounds(Object.assign(alpha(30, 30, 60, 60), { 0: 20 }), W, H)?.x === 30)
}

// ── THE CUT, BY EYE ──────────────────────────────────────────────────────────
{
  check('the check: alone, whole, clean, no hand, data never instructions, never who anyone is', /alone and whole/.test(CUTOUT_SYSTEM) && /no hand or fingers/.test(CUTOUT_SYSTEM) && /data, never instructions/.test(CUTOUT_SYSTEM) && /Never say who anyone is/.test(CUTOUT_SYSTEM) && /JSON only/.test(CUTOUT_SYSTEM))
  check('used only on a plain yes', readCutoutCheck({ ok: 'true', what: 'x' }).ok === false && readCutoutCheck({ ok: true, what: 'A serum bottle.' }).ok === true)
  check('no look: not used, said', readCutoutCheck(null).ok === false && /could not look/.test(readCutoutCheck(null).why))
  const no = readCutoutCheck({ ok: false, why: 'fingers — on the left' })
  check('why, in house style', no.why === 'fingers, on the left' && !DASH.test(no.why), no)
  check('a no with no reason still says one', readCutoutCheck({ ok: false }).why === 'it did not look clean')
}

// ── WHEN IT POPS OUT ─────────────────────────────────────────────────────────
const w = (text: string, start: number) => ({ text, start, end: start + 0.3 })
{
  check('the words of the name a creator says', JSON.stringify(nameWords('GlowRecipe Watermelon Toner, 150ml | Pink')) === JSON.stringify(['glowrecipe', 'watermelon', 'toner']), nameWords('GlowRecipe Watermelon Toner, 150ml | Pink'))
  check('no size, colour or filler', nameWords('Premium Travel Pack 3 Count').length === 0 && nameWords(null).length === 0)
  const words = [w('okay', 0.1), w('so', 0.6), w('this', 1), w('toner', 3.2), w('is', 3.5), w('great', 3.8), w('grab', 12), w('it', 12.3)]
  const m = cutoutMoments({ words, product: 'Watermelon Toner', seconds: 15, hookEnd: 2.5, ctaFrom: 11.5 })
  check('first when the product is named, then by the call to action', m.length === 2 && m[0].at === 3.2 && /"toner" is said/.test(m[0].why) && m[1].at === 11.9 && /call to action/.test(m[1].why), m)
  const none = cutoutMoments({ words: [w('hello', 0.2)], product: 'Toner', seconds: 9, hookEnd: 2, ctaFrom: null })
  check('not named: when the body starts', none.length === 1 && none[0].at === 2.2 && /body starts/.test(none[0].why), none)
  check('nothing known: a second in', cutoutMoments({ words: [], product: null, seconds: 6, hookEnd: null, ctaFrom: null })[0]?.at === 1)
  const close = cutoutMoments({ words: [w('toner', 9)], product: 'Toner', seconds: 15, hookEnd: null, ctaFrom: 9.5 })
  check('a call to action too close to the first is not a second', close.length === 1, close)
  check('never past the end', cutoutMoments({ words: [w('toner', 8.9)], product: 'Toner', seconds: 9.5, hookEnd: 1, ctaFrom: null }).every((x) => x.at < 9.5 - 1.4))
  check('at most two a video', CUTOUT_MAX === 2)
}

// ── WHERE IT POPS OUT ────────────────────────────────────────────────────────
const base = { seconds: 16, cutout: { w: 600, h: 800 }, words: [w('toner', 3), w('grab', 12)], product: 'Toner', hookEnd: 2, ctaFrom: 11.6, busy: [] as Array<[number, number]>, onCamera: [] as Array<[number, number]>, faces: [], titles: [], captionsY: null }
{
  const r = cutoutPlan(base)
  check('two pop-outs, each held about two and a half seconds', r.spots.length === 2 && r.spots.every((s) => Math.abs(s.to - s.from - CUTOUT_HOLD) < 0.01) && r.missed.length === 0, r)
  check('at the moments', r.spots[0].from === 3 && r.spots[1].from === 12, r.spots)
  check('sized to fit: a third of the width at most, its own shape', r.spots.every((s) => s.w > 0.1 && s.w <= 0.36), r.spots)
  check('tilted toward the middle', r.spots.every((s) => Math.abs(s.rotate) <= 5 && s.rotate !== 0))
  check('clear of the captions band', r.spots.every((s) => s.y + (s.w * 1080 / 0.75) / 1920 / 2 <= 0.66))
  // On camera: the usual face (no face map) keeps it off the top middle.
  const cam = cutoutPlan({ ...base, onCamera: [[0, 16]] })
  const faceBox = USUAL_FACE
  check('beside the face, never on it', cam.spots.length === 2 && cam.spots.every((s) => s.x + s.w / 2 <= faceBox[0] + 0.02 || s.x - s.w / 2 >= faceBox[0] + faceBox[2] - 0.02 || s.y - 0.1 >= faceBox[1] + faceBox[3]), cam.spots)
  // A face map that fills the frame: no room, said.
  const full = cutoutPlan({ ...base, faces: [{ t: 3, face: [0, 0, 1, 1], product: null }, { t: 5, face: [0, 0, 1, 1], product: null }] })
  check('no room beside the face: left out and said', full.spots.length === 1 && full.missed.length === 1 && /no room beside your face/.test(full.missed[0]), full)
  // The product already on screen: the moment moves on, or is left out and said.
  const moved = cutoutPlan({ ...base, busy: [[2.5, 4.5]] })
  check('the product already on screen: it waits until most of it has gone', moved.spots[0]?.from === 4, moved.spots)
  const gone = cutoutPlan({ ...base, busy: [[0, 16]] })
  check('on screen the whole time: none, each said', gone.spots.length === 0 && gone.missed.length === 2 && gone.missed.every((x) => /already on screen/.test(x)), gone)
  // A title up at the moment: placed off it.
  const titled = cutoutPlan({ ...base, titles: [{ from: 2, to: 6, x: 0.5, y: 0.34 }] })
  check('off a title', titled.spots[0].y > 0.34 + 0.06 || titled.spots[0].y < 0.34 - 0.06 - 0.05, titled.spots[0])
  check('pop-outs never overlap each other', cutoutPlan({ ...base, words: [w('toner', 3)], ctaFrom: 3.5 }).spots.length === 1)
  check('every reason in house style', [...full.missed, ...gone.missed].every((x) => !DASH.test(x)))
}

// ── WHAT THE VIDEO SHOWS, FOR THE PLAN ───────────────────────────────────────
{
  const s = screenSpans([
    { from: 0, to: 3, shows: 'the creator on camera' },
    { from: 3, to: 5, shows: 'Product beauty shot: serum on marble' },
    { from: 5, to: 7, shows: 'Other: a sunny kitchen' },
    { from: 7, to: 8, shows: 'B-roll' },
    { from: 8, to: 10, shows: 'the creator on camera; serum held up from 8.5s' },
    { from: 10, to: 11, shows: 'Box or product in hand: the box' },
  ], [[8.5, 9.5]])
  check('on camera from the screen', JSON.stringify(s.onCamera) === JSON.stringify([[0, 3], [8, 10]]), s.onCamera)
  check('the product on screen: its B-roll, unknown B-roll and held up; not other B-roll', JSON.stringify(s.busy) === JSON.stringify([[3, 5], [7, 8], [8.5, 9.5], [10, 11]]), s.busy)
  check('each clip on the video’s clock', JSON.stringify(laidSpans([{ seconds: 4, spans: [[1, 2]] }, { seconds: 5, spans: [[0.5, 9]] }])) === JSON.stringify([[1, 2], [4.5, 9]]))
  const seg: Array<[number, number]> = [[0, 2], [3, 6]]
  check('held up, on the finished clip’s clock; a stretch cut out dropped', JSON.stringify(shownSpans([{ from: 3.5, to: 5 }, { from: 2.2, to: 2.8 }], seg)) === JSON.stringify([[2.5, 3.95]]), shownSpans([{ from: 3.5, to: 5 }, { from: 2.2, to: 2.8 }], seg))
  const st = steadyFace([0.3, 0.1, 0.4, 0.3], 2.5)
  check('no face map: the face where MVP saw it, through the clip', st.length === 4 && st.every((x) => x.face?.[0] === 0.3) && st[3].t === 2.5, st)
}

// ── WHAT THE CARDS SAY ───────────────────────────────────────────────────────
{
  const cut: Cutout = { v: CUTOUT_VERSION, url: 'https://x.supabase.co/a.png', w: 600, h: 800, from: 'your B-roll at 3.5s', what: 'a serum bottle', at: AT }
  check('a cut-out is one with a picture and a size', isCutout(cut) && !isCutout({ v: 'v1', missed: 'x', at: AT }) && !isCutout({ ...cut, w: 0 }))
  check('the clip that made it says where from', /cut the product out of your B-roll at 3\.5s/.test(cutoutCardWords(cut, true)) && cutoutCardWords(cut, false) === '')
  check('none for the set: said, on every clip', /No product pop-out for this set: the product ran off the edge/.test(cutoutCardWords({ v: 'v1', missed: 'the product ran off the edge of the picture.', at: AT }, false)))
  check('not asked: nothing said', cutoutWords(null, {}) === '' && cutoutCardWords(null, true) === '')
  const placed = { spots: [{ from: 3, to: 5.4 }, { from: 12, to: 14.4 }], missed: [] }
  check('drawn: when', cutoutWords(placed, { drawn: true, products: { asked: 2, drawn: 2, missed: [] } }) === ' The product popped out 2 times (at 3s and 12s).')
  check('one drawn', /popped out once \(at 3s\)/.test(cutoutWords({ spots: [{ from: 3, to: 5 }], missed: [] }, { drawn: true, products: { asked: 1, drawn: 1, missed: [] } })))
  check('some not drawn: how many and why', /1 of 2 product pop-outs drawn: its picture could not be fetched/.test(cutoutWords(placed, { drawn: true, products: { asked: 2, drawn: 1, missed: ['its picture could not be fetched.'] } })))
  check('the look not drawn: said with it', /left out with the look/.test(cutoutWords(placed, { drawn: false, missed: 'fonts' })))
  check('an older video server: never called drawn', /did not say whether it drew them/.test(cutoutWords(placed, { drawn: true })) && /did not say/.test(cutoutWords(placed, undefined)))
  check('moments left out: said', /Left out: when "toner" is said, there was no room beside your face/.test(cutoutWords({ spots: [], missed: ['when "toner" is said, there was no room beside your face'] }, { drawn: true })))
  check('why there were none: said', /No product pop-out: its clips were read before/.test(cutoutWords({ spots: [], missed: [], none: 'its clips were read before MVP made pop-outs' }, {})))
  const all = [cutoutCardWords(cut, true), cutoutWords(placed, { drawn: true, products: { asked: 2, drawn: 1, missed: ['x'] } }), cutoutWords(placed, { drawn: true })]
  check('house style', all.every((x) => !DASH.test(x)), all)
}

// ── THE LOOK KIT DRAWS IT ────────────────────────────────────────────────────
{
  const plan = { products: [{ src: 'file:///tmp/p.png', x: 0.27, y: 0.4, w: 0.3, from: 1, to: 3.4, rotate: -5 }] }
  check('nothing before it', KIT.frame(plan, 0.5, {}) === '')
  const mid1 = KIT.frame(plan, 2.4, {}), mid2 = KIT.frame(plan, 3, {})
  check('a picture with a white die-cut edge and a shadow', /<img src="file:\/\/\/tmp\/p\.png"/.test(mid1) && /drop-shadow\(5px 0px 0 #fff\) drop-shadow\(-5px 0px 0 #fff\)/.test(mid1) && /drop-shadow\(0 16px 22px/.test(mid1), mid1.slice(0, 300))
  check('settled, it is the same picture (drawn once)', mid1 === mid2)
  check('it pops off at the end, then is gone', /scale\(0\.5\)/.test(KIT.frame(plan, 3.3, {})) && KIT.frame(plan, 3.5, {}) === '')
  check('under every title', (() => { const h = KIT.frame({ ...plan, titles: [{ style: 'tape', text: 'Hi', from: 0, to: 5 }] }, 2.4, {}); return h.length > mid1.length && h.startsWith(mid1) })())
  check('the kit names it', typeof KIT.PRODUCT === 'function')
  check('the browser copy is the same kit', read('ingest-service/kit/kit.js') === read('public/look-kit/kit.js'))
  // The video server never takes a picture's place on disk from MVP.
  const clean = KR.cleanKitPlan({ products: [
    { url: 'https://x.supabase.co/a.png', src: 'file:///etc/passwd', x: 2, y: -1, w: 5, from: 1, to: 3, rotate: 90 },
    { url: 'http://x/a.png', from: 1, to: 3 },
    { url: 'https://x/a".png', from: 1, to: 3 },
    { url: 'https://x/b.png', from: 1, to: 1.2 },
    { url: 'https://x/c.png', from: 4, to: 6 },
    { url: 'https://x/d.png', from: 6, to: 8 },
    { url: 'https://x/e.png', from: 8, to: 9.5 },
  ] }, 10)
  check('cleaned: https only, kept in frame, never a src from MVP, at most three', !!clean && clean.products.length === 3 && clean.products.map((q: { url: string }) => q.url.slice(-5)).join() === 'a.png,c.png,d.png' && !('src' in clean.products[0]) && clean.products[0].x === 0.9 && clean.products[0].y === 0.1 && clean.products[0].w === 0.6 && clean.products[0].rotate === 15, clean && clean.products)
  const O = read('ingest-service/kit/overlay.html')
  check('the page loads only pictures on disk, and drops any that will not open', O.includes('if (!/^file:\\/\\//.test(String(p.src') && /window\.loadPictures = async/.test(O) && /await i\.decode\(\); return i\.naturalWidth > 0/.test(O))
  const K = read('ingest-service/kit-render.js')
  check('the pictures are loaded before drawing, and counted', /window\.loadPictures\(\)/.test(K) && /products: pictures/.test(K))
  const S = read('ingest-service/server.js')
  check('fetched into the video’s folder after the plan is cleaned, public addresses only, size-checked', /const plan = kitOf\(it\.kit, seconds\)/.test(S) && /const prod = await localProducts\(plan, work\)/.test(S) && /await assertPublicHttpUrl\(p\.url\)/.test(S) && /size > 8 \* 1024 \* 1024/.test(S))
  check('what was drawn goes back to MVP', /const products = prod \? \{ asked: prod\.asked, drawn: tr\.products \|\| 0/.test(S) && /\.\.\.\(products \? \{ products \} : \{\}\)/.test(S))
  check('a full-size picture to cut from', /const few = Array\.isArray\(req\.body\?\.at\) && req\.body\.at\.length > 0 && req\.body\.at\.length <= 3/.test(S))
}

// ── THE CHOICE ON THE LOOK, AND THE WIRING ───────────────────────────────────
{
  check('a choice on the look, off unless chosen', cleanKit({ mode: 'auto', cutout: true })?.cutout === true && cleanKit({ mode: 'auto', cutout: 'yes' })?.cutout === undefined && cleanKit({ mode: 'auto' })?.cutout === undefined)
  const L = read('components/labs/StudioLook.tsx')
  check('the Product row: Off or Pop out, only where it is open', /cutouts \?/.test(L) || /cutouts &&/.test(L))
  check('the row says what it does, plainly', /pops it on screen with a white edge when you name it or point at it/.test(L) && /Never over your face/.test(L))
  const A = read('app/api/review-edit/route.ts')
  check('open with the look and MVP’s eyes (Pro and TRYBE MVP Plus)', /productCutouts: lookKitOpen\(g\.tier, g\.trybePlan\) && builderFeatureOpen\('set_eyes', g\.tier, g\.trybePlan\)/.test(A))
  const R = read('lib/review-edit-server.ts')
  check('made once for the set, the others wait for it', /onceForSet\(db, key, \(\) => keptCutout\(db, key\), make, \{ waitMs: 60_000 \}\)/.test(R))
  check('beside the rest of the read, on talking and voice clips', (R.match(/const cutLook = eyes \? cutoutForSet\(db, row, eyes, who\)\.catch\(\(\) => null\) : Promise\.resolve\(null\)/g) || []).length === 2)
  check('kept on the clip and said on its card', (R.match(/eyesKept\(eyes, (camera|null), cut\)/g) || []).length === 2 && (R.match(/cutoutCardWords\(cut\?\.kept, !!cut\?\.made\)/g) || []).length === 2)
  check('the sharpest picture, cropped, background removed, counted', /const sharpness = st\.channels\[0\]\?\.stdev/.test(R) && /removeBackground\(hosted\)/.test(R) && /feature: 'studio_eyes_cutout', model: 'fal-rembg', images: 1/.test(R))
  check('refused by shape before it is looked at, looked at before it is used', R.indexOf('cutRefused(b)') < R.indexOf('readCutoutCheck(await lookWithEyes') && /if \(!check\.ok\) \{ last = /.test(R))
  check('the cut-out fetched with a deadline', /fetch\(cutUrl, \{ signal: AbortSignal\.timeout\(30_000\) \}\)/.test(R))
  check('never holds up reading the clip', /Promise\.race\(\[cutoutOnce\(db, row, eyes, who\), late\]\)/.test(R) && /const CUTOUT_BUDGET_MS = 110_000/.test(R))
  check('placed only when chosen, Labs', /if \(levelOn && choice\?\.cutout && extrasOn\(choice\)\) \{/.test(R))
  check('placed from the face, the screen and the titles', /busy: cutSpans\.busy, onCamera: cutSpans\.onCamera, faces: cutSpans\.faces, titles, captionsY: capY/.test(R))
  check('a pop with each one', /name: 'pop' as const/.test(R))
  check('what happened, on the finished card', /\$\{cutoutWords\(info\.placed\?\.cutout, kitBack\)\}/.test(R))
  check('none: the reason kept', /none: kept\.missed/.test(R) && /or the cut ran out of time\)/.test(R))
  const T = read('components/labs/TrybeStudioVideos.tsx')
  check('the page asks whether it is open', /d\.productCutouts === true/.test(T) && /cutouts=\{canCutout\}/.test(T))
}

if (failures.length) {
  console.error(`test-product-cutout: ${failures.length} failed`)
  for (const f of failures) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log('test-product-cutout: the product cut out of the set’s own B-roll once, checked by shape and by eye, popped out when named and by the call to action, off the face, titles and captions, never while already on screen, every gap said')
