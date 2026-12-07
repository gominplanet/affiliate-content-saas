// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A SCHEDULED SOCIAL POST WAITS FOR ITS BLOG POST (2026-12-07).
//
// A social row fired at the post's time plus its offset whether or not the
// post was live: a failed draft-flip publish, or WordPress's scheduler running
// late on a quiet blog, sent Facebook and LinkedIn a link to a draft or a
// future post. The cron now asks WordPress first; a post that is not published
// holds its socials, checked again every ten minutes, until it is live or two
// hours after its own time, and then the row fails saying why.
import { readFileSync } from 'node:fs'
import { notLiveOutcome, wpStatusWords, PostNotLiveError, NOT_LIVE_GIVE_UP_MS, NOT_LIVE_RECHECK_MIN } from '../lib/social-waits-for-post'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 240)}` : ''}`) }
const live = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*(?:\/\/|\*)/.test(l)).join('\n')

// 1. The decision (pure)
const T = Date.parse('2026-12-07T18:00:00Z')
{
  const w = notLiveOutcome({ wpStatus: 'future', postScheduledFor: '2026-12-07T18:00:00Z' }, T + 5 * 60_000)
  check('five minutes after a scheduled post that is not live yet: wait ten more', w.wait && w.at.getTime() === T + 5 * 60_000 + NOT_LIVE_RECHECK_MIN * 60_000, w)
  check('and say it is waiting, for what, and until when', /^Waiting: the blog post is not live yet \(WordPress has it as scheduled\)/.test(w.message) && /Checking again at 18:15 UTC/.test(w.message), w.message)
  const d = notLiveOutcome({ wpStatus: 'draft', postScheduledFor: '2026-12-07T18:00:00Z' }, T + 119 * 60_000)
  check('a draft still waits inside the two hours', d.wait, d)
  const g = notLiveOutcome({ wpStatus: 'draft', postScheduledFor: '2026-12-07T18:00:00Z' }, T + NOT_LIVE_GIVE_UP_MS)
  check('two hours after the post\'s time it gives up', !g.wait && /^Not posted: the blog post never went live \(WordPress still has it as a draft/.test(g.message), g)
  const n = notLiveOutcome({ wpStatus: 'draft', postScheduledFor: null }, T)
  check('a post that is not live and has no time coming is not waited on forever', !n.wait && /has no publish time/.test(n.message), n)
  check('the words name the status for a person', wpStatusWords('future') === 'scheduled' && wpStatusWords('pending') === 'pending review' && wpStatusWords('odd') === 'odd')
  check('no dashes in the words', ![w.message, g.message, n.message].some((m) => /[–—]/.test(m)))
  const e = new PostNotLiveError('future', null)
  check('the error carries the status and the post time', e instanceof Error && e.wpStatus === 'future' && e.postScheduledFor === null && e.name === 'PostNotLiveError')
}

// 2. Wired into the cron
{
  const SRC = live(readFileSync('app/api/cron/process-scheduled/route.ts', 'utf8'))
  const guard = SRC.indexOf('const alreadyPosted = (row.retry_count ?? 0) > 0')
  const liveCheck = SRC.indexOf('throw new PostNotLiveError(wpStatus, post.scheduled_for ?? null)')
  const firstUse = SRC.indexOf("let url = post.wordpress_url ?? ''")
  check('every link social checks the post is published before it builds the post', guard > -1 && liveCheck > guard && firstUse > liveCheck, { guard, liveCheck, firstUse })
  check('only a status WordPress reported holds a post back (unknown never blocks)', /if \(wpStatus && wpStatus !== 'publish'\) throw new PostNotLiveError/.test(SRC))
  check('the status read is bounded, so one slow blog cannot eat the tick', /setTimeout\(\(\) => resolve\(null\), 20_000\)/.test(SRC))
  check('the post\'s own time is read with it', /\.select\('id,user_id,title,wordpress_url,wordpress_post_id,wordpress_site_id,scheduled_for,/.test(SRC))
  const c = SRC.slice(SRC.indexOf('if (err instanceof PostNotLiveError) {'))
  const block = c.slice(0, c.indexOf('if (err instanceof IgTooSoonError)'))
  check('a waiting row goes back to pending at its new time, a given-up row fails with the reason', /status: 'pending', scheduled_at: outcome\.at\.toISOString\(\)/.test(block) && /status: 'failed', error_message: outcome\.message/.test(block))
  check('waiting is not a retry: retry_count is untouched, so the idempotency guard stays exact', block.length > 0 && !/retry_count/.test(block))
  check('the claim still selects only columns every schema has', /\.select\('id,user_id,blog_post_id,platform,body_text,social_account_id,retry_count,scheduled_at'\)/.test(SRC))
}

if (failures.length) {
  console.error(`test-social-waits-for-post: ${failures.length} failed`)
  for (const f of failures) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log('test-social-waits-for-post: all checks passed')
