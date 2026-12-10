// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// RECONNECT WITH BRANDS (lib/reconnect; Seb, 2026-12-10). One message per
// brand, never per campaign; the three lists; brands talked with lately and
// "don't contact" left out; the window (11 PM for 6 hours by default, or any
// time), at most 500 a day, never two closer than 30 seconds, spread across
// what is left of the window; the message versions taking turns; the page,
// the route and the Labs gate.

import { readFileSync, existsSync } from 'node:fs'
import {
  buildAudiences, chatAudience, brandKey, inWindow, allowance, gapSeconds, nightsFor, messageFor, messageProblems, splitMessage, localMinutes,
  RECONNECT_MAX_PER_DAY, RECONNECT_DEFAULT_PER_DAY, DEFAULT_WINDOW_HOURS, DEFAULT_START_HOUR, MIN_GAP_S, type CampaignLite,
} from '../lib/reconnect'
import { canUsePreview } from '../lib/labs-preview'
import { SCOUT_LATEST_VERSION, SCOUT_CC_BRANDS_MIN_VERSION } from '../lib/scout-version'
import { SCOUT_RELEASES } from '../lib/scout-news'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

const row = (o: Partial<CampaignLite>): CampaignLite => ({ asin: 'B000000001', brand_name: 'Brand', cc_campaign_id: null, product_title: 'A thing', accepted_at: null, amazon_joined_at: null, messaged_at: null, ends_at: null, ...o })
const now = new Date('2026-12-10T12:00:00Z')

// ── ONE PER BRAND, THREE LISTS ──
check('a brand is one brand however it is written', brandKey('CN1 Fragrance') === brandKey(' cn1  fragrance ') && brandKey('Superior Formulas LLC') === brandKey('Superior Formulas') && brandKey('LEKÄRO') === brandKey('lekaro') && brandKey('') === '')
const rows: CampaignLite[] = [
  row({ brand_name: 'Alpha', asin: 'B00000000A', cc_campaign_id: 'c1', accepted_at: '2026-11-01T00:00:00Z', ends_at: '2026-10-01', product_title: 'Old alpha' }),
  row({ brand_name: 'ALPHA', asin: 'B00000000B', cc_campaign_id: 'c2', amazon_joined_at: '2026-10-01T00:00:00Z', ends_at: '2027-05-01', product_title: 'Running alpha' }),
  row({ brand_name: 'Bravo', asin: 'B00000000C', accepted_at: '2026-12-01T00:00:00Z', messaged_at: '2026-06-01T00:00:00Z' }),
  row({ brand_name: 'Charlie', asin: 'B00000000D', accepted_at: '2026-12-05T00:00:00Z', messaged_at: '2026-12-01T00:00:00Z' }),
  row({ brand_name: 'Delta', asin: 'bad', accepted_at: '2026-12-02T00:00:00Z' }),
  row({ brand_name: 'Echo', asin: 'B00000000E', messaged_at: '2026-05-01T00:00:00Z' }),
  row({ brand_name: 'Foxtrot', asin: 'B00000000F', accepted_at: '2026-12-03T00:00:00Z' }),
]
const aud = buildAudiences(rows, { now, skipDays: 90, talked: new Map([[brandKey('Foxtrot'), '2026-12-08T00:00:00Z']]), blocked: new Set([brandKey('Golf')]) })
check('one target per brand, through a running campaign when there is one', aud.accepted.filter((t) => t.key === 'alpha').length === 1 && aud.accepted.find((t) => t.key === 'alpha')!.asin === 'B00000000B' && aud.accepted.find((t) => t.key === 'alpha')!.campaignId === 'c2', aud.accepted)
check('accepted: every brand with an accepted campaign, minus the left out', JSON.stringify(aud.accepted.map((t) => t.key).sort()) === JSON.stringify(['alpha', 'bravo']), aud.accepted.map((t) => t.key))
check('talked with before: messaged through MVP or on Amazon, outside the skip window', JSON.stringify(aud.messaged.map((t) => t.key).sort()) === JSON.stringify(['bravo', 'echo']))
check('never messaged: accepted and never talked with', JSON.stringify(aud.never.map((t) => t.key)) === JSON.stringify(['alpha']))
check('left out and counted: talked with lately (MVP or the Amazon inbox), nothing to send through', aud.recent === 2 && aud.noChat === 1, { recent: aud.recent, noChat: aud.noChat })
check('don’t contact is never messaged', buildAudiences([row({ brand_name: 'Golf', accepted_at: '2026-12-01T00:00:00Z' })], { now, blocked: new Set([brandKey('Golf')]) }).blocked === 1 && buildAudiences([row({ brand_name: 'Golf', accepted_at: '2026-12-01T00:00:00Z' })], { now, blocked: new Set([brandKey('Golf')]) }).accepted.length === 0)
check('the warmest first: newest accepted, most recent conversation', aud.accepted[0].key === 'bravo' && aud.messaged[0].key === 'bravo')
check('MVP says how many accepted campaigns it holds', aud.campaigns === 6, aud.campaigns)

// ── EVERY BRAND IN THE MESSAGES (SCOUT 1.67.0 reads Amazon's list: [{ gcorId, brandNameDisplayString }]) ──
const listed = [{ gcorId: '675714', brand: '+ Lux Unfiltered' }, { gcorId: '172342', brand: 'Alpha' }, { gcorId: '215103', brand: 'Bravo' }, { gcorId: '375348', brand: 'Foxtrot' }, { gcorId: '9', brand: 'Golf' }, { gcorId: 'x1', brand: 'Bad id' }, { gcorId: '172342', brand: 'ALPHA' }]
const chats = chatAudience(listed, rows, { now, skipDays: 90, talked: new Map([[brandKey('Foxtrot'), '2026-12-08T00:00:00Z']]), blocked: new Set([brandKey('Golf')]) })
check('every brand in the messages, once each, the talked with lately and don’t contact left out', JSON.stringify(chats.list.map((t) => t.key)) === JSON.stringify(['bravo', 'alpha', 'lux unfiltered']) && chats.recent === 1 && chats.blocked === 1, chats.list.map((t) => t.key))
check('a brand MVP holds a campaign for goes through it, with its product; the rest by Amazon’s brand id', chats.list[1].asin === 'B00000000B' && chats.list[1].gcorId === '172342' && chats.list[2].asin === null && chats.list[2].gcorId === '675714' && chats.list[2].product === '')
check('a brand talked with through MVP lately is skipped from the messages list too', chatAudience([{ gcorId: '1', brand: 'Charlie' }], rows, { now }).recent === 1)
check('with no product, [[PRODUCT]] reads your products', messageFor([['About [[PRODUCT]]']], 0, { brand: 'X', product: '', asin: null })[0] === 'About your products')

// ── THE WINDOW AND THE PACE ──
check('the night run is the default: 11 PM for 6 hours, 500 a day at most', DEFAULT_START_HOUR === 23 && DEFAULT_WINDOW_HOURS === 6 && RECONNECT_MAX_PER_DAY === 500 && RECONNECT_DEFAULT_PER_DAY === 500)
const ny = 'America/New_York'
check('in the member’s own time', localMinutes(new Date('2026-12-11T04:30:00Z'), ny) === 23 * 60 + 30)
check('open from 11 PM for 6 hours, across midnight', inWindow(new Date('2026-12-11T04:30:00Z'), { timeZone: ny, startHour: 23, hours: 6 }).open && inWindow(new Date('2026-12-11T09:30:00Z'), { timeZone: ny, startHour: 23, hours: 6 }).open && !inWindow(new Date('2026-12-11T10:30:00Z'), { timeZone: ny, startHour: 23, hours: 6 }).open)
check('closed: how long until it opens', inWindow(new Date('2026-12-10T22:00:00Z'), { timeZone: ny, startHour: 23, hours: 6 }).opensIn === 360)
check('any time of day works too', inWindow(new Date('2026-12-10T15:00:00Z'), { timeZone: ny, startHour: 9, hours: 4 }).open && inWindow(new Date('2026-12-10T15:00:00Z'), { timeZone: ny, startHour: 9, hours: 4 }).minutesLeft === 180)
const times = Array.from({ length: 499 }, (_, i) => new Date(now.getTime() - i * 60_000).toISOString())
check('at most the day’s amount in any 24 hours', allowance(times, 500, now).left === 1 && allowance(times, 250, now).left === 0 && allowance([...times, new Date(now.getTime() - 25 * 3600_000).toISOString()], 500, now).sentToday === 499 && allowance([], 900, now).left === 500)
check('500 across 6 hours: about one every 43 seconds, a little uneven', gapSeconds({ left: 500, minutesLeft: 360, r: 0.5 }) === 43 && gapSeconds({ left: 500, minutesLeft: 360, r: 0 }) >= 34 && gapSeconds({ left: 500, minutesLeft: 360, r: 1 }) <= 52)
check('never two closer than 30 seconds, and it stretches to fill what is left of the window', gapSeconds({ left: 500, minutesLeft: 60, r: 0 }) === MIN_GAP_S && gapSeconds({ left: 100, minutesLeft: 360, r: 0.5 }) === 216)
check('how many days a list takes', nightsFor(1200, 500) === 3 && nightsFor(0, 500) === 0 && nightsFor(10, 5000) === 1)

// ── THE MESSAGE ──
const versions = [['Hi [[BRAND]], loved working on [[PRODUCT]].', 'I am taking new samples.'], ['Hello [[BRAND]] team!']]
check('versions take turns, each brand’s name and product filled in', JSON.stringify(messageFor(versions, 0, { brand: 'Alpha', product: 'Bag', asin: 'B00000000A' })) === JSON.stringify(['Hi Alpha, loved working on Bag.', 'I am taking new samples.']) && messageFor(versions, 1, { brand: 'Bravo', product: '', asin: 'x' })[0] === 'Hello Bravo team!' && messageFor(versions, 2, { brand: 'C', product: '', asin: 'x' })[0].startsWith('Hi C'))
check('a version with a problem says it', messageProblems(['']).length === 1 && messageProblems(['x'.repeat(951)]).some((p) => /950/.test(p)) && messageProblems(['A deal — now']).some((p) => /dash/.test(p)) && messageProblems(['only $20']).some((p) => /price/.test(p)) && messageProblems(['Hi [[NAME]]']).some((p) => /\[\[NAME\]\]/.test(p)) && messageProblems(['Hi [[BRAND]], [[PRODUCT]]']).length === 0)
check('a blank line starts a new chat message, four at most', JSON.stringify(splitMessage('one\n\ntwo\n\n\nthree')) === JSON.stringify(['one', 'two', 'three']) && splitMessage('a\n\nb\n\nc\n\nd\n\ne').length === 4)

// ── SCOUT 1.67.0 ──
const BG = read('extension/background.js'), CT = read('extension/content.js')
check('SCOUT reads the brand list Seb captured, read only, in the creator’s session', /fetch\('\/connect\/api\/brands', \{\s*method: 'GET', credentials: 'include'/.test(BG) && /b\.brandNameDisplayString/.test(BG) && /msg\.type === 'MVP_CC_BRANDS'/.test(BG))
check('and sends by brand id through the same path, finding a campaign with Amazon’s brand filter', /msg\.type === 'MVP_CC_SEND_BY_BRAND'/.test(BG) && /sendByAsinApi\('', msg\.message \|\| '', \[\], String\(msg\.gcorId \|\| ''\)\)/.test(BG) && /gcorIdList: \(!A && gcorId\) \? \[gcorId\] : null/.test(CT) && /'no-campaign-for-brand'/.test(CT))
check('SCOUT 1.67.0 is the release: manifest, MVP, the minimum, the news and the store notes', JSON.parse(read('extension/manifest.json')).version === '1.67.0' && SCOUT_LATEST_VERSION === '1.67.0' && SCOUT_CC_BRANDS_MIN_VERSION === '1.67.0' && !!SCOUT_RELEASES.find((r) => r.version === '1.67.0' && r.notes.every((n) => n.text.length <= 110)) && /Latest release: \*\*1\.67\.0\*\*/.test(read('extension/CHROME-WEB-STORE.md')))
check('an older SCOUT is said, and the list waits for it', /Needs SCOUT \$\{SCOUT_CC_BRANDS_MIN_VERSION\}/.test(read('components/campaigns/ReconnectBrands.tsx')))
check('brands by id need migration 488, said in words', /add column if not exists gcor_id text/.test(read('supabase/migrations/488_reconnect_brand_ids.sql')) && /alter column asin drop not null/.test(read('supabase/migrations/488_reconnect_brand_ids.sql')) && /migration 488/.test(read('app/api/cc/reconnect/route.ts')))

// ── THE ROUTE, THE PAGE, THE GATE ──
const R = read('app/api/cc/reconnect/route.ts')
check('Labs first: admin only', canUsePreview('cc_reconnect', 'admin') && !canUsePreview('cc_reconnect', 'pro'))
check('the route checks the window, the day’s amount and hands out one brand at a time', /inWindow\(now, \{ timeZone: run\.time_zone, startHour: run\.start_hour, hours: run\.window_hours \}\)/.test(R) && /allowance\(sent, run\.per_day, now\)/.test(R) && /\.eq\('state', 'queued'\)\.select\('id'\)/.test(R) && /lt\('leased_at'/.test(R))
check('a sent message is logged where Brand Hub and the 90 day skip read it', /from\('brand_messages'\)\.insert\(\{ user_id: ownerId, brand_name: t\.brand_name, direction: 'outbound', channel: 'cc'/.test(R) && /messaged_at: now\.toISOString\(\)/.test(R))
check('a version with a problem is refused, said in words', /messageProblems\(v\)/.test(R))
check('one run at a time', /A reconnect is already going\. Stop it first to start another\./.test(R))
const P = read('components/campaigns/ReconnectBrands.tsx')
check('the page says to leave Amazon alone and keep the computer awake, night by default', /don&rsquo;t open Amazon pages in this browser until the window ends/.test(P) && /Tonight at 11 PM \(recommended\)/.test(P) && /'Start now'/.test(P) && /'Pick a time'/.test(P) && /wakeLock/.test(P))
check('it sends through SCOUT’s own path (by campaign, else by brand id) and reports every brand', /requestSendByAsin\(n\.target\.asin/.test(P) && /requestSendByBrand\(String\(n\.target\.gcorId/.test(P) && /action: 'result', targetId: n\.target\.id, ok: r\.ok/.test(P))
check('five failures in a row pause the run and say why', /fails >= 5/.test(P) && /five brands in a row did not go/.test(P))
check('brands talked with lately on Amazon are read from the inbox first', /requestBrandChats\(\)/.test(P) && /talkedOf\(db, ownerId, inbox\)/.test(R))
check('the menu shows it to those let in', /href: '\/cc-reconnect', icon: null, label: 'Reconnect with brands', gate: canUsePreview\('cc_reconnect', effectiveTier\)/.test(read('components/layout/DashboardShellV2.tsx')) && existsSync('app/(dashboard)/cc-reconnect/page.tsx'))
check('the tables are a migration, safe to run twice', /create table if not exists public\.reconnect_runs/.test(read('supabase/migrations/487_reconnect_brands.sql')) && /create table if not exists public\.reconnect_targets/.test(read('supabase/migrations/487_reconnect_brands.sql')) && /check \(per_day between 1 and 500\)/.test(read('supabase/migrations/487_reconnect_brands.sql')))
check('no dashes in what members read', ![read('lib/reconnect.ts'), P].some((t) => /[–—]|\s-\s[A-Za-z]/.test(t.split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l) && /['"`>]/.test(l)).join('\n'))))

if (failures.length) { console.error(`reconnect: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('reconnect: one message per brand, three lists, the talked-with and don’t contact left out, a night window by default or any time, 500 a day at most, spread across the window, versions taking turns, every brand reported')
