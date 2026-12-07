/**
 * THE SHARED CC CATALOGUE: WHAT A MEMBER'S SCAN SAVES, AND WHO MAY WRITE IT
 * (review 2026-12-07).
 *
 * 1. A member's live spot check saved nothing. ingest-live upserted rows of
 *    { campaign_id, <live numbers> }, and an upsert is an INSERT first:
 *    Postgres checks NOT NULL (campaign_name, commission_pct, ends_at,
 *    migration 161) on that proposed row before it looks for the conflict,
 *    so every chunk failed. The page then said "Nothing about them changed".
 * 2. /api/cc/campaign-full hid a campaign for every member on the word of any
 *    signed-in account, with no limit.
 * 3. /api/campaigns/product-signals let any paying account repicture and
 *    reprice shared rows, with any address as the picture.
 * 4. "Joined only" and "Hide joined / Hide posted" read .limit(4000) and got
 *    the database's 1,000-row page.
 *
 * Run: npx tsx scripts/test-cc-shared-writes.ts
 */
import { readFileSync } from 'node:fs'
import { liveCheckWords } from '../lib/cc-live-spots'

const read = (p: string) => readFileSync(p, 'utf8')
let failures = 0
const check = (name: string, ok: boolean) => {
  if (ok) console.log(`  ✓ ${name}`)
  else { failures++; console.error(`  ✗ ${name}`) }
}

console.log('ingest-live: a member row is a whole row')
{
  const IL = read('app/api/campaigns/ingest-live/route.ts')
  check('the row carries the stored name, commission and end date (the NOT NULL columns)',
    /campaign_name: old\.campaign_name,/.test(IL) && /commission_pct: old\.commission_pct,/.test(IL) && /ends_at: old\.ends_at,/.test(IL))
  check('every live field is on every row (stored value when Amazon sent none), so a batch has one column list',
    /for \(const k of LIVE_FIELDS\) \{\s*m\[k\] = old\[k\] \?\? null/.test(IL))
  check('the old { campaign_id } only row is gone', !/const m: Row = \{ campaign_id: r\.campaign_id \}/.test(IL))
  check('"now full" is counted only for rows actually written',
    /if \(!error\) \{\s*upserted \+= chunk\.length\s*for \(const m of chunk\) if \(turnsFull\.has\(m\.campaign_id\)\) nowFull\+\+/.test(IL))
  check('a failed save is logged with the database message', /\[ingest-live\] live numbers not saved:/.test(IL))
}

console.log('the live check says a failed save')
{
  const LS = read('lib/cc-live-spots.ts')
  check('refreshLiveSpots reads failed from the route', /res\.notSaved = \(res\.notSaved \?\? 0\) \+ \(d\.failed \?\? 0\)/.test(LS))
  check('a reply that is not ok counts every campaign as not saved', /if \(!w\.ok \|\| !d\) \{ res\.notSaved = \(res\.notSaved \?\? 0\) \+ found\.length; continue \}/.test(LS))
  const base = { terms: ['dreame'], found: 12, saved: 0, added: 0, notInMvp: 0, nowFull: 0, failed: false }
  const words = liveCheckWords({ ...base, notSaved: 12 })
  check('12 not saved is said, with the count', /12 could not be saved in MVP’s list, so their cards still show the old open spots/.test(words))
  check('and never as "Nothing about them changed"', !/Nothing about them changed/.test(words))
  check('one not saved reads in the singular', /1 could not be saved in MVP’s list, so its card still shows/.test(liveCheckWords({ ...base, found: 1, notSaved: 1 })))
  check('a result without notSaved still reads as before', /Nothing about them changed/.test(liveCheckWords(base)))
}

console.log('campaign-full: only a verified CC account, within the daily budget')
{
  const CF = read('app/api/cc/campaign-full/route.ts')
  const gate = CF.indexOf('ccAccessOk(supabase, user.id')
  const cap = CF.indexOf('>= DAILY_ROWS_PER_ACCOUNT')
  const write = CF.indexOf(".update({ available_slot: 0")
  check('the CC access gate is there', gate > 0)
  check('the daily budget is there', cap > 0 && /const DAILY_ROWS_PER_ACCOUNT = 3000/.test(CF))
  check('both run before the write', gate > 0 && cap > 0 && write > 0 && gate < write && cap < write)
  check('a refusal says marked: false, so the page never claims it was taken off the list', /status: 403/.test(CF) && /marked: false, capped: true/.test(CF))
}

console.log('product-signals: only a verified CC account, only Amazon product photos')
{
  const PS = read('app/api/campaigns/product-signals/route.ts')
  check('the CC access gate is there', /ccAccessOk\(supabase, user\.id/.test(PS))
  check('a picture must pass amazonProductImage', /if \(amazonProductImage\(s\.image\)\) patch\.image_url =/.test(PS))
  check('any string is no longer taken as the picture', !/patch\.image_url = s\.image\b/.test(PS))
  check('the image rule is https, Amazon image hosts, product paths',
    /u\.protocol === 'https:'/.test(PS) && /media-amazon\\\.com\|ssl-images-amazon\\\.com\|images-amazon\\\.com/.test(PS) && /\\\/images\\\/\[IP\]\\\//.test(PS))
  check('rating is bounded to 5', /s\.rating <= 5/.test(PS))
}

console.log('cc/campaigns: the member lists are read past 1,000 rows')
{
  const CC = read('app/api/cc/campaigns/route.ts')
  check('a paging reader exists', /async function readAllRows<T>/.test(CC) && /\.range\(from, Math\.min\(from \+ ROW_PAGE, max\) - 1\)/.test(CC))
  check('joined, acted and posted lists use it', (CC.match(/await readAllRows</g) || []).length >= 3)
  check('no per-member read relies on .limit(4000) any more', !/^\s*\.limit\(4000\)/m.test(CC))
}

if (failures) {
  console.error(`\n✗ cc-shared-writes: ${failures} check(s) failed`)
  process.exit(1)
}
console.log('\n✓ cc-shared-writes: a live check saves what it finds, says when it could not, and only verified CC accounts write the shared catalogue')
