// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// NONE BY NAME IS NOT NO ADS (Seb, 2026-12-09, Degree of Denim showing "No
// Meta ads running now": "i don't think the meta analysis is correct.. how do
// we fix it properly and keep it updated"). Without a brand's own Facebook
// Page, SCOUT counts the ads that write the brand's name, which most brands'
// ads do not. A 0 found that way was saved and shown as "no ads", cost the
// brand 15 points, and could log "fewer ads". Now: each count keeps how it was
// taken (migration 486), a 0 by name reads as not counted everywhere, every
// count path looks for the brand's Page first, and the old zeros are counted
// again first.

import { readFileSync } from 'node:fs'
import { metaZeroByName, metaUsable, pickScore, metaTrustOf } from '../lib/trybe-pick'
import { spendingOf } from '../lib/trybe-finder'
import { readAdReads, addAdRead, readsFromChanges, momentumOf } from '../lib/trybe-momentum'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 300)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const NOW = Date.parse('2026-12-09T12:00:00Z')
const iso = (daysAgo: number) => new Date(NOW - daysAgo * 86_400_000).toISOString()

// ── the rule ───────────────────────────────────────────────────────────────
check('a 0 by name, or from before 486, is not a count', metaZeroByName({ meta_ads: 0, meta_ads_basis: 'name' }) && metaZeroByName({ meta_ads: 0 }) && metaZeroByName({ meta_ads: 0, meta_ads_basis: null }))
check('a 0 on the brand’s own Page is: it runs none', !metaZeroByName({ meta_ads: 0, meta_ads_basis: 'page' }))
check('ads found by name are ads: never hidden by the rule', !metaZeroByName({ meta_ads: 12, meta_ads_basis: 'name' }) && !metaZeroByName({ meta_ads: null }))
check('only a Page 0 is used as no ad spend', metaUsable({ meta_ads: 0, meta_ads_basis: 'page' }) === 0 && metaUsable({ meta_ads: 0, meta_ads_basis: 'name' }) === null && metaUsable({ meta_ads: 0 }) === null)
check('counts found are used as before, a common word’s still not', metaUsable({ meta_ads: 40, meta_ads_basis: 'name' }) === 40 && metaUsable({ meta_ads: 50_000, meta_ads_basis: 'name' }) === null && metaTrustOf({ count: 40, own: 1, sample: 10 }) === 'mixed')

// ── what a brand card says ─────────────────────────────────────────────────
const base = { totalCreators: 12, top100Hits: 0, tiktokShop: false }
const byName = pickScore({ ...base, metaAds: null, metaByName: true })
check('Degree of Denim: not counted, said so, no points off', byName.reasons.some((r) => /^Meta ads not counted yet: its own Facebook Page is not found/.test(r.text) && r.tone === 'info') && !byName.reasons.some((r) => /No Meta ads running now/.test(r.text)) && byName.parts.adSpend === undefined, byName.reasons)
const none = pickScore({ ...base, metaAds: 0 })
check('a Page 0 still says no ads, with its points off', none.reasons.some((r) => r.text === 'No Meta ads running now') && none.parts.adSpend === -15)
check('not counted adds nothing to how much was read', byName.read === pickScore({ ...base, metaAds: null }).read)
check('spending: a 0 by name is not known, a Page 0 is no', spendingOf({ meta_ads: 0, meta_ads_basis: 'name', meta_ads_checked_at: iso(1) }, NOW) === null && spendingOf({ meta_ads: 0, meta_ads_basis: 'page', meta_ads_checked_at: iso(1) }, NOW) === false && spendingOf({ meta_ads: 30, meta_ads_basis: 'name', meta_ads_checked_at: iso(1) }, NOW) === true)

// ── more or fewer ads: never from a 0 by name ──────────────────────────────
const kept = readAdReads({ reads: [{ at: iso(30), n: 120 }, { at: iso(10), n: 0 }, { at: iso(2), n: 0, page: true }] })
check('history keeps a Page 0 and drops a 0 by name', kept.length === 2 && kept[1].n === 0 && kept[1].page === true && kept[0].n === 120, kept)
const added = addAdRead({ reads: [{ at: iso(30), n: 120 }] }, { at: iso(0), n: 0 })
check('a 0 by name is never added', added.reads.length === 1 && added.reads[0].n === 120, added)
const addedPage = addAdRead({ reads: [{ at: iso(30), n: 120 }] }, { at: iso(0), n: 0, page: true })
check('a Page 0 is, marked', addedPage.reads.length === 2 && addedPage.reads[1].page === true)
check('a 0 by name before is not the count before', addAdRead(null, { at: iso(0), n: 40 }, { n: 0, at: iso(7) }).reads.length === 1)
const fromLog = readsFromChanges([{ before: '120', after: '0', at: iso(5) }])
check('the changes log’s zeros are left out (it does not say how they were taken)', fromLog.length === 1 && fromLog[0].n === 120, fromLog)
const m = momentumOf(readAdReads({ reads: [{ at: iso(35), n: 120 }, { at: iso(3), n: 0 }] }), { n: null, at: null }, [], NOW)
check('Degree of Denim’s kind of history never says it stopped', m.trend !== 'stopped', m)

// ── the server ─────────────────────────────────────────────────────────────
const R = read('app/api/labs/trybe/route.ts')
check('each count is saved with how it was taken', /const basis: 'page' \| 'name' = x\.basis === 'page' \? 'page' : 'name'/.test(R) && /\.\.\.\(basisCol \? \{ meta_ads_basis: basis \} : \{\}\)/.test(R))
check('a count on the brand’s own Page replaces one taken by its name, even this week', /\$\{basisCol && basis === 'page' \? ',meta_ads_basis\.is\.null,meta_ads_basis\.neq\.page' : ''\}/.test(R))
check('a kept count from before 486 learns how it was taken, so it is not offered again', /\.update\(\{ meta_ads_basis: basis \}\)\.eq\('brand_id', id\)\.is\('meta_ads_basis', null\)/.test(R))
check('a 0 by name never goes into the history or What changed', /if \(wrote && !\(n === 0 && basis !== 'page'\)\) \{/.test(R) && /const beforeByName = before \? metaZeroByName\(before as Record<string, unknown>\) : false/.test(R) && /before\?\.meta_ads_checked_at && !beforeByName \?/.test(R))
check('every list, score, ratio and brand page reads a 0 by name as not counted', /rows = rows\.map\(\(r\) => \(metaZeroByName\(r\) \? \{ \.\.\.r, meta_ads: null, meta_by_name: true \} : r\)\)/.test(R) && /metaByName: !!r\.meta_by_name,/.test(R))
check('browse reads the column when it is there', /const BASIS_COLS = ', meta_ads_basis'/.test(R) && /BASE_COLS \+ PICK_COLS \+ POP_COLS \+ OWN_COLS \+ SCORE_COLS \+ PAGE_COLS \+ BASIS_COLS,/.test(R))
check('What changed’s brands read it, and still read without it', /select\(CARD_COLS \+ ', meta_ads_basis'\)/.test(R) && /select\(CARD_COLS\)\.in\('brand_id'/.test(R))
check('the old zeros are counted again first, once, with the brand’s Page looked for', /r\.meta_by_name && COLS\.includes\('meta_ads_basis'\) && r\.meta_ads_basis == null \? 0 :/.test(R) && /\.eq\('meta_ads', 0\)\.is\('meta_ads_basis', null\)/.test(R) && /starTodo = \[\s*\.\.\.byName\.sort/.test(R))
check('MVP says the Page it keeps for each brand, or to look for one', /if \(action === 'meta_targets'\) \{/.test(R) && /p\?\.id \? \{ brandId: id, pageId: p\.id \} : !p \|\| Date\.now\(\) - Date\.parse\(p\.at\) > META_PAGE_RETRY_MS \? \{ brandId: id, findPage: true \} : \{ brandId: id \}/.test(R))

// ── every count path looks for the Page ───────────────────────────────────
const A = read('components/labs/metaAdsRead.ts')
check('every count asks for each brand’s Page first (Top 100 builder, Check for Meta ads, the ads gallery too)', /export async function readMetaAds\(brands: MetaAdsBrand\[\], opts[^\n]*Promise<MetaAdsRun> \{\n  brands = await withMetaPages\(brands\)/.test(A) && /action: 'meta_targets'/.test(A) && /signal: AbortSignal\.timeout\(30_000\)/.test(A))
check('a brand already given its Page or a look keeps it', /const need = brands\.filter\(\(b\) => !b\.pageId && !b\.findPage\)/.test(A) && /if \(!t \|\| b\.pageId \|\| b\.findPage\) return b/.test(A))

// ── the migration ──────────────────────────────────────────────────────────
const SQL = read('supabase/migrations/486_trybe_meta_basis.sql')
check('migration 486 adds the column, safe to run twice', /add column if not exists meta_ads_basis text/.test(SQL) && /if not exists \(select 1 from pg_constraint where conname = 'trybe_directory_meta_ads_basis_check'\)/.test(SQL) && /in \('page', 'name'\)/.test(SQL))

// ── no dashes in what a creator reads ──────────────────────────────────────
check('no dashes in the new words', !/[–—]| - /.test(byName.reasons.map((r) => r.text).join(' ')))

if (failures.length) { console.error(`trybe meta basis: ${failures.length} failed\n - ${failures.join('\n - ')}`); process.exit(1) }
console.log('trybe meta basis: a 0 by name reads as not counted everywhere, never as no ads; only a 0 on the brand’s own Page is; every count looks for the Page first; the old zeros are counted again first')
