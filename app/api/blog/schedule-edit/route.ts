// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// PATCH /api/blog/schedule-edit
//   Edit an ALREADY-scheduled blog post without regenerating it:
//     • move the scheduled date/time (shifts the social cascade with it), and/or
//     • add social platforms (e.g. Facebook, now that it's connected), and/or
//     • remove queued platforms, and/or
//     • cancel the schedule outright ({ cancel: true }).
//
// Body: {
//   blogPostId: string,
//   scheduledFor?: string,          // ISO, future — new publish time
//   addPlatforms?: string[],        // schedulable socials to queue
//   removePlatforms?: string[],     // queued socials to drop
//   siteId?: string | null,
// }
//
// Only touches PENDING schedules (a post that hasn't fired yet). The blog post
// already exists in WordPress as future/draft, so we never re-run generation.

import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { getPublishContext } from '@/lib/agency-publish'
import { tierAllowsSocial, normalizeTier, type Tier } from '@/lib/tier'
import { DEFAULT_SOCIAL_OFFSETS_MIN, scheduleTooFar, SCHEDULE_TOO_FAR_WORDS, type SchedulableSocial } from '@/lib/schedule-types'
import { getConnectedPlatforms } from '@/lib/channel-health'
import { credsForPost } from '@/lib/post-site'
import { createWordPressService } from '@/services/wordpress'

export const runtime = 'nodejs'
// A WordPress write here can take a while on a slow host: the body-auth proxy
// leg aborts at 30s (lib/wp-proxy), then the legacy Basic-Auth path allows 45s,
// and a 401 sends it round again for another 45s. Undeclared, this route
// inherited the platform default, so a slow host could kill it AFTER
// blog_posts.scheduled_for had been moved but BEFORE the social cascade was
// shifted, leaving the post and its socials on different times.
export const maxDuration = 120

const SUPPORTED_SOCIALS: SchedulableSocial[] = ['facebook', 'threads', 'twitter', 'linkedin', 'bluesky', 'telegram', 'pinterest']

/* eslint-disable @typescript-eslint/no-explicit-any */

export async function PATCH(request: Request) {
  try {
    // A Virtual Assistant publishes through the owner's accounts (lib/agency-publish).
    const pub = await getPublishContext(await createServerClient())
    if ('error' in pub) return pub.error
    const { supabase, user } = pub

    /** Set when MVP's own schedule moved but WordPress's did not. The two then
     *  disagree about when the post publishes, and WordPress wins. */
    let wpWarning: string | null = null

    const body = (await request.json()) as {
      blogPostId?: string
      scheduledFor?: string
      addPlatforms?: string[]
      removePlatforms?: string[]
      /** Per-channel caption edits: { facebook: "...", linkedin: "..." }. Applied
       *  to both newly-added rows and existing pending rows for that platform. */
      bodies?: Record<string, string>
      siteId?: string | null
      /** Stop this post going out at all: its publish and every queued social. */
      cancel?: boolean
    }
    const blogPostId = (body.blogPostId || '').trim()
    if (!blogPostId) return NextResponse.json({ error: 'blogPostId required' }, { status: 400 })

    const addPlatforms = [...new Set((Array.isArray(body.addPlatforms) ? body.addPlatforms : []).filter(p => SUPPORTED_SOCIALS.includes(p as SchedulableSocial)))] as SchedulableSocial[]
    const removePlatforms = [...new Set((Array.isArray(body.removePlatforms) ? body.removePlatforms : []).filter(Boolean))]
    const bodies: Record<string, string> = (body.bodies && typeof body.bodies === 'object') ? body.bodies : {}

    // Load the post + confirm ownership + that it's actually scheduled.
    const { data: post } = await (supabase as any)
      .from('blog_posts')
      .select('id, title, wordpress_url, wordpress_post_id, wordpress_site_id, scheduled_for, schedule_mode, scheduled_social_platforms, status')
      .eq('id', blogPostId).eq('user_id', user.id).maybeSingle()
    if (!post) return NextResponse.json({ error: 'Scheduled post not found.' }, { status: 404 })
    if (!post.scheduled_for) return NextResponse.json({ error: 'This post is not scheduled.' }, { status: 400 })

    const oldBaseMs = new Date(post.scheduled_for as string).getTime()
    const scheduleMode = (post.schedule_mode as string) || 'wp-native'

    const { data: tierRow } = await supabase.from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
    const tier: Tier = normalizeTier(tierRow?.tier)

    // Pending schedule rows for this post (social children + any blog_publish parent).
    const { data: pendingRows } = await (supabase as any)
      .from('scheduled_posts')
      .select('id, kind, platform, scheduled_at')
      .eq('user_id', user.id).eq('blog_post_id', blogPostId).eq('status', 'pending')
    const pending = (pendingRows ?? []) as Array<{ id: string; kind: string | null; platform: string | null; scheduled_at: string }>

    // ── 0. CANCEL THE SCHEDULE ─────────────────────────────────────────────
    // Support, 2026-11-21: "I don't see the option to delete the scheduled
    // post." A creator had moved one to the year 3032 because nothing would
    // stop it. A post scheduled with nothing queued shows in the Scheduled list
    // with no Cancel at all, and cancelling a queued publish row never stopped
    // the post either: scheduled_for stayed, and the missed-schedule sweep
    // (lib/missed-schedule-heal) publishes any draft-flip draft whose time has
    // passed. A real cancel does three things, WordPress first so a refusal
    // there changes nothing here: a post WordPress holds as scheduled
    // (wp-native) goes back to draft, every pending row for it is cancelled,
    // and its scheduled time is cleared so nothing publishes it later.
    if (body.cancel === true) {
      if (scheduleMode !== 'draft-flip' && post.wordpress_post_id) {
        try {
          const creds = await credsForPost(supabase, user.id, { wordpress_url: post.wordpress_url as string | null, wordpress_site_id: (post.wordpress_site_id as string) ?? body.siteId ?? null })
          if (!creds) return NextResponse.json({ error: 'WordPress is not connected for this site, so MVP could not stop it: the post still publishes at its time. Reconnect WordPress and cancel again, or set the post to draft in WordPress.' }, { status: 502 })
          const wp = createWordPressService(creds.wordpress_url, creds.wordpress_username, creds.wordpress_app_password, creds.wordpress_api_token ?? undefined)
          await wp.updatePost(post.wordpress_post_id as number, { status: 'draft' })
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e)
          return NextResponse.json({ error: `WordPress did not take the change (${msg.slice(0, 120)}), so the post still publishes at its time. Try again in a minute, or set it to draft in WordPress.` }, { status: 502 })
        }
      }
      const { data: stopped, error: rowsErr } = await (supabase as any).from('scheduled_posts')
        .update({ status: 'cancelled', updated_at: new Date().toISOString() })
        .eq('user_id', user.id).eq('blog_post_id', blogPostId).eq('status', 'pending')
        .select('id')
      if (rowsErr) return NextResponse.json({ error: `The queued posts were not cancelled: ${rowsErr.message}. Nothing was changed; try again.` }, { status: 500 })
      const { error: clearErr } = await (supabase as any).from('blog_posts').update({ scheduled_for: null }).eq('id', blogPostId).eq('user_id', user.id)
      if (clearErr) return NextResponse.json({ error: `The queued social posts were cancelled, but the post's time was not cleared (${clearErr.message}), so it can still publish. Try again.` }, { status: 500 })
      return NextResponse.json({ ok: true, cancelled: true, cancelledRows: ((stopped ?? []) as unknown[]).length, wpDraft: scheduleMode !== 'draft-flip' && !!post.wordpress_post_id })
    }

    // ── 1. Reschedule ──────────────────────────────────────────────────────
    let newBaseMs = oldBaseMs
    if (typeof body.scheduledFor === 'string' && body.scheduledFor.trim()) {
      newBaseMs = new Date(body.scheduledFor).getTime()
      if (isNaN(newBaseMs)) return NextResponse.json({ error: 'scheduledFor is not a valid timestamp.' }, { status: 400 })
      if (newBaseMs <= Date.now() + 60_000) return NextResponse.json({ error: 'New time must be at least 1 minute in the future.' }, { status: 400 })
      if (scheduleTooFar(newBaseMs)) return NextResponse.json({ error: SCHEDULE_TOO_FAR_WORDS }, { status: 400 })

      const newIso = new Date(newBaseMs).toISOString()
      await (supabase as any).from('blog_posts').update({ scheduled_for: newIso }).eq('id', blogPostId).eq('user_id', user.id)

      // wp-native: WordPress owns the publish — move the WP post's date.
      //
      // WHEN THIS FAILS, SAY SO. MVP's own scheduled_for has already been
      // moved by the update above, so a swallowed failure here leaves the two
      // systems disagreeing about when the post goes out, and WordPress is the
      // one that actually publishes. The creator is told their post moved; it
      // publishes at the old time anyway. This used to be a console.warn, which
      // is the same as nothing: a cron has no user and neither does a log line.
      if (scheduleMode !== 'draft-flip' && post.wordpress_post_id) {
        try {
          const creds = await credsForPost(supabase, user.id, { wordpress_url: post.wordpress_url as string | null, wordpress_site_id: (post.wordpress_site_id as string) ?? body.siteId ?? null })
          if (!creds) {
            wpWarning = 'MVP moved this post, but WordPress is not connected for this site, so the live post still publishes at its original time. Reconnect WordPress and set the time again.'
          } else {
            const wp = createWordPressService(creds.wordpress_url, creds.wordpress_username, creds.wordpress_app_password, creds.wordpress_api_token ?? undefined)
            await wp.updatePost(post.wordpress_post_id as number, { status: 'future', date: newIso })
          }
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e)
          console.warn('[schedule-edit] WP reschedule failed:', msg)
          wpWarning = /abort|timeout|timed out/i.test(msg)
            ? 'MVP moved this post, but WordPress did not answer in time, so the live post still publishes at its original time. Your site may be slow right now. Try setting the time again in a minute.'
            : `MVP moved this post, but WordPress refused the change (${msg.slice(0, 120)}), so the live post still publishes at its original time.`
        }
      }

      // Shift every pending row (blog_publish parent + social children) by the
      // same delta so the cascade keeps its spacing.
      const delta = newBaseMs - oldBaseMs
      if (delta !== 0 && pending.length) {
        const shifted = await Promise.all(pending.map(r =>
          (supabase as any).from('scheduled_posts')
            .update({ scheduled_at: new Date(new Date(r.scheduled_at).getTime() + delta).toISOString() })
            .eq('id', r.id).eq('user_id', user.id),
        ))
        // A SOCIAL LEFT ON THE OLD TIME IS A HALF-APPLIED RESCHEDULE TOO.
        const stuck = (shifted as Array<{ error?: unknown }>).filter(r => r?.error).length
        if (stuck && !wpWarning) wpWarning = `The post moved, but ${stuck} of its queued social post${stuck === 1 ? '' : 's'} did not, so ${stuck === 1 ? 'it goes' : 'they go'} out at the old time. Set the time again.`
      }
    }

    // ── 2. Remove platforms ────────────────────────────────────────────────
    // A DELETE THAT REMOVED NOTHING IS NOT A REMOVAL. Without a delete policy
    // (migration 412) RLS turns this into a no-op with no error, the push still
    // fires, and the screen said "Schedule updated". Ask for the deleted rows
    // back and name every platform that had a pending push and still has it.
    const notRemoved: string[] = []
    if (removePlatforms.length) {
      const hadPending = new Set(pending.filter(r => r.kind === 'social' && r.platform && removePlatforms.includes(r.platform)).map(r => r.platform as string))
      const { data: gone, error: delErr } = await (supabase as any).from('scheduled_posts')
        .delete()
        .eq('user_id', user.id).eq('blog_post_id', blogPostId).eq('status', 'pending').eq('kind', 'social')
        .in('platform', removePlatforms)
        .select('platform')
      const removed = new Set(((gone ?? []) as Array<{ platform: string | null }>).map(r => r.platform as string))
      for (const p of hadPending) if (delErr || !removed.has(p)) notRemoved.push(p)
      if (delErr) console.warn('[schedule-edit] remove platforms:', delErr.message)
    }

    // ── 2b. Edit captions on EXISTING queued platforms ─────────────────────
    // (platforms that stay put — not being added this call, not removed).
    {
      const existingSocial = new Set(pending.filter(r => r.kind === 'social' && r.platform).map(r => r.platform as string))
      const edits = Object.entries(bodies).filter(([p, text]) =>
        typeof text === 'string' && text.trim() &&
        existingSocial.has(p) &&
        !addPlatforms.includes(p as SchedulableSocial) &&
        !removePlatforms.includes(p),
      )
      if (edits.length) {
        await Promise.all(edits.map(([p, text]) =>
          (supabase as any).from('scheduled_posts')
            .update({ body_text: text.trim().slice(0, 900) })
            .eq('user_id', user.id).eq('blog_post_id', blogPostId).eq('status', 'pending').eq('kind', 'social').eq('platform', p),
        ))
      }
    }

    // ── 3. Add platforms ───────────────────────────────────────────────────
    const skipped: string[] = []
    const added: string[] = []
    if (addPlatforms.length) {
      const connected = await getConnectedPlatforms(supabase, user.id)
      const alreadyQueued = new Set(pending.filter(r => r.kind === 'social' && r.platform).map(r => r.platform as string))
      const parentId = pending.find(r => r.kind === 'blog_publish')?.id ?? null
      const title = (post.title as string) || 'New post'
      const link = (post.wordpress_url as string) || ''
      const defaultBody = `${title}${link ? `\n\n${link}` : ''}`.slice(0, 900)

      const rows: any[] = []
      for (const p of addPlatforms) {
        if (alreadyQueued.has(p)) continue // already scheduled — no dupe
        if (!tierAllowsSocial(tier, p)) { skipped.push(`${p} (not on your plan)`); continue }
        if (!connected.has(p)) { skipped.push(`${p} (not connected)`); continue }
        const offset = DEFAULT_SOCIAL_OFFSETS_MIN[p] ?? 0
        const caption = (typeof bodies[p] === 'string' && bodies[p].trim()) ? bodies[p].trim().slice(0, 900) : defaultBody
        rows.push({
          user_id: user.id,
          blog_post_id: blogPostId,
          platform: p,
          scheduled_at: new Date(newBaseMs + offset * 60_000).toISOString(),
          body_text: caption,
          status: 'pending',
          kind: 'social',
          parent_id: parentId,
        })
        added.push(p)
      }
      if (rows.length) {
        // Same migration-103 fallback the create route uses.
        let { error } = await (supabase as any).from('scheduled_posts').insert(rows)
        if (error && /column .* does not exist|does not exist|unknown column/i.test(error.message || '')) {
          const legacy = rows.map(({ kind, parent_id, ...r }) => r)
          error = (await (supabase as any).from('scheduled_posts').insert(legacy)).error
        }
        if (error) return NextResponse.json({ error: `Could not add platforms: ${error.message}` }, { status: 500 })
      }
    }

    // ── 4. Sync the ticked-platforms list on the post ──────────────────────
    const current = new Set<string>(Array.isArray(post.scheduled_social_platforms) ? post.scheduled_social_platforms : [])
    for (const p of added) current.add(p)
    for (const p of removePlatforms) if (!notRemoved.includes(p)) current.delete(p)
    await (supabase as any).from('blog_posts')
      .update({ scheduled_social_platforms: [...current] })
      .eq('id', blogPostId).eq('user_id', user.id)
      .then((r: any) => { if (r?.error) console.warn('[schedule-edit] ticked-platforms sync:', r.error.message) }, () => {})

    return NextResponse.json({
      // NOT ok when WordPress did not take the new date. The post's own page is
      // what readers see, so a half-applied reschedule is a failed reschedule
      // even though every MVP-side write succeeded.
      ok: !wpWarning && notRemoved.length === 0,
      scheduledFor: new Date(newBaseMs).toISOString(),
      platforms: [...current],
      added,
      removed: removePlatforms.filter(p => !notRemoved.includes(p)),
      // Platforms whose pending push the database refused to delete: they
      // still publish, and the modal says so instead of "Schedule updated".
      notRemoved,
      skipped,
      wpWarning,
    })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
