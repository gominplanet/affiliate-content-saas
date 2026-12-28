// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE MVP Free (Seb, 2026-11-19: "the search brand, definitely super important
// to be able to search and request ... Send their automatic message, not
// necessarily AI message", and upload, earnings, the Top 100 and brand
// scripts, "I know it costs AI, but let's see how we can manage that").

import { PLUS_LOCKS } from '../lib/trybe-upsell'
import { readFileSync } from 'node:fs'
import { WORKING_PLUS_PARTS, templateRequest, uploadNoteTemplate, freeAllows, freeLeftWords, freeScriptsTitle, freeScriptsLine, monthStartUtc, FREE_TABS, FREE_ACTIONS, FREE_CAPPED, FREE_DAILY_SENDS, FREE_SCRIPTS_MONTHLY, TRYBE_FREE_LIVE, TRYBE_FREE_LANDING, TRYBE_FREE_SIGNUP, trybeDomainTarget, TRYBE_SALES_PAGE } from '../lib/trybe-free'
import { trybeAccess } from '../lib/labs-preview'
import { isExistingAccount, friendlyAuthError } from '../lib/auth-error'
import { paidAllows, TRYBE_PLAN_INCLUDES } from '../lib/trybe-plan'
import { searchApp } from '../lib/app-search-index'
import { lockAllBut, freeOpenPath, proLockedBody, lockedPageAt } from '../lib/pro-locked-nav'

const failures: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) failures.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')

// 1. Who gets it
// LIVE (Seb, 2026-11-19: "ok go live")
check('live: an account with no plan gets TRYBE MVP Free', (TRYBE_FREE_LIVE as boolean) === true && trybeAccess('trial') === 'free' && trybeAccess(null) === 'free')
check('the legacy Creator and Studio plans get TRYBE MVP Free too (Seb: "give them free trybe too")', trybeAccess('creator') === 'free' && trybeAccess('studio') === 'free')
check('an admin viewing as Free sees TRYBE MVP Free', trybeAccess('trial', { adminPreview: true }) === 'free')
check('Pro keeps all of it, the Amazon plan its preview', trybeAccess('pro') === 'full' && trybeAccess('admin') === 'full' && trybeAccess('amazon') === 'preview' && trybeAccess('amazon', { adminPreview: true }) === 'preview')

// 2. What is open
for (const t of ['find', 'top100', 'queue', 'sent', 'inbox', 'upload', 'create', 'analytics', 'brands', 'submissions', 'week', 'home', 'deadlines', 'invites']) check(`the ${t} tab is open`, FREE_TABS.includes(t))
for (const t of ['stars', 'changes']) check(`the ${t} tab shows what Pro adds`, !FREE_TABS.includes(t))
// Seb, 2026-12-19 ("yes go"): What's working opens, the whole tab on Plus and Pro, its Top creators on Free.
{
  const work = read('components/labs/TrybeWorking.tsx')
  const outreach = read('components/labs/TrybeOutreach.tsx')
  check('the working tab opens on TRYBE MVP Free and Plus', FREE_TABS.includes('working'))
  check('the brand read What\u2019s working needs is open on Free and Plus (a read, no AI)', freeAllows('brands_brief').ok && paidAllows('brands_brief').ok && FREE_ACTIONS.has('top_lines') && FREE_ACTIONS.has('meta_gallery') && FREE_ACTIONS.has('hook_library'))
  check('Free gets Top creators only, Plus and Pro the whole tab', /part=\{free && !paid \? 'free' : 'all'\}/.test(outreach))
  check('on Free the tab skips the words, hides the other sections and says what the rest shows', /const creatorsOnly = part !== 'all'/.test(work) && /if \(creatorsOnly\) \{/.test(work) && /\{!creatorsOnly && \(<>/.test(work) && /const gallery = part === 'creators' \? null : part === 'free' \? plusNote/.test(work) && /<PlusLocked k="working" /.test(work) && PLUS_LOCKS.working.shows.length === WORKING_PLUS_PARTS.length && /\{!creatorsOnly && <nav/.test(work))
  // Seb, 2026-12-19: "where is top creators?", then "yes add both".
  check('Top creators has a row of its own in both menus, open on every plan with TRYBE', FREE_TABS.includes('creators') && (read('components/labs/TrybeNav.tsx').match(/\{ label: 'Top creators', icon: Users, tabs: \['creators'\] \}/g) || []).length === 2)
  check('its page shows Top creators alone: no templates, no note, no other section', /\{tab === 'creators' && !lockedTab && \(\s*<TrybeWorking [^>]*part="creators"/.test(outreach) && /\{part !== 'creators' && <TrybeTemplates \/>\}/.test(work))
  check('the search box finds What\u2019s working and Top creators, whatever the apostrophe', ["what's working", 'whats working', 'what\u2019s working', 'hooks'].every((q) => searchApp(q, { limit: 5 })[0]?.href === '/trybe?tab=working') && ['top creators', 'top 100 creators', 'creators'].every((q) => searchApp(q, { limit: 5 })[0]?.href === '/trybe?tab=creators'))
  check('the SCOUT note names the page it is on', /\{part === 'creators' \? 'Top creators' : <>What&rsquo;s working<\/>\} needs SCOUT on TRYBE/.test(work))
  check('the Free read is kept apart from the whole tab\u2019s, so an upgrade never shows a tab with no words', /const cacheKey = creatorsOnly \? CREATORS_CACHE_KEY : CACHE_KEY/.test(work))
  check('the locked part says what Plus shows and sells Plus with its own checkout', /<TrybePlanButton /.test(read('components/trybe/PlusNudge.tsx')) && /On \{TRYBE_PLAN_NAME\} you would see/.test(read('components/trybe/PlusNudge.tsx')))
  check('the note never sells Why the Top 100 wins, which Free has under Brand scripts', WORKING_PLUS_PARTS.length >= 3 && !WORKING_PLUS_PARTS.some((t) => /why the top 100 wins/i.test(t)) && /<TrybeTemplates \/>/.test(read('components/labs/TrybeVideoIdeas.tsx')))
  check('Plus lists What\u2019s working, the TRYBE page and pricing list the top creators on Free', TRYBE_PLAN_INCLUDES.some((t) => /^What\u2019s working: /.test(t)) && /'Top creators in TRYBE’s Top 100, with their brands and videos'/.test(read('app/trybe-free/page.tsx')) && /see the top creators in TRYBE&rsquo;s Top 100/.test(read('app/pricing/page.tsx')))
  check('the Plus locked-tab line no longer offers the Video Builder', !/the Video Builder, \$\{PAID_VIDEOS_MONTHLY\} videos a month/.test(outreach) && /everything in TRYBE MVP Free, What\\u2019s working, Star brands, What changed, \$\{PAID_BRAND_SCRIPTS\} brand scripts a month/.test(outreach))
}
// Seb, 2026-12-19: "match my tiktok should also be open to all users", and Match my Amazon with it.
for (const t of ['filmed', 'amazonMatch']) check(`the ${t} tab is open on TRYBE MVP Free and Plus`, FREE_TABS.includes(t))
check('Match my TikTok refuses only an account with no TRYBE', /if \(trybeAccess\(me\?\.tier\) === 'none'\) return/.test(readFileSync('app/api/labs/tiktok-library/route.ts', 'utf8')) && !/=== 'free'\) return \{ error/.test(readFileSync('app/api/labs/tiktok-library/route.ts', 'utf8')))
for (const a of ['browse', 'adopt', 'draft', 'claim', 'result', 'settings', 'top_board', 'my_stats', 'upload_note', 'video_plan']) check(`${a} is allowed`, freeAllows(a).ok)
for (const a of ['match', 'suggest_reply', 'kickoff', 'followup', 'message_links', 'top100_profile', 'intro_script', 'daily_refresh', 'directory_refresh', 'meta_ads']) check(`${a} is Pro`, !freeAllows(a).ok && !FREE_ACTIONS.has(a))
const no = freeAllows('suggest_reply')
check('a Pro action says what it is and what Free has', !no.ok && /^A reply written in your voice is part of MVP Pro\. TRYBE MVP Free has Find brands, your own requests/.test(no.error))
check('scripts and brief reads are counted a month', FREE_CAPPED.video_plan.feature === 'trybe_video_plan' && FREE_CAPPED.video_plan.monthly === FREE_SCRIPTS_MONTHLY && FREE_CAPPED.brief_read.feature === 'trybe_brief_read')
check('20 requests a day, 3 sets of scripts a month', FREE_DAILY_SENDS === 20 && FREE_SCRIPTS_MONTHLY === 3)
check('the month counts from the 1st, UTC', monthStartUtc(Date.parse('2026-11-19T15:00:00Z')) === '2026-11-01T00:00:00.000Z')
check('what is left is said, and when it is used up', freeLeftWords(2, 3, 'sets of brand scripts') === '2 of 3 free sets of brand scripts left this month.' && /come back on the 1st, or Pro has more\./.test(freeLeftWords(0, 3, 'sets of brand scripts')))

// 3. Your own message, no AI
check('{brand} becomes the brand', templateRequest('Hi {brand} team!\nI make honest reviews.', 'Oink') === 'Hi Oink team!\nI make honest reviews.')
check('[Brand] and {{brand name}} too', templateRequest('Hello [Brand], I love {{brand name}}.', 'Audien') === 'Hello Audien, I love Audien.')
check('a greeting line gets the brand', templateRequest('Hey there!\n\nI film pet products.', 'Oink') === 'Hey Oink team!\n\nI film pet products.')
check('no greeting gets one on top', templateRequest('I film pet products for TikTok.', 'Oink') === 'Hi Oink team!\n\nI film pet products for TikTok.')
check('the rest is word for word', templateRequest('Hi!\nMy reviews get 50k views.\nThanks,\nSeb', 'X').endsWith('My reviews get 50k views.\nThanks,\nSeb'))
check('an empty message stays empty', templateRequest('   ', 'Oink') === '')
const note = uploadNoteTemplate({ brand: 'Oink', count: 3, products: ['Vest'] })
check('the upload note names the videos and asks if anything should change', note === 'Hi Oink team! I just submitted 3 new videos for Vest on TRYBE. Let me know if you would like anything changed. Thank you!' && !/[–—]/.test(note))

// 4. The server enforces it
const R = read('app/api/labs/trybe/route.ts')
check('the free gate runs before any action, and counts AI before it is spent', /if \(g\.access === 'free'\) \{\n    const v = freeAllows\(action\)/.test(R) && /const left = await freeLeft\(admin, userId, capped\.feature, capped\.monthly\)/.test(R) && /if \(left === null\) return NextResponse\.json\(\{ error: `MVP could not count your free/.test(R))
check('a free request is the creator’s own message, written before any AI or spend', R.indexOf("if (g.access === 'free' || g.access === 'paid' || body.template === true) {") > 0 && R.indexOf("if (g.access === 'free' || g.access === 'paid' || body.template === true) {") > R.indexOf("if (action === 'draft') {") && R.indexOf("if (g.access === 'free' || g.access === 'paid' || body.template === true) {") < R.indexOf('const spend = await spendGate(userId, tier, { own: true })', R.indexOf("if (action === 'draft') {")) && /let text = templateRequest\(settings\.coreMessage, String\(r\.name \|\| ''\)\)/.test(R))
check('a free send is capped at the free number a day', /const settings = g\.access === 'free' \? \{ \.\.\.base, dailyCap: FREE_DAILY_SENDS \} : /.test(R) && /g\.access === 'free' \? \{ \.\.\.s, dailyCap: FREE_DAILY_SENDS \} : /.test(R))
check('the free upload note is the template', /if \(g\.access === 'free' \|\| g\.access === 'paid'\) return NextResponse\.json\(\{ ok: true, text: uploadNoteTemplate/.test(R))
check('samples and alerts are open to Free', /trybeAccess\(intg\?\.tier\) !== 'free'/.test(read('app/api/labs/trybe/samples/route.ts')) && /trybeAccess\(intg\?\.tier\) !== 'free'/.test(read('app/api/labs/trybe/alerts/route.ts')))

// 5. The page mirrors it
const O = read('components/labs/TrybeOutreach.tsx')
check('a Pro tab opens as what Pro adds, with a lock in the menu', /\(free && !FREE_TABS\.includes\(t\)( && !\(paid && (PLUS_TABS\.includes\(t\)|t === 'studio'|\(t === 'studio'( \|\| t === '[a-z]+')+\))\))?\)/.test(O) && /locked=\{free \? proOnly : undefined\}/.test(O) && /\{locked\?\.\(firstOf\(it\)\) && <Lock/.test(read('components/labs/TrybeNav.tsx')))
check('no daily find and no fit check on Free', /if \(preview \|\| free \|\| loading/.test(O) && /if \(free\) return \{ fit, no, failed \}/.test(O) && /\{!preview && !free && \(\n          <TrybeDailyBrands/.test(O))
check('the banner says what Free has and what Pro adds', /<p className="text-\[15px\] font-semibold">TRYBE MVP Free<\/p>/.test(O) && /href="\/billing\?plan=pro"/.test(O))
check('the inbox answers by hand on Free', /free=\{free\}( canSuggest=\{paid\})? \/>\}/.test(O) && /\{!free && <TrybeBrandLinks/.test(read('components/labs/TrybeInbox.tsx')) && /Suggested replies are on Pro/.test(read('components/labs/TrybeInbox.tsx')))
// Seb, 2026-11-25: "we need to make sure free users understand that 3
// scripts a month is included and only 3".
check('Brand scripts says up front: 3 a month, and only 3', freeScriptsTitle(3) === 'TRYBE MVP Free includes 3 sets of brand scripts a month, and only 3')
// Seb, 2026-12-20: "soften the first one, 50 sets of brand scripts a month".
check('TRYBE MVP Plus is said softly: 50 a month, never "and only"', freeScriptsTitle(50, 'TRYBE MVP Plus') === 'TRYBE MVP Plus includes 50 sets of brand scripts a month')
check('what is left, what a set is, and that unused sets do not carry over', /^2 of 3 left this month\. Each set is 10 shooting scripts for one product, and writing one uses 1 of your 3\./.test(freeScriptsLine(2, 3, 10)) && /do not carry over/.test(freeScriptsLine(2, 3, 10)) && /fresh 3 on the 1st/.test(freeScriptsLine(2, 3, 10)))
check('used up says so, and when they come back', /^You have used all 3 this month\. Your next 3 come on the 1st\./.test(freeScriptsLine(0, 3, 10)))
check('not counted (View as Free) still says the limit, never a number it does not have', !/left this month/.test(freeScriptsLine(null, 3, 10)) && /uses 1 of your 3/.test(freeScriptsLine(null, 3, 10)))
check('no dashes in the Free scripts words', ![freeScriptsTitle(3), freeScriptsLine(2, 3, 10), freeScriptsLine(0, 3, 10), freeScriptsLine(null, 3, 10)].some((w) => /[\u2013\u2014]| - /.test(w)))
{
  const C = read('components/labs/TrybeCreate.tsx')
  check('the banner is at the top of Brand scripts, with or without SCOUT', (C.match(/\{freeBanner\(\)\}/g) || []).length === 2 && /aria-label=\{`Brand scripts on \$\{free\.plan \|\| 'TRYBE MVP Free'\}`\}/.test(C))
  check('the quick scripts card says writing a set uses 1, even when the count is not known', /Writing this set uses 1\./.test(C) && /`\$\{free\.plan \|\| 'TRYBE MVP Free'\}: \$\{free\.monthly\} sets a month\.`/.test(C))
}
check('Make videos says the scripts left, and offers no batch (2026-12-16)', /free\.plan \? paidLeftWords\(free\.left, free\.monthly, 'sets of brand scripts', !!free\.trial, free\.resetsOn \?\? null\) : freeLeftWords\(free\.left, free\.monthly, 'sets of brand scripts', plusMore\)/.test(read('components/labs/TrybeCreate.tsx')) && !/<TrybeBatchScripts/.test(read('components/labs/TrybeCreate.tsx')) && !/A batch, as many as the brand asks for/.test(read('components/labs/TrybeCreate.tsx')))
check('the planner PDF is Pro on Free', /Weekly planner \(PDF\) is on Pro/.test(read('components/labs/TrybeWeek.tsx')))
check('the page asks for your own message on Free, so View as Free shows the real thing', /\.\.\.\(free \? \{ template: true \} : \{\}\)/.test(O))
check('the page and the menu show it', /if \(access === 'free'\) return <TrybeOutreach free/.test(read('app/(dashboard)/trybe/page.tsx')) && /trybeAcc === 'free' \? 'Free'/.test(read('components/layout/DashboardShellV2.tsx')))
check('once live, TRYBE is open without a plan', /\.\.\.\(TRYBE_FREE_LIVE \? \['\/trybe'\] : \[\]\)/.test(read('app/(dashboard)/layout.tsx')))
const L = read('app/(dashboard)/layout.tsx')
// EVERY PAGE BUT TRYBE IS A LOCKED PREVIEW (Seb, 2026-11-20: "anything else
// that they would click on the left ... should ask them to go pro. It should
// just give them a preview of that page, but just they can't do anything")
check('a free account is never bounced: the shell locks the pages instead', /if \(!TRYBE_FREE_LIVE && normalizeTier\(tier\) === 'trial' && signedUpWithoutTrial\(user\.created_at\) && ownsAccount\)/.test(L) && /const freeLocks = TRYBE_FREE_LIVE && normalizeTier\(tier\) === 'trial' && ownsAccount/.test(L) && /freeLocks=\{freeLocks\}/.test(L))
check('a team member on the owner\u2019s account is never locked as a free one', /const ownsAccount = normalizeTier\(tier\) === 'trial' \? \(await getOwnerUserId\(user\.id\)/.test(L))
check('a free account meets the preview, never the YouTube funnel', /if \(!onboarded && normalizeTier\(tier\) !== 'amazon' && !freeLocks\)/.test(L))
type Row = { href: string; label: string; gate?: boolean; locked?: boolean; badge?: string | number; tabs?: Row[] }
const menu: Array<{ label: string; items: Row[] }> = [
  { label: 'Find products', items: [{ href: '/amz-finder', label: 'Product research' }, { href: '/trybe', label: 'TRYBE', badge: 'Free' }, { href: '/cc-campaigns', label: 'CC campaigns', tabs: [{ href: '/cc-campaigns', label: 'All CC campaigns' }, { href: '/joined-campaigns', label: 'Joined' }] }] },
  { label: 'Make videos', items: [{ href: '/review-editor', label: 'Review Editor' }, { href: '/hidden', label: 'Hidden', gate: false }] },
  { label: 'Admin', items: [{ href: '/admin', label: 'Admin' }] },
]
const locked = lockAllBut(menu, freeOpenPath)
const at = (h: string) => locked.flatMap((g) => g.items).find((x) => x.href === h)!
check('every row but TRYBE is locked, marked Pro, its tabs too', !!at('/amz-finder').locked && at('/amz-finder').badge === 'Pro' && !!at('/review-editor').locked && !at('/trybe').locked && at('/trybe').badge === 'Free' && (at('/cc-campaigns').tabs || []).every((t) => t.locked))
check('a hidden row stays hidden and staff rows are left alone', at('/hidden').gate === false && !at('/hidden').locked && !at('/admin').locked)
check('TRYBE, the hubs and the account pages stay open; the rest does not', ['/trybe', '/trybe?tab=find', '/area/find-products', '/billing', '/billing/success', '/settings', '/help'].every(freeOpenPath) && !['/dashboard', '/cc-campaigns', '/review-editor', '/content/new', '/trybe-x'].some(freeOpenPath))
check('a locked page is found under its row, with its name', lockedPageAt(locked, '/cc-campaigns')?.label === 'CC campaigns' && lockedPageAt(locked, '/trybe') === undefined)
check('the panel for a free account names no plan to move from, and keeps TRYBE free', /TRYBE stays free either way\.$/.test(proLockedBody({ href: '/cc-campaigns', label: 'CC campaigns', rowHref: '/cc-campaigns' }, 'trial')) && !/Creator|Studio/.test(proLockedBody({ href: '/x', label: 'X', rowHref: '/x' }, 'trial')))
const SH = read('components/layout/DashboardShellV2.tsx')
check('the shell locks the menu and every page outside it on Free; an admin viewing as Free sees it', /const freeView = TRYBE_FREE_LIVE && \(freeLocks \|\| \(isAdmin && effectiveTier === 'trial'\)\)/.test(SH) && /freeView \? lockAllBut<NavItemDef, NavGroupDef>\(proRows, freeOpenPath\) : proRows/.test(SH) && /lockedPageAt\(NAV_GROUPS, pathname\) \?\? \{ href: pathname, label: 'This page', rowHref: pathname \}/.test(SH))
check('the locked page is a preview nothing on can be pressed, under the way to Pro', /<div inert aria-hidden="true" className="pointer-events-none select-none overflow-hidden"/.test(SH) && /\[data-sonner-toaster\]\{display:none !important\}/.test(SH) && /trybeFree=\{freeView\}/.test(SH))
const PP = read('components/upgrade/ProUpgradePanel.tsx')
check('the panel goes to the card checkout, says the free week, and leads back to TRYBE', /href=\{trybeFree \? '\/billing\?plan=pro' : '\/billing'\}/.test(PP) && /\{trybeFree \? 'Go Pro' : 'Upgrade to Pro'\}/.test(PP) && /FREE_WEEK_SENTENCE/.test(PP) && /Back to TRYBE, free/.test(PP))
// SCOUT FIRST (Seb, 2026-11-20: "Scout is necessary to run Tribe, even on the free account")
check('without SCOUT, TRYBE opens on a start card with the Chrome Web Store button and four steps', /\{!preview && access === 'no-scout' && \(\(\) => \{/.test(O) && /TRYBE in MVP runs through SCOUT, our free Chrome extension/.test(O) && /Add SCOUT from the Chrome Web Store/.test(O) && /I added SCOUT: reload this page/.test(O) && O.indexOf("access === 'no-scout' && (() => {") < O.indexOf('TRYBE MVP FREE: what is open'))
check('a phone or another browser is told where SCOUT works', /SCOUT works in Google Chrome on a computer, and phones cannot add it/.test(O) && /SCOUT is a Google Chrome extension\./.test(O))
check('the free sign-up, its email step and the pricing line say SCOUT comes next', /where MVP shows you how to add SCOUT/.test(read('components/auth/SignupForm.tsx')) && /The first step there is adding SCOUT/.test(read('components/auth/SignupForm.tsx')) && /through SCOUT, our free extension/.test(read('app/pricing/page.tsx')))
const S = read('components/auth/SignupForm.tsx')
check('the no-card sign-up is /signup?for=trybe and lands in TRYBE', TRYBE_FREE_SIGNUP === '/signup?for=trybe' && TRYBE_FREE_LANDING === '/trybe' && /\(sp\.get\('for'\) \|\| ''\)\.trim\(\)\.toLowerCase\(\) === 'trybe'/.test(S) && /if \(!joiningTeam && !forTrybe\) setPaidTier/.test(S) && /\?\? \(forTrybe \? TRYBE_FREE_LANDING : null\)/.test(S))
check('it says no card, and never shows the Pro free week steps', /'Start TRYBE free'/.test(S) && /No credit card needed for TRYBE MVP Free/.test(S) && /!invited && !annual && !trybeFree && \(/.test(S) && /signup_for: 'trybe'/.test(S))
check('the free scripts get past the trial spend gate, the daily backstop still applies', /if \(opts\.counted\) return null/.test(read('lib/ai-spend.ts')) && read('lib/ai-spend.ts').indexOf('globalDailyCeilingUsd()') < read('lib/ai-spend.ts').indexOf('if (opts.counted) return null') && (R.match(/spendGate\(userId, tier, \{ counted: g\.access === 'free'(, own: true)? \}\)/g) || []).length === 2)
// TRYBE MVP PLUS HAS A REAL TOP (2026-12-16): its counted sets and brief reads
// also pass its monthly ceiling, and its pause says the 1st, never a free trial.
check('Plus sets and brief reads pass the Plus ceiling, and its pause comes back with its next billing month', !/counted: [^}]*'paid'/.test(R) && /if \(status\.plus && !status\.trialOver\) \{\s*return NextResponse\.json\(\{\s*error: `MVP has paused AI writing on your \$\{TRYBE_PLAN_NAME\} account until \$\{status\.resetsOn\}\./.test(read('lib/ai-spend.ts')) && read('lib/ai-spend.ts').indexOf('if (status.plus && !status.trialOver)') < read('lib/ai-spend.ts').indexOf("if (status.tier === 'trial') {") && /plus: onTrybePlan, resetsOn: win\.resetLabel(, pastDue)? \}/.test(read('lib/ai-spend.ts')))
check('Match my TikTok is open on the server too, to TRYBE MVP Free and Plus (Seb, 2026-12-19)', /if \(trybeAccess\(me\?\.tier\) === 'none'\) return/.test(read('app/api/labs/tiktok-library/route.ts')))
check('the pricing page says TRYBE is free, under the plan, with the no-card sign-up', /Only here for TRYBE\? TRYBE is free\./.test(read('app/pricing/page.tsx')) && /href=\{TRYBE_FREE_SIGNUP\}/.test(read('app/pricing/page.tsx')))
check('Billing tells an account without a plan that TRYBE is free', /TRYBE is free without a plan: <a href="\/trybe"/.test(read('app/(dashboard)/billing/page.tsx')))

// THE WINNING TEMPLATES CARD (review 2026-12-07): "Why the Top 100 wins" sits
// under Make videos for every plan and reads 'top100_templates_read'; on Free
// and Plus it answered 403 "part of MVP Pro" because the read was not listed.
check('the Top 100 winning templates read opens on TRYBE MVP Free and Plus', freeAllows('top100_templates_read').ok && FREE_ACTIONS.has('top100_templates_read') && /action: 'top100_templates_read'/.test(read('components/labs/TrybeTemplates.tsx')) && /<TrybeTemplates \/>/.test(read('components/labs/TrybeVideoIdeas.tsx')))
// A BRAND'S PDF IS PRO (review 2026-12-07): Make videos offered "Add a PDF they
// sent" and "Add <brand>'s PDF" on Free and Plus, and pressing it ended in "part
// of MVP Pro". Not offered there now; what was read before still shows.
{
  const docsRefused = ['message_links_pdf_url', 'message_links_pdf', 'message_links_drop'].every((a) => !freeAllows(a).ok)
  const BD = read('components/labs/TrybeBrandDocs.tsx'), CR = read('components/labs/TrybeCreate.tsx')
  check('reading a brand PDF stays Pro on the server', docsRefused && freeAllows('message_links_get').ok)
  check('Brand docs offers Add and Remove only on Pro, the listing for everyone', /const canAdd = tier !== null && trybeAccess\(tier\) === 'full'/.test(BD) && /\{canAdd && <button type="button" onClick=\{\(\) => void drop\(l\.url\)\}/.test(BD) && /\{canAdd && <>\s*<button type="button" onClick=\{\(\) => fileRef\.current\?\.click\(\)\}/.test(BD) && !/[–—]| - /.test(BD.match(/<>MVP reading a PDF [^<]*is part of MVP Pro\.<\/>/)?.[0] ?? '-'))
  check('Make videos offers "Add a PDF they sent" only on Pro', /\{!free && <>\s*<button type="button" onClick=\{\(\) => pdfRef\.current\?\.click\(\)\}/.test(CR))
  check('Pro is full TRYBE, Free and Plus are not', trybeAccess('pro') === 'full' && trybeAccess('trial') === 'free' && trybeAccess('trial', { trybePlan: 'month' }) === 'paid')
}
check('every action the Make videos cards call is open on TRYBE MVP Free', ['components/labs/TrybeTemplates.tsx', 'components/labs/TrybeTopHooks.tsx', 'components/labs/TrybeSavedScripts.tsx', 'components/labs/TrybeBrandScripts.tsx']
  .every((f) => [...read(f).matchAll(/action: '([a-z_0-9]+)'/g)].every((m) => FREE_ACTIONS.has(m[1]))))

check('the Top 100 board answers TRYBE MVP Free, as the page shows it', /canUsePreview\('trybe_top_board', tier\) && g\.access !== 'free'/.test(readFileSync('app/api/labs/trybe/route.ts', 'utf8')) && FREE_ACTIONS.has('top_board'))

// ── trybemvp.com opens the TRYBE sales page ──────────────────────────────────
check('trybemvp.com and www open the TRYBE sales page, ad tags kept', trybeDomainTarget('trybemvp.com', '') === 'https://www.mvpaffiliate.io/trybe-free' && trybeDomainTarget('WWW.trybemvp.com:443', '?utm_source=tiktok&x=1', 'https://www.mvpaffiliate.io/') === 'https://www.mvpaffiliate.io/trybe-free?utm_source=tiktok&x=1' && TRYBE_SALES_PAGE === '/trybe-free')
check('any other host is left alone', trybeDomainTarget('www.mvpaffiliate.io', '') === null && trybeDomainTarget('mvpl.ink', '') === null && trybeDomainTarget('nottrybemvp.com', '') === null)
check('the middleware sends it before the sign-in check', (() => { const m = readFileSync('middleware.ts', 'utf8'); const a = m.indexOf('trybeDomainTarget(request.headers.get'), b = m.indexOf('createMiddlewareClient(request)'); return a > 0 && a < b && /NextResponse\.redirect\(to, 307\)/.test(m) })())

// AN OLD MEMBER WHO PRESSES START TRYBE FREE (Seb's win-back email, 2026-12-20).
// Supabase sends no email to an address that already has an account and
// returns no error, so the page said "Check your inbox" for an email that
// never came. It now says they have an account and sends them to sign in.
{
  check('a stand-in user with no identities is an existing account', isExistingAccount({ identities: [] }) === true)
  check('a new user is not', isExistingAccount({ identities: [{ id: 'x' }] }) === false && isExistingAccount(null) === false && isExistingAccount({}) === false)
  const SF = read('components/auth/SignupForm.tsx')
  check('the sign up checks for an existing account before saying "Check your inbox"',
    /\} else if \(isExistingAccount\(signedUp\?\.user\)\) \{\s*setAlreadyMember\(true\)/.test(SF)
    && SF.indexOf('isExistingAccount(signedUp?.user)') < SF.indexOf('setSuccess(true)'))
  check('the existing account is told no email was sent, and TRYBE sign ups are sent to sign in to TRYBE',
    /no new one was made and no email was sent/.test(SF) && /const signInNext = trybeFree \? '\/trybe' : nextPath/.test(SF)
    && /href=\{signInNext \? `\/login\?next=\$\{encodeURIComponent\(signInNext\)\}` : '\/login'\}/.test(SF))
  const said = ['User already registered', 'captcha protection: request disallowed', 'Email not confirmed', 'Email rate limit exceeded'].map(friendlyAuthError)
  check('an address already registered is told to sign in', /already an MVP account with this email\. Sign in with it instead/.test(said[0]))
  check('the sign in and sign up messages use no dashes', said.every((m) => !/[\u2013\u2014]| - /.test(m)))
}

if (failures.length) {
  console.error(`test-trybe-free: ${failures.length} failed`)
  for (const f of failures) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log('test-trybe-free: all checks passed')
