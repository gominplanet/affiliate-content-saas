// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHY A LISTEN FELL OVER, AND A DROPPED CONNECTION WAITED OUT (Seb's Refresh
// everything, 2026-12-21: "0 heard, 8 could not be heard" said no reason, and
// the Meta ads step ended on "Failed to fetch, asked 5 times. It was asked
// again 4 times.").
import { readFileSync, existsSync } from 'node:fs'
import { listenFailWords, listenReasonsSaid, withoutLinks, refusedByChecker } from '../lib/listen-why'

const fails: string[] = []
const check = (name: string, ok: boolean | undefined, detail?: unknown) => { if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }

// The transcription service's error shapes.
const signed = 'https://media.example-cdn.com/v/abc.mp4?Expires=1&Signature=zzz&Key-Pair-Id=k'
const download = { message: 'Unprocessable Entity', status: 422, body: { detail: [{ loc: ['body', 'audio_url'], msg: `Failed to download the file from ${signed}. Please check the URL is accessible.`, type: 'file_download_error', input: signed }] } }
const said = listenFailWords(download)
check('the reason in the body is said, not only "Unprocessable Entity"', /Failed to download the file/.test(said) && /422/.test(said), said)
check('a signed video link never lands in the words, only its host', !/https?:\/\//.test(said) && !/Signature|Expires|Key-Pair/.test(said) && /a link on media\.example-cdn\.com/.test(said), said)
check('a plain string detail is said', /Exhausted balance/.test(listenFailWords({ message: 'Forbidden', status: 403, body: { detail: 'User is locked. Reason: Exhausted balance.' } })))
check('a plain error keeps its message', listenFailWords(new Error('transcription is not set up (no fal key)')) === 'transcription is not set up (no fal key)')
check('nothing at all still says something', listenFailWords(undefined) === 'the transcription did not finish' && listenFailWords({}) === 'the transcription did not finish')
check('the words are kept short', listenFailWords({ message: 'x'.repeat(900) }).length <= 220)
check('a message the body repeats is said once', (listenFailWords({ message: 'Bad thing', status: 500, body: { message: 'Bad thing' } }).match(/Bad thing/g) || []).length === 1)
check('links are taken out of any text', withoutLinks(`see ${signed} now`) === 'see (a link on media.example-cdn.com) now')

check('reasons from a pass are said once each, at most two', listenReasonsSaid(['422 Failed to download', '422 failed to download', 'Timed out', 'Third']) === '422 Failed to download; Timed out')
check('no reasons say nothing', listenReasonsSaid(undefined) === '' && listenReasonsSaid([]) === '' && listenReasonsSaid([3, null]) === '')
check('a reason with a link loses the link', !/https?:/.test(listenReasonsSaid([`Could not read ${signed}`])))

// Wired through.
const T = readFileSync('lib/shorts-transcribe.ts', 'utf8')
check('a strict listen throws the service\u2019s real reason', /if \(strict\) throw new Error\(listenFailWords\(e\)\)/.test(T))
const H = readFileSync('lib/trybe-top-hear.ts', 'utf8')
check('the row keeps the real reason, no link', /const why = listenFailWords\(e\)/.test(H))
const R = readFileSync('app/api/labs/trybe/route.ts', 'utf8')
check('the listen pass sends its reasons back with links out', /reasons\.push\(withoutLinks\(String\(o\.error\)\)\.slice\(0, 160\)\)/.test(R))
const O = readFileSync('components/labs/TrybeOutreach.tsx', 'utf8')
check('Refresh everything says why the listens fell over', /if \(Array\.isArray\(r\.reasons\)\) reasons\.push\(\.\.\.r\.reasons\)/.test(O) && /The listening service said: \$\{listenReasonsSaid\(reasons\)\}/.test(O))

// A dropped connection.
check('a dropped connection on a step that may be asked again is asked for about two minutes, or 15 when the wait is shown and can be stopped', /const DROPPED_WAITS_MS = \[2000, 5000, 10000, 20000, 30000, 60000\] as const/.test(O) && /const DROPPED_WAITS_LONG_MS: readonly number\[\] = \[\.\.\.DROPPED_WAITS_MS, \.\.\.Array\.from\(\{ length: 12 \}, \(\) => 60_000\)\]/.test(O) && /dropped && opts\.retry === true \? \(opts\.waiting && opts\.stopped \? DROPPED_WAITS_LONG_MS : DROPPED_WAITS_MS\) : PASSING_WAITS_MS/.test(O))
check('an offline browser is waited for, up to 10 minutes, and said', /if \(dropped && browserOffline\(\)\) \{ offline = true; await backOnline\(OFFLINE_WAIT_MS\) \}/.test(O) && /const OFFLINE_WAIT_MS = 10 \* 60_000/.test(O) && /this browser said it was offline/.test(O))
check('how often and over how long MVP asked is said once, by the error itself', /asked \$\{n \+ 1\} times over \$\{Math\.max\(1, Math\.round\(\(Date\.now\(\) - began\) \/ 1000\)\)\} seconds/.test(O) && !/It was asked again/.test(O))
check('the wait for the browser to come back always ends', /const t = setTimeout\(done, maxMs\)/.test(O) && /window\.removeEventListener\('online', done\)/.test(O))

// REFUSED TWICE, SET ASIDE (Seb's Refresh everything, 2026-12-22: "0 heard, 8
// could not be heard. The listening service said: 422 Unprocessable Entity:
// The content could not be processed because it contained material flagged
// by a content checker.. 31 still to hear").
const flagged = '422 Unprocessable Entity: The content could not be processed because it contained material flagged by a content checker.'
check('a content checker refusal is known as one', refusedByChecker(flagged) && refusedByChecker('content_policy_violation') && !refusedByChecker('422 Failed to download the file') && !refusedByChecker(null))
check('a reason ending in a full stop is said without a second one', listenReasonsSaid([flagged]) === flagged.slice(0, -1) && !/\.\.$/.test(`${listenReasonsSaid([flagged])}.`))
check('a refusal now and the time before is marked refused twice, never written off by the listen itself', /refusedByChecker\(why\) && refusedByChecker\(row\.detail\) \? \{ refusedTwice: true \}/.test(H) && !/setAside: why/.test(H))
check('the listen pass sets them aside only while the service takes other videos', /if \(twice\.length && \(heard \+ nothing > 0 \|\| check\?\.heard\)\) \{ setAside = await setAsideRefused\(admin, twice\); failed -= setAside \}/.test(R) && /\.in\('submission_id', ids\)\.eq\('state', 'waiting'\)/.test(H))
check('the listen pass sends the count set aside and the test clip\u2019s answer', /failed, partial, setAside, check: check \? \{ heard: check\.heard, why: check\.why \} : null, left: count/.test(R))
check('when every video is refused, MVP sends its own clip to tell the videos from the service', /const check = failed > 0 && refused === failed && heard \+ nothing === 0 \? await listenCheck\(admin, new URL\(request\.url\)\.origin\)/.test(R) && /export const LISTEN_CHECK_PATH = '\/audio\/listen-check\.mp3'/.test(H) && /const LISTEN_CHECK_KEEP_MS = 60 \* 60_000/.test(H))
check('the test clip is in the repo and open without sign-in', existsSync('public/audio/listen-check.mp3') && /\n  '\/audio',\n/.test(readFileSync('middleware.ts', 'utf8')))
check('a test clip not heard fails the step and says every feature that listens is affected', /check\.heard \? ' MVP\\u2019s own test clip was heard fine/.test(O) && /so the listening service is refusing everything right now, not just these videos/.test(O) && /serverFailed \|\| \(check && !check\.heard\) \? 'failed'/.test(O))
check('a round where every one fell over does not end the listening; three in a row do', /if \(!r\.tried \|\| left === 0\) break\n\s*if \(\(r\.heard \|\| 0\) \+ \(r\.nothing \|\| 0\) \+ \(r\.setAside \|\| 0\) === 0\) \{ if \(\+\+idle >= 3\) break \} else idle = 0/.test(O) && !/\(r\.heard \|\| 0\) \+ \(r\.nothing \|\| 0\) === 0 \|\| left === 0\) break/.test(O))
check('the step says how many were set aside, and why', /setAside \? `\$\{setAside\} set aside \(the listening service\\u2019s content checker refused/.test(O))
check('the products step says no second, different brand total', /Every brand on TRYBE\\u2019s list now has its products from this week/.test(O) && !/Every one of the \$\{listed\.toLocaleString\(\)\} brands/.test(O))

// WHAT A DROPPED CONNECTION LOOKED LIKE, AND HOW FAR THE STEP GOT (Seb's
// Refresh everything, 2026-12-22: Meta ads "Not done: ... Failed to fetch,
// asked 7 times over 216 seconds", its count of brands gone).
check('each dropped try is timed, and the error says how long they took', /if \(dropped\) tries\.push\(Date\.now\(\) - t0\)/.test(O) && /return avg < 2 \? '; each try failed at once' : `; each try failed after about \$\{Math\.round\(avg\)\} seconds`/.test(O) && /\$\{triesWords\(tries\)\}/.test(O))
check('a wait that ran minutes long is said as the computer asleep or the tab paused', /if \(over > 120_000\) slept \+= over/.test(O) && /this computer was asleep, or Chrome paused this tab, for about/.test(O))
check('Stop is heard during a long wait, a second at a time', /if \(opts\.stopped\?\.\(\)\) throw new Error\(API_STOPPED\)/.test(O) && /x\.state = 'skipped'; x\.text = `\$\{sofar\}\$\{sofar \? 'it was stopped' : 'Stopped'\} while waiting/.test(O))
check('the steps that run long wait patiently and say so on the step', ["top100_listen' }, patient('listen')", "top100_templates' }, patient('templates')", "catalog_refresh' }, patient('products')", "pay: firstPass }, patient('sites')", "filters: NO_FILTERS }, patient('meta')"].every((t) => O.includes(t)) && /x\.text = w \? `\$\{base\} Waiting for MVP\\u2019s server: \$\{w\}` : base/.test(O))
check('a step that fell over keeps how far it got', /const sofar = got && \/\\d\/\.test\(got\) \? `\$\{got\.replace/.test(O) && /x\.text = e instanceof Error \? `\$\{sofar\}/.test(O))
check('an error while Meta ads runs is put on Meta ads, not on Websites beside it', /const x = steps\.find\(\(y\) => y\.id === 'meta' && y\.state === 'running'\) \|\| steps\.find\(\(y\) => y\.state === 'running'\)/.test(O))
check('set aside videos are not said to have their words', /setAside \? ' None left to hear: every other Top 100 video filed has its words\.'/.test(O))

if (fails.length) { console.error(`listen-why: ${fails.length} failed\n - ${fails.join('\n - ')}`); process.exit(1) }
console.log('listen-why: all passed')
