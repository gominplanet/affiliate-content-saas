// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE DAILY CC CATALOGUE CLEANUP (Seb, 2026-12-07: "Yes, do the cleanup of
// the catalog"), and the two Amazon calls Seb chose to keep the same day.
//
// Run: npx tsx scripts/test-cc-prune.ts
import { readFileSync } from 'node:fs'
import { CC_PRUNE_DAYS, CC_PRUNE_FLAG, ccPruneWords } from '../lib/cc-prune'
import { isAmazonPageUrl, isAmazonShortLink } from '../lib/amazon-page-guard'

const read = (p: string) => readFileSync(p, 'utf8')
const fails: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) fails.push(`${name}${detail !== undefined ? ` ${JSON.stringify(detail)}` : ''}`) }

const SQL = read('supabase/migrations/485_cc_catalog_prune.sql')
check('only campaigns that ended before the cutoff are removed', /where c\.ends_at < v_cutoff/.test(SQL) && /v_cutoff date := \(now\(\) - make_interval\(days => greatest\(coalesce\(p_days, 7\), 1\)\)\)::date/.test(SQL))
check('a campaign a member joined is never removed', /not exists \(select 1 from cc_accepted_campaigns a where a\.campaign_id = c\.campaign_id\)/.test(SQL))
check('a campaign in a member’s library is never removed', /not exists \(select 1 from campaigns m where m\.cc_campaign_id = c\.campaign_id\)/.test(SQL))
check('both lookups have an index', /on public\.cc_accepted_campaigns \(campaign_id\)/.test(SQL) && /on public\.campaigns \(cc_campaign_id\)/.test(SQL))
check('each call is capped, so no statement runs long', /least\(coalesce\(p_limit, 10000\), 50000\)/.test(SQL) && /limit v_limit/.test(SQL))
check('members and the anon key cannot call it', /revoke all on function public\.prune_ended_cc_campaigns\(int, int\) from public, anon, authenticated;/.test(SQL) && /grant execute on function public\.prune_ended_cc_campaigns\(int, int\) to service_role;/.test(SQL))
check('safe to run twice', /create index if not exists cc_accepted_campaigns_campaign_idx/.test(SQL) && /create or replace function public\.prune_ended_cc_campaigns/.test(SQL))
check('a week after the end, as agreed', CC_PRUNE_DAYS === 7)

const C = read('app/api/cron/prune-cc-catalog/route.ts')
check('the cron is scheduled daily', (JSON.parse(read('vercel.json')).crons as Array<{ path: string; schedule: string }>).some((c) => c.path === '/api/cron/prune-cc-catalog' && /^\d+ \d+ \* \* \*$/.test(c.schedule)))
check('the cron is behind its secret', /CRON_SECRET/.test(C) && /export const maxDuration = 300/.test(C))
check('the cron never runs while an upload is merging', /eq\('key', 'cc_import_drain'\)/.test(C) && /outcome: 'skipped'/.test(C))
check('the cron loops in batches until done or out of time', /while \(Date\.now\(\) - started < DEADLINE_MS\)/.test(C) && /if \(!\(n >= BATCH\)\) \{ finished = true; break \}/.test(C))
check('a missing function says to run migration 485', /Run migration 485\./.test(C))
check('every run is reported', /from\('system_flags'\)\.upsert/.test(C) && /key: CC_PRUNE_FLAG/.test(C) && CC_PRUNE_FLAG === 'cc_prune_last')

// The admin box tells every outcome apart.
const when = () => '2 hours ago'
const words = {
  never: ccPruneWords(null, when),
  none: ccPruneWords({ at: 'x', outcome: 'done', deleted: 0 }, when),
  some: ccPruneWords({ at: 'x', outcome: 'done', deleted: 12345 }, when),
  early: ccPruneWords({ at: 'x', outcome: 'stopped early', deleted: 900000 }, when),
  skipped: ccPruneWords({ at: 'x', outcome: 'skipped', deleted: 0, reason: 'An upload was being merged.' }, when),
  failed: ccPruneWords({ at: 'x', outcome: 'failed', deleted: 0, error: 'The cleanup function is missing. Run migration 485.' }, when),
}
check('never run, nothing to remove, removed, stopped early, skipped and failed all read differently', new Set(Object.values(words)).size === 6, words)
check('a failure names its reason', /failed: The cleanup function is missing\. Run migration 485\./.test(words.failed))
check('a count reads as a number', /removed 12,345 ended campaigns/.test(words.some))
check('no dashes in the words', Object.values(words).every((w) => !/[–—]| - /.test(w)), words)
check('the admin box shows the cleanup line', /ccPruneWords\(h\.prune/.test(read('components/campaigns/CcCatalogHealth.tsx')) && /CC_PRUNE_FLAG, CC_COUNTS_FLAG\]/.test(read('app/api/admin/cc-catalog-health/route.ts')))

// Seb kept both Amazon calls (2026-12-07).
check('Amazon’s short links are still read for where they point', isAmazonShortLink('https://amzn.to/3abcDEF') && isAmazonShortLink('https://a.co/d/abc123'))
check('Amazon’s search suggestions are not treated as a page', !isAmazonPageUrl('https://completion.amazon.com/api/2017/suggestions?prefix=fan'))
check('a product page is still refused', isAmazonPageUrl('https://www.amazon.com/dp/B000000000'))
check('the decision is written down where the rule lives', /KEPT ON PURPOSE \(Seb confirmed both, 2026-12-07\)/.test(read('lib/amazon-page-guard.ts')))

if (fails.length) { console.error('cc-prune failed:\n - ' + fails.join('\n - ')); process.exit(1) }
console.log('✅ cc-prune: ended campaigns nobody joined or saved are cleared daily in batches, never during an upload, every run is reported in words, and the two Amazon calls Seb kept stay allowed')
