// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// B-ROLL ADDED AS A RECORDING, AND NO ANSWER AT ALL (Seb, 2026-12-10:
// "trying to upload some b-roll without voice.. now it all failed"; the
// Video Builder said "Failed to fetch", then worked when pressed again).
// A recording with no voice goes in the B-roll column instead of failing,
// and a request that never came back is said plainly, never as the
// browser's own words.

import { readFileSync } from 'node:fs'
import { isDropped, DROPPED_WORDS, savedAfter, fetchFresh, STALE_MS } from '../lib/dropped'
import { noVoiceHeard, LISTEN_STALE_MS, CUT_STALE_MS } from '../lib/voice-split'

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
check('the split says no voice, and frees the upload', /if \(noVoiceHeard\(words, Number\(audio\.data\.durationSeconds\) \|\| 0\)\) \{\n\s+await db\.storage\.from\(BUCKET\)\.remove\(\[own\]\)/.test(R) && /return \{ status: 422, body: \{ error: 'MVP heard no voice in it, so it looks like B-roll\. Add it as B-roll instead\.', noVoice: true \} \}/.test(R) && /Add it as B-roll instead\./.test(R))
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

// ── A LINE GONE STALE WHILE QUIET ────────────────────────────────────────────
async function stale() {
  const ok = new Response('{}', { status: 200 })
  const fake = (plan: Array<'drop' | 'ok' | 'other'>, clock: { t: number }, takes = 0) => {
    let n = 0
    const send = (async () => { const step = plan[n++]; clock.t += takes; if (step === 'drop') throw new TypeError('Failed to fetch'); if (step === 'other') throw new Error('boom'); return ok }) as unknown as typeof fetch
    return { send, sent: () => n }
  }
  const c1 = { t: 0 }, f1 = fake(['drop', 'ok'], c1, 50)
  const r1 = await fetchFresh('/x', { method: 'POST', body: '{}' }, () => c1.t, f1.send)
  check('failed at once with no answer: sent once more on a fresh line', r1.status === 200 && f1.sent() === 2)
  const c2 = { t: 0 }, f2 = fake(['drop', 'ok'], c2, STALE_MS + 1)
  let threw2 = false
  try { await fetchFresh('/x', { method: 'POST' }, () => c2.t, f2.send) } catch { threw2 = true }
  check('failed after longer: never sent twice (MVP may have it)', threw2 && f2.sent() === 1)
  const c3 = { t: 0 }, f3 = fake(['drop', 'drop'], c3, 10)
  let threw3 = false
  try { await fetchFresh('/x', {}, () => c3.t, f3.send) } catch (e) { threw3 = e instanceof Error && isDropped(e.message) }
  check('sent once more at most, then said', threw3 && f3.sent() === 2)
  const c4 = { t: 0 }, f4 = fake(['other', 'ok'], c4, 10)
  let threw4 = false
  try { await fetchFresh('/x', {}, () => c4.t, f4.send) } catch { threw4 = true }
  check('any other failure is not sent again', threw4 && f4.sent() === 1)
  const c5 = { t: 0 }, f5 = fake(['drop', 'ok'], c5, 10)
  const ac = new AbortController(); ac.abort()
  let threw5 = false
  try { await fetchFresh('/x', { signal: ac.signal }, () => c5.t, f5.send) } catch { threw5 = true }
  check('a stopped request is not sent again', threw5 && f5.sent() === 1)
}
const MX = read('components/labs/StudioMixer.tsx')
check('uploads, Write the scripts and Check the hooks send on a fresh line', /const ask = \(b: Record<string, unknown>, ms: number\) => fetchFresh\('\/api\/labs\/trybe-studio'/.test(MX) && /await fetchFresh\('\/api\/labs\/trybe-studio', \{ method: 'POST', headers: \{ 'Content-Type': 'application\/json' \}, body: JSON\.stringify\(\{ action: 'scripts'/.test(read('components/labs/TrybeStudioScripts.tsx')) && /await fetchFresh\('\/api\/labs\/trybe-studio', \{ method: 'POST', headers: \{ 'Content-Type': 'application\/json' \}, body: JSON\.stringify\(\{ action: 'mix_plan'/.test(read('components/labs/StudioPlan.tsx')))
check('a teleprompter recording that could not be split is kept: sent again or saved, never recorded twice', /void splitOne\(\[t\.file\]\)\.then\(\(ok\) => \{ if \(!ok\) setKeptTake\(t\.file\) \}\)/.test(MX) && /Your recording is kept on this page, so you do not have to record it again\./.test(MX) && />Send it again</.test(MX) && /onClick=\{\(\) => saveLocal\(keptTake\)\}/.test(MX))

// ── LISTENED TO IN THE BACKGROUND (Seb, 2026-12-10: "when I say send to MVP, no answer comes back") ──
const RS = read('app/api/labs/trybe-studio/route.ts')
check('the split runs after the answer, from next/server', /import \{ NextResponse, after \} from 'next\/server'/.test(RS) && /after\(async \(\) => \{\n\s+const out: SplitOut = await splitWork\(action, body, g, db, project, now, jobId\)/.test(RS))
check('the mixer is answered at once with a job, kept before the answer', /if \(body\.background === true && body\.from !== 'phone'\)/.test(RS) && /const start: CutJob = \{[^}]*state: 'cutting'[^}]*listening: true \}/.test(RS) && RS.indexOf("upsert({ key: `studiocut:${jobId}`, value: start") < RS.indexOf('return NextResponse.json({ job: jobId, listening: true })'))
check('the job ends done with the parts, or failed with why (and no voice said as B-roll)', /state: 'done', listening: false, at, parts: out\.body\.parts/.test(RS) && /state: 'failed', at, error: out\.body\.error \|\| 'MVP stopped before it finished', \.\.\.\(out\.body\.noVoice \? \{ noVoice: true \} : \{\}\)/.test(RS))
check('a talking take is cut under the same job, finished by the callback', /const cutId = jobId \|\| crypto\.randomUUID\(\)/.test(RS) && /if \(out\.status === 200 && out\.body\.job\) return/.test(RS))
check('the page without background (the phone) is answered as before', /const out = await splitWork\(action, body, g, db, project, now\)\n\s+return NextResponse\.json\(out\.body, \{ status: out\.status \}\)/.test(RS))
check('one still listening after the function’s five minutes is said to have stopped', LISTEN_STALE_MS > 300_000 && LISTEN_STALE_MS < CUT_STALE_MS && /st\.listening && Date\.now\(\) - Date\.parse\(st\.at\) > LISTEN_STALE_MS/.test(RS))
check('jobs from the computer never crowd the phone’s takes out of the list', /\.eq\('value->>phone', 'true'\)\.order\('updated_at'/.test(RS))
const MB = read('components/labs/StudioMixer.tsx')
check('the mixer asks for the background, then asks how it goes on short new questions', /action: asVoice \? 'split_voice' : 'split_video', url: u\.url, background: true \}, 60_000\)/.test(MB) && /ask\(\{ action: 'split_status', job: d\.job \}, 30_000\)/.test(MB))
check('the answer from the job: no voice goes to B-roll, a failure says why, nothing cut is not success', /if \(done\.noVoice\) return await addAsBroll\(f\)/.test(MB) && /done\.listening \? done\.error : `The video was not cut: \$\{done\.error\}`/.test(MB) && /None of the parts could be cut\. Add it again\./.test(MB))

void stale().then(() => {
  if (failures.length) {
    console.error(`test-dropped: ${failures.length} failed`)
    for (const f of failures) console.error(`  ✗ ${f}`)
    process.exit(1)
  }
  console.log('test-dropped: B-roll added as a recording goes in the B-roll column; no answer at all is said plainly with what to do; a recording is listened to in the background')
})
