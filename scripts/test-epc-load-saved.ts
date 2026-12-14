/**
 * EPC "Load all from Amazon" (Seb, 2026-12-14: "when I try to load all the
 * Amazon's EPC opportunities, it's not loading ... Nothing is coming in").
 *
 * His check line read "captured: OFFER_AVAILABLE ... loaded: 872" against a
 * library of 119,532. Three things were wrong, and each has a check here:
 *
 *  1. SCOUT asked Amazon for the accepted campaigns only when the New
 *     Opportunities list was EMPTY. A few hundred new offers meant it read
 *     those and never asked for the rest. The real loader code from
 *     extension/background.js is run below against a fake Amazon.
 *  2. The page said "Loaded 872" from rows READ, and a save that failed was
 *     swallowed, so failure looked exactly like success.
 *  3. The ingest counted "new" against a whole-library read that stops at
 *     1,000 rows, so on a big library almost every row counted as new.
 *
 * Run: npx tsx scripts/test-epc-load-saved.ts
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import vm from 'vm'
import { epcLoadToast, epcLoadingLabel, epcSaveCheck, type EpcLoadEnd } from '../lib/epc-load-words'
import { epcSaveCounts } from '../lib/extension-frame'
import { SCOUT_LATEST_VERSION } from '../lib/scout-version'

let failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`  ✓ ${name}`)
  else { failed++; console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail).slice(0, 600)}` : ''}`) }
}
const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')

const BG = read('extension/background.js')
function fnSource(header: string): string {
  const start = BG.indexOf(header)
  if (start < 0) throw new Error(`not found: ${header}`)
  const end = BG.indexOf('\n}\n', start)
  return BG.slice(start, end + 2)
}
const LOADER = fnSource('async function loadEpcViaApi() {')
const SNAPSHOT = fnSource('function _epcSnapshot() {')
const MAP = fnSource('function mapEpcApiItem(raw) {')
const PUSH = fnSource('async function pushEpcToMvp(products) {')

// ── A fake Amazon: one list feed per status ────────────────────────────────
type Feeds = Record<string, string[]> // status label ('all' = no filter) → ASINs
interface Scenario {
  captured: string // the status the page's own query carried
  feeds: Feeds
  /** Amazon ignores filterOptions.statuses: every ask gets this feed. */
  ignoresStatus?: string
  /** These statuses answer 403. */
  refuse?: string[]
  /** How MVP answers a save. */
  save?: (rows: { asin: string }[]) => { ok: boolean; saved?: number; added?: number; error?: string }
}
const asin = (n: number) => `B0${String(n).padStart(8, '0')}`
const item = (a: string) => ({ asin: a, asinBrand: 'Brand', displayTitle: `Thing ${a}`, expectedRevenuePerClick: 0.2 })

async function runLoader(sc: Scenario) {
  const asked: string[] = []
  const saves: number[] = []
  const statusOf = (a: { body: string; filterPatch?: { statuses?: string[] | null } | null }) => {
    if (a.filterPatch && 'statuses' in a.filterPatch) return a.filterPatch.statuses ? a.filterPatch.statuses.join('+') : 'all'
    try { const st = JSON.parse(a.body).filterOptions.statuses; return st ? st.join('+') : 'all' } catch { return 'all' }
  }
  const feedFor = (st: string) => {
    if (sc.refuse?.includes(st)) return { status: 403, rows: [] as string[] }
    const key = sc.ignoresStatus ?? st
    return { status: 200, rows: sc.feeds[key] ?? [] }
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ctx: any = {
    console, setTimeout, clearTimeout, AbortController,
    CC_BASE: 'https://affiliate-program.amazon.com/p/connect/requests', _ccCreatorId: null, _ccNetRing: [],
    ccSponsoredUrl: () => 'https://affiliate-program.amazon.com/p/connect/requests?status=opportunity&type=spcc',
    startKeepAlive: () => 1, stopKeepAlive: () => {},
    waitForTabLoad: async () => {}, _sleep: async () => {},
    latestSpccSearch: () => ({ ts: Date.now() }),
    allSpccSearches: () => [{ url: 'https://affiliate-program.amazon.com/connect/api/spcc/search', headers: {}, body: JSON.stringify({ filterOptions: { statuses: [sc.captured] }, pageSize: 500 }), label: sc.captured }],
    clickSpccTabInPage: function clickSpccTabInPage() {},
    epcFetchPageInPage: function epcFetchPageInPage() {},
    epcFetchBurstInPage: function epcFetchBurstInPage() {},
    pushEpcToMvp: async (rows: { asin: string }[]) => {
      saves.push(rows.length)
      return sc.save ? sc.save(rows) : { reached: true, ok: true, saved: rows.length, added: Math.floor(rows.length / 2) }
    },
    chrome: {
      tabs: { create: async () => ({ id: 7 }), update: async () => {}, remove: async () => {} },
      scripting: {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        executeScript: async ({ func, args }: { func: { name: string }; args: any[] }) => {
          if (func.name === 'clickSpccTabInPage') return [{ result: null }]
          const a = args[0]
          const st = statusOf(a)
          const f = feedFor(st)
          if (func.name === 'epcFetchPageInPage') {
            asked.push(st)
            return [{ result: { status: f.status, total: f.rows.length, items: f.rows.slice(0, 2).map(item), nextToken: f.rows.length > 2 ? 't2' : null } }]
          }
          // A burst brings up to 250 rows; the cursor is the offset.
          const from = Number(a.nextToken) || 0
          const to = from + 250
          return [{ result: { status: f.status, items: f.rows.slice(from, to).map(item), nextToken: to < f.rows.length ? String(to) : null, pages: 1 } }]
        },
      },
    },
  }
  vm.createContext(ctx)
  vm.runInContext(`let _epcJob = null\n${SNAPSHOT}\n${MAP}\n${LOADER}\nglobalThis.__run = loadEpcViaApi; globalThis.__snap = _epcSnapshot;`, ctx)
  await ctx.__run()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { snap: ctx.__snap() as any, asked, saves }
}

const OFFERS = [1, 2, 3].map(asin)
const ACCEPTED = [3, 4, 5, 6, 7].map(asin) // 3 is in both: read once

async function main() {
  console.log('\nSCOUT asks for the accepted campaigns too')
  {
    const { snap, asked } = await runLoader({ captured: 'OFFER_AVAILABLE', feeds: { OFFER_AVAILABLE: OFFERS, OPTED_IN: ACCEPTED } })
    check('Seb’s case: New Opportunities has rows, and SCOUT still asks for the accepted campaigns', asked.includes('OPTED_IN') && snap.diag.acceptedAsk === 'found:OPTED_IN', { asked, ask: snap.diag.acceptedAsk })
    check('both feeds are read, each row once (7 different products from 3 + 5)', snap.loaded === 7 && snap.diag.parts.length === 2, { loaded: snap.loaded, parts: snap.diag.parts })
    check('the New Opportunities feed is read as captured, the accepted one with its status', snap.diag.parts[0].q === 'OFFER_AVAILABLE' && /OPTED_IN/.test(snap.diag.parts[1].q), snap.diag.parts)
    check('the check asks a made up status first, so an ignored filter cannot pass as accepted', asked.includes('MVP_CONTROL_NOT_A_REAL_STATUS'), asked)
    check('the load ends with no error, and MVP saved all 7', snap.done && !snap.error && snap.savedTotal === 7 && snap.saveFailed === 0, snap)
  }
  {
    const { snap, asked } = await runLoader({ captured: 'OFFER_AVAILABLE', feeds: { OFFER_AVAILABLE: OFFERS, ACCEPTED: ACCEPTED } })
    check('the next status is tried when the first has nothing (ACCEPTED here)', snap.diag.acceptedAsk === 'found:ACCEPTED' && snap.loaded === 7 && asked.indexOf('OPTED_IN') < asked.indexOf('ACCEPTED'), { ask: snap.diag.acceptedAsk, asked })
  }
  {
    const { snap } = await runLoader({ captured: 'OFFER_AVAILABLE', feeds: { OFFER_AVAILABLE: OFFERS } })
    check('no accepted campaigns anywhere: the new offers still load, and the line says none had rows', snap.loaded === 3 && !snap.error && snap.diag.acceptedAsk === 'none-had-rows', { loaded: snap.loaded, ask: snap.diag.acceptedAsk, err: snap.error })
  }
  {
    const { snap, asked } = await runLoader({ captured: 'OFFER_AVAILABLE', feeds: { OFFER_AVAILABLE: OFFERS }, ignoresStatus: 'OFFER_AVAILABLE' })
    check('Amazon ignoring the status filter: the same feed is not read twice', snap.diag.acceptedAsk === 'status-ignored' && snap.diag.parts.length === 1 && !asked.includes('OPTED_IN'), { ask: snap.diag.acceptedAsk, parts: snap.diag.parts })
  }
  {
    const { snap } = await runLoader({ captured: 'OFFER_AVAILABLE', feeds: { OFFER_AVAILABLE: OFFERS }, refuse: ['OPTED_IN'] })
    check('a refused extra ask does not stop the feed that works', !snap.error && snap.loaded === 3 && snap.diag.acceptedAsk === 'refused:403', { err: snap.error, loaded: snap.loaded, ask: snap.diag.acceptedAsk })
  }
  {
    const { snap } = await runLoader({ captured: 'OFFER_AVAILABLE', feeds: { OFFER_AVAILABLE: [], OPTED_IN: ACCEPTED } })
    check('the old case still works: New Opportunities empty, the accepted feed loads alone', snap.loaded === 5 && snap.diag.parts.length === 1 && snap.diag.acceptedAsk === 'found:OPTED_IN', { loaded: snap.loaded, parts: snap.diag.parts })
  }
  {
    const { snap, asked } = await runLoader({ captured: 'OPTED_IN', feeds: { OPTED_IN: ACCEPTED, OFFER_AVAILABLE: OFFERS } })
    check('a captured accepted feed is enough: no extra asks', snap.loaded === 5 && !asked.includes('MVP_CONTROL_NOT_A_REAL_STATUS') && asked.length === 1, asked)
  }

  console.log('\nWhat saved, apart from what was read')
  {
    const { snap } = await runLoader({ captured: 'OFFER_AVAILABLE', feeds: { OFFER_AVAILABLE: OFFERS, OPTED_IN: ACCEPTED }, save: () => ({ ok: false, error: 'Could not save the scan: relation does not exist' }) })
    check('a failed save is counted and kept, not swallowed', snap.loaded === 7 && snap.savedTotal === 0 && snap.saveFailed === 7 && /Could not save/.test(snap.saveError), snap)
    const t = epcLoadToast({ ok: !snap.error, loaded: snap.loaded, addedTotal: snap.addedTotal, ...epcSaveCounts(snap) })
    check('and the page calls it a failure, with MVP’s reason', t.tone === 'error' && /none of it saved: Could not save/.test(t.text) && /did not change/.test(t.text), t)
  }
  {
    const many = Array.from({ length: 650 }, (_, i) => asin(1000 + i))
    let n = 0
    const { snap, saves } = await runLoader({ captured: 'OFFER_AVAILABLE', feeds: { OFFER_AVAILABLE: many }, save: (rows) => (n++ === 0 ? { ok: true, saved: rows.length, added: 40 } : { ok: false, error: 'HTTP 500' }) })
    check('batches of 300 or more are saved as they come', saves.length >= 2 && saves[0] >= 300, saves)
    check('a part saved, a part failed: both numbers, nothing lost', snap.savedTotal === saves[0] && snap.saveFailed === 650 - saves[0] && snap.addedTotal === 40 && snap.saveError === 'HTTP 500', snap)
    const t = epcLoadToast({ ok: true, loaded: snap.loaded, addedTotal: snap.addedTotal, ...epcSaveCounts(snap) })
    check('the page warns: read, saved, new and not saved, each said', t.tone === 'warning' && /Read 650 from Amazon/.test(t.text) && /saved 650|saved \d+/.test(t.text) && /40 new/.test(t.text) && /did not save: HTTP 500/.test(t.text), t)
  }

  console.log('\nThe words on the page')
  const base: EpcLoadEnd = { ok: true, loaded: 872, savedTotal: 872, addedTotal: 12, saveFailed: 0, saveError: null }
  const ok = epcLoadToast(base)
  check('success says read, saved and how many are new', ok.tone === 'success' && ok.text === 'Read 872 from Amazon and saved 872 (12 new to your library).', ok)
  const none = epcLoadToast({ ...base, addedTotal: 0 })
  check('nothing new is said as that, not as a failure', none.tone === 'success' && /none of them new to your library/.test(none.text), none)
  const old = epcLoadToast({ ...base, savedTotal: null })
  check('an older SCOUT that cannot say what saved is not called a success', old.tone === 'info' && /does not report what MVP saved/.test(old.text) && /update SCOUT/.test(old.text), old)
  const stop = epcLoadToast({ ...base, canceled: true, loaded: 400, savedTotal: 400, addedTotal: 3 })
  check('Stop says what was read and saved, not "they’re saved" on faith', stop.tone === 'info' && /^Stopped\. Read 400 from Amazon and saved 400 \(3 new/.test(stop.text), stop)
  const thr = epcLoadToast({ ...base, ok: false, error: 'throttled', loaded: 5000, savedTotal: 4800, addedTotal: 100, saveFailed: 200, saveError: 'HTTP 504' })
  check('a stop for throttling still says what saved and what did not', thr.tone === 'error' && /slowed the load down after 5,000/.test(thr.text) && /saved 4,800/.test(thr.text) && /200 did not save: HTTP 504/.test(thr.text), thr)
  const noInst = epcLoadToast({ ...base, ok: false, error: 'not-installed', loaded: 0, savedTotal: null })
  check('no SCOUT is said plainly', noInst.tone === 'error' && noInst.text === 'SCOUT isn’t installed.', noInst)
  const empty = epcLoadToast({ ...base, ok: false, error: 'no-rows-any-status', loaded: 0, savedTotal: 0 })
  check('no campaigns in any status keeps its own message', /in any status/.test(empty.text), empty)
  check('the running label: read and saved once SCOUT reports saves', epcLoadingLabel({ loaded: 1200, savedTotal: 900, saveFailed: 0 }) === 'Read 1,200, saved 900…' && epcLoadingLabel({ loaded: 1200, savedTotal: 900, saveFailed: 300 }) === 'Read 1,200, saved 900, 300 not saved…')
  check('the running label with an older SCOUT keeps the count', epcLoadingLabel({ loaded: 50, savedTotal: null }) === 'Loading… 50' && epcLoadingLabel(null) === 'Loading… 0')
  check('the check line names saved, new and not saved', epcSaveCheck({ ...base, saveFailed: 2, saveError: 'HTTP 500' }) === 'saved: 872 · new: 12 · not saved: 2 (HTTP 500)' && epcSaveCheck({ ...base, savedTotal: null }) === 'saved: not reported (old SCOUT)')
  check('save counts from a snapshot: missing means not known, never 0', JSON.stringify(epcSaveCounts({})) === JSON.stringify({ savedTotal: null, saveFailed: 0, saveError: null }) && epcSaveCounts({ savedTotal: 5, saveFailed: 1, saveError: ' x ' }).saveError === 'x')
  const words = [ok, none, old, stop, thr, noInst, empty].map((t) => t.text).join(' ')
  check('no dashes in the words', !/[–—]|\s-\s/.test(words), words)

  console.log('\nThe save to MVP')
  {
    const tried: string[] = []
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ctx: any = { console, setTimeout, clearTimeout, AbortController, JSON }
    ctx.fetch = async (url: string, o: { signal?: AbortSignal }) => {
      tried.push(url)
      check('each save carries a deadline', !!o.signal)
      if (url.startsWith('https://mvpaffiliate.io')) return { ok: false, status: 401, json: async () => ({ error: 'Unauthorized' }) }
      return { ok: true, status: 200, json: async () => ({ ok: true, saved: 2, added: 1 }) }
    }
    vm.createContext(ctx)
    vm.runInContext(`${PUSH}\nglobalThis.__push = pushEpcToMvp`, ctx)
    const r = await ctx.__push([{ asin: asin(1) }, { asin: asin(2) }])
    check('signed out on one address tries the other', r.ok && r.saved === 2 && tried.length === 2 && /www\./.test(tried[1]), { r, tried })
    ctx.fetch = async () => { const e = new Error('aborted'); e.name = 'AbortError'; throw e }
    const late = await ctx.__push([{ asin: asin(1) }])
    check('a save that never answers is said as that', !late.ok && late.error === 'MVP took too long to answer', late)
  }

  console.log('\nThe new count on a big library')
  const ING = read('app/api/epc/ingest/route.ts')
  check('the ingest looks up only this batch’s products, 200 at a time', /\.in\('asin', part\)/.test(ING) && /i \+= 200/.test(ING) && /existingAsins\(supabase, user\.id, rows\.map/.test(ING))
  check('and no longer reads the whole library (it stopped at 1,000 rows)', !/\.from\('epc_products'\)\.select\('asin'\)\.eq\('user_id', user\.id\)\s*\n/.test(ING) && !/select\('asin'\)\.eq\('user_id', user\.id\)$/m.test(ING))
  check('route.ts exports only its handler', !/export (async )?function (?!POST)/.test(ING) && !/export const (?!runtime|dynamic|maxDuration)/.test(ING))

  console.log('\nSCOUT release')
  const M = JSON.parse(read('extension/manifest.json'))
  check('SCOUT 1.72.0 or later, the app agrees', /^1\.(7[2-9]|[89]\d)\./.test(M.version) && M.version === SCOUT_LATEST_VERSION, M.version)
  check('the store notes say what 1.72.0 asks Amazon for', /\*\*1\.72\.0\*\*: Load all from Amazon/.test(read('extension/CHROME-WEB-STORE.md')))
  const PANEL = read('components/campaigns/EpcLibraryPanel.tsx')
  check('the page uses these words, not "Loaded N" from rows read', /epcLoadToast\(res\)/.test(PANEL) && /epcLoadingLabel\(apiCount\)/.test(PANEL) && !/Loaded \$\{res\.loaded/.test(PANEL) && !/they're saved/.test(PANEL))
  check('the check line shows the accepted ask and the saves', /accepted ask: \$\{res\.diag\.acceptedAsk\}/.test(PANEL) && /parts\.push\(epcSaveCheck\(res\)\)/.test(PANEL))

  if (failed) { console.log(`\n❌ epc-load-saved: ${failed} failed`); process.exit(1) }
  console.log('\n✅ epc-load-saved: SCOUT asks for the accepted campaigns too, the page says read, saved and new apart, and a failed save reads as one')
}

main().catch((e) => { console.error(e); process.exit(1) })
