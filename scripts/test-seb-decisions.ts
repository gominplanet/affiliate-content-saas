// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// SEB'S ANSWERS TO THE OVERNIGHT AUDIT (2026-12-20), held in place:
//   - yearly members get the full month from day 1 (no first week quarter),
//   - the AI ceiling counts by the billing month, and its pause names the
//     billing day, never "the 1st",
//   - articles have their own 10 a month and no longer use one of the 20 new
//     blog posts (the database gate, migration 503, and every meter agree).
//
// Run: npx tsx scripts/test-seb-decisions.ts
import { readFileSync, existsSync } from 'node:fs'
import { introStart, YEARLY_PERIOD_MIN_DAYS } from '../lib/intro-allowance'
import { TIERS, articlesCapFor, NOT_ARTICLE, ARTICLES_10_FROM_ISO, proAiCeilingUsd } from '../lib/tier'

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
  check('spendStatus reads the billing window from the member’s row', /const row = await integrationsRowFor\(userId\)/.test(S) && /const win = billingWindow\(\{/.test(S))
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

if (failures.length) {
  console.error(`Seb's decisions: ${failures.length} failed`)
  for (const f of failures) console.error('  ✗ ' + f)
  process.exit(1)
}
console.log(`Seb's decisions: all ${passed} checks passed`)
