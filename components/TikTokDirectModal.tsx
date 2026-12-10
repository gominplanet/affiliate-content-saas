'use client'

/**
 * TikTokDirectModal — modal version of the /tiktok-publish/video/[videoId]
 * page. Opens from the TikTok pill on a Vertical Videos row, contains the
 * same audit-mandated UI controls (live privacy dropdown, comment/duet/
 * stitch toggles, commercial-content disclosure, Music Usage Confirmation),
 * and posts via the same backend routes.
 *
 * TikTok's app review checklist requires every one of those controls — we
 * keep them in the modal exactly as they appear on the page route. Postiz
 * (an open-source scheduler) got their TikTok app rejected for using a
 * generic post composer with most of these controls missing.
 */
import TagCounts from '@/components/social/TagCounts'
import { useEffect, useRef, useState, useCallback } from 'react'
import {
  Loader2, AlertCircle, CheckCircle, Send, ExternalLink, X,
  MessageSquare, Users, Scissors, Music, Lock, RefreshCw, Package, Clock, Youtube,
} from 'lucide-react'
import { ShortVideoUpload } from '@/components/ShortVideoUpload'
import { useModalA11y } from '@/components/ui/useModalA11y'
import { youtubeUploadEnabled } from '@/lib/feature-flags'
import { canUseIgDm } from '@/lib/ig-dm-access'
import { withDmCta } from '@/lib/dm-caption-cta'
import { sendsOffTikTok } from '@/lib/tiktok-caption'
import ReelAutoDm, { type ReelAutoDmState } from '@/components/instagram/ReelAutoDm'
import { tzAbbrev } from '@/lib/format-schedule'

type PrivacyLevel = 'PUBLIC_TO_EVERYONE' | 'MUTUAL_FOLLOW_FRIENDS' | 'SELF_ONLY' | 'FOLLOWER_OF_CREATOR'

interface CreatorInfo {
  username: string
  displayName: string
  avatarUrl: string
  privacyLevelOptions: PrivacyLevel[]
  maxVideoDurationSec: number
  commentDisabled: boolean
  duetDisabled: boolean
  stitchDisabled: boolean
}

interface VideoMeta {
  title: string
  videoUrl: string | null
  /** 11-char YouTube video id — used to deep-link into YouTube Studio
   *  where the creator can hit Download to grab the original MP4. */
  youtubeVideoId?: string | null
  defaultCaption: string
  hashtags: string[]
  hook: string
  productResolved?: { title: string; asin: string | null } | null
}

const PRIVACY_LABELS: Record<PrivacyLevel, string> = {
  PUBLIC_TO_EVERYONE: 'Public: anyone can see',
  MUTUAL_FOLLOW_FRIENDS: 'Friends: mutual follows only',
  FOLLOWER_OF_CREATOR: 'Followers only',
  SELF_ONLY: 'Only me (private)',
}

export function TikTokDirectModal({
  videoId,
  burnedVideoUrl,
  initialCaption,
  tier,
  sourceYoutubeVideoId,
  product,
  productTitle,
  onClose,
  onPosted,
  prepareYouTube,
  onYouTubePosted,
  dmVideoId,
}: {
  videoId?: string
  /** Shop Burner mode: a burned Cloudinary video URL to post directly (no
   *  youtube_videos row). When set, the modal posts via /api/tiktok/publish-burned
   *  and skips the videoId-only bits (product input, upload zone, YT links). */
  burnedVideoUrl?: string
  initialCaption?: string
  /** Clip Factory product link + name (from the Enhance step). When the creator's
   *  Link in Bio has auto-import on, the burned-clip publish adds it as a shop
   *  tile. Burned mode only. */
  product?: string
  productTitle?: string
  /** Viewer tier — drives the admin-only gate on the YouTube cross-post option. */
  tier?: string | null
  /** 11-char id of the YouTube video this clip came from. Used as the Pinterest
   *  pin's destination so it links to the actual video, not the blog homepage.
   *  (The non-burned path resolves this from video-meta instead.) */
  sourceYoutubeVideoId?: string | null
  onClose: () => void
  /** Fires once TikTok is live AND every "also post to" has finished, so a
   *  parent that closes this window never hides how Pinterest, Instagram or
   *  YouTube went. `crossFailed` is true when one of them failed: the window
   *  should stay open so the red line is read. */
  onPosted?: (o?: { crossFailed: boolean }) => void
  /** The YouTube Short's own title and description, with the product link
   *  (Clip Factory). Without it the Short gets the TikTok caption, which has
   *  no link because TikTok shows none. An `error` stops the Short. */
  prepareYouTube?: () => Promise<{ title: string; description: string; tags?: string[]; note?: string } | { error: string }>
  onYouTubePosted?: (videoId: string | null) => void
  /** The source video (youtube_videos.id) of a burned clip, so the Instagram
   *  Reel's Auto-DM can offer its blog post and product links. */
  dmVideoId?: string
}) {
  const isBurned = !!burnedVideoUrl
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [info, setInfo] = useState<CreatorInfo | null>(null)
  const [meta, setMeta] = useState<VideoMeta | null>(null)
  const [reconnectRequired, setReconnectRequired] = useState(false)

  // Optional product context — when the user pastes an ASIN / URL we
  // re-fetch the caption with the product info baked in. Empty = "title-
  // only" caption mode (the default state when the modal opens).
  const [productInput, setProductInput] = useState('')
  const [regenerating, setRegenerating] = useState(false)
  const [productResolved, setProductResolved] = useState<{ title: string; asin: string | null } | null>(null)
  const [bioNote, setBioNote] = useState<{ ok: boolean; text: string } | null>(null)

  const [caption, setCaption] = useState('')
  const [privacy, setPrivacy] = useState<PrivacyLevel | ''>('')
  // TikTok Content Sharing Guidelines: interaction abilities must be OFF by
  // default — the creator opts in. (Greyed out + forced off when the account
  // disables them, handled in the Toggle render below.)
  const [allowComment, setAllowComment] = useState(false)
  const [allowDuet, setAllowDuet] = useState(false)
  const [allowStitch, setAllowStitch] = useState(false)
  const [isCommercial, setIsCommercial] = useState(false)
  const [brandedContent, setBrandedContent] = useState(false)
  const [brandedPartnership, setBrandedPartnership] = useState(false)

  const [posting, setPosting] = useState(false)
  const [postError, setPostError] = useState<string | null>(null)
  const [publishId, setPublishId] = useState<string | null>(null)
  const [publishStatus, setPublishStatus] = useState<'idle' | 'processing' | 'published' | 'failed' | 'inbox'>('idle')
  const [shareUrl, setShareUrl] = useState<string | null>(null)
  const [publishError, setPublishError] = useState<string | null>(null)
  // Diagnostic: what TikTok says the status is right now (PROCESSING_DOWNLOAD,
  // PROCESSING_UPLOAD, etc.). Surfaced under the processing banner so a
  // stuck post tells us WHY it's stuck instead of looping forever.
  const [rawStatus, setRawStatus] = useState<string | null>(null)
  // One-click cross-post: also publish the same video to Instagram as a Reel.
  const [alsoIg, setAlsoIg] = useState(false)
  const [igResult, setIgResult] = useState<'idle' | 'posting' | 'done' | 'failed'>('idle')
  const [igErr, setIgErr] = useState<string | null>(null)
  // …with its own Auto-DM (Seb, 2026-10-23): the cross-posted Reel used to go
  // out with none. The caption change ("Comment LINK and I'll DM you the
  // link.") is made on the Instagram copy only: TikTok sends no DM.
  const igDmAvailable = canUseIgDm(tier)
  const [igDm, setIgDm] = useState<ReelAutoDmState>({ on: false, keyword: 'LINK', payload: null })
  const [igDmResult, setIgDmResult] = useState<{ ok: true; keyword: string; link: string } | { ok: false; error: string } | null>(null)
  // …and a Pinterest video pin (needs a cover — only offered when we have the
  // Short's YouTube thumbnail to use). Links to the creator's blog (route default).
  const [alsoPin, setAlsoPin] = useState(false)
  const [pinResult, setPinResult] = useState<'idle' | 'posting' | 'done' | 'failed'>('idle')
  const [pinErr, setPinErr] = useState<string | null>(null)
  const [pinWait, setPinWait] = useState(0)
  const [pinBoard, setPinBoard] = useState<string | null>(null)
  // TikTok is live (published, or sent to the app inbox). onPosted waits for
  // the other platforms too; see its note.
  const [ttLive, setTtLive] = useState(false)
  const postedSent = useRef(false)
  // …and a YouTube Short (publishes the same vertical render TO the creator's
  // own channel). Gated behind the youtube.upload scope flag — invisible until
  // Google verifies the app and the flag is flipped on. Admin tier sees it early
  // (verification demo + dogfood) via the tier override.
  const ytEnabled = youtubeUploadEnabled({ tier })
  const [alsoYt, setAlsoYt] = useState(false)
  const [ytResult, setYtResult] = useState<'idle' | 'posting' | 'done' | 'failed'>('idle')
  const [ytErr, setYtErr] = useState<string | null>(null)
  const [ytUrl, setYtUrl] = useState<string | null>(null)
  const [ytNote, setYtNote] = useState<string | null>(null)
  // Schedule-for-later (only for real video targets — a URL-only burned clip has
  // no DB row to schedule against).
  const [scheduleOpen, setScheduleOpen] = useState(false)
  const [scheduleAt, setScheduleAt] = useState('')
  const [scheduling, setScheduling] = useState(false)
  const [scheduledMsg, setScheduledMsg] = useState<string | null>(null)
  const [scheduleError, setScheduleError] = useState<string | null>(null)
  // 11-char YouTube id stashed separately so we can build the Studio link
  // even on the error path (where `meta` is null).
  const [youtubeId, setYoutubeId] = useState<string | null>(null)

  const loadMeta = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const infoRes = await fetch('/api/blog/tiktok-post/creator-info')
      const infoJson = await infoRes.json()
      if (!infoRes.ok) {
        setLoadError(infoJson.error || 'Could not load your TikTok account info.')
        setReconnectRequired(!!infoJson.reconnectRequired)
        return
      }
      setInfo(infoJson.info as CreatorInfo)

      // Shop Burner: video is an already-burned Cloudinary URL — no
      // youtube_videos meta to fetch. Seed synthetic meta + the passed caption.
      if (isBurned) {
        setMeta({ title: '', videoUrl: burnedVideoUrl!, defaultCaption: initialCaption || '', hashtags: [], hook: '' })
        setCaption(initialCaption || '')
        return
      }

      const metaRes = await fetch(`/api/blog/tiktok-post/video-meta?videoId=${encodeURIComponent(videoId || '')}`)
      const metaJson = await metaRes.json()
      setYoutubeId((metaJson.youtubeVideoId as string | null) ?? null)
      if (metaRes.ok && metaJson.videoUrl) {
        setMeta(metaJson as VideoMeta)
        setCaption((metaJson.defaultCaption as string) || '')
        setProductResolved((metaJson.productResolved as { title: string; asin: string | null } | null) || null)
      } else {
        setMeta(null)
        setLoadError(metaJson.error || 'No vertical video file ready for this Short.')
      }
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Loading failed.')
    } finally {
      setLoading(false)
    }
  }, [videoId, isBurned, burnedVideoUrl, initialCaption])

  useEffect(() => { void loadMeta() }, [loadMeta])

  // Poll publish status after kicking off Direct Post.
  // TikTok can park a job in PROCESSING_DOWNLOAD indefinitely when it can't pull
  // the video from our URL — the status endpoint then returns 'processing'
  // forever. Without a ceiling the "Processing…" spinner would never resolve, so
  // we cap the poll on both a wall-clock deadline and a run of failed checks and
  // flip to a terminal 'failed' state the user can act on.
  useEffect(() => {
    if (!publishId || publishStatus === 'published' || publishStatus === 'failed' || publishStatus === 'inbox') return
    const MAX_TICKS = 84            // ~7 min at 5s (banner promises 1-3 min)
    const MAX_ERR_STREAK = 4        // ~20s of consecutive failed status checks
    let ticks = 0
    let errStreak = 0
    let settled = false
    const tick = async () => {
      ticks++
      try {
        const statusUrl = isBurned
          ? `/api/tiktok/publish-burned/status?publishId=${encodeURIComponent(publishId)}`
          : `/api/blog/tiktok-post/video/status?videoId=${encodeURIComponent(videoId || '')}`
        const res = await fetch(statusUrl)
        const json = await res.json()
        if (!res.ok) {
          errStreak++
          if (errStreak >= MAX_ERR_STREAK) {
            settled = true
            setPublishStatus('failed')
            setPublishError(json.error || 'TikTok never confirmed the post. Open the TikTok app to check, or try posting again.')
          } else {
            setPublishError(json.error || 'Status check failed. Retrying.')
          }
          return
        }
        errStreak = 0
        setRawStatus((json.rawStatus as string) || null)
        if (json.status === 'published') {
          settled = true
          setPublishStatus('published')
          setShareUrl(json.shareUrl ?? null)
          setTtLive(true)
        } else if (json.status === 'inbox') {
          settled = true
          setPublishStatus('inbox')
          setPublishError(json.errorMessage || 'TikTok routed it to your app inbox. Open the TikTok app to publish.')
          setTtLive(true)
        } else if (json.status === 'failed') {
          settled = true
          setPublishStatus('failed')
          setPublishError(json.errorMessage || 'TikTok rejected the post.')
        }
      } catch {
        /* network hiccup — count it toward the error streak, tick again */
        errStreak++
        if (errStreak >= MAX_ERR_STREAK) {
          settled = true
          setPublishStatus('failed')
          setPublishError('Lost connection while checking the post status. Open the TikTok app to confirm it went out.')
        }
      } finally {
        // Wall-clock ceiling: a job that never leaves 'processing' becomes a
        // timed-out failure instead of an eternal spinner.
        if (!settled && ticks >= MAX_TICKS) {
          settled = true
          setPublishStatus('failed')
          setPublishError('TikTok is still processing after several minutes. It may have stalled pulling the video. Check the TikTok app; if nothing appears, post again.')
        }
      }
    }
    const id = setInterval(tick, 5000)
    void tick()
    return () => clearInterval(id)
  }, [publishId, publishStatus, videoId, isBurned])

  // Told once, after the "also post to" platforms have all finished.
  useEffect(() => {
    if (!ttLive || postedSent.current || posting) return
    const results = [igResult, pinResult, ytResult]
    if (results.includes('posting')) return
    postedSent.current = true
    onPosted?.({ crossFailed: results.includes('failed') })
  }, [ttLive, posting, igResult, pinResult, ytResult, onPosted])

  // Commercial-content rules (TikTok Content Sharing Guidelines):
  //  - if the commercial toggle is ON, at least one of Your Brand / Branded
  //    Content must be selected;
  //  - Branded Content (paid partnership) cannot be posted as private.
  const commercialNeedsChoice = isCommercial && !brandedContent && !brandedPartnership
  const brandedNoPrivate = isCommercial && brandedPartnership && privacy === 'SELF_ONLY'
  const canPost = !!info && !!meta?.videoUrl && privacy !== ''
    && !commercialNeedsChoice && !brandedNoPrivate
    && !posting && publishStatus === 'idle'

  // Re-fetch the caption with whatever product input the user has typed.
  // Idempotent — safe to call on every change of productInput (debounced
  // via the button click below).
  const regenerateCaption = useCallback(async () => {
    setRegenerating(true)
    try {
      const url = `/api/blog/tiktok-post/video-meta?videoId=${encodeURIComponent(videoId || '')}${productInput.trim() ? `&productInput=${encodeURIComponent(productInput.trim())}` : ''}`
      const res = await fetch(url)
      const json = await res.json()
      if (res.ok && json.defaultCaption) {
        setCaption(json.defaultCaption)
        setProductResolved(json.productResolved || null)
      }
    } catch { /* swallow — old caption still usable */ }
    finally { setRegenerating(false) }
  }, [videoId, productInput])

  const submit = useCallback(async () => {
    if (!canPost) return
    setPosting(true)
    setPostError(null)
    try {
      // Skip the TikTok post if it already went live (publishId set). This makes
      // a re-click a safe "retry the rest" — it only re-fires the secondary
      // platforms that haven't succeeded, so we NEVER double-post to TikTok.
      if (!publishId) {
        const res = await fetch(isBurned ? '/api/tiktok/publish-burned' : '/api/blog/tiktok-post/video', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(isBurned ? { videoUrl: burnedVideoUrl, product, productTitle, sourceYoutubeVideoId } : { videoId }),
            caption,
            privacyLevel: privacy,
            disableComment: !allowComment || (info?.commentDisabled ?? false),
            disableDuet: !allowDuet || (info?.duetDisabled ?? false),
            disableStitch: !allowStitch || (info?.stitchDisabled ?? false),
            brandContentToggle: isCommercial && brandedPartnership,
            brandOrganicToggle: isCommercial && brandedContent,
          }),
        })
        const json = await res.json()
        if (!res.ok) {
          setPostError(json.error || 'Posting failed.')
          setReconnectRequired(!!json.reconnectRequired)
          setPosting(false)
          return
        }
        setPublishId(json.publishId)
        setPublishStatus('processing')
        // What happened to the Link in Bio page, said rather than assumed.
        if (json.bio?.note) setBioNote({ ok: json.bio.state === 'added', text: String(json.bio.note) })
      }

      // One-click cross-post: also publish the same video to Instagram as a Reel.
      // Burned clip → /publish-burned (by URL); a Short → /post-direct-video (by
      // videoId). Reported separately so a failed IG post never masks TikTok.
      if (alsoIg && igResult !== 'done') {
        setIgResult('posting'); setIgErr(null); setIgDmResult(null)
        const dm = igDmAvailable ? igDm.payload : null
        const igCaption = dm ? withDmCta(caption, dm.keyword) : caption
        try {
          const igRes = isBurned
            ? await fetch('/api/instagram/publish-burned', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ videoUrl: burnedVideoUrl, caption: igCaption, product, productTitle, sourceYoutubeVideoId, ...(igDmAvailable ? { autoDm: dm ?? false } : {}) }),
              })
            : await fetch('/api/instagram/post-direct-video', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ videoId, caption: igCaption, mode: 'reel', ...(igDmAvailable ? { autoDm: dm ?? false } : {}) }),
              })
          const igJson = await igRes.json().catch(() => ({}))
          if (igRes.ok && igJson.bio?.note) setBioNote((cur) => cur ?? { ok: igJson.bio.state === 'added', text: String(igJson.bio.note) })
          if (igRes.ok && dm) {
            setIgDmResult(igJson.autoDm
              ? { ok: true, keyword: String(igJson.autoDmKeyword || dm.keyword), link: dm.link }
              : { ok: false, error: String(igJson.autoDmError || 'MVP could not attach Auto-DM to this Reel.') })
          }
          if (igRes.ok) setIgResult('done')
          else { setIgResult('failed'); setIgErr((igJson.error as string) || 'Instagram post failed.') }
        } catch (e) {
          setIgResult('failed'); setIgErr(e instanceof Error ? e.message : 'Instagram post failed.')
        }
      }

      // …and a Pinterest video pin. Cover = the Short's YouTube thumbnail when we
      // have it, else the route derives a frame from the (Cloudinary) burn. Link
      // defaults to the creator's blog (route-side) — never an affiliate redirect.
      if (alsoPin && pinResult !== 'done') {
        const vUrl = isBurned ? burnedVideoUrl : meta?.videoUrl
        if (!vUrl) {
          // Said, never skipped in silence.
          setPinResult('failed'); setPinErr('MVP has no video file for this clip to send to Pinterest.')
        } else {
          setPinResult('posting'); setPinErr(null); setPinWait(0); setPinBoard(null)
          // Destination: link the pin to the ACTUAL YouTube video this clip
          // came from (not the blog homepage). The route still resolves a blog
          // post for that video when one exists, else uses this watch URL, else
          // the blog homepage. NEVER an affiliate redirect (Pinterest ToS).
          // Pinterest processes a video for minutes: postVideoPin waits for it.
          const ytForLink = youtubeId || sourceYoutubeVideoId || null
          const { postVideoPin } = await import('@/lib/pinterest-video-pin')
          const r = await postVideoPin({
            videoUrl: vUrl,
            coverImageUrl: youtubeId ? `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg` : undefined,
            youtubeVideoId: ytForLink || undefined,
            link: ytForLink ? `https://www.youtube.com/watch?v=${ytForLink}` : undefined,
            title: (caption || '').split('\n')[0].slice(0, 100),
            description: caption,
          }, (sec) => setPinWait(sec))
          if (r.ok) { setPinResult('done'); setPinBoard(r.board) }
          else { setPinResult('failed'); setPinErr(r.error) }
        }
      }

      // …and a YouTube Short — publish the same vertical render to the creator's
      // own channel. Privacy mirrors the TikTok choice (public / private / else
      // unlisted). Reported separately so a YouTube failure never masks TikTok.
      if (ytEnabled && alsoYt && ytResult !== 'done') {
        const vUrl = isBurned ? burnedVideoUrl : meta?.videoUrl
        if (!vUrl) {
          setYtResult('failed'); setYtErr('MVP has no video file for this clip to send to YouTube.')
        } else {
          setYtResult('posting'); setYtErr(null); setYtUrl(null)
          const privacyStatus = privacy === 'PUBLIC_TO_EVERYONE' ? 'public' : privacy === 'SELF_ONLY' ? 'private' : 'unlisted'
          try {
            // YouTube takes links in a description, so the Short gets its own
            // text with the product link, not TikTok's "link in bio" caption.
            const own = prepareYouTube ? await prepareYouTube() : null
            if (own && 'error' in own) throw new Error(own.error)
            setYtNote(own?.note ?? null)
            const yr = await fetch('/api/youtube/upload-short', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                videoUrl: vUrl,
                title: own?.title || (caption || meta?.title || '').split('\n')[0].slice(0, 100) || 'New Short',
                description: own?.description ?? caption,
                ...(own?.tags?.length ? { tags: own.tags } : {}),
                privacyStatus,
              }),
            })
            const yj = await yr.json().catch(() => ({}))
            if (yr.ok) { setYtResult('done'); setYtUrl((yj.url as string) || null); onYouTubePosted?.((yj.videoId as string) || null); if (yj.disclosureNote) setYtErr(String(yj.disclosureNote)) }
            else { setYtResult('failed'); setYtErr((yj.error as string) || 'YouTube upload failed.') }
          } catch (e) {
            setYtResult('failed'); setYtErr(e instanceof Error ? e.message : 'YouTube upload failed.')
          }
        }
      }
    } catch (e) {
      setPostError(e instanceof Error ? e.message : 'Posting failed.')
    } finally {
      setPosting(false)
    }
  }, [canPost, videoId, isBurned, burnedVideoUrl, product, productTitle, caption, privacy, allowComment, allowDuet, allowStitch, isCommercial, brandedContent, brandedPartnership, info, alsoIg, igDmAvailable, igDm.payload, alsoPin, ytEnabled, alsoYt, youtubeId, meta?.videoUrl, meta?.title, publishId, igResult, pinResult, ytResult, sourceYoutubeVideoId, prepareYouTube, onYouTubePosted])

  // Schedule this Short for a future time (real video targets only — a URL-only
  // burned clip has no DB row, so it can't be queued).
  const canSchedule = !isBurned && !!videoId && !!meta?.videoUrl && privacy !== '' && !commercialNeedsChoice && !brandedNoPrivate
  const scheduleSubmit = useCallback(async () => {
    if (!canSchedule || !scheduleAt) return
    setScheduling(true); setScheduleError(null); setScheduledMsg(null)
    try {
      const res = await fetch('/api/blog/tiktok-post/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoId,
          caption,
          scheduledAt: new Date(scheduleAt).toISOString(),
          tiktok: {
            privacyLevel: privacy,
            disableComment: !allowComment || (info?.commentDisabled ?? false),
            disableDuet: !allowDuet || (info?.duetDisabled ?? false),
            disableStitch: !allowStitch || (info?.stitchDisabled ?? false),
            brandContentToggle: isCommercial && brandedPartnership,
            brandOrganicToggle: isCommercial && brandedContent,
          },
        }),
      })
      const json = await res.json()
      if (!res.ok) setScheduleError(json.error || 'Scheduling failed.')
      else setScheduledMsg(`Scheduled for ${new Date(json.scheduledAt).toLocaleString()}.`)
    } catch (e) {
      setScheduleError(e instanceof Error ? e.message : 'Scheduling failed.')
    } finally {
      setScheduling(false)
    }
  }, [canSchedule, videoId, caption, scheduleAt, privacy, allowComment, allowDuet, allowStitch, isCommercial, brandedPartnership, brandedContent, info])

  // Cancel is always allowed — even mid-processing the user can walk
  // away. The status keeps persisting server-side; reopening the modal
  // resumes the poll. Stuck for >5min still needs an off-ramp.
  const closeAllowed = true
  const panelRef = useRef<HTMLDivElement | null>(null)
  const onA11yKey = useModalA11y(true, panelRef, onClose)

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      onClick={() => closeAllowed && onClose()}
      onKeyDown={onA11yKey}
      role="presentation"
    >
      <div
        ref={panelRef}
        className="bg-white dark:bg-[#1c1c1e] rounded-2xl shadow-2xl max-w-lg w-full max-h-[92vh] flex flex-col outline-none"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Post Short to TikTok"
        tabIndex={-1}
      >
        <div className="flex items-start justify-between p-5 border-b border-gray-100 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-black flex-shrink-0">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="white"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5.8 20.1a6.34 6.34 0 0 0 10.86-4.43V8.45a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1.84-.34z" /></svg>
            </span>
            <div>
              <h3 className="text-base font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">Post Short to TikTok</h3>
              <p className="text-[11px] text-[#6e6e73] dark:text-[#ebebf0] mt-0.5">Direct push: no blog post needed</p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={!closeAllowed}
            className="text-[#86868b] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] disabled:opacity-40 flex-shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 p-5">
          {loading ? (
            <div className="py-10 flex items-center justify-center text-sm text-[#86868b]">
              <Loader2 size={16} className="animate-spin mr-2" /> Loading + writing your caption…
            </div>
          ) : loadError ? (
            <div className="flex flex-col gap-3">
              <div className="rounded-lg border-[#ff9500]/20 bg-[#ff9500]/5 p-3">
                <p className="text-sm text-[#9a5d00] flex items-start gap-2"><AlertCircle size={14} className="mt-0.5" /> {loadError}</p>
                {reconnectRequired && (
                  <a href="/connect-socials" className="mt-3 inline-block text-xs text-[#7C3AED] hover:underline">
                    Go to Connect Socials → Reconnect TikTok →
                  </a>
                )}
              </div>
              {/* Studio download + drop. Studio's Download button hands
                  the creator the original MP4 they uploaded — no quality
                  loss, no bot-wall drama. */}
              {!reconnectRequired && !isBurned && (
                <>
                  {youtubeId && (
                    <div className="rounded-lg border border-[#7C3AED]/20 bg-[#7C3AED]/5 p-4 flex flex-col items-center gap-2.5">
                      <p className="text-sm text-[#1d1d1f] dark:text-[#f5f5f7] text-center">
                        Open this Short in YouTube Studio, hit <strong>⋮ → Download</strong>, then drop the MP4 in the zone below.
                      </p>
                      <a
                        href={`https://studio.youtube.com/video/${youtubeId}/edit`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold text-white bg-[#7C3AED] hover:bg-[#6D28D9]"
                      >
                        Open in YouTube Studio <ExternalLink size={14} />
                      </a>
                    </div>
                  )}
                  <ShortVideoUpload videoId={videoId || ''} onUploaded={loadMeta} />
                </>
              )}
            </div>
          ) : !info || !meta ? null : (
            <div className="flex flex-col gap-4">
              {/* Connected as */}
              <div className="flex items-center gap-3 pb-3 border-b border-gray-100 dark:border-white/10">
                {info.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={info.avatarUrl} alt="" className="w-8 h-8 rounded-full" />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-[#f5f5f7] dark:bg-[#2c2c2e]" />
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] text-[#86868b] uppercase tracking-wide font-semibold">Posting as</p>
                  <p className="text-sm font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                    {info.displayName || info.username || 'Your TikTok account'}{info.username ? <span className="text-[#86868b] font-normal"> · @{info.username}</span> : null}
                  </p>
                </div>
              </div>

              {/* Video preview */}
              {meta.videoUrl && (
                <div className="flex flex-col items-center gap-1.5">
                  <div className="rounded-xl overflow-hidden bg-[#000] aspect-[9/16] max-w-[200px]">
                    {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
                    <video src={meta.videoUrl} controls playsInline className="w-full h-full" />
                  </div>
                  {(youtubeId || meta.youtubeVideoId) && (
                    <a
                      href={`https://studio.youtube.com/video/${youtubeId || meta.youtubeVideoId}/edit`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[10px] text-[#86868b] hover:text-[#7C3AED] inline-flex items-center gap-1"
                      title="Open this Short in YouTube Studio to download the original MP4"
                    >
                      <ExternalLink size={10} /> Wrong video? Open in YouTube Studio to grab the right one
                    </a>
                  )}
                  {!isBurned && <ShortVideoUpload videoId={videoId || ''} onUploaded={loadMeta} compact />}
                </div>
              )}

              {/* Product input — optional. Hidden in Shop Burner mode (the
                  caption is already composed upstream). Paste an ASIN / Amazon
                  URL / Geniuslink and we re-fetch the caption with product info. */}
              {!isBurned && (
              <div>
                <label className="block text-[10px] font-semibold text-[#3a3a3c] dark:text-[#d2d2d7] uppercase tracking-wide mb-1.5 flex items-center gap-1">
                  <Package size={11} /> Product (optional)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={productInput}
                    onChange={(e) => setProductInput(e.target.value)}
                    placeholder="ASIN (B08TT4YHG1), Amazon URL, or Geniuslink"
                    className="flex-1 text-sm px-3 py-2 rounded-md border border-gray-200 dark:border-white/10 bg-white dark:bg-[#2c2c2e] text-[#1d1d1f] dark:text-[#f5f5f7]"
                  />
                  <button
                    type="button"
                    onClick={() => void regenerateCaption()}
                    disabled={regenerating}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-md text-xs font-semibold text-white bg-[#5856d6] hover:bg-[#4845b4] disabled:opacity-60"
                    title="Regenerate the caption using the product info above"
                  >
                    {regenerating ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
                    {regenerating ? 'Writing…' : 'Refresh'}
                  </button>
                </div>
                {productResolved && (
                  <p className="text-[10px] text-[#34c759] mt-1">
                    ✓ Using product: <strong>{(productResolved.title ?? productResolved.asin ?? '').slice(0, 80)}{(productResolved.title?.length ?? 0) > 80 ? '…' : ''}</strong>
                    {productResolved.asin && <span className="text-[#86868b]"> · {productResolved.asin}</span>}
                  </p>
                )}
                {!productResolved && productInput && (
                  <p className="text-[10px] text-[#86868b] mt-1">Click Refresh to apply the product to the caption.</p>
                )}
              </div>
              )}

              {/* Caption */}
              <div>
                <label className="block text-[10px] font-semibold text-[#3a3a3c] dark:text-[#d2d2d7] uppercase tracking-wide mb-1.5">
                  Caption (AI-generated, edit freely)
                </label>
                <textarea
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  maxLength={2200}
                  rows={6}
                  className="w-full text-sm px-3 py-2 rounded-md border border-gray-200 dark:border-white/10 bg-white dark:bg-[#2c2c2e] text-[#1d1d1f] dark:text-[#f5f5f7]"
                />
                <p className="text-[10px] text-[#86868b] mt-1">{caption.length} / 2200 · Hashtags + disclaimer included.</p>
                {/* Said, never done quietly (lib/tiktok-caption, Jarett 2026-10-24). */}
                {sendsOffTikTok(caption) && <p className="text-[11px] mt-1" style={{ color: '#B45309' }}>On TikTok, MVP takes out what sends people off TikTok (a link, &ldquo;link in bio&rdquo;, Amazon, the affiliate line) and discloses with #ad: TikTok Shop flags a video that does. Instagram and YouTube get the caption as written.</p>}
                <TagCounts text={caption} platform="tiktok" />
              </div>

              {/* Privacy — NO default */}
              <div>
                <label className="block text-[10px] font-semibold text-[#3a3a3c] dark:text-[#d2d2d7] uppercase tracking-wide mb-1.5">
                  Who can view this <span className="text-[#ff3b30]">*</span>
                </label>
                <select
                  value={privacy}
                  onChange={(e) => setPrivacy(e.target.value as PrivacyLevel)}
                  className="w-full text-sm px-3 py-2 rounded-md border border-gray-200 dark:border-white/10 bg-white dark:bg-[#2c2c2e] text-[#1d1d1f] dark:text-[#f5f5f7]"
                >
                  <option value="">Choose...</option>
                  {info.privacyLevelOptions.map(opt => {
                    const blockedForBranded = opt === 'SELF_ONLY' && isCommercial && brandedPartnership
                    return (
                      <option key={opt} value={opt} disabled={blockedForBranded}>
                        {PRIVACY_LABELS[opt] || opt}{blockedForBranded ? ': not allowed for branded content' : ''}
                      </option>
                    )
                  })}
                </select>
                {/* One-tap Public shortcut. TikTok's audit forbids a pre-selected
                    default, so we don't auto-pick it — but a single click sets it,
                    which counts as the creator's active choice. */}
                {privacy === '' && info.privacyLevelOptions.includes('PUBLIC_TO_EVERYONE') && (
                  <button
                    type="button"
                    onClick={() => setPrivacy('PUBLIC_TO_EVERYONE')}
                    className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-[#34c759]/50 px-2.5 py-1 text-[11px] font-medium text-[#248a3d] hover:bg-[#34c759]/10"
                  >
                    Recommended: Public, anyone can see
                  </button>
                )}
                {brandedNoPrivate && (
                  <p className="text-[10px] text-[#ff3b30] mt-1">Branded content visibility can&apos;t be set to private.</p>
                )}
              </div>

              {/* Interaction toggles */}
              <div>
                <p className="text-[10px] font-semibold text-[#3a3a3c] dark:text-[#d2d2d7] uppercase tracking-wide mb-2">
                  Allow viewers to
                </p>
                <div className="flex flex-col gap-1.5">
                  <Toggle icon={<MessageSquare size={13} />} label="Comment" value={!info.commentDisabled && allowComment} disabled={info.commentDisabled} onChange={setAllowComment} disabledHint={info.commentDisabled ? 'Disabled on TikTok' : undefined} />
                  <Toggle icon={<Users size={13} />} label="Duet" value={!info.duetDisabled && allowDuet} disabled={info.duetDisabled} onChange={setAllowDuet} disabledHint={info.duetDisabled ? 'Disabled on TikTok' : undefined} />
                  <Toggle icon={<Scissors size={13} />} label="Stitch" value={!info.stitchDisabled && allowStitch} disabled={info.stitchDisabled} onChange={setAllowStitch} disabledHint={info.stitchDisabled ? 'Disabled on TikTok' : undefined} />
                </div>
              </div>

              {/* Commercial content */}
              <div className="rounded-lg border border-gray-200 dark:border-white/10 p-3">
                <Toggle icon={<Lock size={13} />} label="This is commercial content" value={isCommercial} onChange={setIsCommercial} />
                {isCommercial && (
                  <div className="mt-2.5 pl-5 flex flex-col gap-2 border-l border-gray-200 dark:border-white/10">
                    <Toggle label="Your Brand" value={brandedContent} onChange={setBrandedContent} small />
                    <Toggle
                      label="Branded Content"
                      value={brandedPartnership}
                      // Branded Content can't be private — clear an invalid SELF_ONLY pick the moment it's turned on.
                      onChange={(v) => { setBrandedPartnership(v); if (v && privacy === 'SELF_ONLY') setPrivacy('') }}
                      small
                    />
                    {(brandedContent || brandedPartnership) && (
                      <p className="text-[10px] text-[#86868b]">
                        Your post will be labeled as <strong>{brandedPartnership ? '“Paid partnership”' : '“Promotional content”'}</strong>.
                      </p>
                    )}
                    {commercialNeedsChoice && (
                      <p className="text-[10px] text-[#ff3b30]">You need to indicate if your content promotes yourself, a third party, or both.</p>
                    )}
                  </div>
                )}
              </div>

              {/* Music Usage Confirmation */}
              <div className="rounded-lg bg-[#f5f5f7] dark:bg-[#2c2c2e] p-3 flex items-start gap-2 text-[11px] text-[#3a3a3c] dark:text-[#d2d2d7] leading-relaxed">
                <Music size={13} className="text-[#86868b] flex-shrink-0 mt-0.5" />
                <p>
                  By posting, you agree to TikTok&apos;s{' '}
                  {isCommercial && brandedPartnership && (
                    <><a href="https://www.tiktok.com/legal/page/global/bc-policy/en" target="_blank" rel="noopener noreferrer" className="text-[#7C3AED] hover:underline">Branded Content Policy</a> and </>
                  )}
                  <a href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noopener noreferrer" className="text-[#7C3AED] hover:underline">Music Usage Confirmation</a>.
                </p>
              </div>

              {postError && (
                <div className="rounded-lg border-[#ff3b30]/20 bg-[#ff3b30]/5 p-3">
                  <p className="text-xs text-[#ff3b30] flex items-center gap-1.5"><AlertCircle size={12} /> {postError}</p>
                  {reconnectRequired && (
                    <a href="/connect-socials" className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#7C3AED] hover:underline">
                      <RefreshCw size={11} /> Reconnect TikTok to grant posting access →
                    </a>
                  )}
                </div>
              )}
              {publishError && (
                <div className="rounded-lg border-[#ff3b30]/20 bg-[#ff3b30]/5 p-3">
                  <p className="text-xs text-[#ff3b30] flex items-center gap-1.5"><AlertCircle size={12} /> {publishError}</p>
                </div>
              )}
              {publishStatus === 'processing' && (
                <div className="rounded-lg border-[#7C3AED]/20 bg-[#7C3AED]/5 p-3 flex flex-col gap-1">
                  <p className="text-xs text-[#7C3AED] flex items-center gap-1.5">
                    <Loader2 size={12} className="animate-spin" />
                    Sent to TikTok. Processing: 1-3 min.
                  </p>
                  {rawStatus && (
                    <p className="text-[10px] text-[#86868b]">TikTok status: <span className="font-mono">{rawStatus}</span></p>
                  )}
                  {/* Diagnostic — opens the proxy URL TikTok is pulling from
                      in a new tab. Only meaningful for the videoId/proxy path. */}
                  {!isBurned && (
                    <a
                      href={`/api/proxy-short/${videoId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[10px] text-[#7C3AED] hover:underline inline-flex items-center gap-1 self-start"
                    >
                      Test the proxy URL in a new tab <ExternalLink size={9} />
                    </a>
                  )}
                </div>
              )}
              {publishStatus === 'inbox' && (
                <div className="rounded-lg border-[#ff9500]/20 bg-[#ff9500]/5 p-3 flex flex-col gap-1">
                  <p className="text-xs text-[#9a5d00] flex items-start gap-1.5">
                    <AlertCircle size={12} className="mt-0.5 flex-shrink-0" />
                    <span>
                      <strong>Sent to your TikTok app inbox.</strong> Open TikTok on your phone, find the notification (or check Drafts), and tap Publish there. This is normal for sandbox.
                    </span>
                  </p>
                </div>
              )}
              {publishStatus === 'published' && (
                <div className="rounded-lg border-[#34c759]/20 bg-[#34c759]/5 p-3">
                  <p className="text-xs text-[#34c759] flex items-center gap-1.5"><CheckCircle size={12} /> Live on TikTok.</p>
                  {shareUrl && (
                    <a href={shareUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#7C3AED] hover:underline">
                      Open on TikTok <ExternalLink size={10} />
                    </a>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* One-click cross-post to Instagram */}
        {!loading && !loadError && info && meta && publishStatus === 'idle' && (
          <div className="px-5 pb-1">
            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <input type="checkbox" checked={alsoIg} onChange={e => setAlsoIg(e.target.checked)} className="h-4 w-4 accent-[#E1306C]" />
              <span className="text-xs text-[#1d1d1f] dark:text-[#f5f5f7]">Also post to Instagram as a Reel <span className="text-[#86868b]">(same video + caption{igDmAvailable && igDm.payload ? ', with Auto-DM' : ''})</span></span>
            </label>
            {alsoIg && igDmAvailable && (
              <div className="mt-1.5 ml-6">
                <ReelAutoDm
                  videoId={isBurned ? dmVideoId : videoId}
                  product={product}
                  productName={productTitle}
                  onChange={setIgDm}
                />
                {igDm.payload && (
                  <p className="mt-1 text-[10px] text-[#86868b]">On Instagram only, the caption says &quot;Comment {igDm.keyword.toUpperCase()} and I’ll DM you the link.&quot; TikTok keeps your caption as it is.</p>
                )}
              </div>
            )}
            <label className="mt-1.5 flex items-center gap-2.5 cursor-pointer select-none">
              <input type="checkbox" checked={alsoPin} onChange={e => setAlsoPin(e.target.checked)} className="h-4 w-4 accent-[#E60023]" />
              <span className="text-xs text-[#1d1d1f] dark:text-[#f5f5f7]">Also pin to Pinterest as a video <span className="text-[#86868b]">(links to the blog post or YouTube video)</span></span>
            </label>
            {ytEnabled && (
              <label className="mt-1.5 flex items-center gap-2.5 cursor-pointer select-none">
                <input type="checkbox" checked={alsoYt} onChange={e => setAlsoYt(e.target.checked)} className="h-4 w-4 accent-[#FF0000]" />
                <span className="text-xs text-[#1d1d1f] dark:text-[#f5f5f7] flex items-center gap-1"><Youtube size={13} className="text-[#FF0000]" /> Also post to YouTube as a Short <span className="text-[#86868b]">({prepareYouTube ? 'to your channel, with your product link in the description' : 'to your channel'})</span></span>
              </label>
            )}
          </div>
        )}
        {bioNote && <p className={`px-5 pb-1 text-[11px] flex items-center gap-1.5 ${bioNote.ok ? 'text-[#34c759]' : 'text-[#c93400]'}`}>{bioNote.ok ? <CheckCircle size={11} /> : <AlertCircle size={11} />} Link in Bio: {bioNote.text}</p>}
        {igResult === 'posting' && <p className="px-5 pb-1 text-[11px] text-[#E1306C] flex items-center gap-1.5"><Loader2 size={11} className="animate-spin" /> Also sending to Instagram…</p>}
        {igResult === 'done' && <p className="px-5 pb-1 text-[11px] text-[#34c759] flex items-center gap-1.5"><CheckCircle size={11} /> Sent to Instagram too.</p>}
        {igResult === 'done' && igDmResult?.ok && <p className="px-5 pb-1 text-[11px] text-[#34c759]">Instagram Auto-DM is on: anyone who comments {igDmResult.keyword.toUpperCase()} on the Reel gets {igDmResult.link}</p>}
        {igResult === 'done' && igDmResult && !igDmResult.ok && <p className="px-5 pb-1 text-[11px] text-[#ff3b30] flex items-start gap-1.5"><AlertCircle size={11} className="mt-px shrink-0" /> The Reel is live, but Auto-DM was not attached: {igDmResult.error} You can give it a keyword and link on the <a href="/instagram-dm" target="_blank" rel="noopener noreferrer" className="underline">Instagram Auto-DM page</a>.</p>}
        {igResult === 'failed' && <p className="px-5 pb-1 text-[11px] text-[#ff3b30] flex items-center gap-1.5"><AlertCircle size={11} /> Instagram: {igErr || 'failed'} (TikTok was unaffected.)</p>}
        {pinResult === 'posting' && <p className="px-5 pb-1 text-[11px] text-[#E60023] flex items-center gap-1.5"><Loader2 size={11} className="animate-spin" /> {pinWait > 0 ? `Pinterest is still processing the video (${Math.floor(pinWait / 60)}:${String(pinWait % 60).padStart(2, '0')}). Keep this window open; it can take a few minutes.` : 'Sending the video to Pinterest…'}</p>}
        {pinResult === 'done' && <p className="px-5 pb-1 text-[11px] text-[#34c759] flex items-center gap-1.5"><CheckCircle size={11} /> Pinned to Pinterest{pinBoard ? ` on your "${pinBoard}" board` : ''}.</p>}
        {pinResult === 'failed' && <p className="px-5 pb-1 text-[11px] text-[#ff3b30] flex items-center gap-1.5"><AlertCircle size={11} /> Pinterest: {pinErr || 'failed'} (TikTok was unaffected.)</p>}
        {ytResult === 'posting' && <p className="px-5 pb-1 text-[11px] text-[#FF0000] flex items-center gap-1.5"><Loader2 size={11} className="animate-spin" /> Also uploading to YouTube as a Short…</p>}
        {ytResult === 'done' && <p className="px-5 pb-1 text-[11px] text-[#34c759] flex items-center gap-1.5"><CheckCircle size={11} /> Posted to YouTube too{ytNote ? `, ${ytNote}` : ''}.{ytUrl && <a href={ytUrl} target="_blank" rel="noopener noreferrer" className="text-[#7C3AED] hover:underline inline-flex items-center gap-0.5 ml-1">Open <ExternalLink size={9} /></a>}</p>}
        {ytResult === 'failed' && <p className="px-5 pb-1 text-[11px] text-[#ff3b30] flex items-center gap-1.5"><AlertCircle size={11} /> YouTube: {ytErr || 'failed'} (TikTok was unaffected.)</p>}
        {ytResult === 'done' && ytErr && <p className="px-5 pb-1 text-[11px] text-[#b45309] flex items-center gap-1.5"><AlertCircle size={11} /> YouTube: {ytErr}</p>}

        {/* Schedule for later (real video targets only, before posting) */}
        {!loading && !loadError && info && meta && canSchedule && publishStatus === 'idle' && (
          <div className="px-5 pb-3">
            {!scheduleOpen ? (
              <button onClick={() => setScheduleOpen(true)} className="inline-flex items-center gap-1.5 text-xs font-medium text-[#7C3AED] hover:underline">
                <Clock size={13} /> Schedule for later instead
              </button>
            ) : (
              <div className="card p-3 border-[#7C3AED]/20 bg-[#7C3AED]/[0.03]">
                <p className="text-xs font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-2 flex items-center gap-1.5"><Clock size={13} /> Schedule this Short</p>
                <input
                  type="datetime-local"
                  value={scheduleAt}
                  onChange={e => { setScheduleAt(e.target.value); setScheduledMsg(null); setScheduleError(null) }}
                  className="w-full text-sm px-3 py-2 rounded-md border border-gray-200 dark:border-white/10 bg-white dark:bg-[#2c2c2e] text-[#1d1d1f] dark:text-[#f5f5f7]"
                />
                <p className="text-[11px] text-[#86868b] mt-1">Times are in your local timezone ({tzAbbrev()}). Uses your settings + caption above. Fires automatically, you can close this.</p>
                {scheduledMsg && <p className="mt-2 text-[11px] text-[#34c759] flex items-center gap-1.5"><CheckCircle size={11} /> {scheduledMsg}</p>}
                {scheduleError && <p className="mt-2 text-[11px] text-[#ff3b30] flex items-center gap-1.5"><AlertCircle size={11} /> {scheduleError}</p>}
                <div className="flex gap-2 mt-2">
                  <button
                    onClick={() => void scheduleSubmit()}
                    disabled={scheduling || !scheduleAt || !!scheduledMsg}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-sm font-semibold text-white bg-[#7C3AED] hover:bg-[#6d28d9] disabled:opacity-50"
                  >
                    {scheduling ? <><Loader2 size={13} className="animate-spin" /> Scheduling…</> : <>Schedule</>}
                  </button>
                  <button onClick={() => setScheduleOpen(false)} className="px-3 py-2 rounded-lg text-sm btn-secondary">Cancel</button>
                </div>
              </div>
            )}
          </div>
        )}

        {!loading && !loadError && info && meta && (
          <>
          {/* Why is "Post to TikTok" greyed out? The button is disabled until a
              privacy level is picked (TikTok requires an explicit choice), plus a
              couple of edge cases. Without this line users just see a dead button
              and don't know they have to choose "Who can see this" — the Lisa
              ticket ("the post to tiktok button doesn't become live"). */}
          {!canPost && !publishId && (
            privacy === '' && info && meta?.videoUrl ? (
              // The #1 support confusion (Lisa): the button is dead until a
              // privacy is picked, but that dropdown is up top and users don't
              // scroll back to it. Put the choice RIGHT HERE, above the button,
              // as big tap targets so there's nothing to hunt for.
              <div className="mx-5 mt-3 rounded-xl border-2 border-[#ff0050]/40 bg-[#ff0050]/5 px-4 py-3">
                <p className="text-[13px] font-bold text-[#1d1d1f] dark:text-[#f5f5f7] mb-0.5">One more step. Who can see this video?</p>
                <p className="text-[11px] text-[#86868b] mb-2.5">TikTok requires you to choose. Tap one to turn on the Post button.</p>
                <div className="flex flex-wrap gap-2">
                  {info.privacyLevelOptions.map(opt => {
                    const blockedForBranded = opt === 'SELF_ONLY' && isCommercial && brandedPartnership
                    return (
                      <button
                        key={opt}
                        type="button"
                        disabled={blockedForBranded}
                        onClick={() => setPrivacy(opt)}
                        className="px-4 py-2 rounded-lg text-sm font-semibold border-2 border-[#ff0050]/50 text-[#ff0050] hover:bg-[#ff0050] hover:text-white disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-[#ff0050] transition-colors"
                        title={blockedForBranded ? 'Not allowed for branded content' : undefined}
                      >
                        {PRIVACY_LABELS[opt] || opt}
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : (
              <p className="px-5 pt-3 text-[12px] text-[#ff3b30] text-right">
                {!info ? 'Loading your TikTok settings…'
                  : !meta?.videoUrl ? 'Preparing your video…'
                  : commercialNeedsChoice ? 'Tell TikTok whether this promotes you, a brand, or both.'
                  : brandedNoPrivate ? "Branded content can't be set to private. Pick a public or friends option."
                  : 'Finish the required fields above to post.'}
              </p>
            )
          )}
          <div className="flex items-center justify-end gap-2 p-5 border-t border-gray-100 dark:border-white/10">
            <button onClick={onClose} disabled={!closeAllowed} className="btn-secondary text-sm">Cancel</button>
            <button
              onClick={() => void submit()}
              // Once TikTok is live, the button becomes "Retry the rest" and is
              // only enabled when a secondary platform actually failed — so it
              // never re-posts a video that already went out.
              disabled={!canPost || (!!publishId && !(igResult === 'failed' || pinResult === 'failed' || ytResult === 'failed'))}
              title={privacy === '' && info && meta?.videoUrl
                ? 'Choose who can see this video first'
                : commercialNeedsChoice
                ? 'You need to indicate if your content promotes yourself, a third party, or both'
                : brandedNoPrivate
                  ? "Branded content visibility can't be set to private"
                  : undefined}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold text-white bg-[#ff0050] hover:bg-[#e6004a] disabled:opacity-50"
            >
              {posting
                ? <><Loader2 size={14} className="animate-spin" /> Sending…</>
                : publishId
                  ? <><Send size={14} /> Retry the rest</>
                  : <><Send size={14} /> Post to TikTok</>
              }
            </button>
          </div>
          </>
        )}
      </div>
    </div>
  )
}

function Toggle({
  icon, label, value, onChange, disabled, disabledHint, small,
}: {
  icon?: React.ReactNode
  label: string
  value: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
  disabledHint?: string
  small?: boolean
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className={`flex items-center gap-1.5 ${small ? 'text-xs' : 'text-[13px]'} text-[#1d1d1f] dark:text-[#f5f5f7] ${disabled ? 'opacity-50' : ''}`}>
        {icon}
        {label}
        {disabledHint && <span className="text-[10px] text-[#86868b]">· {disabledHint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={value}
        disabled={disabled}
        onClick={() => onChange(!value)}
        className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors flex-shrink-0 ${value && !disabled ? 'bg-[#34c759]' : 'bg-gray-300 dark:bg-white/15'} disabled:opacity-50`}
      >
        <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${value && !disabled ? 'translate-x-5' : 'translate-x-1'}`} />
      </button>
    </div>
  )
}
