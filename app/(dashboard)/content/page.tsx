'use client'
// Cache-bust: force Vercel to re-emit this page's client-reference manifest
// entry after a new client component entered its import graph (a stale build
// cache dropped content/page.tsx#default from the manifest → RSC render error).

import { pickHashtags } from '@/lib/hashtag-engine'
import { IG_SPREAD_WORDS } from '@/lib/ig-pace'
import { isQueuedNote, queuedWords } from '@/lib/facebook-queue-words'
import { canUsePreview } from '@/lib/labs-preview'
import { useState, useEffect, useCallback, useRef, useMemo, memo, Suspense } from 'react'
import { toast } from 'sonner'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { createBrowserClient } from '@/lib/supabase/client'
import PageHero from '@/components/layout/PageHero'
import { ContentGuide } from '@/components/guide/tool-guides'
import { useConfirm } from '@/components/ui/useConfirm'
import { useModalA11y } from '@/components/ui/useModalA11y'
import { CapBannerHost, dispatchCapReached } from '@/components/CapReachedBanner'
import { SOCIAL_CAP } from '@/lib/social-cap'
import { tierAllowsSocial, type Tier } from '@/lib/tier'
import type { SchedulableSocial } from '@/lib/schedule-types'
import { SocialPill } from '@/components/content/SocialPill'
import { OrphanPostShare, OrphanShareWithBrand } from '@/components/content/OrphanPostShare'
import { ManualEdit } from '@/components/content/ManualEdit'
import { HeldPosts } from '@/components/content/HeldPosts'
import { PostUpdates } from '@/components/content/PostUpdates'
import { ChangeThumbnailButton } from '@/components/content/ChangeThumbnailButton'
import { ArtDirectorThumbnailButton } from '@/components/content/ArtDirectorThumbnailButton'
import { RewriteFeedbackModal } from '@/components/content/RewriteFeedbackModal'
import { errText } from '@/lib/err-text'
import { nudgeGeniuslinkAfterPublish } from '@/lib/geniuslink-nudge'
import { formatScheduleTime } from '@/lib/format-schedule'
import { generateBlogRequest } from '@/lib/blog-generate-client'
import { GenerateButton } from '@/components/content/GenerateButton'
import { SitePicker } from '@/components/SitePicker'
import { InfoTip } from '@/components/ui/InfoTip'
import { InstagramPublishModal } from '@/components/content/InstagramPublishModal'
import ShareWithBrandModal from '@/components/content/ShareWithBrandModal'
import BrandRecapSettingsModal from '@/components/content/BrandRecapSettingsModal'
import AutoPilotModal from '@/components/content/AutoPilotModal'
import SocialLinkModeModal from '@/components/content/SocialLinkModeModal'
import { renderThumbnailOverlay, pickWeightedStyleIndex } from '@/lib/thumbnail-overlay'
import { effectiveTier } from '@/lib/view-as'
import { metaEnabled } from '@/lib/feature-flags'
import {
  Youtube, Wand2, ExternalLink, CheckCircle, AlertCircle,
  RefreshCw, Loader2, ChevronRight, Sparkles, X, Facebook, Pin, MessageCircle, Save, Upload, Search, Calendar, Handshake, ImagePlus, Link2, Tags, Wrench, Pencil, Rocket, Send, FileText,
} from 'lucide-react'
import { useLook, useSection } from '@/components/layout/shell-nav-context'
import type { PinPreviewData } from '@/components/PinterestPreviewModal'
import { amazonProductUrlRegex, ASIN_PATH_SEGMENTS } from '@/lib/asin'
import MadeBefore from '@/components/product/MadeBefore'
import { TealArt } from '@/components/layout/teal-ui'
import { bannerFor } from '@/lib/banner-art'

// COST CONTROL (2026-06-12): master switch for every multi-video bulk
// GENERATION action (bulk generate, bulk schedule, bulk rewrite). Off by
// default — an unattended bulk run was the single biggest Anthropic cost
// (the overnight-$60 spike). Bulk DELETE and bulk CATEGORY stay on (no AI
// cost). Set to true to bring the bulk generation buttons back.
const BULK_GENERATION_ENABLED = false

// Audit perf fix 2026-06-06: lazy-load the vertical-direct modals just
// like the other rarely-opened modals. They include ShortVideoUpload
// (tus client, file upload) and bring ~30-50KB into the initial bundle
// for every Library user even when no one clicks a vertical row.
const TikTokDirectModal = dynamic(
  () => import('@/components/TikTokDirectModal').then(m => ({ default: m.TikTokDirectModal })),
  { ssr: false },
)
// Clip Factory in a popup — the same "plan moments → render (captions / split
// screen) → CTA overlay → post to TikTok" flow as the standalone Shorts Studio,
// opened inline from the TikTok social pill so creators never bounce to a
// separate upload page and get confused. Client-only, only loads on click.
const ShortsStudioModal = dynamic(
  () => import('@/components/content/ShortsStudioModal').then(m => ({ default: m.ShortsStudioModal })),
  { ssr: false },
)
// From-link generator — create a post from a product link/ASIN, no video.
const FromLinkModal = dynamic(
  () => import('@/components/content/FromLinkModal').then(m => ({ default: m.FromLinkModal })),
  { ssr: false },
)
const InstagramDirectModal = dynamic(
  () => import('@/components/InstagramDirectModal').then(m => ({ default: m.InstagramDirectModal })),
  { ssr: false },
)
// Reel COVER-frame picker (Alejandro's ask) — scrub the 9:16 render, pick a still,
// saved as ig_cover_offset_ms and passed as thumb_offset at publish. Client-only
// via next/dynamic so it stays out of the server bundle (a static import of this
// client component previously broke the /content page's Vercel packaging).
const InstagramCoverModal = dynamic(
  () => import('@/components/content/InstagramCoverModal'),
  { ssr: false },
)
// Interaction-gated modals are code-split (next/dynamic, client-only) so they
// stay out of the heavy content-page initial bundle and only load when opened.
const PinterestPreviewModal = dynamic(
  () => import('@/components/PinterestPreviewModal').then(m => ({ default: m.PinterestPreviewModal })),
  { ssr: false },
)
const SocialPreviewModal = dynamic(
  () => import('@/components/content/SocialPreviewModal').then(m => ({ default: m.SocialPreviewModal })),
  { ssr: false },
)
const BulkScheduleModal = dynamic(
  () => import('@/components/content/BulkScheduleModal').then(m => ({ default: m.BulkScheduleModal })),
  { ssr: false },
)
// Bulk-schedule the GENERATION + cascade for N ungenerated videos — the
// content-calendar use case. Different from BulkScheduleModal (which
// queues social pushes for already-live posts).
const BulkScheduleVideosModal = dynamic(
  () => import('@/components/content/BulkScheduleVideosModal'),
  { ssr: false },
)
// ScheduleModal — single-row schedule (blog publish + social cascade).
// Lazy-loaded for the same reason as the other modals: keep the heavy
// content page initial JS lean.
const ScheduleModal = dynamic(
  () => import('@/components/content/ScheduleModal'),
  { ssr: false },
)

// BlogEditModal — edit a scheduled/published post's title + body inside MVP
// (saves to blog_posts + re-pushes to WordPress). Lazy-loaded like the others.
const BlogEditModal = dynamic(
  () => import('@/components/content/BlogEditModal'),
  { ssr: false },
)

// ScheduleEditModal — change a scheduled post's date/time + add/remove social
// platforms (no regeneration). Lazy-loaded like the others.
const ScheduleEditModal = dynamic(
  () => import('@/components/content/ScheduleEditModal'),
  { ssr: false },
)

// Shape returned by /api/blog/scheduled-list — flat enough that we don't
// need a separate type module.
//
// `kind` differentiates 'social' rows (a queued push to a specific
// platform) from 'blog_publish' rows (a queued draft-flip on the
// underlying WP post — only present in draft-flip schedule mode).
// `platform` is REQUIRED for kind='social' and null for 'blog_publish'.
// `parent_id` links a social child to its parent blog_publish row so
// the UI can group cascades visually + cascade-cancel.
interface ScheduledItem {
  id: string
  blog_post_id: string
  kind: 'social' | 'blog_publish'
  parent_id: string | null
  platform: 'facebook' | 'threads' | 'twitter' | 'linkedin' | 'bluesky' | 'telegram' | 'tiktok' | 'instagram' | null
  scheduled_at: string
  body_text: string
  /** 'overdue' is not a scheduled_posts status. It means WordPress still holds
   *  this post unpublished after its scheduled time, which MVP used to treat as
   *  proof it had published. See the overdue block in /api/blog/scheduled-list. */
  status: 'pending' | 'processing' | 'completed' | 'failed' | 'cancelled' | 'overdue'
  /** The status WordPress reports for an overdue post, usually 'future'. */
  wpStatus?: string | null
  attempts: number
  error_message: string | null
  external_id: string | null
  created_at: string
  blog_posts?: { title: string | null; wordpress_url: string | null } | null
  /** Set on vertical Short-direct rows (no blog post) — gives them a title. */
  video_id?: string | null
  youtube_videos?: { title: string | null } | null
  /** True for a synthesized "scheduled blog post" entry (wp-native schedule,
   *  no scheduled_posts row). View-only here — managed from Video to Blog. */
  synthetic?: boolean
  /** On a blog_publish row: current per-channel captions for queued socials,
   *  so the Edit-schedule modal can pre-fill each platform's copy. */
  cascadeBodies?: Record<string, string>
  /** On a blog_publish row: the social platforms queued to cascade after the
   *  post publishes. Summarized as chips on the card. */
  cascade?: string[]
  /** On a synthetic blog_publish row: the part of `cascade` with a pending
   *  row. A ticked platform missing here was never queued (not connected). */
  queued?: string[]
}

// ── Readiness gate ────────────────────────────────────────────────────────────
interface ReadinessCheck {
  brandReady: boolean
  wpReady: boolean
  videosReady: boolean
}

/**
 * Small paginator used by the Posts tab to chunk the Recent + Older
 * lists into 20-card pages. Renders Prev / Next + a compact page-number
 * strip that elides the middle when there are many pages — "1 · 2 3 4 5
 * · 12" — so the bar stays one row even on small libraries that have
 * grown past ~10 pages.
 *
 * Pure UI — no data fetching. The parent owns page state.
 * 2026-06-07.
 */
function Pagination({ page, totalPages, onChange }: { page: number; totalPages: number; onChange: (p: number) => void }) {
  if (totalPages <= 1) return null
  // Build the list of page numbers to actually render. Always show
  // first + last; show 2 neighbors around the current page; insert
  // "…" gaps where we skip.
  const visible: Array<number | 'gap'> = []
  for (let i = 1; i <= totalPages; i++) {
    if (i === 1 || i === totalPages || (i >= page - 2 && i <= page + 2)) {
      visible.push(i)
    } else if (visible[visible.length - 1] !== 'gap') {
      visible.push('gap')
    }
  }
  const btn = 'min-w-[28px] h-7 px-2 rounded-md text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed'
  return (
    <div className="flex items-center justify-center gap-1 py-2 mt-1 select-none">
      <button
        type="button"
        onClick={() => onChange(page - 1)}
        disabled={page <= 1}
        aria-label="Previous page"
        className={`${btn} border border-gray-200 dark:border-white/10 hover:border-[#7C3AED]/40 hover:text-[#7C3AED] text-[#1d1d1f] dark:text-[#f5f5f7]`}
      >
        ← Prev
      </button>
      {visible.map((p, i) =>
        p === 'gap' ? (
          <span key={`gap-${i}`} className="px-1 text-xs text-[#86868b]">…</span>
        ) : (
          <button
            key={p}
            type="button"
            onClick={() => onChange(p)}
            aria-current={p === page ? 'page' : undefined}
            className={`${btn} ${p === page
              ? 'bg-[#7C3AED] text-white border border-[#7C3AED]'
              : 'border border-gray-200 dark:border-white/10 hover:border-[#7C3AED]/40 hover:text-[#7C3AED] text-[#1d1d1f] dark:text-[#f5f5f7]'
            }`}
          >
            {p}
          </button>
        ),
      )}
      <button
        type="button"
        onClick={() => onChange(page + 1)}
        disabled={page >= totalPages}
        aria-label="Next page"
        className={`${btn} border border-gray-200 dark:border-white/10 hover:border-[#7C3AED]/40 hover:text-[#7C3AED] text-[#1d1d1f] dark:text-[#f5f5f7]`}
      >
        Next →
      </button>
    </div>
  )
}

function SetupGate({ checks }: { checks: ReadinessCheck }) {
  return (
    <div className="max-w-lg">
      <div className="card p-7">
        <div className="w-12 h-12 rounded-full bg-[#ff9500]/10 flex items-center justify-center mb-4">
          <AlertCircle size={22} className="text-[#ff9500]" />
        </div>
        <h2 className="text-lg font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-1">Finish setup to generate posts</h2>
        <p className="text-sm text-[#6e6e73] dark:text-[#ebebf0] mb-6">Complete these steps before your first blog post.</p>
        <div className="flex flex-col gap-3">
          <GateItem done={checks.brandReady} label="Brand profile" desc="Set your brand name, niche, tone, and writing sample" href="/brand" />
          <GateItem done={checks.wpReady} label="WordPress connected" desc="Connect your WordPress site in Setup" href="/setup" />
          <GateItem done={checks.videosReady} label="YouTube videos synced" desc="Videos will sync automatically once your channel is linked" href="/setup" />
        </div>
      </div>
    </div>
  )
}

function GateItem({ done, label, desc, href }: { done: boolean; label: string; desc: string; href: string }) {
  return (
    <a href={done ? '#' : href} className={`flex items-center gap-4 p-4 rounded-xl border transition-colors ${done ? 'bg-[#34c759]/5 border-[#34c759]/20 cursor-default' : 'bg-white dark:bg-[#1c1c1e] border-gray-200 dark:border-white/10 hover:border-[#7C3AED]/40'}`}>
      <div className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 ${done ? 'bg-[#34c759]' : 'bg-gray-100'}`}>
        {done ? <CheckCircle size={15} className="text-white" /> : <ChevronRight size={13} className="text-[#86868b] dark:text-[#8e8e93]" />}
      </div>
      <div className="flex-1 min-w-0">
        <p className={`text-sm font-medium ${done ? 'text-[#34c759]' : 'text-[#1d1d1f] dark:text-[#f5f5f7]'}`}>{label}</p>
        <p className="text-xs text-[#86868b] dark:text-[#8e8e93] mt-0.5">{desc}</p>
      </div>
    </a>
  )
}

// Master list of available categories — mirrors the NICHES constant on the
// Brand page. Kept in sync manually; if you add one there, add it here.
// User's brand-niche subset is visually emphasized in the dropdown.
const ALL_CATEGORIES = [
  'Home & Kitchen', 'Electronics & Tech', 'Outdoor & Sports', 'Beauty & Personal Care',
  'Health & Wellness', 'Pet Supplies', 'Tools & Home Improvement', 'Toys & Games',
  'Books & Education', 'Fashion & Apparel', 'Garden & Outdoors', 'Automotive',
  'Baby & Kids', 'Office & Productivity', 'Food & Grocery', 'Travel & Luggage',
  'Arts & Crafts', 'Musical Instruments', 'Software & Apps', 'Finance & Investing',
] as const

// errText moved to lib/err-text.ts (2026-06-07).

/**
 * The link to open when the user clicks "Visit Link or Product".
 *
 * Reads the video's metadata and returns the FIRST real affiliate /
 * product link the creator is talking about, in priority order:
 *   1. First Geniuslink (geni.us) in the description — the creator's own.
 *   2. First Amazon short link (amzn.to) in the description.
 *   3. First full Amazon product URL (/dp/ or /gp/product/) in the
 *      description.
 *   4. The product_url the generate route already resolved + persisted.
 *   5. A bare Amazon /dp link derived from an ASIN in the title/desc
 *      (B0-prefixed to avoid matching random 10-char words).
 * Returns null when nothing product-like is found (general videos).
 */
function deriveProductUrl(video: Record<string, unknown>): string | null {
  const desc = (video.description as string) || ''
  const title = (video.title as string) || ''
  // Trim trailing punctuation/brackets the regex may grab off a URL.
  const clean = (u: string) => u.replace(/[.,;:)\]>"']+$/, '')

  const patterns = [
    /https?:\/\/(?:www\.)?geni\.us\/[^\s)>\]"']+/i,
    /https?:\/\/(?:www\.)?amzn\.to\/[^\s)>\]"']+/i,
    amazonProductUrlRegex('i'),
  ]
  for (const re of patterns) {
    const m = desc.match(re)
    if (m) return clean(m[0])
  }

  // Fall back to the product_url the generate route persisted — but NOT if it
  // is a tip jar / social / link-hub URL. Older posts could store a "Buy Me a
  // Coffee" link here (the resolver used to pick the first description URL),
  // which would otherwise send readers to a coffee donation page.
  const NON_PRODUCT = /(youtu\.?be|youtube\.com|instagram\.com|tiktok\.com|facebook\.com|fb\.com|twitter\.com|x\.com|linktr\.ee|linkedin\.com|pinterest\.|threads\.net|bsky\.|t\.me|discord\.|patreon\.|paypal\.|buymeacoffee\.com|buymeacoff\.ee|ko-?fi\.com|gofundme\.com|cash\.app|venmo\.com|streamlabs\.com|streamelements\.com)/i
  const stored = (video.product_url as string | null)?.trim()
  if (stored && !NON_PRODUCT.test(stored)) return stored

  const asin =
    desc.toUpperCase().match(/\/(?:DP|GP\/PRODUCT)\/([A-Z0-9]{10})/)?.[1] ||
    title.toUpperCase().match(/\b(B0[A-Z0-9]{8})\b/)?.[1] ||
    desc.toUpperCase().match(/\b(B0[A-Z0-9]{8})\b/)?.[1] ||
    null
  return asin ? `https://www.amazon.com/dp/${asin}` : null
}

/**
 * Optional per-video product reference photo. When set, the blog in-body
 * image generator (and IG image, later) uses it as the Kontext reference
 * so the rendered product matches the real thing — more reliable than
 * scraping Amazon. Uploads to the product-images bucket (migration 051)
 * at {user_id}/{videoId}.{ext} and persists the URL on youtube_videos.
 */
function ProductPhotoUpload({ videoId, initialUrl }: { videoId: string; initialUrl: string | null }) {
  const supabase = createBrowserClient()
  const [url, setUrl] = useState<string | null>(initialUrl)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  async function handleFile(file: File) {
    if (!file.type.startsWith('image/')) { setErr('Pick an image file'); return }
    if (file.size > 10 * 1024 * 1024) { setErr('Max 10 MB'); return }
    setBusy(true); setErr(null)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('Not signed in')
      const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg'
      const path = `${user.id}/${videoId}.${ext}`
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: upErr } = await (supabase.storage as any).from('product-images').upload(path, file, {
        cacheControl: '3600', upsert: true, contentType: file.type || 'image/jpeg',
      })
      if (upErr) throw new Error(upErr.message || 'Upload failed')
      const { data: urlData } = supabase.storage.from('product-images').getPublicUrl(path)
      // Cache-bust so a replaced photo (same path) refreshes in the UI.
      const publicUrl = `${urlData.publicUrl}?v=${Date.now()}`
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: updErr } = await supabase.from('youtube_videos').update({ product_image_url: publicUrl }).eq('id', videoId)
      if (updErr) throw new Error(updErr.message || 'Save failed')
      setUrl(publicUrl)
    } catch (e) {
      setErr(errText(e) || 'Upload failed')
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    setBusy(true); setErr(null)
    try {
      // Supabase reports a refused write in `error`, it does not throw: without
      // this check the photo vanished here and stayed on the video.
      const { error: updErr } = await supabase.from('youtube_videos').update({ product_image_url: null }).eq('id', videoId)
      if (updErr) throw new Error(updErr.message || 'Remove failed')
      setUrl(null)
    } catch (e) {
      setErr(errText(e) || 'Remove failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex items-center gap-1.5">
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = '' }}
      />
      {url ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt="Product reference" className="w-7 h-7 rounded object-cover border border-gray-200 dark:border-white/10" />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
            title="Replace the product photo MVP uses to render the exact product"
            className="inline-flex items-center gap-2 h-8 px-3 text-xs font-medium rounded-lg text-white whitespace-nowrap bg-[#FF2D78] hover:bg-[#ff4790] hover:shadow-md transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {busy ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
            Replace photo
          </button>
          <Button variant="ghost" size="sm" onClick={remove} disabled={busy} className="text-[11px] text-[#86868b] hover:text-[#ff3b30] hover:bg-transparent">
            Remove
          </Button>
        </>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          title="Upload a clean product photo so MVP builds an exact representation of the product"
          className="inline-flex items-center gap-2 h-8 px-3 text-xs font-medium rounded-lg text-white whitespace-nowrap bg-[#FF2D78] hover:bg-[#ff4790] hover:shadow-md transition-all disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {busy ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
          Upload product photo
        </button>
      )}
      {err && <span className="text-[10px] text-[#ff3b30]">{err}</span>}
    </div>
  )
}

/**
 * Optional per-video blog hero (featured image) upload, shown next to
 * "Generate post".
 *
 * Why this exists: by default MVP uses the YouTube video's thumbnail as the
 * blog post's main hero/featured image. Some creators want a different,
 * purpose-made thumbnail for the article page — this lets them upload one.
 *
 * Important: the hero is the post's featured image ONLY. It is never inserted
 * into the article body, because the post already embeds the YouTube video at
 * the top — repeating the same image inline would be a duplicate. Without an
 * upload, the YT thumbnail plays that exact role (hero only, not in-body).
 *
 * Uploads to the product-images bucket (migration 051) at
 * {user_id}/{videoId}-blogthumb.{ext} and persists the URL on
 * youtube_videos.blog_thumbnail_url. blog/generate prefers it over the YT
 * thumbnail when setting the WP featured_media.
 */
function BlogThumbUpload({ videoId, initialUrl }: { videoId: string; initialUrl: string | null }) {
  const supabase = createBrowserClient()
  const [url, setUrl] = useState<string | null>(initialUrl)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  async function handleFile(file: File) {
    if (!file.type.startsWith('image/')) { setErr('Pick an image file'); return }
    if (file.size > 10 * 1024 * 1024) { setErr('Max 10 MB'); return }
    setBusy(true); setErr(null)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('Not signed in')
      const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg'
      const path = `${user.id}/${videoId}-blogthumb.${ext}`
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: upErr } = await (supabase.storage as any).from('product-images').upload(path, file, {
        cacheControl: '3600', upsert: true, contentType: file.type || 'image/jpeg',
      })
      if (upErr) throw new Error(upErr.message || 'Upload failed')
      const { data: urlData } = supabase.storage.from('product-images').getPublicUrl(path)
      const publicUrl = `${urlData.publicUrl}?v=${Date.now()}`
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: updErr } = await supabase.from('youtube_videos').update({ blog_thumbnail_url: publicUrl } as any).eq('id', videoId)
      if (updErr) throw new Error(updErr.message || 'Save failed')
      setUrl(publicUrl)
    } catch (e) {
      setErr(errText(e) || 'Upload failed')
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    setBusy(true); setErr(null)
    try {
      // A refused write comes back in `error`, not as a throw (see above).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: updErr } = await supabase.from('youtube_videos').update({ blog_thumbnail_url: null } as any).eq('id', videoId)
      if (updErr) throw new Error(updErr.message || 'Remove failed')
      setUrl(null)
    } catch (e) {
      setErr(errText(e) || 'Remove failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = '' }}
      />
      {url ? (
        <span className="inline-flex items-center gap-1.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt="Blog thumbnail" className="w-7 h-7 rounded object-cover border border-gray-200 dark:border-white/10" />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
            title="Replace the custom thumbnail used as this post's main hero image"
            className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg border border-gray-300 dark:border-white/15 text-[#1d1d1f] dark:text-white/80 hover:bg-gray-50 dark:hover:bg-white/5 whitespace-nowrap transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {busy ? <Loader2 size={12} className="animate-spin" /> : <ImagePlus size={12} />}
            Replace blog thumbnail
          </button>
          <Button variant="ghost" size="sm" onClick={remove} disabled={busy} className="text-[11px] text-[#86868b] hover:text-[#ff3b30] hover:bg-transparent">
            Remove
          </Button>
        </span>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          title="Optional. Upload a custom thumbnail for the blog post's main hero image. If you skip this, the YouTube video's thumbnail is used as the hero, and only the hero (it's never repeated inside the article, since the video is already embedded there)."
          className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg border border-gray-300 dark:border-white/15 text-[#1d1d1f] dark:text-white/80 hover:bg-gray-50 dark:hover:bg-white/5 whitespace-nowrap transition-all disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {busy ? <Loader2 size={12} className="animate-spin" /> : <ImagePlus size={12} />}
          Upload My Own Blog Thumbnail
        </button>
      )}
      {/* Explainer lives in a hover "i" now (2026 redesign) so the card stays
          clean instead of carrying a full-width paragraph. */}
      <InfoTip>
        <span className="font-semibold">Blog thumbnail.</span>{' '}
        {url
          ? 'Your uploaded image is this post’s hero. The YouTube video stays embedded inside the article.'
          : 'Optional. If you don’t upload one, the YouTube video’s image is used as this post’s hero. Hero only, never repeated inside the article, since the video is already embedded there.'}
      </InfoTip>
      {err && <span className="basis-full text-[10px] text-[#ff3b30]">{err}</span>}
    </>
  )
}

/**
 * Per-video category dropdown shown next to "Generate post".
 *
 * Before publish: writes to youtube_videos.selected_category so the next
 * generate honors it (overrides the AI's category pick).
 * After publish: same write, plus pushes the new category to WordPress on
 * the existing post via /api/blog/update-category.
 *
 * Saving is debounced/auto on change — no separate save button. We surface
 * a tiny inline status (✓ Saved / Error) for trust.
 */
function CategoryPicker({
  videoId,
  initial,
  brandNiches,
  customCategories,
  onCustomCategoryAdded,
  hasPublishedPost,
}: {
  videoId: string
  initial: string | null
  brandNiches: string[]
  customCategories: string[]
  onCustomCategoryAdded: (next: string[]) => void
  hasPublishedPost: boolean
}) {
  const [value, setValue] = useState<string>(initial ?? '')
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const ADD_NEW = '__add_new__'

  // Brand-niche set lookups for fast highlighting
  const brandNicheSet = new Set(brandNiches.map(n => n.toLowerCase()))
  const customSet = new Set(customCategories.map(c => c.toLowerCase()))

  // Group options: brand niches → custom categories → remaining master niches
  const userNiches = ALL_CATEGORIES.filter(c => brandNicheSet.has(c.toLowerCase()))
  const otherNiches = ALL_CATEGORIES.filter(c => !brandNicheSet.has(c.toLowerCase()) && !customSet.has(c.toLowerCase()))

  async function save(next: string) {
    setValue(next)
    setStatus('saving')
    setErrorMsg(null)
    try {
      const res = await fetch('/api/blog/update-category', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoId, category: next || null }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Save failed')
      setStatus('saved')
      setTimeout(() => setStatus('idle'), 2000)
      if (data.warning) setErrorMsg(data.warning) // partial success (WP push failed)
    } catch (err) {
      setStatus('error')
      setErrorMsg(err instanceof Error ? err.message : 'Save failed')
    }
  }

  /** Prompt the user for a new category name → save to brand_profiles → assign. */
  async function addCustomCategory() {
    const name = window.prompt('Add a new category (e.g. "Smart Home Locks"):')?.trim()
    if (!name) return
    setStatus('saving')
    setErrorMsg(null)
    try {
      const res = await fetch('/api/brand/add-category', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: name }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed to add category')
      onCustomCategoryAdded((data.customCategories as string[]) ?? customCategories)
      // Auto-select the newly added (or existing) category for this video
      await save(name)
      if (data.warning) setErrorMsg(data.warning)
    } catch (err) {
      setStatus('error')
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add category')
    }
  }

  function handleChange(next: string) {
    if (next === ADD_NEW) {
      // Reset the visible select to current value, then trigger the prompt
      addCustomCategory()
      return
    }
    save(next)
  }

  return (
    <div className="inline-flex items-center gap-1.5">
      <select
        value={value}
        onChange={e => handleChange(e.target.value)}
        className="text-xs px-2 py-1.5 rounded-lg bg-white dark:bg-[#1c1c1e] border border-gray-200 dark:border-white/10 text-[#1d1d1f] dark:text-[#f5f5f7] hover:border-gray-300 dark:hover:border-white/20 focus:border-[#7C3AED] focus:outline-none max-w-[180px]"
        title={hasPublishedPost ? 'Change the category on this published post' : 'Pick a category before generating'}
      >
        <option value="">Category</option>
        {userNiches.length > 0 && (
          <optgroup label="Your brand niches">
            {userNiches.map(c => <option key={c} value={c}>{c}</option>)}
          </optgroup>
        )}
        {customCategories.length > 0 && (
          <optgroup label="Your custom categories">
            {customCategories.map(c => <option key={c} value={c}>{c}</option>)}
          </optgroup>
        )}
        {otherNiches.length > 0 && (
          <optgroup label="Other categories">
            {otherNiches.map(c => <option key={c} value={c}>{c}</option>)}
          </optgroup>
        )}
        <option value={ADD_NEW}>+ Add new category…</option>
      </select>
      {status === 'saving' && <Loader2 size={11} className="animate-spin text-[#86868b]" />}
      {status === 'saved' && !errorMsg && <CheckCircle size={11} className="text-[#34c759]" />}
      {status === 'error' && errorMsg && (
        <span className="text-[10px] text-[#ff3b30] max-w-[160px] truncate" title={errorMsg}>
          ⚠ {errorMsg}
        </span>
      )}
      {errorMsg && status !== 'error' && (
        <span className="text-[10px] text-[#ff9500] max-w-[160px] truncate" title={errorMsg}>
          ⚠
        </span>
      )}
    </div>
  )
}

/**
 * Per-video brand tags/keywords input, shown next to the Category dropdown.
 * Chip-style: type a tag and press Enter (or comma) — it becomes a visible,
 * removable chip and saves instantly to youtube_videos.brand_tags. Up to 5;
 * the next generate inserts them VERBATIM at the very top of the article.
 * (Stored as the same comma-joined string as before, so the API + generate
 * pipeline are untouched.)
 */
function BrandTagsInput({ videoId, initial }: { videoId: string; initial: string | null }) {
  const MAX_TAGS = 5
  const [tags, setTags] = useState<string[]>(() =>
    (initial ?? '').split(',').map(t => t.trim()).filter(Boolean).slice(0, MAX_TAGS)
  )
  const [draft, setDraft] = useState('')
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  async function persist(next: string[]) {
    setStatus('saving'); setErrorMsg(null)
    try {
      const res = await fetch('/api/blog/update-tags', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoId, tags: next.join(', ') || null }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Save failed')
      setStatus('saved'); setTimeout(() => setStatus('idle'), 2000)
    } catch (err) {
      setStatus('error'); setErrorMsg(err instanceof Error ? err.message : 'Save failed')
    }
  }

  function commitDraft() {
    // Pasting "a, b, c" adds each piece; dupes (case-insensitive) are skipped.
    const pieces = draft.split(',').map(t => t.trim()).filter(Boolean)
    setDraft('')
    if (!pieces.length) return
    const next = [...tags]
    for (const p of pieces) {
      if (next.length >= MAX_TAGS) break
      if (!next.some(t => t.toLowerCase() === p.toLowerCase())) next.push(p)
    }
    if (next.length !== tags.length) { setTags(next); void persist(next) }
  }

  function removeTag(i: number) {
    const next = tags.filter((_, idx) => idx !== i)
    setTags(next); void persist(next)
  }

  return (
    <div className="inline-flex items-center gap-1.5 flex-wrap">
      {tags.map((t, i) => (
        <span
          key={`${t}-${i}`}
          className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full text-[11px] font-medium bg-[rgba(124,58,237,0.12)] text-[#7C3AED] border border-[rgba(124,58,237,0.3)] max-w-[160px]"
        >
          <span className="truncate">{t}</span>
          <button
            onClick={() => removeTag(i)}
            title={`Remove "${t}"`}
            className="rounded-full p-0.5 hover:bg-[rgba(124,58,237,0.2)] transition-colors flex-shrink-0"
          >
            <X size={9} />
          </button>
        </span>
      ))}
      {tags.length < MAX_TAGS && (
        <input
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commitDraft() }
            // Backspace on an empty box removes the last chip — standard tag-input feel.
            else if (e.key === 'Backspace' && !draft && tags.length) removeTag(tags.length - 1)
          }}
          onBlur={commitDraft}
          placeholder={tags.length ? 'Add another + Enter' : 'Brand tags / keywords (optional)'}
          className="text-xs px-2 py-1.5 rounded-lg bg-white dark:bg-[#1c1c1e] border border-gray-200 dark:border-white/10 text-[#1d1d1f] dark:text-[#f5f5f7] hover:border-gray-300 dark:hover:border-white/20 focus:border-[#7C3AED] focus:outline-none w-[170px]"
        />
      )}
      {tags.length > 0 && (
        <span className={`text-[10px] ${tags.length >= MAX_TAGS ? 'text-[#ff9500]' : 'text-[#86868b] dark:text-[#8e8e93]'}`}>
          {tags.length}/{MAX_TAGS}
        </span>
      )}
      {/* "?" explainer — hover (or tap) for the full how-it-works. */}
      <span className="relative group inline-flex">
        <span
          tabIndex={0}
          className="w-4 h-4 rounded-full border border-gray-300 dark:border-white/20 text-[#86868b] dark:text-[#8e8e93] text-[10px] font-semibold inline-flex items-center justify-center cursor-help select-none hover:border-[#7C3AED] hover:text-[#7C3AED] transition-colors"
        >
          ?
        </span>
        <span className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-72 p-3 rounded-xl text-[11px] leading-relaxed bg-[#1c1c1e] text-[#f5f5f7] border border-white/10 shadow-2xl opacity-0 pointer-events-none group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity z-30">
          <b>Brand tags &amp; keywords</b>: if a brand asked you to tag them or include specific
          hashtags/phrases, add up to {MAX_TAGS} here (e.g. <i>#kingpavonini</i>).
          Type one and press <b>Enter</b>: it saves instantly and shows as a chip; click a
          chip&apos;s × to remove it. When you Generate (or Rebuild) this post, they&apos;re inserted
          <b> word-for-word at the very top of the article</b>.
        </span>
      </span>
      {status === 'saving' && <Loader2 size={11} className="animate-spin text-[#86868b]" />}
      {status === 'saved' && <CheckCircle size={11} className="text-[#34c759]" />}
      {status === 'error' && errorMsg && <span className="text-[10px] text-[#ff3b30] max-w-[140px] truncate" title={errorMsg}>⚠ {errorMsg}</span>}
    </div>
  )
}

// ── GenerateButton + GenStatus + GEN_STEPS moved to components/content/GenerateButton.tsx (2026-06-07).

// ── Manual word editor ────────────────────────────────────────────────────────
// Expands an inline editor with the published article's text. Structure
// (headings, links — incl. affiliate links) is preserved; the user edits
// the wording. Save persists to blog_posts.content AND the live WP post.
// ── ManualEdit moved to components/content/ManualEdit.tsx (2026-06-07).

// ── InstagramPublishModal + InstagramPublishModalShell moved to components/content/InstagramPublishModal.tsx (2026-06-07).

// ── Video card ────────────────────────────────────────────────────────────────
// React.memo wraps the impl so a parent re-render (toast, modal open,
// search keystroke, a sibling row's loading state) doesn't bubble down
// to every card. A card now only re-renders when ITS OWN props change.
// Big snappiness win on the 20-card paginated Posts tab. 2026-06-07.
const VideoCard = memo(function VideoCardImpl({
  video, post, wpSiteUrl, fbConnected, pinterestConnected, threadsConnected, linkedInConnected, twitterConnected, blueskyConnected, telegramConnected, instagramConnected, tiktokConnected, fbAccounts, igAccounts, userTier, brandNiches, customCategories, brandDisclaimer, brandFacebookGroups, blogImagePref, siteId, hasCampaign, failedSchedulePlatforms, onCustomCategoryAdded,
  onGenerated, onDismiss, onDelete, onPinPreview, hidden,
}: {
  video: Record<string, unknown>
  post?: { url: string; title: string; postId?: string; wpPostId?: number; indexed?: boolean | null; coverage?: string | null; bodyImagesCount?: number | null; imagesHostedCount?: number | null; imagesStatus?: string | null; scheduledFor?: string | null; scheduleMode?: string | null; facebookPostId?: string; pinterestPinId?: string; threadsPostId?: string; linkedInPostId?: string; twitterPostId?: string; blueskyPostUri?: string; telegramMessageId?: string; instagramReelId?: string; instagramStoryId?: string } | null
  /** Platforms whose MOST RECENT scheduled push for this post FAILED.
   *  Drives the ⚠ on the social pill so the user can spot broken
   *  cascades at a glance. Populated by the parent Library load(). */
  failedSchedulePlatforms?: ReadonlySet<string>
  wpSiteUrl: string
  fbConnected: boolean
  pinterestConnected: boolean
  threadsConnected: boolean
  linkedInConnected: boolean
  twitterConnected: boolean
  blueskyConnected: boolean
  telegramConnected: boolean
  instagramConnected: boolean
  tiktokConnected: boolean
  fbAccounts: Array<{ id: string; externalId: string; displayName: string | null; isDefault: boolean }>
  igAccounts: Array<{ id: string; externalId: string; displayName: string | null; isDefault: boolean }>
  userTier: Tier
  brandNiches: string[]
  customCategories: string[]
  brandDisclaimer: string
  brandFacebookGroups: Array<{ name: string; url: string }>
  /** Saved Brand Profile "Images per article" pref — seeds the per-post
   *  "Include photos" checkbox in GenerateButton. null = Default/auto. */
  blogImagePref: number | null
  /** Multi-site (Pro): the blog fresh posts from this card publish to. Threaded
   *  into generate + schedule so a new/scheduled post lands on the chosen site. */
  siteId: string | null
  /** True when this product's ASIN has a live Creator Connections campaign
   *  (from the shared catalog) — shows a small "CC" badge on the card. */
  hasCampaign?: boolean
  onCustomCategoryAdded: (next: string[]) => void
  onGenerated: (videoId: string, url: string, title: string, postId: string) => void
  onDismiss: () => void
  /** True when this video is on the Ignored list and only visible because
   *  "Show hidden" is on — the card dims and Ignore flips to a green Restore. */
  hidden?: boolean
  onDelete: (postId: string) => void
  onPinPreview: (data: PinPreviewData) => void
}) {
  const publishAllUnlocked = userTier === 'pro' || userTier === 'admin'
  const thumb = video.thumbnail_url as string
  const title = video.title as string
  const views = video.view_count as number | null
  const publishedAt = video.published_at as string
  const id = video.id as string

  const [deleting, setDeleting] = useState(false)
  // Lifted "Include photos in the article" state — shared by the Generate
  // button's checkbox AND this row's "Generate + publish all" / "Schedule"
  // buttons, so all three honor the SAME toggle. Seeded from the Brand Profile
  // "Images per article" pref (>=1 → pre-ticked), matching the checkbox default.
  const [includeImages, setIncludeImages] = useState<boolean>(blogImagePref != null && blogImagePref >= 1)
  // blogImagePref loads ASYNC (null until the brand profile fetch resolves), so a
  // card that mounted first seeds includeImages=false and would ignore the
  // creator's "N images per article" setting — the exact "I set 2 images but got
  // none" bug. Re-sync to the pref when it arrives, unless the user has manually
  // toggled the checkbox on this card (then respect their per-post choice).
  const imagesTouchedRef = useRef(false)
  useEffect(() => {
    if (!imagesTouchedRef.current) setIncludeImages(blogImagePref != null && blogImagePref >= 1)
  }, [blogImagePref])
  const setIncludeImagesTouched = (v: boolean) => { imagesTouchedRef.current = true; setIncludeImages(v) }
  const [fbPosting, setFbPosting] = useState(false)
  const [fbPosted, setFbPosted] = useState(!!post?.facebookPostId)
  // Schedule modal — only relevant for un-generated rows (post == null);
  // once a row has a live post, the user uses WP's own "Edit schedule"
  // workflow instead. Open via the Schedule button next to Publish to all.
  const [scheduleOpen, setScheduleOpen] = useState(false)
  // Progressive disclosure for fresh (un-generated) rows: the card opens as a
  // clean two-button fork — "Generate now" vs "Schedule for later" — instead of
  // dumping every post setting on screen at once (which is what confused users).
  // Clicking "Generate now" flips this on and reveals the options + generate
  // actions below. Only meaningful before a post exists / before a schedule is
  // pending; those states show their own rows.
  const [genPanelOpen, setGenPanelOpen] = useState(false)
  // An earlier post about the same product to build this one on (made-before).
  const [basedOnPostId, setBasedOnPostId] = useState<string | null>(null)
  // Connected social channels for the cascade list. Only the channels
  // the cron worker can publish to are included (no IG/Pinterest/TikTok
  // — they use their own direct-publish routes).
  const connectedChannels = useMemo<ReadonlySet<SchedulableSocial>>(() => {
    const s = new Set<SchedulableSocial>()
    if (fbConnected) s.add('facebook')
    if (threadsConnected) s.add('threads')
    if (twitterConnected) s.add('twitter')
    if (linkedInConnected) s.add('linkedin')
    if (blueskyConnected) s.add('bluesky')
    if (telegramConnected) s.add('telegram')
    // Connection-only — the Schedule modal applies the tier gate itself so it
    // can show "needs Studio/Pro · Upgrade" on a connected-but-locked channel
    // (e.g. Pinterest) rather than mislabeling it "not connected".
    if (pinterestConnected) s.add('pinterest')
    return s
  }, [fbConnected, threadsConnected, twitterConnected, linkedInConnected, blueskyConnected, telegramConnected, pinterestConnected])

  // ── Schedule pill state ────────────────────────────────────────────────
  // A post is "still scheduled" when scheduled_for exists AND is in the
  // future. Once the time passes, treat it as a normal published post
  // (WP would have flipped it; if it didn't, the user will notice from
  // Visit post). Computed once per render — no live-tick is needed since
  // a stale "Scheduled" pill on a 5-second-overdue post is harmless.
  const scheduledForDate = post?.scheduledFor ? new Date(post.scheduledFor) : null
  const isScheduledPending = !!(scheduledForDate && !isNaN(scheduledForDate.getTime()) && scheduledForDate.getTime() > Date.now())
  const scheduledLabel = isScheduledPending && scheduledForDate
    ? formatScheduleTime(scheduledForDate, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : null

  // "Share with brand" modal — assembles every published link for this post
  // into a ready-to-send recap message the creator sends the brand.
  const [shareBrandOpen, setShareBrandOpen] = useState(false)
  const [blogEditOpen, setBlogEditOpen] = useState(false)
  // Per-post Facebook Page choice (Pro multi-account). Defaults to the
  // user's default page. The picker renders whenever the user has at least
  // one connected Page (Pro loads the list) so it's discoverable/testable —
  // even with a single page (you can confirm which Page you're posting to).
  const [selectedFbAccountId, setSelectedFbAccountId] = useState<string | null>(null)
  const effectiveFbAccountId = selectedFbAccountId
    ?? fbAccounts.find(a => a.isDefault)?.id
    ?? fbAccounts[0]?.id
    ?? null
  const showFbAccountPicker = fbAccounts.length >= 1
  // Remember the user's last Page choice across reloads (persisted globally,
  // applied once the account list arrives and only if the id is still valid).
  useEffect(() => {
    try {
      const saved = localStorage.getItem('mvp_fb_account_choice')
      if (saved && fbAccounts.some(a => a.id === saved)) setSelectedFbAccountId(saved)
    } catch { /* ignore */ }
  }, [fbAccounts])
  const { confirm, ConfirmHost } = useConfirm()
  const [pinLoading, setPinLoading] = useState(false)
  const [pinPosted, setPinPosted] = useState(!!post?.pinterestPinId)
  const [thPosting, setThPosting] = useState(false)
  const [thPosted, setThPosted] = useState(!!post?.threadsPostId)
  const [liPosting, setLiPosting] = useState(false)
  const [liPosted, setLiPosted] = useState(!!post?.linkedInPostId)
  const [twPosting, setTwPosting] = useState(false)
  const [twPosted, setTwPosted] = useState(!!post?.twitterPostId)
  const [bsPosting, setBsPosting] = useState(false)
  const [bsPosted, setBsPosted] = useState(!!post?.blueskyPostUri)
  const [tgPosting, setTgPosting] = useState(false)
  const [tgPosted, setTgPosted] = useState(!!post?.telegramMessageId)
  const [igModalOpen, setIgModalOpen] = useState(false)
  const [igCoverOpen, setIgCoverOpen] = useState(false)
  // Clip Factory popup opened from the TikTok pill (plan → render → CTA → post).
  const [shortsMakerOpen, setShortsMakerOpen] = useState(false)
  const [igPosting, setIgPosting] = useState(false)
  const [igReelPosted, setIgReelPosted] = useState(!!post?.instagramReelId)
  const [igStoryPosted, setIgStoryPosted] = useState(!!post?.instagramStoryId)
  // TikTok direct (vertical-row) modal state. Open it on TT-pill click;
  // ttDirectPosted flips when the publish status webhook fires.
  const [ttModalOpen, setTtModalOpen] = useState(false)
  const [ttDirectPosted, setTtDirectPosted] = useState(
    !!(video.tiktok_publish_status === 'published'),
  )
  // IG direct (vertical-row) modal state. Mirrors TikTok — opens its own
  // modal, NOT the existing post-based InstagramPublishModal. The two
  // surfaces serve different jobs (vertical direct vs horizontal post).
  const [igDirectModalOpen, setIgDirectModalOpen] = useState(false)
  const [igDirectPosted, setIgDirectPosted] = useState(
    !!(video.instagram_reel_id || video.instagram_story_id),
  )
  const [igStorySticker, setIgStorySticker] = useState<string | null>(null) // shown after Story publish

  // Keep the "posted" pills in sync when the parent posts-map updates this row's
  // `post` prop AFTER mount — a pin published via the preview modal, a Publish-All
  // broadcast, or a background reload. The flags above use useState initializers,
  // which run ONCE at mount, so without this the "Published · X" badge would flip
  // on while the pill stayed grey ("change colors when posted.. always"). It also
  // stops Publish-All re-offering an already-posted channel. One-way: only ever
  // turns a flag ON, so an in-flight optimistic update is never clobbered.
  useEffect(() => {
    if (post?.facebookPostId) setFbPosted(true)
    if (post?.pinterestPinId) setPinPosted(true)
    if (post?.threadsPostId) setThPosted(true)
    if (post?.linkedInPostId) setLiPosted(true)
    if (post?.twitterPostId) setTwPosted(true)
    if (post?.blueskyPostUri) setBsPosted(true)
    if (post?.telegramMessageId) setTgPosted(true)
    if (post?.instagramReelId) setIgReelPosted(true)
    if (post?.instagramStoryId) setIgStoryPosted(true)
  }, [post?.facebookPostId, post?.pinterestPinId, post?.threadsPostId, post?.linkedInPostId, post?.twitterPostId, post?.blueskyPostUri, post?.telegramMessageId, post?.instagramReelId, post?.instagramStoryId])

  /** Which social preview modal is open (null = none). Only one at a time. */
  const [previewPlatform, setPreviewPlatform] = useState<null | 'facebook' | 'threads' | 'twitter' | 'linkedin' | 'bluesky' | 'telegram'>(null)

  // ── Publish All ───────────────────────────────────────────────────────────
  const [publishingAll, setPublishingAll] = useState(false)
  const [publishAllStep, setPublishAllStep] = useState('')
  const [publishAllError, setPublishAllError] = useState<string | null>(null)
  // Pre-publish options modal: pick which platforms go out + the Facebook
  // "add my affiliate link" opt-in, instead of firing the cascade blind.
  const [publishAllOptionsOpen, setPublishAllOptionsOpen] = useState(false)
  const [paDisabled, setPaDisabled] = useState<Set<string>>(new Set())
  const togglePaPlatform = (key: string) => setPaDisabled(prev => {
    const next = new Set(prev)
    if (next.has(key)) next.delete(key); else next.add(key)
    return next
  })

  async function handlePublishAll(opts: { includeAffiliateCta?: boolean; disabled?: Set<string> } = {}) {
    const disabled = opts.disabled ?? new Set<string>()
    setPublishingAll(true)
    setPublishAllError(null)

    let currentPostId = post?.postId

    // Step 1: Generate blog post if it doesn't exist yet
    if (!currentPostId) {
      setPublishAllStep('Generating blog post…')
      try {
        const res = await generateBlogRequest({ videoId: id, ...(siteId ? { siteId } : {}) })
        const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
        if (!res.ok) {
          if (data.limitReached) {
            dispatchCapReached(
              data.error || 'You\'ve hit your posts cap for this period.',
              {
                cap: data.cap || 'posts',
                currentTier: data.currentTier,
                upgrade: data.upgrade,
              },
            )
            // The button is a spinner while publishingAll is on: leaving it on
            // here kept "Generating blog post…" spinning forever over a cap.
            setPublishingAll(false)
            setPublishAllStep('')
            return
          }
          throw new Error(errText(data.error) || 'Blog generation failed')
        }
        currentPostId = data.postId as string
        const newWpPostId = data.wordpressPostId as number | undefined
        onGenerated(id, data.wordpressUrl as string, data.title as string, data.postId as string)

        // In-article images. Publish-All used to skip this entirely — unlike the
        // standalone Generate button, which fires the reliable refresh-images
        // step after generation. That's why "Generate + publish all" posts
        // landed text-only even when the user had "Images per article" set.
        // Fire the same step here so the two paths match. Gated on the shared
        // "Include photos" checkbox (lifted to this card) — the exact toggle the
        // user sees, honoring an explicit untick. The COUNT comes from Content
        // Preferences server-side (refresh-images reads blog_image_count). Fire-
        // and-forget with a toast (1-3 min); socials below run in parallel.
        if (newWpPostId && includeImages) {
          const wpId = newWpPostId
          toast.loading('Generating in-article images… (1-3 min, runs in the background)', { id: `pa-img-${wpId}`, duration: Infinity })
          ;(async () => {
            try {
              const ir = await fetch('/api/blog/refresh-images', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ wordpressPostId: wpId }) })
              const idata = await ir.json().catch(() => ({} as Record<string, unknown>))
              if (ir.ok && typeof idata.count === 'number' && idata.count > 0) {
                toast.success(`Added ${idata.count} in-article image${idata.count === 1 ? '' : 's'}`, { id: `pa-img-${wpId}`, duration: 5000 })
              } else {
                toast.error(`${(idata.error as string) || 'Couldn’t add in-article images.'} Click “Add images” on the post row to retry.`, { id: `pa-img-${wpId}`, duration: 10000 })
              }
            } catch (e) {
              toast.error(`${errText(e) || 'Image step failed.'} Click “Add images” on the post row to retry.`, { id: `pa-img-${wpId}`, duration: 10000 })
            }
          })()
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Blog generation failed'
        // "Still finishing in the background" is NOT a failure — the server job
        // keeps running and the post lands in the Library. It just means we
        // can't chain the socials yet (they need the live post). Tell the user
        // exactly what to do rather than showing a red dead-end error.
        const stillRunning = /still (being generated|finishing) in the background|taking longer than usual|may have published|likely still finishing/i.test(msg)
        setPublishAllError(
          stillRunning
            ? 'Post is still generating. It’ll appear in your Library shortly. Once it’s live, click “Publish to all” on that row to post your socials.'
            : msg,
        )
        setPublishingAll(false)
        return
      }
    }

    // Step 2: Fire all connected & unposted social platforms in parallel
    setPublishAllStep('Publishing to social media…')
    const tasks: Promise<void>[] = []
    // Collect per-platform failures so a silent server-side reject (expired
    // token, a platform needing a reconnect, Meta review gate, etc.) SURFACES to
    // the user instead of vanishing — previously every error was swallowed, so a
    // connected-but-failing platform (e.g. Threads missing its user id) looked
    // like it just "didn't post" with no explanation.
    const failures: string[] = []
    // Which platforms actually posted this run — broadcast at the end so the
    // PARENT posts-map learns the posted state (the local setXPosted flags are
    // lost when this card remounts on a tab switch, which is why posted pills
    // looked "unposted" again and Publish-All kept re-offering — and worse,
    // re-clicking would double-post since the !xPosted guard had reset).
    const postedKeys: string[] = []
    const addTask = (cond: boolean, label: string, url: string, onOk: () => void, patchKey: string, extra?: Record<string, unknown>) => {
      if (!cond) return
      tasks.push(
        fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ postId: currentPostId, ...(extra || {}) }) })
          .then(async (r) => {
            if (r.ok) {
              onOk(); postedKeys.push(patchKey)
              // A Facebook fan-out answers 200 when ANY Page took it. The Pages
              // that did not are failures, and are listed with the rest.
              const ok = await r.json().catch(() => ({})) as { results?: Array<{ ok?: boolean; page?: string | null; error?: string }> }
              for (const m of (Array.isArray(ok.results) ? ok.results : []).filter(x => x && x.ok === false)) {
                failures.push(`${label} (${m.page ? `${m.page}: ` : ''}${m.error || 'failed'})`)
              }
              return
            }
            const d = await r.json().catch(() => ({} as { error?: string; rateLimited?: boolean }))
            // Rate limit (e.g. X's free-tier daily cap) → a clean, actionable
            // note rather than a raw HTTP error. The post published everywhere
            // else; the user can retry this one platform later.
            if (r.status === 429 || d.rateLimited) {
              failures.push(`${label} (daily limit reached, try again later)`)
            } else {
              failures.push(`${label} (${d.error || `HTTP ${r.status}`})`)
            }
          })
          .catch((e) => { failures.push(`${label} (${errText(e) || 'network error'})`) }),
      )
    }

    addTask(fbConnected && !fbPosted && !disabled.has('facebook'), 'Facebook', '/api/blog/facebook-post', () => setFbPosted(true), 'facebookPostId', { socialAccountId: effectiveFbAccountId ?? undefined })
    addTask(linkedInConnected && !liPosted && !disabled.has('linkedin'), 'LinkedIn', '/api/blog/linkedin-post', () => setLiPosted(true), 'linkedInPostId')
    addTask(threadsConnected && !thPosted && !disabled.has('threads'), 'Threads', '/api/blog/threads-post', () => setThPosted(true), 'threadsPostId')
    addTask(twitterConnected && !twPosted && !disabled.has('twitter'), 'X', '/api/blog/twitter-post', () => setTwPosted(true), 'twitterPostId')
    addTask(blueskyConnected && !bsPosted && !disabled.has('bluesky'), 'Bluesky', '/api/blog/bluesky-post', () => setBsPosted(true), 'blueskyPostUri')
    addTask(telegramConnected && !tgPosted && !disabled.has('telegram'), 'Telegram', '/api/blog/telegram-post', () => setTgPosted(true), 'telegramMessageId')

    // Pinterest — two-step (preview builds the pin image + description, then
    // post). Auto-runs here using the configured board, skipping the manual
    // confirm modal. Needs a board set + a pinnable image (falls into failures
    // with the reason if either is missing).
    if (pinterestConnected && !pinPosted && !disabled.has('pinterest')) {
      tasks.push((async () => {
        try {
          const pv = await fetch('/api/blog/pinterest-preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ postId: currentPostId }) })
          const d = await pv.json().catch(() => ({} as Record<string, unknown>))
          if (!pv.ok) throw new Error((d.error as string) || `preview failed (HTTP ${pv.status})`)
          // The SAME description the preview modal posts: write-up, hashtags,
          // disclaimer, compliance tags. Sending the bare write-up made a
          // Publish-all pin differ from every pin the creator had previewed.
          const tags = Array.isArray(d.hashtags) && d.hashtags.length ? (d.hashtags as string[]).map(t => `#${t}`).join(' ') : ''
          const description = [d.description, tags, d.disclaimer, d.complianceTags].filter(Boolean).join('\n\n')
          const pp = await fetch('/api/blog/pinterest-post', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ postId: currentPostId, title: d.title, description, imageBase64: d.imageBase64, mediaType: d.mediaType, fallbackImageUrl: d.fallbackImageUrl }),
          })
          const r = await pp.json().catch(() => ({} as { error?: string }))
          if (!pp.ok) throw new Error(r.error || `Pinterest rejected the pin (HTTP ${pp.status})`)
          setPinPosted(true)
          postedKeys.push('pinterestPinId')
        } catch (e) {
          failures.push(`Pinterest (${errText(e) || 'error'})`)
        }
      })())
    }

    await Promise.allSettled(tasks)
    if (failures.length) setPublishAllError(`Couldn't post to ${failures.join(', ')}`)
    // Broadcast the platforms that posted so the PARENT posts-map records them —
    // keeps the pills "posted" across tab-switch remounts and stops Publish-All
    // from re-offering (and re-posting) platforms already done. The real ids
    // hydrate from the DB on the next full load; this is the instant UI sync.
    if (postedKeys.length && currentPostId) {
      window.dispatchEvent(new CustomEvent('mvp-social-posted', { detail: { videoId: id, keys: postedKeys } }))
      // Posted to social. Only a creator on plain Amazon links (no Passport,
      // Geniuslink or Bitly) is told once that nothing tracks clicks per
      // channel (best-effort, never blocks).
      void nudgeGeniuslinkAfterPublish()
    }
    setPublishingAll(false)
    setPublishAllStep('')
  }

  // Note: Instagram is excluded from Publish All because it requires
  // per-post setup (vertical video upload + Reel/Story choice). Users
  // trigger it explicitly via the Instagram pill on each card.
  const connectedSocialCount = [fbConnected, linkedInConnected, threadsConnected, twitterConnected, blueskyConnected, telegramConnected].filter(Boolean).length

  const hasSocialsToPost = (fbConnected && !fbPosted) || (linkedInConnected && !liPosted) || (threadsConnected && !thPosted) || (twitterConnected && !twPosted) || (blueskyConnected && !bsPosted) || (telegramConnected && !tgPosted)
  // Hide Publish-to-all while the post is queued — the socials are
  // already scheduled to fire after the blog goes live. Re-enabled
  // once the schedule time passes (then the row reads as a normal
  // published post that may still have untouched channels). Same logic
  // gates the Schedule button further down.
  const showPublishAll = connectedSocialCount > 0 && (!post || hasSocialsToPost) && !isScheduledPending

  // Every social pill opens a preview + confirm modal first. The modal
  // (SocialPreviewModal) performs the actual publish on confirm, so these
  // handlers only need to open it. This is enforced for all platforms — there
  // is no "publish straight away" path for individual pills anymore.
  function handleBlueskyPost() {
    if (!post?.postId) return
    setPreviewPlatform('bluesky')
  }

  function handleTelegramPost() {
    if (!post?.postId) return
    setPreviewPlatform('telegram')
  }

  function handleTwitterPost() {
    if (!post?.postId) return
    setPreviewPlatform('twitter')
  }

  function handleLinkedInPost() {
    if (!post?.postId) return
    setPreviewPlatform('linkedin')
  }

  function handleFacebookPost() {
    if (!post?.postId) return
    setPreviewPlatform('facebook')
  }

  function handleThreadsPost() {
    if (!post?.postId) return
    setPreviewPlatform('threads')
  }

  async function handlePinPreview() {
    if (!post?.postId) return
    setPinLoading(true)
    try {
      const res = await fetch('/api/blog/pinterest-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postId: post.postId }),
      })
      const d = await res.json()
      if (!res.ok) { toast.error(d.error || 'Failed to generate pin preview'); return }
      onPinPreview({ postId: post.postId, ...d })
    } catch { toast.error('Failed to generate pin preview') }
    finally { setPinLoading(false) }
  }

  async function handleDelete() {
    if (!post?.postId) return
    // NOT THE TRASH. /api/blog/delete calls WordPress with force=true, which
    // skips the trash, so "restorable for ~30 days" promised an undo that
    // does not exist.
    if (!(await confirm({
      title: 'Delete this post from WordPress and remove it here?',
      description: 'The post is deleted from WordPress permanently (it skips the WordPress trash) and unlinked from this video.',
      confirmLabel: 'Delete post',
      destructive: true,
    }))) return
    setDeleting(true)
    try {
      const res = await fetch('/api/blog/delete', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ postId: post.postId }) })
      // A refused delete used to do nothing at all: the spinner stopped and
      // the card stayed, with no word on why.
      if (res.ok) onDelete(post.postId)
      else {
        const d = await res.json().catch(() => ({} as { error?: string }))
        toast.error(d.error || `Could not delete the post (HTTP ${res.status}).`)
      }
    } catch (e) {
      toast.error(errText(e) || 'Could not delete the post.')
    } finally { setDeleting(false) }
  }

  return (
    <div id={`video-${id}`} className={`card p-4 flex gap-4 items-start transition-shadow hover:shadow-md ${hidden ? 'opacity-60' : ''}`}>
      {(thumb || (!post && video.is_vertical !== true)) && (
        <div className="w-28 flex-shrink-0 flex flex-col items-center gap-1.5">
          {thumb && (
            <div className="w-full rounded-lg overflow-hidden bg-gray-100" style={{ height: '72px' }}>
              {/* loading="lazy" — only fetch the YouTube thumbnail when this
                  card actually scrolls into view. Cuts initial bandwidth on
                  the Posts tab from ~20 thumbs/page to ~4-5 (the ones above
                  the fold). decoding="async" lets the browser skip the main
                  thread for image decoding. 2026-06-07 perf pass. */}
              <img src={thumb} alt={title} className="w-full h-full object-cover" loading="lazy" decoding="async" />
            </div>
          )}
          {/* Ignore — hides this video from the TODO list. Lives right under
              the thumbnail (red) so it reads as "skip this video", not as part
              of the tags/category row it used to sit in. Only meaningful before
              a post exists (after that, Delete on the manage row covers it).
              On an already-hidden card (revealed via "Show hidden") the same
              spot shows a green RESTORE instead — per-video undo. */}
          {!post && video.is_vertical !== true && (
            hidden ? (
              <button
                onClick={onDismiss}
                title="Bring this video back to your list"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#34c759] hover:text-[#248a3d] transition-colors"
              >
                <RefreshCw size={11} /> Restore
              </button>
            ) : (
              <button
                onClick={onDismiss}
                title="Hide this video from the list. MVP won't suggest a post for it. Bring it back anytime via 'Show hidden' above the list."
                className="inline-flex items-center gap-1 text-xs font-medium text-[#ff3b30] hover:text-[#d70015] transition-colors"
              >
                <X size={11} /> Ignore
              </button>
            )
          )}
        </div>
      )}
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] leading-snug line-clamp-2 mb-1">{title}</p>
        <div className="flex items-center gap-3 text-xs text-[#86868b] dark:text-[#8e8e93] mb-3 flex-wrap">
          {views != null && <span>{views.toLocaleString()} views</span>}
          <span>{new Date(publishedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
          {/* CC campaign badge — this product's ASIN has a live Creator
              Connections campaign in the catalog, so Share with brand can
              accept + message the brand. */}
          {hasCampaign && (
            <span
              className="inline-flex items-center gap-1 text-[10px] font-bold rounded-full px-2 py-0.5"
              style={{ background: 'rgba(52,199,89,0.15)', color: '#1f8a3a', border: '1px solid rgba(52,199,89,0.4)' }}
              title="This product has a live Amazon Creator Connections campaign. Open Share with brand to accept it and message the brand."
            >
              ✓ CC campaign
            </span>
          )}
          {/* Scheduled pill — purple-tinted "Scheduled · Sat Jun 6 at
              10:20 AM" badge. Renders only when the post has been queued
              via /api/blog/schedule-publish AND the scheduled time
              hasn't passed yet. Once it goes live, the badge disappears
              and the row reads as a normal published post. */}
          {scheduledLabel && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[rgba(124,58,237,0.15)] text-[#7C3AED] border border-[rgba(124,58,237,0.3)]">
              <Calendar size={10} /> Scheduled · {scheduledLabel}
            </span>
          )}
          {/* "Published · where" badge — at a glance, whether this video's blog is
              live and which channels it went out on. Derived from the per-channel
              id columns already on `post` (a non-null id = posted there). */}
          {post && (() => {
            const chans: string[] = []
            if (post.url) chans.push('WordPress')
            if (post.facebookPostId) chans.push('Facebook')
            if (post.instagramReelId || post.instagramStoryId) chans.push('Instagram')
            if (post.twitterPostId) chans.push('X')
            if (post.linkedInPostId) chans.push('LinkedIn')
            if (post.threadsPostId) chans.push('Threads')
            if (post.blueskyPostUri) chans.push('Bluesky')
            if (post.telegramMessageId) chans.push('Telegram')
            if (post.pinterestPinId) chans.push('Pinterest')
            if (!chans.length) return null
            return (
              <span
                className="inline-flex items-center gap-1 text-[10px] font-bold rounded-full px-2 py-0.5"
                style={{ background: 'rgba(10,132,255,0.14)', color: '#0a6fd6', border: '1px solid rgba(10,132,255,0.35)' }}
                title={`This post is live on ${chans.join(', ')}.`}
              >
                ✓ Published · {chans.join(' · ')}
              </span>
            )
          })()}
        </div>
        <div className="flex flex-col gap-2">
          {/* Publish All — shown when ≥1 social platform is connected and unpublished.
              Locked behind Pro tier; non-Pro users see the button but it links to /pricing. */}
          {/* Fresh, un-generated row → a clean two-choice fork. We hide every
              post setting + generate action until the user commits to a path
              (Generate now vs Schedule for later). Showing all of it at once is
              what confused people; this is the streamlining fix. */}
          {video.is_vertical !== true && !post && !isScheduledPending && !genPanelOpen && (
            <div className="flex items-center gap-2 flex-wrap">
              <Button
                variant="primary"
                size="sm"
                onClick={() => setGenPanelOpen(true)}
                leftIcon={<Sparkles size={12} />}
                title="Set your options, then generate the blog post now"
              >
                Generate now
              </Button>
              <button
                type="button"
                onClick={() => setScheduleOpen(true)}
                title="Generate now, publish later. Pick a date/time and which socials to push"
                className="inline-flex items-center gap-2 h-8 px-3 text-xs font-medium rounded-lg whitespace-nowrap border border-[var(--border-2)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors"
              >
                <Calendar size={12} /> Schedule for later
              </button>
              {(() => {
                const link = deriveProductUrl(video)
                if (!link) return null
                return (
                  <a
                    href={link}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open the first product / affiliate link from the video description"
                    className="inline-flex items-center gap-2 h-8 px-3 text-xs font-medium rounded-lg text-[#1d1d1f] whitespace-nowrap bg-[#FFC200] hover:bg-[#FFD000] hover:shadow-md transition-all"
                  >
                    <ExternalLink size={12} /> Visit Link or Product
                  </a>
                )
              })()}
            </div>
          )}

          {/* Action row — Publish all (when relevant) + the yellow Visit
              and pink Upload-product-photo buttons.
              ── VERTICAL videos: hidden. The Vertical Videos workflow is
                "Short → TikTok / IG" via the modal pills below; we do NOT
                want a blog-post-generation entry point cluttering the row
                or tempting users into the long-form path for a Short.
              ── Fresh rows: hidden until the user clicks "Generate now" (the
                 fork above). Once a post exists or a schedule is pending, this
                 shows unconditionally. */}
          {/* Fresh row the user expanded → JUST a yellow Back button, then the
              separator + "Set up your post" panel below. No publish-all /
              schedule / product-photo up here (per Seb): the fork already
              offered Schedule, and the panel below is the whole generate flow. */}
          {video.is_vertical !== true && !post && !isScheduledPending && genPanelOpen && (
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setGenPanelOpen(false)}
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold rounded-lg whitespace-nowrap text-[#1d1d1f] bg-[#FFC200] hover:bg-[#FFD000] hover:shadow-md transition-all"
                title="Back to Generate / Schedule"
              >
                <ChevronRight size={13} className="rotate-180" /> Back
              </button>
            </div>
          )}

          {/* Action row for rows that already have a post OR a pending schedule:
              Publish-all + Schedule + Visit link. Fresh rows use the fork + panel
              instead. The pink "Upload product photo" button was removed. */}
          {video.is_vertical !== true && (post || isScheduledPending) && (
            <div className="flex items-center gap-2 flex-wrap">
              {showPublishAll && (publishingAll ? (
                <div className="inline-flex items-center gap-2 h-8 px-3 rounded-lg text-xs font-semibold bg-gradient-to-r from-[#7C3AED] to-[#5856d6] text-white opacity-80">
                  <Loader2 size={12} className="animate-spin" />
                  {publishAllStep || 'Working…'}
                </div>
              ) : publishAllUnlocked ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => { setPaDisabled(new Set()); setPublishAllOptionsOpen(true) }}
                  leftIcon={<Sparkles size={12} />}
                  title={post ? 'Post to all connected platforms that haven\'t been posted yet' : 'Generate blog post and publish to all connected platforms'}
                >
                  {post ? 'Publish to all' : 'Generate + publish all'}
                </Button>
              ) : (
                <Link
                  href="/pricing"
                  title="Publish All is a Pro feature. Click to upgrade"
                  className="inline-flex items-center gap-2 h-8 px-3 text-xs font-medium rounded-lg text-white whitespace-nowrap bg-gradient-to-br from-[#7C3AED] to-[#7b61ff] opacity-90 hover:opacity-100 hover:shadow-md transition-all"
                >
                  <Sparkles size={12} />
                  {post ? 'Publish to all' : 'Generate + publish all'}
                  <span className="ml-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-yellow-300 text-[#1d1d1f]">Pro</span>
                </Link>
              ))}
              {/* Schedule — opens the ScheduleModal in one of two modes:
                    - FRESH (no post yet, no schedule pending): generates
                      the post + queues a cascade via /api/blog/schedule-publish
                    - CASCADE-ONLY (post already live): queues only social
                      pushes via /api/blog/schedule-cascade-only. This is
                      the "amplify a live post later" + "retry a failed
                      social cascade" path.
                  Hidden when a schedule is already pending so the user
                  can't double-queue while waiting for go-live. */}
              {!isScheduledPending && (
                <button
                  type="button"
                  onClick={() => setScheduleOpen(true)}
                  title={post
                    ? 'Schedule a social cascade for this already-live post'
                    : 'Generate now, publish later. Pick a date/time and which socials to push'}
                  className="inline-flex items-center gap-2 h-8 px-3 text-xs font-medium rounded-lg whitespace-nowrap border border-[var(--border-2)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors"
                >
                  <Calendar size={12} /> {post ? 'Schedule socials' : 'Schedule for later'}
                </button>
              )}
              {/* Visit Link or Product — opens the first affiliate / product
                  link found in the video's description (Geniuslink, amzn.to,
                  Amazon URL, or an ASIN-derived link). Lets the creator
                  confirm what's being promoted before publishing. */}
              {(() => {
                const link = deriveProductUrl(video)
                if (!link) return null
                return (
                  <a
                    href={link}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open the first product / affiliate link from the video description"
                    className="inline-flex items-center gap-2 h-8 px-3 text-xs font-medium rounded-lg text-[#1d1d1f] whitespace-nowrap bg-[#FFC200] hover:bg-[#FFD000] hover:shadow-md transition-all"
                  >
                    <ExternalLink size={12} /> Visit Link or Product
                  </a>
                )
              })()}
              {publishAllError && (
                <span className="text-xs text-[#ff3b30] line-clamp-1">{publishAllError}</span>
              )}
              {/* Explain why IG isn't in Publish-all (it needs media + a
                  Reel/Story/Image choice) so users don't think it's broken. */}
              {instagramConnected && post && (
                <span className="text-[11px]" style={{ color: 'var(--text-faint)' }}>
                  Instagram posts a video or image, so it&apos;s not in Publish-all. Share it from the Instagram button.
                </span>
              )}
            </div>
          )}

          {/* Manage row — Generate / View / Rewrite (via GenerateButton),
              Edit in WP, Delete or Ignore. Text-link styling, low emphasis.
              ── VERTICAL videos: hidden. Short-form vertical workflow is
                Post-to-TikTok / Post-to-IG only; the blog-post manage
                actions (Generate, Rewrite, Edit in WP, Delete the WP post)
                don't apply when there's no blog post in this flow.
              ── Fresh rows: hidden until "Generate now" (the fork above) so a
                 brand-new row isn't buried under every setting at once. */}
          {video.is_vertical !== true && (post || isScheduledPending || genPanelOpen) && (
          <div className="pt-3 mt-1 border-t border-black/[0.06] dark:border-white/[0.07]">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-[#86868b] dark:text-[#8e8e93] mb-2">{(!post && genPanelOpen) ? 'Set up your post' : 'Post settings & tools'}</p>
          {(!post && genPanelOpen) && (
            <p className="text-[11px] text-[#86868b] dark:text-[#8e8e93] -mt-1 mb-2.5">
              Everything below <span className="font-semibold text-[#7C3AED]">Generate post</span> is optional. Hit Generate post and we handle the rest.
            </p>
          )}
          {/* ALREADY WRITTEN ABOUT THIS PRODUCT. Another video of the same
              product may already have its post; say so before a new one is
              paid for, so the creator can link or update that one instead
              (lib/made-before). */}
          {(!post && genPanelOpen) && (
            <div className="mb-2.5 empty:hidden">
              <MadeBefore asin={(video.asin as string | null) ?? null} video={(video.youtube_video_id as string | null) ?? null}
                only={['blog', 'deal', 'campaign']}
                buildOnId={basedOnPostId}
                onBuildOn={(it) => setBasedOnPostId((cur) => (cur === it.id ? null : it.id))}
                heading={basedOnPostId
                  ? 'Building on your earlier post: its facts carry over, the new post is written fresh for this video and links back to it.'
                  : 'You already have a post about this product. Open it, build the new one on it (it reuses the research), or write a new one.'} />
            </div>
          )}
          {/* Fresh Generate-now panel → stack every option vertically so it reads
              as a short checklist. Post-exists rows keep the compact horizontal
              tool row (Generate / Category / Edit / Delete). */}
          <div className={(!post && genPanelOpen) ? 'flex flex-col items-start gap-2.5' : 'flex items-center gap-x-4 gap-y-1.5 flex-wrap'}>
            <GenerateButton videoId={id} basedOnPostId={basedOnPostId} youtubeVideoId={(video.youtube_video_id as string) || undefined} existingPost={post} userTier={userTier} blogImagePref={blogImagePref} siteId={siteId} includeImages={includeImages} onIncludeImagesChange={setIncludeImagesTouched} onDone={(url, t, pid) => onGenerated(id, url, t, pid)} />
            {/* Optional custom blog hero (else the YT thumbnail is the hero).
                Only meaningful before a post exists — the featured image is
                set at generation time. */}
            {!post && (
              <span className="inline-flex items-center gap-1">
                <BlogThumbUpload
                  videoId={id}
                  initialUrl={(video.blog_thumbnail_url as string | null) ?? null}
                />
                <InfoTip>Optional. This becomes the blog post&rsquo;s featured image. If you don&rsquo;t upload one, MVP uses your YouTube thumbnail as the post thumbnail.</InfoTip>
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <CategoryPicker
                videoId={id}
                initial={(video.selected_category as string | null) ?? null}
                brandNiches={brandNiches}
                customCategories={customCategories}
                onCustomCategoryAdded={onCustomCategoryAdded}
                hasPublishedPost={!!post}
              />
              <InfoTip>Which blog category this post files under. Leave it and MVP picks the best fit from your brand&rsquo;s niches.</InfoTip>
            </span>
            <span className="inline-flex items-center gap-1">
              <BrandTagsInput videoId={id} initial={(video.brand_tags as string | null) ?? null} />
              <InfoTip>Extra keywords/brands to weave into this post for SEO. Optional, comma-separated.</InfoTip>
            </span>
            {/* Ignore moved under the card's thumbnail (2026-07-06) — it was
                easy to misread as part of the tags/category row here. */}
            {post && (
              <>
                <ChangeThumbnailButton postId={post.postId} />
                <ArtDirectorThumbnailButton postId={post.postId} />
                <ManualEdit postId={post.postId} />
                <button onClick={handleDelete} disabled={deleting} className="inline-flex items-center gap-1 text-xs text-[#86868b] dark:text-[#8e8e93] hover:text-[#ff3b30] transition-colors disabled:opacity-60">
                  {deleting ? <Loader2 size={11} className="animate-spin" /> : <X size={11} />}
                  {deleting ? 'Deleting…' : 'Delete'}
                </button>
              </>
            )}
          </div>
          </div>
          )}

          {/* Publish-to row — uniform pills, one per connected platform.
              ── HORIZONTAL videos: all connected socials get a pill (the
              long-form review path produces blog content that fits FB,
              Pinterest, LinkedIn, etc.).
              ── VERTICAL videos (Shorts): we DELIBERATELY restrict the row
              to TikTok + Instagram. Short-form vertical content doesn't
              translate well to LinkedIn / X / Threads / Bluesky / Telegram
              / Pinterest, and stuffing those pills onto every Short row
              clutters the workflow. TikTok uses the DIRECT video flow
              (no blog post needed); IG uses the existing modal which
              requires a generated post. */}
          {(() => {
            const isVertical = video.is_vertical === true
            if (isVertical) {
              // Vertical: render the compact Shorts-only publish row.
              // Even with NO blog post yet, the TikTok direct flow works —
              // the only requirement is the vertical MP4 being uploaded.
              if (!tiktokConnected && !instagramConnected) return null
              // Posting a Short routes through the Shop Burner — clicking
              // TikTok or Instagram opens it carrying this video's title +
              // product link (and which pill they came from), so the caption
              // is grounded and they can burn a CTA box before publishing.
              const openBurner = (from: 'tiktok' | 'instagram') => {
                const t = ((video.title as string) || '').replace(/#\w+/g, '').trim()
                const p = deriveProductUrl(video) || ''
                const params = new URLSearchParams()
                if (t) params.set('productName', t)
                if (p) params.set('product', p)
                params.set('from', from)
                params.set('videoId', id) // burner auto-loads this Short's stored MP4
                window.open(`/instagram-burner?${params.toString()}`, '_blank', 'noopener')
              }
              const burnerLocked = userTier !== 'pro' && userTier !== 'admin'
              return (
                <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#86868b] dark:text-[#8e8e93] mr-1">Post Short to</span>
                  {tiktokConnected && (
                    <SocialPill
                      brand="#000000"
                      icon={<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5.8 20.1a6.34 6.34 0 0 0 10.86-4.43V8.45a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1.84-.34z" /></svg>}
                      label="TikTok"
                      postedLabel="On TikTok"
                      posted={ttDirectPosted}
                      loading={false}
                      onClick={() => openBurner('tiktok')}
                      locked={burnerLocked}
                    />
                  )}
                  {instagramConnected && (
                    <SocialPill
                      brand="#E1306C"
                      icon={<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M12 0C8.74 0 8.333.015 7.053.072 5.775.132 4.905.333 4.14.63c-.789.306-1.459.717-2.126 1.384S.935 3.35.63 4.14C.333 4.905.131 5.775.072 7.053.012 8.333 0 8.74 0 12s.015 3.667.072 4.947c.06 1.277.261 2.148.558 2.913.306.788.717 1.459 1.384 2.126.667.666 1.336 1.079 2.126 1.384.766.296 1.636.499 2.913.558C8.333 23.988 8.74 24 12 24s3.667-.015 4.947-.072c1.277-.06 2.148-.262 2.913-.558.788-.306 1.459-.718 2.126-1.384.666-.667 1.079-1.335 1.384-2.126.296-.765.499-1.636.558-2.913.06-1.28.072-1.687.072-4.947s-.015-3.667-.072-4.947c-.06-1.277-.262-2.149-.558-2.913-.306-.789-.718-1.459-1.384-2.126C21.319 1.347 20.651.935 19.86.63c-.765-.297-1.636-.499-2.913-.558C15.667.012 15.26 0 12 0zm0 5.838c3.405 0 6.162 2.76 6.162 6.162 0 3.405-2.76 6.162-6.162 6.162-3.405 0-6.162-2.76-6.162-6.162 0-3.405 2.76-6.162 6.162-6.162zM12 16c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm7.846-10.405c0 .795-.646 1.44-1.44 1.44-.795 0-1.44-.646-1.44-1.44 0-.794.646-1.439 1.44-1.439.793-.001 1.44.645 1.44 1.439z"/></svg>}
                      label="Instagram"
                      postedLabel={igDirectPosted ? 'On Instagram' : 'Post Reel'}
                      posted={igDirectPosted}
                      loading={false}
                      onClick={() => openBurner('instagram')}
                      locked={burnerLocked}
                    />
                  )}
                </div>
              )
            }
            // Horizontal: original logic — only render when a post exists +
            // at least one non-vertical social is connected.
            const showAny = !!post && (fbConnected || pinterestConnected || threadsConnected || linkedInConnected || twitterConnected || blueskyConnected || telegramConnected)
            if (!showAny) return null
            return null  // continue to the original block below
          })()}
          {/* Original horizontal pill block — only renders when not vertical
              AND a post exists AND at least one social is connected. */}
          {video.is_vertical !== true && post && (fbConnected || pinterestConnected || threadsConnected || linkedInConnected || twitterConnected || blueskyConnected || telegramConnected) && (
            <div className="flex items-center gap-1.5 flex-wrap pt-3 mt-1 border-t border-black/[0.06] dark:border-white/[0.07]">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#86868b] dark:text-[#8e8e93] mr-1 w-full">Publish to</span>
              {fbConnected && (
                <SocialPill
                  brand="#1877F2"
                  icon={<Facebook size={11} />}
                  label="Facebook" postedLabel="On Facebook"
                  posted={fbPosted} loading={fbPosting} onClick={handleFacebookPost}
                  locked={!tierAllowsSocial(userTier, 'facebook')}
                  scheduleFailed={failedSchedulePlatforms?.has('facebook')}
                />
              )}
              {fbConnected && showFbAccountPicker && (
                <select
                  value={effectiveFbAccountId ?? ''}
                  onChange={e => {
                    const v = e.target.value
                    setSelectedFbAccountId(v)
                    try { localStorage.setItem('mvp_fb_account_choice', v) } catch { /* ignore */ }
                  }}
                  title="Which Facebook Page to publish to"
                  className="text-[10px] px-1.5 py-1 rounded-md bg-white dark:bg-[#1c1c1e] border border-gray-200 dark:border-white/10 text-[#1d1d1f] dark:text-[#f5f5f7] focus:border-[#7C3AED] focus:outline-none max-w-[150px]"
                >
                  {fbAccounts.map(a => (
                    <option key={a.id} value={a.id}>{a.displayName || 'Facebook Page'}</option>
                  ))}
                </select>
              )}
              {pinterestConnected && (
                <SocialPill
                  brand="#E60023"
                  icon={<Pin size={11} />}
                  label="Pinterest" postedLabel="Pinned"
                  posted={pinPosted} loading={pinLoading} onClick={handlePinPreview}
                  locked={!tierAllowsSocial(userTier, 'pinterest')}
                />
              )}
              {threadsConnected && (
                <SocialPill
                  brand="#000000"
                  icon={<MessageCircle size={11} />}
                  label="Threads" postedLabel="On Threads"
                  posted={thPosted} loading={thPosting} onClick={handleThreadsPost}
                  locked={!tierAllowsSocial(userTier, 'threads')}
                  scheduleFailed={failedSchedulePlatforms?.has('threads')}
                />
              )}
              {linkedInConnected && (
                <SocialPill
                  brand="#0A66C2"
                  icon={<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg>}
                  label="LinkedIn" postedLabel="On LinkedIn"
                  posted={liPosted} loading={liPosting} onClick={handleLinkedInPost}
                  locked={!tierAllowsSocial(userTier, 'linkedin')}
                  scheduleFailed={failedSchedulePlatforms?.has('linkedin')}
                />
              )}
              {twitterConnected && (
                <SocialPill
                  brand="#000000"
                  icon={<svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>}
                  label="X" postedLabel="On X"
                  posted={twPosted} loading={twPosting} onClick={handleTwitterPost}
                  locked={!tierAllowsSocial(userTier, 'twitter')}
                  scheduleFailed={failedSchedulePlatforms?.has('twitter')}
                />
              )}
              {blueskyConnected && (
                <SocialPill
                  brand="#1185fe"
                  icon={<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M12 10.8c-1.087-2.114-4.046-6.053-6.798-7.995C2.566.944 1.561 1.266.902 1.565.139 1.908 0 3.08 0 3.768c0 .69.378 5.65.624 6.479.815 2.736 3.713 3.66 6.383 3.364-3.911.58-7.386 2.005-2.83 7.078 5.013 5.19 6.87-1.113 7.823-4.308.953 3.195 2.05 9.271 7.733 4.308 4.267-4.308 1.172-6.498-2.74-7.078 2.67.297 5.568-.628 6.383-3.364.246-.828.624-5.79.624-6.478 0-.69-.139-1.861-.902-2.206-.659-.298-1.664-.62-4.3 1.24C16.046 4.748 13.087 8.687 12 10.8z"/></svg>}
                  label="Bluesky" postedLabel="On Bluesky"
                  posted={bsPosted} loading={bsPosting} onClick={handleBlueskyPost}
                  locked={!tierAllowsSocial(userTier, 'bluesky')}
                  scheduleFailed={failedSchedulePlatforms?.has('bluesky')}
                />
              )}
              {telegramConnected && (
                <SocialPill
                  brand="#229ED9"
                  icon={<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/></svg>}
                  label="Telegram" postedLabel="On Telegram"
                  posted={tgPosted} loading={tgPosting} onClick={handleTelegramPost}
                  locked={!tierAllowsSocial(userTier, 'telegram')}
                  scheduleFailed={failedSchedulePlatforms?.has('telegram')}
                />
              )}
              {instagramConnected && (
                <SocialPill
                  brand="#E1306C"
                  icon={<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M12 0C8.74 0 8.333.015 7.053.072 5.775.132 4.905.333 4.14.63c-.789.306-1.459.717-2.126 1.384S.935 3.35.63 4.14C.333 4.905.131 5.775.072 7.053.012 8.333 0 8.74 0 12s.015 3.667.072 4.947c.06 1.277.261 2.148.558 2.913.306.788.717 1.459 1.384 2.126.667.666 1.336 1.079 2.126 1.384.766.296 1.636.499 2.913.558C8.333 23.988 8.74 24 12 24s3.667-.015 4.947-.072c1.277-.06 2.148-.262 2.913-.558.788-.306 1.459-.718 2.126-1.384.666-.667 1.079-1.335 1.384-2.126.296-.765.499-1.636.558-2.913.06-1.28.072-1.687.072-4.947s-.015-3.667-.072-4.947c-.06-1.277-.262-2.149-.558-2.913-.306-.789-.718-1.459-1.384-2.126C21.319 1.347 20.651.935 19.86.63c-.765-.297-1.636-.499-2.913-.558C15.667.012 15.26 0 12 0zm0 5.838c3.405 0 6.162 2.76 6.162 6.162 0 3.405-2.76 6.162-6.162 6.162-3.405 0-6.162-2.76-6.162-6.162 0-3.405 2.76-6.162 6.162-6.162zM12 16c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm7.846-10.405c0 .795-.646 1.44-1.44 1.44-.795 0-1.44-.646-1.44-1.44 0-.794.646-1.439 1.44-1.439.793-.001 1.44.645 1.44 1.439z"/></svg>}
                  label="Instagram" postedLabel={igReelPosted && igStoryPosted ? 'On Instagram' : igReelPosted ? 'Reel posted' : 'Story posted'}
                  posted={igReelPosted || igStoryPosted}
                  loading={igPosting}
                  onClick={() => {
                    // Same Clip Factory popup as TikTok — plan, render 9:16 with
                    // captions / split-screen, add the CTA overlay, then post as
                    // a Reel. Falls back to the classic IG composer only when
                    // there's no source YouTube video to clip from.
                    if (video.youtube_video_id) setShortsMakerOpen(true)
                    else setIgModalOpen(true)
                  }}
                  locked={!tierAllowsSocial(userTier, 'instagram')}
                />
              )}
              {/* Reel COVER-frame picker — pick the still IG uses as the Reel
                  cover, so the creator never has to scrub for it in the IG app
                  after posting. Shows whenever a 9:16 render exists to scrub
                  (Reels come from HORIZONTAL posts' vertical render, not only
                  from is_vertical rows — that gate hid it for everyone). */}
              {instagramConnected && !!(video as unknown as { instagram_video_url?: string | null }).instagram_video_url && (
                <button
                  onClick={() => setIgCoverOpen(true)}
                  title="Pick the still frame Instagram shows as your Reel cover: no need to edit it in the IG app after posting"
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-full text-[11px] font-semibold border border-[#E1306C]/40 text-[#E1306C] hover:bg-[#E1306C]/10"
                >
                  <ImagePlus size={12} /> Reel cover
                </button>
              )}
              {/* TikTok pill — opens the Clip Factory popup (ShortsStudioModal):
                  plan the best moments, render a 9:16 clip with captions / split
                  screen, add the CTA overlay, then post. The actual TikTok post
                  still happens on TikTokDirectModal (its own dedicated screen
                  with the live privacy dropdown, Music Usage Confirmation and
                  commercial-content toggle) so we stay inside TikTok's
                  app-review rules — the composer never shares UI with IG/Pinterest.
                  Falls back to the /tiktok-publish page only when there's no
                  source YouTube video to clip from. */}
              {tiktokConnected && post?.postId && (
                <SocialPill
                  brand="#000000"
                  icon={<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5.8 20.1a6.34 6.34 0 0 0 10.86-4.43V8.45a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1.84-.34z" /></svg>}
                  label="TikTok"
                  postedLabel="On TikTok"
                  posted={false}
                  loading={false}
                  onClick={() => {
                    if (video.youtube_video_id) setShortsMakerOpen(true)
                    else window.open(`/tiktok-publish/${post.postId}`, '_blank', 'noopener')
                  }}
                  locked={!tierAllowsSocial(userTier, 'tiktok')}
                />
              )}
              {shortsMakerOpen && (
                <ShortsStudioModal
                  videoId={id}
                  youtubeVideoId={(video.youtube_video_id as string) || null}
                  videoTitle={title || ''}
                  tier={userTier}
                  onClose={() => setShortsMakerOpen(false)}
                />
              )}
            </div>
          )}

          {/* Share with brand — assembles every published link for this post
              into a ready-to-send recap message (Copy / Email / open product
              page for Creator Connections). Shown for any post; sits under the
              social pills as the user requested. */}
          {post?.postId && (
            <div className="mt-1 flex items-center gap-2 flex-wrap">
              <button
                onClick={() => setBlogEditOpen(true)}
                title="Edit this post's title and body inside MVP (saves to your site)"
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg whitespace-nowrap border border-[var(--border-2)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors"
              >
                <Pencil size={12} /> Edit post
              </button>
              <button
                onClick={() => setShareBrandOpen(true)}
                title="Send the brand a recap of everywhere this content is live"
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg whitespace-nowrap border border-[var(--border-2)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors"
              >
                <Handshake size={12} /> Share with brand
              </button>
            </div>
          )}
          {shareBrandOpen && post?.postId && (
            <ShareWithBrandModal postId={post.postId} wpUrl={post.url} onClose={() => setShareBrandOpen(false)} />
          )}
          {blogEditOpen && post?.postId && (
            <BlogEditModal postId={post.postId} onClose={() => setBlogEditOpen(false)} />
          )}

          {/* Social preview/edit modal — shown when previewBeforePublish is on
              and the user clicks a non-Instagram social pill. Single instance
              keyed on `previewPlatform`; the platform config (endpoint, brand
              color, label) is resolved inline. */}
          {previewPlatform && post?.postId && (() => {
            const cfg = {
              facebook: { endpoint: '/api/blog/facebook-post', color: '#1877f2', label: 'Facebook',  onPublished: () => setFbPosted(true) },
              threads:  { endpoint: '/api/blog/threads-post',  color: '#000000', label: 'Threads',   onPublished: () => setThPosted(true) },
              twitter:  { endpoint: '/api/blog/twitter-post',  color: '#000000', label: 'X',         onPublished: () => setTwPosted(true) },
              linkedin: { endpoint: '/api/blog/linkedin-post', color: '#0a66c2', label: 'LinkedIn',  onPublished: () => setLiPosted(true) },
              bluesky:  { endpoint: '/api/blog/bluesky-post',  color: '#1185fe', label: 'Bluesky',   onPublished: () => setBsPosted(true) },
              telegram: { endpoint: '/api/blog/telegram-post', color: '#229ED9', label: 'Telegram',  onPublished: () => setTgPosted(true) },
            }[previewPlatform]
            // The Group copy block's fallback when the server's pick is not in:
            // the engine's rules (lib/hashtag-engine), never the spam tags this
            // used to pad with (#amazonfinds, #founditonamazon, #musthave).
            const fbHashtags = pickHashtags({ platform: 'facebook_group', text: (brandNiches || []).join(' '), niches: brandNiches || [] }).tags.map(t => t.tag).join(' ')
            const fbPageLabel = fbAccounts.find(a => a.id === effectiveFbAccountId)?.displayName
              || fbAccounts.find(a => a.isDefault)?.displayName
              || fbAccounts[0]?.displayName
              || 'your connected Page'
            const fbExtras = previewPlatform === 'facebook'
              ? {
                  shareUrl: post.url,
                  shareHashtags: fbHashtags,
                  shareDisclaimer: brandDisclaimer || '#ad #sponsored',
                  facebookGroups: brandFacebookGroups,
                  publishTargetLabel: fbPageLabel,
                  // Let the modal show a Page dropdown when >1 connected Page.
                  facebookPages: fbAccounts.map(a => ({ id: a.id, name: a.displayName || 'Facebook Page', isDefault: a.isDefault })),
                  // Group first, one click (Labs facebook_setup): the Group gets
                  // the affiliate post, the Page gets a post linking to it.
                  groupFirst: canUsePreview('facebook_setup', userTier),
                }
              : {}
            return (
              <SocialPreviewModal
                platform={cfg.label}
                platformKey={previewPlatform}
                brandColor={cfg.color}
                endpoint={cfg.endpoint}
                postId={post.postId}
                onClose={() => setPreviewPlatform(null)}
                onPublished={cfg.onPublished}
                extraBody={previewPlatform === 'facebook' && effectiveFbAccountId ? { socialAccountId: effectiveFbAccountId } : undefined}
                {...fbExtras}
              />
            )
          })()}

          {/* TikTok direct modal — opens when user clicks the TikTok pill on
              a vertical row. Reads the video by id (no blog post needed).
              Has all the TikTok-audit-required controls inline. */}
          {ttModalOpen && (
            <TikTokDirectModal
              videoId={id}
              tier={userTier}
              onClose={() => setTtModalOpen(false)}
              onPosted={() => setTtDirectPosted(true)}
            />
          )}
          {/* IG direct modal — opens when user clicks the IG pill on a
              vertical row. Reads the video by id (no blog post needed). */}
          {igDirectModalOpen && (
            <InstagramDirectModal
              videoId={id}
              onClose={() => setIgDirectModalOpen(false)}
              onPosted={() => setIgDirectPosted(true)}
            />
          )}

          {/* Reel cover-frame picker (loaded client-only via next/dynamic) */}
          {igCoverOpen && (
            <InstagramCoverModal
              videoDbId={id}
              onClose={() => setIgCoverOpen(false)}
            />
          )}

          {/* Instagram publish modal — opens when user clicks the IG pill */}
          {igModalOpen && post?.postId && (
            <InstagramPublishModal
              postId={post.postId}
              videoDbId={id}
              videoKind={video.is_vertical === true ? 'vertical' : 'horizontal'}
              alreadyReeled={igReelPosted}
              alreadyStoried={igStoryPosted}
              igAccounts={igAccounts}
              onClose={() => setIgModalOpen(false)}
              onPublishStart={() => setIgPosting(true)}
              onPublishEnd={() => setIgPosting(false)}
              onReelPosted={() => setIgReelPosted(true)}
              onStoryPosted={(affiliateUrl) => {
                setIgStoryPosted(true)
                setIgStorySticker(affiliateUrl)
              }}
            />
          )}

          {/* Post-Story sticker prompt — shown after a Story publish completes */}
          {igStorySticker && (
            <div className="rounded-xl border border-[#E1306C]/30 bg-[#E1306C]/5 p-3 flex items-start gap-3">
              <AlertCircle size={14} className="text-[#E1306C] mt-0.5 flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-1">Story posted: add the affiliate link sticker on your phone (5 sec)</p>
                <p className="text-[11px] text-[#6e6e73] dark:text-[#ebebf0] mb-2 leading-relaxed">
                  Instagram&apos;s API doesn&apos;t expose link stickers. Open Instagram → your Story → tap sticker icon → Link sticker → paste:
                </p>
                <div className="flex items-center gap-2 flex-wrap">
                  <code className="text-[11px] font-mono px-2 py-1 rounded bg-white dark:bg-[#1c1c1e] border border-gray-200 dark:border-white/10 text-[#7C3AED] truncate max-w-[260px]">
                    {igStorySticker}
                  </code>
                  <button
                    onClick={() => { navigator.clipboard.writeText(igStorySticker); }}
                    className="text-[11px] font-semibold px-2 py-1 rounded bg-[#E1306C] text-white hover:opacity-90"
                  >
                    Copy
                  </button>
                  <button
                    onClick={() => setIgStorySticker(null)}
                    className="text-[11px] text-[#86868b] hover:text-[#1d1d1f]"
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>{/* end flex-col wrapper */}
      </div>
      {/* Schedule modal — rendered at the row root so its z-50 overlay
          covers the whole viewport. Mounted only when opened so unopened
          rows pay zero cost. */}
      <ScheduleModal
        videoId={id}
        videoTitle={title}
        connectedChannels={connectedChannels}
        userTier={userTier}
        existingPostId={post?.postId ?? null}
        siteId={siteId}
        includeImages={includeImages}
        onIncludeImagesChange={setIncludeImagesTouched}
        // Same per-post controls as the card's Generate-now panel, so a user
        // who schedules straight from the fork can still set a custom thumbnail,
        // category and tags. They persist to the youtube_videos row → applied
        // when the scheduled post generates.
        optionsSlot={!post ? (
          <div className="flex items-center gap-x-4 gap-y-2 flex-wrap">
            <span className="inline-flex items-center gap-1">
              <BlogThumbUpload videoId={id} initialUrl={(video.blog_thumbnail_url as string | null) ?? null} />
              <InfoTip>Optional. This becomes the blog post&rsquo;s featured image. If you don&rsquo;t upload one, MVP uses your YouTube thumbnail as the post thumbnail.</InfoTip>
            </span>
            <span className="inline-flex items-center gap-1">
              <CategoryPicker
                videoId={id}
                initial={(video.selected_category as string | null) ?? null}
                brandNiches={brandNiches}
                customCategories={customCategories}
                onCustomCategoryAdded={onCustomCategoryAdded}
                hasPublishedPost={false}
              />
              <InfoTip>Which blog category this post files under. Leave it and MVP picks the best fit from your brand&rsquo;s niches.</InfoTip>
            </span>
            <span className="inline-flex items-center gap-1">
              <BrandTagsInput videoId={id} initial={(video.brand_tags as string | null) ?? null} />
              <InfoTip>Extra keywords/brands to weave into this post for SEO. Optional, comma-separated.</InfoTip>
            </span>
          </div>
        ) : undefined}
        open={scheduleOpen}
        onClose={() => setScheduleOpen(false)}
        onScheduled={(result) => {
          // The modal's POST returned ok + the schedule-publish route
          // wrote a blog_posts row with scheduled_for set. Push the
          // new post into the parent's posts map so this row's badge
          // appears immediately (no full reload needed). We hand the
          // schedule fields to onGenerated which merges them in.
          //
          // The parent's onGenerated signature only takes (videoId,
          // url, title, postId) so the scheduledFor/scheduleMode hop
          // through a quick window-level patch below — kept inline so
          // we don't have to widen every onGenerated caller.
          setScheduleOpen(false)
          // CASCADE-ONLY SCHEDULES THE SOCIALS, NOT THE POST. With a live post
          // (existingPostId set), schedule-cascade-only never touches
          // scheduled_for, so patching it here put a "Scheduled" pill on a
          // published post and hid its Publish-to-all and Schedule-socials
          // buttons until a reload.
          if (post?.postId) return
          // Defer to the next tick so onClose's setState has flushed.
          // The patch event handler in the parent's posts state writer
          // merges scheduled_for + schedule_mode in alongside the
          // standard generate-completion fields.
          window.dispatchEvent(new CustomEvent('mvp-schedule-applied', {
            detail: {
              videoId: id,
              scheduledFor: result.scheduledFor,
              scheduleMode: result.mode,
            },
          }))
        }}
      />
      {/* Publish-All options — pick platforms + the Facebook affiliate-link
          opt-in before the cascade fires (instead of publishing blind). */}
      {publishAllOptionsOpen && (() => {
        const platforms = [
          { key: 'facebook', label: 'Facebook', on: fbConnected && !fbPosted },
          { key: 'linkedin', label: 'LinkedIn', on: linkedInConnected && !liPosted },
          { key: 'threads', label: 'Threads', on: threadsConnected && !thPosted },
          { key: 'twitter', label: 'X', on: twitterConnected && !twPosted },
          { key: 'bluesky', label: 'Bluesky', on: blueskyConnected && !bsPosted },
          { key: 'telegram', label: 'Telegram', on: telegramConnected && !tgPosted },
          { key: 'pinterest', label: 'Pinterest', on: pinterestConnected && !pinPosted },
        ].filter(p => p.on)
        // The affiliate-link CTA is supported on Facebook only. Show the opt-in
        // when Facebook is a live target.
        const affiliateEligible = fbConnected && !fbPosted && !paDisabled.has('facebook')
        const anySelected = platforms.some(p => !paDisabled.has(p.key))
        return (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4" onClick={() => setPublishAllOptionsOpen(false)}>
            <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#1c1c1e] p-5 shadow-xl border border-gray-200 dark:border-white/10" onClick={e => e.stopPropagation()}>
              <h3 className="text-base font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">{post ? 'Publish to all' : 'Generate & publish to all'}</h3>
              <p className="text-[12px] text-[#86868b] dark:text-[#8e8e93] mt-0.5 mb-3">{post ? 'Choose where this post goes and any per-platform options.' : 'We’ll generate the blog post, then publish it everywhere you pick below.'}</p>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#86868b] mb-1.5">Platforms</p>
              <div className="space-y-1.5 mb-3">
                {platforms.map(p => (
                  <label key={p.key} className="flex items-center gap-2.5 p-2 rounded-lg border border-gray-200 dark:border-white/10 cursor-pointer">
                    <input type="checkbox" checked={!paDisabled.has(p.key)} onChange={() => togglePaPlatform(p.key)} className="w-4 h-4 rounded accent-[#7C3AED]" />
                    <span className="text-sm text-[#1d1d1f] dark:text-[#f5f5f7]">{p.label}</span>
                  </label>
                ))}
              </div>
              {affiliateEligible && (
                <p className="text-[11px] text-[#86868b] dark:text-[#8e8e93] mb-3 px-0.5">
                  Where links point (blog, affiliate, or both) is set in <strong className="font-semibold">Link settings</strong> at the top of the page, per platform.
                </p>
              )}
              <div className="flex items-center justify-end gap-2 mt-1">
                <button onClick={() => setPublishAllOptionsOpen(false)} className="px-3 py-2 rounded-lg text-sm font-medium text-[#6e6e73] dark:text-[#ebebf0] hover:bg-black/5 dark:hover:bg-white/5">Cancel</button>
                <button
                  disabled={!anySelected}
                  onClick={() => { setPublishAllOptionsOpen(false); void handlePublishAll({ disabled: paDisabled }) }}
                  className="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-gradient-to-r from-[#7C3AED] to-[#5856d6] disabled:opacity-50"
                >
                  {post ? 'Publish now' : 'Generate & publish'}
                </button>
              </div>
            </div>
          </div>
        )
      })()}
      <ConfirmHost />
    </div>
  )
})

// Display label + brand color for each schedulable platform — used by the
// Scheduled list. Kept in sync with the cron worker's switch statement.
const PLATFORM_META: Record<NonNullable<ScheduledItem['platform']>, { label: string; color: string }> = {
  facebook: { label: 'Facebook', color: '#1877f2' },
  threads:  { label: 'Threads',  color: '#000000' },
  twitter:  { label: 'X',        color: '#000000' },
  linkedin: { label: 'LinkedIn', color: '#0a66c2' },
  bluesky:  { label: 'Bluesky',  color: '#1185fe' },
  telegram: { label: 'Telegram', color: '#229ED9' },
  tiktok:   { label: 'TikTok',   color: '#000000' },
  instagram:{ label: 'Instagram',color: '#E1306C' },
}

const STATUS_PILL: Record<ScheduledItem['status'], { label: string; bg: string; fg: string }> = {
  pending:    { label: 'Pending',    bg: 'bg-[#ff9500]/10', fg: 'text-[#9a5d00]' },
  processing: { label: 'Publishing', bg: 'bg-[#7C3AED]/10', fg: 'text-[#7C3AED]' },
  completed:  { label: 'Published',  bg: 'bg-[#34c759]/10', fg: 'text-[#1f8a3a]' },
  failed:     { label: 'Failed',     bg: 'bg-[#ff3b30]/10', fg: 'text-[#ff3b30]' },
  cancelled:  { label: 'Cancelled',  bg: 'bg-gray-100',     fg: 'text-[#86868b]' },
  // Its own colour and its own word. "Pending" would be a lie (the time has
  // passed) and "Failed" would be one too (nothing failed — WordPress simply
  // never ran its own scheduler, and the post is intact and one click away).
  overdue:    { label: 'Not published yet', bg: 'bg-[#ff3b30]/10', fg: 'text-[#ff3b30]' },
}

function ScheduledList({
  items, loading, error, onRefresh, onCancel, onCancelPost, onPublishNow, publishingNow,
}: {
  items: ScheduledItem[] | null
  loading: boolean
  error: string | null
  onRefresh: () => void
  onCancel: (id: string) => void
  /** Cancel a whole scheduled post: its publish and every queued social. */
  onCancelPost: (blogPostId: string) => Promise<boolean>
  onPublishNow: (blogPostId: string) => Promise<void>
  publishingNow: string | null
}) {
  // History filter (2026-06-07 UX fix). The Scheduled tab kept showing
  // completed rows forever, which made users think a fired schedule was
  // "stuck". Default to pending-only with a toggle to see history. Same
  // mental model as Gmail's "Unread"/"All" split.
  const [showHistory, setShowHistory] = useState(false)
  // Edit a scheduled post's article right here (title + body), no WP admin.
  const [editPostId, setEditPostId] = useState<string | null>(null)
  // Edit a scheduled post's date/time + social platforms.
  const [editSchedule, setEditSchedule] = useState<ScheduledItem | null>(null)
  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-[#86868b] dark:text-[#8e8e93] py-12 justify-center">
        <Loader2 size={16} className="animate-spin" /> Loading scheduled posts…
      </div>
    )
  }
  if (error) {
    return (
      <div className="card p-6 max-w-md flex flex-col items-center text-center gap-3">
        <AlertCircle size={20} className="text-[#ff3b30]" />
        <p className="text-xs text-[#ff3b30]">{error}</p>
        <button onClick={onRefresh} className="text-xs text-[#7C3AED] hover:underline">Retry</button>
      </div>
    )
  }
  if (!items || items.length === 0) {
    return (
      <div className="card p-8 max-w-md flex flex-col items-center text-center gap-3">
        <p className="text-sm font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">No scheduled posts yet</p>
        <p className="text-xs text-[#6e6e73] dark:text-[#ebebf0] max-w-sm leading-relaxed">
          When you publish to a social, tick <strong>Schedule for later</strong> in the preview modal
          to queue it for a future time. The cron worker fires automatically: no need to keep the
          app open.
        </p>
      </div>
    )
  }

  // Apply the pending/all filter BEFORE grouping so a parent that's
  // already published doesn't show with hidden pending children.
  // Overdue rows are never history: they are the live problem on this screen.
  const filteredItems = showHistory
    ? items
    : items.filter(i => i.status === 'pending' || i.status === 'processing' || i.status === 'overdue')

  // ── Cascade grouping (P1.3 — per-row schedule cascade view) ──────────
  // Visually group child rows under their parent so the user can see the
  // tree at a glance: a kind='blog_publish' parent first, then every
  // kind='social' row whose parent_id points at it indented below.
  // Standalone rows (no parent_id, no children) stay flat at top-level.
  // Sort the top-level by pending-first, then most recent.
  const childrenByParent = new Map<string, ScheduledItem[]>()
  const topLevel: ScheduledItem[] = []
  for (const it of filteredItems) {
    if (it.parent_id) {
      const arr = childrenByParent.get(it.parent_id) ?? []
      arr.push(it)
      childrenByParent.set(it.parent_id, arr)
    } else {
      topLevel.push(it)
    }
  }
  // Sort top-level: pending first (oldest-due at top), then by recent.
  const sortedTopLevel = topLevel.sort((a, b) => {
    // Overdue first, then pending. A post that should already be live outranks
    // one that is still waiting its turn.
    const rank = (st: ScheduledItem['status']) => (st === 'overdue' ? 0 : st === 'pending' ? 1 : 2)
    const aPending = rank(a.status)
    const bPending = rank(b.status)
    if (aPending !== bPending) return aPending - bPending
    return new Date(b.scheduled_at).getTime() - new Date(a.scheduled_at).getTime()
  })
  // Build the flat-with-indent render list: each top-level row followed
  // by its children (sorted by scheduled_at ascending so the cascade
  // reads chronologically — parent at t, child1 at t+5min, etc.).
  const sorted: Array<{ item: ScheduledItem; indent: boolean }> = []
  for (const tl of sortedTopLevel) {
    sorted.push({ item: tl, indent: false })
    const kids = childrenByParent.get(tl.id) ?? []
    kids.sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime())
    for (const k of kids) sorted.push({ item: k, indent: true })
  }
  // Orphan children — children whose parent isn't in the items array
  // (could happen if the parent expired off the 100-row limit). Show at
  // the bottom so they're not lost.
  for (const [parentId, kids] of childrenByParent.entries()) {
    if (!topLevel.find(t => t.id === parentId)) {
      for (const k of kids) sorted.push({ item: k, indent: false })
    }
  }

  const pendingCount = items.filter(i => i.status === 'pending').length
  const historyCount = items.length - pendingCount
  return (
    <div className="flex flex-col gap-2">
      {editPostId && (
        <BlogEditModal postId={editPostId} onClose={() => setEditPostId(null)} onSaved={onRefresh} />
      )}
      {editSchedule && editSchedule.blog_post_id && (
        <ScheduleEditModal
          blogPostId={editSchedule.blog_post_id}
          scheduledAt={editSchedule.scheduled_at}
          // What is really queued. A ticked-but-unconnected platform used to
          // show ON here, so it could never be added once it was connected.
          platforms={editSchedule.queued ?? editSchedule.cascade ?? []}
          title={editSchedule.blog_posts?.title ?? null}
          link={editSchedule.blog_posts?.wordpress_url ?? null}
          bodies={editSchedule.cascadeBodies ?? {}}
          onClose={() => setEditSchedule(null)}
          onSaved={onRefresh}
          onCancelPost={onCancelPost}
        />
      )}
      <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
        <div className="flex items-center gap-3 text-xs">
          <p className="text-[#6e6e73] dark:text-[#ebebf0]">
            {pendingCount} pending{showHistory ? ` · ${items.length} shown` : ` · ${historyCount} in history`}
          </p>
          {historyCount > 0 && (
            <button
              onClick={() => setShowHistory(s => !s)}
              className="text-[#7C3AED] hover:underline"
            >
              {showHistory ? 'Hide history' : `Show history (${historyCount})`}
            </button>
          )}
        </div>
        <button onClick={onRefresh} className="text-xs text-[#7C3AED] hover:underline inline-flex items-center gap-1">
          <RefreshCw size={11} /> Refresh
        </button>
      </div>
      {filteredItems.length === 0 && pendingCount === 0 && !showHistory && (
        <div className="card p-6 text-center">
          <p className="text-sm text-[#1d1d1f] dark:text-[#f5f5f7]">No pending posts.</p>
          {historyCount > 0 && (
            <button
              onClick={() => setShowHistory(true)}
              className="mt-2 text-xs text-[#7C3AED] hover:underline"
            >
              Show {historyCount} from history
            </button>
          )}
        </div>
      )}
      {sorted.map(({ item, indent }) => {
        // kind='blog_publish' rows have platform=null (they're the WP
        // publish-itself row in draft-flip mode, not a social push).
        // Render those with the WordPress brand label + icon stand-in.
        // Bulletproof: an unknown/new platform must NEVER crash the whole list
        // (a missing PLATFORM_META key would make `meta` undefined → blank app).
        // Fall back to a capitalised label + neutral accent for anything new.
        const meta = item.kind === 'blog_publish'
          ? { label: 'WordPress', color: '#21759b' }
          : (PLATFORM_META[item.platform ?? 'linkedin']
              ?? { label: item.platform ? item.platform.charAt(0).toUpperCase() + item.platform.slice(1) : 'Social', color: 'var(--accent)' })
        // Handed to the Facebook queue (lib/facebook-queue): not published, not
        // failed, waiting for the creator to send it Group first.
        const queued = item.status === 'completed' && isQueuedNote(item.error_message)
        const pill = queued ? { label: 'In your Facebook queue', bg: 'bg-[#1877F2]/10', fg: 'text-[#1877F2]' } : STATUS_PILL[item.status]
        const dt = formatScheduleTime(item.scheduled_at)
        return (
          <div
            key={item.id}
            className={`card p-4 flex items-start gap-3 ${indent ? 'ml-8 border-l-2 border-l-[#7C3AED]/40' : ''}`}
            title={indent ? 'Child of the parent above. Fires after the parent publishes' : undefined}
          >
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 text-white text-xs font-bold"
              style={{ background: meta.color }}
            >
              {meta.label.charAt(0)}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1 flex-wrap">
                <span className="text-sm font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                  {item.kind === 'blog_publish' ? 'Publish to WordPress' : meta.label}
                </span>
                <span className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full ${pill.bg} ${pill.fg}`}>
                  {pill.label}
                </span>
                <span className="text-[11px] text-[#86868b] dark:text-[#8e8e93]" title={item.status === 'pending' && item.platform === 'instagram' ? IG_SPREAD_WORDS : undefined}>
                  {item.status === 'pending' ? 'Scheduled for ' : ''}{dt}{item.status === 'pending' && item.platform === 'instagram' ? ', or up to 30 minutes after' : ''}
                </span>
              </div>
              <p className="text-xs text-[#6e6e73] dark:text-[#ebebf0] truncate mb-1">
                {item.blog_posts?.title ?? item.youtube_videos?.title ?? (item.video_id ? 'Short (direct)' : 'Untitled post')}
              </p>
              <p className="text-[11px] text-[#86868b] dark:text-[#8e8e93] line-clamp-2 italic">
                &ldquo;{item.body_text.slice(0, 150)}{item.body_text.length > 150 ? '…' : ''}&rdquo;
              </p>
              {item.kind === 'blog_publish' && item.cascade && item.cascade.length > 0 && (
                <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                  <span className="text-[10px] text-[#86868b] dark:text-[#8e8e93]">Then posts to:</span>
                  {item.cascade.map((p) => {
                    const m = PLATFORM_META[p as keyof typeof PLATFORM_META] ?? { label: p.charAt(0).toUpperCase() + p.slice(1), color: 'var(--accent)' }
                    // TICKED IS NOT QUEUED. A platform chosen while it was not
                    // connected has no pending push and will not post; a solid
                    // chip said it would. Dashed, grey, and says so.
                    if (item.queued && !item.queued.includes(p)) {
                      return (
                        <span
                          key={p}
                          title={`${m.label} was ticked but is not queued (it was not connected). Connect it, then Edit schedule to add it.`}
                          className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full border border-dashed border-[#86868b]/60 text-[#86868b]"
                        >
                          {m.label}: not queued
                        </span>
                      )
                    }
                    // Solid chips read clearly in BOTH themes because the brand
                    // color IS the background (theme-independent) with white text.
                    // The black-branded platforms (X, Threads, TikTok) can't use a
                    // black chip — it vanishes on a dark card — so they get a
                    // theme-aware neutral chip instead.
                    const neutral = m.color === '#000000'
                    return neutral ? (
                      <span
                        key={p}
                        className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#1d1d1f] text-white dark:bg-white/20 dark:text-white"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-white/80" />
                        {m.label}
                      </span>
                    ) : (
                      <span
                        key={p}
                        className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full text-white"
                        style={{ backgroundColor: m.color }}
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-white/90" />
                        {m.label}
                      </span>
                    )
                  })}
                </div>
              )}
              {/* No socials queued with this post — say so explicitly so a blank
                  card reads as intentional, not broken. Only on the blog publish
                  row (social child rows obviously don't cascade further). */}
              {item.kind === 'blog_publish' && (!item.cascade || item.cascade.length === 0) && (
                <p className="text-[10px] text-[#86868b] dark:text-[#8e8e93] mt-2">
                  No socials scheduled with this post.
                </p>
              )}
              {/* On a COMPLETED row this is not an error: the post went out and
                  something about it is not what was asked for (an X post whose
                  image could not attach). Red would say the post failed, which
                  would send the creator to re-publish a post that is already
                  live. Amber, and a different lead-in word. */}
              {item.error_message && queued && (
                <p className="text-[11px] mt-2" style={{ color: '#1877F2' }}>
                  {queuedWords(item.error_message)} <a href="/meta" className="font-semibold underline">Open Meta Hub</a>
                </p>
              )}
              {item.error_message && !queued && (
                <p
                  className="text-[11px] mt-2 break-all"
                  style={{ color: item.status === 'completed' ? '#d97706' : '#ff3b30' }}
                >
                  {item.status === 'completed' ? '' : '⚠ '}{item.error_message}
                </p>
              )}
            </div>
            <div className="flex items-center gap-3 flex-shrink-0">
              {/* Edit the article right here (title + body) — saves to MVP and
                  re-pushes to WordPress. Replaces the old dead-end "Manage in
                  Video to Blog" label so scheduled posts are actually editable. */}
              {item.kind === 'blog_publish' && item.blog_post_id && (
                <button
                  onClick={() => setEditPostId(item.blog_post_id)}
                  className="text-xs font-medium text-[#7C3AED] hover:underline"
                >
                  Edit post
                </button>
              )}
              {item.kind === 'blog_publish' && item.blog_post_id && item.status === 'pending' && (
                <button
                  onClick={() => setEditSchedule(item)}
                  className="text-xs font-medium text-[#7C3AED] hover:underline"
                >
                  Edit schedule
                </button>
              )}
              {/* The post is sitting unpublished on their site right now. Naming
                  the problem without offering the one-click fix would leave
                  them doing what the creator who reported this did: opening
                  WP Admin through their host to work out what MVP meant. */}
              {item.status === 'overdue' && item.blog_post_id && (
                <button
                  onClick={() => void onPublishNow(item.blog_post_id)}
                  disabled={publishingNow === item.blog_post_id}
                  className="text-xs font-semibold text-white rounded-full px-3 py-1 disabled:opacity-60"
                  style={{ backgroundColor: '#ff3b30' }}
                >
                  {publishingNow === item.blog_post_id ? 'Publishing…' : 'Publish it now'}
                </button>
              )}
              {item.status === 'pending' && !item.synthetic && (
                <button
                  onClick={() => onCancel(item.id)}
                  className="text-xs text-[#86868b] dark:text-[#8e8e93] hover:text-[#ff3b30] transition-colors"
                >
                  Cancel
                </button>
              )}
              {/* A post scheduled with nothing queued is listed from the post
                  itself and had no Cancel at all (support, 2026-11-21: a
                  creator moved one to 3032 to stop it). This cancels the
                  whole schedule, WordPress included. */}
              {item.status === 'pending' && item.synthetic && item.kind === 'blog_publish' && item.blog_post_id && (
                <button
                  onClick={() => void onCancelPost(item.blog_post_id as string)}
                  className="text-xs text-[#86868b] dark:text-[#8e8e93] hover:text-[#ff3b30] transition-colors"
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

const DISMISSED_KEY = 'affiliateos_dismissed_videos'
function getDismissed(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) || '[]')) } catch { return new Set() }
}
function saveDismissed(set: Set<string>) {
  try { localStorage.setItem(DISMISSED_KEY, JSON.stringify([...set])) } catch {}
}

// ── Main page ─────────────────────────────────────────────────────────────────
/** Suspense-safe deep-link watcher. useSearchParams needs a Suspense boundary on
 *  this page (the rest of the app wraps it the same way), so isolate it here and
 *  render it inside <Suspense>. Fires onParams on mount AND on every soft nav —
 *  so a "Social Push" click while already on /content re-applies the ?tab.
 *  Renders nothing. */
function TabQueryWatcher({ onParams }: { onParams: (params: URLSearchParams) => void }) {
  const searchParams = useSearchParams()
  useEffect(() => { onParams(new URLSearchParams(searchParams.toString())) }, [searchParams, onParams])
  return null
}

/** Where a post is live, for the "Published" badge on a post-only card, from
 *  the platforms it is recorded on. Same order and names as the video cards. */
const PUBLISHED_ORDER: Array<[string, string]> = [
  ['facebook', 'Facebook'], ['instagram', 'Instagram'], ['x', 'X'], ['twitter', 'X'], ['linkedin', 'LinkedIn'],
  ['threads', 'Threads'], ['bluesky', 'Bluesky'], ['telegram', 'Telegram'], ['pinterest', 'Pinterest'],
]
function publishedChannels(posted: string[] | undefined, pinned: boolean, onWordPress: boolean): string[] {
  const have = new Set((posted ?? []).map((p) => String(p).toLowerCase()))
  if (pinned) have.add('pinterest')
  const out: string[] = onWordPress ? ['WordPress'] : []
  for (const [key, label] of PUBLISHED_ORDER) if (have.has(key) && !out.includes(label)) out.push(label)
  return out
}

export default function ContentPage() {
  const supabase = createBrowserClient()
  const { confirm, ConfirmHost } = useConfirm()
  const [videos, setVideos] = useState<Record<string, unknown>[]>([])
  // Video IDs whose product has a LIVE Creator Connections campaign — drives the
  // "CC campaign" badge. Filled by a batched, server-side check that resolves
  // each video's ASIN (stored, direct link, or by resolving its geni.us).
  const [ccVideoSet, setCcVideoSet] = useState<Set<string>>(new Set())
  const [posts, setPosts] = useState<Record<string, { url: string; title: string; postId?: string; wpPostId?: number; indexed?: boolean | null; coverage?: string | null; bodyImagesCount?: number | null; imagesHostedCount?: number | null; imagesStatus?: string | null; scheduledFor?: string | null; scheduleMode?: string | null; /** Real WP/DB publish timestamp — used to sort the Recent section by blog publish date instead of video publish date. 2026-06-07. */ publishedAt?: string | null; facebookPostId?: string; pinterestPinId?: string; threadsPostId?: string; linkedInPostId?: string; twitterPostId?: string; blueskyPostUri?: string; telegramMessageId?: string; instagramReelId?: string; instagramStoryId?: string }>>({})
  // Per-post map of platforms whose MOST RECENT scheduled push failed.
  // Drives the ⚠ warning next to the social pill in VideoCard. Filled
  // by load() from scheduled_posts. 2026-06-07 UX fix — previously the
  // user only saw failed scheduled pushes in the bell or by clicking
  // into the Scheduled tab.
  const [failedSchedules, setFailedSchedules] = useState<Record<string, Set<string>>>({})
  const [wpSiteUrl, setWpSiteUrl] = useState('')
  const [fbConnected, setFbConnected] = useState(false)
  const [pinterestConnected, setPinterestConnected] = useState(false)
  const [threadsConnected, setThreadsConnected] = useState(false)
  const [linkedInConnected, setLinkedInConnected] = useState(false)
  const [twitterConnected, setTwitterConnected] = useState(false)
  const [blueskyConnected, setBlueskyConnected] = useState(false)
  const [telegramConnected, setTelegramConnected] = useState(false)
  const [instagramConnected, setInstagramConnected] = useState(false)
  const [tiktokConnected, setTiktokConnected] = useState(false)
  /** Connected Facebook Pages for the per-post account picker (Pro). Empty
   *  for non-Pro users or those with a single page — the picker only shows
   *  when there's a real choice to make. */
  const [fbAccounts, setFbAccounts] = useState<Array<{ id: string; externalId: string; displayName: string | null; isDefault: boolean }>>([])
  const [igAccounts, setIgAccounts] = useState<Array<{ id: string; externalId: string; displayName: string | null; isDefault: boolean }>>([])
  const [userTier, setUserTier] = useState<Tier>('trial')
  const [brandNiches, setBrandNiches] = useState<string[]>([])
  const [customCategories, setCustomCategories] = useState<string[]>([])
  const [brandDisclaimer, setBrandDisclaimer] = useState('')
  const [brandFacebookGroups, setBrandFacebookGroups] = useState<Array<{ name: string; url: string }>>([])
  // Brand Profile "Images per article" pref (blog_profiles.blog_image_count):
  // null = Default/auto, 0 = text-only, 1..N = explicit. Seeds each video's
  // "Include photos" checkbox so an explicit ≥1 actually produces images.
  const [blogImagePref, setBlogImagePref] = useState<number | null>(null)
  const [checks, setChecks] = useState<ReadinessCheck | null>(null)
  const [syncing, setSyncing] = useState(false)
  // Pro multi-channel: connected channels for the "sync a specific channel"
  // picker. Only rendered when the user has more than one.
  const [ytChannels, setYtChannels] = useState<Array<{ id: string; channelId: string; channelTitle: string; isDefault: boolean }>>([])
  const [fromLinkOpen, setFromLinkOpen] = useState(false)
  const [syncProgress, setSyncProgress] = useState<{ pulled: number; pages: number } | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  // Header "Refresh" busy state — set while it pulls newly-uploaded videos from
  // YouTube (the incremental sync below), so the button shows it's working.
  const [refreshing, setRefreshing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [nextPageToken, setNextPageToken] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())
  const [pinPreview, setPinPreview] = useState<PinPreviewData | null>(null)
  const [pinPublishingFor, setPinPublishingFor] = useState<string | null>(null)
  // Rows (by postId) whose pin has been published this session — drives the
  // "Pinned" state on the OrphanPostShare Pinterest pill for video-less posts.
  const [pinnedPostIds, setPinnedPostIds] = useState<Set<string>>(new Set())
  const [fixingCategories, setFixingCategories] = useState(false)
  const [fixCatResult, setFixCatResult] = useState<string | null>(null)
  // Category-fix preview modal — dryRun the recategorize endpoint so the
  // user sees exactly which posts go where before any WP write happens.
  const [catPreview, setCatPreview] = useState<{ title: string; category: string }[] | null>(null)
  const [catPreviewLoading, setCatPreviewLoading] = useState(false)
  const [catApplying, setCatApplying] = useState(false)
  // Global "Brand message settings" — the recap template every per-post
  // "Share with brand" modal pre-fills from.
  const [brandSettingsOpen, setBrandSettingsOpen] = useState(false)
  const [autoPilotOpen, setAutoPilotOpen] = useState(false)
  const [autoPilotOn, setAutoPilotOn] = useState(false)

  // Reflect the auto-pilot ON state on the toolbar button (green + "ON") so the
  // user can see it's active at a glance, without opening the modal.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch('/api/blog/autopilot')
        const d = await res.json()
        if (!cancelled && d.autopilot) setAutoPilotOn(d.autopilot.enabled === true)
      } catch { /* leave off */ }
    })()
    return () => { cancelled = true }
  }, [])
  const [linkModeOpen, setLinkModeOpen] = useState(false)
  // Affiliate-link repair — dryRun finds posts whose buy link is broken (a dead
  // amazon.com/dp/UNDERWATER) or is not the style the creator chose, and
  // previews old→new before writing. `reason` says which of the two, so the
  // modal can tell a repair apart from a switch.
  const [affPreview, setAffPreview] = useState<{ postId: string; title: string; oldUrl: string; newUrl: string; reason?: string }[] | null>(null)
  const [affSelected, setAffSelected] = useState<Set<string>>(new Set())
  const [affPreviewLoading, setAffPreviewLoading] = useState(false)
  const [affApplying, setAffApplying] = useState(false)
  /** The creator's chosen style, named by the server ("Geniuslink", "Passport
   *  links"), so the modal states what the links are being moved TO rather than
   *  leaving them to read it off two URLs. */
  const [affStyleLabel, setAffStyleLabel] = useState<string | null>(null)
  // What is actually published, counted link by link. Separate state from the
  // preview rows because the two answer different questions and the preview
  // rows were being read as if they answered this one: a creator was told
  // "3 already correct" about a site whose pages carried raw Amazon links,
  // because on those three posts the single link examined happened to pass.
  const [affCensusNote, setAffCensusNote] = useState<string | null>(null)
  /** How far the batched apply has got. Hundreds of posts take minutes, and a
   *  button that just sits there is how someone concludes it has hung. */
  const [affProgress, setAffProgress] = useState<{ done: number; total: number } | null>(null)
  const [activeTab, setActiveTab] = useState<'horizontal' | 'vertical' | 'posts' | 'scheduled'>('horizontal')
  // Multi-site (Pro): the blog fresh generations + scheduled posts target.
  // SitePicker auto-selects the default for 2+ site users; null (single-site)
  // falls back to the default server-side.
  const [siteId, setSiteId] = useState<string | null>(null)

  // Deep-link: /content?tab=posts (sidebar "Social Push") opens the Blog-to-Social
  // tab; ?new=link opens the from-link modal. Applied by <TabQueryWatcher> below —
  // it lives in a Suspense boundary (useSearchParams needs one on this page) and
  // fires on mount AND on every soft navigation, so clicking Social Push while
  // ALREADY on /content switches the tab (App Router soft-nav doesn't remount).
  // ?video=<id> (from Launchpad's "Create the blog post" handoff): scroll that
  // video's card into view and flash a highlight so the creator lands on it.
  const [focusVideoId, setFocusVideoId] = useState<string | null>(null)
  const applyDeepLink = useCallback((params: URLSearchParams) => {
    const t = params.get('tab')
    if (t === 'vertical') { window.location.replace('/instagram-burner'); return }
    if (t === 'posts' || t === 'scheduled' || t === 'horizontal') setActiveTab(t)
    if (params.get('new') === 'link') setFromLinkOpen(true)
    const v = params.get('video')
    if (v) setFocusVideoId(v)
    // ?q=<title> (from the SEO page's "Share it"): open on that post.
    const q = params.get('q')
    if (q) setPostSearch(q)
  }, [])
  useEffect(() => {
    if (!focusVideoId) return
    // The list loads async — retry briefly until the card exists.
    let tries = 0
    const tick = () => {
      const el = document.getElementById(`video-${focusVideoId}`)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        el.classList.add('ring-2', 'ring-[#7C3AED]', 'ring-offset-2')
        setTimeout(() => el.classList.remove('ring-2', 'ring-[#7C3AED]', 'ring-offset-2'), 4000)
        setFocusVideoId(null)
        return
      }
      if (++tries < 25) setTimeout(tick, 200)
    }
    tick()
  }, [focusVideoId])
  useEffect(() => {
    const url = activeTab === 'horizontal' ? '/content' : `/content?tab=${activeTab}`
    window.history.replaceState(null, '', url)
    // replaceState doesn't notify React Router or the sidebar, so the sidebar's
    // active highlight (Blog Post Generator vs Social Push, which share /content)
    // would go stale on a tab switch. Emit an event the sidebar listens for so
    // it re-evaluates which item is active.
    window.dispatchEvent(new Event('mvp:locationchange'))
  }, [activeTab])
  // Scheduled posts list (loaded on demand when the Scheduled tab opens)
  const [scheduledItems, setScheduledItems] = useState<ScheduledItem[] | null>(null)
  const [publishingNow, setPublishingNow] = useState<string | null>(null)
  const [scheduledLoading, setScheduledLoading] = useState(false)
  const [scheduledError, setScheduledError] = useState<string | null>(null)
  const [allBlogPosts, setAllBlogPosts] = useState<{ id: number; title: string; link: string; date: string; thumbnail: string | null; videoId: string | null; rewriteCount?: number; mvpId?: string | null; posted?: string[]; pinnedPersisted?: boolean }[]>([])
  // SEO score per post (slug → score) for the Library card badge. Loaded once
  // when the Posts tab opens, from the same /api/seo/overview the SEO hub uses.
  const [seoScores, setSeoScores] = useState<Record<string, number>>({})
  const [seoScoresLoaded, setSeoScoresLoaded] = useState(false)
  useEffect(() => {
    if (activeTab !== 'posts' || seoScoresLoaded) return
    setSeoScoresLoaded(true)
    ;(async () => {
      try {
        // summaryOnly=1 → cheap slug→score read (no GSC/sitemap/WP/upsert).
        // The badge only needs the score; the full SEO hub call is 120s.
        const res = await fetch('/api/seo/overview?summaryOnly=1')
        const d = await res.json()
        if (!Array.isArray(d?.posts)) return
        const map: Record<string, number> = {}
        for (const p of d.posts) if (p?.slug) map[p.slug] = p.score as number
        setSeoScores(map)
      } catch { /* badge is best-effort */ }
    })()
  }, [activeTab, seoScoresLoaded])
  const [rewritingPostId, setRewritingPostId] = useState<number | null>(null)
  // Row-level Rewrite modal (Posts tab). Tracks the post we're about
  // to rewrite + the feedback typed by the Pro user. Modal renders at
  // the bottom of the page.
  const [rewriteModal, setRewriteModal] = useState<{ wpPostId: number; videoId: string; used: number } | null>(null)
  const [rewriteModalFeedback, setRewriteModalFeedback] = useState('')
  const [postsLoading, setPostsLoading] = useState(false)
  const [postsLoaded, setPostsLoaded] = useState(false)
  const [deletingPostId, setDeletingPostId] = useState<number | null>(null)
  const [refreshingImagesId, setRefreshingImagesId] = useState<number | null>(null)
  const [imgToast, setImgToast] = useState<string | null>(null)
  const [selectedPostIds, setSelectedPostIds] = useState<Set<number>>(new Set())
  // Search box for the Posts tab — filters the published list by title.
  const [postSearch, setPostSearch] = useState('')
  // "Blog to Social" declutter: hide posts already fanned out to every connected
  // social (X/Twitter excluded — its free-tier rate limit routinely blocks it, so
  // requiring it would leave posts perpetually "unshared"). Opt-in; off by default
  // so the tab stays the full catalogue until the user asks to focus.
  const [hideShared, setHideShared] = useState(false)
  // Pagination — Posts tab. Render-only optimization: the full set still
  // loads, we just slice what hits the DOM. Before this, 127 VideoCards
  // mounted on every Posts-tab visit (4000+ DOM nodes once you count
  // their buttons + dropdowns + social pills) and the tab took ~1.5s
  // to become interactive. 2026-06-07.
  const [recentPage, setRecentPage] = useState(1)
  const POSTS_PER_PAGE = 20
  // Pagination — Videos tabs (horizontal + vertical). Same render-only trick as
  // the Posts tab: the whole list still loads and every filter/select runs over
  // the full set, we just slice what mounts. VideoCard is heavy (per-card state,
  // platform buttons, dropdowns), so mounting hundreds at once was the biggest
  // remaining jank on this page. 2026-08-19.
  const [videosPage, setVideosPage] = useState(1)
  const VIDEOS_PER_PAGE = 24
  const [bulkDeleting, setBulkDeleting] = useState(false)
  const [bulkRewriting, setBulkRewriting] = useState(false)
  const [bulkRewriteProgress, setBulkRewriteProgress] = useState<{ done: number; total: number } | null>(null)
  const [backfilling, setBackfilling] = useState(false)
  const [selectedVideoIds, setSelectedVideoIds] = useState<Set<string>>(new Set())
  const [bulkGenerating, setBulkGenerating] = useState(false)
  // Bulk Schedule Videos — generate + schedule for un-generated videos
  // (content calendar use case). Different from `bulkScheduleOpen` below
  // which schedules SOCIAL pushes for already-live posts.
  const [bulkScheduleVideosOpen, setBulkScheduleVideosOpen] = useState(false)
  const [bulkGenerateProgress, setBulkGenerateProgress] = useState<{ done: number; total: number } | null>(null)
  // Bulk Set Category — inline picker shown when the user clicks the
  // "Set category" button in the action bar.
  const [bulkCategoryOpen, setBulkCategoryOpen] = useState(false)
  const [bulkCategoryApplying, setBulkCategoryApplying] = useState(false)
  const [bulkCategoryProgress, setBulkCategoryProgress] = useState<{ done: number; total: number } | null>(null)
  // Bulk Schedule — modal opens with date picker + platform multi-select.
  // (Schedules SOCIAL pushes for the selected ALREADY-LIVE posts.)
  const [bulkScheduleOpen, setBulkScheduleOpen] = useState(false)
  // Library filters/sort (applied to the current videos tab — horizontal or vertical)
  const [videoSort, setVideoSort] = useState<'newest' | 'oldest' | 'views' | 'title'>('newest')
  const [videoSearch, setVideoSearch] = useState('')
  // Server-side search results for videos BEYOND the loaded slice — so a big
  // back-catalogue (8k+, only the newest 4k held in the browser) stays fully
  // searchable. Merged into visibleVideos when a query is active.
  const [videoSearchExtra, setVideoSearchExtra] = useState<Record<string, unknown>[]>([])
  const [videoChannel, setVideoChannel] = useState<string>('') // '' = all channels
  // Debounced server-side video search: when the user types ≥2 chars, query the
  // FULL youtube_videos table (not just the loaded newest-4k slice) so any video
  // in an 8k+ catalogue is findable. Cleared when the box empties.
  useEffect(() => {
    const q = videoSearch.trim()
    if (q.length < 2) { setVideoSearchExtra([]); return }
    let cancelled = false
    const t = setTimeout(async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser()
        if (!user || cancelled) return
        // Conservatively strip to alphanumerics + spaces: any PostgREST-reserved
        // char (, . : % _ ( ) etc.) in an .or() value can malform the filter and
        // error the whole request. This is a supplementary query — the precise
        // substring match still runs client-side in displayVideos.
        const term = q.replace(/[^a-z0-9 ]/gi, ' ').replace(/\s+/g, ' ').trim()
        if (!term) { if (!cancelled) setVideoSearchExtra([]); return }
        const like = `%${term}%`
        const { data } = await supabase
          .from('youtube_videos')
          .select('*')
          .eq('user_id', user.id)
          .or(`title.ilike.${like},description.ilike.${like},channel_title.ilike.${like}`)
          .order('published_at', { ascending: false, nullsFirst: false })
          .limit(300)
        if (!cancelled) setVideoSearchExtra((data as Record<string, unknown>[]) ?? [])
      } catch { if (!cancelled) setVideoSearchExtra([]) }
    }, 350)
    return () => { cancelled = true; clearTimeout(t) }
    // supabase client is a stable singleton; intentionally not a dep.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoSearch])
  // Channel filter (multi-channel): 'all' or a youtube channel_id (UC…). Lets a
  // creator view/blog just one channel's videos when several are synced.
  const [channelFilter, setChannelFilter] = useState<string>('all')
  // When on, dismissed (hidden) videos are revealed so they can be brought
  // back — otherwise a dismissed video is invisible with no way to recover it.
  const [showHidden, setShowHidden] = useState(false)

  useEffect(() => { setDismissed(getDismissed()) }, [])

  // Load connected YouTube channels (Pro multi-channel) so the Sync control can
  // offer a per-channel pull. Single-channel users get one entry → no picker.
  useEffect(() => {
    fetch('/api/youtube/channels')
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d?.channels) setYtChannels(d.channels) })
      .catch(() => { /* non-fatal — falls back to the plain Sync button */ })
  }, [])

  // Reset pagination when the Posts-tab search changes — otherwise the
  // user can be sitting on page 4 of "all posts", type a query that
  // returns 8 matches, and see an empty page.
  useEffect(() => {
    setRecentPage(1)
  }, [postSearch])

  // Reset the Videos-tab page whenever the visible set can change out from under
  // it — a new search/channel/sort, or switching between horizontal/vertical —
  // so the user never lands on a now-empty page.
  useEffect(() => {
    setVideosPage(1)
  }, [videoSearch, videoChannel, videoSort, activeTab])

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    // A VIRTUAL ASSISTANT works in the owner's library: the owner's videos,
    // posts and brand (readable to a VA, migration 116), and the owner's
    // connected socials, which every post goes through (lib/agency-publish).
    // Reading by the VA's own id showed them an empty account.
    const who = await fetch('/api/agency/whoami', { cache: 'no-store' }).then((r) => r.json()).catch(() => null) as { isVa?: boolean; ownerId?: string } | null
    const isVa = !!(who?.isVa && who.ownerId)
    const uid = isVa ? (who!.ownerId as string) : user.id

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabase as any

    // Supabase caps a single .select() at 1,000 rows. Channels with more
    // synced videos than that would silently get truncated, so we page
    // through with .range() until we've pulled everything.
    //
    // EXPLICIT COLUMN LIST — we drop `transcript` (50KB+ per video, only
    // used downstream by the AI re-write modal which fetches on demand)
    // and `description` (kept in WP) from the initial pull. For a 500-
    // video creator that's a 25MB→3MB savings on each dashboard load.
    async function fetchAllVideos(): Promise<Record<string, unknown>[]> {
      const PAGE = 1000
      // COLS audit (fixed bug where the read returned 0 rows for every
      // user despite the sync writing thousands):
      //   - DROPPED: status (only on blog_posts), tags (only
      //     generated_tags exists here), face_model_id (doesn't exist),
      //     last_fetched_at (doesn't exist; transcript_fetched_at does
      //     but isn't used by the Library page).
      //   - ADDED: is_vertical — CRITICAL, this is what splits
      //     horizontal/vertical tabs. Was previously missing from the
      //     SELECT so every row landed as "undefined", which the !==
      //     true filter treated as horizontal but never as vertical
      //     (and the SELECT itself was already erroring on the bad
      //     columns, so the bug compounded).
      //
      // Every column in this list is verified against
      // lib/types/database.ts — if you add one here, make sure the
      // regenerated Supabase types include it or the SELECT will error
      // and silently empty the entire Library again.
      const COLS = [
        'id','user_id','youtube_video_id','title','thumbnail_url',
        'published_at','selected_category','product_url','channel_id',
        'duration_seconds','view_count','is_vertical',
        'instagram_video_url','instagram_image_url','instagram_story_image_url',
        // Vertical-kanban (2026-06-06): tiktok_posted_at + instagram_posted_at
        // drive the "vertical video moved to Posts tab" filter. Migrations
        // 082 + 083 stamp these the moment a direct push succeeds.
        'tiktok_posted_at','instagram_posted_at',
        'created_at','updated_at',
      ].join(',')
      // Safety cap: load the newest MAX_VIDEOS only (ordered desc), so a
      // pathological catalogue can't pull tens of thousands of rows into the
      // browser on every Library visit. Real channels sit well under this; if
      // a user ever exceeds it they get the most-recent slice + a notice. The
      // full fix (server-side pagination/virtualization) is the deferred,
      // preview-tested follow-up — this is the guardrail until then.
      // Load the newest 4,000 into the browser for the scrollable list; anything
      // older than that is still fully SEARCHABLE via the server-side search
      // (searchStoredVideos) so a big back-catalogue (8k+) stays reachable
      // without rendering every card at once.
      const MAX_VIDEOS = 4000
      const all: Record<string, unknown>[] = []
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let lastError: any = null
      let truncated = false
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await sb
          .from('youtube_videos')
          .select(COLS)
          .eq('user_id', uid)
          .order('published_at', { ascending: false, nullsFirst: false })
          .range(from, from + PAGE - 1)
        if (error) {
          // Stash for the toast below. Previously a silent break, which
          // hid this exact class of bug for an unknown number of users.
          lastError = error
          console.error('[library] youtube_videos SELECT failed:', error)
          break
        }
        const chunk = (data as unknown as Record<string, unknown>[]) ?? []
        all.push(...chunk)
        if (chunk.length < PAGE) break
        if (all.length >= MAX_VIDEOS) { truncated = true; break }
      }
      if (truncated) {
        toast(`Showing your ${MAX_VIDEOS.toLocaleString()} most recent videos. Older ones aren't in the list, but you can still find any of them with the search box.`)
      }
      if (lastError && all.length === 0) {
        // Surface to the user instead of silently rendering empty state.
        // If the read partially succeeded (some pages OK, later one
        // failed), we keep what we got and don't toast — the user sees
        // partial data, which is better than blank.
        toast.error(`Couldn't load your Library: ${lastError.message || 'unknown DB error'}. Refresh the page or contact support.`)
      }
      return all
    }

    const [vids, { data: brand }, { data: integration }, { data: blogPosts }, liveResp, { data: seoCache }, brandTagRows] = await Promise.all([
      fetchAllVideos(),
      sb.from('brand_profiles').select('name,author_name,niches,tone,custom_categories,affiliate_disclaimer,facebook_groups,blog_image_count').eq('user_id', uid).single(),
      sb.from('integrations').select('wordpress_url,wordpress_username,wordpress_app_password,setup_status,facebook_page_id,pinterest_access_token,pinterest_board_id,threads_access_token,linkedin_access_token,linkedin_person_id,twitter_access_token,twitter_handle,bluesky_handle,bluesky_app_password,telegram_channel_id,instagram_access_token,instagram_user_id,tiktok_access_token,tiktok_open_id,tier').eq('user_id', uid).single(),
      // `scheduled_for` + `schedule_mode` were added in migration 104.
      // Cast to any because the supabase-generated types haven't been
      // regenerated yet — same pattern as other post-migration selects
      // in the codebase. Drop after `gen types` runs.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (sb.from('blog_posts') as any).select('id,video_id,wordpress_url,title,wordpress_post_id,body_images_count,images_hosted_count,images_status,scheduled_for,schedule_mode,published_at,created_at,facebook_post_id,pinterest_pin_id,threads_post_id,linkedin_post_id,twitter_post_id,bluesky_post_uri,telegram_message_id,instagram_reel_id,instagram_story_id').eq('user_id', uid).eq('status', 'published'),
      // Which posts still exist (published) on the live WP site — to reconcile
      // away phantoms (deleted/trashed posts still linger in blog_posts).
      fetch('/api/blog/live-post-ids').then(r => r.ok ? r.json() : null).catch(() => null),
      // Indexing status per published post — refreshed nightly by the cron
      // /api/cron/refresh-indexing and on-demand by the SEO page's Check button.
      // Lets us show a ✓ / ⏳ / ✗ badge on the Content page so users don't have
      // to leave to know whether Google has indexed each post.
      sb.from('post_seo').select('post_id,indexed_state,coverage_state').eq('user_id', uid),
      // Per-video brand tags (migration 160), loaded SEPARATELY from the main
      // youtube_videos COLS select on purpose: that select has no column-drop
      // fallback, so a pre-migration DB (column absent) would empty the whole
      // Library. This self-catches — on any error the tags just start blank.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      // Bounded to the same newest-MAX_VIDEOS window the main list loads (same
      // published_at desc order), so we never pull the user's entire catalog a
      // second time just for tags, and every loaded video still gets its tag.
      (async () => { try { const { data } = await (sb.from('youtube_videos') as any).select('id,brand_tags').eq('user_id', uid).order('published_at', { ascending: false, nullsFirst: false }).limit(4000); return (data as Record<string, unknown>[]) || [] } catch { return [] } })(),
    ])

    // Merge brand_tags into the video rows by id (best-effort; absent → null).
    {
      const tagMap = new Map<string, string | null>()
      for (const r of (brandTagRows as Record<string, unknown>[]) || []) tagMap.set(r.id as string, (r.brand_tags as string | null) ?? null)
      for (const v of vids as Record<string, unknown>[]) (v as Record<string, unknown>).brand_tags = tagMap.get(v.id as string) ?? null
    }

    const b = brand as Record<string, unknown> | null
    const i = integration as Record<string, unknown> | null

    setChecks({
      brandReady: !!(b?.name && (b.niches as string[] || []).length > 0),
      // WordPress check: setup_status='site_ready' is the honest signal
      // post-fix — oauth-callback now writes 'wp_auth_failed' instead of
      // 'site_ready' when the credentials test fails. Falls back to the
      // legacy truthy-check for users who connected BEFORE setup_status
      // was a thing (those rows have setup_status=null but a working AP).
      wpReady: i?.setup_status
        ? i.setup_status === 'site_ready'
        : !!(i?.wordpress_url && i?.wordpress_username),
      videosReady: vids.length > 0,
    })
    setWpSiteUrl((i?.wordpress_url as string) || '')
    // Meta (Facebook/Threads/Instagram) hidden from the public while under
    // review — but visible to admins + the reviewer test account so the flows
    // stay testable.
    const metaOn = metaEnabled({ tier: (i as Record<string, unknown>)?.tier as string | null, email: user?.email })
    setFbConnected(metaOn && !!(i as Record<string, unknown>)?.facebook_page_id)
    setPinterestConnected(!!(i as Record<string, unknown>)?.pinterest_access_token)
    setThreadsConnected(metaOn && !!(i as Record<string, unknown>)?.threads_access_token)
    setLinkedInConnected(!!(i as Record<string, unknown>)?.linkedin_access_token && !!(i as Record<string, unknown>)?.linkedin_person_id)
    setTwitterConnected(!!(i as Record<string, unknown>)?.twitter_access_token)
    setBlueskyConnected(!!(i as Record<string, unknown>)?.bluesky_handle && !!(i as Record<string, unknown>)?.bluesky_app_password)
    setTelegramConnected(!!(i as Record<string, unknown>)?.telegram_channel_id)
    setInstagramConnected(metaOn && !!(i as Record<string, unknown>)?.instagram_access_token && !!(i as Record<string, unknown>)?.instagram_user_id)
    setTiktokConnected(!!(i as Record<string, unknown>)?.tiktok_access_token && !!(i as Record<string, unknown>)?.tiktok_open_id)
    if (isVa) {
      // The VA's session cannot read the owner's integrations row, so the
      // flags above all read "not connected". Ask the server, which reads the
      // owner's connections and sends back only which platforms are on.
      try {
        const d = await fetch('/api/social/connected', { cache: 'no-store' }).then((r) => r.json())
        const on = new Set<string>(Array.isArray(d?.connected) ? d.connected : [])
        setFbConnected(on.has('facebook')); setPinterestConnected(on.has('pinterest')); setThreadsConnected(on.has('threads'))
        setLinkedInConnected(on.has('linkedin')); setTwitterConnected(on.has('twitter')); setBlueskyConnected(on.has('bluesky'))
        setTelegramConnected(on.has('telegram')); setInstagramConnected(on.has('instagram')); setTiktokConnected(on.has('tiktok'))
      } catch { /* the flags stay off, and posting says why */ }
      // The owner's WordPress is set up if they have published posts.
      setChecks((c) => (c ? { ...c, wpReady: c.wpReady || ((blogPosts as unknown[] | null)?.length ?? 0) > 0 } : c))
    }
    const resolvedTier = effectiveTier((i as Record<string, unknown>)?.tier as string)
    setUserTier(resolvedTier)
    // Pro multi-account: load connected Facebook Pages + Instagram accounts so
    // the per-post pickers can offer a choice. Token-stripped; best-effort.
    if (resolvedTier === 'pro' || resolvedTier === 'admin') {
      fetch('/api/social-accounts?platform=facebook')
        .then(r => r.json())
        .then(d => { if (Array.isArray(d?.accounts)) setFbAccounts(d.accounts) })
        .catch(() => {})
      fetch('/api/social-accounts?platform=instagram')
        .then(r => r.json())
        .then(d => { if (Array.isArray(d?.accounts)) setIgAccounts(d.accounts) })
        .catch(() => {})
    }
    setBrandNiches(((b?.niches as string[] | null) ?? []))
    setCustomCategories(((b?.custom_categories as string[] | null) ?? []))
    setBrandDisclaimer((b?.affiliate_disclaimer as string | null) ?? '')
    setBrandFacebookGroups(Array.isArray(b?.facebook_groups) ? (b!.facebook_groups as Array<{ name: string; url: string }>) : [])
    setBlogImagePref(typeof b?.blog_image_count === 'number' ? (b.blog_image_count as number) : null)
    // ONLY VIDEOS PEOPLE CAN WATCH. MVP writes posts only from public videos
    // (lib/video-public), so a scheduled one listed here could only be
    // refused: "...is scheduled on YouTube and goes public...", in red, with
    // a Retry. It joins the list on its own once its time has passed. A video
    // that already has a post stays, so nothing written ever disappears.
    {
      const withPost = new Set(((blogPosts as Array<{ video_id?: string | null }> | null) ?? []).map((p) => p.video_id).filter(Boolean) as string[])
      const now = Date.now()
      const live = (vids as Record<string, unknown>[]).filter((v) => {
        const at = v.published_at ? Date.parse(String(v.published_at)) : NaN
        return !(Number.isFinite(at) && at > now) || withPost.has(String(v.id))
      })
      setVideos(live as typeof vids)
    }

    // Reconcile against the LIVE site: a post deleted/trashed in WordPress still
    // lingers in blog_posts, which would otherwise leave its source video stuck
    // showing "published" with a link to a 404. null = couldn't read the site →
    // keep everything (a transient error must never hide real posts).
    const liveIds: Set<number> | null = (liveResp && Array.isArray(liveResp.liveIds)) ? new Set<number>(liveResp.liveIds) : null

    // Map post_seo by post_id so each video card knows its Google indexing status.
    const seoByPostId = new Map<string, { indexed: boolean | null; coverage: string | null }>()
    for (const r of (seoCache ?? []) as Array<{ post_id: string; indexed_state: string | null; coverage_state: string | null }>) {
      const indexed = r.indexed_state === 'indexed' ? true : r.indexed_state === 'not_indexed' ? false : null
      seoByPostId.set(r.post_id, { indexed, coverage: r.coverage_state })
    }

    const postMap: Record<string, { url: string; title: string; postId?: string; wpPostId?: number; indexed?: boolean | null; coverage?: string | null; bodyImagesCount?: number | null; imagesHostedCount?: number | null; imagesStatus?: string | null; scheduledFor?: string | null; scheduleMode?: string | null; publishedAt?: string | null; facebookPostId?: string; pinterestPinId?: string; threadsPostId?: string; linkedInPostId?: string; twitterPostId?: string; blueskyPostUri?: string; telegramMessageId?: string; instagramReelId?: string; instagramStoryId?: string }> = {}
    for (const p of blogPosts as Record<string, unknown>[] ?? []) {
      // A post SCHEDULED for the future isn't live in WordPress yet (its WP
      // status is 'future'/'draft', so its id isn't in liveIds). Don't drop it
      // as "deleted/trashed" — keep it so the card keeps showing its "Scheduled
      // · …" pill on reload instead of reverting to the fresh Generate/Schedule
      // fork (which is what let Scott accidentally re-schedule the same video).
      const _schedFor = p.scheduled_for as string | null | undefined
      const _isFutureScheduled = !!_schedFor && new Date(_schedFor).getTime() > Date.now()
      // A JUST-published post may not be in the live-site ID set yet (WordPress
      // caching / REST propagation lag, or a WAF hiccup on the live-ids read).
      // Dropping it as "deleted" would flash its video back to "needs posting"
      // moments after a successful publish — the exact "posted item reappears"
      // bug. Give a 20-minute grace: never reconcile-drop a fresh post. After
      // that, if it's genuinely gone from WordPress, reconciliation resumes.
      const _publishedTs = (p.published_at || p.created_at) as string | null | undefined
      const _isRecent = !!_publishedTs && (Date.now() - new Date(_publishedTs).getTime()) < 20 * 60 * 1000
      if (liveIds && p.wordpress_post_id != null && !liveIds.has(p.wordpress_post_id as number) && !_isFutureScheduled && !_isRecent) continue  // deleted/trashed in WordPress
      if (p.video_id && p.wordpress_url) {
        const idx = seoByPostId.get(p.id as string)
        postMap[p.video_id as string] = {
          url: p.wordpress_url as string,
          title: p.title as string,
          postId: p.id as string,
          wpPostId: p.wordpress_post_id as number | undefined,
          indexed: idx?.indexed ?? null,
          coverage: idx?.coverage ?? null,
          // Body-image diagnostic — null = generation hasn't completed yet
          // (or wasn't requested), 0 = ran but produced nothing (real failure
          // worth chasing), >0 = that many in-body images were inserted.
          // Lets the GenerateButton render a small badge so the user can see
          // at a glance whether their "Include photos" tick actually produced
          // images, instead of needing to open the post.
          bodyImagesCount: (p.body_images_count as number | null | undefined) ?? null,
          imagesHostedCount: (p.images_hosted_count as number | null | undefined) ?? null,
          imagesStatus: (p.images_status as string | null | undefined) ?? null,
          // Schedule fields (migration 104) — null unless the post was
          // queued via /api/blog/schedule-publish. The Library uses
          // them to render the "Scheduled · Sat Jun 6 at 10:20 AM" pill
          // and hide the Schedule/Publish-to-all buttons on rows that
          // are already queued.
          scheduledFor: (p.scheduled_for as string | null | undefined) ?? null,
          scheduleMode: (p.schedule_mode as string | null | undefined) ?? null,
          // Real publish timestamp — used by the Recent section sort so
          // newest-published lands first. Falls back to created_at for
          // pre-2026-06 posts where published_at was never written.
          publishedAt: (p.published_at as string | null | undefined) ?? (p.created_at as string | null | undefined) ?? null,
          facebookPostId: p.facebook_post_id as string | undefined,
          pinterestPinId: p.pinterest_pin_id as string | undefined,
          threadsPostId: p.threads_post_id as string | undefined,
          linkedInPostId: p.linkedin_post_id as string | undefined,
          twitterPostId: p.twitter_post_id as string | undefined,
          blueskyPostUri: p.bluesky_post_uri as string | undefined,
          telegramMessageId: p.telegram_message_id as string | undefined,
          instagramReelId: p.instagram_reel_id as string | undefined,
          instagramStoryId: p.instagram_story_id as string | undefined,
        }
      }
    }
    setPosts(postMap)

    // ── Failed-schedule map (2026-06-07) ──────────────────────────────
    // Pull every social-cascade row from scheduled_posts and find the
    // MOST RECENT attempt per (blog_post_id, platform). If the most
    // recent is 'failed', the row's social pill gets a ⚠ in the UI.
    // A later successful retry on the same channel clears it. Limited
    // to last 30 days so the query stays cheap as history grows.
    try {
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60_000).toISOString()
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: schedRows } = await (sb as any)
        .from('scheduled_posts')
        .select('blog_post_id,platform,status,updated_at')
        .eq('user_id', uid)
        .gte('updated_at', thirtyDaysAgo)
        .order('updated_at', { ascending: false })
        .limit(500)
      // Dedup: keep only the FIRST row per (blog_post_id, platform) —
      // that's the most recent attempt thanks to the order desc.
      const seen = new Set<string>()
      const failedMap: Record<string, Set<string>> = {}
      for (const r of ((schedRows ?? []) as Array<{ blog_post_id: string; platform: string | null; status: string }>)) {
        if (!r.blog_post_id || !r.platform) continue
        const key = `${r.blog_post_id}|${r.platform}`
        if (seen.has(key)) continue
        seen.add(key)
        if (r.status === 'failed') {
          if (!failedMap[r.blog_post_id]) failedMap[r.blog_post_id] = new Set()
          failedMap[r.blog_post_id].add(r.platform)
        }
      }
      setFailedSchedules(failedMap)
    } catch (e) {
      console.warn('[library] failed-schedule lookup failed (non-fatal)', e instanceof Error ? e.message : String(e))
    }

    setLoading(false)
  }, [supabase])

  useEffect(() => { load() }, [load])

  // Load the active tab's data on ANY activation — the tab's onClick, the
  // sidebar "Social Push" deep-link (?tab=posts), or a restored ?tab=. The
  // loaders were previously wired ONLY to the tab onClick, so a programmatic
  // tab switch opened the tab but never fetched (showed "No posts live yet").
  useEffect(() => {
    if (activeTab === 'posts' && !postsLoaded && !postsLoading) loadWpPosts()
    if (activeTab === 'scheduled' && scheduledItems === null && !scheduledLoading) loadScheduled()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab])

  // ── Active-tab-aware refresh + auto-refresh on visibility ────────────────
  // Why both: each tab loads from a different source. `load()` reloads
  // videos from Supabase; `loadWpPosts()` reloads published posts from
  // WordPress; `loadScheduled()` reloads scheduled items. The Refresh
  // button used to only call `load()`, so clicking it while on the Posts
  // tab silently did nothing visible — 151 posts in, 151 posts out. Now
  // it fans out per active tab so the visible data actually updates.
  //
  // Auto-refresh on visibilitychange (debounced 30s) covers the common
  // "I left this tab open, scheduled a post elsewhere, came back" case
  // without burning the API on every quick alt-tab.
  const refreshActiveTabRef = useRef<() => void>(() => {})
  const lastAutoRefreshRef = useRef<number>(0)
  refreshActiveTabRef.current = () => {
    // On the video tabs, Refresh should actually pull newly-uploaded YouTube
    // videos (not just re-read the DB) — that's what a user expects "Refresh"
    // to do here. Pull the newest from YouTube first, then reload the grid.
    if (activeTab === 'horizontal' || activeTab === 'vertical') {
      if (refreshing || syncing) return
      setRefreshing(true)
      void (async () => {
        const got = await syncNewVideos()
        await load()
        if (got > 0) toast.success(`Pulled ${got} new video${got === 1 ? '' : 's'} from YouTube.`)
        setRefreshing(false)
      })()
    } else {
      load() // reload underlying videos anyway (drives counts on other tabs)
    }
    if (activeTab === 'posts' && !postsLoading) loadWpPosts()
    if (activeTab === 'scheduled' && !scheduledLoading) loadScheduled()
  }
  useEffect(() => {
    function onVisible() {
      if (document.visibilityState !== 'visible') return
      // Don't reload while the Share-with-brand modal is open — its auto-find
      // briefly opens an Amazon tab (focus leaves + returns), and a reload here
      // would swap the post list and tear the modal down mid-flow.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if ((window as any).__mvpBrandModalOpen) return
      const now = Date.now()
      // Five minutes: each refocus asks YouTube for the newest videos, from the
      // one daily quota every MVP account shares. The Refresh button is not limited.
      if (now - lastAutoRefreshRef.current < 300_000) return
      lastAutoRefreshRef.current = now
      refreshActiveTabRef.current()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  // Listen for "mvp-schedule-applied" — emitted by ScheduleModal after a
  // successful schedule. Merges the schedule fields into the parent's
  // posts state so the Library row's "Scheduled · X" badge appears
  // immediately, no refresh required. The schedule-publish route already
  // wrote the blog_posts row; this is purely a UI-state sync so the
  // user sees the result without paying for a full load() reload.
  useEffect(() => {
    function onScheduleApplied(e: Event) {
      const detail = (e as CustomEvent<{ videoId: string; scheduledFor: string; scheduleMode: string }>).detail
      if (!detail?.videoId || !detail.scheduledFor) return
      setPosts((prev) => {
        const existing = prev[detail.videoId]
        // If the row hadn't been loaded yet (e.g. user generated +
        // scheduled before load() finished), seed a minimal entry so
        // the row knows it's scheduled. load() will overwrite with the
        // full shape on the next refresh.
        const next = existing ?? { url: '', title: '' }
        return {
          ...prev,
          [detail.videoId]: {
            ...next,
            scheduledFor: detail.scheduledFor,
            scheduleMode: detail.scheduleMode,
          },
        }
      })
    }
    window.addEventListener('mvp-schedule-applied', onScheduleApplied)
    return () => window.removeEventListener('mvp-schedule-applied', onScheduleApplied)
  }, [])

  // Listen for "mvp-social-posted" — emitted by a card's Publish-All after
  // socials post. Merges truthy markers for each posted platform into the
  // parent posts-map so the row's pills stay "posted" when the card remounts
  // (tab switch), and Publish-All stops re-offering them (which also prevents a
  // re-click from double-posting). The routes already wrote the real ids to the
  // DB; a full load() hydrates the exact values later — this is the instant sync.
  useEffect(() => {
    function onSocialPosted(e: Event) {
      const detail = (e as CustomEvent<{ videoId: string; keys: string[] }>).detail
      if (!detail?.videoId || !Array.isArray(detail.keys) || detail.keys.length === 0) return
      setPosts((prev) => {
        const existing = prev[detail.videoId] ?? { url: '', title: '' }
        const patch: Record<string, string> = {}
        for (const k of detail.keys) {
          // Preserve a real id if we already have one; else a truthy marker so
          // `!!post.<key>` reads as posted. Real value hydrates on next load().
          const cur = (existing as Record<string, unknown>)[k]
          patch[k] = typeof cur === 'string' && cur ? cur : 'posted'
        }
        return { ...prev, [detail.videoId]: { ...existing, ...patch } }
      })
    }
    window.addEventListener('mvp-social-posted', onSocialPosted)
    return () => window.removeEventListener('mvp-social-posted', onSocialPosted)
  }, [])

  async function handlePublishPin(description: string, title: string, linkTarget: 'blog' | 'product' | 'shop' = 'blog'): Promise<{ ok: boolean; error?: string }> {
    if (!pinPreview) return { ok: false, error: 'No pin to publish' }
    setPinPublishingFor(pinPreview.postId)
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 70_000)
    try {
      const res = await fetch('/api/blog/pinterest-post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postId: pinPreview.postId,
          postUrl: pinPreview.postUrl,
          title,
          description,
          imageBase64: pinPreview.imageBase64,
          mediaType: pinPreview.mediaType,
          fallbackImageUrl: pinPreview.fallbackImageUrl,
          linkTarget,
        }),
        signal: ctrl.signal,
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) return { ok: false, error: d.error || `Pinterest rejected the pin (${res.status})` }
      setPosts((prev) => {
        const next = { ...prev }
        for (const vid in next) {
          if (next[vid].postId === pinPreview.postId) {
            next[vid] = { ...next[vid], pinterestPinId: d.pinId }
          }
        }
        return next
      })
      // Mark this row pinned so the OrphanPostShare Pinterest pill flips to
      // "Pinned" (video-less rows publish at the page level, so they otherwise
      // never learn the pin succeeded).
      setPinnedPostIds(prev => new Set(prev).add(pinPreview.postId))
      setPinPreview(null)
      // Where the pin went when it is not where it was asked to go.
      if (d.pinTargetNote) toast(d.pinTargetNote as string)
      return { ok: true }
    } catch (e) {
      const aborted = e instanceof DOMException && e.name === 'AbortError'
      return { ok: false, error: aborted ? 'Timed out talking to Pinterest. Try again.' : (errText(e) || 'Publish failed') }
    } finally {
      clearTimeout(timer)
      setPinPublishingFor(null)
    }
  }

  /** Load the user's scheduled posts list. Called when they open the Scheduled tab. */
  // THE LATEST LOAD WINS. A tab click and the tab effect both fire on the first
  // open, and a save refreshes while another load is out; whichever answered
  // last used to win, so an older list could land over a newer one (a removed
  // platform reappearing). Each load takes a ticket and only the newest writes.
  const scheduledLoadSeq = useRef(0)
  async function loadScheduled() {
    const seq = ++scheduledLoadSeq.current
    setScheduledLoading(true)
    setScheduledError(null)
    try {
      const res = await fetch('/api/blog/scheduled-list')
      const data = await res.json().catch(() => ({}))
      if (seq !== scheduledLoadSeq.current) return
      if (!res.ok) throw new Error(data.error || 'Failed to load scheduled posts')
      setScheduledItems((data.scheduled ?? []) as ScheduledItem[])
    } catch (err) {
      if (seq !== scheduledLoadSeq.current) return
      setScheduledError(err instanceof Error ? err.message : 'Failed to load scheduled posts')
    } finally {
      if (seq === scheduledLoadSeq.current) setScheduledLoading(false)
    }
  }

  /** Publish a post WordPress was supposed to publish and did not.
   *
   *  No confirm dialog. The creator already asked for this to be published,
   *  at a time that has passed; this is the product finally doing what it was
   *  told, not a new decision. */
  async function publishNow(blogPostId: string) {
    setPublishingNow(blogPostId)
    try {
      const res = await fetch('/api/blog/publish-now', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blogPostId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.ok) {
        toast.error(data.error || 'Could not publish it. Try again in a moment.')
        return
      }
      // The route re-reads the status from WordPress before answering, so this
      // says "it is live", not "we sent the request".
      toast.success('Published. It is live on your blog now.')
      await loadScheduled()
    } catch (e) {
      toast.error(errText(e) || 'Could not publish it.')
    } finally {
      setPublishingNow(null)
    }
  }

  /** Cancel a whole scheduled post (PATCH schedule-edit { cancel: true }):
   *  WordPress back to draft for a post it holds as scheduled, every queued
   *  row cancelled, and the post's time cleared so nothing publishes it. */
  async function cancelScheduledPost(blogPostId: string): Promise<boolean> {
    if (!(await confirm({
      title: 'Cancel this scheduled post?',
      description: 'It won\'t publish, and none of its social posts go out. The post stays as a draft on your WordPress site, where you can delete it.',
      confirmLabel: 'Cancel post',
      destructive: true,
    }))) return false
    try {
      const res = await fetch('/api/blog/schedule-edit', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blogPostId, cancel: true }),
      })
      const data = await res.json().catch(() => ({ error: `The server did not answer (HTTP ${res.status}). Refresh the list to see what changed.` }))
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not cancel it')
      toast.success('Cancelled. It will not publish, and its social posts will not go out.')
      await loadScheduled()
      return true
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not cancel it', { duration: 12000 })
      return false
    }
  }

  /** Cancel a pending scheduled post. */
  async function cancelScheduled(id: string) {
    if (!(await confirm({
      title: 'Cancel this scheduled post?',
      description: 'It won\'t publish. You can reschedule it from the post list afterwards.',
      confirmLabel: 'Cancel post',
      destructive: true,
    }))) return
    try {
      const res = await fetch('/api/blog/scheduled-cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        // 409: it already ran or was cancelled elsewhere, so this list is out
        // of date. Reload it rather than leave a "Pending" row that is not.
        if (res.status === 409) void loadScheduled()
        throw new Error(data.error || 'Cancel failed')
      }
      // Reflect locally — flip status to cancelled. The route cancels a
      // parent's pending children too, so flip those as well: they used to
      // stay "Pending" under a cancelled parent until the next reload.
      setScheduledItems(items => items?.map(i => (i.id === id || (i.parent_id === id && i.status === 'pending')) ? { ...i, status: 'cancelled' as const } : i) ?? null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Cancel failed')
    }
  }

  // Same ticket rule as loadScheduled: only the newest load writes.
  const wpPostsLoadSeq = useRef(0)
  async function loadWpPosts() {
    const seq = ++wpPostsLoadSeq.current
    setPostsLoading(true)
    try {
      // Fetch WP posts + Supabase video_id map in parallel
      const [res, { data: { user } }] = await Promise.all([
        fetch('/api/wordpress/posts'),
        supabase.auth.getUser(),
      ])
      // An HTML 504 is not JSON; report the status rather than a parse error.
      const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
      if (seq !== wpPostsLoadSeq.current) return
      if (!res.ok || data.error) {
        setFixCatResult(`Failed to load posts: ${data.error || res.status}`)
        setPostsLoaded(true)
        return
      }

      // Map each WP post → its owning blog_posts row (UUID + videoId + rewrite
      // count). Fetch ALL the user's rows (tiny projection) so we can match by
      // wordpress_url too — the URL survives a rebuild that mints a NEW WP post
      // id, whereas a stale wordpress_post_id would orphan the row. The UUID
      // (`mvpId`) lets social pushes target the blog_posts row directly instead
      // of relying on the WP id alone (the "Post not found" cause on video-less
      // guide/comparison/link posts).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      // Also pull the per-platform "posted" markers so video-less rows
      // (OrphanPostShare) can show their pills as already-published on load,
      // not just within the publishing session.
      const { data: sbPosts } = await supabase
        .from('blog_posts')
        .select('id,wordpress_post_id,wordpress_url,video_id,rewrite_count,facebook_post_id,threads_post_id,linkedin_post_id,twitter_post_id,bluesky_post_uri,telegram_message_id,pinterest_pin_id')
        .eq('user_id', user?.id ?? '')

      const sbMap: Record<number, string> = {}
      const rewriteMap: Record<number, number> = {}
      const idByWpId: Record<number, string> = {}
      const idByUrl: Record<string, string> = {}
      // Persisted posted-platform list + pinned flag, keyed by WP id and by URL.
      type SbRow = { id: string; wordpress_post_id: number | null; wordpress_url: string | null; video_id: string | null; rewrite_count: number | null; facebook_post_id?: string | null; threads_post_id?: string | null; linkedin_post_id?: string | null; twitter_post_id?: string | null; bluesky_post_uri?: string | null; telegram_message_id?: string | null; pinterest_pin_id?: string | null }
      const postedFor = (p: SbRow): string[] => {
        const s: string[] = []
        if (p.facebook_post_id) s.push('facebook')
        if (p.pinterest_pin_id) s.push('pinterest')
        if (p.threads_post_id) s.push('threads')
        if (p.linkedin_post_id) s.push('linkedin')
        if (p.twitter_post_id) s.push('twitter')
        if (p.bluesky_post_uri) s.push('bluesky')
        if (p.telegram_message_id) s.push('telegram')
        return s
      }
      const postedByWpId: Record<number, string[]> = {}
      const postedByUrl: Record<string, string[]> = {}
      const pinnedByWpId: Record<number, boolean> = {}
      const pinnedByUrl: Record<string, boolean> = {}
      const normUrl = (u: string | null | undefined) => (u || '').replace(/\/+$/, '').toLowerCase()
      for (const p of (sbPosts ?? []) as SbRow[]) {
        if (p.wordpress_post_id && p.video_id) sbMap[p.wordpress_post_id] = p.video_id
        if (p.wordpress_post_id) {
          rewriteMap[p.wordpress_post_id] = (p.rewrite_count as number) ?? 0
          if (p.id) idByWpId[p.wordpress_post_id] = p.id
          postedByWpId[p.wordpress_post_id] = postedFor(p)
          pinnedByWpId[p.wordpress_post_id] = !!p.pinterest_pin_id
        }
        if (p.id && p.wordpress_url) {
          const key = normUrl(p.wordpress_url)
          idByUrl[key] = p.id
          postedByUrl[key] = postedFor(p)
          pinnedByUrl[key] = !!p.pinterest_pin_id
        }
      }

      // Merge: prefer Supabase map, fall back to WP API result. rewriteCount
      // powers the "X of 3 rebuilds" counter; mvpId is the blog_posts UUID
      // (by URL, else by WP id) used for social pushes. URL first: WordPress
      // numbers posts per blog, so with two blogs the same number can belong
      // to the OTHER blog's row, and a push from this list went out for it.
      const merged = (data.posts ?? []).map((p: { id: number; videoId: string | null; link?: string }) => {
        const urlKey = normUrl(p.link)
        return {
          ...p,
          videoId: sbMap[p.id] ?? p.videoId ?? null,
          rewriteCount: rewriteMap[p.id] ?? 0,
          mvpId: idByUrl[urlKey] ?? idByWpId[p.id] ?? null,
          // Persisted social state for the OrphanPostShare pills.
          posted: postedByUrl[urlKey] ?? postedByWpId[p.id] ?? [],
          pinnedPersisted: pinnedByUrl[urlKey] ?? pinnedByWpId[p.id] ?? false,
        }
      })

      if (seq !== wpPostsLoadSeq.current) return
      setAllBlogPosts(merged)
      setPostsLoaded(true)
    } catch (e) {
      if (seq === wpPostsLoadSeq.current) setFixCatResult(`Failed to load posts: ${errText(e) || String(e)}`)
    } finally {
      if (seq === wpPostsLoadSeq.current) setPostsLoading(false)
    }
  }

  async function rewritePost(wpPostId: number, videoId: string, rewriteFeedback?: string) {
    setRewritingPostId(wpPostId)
    try {
      const res = await generateBlogRequest({
        videoId,
        ...(rewriteFeedback?.trim() ? { rewriteFeedback: rewriteFeedback.trim() } : {}),
      })
      const data = await res.json()
      if (!res.ok) {
        if (data.limitReached) {
          dispatchCapReached(data.error || 'Rewrite limit reached.', {
            cap: data.cap || 'rewrites',
            currentTier: data.currentTier,
            upgrade: data.upgrade,
          })
        } else {
          setFixCatResult(`Rewrite failed: ${data.error || res.status}`)
        }
      } else {
        setFixCatResult(`Rewritten: "${data.title}"`)
        setAllBlogPosts(prev => prev.map(p =>
          p.id === wpPostId ? { ...p, title: data.title, link: data.wordpressUrl ?? p.link } : p
        ))
      }
    } catch {
      setFixCatResult('Rewrite failed.')
    } finally {
      setRewritingPostId(null)
    }
  }

  // Re-run JUST the image step on a published post (for posts that shipped
  // text-only). Grabs real HD frames via the extension when available, else
  // falls back to the product photo, server-side.
  async function refreshImages(wpPostId: number, ytVideoId: string | null) {
    setRefreshingImagesId(wpPostId)
    setImgToast(null)
    try {
      // Frame capture used to live here too — same story as Generate:
      // the route now pulls storyboard frames server-side, no extension /
      // background tab needed.
      void ytVideoId
      const res = await fetch('/api/blog/refresh-images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ wordpressPostId: wpPostId }),
      })
      const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
      setImgToast(res.ok ? `Added ${data.count} image${data.count === 1 ? '' : 's'}: refresh the post to see them.` : (data.error || 'Image refresh failed'))
      // 2026-06-08: bump the local bodyImagesCount so the orange "needs images"
      // warning badge disappears without a full page reload. Same fix pattern
      // as the Co-Pilot auto-refresh (commit cd57807) — DB write success
      // should be reflected in the UI without a manual refresh.
      if (res.ok && typeof data.count === 'number') {
        setPosts(prev => {
          const next = { ...prev }
          for (const [vid, p] of Object.entries(next)) {
            if (p.wpPostId === wpPostId) {
              next[vid] = { ...p, bodyImagesCount: data.count }
              break
            }
          }
          return next
        })
      }
    } catch (e) {
      setImgToast(errText(e) || 'Image refresh failed')
    } finally {
      setRefreshingImagesId(null)
    }
  }

  async function deletePostFromList(wpPostId: number) {
    if (!(await confirm({
      title: 'Delete this post from WordPress?',
      description: 'The post is deleted from your blog permanently (it skips the WordPress trash) and unlinked here.',
      confirmLabel: 'Delete post',
      destructive: true,
    }))) return
    setDeletingPostId(wpPostId)
    try {
      // CHECK THE ANSWER. The row used to leave the list whatever the server
      // said, so a post WordPress refused to delete looked deleted until the
      // next reload brought it back.
      const res = await fetch('/api/blog/delete', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ wpPostId }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({} as { error?: string }))
        toast.error(d.error || `Could not delete the post (HTTP ${res.status}).`)
        return
      }
      setAllBlogPosts(prev => prev.filter(p => p.id !== wpPostId))
    } catch (e) {
      toast.error(errText(e) || 'Could not delete the post.')
    } finally {
      setDeletingPostId(null)
    }
  }

  async function bulkDeleteSelected() {
    if (selectedPostIds.size === 0) return
    if (!(await confirm({
      title: `Delete ${selectedPostIds.size} post${selectedPostIds.size !== 1 ? 's' : ''}?`,
      description: 'These posts are deleted from WordPress permanently (they skip the WordPress trash) and unlinked here. This cannot be undone.',
      confirmLabel: 'Delete posts',
      destructive: true,
    }))) return
    setBulkDeleting(true)
    const ids = [...selectedPostIds]
    let deleted = 0
    // Counted by the answer, not by the attempt: "Deleted 5" over two refusals
    // was the plan, not the result. Failures stay selected for a retry.
    const failed: number[] = []
    let firstError = ''
    for (const wpPostId of ids) {
      try {
        const res = await fetch('/api/blog/delete', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ wpPostId }),
        })
        if (!res.ok) {
          const d = await res.json().catch(() => ({} as { error?: string }))
          failed.push(wpPostId)
          if (!firstError) firstError = d.error || `HTTP ${res.status}`
          continue
        }
        setAllBlogPosts(prev => prev.filter(p => p.id !== wpPostId))
        deleted++
      } catch (e) {
        failed.push(wpPostId)
        if (!firstError) firstError = errText(e) || 'network error'
      }
    }
    setSelectedPostIds(new Set(failed))
    setFixCatResult(`Deleted ${deleted} post${deleted !== 1 ? 's' : ''}.${failed.length ? ` ${failed.length} could not be deleted and are still selected (${firstError}).` : ''}`)
    setBulkDeleting(false)
  }

  async function bulkRewriteSelected() {
    const toRewrite = allBlogPosts.filter(p => selectedPostIds.has(p.id) && p.videoId)
    const skipped = selectedPostIds.size - toRewrite.length
    if (toRewrite.length === 0) {
      setFixCatResult('No selected posts have a linked video. Cannot rewrite.')
      return
    }
    setBulkRewriting(true)
    setBulkRewriteProgress({ done: 0, total: toRewrite.length })
    let success = 0
    let failed = 0
    let firstError = ''
    for (let i = 0; i < toRewrite.length; i++) {
      const post = toRewrite[i]
      setBulkRewriteProgress({ done: i, total: toRewrite.length })
      try {
        const res = await generateBlogRequest({ videoId: post.videoId })
        const data = await res.json().catch(() => ({}))
        if (res.ok) {
          setAllBlogPosts(prev => prev.map(p =>
            p.id === post.id ? { ...p, title: data.title, link: data.wordpressUrl ?? p.link } : p
          ))
          success++
        } else {
          failed++
          if (!firstError) firstError = data.error || `HTTP ${res.status}`
        }
      } catch (e) {
        failed++
        if (!firstError) firstError = errText(e) || 'Network error'
      }
    }
    setBulkRewriteProgress(null)
    setBulkRewriting(false)
    setSelectedPostIds(new Set())
    const parts = [`${success} rewritten`]
    if (failed > 0) parts.push(`${failed} failed${firstError ? ` (${firstError})` : ''}`)
    if (skipped > 0) parts.push(`${skipped} skipped (no video link)`)
    setFixCatResult(parts.join(' · '))
  }

  function toggleVideoSelect(id: string) {
    setSelectedVideoIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  async function bulkGenerateSelected() {
    const toGenerate = visibleVideos.filter(v =>
      selectedVideoIds.has(v.id as string) && !posts[v.id as string]
    )
    if (!toGenerate.length) return
    setBulkGenerating(true)
    setBulkGenerateProgress({ done: 0, total: toGenerate.length })
    let success = 0; let failed = 0; let skipped = 0; let firstError = ''
    for (let i = 0; i < toGenerate.length; i++) {
      const video = toGenerate[i]
      setBulkGenerateProgress({ done: i, total: toGenerate.length })
      try {
        const res = await generateBlogRequest({ videoId: video.id })
        const data = await res.json().catch(() => ({}))
        if (res.ok) {
          setPosts(prev => ({ ...prev, [video.id as string]: { url: data.wordpressUrl ?? '', title: data.title ?? '', postId: data.postId } }))
          success++
        } else if (
          // Review-worthiness gate: short clip, no product, thin transcript.
          // In bulk this is a SKIP, not a failure — these are exactly the
          // videos that used to flood the blog with contentless posts.
          data.reason === 'not_reviewable'
          || /short clip with no product attached/i.test(String(data.error || ''))
        ) {
          skipped++
        } else {
          failed++
          if (!firstError) firstError = data.error || `HTTP ${res.status}`
        }
      } catch (e) {
        failed++
        if (!firstError) firstError = errText(e) || 'Network error'
      }
    }
    setBulkGenerateProgress(null)
    setBulkGenerating(false)
    setSelectedVideoIds(new Set())
    if (failed > 0 || skipped > 0) {
      const parts = [`${success} generated`]
      if (skipped > 0) parts.push(`${skipped} skipped (short clips with no product, add the product link to the video description to include them)`)
      if (failed > 0) parts.push(`${failed} failed${firstError ? ` (${firstError})` : ''}`)
      setFixCatResult(parts.join(' · '))
    }
  }

  /**
   * Bulk Set Category — applies the same category to every selected video.
   * For videos that already have a published post, the change pushes to
   * WordPress via /api/blog/update-category (same as the per-card picker).
   */
  async function bulkSetCategory(category: string) {
    const ids = visibleVideos.filter(v => selectedVideoIds.has(v.id as string)).map(v => v.id as string)
    if (!ids.length) return
    setBulkCategoryApplying(true)
    setBulkCategoryProgress({ done: 0, total: ids.length })
    let success = 0; let failed = 0; let firstError = ''
    for (let i = 0; i < ids.length; i++) {
      setBulkCategoryProgress({ done: i, total: ids.length })
      try {
        const res = await fetch('/api/blog/update-category', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ videoId: ids[i], category }),
        })
        const data = await res.json().catch(() => ({}))
        if (res.ok) success++
        else { failed++; if (!firstError) firstError = data.error || `HTTP ${res.status}` }
      } catch (e) {
        failed++
        if (!firstError) firstError = errText(e) || 'Network error'
      }
    }
    setBulkCategoryProgress(null)
    setBulkCategoryApplying(false)
    setBulkCategoryOpen(false)
    setFixCatResult(`Category "${category}" applied to ${success}${failed > 0 ? ` · ${failed} failed${firstError ? ` (${firstError})` : ''}` : ''}`)
    // Refresh video rows so the picker shows the new category
    await load()
  }

  async function backfillVideoLinks() {
    setBackfilling(true)
    setFixCatResult(null)
    try {
      const res = await fetch('/api/blog/backfill-video-links', { method: 'POST' })
      const data = await res.json()
      if (!res.ok) { setFixCatResult(`Backfill failed: ${data.error}`); return }
      if (data.linked === 0) {
        setFixCatResult(data.message || 'All posts already have video links.')
      } else {
        setFixCatResult(`Linked ${data.linked} posts to videos (${data.skipped} couldn't be matched). Reload to see Rewrite buttons.`)
        // Reload posts so videoIds populate
        setPostsLoaded(false)
        await loadWpPosts()
      }
    } catch { setFixCatResult('Backfill failed.') }
    finally { setBackfilling(false) }
  }

  function toggleSelect(id: number) {
    setSelectedPostIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  // Incremental "get my newest videos" pull, wired to the header Refresh on the
  // video tabs. New uploads always sort to the TOP of the channel feed, so we
  // grab the newest page(s) and stop the moment a page brings nothing new —
  // a 3,000-video channel refreshes in one or two API calls instead of a full
  // 60-page back-catalogue crawl (that's what the separate "Sync videos" button
  // is for). `fresh: true` skips the 5-min first-page cache so a video uploaded
  // seconds ago actually comes through.
  async function syncNewVideos(): Promise<number> {
    let token: string | null = null
    let pages = 0
    let totalNew = 0
    try {
      do {
        const res = await fetch('/api/youtube/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fresh: true, ...(token ? { pageToken: token } : {}) }),
        })
        const data: { newCount?: number; synced?: number; nextPageToken?: string | null; error?: string } =
          await res.json().catch(() => ({}))
        if (data.error) break
        totalNew += Number(data.newCount || 0)
        token = data.nextPageToken ?? null
        pages += 1
        // Reached the already-synced part of the catalogue — stop.
        if (!data.newCount) break
      } while (token && pages < 5)
    } catch { /* non-fatal — the DB reload still runs */ }
    return totalNew
  }

  async function syncVideos(channelId?: string) {
    setSyncing(true)
    setSyncProgress({ pulled: 0, pages: 0 })
    try {
      // Loop through every page of the channel feed so large channels
      // (1,000+ videos) come down in one click instead of needing the
      // user to click "Load more" 20 times. Hard cap at 300 pages
      // (~15,000 videos) as a safety belt — big back-catalogues (8k+) sync
      // fully in one pass.
      let token: string | null = null
      let pulled = 0
      let pages = 0
      do {
        const res: Response = await fetch('/api/youtube/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...(token ? { pageToken: token } : {}), ...(channelId ? { channelId } : {}) }),
        })
        const data: { synced?: number; nextPageToken?: string | null; error?: string; code?: string } =
          await res.json().catch(() => ({}))
        if (data.error) {
          // Throw with the code so the outer catch can branch on it for a
          // useful toast action (e.g. "Open Setup" when channel id is
          // missing).
          const err = new Error(data.error) as Error & { code?: string }
          err.code = data.code
          throw err
        }
        pulled += Number(data.synced || 0)
        pages += 1
        setSyncProgress({ pulled, pages })
        token = data.nextPageToken ?? null
      } while (token && pages < 300)
      setNextPageToken(null)
      await load()
      // Success toast — without this the user has no way to know the sync
      // worked, especially if it pulled 0 new videos (e.g. nothing new on
      // the channel since the last sync).
      if (pulled === 0) {
        toast.success('Synced. No new videos on your channel since last time.')
      } else {
        toast.success(`Synced ${pulled} video${pulled === 1 ? '' : 's'} from YouTube.`)
      }
    } catch (err: unknown) {
      // Previously this catch was empty and swallowed every error — users
      // hit "Sync videos", nothing happened, no toast, and they couldn't
      // tell whether their channel id was missing, the API key was bad, or
      // the network blipped. Now every failure surfaces with a useful
      // action where applicable.
      const e = err as Error & { code?: string }
      const msg = e?.message || 'Sync failed. Try again in a moment.'
      if (e?.code === 'no_channel_id') {
        toast.error(msg, {
          action: { label: 'Connect YouTube', onClick: () => { window.location.href = '/connect-youtube' } },
        })
      } else if (e?.code === 'youtube_quota') {
        toast.error('YouTube API daily quota hit. Try again after midnight Pacific time.')
      } else if (e?.code === 'channel_not_found') {
        toast.error('YouTube channel not found. Reconnect your channel under Set Up → YouTube.', {
          action: { label: 'Fix it', onClick: () => { window.location.href = '/connect-youtube' } },
        })
      } else {
        toast.error(msg)
      }
    } finally {
      setSyncing(false)
      setSyncProgress(null)
    }
  }

  /**
   * Step 1 of the recategorize flow — runs the bulk-categorize endpoint
   * in dryRun mode and surfaces the proposed mapping in a modal. Nothing
   * is written to WP yet.
   */
  async function previewFixCategories() {
    setCatPreviewLoading(true)
    setFixCatResult(null)
    try {
      const res = await fetch('/api/blog/bulk-categorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun: true }),
      })
      const data = await res.json()
      if (data.error) {
        setFixCatResult(`Error: ${data.error}`)
      } else if (!Array.isArray(data.preview) || data.preview.length === 0) {
        setFixCatResult(data.message || 'All posts already have a real niche category.')
      } else {
        setCatPreview(data.preview as { title: string; category: string }[])
      }
    } catch {
      setFixCatResult('Something went wrong.')
    } finally {
      setCatPreviewLoading(false)
    }
  }

  /**
   * Step 2 — the user has reviewed the preview and clicked Apply.
   * This time we hit the endpoint without dryRun so WP gets updated.
   */
  async function applyFixCategories() {
    setCatApplying(true)
    setFixingCategories(true)
    try {
      const res = await fetch('/api/blog/bulk-categorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      const data = await res.json()
      if (data.error) {
        setFixCatResult(`Error: ${data.error}`)
      } else if (data.fixed === 0) {
        setFixCatResult(data.message || 'All posts already had categories.')
      } else {
        const partial = data.partial ? `. ${data.partial}` : ''
        setFixCatResult(`Done: ${data.fixed} post${data.fixed !== 1 ? 's' : ''} re-categorized (${data.skipped} were already fine)${partial}.`)
      }
    } catch {
      setFixCatResult('Something went wrong.')
    } finally {
      setCatApplying(false)
      setFixingCategories(false)
      setCatPreview(null)
    }
  }

  /**
   * Step 1 of affiliate-link repair — dryRun finds posts whose buy link is
   * broken (e.g. a title word was mistaken for an ASIN → dead Amazon page)
   * and surfaces old→new in a modal. Nothing is written yet.
   */
  // Track which mode triggered the preview so the apply step + UI copy
  // can show the right wording ("Fix" vs "Re-route to per-site groups").
  // 2026-06-09 — added when the regroup mode landed on the route.
  const [affMode, setAffMode] = useState<'broken' | 'regroup' | 'restyle' | 'all'>('all')
  async function previewFixAffiliate(mode: 'broken' | 'regroup' | 'restyle' | 'all' = 'all') {
    setAffMode(mode)
    setAffPreviewLoading(true)
    setFixCatResult(null)
    try {
      const res = await fetch('/api/blog/fix-affiliate-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun: true, mode }),
      })
      const data = await res.json()
      setAffCensusNote(typeof data.censusNote === 'string' ? data.censusNote : null)
      if (data.error) {
        setFixCatResult(`Error: ${data.error}`)
      } else if (!Array.isArray(data.preview) || data.preview.length === 0) {
        // AN EMPTY SCAN HAS TO SAY WHICH KIND OF EMPTY IT IS.
        // This message used to be "No broken affiliate links found across N
        // posts." It was true, it was reassuring, and it was shown to a creator
        // whose every published link was a plain Amazon URL while his profile
        // said Geniuslink. He clicked the button, read that, and had no way to
        // know the tool had never looked at the thing that was wrong.
        setFixCatResult(emptyScanMessage(data))
      } else {
        const rows = data.preview as { postId: string; title: string; oldUrl: string; newUrl: string; reason?: string }[]
        setAffPreview(rows)
        setAffSelected(new Set(rows.map(r => r.postId))) // default: all checked
        setAffStyleLabel((data.chosenStyleLabel as string) || null)
      }
    } catch {
      setFixCatResult('Something went wrong.')
    } finally {
      setAffPreviewLoading(false)
    }
  }

  /** What the scan established, in a sentence, when there is nothing to fix. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function emptyScanMessage(data: any): string {
    const total = data.total ?? 0
    const style = (data.chosenStyleLabel as string) || 'your chosen link style'
    const stuck = (data.offStyleStuckCount as number) || 0
    const census = (data.linkCensus || null) as { offStyle?: number; total?: number; postsAffected?: number } | null
    const censusOff = typeof census?.offStyle === 'number' ? census.offStyle : 0
    const parts: string[] = []
    if (total === 0) return 'No published posts to scan yet.'
    parts.push(`Checked ${total} post${total !== 1 ? 's' : ''}.`)
    // AN ALL-CLEAR HAS TO SURVIVE THE CENSUS.
    //
    // Everything else in this function reasons about posts the scan OFFERED to
    // fix, and a post it never examined (no source video) or examined at its one
    // best link cannot contribute. On 17 Sep a creator was shown "1 of 4 would
    // be re-pointed, 3 already correct" about a site whose live page carried six
    // raw Amazon links and no Geniuslinks. The census counts every href in every
    // body, so when it disagrees with the offer list, it wins and it goes first.
    if (censusOff > 0 && stuck === 0) {
      const affected = census?.postsAffected || 0
      parts.push(
        `${censusOff} link${censusOff === 1 ? '' : 's'} in your posts ${censusOff === 1 ? 'is' : 'are'} not ${style}, across ${affected} post${affected === 1 ? '' : 's'}, and this tool could not offer to change ${censusOff === 1 ? 'it' : 'them'} automatically.`,
        'That usually means the post has no source video to re-resolve the product from, or the link could not be minted. Check your link credentials in Brand Profile, then run this again.',
      )
    } else if (stuck > 0) {
      // The important case. Nothing was fixed AND something is wrong.
      const names = (data.offStyleStuck as string[] | undefined)?.slice(0, 3).join(', ')
      parts.push(
        `${stuck} still ${stuck === 1 ? 'does' : 'do'} not use ${style} and could not be converted automatically${names ? ` (${names}${stuck > 3 ? ', …' : ''})` : ''}.`,
        'That usually means the link could not be minted. Check your link credentials in Brand Profile, then run this again.',
      )
    } else {
      // Quote the measured number rather than asserting the state. "Every buy
      // link works" was an assertion with nothing behind it; a count a creator
      // can check against their own page is the same sentence with evidence.
      parts.push(
        census && typeof census.total === 'number' && census.total > 0
          ? `All ${census.total} buy link${census.total === 1 ? '' : 's'} in your posts already use ${style}.`
          : `No buy links found to change.`,
      )
    }
    if (data.unresolved) parts.push(`${data.unresolved} could not be auto-resolved, so ${data.unresolved === 1 ? 'it was' : 'they were'} left alone.`)
    return parts.join(' ')
  }

  /** Step 2 — apply ONLY the fixes the user kept checked.
   *
   *  IN BATCHES, because "fix all my links" means all of them. A creator who
   *  moved off Geniuslink has every published post to re-point, which for one
   *  of ours is 267. One request cannot do that: each post mints a link and
   *  writes to WordPress, and the function ceiling is 300 seconds.
   *
   *  So the client walks the list 20 at a time and shows how far it has got.
   *  The server rebuilds each link itself, so a batch that fails takes only its
   *  own 20 with it and the ones already written stay written. */
  async function applyFixAffiliate() {
    if (!affPreview) return
    const fixes = affPreview
      .filter(r => affSelected.has(r.postId))
      .map(({ postId, oldUrl, newUrl }) => ({ postId, oldUrl, newUrl }))
    if (fixes.length === 0) return
    setAffApplying(true)
    const BATCH = 20
    let fixed = 0
    let attempted = 0
    let partial = 0
    let extraLinks = 0
    const errors: string[] = []
    let styleLabel: string | null = affStyleLabel
    let missingOnWp = 0
    const missingTitles: string[] = []
    let pluginVersion: string | null = null
    let pluginLatest: string | null = null
    // Links the run deliberately left plain because the cloak failed. The server
    // used to discard this: a creator whose Geniuslink keys had stopped working
    // saw "Done, 4 posts fixed" over a page still covered in raw Amazon links.
    let mintFailed = 0
    let mintNote: string | null = null
    try {
      for (let i = 0; i < fixes.length; i += BATCH) {
        const slice = fixes.slice(i, i + BATCH)
        setAffProgress({ done: i, total: fixes.length })
        const res = await fetch('/api/blog/fix-affiliate-links', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fixes: slice, mode: affMode }),
        })
        const data = await res.json().catch(() => ({}))
        if (data.error) { errors.push(String(data.error)); break }
        fixed += Number(data.fixed) || 0
        attempted += Number(data.attempted) || slice.length
        partial += Number(data.partiallyFixed) || 0
        extraLinks += Number(data.extraLinksConverted) || 0
        if (Array.isArray(data.errors)) errors.push(...data.errors.map(String))
        if (data.chosenStyleLabel) styleLabel = data.chosenStyleLabel as string
        missingOnWp += Number(data.missingOnWp) || 0
        if (Array.isArray(data.missingOnWpTitles)) missingTitles.push(...data.missingOnWpTitles.map(String))
        if (typeof data.pluginVersion === 'string') pluginVersion = data.pluginVersion
        if (typeof data.pluginLatest === 'string') pluginLatest = data.pluginLatest
        mintFailed += Number(data.mintFailureCount) || 0
        if (!mintNote && typeof data.mintFailureNote === 'string' && data.mintFailureNote) mintNote = data.mintFailureNote
      }
      setAffProgress({ done: fixes.length, total: fixes.length })

      // Report the artifact. "Done" over a run where nothing was written, or
      // where half the posts still carry the wrong link, is the failure this
      // whole tool was rewritten to stop.
      // A post deleted on WordPress is not a failure to retry. Say so, in
      // both branches, or "8 failed" sends someone hunting a bug that is
      // really eight posts that no longer exist.
      const goneNote = missingOnWp
        ? ` ${missingOnWp} of them no longer exist on your WordPress site, so they were skipped: ${missingTitles.slice(0, 4).join('; ')}${missingTitles.length > 4 ? `; and ${missingTitles.length - 4} more` : ''}. Re-generate those from their video if you want them back.`
        : ''
      // Links that were found, were the wrong style, and went back unchanged
      // because the cloak could not be made. This is the difference between
      // "there was nothing else to convert" and "everything else failed", and
      // both used to print the same line.
      const mintNoteText = mintFailed
        ? ` ${mintFailed} other link${mintFailed === 1 ? '' : 's'} in those posts could NOT be converted and ${mintFailed === 1 ? 'was' : 'were'} left as ${mintFailed === 1 ? 'it is' : 'they are'}.${mintNote ? ` ${mintNote}` : ''}`
        : ''
      if (fixed === 0) {
        const why = errors.length ? ` First error: ${errors[0].slice(0, 160)}` : ''
        setFixCatResult(`Nothing was written. ${attempted} post${attempted !== 1 ? 's were' : ' was'} attempted and the link in the post body did not change.${why}${mintNoteText}${goneNote}`)
      } else {
        // NAME THE FAILURE. This branch printed a bare count while only the
        // nothing-was-written branch showed a reason, so a run that fixed 25 and
        // failed 8 said nothing at all about the 8. Errors repeat (one dead host
        // fails every post it touches), so show the first and say how many share
        // its shape rather than listing eight copies of one sentence.
        const firstErr = errors.length ? errors[0].replace(/^[0-9a-f-]{8,}:\s*/i, '').slice(0, 160) : ''
        const sameShape = errors.filter(e => e.includes(firstErr.slice(0, 40))).length
        const failed = errors.length
          ? `, ${errors.length} failed: ${firstErr}${sameShape > 1 ? ` (and ${sameShape - 1} more like it)` : ''}`
          : ''
        const missed = attempted > fixed && !errors.length ? `, ${attempted - fixed} left unchanged` : ''
        const partialNote = partial
          ? ` ${partial} of them still carr${partial === 1 ? 'ies' : 'y'} another link that isn't ${styleLabel || 'your chosen style'}, so run this again to catch the rest.`
          : ''
        // Count the links that are NOT the post's product: the inline text
        // links, the price strip, the showcase button and the sticky mobile
        // bar. A creator reported four of eight links converting and the screen
        // said Done, because the one link it knew about really had changed.
        // Naming this number is how that stops being invisible.
        const extraNote = extraLinks
          ? ` ${extraLinks} other link${extraLinks === 1 ? '' : 's'} in those posts were converted too, including the inline text links and the sticky mobile button.`
          : ''
        // THE FLOATING BAR IS NOT IN THE POST BODY.
        // The WordPress plugin renders it and picks its own URL by scanning the
        // content. Before plugin 1.0.94 that scan did not know Passport, so on a
        // post just re-pointed to Passport the bar skipped the new link and fell
        // through to whatever Amazon URL it found first. The article button was
        // right and the most prominent button on the page was wrong, and this
        // screen said "Done" either way, because the content it checked really
        // had been fixed. Say the part it cannot see.
        // Only when the site is ACTUALLY behind. Telling a creator to install
        // the version they already run is noise, and noise in a result line is
        // how the useful half of it stops being read.
        const behind = !!(pluginVersion && pluginLatest && pluginVersion !== pluginLatest)
        const unknownVersion = !pluginVersion
        const barNote = styleLabel !== 'Passport links' ? ''
          : behind
            ? ` The floating bar at the bottom of each post is drawn by the WordPress plugin, not the post body. Yours is on ${pluginVersion}: update it to ${pluginLatest} so that button uses your Passport links too.`
            : unknownVersion
              ? ' The floating bar at the bottom of each post is drawn by the WordPress plugin, not the post body, so check it is on the latest version if that button still points somewhere else.'
              : ''
        setFixCatResult(`Done. Fixed the affiliate link on ${fixed} post${fixed !== 1 ? 's' : ''}${failed}${missed}.${goneNote}${partialNote}${extraNote}${mintNoteText}${barNote}`)
      }
    } catch {
      setFixCatResult(`Something went wrong after ${fixed} post${fixed !== 1 ? 's' : ''}. Those are saved; run it again to continue.`)
    } finally {
      setAffApplying(false)
      setAffProgress(null)
      setAffPreview(null)
      setAffStyleLabel(null)
      setAffCensusNote(null)
    }
  }

  async function loadMore() {
    if (!nextPageToken) return
    setLoadingMore(true)
    try {
      const res = await fetch('/api/youtube/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pageToken: nextPageToken }),
      })
      const data = await res.json().catch(() => ({}))
      setNextPageToken(data.nextPageToken ?? null)
      await load()
    } catch { /* non-fatal */ } finally {
      setLoadingMore(false)
    }
  }

  // Toggle: Ignore hides the video; on an already-hidden card (visible via
  // "Show hidden") the same action RESTORES it — per-video recovery, not just
  // the all-or-nothing "Unhide all".
  function dismissVideo(videoId: string) {
    const next = new Set(dismissed)
    if (next.has(videoId)) next.delete(videoId)
    else next.add(videoId)
    setDismissed(next)
    saveDismissed(next)
  }

  function unhideAllVideos() {
    setDismissed(new Set())
    saveDismissed(new Set())
    setShowHidden(false)
  }

  const allReady = checks?.brandReady && checks?.wpReady
  // When "Show hidden" is on, include dismissed videos so they can be found
  // and brought back; otherwise hide them as before.
  // Memoised so the per-render filter/sort chain over up to ~2,500 videos only
  // recomputes when its real inputs change — not on every keystroke elsewhere.
  const visibleVideos = useMemo(
    () => {
      // Connected channels (UC… ids). When we know them, the "All" view hides
      // videos left over from a channel the user has since DISCONNECTED — the
      // rows stay in the DB (scheduled posts / shorts reference them) but they
      // no longer clutter the list or read as "pulling the wrong channel". A
      // video with no channel_id (legacy sync) is always kept; if we don't know
      // the channels yet, nothing is hidden.
      const connectedIds = new Set(ytChannels.map(c => c.channelId).filter(Boolean))
      // A Launchpad master is NOT a YouTube video: it's an uploaded file, stored
      // with a synthetic "upload-…" id and channel_id "unknown". That literal
      // string is not falsy and is not a connected UC… id, so the disconnected-
      // channel filter below was hiding it — which silently broke Launchpad's
      // final step, whose whole job is to deep-link the creator to that video.
      // A row that never came from YouTube can't belong to a disconnected
      // channel, so it is always in scope.
      const notFromYouTube = (v: Record<string, unknown>) =>
        String((v.youtube_video_id as string) || '').startsWith('upload-')
      const inScope = (v: Record<string, unknown>) => {
        if (channelFilter !== 'all') return (v.channel_id as string | null) === channelFilter
        if (connectedIds.size === 0) return true
        if (notFromYouTube(v)) return true
        const cid = v.channel_id as string | null
        return !cid || connectedIds.has(cid)
      }
      const base = videos.filter(v =>
        (showHidden || !dismissed.has(v.id as string)) && inScope(v),
      )
      // Fold in server-side search hits that live beyond the loaded slice so a
      // big catalogue stays searchable. Deduped by id; only present while a
      // query is active (videoSearchExtra is cleared otherwise).
      if (!videoSearchExtra.length) return base
      const seen = new Set(base.map(v => v.id as string))
      const extra = videoSearchExtra.filter(v => !seen.has(v.id as string) && inScope(v))
      return extra.length ? [...base, ...extra] : base
    },
    [videos, showHidden, dismissed, channelFilter, videoSearchExtra, ytChannels],
  )

  // Batch "which of these posts' products have a live Creator Connections
  // campaign?" The server resolves each video's ASIN (stored, direct link, or by
  // resolving its geni.us short link — most creators use Geniuslink) and checks
  // the shared catalog. We only send videos that reference a product. No SCOUT.
  useEffect(() => {
    const ids = videos
      .filter(v => new RegExp(`geni\\.us|amzn\\.to|amazon\\.[a-z.]+\\/(?:${ASIN_PATH_SEGMENTS})|\\bB0[A-Z0-9]{8}\\b`, 'i').test(
        `${(v.product_url as string) || ''} ${(v.description as string) || ''} ${(v.title as string) || ''}`))
      .map(v => v.id as string)
      .slice(0, 200)
    if (!ids.length) { setCcVideoSet(new Set()); return }
    let cancelled = false
    ;(async () => {
      const matched = new Set<string>()
      for (let i = 0; i < ids.length && !cancelled; i += 150) {
        try {
          const r = await fetch('/api/campaigns/cc-badges', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ videoIds: ids.slice(i, i + 150) }),
          })
          const d = await r.json().catch(() => ({}))
          for (const id of (d.matched ?? [])) matched.add(String(id))
        } catch { /* best-effort */ }
      }
      if (!cancelled) setCcVideoSet(matched)
    })()
    return () => { cancelled = true }
  }, [videos])

  // Split videos by orientation. is_vertical comes from YouTube sync (duration
  // ≤ 180s OR #Shorts in title). For backwards-compat rows where is_vertical
  // is null, default to horizontal (the existing behavior pre-migration).
  const horizontalVideos = useMemo(() => visibleVideos.filter(v => v.is_vertical !== true), [visibleVideos])
  const verticalVideos = useMemo(() => visibleVideos.filter(v => v.is_vertical === true), [visibleVideos])
  // ── Kanban filters (2026-06-06 IA shift) ────────────────────────────────
  // The Library reads as a workflow now: a video lives in "Horizontal
  // Videos" / "Vertical Videos" until it gets touched (post generated or
  // social push succeeded), then graduates to "Posts". This way the TODO
  // tabs only show what's actually waiting on the user, and "Posts" is
  // the working surface for everything in flight or done.
  //   - Horizontal Videos = videos.is_vertical=false AND no blog post yet
  //   - Vertical Videos   = videos.is_vertical=true AND not yet pushed to
  //                         TikTok or Instagram (tiktok_posted_at +
  //                         instagram_posted_at both null)
  //   - Posts             = videos that DON'T match either filter above,
  //                         plus orphan blog posts (no source video)
  const horizontalTodo = useMemo(() => horizontalVideos.filter(v => !posts[v.id as string]), [horizontalVideos, posts])
  const verticalTodo = useMemo(() => verticalVideos.filter(v => !v.tiktok_posted_at && !v.instagram_posted_at), [verticalVideos])
  // Generated horizontal videos go in Posts. Touched verticals go in Posts.
  // Union for the Posts tab's rich VideoCard render.
  const horizontalDone = useMemo(() => horizontalVideos.filter(v => !!posts[v.id as string]), [horizontalVideos, posts])
  const verticalDone = useMemo(() => verticalVideos.filter(v => !!v.tiktok_posted_at || !!v.instagram_posted_at), [verticalVideos])
  // Which set the current tab shows. Vertical tab gets Shorts only.
  const currentTabVideos = activeTab === 'vertical' ? verticalTodo : horizontalTodo
  const generatedCount = Object.keys(posts).length

  // Unique channel list, derived from the current tab's videos — drives the
  // channel filter dropdown. Sorted alphabetically for stable UI.
  const tabChannels = useMemo(() => Array.from(new Set(
    currentTabVideos.map(v => (v.channel_title as string) || '').filter(Boolean)
  )).sort((a, b) => a.localeCompare(b)), [currentTabVideos])

  // Apply search + channel + generated filter, then sort. Pure derivation —
  // the underlying `videos` array is never mutated. Memoised over its inputs.
  const search = videoSearch.trim().toLowerCase()
  const displayVideos = useMemo(() => currentTabVideos
    .filter(v => {
      if (videoChannel && (v.channel_title as string) !== videoChannel) return false
      if (search) {
        const hay = `${v.title || ''} ${v.channel_title || ''} ${v.description || ''}`.toLowerCase()
        if (!hay.includes(search)) return false
      }
      return true
    })
    .sort((a, b) => {
      switch (videoSort) {
        case 'oldest':
          return new Date(a.published_at as string).getTime() - new Date(b.published_at as string).getTime()
        case 'views':
          return ((b.view_count as number) || 0) - ((a.view_count as number) || 0)
        case 'title':
          return ((a.title as string) || '').localeCompare((b.title as string) || '')
        case 'newest':
        default:
          return new Date(b.published_at as string).getTime() - new Date(a.published_at as string).getTime()
      }
    }), [currentTabVideos, videoChannel, search, videoSort])
  const filtersActive = !!(search || videoChannel || videoSort !== 'newest')
  // Slice the filtered videos to the current page. Selection, "select all",
  // bulk actions and the count line all still read the full `displayVideos`;
  // only what mounts as VideoCards is the page window.
  const videosTotalPages = Math.max(1, Math.ceil(displayVideos.length / VIDEOS_PER_PAGE))
  const videosSafePage = Math.min(videosPage, videosTotalPages)
  const pagedVideos = useMemo(() => {
    const start = (videosSafePage - 1) * VIDEOS_PER_PAGE
    return displayVideos.slice(start, start + VIDEOS_PER_PAGE)
  }, [displayVideos, videosSafePage])

  // Posts-tab search query (lowercased; HTML entities stripped at match time
  // for a forgiving title match). Drives the single merged Published Posts
  // stream below.
  const postQuery = postSearch.trim().toLowerCase()
  // A video-backed post renders as a rich VideoCard ONLY when its source video
  // is in one of the rendered "done" streams. If that video is hidden,
  // channel-filtered, or a not-yet-pushed Short, the post would be counted (it's
  // in allBlogPosts) but shown NOWHERE — that's the "8 posts but only 5 listed"
  // bug. So treat any post NOT tied to a rendered video as an orphan and render
  // it as the lightweight card. Every post renders exactly once, and the tab
  // count agrees with the list.
  const renderedVideoIds = useMemo(
    () => new Set([...horizontalDone, ...verticalDone].map(v => v.id as string)),
    [horizontalDone, verticalDone],
  )
  // "Orphans" = posts with no rendered source video (comparisons, buying guides,
  // link posts, older/deleted/hidden/filtered-video reviews). `filteredPosts`
  // also backs the bulk-select toolbar (no-thumbnail / select-all → delete /
  // rewrite), which targets standalone posts.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const orphanPosts = useMemo(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    () => allBlogPosts.filter((p: any) => !p.videoId || !renderedVideoIds.has(p.videoId)),
    [allBlogPosts, renderedVideoIds],
  )
  const filteredPosts = useMemo(() => postQuery
    ? orphanPosts.filter(p => (p.title || '').replace(/<[^>]+>/g, '').toLowerCase().includes(postQuery))
    : orphanPosts, [orphanPosts, postQuery])

  // The Posts-tab "Recent" stream — every video-backed post + every orphan
  // post, merged and sorted newest-first. Memoized so it doesn't rebuild and
  // re-sort the whole catalogue on every render of the tab (it used to run
  // inline in the JSX, which meant a fresh sort on every keystroke in the
  // search box and every social-post-state toggle).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type RecentStreamItem = { kind: 'video'; ts: number; video: any } | { kind: 'post'; ts: number; post: any }
  const recentStream = useMemo<RecentStreamItem[]>(() => {
    const videoTs = (v: Record<string, unknown>): number => {
      const p = posts[v.id as string]
      if (p?.publishedAt) { const t = new Date(p.publishedAt).getTime(); if (!isNaN(t)) return t }
      const fb = (v.tiktok_posted_at as string) || (v.instagram_posted_at as string) || (v.published_at as string) || ''
      const t = new Date(fb || 0).getTime(); return isNaN(t) ? 0 : t
    }
    const postTs = (d: string | null): number => { const t = new Date(d || 0).getTime(); return isNaN(t) ? 0 : t }
    return [
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ...([...horizontalDone, ...verticalDone] as any[]).map((v): RecentStreamItem => ({ kind: 'video', ts: videoTs(v), video: v })),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ...(orphanPosts as any[]).map((p): RecentStreamItem => ({ kind: 'post', ts: postTs(p.date), post: p })),
    ].sort((a, b) => b.ts - a.ts)
  }, [horizontalDone, verticalDone, orphanPosts, posts])
  const recentMatched = useMemo<RecentStreamItem[]>(() => postQuery
    ? recentStream.filter(it => it.kind === 'video'
        ? (((it.video.title as string) || '').toLowerCase().includes(postQuery)
            || ((posts[it.video.id as string]?.title) || '').toLowerCase().includes(postQuery)
            || ((it.video.channel_title as string) || '').toLowerCase().includes(postQuery))
        : ((it.post.title || '').replace(/<[^>]+>/g, '').toLowerCase().includes(postQuery)))
    : recentStream,
    [recentStream, postQuery, posts])

  // Platforms that must be posted for a post to count as "shared" — every
  // connected social EXCEPT X/Twitter (frequently rate-limited → never blocks).
  const sharedRequired = useMemo<string[]>(() => ([
    fbConnected && 'facebook',
    pinterestConnected && 'pinterest',
    threadsConnected && 'threads',
    linkedInConnected && 'linkedin',
    blueskyConnected && 'bluesky',
    telegramConnected && 'telegram',
  ].filter(Boolean) as string[]), [fbConnected, pinterestConnected, threadsConnected, linkedInConnected, blueskyConnected, telegramConnected])

  // The list the posts tab actually renders. When "Hide shared" is on, drop any
  // post already pushed to all of `sharedRequired`. Video rows read their posted
  // set from the posts-map (kept fresh by mvp-social-posted); orphan rows use
  // their persisted `posted[]` array.
  const postsVisible = useMemo<RecentStreamItem[]>(() => {
    if (!hideShared || sharedRequired.length === 0) return recentMatched
    return recentMatched.filter((it) => {
      const done = new Set<string>()
      if (it.kind === 'video') {
        const p = posts[it.video.id as string]
        if (p?.facebookPostId) done.add('facebook')
        if (p?.pinterestPinId) done.add('pinterest')
        if (p?.threadsPostId) done.add('threads')
        if (p?.linkedInPostId) done.add('linkedin')
        if (p?.blueskyPostUri) done.add('bluesky')
        if (p?.telegramMessageId) done.add('telegram')
      } else {
        for (const pl of (it.post.posted ?? [])) done.add(pl)
      }
      // Forgiving rule: a post counts as "shared" once it's posted to all but
      // ONE of the required socials — so a single stray failure (a flaky
      // Bluesky/Threads push, etc.) doesn't keep an otherwise-done post in the
      // list. `need` never drops below 1, so a single-platform account still
      // requires that one platform to have actually posted.
      const postedCount = sharedRequired.filter((pl) => done.has(pl)).length
      const need = Math.max(1, sharedRequired.length - 1)
      const shared = postedCount >= need
      return !shared // keep only the NOT-yet-shared posts
    })
  }, [recentMatched, hideShared, sharedRequired, posts])

  const isSocialTab = activeTab === 'posts' || activeTab === 'scheduled'
  // THE NEW LOOK (lib/look, behind Labs; Seb, 2026-11-03: "go ahead" with
  // Blog posts): a header card for the tab's job (Blog or Share), its main
  // buttons, counts as read, the three steps on the blog tab, round tabs.
  const teal = useLook() === 'teal'
  const blogSection = useSection('Blog')
  const shareSection = useSection('Share')
  const headSection = isSocialTab ? shareSection : blogSection
  const anyLoading = loading || postsLoading || scheduledLoading || refreshing
  const pendingScheduled = scheduledItems ? scheduledItems.filter(s => s.status === 'pending').length : null
  return (
    <>
      {teal ? (
        <>
          {/* THE HEADER CARD: the tab's job, its main buttons, and the counts
              as read (none while they load). */}
          <header className="relative rounded-[22px] border p-6 sm:p-8 mb-4 flex flex-wrap items-center gap-6" style={{ background: 'var(--surface)', borderColor: 'var(--border-2)' }}>
            <div className="absolute top-4 right-4 z-10"><ContentGuide /></div>
            <div className="flex-[1_1_380px] min-w-0 flex flex-col gap-3">
              <p className="text-[12.5px] font-bold uppercase tracking-[0.08em]" style={{ color: headSection?.color ?? 'var(--text-3)' }}>{isSocialTab ? 'Share' : 'Blog'}</p>
              <h1 className="text-[32px] sm:text-[42px] font-extrabold leading-[1.05]">{isSocialTab ? 'Social Push' : 'Blog posts'}</h1>
              <p className="text-[16px] leading-relaxed max-w-[580px]" style={{ color: 'var(--text-2)' }}>
                {isSocialTab
                  ? 'Every post on your blog, ready to send to your social accounts: Facebook, Instagram, Pinterest, X, LinkedIn, Threads, Bluesky and Telegram. Now or on a schedule.'
                  : 'Your YouTube videos become reviews on your blog, written from what you actually said, with your link and real product details. Or start from a product link.'}
              </p>
              <div className="mt-1 flex flex-wrap gap-2.5">
                {isSocialTab ? (
                  <button type="button" onClick={() => refreshActiveTabRef.current()} disabled={anyLoading || syncing}
                    className="inline-flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-extrabold text-white transition-colors bg-[color:var(--accent)] hover:bg-[rgb(var(--brand-strong-rgb))] disabled:opacity-60">
                    <RefreshCw size={16} className={anyLoading ? 'animate-spin' : ''} /> {anyLoading ? 'Refreshing…' : activeTab === 'scheduled' ? 'Refresh the queue' : 'Refresh your posts'}
                  </button>
                ) : (
                  <>
                    <button type="button" data-tour="ct-sync" onClick={() => syncVideos()} disabled={syncing} title="Pull your latest YouTube videos into this blog"
                      className="inline-flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-extrabold text-white transition-colors bg-[color:var(--accent)] hover:bg-[rgb(var(--brand-strong-rgb))] disabled:opacity-60">
                      <RefreshCw size={16} className={syncing ? 'animate-spin' : ''} /> {syncing ? `Pulling${syncProgress ? ` ${syncProgress.pulled}` : ''}…` : 'Sync videos from YouTube'}
                    </button>
                    <button type="button" onClick={() => setFromLinkOpen(true)} title="No video? Create a post from a product link or ASIN. MVP researches, writes and publishes it."
                      className="inline-flex items-center gap-2 rounded-full border-[1.5px] px-5 py-3 text-[15px] font-bold transition-colors hover:border-[color:var(--accent)]" style={{ borderColor: 'var(--border-2)', color: 'var(--text)' }}>
                      <Sparkles size={16} /> New post from a link
                    </button>
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <SitePicker value={siteId} onChange={setSiteId} compact />
                {/* Counts only once read. */}
                {!isSocialTab && !loading && (
                  <span className="rounded-full px-3 py-1 text-[12.5px] font-bold" style={{ background: 'rgb(var(--brand-rgb) / 0.12)', color: 'var(--accent-text)' }}>
                    {horizontalVideos.length} {horizontalVideos.length === 1 ? 'video' : 'videos'}, {generatedCount} with a post
                  </span>
                )}
                {isSocialTab && postsLoaded && (
                  <span className="rounded-full px-3 py-1 text-[12.5px] font-bold" style={{ background: 'rgb(var(--brand-rgb) / 0.12)', color: 'var(--accent-text)' }}>
                    {allBlogPosts.length} {allBlogPosts.length === 1 ? 'post' : 'posts'} live
                  </span>
                )}
                {isSocialTab && pendingScheduled !== null && (
                  <span className="rounded-full px-3 py-1 text-[12.5px] font-bold" style={{ background: 'var(--surface-2)', color: 'var(--text-2)' }}>
                    {pendingScheduled} scheduled
                  </span>
                )}
                {!isSocialTab && (
                  <button type="button" onClick={() => refreshActiveTabRef.current()} disabled={anyLoading || syncing}
                    className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] font-bold disabled:opacity-50" style={{ background: 'var(--surface-2)', color: 'var(--text-2)' }}>
                    <RefreshCw size={12} className={anyLoading ? 'animate-spin' : ''} /> {anyLoading ? 'Refreshing…' : 'Refresh'}
                  </button>
                )}
              </div>
            </div>
            {/* The tab's picture (lib/banner-art). */}
            <TealArt tint={headSection?.tint} color={headSection?.color} banner={bannerFor(isSocialTab ? 'Social Push' : 'Blog posts')} />
          </header>
          {/* THE THREE STEPS, on the blog tab, in the order they happen. */}
          {!isSocialTab && (
            <section aria-label="How it works" className="grid sm:grid-cols-3 gap-3 mb-5">
              {[
                ['Sync your videos', 'Pull your YouTube videos in. Any video works, even old ones.'],
                ['Press Generate Post', 'MVP writes the review from what you said and publishes it to your blog.'],
                ['Share it', 'Send it to your social accounts from Blog to Social, now or scheduled.'],
              ].map(([t, d], i) => (
                <div key={t} className="flex items-start gap-3 rounded-2xl border p-4" style={{ background: 'var(--surface)', borderColor: 'var(--border-2)' }}>
                  <span className="flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-white font-extrabold" style={{ background: 'var(--accent)', fontFamily: 'var(--font-sora), sans-serif' }}>{i + 1}</span>
                  <span><span className="block font-extrabold">{t}</span><span className="block text-[13.5px]" style={{ color: 'var(--text-3)' }}>{d}</span></span>
                </div>
              ))}
            </section>
          )}
        </>
      ) : (
      <PageHero
        guide={<ContentGuide />}
        // The title follows the tab: the published and scheduled tabs are what
        // the sidebar calls Social Push, the video tabs are Blog posts.
        title={isSocialTab ? 'Social Push' : 'Blog posts'}
        subtitle={<>{
          loading ? 'Loading…' :
          activeTab === 'scheduled'
            ? `Queued posts that will fire automatically. The cron runs every minute, your computer can be off.`
            : activeTab === 'posts'
            ? `This is your whole live blog, not a list of drafts. Every published article shows here so you can push it out to your connected socials (Facebook, X, LinkedIn, Threads, Bluesky, Telegram, Pinterest) from its card. Re-share any post, any time. Use "Hide shared" to tuck away ones you've already sent everywhere. ${allBlogPosts.length} post${allBlogPosts.length !== 1 ? 's' : ''} live.`
            : activeTab === 'vertical'
              ? `Shorts to Instagram Reels & Stories. Click the Instagram pill on a card to publish. ${verticalVideos.length} vertical video${verticalVideos.length !== 1 ? 's' : ''}.`
              : horizontalVideos.length > 0
                ? `Your videos to blog posts + Instagram image posts. Click Generate Post to start. ${horizontalVideos.length} video${horizontalVideos.length !== 1 ? 's' : ''} · ${generatedCount} published.`
                : 'Hit Sync to pull every YouTube video into your generation queue.'
        }{!isSocialTab && <span className="block mt-1 text-[12px]">Formerly Blog Post Generator.</span>}</>}
        actions={
          <div className="flex items-center gap-2">
            <SitePicker value={siteId} onChange={setSiteId} compact />
            <button
              onClick={() => refreshActiveTabRef.current()}
              disabled={loading || postsLoading || scheduledLoading || refreshing || syncing}
              title={(activeTab === 'horizontal' || activeTab === 'vertical')
                ? 'Pull your newest YouTube videos and reload'
                : 'Reload the active tab from the database / WordPress'}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-[13px] font-medium disabled:opacity-50"
              style={{ borderColor: 'var(--border)', color: 'var(--text-soft)', background: 'var(--surface)' }}
            >
              <RefreshCw size={14} className={(loading || postsLoading || scheduledLoading || refreshing) ? 'animate-spin' : ''} />
              {(loading || postsLoading || scheduledLoading || refreshing) ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        }
      />
      )}

      {/* Auto-pilot posts the quality gate kept as drafts, with the reasons.
          Renders nothing when there are none. */}
      <HeldPosts />
      {/* Reviews due a first-hand update after 90 days (Labs). */}
      <PostUpdates />

      {/* Toolbar — colour-coded action tiles, 3 per row. Full-width grid below
          the hero (Refresh lives up in the header next to the site picker).
          Grouped by colour: create (violet), fix (amber/rose), settings
          (blue/violet), data (green). */}
      {teal && <h2 className="text-[20px] font-extrabold mb-3">Tools and settings</h2>}
      <div data-tour="ct-tools" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-6">
        <ToolButton tint="violet" icon={<Sparkles size={18} />} label="New post from a link" desc="Product link or ASIN → live post"
          onClick={() => setFromLinkOpen(true)}
          title="No video? Create a post from a product link or ASIN. MVP researches, writes and publishes it." />

        <ToolButton tint="amber" icon={<Tags size={18} />} label="Fix Categories"
          desc={catPreviewLoading ? 'Loading preview…' : 'Auto-assign each post'}
          onClick={previewFixCategories} loading={catPreviewLoading} disabled={catPreviewLoading || fixingCategories}
          title="Preview which category each post will be assigned to before applying" />
        <ToolButton tint="rose" icon={<Wrench size={18} />} label="Fix Affiliate Links"
          desc={affPreviewLoading ? 'Scanning links…' : 'Repair broken & off-style'}
          onClick={() => previewFixAffiliate('all')} loading={affPreviewLoading} disabled={affPreviewLoading || affApplying}
          title="Scan published posts for buy links that are broken, or that aren't the link style you chose in Brand Profile, and repair them" />

        <ToolButton tint="blue" icon={<Handshake size={18} />} label="Brand message" desc="Edit the recap you send"
          onClick={() => setBrandSettingsOpen(true)}
          title="Customize the recap message the &ldquo;Share with brand&rdquo; button sends: tone, sign-off, and template" />
        <ToolButton tint="violet" icon={<Rocket size={18} />} label="Auto-pilot" desc="One post a day, hands-off" active={autoPilotOn}
          onClick={() => setAutoPilotOpen(true)}
          title="Turn on to auto-publish one blog post a day from your next un-blogged video (hero + images, no social)" />
        <ToolButton tint="violet" icon={<Link2 size={18} />} label="Link settings" desc="Blog / affiliate / both"
          onClick={() => setLinkModeOpen(true)}
          title="Choose where posted links point (blog, affiliate, or both) for Facebook, LinkedIn, and Bluesky" />

        {(activeTab === 'horizontal' || activeTab === 'vertical') && (
          <>
            {ytChannels.length > 1 && (
              <select
                defaultValue=""
                disabled={syncing}
                onChange={(e) => { const id = e.target.value; if (id) { void syncVideos(id); e.currentTarget.value = '' } }}
                title="Pull videos from one of your connected channels"
                className="h-[46px] text-xs px-2.5 rounded-xl bg-white dark:bg-[#1c1c1e] border border-gray-200 dark:border-white/10 text-[#1d1d1f] dark:text-[#f5f5f7] focus:border-[#7C3AED] focus:outline-none max-w-[190px]"
              >
                <option value="">Sync a channel…</option>
                {ytChannels.map(c => (
                  <option key={c.id} value={c.channelId}>{c.channelTitle}{c.isDefault ? ' (default)' : ''}</option>
                ))}
              </select>
            )}
            {!teal && <ToolButton tint="green" icon={<RefreshCw size={18} />} label="Sync videos"
              desc={syncing ? `Pulling${syncProgress ? ` ${syncProgress.pulled}` : ''}…` : 'Pull new from YouTube'}
              onClick={() => syncVideos()} loading={syncing} disabled={syncing} title="Pull your latest YouTube videos into this blog" />}
          </>
        )}
      </div>

      <CapBannerHost />

      {/* From-link generator — create a post from a product link/ASIN (no video).
          On publish it refreshes whatever tab is active so the new post appears. */}
      {fromLinkOpen && (
        <FromLinkModal
          onClose={() => setFromLinkOpen(false)}
          onDone={() => {
            // Land the user on the Posts tab and reload so the freshly
            // published "from a link" post is immediately visible (it has no
            // source video, so it shows in the orphan / Older-posts list).
            setActiveTab('posts')
            loadWpPosts()
          }}
        />
      )}

      {/* Deep-link watcher (Suspense-isolated useSearchParams) — keeps the tab in
          sync with ?tab even on a soft navigation like the sidebar Social Push. */}
      <Suspense fallback={null}><TabQueryWatcher onParams={applyDeepLink} /></Suspense>
      {/* Tab bar — split Videos into Horizontal (16:9 long-form, blog source)
          and Vertical (9:16 Shorts, Instagram source) since the workflows differ */}
      {teal ? (
        // The new look: round tabs with an icon and their count (once read).
        <div role="tablist" data-tour="ct-tabs" aria-label="Blog posts and Social Push" className="flex flex-wrap items-center gap-2 mb-4">
          {([
            { key: 'horizontal' as const, label: 'Video to Blog', icon: <Youtube size={14} />, count: loading ? null : horizontalVideos.length },
            { key: 'posts' as const, label: 'Blog to Social', icon: <Send size={14} />, count: postsLoaded ? allBlogPosts.length : null },
            { key: 'scheduled' as const, label: 'Scheduled', icon: <Calendar size={14} />, count: pendingScheduled },
          ]).map(({ key, label, icon, count }) => {
            const on = activeTab === key
            return (
              <button key={key} type="button" role="tab" aria-selected={on}
                onClick={() => {
                  setActiveTab(key)
                  if (key === 'posts' && !postsLoading) loadWpPosts()
                  if (key === 'scheduled' && !scheduledLoading) loadScheduled()
                }}
                className="inline-flex items-center gap-1.5 rounded-full border-[1.5px] px-4 py-2 text-[14px] font-bold transition-colors hover:border-[color:var(--accent)]"
                style={on ? { background: 'var(--accent)', borderColor: 'var(--accent)', color: '#fff' } : { borderColor: 'var(--border-2)', background: 'var(--surface)', color: 'var(--text)' }}>
                {icon} {label}{count !== null && <span className="tabular-nums" style={{ opacity: on ? 0.9 : 0.6 }}>{count}</span>}
              </button>
            )
          })}
          <a href="/instagram-burner" title="Turn your Shorts into Reels and TikToks in the Shop Burner"
            className="inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-dashed px-4 py-2 text-[14px] font-bold transition-colors hover:border-[color:var(--accent)]" style={{ borderColor: 'var(--border-2)', color: 'var(--text-2)' }}>
            <FileText size={14} /> Shorts to Social <ExternalLink size={12} />
          </a>
        </div>
      ) : (
      <div data-tour="ct-tabs" className="flex items-center gap-1 border-b border-gray-200 dark:border-white/10 mb-4 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
        {([
          { key: 'horizontal' as const, label: 'Video to Blog' },
          { key: 'posts' as const, label: `Blog to Social${postsLoaded ? ` (${allBlogPosts.length})` : ''}` },
          { key: 'scheduled' as const, label: `Scheduled${scheduledItems ? ` (${scheduledItems.filter(s => s.status === 'pending').length})` : ''}` },
        ]).map(({ key, label }) => (
          <button
            key={key}
            onClick={() => {
              setActiveTab(key)
              // 2026-06-09: drop the "only on first click" gate. Each tab
              // click now re-fetches its data source so a user who, e.g.,
              // schedules a post in another tab and switches back sees the
              // updated count immediately. `postsLoading`/`scheduledLoading`
              // still prevent overlapping in-flight requests.
              if (key === 'posts' && !postsLoading) loadWpPosts()
              if (key === 'scheduled' && !scheduledLoading) loadScheduled()
            }}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors whitespace-nowrap flex-shrink-0 ${
              activeTab === key
                ? 'border-[#7C3AED] text-[#7C3AED]'
                : 'border-transparent text-[#6e6e73] dark:text-[#ebebf0] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7]'
            }`}
          >
            {label}
          </button>
        ))}
        {/* Shorts → Social lives in the Shop Burner now (it never made a blog) —
            link out instead of holding a tab here. */}
        <a
          href="/instagram-burner"
          className="px-4 py-2 text-sm font-medium border-b-2 border-transparent text-[#6e6e73] dark:text-[#ebebf0] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] transition-colors whitespace-nowrap flex-shrink-0 inline-flex items-center gap-1"
          title="Turn your Shorts into Reels & TikToks in the Shop Burner"
        >
          Shorts → Social <ExternalLink size={12} />
        </a>
      </div>
      )}

      {/* How-it-works explainer — only on the Long-form → Blog tab. ALWAYS
          collapsed on load; it's a plain native <details> that expands only
          when the user clicks the summary. No persisted/remembered open state. */}
      {activeTab === 'horizontal' && (
        <details
          className="group mb-4 rounded-xl border border-[#7C3AED]/20 bg-[#7C3AED]/5 px-4 py-3"
        >
          <summary className="flex items-center gap-2 cursor-pointer list-none text-sm font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] select-none">
            <Sparkles size={14} className="text-[#7C3AED]" />
            How a blog post gets made
            <ChevronRight size={15} className="ml-auto text-[#86868b] transition-transform group-open:rotate-90" />
          </summary>
          <div className="mt-3 text-xs text-[#6e6e73] dark:text-[#ebebf0] leading-relaxed space-y-2">
            <p>
              <strong className="text-[#1d1d1f] dark:text-[#f5f5f7]">Your video doesn&apos;t have to be made with MVP.</strong>{' '}
              Any video on your channel works, even ones you uploaded years ago. Here&apos;s what happens when you hit Generate:
            </p>
            <ul className="space-y-1.5">
              <li className="flex gap-2"><span className="text-[#7C3AED] flex-shrink-0">•</span><span><strong className="text-[#1d1d1f] dark:text-[#f5f5f7]">Reads your video + transcript</strong> (what you actually said) and writes a fact-grounded, first-person review in your brand voice. It never invents details, only what you said and the real product specs.</span></li>
              <li className="flex gap-2"><span className="text-[#7C3AED] flex-shrink-0">•</span><span><strong className="text-[#1d1d1f] dark:text-[#f5f5f7]">Builds your affiliate link</strong> for the featured product. It uses the link in your video description, re-wraps it with your own Geniuslink if you&apos;ve connected one, and falls back to your Amazon tag. No link in the description? It identifies the product from your title and transcript.</span></li>
              <li className="flex gap-2"><span className="text-[#7C3AED] flex-shrink-0">•</span><span><strong className="text-[#1d1d1f] dark:text-[#f5f5f7]">Not just Amazon.</strong> If your description links to a direct brand or store page (any retailer, not Amazon), MVP uses that link as your CTA instead, so it works for non-Amazon products too.</span></li>
              <li className="flex gap-2"><span className="text-[#7C3AED] flex-shrink-0">•</span><span><strong className="text-[#1d1d1f] dark:text-[#f5f5f7]">Pulls the real product&apos;s details</strong> (specs and bullets from Amazon or the store page) so the review is accurate, not generic.</span></li>
              <li className="flex gap-2"><span className="text-[#7C3AED] flex-shrink-0">•</span><span><strong className="text-[#1d1d1f] dark:text-[#f5f5f7]">Generates article images</strong> from reference points of the actual product (tick &quot;Include photos in the article&quot;).</span></li>
              <li className="flex gap-2"><span className="text-[#7C3AED] flex-shrink-0">•</span><span><strong className="text-[#1d1d1f] dark:text-[#f5f5f7]">Publishes straight to your WordPress site</strong>, fully formatted with SEO built in (target keyword, internal links, schema, meta description) in about 60 seconds.</span></li>
              <li className="flex gap-2"><span className="text-[#7C3AED] flex-shrink-0">•</span><span><strong className="text-[#1d1d1f] dark:text-[#f5f5f7]">Fans out to social</strong>. From the Published tab, push each post to your connected accounts: Facebook, Instagram, Pinterest, X, LinkedIn, Threads, Bluesky and Telegram.</span></li>
            </ul>
          </div>
        </details>
      )}

      {fixCatResult && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-[#f5f5f7] dark:bg-[#2c2c2e] text-sm text-[#1d1d1f] dark:text-[#f5f5f7] mb-3">
          <span>{fixCatResult}</span>
          <button onClick={() => setFixCatResult(null)} className="text-[#86868b] hover:text-[#1d1d1f]"><X size={14} /></button>
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-[#86868b] dark:text-[#8e8e93] py-12 justify-center">
          <Loader2 size={16} className="animate-spin" /> Loading…
        </div>
      ) : activeTab === 'scheduled' ? (
        <ScheduledList
          items={scheduledItems}
          loading={scheduledLoading}
          error={scheduledError}
          onRefresh={loadScheduled}
          onCancel={cancelScheduled}
          onCancelPost={cancelScheduledPost}
          onPublishNow={publishNow}
          publishingNow={publishingNow}
        />
      ) : activeTab === 'posts' ? (
        <div className="flex flex-col gap-2">
          {imgToast && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[#34c759]/30 bg-[#34c759]/5 px-3 py-2 text-xs text-[#1d1d1f] dark:text-[#f5f5f7]">
              <span>{imgToast}</span>
              <button onClick={() => setImgToast(null)} className="text-[#86868b] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7]"><X size={13} /></button>
            </div>
          )}
          {/* Search — find older posts by title */}
          {!postsLoading && allBlogPosts.length > 0 && (
            <div className="relative max-w-md mb-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#86868b]" />
              <input
                type="text"
                value={postSearch}
                onChange={e => setPostSearch(e.target.value)}
                placeholder={`Search ${allBlogPosts.length} posts by title…`}
                className="w-full pl-9 pr-8 py-2 text-sm rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-[#1c1c1e] text-[#1d1d1f] dark:text-[#f5f5f7] focus:outline-none focus:border-[#7C3AED]"
              />
              {postSearch && (
                <button onClick={() => setPostSearch('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#86868b] hover:text-[#ff3b30]" title="Clear">
                  <X size={14} />
                </button>
              )}
            </div>
          )}
          {/* Bulk action toolbar */}
          {!postsLoading && allBlogPosts.length > 0 && (
            <div className="flex items-center gap-3 pb-1 flex-wrap">
              <button
                onClick={backfillVideoLinks}
                disabled={backfilling}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#34c759] text-white rounded-lg hover:bg-[#2db34a] disabled:opacity-60 transition-colors"
                title="Link old posts to their YouTube videos so Rewrite works"
              >
                {backfilling ? <><Loader2 size={11} className="animate-spin" /> Linking…</> : teal ? 'Link missing videos' : '⚡ Link missing videos'}
              </button>
              <button
                onClick={() => setSelectedPostIds(new Set(filteredPosts.filter(p => !p.thumbnail).map(p => p.id)))}
                className="text-xs text-[#86868b] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] underline"
              >
                Select no-thumbnail
              </button>
              <button
                onClick={() => setSelectedPostIds(new Set(filteredPosts.map(p => p.id)))}
                className="text-xs text-[#86868b] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] underline"
              >
                {postQuery ? `Select all ${filteredPosts.length} matching` : 'Select all'}
              </button>
              {selectedPostIds.size > 0 && (
                <>
                  <button
                    onClick={() => setSelectedPostIds(new Set())}
                    className="text-xs text-[#86868b] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] underline"
                  >
                    Clear ({selectedPostIds.size})
                  </button>
                  {/* Bulk Rewrite DISABLED 2026-06-12 (cost control — each rewrite
                      is a full Opus generation; a bulk click fires N at once).
                      Rewrite one post at a time. Flip BULK_GENERATION_ENABLED to restore. */}
                  {BULK_GENERATION_ENABLED && (userTier === 'pro' || userTier === 'admin') && (
                    <button
                      onClick={bulkRewriteSelected}
                      disabled={bulkRewriting || bulkDeleting}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#7C3AED] text-white rounded-lg hover:bg-[#7C3AED]/90 disabled:opacity-60 transition-colors"
                    >
                      {bulkRewriting
                        ? <><Loader2 size={11} className="animate-spin" /> Rewriting {bulkRewriteProgress?.done ?? 0}/{bulkRewriteProgress?.total ?? 0}…</>
                        : <><RefreshCw size={11} /> Rewrite {selectedPostIds.size} selected</>
                      }
                    </button>
                  )}
                  <button
                    onClick={bulkDeleteSelected}
                    disabled={bulkDeleting || bulkRewriting}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-red-500 text-white rounded-lg hover:bg-red-600 disabled:opacity-60 transition-colors"
                  >
                    {bulkDeleting ? <><Loader2 size={11} className="animate-spin" /> Deleting…</> : `Delete ${selectedPostIds.size} selected`}
                  </button>
                </>
              )}
            </div>
          )}

          {/* ── Published Posts — one chronological stream ───────────────
              Every post live on the blog, newest first, no split. A
              video-backed post (a library video with a generated/scheduled
              post, or a touched vertical) renders the rich VideoCard with full
              push / schedule / re-roll controls; everything else — comparisons,
              buying guides, link posts, and older/orphan reviews — renders the
              lightweight card with social fan-out. Merged + chronological
              2026-06-13 per user request: "if it's on the WordPress blog, it's
              in Published Posts."
          */}
          {(() => {
            if (postsLoading) {
              return (
                <div className="flex items-center gap-2 text-sm text-[#86868b] dark:text-[#8e8e93] py-12 justify-center">
                  <Loader2 size={16} className="animate-spin" /> Loading posts from WordPress…
                </div>
              )
            }
            if (allBlogPosts.length === 0) {
              return (
                <div className="card p-8 max-w-md flex flex-col items-center text-center gap-3">
                  <p className="text-sm font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">No posts live yet</p>
                  <p className="text-xs text-[#6e6e73] dark:text-[#ebebf0]">Everything you publish lands here, from a video (Videos tab → Generate), a comparison, a buying guide, or just a product link (New post from a link). The full post lands on your site in about 60 seconds.</p>
                </div>
              )
            }
            // Stream + search-match are memoized at component scope
            // (recentStream / recentMatched) so the catalogue isn't re-sorted on
            // every keystroke. Alias them here to keep the JSX below unchanged.
            const stream = recentStream
            const matched = postsVisible
            if (matched.length === 0) {
              const allShared = hideShared && !postQuery && recentMatched.length > 0
              return (
                <div className="card p-6 max-w-md flex flex-col items-center text-center gap-2">
                  <p className="text-sm font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">
                    {allShared ? 'All caught up: every post is shared to your socials.' : <>No posts match &ldquo;{postSearch}&rdquo;</>}
                  </p>
                  <button onClick={() => allShared ? setHideShared(false) : setPostSearch('')} className="text-xs text-[#7C3AED] hover:underline">
                    {allShared ? 'Show all posts' : 'Clear search'}
                  </button>
                </div>
              )
            }
            const totalPages = Math.max(1, Math.ceil(matched.length / POSTS_PER_PAGE))
            const safePage = Math.min(recentPage, totalPages)
            const start = (safePage - 1) * POSTS_PER_PAGE
            const end = Math.min(start + POSTS_PER_PAGE, matched.length)
            const sliced = matched.slice(start, end)
            return (
              <div className="flex flex-col gap-3 mb-3">
                <div data-tour="ct-posts" className="flex items-baseline justify-between">
                  <h3 className="text-sm font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                    {matched.length}{postQuery && matched.length !== stream.length ? ` of ${stream.length}` : ''} post{matched.length !== 1 ? 's' : ''}
                    {totalPages > 1 && (
                      <span className="ml-2 text-[11px] font-normal text-[#86868b] dark:text-[#8e8e93]">showing {start + 1} to {end}</span>
                    )}
                  </h3>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => { setHideShared(v => !v); setRecentPage(1) }}
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full border transition-colors"
                      style={hideShared
                        ? { background: 'rgb(var(--brand-rgb) / 0.12)', borderColor: 'rgb(var(--brand-rgb) / 0.4)', color: 'var(--accent)' }
                        : { background: 'transparent', borderColor: 'var(--border, rgba(0,0,0,0.12))', color: 'var(--text-soft, #6e6e73)' }}
                      title="Hide posts already shared to your connected socials. X/Twitter is excluded (rate-limited) and one stray platform failure is forgiven. Toggle off to see everything."
                    >
                      {hideShared ? '✓ Hiding shared' : 'Hide shared'}
                    </button>
                    <p className="text-[11px] text-[#86868b] dark:text-[#8e8e93]">Newest first · everything live on your blog</p>
                  </div>
                </div>
                {/* Two cards per row on wide screens — matches the Video-to-Blog
                    grid so Blog-to-Social reads as cards, not a bland full-width
                    stack. Collapses to one column below xl. */}
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 items-start">
                {sliced.map(it => {
                  if (it.kind === 'video') {
                    const video = it.video
                    return (
                  <VideoCard
                    key={video.id as string}
                    video={video}
                    hasCampaign={ccVideoSet.has(video.id as string)}
                    post={posts[video.id as string] || null}
                    wpSiteUrl={wpSiteUrl}
                    fbConnected={fbConnected}
                    pinterestConnected={pinterestConnected}
                    threadsConnected={threadsConnected}
                    linkedInConnected={linkedInConnected}
                    twitterConnected={twitterConnected}
                    blueskyConnected={blueskyConnected}
                    telegramConnected={telegramConnected}
                    instagramConnected={instagramConnected}
                    tiktokConnected={tiktokConnected}
                    fbAccounts={fbAccounts}
                    igAccounts={igAccounts}
                    userTier={userTier}
                    brandNiches={brandNiches}
                    customCategories={customCategories}
                    brandDisclaimer={brandDisclaimer}
                    brandFacebookGroups={brandFacebookGroups}
                    blogImagePref={blogImagePref}
                    siteId={siteId}
                    failedSchedulePlatforms={posts[video.id as string]?.postId ? failedSchedules[posts[video.id as string]!.postId!] : undefined}
                    onCustomCategoryAdded={setCustomCategories}
                    onGenerated={(vid, url, title, postId) => setPosts((prev) => ({ ...prev, [vid]: { url, title, postId } }))}
                    onDismiss={() => dismissVideo(video.id as string)}
                    hidden={dismissed.has(video.id as string)}
                    onDelete={(postId) => {
                      setPosts((prev) => {
                        const next = { ...prev }
                        const vid = video.id as string
                        if (next[vid]?.postId === postId) delete next[vid]
                        return next
                      })
                    }}
                    onPinPreview={setPinPreview}
                  />
                    )
                  }
                  const post = it.post
                  return (
            <div key={post.id} className={`card p-4 transition-colors ${selectedPostIds.has(post.id) ? 'ring-2 ring-[#7C3AED]/40 bg-blue-50/30 dark:bg-blue-900/10' : ''}`}>
              {/* Two rows: the post (thumbnail, title, date, where it is live),
                  then its buttons. In the two-column grid the buttons used to
                  share the first row and squeezed the title out of sight. */}
              <div className="flex flex-wrap items-center gap-3">
              <input
                type="checkbox"
                checked={selectedPostIds.has(post.id)}
                onChange={() => toggleSelect(post.id)}
                className="flex-shrink-0 w-4 h-4 rounded accent-[#7C3AED] cursor-pointer"
              />
              <div className="w-24 h-14 flex-shrink-0 rounded-lg overflow-hidden bg-gray-100 dark:bg-[#2c2c2e]">
                {post.thumbnail
                  ? <img src={post.thumbnail} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />
                  : <div className="w-full h-full" />}
              </div>
              <div className="flex-1 min-w-0">
                {/* SECURITY: render WP title as TEXT, not HTML. The WP REST
                    `title.rendered` field is raw HTML that came from another
                    WordPress install (Editor role, plugin, or compromised
                    site) — `dangerouslySetInnerHTML` here was a stored XSS
                    in the MVP origin. We decode HTML entities (so &amp; →
                    &) but never execute markup. Fixed 2026-06-06 audit. */}
                <p className="text-sm font-medium text-[#1d1d1f] dark:text-[#f5f5f7] line-clamp-2 leading-snug">
                  {(post.title || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#8217;/g, "'").replace(/&#8211;/g, '–').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#039;/g, "'")}
                </p>
                <div className="flex items-center gap-2 mt-1">
                  {(() => {
                    let slug = ''
                    try { slug = new URL(post.link).pathname.replace(/\/$/, '').split('/').filter(Boolean).pop() || '' } catch { /* ignore */ }
                    const sc = slug ? seoScores[slug] : undefined
                    if (sc === undefined) return null
                    const col = sc >= 80 ? '#34c759' : sc >= 60 ? '#ff9500' : '#ff3b30'
                    return (
                      <Link href="/seo" title="Open the SEO hub" className="text-[10px] font-bold px-1.5 py-0.5 rounded" style={{ color: col, background: `${col}1a` }}>
                        SEO {sc}
                      </Link>
                    )
                  })()}
                  <p className="text-xs text-[#86868b] dark:text-[#8e8e93]">
                    {post.date ? new Date(post.date).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : ''}
                  </p>
                </div>
                {/* "Published · where", the same badge the video cards carry,
                    from the channels this post is recorded on. */}
                {(() => {
                  const chans = publishedChannels(post.posted, !!post.pinnedPersisted || pinnedPostIds.has(post.mvpId || String(post.id)), !!post.link)
                  if (!chans.length) return null
                  return (
                    <span
                      className="inline-flex flex-wrap items-center gap-1 mt-1.5 text-[10px] font-bold rounded-full px-2 py-0.5"
                      style={{ background: 'rgba(10,132,255,0.14)', color: '#0a6fd6', border: '1px solid rgba(10,132,255,0.35)' }}
                      title={`This post is live on ${chans.join(', ')}.`}
                    >
                      ✓ Published · {chans.join(' · ')}
                    </span>
                  )
                })()}
              </div>
              <div className="basis-full flex items-center gap-2 flex-wrap">
                {/* Rewrite is Pro-only and one-shot per post. Hide for
                    everyone else — they manually edit in WordPress. */}
                {post.videoId && (userTier === 'pro' || userTier === 'admin') && (
                  <button
                    onClick={() => { setRewriteModalFeedback(''); setRewriteModal({ wpPostId: post.id, videoId: post.videoId!, used: post.rewriteCount ?? 0 }) }}
                    disabled={rewritingPostId === post.id}
                    className="text-xs text-[#86868b] hover:text-[#7C3AED] flex items-center gap-1 px-2 py-1 rounded hover:bg-blue-50 transition-colors"
                  >
                    {rewritingPostId === post.id ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
                    {rewritingPostId === post.id ? 'Rewriting…' : 'Rewrite'}
                  </button>
                )}
                {post.link && (
                  <a href={post.link} target="_blank" rel="noopener noreferrer" className="btn-secondary text-xs flex items-center gap-1">
                    <ExternalLink size={11} /> View
                  </a>
                )}
                {/* Refresh images — re-runs the in-article image step. */}
                <button
                  onClick={() => refreshImages(post.id, post.videoId)}
                  disabled={refreshingImagesId === post.id}
                  className="text-xs text-[#86868b] hover:text-[#34c759] flex items-center gap-1 px-2 py-1 rounded hover:bg-green-50 transition-colors disabled:opacity-60"
                  title="Generate / refresh the photos inside this article"
                >
                  {refreshingImagesId === post.id ? <Loader2 size={11} className="animate-spin" /> : <Wand2 size={11} />}
                  {refreshingImagesId === post.id ? 'Adding…' : 'Images'}
                </button>
                {/* Replace the post's hero / featured thumbnail with your own.
                    Prefer the blog_posts UUID when this row has one, and always
                    send the permalink: rows here are keyed by WordPress id, and
                    a post MVP never recorded (a guide whose row insert failed
                    after publishing) can only be placed by its address. */}
                <ChangeThumbnailButton postId={post.mvpId || String(post.id)} postUrl={post.link} />
                <ArtDirectorThumbnailButton postId={post.mvpId || String(post.id)} />
                <button
                  onClick={() => deletePostFromList(post.id)}
                  disabled={deletingPostId === post.id}
                  className="text-xs text-red-500 hover:text-red-600 px-2 py-1 rounded hover:bg-red-50 transition-colors"
                >
                  {deletingPostId === post.id ? <Loader2 size={12} className="animate-spin" /> : 'Delete'}
                </button>
              </div>
              </div>
              {/* Manual edit — full-width block in the card column so the
                  editor stays contained (matches the video-card editor); inside
                  the right-aligned action row it overflowed the card. */}
              <ManualEdit postId={String(post.id)} postUrl={post.link} />
              {/* Social fan-out — works for video-less ("from a link") posts
                  too, keyed on the WordPress post id. */}
              <OrphanPostShare
                postId={post.mvpId || String(post.id)}
                postUrl={post.link}
                postTitle={post.title}
                postImage={post.thumbnail}
                initialPosted={post.posted}
                pinned={pinnedPostIds.has(post.mvpId || String(post.id)) || !!post.pinnedPersisted}
                userTier={userTier}
                fbConnected={fbConnected}
                pinterestConnected={pinterestConnected}
                threadsConnected={threadsConnected}
                linkedInConnected={linkedInConnected}
                twitterConnected={twitterConnected}
                blueskyConnected={blueskyConnected}
                telegramConnected={telegramConnected}
                brandDisclaimer={brandDisclaimer}
                brandFacebookGroups={brandFacebookGroups}
                fbAccounts={fbAccounts}
                onPinPreview={setPinPreview}
              />
              {/* Share with brand — video-less posts (Levanta / Amazon-link)
                  get the same recap action as video-backed cards. Always shown
                  (unlike the social pills, which hide when no socials connect). */}
              <OrphanShareWithBrand postId={post.mvpId || String(post.id)} wpUrl={post.link} title={post.title} />
            </div>
                  )
                })}
                </div>
                {totalPages > 1 && (
                  <Pagination
                    page={safePage}
                    totalPages={totalPages}
                    onChange={(p) => {
                      setRecentPage(p)
                      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' })
                    }}
                  />
                )}
              </div>
            )
          })()}
        </div>
      ) : !allReady ? (
        <SetupGate checks={checks!} />
      ) : visibleVideos.length === 0 && videos.length === 0 ? (
        <div className="card p-8 max-w-md flex flex-col items-center text-center gap-4">
          <div className="w-12 h-12 rounded-full bg-red-50 flex items-center justify-center">
            <Youtube size={22} className="text-red-500" />
          </div>
          <div>
            <p className="text-sm font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-1">No videos synced yet</p>
            <p className="text-xs text-[#6e6e73] dark:text-[#ebebf0]">One click and we pull every public, unlisted, and draft video from your channel. ASIN-tagged videos become instant generation candidates.</p>
          </div>
          <button onClick={() => syncVideos()} disabled={syncing} className="btn-primary text-sm">
            {syncing ? <><Loader2 size={14} className="animate-spin" /> Syncing {syncProgress ? `(${syncProgress.pulled})` : ''}…</> : 'Sync now'}
          </button>
        </div>
      ) : currentTabVideos.length === 0 ? (
        <div className="card p-8 max-w-md flex flex-col items-center text-center gap-3">
          <p className="text-sm font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
            {activeTab === 'vertical' ? 'No Shorts found' : 'No long-form videos found'}
          </p>
          <p className="text-xs text-[#6e6e73] dark:text-[#ebebf0] max-w-sm">
            {activeTab === 'vertical'
              ? 'No YouTube Shorts yet. These are the source for Instagram Reels & Stories. Record one on YouTube, hit Sync again, and it shows up here.'
              : 'All your synced videos look like Shorts. Hit Sync again to refresh, or open the Shorts → Social tab to publish them as Reels.'}
          </p>
          <button onClick={() => syncVideos()} disabled={syncing} className="btn-secondary text-xs">
            {syncing ? <><Loader2 size={11} className="animate-spin" /> Syncing {syncProgress ? `(${syncProgress.pulled})` : ''}…</> : <><RefreshCw size={11} /> Re-sync videos</>}
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {/* Filter + sort bar — operates on the active video tab */}
          <div data-tour="ct-filters" className="flex items-center gap-2 flex-wrap p-2 rounded-lg bg-[#f5f5f7] dark:bg-[#2c2c2e]">
            <input
              type="search"
              value={videoSearch}
              onChange={e => setVideoSearch(e.target.value)}
              placeholder="Search title, channel, description…"
              className="flex-1 min-w-[180px] text-xs px-3 py-1.5 rounded-md bg-white dark:bg-[#1c1c1e] border border-gray-200 dark:border-white/10 text-[#1d1d1f] dark:text-[#f5f5f7] focus:border-[#7C3AED] focus:outline-none"
            />
            {tabChannels.length > 1 && (
              <select
                value={videoChannel}
                onChange={e => setVideoChannel(e.target.value)}
                className="text-xs px-2 py-1.5 rounded-md bg-white dark:bg-[#1c1c1e] border border-gray-200 dark:border-white/10 text-[#1d1d1f] dark:text-[#f5f5f7] focus:border-[#7C3AED] focus:outline-none max-w-[200px]"
                title="Filter by YouTube channel"
              >
                <option value="">All channels ({tabChannels.length})</option>
                {tabChannels.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            )}
            {/* Status filter removed 2026-08: the video→post map isn't populated
                on this tab, so the pills always read 0. The Scheduled / Blog to
                Social tabs are the reliable source of post state. */}
            {/* Channel filter — only when more than one channel is connected.
                View/blog a single channel's videos at a time. */}
            {ytChannels.length > 1 && (
              <select
                value={channelFilter}
                onChange={e => setChannelFilter(e.target.value)}
                className="text-xs px-2 py-1.5 rounded-md bg-white dark:bg-[#1c1c1e] border border-gray-200 dark:border-white/10 text-[#1d1d1f] dark:text-[#f5f5f7] focus:border-[#7C3AED] focus:outline-none max-w-[200px]"
                title="Filter by YouTube channel"
              >
                <option value="all">All channels</option>
                {ytChannels.map(c => (
                  <option key={c.id} value={c.channelId}>{c.channelTitle}{c.isDefault ? ' (default)' : ''}</option>
                ))}
              </select>
            )}
            <select
              value={videoSort}
              onChange={e => setVideoSort(e.target.value as 'newest' | 'oldest' | 'views' | 'title')}
              className="text-xs px-2 py-1.5 rounded-md bg-white dark:bg-[#1c1c1e] border border-gray-200 dark:border-white/10 text-[#1d1d1f] dark:text-[#f5f5f7] focus:border-[#7C3AED] focus:outline-none"
              title="Sort videos"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="views">Most viewed</option>
              <option value="title">Title A to Z</option>
            </select>
            {filtersActive && (
              <button
                onClick={() => { setVideoSearch(''); setVideoChannel(''); setVideoSort('newest') }}
                className="text-xs text-[#86868b] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] underline px-1"
              >
                Reset
              </button>
            )}
          </div>

          <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
            <div className="flex items-center gap-2 text-sm">
              <Sparkles size={14} className="text-[#7C3AED]" />
              <span className="text-[#6e6e73] dark:text-[#ebebf0]">
                {filtersActive
                  ? `Showing ${displayVideos.length} of ${currentTabVideos.length} videos`
                  : activeTab === 'vertical'
                    ? `${verticalVideos.length} vertical video${verticalVideos.length !== 1 ? 's' : ''}: source for Instagram Reels & Stories`
                    : `${generatedCount} of ${horizontalVideos.length} long-form videos published as blog posts`}
              </span>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {dismissed.size > 0 && (
                <>
                  <button
                    onClick={() => setShowHidden(s => !s)}
                    className="text-xs text-[#86868b] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] underline"
                    title="Reveal videos you've hidden with Dismiss"
                  >
                    {showHidden ? 'Hide hidden' : `Show hidden (${dismissed.size})`}
                  </button>
                  <button
                    onClick={unhideAllVideos}
                    className="text-xs text-[#86868b] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] underline"
                    title="Bring every hidden video back"
                  >
                    Unhide all
                  </button>
                </>
              )}
              {activeTab === 'horizontal' && selectedVideoIds.size === 0 && displayVideos.some(v => !posts[v.id as string]) && (
                <button
                  onClick={() => setSelectedVideoIds(new Set(displayVideos.filter(v => !posts[v.id as string]).map(v => v.id as string)))}
                  className="text-xs text-[#86868b] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] underline"
                >
                  Select all ungenerated
                </button>
              )}
              {selectedVideoIds.size > 0 && (() => {
                // Partition selected videos by generated/ungenerated so the
                // action buttons can show the right counts and gate themselves
                // (e.g. Schedule only makes sense for videos with a post).
                const selectedVideosArr = visibleVideos.filter(v => selectedVideoIds.has(v.id as string))
                const ungenerated = selectedVideosArr.filter(v => !posts[v.id as string])
                const generated   = selectedVideosArr.filter(v =>  posts[v.id as string])
                const bulkBusy = bulkGenerating || bulkCategoryApplying
                return (
                  <>
                    <button
                      onClick={() => setSelectedVideoIds(new Set())}
                      disabled={bulkBusy}
                      className="text-xs text-[#86868b] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] underline disabled:opacity-60"
                    >
                      Clear ({selectedVideoIds.size})
                    </button>
                    {/* Bulk generate + bulk schedule DISABLED 2026-06-12 (cost
                        control). One unattended "Generate N" / "Bulk schedule N"
                        click could fire dozens–hundreds of Opus generations — the
                        overnight-$60 spike. Generate one video at a time from its
                        card. Flip BULK_GENERATION_ENABLED to restore. */}
                    {BULK_GENERATION_ENABLED && ungenerated.length > 0 && (
                      <button
                        onClick={bulkGenerateSelected}
                        disabled={bulkBusy}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#7C3AED] text-white rounded-lg hover:bg-[#6D28D9] disabled:opacity-60 transition-colors"
                      >
                        {bulkGenerating
                          ? <><Loader2 size={11} className="animate-spin" /> Generating {bulkGenerateProgress?.done ?? 0}/{bulkGenerateProgress?.total ?? 0}…</>
                          : <><Sparkles size={11} /> Generate {ungenerated.length} ungenerated</>
                        }
                      </button>
                    )}
                    {BULK_GENERATION_ENABLED && ungenerated.length > 0 && (
                      <button
                        onClick={() => setBulkScheduleVideosOpen(true)}
                        disabled={bulkBusy}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-[#7C3AED]/40 text-[#7C3AED] rounded-lg hover:bg-[#7C3AED]/5 disabled:opacity-60 transition-colors"
                        title="Schedule generation + social cascade for each selected video at staggered times"
                      >
                        <Calendar size={11} /> Bulk schedule {ungenerated.length}
                      </button>
                    )}
                    {/* Set Category — works on all selected, generated or not.
                        Inline picker so it stays on-page (no modal needed). */}
                    <div className="relative">
                      <button
                        onClick={() => setBulkCategoryOpen(o => !o)}
                        disabled={bulkBusy}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-gray-200 dark:border-white/10 bg-white dark:bg-[#1c1c1e] text-[#1d1d1f] dark:text-[#f5f5f7] rounded-lg hover:border-gray-300 disabled:opacity-60 transition-colors"
                      >
                        {bulkCategoryApplying
                          ? <><Loader2 size={11} className="animate-spin" /> Applying {bulkCategoryProgress?.done ?? 0}/{bulkCategoryProgress?.total ?? 0}…</>
                          : <>Set category…</>
                        }
                      </button>
                      {bulkCategoryOpen && !bulkCategoryApplying && (
                        <div className="absolute top-full mt-1 right-0 z-30 bg-white dark:bg-[#1c1c1e] border border-gray-200 dark:border-white/10 rounded-lg shadow-xl max-h-[300px] overflow-y-auto w-56">
                          {brandNiches.length > 0 && (
                            <div className="border-b border-gray-100 dark:border-white/10 py-1">
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#86868b] px-3 py-1.5">Your brand niches</p>
                              {brandNiches.map(c => (
                                <button key={c} onClick={() => bulkSetCategory(c)} className="block w-full text-left px-3 py-1.5 text-xs text-[#1d1d1f] dark:text-[#f5f5f7] hover:bg-gray-50 dark:hover:bg-white/5">{c}</button>
                              ))}
                            </div>
                          )}
                          {customCategories.length > 0 && (
                            <div className="border-b border-gray-100 dark:border-white/10 py-1">
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#86868b] px-3 py-1.5">Custom</p>
                              {customCategories.map(c => (
                                <button key={c} onClick={() => bulkSetCategory(c)} className="block w-full text-left px-3 py-1.5 text-xs text-[#1d1d1f] dark:text-[#f5f5f7] hover:bg-gray-50 dark:hover:bg-white/5">{c}</button>
                              ))}
                            </div>
                          )}
                          <div className="py-1">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#86868b] px-3 py-1.5">Other</p>
                            {ALL_CATEGORIES.filter(c => !brandNiches.includes(c) && !customCategories.includes(c)).map(c => (
                              <button key={c} onClick={() => bulkSetCategory(c)} className="block w-full text-left px-3 py-1.5 text-xs text-[#1d1d1f] dark:text-[#f5f5f7] hover:bg-gray-50 dark:hover:bg-white/5">{c}</button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                    {generated.length > 0 && (
                      <button
                        onClick={() => setBulkScheduleOpen(true)}
                        disabled={bulkBusy}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-gray-200 dark:border-white/10 bg-white dark:bg-[#1c1c1e] text-[#1d1d1f] dark:text-[#f5f5f7] rounded-lg hover:border-gray-300 disabled:opacity-60 transition-colors"
                      >
                        Schedule {generated.length}…
                      </button>
                    )}
                  </>
                )
              })()}
            </div>
          </div>
          {/* Two cards per row on wide screens (was a single full-width stack,
              which read as bland rows). Collapses to one column below xl. */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 items-start">
          {pagedVideos.map((video) => {
            const isSelected = selectedVideoIds.has(video.id as string)
            return (
              <div key={video.id as string} data-tour="ct-video" className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={() => toggleVideoSelect(video.id as string)}
                  className="mt-5 flex-shrink-0 w-4 h-4 rounded accent-[#7C3AED] cursor-pointer"
                  title="Select for bulk actions"
                />
                <div className="flex-1 min-w-0">
                  <VideoCard
                    video={video}
                    hasCampaign={ccVideoSet.has(video.id as string)}
                    post={posts[video.id as string] || null}
                    wpSiteUrl={wpSiteUrl}
                    fbConnected={fbConnected}
                    pinterestConnected={pinterestConnected}
                    threadsConnected={threadsConnected}
                    linkedInConnected={linkedInConnected}
                    twitterConnected={twitterConnected}
                    blueskyConnected={blueskyConnected}
                    telegramConnected={telegramConnected}
                    instagramConnected={instagramConnected}
                    tiktokConnected={tiktokConnected}
                    fbAccounts={fbAccounts}
                    igAccounts={igAccounts}
                    userTier={userTier}
                    brandNiches={brandNiches}
                    customCategories={customCategories}
                    brandDisclaimer={brandDisclaimer}
                    brandFacebookGroups={brandFacebookGroups}
                    blogImagePref={blogImagePref}
                    siteId={siteId}
                    failedSchedulePlatforms={posts[video.id as string]?.postId ? failedSchedules[posts[video.id as string]!.postId!] : undefined}
                    onCustomCategoryAdded={setCustomCategories}
                    onGenerated={(vid, url, title, postId) => setPosts((prev) => ({ ...prev, [vid]: { url, title, postId } }))}
                    onDismiss={() => dismissVideo(video.id as string)}
                    hidden={dismissed.has(video.id as string)}
                    onDelete={(postId) => {
                      setPosts((prev) => {
                        const next = { ...prev }
                        const vid = video.id as string
                        if (next[vid]?.postId === postId) delete next[vid]
                        return next
                      })
                    }}
                    onPinPreview={setPinPreview}
                  />
                </div>
              </div>
            )
          })}
          </div>
          {videosTotalPages > 1 && (
            <Pagination
              page={videosSafePage}
              totalPages={videosTotalPages}
              onChange={(p) => {
                setVideosPage(p)
                if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' })
              }}
            />
          )}
          {nextPageToken && (
            <button onClick={loadMore} disabled={loadingMore} className="btn-secondary text-sm self-center mt-2">
              {loadingMore ? <><Loader2 size={14} className="animate-spin" /> Loading…</> : <><RefreshCw size={14} /> Load more videos</>}
            </button>
          )}
        </div>
      )}

      {/* Pinterest preview modal */}
      {pinPreview && (
        <PinterestPreviewModal
          data={pinPreview}
          onPublish={handlePublishPin}
          onClose={() => { if (!pinPublishingFor) setPinPreview(null) }}
        />
      )}

      {/* Brand message settings — the recap template "Share with brand" uses. */}
      {brandSettingsOpen && <BrandRecapSettingsModal onClose={() => setBrandSettingsOpen(false)} />}
      {/* Auto-pilot — one post a day from the next un-blogged video. */}
      {autoPilotOpen && <AutoPilotModal onClose={() => setAutoPilotOpen(false)} onChange={setAutoPilotOn} />}
      <SocialLinkModeModal open={linkModeOpen} onClose={() => setLinkModeOpen(false)} />

      {/* Recategorize preview modal — dryRun first, apply on confirm. */}
      {catPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4" onClick={() => !catApplying && setCatPreview(null)}>
          <div className="bg-white dark:bg-[#1c1c1e] rounded-2xl shadow-2xl max-w-2xl w-full max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-5 border-b border-gray-100 dark:border-white/10">
              <div>
                <h3 className="text-base font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">Recategorize preview</h3>
                <p className="text-xs text-[#6e6e73] dark:text-[#ebebf0] mt-0.5">
                  {catPreview.length} post{catPreview.length !== 1 ? 's' : ''} will be re-categorized. Nothing&apos;s saved yet.
                </p>
              </div>
              <button
                onClick={() => !catApplying && setCatPreview(null)}
                disabled={catApplying}
                className="text-[#86868b] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] disabled:opacity-40"
              >
                <X size={18} />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 p-5">
              <ul className="flex flex-col gap-2">
                {catPreview.map((row, i) => (
                  <li key={i} className="flex items-start justify-between gap-3 p-3 rounded-lg bg-[#f5f5f7] dark:bg-[#2c2c2e]">
                    <p className="text-sm text-[#1d1d1f] dark:text-[#f5f5f7] flex-1 line-clamp-2">{row.title}</p>
                    <span className="text-xs font-semibold text-[#7C3AED] whitespace-nowrap mt-0.5">→ {row.category}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex items-center justify-end gap-2 p-5 border-t border-gray-100 dark:border-white/10">
              <button
                onClick={() => !catApplying && setCatPreview(null)}
                disabled={catApplying}
                className="btn-secondary text-sm"
              >
                Cancel
              </button>
              <button
                onClick={applyFixCategories}
                disabled={catApplying}
                className="btn-primary text-sm"
              >
                {catApplying
                  ? <><Loader2 size={14} className="animate-spin" /> Applying…</>
                  : `Apply to ${catPreview.length} post${catPreview.length !== 1 ? 's' : ''}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Affiliate-link repair preview — dryRun first, apply on confirm. */}
      {affPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4" onClick={() => !affApplying && setAffPreview(null)}>
          <div className="bg-white dark:bg-[#1c1c1e] rounded-2xl shadow-2xl max-w-2xl w-full max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-5 border-b border-gray-100 dark:border-white/10">
              <div>
                <h3 className="text-base font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
                  {affMode === 'regroup' ? 'Re-route Geniuslinks to per-site groups' : 'Fix affiliate links'}
                </h3>
                <p className="text-xs text-[#6e6e73] dark:text-[#ebebf0] mt-0.5">
                  {affMode === 'regroup'
                    ? `${affPreview.length} post${affPreview.length !== 1 ? 's' : ''} carry a geni.us link that will be re-wrapped in the correct per-site group. Each link gets a NEW shortcode. The old one stays alive in your Geniuslink dashboard but is no longer in your post. Uncheck any you want to skip.`
                    : (() => {
                        // Say what each half of the list is. A broken link and a
                        // working link in the wrong style are different things
                        // to agree to, and a creator deserves to see which is
                        // which before ticking the box.
                        const broke = affPreview.filter(r => r.reason === 'broken').length
                        const styled = affPreview.filter(r => r.reason === 'restyle').length
                        // Posts whose own buy link is fine and whose OTHER
                        // links are not. Named separately because ticking one
                        // agrees to something different: nothing about the
                        // main button changes.
                        const extra = affPreview.filter(r => r.reason === 'extras').length
                        const bits: string[] = []
                        if (broke) bits.push(`${broke} ${broke === 1 ? 'has a broken buy link' : 'have a broken buy link'}`)
                        if (styled) bits.push(`${styled} ${styled === 1 ? 'uses a link style' : 'use a link style'} you didn't choose${affStyleLabel ? ` and will move to ${affStyleLabel}` : ''}`)
                        if (extra) bits.push(`${extra} ${extra === 1 ? 'has a correct buy link but other links on the page that are not' : 'have a correct buy link but other links on the page that are not'}`)
                        const lead = bits.length ? bits.join(', and ') : `${affPreview.length} need${affPreview.length === 1 ? 's' : ''} a new buy link`
                        // The scan covers every post now, so there is no
                        // "and some more you can't see" to disclose.
                        return `${lead}. Uncheck any you don't want to change. Nothing's saved yet.`
                      })()}
                </p>
                {/* The list above counts POSTS, one link each. This counts every
                    link on every page. When the two disagree, the gap is the
                    part the button will not fix, and hiding it is how a creator
                    ends up applying a fix and still seeing raw Amazon links. */}
                {affCensusNote && (
                  <p className="text-[11px] text-[#b45309] dark:text-[#fbbf24] mt-1.5">{affCensusNote}</p>
                )}
              </div>
              <button
                onClick={() => !affApplying && setAffPreview(null)}
                disabled={affApplying}
                className="text-[#86868b] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] disabled:opacity-40"
              >
                <X size={18} />
              </button>
            </div>

            <div className="px-5 pt-3 flex items-center gap-3 text-xs">
              <button onClick={() => setAffSelected(new Set(affPreview.map(r => r.postId)))} className="text-[#7C3AED] hover:underline">Select all</button>
              <span className="text-[#d2d2d7] dark:text-white/15">·</span>
              <button onClick={() => setAffSelected(new Set())} className="text-[#86868b] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] hover:underline">Select none</button>
              <span className="ml-auto text-[#86868b]">{affSelected.size} of {affPreview.length} selected</span>
            </div>

            <div className="overflow-y-auto flex-1 p-5 pt-3">
              <ul className="flex flex-col gap-2">
                {affPreview.map((row) => {
                  const checked = affSelected.has(row.postId)
                  return (
                    <li
                      key={row.postId}
                      onClick={() => setAffSelected(prev => { const n = new Set(prev); if (n.has(row.postId)) n.delete(row.postId); else n.add(row.postId); return n })}
                      className={`flex items-start gap-3 p-3 rounded-lg cursor-pointer transition-colors ${checked ? 'bg-[#f5f5f7] dark:bg-[#2c2c2e]' : 'bg-transparent border border-dashed border-gray-200 dark:border-white/10 opacity-60'}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {}}
                        className="mt-0.5 h-4 w-4 flex-shrink-0 accent-[#7C3AED] cursor-pointer"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start gap-2 mb-1">
                          <p className="text-sm text-[#1d1d1f] dark:text-[#f5f5f7] line-clamp-2 flex-1">{row.title}</p>
                          {row.reason === 'restyle' && (
                            <span className="flex-shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-[#7C3AED]/10 text-[#7C3AED] font-semibold">Wrong style</span>
                          )}
                          {row.reason === 'broken' && (
                            <span className="flex-shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-[#ff3b30]/10 text-[#ff3b30] font-semibold">Broken</span>
                          )}
                          {/* The buy button is already right. What is wrong is
                              the inline links, the price strip, the showcase
                              button or the sticky mobile bar. Its own badge
                              because it is a different thing to agree to. */}
                          {row.reason === 'extras' && (
                            <span className="flex-shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-[#ff9500]/10 text-[#b45309] font-semibold">Other links</span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#ff3b30] break-all font-mono">− {row.oldUrl}</p>
                        {row.newUrl
                          ? <p className="text-[11px] text-[#34c759] break-all font-mono">+ {row.newUrl}</p>
                          : <p className="text-[11px] text-[#34c759]">+ a new {affStyleLabel ? affStyleLabel.replace(/s$/, '') : 'link'}, created when you apply</p>}
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>

            <div className="flex items-center justify-end gap-2 p-5 border-t border-gray-100 dark:border-white/10">
              <button
                onClick={() => !affApplying && setAffPreview(null)}
                disabled={affApplying}
                className="btn-secondary text-sm"
              >
                Cancel
              </button>
              <button
                onClick={applyFixAffiliate}
                disabled={affApplying || affSelected.size === 0}
                className="btn-primary text-sm"
              >
                {affApplying
                  ? <><Loader2 size={14} className="animate-spin" /> {affProgress ? `Fixing ${affProgress.done} of ${affProgress.total}…` : 'Fixing…'}</>
                  : `Fix ${affSelected.size} link${affSelected.size !== 1 ? 's' : ''}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Schedule modal — only the videos that have a published post
          are passed in, because scheduling requires an existing blog_posts.id. */}
      {/* Bulk schedule UN-GENERATED videos — full generate + cascade per
          video at staggered times. Content-calendar feature for the
          backlog. See components/content/BulkScheduleVideosModal.tsx. */}
      {bulkScheduleVideosOpen && (() => {
        const eligible = visibleVideos
          .filter(v => selectedVideoIds.has(v.id as string) && !posts[v.id as string])
          .map(v => ({ id: v.id as string, title: v.title as string }))
        const connectedSet = new Set<SchedulableSocial>()
        if (fbConnected) connectedSet.add('facebook')
        if (threadsConnected) connectedSet.add('threads')
        if (twitterConnected) connectedSet.add('twitter')
        if (linkedInConnected) connectedSet.add('linkedin')
        if (blueskyConnected) connectedSet.add('bluesky')
        if (telegramConnected) connectedSet.add('telegram')
        // Connection-only — the modal applies the tier gate + upgrade nudge.
        if (pinterestConnected) connectedSet.add('pinterest')
        return (
          <BulkScheduleVideosModal
            videos={eligible}
            connectedChannels={connectedSet}
            userTier={userTier}
            open={bulkScheduleVideosOpen}
            onClose={() => setBulkScheduleVideosOpen(false)}
            onDone={({ successCount, videoIds }) => {
              if (successCount > 0) {
                // Move successfully scheduled videos out of selection so
                // the user sees the kanban transition naturally on close.
                setSelectedVideoIds(prev => {
                  const next = new Set(prev)
                  for (const id of videoIds) next.delete(id)
                  return next
                })
                // Refresh the Scheduled tab next time it opens.
                setScheduledItems(null)
              }
              setBulkScheduleVideosOpen(false)
            }}
          />
        )
      })()}

      {bulkScheduleOpen && (() => {
        const eligible = visibleVideos
          .filter(v => selectedVideoIds.has(v.id as string) && posts[v.id as string]?.postId)
          .map(v => ({
            postId: posts[v.id as string]!.postId!,
            videoTitle: v.title as string,
          }))
        return (
          <BulkScheduleModal
            posts={eligible}
            platforms={[
              { key: 'facebook', label: 'Facebook', color: '#1877f2', connected: fbConnected,        dryRunEndpoint: '/api/blog/facebook-post' },
              { key: 'threads',  label: 'Threads',  color: '#000000', connected: threadsConnected,   dryRunEndpoint: '/api/blog/threads-post' },
              { key: 'twitter',  label: 'X',        color: '#000000', connected: twitterConnected,   dryRunEndpoint: '/api/blog/twitter-post' },
              { key: 'linkedin', label: 'LinkedIn', color: '#0a66c2', connected: linkedInConnected,  dryRunEndpoint: '/api/blog/linkedin-post' },
              { key: 'bluesky',  label: 'Bluesky',  color: '#1185fe', connected: blueskyConnected,   dryRunEndpoint: '/api/blog/bluesky-post' },
              { key: 'telegram', label: 'Telegram', color: '#229ED9', connected: telegramConnected,  dryRunEndpoint: '/api/blog/telegram-post' },
            ]}
            fbAccounts={fbAccounts}
            onClose={() => setBulkScheduleOpen(false)}
            onScheduled={({ ok, failed, firstError }) => {
              setFixCatResult(`${ok} scheduled${failed > 0 ? ` · ${failed} failed${firstError ? ` (${firstError})` : ''}` : ''}`)
              setSelectedVideoIds(new Set())
              // Refresh the Scheduled tab next time it opens
              setScheduledItems(null)
            }}
          />
        )
      })()}

      {/* Posts-tab row-level Rewrite modal. Captures the Pro user's
          feedback before triggering the one-shot AI rewrite. */}
      {rewriteModal && (
        <RewriteFeedbackModal
          value={rewriteModalFeedback}
          used={rewriteModal.used}
          onChange={setRewriteModalFeedback}
          onCancel={() => setRewriteModal(null)}
          onSubmit={() => {
            const fb = rewriteModalFeedback.trim()
            const target = rewriteModal
            setRewriteModal(null)
            if (!target || fb.length === 0) return
            rewritePost(target.wpPostId, target.videoId, fb)
          }}
        />
      )}
      <ConfirmHost />
    </>
  )
}

// Colour tints for the toolbar tiles — a soft icon-chip background + a solid
// icon colour, grouped by function (fix = amber/rose, settings = blue/violet,
// data = green/slate) so the row reads at a glance instead of a wall of grey.
const TOOL_TINTS: Record<string, { bg: string; fg: string }> = {
  amber:  { bg: 'rgba(245,158,11,0.15)', fg: '#d97706' },
  rose:   { bg: 'rgba(244,63,94,0.15)',  fg: '#e11d48' },
  blue:   { bg: 'rgba(10,132,255,0.15)', fg: '#0a84ff' },
  // The brand colour: violet in the old look, teal in the new one (globals.css).
  violet: { bg: 'rgb(var(--brand-rgb) / 0.15)', fg: 'var(--accent)' },
  green:  { bg: 'rgba(52,199,89,0.16)',  fg: '#1f8a3a' },
  slate:  { bg: 'var(--surface-2)',      fg: 'var(--text-soft)' },
}

// A larger, self-describing toolbar tile: a colour-coded icon chip, a bold
// label, and a one-line "what it does". Replaces the old row of identical grey
// pills so each action says what it does and reads by colour.
function ToolButton({ tint, icon, label, desc, onClick, loading, disabled, title, active }: {
  tint: keyof typeof TOOL_TINTS
  icon: React.ReactNode
  label: string
  desc: string
  onClick: () => void
  loading?: boolean
  disabled?: boolean
  title?: string
  /** When true, the button shows an unmistakable "ON" state (green accent +
   *  badge) so the user can see the feature is active without opening it. */
  active?: boolean
}) {
  const t = TOOL_TINTS[tint]
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className="flex w-full items-center gap-3 rounded-2xl border pl-2.5 pr-4 py-3.5 text-left transition-all hover:shadow-md disabled:opacity-60 active:scale-[0.99]"
      style={{
        borderColor: active ? '#16a34a' : 'var(--border)',
        background: active ? 'rgba(22,163,74,0.10)' : 'var(--surface)',
        boxShadow: active ? '0 0 0 1px #16a34a inset' : undefined,
      }}
    >
      <span className="grid place-items-center w-11 h-11 rounded-xl flex-shrink-0" style={{ background: active ? 'rgba(22,163,74,0.18)' : t.bg, color: active ? '#16a34a' : t.fg }}>
        {loading ? <Loader2 size={19} className="animate-spin" /> : icon}
      </span>
      <span className="flex flex-col leading-tight min-w-0">
        <span className="text-[14px] font-bold truncate flex items-center gap-1.5" style={{ color: 'var(--text)' }}>
          {label}
          {active && <span className="text-[9px] font-bold px-1.5 py-[1px] rounded-full flex-shrink-0" style={{ background: '#16a34a', color: '#fff', letterSpacing: '0.03em' }}>ON</span>}
        </span>
        <span className="text-[12px] truncate" style={{ color: active ? '#16a34a' : 'var(--text-faint)' }}>{active ? 'On: auto-publishing' : desc}</span>
      </span>
    </button>
  )
}
