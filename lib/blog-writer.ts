// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHICH MODEL WRITES THE BLOG POST.
//
// blog_generate is the single biggest line in the whole AI bill: 36% of 90-day
// spend, $0.4673 a post. Sonnet 5 is $2/$10 against Opus's $5/$25, exactly 0.4x
// on both input and output, so moving the writer there is about $1,150 a year.
//
// That is the only lever in the audit that actually bets product quality. The
// blog publishes to the creator's own domain under their own name, so a drop in
// prose shows up as churn months later rather than as a number anybody sees.
// You do not take that bet on a hunch, and you do not take it all at once.
//
// So: a slice. BLOG_WRITER_TRIAL_PCT of posts are written by the trial model,
// the rest by the default, and blog_quality_checks records which arm wrote each
// post so the comparison is per-post and exact rather than inferred from
// timestamps.
//
// Two properties that matter more than they look:
//
//   DETERMINISTIC PER VIDEO, not random per call. A generation that fails and
//   retries must land in the SAME arm, or a model that fails more often quietly
//   launders its failures into the other arm's results. Hashing the video id
//   gives that for free.
//
//   DEFAULT OFF. TRIAL_PCT unset means 0, which means every post is written by
//   the default model and nothing about today's behaviour changes. The trial
//   starts when somebody sets an env var, not when this file ships.
import { createHash } from 'node:crypto'

/** The production writer. Opus 5.5 since 2026-12-20 (Seb, after the Anthropic
 *  bill showed blog posts as 70% of spend): $4/$20 against Opus 5's $5/$25, and
 *  cached prompt reads at 0.05x instead of 0.1x, so a post drops from about
 *  $0.43 to about $0.30. The request needed no change: adaptive thinking at
 *  effort 'low', no forced tool choice, text read by block type. */
export const BLOG_WRITER_DEFAULT = 'claude-opus-5-5'

/** Who writes the post when Opus 5.5 turns it down. Opus 5.5 runs a biology
 *  safety check Opus 5 does not, and a supplement, skincare or pest control
 *  review can trip it by mistake. The answer is then stop_reason 'refusal' and
 *  no post, so the default writer's post is written once more on Opus 5
 *  rather than failed. Not used for the trial arm: that would mix the arms. */
export const BLOG_WRITER_FALLBACK = 'claude-opus-5'

/** True when the model declined the request (its safety check), as opposed to
 *  running out of room or finishing. A reasoning_extraction decline is about the
 *  prompt, not the topic, so another model would decline it too. */
export function writerDeclined(message: { stop_reason?: string | null; stop_details?: unknown }): { declined: boolean; retry: boolean } {
  if (message.stop_reason !== 'refusal') return { declined: false, retry: false }
  const d = message.stop_details as { category?: unknown } | null | undefined
  const category = d && typeof d.category === 'string' ? d.category : ''
  return { declined: true, retry: category !== 'reasoning_extraction' }
}

/** What the member reads when the writer declined even after the fallback.
 *  Pressing Retry gives the same answer, so it must not say "Hit Retry". */
export const WRITER_DECLINED_MESSAGE =
  'The AI writer turned this post down because its safety check flagged the topic, so pressing Retry will give the same answer. Try a different video or product for this post.'

/** The cheaper writer under trial. $2/$10, half of Opus 5.5 on both rates. */
export const BLOG_WRITER_TRIAL = 'claude-sonnet-5'

/** THE TRIAL IS STOPPED (Seb, 2026-12-20). Over 30 days Sonnet 5 made no more
 *  writing slips than Opus 5 (3.0 against 2.9 caught, 0.2 left unfixed each),
 *  but its posts carried fewer real product numbers: 3.0 a post against 4.6,
 *  and 45% reached the 3 the prompt asks for against 69%, on 93 posts against
 *  350. That is what makes a review useful, and the saving was a few dollars a
 *  month. So every post goes to the default writer whatever
 *  BLOG_WRITER_TRIAL_PCT says on Vercel. A later trial (Sonnet 5.5 is the one
 *  to try) starts by setting this to false in code, not by an env var alone. */
export const BLOG_WRITER_TRIAL_STOPPED = true

export type WriterArm = 'default' | 'trial'

export interface WriterChoice {
  /** The Anthropic model id to generate with. */
  model: string
  /** Which arm this post is in. Recorded on blog_quality_checks so the
   *  scoreboard can group by it. */
  arm: WriterArm
}

/**
 * Read the trial percentage. Anything unparseable, negative, or absent is 0:
 * a typo in an env var must fail CLOSED (everyone on the default writer), never
 * open. Clamped to 100 at the top.
 */
export function blogWriterTrialPct(
  env: NodeJS.ProcessEnv = process.env,
  stopped: boolean = BLOG_WRITER_TRIAL_STOPPED,
): number {
  if (stopped) return 0
  const raw = (env.BLOG_WRITER_TRIAL_PCT ?? '').trim()
  if (!raw) return 0
  const n = Number(raw)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.min(100, Math.floor(n))
}

/**
 * Which model writes this post.
 *
 * `seed` should be the video id (stable across retries of the same post). An
 * empty seed always returns the default arm: with nothing stable to hash, a
 * random assignment would flip between retries and pollute both arms, and the
 * safe side of that coin is the writer we already trust.
 */
export function pickBlogWriter(
  seed: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
  stopped: boolean = BLOG_WRITER_TRIAL_STOPPED,
): WriterChoice {
  const pct = blogWriterTrialPct(env, stopped)
  if (pct <= 0) return { model: BLOG_WRITER_DEFAULT, arm: 'default' }
  const s = (seed ?? '').trim()
  if (!s) return { model: BLOG_WRITER_DEFAULT, arm: 'default' }
  if (pct >= 100) return { model: BLOG_WRITER_TRIAL, arm: 'trial' }

  // First 4 bytes of sha256, mod 100. Stable for a given seed forever, and
  // evenly spread, which a naive charCode sum is not.
  const digest = createHash('sha256').update(s).digest()
  const bucket = digest.readUInt32BE(0) % 100
  return bucket < pct
    ? { model: BLOG_WRITER_TRIAL, arm: 'trial' }
    : { model: BLOG_WRITER_DEFAULT, arm: 'default' }
}
