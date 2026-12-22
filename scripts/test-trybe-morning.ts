// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE MORNING RUN (Seb, 2026-11-06: "even if it's once a day ... Scout could
// do it automatically, gather all the information we need from Tribe, from
// Meta, from all the brands"). Pinned: SCOUT's own morning code, run against
// a pretend Chrome on a fixed clock (once a day, today's hour or tomorrow's,
// a catch-up when Chrome starts late, the morning before's tab used again,
// never in front); the page starts itself only when SCOUT opened it, never
// asks or grabs the screen on a morning run, and still reads products and
// Meta when TRYBE is not ready; the switch says what SCOUT answered.
import { SCOUT_PERMISSIONS } from '../lib/scout-version'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { morningWords, autoRunWords } from '../lib/trybe-morning'

const fails: string[] = []
const check = (name: string, ok: boolean | undefined) => { if (!ok) fails.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')

// ── SCOUT'S MORNING CODE, IN A PRETEND CHROME ────────────────────────────────
const BG = read('extension/background.js')
const start = BG.indexOf('// ── TRYBE EVERY MORNING (1.56.0)')
const end = BG.indexOf('\n\n', BG.indexOf("chrome.tabs.onUpdated.addListener((tabId, info, tab) => {", start))
const block = BG.slice(start, end)
check('SCOUT has the morning run', start > 0 && end > start)

async function world(nowLocal: [number, number, number, number, number], stored: Record<string, unknown> = {}, openTabs: Array<{ id: number; url: string }> = []) {
  const NOW = new Date(...nowLocal).getTime()
  class FakeDate extends Date {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    constructor(...a: any[]) { if (a.length) super(...(a as [number])); else super(NOW) }
    static now() { return NOW }
  }
  const store: Record<string, unknown> = { mvpTrybeMorning: stored }
  const alarms: Array<{ name: string; when: number }> = []
  const created: Array<{ url: string; active: boolean }> = []
  const updated: Array<{ id: number; url: string; active: boolean }> = []
  const listeners: { alarm?: (a: { name: string }) => void; startup?: () => void } = {}
  const chrome = {
    storage: { local: { get: async (k: string) => ({ [k]: store[k] }), set: async (o: Record<string, unknown>) => { Object.assign(store, o) } } },
    alarms: {
      clear: async (n: string) => { for (let i = alarms.length - 1; i >= 0; i--) if (alarms[i].name === n) alarms.splice(i, 1) },
      create: (n: string, o: { when: number }) => { alarms.push({ name: n, when: o.when }) },
      onAlarm: { addListener: (f: (a: { name: string }) => void) => { listeners.alarm = f } },
    },
    tabs: {
      get: async (id: number) => { const t = openTabs.find((x) => x.id === id); if (!t) throw new Error('no tab'); return t },
      query: async () => openTabs,
      update: async (id: number, o: { url: string; active: boolean }) => { updated.push({ id, ...o }); return { id } },
      create: async (o: { url: string; active: boolean }) => { created.push(o); return { id: 77 } },
      onUpdated: { addListener: () => {} },
    },
    runtime: { onStartup: { addListener: (f: () => void) => { listeners.startup = f } }, onInstalled: { addListener: () => {} } },
  }
  const ctx = vm.createContext({ chrome, Date: FakeDate, console })
  vm.runInContext(`${block}\n;globalThis.__m = { trybeMorningArm, trybeMorningRun, trybeMorningSave, trybeMorningState }`, ctx)
  const m = (ctx as unknown as { __m: { trybeMorningArm: () => Promise<number | null>; trybeMorningRun: () => Promise<void> } }).__m
  return { m, store, alarms, created, updated, listeners, NOW }
}
const at = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo, d, h, mi).getTime()
const ON = { on: true, origin: 'https://mvpaffiliate.io', hour: 4, minute: 0 }

;(async () => {
  {
    // 2 AM: the run is later today.
    const w = await world([2026, 10, 7, 2, 0], { ...ON })
    const next = await w.m.trybeMorningArm()
    check('before the hour, the next run is today at the hour', next === at(2026, 10, 7, 4) && w.alarms.length === 1)
    await w.m.trybeMorningRun()
    check('a run before the hour opens nothing', w.created.length === 0 && w.updated.length === 0)
  }
  {
    // 4:00 alarm: opens MVP's TRYBE page behind, once, then tomorrow.
    const w = await world([2026, 10, 7, 4, 0], { ...ON })
    await w.m.trybeMorningRun()
    check('at the hour, MVP\'s TRYBE page opens behind the creator\'s tabs with daily=auto', w.created.length === 1 && w.created[0].url === 'https://mvpaffiliate.io/trybe?daily=auto' && w.created[0].active === false)
    check('then the next run is tomorrow', w.alarms.length === 1 && w.alarms[0].when === at(2026, 10, 8, 4))
    await w.m.trybeMorningRun()
    check('once a day: a second wake the same day opens nothing more', w.created.length === 1)
  }
  {
    // Chrome started at 9:15 and the morning has not run: a catch-up, once.
    const w = await world([2026, 10, 7, 9, 15], { ...ON, lastDay: '2026-11-6' })
    w.listeners.startup?.()
    await new Promise((r) => setTimeout(r, 20))
    check('Chrome started after the hour: today\'s run happens then', w.created.length === 1)
  }
  {
    // The morning before's tab is used again, never a pile of tabs.
    const w = await world([2026, 10, 8, 4, 0], { ...ON, lastDay: '2026-11-7', tabId: 31 }, [{ id: 31, url: 'https://mvpaffiliate.io/trybe?tab=find' }])
    await w.m.trybeMorningRun()
    check('the tab from the morning before is used again, behind', w.created.length === 0 && w.updated.length === 1 && w.updated[0].id === 31 && w.updated[0].active === false && /daily=auto/.test(w.updated[0].url))
  }
  {
    const w = await world([2026, 10, 7, 4, 0], { ...ON, on: false })
    await w.m.trybeMorningRun()
    check('off: nothing opens and no alarm is set', w.created.length === 0 && w.alarms.length === 0 && (await w.m.trybeMorningArm()) === null)
  }

  // ── WHAT SCOUT ANSWERS MVP ─────────────────────────────────────────────────
  check('the switch is answered for MVP\'s own site only, with the hour kept to a real time', /if \(msg\.type === 'MVP_TRYBE_MORNING'\) \{/.test(BG) && /\/\^MVP_\(TRYBE\|HASHTAG\)_\/\.test\(msg\.type\) && !trybeCallerOk\(sender\)/.test(BG) && /h >= 0 && h <= 23 \? h : 4/.test(BG))
  const M = JSON.parse(read('extension/manifest.json'))
  check('SCOUT 1.56.0 or later, with no new permission', /^1\.(5[6-9]|[6-9]\d)\./.test(M.version) && read('lib/scout-version.ts').includes(`SCOUT_LATEST_VERSION = '${M.version}'`) && /SCOUT_TRYBE_MORNING_MIN_VERSION = '1\.56\.0'/.test(read('lib/scout-version.ts'))
    && JSON.stringify(M.permissions.slice().sort()) === JSON.stringify([...SCOUT_PERMISSIONS].sort()))

  // ── THE PAGE ───────────────────────────────────────────────────────────────
  const O = read('components/labs/TrybeOutreach.tsx')
  check('the page starts itself only when SCOUT opened it, once, for the team, and cleans its address', /\/\[\?&\]daily=auto\(&\|\$\)\/\.test\(window\.location\.search\)/.test(O)
    && /if \(!autoAsked \|\| autoDaily\.current \|\| !isAdmin \|\| preview \|\| !directory \|\| daily\?\.running\) return/.test(O) && /u\.searchParams\.delete\('daily'\)/.test(O) && /void dailyRefresh\(true\)/.test(O))
  check('a morning run never asks for Allow, never brings TRYBE to the front, never waits for a sign-in', /if \(auto\) return false/.test(O) && /if \(t === 'signed-out' && auto\) \{ setTrybeTab\(t\); return \{ ok: false/.test(O) && /trybeReady\(\(t\) => step\('trybe', 'running', t\), auto\)/.test(O))
  check('TRYBE not ready stops only the two TRYBE steps; products and Meta ads still run', /if \(!ready\.ok\) step\('trybe', 'failed', ready\.text\)/.test(O) && /step\('top100', 'skipped', 'Not read: TRYBE was not ready\.'\)/.test(O) && /step\('list', 'skipped', 'Not collected: TRYBE was not ready\.'\)/.test(O)
    && !/stopRest\(\['top100', 'list', 'products', 'meta'\], 'Not started: TRYBE was not ready\.'\)/.test(O))
  check('a run that started by itself is kept as one and said', /log: \{ at, auto, startedAt, steps/.test(O) && /auto: log\.auto === true/.test(read('app/api/labs/trybe/route.ts')) && /, by itself/.test(O))
  check('the switch sits on the Daily refresh card, for the team, with an hour to pick', /Run it by itself every morning at/.test(O) && /aria-label="Hour of the morning run"/.test(O) && /requestTrybeMorning\(\{ on, hour, minute \}\)/.test(O) && /needs SCOUT \{SCOUT_TRYBE_MORNING_MIN_VERSION\}/.test(O))

  // ── WHAT THE SWITCH SAYS ───────────────────────────────────────────────────
  const T = Date.UTC(2026, 10, 7, 9)
  check('no answer from SCOUT is said, never shown as off', /SCOUT did not answer/.test(morningWords(null)))
  check('on: the next run and what it needs', /^On\. Next run /.test(morningWords({ on: true, hour: 4, minute: 0, next: T, lastAt: null, lastResult: null })) && /a computer asleep at that hour runs it when it wakes/.test(morningWords({ on: true, hour: 4, minute: 0, next: T, lastAt: null, lastResult: null })))
  check('a morning that found MVP signed out says nothing ran', /signed out of MVP, so nothing ran/.test(morningWords({ on: true, hour: 4, minute: 0, next: T, lastAt: T, lastResult: 'signed-out' })))
  check('off says how to run it', /^Off\. Press Refresh everything yourself/.test(morningWords({ on: false, hour: 4, minute: 0, next: null, lastAt: null, lastResult: null })))
  check('no dashes in the words', [morningWords(null), morningWords({ on: true, hour: 4, minute: 0, next: T, lastAt: T, lastResult: 'could-not-open' })].every((w) => !/[–—]| - /.test(w)))

  // ── DID IT RUN? (Seb, 2026-11-07: "I watched it just go by and nothing
  // happened ... make sure that this feature actually runs") ──
  const T0 = Date.parse('2026-11-07T06:00:00Z')
  const fin = autoRunWords({ startedAt: new Date(T0).toISOString(), finishedAt: new Date(T0 + 21 * 60_000).toISOString(), steps: [{ state: 'done' }, { state: 'done' }, { state: 'skipped' }, { state: 'warn' }, { state: 'done' }] }, T0 - 30_000, T0 + 3600_000)
  check('a finished run by itself says when it started and finished, and how each step went', fin.tone === 'ok' && /^Last ran by itself: started /.test(fin.text) && /finished /.test(fin.text) && /3 done, 1 partly, 1 skipped\.$/.test(fin.text))
  const going = autoRunWords({ startedAt: new Date(T0).toISOString(), finishedAt: null }, T0, T0 + 20 * 60_000)
  check('a run still going says so, and why it is slow in a tab behind the others', going.tone === 'info' && /^Running by itself since /.test(going.text) && /Chrome slows a tab you are not looking at/.test(going.text))
  const lost = autoRunWords({ startedAt: new Date(T0).toISOString(), finishedAt: null }, T0, T0 + 5 * 3600_000)
  check('a run that never finished says so, never looks done', lost.tone === 'warn' && /did not finish/.test(lost.text))
  const notStarted = autoRunWords({ startedAt: new Date(T0 - 86_400_000).toISOString(), finishedAt: new Date(T0 - 86_000_000).toISOString(), steps: [] }, T0, T0 + 600_000)
  check('SCOUT opened the page but no run started there: said, never shown as yesterday\u2019s run', notStarted.tone === 'warn' && /but the run did not start in it/.test(notStarted.text))
  const none = autoRunWords(null, T0, T0 + 60_000)
  check('nothing recorded yet is said as that, never as a failure', none.tone === 'info' && /No run by itself is recorded yet/.test(none.text))
  // A RUN WITH A FAILED STEP (Seb's screenshot, 2026-12-22: "5 done, 3 failed" in green).
  const bad = autoRunWords({ startedAt: new Date(T0).toISOString(), finishedAt: new Date(T0 + 65 * 60_000).toISOString(), steps: [
    { state: 'done', label: 'TRYBE ready' }, { state: 'failed', label: 'Meta ads', text: 'Failed to fetch, asked 6 times over 120 seconds. Press Refresh everything to carry on from here.' },
    { state: 'warn', label: 'Every Top 100 video heard', text: '0 heard' }, { state: 'failed', label: 'Products on TRYBE' }] }, T0 - 30_000, T0 + 3 * 3600_000)
  check('a run with a failed step is amber, never green', bad.tone === 'warn')
  check('it names the failed steps with their words, and the partly ones', /2 failed\. Failed: Meta ads \(Failed to fetch, asked 6 times over 120 seconds\. Press Refresh everything to carry on from here\); Products on TRYBE\. Partly: Every Top 100 video heard\.$/.test(bad.text))
  const long = autoRunWords({ startedAt: new Date(T0).toISOString(), finishedAt: new Date(T0 + 60_000).toISOString(), steps: [{ state: 'failed', label: 'Meta ads', text: 'word '.repeat(80) }] }, T0 - 30_000, T0 + 3600_000)
  check('a long reason is cut short at a word', /Failed: Meta ads \((word ){20,}word\.\.\.\)\.$/.test(long.text) && long.text.length < 260)
  check('no dashes in what it says', [fin, going, lost, notStarted, none, bad].every(w => !/[\u2013\u2014]/.test(w.text)))
  const R2 = readFileSync('app/api/labs/trybe/route.ts', 'utf8')
  check('the server keeps the run by itself apart: its start, then its finish with the steps', /const AUTO_KEY = 'daily_refresh_auto'/.test(R2) && /if \(body\.autoStart === true\) \{/.test(R2) && /value: \{ startedAt, finishedAt: now, by: ownerId, steps \}/.test(R2) && /const auto = byKey\.get\(AUTO_KEY\)/.test(R2) && /return NextResponse\.json\(\{ ok: true, last: byKey\.get\(KEY\) \?\? null, lastAuto \}\)/.test(R2))
  const P2 = readFileSync('components/labs/TrybeOutreach.tsx', 'utf8')
  check('the page says the start the moment SCOUT\u2019s run begins', /void api\(\{ action: 'daily_refresh', autoStart: true \}\)[\s\S]{0,160}void dailyRefresh\(true\)/.test(P2))
  check('the result in the tab that ran it is marked by itself', /at, auto \}\)\n\s*const saved = await api\(\{ action: 'daily_refresh', log: \{ at, auto, startedAt,/.test(P2))
  check('a run by itself reads again what is over 3 hours old, not 12, so a morning after an evening press still refreshes', /const AUTO_FRESH_MS = 3 \* 3600_000/.test(P2) && /\(auto \? AUTO_FRESH_MS : DAILY_FRESH_MS\)/.test(P2))
  check('the card says whether it ran and what it does', /autoRunWords\(autoLast, morning\?\.lastResult === 'opened' \? morning\.lastAt : null\)/.test(P2) && /What it does: checks TRYBE is open and signed in/.test(P2))

  if (fails.length) {
    console.error(`❌ trybe-morning: ${fails.length} failure(s)\n`)
    for (const f of fails) console.error(`   • ${f}`)
    process.exit(1)
  }
  console.log('✅ trybe-morning: SCOUT runs the Daily refresh by itself once a day at the hour set, behind the tabs, and the page says how it went')
})()
