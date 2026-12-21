// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE MVP CREATOR RANKING (Seb, 2026-12-20: "ranking by sales ... Only members
// who share their own numbers ... the tribe name and the @ username"). The
// sales total read from TRYBE, the name and username, the board others see,
// the route's rules and the migration. Run: npx tsx scripts/test-trybe-ranking.ts

import { readFileSync, existsSync } from 'node:fs'
import { salesIn, salesTotal, salesFromBrandLines, ownSales30, rankIdentity, salesRange, rankBoard, ordinal, cleanUsername, cleanCreatorId, RANK_CONSENT, RANK_FRESH_DAYS, type RankRow } from '../lib/trybe-ranking'
import { canUsePreview, canUseTrybePreview } from '../lib/labs-preview'

const failures: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) failures.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')

// ── 1. The sales total, only as TRYBE sends it ──────────────────────────────
check('a total at the top is read', salesIn({ totalSales: 23456.7 }, 'A').sales === 23456.7)
check('a total under data is read', salesIn({ data: { gmv: '12,345' } }, 'A').sales === 12345)
check('a total inside summary is read', salesIn({ data: { summary: { sales: { value: 900 } } } }, 'A').sales === 900)
check('the field TRYBE used is kept', salesIn({ data: { summary: { sales: { value: 900 } } } }, 'A').field === 'sales.value')
check('the words say it is TRYBE\u2019s own total', /TRYBE\u2019s total/.test(salesIn({ totalSales: 1 }, 'Your analytics').from || ''))
const rows = salesIn({ data: [{ brandName: 'A', sales: 100 }, { brandName: 'B', metrics: { gmv: 250.5 } }, { brandName: 'C', earnings: 999 }] }, 'Brand stats')
check('rows are added up when TRYBE sends no total', rows.sales === 350.5)
check('the words say how many rows were added', /added up from 2 rows/.test(rows.from || ''))
check('earnings are never taken as sales', salesIn({ totalEarnings: 5000, earnings: 4000, payout: 300 }, 'A').sales === null)
check('earnings rows are never added as sales', salesIn({ data: [{ earnings: 10 }, { totalEarnings: 20 }] }, 'A').sales === null)
check('a negative number is not a total', salesIn({ sales: -5 }, 'A').sales === null)
check('a word is not a number', salesIn({ sales: 'lots' }, 'A').sales === null)
check('no total and no rows is null, never a guess', salesIn({ hello: 1 }, 'A').sales === null && salesIn(null, 'A').sales === null)
check('analytics come first', ownSales30({ totalSales: 10 }, { data: [{ sales: 99 }] }).sales === 10)
check('brand stats are used when analytics send none', ownSales30({ views: 5 }, { data: [{ sales: 99 }] }).sales === 99)
check('the source says brand stats then', /brand stats/.test(ownSales30({ views: 5 }, { data: [{ sales: 99 }] }).from || ''))
check('neither sends one: null', ownSales30({ views: 5 }, { data: [{ earnings: 99 }] }).sales === null)
check('a total alone is not a row sum', salesTotal({ data: [{ sales: 5 }] }, 'A').sales === null)

// TRYBE's sales line beside each brand (Seb's check, 2026-12-21: 19 of 23
// brands named sales, and each matched what he earned at the commission).
const seb = { data: { earnings: 5347.75, earningsByBrand: [
  { brand: { id: 'b-nobl', name: 'NOBL' }, earnings: 3750.85, detail: '$10K sales \u00b7 Bonus' },
  { brand: { id: 'b-tao', name: 'TAO Clean' }, earnings: 325.94, detail: '$6,519 sales' },
  { brand: { id: 'b-golf', name: 'Gamblin Golf' }, earnings: 314.51, detail: '$2,097 sales' },
  { brand: { id: 'b-svaha', name: 'Svaha USA' }, earnings: 97.84, detail: '$978.36 ad spend' },
  { brand: { id: 'b-chef', name: 'Chef Preserve' }, earnings: 69.73, detail: '$697.19 sales' },
  { brand: { id: 'b-none', name: 'Plain' }, earnings: 5 },
] } }
const lines = salesFromBrandLines(seb)
check('brand lines: sales added up, ad spend and blank lines left out', lines.sales === 19_313.19 && lines.brands === 4 && lines.of === 6)
check('brand lines: TRYBE\u2019s rounding is said', lines.rounded === true && /rounds some/.test(lines.from || ''))
check('brand lines: the ones naming no sales are counted in the words', /the other 2 name no sales/.test(lines.from || ''))
check('brand lines: never earnings', salesFromBrandLines({ data: { earningsByBrand: [{ brand: { id: 'x' }, earnings: 900, detail: 'Per video' }] } }).sales === null)
check('brand lines: exact lines are not called rounded', salesFromBrandLines({ data: { earningsByBrand: [{ detail: '$6,519 sales' }] } }).rounded === false)
check('the brand lines are used when TRYBE sends no total', ownSales30(seb, null).sales === 19_313.19 && ownSales30(seb, null).field === 'earningsByBrand[].detail')
check('a total TRYBE sends still comes first', ownSales30({ data: { totalSales: 50, earningsByBrand: seb.data.earningsByBrand } }, null).sales === 50)

// ── 2. Name, @username and id from the member's own profile ────────────────
const id1 = rankIdentity({ data: { id: 'abc-12345', name: 'Jamie  Rivera', username: '@jamie.rivera' } })
check('profile id is read', id1.creatorId === 'abc-12345')
check('name is read, spaces tidied', id1.name === 'Jamie Rivera')
check('username is read without the @', id1.username === 'jamie.rivera')
const id2 = rankIdentity({ creator: { _id: 'c_99999', firstName: 'Sam', lastName: 'Lee', handle: 'samlee' } })
check('a nested creator is read', id2.creatorId === 'c_99999' && id2.name === 'Sam Lee' && id2.username === 'samlee')
check('a link is never a name', rankIdentity({ id: 'abcd1', name: 'https://x.example/me' }).name === null)
// The profile answered 404 (Seb's check, 2026-12-21): the contexts list.
const ctx = rankIdentity({ data: [{ type: 'BRAND', id: 'brand-9999', name: 'Some Brand' }, { type: 'CREATOR', id: 'cr-12345', name: 'Seb Test', username: 'sebtest' }] })
check('contexts: the creator one is used, never a brand one', ctx.creatorId === 'cr-12345' && ctx.name === 'Seb Test' && ctx.username === 'sebtest')
check('contexts: a lone entry is used', rankIdentity([{ id: 'only-12345', name: 'Solo' }]).creatorId === 'only-12345')
check('contexts: several with no creator one say nothing', rankIdentity({ data: [{ id: 'aaaa1', name: 'A' }, { id: 'bbbb2', name: 'B' }] }).creatorId === null)
check('a username with spaces is refused', cleanUsername('two words') === null)
check('a short id is refused', cleanCreatorId('ab') === null && cleanCreatorId('abcd') === 'abcd')

// ── 3. What other members see ───────────────────────────────────────────────
check('ranges', salesRange(25_000) === '$20K+' && salesRange(999) === 'Under $1K' && salesRange(1_200_000) === '$1M+' && salesRange(5_000) === '$5K+')
check('ordinals', ordinal(1) === '1st' && ordinal(2) === '2nd' && ordinal(3) === '3rd' && ordinal(11) === '11th' && ordinal(312) === '312th' && ordinal(4021) === '4,021st')

const now = Date.parse('2026-12-20T12:00:00Z')
const day = 86_400_000
const at = (daysAgo: number) => new Date(now - daysAgo * day).toISOString()
const members: RankRow[] = [
  { user_id: 'u1', trybe_name: 'Alex Big', trybe_username: 'alexbig', sales_30d: 120_000, read_at: at(1) },
  { user_id: 'u2', trybe_name: 'Bo Mid', trybe_username: 'bomid', sales_30d: 25_000, read_at: at(2) },
  { user_id: 'me', trybe_name: 'Seb Test', trybe_username: 'sebtest', sales_30d: 25_000, read_at: at(0) },
  { user_id: 'u3', trybe_name: null, trybe_username: 'nameless', sales_30d: 3_000, read_at: at(3) },
  { user_id: 'u4', trybe_name: 'Old Read', trybe_username: 'oldread', sales_30d: 900_000, read_at: at(RANK_FRESH_DAYS + 1) },
  { user_id: 'u5', trybe_name: 'No Number', trybe_username: 'nonumber', sales_30d: null, read_at: at(1) },
]
const b = rankBoard(members.map((m) => m.user_id === 'me' ? { ...m, sales_from: 'TRYBE lines' } : m), 'me', now)
check('the member gets their own source, name and username', (b as { myFrom: string | null }).myFrom === 'TRYBE lines' && b.myName === 'Seb Test' && b.myUsername === 'sebtest')
check('only fresh rows with a number are placed', b.of === 4)
check('most sales first', b.rows[0].name === 'Alex Big' && b.rows[0].place === 1)
check('equal sales share a place', b.rows.filter((r) => r.place === 2).length === 2)
check('the member is placed', b.place === 2)
check('the member sees their exact number', b.mySales === 25_000 && b.rows.find((r) => r.me)?.sales === 25_000)
check('nobody else carries an exact number', b.rows.filter((r) => !r.me).every((r) => r.sales === undefined))
check('others show a range', b.rows.find((r) => r.username === 'alexbig')?.range === '$100K+')
check('a member with no name shows their @username', b.rows.find((r) => r.username === 'nameless')?.name === '@nameless')
check('an old number is left out', !b.rows.some((r) => r.username === 'oldread'))
check('top percent', b.top === 50)
check('board rows hold no MVP user ids', b.rows.every((r) => !('user_id' in r)))
const many: RankRow[] = Array.from({ length: 150 }, (_, i) => ({ user_id: `m${i}`, trybe_name: `C ${i}`, trybe_username: `c${i}`, sales_30d: 200_000 - i * 1000, read_at: at(1) }))
many.push({ user_id: 'me', trybe_name: 'Me', trybe_username: 'me_me', sales_30d: 10, read_at: at(0) })
const b2 = rankBoard(many, 'me', now)
check('the top 100 are shown', b2.rows.filter((r) => !r.me).length === 100)
check('the member is added below when outside the top 100', b2.rows[b2.rows.length - 1].me && b2.place === 151 && b2.of === 151)
const stale = rankBoard([{ user_id: 'me', trybe_name: 'Me', trybe_username: 'me_me', sales_30d: 10, read_at: at(RANK_FRESH_DAYS + 2) }], 'me', now)
check('a stale own number says so and is not placed', stale.stale && stale.place === null && stale.of === 0)

// ── 4. Consent words ────────────────────────────────────────────────────────
const consent = RANK_CONSENT.join(' ')
check('consent says what is read', /TRYBE name and @username/.test(consent) && /sales for the last 30 days/.test(consent) && /sales line beside each brand/.test(consent))
check('consent says the name may be as typed', /as you type them/.test(consent))
check('consent says earnings are never kept', /never your earnings/.test(consent))
check('consent says who sees it', /only members who share their own numbers/i.test(consent))
check('consent says others see a range and only you your number', /range/.test(consent) && /Only you see your exact number/.test(consent))
check('consent says leaving deletes the row', /deleted/.test(consent))

// ── 5. The route: members only, checked input, nothing else kept ───────────
const R = 'app/api/labs/trybe-ranking/route.ts'
check('route exists', existsSync(R))
const route = existsSync(R) ? read(R) : ''
check('route is behind Labs creator_ranking', /canUsePreview\('creator_ranking'/.test(route))
check('route keeps each member\u2019s own TRYBE (user.id, not the owner)', /userId: user\.id/.test(route) && !/getAuthAndOwner/.test(route))
check('the board is only sent to a member who shares', /if \(!joined\) return NextResponse\.json\(\{ ok: true, joined: false, sharing: rows\.length \}\)/.test(route))
check('route needs the consent tick to save', /body\.consent !== true/.test(route))
check('route refuses a number past the limit', /sales > RANK_SALES_MAX/.test(route))
check('route cleans the username and id', /cleanUsername\(/.test(route) && /cleanCreatorId\(/.test(route))
check('route says when the TRYBE account is already in from another account', /already in the ranking from another MVP account/.test(route))
check('leaving deletes the row', /\.delete\(\)\.eq\('user_id', userId\)/.test(route))
check('route writes only the ranking columns', /user_id: userId, \.\.\.\(creatorId \? \{ trybe_creator_id: creatorId \} : \{\}\), trybe_name: name, trybe_username: username, sales_30d: sales, sales_from: from, read_at:/.test(route))
check('route never clears a TRYBE id it was given before', !/trybe_creator_id: creatorId, trybe_name/.test(route))
check('route needs an @username', /if \(!username\) return/.test(route))
check('route sends where each member\u2019s own number came from', /sales_from'\)/.test(route))
check('only the team is told about the migration', /String\(tier\) === 'admin' \? 'The ranking needs migration 506/.test(route))
check('route exports only handlers and settings', !/^export (const|function|interface|type|class) (?!runtime\b|dynamic\b|maxDuration\b)/m.test(route))
check('every database call in the route has a deadline', (route.match(/from\('trybe_rank_members'\)/g) || []).length === (route.match(/abortSignal\(AbortSignal\.timeout/g) || []).length)

// ── 6. The page: reads only the member's own TRYBE, says what happened ─────
const C = 'components/labs/TrybeRanking.tsx'
const comp = existsSync(C) ? read(C) : ''
check('page exists', comp.length > 0)
check('page is behind Labs creator_ranking', /canUsePreview\('creator_ranking', tier\)/.test(comp))
check('page reads only GET addresses of the member\u2019s own TRYBE', (comp.match(/requestTrybeApi\('GET'/g) || []).length === 3 && !/requestTrybeApi\('(POST|DELETE|PATCH)'/.test(comp))
check('page reads profile, analytics and brand stats', /\/backend\/api\/profile'/.test(comp) && /analytics\?period=30d/.test(comp) && /brands\/stats\?period=30d/.test(comp))
check('page tries the contexts when the profile fails', /\/backend\/api\/contexts'/.test(comp))
check('page cannot join without the tick and an @username', /disabled=\{!agree \|\| !canRead \|\| !!busy \|\| !typed\.username\.trim\(\)\}/.test(comp))
check('page says the name and username are as typed', /as you type them here/.test(comp) && /as you typed them/.test(comp))
check('page fills the @username from Find me or the connected TikTok', /mvp\.trybe\.me\.v1/.test(comp) && /creator_days/.test(comp))
check('page uses TRYBE\u2019s own name when TRYBE gives it', /const fromTrybe = !!identity\.username/.test(comp))
check('page says when TRYBE shows no sales and saves nothing', /showed no sales for you/.test(comp) && /MVP never guesses one/.test(comp))
check('page shows where the member\u2019s own number came from', /board\.myFrom/.test(comp))
check('page shows others as a range, the member\u2019s own exact number', /r\.me && r\.sales != null \? money\(r\.sales\) : r\.range/.test(comp))
check('page shows the @username', /`@\$\{r\.username\}`/.test(comp))
check('page asks before leaving', /Delete your row and leave\?/.test(comp))
check('page names a failed step, and says nothing was saved', (comp.match(/Nothing was saved\./g) || []).length >= 4)
check('page never writes an estimate', !/estimat/i.test(comp))
// Shelved (Seb, 2026-12-21): the Top 100 stays, the ranking leaves every page.
check('the ranking is shelved: no page shows it', !/<TrybeRanking/.test(read('components/labs/TrybeWorking.tsx')) && !/from '@\/components\/labs\/TrybeRanking'/.test(read('components/labs/TrybeWorking.tsx')))

// ── 7. Labs: the team only while it is tried ────────────────────────────────
check('the team can use it', canUsePreview('creator_ranking', 'admin'))
check('Pro cannot yet', !canUsePreview('creator_ranking', 'pro'))
check('TRYBE MVP Free cannot yet', !canUseTrybePreview('creator_ranking', 'free'))

// ── 8. Migration 506: safe to run twice, no member reads another's row ─────
const M = 'supabase/migrations/506_trybe_rank_members.sql'
const sql = existsSync(M) ? read(M) : ''
check('migration exists', sql.length > 0)
check('table if not exists', /create table if not exists public\.trybe_rank_members/.test(sql))
check('one row per MVP member, gone with the account', /user_id uuid primary key references auth\.users\(id\) on delete cascade/.test(sql))
check('one TRYBE account once', /create unique index if not exists trybe_rank_members_creator/.test(sql))
check('row level security on', /alter table public\.trybe_rank_members enable row level security/.test(sql))
check('no policies, so only MVP\u2019s server reads it', !/create policy/i.test(sql))
check('no earnings column', !/earning|payout/i.test(sql.replace(/^--.*$/gm, '')))
const M2 = 'supabase/migrations/507_trybe_rank_username.sql'
const sql2 = existsSync(M2) ? read(M2) : ''
check('507: one @username once, any case, safe to run twice', /create unique index if not exists trybe_rank_members_username/.test(sql2) && /lower\(trybe_username\)/.test(sql2) && /where trybe_username is not null/.test(sql2))
check('507: says it is safe to run twice', /Safe to run twice/.test(sql2))

if (failures.length) {
  console.error('❌ trybe ranking failed:\n  - ' + failures.join('\n  - '))
  process.exit(1)
}
console.log('✓ trybe ranking passed')
