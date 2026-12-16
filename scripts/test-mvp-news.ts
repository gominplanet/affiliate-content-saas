// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHAT'S NEW IN MVP, ONCE A DAY (lib/whats-new, components/dashboard/MvpNews;
// Seb, 2026-10-17: "we need to have this pop up for anyone using MVP once a
// day when they use the tools.. list the new things we offer or have updated
// from the past 7 days ... with the updates on the left.. and the latest
// youtube videos on the right.. with the Join Trybe button link (with our
// affiliate), with the Subscribe button for youtube channel and join MVP's
// facebook group").
//
// What it holds: every entry is dated and only the last 7 days show; a member
// sees only what their plan has; it opens by itself once a day when there is
// news, and whenever SCOUT has news not yet seen; one card, so the SCOUT news
// and the daily news never stack; the three buttons and MVP's referral link.
import { VIDEO_EDITING_OFF } from '../lib/video-editing'
import { readFileSync } from 'node:fs'
import { WHATS_NEW, recentNews, NEWS_DAYS, opensToday, newsGateOpen } from '../lib/whats-new'
import { PREVIEW_FEATURES, previewOpenToPro, EDITING_FEATURES } from '../lib/labs-preview'

const fails: string[] = []
const check = (name: string, ok: boolean | undefined, detail?: unknown) => { if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (f: string) => readFileSync(f, 'utf8')

// ── The entries ──
check('every entry has a real date, a title and words, no dashes, no year in the copy', WHATS_NEW.every(u => /^\d{4}-\d\d-\d\d$/.test(u.date) && Number.isFinite(Date.parse(u.date)) && u.title.length > 5 && u.desc.length > 20 && !/[–—]| - /.test(u.title + u.desc) && !/\b20\d\d\b/.test(u.title + u.desc)))
const at = (s: string) => new Date(s)
check(`the last ${NEWS_DAYS} days only`, NEWS_DAYS === 7 && recentNews('admin', at('2026-10-17T12:00:00Z')).length === WHATS_NEW.filter(u => u.date >= '2026-10-10' && u.date <= '2026-10-18').length && recentNews('pro', at('2026-10-30T12:00:00Z')).every(u => u.date >= '2026-10-23'))
check('never an entry dated ahead of today (a day of grace for time zones)', recentNews('admin', at('2026-10-17T12:00:00Z')).every(u => u.date <= '2026-10-18'))
// Every account has the new look since 2026-11-07 (Seb: "make the new look the normal mvp"), so its news is for everyone.
check('the new look is news for every account the week it opens, a free one too', ['pro', 'studio', 'creator', 'trial'].every(t => recentNews(t, at('2026-11-03T15:00:00Z')).some(u => u.gate === 'new_look')))
const pro = recentNews('pro', at('2026-10-17T12:00:00Z'))
check('newest first', pro.every((u, i) => i === 0 || pro[i - 1].date >= u.date))
// TRYBE MVP Free (2026-11-19): no plan and the legacy plans have TRYBE too, so
// every account sees its news; the gate still follows lib/labs-preview trybeAccess.
check('every account has TRYBE, so every account sees TRYBE news', ['trial', 'creator', 'studio', 'pro'].every(t => recentNews(t, at('2026-10-17T12:00:00Z')).some(u => u.gate === 'trybe')) && /if \(gate === 'trybe'\) return trybeAccess\(tier\) !== 'none'/.test(readFileSync('lib/whats-new.ts', 'utf8')))
check('Drop is news for Pro now that Pro has Drop', WHATS_NEW.some(u => u.gate === 'drop') && pro.some(u => u.gate === 'drop'))
// The gate still hides a feature the owner is testing. Read from the switches
// rather than naming one, so graduating it does not quietly turn this off.
const adminOnly = PREVIEW_FEATURES.filter(f => !previewOpenToPro(f))
// An editing feature is news for no one while video editing is switched off (lib/video-editing).
check('a feature still admin only is news for the owner and nothing for Pro; an editing one is news for no one while editing is off',
  adminOnly.length > 0 && adminOnly.every(f => !newsGateOpen(f, 'pro') && newsGateOpen(f, 'admin') !== (VIDEO_EDITING_OFF && EDITING_FEATURES.has(f))), adminOnly)

// ── When it opens ──
const POP = read('components/dashboard/MvpNews.tsx')
check('once a day when there is news', opensToday({ today: '2026-10-17', shownDay: null, updates: 5, scout: false, force: false }) && !opensToday({ today: '2026-10-17', shownDay: '2026-10-17', updates: 5, scout: false, force: false }) && opensToday({ today: '2026-10-18', shownDay: '2026-10-17', updates: 5, scout: false, force: false }))
check('no news, no card', !opensToday({ today: '2026-10-17', shownDay: null, updates: 0, scout: false, force: false }))
// A NEW ENTRY THE SAME DAY (Seb, 2026-10-23: Instagram Auto-DM "for all users to see").
check('an entry they have not seen opens it again the same day', opensToday({ today: '2026-10-23', shownDay: '2026-10-23', updates: 5, scout: false, force: false, newest: '2026-10-23:B', newestSeen: '2026-10-23:A' }))
check('and so does one when nothing was kept yet', opensToday({ today: '2026-10-23', shownDay: '2026-10-23', updates: 5, scout: false, force: false, newest: '2026-10-23:B', newestSeen: null }))
check('the newest seen does not open it twice', !opensToday({ today: '2026-10-23', shownDay: '2026-10-23', updates: 5, scout: false, force: false, newest: '2026-10-23:B', newestSeen: '2026-10-23:B' }))
check('the card keeps the newest it showed', /localSet\(NEWEST_KEY, newest\)/.test(readFileSync('components/dashboard/MvpNews.tsx', 'utf8')))
{
  const dm = WHATS_NEW.find(u => u.gate === 'instagram_dm')
  check('Instagram Auto-DM is news for Pro, at the top', !!dm && dm.date === '2026-10-23' && recentNews('pro', at('2026-10-23T18:00:00Z'))[0]?.gate === 'instagram_dm')
  check('and nothing for a plan that cannot post to Instagram', !recentNews(null, at('2026-10-23T18:00:00Z')).some(u => u.gate === 'instagram_dm'))
  check('its link goes to the Auto-DM page', dm?.href === '/instagram-dm')
}
check('SCOUT news not yet seen opens it even after the day’s card', opensToday({ today: '2026-10-17', shownDay: '2026-10-17', updates: 0, scout: true, force: false }))
check('?whatsnew opens it any time', opensToday({ today: '2026-10-17', shownDay: '2026-10-17', updates: 0, scout: false, force: true }) && /const FORCE_PARAMS = \['whatsnew', 'scoutnews'\]/.test(POP))
check('opening counts as the day’s, and Got it records the SCOUT release too', /setOpen\(true\)\s*\/\/[^\n]*\n\s*localSet\(DAY_KEY, today\)/.test(POP) && /localSet\(DAY_KEY, localDay\(\)\)\s*if \(plan\) \{ localSet\(SEEN_KEY, plan\.seenTo\)/.test(POP))
check('the day is the member’s own day', /d\.getFullYear\(\)\}-\$\{String\(d\.getMonth\(\) \+ 1\)/.test(read('lib/whats-new.ts')))

// ── What it shows ──
check('updates on the left, SCOUT news on top of them, videos on the right', /md:grid-cols-\[1\.05fr_1fr\]/.test(POP) && POP.indexOf('{plan && scoutWords && (') < POP.indexOf('{updates.map(') && POP.indexOf('{updates.map(') < POP.indexOf('Latest from MVP Affiliate'))
check('the updates list scrolls by itself so the videos stay in view', /md:max-h-\[64vh\] md:overflow-y-auto/.test(POP))
check('Join TRYBE goes through MVP’s referral link, marked sponsored', /export const TRYBE_JOIN_URL = 'https:\/\/jointrybe\.com\/r\/HTLEJE47'/.test(POP) && /href=\{TRYBE_JOIN_URL\} target="_blank" rel="sponsored noopener noreferrer"/.test(POP) && /'https:\/\/jointrybe\.com\/r\/HTLEJE47'/.test(read('components/labs/TrybeOutreach.tsx')))
check('Subscribe on YouTube and Join the Facebook group', /href=\{MVP_SUBSCRIBE_URL\}/.test(POP) && /href=\{FACEBOOK_GROUP_URL\}/.test(POP) && /Subscribe on YouTube/.test(POP) && /Join the Facebook group/.test(POP))
check('each update opens its page', /<Link key=\{i\} href=\{u\.href\} onClick=\{gotIt\}/.test(POP))
const PILL = read('components/dashboard/WhatsNewCard.tsx')
check('the What’s new pill opens this card, and no longer opens a card of its own', /window\.dispatchEvent\(new Event\(OPEN_EVENT\)\)/.test(PILL) && !/createPortal|RELEASE_ID|localStorage/.test(PILL) && /window\.addEventListener\(OPEN_EVENT, onOpen\)/.test(POP))
check('one card on every dashboard page, by the plan being looked at', /<MvpNews tier=\{String\(effectiveTier\)\} \/>/.test(read('components/layout/DashboardShellV2.tsx')) && !/ScoutNewsPopup/.test(read('components/layout/DashboardShellV2.tsx')))
const words = (POP.match(/>[^<>{}\n]{3,}</g) || []).join(' ') + (POP.match(/'[^'\n]{12,}'/g) || []).join(' ') + (POP.match(/`[^`\n]{12,}`/g) || []).join(' ')
check('the words on the card have no dashes', !/[–—]| - /.test(words))

// Seb, 2026-10-19: "we also need a get scout button on the top left of this
// window inside the orangey box". In the box's top row, whatever SCOUT's state.
{
  const box = POP.slice(POP.indexOf('{plan && scoutWords && ('), POP.indexOf('{updates.map('))
  check('the SCOUT box has Get SCOUT in its top row, for every member who sees it',
    /\{scoutWords\.title\}<\/p>\s*<a href=\{SCOUT_STORE_LISTING_URL\}[^>]*className="ml-auto[^"]*"[^>]*>\s*Get SCOUT/.test(box) && !/plan\.mode !== 'updated' && \(/.test(box))
}

if (fails.length) { console.error('mvp-news failed:\n - ' + fails.join('\n - ')); process.exit(1) }
console.log('✅ mvp-news: once a day, the last 7 days of updates for this plan on the left and the latest videos on the right, with Join TRYBE, Subscribe and the Facebook group')
