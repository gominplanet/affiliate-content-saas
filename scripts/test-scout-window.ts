// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE SCOUT BUTTON IN MVP'S TOP BAR (Seb, 2026-12-19: "how do we load scout
// window if its gone.. we should have a launch scout button manually on MVP
// no?"). Held on the traps: SCOUT still opens its window by itself for its
// next job, the button brings it up at the member's press only, an older
// SCOUT and a SCOUT that did not answer each say so, and the release is
// recorded in the same version everywhere with no new permission.
import { readFileSync } from 'node:fs'
import { scoutAtLeast } from '../lib/scout-version'
import { scoutWindowWords } from '../lib/scout-window'
import { SCOUT_LATEST_VERSION, SCOUT_WINDOW_MIN_VERSION, SCOUT_PERMISSIONS } from '../lib/scout-version'
import { SCOUT_RELEASES } from '../lib/scout-news'

const fails: string[] = []
const check = (name: string, ok: boolean | undefined) => { if (!ok) fails.push(name) }
const read = (f: string) => readFileSync(f, 'utf8')
const dash = /[\u2013\u2014]| - /

// ── The words: what happened, never what was asked ──
const none = scoutWindowWords({ state: 'none' })
const old = scoutWindowWords({ state: 'old', version: '1.74.0' })
const again = scoutWindowWords({ state: 'shown', version: '1.74.1', reopened: true, working: 0 })
const front = scoutWindowWords({ state: 'shown', version: '1.74.1', reopened: false, working: 2 })
const one = scoutWindowWords({ state: 'shown', version: '1.74.1', reopened: false, working: 1 })
const refused = scoutWindowWords({ state: 'failed', version: '1.74.1', error: 'No window' })
check('no answer is red and says SCOUT cannot work for MVP right now', none.tone === 'bad' && /did not answer/.test(none.text) && /Reload this page/.test(none.text))
check('an older SCOUT is on, its window still opens by itself, and the button needs 1.74.1', old.tone === 'warn' && old.title === 'SCOUT 1.74.0 is on' && /opens by itself the next time it has work/.test(old.text) && old.text.includes(`SCOUT ${SCOUT_WINDOW_MIN_VERSION}`))
check('a window that had to be opened again says so, apart from one already open', again.tone === 'good' && /was closed, so SCOUT opened it again/.test(again.text) && /Nothing is working in it right now/.test(again.text) && /was already open/.test(front.text) && !/was closed/.test(front.text))
check('it counts the tabs working in the window', /2 tabs are working in it/.test(front.text) && /1 tab is working in it/.test(one.text))
check('a refusal says what SCOUT said, and never looks like a window that came up', refused.tone === 'warn' && /could not bring up its window/.test(refused.text) && /No window/.test(refused.text) && refused.title !== again.title)
check('no dashes in any of it', [none, old, again, front, one, refused].every((w) => !dash.test(w.title) && !dash.test(w.text)))

// ── MVP asks, SCOUT answers ──
const X = read('lib/extension-frame.ts')
check('MVP asks only a SCOUT that can, and reads its answer', /export async function showScoutWindow\(\): Promise<ScoutWindowResult>/.test(X) && /if \(!scoutAtLeast\(status\.version, SCOUT_WINDOW_MIN_VERSION\)\) return \{ state: 'old'/.test(X) && /\{ type: 'MVP_SCOUT_WINDOW' \}/.test(X))
const B = read('extension/background.js')
const h = B.slice(B.indexOf("if (msg.type === 'MVP_SCOUT_WINDOW')"), B.indexOf("if (msg.type === 'MVP_SCOUT_WINDOW')") + 1500)
check('SCOUT brings up its own window, opened again through the same path its jobs use', h.length > 100 && /await scoutWorkWindowId\(\)/.test(h) && /chrome\.windows\.update\(id, \{ state: 'normal', focused: true \}\)/.test(h) && /scoutWorkTouch\(\)/.test(h) && /reopened: !had, working/.test(h) && /return true \/\/ async/.test(h))
check('SCOUT\u2019s own jobs still never bring the window up', /chrome\.windows\.create\(\{ url: chrome\.runtime\.getURL\('scout-working\.html'\), focused: false, state: 'minimized' \}\)/.test(B) && !/focused: true|state: 'normal'/.test(B.slice(B.indexOf('async function scoutWorkWindowId'), B.indexOf('async function scoutWorkIdleCheck'))))
check('the window\u2019s page says SCOUT opens it again and the top bar button brings it up', /opens it again for its next job/.test(read('extension/scout-working.html')) && /SCOUT button in MVP&rsquo;s top bar/.test(read('extension/scout-working.html')))

// ── The button ──
const T = read('components/layout/ScoutTopbarButton.tsx')
check('an installed SCOUT gets the button; none gets Get SCOUT; the old copy keeps its move link', /if \(status\.kind === 'none'\) return move/.test(T) && /onClick=\{\(\) => void bringUp\(\)\}/.test(T) && /\{move\}/.test(T))
check('the answer is said in place, closes on Escape or a click away, and a missing SCOUT gets a link naming the store', /role="status"/.test(T) && /e\.key === 'Escape'/.test(T) && /Get SCOUT on the Chrome Web Store/.test(T))
check('it sits in the top bar', /<ScoutTopbarButton \/>/.test(read('components/layout/DashboardShellV2.tsx')))

// ── The release ──
const MF = JSON.parse(read('extension/manifest.json')) as { version: string; permissions: string[] }
check('SCOUT 1.74.1 or later: manifest, the app, the news and the store notes agree', scoutAtLeast(MF.version, '1.74.1') && SCOUT_LATEST_VERSION === MF.version && SCOUT_WINDOW_MIN_VERSION === '1.74.1' && SCOUT_RELEASES[0].version === MF.version && SCOUT_RELEASES.some((r) => r.version === '1.74.1') && /(Latest release|Previous): \*\*1\.74\.1\*\*/.test(read('extension/CHROME-WEB-STORE.md')))
check('no new permission', JSON.stringify([...MF.permissions].sort()) === JSON.stringify([...SCOUT_PERMISSIONS].sort()))
check('the news line is short and plain', SCOUT_RELEASES[0].notes.every((n) => n.text.length <= 110 && !dash.test(n.text)))

if (fails.length) {
  console.error(`\u2717 ${fails.length} SCOUT window check(s) failed:`)
  for (const f of fails) console.error('  ' + f)
  process.exit(1)
}
console.log('\u2713 SCOUT window: the top bar button brings up SCOUT\u2019s window, opened again if it was closed, and says what happened')
