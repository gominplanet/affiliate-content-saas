// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// DEAD SPACE (Seb, 2026-11-29: "someone uploads a talking head of literally
// word vomit, and MVP cuts all the dead space, all the mistakes. If someone
// goes over the same line, it'll take the last proper line instead of
// multiple of the same line ... and produce a proper talking head video").
// Its own kind on the review editor's engine: its own planner rules, tight
// on pauses, made in the shape filmed, smooth cuts on, and every video says
// what was taken out. Plus smooth cuts on every editor's settings.

import { VIDEO_EDITING_OFF } from '../lib/video-editing'
import { readFileSync } from 'node:fs'
import { cleanSettings, deadSpaceFormat, deadSpaceReport, smoothWords, renderSpec, linesOf, KIND_WORDS, PACE, DEFAULT_SETTINGS, type Word } from '../lib/review-edit'
import { canUsePreview } from '../lib/labs-preview'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

// ── The kind ──────────────────────────────────────────────────────────────────
const ds = cleanSettings({ kind: 'deadspace', captions: false })
check('Dead Space is a kind of its own, named so', ds.kind === 'deadspace' && KIND_WORDS.deadspace.name === 'Dead Space' && /last proper take/.test(KIND_WORDS.deadspace.line))
check('made in the shape it was filmed', deadSpaceFormat({ width: 1920, height: 1080 }) === 'wide' && deadSpaceFormat({ width: 1080, height: 1920 }) === 'vertical' && deadSpaceFormat(null) === 'vertical')
check('tight on pauses: every quiet stretch over 0.3 seconds is cut', PACE.deadspace.minSilence <= 0.3 && PACE.deadspace.maxPause <= 0.25)
check('never the creator’s logo, and captions only when asked', (() => {
  const words: Word[] = [{ start: 0, end: 0.4, text: 'Hello' }, { start: 0.5, end: 0.9, text: 'there.' }]
  const plan = { cuts: [], keys: [], placements: [], title: '', product: '' } as never
  const off = renderSpec({ words, lines: linesOf(words), plan, shots: [], duration: 1, settings: cleanSettings({ kind: 'deadspace', captions: false, logo: { url: 'https://x/l.png', on: true } }), hasBroll: false })
  const on = renderSpec({ words, lines: linesOf(words), plan, shots: [], duration: 1, settings: cleanSettings({ kind: 'deadspace', captions: true }), hasBroll: false })
  return off.logo === null && off.words.length === 0 && on.words.length === 2
})())

// ── Smooth cuts on every editor ───────────────────────────────────────────────
check('smooth cuts are on by default, and a look saved before them has them on', DEFAULT_SETTINGS.smoothCuts === true && cleanSettings({}).smoothCuts === true && cleanSettings({ kind: 'trybe' }, { ...DEFAULT_SETTINGS, smoothCuts: undefined as never }).smoothCuts === true)
check('turned off, they stay off', cleanSettings({ smoothCuts: false }).smoothCuts === false && cleanSettings({}, { ...DEFAULT_SETTINGS, smoothCuts: false }).smoothCuts === false)
check('a video says how many cuts were blended, and nothing when none were', smoothWords(12) === ' 12 cuts blended smooth.' && smoothWords(1) === ' 1 cut blended smooth.' && smoothWords(0) === '' && smoothWords(undefined) === '')

// ── What it took out, said ────────────────────────────────────────────────────
const rep = deadSpaceReport([{ kind: 'restart' }, { kind: 'repeat' }, { kind: 'repeat' }, { kind: 'mistake' }, { kind: 'chatter', edge: 'start' }, { kind: 'mistake', restored: true }], 252, 151)
check('the lengths before and after, and every kind of cut counted', rep.retakes === 3 && rep.mistakes === 1 && rep.chatter === 1 && rep.removedSec === 101 && rep.words === 'From 4:12 to 2:31: 101 seconds of dead space, mistakes and retakes out (3 retakes cut, the last proper take kept, 1 mistake or filler word, 1 stretch not meant for the viewer).', rep.words)
check('a cut put back is not counted', deadSpaceReport([{ kind: 'mistake', restored: true }], 60, 50).mistakes === 0)
check('a video with only pauses cut says so', deadSpaceReport([], 60, 48).words === 'From 1:00 to 0:48: 12 seconds of dead space, mistakes and retakes out.')

// ── The planner's rules ───────────────────────────────────────────────────────
const PL = read('lib/review-edit-plan.ts')
const sys = PL.slice(PL.indexOf('const DEADSPACE_SYSTEM'), PL.indexOf("].join('\\n')", PL.indexOf('const DEADSPACE_SYSTEM')))
check('a line said more than once keeps its last proper try, even minutes apart', /said the same line or made the same point more than once to get it right, next to each other or minutes apart\. Keep only the last proper try/.test(sys) && /When the last try is broken off or wrong, keep the last good one before it/.test(sys))
check('restarts keep the last complete try; mistakes, filler and chatter go', /Cut every earlier try and keep the last complete one/.test(sys) && /- mistake:/.test(sys) && /- filler:/.test(sys) && /- chatter:/.test(sys))
check('never cut for length, meaning and order kept, a different try that adds something kept', /never cut for length, and keep their meaning and their order/.test(sys) && /both add something, keep both/.test(sys))
check('the walk in and the walk off go, as in every edit', /EDGE_RULES,/.test(sys))
check('a Dead Space take is planned with its own rules', /o\.kind === 'deadspace' \? DEADSPACE_SYSTEM : PLAN_SYSTEM/.test(PL))

// ── Wired through ─────────────────────────────────────────────────────────────
const SRV = read('lib/review-edit-server.ts'), RT = read('app/api/review-edit/route.ts')
check('made in the shape filmed, with smooth cuts, and the joined lines’ cut points', /formats: settings\.kind === 'deadspace' \? \[deadSpaceFormat\(row\.info\.review\)\] : settings\.formats/.test(SRV) && /smoothCuts: settings\.smoothCuts !== false( && !makingLong)?, \.\.\.\(jn\?\.jumps\?\.length \? \{ jumps: jn\.jumps \} : \{\}\)/.test(SRV))
check('the video’s report says how many cuts were blended (a Video Builder video: where its clips meet, test-join-cuts)', /: smoothWords\(body\.smoothed\)\}/.test(SRV))
check('talking clips joined into a video blend or jump as the set chose; B-roll clips under a voice meet clean', /const talkingJoins = !\(mine as PartRow\[\]\)\.some\(\(p\) => p\.info\?\.voiceover === true\)/.test(SRV) && /const smooth = talkingJoins && joinsBlend\(joinChoice, c\.id\)/.test(SRV))
check('a talking set keeps where each of its lines starts', /talking: true, \.\.\.\(Array\.isArray\(j\.jumps\) \? \{ jumps: j\.jumps \} : \{\}\)/.test(RT))
check('only those Dead Space’s switch lets in can add one, and its list is its own', /settings\.kind === 'deadspace' && !canUsePreview\('dead_space', g\.tier\)/.test(RT) && /if \(forDeadSpace\) q = q\.eq\('settings->>kind', 'deadspace'\)/.test(RT))
check('admin first', canUsePreview('dead_space', 'admin') !== VIDEO_EDITING_OFF && !canUsePreview('dead_space', 'pro'))

// ── The page ──────────────────────────────────────────────────────────────────
const UI = read('components/dead-space/DeadSpace.tsx'), PAGE = read('app/(dashboard)/dead-space/page.tsx'), CB = read('components/review-editor/ComputerBatch.tsx'), DB = read('components/review-editor/DriveBatch.tsx'), BC = read('components/review-editor/BatchCheck.tsx')
check('a page behind its switch, in the menu beside the Review Editor', /canUsePreview\('dead_space', tier\) \? (<>\{VIDEO_EDITING_OFF && <VideoEditingOff feature="Dead Space" team \/>\})?<DeadSpace \/>/.test(PAGE) && /href: '\/dead-space'[^\n]*canUsePreview\('dead_space', effectiveTier\)/.test(read('components/layout/DashboardShellV2.tsx')))
check('talking takes only, from this computer or Google Drive, each a Dead Space video counted as an edited video', /<ComputerBatch settings=\{settings\} onAdded=\{load\} left=\{allowance\?\.left \?\? null\} deadSpace \/>/.test(UI) && /deadSpace \/>\n/.test(UI.slice(UI.indexOf('<DriveBatch'))) && /kindOf = \(v: BatchVideo\): VideoKind => \(deadSpace \? 'deadspace'/.test(CB) && /kindOf = \(v: BatchVideo\): VideoKind => \(deadSpace \? 'deadspace'/.test(DB) && /bucket = \(k: VideoKind\): 'review' \| 'trybe' => \(k === 'trybe' \? 'trybe' : 'review'\)/.test(CB))
check('no B-roll, no product, no kind to pick', /\{!deadSpace && pickTile\('b'/.test(CB) && /drive\.bRoll && !deadSpace \?/.test(DB) && /talkingOnly=\{deadSpace\}/.test(CB) && /\{!talkingOnly && \(\['review', 'trybe'\]/.test(BC) && /\{!talkingOnly && <>/.test(BC))
check('its settings: no logo, no title, no B-roll; smooth cuts, zooms and captions the creator’s to choose', /kind: 'deadspace', logo: null, broll: false, color: false, captions, zooms, smoothCuts: smooth/.test(UI) && /label="Smooth cuts"/.test(UI) && /label="Captions"/.test(UI))
check('every video says where it stands, what was taken out, and lists each cut with its reason', /deadSpaceReport\(live, e\.review\?\.duration \?\? 0, out\.seconds\)/.test(UI) && /What was cut \(\{live\.length\}\)/.test(UI) && /word: 'Not made', tone: 'bad'/.test(UI) && /Put a cut back in the Review Editor/.test(UI))
check('Smooth cuts on in Your look and the Video Builder’s options', /label="Smooth cuts"/.test(read('components/review-editor/ReviewEditor.tsx')) && /label="Smooth cuts"/.test(read('components/labs/TrybeStudioVideos.tsx')))

// ── No dashes in what the creator reads ───────────────────────────────────────
const shown = (src: string) => { const c = src.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '').replace(/\$\{[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, ' '); return [...c.matchAll(/'([^'\n]*)'|`([^`\n]*)`|>([^<>{}\n]+)</g)].map((m) => m[1] ?? m[2] ?? m[3] ?? '').join('\n') }
const noDash = (s: string) => !/[\u2013\u2014]| - /.test(shown(s))
check('no dashes in what the creator reads', noDash(UI) && noDash(PAGE) && !/[\u2013\u2014]/.test(KIND_WORDS.deadspace.line + rep.words))

if (failures.length) { console.error(`dead space: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('dead space: a talking head in, every mistake, retake and pause out, the last proper take kept, smooth cuts, said as it happened')
