// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE OVERNIGHT AUDIT (2026-12-20): what was found broken in TRYBE MVP and MVP
// Affiliate Pro and fixed, each pinned so it does not come back.
// npm run test:audit-overnight

import { readFileSync } from 'fs'
import { madeUpAmount } from '@/lib/trybe-outreach'
import { BATCHES_CLOSED } from '@/lib/trybe-batch'
import { scrubAiHtml } from '@/lib/html-scrub'
import { labelLinks, rememberLinkDestination } from '@/lib/social-disclaimer'
import { nameStoreBeforeLinks } from '@/lib/link-store-words'
import { linkFirstMention } from '@/lib/multi-product'

const failures: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) failures.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[\u2013\u2014]/

const BATCH = read('app/api/labs/trybe-batch/route.ts')
const BATCH_UI = read('components/labs/TrybeBatchScripts.tsx')
const R = read('app/api/labs/trybe/route.ts')
const ATT = read('app/api/attribution/route.ts')
const USAGE = read('lib/ai-usage.ts')

// ── The batch door, closed on the server too ─────────────────────────────────
check('batch: a new batch is refused (save with no id answers 410)', /if \(!id\) return NextResponse\.json\(\{ error: BATCHES_CLOSED, closed: true \}, \{ status: 410 \}\)/.test(BATCH))
check('batch: no round is written into a batch (write answers 410)', /if \(action === 'write'\) \{[\s\S]{0,300}return NextResponse\.json\(\{ error: BATCHES_CLOSED, closed: true, scripts: \[\], total: scripts\.length \}, \{ status: 410 \}\)/.test(BATCH) && !/runRound\(/.test(BATCH))
check('batch: the list counts scripts page by page, past 1,000 rows', /\.range\(from, from \+ 999\)/.test(BATCH) && !/\.limit\(20000\)/.test(BATCH))
check('batch page: no Keep writing, Write N scripts or Start writing button, the closed line in their place', !/Keep writing/.test(BATCH_UI) && !/`Write \$\{c\.target\} scripts`/.test(BATCH_UI) && !/<Play size=\{15\} \/>\} Start writing/.test(BATCH_UI) && (BATCH_UI.match(/\{BATCHES_CLOSED\}/g) || []).length >= 2 && !/call\('write'/.test(BATCH_UI))
check('batch: the closed line has no dashes and names 10 at a time', !DASH.test(BATCHES_CLOSED) && /10 at a time/.test(BATCHES_CLOSED))

// ── Shared TRYBE data a member could break for everyone ──────────────────────
check('directory: a member\u2019s "whole collection" stamp is checked against what was really seen', /const memberWhole = tier !== 'admin'[\s\S]{0,300}&& await wholeRunSeen\(admin, hasLeft, now\)/.test(R) && /\(tier === 'admin' \|\| memberWhole\)\) \{/.test(R) && /seen\.count >= Math\.ceil\(listed\.count \* 0\.85\)/.test(R))
check('live facts: a member\u2019s read moves a kept score or creator count only as far as a real page could', /const near = \(fresh: number, had: number \| null \| undefined/.test(R) && /a <= b \* 2 \+ 50 && a >= Math\.floor\(b \/ 2\)/.test(R) && /Math\.abs\(a - b\) <= 40/.test(R))

// ── Server fetches of links members send ─────────────────────────────────────
check('brief read: safeFetch (every hop resolved), never an Amazon page, stopped past 12 MB', /const res = await safeFetch\(next,/.test(R) && /if \(isAmazonPageUrl\(url\)\) return NextResponse\.json/.test(R) && /const bytes = await bodyUpTo\(res, 12 \* 1024 \* 1024\)/.test(R))
check('message links: every hop resolved and never an Amazon page, stopped past 12 MB', /if \(isAmazonPageUrl\(next\)\) throw new Error/.test(R) && /await assertPublicHttpUrlResolved\(next\)/.test(R) && (R.match(/await bodyUpTo\(res, 12 \* 1024 \* 1024\)/g) || []).length === 2 && !/Buffer\.from\(await res\.arrayBuffer\(\)\)/.test(R))
check('brief cache: kept under the brand and the link (without its signature), not the brand alone', /const cacheKey = brandId \? briefCacheKey\(brandId, url\) : null/.test(R) && /`\$\{u\.hostname\.toLowerCase\(\)\}\$\{u\.pathname\}`/.test(R))
check('brief read: the month\u2019s cap is checked just before the AI reads a PDF or picture, not for a kept or plain page', /const capLater = action === 'brief_read'/.test(R) && /if \(isPdf \|\| img\) \{\s*const capped = await capRefusal\(action\)/.test(R))

// ── Allowances counted on what was delivered ─────────────────────────────────
check('usage: a counted use can be waited for (recordUsageNow), bounded at 5 seconds', /export async function recordUsageNow\(o: RecordOpts\): Promise<void>/.test(USAGE) && /setTimeout\(r, 5_000\)/.test(USAGE))
check('brand scripts: a set is counted only when a plan was read, and the count is waited for', /await recordUsageNow\(\{ userId, tier, feature: parsed \? 'trybe_video_plan' : 'trybe_video_plan_context'/.test(R) && !/recordUsage\(\{ userId, tier, feature: 'trybe_video_plan', /.test(R))
check('suggested reply: one press counts once, and only when a reply is shown', /feature: shown \? 'trybe_outreach_reply' : 'trybe_outreach_reply_try'/.test(R) && /await settle\(true\)\s*return NextResponse\.json\(\{ ok: true, text, blanks/.test(R) && (R.match(/await settle\(false\)/g) || []).length >= 4)
check('kickoff and follow up: the second try is recorded toward the AI ceiling', /The second try costs too[\s\S]{0,200}recordUsage\(\{ userId, tier, feature: 'trybe_outreach_kickoff'/.test(R))
check('brief read: the counted read is waited for', /await recordUsageNow\(\{ userId, tier, feature: 'trybe_brief_read'/.test(R))

// ── Sales tracking ───────────────────────────────────────────────────────────
check('sales tracking: "a fee per click" is a basis it keeps', /const BASES: PayBasis\[\] = \[[^\]]*'per_click'/.test(ATT))
check('sales tracking: the AI read of a brand reply stops at the month\u2019s AI ceiling', /const gate = await spendGate\(ownerId, tier\)\s+if \(gate\) \{/.test(ATT) && /said\?\.cap === 'past_due' \? 'Your last MVP payment did not go through/.test(ATT) && /await recordUsageNow\(\{ userId: ownerId, tier, feature: 'attribution_reply_read'/.test(ATT))
check('sales tracking: pay words come from the shared copy, the member\u2019s own row only as a fill', /from\('trybe_directory'\)\.select\('brand_id, pay_text, categories, about, site_products'\)/.test(ATT) && /from\('trybe_brands'\)\.select\('brand_id, pay_text, categories, about, site_products'\)\.eq\('user_id', ownerId\)/.test(ATT))
check('sales tracking: a view with no pay words never blanks the shared listing', /const pay = p\.listing && p\.listing\.trim\(\) \? \{/.test(ATT) && /updated_at: new Date\(\)\.toISOString\(\), \.\.\.pay,/.test(ATT))
check('sales tracking: reads past 1,000 rows are paged', /async function allPages<T>/.test(ATT) && !/\.limit\(5000\)/.test(ATT) && !/\.limit\(2000\)/.test(ATT))

// ── Billing and the usage page ───────────────────────────────────────────────
const HOOK = read('app/api/stripe/webhook/route.ts')
const SUMMARY = read('app/api/usage/summary/route.ts')
const PLAN = read('lib/trybe-plan.ts')
check('webhook: a TRYBE MVP Plus checkout whose subscription Stripe did not answer for is sent again, never taken as active', /if \(session\.subscription && !tSub\) return releaseAndRetry\(admin, event\.id, 'checkout\.session\.completed \(TRYBE MVP Plus: the subscription could not be read\)'/.test(HOOK))
check('plan: the $39 price in code is always read as Plus monthly', /\|\| priceId === TRYBE_MONTH_PRICE_ID \? 'month'/.test(PLAN))
check('usage page: thumbnails count every kind of thumbnail, product thumbnails included', /const THUMB_FEATURES = \[\.\.\.PRIMARY_FEATURE\.thumbnail, 'yt_thumb_graphic'\]/.test(SUMMARY))
check('usage page: Plus sees its AI reads of brand replies', /add\('trybeReplyReads', 'AI reads of brand replies'/.test(SUMMARY))
check('usage page: no Video Builder or music row while video editing is off', /if \(!VIDEO_EDITING_OFF\) add\('trybeVideos'/.test(SUMMARY) && /if \(!VIDEO_EDITING_OFF\) add\('trybeMusic'/.test(SUMMARY))
check('usage page: Pro sees find moments', /findMoments/.test(SUMMARY))

// ── Reads that failed or stopped short, said as such ─────────────────────────
const SAMPLES = read('app/api/labs/trybe/samples/route.ts')
const FILMED = read('lib/amazon-filmed.ts')
check('what changed: which brands are yours is read 150 ids at a time, all of them, and a failed read says so', /for \(let i = 0; i < ids\.length; i \+= 150\)/.test(R) && !/ids\.slice\(0, 1000\)/.test(R) && /MVP could not read which of these brands are yours/.test(R))
check('samples: a brand id goes into no filter unless it looks like one', /brand_id: \/\^\[A-Za-z0-9_-\]\{4,80\}\$\/\.test\(text\(body\.brandId, 80\)\)/.test(SAMPLES) && !/q\.or\(`brand_id\.eq\./.test(SAMPLES))
check('samples: a brand name with brackets or a comma still finds its own row', /\.ilike\('brand_name', exactName\)/.test(SAMPLES) && !/replace\(\/\[%,\(\)\]\/g, ' '\)/.test(SAMPLES))
check('match my Amazon request: a failed brand read leaves "not read", never "not tied"', /if \(failed\(cat\) \|\| failed\(kept\)\) return out/.test(FILMED) && /if \(failed\(own\) \|\| failed\(cc\)\) return out/.test(FILMED))
check('brand page: a failed read of the brand, your standing or its history is said, not shown as a fact', /if \(dirQ\.error \|\| mineQ\.error \|\| chQ\.error\) return NextResponse\.json\(\{ error: `MVP could not read this brand just now/.test(R))
check('Match my TikTok and Star brands: every call has a deadline', /signal: AbortSignal\.timeout\(90_000\)/.test(read('components/labs/TrybeTikTokMatch.tsx')) && /signal: AbortSignal\.timeout\(60_000\)/.test(read('components/labs/TrybeTikTokMatch.tsx')) && /signal: AbortSignal\.timeout\(90_000\)/.test(read('components/labs/TrybeStarBrands.tsx')))

// ── TRYBE screens: nothing offered that fails, nothing said that is not so ───
const OUT = read('components/labs/TrybeOutreach.tsx')
const TPLAN = read('lib/trybe-plan.ts')
check('Find brands: My top 100 (a Pro AI read) is not offered on TRYBE MVP Free or Plus', /\{!free && <button onClick=\{\(\) => void runTop100\(\)\}/.test(OUT))
check('Meta ad counts: Plus may save them (Star brands counts them), Free is not offered the button', /PAID_EXTRA_ACTIONS: ReadonlySet<string> = new Set\(\['suggest_reply', 'meta_ads', 'off_discover', 'meta_targets'\]\)/.test(TPLAN) && /const canCountMeta = canPlaybook && \(!free \|\| paid\)/.test(OUT) && !/\{canPlaybook && todoMeta > 0/.test(OUT) && !/\{canPlaybook && \(live\.metaTodo/.test(OUT))
check('Edited videos: no button into the dormant Video Builder while editing is off', /<TrybeEditedVideos editingOff=\{editingOff\}/.test(OUT) && /\{!editingOff && <button onClick=\{onBuilder\}/.test(read('components/labs/TrybeEditedVideos.tsx')) && /g\.product && g\.brandId && !editingOff/.test(read('components/labs/TrybeEditedVideos.tsx')))
check('Ready to send: a request in the creator’s own words is never labelled as written from the brand’s website', /ownWords=\{free\}/.test(OUT) && /Your own message, as you wrote it/.test(OUT))
check('Ready to send: Free and Plus are not promised a daily find they do not have', /\{free\s*\? <>Pick brands in Find brands and add them here with your own message/.test(OUT))
check('Free banner: offers Plus, never sells Pro features that are not so', !/suggests your replies and writes as many scripts as you need/.test(OUT) && !/Pro rewrites it for each brand from its website/.test(OUT))
check('tabs: every button switches pages through go(), which clears a locked page', !/\bsetTab\('[a-zA-Z0-9]+'\)/.test(OUT.split('\n').slice(760).join('\n')))
check('brand scripts: Plus is told its sets come back with its billing month, not the 1st', /: free\.plan \? `\$\{free\.left != null \? paidLeftWords\(free\.left, free\.monthly, 'sets of brand scripts', false, free\.resetsOn \?\? null\)/.test(read('components/labs/TrybeCreate.tsx')))
check('Inbox: a failed or thrown read says so, never spins for ever', /convos === null && !listNote &&/.test(read('components/labs/TrybeInbox.tsx')) && /MVP could not read your TRYBE chats/.test(read('components/labs/TrybeInbox.tsx')))
check('Saved scripts: one clear at a time per set, from the list as it is now', /busy=\{busy === s\.id \|\| !!busy\?\.startsWith\(`\$\{s\.id\}:`\)\}/.test(read('components/labs/TrybeSavedScripts.tsx')) && /filter\(\(w\) => w !== v\)/.test(read('components/labs/TrybeSavedScripts.tsx')))
check('Your week: the planner is described only where it is offered', /\{\(!free \|\| proAsk\) && <p className="text-\[12px\] mt-1\.5" style=\{soft\}>The weekly planner has/.test(read('components/labs/TrybeWeek.tsx')))
check('Invites: Free is not promised a suggested reply', /suggests=\{hasPlus\}/.test(OUT) && /suggests \? `Opens your chat/.test(read('components/labs/TrybeInvites.tsx')))
check('Brand docs: Free is not sold Pro', !/is part of MVP Pro\./.test(read('components/labs/TrybeBrandDocs.tsx')))

// ── No amount MVP made up, however it is written ─────────────────────────────
for (const [text, caught] of [
  ['My rate is \u00a3150 per video.', true], ['My rate is \u20ac150 per video.', true], ['My rate is 150$ per video.', true],
  ['My rate is USD 150.', true], ['My rate is 150 USD.', true], ['My rate is 150 euros.', true],
  ['I charge one hundred fifty dollars.', true], ['That is $2.5k.', true], ['I usually charge $150 per video.', true],
  ['I lost 10 pounds with it.', false], ['Up to 50% off for 3 months.', false], ['It holds 2.5k mAh.', false], ['I made 3 videos.', false],
] as Array<[string, boolean]>) check(`money: ${caught ? 'catches' : 'leaves'} "${text}"`, (madeUpAmount(text, []) != null) === caught)
check('money: the creator\u2019s own sum is never refused, in another form', madeUpAmount('I charge \u00a3150.', ['my rate is 150 gbp']) === null && madeUpAmount('That is $2,500.', ['2500 dollars']) === null)

// ── MVP Affiliate Pro: what the server fetches and serves ────────────────────
const PSHORT = read('app/api/proxy-short/[videoId]/route.ts')
check('short proxy: serves files from MVP\u2019s own storage only, never another Supabase project', /const okHost = ours \? host === ours :/.test(PSHORT))
check('short proxy: only video goes out, never sniffed, sandboxed', /status: 415/.test(PSHORT) && /headers\['X-Content-Type-Options'\] = 'nosniff'/.test(PSHORT) && /default-src 'none'; sandbox/.test(PSHORT))
check('WordPress: the debug probe checks every hop', /await safeFetch\(url, \{ \.\.\.init, signal: AbortSignal\.timeout\(15_000\) \}, \{ allowHttp: true \}\)/.test(read('app/api/wordpress/debug-write/route.ts')))
check('WordPress: a site address on a private network is refused before any call', /assertPublicHttpUrl\(siteUrl, \{ allowHttp: true \}\)/.test(read('services/wordpress/index.ts')))
check('launch kit: logo and banner addresses are checked every hop and must be pictures', /await safeFetch\(url, \{ signal: AbortSignal\.timeout\(15000\) \}\)/.test(read('app/api/social-launch-kit/image/route.ts')) && /if \(!\/\^image\\\/\/i\.test\(mime\)\) return null/.test(read('app/api/social-launch-kit/image/route.ts')))
check('product finder: the stored WordPress address is checked every hop', /await safeFetch\(`\$\{wpBase\}\/wp-json\/wp\/v2\/posts/.test(read('app/api/blog/product-finder/route.ts')))
check('Instagram picture: a short link is read hop by hop and stops at Amazon', /await resolveFinalUrl\(shortLink\[0\]\)/.test(read('app/api/instagram/generate-ai-image/route.ts')))
check('Instagram DM: never fetches an Amazon page, every hop checked', /if \(isAmazonPageUrl\(url\)\) return \{ title: null, description: '' \}/.test(read('lib/ig-dm-resolve.ts')) && /await safeFetch\(url, \{/.test(read('lib/ig-dm-resolve.ts')))
check('affiliate link read: stops at the Amazon address, never opens the page', /asinFromAmazonUrl\(await resolveFinalUrl\(top\.url\)\)/.test(read('services/claude/index.ts')))
check('thumbnail status: only a request id and an MVP model name reach the call', /\/\^\[0-9a-f-\]\{36\}\$\/i\.test\(requestId\)/.test(read('app/api/youtube/thumbnail-status/route.ts')) && /model\.includes\('\/\/'\)/.test(read('app/api/youtube/thumbnail-status/route.ts')))

// ── MVP Affiliate Pro: lists past 1,000 rows, deletes that could not check ───
const RET = read('app/api/cron/storage-retention/route.ts')
check('storage retention: every reference read is paged, and too many rows keeps every file', /async function pagedRefs\(/.test(RET) && (RET.match(/pagedRefs\(\(\) => /g) || []).length >= 5 && /more than \$\{max\} rows/.test(RET) && /'youtube_video_id'/.test(RET))
const PURGE = read('app/api/cron/purge-shorts-sources/route.ts')
check('shorts sources: kept originals are looked up by file, and a failed read deletes nothing', /\.in\('file_url', urls\.slice\(i, i \+ 50\)\)/.test(PURGE) && /Kept originals could not be read, so nothing was deleted/.test(PURGE))
check('social tokens: every connected account is refreshed, not the first 1,000', /async function allRows\(/.test(read('app/api/cron/refresh-social-tokens/route.ts')))
check('covered sales: every member is read, and a failed read says so', /\.order\('user_id', \{ ascending: true \}\)\.range\(from, from \+ 999\)/.test(read('app/api/cron/covered-sales/route.ts')))
const RECON = read('app/api/cc/reconnect/route.ts')
check('reconnect: who you already messaged is read in full, and a failed read sends nothing', /async function pagedNewest\(/.test(RECON) && /so nothing was sent\./.test(RECON) && /spendGate\(/.test(RECON))
check('scheduled cancel: social posts still queued are said, never a quiet success', /The publish was cancelled, but the social posts queued behind it were not/.test(read('app/api/blog/scheduled-cancel/route.ts')))

// ── MVP Affiliate Pro: AI that stops at the month\u2019s ceiling ─────────────
for (const f of ['app/api/blog/twitter-post/route.ts', 'app/api/clip-factory/publish-kit/route.ts', 'app/api/youtube/shorts/hooks/route.ts', 'app/api/video-plan/route.ts', 'app/api/deals/refresh-price/route.ts'])
  check(`AI ceiling: ${f} stops at the month\u2019s AI ceiling`, /await spendGate\(/.test(read(f)))

// ── MVP Affiliate Pro: screens that say what is so ──────────────────────────
const BILLING_PAGE = read('app/(dashboard)/billing/page.tsx')
check('TRYBE-only app: no Settings row into a page that does not exist', !/href="\/settings"/.test(read('components/layout/TrybeFrame.tsx')))
check('webhook: a $99 Pro checkout is not reported as too cheap', /pro: 9900 \}/.test(read('app/api/stripe/webhook/route.ts')))
check('billing: a member who joined at $199 is shown the $99 checkout charges', /\(t === 'pro' && !PRO_99_LIVE\)/.test(BILLING_PAGE))
check('billing: no struck price unless it is higher, and no empty "Change plan" card for Pro', /plan\.regularPrice > plan\.price &&/.test(BILLING_PAGE) && /planDetails\.some\(p => p\.tier !== tier\) &&/.test(BILLING_PAGE))
check('usage bar and nudge: Pro, the top plan, is not sent to Upgrade', /data\?\.tier !== 'pro' && <Link href="\/billing"/.test(read('components/layout/UsageBar.tsx')) && /data\.tier === 'pro' \? '\/usage' : '\/pricing'/.test(read('components/layout/UsageNudge.tsx')))
check('usage nudge: not shown in the TRYBE-only app, where it led to Pro', /\{!trybeFrame && <UsageNudge \/>\}/.test(read('components/layout/DashboardShellV2.tsx')))
check('music beds: dormant with the Video Builder, menu and search', /\.\.\.\(VIDEO_EDITING_OFF \? \[\] : \[\{ href: '\/admin\/music-beds'/.test(read('components/layout/DashboardShellV2.tsx')) && /\.\.\.\(VIDEO_EDITING_OFF \? \[\] : \[\{ label: 'Music beds \(admin\)'/.test(read('lib/app-search-index.ts')))
check('search: the placeholder suggests nothing that is switched off', !/Try: edit a review/.test(read('components/layout/TopbarSearch.tsx')))
check('plan read: a failed read is tried again before Pro is shown as a trial', /for \(let attempt = 0; attempt < 3; attempt\+\+\)/.test(read('lib/useEffectiveTier.ts')))
check('brand profile: a failed load holds Save, never writes a blank form over the profile', /disabled=\{saving \|\| !!loadError\}/.test(read('app/(dashboard)/brand/page.tsx')) && /if \(loadError\) \{ setSaveError\(loadError\); return \}/.test(read('app/(dashboard)/brand/page.tsx')))
check('connections: a failed load is said and holds Save, and a bad stored list cannot hang the page', /disabled=\{saving \|\| !!loadError\}/.test(read('app/(dashboard)/setup/_components.tsx')) && /const pages = list\(row\.facebook_pages_json\)/.test(read('app/(dashboard)/setup/_components.tsx')))
check('notifications: a failed read is not "No events yet", and every poll has a deadline', /MVP could not read your activity just now/.test(read('components/layout/NotificationBell.tsx')) && /fetch\('\/api\/notifications', \{ signal: AbortSignal\.timeout\(20_000\) \}\)/.test(read('components/layout/NotificationBell.tsx')))
check('account menu and dashboard: Creator, Studio and Trial are never named as plans', !/String\(tier\)\.slice\(1\)\} plan/.test(read('components/layout/DashboardShellV2.tsx')) && !/`\$\{plan\.label\} plan`/.test(read('app/(dashboard)/dashboard/page.tsx')))
for (const f of ['lib/seo-score.ts', 'lib/aio-score.ts', 'lib/channel-health.ts', 'lib/wp-preflight.ts', 'lib/cc-intelligence.ts', 'lib/accept-campaign.ts'])
  check(`no dash in member copy: ${f}`, !/'[^'\n]*[\u2014\u2013][^'\n]*'/.test(read(f).split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n')))

// ── MVP Affiliate Pro: content and links ─────────────────────────────────────
{
  const LIB = read('lib/link-in-bio.ts')
  check('assistant: answers from the newest messages of a chat, not its first twenty', /\.order\('created_at', \{ ascending: false \}\)\.limit\(12\)/.test(read('app/api/assistant/chat/route.ts')))
  check('assistant guide: names TRYBE MVP Plus and TRYBE MVP Free, never "no free plan"', !/There is no free plan\./.test(read('lib/assistant-features-doc.ts')) && /TRYBE\s+MVP Plus is \$39 a month/.test(read('lib/assistant-features-doc.ts')))
  check('shop page: a store is read from the link\u2019s host, so lola.co is not Amazon', /function hostAndPath\(/.test(LIB) && !/\[\/amazon\\\.\|amzn\\\.\|a\\\.co\\\/\/i, 'Amazon'\]/.test(LIB))
  check('shop page: a Passport short link names the store it leads to', /withStoreNames\(admin, healed\)/.test(read('app/shop/[handle]/page.tsx')) && /const r = it\.store \|\| retailerForItem\(it\)/.test(LIB))
  check('buying guide: a non-Amazon button names its store', /p\.buyStore \? `Check price on \$\{esc\(p\.buyStore\)\} \u2192`/.test(read('lib/guide-pick-blocks.ts')) && /buyStore: destination \? storeOf\(destination, asin\) : null/.test(read('app/api/buying-guides/route.ts')))
  check('buying guide: a WordPress-only guide is deleted only on the site it was listed from, and a failed delete is said', /MVP could not be sure which of your WordPress sites this guide is on, so nothing was deleted/.test(read('app/api/buying-guides/route.ts')) && /if \(wpOnly\) return NextResponse\.json\(\{ error: `WordPress did not delete the guide/.test(read('app/api/buying-guides/route.ts')))
  check('buying guide: topic ideas are counted and stop at the AI ceiling', /feature: 'buying_guide_topics'/.test(read('app/api/buying-guides/route.ts')) && /if \(await spendGate\(who\.userId, who\.tier\)\) return suggestTopicsNgram\(reviews\)/.test(read('app/api/buying-guides/route.ts')))
  check('Passport: a Walmart number is never taken for an Amazon ASIN', /\(onAmazon\(url\) \? extractAsin\(url\) : null\)/.test(read('app/api/passport/link/route.ts')))
}

// ── MVP Affiliate Pro: generated words ───────────────────────────────────────
{
  check('dash scrub: a range between numbers reads "to", not a comma', scrubAiHtml('<p>$10\u2013$20 a month, 2\u20133 cups, pages 10&ndash;20</p>') === '<p>$10 to $20 a month, 2 to 3 cups, pages 10 to 20</p>')
  check('dash scrub: a dash in a sentence still becomes a comma', scrubAiHtml('<p>It works \u2014 really well.</p>') === '<p>It works, really well.</p>')
  check('titles: a decorative year is taken out of SEO fix, link-to-post and article titles', /stripTitleYear\(scrubBanned\(/.test(read('lib/seo-fix.ts')) && /let title = stripTitleYear\(scrub\(parsed\.title\)/.test(read('app/api/blog/from-link/route.ts')) && /title = stripTitleYear\(scrubAiHtml\(title\)\)/.test(read('app/api/articles/generate/route.ts')))
}

// ── MVP Affiliate Pro: storefront and store names ────────────────────────────
{
  const SFA = read('app/api/storefront/analytics/route.ts')
  const SFB = read('app/api/storefront/brands/route.ts')
  check('storefront analytics: the wanted period is read whole, page by page, so year-to-date rows are not lost', /\.eq\('period_type', wanted\)[\s\S]{0,200}\.range\(from, from \+ 999\)/.test(SFA) && !/\.limit\(2000\)/.test(SFA))
  check('storefront brands: every product is read, past 1,000, and a failed read is said', /\.range\(from, from \+ 999\)/.test(SFB) && !/\.limit\(5000\)\s*$/m.test(SFB) && /status: 500/.test(SFB) && /setLoadError/.test(read('components/amazon/StorefrontBrands.tsx')))
  check('social posts: a Best Buy link names Best Buy', labelLinks('Grab it here: https://www.bestbuy.com/site/x/1.p') === 'Grab it here on Best Buy: https://www.bestbuy.com/site/x/1.p')
  rememberLinkDestination('https://geni.us/auditT1', 'https://www.target.com/p/x/-/A-1')
  check('social posts: a short link to Target names Target', labelLinks('Love it\nhttps://geni.us/auditT1') === 'Love it\nSee it on Target: https://geni.us/auditT1')
  check('comments: a confirmed short link to Best Buy names Best Buy', nameStoreBeforeLinks('Grab it here: https://geni.us/x9', { 'https://geni.us/x9': 'https://www.bestbuy.com/site/a/1.p' }) === 'Grab it here on Best Buy: https://geni.us/x9')
}

// ── MVP Affiliate Pro: reads that stopped at 1,000, failures that looked fine ─
{
  const PA = read('app/api/cc/posted-asins/route.ts')
  check('Posted badges: published posts are read page by page, and a failed read is a failure', /async function allRows</.test(PA) && !/\.limit\(4000\)\s*$/m.test(PA) && /if \(error\) throw new Error\(error\.message\)/.test(PA) && /videoIds\.slice\(i, i \+ 100\)/.test(PA))
  check('Threads data deletion: a database error is "failed", never "no data"', /outcome = 'failed'/.test(read('app/api/auth/threads/delete-data/route.ts')) && /failed: \{/.test(read('app/threads-deletion-confirmed/page.tsx')))
  const PF = read('app/api/blog/product-finder/route.ts')
  check('product finder: a site is found by its host in SQL, second sites included', /\.ilike\('wordpress_url', likeHost\)/.test(PF) && /\.from\('wordpress_sites'\)/.test(PF) && !/\.limit\(1000\)/.test(PF))
  check('route files export only handlers: bustYouTubeCache lives in lib', !/export async function bustYouTubeCache/.test(read('app/api/youtube/drafts/route.ts')) && /export async function bustYouTubeCache/.test(read('lib/youtube-cache-bust.ts')))
  const NL = read('lib/newsletter-send.ts')
  check('newsletter: every send path reads the whole list, page by page', /export async function activeSubscribers/.test(NL) && /activeSubscribers\(supabase as any, user\.id\)/.test(read('app/api/newsletter/send/route.ts')) && /activeSubscribers\(admin, row\.user_id\)\.catch\(\(\) => null\)/.test(read('app/api/cron/newsletter-process/route.ts')))
  check('newsletter A/B: the list is read before the send is claimed', NL.indexOf('try { all = await activeSubscribers(admin, row.user_id) }') > 0 && NL.indexOf('try { all = await activeSubscribers(admin, row.user_id) }') < NL.indexOf('CLAIM BEFORE SENDING'))
  check('bad JSON is a 400, not a crash: cron retry, Bluesky connect, paid signup', /await request\.json\(\)\.catch\(\(\) => \(\{\}\)\)/.test(read('app/api/admin/cron-retry/route.ts')) && /await request\.json\(\)\.catch\(\(\) => \(\{\}\)\)/.test(read('app/api/auth/bluesky/route.ts')) && /await request\.json\(\)\.catch\(\(\) => \(\{\}\)\)/.test(read('app/api/auth/signup-paid/route.ts')))
}

// ── MVP Affiliate Pro: allowances counted as promised ────────────────────────
{
  const TH = read('app/api/youtube/generate-thumbnail/route.ts')
  check('thumbnails: every variant asked for counts against what is left', /cap\.used \+ variantCount > capLimit/.test(TH))
  check('thumbnails: MVP\u2019s own spelling and garment retries are not the member\u2019s designs', (TH.match(/feature: gfxRetryFeature,/g) || []).length === 3 && /const gfxRetryFeature = `\$\{gfxFeature\}_retry`/.test(TH))
  check('blog heroes, post headers and product thumbnails use the allowance the generator uses', ['lib/blog-hero.ts', 'lib/post-hero.ts', 'lib/product-thumbnail.ts'].every((f) => /await thumbnailCap\(/.test(read(f)) && !/TIERS\[[^\]]+\]\?\.thumbnailsPerMonth/.test(read(f))) && /effectiveCap\(/.test(read('lib/thumb-cap.ts')))
  check('link-in-bio: an edited product link gets the tag and link style, and its ASIN follows it', /const wrapped = await autoCloakLink\(sb, user\.id, u, /.test(read('app/api/link-in-bio/items/route.ts')) && /patch\.asin = wrapped\.asin/.test(read('app/api/link-in-bio/items/route.ts')))
  check('scripts: no dashes in what the member reads or says on camera', /let out = scrubEmDashes\(s\)/.test(read('app/api/script/generate/route.ts')))
  check('multi-product posts: a product name is linked as a whole word, never inside another word', linkFirstMention('<p>Echoes. The Echo Dot.</p>', 'Echo', 'https://x.test').startsWith('<p>Echoes. The <a href="https://x.test"'))
}

// ── MVP Affiliate Pro: billing and allowances said as enforced ───────────────
{
  const BP = read('app/(dashboard)/billing/page.tsx')
  check('billing: the posts bar reads the gate\u2019s own count, limit and reset day', /fetch\('\/api\/usage\/summary'/.test(BP) && /b\?\.key === 'generations'/.test(BP) && /\{postsShown\} of \{limit\} \{usageLabel\}/.test(BP))
  check('billing: no "resets the 1st" for a month that starts on the billing day', !/resets the 1st/.test(BP))
  check('billing: Pro at its limit is not told to upgrade', /tier === 'pro'\s*\n\s*\/\/ Pro is the top plan/.test(BP))
  const T = read('lib/tier.ts')
  const art = T.slice(T.indexOf('export async function checkArticlesUsage'), T.indexOf('export async function checkArticlesUsage') + 2500)
  check('articles: a quarter in the first 7 days, like every other allowance', /introCap\(articlesCapFor\(tier, startISO\), subscribedAt\)/.test(art) && /ic\(isAdminPreview \? refPlan\.articlesPerMonth : articlesCapFor\(tier, startISO\)\)/.test(read('app/api/usage/summary/route.ts')))
  check('plan change: the same price applies now, never queued as a downgrade', /const isUpgrade = \(newPrice\.unit_amount \?\? 0\) >= \(item\.price\?\.unit_amount \?\? 0\)/.test(read('app/api/stripe/checkout/route.ts')))
}

// ── MVP Affiliate Pro, part 8: second pass ───────────────────────────────────
{
  const PS = read('app/api/cron/process-scheduled/route.ts')
  check('scheduled posts: a retry only counts as posted when the platform id changed since the first run', /idBeforeShare: currentExternalId == null \? null : String\(currentExternalId\)/.test(PS) && /String\(currentExternalId\) !== String\(shareOpts\.idBeforeShare \?\? ''\)/.test(PS))
  check('scheduled posts: no "Upgrade to Pro" for a paused blog', !/Upgrade to Pro, or make this blog your active site/.test(PS))
  const GEN = read('app/api/usage/generations/route.ts')
  check('posts meter: counts the blog posts the gate counts, with the first-week quarter', /from\('blog_posts'\)/.test(GEN) && /effectivePostCap\(tier, startISO, [^\n]*introStart\(ig\)\)/.test(GEN) && !/THUMB_FEATURES/.test(GEN))
  check('YouTube retention: a failed read never marks channels disconnected', /if \(chansErr \|\| integErr\) continue/.test(read('lib/youtube-retention.ts')))
  check('burned video purge: Review Editor cards read page by page, every edit kept past 20,000', /\.order\('id'\)\.range\(from, from \+ 999\)/.test(read('app/api/cron/purge-burned-videos/route.ts')) && /more than 20,000 Review Editor cards/.test(read('app/api/cron/purge-burned-videos/route.ts')))
  check('stuck campaigns: nothing is reset when the jobs in flight cannot be read', /if \(activeErr\) \{\s*\n\s*return NextResponse\.json\(\{ ok: false, reset: 0/.test(read('app/api/cron/reset-stuck-campaigns/route.ts')))
  const AB = read('app/api/cron/auto-blog/route.ts')
  check('auto blog: the allowance the writer uses (first-week quarter included), and no upgrade line', /const cap = effectivePostCap\(tier, startISO, /.test(AB) && /'not_on_plan'/.test(AB) && !/[Uu]pgrade to/.test(AB))
  check('deal and Amazon schedules: time to finish a full run', /export const maxDuration = 240/.test(read('app/api/cron/process-deal-schedules/route.ts')) && /export const maxDuration = 240/.test(read('app/api/cron/process-amazon-schedules/route.ts')))
  const PR = read('app/api/cron/prerender-pins/route.ts')
  check('pin prerender: stops at the AI ceiling and tries a flaky render at most twice', /if \(await spendGate\(row\.user_id, tier\)\)/.test(PR) && /pinRenderTries: tries \+ 1/.test(PR))
  check('scripts: a deleted script still counts against the month', /const used = Math\.max\(count \?\? 0, written\)/.test(read('lib/tier.ts')) && /await recordUsageNow\(\{ userId: user\.id, tier: usage\.tier, feature: 'script_generate'/.test(read('app/api/script/generate/route.ts')))
  check('Co-Pilot: the counted run is written before the answer', /await recordUsageNow\(\{ userId: user\.id, tier, feature: 'yt_meta_title_strategist'/.test(read('app/api/youtube/generate-metadata/route.ts')))
  check('thumbnails and metadata: usage is put down to the member who asked, never a neighbour request', ['app/api/youtube/generate-thumbnail/route.ts', 'app/api/youtube/generate-metadata/route.ts'].every((f) => /const TELEMETRY = requestTelemetry\(\)/.test(read(f)) && !/let TELEMETRY/.test(read(f))) && /enterWith/.test(read('lib/request-telemetry.ts')))
  check('video addresses: uploads, Shorts, CTA and reframe refuse private network addresses', /await safeFetch\(videoUrl, /.test(read('app/api/youtube/upload-video/route.ts')) && /await safeFetch\(m\.file_url as string, \{ method: 'HEAD'/.test(read('app/api/youtube/shorts/route.ts')) && /assertPublicHttpUrlResolved\(videoUrl/.test(read('app/api/youtube-studio/cta/route.ts')) && /assertPublicHttpUrlResolved\(videoUrl/.test(read('app/api/clip-factory/reframe/route.ts')))
  check('blog pins: never a geni.us or bit.ly link Pinterest blocks', /if \(!useOverride && isBlockedPinLink\(destLink\)\) destLink = blogLink/.test(read('lib/pin-publish.ts')))
  check('Pinterest boards: every page read, not only the first 100', /bookmark=\$\{encodeURIComponent\(bookmark\)\}/.test(read('services/pinterest/index.ts')))
  check('TikTok: the Open on TikTok link is a real https link or none', /const url = typeof rawUrl === 'string' && \/\^https:/.test(read('services/tiktok.ts')))
  check('deal posts to X: a renewed sign-in that could not be saved is said', /if \(xSaveErr\) throw new Error/.test(read('lib/deal-social-publish.ts')))
  const TH = read('app/api/blog/threads-post/route.ts')
  check('Threads: the creator\u2019s own disclosure, Amazon\u2019s only with an Amazon link', /oneDisclosure\(brand\?\.affiliate_disclaimer, thAmazon\)/.test(TH) && !/const DISCLAIMER = 'As an Amazon Associate/.test(TH))
  check('YouTube: a channel asked for by name never uses another channel\u2019s sign-in', /if \(!row\) requestedMissing = true/.test(read('lib/youtube-channels.ts')) && /if \(!row && !requestedMissing\)/.test(read('lib/youtube-channels.ts')))
  check('no member-facing dashes in the publish and Shorts messages fixed tonight', [
    ['services/twitter.ts', "daily post limit is reached"],
    ['app/api/tiktok/publish-burned/status/route.ts', "app inbox"],
    ['app/api/cron/process-deal-schedules/route.ts', "Not sent"],
    ['app/api/youtube/shorts/plan/route.ts', "look like a YouTube link"],
  ].every(([f, needle]) => read(f).split('\n').filter((l) => l.includes(needle)).every((l) => !DASH.test(l))))
}

// ── MVP Affiliate Pro, part 9 ────────────────────────────────────────────────
{
  const SU = read('app/api/youtube/shorts/update/route.ts')
  check('find moments and Photobooth: the counted row is written before the answer', /await recordFindMoments\(user\.id, tier\)/.test(read('app/api/youtube/shorts/plan/route.ts')) && /await recordUsageNow\(\{ userId, tier: normalizeTier\(rawTier\), feature: FIND_MOMENTS_FEATURE/.test(read('lib/find-moments-limit.ts')) && /await recordUsageNow\(\{\s*\n\s*userId: user\.id, tier,\s*\n\s*feature: 'photobooth_image'/.test(read('app/api/photobooth/route.ts')))
  check('YouTube Amazon links: every waiting creator read, in a fresh order each run', /\.order\('youtube_video_id'\)\.range\(from, from \+ 999\)/.test(read('app/api/cron/yt-amazon-links/route.ts')) && /new Set\(waiting\.map\(\(r\) => r\.user_id\)\)\)\.sort\(\(\) => Math\.random\(\) - 0\.5\)/.test(read('app/api/cron/yt-amazon-links/route.ts')))
  const RI = read('app/api/cron/refresh-indexing/route.ts')
  check('indexing refresh: members, posts and cache rows read page by page in a fixed order', /\.order\('user_id'\)\s*\n\s*\.range\(from, from \+ 999\)/.test(RI) && (RI.match(/\.range\(from, from \+ 999\)/g) || []).length === 3)
  check('Shorts: a moved start or end cuts the captions again for the new window', /sliceCuesToWindow\(cues, start, end\)/.test(SU) && /if \(recut\) patch\.subtitles = recut/.test(SU))
}

// ── Pro part 10: every WordPress write goes to the post's own blog ─────────
{
  const files = ['app/api/articles/refresh/route.ts', 'app/api/blog/delete/route.ts', 'app/api/seo/fix/route.ts', 'app/api/seo/link-to/route.ts', 'app/api/blog/images/route.ts', 'app/api/blog/update-category/route.ts']
  for (const f of files) {
    const src = read(f)
    check(`${f}: finds the blog by the post's own address and checks the post number`, /credsForPost\(/.test(src) && /checkSamePost\(/.test(src))
  }
  check('schedule-edit: reschedule and cancel use the post\u2019s own blog', (read('app/api/blog/schedule-edit/route.ts').match(/credsForPost\(/g) || []).length >= 2)
  check('articles refresh: rewrites from the live post body, not a stale copy', /readRawPost\(/.test(read('app/api/articles/refresh/route.ts')))
  check('link-to: reads the live post body first', /readRawPost\(/.test(read('app/api/seo/link-to/route.ts')))
  check('blog delete: a post on a blog that is not connected is not deleted in MVP alone', /is not connected or is paused, so MVP could not delete it there/.test(read('app/api/blog/delete/route.ts')))
  check('blog edit: an empty body is refused, never saved over the post', /The body is empty, so nothing was saved/.test(read('app/api/blog/edit/route.ts')))
  check('edit modal: a post with no stored body saves only its title', /hasBody/.test(read('components/content/BlogEditModal.tsx')))
  const fal = read('app/api/blog/fix-affiliate-links/route.ts')
  check('fix links: a post on a blog that is not connected is not counted fixed', /the blog this post is on is not connected, so the live post was not changed/.test(fal))
  const wp = read('services/wordpress/index.ts')
  check('WordPress image upload: every hop of the image address checked (safeFetch)', /safeFetch\(imageUrl, \{ method: 'HEAD'/.test(wp) && /const imgRes = await safeFetch\(imageUrl/.test(wp))
  const fl = read('app/api/blog/from-link/route.ts')
  check('from-link: the fact-checked rewrite keeps the how-it-was-made note', /updatePost\(wpPost\.id, \{ content: finishBody\(bodyAfterChecks\) \}\)/.test(fl) && /content: finishBody\(bodyAfterChecks\),/.test(fl))
  check('from-link: default disclosure has no dash', !/affiliate links \u2014 I may earn/.test(fl))
  const ag = read('app/api/articles/generate/route.ts')
  check('articles generate: the row save error is read and said', /error: saveErr/.test(ag) && /could not save its record/.test(ag) && !/wordpress_site_id: site\.site_id,/.test(ag))
  check('link-click: a hidden card or unpublished page does not redirect', /if \(item\.hidden\)/.test(read('app/api/link-click/route.ts')))
  check('refunds ledger and account lookup read past 1,000 rows', /\.range\(from, from \+ PAGE - 1\)/.test(read('app/api/admin/refunds/route.ts')) && /for \(let page = 1; page <= MAX_PAGES/.test(read('app/api/admin/refunds/route.ts')))
  check('newsletter signup: a failed confirmation email is said, not "check your inbox"', /confirmationSent = true/.test(read('app/api/newsletter/subscribe/route.ts')))
}

// ── Pro part 11: deadlines, paging, anchor words ─────────────────────────
{
  for (const f of ['app/api/blog/from-link/route.ts', 'app/api/blog/comparison/route.ts', 'app/api/articles/generate/route.ts']) {
    const src = read(f)
    const calls = (src.match(/fal\.subscribe\('fal-ai\/flux-pro\/v1\.1'/g) || []).length
    const timed = (src.match(/fal\.subscribe\('fal-ai\/flux-pro\/v1\.1' as any, \{\n(\s*\/\/[^\n]*\n)*\s*abortSignal: AbortSignal\.timeout\(/g) || []).length
    check(`${f}: every generated image has a deadline`, calls > 0 && calls === timed)
  }
  check('fix links reads every post, not the first 1,000', /\.range\(from, from \+ 999\)/.test(read('app/api/blog/fix-affiliate-links/route.ts')))
  check('SEO fix all reads every post, not the first 1,000', /\.range\(from, from \+ 999\)/.test(read('app/api/seo/fix-all/route.ts')) && !/\.limit\(2000\)/.test(read('app/api/seo/fix-all/route.ts')))
  check('post lookup by address reads every post', /\.range\(from, from \+ 999\)/.test(read('lib/wp-post-target.ts')) && !/\.limit\(2000\)/.test(read('lib/wp-post-target.ts')))
  check('inline product links never anchor on a common word', /COMMON_WORDS\.has\(phrase\.toLowerCase\(\)\)/.test(read('lib/inline-affiliate.ts')) && /productName \|\| titleProduct\?\.canonical \|\| generated\.title/.test(read('app/api/blog/generate/route.ts')))
}

if (failures.length) {
  console.error(`overnight audit: ${failures.length} failed`)
  for (const f of failures) console.error(`  ${f}`)
  process.exit(1)
}
console.log('overnight audit: all checks passed')
