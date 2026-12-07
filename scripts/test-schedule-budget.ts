// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A THIRTY SECOND DEADLINE ON A FOUR MINUTE JOB.
//
// 8 Sep 2026, commit cc7b7a25, "Give outbound calls a deadline". A sensible
// change: fetchWithTimeout gained DEFAULT_TIMEOUT_MS, 30 seconds, so a hung
// WordPress site could not pin a request open forever.
//
// /api/blog/schedule-publish calls /api/blog/generate internally and names no
// deadline, so it inherited the default. Generating and publishing a post takes
// 250 to 290 seconds; the maxDuration comment at the top of that very file says
// so. From that day, every scheduled post aborted at thirty seconds.
//
// WHAT MADE IT INVISIBLE. Aborting the fetch does not stop the work. generate is
// a separate invocation: it carried on, finished, created the WordPress draft,
// and wrote scheduled_for and schedule_mode onto blog_posts. Only the rows after
// the await were lost, and those are the rows that publish the post and fire the
// social cascade. So the creator got a schedule recorded in his dashboard, a
// draft on his site, and nothing that would ever join them up. No failed row, no
// error message, nothing to query.
//
// The evidence, from his own account: two blog_publish rows and fourteen social
// rows every single day through 8 Sep, then none, ever. Ten stored post URLs
// still carrying the ?p=123 form WordPress uses before a post goes live, all ten
// fetching as 404.
//
// THIS IS THE SECOND TIME. The same regression hit the auto-pilot worker and was
// fixed on 10 Sep by teaching fetchWithTimeout to respect a caller-supplied
// signal. That fix could not reach this call, because this call named no budget
// at all, and nothing checked for the ones that had not. Hence this file.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_TIMEOUT_MS, effectiveTimeoutMs } from '../lib/fetch-timeout'

const failures: string[] = []
const check = (name: string, cond: boolean, detail?: string) => {
  if (!cond) failures.push(`${name}${detail ? `: ${detail}` : ''}`)
}

const root = new URL('..', import.meta.url).pathname
const read = (rel: string) => readFileSync(join(root, rel), 'utf8')
const live = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*(?:\/\/|\*)/.test(l)).join('\n')

const SCHEDULE = read('app/api/blog/schedule-publish/route.ts')
const SCHEDULE_LIVE = live(SCHEDULE)
const RUNNER = live(read('lib/generation-job-runner.ts'))

// ── the rule the default follows ────────────────────────────────────────────
{
  check('a caller who names nothing gets the short default',
    effectiveTimeoutMs(undefined, false) === DEFAULT_TIMEOUT_MS,
    'which is correct for ordinary API calls and fatal for a four minute one')
  check('and the default is still short enough to be dangerous here',
    DEFAULT_TIMEOUT_MS <= 60_000, String(DEFAULT_TIMEOUT_MS))
  check('a caller who names a signal keeps it',
    effectiveTimeoutMs(undefined, true) === null,
    'the 10 Sep fix, which saved auto-pilot and could not reach a caller that named nothing')
  check('and an explicit budget is always honoured',
    effectiveTimeoutMs(290_000, false) === 290_000 && effectiveTimeoutMs(290_000, true) === 290_000)
}

// ── the scheduled-publish path names its budget ─────────────────────────────
{
  check('the internal generate call passes an explicit timeout',
    /timeoutMs: GENERATE_BUDGET_MS/.test(SCHEDULE_LIVE),
    'without this it inherits 30 seconds and every scheduled post dies mid-generation')
  check('and an abort signal on the same budget',
    /signal: AbortSignal\.timeout\(GENERATE_BUDGET_MS\)/.test(SCHEDULE_LIVE),
    'matching the generation worker, which passes both')

  const m = SCHEDULE_LIVE.match(/const GENERATE_BUDGET_MS = ([0-9_]+)/)
  const budget = m ? Number(m[1].replace(/_/g, '')) : 0
  check('the budget is declared as a number, not left to a default',
    budget > 0, String(budget))
  // 2026-12-07: a post takes about five minutes to write (measured 12-06), so
  // the 290s budget reported most schedules as failed while generate went on
  // and scheduled them. Raised to the worker's long wait, sent over node:https
  // (lib/long-http) because Node's fetch stops waiting for headers at 300s.
  check('it is long enough for a post that takes about five minutes',
    budget >= 480_000, `${budget}ms`)
  const maxDur = Number((SCHEDULE_LIVE.match(/export const maxDuration = (\d+)/) || [])[1] || 0) * 1000
  check('and short enough to check what happened and answer before the route is cut off',
    maxDur > 0 && budget <= maxDur - 30_000, `${budget}ms against maxDuration ${maxDur}ms`)

  // Pinned against the worker rather than as a bare number: the two call the
  // same route to do the same work, and one of them drifting is how this
  // reappears on the path nobody was watching.
  const rm = RUNNER.match(/RUNNER_ABORT_MS = LONG_RUN \? ([0-9_]+) : [0-9_]+/)
  const runnerBudget = rm ? Number(rm[1].replace(/_/g, '')) : 0
  check('it matches the budget the generation worker uses for the same call',
    budget === runnerBudget, `schedule-publish ${budget}, worker ${runnerBudget}`)
  check('the call goes over node:https, which has no 300s header deadline of its own',
    /genRes = await nodeHttp\.fetch\(generateUrl, \{/.test(SCHEDULE_LIVE))

  // Out of time is not "failed": generate carries on and schedules the post.
  const after = SCHEDULE_LIVE.slice(SCHEDULE_LIVE.indexOf('async function answerAfterTimeout'))
  check('a timeout is answered from what was actually saved, not as an error',
    /if \(!isTimeoutError\(e\)\) throw e\s*\n\s*return await answerAfterTimeout\(/.test(SCHEDULE_LIVE)
      && /\.from\('blog_posts'\)/.test(after) && /Math\.abs\(at - args\.whenMs\) < 1_000/.test(after))
  check('a post not saved yet is "Still finishing", 202, not a red failure code',
    /Still finishing:/.test(after) && /pending: true/.test(after) && /status: 202/.test(after))
  check('a saved post answers ok and says what is not queued yet, by name',
    /ok: true,/.test(after) && /not yet queued: \$\{notYet\.join\(', '\)\}/.test(after))
  check('photos sent are not placed twice after a timeout',
    /args\.sentPhotos \? \{\} : \{ wordpressPostId: landed\.wordpress_post_id \}/.test(after))
  check('no dashes in the new words', !/[–—]/.test(after.slice(0, after.indexOf('export async function POST'))))
}

// ── a query builder has no .catch (2026-12-07) ──────────────────────────────
// PostgrestBuilder is only thenable; `.catch(` on one threw a TypeError that
// turned the migration-103 fallback into a 500 after WordPress had already
// been moved to 'future'.
check('schedule-publish never calls .catch on a Supabase query',
  !/\.eq\('user_id', user\.id\)\s*\n\s*\.catch\(/.test(SCHEDULE_LIVE))

// ── the rows that matter no longer wait on the call ──────────────────────────
//
// The ordering above is WHY a timeout here was silent: everything after the
// await was lost when the await was cut short. It happened again from 9 Oct to
// 20 Nov 2026 (support: "the blog post goes live, nothing gets posted to our
// socials"), with the deadline right, because writing a post now runs up to the
// 290 second budget. So the cascade is queued INSIDE generate, right after the
// post is saved (lib/schedule-cascade queueCascade), and schedule-publish only
// asks for it and calls the same idempotent function as a backup.
{
  const GEN = readFileSync(join(process.cwd(), 'app', 'api', 'blog', 'generate', 'route.ts'), 'utf8')
  const save = GEN.indexOf("const stripScheduleKeys")
  const queue = GEN.indexOf('cascade = await queueCascade(createAdminClient()')
  check('generate queues the cascade itself, after saving the post',
    save !== -1 && queue > save && /body\.queueCascade === true && savedPost\?\.id && isScheduled && !heldForReview/.test(GEN),
    'the rows that publish the post and fire the socials must be written in the invocation that cannot be cut short')
  check('schedule-publish asks generate to queue it and only backs it up',
    /queueCascade: true,\s*\n\s*socials,/.test(SCHEDULE_LIVE) && SCHEDULE_LIVE.indexOf('const cascade = await queueCascade(') > SCHEDULE_LIVE.indexOf('genRes = await nodeHttp.fetch') && !/from\('scheduled_posts'\)\s*\n?\s*\.(insert|update|delete|upsert)\(/.test(SCHEDULE_LIVE),
    'no scheduled_posts write may depend on the generate call returning')
  check('the route still refuses to report success when generate did not return a post',
    /!genJson\.success \|\| !genJson\.postId \|\| !genJson\.wordpressPostId/.test(SCHEDULE_LIVE),
    'the one thing that worked here: it errored rather than claiming a schedule it had not written')
}

console.log(failures.length ? `FAIL (${failures.length})` : 'ALL PASS')
for (const f of failures) console.log(`  ✗ ${f}`)
process.exit(failures.length ? 1 : 0)
