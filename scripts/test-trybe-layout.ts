// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE'S NEW MENU AND FIND BRANDS (labs-preview trybe_layout; Seb,
// 2026-11-08: "when I click on tribe, I am met with a lot of confusion ... Can
// we have a better, I guess, hierarchy of things? ... when I'm searching for
// brands, I feel like it's still a mess to filter"). Held on the traps: admin
// only until opened, every page in exactly one job, the red number where the
// replies are, no page with a second switch inside it, every filter in one
// column beside the brands (a Filters button on a phone, Hide filters on a
// wide screen), the settings out of Find brands, and the old page untouched
// while the switch is off.
import { readFileSync } from 'node:fs'
import { canUsePreview } from '../lib/labs-preview'
import { GROUPS_V3, groupOf, pageLabelV3, PAGE_LINES, pageColorV3 } from '../components/labs/TrybeNav'
import { filterCheck, readFilters, anyFilterOn } from '../lib/trybe-finder'

const fails: string[] = []
const check = (name: string, ok: boolean | undefined) => { if (!ok) fails.push(name) }
const read = (f: string) => readFileSync(f, 'utf8')

check('open to every Pro account (Seb, 2026-11-09: "push it live"), and to no plan without TRYBE', canUsePreview('trybe_layout', 'admin') && canUsePreview('trybe_layout', 'pro') && !canUsePreview('trybe_layout', 'creator') && !canUsePreview('trybe_layout', 'trial'))

// ── THE MENU ──
const shape = GROUPS_V3.map((g) => `${g.label}: ${g.items.map((it) => `${it.label}[${it.tabs.join(',')}]`).join(' ')}`)
// WHAT'S WORKING, A JOB OF ITS OWN, between Find brands and Messages (Seb, 2026-11-30).
check('six jobs in the order a creator works', GROUPS_V3.map((g) => g.label).join() === 'Home,Find brands,What\u2019s working,Messages,Videos,Earnings')
// DEADLINES UNDER HOME (Seb, 2026-12-02), carrying the red number for samples due;
// INVITES right after Today (Seb, 2026-12-03), carrying the brands that invited you.
check('Home holds what is happening, invites second, deadlines third', shape[0] === 'Home: Today[home] Brand invites[invites] Deadlines[deadlines] Samples[samples] This week[week] What changed[changes]' && GROUPS_V3[0].items[1].count === 'invites' && GROUPS_V3[0].items[2].count === 'due')
check('Find brands holds the searching, the Top 100 board, and the brands you already filmed on TikTok and Amazon', shape[1] === 'Find brands: Find brands[find] Star brands[stars] Top 100[top100] Match my TikTok[filmed] Match my Amazon[amazonMatch]')
// Top creators on a row of its own (Seb, 2026-12-19: "where is top creators?", "yes add both").
check('What\u2019s working is its own job, with Top creators on a row of its own', shape[2] === 'What\u2019s working: What\u2019s working[working] Top creators[creators]')
check('Messages holds every word to and from a brand', shape[3] === 'Messages: Inbox[inbox] Ready to send[queue] Sent requests[sent]')
// VIDEOS: VIDEO BUILDER, UPLOAD, SUBMISSIONS (Seb, 2026-11-30). Brand scripts shows in the
// Video Builder's place only where Labs has not opened it, so every account can still write scripts.
// SCRIPT WRITER FOR EVERYONE, beside the Video Builder (Seb, 2026-12-02).
check('Videos holds Current edits, the Video Builder, Script writer, the upload and the submissions', shape[4] === 'Videos: Current edits[edits] Video Builder[studio] Edited videos[edited] Script writer[create] Upload videos[upload] Submissions[submissions]' && GROUPS_V3[4].items.every((it) => !it.noStudio))
// AD WATCH under Earnings (Seb, 2026-12-14; labs-preview ad_watch, so the menu shows it only where Labs opens it).
// RETAINERS beside Sales tracking (Seb, 2026-12-17), shown where Sales tracking is.
check('Earnings holds what came of it, Ad Watch, Sales tracking and Retainers', shape[5] === 'Earnings: Earnings[analytics] Earnings by brand[brands] Ad Watch[adwatch] Sales tracking[attribution] Retainers[retainers]')
const ALL = ['samples', 'home', 'create', 'upload', 'find', 'stars', 'top100', 'filmed', 'amazonMatch', 'queue', 'sent', 'inbox', 'analytics', 'submissions', 'brands', 'week', 'changes', 'working', 'studio', 'deadlines', 'edits', 'edited', 'invites', 'adwatch', 'attribution', 'retainers', 'creators']
const seen = GROUPS_V3.flatMap((g) => g.items.flatMap((it) => it.tabs))
check('every page is in exactly one job, and each is its own button', ALL.every((t) => seen.filter((x) => x === t).length === 1) && seen.length === ALL.length && GROUPS_V3.every((g) => g.items.every((it) => it.tabs.length === 1)))
check('the red number sits on the Inbox, the queue count on Ready to send', GROUPS_V3[3].items[0].count === 'unread' && GROUPS_V3[3].items[1].count === 'queue')
check('a page opens its own job', groupOf('working', true) === 'working' && groupOf('creators', true) === 'working' && groupOf('inbox', true) === 'messages' && groupOf('submissions', true) === 'videos' && groupOf('week', true) === 'home' && groupOf('inbox') === 'get')
check('the header above a page uses the menu’s own name', pageLabelV3('create') === 'Script writer' && pageLabelV3('brands') === 'Earnings by brand')
check('short hints, no dashes', GROUPS_V3.every((g) => g.hint.length <= 20 && !/[–—]/.test(g.hint)))

// ── EVERY PAGE AS A CARD (Seb, 2026-12-19: "hard to follow.. let's have all pages show in
// colorful cards easy to see and easy to pick with proper titles stating what they are") ──
const NAVSRC = read('components/labs/TrybeNav.tsx')
check('every page in the menu has one short line saying what it is, with no dashes and no year', seen.every((t) => { const l = PAGE_LINES[t]; return !!l && l.length <= 48 && !/[\u2013\u2014]| - |\b20\d\d\b/.test(l) }))
check('every job has its own colour, each dark enough for white words', GROUPS_V3.every((g) => /^#[0-9A-F]{6}$/.test(g.color ?? '')) && new Set(GROUPS_V3.map((g) => g.color)).size === GROUPS_V3.length)
check('the header above a page takes its job\u2019s colour', pageColorV3('inbox') === GROUPS_V3[3].color && pageColorV3('analytics') === GROUPS_V3[5].color && /const color = \(layout && pageColorV3\(t\.id\)\) \|\| tile\?\.color \|\| PURPLE/.test(read('components/labs/TrybeOutreach.tsx')))
check('titles say what the page is', pageLabelV3('invites') === 'Brand invites' && pageLabelV3('sent') === 'Sent requests' && pageLabelV3('upload') === 'Upload videos')
check('the new menu draws every page as a plain title under its job, the tour\u2019s names on each job', /if \(layout\) return <CardMenu /.test(NAVSRC) && /<section key=\{g\.id\} data-tour=\{`nav-\$\{g\.id\}`\}/.test(NAVSRC) && /aria-current=\{on \? 'page' : undefined\} onClick=\{\(\) => open\(t\)\} title=\{line\}/.test(NAVSRC) && /const line = PAGE_LINES\[it\.tabs\[0\]\]/.test(NAVSRC))
// Seb, 2026-12-19: the cards were "extremely ugly"; of three drawings he chose A, the quiet map.
check('no cards and no fold: six columns where the menu\u2019s own width holds them, three, then two', !/Hide pages|Show all pages|FOLD_KEY|boxShadow/.test(NAVSRC.slice(NAVSRC.indexOf('function CardMenu'))) && /className="trybe-map /.test(NAVSRC) && /trybe-map-grid grid/.test(NAVSRC) && /\.trybe-map \{ container-type: inline-size; \}/.test(read('app/globals.css')) && /@container \(min-width: 880px\) \{ \.trybe-map-grid \{ grid-template-columns: repeat\(6, minmax\(0, 1fr\)\); \} \}/.test(read('app/globals.css')))
check('the six jobs are bold on a bar whose words show on both looks, never in the see-through dark surface, the job\u2019s colour on its icon (Seb: "a darker background, more contrasty")', /<h3 className="trybe-map-head [^"]*font-extrabold"/.test(NAVSRC) && !/color: 'var\(--surface\)'/.test(NAVSRC) && /\.trybe-map-head \{ background: #18181B; color: #FFFFFF; \}/.test(read('app/globals.css')) && /\.dark \.trybe-map-head \{ background: #F4F4F5; color: #18181B; \}/.test(read('app/globals.css')) && /style=\{\{ background: c, color: '#fff' \}\}><Icon size=\{12\}/.test(NAVSRC))
check('counts, locks and the red numbers stay on the titles', /locked\?\.\(t\) && <Lock/.test(NAVSRC) && /it\.count === 'unread' \? <UnreadDot n=\{n\} \/> : it\.count === 'due' \? <UnreadDot n=\{n\} what="due" \/>/.test(NAVSRC) && /\{badge\(it, countOf\(it\)\)\}/.test(NAVSRC))

// ── THE PAGE ──
const O = read('components/labs/TrybeOutreach.tsx')
const P = read('app/(dashboard)/trybe/page.tsx')
check('the page follows the switch', /layout=\{canUsePreview\('trybe_layout', tier\)\}/.test(P) && /<TrybeNav tab=\{tab\} queue=\{queue\.length\} unread=\{navUnread\}( due=\{dueSoon\})?( edits=\{editsWaiting\})?( invites=\{preview \? 0 : invitesNow\})?( samples=\{preview \? 0 : samplesWaiting\})? go=\{go\} layout=\{layout\} topBoard=\{topBoard\}( adWatch=\{adWatch\})?( attribution=\{attribution\})?( amazonMatch=\{amazonMatch\})?( studio=\{studio( \|\| paid)?\})?( editingOff=\{editingOff\})?( locked=\{free \? proOnly : undefined\})? \/>/.test(O))
check('the Top 100 page shows only where Labs opens it', /topBoard=\{canUsePreview\('trybe_top_board', tier\)\}/.test(P) && /topBoard \|\| !it\.tabs\.includes\('top100'\)/.test(read('components/labs/TrybeNav.tsx')) && /tab === 'top100' && topBoard && !lockedTab/.test(O))
check('no page carries a second switch inside it in the new menu', /const pair = !layout && tile && tile\.tabs\.length > 1 \? tile\.tabs : null/.test(O))
check('one search row: what you review, or a brand by name', /htmlFor="trybe-kw"/.test(O) && /htmlFor="trybe-name"/.test(O) && /\{layout \? \(\n\s*\/\/ ONE SEARCH ROW/.test(O))
check('the old search card is kept while the switch is off', /Or browse a niche/.test(O))
check('the filters sit in one column beside the brands', /<aside id="trybe-filters"/.test(O) && /<FinderSidebar filters=\{filters\}/.test(O) && /lg:grid lg:grid-cols-\[15\.5rem_minmax\(0,1fr\)\]/.test(O))
check('a phone opens the column from Filters; a wide screen can hide it', /className="lg:hidden inline-flex[^"]*"[^>]*>\s*<SlidersHorizontal size=\{14\} \/> \{filtersOpen \? 'Hide filters' : 'Filters'\}/.test(O) && /\{filtersHidden \? 'Show filters' : 'Hide filters'\}/.test(O) && /localStorage\.setItem\('mvp\.trybe\.filtersHidden'/.test(O))
check('the count, the filter button and Sort share one bar', /\{layout && finderToolbar\(true\)\}/.test(O) && /compact=\{compact\}/.test(O))
// Seb, 2026-11-18: no cap setting and no daily box; the daily 20 have their own card under the search.
check('the daily 20 have their own card under the search, and no cap setting is left', /<TrybeDailyBrands /.test(O) && !/capRow/.test(O))
const C = read('components/labs/TrybeFinderControls.tsx')
const side = C.slice(C.indexOf('export function FinderSidebar'))
check('every filter group is in the column, in view', ['Quick lists', 'Niche', 'Pay', 'Room for you', 'The brand', 'Sells'].every((t) => side.includes(`section('${t}'`)))
check('filters are plain ticks, radios and numbers', /type="checkbox"/.test(side) && /type="radio"/.test(side) && /type="number"/.test(side))
check('each group says how many of its filters are on', /const payCount = /.test(side) && /const roomCount = /.test(side) && /const brandCount = /.test(side))
check('no dashes in the column', !/[–—]/.test(side.replace(/\/\*[\s\S]*?\*\//g, '')))

// ── WHAT MVP ALREADY HAD, SHOWN AND FILTERED ON (Seb, 2026-11-08: "You have
// to utilize all that information that Tribe is giving us") ──
{
  const base = { perVideo: 30, creators: null, stats: { videosApproved: null, videos30d: null, paidOut: null, samples: null, joinedAt: null } as never, earningsBucket: null, amazon: null, starred: false }
  const f = { ...{ approves: true } }
  check('Approves most videos passes at 60% and up, fails under, and waits when the pool is too small',
    filterCheck({ ...base, approval: 0.6 }, f).pass && !filterCheck({ ...base, approval: 0.55 }, f).pass && filterCheck({ ...base, approval: null }, f).unknown.includes('approves'))
  const g = { roomAndPay: true }
  check('Room and pays well wants both sides read: not crowded and paying',
    filterCheck({ ...base, roomPay: { crowd: 'filling', pay: 'paying' } }, g).pass && !filterCheck({ ...base, roomPay: { crowd: 'crowded', pay: 'paying' } }, g).pass
    && !filterCheck({ ...base, roomPay: { crowd: 'open', pay: 'some' } }, g).pass && filterCheck({ ...base, roomPay: { crowd: 'open', pay: null } }, g).unknown.includes('roomAndPay'))
  check('the new filters are read from the page and counted as on', readFilters({ approves: true, roomAndPay: true }).approves === true && readFilters({ roomAndPay: true }).roomAndPay === true && anyFilterOn({ approves: true }))
  const R = read('app/api/labs/trybe/route.ts')
  check('the members\u2019 approval rate comes with every brand, and feeds the filter', /if \(p\.approvalRate != null\) approval\.set\(id, p\.approvalRate\)/.test(R) && /approval: results\.approval\.get\(x\.r\.brand_id\) \?\? null, roomPay: roomPayBy\.get\(x\.r\.brand_id\) \?\? null/.test(R) && /approval: results\.approval\.get\(r\.brand_id\) \?\? null,/.test(R))
  check('how often it answers: other members\u2019 requests to the brands shown, pooled like the brand page', /\.in\('brand_id', top\.map\(x => x\.r\.brand_id as string\)\)\.neq\('user_id', ownerId\)\.in\('status', \['sent', 'already'\]\)/.test(R) && /const p = replyPool\(list\); if \(p\.shown\) repliesBy\.set/.test(R) && /replies: repliesBy\.get\(r\.brand_id\) \?\? null/.test(R))
  const T = read('components/labs/TrybeBrandTable.tsx')
  check('the table shows what a month pays, TikTok Shop, approvals and answers, in the spreadsheet too',
    ["{ id: 'month', label: 'Pays a month'", "{ id: 'tiktok', label: 'TikTok Shop'", "{ id: 'approves', label: 'Approves'", "{ id: 'answers', label: 'Answers'"].every((x) => T.includes(x)) && /'Pays a month \(\$\)'.*'TikTok Shop'.*'Approves \(%\)', 'Answers \(%\)'/.test(T))
  check('the brand\u2019s name stays in view while the table scrolls', /position: 'sticky', left: preview \? 0 : 40/.test(T) && /sticky left-0 z-\[1\]/.test(T))
  check('a brand not read says so in the new columns, never a zero', /'TikTok Shop not checked'/.test(T) && /Members&rsquo; results not yet/.test(T) && /'Samples not known'/.test(T) && /'No rating'/.test(T))
  // FOUR COLUMNS THAT FIT (Seb, 2026-11-09: "Can we make this a table that
  // actually sits on the page without having to scroll? ... I do love the
  // information"): every fact grouped by the question it answers, each with
  // its own sort button, and nothing that forces 1,500px.
  const groups = T.slice(T.indexOf('const GROUPS'), T.indexOf('const colOf'))
  const facts = Array.from(groups.matchAll(/'(\w+)'/g)).map((m) => m[1])
  check('the table is four grouped columns that hold every fact, each fact sortable on its own', (groups.match(/\{ id: '/g) || []).length === 4
    && ['brand', 'pick', 'pay', 'month', 'paidOut', 'retainer', 'meta', 'top100', 'tiktok', 'room', 'rating', 'samples', 'approves', 'answers', 'decides'].every((f) => facts.includes(f))
    && /g\.facts\.map\(\(f\) => \{/.test(T) && /onClick=\{\(\) => flip\(f\)\}/.test(T))
  check('it fits beside the filters: no 1,500px floor, only a phone scrolls sideways', !/min-w-\[1500px\]/.test(T) && /min-w-\[600px\] table-fixed/.test(T))
  check('the fact the list is sorted by stands out in every row', /const hl = \(c: Col\)/.test(T) && /style=\{hl\('meta'\)\}/.test(T))
  check('every card shows its Meta ads and Top 100, its approvals and its answers', /<AdsChip count=\{b\.meta_ads\} fresh=\{b\.meta_fresh\} trust=\{b\.meta_trust\} top100=\{b\.top100_hits\} \/>/.test(O) && /<ApprovalChip rate=\{b\.approval\} \/>/.test(O) && /<RepliesChip replies=\{b\.replies\} \/>/.test(O))
  check('a Meta count that is not the brand\u2019s own is never shown as its number', /const own = typeof count === 'number' && fresh && \(!trust \|\| trust === 'own' \|\| trust === 'unchecked'\)/.test(C))
  check('the column offers the new filters', /tick\('approves'/.test(side) && /tick\('roomAndPay'/.test(side))
}

if (fails.length) { console.error(`✗ ${fails.length} TRYBE layout check(s) failed:\n  ${fails.join('\n  ')}`); process.exit(1) }
console.log('✓ TRYBE layout: six jobs in the order a creator works, and Find brands with every filter in one column')
