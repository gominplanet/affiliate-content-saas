// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// NONE, AND EACH PIECE ON OR OFF (Seb, 2026-12-11: "We should be able to just
// have none. Because if it's none, then people just get their video edited
// with captions ... we should be able to turn off the looks lab and also
// tweak it ... so this product is like really customizable").

import { readFileSync } from 'fs'
import { join } from 'path'
import { mixFor, kitPlan, cleanKit, pieceOn, extrasOn, kitSaid, DEFAULT_KIT, LOOK_MODES, MODE_WORDS, KIT_PIECES, PIECE_WORDS, type KitChoice } from '../lib/look-kit'
import { movesKept, type IntentKept } from '../lib/intent-run'

const fails: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8')

const kit = (patch: Partial<KitChoice>): KitChoice => cleanKit({ ...DEFAULT_KIT, ...patch })
const words = [{ text: 'This', start: 0.2, end: 0.5 }, { text: 'works', start: 0.5, end: 0.9 }]

// ── None: the captions alone ─────────────────────────────────────────────────
const none = kit({ mode: 'none', own: { ...DEFAULT_KIT.own, captions: 'karaoke', color: '#2fbf62' } })
check('None is a look a member can pick, said plainly', LOOK_MODES.includes('none') && MODE_WORDS.none.name === 'None' && /captions/.test(MODE_WORDS.none.says))
check('None is the captions in the member’s style and colour, with no title, end cue or grade', JSON.stringify(mixFor(none, 3)) === JSON.stringify({ title: 'none', captions: 'karaoke', cue: 'none', grade: 'none', color: '#2fbf62' }), mixFor(none, 3))
check('None never draws without captions to draw: a caption style is always there', mixFor(kit({ mode: 'none', own: { ...DEFAULT_KIT.own, captions: 'none' } }), 0)?.captions === 'wordbox')
const nonePlan = kitPlan({ mix: mixFor(none, 0)!, seconds: 20, words, title: 'MY HOOK', cueText: 'GET IT', finePrint: '' })
check('None draws the captions only, even with title words and an end cue given', !!nonePlan && Object.keys(nonePlan).join(',') === 'captions', nonePlan)
check('None with captions off draws nothing at all', kitPlan({ mix: mixFor(none, 0)!, seconds: 20, words: [], title: 'MY HOOK', cueText: 'GET IT', finePrint: '' }) === null)
check('the member’s own fine print still goes on under None', !!kitPlan({ mix: mixFor(none, 0)!, seconds: 20, words, title: null, cueText: '', finePrint: 'Results vary.' })?.disclaimer)
check('under None every piece is off and no extras are added', KIT_PIECES.every((p) => !pieceOn(none, p)) && !extrasOn(none))
check('a video under None says it was left as filmed', kitSaid({ drawn: true, captions: true }, mixFor(none, 0)) === 'Look: Karaoke captions, colour as filmed.', kitSaid({ drawn: true, captions: true }, mixFor(none, 0)))

// ── Each piece on or off ─────────────────────────────────────────────────────
check('six pieces, each said', KIT_PIECES.join(',') === 'title,cue,grade,editor,punches,mono' && KIT_PIECES.every((p) => PIECE_WORDS[p].name && PIECE_WORDS[p].says))
const plain = kit({ mode: 'bold', off: ['title', 'cue', 'grade'] })
check('a ready-made look with its title, end cue and grade off keeps its captions and colour', JSON.stringify(mixFor(plain, 0)) === JSON.stringify({ title: 'none', captions: 'wordbox', cue: 'none', grade: 'none', color: '#ff4f8b' }), mixFor(plain, 0))
check('Auto with the grade off keeps each video’s own title style', mixFor(kit({ mode: 'auto', off: ['grade'] }), 1)?.title === 'typewriter' && mixFor(kit({ mode: 'auto', off: ['grade'] }), 1)?.grade === 'none')
check('a piece is kept off when saved, unknown ones are dropped, and the order is steady', JSON.stringify(cleanKit({ ...DEFAULT_KIT, off: ['mono', 'nonsense', 'title', 'mono'] }).off) === '["title","mono"]')
check('nothing off, nothing kept', cleanKit({ ...DEFAULT_KIT, off: [] }).off === undefined && cleanKit({ ...DEFAULT_KIT }).off === undefined)
check('My own picks its own title, end cue and grade (each has None), so the switches leave it alone', JSON.stringify(mixFor(kit({ mode: 'own', off: ['title', 'cue', 'grade'] }), 0)) === JSON.stringify({ ...DEFAULT_KIT.own }) && pieceOn(kit({ mode: 'own', own: { ...DEFAULT_KIT.own, title: 'none' } }), 'title') === false)
check('My own can leave the colour as filmed', cleanKit({ ...DEFAULT_KIT, mode: 'own', own: { ...DEFAULT_KIT.own, grade: 'none' } }).own.grade === 'none' && mixFor(kit({ mode: 'own', own: { ...DEFAULT_KIT.own, grade: 'none' } }), 0)?.grade === 'none')
check('the editor, punch-ins and black and white are on unless turned off', pieceOn(kit({ mode: 'auto' }), 'editor') && !pieceOn(kit({ mode: 'auto', off: ['editor'] }), 'editor') && !pieceOn(kit({ mode: 'story', off: ['punches'] }), 'punches') && pieceOn(kit({ mode: 'story', off: ['punches'] }), 'mono'))
check('Classic is MVP’s earlier look: none of the kit’s pieces or extras', KIT_PIECES.every((p) => !pieceOn(kit({ mode: 'classic' }), p)) && !extrasOn(kit({ mode: 'classic' })) && extrasOn(kit({ mode: 'auto' })))

// ── The editor's moves the member turned off are taken out before anything reads them ──
const kept = { plan: null, kit: { titles: [], progress: null, captionsY: null, moves: { mono: { from: 0, until: 4 }, punches: [{ at: 6, amount: 0.08 }], focus: { x: 0.5, y: 0.4 } } } } as unknown as IntentKept
check('punch-ins off: the black and white stays, no punches', JSON.stringify(movesKept(kept, { punches: false, mono: true })?.kit?.moves) === JSON.stringify({ mono: { from: 0, until: 4 }, punches: [], focus: { x: 0.5, y: 0.4 } }))
check('black and white off: the punches stay', movesKept(kept, { punches: true, mono: false })?.kit?.moves?.mono === null && movesKept(kept, { punches: true, mono: false })?.kit?.moves?.punches.length === 1)
check('both off: no moves at all', movesKept(kept, { punches: false, mono: false })?.kit?.moves === null)
check('both on: the editor’s kit as it was', movesKept(kept, { punches: true, mono: true }) === kept && movesKept(null, { punches: false, mono: false }) === null)

// ── The server follows the switches ──────────────────────────────────────────
const R = read('lib/review-edit-server.ts')
check('the editor runs only where its titles are on: None, Classic and Off cost no call', /cs\.kind === 'trybe' && !!cs\.kit && pieceOn\(cs\.kit, 'editor'\)/.test(R))
check('punch-ins and black and white turned off never reach the render, its sound effects or what it says it drew', /const intent = movesKept\(intents\.get\(c\.id\) \?\? null, \{ punches: pieceOn\(choice, 'punches'\), mono: pieceOn\(choice, 'mono'\) \}\)/.test(R))
check('no event look, pop-outs or sound effects under None', /if \(looked && choice && extrasOn\(choice\) && packsOpen/.test(R) && /if \(levelOn && choice\?\.cutout && extrasOn\(choice\)\)/.test(R) && /sfxOpen && choice\?\.sfx && extrasOn\(choice\) \? choice\.sfx : 'none'/.test(R))
const sends = (R.match(/grade: (kit)?[mM]ix\.grade\b/g) || []).length, guarded = (R.match(/(kit)?[mM]ix\.grade !== 'none' \? \{ grade: (kit)?[mM]ix\.grade \}/g) || []).length
check('no grade is sent when the colour stays as filmed', sends === 2 && guarded === 2 && /grade: kitMix \? \(kitMix\.grade === 'none' \? undefined : kitMix\.grade\)/.test(R), { sends, guarded })
check('a whole video under None gets no accent titles, offer, end cue or classic title', /if \(!jn \|\| !look \|\| kitChoice\?\.mode === 'none'\) return out/.test(R) && /const title = !clipBare && kitChoice\?\.mode !== 'none' && settings\.title\.on/.test(R))

check('an earlier editor plan goes when the editor is off, so the card never shows titles the video does not have', /const editorOff = !!cs\.kit && !pieceOn\(cs\.kit, 'editor'\)/.test(R) && /\.\.\.\(editorOff \? \{ intent: undefined \} : intent \? \{ intent \} : \{\}\)/.test(R))

// ── The picker ───────────────────────────────────────────────────────────────
const P = read('components/labs/StudioLook.tsx')
const V = read('components/labs/TrybeStudioVideos.tsx')
check('None shows its caption style and colour, and says what it leaves out', /kit\.mode === 'none' && \(/.test(P) && /aria-label=\{`Caption colour \$\{c\}`\}/.test(P) && /No title, end cue, colour grade, editor&rsquo;s titles, sound effects or pop-outs/.test(P))
check('a ready-made look shows On and Off for its hook title, end cue and colour grade', /kit\.mode !== 'classic' && kit\.mode !== 'none' && kit\.mode !== 'own' && \(/.test(P) && /\{onOff\('title'\)\}\s*\{onOff\('cue'\)\}\s*\{onOff\('grade'\)\}/.test(P))
check('the editor’s titles can be turned off, and its punch-ins and black and white each on or off', /onClick=\{\(\) => setPiece\('editor', false\)\}/.test(P) && /\{editorOn && onOff\('punches'\)\}/.test(P) && /\{editorOn && onOff\('mono'\)\}/.test(P))
check('sound effects, pop-outs and event looks are offered only where they can be added', (P.match(/\{extrasOn\(kit\) && (sfx|cutouts|packs) && \(/g) || []).length === 3)
check('the end cue words are asked only when an end cue shows', /\{mix0 && mix0\.cue !== 'none' && <label/.test(P))
check('My own can leave the colour as filmed', /onClick=\{\(\) => setOwn\(\{ grade: 'none' \}\)\}/.test(P))
check('the title words are asked only when a title is drawn', /\{kitOn && look\.kit && mixFor\(look\.kit, 0\)\?\.title !== 'none' && \(/.test(V))
check('the preview wears an event look only where the video can get one: none under None or Classic', /const shownPack = packs && extrasOn\(kit\) \? previewPack\(packChoice\) : null/.test(P))
check('the preview draws no captions when Captions is off above', /const shownMix = \(m: KitMix\): KitMix => captions \? m : \{ \.\.\.m, captions: 'none' \}/.test(P) && (P.match(/mix: shownMix\(mixFor\(kit, /g) || []).length === 2 && /captions=\{look\.captions\} \/>/.test(V))
check('no dashes in what members read', ![P, read('lib/look-kit.ts')].some((t) => /[–—]/.test(t.split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n'))))

if (fails.length) { console.error(`look none: ${fails.length} failed\n  ${fails.join('\n  ')}`); process.exit(1) }
console.log('look none: None is the captions alone (nothing at all with captions off); a ready-made look’s title, end cue and grade, the editor’s titles, punch-ins and black and white each on or off; no extras under None; the server follows every switch')
