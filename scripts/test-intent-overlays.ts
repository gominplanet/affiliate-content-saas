// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE OVERLAYS (Seb, 2026-12-08: "can trybe mvp plus create contextual
// overlays inside of video builder? ... overlays like pointing arrows,
// flashing text for CTA". His picks: an arrow at the product, found in the
// shot; flashing CTA text; a CTA mid-video; reaction stickers; placed by MVP
// from the words, changed or taken out on the video's card). Open to Pro and
// TRYBE MVP Plus since he watched the reel (scripts/look-kit/kit.html?reel=overlays).
//
// Run: npx tsx scripts/test-intent-overlays.ts
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { readIntent, checkIntent, intentToKit, arrowAim, levelsOf, withEdits, soundOffRead, keepPassing, OVERLAY_DEVICES, CTA_STYLES, REACT_KINDS, type IntentPlan, type IntentMoment, type IntentWord } from '../lib/intent-director'
import { withIntent } from '../lib/intent-run'
import { DEVICE_WORDS, reviewRows } from '../lib/intent-review'
import type { FaceSample } from '../lib/face-map'

const require = createRequire(import.meta.url)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const KIT: any = require('../ingest-service/kit/kit.js')
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { cleanKitPlan }: any = require('../ingest-service/kit-render.js')
const read = (p: string) => readFileSync(p, 'utf8')
const fails: string[] = []
const check = (name: string, ok: boolean, got?: unknown) => { if (!ok) fails.push(`${name}${got !== undefined ? `\n     got: ${JSON.stringify(got).slice(0, 400)}` : ''}`) }

// ── THE KIT DRAWS THEM ──
check('the kit draws an arrow, a reaction and a flashing cue, and the video server keeps them', KIT.TITLE_STYLES.includes('arrow') && KIT.TITLE_STYLES.includes('react') && KIT.CUE_VARIANTS.includes('flash'))
check('the flashing cue swaps under 3 times a second (the safe limit for flashing light)', KIT.FLASH_HZ > 0 && KIT.FLASH_HZ < 3, KIT.FLASH_HZ)
const flashAt = (f: number) => KIT.CUE({ variant: 'flash', text: 'Tap the cart' }, f, 90)
check('and it does flash: its colours swap within a quarter second, and come back', flashAt(20) !== flashAt(28) && flashAt(20).replace(/scale\([^)]*\)/, '') === flashAt(35).replace(/scale\([^)]*\)/, ''))
const arrow = KIT.TITLE.arrow({ text: 'This one', x: 0.22, y: 0.2, tx: 0.4, ty: 0.36 }, 20, 60)
check('the arrow is drawn to the product, its label in capitals, and never rings it (the circle is banned)', /THIS ONE/.test(arrow) && /<path d="M/.test(arrow) && !/<circle|<ellipse/.test(arrow))
check('every reaction is drawn as shapes, never an emoji the video server has no font for', REACT_KINDS.every((k) => KIT.REACT_KINDS.includes(k)) && REACT_KINDS.every((k) => { const h = KIT.TITLE.react({ text: k }, 10, 48); return h.length > 300 && !/[\u{1F300}-\u{1FAFF}☀-➿]/u.test(h) }))
const caps = { style: 'pop', words: [{ text: 'Tap', start: 5.1, end: 5.3 }, { text: 'the', start: 5.3, end: 5.4 }, { text: 'cart', start: 5.4, end: 5.7 }] }
const plain = KIT.frame({ captions: caps }, 5.2), lifted = KIT.frame({ captions: caps, cues: [{ variant: 'flash', text: 'Tap the cart', from: 5, to: 7.5 }] }, 5.2)
check('a cue mid-video is drawn, and the captions lift above it while it is up, as under the end cue', /TAP THE CART/.test(lifted) && /top:1344px/.test(plain) && /top:1152px/.test(lifted), [plain.slice(0, 120), lifted.slice(0, 120)])
const kept = cleanKitPlan({ titles: [{ style: 'arrow', text: 'Look', from: 1, to: 3, x: 0.8, y: 0.3, tx: 0.5, ty: 0.45 }], cues: [{ variant: 'flash', text: 'Tap the cart', from: 5, to: 7 }, { variant: 'flash', text: '50% off today', from: 8, to: 10 }, { variant: 'pill', text: 'Free gift', from: 11, to: 12 }] }, 20)
check('the video server keeps where the arrow points and the cues, refusing sale words as the end cue does', kept?.titles?.[0]?.tx === 0.5 && kept?.titles?.[0]?.ty === 0.45 && kept?.cues?.length === 1 && kept.cues[0].text === 'Tap the cart', kept)
check('the picker and the reel draw the very same kit file', read('ingest-service/kit/kit.js') === read('public/look-kit/kit.js'))

// ── THE DIRECTOR CHOOSES THEM FROM THE WORDS ──
const said = 'Stop scrolling. Look at this one right here. It works overnight and honestly it is so good. Tap the cart to grab yours before the weekend. Last thing. The link is below.'
const words: IntentWord[] = said.split(' ').map((text, i) => ({ text, start: Math.round((0.1 + i * 0.4) * 100) / 100, end: Math.round((0.1 + i * 0.4 + 0.35) * 100) / 100 }))
const at = (w: string, from = 0) => words.findIndex((x, i) => i >= from && x.text.replace(/[.,]/g, '').toLowerCase() === w)
const M = (device: IntentMoment['device'], text: string, word_i: number, more: Partial<IntentMoment> = {}): IntentMoment => ({ beat: 'b', device, text, word_i, dur: 2, ...more })
const base: IntentPlan = { beats: [], structure: { device: 'none', beat: null }, inserts: [], skipped: [], moments: [
  M('title', 'STOP SCROLLING', 0),
  M('arrow', 'THIS ONE', at('look')),
  M('react', 'fire', at('good')),
  M('cta', 'TAP THE CART', at('tap'), { style: 'flash' }),
] }
check('the director is offered the three overlays', ['arrow', 'cta', 'react'].every((d) => (OVERLAY_DEVICES as string[]).includes(d)) && [...CTA_STYLES].includes('flash'))
const readBack = readIntent({ beats: [], structure: { device: 'none' }, moments: [{ device: 'react', text: 'HEART', word_i: 3 }, { device: 'react', style: 'wow', text: 'whoa', word_i: 9 }] })
check('a reaction is read as one of the kinds the kit draws, from its words or its style', readBack?.moments[0].text === 'heart' && readBack?.moments[1].text === 'wow' && readBack?.moments[1].style === 'wow', readBack?.moments)
const ok = checkIntent(base, { words })
check('a plan with an arrow, a reaction and a mid-video CTA passes', !ok.some((x) => x.level === 'stop'), ok)
const stops = (p: IntentPlan) => checkIntent(p, { words }).filter((x) => x.level === 'stop').map((x) => x.text)
const plus = (...ms: IntentMoment[]) => ({ ...base, moments: [...base.moments, ...ms] })
check('a CTA mid-video never shows a price, a discount or "free"', stops(plus(M('cta', '50% OFF TODAY', at('weekend')))).some((t) => /a price, a discount/.test(t)))
check('a CTA on the hook is stopped', stops(plus(M('cta', 'SHOP NOW', 1))).some((t) => /on the hook/.test(t)))
check('a CTA inside the closing call to action is stopped (the end cue covers it)', stops(plus(M('cta', 'LINK BELOW', at('link')))).some((t) => /closing call to action/.test(t)))
check('two CTAs less than 6 s apart are stopped', stops(plus(M('cta', 'GRAB YOURS', at('grab')))).some((t) => /at least 6 seconds apart/.test(t)))
check('an arrow label is a word or three', stops(plus(M('arrow', 'LOOK AT THIS ONE HERE', at('it')))).some((t) => /a word or three/.test(t)))
check('a reaction on the hook, or one the kit does not draw, is stopped', stops(plus(M('react', 'heart', 1))).some((t) => /on the hook/.test(t)) && stops(plus(M('react', 'skull', at('weekend')))).some((t) => /not a reaction sticker/.test(t)))
const lv = levelsOf(base, words)
check('levels: the title is the hook; the arrow and the CTA show at Story; a reaction at Bold', lv.get(base.moments[0]) === 'clean' && lv.get(base.moments[1]) === 'story' && lv.get(base.moments[3]) === 'story' && lv.get(base.moments[2]) === 'bold', [...lv.values()])
const early = keepPassing({ ...base, moments: [M('arrow', 'THIS ONE', 0), M('title', 'STOP SCROLLING', 0)] }, { words })
check('an overlay is never taken for the hook title', !early.dropped.some((d) => /hook title/.test(d)) && levelsOf(early.plan!, words).get(early.plan!.moments[1]) === 'clean', early.dropped)
check('with the sound off it reads the titles, the arrow and the CTA, not the sticker', soundOffRead(base, words).join(' | ') === 'STOP SCROLLING | THIS ONE | TAP THE CART', soundOffRead(base, words))

// ── PLACED ON THE FRAME ──
const product: [number, number, number, number] = [0.3, 0.38, 0.32, 0.3], face: [number, number, number, number] = [0.32, 0.08, 0.36, 0.22]
const aim = arrowAim(product, 'THIS ONE', face)
const inBox = (x: number, y: number, b: number[], pad = 0) => x >= b[0] - pad && x <= b[0] + b[2] + pad && y >= b[1] - pad && y <= b[1] + b[3] + pad
const labelHits = (b: number[]) => !!aim && aim.xs[0] < b[0] + b[2] && aim.xs[1] > b[0] && aim.y - 0.03 < b[1] + b[3] && aim.y + 0.03 > b[1]
const len = aim ? Math.hypot(aim.tx - aim.x, (aim.ty - aim.y) / 0.5625) : 0
check('the arrow points at the product: its tip on the product, its label clear of the face and the product, a real arrow long', !!aim && inBox(aim.tx, aim.ty, product, 0.001) && !labelHits(face) && !labelHits(product) && len >= 0.3 && len <= 0.75, { aim, len })
check('no clear spot, no arrow', arrowAim([0.02, 0.1, 0.96, 0.7], 'THIS ONE', null) === null)
const faces: FaceSample[] = Array.from({ length: 40 }, (_, i) => ({ t: i * 0.5, face, product: i * 0.5 >= 1.5 && i * 0.5 <= 6 ? product : null }))
const kit = intentToKit(base, words, { seconds: 15, ctaFrom: null, style: 'highlight', faces })
const a = kit.titles.find((t) => t.style === 'arrow'), r = kit.titles.find((t) => t.style === 'react')
check('placed: the arrow on "Look", aimed at the product held up then', !!a && a.from === words[at('look')].start && a.tx != null && inBox(a.tx, a.ty!, product, 0.001), kit.titles)
check('placed: the reaction high on the side, off the face', !!r && r.y! <= 0.45 && (r.x === 0.8 || r.x === 0.2), r)
check('placed: the CTA flashing on "Tap", over before the end', kit.cues.length === 1 && kit.cues[0].variant === 'flash' && kit.cues[0].text === 'TAP THE CART' && kit.cues[0].from === words[at('tap')].start && kit.cues[0].to <= 15, kit.cues)
const noProduct = intentToKit(base, words, { seconds: 15, ctaFrom: null, style: 'highlight', faces: faces.map((f) => ({ ...f, product: null })) })
check('no product in the shot: no arrow, and said', !noProduct.titles.some((t) => t.style === 'arrow') && noProduct.notes.some((n) => /The arrow "THIS ONE" was left out: the product is not in the shot/.test(n)), noProduct.notes)
const noMap = intentToKit(base, words, { seconds: 15, ctaFrom: null, style: 'highlight', faces: null })
check('no look at the video: no arrow, and said', !noMap.titles.some((t) => t.style === 'arrow') && noMap.notes.some((n) => /has not looked at where the product is/.test(n)), noMap.notes)
const busyLow = intentToKit({ ...base, moments: [...base.moments, M('title', 'WORKS OVERNIGHT', at('tap') - 2, { dur: 4 })] }, words, { seconds: 15, ctaFrom: null, style: 'highlight', faces })
check('a CTA waits for a low title to finish, or is left out and said', busyLow.cues.length === 0 ? busyLow.notes.some((n) => /call to action "TAP THE CART" was left out/.test(n)) : busyLow.cues[0].from > words[at('tap')].start, { cues: busyLow.cues, notes: busyLow.notes })

// ── CHANGED ON THE CARD ──
const edited = withEdits(base, [{ i: 3, style: 'chevrons', at: 'x' }, { i: 2, style: 'heart', at: 'x' }, { i: 1, text: 'LOOK', at: 'x' }])
check('on the card: a CTA can flash or take a cue look, a reaction its kind, an arrow its words', edited.moments[3].style === 'chevrons' && edited.moments[2].text === 'heart' && edited.moments[1].text === 'LOOK', edited.moments)
check('and they are named in a member’s words', DEVICE_WORDS.arrow === 'Arrow at the product' && DEVICE_WORDS.cta === 'Call to action' && DEVICE_WORDS.react === 'Reaction sticker')
const rows = reviewRows(base, words, 'bold', [])
check('the card offers each CTA look and each sticker', JSON.stringify(rows.find((x) => x.device === 'cta')?.styles) === JSON.stringify([...CTA_STYLES]) && JSON.stringify(rows.find((x) => x.device === 'react')?.styles) === JSON.stringify([...REACT_KINDS]))

// ── INTO THE VIDEO ──
const laid = withIntent({ cta: { variant: 'pill', text: 'Shop now', from: 12, to: 15 }, titles: [] }, { key: 'k', at: 'x', read: [], device: 'none', warnings: [], dropped: [], kit: { titles: [], progress: null, captionsY: null, cues: [{ variant: 'flash', text: 'TAP THE CART', from: 9, to: 13 }, { variant: 'flash', text: 'LATE', from: 11.8, to: 13 }] } })
check('laid into the look: each CTA mid-video ends before the end cue, one too close to it left out', JSON.stringify(laid?.cues) === JSON.stringify([{ variant: 'flash', text: 'TAP THE CART', from: 9, to: 11.9 }]), laid?.cues)
const RES = read('lib/review-edit-server.ts'), FM = read('lib/face-map.ts')
check('the product is found on B-roll under a voice as well as in talking takes', /if \(!p \|\| !url \|\| looks\.has\(id\)\) continue/.test(RES) && /faces: p\.info\?\.faces\?\.samples \}/.test(RES) && /or is what the shot shows/.test(FM))
// OPEN to Pro and TRYBE MVP Plus (Seb, 2026-12-08: "Open the overlays to Pro and Plus"), wherever the Video Builder is.
const ROUTE = read('app/api/review-edit/route.ts'), PLAN = read('lib/trybe-plan.ts')
check('open to Pro and TRYBE MVP Plus: the same gate as the Video Builder, in the page and where each video is made', /export function lookKitOpen\(tier: unknown, trybePlan[^)]*\): boolean \{\s*return videoBuilderOpen\(tier, trybePlan\)/.test(PLAN) && /lookKit: lookKitOpen\(g\.tier, g\.trybePlan\)/.test(ROUTE) && /intentEdit: lookKitOpen\(g\.tier, g\.trybePlan\)/.test(ROUTE) && /const kitAllowed = await kitOpenFor\(db, first\.user_id\)/.test(RES) && /return \(await kitOpenFor\(db, row\.user_id\)\) \? settings\.kit : null/.test(RES) && /look_kit: 'labs'/.test(read('lib/labs-preview.ts')) && /intent_edit: 'labs'/.test(read('lib/labs-preview.ts')))
check('the reel shows every overlay, drawn through the kit’s own frame', /reel=overlays|get\('reel'\) === 'overlays'/.test(read('scripts/look-kit/kit.html')) && /MVPKit\.frame\(seg\.plan/.test(read('scripts/look-kit/kit.html')) && /REEL === 'overlays'/.test(read('scripts/look-kit/render.cjs')))

if (fails.length) { console.error('intent overlays failed:\n - ' + fails.join('\n - ')); process.exit(1) }
console.log('✅ intent overlays: an arrow aimed at the product held up, a flashing CTA mid-video under 3 flashes a second, reaction stickers drawn as shapes; chosen from the words, checked (no sale words, not on the hook, spaced), placed off the face and out of the titles’ way, changed on the card, kept by the video server')
