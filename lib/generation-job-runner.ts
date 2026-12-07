// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Generation job dispatcher (Phase 4). Maps a claimed job to the code that
// runs it. Kept separate from the cron worker route so the worker stays a thin
// claim→run→record loop and the handler set can grow here.
//
// DESIGN — reuse, don't rewrite. The blog handler does NOT duplicate the ~2000
// lines of generation orchestration in app/api/blog/generate. Instead it
// invokes that route INTERNALLY with the shared secret + the job's identity in
// headers; the route's service-auth branch runs the exact same pipeline under
// the job's owner, off the user's request. So async generation is the same code
// as synchronous generation — only the trigger and the auth source differ.
//
// 'comparison' / 'campaign' will follow the same pattern once their routes get
// the matching service-auth branch (a later increment); they throw until then.

import { resolveSelfBaseUrl } from '@/lib/self-url'
import type { GenerationJob } from '@/lib/generation-jobs'
import { isWpConnectionError } from '@/lib/wp-connection-health'
import { normalizeTier, tierAllowsSocial } from '@/lib/tier'
import { getConnectedPlatforms } from '@/lib/channel-health'
import { DEFAULT_SOCIAL_OFFSETS_MIN, type SchedulableSocial } from '@/lib/schedule-types'
import { nodeHttp, type LongHttpResponse } from '@/lib/long-http'
import { tagIfTimeout } from '@/lib/job-timeout'
import { scheduledCaptions } from '@/lib/hashtag-data'

const AUTOPILOT_SOCIALS: SchedulableSocial[] = ['facebook', 'threads', 'twitter', 'linkedin', 'bluesky', 'telegram', 'pinterest']

/** What the social cascade actually did, recorded on the job result.
 *
 *  The cascade used to return silently at four different points and log a
 *  console.warn at a fifth. From outside, a creator whose auto-pilot posted the
 *  blog and nothing else could not tell whether the channels were never
 *  requested, dropped as unconnected, refused by their tier, or written and then
 *  failed by the scheduler. Those need different fixes and looked identical.
 *  Now every outcome is named and stored on generation_jobs.result. */
export interface AutoSocialReport {
  requested: string[]
  scheduled: string[]
  /** Requested, but the creator has not connected that channel. */
  notConnected: string[]
  /** Requested and connected, but their plan does not include it. */
  notInTier: string[]
  /** Requested but not a channel auto-pilot can schedule at all. */
  unsupported: string[]
  /** Already had a pending/queued row for this post, so not written twice. */
  alreadyQueued: string[]
  /** Set when the cascade could not run at all, rather than running and
   *  scheduling nothing. These are different failures. */
  skipped?: 'no-socials-selected' | 'no-post-id' | 'held-for-review'
  error?: string
}

/**
 * After an AUTO-PILOT blog job publishes, queue the social cascade the creator
 * opted into (job.input.autoSocials). The post is already live by the time the
 * job returns, so we schedule each connected/allowed channel a couple minutes
 * out with a default caption (title + link); the process-scheduled cron fires
 * them. Best-effort — a cascade failure never fails the blog job — but never
 * silent: the returned report goes onto the job result either way.
 */
async function cascadeAutopilotSocials(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  job: GenerationJob,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  result: Record<string, any>,
): Promise<AutoSocialReport> {
  const requested = Array.isArray(job.input?.autoSocials) ? (job.input.autoSocials as string[]) : []
  const report: AutoSocialReport = {
    requested, scheduled: [], notConnected: [], notInTier: [], unsupported: [], alreadyQueued: [],
  }
  if (!requested.length) { report.skipped = 'no-socials-selected'; return report }
  // A post the quality gate held is a draft: nothing is shared until it is live.
  if (result?.held) { report.skipped = 'held-for-review'; return report }

  const postId = result?.postId as string | undefined
  if (!postId) {
    // The blog is live but this job did not come back holding its id — the
    // classic shape being a generation that published and then timed out, so the
    // worker never saw a result to cascade from. Worth naming: the creator's post
    // is on the blog and their channels are silent, which reads like the cascade
    // is broken when the cascade never ran.
    report.skipped = 'no-post-id'
    return report
  }

  const title = (result?.title as string) || 'New post'
  const wpUrl = (result?.wordpressUrl as string) || ''

  const { data: integ } = await admin.from('integrations').select('tier').eq('user_id', job.user_id).maybeSingle()
  const tier = normalizeTier(integ?.tier)
  const connected = await getConnectedPlatforms(admin, job.user_id)

  // Already-queued guard. A blog job that times out after publishing is retried,
  // and a retry that DOES return a result would otherwise schedule the whole
  // cascade a second time — the creator's followers get every post twice, from a
  // failure they never saw.
  const queued = new Set<string>()
  try {
    const { data: existing } = await admin.from('scheduled_posts')
      .select('platform,status').eq('blog_post_id', postId).eq('user_id', job.user_id)
    for (const r of (existing ?? []) as Array<{ platform: string | null; status: string | null }>) {
      if (r.platform && r.status !== 'failed') queued.add(r.platform)
    }
  } catch { /* no rows readable → fall through and insert */ }

  const eligible: SchedulableSocial[] = []
  for (const p of requested) {
    if (!AUTOPILOT_SOCIALS.includes(p as SchedulableSocial)) { report.unsupported.push(p); continue }
    const s = p as SchedulableSocial
    if (!connected.has(s)) { report.notConnected.push(p); continue }
    if (!tierAllowsSocial(tier, s)) { report.notInTier.push(p); continue }
    if (queued.has(s)) { report.alreadyQueued.push(p); continue }
    eligible.push(s)
  }
  if (!eligible.length) return report

  const caption = `${title}${wpUrl ? `\n\n${wpUrl}` : ''}`.slice(0, 900)
  // Each platform's hashtags picked by the engine (lib/hashtag-data).
  const captions = await scheduledCaptions(caption, { title, userId: job.user_id }, eligible)
  const now = Date.now()
  const rows = eligible.map(p => ({
    user_id: job.user_id,
    blog_post_id: postId,
    platform: p,
    // At least 2 min out so it fires after the blog is fully live; keep the
    // per-platform spacing so channels don't all post at once.
    scheduled_at: new Date(now + Math.max(2, DEFAULT_SOCIAL_OFFSETS_MIN[p] ?? 2) * 60_000).toISOString(),
    body_text: captions[p] ?? caption,
    status: 'pending' as const,
    kind: 'social' as const,
    parent_id: null,
  }))

  let { error } = await admin.from('scheduled_posts').insert(rows)
  if (error && /column .* does not exist|does not exist|unknown column/i.test(error.message || '')) {
    const legacy = rows.map(({ kind, parent_id, ...r }) => r)
    error = (await admin.from('scheduled_posts').insert(legacy)).error
  }
  if (error) {
    report.error = error.message
    console.warn('[auto-blog] social cascade insert failed:', error.message)
    return report
  }
  report.scheduled = eligible
  return report
}

// How long the worker awaits the internal generate self-call before aborting.
// Default 290s stays just under the legacy 300s function cap. When the operator
// enables Vercel Fluid Compute (which unlocks the route's 600s maxDuration) and
// sets GENERATION_LONG_RUN=true, this rises to 560s so a ~250-290s generation
// finishes in ONE attempt — no timeout, no checkpoint-resume retry, no 10-min-
// class stale wait. These two switches are meant to be flipped together: the
// flag alone (without Fluid) just aborts later than the clamped 300s cap allows,
// which is harmless. The stale-reclaim window (720s, see lib/generation-jobs.ts)
// sits safely above the 600s route cap in every combination, so raising this
// can never cause a job to be reclaimed into a concurrent double-Opus-bill.
//
// THE LONG WAIT IS THE DEFAULT (Seb, 2026-12-06, looking into the Anthropic
// bill). The flag was never set, so the worker stopped waiting at 290s while
// the route, which DOES run past 300s here (Fluid Compute is on), finished on
// its own. Of 117 queued blog posts in two weeks, 99 took a second or third
// try, and every one of those 99 had its post saved by the FIRST try, about
// six minutes in. The second try came at minute 13 (the stale reclaim) and
// spent about three more minutes checking and publishing a live post again;
// 14 needed a third, and 3 ended 'failed' with their post live since minute
// 5. A post takes about five minutes, inside 560s. GENERATION_LONG_RUN=false
// turns it back to 290s, for a deployment without Fluid Compute.
const LONG_RUN = process.env.GENERATION_LONG_RUN !== 'false'
const RUNNER_ABORT_MS = LONG_RUN ? 560_000 : 290_000


/**
 * Run one claimed job to completion and return its result payload (stored on
 * generation_jobs.result). Throws on failure — the worker catches, records the
 * error, and re-queues or fails the job per its retry budget.
 */
export async function runGenerationJob(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  _admin: any,
  job: GenerationJob,
): Promise<Record<string, unknown>> {
  switch (job.kind) {
    case 'blog': {
      const result = await runServiceRouteJob(job, '/api/blog/generate', 'blog generation')
      // Auto-pilot opt-in: cascade the published post to the creator's chosen
      // socials. Best-effort — never fail the blog job over a social hiccup —
      // but the outcome is RECORDED on the job either way. A blog that published
      // while every channel stayed quiet used to leave nothing behind to read.
      try {
        const autoSocials = await cascadeAutopilotSocials(_admin, job, result)
        return { ...result, autoSocials }
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e)
        console.warn('[auto-blog] social cascade skipped:', message)
        return {
          ...result,
          autoSocials: {
            requested: Array.isArray(job.input?.autoSocials) ? job.input.autoSocials : [],
            scheduled: [], notConnected: [], notInTier: [], unsupported: [], alreadyQueued: [],
            error: message,
          } satisfies AutoSocialReport,
        }
      }
    }
    case 'campaign':
      return runServiceRouteJob(job, '/api/campaigns/generate', 'campaign generation')
    case 'comparison':
      throw new Error(`generation job kind "${job.kind}" is not wired yet (needs its own service-auth branch)`)
    default:
      throw new Error(`unknown generation job kind: ${String(job.kind)}`)
  }
}

/** Run a generation job by invoking an existing generate route internally in
 *  service mode. The route does the full pipeline (generate → post-process →
 *  publish) under the job's owner, off the user's request. Shared by every
 *  job kind whose route has the x-mvp-service auth branch (blog, campaign). */
async function runServiceRouteJob(
  job: GenerationJob,
  routePath: string,
  label: string,
): Promise<Record<string, unknown>> {
  const secret = process.env.CRON_SECRET
  if (!secret) throw new Error('CRON_SECRET not set — cannot make the internal service call')

  const init = {
    method: 'POST' as const,
    headers: {
      'Content-Type': 'application/json',
      'x-mvp-service': secret,
      'x-mvp-service-user': job.user_id,
      'x-mvp-service-owner': job.owner_id,
      // Job id so the route can checkpoint its generator output (migration 149)
      // and, on a retry, reuse it instead of re-billing a fresh Opus generation.
      'x-mvp-service-job': job.id,
    },
    body: JSON.stringify(job.input ?? {}),
    // Abort budget for the internal generate call. 290s under the legacy 300s
    // cap; 560s when GENERATION_LONG_RUN + Fluid Compute give the route a 600s
    // budget so attempt #1 finishes in one pass (see RUNNER_ABORT_MS above).
    //
    // Stated BOTH ways on purpose. fetchWithTimeout no longer imposes its 30s
    // default over a caller signal, but this call is the one that proved how
    // expensive that mistake is: generating and publishing a post takes about
    // four minutes, every job died at 30 seconds, and because the abandoned
    // route kept publishing server-side the posts appeared while the worker
    // recorded failure and the social cascade never ran. Naming the budget here
    // means a future default can never quietly shorten it again.
    //
    // SENT OVER node:https, NOT fetch (lib/long-http). Node's fetch stops
    // waiting for headers at 300s whatever signal it is given, so this 560s
    // budget really ended at 300s: the job was left running, picked up again
    // at 720s and written a second time, the very thing the long wait was for.
    timeoutMs: RUNNER_ABORT_MS,
    signal: AbortSignal.timeout(RUNNER_ABORT_MS),
    // CRITICAL: never auto-follow. NEXT_PUBLIC_APP_URL is the non-www
    // canonical, but the domain layer 30x-redirects non-www → www — and
    // fetch's auto-follow DOWNGRADES POST to GET on 301/302, which hits the
    // route's missing GET handler as a 405 ("blog generation returned 405",
    // first observed on the queue's first production run 2026-06-11). We
    // follow one hop manually below, re-issuing the SAME POST.
    redirect: 'manual' as const,
  }

  let res: LongHttpResponse
  try {
    // Follow redirect CHAINS manually (up to 5 hops), re-issuing the same
    // POST each time. One hop wasn't enough in production: the canonical
    // redirect can stack with trailing-slash/host normalization (observed
    // 2026-06-11: 405 → fixed one hop → then "returned 307" = a second hop).
    // The hop log makes any remaining loop visible in Vercel logs.
    let url = `${resolveSelfBaseUrl()}${routePath}`
    const hops: string[] = []
    res = await nodeHttp.fetch(url, init)
    while ([301, 302, 303, 307, 308].includes(res.status) && hops.length < 5) {
      const loc = res.headers.get('location')
      if (!loc) break
      url = new URL(loc, url).toString()
      hops.push(`${res.status}→${url}`)
      res = await nodeHttp.fetch(url, init)
    }
    if (hops.length) console.log('[generation-job] self-call redirect chain:', hops.join(' | '), '→ final', res.status)
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      // Still redirecting after 5 hops = a redirect loop in the domain
      // config — deterministic, don't burn the retry budget on it.
      throw new Error(`PERMANENT: self-call stuck in a redirect loop (${hops.join(' | ')}) — check the domain redirect configuration for ${resolveSelfBaseUrl()}`)
    }
  } catch (e) {
    // TAG a deadline so the worker leaves the job 'running' for stale recovery
    // instead of requeuing into a concurrent double-run — the route does not
    // abort when we disconnect, so it may still be publishing on its side.
    //
    // This used to read `e.name` directly and had not fired since fetchWithTimeout
    // started rewording timeouts: that rewording threw a plain Error, whose name
    // is "Error", so every self-call timeout took the ordinary-failure branch and
    // was requeued. The route it had abandoned published anyway, the retry
    // published again, and a creator got three copies of the same post a minute
    // apart. Ask the module that raised it, which knows all four shapes.
    const tagged = tagIfTimeout(e, label)
    if (tagged) throw tagged
    throw e
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let data: any = null
  try { data = await res.json() } catch { /* non-JSON body (e.g. a raw 504) */ }
  if (!res.ok) {
    const msg = (data && data.error) || `${label} returned ${res.status}`
    // 4xx responses are deterministic refusals (review-worthiness gate, caps,
    // validation) — retrying replays the exact same refusal three times. Tag
    // them so the worker terminally fails the job on the first attempt; 5xx /
    // network errors keep the normal retry budget.
    //
    // A WordPress connection block (firewall/WAF, deactivated plugin, bad app
    // password) is ALSO deterministic even though it surfaces as a 5xx — the
    // site refuses every write until the user fixes it, so 3 retries just burn
    // time. Tag it PERMANENT too so it fails fast with the doctor message.
    if ((res.status >= 400 && res.status < 500) || isWpConnectionError(msg)) {
      throw new Error('PERMANENT: ' + msg)
    }
    throw new Error(msg)
  }
  return data && typeof data === 'object' ? data : { ok: true }
}
