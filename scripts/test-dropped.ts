// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// B-ROLL ADDED AS A RECORDING, AND NO ANSWER AT ALL (Seb, 2026-12-10:
// "trying to upload some b-roll without voice.. now it all failed"; the
// Video Builder said "Failed to fetch", then worked when pressed again).
// A recording with no voice goes in the B-roll column instead of failing,
// and a request that never came back is said plainly, never as the
// browser's own words.

import { readFileSync } from 'node:fs'
import { isDropped, DROPPED_WORDS, savedAfter } from '../lib/dropped'
import { noVoiceHeard } from '../lib/voice-split'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (f: string) => readFileSync(f, 'utf8')
const w = (text: string, start: number, end = start + 0.3) => ({ text, start, end })

// ── NO VOICE IN IT ───────────────────────────────────────────────────────────
check('nothing heard: B-roll', noVoiceHeard([], 9) && noVoiceHeard([w('hey', 1)], 9))
check('the speech service’s words for room noise: B-roll', noVoiceHeard([w('Thank', 2), w('you.', 2.3)], 8) && noVoiceHeard([w('you', 3), w('you', 5)], 8) && noVoiceHeard([w('Thanks', 1), w('for', 1.3), w('watching!', 1.6)], 12) && noVoiceHeard([w('Um,', 1), w('okay.', 2)], 10))
check('a stray word or two in a long clip: B-roll', noVoiceHeard([w('wow', 2), w('nice', 6), w('look', 9)], 12))
check('a short hook: a voice', !noVoiceHeard([w('Stop', 0.2), w('scrolling.', 0.6, 1.2)], 2.5))
check('a hook with pauses round it: a voice', !noVoiceHeard([w('This', 1), w('bracelet', 1.3), w('changed', 1.8), w('everything.', 2.3, 3)], 7))
check('a real recording: a voice', !noVoiceHeard('Here is what most people do not know about copper'.split(' ').map((t, i) => w(t, i * 0.4, i * 0.4 + 0.35)), 6))
check('thank you inside a real line: a voice', !noVoiceHeard('Thank you so much for watching this one, grab it below'.split(' ').map((t, i) => w(t, i * 0.4, i * 0.4 + 0.35)), 6))

const R = read('app/api/labs/trybe-studio/route.ts')
check('the split says no voice, and frees the upload', /if \(noVoiceHeard\(words, Number\(audio\.data\.durationSeconds\) \|\| 0\)\) \{\n\s+await db\.storage\.from\(BUCKET\)\.remove\(\[own\]\)/.test(R) && /noVoice: true \}, \{ status: 422 \}/.test(R) && /Add it as B-roll instead\./.test(R))
const M = read('components/labs/StudioMixer.tsx')
check('the Video Builder puts it in the B-roll column itself', /if \(d\.noVoice\) return await addAsBroll\(f\)/.test(M) && /so it went in the B-roll column\./.test(M) && /broll: \[\.\.\.c\.broll, \{ key, file: f, name: f\.name, seconds: facts\.seconds \}\]/.test(M))
check('a sideways clip with no voice is still left out, and said', /so it is B-roll, but it was filmed sideways/.test(M))

// ── NO ANSWER AT ALL ─────────────────────────────────────────────────────────
check('every browser’s words for no answer', ['TypeError: Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.', 'The network connection was lost.'].every(isDropped))
check('an answer from MVP is not a dropped connection', !isDropped('MVP answered 500') && !isDropped('') && !isDropped(null))
check('said plainly, what to do, no dashes', /No answer came back from MVP/.test(DROPPED_WORDS) && /Try it again\./.test(DROPPED_WORDS) && !/[–—]|\s-\s/.test(DROPPED_WORDS))
check('said on uploads that were being listened to', /if \(isDropped\(msg\)\) return \{ tone: 'bad', text: DROPPED_WORDS \}/.test(M) && /e\.name === 'TimeoutError'/.test(M))
// ── WHAT MVP SAVED ANYWAY ────────────────────────────────────────────────────
check('saved after the press', savedAfter('2026-12-10T22:05:00.000+00:00', '2026-12-10T22:01:00.000+00:00') && !savedAfter('2026-12-10T22:01:00.000+00:00', '2026-12-10T22:01:00.000+00:00') && !savedAfter('2026-12-10T21:00:00Z', '2026-12-10T22:00:00Z'))
check('a set never saved before: any save counts; no save, none', savedAfter('2026-12-10T22:05:00Z', undefined) && !savedAfter(null, '2026-12-10T22:00:00Z'))
const DS = read('lib/dropped.ts')
check('the set read again for up to three minutes, each read with a deadline', /tries \?\? 30/.test(DS) && /waitMs \?\? 6000/.test(DS) && /signal: AbortSignal\.timeout\(20_000\)/.test(DS) && /action: 'project', brandId: o\.brandId, product: o\.product/.test(DS))
const SC = read('components/labs/TrybeStudioScripts.tsx'), PL = read('components/labs/StudioPlan.tsx')
check('Write the scripts: no answer, then what MVP saved is shown, else said plainly', /const since = project\.updatedAt/.test(SC) && /looking for what it saves\.\.\./.test(SC) && /if \(p\?\.scripts\) \{ setErr\(null\); setNeedFacts\(null\); onProject\(p\); return \}/.test(SC) && /setErr\(DROPPED_WORDS\); return/.test(SC))
check('Check the hooks: the same', /const since = project\.updatedAt/.test(PL) && /if \(p\?\.options\?\.plan\)/.test(PL) && /setErr\(DROPPED_WORDS\); return/.test(PL))

if (failures.length) {
  console.error(`test-dropped: ${failures.length} failed`)
  for (const f of failures) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log('test-dropped: B-roll added as a recording goes in the B-roll column; no answer at all is said plainly with what to do')
