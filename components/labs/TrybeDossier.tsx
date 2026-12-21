'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE BRAND PAGE (Seb, 2026-11-06: "a very high-end output of information, of
// data that comes from Tribe ... everything needs to have a place and a
// reason to be there"). One page for one brand, opened from wherever its name
// is: the verdict and the six things behind it, its numbers on TRYBE, its
// Meta ads over time, its products and which take sample requests, its videos
// in TRYBE's Top 100, what MVP creators got back from it, what happened to it
// on TRYBE, and where it stands with you. Then the next step, in one press.
//
// Before it, a brand was drawn ten different ways with ten different subsets
// of its numbers. What is not read says so, by name; nothing is guessed.

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Globe, ExternalLink, Loader2, AlertTriangle, MessageCircle, Send, Clapperboard, Star, PlayCircle, Package, History, Users, Megaphone, FlaskConical } from 'lucide-react'
import { readBrandCard } from '@/lib/trybe-brand-page'
import { payLines, estimatePay } from '@/lib/trybe-pay'
import { paidOutOf } from '@/lib/trybe-daily'
import { testCall } from '@/lib/trybe-test-call'
import { requestTrybeApi } from '@/lib/extension-frame'
import { scorecard, verdictOf, seriesMove, readLiveBrand, liveReadWhy, trybeProfilePath, aboutOf, type LiveBrandRead, type Dimension, type SamplePool, type ReplyPool, type DossierProduct, type TimelineItem, type SeriesPoint } from '@/lib/trybe-dossier'
import { adLibraryUrl } from '@/lib/trybe-pick'
import { readScoreParts, readSavedParts, partWord, PART_LABEL, type TrybeScoreParts } from '@/lib/trybe-score'
import { keepTrybeFacts } from '@/lib/trybe-score-keep'
import { readTrybePublic, publicWhyWords, type PublicResult } from '@/lib/trybe-public'
import { CHANGE_WORDS } from '@/lib/trybe-changes'
import { GRADE, ui, Section, Tag, Meter, ScoreRing, Figure, AreaChart, Btn, TEST, payBasisOf, payBasisCard, payBasisTitle } from '@/components/labs/trybe-ui'
import TrybeLink from '@/components/labs/TrybeLink'
import TrybeTopSellers from '@/components/labs/TrybeTopSellers'
import { BrandProof, CountedByChip, RetainerBadge } from '@/components/labs/TrybeFinderControls'
import { BrandName } from '@/components/labs/trybe-dossier-context'
import type { PeekActions } from '@/components/labs/TrybeBrandPeek'
import { inTop, pointsFor, moveWords, placesWords, type BoardBrand, type BoardClip } from '@/lib/trybe-topboard'
import { readSiteSummary, siteLead } from '@/lib/site-summary'
import { websiteOf } from '@/lib/trybe-directory'

/** What the brand page shows of a brand answer from TRYBE, its page or its
 *  Discover profile: the same readers for both. */
function liveOf(json: unknown, source: 'page' | 'profile') {
  const card = readBrandCard(json)
  const root = json && typeof json === 'object' && 'data' in (json as object) ? (json as { data: unknown }).data : json
  // ITS SCORE IN THREE PARTS (Seb, 2026-11-25): reviews, ads, chats.
  return { state: 'read' as const, source, read: readLiveBrand(json), rules: payLines(json), brief: card.brief, briefUrl: card.briefUrl, parts: readScoreParts(json),
    website: websiteOf(root), about: aboutOf(json) }
}

/** What MVP read on a brand's own website (action 'brand_site'). */
interface SiteRead { summary: string | null; products: string[]; error: string | null; at: string | null; fresh: boolean }

/** What the brand page reads, from 'browse' by id (the listing) and 'dossier' (the rest). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Listing = Record<string, any>
interface DossierRead {
  brand: { id: string; name: string; website: string | null; categories: string[]; about: string | null; firstSeen: string | null; lastSeen: string | null; left: boolean
    /** Where the website came from: TRYBE's list ('list') or its public page ('page'). */
    websiteFrom?: 'list' | 'page' | null
    /** Its Discover profile's id on TRYBE, read when its page is refused. */
    profileId?: string | null
    /** What MVP read on the brand's own website, kept two weeks for everyone. */
    site?: SiteRead } | null
  pub: { logo: string | null; description: string | null; products: DossierProduct[]; read: boolean; error: string | null; website?: string | null; pageRead?: boolean; fields?: string[] } | null
  /** When MVP read `pub` (through a member's SCOUT), and whether that was within a day. */
  pubAt?: string | null
  pubFresh?: boolean
  timeline: TimelineItem[]
  meta: SeriesPoint[]
  /** Its own advertiser Page on Meta, when SCOUT found it (1.57.0). */
  metaPage?: { id: string; name: string | null } | null
  pool: { approvalRate: number | null; payPerApproved: number | null; reviewDays: number | null; slowShare: number | null; why: string | null } | null
  poolError: string | null
  samples: SamplePool | null
  replies: ReplyPool | null
  top: Array<{ id: string; creator: string | null; rank: number | null; seconds: number | null; hook: string | null; thumbnail: string | null; video: string | null }>
  /** Its days in TRYBE's Top 100, from the days MVP saved (lib/trybe-topboard). Null when they could not be read. */
  onBoard?: { days: string[]; latest: string | null; notSaved: number; clipDays?: number; clipsSince?: string | null; brand: BoardBrand | null } | null
  similar?: Array<{ brand_id: string; name: string; website: string | null; pay: string | null; metaAds: number | null; rating: number | null; category: string | null }>
  you: { status: string | null; sentAt: string | null; repliedAt: string | null; draftedAt: string | null; fit: number | null; fitReason: string | null
    /** The "not a fit" was judged against the niche saved now (absent before 2026-12-15). */
    fitNow?: boolean
    /** The niche the fit check was judged against, and whether one is saved now. */
    fitFor?: { categories: string[]; keywords: string[] } | null; nicheSet?: boolean | null
    samples: Array<{ product: string; requestedAt: string | null; receivedAt: string | null; filmedAt: string | null; submittedAt: string | null }> }
}

async function post(body: Record<string, unknown>) {
  const r = await fetch('/api/labs/trybe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(90_000) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || `The server answered ${r.status}`)
  return j
}

/** A website link names where it goes. */
const siteName = (url: string) => { try { return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, '') } catch { return 'its website' } }
const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }) : '')
const daysSince = (iso: string | null | undefined) => (iso ? Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000)) : null)

/** A "not a fit" judged against a niche that is not the one saved now:
 *  said as what it was, and that it no longer counts (Seb, 2026-12-15). */
function oldFit(d: DossierRead['you']): string {
  const f = d.fitFor
  const niche = f ? [...f.categories, ...f.keywords.map((k) => `"${k}"`)] : []
  const forWhat = niche.length ? ` for ${niche.slice(0, 4).join(', ')}${niche.length > 4 ? ` and ${niche.length - 4} more` : ''}` : ''
  const now = d.nicheSet === false ? 'Your outreach setup has no niche now' : 'Your outreach setup has a different niche now'
  return `An earlier fit check said it was not a fit${forWhat}. ${now}, so that check no longer counts here.`
}

/** Where the brand stands with you, in one line. */
function standing(d: DossierRead['you'] | undefined, listing: Listing | null): string {
  const s = d?.status ?? listing?.status ?? null
  if (d?.repliedAt) return `You messaged it ${day(d.sentAt)}. It answered ${day(d.repliedAt)}.`
  if (s === 'sent') return `You messaged it ${day(d?.sentAt)}. No answer yet.`
  if (s === 'already') return 'You had already asked to join it on TRYBE.'
  if (s === 'drafted') return 'A message to it is written and waiting in Ready to send.'
  if (s === 'sending') return 'SCOUT is sending your message to it now.'
  if (s === 'failed') return 'Your message to it did not go. Open Ready to send to try again.'
  if (s === 'skipped') return 'You passed on it.'
  if (s === 'removed') return 'You removed it from your list.'
  if (s === 'not_fit') return !d ? 'Reading where it stands with you.' : d.fitNow ? 'MVP judged it not a fit for your channel.' : oldFit(d)
  return 'Not on your list yet.'
}

export default function TrybeDossier({ brandId, name, onClose, actions, scout = false, onScripts, canDetails = false, isAdmin = false }: {
  brandId: string
  /** The name, shown while the page loads. */
  name?: string
  onClose: () => void
  /** Write and send, as Find brands does. Absent: details only. */
  actions?: PeekActions
  /** SCOUT can open the brand on TRYBE. */
  scout?: boolean
  /** Go to Make videos with this brand. */
  onScripts?: (brandId: string, name: string) => void
  /** SCOUT can read the brand's own page on TRYBE (1.45.0). */
  canDetails?: boolean
  /** The team sees which fields TRYBE sent. */
  isAdmin?: boolean
}) {
  const [listing, setListing] = useState<Listing | null>(null)
  const [d, setD] = useState<DossierRead | null>(null)
  const [err, setErr] = useState<{ listing: string | null; dossier: string | null }>({ listing: null, dossier: null })
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<'message' | 'send' | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  // LIVE FROM TRYBE: the brand's own page, read through SCOUT just now.
  const [live, setLive] = useState<{ state: 'reading' | 'read' | 'failed'; read?: LiveBrandRead; rules?: string[]; brief?: string | null; briefUrl?: string | null; parts?: TrybeScoreParts | null; error?: string
    /** 'page': its own page on TRYBE; 'profile': its Discover profile, read when the page was refused. */
    source?: 'page' | 'profile'
    /** Why its own page could not be read, when the profile was read instead. */
    pageError?: string
    /** Its website and About as TRYBE's answer gives them. */
    website?: string | null; about?: string | null } | null>(null)
  const profileTried = useRef<string | null>(null)
  const readLive = useCallback(async () => {
    if (!canDetails) return
    profileTried.current = null
    setLive({ state: 'reading' })
    const ask = () => requestTrybeApi('GET', `/backend/api/creator/v2/brands/${encodeURIComponent(brandId)}/details`).catch(() => ({ ok: false as const, error: 'SCOUT did not answer.', json: undefined, status: 0 }))
    let r = await ask()
    // NOT READ: why, in words (lib/trybe-dossier liveReadWhy), and asked once
    // more by itself when that can help (TRYBE's tab still opening, a blip).
    if ((!r.ok || r.json == null) && liveReadWhy(r).again) { await new Promise((ok) => setTimeout(ok, 4000)); r = await ask() }
    if (!r.ok || r.json == null) { setLive({ state: 'failed', error: liveReadWhy(r).words }); return }
    setLive(liveOf(r.json, 'page'))
    // KEPT FOR THE LISTS TOO (Seb, 2026-11-20): TRYBE's list no longer carries
    // a brand's creators or score; its page does. Best effort: a page that
    // shows them here still does when the save fails.
    // The score's parts are kept too, so the MVP pick in every list weighs
    // them (lib/trybe-score-keep).
    keepTrybeFacts(brandId, r.json)
  }, [brandId, canDetails])
  useEffect(() => { void readLive() }, [readLive])
  // ITS PAGE REFUSED: ITS DISCOVER PROFILE, the one TRYBE's own popup shows
  // (lib/trybe-dossier trybeProfilePath). Read once per refusal, with the
  // profile id from MVP's copy of TRYBE's list; said as the profile, never
  // as its page. An older SCOUT that may not read it keeps the page's why.
  useEffect(() => {
    if (!canDetails || live?.state !== 'failed' || live.source === 'profile') return
    const path = trybeProfilePath(brandId, d?.brand?.profileId)
    if (!path || profileTried.current === path) return
    profileTried.current = path
    const pageError = live.error || 'SCOUT gave no answer'
    setLive({ state: 'reading', source: 'profile', pageError })
    void (async () => {
      const r = await requestTrybeApi('GET', path).catch(() => ({ ok: false as const, error: 'SCOUT did not answer.', json: undefined, status: 0 }))
      if (!r.ok || r.json == null) {
        if (r.error === 'not-allowed') { setLive({ state: 'failed', source: 'profile', error: pageError }); return }
        setLive({ state: 'failed', source: 'profile', error: `${pageError.replace(/\.$/, '')}; its profile on TRYBE\u2019s Discover did not answer either (${liveReadWhy(r).words})` })
        return
      }
      setLive({ ...liveOf(r.json, 'profile'), pageError })
      keepTrybeFacts(brandId, r.json)
    })()
  }, [canDetails, live, d?.brand?.profileId, brandId])

  const load = useCallback(async () => {
    setLoading(true)
    const [a, b] = await Promise.allSettled([post({ action: 'browse', ids: [brandId], limit: 1, includeMine: true }), post({ action: 'dossier', brandId })])
    setListing(a.status === 'fulfilled' ? ((a.value.brands || []) as Listing[]).find((x) => x.brand_id === brandId) ?? null : null)
    setD(b.status === 'fulfilled' ? (b.value as DossierRead) : null)
    setErr({ listing: a.status === 'rejected' ? String(a.reason?.message || a.reason) : null, dossier: b.status === 'rejected' ? String(b.reason?.message || b.reason) : null })
    setLoading(false)
  }, [brandId])
  useEffect(() => { void load() }, [load])
  // ITS PRODUCTS ON TRYBE, READ THROUGH SCOUT (owner's decision, 2026-12-07:
  // TRYBE data reaches MVP only through members' SCOUT). When MVP's copy is
  // older than a day, or there is none, SCOUT reads the brand's public page
  // and product list from this Chrome's TRYBE tab and MVP keeps them
  // (lib/trybe-public). Until then the kept copy shows with its date; an older
  // SCOUT, or a read that failed, is said under it.
  const [pubRead, setPubRead] = useState<PublicResult | 'reading' | null>(null)
  const pubTried = useRef<string | null>(null)
  useEffect(() => {
    if (loading || !d || d.pubFresh || !canDetails || pubTried.current === brandId) return
    pubTried.current = brandId
    void (async () => {
      setPubRead('reading')
      const r = await readTrybePublic((m, path) => requestTrybeApi(m, path), brandId, { brand: true })
      if (r.read) {
        try {
          const k = await post({ action: 'trybe_public', item: r.read, pub: true })
          if (k.pub) setD((x) => (x ? { ...x, pub: k.pub, pubAt: k.pubAt ?? new Date().toISOString(), pubFresh: true } : x))
        } catch (e) { setPubRead({ why: 'failed', read: null, error: `MVP could not keep what SCOUT read: ${e instanceof Error ? e.message : 'no answer'}` }); return }
      }
      setPubRead(r)
    })()
  }, [loading, d, canDetails, brandId])
  const pubNote = (() => {
    if (d?.pubFresh) return ''
    if (pubRead === 'reading') return 'SCOUT is reading its products on TRYBE...'
    const kept = d?.pub && d.pubAt ? `As MVP last read it on ${new Date(d.pubAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}. ` : ''
    if (!canDetails) return `${kept}Read again when SCOUT can reach TRYBE in this Chrome.`
    const why = publicWhyWords(pubRead)
    return why ? `${kept}${why}` : kept
  })()
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    panel.current?.focus()
    const was = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = was }
  }, [onClose])

  const title = d?.brand?.name || listing?.name || name || 'Brand'
  const website = d?.brand?.website || listing?.website || d?.pub?.website || live?.website || null
  // WHAT ITS OWN WEBSITE SAYS (Seb, 2026-12-16: "we could get some sort of
  // sense of the brand and products with reading the website"). MVP's copy
  // shows at once; one never read, or older than two weeks, is read now by
  // MVP's server from the brand's own site and kept for everyone.
  const [siteNow, setSiteNow] = useState<{ state: 'reading' } | { state: 'read'; site: SiteRead | null } | { state: 'failed'; error: string } | null>(null)
  const siteTried = useRef<string | null>(null)
  useEffect(() => {
    if (loading || !d?.brand || !website || d.brand.site?.fresh) return
    const k = `${brandId}|${website}`
    if (siteTried.current === k) return
    siteTried.current = k
    setSiteNow({ state: 'reading' })
    post({ action: 'brand_site', brandId, website })
      .then((r) => setSiteNow({ state: 'read', site: (r.site as SiteRead | null) ?? null }))
      .catch((e) => setSiteNow({ state: 'failed', error: e instanceof Error ? e.message : 'MVP did not answer.' }))
  }, [loading, d?.brand, website, brandId])
  const site: SiteRead | null = siteNow?.state === 'read' && siteNow.site ? siteNow.site : d?.brand?.site?.at ? d.brand.site : null
  const siteParts = site?.summary ? readSiteSummary(site.summary) : null
  const about = d?.pub?.description || d?.brand?.about || listing?.about || live?.about || null
  const productsOpen = d?.pub?.read ? { open: d.pub.products.filter((p) => p.samples).length, total: d.pub.products.length } : null
  // WHAT TRYBE SHOWS (lib/trybe-dossier TrybeFacts): MVP's copy of its list,
  // then the brand's own page read through SCOUT when that is newer.
  const liveNum = (id: string): number | null => { const v = live?.read?.numbers.find((x) => x.id === id)?.value; const n = v ? parseFloat(v.replace(/[^0-9.]/g, '')) : NaN; return Number.isFinite(n) ? n : null }
  const trybeFacts = {
    creators: liveNum('creators') ?? (typeof listing?.total_creators === 'number' ? listing.total_creators : null),
    // Its own page first: MVP's copy of the list can be behind (Chef
    // Preserve: 146 reviews on its page, 22 in the list).
    rating: liveNum('rating') ?? (typeof listing?.review_rating === 'number' ? listing.review_rating : null),
    reviews: live?.read?.ratingCount ?? (typeof listing?.review_count === 'number' ? listing.review_count : null),
    // Read just now, else the score MVP kept from the last read of its page.
    score: liveNum('score') ?? (typeof listing?.trybe_score === 'number' ? listing.trybe_score : null),
    approvedVideos: typeof listing?.stats?.videosApproved === 'number' ? listing.stats.videosApproved : null,
    // Read just now, else the parts MVP kept from the last read.
    parts: live?.parts ?? readSavedParts(listing?.trybe_parts),
  }
  // ITS PAY RULES FROM ITS OWN PAGE: TRYBE's list can leave out the cap per
  // video ("max $5000.00 per submission") that its page says.
  const livePay = live?.rules?.length ? estimatePay({ lines: live.rules }) : null
  const dims: Dimension[] = scorecard({
    pay: { dollars: listing?.pay_est?.dollars ?? d?.pool?.payPerApproved ?? null, short: listing?.pay_est?.short ?? listing?.pay_text ?? null, basis: listing?.pay_est?.dollars != null ? listing?.pay_est?.basis ?? null : d?.pool?.payPerApproved != null ? 'members' : null,
      percent: listing?.pay_est?.percent ?? livePay?.percent ?? null, maxPer: listing?.pay_est?.maxPer ?? livePay?.maxPer ?? null, earned: listing?.earnings_bucket ?? null },
    trybe: trybeFacts,
    meta: { count: typeof listing?.meta_ads === 'number' ? listing.meta_ads : null, own: listing?.meta_trust === 'own' || listing?.meta_trust === 'unchecked', fresh: !!listing?.meta_fresh, top100Hits: typeof listing?.top100_hits === 'number' ? listing.top100_hits : null },
    samples: { trybe: listing?.stats?.samples ?? null, products: productsOpen, pool: d?.samples ?? null },
    pool: d?.pool ? { approvalRate: d.pool.approvalRate, reviewDays: d.pool.reviewDays ?? listing?.review?.reviewDays ?? null, slowShare: d.pool.slowShare } : listing?.review ? { approvalRate: null, reviewDays: listing.review.reviewDays ?? null, slowShare: listing.review.slowShare ?? null } : null,
    crowd: listing?.crowd ? { level: listing.crowd.level ?? null, why: listing.crowd.why ?? null } : null,
    replies: d?.replies ?? null,
  })
  const mine = actions?.mineOf(brandId) ?? null
  const status = mine?.status ?? d?.you.status ?? listing?.status ?? null
  // Not a fit for this member's channel: never "Strong bet" under it.
  const verdict = verdictOf(dims, { notFit: status === 'not_fit' && d?.you.fitNow === true, isNew: !!listing?.is_new })
  const move = d ? seriesMove(d.meta, 'ads') : null
  const onTrybe = daysSince(listing?.stats?.joinedAt ?? live?.read?.createdAt ?? null)
  // TRYBE'S OWN NUMBERS, AS TRYBE SHOWS THEM (Seb, 2026-11-20: "I see creator
  // earnings, 30K ... But the total creators and the Tribe score does not show
  // on MVP"): its page read through SCOUT first, then MVP's copy of its list.
  const earnedWords: string | null = live?.read?.numbers.find((x) => x.id === 'earnings')?.value ?? listing?.earnings_bucket ?? null
  // NEVER "Not read" FOR WHAT MVP KNOWS (Seb's screenshot, 2026-12-16: the
  // strip said Rating and On TRYBE "Not read" while Its numbers on TRYBE,
  // further down, said "No rating" and "Since Dec 15"). A rating TRYBE's list
  // leaves out is none yet; days on TRYBE fall back to the day MVP first saw it.
  const listedNoRating = !!listing && listing.review_rating == null && live?.state !== 'reading'
  const facts: Array<{ label: string; noun: string; value: string | null; reading: boolean }> = [
    { label: 'Creator earnings', noun: 'creator earnings', value: earnedWords, reading: false },
    { label: 'Total creators', noun: 'total creators', value: trybeFacts.creators != null ? (live?.read?.numbers.find((x) => x.id === 'creators')?.value ?? trybeFacts.creators.toLocaleString('en-US')) : null, reading: live?.state === 'reading' },
    { label: 'TRYBE score', noun: 'TRYBE score', value: trybeFacts.score != null ? String(Math.round(trybeFacts.score)) : null, reading: live?.state === 'reading' },
    { label: trybeFacts.reviews != null ? `Rating (${trybeFacts.reviews} reviews)` : 'Rating', noun: 'rating', value: trybeFacts.rating != null ? `${Number(trybeFacts.rating).toFixed(1)} \u2605` : listedNoRating ? 'None yet' : null, reading: false },
    { label: onTrybe == null && d?.brand?.firstSeen ? 'On TRYBE (first seen by MVP)' : 'On TRYBE', noun: 'days on TRYBE', value: onTrybe != null ? `${onTrybe} day${onTrybe === 1 ? '' : 's'}` : d?.brand?.firstSeen ? `Since ${day(d.brand.firstSeen)}` : null, reading: false },
  ]
  const missingFacts = facts.filter((f) => f.value == null && !f.reading).map((f) => f.noun)
  // WORTH A TEST (lib/trybe-test-call): new and already paying, or room, pay and liked.
  const test = testCall({
    daysOnTrybe: onTrybe, paidOut: paidOutOf({ total_creators: trybeFacts.creators, stats: listing?.stats ?? null, earnings_bucket: earnedWords }), earnedWords,
    creators: trybeFacts.creators, rating: trybeFacts.rating != null ? Number(trybeFacts.rating) : null, reviews: trybeFacts.reviews, score: trybeFacts.score,
    maxPer: listing?.pay_est?.maxPer ?? livePay?.maxPer ?? null, notFit: status === 'not_fit',
  })

  async function act(kind: 'message' | 'send') {
    if (!actions) return
    setBusy(kind)
    try { await (kind === 'message' ? actions.message(brandId) : actions.send(brandId)); await load() } finally { setBusy(null) }
  }

  // On the page itself, above everything the dashboard draws (its sidebar
  // and top bar), whatever box it is opened from.
  if (typeof document === 'undefined') return null
  return createPortal(
    <div className="fixed inset-0 flex justify-end" style={{ zIndex: 1000 }} role="dialog" aria-modal="true" aria-label={`${title} on TRYBE`}>
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 cursor-default" style={{ background: 'rgba(5,15,16,0.46)', backdropFilter: 'blur(2px)' }} />
      <div ref={panel} tabIndex={-1} className="relative h-full w-full max-w-[780px] overflow-y-auto outline-none trybe-dossier-in" style={{ background: 'var(--bg, var(--surface))', boxShadow: '-24px 0 60px rgba(0,0,0,0.18)' }}>
        <style>{`@keyframes trybeIn{from{transform:translateX(24px);opacity:.4}to{transform:none;opacity:1}}.trybe-dossier-in{animation:trybeIn 220ms ease-out}@media (prefers-reduced-motion: reduce){.trybe-dossier-in{animation:none}}`}</style>

        {/* ── HEADER ───────────────────────────────────────────────────── */}
        <header className="sticky top-0 z-10 px-5 sm:px-7 pt-5 pb-4" style={{ background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
          <div className="flex items-start gap-4">
            <Logo src={d?.pub?.logo ?? null} name={title} website={website} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-[22px] sm:text-[24px] font-bold leading-tight truncate" style={{ ...ui.num, ...ui.text }}>{title}</h2>
                {listing?.starred && <Star size={16} fill="#F59E0B" stroke="#F59E0B" aria-label="Starred" />}
                {listing?.is_new && <Tag tone="accent">New on TRYBE</Tag>}
                <RetainerBadge retainer={listing?.retainer} />
                <CountedByChip by={listing?.counted_by} />
                {(d?.brand?.left || listing?.not_listed) && <Tag tone="bad">Not on TRYBE&rsquo;s list now</Tag>}
              </div>
              <div className="flex items-center gap-x-3 gap-y-1 flex-wrap mt-1 text-[12.5px]" style={ui.soft}>
                {(d?.brand?.categories || listing?.categories || []).slice(0, 3).map((c: string) => <span key={c}>{c}</span>)}
                {website && <a href={/^https?:/i.test(website) ? website : `https://${website}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold hover:underline" style={{ color: ui.accentText }}><Globe size={12} /> {siteName(website)}</a>}
                <TrybeLink brandId={brandId} name={title} scout={scout} label="Open on TRYBE" />
              </div>
              <p className="text-[12.5px] mt-1.5" style={ui.mid}>{standing(d?.you, listing)}</p>
              {/* WHY NOT A FIT (Seb, 2026-11-20: "I'd like to understand why MVP
                  judges this not to be a fit"): the reason the fit check gave. */}
              {status === 'not_fit' && d && (
                <p className="text-[12.5px] mt-1" style={ui.soft}>{d.you.fitReason ? <>{d.you.fitNow ? 'Why' : 'What it said then'}: {d.you.fitReason.replace(/\s+$/, '').replace(/([^.!?])$/, '$1.')} </> : 'The fit check gave no reason. '}{d.you.fitNow ? 'It was checked against the niche and keywords in your outreach setup. ' : ''}Writing it a message puts it back on your list.</p>
              )}
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="shrink-0 rounded-full p-2 hover:brightness-95" style={{ background: 'var(--surface-2)', color: 'var(--text)' }}><X size={18} /></button>
          </div>
          {actions && (
            <div className="flex gap-2 flex-wrap mt-4">
              {status === 'drafted' || mine?.draft
                ? <Btn kind="solid" onClick={() => void act('send')} disabled={!!busy || actions.busy || !!actions.sendBlocked}
                    title={actions.sendBlocked || (actions.busy ? 'Busy with another send or draft. This unlocks when it finishes.' : 'SCOUT sends this message on TRYBE now. It counts toward your daily sends.')}>
                    {busy === 'send' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Send the message now</Btn>
                : status === 'sent' || status === 'already' || status === 'sending'
                  ? null
                  : <Btn kind="solid" onClick={() => void act('message')} disabled={!!busy || actions.busy}
                      title={actions.busy ? 'Busy with another send or draft. This unlocks when it finishes.' : 'Write this brand a message from your core message, into Ready to send'}>
                      {busy === 'message' ? <Loader2 size={14} className="animate-spin" /> : <MessageCircle size={14} />} Write it a message</Btn>}
              {onScripts && <Btn onClick={() => onScripts(brandId, title)}><Clapperboard size={14} /> Make scripts for it</Btn>}
              <Btn href={adLibraryUrl(title, d?.metaPage?.id)} title={d?.metaPage?.id ? `Its own Facebook Page${d.metaPage.name ? ` (${d.metaPage.name})` : ''} on Meta's Ad Library` : `Ads that name "${title}" on Meta's Ad Library`}><Megaphone size={14} /> {d?.metaPage?.id ? 'Its own Page on Meta Ad Library' : 'Its ads on Meta Ad Library'} <ExternalLink size={12} /></Btn>
            </div>
          )}
          {actions?.sendBlocked && (status === 'drafted' || !!mine?.draft) && (
            <p className="text-[12px] mt-2 inline-flex items-start gap-1.5" style={{ color: GRADE.fair.color }}><AlertTriangle size={13} className="mt-0.5 shrink-0" /> {actions.sendBlocked}</p>
          )}
          {actions?.busy && !busy && <p className="text-[12px] mt-2" style={ui.soft}>Another send or draft is running. These buttons unlock when it finishes.</p>}
        </header>

        <div className="px-5 sm:px-7 py-6 flex flex-col gap-8">
          {loading && !listing && !d && (
            <div className="flex items-center gap-2 text-[13px]" style={ui.soft}><Loader2 size={15} className="animate-spin" /> Reading everything MVP knows about {title}&hellip;</div>
          )}
          {(err.listing || err.dossier) && (
            <div className="rounded-xl px-4 py-3 text-[13px] flex items-start gap-2" style={{ background: GRADE.fair.soft, color: 'var(--text)' }}>
              <AlertTriangle size={15} className="mt-0.5 shrink-0" />
              <span>{err.listing && err.dossier ? `MVP could not read this brand: ${err.dossier}` : err.dossier ? `Part of this page did not load (${err.dossier}). Its TRYBE listing is below.` : `Its TRYBE listing did not load (${err.listing}). What MVP creators saw is below.`}{' '}
                <button type="button" onClick={() => void load()} className="font-semibold underline">Read it again</button></span>
            </div>
          )}

          {/* ── TRYBE'S OWN NUMBERS ──────────────────────────────────────── */}
          {(listing || d || live) && (
            <div>
              <div className="rounded-[20px] grid grid-cols-2 sm:grid-cols-5" style={ui.card} aria-label="TRYBE's own numbers">
                {facts.map((f) => (
                  <div key={f.label} className="px-4 py-3.5 text-center border-b sm:border-b-0 sm:border-r last:border-r-0" style={{ borderColor: 'var(--border)' }}>
                    <p className="text-[19px] font-bold leading-tight" style={{ ...ui.num, ...ui.text, opacity: f.value && f.value !== 'None yet' ? 1 : 0.45 }}>{f.value ?? (f.reading ? <Loader2 size={15} className="animate-spin inline" /> : 'Not read')}</p>
                    <p className="text-[11.5px] mt-0.5" style={ui.soft}>{f.label}</p>
                  </div>
                ))}
              </div>
              {trybeFacts.parts && (
                <div className="flex flex-wrap gap-x-5 gap-y-1 mt-2 text-[12.5px]" aria-label="TRYBE score, in its three parts">
                  <span style={ui.soft}>Its TRYBE score:</span>
                  {(['reviews', 'ads', 'chat'] as const).map((k) => {
                    const v = trybeFacts.parts?.[k]
                    if (v == null) return null
                    const w = partWord(v)
                    const tone = w === 'Fast' ? GRADE.strong.color : w === 'Slow' ? GRADE.weak.color : GRADE.fair.color
                    return <span key={k} style={ui.text}>{PART_LABEL[k]} <b style={{ color: tone }}>{w.toLowerCase()}</b> <span style={{ ...ui.num, ...ui.soft }}>{v}</span></span>
                  })}
                </div>
              )}
              {missingFacts.length > 0 && (
                <p className="text-[12px] mt-1.5" style={ui.soft}>
                  {live?.state === 'failed' ? `Its ${missingFacts.join(' and ')} come${missingFacts.length === 1 ? 's' : ''} from its own page on TRYBE, which SCOUT could not read: ${(live.error || 'SCOUT gave no answer').replace(/\.$/, '')}.`
                    : !canDetails ? `Its ${missingFacts.join(' and ')} show${missingFacts.length === 1 ? 's' : ''} once SCOUT can read its page on TRYBE: allow SCOUT on TRYBE at the top of the page.`
                    : `TRYBE\u2019s ${live?.source === 'profile' ? 'Discover profile' : 'page'} did not give its ${missingFacts.join(' or ')}.`}
                </p>
              )}
            </div>
          )}

          {/* ── WORTH A TEST (Seb, 2026-11-20: "maybe a leap of faith") ───── */}
          {test && (
            <div className="rounded-[20px] p-5" style={{ background: TEST.soft, border: `1px solid ${TEST.line}` }}>
              <p className="text-[16px] font-bold inline-flex items-center gap-2" style={ui.text}><FlaskConical size={17} style={{ color: TEST.color }} /> {test.title}</p>
              <ul className="mt-2 flex flex-col gap-1">{test.why.map((w) => <li key={w} className="text-[13.5px]" style={ui.text}>{w}</li>)}</ul>
              <p className="text-[13px] mt-2 font-semibold" style={ui.mid}>{test.plan}</p>
              {test.caveats.map((c) => <p key={c} className="text-[12.5px] mt-1.5" style={ui.soft}>{c}</p>)}
            </div>
          )}

          {/* ── VERDICT ──────────────────────────────────────────────────── */}
          {(listing || d) && (
            <div className="rounded-[20px] p-5 sm:p-6 flex flex-col sm:flex-row gap-5 sm:items-center" style={ui.card}>
              <ScoreRing score={verdict.score} label="of 100" muted={!!verdict.notFit} />
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold uppercase" style={{ ...ui.soft, letterSpacing: '0.08em' }}>MVP&rsquo;s read</p>
                <p className="text-[26px] font-bold leading-tight" style={{ ...ui.num, ...ui.text }}>{verdict.word}</p>
                <p className="text-[13px] mt-1" style={ui.mid}>{verdict.line}</p>
                <p className="text-[12px] mt-2" style={ui.soft}>{verdict.read} of {verdict.of} read. Each is scored only from what MVP could check, and says where it came from.</p>
              </div>
            </div>
          )}

          {/* ── THE SIX ──────────────────────────────────────────────────── */}
          {(listing || d) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {/* ONLY WHAT IS KNOWN GETS A BOX (Seb, 2026-11-18): the rest are
                  named in one line under them, never a box of "not known". */}
              {dims.filter((x) => x.score != null).map((x) => (
                <div key={x.id} className="rounded-2xl p-4 flex flex-col gap-2" style={ui.card}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold" style={ui.mid}>{x.label}</span>
                    <span className="text-[10.5px] font-bold uppercase" style={{ color: x.grade === 'unknown' ? 'var(--text-3)' : 'var(--text-2)', letterSpacing: '0.07em' }}>{GRADE[x.grade].word}</span>
                  </div>
                  <span className="text-[20px] font-bold leading-tight" style={{ ...ui.num, ...ui.text, opacity: x.score == null ? 0.6 : 1 }}>{x.value}</span>
                  <Meter score={x.score} grade={x.grade} />
                  <span className="text-[11.5px] leading-snug" style={ui.soft}>{x.source}</span>
                </div>
              ))}
            </div>
          )}
          {(listing || d) && dims.some((x) => x.score == null) && (
            <p className="text-[12px] -mt-2" style={ui.soft}>
              Not scored yet: {dims.filter((x) => x.score == null).map((x) => `${x.label.toLowerCase()} (${x.source.replace(/[.\s]+$/, '')})`).join('; ')}.
            </p>
          )}

          {/* ── ABOUT IT, AND WHAT ITS OWN WEBSITE SAYS (Seb, 2026-12-16: "why
              can't we see the website ... we could get some sort of sense of
              the brand and products with reading the website"). Near the top:
              for a brand too new to judge it is the most there is to read.
              Each part says where it came from; a site MVP could not read, or
              a brand with no website known, is said, never left blank. ── */}
          {(listing || d) && (
            <Section title="About it" aside={website ? <a href={/^https?:/i.test(website) ? website : `https://${website}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold hover:underline" style={{ color: ui.accentText }}><Globe size={12} /> Visit {siteName(website)}</a> : undefined}>
              <div className="rounded-2xl p-5 flex flex-col gap-4" style={ui.card}>
                {about
                  ? <div><p className="text-[11px] font-semibold uppercase" style={{ ...ui.soft, letterSpacing: '0.08em' }}>{d?.pub?.description || (!d?.brand?.about && !listing?.about) ? 'What it says on TRYBE' : 'From TRYBE’s brand list'}</p><p className="text-[13.5px] leading-relaxed mt-1" style={ui.mid}>{about}</p></div>
                  : <p className="text-[13px]" style={ui.soft}>TRYBE has given MVP no About text for it yet.{d?.pub ? '' : ' MVP reads it from its public page on TRYBE through SCOUT.'}</p>}
                <div>
                  <p className="text-[11px] font-semibold uppercase" style={{ ...ui.soft, letterSpacing: '0.08em' }}>{website ? `From its website, ${siteName(website)}` : 'Its website'}</p>
                  {!website ? (
                    <p className="text-[13px] mt-1" style={ui.soft}>
                      MVP does not have its website yet. {d?.pub?.pageRead ? 'TRYBE’s brand list and its public page on TRYBE name none that MVP could find.' : 'TRYBE’s brand list names none, and MVP has not read its public page on TRYBE yet; that happens by itself through SCOUT when you open this page.'}
                    </p>
                  ) : siteNow?.state === 'reading' && !site ? (
                    <p className="text-[13px] mt-1 inline-flex items-center gap-1.5" style={ui.soft}><Loader2 size={13} className="animate-spin" /> MVP is reading {siteName(website)} now...</p>
                  ) : site && (site.summary || site.products.length) ? (
                    <div className="flex flex-col gap-2 mt-1">
                      {siteParts && siteLead(siteParts) && <p className="text-[13.5px] leading-relaxed" style={ui.mid}>{siteLead(siteParts)}</p>}
                      {site.products.length > 0 && (
                        <div>
                          <p className="text-[12px] font-semibold" style={ui.mid}>What it sells on its site</p>
                          <div className="flex flex-wrap gap-1.5 mt-1">{site.products.slice(0, 15).map((p) => <span key={p} className="text-[12px] rounded-full px-2.5 py-1" style={{ background: 'var(--surface-2)', color: 'var(--text)' }}>{p}</span>)}</div>
                        </div>
                      )}
                      {siteParts?.text && siteParts.text !== siteLead(siteParts) && (
                        <details className="text-[12.5px]" style={ui.soft}>
                          <summary className="cursor-pointer font-semibold" style={ui.mid}>More of what its home page says</summary>
                          <p className="leading-relaxed mt-1.5 whitespace-pre-line">{siteParts.text.slice(0, 1500)}</p>
                        </details>
                      )}
                      <p className="text-[11.5px]" style={ui.soft}>MVP read {siteName(website)}{site.at ? ` on ${new Date(site.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}. It reads it again after two weeks.</p>
                    </div>
                  ) : site ? (
                    <p className="text-[13px] mt-1" style={ui.soft}>MVP could not read {siteName(website)}{site.at ? ` on ${new Date(site.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}: {site.error || 'nothing readable on it'}. It tries again in a month. You can still open it yourself.</p>
                  ) : siteNow?.state === 'failed' ? (
                    <p className="text-[13px] mt-1" style={ui.soft}>MVP could not read {siteName(website)} just now: {siteNow.error}</p>
                  ) : (
                    <p className="text-[13px] mt-1" style={ui.soft}>MVP has not read {siteName(website)} yet.</p>
                  )}
                </div>
                {d?.you.fitReason && <p className="text-[12.5px]" style={ui.soft}>Why it fits you{typeof d.you.fit === 'number' ? ` (${d.you.fit} of 100)` : ''}: {d.you.fitReason}</p>}
                {isAdmin && d?.pub?.pageRead && <p className="text-[11px]" style={ui.soft}>For the team: TRYBE&rsquo;s public page sent {d.pub.fields?.length ? d.pub.fields.join(', ') : 'no field names'}.{d.brand?.websiteFrom ? ` Website from ${d.brand.websiteFrom === 'page' ? 'its public page' : 'the brand list'}.` : ''}</p>}
              </div>
            </Section>
          )}

          {/* ── HOW MVP KNOWS (Seb, 2026-11-09: "How do we know for sure? What is
              the data backing it up from tribe?"): the same proof as its card,
              each fact with where it came from and when. ── */}
          {listing?.evidence && (
            <Section title="How MVP knows" aside="Each fact says where it came from and when it was read">
              <BrandProof evidence={listing.evidence} retainer={listing.retainer} />
            </Section>
          )}

          {/* ── LIVE FROM TRYBE ──────────────────────────────────────────── */}
          {canDetails && live && (
            <Section title="Live from TRYBE" aside={live.source === 'profile' && live.state === 'read' ? 'Its profile on TRYBE\u2019s Discover, read just now through SCOUT' : 'Its own page on TRYBE, read just now through SCOUT'}>
              <div className="rounded-2xl p-5 flex flex-col gap-5" style={ui.card}>
                {live.state === 'read' && live.source === 'profile' && (
                  <p className="text-[12.5px]" style={ui.soft}>TRYBE did not show its own page to your account ({(live.pageError || '').replace(/\.$/, '')}), so this is its profile from TRYBE&rsquo;s Discover, the one TRYBE&rsquo;s own popup shows.</p>
                )}
                {live.state === 'reading' && <p className="text-[13px] inline-flex items-center gap-2" style={ui.soft}><Loader2 size={14} className="animate-spin" /> {live.source === 'profile' ? 'TRYBE did not show its own page, so SCOUT is reading its profile from TRYBE\u2019s Discover' : 'Reading its page on TRYBE'}&hellip;</p>}
                {live.state === 'failed' && <p className="text-[13px]" style={ui.text}><AlertTriangle size={14} className="inline -mt-0.5 mr-1" style={{ color: '#F59E0B' }} />SCOUT could not read its page on TRYBE: {live.error}. <button type="button" onClick={() => void readLive()} className="font-semibold underline">Read it again</button></p>}
                {live.state === 'read' && live.read && (<>
                  {live.read.numbers.length
                    ? <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-5">{live.read.numbers.map((n) => <Figure key={n.id} label={n.label} value={n.value} sub={n.sub} />)}</div>
                    : <p className="text-[13px]" style={ui.soft}>Its {live.source === 'profile' ? 'Discover profile on TRYBE' : 'TRYBE page'} shows no creator, video or score counts to MVP.</p>}
                  {(live.rules?.length ?? 0) > 0 && (
                    <div>
                      <p className="text-[11px] font-semibold uppercase mb-1.5" style={{ ...ui.soft, letterSpacing: '0.07em' }}>Its pay, as TRYBE says it</p>
                      <ul className="flex flex-col gap-1">{live.rules!.map((r, i) => <li key={i} className="text-[13.5px] font-semibold" style={ui.text}>{r}</li>)}</ul>
                    </div>
                  )}
                  {(live.read.program || live.read.approval) && <p className="text-[12.5px]" style={ui.mid}>{[live.read.program ? `Program: ${live.read.program}` : null, live.read.approval].filter(Boolean).join('. ')}.</p>}
                  {live.brief && (
                    <details className="rounded-xl px-4 py-3" style={ui.well}>
                      <summary className="text-[13px] font-semibold cursor-pointer" style={ui.text}>Its creative brief</summary>
                      <p className="text-[13px] leading-relaxed mt-2 whitespace-pre-line" style={ui.mid}>{live.brief}</p>
                    </details>
                  )}
                  {live.briefUrl && <a href={live.briefUrl} target="_blank" rel="noopener noreferrer" className="text-[13px] font-semibold inline-flex items-center gap-1 hover:underline" style={{ color: ui.accentText }}>Open its brief on {siteName(live.briefUrl)} <ExternalLink size={12} /></a>}
                  {!live.brief && !live.briefUrl && <p className="text-[12.5px]" style={ui.soft}>It has no creative brief on TRYBE.</p>}
                  {isAdmin && <p className="text-[11px]" style={ui.soft}>For the team: TRYBE sent {live.read.keys.join(', ') || 'nothing'}.</p>}
                  {isAdmin && <p className="text-[11px]" style={ui.soft}>For the team, rating and review fields: {live.read.ratingPaths?.length ? live.read.ratingPaths.join(', ') : 'none named like a rating or review'}. Read as {live.read.numbers.find((x) => x.id === 'rating')?.value ?? 'no rating'}{live.read.ratingCount != null ? ` from ${live.read.ratingCount} reviews` : ', no review count'}.</p>}
                </>)}
              </div>
            </Section>
          )}

          {/* ── ITS NUMBERS ON TRYBE ─────────────────────────────────────── */}
          {listing && (
            <Section title="Its numbers on TRYBE" aside="From TRYBE&rsquo;s brand list and MVP&rsquo;s daily reads">
              {/* The card's hue: green for a % of sales, red for a % of ad spend only (Seb, 2026-11-25). */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-5 rounded-2xl p-5" style={{ ...ui.card, ...payBasisCard(payBasisOf(listing.pay_basis)) }} title={payBasisTitle(payBasisOf(listing.pay_basis))}>
                <Figure label="Pay" value={listing.pay_est?.short || listing.pay_text || 'Not shown'} sub={listing.pay_est?.plus?.length ? listing.pay_est.plus.slice(0, 2).join('; ') : listing.pay_est?.guaranteed ? 'Part of it is guaranteed' : undefined} />
                <Figure label="Creators earned" value={listing.earnings_bucket || 'Not shown'} sub={listing.tier_up ? `Up from ${listing.tier_up.before || 'less'} on ${day(listing.tier_up.at)}` : 'TRYBE’s payout range'} tone={listing.tier_up ? 'strong' : undefined} />
                <Figure label="Rating" value={typeof listing.review_rating === 'number' ? `${listing.review_rating.toFixed(1)} ★` : 'No rating'} sub={typeof listing.review_count === 'number' ? `${listing.review_count} creator review${listing.review_count === 1 ? '' : 's'}` : 'Creators have not rated it'} />
                <Figure label="Top 100" value={typeof listing.top100_hits === 'number' && listing.top100_hits > 0 ? `${listing.top100_hits} video${listing.top100_hits === 1 ? '' : 's'}` : 'None seen'} sub={listing.top100_best_rank ? `Best place #${listing.top100_best_rank}` : 'In TRYBE’s Top 100 ads'} tone={listing.top100_hits > 0 ? 'strong' : undefined} />
                <Figure label="On TRYBE" value={onTrybe != null ? `${onTrybe} day${onTrybe === 1 ? '' : 's'}` : d?.brand?.firstSeen ? `Since ${day(d.brand.firstSeen)}` : 'Not known'} sub={onTrybe != null ? `Joined ${day(listing.stats?.joinedAt)}` : 'First seen by MVP'} />
                <Figure label="How known" value={typeof listing.web_rank === 'number' ? `#${listing.web_rank.toLocaleString()}` : typeof listing.google_searches === 'number' ? `${listing.google_searches} searches` : 'Not read'} sub={typeof listing.web_rank === 'number' ? 'Website rank on the web (lower is bigger)' : 'Google suggestions for its name'} />
              </div>
            </Section>
          )}

          {/* ── META ADS OVER TIME ───────────────────────────────────────── */}
          {d && (
            <Section title="Its Meta ads over time" aside={move ? `${move[0].toUpperCase()}${move.slice(1)}` : undefined}>
              <div className="rounded-2xl p-5" style={ui.card}>
                {d.meta.length >= 2
                  ? <AreaChart points={d.meta} unit="ads" ariaLabel={`${title}'s Meta ads running, ${move || ''}`} />
                  : <p className="text-[13px]" style={ui.soft}>{d.meta.length === 1 ? `${d.meta[0].value} Meta ads running when MVP counted on ${day(d.meta[0].at)}. The line starts once the count changes.` : 'MVP has not counted its Meta ads yet. Find brands counts them through SCOUT.'}</p>}
                <p className="text-[11.5px] mt-3" style={ui.soft}>Counted in Meta&rsquo;s Ad Library. A brand running more ads is spending more, and every approved TRYBE video can run as one of them.</p>
              </div>
            </Section>
          )}

          {/* ── MVP CREATORS WITH THIS BRAND ─────────────────────────────── */}
          {/* ONE LINE UNTIL THERE ARE RESULTS (Seb, 2026-11-18): four "Not yet"
              figures said nothing; the section waits for real numbers. */}
          {d && !(d.pool?.approvalRate != null || d.pool?.payPerApproved != null || d.samples?.shown || d.replies?.shown) && (
            <p className="text-[12.5px] inline-flex items-center gap-1.5" style={ui.soft}><Users size={13} /> What MVP creators got back from it shows here once 5 of them have results, never one creator&rsquo;s own.</p>
          )}
          {d && (d.pool?.approvalRate != null || d.pool?.payPerApproved != null || d.samples?.shown || d.replies?.shown) && (
            <Section title="What MVP creators got back" aside={<span className="inline-flex items-center gap-1"><Users size={12} /> Only shown once 5 creators have results, never one creator&rsquo;s own</span>}>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-5 rounded-2xl p-5" style={ui.card}>
                <Figure label="Approved" value={d.pool?.approvalRate != null ? `${Math.round(d.pool.approvalRate * 100)}%` : 'Not yet'} sub={d.pool?.approvalRate != null ? 'of their videos' : d.pool?.why || 'No results yet'} />
                <Figure label="Paid" value={d.pool?.payPerApproved != null ? `$${d.pool.payPerApproved}` : 'Not yet'} sub={d.pool?.payPerApproved != null ? 'per approved video' : 'Not enough results yet'} />
                <Figure label="Samples" value={d.samples?.shown && d.samples.arrivedRate != null ? `${d.samples.arrivedRate}%` : 'Not yet'} sub={d.samples?.shown ? `arrived${d.samples.medianDays ? `, in ${d.samples.medianDays} days` : ''}${d.samples.waitingLong ? `; ${d.samples.waitingLong} still waiting 3+ weeks` : ''}` : d.samples?.why || 'Not read'} />
                <Figure label="Answered" value={d.replies?.shown && d.replies.rate != null ? `${d.replies.rate}%` : 'Not yet'} sub={d.replies?.shown ? `of messages${d.replies.medianDays != null ? `, in ${d.replies.medianDays} days` : ''}` : d.replies?.why || 'Not read'} />
              </div>
            </Section>
          )}

          {/* ── PRODUCTS ─────────────────────────────────────────────────── */}
          {!d?.pub && pubNote && (
            <Section title="Its products on TRYBE">
              <p className="text-[13px] rounded-2xl p-4 inline-flex items-center gap-1.5" style={{ ...ui.card, ...ui.soft }}>{pubRead === 'reading' && <Loader2 size={13} className="animate-spin" />}{pubNote}</p>
            </Section>
          )}
          {d?.pub && (
            <Section title="Its products on TRYBE" aside={d.pub.read ? `${d.pub.products.filter((p) => p.samples).length} of ${d.pub.products.length} take sample requests` : undefined}>
              {pubNote && <p className="text-[12px] inline-flex items-center gap-1.5" style={ui.soft}>{pubRead === 'reading' && <Loader2 size={12} className="animate-spin" />}{pubNote}</p>}
              {d.pub.read && d.pub.products.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {d.pub.products.slice(0, 9).map((p) => (
                    <div key={p.name} className="rounded-2xl overflow-hidden flex flex-col" style={ui.card}>
                      <div className="aspect-square flex items-center justify-center" style={{ background: '#fff' }}>
                        {p.image ? <img src={p.image} alt="" loading="lazy" className="w-full h-full object-contain" /> : <Package size={28} style={{ color: '#9AA9AB' }} />}
                      </div>
                      <div className="p-3 flex flex-col gap-1.5">
                        <span className="text-[12.5px] font-semibold leading-snug line-clamp-2" style={ui.text}>{p.name}</span>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {p.price && <span className="text-[12px] font-semibold" style={{ ...ui.num, ...ui.mid }}>{p.price}</span>}
                          <Tag tone={p.samples ? 'good' : 'bad'}>{p.samples ? 'Samples open' : 'No samples'}</Tag>
                          {p.featured && <Tag tone="accent">Featured</Tag>}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : <p className="text-[13px] rounded-2xl p-4" style={{ ...ui.card, ...ui.soft }}>{d.pub.error || 'It lists no products on TRYBE.'}{site?.products.length ? ' What it sells on its own website is under About it, at the top.' : ''}</p>}
              {d.pub.read && d.pub.products.length > 9 && <p className="text-[12px]" style={ui.soft}>And {d.pub.products.length - 9} more on TRYBE.</p>}
            </Section>
          )}

          {/* ── TOP SELLERS FOR IT ON TRYBE (Seb, 2026-12-21): its leaderboard,
              read just now through SCOUT, with the product each top seller
              sells most. Places and products only: TRYBE sends no sales. ── */}
          {(listing || d) && <TrybeTopSellers brandId={brandId} name={title} canRead={canDetails} isAdmin={isAdmin} />}

          {/* ── ON THE BOARD (Seb, 2026-11-16, after TrybeDaily's brand drawer):
              its days in TRYBE's Top 100 from the days MVP saved, one square a
              saved day. A day not saved is not a square, never "out". ──── */}
          {d && <OnTheBoard ob={d.onBoard} name={title} top={d.top} />}

          {/* ── TOP 100 VIDEOS ───────────────────────────────────────────── */}
          {d && d.top.length > 0 && (
            <Section title="Its videos in TRYBE&rsquo;s Top 100" aside="The openings that made its best ads">
              <div className="flex flex-col gap-2">
                {d.top.slice(0, 6).map((t) => (
                  <div key={t.id} className="rounded-2xl p-3 flex items-center gap-3" style={ui.card}>
                    <div className="w-[54px] h-[72px] rounded-lg overflow-hidden shrink-0 flex items-center justify-center" style={{ background: 'var(--surface-2)' }}>
                      {t.thumbnail ? <img src={t.thumbnail} alt="" loading="lazy" className="w-full h-full object-cover" /> : <PlayCircle size={20} style={ui.soft} />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[11.5px] font-semibold" style={ui.soft}>
                        {t.rank && <span style={{ ...ui.num, color: 'var(--text)' }}>#{t.rank}</span>}
                        {t.creator && <span>{t.creator}</span>}
                        {t.seconds && <span>{t.seconds}s</span>}
                      </div>
                      <p className="text-[13.5px] mt-0.5 leading-snug" style={ui.text}>{t.hook ? `“${t.hook}”` : 'Its words were not read.'}</p>
                      {(() => { const c = d.onBoard?.brand?.clips?.find((x) => x.id === t.id); return c ? <p className="text-[11.5px] mt-1" style={ui.soft}>{clipWords(c)}</p> : null })()}
                    </div>
                    {t.video && <a href={t.video} target="_blank" rel="noopener noreferrer" className="text-[12px] font-semibold shrink-0 hover:underline" style={{ color: ui.accentText }}>Watch on TRYBE</a>}
                  </div>
                ))}
              </div>
            </Section>
          )}

          {/* ── YOUR SAMPLES FROM IT ─────────────────────────────────────── */}
          {d && d.you.samples.length > 0 && (
            <Section title="Your samples from it">
              <div className="flex flex-col gap-2">
                {d.you.samples.map((s, i) => (
                  <div key={i} className="rounded-xl px-4 py-3 flex items-center justify-between gap-3 flex-wrap" style={ui.card}>
                    <span className="text-[13px] font-semibold" style={ui.text}>{s.product || 'A product'}</span>
                    <span className="flex gap-1.5 flex-wrap">
                      <Tag tone={s.receivedAt ? 'good' : 'warn'}>{s.receivedAt ? `Arrived ${day(s.receivedAt)}` : `Asked ${day(s.requestedAt)}`}</Tag>
                      {s.filmedAt && <Tag tone="good">Filmed</Tag>}
                      {s.submittedAt && <Tag tone="good">Sent to the brand</Tag>}
                    </span>
                  </div>
                ))}
              </div>
            </Section>
          )}

          {/* ── WHAT HAPPENED ────────────────────────────────────────────── */}
          {d && (
            <Section title="What happened to it on TRYBE" aside={<span className="inline-flex items-center gap-1"><History size={12} /> From MVP&rsquo;s daily copy of TRYBE</span>}>
              {d.timeline.length ? (
                <ol className="rounded-2xl p-2" style={ui.card}>
                  {d.timeline.slice(0, 12).map((t, i) => (
                    <li key={i} className="flex items-start gap-3 px-3 py-2.5" style={{ borderTop: i ? '1px solid var(--border)' : undefined }}>
                      <span className="text-[12px] w-16 shrink-0 pt-px" style={{ ...ui.soft, ...ui.num }}>{day(t.at)}</span>
                      <span className="min-w-0">
                        <span className="text-[11px] font-bold uppercase block" style={{ ...ui.soft, letterSpacing: '0.06em' }}>{CHANGE_WORDS[t.kind]}</span>
                        <span className="text-[13px]" style={ui.text}>{t.line}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              ) : <p className="text-[13px] rounded-2xl p-4" style={{ ...ui.card, ...ui.soft }}>Nothing has changed for it since MVP first saw it{d.brand?.firstSeen ? ` on ${day(d.brand.firstSeen)}` : ''}.</p>}
            </Section>
          )}

          {/* ── SIMILAR BRANDS ───────────────────────────────────────────── */}
          {d?.similar && d.similar.length > 0 && (
            <Section title="Brands like it" aside="Still on TRYBE, in its categories, the biggest Meta advertisers first">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {d.similar.map((x) => (
                  <div key={x.brand_id} className="rounded-xl px-3.5 py-3 flex items-center gap-3" style={ui.card}>
                    <Logo src={null} name={x.name} website={x.website} small />
                    <div className="min-w-0 flex-1">
                      <BrandName id={x.brand_id} name={x.name} className="text-[13.5px] font-semibold block truncate" style={ui.text} />
                      <span className="text-[11.5px] block truncate" style={ui.soft}>{[x.category, x.pay].filter(Boolean).join(' \u00b7 ') || 'No pay shown'}</span>
                    </div>
                    <span className="text-right shrink-0">
                      {x.metaAds != null && <span className="text-[12.5px] font-bold block" style={{ ...ui.num, ...ui.text }}>{x.metaAds.toLocaleString('en-US')} ads</span>}
                      {x.rating != null && <span className="text-[11px] block" style={ui.soft}>{x.rating.toFixed(1)} &#9733;</span>}
                    </span>
                  </div>
                ))}
              </div>
            </Section>
          )}

        </div>
      </div>
    </div>,
    document.body,
  )
}

/** The brand's logo from TRYBE, its website's icon, or its first letter. */
function Logo({ src, name, website, small = false }: { src: string | null; name: string; website: string | null; small?: boolean }) {
  const [bad, setBad] = useState(0)
  let host = ''
  try { host = website ? new URL(/^https?:/i.test(website) ? website : `https://${website}`).hostname : '' } catch { host = '' }
  const tries = [src, host ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128` : null].filter(Boolean) as string[]
  const url = tries[bad]
  const box = small ? 'w-9 h-9 rounded-lg shrink-0' : 'w-14 h-14 sm:w-16 sm:h-16 rounded-2xl shrink-0'
  if (!url) return <span className={`${box} flex items-center justify-center ${small ? 'text-[15px]' : 'text-[24px]'} font-bold`} style={{ background: 'rgb(var(--brand-rgb) / 0.12)', color: 'var(--accent-text, var(--accent))', ...ui.num }} aria-hidden="true">{(name.trim()[0] || '?').toUpperCase()}</span>
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="" onError={() => setBad((n) => n + 1)} className={`${box} object-contain p-1.5`} style={{ background: '#fff', border: '1px solid var(--border)' }} />
}

/** ON THE BOARD: days in, #1 days, best and average place, longest run, and
 *  the saved days as squares, darker for a higher place. */
/** "In 9 saved days, Nov 3 to Nov 16, best #14, #20 today". */
function clipWords(c: BoardClip): string {
  const dayOf = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  const span = c.first === c.last ? `on ${dayOf(c.first)}` : `${dayOf(c.first)} to ${dayOf(c.last)}`
  return `In ${c.days} saved day${c.days === 1 ? '' : 's'}, ${span}${c.best != null ? `, best #${c.best}` : ''}${c.today != null ? `, #${c.today} today` : ''}`
}

function OnTheBoard({ ob, name, top }: { ob: DossierRead['onBoard']; name: string; top: DossierRead['top'] }) {
  const dayOf = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  if (ob === undefined) return null
  if (ob === null) return <Section title="On TRYBE&rsquo;s Top 100"><p className="text-[13px] rounded-2xl p-4" style={{ ...ui.card, ...ui.soft }}>MVP could not read the days it saved of the Top 100. Close this page and open it again.</p></Section>
  const saved = ob.days.length
  if (!saved) return <Section title="On TRYBE&rsquo;s Top 100"><p className="text-[13px] rounded-2xl p-4" style={{ ...ui.card, ...ui.soft }}>MVP has not saved a day of TRYBE&rsquo;s Top 100 yet.</p></Section>
  const b = ob.brand
  const since = `${saved} saved day${saved === 1 ? '' : 's'} since ${dayOf(ob.days[0])}${ob.notSaved ? `, ${ob.notSaved} not saved` : ''}`
  if (!b) return <Section title="On TRYBE&rsquo;s Top 100" aside={since}><p className="text-[13px] rounded-2xl p-4" style={{ ...ui.card, ...ui.soft }}>{name} was not in TRYBE&rsquo;s Top 100 on any of the {saved} days MVP saved.</p></Section>
  const shade = (p: number | null) => (inTop(p) ? `rgb(var(--brand-rgb) / ${(0.18 + 0.82 * (pointsFor(p) / 100)).toFixed(2)})` : 'var(--surface-2)')
  return (
    <Section title="On TRYBE&rsquo;s Top 100" aside={since}>
      <div className="rounded-2xl p-5 flex flex-col gap-4" style={ui.card}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13.5px] font-semibold" style={ui.text}>{inTop(b.today) ? `#${b.today} today` : 'Not in it today'}</span>
          {(b.move != null || b.kind === 'new') && <Tag tone={b.kind === 'new' ? 'accent' : (b.move ?? 0) > 0 ? 'good' : (b.move ?? 0) < 0 ? 'bad' : 'plain'}>{moveWords(b)} this week{b.kind !== 'new' && b.then != null ? ` (${placesWords(b)})` : ''}</Tag>}
          {b.back && <Tag tone="warn" title={`Out of the Top 100 for ${b.gap} saved days, then back in this week`}>Back after a gap</Tag>}
          <span className="text-[12.5px] ml-auto" style={ui.soft}>Score {b.score.toFixed(1)} of 100</span>
        </div>
        <div className="grid grid-cols-3 gap-x-6 gap-y-5">
          <Figure label="Days in" value={`${b.daysIn}/${saved}`} sub="Saved days in the Top 100" />
          <Figure label="#1 days" value={String(b.ones)} sub={b.ones ? 'At the very top' : 'Never #1 on a saved day'} />
          <Figure label="Best place" value={b.best != null ? `#${b.best}` : 'None'} sub={b.lastIn ? `Last in it ${dayOf(b.lastIn)}` : undefined} />
          <Figure label="Average place" value={b.avg != null ? `#${b.avg}` : 'None'} sub="On the days it was in" />
          <Figure label="Longest run" value={`${b.run} day${b.run === 1 ? '' : 's'}`} sub={b.runNow ? `In it ${b.runNow} day${b.runNow === 1 ? '' : 's'} running now` : 'Saved days in a row'} />
          <Figure label="Videos in it" value={String(b.videos)} sub={b.top10 ? `${b.top10} in the top 10` : `On ${dayOf(ob.latest || ob.days[saved - 1])}`} />
        </div>
        <div>
          <div className="grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${saved}, minmax(0, 1fr))` }} role="img" aria-label={`${name}: in TRYBE's Top 100 on ${b.daysIn} of ${saved} saved days`}>
            {b.places.map((p, i) => <span key={ob.days[i]} title={`${dayOf(ob.days[i])}: ${inTop(p) ? `#${p}` : p != null ? `#${p}, past the Top 100` : 'not in the Top 100'}`} className="aspect-square rounded-[3px]" style={{ background: shade(p) }} />)}
          </div>
          <div className="flex justify-between mt-1 text-[11px]" style={ui.soft}><span>{dayOf(ob.days[0])}</span><span>Darker is a higher place</span><span>{dayOf(ob.days[saved - 1])}</span></div>
        </div>
        {/* ITS VIDEOS, DAY BY DAY (Seb, 2026-11-16: "start saving each video"):
            only from the days MVP kept each video, and said so. A video whose
            words MVP has shows them in Its videos in TRYBE's Top 100. */}
        <div className="pt-3 border-t flex flex-col gap-1.5" style={{ borderColor: 'var(--border)' }}>
          <span className="text-[11px] font-semibold uppercase" style={{ ...ui.soft, letterSpacing: '0.07em' }}>Its videos, day by day</span>
          {!ob.clipDays ? (
            <p className="text-[12.5px]" style={ui.soft}>MVP keeps each video in the Top 100 from the next daily read on. Then each of its videos shows how many days it was in, and when.</p>
          ) : !b.clips?.length ? (
            <p className="text-[12.5px]" style={ui.soft}>None of its videos was in the Top 100 on the {ob.clipDays} day{ob.clipDays === 1 ? '' : 's'} MVP kept each video{ob.clipsSince ? `, since ${dayOf(ob.clipsSince)}` : ''}.</p>
          ) : (<>
            <p className="text-[12.5px]" style={ui.soft}>{b.clips.length} of its videos on the {ob.clipDays} day{ob.clipDays === 1 ? '' : 's'} MVP kept each video{ob.clipsSince ? `, since ${dayOf(ob.clipsSince)}` : ''}:</p>
            <ul className="flex flex-col gap-1">
              {b.clips.slice(0, 8).map((c, i) => {
                const known = top.find((t) => t.id === c.id)
                return (
                  <li key={c.id} className="text-[12.5px] leading-snug" style={ui.text}>
                    <span className="font-semibold">{known?.hook ? `“${known.hook.length > 70 ? `${known.hook.slice(0, 70).replace(/\s+\S*$/, '')}...` : known.hook}”` : `Video ${i + 1}`}</span>
                    <span style={ui.soft}> · {clipWords(c)}</span>
                  </li>
                )
              })}
            </ul>
          </>)}
        </div>
      </div>
    </Section>
  )
}
