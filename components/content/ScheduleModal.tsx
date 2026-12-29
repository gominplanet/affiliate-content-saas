// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential. No copying, redistribution, reverse-engineering, or reuse. See LICENSE.
//
// ScheduleModal — pick a future date/time + which socials to cascade.
//
// Triggered from the "Schedule" button on each Library row. Calls
// /api/blog/schedule-publish which generates the post NOW (so the user
// gets immediate preview + the credit is consumed up front) and queues:
//
//   - kind='blog_publish' parent row (draft-flip mode only; wp-native
//     scheduling leaves the actual go-live to WP's own cron)
//   - one kind='social' child row per chosen channel, at scheduledFor +
//     per-platform offset
//
// Two modes (a checkbox toggle inside the modal):
//   - WP-native (default): WP holds the post with status=future +
//     post_date=scheduledFor. WP cron handles publish. Most reliable.
//   - draft-flip: WP holds it as draft; our cron flips it. Use when
//     the creator wants the editing window between gen and publish.
//
// The "Publish to all"-style cascade defaults to firing every connected
// channel 5 minutes after the blog goes live (so the URL is reliably
// live before any link-bearing push).
//
// Newsletter is intentionally NOT in the cascade — the Resend-backed
// send flow has its own scheduling (lib/newsletter-send.ts + the
// newsletter compose page) with subject lines, segments, and A/B
// support. Wiring it through this modal would be duplicate UX with
// worse capability. Use the Newsletter page to schedule a blast.
'use client'

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Calendar, Loader2, X, SlidersHorizontal, ChevronLeft, ChevronRight } from 'lucide-react'
import type { SchedulableSocial, ScheduleMode } from '@/lib/schedule-types'
import { DEFAULT_SOCIAL_OFFSETS_MIN, scheduleTooFar, SCHEDULE_TOO_FAR_WORDS } from '@/lib/schedule-types'
import { tierAllowsSocial, minTierForSocial, tierLabel, type Tier } from '@/lib/tier'
import { formatScheduleTime, tzAbbrev } from '@/lib/format-schedule'
import { BodyImageSlots } from '@/components/content/BodyImageSlots'

/** Platforms surfaced in the modal. Order is intentional — cheapest,
 *  fastest, lowest-friction channels at the top. Pinterest / Instagram
 *  / TikTok aren't in the cron's social switch yet, so they're excluded;
 *  add when the cron worker gains a publishOne case for them. */
const CHANNEL_OPTIONS: Array<{ key: SchedulableSocial; label: string }> = [
  { key: 'linkedin', label: 'LinkedIn' },
  { key: 'telegram', label: 'Telegram' },
  { key: 'facebook', label: 'Facebook' },
  { key: 'threads', label: 'Threads' },
  { key: 'twitter', label: 'X / Twitter' },
  { key: 'bluesky', label: 'Bluesky' },
  { key: 'pinterest', label: 'Pinterest' },
]

export interface ScheduleModalProps {
  /** youtube_videos.id — the source video to generate the post FROM.
   *  Required in NEW-post mode (existingPostId not set). */
  videoId: string
  /** Video title for the modal header. */
  videoTitle: string
  /** Which channels the user has actually connected. Channels not in
   *  this set render disabled with "Connect to use". This is CONNECTION
   *  ONLY — tier gating is applied separately via userTier so we can show
   *  "needs Studio/Pro + Upgrade" rather than mislabeling a connected-but-
   *  tier-locked channel as "not connected". */
  connectedChannels: ReadonlySet<SchedulableSocial>
  /** The user's tier — drives which connected channels are actually usable
   *  and which show an upgrade nudge. */
  userTier: Tier
  /** Multi-site (Pro): wordpress_sites.id the post should land on. */
  siteId?: string | null
  /** CASCADE-ONLY MODE — when set, the modal skips generation entirely
   *  and just queues social pushes for this already-live post. The
   *  date/time + channel checkboxes work the same; under the hood we
   *  POST to /api/blog/schedule-cascade-only instead of
   *  /api/blog/schedule-publish. The "Save as draft" toggle hides. */
  existingPostId?: string | null
  /** Whether to add in-article images to the generated post — mirrors the
   *  "Include photos in the article" checkbox on the row. Ignored in cascade-
   *  only mode (the post already exists). Default true. */
  includeImages?: boolean
  /** Lifts the "Include photos" toggle so the modal shows a live checkbox that
   *  stays in sync with the card. When provided, the modal renders the checkbox
   *  under "Post options"; when omitted, includeImages is used as a fixed value
   *  (back-compat for any caller that doesn't lift it). Ignored in cascade mode. */
  onIncludeImagesChange?: (v: boolean) => void
  /** Extra per-post controls (custom blog thumbnail, category, tags) composed by
   *  the parent card. They persist to the youtube_videos row, so they apply to
   *  the scheduled generation. Rendered under "Post options". Cascade mode (the
   *  post already exists) skips them. */
  optionsSlot?: ReactNode
  /** Open/close control. Owned by the parent (the row). */
  open: boolean
  onClose: () => void
  /** Fired on a successful schedule. Parent uses this to refresh the
   *  Scheduled tab and show a success toast. */
  onScheduled: (result: { parentScheduleId: string | null; childScheduleIds: string[]; mode: ScheduleMode; scheduledFor: string }) => void
}

/** Schedules still writing, by video (or by post in cascade mode). Module
 *  level because the request outlives the modal that started it. */
const SCHEDULES_IN_FLIGHT = new Set<string>()

/**
 * Minimum allowed schedule time. The route enforces +1 min server-side;
 * we default the picker to +1 hour for a saner first-time UX (typing in
 * a time 2 min from now usually meant "right now").
 */
function defaultScheduleIso(): string {
  const d = new Date()
  d.setMinutes(d.getMinutes() + 60)
  // Round to the nearest 15 min — feels like a sensible default.
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15)
  d.setSeconds(0)
  d.setMilliseconds(0)
  // <input type="datetime-local"> wants YYYY-MM-DDTHH:mm (local, no Z).
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// Month calendar with a yellow dot per day that ALREADY has a scheduled post
// (up to 3 dots), so a creator can see their queue at a glance and avoid
// stacking everything on one day. Mirrors the co-pilot content calendar, but
// scoped to the schedule modal. Clicking a day sets the publish DATE (the time
// input keeps the time). Data: /api/blog/scheduled-list, pending rows only,
// deduped by blog post per local day.
const CAL_WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
function ScheduleDayCalendar({ selectedYmd, onPickDay }: { selectedYmd: string; onPickDay: (y: number, m: number, d: number) => void }) {
  const [counts, setCounts] = useState<Record<string, number>>({})
  const sel = /^\d{4}-\d{2}-\d{2}/.test(selectedYmd)
    ? { y: +selectedYmd.slice(0, 4), m: +selectedYmd.slice(5, 7), d: +selectedYmd.slice(8, 10) }
    : null
  const [view, setView] = useState<{ y: number; m: number }>(() => {
    if (sel) return { y: sel.y, m: sel.m }
    const n = new Date(); return { y: n.getFullYear(), m: n.getMonth() + 1 }
  })

  useEffect(() => {
    let cancelled = false
    fetch('/api/blog/scheduled-list')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d) return
        // The endpoint returns { scheduled: [...] } (not { items }). Read that
        // key first — reading the wrong one left every day dot-less.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const items: any[] = Array.isArray(d.scheduled) ? d.scheduled : Array.isArray(d.items) ? d.items : Array.isArray(d) ? d : []
        const perDay: Record<string, Set<string>> = {}
        for (const it of items) {
          if (it.status && it.status !== 'pending' && it.status !== 'processing') continue
          const at = it.scheduled_at
          if (!at) continue
          const dt = new Date(at)
          if (isNaN(dt.getTime())) continue
          const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
          ;(perDay[key] ||= new Set()).add(String(it.blog_post_id || it.id))
        }
        const c: Record<string, number> = {}
        for (const k in perDay) c[k] = perDay[k].size
        if (!cancelled) setCounts(c)
      })
      .catch(() => { /* best-effort */ })
    return () => { cancelled = true }
  }, [])

  const first = new Date(view.y, view.m - 1, 1)
  const startPad = first.getDay()
  const daysInMonth = new Date(view.y, view.m, 0).getDate()
  const cells: (number | null)[] = [...Array(startPad).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)]
  const monthLabel = first.toLocaleString('en-US', { month: 'long', year: 'numeric' })
  const shift = (delta: number) => setView((v) => { let m = v.m + delta, y = v.y; if (m < 1) { m = 12; y-- } if (m > 12) { m = 1; y++ } return { y, m } })
  const now = new Date()
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

  return (
    <div className="rounded-lg border p-2.5 mb-2" style={{ borderColor: 'var(--border-bright, rgba(255,255,255,0.14))' }}>
      <div className="flex items-center justify-between mb-1.5 px-1">
        <button type="button" onClick={() => shift(-1)} className="w-6 h-6 grid place-items-center rounded hover:bg-white/10" style={{ color: 'var(--text, #F5F5F7)' }}><ChevronLeft size={15} /></button>
        <span className="text-[13px] font-semibold" style={{ color: 'var(--text, #F5F5F7)' }}>{monthLabel}</span>
        <button type="button" onClick={() => shift(1)} className="w-6 h-6 grid place-items-center rounded hover:bg-white/10" style={{ color: 'var(--text, #F5F5F7)' }}><ChevronRight size={15} /></button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {CAL_WEEKDAYS.map((w) => <div key={w} className="text-[10px] font-medium py-0.5" style={{ color: 'var(--text-faint, rgba(255,255,255,0.5))' }}>{w}</div>)}
        {cells.map((day, i) => {
          if (day == null) return <div key={`e${i}`} />
          const key = `${view.y}-${String(view.m).padStart(2, '0')}-${String(day).padStart(2, '0')}`
          const n = counts[key] || 0
          const isSel = !!sel && sel.y === view.y && sel.m === view.m && sel.d === day
          const isToday = key === todayKey
          const isPast = new Date(view.y, view.m - 1, day, 23, 59).getTime() < now.getTime()
          return (
            <button
              key={key}
              type="button"
              onClick={() => onPickDay(view.y, view.m, day)}
              className="relative h-8 rounded text-[12px] transition-colors disabled:opacity-30"
              disabled={isPast}
              style={isSel
                ? { background: 'rgb(var(--brand-rgb))', color: '#fff', fontWeight: 700 }
                : { color: isToday ? 'rgb(var(--brand-rgb))' : 'var(--text, #F5F5F7)', fontWeight: isToday ? 700 : 400 }}
              title={n > 0 ? `${n} post${n === 1 ? '' : 's'} scheduled` : undefined}
            >
              {day}
              {n > 0 && (
                <span className="absolute bottom-1 left-0 right-0 flex items-center justify-center gap-0.5">
                  {Array.from({ length: Math.min(3, n) }).map((_, j) => (
                    <span key={j} className="w-1 h-1 rounded-full" style={{ background: isSel ? '#fff' : '#eab308' }} />
                  ))}
                </span>
              )}
            </button>
          )
        })}
      </div>
      <p className="text-[11px] mt-1.5 px-1 flex items-center gap-1.5" style={{ color: 'var(--text-faint, rgba(255,255,255,0.5))' }}>
        <span className="w-1.5 h-1.5 rounded-full inline-block" style={{ background: '#eab308' }} /> days with a post already scheduled
      </p>
    </div>
  )
}

export default function ScheduleModal({
  videoId, videoTitle, connectedChannels, userTier, siteId, existingPostId, includeImages = true, onIncludeImagesChange, optionsSlot, open, onClose, onScheduled,
}: ScheduleModalProps) {
  const cascadeOnly = !!existingPostId
  // A channel is USABLE only when it's connected AND the user's tier allows it.
  const channelUsable = (k: SchedulableSocial) => connectedChannels.has(k) && tierAllowsSocial(userTier, k)
  const [scheduledFor, setScheduledFor] = useState<string>(() => defaultScheduleIso())
  const [draftFlip, setDraftFlip] = useState(false)
  // Default to all CONNECTED channels selected — every channel the user
  // already wired up gets the cascade. Channels they haven't connected
  // can't be toggled on. Recomputed when the connected set changes (e.g.
  // user closed + reopened the modal after connecting LinkedIn).
  const [selectedChannels, setSelectedChannels] = useState<Set<SchedulableSocial>>(() => new Set(CHANNEL_OPTIONS.map(c => c.key).filter(k => channelUsable(k))))
  useEffect(() => {
    if (open) setSelectedChannels(new Set(CHANNEL_OPTIONS.map(c => c.key).filter(k => channelUsable(k))))
  }, [open, connectedChannels])

  // Facebook-only: lead the scheduled FB caption with the affiliate link +
  // disclaimer (mirrors the immediate-publish opt-in). Off by default.
  const [includeFbAffiliate, setIncludeFbAffiliate] = useState(false)

  // Bring-your-own in-article photos (up to 3) for the scheduled post. Mirrors
  // the immediate generate flow — the schedule path was missing it entirely
  // (modernday.tech "Photos" ticket: "I see the option in generate, not schedule").
  const [userImages, setUserImages] = useState<(string | null)[]>([null, null, null])

  // Show / hide the Advanced per-channel offset overrides. Defaults are
  // good for almost everyone; power users get the knob.
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [offsetOverrides, setOffsetOverrides] = useState<Partial<Record<SchedulableSocial, number>>>({})

  const [submitting, setSubmitting] = useState(false)
  // Reset the submitting flag whenever the modal opens. Important: the
  // dynamic-imported modal stays mounted, so local state persists across
  // open/close cycles. Without this reset, a previous submit's pending
  // setSubmitting(false) could race with the next open, leaving the
  // defensive `submitting` guard locked to hidden.
  useEffect(() => { if (open) setSubmitting(false) }, [open])

  const scheduleMode: ScheduleMode = draftFlip ? 'draft-flip' : 'wp-native'

  // Derive a friendly summary for the bottom of the modal so the user
  // sees exactly what they're queueing before clicking Schedule.
  const summary = useMemo(() => {
    const t = scheduledFor ? new Date(scheduledFor) : null
    if (!t || isNaN(t.getTime())) return null
    const dt = formatScheduleTime(t, { dateStyle: 'full', timeStyle: 'short' })
    const list = [...selectedChannels].map(p => CHANNEL_OPTIONS.find(c => c.key === p)?.label || p).join(', ') || 'no social pushes'
    return { dt, list }
  }, [scheduledFor, selectedChannels])

  // Defensive close: hide the modal whenever `submitting` flips on, even
  // if the parent's onClose() prop hasn't fully propagated through React's
  // cross-component batching yet. Without this, a slow parent re-render
  // can leave the modal visibly stuck on "Scheduling…" until the fetch
  // returns 30-60s later — exactly the bug the user reported.
  if (!open || submitting) return null

  /**
   * Submit handler. Closes the modal IMMEDIATELY then runs the schedule
   * as a background promise — so the user can keep using the rest of
   * the Library while their post is being generated + queued.
   *
   * A persistent sonner toast carries the status:
   *   "Writing post & scheduling…" (loading, persistent)
   *      ↓
   *   "Scheduled for X" (success) OR "Schedule failed: msg" (error)
   *
   * The fetch promise survives the modal unmount (it lives in a JS
   * closure, not the React tree), so closing the window during the
   * 30-60s gen wait doesn't cancel it. The success toast + Library
   * row badge update both fire whether the modal is still open or not.
   */
  function handleSubmit() {
    // ONE SCHEDULE PER VIDEO AT A TIME. The modal closes before the 30 to 60
    // second write, and the card keeps its Schedule button until it returns,
    // so a second open + Schedule generated and queued the same video twice.
    const flightKey = existingPostId ? `post:${existingPostId}` : `video:${videoId}`
    if (SCHEDULES_IN_FLIGHT.has(flightKey)) {
      toast.message('This one is already being scheduled. Its result appears here in a moment.')
      return
    }
    const whenMs = new Date(scheduledFor).getTime()
    if (isNaN(whenMs)) {
      toast.error('Pick a valid date/time')
      return
    }
    if (whenMs <= Date.now() + 60_000) {
      toast.error('Pick a time at least 1 minute in the future')
      return
    }
    if (scheduleTooFar(whenMs)) {
      toast.error(SCHEDULE_TOO_FAR_WORDS)
      return
    }

    // Snapshot every input the background fetch needs BEFORE we close
    // the modal — closing unmounts the component and React resets the
    // useState values, but the closure here keeps these references alive.
    const socials = [...selectedChannels].map(platform => ({
      platform,
      offsetMinutes: offsetOverrides[platform],
      bodyText: videoTitle.slice(0, 280),
      // Facebook-only: opt in to leading the caption with the affiliate link.
      ...(platform === 'facebook' && includeFbAffiliate ? { includeAffiliateCta: true } : {}),
    }))
    const localIso = new Date(scheduledFor).toISOString()
    const localScheduleMode = scheduleMode
    const localVideoId = videoId
    const localSiteId = siteId ?? null
    const localVideoTitle = videoTitle
    // Snapshot the uploaded photos now — the modal unmounts before the
    // background refresh-images call fires.
    const localUserImages = userImages.filter((u): u is string => !!u)

    // Show a persistent loading toast — survives the modal unmount and
    // updates in place when the fetch resolves. The id lets us swap
    // loading → success/error on the SAME toast row so the user sees
    // continuity rather than a flicker. Wording differs between cascade-
    // only (no generation, ~1s) and full schedule (gen + queue, ~30-60s).
    const toastId = toast.loading(
      cascadeOnly
        ? `Scheduling social cascade for "${localVideoTitle.slice(0, 40)}${localVideoTitle.length > 40 ? '…' : ''}"…`
        : `Writing "${localVideoTitle.slice(0, 40)}${localVideoTitle.length > 40 ? '…' : ''}" & scheduling…`,
      { duration: Infinity },
    )

    // Close the modal NOW. Submit state is briefly visible during the
    // few-ms gap before close — set it for the disabled-button visual
    // but don't block on it.
    setSubmitting(true)
    onClose()

    // Fire the fetch and detach. Anything below runs regardless of
    // whether the modal is still mounted.
    const localExistingPostId = existingPostId
    SCHEDULES_IN_FLIGHT.add(flightKey)
    void (async () => {
      try {
        const endpoint = cascadeOnly ? '/api/blog/schedule-cascade-only' : '/api/blog/schedule-publish'
        const payload = cascadeOnly
          ? { postId: localExistingPostId, scheduledFor: localIso, socials }
          : {
              videoId: localVideoId,
              siteId: localSiteId,
              scheduleMode: localScheduleMode,
              scheduledFor: localIso,
              socials,
              includeImages,
              // The creator's own photos travel WITH the request and are placed
              // where the post is written (lib/place-user-photos), so a slow
              // write or a closed tab no longer loses them (support, 2026-11-23).
              ...(includeImages && localUserImages.length ? { userImageUrls: localUserImages } : {}),
            }
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
          // The server waits up to about 560s for the post to be written; this
          // deadline sits past that, so the server's own answer always arrives.
          signal: AbortSignal.timeout(620_000),
        })
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean
          /** The post is still being written: not a failure, and not to be scheduled twice. */
          pending?: boolean
          error?: string
          parentScheduleId?: string | null
          childScheduleIds?: string[]
          wordpressPostId?: number
          warning?: string
          skippedPlatforms?: string[]
          /** Own photos placed by the server: how many, or why not. */
          photos?: { placed: number; hosted: number; status: string } | { error: string } | null
        }
        // Still finishing (202): the post is being written and will be scheduled.
        // Said in amber, not as a failure, so nobody schedules the video twice.
        if (json.pending) {
          toast.warning(json.error || 'Still finishing: MVP is writing this post and will schedule it. Do not schedule it again.', { id: toastId, duration: 15_000 })
          return
        }
        if (!res.ok || !json.ok) {
          toast.error(json.error || `Schedule failed (${res.status})`, { id: toastId, duration: 8_000 })
          return
        }
        if (json.warning) toast.warning(json.warning)
        // Channels dropped for not being connected — say so, so a schedule that
        // quietly does less than asked is never a surprise.
        if (json.skippedPlatforms?.length) {
          const names = json.skippedPlatforms.map(p => p.charAt(0).toUpperCase() + p.slice(1)).join(', ')
          toast.warning(`${names} skipped, not connected yet`, {
            description: 'Connect it in Connect Socials and it’ll be included next time.',
            duration: 8_000,
          })
        }
        toast.success(`Scheduled for ${formatScheduleTime(new Date(localIso), { dateStyle: 'medium', timeStyle: 'short' })}`, {
          id: toastId,
          duration: 6_000,
        })

        // In-article images for the freshly-generated (but not-yet-live) post.
        // schedule-publish deliberately skips images server-side (its after()
        // block is unreliable), so we run the SAME reliable refresh-images path
        // the "Generate + publish all" button uses. The post is scheduled for
        // later, so images bake in well before it goes live. Gated on the row's
        // "Include photos" toggle + non-cascade mode (cascade has no fresh post).
        // The COUNT comes from Content Preferences (blog_image_count) server-side.
        const wpImgId = json.wordpressPostId
        // THE SERVER PLACED THE CREATOR'S PHOTOS ALREADY: say how many, and do
        // not send them a second time. When it could not, the request below
        // tries again with them, as before.
        const placedPhotos = json.photos && 'placed' in json.photos ? json.photos : null
        if (placedPhotos) {
          toast.success(`Your ${placedPhotos.placed} photo${placedPhotos.placed === 1 ? ' is' : 's are'} in the scheduled post${placedPhotos.hosted < placedPhotos.placed ? `, ${placedPhotos.placed - placedPhotos.hosted} linked from MVP because your site did not take the upload` : ''}`, { duration: 6_000 })
        }
        if (!cascadeOnly && includeImages && typeof wpImgId === 'number' && !placedPhotos) {
          const imgToastId = `sch-img-${wpImgId}`
          toast.loading('Generating in-article images… (1-3 min, runs in the background)', { id: imgToastId, duration: Infinity })
          void fetch('/api/blog/refresh-images', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            // Carry the creator's own uploaded photos onto the scheduled post
            // (empty → AI photos, same as the immediate generate flow).
            body: JSON.stringify({ wordpressPostId: wpImgId, ...(localUserImages.length ? { userImageUrls: localUserImages } : {}) }),
          })
            .then(async (r) => {
              const d = (await r.json().catch(() => ({}))) as { count?: number; error?: string }
              if (r.ok && typeof d.count === 'number' && d.count > 0) {
                toast.success(`Added ${d.count} in-article image${d.count === 1 ? '' : 's'} to the scheduled post`, { id: imgToastId, duration: 5_000 })
              } else {
                toast.error(`${d.error || 'Couldn’t add in-article images.'} Use “Add images” on the row once it’s live.`, { id: imgToastId, duration: 9_000 })
              }
            })
            .catch((e) => toast.error(`${e instanceof Error ? e.message : 'Image step failed.'} Use “Add images” once it’s live.`, { id: imgToastId, duration: 9_000 }))
        }
        onScheduled({
          parentScheduleId: json.parentScheduleId ?? null,
          childScheduleIds: json.childScheduleIds ?? [],
          mode: localScheduleMode,
          scheduledFor: localIso,
        })
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Schedule failed', { id: toastId, duration: 8_000 })
      } finally {
        // Component might already be unmounted by now (modal closed) —
        // React 18+ tolerates state writes on unmounted components, so
        // this is safe even though the value won't be read again.
        SCHEDULES_IN_FLIGHT.delete(flightKey)
        setSubmitting(false)
      }
    })()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        // Bounded flex column: header + footer stay pinned, only the middle
        // scrolls. Without the height cap the card grew past the viewport when
        // all channels + the affiliate CTA + preview were shown, pushing the
        // Schedule button off-screen (had to zoom out to reach it). 100dvh
        // accounts for mobile browser chrome; the -2rem matches the overlay's
        // p-4 padding so the card never touches the screen edges.
        className="w-full max-w-xl rounded-2xl border shadow-2xl flex flex-col max-h-[calc(100dvh-2rem)] overflow-hidden"
        style={{ backgroundColor: 'var(--bg, #0E0E11)', color: 'var(--text, #F5F5F7)', borderColor: 'var(--border, rgba(255,255,255,0.08))' }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="schedule-modal-title"
      >
        <div className="flex items-center justify-between p-5 border-b shrink-0" style={{ borderColor: 'var(--border, rgba(255,255,255,0.08))' }}>
          <div className="flex items-center gap-2">
            <Calendar size={18} className="text-[#7C3AED]" />
            <h2 id="schedule-modal-title" className="text-lg font-semibold">
              {cascadeOnly ? 'Schedule social cascade' : 'Schedule post'}
            </h2>
          </div>
          <button onClick={onClose} className="opacity-60 hover:opacity-100 transition-opacity" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-5 flex-1 overflow-y-auto min-h-0">
          {/* Video title — context */}
          <div>
            <p className="text-[11px] mb-1" style={{ color: 'var(--text-faint, rgba(255,255,255,0.5))' }}>
              Source video
            </p>
            <p className="text-sm font-medium truncate">{videoTitle}</p>
          </div>

          {/* Post options — mirror the card's Generate-now panel so a user who
              schedules straight from the fork can still set photos, a custom
              thumbnail, category and tags. The thumbnail/category/tags persist
              to the video row and apply when the post generates for the schedule.
              Skipped in cascade-only mode (the post already exists). */}
          {!cascadeOnly && (onIncludeImagesChange || optionsSlot) && (
            <div className="rounded-lg border p-3 space-y-2.5" style={{ borderColor: 'var(--border, rgba(255,255,255,0.08))', backgroundColor: 'var(--surface, rgba(255,255,255,0.03))' }}>
              <p className="text-[11px] " style={{ color: 'var(--text-faint, rgba(255,255,255,0.5))' }}>Post options</p>
              {onIncludeImagesChange && (
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeImages}
                    onChange={(e) => onIncludeImagesChange(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#7C3AED]"
                  />
                  <span className="text-sm">Include photos in the article</span>
                </label>
              )}
              {/* Bring-your-own photos — same 3 slots as Generate now, so a
                  scheduled post can carry the creator's own images too. */}
              {includeImages && (
                <BodyImageSlots videoId={videoId} value={userImages} onChange={setUserImages} disabled={submitting} />
              )}
              {optionsSlot}
            </div>
          )}

          {/* Date / time picker */}
          <div>
            <label htmlFor="schedule-when" className="block text-sm font-medium mb-1.5">
              Publish on
            </label>
            <ScheduleDayCalendar
              selectedYmd={scheduledFor}
              onPickDay={(y, m, d) => {
                const pad = (n: number) => String(n).padStart(2, '0')
                const time = /T(\d{2}:\d{2})/.test(scheduledFor) ? scheduledFor.slice(11, 16) : '09:00'
                setScheduledFor(`${y}-${pad(m)}-${pad(d)}T${time}`)
              }}
            />
            <input
              id="schedule-when"
              type="datetime-local"
              value={scheduledFor}
              onChange={(e) => setScheduledFor(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border bg-transparent text-sm"
              style={{ borderColor: 'var(--border-bright, rgba(255,255,255,0.14))', color: 'var(--text, #F5F5F7)' }}
            />
            <p className="text-[11px] mt-1" style={{ color: 'var(--text-faint, rgba(255,255,255,0.5))' }}>
              Times are in your local timezone ({tzAbbrev()}). Must be at least 1 minute in the future.
            </p>
          </div>

          {/* Draft-flip toggle — only relevant for fresh-post mode. In
              cascade-only mode the post is ALREADY live, so there's
              nothing to delay; only the social cascade is queued. */}
          {!cascadeOnly && (
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={draftFlip}
                onChange={(e) => setDraftFlip(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded accent-[#7C3AED]"
              />
              <div>
                <p className="text-sm font-medium">Save as draft until then so I can edit before it goes live</p>
                <p className="text-[12px]" style={{ color: 'var(--text-faint, rgba(255,255,255,0.5))' }}>
                  {draftFlip
                    ? 'WordPress holds the post as a draft. MVP flips it to publish at the chosen time.'
                    : 'WordPress holds the post as scheduled (status=future) and publishes it natively at the chosen time. Most reliable.'}
                </p>
              </div>
            </label>
          )}
          {cascadeOnly && (
            <div className="rounded-lg border border-[#7C3AED]/30 bg-[#7C3AED]/5 p-3 text-xs">
              <p className="font-medium" style={{ color: 'var(--text, #F5F5F7)' }}>This post is already live.</p>
              <p style={{ color: 'var(--text-faint, rgba(255,255,255,0.6))' }}>Only the social cascade gets queued: no generation, no WP status change.</p>
            </div>
          )}

          {/* Social cascade */}
          <div>
            <p className="text-sm font-medium mb-2">Push to socials when it goes live</p>
            <div className="grid grid-cols-2 gap-2">
              {CHANNEL_OPTIONS.map((opt) => {
                const isConnected = connectedChannels.has(opt.key)
                const allowedByTier = tierAllowsSocial(userTier, opt.key)
                const usable = isConnected && allowedByTier
                const isChecked = selectedChannels.has(opt.key)
                // Connected but the plan doesn't include it → show which tier
                // unlocks it + a one-click upgrade, instead of hiding it.
                const tierLocked = isConnected && !allowedByTier
                const need = tierLocked ? minTierForSocial(opt.key) : null
                const needLabel = need ? tierLabel(need) : 'a paid plan'
                return (
                  <label
                    key={opt.key}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg border transition-colors ${usable ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'}`}
                    style={{
                      borderColor: isChecked && usable ? 'rgb(var(--brand-rgb))' : 'var(--border, rgba(255,255,255,0.08))',
                      backgroundColor: isChecked && usable ? 'rgb(var(--brand-rgb) / 0.10)' : 'transparent',
                    }}
                    title={
                      usable ? ''
                        : tierLocked ? `${opt.label} scheduling is a ${needLabel} feature.`
                          : 'Connect this channel in Setup → Connect Socials to enable scheduling'
                    }
                  >
                    <input
                      type="checkbox"
                      checked={isChecked && usable}
                      disabled={!usable}
                      onChange={(e) => {
                        setSelectedChannels((prev) => {
                          const next = new Set(prev)
                          if (e.target.checked) next.add(opt.key)
                          else next.delete(opt.key)
                          return next
                        })
                      }}
                      className="w-3.5 h-3.5 rounded accent-[#7C3AED]"
                    />
                    <span className="text-sm">{opt.label}</span>
                    {tierLocked ? (
                      <a
                        href="/pricing"
                        onClick={(e) => e.stopPropagation()}
                        className="ml-auto text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-[#7C3AED]/15 text-[#7C3AED] hover:bg-[#7C3AED]/25 whitespace-nowrap"
                        title={`Upgrade to ${needLabel} to schedule ${opt.label}`}
                      >
                        {needLabel} · Upgrade →
                      </a>
                    ) : !isConnected ? (
                      <span className="ml-auto text-[10px] opacity-70">Connect to use</span>
                    ) : null}
                  </label>
                )
              })}
            </div>
            {/* Facebook-only affiliate CTA opt-in (mirrors immediate publish). */}
            {selectedChannels.has('facebook') && (
              <label className="flex items-start gap-2 mt-2 px-3 py-2 rounded-lg border cursor-pointer" style={{ borderColor: 'rgb(var(--brand-rgb) / 0.30)', backgroundColor: 'rgb(var(--brand-rgb) / 0.06)' }}>
                <input type="checkbox" checked={includeFbAffiliate} onChange={e => setIncludeFbAffiliate(e.target.checked)} className="w-3.5 h-3.5 rounded accent-[#7C3AED] mt-0.5" />
                <span>
                  <span className="block text-sm">Also add my affiliate link to Facebook</span>
                  <span className="block text-[11px]" style={{ color: 'var(--text-faint, rgba(255,255,255,0.5))' }}>Leads the caption with your product link + disclaimer. Only added when the post has a product link.</span>
                  <span className="block text-[11px] mt-1" style={{ color: 'var(--text-faint, rgba(255,255,255,0.5))' }}>✓ Allowed on your own Page (list it in your Amazon Associates account). Just never boost or run paid ads on posts with the link.</span>
                </span>
              </label>
            )}
          </div>

          {/* Summary */}
          {summary && (
            <div className="rounded-lg border p-3 text-sm" style={{ borderColor: 'var(--border, rgba(255,255,255,0.08))', backgroundColor: 'var(--surface, rgba(255,255,255,0.03))' }}>
              <p>
                <span className="font-semibold">Goes live:</span> {summary.dt}
              </p>
              <p className="mt-1">
                <span className="font-semibold">Then pushes to:</span>{' '}
                <span className={selectedChannels.size === 0 ? 'opacity-60' : ''}>{summary.list}</span>
              </p>
            </div>
          )}
        </div>

        {/* Per-channel timing panel — toggled from the footer button. Sits
            directly above the footer so it reads as one unit with its toggle.
            Own scroll cap so many channels don't push the footer off-screen. */}
        {showAdvanced && (
          <div className="px-5 py-3 border-t shrink-0 max-h-44 overflow-y-auto space-y-2" style={{ borderColor: 'var(--border, rgba(255,255,255,0.08))', backgroundColor: 'var(--surface, rgba(255,255,255,0.03))' }}>
            <p className="text-[11px]" style={{ color: 'var(--text-faint, rgba(255,255,255,0.5))' }}>
              Minutes after the blog goes live that each channel fires. Default {DEFAULT_SOCIAL_OFFSETS_MIN.linkedin} min for all socials.
            </p>
            {selectedChannels.size === 0 && (
              <p className="text-[11px]" style={{ color: 'var(--text-faint, rgba(255,255,255,0.5))' }}>Pick at least one channel above to set its timing.</p>
            )}
            {CHANNEL_OPTIONS.map((opt) => {
              if (!selectedChannels.has(opt.key)) return null
              const value = offsetOverrides[opt.key] ?? DEFAULT_SOCIAL_OFFSETS_MIN[opt.key]
              return (
                <div key={opt.key} className="flex items-center gap-2">
                  <span className="text-sm w-28">{opt.label}</span>
                  <input
                    type="number"
                    min={0}
                    max={1440}
                    value={value}
                    onChange={(e) => {
                      const n = parseInt(e.target.value, 10)
                      setOffsetOverrides((prev) => ({ ...prev, [opt.key]: isNaN(n) ? 0 : n }))
                    }}
                    className="w-20 px-2 py-1 rounded border bg-transparent text-sm"
                    style={{ borderColor: 'var(--border-bright, rgba(255,255,255,0.14))', color: 'var(--text, #F5F5F7)' }}
                  />
                  <span className="text-xs opacity-70">min</span>
                </div>
              )
            })}
          </div>
        )}

        <div className="p-5 border-t flex items-center justify-between gap-2 shrink-0" style={{ borderColor: 'var(--border, rgba(255,255,255,0.08))' }}>
          {/* Prominent entry point to the per-channel timing panel (was a small
              dotted-text link buried in the body). Sits left of Schedule. */}
          <button
            type="button"
            onClick={() => setShowAdvanced(s => !s)}
            disabled={submitting}
            title="Set how many minutes after the blog goes live each social fires"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium border transition-colors disabled:opacity-40"
            style={{
              borderColor: showAdvanced ? 'rgb(var(--brand-rgb))' : 'var(--border-bright, rgba(255,255,255,0.14))',
              backgroundColor: showAdvanced ? 'rgb(var(--brand-rgb) / 0.10)' : 'transparent',
              color: 'var(--text, #F5F5F7)',
            }}
          >
            <SlidersHorizontal size={14} />
            {showAdvanced ? 'Hide timing' : 'Per-channel timing'}
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              disabled={submitting}
              className="px-3 py-2 rounded-lg text-sm font-medium opacity-80 hover:opacity-100 disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              onClick={handleSubmit}
              disabled={submitting}
              className="px-4 py-2 rounded-lg text-sm font-semibold inline-flex items-center gap-2 bg-gradient-to-r from-[#7C3AED] to-[#5856D6] text-white shadow-md hover:shadow-lg transition-shadow disabled:opacity-60"
            >
              {submitting ? <Loader2 size={14} className="animate-spin" /> : <Calendar size={14} />}
              {submitting ? 'Scheduling…' : 'Schedule'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
