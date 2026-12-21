/**
 * POST /api/youtube/shorts/render
 *
 * Shorts Studio — the "factory". Takes a planned clip (a youtube_shorts row) +
 * the creator's uploaded source MP4 and renders the finished vertical Short via
 * Cloudinary: trim → 9:16 reframe → burned subtitles. The source file is
 * uploaded once (client-side, to Supabase) and reused across every clip from the
 * same video — we never server-pull the video from YouTube (YouTube ToS), the
 * same rule the Instagram burner follows.
 *
 * Body: { shortId, subtitleStyle? }
 * Returns: { ok, short } | { error, needsUpload?, videoId? }
 *
 * Pro-only. No AI cost (pure Cloudinary), so it's off the generation quota.
 */
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { normalizeTier, billingWindow, type Tier } from '@/lib/tier'
import { cloudinaryConfigured, cloudinaryKnownDown, renderVerticalShort, getLastShortError } from '@/services/cloudinary'
import { clipRenderFailureWords, clipRenderFailureRecord } from '@/lib/clip-render-failure'
import { ingestConfigured, clipSegment, renderShort, renderShortSegment, ingestYouTubeVideo, getLastIngestError } from '@/lib/youtube-ingest'
import { buildCaptionChunks, isPowerWord } from '@/lib/shorts-captions'
import { recordUsage } from '@/lib/ai-usage'
import { rowToShort } from '@/lib/shorts-row'
import { storagePathFromPublicUrl } from '@/lib/storage-url'
import { shortsCapFor, checkUsageCap, PRIMARY_FEATURE } from '@/lib/usage-cap'
import { allowanceOwnerOf } from '@/lib/billing-owner'
import { introCap, withIntroNote } from '@/lib/intro-allowance'
import { subscribedAtFor } from '@/lib/intro-allowance-server'
import { SUBTITLE_STYLES, type SubtitleStyle, type CaptionChunk } from '@/lib/shorts-types'
import { hasVideoTools } from '@/lib/amazon-plan'
import { silenceCuts } from '@/lib/shorts-snap'
import { cleanHook } from '@/lib/shorts-hooks'
import { makeRenderJob, BACKGROUND_RENDER_SEC } from '@/lib/render-job'

export const runtime = 'nodejs'
export const maxDuration = 300

export async function POST(request: Request) {
  // The monthly cap is claimed atomically up front (a reservation row) and
  // refunded here if the render doesn't finish — so a failed/aborted render
  // never burns the user's quota. See the finally block.
  let reservationId: string | null = null
  let renderSucceeded = false
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    // A TEAM MEMBER RENDERS FROM THE OWNER'S ALLOWANCE (Seb, 2026-12-20;
    // lib/team-allowance): the owner's plan, window and count.
    const allowanceId = await allowanceOwnerOf(user.id)
    const teamMember = allowanceId !== user.id
    const { data: intRow } = await (createAdminClient() as any)
      .from('integrations')
      .select('tier,subscription_period_start,subscription_period_end')
      .eq('user_id', allowanceId).single()
    const tier = normalizeTier(intRow?.tier) as Tier
    if (!hasVideoTools(tier)) {
      return NextResponse.json({
        error: 'Rendering clips is part of the Pro plan.',
        limitReached: true, cap: 'shorts_studio', currentTier: tier,
        upgrade: { tier: 'pro', label: 'Pro', limit: null },
      }, { status: 403 })
    }

    // Monthly cap on finished Shorts (admin = unlimited), claimed ATOMICALLY so
    // concurrent renders can't slip past it. The RPC locks per-user, counts, and
    // (if under cap) inserts a zero-cost reservation row it returns; we refund it
    // in the finally if the render fails. Real render cost is logged separately
    // as 'shorts_render_cost' so it never double-counts the cap.
    // A quarter in the member's first 7 days (lib/intro-allowance).
    const subscribedAt = await subscribedAtFor(allowanceId)
    const capLimit = introCap(shortsCapFor(tier), subscribedAt)
    const { startISO, resetLabel } = billingWindow({
      periodStart: (intRow?.subscription_period_start as string | null) ?? null,
      periodEnd: (intRow?.subscription_period_end as string | null) ?? null,
    })
    const overCap = () => NextResponse.json({
      error: withIntroNote(`You've rendered all ${capLimit} Shorts for this billing period. Resets ${resetLabel}.`, subscribedAt),
      limitReached: true, cap: 'shorts_studio', currentTier: tier,
    }, { status: 429 })
    // The claim writes its row under the signed-in user, so a team member's
    // render is checked against the owner's count instead and recorded under
    // the owner once it went (recordUsage, the no-reservation path below).
    if (teamMember) {
      const used = await checkUsageCap(supabase, allowanceId, PRIMARY_FEATURE.short, capLimit,
        (intRow?.subscription_period_start as string | null) ?? null,
        (intRow?.subscription_period_end as string | null) ?? null)
      if (used?.exceeded) return overCap()
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: claimed, error: claimErr } = teamMember
      ? { data: null, error: null }
      : await (supabase as any).rpc('claim_shorts_render', { p_cap: capLimit, p_since: startISO, p_tier: tier })
    if (teamMember) {
      // No reservation: counted when the render went.
    } else if (claimErr) {
      // A telemetry/claim hiccup must never hard-block a paid render — fall
      // through uncapped (matches the old fail-open) and log it.
      console.error('[shorts/render] claim', claimErr.message)
    } else if (claimed === null) {
      return overCap()
    } else {
      reservationId = claimed as string
    }
    // Need at least one render engine: the FFmpeg service (primary, animated
    // captions) or Cloudinary (fallback, static captions).
    if (!ingestConfigured() && !cloudinaryConfigured()) {
      return NextResponse.json({ error: 'Video rendering isn\'t configured yet. Try again shortly.' }, { status: 503 })
    }

    const body = await request.json().catch(() => ({})) as { shortId?: string; subtitleStyle?: string; captions?: boolean; reframe?: string; hook?: boolean; hookText?: string; trimSilence?: boolean }
    const shortId = (body.shortId || '').trim()
    // Captions default ON; captions:false renders a clean clip (no burned text).
    const withCaptions = body.captions !== false
    if (!shortId) return NextResponse.json({ error: 'shortId is required.' }, { status: 400 })
    const style: SubtitleStyle = SUBTITLE_STYLES.includes(body.subtitleStyle as SubtitleStyle)
      ? (body.subtitleStyle as SubtitleStyle) : 'bold-white'
    // Layout (ingest service handles it; older builds ignore it).
    const renderOpts: { reframe: 'split' | 'center'; hook?: string; segments?: Array<[number, number]>; background?: { callbackUrl: string; job: string }; brandColor?: string } = {
      reframe: body.reframe === 'split' ? 'split' as const : 'center' as const,
    }
    // THE BRAND LOOK IN THE CREATOR'S OWN COLOUR: the primary colour on their
    // Brand page; the render server uses MVP's violet when none is saved.
    if (style === 'brand') {
      try {
        const { data: bp } = await createAdminClient().from('brand_profiles').select('primary_color').eq('user_id', user.id).maybeSingle()
        const hex = String((bp as { primary_color?: string | null } | null)?.primary_color || '').trim()
        if (/^#?[0-9a-f]{6}$/i.test(hex)) renderOpts.brandColor = hex.startsWith('#') ? hex : `#${hex}`
      } catch { /* MVP's violet */ }
    }
    // THE HOOK CARD IS THE CREATOR'S CHOICE (Seb, 2026-10-10): off unless
    // ticked, with the words they picked or wrote (components/clips/HookPicker).
    const withHook = body.hook === true

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabase as any
    const { data: short } = await sb.from('youtube_shorts')
      .select('*').eq('id', shortId).eq('user_id', user.id).maybeSingle()
    if (!short) return NextResponse.json({ error: 'Clip not found.' }, { status: 404 })

    // Two ways to render: (a) a source MP4 the creator uploaded, or (b) fetch
    // ONLY this clip's window from YouTube (bandwidth-saving segment download).
    const { data: video } = await sb.from('youtube_videos')
      .select('id,source_video_url,cloudinary_source_id,youtube_video_id,duration_seconds')
      .eq('id', short.video_id).eq('user_id', user.id).maybeSingle()
    let sourceUrl = (video?.source_video_url as string | null) || ''
    let hasSource = /^https:\/\//i.test(sourceUrl)
    const ytId = (short.youtube_video_id as string | null) || (video?.youtube_video_id as string | null) || ''
    const canSegment = /^[A-Za-z0-9_-]{11}$/.test(ytId) && ingestConfigured()
    if (!hasSource && !canSegment) {
      return NextResponse.json({
        error: 'Upload the source video first so we can cut this clip.',
        needsUpload: true, videoId: short.video_id,
      }, { status: 412 })
    }

    // Cues are stored WORD-level (one entry per spoken word, clip-relative) so
    // the caption engine can animate word-by-word.
    const rawCues = (Array.isArray(short.subtitles) ? short.subtitles : []) as CaptionChunk[]
    // CAPTIONS ASKED FOR, NO WORDS TO BURN: say so instead of rendering a
    // clean clip and calling it done. A whole-video clip made before
    // 2026-10-06 was saved with no words; pressing its button again adds them.
    if (withCaptions && rawCues.length === 0) {
      const whole = Number(short.start_sec) === 0 && short.reason === 'The whole video, as you asked.'
      return NextResponse.json({
        error: whole
          ? 'This clip has no transcript saved, so there are no captions to add. Press Post the whole video again to add the words, then Re-render. Or untick Captions to render it without them.'
          : 'This clip has no transcript saved, so there are no captions to add. Press Find Shorts again, or untick Captions to render it without them.',
        noCaptions: true,
      }, { status: 422 })
    }
    // Flag "power words" (numbers, $/%, shouted or high-emphasis terms) so the
    // render service can accent-color them in the burned captions — the visual
    // that makes Hormozi/Opus-style captions pop. Backward-compatible: an older
    // render build ignores the extra `hl` field.
    let cuesWithHl = rawCues.map(c => ({ ...c, hl: isPowerWord(c.text) }))
    const startSec = Number(short.start_sec)
    const endSec = Number(short.end_sec)
    if (withHook) {
      const words = cleanHook(typeof body.hookText === 'string' ? body.hookText : short.hook)
      if (words) renderOpts.hook = words
    }
    // TRIM SILENCES (Seb, 2026-10-10: the box was sent and ignored). The dead
    // air between words is cut, and the caption words move onto the shortened
    // timeline so they still land on the mouth (lib/shorts-snap silenceCuts).
    let trimmedSec = 0
    if (body.trimSilence === true && rawCues.length > 1) {
      const cut = silenceCuts(cuesWithHl, endSec - startSec)
      if (cut.segments.length >= 2) {
        renderOpts.segments = cut.segments
        cuesWithHl = cut.words.map(w => ({ ...w, hl: !!w.hl }))
        trimmedSec = cut.savedSec
      }
    }

    // A LONG CLIP RENDERS IN THE BACKGROUND (Seb, 2026-10-10: a 3:55 whole
    // video, split screen, timed out at five minutes). The service answers at
    // once and posts the outcome to render-callback; the clip reads
    // "rendering" until then, and the page watches for it.
    if (ingestConfigured() && endSec - startSec > BACKGROUND_RENDER_SEC) {
      const job = makeRenderJob({ shortId, userId: user.id, reservationId })
      const origin = (process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).replace(/\/+$/, '')
      if (job && /^https:\/\//i.test(origin)) renderOpts.background = { callbackUrl: `${origin}/api/youtube/shorts/render-callback`, job }
    }
    let pending = false

    let renderedUrl: string | null = null
    let engine = 'ffmpeg-ass'

    // PRIMARY: FFmpeg + libass on the ingest service — trim + reframe to 9:16 +
    // burn Hormozi word-by-word captions in one pass. Cloudinary can't animate
    // text, so this is what makes the captions look pro.
    if (ingestConfigured()) {
      if (hasSource) {
        const r = await renderShort(sourceUrl, startSec, endSec, withCaptions ? cuesWithHl : [], user.id, style, renderOpts)
        if (r?.pending) pending = true
        else if (r?.url) renderedUrl = r.url
      } else {
        // (a) PRIORITIZE the reliable proxy download (the same yt-dlp +
        //     residential-proxy + PO-token path Clip Factory uses via /ingest).
        //     Downloading the whole video once and caching it on the video row is
        //     both the robust option AND the efficient one for Shorts Studio,
        //     where you cut several clips from one video — every other clip then
        //     renders instantly with no YouTube fetch at all. Skipped for very
        //     long videos (>30 min) where a full download would be wasteful; those
        //     use the on-the-fly segment fetch below instead.
        const durationSec = Number(video?.duration_seconds) || 0
        const withinIngestCap = durationSec === 0 || durationSec <= 1800 // ≤30 min
        if (withinIngestCap) {
          const ing = await ingestYouTubeVideo(ytId, user.id)
          if (ing?.url) {
            sourceUrl = ing.url
            hasSource = true
            try {
              await sb.from('youtube_videos').update({
                source_video_url: ing.url,
                source_video_uploaded_at: new Date().toISOString(),
                ...(ing.durationSeconds ? { duration_seconds: ing.durationSeconds } : {}),
              }).eq('id', short.video_id).eq('user_id', user.id)
            } catch { /* the URL still works this render; a failed cache write isn't fatal */ }
            const r = await renderShort(sourceUrl, startSec, endSec, withCaptions ? cuesWithHl : [], user.id, style, renderOpts)
            if (r?.pending) pending = true
            else if (r?.url) renderedUrl = r.url
          }
        }

        // (b) Fallback: on-the-fly segment fetch — for videos too long to fully
        //     download, or if the proxy download itself failed. Cheap but the
        //     less reliable path (YouTube blocks it more often).
        if (!renderedUrl && !pending) {
          const seg = await renderShortSegment(ytId, startSec, endSec, withCaptions ? cuesWithHl : [], user.id, style, renderOpts)
          if (seg?.pending) pending = true
          else if (seg?.url) renderedUrl = seg.url
        }
      }
    }

    // ACCEPTED FOR A BACKGROUND RENDER: the clip says so, the reserved render
    // slot stays reserved (render-callback gives it back on a failure), and the
    // page watches the clip until the service posts the outcome.
    if (pending) {
      const { data: waiting } = await sb.from('youtube_shorts')
        .update({ status: 'rendering', render_error: null, subtitle_style: style, updated_at: new Date().toISOString() })
        .eq('id', shortId).eq('user_id', user.id).select('*').maybeSingle()
      renderSucceeded = true
      if (!reservationId) recordUsage({ userId: user.id, tier, feature: 'shorts_render', model: 'reserved', images: 0 })
      return NextResponse.json({ ok: true, pending: true, short: waiting ? rowToShort(waiting) : null, trimmedSec, hook: !!renderOpts.hook })
    }

    // WHY MVP'S OWN RENDER FAILED, kept before the backup runs: the backup's
    // refusal ("cloud_name is disabled") used to replace it on screen (Seb,
    // 2026-11-14), so the real reason was never seen.
    const primaryWhy = !renderedUrl && ingestConfigured() ? getLastIngestError() : null
    let backupTried = false

    // FALLBACK: Cloudinary (static captions) — only possible with a hosted
    // source URL (no segment support). Skipped on the fetch/segment path, and
    // while Cloudinary is refusing MVP's account (it is switched off).
    if (!renderedUrl && hasSource && cloudinaryConfigured() && !cloudinaryKnownDown()) {
      engine = 'cloudinary'
      backupTried = true
      const clip = ingestConfigured() ? await clipSegment(sourceUrl, startSec, endSec, user.id) : null
      const usingClip = !!clip
      const result = await renderVerticalShort({
        sourceVideoUrl: usingClip ? clip!.url : sourceUrl,
        startSec: usingClip ? 0 : startSec,
        endSec: usingClip ? (clip!.durationSeconds ?? (endSec - startSec)) : endSec,
        captions: withCaptions ? buildCaptionChunks(rawCues.map(c => ({ start: c.startSec, end: c.endSec, text: c.text }))) : [],
        style,
        // Cloudinary cannot cut silences or time a card: the hook stays up as a title.
        hook: renderOpts.hook ?? '',
        sourcePublicId: usingClip ? null : ((video?.cloudinary_source_id as string | null) || null),
      })
      // Purge the intermediate trim regardless of outcome (we don't retain it).
      if (usingClip && clip?.url) {
        const p = storagePathFromPublicUrl(clip.url, 'instagram-videos')
        if (p) { try { await supabase.storage.from('instagram-videos').remove([p]) } catch { /* non-fatal */ } }
      }
      if (!result) {
        const backupWhy = getLastShortError() || 'unknown error'
        try {
          await sb.from('youtube_shorts')
            .update({ status: 'failed', render_error: clipRenderFailureRecord(primaryWhy, backupWhy), updated_at: new Date().toISOString() })
            .eq('id', shortId).eq('user_id', user.id)
        } catch { /* non-fatal */ }
        return NextResponse.json({ error: clipRenderFailureWords(primaryWhy, backupWhy) }, { status: 500 })
      }
      renderedUrl = result.url
      // Cache the one-time Cloudinary source upload (full-source path only).
      if (!usingClip && result.sourcePublicId && result.sourcePublicId !== video?.cloudinary_source_id) {
        try {
          await sb.from('youtube_videos')
            .update({ cloudinary_source_id: result.sourcePublicId })
            .eq('id', short.video_id).eq('user_id', user.id)
        } catch { /* non-fatal */ }
      }
    }

    // Both engines failed → mark failed and surface the REAL reason.
    if (!renderedUrl) {
      const primary = primaryWhy || getLastIngestError() || (ingestConfigured() ? 'the video fetch/render failed' : null)
      const backup = backupTried ? getLastShortError() : null
      try {
        await sb.from('youtube_shorts')
          .update({ status: 'failed', render_error: clipRenderFailureRecord(primary, backup), updated_at: new Date().toISOString() })
          .eq('id', shortId).eq('user_id', user.id)
      } catch { /* non-fatal */ }
      // The only path here was the YouTube segment fetch (no uploaded source), and
      // YouTube frequently blocks server-side downloads. Point the user at the
      // reliable fix (upload the source) instead of a dead-end error. The raw
      // service reason is kept in render_error above for debugging; the user gets
      // one clean, actionable line.
      if (!hasSource) {
        return NextResponse.json({
          error: 'YouTube would not let MVP download this video (it does this sometimes). Upload the video file in the box above once, then every clip from it renders reliably.',
          needsUpload: true, videoId: short.video_id,
        }, { status: 412 })
      }
      return NextResponse.json({ error: clipRenderFailureWords(primary, backup) }, { status: 500 })
    }

    const { data: updated } = await sb.from('youtube_shorts')
      .update({
        status: 'rendered',
        rendered_url: renderedUrl,
        subtitle_style: style,
        render_error: null,
        rendered_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', shortId).eq('user_id', user.id)
      .select('*').maybeSingle()

    // Real render cost — separate feature so it never inflates the cap counter.
    recordUsage({ userId: user.id, tier, feature: 'shorts_render_cost', model: engine, images: 1 })
    // If the atomic claim was unavailable (RPC hiccup), count this render against
    // the cap the old (non-atomic) way so the quota still advances.
    if (!reservationId) recordUsage({ userId: user.id, tier, feature: 'shorts_render', model: 'reserved', images: 0 })
    renderSucceeded = true
    return NextResponse.json({
      ok: true, short: updated ? rowToShort(updated) : null,
      // Said back so the card can tell a trimmed render from an untrimmed one.
      trimmedSec: engine === 'ffmpeg-ass' ? trimmedSec : 0,
      // The backup renderer (Cloudinary) cannot cut silences.
      trimSkipped: !!renderOpts.segments && engine !== 'ffmpeg-ass',
      hook: !!renderOpts.hook,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[shorts/render]', msg)
    return NextResponse.json({ error: msg }, { status: 500 })
  } finally {
    // Refund the reserved cap slot when the render didn't finish (both engines
    // failed, a needs-upload bail-out, or an exception) — a failed render must
    // never burn the user's monthly quota.
    if (reservationId && !renderSucceeded) {
      try { await createAdminClient().from('ai_usage').delete().eq('id', reservationId) } catch { /* best-effort refund */ }
    }
  }
}
