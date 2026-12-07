// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// The CC catalogue box on Find Products (Seb, 2026-12-07: "are we able to see
// the current count of CC campaigns ... does it make sense for me to continue
// uploading that zip file"). Admins only; every figure is counted, and a count
// that fails says "not counted", never 0.

import { readFileSync } from 'node:fs'

const failures: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) failures.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')

const ROUTE = read('app/api/admin/cc-catalog-health/route.ts')
const BOX = read('components/campaigns/CcCatalogHealth.tsx')
const PAGE = read('app/(dashboard)/cc-campaigns/page.tsx')

check('the route answers admins only', /normalizeTier\(intRow\?\.tier\) !== 'admin'\) return NextResponse\.json\(\{ error: 'Admin only' \}, \{ status: 403 \}\)/.test(ROUTE))
check('the route exports only its handler and Next settings', (ROUTE.match(/^export /gm) || []).length === 4 && /export async function GET\(/.test(ROUTE))
// ONE PASS, NOT SEVEN (Seb, 2026-12-07: every figure read "not counted").
// Seven exact counts over 1.5 million rows each ran out of time.
const SQL = read('supabase/migrations/485_cc_catalog_prune.sql')
const COUNTS = read('lib/cc-counts.ts')
check('all seven figures come from one database pass, with a deadline', /admin\.rpc\('cc_catalog_health_counts'\)\.abortSignal\(AbortSignal\.timeout\(timeoutMs\)\)/.test(COUNTS) && /countCcCatalog\(admin, 25_000\)/.test(ROUTE) && !/count: 'exact'/.test(ROUTE))
check('the pass reads a small index holding only what it counts', /on public\.cc_campaign_catalog \(ends_at\) include \(available_slot, last_live_at\)/.test(SQL) && /where ends_at >= current_date/.test(SQL))
check('the counting function is server only', /revoke all on function public\.cc_catalog_health_counts\(\) from public, anon, authenticated;/.test(SQL))
check('a failed count says why, not a row of "not counted"', /Run migration 485\./.test(COUNTS) && /Counting took longer than \$\{secs\} seconds\./.test(COUNTS) && /if \(\/abort\|timeout\/i\.test\(m\)\)/.test(COUNTS) && /MVP could not count the catalogue: \{h\.countError\}/.test(BOX))
// Seb, 2026-12-07: "TimeoutError: The operation was aborted due to timeout".
check('a count that finished is kept with its time', /key: CC_COUNTS_FLAG, active: false, value: \{ at, counts \}/.test(COUNTS))
check('a live count that runs out of time shows the last kept one, said with its age', /const c: CcCounts \| null = live\.counts \?\? kept\?\.counts \?\? null/.test(ROUTE) && /stale: !live\.counts && !!kept/.test(ROUTE) && /These are the counts from \{uploadAgo\(h\.countedAt, now\)\}/.test(BOX))
check('the daily cron counts with more time, so a kept count is at most a day old', /await countCcCatalog\(admin, Math\.min\(left - 5_000, 60_000\)\)/.test(read('app/api/cron/prune-cc-catalog/route.ts')))
check('it counts running, open, full, no count and the live checks', ['running', 'openSpots', 'full', 'noCount', 'liveDay', 'liveWeek', 'liveFullDay'].every((k) => ROUTE.includes(k)))
check('it says when the last upload was and whether one is due', /CC_LAST_UPLOAD_FLAG/.test(ROUTE) && /ccUploadDue\(lastUploadAt, Date\.now\(\)\)/.test(ROUTE))
check('the box says "not counted", never 0, for a failed count', /v == null \? 'not counted'/.test(BOX))
check('the box hides itself from non-admins and has a deadline', /res\.status === 401 \|\| res\.status === 403\) \{ setHidden\(true\)/.test(BOX) && /AbortSignal\.timeout\(60_000\)/.test(BOX))
check('the box says spot counts come mostly from the upload', /most spot counts come from your upload/.test(BOX))
check('Find Products shows the box to admins only', /\{tier === 'admin' && \(\s*<div className="mb-5 max-w-3xl"><CcCatalogHealth \/><\/div>/.test(PAGE))
const DASH = /—|–| - /
check('no dashes in what the box says', !DASH.test((BOX.match(/>[^<>{}]{3,}</g) || []).join(' ') + (BOX.match(/'[^'\n]{12,}'/g) || []).join(' ')))

if (failures.length) { console.error(`cc catalogue health: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('cc catalogue health: admins see the catalogue counted live, failed counts said as such, and when an upload is due')
