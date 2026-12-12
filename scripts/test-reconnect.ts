// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// RECONNECT WITH BRANDS (lib/reconnect; Seb, 2026-12-10). One message per
// brand, never per campaign; the three lists; brands talked with lately and
// "don't contact" left out; the window (11 PM for 6 hours by default, or any
// time), at most 1,000 a day, never two closer than 30 seconds, spread across
// what is left of the window; the message versions taking turns; the page,
// the route and the Labs gate.

import { readFileSync, existsSync } from 'node:fs'
import {
  buildAudiences, chatAudience, brandKey, inWindow, allowance, gapSeconds, nightsFor, messageFor, messageProblems, splitMessage, localMinutes,
  RECONNECT_MAX_PER_DAY, RECONNECT_DEFAULT_PER_DAY, DEFAULT_WINDOW_HOURS, DEFAULT_START_HOUR, MIN_GAP_S, type CampaignLite,
  campaignBrands, brandRowsAsCampaigns, readSaid, amazonTotalOf, ASKS, ASK_WORDS, ASK_SAYS, DEFAULT_ASKS, READ_ON_VERSION,
  cleanSaved, savedName, SAVED_MAX, WINDOW_HOURS, hourWords, windowWords, roomAt, nextSendAt, windowFits, hoursFor, perDayIn,
} from '../lib/reconnect'
import { canUsePreview } from '../lib/labs-preview'
import { scoutAtLeast, SCOUT_LATEST_VERSION, SCOUT_CC_BRANDS_MIN_VERSION, SCOUT_RECONNECT_BACKGROUND_MIN_VERSION, SCOUT_CC_BRAND_READ_MIN_VERSION } from '../lib/scout-version'
import { pauseWords, hashKey, newRunnerKey, PAUSE_AFTER_FAILS } from '../lib/reconnect-server'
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
check('the night run is the default: 11 PM for 6 hours, 500 a day to start, 1,000 at most (Seb, 2026-12-12)', DEFAULT_START_HOUR === 23 && DEFAULT_WINDOW_HOURS === 6 && RECONNECT_MAX_PER_DAY === 1000 && RECONNECT_DEFAULT_PER_DAY === 500)
const ny = 'America/New_York'
check('in the member’s own time', localMinutes(new Date('2026-12-11T04:30:00Z'), ny) === 23 * 60 + 30)
check('open from 11 PM for 6 hours, across midnight', inWindow(new Date('2026-12-11T04:30:00Z'), { timeZone: ny, startHour: 23, hours: 6 }).open && inWindow(new Date('2026-12-11T09:30:00Z'), { timeZone: ny, startHour: 23, hours: 6 }).open && !inWindow(new Date('2026-12-11T10:30:00Z'), { timeZone: ny, startHour: 23, hours: 6 }).open)
check('closed: how long until it opens', inWindow(new Date('2026-12-10T22:00:00Z'), { timeZone: ny, startHour: 23, hours: 6 }).opensIn === 360)
check('any time of day works too', inWindow(new Date('2026-12-10T15:00:00Z'), { timeZone: ny, startHour: 9, hours: 4 }).open && inWindow(new Date('2026-12-10T15:00:00Z'), { timeZone: ny, startHour: 9, hours: 4 }).minutesLeft === 180)
const times = Array.from({ length: 499 }, (_, i) => new Date(now.getTime() - i * 60_000).toISOString())
check('at most the day’s amount in any 24 hours', allowance(times, 500, now).left === 1 && allowance(times, 250, now).left === 0 && allowance([...times, new Date(now.getTime() - 25 * 3600_000).toISOString()], 500, now).sentToday === 499 && allowance([], 900, now).left === 900 && allowance([], 5000, now).left === 1000)
check('500 across 6 hours: about one every 43 seconds, a little uneven', gapSeconds({ left: 500, minutesLeft: 360, r: 0.5 }) === 43 && gapSeconds({ left: 500, minutesLeft: 360, r: 0 }) >= 34 && gapSeconds({ left: 500, minutesLeft: 360, r: 1 }) <= 52)
check('never two closer than 30 seconds, and it stretches to fill what is left of the window', gapSeconds({ left: 500, minutesLeft: 60, r: 0 }) === MIN_GAP_S && gapSeconds({ left: 100, minutesLeft: 360, r: 0.5 }) === 216)
// ── YOUR OWN HOURS (Seb, 2026-12-11: "goes to work all day and leaves their computer on") ──
check('windows up to 12 hours, for a working day', WINDOW_HOURS.join(',') === '4,6,8,10,12')
check('the hours read as a range', windowWords(23, 6) === '11:00 PM to 5:00 AM' && windowWords(12, 4) === '12:00 PM to 4:00 PM' && windowWords(8, 10) === '8:00 AM to 6:00 PM' && hourWords(0) === '12:00 AM' && hourWords(24) === '12:00 AM')
{
  // Seb's day: 330 went out overnight from an earlier run, then a new run at 100 a day, 12 PM for 4 hours (UTC-4).
  const lp = 'America/Lower_Princes', at = new Date('2026-12-11T17:00:00Z')
  const night = Array.from({ length: 330 }, (_, i) => new Date(Date.parse('2026-12-11T04:00:00Z') + i * 54_000).toISOString())
  const room = roomAt(night, 100, at)
  check('earlier sends fill the day: room comes when enough are a day old', !!room && room.getTime() === Date.parse(night[230]) + 864e5 + 60_000 && roomAt(night, 500, at) === null)
  check('and the next brand waits for both the room and the window', nextSendAt({ now: at, sentAt: night, perDay: 100, timeZone: lp, startHour: 12, hours: 4 }).toISOString() === '2026-12-12T16:00:00.000Z')
  check('with room and the window open, the next brand goes now', nextSendAt({ now: at, sentAt: night, perDay: 500, timeZone: lp, startHour: 12, hours: 4 }).getTime() === at.getTime())
  check('with room but the window shut, at the top of the hour it opens', nextSendAt({ now: new Date('2026-12-11T21:20:30Z'), sentAt: [], perDay: 100, timeZone: lp, startHour: 12, hours: 4 }).toISOString() === '2026-12-12T16:00:00.000Z')
}
check('how many days a list takes', nightsFor(1200, 500) === 3 && nightsFor(0, 500) === 0 && nightsFor(10, 5000) === 1)
check('a window holds 120 brands an hour at most (30 seconds apart), so 1,000 a day needs 10 hours', windowFits(4) === 480 && windowFits(8) === 960 && windowFits(10) === 1200 && hoursFor(1000) === 10 && hoursFor(500) === 6 && hoursFor(100) === 4)
check('the days to finish count what the window holds, not only the amount picked', nightsFor(2000, 1000, 4) === 5 && nightsFor(2000, 1000, 12) === 2 && perDayIn(1000, 6) === 720 && perDayIn(300, 12) === 300)
check('the day’s amount in the last 24 hours reads the newest sends first', /\.gt\('sent_at', since\)\.order\('sent_at', \{ ascending: false \}\)\.limit\(1000\)/.test(read('lib/reconnect-server.ts')))

// ── THE MESSAGE ──
const versions = [['Hi [[BRAND]], loved working on [[PRODUCT]].', 'I am taking new samples.'], ['Hello [[BRAND]] team!']]
check('versions take turns, each brand’s name and product filled in', JSON.stringify(messageFor(versions, 0, { brand: 'Alpha', product: 'Bag', asin: 'B00000000A' })) === JSON.stringify(['Hi Alpha, loved working on Bag.', 'I am taking new samples.']) && messageFor(versions, 1, { brand: 'Bravo', product: '', asin: 'x' })[0] === 'Hello Bravo team!' && messageFor(versions, 2, { brand: 'C', product: '', asin: 'x' })[0].startsWith('Hi C'))
check('a version with a problem says it', messageProblems(['']).length === 1 && messageProblems(['x'.repeat(951)]).some((p) => /950/.test(p)) && messageProblems(['A deal — now']).some((p) => /dash/.test(p)) && messageProblems(['only $20']).some((p) => /price/.test(p)) && messageProblems(['Hi [[NAME]]']).some((p) => /\[\[NAME\]\]/.test(p)) && messageProblems(['Hi [[BRAND]], [[PRODUCT]]']).length === 0)
check('a blank line starts a new chat message, four at most', JSON.stringify(splitMessage('one\n\ntwo\n\n\nthree')) === JSON.stringify(['one', 'two', 'three']) && splitMessage('a\n\nb\n\nc\n\nd\n\ne').length === 4)

// ── SCOUT 1.67.0 ──
const BG = read('extension/background.js'), CT = read('extension/content.js')
check('SCOUT reads the brand list Seb captured, read only, in the creator’s session', /fetch\('\/connect\/api\/brands', \{\s*method: 'GET', credentials: 'include'/.test(BG) && /b\.brandNameDisplayString/.test(BG) && /msg\.type === 'MVP_CC_BRANDS'/.test(BG))
check('and sends by brand id through the same path, finding a campaign with Amazon’s brand filter', /msg\.type === 'MVP_CC_SEND_BY_BRAND'/.test(BG) && /sendByAsinApi\('', msg\.message \|\| '', \[\], String\(msg\.gcorId \|\| ''\)\)/.test(BG) && /gcorIdList: \(!A && gcorId\) \? \[gcorId\] : null/.test(CT) && /'no-campaign-for-brand'/.test(CT))
check('SCOUT 1.67.0 brought the brand list (later releases keep it): the minimum, the news and the store notes', SCOUT_CC_BRANDS_MIN_VERSION === '1.67.0' && JSON.parse(read('extension/manifest.json')).version === SCOUT_LATEST_VERSION && !!SCOUT_RELEASES.find((r) => r.version === '1.67.0' && r.notes.every((n) => n.text.length <= 110)) && /\*\*1\.67\.0\*\*/.test(read('extension/CHROME-WEB-STORE.md')))
check('an older SCOUT is said, and the list waits for it', /Needs SCOUT \$\{SCOUT_CC_BRANDS_MIN_VERSION\}/.test(read('components/campaigns/ReconnectBrands.tsx')))
check('brands by id need migration 488, said in words', /add column if not exists gcor_id text/.test(read('supabase/migrations/488_reconnect_brand_ids.sql')) && /alter column asin drop not null/.test(read('supabase/migrations/488_reconnect_brand_ids.sql')) && /migration 488/.test(read('app/api/cc/reconnect/route.ts')))

// ── SENT BY SCOUT WITH THE PAGE CLOSED (SCOUT 1.68.0) ──
const R = read('app/api/cc/reconnect/route.ts'), SV = read('lib/reconnect-server.ts')
const RR = read('app/api/cc/reconnect/runner/route.ts'), PG = read('components/campaigns/ReconnectBrands.tsx')
const k1 = newRunnerKey(), k2 = newRunnerKey()
check('SCOUT\u2019s key is random and only its hash is kept', k1 !== k2 && /^[A-Za-z0-9_-]{40,}$/.test(k1) && hashKey(k1).length === 64 && hashKey(k1) !== k1 && /runner_key_hash: hashKey\(key\)/.test(R) && !/runner_key: /.test(R))
check('the key opens one run: next and result, nothing else; stale, stopped or done means stop', /\.eq\('runner_key_hash', hashKey\(key\)\)/.test(RR) && /stop: true/.test(RR) && /r\.status === 'stopped' \|\| r\.status === 'done'/.test(RR) && /action === 'next'/.test(RR) && /action === 'result'/.test(RR) && !/from\('campaigns'\)/.test(RR) && (RR.match(/from\('integrations'\)/g) ?? []).length === 1 && /from\('integrations'\)\.select\('tier'\)\.eq\('user_id', r\.user_id\)/.test(RR))
check('a new key on every start and resume; stop takes it away', /if \(action === 'runner_key'\)/.test(R) && /action === 'resume'\) await handToScout\(\)/.test(PG) && /runner_key_hash: null/.test(R) && /requestReconnectAuto\(false\)/.test(PG))
check('five failures in a row pause the run on MVP\u2019s side with the reason, for SCOUT too', PAUSE_AFTER_FAILS === 5 && /paused_reason: words/.test(SV) && /Amazon looks signed out in Chrome/.test(pauseWords(['not-signed-in', 'x', 'y', 'z', 'w'])) && /the last: no-context-token/.test(pauseWords(['no-context-token'])))
check('SCOUT wakes itself, asks MVP, sends as a bulk message does, reports, sleeps until the next is due', /const RECONNECT_ALARM = 'mvp-reconnect'/.test(BG) && /\/api\/cc\/reconnect\/runner/.test(BG) && /reconnectWake\(Number\(n\.gapSeconds\) \|\| 45\)/.test(BG) && /sendByAsinApi\('', text, \[\], String\(n\.target\.gcorId \|\| ''\)\)/.test(BG) && /a\.name === RECONNECT_ALARM\) void reconnectTick\(\)/.test(BG) && /onStartup\.addListener\(\(\) => \{ void reconnectTick\(\) \}\)/.test(BG))
check('only MVP\u2019s own pages can hand SCOUT a run', /msg\.type === 'MVP_RECONNECT_AUTO'/.test(BG) && /if \(!LIFTOFF_ORIGINS\.test\(origin\)\) \{ sendResponse\(\{ ok: false, error: 'bad-origin' \}\)/.test(BG.slice(BG.indexOf("msg.type === 'MVP_RECONNECT_AUTO'"))))
check('the computer stays awake only while sending, and is let go while waiting', /chrome\.power\.requestKeepAwake\('system'\)/.test(BG) && /chrome\.power\.releaseKeepAwake\(\)/.test(BG) && JSON.parse(read('extension/manifest.json')).permissions.includes('power') && /New permission `power`/.test(read('extension/CHROME-WEB-STORE.md')))
check('SCOUT 1.68.0 is the release, and an older SCOUT leaves the page sending, said', scoutAtLeast(SCOUT_LATEST_VERSION, '1.68.0') && SCOUT_RECONNECT_BACKGROUND_MIN_VERSION === '1.68.0' && JSON.parse(read('extension/manifest.json')).version === SCOUT_LATEST_VERSION && !!SCOUT_RELEASES.find((r) => r.version === '1.68.0') && /if \(run\.status !== 'running' \|\| run\.runner === 'scout'\) return/.test(PG) && /SCOUT sends with this page closed/.test(PG))
check('the page says SCOUT is sending, when it last checked in and when it wakes next', /SCOUT is sending this in the background\. You can close this page\./.test(PG) && /SCOUT last checked in/.test(PG) && /It wakes next at/.test(PG))
check('sending with the page closed is migration 489, said in words', /add column if not exists runner_key_hash text/.test(read('supabase/migrations/489_reconnect_scout_runner.sql')) && /add column if not exists paused_reason text/.test(read('supabase/migrations/489_reconnect_scout_runner.sql')) && /migration 489/.test(R))

// ── THE ROUTE, THE PAGE, THE GATE ──
check('open to Pro (Seb, 2026-12-11), not to the free tier', canUsePreview('cc_reconnect', 'admin') && canUsePreview('cc_reconnect', 'pro') && !canUsePreview('cc_reconnect', 'free'))
check('the window, the day’s amount and one brand at a time, decided on MVP’s side for the page and SCOUT alike', /inWindow\(now, \{ timeZone: run\.time_zone, startHour: run\.start_hour, hours: run\.window_hours \}\)/.test(SV) && /allowance\(sent, run\.per_day, now\)/.test(SV) && /\.eq\('state', 'queued'\)\.select\('id'\)/.test(SV) && /lt\('leased_at'/.test(SV) && /nextBrand\(db, run as unknown as RunRow, now\)/.test(R))
check('a sent message is logged where Brand Hub and the 90 day skip read it', /from\('brand_messages'\)\.insert\(\{ user_id: run\.user_id, brand_name: t\.brand_name, direction: 'outbound', channel: 'cc'/.test(SV) && /messaged_at: now\.toISOString\(\)/.test(SV))
check('a version with a problem is refused, said in words', /messageProblems\(v\)/.test(R))
check('one run at a time', /A reconnect is already going\. Stop it first to start another\./.test(R))
const P = read('components/campaigns/ReconnectBrands.tsx')
check('the page says to leave Amazon alone and keep the computer awake, night by default', /don&rsquo;t open Amazon pages in this browser until the window ends/.test(P) && /Tonight at 11 PM \(recommended\)/.test(P) && /'Start now'/.test(P) && /'Pick my hours'/.test(P) && /wakeLock/.test(P))
check('the hours, the day’s amount and the time zone change on a running reconnect, checked, for the member’s own run', /action === 'schedule'/.test(R) && /run\.status !== 'running' && run\.status !== 'paused'/.test(R) && /\(WINDOW_HOURS as readonly number\[\]\)\.includes\(Number\(body\.hours\)\) \? Number\(body\.hours\) : run\.window_hours/.test(R) && /new Intl\.DateTimeFormat\('en-US', \{ timeZone: body\.timeZone \}\)/.test(R) && /update\(\{ per_day: perDay, window_hours: hours, start_hour: startHour, time_zone: timeZone, updated_at: now\.toISOString\(\) \}\)\.eq\('id', run\.id\)\.eq\('user_id', ownerId\)/.test(R))
check('the page shows when the next brand goes, and says when earlier sends fill the day', /nextAt: nextSendAt\(/.test(R) && /roomAt: roomAt\(sent, run!\.per_day, now\)/.test(R) && /every reconnect counts, earlier ones too/.test(P) && /The next brand goes \{nextWords\}/.test(P))
check('more a day than the window holds is said, with the hours that fit it, when starting and when changing hours', (P.match(/<TooMany perDay=\{/g) || []).length === 2 && /pick \$\{need\} hours or more/.test(P) && /useState\(RECONNECT_DEFAULT_PER_DAY\)/.test(P) && /max=\{RECONNECT_MAX_PER_DAY\}/.test(P))
check('up to 1,000 a day is a migration, safe to run twice, and a database without it says so', /drop constraint if exists reconnect_runs_per_day_check/.test(read('supabase/migrations/492_reconnect_1000_a_day.sql')) && /check \(per_day between 1 and 1000\)/.test(read('supabase/migrations/492_reconnect_1000_a_day.sql')) && (R.match(/overDaySql\((re|se)\)/g) || []).length === 2 && /migration 492/.test(R))
check('Change hours saves, and SCOUT asks again at once', /Change hours/.test(P) && /action: 'schedule', perDay: ePer, hours: eHours, startHour: eStart/.test(P) && /if \(run\.status === 'running' && scoutRuns\) await handToScout\(\)/.test(P))
check('it sends through SCOUT’s own path (by campaign, else by brand id) and reports every brand', /requestSendByAsin\(n\.target\.asin/.test(P) && /requestSendByBrand\(String\(n\.target\.gcorId/.test(P) && /action: 'result', targetId: n\.target\.id, ok: r\.ok/.test(P))
check('five failures in a row pause the run and say why', /fails >= 5/.test(P) && /five brands in a row did not go/.test(P))
check('brands talked with lately on Amazon are read from the inbox first', /requestBrandChats\(\)/.test(P) && /talkedOf\(db, ownerId, inbox\)/.test(R))
check('the menu shows it to those let in', /href: '\/cc-reconnect', icon: null, label: 'Reconnect with brands', gate: canUsePreview\('cc_reconnect', effectiveTier\)/.test(read('components/layout/DashboardShellV2.tsx')) && existsSync('app/(dashboard)/cc-reconnect/page.tsx'))
check('the tables are a migration, safe to run twice', /create table if not exists public\.reconnect_runs/.test(read('supabase/migrations/487_reconnect_brands.sql')) && /create table if not exists public\.reconnect_targets/.test(read('supabase/migrations/487_reconnect_brands.sql')) && /check \(per_day between 1 and 500\)/.test(read('supabase/migrations/487_reconnect_brands.sql')))
check('no dashes in what members read', ![read('lib/reconnect.ts'), P].some((t) => /[–—]|\s-\s[A-Za-z]/.test(t.split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l) && /['"`>]/.test(l)).join('\n'))))


// ── UPDATE BRAND LIST (Seb, 2026-12-10: "it hasn't really scouted all of the brands") ──
{
  const rows = campaignBrands([
    { campaignId: 'c1', asin: '', brand: 'Acme Home', name: 'Mop' },
    { campaignId: 'c2', asin: 'b00000000a', brand: ' acme   home ', name: 'Bucket' },
    { campaignId: 'c3', asin: 'B00000000B', brand: 'Zed', name: 'Lamp' },
    { campaignId: 'c4', asin: 'B00000000C', brand: '', name: 'No brand' },
  ])
  check('one row per brand, the campaign with an ASIN wins, a nameless brand is dropped',
    rows.length === 2 && rows.find((r) => r.brand_key === brandKey('Acme Home'))?.asin === 'B00000000A' && rows.find((r) => r.brand_key === brandKey('Acme Home'))?.cc_campaign_id === 'c2')
  const held: CampaignLite[] = [{ asin: 'B00000000Z', brand_name: 'Acme Home', cc_campaign_id: 'h1', product_title: 'Held', accepted_at: '2026-01-01T00:00:00.000Z', amazon_joined_at: null, messaged_at: null, ends_at: null }]
  const aud = buildAudiences([...held, ...brandRowsAsCampaigns(rows.map((r) => ({ ...r, seen_at: '2026-12-10T00:00:00.000Z' })))], { now: new Date('2026-12-10T12:00:00Z') })
  check('read brands count as accepted, merged with the campaigns MVP holds, once each', aud.accepted.length === 2 && aud.never.length === 2)
  const base = { campaigns_read: 6000, amazon_total: 211353, brands: 2400, updated_at: null }
  check('the page says how far the read got, out of what Amazon lists', /SCOUT has read 6,000 of the 211,353 Amazon lists accepted campaigns: 2,400 brands\. Update brand list carries on from there\./.test(readSaid({ ...base, status: 'partial', next_token: 'x' })))
  check('a SCOUT that cannot carry on says which one can', new RegExp(`SCOUT ${READ_ON_VERSION.replace(/\./g, '\\.')} or newer reads the rest`).test(readSaid({ ...base, status: 'partial' }, false)) && READ_ON_VERSION === SCOUT_CC_BRAND_READ_MIN_VERSION)
  // Seb, 2026-12-10: "not loading all of my campaigns". SCOUT 1.69.0 read 4,500 and the page said
  // "4,500 of the 4,500 Amazon lists" and blamed an older SCOUT: the count was SCOUT's own.
  check('a read that lost its place never blames the SCOUT that can carry on', /Amazon has more, but this read did not keep its place, so Update brand list starts again from the first campaign/.test(readSaid({ ...base, status: 'partial' }, true)) && !/or newer reads the rest/.test(readSaid({ ...base, status: 'partial' }, true)) && !/or newer reads the rest/.test(readSaid({ ...base, status: 'partial' })))
  check('SCOUT counting its own part is not Amazon\'s total', amazonTotalOf(4500, { part: 4500, readSoFar: 4500, more: true }) === null)
  check('nor on a later part', amazonTotalOf(4500, { part: 4500, readSoFar: 9000, more: true }) === null)
  check('a count below what was read is not Amazon\'s', amazonTotalOf(3000, { part: 1500, readSoFar: 6000, more: false }) === null)
  check('Amazon\'s real count is kept', amazonTotalOf(211353, { part: 4500, readSoFar: 4500, more: true }) === 211353)
  check('the whole list in one part: its count stands', amazonTotalOf(2100, { part: 2100, readSoFar: 2100, more: false }) === 2100)
  check('no count, no total', amazonTotalOf(undefined, { part: 30, readSoFar: 30, more: true }) === null && amazonTotalOf(null, { part: 30, readSoFar: 30, more: true }) === null && amazonTotalOf(0, { part: 30, readSoFar: 30, more: false }) === null)
  check('done, stuck and never read are each said', /That is all of them/.test(readSaid({ ...base, status: 'done' })) && /Amazon started over/.test(readSaid({ ...base, status: 'stuck' })) && /has not read your accepted campaigns/.test(readSaid(null)))
  const RT = read('app/api/cc/reconnect/route.ts')
  check('each part is saved one row per brand, and a read Amazon restarted is stopped, said', /action === 'brands_save'/.test(RT) && /from\('reconnect_brands'\)\.upsert\(rows\.slice\(i, i \+ 500\), \{ onConflict: 'user_id,brand_key' \}\)/.test(RT) && /Amazon started over from the first campaign instead of carrying on/.test(RT))
  check('the counts follow the skip picked and the Amazon chats, as Start does', /if \(action === 'counts'\) \{/.test(RT) && /const aud = buildAudiences\(all\.rows, \{ now, skipDays, talked, blocked \}\)/.test(RT) && /void api\(\{ action: 'counts', skipDays, inbox: inboxOut, /.test(read('components/campaigns/ReconnectBrands.tsx')) && /\}, \[skipDays, inbox, inboxOut, msgBrands, st\.counts\]\)/.test(read('components/campaigns/ReconnectBrands.tsx')))
  check('the page says what talked with means and how many Amazon chats were read', /Talked with means MVP has a message to that brand/.test(read('components/campaigns/ReconnectBrands.tsx')) && /among the \$\{inbox\.length\.toLocaleString\(\)\} /.test(read('components/campaigns/ReconnectBrands.tsx')))
  check('a short Amazon Messages list is said, not called every brand', /const talkedEver = new Set\(\[\.\.\.talked\.keys\(\), /.test(RT) && /so this is only part of your Messages/.test(read('components/campaigns/ReconnectBrands.tsx')))
  // SAVED MESSAGES (Seb, 2026-12-11: "save up to 5 different messages")
  check('a saved message keeps its versions, trimmed, the empty ones out, five at most', JSON.stringify(cleanSaved(['  Hi [[BRAND]]\r\n\nSecond  ', '', '   ', 'Two', 'Three', 'Four', 'Five', 'Six'])) === JSON.stringify(['Hi [[BRAND]]\n\nSecond', 'Two', 'Three', 'Four', 'Five']) && cleanSaved('nope').length === 0)
  check('a saved message is named by the member, or by its opening words', savedName('  My  holiday hello ', ['x']) === 'My holiday hello' && savedName('', ['Hi [[BRAND]], short one']) === 'Hi [[BRAND]], short one' && /\u2026$/.test(savedName('', ['Hi [[BRAND]], we are back creating content and would love to see where we can help'])) && savedName('', ['Hi [[BRAND]], we are back creating content and would love to see where we can help']).length <= 49 && savedName('', []) === 'Saved message' && SAVED_MAX === 5)
  check('saving keeps five at most, saves over its own message only, and deletes only its own', /if \(before\.length >= SAVED_MAX\) return NextResponse\.json\(\{ error: `You have \$\{SAVED_MAX\} saved messages\. Delete one to save another\.`/.test(RT) && /if \(id && before\.some\(\(s\) => s\.id === id\)\)/.test(RT) && /\.update\(\{ name, versions, updated_at: now\.toISOString\(\) \}\)\.eq\('id', id\)\.eq\('user_id', ownerId\)/.test(RT) && /\.from\('reconnect_saved_messages'\)\.delete\(\)\.eq\('id', id\)\.eq\('user_id', ownerId\)/.test(RT) && /saved: await savedOf\(db, ownerId\),/.test(RT))
  {
    const SQL = read('supabase/migrations/491_reconnect_saved_messages.sql')
    check('migration 491 makes the saved messages table, safe to run twice, behind row security', /create table if not exists public\.reconnect_saved_messages/.test(SQL) && /create index if not exists/.test(SQL) && /enable row level security/.test(SQL) && /on delete cascade/.test(SQL))
    const P2 = read('components/campaigns/ReconnectBrands.tsx')
    check('the page saves, puts a saved message back in the boxes, saves over it, and deletes after asking', /action: 'save_message', versions, name: saveName/.test(P2) && /setVersions\(m\.versions\.length \? \[\.\.\.m\.versions\] : \[''\]\)/.test(P2) && /Save over &ldquo;\{editing\.name\}&rdquo;/.test(P2) && /window\.confirm\(`Delete the saved message/.test(P2) && /\{SAVED_MAX\} saved: delete one to save another\./.test(P2))
    check('a message typed in the boxes is not lost to a saved one without asking', /if \(current\.length && !\(saved \?\? \[\]\)\.some\(sameAs\) && !window\.confirm\(/.test(P2))
  }
  check('every plan that is Pro gets in, and no other', ['pro', 'admin'].every((t) => canUsePreview('cc_reconnect', t)) && ['trial', 'creator', 'studio', 'amazon', 'free'].every((t) => !canUsePreview('cc_reconnect', t)))
  {
    const RU = read('app/api/cc/reconnect/runner/route.ts')
    check('the overnight sender stops a run whose member left Pro, and only on a plan read for sure', /if \(!planErr && plan && !canUsePreview\('cc_reconnect', String\(plan\.tier \|\| ''\)\)\)/.test(RU) && /paused_reason: 'Paused: Reconnect with brands is part of Pro\.', runner_key_hash: null/.test(RU) && /stop: true, error: 'Reconnect with brands is part of Pro\.'/.test(RU))
  }
  check('the lists and a run use the read brands too', (RT.match(/await allRowsOf\(db, ownerId\)/g) ?? []).length === 3 && /brandRead: await readOf\(db, ownerId, all\.read\.length\)/.test(RT))
  check('the brand list is migration 490, safe to run twice', /create table if not exists public\.reconnect_brands/.test(read('supabase/migrations/490_reconnect_brand_list.sql')) && /create table if not exists public\.reconnect_brand_reads/.test(read('supabase/migrations/490_reconnect_brand_list.sql')) && /migration 490/.test(RT))
  const PP = read('components/campaigns/ReconnectBrands.tsx')
  check('the save takes Amazon\'s count only', /amazonTotalOf\(body\.total, \{ part: partCampaigns, readSoFar: read, more: !!\(nextToken \|\| nextPage\) \|\| body\.hasMore === true \}\) \?\? kept/.test(RT))
  check('the page tells readSaid whether this SCOUT carries on', /readSaid\(read, carries\)/.test(PP) && /setCarries\(s\.installed \? scoutAtLeast\(s\.version, SCOUT_CC_BRAND_READ_MIN_VERSION\) : undefined\)/.test(PP))
  check('the page has Update brand list, reads Messages again, and can stop after a part', /Update brand list\n/.test(PP) && /await readMessages\(false\)/.test(PP) && /Stop after this part/.test(PP) && /stopRead\.current = true/.test(PP))
  check('SCOUT 1.69.0 carries on part by part; an older SCOUT reads the first part and says so', /scoutAtLeast\(s\.version, SCOUT_CC_BRAND_READ_MIN_VERSION\)/.test(PP) && /requestCcBrandRead\(\{ startToken: token, startPage: page \}\)/.test(PP) && /requestMyCcCampaigns\(\{ maxPages: 55 \}\)/.test(PP) && /This SCOUT reads the first part only/.test(PP))
  check('SCOUT reads a part from where the last stopped, with a pause, and says where the next starts', /msg\.type === 'MVP_CC_BRAND_READ'/.test(BG) && /startToken: \(params && params\.startToken\) \|\| null/.test(BG) && /let first = await runPage\(v, startPage, startToken\)/.test(BG) && /diag\.nextToken = \(!ended && lastPageFull && nextToken\) \|\| null/.test(BG) && /if \(opts\.pauseMs\) await new Promise/.test(BG))
  check('SCOUT 1.69.0 is out with a note', scoutAtLeast(SCOUT_LATEST_VERSION, '1.69.0') && SCOUT_CC_BRAND_READ_MIN_VERSION === '1.69.0' && !!SCOUT_RELEASES.find((r) => r.version === '1.69.0'))
}

// ── A RECONNECT IS A GENERAL HELLO (Seb, 2026-12-10: "you're just rekindling something that might have never existed") ──
{
  check('the options include back creating content, helping the brand and Amazon and YouTube', ['back', 'help', 'platforms', 'product'].every((a) => (ASKS as readonly string[]).includes(a)) && Object.keys(ASK_SAYS).length === ASKS.length && Object.keys(ASK_WORDS).length === ASKS.length)
  check('by default it says hello, offers help and collaborations, and names no product', JSON.stringify(DEFAULT_ASKS) === JSON.stringify(['back', 'help', 'collabs']))
  const RT = read('app/api/cc/reconnect/route.ts')
  check('the writer never claims past work, and names a product only when ticked', /never say or suggest that you worked together before, loved working with them or enjoyed their products/.test(RT) && /asks\.includes\('product'\) \? 'name \[\[PRODUCT\]\] once, neutrally/.test(RT) && /never mention \[\[PRODUCT\]\] or any specific product/.test(RT) && /at most three categories/.test(RT))
  const PP = read('components/campaigns/ReconnectBrands.tsx')
  check('the page example and help text say hello, not thank you', !/loved working with you on/.test(PP) && /we are back creating content and would love to see where we can help your brand/.test(PP) && /no &ldquo;we loved working with you&rdquo;/.test(PP))
}

if (failures.length) { console.error(`reconnect: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
// Seb, 2026-12-11: "taking too long to write message".
{
  const RW = read('app/api/cc/reconnect/route.ts'), PW = read('components/campaigns/ReconnectBrands.tsx')
  check('the three versions are written side by side, one short call each, each opening its own way', /await Promise\.all\(OPENINGS\.map\(\(opening\) => one\(opening, WRITER_MODEL, WRITE_MS\)/.test(RW) && /max_tokens: 400/.test(RW) && (RW.match(/^  'Open with /gm) || []).length === 3)
  check('a version that fails or is slow is written again on the quicker model, inside the route’s time', /\.catch\(\(\) => one\(opening, QUICK_MODEL, QUICK_MS\)\)/.test(RW) && /maxRetries: 0/.test(RW) && /const WRITE_MS = 25_000/.test(RW) && /const QUICK_MS = 15_000/.test(RW) && /export const maxDuration = 60/.test(RW))
  check('what came back is shown; nothing at all says why', /const versions = \[\.\.\.new Set\(got\.filter\(Boolean\)\)\]/.test(RW) && /MVP could not write the message \(\$\{why\[0\] \|\| 'no answer'\}\)/.test(RW))
  check('the page counts the seconds, stops after a minute and says so beside the button, and never spins forever', /Writing three versions, \$\{writeSecs\} s/.test(PW) && /const WRITE_WAIT_MS = 60_000/.test(PW) && /api\(\{ action: 'draft', asks, note \}, WRITE_WAIT_MS\)/.test(PW) && /did not answer within a minute, so it was stopped/.test(PW) && /\} finally \{\n\s+clearInterval\(tick\)\n\s+setWriting\(false\)/.test(PW) && /\{writeSaid && <p/.test(PW))
  check('fewer than three back is said, not hidden', /MVP wrote \$\{j\.versions\.length\} of the three versions this time/.test(PW))
}
console.log('reconnect: one message per brand, three lists, the talked-with and don’t contact left out, a night window by default or any time, 1,000 a day at most, spread across the window, versions taking turns, every brand reported')
