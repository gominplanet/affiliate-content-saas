// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// SEB'S ANSWERS TO THE OVERNIGHT AUDIT (2026-12-20), held in place:
//   - yearly members get the full month from day 1 (no first week quarter),
//   - the AI ceiling counts by the billing month, and its pause names the
//     billing day, never "the 1st",
//   - articles have their own 10 a month and no longer use one of the 20 new
//     blog posts (the database gate, migration 503, and every meter agree),
//   - a Pro member whose card failed is limited (new AI work paused) until paid,
//   - a TRYBE MVP Plus member moving to Pro monthly gets Pro's free week,
//   - pins made from blog posts count in the 100 pins a month,
//   - there are no voice credits,
//   - a team member never reads the owner's WordPress app password or
//     posting key (migration 504, server reads with its own key),
//   - a paid signup confirms the email before checkout,
//   - every Amazon link in a post says "(Amazon affiliate link)" unless its
//     own words or the words right after it already name Amazon,
//   - every tool that rewrites a published post reads the live post first,
//     and changes nothing when it cannot (never MVP's older copy),
//   - Ad Watch marks a brand Stopped when ads ran there and none runs now,
//   - the TikTok Shop showcase link is used by the link and comparison
//     writers, as it already was by the video to blog writer.
//
// Run: npx tsx scripts/test-seb-decisions.ts
import { readFileSync, existsSync } from 'node:fs'
import { introStart, YEARLY_PERIOD_MIN_DAYS } from '../lib/intro-allowance'
import { TIERS, articlesCapFor, NOT_ARTICLE, ARTICLES_10_FROM_ISO, proAiCeilingUsd } from '../lib/tier'
import { pastDueLimits, billingAlertOf, billingAlertWords, PAST_DUE_PAUSE, PLUS_PAST_DUE_PAUSE, plusPastDue } from '../lib/billing-alert'
import { countsOnOwnPlan, allCountOnOwnPlan } from '../lib/team-allowance'
import { plusToProMonthly, onlyPlusBefore, freeWeekEnd } from '../lib/plus-pro-week'
import { TRYBE_MONTH_PRICE_ID, PLUS_TO_PRO_WORDS } from '../lib/trybe-plan'
import { PIN_FEATURES } from '../lib/usage-cap'
import { PAID_SIGNUP_CONFIRMS_EMAIL, paidCheckoutPath, checkoutFromQuery, metaId } from '../lib/paid-signup'
import { noteAmazonLinks, isAmazonHref, AMAZON_LINK_NOTE } from '../lib/amazon-link-note'
import { injectInlineAffiliateLinks } from '../lib/inline-affiliate'
import { linkFirstMention } from '../lib/multi-product'
import { adWatchView, brandStateOf, type AdRow, type BrandRow } from '../lib/ad-watch'
import { VIDEO_KIT_URL, VIDEO_KIT_LINK_TEXT, VIDEO_KIT_SHORT_LINK_TEXT, VIDEO_KIT_TITLE, VIDEO_KIT_LINE, VIDEO_KIT_FACTS, VIDEO_KIT_DOWNLOAD_HINT, VIDEO_KIT_SMALL_LINE, VERTICAL_KIT, HORIZONTAL_KIT, HORIZONTAL_KIT_DOES, HORIZONTAL_KIT_NOT_YET, horizontalKitFor } from '../lib/video-kit'
import { VIDEO_KIT_URL as EMAIL_KIT_URL } from '../lib/winback-email'

const failures: string[] = []
let passed = 0
const check = (name: string, ok: boolean) => { if (ok) passed++; else failures.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')

// ── Yearly: the full month from day 1 ────────────────────────────────────
const sub = '2026-12-20T10:00:00.000Z'
check('a monthly member starts their first week from subscribed_at',
  introStart({ subscribed_at: sub, subscription_period_start: '2026-12-20T10:00:00Z', subscription_period_end: '2027-01-20T10:00:00Z' }) === sub)
check('a member in the 7 free days (a 7 day period) is still a first week',
  introStart({ subscribed_at: sub, subscription_period_start: '2026-12-20T10:00:00Z', subscription_period_end: '2026-12-27T10:00:00Z' }) === sub)
check('a yearly member has no first week: introStart answers null',
  introStart({ subscribed_at: sub, subscription_period_start: '2026-12-20T10:00:00Z', subscription_period_end: '2027-12-20T10:00:00Z' }) === null)
check('no period on file keeps subscribed_at, and no row answers null',
  introStart({ subscribed_at: sub }) === sub && introStart(null) === null && introStart({}) === null)
check('the yearly line sits well above a month and well below a year', YEARLY_PERIOD_MIN_DAYS > 31 && YEARLY_PERIOD_MIN_DAYS < 360)
{
  // Every place that cuts an allowance to a quarter reads the start through
  // introStart, so a yearly member is never cut anywhere.
  const files = [
    'lib/intro-allowance-server.ts', 'app/api/collaborations/generate/route.ts', 'app/api/cron/auto-blog/route.ts',
    'app/api/usage/summary/route.ts', 'app/api/usage/generations/route.ts', 'app/api/usage/daily/route.ts',
    'app/api/music-bed/route.ts', 'app/api/assistant/chat/route.ts', 'app/api/youtube/generate-thumbnail/route.ts',
    'app/api/labs/trybe/route.ts', 'app/api/labs/trybe-batch/route.ts', 'lib/review-edit-server.ts', 'lib/tier.ts',
    'lib/thumb-cap.ts', 'lib/find-moments-limit.ts', 'lib/x-cap.ts',
  ]
  const raw = files.filter(f => /\?\.subscribed_at\b|\.subscribed_at \?\?/.test(read(f).replace(/\/\/[^\n]*/g, '')))
  check(`the first week is read through introStart everywhere (raw subscribed_at in: ${raw.join(', ') || 'none'})`, raw.length === 0)
  const missing = files.filter(f => !/introStart\(/.test(read(f)))
  check(`each of those files calls introStart (missing: ${missing.join(', ') || 'none'})`, missing.length === 0)
}

// ── The AI ceiling counts by the billing month ───────────────────────────
{
  const S = read('lib/ai-spend.ts')
  check('spendStatus reads the billing window from the member’s row', /const row = await integrationsRowFor\(billUser\)/.test(S) && /const win = billingWindow\(\{/.test(S))
  check('paid tiers sum their spend from the billing window, the free trial keeps its own window',
    /let since: string \| undefined = t === 'trial' \? undefined : win\.startISO/.test(S))
  check('TRYBE MVP Plus sums from its billing window too', /if \(onTrybePlan\) \{\s*ceiling = TRYBE_PLAN_AI_CEILING_USD\s*since = win\.startISO/.test(S))
  check('Pro’s ceiling is chosen by the billing window’s start', /let ceiling = ceilingForTier\(t, win\.startISO\)/.test(S))
  check('a yearly plan has no quarter ceiling in its first week', /introCap\(ceiling, introStart\(row\)\)/.test(S))
  check('no pause message says "the 1st"', !/the 1st/.test(S.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')))
  check('the pause says when it comes back', /It comes back on \$\{status\.resetsOn\}/.test(S) && /until \$\{status\.resetsOn\}/.test(S) && /resetsOn: win\.resetLabel/.test(S))
  check('the queued burn job says the same day', /It comes back on \$\{spend\.status\.resetsOn\}/.test(read('app/api/cron/process-burn-jobs/route.ts')))
  check('a billing month that began before the drop keeps $130; one after is $75',
    proAiCeilingUsd('2026-12-01T00:00:00.000Z') >= proAiCeilingUsd('2027-01-15T00:00:00.000Z'))
}

// ── Articles: their own 10, apart from the 20 posts ──────────────────────
check('Pro has 10 articles a month', TIERS.pro.articlesPerMonth === 10)
check('a Pro billing month that began before the change keeps 15', articlesCapFor('pro', '2026-12-05T00:00:00.000Z') === 15)
check('the next billing month has 10', articlesCapFor('pro', '2027-01-05T00:00:00.000Z') === 10 && articlesCapFor('pro', ARTICLES_10_FROM_ISO) === 10)
check('admin stays unlimited and Free has none', articlesCapFor('admin', '2026-12-05T00:00:00.000Z') === TIERS.admin.articlesPerMonth && articlesCapFor('trial', null) === 0)
check('the filter keeps reviews with no post type', NOT_ARTICLE === 'post_type.is.null,post_type.neq.article')
check('the articles gate counts by the billing window’s allowance', /const cap = introCap\(articlesCapFor\(tier, startISO\), subscribedAt\)/.test(read('lib/tier.ts')))
{
  const m = 'supabase/migrations/503_articles_apart_from_posts.sql'
  const sql = existsSync(m) ? read(m) : ''
  check('migration 503 leaves articles out of the posts gate, keeping rows with no type',
    /create or replace function public\.try_consume_generation_quota/.test(sql) && /coalesce\(post_type, ''\) <> 'article'/.test(sql))
  check('migration 503 keeps anon out', /revoke execute on function public\.try_consume_generation_quota\(uuid, integer, timestamptz, integer\) from anon;/.test(sql))
  const meters: Array<[string, RegExp]> = [
    ['app/api/usage/summary/route.ts', /countRows\('blog_posts', 'published_at', undefined, true\)/],
    ['app/api/usage/generations/route.ts', /\.eq\('user_id', user\.id\)\.or\(NOT_ARTICLE\), 'published_at'\)/],
    ['app/api/usage/posts/route.ts', /\.or\(NOT_ARTICLE\)\.gte\('published_at', startISO\)/],
    ['app/(dashboard)/dashboard/page.tsx', /\.or\(NOT_ARTICLE\)\.gte\('published_at', periodStartISO\)/],
    ['app/(dashboard)/billing/page.tsx', /\.or\(NOT_ARTICLE\)\s*\.gte\('published_at', monthStart\)/],
    ['app/api/cron/auto-blog/route.ts', /\.or\(NOT_ARTICLE\)\s*\.gte\('published_at', startISO\)/],
  ]
  const off = meters.filter(([f, re]) => !re.test(read(f))).map(([f]) => f)
  check(`every count of the new blog posts leaves articles out (not yet: ${off.join(', ') || 'none'})`, off.length === 0)
  check('the usage page shows the articles allowance in force', /ic\(isAdminPreview \? refPlan\.articlesPerMonth : articlesCapFor\(tier, startISO\)\)/.test(read('app/api/usage/summary/route.ts')))
  check('the ad pricing table names blog posts and articles apart', /\['new blog posts a month', t\.postsPerMonth\]/.test(read('components/landing/AdPricingTable.tsx')) && /\['informational articles a month', t\.articlesPerMonth\]/.test(read('components/landing/AdPricingTable.tsx')))
}

// ── Past due: limited until paid ─────────────────────────────────────────
check('a Pro member whose card failed is limited, and an unpaid one too',
  pastDueLimits({ tier: 'pro', status: 'past_due' }) && pastDueLimits({ tier: 'pro', status: 'unpaid' }))
check('an active Pro member, admin, and an account on no plan are not limited',
  !pastDueLimits({ tier: 'pro', status: 'active' }) && !pastDueLimits({ tier: 'admin', status: 'past_due' }) && !pastDueLimits({ tier: 'trial', status: 'past_due' }) && !pastDueLimits({ tier: '', status: 'past_due' }))
{
  const a = billingAlertOf({ status: 'past_due', tier: 'pro' })
  check('the banner says new AI work is paused until it is paid', !!a && a.kind === 'past_due' && a.limited === true && /paused until it is paid/.test(billingAlertWords(a!).text))
}
check('the pause names Billing and keeps what was made', /Update your card under Billing/.test(PAST_DUE_PAUSE) && /Everything you made is still here/.test(PAST_DUE_PAUSE))
{
  const S = read('lib/ai-spend.ts')
  check('the AI gate pauses a past due member before anything else',
    /const pastDue = pastDueLimits\(\{\s*tier: t,\s*status: \(row\?\.subscription_status/.test(S) && /if \(status\.pastDue\) \{\s*return NextResponse\.json\(\{ error: status\.plus \? PLUS_PAST_DUE_PAUSE : PAST_DUE_PAUSE/.test(S))
}

// ── Plus to Pro: Pro's free week ─────────────────────────────────────────
check('Plus to Pro monthly is the move the free week applies to',
  plusToProMonthly({ fromPriceId: TRYBE_MONTH_PRICE_ID, tier: 'pro', interval: 'month', status: 'active' }))
check('Pro yearly, a move from anything but Plus, and an ended subscription get no free week',
  !plusToProMonthly({ fromPriceId: TRYBE_MONTH_PRICE_ID, tier: 'pro', interval: 'year', status: 'active' })
  && !plusToProMonthly({ fromPriceId: 'price_not_plus', tier: 'pro', interval: 'month', status: 'active' })
  && !plusToProMonthly({ fromPriceId: TRYBE_MONTH_PRICE_ID, tier: 'pro', interval: 'month', status: 'canceled' }))
check('a customer who had any other plan before has had their free week chance',
  onlyPlusBefore([{ id: 's1', status: 'active', items: { data: [{ price: { id: TRYBE_MONTH_PRICE_ID } }] } }])
  && !onlyPlusBefore([{ id: 's1', status: 'active', items: { data: [{ price: { id: TRYBE_MONTH_PRICE_ID } }] } }, { id: 's0', status: 'canceled', items: { data: [{ price: { id: 'price_pro_old' } }] } }]))
check('the first Pro charge is 7 days out', freeWeekEnd(0) === 7 * 86_400)
check('the free week runs at a quarter: a trialing Pro member counts from the trial start',
  introStart({ tier: 'pro', subscription_status: 'trialing', subscribed_at: '2026-11-01T00:00:00.000Z', subscription_period_start: '2026-12-20T00:00:00.000Z', subscription_period_end: '2026-12-27T00:00:00.000Z' }) === '2026-12-20T00:00:00.000Z'
  && introStart({ tier: 'pro', subscription_status: 'active', subscribed_at: '2026-11-01T00:00:00.000Z', subscription_period_start: '2026-12-27T00:00:00.000Z', subscription_period_end: '2027-01-27T00:00:00.000Z' }) === '2026-11-01T00:00:00.000Z')
check('Plus members are told about the free week once, with its conditions', /7 days free if you never had Pro/.test(PLUS_TO_PRO_WORDS) && /one free week per creator/.test(PLUS_TO_PRO_WORDS) && /unused TRYBE MVP Plus time/.test(PLUS_TO_PRO_WORDS))
{
  const C = read('app/api/stripe/checkout/route.ts')
  check('the plan change starts the week, records it, and charges nothing now',
    /trial_end: weekEnd/.test(C) && /recordPlusProWeek\(/.test(C) && /freeWeek: true/.test(C))
  check('the preview says nothing is charged today when the week applies', /chargeNow: 0/.test(read('app/api/stripe/preview-upgrade/route.ts')) && /freeWeek: true/.test(read('app/api/stripe/preview-upgrade/route.ts')))
}

// ── Blog pins count in the pins a month ──────────────────────────────────
check('the pins allowance counts product pins and blog pins', PIN_FEATURES.includes('amazon_pin') && PIN_FEATURES.includes('blog_pin'))
{
  const B = read('lib/blog-pin-cap.ts'), R = read('app/api/blog/pinterest-post/route.ts'), Q = read('app/api/cron/process-scheduled/route.ts')
  check('a blog pin is written down as one pin', /feature: 'blog_pin'/.test(B) && /checkUsageCap\(null, userId, PIN_FEATURES/.test(B))
  check('the Pin button refuses a blog pin once the pins are used, and counts the one it posts', /blogPinCapBlock\(/.test(R) && /recordBlogPin\(/.test(R))
  check('a scheduled blog pin is refused the same way, and counted', /const pinsLeft = await blogPinCapBlock\(/.test(Q) && /recordBlogPin\(/.test(Q))
  check('the usage page and the product pin gate count both', /PIN_FEATURES/.test(read('app/api/usage/summary/route.ts')) && !/countFeatures\(\['amazon_pin'\]/.test(read('app/api/usage/summary/route.ts')) && /PIN_FEATURES/.test(read('app/api/youtube/generate-thumbnail/route.ts')))
}

// ── No voice credits ─────────────────────────────────────────────────────
check('the voice credit ledger is gone', !existsSync('lib/dub-credits.ts'))
{
  const D = read('lib/dub-target.ts')
  check('every dub uses the standard voice', /await synthesizeSpeech\(script\)/.test(D) && !/clonedDubsRemaining|outOfCredits|spendDubCredit/.test(D))
  check('no screen shows or spends a voice credit',
    !/credits/.test(read('app/api/voice-clone/status/route.ts').replace(/NO VOICE CREDITS/g, ''))
    && !/your-voice credits|1 credit per market|Credits added to your account/.test(read('components/launchpad/StorefrontStage.tsx'))
    && !/clonedDubsRemaining|outOfCredits/.test(read('app/api/global-sync/dub/route.ts')))
}

// ── A team member never reads the WordPress app password or posting key ──
{
  const m = 'supabase/migrations/504_va_no_wordpress_secrets.sql'
  const sql = existsSync(m) ? read(m) : ''
  check('migration 504 drops the team member read of the owner\u2019s sites and keeps the owner\u2019s own',
    /drop policy if exists "VAs see owner sites" on public\.wordpress_sites;/.test(sql)
    && /create policy wordpress_sites_select_own on public\.wordpress_sites\s+for select\s+to authenticated\s+using \(auth\.uid\(\) = user_id\);/.test(sql)
    && /do \$\$/.test(sql))
  const W = read('lib/wordpress-sites.ts')
  check('the server reads the owner\u2019s sites with its own key, so a team member still publishes',
    /const siteReader = \(_sb: Client\): Client => createAdminClient\(\)/.test(W) && (W.match(/await siteReader\(supabase\)/g) || []).length === 5 && !/await supabase\s*\.from\('wordpress_sites'\)\s*\.select\('id, label, url, username, app_password/.test(W))
  check('the sites list the browser gets leaves the password and posting key out',
    /appPassword: _pw, apiToken: _tok, \.\.\.rest/.test(read('app/api/wordpress/sites/route.ts')))
  check('the YouTube channels page reads a team member\u2019s sites with the server key', /const siteSb = isOwner \? sb : \(createAdminClient\(\) as any\)/.test(read('app/api/youtube/channels/route.ts')))
}

// ── A paid signup confirms the email first ───────────────────────────────
check('paid signups confirm the email first', PAID_SIGNUP_CONFIRMS_EMAIL === true)
check('the confirmation link opens the plan\u2019s checkout, yearly kept',
  paidCheckoutPath('pro', 'year') === '/billing?checkout=pro&interval=year'
  && JSON.stringify(checkoutFromQuery(new URLSearchParams('checkout=pro&interval=year'), ['pro'])) === '{"tier":"pro","interval":"year"}'
  && checkoutFromQuery(new URLSearchParams('checkout=studio'), ['pro']) === null)
check('a referral or coupon id from the account is only ever a short id', metaId('5b1d0f5e-2c1a-4f5e-9a1b-111122223333') !== null && metaId('a b') === null && metaId(42) === null)
{
  const F = read('components/auth/SignupForm.tsx'), R = read('app/api/auth/signup-paid/route.ts'), B = read('app/(dashboard)/billing/page.tsx'), C = read('app/api/stripe/checkout/route.ts')
  check('the form skips the one step signup and sends the confirmation email for a paid plan',
    /if \(paidTier && !PAID_SIGNUP_CONFIRMS_EMAIL\) \{/.test(F) && /paidTier \? paidCheckoutPath\(paidTier, annual \? 'year' : 'month'\)/.test(F) && /\.\.\.paidMeta \}/.test(F))
  check('the one step route makes no confirmed account while the switch is on',
    /if \(PAID_SIGNUP_CONFIRMS_EMAIL\) \{\s*return NextResponse\.json\(\{ error: PAID_SIGNUP_CONFIRM_FIRST/.test(R) && R.indexOf('if (PAID_SIGNUP_CONFIRMS_EMAIL)') < R.indexOf('email_confirm: true'))
  check('Billing opens the asked checkout through the same preview as a button press', /void selectPlan\(ask\.tier, ask\.interval\)/.test(B) && /if \(data\.kind === 'new'\) \{ void upgrade\(t, interval\); return \}/.test(B))
  check('checkout keeps the affiliate referral and coupon from the signup', /const refId = referral \|\| metaId\(meta\[SIGNUP_META\.referral\]\)/.test(C) && /client_reference_id: refId/.test(C) && /couponToApply\(stripe, couponId \|\| metaId\(meta\[SIGNUP_META\.coupon\]\)/.test(C))
  check('the email step says checkout comes after the link', /MVP opens secure checkout for/.test(F))
}

// ── Every Amazon link says it is one ─────────────────────────────────────
{
  const note = (h: string) => noteAmazonLinks(h)
  const plain = note('<p>I love the <a href="https://www.amazon.com/dp/B0ABCDEFGH">Ninja blender</a>, truly.</p>')
  check('a plain Amazon link gets "(Amazon affiliate link)" right after it',
    plain.added === 1 && /Ninja blender<\/a> <span class="mvp-aff-note"[^>]*>\(Amazon affiliate link\)<\/span>, truly/.test(plain.html))
  check('the note says exactly "(Amazon affiliate link)"', AMAZON_LINK_NOTE === '(Amazon affiliate link)')
  check('a second pass adds nothing (every save runs it)', note(plain.html).added === 0 && note(plain.html).html === plain.html)
  check('a link whose words name Amazon is left alone', note('<a href="https://amzn.to/x">Check today\u2019s price on Amazon</a>').added === 0)
  check('a link followed by "on Amazon" is left alone', note('<p><a href="https://amzn.to/y">this one</a> on Amazon.</p>').added === 0)
  check('a picture link is left alone', note('<a href="https://amazon.com/dp/B1"><img src="x.jpg" alt=""></a>').added === 0)
  check('a short link MVP marked as Amazon gets the note', note('<a href="https://geni.us/abc" data-store="amazon">Vitamix</a>').added === 1)
  check('an unmarked short link and other stores are untouched',
    note('<a href="https://geni.us/abc">Vitamix</a> and <a href="https://www.walmart.com/ip/1">Walmart pick</a>').added === 0)
  const btn = note('<div class="wp-block-button"><a class="wp-block-button__link wp-element-button" href="https://www.amazon.com/dp/B0ABCDEFGH">Grab the Ninja</a></div>')
  check('a button keeps the note inside it, so the button block stays whole',
    btn.added === 1 && /Grab the Ninja <span class="mvp-aff-note"[^>]*>\(Amazon affiliate link\)<\/span><\/a><\/div>$/.test(btn.html) && note(btn.html).added === 0)
  check('Amazon addresses are known by host, country stores and amzn.to included',
    isAmazonHref('https://www.amazon.co.uk/dp/B0') && isAmazonHref('https://amzn.to/3x') && isAmazonHref('https://a.co/d/1') && !isAmazonHref('https://notamazon.com/x') && !isAmazonHref('https://amazon.evil.com/x'))
  check('two links in a row each get their own note',
    note('<a href="https://amazon.com/dp/B1">One</a> or <a href="https://amazon.com/dp/B2">Two</a>').added === 2)
  check('MVP marks the inline links it makes for an Amazon product',
    /data-store="amazon"/.test(injectInlineAffiliateLinks('<p>The Ninja blender is great.</p>', 'Ninja blender', 'https://geni.us/n', { amazon: true }))
    && !/data-store/.test(injectInlineAffiliateLinks('<p>The Ninja blender is great.</p>', 'Ninja blender', 'https://geni.us/n')))
  check('a multi product video\u2019s Amazon links are marked too', /data-store="amazon"/.test(linkFirstMention('<p>Then the Vitamix.</p>', 'Vitamix', 'https://bit.ly/v', { amazon: true })))
  const W = read('services/wordpress/index.ts')
  const heal = W.slice(W.indexOf('private healBlocks'), W.indexOf('async createPost'))
  check('every post body MVP sends to WordPress gets the note (create and update both heal)',
    /noteAmazonLinks\(post\.content\)/.test(heal) && (W.match(/post = this\.healBlocks\(post\)/g) || []).length >= 2)
  check('blog, campaign and Levanta posts mark their Amazon links',
    /amazon: !retailerLabel && \(!!effectiveAsin/.test(read('app/api/blog/generate/route.ts'))
    && /\{ max: 3, amazon: true \}/.test(read('app/api/campaigns/generate/route.ts'))
    && /\{ max: 3, amazon: true \}/.test(read('app/api/levanta/generate/route.ts')))
}

// ── Rewrites read the live post first, always ───────────────────────────
{
  const at = (p: string) => read(p)
  const AR = at('app/api/articles/refresh/route.ts')
  check('articles refresh reads the live post and stops when it cannot',
    /const live = await wpService\.readRawPost\(/.test(AR) && /if \(!live\.ok\) \{[\s\S]{0,240}nothing was changed/.test(AR) && /const existingHtml = live\.content/.test(AR) && !/post\.content as string\)\) \|\| ''/.test(AR))
  const LT = at('app/api/seo/link-to/route.ts')
  check('link to reads the live post and stops when it cannot (no saved copy, no page as shown)',
    /if \(!raw\.ok \|\| !raw\.content\.trim\(\)\)/.test(LT) && /const body = raw\.content/.test(LT) && !/from\.content \|\| ''/.test(LT) && !/getPostContent/.test(LT))
  const RI = at('app/api/blog/refresh-images/route.ts')
  check('refresh images replaces pictures in the live post, read before anything is billed',
    /const liveBody = liveRead\.content/.test(RI) && /const stripped = liveBody\.replace/.test(RI) && RI.indexOf('readRawPost(') < RI.indexOf('FAL_KEY'))
  const CR = at('app/api/campaigns/refresh-image/route.ts')
  check('campaign picture refresh mends the product box in the live post',
    /content = liveRead\.content/.test(CR) && CR.indexOf('readRawPost(') < CR.indexOf('buildCampaignHero('))
  const DP = at('app/api/deals/refresh-price/route.ts')
  check('deal price refresh corrects the live post, read before the AI pass',
    /const oldContent = liveRead\.content/.test(DP) && DP.indexOf('readRawPost(') < DP.indexOf('messages.create('))
  const DR = at('app/api/deals/route.ts')
  check('the deal refresh in Deal Radar reads the live post too', /const oldContent = liveRead\.content/.test(DR))
  const FX = at('app/api/blog/fix-affiliate-links/route.ts')
  check('fix affiliate links swaps links in each live post, and names a post it could not read',
    /original = liveRead\.content/.test(FX) && /could not read the post as it is on WordPress now/.test(FX) && /await postCtx\.wpService\.updatePost\(/.test(FX))
  check('the picture rehost (button and sweep) reads each live post',
    /readLive: async \(id\) =>/.test(at('lib/rehost-sweep.ts')) && /readLive: async \(id\) =>/.test(at('app/api/blog/rehost-images/route.ts')) && /html = live\.content/.test(at('lib/rehost-run.ts')))
}

// ── Ad Watch: a brand whose ads all stopped says Stopped ─────────────────
{
  const now = Date.parse('2026-12-20T12:00:00Z')
  const brand = (key: string, name: string): BrandRow => ({ brandKey: key, brandId: key.slice(2), name, pageIds: ['1'], lastScannedAt: '2026-12-20T10:00:00Z', prevScannedAt: '2026-12-18T10:00:00Z', read: 40, expected: null, complete: true, incompleteWhy: null, creatorAds: 0, creatorAdsWithId: 0, paysOnSpend: false, notConnected: false, otherAdvertisers: [] })
  const ad = (id: string, key: string, name: string, stoppedOn: string | null): AdRow => ({ libraryId: id, brandKey: key, brandName: name, pageId: '1', header: `Gomin Planet with ${name}`, kind: 'partnership-mine', startedOn: '2026-12-01', firstSeenAt: '2026-12-05T10:00:00Z', lastSeenAt: stoppedOn ? `${stoppedOn}T10:00:00Z` : '2026-12-20T10:00:00Z', stoppedOn, landingUrl: 'https://shop.example/?trybe=a1a1a1a1', landingDomain: 'shop.example', trybeVideoId: 'a1a1a1a1', adText: null, cta: null, mediaUrl: null, foundBy: 'page', grouped: null })
  const v = adWatchView(
    [ad('100000000000001', 't:a', 'Alpha', null), ad('100000000000002', 't:b', 'Bravo', '2026-12-18'), ad('100000000000003', 't:b', 'Bravo', '2026-12-18')],
    [brand('t:a', 'Alpha'), brand('t:b', 'Bravo'), brand('t:c', 'Charlie'), { ...brand('t:d', 'Delta'), lastScannedAt: null, prevScannedAt: null }],
    [], { memberNames: ['Gomin Planet'], now })
  const by = (name: string) => v.brands.find((b) => b.name === name)
  check('a brand with ads running is Running', by('Alpha')?.state === 'running')
  check('a brand whose ads all stopped is Stopped, with how many and when', by('Bravo')?.state === 'stopped' && by('Bravo')?.stopped === 2 && by('Bravo')?.lastStopped === '2026-12-18')
  check('its note says Stopped and none runs now, never "no ads were found"', /^Stopped: all 2 ads that ran your videos here have stopped, the last seen running on Dec 18\. None runs now\.$/.test(by('Bravo')?.note || ''))
  check('a brand with no ads ever is "none", and an unread one "not scanned"', by('Charlie')?.state === 'none' && by('Delta')?.state === 'not scanned')
  check('running brands come first, then stopped ones', v.brands.map((b) => b.name).join(',') === 'Alpha,Bravo,Charlie,Delta')
  check('the totals count the stopped brands', v.totals.stoppedBrands === 1)
  const alert = v.alerts.find((a) => a.kind === 'stopped' && a.brand === 'Bravo')
  check('the alert says the brand stopped and none runs now', !!alert && /Bravo stopped: all 2 ads running your videos there stopped since the last scan, and none runs now\./.test(alert.text))
  check('the state rule', brandStateOf({ scanned: true, running: 0, stopped: 3 }) === 'stopped' && brandStateOf({ scanned: true, running: 1, stopped: 3 }) === 'running' && brandStateOf({ scanned: false, running: 0, stopped: 3 }) === 'not scanned')
  const UI = read('components/labs/TrybeAdWatch.tsx')
  check('the By brand table shows the state beside each brand, and the empty line names stopped ads', /<StatePill state=\{b\.state\} \/>/.test(UI) && /stopped: \{ words: 'Stopped'/.test(UI) && /v\.totals\.stoppedBrands > 0/.test(UI))
}

// ── The TikTok Shop showcase link is used ────────────────────────────────
{
  const FL = read('app/api/blog/from-link/route.ts'), CM = read('app/api/blog/comparison/route.ts')
  check('the link writer sends an Amazon product to the showcase, ahead of Levanta and Passport',
    /if \(flShowcase\) affiliateUrl = flShowcase/.test(FL) && FL.indexOf('if (flShowcase) affiliateUrl = flShowcase') < FL.indexOf('const flLevanta = affiliateUrl ? null'))
  check('its buttons then name TikTok Shop and its disclosure stops naming Amazon Associates',
    /const linkStore = tiktokProductId \|\| viaShowcase \? 'TikTok Shop'/.test(FL) && /viaShowcase && !\(brand\?\.affiliate_disclaimer as string\) \? SHOWCASE_DISCLAIMER/.test(FL))
  check('the comparison writer swaps each Amazon product to the showcase and names TikTok Shop',
    /if \(r\.store === 'Amazon'\) \{ r\.affiliateUrl = cmpShowcase; r\.store = 'TikTok Shop' \}/.test(CM) && /\$\{scrub\(shownDisclaimer\)\}/.test(CM))
}

// ── Team members use the owner's allowance; a failed card pauses any plan ──
// (Seb, 2026-12-20: "if you invite VAs to your account, they are going to use
// your allowance, not their own made up new allowance", "Team members stay on
// their own plan", "The cards that are failed should be paused to any card")
check('TRYBE uses stay on the team member\u2019s own plan',
  countsOnOwnPlan('trybe_video_plan') && countsOnOwnPlan('trybe_brief_read') && countsOnOwnPlan('studio_scripts') && countsOnOwnPlan('review_edit_trybe') && countsOnOwnPlan('music_bed'))
check('everything else counts on the owner: Co-Pilot, the assistant, pins, thumbnails, X posts',
  !countsOnOwnPlan('yt_meta_title_strategist') && !countsOnOwnPlan('assistant_message') && !countsOnOwnPlan('amazon_pin') && !countsOnOwnPlan('blog_pin') && !countsOnOwnPlan('yt_thumb_gptimage') && !countsOnOwnPlan('x_post') && !countsOnOwnPlan('shorts_render') && !countsOnOwnPlan(''))
check('a cap counts on the member only when every feature it counts is TRYBE\u2019s',
  allCountOnOwnPlan(['trybe_video_plan']) && !allCountOnOwnPlan(['amazon_pin', 'blog_pin']) && !allCountOnOwnPlan(['trybe_brief_read', 'assistant_message']) && !allCountOnOwnPlan([]))
{
  const U = read('lib/ai-usage.ts')
  check('every recorded use is written under the account it counts on',
    /const userId = await usageUserFor\(o\.userId, o\.feature\)\s*await insertRow\(o, userId\)/.test(U) && /knownAllowanceOwner\(o\.userId\)/.test(U) && /usageUserFor\(o\.userId, o\.feature\)\s*\.then\(\(userId\) => insertRow\(o, userId\)\)/.test(U) && !/user_id: o\.userId/.test(U))
  const B = read('lib/billing-owner.ts')
  check('the owner is read from a seat not revoked, kept a while, and a failed read counts on the member',
    /\.from\('agency_members'\)/.test(B) && /\.is\('revoked_at', null\)/.test(B) && /KEEP_MS = 5 \* 60_000/.test(B) && /if \(error\) return id/.test(B) && /catch \{\s*return id\s*\}/.test(B) && /if \(countsOnOwnPlan\(feature\)\) return userId/.test(B))
  const C = read('lib/usage-cap.ts')
  check('every cap counts the owner\u2019s uses, TRYBE\u2019s excepted',
    /const countUser = allCountOnOwnPlan\(features\) \? userId : await allowanceOwnerOf\(userId\)/.test(C) && /\.eq\('user_id', countUser\)/.test(C))
  const S = read('lib/ai-spend.ts')
  check('the AI ceiling, plan, billing month and failed card are the owner\u2019s',
    /const billUser = opts\.own \? userId : await allowanceOwnerOf\(userId\)/.test(S) && /const row = await integrationsRowFor\(billUser\)/.test(S) && /const t = forOwner \? normalizeTier\(row\?\.tier\) : normalizeTier\(tier\)/.test(S) && /monthlyAiSpendUsd\(billUser, since\)/.test(S) && /if \(forOwner && !row\)/.test(S))
  const routes = ['app/api/labs/trybe/route.ts', 'app/api/labs/trybe-batch/route.ts', 'app/api/labs/trybe-studio/route.ts', 'app/api/music-bed/route.ts']
  check('every TRYBE AI gate keeps the team member on their own plan',
    routes.every((p) => { const r = read(p); const all = (r.match(/spendGate\(/g) || []).length; const own = (r.match(/spendGate\([^)]*own: true/g) || []).length; return all > 0 && all === own }))
  const A = read('app/api/assistant/chat/route.ts')
  check('the assistant reads the owner\u2019s plan and counts the owner\u2019s messages',
    /const allowanceId = await allowanceOwnerOf\(user\.id\)/.test(A) && /\.eq\('user_id', allowanceId\)\.single\(\)/.test(A) && /sb, allowanceId, PRIMARY_FEATURE\.assistant/.test(A) && /spendGate\(allowanceId, tier\)/.test(A))
  const M = read('app/api/youtube/generate-metadata/route.ts')
  check('Co-Pilot counts a team member\u2019s runs in the owner\u2019s allowance',
    /subscribedAtFor\(ownerId\)/.test(M) && /supabase, ownerId, PRIMARY_FEATURE\.metadata/.test(M) && /spendGate\(ownerId, tier\)/.test(M))
  check('thumbnails, pins and designs read the owner\u2019s plan',
    /\.eq\('user_id', allowanceId\)\s*\.single\(\)/.test(read('app/api/youtube/generate-thumbnail/route.ts')) && /supabase, allowanceId, capFeatures, capLimit/.test(read('app/api/youtube/generate-thumbnail/route.ts')) && /const userId = await allowanceOwnerOf\(callerId\)/.test(read('lib/thumb-cap.ts')))
  check('X posts, blog pins and Find moments count on the owner',
    (read('lib/x-cap.ts').match(/const userId = await allowanceOwnerOf\(callerId\)/g) || []).length === 2 && /const userId = await allowanceOwnerOf\(callerId\)/.test(read('lib/blog-pin-cap.ts')) && /const userId = await allowanceOwnerOf\(callerId\)/.test(read('lib/find-moments-limit.ts')))
  const R = read('app/api/youtube/shorts/render/route.ts')
  check('a team member\u2019s Short is checked against the owner\u2019s count, never claimed under their own',
    /if \(teamMember\) \{\s*const used = await checkUsageCap\(supabase, allowanceId, PRIMARY_FEATURE\.short/.test(R) && /teamMember\s*\? \{ data: null, error: null \}/.test(R))
  check('a team member\u2019s usage bar shows the owner\u2019s plan and counts',
    /const allowanceId = await allowanceOwnerOf\(user\.id\)/.test(read('app/api/usage/summary/route.ts')) && !/'user_id', user\.id/.test(read('app/api/usage/summary/route.ts')))
  check('the Team page says it, and that TRYBE stays on their own plan',
    /never in an allowance of their own/.test(read('app/(dashboard)/agency/page.tsx')) && /In TRYBE each VA stays on their own TRYBE plan/.test(read('app/(dashboard)/agency/page.tsx')))
}
check('a TRYBE MVP Plus member whose card failed is limited',
  pastDueLimits({ tier: 'trial', status: null, trybePlan: 'month', trybePlanStatus: 'past_due' }) && plusPastDue({ trybePlan: 'month', trybePlanStatus: 'unpaid' }))
check('Plus paid, Free with no plan, and admin are not limited',
  !pastDueLimits({ tier: 'trial', status: null, trybePlan: 'month', trybePlanStatus: 'active' }) && !pastDueLimits({ tier: 'trial', status: 'past_due', trybePlan: null, trybePlanStatus: null }) && !pastDueLimits({ tier: 'admin', status: null, trybePlan: 'month', trybePlanStatus: 'past_due' }))
{
  const a = billingAlertOf({ status: null, tier: 'trial', trybePlan: 'month', trybePlanStatus: 'past_due' })
  check('the Plus banner names TRYBE MVP Plus and says its AI is paused',
    !!a && a.kind === 'past_due' && a.limited === true && (a as { plus?: boolean }).plus === true && /TRYBE MVP Plus payment did not go through/.test(billingAlertWords(a!).text) && /paused until it is paid/.test(PLUS_PAST_DUE_PAUSE))
  check('the banner reads Plus\u2019s own status',
    /trybePlanStatus: row\?\.trybe_plan_status \?\? null/.test(read('app/api/stripe/billing-alert/route.ts')) && /select\('\*'\)/.test(read('app/api/stripe/billing-alert/route.ts')))
}

// THE MVP VIDEO KIT FOR EVERY TRYBE MEMBER (Seb, 2026-12-20: "share the MVP
// Video Kit with all TrybeMVP Users.. as a link and banner that is prominent..
// with details on what it is").
{
  const words = [VIDEO_KIT_LINK_TEXT, VIDEO_KIT_SHORT_LINK_TEXT, VIDEO_KIT_TITLE, VIDEO_KIT_LINE, VIDEO_KIT_DOWNLOAD_HINT, VIDEO_KIT_SMALL_LINE, ...VIDEO_KIT_FACTS.flatMap((f) => [f.title, f.line])]
  check('the kit is Seb\u2019s public GitHub repository, the same one the win-back email sends people to',
    VIDEO_KIT_URL === 'https://github.com/gominplanet/mvp-video-kit' && EMAIL_KIT_URL === VIDEO_KIT_URL)
  check('lib/video-kit has no imports', !/^import /m.test(read('lib/video-kit.ts')))
  check('every kit link names GitHub', /on GitHub$/.test(VIDEO_KIT_LINK_TEXT) && /on GitHub$/.test(VIDEO_KIT_SHORT_LINK_TEXT))
  check('the banner says what the kit is and does', /Claude Code/.test(VIDEO_KIT_TITLE) && /writes the scripts from the footage/.test(VIDEO_KIT_LINE) && /captions, titles and music/.test(VIDEO_KIT_LINE))
  check('"free" is never misread: it says Claude Code needs a paid Claude plan, and that it runs on their own computer, not in MVP',
    VIDEO_KIT_FACTS.some((f) => /Claude Pro or Max plan, paid to Anthropic/.test(f.line)) && VIDEO_KIT_FACTS.some((f) => /not inside MVP/.test(f.line)))
  check('it says nothing is posted for the member, and how it updates',
    VIDEO_KIT_FACTS.some((f) => /nothing is ever posted for you/.test(f.line)) && VIDEO_KIT_FACTS.some((f) => /\/update-kit/.test(f.line)))
  check('it says how to download it', /green Code button, then Download ZIP/.test(VIDEO_KIT_DOWNLOAD_HINT))
  check('no dashes and no year in its words', words.every((w) => !/[\u2013\u2014]| - /.test(w) && !/\b20\d\d\b/.test(w)))
  const B = read('components/trybe/VideoKitBanner.tsx')
  check('the banner links to the kit in a new tab, with the GitHub words, in full and folded',
    (B.match(/href=\{kit\.url\} target="_blank" rel="noopener noreferrer"/g) || []).length === 2 && /\{kit\.linkText\}/.test(B) && /kit\.shortLinkText/.test(B))
  check('folding keeps one line with the link, so it never goes away', /if \(phone \|\| small\)/.test(B) && /\{kit\.smallLine\}/.test(B))
  check('the banner shows the vertical kit unless told otherwise, with the same words as before',
    /kit = VERTICAL_KIT/.test(B) && VERTICAL_KIT.url === VIDEO_KIT_URL && VERTICAL_KIT.linkText === VIDEO_KIT_LINK_TEXT && VERTICAL_KIT.line === VIDEO_KIT_LINE && VERTICAL_KIT.facts === VIDEO_KIT_FACTS && VERTICAL_KIT.smallLine === VIDEO_KIT_SMALL_LINE)
  {
    // ONE BUTTON AT THE TOP SINCE 2026-12-22 (Seb, option B of the TRYBE page top):
    // the banner made the page too long before the menu.
    const O = read('components/labs/TrybeOutreach.tsx')
    check('every member with TRYBE has it at the top of TRYBE as one button: the TRYBE-only app\u2019s top bar, beside Your week for Pro, never the Amazon preview',
      /<VideoKitButton compact \/>/.test(read('components/layout/TrybeFrame.tsx')) && /const kitHere = !frame/.test(O) && /\{kitHere && <span className="ml-auto"><VideoKitButton \/><\/span>\}/.test(O)
      && /\{!preview && \(\(\) => \{\n\s*const parts: Array/.test(O) && !/<VideoKitBanner/.test(O))
    const K = read('components/trybe/VideoKitButton.tsx')
    check('the button still says what the kit is, with the banner\u2019s words and its GitHub link in a new tab',
      /\{kit\.title\}/.test(K) && /\{kit\.line\}/.test(K) && /kit\.facts\.map/.test(K) && /href=\{kit\.url\} target="_blank" rel="noopener noreferrer"/.test(K) && /\{kit\.linkText\}/.test(K) && /\{kit\.downloadHint\}/.test(K))
  }
  check('the phone page shows it as one line', /<VideoKitBanner phone \/>/.test(read('app/(dashboard)/trybe/page.tsx')))
  check('the TRYBE account menu links to it by name', /href=\{VIDEO_KIT_URL\}[^\n]*MVP Video Kit on GitHub<\/a>/.test(read('components/layout/TrybeFrame.tsx')))
}

// THE MVP HORIZONTAL VIDEO KIT FOR PRO (Seb, 2026-12-20: "This is what's going
// to replace any form of editing for YouTube videos and Amazon videos as well.
// So have this available to any paying MVP Pro affiliate").
{
  const H = HORIZONTAL_KIT
  const words = [H.linkText, H.shortLinkText, H.title, H.line, H.downloadHint, H.smallLine, H.tag, HORIZONTAL_KIT_NOT_YET, ...H.facts.flatMap((f) => [f.title, f.line]), ...HORIZONTAL_KIT_DOES.flatMap((d) => [d.title, d.line])]
  check('the horizontal kit is Seb\u2019s public GitHub repository', H.url === 'https://github.com/gominplanet/mvp-horizontal-video-kit')
  check('MVP shows it to Pro and the team only, never to TRYBE MVP Free, the Amazon plan or the legacy plans',
    horizontalKitFor('pro') && horizontalKitFor('admin') && !horizontalKitFor('trial') && !horizontalKitFor('amazon') && !horizontalKitFor('creator') && !horizontalKitFor('studio') && !horizontalKitFor(null))
  check('its links name GitHub', /on GitHub$/.test(H.linkText) && /on GitHub$/.test(H.shortLinkText))
  check('it says what it makes: 16:9 reviews for YouTube and Amazon, with thumbnails', /YouTube and Amazon/.test(H.title) && /16:9 review for Amazon or YouTube/.test(H.line) && /three thumbnails/.test(H.line))
  check('it says it runs on their own computer and needs a paid Claude plan', H.facts.some((f) => /Claude Pro or Max plan, paid to Anthropic/.test(f.line)) && H.facts.some((f) => /Windows 10 or 11/.test(f.line)))
  check('it says what is not in it yet, and that nothing is posted for them', /captions and music/.test(HORIZONTAL_KIT_NOT_YET) && H.facts.some((f) => /Nothing is ever posted for you/.test(f.line)))
  check('no dashes and no year in its words', words.every((w) => !/[\u2013\u2014]| - /.test(w) && !/\b20\d\d\b/.test(w)))
  check('it folds on its own, apart from the vertical kit', H.bannerKey !== VERTICAL_KIT.bannerKey)
  const P = read('components/video-kit/HorizontalKitForPro.tsx')
  check('the Pro banner asks the plan before it shows', /if \(!horizontalKitFor\(tier\)\) return null/.test(P) && /<VideoKitBanner kit=\{HORIZONTAL_KIT\} \/>/.test(P))
  const D = read('app/(dashboard)/dashboard/page.tsx')
  check('Pro sees it on the dashboard, in both looks', (D.match(/<HorizontalKitForPro \/>/g) || []).length === 2)
  check('and where they make and post videos: Drop, Bulk Amazon upload, and the closed Review Editor and Dead Space',
    /<HorizontalKitForPro/.test(read('app/(dashboard)/drop/page.tsx')) && /<HorizontalKitForPro/.test(read('app/(dashboard)/liftoff/page.tsx')) && /<HorizontalKitForPro[^\n]*<ReviewEditor editingOff \/>/.test(read('app/(dashboard)/review-editor/page.tsx')) && /<VideoEditingOff feature="Dead Space" \/><HorizontalKitForPro \/>/.test(read('app/(dashboard)/dead-space/page.tsx')))
  const S = read('components/layout/DashboardShellV2.tsx')
  check('the Make videos menu has Video Kits for Pro', /href: '\/video-kit'[^\n]*label: 'Video Kits', gate: horizontalKitFor\(effectiveTier\)/.test(S))
  const V = read('app/(dashboard)/video-kit/page.tsx')
  check('the Video Kits page shows the horizontal kit to Pro only, and the vertical kit to everyone', /const pro = horizontalKitFor\(tier\)/.test(V) && /\{pro && \(/.test(V) && /<VideoKitBanner kit=\{VERTICAL_KIT\} \/>/.test(V))
  check('search finds it by what it does', /label: 'Video Kits', href: '\/video-kit'[^\n]*edit my review/.test(read('lib/app-search-index.ts')))
  check('it is not sold on the public pages or the pricing table', !/mvp-horizontal-video-kit|Horizontal Video Kit/.test(read('components/landing/AdPricingTable.tsx')))
}

if (failures.length) {
  console.error(`Seb's decisions: ${failures.length} failed`)
  for (const f of failures) console.error('  ✗ ' + f)
  process.exit(1)
}
console.log(`Seb's decisions: all ${passed} checks passed`)
