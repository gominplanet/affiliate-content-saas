// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TOP SELLERS FOR A BRAND ON TRYBE (lib/trybe-top-sellers, components/labs/
// TrybeTopSellers; Seb, 2026-12-21). A brand's leaderboard as TRYBE sends it:
// places, names, photos and each creator's top product, never a sales number.
// Run: npx tsx scripts/test-trybe-top-sellers.ts

import { readFileSync } from 'node:fs'
import { readTopSellers, topSellersPath, topSellersWhy } from '../lib/trybe-top-sellers'

const failures: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) failures.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')

// Shaped like TRYBE's answer (Seb's check, 2026-12-21: data.leaderboard, each
// with name, photoUrl, place, topSellingProductName). Made-up people.
const answer = { data: { leaderboard: [
  { name: 'Ana Ruiz', photoUrl: 'https://cdn.example.test/a.jpg', place: 2, topSellingProductName: 'Travel Pillow' },
  { name: 'Ben Ito', photoUrl: 'https://cdn.example.test/b.jpg', place: 1, topSellingProductName: 'Carry-On Bag' },
  { name: 'Cleo Park', photoUrl: 'http://cdn.example.test/c.jpg', place: 3, topSellingProductName: 'travel pillow' },
  { name: 'Dev Shah', photoUrl: null, place: 4, topSellingProductName: 'Carry-On Bag' },
  { name: 'Eli Moss', place: 5 },
  { name: '', place: 6, topSellingProductName: 'Ghost' },
  'not an entry',
] } }
const got = readTopSellers(answer)!
check('the leaderboard is read from data.leaderboard, in TRYBE\u2019s own places', !!got && got.sellers.map((s) => `${s.place}:${s.name}`).join(',') === '1:Ben Ito,2:Ana Ruiz,3:Cleo Park,4:Dev Shah,5:Eli Moss')
check('an entry with no name is left out, never shown blank', !got.sellers.some((s) => !s.name) && !got.products.some((p) => p.name === 'Ghost'))
check('only an https photo is shown', got.sellers[0].photo === 'https://cdn.example.test/b.jpg' && got.sellers[2].photo === null && got.sellers[3].photo === null)
check('a creator with no top product says so, never a guess', got.sellers[4].product === null)
check('products the top sellers sell most, counted across capitals, ties by best place', JSON.stringify(got.products) === JSON.stringify([{ name: 'Carry-On Bag', sellers: 2 }, { name: 'Travel Pillow', sellers: 2 }]))
check('nothing but places, names, photos and products is kept', got.sellers.every((s) => JSON.stringify(Object.keys(s).sort()) === JSON.stringify(['name', 'photo', 'place', 'product'])))
check('no place sent: TRYBE\u2019s order is the place', readTopSellers({ data: { leaderboard: [{ name: 'X' }, { name: 'Y' }] } })!.sellers.map((s) => s.place).join(',') === '1,2')
check('an empty leaderboard is "nobody", an answer with no list is "could not read"', readTopSellers({ data: { leaderboard: [] } })!.sellers.length === 0 && readTopSellers({ data: { something: 1 } }) === null && readTopSellers(null) === null)

check('the address is TRYBE\u2019s own leaderboard, only for an id SCOUT allows', topSellersPath('9743c213-8e6f-4f7c-83a1-c6cd86ee2f43') === '/backend/api/creator/v2/brands/9743c213-8e6f-4f7c-83a1-c6cd86ee2f43/leaderboard' && topSellersPath('../x') === null && topSellersPath('') === null && topSellersPath(null) === null)
const BG = read('extension/background.js')
check('SCOUT already allows it, read only (no new SCOUT needed)', /\{ method: 'GET', re: \/\^\\\/backend\\\/api\\\/creator\\\/v2\\\/brands\\\/\[A-Za-z0-9-\]\{6,80\}\\\/\(details\|top-formats\|leaderboard\)/.test(BG))
check('why it was not read, in words, each case its own', /newer SCOUT/.test(topSellersWhy({ error: 'not-allowed' })) && /no leaderboard/.test(topSellersWhy({ status: 404 })) && /\(403\)/.test(topSellersWhy({ status: 403 })) && /answered 500/.test(topSellersWhy({ status: 500 })) && /SCOUT did not answer/.test(topSellersWhy({})))

const C = read('components/labs/TrybeTopSellers.tsx')
const L = read('lib/trybe-top-sellers.ts')
check('the panel reads only the leaderboard, through SCOUT, and keeps nothing', (C.match(/requestTrybeApi\(/g) || []).length === 1 && /requestTrybeApi\('GET', path\)/.test(C) && !/fetch\(/.test(C) && !/localStorage|sessionStorage/.test(C))
check('the lib imports nothing', !/^import /m.test(L))
check('no sales number is ever shown, and it says why', !/sales\s*:/.test(C) && /not their sales, so MVP shows no sales numbers/.test(C))
check('reading, failed, odd answer and empty are each said differently', /SCOUT is reading its leaderboard on TRYBE/.test(C) && /setS\(\{ state: 'failed', why: topSellersWhy\(r\) \}\)/.test(C) && /TRYBE answered, but MVP could not find a leaderboard in it\./.test(C) && /TRYBE lists no top sellers for \$\{name\} yet\./.test(C))
check('without SCOUT it says what it would show', /once SCOUT can reach TRYBE in this Chrome/.test(C))
const D = read('components/labs/TrybeDossier.tsx')
check('it sits on the brand page after its products, with the page\u2019s SCOUT check', /<TrybeTopSellers brandId=\{brandId\} name=\{title\} canRead=\{canDetails\} isAdmin=\{isAdmin\} \/>/.test(D) && D.indexOf('<TrybeTopSellers') > D.indexOf('title="Its products on TRYBE"') && D.indexOf('<TrybeTopSellers') < D.indexOf('<OnTheBoard'))
check('no long dashes in what a member reads', !/[\u2013\u2014]|&ndash;|&mdash;/.test(C.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')))

if (failures.length) {
  console.error('\u274c trybe top sellers failed:\n  - ' + failures.join('\n  - '))
  process.exit(1)
}
console.log('\u2713 trybe top sellers passed')
