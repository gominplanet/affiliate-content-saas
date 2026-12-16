// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE VIDEO BUILDER, CHEAPER PER VIDEO (Seb, 2026-11-30: "Where can we save
// some money so we can add more volume for users?"; "That sounds good"):
//   1. one transcript per recording: a part cut from one recording brings its
//      own words, and its clip is not written down (or paid for) again;
//   3. quick hooks and CTAs (Labs): edited from their words alone, no AI plan;
//   4. one stills check per look: a set's videos in a look that already
//      passed are made the same way, not checked again.
// Each says on the video what happened, so a saving never reads as a check.

import { VIDEO_EDITING_OFF } from '../lib/video-editing'
import { readFileSync } from 'node:fs'
import { wordsWithin, readHeard, HEARD_MAX } from '../lib/heard-words'
import { sharedLook, stillsWords, type StillRound } from '../lib/studio-learned'
import { quickPlanFor, quickPlan, QUICK_NOTE, clipSettings } from '../lib/studio-clips'
import { cleanSettings, DEFAULT_SETTINGS } from '../lib/review-edit'
import { canUsePreview } from '../lib/labs-preview'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[\u2013\u2014]| - /

// ── 1. ONE TRANSCRIPT PER RECORDING ─────────────────────────────────────────
const rec = [
  { start: 0.4, end: 0.8, text: 'Stop' }, { start: 0.8, end: 1.3, text: 'scrolling.' },
  { start: 3.0, end: 3.4, text: 'This' }, { start: 3.4, end: 3.9, text: 'serum' }, { start: 3.9, end: 4.6, text: 'works.' },
  { start: 6.0, end: 6.5, text: 'Tap' }, { start: 6.5, end: 7.0, text: 'below.' },
]
const b1 = wordsWithin(rec, 2.9, 4.7)
check('a part’s words are the recording’s words in its stretch, on its own clock', b1.map((w) => w.text).join(' ') === 'This serum works.' && b1[0].start === 0.1 && b1[2].end === 1.7, b1)
check('a word at the edge of a part is not pulled in', wordsWithin(rec, 1.3, 3.0).length === 0 && wordsWithin(rec, 5.9, 8).map((w) => w.text).join(' ') === 'Tap below.')
check('a word running past the part’s end stops at its end', wordsWithin([{ start: 1, end: 3, text: 'long' }], 0.5, 2)[0].end === 1.5)

check('the words a clip brings are taken when in order and inside the clip', readHeard(b1, 1.8)?.length === 3)
check('none, junk, or too many: written down as before', readHeard(null) === null && readHeard([]) === null && readHeard('words') === null && readHeard([{ start: 'x', end: 1, text: 'a' }]) === null && readHeard(Array.from({ length: HEARD_MAX + 1 }, (_, i) => ({ start: i, end: i + 0.5, text: 'a' }))) === null)
check('out of order, ending before starting, or empty words: written down as before', readHeard([{ start: 2, end: 2.5, text: 'b' }, { start: 1, end: 1.5, text: 'a' }]) === null && readHeard([{ start: 2, end: 1, text: 'a' }]) === null && readHeard([{ start: 1, end: 2, text: '  ' }]) === null)
check('words that run past the clip (another file put in its place): written down as before', readHeard(b1, 0.6) === null && readHeard(b1, null)?.length === 3)

const STUDIO = read('app/api/labs/trybe-studio/route.ts')
check('both splits, and a phone recording\u2019s kept parts, give each part its own words', (STUDIO.match(/words: wordsWithin\(words, f\.start, f\.end\)/g) || []).length === 3)
check('the talking take’s first answer is light: the words wait with the cut and come back when it is done', /parts: parts\.map\(\(p\) => \(\{ \.\.\.p, words: undefined \}\)\)/.test(STUDIO) && /const state: CutJob = \{[^\n]*parts,/.test(STUDIO))
check('the cut keeps them on each part', /words\?: HeardWord\[\]; url\?: string/.test(read('lib/voice-split.ts')) && /\{ \.\.\.p, url: String\(c\.url\)/.test(read('lib/voice-split.ts')))
const MIX = read('components/labs/StudioMixer.tsx')
check('the mixer keeps them on the part and sends them with its clip', /\.\.\.\(Array\.isArray\(p\.words\) && p\.words\.length \? \{ heard: p\.words \} : \{\}\)/.test(MIX) && /\.\.\.\(clips\[c\.part\]\[c\.i\]\.heard \? \{ heard: clips\[c\.part\]\[c\.i\]\.heard \} : \{\}\)/.test(MIX))
const RE = read('app/api/review-edit/route.ts')
check('kept on the clip only when the clip is that one file', /const heard = takeFiles\(review\)\.length === 1 \? readHeard\(c\.heard\) : null/.test(RE) && /info: \{ counted: true, \.\.\.\(heard \? \{ heard \} : \{\}\)/.test(RE))
const SV = read('lib/review-edit-server.ts')
const takesFn = SV.slice(SV.indexOf('export async function readTakes'), SV.indexOf('async function lookAtBroll'))
const voiceFn = SV.slice(SV.indexOf('async function readVoiceover'), SV.indexOf('function voicePlan'))
for (const [name, fn] of [['a talking clip', takesFn], ['a voice clip', voiceFn]] as const) {
  check(`${name}: its words are used, checked against its own length`, /const known = (row\.studio_role === 'clip'|clip) \? readHeard\(row\.info\?\.heard, /.test(fn) || /const known = row\.studio_role === 'clip' \? readHeard\(row\.info\?\.heard,/.test(fn) || /const known = lt \? joinHeard\(lt\.heard, lengths\) : row\.studio_role === 'clip' \? readHeard\(row\.info\?\.heard, /.test(fn))
  check(`${name}: written down, and booked, only when it brought none`, /const cues = known \?\? await transcribeToCues\(audio\.data\.url, \{ prompt: await nameHint\(db, row\) \}\)/.test(fn) && /if \(!known\) recordUsage\(\{[^\n]*'review_edit_transcribe'/.test(fn) && !/\n\s*recordUsage\(\{[^\n]*'review_edit_transcribe'/.test(fn))
  check(`${name}: the sound is still taken for the dead air`, /videoServer<[^>]*silences\?[^>]*>\('\/stream-audio'/.test(fn))
  check(`${name}: said on the clip, and the words kept for Try again`, /\(known \? HEARD_NOTE : ''\)/.test(fn) && /\.\.\.\(row\.info\?\.heard \? \{ heard: row\.info\.heard \} : \{\}\)/.test(fn))
}
check('the note says what happened, with no dash', /HEARD_NOTE = ' Its words came from the one recording it was cut from, so it was not written down again\.'/.test(SV) && !DASH.test(' Its words came from the one recording it was cut from, so it was not written down again.'))

// ── 4. ONE STILLS CHECK PER LOOK ────────────────────────────────────────────
const passed: StillRound[] = [{ round: 1, made: true, pass: false, problems: ['the offer is hard to read'], fixed: ['offerBig'] }, { round: 2, made: true, pass: true }]
const sib = (o: Partial<{ mix: string; look: string; fix: Record<string, unknown>; stills: StillRound[] }>) => ({ mix: 'V2', look: 'bold', fix: { offerBig: true, remade: true, rounds: 1 }, stills: passed, ...o })
const got = sharedLook([sib({})], 'bold')
check('a video in a look that passed is made the way it settled', got?.from === 'V2' && got.fix.offerBig === true && Object.keys(got.fix).join() === 'offerBig', got)
check('never from another look, a failed or unlooked check, or one that was itself not checked',
  sharedLook([sib({ look: 'clean' })], 'bold') === null
  && sharedLook([sib({ stills: [{ round: 1, made: true, pass: false, problems: ['x'] }] })], 'bold') === null
  && sharedLook([sib({ stills: [{ round: 1, made: true, pass: null }] })], 'bold') === null
  && sharedLook([sib({ stills: [{ round: 1, made: false, why: 'the video server is being updated' }] })], 'bold') === null
  && sharedLook([sib({ stills: [{ round: 1, made: false, same: 'V1' }] })], 'bold') === null
  && sharedLook([sib({})], null) === null)
const w = stillsWords([{ round: 1, made: false, same: 'V2', fixed: ['offerBig'] }])
check('said as not checked again, whose look it took, and that the finished video is still watched', /Stills not checked again: V2 has the same look and its stills passed, so this video was made the same way \(the offer bolder\)\. The finished video is still watched as a viewer\./.test(w) && !/could not be made/.test(w) && !DASH.test(w), w)
const makeFn = SV.slice(SV.indexOf('const stills: StillRound[] = []'), SV.indexOf('THE SET\'S MUSIC, under the voice'))
check('only a first make, in a set, asks its siblings; a fix and make again is always checked', /const shared = canStill && jn && look && !jn\.fix && row\.studio_project_id \? await lookSiblings\(db, row\)\.then\(\(sib\) => sharedLook\(sib, look\.id\)\)\.catch\(\(\) => null\) : null/.test(makeFn))
check('the shared look draws its frame and skips the stills', /fix = Object\.keys\(shared\.fix\)\.length \? \{ \.\.\.shared\.fix \} : undefined\n\s*frame = await framePics\(fix\)/.test(makeFn) && /\} else if \(canStill && jn && look\) \{/.test(makeFn) && /Stills as \$\{shared\.from\}, same look/.test(makeFn))
check('siblings read lightly: only the look, the mix, the fix and the stills', /\.select\('id, k:info->joined->k, mix:info->joined->mix->id, fix:info->joined->fix, stills:info->joined->stills'\)/.test(SV) && /\.eq\('user_id', row\.user_id\)\.eq\('studio_project_id', row\.studio_project_id\)\.neq\('id', row\.id\)/.test(SV))
check('every finished video is still watched as a viewer and fixed', /if \(info\.joined\?\.k != null && qa\?\.sheet\) \{/.test(SV) && /const next = v && !v\.pass \? nextFix\(info\.joined\.fix, v\.problems\) : null/.test(SV))

// ── 3. QUICK HOOKS AND CTAS (Labs) ──────────────────────────────────────────
const on = cleanSettings({ ...DEFAULT_SETTINGS, kind: 'trybe', quickClips: true })
const titled = { ...on, title: { ...on.title, on: true, text: '' } }
check('Labs first: admin only, no one while video editing is off', canUsePreview('quick_clips', 'admin') !== VIDEO_EDITING_OFF && !canUsePreview('quick_clips', 'pro'))
check('off unless ticked, and kept once ticked', cleanSettings({ ...DEFAULT_SETTINGS }).quickClips === undefined && on.quickClips === true && cleanSettings({ quickClips: false }, on).quickClips === undefined && cleanSettings({}, on).quickClips === true && clipSettings(on, 'cta').quickClips === true)
check('hooks and CTAs only, never a body', quickPlanFor({ part: 'H1', settings: on, allowed: true, shots: 0 }) && quickPlanFor({ part: 'C2', settings: on, allowed: true, shots: 0 }) && !quickPlanFor({ part: 'B1', settings: on, allowed: true, shots: 0 }))
check('not ticked, not let in, B-roll to place, or a title for MVP to write: planned as before',
  !quickPlanFor({ part: 'H1', settings: cleanSettings({ ...DEFAULT_SETTINGS }), allowed: true, shots: 0 })
  && !quickPlanFor({ part: 'H1', settings: on, allowed: false, shots: 0 })
  && !quickPlanFor({ part: 'C1', settings: on, allowed: true, shots: 3 })
  && !quickPlanFor({ part: 'H1', settings: titled, allowed: true, shots: 0 })
  && quickPlanFor({ part: 'H1', settings: { ...titled, title: { ...titled.title, text: 'Glow in a week' } }, allowed: true, shots: 0 }))
const qp = quickPlan()
check('the quick plan cuts nothing but the dead air', qp.cuts.length === 0 && qp.keys.length === 0 && qp.placements.length === 0 && qp.title === '' && quickPlan() !== qp)
check('said on the clip, never as MVP’s plan, with no dash', /Quick edit \(Labs\)/.test(QUICK_NOTE) && /did not plan its cuts/.test(QUICK_NOTE) && !DASH.test(QUICK_NOTE))
check('a talking clip: no plan asked for, and its note says quick instead of how MVP watched', /const quick = row\.studio_role === 'clip' && (!lt && )?quickPlanFor\(\{ part: row\.studio_part, settings: cleanSettings\(row\.settings\), allowed: canUsePreview\('quick_clips', who\.tier\), shots: shots\.length \}\)/.test(takesFn) && /const plan = quick \? quickPlan\(\) : await planEdit\(/.test(takesFn) && /\(quick \? QUICK_NOTE : plan\.read === 'pictures'/.test(takesFn))
check('a voice clip: the same, and its shots still matched to its lines', /const quick = clip && quickPlanFor\(\{[^\n]*shots: 0 \}\)/.test(voiceFn) && /const plan = quick \? quickPlan\(\) : await planEdit\(/.test(voiceFn) && /plan\.placements = pool\.length \? await planVoiceShots/.test(voiceFn) && /\(quick \? QUICK_NOTE : ''\)/.test(voiceFn))
const VIDS = read('components/labs/TrybeStudioVideos.tsx')
check('the tick shows only for those let in, as the server says', /quickClips: canUsePreview\('quick_clips', g\.tier\)/.test(RE) && /setCanQuick\(d\.quickClips === true\)/.test(VIDS) && /\{canQuick && <Toggle on=\{look\.quickClips === true\} onChange=\{\(v\) => set\(\{ quickClips: v \}\)\} label="Quick hooks and CTAs \(Labs\)"/.test(VIDS))

if (failures.length) { console.error(`video builder savings: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('video builder savings: one transcript per recording, quick hooks and CTAs (Labs), one stills check per look, each said on the video')
