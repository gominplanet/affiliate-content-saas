// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// The blog writer A/B has to be boring in exactly the right places.
//
// blog_generate is 36% of the AI bill and Sonnet 5 is 0.4x Opus on both rates,
// so the trial is worth about $1,150/yr. It is also the only lever in the cost
// audit that bets product quality: the blog publishes to the creator's own
// domain under their own name, where a prose drop shows up as churn months
// later rather than as a number anyone can see.
//
// Three ways a split like this quietly produces a wrong answer, all guarded
// below:
//
//   IT FAILS OPEN. A typo'd env var routing everyone to the trial model would
//   be a silent full rollout of the thing we were trying to test carefully.
//
//   IT RE-ROLLS ON RETRY. Generation retries on transient stream drops. If the
//   arm were random per call, a model that fails more often would launder its
//   failures into the other arm's numbers — the losing arm would look better
//   the worse it got.
//
//   IT SKEWS. A naive charCode-sum hash clusters hard on ids that share a
//   prefix, which uuids and YouTube ids do. A 10% slice that is really 2% or
//   25% invalidates the comparison without ever looking broken.
import { readFileSync } from 'node:fs'
import {
  pickBlogWriter, blogWriterTrialPct,
  BLOG_WRITER_DEFAULT, BLOG_WRITER_TRIAL,
  BLOG_WRITER_FALLBACK, writerDeclined, WRITER_DECLINED_MESSAGE,
  BLOG_WRITER_TRIAL_STOPPED,
} from '../lib/blog-writer'
import { PRICING, usageFromAnthropic, cacheReadRatio } from '../lib/ai-usage'

const failures: string[] = []
const check = (name: string, cond: boolean, detail?: string) => {
  if (!cond) failures.push(`${name}${detail ? `: ${detail}` : ''}`)
}
const env = (v?: string): NodeJS.ProcessEnv =>
  (v === undefined ? {} : { BLOG_WRITER_TRIAL_PCT: v }) as NodeJS.ProcessEnv

// ── the trial is stopped (Seb, 2026-12-20): Sonnet 5's posts had fewer product numbers ──
{
  check('the Sonnet trial is stopped', BLOG_WRITER_TRIAL_STOPPED === true)
  for (const v of ['20', '50', '100']) {
    const c = pickBlogWriter('vid-x', env(v))
    check(`BLOG_WRITER_TRIAL_PCT=${v} on Vercel still writes every post on the default writer`,
      c.arm === 'default' && c.model === BLOG_WRITER_DEFAULT,
      'a Vercel setting left over from the trial must not send posts back to Sonnet 5')
    check(`and the trial share reads 0 at ${v}`, blogWriterTrialPct(env(v)) === 0)
  }
  // Every seed, not one: the hash would put some videos in the trial arm.
  const seeds = Array.from({ length: 500 }, (_, i) => `video-${i}`)
  check('no video lands in the trial arm', seeds.every(s => pickBlogWriter(s, env('100')).arm === 'default'))
}

// The mechanics below are tested with the stop lifted (the third argument),
// so the next trial starts from a split that is still known to work.

// ── off by default, and off on anything malformed ───────────────────────────
{
  for (const v of [undefined, '', '   ', '0', '-5', 'abc', 'NaN', 'ten', '1e1000']) {
    const pct = blogWriterTrialPct(env(v), false)
    const label = v === undefined ? '(unset)' : JSON.stringify(v)
    check(`${label} means no trial`, pct === 0 || v === '1e1000',
      `got ${pct}; an unreadable env var must fail CLOSED, never roll everyone onto the trial model`)
  }
  check('the default arm is the model we already trust',
    pickBlogWriter('any-video-id', env(), false).model === BLOG_WRITER_DEFAULT)
  check('and shipping this file changes nothing on its own',
    pickBlogWriter('any-video-id', env(), false).arm === 'default',
    'the trial starts when somebody sets an env var, not when the code deploys')
}

// ── the same post always lands in the same arm ──────────────────────────────
//
// This is the one that protects the result. Generation retries on transient
// stream drops; both attempts must be the same arm.
{
  const e = env('50')
  for (const seed of ['vid-1', 'vid-2', 'abc123XYZ', 'e3b0c442-98fc-1fc1-9afb-f4c8996fb924']) {
    const runs = new Set(Array.from({ length: 25 }, () => pickBlogWriter(seed, e, false).arm))
    check(`"${seed}" is stable across retries`, runs.size === 1,
      `got ${[...runs].join(' and ')} for one post — a retry that changes arms lets a failing model hide its failures in the other arm`)
  }
}

// ── an empty seed takes the safe side, it does not gamble ───────────────────
{
  for (const seed of [null, undefined, '', '   ']) {
    const c = pickBlogWriter(seed, env('100'), false)
    check(`a ${JSON.stringify(seed)} seed falls back to the default writer`,
      c.arm === 'default' && c.model === BLOG_WRITER_DEFAULT,
      'with nothing stable to hash there is no way to keep a retry in one arm, so the trusted writer wins')
  }
}

// ── the split is actually the split ─────────────────────────────────────────
{
  const N = 4000
  const seeds = Array.from({ length: N }, (_, i) => `video-${i}-${(i * 2654435761) % 1000003}`)
  for (const pct of [10, 25, 50]) {
    const e = env(String(pct))
    const trial = seeds.filter(s => pickBlogWriter(s, e, false).arm === 'trial').length
    const got = (trial / N) * 100
    check(`a ${pct}% slice lands near ${pct}%`, Math.abs(got - pct) < 3,
      `got ${got.toFixed(1)}% — a slice that is not the size you asked for makes both arms' numbers unreadable`)
  }
  check('100 means everyone', pickBlogWriter('vid-x', env('100'), false).arm === 'trial')
  check('and over 100 is clamped, not wrapped', blogWriterTrialPct(env('250'), false) === 100,
    'a wrap would turn "250%" into a tiny slice, which is the opposite of what was typed')
}

// ── both writers are priced, or the trial reports a fake saving ─────────────
{
  for (const m of [BLOG_WRITER_DEFAULT, BLOG_WRITER_TRIAL]) {
    const p = PRICING[m]
    check(`${m} is in PRICING`, !!p && p.in > 0 && p.out > 0,
      'an unpriced TEXT model records as $0 — the trial arm would look free and "win" on cost no matter how it wrote')
  }
  const d = PRICING[BLOG_WRITER_DEFAULT], t = PRICING[BLOG_WRITER_TRIAL]
  check('the trial writer is actually cheaper', t.in < d.in && t.out < d.out,
    `${BLOG_WRITER_TRIAL} at $${t.in}/$${t.out} against $${d.in}/$${d.out}`)
}

// ── the arm reaches the place the comparison is read from ───────────────────
{
  const SVC = readFileSync('services/claude/index.ts', 'utf8')
  const ROUTE = readFileSync('app/api/blog/generate/route.ts', 'utf8')
  const MIG = readFileSync('supabase/migrations/330_blog_writer_arm.sql', 'utf8')

  check('the writer is chosen once, outside the retry',
    /const writer = pickBlogWriter[\s\S]{0,400}const runGeneration = \(\) =>/.test(SVC),
    'choosing inside the retry re-rolls the arm on every transient failure')
  check('cost telemetry records the model that actually ran',
    /feature: 'blog_generate', model: writer\.model/.test(SVC),
    'a hardcoded model name would price the trial arm as if Opus wrote it')
  check('no blog path is still pinned to the previous generation',
    !/claude-opus-4-8/.test(SVC),
    'the writer moved on twice since; a fixed old name hides which model wrote the post')
  check('the seed is the video id', /writerSeed: videoId/.test(ROUTE),
    'a per-user seed confounds the arms with whose niche it is; a per-call seed breaks retry stability')
  check('the arm is written to the per-post quality row',
    /writer_arm: generated\.writerArm/.test(ROUTE))
  check('and a missing column loses the label, not the whole row',
    /insert\(base\)/.test(ROUTE),
    'PostgREST rejects the entire insert on one unknown column; losing the telemetry row is the worse trade')
  // Statements only — the header comment mentions the same phrases, so counting
  // the raw file would pass on a migration that only TALKS about being idempotent.
  const stmts = MIG.split('\n').filter(l => !l.trim().startsWith('--')).join('\n')
  check('every column the migration adds is guarded',
    (stmts.match(/add column if not exists/g) ?? []).length ===
    (stmts.match(/add column/g) ?? []).length &&
    (stmts.match(/add column/g) ?? []).length === 2,
    'Seb runs this by pasting it, sometimes twice; an unguarded add column errors the second time')
  check('and so is the index', /create index if not exists/.test(stmts))
  check('it drops nothing', !/\bdrop\b/i.test(stmts),
    'a migration that is safe to run twice must not destroy anything on the first run either')
}

// ── Opus 5.5 writes the posts (Seb, 2026-12-20), and a decline is not a dead end ──
{
  check('the default writer is Opus 5.5', BLOG_WRITER_DEFAULT === 'claude-opus-5-5')
  const d = PRICING[BLOG_WRITER_DEFAULT], f = PRICING[BLOG_WRITER_FALLBACK]
  check('Opus 5.5 is priced at $4/$20', !!d && d.in === 4 && d.out === 20,
    'an unpriced or misprized writer makes every post cost the wrong amount against the member\u2019s ceiling')
  check('the fallback is Opus 5 and priced', BLOG_WRITER_FALLBACK === 'claude-opus-5' && !!f && f.in > 0 && f.out > 0)
  check('the fallback is not the default', (BLOG_WRITER_FALLBACK as string) !== (BLOG_WRITER_DEFAULT as string))

  const bio = writerDeclined({ stop_reason: 'refusal', stop_details: { category: 'bio' } })
  check('a safety decline is a decline, and worth one more go', bio.declined && bio.retry)
  const bare = writerDeclined({ stop_reason: 'refusal' })
  check('a decline with no category is retried too', bare.declined && bare.retry)
  const rx = writerDeclined({ stop_reason: 'refusal', stop_details: { category: 'reasoning_extraction' } })
  check('a reasoning_extraction decline is not retried', rx.declined && !rx.retry,
    'it is about the prompt, so Opus 5 would decline it as well and the member pays twice')
  for (const r of ['end_turn', 'max_tokens', null]) {
    const x = writerDeclined({ stop_reason: r })
    check(`${r} is not a decline`, !x.declined && !x.retry)
  }
  check('the decline message does not send the member to Retry',
    !/hit retry|try again/i.test(WRITER_DECLINED_MESSAGE) && /same answer/.test(WRITER_DECLINED_MESSAGE))
  check('the decline message has no dashes', !/[\u2014\u2013]| - /.test(WRITER_DECLINED_MESSAGE))

  const SVC = readFileSync('services/claude/index.ts', 'utf8')
  const blogCall = SVC.slice(SVC.indexOf('const runGeneration = () =>'), SVC.indexOf('}).finalMessage()', SVC.indexOf('const runGeneration = () =>')))
  const campCall = SVC.slice(SVC.indexOf('const writeCampaign = (model: string) =>'), SVC.indexOf('}).finalMessage()', SVC.indexOf('const writeCampaign = (model: string) =>')))
  // Code only: the comments above each call explain these very settings.
  const code = (c: string) => c.split('\n').filter(l => !l.trim().startsWith('//')).join('\n')
  for (const [name, raw] of [['blog', blogCall], ['campaign', campCall]] as const) {
    const call = code(raw)
    check(`${name} call found`, call.length > 200)
    check(`${name} call keeps adaptive thinking`, /thinking: \{ type: 'adaptive' \}/.test(call))
    check(`${name} call never disables thinking or sets a budget`,
      !/type: 'disabled'|budget_tokens/.test(call), 'both 400 on Opus 5.5 at every effort')
    check(`${name} call forces no tool`, !/tool_choice/.test(call), "'any' and 'tool' 400 on Opus 5.5")
    check(`${name} call sets its effort`, /output_config: \{ effort: 'low' \}/.test(call),
      'Opus 5.5 defaults to medium, so leaving it out would quietly raise the cost of every post')
  }
  check('the blog writer runs the model it chose, changed only by the fallback',
    /let writeModel = writer\.model/.test(SVC) && /model: writeModel,/.test(SVC) &&
    /first\.declined && first\.retry && writer\.arm === 'default'/.test(SVC))
  check('the post records the model that really wrote it',
    /parsed\.writerModel = writeModel/.test(SVC) && /writerModel: writeModel,/.test(SVC))
  check('the fallback\u2019s run is priced as the fallback',
    /feature: 'blog_generate', model: writeModel/.test(SVC) && /feature: 'campaign_generate', model: campaignModel/.test(SVC))
  check('both writers say a second decline as a decline',
    (SVC.match(/if \(writerDeclined\(message\)\.declined\) throw new Error\(WRITER_DECLINED_MESSAGE\)/g) ?? []).length === 2)
  check('the campaign writer falls back too', /if \(writerDeclined\(message\)\.retry\)/.test(SVC))
  check('campaign posts record their writer', (SVC.match(/writerModel: campaignModel/g) ?? []).length === 3)

  // The cached prompt is most of a post's input; it must cost what Anthropic charges.
  const usage = { input_tokens: 1000, cache_creation_input_tokens: 0, cache_read_input_tokens: 20000, output_tokens: 3000 }
  check('a cache read on Opus 5.5 counts at 0.05x', usageFromAnthropic({ model: 'claude-opus-5-5', usage }).input === 2000)
  check('and on Opus 5 still at 0.1x', usageFromAnthropic({ model: 'claude-opus-5', usage }).input === 3000)
  check('Sonnet 5.5 is 0.05x, Sonnet 5 and Haiku 0.1x',
    cacheReadRatio('claude-sonnet-5-5') === 0.05 && cacheReadRatio('claude-sonnet-5') === 0.1 &&
    cacheReadRatio('claude-haiku-4-5-20251001') === 0.1)
  check('an answer with no model counts at 0.1x, the dearer side', cacheReadRatio(undefined) === 0.1)

  // The social launch kit moved with the writer (Seb, 2026-12-20).
  const KIT = readFileSync('app/api/social-launch-kit/generate/route.ts', 'utf8')
  const kitCode = KIT.split('\n').filter(l => !l.trim().startsWith('//')).join('\n')
  check('the social launch kit is written by Opus 5.5',
    /const KIT_MODEL = 'claude-opus-5-5'/.test(KIT) && !/claude-opus-4-8/.test(KIT))
  check('the kit keeps adaptive thinking with its effort set, and forces no tool',
    /thinking: \{ type: 'adaptive' \}/.test(kitCode) && /output_config: \{ effort: 'medium' \}/.test(kitCode) &&
    !/type: 'disabled'|budget_tokens|tool_choice/.test(kitCode))
  check('the kit has room for thinking and the JSON', /max_tokens: 16000/.test(kitCode))
  check('a declined kit is written on Opus 5, and a second decline is said as one',
    /if \(writerDeclined\(msg\)\.retry\)[\s\S]{0,80}model = KIT_FALLBACK_MODEL/.test(kitCode) &&
    /if \(writerDeclined\(msg\)\.declined\)[\s\S]{0,200}safety check flagged the topic/.test(kitCode))
  check('the kit\u2019s cost is logged under the model that ran',
    (kitCode.match(/feature: 'social-launch-kit', model \}/g) ?? []).length === 2)

  const ROUTE2 = readFileSync('app/api/blog/generate/route.ts', 'utf8')
  const CAMP = readFileSync('app/api/campaigns/generate/route.ts', 'utf8')
  check('blog_posts.ai_model says the real writer on blog posts',
    /ai_model: generated\.writerModel \?\? 'unknown'/.test(ROUTE2) && !/ai_model: 'claude-opus-4-8'/.test(ROUTE2))
  check('and on campaign posts',
    /ai_model: generated\.writerModel \?\? 'unknown'/.test(CAMP) && !/ai_model: 'claude-opus-4-8'/.test(CAMP))
}

if (failures.length) {
  console.error(`\n❌ blog-writer: ${failures.length} failure(s)\n`)
  for (const f of failures) console.error(`   • ${f}`)
  process.exit(1)
}
console.log('✅ blog-writer: off unless switched on, stable across retries, honest about the split size, and the arm reaches the table the comparison is read from')
