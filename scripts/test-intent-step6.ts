// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EDITING WITH INTENT, STEP 6: THE REST THAT FITS A TALKING HEAD
// (intent-editing-prompt.md 4.3, 4.7, 4.10, 4.11; look-kit-prompt.txt 4.2.12,
// 4.2.19, 4.3.4, 4.3.5, 4.3.6, 4.3.10): the checklist ticked as each item is
// named, chapter strips for a list (Movira v1, the creator's pick), the lower
// third for the product's name, the boarding pass for a place, the gift tag
// (only where it clears the face) and confetti on a payoff. Left out, and why:
// the stopwatch (MVP cuts dead air, so the video's clock is shorter than the
// real setup and would understate it) and callouts (they need where the part
// is, which only B-roll shows).

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { checkIntent, intentToKit, atIntensity, soundOffRead, intentSystem, MOMENT_DEVICES, type IntentWord, type IntentPlan, type IntentMoment } from '../lib/intent-director'
import { withIntent, type IntentKept } from '../lib/intent-run'
import type { FaceSample } from '../lib/face-map'

const require = createRequire(import.meta.url)
const KIT = require('../ingest-service/kit/kit.js')
const KR = require('../ingest-service/kit-render.js')

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 600)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const timed = (text: string): IntentWord[] => text.split(' ').map((t, i) => ({ text: t, start: Math.round((0.1 + i * 0.4) * 1000) / 1000, end: Math.round((0.1 + i * 0.4 + 0.35) * 1000) / 1000 }))
const at = (ws: IntentWord[], t: string, nth = 1) => { let n = 0; return ws.findIndex((w) => w.text.replace(/[^\p{L}\p{N}']/gu, '').toLowerCase() === t.toLowerCase() && ++n === nth) }
const plan = (moments: IntentMoment[], structure: IntentPlan['structure'] = { device: 'none', beat: null }): IntentPlan => ({ beats: [], structure, moments, inserts: [], skipped: [] })
const ALL = { devices: [...MOMENT_DEVICES] }
const stops = (p: IntentPlan, ws: IntentWord[], product?: string) => checkIntent(p, { words: ws, ...ALL, product }).filter((x) => x.level === 'stop')

check('the director knows the new devices, each said', ['check', 'lower', 'pass', 'gift', 'confetti'].every((d) => (MOMENT_DEVICES as readonly string[]).includes(d) && intentSystem().includes(`\n- ${d}: `)))
check('every new piece is in the kit, the same file in the preview', ['pass', 'gifttag', 'confetti', 'lower', 'chapter'].every((s) => KIT.TITLE_STYLES.includes(s)) && typeof KIT.CHECKLIST === 'function' && read('public/look-kit/kit.js') === read('ingest-service/kit/kit.js'))

// ── THE CHECKLIST (K54: "His list" ticks Shell, Wheels, Handle and Zippers as she names them) ──
const K54 = timed('My husband travels a lot. Here is his list. The shell is hard. The wheels spin all the way. The handle locks at his height. And the zippers never catch. Link below.')
const hook: IntentMoment = { beat: 'h', device: 'title', text: 'HIS LIST', word_i: 0, dur: 2 }
const item = (t: string, head?: string): IntentMoment => ({ beat: 'l', device: 'check', text: t.toUpperCase(), ...(head ? { sub: head } : {}), word_i: at(K54, t), dur: 2 })
const PL = plan([hook, item('shell', 'HIS LIST'), item('wheels'), item('handle'), item('zippers')], { device: 'checklist', beat: 'l' })
check('K54: the checklist passes its checks', stops(PL, K54).length === 0, stops(PL, K54))
const kL = intentToKit(PL, K54, { seconds: 14, ctaFrom: K54[at(K54, 'Link')].start, style: 'slam' })
check('K54: every item up front, each ticked on the word where it is named, its heading, ending before the call to action', !!kL.checklist && kL.checklist.items.map((x) => x.text).join(',') === 'SHELL,WHEELS,HANDLE,ZIPPERS' && kL.checklist.items.every((x, k) => Math.abs(x.at - K54[at(K54, ['shell', 'wheels', 'handle', 'zippers'][k])].start) < 0.01) && kL.checklist.title === 'HIS LIST' && kL.checklist.from < kL.checklist.items[0].at && kL.checklist.to <= K54[at(K54, 'Link')].start - 0.1, kL.checklist)
check('K54: the captions move down under it', kL.captionsY === 0.8)
check('K54 at Clean: the hook and the checklist, its structure', atIntensity(PL, K54, 'clean').moments.length === 5)
check('a checklist of one is stopped; a checklist beside numbered tags is a second list device', stops(plan([hook, item('shell')], { device: 'checklist', beat: null }), K54).some((x) => /checklist of one/.test(x.text)) && stops(plan([hook, item('shell'), item('wheels'), { beat: 't', device: 'tag', text: '1', word_i: at(K54, 'handle'), dur: 2 }], { device: 'checklist', beat: null }), K54).some((x) => /"1" is a second list device: this video counts with a checklist/.test(x.text)))
const cleanL = KR.cleanKitPlan({ checklist: { ...kL.checklist, color: '#1f9d55' } }, 14)
check('the video server keeps the checklist', !!cleanL?.checklist && cleanL.checklist.items.length === 4 && cleanL.checklist.title === 'HIS LIST')
const tickAt = (t: number) => (/stroke-dashoffset="([\d.]+)"/.exec(KIT.frame(cleanL, t)) || [])[1]
check('drawn: the first tick is not there before "shell", and drawn just after it', tickAt(kL.checklist!.items[0].at - 0.1) === '1' && tickAt(kL.checklist!.items[0].at + 0.4) === '0', [tickAt(kL.checklist!.items[0].at - 0.1), tickAt(kL.checklist!.items[0].at + 0.4)])
const wL = withIntent({ titles: [], cta: { variant: 'pill', text: 'SEE IT', from: 12, to: 14 } }, { key: 'k', at: 'a', read: [], device: 'checklist', warnings: [], dropped: [], kit: { titles: [], progress: null, checklist: { ...kL.checklist!, to: 13.5 }, captionsY: 0.8 } })
check('laid into the look, ending before the end cue', (wL?.checklist as { to: number }).to === 11.9)

// ── CHAPTER STRIPS (Movira v1-clean, the creator's pick: "1 · COMPRESSION" at y 0.62) ──
const M = timed('Five differences. First the compression. Second it glides on. Third bamboo. Link below.')
const chap = (n: number, w: string, sub: string): IntentMoment => ({ beat: 'l', device: 'tag', style: 'chapter', text: String(n), sub, word_i: at(M, w), dur: 2 })
const kC = intentToKit(plan([{ beat: 'h', device: 'title', text: 'FIVE DIFFERENCES', word_i: 0, dur: 2 }, chap(1, 'First', 'COMPRESSION'), chap(2, 'Second', 'GLIDES ON'), chap(3, 'Third', 'BAMBOO')], { device: 'list_tags', beat: 'l' }), M, { seconds: 12, ctaFrom: M[at(M, 'Link')].start, style: 'slam' })
const strips = kC.titles.filter((t) => t.style === 'chapter')
check('a list as chapter strips, low across the frame where Movira’s went (top edge 0.61, shipped 0.62), each on its ordinal', strips.length === 3 && strips.every((t) => Math.abs((t.y ?? 0) - 0.62) < 0.015) && strips[0].text === '1' && strips[0].sub === 'COMPRESSION', strips)

// ── THE LOWER THIRD, THE BOARDING PASS ──
const K = timed('Meet the Kings Loot Carry-On Plus. In the new year it is coming skiing with us in British Columbia. Then Vegas.')
const lower = (t: string): IntentMoment => ({ beat: 'n', device: 'lower', text: t, sub: 'COVERED FOR LIFE', word_i: at(K, 'Kings'), dur: 3 })
check('a lower third with the product’s name passes; one with a name neither said nor the product’s is stopped; a second is stopped', stops(plan([hook, lower('KINGS LOOT CARRY-ON PLUS')]), K, 'Kings Loot Carry-On Plus').length === 0 && stops(plan([hook, lower('TUMI 19 DEGREE')]), K, 'Kings Loot').some((x) => /neither said nor the product/.test(x.text)) && stops(plan([hook, lower('KINGS LOOT'), { ...lower('KINGS LOOT'), word_i: at(K, 'skiing') }]), K, 'Kings Loot').some((x) => /second lower third/.test(x.text)))
const pass = (t: string, w: string): IntentMoment => ({ beat: 'p', device: 'pass', text: t, sub: 'FROM:HOME · TO:THE SLOPES', word_i: at(K, w), dur: 2.5 })
check('a boarding pass for a place said around it passes; one for a place not said there is stopped', stops(plan([hook, pass('BRITISH COLUMBIA', 'British')]), K).length === 0 && stops(plan([hook, pass('ASPEN', 'skiing')]), K).some((x) => /a place not named around/.test(x.text)))
const kP = intentToKit(plan([hook, lower('KINGS LOOT CARRY-ON PLUS'), pass('BRITISH COLUMBIA', 'British')]), K, { seconds: 10, ctaFrom: null, style: 'slam' })
const lt = kP.titles.find((t) => t.style === 'lower')!, ps = kP.titles.find((t) => t.style === 'pass')!
check('the video server keeps the lower third at its left edge', KR.cleanKitPlan({ titles: [{ style: 'lower', text: 'KINGS LOOT', from: 0, to: 3, x: 0.07, y: 0.6 }] }, 5).titles[0].x === 0.07)
check('placed: the lower third by its top left corner, the long place on two lines', lt.x === 0.07 && (lt.y ?? 0) > 0.55 && ps.text === 'BRITISH\nCOLUMBIA' && ps.x === 0.5, kP.titles)
check('the lower third fits the frame however long the name', (() => { const h = KIT.frame({ titles: [{ style: 'lower', text: 'KINGS LOOT CARRY-ON PLUS EXPANDABLE', from: 0, to: 3, x: 0.07, y: 0.6 }] }, 1.5) as string; const fs = Number(/font:800 ([\d.]+)px Montserrat/.exec(h)![1]); return fs * 35 * 0.66 <= 1080 * 0.83 + 1 })())

// ── THE GIFT TAG: only where it clears the face ──
const G = timed('This one is for him. Half of it is mine though.')
const gift: IntentMoment = { beat: 'g', device: 'gift', text: 'HIS GIFT', sub: '(HALF IS MINE)', word_i: at(G, 'for'), dur: 2.5 }
const PG = plan([hook, gift])
const noMap = intentToKit(PG, G, { seconds: 6, ctaFrom: null, style: 'slam' })
check('without a face map the gift tag is left out, and said why', !noMap.titles.some((t) => t.style === 'gifttag') && noMap.notes.some((n) => /gift tag "HIS GIFT" was left out: .*no face map/.test(n)), noMap.notes)
const side: FaceSample[] = Array.from({ length: 12 }, (_, i) => ({ t: i * 0.5, face: [0.05, 0.12, 0.3, 0.26], product: null }))
const big: FaceSample[] = Array.from({ length: 12 }, (_, i) => ({ t: i * 0.5, face: [0.08, 0.1, 0.84, 0.62], product: null }))
const sideK = intentToKit(PG, G, { seconds: 6, ctaFrom: null, style: 'slam', faces: side })
check('with the face high and to the side, the tag is placed clear of it', sideK.titles.some((t) => t.style === 'gifttag' && (t.y ?? 0) - 0.18 > 0.38), sideK.titles)
const bigK = intentToKit(PG, G, { seconds: 6, ctaFrom: null, style: 'slam', faces: big })
check('with a face filling the frame, the tag is left out rather than swung across it, and said', !bigK.titles.some((t) => t.style === 'gifttag') && bigK.notes.some((n) => /would not swing across the face/.test(n)), bigK.notes)

// ── CONFETTI ON A PAYOFF ──
const W = timed('Four tests. It twirls. It has pockets. It moves. It holds up close. Four for four. Now go.')
const conf = (w: string): IntentMoment => ({ beat: 'c', device: 'confetti', text: w, word_i: at(W, w), dur: 1.8 })
const PC = plan([{ beat: 'h', device: 'title', text: '4 TESTS', word_i: 0, dur: 2 }, conf('go')])
check('confetti on the payoff passes; on the hook, or a second burst, is stopped', stops(PC, W).length === 0 && stops(plan([PC.moments[0], { ...conf('tests'), word_i: 1 }]), W).some((x) => /Confetti on the hook/.test(x.text)) && stops(plan([PC.moments[0], conf('Four'), conf('go')]), W).some((x) => /second confetti burst/.test(x.text)))
const kCf = intentToKit(PC, W, { seconds: 14, ctaFrom: null, style: 'slam' })
check('confetti is Bold, drawn as a burst on its word, and never part of the sound-off read', atIntensity(PC, W, 'story').moments.length === 1 && atIntensity(PC, W, 'bold').moments.length === 2 && kCf.titles.some((t) => t.style === 'confetti' && Math.abs(t.from - W[at(W, 'go')].start) < 0.01) && soundOffRead(PC, W).join() === '4 TESTS')
check('the kit draws thirty bits that fall away', (KIT.frame({ titles: [{ style: 'confetti', text: 'go', from: 0, to: 1.8 }] }, 0.5).match(/border-radius:(50%|2px)/g) || []).length === 30)

// ── LEFT OUT, ON PURPOSE ──
const D = read('lib/intent-director.ts')
check('no stopwatch and no callout in the director (the reasons are in this file’s header and the report)', !/stopwatch|callout/.test((/MOMENT_DEVICES = \[[^\]]*\]/.exec(D) || [''])[0]))

if (failures.length) { console.error(`intent step 6: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('intent step 6: K54’s checklist ticks each item on its word, Movira’s chapter strips sit where they shipped, the lower third and boarding pass only say what is said, the gift tag only where it clears the face, confetti once on a payoff; the stopwatch and callouts left out and said why')
