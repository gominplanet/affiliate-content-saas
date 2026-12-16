// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE LOOK KIT IN MVP (Seb, 2026-12-01: "I'll approve all of them ... how are
// the users able to select or pre-select ... the looks that they want for
// their videos? ... let's add Chromium to MVP's video server"). The kit's one
// file, its plan on the video server, the edit graph, the member's choices
// and each video's own look, and the picker. Chromium itself is not run here
// (the build has none): ingest-service/test-kit-render-live.js runs it.

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import {
  AUTO_MIXES, PRESETS, DEFAULT_KIT, KIT_GRADES, TITLE_STYLES, CAPTION_STYLES, CUE_VARIANTS, LOOK_MODES,
  cleanKit, mixFor, kitPlan, twoLines, heroSeconds, cueTextFor, cueRefused, kitSaid, CUE_MAX,
} from '../lib/look-kit'
import { cleanSettings, DEFAULT_SETTINGS } from '../lib/review-edit'
import { canUsePreview } from '../lib/labs-preview'
import { lookKitOpen } from '../lib/trybe-plan'
import { VIDEO_EDITING_OFF } from '../lib/video-editing'

const require = createRequire(import.meta.url)
const KIT = require('../ingest-service/kit/kit.js')
const KR = require('../ingest-service/kit-render.js')
const EF = require('../ingest-service/edit-filters.js')

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

// ── ONE FILE, THREE PLACES ──
check('the browser preview draws with the very file the video server does', read('public/look-kit/kit.js') === read('ingest-service/kit/kit.js'))
check('the preview reel draws with it too', /<script src="\.\.\/\.\.\/ingest-service\/kit\/kit\.js"><\/script>/.test(read('scripts/look-kit/kit.html')) && /const \{ TITLE, CUE, FINE, PROGRESS, LABEL, GRADES \} = MVPKit/.test(read('scripts/look-kit/kit.html')))
check('every piece on the approved reel is in the kit', ['slam', 'highlight', 'marker', 'typewriter', 'tape', 'sticker', 'reveal'].every((s) => KIT.TITLE_STYLES.includes(s)) && ['pop', 'wordbox', 'karaoke', 'boxed'].every((s) => KIT.CAPTION_STYLES.includes(s)) && ['pill', 'chevrons', 'ring', 'arrow'].every((s) => KIT.CUE_VARIANTS.includes(s)))
check('the spring is Remotion’s: 0 at frame 0, settles at 1', KIT.spring(0) === 0 && Math.abs(KIT.spring(90, 200, 110) - 1) < 0.001)

// ── CAPTIONS GROUPED THE KIT'S WAY (4.6.1) ──
const words = 'I tried every serum on my shelf. This one actually works overnight, honestly.'.split(' ').map((text, i) => ({ text, start: i * 0.4, end: i * 0.4 + 0.35 }))
const pop = KIT.captionGroups(words, 'pop')
check('word styles: at most three words, closed at a stop, its stop taken off', pop.every((g: { words: unknown[] }) => g.words.length <= 3) && pop[2].words.map((w: { text: string }) => w.text).join(' ') === 'shelf' && !pop.some((g: { words: Array<{ text: string }> }) => g.words.some((w) => /[.,]$/.test(w.text))), pop.map((g: { words: Array<{ text: string }> }) => g.words.map((w) => w.text).join(' ')))
const sent = KIT.captionGroups(words, 'karaoke')
check('sentence styles: to the end of the sentence, the stop kept', sent.length === 2 && sent[0].words.map((w: { text: string }) => w.text).join(' ') === 'I tried every serum on my shelf.', sent.map((g: { words: Array<{ text: string }> }) => g.words.map((w) => w.text).join(' ')))
const long = KIT.captionGroups('This one sentence keeps going on and on, well past the forty six characters a line holds.'.split(' ').map((text, i) => ({ text, start: i * 0.3, end: i * 0.3 + 0.25 })), 'boxed')
check('a long sentence is cut near its middle, at the comma, until every line fits 46 characters', long.length >= 2 && /on,$/.test(long[0].words[long[0].words.length - 1].text) && long.every((g: { words: Array<{ text: string }> }) => g.words.map((w) => w.text).join(' ').length <= 46), long.map((g: { words: Array<{ text: string }> }) => g.words.map((w) => w.text).join(' ')))
check('a caption shows to the next one, or 0.6 s after its last word', pop[0].to === pop[1].from && Math.abs(pop[pop.length - 1].to - (words[words.length - 1].end + 0.6)) < 1e-9)

// ── A FRAME, DRAWN FROM THE TIME ALONE ──
const plan = { titles: [{ style: 'slam', text: 'STOP', from: 0.1, to: 3 }], cta: { variant: 'pill', text: 'GET LUMA', from: 5, to: 8 }, captions: { style: 'pop', words } }
check('nothing on screen is the empty frame', KIT.frame({ titles: [{ style: 'slam', text: 'X', from: 2, to: 3 }] }, 0.5) === '')
check('a settled title gives the same frame, so it is drawn once', KIT.frame({ titles: plan.titles }, 2.0) === KIT.frame({ titles: plan.titles }, 2.2))
check('numbers in a frame are rounded to two places', !/\d\.\d{3,}/.test(KIT.frame(plan, 1.37)))
check('the captions sit higher while the end cue is up (capY 0.6)', /top:1152px/.test(KIT.frame({ ...plan, captions: { style: 'pop', words: [{ text: 'BUY', start: 5.1, end: 5.5 }] } }, 5.3)))
check('the end cue’s ink is dark on yellow, white on the saturated reds (4.7)', KIT.inkOn('#ffd400') === '#141414' && KIT.inkOn('#ff2e63') === '#fff' && KIT.inkOn('#2fbf62') === '#fff')
check('an end cue never says a price or sale word unless the brand allows it', KIT.cueRefused('20% OFF') && KIT.cueRefused('FREE GIFT') && !KIT.cueRefused('GET LUMA') && !KIT.cueRefused('FREE GIFT', { saleOk: true, freeOk: true }))

// ── THE PLAN ON THE VIDEO SERVER, KEPT TO WHAT THE KIT DRAWS ──
const clean = KR.cleanKitPlan({ titles: [{ style: 'slam', text: 'STOP\nSCROLLING', from: 0.1, to: 3 }, { style: 'circle', text: 'x', from: 0, to: 2 }], cta: { variant: 'pill', text: '50% OFF TODAY', from: 5, to: 9 }, captions: { style: 'nope', words }, masks: Array.from({ length: 9 }, () => ({ label: 'WALLET', x: 0.6, y: 0.4, w: 0.3, h: 0.1, from: 0, to: 9 })) }, 8)
check('unknown styles and banned pieces are dropped, a two-line title kept', clean.titles.length === 1 && clean.titles[0].text === 'STOP\nSCROLLING' && !clean.captions, clean)
check('a refused end cue is not drawn at all', !clean.cta)
check('at most four label strips', clean.masks.length === 4)
check('nothing left is no plan', KR.cleanKitPlan({ titles: [{ style: 'circle', text: 'x', from: 0, to: 1 }] }, 5) === null)
check('each picture drawn once and held as long as it shows', JSON.stringify(KR.holds(['', '', 'a', 'a', 'a', 'b', '']).map((h: { html: string; frames: number }) => [h.html, h.frames])) === JSON.stringify([['', 2], ['a', 3], ['b', 1], ['', 1]]))
check('the kit’s fonts are listed for the image, eight of them', KR.kitFonts().length === 8 && /Montserrat\|100 900\|Montserrat\.ttf/.test(read('ingest-service/kit/fonts.txt')))
check('a font missing is refused, never drawn in a fallback face', /const gone = kitFonts\(\)\.filter\(\(f\) => !f\.present\)/.test(read('ingest-service/kit-render.js')) && /document\.fonts\.check\(spec\)/.test(read('ingest-service/kit-render.js')))
check('drawing has a time limit, after which the video is made without the look', /KIT_BUDGET_MS = 8 \* 60_000/.test(read('ingest-service/kit-render.js')) && /took longer than/.test(read('ingest-service/kit-render.js')))

// ── THE EDIT GRAPH ──
const built = EF.buildEditGraph({ segments: [[0, 8]], srcW: 1080, srcH: 1920, hasAudio: true, formats: ['vertical'], kit: { input: 1 } })
check('the kit’s track is laid over the vertical video from frame 0', /\[1:v\]setpts=PTS-STARTPTS,format=rgba\[kt\]/.test(built.graph) && /overlay=0:0:eof_action=pass\[verticalk\]/.test(built.graph), built.graph.slice(-300))
const pass = EF.lookPassGraph({ grade: 'teal', kit: true })
check('a put-together video: its grade, then the kit', /colorbalance/.test(pass.graph) && /\[lg\]\[kt\]overlay/.test(pass.graph))
check('the captions from subtitles when the kit could not draw them', /ass=\/x\.ass/.test(EF.lookPassGraph({ ass: '/x.ass' }).graph))
check('nothing to do is no second pass', EF.lookPassGraph({}) === null)
check('all nine of the kit’s grades exist on the video server', KIT_GRADES.every((g) => typeof EF.GRADES[g] === 'string'))

// ── THE VIDEO SERVER ──
const S = read('ingest-service/server.js')
check('render: the kit first, the classic title and end cue only when it could not be drawn', /const kitPlan = formats\.includes\('vertical'\) \? kitOf\(body\.kit, seconds\) : null/.test(S) && /if \(kit && spec\.kitAlt === true\) return null/.test(S))
check('render: its captions replace the subtitle engine’s', /!\(kit && kitPlan\.captions\)\) \{\n\s+ass = path\.join\(dir, 'captions\.ass'\)/.test(S))
check('render: what was drawn, or why not, is said back', /kitSaid = \{ drawn: true, frames: tr\.frames/.test(S) && /kitSaid = \{ missed:/.test(S) && /\.\.\.\(kitSaid \? \{ kit: kitSaid \} : \{\}\)/.test(S))
check('render: the copy without captions keeps the titles and the end cue', /The kit's track drawn again without its captions/.test(S))
check('put together: grade, the director\u2019s moves and kit drawn over the joined clips, sound copied', /const pass = lookPassGraph\(\{ grade: it\.grade, kit: !!kitFile, ass, moves \}\)/.test(S) && /'-c:a', 'copy'/.test(S) && /lookSaid = \{/.test(S))
check('stills: the kit at each moment, as the render will draw it', /renderKitStills\(\{ plan: kitPlan, times, dir \}\)/.test(S) && /kitStills\.get\(s\.t\)/.test(S))
check('health: whether this server can draw the kit, and why not', /kit: typeof kitHealth === 'object' \? kitHealth : null/.test(S))
const DF = read('ingest-service/Dockerfile')
check('the image has Chromium, the kit and its fonts', /npx playwright install --with-deps --only-shell chromium/.test(DF) && /COPY kit \.\/kit/.test(DF) && /RUN sh kit\/get-fonts\.sh/.test(DF) && /kit-render\.js \.\/\n/.test(DF))
check('Playwright pinned to one version', JSON.parse(read('ingest-service/package.json')).dependencies.playwright === '1.63.0')
check('fonts fetched into the image are never shipped from a laptop', /kit\/fonts/.test(read('ingest-service/.dockerignore')) && /ingest-service\/kit\/fonts\//.test(read('.gitignore')))

// ── WHAT A MEMBER CHOOSES ──
check('seven choices: Auto, Clean, Story, Bold, My own, Classic, None', LOOK_MODES.join(',') === 'auto,clean,story,bold,own,classic,none')
const font = (t: string) => (t === 'typewriter' || t === 'tape' ? 'Space Mono' : t)
const nb = AUTO_MIXES.map((m, i) => [m, AUTO_MIXES[(i + 1) % AUTO_MIXES.length]] as const)
check('Auto: neighbours never share a title style, title font, caption style or grade (the kit’s rotation)', nb.every(([a, b]) => a.title !== b.title && font(a.title as string) !== font(b.title as string) && a.captions !== b.captions && a.grade !== b.grade))
check('Auto: five videos, five grades', new Set(AUTO_MIXES.map((m) => m.grade)).size === 5)
check('Auto gives video k its own look, the same every make', JSON.stringify(mixFor(DEFAULT_KIT, 7)) === JSON.stringify(AUTO_MIXES[2]) && JSON.stringify(mixFor(DEFAULT_KIT, 2)) === JSON.stringify(AUTO_MIXES[2]))
check('the presets are the kit’s v1, v2 and v3', PRESETS.clean.captions === 'boxed' && PRESETS.story.captions === 'karaoke' && PRESETS.bold.captions === 'wordbox' && mixFor(cleanKit({ mode: 'bold' }), 3)!.title === 'slam')
check('Classic is MVP’s earlier look: no kit', mixFor(cleanKit({ mode: 'classic' }), 0) === null)
const own = cleanKit({ mode: 'own', own: { title: 'circle', captions: 'none', cue: 'ring', grade: 'sepia', color: 'red' }, cueText: '50% OFF', finePrint: 'Results vary — always.' })
check('a choice is kept to what the kit has', own.own.title === DEFAULT_KIT.own.title && own.own.captions === 'none' && own.own.cue === 'ring' && own.own.grade === DEFAULT_KIT.own.grade && own.own.color === DEFAULT_KIT.own.color, own)
check('a refused end cue is not kept; no dash in the fine print', own.cueText === '' && own.finePrint === 'Results vary , always.', own)
check('only the reel’s pieces are offered', TITLE_STYLES.length === 7 && CAPTION_STYLES.length === 4 && CUE_VARIANTS.length === 4 && KIT_GRADES.length === 9)
check('the look is kept with a set and in the saved look', cleanSettings({ kit: { mode: 'story' } }).kit?.mode === 'story' && cleanSettings({}, { ...DEFAULT_SETTINGS, kit: cleanKit({ mode: 'bold' }) }).kit?.mode === 'bold' && cleanSettings({}).kit === undefined)
// Labs first (Seb alone), then OPEN on 2026-12-08 (Seb: "Open the overlays to Pro and Plus"): Pro, and TRYBE MVP Plus through lib/trybe-plan lookKitOpen.
// While video editing is switched off (lib/video-editing) the team only, Pro and Plus again when it is on.
check('open to Pro and TRYBE MVP Plus, as the Video Builder is; never TRYBE MVP Free', canUsePreview('look_kit', 'admin') !== VIDEO_EDITING_OFF && lookKitOpen('admin', null) !== VIDEO_EDITING_OFF && (VIDEO_EDITING_OFF ? !canUsePreview('look_kit', 'pro') && !lookKitOpen('pro', null) && !lookKitOpen('free', 'month') : canUsePreview('look_kit', 'pro') && lookKitOpen('pro', null) && lookKitOpen('free', 'month') && lookKitOpen('free', 'year')) && !lookKitOpen('free', null))

// ── ONE VIDEO'S PLAN ──
const vw = Array.from({ length: 30 }, (_, i) => ({ text: `w${i}`, start: i * 0.5, end: i * 0.5 + 0.4 }))
const p1 = kitPlan({ mix: AUTO_MIXES[0], seconds: 18, words: vw, title: 'The one thing I changed for my skin', hookEnd: 2.2, ctaFrom: 14.5, cueText: 'GET LUMA', finePrint: 'Results vary.' }) as { titles: Array<{ style: string; text: string; from: number; to: number }>; cta: { from: number; to: number; text: string; variant: string }; captions: { style: string; words: unknown[] }; disclaimer: { from: number } }
check('the hero title on the hook from 0.1 s, long enough to read, in two lines', p1.titles[0].style === 'slam' && p1.titles[0].from === 0.1 && p1.titles[0].to >= 2.6 && p1.titles[0].text.includes('\n'), p1.titles)
check('the end cue from the call to action to the end, in the look’s variant', p1.cta.from === 14.7 && p1.cta.to >= 18 && p1.cta.variant === 'pill' && p1.cta.text === 'GET LUMA')
check('the captions in the look’s style, every word', p1.captions.style === 'wordbox' && p1.captions.words.length === 30)
check('fine print from the end cue on', p1.disclaimer.from === 14.7)
check('no call to action known: the end cue in the last seconds', (kitPlan({ mix: AUTO_MIXES[1], seconds: 10, words: [], title: null, cueText: 'GET IT' }) as { cta: { from: number } }).cta.from === 7.7)
check('typed titles get time to finish', heroSeconds('typewriter', 'nobody tells you this about serums') > heroSeconds('slam', 'STOP'))
check('a title breaks near its middle', twoLines('the one thing I changed') === 'the one thing\nI changed' && twoLines('short') === 'short')
check('the end cue: GET and the brand, a plain invitation when the name is too long', cueTextFor(DEFAULT_KIT, 'Luma') === 'GET LUMA' && cueTextFor(DEFAULT_KIT, 'The Extraordinarily Long Brand Co') === 'SEE IT BELOW' && cueTextFor(cleanKit({ cueText: 'SHOP THE SERUM' }), 'Luma') === 'SHOP THE SERUM' && 'SHOP THE SERUM'.length <= CUE_MAX)
check('refused words in a cue', cueRefused('BIG SALE') && !cueRefused('SHOP THE SERUM'))
check('the card says what the server drew, and when it drew nothing, why and what the video has instead', /^Look: Slam title, Word box captions, Pill end cue, bright colour\.$/.test(kitSaid({ drawn: true, titles: 1, captions: true, cue: true }, AUTO_MIXES[0])) && /could not be drawn this time \(Chromium is not installed on the video server yet\), so this video has MVP’s classic captions and titles/.test(kitSaid({ missed: 'Chromium is not installed on the video server yet' }, AUTO_MIXES[0])))

// ── EACH VIDEO SENDS ITS LOOK ──
const R = read('lib/review-edit-server.ts')
check('the look only for a member who has it (Pro or TRYBE MVP Plus), else Classic', /return \(await kitOpenFor\(db, row\.user_id\)\) \? settings\.kit : null/.test(R) && /return lookKitOpen\(String\(data\?\.tier \|\| 'pro'\), trybePlanOf\(data\)\)/.test(R))
check('a set’s clips are made bare (no captions, no title), for the look drawn when put together', /const clipBare = !!kitChoice && row\.studio_role === 'clip'/.test(R) && /words: clipBare \? \[\] : spec\.words/.test(R) && /const title = !clipBare && kitChoice\?\.mode !== 'none' && settings\.title\.on/.test(R) && /\.\.\.\(clipBare \? \{ bare: true \} : \{\}\)/.test(R))
check('a whole video sends its plan and grade; the classic title and end cue go as fallbacks', /\.\.\.\(kit && kitMix \? \{ kit, \.\.\.\(kitMix\.grade !== 'none' \? \{ grade: kitMix\.grade \} : \{\}\) \} : \{\}\)/.test(R) && /\.\.\.\(kit\?\.cta \? \{ kitAlt: true \} : \{\}\)/.test(R) && /\.\.\.\(kit\?\.titles \? \{ kitAlt: true \} : \{\}\)/.test(R))
check('the stills before the render show the look', /grade: kitMix \? \(kitMix\.grade === 'none' \? undefined : kitMix\.grade\) : look\.grade, color: settings\.color, logo: logoSpec, title: titleSpec, \.\.\.\(kit \? \{ kit \} : \{\}\)/.test(R))
check('put together: each video’s look, its number running on through the set', /if \(choice && !Number\.isInteger\(kitK\)\) kitK = first\.studio_project_id \? nextK\+\+ : kitKOf\(c\.id\)/.test(R) && /\.\.\.\(plan && mix \? \{ kit: plan, \.\.\.\(mix\.grade !== 'none' \? \{ grade: mix\.grade \} : \{\}\) \} : \{\}\), \.\.\.\(lookWords\.length \? \{ words: lookWords \} : \{\}\)/.test(R))
check('bare clips are still captioned when the look can no longer be drawn', /const lookWords = bare && cs\.captions \?/.test(R))
check('the card is written from what the server said, never from the choice alone', /const kitBack = \(body\.kit \?\? \(body\.look/.test(R) && /did not say \(it is being updated\)/.test(R) && /\$\{lookNote\}/.test(R))

// ── THE PICKER ──
const V = read('components/labs/TrybeStudioVideos.tsx'), L = read('components/labs/StudioLook.tsx'), RT = read('app/api/review-edit/route.ts')
check('the picker shows for those let in, in the set’s options', /setCanKit\(d\.lookKit === true\)/.test(V) && /lookKit: lookKitOpen\(g\.tier, g\.trybePlan\)/.test(RT) && /<StudioLook kit=\{look\.kit\}/.test(V))
check('a new set starts on the saved look, else Auto', /kit: savedKit \?\? \{ \.\.\.DEFAULT_KIT, own: \{ \.\.\.DEFAULT_KIT\.own \} \}/.test(V))
check('the preview plays the same file the server draws with', /s\.src = '\/look-kit\/kit\.js'/.test(L) && /kit\.frame\(plan, /.test(L) && /prefers-reduced-motion/.test(L))
check('Auto previews three videos, each its own look', /\[0, 1, 2\]\.map\(\(k\) => \(\{ mix: shownMix\(mixFor\(kit, k\)!\), label: `Video \$\{k \+ 1\}` \}\)\)/.test(L))
check('pre-select: the look every new set starts with, only the look changed in the saved look', /if \(action === 'save_kit'\)/.test(RT) && /const settings = \{ \.\.\.cleanSettings\(cur\?\.settings \?\? DEFAULT_SETTINGS\), callouts: \[\], kit \}/.test(RT) && /'Use for all my new sets'/.test(L))
check('the classic title switch gives way to title words in a look', /\{!kitOn && <Toggle on=\{look\.title\.on\}/.test(V) && /id="look-title-words"/.test(V))
check('a refused end cue is said, not silently dropped', /An end cue never says free, sale, off, deal, discount, a % or a \$/.test(L))
check('no dashes in what members read', ![L, read('lib/look-kit.ts')].some((t) => /[–—]|\s-\s[A-Za-z]/.test(t.split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l) && /['"`]/.test(l)).join('\n'))))
check('the video server’s new step is said in words', /case 'look': return `On the video server: drawing the look/.test(read('components/review-editor/ReviewEditor.tsx')))

if (failures.length) { console.error(`look kit: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('look kit: one file drawn by the video server, the reel and the picker; each video its own look, said as drawn; Auto, presets, own and Classic, saved as the member’s default')
