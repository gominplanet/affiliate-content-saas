// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Daily Auto-pilot: for each site whose creator turned the toggle ON, publish
// ONE blog post that day from their next un-blogged YouTube video (full
// pipeline: hero + internal images + schema, via the generation-job queue). No
// social push.
//
// HARD RULE: one post per USER per day, every tier (users who want more do it
// manually). Underneath, the normal monthly cap + spend gate still apply — when
// a user is out of monthly allowance, auto-pilot pauses, emails them once, and
// resumes automatically next cycle.
//
// Auth: Vercel cron carries `Authorization: Bearer ${CRON_SECRET}`.
// State: wordpress_sites.blog_customizations.autoBlog (per site, no migration).

import { NextResponse } from 'next/server'
import { introStart } from '@/lib/intro-allowance'
import { createAdminClient } from '@/lib/supabase/admin'
import { normalizeTier, TIERS, billingWindow, effectivePostCap, NOT_ARTICLE, type Tier } from '@/lib/tier'
import { spendGate } from '@/lib/ai-spend'
import { enqueueGenerationJob } from '@/lib/generation-jobs'
import { videosNotPublic } from '@/lib/video-public'
import { sendEmail, isEmailConfigured } from '@/services/email'

export const runtime = 'nodejs'
export const maxDuration = 300

const MIN_HOURS_BETWEEN_RUNS = 20

/* eslint-disable @typescript-eslint/no-explicit-any */

interface AutoBlogState {
  enabled?: boolean
  lastRunAt?: string | null
  pausedReason?: string | null
  pausedAt?: string | null
  recentVideoIds?: string[]
  /** Socials to auto-post when the daily post goes live. Empty = blog only. */
  socials?: string[]
  /** How often to publish. Default 'daily'. The *_week variants fire only on the
   *  weekdays listed in `days` (0=Sun..6=Sat, UTC). */
  cadence?: 'daily' | 'alternate' | '3x_week' | '2x_week' | '1x_week'
  days?: number[]
}

/** Is today a publish day for this cadence, given the last run? */
function shouldRunToday(state: AutoBlogState): boolean {
  const lastMs = state.lastRunAt ? new Date(state.lastRunAt).getTime() : 0
  const hoursSince = (Date.now() - lastMs) / 36e5
  const cadence = state.cadence || 'daily'
  if (cadence === 'daily') return hoursSince >= MIN_HOURS_BETWEEN_RUNS
  if (cadence === 'alternate') return hoursSince >= 44 // ~every other day
  // Weekly cadences: publish only on the chosen weekdays, once per day.
  const days = Array.isArray(state.days) ? state.days : []
  if (!days.length) return false
  const todayDow = new Date().getUTCDay()
  return days.includes(todayDow) && hoursSince >= MIN_HOURS_BETWEEN_RUNS
}

export async function GET(request: Request) {
  const authHeader = request.headers.get('authorization')
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const admin = createAdminClient() as any
  const nowIso = new Date().toISOString()
  const results: Array<{ user: string; status: string; videoId?: string; error?: string }> = []
  // STOP WITH TIME TO FINISH THE SITE IN HAND. A run killed between the
  // enqueue and the save never records lastRunAt, and the sites after it are
  // reported nowhere. Each site is a few reads and one YouTube check, so 30
  // seconds is ample; sites not reached are listed as deferred.
  const started = Date.now()
  const left = () => maxDuration * 1000 - 30_000 - (Date.now() - started)

  // Every site with the toggle on. The JSON filter matches only rows that set it.
  const { data: sites } = await admin
    .from('wordpress_sites')
    .select('id, user_id, blog_customizations')
    .eq('blog_customizations->autoBlog->>enabled', 'true')
    .limit(500)

  // One post per USER per day — if a user has auto-pilot on for more than one
  // site, only their first site runs today.
  const handledUsers = new Set<string>()

  for (const site of (sites ?? []) as Array<{ id: string; user_id: string; blog_customizations: any }>) {
    const userId = site.user_id
    const siteId = site.id
    if (handledUsers.has(userId)) { results.push({ user: userId, status: 'user_already_handled' }); continue }
    if (left() < 0) { results.push({ user: userId, status: 'deferred_out_of_time' }); continue }

    const customizations = (site.blog_customizations && typeof site.blog_customizations === 'object' ? site.blog_customizations : {}) as Record<string, any>
    const state: AutoBlogState = (customizations.autoBlog && typeof customizations.autoBlog === 'object' ? customizations.autoBlog : {})

    const save = async (patch: Partial<AutoBlogState>) => {
      const next = { ...state, ...patch }
      await admin.from('wordpress_sites')
        .update({ blog_customizations: { ...customizations, autoBlog: next } })
        .eq('id', siteId)
    }

    try {
      // Is today a publish day for this user's cadence (and not already run)?
      if (!shouldRunToday(state)) { handledUsers.add(userId); results.push({ user: userId, status: 'not_scheduled_today' }); continue }

      const { data: integ } = await admin
        .from('integrations')
        // '*' reads limits_cohort and subscribed_at when present.
        .select('*')
        .eq('user_id', userId).maybeSingle()
      const tier = normalizeTier(integ?.tier) as Tier
      // ONLY A PLAN WITH A MONTHLY BLOG ALLOWANCE. The trial tier (TRYBE MVP
      // Free and Plus, which have no blog) has no monthly number, so it read
      // as unlimited: a member who left Pro for Plus with auto-pilot on got
      // a post a day. Admin stays unlimited (overnight audit, 2026-12-20).
      if (tier !== 'admin' && !(TIERS[tier].postsPerMonth ?? 0)) {
        handledUsers.add(userId); results.push({ user: userId, status: 'not_on_plan' }); continue
      }
      const { startISO } = billingWindow({
        periodStart: integ?.subscription_period_start ?? null,
        periodEnd: integ?.subscription_period_end ?? null,
      })
      // THE CAP THE APP ENFORCES: the stepped cap (a lowered allowance lands
      // on the next billing month) and the first week's quarter, not the raw
      // plan number, so auto-pilot neither stops early nor runs past it.
      const cap = effectivePostCap(tier, startISO, (integ as { limits_cohort?: string | null } | null)?.limits_cohort, introStart(integ))

      // Monthly cap (count-based, same window the app uses). null = unlimited.
      if (cap !== null) {
        const { count } = await admin
          .from('blog_posts')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', userId)
          .or(NOT_ARTICLE)
          .gte('published_at', startISO)
        if ((count ?? 0) >= cap) {
          if (state.pausedReason !== 'cap') { await save({ pausedReason: 'cap', pausedAt: nowIso }); await notifyPaused(admin, userId, 'cap').catch(() => {}) }
          handledUsers.add(userId); results.push({ user: userId, status: 'paused_cap' }); continue
        }
      }

      const blocked = await spendGate(userId, tier)
      if (blocked) {
        if (state.pausedReason !== 'spend') { await save({ pausedReason: 'spend', pausedAt: nowIso }); await notifyPaused(admin, userId, 'spend').catch(() => {}) }
        handledUsers.add(userId); results.push({ user: userId, status: 'paused_spend' }); continue
      }

      // Pick the next un-blogged video, newest first, excluding any we recently
      // attempted (so one non-review video can't block auto-pilot forever).
      const recent = new Set(Array.isArray(state.recentVideoIds) ? state.recentVideoIds : [])
      const [{ data: vids }, { data: bloggedRows }] = await Promise.all([
        admin.from('youtube_videos').select('id, published_at, youtube_video_id')
          .eq('user_id', userId).order('published_at', { ascending: false, nullsFirst: false }).limit(200),
        admin.from('blog_posts').select('video_id').eq('user_id', userId).not('video_id', 'is', null).limit(2000),
      ])
      const blogged = new Set((bloggedRows ?? []).map((b: any) => b.video_id as string))
      // ONLY A VIDEO THE PUBLIC CAN WATCH. Newest first used to include a
      // video scheduled for tomorrow or still private: the post went live
      // embedding a video nobody could play, and YouTube serves no thumbnail
      // for it, so the post had no featured image either (eero Pro 6E, one
      // day early). A video whose time has not come, or that YouTube says is
      // not public, is left for a later run, not written off: it is not added
      // to the recent list, so it is picked the run after it goes live.
      const nowMs = Date.now()
      const candidates = ((vids ?? []) as Array<{ id: string; published_at: string | null; youtube_video_id: string | null }>)
        .filter((v) => !blogged.has(v.id) && !recent.has(v.id))
        .filter((v) => !v.published_at || new Date(v.published_at).getTime() <= nowMs)
        .slice(0, 25)
      // The same rule the post writer enforces (lib/video-public); asked here
      // too so a run picks a video it can write instead of failing on one.
      const blockedIds = new Set((await videosNotPublic(candidates.filter((v) => v.youtube_video_id)
        .map((v) => ({ youtubeVideoId: v.youtube_video_id as string, publishedAt: v.published_at })))).map((n) => n.youtubeVideoId))
      const nextVideo = candidates.find((v) => !v.youtube_video_id || !blockedIds.has(v.youtube_video_id))
      if (!nextVideo) {
        handledUsers.add(userId)
        results.push({ user: userId, status: candidates.length ? 'waiting_for_public_video' : 'no_videos_left' })
        continue
      }

      // Enqueue the SAME blog pipeline the app uses (service-auth worker runs it),
      // targeting THIS site.
      const jobId = await enqueueGenerationJob(admin, {
        userId, ownerId: userId, kind: 'blog',
        // autopilot: its posts go out with nobody looking, so the quality gate
        // holds weak ones as drafts (app/api/blog/generate).
        input: { videoId: nextVideo.id, siteId, autoSocials: Array.isArray(state.socials) ? state.socials : [], autopilot: true },
      })
      if (!jobId) { results.push({ user: userId, status: 'enqueue_failed' }); continue }

      const nextRecent = [nextVideo.id, ...(state.recentVideoIds ?? [])].slice(0, 10)
      await save({ lastRunAt: nowIso, pausedReason: null, pausedAt: null, recentVideoIds: nextRecent })
      handledUsers.add(userId)
      results.push({ user: userId, status: 'enqueued', videoId: nextVideo.id })
    } catch (e) {
      console.error('[auto-blog] user', userId, e instanceof Error ? e.message : e)
      results.push({ user: userId, status: 'error', error: (e instanceof Error ? e.message : String(e)).slice(0, 200) })
    }
  }

  return NextResponse.json({ ok: true, ran: results.length, results })
}

/** Email the creator once when auto-pilot pauses. Best-effort. */
async function notifyPaused(admin: any, userId: string, reason: 'cap' | 'spend'): Promise<void> {
  if (!isEmailConfigured()) return
  const { data } = await admin.auth.admin.getUserById(userId)
  const email = data?.user?.email
  if (!email) return
  const why = reason === 'cap'
    ? "you've used all of this month's post allowance"
    : "your account hit its monthly AI-spend safety limit"
  await sendEmail({
    to: email,
    subject: 'Auto-pilot paused for this cycle',
    // No upgrade line: Pro is the top plan, and a new post written by hand
    // counts against the same allowance.
    text: `Heads up: your blog auto-pilot paused because ${why}. It resumes automatically at the start of your next billing month. ${reason === 'cap' ? 'Updating the posts you already have, in your own words, has no limit in the meantime.' : 'Your posts and schedules are all still there.'}\n\nSeb`,
  })
}
