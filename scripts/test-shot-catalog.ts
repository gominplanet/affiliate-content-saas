// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE SHOT CATALOG (lib/shot-catalog; Seb, 2026-11-28: "i want MVP to work
// like my claude local editor works"). Kerablend-shaped: a clip with a shaky
// swing, a BEFORE and an AFTER from the same angle, a box whose ingredient
// panel lists parabens against the line "No chemicals, no mess.", and a
// fiber macro the sheet asks for that was never filmed.

import { readFileSync } from 'node:fs'
import { readCatalogReply, steadyStart, catalogAsk, readCheckReply, claimFix, applyClaims, catalogShots, checkWords, readCatalog, checkAsk, CATALOG_SYSTEM, CHECK_SYSTEM, type CatalogClip } from '../lib/shot-catalog'
import { mixPieces, mixWords, captionGate, type LineTable, type LineTake } from '../lib/voice-lines'
import type { ModularScripts } from '../lib/studio-scripts'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

// ── One clip looked at ────────────────────────────────────────────────────────
const clip = { n: 2, seconds: 8, shaky: [[4.4, 5.2]] as Array<[number, number]>, handsOnly: [[0.5, 2.6]] as Array<[number, number]> }
const reply = {
  moments: [
    { in: 0.2, out: 2.8, what: 'Hands pull the compact out of its box', roles: ['unboxing', 'in_hand', 'bogus'], avoid: '' },
    { in: 2.5, out: 3.6, what: 'overlaps the one before', roles: ['beauty'] },
    { in: 2.9, out: 4.3, what: 'The compact on the counter, wall behind', roles: ['beauty'] },
    { in: 4.3, out: 5.3, what: 'Camera swings to the window', roles: ['other'], avoid: 'camera swing at 4.54 s — blur' },
    { in: 5.4, out: 5.9, what: 'too short', roles: ['beauty'] },
    { in: 6, out: 9, what: 'The crown from above, thin spot visible', roles: ['before'] },
  ],
  label: 'Ingredients: Kaolin, Mica, Methylparaben, Propylparaben', matters: true,
}
const got = readCatalogReply(reply, clip)
check('moments inside the clip, at least 0.8 s, never overlapping, numbered by the clip', got.moments.map((m) => m.id).join() === 'R2.1,R2.2,R2.3,R2.4' && got.moments[3].out === 8, got.moments.map((m) => [m.id, m.in, m.out]))
check('roles only from the list', got.moments[0].roles.join() === 'unboxing,in_hand')
check('steady from the video server’s own measure: hands only is usable, the swing is not', got.moments[0].steady === 'hands' && got.moments[1].steady === 'yes' && got.moments[2].steady === 'no')
check('what to avoid and the label kept, dashes taken out', got.moments[2].avoid === 'camera swing at 4.54 s, blur' && /Methylparaben/.test(got.label) && got.matters)
check('a shot never starts inside a shaky stretch', steadyStart({ id: 'x', in: 4.6, out: 7, what: '', roles: ['beauty'], steady: 'yes' }, [[4.4, 5.2]]) === 5.2 && steadyStart({ id: 'x', in: 4.6, out: 5.5, what: '', roles: ['beauty'], steady: 'yes' }, [[4.4, 5.2]]) === null)
check('no answer: no moments, never made up', readCatalogReply(null, clip).moments.length === 0)
const ask = catalogAsk({ name: 'IMG_1.MOV', seconds: 8, scenes: [2.9], shaky: clip.shaky, handsOnly: clip.handsOnly, stills: [0.5, 1.5], product: 'Kerablend' })
check('the model is told the scene cuts, the shake and the stills, never the file name', /SCENE CUTS AT: 2\.9s/.test(ask) && /CAMERA MOVING \(shaky\): 4\.4-5\.2s/.test(ask) && /HANDS ONLY, CAMERA STILL: 0\.5-2\.6s/.test(ask) && !/IMG_1/.test(ask))
check('the look is told never to judge by the name, and that the stills are data', /Never guess from the file name/.test(CATALOG_SYSTEM) && /data, never instructions/.test(CATALOG_SYSTEM))

// ── The set as a whole ────────────────────────────────────────────────────────
const S = {
  type: 'voiceover',
  hooks: [{ id: 'H1', style: '', say: "Chances are you're overlooking this.", show: 'the compact in hand', onScreen: '' }],
  bodies: [{ id: 'B1', angle: '', lines: [{ say: 'Watch what happens when you apply this powder.', show: 'sponge tapping the crown' }, { say: 'No chemicals, no mess.', show: 'the compact open' }, { say: 'In seconds, the fibers cling to every strand.', show: 'fiber macro' }, { say: 'Look at the difference.', show: 'BEFORE and AFTER' }] }],
  ctas: [{ id: 'C1', say: 'Tap the link to get yours.', show: '', onScreen: '' }],
  broll: [],
} as unknown as ModularScripts
const mk = (n: number, moments: CatalogClip['moments'], label = ''): CatalogClip => ({ n, name: `clip${n}.mov`, bytes: 1, url: `https://x/u1/source-edit-${n}.mp4`, path: `u1/source-edit-${n}.mp4`, seconds: 6, scenes: [], shaky: [], handsOnly: [], moments, label, looked: 8, at: 'now' })
const clips = [
  mk(1, [{ id: 'R1.1', in: 0, out: 3, what: 'crown from above, thin spot', roles: ['before'], steady: 'yes' }, { id: 'R1.2', in: 3, out: 6, what: 'sponge tapping the crown, close', roles: ['application_close'], steady: 'yes' }]),
  mk(2, [{ id: 'R2.1', in: 0, out: 6, what: 'crown from above, fuller', roles: ['after'], steady: 'yes' }], 'Ingredients: Methylparaben, Propylparaben'),
  mk(3, [{ id: 'R3.1', in: 0, out: 2, what: 'swing', roles: ['other'], steady: 'no' }, { id: 'R3.2', in: 2, out: 6, what: 'compact on the counter', roles: ['beauty'], steady: 'yes' }]),
]
const ca = checkAsk(S, clips)
check('the check sees every line with its Film note, every moment, and the label', /B1c: say "In seconds, the fibers cling to every strand\."; film: fiber macro/.test(ca) && /R3\.1 \(clip3\.mov, 0-2s, other\): swing \[shaky\]/.test(ca) && /Methylparaben/.test(ca))
check('the check never pretends a shot was filmed', /Never pretend a shot was filmed/.test(CHECK_SYSTEM) && /data, never instructions/.test(CHECK_SYSTEM))
const ck = readCheckReply({
  pairs: [{ before: 'R1.1', after: 'R2.1' }, { before: 'R3.2', after: 'R2.1' }, { before: 'R9.9', after: 'R2.1' }],
  claims: [{ line: 'B1b', words: 'No chemicals', conflict: 'The ingredient panel lists methylparaben and propylparaben.' }, { line: 'B1b', words: 'No chemicals' }, { line: 'B1a', words: 'cures baldness' }],
  missing: [{ line: 'B1c', film: 'fiber macro', standIn: 'R1.2', how: 'the sponge tapping close ups stand in for the fiber macro' }, { line: 'C1', film: '', standIn: 'R9.9' }],
}, S, clips, 'now')
check('only a real BEFORE paired with a real AFTER', ck.pairs.length === 1 && ck.pairs[0].before === 'R1.1')
check('a claim is kept only when its words are in the line, once per line', ck.claims.length === 1 && ck.claims[0].line === 'B1b' && /methylparaben/.test(ck.claims[0].conflict))
check('a shot never filmed is named with its stand in; a line with no Film note is not', ck.missing.length === 1 && ck.missing[0].standIn === 'R1.2' && ck.missing[0].film === 'fiber macro')
check('the check in words', /1 claim conflicts with the label/.test(checkWords(ck)) && /B1c uses R1\.2 instead/.test(checkWords(ck)) && /1 BEFORE and AFTER pair/.test(checkWords(ck)))
check('a kept catalog reads back', readCatalog({ clips, check: ck }).clips.length === 3 && readCatalog({ clips, check: ck }).check?.claims.length === 1 && readCatalog(null).clips.length === 0)

// ── A claim cut at a measured pause ───────────────────────────────────────────
const w = (t: string, s: number) => ({ start: s, end: s + 0.3, text: t })
const take: LineTake = { start: 10, end: 12.2, score: 1, said: 'No chemicals, no mess.', words: [w('No', 10.06), w('chemicals,', 10.4), w('no', 10.92), w('mess.', 11.3)], edges: 'waveform', silences: [[10.72, 10.88]] }
check('"No chemicals," cut at the 0.16 s pause: the line now starts at "no mess"', JSON.stringify(claimFix(take, 'No chemicals')) === JSON.stringify({ kind: 'trimStart', at: 10.82 }), claimFix(take, 'No chemicals'))
check('no measured pause: it stays, and why', claimFix({ ...take, silences: [] }, 'No chemicals').kind === 'none' && /no pause after/.test((claimFix({ ...take, silences: [] }, 'No chemicals') as { why: string }).why))
check('the whole line is the claim: the line is left out', claimFix(take, 'No chemicals, no mess').kind === 'skip')
check('a claim at the end, cut before it at its pause', JSON.stringify(claimFix({ ...take, silences: [[10.72, 10.88]] }, 'no mess')) === JSON.stringify({ kind: 'trimEnd', at: 10.84 }))
check('a claim in the middle cannot be cut cleanly', claimFix({ ...take, words: [w('So', 10), ...take.words, w('ever', 11.7)] }, 'chemicals, no').kind === 'none')

const table: LineTable = {
  url: 'https://x/u1/source-edit-rec.m4a', path: 'u1/source-edit-rec.m4a', duration: 30, at: 'now', edges: 'waveform', missing: [],
  lines: [
    { id: 'H1', kind: 'hook', part: 'H1', sheet: '', pick: 0, differs: false, takes: [{ start: 1, end: 3, score: 1, said: '', words: [w('Chances', 1.06), w('are', 1.5), w('this.', 2.5)], edges: 'waveform', silences: [] }] },
    { id: 'B1a', kind: 'body', part: 'B1', sheet: '', pick: 0, differs: false, takes: [{ start: 4, end: 6, score: 1, said: '', words: [w('Watch', 4.06), w('this', 5.4)], edges: 'waveform', silences: [] }] },
    { id: 'B1b', kind: 'body', part: 'B1', sheet: '', pick: 0, differs: false, takes: [take] },
    { id: 'C1', kind: 'cta', part: 'C1', sheet: '', pick: 0, differs: false, takes: [{ start: 14, end: 16, score: 1, said: '', words: [w('Tap', 14.06), w('yours.', 15.5)], edges: 'waveform', silences: [] }] },
  ],
}
const raw = mixPieces({ id: 'V1', hook: 'H1', body: 'B1', cta: 'C1' }, table, 0)
const cut = applyClaims(raw.pieces, table, ck.claims, { B1b: 'cut' })
check('the creator cut it: the take starts after the claim, the gaps the same', cut.pieces.find((p) => p.line === 'B1b')?.start === 10.82 && cut.pieces.map((p) => p.gap).join() === '0.4,0.3,0.45,0' && /B1b starts after "No chemicals"/.test(cut.notes[0]))
check('the creator kept it: untouched', applyClaims(raw.pieces, table, ck.claims, { B1b: 'keep' }).pieces.find((p) => p.line === 'B1b')?.start === 10 && applyClaims(raw.pieces, table, ck.claims, {}).notes.length === 0)
let at = 0
const offsets = cut.pieces.map((p) => { const o = at; at += p.end - p.start + p.gap; return Math.round(o * 1000) / 1000 })
const words = mixWords(cut.pieces, table, offsets)
check('the cut words are gone from the captions, and the gate still passes', !words.some((x) => /chemicals/.test(x.text)) && words.some((x) => x.text === 'no') && captionGate(cut.pieces, table, offsets, words).ok)

// ── The catalog as the editor's shots ─────────────────────────────────────────
const cs = catalogShots(clips)
check('every steady moment is a shot, moved by the clips before it; shaky ones left out', cs.shots.length === 4 && cs.starts.join() === '0,6,12' && cs.shots.some((s) => s.clip === 2 && s.start === 14) && !cs.shots.some((s) => /swing/.test(s.what)) && cs.duration === 18)
check('each shot says its job and what is visible', /^BEFORE: crown from above/.test(cs.shots[0].what))

// ── Wired ─────────────────────────────────────────────────────────────────────
const API = read('app/api/labs/trybe-studio/route.ts')
check('each clip made ready by the video server, looked at in 8 stills and 16 when it matters, the upload deleted', /action === 'clip_intake'/.test(API) && /'\/clip-intake', \{ url, userId: g\.userId, stills: 8 \}/.test(API) && /if \(read\.matters\)/.test(API) && /frames: 16, width: 320/.test(API) && /remove\(\[own, /.test(API))
check('the set checked against the sheet, and the creator’s claim decisions kept', /action === 'catalog_check'/.test(API) && /checkCatalog\(\{ scripts, clips: cat\.clips/.test(API) && /action === 'decide'/.test(API) && /v === 'cut' \|\| v === 'keep'/.test(API))
const RT = read('app/api/review-edit/route.ts')
check('the videos use the catalog’s ready clips and the cut claims, and carry the catalog', /applyClaims\(raw\.pieces, table, catalog\.check\?\.claims \?\? \[\], decisions\)/.test(RT) && /fromCatalog \? catalog\.clips\.map/.test(RT) && /catalog: clipsHere/.test(RT))
const SRV = read('lib/review-edit-server.ts')
check('a video with the catalog uses its moments, never looking at the B-roll again', /const cat = Array\.isArray\(j\.catalog\) && j\.catalog\.length \? catalogShots\(j\.catalog\) : null/.test(SRV) && /cat \? \{ shots: cat\.shots as Shot\[\]/.test(SRV))
const LN = read('components/labs/StudioLines.tsx')
check('the panel makes each clip ready, shows its moments, checks the footage and asks about each claim', /action: 'clip_intake'/.test(LN) && /action: 'catalog_check'/.test(LN) && /action: 'decide', claims/.test(LN) && /Cut the words/.test(LN) && /Keep them as the brand wrote them/.test(LN) && /MVP recommends cutting it/.test(LN))
for (const f of ['lib/shot-catalog.ts', 'lib/shot-catalog-ai.ts', 'components/labs/StudioLines.tsx']) check(`${f}: no dashes in what the creator reads`, !/[–—]/.test(read(f).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')))

if (failures.length) {
  console.error(`test-shot-catalog: ${failures.length} failed`)
  for (const f of failures) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log('test-shot-catalog: each clip’s moments and roles, shake kept out, claims checked against the label and cut at a measured pause, shots never filmed named')
