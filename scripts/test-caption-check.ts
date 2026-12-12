// Run: npx tsx scripts/test-caption-check.ts
// THE CAPTIONS AGAINST THE FINISHED VIDEO'S OWN SOUND (lib/caption-check):
// a clean video passes; a word cut off at a join, a restart kept, a stretch
// with no caption, captions running late, and a silent video are each said;
// a filler word dropped or a word written another way is not called a problem.
import { readFileSync } from 'node:fs'
import {
  compareCaptions, captionCheckWords, captionCheckDue, keepCaptionWords, readCaptionWords, cutsOf, segmentCuts, normWord,
  type CapWord, type CaptionCheck,
} from '../lib/caption-check'

let fails = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`  ok  ${name}`)
  else { fails++; console.log(`  FAIL ${name}`, detail ?? '') }
}

/** Words said one after another from `from`, each `each` seconds long. */
function say(text: string, from: number, each = 0.32): CapWord[] {
  return text.split(' ').map((t, i) => ({ text: t, start: Math.round((from + i * each) * 100) / 100, end: Math.round((from + (i + 1) * each - 0.04) * 100) / 100 }))
}
const shift = (w: CapWord[], by: number) => w.map((x) => ({ ...x, start: x.start + by, end: x.end + by }))

// The hook runs right up to the first cut, as a hook clip does.
const hook = say('This serum changed my skin in one week', 0.62)
const body = say('I put two drops on every night before bed and the redness is gone', 3.2)
const cta = say('Tap the link to get yours today', 8.4)
const captions = [...hook, ...body, ...cta]
const cuts = [3.2, 8.4]

// 1. THE SAME WORDS, A LITTLE OFF IN TIME (as a second listen is): a pass.
{
  const heard = captions.map((w, i) => ({ ...w, start: w.start + (i % 2 ? 0.06 : -0.05), end: w.end + 0.03 }))
  const r = compareCaptions(captions, heard, { cuts })
  check('the same words heard where they show: a pass', r.state === 'pass' && r.matched === captions.length, r)
  const w = captionCheckWords({ url: 'u', at: new Date().toISOString(), ...r }, { captioned: true })
  check('a pass says it matches, with how much was heard', w?.tone === 'ok' && /they match what is said \(100% of 29 words/.test(w.text), w)
}

// 2. A FILLER WORD DROPPED, "okay" WRITTEN "OK", "skin-care" as "skincare": still a pass.
{
  const caps = [...say('So okay this is my skin-care routine', 0), ...say('and it really works for dry skin', 2.6)]
  const heard = [...say('OK this is my skincare routine', 0.3), ...say('and it really works for dry skin', 2.6)]
  const r = compareCaptions(caps, heard, { cuts: [2.6] })
  check('a filler dropped and words written another way are not problems', r.state === 'pass', r)
}

// 3. A WORD CUT OFF WHERE TWO CLIPS MEET: the last word of the hook is never heard.
{
  const heard = [...say('This serum changed my skin in one', 0.62), ...body, ...cta]
  const r = compareCaptions(captions, heard, { cuts })
  check('a word cut off at a join is said, at the cut', r.state === 'warn' && r.unheard.length === 1 && r.unheard[0].text === 'week' && r.unheard[0].cut === true, r)
  const w = captionCheckWords({ url: 'u', at: new Date().toISOString(), ...r }, { captioned: true })
  check('the card names the word, the time and the cut', w?.tone === 'warn' && /“week” shows at 0:03 but is not heard \(cut off where two pieces meet\)/.test(w.text), w)
}

// 4. A RESTART KEPT: "I put two drops, I put two drops on every night".
{
  const heard = [...hook, ...say('I put two drops I put two drops on every night before bed and the redness is gone', 3.2, 0.24), ...cta]
  const r = compareCaptions(captions, heard, { cuts })
  check('a restart kept is said as said twice', r.doubled.length === 1 && /I put two drops/.test(r.doubled[0].text) && r.state === 'warn', r.doubled)
}

// 5. THE SAME WORDS AT THE END OF ONE CLIP AND THE START OF THE NEXT.
{
  const caps = [...say('You need this serum', 0), ...say('serum is the best I have tried', 1.6)]
  const r = compareCaptions(caps, caps, { cuts: [1.6] })
  check('one word said each side of a cut is said twice, at the cut', r.doubled.length === 1 && r.doubled[0].text === 'serum' && r.doubled[0].cut === true, r.doubled)
  const plain = compareCaptions(say('it is really really good', 0), say('it is really really good', 0), { cuts: [] })
  check('"really really" away from a cut is not a restart', plain.doubled.length === 0 && plain.state === 'pass', plain.doubled)
}

// 6. SPEECH WITH NO CAPTION: a whole line heard where nothing shows.
{
  const caps = [...hook, ...cta]
  const heard = [...hook, ...body, ...cta]
  const r = compareCaptions(caps, heard, { cuts })
  check('a line said with no caption is said', r.state === 'warn' && r.uncaptioned.length === 1 && /redness is gone/.test(r.uncaptioned[0].text), r.uncaptioned)
}

// 7. CAPTIONS RUNNING LATE after the second clip (a join that shifted the sound).
{
  const heard = [...hook, ...shift(body, -0.6), ...shift(cta, -0.6)]
  const r = compareCaptions(captions, heard, { cuts })
  check('captions late on a stretch are said, from that stretch', r.state === 'warn' && r.drift.length === 2 && r.drift[0].from === 3.2 && r.drift[0].by === -0.6, r.drift)
  const w = captionCheckWords({ url: 'u', at: new Date().toISOString(), ...r }, { captioned: true })
  check('the card says from when and by how much', /from 0:03 the captions show 0\.6s after the words are said/.test(w?.text ?? ''), w)
  const far = compareCaptions(captions, shift(captions, 2.2), { cuts })
  check('captions far off the voice (beyond a pair) are still said, never a pass', far.state === 'warn' && far.drift.length >= 1, far)
}

// 8. NOTHING HEARD, captions on screen: the loudest problem.
{
  const r = compareCaptions(captions, [], { cuts })
  const w = captionCheckWords({ url: 'u', at: new Date().toISOString(), ...r }, { captioned: true })
  check('a video with captions and no voice heard is never a pass', r.state === 'warn' && /heard no words in it, though it has 29 captioned words/.test(w?.text ?? ''), w)
}

// 9. A DIFFERENT LINE UNDER THE CAPTIONS (the wrong take's words).
{
  const heard = [...hook, ...say('My sister borrowed it and now she wants her own bottle', 3.2), ...cta]
  const r = compareCaptions(captions, heard, { cuts })
  check('captions that say a different line from the voice are said', r.state === 'warn' && r.differs.some((d) => d.counts), r.differs)
}

// 10. ONE WORD HEARD ANOTHER WAY away from a cut ("serum" as "syrup"): listed, not a problem.
{
  const heard = captions.map((w) => (w.text === 'serum' ? { ...w, text: 'syrup' } : w))
  const r = compareCaptions(captions, heard, { cuts })
  check('one word heard another way is kept, not called a problem', r.state === 'pass' && r.differs.length === 1 && !r.differs[0].counts, r.differs)
}

// THE KEPT FORM, THE CUTS, AND WHEN A CHECK IS DUE.
{
  const k = keepCaptionWords(captions, { cuts: [3.2, 8.4, 99], seconds: 10.6 })
  const back = readCaptionWords(JSON.parse(JSON.stringify(k)))
  check('caption words kept small and read back the same', !!k && k.words.length === 29 && k.cuts.join() === '3.2,8.4' && back?.words.length === 29 && back.words[1].text === 'serum' && back.seconds === 10.6)
  check('no words, nothing kept', keepCaptionWords([], { seconds: 3 }) === undefined && readCaptionWords(null) === null && readCaptionWords({ words: 'x' }) === null)
  check('cuts are where pieces meet', cutsOf([3.2, 5.2, 2.2]).join() === '3.2,8.4' && segmentCuts([[1, 2.5], [4, 5], [6, 9]]).join() === '1.5,2.5')
  check('words compared without case, marks or spelled numbers', normWord('Don’t') === 'dont' && normWord('Two') === '2' && normWord('OK!') === 'okay' && normWord('Café') === 'cafe')
  const t = Date.parse('2026-12-12T12:00:00Z')
  const at = (ms: number) => new Date(t - ms).toISOString()
  const done = (c: Partial<CaptionCheck>) => c as CaptionCheck
  check('due: never checked, or checked on another file', captionCheckDue(null, 'a', t) && captionCheckDue(done({ url: 'old', at: at(0), state: 'pass' }), 'a', t))
  check('not due: checked on this file', !captionCheckDue(done({ url: 'a', at: at(0), state: 'warn' }), 'a', t))
  check('a check that started and never finished is started again after a while', !captionCheckDue(done({ url: 'a', at: at(60_000), state: 'checking' }), 'a', t) && captionCheckDue(done({ url: 'a', at: at(11 * 60_000), state: 'checking' }), 'a', t) && !captionCheckDue(done({ url: 'a', at: at(11 * 60_000), state: 'checking', tries: 3 }), 'a', t))
  const stuck = captionCheckWords(done({ url: 'a', at: at(11 * 60_000), state: 'checking', tries: 3 }), { captioned: true, nowMs: t })
  check('one that started three times and never finished is said as that, not as checking', stuck?.tone === 'missed' && /started and did not finish/.test(stuck.text), stuck)
  check('a video made before checks, long ago, says nothing rather than checking forever', captionCheckWords(null, { captioned: true, madeAt: at(7 * 3600_000), nowMs: t }) === null && captionCheckWords(null, { captioned: true, madeAt: at(60_000), nowMs: t })?.tone === 'wait')
  check('one that could not run is tried again, three times at most', captionCheckDue(done({ url: 'a', at: at(5 * 60_000), state: 'missed', tries: 1 }), 'a', t) && !captionCheckDue(done({ url: 'a', at: at(5 * 60_000), state: 'missed', tries: 3 }), 'a', t))
  const miss = captionCheckWords(done({ url: 'a', at: at(0), state: 'missed', missed: 'the listening did not finish' }), { captioned: true })
  check('could not run is said as such, never as a pass', miss?.tone === 'missed' && /could not be checked against the finished video’s sound: the listening did not finish\./.test(miss.text))
  check('waiting is said while it runs, and nothing for a video without captions', captionCheckWords(null, { captioned: true })?.tone === 'wait' && captionCheckWords(null, { captioned: false }) === null)
}

// WIRED IN: kept when sent, checked once made, shown on the card.
{
  const S = readFileSync('lib/review-edit-server.ts', 'utf8')
  const cb = readFileSync('app/api/review-edit/callback/route.ts', 'utf8')
  const cron = readFileSync('app/api/cron/review-edits/route.ts', 'utf8')
  const api = readFileSync('app/api/review-edit/route.ts', 'utf8')
  const card = readFileSync('components/labs/TrybeStudioVideos.tsx', 'utf8')
  check('a put-together video keeps the caption words it is sent with, and an old check goes', /captionWords: keepCaptionWords\(lookWords, \{ cuts: cutsOf\(each\.map\(\(x\) => x\.seconds\)\), seconds: all\.seconds \}\), captionCheck: undefined/.test(S))
  check('a video made in one piece keeps its caption words (never a clip)', /captionWords: !clip && !clipBare && row\.studio_brand_id \? keepCaptionWords\(spec\.words, \{ cuts: segmentCuts\(spec\.segments\), seconds: spec\.seconds \}\) : undefined, captionCheck: undefined/.test(S))
  check('the check listens to the finished file once, booked, and deletes the sound after', /export async function checkCaptions\(/.test(S) && /'\/stream-audio', \{ url, userId \}/.test(S) && /feature: 'caption_check', model: 'fal-whisper', images: 1/.test(S) && /storage\.from\(EDIT_BUCKET\)\.remove\(\[heardPath\]\)/.test(S))
  check('a failure is kept as could not run, never as a pass', /state: 'missed', missed:/.test(S) && /transcribeToCuesStrict\(/.test(S))
  check('written only while the file checked is still the video', /freshUrl !== url/.test(S))
  check('checked once a video is made, and by the cron for any missed', /checkCaptions\(db, id, job\.userId\)/.test(cb) && /captionChecksDue\(/.test(cron))
  check('the page gets what the card says, once the video is made', /captions: r\.status === 'done' \? captionCheckWords\(r\.info\?\.captionCheck, \{ captioned: !!r\.info\?\.captionWords, madeAt: r\.made_at \}\) : null/.test(api))
  check('the card shows it: amber when it found something or could not run', /e\.studio\?\.captions/.test(card) && /captions\.tone === 'ok' \? GREEN : e\.studio\.captions\.tone === 'wait' \? 'var\(--text-3\)' : AMBER/.test(card) && /e\.studio\?\.captions\?\.tone === 'wait'/.test(card))
}

console.log(fails ? `\n${fails} failed` : '\nall passed')
process.exit(fails ? 1 : 0)
