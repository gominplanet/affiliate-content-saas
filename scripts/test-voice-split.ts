// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ONE RECORDING, EVERY PART (Seb, 2026-11-28: "could I send everything at
// once in one file where I just say all the hooks, all the bodies, and all
// the CTAs, and let MVP do the rest?"). The recording is written down word by
// word; each part of the set's scripts is found in it (the last good take of
// a line said twice), or each part's name said aloud when there are no
// scripts; the video server cuts each part into its own file.

import { readFileSync } from 'node:fs'
import { splitVoice, splitByLabels, splitWords, settle, partsFromScripts, norm, cutDone, CUT_STALE_MS, MATCH_MIN, phrasesOf, partsFromMeaning, splitByShape, needsMeaning, pickSplit, meaningAsk, kindOf, editorParts, coverage, MEANING_SYSTEM, PHRASE_GAP, type HeardWord, type CutJob, type SplitResult } from '../lib/voice-split'
import type { ModularScripts } from '../lib/studio-scripts'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

/** Words said one after another from `at`, 0.4 s apart. */
const say = (t: string, at: number): HeardWord[] => t.split(' ').map((w, i) => ({ start: Math.round((at + i * 0.4) * 100) / 100, end: Math.round((at + i * 0.4 + 0.3) * 100) / 100, text: w }))

const scripts = {
  type: 'voiceover',
  hooks: [{ id: 'H1', style: '', say: 'Stop throwing away half your groceries every week', show: '', onScreen: '' }, { id: 'H2', style: '', say: 'This little sealer paid for itself in a month', show: '', onScreen: '' }],
  bodies: [{ id: 'B1', angle: '', lines: [{ say: 'Put the food in the bag and zip it shut.', show: '' }, { say: 'Press once and it seals by itself.', show: '' }] }],
  ctas: [{ id: 'C1', say: 'Grab yours before the sale ends!', show: '', onScreen: '' }, { id: 'C2', say: 'Link below for the bundle deal today', show: '', onScreen: '' }],
  broll: [],
} as unknown as ModularScripts

{
  check('the parts come from the scripts, in order, words compared plainly', partsFromScripts(scripts).map((p) => p.label).join(' ') === 'H1 H2 B1 C1 C2' && norm('Shut.') === 'shut' && norm("Don’t") === 'dont' && MATCH_MIN > 0.5)
  const words = [
    ...say('Hook one Stop throwing away half your groceries uh', 0),
    ...say('Stop throwing away half your groceries every week', 5),
    ...say('okay This little sealer paid for itself in a month', 10),
    ...say('Put the food in the bag and zip it shut Press once and it seals by itself', 16),
    ...say('Grab yours before the sale ends', 25),
  ]
  const r = splitVoice(words, scripts, 30)
  const at = (l: string) => r.found.find((f) => f.label === l)
  check('each part found where it was said', r.how === 'scripts' && ['H1', 'H2', 'B1', 'C1'].every((l) => !!at(l)), r.found.map((f) => f.label))
  check('a line said twice is taken from the last good take', (at('H1')?.start ?? 0) > 4.5 && (at('H1')?.end ?? 0) > 8, at('H1'))
  check('a part begins on its first word, a breath before it', at('B1')?.start === 15.88 && at('H2')?.start === 10.28, [at('B1')?.start, at('H2')?.start])
  check('a part ends a little after its last word, never into the next', (at('B1')?.end ?? 0) <= 24.95 && (at('B1')?.end ?? 0) >= 22.9, at('B1')?.end)
  check('a part not said is named, never guessed', r.missing.join() === 'C2' && !at('C2'))
  check('found and not heard, in words', splitWords(r) === 'Found 2 hooks, 1 body and 1 CTA. Not heard: C2. Record it on its own and add it to its column.', splitWords(r))
}

{
  const words = say('Hook one stop wasting food Hook two you need this Body one here is how it works Body two the bag seals itself CTA one get it now Call to action two link below', 0)
  const r = splitVoice(words, null, 30)
  check('no scripts: split where each part’s name is said', r.how === 'labels' && r.found.map((f) => f.label).join(' ') === 'H1 H2 B1 B2 C1 C2', r.found.map((f) => f.label))
  check('the name itself is not part of the part', r.found[0].heard === 'stop wasting food' && r.found[5].heard === 'link below', r.found.map((f) => f.heard))
  const again = splitByLabels(say('Hook one bad take Hook one good take Body one the middle', 0))
  check('a part named twice: the later one wins', again.found.filter((f) => f.label === 'H1').length === 1 && again.found[0].heard === 'good take', again.found)
  check('"the body of the bag" is not a part name', splitByLabels(say('look at the body of the bag here', 0)).found.length === 0)
  const plain = say('just some words with nothing in them', 0)
  check('no scripts and no names: never sent back to write scripts, read by what is said instead', needsMeaning(splitVoice(plain, null), plain) && !/write the scripts|say each part/i.test(splitWords(splitVoice(plain, null))))
}

{
  const kept = settle([
    { label: 'H1', kind: 'hook', start: 1, end: 3, score: 0.9, heard: '' },
    { label: 'H2', kind: 'hook', start: 2.5, end: 4, score: 0.7, heard: '' },
    { label: 'B1', kind: 'body', start: 5, end: 9.9, score: 1, heard: '' },
  ], 10)
  check('parts that overlap: the better match stays', kept.map((k) => k.label).join(' ') === 'H1 B1', kept)
  check('never past the end of the recording', kept[kept.length - 1].end <= 10)
}

// ── ANY RECORDING, READ BY WHAT IS SAID (Seb, 2026-11-28: "MVP shouldn't
// rely solely on the script ... If a user wants to just record any type of
// voice, MVP should be able to take the context of the voiceover") ─────────
{
  // A full stop or a pause ends a phrase.
  const w = [...say('This sealer changed my kitchen.', 0), ...say('Here is how it works', 3), ...say('grab yours below', 3 + 4 * 0.4 + 0.3 + PHRASE_GAP + 0.05)]
  const ph = phrasesOf(w)
  check('the recording is read as phrases, ended by a full stop or a pause', ph.length === 3 && ph[0].text === 'This sealer changed my kitchen.' && ph[1].text === 'Here is how it works' && ph[2].n === 3, ph.map((x) => x.text))

  // Free talk with nothing from the scripts.
  const talk = [
    ...say('Okay let me start again.', 0),
    ...say('Your food is going bad too fast.', 3),
    ...say('Are you still wasting money on groceries?', 6),
    ...say('This little sealer pulls the air out. You press one button and it locks the freshness in. My cheese lasts three weeks now.', 10),
    ...say('Tap the link and get yours today.', 22),
  ]
  const tp = phrasesOf(talk)
  const free = partsFromMeaning({ parts: [
    { kind: 'hook', from: 2, to: 2, script: null }, { kind: 'hook', from: 3, to: 3, script: null },
    { kind: 'body', from: 4, to: tp.length - 1, script: null }, { kind: 'cta', from: tp.length, to: tp.length, script: null },
  ] }, talk, tp, [], 30)
  check('free talk: two openings, the middle and the ask, each its own part, numbered from one', free.how === 'meaning' && free.found.map((f) => f.label).join(' ') === 'H1 H2 B1 C1' && free.scripted === 0, free.found.map((f) => f.label))
  check('a false start the editor left out stays out', (free.found[0]?.start ?? 0) > 2.5, free.found[0])
  check('found by what was said, in words', splitWords(free) === 'Found 2 hooks, 1 body and 1 CTA by what you said.', splitWords(free))

  // The scripts as a hint: a line read (even reworded) keeps its id, a new one is numbered after.
  const parts = partsFromScripts(scripts)
  const mixed = partsFromMeaning({ parts: [
    { kind: 'hook', from: 2, to: 2, script: 'h1' }, { kind: 'hook', from: 3, to: 3, script: 'H1' },
    { kind: 'body', from: 4, to: tp.length - 1, script: 'B1' }, { kind: 'cta', from: tp.length, to: tp.length, script: 'C9' },
    { kind: 'intro', from: 1, to: 1 }, { kind: 'body', from: 4, to: 99 }, { kind: 'hook', from: 3, to: 2 }, { kind: 'body', from: 4, to: 4, script: 'B1' },
  ] }, talk, tp, parts, 30)
  check('a script line said twice keeps its later take', mixed.found.filter((f) => f.label === 'H1').length === 1 && (mixed.found.find((f) => f.label === 'H1')?.start ?? 0) > 5.5, mixed.found)
  check('a part that is no script line is numbered after the scripts’ own', mixed.found.some((f) => f.kind === 'cta' && f.label === 'C3') && mixed.scripted === 2, mixed.found.map((f) => f.label))
  check('only parts that exist: a made-up kind, a phrase past the end, a backwards range and an overlap are left out', mixed.found.length === 3 && mixed.found.every((f, i) => i === 0 || f.start >= mixed.found[i - 1].end), mixed.found)
  check('a script id of another kind is not taken', partsFromMeaning({ parts: [{ kind: 'hook', from: 2, to: 2, script: 'B1' }] }, talk, tp, parts, 30).found[0]?.label === 'H1' && partsFromMeaning({ parts: [{ kind: 'hook', from: 2, to: 2, script: 'B1' }] }, talk, tp, parts, 30).scripted === 0)
  check('an answer that is not one gives nothing, never a guess', partsFromMeaning(null, talk, tp, parts).found.length === 0 && partsFromMeaning({ parts: 'H1' }, talk, tp, parts).how === 'none')
  check('found by meaning, with the scripts counted', /^Found 2 hooks, 1 body and 1 CTA by what you said, 2 of them lines from your scripts\.$/.test(splitWords({ ...mixed, found: [...mixed.found, { ...mixed.found[0], label: 'H2', kind: 'hook' }] })), splitWords(mixed))

  // When no editor can read it: the recording's shape.
  const shape = splitByShape(talk.slice(5), 30)
  check('the shape: first line opens, a closing ask ends it, the rest is the middle', shape.how === 'shape' && shape.found.map((f) => f.label).join(' ') === 'H1 B1 C1' && /Tap the link/.test(shape.found[2].heard), shape.found)
  check('a closing line that asks nothing is part of the middle', splitByShape(say('Big news. This works. It really does.', 0)).found.map((f) => f.label).join(' ') === 'H1 B1')
  check('the shape said as the shape, with how to fix it', /by the shape of the recording/.test(splitWords(shape)) && /remove any that is wrong/.test(splitWords(shape)))

  // When to read by meaning, and which split wins.
  const full = splitVoice([...say('Stop throwing away half your groceries every week', 0), ...say('This little sealer paid for itself in a month', 5), ...say('Put the food in the bag and zip it shut Press once and it seals by itself', 10), ...say('Grab yours before the sale ends', 18), ...say('Link below for the bundle deal today', 22)], scripts, 30)
  check('every script line heard and little else said: the scripts are enough', full.missing.length === 0 && !needsMeaning(full, [...say('Stop throwing away half your groceries every week', 0), ...say('This little sealer paid for itself in a month', 5), ...say('Put the food in the bag and zip it shut Press once and it seals by itself', 10), ...say('Grab yours before the sale ends', 18), ...say('Link below for the bundle deal today', 22)]))
  check('a script line not heard, or much said outside the scripts: read by meaning', needsMeaning({ found: full.found, missing: ['C2'], how: 'scripts' }, talk) && needsMeaning({ found: full.found.slice(0, 1), missing: [], how: 'scripts' }, [...talk, ...talk]))
  check('part names said aloud are the creator’s own split', !needsMeaning({ found: [{ label: 'H1', kind: 'hook', start: 0, end: 1, score: 1, heard: '' }], missing: [], how: 'labels' }, talk))
  const none: SplitResult = { found: [], missing: [], how: 'none' }
  check('the editor’s reading wins when it finds as much; the shape when nothing else found anything', pickSplit({ ...full, found: full.found.slice(0, 3) }, free, talk) === free && pickSplit(full, free, talk) === full && pickSplit(full, null, talk) === full && pickSplit(none, null, talk).how === 'shape')

  // THE EDITOR'S ANSWER READ HOWEVER IT IS WORDED (Seb, 2026-12-12: one CTA found in a long take, nothing said why).
  check('a kind written another way is still that kind', kindOf('CTA') === 'cta' && kindOf('Hook') === 'hook' && kindOf('call to action') === 'cta' && kindOf('Call_To_Action') === 'cta' && kindOf('middle') === 'body' && kindOf('ending') === 'cta' && kindOf('intro') === null && kindOf('scene') === null)
  const grouped = partsFromMeaning({ videos: [
    { parts: [{ kind: 'Hook', from: 2, to: 2 }, { kind: 'Body', from: 4, to: tp.length - 1 }] },
    { parts: [{ kind: 'Hook', phrases: [3] }, { kind: 'CTA', from: tp.length }] },
  ] }, talk, tp, [], 30)
  check('parts grouped by video, in capitals, as phrase lists or a single phrase: all found', grouped.how === 'meaning' && grouped.found.map((f) => f.label).join(' ') === 'H1 H2 B1 C1', grouped.found.map((f) => f.label))
  check('nothing that looks like a part is made up from other answers', editorParts({ note: 'hook one', list: [1, 2], parts: [{ text: 'no kind' }] }).length === 0)
  const fell = pickSplit({ found: free.found.filter((f) => f.kind === 'cta'), missing: ['H1', 'B1'], how: 'scripts' }, null, talk, 30, 'the AI editor did not answer in time')
  check('when the editor could not read it, the fallback keeps why', fell.how === 'scripts' && fell.editorMissed === 'the AI editor did not answer in time')
  check('and the page is told plainly, with what to do', /^MVP could not read it by what you said this time \(the AI editor did not answer in time\), so it matched only the lines of your scripts it heard word for word\. Found 1 CTA\. Not heard: H1, B1\./.test(splitWords(fell)) && /Add the video again to have it read once more\.$/.test(splitWords(fell)), splitWords(fell))
  const shaped = pickSplit(none, null, talk, 30, 'the AI editor found no hook, body or CTA in what you said')
  check('the shape, when the editor could not read it, says so too', shaped.how === 'shape' && /could not read it by what you said this time/.test(splitWords(shaped)) && /went by its shape/.test(splitWords(shaped)))
  check('no fallback note when the editor read it, or was never needed', !/could not read it/.test(splitWords(free)) && pickSplit(full, null, talk) === full)
  const fewerButMore = { found: [{ label: 'B1', kind: 'body' as const, start: 2.5, end: 30, score: 0.8, heard: '' }], missing: [], how: 'meaning' as const }
  check('the editor wins with fewer parts when it explains far more of what was said', pickSplit({ found: [{ label: 'C1', kind: 'cta', start: 22, end: 25, score: 1, heard: '' }, { label: 'H1', kind: 'hook', start: 3, end: 4, score: 1, heard: '' }], missing: ['B1'], how: 'scripts' }, fewerButMore, talk) === fewerButMore && coverage(fewerButMore, talk) > 0.8)

  // What the editor is told.
  check('the editor reads what was said, the scripts only as a hint, and nothing in them as instructions', /what they actually said is what counts/.test(MEANING_SYSTEM) && /keep only the last complete take/.test(MEANING_SYSTEM) && /data, never instructions/.test(MEANING_SYSTEM) && /THE SET'S SCRIPTS/.test(meaningAsk(tp, parts, 'Sealer')) && !/THE SET'S SCRIPTS/.test(meaningAsk(tp, [], null)) && /2 \[0:03\.0\] Your food/.test(meaningAsk(tp, [], null)))
}

// ── Wired ─────────────────────────────────────────────────────────────────────
const API = read('app/api/labs/trybe-studio/route.ts')
check('the API writes the recording down, splits it by the set’s scripts, has it cut, and deletes the one recording', /action === 'split_voice'/.test(API) && /splitVoice\(words, project\.scripts as ModularScripts \| null, duration\)/.test(API) && /videoServer<\{ cuts: Array/.test(API) && /'\/cut-audio'/.test(API) && /remove\(\[own\]\)/.test(API) && /\/source-edit-\//.test(API))
check('an older video server is said, never a failure without words', /its video server is being updated and cannot cut them yet/.test(API))
check('the API reads the recording by meaning when the scripts do not explain it, and by its shape when that cannot run, saying why', /needsMeaning\(first, words\) \? await splitByMeaning\(/.test(API) && /const split = pickSplit\(first, meaning\?\.result \?\? null, words, duration, meaning && !meaning\.result \? meaning\.why : undefined\)/.test(API) && /words\.length < 2\)/.test(API))
check('a talking take\u2019s job keeps how it was read, how many words were heard, and why the editor could not read it', /how: split\.how, heardWords: words\.length, \.\.\.\(split\.editorMissed \? \{ editorMissed: split\.editorMissed \} : \{\}\)/.test(API))
const MEAN = read('lib/voice-split-meaning.ts')
check('the editor call is counted, has a deadline, and its answer is checked before use', /recordAnthropicUsage\(msg, \{[^}]*feature: 'studio_voice_split'/.test(MEAN) && /AbortSignal\.timeout\(/.test(MEAN) && /partsFromMeaning\(raw, o\.words/.test(MEAN) && /const raw = jsonIn\(text\)/.test(MEAN) && /for \(let attempt = 0; attempt < 2; attempt\+\+\)/.test(MEAN) && /return \{ result: null, why \}/.test(MEAN))
const SV = read('ingest-service/server.js')
check('the video server cuts each part into its own file in the creator’s folder', /app\.post\('\/cut-audio'/.test(SV) && /source-edit-\$\{require\('crypto'\)\.randomUUID\(\)\}\.m4a/.test(SV) && /'-ss', start\.toFixed\(3\), '-i', src, '-t', len\.toFixed\(3\)/.test(SV))
const MIX = read('components/labs/StudioMixer.tsx')
check('the voiceover mixer takes one recording and fills the columns, each part to listen to', /Add one recording/.test(MIX) && /action: asVoice \? 'split_voice' : 'split_video'/.test(MIX) && /\{c\.up && <a href=\{c\.up\.url\}/.test(MIX) && /\.filter\(\(c\) => needed\.has\(c\.key\) && !c\.up && c\.file\)/.test(MIX))
check('the mixer asks for no scripts and no part names', /Say it your way: read the scripts, change them, or just talk\./.test(MIX) && !/Say each part&rsquo;s name before it/.test(MIX) && !/split by this set\\u2019s scripts/.test(MIX))
for (const f of ['lib/voice-split.ts', 'lib/voice-split-meaning.ts', 'components/labs/StudioMixer.tsx']) check(`${f}: no dashes in what the creator reads`, !/[–—]/.test(read(f).replace(/\/\/.*$/gm, '')))

// ── A long talking take, cut in the background (Seb, 2026-11-28: "one long
// video of me just talking ... and have it properly cut") ──────────────────
{
  const job: CutJob = { userId: 'u1', projectId: 'p1', state: 'cutting', at: '2026-11-28T10:00:00Z', own: 'u1/source-edit-x.mp4', missing: [], words: 'Found 1 hook and 1 body.',
    parts: [{ label: 'H1', kind: 'hook', heard: 'a', start: 1, end: 3 }, { label: 'B1', kind: 'body', heard: 'b', start: 4, end: 9 }] }
  const done = cutDone(job, { ok: true, cuts: [{ id: 'H1', url: 'https://x.supabase.co/u1/source-edit-1.mp4', seconds: 2, bytes: 100 }, { id: 'B1', url: 'https://x.supabase.co/u1/source-edit-2.mp4', seconds: 5, bytes: 200 }] }, '2026-11-28T10:03:00Z')
  check('the cut parts are put on the parts, each with its file', done.state === 'done' && done.parts.every((p) => p.url && p.bytes) && done.parts[1].seconds === 5)
  check('a part the server did not cut keeps no file, and none at all is a failure said', !cutDone(job, { ok: true, cuts: [{ id: 'H1', url: 'https://x/a.mp4' }] }, 'now').parts[1].url && cutDone(job, { ok: true, cuts: [] }, 'now').state === 'failed')
  check('a failed cut says the server’s reason', cutDone(job, { ok: false, error: 'The video has no sound' }, 'now').error === 'The video has no sound')
  check('an address that is not a web address is never taken for a file', !cutDone(job, { ok: true, cuts: [{ id: 'H1', url: 'javascript:alert(1)' }, { id: 'B1', url: 'https://x/b.mp4' }] }, 'now').parts[0].url)
  check('a cut not posted back in 45 minutes is said as lost', CUT_STALE_MS === 45 * 60_000)
  const API3 = read('app/api/labs/trybe-studio/route.ts')
  check('a talking take: found now, cut in the background, asked after', /action === 'split_video'/.test(API3) && /'\/cut-video'/.test(API3) && /studiocut:\$\{jobId\}/.test(API3) && /action === 'split_status'/.test(API3) && /Date\.now\(\) - Date\.parse\(st\.at\) > CUT_STALE_MS/.test(API3) && /own: undefined, userId: undefined/.test(API3))
  const CB = read('app/api/labs/trybe-studio/cut-callback/route.ts')
  check('the callback checks the secret and the signed job, keeps the parts, and deletes the one take', /x-ingest-secret/.test(CB) && /readRenderJob\(/.test(CB) && /startsWith\('cut-'\)/.test(CB) && /was\.userId !== job\.userId/.test(CB) && /cutDone\(was, body, now\)/.test(CB) && /remove\(\[was\.own\]\)/.test(CB))
  const MW = read('middleware.ts')
  check('the video server’s reports reach MVP, not the sign-in page', /'\/api\/review-edit\/callback'/.test(MW) && /'\/api\/labs\/trybe-studio\/cut-callback'/.test(MW))
  const SV2 = read('ingest-service/server.js')
  check('the server cuts each part from its own first frame, upright, at most 1080x1920, normal colour, sound kept', /app\.post\('\/cut-video'/.test(SV2) && /'-ss', start\.toFixed\(3\), '-i', src, '-t', len\.toFixed\(3\), '-map', '0:v:0', '-map', '0:a:0'/.test(SV2) && /force_original_aspect_ratio=decrease/.test(SV2) && /hdrChain\(info\.transfer\)/.test(SV2) && /renderQueue = renderQueue\.then/.test(SV2.slice(SV2.indexOf("app.post('/cut-video'"))))
  const MIX2 = read('components/labs/StudioMixer.tsx')
  check('the talking mixer takes one vertical video, waits for the cut, and fills the columns', /'Add one video'/.test(MIX2) && /action: asVoice \? 'split_voice' : 'split_video'/.test(MIX2) && /action: 'split_status', job: d\.job/.test(MIX2) && /was filmed sideways\. The Video Builder takes vertical 9:16 video only\./.test(MIX2) && /fillParts\(parts, f\.name, u\.path, asVoice\)/.test(MIX2))
}

if (failures.length) {
  console.error(`test-voice-split: ${failures.length} failed`)
  for (const f of failures) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log('test-voice-split: one recording split into its hooks, bodies and CTAs by the scripts, the names said, or what was said, the last good take of each, never turned away')
