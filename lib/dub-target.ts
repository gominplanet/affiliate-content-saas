// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Dub ONE market's copy of one video. The whole lane, in one place.
//
// WHY IT IS A LIBRARY AND NOT JUST A ROUTE. This lived entirely inside
// /api/global-sync/dub, which needs a signed-in creator, and the only caller
// was the browser. So the background catalogue drain, which has no session,
// could not dub at all: it created the sync job, the recovery cron translated
// the title and description, and the delivery queue then served the market the
// MASTER ENGLISH AUDIO under a French title while the grid said ready. That is
// the failure the Launchpad guard was written to catch, arriving through the
// one door that guard does not watch.
//
// The fix is one path used by both, not a second implementation for the cron.
// A second implementation is where a rule quietly stops applying in one of
// them, and nothing on any screen would show it.
//
// WE DUB IT OURSELVES. ALWAYS.
//
// There used to be a shortcut in front of this: ask whether YouTube already
// carries that language and pull its track if so, on the grounds that it was
// already translated, already in sync and free. Measured, that was wrong on
// every count that matters.
//
// Pulling a track is a FULL VIDEO DOWNLOAD, PER MARKET. The ingest call fetches
// the whole video at up to 1080p through the residential proxy and re-uploads
// it, with a 280 second timeout inside a 300 second function, and the result is
// stored on that one market's target. Five European storefronts meant five full
// downloads of the same video, each one able to run the function out of time,
// each one going through the bot wall that is the flakiest thing we depend on.
//
// Our own lane downloads the master ONCE, caches it on the video, and after
// that every market is a translation, a TTS call and a mux, on a file we
// already host. Seconds, and nothing touches YouTube.
//
// It is also better copy. The script is translated by Claude against the
// creator's brand profile; YouTube's auto-dub is a generic voice over a literal
// translation. And one lane means one voice across every storefront, rather
// than YouTube's in France and ours in Italy because of which languages
// YouTube happened to have auto-dubbed.
//
// The one thing this gives up is a creator who uploaded their OWN recorded
// track in that language. Nothing in the listing distinguishes that from
// YouTube's auto-dub.
//
// So: transcribe if needed, translate the script, synthesize, mux, always in
// the standard voice.
//
// NO VOICE CREDITS (Seb, 2026-12-20: "We should not have voice credit at
// all"). The cloned "sounds like you" lane spent one credit per market from a
// monthly grant. It went with video editing, and with it the grant, the
// balance and every word about credits. Every dub uses the standard voice.

import { DUBS_ENABLED, UPLOAD_ONLY_REASON } from '@/lib/markets'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordUsage } from '@/lib/ai-usage'
import { marketByDomain, translateScript } from '@/lib/global-sync'
import { synthesizeSpeech } from '@/lib/tts'
import { ingestYouTubeVideo, renderDub } from '@/lib/youtube-ingest'
import { transcribeToCues, transcriptionConfigured } from '@/lib/shorts-transcribe'
import { cuesToText } from '@/lib/shorts-transcript'

export interface DubTargetOpts {
  /** A Supabase client. Every query below is scoped by user_id explicitly, so
   *  the caller may pass the user's own client or the service-role one. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sb: any
  userId: string
  tier: string
  jobId: string
  domain: string
}

export type DubTargetResult =
  | {
      ok: true
      videoUrl: string | null
      audioUrl?: string
      /** Always the standard voice: there are no voice credits. */
      voice: 'standard'
      /** 'voiceover_only' when there was no source video to mux onto, so the
       *  market gets the audio track and nothing else. Named so a screen can
       *  say what actually shipped rather than reporting a full dub. */
      note?: string
    }
  | { ok: false; error: string; status: number; noTranscript?: boolean }

export async function dubTarget(opts: DubTargetOpts): Promise<DubTargetResult> {
  const { sb, userId, tier, jobId, domain } = opts

  // Dubs are off (lib/markets DUBS_ENABLED): refused before anything is
  // written, so no listing is left sitting in 'dubbing'.
  if (!DUBS_ENABLED) return { ok: false, error: UPLOAD_ONLY_REASON, status: 410 }

  const market = marketByDomain(domain)
  if (!jobId || !market) return { ok: false, error: 'jobId and a valid market are required.', status: 400 }
  if (!market.needsTranslation) {
    return { ok: false, error: 'This market speaks English, so no dub is needed.', status: 400 }
  }

  const { data: job } = await sb.from('global_sync_jobs').select('id,video_id').eq('id', jobId).eq('user_id', userId).maybeSingle()
  if (!job) return { ok: false, error: 'Sync job not found.', status: 404 }
  const { data: target } = await sb.from('global_sync_targets').select('id,state').eq('job_id', jobId).eq('domain', domain).eq('user_id', userId).maybeSingle()
  if (!target) return { ok: false, error: 'Market not found on this job.', status: 404 }

  const { data: video } = await sb
    .from('youtube_videos')
    .select('id,youtube_video_id,transcript,duration_seconds,source_video_url')
    .eq('id', job.video_id).eq('user_id', userId).maybeSingle()
  if (!video) return { ok: false, error: 'Master video not found.', status: 404 }

  let transcript = (video.transcript as string | null) || ''
  // Lazy transcription for a file-first master: if we don't have a transcript
  // yet but we do have the hosted source, transcribe it now and cache it.
  if (!transcript.trim()) {
    const src = (video.source_video_url as string | null) || ''
    if (transcriptionConfigured() && /^https:\/\//i.test(src)) {
      try {
        const t = cuesToText(await transcribeToCues(src)).slice(0, 20000)
        if (t.trim()) { transcript = t; await sb.from('youtube_videos').update({ transcript: t }).eq('id', video.id) }
      } catch { /* fall through to the no-transcript result */ }
    }
  }
  if (!transcript.trim()) {
    await sb.from('global_sync_targets').update({ detail: 'No transcript to dub yet.', updated_at: new Date().toISOString() }).eq('id', target.id)
    return { ok: false, error: 'This video has no transcript yet, so there is nothing to dub.', status: 422, noTranscript: true }
  }

  await sb.from('global_sync_targets').update({ state: 'dubbing', detail: null, updated_at: new Date().toISOString() }).eq('id', target.id)

  try {
    const { data: brand } = await sb.from('brand_profiles').select('learn_profile,voice_fingerprint,channel_voice_fingerprints').eq('user_id', userId).maybeSingle()

    // 1) Translate the transcript into a spoken script.
    const script = await translateScript(transcript, market, brand, { userId, tier })
    if (!script) throw new Error('Could not build the dub script.')

    // 2) Synthesize in the standard voice. The engine detects the language
    // from the translated script.
    const speech = await synthesizeSpeech(script)
    if (!speech) throw new Error('Voiceover engine is not available.')
    const mp3 = speech.buffer
    // Priced by the real synthesized character count, so it counts toward the
    // account spend ceiling.
    recordUsage({
      userId, tier,
      feature: 'global_sync_dub_std',
      model: speech.engine === 'elevenlabs' ? 'elevenlabs-multilingual-v2' : 'openai-tts-1',
      output: script.length,
    })
    const voice = 'standard' as const

    // 4) Host the audio so the render service can fetch it.
    const admin = createAdminClient()
    const audioKey = `${userId}/dub-${jobId}-${market.code}-${Date.now()}.mp3`
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error: upErr } = await (admin.storage as any).from('instagram-videos').upload(audioKey, mp3, { contentType: 'audio/mpeg', upsert: false })
    if (upErr) throw new Error(upErr.message || 'Could not store the voiceover.')
    const { data: audioUrlData } = admin.storage.from('instagram-videos').getPublicUrl(audioKey)
    const audioUrl = audioUrlData.publicUrl

    // 5) Make sure we have a hosted source MP4 to dub onto (auto-pull once).
    let sourceUrl = (video.source_video_url as string | null) || ''
    let durationSec = Number(video.duration_seconds) || 0
    if (!/^https:\/\//i.test(sourceUrl)) {
      const ytId = (video.youtube_video_id as string | null) || ''
      const ing = ytId ? await ingestYouTubeVideo(ytId, userId) : null
      if (ing?.url) {
        sourceUrl = ing.url
        if (ing.durationSeconds) durationSec = ing.durationSeconds
        await sb.from('youtube_videos').update({ source_video_url: sourceUrl }).eq('id', video.id)
      }
    }
    if (!/^https:\/\//i.test(sourceUrl)) {
      // No source video available — still deliver the voiceover track itself.
      await sb.from('global_sync_targets').update({ video_url: audioUrl, state: 'localized', detail: 'Voiceover ready. Add the source video in Clip Factory to mux the dub.', updated_at: new Date().toISOString() }).eq('id', target.id)
      return { ok: true, audioUrl, videoUrl: null, note: 'voiceover_only', voice }
    }

    // 6) Mux the dub onto the video.
    const dubbed = await renderDub(sourceUrl, audioUrl, userId, durationSec || undefined)
    if (!dubbed) throw new Error('The dub render did not finish.')

    await sb.from('global_sync_targets').update({ video_url: dubbed, state: 'localized', detail: 'Dubbed', updated_at: new Date().toISOString() }).eq('id', target.id)
    return { ok: true, videoUrl: dubbed, voice }
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Dub failed.'
    await sb.from('global_sync_targets').update({ state: 'failed', detail: msg.slice(0, 200), updated_at: new Date().toISOString() }).eq('id', target.id)
    return { ok: false, error: msg, status: 502 }
  }
}
