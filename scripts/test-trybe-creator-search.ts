// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// FIND A CREATOR IN TRYBE'S TOP 100 (Seb, 2026-12-20): the search, the places
// overall and by category, Find me, the copy MVP saves each day, and the
// words the page uses. Run: npx tsx scripts/test-trybe-creator-search.ts

import { readFileSync, existsSync } from 'node:fs'
import { readTopEntries } from '../lib/trybe-working'
import { topCreators, placesByCategory, creatorKey } from '../lib/trybe-creators'
import { normalizeSearch, searchTerm, matchScore, matchCreators, profileIdentity, profileFields, profileReadWords, topDayRows, creatorHistory, liveMove, moveWords, dayBefore, type SavedTopRow } from '../lib/trybe-creator-search'
import { FREE_ACTIONS } from '../lib/trybe-free'
import { shapeOf, rankishFields, selfIn, readWords, rankCheckBrands, ownNumbers, ownBrands, listCarriesWho, salesInWords, ownBrandTable } from '../lib/trybe-rank-check'

const failures: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) failures.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')

// ── 1. Grouped by TRYBE's creator id, not by name ───────────────────────────
const entries = readTopEntries({ data: [
  { submissionId: 's1', rank: 1, brandId: 'b1', brandName: 'BYLT', category: 'Fashion', creator: { id: 'c-111', name: 'Jamie Rivera', handle: '@JamieR' } },
  { submissionId: 's2', rank: 5, brandId: 'b2', brandName: 'Glow Lab', category: 'Beauty', creator: { id: 'c-111', name: 'Jamie R.', handle: 'jamier' } },
  // The same name, another creator: TRYBE's ids differ.
  { submissionId: 's3', rank: 2, brandId: 'b2', brandName: 'Glow Lab', category: 'Beauty', creator: { id: 'c-222', name: 'Jamie Rivera', handle: 'jamie.rivera' } },
  { submissionId: 's4', rank: 3, brandId: 'b3', brandName: 'Kettle Co', category: 'Home', creatorId: 'c-333', creatorName: 'Zoë Park', creatorHandle: 'zoe_park' },
  { submissionId: 's5', rank: 4, brandId: 'b3', brandName: 'Kettle Co', category: 'Home', creator: { name: 'Sam Lee' } },
  { submissionId: 's6', rank: 6, brandId: 'b2', brandName: 'Glow Lab', category: 'Beauty', creatorId: 'c-333', creatorName: 'Zoë Park' },
  { submissionId: 's7', rank: 7, brandId: 'b9', brandName: 'Nuuds' },
] })
check('TRYBE’s creator id is read from the entry or its creator', entries[0].creatorId === 'c-111' && entries[3].creatorId === 'c-333' && entries[4].creatorId === null)
const all = topCreators(entries, (e) => (e.category ? [e.category] : []))
check('one creator, one row, by id: two names under one id are one creator', all.filter((c) => c.id === 'c-111').length === 1 && all.find((c) => c.id === 'c-111')!.videos === 2)
check('the same name under two ids is two creators', all.filter((c) => c.name === 'Jamie Rivera').length === 2)
check('grouped by id when sent, else username, else name, and says which', all.find((c) => c.id === 'c-111')!.keyKind === 'id' && all.find((c) => c.name === 'Sam Lee')!.keyKind === 'name' && creatorKey({ creator: 'A', creatorHandle: '@Abc' })!.key === 'u:abc')
check('a video with no creator is left out', all.reduce((n, c) => n + c.videos, 0) === 6)
check('place: most videos first, ties broken by best video', all.map((c) => `${c.place}:${c.id ?? c.name}`).join(',') === '1:c-111,2:c-333,3:c-222,4:Sam Lee')
check('categories are listed, most videos first', all.find((c) => c.id === 'c-111')!.categories.join(',') === 'Fashion,Beauty' || all.find((c) => c.id === 'c-111')!.categories.join(',') === 'Beauty,Fashion')
const cats = placesByCategory(entries, (e) => (e.category ? [e.category] : []))
const beauty = cats.get('beauty')!
check('a category place counts only that category’s creators', beauty.of === 3 && beauty.places.get('id:c-222') === 1 && beauty.places.get('id:c-111') === 2 && beauty.places.get('id:c-333') === 3)
check('the whole list keeps its place whatever category is picked', all.find((c) => c.id === 'c-222')!.place === 3)

// TRYBE's Top 100 as it really comes (Seb's Admin line, 2026-12-21): the
// photo and logo sit on the entry as creatorPhotoUrl and brandLogoUrl.
const real = readTopEntries({ data: [{ submissionId: 's9', rank: 9, brandName: 'Kettle Co', brandLogoUrl: 'https://cdn.example.test/logo.png', creatorId: 'c-999', creatorName: 'Ana Ruiz', creatorUsername: 'ana.ruiz', creatorPhotoUrl: 'https://cdn.example.test/ana.jpg', thumbnailUrl: 'https://cdn.example.test/t.jpg' }] })[0]
check('the creator photo and brand logo are read under the names TRYBE sends', real.creatorAvatar === 'https://cdn.example.test/ana.jpg' && real.brandLogo === 'https://cdn.example.test/logo.png' && real.creatorHandle === 'ana.ruiz' && real.creatorId === 'c-999')
check('a photo that is not an https link is never shown', readTopEntries({ data: [{ submissionId: 's8', rank: 8, brandName: 'Kettle Co', creatorName: 'X', creatorPhotoUrl: 'javascript:alert(1)', thumbnailUrl: 'https://cdn.example.test/t.jpg' }] })[0]?.creatorAvatar === null)
check('TRYBE sends no sales range with the Top 100, so none is made up', real.creatorSales === null && topCreators([real]).every((c) => c.sales === null))

// ── 2. The search ────────────────────────────────────────────────────────────
check('capitals, @ and accents are ignored', normalizeSearch('  @ZOË  Park ') === 'zoe park')
check('a part of a name matches', matchCreators(all, 'riv').length === 2 && matchCreators(all, 'sam').length === 1)
check('a username matches with or without @ and in any case', matchCreators(all, '@JAMIER')[0]?.id === 'c-111' && matchCreators(all, 'zoe_park')[0]?.id === 'c-333')
check('dots, spaces and underscores do not stop a match', matchCreators(all, 'jamierivera').some((c) => c.id === 'c-222') && matchScore({ name: null, handle: 'zoe_park' }, 'zoe park') > 0)
check('an exact match comes before a part match', matchCreators(all, 'jamier')[0]?.id === 'c-111')
check('nothing typed matches nobody', matchCreators(all, '').length === 0 && matchCreators(all, '@').length === 0)
check('Find me’s ids match the creator even with no name typed', matchCreators(all, '', ['c-333'])[0]?.id === 'c-333')
check('nobody matching is an empty list, never a guess', matchCreators(all, 'nobody here').length === 0)
check('the database search keeps only letters, digits, spaces and . _ -', searchTerm('jo%e,(x)"*') === 'joex' && searchTerm('@Zoë_Park') === 'zoe_park' && searchTerm('a'.repeat(90)).length === 60)

// ── 3. Find me ───────────────────────────────────────────────────────────────
const me = profileIdentity({ data: { id: 'u-9999', firstName: 'Zoë', username: '@zoe_park', socials: { tiktokHandle: 'zoepark' }, brand: { deep: { id: 'not-mine-1' } } } })
check('Find me reads the member’s ids and usernames from their own profile', me.ids.includes('u-9999') && me.handles.includes('zoe_park') && me.handles.includes('zoepark'))
check('an id far down the profile (a brand, an address) is never taken for theirs', !me.ids.includes('not-mine-1'))
check('a profile with no username gives none', profileIdentity({ data: { name: 'A B' } }).handles.length === 0)
check('a username under other names is found (socialHandle, tiktokUserName)', profileIdentity({ data: { socialHandle: 'one_a' } }).handles[0] === 'one_a' && profileIdentity({ data: { creator: { tiktokUserName: '@two.b' } } }).handles[0] === 'two.b')
check('a TikTok or Instagram link in the profile gives its username, a post link does not', profileIdentity({ data: { socials: { tiktokUrl: 'https://www.tiktok.com/@three_c', instagram: 'https://instagram.com/four.d/' } } }).handles.join(',') === 'three_c,four.d' && profileIdentity({ data: { instagramUrl: 'https://instagram.com/p/xyz' } }).handles.length === 0)
check('a display name with spaces is never taken for a username', profileIdentity({ data: { username: 'Jane Doe' } }).handles.length === 0)
check('profile fields are names only, never values', (() => { const f = profileFields({ data: { id: 'u-123456', email: 'secret@example.com', socials: { tiktok: 'x' } } }); return f === 'id, email, socials.{tiktok}' && !/secret|u-123456/.test(f) })())
check('why the profile gave nothing is said in words', profileReadWords({ ok: true }) === 'your TRYBE profile has no username MVP could find' && /update SCOUT/.test(profileReadWords({ ok: false, error: 'not-allowed' })) && /refused it \(401\)/.test(profileReadWords({ ok: false, status: 401 })) && profileReadWords({ ok: false }) === 'SCOUT did not answer')

// ── 4. The copy MVP saves each day ──────────────────────────────────────────
const rowsToday = topDayRows(entries, '2026-12-20')
check('one row per video, with its creator’s place that day', rowsToday.length === 7 && rowsToday[0].creator_place === 1 && rowsToday[0].creator_videos === 2 && rowsToday[0].creator_id === 'c-111' && rowsToday[0].creator_username === 'JamieR')
check('a video TRYBE names no creator for is kept for the day, with no creator', rowsToday[6].creator_name === null && rowsToday[6].creator_place === null && rowsToday[6].rank === 7)
check('the day, rank, brand and category are saved', rowsToday.every((r) => r.day === '2026-12-20') && rowsToday[1].brand_name === 'Glow Lab' && rowsToday[1].category === 'Beauty' && rowsToday[1].rank === 5)
check('a day before is counted in UTC days', dayBefore('2026-12-01') === '2026-11-30' && dayBefore('2026-12-20', 29) === '2026-11-21')

const row = (day: string, id: string | null, name: string, place: number | null, rank: number, brand = 'BYLT', username: string | null = null): SavedTopRow =>
  ({ day, rank, submission_id: `${day}-${rank}`, creator_id: id, creator_name: name, creator_username: username, creator_avatar: null, creator_place: place, creator_videos: 1, brand_id: null, brand_name: brand, category: 'Beauty' })
const saved = [
  row('2026-12-18', 'c-1', 'Ana', 1, 1), row('2026-12-18', 'c-1', 'Ana', 1, 9),
  row('2026-12-19', 'c-1', 'Ana', 4, 3), row('2026-12-20', 'c-1', 'Ana', 2, 2),
  row('2026-12-19', 'c-2', 'Ben', 2, 5),
  row('2026-12-20', 'c-3', 'Cy', 7, 30),
]
const days = ['2026-12-18', '2026-12-19', '2026-12-20']
const h = creatorHistory(saved, days, '2026-12-18', '2026-12-20')
const ana = h.creators.find((c) => c.id === 'c-1')!, ben = h.creators.find((c) => c.id === 'c-2')!, cy = h.creators.find((c) => c.id === 'c-3')!
check('the summary says since when, the latest day and the days saved', h.summary.since === '2026-12-18' && h.summary.latest === '2026-12-20' && h.summary.previousSaved && h.summary.saved30 === 3)
check('last seen, last place and best video that day', ana.lastSeen === '2026-12-20' && ana.lastPlace === 2 && ana.lastBest === 2 && ben.lastSeen === '2026-12-19')
check('best place ever, and the day of it', ana.bestPlace === 1 && ana.bestPlaceDay === '2026-12-18')
check('days in the Top 100 counts saved days, once a day', ana.days30 === 3 && ben.days30 === 1)
check('up or down since the day before, by places', ana.move.kind === 'up' && (ana.move as { by: number }).by === 2)
check('in the latest day and not the one before is new; the reverse is left', cy.move.kind === 'new' && ben.move.kind === 'left')
const gap = creatorHistory([row('2026-12-20', 'c-1', 'Ana', 2, 2)], ['2026-12-17', '2026-12-20'], '2026-12-17', '2026-12-20')
check('a day MVP did not save is never read as out of the Top 100', gap.summary.previousSaved === false && gap.creators[0].move.kind === 'not_saved')
check('days outside the last 30 are not counted in it', creatorHistory([row('2026-10-01', 'c-1', 'Ana', 1, 1)], ['2026-10-01', '2026-12-20'], '2026-10-01', '2026-12-20').creators[0].days30 === 0)
check('a saved creator with no id groups by username, then name', creatorHistory([row('2026-12-20', null, 'Dee', 3, 4, 'X', 'DeeDee'), row('2026-12-19', null, 'Dee', 5, 8, 'X', 'deedee')], days, '2026-12-18', '2026-12-20').creators.length === 1)
check('nothing saved yet: no since, no latest, no creators', (() => { const e = creatorHistory([], [], null, '2026-12-20'); return e.summary.since === null && e.summary.latest === null && e.creators.length === 0 })())

// ── 5. The live list against the day before ────────────────────────────────
const sumY = creatorHistory(saved.filter((r) => r.day !== '2026-12-20'), ['2026-12-18', '2026-12-19'], '2026-12-18', '2026-12-20')
const anaY = sumY.creators.find((c) => c.id === 'c-1')!
check('live place against yesterday’s saved place when today is not saved yet', (() => { const m = liveMove(2, anaY, sumY.summary, '2026-12-20'); return m.kind === 'up' && (m as { by: number }).by === 2 })())
check('live and not in yesterday’s is new', liveMove(5, null, sumY.summary, '2026-12-20').kind === 'new')
check('yesterday not saved: no move, said so', liveMove(5, null, creatorHistory([], ['2026-12-10'], '2026-12-10', '2026-12-20').summary, '2026-12-20').kind === 'not_saved')
check('nothing saved: no move at all', liveMove(5, null, creatorHistory([], [], null, '2026-12-20').summary, '2026-12-20').kind === 'none')
check('today saved: the saved move', liveMove(2, ana, h.summary, '2026-12-20').kind === 'up')

// ── 6. The words ─────────────────────────────────────────────────────────────
const f = (d: string) => d.slice(5)
const words = [
  moveWords({ kind: 'up', by: 1 }, '2026-12-20', '2026-12-20', f), moveWords({ kind: 'down', by: 3 }, '2026-12-20', '2026-12-20', f),
  moveWords({ kind: 'same' }, '2026-12-19', '2026-12-20', f), moveWords({ kind: 'new' }, '2026-12-20', '2026-12-20', f),
  moveWords({ kind: 'left' }, '2026-12-20', '2026-12-20', f), moveWords({ kind: 'not_saved' }, '2026-12-20', '2026-12-20', f),
]
check('moves are said in places and days', words[0] === 'Up 1 place since yesterday' && words[1] === 'Down 3 places since yesterday' && words[2] === 'Same place from 12-18 to 12-19')
check('new and left are said as where they were', words[3] === 'In today\u2019s Top 100, not in yesterday\u2019s' && words[4] === 'In yesterday\u2019s Top 100, not in today\u2019s')
check('no word ever says doing badly, dropped, fell, not on TRYBE or failing', words.every((w) => !!w && !/badly|dropp|fell|falling|not on trybe|fail|lost|worse/i.test(w as string)))
check('no move is no words', moveWords({ kind: 'none' }, '2026-12-20', '2026-12-20', f) === null && moveWords({ kind: 'up', by: 1 }, null, '2026-12-20', f) === null)

// ── 7. The page and the route ────────────────────────────────────────────────
const W = read('components/labs/TrybeWorking.tsx')
const S = read('components/labs/TrybeCreatorSearch.tsx')
const code = (t: string) => t.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n')
const R = read('app/api/labs/trybe/route.ts')
const M = existsSync('supabase/migrations/505_trybe_top100_days.sql') ? read('supabase/migrations/505_trybe_top100_days.sql') : ''
check('the search box sits beside Category, with its own words', /placeholder="Search a creator by name or @username"/.test(W) && W.indexOf('placeholder="Search a creator by name or @username"') < W.indexOf('aria-label="Category"'))
check('the search looks through all of the Top 100, whatever category is picked', /const allCreators = useMemo\(\(\) => topCreators\(data\?\.entries \|\| \[\], catsOf\)/.test(W) && /creators=\{allCreators\}/.test(W) && /entries=\{data\.entries\}/.test(W))
check('Find me confirms the member’s own username on TRYBE through SCOUT (its public profile), and says why when it cannot', /requestTrybeApi\('GET', path\)/.test(W) && /const path = publicProfilePath\(h\)/.test(W) && /MVP does not know your TRYBE username yet\. Type it below and MVP checks it on TRYBE\./.test(W) && /MVP could not check it on TRYBE: \$\{refused\}/.test(W) && /Find me/.test(W))
check('Find me tries the usernames connected to MVP, and says where one came from', /action: 'creator_days', q: '', me: true/.test(W) && /the TikTok account connected to MVP/.test(W) && /If your TRYBE username is different, type it below\./.test(W) && /from\('integrations'\)\.select\('tiktok_username, instagram_username'\)\.eq\('user_id', userId\)/.test(R))
check('which usernames TRYBE was asked about is shown to the team only', /const admin = isAdmin && asked\.length \?/.test(W))
check('a team member opening Top creators saves the day; a member’s read is never saved', /action: 'top100_creators', json: r\.json/.test(W) && /if \(isAdmin\) \{\s*fetch\('\/api\/labs\/trybe'/.test(W) && /if \(action === 'top100_creators'\) \{[\s\S]{0,600}if \(tier !== 'admin'\) return NextResponse\.json\(\{ ok: true, kept: true \}\)/.test(R))
check('the team is told when migration 505 is missing', /needs migration 505 in Supabase first/.test(R) && /days\?\.note \? ` Saved days: \$\{days\.note\}`/.test(W))
check('nobody found says exactly "Not in TRYBE’s Top 100 right now."', /Not in TRYBE&rsquo;s Top 100 right now\./.test(S) && !/doing badly|not on TRYBE|isn&rsquo;t on TRYBE/i.test(code(S)))
check('each result shows place overall and in each category, clearly labelled', /label="Overall" value=\{`#\$\{c\.place\} of \$\{creators\.length\} top creators`\}/.test(S) && /In \{cat\}:/.test(S) && /label="Best video"/.test(S) && /label="Videos in the Top 100"/.test(S))
check('each result shows photo, @username, brands, categories and videos to watch', /function Head\(/.test(S) && /@\{handle\}/.test(S) && /<Brands brands=\{c\.brands\}/.test(S) && /<Clips /.test(S))
check('saved days show last seen, best place ever, days in the last 30 and the move', /Last seen \{fmtDay\(h\.lastSeen\)\}/.test(S) && /Best place ever/.test(S) && /saved day\{/.test(S) && /in the last 30/.test(S) && /moveWords\(/.test(S))
check('the date tracking started is always shown', /MVP has saved TRYBE&rsquo;s Top 100 since/.test(S) && /<TrackingLine days=\{days\} failed=\{daysFailed\} \/>/.test(W))
check('how places are counted is explained', /How places are counted:/.test(S))
check('"1 creators" is "1 creator"', /creator\{creators\.length === 1 \? '' : 's'\}/.test(W) && !/\{creators\.length\} creators</.test(W))
check('the Admin: line stays for admins only, and says how creators were grouped', /\{isAdmin && <p className="text-\[11px\]" style=\{soft\}>Admin: /.test(W) && /grouped by TRYBE&rsquo;s creator id/.test(W))
check('the daily save runs on the team’s read only, before the brand counts', /const creatorDay = await saveCreatorDay\(admin, raw, now, tier\)/.test(R) && R.indexOf("if (tier !== 'admin') {\n      const fresh") < R.indexOf('const creatorDay = await saveCreatorDay'))
check('the day is replaced, not doubled, and the saved days are listed', /from\('trybe_top100_days'\)\.delete\(\)\.eq\('day', day\)/.test(R) && /key: CREATOR_DAYS_KEY, value: \{ since, days \}/.test(R))
check('a failed day is said to the team', /creatorDay/.test(read('components/labs/TrybeOutreach.tsx')) && /Top creators history: today\\u2019s Top 100 was not saved with its creators/.test(read('components/labs/TrybeOutreach.tsx')))
check('the saved days are searched by sanitized words or ids only', /if \(action === 'creator_days'\)/.test(R) && /const q = searchTerm\(/.test(R) && /replace\(\/\[\^\\w-\]\/g, ''\)/.test(R))
check('Top creators search is open on every plan that has Top creators', FREE_ACTIONS.has('creator_days'))
check('migration 505 makes the table, safe to run twice, server only', /create table if not exists public\.trybe_top100_days/.test(M) && /creator_id\s+text/.test(M) && /creator_username\s+text/.test(M) && /enable row level security/.test(M) && !/create policy/i.test(M))
check('no member’s earnings are saved or ranked', !/earn|gmv|payout/i.test(M.replace(/^--.*$/gm, '')) && !/earn|gmv|payout/i.test(code(R.slice(R.indexOf("if (action === 'creator_days')"), R.indexOf("if (action === 'top_board')")))))

// ── Team only: where TRYBE shows a creator's place (Seb, 2026-12-20) ────────
const board = { data: { items: [
  { rank: 1, creator: { id: 'c-900', username: 'someone_else' }, gmv: 1234, avatar: 'https://example.com/a.jpg' },
  { rank: 2, creator: { id: 'c-me-1', username: 'MeOnTrybe' }, gmv: 99 },
], total: 4200, page: 1 } }
const shape = shapeOf(board)
const shapeText = JSON.stringify(shape)
check('a leaderboard is told by its shape: where the list is, how many, field names and its counts', shape.listAt === 'data.items' && shape.count === 2 && /creator\.\{id, username\}/.test(shape.firstFields) && shape.totals.some((t) => t.key === 'total' && t.value === 4200))
check('another creator’s values never reach the shape', !/someone_else|1234|example\.com|c-900/.test(shapeText))
const mine = selfIn(board, ['c-me-1'], [])
check('the member is found in a list by their own TRYBE id, with their own place-like fields', !!mine && mine.at === 2 && mine.of === 2 && mine.fields.some((f) => f.path === 'rank' && f.value === '2'))
check('the member is found by their username too, capitals and @ ignored', selfIn(board, [], ['@meontrybe'])?.at === 2 && selfIn(board, ['nobody'], ['nobody']) === null)
check('a place-like field that is a link is never shown', rankishFields({ level: 'https://x.y/z', rank: 7, tier: 'Gold', place: null }).map((f) => f.path).join(',') === 'rank,tier,place')
check('the member\u2019s own sales range is looked for too, as TRYBE writes it', rankishFields({ creator: { salesRange: '$20K+', gmv30d: 21000, name: 'x' } }).map((f) => `${f.path}=${f.value}`).join() === 'creator.salesRange=$20K+,creator.gmv30d=21000')
check('a refused or missing read says why in words', readWords({ ok: false, status: 404 }) === 'TRYBE has no page at this address (404)' && /update SCOUT/.test(readWords({ ok: false, error: 'not-allowed' })) && readWords({ ok: true, status: 200 }) === 'TRYBE answered (200)')
check('the brands looked at are the first distinct ones by rank, with safe ids only', JSON.stringify(rankCheckBrands([{ rank: 3, brandId: 'bbbbbb2', brandName: 'B' }, { rank: 1, brandId: 'aaaaaa1', brandName: 'A' }, { rank: 2, brandId: 'aaaaaa1', brandName: 'A' }, { rank: 4, brandId: '../x', brandName: 'X' }])) === JSON.stringify([{ id: 'aaaaaa1', name: 'A' }, { id: 'bbbbbb2', name: 'B' }]))
const RC = read('components/labs/TrybeRankCheck.tsx')
check('the place check is team only and reads only what SCOUT allows, never posting', /\{isAdmin && part !== 'free' && <TrybeRankCheck entries=\{data\.entries\} \/>\}/.test(W) && !/requestTrybeApi\('(POST|PATCH|DELETE)'/.test(RC) && !/fetch\(/.test(RC) && (RC.match(/requestTrybeApi\('GET'/g) || []).length === 3)
// Your own analytics in full (Seb's check, 2026-12-21: no field named sales).
const myAnalytics = { data: { metrics: { impressions: 1200, hookRate: 0.31, items: [{ key: 'gmv', label: 'Sales', value: 5400 }, { key: 'x', value: 1 }] }, spendSummary: { total: 820.5, pending: 10 }, metricTooltips: { hookRate: 'A very long tooltip that explains the hook rate in many words' }, earningsChart: [1, 2, 3], earningsByBrand: [
  { brand: { id: 'brand-aaaa', logoUrl: 'https://cdn.example/a.png', name: 'Alpha' }, earnings: 50 },
  { brand: { id: 'brand-bbbb', name: 'Beta' }, earnings: { amount: 900 } },
  { brand: { id: 'bad id!', name: 'Gamma' }, earnings: 5000 },
  { brand: { id: 'brand-cccc', name: 'Delta' }, earnings: 300 },
  { brand: { id: 'brand-dddd', name: 'Echo' }, earnings: 10 },
] } }
const nums = ownNumbers(myAnalytics, ['metrics', 'spendSummary', 'metricTooltips', 'earningsByBrand', 'missing'])
const at = (p: string) => nums.find((n) => n.path === p)?.value
check('own numbers: plain metrics', at('metrics.impressions') === '1200' && at('metrics.hookRate') === '0.31')
check('own numbers: a list shows its size and first entry', at('metrics.items') === '(a list of 2)' && at('metrics.items[0].label') === 'Sales' && at('metrics.items[0].value') === '5400' && at('metrics.items[1].key') === undefined)
check('own numbers: spend', at('spendSummary.total') === '820.5')
check('own numbers: long text is not dumped', at('metricTooltips.hookRate') === '(text)')
check('own numbers: links are never shown', at('earningsByBrand[0].brand.logoUrl') === '(link)' && !nums.some((n) => /https?:/.test(n.value)))
check('own numbers: only the names asked for', !nums.some((n) => n.path.startsWith('earningsChart')))
check('own numbers: capped', ownNumbers({ metrics: Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`m${i}`, i])) }, ['metrics']).length === 40)
const mb = ownBrands(myAnalytics)
check('own brands: most earned first, three, ids SCOUT allows', mb.map((b) => b.name).join(',') === 'Beta,Delta,Alpha')
check('own brands: none when the answer has none', ownBrands({ data: {} }).length === 0)
// A brand's leaderboard has only names and places (Seb's check, 2026-12-21).
check('a names-only leaderboard cannot say who is in it', !listCarriesWho({ data: { leaderboard: [{ name: 'A B', photoUrl: 'https://x.example/p.jpg', place: 1, topSellingProductName: 'Cap' }] } }))
check('a leaderboard with ids can', listCarriesWho({ data: { leaderboard: [{ creatorId: 'c-1234', place: 1 }] } }) && listCarriesWho([{ creator: { username: 'abc' } }]))
const RCK = read('components/labs/TrybeRankCheck.tsx')
check('place check never says you are not in a names-only leaderboard', /canTell \? `You are not among/.test(RCK) && /lists only names, photos and places/.test(RCK))
// TRYBE's own words beside each brand's earnings.
check('sales in TRYBE\u2019s words', salesInWords('$10K sales \u00b7 Bonus') === 10_000 && salesInWords('$1.2M sales') === 1_200_000 && salesInWords('$950 sales') === 950 && salesInWords('$2,500 in sales') === 2500)
check('words with no sales are null', salesInWords('Bonus') === null && salesInWords('$10K earned') === null && salesInWords(null) === null)
const tbl = ownBrandTable(
  { data: { earningsByBrand: [
    { brand: { id: 'b-1', name: 'NOBL' }, earnings: 3750.85, detail: '$10K sales \u00b7 Bonus' },
    { brand: { id: 'b-2', name: 'Attaboy' }, earnings: { amount: 120 }, detail: 'Per video' },
    { brand: { id: 'b-3', name: 'Joan' }, earnings: 900 },
  ] } },
  { data: { brandStats: {
    'b-1': { brandName: 'NOBL', commissionEnrollment: { program: { type: 'PERCENTAGE', commissionPercentage: 10 } } },
    'b-2': { brandName: 'Attaboy', commissionEnrollments: [{ program: { type: 'PERCENTAGE', commissionPercentage: 20 } }] },
    'b-3': { brandName: 'Joan', commissionEnrollment: { program: { type: 'FLAT', commissionPercentage: 5 } } },
  } } },
)
check('brand table: most earned first', tbl.map((t) => t.name).join(',') === 'NOBL,Joan,Attaboy')
check('brand table: earned, words and sales in words', tbl[0].earned === 3750.85 && tbl[0].words === '$10K sales \u00b7 Bonus' && tbl[0].salesInWords === 10_000)
check('brand table: commission from either enrollment', tbl[0].commission === 10 && tbl[2].commission === 20)
check('brand table: a flat program has no percentage', tbl[1].commission === null && tbl[1].words === null)
check('brand table: no stats still lists earnings', ownBrandTable({ data: { earningsByBrand: [{ brand: { id: 'x-1', name: 'X' }, earnings: 5 }] } }, null)[0].commission === null)
check('place check shows the brand table', /ownBrandTable\(kept\.analytics, kept\.stats\)/.test(RCK))
check('place check reads the contexts too', /\/backend\/api\/contexts'/.test(read('components/labs/TrybeRankCheck.tsx')))
check('place check uses your own brands for leaderboards', /ownBrands\(r\.json\)/.test(read('components/labs/TrybeRankCheck.tsx')))

const BG = read('extension/background.js')
check('every address the place check reads is one SCOUT already allows', /profile\)\(/.test(BG) && /\(details\|top-formats\|leaderboard\)/.test(BG) && /brands\\\/stats\(/.test(BG) && /v2\\\/analytics\(/.test(BG))

if (failures.length) {
  console.error('❌ trybe creator search failed:\n  - ' + failures.join('\n  - '))
  process.exit(1)
}
console.log('✓ trybe creator search passed')
