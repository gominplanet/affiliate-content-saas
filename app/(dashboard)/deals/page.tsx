// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Deals Hub page (Studio + Pro + Admin).
//
// User flow:
//   1. Paste an Amazon URL or ASIN.
//   2. Optional: promo code (string), promo URL (replaces the buy-button href).
//   3. Optional: pick an occasion (Prime Day, Black Friday, etc.) or leave
//      on "Auto-detect from today's date".
//   4. Optional: manual deal-end date when Amazon doesn't expose one.
//   5. Toggle: FULL AUTO (one-shot publish) vs LET ME SEE (preview the
//      scraped product + computed deal, edit, then publish).
//   6. Recent Deals list with View + Delete on each row.

'use client'

import { useEffect, useState, FormEvent } from 'react'
import { DealsHubGuide } from '@/components/guide/tool-guides'
import { toast } from 'sonner'
import Link from 'next/link'
import {
  BadgePercent,
  Sparkles,
  ExternalLink,
  Loader2,
  ArrowRight,
  Zap,
  Eye,
  X,
  CheckCircle2,
  Trash2,
  Calendar,
  Clock,
  Tag,
  Link as LinkIcon,
  RotateCcw,
  DollarSign,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/ui/useConfirm'
// DealsCsvImporter + /api/deals/parse-csv removed 2026-06-05. Amazon's
// Promotions/Deals Hub export was triggering Supabase Disk IO budget
// depletion when users dropped 1000+ row CSVs through the
// browser→server upsert pipeline, and the resulting deal posts were
// rarely curated. Users add deals one product at a time via the
// single-deal form above — slower but more deliberate, and cheap on
// the DB. If we bring bulk import back, do it via a browser-only
// filter pass (like /admin/creator-campaigns) so the server never
// sees the un-filtered rows.
import FeatureLockedCard from '@/components/ui/FeatureLockedCard'
import { createBrowserClient } from '@/lib/supabase/client'
import { type Tier } from '@/lib/tier'
import { effectiveTier, VIEW_AS_EVENT } from '@/lib/view-as'
import { DEALS_HUB_PAUSED } from '@/lib/deal-occasion'
import { canUsePreview } from '@/lib/labs-preview'
import DealsHubImport from '@/components/deals/DealsHubImport'
import QuickPostModal, { type QuickPostDeal } from '@/components/deal/QuickPostModal'
import ShowcaseToggle, { useShowcase } from '@/components/product/ShowcaseToggle'
import { tierAllowsSocial } from '@/lib/tier'
import { ByLook } from '@/components/layout/teal-ui'
import PageHero from '@/components/layout/PageHero'

interface DealRow {
  id: string
  title: string
  slug: string
  url: string | null
  wpPostId: number | null
  asin: string | null
  created_at: string
  seo_keyword: string | null
  occasion: string
  priceWas: string | null
  priceSale: string | null
  dealEndsAt: string | null
  /** 'published' (live now) or 'scheduled' (WP will publish at
   *  scheduledAt). Drives the per-row status pill on Recent Deals. */
  status?: string
  scheduledAt?: string | null
}

interface OccasionOption {
  slug: string
  label: string
  badgeLabel: string
}

interface ProductPreview {
  asin: string
  title: string
  price: string | null
  priceWas: string | null
  priceSale: string | null
  discountPct: number | null
  dealBadge: string | null
  dealEndsAt: string | null
  rating: string | null
  imageUrl: string | null
}

interface DealPreview {
  badgeLabel: string
  savingsLine: string | null
  hasExplicitDiscount: boolean
  mode: 'discount' | 'low_price_alert'
}

interface PreviewResp {
  preview: true
  product: ProductPreview
  deal: DealPreview
  occasion: { slug: string; label: string; badgeLabel: string }
  promo: { code: string | null; url: string | null }
}

type Mode = 'auto' | 'review'

// ── datetime-local helpers ───────────────────────────────────────────────
// A <input type="datetime-local"> yields a zone-less string ("2026-06-15T09:00")
// that the browser means in LOCAL time. We convert to a real UTC ISO before
// sending so the server (Vercel = UTC) — and then WordPress's native future-
// publish — fires at the instant the user actually picked, not the same wall-
// clock reinterpreted as UTC. WP's REST `date` field detects the Z offset and
// converts to the site timezone itself.
function localToIso(v: string): string | undefined {
  if (!v) return undefined
  const d = new Date(v)
  return isNaN(d.getTime()) ? undefined : d.toISOString()
}
/** Format a Date as the value a datetime-local input expects (local time). */
function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
/** Friendly local label for toasts + confirmations ("Jun 15, 9:00 AM"). */
function formatSchedule(v: string): string {
  const d = new Date(v)
  if (isNaN(d.getTime())) return ''
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export default function DealsHubPage() {
  const { confirm, ConfirmHost } = useConfirm()
  const [deals, setDeals] = useState<DealRow[]>([])
  const [occasions, setOccasions] = useState<OccasionOption[]>([])
  const [loading, setLoading] = useState(true)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null)
  const [refreshingId, setRefreshingId] = useState<string | null>(null)
  // When the server detects migration 093 hasn't been applied, this is set
  // to the migration name. The page renders a yellow banner at the top
  // with the SQL the user needs to run in Supabase. Without this, deal
  // posts publish to WP but never appear in Recent deals — exactly the
  // bug the user reported.
  const [migrationNeeded, setMigrationNeeded] = useState<string | null>(null)

  // Form state
  const [input, setInput] = useState('')
  const [promoCode, setPromoCode] = useState('')
  const [promoUrl, setPromoUrl] = useState('')
  const [occasion, setOccasion] = useState<string>('auto')
  const [manualDealEnd, setManualDealEnd] = useState<string>('')
  // Schedule publish (optional). When set, the post is written + baked now but
  // held back as a WordPress 'future' post; WP auto-publishes it live at this
  // instant. Empty → publish immediately. This is the "deal only starts on a
  // certain date" flow — prep a Prime Day / Black Friday post days ahead.
  const [scheduleAt, setScheduleAt] = useState<string>('')
  const [minSchedule, setMinSchedule] = useState<string>('') // earliest pickable slot
  const [generating, setGenerating] = useState(false)

  // Full Auto vs Let-Me-See — persisted across visits.
  const [mode, setMode] = useState<Mode>('review')
  const [preview, setPreview] = useState<PreviewResp | null>(null)
  // SOCIALS ONLY. A Deals Hub run normally writes a WordPress post and then
  // pushes it out. Plenty of creators do not want the post at all: the deal is
  // the content, the socials are the destination, and the blog is a step they
  // are paying for in time and in their monthly generations.
  //
  // This does not duplicate the publish path. It resolves the product through
  // the SAME preview scrape, then hands {asin, title, imageUrl} to the same
  // QuickPostModal that Deal Radar already uses — which already does platform
  // selection, captions, affiliate links, publish AND schedule. Nothing is
  // written to WordPress on this path, so it costs no blog generation.
  const [socialsOnly, setSocialsOnly] = useState(false)
  // Opt a BLOG deal post out of the affiliate link and point it at the
  // creator's TikTok Shop instead. The socials-only path has its own copy of
  // this control inside the quick-post modal, because that post is composed
  // there and can be scheduled separately.
  const showcase = useShowcase()
  const [socialDeal, setSocialDeal] = useState<QuickPostDeal | null>(null)
  // Editable copy of preview values (so the user can adjust occasion/promo
  // before committing).
  const [previewOccasion, setPreviewOccasion] = useState<string>('auto')
  const [previewPromoCode, setPreviewPromoCode] = useState('')
  const [previewPromoUrl, setPreviewPromoUrl] = useState('')
  const [previewDealEnd, setPreviewDealEnd] = useState('')
  const [previewScheduleAt, setPreviewScheduleAt] = useState('')

  // Tier restructure 2026-06-04: Deals Hub is Studio + Pro only. Trial +
  // Creator see the FeatureLockedCard upsell. tier === null while loading
  // so non-Studio users don't see the form flash before the lock card.
  //
  // effectiveTier() honors the admin View-as override so admins can preview
  // the gated experience without changing their DB tier.
  const [tier, setTier] = useState<Tier | null>(null)
  useEffect(() => {
    let cancelled = false
    let realTier: string = 'trial'
    const apply = () => { if (!cancelled) setTier(effectiveTier(realTier)) }

    ;(async () => {
      try {
        const supabase = createBrowserClient()
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) { realTier = 'trial'; apply(); return }
        const { data } = await supabase
          .from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
        realTier = (data as { tier?: string } | null)?.tier ?? 'trial'
        apply()
      } catch {
        realTier = 'trial'
        apply()
      }
    })()

    window.addEventListener(VIEW_AS_EVENT, apply)
    return () => { cancelled = true; window.removeEventListener(VIEW_AS_EVENT, apply) }
  }, [])

  // Opened from Labs > Deals Hub import: the panel renders once the tier is
  // known, so the browser's own jump to #deals-import happens too early.
  useEffect(() => {
    if (!tier || typeof window === 'undefined' || window.location.hash !== '#deals-import') return
    const t = setTimeout(() => document.getElementById('deals-import')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150)
    return () => clearTimeout(t)
  }, [tier])

  // ── Deal Radar hand-off ──────────────────────────────────────────────────
  // Amazon Deal Radar's "Make blog post" deep-links here with ?asin=… so the
  // creator lands with the product prefilled, ready to generate.
  useEffect(() => {
    try {
      const asin = new URLSearchParams(window.location.search).get('asin')
      if (asin && /^[A-Za-z0-9]{10}$/.test(asin)) setInput(asin.toUpperCase())
    } catch { /* no-op */ }
  }, [])

  // ── Load mode from localStorage on mount + seed the schedule field's min ─
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('mvp_deals_mode')
      if (saved === 'auto' || saved === 'review') setMode(saved)
    } catch { /* ignore */ }
    // Earliest selectable publish time = 5 minutes out (the server requires
    // 60s+; the buffer keeps the picker from offering an already-stale slot).
    // Computed in an effect, not at render, to avoid an SSR hydration mismatch.
    setMinSchedule(toLocalInput(new Date(Date.now() + 5 * 60 * 1000)))
  }, [])

  function pickMode(m: Mode) {
    setMode(m)
    try { window.localStorage.setItem('mvp_deals_mode', m) } catch { /* ignore */ }
  }

  // ── Initial fetch: deal rows + occasion catalogue ───────────────────────
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch('/api/deals')
        const j = await res.json() as {
          deals?: DealRow[]
          occasions?: OccasionOption[]
          error?: string
          dbError?: string
          migrationNeeded?: string
        }
        if (cancelled) return
        if (j.deals) setDeals(j.deals)
        if (j.occasions) setOccasions(j.occasions)
        if (j.migrationNeeded) setMigrationNeeded(j.migrationNeeded)
        if (j.dbError) toast.error(j.dbError)
      } catch { /* ignore */ }
      if (!cancelled) setLoading(false)
    })()
    return () => { cancelled = true }
  }, [])

  // ── Submit handler. Calls /api/deals with preview when mode='review',
  //         straight publish when mode='auto'. ────────────────────────────
  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!input.trim() || generating) return

    setGenerating(true)
    try {
      const body: Record<string, unknown> = {
        url: input.trim(),
        promoCode: promoCode.trim() || undefined,
        promoUrl: promoUrl.trim() || undefined,
        occasion: occasion,
        manualDealEnd: manualDealEnd || undefined,
        // Blog path only. Socials-only sends this from the quick-post modal.
        ...(socialsOnly ? {} : {
          useShowcase: showcase.on,
          showcaseUrl: showcase.override.trim() || undefined,
        }),
      }
      if (socialsOnly || mode === 'review') {
        // Preview only scrapes — don't send the schedule (a past/too-soon
        // value would 400 the preview instead of showing the product). The
        // picked time is carried into the preview card below so the user
        // can confirm or tweak it before the real publish.
        //
        // Socials-only ALWAYS takes this branch, whichever mode is selected:
        // the scrape is the only thing it needs, and any other branch would
        // write the blog post this mode exists to skip.
        body.preview = true
      } else {
        // Full-auto: schedule now if a time was picked, else publish live.
        const iso = localToIso(scheduleAt)
        if (iso) body.scheduledAt = iso
      }

      const res = await fetch('/api/deals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      let j = await res.json()
      // Already posted this ASIN — confirm before publishing (and burning) a second.
      if (j.duplicate) {
        const ok = window.confirm(`You've already posted this product${j.existingTitle ? ` ("${String(j.existingTitle).slice(0, 60)}")` : ''}. Publish another article about it anyway?`)
        if (!ok) return
        const r2 = await fetch('/api/deals', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...body, confirmDuplicate: true }),
        })
        j = await r2.json()
        if (!r2.ok) { toast.error(j.error || 'Generation failed'); return }
      } else if (!res.ok) {
        toast.error(j.error || 'Generation failed')
        return
      }

      if (j.preview && socialsOnly) {
        // Straight to the socials composer. No blog preview card, no post.
        const pr = (j as PreviewResp).product
        if (!pr?.asin) { toast.error('Could not read that product. Check the link and try again.'); return }
        setSocialDeal({ asin: pr.asin, title: pr.title, imageUrl: pr.imageUrl })
        return
      }
      if (j.preview) {
        // Show the preview card — user edits then clicks Publish.
        setPreview(j as PreviewResp)
        setPreviewOccasion((j as PreviewResp).occasion.slug)
        setPreviewPromoCode((j as PreviewResp).promo.code || '')
        setPreviewPromoUrl((j as PreviewResp).promo.url || '')
        setPreviewDealEnd((j as PreviewResp).product.dealEndsAt || '')
        setPreviewScheduleAt(scheduleAt) // carry the picked time onto the card
        return
      }

      // Full auto path — publish (or schedule) completed.
      if (scheduleAt) {
        publishedToast(`Deal post scheduled for ${formatSchedule(scheduleAt)}.`, j, {
          description: [heroNote(j), 'WordPress publishes it live automatically at that time.'].filter(Boolean).join(' '),
        })
      } else {
        publishedToast('Deal post published!', j, {
          description: [destinationNote(j), heroNote(j)].filter(Boolean).join(' ') || undefined,
          action: j.url ? { label: 'View', onClick: () => window.open(j.url, '_blank') } : undefined,
        })
      }
      if (j.migrationNeeded) setMigrationNeeded(j.migrationNeeded)
      // Reset + refresh.
      setInput('')
      setPromoCode('')
      setPromoUrl('')
      setManualDealEnd('')
      setScheduleAt('')
      const list = await fetch('/api/deals').then(r => r.json()).catch(() => null)
      if (list?.deals) setDeals(list.deals)
      if (list?.migrationNeeded) setMigrationNeeded(list.migrationNeeded)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Network error')
    } finally {
      setGenerating(false)
    }
  }

  // ── Approve+Publish from preview ────────────────────────────────────────
  async function publishFromPreview() {
    if (!preview || generating) return
    setGenerating(true)
    try {
      const scheduledIso = localToIso(previewScheduleAt)
      const pubBody: Record<string, unknown> = {
        url: input.trim(),
        promoCode: previewPromoCode.trim() || undefined,
        promoUrl: previewPromoUrl.trim() || undefined,
        occasion: previewOccasion,
        manualDealEnd: previewDealEnd || undefined,
        ...(scheduledIso ? { scheduledAt: scheduledIso } : {}),
        // preview omitted → server runs the full publish (or schedule) path.
      }
      const res = await fetch('/api/deals', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pubBody),
      })
      let j = await res.json()
      if (j.duplicate) {
        const ok = window.confirm(`You've already posted this product${j.existingTitle ? ` ("${String(j.existingTitle).slice(0, 60)}")` : ''}. Publish another article about it anyway?`)
        if (!ok) return
        const r2 = await fetch('/api/deals', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...pubBody, confirmDuplicate: true }),
        })
        j = await r2.json()
        if (!r2.ok) { toast.error(j.error || 'Publish failed'); return }
      } else if (!res.ok) {
        toast.error(j.error || 'Publish failed')
        return
      }
      if (previewScheduleAt) {
        publishedToast(`Deal post scheduled for ${formatSchedule(previewScheduleAt)}.`, j, {
          description: [heroNote(j), 'WordPress publishes it live automatically at that time.'].filter(Boolean).join(' '),
        })
      } else {
        publishedToast('Deal post published!', j, {
          description: heroNote(j),
          action: j.url ? { label: 'View', onClick: () => window.open(j.url, '_blank') } : undefined,
        })
      }
      // Reset preview + form, refresh list.
      setPreview(null)
      setInput('')
      setPromoCode('')
      setPromoUrl('')
      setManualDealEnd('')
      setScheduleAt('')
      setPreviewScheduleAt('')
      const list = await fetch('/api/deals').then(r => r.json()).catch(() => null)
      if (list?.deals) setDeals(list.deals)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Network error')
    } finally {
      setGenerating(false)
    }
  }

  // ── Refresh price on a deal ─────────────────────────────────────────────
  // Lighter cousin of Regenerate. Re-scrapes the product for current
  // pricing, runs a single Sonnet patch pass that updates ONLY the
  // price-bearing sentences (Deal at a glance section, hook savings
  // numbers, closing CTA, banner + end-of-article CTA atts), and UPDATES
  // the existing WP post in place — same URL, same SEO, same images,
  // same Why-this-deal / Before-you-buy paragraphs. ~15s vs ~45s for a
  // full regenerate.
  async function handleRefreshPrice(deal: DealRow) {
    const ok = await confirm({
      title: 'Refresh price on this deal?',
      description: `MVP will re-read the latest pricing from Amazon's Creators API and Keepa and update the deal box and savings line on "${deal.title}". The article body, images, and URL stay the same. Takes about 15 seconds.`,
      confirmLabel: 'Refresh price',
    })
    if (!ok) return

    setRefreshingId(deal.id)
    try {
      const res = await fetch('/api/deals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshPriceId: deal.id }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || 'Refresh failed')
        return
      }
      const priceNote = j.newPrice ? ` New price: ${j.newPrice}.` : ''
      toast.success(`Price refreshed.${priceNote}`, {
        action: deal.url ? { label: 'View', onClick: () => window.open(deal.url!, '_blank') } : undefined,
      })
      // Refresh the list — same row id, but the priceWas/priceSale/end-date
      // pills under the row update to reflect the new data.
      const list = await fetch('/api/deals').then(r => r.json()).catch(() => null)
      if (list?.deals) setDeals(list.deals)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Network error')
    } finally {
      setRefreshingId(null)
    }
  }

  /**
   * What to say about the post's hero image.
   *
   * A reused hero and a freshly rendered one are indistinguishable on the
   * published post, so the toast is the only place the difference can be
   * stated. Silence here would make "MVP designed you a hero" and "MVP used
   * the thumbnail you made in August" look the same.
   */
  /**
   * Where the published post sends its clicks.
   *
   * Only says something when it is NOT the default. A post that asked for the
   * showcase and fell back to Amazon carries the reason from the server, and a
   * showcase post says so plainly, because the article itself looks identical
   * either way until you click a link in it.
   */
  /** The "published" toast, or a warning one when the post's link is not what
   *  the creator's link style makes (the route's linkNote: a failed Passport,
   *  Bitly or Geniuslink link went out as a plain one). A post with a plain
   *  link must never read as a clean success. */
  function publishedToast(
    title: string,
    j: { linkNote?: string | null },
    opts: { description?: string; action?: { label: string; onClick: () => void } },
  ) {
    const note = typeof j.linkNote === 'string' && j.linkNote ? j.linkNote : null
    if (note) toast.warning(`${title} Its link is not your link style.`, { ...opts, description: [note, opts.description].filter(Boolean).join(' '), duration: 15000 })
    else toast.success(title, opts)
  }

  function destinationNote(j: { destinationKind?: string; destinationNote?: string | null }): string | undefined {
    if (typeof j.destinationNote === 'string' && j.destinationNote) return j.destinationNote
    if (j.destinationKind === 'showcase') return 'Links point at your TikTok showcase, and Amazon prices were left out of the copy.'
    return undefined
  }

  function heroNote(j: { heroImage?: { reused?: boolean; source?: string; surface?: string | null; approvedAt?: string } }): string | undefined {
    const h = j.heroImage
    if (!h?.reused) return undefined
    const noun = h.source === 'upload' ? 'the image you uploaded' : 'your saved thumbnail'
    const where = h.surface ? ` from ${h.surface}` : ''
    const when = h.approvedAt && Number.isFinite(new Date(h.approvedAt).getTime())
      ? new Date(h.approvedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      : null
    return `Hero is ${noun}${where}${when ? `, saved ${when}` : ''}. No DEAL badge was added over your design.`
  }

  // ── Regenerate a deal ───────────────────────────────────────────────────
  // Re-runs the full generation pipeline (writer + images + WP publish)
  // using the same ASIN, promo code, promo URL, occasion, and end-date the
  // deal was originally created with. The server deletes the old WP post +
  // DB row after the new one safely publishes, so the row position in the
  // list naturally shifts to the top with a fresh created_at.
  async function handleRegenerate(deal: DealRow) {
    const ok = await confirm({
      title: 'Regenerate this deal post?',
      description: `MVP will re-write "${deal.title}" with the latest voice + layout. The current WordPress post will be replaced (same ASIN, same promo code if any). This takes 30-60 seconds.`,
      confirmLabel: 'Regenerate',
    })
    if (!ok) return

    setRegeneratingId(deal.id)
    try {
      const res = await fetch('/api/deals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ regenerateId: deal.id }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || 'Regenerate failed')
        return
      }
      publishedToast('Deal post regenerated.', j, {
        description: heroNote(j),
        action: j.url ? { label: 'View', onClick: () => window.open(j.url, '_blank') } : undefined,
      })
      // Refresh the list — the old row is gone, the new one appears at the
      // top of the array (newest first by created_at).
      const list = await fetch('/api/deals').then(r => r.json()).catch(() => null)
      if (list?.deals) setDeals(list.deals)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Network error')
    } finally {
      setRegeneratingId(null)
    }
  }

  // ── Delete a deal ───────────────────────────────────────────────────────
  async function handleDelete(deal: DealRow) {
    const ok = await confirm({
      title: 'Delete this deal post?',
      description: `"${deal.title}" will be removed from WordPress and from your MVP library. This cannot be undone.`,
      confirmLabel: 'Delete',
      destructive: true,
    })
    if (!ok) return

    setDeletingId(deal.id)
    // Optimistic remove.
    const prev = deals
    setDeals(prev.filter(d => d.id !== deal.id))
    try {
      const res = await fetch('/api/deals', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: deal.id }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || 'Delete failed')
        setDeals(prev) // rollback
      } else {
        toast.success('Deal deleted')
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Network error')
      setDeals(prev)
    } finally {
      setDeletingId(null)
    }
  }

  // Globally paused between Amazon sale events (DEALS_HUB_PAUSED in
  // lib/deal-occasion.ts). Show users WHY it's off instead of the generator;
  // admins keep full access so they can pre-stage a post ahead of a sale.
  if (DEALS_HUB_PAUSED && tier !== 'admin') {
    return (
      <div className="max-w-2xl mx-auto px-6 py-16">
        <div
          className="rounded-2xl border p-8 text-center"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
        >
          <span
            className="inline-flex w-14 h-14 rounded-2xl items-center justify-center mb-4"
            style={{ background: 'linear-gradient(135deg, #7C3AED 0%, #DB2777 100%)' }}
          >
            <BadgePercent size={26} className="text-white" />
          </span>
          <h1 className="text-[22px] font-semibold mb-2" style={{ color: 'var(--text)' }}>
            Deals Hub is resting until the next sale
          </h1>
          <p className="text-[14px] leading-relaxed mb-3" style={{ color: 'var(--text-soft)' }}>
            There&rsquo;s no Amazon deal event running right now: no Prime Day, Big Deal Days,
            Black Friday, Cyber Monday, or seasonal sale. Deals Hub writes time-sensitive
            &ldquo;limited-time deal&rdquo; posts, and publishing those when there isn&rsquo;t a real
            sale on just dates your content and can read as misleading to shoppers, so we&rsquo;ve
            paused it.
          </p>
          <p className="text-[14px] leading-relaxed mb-6" style={{ color: 'var(--text-soft)' }}>
            <strong style={{ color: 'var(--text)' }}>It switches back on automatically the moment the next sale starts</strong>: you&rsquo;ll see it light up right here with the event badge ready to go.
          </p>
          <div className="rounded-xl border border-dashed p-4 text-left" style={{ borderColor: 'var(--border)' }}>
            <p className="text-[13px] font-semibold mb-1" style={{ color: 'var(--text)' }}>In the meantime</p>
            <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-soft)' }}>
              Keep publishing evergreen{' '}
              <Link href="/content" className="underline" style={{ color: 'var(--accent)' }}>reviews</Link>{' '}
              and{' '}
              <Link href="/comparison" className="underline" style={{ color: 'var(--accent)' }}>comparisons</Link>.
              Those rank year-round, so they&rsquo;ll already be live and earning when the next sale hits.
            </p>
          </div>
        </div>
      </div>
    )
  }

  // Tier gate — Trial + Creator see the upsell card instead of the form.
  // Render BEFORE everything else so the locked card replaces the page,
  // not appears alongside the deal form.
  if (tier !== null && tier !== 'studio' && tier !== 'pro' && tier !== 'admin') {
    return (
      <FeatureLockedCard
        icon={<BadgePercent size={28} strokeWidth={1.8} />}
        feature="Deals Hub"
        description="Paste an Amazon link (or any Geniuslink/amzn.to short link), optionally add a promo code, and MVP writes a timely deal post with a baked deal-badge thumbnail, end-date countdown, and your promo code wired into every CTA. Schedule it to go live the day the deal opens, so a Prime Day or Black Friday post publishes itself right on time."
        bullets={[
          'Single-link form: paste, customize, publish',
          'Schedule publish: prep a deal now, WordPress takes it live on the start date',
          'Countdown banner + buy button wired into the deal end-date',
          'Promo-code support (writes the code into every CTA on the post)',
          'Occasion auto-detection (Prime Day, Black Friday, Lightning Deal, Lowest Price YTD, etc.)',
          'Refresh price action keeps live posts in sync with Amazon',
        ]}
        requiredTier="studio"
        currentTier={tier}
      />
    )
  }

  return (
    <>
      <ConfirmHost />
      <div className="flex flex-col gap-6">
        <ByLook
          teal={(
            <PageHero title="Deals Hub" subtitle="Drop any Amazon link, Geniuslink, amzn.to short link or bare ASIN. MVP writes a timely deal post with a thumbnail, the end date countdown, and your promo code or special link in every button." guide={<DealsHubGuide />} />
          )}
          classic={(
            <>
            {/* ── Header ─────────────────────────────────────────────────── */}
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div>
                <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2" style={{ color: 'var(--text)' }}>
                  <BadgePercent className="w-7 h-7" style={{ color: 'var(--accent)' }} />
                  Deals Hub
                  <DealsHubGuide />
                </h1>
                <p className="text-sm mt-1" style={{ color: 'var(--text-2)' }}>
                  Drop any Amazon URL, Geniuslink, amzn.to short link, or a bare ASIN. The agent writes a timely deal post with a baked thumbnail, end-date countdown, and your promo code or special link wired into every CTA.
                </p>
              </div>
            </div>
            </>
          )}
        />

        {/* ── Import your Deals Hub file ─────────────────────────────── */}
        {/* The June importer sent every row to the server and was removed.
            This one reads the file in the browser and sends only the deals
            picked (components/deals/DealsHubImport). Labs while it is tested.
            AT THE TOP, with an anchor the Labs menu links to (Seb, 2026-10-19:
            "can't see anywhere ... where to upload this CSV file"): it sat
            below the form, between it and Recent deals, and was missed. */}
        {canUsePreview('deals_import', tier) && (
          <div id="deals-import" className="scroll-mt-20">
          <DealsHubImport pinterestEnabled={tier ? tierAllowsSocial(tier, 'pinterest') : false} instagramEnabled={tier ? tierAllowsSocial(tier, 'instagram') : false} onPosted={async () => {
            const list = await fetch('/api/deals').then((r) => r.json()).catch(() => null) as { deals?: DealRow[] } | null
            if (list?.deals) setDeals(list.deals)
          }} />
          </div>
        )}

        {/* Amazon's embargo, said before anyone presses Generate.
            Amazon prints this on the Deals Hub itself, and the Deals Hub lists
            deals weeks ahead: in September its queue is full of October ones.
            A creator who does not know the rule will publish an unannounced
            price, so the rule belongs on this page, not in a support doc. MVP
            enforces it as well (lib/deal-embargo.ts converts an early publish
            into a scheduled one), but a guard the user cannot see is a guard
            they will fight. */}
        <div className="rounded-2xl border p-4 flex items-start gap-3" style={{ borderColor: 'rgba(245,158,11,0.4)', background: 'rgba(245,158,11,0.08)' }}>
          <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 bg-[#f59e0b]/20">
            <span className="text-base">⏳</span>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold mb-0.5" style={{ color: 'var(--text)' }}>
              Upcoming deals are confidential until they go live
            </p>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-2)' }}>
              Amazon allows a deal to be published only once it is live on amazon.com, and an event&rsquo;s dates only once Amazon has announced them.
              For an event whose dates are not announced yet, MVP writes the post now and <b>schedules</b> it for the moment they can be named.
              For a deal that starts later, set <b>Schedule publish</b> to its start time, so it does not go out before the deal is live.
            </p>
          </div>
        </div>

        {/* Amazon-only + Deals Hub link callout. Two things every Deals user
            needs to know before they start dropping URLs:
            (1) this feature pulls product data from Amazon, so non-Amazon
                links won't work — surfacing this here saves the "why didn't
                my Walmart link work" support pings;
            (2) most users don't realize Amazon Associates has its own
                public Deals Hub where they can browse every live deal they
                qualify to promote. Direct link saves them a Google search. */}
        <div className="rounded-2xl border p-4 flex items-start gap-3" style={{ borderColor: 'var(--border-2)', background: 'var(--surface-2)' }}>
          <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 bg-[#ff9500]/15">
            <span className="text-base">🛒</span>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold mb-0.5" style={{ color: 'var(--text)' }}>
              Amazon-only feature
            </p>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-2)' }}>
              Deals Hub pulls product data from Amazon. Non-Amazon links (Walmart, Shopify stores, etc.) won&apos;t work here. Find live deals you qualify for at{' '}
              <a
                href="https://affiliate-program.amazon.com/deals-hub"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium hover:underline inline-flex items-center gap-0.5"
                style={{ color: 'var(--accent)' }}
              >
                Amazon Associates → Deals Hub <ExternalLink size={11} />
              </a>
              . Browse every deal, copy any ASIN or product URL, then paste below.
            </p>
          </div>
        </div>

        {/* Migration nag — server returned migrationNeeded=093_blog_posts_deal_meta.
            Without that column, INSERT errors and the WP post lives but the
            DB row never lands, so Recent deals stays empty even after a
            successful publish. We render the exact SQL the user needs to
            paste into Supabase (per the surface-migration-SQL house rule). */}
        {migrationNeeded && (
          <div className="rounded-2xl border p-4 bg-[#ff9500]/10 border-[#ff9500]/40">
            <p className="text-sm font-semibold mb-1" style={{ color: 'var(--text)' }}>
              ⚠️ Database migration needed: <code className="text-xs">{migrationNeeded}</code>
            </p>
            <p className="text-xs mb-3" style={{ color: 'var(--text-2)' }}>
              Run this SQL in your Supabase project (SQL editor) so deal posts can save their pricing metadata. Without it, posts publish to WordPress but don&apos;t show up in Recent deals.
            </p>
            <pre className="text-[11px] p-3 rounded-lg overflow-x-auto bg-[#1d1d1f] text-[#f5f5f7] font-mono">{`alter table public.blog_posts
  add column if not exists deal_meta jsonb;

create index if not exists blog_posts_deal_meta_gin
  on public.blog_posts using gin (deal_meta)
  where deal_meta is not null;`}</pre>
            <p className="text-[11px] mt-2" style={{ color: 'var(--text-2)' }}>
              Safe to run multiple times (uses <code>if not exists</code>). The banner disappears once the column lands.
            </p>
          </div>
        )}

        {/* ── Mode toggle ────────────────────────────────────────────── */}
        <div data-tour="dh-mode" className="flex items-center gap-2 self-start">
          <button
            type="button"
            onClick={() => pickMode('auto')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              mode === 'auto'
                ? 'bg-[#7C3AED] text-white'
                : 'bg-gray-100 dark:bg-white/5 text-[#3a3a3c] dark:text-[#ebebf0] hover:bg-gray-200 dark:hover:bg-white/10'
            }`}
          >
            <Zap size={13} /> Full auto
          </button>
          <button
            type="button"
            onClick={() => pickMode('review')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              mode === 'review'
                ? 'bg-[#7C3AED] text-white'
                : 'bg-gray-100 dark:bg-white/5 text-[#3a3a3c] dark:text-[#ebebf0] hover:bg-gray-200 dark:hover:bg-white/10'
            }`}
          >
            <Eye size={13} /> Let me see
          </button>
          <span className="text-[11px] text-[#86868b] dark:text-[#8e8e93]">
            {socialsOnly
              ? 'No blog post is written, and none of your monthly generations are used.'
              : mode === 'auto' ? 'One-shot publish.' : 'Preview the scraped product before publishing.'}
          </span>
        </div>

        {/* Socials only. Deliberately a separate row from the Full auto / Let me
            see pair: those two choose how the BLOG post gets made, and this one
            decides whether there is a blog post at all. Putting it in the same
            group would read as a third way to publish an article. */}
        <div data-tour="dh-socials-only" className="flex items-center gap-2 mb-4">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={socialsOnly}
              onChange={(e) => setSocialsOnly(e.target.checked)}
              className="w-4 h-4 accent-[#7C3AED] cursor-pointer"
            />
            <span className="text-xs font-semibold text-[#3a3a3c] dark:text-[#ebebf0]">
              Socials only, skip the blog post
            </span>
          </label>
          <span className="text-[11px] text-[#86868b] dark:text-[#8e8e93]">
            Post or schedule the deal straight to your social accounts.
          </span>
        </div>

        {/* Hidden on socials-only: that post is composed in the quick-post
            modal, which carries its own copy of this control. Showing both
            would leave two switches for one decision. */}
        {!socialsOnly && (
          <div className="mb-4 max-w-xl">
            <ShowcaseToggle state={showcase} setOn={showcase.setOn} setOverride={showcase.setOverride} />
          </div>
        )}

        {/* ── Preview card (review mode, after server returned data) ── */}
        {preview && (
          <div className="card p-6 border" style={{ borderColor: 'rgb(var(--brand-rgb) / .3)' }}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--text)' }}>
                <CheckCircle2 size={16} className="text-[#34c759]" />
                Preview · ready to publish
              </h2>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="text-xs text-[#86868b] hover:text-[#1d1d1f] dark:hover:text-[#f5f5f7] flex items-center gap-1"
                title="Cancel and pick a different product"
              >
                <X size={13} /> Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[160px_1fr] gap-4 mb-4">
              {preview.product.imageUrl ? (
                <img
                  src={preview.product.imageUrl}
                  alt={preview.product.title}
                  className="w-full h-auto rounded-lg border border-gray-200 dark:border-white/10"
                />
              ) : (
                <div className="w-full aspect-square rounded-lg border border-dashed border-gray-300 dark:border-white/15 flex items-center justify-center text-xs text-[#86868b]">
                  No image
                </div>
              )}
              <div>
                <p className="text-sm font-semibold mb-2" style={{ color: 'var(--text)' }}>{preview.product.title || '(no title scraped)'}</p>
                <div className="flex flex-wrap items-baseline gap-3 mb-2">
                  {preview.product.priceWas && (
                    <span className="text-sm line-through text-[#86868b]">{preview.product.priceWas}</span>
                  )}
                  {(preview.product.priceSale || preview.product.price) && (
                    <span className="text-lg font-bold text-[#34c759]">{preview.product.priceSale || preview.product.price}</span>
                  )}
                  {preview.deal.savingsLine && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold text-white bg-[#FF3B30]">
                      {preview.deal.savingsLine}
                    </span>
                  )}
                  {preview.deal.mode === 'low_price_alert' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#FF9500]/15 text-[#FF9500] border border-[#FF9500]/30">
                      No discount detected, posting as low-price alert
                    </span>
                  )}
                </div>
                {preview.product.dealBadge && (
                  <p className="text-xs text-[#86868b] mb-2">Amazon badge: <strong>{preview.product.dealBadge}</strong></p>
                )}
                {preview.product.rating && (
                  <p className="text-xs text-[#86868b]">Rating: {preview.product.rating}/5</p>
                )}
              </div>
            </div>

            {/* Editable knobs */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide mb-1 text-[#86868b]">Occasion</label>
                <select
                  value={previewOccasion}
                  onChange={(e) => setPreviewOccasion(e.target.value)}
                  className="w-full text-sm rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-[#1c1c1e] px-3 py-2"
                >
                  <option value="auto">Auto-detect from today&apos;s date</option>
                  {occasions.map(o => (
                    <option key={o.slug} value={o.slug}>{o.label} ({o.badgeLabel})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide mb-1 text-[#86868b]">Deal end date (optional)</label>
                <input
                  type="date"
                  value={previewDealEnd.slice(0, 10)}
                  onChange={(e) => setPreviewDealEnd(e.target.value)}
                  className="w-full text-sm rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-[#1c1c1e] px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide mb-1 text-[#86868b]">Promo code (optional)</label>
                <input
                  type="text"
                  placeholder="SAVE20"
                  value={previewPromoCode}
                  onChange={(e) => setPreviewPromoCode(e.target.value)}
                  className="w-full text-sm rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-[#1c1c1e] px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide mb-1 text-[#86868b]">Special promo URL (optional)</label>
                <input
                  type="url"
                  placeholder="https://amzn.to/special-deal"
                  value={previewPromoUrl}
                  onChange={(e) => setPreviewPromoUrl(e.target.value)}
                  className="w-full text-sm rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-[#1c1c1e] px-3 py-2"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-[11px] font-semibold uppercase tracking-wide mb-1 text-[#86868b]">
                  <Clock size={11} className="inline mr-1" /> Schedule publish (optional)
                </label>
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    type="datetime-local"
                    min={minSchedule || undefined}
                    value={previewScheduleAt}
                    onChange={(e) => setPreviewScheduleAt(e.target.value)}
                    className="text-sm rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-[#1c1c1e] px-3 py-2"
                  />
                  {previewScheduleAt && (
                    <button
                      type="button"
                      onClick={() => setPreviewScheduleAt('')}
                      className="text-[11px] text-[#86868b] hover:text-[#ff3b30]"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <p className="text-[11px] mt-1" style={{ color: 'var(--text-2)' }}>
                  Empty = publish now. Set a time and WordPress auto-publishes the post live at that moment.
                </p>
              </div>
            </div>

            <Button onClick={publishFromPreview} disabled={generating} className="w-full sm:w-auto">
              {generating
                ? <><Loader2 size={14} className="animate-spin" /> {previewScheduleAt ? 'Scheduling...' : 'Publishing...'}</>
                : <><Sparkles size={14} /> {previewScheduleAt ? 'Write & schedule the deal post' : 'Write the deal post & publish'}</>}
            </Button>
          </div>
        )}

        {/* ── Input form (hide when previewing) ───────────────────────── */}
        {!preview && (
          <form data-tour="dh-form" onSubmit={handleSubmit} className="card p-6 flex flex-col gap-4">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide mb-1.5 text-[#86868b]" htmlFor="deal-product">
                Product link or Amazon ASIN
              </label>
              <div className="relative">
                <LinkIcon size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#86868b] pointer-events-none" />
                <input
                  id="deal-product"
                  type="text"
                  required
                  placeholder="https://www.amazon.com/dp/...   ·   https://geni.us/...   ·   https://amzn.to/...   ·   B0XXXXXXXX"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  disabled={generating}
                  className="w-full text-sm rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-[#1c1c1e] pl-9 pr-3 py-2.5"
                />
              </div>
              <p className="text-[11px] mt-1.5" style={{ color: 'var(--text-2)' }}>
                Paste any link, Amazon URL, Geniuslink, amzn.to / a.co short link, or a bare ASIN. The agent unwraps the link, reads the underlying Amazon listing for the current price, the strike-through &quot;was&quot; price, any deal badge (Lightning Deal, Prime Day, etc.), and the expiration date if Amazon shows one.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide mb-1.5 text-[#86868b]" htmlFor="deal-promo-code">
                  <Tag size={11} className="inline mr-1" /> Promo code (optional)
                </label>
                <input
                  id="deal-promo-code"
                  type="text"
                  placeholder="SAVE20"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value)}
                  disabled={generating}
                  className="w-full text-sm rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-[#1c1c1e] px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide mb-1.5 text-[#86868b]" htmlFor="deal-promo-url">
                  <LinkIcon size={11} className="inline mr-1" /> Special promo URL (optional)
                </label>
                <input
                  id="deal-promo-url"
                  type="url"
                  placeholder="https://amzn.to/special-deal"
                  value={promoUrl}
                  onChange={(e) => setPromoUrl(e.target.value)}
                  disabled={generating}
                  className="w-full text-sm rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-[#1c1c1e] px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide mb-1.5 text-[#86868b]" htmlFor="deal-occasion">
                  <Sparkles size={11} className="inline mr-1" /> Occasion
                </label>
                <select
                  id="deal-occasion"
                  value={occasion}
                  onChange={(e) => setOccasion(e.target.value)}
                  disabled={generating}
                  className="w-full text-sm rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-[#1c1c1e] px-3 py-2"
                >
                  <option value="auto">Auto-detect from today&apos;s date</option>
                  {occasions.map(o => (
                    <option key={o.slug} value={o.slug}>{o.label} ({o.badgeLabel})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide mb-1.5 text-[#86868b]" htmlFor="deal-end-date">
                  <Calendar size={11} className="inline mr-1" /> Deal end date (optional)
                </label>
                <input
                  id="deal-end-date"
                  type="date"
                  value={manualDealEnd}
                  onChange={(e) => setManualDealEnd(e.target.value)}
                  disabled={generating}
                  className="w-full text-sm rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-[#1c1c1e] px-3 py-2"
                />
              </div>
            </div>

            {/* Schedule publish (optional) — the "deal only starts on a date"
                flow. Writes the post now, holds it as a WP 'future' post, and
                WordPress flips it live at exactly the picked time. */}
            <div data-tour="dh-schedule" className="rounded-lg border p-3" style={{ borderColor: 'var(--border-2)', background: 'var(--surface-2)' }}>
              <label className="block text-[11px] font-semibold uppercase tracking-wide mb-1.5 text-[#86868b]" htmlFor="deal-schedule">
                <Clock size={11} className="inline mr-1" /> Schedule publish (optional)
              </label>
              <div className="flex items-center gap-2 flex-wrap">
                <input
                  id="deal-schedule"
                  type="datetime-local"
                  min={minSchedule || undefined}
                  value={scheduleAt}
                  onChange={(e) => setScheduleAt(e.target.value)}
                  disabled={generating}
                  className="text-sm rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-[#1c1c1e] px-3 py-2"
                />
                {scheduleAt && (
                  <button
                    type="button"
                    onClick={() => setScheduleAt('')}
                    className="text-[11px] text-[#86868b] hover:text-[#ff3b30]"
                  >
                    Clear
                  </button>
                )}
              </div>
              <p className="text-[11px] mt-1.5" style={{ color: 'var(--text-2)' }}>
                Leave empty to publish right away. Pick a date + time and MVP writes the post now but holds it back. WordPress publishes it live automatically at that moment. Ideal for prepping a Prime Day or Black Friday deal in advance.
              </p>
            </div>

            <div className="flex items-center justify-between flex-wrap gap-3">
              <p className="text-[11px]" style={{ color: 'var(--text-2)' }}>
                Promo code lands in the deal-box CTA copy. Promo URL replaces every buy-button href. Both can coexist.
              </p>
              <Button type="submit" disabled={generating || !input.trim() || (!socialsOnly && showcase.blocked)}>
                {generating ? (
                  <><Loader2 size={14} className="animate-spin" /> {mode === 'auto' ? (scheduleAt ? 'Scheduling...' : 'Publishing...') : 'Reading the listing...'}</>
                ) : (
                  <><Sparkles size={14} /> {mode === 'auto' ? (scheduleAt ? 'Generate & schedule' : 'Generate & publish') : 'Preview the deal'} <ArrowRight size={13} /></>
                )}
              </Button>
            </div>
          </form>
        )}

        {/* ── Recent deals list ──────────────────────────────────────── */}
        <div data-tour="dh-recent" className="card p-6">
          <div className="flex items-baseline justify-between gap-3 mb-3">
            <h2 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Recent deals</h2>
          </div>

          {/* Icon legend — what each action button on a deal row does.
              MVP rule: never assume the user can guess what an icon
              means. Tooltips need hover; this is always visible. Shown
              once at the top of the list rather than labeling each
              icon on every row (keeps rows compact). */}
          {!loading && deals.length > 0 && (
            <div className="rounded-lg border p-3 mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px]" style={{ borderColor: 'var(--border-2)', background: 'var(--surface-2)', color: 'var(--text-2)' }}>
              <span className="font-semibold" style={{ color: 'var(--text)' }}>What the buttons do:</span>
              <span className="inline-flex items-center gap-1">
                <ExternalLink size={11} className="text-[#7C3AED]" />
                <strong style={{ color: 'var(--text)' }}>View</strong>: open the live post on your blog
              </span>
              <span className="inline-flex items-center gap-1">
                <DollarSign size={11} className="text-[#34c759]" />
                <strong style={{ color: 'var(--text)' }}>$</strong>: re-fetch Amazon&apos;s current price (article + images stay the same; only the numbers update)
              </span>
              <span className="inline-flex items-center gap-1">
                <RotateCcw size={11} className="text-[#7C3AED]" />
                <strong style={{ color: 'var(--text)' }}>↻</strong>: regenerate the whole post from scratch with your latest voice + layout
              </span>
              <span className="inline-flex items-center gap-1">
                <Trash2 size={11} className="text-[#ff3b30]" />
                <strong style={{ color: 'var(--text)' }}>🗑</strong>: delete this deal post (removes from your blog too)
              </span>
            </div>
          )}

          {loading ? (
            <p className="text-xs flex items-center gap-2" style={{ color: 'var(--text-2)' }}>
              <Loader2 size={12} className="animate-spin" /> Loading...
            </p>
          ) : deals.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--text-2)' }}>
              No deal posts yet. Paste a product link above to ship your first one.
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-gray-100 dark:divide-white/10">
              {deals.map(d => {
                const isDeleting = deletingId === d.id
                const isRegenerating = regeneratingId === d.id
                const isRefreshing = refreshingId === d.id
                // Any row-level operation in flight disables the others on
                // THIS row so the user can't double-fire. Doesn't block
                // operations on other rows.
                const rowBusy = isDeleting || isRegenerating || isRefreshing
                // Regenerate AND Refresh Price both need the saved ASIN.
                // Pre-meta legacy rows (rare; only matter for deals created
                // before the feature shipped) can't be replayed.
                const canRegenerate = !!d.asin
                const canRefresh = !!d.asin
                return (
                  <li key={d.id} className="py-3 flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate" style={{ color: 'var(--text)' }}>{d.title}</p>
                      <div className="text-[11px] flex items-center gap-3 mt-0.5" style={{ color: 'var(--text-2)' }}>
                        <span>{new Date(d.created_at).toLocaleDateString()}</span>
                        {/* Scheduled pill: WP will publish this row at
                            d.scheduledAt. Wins visual priority over the
                            "ends" pill because the user's mental model is
                            "this hasn't gone live yet". */}
                        {d.status === 'scheduled' && d.scheduledAt && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#F59E0B]/15 text-[#F59E0B] text-[10px] font-semibold">
                            <Clock size={10} /> Publishes {new Date(d.scheduledAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                          </span>
                        )}
                        {d.priceWas && d.priceSale && (
                          <span>
                            <span className="line-through">{d.priceWas}</span> → <span className="font-semibold text-[#34c759]">{d.priceSale}</span>
                          </span>
                        )}
                        {d.dealEndsAt && (
                          <span className="inline-flex items-center gap-1">
                            <Calendar size={10} /> Ends {String(d.dealEndsAt).slice(0, 10)}
                          </span>
                        )}
                        {d.occasion && d.occasion !== 'none' && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#7C3AED]/10 text-[#7C3AED] text-[10px] font-semibold">
                            {d.occasion.replace(/_/g, ' ')}
                          </span>
                        )}
                        {isRegenerating && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#ff9500]/15 text-[#ff9500] text-[10px] font-semibold">
                            <Loader2 size={10} className="animate-spin" /> Regenerating...
                          </span>
                        )}
                        {isRefreshing && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#34c759]/15 text-[#34c759] text-[10px] font-semibold">
                            <Loader2 size={10} className="animate-spin" /> Refreshing price...
                          </span>
                        )}
                      </div>
                    </div>
                    {d.url && (
                      <Link
                        href={d.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs inline-flex items-center gap-1 text-[#7C3AED] hover:underline"
                      >
                        View <ExternalLink size={11} />
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRefreshPrice(d)}
                      disabled={rowBusy || !canRefresh}
                      className="p-1.5 rounded-md text-[#34c759] hover:bg-[#34c759]/10 disabled:opacity-40"
                      title={canRefresh ? 'Refresh the price on this deal (keeps article + images, updates only the numbers)' : 'This deal predates the refresh feature'}
                      aria-label={`Refresh price on ${d.title}`}
                    >
                      {isRefreshing ? <Loader2 size={13} className="animate-spin" /> : <DollarSign size={13} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRegenerate(d)}
                      disabled={rowBusy || !canRegenerate}
                      className="p-1.5 rounded-md text-[#7C3AED] hover:bg-[#7C3AED]/10 disabled:opacity-40"
                      title={canRegenerate ? 'Regenerate this deal post with the latest voice + layout' : 'This deal predates the regenerate feature, delete and re-paste the link instead'}
                      aria-label={`Regenerate ${d.title}`}
                    >
                      {isRegenerating ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(d)}
                      disabled={rowBusy}
                      className="p-1.5 rounded-md text-[#ff3b30] hover:bg-[#ff3b30]/10 disabled:opacity-40"
                      title="Delete this deal post"
                      aria-label={`Delete ${d.title}`}
                    >
                      {isDeleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>

      {/* The same composer Deal Radar uses. It owns platform selection, the
          caption, the affiliate link, publishing AND scheduling, so the
          socials-only path adds no second copy of any of that. */}
      {socialDeal && (
        <QuickPostModal
          deal={socialDeal}
          onClose={() => setSocialDeal(null)}
          pinterestEnabled={tier ? tierAllowsSocial(tier, 'pinterest') : false}
          instagramEnabled={tier ? tierAllowsSocial(tier, 'instagram') : false}
        />
      )}
    </>
  )
}
