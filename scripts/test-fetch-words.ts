// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// "FAILED TO FETCH" IN WORDS, ON EVERY SCREEN (Seb: "fix all of the errors").
// A request to MVP that fails at once is sent once more; a drop that lasts is
// thrown in words that still hold the browser's own, so the screens that
// already tell a drop apart keep doing so.

import { readFileSync } from 'node:fs'
import { wordedFetch, droppedInWords, ownWords, toMvp, AT_ONCE_MS } from '../lib/fetch-words'
import { isDropped } from '../lib/dropped'
import { isPassingTrouble } from '../lib/upstream-words'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const ORIGIN = 'https://app.example'
const drop = () => { throw new TypeError('Failed to fetch') }
const noWait = async () => {}

async function main() {
  // WHERE IT APPLIES
  check('MVP\u2019s own addresses', toMvp('/api/x', ORIGIN) && toMvp(ORIGIN + '/api/x', ORIGIN))
  check('other sites are left alone', !toMvp('https://storage.example/upload', ORIGIN) && !toMvp('//evil.example/x', ORIGIN))

  // THE WORDS
  const said = droppedInWords('Failed to fetch')
  check('the words say what happened and what to do', /dropped before MVP answered/.test(said) && /Press it again\.$/.test(said))
  check('every screen that tells a drop apart still does', isDropped(said) && isPassingTrouble(null, said))
  check('the browser\u2019s own words come back out', ownWords(said) === 'Failed to fetch' && ownWords('Other') === 'Other')
  check('no dashes', !/[\u2013\u2014]| - /.test(said))

  // A DROP AT ONCE: SENT ONCE MORE
  let n = 0
  const f1 = wordedFetch((async () => { n++; if (n === 1) drop(); return new Response('ok') }) as typeof fetch, ORIGIN, () => 0, noWait)
  const r1 = await f1('/api/x', { method: 'POST', body: '{}' })
  check('a drop at once is sent once more and answers', n === 2 && (await r1.text()) === 'ok')

  // A DROP THAT LASTS: WORDS
  n = 0
  const f2 = wordedFetch((async () => { n++; return drop() }) as typeof fetch, ORIGIN, () => 0, noWait)
  const e2 = await f2('/api/x').then(() => null, (e: Error) => e)
  check('two drops: asked twice, then words', n === 2 && !!e2 && e2.message === said, e2 && e2.message)

  // A DROP AFTER LONGER: MVP MAY HAVE IT, NEVER SENT TWICE
  n = 0
  let t = 0
  const f3 = wordedFetch((async () => { n++; t += AT_ONCE_MS + 1; return drop() }) as typeof fetch, ORIGIN, () => t, noWait)
  const e3 = await f3('/api/x', { method: 'POST', body: '{}' }).then(() => null, (e: Error) => e)
  check('a drop after longer is not sent twice', n === 1 && !!e3 && e3.message === said)

  // LEFT AS THEY ARE
  n = 0
  const f4 = wordedFetch((async () => { n++; return drop() }) as typeof fetch, ORIGIN, () => 0, noWait)
  const e4 = await f4('https://storage.example/up').then(() => null, (e: Error) => e)
  check('another site: once, its own words', n === 1 && !!e4 && e4.message === 'Failed to fetch')
  n = 0
  const f5 = wordedFetch((async () => { n++; const e = new Error('The user aborted a request.'); e.name = 'AbortError'; throw e }) as typeof fetch, ORIGIN, () => 0, noWait)
  const e5 = await f5('/api/x').then(() => null, (e: Error) => e)
  check('a request stopped on purpose is not sent again', n === 1 && !!e5 && e5.name === 'AbortError')
  n = 0
  const f6 = wordedFetch((async () => { n++; throw new Error('Something else') }) as typeof fetch, ORIGIN, () => 0, noWait)
  const e6 = await f6('/api/x').then(() => null, (e: Error) => e)
  check('any other error passes through', n === 1 && !!e6 && e6.message === 'Something else')

  // IN PLACE BEFORE ANY SCREEN ASKS
  const S = readFileSync('components/layout/DashboardShellV2.tsx', 'utf8')
  check('the app shell puts it in place when it loads', /\ninstallWordedFetch\(\)\n/.test(S))
  check('tries counted by Today\u2019s Hunt keep the short words', /ownWords\(e instanceof Error \? e\.message/.test(readFileSync('lib/upstream-words.ts', 'utf8')))

  if (failures.length) { console.error(`FAIL (${failures.length})`); for (const f of failures) console.error('  \u2717 ' + f); process.exit(1) }
  console.log('ALL PASS')
}
main()
