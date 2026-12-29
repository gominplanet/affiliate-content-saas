'use client'

/**
 * CC Campaigns — the Creator Connections intelligence browser.
 *
 * Every live campaign with the decision data on the card: commission + est
 * $/sale, how full it is (spots left), whether the brand actually pays out
 * (budget being spent), demand + rating, days left, and a one-click "Make blog
 * post". This is MVP's answer to Logie-style CC research, fused straight into
 * the content engine (browse → publish in one place).
 */

import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { toast } from 'sonner'
import PageHero from '@/components/layout/PageHero'
import {
  Loader2, ExternalLink, Search, ShieldCheck, ShieldAlert, ShieldQuestion,
  Users, Star, TrendingUp, Clock, FileText, CheckCircle2, Lock, Mail, Radar, Grid3x3, Handshake, ShoppingBag,
  Bookmark, BookmarkCheck, Check, Send, Info, X, Pencil, ChevronDown,
} from 'lucide-react'
import { acceptCampaignViaScout, recordAccept } from '@/lib/accept-campaign'
import { campaignRunway } from '@/lib/campaign-runway'
import { requestCcSmartScan, requestFindCampaign, requestAcceptCampaign, requestMyCcCampaigns, requestBrandChats, requestCcSendDebug, getScoutCcRecipe, requestCcNewCampaigns, getScoutStatus } from '@/lib/extension-frame'
import { createBrowserClient } from '@/lib/supabase/client'
import { effectiveTier, VIEW_AS_EVENT } from '@/lib/view-as'
import { type Tier } from '@/lib/tier'
import { campaignRules } from '@/lib/cc-smart-rules'
import MessageBrandModal, { type MessageBrandCampaign } from '@/components/campaigns/MessageBrandModal'
import BulkMessageBrandModal, { type BulkCampaign } from '@/components/campaigns/BulkMessageBrandModal'
import FavoriteBrandsPanel from '@/components/campaigns/FavoriteBrandsPanel'
import CcCatalogHealth from '@/components/campaigns/CcCatalogHealth'
import OutreachProfileModal from '@/components/collaborations/OutreachProfileModal'
import SmartScanPanel from '@/components/campaigns/SmartScanPanel'
import { ccProofIds } from '@/lib/cc-access'
import { refreshLiveSpots, liveSpotTerms, liveCheckWords, newCampaignsWords, type LiveSpotsResult } from '@/lib/cc-live-spots'
import { scoutAtLeast, SCOUT_CC_NEW_MIN_VERSION } from '@/lib/scout-version'
import { brandsToRecheck, spotAgeWords, latestListWords } from '@/lib/cc-spot-freshness'
import { useLook } from '@/components/layout/shell-nav-context'
import { TealSteps } from '@/components/layout/teal-ui'

// Max campaigns selectable for one bulk-message run.
const BULK_MAX = 100

interface Trust { score: number; tier: 'reliable' | 'mixed' | 'risky' | 'unknown'; spendRatio: number | null; reasons: string[] }
interface Campaign {
  campaignId: string
  name: string | null
  brand: string | null
  repAsin: string | null
  asinCount: number
  image: string | null
  commissionPct: number | null
  perSale: number | null
  priceNow: number | null
  discountPct: number | null
  rating: number | null
  reviewCount: number | null
  monthlySold: number | null
  videoCount: number | null
  endsAt: string | null
  daysLeft: number | null
  spotsLeft: number | null
  totalSlots: number | null
  pctFilled: number | null
  isFull: boolean
  budgetRemaining: number | null
  trust: Trust
  score: number
  detailsUrl: string
  /** When the open spots were last confirmed, and whether live or by upload. */
  spotsCheckedAt?: string | null
  spotsLive?: boolean
  /** In the last upload of Amazon's list that finished syncing; null when MVP cannot say. */
  inLatest?: boolean | null
  latestAt?: string | null
}

const SORTS = [
  { key: 'score', label: 'Best opportunities' },
  { key: 'commission', label: 'Highest commission' },
  { key: 'perSale', label: 'Highest $ / sale' },
  { key: 'ending', label: 'Ending soon' },
  { key: 'demand', label: 'Most in demand' },
] as const

function TrustBadge({ t }: { t: Trust }) {
  const map = {
    reliable: { icon: <ShieldCheck size={13} />, label: 'Pays out', cls: 'text-[#1c7a35] bg-[#34c759]/15' },
    mixed: { icon: <ShieldQuestion size={13} />, label: 'Mixed', cls: 'text-[#8a6d00] bg-[#ffcc00]/15' },
    risky: { icon: <ShieldAlert size={13} />, label: 'Risky', cls: 'text-[#b3261e] bg-[#ff3b30]/12' },
    unknown: { icon: <ShieldQuestion size={13} />, label: 'Unknown', cls: 'text-[var(--text-3)] bg-[var(--surface-2)]' },
  }[t.tier]
  return (
    <span title={t.reasons.join(' · ')} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${map.cls}`}>
      {map.icon} {map.label}
    </span>
  )
}

interface CampaignStatus { accepted?: boolean; messaged?: boolean; messagedAt?: string | null; posted?: boolean; url?: string | null }

// Date the brand was messaged — short for the chip ("Sep 1"), full for the
// tooltip ("September 1, 2026"). A stamped date is fine to show (it's not a
// generated title). Returns '' for an unparseable value.
function fmtMessagedShort(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso); if (isNaN(d.getTime())) return ''
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}
function fmtMessagedFull(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso); if (isNaN(d.getTime())) return ''
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
}

function useMakePost(c: Campaign, presetUrl: string | null, onActed?: () => void, alreadyJoined = false) {
  const [gen, setGen] = useState(false)
  const [postUrl, setPostUrl] = useState<string | null>(presetUrl)
  const makePost = useCallback(async () => {
    if (!c.repAsin) { toast.error('No product ASIN on this campaign yet.'); return }
    setGen(true)
    // Join first, because this is the moment joining is actually for. A post
    // published for a campaign you have not joined earns the ordinary rate, and
    // the whole value of joining is that the boosted one applies to what you
    // publish inside the window. Pressing write is the intent; nothing was
    // accepted before it. Best-effort: a failed join still gets the post
    // written, at the standard rate, which is better than no post.
    if (!alreadyJoined && c.detailsUrl) {
      await acceptCampaignViaScout({
        detailsUrl: c.detailsUrl, asin: c.repAsin, campaignId: c.campaignId,
        brand: c.brand, commissionPct: c.commissionPct, productTitle: c.name,
        source: 'write-post',
      })
    }
    // Persistent toast for the whole run — the CC engine (scrape → research →
    // write → fact-check → hero image → publish) takes ~1-2 min. Keeping the
    // toast up (and the card in its generating state) tells the user it's
    // working rather than looking hung. The request itself runs at 600s server
    // side now, so it finishes instead of timing out.
    const toastId = `cc-gen-${c.repAsin}`
    toast.loading('Writing your post… (~1-2 min, keep this tab open)', { id: toastId, duration: Infinity })
    try {
      const res = await fetch('/api/campaigns/generate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ asin: c.repAsin, campaignName: c.name || undefined, endsAt: c.endsAt || undefined }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok || j?.error) {
        toast.error(j?.error || (res.status >= 502
          ? 'No answer in time. The post may still be publishing, so check your blog before trying again.'
          : `Failed (${res.status})`), { id: toastId, duration: 10_000 })
        return
      }
      setPostUrl(j.wordpressUrl || j.url || null)
      // linkNote: the post's link is not the creator's link style (a failed
      // Passport, Bitly or Geniuslink link went out plain). Said, not hidden.
      if (j.linkNote) toast.warning('Blog post published. Its link is not your link style.', { id: toastId, description: String(j.linkNote), duration: 15_000 })
      else toast.success('Blog post published.', { id: toastId, duration: 6_000 })
      onActed?.() // refresh per-ASIN status so "Hide posted" sees this immediately
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to generate', { id: toastId, duration: 8_000 })
    } finally { setGen(false) }
  }, [c.repAsin, c.name, c.endsAt, c.detailsUrl, c.campaignId, c.brand, c.commissionPct, alreadyJoined, onActed])
  return { gen, postUrl, makePost }
}

function CampaignCard({ c, status, onMessage, onActed, saved, onToggleSave, socialOnly = false, selected, onToggleSelect, hasReply }: { c: Campaign; status?: CampaignStatus; onMessage: (c: Campaign) => void; onActed?: () => void; saved?: boolean; onToggleSave?: () => void; socialOnly?: boolean; selected?: boolean; onToggleSelect?: () => void; hasReply?: boolean }) {
  const { gen, postUrl, makePost } = useMakePost(c, status?.url ?? null, onActed, !!status?.accepted)
  const endingSoon = c.daysLeft != null && c.daysLeft <= 1
  const latest = latestListWords({ inLatest: c.inLatest, latestAt: c.latestAt, spotsCheckedAt: c.spotsCheckedAt ?? null, spotsLive: !!c.spotsLive })
  // What the remaining window is good for, shown BEFORE the join rather than
  // after. "18 days left" reads as plenty until you know a sample takes a
  // fortnight to arrive and search takes three weeks to find a new post, at
  // which point 18 days means one thing only: a social push.
  const runway = campaignRunway(c.daysLeft ?? null, { ownsProduct: false })

  // In-app Accept: SCOUT opens the campaign's Amazon page (the user's logged-in
  // session) and clicks Accept — no tab-hopping. On success we record it via the
  // upserting mark-accepted route so the badge sticks even with no prior row.
  const [accepting, setAccepting] = useState(false)
  const [acceptedLocal, setAcceptedLocal] = useState(false)
  const isAccepted = !!status?.accepted || acceptedLocal
  const doAccept = useCallback(async () => {
    if (!c.repAsin) { toast.error('No product ASIN on this campaign yet.'); return }
    setAccepting(true)
    const tId = `cc-accept-${c.campaignId}`
    toast.loading('Accepting on Amazon via SCOUT…', { id: tId, duration: Infinity })
    try {
      const res = await requestAcceptCampaign(c.detailsUrl)
      if (!res.ok) {
        const msg = res.error === 'not-installed'
          ? 'SCOUT extension not detected. Install/enable it and open Amazon Creator Connections, then try again.'
          : res.error === 'timeout'
            ? 'SCOUT timed out. Make sure you’re logged into Amazon, then try again.'
            : res.reason || res.error || 'Couldn’t accept automatically. Use “Open on Amazon”.'
        toast.error(msg, { id: tId, duration: 8_000 })
        // Full on Amazon: reload, so the card the catalogue still showed as open goes.
        if (res.full) onActed?.()
        return
      }
      // Record it, awaited, so an accept MVP just performed cannot go missing
      // from the list built to show what was joined through MVP.
      await recordAccept({
        asin: c.repAsin, campaignId: c.campaignId, detailsUrl: c.detailsUrl,
        brand: c.brand, commissionPct: c.commissionPct, productTitle: c.name,
        source: 'campaign-card',
      })
      setAcceptedLocal(true)
      toast.success(res.already ? 'Already accepted. You’re in.' : 'Accepted. You can message the brand or make a post.', { id: tId, duration: 6_000 })
      onActed?.() // refresh per-ASIN status so "Hide joined" sees this immediately
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Accept failed', { id: tId, duration: 8_000 })
    } finally { setAccepting(false) }
  }, [c.repAsin, c.campaignId, c.detailsUrl, c.brand, c.commissionPct, c.name, onActed])
  const selectable = !c.isFull && !!c.repAsin
  return (
    <div className="card p-4 flex flex-col gap-3 relative" style={selected ? { outline: '2px solid #7C3AED', outlineOffset: -1 } : undefined}>
      {/* Bulk-select checkbox — only where the brand can actually be messaged. */}
      {onToggleSelect && selectable && (
        <button type="button" onClick={onToggleSelect} aria-label={selected ? 'Deselect' : 'Select for bulk message'} aria-pressed={selected}
          className="absolute top-2 left-2 z-10 w-6 h-6 rounded-md flex items-center justify-center border shadow-sm"
          style={{ background: selected ? 'rgb(var(--brand-rgb))' : 'rgba(255,255,255,0.92)', borderColor: selected ? 'rgb(var(--brand-rgb))' : 'var(--border)' }}
          title={selected ? 'Selected: click to remove' : 'Select for bulk message'}>
          {selected && <Check size={15} className="text-white" />}
        </button>
      )}
      <div className="flex gap-3">
        <div className="w-20 h-20 rounded-lg bg-[var(--surface-2)] border border-[var(--border-2)] flex items-center justify-center overflow-hidden flex-shrink-0">
          {c.image
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={c.image} alt="" className="w-full h-full object-contain p-1" />
            : <span className="text-[10px] text-[var(--text-3)]">No image</span>}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap mb-1">
            <TrustBadge t={c.trust} />
            {c.isFull && <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold text-[#b3261e] bg-[#ff3b30]/12">FULL</span>}
            {endingSoon && !c.isFull && <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold text-[#b3261e] bg-[#ff3b30]/12">Ends {c.daysLeft === 0 ? 'today' : 'tomorrow'}</span>}
            {status?.posted && <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold text-[#1c7a35] bg-[#34c759]/15 inline-flex items-center gap-0.5"><CheckCircle2 size={10} /> Posted</span>}
            {isAccepted && !status?.posted && <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold text-[#7C3AED] bg-[#7C3AED]/12">Accepted</span>}
            {/* Messaged badge shows ALONGSIDE Accepted (a brand can be both) and
                carries the date so you don't re-message someone you already reached. */}
            {status?.messaged && !status?.posted && (
              <span
                title={status?.messagedAt ? `You messaged this brand on ${fmtMessagedFull(status.messagedAt)}` : 'You already messaged this brand'}
                className="px-2 py-0.5 rounded-full text-[10px] font-semibold text-[#8a6d00] bg-[#ffcc00]/15">
                Messaged{status?.messagedAt ? ` ${fmtMessagedShort(status.messagedAt)}` : ''}
              </span>
            )}
            {hasReply && <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold text-[#1c7a35] bg-[#34c759]/15 inline-flex items-center gap-0.5"><Mail size={10} /> Replied</span>}
          </div>
          <p className="text-[11px] text-[var(--text-3)] truncate">{c.brand || 'Unknown brand'}</p>
          <p className="text-sm font-medium text-[var(--text)] leading-snug line-clamp-2">{c.name || c.repAsin}</p>
          {!c.isFull && runway.best !== 'unknown' && runway.best !== 'closed' && (
            <p title={runway.headline} className="text-[11px] font-semibold mt-1"
              style={{ color: runway.best === 'social-now' ? '#b3261e' : '#047857' }}>
              {runway.best === 'video-long' ? 'Video window, earns for weeks'
                : runway.best === 'video' ? (runway.blog.viable ? 'Room for a video or a post' : 'Video yes, blog post too slow')
                : 'Social today, or leave it'}
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg bg-[var(--surface-2)] px-2.5 py-1.5">
          <p className="text-[var(--text-3)] text-[10px]">Commission</p>
          <p className="font-semibold text-[var(--text)]">{c.commissionPct != null ? `${c.commissionPct}%` : '—'}</p>
        </div>
        <div className="rounded-lg bg-[var(--surface-2)] px-2.5 py-1.5">
          <p className="text-[var(--text-3)] text-[10px]">Est. $ / sale</p>
          <p className="font-semibold text-[#1c7a35]">{c.perSale != null ? `$${c.perSale.toFixed(2)}` : '—'}</p>
        </div>
      </div>

      {/* IN AMAZON'S LATEST LIST, looked up, not assumed (Seb, 2026-11-18). */}
      {latest && (
        <p className="text-[10px] font-semibold" style={{ color: latest.tone === 'ok' ? '#1c7a35' : '#d97706' }}>{latest.text}{latest.tone === 'ok' && c.totalSlots == null && c.spotsLeft == null ? '. Spot count not given.' : ''}</p>
      )}
      {!latest && c.totalSlots == null && c.spotsLeft == null && (
        <p className="text-[10px] text-[var(--text-3)]">Spot count not given.</p>
      )}
      {/* Spots */}
      {c.totalSlots != null && (
        <div>
          <div className="flex items-center justify-between text-[10px] text-[var(--text-3)] mb-1">
            <span>{c.spotsLeft != null ? `${c.spotsLeft.toLocaleString()} of ${c.totalSlots.toLocaleString()} spots left` : 'Spots'}</span>
            {c.pctFilled != null && <span>{c.pctFilled}% full</span>}
          </div>
          {/* A five-day-old count must not read as today's (Seb, 2026-10-10). */}
          {/* An upload age is left out when the latest list already says it:
              a row the upload left unchanged keeps its old import date. */}
          {(c.spotsLive || !latest) && spotAgeWords({ spotsCheckedAt: c.spotsCheckedAt ?? null, spotsLive: !!c.spotsLive }) && (
            <p className="text-[10px] mb-1" style={{ color: c.spotsLive ? '#1c7a35' : 'var(--text-3)' }}>
              {spotAgeWords({ spotsCheckedAt: c.spotsCheckedAt ?? null, spotsLive: !!c.spotsLive })}
            </p>
          )}
          <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${c.pctFilled ?? 0}%`, background: c.isFull ? '#ff3b30' : (c.pctFilled ?? 0) > 80 ? '#ff9500' : '#34c759' }} />
          </div>
        </div>
      )}

      <div className="flex items-center gap-3 text-[11px] text-[var(--text-3)] flex-wrap">
        {c.monthlySold != null && <span className="inline-flex items-center gap-1"><TrendingUp size={12} /> {c.monthlySold.toLocaleString()}+/mo</span>}
        {c.rating != null && <span className="inline-flex items-center gap-1"><Star size={12} /> {c.rating}{c.reviewCount ? ` (${c.reviewCount.toLocaleString()})` : ''}</span>}
        {c.videoCount != null && <span className="inline-flex items-center gap-1"><Users size={12} /> {c.videoCount} vids</span>}
        {c.daysLeft != null && c.daysLeft > 1 && <span className="inline-flex items-center gap-1"><Clock size={12} /> {c.daysLeft}d left</span>}
      </div>

      <div className="flex flex-col gap-2 mt-auto pt-1">
        {/* Accept — SCOUT clicks Accept on Amazon in the user's session, no
            tab-hopping. Once accepted, a subtle confirmation replaces it. */}
        {isAccepted ? (
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#7C3AED]">
            <Handshake size={13} /> Accepted on Amazon
          </div>
        ) : (
          <button onClick={doAccept} disabled={accepting || c.isFull} className="btn-secondary w-full flex items-center gap-1.5 text-xs justify-center disabled:opacity-50"
            title={c.isFull ? 'Campaign is full: no spot to accept' : 'Accept this campaign on Amazon via SCOUT: no tab-hopping'}>
            {accepting ? <Loader2 size={13} className="animate-spin" /> : <Handshake size={13} />} {accepting ? 'Accepting via SCOUT…' : 'Accept campaign'}
          </button>
        )}
        {/* Wraps, so the last icon never runs past the card's edge on a
            narrower card (Seb's screenshot, 2026-10-17). */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Amazon Influencer tier: no blog — the primary action is Save (→ Social
              Influencer). Accept + Message stay below (they're Creator Connections). */}
          {socialOnly ? (
            saved ? (
              <a href="/amazon/social" className="btn-primary flex items-center gap-1.5 text-xs flex-1 justify-center" style={{ background: '#d97706', borderColor: '#d97706' }}>
                <BookmarkCheck size={13} /> Make the post →
              </a>
            ) : (
              <button onClick={onToggleSave} disabled={!c.repAsin} className="btn-primary flex items-center gap-1.5 text-xs flex-1 justify-center disabled:opacity-50" style={{ background: '#d97706', borderColor: '#d97706' }}
                title="Save this product to make a social post in Social designs">
                <Bookmark size={13} /> Save for a post
              </button>
            )
          ) : postUrl ? (
            <a href={postUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary flex items-center gap-1.5 text-xs flex-1 justify-center">
              <CheckCircle2 size={13} className="text-[#34c759]" /> View post
            </a>
          ) : (
            <button onClick={() => makePost()} disabled={gen || c.isFull} className="btn-primary flex items-center gap-1.5 text-xs flex-1 justify-center disabled:opacity-50"
              title={c.isFull ? 'Campaign is full, no bounty to earn'
                : runway.blog.viable === false ? `Scrape, write and publish a blog post for this product (~1 min). ${runway.blog.note}`
                : 'Scrape, write and publish a blog post for this product (~1 min)'}>
              {gen ? <Loader2 size={13} className="animate-spin" /> : <FileText size={13} />} {gen ? 'Publishing…' : 'Make blog post'}
            </button>
          )}
          <button onClick={() => onMessage(c)} disabled={c.isFull} className="btn-secondary flex items-center gap-1.5 text-xs disabled:opacity-50" title="Draft + send a pitch to the brand via SCOUT">
            <Mail size={13} />
          </button>
          {!socialOnly && onToggleSave && (
            <button
              onClick={onToggleSave}
              title={saved ? 'Saved: click to remove' : 'Save to Saved Campaigns'}
              className="btn-secondary flex items-center gap-1.5 text-xs"
              style={saved ? { borderColor: '#f59e0b', background: 'rgba(245,158,11,0.10)', color: '#b26a00' } : undefined}
            >
              {saved ? <BookmarkCheck size={13} /> : <Bookmark size={13} />}
            </button>
          )}
          {/* View the actual product on Amazon (the /dp page) so the user can
              check it out before committing — distinct from the campaign link. */}
          {c.repAsin && (
            <a href={`https://www.amazon.com/dp/${c.repAsin}`} target="_blank" rel="noopener noreferrer" className="btn-secondary flex items-center gap-1.5 text-xs" title="View the product on Amazon">
              <ShoppingBag size={13} />
            </a>
          )}
          <a href={c.detailsUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary flex items-center gap-1.5 text-xs" title="Open the campaign on Amazon Creator Connections">
            <ExternalLink size={13} />
          </a>
        </div>
      </div>
    </div>
  )
}

/** LOAD MORE, ON THE RIGHT (Seb, 2026-10-17: "look at the load more button ..
 *  it's being hidden.. make it more visible but onto one of the sides so it
 *  doesn't get blocked by the messaging buttons"). The bulk bar floats at the
 *  bottom centre, so this sits on the right, purple and full size, with room
 *  under it while the bar is up so it can always be scrolled clear. */
function LoadMoreButton({ onClick, busy, more, barUp }: { onClick: () => void; busy: boolean; more?: number; barUp: boolean }) {
  return (
    <div className={`flex justify-end mt-6 ${barUp ? 'mb-28' : ''}`}>
      <button onClick={onClick} disabled={busy}
        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border-2 text-[14px] font-semibold transition-colors disabled:opacity-60 border-[#7C3AED] text-[#7C3AED] hover:bg-[#7C3AED]/[0.07] dark:border-[#B9A2FF] dark:text-[#B9A2FF]">
        {busy ? <Loader2 size={15} className="animate-spin" /> : <ChevronDown size={16} />} Load more campaigns
        {more != null && more > 0 && <span className="text-[12px] font-medium opacity-80">({more.toLocaleString()} more)</span>}
      </button>
    </div>
  )
}

export default function CcCampaignsPage() {
  // The new look (lib/look, behind Labs).
  const teal = useLook() === 'teal'
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  // The catalogue has no open spot counts at all (a broken upload), as opposed
  // to nothing matching: said differently on screen.
  const [spotsMissing, setSpotsMissing] = useState(false)
  // When Amazon's latest list finished syncing (null: MVP cannot say right now).
  const [latestUpload, setLatestUpload] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [nextPage, setNextPage] = useState<number | null>(null)
  const [total, setTotal] = useState(0)
  // How many campaigns actually match, from the database, as opposed to how many
  // are in the ranking window. The page used to print the window size as though
  // it were the catalogue, so a search of 893,644 live campaigns read as "219
  // live campaigns". null = the server could not tell, which prints nothing.
  const [totalMatching, setTotalMatching] = useState<number | null>(null)
  // THE KEYWORD THE LIST ON SCREEN WAS FETCHED FOR, which is not always the one
  // in the box (Seb, 2026-10-19). The headline read "170,242 live campaigns
  // match “dreame”" over a list that was never searched for it: the search for
  // "dreame" had not answered, or failed, and the old list stayed under the new
  // word. The headline now names the list's own keyword, and a search that
  // failed says so where the list is.
  const [resultsQ, setResultsQ] = useState('')
  const [searchError, setSearchError] = useState<string | null>(null)
  // Only the newest search may fill the list: an older, slower answer that
  // arrives after it is dropped.
  const fetchSeq = useRef(0)
  // Whether that figure is counted or guessed. A planner estimate printed as
  // fact is what showed "446,338 live campaigns" against a real 893,644.
  const [totalIsExact, setTotalIsExact] = useState(false)
  const [windowCapped, setWindowCapped] = useState(false)
  const [sort, setSort] = useState<string>('score')
  // Seed the search box from a ?q= deep link (e.g. "Message the brand" on the
  // storefront Brands card jumps here pre-filtered to that brand).
  const [q, setQ] = useState(() => {
    if (typeof window === 'undefined') return ''
    return new URLSearchParams(window.location.search).get('q') || ''
  })
  const [minCommission, setMinCommission] = useState(0)
  // Only campaigns with at least this many days left (0 = any). Client-side over
  // the loaded pages, so it narrows to long-running campaigns instantly.
  const [minDaysLeft, setMinDaysLeft] = useState(0)
  const [payingOnly, setPayingOnly] = useState(false)
  const [hasSpots, setHasSpots] = useState(true)
  // Hide campaigns the user has already acted on (client-side, over the loaded
  // pages — status comes from statusByAsin, no API change needed).
  const [hideJoined, setHideJoined] = useState(false)
  const [hidePosted, setHidePosted] = useState(false)
  // Surface your outreach: show only campaigns you've already messaged.
  const [messagedOnly, setMessagedOnly] = useState(false)
  // Brands (lowercased) that have a new reply in your Amazon chat inbox, read via
  // SCOUT. Drives the "Replied" badge and the Replies filter.
  const [replyBrands, setReplyBrands] = useState<Set<string>>(new Set())
  const [repliesOnly, setRepliesOnly] = useState(false)
  const [checkingReplies, setCheckingReplies] = useState(false)
  // How many matching cards to actually render. We show the first 100 and reveal
  // 100 more per "Load more" so a big result set doesn't paint hundreds of cards
  // at once (jank + slow). Resets to 100 whenever the filters change (below).
  const RENDER_STEP = 100
  const [renderLimit, setRenderLimit] = useState(RENDER_STEP)
  const checkReplies = useCallback(async () => {
    setCheckingReplies(true)
    try {
      const r = await requestBrandChats()
      if (!r.ok) {
        toast.error(r.error === 'not-installed' ? 'Install / enable SCOUT and sign in to Amazon to check replies.' : `Couldn’t read your replies (${r.error || 'unknown'}).`)
        return
      }
      const unread = new Set((r.chats || []).filter(c => c.unread).map(c => c.brand.trim().toLowerCase()))
      setReplyBrands(unread)
      toast.success(unread.size ? `${unread.size} brand${unread.size === 1 ? '' : 's'} replied: see the “Replied” badge.` : 'No new brand replies right now.')
    } finally { setCheckingReplies(false) }
  }, [])
  // "Joined only" — inverse of Hide joined: surface only accepted campaigns.
  // Mutually exclusive with the hide filters.
  const [joinedOnly, setJoinedOnly] = useState(false)
  // Reset the render cap to the first 100 whenever the filters/search change, so a
  // new query starts at the top (server load-more, which only grows `campaigns`,
  // does NOT reset it, so freshly loaded cards stay visible).
  useEffect(() => { setRenderLimit(RENDER_STEP) }, [q, sort, minCommission, minDaysLeft, payingOnly, hasSpots, hideJoined, hidePosted, messagedOnly, repliesOnly, joinedOnly])
  const [syncingJoined, setSyncingJoined] = useState(false)
  // Joined-only is a LIVE view backed by SCOUT (queries the creator's real Amazon
  // joined list on demand), so it scales to accounts with 100k+ joins instead of
  // trying to mirror them all into our catalog.
  const [joinedHasMore, setJoinedHasMore] = useState(false)
  const [joinedPages, setJoinedPages] = useState(12)
  // CC access gate: the shared catalog stays locked until SCOUT confirms this
  // user's own Creator Connections grid renders (proof they have the invite).
  const [locked, setLocked] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null)
  // Browse (intelligence catalog) vs Smart-Scan (live SCOUT sweep of your grid).
  const [mode, setMode] = useState<'browse' | 'scan' | 'epc'>('browse')
  // Your campaigns inbox → per-ASIN status (accepted / messaged / posted) so the
  // cards show what you've already acted on. Also the covered-ASIN skip list.
  const [statusByAsin, setStatusByAsin] = useState<Record<string, CampaignStatus>>({})
  const [coveredAsins, setCoveredAsins] = useState<string[]>([])
  const [msgModal, setMsgModal] = useState<MessageBrandCampaign | null>(null)
  // Bulk brand messaging: tick campaigns (up to BULK_MAX), then message all at
  // once. Keyed by campaignId; stores the whole Campaign so the bulk modal has
  // each brand's product + ASIN without another lookup.
  const [selected, setSelected] = useState<Map<string, Campaign>>(new Map())
  const [bulkOpen, setBulkOpen] = useState(false)
  const toggleSelect = useCallback((c: Campaign) => {
    setSelected(prev => {
      const next = new Map(prev)
      if (next.has(c.campaignId)) { next.delete(c.campaignId); return next }
      if (next.size >= BULK_MAX) { toast.error(`You can select up to ${BULK_MAX} campaigns at once.`); return prev }
      next.set(c.campaignId, c)
      return next
    })
  }, [])
  const clearSelected = useCallback(() => setSelected(new Map()), [])
  // How many messages will ACTUALLY go out from the current selection — the modal
  // folds multiple products from the same brand into one thread and skips brands
  // already messaged, so the raw tick count overstates it. We compute the same
  // number here so the floating bar and the modal agree (22 ticks → "13 brands").
  const messageableCount = useMemo(() => {
    const rows = Array.from(selected.values()).filter(c => c.repAsin)
    const seenBrand = new Set<string>()
    let n = 0
    for (const c of rows) {
      if (statusByAsin[c.repAsin!]?.messaged) continue
      const b = (c.brand || '').trim().toLowerCase()
      if (b) { if (seenBrand.has(b)) continue; seenBrand.add(b) }
      n++
    }
    return n
  }, [selected, statusByAsin])
  // One-click select the top N eligible campaigns from the current (sorted) view —
  // pairs with the "Best opportunities" sort to pitch the strongest N fast.
  const selectTop = useCallback((n: number, list: Campaign[]) => {
    const pick = list
      .filter(c => !c.isFull && c.repAsin && !(statusByAsin[c.repAsin]?.messaged))
      .slice(0, Math.min(n, BULK_MAX))
    setSelected(new Map(pick.map(c => [c.campaignId, c])))
    if (pick.length === 0) toast('No eligible campaigns to select here.')
  }, [statusByAsin])
  // Bulk accept: join every selected campaign on Amazon (via SCOUT), without
  // messaging. Sequential + background; idempotent (already-joined is a no-op).
  const [bulkAccepting, setBulkAccepting] = useState(false)
  const bulkAccept = useCallback(async () => {
    const list = Array.from(selected.values()).filter(c => c.repAsin)
    if (list.length === 0) return
    setBulkAccepting(true)
    const tId = 'cc-bulk-accept'
    let done = 0, joined = 0, already = 0, failed = 0, full = 0
    toast.loading(`Accepting 0 of ${list.length}…`, { id: tId, duration: Infinity })
    for (const c of list) {
      try {
        const r = await requestAcceptCampaign(c.detailsUrl)
        // Full on Amazon is its own count: not a failure of MVP's, and each one
        // is now marked full in the catalogue for everyone.
        if (r.full) full++
        else if (r.ok && r.already) already++
        else if (r.ok) {
          joined++
          await recordAccept({
            asin: c.repAsin, campaignId: c.campaignId, detailsUrl: c.detailsUrl,
            brand: c.brand, commissionPct: c.commissionPct, productTitle: c.name,
            source: 'bulk-accept',
          })
        } else failed++
      } catch { failed++ }
      done++
      toast.loading(`Accepting ${done} of ${list.length}…`, { id: tId, duration: Infinity })
      if (done < list.length) await new Promise(r => setTimeout(r, 1500 + Math.random() * 2000))
    }
    toast.success(`Accepted ${joined} · ${already} already joined${full ? ` · ${full} full on Amazon (taken off the list)` : ''}${failed ? ` · ${failed} failed` : ''}`, { id: tId, duration: 7000 })
    setBulkAccepting(false)
    clearSelected()
    loadStatus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, clearSelected])
  // Dismissible "how messaging works" explainer.
  const [showHelp, setShowHelp] = useState(true)
  useEffect(() => { try { if (localStorage.getItem('mvp.cc.help.v1') === 'off') setShowHelp(false) } catch { /* ignore */ } }, [])
  const dismissHelp = useCallback(() => { setShowHelp(false); try { localStorage.setItem('mvp.cc.help.v1', 'off') } catch { /* ignore */ } }, [])
  // Edit the outreach message wording in a modal (no page hop).
  const [editWording, setEditWording] = useState(false)
  // ASINs the user has saved — drives the Save/Saved toggle on each card. Writes
  // to the shared cc_saved_finds shelf via /api/campaigns/saved (same store as
  // the dashboard digest + the Saved Campaigns page).
  const [savedAsins, setSavedAsins] = useState<Set<string>>(new Set())
  // Amazon Influencer tier: no blog, so a campaign's action is Save (→ Social
  // Influencer) rather than "Make blog post". Accept + Message stay (CC actions).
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
        const { data } = await supabase.from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
        realTier = (data as { tier?: string } | null)?.tier ?? 'trial'
        apply()
      } catch { realTier = 'trial'; apply() }
    })()
    window.addEventListener(VIEW_AS_EVENT, apply)
    return () => { cancelled = true; window.removeEventListener(VIEW_AS_EVENT, apply) }
  }, [])
  useEffect(() => {
    fetch('/api/campaigns/saved').then((r) => r.json()).then((d) => {
      if (d?.ok && Array.isArray(d.saved)) setSavedAsins(new Set(d.saved.map((s: { asin: string }) => s.asin.toUpperCase())))
    }).catch(() => {})
  }, [])
  const toggleSave = useCallback(async (c: Campaign) => {
    if (!c.repAsin) { toast.error('No product ASIN on this campaign yet.'); return }
    const asin = c.repAsin.toUpperCase()
    const wasSaved = savedAsins.has(asin)
    setSavedAsins((prev) => { const n = new Set(prev); if (wasSaved) n.delete(asin); else n.add(asin); return n })
    try {
      // The reply decides, not the request: a refused save used to say
      // "Saved" and then be missing from Saved Campaigns.
      if (wasSaved) {
        const r = await fetch(`/api/campaigns/saved?asin=${asin}`, { method: 'DELETE' })
        if (!r.ok) throw new Error('remove')
      } else {
        const r = await fetch('/api/campaigns/saved', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            asin: c.repAsin, source: 'campaign', campaignId: c.campaignId, title: c.name, brand: c.brand,
            imageUrl: c.image, commissionPct: c.commissionPct, price: c.priceNow, monthlySales: c.monthlySold,
            rating: c.rating, hasVideo: (c.videoCount ?? 0) > 0, marketplace: 'us', detailsUrl: c.detailsUrl,
          }),
        })
        if (!r.ok) throw new Error('save')
        toast.success('Saved to your Saved Campaigns.')
      }
    } catch {
      setSavedAsins((prev) => { const n = new Set(prev); if (wasSaved) n.add(asin); else n.delete(asin); return n }) // revert
      toast.error(wasSaved ? 'Could not remove it from Saved. Try again.' : 'Could not save it. Try again.')
    }
  }, [savedAsins])

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/campaigns/list', { cache: 'no-store' })
      if (!res.ok) return
      const j = await res.json().catch(() => ({}))
      const rows = Array.isArray(j?.campaigns) ? j.campaigns : []
      const map: Record<string, CampaignStatus> = {}
      const covered: string[] = []
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const r of rows as any[]) {
        const asin = String(r.asin || '').toUpperCase()
        if (!asin) continue
        covered.push(asin)
        // A user can have MORE than one campaigns row per ASIN (e.g. an accept
        // row + a separate generate row). OR the flags across them so a
        // published row anywhere wins — otherwise a stale 'pending' row could
        // mask a real post and "Hide posted" wouldn't fire.
        const cur = map[asin]
        map[asin] = {
          accepted: !!cur?.accepted || !!r.accepted_at,
          messaged: !!cur?.messaged || !!r.messaged_at,
          messagedAt: cur?.messagedAt || (r.messaged_at ?? null),
          posted: !!cur?.posted || (r.status === 'published' && !!r.wordpress_url),
          url: cur?.url || (r.wordpress_url ?? null),
        }
      }
      // Universal "posted" overlay — posts made through ANY flow (not just CC),
      // keyed by ASIN with the live URL. Makes the Posted badge + View-post link
      // light up for Blog-Post-Generator posts too, matching the Hide-posted
      // filter. Best-effort; if it fails the campaigns-table status still stands.
      try {
        const pr = await fetch('/api/cc/posted-asins', { cache: 'no-store' })
        if (pr.ok) {
          const pj = await pr.json().catch(() => ({}))
          const posted = (pj?.posted ?? {}) as Record<string, string>
          for (const [asin, url] of Object.entries(posted)) {
            const cur = map[asin]
            map[asin] = {
              accepted: !!cur?.accepted,
              messaged: !!cur?.messaged,
              messagedAt: cur?.messagedAt ?? null,
              posted: true,
              url: cur?.url || (url || null),
            }
          }
        }
      } catch { /* non-fatal */ }
      setStatusByAsin(map); setCoveredAsins(covered)
    } catch { /* non-fatal */ }
  }, [])

  // Pages on screen: a reload after a live check would drop the ones the
  // creator loaded with Load more, so it only runs while page 1 is all there is.
  const pagesLoaded = useRef(1)
  const fetchPage = useCallback(async (page: number, append: boolean) => {
    if (append) setLoadingMore(true); else setLoading(true)
    const seq = append ? fetchSeq.current : ++fetchSeq.current
    try {
      const p = new URLSearchParams({ page: String(page), sort, ...(q ? { q } : {}), ...(minCommission ? { minCommission: String(minCommission) } : {}), ...(payingOnly ? { payingOnly: '1' } : {}), ...(hasSpots && !joinedOnly ? { hasSpots: '1' } : {}), ...(joinedOnly ? { joinedOnly: '1' } : { ...(hideJoined ? { hideJoined: '1' } : {}), ...(hidePosted ? { hidePosted: '1' } : {}) }) })
      const res = await fetch(`/api/cc/campaigns?${p.toString()}`, { cache: 'no-store' })
      const j = await res.json().catch(() => ({}))
      if (seq !== fetchSeq.current) return
      if (res.status === 403 && j?.needsCcVerify) { setLocked(true); if (!append) setCampaigns([]); return }
      if (!res.ok || !j.ok) {
        const why = j?.error || 'Failed to load campaigns'
        if (!append) setSearchError(q.trim() ? `MVP could not search for “${q.trim()}”: ${why}` : why)
        toast.error(why)
        return
      }
      setLocked(false)
      setSearchError(null)
      if (!append) setResultsQ(q.trim())
      // LOAD MORE NEVER SHOWS A CARD TWICE (Seb, 2026-11-18: "it's loading
      // weird"): each page ranks its window again, so a card already shown
      // can come back on the next one.
      setCampaigns((prev) => {
        if (!append) return j.campaigns
        const have = new Set(prev.map((c) => c.campaignId))
        return [...prev, ...(j.campaigns as typeof prev).filter((c) => !have.has(c.campaignId))]
      })
      pagesLoaded.current = append ? pagesLoaded.current + 1 : 1
      if (!append) { setSpotsMissing(j.spotsMissing === true); setLatestUpload(typeof j.latestUpload === 'string' ? j.latestUpload : null) }
      setNextPage(j.nextPage)
      setTotal(j.total ?? 0)
      // Only page 1 carries a count; load-more keeps the figure already shown
      // rather than blanking the headline mid-scroll.
      if (typeof j.totalMatching === 'number') {
        setTotalMatching(j.totalMatching)
        setTotalIsExact(!!j.totalIsExact)
      } else if (!append) {
        setTotalMatching(null)
        setTotalIsExact(false)
      }
      setWindowCapped(!!j.windowCapped)
    } catch (e) {
      if (seq === fetchSeq.current && !append) setSearchError(`MVP could not search${q.trim() ? ` for “${q.trim()}”` : ''}: ${e instanceof Error ? e.message : 'no answer'}`)
    } finally { if (seq === fetchSeq.current) { setLoadingMore(false); setLoading(false) } }
  }, [sort, q, minCommission, payingOnly, hasSpots, hideJoined, hidePosted, joinedOnly])

  // Map a SCOUT joined campaign (from Amazon's real active list) onto the card
  // shape. Fields Amazon doesn't return on the list stay null (rendered
  // conditionally). Marked as joined on Amazon, so the card shows "Accepted".
  const mapJoined = useCallback((mc: import('@/lib/extension-frame').MyCcCampaign): Campaign => ({
    campaignId: mc.campaignId,
    name: mc.name ?? null,
    brand: mc.brand ?? null,
    repAsin: mc.asin ?? null,
    asinCount: mc.asinCount ?? (mc.asin ? 1 : 0),
    image: mc.image ?? null,
    commissionPct: mc.commissionPct ?? null,
    perSale: null, priceNow: null, discountPct: null,
    rating: mc.rating ?? null, reviewCount: mc.reviewCount ?? null,
    monthlySold: null, videoCount: null,
    endsAt: null, daysLeft: null, spotsLeft: null, totalSlots: null, pctFilled: null,
    isFull: false, budgetRemaining: null,
    trust: { score: 0, tier: 'unknown', spendRatio: null, reasons: ['Joined on Amazon'] },
    score: 0,
    detailsUrl: `https://affiliate-program.amazon.com/p/connect/request?campaignId=${encodeURIComponent(mc.campaignId)}&type=affiliate-plus&status=active`,
  }), [])

  // LIVE joined view: ask SCOUT to query the creator's Amazon joined list (keyword
  // = the search box) and render those campaigns directly. No catalog filter, so
  // it mirrors Amazon exactly and works at any scale.
  const fetchJoinedLive = useCallback(async (pages: number, append: boolean) => {
    if (append) setLoadingMore(true); else setLoading(true)
    const seq = ++fetchSeq.current
    try {
      const res = await requestMyCcCampaigns({ keyword: q.trim(), maxPages: pages })
      if (seq !== fetchSeq.current) return
      if (!res.ok) {
        const msg = res.error === 'not-installed'
          ? 'SCOUT isn’t detected. Install/enable it and open Amazon, then try again.'
          : res.error === 'timeout' ? 'Amazon took too long. Try again.'
            : res.reason === 'no-creator-id' ? 'SCOUT couldn’t read your Creator Connections session. Open Amazon (logged in) and retry.'
              : (res.reason || res.error || 'Couldn’t read your joined campaigns.')
        toast.error(msg)
        if (!append) setCampaigns([])
        return
      }
      setLocked(false)
      const mapped = res.campaigns.map(mapJoined)
      setCampaigns(mapped)
      setTotal(res.total ?? mapped.length)
      // The joined view comes straight from Amazon, so there is no catalogue-wide
      // number behind it and no ranking window to disclose.
      setTotalMatching(null)
      setTotalIsExact(false)
      setWindowCapped(false)
      setNextPage(null)
      setJoinedHasMore(!!res.hasMore)
      // These are all joined → mark accepted so the cards read "Accepted on Amazon".
      setStatusByAsin((prev) => {
        const n = { ...prev }
        for (const m of mapped) if (m.repAsin) n[m.repAsin] = { ...(n[m.repAsin] || {}), accepted: true }
        return n
      })
    } finally { if (seq === fetchSeq.current) { setLoadingMore(false); setLoading(false) } }
  }, [q, mapJoined])

  // Switching between the catalogue and Joined only starts from an empty
  // list, so one list is never shown under the other's heading.
  const modeSeen = useRef(joinedOnly)
  useEffect(() => {
    if (modeSeen.current === joinedOnly) return
    modeSeen.current = joinedOnly
    setCampaigns([])
  }, [joinedOnly])

  // "Verify my CC access" — SCOUT opens the user's own Creator Connections grid;
  // real campaigns back = proven invite, which we stamp server-side to unlock.
  const verifyCcAccess = useCallback(async () => {
    if (verifying) return
    setVerifying(true); setVerifyMsg('SCOUT is opening your Creator Connections grid to confirm your access. This can take a minute…')
    try {
      const res = await requestCcSmartScan(campaignRules('wide'))
      if (!res.ok) {
        setVerifyMsg(res.error === 'not-installed'
          ? 'SCOUT isn’t connected. Install it and paste your token, then try again.'
          : res.error === 'timeout'
            ? 'That ran long and timed out. Try again in a moment.'
            : 'We couldn’t confirm a Creator Connections grid for your account. Open your Creator Connections tab once, then try again.')
        return
      }
      // Every campaign SCOUT saw on the grid proves access (SCOUT 1.41.6+),
      // not only the few that passed every quality gate.
      const proofIds = ccProofIds(res)
      if (!proofIds.length) {
        setVerifyMsg('Your grid opened but had no live campaigns to confirm against right now. Try again when opportunities are showing.')
        return
      }
      const stamp = await fetch('/api/campaigns/cc-verify', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campaignIds: proofIds }),
      }).then(r => r.json()).catch(() => null)
      if (stamp?.verified) { setLocked(false); setVerifyMsg(null); toast.success('Creator Connections access confirmed.'); fetchPage(1, false) }
      else setVerifyMsg(stamp?.reason === 'no-match'
        ? `SCOUT read your grid (${stamp.sent ?? proofIds.length} campaigns), but ${stamp.matched ? `only ${stamp.matched} of them are` : 'none of them is'} in MVP's lists yet. That happens when your grid only shows campaigns newer than MVP's last catalogue upload. Try again after the next upload, or tell support and we will confirm your access.`
        : 'Verified your grid, but couldn’t save it just now. Please try again.')
    } catch {
      setVerifyMsg('Verification failed unexpectedly. Reload and try again.')
    } finally { setVerifying(false) }
  }, [verifying, fetchPage])

  // Browse mode: debounced reload when any catalog filter changes.
  useEffect(() => {
    if (joinedOnly) return
    const t = setTimeout(() => void fetchPage(1, false), 250)
    return () => clearTimeout(t)
  }, [joinedOnly, fetchPage])

  // OPEN SPOTS CHECKED LIVE, BY ITSELF (Seb, 2026-10-10: "too many campaigns
  // are showing not full but actually are"). Spot counts came from the weekly
  // upload, and campaigns fill within days. After the list loads, SCOUT checks
  // the brands on screen whose counts are stale, straight from Amazon, and the
  // live counts go into the shared catalogue: a campaign that filled drops out
  // of "Has open spots" for every creator, not just this one. Three brands per
  // load, and one browser re-checks a brand at most every six hours.
  const [liveCheck, setLiveCheck] = useState<{ state: 'checking'; terms: string[] } | { state: 'done'; r: LiveSpotsResult } | null>(null)
  const liveBusy = useRef(false)
  // One automatic check per search: the reload after a check must not start
  // another on the next brands, and another after that.
  const liveRanFor = useRef<string | null>(null)
  useEffect(() => {
    if (joinedOnly || locked || loading || !campaigns.length || liveBusy.current) return
    const searchKey = `${q.trim().toLowerCase()}|${sort}|${minCommission}|${payingOnly}|${hasSpots}`
    if (liveRanFor.current === searchKey) return
    liveRanFor.current = searchKey
    let checked: Record<string, number> = {}
    try { checked = JSON.parse(localStorage.getItem('mvp.cc.liveChecked') || '{}') } catch { /* private window */ }
    const now = Date.now()
    const terms = q.trim()
      ? (checked[q.trim().toLowerCase()] && now - checked[q.trim().toLowerCase()] < 6 * 3600_000 ? [] : liveSpotTerms(q, []))
      : brandsToRecheck(campaigns.slice(0, 24), checked, now)
    if (!terms.length) return
    liveBusy.current = true
    for (const t of terms) checked[t.toLowerCase()] = now
    try { localStorage.setItem('mvp.cc.liveChecked', JSON.stringify(checked)) } catch { /* private window */ }
    setLiveCheck({ state: 'checking', terms })
    void refreshLiveSpots(terms).then((r) => {
      setLiveCheck({ state: 'done', r })
      // Reload so a campaign found full leaves the list now, not next visit.
      // Only when one did, or new ones came in: a count that merely changed
      // used to reload and reorder the list on nearly every visit.
      if ((r.nowFull > 0 || r.added > 0) && pagesLoaded.current === 1) void fetchPage(1, false)
    }).catch(() => setLiveCheck(null)).finally(() => { liveBusy.current = false })
  }, [joinedOnly, locked, loading, campaigns, q, sort, minCommission, payingOnly, hasSpots, fetchPage])

  // AMAZON'S NEW CAMPAIGNS, ONCE A DAY, BY THE TEAM (SCOUT 1.53.0; Seb,
  // 2026-10-19: new campaigns should reach MVP without anyone uploading, and
  // never from members). The team's first visit of the day asks Amazon for its
  // early access campaigns (each one's first week) and the team's live write
  // adds the ones MVP does not have. The day is only marked done once the run
  // finished, and the outcome is said either way.
  const newPull = useRef(false)
  useEffect(() => {
    if (tier !== 'admin' || locked || newPull.current) return
    const KEY = 'mvp:cc-new-day'
    const today = new Date().toISOString().slice(0, 10)
    try { if (localStorage.getItem(KEY) === today) return } catch { return }
    newPull.current = true
    void (async () => {
      const scout = await getScoutStatus().catch(() => ({ installed: false, version: null as string | null }))
      if (!scout.installed || !scoutAtLeast(scout.version, SCOUT_CC_NEW_MIN_VERSION)) return
      const got = await requestCcNewCampaigns({ maxPages: 200 })
      const tally = { ok: got.ok, error: got.error, filterIgnored: got.filterIgnored, found: got.campaigns.length, added: 0, saved: 0, missingFields: 0, failed: 0 }
      if (got.ok && !got.filterIgnored) {
        for (let i = 0; i < got.campaigns.length; i += 1000) {
          const w = await fetch('/api/campaigns/ingest-live', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ campaigns: got.campaigns.slice(i, i + 1000) }) })
          const d = await w.json().catch(() => null) as { added?: number; upserted?: number; unknown?: number; failed?: number } | null
          if (!w.ok || !d) { tally.failed += Math.min(1000, got.campaigns.length - i); continue }
          tally.added += d.added ?? 0; tally.saved += d.upserted ?? 0; tally.missingFields += d.unknown ?? 0; tally.failed += d.failed ?? 0
        }
      }
      if (got.ok) { try { localStorage.setItem(KEY, today) } catch { /* runs again next visit */ } }
      const said = newCampaignsWords(tally)
      if (said.tone === 'warn') toast.warning(said.text, { duration: 12000 }); else toast.success(said.text, { duration: 8000 })
      if (tally.added > 0) void fetchPage(1, false)
    })()
  }, [tier, locked, fetchPage])

  // Joined-only is a LIVE SCOUT search — each run opens an Amazon tab, so it must
  // ONLY re-run on the keyword (fetchJoinedLive depends on q) and the toggle. The
  // commission / paying / spots filters don't apply to it and must NOT re-trigger
  // it (that was firing a needless, sometimes-empty search). Longer debounce.
  useEffect(() => {
    if (!joinedOnly) return
    const t = setTimeout(() => { setJoinedPages(12); void fetchJoinedLive(12, false) }, 700)
    return () => clearTimeout(t)
  }, [joinedOnly, fetchJoinedLive])

  // Your accepted/messaged/posted status, loaded once (refreshed after actions).
  useEffect(() => { loadStatus() }, [loadStatus])

  // Pull EVERY campaign the creator has joined straight from Amazon (via SCOUT)
  // and record them, so "Joined only" shows all of them — including ones joined
  // directly on Amazon, not just accepted through MVP.
  const syncJoined = useCallback(async (opts?: { silent?: boolean }) => {
    const silent = opts?.silent === true
    setSyncingJoined(true)
    const tId = 'cc-sync-joined'
    if (!silent) toast.loading('Reading your accepted campaigns from Amazon…', { id: tId, duration: Infinity })
    try {
      const res = await requestMyCcCampaigns()
      if (!res.ok) {
        // Auto-sync stays silent on failure (no SCOUT, not logged in, etc.) —
        // it's a background nicety, not something the user asked for right now.
        if (silent) return
        const msg = res.error === 'not-installed'
          ? 'SCOUT extension not detected. Install/enable it and open Amazon, then try again.'
          : res.reason === 'no-creator-id'
            ? 'SCOUT needs to see your Creator Connections page once first. Open it, then try again.'
            : res.error === 'timeout' ? 'Amazon took too long. Try again.' : (res.reason || res.error || 'Couldn’t read your campaigns.')
        toast.error(msg, { id: tId, duration: 8_000 })
        return
      }
      // Mark a successful reach so the auto-sync throttle can back off.
      try { localStorage.setItem('cc-joined-autosync', String(Date.now())) } catch { /* no-op */ }
      if (!res.campaigns.length) {
        // Surface the SCOUT diagnostic so an unexpected empty result is debuggable
        // (which filter variants Amazon answered, HTTP status + ad counts) instead
        // of a silent zero. Full object also goes to the console.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const diag = (res as any).diag
        if (diag) { try { console.log('[SCOUT] joined-sync diagnostic:', diag) } catch { /* no-op */ } }
        if (!silent) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const v = (diag?.variants || []) as any[]
          const line = v.length ? v.map((x) => `${x.label}: ${x.status ?? '-'}/${x.ads ?? 0}${x.err ? ` (${x.err})` : ''}`).join(' · ') : ''
          toast.success(
            diag
              ? `No accepted campaigns returned. SCOUT reached Amazon (id ${diag.creatorId || '?'}). Variants: ${line || 'none tried'}. Open the console for the full diagnostic and send it to support.`
              : 'No accepted campaigns found on Amazon yet.',
            { id: tId, duration: 12_000 },
          )
        }
        return
      }
      const r = await fetch('/api/campaigns/sync-joined', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        // reconcile OFF: this sync only fetches a WINDOW of large accounts (the live
        // "Joined only" view is the complete picture now). Additive-only marking, so
        // a partial fetch never wrongly clears joined markers used by Hide joined.
        body: JSON.stringify({ campaigns: res.campaigns, reconcile: false }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok || j?.error) { if (!silent) toast.error(j?.error || 'Sync failed.', { id: tId, duration: 8_000 }); return }
      // Always log the SCOUT diagnostic (Amazon's reported total, pages fetched)
      // so a short count is inspectable even on a "successful" sync.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const diag = (res as any).diag
      if (diag) { try { console.log('[SCOUT] joined-sync diagnostic:', diag) } catch { /* no-op */ } }
      if (!silent) {
        const n = j.synced ?? res.campaigns.length
        const total = typeof diag?.total === 'number' ? diag.total : null
        const short = total != null && n < total
        toast.success(
          short
            ? `Synced ${n} of ${total} joined campaigns. If that's short, sync again: Amazon paginates large lists.`
            : `Synced ${n} joined campaign${n === 1 ? '' : 's'} from Amazon.`,
          { id: tId, duration: short ? 9_000 : 6_000 },
        )
      }
      await loadStatus()
      void fetchPage(1, false)
    } catch (e) {
      if (!silent) toast.error(e instanceof Error ? e.message : 'Sync failed', { id: tId, duration: 8_000 })
    } finally { setSyncingJoined(false) }
  }, [loadStatus, fetchPage])

  // (Auto-sync-on-load removed: "Joined only" is now a live SCOUT view, so there's
  // nothing to pre-warm, and on large accounts a background sync would pull a big
  // slice on every visit. The manual "Sync joined from Amazon" button remains for
  // populating Hide-joined markers on Browse all.)

  return (
    <>
      <PageHero
        title="CC campaigns"
        subtitle={<>Every live Amazon Creator Connections (CC) campaign, with the numbers that matter (commission, $ per sale, spots left, whether the brand actually pays out) and one click to turn it into a blog post.</>}
      />
      {teal && !locked && (
        <TealSteps steps={[
          ['Find a campaign', 'Sorted by what it pays, the spots left and whether the brand pays out.'],
          ['Join it', 'SCOUT asks to join on Amazon for you, and it moves to Joined.'],
          ['Make the content', 'A blog post in one press, or a video with the campaign link.'],
        ]} />
      )}

      {locked ? (
        <div data-tour="cc-locked" className="card p-8 max-w-lg flex flex-col items-center text-center gap-4">
          <div className="w-12 h-12 rounded-full bg-[#7C3AED]/10 flex items-center justify-center">
            <Lock size={22} className="text-[#7C3AED]" />
          </div>
          <div>
            <p className="text-base font-semibold text-[var(--text)] mb-1">Creator Connections access required</p>
            <p className="text-xs text-[var(--text-3)] max-w-md leading-relaxed">
              These campaigns are only shown to creators who actually have the Amazon Creator Connections invite. SCOUT will open your own Creator Connections grid and confirm it. Most creators don&apos;t have the invite yet, and if you don&apos;t, this stays locked. No campaign data is shown until it&apos;s confirmed.
            </p>
          </div>
          <button onClick={verifyCcAccess} disabled={verifying} className="btn-primary flex items-center gap-2 text-sm">
            {verifying ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
            {verifying ? 'Verifying…' : 'Verify my CC access'}
          </button>
          {verifyMsg && <p className="text-xs text-[var(--text-3)] max-w-md">{verifyMsg}</p>}
          <p className="text-[11px] text-[var(--text-3)]">
            No Creator Connections invite? Use <a href="/amz-finder" className="text-[#7C3AED] hover:underline">AMZ Research</a> or <a href="/deal-radar" className="text-[#7C3AED] hover:underline">Deal Radar</a> instead.
          </p>
        </div>
      ) : (<>

      {/* Favorite brands watchlist — track brands, MVP checks them, accept/message
          every open campaign in a click. */}
      <div data-tour="cc-favorites" className="mb-5 max-w-2xl">
        <FavoriteBrandsPanel onChanged={loadStatus} />
      </div>

      {/* The catalogue in numbers, admins only (Seb, 2026-12-07): how many are
          running and open, how fresh the spot counts are, whether an upload is due. */}
      {tier === 'admin' && (
        <div className="mb-5 max-w-3xl"><CcCatalogHealth /></div>
      )}

      {/* Browse (intelligence catalog) vs Smart-Scan (live SCOUT sweep). EPC now
          has its own page in the nav, so it's no longer a tab here. */}
      <div data-tour="cc-mode" className="flex rounded-lg border border-[var(--border-2)] overflow-hidden w-fit mb-5">
        {([['browse', 'Browse all', Grid3x3], ['scan', 'Smart-Scan (live)', Radar]] as const).map(([m, label, Ic]) => (
          <button key={m} onClick={() => setMode(m)}
            className={`px-4 py-2 text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${mode === m ? 'bg-[#7C3AED] text-white' : 'text-[var(--text-3)] hover:text-[var(--text)] bg-[var(--surface-2)]'}`}>
            <Ic size={13} /> {label}
          </button>
        ))}
      </div>

      {mode === 'scan' ? (
        <SmartScanPanel coveredAsins={coveredAsins} onMessageBrand={setMsgModal} onSavedChange={loadStatus} />
      ) : (<>

      {/* Filters */}
      <div data-tour="cc-filters" className="flex flex-wrap items-center gap-2 mb-5">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-3)]" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search brand or product…" className="input-field w-full pl-9 text-sm" />
        </div>
        <select value={sort} onChange={(e) => setSort(e.target.value)} className="input-field text-sm w-auto">
          {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
        <select value={minCommission} onChange={(e) => setMinCommission(Number(e.target.value))} className="input-field text-sm w-auto">
          <option value={0}>Any commission</option>
          <option value={5}>5%+</option>
          <option value={10}>10%+</option>
          <option value={15}>15%+</option>
          <option value={20}>20%+</option>
        </select>
        <select value={minDaysLeft} onChange={(e) => setMinDaysLeft(Number(e.target.value))} className="input-field text-sm w-auto" title="Only campaigns with at least this long left to run">
          <option value={0}>Any length</option>
          <option value={60}>60+ days left</option>
          <option value={90}>90+ days left</option>
          <option value={180}>180+ days left</option>
        </select>
        <button onClick={() => setPayingOnly((v) => !v)} disabled={joinedOnly} title={joinedOnly ? 'Payout history isn’t returned for your joined campaigns, so this filter only applies to Browse all.' : undefined} className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${payingOnly && !joinedOnly ? 'border-[#34c759] text-[#1c7a35] bg-[#34c759]/10' : 'border-[var(--border-2)] text-[var(--text-3)]'}`}>
          Paying brands only
        </button>
        <button onClick={() => setHasSpots((v) => !v)} disabled={joinedOnly} title={joinedOnly ? 'Spots-left isn’t returned for your joined campaigns, so this filter only applies to Browse all.' : undefined} className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${hasSpots && !joinedOnly ? 'border-[#7C3AED] text-[#7C3AED] bg-[#7C3AED]/10' : 'border-[var(--border-2)] text-[var(--text-3)]'}`}>
          Has open spots
        </button>
        <button onClick={() => setJoinedOnly((v) => { const nv = !v; if (nv) { setHideJoined(false); setHidePosted(false) } return nv })} title="Live view of the campaigns you've joined on Amazon (via SCOUT). Type in the search box to find any of them by brand, product, or ASIN." className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${joinedOnly ? 'border-[#0a84ff] text-[#0a84ff] bg-[#0a84ff]/10' : 'border-[var(--border-2)] text-[var(--text-3)]'}`}>
          Joined only
        </button>
        <button onClick={() => setHideJoined((v) => { const nv = !v; if (nv) setJoinedOnly(false); return nv })} title="Hide campaigns you've already accepted" className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${hideJoined ? 'border-[#ff9500] text-[#ff9500] bg-[#ff9500]/10' : 'border-[var(--border-2)] text-[var(--text-3)]'}`}>
          Hide joined
        </button>
        <button onClick={() => setHidePosted((v) => { const nv = !v; if (nv) setJoinedOnly(false); return nv })} title="Hide campaigns you've already made a post for" className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${hidePosted ? 'border-[#ff9500] text-[#ff9500] bg-[#ff9500]/10' : 'border-[var(--border-2)] text-[var(--text-3)]'}`}>
          Hide posted
        </button>
        <button onClick={() => setMessagedOnly((v) => !v)} title="Show only the brands you've already messaged: your outreach list" className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${messagedOnly ? 'border-[#8a6d00] text-[#8a6d00] bg-[#ffcc00]/15' : 'border-[var(--border-2)] text-[var(--text-3)]'}`}>
          Messaged
        </button>
        <button onClick={() => void checkReplies()} disabled={checkingReplies} title="Read your Amazon brand-chat inbox via SCOUT and flag brands that replied" className="px-3 py-2 rounded-lg border border-[var(--border-2)] text-xs font-medium text-[var(--text-3)] hover:text-[var(--text)] inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors">
          {checkingReplies ? <Loader2 size={13} className="animate-spin" /> : <Mail size={13} />} {checkingReplies ? 'Checking…' : 'Check replies'}
        </button>
        {replyBrands.size > 0 && (
          <button onClick={() => setRepliesOnly((v) => !v)} title="Show only campaigns whose brand replied" className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${repliesOnly ? 'border-[#10B981] text-[#1c7a35] bg-[#34c759]/10' : 'border-[var(--border-2)] text-[var(--text-3)]'}`}>
            Replies ({replyBrands.size})
          </button>
        )}
        {!joinedOnly && (
          <button onClick={() => syncJoined()} disabled={syncingJoined} title="Save the campaigns you've joined on Amazon (via SCOUT) so Hide joined works across Browse all" className="px-3 py-2 rounded-lg border border-[var(--border-2)] text-xs font-medium text-[var(--text-3)] hover:text-[var(--text)] inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors">
            {syncingJoined ? <Loader2 size={13} className="animate-spin" /> : <Handshake size={13} />}
            {syncingJoined ? 'Syncing…' : 'Sync joined from Amazon'}
          </button>
        )}
        {tier === 'admin' && (
          <button
            onClick={async () => {
              try {
                const full = await getScoutCcRecipe().catch(() => ({ send: null, search: null }))
                const dbg = await requestCcSendDebug().catch(() => null)
                const out = JSON.stringify({ full, debug: dbg }, null, 2)
                try { await navigator.clipboard.writeText(out) } catch { /* clipboard may be blocked */ }
                try { console.log('[MVP SCOUT recipe]', out) } catch { /* ignore */ }
                toast.success('SCOUT recipe copied to clipboard (also logged to console).')
              } catch { toast.error('Could not read SCOUT recipe. Is SCOUT installed?') }
            }}
            title="Admin: copy SCOUT's learned CC send/search recipe for debugging"
            className="px-3 py-2 rounded-lg border border-dashed border-[var(--border-2)] text-xs font-medium text-[var(--text-3)] hover:text-[var(--text)] inline-flex items-center gap-1.5 transition-colors">
            Copy SCOUT recipe
          </button>
        )}
      </div>

      {showHelp && (
        <div className="card p-4 mb-4 relative" style={{ background: 'rgb(var(--brand-rgb) / 0.04)', borderColor: 'rgb(var(--brand-rgb) / 0.25)' }}>
          <button onClick={dismissHelp} aria-label="Dismiss" className="absolute top-2.5 right-2.5 p-1 rounded-md hover:bg-black/5" style={{ color: 'var(--text-3)' }}><X size={15} /></button>
          <div className="flex items-start gap-2.5 pr-6">
            <Info size={16} className="text-[#7C3AED] mt-0.5 flex-shrink-0" />
            <div className="text-[13px] leading-relaxed" style={{ color: 'var(--text-2)' }}>
              <p className="font-semibold mb-1" style={{ color: 'var(--text)' }}>Messaging brands, and how to change what you say</p>
              <ul className="space-y-1 list-disc pl-4">
                <li><b>Message one brand:</b> the <Mail size={12} className="inline -mt-0.5" /> button on a card. MVP accepts the campaign if needed and sends the pitch through your logged-in Amazon session.</li>
                <li><b>Message many at once:</b> tick the checkbox on up to {BULK_MAX} cards, then <b>Message N brands</b> in the bar that appears. Each is messaged in the background, one at a time.</li>
                <li><b>Joining is your call:</b> messaging a brand and joining its campaign are two different things, and you can message a brand without joining. The bulk window has a checkbox for it, on by default because joining is what puts you on the commission and lets you ask for a sample. Turn it off and nothing is accepted on your behalf.</li>
                <li><b>Your wording:</b> every pitch is built from one saved profile: your greeting, credibility, offer, links and sample address. Edit it once and it applies to every message.</li>
                <li><b>Edit before it sends:</b> in the message window you can rewrite each message, add or remove one, and tick what to include (product &amp; ASIN, livestream/banner offers, portfolio links, free sample, shipping address). Nothing goes out until you hit Send.</li>
              </ul>
              <button onClick={() => setEditWording(true)} className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold text-white" style={{ background: 'linear-gradient(45deg, #7C3AED 0%, #bc1888 100%)' }}>
                <Pencil size={13} /> Edit your brand message
              </button>
            </div>
          </div>
        </div>
      )}

      {/* THE LIST STAYS WHILE IT RELOADS (Seb, 2026-11-18): every keystroke,
          filter and live check used to swap the whole grid for a spinner. */}
      {loading && !campaigns.length ? (
        <div className="flex items-center gap-2 text-sm text-[var(--text-3)] py-10"><Loader2 size={16} className="animate-spin" /> Loading campaigns…</div>
      ) : campaigns.length === 0 ? (
        <div className="card p-8 text-center text-sm text-[var(--text-3)]">
          {joinedOnly
            ? (q.trim()
                ? `None of your joined Amazon campaigns match “${q.trim()}”. Try a different keyword, or clear the search.`
                : 'No joined campaigns came back from Amazon. Make sure SCOUT is installed and you’re logged into Amazon, then try again.')
            : spotsMissing
              ? 'Every campaign in MVP\'s catalogue is marked full right now, which means the last catalogue upload went wrong. Untick "Has open spots" to see campaigns; they come back with the next full upload.'
              : 'No live campaigns match these filters. Try clearing filters, or check back after the next catalog import.'}
        </div>
      ) : (() => {
        // Hide-joined / hide-posted are client-side over the loaded pages, using
        // this user's per-ASIN status. Applied here so the count + empty state
        // reflect what's actually shown. In the LIVE joined view we also apply the
        // commission filter client-side (its cards carry commissionPct) — the SCOUT
        // search deliberately doesn't re-run on filter changes, so the numeric
        // filter is honored here instead, instantly and without another Amazon tab.
        const visible = campaigns.filter((c) => {
          if (joinedOnly && minCommission && (c.commissionPct == null || c.commissionPct < minCommission)) return false
          // Days-left filter applies in every mode — a campaign with no known end
          // date is excluded once a minimum is set (can't confirm it qualifies).
          if (minDaysLeft && (c.daysLeft == null || c.daysLeft < minDaysLeft)) return false
          if (messagedOnly && !(c.repAsin && statusByAsin[c.repAsin]?.messaged)) return false
          if (repliesOnly && !(c.brand && replyBrands.has(c.brand.trim().toLowerCase()))) return false
          if (!hideJoined && !hidePosted) return true
          const st = c.repAsin ? statusByAsin[c.repAsin] : undefined
          if (hideJoined && st?.accepted) return false
          if (hidePosted && st?.posted) return false
          return true
        })
        const hiddenCount = campaigns.length - visible.length
        // Only paint the first `renderLimit` cards; "Load more" reveals the next
        // batch (and, once every loaded card is shown, falls through to the server
        // load-more below).
        const shown = visible.slice(0, renderLimit)
        const moreToReveal = visible.length > shown.length
        if (visible.length === 0) {
          return (
            <div className="card p-8 text-center text-sm text-[var(--text-3)]">
              {messagedOnly
                ? 'None of the loaded campaigns are ones you’ve messaged. The brands you messaged may not be on this page. Turn “Messaged” off, or Load more.'
                : repliesOnly
                ? 'None of the loaded campaigns are from a brand that replied. Turn “Replies” off, or Load more.'
                : minDaysLeft
                ? `No loaded campaigns have ${minDaysLeft}+ days left. Lower the “days left” filter, or Load more.`
                : joinedOnly && minCommission
                ? `None of the loaded joined campaigns are at ${minCommission}%+ commission. Lower the commission filter, or Load more.`
                : 'Every loaded campaign is hidden by your “Hide joined / Hide posted” filters. Turn one off, or Load more.'}
            </div>
          )
        }
        return (
        <>
          {liveCheck && !joinedOnly && (
            <p className="text-[12px] mb-2" style={{ color: liveCheck.state === 'done' && liveCheck.r.failed && !liveCheck.r.saved ? '#c2410c' : 'var(--text-3)' }}>
              {liveCheck.state === 'checking'
                ? `Checking open spots live on Amazon for ${liveCheck.terms.join(', ')}…`
                : liveCheck.r.failed && !liveCheck.r.found
                  ? 'Could not check spots live (SCOUT is not connected, or Amazon did not answer). Each card says how old its count is.'
                  : liveCheckWords(liveCheck.r)}
            </p>
          )}
          {/* A SEARCH THAT FAILED, or has not answered yet, says so above the
              list it did not replace, so the old list never passes for it. */}
          {!joinedOnly && (searchError || loading) && (
            <p className="text-xs mb-2 inline-flex items-center gap-1.5" style={{ color: searchError ? '#d97706' : 'var(--text-3)' }}>
              {!searchError && <Loader2 size={12} className="animate-spin" />}
              {searchError
                ? `${searchError} The list below is still the one for ${resultsQ ? `“${resultsQ}”` : 'all CC campaigns'}.`
                : q.trim() !== resultsQ
                  ? `Searching for ${q.trim() ? `“${q.trim()}”` : 'all CC campaigns'}…`
                  : 'Updating the list…'}
            </p>
          )}
          <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
            <p className="text-xs text-[var(--text-3)]">
              {joinedOnly
                ? <>{total.toLocaleString()} joined campaign{total === 1 ? '' : 's'}{joinedHasMore && <span> · showing first {visible.length.toLocaleString()}, narrow your keyword or Load more</span>}</>
                : totalMatching != null
                  // Lead with what the catalogue actually holds for these filters.
                  // `total` is the ranked, de-duplicated slice this request can
                  // page through, and printing THAT as "live campaigns" is what
                  // made 893,644 live campaigns read as 219.
                  ? <>{totalIsExact ? '' : 'About '}<b style={{ color: 'var(--text-2)' }}>{totalMatching.toLocaleString()}</b> live campaign{totalMatching === 1 ? '' : 's'} match{totalMatching === 1 ? 'es' : ''}{resultsQ ? <> “{resultsQ}”</> : ''}
                      {windowCapped
                        ? <span> · ranking the best {total.toLocaleString()}, add filters to narrow it</span>
                        : <span> · {total.toLocaleString()} after grouping duplicates</span>}
                    </>
                  : <>{total.toLocaleString()} live campaign{total === 1 ? '' : 's'}</>}
              {hiddenCount > 0 && <span> · {hiddenCount.toLocaleString()} hidden</span>}
              {!joinedOnly && latestUpload && <span> · checked against Amazon&rsquo;s list synced {new Date(latestUpload).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>}
              {shown.length < visible.length && <span> · showing {shown.length.toLocaleString()}</span>}
            </p>
            <div data-tour="cc-select" className="flex items-center gap-2 text-[11px]">
              <span style={{ color: 'var(--text-3)' }}>Quick select:</span>
              {[25, 50, 100].map(n => (
                <button key={n} onClick={() => selectTop(n, visible)} className="px-2 py-1 rounded-md border font-medium" style={{ borderColor: 'var(--border-2)', color: 'var(--text-2)' }}>Top {n}</button>
              ))}
            </div>
          </div>
          <div data-tour="cc-grid" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {shown.map((c) => (
              <CampaignCard key={c.campaignId} c={c}
                status={c.repAsin ? statusByAsin[c.repAsin] : undefined}
                onActed={loadStatus}
                saved={c.repAsin ? savedAsins.has(c.repAsin.toUpperCase()) : false}
                onToggleSave={() => toggleSave(c)}
                socialOnly={tier === 'amazon'}
                selected={selected.has(c.campaignId)}
                onToggleSelect={() => toggleSelect(c)}
                hasReply={!!(c.brand && replyBrands.has(c.brand.trim().toLowerCase()))}
                onMessage={(cc) => {
                  if (!cc.repAsin) { toast.error('No product ASIN on this campaign yet.'); return }
                  setMsgModal({ product: cc.name || cc.repAsin, asin: cc.repAsin, commissionPct: cc.commissionPct ?? 0, detailsUrl: cc.detailsUrl, brandLabel: cc.brand || undefined })
                }} />
            ))}
          </div>
          {moreToReveal ? (
            // First reveal more of what's already loaded, in 100-card steps.
            <LoadMoreButton onClick={() => setRenderLimit((l) => l + RENDER_STEP)} busy={false} more={visible.length - shown.length} barUp={selected.size > 0 && !bulkOpen} />
          ) : joinedOnly ? (joinedHasMore && (
            <LoadMoreButton onClick={() => { const p = joinedPages + 12; setJoinedPages(p); void fetchJoinedLive(p, true) }} busy={loadingMore} barUp={selected.size > 0 && !bulkOpen} />
          )) : (nextPage && (
            <LoadMoreButton onClick={() => fetchPage(nextPage, true)} busy={loadingMore} barUp={selected.size > 0 && !bulkOpen} />
          ))}
        </>
        )
      })()}
      </>)}
      </>)}

      {msgModal && (
        <MessageBrandModal
          campaign={msgModal}
          onClose={() => setMsgModal(null)}
          onSent={() => { setMsgModal(null); loadStatus() }}
          onFindCampaign={() => requestFindCampaign(msgModal.brandLabel || msgModal.product || '', msgModal.asin || '')}
        />
      )}

      {/* Floating bulk-select bar — appears once one campaign is ticked. */}
      {selected.size > 0 && !bulkOpen && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[9998] flex items-center gap-3 rounded-full pl-4 pr-2 py-2 shadow-lg"
          style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
          <span className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
            {selected.size} selected
            {messageableCount !== selected.size && (
              <span className="font-normal" style={{ color: 'var(--text-soft)' }}> · {messageableCount} {messageableCount === 1 ? 'brand' : 'brands'} to message</span>
            )}
          </span>
          <button onClick={clearSelected} className="text-[12px] font-medium hover:underline" style={{ color: 'var(--text-soft)' }}>Clear</button>
          <button onClick={() => void bulkAccept()} disabled={bulkAccepting}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-[13px] font-semibold border disabled:opacity-60"
            style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            title="Accept (join) all selected campaigns on Amazon, without messaging">
            {bulkAccepting ? <Loader2 size={14} className="animate-spin" /> : <Handshake size={14} />} Accept {selected.size}
          </button>
          <button onClick={() => setBulkOpen(true)} disabled={bulkAccepting}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-semibold text-white disabled:opacity-60"
            style={{ background: 'linear-gradient(45deg, #7C3AED 0%, #bc1888 100%)' }}>
            <Send size={14} /> Message {messageableCount} {messageableCount === 1 ? 'brand' : 'brands'}
          </button>
        </div>
      )}

      {editWording && <OutreachProfileModal onClose={() => setEditWording(false)} />}

      {bulkOpen && (
        <BulkMessageBrandModal
          campaigns={Array.from(selected.values()).map((c): BulkCampaign => ({
            campaignId: c.campaignId,
            product: c.name || c.repAsin || '',
            asin: c.repAsin || '',
            brand: c.brand,
            detailsUrl: c.detailsUrl,
            commissionPct: c.commissionPct,
          }))}
          alreadyMessaged={new Set(Object.entries(statusByAsin).filter(([, s]) => s?.messaged).map(([a]) => a.toUpperCase()))}
          alreadyAccepted={new Set(Object.entries(statusByAsin).filter(([, s]) => s?.accepted).map(([a]) => a.toUpperCase()))}
          onClose={() => { setBulkOpen(false); clearSelected(); loadStatus() }}
          onDone={loadStatus}
        />
      )}
    </>
  )
}
