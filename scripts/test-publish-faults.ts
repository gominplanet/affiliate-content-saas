// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TWO SCHEDULED POSTS THAT FAILED WITH THE WRONG WORDS (2026-12-22).
//
// Threads: the container was made and read FINISHED, then threads_publish
// answered code 24/4279009, "The requested resource does not exist", type
// OAuthException. MVP told the member their connection was no longer valid and
// to reconnect, because it read Meta's type label (on nearly every Meta error)
// as a dead token. The token had just worked twice.
//
// Pinterest: a fault on Pinterest's servers came through as its own text,
// "Something went wrong on our end. Sorry about that.", with no status code.
// It read as MVP apologising, and the scheduler could not tell it was a passing
// fault, so it never tried again.
import { readFileSync } from 'node:fs'
import { describeMetaError, isMetaAuthError, isThreadsNotReady } from '../lib/meta-error'
import { pinterestError } from '../services/pinterest'

const fails: string[] = []
const check = (name: string, ok: boolean, detail?: string) => { if (!ok) fails.push(detail ? `${name}: ${detail}` : name) }

const threadsLag = { error: { message: 'The requested resource does not exist', type: 'OAuthException', code: 24, error_subcode: 4279009, fbtrace_id: 'AbC123' } }
check('Threads\u2019 own lag is not a dead connection', !isMetaAuthError(threadsLag) && isThreadsNotReady(threadsLag))
const said = describeMetaError('Threads', 'publish', threadsLag, 400)
check('it says what happened and that there is nothing to reconnect', /could not find the post it had just prepared/.test(said) && /nothing to reconnect/.test(said) && !/Reconnect Threads and try again/.test(said) && /code 24\/4279009/.test(said), said)

check('a type label with some other code is not called a dead token', !isMetaAuthError({ error: { type: 'OAuthException', code: 100, message: 'Invalid parameter' } }))
check('a real dead token still is', isMetaAuthError({ error: { type: 'OAuthException', code: 190 } }) && isMetaAuthError({ error: { type: 'OAuthException', message: 'bad token' } }) && /Reconnect Threads and try again/.test(describeMetaError('Threads', 'publish', { error: { type: 'OAuthException', code: 190 } }, 400)))

const T = readFileSync('services/threads/index.ts', 'utf8')
check('Threads publishes again twice, after 4s and 8s, on that code only', /for \(const wait of \[0, 4_000, 8_000\]\)/.test(T) && /if \(publishRes\.ok\) break/.test(T) && /if \(!isThreadsNotReady\(err\)\) break/.test(T) && /throw new Error\(describeMetaError\('Threads', 'publish', err, publishRes\?\.status \?\? 0\)\)/.test(T))

const p500 = pinterestError('pin', 500, { message: 'Something went wrong on our end. Sorry about that.' }).message
check('a Pinterest server fault names Pinterest and keeps its status', /^Pinterest had a problem on its side \(HTTP 500\) at the pin step/.test(p500) && /Nothing is wrong with your connection/.test(p500) && /Pinterest said: "Something went wrong on our end\. Sorry about that\."/.test(p500), p500)
check('any other Pinterest refusal keeps its words and its status', pinterestError('board create', 400, { message: 'Cannot add non-sandbox pins on sandbox boards' }).message === 'Pinterest refused the board create (HTTP 400): Cannot add non-sandbox pins on sandbox boards' && pinterestError('pin', 401, {}).message === 'Pinterest refused the pin (HTTP 401)')
const P = readFileSync('services/pinterest/index.ts', 'utf8')
check('every Pinterest refusal goes through it', !/throw new Error\(err\.message \|\|/.test(P) && (P.match(/throw pinterestError\(/g) || []).length === 5)

const R = readFileSync('app/api/cron/process-scheduled/route.ts', 'utf8')
const m = R.match(/const TRANSIENT_RE = (\/.*\/i)\n/)
const re = m ? new RegExp(m[1].slice(1, -2), 'i') : null
check('the scheduler tries both again, as it does any passing fault', !!re && re.test(said) && re.test(p500) && re.test(describeMetaError('Threads', 'publish', { error: { code: 2, message: 'Service temporarily unavailable' } }, 500)))
check('and still does not retry a dead token or a refused pin', !!re && !re.test(describeMetaError('Threads', 'publish', { error: { type: 'OAuthException', code: 190, message: 'Error validating access token' } }, 400)) && !re.test(pinterestError('pin', 400, { message: 'Invalid link' }).message))

if (fails.length) { console.error(`publish faults: ${fails.length} failed\n - ${fails.join('\n - ')}`); process.exit(1) }
console.log('publish faults: Threads\u2019 lag is retried and never called a dead connection; Pinterest\u2019s own faults name Pinterest and are retried')
