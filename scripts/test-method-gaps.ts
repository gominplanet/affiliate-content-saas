// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE LAST GAPS BETWEEN MVP AND SEB'S LOCAL EDITOR (Seb, 2026-11-28: "Build
// everything that remains to fill every single gap."). Titles kept off faces
// and the logo from where the catalog saw them, the circle drawn on the
// problem area itself, a shot slowed to fill its line (never below 0.8x),
// never two pieces of one take in a row, a failed viewer check fixed and made
// again (up to three looks), the finished file's own flash scan, each look's BEFORE and AFTER
// labels, a track made for each look and kept only when it holds no voice,
// Whisper large-v3, the videos named by their hook, and one round of
// questions before anything is made.

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { readBox, readCatalogReply, CATALOG_SYSTEM, type CatalogClip } from '../lib/shot-catalog'
import { planAccents, SPOT_BANDS } from '../lib/accents'
import { roleWindows, MIN_SPEED, VARIATION_LOOKS, LOOK_MUSIC, type LineTime } from '../lib/variation'
import { fixFor, nextFix, LOOK_ROUNDS } from '../lib/studio-learned'
import { bedName, MOODS, STYLES, TEMPOS } from '../lib/music-bed'

const require = createRequire(import.meta.url)
const EF = require('../ingest-service/edit-filters.js') as {
  centreAt: (xy: { x: number; y: number }, W: number, H: number, w: number, h: number) => { x: number; y: number }
  flashScan: (log: string, seconds: number) => { cuts: number; flashes: number[] }
  LABEL_STYLES: Record<string, { font: string; color: string; box: string | null }>
  splitShotArgs: (o: Record<string, unknown>) => string[]
  voiceoverPlanned: (total: number, clipFrames: number[], plan: unknown[], joins?: unknown[]) => Array<{ clip: number; from: number; frames: number; speed?: number }> | null
}

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

const W = (t: string, s: number) => t.split(' ').map((x, i) => ({ start: Math.round((s + i * 0.35) * 100) / 100, end: Math.round((s + i * 0.35 + 0.3) * 100) / 100, text: x }))
const line = (id: string, kind: LineTime['kind'], at: number, end: number, say: string, film = ''): LineTime => ({ line: id, kind, at, end, say, film, words: W(say, at + 0.06) })
const mk = (n: number, seconds: number, moments: CatalogClip['moments']): CatalogClip => ({ n, name: `c${n}.mov`, bytes: 1, url: `https://x/u/source-edit-${n}.mp4`, path: `u/source-edit-${n}.mp4`, seconds, scenes: [], shaky: [], handsOnly: [], moments, label: '', looked: 8, at: 'now' })

// ── Where the faces, the problem and the logo are ─────────────────────────────
check('a box is four numbers inside the frame', JSON.stringify(readBox([0.1, 0.2, 0.3, 0.4])) === '[0.1,0.2,0.3,0.4]')
check('a box outside the frame, empty or malformed is dropped', readBox([0.9, 0.2, 0.5, 0.4]) === null && readBox([0.1, 0.2, 0.01, 0.4]) === null && readBox([0.1, 0.2, 0.3]) === null && readBox('face') === null && readBox([-0.1, 0, 0.3, 0.3]) === null)
const cat = readCatalogReply({ moments: [{ in: 0, out: 3, what: 'hairline, before', roles: ['before'], boxes: { face: [0.3, 0.1, 0.4, 0.3], subject: [0.2, 0.5, 0.4, 0.2], logo: 'none', other: [0, 0, 1, 1] } }] }, { n: 1, seconds: 4, shaky: [], handsOnly: [] })
check('the catalog keeps where the face and the problem are, only those it can read', !!cat.moments[0]?.boxes?.face && !!cat.moments[0].boxes.subject && !cat.moments[0].boxes.logo && !('other' in (cat.moments[0].boxes ?? {})), cat.moments[0])
check('the catalog asks where faces, the subject and the logo are, never who anyone is', /face/.test(CATALOG_SYSTEM) && /logo/.test(CATALOG_SYSTEM) && /never who anyone is/i.test(CATALOG_SYSTEM))

// ── Titles off faces and the logo; the circle on the problem ──────────────────
const lines = [line('H1', 'hook', 0, 2.6, 'Chances are you are overlooking this.'), line('B1a', 'body', 3, 6, 'Look at this hairline in seconds flat.'), line('C1', 'cta', 6.3, 8.4, 'Order two and save forty percent.')]
const face = (box: [number, number, number, number]) => [mk(1, 9, [{ id: 'R1.1', in: 0, out: 9, what: 'hairline, before', roles: ['before'], steady: 'yes', boxes: { face: box, subject: [0.2, 0.5, 0.4, 0.2] } }])]
const wins = [{ at: 0, clip: 0, from: 0, len: 8.4 }]
const pick = { word: { line: 'B1a', text: 'IN SECONDS', on: 'seconds' } }
const spotOf = (clips: CatalogClip[], extra: Record<string, unknown> = {}) => planAccents({ look: 'punch', lines, windows: wins, clips, pick, offer: '40% OFF', seconds: 8.4, ...extra }).find((a) => a.kind === 'word')?.spot
check('a title moves off a face in the upper band', spotOf(face([0.3, 0.26, 0.4, 0.12])) === 'center')
check('a face over the upper and middle bands sends the title low', spotOf(face([0.3, 0.26, 0.4, 0.25])) === 'safe-lower')
check('no face, the title sits high in the 4:5 area', spotOf(face([0.3, 0.9, 0.2, 0.05])) === 'safe-upper')
check('the bands are inside the 4:5 area', Object.values(SPOT_BANDS).every(([a, b]) => a >= 285 / 1920 - 0.01 && b <= (285 + 1350) / 1920 + 0.01 && a < b))
check('after a viewer check found a title on a face, titles start low', spotOf(face([0.3, 0.9, 0.2, 0.05]), { lower: true }) === 'safe-lower')
check('a talking video keeps its titles low, off the face, where no B-roll covers it', planAccents({ look: 'punch', lines, windows: [], clips: [], pick, offer: '', seconds: 8.4, talking: true }).find((a) => a.kind === 'word')?.spot === 'safe-lower')
const circle = planAccents({ look: 'punch', lines, windows: wins, clips: face([0.3, 0.1, 0.4, 0.1]), pick, offer: '', seconds: 8.4 }).find((a) => a.kind === 'circle')
check('the circle is drawn on the problem area itself', !!circle?.xy && Math.abs(circle.xy.x - 0.4) < 0.01 && Math.abs(circle.xy.y - 0.6) < 0.01, circle)
check('the video server centres a picture on a point, kept inside the frame', JSON.stringify(EF.centreAt({ x: 0.5, y: 0.5 }, 1080, 1920, 200, 100)) === '{"x":440,"y":910}' && JSON.stringify(EF.centreAt({ x: 0, y: 1 }, 1080, 1920, 200, 100)) === '{"x":0,"y":1820}')
const EFS = read('ingest-service/edit-filters.js'), SRV = read('lib/review-edit-server.ts')
check('a picture with a point is placed on it, else by its spot name', /spec\.xy && Number\.isFinite\(Number\(spec\.xy\.x\)\)[^\n]*centreAt\(spec\.xy, W, H, w, h\) : placeAt\(spec\.position/.test(EFS))
check('the accents are sent with their point and the viewer check’s fixes', /\.\.\.\(a\.xy \? \{ xy: a\.xy \} : \{\}\)/.test(SRV) && /drawAccent\(a, look, \{ big: !!fix\?\.offerBig, small: !!fix\?\.smaller \}\)/.test(SRV) && /lower: !!fix\?\.lower/.test(SRV) && /let fix: MakeFix \| undefined = jn\?\.fix/.test(SRV) && /talking: !!jn\.talking/.test(SRV))

// ── Slowed to fill its line, never below 0.8x ─────────────────────────────────
const two = [mk(1, 4, [{ id: 'R1.1', in: 0, out: 2.6, what: 'box on the counter', roles: ['beauty'], steady: 'yes' }]), mk(2, 8, [{ id: 'R2.1', in: 0, out: 3.2, what: 'tapping', roles: ['application_close'], steady: 'yes' }, { id: 'R2.2', in: 3.2, out: 6, what: 'after', roles: ['after'], steady: 'yes' }])]
const tl = [line('H1', 'hook', 0, 2.8, 'Your hair could look thicker.'), line('B1', 'body', 3, 6, 'One tap and it fills in.'), line('C1', 'cta', 6.2, 8, 'Get yours today.')]
const slow = roleWindows({ lines: tl, picks: [{ line: 'H1', moments: ['R1.1'] }, { line: 'B1', moments: ['R2.1'] }, { line: 'C1', moments: ['R2.2'] }], clips: two, seconds: 8, hookKind: null })
const first = slow[0]
check('a moment a little short for its line fills it slowed down, not with a filler shot', first?.clip === 0 && first.len === 3 && !!first.speed && first.speed >= MIN_SPEED && first.speed < 1 && slow[1]?.at === 3, slow)
const tooShort = roleWindows({ lines: [line('H1', 'hook', 0, 4.8, 'Your hair could look thicker than ever before.'), tl[2]], picks: [{ line: 'H1', moments: ['R1.1'] }], clips: two, seconds: 8, hookKind: null })
check('a moment far too short is never slowed below 0.8x', tooShort.every((w) => !w.speed || w.speed >= MIN_SPEED), tooShort)
check('the video server plays a slowed shot slowed, the speed checked again', /setpts=\(PTS-STARTPTS\)\/\$\{sh\.speed \|\| 1\}/.test(read('ingest-service/server.js')))
const vp = EF.voiceoverPlanned(240, [120, 240], [{ at: 0, clip: 0, from: 0, len: 3, speed: 0.867 }, { at: 3, clip: 1, from: 0, len: 5, speed: 0.5 }])
check('the plan keeps a speed from 0.8x up and drops one below it', !!vp && vp[0]?.speed === 0.867 && !vp.slice(1).some((s) => s.clip === 1 && s.speed), vp)

// ── Never two pieces of one take in a row ─────────────────────────────────────
const takes = [mk(1, 6, [{ id: 'R1.1', in: 0, out: 1.6, what: 'hairline', roles: ['before'], steady: 'yes' }, { id: 'R1.2', in: 1.6, out: 6, what: 'mirror', roles: ['other'], steady: 'yes' }]), mk(2, 5, [{ id: 'R2.1', in: 0, out: 5, what: 'compact', roles: ['in_hand'], steady: 'yes' }])]
const apart = roleWindows({ lines: [line('B1', 'body', 0, 5, 'Look at this before one tap.'), line('C1', 'cta', 5.2, 7, 'Get yours.')], picks: [{ line: 'B1', moments: ['R1.1'] }, { line: 'C1', moments: [] }], clips: takes, seconds: 7, hookKind: null })
check('spare footage comes from another clip than the shot before it', apart[0]?.clip === 0 && apart[1]?.clip === 1, apart)

// ── A failed viewer check fixed and made once more ────────────────────────────
check('an offer hard to read is drawn bolder', JSON.stringify(fixFor(['The offer is too small to read at a glance'])) === '{"offerBig":true}')
check('a title on a face moves the titles lower', fixFor(['The title covers her face'])?.lower === true)
check('a title outside the frame is drawn a size smaller', fixFor(['The end cue runs outside the yellow frame'])?.smaller === true)
check('a body that never answers its hook is said, never hidden by a remake', fixFor(['The body never answers the hook']) === null)
const r1 = nextFix(undefined, ['The offer is too small to read'])
const r2 = r1 && nextFix(r1.fix, ['The title covers her face'])
check('three looks at most, like Seb’s three rounds of stills: the first make and two made again', LOOK_ROUNDS === 3 && r1?.fix.rounds === 1 && r2?.fix.rounds === 2 && nextFix(r2!.fix, ['The end cue runs outside the frame']) === null, [r1, r2])
check('the fixes add up from round to round', !!r2?.fix.offerBig && !!r2.fix.lower && JSON.stringify(r2.added) === '["lower"]')
check('a round with nothing new to fix stops: the same video made again would say the same', nextFix(r1!.fix, ['The offer still does not read']) === null)
check('a video made once by the earlier code counts as one round', nextFix({ offerBig: true, remade: true }, ['The title covers the logo'])?.fix.rounds === 2)
check('each round is made again by the make line and said', /const next = v && !v\.pass \? nextFix\(info\.joined\.fix, v\.problems\) : null/.test(SRV) && /status: 'ready_to_make', attempts: 0, outputs, made_at: madeAt, info: again/.test(SRV) && /look \$\{next\.fix\.rounds\} of \$\{LOOK_ROUNDS\}/.test(SRV) && /MVP is fixing it \(/.test(SRV))

// ── The finished file's own flash scan ────────────────────────────────────────
const scan = EF.flashScan('pts_time:1.000 x\npts_time:1.200 x\npts_time:3.000 x\npts_time:0.010 x\npts_time:9.990 x', 10)
check('every cut of the finished file counted, a shot under 0.3 s found', scan.cuts === 3 && JSON.stringify(scan.flashes) === '[1.2]', scan)
check('the video server scans the finished file and the report uses it first', /flashScan: flashScan\(log, built\.seconds\)/.test(read('ingest-service/server.js')) && /flashScan\?\.flashes\)[^\n]*flashScan\.flashes\.length : flashes\(info\.joined\.windows/.test(SRV))

// ── Each look's BEFORE and AFTER labels ───────────────────────────────────────
check('every look has its own label style', VARIATION_LOOKS.every((l) => !!EF.LABEL_STYLES[l.id]) && new Set(Object.values(EF.LABEL_STYLES).map((s) => s.font)).size === 5)
const lab = EF.splitShotArgs({ top: { file: 'a.mp4', from: 0 }, bottom: { file: 'b.mp4', from: 1 }, frames: 30, w: 1080, h: 1920, labelStyle: 'bright', out: 'o.mp4' }).join(' ')
check('the bright look writes its labels by hand, no box', /font='Permanent Marker'/.test(lab) && !/text='BEFORE'[^,]*box=1/.test(lab))
check('an unknown look falls back to the punch labels', /font='Anton'/.test(EF.splitShotArgs({ top: { file: 'a', from: 0 }, bottom: { file: 'b', from: 0 }, frames: 1, w: 1080, h: 1920, labelStyle: 'nope', out: 'o' }).join(' ')))
check('the hand written font is installed on the video server', /PermanentMarker-Regular\.ttf/.test(read('ingest-service/Dockerfile')))
check('each video sends its look to the split screen', /labelStyle: lookFor\(row\.info\.joined\.k\)\.id/.test(SRV) && /labelStyle: typeof body\.voiceover\.labelStyle === 'string'/.test(read('ingest-service/server.js')))

// ── A track for each look ─────────────────────────────────────────────────────
check('each look asks for music MVP can make', VARIATION_LOOKS.every((l) => { const m = LOOK_MUSIC[l.id]; return !!m && m.moods.every((x) => MOODS.some((c) => c.id === x)) && m.styles.every((x) => STYLES.some((c) => c.id === x)) && TEMPOS.some((t) => t.id === m.tempo) }))
check('each look’s track is said as what is made', VARIATION_LOOKS.every((l) => { const m = LOOK_MUSIC[l.id]; return m.styles.every((s) => m.says.includes((STYLES.find((c) => c.id === s)!.label).toLowerCase())) }), Object.values(LOOK_MUSIC).map((m) => m.says))
check('a track is named by its styles, moods and tempo', bedName({ styles: ['hiphop'], moods: ['confident'], tempo: 'medium' }) === 'Hip hop, confident, medium tempo' && bedName({}) === 'A music track')
const MB = read('app/api/music-bed/route.ts')
check('a track made for a look is kept by itself only when the voice check heard no voice', /const auto = body\.autoAccept === true && v\.check === 'clean'/.test(MB) && /status: v\.check === 'voices' \? 'rejected' : auto \? 'accepted' : 'preview'/.test(MB))
check('no music select names a column music_beds does not have', !/from\('music_beds'\)\.select\('[^']*\blabel\b/.test(SRV), SRV.match(/from\('music_beds'\)\.select\('[^']*'/g))
check('each video plays its look’s own track first, then the rotation', /if \(k != null && perLook\?\.\[lookFor\(k\)\.id\]\)/.test(SRV) && SRV.indexOf('perLook?.[lookFor(k).id]') < SRV.indexOf('if (k != null && k > 0)'))
const TS = read('app/api/labs/trybe-studio/route.ts')
check('the set keeps which track goes with which look, ids checked', /action === 'music_looks'/.test(TS) && /\/\^\[0-9a-f-\]\{36\}\$\/i\.test\(v\)/.test(TS) && /saveOptions\(\{ musicLooks: next \}\)/.test(TS))

// ── One round of questions, the names, the listening ──────────────────────────
const LN = read('components/labs/StudioLines.tsx')
check('one round of questions before anything is made, each with MVP’s recommendation', /Before MVP makes them/.test(LN) && /MVP recommends cutting/.test(LN) && /one track per look, each in its own genre \(recommended\)/.test(LN) && /each with captions and a copy without \(recommended\)/.test(LN) && /Change it in the Scripts step/.test(LN))
check('one press makes a track for each look in the set', /Make a track for each look/.test(LN) && /autoAccept: true/.test(LN) && /action: 'music_looks', map/.test(LN) && /if \(r\.status === 429\) break/.test(LN))
check('a track the voice check refused is said, not counted', /the voice check heard a voice in it, so it was not used/.test(LN))
check('the videos are named like Seb’s files: the plan’s id and the hook’s words', /name: `\$\{prefix\} \$\{x\.m\.id\} \$\{\(hook\?\.onScreen \|\| hook\?\.say \|\| ''\)/.test(read('app/api/review-edit/route.ts')))
check('the words are heard by Whisper large-v3', /version: '3'/.test(read('lib/shorts-transcribe.ts')))

// The words on screen: quoted strings and JSX text, with ${...} code taken out.
const shown = (src: string) => { const c = src.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '').replace(/\$\{[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, ' '); return [...c.matchAll(/'([^'\n]*)'|`([^`\n]*)`|>([^<>{}\n]+)</g)].map((m) => m[1] ?? m[2] ?? m[3] ?? '').join('\n') }
const noDash = (s: string) => !/[\u2013\u2014]| - /.test(shown(s))
check('no dashes in what the creator reads', noDash(LN.slice(LN.indexOf('Before MVP makes them') - 400, LN.indexOf('Before MVP makes them') + 3000)) && Object.values(LOOK_MUSIC).every((m) => noDash(m.says)))

if (failures.length) { console.error(`method gaps: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('method gaps: all checks passed')
