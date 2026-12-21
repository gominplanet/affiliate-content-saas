// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// YOUR SALES BY BRAND (lib/trybe-sales-by-brand, components/labs/
// TrybeSalesByBrand; Seb, 2026-12-21). Only the sales TRYBE itself shows the
// member, added up; never an estimate. Run: npx tsx scripts/test-trybe-sales-by-brand.ts

import { readFileSync } from 'node:fs'
import { salesByBrand, spendInWords, salesMoney, SALES_PERIODS } from '../lib/trybe-sales-by-brand'

const failures: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) failures.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')

// Shaped like TRYBE's analytics and brand stats (made-up brands and numbers).
const analytics = { success: true, data: { earnings: 1234.5, earningsByBrand: [
  { brand: { id: 'brand-aaaa-1', name: 'Alpha Co' }, earnings: 300, detail: '$6,000 sales' },
  { brand: { id: 'brand-bbbb-2', name: 'Beta Labs' }, earnings: 500, detail: '$10K sales \u00b7 Bonus' },
  { brand: { id: 'brand-cccc-3', name: 'Gamma' }, earnings: 120, detail: '$978.36 ad spend' },
  { brand: { id: 'brand-dddd-4', name: 'Delta' }, earnings: 60, detail: '$1,200 sales' },
  { brand: { id: 'brand-eeee-5', name: 'Epsilon' }, earnings: 40, detail: '$800 sales' },
  { brand: { id: 'brand-ffff-6', name: 'Zeta' }, earnings: 14.5, detail: null },
] } }
const stats = { data: { brandStats: {
  'brand-aaaa-1': { commissionEnrollment: { program: { commissionPercentage: 5, type: 'PERCENTAGE' } } },
  'brand-bbbb-2': { commissionEnrollments: [{ program: { commissionPercentage: 5, type: null } }] },
  'brand-dddd-4': { commissionEnrollment: { program: { commissionPercentage: 5, type: 'PERCENTAGE' } } },
} } }
const r = salesByBrand(analytics, stats)
check('the sales TRYBE names are added up, rounded ones as written', r.sales === 6000 + 10000 + 1200 + 800)
check('brands with sales first, most sales first', r.rows.map((x) => x.name).join(',') === 'Beta Labs,Alpha Co,Delta,Epsilon,Gamma,Zeta')
check('how many brands name sales, of all', r.withSales === 4 && r.ofBrands === 6)
check('ad spend brands are said, never counted as sales', r.spendBrands === 1 && r.rows.find((x) => x.name === 'Gamma')!.basis === 'spend' && r.rows.find((x) => x.name === 'Gamma')!.spend === 978.36)
check('a brand with no line names neither', r.rows.find((x) => x.name === 'Zeta')!.basis === 'none')
check('rounded by TRYBE is marked, and the total is said to be close', r.rows.find((x) => x.name === 'Beta Labs')!.rounded && !r.rows.find((x) => x.name === 'Alpha Co')!.rounded && r.rounded)
check('Bonus is read from TRYBE\u2019s line', r.rows.find((x) => x.name === 'Beta Labs')!.bonus && !r.rows.find((x) => x.name === 'Alpha Co')!.bonus)
check('each brand\u2019s share of the sales', Math.abs((r.rows[0].share ?? 0) - 10000 / 18000) < 1e-9 && r.rows.find((x) => x.name === 'Gamma')!.share === null)
check('commission from TRYBE\u2019s brand stats, when it is a percentage', r.rows.find((x) => x.name === 'Alpha Co')!.commission === 5 && r.rows.find((x) => x.name === 'Beta Labs')!.commission === 5 && r.rows.find((x) => x.name === 'Epsilon')!.commission === null)
check('earned is TRYBE\u2019s own total', r.earned === 1234.5)
check('the top 3 brands\u2019 part, with four or more naming sales', Math.abs((r.top3Share ?? 0) - 17200 / 18000) < 1e-9)
check('no top 3 with fewer than four', salesByBrand({ data: { earningsByBrand: analytics.data.earningsByBrand.slice(0, 3) } }, null).top3Share === null)
check('no total from TRYBE: the brands added up', salesByBrand({ data: { earningsByBrand: analytics.data.earningsByBrand.slice(0, 2) } }, null).earned === 800)
check('brand stats not read: commission unknown, rows still shown', salesByBrand(analytics, null).rows.every((x) => x.commission === null) && salesByBrand(analytics, null).rows.length === 6)
check('nothing from TRYBE: nothing made up', salesByBrand({}, null).rows.length === 0 && salesByBrand({}, null).sales === 0 && salesByBrand({}, null).earned === null)
check('ad spend in TRYBE\u2019s words', spendInWords('$978.36 ad spend') === 978.36 && spendInWords('$2K ad spend') === 2000 && spendInWords('$6,519 sales') === null)
check('money as a member reads it', salesMoney(6519) === '$6,519' && salesMoney(325.94) === '$325.94' && salesMoney(40) === '$40')
check('7, 14 and 30 days', SALES_PERIODS.join(',') === '7d,14d,30d')

// The panel.
const PANEL = read('components/labs/TrybeSalesByBrand.tsx')
const OUT = read('components/labs/TrybeOutreach.tsx')
check('read fresh through SCOUT: the member\u2019s analytics and brand stats only', (PANEL.match(/requestTrybeApi\('GET'/g) || []).length === 2 && /creator\/v2\/analytics\?period=\$\{p\}/.test(PANEL) && /creator\/v2\/brands\/stats\?period=\$\{p\}/.test(PANEL))
check('MVP keeps none of it: no save to MVP', !/fetch\('\/api/.test(PANEL) && !/localStorage/.test(PANEL))
check('a failed read says so, never "no sales"', /MVP could not read your sales from TRYBE just now/.test(PANEL) && /did not list your earnings by brand/.test(PANEL))
check('says MVP never estimates a sale', /MVP never estimates a sale/.test(PANEL))
check('on Earnings by brand, above the core brands', /\{tab === 'brands' && <TrybeSalesByBrand canRead=\{canMyBrands\} \/>\}\n\s*\{tab === 'brands' && <TrybeCoreBrands/.test(OUT))
check('no dashes in what the member reads', !/[\u2013\u2014]|&ndash;|&mdash;| - /.test(PANEL.replace(/\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')))
check('the module imports only the brand table', (read('lib/trybe-sales-by-brand.ts').match(/^import /gm) || []).length === 1)

if (failures.length) {
  console.error('\u274c trybe sales by brand failed:\n  - ' + failures.join('\n  - '))
  process.exit(1)
}
console.log('\u2713 trybe sales by brand passed')
