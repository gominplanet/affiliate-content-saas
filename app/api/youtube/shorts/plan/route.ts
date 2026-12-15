/**
 * POST /api/youtube/shorts/plan
 *
 * Shorts Studio — the "brain". Reads the timestamped transcript of a long-form
 * video and returns the best 15–30s moments to cut as vertical Shorts, each with
 * a hook + caption + verbatim subtitles. No video file needed; this runs on the
 * transcript alone, so it works for every user instantly. Rendering the picked
 * clips is a separate, opt-in step (/api/youtube/shorts/render).
 *
 * Body: { videoId (youtube_videos.id) | youtubeVideoId, count?, cues? }
 * Returns: { ok, shorts: ShortRow[] } | { error, noTranscript? }
 *
 * Pro-only (video-processing feature; matches the Instagram burner). AI cost is
 * bounded by the per-account monthly spend ceiling (spendGate), same model the
 * YouTube metadata generator uses for "free enrichment" work.
 */
import { canUsePreview } from '@/lib/labs-preview'
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { normalizeTier, type Tier } from '@/lib/tier'
import { spendGate } from '@/lib/ai-spend'
import { findMomentsLimit, recordFindMoments } from '@/lib/find-moments-limit'
import { createAnthropicClient } from '@/lib/anthropic'
import { fetchTranscriptCues, cuesToText, normalizeCues, parseSrtCues } from '@/lib/shorts-transcript'
import { getChannelOAuthToken } from '@/lib/youtube-channels'
import { createYouTubeOAuthService, fetchYouTubeVideoSnippet } from '@/services/youtube'
import { extractYouTubeVideoId } from '@/lib/youtube-url'
import { extractProductLink } from '@/lib/extract-product-link'
import { ingestConfigured, ingestAudio } from '@/lib/youtube-ingest'
import { storagePathFromPublicUrl } from '@/lib/storage-url'
import { transcribeToCues, transcriptionConfigured } from '@/lib/shorts-transcribe'
import { recordUsage } from '@/lib/ai-usage'
import { planShorts, reelWindow, PlanUnreadableError } from '@/lib/shorts-planner'
import { sliceCuesToWindow } from '@/lib/shorts-captions'
import { creatorVoiceBlock } from '@/lib/creator-voice'
import { rowToShort } from '@/lib/shorts-row'
import type { ShortRow, TranscriptCue } from '@/lib/shorts-types'
import { hasVideoTools } from '@/lib/amazon-plan'
import { videoEditingOpen, videoEditingOffBody } from '@/lib/video-editing'

// Transcription of a longer uploaded video can take a while — give it room.
export const maxDuration = 300

/** Validate + coerce the cached `transcript_cues` jsonb into TranscriptCue[].
 *  Returns [] for anything malformed so a bad cache falls through to a fresh
 *  transcription instead of feeding the planner garbage. */
function normalizeCachedCues(raw: unknown): TranscriptCue[] {
  if (!Array.isArray(raw)) return []
  const out: TranscriptCue[] = []
  for (const c of raw) {
    if (!c || typeof c !== 'object') continue
    const r = c as Record<string, unknown>
    const start = Number(r.start)
    const end = Number(r.end)
    const text = typeof r.text === 'string' ? r.text : ''
    if (Number.isFinite(start) && Number.isFinite(end) && end >= start && text.trim()) {
      out.push({ start, end, text })
    }
  }
  return out
}

export async function POST(request: Request) {
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { data: intRow } = await supabase
      .from('integrations')
      .select('tier')
      .eq('user_id', user.id)
      .single()
    const tier = normalizeTier(intRow?.tier) as Tier
    // Making clips is video editing, switched off for members (lib/video-editing).
    if (!videoEditingOpen(tier)) return NextResponse.json(videoEditingOffBody(), { status: 403 })
    if (!hasVideoTools(tier)) {
      return NextResponse.json({
        error: 'Clip Factory is part of the Pro plan. Upgrade to turn your long videos into ready-to-post clips.',
        limitReached: true, cap: 'shorts_studio', currentTier: tier,
        upgrade: { tier: 'pro', label: 'Pro', limit: null },
      }, { status: 403 })
    }

    // AI-spend circuit breaker (bounds the planner's LLM cost).
    const spendBlocked = await spendGate(user.id, tier)
    if (spendBlocked) return spendBlocked

    const body = await request.json().catch(() => ({})) as {
      videoId?: string
      youtubeVideoId?: string
      /** A pasted YouTube link (bold-style). We extract the id, and — gated by
       *  ownershipConfirmed — create the video row if it isn't synced yet. */
      youtubeUrl?: string
      ownershipConfirmed?: boolean
      count?: number
      /** Optional client-supplied timestamped cues (e.g. SCOUT fetched them from
       *  the browser IP when the server scraper is blocked). Trusted as-is. */
      cues?: Array<{ text?: string; offset?: number; duration?: number }>
      /** The whole video as one clip, no moments picked (Labs whole_video). */
      whole?: boolean
    }
    // Ten searches for moments a day (lib/find-moments-limit). Posting the
    // whole video is not a search and is not counted.
    if ((body as { whole?: boolean }).whole !== true) {
      const daily = await findMomentsLimit(user.id, tier)
      if (daily) return daily
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabase as any
    const videoId = (body.videoId || '').trim()
    let ytId = (body.youtubeVideoId || '').trim()
    const youtubeUrl = (body.youtubeUrl || '').trim()
    // The pasted video's own description (product + affiliate context), captured
    // on create and fed to the planner for sharper captions/titles.
    let sourceDescription = ''
    if (youtubeUrl && !ytId && !videoId) {
      const extracted = extractYouTubeVideoId(youtubeUrl)
      if (!extracted) return NextResponse.json({ error: "That doesn't look like a YouTube link — paste a full video URL." }, { status: 400 })
      ytId = extracted
    }
    if (!videoId && !ytId) {
      return NextResponse.json({ error: 'A video is required.' }, { status: 400 })
    }

    // Resolve the source video row (must belong to the caller).
    const q = sb.from('youtube_videos')
      .select('id,youtube_video_id,title,transcript,transcript_cues,channel_id,source_video_url,duration_seconds')
      .eq('user_id', user.id)
    let { data: video } = await (videoId
      ? q.eq('id', videoId)
      : q.eq('youtube_video_id', ytId)).maybeSingle()

    // Pasted a link for a video that isn't synced yet → create the row, but only
    // after the creator confirms ownership (the copyright safeguard).
    if (!video && ytId) {
      if (body.ownershipConfirmed !== true) {
        return NextResponse.json({
          error: 'Confirm you own this video (or have the rights to use it) before we generate clips.',
          ownershipRequired: true,
        }, { status: 403 })
      }
      const apiKey = process.env.YOUTUBE_API_KEY
      // A USED-UP ALLOWANCE IS NOT A BAD LINK: it throws, and says so.
      let snip: Awaited<ReturnType<typeof fetchYouTubeVideoSnippet>> = null
      try { snip = apiKey ? await fetchYouTubeVideoSnippet(apiKey, ytId) : null } catch {
        return NextResponse.json({ error: 'YouTube’s daily allowance is used up, so MVP could not look this video up. Nothing was added. Try again after midnight Pacific.', quotaExceeded: true }, { status: 503 })
      }
      if (!snip) return NextResponse.json({ error: "We couldn't find that YouTube video — double-check the link." }, { status: 404 })
      // Cap source length at 10 minutes BEFORE creating a row — transcription
      // cost scales with duration and shorts only use a 15–30s window, so longer
      // videos are wasted spend.
      if ((snip.durationSeconds || 0) > 600) {
        return NextResponse.json({ error: 'Clip Factory works on videos up to 10 minutes long. Pick a shorter video, or trim this one first.' }, { status: 400 })
      }
      // The creator's own description names the product + their affiliate link.
      // Pull the link (prefills the product field) and keep the description to
      // give the planner real product context for better hooks/captions/title.
      sourceDescription = snip.description || ''
      const productLink = extractProductLink(sourceDescription)
      const { data: created, error: createErr } = await sb.from('youtube_videos').insert({
        user_id: user.id,
        youtube_video_id: snip.youtubeVideoId,
        title: snip.title,
        channel_id: snip.channelId || 'unknown',
        channel_title: snip.channelTitle || '',
        published_at: snip.publishedAt,
        thumbnail_url: snip.thumbnailUrl || null,
        duration_seconds: snip.durationSeconds || null,
        ...(productLink ? { product_url: productLink } : {}),
      }).select('id,youtube_video_id,title,transcript,transcript_cues,channel_id,source_video_url,duration_seconds').maybeSingle()
      if (createErr || !created) return NextResponse.json({ error: createErr?.message || 'Could not add that video.' }, { status: 500 })
      video = created
    }
    if (!video) return NextResponse.json({ error: 'Video not found.' }, { status: 404 })

    // Source-length cap: Clip Factory only ever cuts a 15–30s window, but
    // transcription cost scales with the whole video's duration. Reject anything
    // over 10 minutes BEFORE we pull audio or pay Whisper. (0/null = unknown
    // duration → allowed; the creator's own synced videos carry a real value.)
    const MAX_SOURCE_SECONDS = 600
    if ((Number(video.duration_seconds) || 0) > MAX_SOURCE_SECONDS) {
      return NextResponse.json({ error: 'Clip Factory works on videos up to 10 minutes long. Pick a shorter video, or trim this one first.' }, { status: 400 })
    }

    const youtubeVideoId = (video.youtube_video_id as string | null) || ytId || null
    const videoTitle = (video.title as string) || 'Untitled'

    // Brand voice for the hooks/captions.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: brand } = await (supabase as any)
      .from('brand_profiles')
      .select('niches,tone,learn_profile,voice_fingerprint,channel_voice_fingerprints')
      .eq('user_id', user.id)
      .maybeSingle()
    const niches = ((brand?.niches as string[]) || []).join(', ') || 'general'
    const tone = ((brand?.tone as string[]) || []).join(', ') || 'conversational, energetic'
    const voiceBlock = creatorVoiceBlock(brand as never, (video.channel_id as string | null) ?? null)

    // Timestamped transcript — timings are REQUIRED here (no timings, no clip
    // windows). Layered, most-reliable first:
    //   1. Client-supplied cues (browser IP — e.g. SCOUT).
    //   2. Official YouTube Data API captions via the creator's OAuth token.
    //      This is the KEY source: it keeps timings AND isn't IP-blocked like
    //      the scraper, so it works from Vercel for the creator's own videos.
    //   3. youtube-transcript scraper — last resort (often IP-blocked on cloud).
    let cues: TranscriptCue[] = []
    const sourceUrl = (video.source_video_url as string | null) || ''
    // Whether these cues came from a paid/metered path (Whisper on the audio we
    // pulled through the proxy). Only those are worth caching — the cheap
    // sources (client scrape / API SRT / scraper) cost nothing to re-fetch.
    let cuesFromWhisper = false

    // 0. CACHE FIRST. Word-level cues are the single most expensive artifact in
    //    the pipeline (proxy bandwidth to pull audio + fal.ai Whisper), and
    //    "Find Shorts" is commonly re-run (regenerate, different count). Once
    //    we've transcribed a video we keep the structured cues and reuse them,
    //    so a re-run never re-downloads audio or re-pays Whisper.
    const cachedCues = normalizeCachedCues(video.transcript_cues)
    if (cachedCues.length > 0) {
      cues = cachedCues
    }

    // 1. PREFER Whisper word-level when we have the source file. Word-accurate
    //    timings are what make captions land on the beat (the YouTube caption
    //    SRT is only phrase-level, so its lines drift). Falls through to the
    //    caption sources below if transcription isn't available or fails.
    if (cues.length === 0 && /^https:\/\//i.test(sourceUrl) && transcriptionConfigured()) {
      // Fail closed: never Whisper an uploaded source whose length we can't
      // verify against the 10-minute cap. (Synced videos carry a real duration;
      // uploads record it client-side. Unknown here = don't pay for it.)
      if ((Number(video.duration_seconds) || 0) <= 0) {
        return NextResponse.json({ error: "We couldn't read this video's length. Re-upload it so we can confirm it's under 10 minutes." }, { status: 400 })
      }
      cues = await transcribeToCues(sourceUrl)
      if (cues.length > 0) {
        cuesFromWhisper = true
        recordUsage({ userId: user.id, tier, feature: 'shorts_transcribe', model: 'fal-whisper', images: 1 })
      }
    }
    // 1a. Client-supplied cues (browser IP — SCOUT reads the caption track from
    //     the watch page in the creator's own logged-in YouTube session). Placed
    //     BEFORE the audio-ingest path on purpose: YouTube throttles our
    //     datacenter IP, so ingest+Whisper is slow and often blocked (that's the
    //     "Finding moments…" hang). The browser cues are free and reliable, so
    //     when SCOUT hands them over we use them and skip the metered fetch.
    if (cues.length === 0 && Array.isArray(body.cues) && body.cues.length > 0) {
      cues = normalizeCues(body.cues)
    }
    // 1b. No uploaded source, and no browser cues — pull AUDIO ONLY (tiny) and
    //     Whisper it. This avoids downloading the whole video through the
    //     metered residential proxy just to read what was said. The audio is
    //     deleted right after transcription.
    if (cues.length === 0 && youtubeVideoId && ingestConfigured() && transcriptionConfigured()) {
      const audioUrl = await ingestAudio(youtubeVideoId, user.id)
      if (audioUrl) {
        // The audio pull goes through the metered proxy, like the ingest route,
        // which records it. This one did not, so it never reached the ceiling.
        recordUsage({ userId: user.id, tier, feature: 'shorts_ingest', model: 'youtube-ingest', images: 1 })
        cues = await transcribeToCues(audioUrl)
        if (cues.length > 0) {
          cuesFromWhisper = true
          recordUsage({ userId: user.id, tier, feature: 'shorts_transcribe', model: 'fal-whisper', images: 1 })
        }
        const p = storagePathFromPublicUrl(audioUrl, 'instagram-videos')
        if (p) { try { await sb.storage.from('instagram-videos').remove([p]) } catch { /* non-fatal */ } }
      }
    }
    // 3. youtube-transcript scraper: free (often IP-blocked on cloud).
    if (cues.length === 0 && youtubeVideoId) {
      cues = await fetchTranscriptCues(youtubeVideoId)
    }
    // 4. Official YouTube Data API captions via the creator's OAuth token,
    //    LAST: a caption list and download cost 250 of the one daily YouTube
    //    quota every MVP account shares.
    if (cues.length === 0 && youtubeVideoId) {
      try {
        const token = await getChannelOAuthToken(supabase, user.id, (video.channel_id as string | null) ?? null)
        if (token) {
          const srt = await createYouTubeOAuthService(token).getCaptionSrt(youtubeVideoId)
          if (srt) cues = parseSrtCues(srt)
        }
      } catch { /* no transcript from YouTube */ }
    }
    if (cues.length === 0) {
      const canUpload = !/^https:\/\//i.test(sourceUrl)
      return NextResponse.json({
        error: canUpload
          ? "YouTube would not give MVP this video's captions. Bring the video in with Get it from YouTube Studio, or drop the file in the box, and MVP transcribes it itself."
          : "We couldn't transcribe this video. Make sure it has clear speech and try again in a moment.",
        noTranscript: true,
        needsUpload: canUpload,
      }, { status: 422 })
    }

    // Cache the plain transcript back if the row didn't have one (helps the
    // blog/metadata paths reuse it — same best-effort write they do). Also cache
    // the WORD-LEVEL cues whenever we just paid Whisper for them, so the next
    // "Find Shorts" run short-circuits at step 0 above (no audio re-download, no
    // Whisper re-charge). We only persist Whisper cues — the cheap sources cost
    // nothing to re-fetch and caching a phrase-level set would lock out a future
    // word-level upgrade.
    const cacheWrite: Record<string, unknown> = {}
    if (!(video.transcript as string | null)?.trim()) {
      cacheWrite.transcript = cuesToText(cues)
      cacheWrite.transcript_fetched_at = new Date().toISOString()
    }
    if (cuesFromWhisper && cachedCues.length === 0) {
      cacheWrite.transcript_cues = cues
      cacheWrite.transcript_cues_fetched_at = new Date().toISOString()
    }
    if (Object.keys(cacheWrite).length > 0) {
      try {
        await sb.from('youtube_videos')
          .update(cacheWrite)
          .eq('id', video.id).eq('user_id', user.id)
      } catch { /* best-effort */ }
    }

    // Windows the creator already turned into Shorts (rendered/posted). Passed to
    // the planner so a re-plan / "Find more" never re-proposes a moment that's
    // already finished work.
    let excludeRanges: Array<{ startSec: number; endSec: number }> = []
    try {
      const { data: doneRows } = await sb.from('youtube_shorts')
        .select('start_sec,end_sec')
        .eq('user_id', user.id).eq('video_id', video.id).neq('status', 'suggested')
      excludeRanges = ((doneRows ?? []) as Array<{ start_sec: number; end_sec: number }>)
        .map(r => ({ startSec: Number(r.start_sec), endSec: Number(r.end_sec) }))
        .filter(r => Number.isFinite(r.startSec) && Number.isFinite(r.endSec) && r.endSec > r.startSec)
    } catch { /* best-effort — no exclusions on read error */ }

    // ── THE WHOLE VIDEO, AS ONE CLIP (Labs) ─────────────────────────────────
    // For a creator who wants to post the full video rather than moments from
    // it. No AI picks anything: one clip from the first second to the last,
    // captioned from the same transcript, rendered and published like any other.
    if (body.whole === true) {
      if (!canUsePreview('whole_video', tier)) return NextResponse.json({ error: 'Posting the whole video is in Labs.' }, { status: 403 })
      const lastCue = cues.reduce((m, c) => Math.max(m, Number(c.end) || 0), 0)
      const total = Math.round(((Number(video.duration_seconds) || 0) || lastCue) * 10) / 10
      if (!(total >= 3)) return NextResponse.json({ error: 'MVP could not tell how long this video is, so it could not make it one clip. Upload the video file once, then try again.' }, { status: 422 })
      // THE WORDS GO WITH IT. Until 2026-10-06 this clip was saved with no
      // subtitles, so a whole video rendered with Captions ticked came out
      // with no captions at all. Same verbatim, clip-relative words a moment
      // clip carries.
      const subtitles = sliceCuesToWindow(cues, 0, total)
        .map(c => ({ startSec: c.start, endSec: c.end, text: c.text }))
      // Pressed again: the whole-video clip already there is the answer, not a
      // second copy of it. One saved before the words were kept gets them now.
      const { data: had } = await sb.from('youtube_shorts').select('*')
        .eq('user_id', user.id).eq('video_id', video.id).eq('start_sec', 0).eq('reason', 'The whole video, as you asked.')
        .order('created_at', { ascending: false }).limit(1)
      if (had && had.length) {
        const row = had[0] as { id: string; subtitles?: unknown }
        if ((!Array.isArray(row.subtitles) || row.subtitles.length === 0) && subtitles.length > 0) {
          const { data: healed } = await sb.from('youtube_shorts').update({ subtitles, updated_at: new Date().toISOString() })
            .eq('id', row.id).eq('user_id', user.id).select('*')
          if (healed && healed.length) had.splice(0, 1, healed[0])
        }
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return NextResponse.json({ ok: true, shorts: (had as any[]).map(rowToShort), whole: true, video: { id: video.id as string, youtubeVideoId, title: videoTitle } })
      }
      const { data: one, error: oneErr } = await sb.from('youtube_shorts').insert({
        user_id: user.id, video_id: video.id, youtube_video_id: youtubeVideoId,
        start_sec: 0, end_sec: total,
        hook: '', caption: videoTitle, reason: 'The whole video, as you asked.', score: 0,
        hashtags: [], subtitles, status: 'suggested',
      }).select('*')
      if (oneErr) return NextResponse.json({ error: oneErr.message }, { status: 500 })
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return NextResponse.json({ ok: true, shorts: (one as any[]).map(rowToShort), whole: true, video: { id: video.id as string, youtubeVideoId, title: videoTitle } })
    }

    const anthropic = createAnthropicClient()
    // Meta Hub asks for Reels: longer, complete segments sized to the source
    // (lib/shorts-planner reelWindow), capped at Facebook's 90s Page Reel limit.
    const reel = (body as { format?: string }).format === 'reel'
    const sourceSec = Number(video.duration_seconds) || (cues.length ? cues[cues.length - 1].end : 0)
    const lengths = reel ? reelWindow(sourceSec) : {}
    const clips = await planShorts(anthropic, {
      cues, videoTitle, niches, tone, voiceBlock,
      ...lengths,
      format: reel ? 'reel' : 'short',
      count: Math.min(10, Math.max(1, Number(body.count) || 5)),
      sourceDescription,
      excludeRanges,
      telemetry: { userId: user.id, tier },
    })
    // A search that found moments counts toward today's ten.
    if (clips.length > 0) recordFindMoments(user.id, tier)
    if (clips.length === 0) {
      return NextResponse.json({ error: 'No strong Short-worthy moments were found in this video.', noClips: true }, { status: 422 })
    }

    // Regenerating replaces the previous SUGGESTED set for this video, but never
    // touches clips the creator already RENDERED (those are finished work).
    try {
      await sb.from('youtube_shorts')
        .delete()
        .eq('user_id', user.id).eq('video_id', video.id).eq('status', 'suggested')
    } catch { /* non-fatal */ }

    const rows = clips.map(c => ({
      user_id: user.id,
      video_id: video.id,
      youtube_video_id: youtubeVideoId,
      start_sec: c.startSec,
      end_sec: c.endSec,
      hook: c.hook,
      caption: c.caption,
      reason: c.reason,
      score: c.score,
      hashtags: c.hashtags,
      subtitles: c.subtitles,
      status: 'suggested',
    }))
    const { data: inserted, error: insErr } = await sb.from('youtube_shorts').insert(rows).select('*')
    if (insErr) return NextResponse.json({ error: insErr.message }, { status: 500 })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const shorts: ShortRow[] = (inserted as any[]).map(rowToShort)
    // Return the resolved video so a link-based caller can open the studio for it.
    return NextResponse.json({
      ok: true,
      shorts,
      video: { id: video.id as string, youtubeVideoId, title: videoTitle },
    })
  } catch (err) {
    if (err instanceof PlanUnreadableError) return NextResponse.json({ error: err.message, unreadable: true }, { status: 502 })
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[shorts/plan]', msg)
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
