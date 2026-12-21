// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE DATA REACHES MVP ONLY THROUGH MEMBERS' SCOUT (owner's decision,
// 2026-12-07). MVP's server read TRYBE's public brand pages and product lists
// itself: overnight for every brand, on a brand page, for Make videos and for
// My top 100. Now SCOUT reads them from the member's own TRYBE tab and hands
// them to MVP, which keeps them exactly as it kept its own reads.
//
// This guards:
//   - no file outside extension/ asks jointrybe.com for anything from MVP's side;
//   - SCOUT allows exactly the two public GETs, and the release is whole;
//   - what SCOUT hands over is kept as MVP's own reads were (same parsers,
//     same keys), and a read that failed, or an older SCOUT, is said.

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  slimPublicProducts, slimPublicBrand, readTrybePublic, readPublicItem, pubOf, keepTrybePublic, readCatalogsThroughScout, catalogRunWords, publicWhyWords,
  publicBrandPath, publicProductsPath, PUBLIC_BATCH_MAX, type PublicRead,
} from '../lib/trybe-public'
import { catalogSamples } from '../lib/trybe-top100'
import { dossierProducts } from '../lib/trybe-dossier'
import { readTrybeCatalog } from '../lib/trybe-brand-page'
import { SCOUT_LATEST_VERSION, SCOUT_TRYBE_PUBLIC_MIN_VERSION, scoutAtLeast } from '../lib/scout-version'
import { SCOUT_RELEASES } from '../lib/scout-news'
import { FREE_ACTIONS } from '../lib/trybe-free'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 500)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[–—]| - /

// ── 1. nothing outside extension/ asks TRYBE ──────────────────────────────
const CODE = /\.(ts|tsx|js|mjs|cjs)$/
const SKIP = new Set(['node_modules', '.next', '.git', 'extension', 'public', 'research', 'docs'])
const files: string[] = []
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue
    const p = join(dir, name)
    const st = statSync(p)
    if (st.isDirectory()) walk(p)
    else if (CODE.test(name)) files.push(p)
  }
}
for (const d of ['app', 'lib', 'components', 'services', 'ingest-service', 'wp-plugin', 'wordpress-theme']) if (existsSync(d)) walk(d)
for (const f of ['middleware.ts', 'next.config.js', 'next.config.mjs', 'next.config.ts']) if (existsSync(f)) files.push(f)
const asking: string[] = []
for (const f of files) {
  const lines = read(f).split('\n')
  lines.forEach((line, i) => {
    if (!/jointrybe/i.test(line)) return
    // A comment that says where TRYBE's page reads from is not a read.
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return
    // TRYBE's own backend, named with its host: only SCOUT asks it, from the member's TRYBE tab.
    if (/jointrybe\.com\/(backend|api)\b|api\.jointrybe/i.test(line)) asking.push(`${f}:${i + 1}`)
    // A fetch, an axios or got call, or a request built on a TRYBE address.
    if (/\b(fetch|axios|got|request)\s*\(|https?\.get\(|new Request\(/.test(line)) asking.push(`${f}:${i + 1}`)
  })
}
check(`no file outside extension/ fetches jointrybe.com (${files.length} files read)`, asking.length === 0 && files.length > 500, asking)
check('the server reads named in the review are gone', !/jointrybe/.test(read('lib/trybe-catalog-refresh.ts')) && !/fetch\(/.test(read('lib/trybe-catalog-refresh.ts')) && !/jointrybe\.com\/backend/.test(read('app/api/labs/trybe/route.ts')))
const crons = (JSON.parse(read('vercel.json')).crons || []) as Array<{ path: string }>
check('the overnight TRYBE products job is gone, route and schedule', !crons.some((c) => /trybe-products/.test(c.path)) && !existsSync('app/api/cron/trybe-products/route.ts'))

// ── 2. SCOUT allows exactly the two public GETs, and the release is whole ──
const BG = read('extension/background.js'), MF = JSON.parse(read('extension/manifest.json'))
const rule = "{ method: 'GET', re: /^\\/backend\\/api\\/public\\/brand\\/[A-Za-z0-9-]{6,80}(\\/products)?$/ },"
// 1.75.0 adds the one other public address: a creator's public profile by
// username (lib/trybe-me), which Find me asks only for the member's own.
const profileRule = "{ method: 'GET', re: /^\\/backend\\/api\\/public\\/creators\\/[A-Za-z0-9][A-Za-z0-9._-]{1,39}\\/profile$/ },"
check('SCOUT allows GET on a brand’s public page and its products, and a creator’s public profile, and nothing else there', BG.includes(rule) && BG.includes(profileRule) && (BG.match(/backend\\\/api\\\/public/g) || []).length === 2)
{
  const re = /^\/backend\/api\/public\/brand\/[A-Za-z0-9-]{6,80}(\/products)?$/
  check('the rule takes the two paths MVP asks for, and no other', re.test(publicBrandPath('38b1d30a-67e7-454c-9ccb-c5b4e3c9b9db')) && re.test(publicProductsPath('38b1d30a-67e7-454c-9ccb-c5b4e3c9b9db'))
    && !re.test('/backend/api/public/brand/38b1d30a/products/1') && !re.test('/backend/api/public/brand/38b1d30a/products?x=1') && !re.test('/backend/api/public/creators/38b1d30a'))
}
check('SCOUT 1.66.0 shipped this (later releases keep it): manifest, MVP, the minimum and the news', SCOUT_TRYBE_PUBLIC_MIN_VERSION === '1.66.0' && scoutAtLeast(MF.version, SCOUT_TRYBE_PUBLIC_MIN_VERSION) && scoutAtLeast(SCOUT_LATEST_VERSION, '1.66.0') && MF.version === SCOUT_LATEST_VERSION
  && !!SCOUT_RELEASES.find((x) => x.version === '1.66.0')?.notes.every((n) => n.text.length <= 110 && !DASH.test(n.text))
  && /\*\*1\.66\.0\*\*/.test(read('extension/CHROME-WEB-STORE.md')) && /Previous: \*\*1\.65\.0\*\*/.test(read('extension/CHROME-WEB-STORE.md')))

// ── 3. what SCOUT hands over is kept exactly as MVP's own reads were ──────
const RAW = { success: true, data: [
  { id: 'p1', title: 'Heated Vest', isActive: true, allowSamples: true, isFeatured: true, imageUrl: 'https://cdn.x/1.png', description: 'long words '.repeat(400), metadata: { variants: { edges: [{ node: { price: '49.99', sku: 'A' } }, { node: { price: '59.99' } }] }, priceRangeV2: { minVariantPrice: { amount: '49.99', currencyCode: 'USD' } }, featuredImage: { url: 'https://cdn.x/f.png' }, seo: { a: 1 } } },
  { id: 'p2', title: 'Gloves', isActive: true, allowSamples: false, imageUrl: 'not-https', metadata: {} },
  { id: 'p3', title: 'Old', isActive: false, allowSamples: true },
  { id: 'p4', name: 'Heated Vest', isActive: true, allowSamples: true },
] }
const slim = slimPublicProducts(RAW)
check('a slimmed list reads exactly as TRYBE’s own answer, in every reader', JSON.stringify(catalogSamples(slim)) === JSON.stringify(catalogSamples(RAW)) && JSON.stringify(dossierProducts(slim)) === JSON.stringify(dossierProducts(RAW)) && JSON.stringify(readTrybeCatalog(slim)) === JSON.stringify(readTrybeCatalog(RAW)))
check('and is much smaller than what TRYBE sent', JSON.stringify(slim).length < JSON.stringify(RAW).length / 3)
check('the other shapes TRYBE may answer in are kept as they came', JSON.stringify(catalogSamples(slimPublicProducts({ data: { products: RAW.data } }))) === JSON.stringify(catalogSamples({ data: { products: RAW.data } })) && JSON.stringify(readTrybeCatalog(slimPublicProducts(RAW.data))) === JSON.stringify(readTrybeCatalog(RAW.data)) && slimPublicProducts({ data: 'x' }) === null)

const ok = (json: unknown) => ({ ok: true, status: 200, json })
;(async () => {
  const ID = '38b1d30a-67e7-454c-9ccb-c5b4e3c9b9db'
  const calls: string[] = []
  const r1 = await readTrybePublic(async (_m, p) => { calls.push(p); return p.endsWith('/products') ? ok(RAW) : ok({ data: { logoUrl: 'https://cdn.x/logo.png', description: 'We make warm things.', secret: 'x' } }) }, ID, { brand: true })
  check('SCOUT reads the brand’s page and its products, GET only', r1.why === 'ok' && calls.length === 2 && calls.includes(publicBrandPath(ID)) && calls.includes(publicProductsPath(ID)) && !!r1.read)
  const old = await readTrybePublic(async () => ({ ok: false, error: 'not-allowed' }), ID)
  check('an older SCOUT is said as "refresh with the newest SCOUT", never as none', old.why === 'update-scout' && old.read === null && /refresh with the newest SCOUT/.test(publicWhyWords(old)))
  const nf = await readTrybePublic(async () => ({ ok: false, status: 404 }), ID)
  check('TRYBE’s 404 is TRYBE’s answer: no public list', nf.why === 'not-found' && nf.read?.status === 404 && nf.read.products === null)
  const fail = await readTrybePublic(async () => ({ ok: false, error: 'timeout' }), ID)
  check('a read that failed is said, with why, and nothing is handed over', fail.why === 'failed' && fail.read === null && /could not read/.test(publicWhyWords(fail)) && /timeout/.test(publicWhyWords(fail)))
  check('an id MVP does not take is never asked for', (await readTrybePublic(async () => { throw new Error('asked') }, '../x')).why === 'failed')

  // MVP's server keeps it under the same keys, with the same values, its own reads had.
  const ups: Array<{ key: string; value: unknown }> = []
  const db = { from: () => ({ upsert: async (rows: Array<{ key: string; value: unknown }>) => { ups.push(...rows); return { error: null } } }) }
  const item = readPublicItem(r1.read)!
  const k = await keepTrybePublic(db, [item], '2026-12-07T12:00:00Z', { pub: true, catalog: true })
  const byKey = new Map(ups.map((u) => [u.key, u.value]))
  check('kept: the samples count, the brand page part and TRYBE’s catalog, as MVP’s own reads kept them', !k.error && k.kept === 1
    && JSON.stringify(byKey.get(`samples:${ID}`)) === JSON.stringify(catalogSamples(RAW))
    && JSON.stringify((byKey.get(`dossier_pub:${ID}`) as { products: unknown }).products) === JSON.stringify(dossierProducts(RAW))
    && (byKey.get(`dossier_pub:${ID}`) as { logo: string }).logo === 'https://cdn.x/logo.png'
    && JSON.stringify((byKey.get(`products2:${ID}`) as { products: unknown; source: string }).products) === JSON.stringify(readTrybeCatalog(RAW))
    && (byKey.get(`products2:${ID}`) as { source: string }).source === 'trybe', [...byKey.keys()])
  check('only what the brand page shows of TRYBE’s brand answer is handed over', JSON.stringify(slimPublicBrand({ data: { logoUrl: 'https://a', description: 'd', secret: 'x' } })) === JSON.stringify({ data: { logoUrl: 'https://a', description: 'd', fields: ['logoUrl', 'description', 'secret'] } }))
  ups.length = 0
  await keepTrybePublic(db, [readPublicItem(nf.read)!], '2026-12-07T12:00:00Z', { pub: true, catalog: true })
  check('no public list: none kept for the samples (as the overnight job did), and no brand page part kept for a day', ups.length === 1 && ups[0].key === `samples:${ID}` && JSON.stringify(ups[0].value) === '{"open":0,"total":0}' && pubOf(readPublicItem(nf.read)!).error === 'TRYBE has no public product list for this brand.')
  check('what MVP takes from a page is checked: a brand id, and a list or TRYBE’s 404', readPublicItem({ brandId: 'x', products: RAW }) === null && readPublicItem({ brandId: ID, products: 'nope' }) === null && readPublicItem({ brandId: ID, products: null, status: 500 }) === null)
  const failDb = { from: () => ({ upsert: async () => ({ error: { message: 'disk full' } }) }) }
  check('what could not be kept is said', (await keepTrybePublic(failDb, [item], 'x')).error === 'disk full')

  // Many brands, gently: two at a time, batches to MVP, an older SCOUT or TRYBE slowing down stops it.
  const ids = Array.from({ length: 45 }, (_, i) => `brand-${String(i).padStart(4, '0')}`)
  const batches: number[] = []
  let inFlight = 0, most = 0
  const run = await readCatalogsThroughScout(ids, {
    ask: async () => { inFlight++; most = Math.max(most, inFlight); await new Promise((r) => setTimeout(r, 2)); inFlight--; return ok(RAW) },
    keep: async (items) => { batches.push(items.length); return { ok: true, kept: items.length } },
    gapMs: 0,
  })
  check('every list read and handed to MVP in batches of at most 20, two reads at a time', run.read === 45 && run.kept === 45 && batches.every((b) => b <= PUBLIC_BATCH_MAX) && batches.reduce((a, b) => a + b, 0) === 45 && most <= 2, { run, batches, most })
  const oldRun = await readCatalogsThroughScout(ids, { ask: async () => ({ ok: false, error: 'not-allowed' }), keep: async () => ({ ok: true }), gapMs: 0 })
  check('an older SCOUT stops the run at once and is said', oldRun.updateScout && oldRun.read === 0 && /refresh with the newest SCOUT/.test(catalogRunWords(oldRun, 45)))
  let n = 0
  const slow = await readCatalogsThroughScout(ids, { ask: async () => (++n > 5 ? { ok: false, status: 429 } : ok(RAW)), keep: async (items) => ({ ok: true, kept: items.length }), gapMs: 0 })
  check('TRYBE asking to slow down stops it, and what was read is still kept', slow.refused && slow.read >= 5 && slow.kept === slow.read && /asked to slow down/.test(catalogRunWords(slow, 45)))
  const lost = await readCatalogsThroughScout(ids.slice(0, 3), { ask: async () => ok(RAW), keep: async () => ({ ok: false, error: 'MVP answered 500' }), gapMs: 0 })
  check('lists MVP could not keep are said, never counted as kept', lost.kept === 0 && lost.keptError === 'MVP answered 500' && /could not keep/.test(catalogRunWords(lost, 3)))
  check('no dashes in anything said', ![publicWhyWords(old), publicWhyWords(fail), catalogRunWords(oldRun, 45), catalogRunWords(slow, 45), catalogRunWords(lost, 3)].some((x) => DASH.test(x)))

  // ── 4. the pages ask SCOUT, and say when they could not ──
  const R = read('app/api/labs/trybe/route.ts'), O = read('components/labs/TrybeOutreach.tsx'), D = read('components/labs/TrybeDossier.tsx'), V = read('components/labs/TrybeVideoIdeas.tsx'), C = read('components/labs/TrybeCreate.tsx')
  check('MVP keeps what SCOUT read through one action, open to every TRYBE plan', /if \(action === 'trybe_public'\) \{/.test(R) && /keepTrybePublic\(admin, items, now, \{ pub: body\.pub === true \}\)/.test(R) && FREE_ACTIONS.has('trybe_public'))
  check('the brand page asks SCOUT when MVP’s copy is older than a day, and says a kept copy’s date or why it was not read', /pubFresh = !!pubAt && Date\.now\(\) - Date\.parse\(pubAt\) < 86_400_000/.test(R)
    && /readTrybePublic\(\(m, path\) => requestTrybeApi\(m, path\), brandId, \{ brand: true \}\)/.test(D) && /post\(\{ action: 'trybe_public', item: r\.read, pub: true \}\)/.test(D) && /As MVP last read it on /.test(D) && /publicWhyWords\(/.test(D) && /Read again when SCOUT can reach TRYBE in this Chrome\./.test(D))
  check('Make videos hands TRYBE’s catalog as SCOUT read it, and says when it is a kept copy or the store', /trybe: pr\.read/.test(V) && /trybeWhy: pr\?\.why/.test(V) && /as MVP last read them on /.test(V) && /from the brand\\u2019s own store/.test(V) && /page\?\.productsNote/.test(V) && /page\?\.productsNote/.test(C)
    && /const t = readPublicItem\(body\.trybe\)/.test(R) && /trybeNotRead: trybeWhy/.test(R) && /if \(trybeRead\) \{ try \{ await admin\.from\('trybe_directory_meta'\)\.upsert\(\{ key: cacheKey, value: r/.test(R))
  check('Find brands’ Sends samples reads the lists through SCOUT, once each a visit, and says an older SCOUT', /readCatalogsThroughScout\(ids, \{/.test(O) && /catalogTried\.current\.add\(id\)/.test(O) && /scoutAtLeast\(scoutVersion, SCOUT_TRYBE_PUBLIC_MIN_VERSION\)/.test(O) && /\{!catalogBusy && catalogNote && <p/.test(O))

  if (failures.length) {
    console.error(`test-trybe-scout-only: ${failures.length} failed`)
    for (const f of failures) console.error(`  ✗ ${f}`)
    process.exit(1)
  }
  console.log('test-trybe-scout-only: no MVP server asks TRYBE; SCOUT 1.66.0 reads a brand’s public page and products, MVP keeps them as before, and an older SCOUT is said')
})()
