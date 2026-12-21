// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHY A LISTEN FELL OVER, AND A DROPPED CONNECTION WAITED OUT (Seb's Refresh
// everything, 2026-12-21: "0 heard, 8 could not be heard" said no reason, and
// the Meta ads step ended on "Failed to fetch, asked 5 times. It was asked
// again 4 times.").
import { readFileSync } from 'node:fs'
import { listenFailWords, listenReasonsSaid, withoutLinks } from '../lib/listen-why'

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
check('a dropped connection on a step that may be asked again is asked for about two minutes', /const DROPPED_WAITS_MS = \[2000, 5000, 10000, 20000, 30000, 60000\] as const/.test(O) && /dropped && opts\.retry === true \? DROPPED_WAITS_MS : PASSING_WAITS_MS/.test(O))
check('an offline browser is waited for, up to 10 minutes, and said', /if \(dropped && browserOffline\(\)\) \{ offline = true; await backOnline\(OFFLINE_WAIT_MS\) \}/.test(O) && /const OFFLINE_WAIT_MS = 10 \* 60_000/.test(O) && /this browser said it was offline/.test(O))
check('how often and over how long MVP asked is said once, by the error itself', /asked \$\{n \+ 1\} times over \$\{Math\.max\(1, Math\.round\(\(Date\.now\(\) - began\) \/ 1000\)\)\} seconds/.test(O) && !/It was asked again/.test(O))
check('the wait for the browser to come back always ends', /const t = setTimeout\(done, maxMs\)/.test(O) && /window\.removeEventListener\('online', done\)/.test(O))

if (fails.length) { console.error(`listen-why: ${fails.length} failed\n - ${fails.join('\n - ')}`); process.exit(1) }
console.log('listen-why: all passed')
