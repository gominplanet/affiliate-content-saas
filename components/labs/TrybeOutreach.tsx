'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE Outreach (Pro, in Find products since 2026-10-08). Seb's flow, 2026-10-06:
//   1. Write the core message: the idea of what goes out. Line breaks are kept.
//   2. Pick categories and keywords. SCOUT searches TRYBE for the keywords and
//      presses the categories as TRYBE's own filters; MVP reads each brand's
//      TRYBE profile and website and judges whether it fits. "Not just blindly
//      message all brands."
//   3. The brands that fit are listed, best first, with why. Tick and draft.
//   Ready to send, its own tab: every day, when this page is opened, MVP and
//   SCOUT find up to 20 new brands that fit and draft them. You skim and press
//   Send all; SCOUT presses Request to Join for each, spaced out (lib/
//   trybe-outreach nextGapMs: 10 seconds in a short run, else 45 to 120).
//
// What each row shows is what happened: "Sent" only when SCOUT saw TRYBE close
// the request box, "Not confirmed" when Send Request was pressed and TRYBE did
// not show it closing, "Already requested" when TRYBE itself said so. Every
// step of a send run is written in the run log, so a run that could not start
// says why instead of looking like nothing happened.

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffectiveTier } from '@/lib/useEffectiveTier'
import { toast } from 'sonner'
import { Loader2, Lock, Search, Sparkles, Send, Square, ExternalLink, Check, AlertTriangle, Globe, Star, RotateCcw, X, Trash2, Tag,
  Dumbbell, Shirt, House, UtensilsCrossed, Baby, PawPrint, Gem, Cpu, Tent, Plane, BookOpen, Church, Palette, SprayCan, Moon, Pill, HeartPulse,
  ScanSearch, ShoppingBag, Users, Scissors, Droplet, Coffee, Leaf, Wand2, MessageCircle, Pencil, ChevronUp, Bell, Lightbulb, CalendarDays, Inbox, ArrowRight, Clapperboard, UploadCloud, BarChart3, Rocket, Trophy, ListChecks, LayoutDashboard, SlidersHorizontal, Puzzle, CalendarClock, Smartphone, Film, Mail, Radar, MessageSquareText, Handshake, Video, Package, type LucideIcon } from 'lucide-react'
import { nameKey, trybeSearchPath, brandsNamed, TRYBE_SEARCH_PARAMS } from '@/lib/trybe-name-lookup'
import { TOP100, META_ROUND, META_ROUNDS_MAX } from '@/lib/trybe-top100'
import { ensureTrybeTab, requestTrybeTab, requestTrybeTabOpen, requestTrybeMorning, type TrybeMorning, requestTrybeApi, requestTrybeAccess, requestTrybeScan, requestTrybeSend, requestTrybeHarvest, requestTrybeRun, requestTrybeRunStatus, requestTrybeRunStop, type TrybeScanPass, type TrybeRun } from '@/lib/extension-frame'
import { readMetaAds, readMetaAdsAll, metaAdsWords, metaBrandOf, type MetaAdsRun } from '@/components/labs/metaAdsRead'
import TrybeTabGate from '@/components/labs/TrybeTabGate'
import TrybeStarBrands from '@/components/labs/TrybeStarBrands'
import TrybeTikTokMatch from '@/components/labs/TrybeTikTokMatch'
import TrybeAmazonMatch from '@/components/labs/TrybeAmazonMatch'
import TrybeTopBoard from '@/components/labs/TrybeTopBoard'
import TrybeDailyBrands from '@/components/labs/TrybeDailyBrands'
import { FREE_TABS, FREE_DAILY_SENDS, FREE_SCRIPTS_MONTHLY, FREE_BRAND_SCRIPTS, SCRIPTS_PER_SET } from '@/lib/trybe-free'
import { TRYBE_PLAN_NAME, PAID_BRAND_SCRIPTS, PAID_REPLY_READS_MONTHLY, TRYBE_TRIAL_HOLDS, TRYBE_TRIAL_DAYS, TRYBE_PLAN_LIVE, PLUS_TABS, plusAllowances, plusPreviewAllowances } from '@/lib/trybe-plan'
import { getViewAsFrame } from '@/lib/view-as'
import { PLUS_OFFERED, PLUS_TOPBAR_LINE, lockOfTab, capCompare, capPlusLine } from '@/lib/trybe-upsell'
import { PlusLocked, PlusCapNote, SeePlus } from '@/components/trybe/PlusNudge'
import VideoKitButton from '@/components/trybe/VideoKitButton'
import { NEW_HERE_KEY, parseNewHere, visitNewHere, newHereShows, dayKey } from '@/lib/trybe-new-here'
import { readDailySearch, sweetSpot, sweetWords, type DailySearch } from '@/lib/trybe-daily'
import { TRYBE_OPEN_URL, TRYBE_NOT_OPEN, TRYBE_NOT_OPEN_WORDS, trybeTabWords, type TrybeTabState } from '@/lib/trybe-tab'
import { nextGapMs, prefsKey, notFitNow, CATEGORY_SUGGESTIONS, DAILY_FIND, SCAN_READ, SHORT_RUN_UNDER, SHORT_GAP_MS, MAX_DAILY_CAP } from '@/lib/trybe-outreach'
import TrybeInbox, { fetchTrybeInbox, lastIsMine, readConversation, listOf as chatListOf, type Conversation } from '@/components/labs/TrybeInbox'
import { CHAT_PAGE, CHAT_PAGES_MAX } from '@/lib/trybe-inbox-search'
import { reportTrybeInbox, inboxSnapshot, reportTrybeInvites, invitesSnapshot, whoWrote } from '@/lib/trybe-alerts'
import type { InviteDetailsRead } from '@/lib/trybe-invite-detail'
import { TRYBE_INVITES_INBOX_PATH, readInboxInvites } from '@/lib/trybe-invites-inbox'
import { readCatalogsThroughScout, catalogRunWords, CATALOG_ROUND, CATALOG_ROUNDS_MAX } from '@/lib/trybe-public'
import { acceptInvite, declineInvite } from '@/lib/trybe-invite-accept'
import { useTrybeAlerts } from '@/components/layout/useTrybeAlerts'
import { readDiscoveryPage, requestState, acceptRate, type BrandFlags, type RequestState } from '@/lib/trybe-invites'
import TrybeLink from '@/components/labs/TrybeLink'
import { SCOUT_TRYBE_ACCEPT_MIN_VERSION, SCOUT_TRYBE_DECLINE_MIN_VERSION, SCOUT_TRYBE_PUBLIC_MIN_VERSION, SCOUT_TRYBE_OWN_TAB_MIN_VERSION, SCOUT_TRYBE_TAB_OPEN_MIN_VERSION, SCOUT_TRYBE_FIND_MIN_VERSION, SCOUT_TRYBE_HARVEST_MIN_VERSION, SCOUT_TRYBE_BACKGROUND_SEND_MIN_VERSION, SCOUT_TRYBE_RUNNER_MIN_VERSION, SCOUT_TRYBE_HIDDEN_SEND_MIN_VERSION, SCOUT_TRYBE_INBOX_MIN_VERSION, SCOUT_TRYBE_OPEN_BRAND_MIN_VERSION, SCOUT_TRYBE_PLAYBOOK_MIN_VERSION, SCOUT_TRYBE_MYBRANDS_MIN_VERSION, SCOUT_TRYBE_MORNING_MIN_VERSION, SCOUT_STORE_LISTING_URL, scoutAtLeast } from '@/lib/scout-version'
import { META_ADS_FRESH_MS, TOP100_FRESH_MS, type PickReason, type MetaTrust } from '@/lib/trybe-pick'
import type { AdMomentum } from '@/lib/trybe-momentum'
import { type AfterState } from '@/lib/trybe-playbook'
import TrybeAfterAccept, { type AfterBrand } from '@/components/labs/TrybeAfterAccept'
import TrybeMyBrands from '@/components/labs/TrybeMyBrands'
import TrybeUpload, { type UploadPreset } from '@/components/labs/TrybeUpload'
import { collectTop100 } from '@/components/labs/trybe-collect'
import TrybeWeek from '@/components/labs/TrybeWeek'
import TrybeDeadlines from '@/components/labs/TrybeDeadlines'
import TrybeSamples from '@/components/labs/TrybeSamples'
import { sampleCounts } from '@/lib/trybe-samples-page'
import TrybeCurrentEdits from '@/components/labs/TrybeCurrentEdits'
import TrybeEditedVideos from '@/components/labs/TrybeEditedVideos'
import TrybeChanges, { fetchChanges, changesParts, type ChangesRead } from '@/components/labs/TrybeChanges'
import { readJoinedBrandIds } from '@/lib/trybe-joined'
import TrybeAdsStrip from '@/components/labs/TrybeAdsStrip'
import { type PeekActions } from '@/components/labs/TrybeBrandPeek'
import { RowAction } from '@/components/labs/TrybeRowAction'
import TrybeDossier from '@/components/labs/TrybeDossier'
import TrybeHome from '@/components/labs/TrybeHome'
import TrybeBrandMemory from '@/components/labs/TrybeBrandMemory'
import TrybeInvites from '@/components/labs/TrybeInvites'
import TrybeBestNew from '@/components/labs/TrybeBestNew'
import TrybeCoreBrands from '@/components/labs/TrybeCoreBrands'
import TrybeSalesByBrand from '@/components/labs/TrybeSalesByBrand'
import TrybeForYou from '@/components/labs/TrybeForYou'
import TrybeNav, { pageLabelV3, pageColorV3, pageJobV3, PAGE_TOP_ID, navGroups } from '@/components/labs/TrybeNav'
import { useTrybeFrame, useTrybePlanSlot } from '@/components/layout/TrybeFrame'
import { useTrybeInvites } from '@/components/layout/useTrybeInvites'
import { TRYBE_FULL_PAGE_KEY } from '@/lib/trybe-phone'
import type { ClaimProof, RetainerRead } from '@/lib/trybe-evidence'
import TrybeBrandTable from '@/components/labs/TrybeBrandTable'
import { morningWords, autoRunWords, type AutoRunRecord } from '@/lib/trybe-morning'
import { plainServerError, isPassingTrouble, PASSING_WAITS_MS } from '@/lib/upstream-words'
import { listenReasonsSaid } from '@/lib/listen-why'
import { APP, AppChip, SWEET, SweetChip, TestChip, PAY_BASIS, payBasisOf, payBasisTitle, PayBasisKey } from '@/components/labs/trybe-ui'
import { testCallOf } from '@/lib/trybe-test-call'
import { DossierCtx, BrandName } from '@/components/labs/trybe-dossier-context'
import TrybeWorking from '@/components/labs/TrybeWorking'
import TrybeCreate from '@/components/labs/TrybeCreate'
import TrybeStudio from '@/components/labs/TrybeStudio'
import TrybeStage from '@/components/labs/TrybeStage'
import TrybeChallenges from '@/components/labs/TrybeChallenges'
import TrybeAds from '@/components/labs/TrybeAds'
import TrybeAdWatch from '@/components/labs/TrybeAdWatch'
import TrybeAttribution from '@/components/labs/TrybeAttribution'
import TrybeSubmissions from '@/components/labs/TrybeSubmissions'
import TrybeRetainers from '@/components/labs/TrybeRetainers'
import TrybeRetainersPage from '@/components/labs/TrybeRetainersPage'
import TrybeIntroVideo from '@/components/labs/TrybeIntroVideo'
import TrybeSampleGuard from '@/components/labs/TrybeSampleGuard'
import { readScript, readBrandStats } from '@/lib/trybe-mybrands'
import { FinderToolbar, FinderSidebar, FinderStanding, panelFiltersOn, CountedByChip, AdsChip, ApprovalChip, RepliesChip, RetainerBadge, FilmedChip, BrandProof, FinderFilterNote, FinderPriorities, FinderPresets, PopularityChips, RatingChip, MomentumChip, BrandExtras, StarButton, PassButton, AmazonLine, PayChip, RoomPayChip, SpendChip, SpendNote, NewChip, StaticsChip, SellsChip, VerdictChip, ReviewChip, PaidOutChip, TikTokShopChip, CompareButton, BrandMark, NO_FILTERS, filtersOn, type LiveAmazon, type LivePayEst } from '@/components/labs/TrybeFinderControls'
import TrybeCompare from '@/components/labs/TrybeCompare'
import { COMPARE_MAX } from '@/lib/trybe-compare'
import { useTrybeAmazon } from '@/components/labs/useTrybeAmazon'
import { readVoice } from '@/components/labs/useTrybeVoice'
import { DEFAULT_PRIORITIES, adLibraryUrl, type Priorities } from '@/lib/trybe-pick'
import { type FinderFilters, type FilterId, type DirStats, type CrowdRead, type SpendRead, type RoomPayRead } from '@/lib/trybe-finder'
import type { SellsRead } from '@/lib/trybe-sells'
import { useTourPlace, TourButton } from '@/components/tour/TourHost'
import { standingOf, noNewRequest, standingGaps, type StandingSources } from '@/lib/trybe-standing'
import StandingBadges, { blockedWhy } from '@/components/labs/StandingBadges'
import VideoEditingOff from '@/components/ui/VideoEditingOff'
import { VIDEO_EDITING_OFF } from '@/lib/video-editing'

/** A website link names where it goes: its address, not "Website". */
const siteName = (url: string) => { try { return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, '') } catch { return 'Their website' } }

const PURPLE = 'var(--accent)'
/** Where to join TRYBE, free (MVP's referral link). */
const TRYBE_JOIN_URL = 'https://jointrybe.com/r/HTLEJE47'
const GREEN = '#16A34A'
const AMBER = '#B45309'
const RED = '#DC2626'

interface Brand {
  brand_id: string
  name: string
  /** When its message was written (Ready to send's "earlier core message" mark). */
  drafted_at?: string | null
  categories: string[] | null
  website: string | null
  about: string | null
  pay_text: string | null
  rating: number | null
  reviews: number | null
  creator_earnings: string | null
  total_creators: number | null
  trybe_score: number | null
  site_summary: string | null
  site_products: string[] | null
  site_error: string | null
  status: 'new' | 'not_fit' | 'drafted' | 'sending' | 'sent' | 'failed' | 'skipped' | 'already' | 'removed'
  draft: string | null
  sent_at: string | null
  send_started_at: string | null
  error: string | null
  worked_with: boolean
  /** When MVP's last whole read of TRYBE's list missed this brand (failed and
   *  queued brands only). Null while TRYBE still lists it. */
  left_trybe_at?: string | null
  fit_score?: number | null
  fit_reason?: string | null
  fit_prefs?: string | null
  /** When MVP first saw this brand's TRYBE conversation (migration 419). */
  replied_at?: string | null
  /** After the brand accepted (migration 425). */
  kickoff_draft?: string | null
  kickoff_sent_at?: string | null
  followup_sent_at?: string | null
  video_plan?: AfterBrand['video_plan']
  video_plan_at?: string | null
}

type Access = 'checking' | 'granted' | 'not-granted' | 'no-scout' | 'old' | 'no-answer'
/** MVP's copy of every TRYBE brand (shared), and how complete it is. */
interface Directory { brands: number; listed?: number | null; firstCountAt?: string | null; joinedSinceFirst?: number | null; joinedStillListed?: number | null; withWebsite: number; websitesRead: number; lastCollectedAt: string | null; lastPartial?: { at: string; pages: number | null; totalPages: number | null } | null; categories: string[]; top100?: { at?: string; entries?: number; brands?: number; matched?: number } | null }
/** The whole list is collected again after this long. */
const RECOLLECT_MS = 20 * 3600_000
export type Tab = 'home' | 'create' | 'upload' | 'find' | 'stars' | 'top100' | 'filmed' | 'queue' | 'sent' | 'inbox' | 'analytics' | 'submissions' | 'brands' | 'week' | 'changes' | 'working' | 'studio' | 'deadlines' | 'edits' | 'edited' | 'invites' | 'adwatch' | 'attribution' | 'retainers' | 'amazonMatch' | 'creators' | 'samples'
/** One brand from MVP's copy of TRYBE, as the live list shows it. */
interface LiveBrand {
  brand_id: string; name: string; website: string | null; categories: string[]; about: string | null
  pay_text: string | null; pay_kind?: 'flat' | 'percent' | 'both' | null; trybe_score: number | null; total_creators: number | null; match: number
  /** % of sales (green) or % of ad spend only (red), lib/trybe-pay payHighlight. */
  pay_basis?: 'sales' | 'adSpend' | null
  /** Who counts its sales, from its pay rule on TRYBE (lib/trybe-pay salesCountedBy). */
  counted_by?: 'trybe' | 'platform' | 'both' | null
  first_seen_at?: string | null
  /** Looked up by name, and not seen on TRYBE's list at the last whole collection. */
  not_listed?: boolean
  /** My top 100: its ad spend and samples, in words. */
  proof?: { spend: string[]; samples: string; proven: boolean; app?: boolean } | null
  products: string[]; website_read: boolean
  /** Where it stands on this creator's own list, if it is on it. */
  status: Brand['status'] | null; fit_score: number | null; fit_reason: string | null
  /** Its fit was judged for an earlier search, not the one shown. */
  fit_stale?: boolean
  /** Cole's picks (lib/trybe-pick): the score, why, and how many signals were read. */
  pick?: number; pick_reasons?: PickReason[]; pick_read?: number
  /** Where it stands with you: untouched, requested, joined or passed. */
  standing?: string
  /** More or fewer Meta ads than before, and how long its ads ran (lib/trybe-momentum). */
  momentum?: AdMomentum | null
  meta_ads?: number | null; meta_ads_checked_at?: string | null
  /** The brand on Amazon, TRYBE's own numbers, and the creator's star. */
  amazon?: LiveAmazon | null; stats?: DirStats | null; starred?: boolean
  /** What a video pays (lib/trybe-pay), how crowded, new, and statics. */
  pay_est?: LivePayEst | null; crowd?: CrowdRead | null; spend?: SpendRead | null; room_pay?: RoomPayRead | null; is_new?: boolean; statics?: boolean | null
  /** What it sells (lib/trybe-sells), with why. */
  sells?: SellsRead | null
  /** How fast it decides videos, from MVP members' results. */
  review?: { reviewDays: number | null; slowShare: number | null } | null
  /** Its retainer, and the proof behind "pays creators" and "spends on ads" (lib/trybe-evidence). */
  retainer?: RetainerRead | null
  evidence?: { pays: ClaimProof; ads: ClaimProof } | null
  /** You filmed it on TikTok (Match my TikTok): how sure, in how many videos. */
  filmed?: { sureness: string; videos: number } | null
  /** MVP members' approval rate (0 to 1), and how often it answers their requests. */
  approval?: number | null
  replies?: { rate: number | null; days: number | null } | null
  /** TRYBE's payout range, the range before when it went up lately, TikTok Shop, and the Top 100 (Seb, 2026-10-17). */
  earnings_bucket?: string | null
  tier_up?: { before: string | null; after: string | null; at: string } | null
  tiktok_shop?: boolean | null
  top100_hits?: number | null
  top100_best_rank?: number | null
  /** How known it is (lib/brand-popularity, migration 452), and Meta ads per creator. */
  web_domain?: string | null; web_rank?: number | null; web_rank_was?: number | null; web_rank_days?: number | null; web_rank_checked_at?: string | null
  google_searches?: number | null; google_phrases?: string[] | null; google_checked_at?: string | null
  ads_per_creator?: number | null; ads_per_review?: number | null; meta_fresh?: boolean
  meta_trust?: MetaTrust | null; meta_ads_own?: number | null; meta_ads_sample?: number | null
  /** TRYBE's rating: creators' stars of 5, and how many reviews. */
  review_rating?: number | null; review_count?: number | null
}
// v2 (2026-12-03): each invite now carries its profile and invite ids, for Accept.
const REQUESTS_KEY = 'mvp.trybe.requests.v2'
interface RequestsRead { at: number; complete: boolean; pages: number; flags: Record<string, BrandFlags>; invites: BrandFlags[] }
const REQUEST_WORDS: Record<RequestState, { label: string; color: string; bg: string }> = {
  accepted: { label: 'Accepted', color: GREEN, bg: 'rgba(22,163,74,0.12)' },
  pending: { label: 'Pending', color: AMBER, bg: 'rgba(180,83,9,0.10)' },
  declined: { label: 'Declined or expired', color: RED, bg: 'rgba(220,38,38,0.10)' },
}
type LiveSort = 'match' | 'picks' | 'pay' | 'spend' | 'roomPay' | 'payouts' | 'creators' | 'fit' | 'newest' | 'adsPerCreator' | 'metaCounted'
type PayKind = 'any' | 'flat' | 'percent' | 'both' | 'adspend' | 'perorder' | 'perclick' | 'guaranteed'
/** The pay filter: one kind, several joined with commas ("flat,percent"), or any. */
type LivePay = string
const SORTS: Array<{ id: LiveSort; label: string; says: string }> = [
  // First is the default (Seb, 2026-12-18: "make it the default sort"): the toolbar
  // shows no Sort chip for it, and Clear all comes back to it.
  { id: 'metaCounted', label: 'Meta-counted sales first', says: 'Brands whose sales are counted with Meta\u2019s own numbers first, where views and later buys can count, then brands counting both ways, then Trybe\u2019s own tracking (7-day last click), then brands paying nothing on sales. Best match within each. Read from each brand\u2019s pay rule on TRYBE.' },
  { id: 'match', label: 'Best match', says: 'Best matches first.' },
  { id: 'picks', label: 'Best bets', says: 'Best bets first, ranked by Your priorities: less competition, real ad spend (Meta ads, TRYBE\u2019s Top 100), pay, samples, and brands you already filmed on Amazon.' },
  { id: 'pay', label: 'Highest pay', says: 'Highest pay first: what a video pays (your results, members\u2019 results, or its flat fee and retainer), then % of sales.' },
  { id: 'spend', label: 'Pays creators most', says: 'Most paid to TRYBE creators a month first, estimated: its videos approved in the last 30 days times its pay per video. Brands MVP cannot estimate come after.' },
  { id: 'roomPay', label: 'Room and pay', says: 'Room and paying first, then Paying, filling up, then Crowded but paying, down to Crowded, low pay: how crowded it is with creators, weighed with what a video, a month and all its time on TRYBE pay. Brands MVP cannot judge on both come after.' },
  { id: 'payouts', label: 'Highest total payouts', says: 'Most paid out to creators on TRYBE first, by TRYBE\u2019s own payout range ($200K+, $50K+...), then most creators. Brands TRYBE gives no range for come after.' },
  { id: 'creators', label: 'Fewest creators', says: 'Fewest creators first: less competition for each brand.' },
  { id: 'fit', label: 'Best fit', says: 'Highest AI fit score for this search first. Brands not scored for it come after, then the ones the AI said do not fit it.' },
  { id: 'newest', label: 'Newest', says: 'Newest on TRYBE first, by when MVP first saw each brand.' },
  { id: 'adsPerCreator', label: 'Most ads per creator', says: 'Most Meta ads running for each creator it has first: a big ad budget shared by few creators. While TRYBE gives no creator counts, for each creator review instead. Brands MVP has not counted Meta ads for come after, best rated first. Star brands runs this over all of TRYBE.' },
]
const PAYS: Array<{ id: PayKind; label: string }> = [
  { id: 'any', label: 'Any pay' },
  { id: 'flat', label: 'Flat fee' },
  { id: 'percent', label: '% of sales' },
  { id: 'both', label: '% plus a fee' },
  { id: 'adspend', label: '% of ad spend' },
  { id: 'perorder', label: 'Per order' },
  { id: 'perclick', label: 'Per click' },
  { id: 'guaranteed', label: 'Guaranteed' },
]
const PAY_WORD: Record<PayKind, string> = { any: 'anything', flat: 'a flat fee', percent: 'a % of sales', both: 'a fee and a % of sales together', adspend: 'a % of ad spend', perorder: 'a fee per order', perclick: 'a fee per click', guaranteed: 'a guaranteed retainer' }
const PAY_SAYS: Record<PayKind, string> = {
  any: 'Every brand, whatever it pays.',
  flat: 'Brands that pay a set amount per video first.',
  percent: 'Brands that pay a commission on what your videos sell first.',
  both: 'Brands that pay a flat fee per video and a % of sales together.',
  adspend: 'Brands that pay a % of what they spend running your videos as ads.',
  guaranteed: 'Brands that pay a guaranteed retainer for a set number of videos.',
  perorder: 'Brands that pay a set amount for each order your videos bring.',
  perclick: 'Brands that pay a set amount for each click on the ad running your video, counted from Meta.',
}
/** The pay filter in words: "a flat fee or a % of sales". */
const payWords = (v: LivePay) => String(v || 'any').split(',').map((k) => PAY_WORD[k as PayKind]).filter(Boolean).join(' or ') || PAY_WORD.any
/** On the list in a way that means it is not picked again from the live list. */
const TAKEN: Array<Brand['status']> = ['drafted', 'sending', 'sent', 'already', 'failed']
/** Where a brand in Find brands stands on the creator's list, in words. */
const liveWhere = (b: LiveBrand): string | null => b.status === 'drafted' ? 'Ready to send' : b.status === 'sent' ? 'Sent' : b.status === 'sending' ? 'Sending or not confirmed' : b.status === 'already' ? 'Already requested on TRYBE' : b.status === 'failed' ? 'Last send failed: queue it again in Sent' : b.status === 'skipped' ? 'You skipped it' : b.status === 'removed' ? 'You removed it' : b.status === 'not_fit' ? (b.fit_stale ? 'AI said not a fit for an earlier search' : 'AI said not a fit') : null
/** WHY A BRAND CANNOT BE TICKED, said beside it (Seb, 2026-11-05: "why is it
 *  like this.. i cannot select it?"). A greyed box alone does not say. */
function takenWhy(status: string | null | undefined): string | null {
  switch (status) {
    case 'drafted': return 'A message to this brand is already written and waiting in Ready to send, so it cannot be ticked again here. Send it from here or from Ready to send.'
    case 'sending': return 'A request to this brand is on its way, so it cannot be ticked again.'
    case 'sent': return 'MVP already sent this brand a request from your account, so it cannot be ticked again: MVP never asks a brand twice.'
    case 'already': return 'You had already asked this brand on TRYBE, so MVP will not ask it again.'
    case 'failed': return 'The last send to this brand failed. Queue it again in Sent.'
    default: return null
  }
}
interface LogLine { at: number; name: string; text: string; tone: 'ok' | 'warn' | 'bad' | 'info' }

// The kind of core message MVP recommends (Seb, 2026-10-07): who you are and
// your numbers, what you make and why it helps the brand sell, where to see
// your work. MVP adds the hello to each brand and the sign-off.
const STARTER = `I'm an Amazon Influencer making real-life video reviews that help customers make buying decisions, and your products are right in my wheelhouse.

I'd love to bring your brand into my current catalogue of content, and I'm happy to start with one video so you can see the fit.

You can see my work on my Amazon storefront.`

/** SCOUT's send codes, in words. */
const SEND_WORDS: Record<string, string> = {
  'not-signed-in': 'TRYBE is signed out in this Chrome',
  'brand-not-found': 'SCOUT could not find this brand on TRYBE',
  'message-box-not-found': 'TRYBE did not open the message box',
  'send-button-not-found': 'SCOUT could not find Send Request',
  'message-did-not-take': 'TRYBE did not take the message',
  'send-disabled': 'Send Request stayed greyed out',
  'no-access': 'SCOUT is not allowed on TRYBE',
  'bad-url': 'The brand link is not a TRYBE link',
  'no-message': 'The draft is empty',
  'no-answer-from-page': 'The TRYBE page did not answer',
  'request-button-not-found': 'TRYBE showed the brand but no Request to Join button',
  [TRYBE_NOT_OPEN]: TRYBE_NOT_OPEN_WORDS,
  // SCOUT 1.53.2 sends TRYBE's own request; TRYBE's words follow in brackets.
  'trybe-refused': 'TRYBE turned the request down',
}
const sendWords = (e: string | null | undefined): string => {
  const raw = String(e || '')
  // SCOUT 1.48.0 to 1.50.0 ran it out of sight and would not take the screen
  // for it. From 1.50.1 nothing on TRYBE takes the screen, and Send now tries
  // again hidden with the name typed into TRYBE's search.
  if (raw.startsWith('needs-screen: ')) return `SCOUT could not reach it out of sight (${sendWords(raw.slice(14))}). Press Send now on it to try again`
  const code = raw.split(' (')[0]
  return SEND_WORDS[code] ? raw.replace(code, SEND_WORDS[code]) : raw
}

/** A failed send to a brand that is gone: SCOUT could not find it on TRYBE,
 *  and MVP's last whole read of TRYBE's list did not have it either. Two
 *  signals, so a brand SCOUT merely missed is never called gone. */
function goneFromTrybe(b: Brand): boolean {
  return b.status === 'failed' && !!b.left_trybe_at && /^brand-not-found/.test(String(b.error || '').replace(/^needs-screen: /, ''))
}

function priority(b: Brand): number {
  return (b.worked_with ? 1000 : 0) + (b.fit_score ?? 0) * 2 + (b.trybe_score ?? 0) + (b.pay_text ? Math.min(50, parseFloat((b.pay_text.match(/[\d.]+/) || ['0'])[0]) || 0) : 0)
}

// A gateway's error page is said in words (Seb, 2026-11-10: Meta ads showed a
// Cloudflare 502 page as its reason), and a passing trouble is asked again:
// always for reading this page, for a change only when its caller says asking
// twice does no harm (retry), as Refresh everything's steps do.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function api(body?: Record<string, unknown>, opts: { retry?: boolean; waiting?: (words: string | null) => void; stopped?: () => boolean } = {}): Promise<any> {
  const again = !body || opts.retry === true
  const began = Date.now()
  let offline = false
  // WHAT A DROPPED CONNECTION LOOKED LIKE (Seb's Refresh everything,
  // 2026-12-22: Meta ads, and three steps of the morning run, ended on "Failed
  // to fetch, asked 7 times over 216 seconds"). How long each try took before
  // it failed (at once: no connection at all; seconds in: cut partway), and
  // any wait that ran minutes long (the computer slept, or Chrome paused the tab).
  const tries: number[] = []
  let slept = 0
  for (let n = 0; ; n++) {
    let r: Response | null = null
    let d: Record<string, any> = {} // eslint-disable-line @typescript-eslint/no-explicit-any
    let why = ''
    const t0 = Date.now()
    try {
      r = await fetch('/api/labs/trybe', body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' })
      d = await r.json().catch(() => ({}))
      if (r.ok || d.capped) { if (n) opts.waiting?.(null); return d }
      why = String(d.error || '')
    } catch (e) { why = e instanceof Error ? e.message : 'no answer' }
    // A DROPPED CONNECTION IS WAITED OUT (Seb's Refresh everything,
    // 2026-12-21: the Meta ads step ended on "Failed to fetch", asked five
    // times in about 40 seconds). A computer that slept or lost its Wi-Fi
    // drops every request, so a step that may be asked again waits for the
    // browser to be online (up to 10 minutes) and asks for about two minutes.
    const dropped = !r && droppedWords(why)
    if (dropped) tries.push(Date.now() - t0)
    // A caller that shows the wait and can stop it (Refresh everything) is
    // waited for about 15 minutes: a 10 hour Meta ads run should not end on a
    // few minutes of lost Wi-Fi. Anyone else, about two minutes.
    const waits: readonly number[] = dropped && opts.retry === true ? (opts.waiting && opts.stopped ? DROPPED_WAITS_LONG_MS : DROPPED_WAITS_MS) : PASSING_WAITS_MS
    if (!again || n >= waits.length || !isPassingTrouble(r ? r.status : null, why)) {
      if (n) opts.waiting?.(null)
      // NO ANSWER AT ALL (Seb's Refresh everything, 2026-12-21: "Failed to
      // fetch"): the browser's words say nothing to a person, so they are
      // said plainly, with how often MVP asked, over how long, and whether
      // the browser itself said it was offline.
      const asked = n ? `asked ${n + 1} times over ${Math.max(1, Math.round((Date.now() - began) / 1000))} seconds` : ''
      if (dropped) throw new Error(`The connection to MVP\u2019s server dropped before it answered (${why}${asked ? `, ${asked}` : ''}${triesWords(tries)}${offline ? '; this browser said it was offline' : ''}${slept ? `; this computer was asleep, or Chrome paused this tab, for about ${Math.max(1, Math.round(slept / 60_000))} minute${Math.round(slept / 60_000) > 1 ? 's' : ''} of that` : ''}).`)
      throw new Error(`${why ? plainServerError(why, r?.status) : `Request failed (${r ? r.status : 'no answer'})`}${asked ? ` MVP ${asked}.` : ''}`)
    }
    if (dropped) opts.waiting?.(`the connection dropped (${why}), so MVP asks again: ${n + 1} ${n ? 'tries' : 'try'} over ${Math.max(1, Math.round((Date.now() - began) / 1000))} seconds so far.`)
    if (dropped && browserOffline()) { offline = true; await backOnline(OFFLINE_WAIT_MS) }
    // Waited a second at a time, so Stop is heard during a long wait.
    const w0 = Date.now()
    while (Date.now() - w0 < waits[n]) {
      if (opts.stopped?.()) throw new Error(API_STOPPED)
      await new Promise((res) => setTimeout(res, Math.min(1000, waits[n])))
    }
    const over = Date.now() - w0 - waits[n]
    if (over > 120_000) slept += over
  }
}

/** Thrown when Stop is pressed while MVP waits out a dropped connection. */
const API_STOPPED = 'Stopped while waiting for MVP\u2019s server.'

/** "; each try failed after about 14 seconds" (or "at once"): what the
 *  dropped tries looked like, from two of them on. */
function triesWords(tries: number[]): string {
  if (tries.length < 2) return ''
  const avg = tries.reduce((a, b) => a + b, 0) / tries.length / 1000
  return avg < 2 ? '; each try failed at once' : `; each try failed after about ${Math.round(avg)} seconds`
}

/** How long to wait before each try again of a request that got no answer
 *  at all, for a step that may be asked again: about two minutes in all. */
const DROPPED_WAITS_MS = [2000, 5000, 10000, 20000, 30000, 60000] as const
/** The same for a caller that shows the wait and can stop it: then once a
 *  minute, about 15 minutes in all. */
const DROPPED_WAITS_LONG_MS: readonly number[] = [...DROPPED_WAITS_MS, ...Array.from({ length: 12 }, () => 60_000)]
/** The longest MVP waits for an offline browser to come back. */
const OFFLINE_WAIT_MS = 10 * 60_000

function browserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

/** Resolves when the browser is online again, or after `maxMs`. */
function backOnline(maxMs: number): Promise<void> {
  if (!browserOffline() || typeof window === 'undefined') return Promise.resolve()
  return new Promise((res) => {
    const done = () => { clearTimeout(t); window.removeEventListener('online', done); res() }
    const t = setTimeout(done, maxMs)
    window.addEventListener('online', done)
  })
}

/** The browser's own words for a request that got no answer at all. */
function droppedWords(why: string): boolean {
  return /failed to fetch|networkerror|load failed|network request failed|network error/i.test(why)
}

function passWords(p: TrybeScanPass): string {
  if (p.kind === 'list') return `Discover list: ${p.listed} listed, ${p.read} new read`
  const what = p.kind === 'search' ? `Search "${p.term}"` : `Category "${p.term}"`
  if (!p.applied) return p.kind === 'search' ? `${what}: TRYBE's search box was not found` : `${what}: TRYBE shows no filter by that name`
  return `${what}: ${p.listed} listed, ${p.read} new read`
}

/** Keywords offered to try, one click each. */
const KEYWORD_EXAMPLES = ['golf', 'bible journaling', 'dog toys', 'camping gear', 'coffee', 'kids crafts']
/** Find notes that only describe MVP's copy of TRYBE (counts, where it came
 *  from) and go to the admin only. Every other note, a problem above all, is
 *  shown to everyone: a find that failed must never look like a quiet one. */
const ADMIN_NOTE = /^(SCOUT collected |Using MVP's copy|The TRYBE list carried no websites)/
/** A fit score this high or more is a strong fit (Tick Fit 80+). */
const FIT_STRONG = 80
/** Niches shown before "Show all". */
const NICHES_SHOWN = 12

/** A picture for a TRYBE niche, from its name. Anything unknown gets a tag. */
function nicheIcon(name: string): LucideIcon {
  const n = name.toLowerCase()
  const rules: Array<[RegExp, LucideIcon]> = [
    [/skin/, Droplet], [/hair/, Scissors], [/makeup|cosmetic|beauty device/, Wand2], [/beauty|groom|personal care|hygiene/, Sparkles],
    [/supplement|nutrition|vitamin/, Pill], [/fitness|gym|weight|sport/, Dumbbell], [/health|wellness/, HeartPulse],
    [/food|beverage|drink|coffee|snack/, Coffee], [/kitchen|dining|cook/, UtensilsCrossed], [/home|decor|living|furniture/, House],
    [/fashion|apparel|cloth/, Shirt], [/jewel|accessor/, Gem], [/tech|gadget|electronic|app/, Cpu], [/baby|kid|child|parent/, Baby],
    [/pet|dog|cat/, PawPrint], [/outdoor|camp|hik/, Tent], [/travel/, Plane], [/book|education|learn/, BookOpen],
    [/faith|bible|christian|church/, Church], [/craft|hobby|art/, Palette], [/clean/, SprayCan], [/sleep/, Moon], [/eco|garden|plant|natural/, Leaf],
  ]
  return rules.find(([re]) => re.test(n))?.[1] || Tag
}

/** A brand's TRYBE conversation, matched by its whole name: TRYBE names a
 *  brand's chat after the brand ("NOBL", "HiStrips Team (DM)"). Only the whole
 *  name counts, and never a group: "Audien Creator Vault" is a community of
 *  400 creators, not Audien replying. The latest one wins. */
function convoFor(brand: string, convos: Conversation[]): Conversation | null {
  const n = (t: string) => t.toLowerCase().replace(/\(dm\)/g, ' ').replace(/[^a-z0-9()]+/g, ' ').replace(/\b(team|official)\b/g, ' ').replace(/\s+/g, ' ').trim()
  const b = n(brand)
  if (b.length < 2) return null
  const hits = convos.filter(c => !/\(group\)/i.test(c.name) && n(c.name) === b)
  return hits.sort((x, y) => y.at - x.at)[0] || null
}

/** The brand's TRYBE conversation, when it counts as an answer to MVP's
 *  request: only for a request that went (sent, already requested, or not
 *  yet confirmed), and only a conversation active after it was sent. A chat
 *  from before the request is not a reply to it. */
const WENT: Array<Brand['status']> = ['sent', 'already', 'sending']
function replyConvo(b: Brand, convos: Conversation[]): Conversation | null {
  if (!WENT.includes(b.status)) return null
  const c = convoFor(b.name, convos)
  if (!c) return null
  // No send time (a request brought in from TRYBE): an older chat with the
  // brand is no reply to it, so nothing is counted as one.
  const sentAt = Date.parse(b.send_started_at || b.sent_at || '')
  if (!Number.isFinite(sentAt)) return null
  return c.at > 0 && c.at < sentAt ? null : c
}

/** One number tile. */
/** A glance card: what it is, one big number, what the number means. The
 *  colour on top says which card it is at a glance; the number takes it only
 *  when it needs attention. */
function Stat({ label, value, hint, tone, accent = 'var(--accent)', onClick }: { label: string; value: string; hint?: string; tone?: string; accent?: string; onClick?: () => void }) {
  const body = (<>
    <p className="text-[13px] font-semibold" style={{ color: 'var(--text-soft)' }}>{label}</p>
    <p className="text-[28px] font-bold leading-tight mt-1 tabular-nums" style={tone ? { color: tone } : undefined}>{value}</p>
    {hint && <p className="text-[12.5px] mt-0.5" style={{ color: 'var(--text-soft)' }}>{hint}</p>}
  </>)
  const cls = 'text-left rounded-2xl border px-5 py-4'
  const style = { borderColor: 'var(--border)', background: 'var(--surface)', borderTop: `4px solid ${accent}` }
  return onClick ? <button onClick={onClick} className={`${cls} hover:shadow-sm transition-shadow`} style={style}>{body}</button> : <div className={cls} style={style}>{body}</div>
}

/** The menu, in three groups in the order a creator works (Seb, 2026-10-14:
 *  "logical, visible and modern looking"): make the videos, get the brands,
 *  keep track. Every tab in sight, none behind a scroll. */
type TabGroup = 'create' | 'brands' | 'track'
const TAB_GROUPS: Array<{ id: TabGroup; label: string; says: string; color: string }> = [
  { id: 'create', label: 'Create', says: 'Plan and film', color: '#E11D48' },
  { id: 'brands', label: 'Get brands', says: 'Reach out and reply', color: '#7C3AED' },
  { id: 'track', label: 'Track', says: 'Pay and news', color: '#059669' },
]
const TABS: Array<{ id: Tab; label: string; icon: LucideIcon; group: TabGroup; says: string }> = [
  // THE TRYBE HOME (the new TRYBE only, Seb 2026-11-06): what needs you, then what moved on TRYBE.
  { id: 'home', label: 'TRYBE home', icon: LayoutDashboard, group: 'brands', says: 'What needs you today, and what moved on TRYBE this week.' },
  { id: 'create', label: 'Make videos', icon: Clapperboard, group: 'create', says: 'Pick a brand, pick the product you have, and get ten shooting scripts that follow its brief.' },
  { id: 'upload', label: 'Upload videos', icon: UploadCloud, group: 'create', says: 'Drop the videos you made for a brand, pick the brand and product once, and send them all to TRYBE without leaving this page.' },
  // THE EDIT STUDIO (Seb, 2026-11-26; labs-preview trybe_studio).
  { id: 'studio', label: 'Video Builder', icon: Wand2, group: 'create', says: 'Step by step: pick the brand and product, MVP reads its rules and writes hooks, bodies and CTAs to shoot, then puts your clips together into videos, checks each one and sends it in one press.' },
  // (How they win, once a team-only tab here, was removed 2026-10-18: its
  // words now show in Make videos, under Their best videos.)
  // CURRENT EDITS, UNDER VIDEOS (Seb, 2026-12-02): what the phone sent, one press from Make.
  { id: 'edits', label: 'Current edits', icon: Smartphone, group: 'create', says: 'What you filmed on your phone and sent to MVP, set by set, each one press from making its videos.' },
  // EDITED VIDEOS, UNDER VIDEOS (Seb, 2026-12-02): every Video Builder video, to come back to.
  { id: 'edited', label: 'Edited videos', icon: Film, group: 'create', says: 'Every video the Video Builder made for you: watch, download, change or send it, or remove it, and how long MVP keeps what.' },
  // INVITES, UNDER HOME (Seb, 2026-12-03): every brand that invited you on TRYBE.
  { id: 'invites', label: 'Invites', icon: Mail, group: 'brands', says: 'Every brand that invited you on TRYBE: what it pays, what it said, MVP\u2019s read of it, and Accept on TRYBE one press away.' },
  // DEADLINES, UNDER HOME (Seb, 2026-12-02): every sample video owed, soonest first.
  { id: 'deadlines', label: 'Deadlines', icon: CalendarClock, group: 'brands', says: 'Every sample video you owe a brand, soonest first: what is late, what is due in the next 3 days, and the next 14 days at a glance.' },
  // SAMPLES (Seb, 2026-12-27): tick what came in the mail; each sample's next steps follow.
  { id: 'samples', label: 'Samples', icon: Package, group: 'create', says: 'Tick the samples that came in the mail, and MVP lines up each one\u2019s next steps: scripts, filming and the upload.' },
  { id: 'week', label: 'This week', icon: CalendarDays, group: 'create', says: 'Your samples, ticked as they arrive, and your next 7 days planned from them.' },
  { id: 'working', label: 'What\u2019s working', icon: Lightbulb, group: 'create', says: 'Check your own hook, then see how the videos in TRYBE\u2019s Top 100 open, with examples to watch.' },
  // TOP CREATORS ON A ROW OF ITS OWN (Seb, 2026-12-19: "where is top creators?", "yes add both").
  { id: 'creators', label: 'Top creators', icon: Users, group: 'create', says: 'The creators with the most videos in TRYBE\u2019s Top 100 right now, with their brands and their videos.' },
  { id: 'find', label: 'Find brands', icon: Search, group: 'brands', says: 'Brands that fit your channel, and a first message to each, in your words.' },
  // STAR BRANDS (Seb, 2026-10-21: "a fourth button that basically has a new
  // page ... find the next big opportunity, MVP's star brand of the week").
  { id: 'stars', label: 'Star brands', icon: Rocket, group: 'brands', says: 'The next big opportunity: top rated TRYBE brands running the most Meta ads per review, and how known each one is.' },
  // THE TOP 100 BOARD (Seb, 2026-11-16, labs-preview trybe_top_board).
  { id: 'top100', label: 'Top 100', icon: Trophy, group: 'brands', says: 'Who is winning TRYBE\u2019s Top 100 this month, who is climbing, and who is worth contacting, with why in one line.' },
  // MATCH MY TIKTOK (Seb, 2026-11-09): the TRYBE brands you already filmed.
  { id: 'filmed', label: 'Match my TikTok', icon: ScanSearch, group: 'brands', says: 'The TRYBE brands you already filmed: SCOUT reads your public TikTok videos and MVP matches each one, saying how it knows.' },
  // MATCH MY AMAZON (Seb, 2026-12-18; labs-preview amazon_match): the TRYBE brands in your Amazon videos.
  { id: 'amazonMatch', label: 'Match my Amazon', icon: ShoppingBag, group: 'brands', says: 'The TRYBE brands you already filmed for Amazon: every product in your Amazon videos matched to TRYBE, saying how MVP knows.' },
  { id: 'queue', label: 'Ready to send', icon: Send, group: 'brands', says: 'Messages written and waiting. SCOUT sends them slowly, under your daily limit.' },
  { id: 'sent', label: 'Sent', icon: Check, group: 'brands', says: 'Who you asked, who answered, and what to do next with each brand.' },
  { id: 'inbox', label: 'Inbox', icon: Inbox, group: 'brands', says: 'Your TRYBE chats, each with a suggested reply.' },
  // ANALYTICS, like TRYBE's own (Seb, 2026-10-19): submissions, earnings and
  // how your videos do as ads, for all brands or one. Was "Your ads, live"
  // at the top of My brands, where it was not found.
  { id: 'analytics', label: 'Analytics', icon: BarChart3, group: 'track', says: 'Your submissions, earnings and how your videos do as ads, for all your brands or one, like TRYBE\u2019s Analytics.' },
  { id: 'submissions', label: 'Submissions', icon: ListChecks, group: 'track', says: 'Every video you sent to a brand: pending, needing changes, rejected or approved, with what the brand wrote.' },
  { id: 'brands', label: 'My brands', icon: Star, group: 'track', says: 'The sales TRYBE counted for each brand, its commission and what it paid you, which brands to focus on, and what MVP members see together.' },
  { id: 'changes', label: 'What changed', icon: Bell, group: 'track', says: 'What changed on TRYBE this week: new brands, pay changes, more Meta ads, the Top 100, with yours marked.' },
  // AD WATCH (Seb, 2026-12-14; labs-preview ad_watch): every Meta ad that runs one of your videos.
  { id: 'adwatch', label: 'Ad Watch', icon: Radar, group: 'track', says: 'Whether the ads running your TRYBE videos pay you: TRYBE’s own clicks and earnings per video first, then the Meta ads whose link carries your Trybe ID.' },
  // ATTRIBUTION CHECK (Seb, 2026-12-15; labs-preview attribution_check): how each brand counts your sales.
  { id: 'attribution', label: 'Sales tracking', icon: MessageSquareText, group: 'track', says: 'How each brand counts your sales (Trybe or Meta numbers), the question to ask when you do not know, and what it means for your videos.' },
  // RETAINERS (Seb, 2026-12-17): the retainers brands agreed, with what each comprises, and the retainer or own ad set ask sent on Trybe.
  { id: 'retainers', label: 'Retainers', icon: Handshake, group: 'track', says: 'The retainers brands agreed with you and what each one comprises, and the retainer question sent to your Trybe brands from MVP.' },
]

/** THE MENU AS TILES (Seb, 2026-10-20: "a lot more modern looking, a lot
 *  simpler, and a lot easier to see that there are actual buttons that you
 *  could press ... If we need to combine a couple of them, we can do that").
 *  Ten buttons in the three groups, each its own colour and icon, what it is
 *  for in a line, and its count. Ready to send and Sent are one, Outreach;
 *  Analytics and My brands are one, Earnings: a switch inside moves between
 *  the two, and each keeps its own page. */
type Tile = { id: string; label: string; icon: LucideIcon; group: TabGroup; color: string; line: string; tabs: Tab[] }
const TILES: Tile[] = [
  { id: 'create', label: 'Make videos', icon: Clapperboard, group: 'create', color: '#E11D48', line: 'Scripts from each brand\u2019s brief', tabs: ['create'] },
  { id: 'upload', label: 'Upload videos', icon: UploadCloud, group: 'create', color: '#DB2777', line: 'Send what you filmed to its brand', tabs: ['upload'] },
  { id: 'deadlines', label: 'Deadlines', icon: CalendarClock, group: 'create', color: '#DC2626', line: 'Every sample video owed, soonest first', tabs: ['deadlines'] },
  { id: 'samples', label: 'Samples', icon: Package, group: 'create', color: '#F97316', line: 'Tick what came, see what to do next', tabs: ['samples'] },
  { id: 'week', label: 'This week', icon: CalendarDays, group: 'create', color: '#EA580C', line: 'Your samples and a 7 day plan', tabs: ['week'] },
  { id: 'working', label: 'What\u2019s working', icon: Lightbulb, group: 'create', color: '#D97706', line: 'Your hook next to the Top 100', tabs: ['working', 'creators'] },
  { id: 'find', label: 'Find brands', icon: Search, group: 'brands', color: '#7C3AED', line: 'Brands that fit, first message written', tabs: ['find'] },
  { id: 'stars', label: 'Star brands', icon: Rocket, group: 'brands', color: '#C026D3', line: 'Top rated, most Meta ads per review', tabs: ['stars'] },
  { id: 'filmed', label: 'Match my TikTok', icon: ScanSearch, group: 'brands', color: '#0D9488', line: 'TRYBE brands you already filmed', tabs: ['filmed'] },
  { id: 'outreach', label: 'Outreach', icon: Send, group: 'brands', color: '#4F46E5', line: 'Ready to send and sent, in one place', tabs: ['queue', 'sent'] },
  { id: 'inbox', label: 'Inbox', icon: Inbox, group: 'brands', color: '#9333EA', line: 'Brand chats, a reply suggested', tabs: ['inbox'] },
  { id: 'earnings', label: 'Earnings', icon: BarChart3, group: 'track', color: '#059669', line: 'Pay, approvals and ads, by brand', tabs: ['analytics', 'brands'] },
  // Its own tile (Seb, 2026-10-30: "a tab where we can see our submissions to brands").
  { id: 'submissions', label: 'Submissions', icon: ListChecks, group: 'track', color: '#16A34A', line: 'Every video sent: approved, pending, changes, rejected', tabs: ['submissions'] },
  { id: 'changes', label: 'What changed', icon: Bell, group: 'track', color: '#0284C7', line: 'New brands and pay changes', tabs: ['changes'] },
]

/** A step of the daily refresh, and how it went. */
interface DailyStep { id: 'trybe' | 'list' | 'top100' | 'listen' | 'templates' | 'products' | 'sites' | 'meta'; label: string; state: 'waiting' | 'running' | 'done' | 'warn' | 'failed' | 'skipped'; text: string }
/** The daily refresh counts Meta ads for every brand, this many at a time
 *  (about 10 seconds a brand), asking the server for the next ones between. */
const DAILY_META_CHUNK = 200
/** A press reads the list and the Top 100 again unless they were read within
 *  this long, so a press after a Stop carries on instead of starting over
 *  (Seb, 2026-11-10: one button that refreshes everything; it was 12 hours,
 *  and a press in the evening skipped both). */
const DAILY_FRESH_MS = 1 * 3600_000
/** TRYBE asked MVP to slow down: wait this long, up to this many times, then carry on. */
const SLOW_DOWN_WAIT_MS = 60_000
const SLOW_DOWN_TRIES = 5
/** A run by itself (every morning) reads them again once they are older than this. */
const AUTO_FRESH_MS = 3 * 3600_000
const DAILY_STYLE: Record<DailyStep['state'], { color: string; word: string }> = {
  waiting: { color: 'var(--text-3)', word: 'Waiting' }, running: { color: PURPLE, word: 'Running' }, done: { color: GREEN, word: 'Done' },
  warn: { color: AMBER, word: 'Partly' }, failed: { color: RED, word: 'Not done' }, skipped: { color: 'var(--text-3)', word: 'Skipped' },
}

/** The menu (TILES in TAB_GROUPS), on its own so it can be looked at alone. */
export function TrybeMenu({ tab, lockedTab, preview, queue, history, unread, changes, go }: {
  tab: Tab; lockedTab: Tab | null; preview: boolean; queue: unknown[]; history: Array<{ status: Brand['status'] }>; unread: number
  changes: ChangesRead | null; go: (t: Tab) => void
}) {
  return (
    <>
    {/* THE MENU: ten buttons in the three groups (TILES), every one in sight,
        never a sideways scroll (Seb, 2026-10-13/14/20). Each is a card you
        can see is pressable: its colour, its icon, what it is for, its
        count, and an arrow that moves on hover. On a phone the groups stack
        and the buttons sit two by two; a long name wraps, never cut. */}
    <nav aria-label="TRYBE" className="grid gap-4 md:grid-cols-3">
      {TAB_GROUPS.map((g) => (
        <div key={g.id} className="min-w-0 flex flex-col">
          <p className="px-1 pb-2 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full" style={{ background: g.color }} />
            <span className="text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: g.color }}>{g.label}</span>
            <span className="text-[12px]" style={{ color: 'var(--text-3)' }}>{g.says}</span>
          </p>
          {/* Each column fills the height of the tallest, so the three line up. */}
          <div className="grid grid-cols-2 md:grid-cols-1 gap-2 md:flex-1 md:[grid-auto-rows:1fr]">
            {TILES.filter((t) => t.group === g.id).map((tile) => {
              const { id: tileId, label, icon: Icon, color } = tile
              // Something waiting on you is filled; a running total is quiet.
              const countOf = (id: Tab) => preview ? 0 : id === 'queue' ? queue.length : id === 'sent' ? history.length : id === 'inbox' ? unread : id === 'changes' ? new Set((changes?.changes || []).filter((c) => c.yours).map((c) => c.brand_id)).size : 0
              const n = countOf(tile.tabs[0])
              const on = tile.tabs.includes(lockedTab ?? tab)
              const locked = preview && !tile.tabs.includes('find')
              const waiting = tileId === 'inbox' || tileId === 'outreach'
              const line = tileId === 'outreach' && !preview && (queue.length || history.length) ? (() => {
                // Sent means it went: a request that failed is said apart.
                const went = history.filter(b => WENT.includes(b.status)).length, notSent = history.length - went
                const tail = `${went} sent${notSent ? `, ${notSent} not sent` : ''}`
                return queue.length ? `${queue.length} ready to send, ${tail}` : `${tail}, none waiting`
              })() : tileId === 'inbox' && n ? `${n} chat${n === 1 ? '' : 's'} with new messages` : tile.line
              return (
                <button key={tileId} aria-current={on ? 'page' : undefined} title={locked ? 'On the Pro plan' : undefined}
                  onClick={() => go(tileId === 'outreach' ? (queue.length || preview ? 'queue' : 'sent') : tile.tabs[0])}
                  className="group relative w-full h-full flex items-center gap-3 rounded-2xl border px-3 py-3 text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
                  style={{
                    borderColor: on ? color : `${color}33`,
                    // A wash of its own colour, so each reads as a button of its own.
                    background: on ? `${color}17` : `linear-gradient(120deg, ${color}12 0%, transparent 60%), var(--surface)`,
                    boxShadow: on ? `0 0 0 1px ${color}` : '0 1px 2px rgba(0,0,0,0.04)',
                    ['--tw-ring-color' as string]: color,
                  } as CSSProperties}>
                  <span className="w-10 h-10 shrink-0 rounded-xl inline-flex items-center justify-center text-white transition-transform group-hover:scale-105"
                    style={{ background: `linear-gradient(135deg, ${color}, ${color}cc)`, boxShadow: `0 4px 10px ${color}40` }}>
                    <Icon size={19} />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[14.5px] font-bold leading-tight" style={{ color: on ? color : 'var(--text)' }}>{label}</span>
                    <span className="hidden sm:block text-[12.5px] leading-snug mt-0.5" style={{ color: 'var(--text-3)' }}>{line}</span>
                  </span>
                  {locked
                    ? <span className="text-[10px] font-bold uppercase tracking-wide rounded-full px-1.5 py-0.5 inline-flex items-center gap-0.5" style={{ background: 'var(--surface-2)', color: 'var(--text-3)' }}><Lock size={9} /> Pro</span>
                    : n > 0
                      ? <span className="text-[12px] font-bold rounded-full px-2 py-0.5 min-w-[1.6rem] text-center tabular-nums" style={waiting ? { background: color, color: '#fff' } : { background: `${color}1a`, color }}>{n}</span>
                      : <ArrowRight size={16} className="hidden sm:block shrink-0 transition-transform group-hover:translate-x-0.5" style={{ color: on ? color : 'var(--text-3)' }} />}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </nav>
    </>
  )
}

/** When the next send opens up, in the creator's own clock. */
function opensWords(at: string | null): string {
  if (!at) return 'Daily cap reached.'
  const t = new Date(at)
  if (!Number.isFinite(t.getTime())) return 'Daily cap reached.'
  const sameDay = t.toDateString() === new Date().toDateString()
  const time = t.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return `Next one can go at ${time}${sameDay ? '' : ' tomorrow'}.`
}

/** `preview`: the Amazon plan's TRYBE (Seb, 2026-10-14). Find brands to
 *  browse, with the Amazon match, filters, priorities, stars and pass; every
 *  other tab is shown as Pro, and nothing that writes, sends or reads the
 *  inbox runs. The server enforces the same (lib/labs-preview). */
/** ?tab= ON EVERY NAVIGATION (review 2026-10-24): What's new and SCOUT's
 *  news link to /trybe?tab=queue and others, also while already on /trybe.
 *  Inside <Suspense>, as useSearchParams needs (the Content page's pattern). */
function TabQueryWatcher({ onTab }: { onTab: (t: string | null) => void }) {
  const t = useSearchParams().get('tab')
  useEffect(() => { onTab(t) }, [t, onTab])
  return null
}

/** Which Sent rows a filter chip and the search box keep. Pure. */
function sentShows(r: { b: { name: string; status: string }; reply: string; rq?: { state: RequestState } | null }, filter: 'all' | 'replied' | 'waiting' | 'accepted' | 'pending' | 'declined', query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length && !words.every((w) => r.b.name.toLowerCase().includes(w))) return false
  if (filter === 'all') return true
  if (filter === 'accepted' || filter === 'pending' || filter === 'declined') return r.rq?.state === filter
  if (filter === 'replied') return r.reply === 'replied'
  return r.reply !== 'replied' && (WENT as string[]).includes(r.b.status)
}

/** `free`: TRYBE MVP Free (lib/trybe-free): the tabs in FREE_TABS open, the rest shown as Pro. */
export default function TrybeOutreach({ preview = false, free = false, v2 = false, layout = false, topBoard = false, trybeEdit = false, studio = false, editingOff = false, adWatch = false, attribution = false, amazonMatch = false }: { preview?: boolean; free?: boolean; v2?: boolean; layout?: boolean; topBoard?: boolean; trybeEdit?: boolean; studio?: boolean; /** Video editing switched off for this account (lib/video-editing): the Video Builder and Current edits say so, Edited videos stays. */ editingOff?: boolean; adWatch?: boolean; attribution?: boolean; /** Match my Amazon (labs-preview amazon_match). */ amazonMatch?: boolean } = {}) {
  // What TRYBE MVP Free has left this month, from the server (null on Pro).
  const [freeInfo, setFreeInfo] = useState<{ scriptsLeft: number | null; scriptsMonthly: number; sendsPerDay: number } | null>(null)
  // TRYBE MVP Plus (lib/trybe-plan): the paid plan on a free-shaped page, said by
  // the server. Its Video Builder opens, suggested replies open, and its own
  // numbers show; everything else is as on TRYBE MVP Free.
  // PRO'S SETS OF BRAND SCRIPTS (lib/trybe-plan PRO_SCRIPTS_MONTHLY): what is left this billing month.
  const [proInfo, setProInfo] = useState<{ scriptsLeft: number | null; scriptsMonthly: number; resetsOn: string | null } | null>(null)
  const [paidInfo, setPaidInfo] = useState<{ /** When the month's allowances come back, as words (lib/trybe-plan plusCountWindow). */ resetsOn?: string | null; scriptsLeft: number | null; scriptsMonthly: number; repliesLeft: number | null; repliesMonthly: number; sendsPerDay: number; trial?: { days: number; endsAt: string | null } | null } | null>(null)
  const paid = free && !!paidInfo
  /** Has TRYBE MVP Plus: on the plan, or on Pro (which includes it). Not TRYBE MVP Free, nor the Amazon preview. */
  const hasPlus = paid || (!free && !preview)
  /** A tab that is Pro on this plan. */
  // TRYBE MVP Plus opens every TRYBE page (lib/trybe-plan PLUS_TABS: Star
  // brands and What changed since 2026-12-19, and the Video Builder's three).
  const proOnly = useCallback((t: Tab) => (preview && t !== 'find') || (free && !FREE_TABS.includes(t) && !(paid && PLUS_TABS.includes(t))), [preview, free, paid])
  // THE NEW TRYBE (Seb, 2026-11-06): team only first (labs-preview
  // 'trybe_v2'), so members keep the page they know until it is opened to them.
  const [dossierOf, setDossierOf] = useState<{ id: string; name: string } | null>(null)
  const [scriptsFor, setScriptsFor] = useState<{ id: string; name: string; product?: string | null } | null>(null)
  const openDossier = useCallback((id: string, name: string) => setDossierOf({ id, name }), [])
  // Find brands as a table or as cards (the new TRYBE), kept for the next visit.
  const [listView, setListView] = useState<'table' | 'cards' | 'deck'>('table')
  useEffect(() => { try { const v = localStorage.getItem('mvp.trybe.listView'); if (v === 'cards' || v === 'deck') setListView(v) } catch { /* the table */ } }, [])
  // Write as I tick: on unless this browser turned it off.
  useEffect(() => { try { if (localStorage.getItem('mvp.trybe.autoWrite') === 'off') setAutoWrite(false) } catch { /* on */ } }, [])
  // The new look (lib/look, behind Labs): the shared header card.
  const [brands, setBrands] = useState<Brand[]>([])
  // "Include my results in members' combined numbers" (migration 428).
  const [poolOptOut, setPoolOptOut] = useState(false)
  // What changed on TRYBE this week (migration 428), read once for the
  // "Your week" line and the What changed tab.
  const [changes, setChanges] = useState<ChangesRead | null>(null)
  const [changesError, setChangesError] = useState<string | null>(null)
  // The brand list the Inbox matches chats against (id, name, website).
  const inboxDirectory = useMemo(() => brands.map((b) => ({ id: b.brand_id, name: b.name, website: b.website })), [brands])
  const [loading, setLoading] = useState(true)
  // Make videos first (Seb, 2026-10-13: brand, product, scripts, streamlined).
  const [tab, setTab] = useState<Tab>(preview ? 'find' : v2 ? 'home' : 'create')
  // GUIDED TOURS, ONE PER TAB (components/tour/TourHost, lib/tours; Seb,
  // 2026-12-04: "add tours to it all where you can"): each tab is its own
  // place, so Take the tour shows that tab's tour, and a new member's first
  // visit to a tab opens it by itself once. None on the locked preview.
  useTourPlace(v2 && !preview ? `trybe:${tab}` : null)
  // A Pro tab opened on the Amazon plan: said, with the way to Pro.
  const [lockedTab, setLockedTab] = useState<Tab | null>(null)
  /** The locked page is one TRYBE MVP Plus opens, offered to a Free member while Plus is on sale. */
  const plusOpens = !!lockedTab && free && !paid && TRYBE_PLAN_LIVE && PLUS_TABS.includes(lockedTab)
  // The tab goes into the address too, so a reload stays on it.
  const router = useRouter()
  // THE TRYBE-ONLY FRAME (components/layout/TrybeFrame): a locked page opens the
  // frame's panel for the plan one step up (TRYBE MVP Plus on Free, Pro on
  // Plus), the one place an upgrade is shown, instead of a locked page.
  const frame = useTrybeFrame()
  // THE PLAN BOX IN THE TOP BAR (Seb, 2026-12-22, option B): in the TRYBE-only
  // app it is drawn into the counter's panel while that is open, never above the menu.
  const planSlot = useTrybePlanSlot()
  const wrapPlan = (node: React.ReactNode) => (frame ? (planSlot ? createPortal(node, planSlot) : null) : node)
  // NEW HERE? for a member's first days on TRYBE in this browser (lib/trybe-new-here).
  const [newHere, setNewHere] = useState(false)
  useEffect(() => {
    try {
      const seen = visitNewHere(parseNewHere(localStorage.getItem(NEW_HERE_KEY)), dayKey(new Date()))
      localStorage.setItem(NEW_HERE_KEY, JSON.stringify(seen))
      setNewHere(newHereShows(seen))
    } catch { setNewHere(true) } // storage blocked: shown, and its X hides it for this view
  }, [])
  const closeNewHere = () => {
    setNewHere(false)
    try { localStorage.setItem(NEW_HERE_KEY, JSON.stringify({ ...parseNewHere(localStorage.getItem(NEW_HERE_KEY)), closed: true })) } catch { /* this view only */ }
  }
  const openUp = useCallback((t: Tab) => frame?.openUpgrade({ tab: t, label: TABS.find((x) => x.id === t)?.label || '' }), [frame])
  // FREE TO PLUS, ON THE PAGE (lib/trybe-upsell; Seb, 2026-12-20: "if something
  // is blocked because they're not on Plus, it should be locked, and it should
  // tell them what they would be seeing if they were on Plus"): a page TRYBE
  // MVP Plus opens is opened locked in place on Free, saying what it shows.
  const plusLockOf = useCallback((t: Tab) => (free && !paid && PLUS_OFFERED ? lockOfTab(t) : null), [free, paid])
  const go = useCallback((t: Tab) => {
    if (proOnly(t) && plusLockOf(t)) { setLockedTab(t); setTab(t); try { if (new URLSearchParams(window.location.search).get('tab') !== t) router.replace(`?tab=${t}`, { scroll: false }) } catch { /* no URL */ } return }
    if (proOnly(t)) { if (frame) openUp(t); else setLockedTab(t); return }
    setLockedTab(null); setTab(t)
    try { if (new URLSearchParams(window.location.search).get('tab') !== t) router.replace(`?tab=${t}`, { scroll: false }) } catch { /* no URL */ }
  }, [proOnly, plusLockOf, router, frame, openUp])
  const onTabQuery = useCallback((t: string | null) => {
    if (!t || !TABS.some(x => x.id === t)) return
    // The home is the new TRYBE's: an address with it, opened without the switch, opens as before.
    if (t === 'home' && !v2) return
    // The Top 100 board only where Labs opens it.
    if (t === 'top100' && !topBoard) return
    // Ad Watch only where Labs opens it.
    if (t === 'adwatch' && !adWatch) return
    // Match my Amazon only where Labs opens it.
    if (t === 'amazonMatch' && !amazonMatch) return
    // Sales tracking only where Labs opens it.
    if ((t === 'attribution' || t === 'retainers') && !attribution) return
    // The Video Builder only where Labs opens it.
    if ((t === 'studio' || t === 'edits' || t === 'edited') && !studio && !paid) return
    if (proOnly(t as Tab) && plusLockOf(t as Tab)) { setLockedTab(t as Tab); setTab(t as Tab); return }
    if (proOnly(t as Tab)) { if (frame) openUp(t as Tab); else setLockedTab(t as Tab); return }
    setLockedTab(null); setTab(t as Tab)
  }, [proOnly, plusLockOf, v2, topBoard, studio, adWatch, attribution, amazonMatch, paid, frame, openUp])
  // The frame's page search lists exactly the pages this menu shows.
  useEffect(() => {
    if (!frame) return
    frame.setPages(navGroups({ layout, topBoard, adWatch, amazonMatch, attribution, studio: studio || paid, editingOff })
      .flatMap((g) => g.items.map((it) => ({ tab: it.tabs[0], label: it.label, group: g.label })))
      .filter((p) => v2 || p.tab !== 'home'))
  }, [frame, layout, topBoard, adWatch, amazonMatch, attribution, studio, paid, editingOff, v2])
  // Switched off while on the home (View as a member): back to the page's usual first tab, never a blank page.
  useEffect(() => { if (!v2 && tab === 'home') setTab(preview ? 'find' : 'create') }, [v2, tab, preview])
  const [core, setCore] = useState('')
  const [cap, setCap] = useState(20)
  // The cap the server holds, for the tile and Send all; `cap` is the input.
  const [savedCap, setSavedCap] = useState(20)
  const [used, setUsed] = useState(0)
  // The frame's top bar says what is left: this page's own read, never a guess.
  useEffect(() => {
    if (!frame) return
    const a = paidInfo ? { plan: 'plus' as const, scriptsLeft: paidInfo.scriptsLeft, scriptsMonthly: paidInfo.scriptsMonthly, sendsPerDay: paidInfo.sendsPerDay, sentToday: used, repliesLeft: paidInfo.repliesLeft, repliesMonthly: paidInfo.repliesMonthly }
      : freeInfo ? { plan: 'free' as const, scriptsLeft: freeInfo.scriptsLeft, scriptsMonthly: freeInfo.scriptsMonthly, sendsPerDay: freeInfo.sendsPerDay, sentToday: used }
      : null
    frame.setAllowance(a)
  }, [frame, freeInfo, paidInfo, used])
  // When the next send opens up, once the cap is used: the oldest counted send
  // turning 24 hours old, never midnight (Seb, 2026-10-09).
  const [freeAt, setFreeAt] = useState<string | null>(null)
  const [cats, setCats] = useState<string[]>([])
  const [kws, setKws] = useState<string[]>([])
  const [kwInput, setKwInput] = useState('')
  const [savedKey, setSavedKey] = useState(prefsKey([], []))
  const [dailyFind, setDailyFind] = useState(true)
  const [lastFindAt, setLastFindAt] = useState<string | null>(null)
  // THE DAILY SEARCH (lib/trybe-daily, Seb 2026-11-18): the 20 a day come from it.
  const [dailySearch, setDailySearch] = useState<DailySearch | null>(null)
  const [dailyCol, setDailyCol] = useState(true)
  const [dailyNote, setDailyNote] = useState<string | null>(null)
  const [dailyRunning, setDailyRunning] = useState(false)
  const [dailySaving, setDailySaving] = useState(false)
  const [savingSettings, setSavingSettings] = useState(false)
  const [access, setAccess] = useState<Access>('checking')
  const [scoutVersion, setScoutVersion] = useState<string | null>(null)
  const [finding, setFinding] = useState<{ stage: string; done?: number; total?: number } | null>(null)
  const [findNotes, setFindNotes] = useState<string[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [showNotFit, setShowNotFit] = useState(false)
  const [pageRunning, setRunning] = useState(false)
  // SEND ALL RUN BY SCOUT (1.48.0): the run lives in SCOUT, this page only
  // shows it, so the tab can close. Read on load and every few seconds while on.
  const [scoutRun, setScoutRun] = useState<TrybeRun | null>(null)
  const running = pageRunning || !!scoutRun?.on
  const [current, setCurrent] = useState<string | null>(null)
  const [waitUntil, setWaitUntil] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now())
  const [log, setLog] = useState<LogLine[]>([])
  const [runSize, setRunSize] = useState(0)
  const [directory, setDirectory] = useState<Directory | null>(null)
  /** Why MVP's server could not count its copy of TRYBE's brands (null: it did). */
  const [directoryWhy, setDirectoryWhy] = useState<string | null>(null)
  // How MVP's copy of TRYBE is doing (counts, collection notes) is for the
  // admin only (Seb, 2026-10-07): it makes no difference to a creator.
  // TEAM ONLY, AS VIEW AS SHOWS IT (review 2026-10-24): the server says who
  // is on the team; viewing as a member hides the team's parts, so Seb's
  // check shows what members see.
  const [realAdmin, setIsAdmin] = useState(false)
  const viewTier = useEffectiveTier()
  const isAdmin = realAdmin && (viewTier === null || viewTier === 'admin')
  const [showAllNiches, setShowAllNiches] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  // The TRYBE inbox, for the unread count and which sent brands answered.
  const [inbox, setInbox] = useState<{ convos: Conversation[]; me: string[]; myName: string } | null>(null)
  // The unread count MVP last saved, the one the sidebar shows (navUnread).
  const savedUnread = useTrybeAlerts(!preview, '/trybe')
  // SAMPLE VIDEOS DUE SOON (lib/trybe-sample-deadlines): as MVP last kept
  // them, until This week reads TRYBE again and says the number now.
  const savedAlerts = useTrybeInvites(!preview, '/trybe')
  const [liveDue, setLiveDue] = useState<number | null>(null)
  // SAMPLES ON THE WAY, the number beside Samples in the menu (read once, then live from the page).
  const [samplesWaiting, setSamplesWaiting] = useState(0)
  // Upload opened from a sample: its brand and product start picked.
  const [uploadPreset, setUploadPreset] = useState<UploadPreset | null>(null)
  useEffect(() => {
    if (preview) return
    let gone = false
    fetch('/api/labs/trybe/samples', { cache: 'no-store', signal: AbortSignal.timeout(30_000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!gone && j && Array.isArray(j.samples)) setSamplesWaiting(sampleCounts(j.samples).onWay) })
      .catch(() => { /* the number waits for the Samples page */ })
    return () => { gone = true }
  }, [preview])
  const dueSoon = liveDue ?? savedAlerts.due
  const [inboxError, setInboxError] = useState<string | null>(null)
  const [openChat, setOpenChat] = useState<{ id?: string; n: number; brand?: { id: string | null; name: string }; draft?: string; invite?: boolean } | null>(null)
  // A sample due, opened in the Video Builder with its brand and product (This week).
  const [studioStart, setStudioStart] = useState<{ brandId: string; brand: string; product: string; n: number; step?: 'make'; takePhone?: boolean } | null>(null)
  // CURRENT EDITS' NUMBER (lib/current-edits): sets the phone sent that wait
  // to be made, read when TRYBE opens and again every few minutes.
  const [editsWaiting, setEditsWaiting] = useState(0)
  const onVideos = tab === 'studio' || tab === 'edits'
  useEffect(() => {
    if (!(studio || paid) || preview || editingOff) return
    let gone = false
    const read = () => fetch('/api/labs/trybe-studio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'current_edits' }), signal: AbortSignal.timeout(30_000) })
      .then((r) => (r.ok ? r.json() : null)).then((j) => { if (!gone && j && Array.isArray(j.edits)) setEditsWaiting(j.edits.length) }).catch(() => null)
    void read()
    const iv = window.setInterval(read, 180_000)
    return () => { gone = true; window.clearInterval(iv) }
    // Read again on reaching the Video Builder or Videos pages: a set made there leaves the list.
  }, [studio, paid, preview, onVideos, editingOff])
  const [editingCore, setEditingCore] = useState(false)
  // YOUR MESSAGE AND INTRO VIDEO (2026-12-16): the folded card opened to show both, and where the intro stands.
  const [setupOpen, setSetupOpen] = useState(false)
  const [introState, setIntroState] = useState<{ has: boolean; off: boolean } | 'failed' | null>(null)
  const [sentFilter, setSentFilter] = useState<'all' | 'replied' | 'waiting' | 'accepted' | 'pending' | 'declined'>('all')
  // SEARCH A BRAND IN SENT (Seb, 2026-10-29: "filter and do searches to
  // check ... the brands that have said yes or no to partnering").
  const [sentQuery, setSentQuery] = useState('')
  // THE LIVE LIST (Seb, 2026-10-07): MVP's copy of TRYBE searched as the
  // filters change, no SCOUT and no website fetched.
  const [live, setLive] = useState<{ brands: LiveBrand[]; matched: number; capped: boolean; hiddenMine?: number; payUnknown?: number; payOther?: number
    tally?: { catalog: number | null; fit: number; collectedAt: string | null; joined: number | null; requested: number | null; passed: number | null; byStatus?: Record<string, number> } | null; hiddenBy?: Partial<Record<FilterId, number>>; blankBy?: Partial<Record<FilterId, number>>; unknownBy?: Partial<Record<FilterId, number>>; amazonNotes?: string[]; amazonVideos?: number; rawKeys?: string[]; prioritiesSaved?: boolean; starsSaved?: boolean; crowdDays?: number | null; spendKnown?: { recent: number; lifetime: number; none: number } | null
    readCounts?: { total: number; meta: number; web: number; google: number; popularityReady: boolean; creators?: number; rankedBy?: 'perCreator' | 'perReview' }; metaTodo?: Array<{ brand_id: string; name: string; page_id?: string | null; find_page?: boolean }>
    /** Any brand looked at has a creator count (TRYBE's list gave none, Seb's check 2026-10-21). */
    creatorsKnown?: boolean; mix?: { small: number; mid: number; big: number; unknown: number; says: string | null } | null
    /** A search by a brand's name: over all of TRYBE, the filters paused. */
    nameSearch?: { query: string; pausedFilters: boolean } | null
    /** Product lists for SCOUT to read for samples, best fits first (lib/trybe-public). */
    catalogToRead?: string[]
    /** My top 100: what was left out and why. */
    top100?: { leftOut: { known: number; noMetaAds: number; metaUnclear: number; notCounted: number; samplesOff: number; samplesMissing: number; samplesNone?: number; samplesUnknown: number; samplesNotRead?: number }; considered: number; kept: number; provenSamples: number; apps?: number; toCount?: Array<{ brand_id: string; name: string }>; samplesToRead?: number; funnel?: { found: number; listed: number; fit: number } } | null } | null>(null)
  // MY TOP 100 (Seb, 2026-11-05; lib/trybe-top100): MVP reads the creator's
  // work into a profile, then the list below is their 100.
  const [top100, setTop100] = useState<{ profile: { summary: string; categories: string[]; keywords: string[] }; counts: { posts: number; pushed: number; worksWith: number; submitted: number; messaged: number; samples: number; postsCapped?: boolean; messagedTotal?: number }; joined: string[]; note: string | null } | null>(null)
  const [top100Busy, setTop100Busy] = useState<string | null>(null)
  // Stop counting brands on Meta and show the list as it stands.
  const top100Stop = useRef(false)
  // The ranking that did not come back, said in the panel, never a stale list.
  const [top100Error, setTop100Error] = useState<string | null>(null)
  // A NAME MVP'S COPY DOES NOT HAVE, asked of TRYBE itself (lib/trybe-name-lookup).
  const [nameLookup, setNameLookup] = useState<{ query: string; state: 'asking' | 'found' | 'none' | 'failed'; note?: string | null; names?: string[] } | null>(null)
  const lookedUp = useRef<Set<string>>(new Set())
  // FINDER (Seb, 2026-10-14, after Rob's Oink Blue video: "build all 4"):
  // filters, a brand's name, and the creator's priorities for Best bets.
  const [filters, setFilters] = useState<FinderFilters>(NO_FILTERS)
  const [nameQ, setNameQ] = useState('')
  // The filter column on a phone opens from a Filters button (trybe_layout).
  const [filtersOpen, setFiltersOpen] = useState(false)
  // On a wide screen the column can be put away so the table has the width (kept on this device).
  const [filtersHidden, setFiltersHidden] = useState(false)
  useEffect(() => { try { setFiltersHidden(localStorage.getItem('mvp.trybe.filtersHidden') === '1') } catch { /* this visit only */ } }, [])
  const [priorities, setPriorities] = useState<Priorities>(DEFAULT_PRIORITIES)
  const [prioritiesEdited, setPrioritiesEdited] = useState(false)
  const [prioritiesNote, setPrioritiesNote] = useState<{ text: string; tone: 'ok' | 'warn' } | null>(null)
  const prioritiesSave = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [showMine, setShowMine] = useState(false)
  // SORT AND PAY FILTER (Seb, 2026-10-08 upgrade 3), done on the server so
  // the order covers every match and not just the 60 on screen.
  const [sortBy, setSortBy] = useState<LiveSort>(SORTS[0].id)
  // What changed's "See all new": Find brands on the New this week list.
  // "See all N new": the name search and pay filter go too, so the list is
  // not quietly a few of the N. Your niche stays (it is yours, and saved).
  const seeNew = useCallback(() => { setFilters({ ...NO_FILTERS, newOnly: true }); setNameQ(''); setPayType('any'); setSortBy('picks'); go('find') }, [go])
  const [payType, setPayType] = useState<LivePay>('any')
  // THE BRANDS YOU JOINED ON TRYBE (SCOUT), for Standing's Joined; null until read or when SCOUT could not.
  const [joinedIds, setJoinedIds] = useState<string[] | null>(null)
  const [picksHelp, setPicksHelp] = useState(false)
  const [liveLoading, setLiveLoading] = useState(false)
  const [liveError, setLiveError] = useState<string | null>(null)
  const [livePick, setLivePick] = useState<Set<string>>(new Set())
  // WRITTEN AS YOU TICK (Seb, 2026-12-15, from Alejandro: he ticked brands
  // down the list, changed the filters, and his ticks were gone before he
  // pressed Write). On by default: a box ticked by hand writes that brand's
  // message into Ready to send a moment later, a few at a time, and nothing is
  // sent until the member sends it. Off: ticks wait for Write N messages.
  const [autoWrite, setAutoWrite] = useState(true)
  const autoQueue = useRef<Set<string>>(new Set())
  const [autoBump, setAutoBump] = useState(0)
  const [autoBusy, setAutoBusy] = useState(false)
  const [autoNote, setAutoNote] = useState<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null)
  // COMPARE (Seb, 2026-10-17: "do ... eight"): the brands kept for the side by
  // side view, as they were shown, so a new search does not drop them.
  const [compare, setCompare] = useState<LiveBrand[]>([])
  const flipCompare = (b: LiveBrand) => setCompare(c => c.some(x => x.brand_id === b.brand_id) ? c.filter(x => x.brand_id !== b.brand_id) : c.length >= COMPARE_MAX ? c : [...c, b])
  const [liveNonce, setLiveNonce] = useState(0)
  const liveReq = useRef(0)
  // COLE'S PICKS (Seb, 2026-10-12): TRYBE's Top 100 and Meta ad counts, read
  // by SCOUT 1.45.0, with what happened said under the list.
  const [signalNote, setSignalNote] = useState<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null)
  // The daily refresh (the MVP team): its steps now, or as last run.
  const [daily, setDaily] = useState<{ running: boolean; steps: DailyStep[]; at: string; auto?: boolean } | null>(null)
  // The last run by itself: when it started and finished (lib/trybe-morning autoRunWords).
  const [autoLast, setAutoLast] = useState<AutoRunRecord | null>(null)
  const dailyStop = useRef(false)
  useEffect(() => {
    if (!isAdmin || preview) return
    void api({ action: 'daily_refresh' }).then((d) => {
      if (d?.last?.at && Array.isArray(d.last.steps)) setDaily((now) => now?.running ? now : { running: false, steps: d.last.steps, at: d.last.at, auto: d.last.auto === true })
      setAutoLast(d?.lastAuto ?? null)
    }).catch(() => {})
  }, [isAdmin, preview])
  // EVERY MORNING (Seb, 2026-11-06: "even if it's once a day ... Scout could
  // do it automatically"). SCOUT 1.56.0 opens this page behind the team's tabs
  // with ?daily=auto at the hour set; the switch on the Daily refresh card
  // turns it on. What SCOUT says is shown as it is: on or off, the next run,
  // and how the last morning went.
  const [morning, setMorning] = useState<TrybeMorning | null>(null)
  const [morningBusy, setMorningBusy] = useState(false)
  const autoDaily = useRef(false)
  const [autoAsked, setAutoAsked] = useState(false)
  useEffect(() => {
    try { if (/[?&]daily=auto(&|$)/.test(window.location.search)) setAutoAsked(true) } catch { /* not in a browser */ }
  }, [])
  const [metaRun, setMetaRun] = useState<{ done: number; total: number } | null>(null)
  // Each after-a-yes panel tells the page its stage, so the counts on top
  // are the panels' own, never a second guess from the list.
  const [afterStates, setAfterStates] = useState<Record<string, AfterState>>({})
  const onAfterState = useCallback((id: string, st: AfterState) => setAfterStates(m => (m[id] === st ? m : { ...m, [id]: st })), [])
  const [requestsFailed, setRequestsFailed] = useState<string | null>(null)
  const [topRun, setTopRun] = useState(false)
  const topTried = useRef(false)
  // What the server has saved, which is what the daily find goes by: never
  // the half-typed message or a box ticked a second ago.
  const [saved, setSaved] = useState<{ core: string; dailyFind: boolean } | null>(null)
  // When Save message last changed the words (migration 457), for marking older drafts.
  const [coreSavedAt, setCoreSavedAt] = useState<string | null>(null)
  const stopRef = useRef(false)
  // Leaving the page stops a send run: nothing sends with nothing on screen.
  // Leaving also ends a read of TRYBE's brand list (Sent's request states).
  const leftRef = useRef(false)
  useEffect(() => () => { stopRef.current = true; leftRef.current = true }, [])
  const autoRan = useRef(false)

  const say = (name: string, text: string, tone: LogLine['tone']) => setLog(l => [{ at: Date.now(), name, text, tone }, ...l].slice(0, 200))

  // A FIRST LOAD THAT FAILED is said, with Retry, instead of a page of
  // defaults that looks like an empty account (review 2026-10-24: a Save on
  // that page wrote the blanks over the saved message, niche and cap).
  const [loadError, setLoadError] = useState<string | null>(null)
  const loadedOnce = useRef(false)
  const load = useCallback(async () => {
    try {
      const d = await api()
      loadedOnce.current = true
      setLoadError(null)
      setBrands(d.brands || [])
      setCore(c => c || d.settings?.coreMessage || '')
      setCap(d.settings?.dailyCap ?? 20)
      setSavedCap(d.settings?.dailyCap ?? 20)
      setUsed(d.usedToday ?? 0)
      setFreeInfo(d.free ?? null)
      // The team's View as TRYBE MVP Plus draws the page as Plus (lib/trybe-plan
      // plusPreviewAllowances); the server's answer stays the admin's own.
      setPaidInfo(d.access === 'paid' && d.paid ? d.paid : d.isAdmin === true && getViewAsFrame() === 'plus' ? plusPreviewAllowances() : null)
      setProInfo(d.access === 'full' && d.pro ? d.pro : null)
      setFreeAt(d.nextFreeAt ?? null)
      const c = d.settings?.categories || [], k = d.settings?.keywords || []
      setSavedKey(prefsKey(c, k))
      setDailyFind(d.settings?.dailyFind !== false)
      setPoolOptOut(d.settings?.poolOptOut === true)
      setLastFindAt(d.settings?.lastFindAt ?? null)
      setDailySearch(readDailySearch(d.settings?.dailySearch))
      setDailyCol(d.settings?.dailySearchColumn !== false)
      setDirectory(d.directory ?? null)
      setDirectoryWhy(typeof d.directoryWhy === 'string' ? d.directoryWhy : null)
      setIsAdmin(d.isAdmin === true)
      setSaved({ core: d.settings?.coreMessage || '', dailyFind: d.settings?.dailyFind !== false })
      setCoreSavedAt(d.settings?.coreSavedAt ?? null)
      if (!(d.settings?.coreMessage || '').trim()) setEditingCore(true)
      return d
    } catch (e) {
      const why = e instanceof Error ? e.message : 'Could not load'
      if (!loadedOnce.current) setLoadError(why); else toast.error(why)
      return null
    }
    finally { setLoading(false) }
  }, [])

  // The niche fields are filled once from what was saved, then belong to the page.
  useEffect(() => {
    void load().then(d => {
      if (!d) return
      setCats(d.settings?.categories || [])
      setKws(d.settings?.keywords || [])
    })
  }, [load])
  // SCOUT ASLEEP IS NOT SCOUT GONE (Seb, 2026-11-03: "at times it does not
  // load"). Chrome puts SCOUT to sleep between uses and the first question can
  // go unanswered while it wakes; that was taken as the answer, and nothing on
  // this page opened TRYBE or loaded. Asked again, a few seconds apart.
  useEffect(() => {
    let live = true
    void (async () => {
      let r = await requestTrybeAccess(false)
      for (let i = 0; i < 3 && live && r.state === 'no-answer'; i++) { await new Promise((ok) => setTimeout(ok, 2000)); r = await requestTrybeAccess(false) }
      if (live) { setAccess(r.state); setScoutVersion(r.version ?? null) }
    })()
    return () => { live = false }
  }, [])
  // THE TRYBE TAB SCOUT WORKS THROUGH (SCOUT 1.53.2, lib/trybe-tab): looked at
  // again whenever the creator comes back to this page, and every half minute
  // while it is not open, so closing it shows here instead of as failed sends.
  const tabScout = scoutAtLeast(scoutVersion, SCOUT_TRYBE_OWN_TAB_MIN_VERSION)
  const ownTab = access === 'granted' && tabScout
  const [trybeTab, setTrybeTab] = useState<TrybeTabState | 'checking'>('checking')
  // LOST ON TRYBE (Seb, 2026-10-21, a pop-up saying "SCOUT could not open
  // TRYBE (no-access)"): SCOUT reinstalled by hand forgets jointrybe.com. The
  // tab check says so, and the page goes back to asking for it instead of
  // offering an Open TRYBE that cannot work. Allowed again anywhere, the next
  // check notices.
  const lookTab = useCallback(() => {
    void requestTrybeTab().then((s) => {
      setTrybeTab(s)
      if (s === 'not-allowed') setAccess('not-granted')
      else if (s !== 'unknown') setAccess((a) => (a === 'not-granted' ? 'granted' : a))
    })
  }, [])
  useEffect(() => {
    if (preview || !ownTab) return
    lookTab()
    window.addEventListener('focus', lookTab)
    const every = window.setInterval(lookTab, 30_000)
    return () => { window.removeEventListener('focus', lookTab); window.clearInterval(every) }
  }, [preview, ownTab, lookTab])
  // OPENED FOR THE CREATOR (SCOUT 1.53.5; Seb, 2026-10-20: "if users just use
  // MVP without doing anything else on their computer, MVP can't talk to
  // tribe"). No TRYBE tab: SCOUT opens one next to this one, behind it, once a
  // visit. Signed out there, the card at the top says so and takes them to it.
  const tabOpens = scoutAtLeast(scoutVersion, SCOUT_TRYBE_TAB_OPEN_MIN_VERSION)
  const tabInBackground = ownTab && tabOpens
  // EVERY TIME, NOT ONCE A VISIT (Seb, 2026-11-03: "this should always be the
  // first thing it does for it to work"). Found closed (never opened, closed
  // since, or put away by Chrome), TRYBE is opened again behind this tab, at
  // most every 20 seconds so a TRYBE that will not open is not opened in a
  // loop. The same opening every TRYBE request waits on (ensureTrybeTab).
  const autoOpenedAt = useRef(0)
  // While SCOUT is opening it, the gate's pop-up waits (it asked to open
  // TRYBE at the very moment TRYBE was opening by itself).
  const [autoOpening, setAutoOpening] = useState(false)
  // Tried at least once this visit: closed after that means SCOUT could not open it.
  const [openTried, setOpenTried] = useState(false)
  useEffect(() => {
    if (preview || !tabInBackground || trybeTab !== 'closed') return
    let live = true
    const go = () => {
      if (Date.now() - autoOpenedAt.current < 20_000) return
      autoOpenedAt.current = Date.now()
      setAutoOpening(true)
      void ensureTrybeTab().then((s) => { if (!live) return; setTrybeTab(s); if (s === 'not-allowed') setAccess('not-granted') }).finally(() => { if (live) { setAutoOpening(false); setOpenTried(true) } })
    }
    go()
    // Still closed (it would not open): tried again every 20 seconds.
    const every = window.setInterval(go, 20_000)
    return () => { live = false; window.clearInterval(every) }
  }, [preview, tabInBackground, trybeTab])
  const canInbox = !preview && access === 'granted' && scoutAtLeast(scoutVersion, SCOUT_TRYBE_INBOX_MIN_VERSION)
  const scoutOpens = access === 'granted' && scoutAtLeast(scoutVersion, SCOUT_TRYBE_OPEN_BRAND_MIN_VERSION)
  // 1.46.0: My brands, and each brand's best videos next to its video ideas.
  const canMyBrands = access === 'granted' && scoutAtLeast(scoutVersion, SCOUT_TRYBE_MYBRANDS_MIN_VERSION)
  // THE TOP 100, ONCE A DAY, BY ITSELF (Seb, 2026-10-18: "could we not do
  // this automatically once a day?"). Reading it needs a signed in TRYBE, so
  // it happens here, on the team's first TRYBE visit of the day, in the
  // background: filed, and TRYBE asked for the words. Listening, the part
  // that costs, is left to the server's job (api/cron/trybe-top-hear). The
  // day is only marked done when the run finished, so a failed run is tried
  // again on the next visit, and either outcome is said in a toast.
  // The team's daily Top 100 chain is below, once canPlaybook is known.
  const autoCollect = useRef(false)
  // What changed, read ahead. Read again once SCOUT can read your joined
  // brands, so any brand you joined wrongly listed as left is put right first.
  useEffect(() => { if (preview || access === 'checking') return; fetchChanges(7, canMyBrands).then(setChanges).catch((e) => setChangesError(e instanceof Error ? e.message : 'not read')) }, [access, canMyBrands]) // eslint-disable-line react-hooks/exhaustive-deps
  const myBrandsUpdate = access === 'granted' && scoutVersion && !canMyBrands
    ? `Your SCOUT is ${scoutVersion}. My brands needs SCOUT ${SCOUT_TRYBE_MYBRANDS_MIN_VERSION} or newer: update it from the Chrome Web Store (or remove it and add it again), then reload this page.`
    : null
  const loadInbox = useCallback(async () => {
    const r = await fetchTrybeInbox().catch(() => ({ ok: false as const, error: 'SCOUT did not answer.' }))
    if (r.ok) { setInbox({ convos: r.convos, me: r.me, myName: r.myName }); setInboxError(null) } else setInboxError(r.error)
  }, [])
  useEffect(() => { if (canInbox) void loadInbox() }, [canInbox, loadInbox])
  // THE TRYBE TAB JUST OPENED (review 2026-10-24): read straight away, not
  // after two minutes of "Could not read TRYBE" on a tab that is now fine.
  const tabWas = useRef<string | null>(null)
  useEffect(() => {
    const was = tabWas.current
    tabWas.current = trybeTab
    if (canInbox && was && was !== 'open' && was !== 'checking' && trybeTab === 'open') void loadInbox()
  }, [trybeTab, canInbox, loadInbox])
  // The tiles and Sent stay current too: every two minutes while in view, and
  // straight away when the tab comes back into view. The Inbox tab reads its
  // own list on the same rhythm.
  useEffect(() => {
    if (!canInbox) return
    const tick = () => { if (document.visibilityState === 'visible' && tab !== 'inbox') void loadInbox() }
    const t = setInterval(tick, 120_000)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick) }
  }, [canInbox, loadInbox, tab])
  // ACCEPTED, PENDING, DECLINED (upgrade 1): read from TRYBE's Discover
  // Brands list, which flags each brand the signed-in creator has a pending
  // request with, or an invite from (lib/trybe-invites.ts). Every page is
  // read, so a brand missing from the flags really is no longer pending; a
  // read that stops early says so and tags only what it saw. Kept for three
  // hours in this browser: a full read is about 80 pages through SCOUT.
  const canRequests = canInbox
  const brandIdsRef = useRef<Set<string>>(new Set())
  brandIdsRef.current = new Set(brands.map(b => b.brand_id))
  const [requests, setRequests] = useState<RequestsRead | null>(null)
  const [requestsNote, setRequestsNote] = useState<string | null>(null)
  const [requestsPage, setRequestsPage] = useState<string | null>(null)
  // The brands with a request waiting found so far in a read under way, so
  // their badges show page by page instead of after the last one. Never used
  // as the whole answer: Sent and its Accepted wait for the full read.
  const [requestsSoFar, setRequestsSoFar] = useState<string[] | null>(null)
  const requestsBusy = useRef(false)
  const loadRequests = useCallback(async (force = false) => {
    if (requestsBusy.current) return
    if (!force) {
      try {
        const c = JSON.parse(localStorage.getItem(REQUESTS_KEY) || 'null') as RequestsRead | null
        if (c && Date.now() - c.at < 3 * 3600_000) { setRequests(c); setRequestsNote(null); return }
      } catch { /* read again below */ }
    }
    requestsBusy.current = true
    setRequestsNote(null)
    const flags: Record<string, BrandFlags> = {}
    const invites: BrandFlags[] = []
    let pages = 0, total: number | null = null, complete = false, stopped: string | null = null
    const readPage = (n: number) => requestTrybeApi('GET', `/backend/api/discovery/brands?limit=75&page=${n}`).catch(() => ({ ok: false as const, error: 'SCOUT did not answer.' }))
    try {
      // TWO PAGES AT A TIME (Seb, 2026-12-16: "this should be done almost
      // automatically when this page opens"): 140 pages one after another
      // took minutes. SCOUT reads three at once (lib/extension-frame), so two
      // here leave one for the rest of the page. The first page says how many
      // there are; badges show as each pair comes in.
      let p = 1
      read: while (p <= 150) {
        if (leftRef.current) { stopped = 'You left the page.'; break }
        const batch = total ? [p, p + 1].filter((n) => n <= total! && n <= 150) : [p]
        setRequestsPage(total ? `page ${batch[batch.length - 1]} of ${total}` : `page ${p}`)
        const got = await Promise.all(batch.map(readPage))
        for (let i = 0; i < got.length; i++) {
          const r = got[i]
          if (!r.ok) { stopped = 'error' in r && r.error ? r.error : `TRYBE answered ${'status' in r ? r.status : 'nothing'}`; break read }
          const page = readDiscoveryPage(r.json)
          pages = batch[i]
          total = page.totalPages ?? total
          for (const f of page.flags) {
            // Every brand still waiting on a request too, for Star brands' badges (lib/trybe-standing).
            if (brandIdsRef.current.has(f.brandId) || f.pendingRequest || f.pendingInvite) flags[f.brandId] = f
            if (f.pendingInvite && !invites.some(x => x.brandId === f.brandId)) invites.push(f)
          }
          if (!page.listed || (total && batch[i] >= total)) { complete = true; break read }
        }
        setRequestsSoFar(Object.values(flags).filter((f) => f.pendingRequest).map((f) => f.brandId))
        p = batch[batch.length - 1] + 1
      }
      if (!complete && !stopped) stopped = 'TRYBE listed more pages than MVP reads.'
      // NOTHING READ IS NOT ZERO (review 2026-10-12): with no page read there
      // is no "0 accepted", only a read that failed, said as one.
      if (pages === 0) { setRequestsFailed(stopped || 'TRYBE did not answer.'); return }
      setRequestsFailed(null)
      const read: RequestsRead = { at: Date.now(), complete, pages, flags, invites: invites.slice(0, 50) }
      setRequests(read)
      // Invites are not told from this list any more: it did not flag them
      // (Seb, 2026-12-03). TRYBE's own box tells MVP (loadBoxInvites).
      if (stopped) setRequestsNote(`MVP read ${pages} page${pages === 1 ? '' : 's'} of TRYBE's brands, then stopped (${stopped}). Only brands it saw are tagged.`)
      else try { localStorage.setItem(REQUESTS_KEY, JSON.stringify(read)) } catch { /* this browser only */ }
    } finally { requestsBusy.current = false; setRequestsPage(null); setRequestsSoFar(null) }
  }, [])
  // BRANDS THAT INVITED YOU, FROM TRYBE'S OWN PENDING REQUESTS BOX (Seb,
  // 2026-12-03, lib/trybe-invites-inbox): one request, read when Today or
  // Invites opens, again after five minutes, and on Check again. TRYBE's brand
  // list did not flag them (129 pages read, none found while TRYBE showed 2).
  // Each invite carries the brand's own message and the id Accept goes to.
  const [boxInvites, setBoxInvites] = useState<{ at: number; invites: BrandFlags[]; details: InviteDetailsRead } | null>(null)
  // The latest list, for answers that finish after another one changed it (answerHere).
  const boxInvitesRef = useRef(boxInvites)
  useEffect(() => { boxInvitesRef.current = boxInvites }, [boxInvites])
  // ALREADY MESSAGED, IN EVERY CHAT (Seb, 2026-12-16: "we have to be careful
  // to be able to show if a user has already messaged a brand"). The inbox
  // read holds TRYBE's newest 100 chats, so a brand messaged before them had
  // no badge and nothing said so. Once the inbox is in, the older pages are
  // read for their names only, one at a time, up to CHAT_PAGES_MAX, and a
  // read that stops short is said.
  const [olderChats, setOlderChats] = useState<{ names: string[]; read: number; done: 'reading' | 'all' | 'capped' | 'failed' } | null>(null)
  const olderChatsBusy = useRef(false)
  useEffect(() => {
    if (!inbox || olderChats || olderChatsBusy.current || preview) return
    if (inbox.convos.length < CHAT_PAGE) { setOlderChats({ names: [], read: inbox.convos.length, done: 'all' }); return }
    olderChatsBusy.current = true
    setOlderChats({ names: [], read: inbox.convos.length, done: 'reading' })
    void (async () => {
      const names: string[] = []
      let read = inbox.convos.length
      let done: 'all' | 'capped' | 'failed' = 'capped'
      for (let page = 2; page <= CHAT_PAGES_MAX; page++) {
        if (leftRef.current) { done = 'failed'; break }
        const r = await requestTrybeApi('GET', `/backend/api/channels?page=${page}&limit=${CHAT_PAGE}`).catch(() => ({ ok: false as const, error: 'SCOUT did not answer.' }))
        if (!r.ok) { done = 'failed'; break }
        const raw = chatListOf(r.json)
        for (const c of raw.map(readConversation)) if (c) names.push(c.name)
        read += raw.length
        if (raw.length < CHAT_PAGE) { done = 'all'; break }
      }
      setOlderChats({ names, read, done })
      olderChatsBusy.current = false
    })()
  }, [inbox, olderChats, preview])
  const chatsNote = olderChats?.done === 'capped'
    ? `MVP read your newest ${olderChats.read.toLocaleString('en-US')} chats on TRYBE, so a brand you messaged before them shows without its Already messaged badge.`
    : olderChats?.done === 'failed'
      ? `MVP read ${olderChats.read.toLocaleString('en-US')} of your chats on TRYBE, then TRYBE stopped answering, so a brand you messaged earlier may show without its Already messaged badge.`
      : null
  // Where you stand with each brand, for Star brands and Find brands (lib/trybe-standing):
  // each source null until read, never taken as none.
  const myStanding = useMemo<StandingSources>(() => ({
    working: joinedIds,
    invited: boxInvites ? boxInvites.invites.map((i) => i.brandId) : null,
    requested: requests ? Object.values(requests.flags).filter((f) => f.pendingRequest).map((f) => f.brandId) : requestsSoFar,
    chats: inbox ? [...inbox.convos.map((c) => c.name), ...(olderChats?.names || [])] : null,
  }), [joinedIds, boxInvites, requests, requestsSoFar, inbox, olderChats])
  const standingOfBrand = useCallback((b: { brand_id: string; name: string }) => standingOf(b, myStanding), [myStanding])
  // A read under way is said as one, never as "has not read".
  const standingNote = [standingGaps(myStanding), chatsNote].filter(Boolean).join(' ') || null
  const [boxFailed, setBoxFailed] = useState<string | null>(null)
  const [boxBusy, setBoxBusy] = useState(false)
  const boxBusyRef = useRef(false)
  const loadBoxInvites = useCallback(async (force = false) => {
    if (boxBusyRef.current) return
    if (!force && boxInvites && Date.now() - boxInvites.at < 5 * 60_000) return
    boxBusyRef.current = true
    setBoxBusy(true)
    try {
      const r = await requestTrybeApi('GET', TRYBE_INVITES_INBOX_PATH)
      const got = r.ok ? readInboxInvites(r.json) : null
      // A read that failed, or an answer MVP does not know, is never "no invites".
      if (!got) { setBoxFailed(r.ok ? 'TRYBE answered in a way MVP does not know.' : (r.error || `TRYBE answered ${r.status ?? 'nothing'}.`)); return }
      const at = Date.now()
      const invites: BrandFlags[] = got.invites.map((i) => ({ brandId: i.brandId || i.inviteId, name: i.name, pendingRequest: false, pendingInvite: true, inviteId: i.inviteId }))
      const byBrand: InviteDetailsRead['byBrand'] = {}
      for (const i of got.invites) byBrand[i.brandId || i.inviteId] = { message: i.message, sentAt: i.sentAt, pay: i.pay, from: TRYBE_INVITES_INBOX_PATH }
      setBoxInvites({ at, invites, details: { at, byBrand, tried: [] } })
      setBoxFailed(null)
      // The menu badge, the Today list and the phone follow (lib/trybe-alerts).
      void reportTrybeInvites(invitesSnapshot(invites), true)
    } finally { boxBusyRef.current = false; setBoxBusy(false) }
  }, [boxInvites])
  useEffect(() => { if (canRequests && !preview && (tab === 'home' || tab === 'invites' || tab === 'stars' || tab === 'find')) void loadBoxInvites() }, [canRequests, preview, tab, loadBoxInvites])
  const invitesNow = boxInvites ? boxInvites.invites.length : savedAlerts.invites
  // ACCEPT, HERE (SCOUT 1.62.1, lib/trybe-invite-accept): TRYBE's own Accept for
  // one invite. Once TRYBE says yes and the invite leaves its box, the brand
  // leaves the list, and the count and the menu follow.
  const canAccept = canRequests && scoutAtLeast(scoutVersion, SCOUT_TRYBE_ACCEPT_MIN_VERSION)
  const canDecline = canRequests && scoutAtLeast(scoutVersion, SCOUT_TRYBE_DECLINE_MIN_VERSION)
  const acceptHere = useCallback(async (brandId: string, name: string) => answerHere(brandId, name, 'accept'), [boxInvites]) // eslint-disable-line react-hooks/exhaustive-deps
  const declineHere = useCallback(async (brandId: string, name: string) => answerHere(brandId, name, 'decline'), [boxInvites]) // eslint-disable-line react-hooks/exhaustive-deps
  // Accept or Decline sent once; a brand TRYBE no longer lists leaves the list and the count.
  // FROM THE LIST AS IT IS WHEN TRYBE ANSWERS (review 2026-12-07): two invites
  // answered close together each took the list from when its own press
  // started, so the second one put the first brand back, with the count and
  // the menu after it. The latest list is kept in a ref and each answer
  // takes its brand out of that one.
  const answerHere = async (brandId: string, name: string, answer: 'accept' | 'decline') => {
    const f = boxInvitesRef.current?.invites.find((x) => x.brandId === brandId)
    const send = answer === 'accept' ? acceptInvite : declineInvite
    const res = await send({ brandId, name, inviteId: f?.inviteId ?? null, ask: (m, p, b) => requestTrybeApi(m, p, b) })
    const cur = boxInvitesRef.current
    if (res.ok && cur) {
      const next = { ...cur, invites: cur.invites.filter((x) => x.brandId !== brandId) }
      boxInvitesRef.current = next
      setBoxInvites(next)
      void reportTrybeInvites(invitesSnapshot(next.invites), true)
    }
    return res
  }
  // Sent reads TRYBE's brand list for where each request stands; This week
  // also needs it for "accepted brands first" (review 2026-10-24).
  useEffect(() => { if (canRequests && (tab === 'sent' || tab === 'week') && !requests) void loadRequests() }, [canRequests, tab, requests, loadRequests])
  // FIND BRANDS AND STAR BRANDS READ YOUR REQUESTS BY THEMSELVES (Seb,
  // 2026-12-16: "this should be done almost automatically when this page
  // opens"): the read this browser kept (3 hours) at once, else TRYBE's list
  // read now, two pages at a time, badges showing as it goes. It used to wait
  // for a press on Read your requests from TRYBE.
  useEffect(() => {
    if ((tab !== 'stars' && tab !== 'find') || requests || !canRequests) return
    void loadRequests()
  }, [tab, requests, canRequests, loadRequests])
  // REPLY ALERTS (upgrade 4): every fresh read of the inbox is noted on MVP,
  // so the menu count and the Today list show it on other pages.
  const [alertsError, setAlertsError] = useState<string | null>(null)
  useEffect(() => {
    if (!inbox) return
    void reportTrybeInbox(inbox.convos).then(r => { if (!r.ok) setAlertsError(r.error); else if (!r.skipped) setAlertsError(null) })
  }, [inbox])
  // The Today list, the menu count and the news link straight to a tab:
  // TabQueryWatcher, below, on every navigation, for every tab.
  const onInboxConvos = useCallback((convos: Conversation[]) => setInbox(i => (i ? { ...i, convos } : { convos, me: [], myName: '' })), [])
  // A reply seen for the first time is saved, so it counts from then on even
  // when the inbox cannot be read. Each brand once per visit.
  const stampedRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    if (!inbox) return
    const fresh = brands.filter(b => !b.replied_at && !stampedRef.current.has(b.brand_id))
      .map(b => ({ b, c: replyConvo(b, inbox.convos) })).filter(x => x.c)
    if (!fresh.length) return
    for (const x of fresh) stampedRef.current.add(x.b.brand_id)
    void api({ action: 'replied', replies: fresh.map(x => ({ id: x.b.brand_id, at: x.c!.at ? new Date(x.c!.at).toISOString() : null })) })
      .then(() => { for (const x of fresh) patch(x.b.brand_id, { replied_at: x.c!.at ? new Date(x.c!.at).toISOString() : new Date().toISOString() }) })
      .catch(() => { /* before migration 419 the live count still shows */ })
  }, [inbox, brands]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!waitUntil) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [waitUntil])
  const usesRunner = scoutAtLeast(scoutVersion, SCOUT_TRYBE_RUNNER_MIN_VERSION)
  // This page's lines and SCOUT's own run, newest first, in the same words.
  const runLog = useMemo(() => {
    const fromScout: LogLine[] = (scoutRun?.log || []).map(l => ({ ...l, text: l.text.startsWith('Not sent: ') ? `Not sent: ${sendWords(l.text.slice(10).replace(/\.$/, ''))}.` : l.text }))
    return [...log, ...fromScout].sort((a, b) => b.at - a.at).slice(0, 200)
  }, [log, scoutRun])
  const runSeen = useRef<string>('')
  useEffect(() => {
    if (!usesRunner || preview) return
    let gone = false
    const read = async () => {
      const r = await requestTrybeRunStatus().catch(() => null)
      if (gone) return
      setScoutRun(r)
      // Each request SCOUT finished, and the end of the run, show on the list.
      const mark = r ? `${r.startedAt}:${r.idx}:${r.on}` : ''
      if (mark !== runSeen.current) { const first = !runSeen.current; runSeen.current = mark; if (!first) void load() }
    }
    void read()
    const t = setInterval(() => { void read(); setNow(Date.now()) }, scoutRun?.on ? 4000 : 30000)
    return () => { gone = true; clearInterval(t) }
  }, [usesRunner, preview, scoutRun?.on]) // eslint-disable-line react-hooks/exhaustive-deps

  const pageKey = prefsKey(cats, kws)
  const unsavedNiche = pageKey !== savedKey
  const hasNiche = cats.length > 0 || kws.length > 0
  const canSearchTrybe = scoutAtLeast(scoutVersion, SCOUT_TRYBE_FIND_MIN_VERSION)
  // 1.41.2: SCOUT collects the whole TRYBE list and MVP searches its own copy.
  const canHarvest = scoutAtLeast(scoutVersion, SCOUT_TRYBE_HARVEST_MIN_VERSION)
  // 1.45.0: TRYBE's Top 100 and Meta's Ad Library (Cole's picks).
  const canPlaybook = !preview && access === 'granted' && scoutAtLeast(scoutVersion, SCOUT_TRYBE_PLAYBOOK_MIN_VERSION)
  // Counting Meta ads saves the counts (meta_ads): Pro and TRYBE MVP Plus.
  // TRYBE MVP Free was offered the button and every save was refused.
  const canCountMeta = canPlaybook && (!free || paid)
  // Read once a day by itself, quietly, when the page opens.
  // THE TEAM'S TOP 100, ONE DAILY CHAIN (review 2026-10-24: two jobs read
  // the same list and asked TRYBE for the same scripts on every first visit).
  // First filed (Make videos writes from its words, lib/trybe-collect), then
  // counted per brand (Find brands' "in the Top 100"), whose openings then
  // come from the words just filed. Each step says how it went.
  useEffect(() => {
    if (preview || !isAdmin || !canMyBrands || loading || autoCollect.current) return
    if (ownTab && trybeTab !== 'open') return
    const KEY = 'mvp:trybe-top100-day'
    const today = new Date().toISOString().slice(0, 10)
    let filedToday = false
    try { filedToday = localStorage.getItem(KEY) === today } catch { return }
    const at = directory?.top100?.at ? Date.parse(directory.top100.at) : 0
    const countDue = canPlaybook && !!directory && Date.now() - at >= TOP100_FRESH_MS
    if (filedToday && !countDue) return
    autoCollect.current = true
    topTried.current = true
    void (async () => {
      if (!filedToday) {
        try {
          const r = await collectTop100()
          if (!r.ok) toast.error(`Today’s Top 100 was not collected: ${r.error}`)
          else {
            try { localStorage.setItem(KEY, today) } catch { /* runs again next visit */ }
            // QUIET WHEN FINE (Seb, 2026-10-19): a problem says what it was.
            if (r.report.tone === 'warn') toast.warning(`Today’s Top 100: ${r.report.lines.join(' ')}`, { duration: 12000 })
            else toast.success('Today’s TRYBE Top 100 is in. Make videos writes from its winning ads.', { duration: 5000 })
          }
        } catch (e) { toast.error(`Today’s Top 100 was not collected: ${e instanceof Error ? e.message : 'no answer'}`) }
      }
      if (countDue) await readTop100(true)
    })()
  }, [preview, isAdmin, canMyBrands, loading, ownTab, trybeTab, directory, canPlaybook]) // eslint-disable-line react-hooks/exhaustive-deps

  const queue = useMemo(() => brands.filter(b => b.status === 'drafted' && b.draft).sort((a, b) => priority(b) - priority(a)), [brands])
  const found = useMemo(() => brands.filter(b => b.status === 'new' && b.fit_prefs === savedKey).sort((a, b) => priority(b) - priority(a)), [brands, savedKey])
  const notFit = useMemo(() => brands.filter(b => b.status === 'not_fit' && b.fit_prefs === savedKey).sort((a, b) => (b.fit_score ?? 0) - (a.fit_score ?? 0)), [brands, savedKey])
  const unjudged = useMemo(() => brands.filter(b => (b.status === 'new' || b.status === 'not_fit') && b.fit_prefs !== savedKey), [brands, savedKey])
  // Judged not a fit for the niche saved now: the only "not a fit" a chip or a brand's page says (lib/trybe-outreach notFitNow).
  const notFitIds = useMemo(() => new Set(brands.filter(b => notFitNow(b.status, b.fit_prefs, savedKey)).map(b => b.brand_id)), [brands, savedKey])
  const history = useMemo(() => brands.filter(b => ['sent', 'sending', 'failed', 'already'].includes(b.status))
    .sort((a, b) => Date.parse(b.send_started_at || b.sent_at || '0') - Date.parse(a.send_started_at || a.sent_at || '0')), [brands])
  // THE AMAZON MATCH on Ready to send, Sent and the found list (Seb,
  // 2026-10-14: "add the amazon match to most places"). Read for the tab open.
  const amzList = useMemo(() => (tab === 'queue' ? queue : tab === 'sent' ? history : tab === 'find' ? found : []).slice(0, 300).map(b => ({ id: b.brand_id, name: b.name })), [tab, queue, history, found])
  const amz = useTrybeAmazon(amzList, [], !preview && amzList.length > 0)
  // "You already promote them" (storefront or TikTok) only when the Amazon
  // line does not already say it.
  const promotes = (b: Brand) => b.worked_with && !(amz.brand(b.brand_id)?.yourVideos || amz.brand(b.brand_id)?.storefront)
  const remaining = Math.max(0, savedCap - used)
  /** On TRYBE MVP Free, every word about the daily cap ends with what Plus gives (lib/trybe-upsell). */
  const sendsMore = free && !paid && PLUS_OFFERED ? ` ${capPlusLine('sends')}` : ''

  // Categories offered: the usual ones, the ones TRYBE showed on brands found,
  // and any already picked.
  const catOptions = useMemo(() => {
    const seen = new Map<string, number>()
    for (const b of brands) for (const c of b.categories || []) seen.set(c, (seen.get(c) || 0) + 1)
    const fromTrybe = Array.from(seen.entries()).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([c]) => c)
    // The TRYBE category list first, once SCOUT has read it.
    const all = [...cats, ...(directory?.categories || []), ...fromTrybe, ...(directory?.categories?.length ? [] : CATEGORY_SUGGESTIONS)]
    return all.filter((c, i) => all.findIndex(o => o.toLowerCase() === c.toLowerCase()) === i)
  }, [brands, cats, directory])

  function patch(id: string, p: Partial<Brand>) { setBrands(bs => bs.map(b => b.brand_id === id ? { ...b, ...p } : b)) }

  // WHAT A SAVE WRITES (review 2026-10-24): the niche always; the core
  // message only from Save message; the cap and the daily box only from their
  // own Save. Find, Write and Rewrite all used to save a half-typed core
  // message on the way, and every draft was then written from it.
  async function saveSettings(quiet = false, what: { core?: boolean; prefs?: boolean } = {}) {
    // Nothing is saved over settings that never loaded.
    if (!saved) { toast.error('Your TRYBE settings did not load, so nothing was saved. Reload the page and try again.'); return false }
    setSavingSettings(true)
    try {
      const d = await api({ action: 'settings', categories: cats, keywords: kws, ...(what.core ? { coreMessage: core } : {}), ...(what.prefs ? { dailyFind } : {}) })
      if (d.warning) toast.warning(d.warning, { duration: 12000 })
      setCap(d.settings.dailyCap)
      setSavedCap(d.settings.dailyCap)
      setSavedKey(prefsKey(d.settings.categories || [], d.settings.keywords || []))
      // THE DAILY RUN GOES BY WHAT WAS SAVED: unticking it and saving used to
      // leave the old "on" here, and the run wrote twenty messages anyway.
      setSaved({ core: d.settings.coreMessage || '', dailyFind: d.settings.dailyFind !== false })
      setCoreSavedAt(d.settings.coreSavedAt ?? null)
      if (!quiet) toast.success('Saved')
      return true
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Save failed'); return false }
    finally { setSavingSettings(false) }
  }

  // ── THE DAILY 20, FROM A SAVED SEARCH (lib/trybe-daily; Seb, 2026-11-18) ──
  const currentSearch: Omit<DailySearch, 'savedAt'> = { categories: cats, keywords: kws, payType, filters, sort: sortBy }
  /** Saves the daily search, or turns the daily 20 on or off. */
  async function saveDaily(p: { search?: Omit<DailySearch, 'savedAt'> | null; on?: boolean }) {
    if (!saved) { toast.error('Your TRYBE settings did not load, so nothing was saved. Reload the page and try again.'); return }
    setDailySaving(true)
    try {
      const d = await api({ action: 'settings', ...(p.search !== undefined ? { dailySearch: p.search } : {}), ...(p.on !== undefined ? { dailyFind: p.on } : {}) })
      const on = d.settings.dailyFind !== false
      setDailySearch(readDailySearch(d.settings.dailySearch))
      setDailyFind(on)
      setSaved(sv => (sv ? { ...sv, dailyFind: on } : sv))
      toast.success(p.search !== undefined ? `Saved. Your ${DAILY_FIND} brands a day come from this search.` : on ? `On: ${DAILY_FIND} new brands a day.` : 'Off: MVP writes to no brands by itself.')
    } catch (e) {
      const m = e instanceof Error ? e.message : 'Not saved.'
      if (/migration 469/.test(m)) setDailyCol(false)
      toast.error(m)
    } finally { setDailySaving(false) }
  }
  /** Today's brands from the daily search: the next ones not messaged, each
   *  written the creator's message, into Ready to send. What happened is said. */
  async function runDaily(auto: boolean) {
    const s = dailySearch
    if (!s) return
    if (access !== 'granted') { if (!auto) toast.error('Allow SCOUT on TRYBE first'); return }
    if (!saved?.core.trim()) { if (!auto) toast.error('Write your core message first'); return }
    const notes: string[] = []
    setDailyRunning(true)
    let line = ''
    let added = 0
    try {
      // A fresh copy of TRYBE's list first, when MVP's is a day old.
      if (canHarvest && !(await collectFromTrybe(notes, false))) {
        line = 'TRYBE could not be read, so today\u2019s brands were not found. MVP tries again the next time this page opens.'
        return
      }
      setFinding({ stage: 'Taking today\u2019s brands from your daily search' })
      const d = await api({ action: 'browse', categories: s.categories, keywords: s.keywords, payType: s.payType, filters: s.filters, sort: s.sort, includeMine: false, limit: 60 })
      const now = await load()
      const waiting = ((now?.brands || brands) as Brand[]).filter(b => b.status === 'drafted').length
      const room = Math.max(0, DAILY_FIND - waiting)
      const ids = ((d.brands || []) as LiveBrand[]).filter(b => !b.status || b.status === 'new').slice(0, room).map(b => b.brand_id)
      if (!room) line = `Ready to send already holds ${waiting} messages, so none were added today. Send those first.`
      else if (!ids.length) line = 'No brands you have not messaged match your daily search today. Widen it: fewer filters, or more keywords.'
      else {
        const a = await api({ action: 'adopt', brandIds: ids })
        const ready: string[] = a.ready || []
        const r = ready.length ? await draftIds(ready) : { ok: 0, failed: 0, reasons: [], okIds: [] }
        added = r.ok
        line = `${r.ok} added to Ready to send from your daily search.${r.failed ? ` ${notWritten(r.failed, r.reasons)}` : ''}`
      }
      await api({ action: 'found' }).catch(() => null)
      setLastFindAt(new Date().toISOString())
    } catch (e) {
      line = e instanceof Error ? e.message : 'Today\u2019s brands could not be found.'
    } finally {
      setFinding(null)
      setDailyRunning(false)
      setDailyNote(line || null)
      setFindNotes([...notes, ...(line ? [line] : [])])
      await load()
      setLiveNonce(n => n + 1)
      if (line) {
        if (added) toast.success(line, { duration: 10000, action: { label: 'Open Ready to send', onClick: () => go('queue') } })
        else if (auto) toast.message(line, { duration: 10000 })
      }
    }
  }

  /** Messages are written from the SAVED core message: changes not saved
   *  yet are said, never used quietly. */
  function unsavedCoreSaid() {
    if (saved && core.trim() !== (saved.core || '').trim()) toast.message('Your core message has changes you have not saved, so these are written from the saved one. Press Save message to use the new words.', { duration: 10000 })
  }

  async function allow() {
    const r = await requestTrybeAccess(true)
    setAccess(r.state); setScoutVersion(r.version ?? null)
    if (r.state === 'granted') toast.success('SCOUT can work in TRYBE now')
  }

  function addKeyword() {
    const parts = kwInput.split(',').map(s => s.trim()).filter(Boolean)
    if (!parts.length) return
    setKws(k => {
      const next = [...k]
      for (const p of parts) if (!next.some(o => o.toLowerCase() === p.toLowerCase()) && next.length < 12) next.push(p.slice(0, 40))
      return next
    })
    setKwInput('')
  }

  /** Draft these brands into Ready to send, four at a time. Each failure
   *  keeps the server's reason, so "could not be written" always says why
   *  (Seb, 2026-10-24: a bare "draft could not be written"). */
  async function draftIds(ids: string[], quiet = false): Promise<{ ok: number; failed: number; reasons: string[]; okIds: string[] }> {
    let ok = 0, failed = 0
    const reasons: string[] = [], okIds: string[] = []
    // Quiet: written as the member ticks, without holding up the rest of the page.
    if (!quiet) setFinding({ stage: free ? 'Putting your message in for each brand' : 'Writing messages', done: 0, total: ids.length })
    for (let i = 0; i < ids.length; i += 4) {
      const chunk = ids.slice(i, i + 4)
      try {
        // Your own messages to brands, so the first message writes the way you do.
        // TRYBE MVP Free: your own message, as written (lib/trybe-free); asked for
        // by name too, so an admin viewing as Free sees what a free member gets.
        const d = await api({ action: 'draft', brandIds: chunk, voice: readVoice(), ...(free ? { template: true } : {}) })
        for (const r of (d.results || []) as Array<{ brandId: string; ok: boolean; error?: string }>) { if (r.ok) { ok++; okIds.push(r.brandId) } else { failed++; if (r.error) reasons.push(r.error) } }
      // The rest are counted too: a stop must not make them vanish from the total.
      } catch (e) { failed += ids.length - i; reasons.push(e instanceof Error ? e.message : 'Writing stopped.'); break }
      if (!quiet) setFinding({ stage: 'Writing messages', done: Math.min(ids.length, i + 4), total: ids.length })
    }
    return { ok, failed, reasons, okIds }
  }

  /** "1 draft could not be written: <why>", with each different reason once. */
  function notWritten(n: number, reasons: string[], what = 'could not be written'): string {
    const why = Array.from(new Set(reasons))
    return `${n} draft${n === 1 ? '' : 's'} ${what}${why.length ? `: ${why.slice(0, 2).join(' ')}${why.length > 2 ? ` And ${why.length - 2} other reason${why.length === 3 ? '' : 's'}.` : ''}` : '.'}`
  }

  /** Judge every brand not yet judged against the saved niche, five at a time. */
  async function judge(list: Brand[]): Promise<{ fit: number; no: number; failed: number }> {
    let fit = 0, no = 0, failed = 0
    if (free) return { fit, no, failed }
    const ids = list.map(b => b.brand_id).slice(0, 80)
    setFinding({ stage: 'Reading websites and checking fit', done: 0, total: ids.length })
    for (let i = 0; i < ids.length; i += 5) {
      const chunk = ids.slice(i, i + 5)
      try {
        const d = await api({ action: 'match', brandIds: chunk })
        for (const r of (d.results || []) as Array<{ ok: boolean; fit?: boolean }>) { if (!r.ok) failed++; else if (r.fit) fit++; else no++ }
      } catch (e) { failed += ids.length - i; toast.error(e instanceof Error ? e.message : 'Fit check failed'); break }
      setFinding({ stage: 'Reading websites and checking fit', done: Math.min(ids.length, i + 5), total: ids.length })
    }
    return { fit, no, failed }
  }

  /** Find brands: SCOUT searches TRYBE, MVP judges the fit. `auto` is the
   *  daily run: it also drafts the best ones into Ready to send. */
  async function findBrands(auto = false) {
    if (access !== 'granted') { toast.error('Allow SCOUT on TRYBE first'); return }
    if (!core.trim()) { toast.error('Write your core message first'); go('find'); return }
    if (!(await saveSettings(true))) return
    const notes: string[] = []
    setFindNotes([])
    try {
      let collected = true
      if (canHarvest) collected = await collectAndShortlist(notes)
      else await scanTrybe(notes)
      // TRYBE COULD NOT BE READ: said, and the day is not marked done, so the
      // next visit tries again instead of waiting twenty hours.
      if (!collected) {
        notes.push(auto ? 'Today\u2019s brands were not found because TRYBE could not be read. MVP tries again the next time this page opens.' : 'No brands found: TRYBE could not be read.')
        return
      }
      const d = await load()
      const all: Brand[] = d?.brands || brands
      const key = prefsKey(d?.settings?.categories || cats, d?.settings?.keywords || kws)
      const toJudge = all.filter(b => (b.status === 'new' || b.status === 'not_fit') && b.fit_prefs !== key)
      if (toJudge.length) {
        const j = await judge(toJudge)
        notes.push(hasNiche
          ? `MVP checked ${j.fit + j.no} against your niche from their websites: ${j.fit} fit, ${j.no} do not.${j.failed ? ` ${j.failed} could not be checked and are tried again next time.` : ''}`
          : `${j.fit} listed. Pick categories or keywords so MVP only lists brands that fit.`)
      }
      const after = await load()
      const list: Brand[] = ((after?.brands || []) as Brand[]).filter(b => b.status === 'new' && b.fit_prefs === key).sort((a, b) => priority(b) - priority(a))
      setSelected(new Set(list.slice(0, DAILY_FIND).map(b => b.brand_id)))
      if (auto) {
        const room = Math.max(0, DAILY_FIND - ((after?.brands || []) as Brand[]).filter(b => b.status === 'drafted').length)
        const pick = list.slice(0, room).map(b => b.brand_id)
        if (pick.length) {
          const r = await draftIds(pick)
          notes.push(`Today's drafts: ${r.ok} added to Ready to send.${r.failed ? ` ${notWritten(r.failed, r.reasons)}` : ''}`)
        } else notes.push(room ? 'No new brands that fit today, so nothing was added to the queue.' : 'Ready to send already holds today’s 20.')
        await api({ action: 'found' }).catch(() => null)
        setLastFindAt(new Date().toISOString())
        await load()
        // Only from Find brands or Ready to send: never away from a reply
        // being typed in the Inbox or a list being read in Sent.
        setTab(t => (t === 'find' || t === 'queue' ? 'queue' : t))
      }
    } catch (e) {
      notes.push(e instanceof Error ? e.message : 'Finding brands failed.')
    } finally {
      setFinding(null)
      setFindNotes(notes)
      // THE DAILY FIND SAYS HOW IT WENT wherever the creator is (review
      // 2026-10-24: its result only showed on Find brands and Ready to send).
      if (auto && notes.length) {
        const last = notes[notes.length - 1]
        if (/not found|could not|failed/i.test(last)) toast.warning(last, { duration: 12000 })
        else toast.success(last, { duration: 8000 })
      }
    }
  }

  /** SCOUT 1.41.2+: collect TRYBE's whole list when MVP's copy is a day old,
   *  then search MVP's copy for the niche. TRYBE's own search is not used: it
   *  does not find brands by what they sell. */
  async function collectAndShortlist(notes: string[]): Promise<boolean> {
    const ok = await collectFromTrybe(notes, false)
    if (!ok) return false
    setFinding({ stage: 'Searching every TRYBE brand for your niche' })
    const sl = await api({ action: 'shortlist', limit: SCAN_READ })
    notes.push(hasNiche
      ? (sl.added ? `MVP searched its copy of TRYBE for your niche and took the best ${sl.added} brands you have not seen to the fit check.` : 'MVP searched its copy of TRYBE and found no new brands matching your niche. Try more keywords or categories.')
      : `${sl.added} brands taken, rated on TRYBE, in its Top 100 and running Meta ads first. Pick a niche to search by it.`)
    return true
  }

  /** SCOUT collects TRYBE's whole list when MVP's copy is a day old, or now
   *  when `force`. */
  /** False only when TRYBE could not be read and MVP has no copy to use. */
  async function collectFromTrybe(notes: string[], force: boolean): Promise<boolean> {
    const last = directory?.lastCollectedAt ? Date.parse(directory.lastCollectedAt) : 0
    // Counts that failed to load say nothing about the copy's age: it is used
    // as it is, not collected again (143 pages) because of it.
    const countFailed = !directory && !!directoryWhy
    if (force || (!countFailed && (!directory?.brands || Date.now() - last > RECOLLECT_MS))) {
      setFinding({ stage: 'SCOUT is collecting every brand on TRYBE, in a tab behind this one' })
      const h = await requestTrybeHarvest().catch((e: unknown) => ({ items: [] as unknown[], error: `SCOUT did not answer: ${e instanceof Error ? e.message : 'no answer'}` } as Awaited<ReturnType<typeof requestTrybeHarvest>>))
      const items = h.items || []
      if (!items.length) {
        const why: Record<string, string> = {
          'no-access': 'SCOUT is not allowed on TRYBE yet. Press Allow SCOUT on TRYBE.',
          'not-signed-in': 'TRYBE showed its sign-in page. Sign in to TRYBE in this Chrome, then press Find brands again.',
          'no-sign-in-found': 'SCOUT opened TRYBE but could not find your TRYBE sign-in in this Chrome. Open jointrybe.com, make sure you are signed in, then press Find brands again.',
          'refused-401': 'TRYBE refused the brand list with your sign-in (401). Sign out of TRYBE and back in, then press Find brands again.',
          'refused-403': 'TRYBE refused the brand list with your sign-in (403). Sign out of TRYBE and back in, then press Find brands again.',
          'no-brands': 'SCOUT reached TRYBE but its brand list came back empty.',
          timeout: 'SCOUT ran out of time collecting the TRYBE list.',
        }
        notes.push(why[h.error || ''] || `SCOUT could not collect the TRYBE list: ${h.error || 'no answer'}.`)
        if (!directory?.brands && !countFailed) return false
        if (countFailed) return true
        notes.push(`Using MVP's copy from ${directory?.lastCollectedAt ? new Date(directory.lastCollectedAt).toLocaleString() : 'earlier'} instead.`)
      } else {
        let saved = 0, withSite = 0
        let keys: string[] = []
        const STEP = 250
        // YOUR JOINED BRANDS (Seb, 2026-10-16): TRYBE's Discover list leaves
        // them out, so MVP is told them, or nothing is marked as left.
        const joinedIds = canMyBrands ? await readJoinedBrandIds() : null
        if (joinedIds == null) notes.push('SCOUT could not read the brands you joined on TRYBE, so this collection marks no brand as left TRYBE.')
        const parts = Math.ceil(items.length / STEP)
        for (let i = 0; i < items.length; i += STEP) {
          setFinding({ stage: 'Saving the TRYBE brands to MVP', done: i, total: items.length })
          const lastChunk = i + STEP >= items.length
          // SAVED AGAIN WHEN THE CONNECTION DROPS (each save replaces the same
          // brands, so asking twice does no harm), and a save that still fails
          // says which part, so it is never mistaken for SCOUT's collecting.
          const d = await api({
            action: 'directory', items: items.slice(i, i + STEP),
            ...(i === 0 && h.categories ? { categories: h.categories } : {}),
            // Only a whole collection lets MVP wait a day before the next.
            ...(lastChunk ? { collected: { complete: h.complete === true, pages: h.pages, totalPages: h.totalPages }, joined: joinedIds == null ? { read: false } : { read: true, ids: joinedIds } } : {}),
          }, { retry: true }).catch((e: unknown) => { throw new Error(`SCOUT collected ${items.length.toLocaleString()} entries, but MVP could not save part ${i / STEP + 1} of ${parts}${saved ? ` (${saved.toLocaleString()} brands saved before it)` : ''}: ${e instanceof Error ? e.message : 'no answer'}`) })
          saved += d.saved || 0; withSite += d.withWebsite || 0
          if (!keys.length && Array.isArray(d.keys)) keys = d.keys
        }
        notes.push(`SCOUT collected ${items.length.toLocaleString()} entries from ${h.pages ?? '?'} of ${h.totalPages ?? '?'} pages (TRYBE lists ${h.total != null ? h.total.toLocaleString() : '?'}). MVP saved ${saved.toLocaleString()} brands, ${withSite.toLocaleString()} with a website.`)
        // A GAP IS SAID AS ONE (SCOUT 1.75.1): a page TRYBE failed on is
        // stepped over, so the collection is not whole but did not stop.
        const gaps = Array.isArray(h.skipped) ? h.skipped.filter((x) => typeof x === 'string').slice(0, 5) : []
        if (gaps.length) notes.push(`TRYBE failed on page${gaps.length === 1 ? '' : 's'} ${gaps.join(', ')} after SCOUT asked 4 times, so the brands on ${gaps.length === 1 ? 'it' : 'them'} were not collected this time.`)
        if (h.complete !== true && (h.error || !gaps.length)) notes.push(`SCOUT stopped at page ${h.pages ?? '?'} of ${h.totalPages ?? '?'}${h.error ? ` (${h.error})` : ''}. What it collected is kept, and the next Find brands collects again.`)
        else if (h.complete !== true) notes.push('What it collected is kept, and the next Find brands collects again.')
        if (!saved) notes.push(`MVP could not read the TRYBE entries. Fields TRYBE sent: ${keys.join(', ') || 'none'}.`)
        else if (!withSite) notes.push(`The TRYBE list carried no websites, so MVP matches on the TRYBE description for now. Fields TRYBE sent: ${keys.join(', ')}.`)
      }
    } else {
      notes.push(directory ? `Using MVP's copy of TRYBE (${directory.brands.toLocaleString()} brands, collected ${new Date(directory.lastCollectedAt!).toLocaleString()}).` : 'Using MVP\u2019s copy of TRYBE (its count did not load just now).')
    }
    return true
  }

  /** Older SCOUT: read TRYBE's Discover screen brand by brand. */
  async function scanTrybe(notes: string[]) {
    setFinding({ stage: canSearchTrybe && hasNiche ? 'SCOUT is searching TRYBE for your keywords and categories' : 'SCOUT is reading TRYBE’s Discover Brands' })
    const res = await requestTrybeScan(brands.map(b => b.name), SCAN_READ, canSearchTrybe ? kws : [], canSearchTrybe ? cats : [])
    for (const p of res.passes || []) notes.push(passWords(p))
    if (!res.ok) {
      const why: Record<string, string> = {
        'no-access': 'SCOUT is not allowed on TRYBE yet. Press Allow SCOUT on TRYBE.',
        'not-signed-in': 'TRYBE opened its sign-in page. Sign in to TRYBE in this browser, then try again.',
        'discover-not-found': 'SCOUT could not find Discover Brands. TRYBE may have changed the page.',
        'no-rows': 'SCOUT opened Discover Brands but saw no brand rows on it.',
        timeout: 'SCOUT ran out of time reading TRYBE. What it read so far is kept.',
      }
      notes.push(why[res.error || ''] || `SCOUT could not read TRYBE: ${res.error || 'no answer'}.`)
    }
    const got = res.brands || []
    if (got.length) {
      const d = await api({ action: 'import', brands: got })
      notes.push(`SCOUT read ${got.length} brand${got.length === 1 ? '' : 's'}: ${d.added} new to MVP, ${d.already} TRYBE already shows as requested.`)
    } else if (res.ok) {
      notes.push(`No brands you have not seen yet (${res.listed ?? 0} listed on TRYBE).`)
    }
    if (res.failures?.length) notes.push(`${res.failures.length} could not be opened on TRYBE (${res.failures.slice(0, 3).map(f => f.name).join(', ')}${res.failures.length > 3 ? '...' : ''}).`)
  }

  // THE DAILY FIND. Once a day, when this page is opened with SCOUT allowed
  // and a niche saved, MVP and SCOUT find and draft up to 20 brands that fit.
  useEffect(() => {
    if (preview || free || loading || autoRan.current || access !== 'granted' || !saved || !saved.dailyFind || running || finding || dailyRunning) return
    // The daily search when one is saved; before that, the niche, as it was.
    if (!saved.core.trim() || (!dailySearch && savedKey === prefsKey([], []))) return
    const last = lastFindAt ? Date.parse(lastFindAt) : 0
    if (Date.now() - last < RECOLLECT_MS) return
    // Not before SCOUT's TRYBE tab is open: every read would fail first.
    if (ownTab && trybeTab !== 'open') return
    autoRan.current = true
    if (dailySearch) {
      toast(`Taking today\u2019s ${DAILY_FIND} brands from your daily search. This takes a few minutes; you can keep working.`, { duration: 9000 })
      void runDaily(true)
      return
    }
    toast('Finding today\u2019s brands that fit your niche. This takes a few minutes; you can keep working.', { duration: 9000 })
    void findBrands(true)
  }, [loading, access, saved, lastFindAt, savedKey, ownTab, trybeTab, dailySearch]) // eslint-disable-line react-hooks/exhaustive-deps

  // Searched again a moment after each change to the categories or keywords.
  // A COUNT THAT FAILED IS NOT AN EMPTY COPY (Seb, 2026-12-24: "Where do I
  // pick my niches?" The niches sit beside the brand list, and a failed
  // count put up the empty-copy card, with no niche to pick, instead).
  const hasDirectory = (!!directory && directory.brands > 0) || (!directory && !!directoryWhy)
  const catsKey = cats.join('|'), kwsKey = kws.join('|')
  useEffect(() => {
    // My top 100 ranks the list itself while it runs (runTop100): the same
    // heavy ranking twice at once is never asked for.
    if (!hasDirectory || top100Busy) return
    const id = ++liveReq.current
    setLiveLoading(true)
    const t = setTimeout(async () => {
      try {
        const d = await api({ action: 'browse', categories: cats, keywords: kws, limit: 60, includeMine: showMine, sort: sortBy, payType, filters, name: nameQ.trim(), ...(prioritiesEdited ? { priorities } : {}), joinedIds: joinedIds ?? [], joinedRead: !!joinedIds,
          ...(top100 ? { top100: { categories: top100.profile.categories, keywords: top100.profile.keywords, joined: top100.joined } } : {}) })
        if (id !== liveReq.current) return // a newer search has started
        setLive(liveOf(d))
        // The saved priorities, until the creator changes them on this visit.
        if (!prioritiesEdited && d.priorities) setPriorities(d.priorities)
        setLiveError(null)
        // TICKS ARE KEPT WHEN THE FILTERS CHANGE (Seb, 2026-12-15): a brand
        // ticked under other filters stays ticked; only one this list shows as
        // already written or sent is let go.
        setLivePick(p => new Set(Array.from(p).filter(x => !(d.brands || []).some((b: LiveBrand) => b.brand_id === x && TAKEN.includes(b.status as Brand['status'])))))
      } catch (e) {
        if (id === liveReq.current) setLiveError(e instanceof Error ? e.message : 'The live search failed.')
      } finally {
        if (id === liveReq.current) setLiveLoading(false)
      }
    }, 350)
    return () => clearTimeout(t)
  }, [hasDirectory, catsKey, kwsKey, liveNonce, showMine, sortBy, payType, JSON.stringify(filters), nameQ.trim(), prioritiesEdited ? JSON.stringify(priorities) : '', top100 ? JSON.stringify(top100.profile) : '', !!top100Busy, joinedIds ? joinedIds.length : -1]) // eslint-disable-line react-hooks/exhaustive-deps

  // SENDS SAMPLES, READ THROUGH SCOUT (owner's decision, 2026-12-07: TRYBE
  // data reaches MVP only through members' SCOUT). With the Sends samples
  // filter on, the search names the brands whose product list on TRYBE MVP
  // has not read in a week; SCOUT reads them from the TRYBE tab, a few at a
  // time (lib/trybe-public), MVP keeps them, and the search runs again. Each
  // brand is asked once a visit. An older SCOUT, or lists that could not be
  // read, are said under the list, never shown as "no samples".
  const catalogTried = useRef(new Set<string>())
  const [catalogBusy, setCatalogBusy] = useState<string | null>(null)
  const [catalogNote, setCatalogNote] = useState<string | null>(null)
  const catalogKey = (live?.catalogToRead ?? []).join(',')
  useEffect(() => {
    const ids = (live?.catalogToRead ?? []).filter((id) => !catalogTried.current.has(id)).slice(0, CATALOG_ROUND)
    if (!ids.length || catalogBusy || top100Busy || liveLoading || preview) return
    if (!canRequests) { setCatalogNote(`${ids.length === 1 ? 'A brand' : `${ids.length} brands`} here not checked for samples yet: SCOUT reads that from TRYBE, and TRYBE is not open with SCOUT in this Chrome.`); return }
    if (!scoutAtLeast(scoutVersion, SCOUT_TRYBE_PUBLIC_MIN_VERSION)) { setCatalogNote(`${ids.length === 1 ? 'A brand' : `${ids.length} brands`} here not checked for samples yet: the brands\u2019 products on TRYBE refresh with the newest SCOUT.`); return }
    ids.forEach((id) => catalogTried.current.add(id))
    void (async () => {
      setCatalogBusy(`Reading ${ids.length} brand${ids.length === 1 ? '' : 's'}\u2019 products on TRYBE through SCOUT, to see which take sample requests`)
      const r = await readCatalogsThroughScout(ids, {
        ask: (m, path) => requestTrybeApi(m, path),
        keep: async (items) => { try { const d = await api({ action: 'trybe_public', items }); return { ok: true, kept: Number(d.kept) || 0 } } catch (e) { return { ok: false, error: e instanceof Error ? e.message : 'no answer' } } },
        stop: () => leftRef.current,
        onProgress: (done, total) => setCatalogBusy(`Reading brands\u2019 products on TRYBE through SCOUT: ${done} of ${total}`),
      })
      setCatalogBusy(null)
      setCatalogNote(r.updateScout || r.refused || r.keptError || r.failed ? catalogRunWords(r, ids.length) : null)
      // Searched again with what SCOUT read.
      if (r.kept) setLiveNonce((n) => n + 1)
    })()
  }, [catalogKey, catalogBusy, top100Busy, liveLoading, preview, canRequests, scoutVersion]) // eslint-disable-line react-hooks/exhaustive-deps

  /** What the page keeps from a search's answer. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function liveOf(d: any): NonNullable<typeof live> {
    return { brands: d.brands || [], matched: d.matched ?? 0, capped: !!d.capped, hiddenMine: d.hiddenMine ?? 0, payUnknown: d.payUnknown ?? 0, payOther: d.payOther ?? 0,
      hiddenBy: d.hiddenBy, blankBy: d.blankBy, unknownBy: d.unknownBy, amazonNotes: d.amazonNotes, amazonVideos: d.amazonVideos, rawKeys: d.rawKeys, prioritiesSaved: d.prioritiesSaved, starsSaved: d.starsSaved,
      // EVERY FIELD THE PAGE READS IS COPIED HERE (2026-10-21): Your mix,
      // the spend note, the crowd window and the read counts were sent and
      // read but never copied, so none of them ever showed.
      crowdDays: d.crowdDays ?? null, spendKnown: d.spendKnown ?? null, mix: d.mix ?? null,
      readCounts: d.readCounts, metaTodo: d.metaTodo, creatorsKnown: d.creatorsKnown, nameSearch: d.nameSearch ?? null, top100: d.top100 ?? null, tally: d.tally ?? null,
      catalogToRead: Array.isArray(d.catalogToRead) ? d.catalogToRead.map(String) : [] }
  }

  /** MY TOP 100: the TRYBE brands the creator works with (SCOUT), then their
   *  work read into a profile (top100_profile), then the list is theirs. */
  async function runTop100() {
    let note: string | null = null
    let myBrands: Array<{ id: string; name: string; submitted: number | null; earnings: number | null }> = []
    try {
      setTop100Busy('Reading the TRYBE brands you work with')
      setTop100Error(null)
      // THE FULL LIST TIMED OUT (Seb's run, 2026-11-06): the last 30 days are
      // asked next (a lighter read), then the list SCOUT read last time, each
      // said for what it is. Only with none of them are those brands not left out.
      const stats = (period: string) => requestTrybeApi('GET', `/backend/api/creator/v2/brands/stats?period=${period}`).catch(() => ({ ok: false as const, error: 'SCOUT did not answer.', json: undefined }))
      const toMine = (json: unknown) => readBrandStats(json).map(b => ({ id: b.id, name: b.name, submitted: b.submitted, earnings: b.earnings }))
      const KEPT = 'mvp.top100.myBrands'
      const r = await stats('all')
      if (r.ok && r.json != null) {
        myBrands = toMine(r.json)
        try { localStorage.setItem(KEPT, JSON.stringify({ at: Date.now(), brands: myBrands })) } catch { /* the next run reads TRYBE again */ }
      } else {
        const why = ('error' in r && r.error) || 'no answer'
        const r30 = await stats('30d')
        let kept: { at: number; brands: typeof myBrands } | null = null
        try { const v = JSON.parse(localStorage.getItem(KEPT) || 'null'); if (v && Array.isArray(v.brands) && Number.isFinite(v.at)) kept = v } catch { /* none kept */ }
        if (r30.ok && r30.json != null) {
          const recent = toMine(r30.json)
          const seen = new Set(recent.map(b => b.id))
          myBrands = [...recent, ...(kept?.brands ?? []).filter(b => !seen.has(b.id))]
          note = `SCOUT could not read all the brands you work with on TRYBE (${why}), so MVP left out the ${recent.length} you worked with in the last 30 days${kept ? ` and the ${myBrands.length - recent.length} more it read on ${new Date(kept.at).toLocaleDateString()}` : ''}. An older brand of yours can still be on the list.`
        } else if (kept) {
          myBrands = kept.brands
          note = `SCOUT could not read the brands you work with on TRYBE (${why}), so MVP left out the ${kept.brands.length} it read on ${new Date(kept.at).toLocaleDateString()}. A brand you joined since can still be on the list.`
        } else {
          note = `SCOUT could not read the brands you work with on TRYBE (${why}), so MVP read your posts, messages and samples only, and could not leave those brands out. Press My top 100 again in a minute.`
        }
      }
      setTop100Busy('Reading your blog posts, social pushes, messages and samples')
      const d = await api({ action: 'top100_profile', myBrands })
      setLivePick(new Set())
      const joined = myBrands.map(b => b.id)
      setTop100({ profile: d.profile, counts: d.counts, joined, note })
      // ── AD SPEND ON META, COUNTED WHERE IT IS NOT YET (Seb, 2026-11-06: "as
      // long as we see that they're spending money on meta ads"). The best
      // fits MVP has no Meta count for are counted by SCOUT, a round at a
      // time, until 100 pass or there are none left; Stop shows the list as
      // it stands. A count that could not be made is said, never guessed.
      top100Stop.current = false
      setTop100Error(null)
      const ask = { action: 'browse', categories: [], keywords: [], limit: TOP100, top100: { categories: d.profile.categories, keywords: d.profile.keywords, joined } }
      let metaNote: string | null = null
      // SAMPLES, READ THROUGH SCOUT (owner's decision, 2026-12-07: TRYBE data
      // reaches MVP only through members' SCOUT). The product lists MVP has
      // not read in a week are named by the ranking; SCOUT reads them from the
      // TRYBE tab, a few at a time, MVP keeps them, and the list is ranked
      // again. An older SCOUT, or a read that failed, is said in the note.
      let samplesNote: string | null = null
      const canCatalogs = canRequests && scoutAtLeast(scoutVersion, SCOUT_TRYBE_PUBLIC_MIN_VERSION)
      let catalogsHalted = false
      let catalogRounds = 0
      let unread = Infinity
      for (let round = 0; round < META_ROUNDS_MAX; round++) {
        setTop100Busy(round ? 'Ranking again with what MVP just checked' : 'Ranking TRYBE for you and checking which brands take sample requests')
        const b = await api(ask)
        liveReq.current++
        setLive(liveOf(b)); setLiveLoading(false)
        const t = b.top100
        if (!t || t.kept >= TOP100 || top100Stop.current || leftRef.current) break
        const lists = (Array.isArray(b.catalogToRead) ? (b.catalogToRead as string[]) : []).slice(0, CATALOG_ROUND)
        if (lists.length && !catalogsHalted) {
          if (!canCatalogs) {
            catalogsHalted = true
            samplesNote = `${lists.length === 1 ? 'A brand' : `${lists.length} brands`} not checked for samples yet: the brands\u2019 products on TRYBE refresh with the newest SCOUT.`
          } else {
            setTop100Busy(`Reading ${lists.length} brands\u2019 products on TRYBE through SCOUT, to see which take sample requests (${t.kept} of ${TOP100} so far)`)
            const cr = await readCatalogsThroughScout(lists, {
              ask: (m, path) => requestTrybeApi(m, path),
              keep: async (items) => { try { const d = await api({ action: 'trybe_public', items }); return { ok: true, kept: Number(d.kept) || 0 } } catch (e) { return { ok: false, error: e instanceof Error ? e.message : 'no answer' } } },
              stop: () => top100Stop.current || leftRef.current,
              onProgress: (done, total) => setTop100Busy(`Reading brands\u2019 products on TRYBE through SCOUT: ${done} of ${total} (${t.kept} of ${TOP100} so far)`),
            })
            if (cr.updateScout || cr.refused || cr.keptError || cr.failed || !cr.kept) samplesNote = catalogRunWords(cr, lists.length)
            if (cr.updateScout || cr.refused || cr.keptError || !cr.kept) catalogsHalted = true
            // Ranked again with what SCOUT just read; these rounds do not use up the Meta rounds.
            if (cr.kept && !top100Stop.current && !leftRef.current && catalogRounds < CATALOG_ROUNDS_MAX) { catalogRounds++; round--; continue }
          }
        }
        // Product lists still to read for samples are read on the next
        // ranking, as long as each one reads more.
        const moreSamples = (t.samplesToRead ?? 0) > 0 && t.samplesToRead < unread
        unread = t.samplesToRead ?? 0
        if (!t.toCount?.length) { if (moreSamples) continue; break }
        const batch = (t.toCount as Array<{ brand_id: string; name: string }>).slice(0, META_ROUND)
        setTop100Busy(`Checking ${batch.length} more brands for Meta ads (${t.kept} of ${TOP100} so far)`)
        const run = await readMetaAds(batch.map(x => ({ brandId: x.brand_id, name: x.name })), {
          onProgress: (done, total) => setTop100Busy(`Checking brands for Meta ads: ${done} of ${total} (${t.kept} of ${TOP100} so far)`),
          gone: () => leftRef.current, stop: () => top100Stop.current,
        })
        if (run.stopped && !top100Stop.current) { metaNote = metaAdsWords(run, scoutVersion).text; break }
        if (!run.read && !run.noCount) { metaNote = metaAdsWords(run, scoutVersion).text; break }
      }
      if (metaNote) setTop100(x => (x ? { ...x, note: [x.note, `Meta ads: ${metaNote}`].filter(Boolean).join(' ') } : x))
      if (samplesNote) setTop100(x => (x ? { ...x, note: [x.note, `Samples: ${samplesNote}`].filter(Boolean).join(' ') } : x))
    } catch (e) {
      const why = e instanceof Error ? e.message : 'no answer'
      setTop100Error(why)
      toast.error(`My top 100 did not finish: ${why}`, { duration: 12000 })
    } finally {
      setTop100Busy(null)
    }
  }

  // NOT IN MVP'S COPY: TRYBE ITSELF IS ASKED (Seb, 2026-11-05: Alphatech
  // Apparel found on TRYBE's own search, 0 here). Once per name, through
  // SCOUT, reading TRYBE's brand list by that name. What it finds is kept in
  // the copy like any collection and the search runs again; what it does not
  // find, or could not ask, is said.
  useEffect(() => {
    const q = live?.nameSearch?.query
    if (!q || liveLoading || (live?.matched ?? 0) > 0) return
    const key = nameKey(q)
    if (key.length < 2 || lookedUp.current.has(key)) return
    lookedUp.current.add(key)
    void (async () => {
      setNameLookup({ query: q, state: 'asking' })
      let answered = false
      let note: string | null = null
      try {
        for (const param of TRYBE_SEARCH_PARAMS) {
          const r = await requestTrybeApi('GET', trybeSearchPath(param, q)).catch(() => ({ ok: false as const, error: 'SCOUT did not answer.' }))
          if (!r.ok) {
            note = ('error' in r && r.error) || `TRYBE answered ${'status' in r ? r.status : 'nothing'}`
            // SCOUT or TRYBE not reachable: every other way would fail the same.
            if (!answered) break
            continue
          }
          answered = true
          const hits = brandsNamed(r.json, q)
          if (hits.length) {
            await api({ action: 'directory', items: hits.map((h) => h.raw) })
            setNameLookup({ query: q, state: 'found', names: hits.map((h) => h.name) })
            setLiveNonce((n) => n + 1)
            return
          }
        }
        setNameLookup({ query: q, state: answered ? 'none' : 'failed', note })
      } catch (e) {
        setNameLookup({ query: q, state: 'failed', note: e instanceof Error ? e.message : 'MVP could not keep what TRYBE answered.' })
      }
    })()
  }, [live, liveLoading]) // eslint-disable-line react-hooks/exhaustive-deps

  // Read once a visit, when SCOUT can: Standing counts and filters Joined from it.
  useEffect(() => {
    if (!canMyBrands || joinedIds) return
    let off = false
    void readJoinedBrandIds().then((ids) => { if (!off && ids) setJoinedIds(ids) }).catch(() => { /* Joined stays not known */ })
    return () => { off = true }
  }, [canMyBrands]) // eslint-disable-line react-hooks/exhaustive-deps

  /** A priority changed: Best bets ranks by it at once, and it is saved a
   *  moment later. A save that failed is said; the ranking still uses it. */
  function changePriorities(p: Priorities) {
    setPriorities(p); setPrioritiesEdited(true); setSortBy('picks')
    if (prioritiesSave.current) clearTimeout(prioritiesSave.current)
    prioritiesSave.current = setTimeout(() => {
      api({ action: 'priorities', priorities: p })
        .then(() => setPrioritiesNote({ text: 'Saved. Best bets ranks by these.', tone: 'ok' }))
        .catch((e) => setPrioritiesNote({ text: `Used for this visit, not saved: ${e instanceof Error ? e.message : 'the save failed'}`, tone: 'warn' }))
    }, 700)
  }

  /** Star a brand, or unstar it. True when it was saved. */
  async function star(b: LiveBrand): Promise<boolean> {
    const on = !b.starred
    setLive(l => l && { ...l, brands: l.brands.map(x => x.brand_id === b.brand_id ? { ...x, starred: on } : x) })
    try { await api({ action: 'star', brandId: b.brand_id, on }); return true } catch (e) {
      setLive(l => l && { ...l, brands: l.brands.map(x => x.brand_id === b.brand_id ? { ...x, starred: !on } : x) })
      toast.error(`Not ${on ? 'starred' : 'unstarred'}: ${e instanceof Error ? e.message : 'the save failed'}`)
      return false
    }
  }

  /** Pass on a brand from the live list (Oink's Pass), or undo it. */
  async function pass(b: LiveBrand): Promise<boolean> {
    const undo = b.status === 'skipped'
    try {
      const d = await api({ action: undo ? 'unskip' : 'pass', brandId: b.brand_id })
      setLive(l => l && { ...l, brands: l.brands.map(x => x.brand_id === b.brand_id ? { ...x, status: d.status } : x) })
      setLivePick(p => { const n = new Set(p); n.delete(b.brand_id); return n })
      toast.success(undo ? `${b.name} is back on the list` : `Passed on ${b.name}. It leaves the list next time it loads.`)
      return true
    } catch (e) { toast.error(`${undo ? 'Not brought back' : 'Not passed'}: ${e instanceof Error ? e.message : 'the save failed'}`); return false }
  }

  /** Draft the brands ticked in the live list into Ready to send. */
  /** Put these brands on the list and write their requests. Returns the ids
   *  written, so a list they leave (Star brands) can say where they went. */
  /** THE AMAZON REQUEST (Match my Amazon, lib/amazon-request): the member's
   *  Amazon message with the videos ticked for each brand, written by the
   *  Match my Amazon route, four at a time, counted like draftIds. */
  async function draftAmazon(ids: string[], ask: { message: string; videos: Record<string, string[]> }): Promise<{ ok: number; failed: number; reasons: string[]; okIds: string[] }> {
    let ok = 0, failed = 0
    const reasons: string[] = [], okIds: string[] = []
    setFinding({ stage: 'Writing your Amazon message for each brand', done: 0, total: ids.length })
    for (let i = 0; i < ids.length; i += 4) {
      const chunk = ids.slice(i, i + 4)
      try {
        const res = await fetch('/api/labs/amazon-match', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'draft', brandIds: chunk, message: ask.message, videos: Object.fromEntries(chunk.map((id) => [id, ask.videos[id] || []])) }), signal: AbortSignal.timeout(45_000) })
        const d = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(d.error || `MVP answered ${res.status}`)
        for (const r of (d.results || []) as Array<{ brandId: string; ok: boolean; error?: string }>) { if (r.ok) { ok++; okIds.push(r.brandId) } else { failed++; if (r.error) reasons.push(r.error) } }
      } catch (e) { failed += ids.length - i; reasons.push(e instanceof Error ? e.message : 'Writing stopped.'); break }
      setFinding({ stage: 'Writing your Amazon message for each brand', done: Math.min(ids.length, i + 4), total: ids.length })
    }
    return { ok, failed, reasons, okIds }
  }

  async function draftPicked(only?: string[], ask?: { message: string; videos: Record<string, string[]> }): Promise<string[]> {
    const asked = only || Array.from(livePick)
    // NEVER A SECOND REQUEST (lib/trybe-standing): a brand you work with, that
    // invited you, or that you already asked on TRYBE is never written to.
    const ids = asked.filter((id) => !noNewRequest(standingOf({ brand_id: id, name: '' }, myStanding)))
    if (ids.length < asked.length) toast.message(`${asked.length - ids.length} left out: you already work with ${asked.length - ids.length === 1 ? 'it, it invited you, or you already asked it' : 'them, they invited you, or you already asked them'} on TRYBE.`)
    if (!ids.length) { if (!asked.length) toast.message('Tick the brands to draft first.'); return [] }
    // The Amazon message stands on its own: the core message is needed only for the usual one.
    if (!core.trim() && !(ask && ids.every((id) => id in ask.videos))) { toast.error('Write your core message first'); return [] }
    if (core.trim() && !(await saveSettings(true))) return []
    unsavedCoreSaid()
    let written: string[] = []
    try {
      setFinding({ stage: 'Putting the brands you picked on your list' })
      const a = await api({ action: 'adopt', brandIds: ids })
      const ready: string[] = a.ready || []
      // From Match my Amazon: the brands given videos get the Amazon message, the rest the usual one.
      const viaAmazon = ask ? ready.filter((id) => id in ask.videos) : []
      const usual = ready.filter((id) => !viaAmazon.includes(id))
      const none = { ok: 0, failed: 0, reasons: [] as string[], okIds: [] as string[] }
      const ra = ask && viaAmazon.length ? await draftAmazon(viaAmazon, ask) : none
      const ru = usual.length ? await draftIds(usual) : none
      const r = { ok: ra.ok + ru.ok, failed: ra.failed + ru.failed, reasons: [...ra.reasons, ...ru.reasons], okIds: [...ra.okIds, ...ru.okIds] }
      written = r.okIds
      if (r.failed) toast.error(notWritten(r.failed, r.reasons), { duration: 15000 })
      // Written from a list that stays open (Star brands, a brand's details):
      // the brand leaves that list, so the toast says where it went and opens it.
      if (r.ok) { if (only) toast.success(`${r.ok} added to Ready to send`, { duration: 10000, action: { label: 'Open Ready to send', onClick: () => go('queue') } }); else { toast.success(`${r.ok} added to Ready to send`); go('queue') } }
      if (!ready.length) toast.message(only?.length === 1 ? 'That brand is already in Ready to send or sent.' : 'None of those could be drafted: they are already in your queue or sent.')
      if (!only) setLivePick(new Set())
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Drafting failed')
    } finally {
      setFinding(null)
      await load()
      setLiveNonce(n => n + 1)
    }
    return written
  }

  /** A box ticked or unticked by hand in the live list (table, cards or For
   *  you). Ticked with Write as I tick on, the brand waits a moment for any
   *  more ticks, then its message is written. */
  function pickLive(id: string, yes: boolean) {
    setLivePick(p => { const n = new Set(p); if (yes) n.add(id); else n.delete(id); return n })
    if (yes && autoWrite && !preview) { autoQueue.current.add(id); setAutoBump(x => x + 1) }
    else autoQueue.current.delete(id)
  }

  useEffect(() => {
    if (!autoBump || autoBusy || !autoQueue.current.size) return
    const t = setTimeout(() => void writeTicked(), 1200)
    return () => clearTimeout(t)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoBump, autoBusy])

  /** The brands ticked since the last write, written into Ready to send. The
   *  row then shows its message is written (and Send now where it has one);
   *  a brand that could not be written stays ticked, with the reason. */
  async function writeTicked() {
    const asked = Array.from(autoQueue.current).slice(0, 8)
    if (!asked.length) return
    asked.forEach(id => autoQueue.current.delete(id))
    setAutoBusy(true)
    try {
      const ids = asked.filter((id) => !noNewRequest(standingOf({ brand_id: id, name: '' }, myStanding)))
      if (ids.length < asked.length) setLivePick(p => { const n = new Set(p); asked.filter(id => !ids.includes(id)).forEach(id => n.delete(id)); return n })
      if (!ids.length) { setAutoNote({ tone: 'warn', text: 'Not written: you already work with that brand, it invited you, or you already asked it on TRYBE.' }); return }
      if (!core.trim()) { setAutoNote({ tone: 'warn', text: 'Your ticks are kept, but nothing is written until your core message is saved (step 1). Then press Write messages.' }); return }
      if (!(await saveSettings(true))) return
      unsavedCoreSaid()
      const names = (id: string) => live?.brands.find(b => b.brand_id === id)?.name || 'A brand'
      setAutoNote({ tone: 'ok', text: `Writing ${ids.length === 1 ? `${names(ids[0])}'s message` : `${ids.length} messages`}...` })
      const a = await api({ action: 'adopt', brandIds: ids })
      const ready: string[] = a.ready || []
      const r = ready.length ? await draftIds(ready, true) : { ok: 0, failed: 0, reasons: [], okIds: [] as string[] }
      const done = new Set(r.okIds)
      if (done.size) {
        setLivePick(p => { const n = new Set(p); done.forEach(id => n.delete(id)); return n })
        setLive(l => l ? { ...l, brands: l.brands.map(b => done.has(b.brand_id) ? { ...b, status: 'drafted' } : b) } : l)
      }
      const notReady = ids.filter(id => !ready.includes(id))
      const parts: string[] = []
      if (done.size) parts.push(`${done.size === 1 ? `${names(r.okIds[0])}'s message is` : `${done.size} messages are`} written and in Ready to send. Nothing is sent until you send it.`)
      if (r.failed) parts.push(notWritten(r.failed, r.reasons))
      if (notReady.length) parts.push(`${notReady.length === 1 ? `${names(notReady[0])} is` : `${notReady.length} brands are`} already in Ready to send or sent.`)
      setAutoNote({ tone: r.failed ? 'bad' : notReady.length && !done.size ? 'warn' : 'ok', text: parts.join(' ') })
      void load()
    } catch (e) {
      // Nothing is lost: the brands stay ticked for Write messages.
      setAutoNote({ tone: 'bad', text: `Not written: ${e instanceof Error ? e.message : 'the write failed'}. The brands stay ticked; press Write messages to try again.` })
    } finally {
      setAutoBusy(false)
      if (autoQueue.current.size) setAutoBump(x => x + 1)
    }
  }

  /** Collect TRYBE's list now, whatever its age, then show the live list. */
  async function refreshFromTrybe() {
    if (access !== 'granted') { toast.error('Allow SCOUT on TRYBE first'); return }
    const notes: string[] = []
    setFindNotes([])
    try { await collectFromTrybe(notes, true) } catch (e) {
      notes.push(e instanceof Error ? e.message : 'Refreshing from TRYBE failed.')
    } finally {
      setFinding(null); setFindNotes(notes)
      await load(); setLiveNonce(n => n + 1)
    }
  }

  /** TRYBE's Top 100 videos, read by SCOUT from the creator's own TRYBE and
   *  counted per brand on MVP. A brand seen in it often is spending. */
  async function readTop100(quiet = false, ready = false): Promise<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null> {
    // `ready`: the daily refresh has just made sure SCOUT and TRYBE are, which
    // this page's own flags may not show yet.
    if (!canPlaybook && !ready) return null
    // What it said, also handed back, so the daily refresh can log it.
    let said: { tone: 'ok' | 'warn' | 'bad'; text: string } | null = null
    const rankTone = { ok: 0, warn: 1, bad: 2 } as const
    const say = (n: { tone: 'ok' | 'warn' | 'bad'; text: string }) => {
      const had: { tone: 'ok' | 'warn' | 'bad'; text: string } | null = said
      said = had ? { tone: rankTone[n.tone] > rankTone[had.tone] ? n.tone : had.tone, text: `${had.text} ${n.text}` } : n
      setSignalNote(n)
    }
    setTopRun(true)
    try {
      const r = await requestTrybeApi('GET', '/backend/api/creator/v2/top-creatives')
      if (!r.ok) { say({ tone: quiet ? 'warn' : 'bad', text: `TRYBE's Top 100 could not be read${quiet ? ' this time' : ''}: ${r.error || `TRYBE answered ${r.status ?? 'nothing'}`}. Make sure you are signed in to TRYBE.` }); return said }
      const d = await api({ action: 'top100', json: r.json })
      if (d.notSaved) { if (!quiet) say({ tone: 'warn', text: d.notSaved }) }
      else if (!d.read || !d.matched) say({ tone: 'bad', text: `MVP read TRYBE's Top 100 but could not match its videos to brands${isAdmin && d.sample ? ` (TRYBE sent: ${d.sample})` : ''}. Nothing was changed.` })
      else if (!quiet) say({ tone: 'ok', text: `TRYBE's Top 100 read: ${d.matched} brand${d.matched === 1 ? ' has' : 's have'} videos in it right now.` })
      // TOP CREATORS, DAY BY DAY (migration 505): a day not saved with its
      // creators is said to the team, on the quiet daily read too, since
      // nobody else would ever see that the history stopped.
      if (d.creatorDay && typeof d.creatorDay.error === 'string') say({ tone: 'warn', text: `Top creators history: today\u2019s Top 100 was not saved with its creators. ${d.creatorDay.error}` })
      // HOOKS WINNING ON TRYBE: when the Top 100 carries no words, the MVP
      // team's SCOUT reads each video's script (the same read as a brand's
      // best videos) and MVP keeps their opening lines for every member.
      if (!quiet && d.hooksFromFiled) say({ tone: 'ok', text: `Hooks winning on TRYBE: kept the opening lines of ${d.hooksFromFiled} Top 100 videos from the words MVP already filed.` })
      if (isAdmin && Array.isArray(d.needScripts) && d.needScripts.length) {
        const got: Array<Record<string, unknown>> = []
        for (const v of d.needScripts as Array<{ submissionId: string; brandId: string | null; brandName: string | null; rank: number | null }>) {
          const sr = await requestTrybeApi('GET', `/backend/api/creator/v2/submissions/${encodeURIComponent(v.submissionId)}/script`).catch(() => null)
          const text = sr && sr.ok ? readScript(sr.json) : null
          if (text) got.push({ ...v, text })
        }
        const h = await api({ action: 'top100_hooks', hooks: got }).catch(() => null)
        if (!quiet) say({ tone: h?.saved ? 'ok' : 'warn', text: h?.saved ? `Hooks winning on TRYBE: kept the opening lines of ${h.saved} Top 100 videos for Make videos.` : `Hooks winning on TRYBE: ${h?.why || `TRYBE shared the words of ${got.length} of ${d.needScripts.length} Top 100 videos, too few to keep.`}` })
      }
      setLiveNonce(n => n + 1)
      void load()
    } catch (e) {
      say({ tone: 'bad', text: e instanceof Error ? e.message : 'TRYBE\u2019s Top 100 could not be saved.' })
    } finally { setTopRun(false) }
    return said
  }

  /** TRYBE READY for the daily refresh (Seb, 2026-10-22: "if my Trybe account
   *  is not open or scout is not running.. this should be automatic"). SCOUT
   *  answers and is allowed on TRYBE (asked once when not); a TRYBE tab is
   *  open (SCOUT opens one next to this tab); it is signed in (the TRYBE tab
   *  comes to the front and the run waits up to 15 minutes for the sign-in,
   *  then carries on by itself). Says why when it cannot be. */
  async function trybeReady(say: (t: string) => void, auto = false): Promise<{ ok: boolean; text: string }> {
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
    let a = await requestTrybeAccess(false)
    if (a.state === 'no-scout') return { ok: false, text: 'SCOUT did not answer in this Chrome. Reload this page; if it still does not answer, install SCOUT again from the Chrome Web Store.' }
    if (a.state === 'old') return { ok: false, text: `SCOUT ${a.version || ''} is too old for TRYBE. Open chrome://extensions, turn on Developer mode and press Update.` }
    setScoutVersion(a.version ?? null)
    const allow = async () => {
      // Nobody is there to press Allow on a morning run: said, not asked.
      if (auto) return false
      say('SCOUT needs your OK for TRYBE: press Allow on TRYBE in the small SCOUT window, then Allow in Chrome\u2019s box.')
      a = await requestTrybeAccess(true)
      setAccess(a.state)
      return a.state === 'granted'
    }
    if (a.state !== 'granted' && !(await allow())) return { ok: false, text: 'SCOUT was not allowed on TRYBE, so nothing could be refreshed. Press Refresh everything again and choose Allow.' }
    const v = a.version ?? null
    // An older SCOUT reads TRYBE its own way: nothing to open first.
    if (!scoutAtLeast(v, SCOUT_TRYBE_OWN_TAB_MIN_VERSION)) return { ok: true, text: 'SCOUT is allowed on TRYBE.' }
    let t = await requestTrybeTab()
    if (t === 'not-allowed') {
      if (!(await allow())) return { ok: false, text: 'SCOUT was not allowed on TRYBE, so nothing could be refreshed. Press Refresh everything again and choose Allow.' }
      t = await requestTrybeTab()
    }
    if (t === 'closed' || t === 'unknown') {
      if (!scoutAtLeast(v, SCOUT_TRYBE_TAB_OPEN_MIN_VERSION)) return { ok: false, text: `TRYBE is not open in this Chrome, and SCOUT ${v || ''} cannot open it by itself (SCOUT ${SCOUT_TRYBE_TAB_OPEN_MIN_VERSION} can). Open TRYBE, sign in, then press Refresh everything again.` }
      say('TRYBE is not open: SCOUT is opening it in a tab next to this one...')
      const r = await requestTrybeTabOpen(false)
      if (!r.open) return { ok: false, text: `SCOUT could not open TRYBE (${r.error || 'no answer'}). Open jointrybe.com in this Chrome, sign in, then press Refresh everything again.` }
      for (let i = 0; i < 20 && (t === 'closed' || t === 'unknown'); i++) { await sleep(3000); t = await requestTrybeTab() }
    }
    // A morning run never brings a tab to the front or waits for a sign-in:
    // the creator may be at the computer doing something else.
    if (t === 'signed-out' && auto) { setTrybeTab(t); return { ok: false, text: 'TRYBE was signed out in this Chrome, so this morning\u2019s run could not read TRYBE. Sign in to TRYBE once; the next morning picks it up.' } }
    if (t === 'signed-out') {
      await requestTrybeTabOpen(true)
      say('TRYBE is signed out: sign in on the TRYBE tab that just came to the front. The refresh carries on by itself once you are.')
      const until = Date.now() + 15 * 60_000
      while (t === 'signed-out' && Date.now() < until && !dailyStop.current && !leftRef.current) { await sleep(5000); t = await requestTrybeTab() }
    }
    setTrybeTab(t)
    if (t === 'open') return { ok: true, text: 'SCOUT is allowed on TRYBE, and your TRYBE tab is open and signed in.' }
    if (t === 'signed-out') return { ok: false, text: dailyStop.current ? 'Stopped while waiting for the TRYBE sign-in.' : 'TRYBE stayed signed out for 15 minutes. Sign in on the TRYBE tab, then press Refresh everything again.' }
    return { ok: false, text: 'SCOUT did not say whether TRYBE is open. Open jointrybe.com in this Chrome, sign in, then press Refresh everything again.' }
  }

  /** An expired TRYBE sign-in, renewed: a TRYBE read that is refused makes
   *  SCOUT reload the TRYBE tab and pick up the fresh sign-in (its trybeApi),
   *  which the brand list's own read does not do. */
  async function renewTrybeSignIn() {
    await requestTrybeApi('GET', '/backend/api/creator/v2/top-creatives').catch(() => null)
    await new Promise((r) => setTimeout(r, 3000))
  }

  /** THE DAILY REFRESH (Seb, 2026-10-21: "my daily button ... refreshes all
   *  of the brands. It refreshes the star brands and the meta check and all
   *  of that stuff ... And I can do that manually every single day"). The
   *  MVP team only. In order: TRYBE's brand list, TRYBE's Top 100, then Meta
   *  ads for every brand not counted this week (rated first, never counted
   *  first), checked as each brand's own, until done or Stop. Each step says
   *  what it did or why not, and the run is kept, so the next press says when
   *  it last ran and how it went. Website ranks and Google run by themselves. */
  async function dailyRefresh(auto = false) {
    if (daily?.running) return
    dailyStop.current = false
    const startedAt = new Date().toISOString()
    // TRYBE READY FIRST, THEN THE TOP 100, THEN THE LIST (Seb, 2026-10-22: "if
    // my Trybe account is not open or scout is not running.. this should be
    // automatic"). The Top 100 goes before the list because reading it renews
    // an expired TRYBE sign-in by itself (SCOUT reloads the TRYBE tab on a
    // 401), and the list does not: his run was refused with a 401.
    const steps: DailyStep[] = [
      { id: 'trybe', label: 'TRYBE ready', state: 'waiting', text: '' },
      { id: 'top100', label: 'TRYBE\u2019s Top 100', state: 'waiting', text: '' },
      { id: 'listen', label: 'Every Top 100 video heard', state: 'waiting', text: '' },
      { id: 'templates', label: 'Why the Top 100 wins', state: 'waiting', text: '' },
      { id: 'list', label: 'TRYBE\u2019s brand list', state: 'waiting', text: '' },
      { id: 'products', label: 'Products on TRYBE', state: 'waiting', text: '' },
      { id: 'sites', label: 'Websites, how known, TikTok, pay lines', state: 'waiting', text: '' },
      { id: 'meta', label: 'Meta ads', state: 'waiting', text: '' },
    ]
    const show = (running: boolean) => setDaily({ running, steps: steps.map((x) => ({ ...x })), at: new Date().toISOString() })
    const step = (id: DailyStep['id'], state: DailyStep['state'], text: string) => { const x = steps.find((y) => y.id === id)!; x.state = state; x.text = text; show(true) }
    // WAITING OUT A DROPPED CONNECTION, SAID ON THE STEP (Seb, 2026-12-22):
    // the step keeps its own words, with the wait after them, and Stop is
    // heard during the wait.
    const patient = (id: DailyStep['id']) => ({
      retry: true as const,
      stopped: () => dailyStop.current,
      waiting: (w: string | null) => {
        const x = steps.find((y) => y.id === id)
        if (!x || x.state !== 'running') return
        const base = x.text.replace(/ Waiting for MVP\u2019s server: [\s\S]*$/, '')
        x.text = w ? `${base} Waiting for MVP\u2019s server: ${w}` : base
        show(true)
      },
    })
    show(true)
    // The server's websites step runs beside Meta ads; the run ends with it.
    let sitesDone: Promise<void> | null = null
    try {
      // A RUN BY ITSELF READS AGAIN WHAT IS OVER 3 HOURS OLD (Seb, 2026-11-07):
      // with the 12 hours a press uses, a morning run after an evening press
      // skipped TRYBE's Top 100 and brand list and looked like it did nothing.
      const fresh = (at: string | null | undefined) => !!at && Date.now() - Date.parse(at) < (auto ? AUTO_FRESH_MS : DAILY_FRESH_MS)
      const ago = (at: string) => { const h = Math.round((Date.now() - Date.parse(at)) / 3600_000); return h < 1 ? 'less than an hour ago' : `${h} hour${h === 1 ? '' : 's'} ago` }
      const stopRest = (from: DailyStep['id'][], why: string) => { for (const id of from) step(id, 'skipped', why) }
      // 0. TRYBE READY: SCOUT answers and is allowed, a TRYBE tab is open,
      // and it is signed in. Opened by itself; a signed-out tab is brought to
      // the front and the run waits for the sign-in, then carries on.
      step('trybe', 'running', 'Checking SCOUT and TRYBE in this Chrome...')
      const ready = await trybeReady((t) => step('trybe', 'running', t), auto)
      // TRYBE NOT READY: only the two steps that read TRYBE through your tab
      // wait. Every brand's products (MVP's server) and Meta ads (SCOUT on
      // Meta's Ad Library) do not need TRYBE, so they still run.
      if (!ready.ok) step('trybe', 'failed', ready.text)
      else step('trybe', 'done', ready.text)
      if (dailyStop.current) { stopRest(['top100', 'listen', 'templates', 'list', 'products', 'sites', 'meta'], 'Stopped.'); return }
      // RESUMED, NOT REDONE (Seb, 2026-10-21: "if I stop it, can it resume
      // where it was the next time I run it again?"): the Top 100 and the
      // list are skipped when read in the last 12 hours, and Meta ads pick up
      // with the brands not counted yet, since every count is saved as it is read.
      // 1. TRYBE's Top 100: who is spending (and a fresh TRYBE sign-in).
      if (!ready.ok) {
        step('top100', 'skipped', 'Not read: TRYBE was not ready.')
      } else if (fresh(directory?.top100?.at) && directory?.top100?.at) {
        step('top100', 'skipped', `Read ${ago(directory.top100.at)}: not needed again yet.`)
      } else {
        // Filed first (Make videos' words), then counted per brand: the same
        // chain the team's first visit of the day runs, so neither is skipped.
        step('top100', 'running', 'Filing TRYBE\u2019s Top 100 for Make videos...')
        const c = await collectTop100({ onStep: (x) => step('top100', 'running', `${x}...`), shouldStop: () => dailyStop.current }).catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : 'no answer' }))
        if (c.ok) { try { localStorage.setItem('mvp:trybe-top100-day', new Date().toISOString().slice(0, 10)) } catch { /* this browser only */ } }
        const filedWords = c.ok ? `Filed: ${c.report.lines[0]}` : `Not filed: ${c.error}`
        step('top100', 'running', 'Reading TRYBE\u2019s Top 100 per brand...')
        const t = await readTop100(false, true)
        step('top100', !t || !c.ok ? (t ? 'warn' : 'failed') : t.tone === 'ok' && c.report.tone === 'ok' ? 'done' : t.tone === 'bad' ? 'failed' : 'warn', `${t?.text || 'SCOUT cannot read TRYBE\u2019s Top 100 here (update SCOUT).'} ${filedWords}`)
      }
      // 1b. EVERY TOP 100 VIDEO HEARD (Seb, 2026-11-30: "listen to every
      // video, listen to all the script, transcribe all the scripts"): MVP's
      // server listens to each Top 100 video it has no words for, a few at a
      // time, until none are left or Stop. TRYBE is not needed for it: the
      // videos were filed above (or on an earlier day).
      if (dailyStop.current) { stopRest(['listen', 'templates', 'list', 'products', 'sites', 'meta'], 'Stopped.'); return }
      {
        step('listen', 'running', 'Listening to the Top 100 videos MVP has no words for yet...')
        let heard = 0, nothing = 0, failed = 0, partial = 0, setAside = 0, idle = 0, left: number | null = null, why = ''
        // MVP's own test clip, sent when every video in a pass was refused.
        let check: { heard: boolean; why: string | null } | null = null
        // WHY THE ONES THAT FELL OVER DID (Seb, 2026-12-21: "8 could not be
        // heard" said no reason). The server sends up to three, links out.
        const reasons: string[] = []
        for (let round = 0; round < 40 && !dailyStop.current; round++) {
          const r = await api({ action: 'top100_listen' }, patient('listen')).catch((e: unknown) => ({ error: e instanceof Error ? e.message : 'no answer' }))
          if (r.error) { why = String(r.error); break }
          heard += r.heard || 0; nothing += r.nothing || 0; failed += r.failed || 0; partial += r.partial || 0; setAside += r.setAside || 0
          if (r.check && typeof r.check.heard === 'boolean') check = r.check
          if (Array.isArray(r.reasons)) reasons.push(...r.reasons)
          left = typeof r.left === 'number' ? r.left : left
          if (r.capped) { why = String(r.capped); break }
          step('listen', 'running', `Listening to the Top 100: ${heard} heard so far${left != null ? `, ${left} still to hear` : ''}...`)
          // Done, or nothing new to try: stop asking. A round where every one
          // fell over no longer ends it (Seb, 2026-12-22: 8 refused videos
          // held up the 23 behind them every run): the server skips the ones
          // that just failed, so the next round tries others. Three such
          // rounds in a row: the listening service is not taking any.
          if (!r.tried || left === 0) break
          if ((r.heard || 0) + (r.nothing || 0) + (r.setAside || 0) === 0) { if (++idle >= 3) break } else idle = 0
        }
        const said = [`${heard} heard`, nothing ? `${nothing} with no words in them` : '', partial ? `${partial} only as TRYBE\u2019s preview` : '', setAside ? `${setAside} set aside (the listening service\u2019s content checker refused ${setAside === 1 ? 'it' : 'each'} twice)` : '', failed ? `${failed} could not be heard (tried again next time)${listenReasonsSaid(reasons) ? `. The listening service said: ${listenReasonsSaid(reasons)}` : ''}` : ''].filter(Boolean).join(', ')
        const text = heard + nothing + failed + setAside === 0
          ? (why ? `Nothing heard: ${why}` : 'Every Top 100 video MVP has filed already has its words.')
          : `${said}.${left ? ` ${left} still to hear${why ? `: ${why}` : ''}.` : setAside ? ' None left to hear: every other Top 100 video filed has its words.' : ' Every Top 100 video filed now has its words.'}${!check ? ''
            : check.heard ? ' MVP\u2019s own test clip was heard fine, so the service is refusing these videos themselves, not everything.'
              : ` MVP\u2019s own test clip was not heard either (${String(check.why || 'no answer').replace(/[.\s]+$/, '')}), so the listening service is refusing everything right now, not just these videos. Every other feature that listens to a video gets no words until it works again.`}`
        // A RUN THAT HEARD NOTHING BECAUSE MVP'S SERVER NEVER ANSWERED IS NOT
        // DONE (Seb, 2026-12-21: "Nothing heard: Failed to fetch" showed Done).
        // A daily cap is not a failure: the rest are heard tomorrow.
        const serverFailed = !!why && heard + nothing + failed + setAside === 0 && !/listens are done/.test(why) && why !== API_STOPPED
        step('listen', why === API_STOPPED ? 'skipped' : serverFailed || (check && !check.heard) ? 'failed' : why || failed || left ? 'warn' : 'done', text)
      }
      // 1c. WHY THE TOP 100 WINS (lib/trybe-templates): every Top 100 script
      // MVP has, read together, and the winning templates every script
      // writer uses written up again.
      if (dailyStop.current) { stopRest(['templates', 'list', 'products', 'sites', 'meta'], 'Stopped.'); return }
      {
        step('templates', 'running', 'Reading every Top 100 script for the skeletons they share...')
        const r = await api({ action: 'top100_templates' }, patient('templates')).catch((e: unknown) => ({ error: e instanceof Error ? e.message : 'no answer' }))
        if (r.error) step('templates', r.error === API_STOPPED ? 'skipped' : 'failed', `Not worked out: ${r.error}`)
        else if (r.skipped) step('templates', 'skipped', `Worked out ${r.writtenAt ? ago(String(r.writtenAt)) : 'today'}: not needed again yet (${r.templates} winning templates kept).`)
        else step('templates', 'done', `${r.templates} winning templates from ${r.scripts} Top 100 scripts${Array.isArray(r.names) && r.names.length ? `: ${r.names.slice(0, 4).join(', ')}${r.names.length > 4 ? ', and more' : ''}` : ''}. Every script writer uses them now.`)
      }
      if (dailyStop.current) { stopRest(['list', 'products', 'sites', 'meta'], 'Stopped.'); return }
      // 2. Every brand on TRYBE, collected again. Refused for the sign-in: the
      // sign-in is renewed through the TRYBE tab and it is asked once more.
      if (!ready.ok) {
        step('list', 'skipped', 'Not collected: TRYBE was not ready.')
      } else if (fresh(directory?.lastCollectedAt) && directory?.lastCollectedAt) {
        step('list', 'skipped', `Collected ${ago(directory.lastCollectedAt)}: not needed again yet.`)
      } else {
        step('list', 'running', 'SCOUT is collecting every brand on TRYBE, in your TRYBE tab...')
        let notes: string[] = []
        let ok = await collectFromTrybe(notes, true).catch((e) => { notes.push(e instanceof Error ? e.message : 'Collecting failed.'); return false })
        if (notes.some((n) => /refused the brand list with your sign-in/i.test(n))) {
          step('list', 'running', 'TRYBE refused the old sign-in: renewing it through your TRYBE tab, then asking again...')
          await renewTrybeSignIn()
          notes = []
          ok = await collectFromTrybe(notes, true).catch((e) => { notes.push(e instanceof Error ? e.message : 'Collecting failed.'); return false })
        }
        setFinding(null)
        const d0 = await load()
        // A collection that stopped part way, or fell back to MVP's earlier
        // copy, is not "done", and an earlier copy's count is not "now".
        const partial = notes.some((n) => /could not|refused|not allowed|ran out|stopped at page/i.test(n))
        const fellBack = notes.some((n) => /^Using MVP's copy/.test(n))
        step('list', ok && !partial && !fellBack ? 'done' : ok ? 'warn' : 'failed',
          // Two counts that differ on purpose (Seb's first run, 2026-10-21: 6,920
          // and 6,864): TRYBE's Discover list leaves out the brands you joined,
          // and MVP's count of brands on TRYBE keeps them.
          [ok && d0?.directory?.listed != null ? `${Number(d0.directory.listed).toLocaleString()} brands on TRYBE${fellBack ? ' in MVP\u2019s earlier copy' : ' now'}, counting the ones you joined (TRYBE\u2019s Discover list leaves those out).` : ok ? 'Collected.' : 'Not collected.', ...notes].join(' '))
      }
      if (dailyStop.current) { stopRest(['products', 'sites', 'meta'], 'Stopped.'); return }
      // 3. EVERY BRAND'S PRODUCTS ON TRYBE (Seb, 2026-11-06: "as much relevant
      // and updated data as possible from trybe"): which take sample
      // requests, and what they are, each kept a week. THROUGH SCOUT ONLY
      // (owner's decision, 2026-12-07: TRYBE data reaches MVP only through
      // members' SCOUT): MVP names the brands not read in a week, SCOUT reads
      // each brand's public list from this TRYBE tab, two at a time with a
      // pause (lib/trybe-public), and MVP keeps what it read.
      {
        step('products', 'running', 'SCOUT is reading each brand\u2019s products on TRYBE from your TRYBE tab, a few at a time...')
        const sum = { read: 0, kept: 0, failed: 0 }
        let left: number | null = null, listed = 0, refused = false, failedCall = '', oldScout = false, keptError = ''
        // UNTIL NONE IS LEFT (Seb, 2026-11-10: "runs and runs until all of the
        // jobs are complete"): no cap on rounds. TRYBE asking to slow down is a
        // pause, not the end: a minute, up to five times; a round that read
        // nothing ends it.
        let slowDowns = 0
        for (;;) {
          if (dailyStop.current) break
          let r: { toRead?: string[]; left: number; listed: number }
          try { r = await api({ action: 'catalog_refresh' }, patient('products')) } catch (e) { failedCall = e instanceof Error ? e.message : 'no answer'; break }
          left = r.left; listed = r.listed
          const toRead = Array.isArray(r.toRead) ? r.toRead : []
          if (!toRead.length) break
          const leftAtStart = r.left
          const run = await readCatalogsThroughScout(toRead, {
            ask: (m, path) => requestTrybeApi(m, path),
            keep: async (items) => { try { const d = await api({ action: 'trybe_public', items }); return { ok: true, kept: Number(d.kept) || 0 } } catch (e) { return { ok: false, error: e instanceof Error ? e.message : 'no answer' } } },
            stop: () => dailyStop.current,
            onProgress: (done) => step('products', 'running', `${(sum.read + done).toLocaleString()} brand${sum.read + done === 1 ? '' : 's'}\u2019 products read through SCOUT this run. About ${Math.max(0, leftAtStart - done).toLocaleString()} left.`),
          })
          sum.read += run.read; sum.kept += run.kept; sum.failed += run.failed
          if (run.keptError) { keptError = run.keptError; break }
          if (run.updateScout) { oldScout = true; break }
          if (run.refused) {
            if (++slowDowns > SLOW_DOWN_TRIES) { refused = true; break }
            step('products', 'running', `${sum.read.toLocaleString()} read. TRYBE asked SCOUT to slow down, so it waits a minute and carries on (${slowDowns} of ${SLOW_DOWN_TRIES}). About ${(left ?? 0).toLocaleString()} left.`)
            const until = Date.now() + SLOW_DOWN_WAIT_MS
            while (Date.now() < until && !dailyStop.current) await new Promise((res) => setTimeout(res, 1000))
            continue
          }
          if (!run.read) break
        }
        const haveWeek = listed ? Math.max(0, listed - (left ?? 0)) : 0
        if (failedCall && failedCall !== API_STOPPED) step('products', sum.read ? 'warn' : 'failed', `${sum.read ? `${sum.read.toLocaleString()} read, then it stopped: ` : 'Not read: '}${failedCall}.`)
        else if (oldScout) step('products', sum.read ? 'warn' : 'failed', `The brands\u2019 products on TRYBE refresh with the newest SCOUT, so ${sum.read ? `only ${sum.read.toLocaleString()} were` : 'none were'} read this time. MVP\u2019s copy stays as it was: ${haveWeek.toLocaleString()} of ${listed.toLocaleString()} brands have their products from the last week.`)
        else if (keptError) step('products', 'warn', `SCOUT read ${sum.read.toLocaleString()}, but MVP could not keep ${sum.kept ? 'all of ' : ''}them: ${keptError}. They are read again next time.`)
        else if (refused) step('products', 'warn', `${sum.read.toLocaleString()} read, then TRYBE asked SCOUT to slow down ${SLOW_DOWN_TRIES} times, so it stopped. The other ${(left ?? 0).toLocaleString()} are read on the next press.`)
        else if (dailyStop.current) step('products', 'skipped', `Stopped after ${sum.read.toLocaleString()}. The rest carry on next time.`)
        else if (!sum.read && left === 0) step('products', 'skipped', `Every brand\u2019s products on TRYBE were read in the last week: not needed again yet.`)
        else step('products', left ? 'warn' : 'done', `${sum.read.toLocaleString()} brand${sum.read === 1 ? '' : 's'}\u2019 products read through SCOUT.${left ? ` ${left.toLocaleString()} could not be read this time (${sum.failed.toLocaleString()} did not answer) and are tried again next time.` : ` Every brand on TRYBE\u2019s list now has its products from this week.`}`)
      }
      if (dailyStop.current) { stopRest(['sites', 'meta'], 'Stopped.'); return }
      // 4. THE BRANDS' WEBSITES, HOW KNOWN EACH IS, ITS TIKTOK AND ITS PAY LINE
      // (Seb, 2026-11-10: "refresh all of the metadata, not just 20 or 30"):
      // MVP's server, a pass at a time until none is left, side by side with
      // the Meta ads below (SCOUT counts those), so neither waits on the other.
      // Before, these only came in by themselves, 60 websites every 10 minutes.
      sitesDone = (async () => {
        step('sites', 'running', 'MVP\u2019s server is reading brand websites, website ranks, Google searches, TikTok and pay lines...')
        const t = { sites: 0, failed: 0, socials: 0, web: 0, google: 0, pay: 0 }
        let last: { sites: number; webRank: number; google: number; socials: number } | null = null
        let idle = 0, firstPass = true, why = ''
        // A pass that failed says so: a pay line pass that could not read looked
        // exactly like one that had nothing to fill, and the step still said done.
        let payWhy = '', popWhy = ''
        for (;;) {
          if (dailyStop.current || leftRef.current) { why = 'Stopped.'; break }
          let r: { sites: { read: number; failed: number }; socials: number; popularity: { web?: { read: number; notRanked: number; shared: number }; google?: { read: number }; error?: string; missing?: boolean }; pay: { filled?: number; error?: string } | null; left: { sites: number; webRank: number; google: number; socials: number } | null }
          try { r = await api({ action: 'directory_refresh', pay: firstPass }, patient('sites')) } catch (e) { why = e instanceof Error ? (e.message === API_STOPPED ? 'Stopped.' : e.message) : 'no answer'; break }
          firstPass = false
          const moved = r.sites.read + r.sites.failed + r.socials + (r.popularity.web ? r.popularity.web.read + r.popularity.web.notRanked + r.popularity.web.shared : 0) + (r.popularity.google?.read ?? 0)
          t.sites += r.sites.read; t.failed += r.sites.failed; t.socials += r.socials
          t.web += r.popularity.web ? r.popularity.web.read + r.popularity.web.notRanked + r.popularity.web.shared : 0
          t.google += r.popularity.google?.read ?? 0
          t.pay += r.pay?.filled ?? 0
          if (r.pay?.error) payWhy = r.pay.error
          popWhy = r.popularity.error || ''
          last = r.left
          const leftAll = last ? last.sites + last.webRank + last.google + last.socials : null
          step('sites', 'running', `${t.sites.toLocaleString()} websites, ${t.web.toLocaleString()} website ranks, ${t.google.toLocaleString()} Google searches, ${t.socials.toLocaleString()} TikTok checks${t.pay ? ` and ${t.pay.toLocaleString()} pay lines` : ''} read this run.${last ? ` Left: ${last.sites.toLocaleString()} websites, ${last.webRank.toLocaleString()} ranks, ${last.google.toLocaleString()} Google searches, ${last.socials.toLocaleString()} TikTok checks.` : ''}`)
          if (leftAll === 0) break
          // A pass that moved nothing twice in a row: a source is not answering.
          if (!moved) { if (++idle >= 2) { why = r.popularity.missing ? 'The website rank columns are missing (migration 452).' : 'Two passes in a row read nothing more (a source did not answer); MVP\u2019s server carries on by itself every 10 minutes.'; break } } else idle = 0
        }
        const leftAll = last ? last.sites + last.webRank + last.google + last.socials : null
        const failedWhy = [payWhy && `Pay lines were not read: ${payWhy}.`, popWhy && `Website ranks and Google searches stopped: ${popWhy}.`].filter(Boolean).join(' ')
        const did = `${t.sites.toLocaleString()} websites read (${t.failed.toLocaleString()} could not be read and are tried again in a month), ${t.web.toLocaleString()} website ranks, ${t.google.toLocaleString()} Google searches, ${t.socials.toLocaleString()} TikTok checks${t.pay ? `, ${t.pay.toLocaleString()} pay lines filled` : ''}.`
        step('sites', leftAll === 0 && !failedWhy ? 'done' : why === 'Stopped.' ? 'skipped' : 'warn', leftAll === 0 ? `${did}${failedWhy ? ` ${failedWhy}` : ''} Every brand is read; ranks and Google searches are read again after two weeks.` : `${did}${failedWhy ? ` ${failedWhy}` : ''}${why ? ` ${why}` : ''}${last ? ` Left: ${last.sites.toLocaleString()} websites, ${last.webRank.toLocaleString()} ranks, ${last.google.toLocaleString()} Google searches, ${last.socials.toLocaleString()} TikTok checks.` : ''}`)
      })()
      // 5. Meta ads for EVERY brand (Seb: "keep it running until everything is
      // counted"), a few hundred at a time: the server names the next ones
      // (rated first, never counted first), they are counted and saved, and
      // it asks again, until none are left or Stop. A brand Meta would not
      // show a count for is tried once a run, so the run always ends.
      step('meta', 'running', 'Finding the brands to count...')
      const total: MetaAdsRun = { total: 0, read: 0, noCount: 0, couldNot: 0, late: 0, notEnglish: '', stopped: '', cardsAsked: true, cardsSent: false, galleryAds: 0, cardsMissed: 0, looked: 0, picked: false, notOwn: 0, capped: 0, mixed: 0, doubled: 0, saved: 0, kept: 0, byPage: 0, byPhrase: 0, pageMissed: 0, pageWhys: {} }
      const tried = new Set<string>()
      let left: number | null = null
      for (;;) {
        if (dailyStop.current || leftRef.current) { total.stopped = 'Stopped. Press Refresh everything to carry on: it picks up the brands not counted yet.'; break }
        const list = await api({ action: 'browse', categories: [], keywords: [], limit: 1, sort: 'adsPerCreator', payType: 'any', includeMine: true, filters: NO_FILTERS }, patient('meta'))
        left = typeof list.metaLeft === 'number' ? list.metaLeft : left
        const todo = ((list.metaTodo || []) as Array<{ brand_id: string; name: string; page_id?: string | null; find_page?: boolean }>).filter((b) => !tried.has(b.brand_id)).slice(0, DAILY_META_CHUNK)
        if (!todo.length) break
        for (const b of todo) tried.add(b.brand_id)
        const before = total.read
        const run = await readMetaAdsAll(todo.map(metaBrandOf), {
          cards: true, gone: () => leftRef.current, stop: () => dailyStop.current,
          onProgress: (done) => {
            const n = before + done
            const rest = left != null ? Math.max(0, left - done) : null
            step('meta', 'running', `${n.toLocaleString()} brand${n === 1 ? '' : 's'} counted this run.${rest != null ? ` About ${rest.toLocaleString()} left across TRYBE, ${rest * 10 >= 3600 ? `about ${Math.round((rest * 10) / 360) / 10} hours` : `about ${Math.max(1, Math.ceil((rest * 10) / 60))} minutes`}.` : ''} Leave this tab open and the computer awake; Stop keeps every count so far.`)
          },
        })
        total.total += run.total
        for (const k of ['read', 'noCount', 'couldNot', 'late', 'galleryAds', 'cardsMissed', 'capped', 'mixed', 'doubled', 'saved', 'kept', 'byPage', 'byPhrase', 'pageMissed'] as const) total[k] += run[k]
        for (const [k, v] of Object.entries(run.pageWhys)) total.pageWhys[k] = (total.pageWhys[k] || 0) + v
        total.cardsSent = total.cardsSent || run.cardsSent
        if (run.notEnglish) { total.notEnglish = run.notEnglish; break }
        if (run.stopped) { total.stopped = /left the page/i.test(run.stopped) ? run.stopped : 'Stopped. Press Refresh everything to carry on: it picks up the brands not counted yet.'; break }
        setLiveNonce((n) => n + 1)
      }
      // "Every brand" only when the server says none is left: a run that
      // ends because nothing more was offered is not a run that counted all.
      const w = metaAdsWords(total, scoutVersion)
      const done = !total.stopped && !total.notEnglish
      const allDone = done && left === 0
      const leftWords = done && left ? ` ${left.toLocaleString()} brand${left === 1 ? ' still has' : 's still have'} no count from this week (Meta showed none for some). The next press tries ${left === 1 ? 'it' : 'them'} again.` : ''
      step('meta', w.tone === 'bad' ? 'failed' : w.tone === 'ok' && !leftWords ? 'done' : 'warn',
        total.total ? `${w.text}${allDone ? ' Every brand on TRYBE now has a count from this week.' : leftWords}`
          : allDone ? 'Every brand on TRYBE already has a Meta ad count from this week.' : `MVP found no brands to count this run.${leftWords}`)
      // The run ends when the server's step does too.
      await sitesDone
    } catch (e) {
      // Websites runs beside Meta ads and catches its own errors, so an error
      // here while Meta ads runs is Meta ads' own (it was put on Websites).
      const x = steps.find((y) => y.id === 'meta' && y.state === 'running') || steps.find((y) => y.state === 'running')
      // How often MVP asked is said by the error itself (api), and only when
      // it did: a second count after the error's own doubled it (Seb,
      // 2026-12-21), and was untrue for an error that is never asked again.
      // HOW FAR IT GOT IS KEPT (Seb's Meta ads, 2026-12-22: "184 brands
      // counted this run" was replaced by the error alone).
      const got = x ? x.text.replace(/ Waiting for MVP\u2019s server: [\s\S]*$/, '').replace(/\s*Leave this tab open[\s\S]*$/, '').replace(/\.\.\.$/, '').trim() : ''
      const sofar = got && /\d/.test(got) ? `${got.replace(/[.\s]*$/, '.')} Then ` : ''
      if (x && e instanceof Error && e.message === API_STOPPED) { x.state = 'skipped'; x.text = `${sofar}${sofar ? 'it was stopped' : 'Stopped'} while waiting for MVP\u2019s server. Press Refresh everything to carry on from here.` }
      else if (x) { x.state = 'failed'; x.text = e instanceof Error ? `${sofar}${sofar ? plainServerError(e.message).replace(/^./, (c) => c.toLowerCase()) : plainServerError(e.message)} Press Refresh everything to carry on from here.` : 'It stopped with an error.' }
    } finally {
      // A Meta ads step that ended with an error still waits for the server's.
      if (sitesDone) await (sitesDone as Promise<void>).catch(() => {})
      setFinding(null)
      const at = new Date().toISOString()
      setDaily({ running: false, steps: steps.map((x) => ({ ...x, state: x.state === 'waiting' || x.state === 'running' ? 'skipped' : x.state })), at, auto })
      const saved = await api({ action: 'daily_refresh', log: { at, auto, startedAt, steps: steps.map((x) => ({ id: x.id, label: x.label, state: x.state === 'waiting' || x.state === 'running' ? 'skipped' : x.state, text: x.text.slice(0, 600) })) } }, { retry: true }).catch(() => null)
      if (saved?.lastAuto) setAutoLast(saved.lastAuto)
      setLiveNonce((n) => n + 1)
      void load()
    }
  }

  // THE MORNING RUN THAT COULD NOT LOAD (Seb, 2026-11-10: "SCOUT opened this
  // page Tue 6:00 AM, but the run did not start in it"). The run starts once
  // this page has loaded; when loading failed, nothing tried again. It now
  // tries every minute for 20 minutes, and tells MVP why it is waiting, so the
  // card says the reason instead of "open the tab to see why".
  const [autoTries, setAutoTries] = useState(0)
  useEffect(() => {
    if (!autoAsked || autoDaily.current || !loadError) return
    if (autoTries === 0) void api({ action: 'daily_refresh', autoBlocked: `this page could not load: ${loadError}` }, { retry: true }).catch(() => {})
    if (autoTries >= 20) return
    const t = setTimeout(() => { void load().then(() => setAutoTries((n) => n + 1)) }, 60_000)
    return () => clearTimeout(t)
  }, [autoAsked, loadError, load, autoTries])
  // Anything else that holds the morning run back is said too, after 90 seconds.
  const autoHeldBy = useRef('')
  autoHeldBy.current = loadError ? '' : loading ? 'this page was still loading after 90 seconds'
    : !isAdmin ? 'this Chrome is signed in to MVP as someone not on the MVP team'
      : preview ? 'this page opened as a preview' : !directory ? 'MVP\u2019s server sent no TRYBE brand list'
        : daily?.running ? 'a run was already going in this page' : 'it was still waiting after 90 seconds'
  useEffect(() => {
    if (!autoAsked) return
    const t = setTimeout(() => {
      if (autoDaily.current || !autoHeldBy.current) return
      void api({ action: 'daily_refresh', autoBlocked: autoHeldBy.current }, { retry: true }).catch(() => {})
    }, 90_000)
    return () => clearTimeout(t)
  }, [autoAsked])

  // OPENED BY SCOUT FOR THE MORNING RUN (?daily=auto): starts by itself once
  // the page has loaded, once. The address is cleaned so a reload does not
  // start a second run.
  useEffect(() => {
    if (!autoAsked || autoDaily.current || !isAdmin || preview || !directory || daily?.running) return
    autoDaily.current = true
    try { const u = new URL(window.location.href); u.searchParams.delete('daily'); window.history.replaceState(window.history.state, '', u.toString()) } catch { /* the run still starts */ }
    // Said on MVP as soon as it starts, so a run that never finishes is seen.
    void api({ action: 'daily_refresh', autoStart: true }).then((d) => { if (d?.lastAuto) setAutoLast(d.lastAuto) }).catch(() => {})
    void dailyRefresh(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoAsked, isAdmin, preview, directory, daily?.running])
  const canMorning = scoutAtLeast(scoutVersion, SCOUT_TRYBE_MORNING_MIN_VERSION)
  useEffect(() => {
    if (!isAdmin || preview || !canMorning) return
    let live = true
    void requestTrybeMorning().then((m) => { if (live) setMorning(m) })
    return () => { live = false }
  }, [isAdmin, preview, canMorning])
  async function setMorningRun(on: boolean, hour: number, minute: number) {
    setMorningBusy(true)
    try { setMorning(await requestTrybeMorning({ on, hour, minute })) } finally { setMorningBusy(false) }
  }

  /** How many active Meta ads mention each brand shown, read by SCOUT from
   *  Meta's public Ad Library, eight at a time so each batch answers well
   *  inside SCOUT's time limit and progress shows as it goes. */
  async function checkMetaAds() {
    const shown = live?.brands || []
    // By ads per creator the brands with no count sink below the ones shown,
    // so the server names them (metaTodo), never counted and oldest first.
    const todo = sortBy === 'adsPerCreator' && live?.metaTodo
      ? live.metaTodo.slice(0, 25).map(t => ({ brand_id: t.brand_id, name: t.name }))
      : shown.filter(b => !b.meta_ads_checked_at || Date.now() - Date.parse(b.meta_ads_checked_at) > META_ADS_FRESH_MS).slice(0, 25)
    if (!todo.length) { setSignalNote({ tone: 'ok', text: 'Every brand shown already has a Meta ad count from this week.' }); return }
    setMetaRun({ done: 0, total: todo.length }); setSignalNote(null)
    try {
      // The MVP team's read also copies the ads themselves for What's working (SCOUT 1.51.0).
      const run = await readMetaAds(todo.map(metaBrandOf), { cards: isAdmin, onProgress: (done, total) => setMetaRun({ done, total }), gone: () => leftRef.current })
      setSignalNote(metaAdsWords(run, scoutVersion))
      setLiveNonce(n => n + 1)
    } catch (e) {
      setSignalNote({ tone: 'bad', text: e instanceof Error ? e.message : 'The Meta ad counts could not be saved.' })
    } finally { setMetaRun(null) }
  }

  async function draftSelected() {
    const ids = found.filter(b => selected.has(b.brand_id)).map(b => b.brand_id)
    if (!ids.length) { toast.message('Tick the brands to draft first.'); return }
    if (!core.trim()) { toast.error('Write your core message first'); return }
    if (!(await saveSettings(true))) return
    unsavedCoreSaid()
    const r = await draftIds(ids)
    setFinding(null)
    if (r.failed) toast.error(notWritten(r.failed, r.reasons), { duration: 15000 })
    if (r.ok) { toast.success(`${r.ok} added to Ready to send`); go('queue') }
    setSelected(new Set())
    await load()
  }

  // SAVED BEFORE IT IS SENT: Send now waits for the save in flight, and a
  // save that failed stops the send instead of sending the older copy.
  const pendingSave = useRef<Map<string, Promise<boolean>>>(new Map())
  async function saveDraft(b: Brand, text: string): Promise<boolean> {
    const inFlight = pendingSave.current.get(b.brand_id)
    if (inFlight) await inFlight
    if (text === (brands.find(x => x.brand_id === b.brand_id)?.draft ?? b.draft) && !inFlight) return true
    const job = api({ action: 'edit', brandId: b.brand_id, draft: text })
      .then(() => { patch(b.brand_id, { draft: text }); return true })
      .catch(e => { toast.error(`Not saved: ${e instanceof Error ? e.message : 'error'}`); return false })
      .finally(() => { if (pendingSave.current.get(b.brand_id) === job) pendingSave.current.delete(b.brand_id) })
    pendingSave.current.set(b.brand_id, job)
    return job
  }

  async function skip(b: Brand, undo = false) {
    const d = await api({ action: undo ? 'unskip' : 'skip', brandId: b.brand_id }).catch(e => { toast.error(e.message); return null })
    if (d?.status) patch(b.brand_id, { status: d.status })
  }

  /** Write these drafts again from the core message as it is now. */
  async function rewrite(list: Brand[]) {
    if (!list.length) return
    if (!core.trim()) { toast.error('Write your core message first'); return }
    if (!window.confirm(`Write ${list.length === 1 ? 'this message' : `these ${list.length} messages`} again from your saved core message? Any edits you made to ${list.length === 1 ? 'it' : 'them'} are replaced.`)) return
    if (!(await saveSettings(true))) return
    unsavedCoreSaid()
    const r = await draftIds(list.map(b => b.brand_id))
    setFinding(null)
    if (r.failed) toast.error(notWritten(r.failed, r.reasons, 'could not be rewritten'), { duration: 15000 })
    if (r.ok) toast.success(`${r.ok} message${r.ok === 1 ? '' : 's'} rewritten`)
    await load()
  }

  /** Off the page for good: never sent, never offered again by the daily find. */
  async function remove(b: Brand) {
    const d = await api({ action: 'remove', brandId: b.brand_id }).catch(e => { toast.error(e.message); return null })
    if (d?.status) { patch(b.brand_id, { status: 'removed' }); toast.success(`${b.name} removed`) }
  }

  async function requeue(b: Brand) {
    await api({ action: 'edit', brandId: b.brand_id, draft: b.draft || '' }).catch(e => toast.error(e.message))
    await load()
  }

  async function settle(b: Brand, went: boolean) {
    await api({ action: 'reset', brandId: b.brand_id, went }).catch(e => toast.error(e.message))
    await load()
  }

  // AN OLD SCOUT CANNOT SEND (Alejandro, Oct 19: every send on SCOUT 1.52.2
  // failed "brand-not-found ... no search box", the bug 1.52.3 fixed). Said
  // once, before anything starts, instead of a failed row per brand.
  function oldScoutWords(): string | null {
    if (!scoutVersion || scoutAtLeast(scoutVersion, SCOUT_TRYBE_HIDDEN_SEND_MIN_VERSION)) return null
    return `Your SCOUT is ${scoutVersion}, and sending to TRYBE needs ${SCOUT_TRYBE_HIDDEN_SEND_MIN_VERSION} or newer: on ${scoutVersion} every send fails with "brand-not-found". Chrome updates SCOUT by itself within a day. To do it now, open chrome://extensions, turn on Developer mode, press Update, then reload this page. Nothing was sent.`
  }

  async function sendAll() {
    const old = oldScoutWords()
    if (old) { toast.error('Update SCOUT first'); say('Send all', old, 'bad'); return }
    // Edits still saving go first, so each message goes as last typed.
    if (pendingSave.current.size) {
      const saves = await Promise.all(Array.from(pendingSave.current.values()))
      if (saves.some(ok => !ok)) { toast.error('An edited message could not be saved. Check it, then press Send all again.'); return }
    }
    const list = queue.slice(0, remaining)
    if (usesRunner) { await startRunner(list, 'Send all'); return }
    await runSends(list, 'Send all')
  }
  /** Hand the list to SCOUT, which sends it by itself (1.48.0). */
  async function startRunner(list: Brand[], label: string) {
    if (access !== 'granted') { toast.error('Allow SCOUT on TRYBE first'); say(label, 'Not started: SCOUT is not allowed on TRYBE yet.', 'bad'); return }
    if (!list.length) { say(label, remaining ? 'Nothing in the queue to send.' : `All ${savedCap} sends of the last 24 hours are used. ${opensWords(freeAt)} The queue waits until then.${sendsMore}`, 'warn'); return }
    const r = await requestTrybeRun(list.map(b => b.brand_id), label)
    if (r.run !== undefined) setScoutRun(r.run ?? null)
    if (r.ok) { toast.success(`SCOUT is sending ${list.length}. You can close this tab or keep working.`); return }
    const why = r.error === 'running' ? 'SCOUT is already sending a list. It takes the next one when that finishes.'
      : r.error === 'no-access' ? 'SCOUT is not allowed on TRYBE yet.' : r.error || 'SCOUT did not answer.'
    toast.error(why); say(label, `Not started: ${why}`, 'bad')
  }
  async function stopRun() {
    if (scoutRun?.on) { const r = await requestTrybeRunStop().catch(() => null); if (r) setScoutRun(r); return }
    stopRef.current = true
  }
  /** One message now, without waiting for the rest. */
  async function sendOne(b: Brand) {
    // One at a time on TRYBE: a Send now waits for SCOUT's own run.
    if (scoutRun?.on) { toast.message('SCOUT is sending your list right now. Press Send now again when it finishes.'); return }
    if (!remaining) { toast.error(`All ${savedCap} sends of the last 24 hours are used. ${opensWords(freeAt)}${sendsMore}`); return }
    const old = oldScoutWords()
    if (old) { toast.error('Update SCOUT first'); say(b.name, old, 'bad'); return }
    await runSends([b], 'Send now')
  }

  async function runSends(list: Brand[], label: string) {
    // EVERY STOP SAYS WHY (2026-10-06: "it didn't do anything when i clicked
    // send all"). A send that could not start used to note it on a row the
    // reload then wiped, so a run could end with nothing on screen.
    if (access !== 'granted') { toast.error('Allow SCOUT on TRYBE first'); say(label, 'Not started: SCOUT is not allowed on TRYBE yet.', 'bad'); return }
    if (!list.length) { say(label, remaining ? 'Nothing in the queue to send.' : `All ${savedCap} sends of the last 24 hours are used. ${opensWords(freeAt)} The queue waits until then.${sendsMore}`, 'warn'); return }
    stopRef.current = false
    setRunSize(list.length)
    setRunning(true)
    say(label, `Starting: ${list.length} request${list.length === 1 ? '' : 's'}, one at a time. Keep this tab open.`, 'info')
    let sentThisRun = 0
    let lastFailed = false
    try {
      for (let i = 0; i < list.length; i++) {
        if (stopRef.current) { say(label, 'Stopped.', 'warn'); break }
        const b = list[i]
        let c = await api({ action: 'claim', brandId: b.brand_id }).catch(e => ({ ok: false, error: e.message }))
        // MVP's server keeps a few seconds between requests: wait and ask once more.
        if (!c.ok && typeof c.retryInMs === 'number' && c.retryInMs <= 15_000) {
          await new Promise(r => setTimeout(r, c.retryInMs + 300))
          c = await api({ action: 'claim', brandId: b.brand_id }).catch(e => ({ ok: false, error: e.message }))
        }
        if (c.capped) { setFreeAt(c.nextFreeAt ?? null); say(label, `All ${c.dailyCap} sends of the last 24 hours are used. ${opensWords(c.nextFreeAt ?? null)}${sendsMore}`, 'warn'); toast.message('Daily cap reached'); break }
        if (!c.ok) { say(b.name, `Not started: ${c.error || 'MVP could not reserve it'}.`, 'bad'); toast.error(`${b.name}: ${c.error || 'could not start'}`); continue }
        setUsed(c.usedToday)
        if (c.nextFreeAt) setFreeAt(c.nextFreeAt)
        setCurrent(b.brand_id)
        patch(b.brand_id, { status: 'sending', send_started_at: new Date().toISOString(), error: null })
        say(b.name, ownTab ? 'SCOUT is sending it through your TRYBE tab.' : 'SCOUT is opening TRYBE to send it.', 'info')
        // With the intro video's TRYBE link when MVP gave one (SCOUT 1.53.7 sends it).
        const res = await requestTrybeSend(c.url, c.name, c.message, c.sample ?? null)
        // What TRYBE listed instead, when SCOUT could not find the brand (1.47.1).
        const seen = Array.isArray(res.seen) && res.seen.length ? `; TRYBE listed: ${res.seen.slice(0, 5).join(', ')}` : ''
        const err = res.error ? `${res.error}${res.steps?.length ? ` (got to: ${res.steps.slice(-3).join(', ')}${seen})` : ''}` : null
        const recorded = await api({ action: 'result', brandId: b.brand_id, outcome: res.outcome, error: err, withVideo: res.withVideo === true }).then(() => true).catch(() => false)
        patch(b.brand_id, {
          status: res.outcome === 'sent' ? 'sent' : res.outcome === 'already' ? 'already' : res.outcome === 'failed' ? 'failed' : 'sending',
          error: res.outcome === 'sent' || res.outcome === 'already' ? null : (err || 'Not confirmed'),
        })
        if (res.outcome === 'sent') say(b.name, `${res.withVideo ? 'Sent with your intro video. ' : ''}${ownTab ? (res.steps?.includes('in your sent requests') ? (res.withVideo ? 'It is in your TRYBE sent requests.' : 'Sent. It is in your TRYBE sent requests.') : (res.withVideo ? 'TRYBE accepted it.' : 'Sent. TRYBE accepted it.')) : 'Sent. TRYBE closed the request box.'}`, 'ok')
        else if (res.outcome === 'already') say(b.name, 'TRYBE already shows a request to this brand.', 'warn')
        else if (res.outcome === 'failed') say(b.name, `Not sent: ${sendWords(err) || 'SCOUT could not send it'}.`, 'bad')
        else say(b.name, `Not confirmed: ${sendWords(err) || 'TRYBE did not show the box closing'}. Check TRYBE's Pending Requests.`, 'warn')
        if (!recorded) say(b.name, 'MVP could not save this result. Reload before sending again.', 'bad')
        if (res.outcome === 'failed' || res.outcome === 'already') setUsed(u => Math.max(0, u - 1))
        setCurrent(null)
        // Two failures in a row usually mean TRYBE changed or signed out: stop.
        if (res.outcome === 'failed' && lastFailed) {
          say(label, 'Two sends in a row failed, so SCOUT stopped.', 'bad')
          toast.error('Two sends in a row failed, so SCOUT stopped. See the run log.')
          break
        }
        lastFailed = res.outcome === 'failed'
        if (res.outcome === 'sent') sentThisRun++
        if (i < list.length - 1 && !stopRef.current) {
          const gap = nextGapMs(sentThisRun, Math.random, list.length)
          setWaitUntil(Date.now() + gap); setNow(Date.now())
          const end = Date.now() + gap
          while (Date.now() < end && !stopRef.current) await new Promise(r => setTimeout(r, 500))
          setWaitUntil(null)
        }
      }
      say(label, `Done: ${sentThisRun} sent.`, sentThisRun ? 'ok' : 'warn')
    } finally {
      setRunning(false); setCurrent(null); setWaitUntil(null)
      await load()
    }
  }

  if (loading) return <div className="flex items-center justify-center py-24"><Loader2 size={16} className="animate-spin" /></div>
  if (loadError && !loadedOnce.current) return (
    <section className="rounded-2xl border p-5 max-w-xl mx-auto mt-10" style={{ borderColor: 'rgba(180,83,9,0.35)', background: 'var(--surface)' }}>
      <p className="text-[15px] font-bold inline-flex items-center gap-2"><AlertTriangle size={15} style={{ color: AMBER }} /> Your TRYBE page did not load</p>
      <p className="text-[13px] mt-1" style={{ color: 'var(--text-2)' }}>{loadError.replace(/\.$/, '')}. Nothing was changed. Try again in a moment.</p>
      <button onClick={() => { setLoading(true); void load().then(d => { if (d) { setCats(d.settings?.categories || []); setKws(d.settings?.keywords || []) } }) }} className="mt-3 inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[13px] font-semibold" style={{ background: PURPLE, color: '#fff' }}><RotateCcw size={13} /> Try again</button>
    </section>
  )

  const card = 'rounded-2xl border p-5'
  const cardStyle = { borderColor: 'var(--border)', background: 'var(--surface)' }
  const soft = { color: 'var(--text-soft)' }
  const btn = 'inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[13px] font-semibold disabled:opacity-50'
  const finderPriorityBox = (
                <FinderPriorities priorities={priorities} onChange={changePriorities}
                  note={prioritiesNote ?? (live && live.prioritiesSaved === false ? { text: isAdmin ? 'Saving priorities and stars needs migration 430 in Supabase. They work for this visit meanwhile.' : 'Your priorities work for this visit; saving them is being set up.', tone: 'warn' } : null)} />
              )
  // THE BAR OVER THE BRANDS: the full toolbar, or in the new layout
  // (trybe_layout) the count, the Filters button and Sort, beside the column.
  const finderToolbar = (compact: boolean) => (
                  <FinderToolbar filters={filters} onFilters={setFilters} name={nameQ} onName={setNameQ}
                    sort={sortBy} sorts={SORTS.filter(s => (!preview || s.id !== 'fit') && (live?.creatorsKnown !== false || s.id !== 'creators' || sortBy === 'creators')).map(s => live?.creatorsKnown !== false ? s : s.id === 'creators' ? { ...s, label: 'Fewest creators (no counts yet)' } : s.id === 'adsPerCreator' ? { ...s, label: 'Most ads per review' } : s)} onSort={v => setSortBy(v as LiveSort)}
                    noCreators={live?.creatorsKnown === false}
                    pay={payType} pays={PAYS.map(p => ({ ...p, label: p.id === 'any' ? 'Any' : p.label, says: PAY_SAYS[p.id] }))} onPay={v => setPayType(v as LivePay)}
                    panelExtra={sortBy === 'picks' ? undefined : finderPriorityBox}
                    compact={compact}
                    lead={compact ? (() => {
                      const n = panelFiltersOn(filters) + (payType !== 'any' ? 1 : 0) + (filters.sells ? 1 : 0) + (filters.countedBy ? 1 : 0) + (cats.length ? 1 : 0)
                      const badge = n > 0 && <span className="min-w-[1.25rem] rounded-full px-1.5 text-[11px] leading-5 text-center tabular-nums" style={{ background: PURPLE, color: '#fff' }}>{n}</span>
                      const look = { borderColor: n ? PURPLE : 'var(--border-2)', color: n ? PURPLE : undefined }
                      return (<>
                        <p className="text-[17px] font-bold mr-1">{live ? live.matched.toLocaleString() : '...'}{live?.capped ? '+' : ''} brand{live?.matched === 1 ? '' : 's'} match</p>
                        {liveLoading && <Loader2 size={14} className="animate-spin" style={{ color: PURPLE }} />}
                        {/* A phone opens the column above the brands. */}
                        <button type="button" onClick={() => setFiltersOpen(o => !o)} aria-expanded={filtersOpen} aria-controls="trybe-filters"
                          className="lg:hidden inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-semibold" style={look}>
                          <SlidersHorizontal size={14} /> {filtersOpen ? 'Hide filters' : 'Filters'}{badge}
                        </button>
                        {/* A wide screen can put the column away to give the table the room. */}
                        <button type="button" onClick={() => setFiltersHidden(h => { try { localStorage.setItem('mvp.trybe.filtersHidden', h ? '0' : '1') } catch { /* this visit only */ } return !h })} aria-expanded={!filtersHidden} aria-controls="trybe-filters"
                          className="hidden lg:inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-semibold" style={look}>
                          <SlidersHorizontal size={14} /> {filtersHidden ? 'Show filters' : 'Hide filters'}{filtersHidden && badge}
                        </button>
                      </>)
                    })() : undefined} />
  )
  // NO DAILY CAP OR DAILY BOX ANY MORE (Seb, 2026-11-18): the cap is 200 for
  // everyone, and the daily 20 have their own card under the search
  // (components/labs/TrybeDailyBrands).
  // SCOUT sending by itself does not lock the page: its copy says keep
  // working, and a draft never touches a brand being sent (the server writes
  // drafts only to brands still waiting).
  const busy = !!finding || pageRunning
  // WHAT CHANGED CAN MESSAGE TOO (Seb, 2026-10-16): the same draft and send
  // steps as Find brands and Ready to send, handed to the brand details there.
  // Not on the Amazon plan's preview, which only shows the details.
  const peekActions: PeekActions | undefined = preview ? undefined : {
    mineOf: (id) => { const b = brands.find(x => x.brand_id === id); return b ? { status: b.status, draft: b.draft, notFit: notFitIds.has(id) } : null },
    message: async (id) => { await draftPicked([id]) },
    messageMany: async (ids) => { await draftPicked(ids) },
    send: async (id) => {
      const b = brands.find(x => x.brand_id === id)
      if (!b || !b.draft) { toast.error('That message is not in Ready to send any more. Reload the page.'); return }
      await sendOne(b)
      const after = (await api().catch(() => null))?.brands as Brand[] | undefined
      const now = after?.find(x => x.brand_id === id)?.status
      if (now === 'sent') toast.success(`Sent to ${b.name}`)
      else if (now === 'already') toast.message(`TRYBE already shows a request to ${b.name}`)
      else if (now === 'failed') toast.error(`${b.name}: not sent. Sent shows why, and it can be sent again.`)
      else if (now === 'sending') toast.message(`${b.name}: TRYBE did not confirm it. Check TRYBE's Pending Requests.`)
      // Still in Ready to send: the send never started, and sendOne said why.
    },
    openList: (where) => go(where),
    busy,
    sendBlocked: access !== 'granted' ? 'Allow SCOUT on TRYBE first (top of this page).' : null,
    standingOf: (id, name) => standingOfBrand({ brand_id: id, name }),
  }
  const sendBlocked = access !== 'granted' ? 'Allow SCOUT on TRYBE first.'
    : ownTab && trybeTab === 'closed' ? 'Open TRYBE first (top of this page) and leave that tab open: SCOUT sends through it.'
    : ownTab && trybeTab === 'signed-out' ? 'Your TRYBE tab is signed out. Sign in there first.'
    : !remaining ? `All ${savedCap} sends of the last 24 hours are used. ${opensWords(freeAt)}${sendsMore}` : !queue.length ? 'Nothing drafted yet.' : null

  // Chats with new messages, not messages, and no group chats (lib/trybe-alerts).
  const unread = inboxSnapshot(inbox?.convos || []).unread
  // THE SAME NUMBER AS THE SIDEBAR (Seb, 2026-11-06): until this page has
  // read the inbox itself, the count MVP last saved, the one the sidebar
  // shows, so the menu here never says nothing while the sidebar says 2.
  const navUnread = inbox ? unread : savedUnread
  const sentRows = history.map(b => {
    // The chat is shown for any brand; it counts as a reply only per replyConvo.
    const c = inbox ? convoFor(b.name, inbox.convos) : null
    const answered = WENT.includes(b.status) && (!!b.replied_at || (inbox ? !!replyConvo(b, inbox.convos) : false))
    const lastMine = c && inbox ? lastIsMine(c, inbox.me, inbox.myName) : null
    // REPLIED = A CONVERSATION EXISTS (Seb, 2026-10-08: "i know for a fact
    // that brands have responded"). TRYBE opens a chat with a brand only once
    // it accepts or writes back, so a sent brand with one has answered, whoever
    // wrote last. TRYBE's list does not reliably say who wrote last, which
    // left this at zero. A reply stamped before (replied_at) stays a reply.
    const reply: 'replied' | 'none' | 'unknown' = answered ? 'replied' : !inbox ? 'unknown' : 'none'
    // Where the request stands on TRYBE, when its request list was read.
    // The same rule as Replied: a chat opened after the request.
    const rqState = requests ? requestState(requests.flags[b.brand_id], inbox ? answered : null) : null
    const rq = rqState ? { state: rqState } : null
    return { b, c, reply, lastMine, rq }
  })
  const repliedCount = sentRows.filter(r => r.reply === 'replied').length
  // Out of requests that went, not every attempt: a failed send never asked anyone.
  const wentCount = history.filter(b => WENT.includes(b.status)).length
  const weekAgo = Date.now() - 7 * 86_400_000
  // This week: stamped in the last seven days, or seen now and not yet stamped.
  const repliedWeek = sentRows.filter(r => r.reply === 'replied' && (r.b.replied_at ? Date.parse(r.b.replied_at) >= weekAgo : true)).length
  // BEST BETS: brands that fit the saved categories and keywords and are not
  // on the list yet, best pick first. Listed on Today, counted in Your week.
  const bestBets = (live?.brands || []).filter(b => !b.status || b.status === 'new').slice().sort((a, b) => (b.pick ?? -1) - (a.pick ?? -1)).slice(0, 6)
  // Opens Today when needed, then scrolls to the list once it is drawn.
  const openBestBets = () => {
    if (tab !== 'home') go('home')
    const still = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    let tries = 0
    const look = () => {
      const el = document.getElementById('trybe-best-bets')
      if (el) el.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' })
      else if (++tries < 60) requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  }

  return (
    <DossierCtx.Provider value={v2 ? openDossier : null}>
    {dossierOf && <TrybeDossier key={dossierOf.id} brandId={dossierOf.id} name={dossierOf.name} onClose={() => setDossierOf(null)} actions={peekActions} scout={scoutOpens} onScripts={(id, nm) => { setDossierOf(null); setScriptsFor({ id, name: nm }); go('create') }}
      canDetails={access === 'granted' && scoutAtLeast(scoutVersion, SCOUT_TRYBE_PLAYBOOK_MIN_VERSION)} isAdmin={isAdmin} />}
    <div className="max-w-6xl mx-auto px-0 sm:px-4 py-6 sm:py-8 space-y-6" style={{ color: 'var(--text)' }}>
      <Suspense fallback={null}><TabQueryWatcher onTab={onTabQuery} /></Suspense>
      {/* THE PAGE'S NAME, for screen readers: the top of TRYBE starts with its menu (Seb, 2026-12-22, option B). */}
      <h1 className="sr-only">TRYBE</h1>

      {/* START HERE: SCOUT (Seb, 2026-11-20: "people know how to and where to
          download and install Scout, because Scout is necessary to run Tribe,
          even on the free account ... when new people come in without zero
          experience with MVP, they need to know what's up"). First thing on
          the page until SCOUT answers in this Chrome; a phone or another
          browser is told where SCOUT works instead of a button that cannot. */}
      {!preview && access === 'no-scout' && (() => {
        const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent
        const phone = /Mobi|Android|iPhone|iPad/i.test(ua)
        const chrome = /Chrome\//.test(ua) && !/Edg\/|OPR\/|SamsungBrowser/.test(ua)
        const stepsS: Array<{ title: string; text: string; action?: React.ReactNode }> = [
          { title: 'Add SCOUT to Chrome', text: 'SCOUT is MVP\u2019s free Chrome extension. It takes a few seconds.',
            action: <a href={SCOUT_STORE_LISTING_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-[14px] font-bold" style={{ background: PURPLE, color: '#fff' }}>Add SCOUT from the Chrome Web Store <ExternalLink size={13} /></a> },
          { title: 'Pin it', text: 'Press the puzzle piece at the top right of Chrome and pin SCOUT, so you can see it working.' },
          { title: 'Sign in to TRYBE in this Chrome', text: 'SCOUT works in your own TRYBE account, from your browser. MVP never asks for your TRYBE password.',
            action: <a href="https://jointrybe.com" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-semibold" style={{ border: '1px solid var(--border)' }}>Open jointrybe.com <ExternalLink size={12} /></a> },
          { title: 'Come back and reload this page', text: 'Chrome asks once to let SCOUT work on TRYBE: press Allow. Then MVP finds brands, sends your requests and reads your inbox through it.',
            action: <button onClick={() => window.location.reload()} className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-semibold" style={{ border: `1px solid ${PURPLE}`, color: PURPLE }}><RotateCcw size={13} /> I added SCOUT: reload this page</button> },
        ]
        return (
          <section className="rounded-2xl border-2 p-5 sm:p-6" style={{ borderColor: PURPLE, background: 'rgb(var(--brand-rgb) / 0.05)' }} aria-label="Start here: add SCOUT to Chrome">
            <div className="flex items-start gap-3">
              <span className="w-11 h-11 shrink-0 rounded-2xl grid place-items-center" style={{ background: PURPLE, color: '#fff' }}><Puzzle size={20} /></span>
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: PURPLE }}>Start here</p>
                <h2 className="text-[19px] font-bold leading-tight">TRYBE in MVP runs through SCOUT, our free Chrome extension</h2>
                <p className="text-[13px] mt-1" style={soft}>Without it MVP cannot reach your TRYBE: no brands to request, no inbox, no earnings. Four steps, about two minutes.</p>
              </div>
            </div>
            {(phone || !chrome) && (
              <p className="mt-3 text-[13px] font-semibold rounded-xl px-3 py-2" style={{ background: 'rgba(180,83,9,0.09)', color: AMBER }}>
                {/* Said as it is (Seb, 2026-12-01): SCOUT never runs on a phone, so this page's
                    buttons never work here, set up on the computer or not. */}
                {phone
                  ? <>SCOUT works in Google Chrome on a computer, and phones cannot add it, so finding brands, sending requests, replies and uploads to TRYBE happen there. On this phone, the phone page shows what is waiting, the scripts to film, and takes your recordings. <button onClick={() => { try { sessionStorage.removeItem(TRYBE_FULL_PAGE_KEY) } catch { /* storage blocked */ } window.location.reload() }} className="underline">Open the phone page</button></>
                  : 'SCOUT is a Google Chrome extension. Open MVP in Chrome on this computer to set it up.'}
              </p>
            )}
            <ol className="mt-4 grid gap-3 sm:grid-cols-2">
              {stepsS.map((x, i) => (
                <li key={x.title} className="rounded-xl border p-3.5 flex gap-3" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
                  <span className="w-7 h-7 shrink-0 rounded-full grid place-items-center text-[13px] font-bold" style={i === 0 ? { background: PURPLE, color: '#fff' } : { border: '1px solid var(--border)', color: 'var(--text-soft)' }}>{i + 1}</span>
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold">{x.title}</p>
                    <p className="text-[12.5px] mt-0.5" style={soft}>{x.text}</p>
                    {x.action && <div className="mt-2">{x.action}</div>}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )
      })()}

      {/* TRYBE OPEN FIRST: everything below goes through the creator's TRYBE tab. */}
      {/* Not allowed on TRYBE yet, or no longer: the same card asks for it first. */}
      {!preview && tabScout && (access === 'granted' || access === 'not-granted') && (
        <TrybeTabGate state={access === 'not-granted' ? 'not-allowed' : trybeTab} inBackground={tabScout && tabOpens} onCheck={lookTab} holdPopup={autoOpening} openTried={openTried}
          onAllowed={() => { setAccess('granted'); lookTab() }} />
      )}

      {/* SCOUT DID NOT ANSWER: said as that, with a way to ask again, never as "not allowed". */}
      {!preview && access === 'no-answer' && (
        <p className="text-[13px] rounded-xl px-3 py-2.5 inline-flex flex-wrap items-center gap-2" style={{ background: 'rgba(180,83,9,0.09)', color: AMBER }}>
          <AlertTriangle size={14} /> SCOUT did not answer just now, so MVP cannot tell whether it is allowed on TRYBE. If this keeps happening, turn SCOUT off and on again in chrome://extensions.
          <button onClick={() => void requestTrybeAccess(false).then(r => { setAccess(r.state); setScoutVersion(r.version ?? null) })} className="font-semibold underline">Check again</button>
        </p>
      )}
      {v2
        ? <TrybeNav tab={tab} queue={queue.length} unread={navUnread} due={dueSoon} edits={editsWaiting} invites={preview ? 0 : invitesNow} samples={preview ? 0 : samplesWaiting} go={go} layout={layout} topBoard={topBoard} adWatch={adWatch} attribution={attribution} amazonMatch={amazonMatch} studio={studio || paid} editingOff={editingOff} locked={free ? proOnly : undefined} />
        : <TrybeMenu tab={tab} lockedTab={lockedTab} preview={preview} queue={queue} history={history} unread={navUnread} changes={changes} go={go} />}
      {/* The menu count and Today depend on this save: a failure is said here. */}
      {alertsError && <p className="text-[12px] -mt-2 mb-3 inline-flex items-center gap-1" style={{ color: AMBER }}><AlertTriangle size={12} /> The inbox was read, but the reply alert for the menu and Today could not be saved: {alertsError}</p>}

      {finding && (
        <p className="text-[12px] inline-flex items-center gap-1.5 rounded-lg px-3 py-2" style={{ background: 'rgb(var(--brand-rgb) / 0.08)', color: PURPLE }}>
          <Loader2 size={12} className="animate-spin" /> {finding.stage}{finding.total ? ` (${finding.done ?? 0} of ${finding.total})` : '...'}
        </p>
      )}

      {/* YOUR WEEK, ONE BAR AT THE TOP (Seb, 2026-12-19: "merge them into one
          bar at the top"): what changed on TRYBE, the best bets MVP found,
          replies waiting and requests ready to go. Each part opens its page;
          Today no longer has a second Your week line of its own. Each part is
          its own pill, so a long week wraps cleanly on a phone. */}
      {!preview && (() => {
        const parts: Array<{ text: string; open: () => void }> = []
        for (const text of changesParts(changes)) parts.push({ text, open: () => go('changes') })
        if (v2 && bestBets.length) parts.push({ text: `${bestBets.length} best bet${bestBets.length === 1 ? '' : 's'} for you`, open: openBestBets })
        if (inbox && unread) parts.push({ text: `${unread} unread repl${unread === 1 ? 'y' : 'ies'}`, open: () => go('inbox') })
        if (queue.length) parts.push({ text: `${queue.length} message${queue.length === 1 ? '' : 's'} ready to send`, open: () => go('queue') })
        // THE MVP VIDEO KIT beside Your week (Seb, 2026-12-22, option B); in the
        // TRYBE-only app it is a button in the top bar.
        const kitHere = !frame
        if (!parts.length) return kitHere ? <div className="flex justify-end"><VideoKitButton /></div> : null
        return (
          <div data-tour="your-week" aria-label="Your week" className="flex flex-wrap items-center gap-2 rounded-2xl border px-4 py-2.5" style={{ borderColor: 'rgb(var(--brand-rgb) / 0.35)', background: 'rgb(var(--brand-rgb) / 0.05)' }}>
            <span className="inline-flex items-center gap-2 text-[14px] font-bold mr-1" style={{ color: PURPLE }}><span className="w-2 h-2 rounded-full" style={{ background: PURPLE }} aria-hidden /> Your week</span>
            {parts.map((x, i) => (
              <button key={i} type="button" onClick={x.open} className="rounded-full px-3 py-1 text-[13.5px] font-semibold hover:underline focus-visible:outline focus-visible:outline-2" style={{ color: 'var(--text)', background: 'var(--surface)', border: '1px solid var(--border-2, var(--border))' }}>
                {x.text}
              </button>
            ))}
            {kitHere && <span className="ml-auto"><VideoKitButton /></span>}
          </div>
        )
      })()}

      {/* NEW HERE? (Seb, 2026-12-22, option B): the tour and where to join TRYBE
          in one small row under the menu for a member's first days here, then it
          hides itself (lib/trybe-new-here), or with its X. After that the tour is
          in the account menu (TRYBE-only app) and the corner button. */}
      {!preview && newHere && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border px-4 py-2.5" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
          <span className="text-[14px] font-bold">New here?</span>
          <TourButton />
          <a href={TRYBE_JOIN_URL} target="_blank" rel="sponsored noopener noreferrer" title="MVP's referral link"
            className="inline-flex items-center gap-1 text-[13.5px] font-semibold underline" style={{ color: PURPLE }}>
            Join free on TRYBE <span className="font-normal">(MVP&rsquo;s referral link)</span> <ExternalLink size={12} />
          </a>
          <span className="text-[12.5px]" style={soft}>Shown for your first visits, then it hides itself.</span>
          <button type="button" onClick={closeNewHere} aria-label="Hide the New here row" className="ml-auto rounded-lg p-1 hover:bg-[var(--surface-2,var(--surface-hover))]" style={soft}><X size={16} /></button>
        </div>
      )}

      {/* TRYBE MVP Plus: what the plan has, and what Pro adds (lib/trybe-plan). */}
      {/* In the TRYBE-only app it is drawn inside the top bar counter's panel
          (components/layout/TrybeFrame useTrybePlanSlot; Seb, 2026-12-22, option B). */}
      {paid && paidInfo && (!frame || planSlot) && wrapPlan(
        <section className="rounded-2xl border p-4 flex flex-wrap items-center gap-3" style={{ borderColor: 'rgb(var(--brand-rgb) / 0.35)', background: 'rgb(var(--brand-rgb) / 0.05)' }}>
          <div className="flex-1 min-w-[16rem]">
            <p className="text-[15px] font-bold">{TRYBE_PLAN_NAME}{paidInfo.trial ? ', free trial' : ''}</p>
            {/* THE 3 FREE DAYS (lib/trybe-plan TRYBE_TRIAL): when they end, what they hold, and what is left. */}
            {paidInfo.trial && (
              <p className="text-[13px] mt-0.5 font-semibold" style={{ color: 'var(--text)' }}>
                {paidInfo.trial.endsAt && Number.isFinite(Date.parse(paidInfo.trial.endsAt)) ? `Your free days end ${new Date(paidInfo.trial.endsAt).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}; your card is charged then unless you cancel from Billing. ` : ''}{TRYBE_TRIAL_HOLDS}
              </p>
            )}
            {(() => {
              // THE FULL MONTH IN THE FULL MONTH'S NUMBERS (review 2026-12-07): in
              // the free days the server sends the trial's allowances (2 sets, 10
              // replies, 50 a day), and they were said here as "From day 4 ... a
              // month". What is left of the trial is said as the trial's; what
              // opens on day 4 is always lib/trybe-plan's whole month.
              const full = plusAllowances(false)
              const t = !!paidInfo.trial
              const leftNow = [
                paidInfo.scriptsLeft != null ? `${paidInfo.scriptsLeft} of ${paidInfo.scriptsMonthly} ${paidInfo.scriptsMonthly === 1 ? 'set' : 'sets'} of brand scripts` : null,
                paidInfo.repliesLeft != null ? `${paidInfo.repliesLeft} of ${paidInfo.repliesMonthly} suggested replies` : null,
              ].filter(Boolean).join(' and ')
              return (
                <>
                  {t && leftNow && <p className="text-[13px] mt-0.5" style={{ color: 'var(--text)' }}>Left in your free days: {leftNow}.</p>}
                  <p className="text-[13px] mt-0.5" style={{ color: 'var(--text-2)' }}>{t ? `From day ${TRYBE_TRIAL_DAYS + 1}: ` : ''}Everything in TRYBE MVP Free, plus {VIDEO_EDITING_OFF ? '' : `the Video Builder (${full.videos} videos a month, each with its script), `}{full.scriptSets * SCRIPTS_PER_SET} brand scripts a month{VIDEO_EDITING_OFF ? '' : ' for ideas'} ({full.scriptSets} sets of {SCRIPTS_PER_SET}{!t && paidInfo.scriptsLeft != null ? `, ${paidInfo.scriptsLeft} ${paidInfo.scriptsLeft === 1 ? 'set' : 'sets'} left` : ''}), {full.briefReads} brief reads, {full.replies} suggested replies{!t && paidInfo.repliesLeft != null ? ` (${paidInfo.repliesLeft} left)` : ''}, {PAID_REPLY_READS_MONTHLY} AI reads of what brands answer about your sales{VIDEO_EDITING_OFF ? ' a month' : ` and ${full.music} new music tracks a month`}, and requests from your own message, {full.dailySends} a day. Every TRYBE page is open to you, including What&rsquo;s working, Star brands and What changed. Pro writes each brand its own message, finds 20 new brands for you every day and opens every tool in MVP.</p>
                </>
              )
            })()}
          </div>
          {!frame && <a href="/billing?plan=pro" className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[13px] font-semibold" style={{ background: PURPLE, color: '#fff' }}>See Pro <ArrowRight size={13} /></a>}
        </section>
      )}

      {/* TRYBE MVP FREE: what is open, and what Pro adds (lib/trybe-free).
          In the TRYBE-only frame its top bar says this, with the Pro button. */}
      {free && !paid && !frame && (
        <section className="rounded-2xl border p-4 flex flex-wrap items-center gap-3" style={{ borderColor: 'rgb(var(--brand-rgb) / 0.35)', background: 'rgb(var(--brand-rgb) / 0.05)' }}>
          <div className="flex-1 min-w-[16rem]">
            <p className="text-[15px] font-bold">TRYBE MVP Free</p>
            {/* The next plan up is TRYBE MVP Plus, never Pro (Seb, 2026-12-19):
                this said Pro suggests replies and writes "as many scripts as
                you need", neither true (overnight audit, 2026-12-20). */}
            <p className="text-[13px] mt-0.5" style={{ color: 'var(--text-2)' }}>Find brands, see the Top 100, request brands with your own message ({FREE_DAILY_SENDS} a day), answer your inbox, upload your videos, track your earnings and write {FREE_BRAND_SCRIPTS} brand scripts a month. It all runs through SCOUT, our free Chrome extension.{PLUS_OFFERED ? ` ${PLUS_TOPBAR_LINE}` : ''}</p>
          </div>
          <SeePlus solid />
        </section>
      )}

      {/* THE AMAZON PLAN'S PREVIEW: what is open, and what Pro adds. */}
      {preview && (
        <section className="rounded-2xl border p-4 flex flex-wrap items-center gap-3" style={{ borderColor: 'rgb(var(--brand-rgb) / 0.35)', background: 'rgb(var(--brand-rgb) / 0.05)' }}>
          <div className="flex-1 min-w-[16rem]">
            <p className="text-[15px] font-bold">TRYBE preview on your plan</p>
            <p className="text-[13px] mt-0.5" style={{ color: 'var(--text-2)' }}>Find brands is open: see which TRYBE brands you already filmed on Amazon, rank them by what matters to you, filter, star and pass. Pro writes and sends your messages, plans your videos from each brand&rsquo;s brief, reads your inbox and tracks what each brand pays you.</p>
          </div>
          <a href="/billing" className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[13px] font-semibold" style={{ background: PURPLE, color: '#fff' }}>See Pro <ArrowRight size={13} /></a>
        </section>
      )}

      {/* What the daily refresh is doing, or did last time. */}
      {isAdmin && !preview && (
        <section className="rounded-2xl border px-4 py-3 text-[13px] space-y-1.5" style={{ borderColor: 'rgb(var(--brand-rgb) / 0.35)', background: 'rgb(var(--brand-rgb) / 0.04)' }} aria-live="polite">
          {/* REFRESH EVERYTHING, the team's button. It sat in the page header until
              the top of TRYBE was cut down to the menu first (Seb, 2026-12-22). */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">Team only</span>
            {daily?.running
            ? <button onClick={() => { dailyStop.current = true }} className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold rounded-full px-3 py-1.5" style={{ background: PURPLE, color: '#fff' }} title="Stop after the brand being read now">
                <Loader2 size={12} className="animate-spin" /> Refreshing... Stop
              </button>
            : <button onClick={() => void dailyRefresh()} className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold rounded-full px-3 py-1.5" style={{ background: PURPLE, color: '#fff' }}
                title="Team only: every TRYBE job, each until it is done: TRYBE's brand list and new brands, the Top 100, every brand's products, websites, website ranks, Google searches, TikTok and pay lines, and Meta ads for every brand. Can run all night; Stop keeps everything read, and the next press carries on.">
                <RotateCcw size={12} /> Refresh everything
              </button>}
          </div>
          {daily && (
            <>
              <p className="font-semibold flex flex-wrap items-center gap-2">
                Refresh everything {daily.running ? (autoDaily.current ? 'running by itself' : 'running') : `last run ${new Date(daily.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}${daily.auto ? ', by itself' : ''}`}
                {!daily.running && Date.now() - Date.parse(daily.at) > 30 * 3600_000 && <span style={{ color: AMBER }}>More than a day ago.</span>}
                <span className="text-[11px] font-normal" style={soft}>Team only. Each job runs until it is done; Stop keeps what was read. MVP&rsquo;s server also reads websites, ranks, Google searches and products by itself.</span>
              </p>
              {daily.steps.map((x) => (
                <p key={x.id} className="flex gap-2"><span className="w-20 shrink-0 font-semibold" style={{ color: DAILY_STYLE[x.state].color }}>{DAILY_STYLE[x.state].word}</span><span><b>{x.label}</b>{x.text ? `: ${x.text}` : ''}</span></p>
              ))}
            </>
          )}
          {/* EVERY MORNING, BY ITSELF (SCOUT 1.56.0). */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-2" style={daily ? { borderTop: '1px solid rgb(var(--brand-rgb) / 0.2)' } : undefined}>
            {canMorning ? (
              <>
                <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                  <input type="checkbox" className="w-4 h-4" style={{ accentColor: 'var(--accent)' }} checked={!!morning?.on} disabled={morningBusy || !morning}
                    onChange={(e) => void setMorningRun(e.target.checked, morning?.hour ?? 4, morning?.minute ?? 0)} />
                  Run it by itself every morning at
                </label>
                <select aria-label="Hour of the morning run" value={morning?.hour ?? 4} disabled={morningBusy || !morning}
                  onChange={(e) => void setMorningRun(!!morning?.on, Number(e.target.value), 0)}
                  className="rounded-lg border bg-transparent px-2 py-1 text-[13px]" style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>
                  {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</option>)}
                </select>
                <span className="basis-full text-[12px]" style={soft}>{morningWords(morning)}</span>
                {/* DID IT RUN: started and finished, as MVP heard it, never assumed. */}
                {(() => { const w = autoRunWords(autoLast, morning?.lastResult === 'opened' ? morning.lastAt : null); return <span className="basis-full text-[12.5px] font-semibold" style={{ color: w.tone === 'ok' ? GREEN : w.tone === 'warn' ? AMBER : 'var(--text-2)' }}>{w.text}</span> })()}
                <span className="basis-full text-[12px]" style={soft}>What it does: checks TRYBE is open and signed in, then reads TRYBE&rsquo;s Top 100 and brand list (anything older than 3 hours), every brand&rsquo;s products, and the Meta ad counts not read this week. Find brands, Home and Best bets show what it read, for everyone on MVP.</span>
              </>
            ) : (
              <span className="text-[12px]" style={soft}>Running it by itself every morning needs SCOUT {SCOUT_TRYBE_MORNING_MIN_VERSION}. Yours is {scoutVersion || 'not known yet'}; Chrome brings it once the Web Store has it.</span>
            )}
          </div>
        </section>
      )}

      {/* SETUP CHECK: shown until everything is ready, with the next step. */}
      {!preview && (() => {
        if (access === 'checking') return null
        const steps: Array<{ done: boolean; title: string; ok: string; todo: string; action?: React.ReactNode }> = [
          { done: access !== 'no-scout', title: 'SCOUT in this Chrome', ok: 'Installed.', todo: 'SCOUT is MVP\u2019s Chrome extension. It works in your own TRYBE, in your browser.',
            action: <a href={SCOUT_STORE_LISTING_URL} target="_blank" rel="noopener noreferrer" className={btn} style={{ background: PURPLE, color: '#fff' }}>Install SCOUT from the Chrome Web Store <ExternalLink size={12} /></a> },
          // Up to date means new enough to work through its own TRYBE tab and
          // send (review 2026-10-24: 1.47 was ticked, then Send said "Update SCOUT first").
          { done: access !== 'no-scout' && access !== 'old' && scoutAtLeast(scoutVersion, SCOUT_TRYBE_OWN_TAB_MIN_VERSION), title: 'SCOUT up to date', ok: scoutVersion ? `Version ${scoutVersion}.` : 'Up to date.', todo: `${scoutVersion ? `Version ${scoutVersion}; ` : ''}sending needs SCOUT ${SCOUT_TRYBE_OWN_TAB_MIN_VERSION} or newer. Chrome updates SCOUT by itself within a day. To do it now, open chrome://extensions, turn on Developer mode and press Update.` },
          { done: access === 'granted', title: 'SCOUT allowed on TRYBE', ok: 'Allowed.', todo: 'Chrome asks you once to let SCOUT read and act on jointrybe.com.',
            action: access === 'not-granted' ? <button onClick={() => void allow()} className={btn} style={{ background: PURPLE, color: '#fff' }}>Allow SCOUT on TRYBE</button> : undefined },
          ownTab
            // SCOUT 1.53.2: the TRYBE tab SCOUT works through, open and signed in.
            ? { done: trybeTab === 'open' || trybeTab === 'checking', title: 'TRYBE open in this Chrome', ok: trybeTabWords('open').ok, todo: trybeTabWords(trybeTab === 'checking' ? 'closed' : trybeTab).todo,
                action: <a href={TRYBE_OPEN_URL} target="_blank" rel="noopener noreferrer" className={btn} style={{ background: PURPLE, color: '#fff' }}>Open TRYBE <ExternalLink size={12} /></a> }
            // Counted as signed in until a read of TRYBE fails, so the card does not
            // flash while the inbox is still being read.
            : { done: access === 'granted' && !inboxError, title: 'Signed in to TRYBE', ok: 'MVP can read your TRYBE.', todo: inboxError ? `TRYBE did not answer: ${inboxError}. Open jointrybe.com in this Chrome and sign in.` : 'Open jointrybe.com in this Chrome and sign in.',
                action: <a href="https://jointrybe.com" target="_blank" rel="noopener noreferrer" className={btn} style={{ border: '1px solid var(--border)' }}>Open jointrybe.com <ExternalLink size={12} /></a> },
          { done: !!saved?.core.trim(), title: 'Your core message', ok: 'Written.', todo: 'What every brand reads, in your words. Write it once in Find brands.',
            action: <button onClick={() => { go('find'); setEditingCore(true); window.setTimeout(() => document.getElementById('trybe-core-message')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80) }} className={btn} style={{ border: '1px solid var(--border)' }}>Write it</button> },
          // No niche step (Seb, 2026-10-14: "niche should not be in there.. since
          // it may change depending on what users are searching for"). The
          // search lives in Find brands, and changes with every search.
        ]
        // ONE PLACE TO ACT (review 2026-10-24): while the TRYBE card at the
        // top asks to allow SCOUT or open TRYBE, these two steps point to it
        // instead of a second button that behaves differently.
        const gateShows = tabScout && (access === 'not-granted' || (access === 'granted' && (trybeTab === 'closed' || trybeTab === 'signed-out' || trybeTab === 'unknown')))
        if (gateShows) for (const x of steps) if (!x.done && (x.title === 'SCOUT allowed on TRYBE' || x.title === 'TRYBE open in this Chrome')) { x.action = undefined; x.todo = 'Use the TRYBE card at the top of this page.' }
        const next = steps.findIndex((x) => !x.done)
        // The start card at the top shows the first steps while SCOUT is missing.
        if (next < 0 || access === 'no-scout') return null
        return (
          <section className="rounded-2xl border p-5" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
            <div className="flex flex-wrap items-baseline gap-2 mb-2">
              <h2 className="text-[18px] font-bold">Setup check</h2>
              <span className="ml-auto text-[13px] font-semibold" style={{ color: PURPLE }}>Next: {steps[next].title}</span>
            </div>
            <ol className="divide-y" style={{ borderColor: 'var(--border)' }}>
              {steps.map((x, i) => (
                <li key={x.title} className="flex items-start gap-3 py-2.5" style={{ borderColor: 'var(--border)' }}>
                  <span className="mt-0.5 w-6 h-6 shrink-0 rounded-full inline-flex items-center justify-center text-[12px] font-bold"
                    style={x.done ? { background: GREEN, color: '#fff' } : i === next ? { background: PURPLE, color: '#fff' } : { border: '1px solid var(--border)', color: 'var(--text-soft)' }}>
                    {x.done ? <Check size={14} /> : i + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-[14.5px] font-semibold flex flex-wrap items-center gap-2" style={!x.done && i !== next ? soft : undefined}>
                      {x.title}{i === next && <span className="text-[11px] font-bold rounded-full px-2 py-0.5" style={{ background: 'rgb(var(--brand-rgb) / 0.10)', color: PURPLE }}>Next</span>}
                    </p>
                    <p className="text-[13px]" style={soft}>{x.done ? x.ok : x.todo}</p>
                    {i === next && x.action && <div className="mt-2">{x.action}</div>}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )
      })()}

      {/* The numbers that matter today. */}
      {!preview && !v2 && <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat accent={PURPLE} label="Used of your daily cap" value={`${used} of ${savedCap}`} hint={remaining ? `${remaining} more can go now` : opensWords(freeAt)} onClick={() => go('sent')} />
        <Stat accent="#0E7490" label="Ready to send" value={String(queue.length)} hint={queue.length ? 'Messages written' : 'Nothing written yet'} onClick={() => go('queue')} />
        <Stat accent={GREEN} label="Replied this week" value={inbox || repliedCount ? String(repliedWeek) : inboxError || !canInbox ? 'Not read' : '...'} hint={inbox || repliedCount ? `${repliedCount} of ${wentCount} sent have replied` : inboxError ? 'Could not read TRYBE' : canInbox ? 'Reading TRYBE...' : 'Needs SCOUT on TRYBE'} tone={repliedWeek ? GREEN : undefined} onClick={() => go('sent')} />
        <Stat accent="#DB2777" label="Unread chats" value={inbox ? String(unread) : inboxError || !canInbox ? 'Not read' : '...'} hint={inbox ? (unread ? 'With new messages, group chats left out' : 'All caught up') : inboxError ? 'Could not read TRYBE' : canInbox ? 'Reading TRYBE...' : 'Needs SCOUT on TRYBE'} tone={unread ? PURPLE : undefined} onClick={() => go('inbox')} />
      </div>}
      {/* Where you are, and what it is for. */}
      {(() => {
        const t = TABS.find((x) => x.id === (lockedTab ?? tab))
        if (!t || t.id === 'home') return null
        const Icon = t.icon
        // Outreach and Earnings hold two pages each: the switch between them.
        // The new menu (trybe_layout) gives every page its own button, so
        // no page carries a second switch.
        const tile = TILES.find((x) => x.tabs.includes(t.id))
        // The card menu's job colour, so the header matches the card just pressed.
        const color = (layout && pageColorV3(t.id)) || tile?.color || PURPLE
        const pair = !layout && tile && tile.tabs.length > 1 ? tile.tabs : null
        // BOLDER (Seb, 2026-12-19: "Make the page header under the menu
        // bolder"): a solid icon square in the job's colour, the title large
        // and extra bold, its line in the stronger grey, and the job it sits
        // in named above it when that name differs from the page's own.
        const name = (layout && pageLabelV3(t.id)) || t.label
        const job = layout ? pageJobV3(t.id) : null
        return (
          <div id={PAGE_TOP_ID} className="flex flex-wrap items-center gap-3.5 scroll-mt-24">
            <span className="w-12 h-12 shrink-0 rounded-2xl inline-flex items-center justify-center" style={{ background: color, color: '#fff', boxShadow: `0 6px 18px color-mix(in srgb, ${color} 30%, transparent)` }}><Icon size={24} aria-hidden="true" /></span>
            <div className="min-w-0 flex-1">
              {job && job !== name && <p className="text-[11.5px] font-bold uppercase leading-none mb-1" style={{ color: `color-mix(in srgb, ${color} 80%, var(--text))`, letterSpacing: '0.08em' }}>{job}</p>}
              <h2 className="text-[26px] sm:text-[28px] font-extrabold leading-tight tracking-tight">{name}</h2>
              <p className="text-[15px] font-medium mt-0.5" style={{ color: 'var(--text-2)' }}>{t.says}</p>
            </div>
            {pair && (
              <div role="tablist" aria-label={tile!.label} className="inline-flex rounded-xl border p-1 gap-1" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
                {pair.map((id) => {
                  const p = TABS.find((x) => x.id === id)!
                  const sel = (lockedTab ?? tab) === id
                  const k = preview ? 0 : id === 'queue' ? queue.length : id === 'sent' ? history.length : 0
                  return (
                    <button key={id} role="tab" aria-selected={sel} onClick={() => go(id)}
                      className="rounded-lg px-3 py-1.5 text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors"
                      style={sel ? { background: color, color: '#fff' } : { color: 'var(--text-2)' }}>
                      {p.label}{k > 0 && <span className="text-[11px] tabular-nums opacity-80">{k}</span>}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )
      })()}

      {/* WHAT CHANGED HOLDS THE MARKET (the new menu): the week on TRYBE first,
          then every change, day by day. Today keeps the creator's own. */}
      {tab === 'changes' && !lockedTab && layout && <TrybeHome view="market" go={go} unread={unread} queue={queue.length} repliedWeek={repliedWeek} inboxRead={!!inbox} />}
      {tab === 'changes' && !lockedTab && (changesError && !changes
        ? <TrybeChanges scoutOpens={scoutOpens} onRead={(c) => { setChanges(c); setChangesError(null) }} onSeeNew={seeNew} actions={peekActions} />
        : changes ? <TrybeChanges scoutOpens={scoutOpens} initial={changes} onRead={setChanges} onSeeNew={seeNew} actions={peekActions} /> : <p className="text-[13px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={13} className="animate-spin" /> Reading what changed on TRYBE...</p>)}

      {/* DEADLINES FIRST ON TODAY (Seb, 2026-12-02): sample videos late or due
          within 3 days, the first thing on the page, one press from the list. */}
      {tab === 'home' && v2 && !preview && dueSoon > 0 && (
        <button type="button" onClick={() => go('deadlines')} className="w-full mb-4 rounded-2xl px-4 py-3.5 flex flex-wrap items-center gap-3 text-left border-2" style={{ borderColor: '#DC2626', background: 'rgba(220,38,38,0.07)' }}>
          <span className="w-10 h-10 shrink-0 rounded-xl inline-flex items-center justify-center" style={{ background: '#DC2626', color: '#fff' }}><CalendarClock size={20} /></span>
          <span className="flex-1 min-w-[12rem]">
            <span className="block text-[16px] font-extrabold" style={{ color: '#DC2626' }}>{dueSoon} sample video{dueSoon === 1 ? '' : 's'} late or due within 3 days</span>
            <span className="block text-[13px]" style={soft}>Your sample score drops for each one TRYBE does not get in time.</span>
          </span>
          <span className="shrink-0 inline-flex items-center gap-1 rounded-xl px-3.5 py-2 text-[14px] font-bold" style={{ background: '#DC2626', color: '#fff' }}>See deadlines <ArrowRight size={15} /></span>
        </button>
      )}

      {/* INVITES ON TODAY (Seb, 2026-12-03: "an alert system, just like we do
          with messages, just like we do with deadlines"): the brands that
          invited you, one press from the Invites page. */}
      {tab === 'home' && v2 && !preview && invitesNow > 0 && (
        <button type="button" onClick={() => go('invites')} className="w-full mb-4 rounded-2xl px-4 py-3.5 flex flex-wrap items-center gap-3 text-left border-2" style={{ borderColor: '#16A34A', background: 'rgba(22,163,74,0.07)' }}>
          <span className="w-10 h-10 shrink-0 rounded-xl inline-flex items-center justify-center" style={{ background: '#16A34A', color: '#fff' }}><Mail size={20} /></span>
          <span className="flex-1 min-w-[12rem]">
            <span className="block text-[16px] font-extrabold" style={{ color: '#15803D' }}>{invitesNow} brand{invitesNow === 1 ? '' : 's'} invited you on TRYBE</span>
            <span className="block text-[13px]" style={soft}>{boxInvites?.invites.length ? `${whoWrote(boxInvites.invites.map(f => f.name || 'A brand'))}. ` : ''}A brand that asks first is the warmest lead there is.</span>
          </span>
          <span className="shrink-0 inline-flex items-center gap-1 rounded-xl px-3.5 py-2 text-[14px] font-bold" style={{ background: '#16A34A', color: '#fff' }}>See invites <ArrowRight size={15} /></span>
        </button>
      )}

      {/* SAVE BRAND INFO TO MEMORY (Seb, 2026-12-02: "a button that sends to
          memory all the brand's information ... for later use"): every brand's
          brief and chat, read here through SCOUT, kept for the phone. */}
      {/* Brand info in memory is Pro and Plus (audit, 2026-12-21: Free met a refusal). */}
      {tab === 'home' && v2 && !preview && (!free || paid) && <TrybeBrandMemory canRead={canMyBrands} />}

      {tab === 'home' && v2 && <TrybeHome view={layout ? 'today' : 'all'} go={go} unread={unread} queue={queue.length} repliedWeek={repliedWeek} inboxRead={!!inbox}
        forYou={bestBets}
        forYouWhy={[...cats, ...kws].slice(0, 4).join(', ')} canMoney={canMyBrands}
        yours={(changes?.changes || []).filter(c => c.yours).slice().sort((a, b) => Date.parse(b.at) - Date.parse(a.at))}
        // Your stage: volume first, then double down on winners (Seb, 2026-10-14), on the home.
        // Then any brand challenge you are chasing (Seb, 2026-11-20).
        stage={!preview && <><TrybeStage canRead={canMyBrands} onGo={go} /><TrybeChallenges canRead={canMyBrands} /></>}
        // Today's Hunt (Huntr's, Seb 2026-11-30): the best brands that joined TRYBE today.
        hunt={<TrybeBestNew today scoutOpens={scoutOpens} onSeeAll={seeNew} actions={peekActions} />}
        // The row of tiles (Seb, 2026-12-04): invites from TRYBE's own inbox, and the videos due soon.
        inviteCount={boxInvites ? boxInvites.invites.length : null} owedSoon={dueSoon}
        // The new top (Seb, 2026-12-21: "yes build as shown"): the greeting's
        // name, Not for me and Write my request on each best bet, and whether
        // What changed was read (so no pay change is never a failed read).
        myName={inbox?.myName || ''}
        onPass={preview ? undefined : async (id) => { const b = live?.brands.find(x => x.brand_id === id); return b ? pass(b) : false }}
        onAsk={peekActions?.message}
        yoursRead={!!changes} yoursFailed={!changes ? (changesError || (preview ? 'a preview does not read it' : null)) : null} />}

      {/* INVITES, ITS OWN PAGE (Seb, 2026-12-03): every brand that invited you
          on TRYBE, what it pays and said, MVP's read, scripts, and Accept on
          TRYBE. Read from TRYBE's own Pending Requests box when the page opens. */}
      {tab === 'invites' && !preview && (canRequests
        ? (boxInvites || boxFailed || boxBusy)
          ? <TrybeInvites suggests={hasPlus} read={boxInvites ? { at: boxInvites.at, complete: true, pages: 1, invites: boxInvites.invites } : null} failed={boxFailed} reading={boxBusy ? 'one moment' : null} scout={scoutOpens}
              details={boxInvites?.details ?? null}
              onOpen={(id, nm) => setDossierOf({ id, name: nm })} onScripts={(id, nm) => { setScriptsFor({ id, name: nm }); go('create') }} onReadAgain={() => void loadBoxInvites(true)}
              onMessage={canInbox ? (id, nm) => { setOpenChat((o) => ({ n: (o?.n ?? 0) + 1, brand: { id, name: nm }, invite: true })); go('inbox') } : undefined}
              accept={canAccept ? acceptHere : undefined} acceptNeedsUpdate={!canAccept}
              decline={canDecline ? declineHere : undefined} declineNeedsUpdate={canAccept && !canDecline} />
          : <p className="text-[13px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={13} className="animate-spin" /> Checking TRYBE for brands that invited you...</p>
        : <div className={card} style={cardStyle}>
            <p className="text-[14px] font-semibold">{savedAlerts.invites > 0 ? `${savedAlerts.invites} brand${savedAlerts.invites === 1 ? '' : 's'} invited you on TRYBE, as MVP last checked.` : 'Brands that invite you on TRYBE show here.'}</p>
            <p className="text-[13px] mt-1" style={soft}>MVP reads your invites through SCOUT, from your TRYBE tab in this Chrome. Sign in to TRYBE on Today, then come back here to see each brand and accept it.</p>
          </div>)}
      {tab === 'create' && <TrybeCreate canRead={canMyBrands} isAdmin={isAdmin} canEdit={trybeEdit} onFind={() => go('find')} start={scriptsFor} onStarted={() => setScriptsFor(null)}
        free={free ? (paidInfo ? { left: paidInfo.scriptsLeft, monthly: paidInfo.scriptsMonthly, onUsed: () => void load(), plan: TRYBE_PLAN_NAME, trial: !!paidInfo.trial, resetsOn: paidInfo.resetsOn ?? null } : { left: freeInfo?.scriptsLeft ?? null, monthly: freeInfo?.scriptsMonthly ?? FREE_SCRIPTS_MONTHLY, onUsed: () => void load() }) : null}
        pro={!free && proInfo ? { left: proInfo.scriptsLeft, monthly: proInfo.scriptsMonthly, resetsOn: proInfo.resetsOn, onUsed: () => void load() } : null} />}

      {tab === 'studio' && (studio || paid) && !lockedTab && (editingOff
        ? <VideoEditingOff feature="The Video Builder" kept="Videos it already made are in Edited videos: watch, download and send them from there." />
        : <>{VIDEO_EDITING_OFF && <VideoEditingOff feature="The Video Builder" team />}<TrybeStudio canRead={canMyBrands} start={studioStart} /></>)}
      {tab === 'upload' && <TrybeUpload inbox={inbox} canChat={canInbox} onOpenChat={(id) => { setOpenChat(o => ({ id, n: (o?.n ?? 0) + 1 })); go('inbox') }}
        preset={uploadPreset} onPresetUsed={() => setUploadPreset(null)} />}

      {tab === 'filmed' && !lockedTab && (
        <TrybeTikTokMatch hasCore={!!core.trim()} onWrite={(ids) => draftPicked(ids)} scoutOpens={scoutOpens}
          onSend={peekActions ? (id) => peekActions.send(id) : undefined} sendBlocked={sendBlocked && !/Nothing drafted/.test(sendBlocked) ? sendBlocked : null}
          onScripts={(id, name, product) => { setScriptsFor({ id, name, product }); go('create') }} onOpenQueue={() => go('queue')} onOpenUpload={() => go('upload')} />
      )}

      {/* MATCH MY AMAZON (Seb, 2026-12-18): the TRYBE brands in your Amazon videos. */}
      {tab === 'amazonMatch' && amazonMatch && !lockedTab && (
        <TrybeAmazonMatch hasCore={!!core.trim()} core={core} onWrite={(ids, ask) => draftPicked(ids, ask)} scoutOpens={scoutOpens}
          onSend={peekActions ? (id) => peekActions.send(id) : undefined} sendBlocked={sendBlocked && !/Nothing drafted/.test(sendBlocked) ? sendBlocked : null}
          onScripts={(id, name, product) => { setScriptsFor({ id, name, product }); go('create') }} onOpenQueue={() => go('queue')} />
      )}

      {tab === 'top100' && topBoard && !lockedTab && (
        <TrybeTopBoard scoutOpens={scoutOpens} actions={peekActions} cats={cats} kws={kws} standing={myStanding}
          onScripts={(id, nm) => { setScriptsFor({ id, name: nm }); go('create') }} />
      )}

      {tab === 'stars' && !lockedTab && (
        <TrybeStarBrands canCount={canPlaybook} cards={isAdmin} scoutVersion={scoutVersion} hasCore={!!core.trim()} onWrite={(ids) => draftPicked(ids)} onOpenQueue={() => go('queue')} scoutOpens={scoutOpens} actions={peekActions}
          // WHERE YOU ALREADY STAND WITH EACH BRAND (Seb, 2026-12-05): from your own
          // TRYBE: brands you work with, invites, requests waiting, and chats.
          standing={myStanding} onInvites={() => go('invites')}
          onReadRequests={canRequests ? () => void loadRequests(true) : undefined} readingRequests={requestsPage} />
      )}


      {tab === 'working' && (
        // TRYBE MVP Free sees Top creators; TRYBE MVP Plus and Pro the whole tab (Seb, 2026-12-19).
        <TrybeWorking canRead={canMyBrands} isAdmin={isAdmin} scoutVersion={scoutVersion} part={free && !paid ? 'free' : 'all'}
          newToTop={changes ? Array.from(new Map(changes.changes.filter((c) => c.kind === 'top100').map((c) => [c.brand_id, { id: c.brand_id, name: c.name || 'A brand' }])).values()) : null} />
      )}
      {/* Top creators on its own, open on every plan with TRYBE (FREE_TABS). */}
      {tab === 'creators' && !lockedTab && (
        <TrybeWorking canRead={canMyBrands} isAdmin={isAdmin} scoutVersion={scoutVersion} part="creators" newToTop={null} />
      )}

      {/* A Pro tab opened on the Amazon plan, or on TRYBE MVP Free outside the
          frame: a page Plus opens offers Plus while it is on sale. */}
      {lockedTab && plusOpens && lockOfTab(lockedTab) && (
        <PlusLocked k={lockOfTab(lockedTab)!} intro={`${TABS.find((x) => x.id === lockedTab)?.says || ''} You are on TRYBE MVP Free, so this page is locked.`} onBack={() => go('find')} backLabel="Back to Find brands" />
      )}
      {lockedTab && !(plusOpens && lockOfTab(lockedTab)) && (
        <section className="rounded-2xl border p-5" style={{ borderColor: 'var(--border-2)', background: 'var(--surface)' }}>
          <p className="text-[15px] font-bold inline-flex items-center gap-2"><Lock size={15} style={{ color: PURPLE }} /> {TABS.find((x) => x.id === lockedTab)?.label} {plusOpens ? `comes with ${TRYBE_PLAN_NAME}` : 'is on the Pro plan'}</p>
          <p className="text-[13px] mt-1 max-w-[62ch]" style={{ color: 'var(--text-2)' }}>{TABS.find((x) => x.id === lockedTab)?.says} {paid ? `On ${TRYBE_PLAN_NAME} you have everything in TRYBE MVP Free, What\u2019s working, Star brands, What changed, ${PAID_BRAND_SCRIPTS} brand scripts a month, brief reads and suggested replies.` : free ? `On TRYBE MVP Free you have Find brands with Match my TikTok and Match my Amazon, the Top 100 and its top creators, your own requests (${FREE_DAILY_SENDS} a day), the Inbox, Upload videos, This week, Ad Watch, Sales tracking, your earnings and ${FREE_BRAND_SCRIPTS} brand scripts a month.` : 'On your plan, Find brands is open: see which TRYBE brands you already filmed on Amazon, and rank, filter and star them.'}</p>
          <div className="flex flex-wrap gap-2 mt-3">
            <a href={plusOpens ? '/trybe-free#plans' : free ? '/billing?plan=pro' : '/billing'} className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[13px] font-semibold" style={{ background: PURPLE, color: '#fff' }}>{plusOpens ? `See ${TRYBE_PLAN_NAME}` : 'See Pro'} <ArrowRight size={13} /></a>
            <button onClick={() => go('find')} className="rounded-lg px-4 py-2 text-[13px] font-semibold border" style={{ borderColor: 'var(--border-2)' }}>Back to Find brands</button>
          </div>
        </section>
      )}

      {tab === 'find' && !lockedTab && (<>
        {/* 2. Find brands. Seb, 2026-10-07: one click on a niche shows its
            brands, but make it very visible that searching a keyword is the
            better way, because a keyword matches what each brand sells. */}
        {layout ? (
          // ONE SEARCH ROW (trybe_layout): what you review, or a brand by name.
          // The niches are in the filter column beside the brands.
          <div data-tour="find-search" className={card} style={cardStyle}>
            <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_17rem]">
              <div className="min-w-0">
                <label htmlFor="trybe-kw" className="text-[13px] font-semibold">Search what you review</label>
                <div className="flex gap-2 mt-1.5">
                  <div className="relative flex-1 min-w-0">
                    <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2" style={{ color: PURPLE }} />
                    <input id="trybe-kw" ref={searchRef} value={kwInput} onChange={e => setKwInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addKeyword() } }}
                      placeholder="A product or topic: golf, dog toys, coffee" className="w-full h-11 rounded-xl border pl-10 pr-3 text-[15px]" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} />
                  </div>
                  <button onClick={addKeyword} disabled={!kwInput.trim()} className="h-11 rounded-xl px-5 text-[14px] font-semibold disabled:opacity-50" style={{ background: PURPLE, color: '#fff' }}>Search</button>
                </div>
              </div>
              <div className="min-w-0">
                <label htmlFor="trybe-name" className="text-[13px] font-semibold">Or a brand by name</label>
                <div className="relative mt-1.5">
                  <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={soft} />
                  <input id="trybe-name" value={nameQ} onChange={e => setNameQ(e.target.value)} placeholder="Every brand on TRYBE"
                    className="w-full h-11 rounded-xl border pl-9 pr-8 text-[14px]" style={{ borderColor: nameQ ? PURPLE : 'var(--border)', background: 'var(--surface)' }} />
                  {nameQ && <button onClick={() => setNameQ('')} aria-label="Clear the name" className="absolute right-2.5 top-1/2 -translate-y-1/2"><X size={14} /></button>}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 mt-3">
              {kws.map(k => (
                <span key={k} className="rounded-full pl-3 pr-2 py-1 text-[13px] font-medium inline-flex items-center gap-1.5" style={{ background: PURPLE, color: '#fff' }}>
                  {k} <button onClick={() => setKws(ks => ks.filter(o => o !== k))} aria-label={`Remove ${k}`} className="opacity-80 hover:opacity-100"><X size={12} /></button>
                </span>
              ))}
              {!kws.length && (<>
                <span className="text-[12px] mr-0.5" style={soft}>Try</span>
                {KEYWORD_EXAMPLES.map(k => (
                  <button key={k} onClick={() => setKws(ks => ks.some(o => o.toLowerCase() === k) ? ks : [...ks, k].slice(0, 12))}
                    className="rounded-full border px-2.5 py-1 text-[12px] hover:border-current" style={{ borderColor: 'var(--border)', color: PURPLE }}>{k}</button>
                ))}
              </>)}
              {kws.length > 0 && <span className="text-[12px] ml-1" style={soft}>A keyword finds brands by what they sell, on TRYBE and on their own website.</span>}
            </div>
            {!preview && !canHarvest && access === 'granted' && (
              <p className="text-[12px] mt-3" style={{ color: AMBER }}>Your SCOUT ({scoutVersion || 'unknown'}) reads TRYBE&rsquo;s screen a brand at a time. SCOUT {SCOUT_TRYBE_HARVEST_MIN_VERSION} collects every TRYBE brand at once so MVP can search them all by your niche. MVP checks every brand against your niche either way.</p>
            )}
          </div>
        ) : (
        <div data-tour="find-search" className={card} style={cardStyle}>
          <p className="text-[14px] font-semibold">{preview ? '' : '2. '}Find brands for your channel</p>

          <div className="mt-3 rounded-2xl border-2 p-4" style={{ borderColor: PURPLE, background: 'rgb(var(--brand-rgb) / 0.05)' }}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider rounded-full px-2 py-0.5" style={{ background: PURPLE, color: '#fff' }}>Best results</span>
              <p className="text-[15px] font-semibold">Search what you review</p>
            </div>
            <p className="text-[12px] mt-1 mb-3" style={soft}>A keyword finds brands by what they actually sell. &ldquo;golf&rdquo; brings up the golf brands a broad niche like Fitness would bury.</p>
            <div className="flex gap-2">
              <div className="relative flex-1 min-w-0">
                <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2" style={{ color: PURPLE }} />
                <input ref={searchRef} value={kwInput} onChange={e => setKwInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addKeyword() } }}
                  placeholder="A product or topic you make videos about" aria-label="Search brands by keyword"
                  className="w-full h-12 rounded-xl border pl-10 pr-3 text-[15px]" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} />
              </div>
              <button onClick={addKeyword} disabled={!kwInput.trim()} className="h-12 rounded-xl px-5 text-[14px] font-semibold disabled:opacity-50" style={{ background: PURPLE, color: '#fff' }}>Search</button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 mt-3">
              {kws.map(k => (
                <span key={k} className="rounded-full pl-3 pr-2 py-1 text-[13px] font-medium inline-flex items-center gap-1.5" style={{ background: PURPLE, color: '#fff' }}>
                  {k} <button onClick={() => setKws(ks => ks.filter(o => o !== k))} aria-label={`Remove ${k}`} className="opacity-80 hover:opacity-100"><X size={12} /></button>
                </span>
              ))}
              {!kws.length && (<>
                <span className="text-[12px] mr-0.5" style={soft}>Try</span>
                {KEYWORD_EXAMPLES.map(k => (
                  <button key={k} onClick={() => setKws(ks => ks.some(o => o.toLowerCase() === k) ? ks : [...ks, k].slice(0, 12))}
                    className="rounded-full border px-2.5 py-1 text-[12px] hover:border-current" style={{ borderColor: 'var(--border)', color: PURPLE }}>{k}</button>
                ))}
              </>)}
            </div>
          </div>

          <div className="mt-5">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <p className="text-[13px] font-semibold">Or browse a niche</p>
              <p className="text-[12px]" style={soft}>One click shows the brands in it.</p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 mt-2">
              {catOptions.filter((c, i) => showAllNiches || i < NICHES_SHOWN || cats.some(o => o.toLowerCase() === c.toLowerCase())).map(c => {
                const on = cats.some(o => o.toLowerCase() === c.toLowerCase())
                const Icon = nicheIcon(c)
                return (
                  <button key={c} onClick={() => setCats(cs => on ? cs.filter(o => o.toLowerCase() !== c.toLowerCase()) : cs.length < 12 ? [...cs, c] : cs)}
                    aria-pressed={on}
                    className="flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-[13px] font-medium transition-colors"
                    style={on ? { background: PURPLE, borderColor: PURPLE, color: '#fff' } : { borderColor: 'var(--border)', background: 'var(--surface)' }}>
                    <Icon size={16} className="shrink-0" style={on ? undefined : { color: PURPLE }} />
                    <span className="min-w-0 leading-tight">{c}</span>
                    {on && <Check size={13} className="ml-auto shrink-0" />}
                  </button>
                )
              })}
            </div>
            {catOptions.length > NICHES_SHOWN && (
              <button onClick={() => setShowAllNiches(v => !v)} className="mt-2 text-[12px] font-semibold" style={{ color: PURPLE }}>
                {showAllNiches ? 'Show fewer niches' : `Show all ${catOptions.length} niches`}
              </button>
            )}
          </div>

          {!preview && !canHarvest && access === 'granted' && (
            <p className="text-[12px] mt-3" style={{ color: AMBER }}>Your SCOUT ({scoutVersion || 'unknown'}) reads TRYBE&rsquo;s screen a brand at a time. SCOUT {SCOUT_TRYBE_HARVEST_MIN_VERSION} collects every TRYBE brand at once so MVP can search them all by your niche. MVP checks every brand against your niche either way.</p>
          )}
        </div>
        )}

        {/* THE DAILY 20 (Seb, 2026-11-18): right under the search, the search
            they come from, said in words, on or off, and run now. */}
        {/* Pro on Plus too, so in the TRYBE-only app a Free member is not asked
            for it: one step up at a time (lib/trybe-upsell). */}
        {free && !(frame && !paid) && (
          <section className="rounded-2xl border p-4 flex flex-wrap items-center gap-3" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} aria-label="Daily brands, on Pro">
            <Lock size={16} style={{ color: PURPLE }} />
            <p className="text-[13px] flex-1 min-w-[14rem]"><b>20 new brands a day, found and written for you, is on Pro.</b> <span style={{ color: 'var(--text-2)' }}>On {paid ? TRYBE_PLAN_NAME : 'TRYBE MVP Free'} you search, tick the brands you like and send them your own message.</span></p>
            <a href="/billing?plan=pro" className="text-[13px] font-semibold underline" style={{ color: PURPLE }}>See Pro</a>
          </section>
        )}
        {!preview && !free && (
          <TrybeDailyBrands search={dailySearch} on={dailyFind} current={currentSearch} lastRunAt={dailySearch ? lastFindAt : null} note={dailyNote}
            running={dailyRunning} saving={dailySaving} needsSql={!dailyCol}
            blocked={access !== 'granted' ? 'Allow SCOUT on TRYBE first (top of this page). Until then your daily brands wait.' : !saved?.core.trim() ? 'Write your core message first: every brand reads it.' : null}
            onUse={() => void saveDaily({ search: currentSearch, on: true })} onToggle={(on) => void saveDaily({ on })} onRun={() => void runDaily(false)} />
        )}

        {/* THE SEARCH FIRST (Seb, 2026-11-18: "the searching for brands is too
            low"): the outreach setup, folded to one line once the message is
            saved, sits under the search and the daily brands. */}
        {/* THE SETUP, FOLDED (the new TRYBE): once the core message is saved,
            the intro video and the message fold into one card, so Find brands
            starts with finding brands.
            YOUR MESSAGE AND INTRO VIDEO (Seb, 2026-12-16: "this outreach set up
            needs a new name and a better visibility.. users won't know where to
            edit their outgoing message and introductory video"): the card is
            named for what is in it, shows the message and where the intro video
            stands, and has an Edit button for each, which opens it at that part. */}
        {(() => {
          const setup = (<>
        {/* The intro video for requests (lib/trybe-intro): every Pro member (Seb, 2026-10-24).
            The core message is the request itself, so the card says where it stands and opens it. */}
        {!preview && <div id="trybe-intro-video"><TrybeIntroVideo core={core} onState={setIntroState} onWriteCore={() => { setEditingCore(true); window.setTimeout(() => document.getElementById('trybe-core-message')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50) }} /></div>}
        {/* Your stage moved to the TRYBE home (Seb, 2026-11-20), where what to
            double down on is the first thing seen, not part of the setup. */}
        {/* 1. Core message: a short preview once written, the box while editing. */}
        {!preview && <div id="trybe-core-message" className={card} style={cardStyle}>
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[14px] font-semibold">1. Your core message</p>
            {!editingCore && core.trim() && (
              <button onClick={() => setEditingCore(true)} className="ml-auto inline-flex items-center gap-1 text-[12px] font-semibold" style={{ color: PURPLE }}><Pencil size={12} /> Edit</button>
            )}
          </div>
          {!editingCore && core.trim() ? (
            <p className="text-[13px] mt-2 whitespace-pre-wrap line-clamp-3" style={soft}>{core}</p>
          ) : (<>
            <p className="text-[12px] mt-1 mb-2" style={soft}>What every brand reads, in your words. MVP sends it nearly word for word: it adds a short hello to each brand by name on top, puts the brand&rsquo;s name where yours mentions a brand, and ends with your sign-off. Say who you are, what you make, and where to see your work (your links).</p>
            {/* TRYBE MVP FREE: the message goes as written (lib/trybe-free templateRequest). */}
            {free && <p className="text-[12px] mb-2 rounded-lg px-3 py-2" style={{ background: 'rgb(var(--brand-rgb) / 0.06)', color: 'var(--text-2)' }}>On {paid ? TRYBE_PLAN_NAME : 'TRYBE MVP Free'} each brand gets this message as you wrote it: write <b>{'{brand}'}</b> where its name goes, or start with <b>Hi</b> and MVP puts the name after it.</p>}
            <textarea value={core} onChange={e => setCore(e.target.value)} rows={8} placeholder={STARTER}
              className="w-full rounded-lg border p-3 text-[13px] whitespace-pre-wrap" style={{ borderColor: 'var(--border)', background: 'var(--bg, transparent)' }} />
            <div className="flex flex-wrap items-center gap-2 mt-2">
              {!core.trim() && <button onClick={() => setCore(STARTER)} className={btn} style={{ border: '1px solid var(--border)' }}>Use the starter</button>}
              <button onClick={() => void saveSettings(false, { core: true }).then(ok => { if (ok && core.trim()) { setEditingCore(false); setSaved(sv => (sv ? { ...sv, core } : sv)) } })} disabled={savingSettings || !core.trim()} className={btn} style={{ background: PURPLE, color: '#fff' }}>
                {savingSettings ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Save message
              </button>
              {saved?.core.trim() && <button onClick={() => { setCore(saved.core); setEditingCore(false) }} className="text-[12px] font-semibold" style={soft}>Cancel</button>}
            </div>
          </>)}
        </div>}
          </>)
          if (!(v2 && !preview && core.trim() && !editingCore)) return setup
          const openAt = (id: string, edit = false) => {
            setSetupOpen(true)
            if (edit) setEditingCore(true)
            window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60)
          }
          const intro = introState === null ? 'MVP is checking your intro video.'
            : introState === 'failed' ? 'MVP could not check your intro video just now.'
            : introState.off ? 'Off: requests go with your message only.'
            : introState.has ? 'Added: it goes with every request.'
            : 'Not added yet. With one, each brand sees who is asking.'
          return (
            <section data-tour="find-setup" className={card} style={{ ...cardStyle, border: `1.5px solid ${PURPLE}` }}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h3 className="text-[16px] font-bold">Your message and intro video</h3>
                <button onClick={() => setSetupOpen(o => !o)} aria-expanded={setupOpen} className="ml-auto text-[12.5px] font-semibold" style={{ color: PURPLE }}>{setupOpen ? 'Close' : 'Show both'}</button>
              </div>
              <p className="text-[12.5px] mt-0.5" style={soft}>Every request MVP sends a brand is this message, with your intro video when you add one. Change either one here any time.</p>
              {!setupOpen && (
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border p-3 flex flex-col" style={{ borderColor: 'var(--border)' }}>
                    <p className="text-[11.5px] font-bold uppercase tracking-wider" style={soft}>Your message to brands</p>
                    <p className="text-[13px] mt-1 whitespace-pre-wrap line-clamp-2 flex-1">{core}</p>
                    <button onClick={() => openAt('trybe-core-message', true)} className={`${btn} mt-2 self-start`} style={{ background: PURPLE, color: '#fff' }}><Pencil size={13} /> Edit message</button>
                  </div>
                  <div className="rounded-xl border p-3 flex flex-col" style={{ borderColor: 'var(--border)' }}>
                    <p className="text-[11.5px] font-bold uppercase tracking-wider" style={soft}>Your intro video</p>
                    <p className="text-[13px] mt-1 flex-1" style={introState === 'failed' ? { color: AMBER } : undefined}>{intro}</p>
                    <button onClick={() => openAt('trybe-intro-video')} className={`${btn} mt-2 self-start`} style={{ border: `1px solid ${PURPLE}`, color: PURPLE }}><Video size={13} /> {introState !== null && introState !== 'failed' && introState.has ? 'Change intro video' : 'Add intro video'}</button>
                  </div>
                </div>
              )}
              {/* Always mounted, so the intro video says where it stands while folded. */}
              <div className={setupOpen ? 'mt-4 space-y-4' : 'hidden'}>{setup}</div>
            </section>
          )
        })()}

        {/* 3. The live list, from MVP's copy of TRYBE */}
        {hasDirectory && !directory && directoryWhy && (
          <p className="text-[12px] mb-3 rounded-xl border px-3 py-2" style={{ borderColor: AMBER, color: AMBER }}>
            MVP could not count TRYBE&rsquo;s brands just now{isAdmin ? ` (${directoryWhy})` : ''}, so the totals are missing. Searching and the niches still work.{' '}
            <button onClick={() => window.location.reload()} className="underline font-semibold">Reload to count again</button>
          </p>
        )}
        {hasDirectory ? (
          <div className={layout && !filtersHidden ? 'lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)] lg:gap-4 lg:items-start' : undefined}>
          {/* THE FILTER COLUMN (trybe_layout): every filter in view beside the
              brands; on a phone it opens from the Filters button. */}
          {layout && (
            <aside id="trybe-filters" className={`${filtersOpen ? 'block mb-3' : 'hidden'} ${filtersHidden ? 'lg:hidden' : 'lg:block'} lg:mb-0 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto rounded-2xl border p-4`} style={cardStyle}>
              <FinderSidebar filters={filters} onFilters={setFilters} pay={payType} onPay={v => setPayType(v as LivePay)}
                pays={PAYS.map(p => ({ ...p, label: p.id === 'any' ? 'Any way' : p.label, says: PAY_SAYS[p.id] }))}
                sort={sortBy} onPreset={p => { if (p) { setFilters(p.filters); setSortBy(p.sort) } else setFilters(NO_FILTERS) }}
                noCreators={live?.creatorsKnown === false} niches={cats} nicheOptions={catOptions} onNiches={setCats}
                hideCats={priorities.hideCats} onHideCats={(c) => changePriorities({ ...priorities, hideCats: c })} />
            </aside>
          )}
          <div className={`${card} min-w-0`} style={cardStyle}>
            {/* Your ads, this week vs last (Oink's strip), over the brands. */}
            {!preview && <TrybeAdsStrip canRead={canMyBrands} />}
            {layout && finderToolbar(true)}
            {!top100 && <FinderStanding statuses={filters.statuses ?? []} onStatuses={(st) => setFilters({ ...filters, statuses: st })} tally={live?.tally} />}
            <div className="flex flex-wrap items-center gap-2 mb-1">
              {!layout && <p className="text-[14px] font-semibold">{preview ? '' : '3. '}Brands that match ({live ? live.matched.toLocaleString() : '...'}{live?.capped ? '+' : ''})</p>}
              {!layout && liveLoading && <Loader2 size={13} className="animate-spin" style={{ color: PURPLE }} />}
              {preview && (
                <a href="/billing" className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold" style={{ border: `1px solid ${PURPLE}`, color: PURPLE }} title="Pro writes each brand a first message in your words and SCOUT sends it">
                  <Lock size={12} /> Message brands on Pro
                </a>
              )}
              {!preview && <div data-tour="find-actions" className={layout ? 'w-full flex flex-wrap gap-2' : 'ml-auto flex flex-wrap gap-2'}>
                {/* Pro only: it reads a top creator's profile with AI
                    (top100_profile), which TRYBE MVP Free and Plus refuse, so
                    the button failed on every press there (overnight audit,
                    2026-12-20). Nothing Pro-only is offered in their app. */}
                {!free && <button onClick={() => void runTop100()} disabled={busy || !!top100Busy} className={btn} style={{ background: GREEN, color: '#fff' }}
                  title="MVP reads your blog posts, social pushes, TRYBE submissions and the brands you work with, then finds 100 TRYBE brands new to you that spend on ads and send samples.">
                  {top100Busy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />} My top 100
                </button>}
                <button onClick={() => void refreshFromTrybe()} disabled={busy || access !== 'granted' || !canHarvest} className={btn} style={{ border: '1px solid var(--border)' }}
                  title={access !== 'granted' ? 'Allow SCOUT on TRYBE first (top of this page).' : !canHarvest ? 'Your SCOUT is too old to collect TRYBE\u2019s list. Chrome updates it within a day.' : busy ? `Busy: ${finding?.stage || 'sending'}. This unlocks when it finishes.` : "SCOUT collects TRYBE's list again now. It does this by itself once a day."}>
                  {finding ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />} Refresh from TRYBE
                </button>
                <button onClick={() => setLivePick(new Set((live?.brands || []).filter(b => !TAKEN.includes(b.status as Brand['status'])).slice(0, DAILY_FIND).map(b => b.brand_id)))}
                  disabled={!live?.brands.length} className={btn} style={{ border: '1px solid var(--border)' }}>
                  <Check size={13} /> Tick the top {DAILY_FIND}
                </button>
                {/* THE STRONG FITS ONLY (Seb, 2026-10-07: "a button that selects
                    ... only the top ratings over 80"). Brands the AI check
                    scored 80 or more, still free to message. */}
                {(() => {
                  const strong = (live?.brands || []).filter(b => !TAKEN.includes(b.status as Brand['status']) && b.status !== 'not_fit' && (b.fit_score ?? 0) >= FIT_STRONG)
                  return (
                    <button onClick={() => setLivePick(new Set(strong.map(b => b.brand_id)))} disabled={!strong.length} className={btn} style={{ border: `1px solid ${strong.length ? GREEN : 'var(--border)'}`, color: strong.length ? GREEN : undefined }}
                      title={strong.length ? `Tick the ${strong.length} brands MVP's AI check scored ${FIT_STRONG} or more for your niche` : `No brand in this list has a fit score of ${FIT_STRONG} or more yet. Fit scores come from the daily find, which runs once a day when this page opens with a saved niche.`}>
                      <Star size={13} /> Tick Fit {FIT_STRONG}+ ({strong.length})
                    </button>
                  )
                })()}
                <button onClick={() => void draftPicked()} disabled={busy || autoBusy || !livePick.size} className={btn} style={{ background: PURPLE, color: '#fff' }}
                  title={running ? 'Send all is running. This unlocks when it finishes.' : finding ? `Busy: ${finding.stage}. This unlocks when it finishes.` : !livePick.size ? 'Tick the brands to write to first.' : undefined}>
                  <Sparkles size={13} /> Write {livePick.size} message{livePick.size === 1 ? '' : 's'}
                </button>
              </div>}
            </div>
            <p className="text-[12px] mb-1" style={soft}>{SORTS.find(s => s.id === sortBy)?.says} {preview ? 'Star the ones you like and pass on the rest.' : autoWrite ? 'Tick a brand and MVP writes its message from your core message a moment later, into Ready to send. Nothing is sent until you send it. Ticks are kept when you change the filters.' : 'Tick the brands you want, then press Write messages. Ticks are kept when you change the filters.'}</p>
            {!preview && (
              <div className="text-[12px] mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" className="accent-[#7C3AED]" checked={autoWrite} onChange={e => { const on = e.target.checked; setAutoWrite(on); if (!on) autoQueue.current.clear(); try { localStorage.setItem('mvp.trybe.autoWrite', on ? 'on' : 'off') } catch { /* this visit only */ } }} />
                  Write each message as I tick its box
                </label>
                {autoBusy && <span className="inline-flex items-center gap-1" style={soft}><Loader2 size={11} className="animate-spin" /> Writing</span>}
                {autoNote && <span style={{ color: autoNote.tone === 'ok' ? GREEN : autoNote.tone === 'warn' ? AMBER : RED }}>{autoNote.text}{autoNote.tone === 'ok' && /Ready to send/.test(autoNote.text) && <> <button onClick={() => go('queue')} className="font-semibold underline" style={{ color: PURPLE }}>Open Ready to send</button></>}</span>}
              </div>
            )}
            {top100Busy && (
              <p className="text-[12.5px] mb-3 flex flex-wrap items-center gap-1.5" style={{ color: GREEN }}>
                <Loader2 size={12} className="animate-spin" /> My top 100: {top100Busy}&hellip;
                {/Meta/.test(top100Busy) && <button onClick={() => { top100Stop.current = true }} className="underline font-semibold ml-1" style={{ color: GREEN }}>Stop and show what I have</button>}
              </p>
            )}
            {top100 && (() => {
              // WHAT MVP READ, WHAT IT LOOKED FOR, WHAT IT LEFT OUT: said, so a
              // short list is never a quiet one.
              const c = top100.counts
              const t = live?.top100
              // THE RANKING DID NOT COME BACK: said, never the last search's
              // list under a "Your top" heading (Seb's run, 2026-11-06).
              if (!t) {
                if (top100Busy) return null
                return (
                  <div className="mb-3 rounded-xl p-3.5" style={{ border: `1.5px solid ${AMBER}`, background: 'rgba(180,83,9,0.06)' }}>
                    <p className="text-[13px] font-semibold" style={{ color: AMBER }}>Your top 100 did not come back{top100Error ? `: ${top100Error}` : ''}.</p>
                    <p className="text-[12px] mt-1" style={soft}>The list below is your usual search, not your top 100. Press My top 100 again.</p>
                    <button onClick={() => { setTop100(null); setTop100Error(null) }} className={`${btn} mt-2`} style={{ border: '1px solid var(--border)' }}>Back to my search</button>
                  </div>
                )
              }
              const n = live?.brands.length ?? 0
              const free = (live?.brands || []).filter(b => !TAKEN.includes(b.status as Brand['status']))
              const read = [
                c.posts ? `${c.postsCapped ? 'your latest ' : ''}${c.posts} blog post${c.posts === 1 ? '' : 's'}${c.pushed ? ` (${c.pushed} pushed to social)` : ''}` : null,
                c.worksWith ? `${c.worksWith} TRYBE brand${c.worksWith === 1 ? '' : 's'} you work with${c.submitted ? ` (${c.submitted} with videos submitted)` : ''}` : null,
                c.messaged ? `${c.messagedTotal && c.messagedTotal > c.messaged ? `the latest ${c.messaged} of the ${c.messagedTotal.toLocaleString()}` : c.messaged} brand${c.messaged === 1 ? '' : 's'} you messaged` : null,
                c.samples ? `${c.samples} sample${c.samples === 1 ? '' : 's'} you asked for` : null,
              ].filter(Boolean).join(', ')
              const out = t ? [
                t.leftOut.known ? `${t.leftOut.known} you already know` : null,
                t.leftOut.noMetaAds ? `${t.leftOut.noMetaAds} running no Meta ads` : null,
                t.leftOut.metaUnclear ? `${t.leftOut.metaUnclear} with a name too common to count on Meta` : null,
                t.leftOut.notCounted ? `${t.leftOut.notCounted} not checked on Meta yet` : null,
                t.leftOut.samplesOff ? `${t.leftOut.samplesOff} that do not take sample requests` : null,
                t.leftOut.samplesMissing ? `${t.leftOut.samplesMissing} where MVP creators asked for samples that never came` : null,
                t.leftOut.samplesNone ? `${t.leftOut.samplesNone} that list no products on TRYBE to ask a sample of` : null,
                t.leftOut.samplesUnknown ? `${t.leftOut.samplesUnknown} where TRYBE does not say whether they send samples, not even on their products` : null,
                t.leftOut.samplesNotRead ? `${t.leftOut.samplesNotRead} not checked for samples yet` : null,
              ].filter(Boolean).join(', ') : ''
              // HOW THE BRANDS THAT FIT WERE FOUND (Seb's run, 2026-11-06:
              // "164 that fit you" with no way to tell why so few).
              const f = t.funnel
              const funnel = f ? `MVP's search of TRYBE found ${f.found.toLocaleString()} brand${f.found === 1 ? '' : 's'} with these words, ${f.listed.toLocaleString()} of them still on TRYBE, and ${f.fit.toLocaleString()} that fit you.` : ''
              return (
                <div className="mb-3 rounded-xl p-3.5" style={{ border: `1.5px solid ${GREEN}`, background: 'rgba(22,163,74,0.06)' }}>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[14px] font-bold" style={{ color: GREEN }}>Your top {n || 100}</p>
                    <span className="ml-auto flex flex-wrap gap-2">
                      <button onClick={() => setLivePick(new Set(free.map(b => b.brand_id)))} disabled={!free.length || busy} className={btn} style={{ background: GREEN, color: '#fff' }}>
                        <Check size={13} /> Tick all {free.length}
                      </button>
                      <button onClick={() => { setTop100(null); setLivePick(new Set()) }} className={btn} style={{ border: '1px solid var(--border)' }}>Back to my search</button>
                    </span>
                  </div>
                  {top100.profile.summary && <p className="text-[13px] mt-1.5">{top100.profile.summary}</p>}
                  <p className="text-[12px] mt-1" style={soft}>MVP read {read || 'what you have'}, and looked for brands selling {[...top100.profile.categories, ...top100.profile.keywords].slice(0, 12).join(', ')}.</p>
                  <p className="text-[12px] mt-1" style={soft}>
                    Every brand here is new to you, is running Meta ads, and sends samples or is an app, each said on the brand.{t ? ` ${t.provenSamples} of them have sent samples to MVP creators already; the rest take sample requests on TRYBE${t.apps ? ' or are apps' : ''}.` : ''}
                  </p>
                  {!!t?.apps && (
                    <p className="text-[12px] mt-1.5 inline-flex items-center gap-1.5 rounded-lg px-2 py-1" style={{ background: APP.soft, border: `1px solid ${APP.line}`, color: 'var(--text)' }}>
                      <AppChip short /> {t.apps} of these {t.apps === 1 ? 'is an app or online service' : 'are apps or online services'}, each marked App: nothing to ship, so no sample to wait for. Ask for access when you message.
                    </p>
                  )}
                  {out && <p className="text-[12px] mt-1" style={soft}>Left out of {t?.considered.toLocaleString()} that fit you: {out}.</p>}
                  {funnel && <p className="text-[12px] mt-1" style={soft}>{funnel}</p>}
                  {t && n < 100 && <p className="text-[12px] mt-1" style={{ color: AMBER }}>Only {n} passed every check, so your list is {n}, not 100. MVP never pads it with brands it cannot vouch for.</p>}
                  {top100.note && <p className="text-[12px] mt-1" style={{ color: AMBER }}>{top100.note}</p>}
                </div>
              )
            })()}
            {/* NO CREATOR COUNTS FROM TRYBE (Seb's check, 2026-10-21): said where it matters, never a sort that quietly does nothing. */}
            {live?.creatorsKnown === false && (sortBy === 'creators' || !!filters.maxCreators) && (
              <p className="text-[12px] mb-3 rounded-lg px-2.5 py-1.5" style={{ background: 'rgba(180,83,9,0.10)', color: AMBER }}>
                TRYBE&rsquo;s brand list does not say how many creators each brand has, so {sortBy === 'creators' ? 'Fewest creators cannot order the list' : 'the creator limit cannot narrow the list'} yet. Every brand is listed as not known.
              </p>
            )}
            {/* ONE TOOLBAR (Seb, 2026-10-16: "very overwhelming"): Quick lists,
                then search, Sort, Pay, Sells and Filters; every choice that is
                on shows as a chip with an x (components/labs/TrybeFinderControls). */}
            {!layout && <FinderPresets filters={filters} sort={sortBy} noCreators={live?.creatorsKnown === false} onPick={p => { if (p) { setFilters(p.filters); setSortBy(p.sort) } else setFilters(NO_FILTERS) }} />}
            {/* Your priorities rank Best bets: in view when that is the sort. */}
            {!layout && finderToolbar(false)}
            {sortBy === 'picks' && finderPriorityBox}
            {!preview && <TrybeSampleGuard onFilm={() => go('week')} />}
            {live?.mix?.says && <p className="text-[12px] mb-2 rounded-lg px-2.5 py-1.5" style={{ background: 'rgb(var(--brand-rgb) / 0.06)' }}><b>Your mix:</b> {live.mix.says}</p>}
            {filters.onAmazon && live && (live.amazonVideos ?? 0) === 0 && (
              <p className="text-[12px] mb-3" style={{ color: AMBER }}>MVP has none of your Amazon videos yet, so On Amazon only finds brands in your storefront and on Creator Connections.{isAdmin && <> <a href="/earnings" className="font-semibold underline">Sync your Amazon videos on Earnings</a> to see which TRYBE brands you already filmed.</>}</p>
            )}
            {(live?.amazonNotes || []).map((n) => <p key={n} className="text-[12px] mb-2" style={{ color: AMBER }}>{n}</p>)}
            {/* WHAT BEST BETS READS, and how much of it is read: a signal not
                read yet is said as not read, never scored as zero. */}
            {sortBy === 'picks' && (() => {
              const shown = live?.brands || []
              const metaRead = shown.filter(b => b.meta_ads_checked_at).length
              const topAt = directory?.top100?.at
              const todoMeta = shown.filter(b => !b.meta_ads_checked_at || Date.now() - Date.parse(b.meta_ads_checked_at) > META_ADS_FRESH_MS).slice(0, 25).length
              if (!picksHelp) {
                return (
                  <p className="text-[12px] mb-3" style={soft}>
                    Best bets ranks brands the way top TRYBE creators pick them: less competition (not on TikTok Shop), real ad spend. Each brand says why it ranks where it does.{' '}
                    <button onClick={() => setPicksHelp(true)} className="font-semibold underline" style={{ color: PURPLE }}>What it reads</button>
                    {canCountMeta && todoMeta > 0 && (
                      <>{' '}<button onClick={() => void checkMetaAds()} disabled={metaRun != null} className="inline-flex items-center gap-1 font-semibold underline disabled:opacity-50" style={{ color: PURPLE }}>
                        {metaRun != null ? <><Loader2 size={11} className="animate-spin" /> Reading Meta&rsquo;s Ad Library: {metaRun.done} of {metaRun.total} done</> : `Check ${todoMeta} brands for Meta ads`}
                      </button></>
                    )}
                    {signalNote && <span className="block mt-1" style={{ color: signalNote.tone === 'ok' ? GREEN : signalNote.tone === 'warn' ? AMBER : RED }}>{signalNote.text}</span>}
                  </p>
                )
              }
              return (
                <div className="rounded-xl border px-3 py-2.5 mb-3 text-[12px] space-y-1" style={{ borderColor: 'var(--border)' }}>
                  <p className="font-semibold flex items-center gap-2">What Best bets reads <button onClick={() => setPicksHelp(false)} className="ml-auto text-[11px] font-semibold underline" style={{ color: PURPLE }}>Hide</button></p>
                  <p><b>Creators per brand</b>, from TRYBE: fewer means more of the budget for you.{live?.creatorsKnown === false && <span style={{ color: AMBER }}> TRYBE&rsquo;s brand list gives no creator counts, so this part is not read for any brand yet.</span>}</p>
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span><b>TRYBE&rsquo;s Top 100</b>: {topAt ? `read ${new Date(topAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}${directory?.top100?.matched != null ? `, ${directory.top100.matched} brands in it` : ''}` : 'not read yet'}. A brand in it is spending on ads.</span>
                    {canPlaybook && isAdmin && <button onClick={() => void readTop100(false)} disabled={topRun} className="font-semibold underline disabled:opacity-50" style={{ color: PURPLE }}>{topRun ? 'Reading...' : 'Read it now'}</button>}
                    {topAt && Date.now() - Date.parse(topAt) > 30 * 3600_000 && <span style={{ color: AMBER }}>This copy is more than a day old.</span>}
                  </p>
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span><b>Meta ads running</b>: proof a brand spends on ads. {shown.length ? `Checked for ${metaRead} of the ${shown.length} brands below.` : 'Checked once brands are listed below.'}</span>
                    {canCountMeta && todoMeta > 0 && (
                      <button onClick={() => void checkMetaAds()} disabled={metaRun != null} className="inline-flex items-center gap-1 font-semibold underline disabled:opacity-50" style={{ color: PURPLE }}>
                        {metaRun != null ? <><Loader2 size={11} className="animate-spin" /> Reading Meta&rsquo;s Ad Library: {metaRun.done} of {metaRun.total} done</> : `Check ${todoMeta} in Meta's Ad Library`}
                      </button>
                    )}
                  </p>
                  <p><b>TikTok Shop</b>, from each brand&rsquo;s website, read in the background: brands not on it have less competition.</p>
                  {/* On your plan's preview the Top 100 and Meta ads are read for Pro only: said as that, not as an old SCOUT. */}
                  {preview && <p style={{ color: AMBER }}>On your plan, the Top 100 and Meta ads are read with Pro.</p>}
                  {!preview && access !== 'granted' && <p style={{ color: AMBER }}>Allow SCOUT on TRYBE (top of this page) so it can read the Top 100 and Meta ads.</p>}
                  {!preview && !canPlaybook && access === 'granted' && <p style={{ color: AMBER }}>SCOUT {SCOUT_TRYBE_PLAYBOOK_MIN_VERSION} reads TRYBE&rsquo;s Top 100 and Meta&rsquo;s Ad Library. Yours is {scoutVersion || 'unknown'}; Chrome updates it by itself once the new version is published.</p>}
                  {signalNote && <p style={{ color: signalNote.tone === 'ok' ? GREEN : signalNote.tone === 'warn' ? AMBER : RED }}>{signalNote.text}</p>}
                </div>
              )
            })()}
            {/* Best fit with no scores would look like best match: say so. */}
            {/* MOST ADS PER CREATOR: how many of the list have a Meta count, and the next to count. */}
            {sortBy === 'adsPerCreator' && live?.readCounts && (
              <p className="text-[12px] mb-3" style={{ color: live.readCounts.meta < live.readCounts.total ? AMBER : GREEN }}>
                Meta ads counted for {live.readCounts.meta.toLocaleString()} of the {live.readCounts.total.toLocaleString()} brands matched{live.readCounts.meta < live.readCounts.total ? '; the rest are listed after, best rated first.' : '.'}
                {live.readCounts.rankedBy === 'perReview' && ' TRYBE\u2019s list gives no creator counts, so this ranks by Meta ads per creator review, the closest it gives.'}
                {canCountMeta && (live.metaTodo?.length ?? 0) > 0 && (
                  <>{' '}<button onClick={() => void checkMetaAds()} disabled={metaRun != null} className="inline-flex items-center gap-1 font-semibold underline disabled:opacity-50" style={{ color: PURPLE }}>
                    {metaRun != null ? <><Loader2 size={11} className="animate-spin" /> Reading Meta&rsquo;s Ad Library: {metaRun.done} of {metaRun.total} done</> : `Count Meta ads for the next ${Math.min(25, live.metaTodo?.length ?? 0)}`}
                  </button></>
                )}
                {signalNote && <span className="block mt-1" style={{ color: signalNote.tone === 'ok' ? GREEN : signalNote.tone === 'warn' ? AMBER : RED }}>{signalNote.text}</span>}
              </p>
            )}
            {sortBy === 'fit' && live && live.brands.length > 0 && !live.brands.some(b => b.fit_score != null) && (
              <p className="text-[12px] mb-3 rounded-lg px-2.5 py-1.5" style={{ background: 'rgba(180,83,9,0.10)', color: AMBER }}>None of these brands has a fit score yet, so they are in best match order. Fit scores come from the daily find, which runs once a day when this page opens with a saved niche.</p>
            )}
            {/* WHY THE BUTTON IS OFF, said where the button is (Seb, 2026-10-07:
                "what is the reason the write message is not clickable?"). The
                daily run or a collection works on the list meanwhile, and its
                progress used to show only in the status card at the top. */}
            {busy && (
              <p className="text-[12px] mb-3 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5" style={{ background: 'rgb(var(--brand-rgb) / 0.08)', color: PURPLE }}>
                <Loader2 size={12} className="animate-spin" />
                {running
                  ? 'Send all is running. Write messages unlocks when it finishes.'
                  : <>Busy: {finding?.stage}{finding?.total ? ` (${finding.done ?? 0} of ${finding.total})` : '...'}. Write messages unlocks when this finishes.</>}
              </p>
            )}
            {isAdmin && (
              <details className="rounded-lg border border-dashed px-3 py-2 mb-3 text-[12px] space-y-1" style={{ borderColor: 'var(--border)', color: 'var(--text-soft)' }}>
                <summary className="cursor-pointer font-semibold">Admin only</summary>
                <p>Updates as you change niches and keywords, from MVP&rsquo;s copy of every TRYBE brand: nothing is fetched from TRYBE or the websites.</p>
                {directory && (
                  <p>{directory.listed != null ? <>On TRYBE now: <b>{directory.listed.toLocaleString()}</b> brands{directory.brands > directory.listed ? <> (MVP also keeps {(directory.brands - directory.listed).toLocaleString()} that TRYBE no longer lists; they are left out of matches)</> : null}. </> : null}{directory.joinedSinceFirst != null && directory.firstCountAt ? <>New on TRYBE since MVP&rsquo;s first count ({new Date(directory.firstCountAt).toLocaleDateString()}): <b>{directory.joinedSinceFirst.toLocaleString()}</b>{directory.joinedStillListed != null && directory.joinedStillListed !== directory.joinedSinceFirst ? <>, {directory.joinedStillListed.toLocaleString()} of them still listed</> : null}. </> : null}MVP&rsquo;s copy of TRYBE: <b>{directory.brands.toLocaleString()}</b> brands ever seen, {directory.withWebsite.toLocaleString()} with a website, {directory.websitesRead.toLocaleString()} websites read so far{directory.websitesRead < directory.withWebsite ? ' (the rest are read in the background, so website matches grow every hour)' : ''}.{directory.lastCollectedAt ? ` Collected ${new Date(directory.lastCollectedAt).toLocaleString()}.` : ''}</p>
                )}
                {findNotes.filter(n => ADMIN_NOTE.test(n)).map((n, i) => <p key={i}>{n}</p>)}
                {/* What TRYBE's list sends, so the new filters are read from what is there. */}
                {live?.rawKeys && live.rawKeys.length > 0 && <p className="break-words">TRYBE&rsquo;s brand list sends: {live.rawKeys.join(', ')}</p>}
              </details>
            )}
            {findNotes.some(n => !ADMIN_NOTE.test(n)) && (
              <ul className="text-[12px] mb-3 space-y-0.5">{findNotes.filter(n => !ADMIN_NOTE.test(n)).map((n, i) => <li key={i}>{n}</li>)}</ul>
            )}
            {/* A niche alone is the quick way; a keyword is the better one. */}
            {cats.length > 0 && !kws.length && (live?.brands.length ?? 0) > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl px-3 py-2.5 mb-3" style={{ background: 'rgb(var(--brand-rgb) / 0.08)' }}>
                <Search size={14} style={{ color: PURPLE }} />
                <span className="text-[12px] flex-1 min-w-[12rem]">Showing every brand in {cats.length === 1 ? cats[0] : `${cats.length} niches`}. Add a keyword for brands that sell what you review.</span>
                <button onClick={() => { searchRef.current?.focus(); searchRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }}
                  className="text-[12px] font-semibold rounded-lg px-2.5 py-1" style={{ background: PURPLE, color: '#fff' }}>Add a keyword</button>
              </div>
            )}
            {liveError && <p className="text-[12px] mb-3" style={{ color: RED }}>{liveError}</p>}
            {/* Sends samples: product lists read through SCOUT now, or why some are not checked (lib/trybe-public). */}
            {catalogBusy && <p className="text-[12px] mb-3 inline-flex items-center gap-1.5" style={soft}><Loader2 size={12} className="animate-spin" /> {catalogBusy}</p>}
            {!catalogBusy && catalogNote && <p className="text-[12px] mb-3" style={{ color: AMBER }}>{catalogNote}</p>}
            {/* A badge MVP could not read is said, never shown as none (lib/trybe-standing). */}
            {live && live.brands.length > 0 && (standingNote || requestsPage || olderChats?.done === 'reading') && !preview && (
              <p className="text-[12px] mb-3 flex flex-wrap items-center gap-x-2" style={{ color: standingNote ? AMBER : 'var(--text-2)' }}>
                {standingNote && <span>{standingNote}</span>}
                {requestsPage
                  ? <span className="inline-flex items-center gap-1 font-semibold"><Loader2 size={12} className="animate-spin" /> Reading your requests on TRYBE, {requestsPage}. Already requested badges show as MVP finds them.</span>
                  : myStanding.requested == null && canRequests && (
                    <>
                      {requestsFailed && <span>MVP could not read them: {requestsFailed}</span>}
                      <button type="button" onClick={() => void loadRequests(true)} className="underline font-semibold" style={{ color: PURPLE }}>{requestsFailed ? 'Try again' : 'Read your requests from TRYBE'}</button>
                    </>
                  )}
                {olderChats?.done === 'reading' && <span className="inline-flex items-center gap-1 font-semibold"><Loader2 size={12} className="animate-spin" /> Reading your older TRYBE chats for Already messaged badges.</span>}
              </p>
            )}
            {live && !live.brands.length && !liveLoading && (
              <p className="text-[13px]" style={soft}>
                {payType !== 'any' && (live.payOther ?? 0) > 0
                  ? <>No brand here pays {payWords(payType)} as far as TRYBE&rsquo;s list says. <button onClick={() => setPayType('any')} className="font-semibold underline" style={{ color: PURPLE }}>Show any pay</button></>
                  : filters.starred && !nameQ.trim() && !Object.values(live.hiddenBy || {}).some(n => (n ?? 0) > 0) ? 'No starred brands yet. Press the star on a brand to keep it here.'
                  : live.nameSearch ? (() => {
                    // A SEARCH BY NAME says what was looked at: MVP's copy,
                    // then TRYBE itself, and what each answered.
                    const q = live.nameSearch.query
                    const l = nameLookup && nameKey(nameLookup.query) === nameKey(q) ? nameLookup : null
                    if (!l || l.state === 'asking') return <span className="inline-flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> &ldquo;{q}&rdquo; is not in MVP&rsquo;s copy of TRYBE&rsquo;s brand list. Asking TRYBE itself through SCOUT&hellip;</span>
                    if (l.state === 'found') return <>TRYBE found {l.names?.join(', ')}. MVP kept {l.names && l.names.length > 1 ? 'them' : 'it'} and is searching again.</>
                    if (l.state === 'none') return <>TRYBE did not find a brand called &ldquo;{q}&rdquo; either. Check the spelling, or type part of the name.</>
                    return <>&ldquo;{q}&rdquo; is not in MVP&rsquo;s copy of TRYBE&rsquo;s brand list, and SCOUT could not ask TRYBE: {l.note || 'no answer'}.</>
                  })()
                  : filtersOn(filters) || nameQ.trim() ? <>No brand passes these filters. <button onClick={() => { setFilters(NO_FILTERS); setNameQ('') }} className="font-semibold underline" style={{ color: PURPLE }}>Clear filters</button></>
                  : top100 && live.top100 ? 'No brand passed every check for your top 100 yet. The box above says what each was left out for.'
                  : hasNiche ? 'No TRYBE brands match these niches and keywords yet. Try other words.' : 'No TRYBE brands to show yet. Press Refresh from TRYBE to collect the list.'}
              </p>
            )}
            {live?.nameSearch && (live.brands || []).length > 0 && (
              <p className="text-[12px] mb-2" style={soft}>
                Searching all of TRYBE for &ldquo;{live.nameSearch.query}&rdquo;{live.nameSearch.pausedFilters ? ', with your filters paused while you search by name' : ''}. A brand you already messaged shows with where it stands.
              </p>
            )}
            {/* THE TABLE (the new TRYBE): the same search as rows to compare. */}
            {v2 && (live?.brands || []).length > 0 && (
              <div data-tour="find-view" className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[12px]" style={soft}>{listView === 'table' ? 'Press a heading to sort. Press a name to see everything MVP knows about the brand.' : 'Press a name to see everything MVP knows about the brand.'}</span>
                {/* WHAT GREEN AND RED MEAN (Seb, 2026-11-25). */}
                <PayBasisKey />
                {/* THE SWEET SPOT, SAID (Seb, 2026-11-18): what the gold means. */}
                <span className="text-[12px] inline-flex items-center gap-1.5" style={soft}><span className="inline-block w-3 h-3 rounded-sm" style={{ background: SWEET.soft, boxShadow: `inset 3px 0 0 ${SWEET.color}` }} aria-hidden /> Gold: under 500 creators and $10K+ paid out to creators</span>
                <div role="tablist" aria-label="Show brands as" className="inline-flex rounded-xl p-1 gap-1" style={{ border: '1px solid var(--border)', background: 'var(--surface)' }}>
                  {(['table', 'cards', 'deck'] as const).map(v => (
                    <button key={v} type="button" role="tab" aria-selected={listView === v} onClick={() => { setListView(v); try { localStorage.setItem('mvp.trybe.listView', v) } catch { /* this visit only */ } }}
                      className="rounded-lg px-3 py-1 text-[12.5px] font-semibold" style={listView === v ? { background: 'var(--accent)', color: '#fff' } : { color: 'var(--text-2)' }}>
                      {v === 'table' ? 'Table' : v === 'cards' ? 'Cards' : 'For you'}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {v2 && listView === 'table' ? (
              <TrybeBrandTable brands={live?.brands || []} picked={livePick} taken={TAKEN} preview={preview} standingOf={standingOfBrand} onInvites={() => go('invites')} actions={peekActions}
                onPick={(id, yes) => pickLive(id, yes)}
                whereOf={(b) => liveWhere(b as LiveBrand)} />
            ) : v2 && listView === 'deck' ? (
              // FOR YOU (Huntr's, Seb 2026-11-30): this search, one brand at a time.
              <TrybeForYou brands={live?.brands || []} picked={livePick} niche={[...cats, ...kws].slice(0, 4).join(', ')} standingOf={standingOfBrand} onInvites={() => go('invites')}
                locked={preview ? 'This is a preview: picking, starring and passing open with your own TRYBE on MVP.' : null}
                onWrite={() => void draftPicked()} writesAsPicked={autoWrite}
                writeWait={autoBusy ? 'Writing the brands you just picked. This unlocks when it finishes.' : !busy ? null : running ? 'Send all is running. Writing unlocks when it finishes.' : `Busy: ${finding?.stage || 'working'}${finding?.total ? ` (${finding.done ?? 0} of ${finding.total})` : ''}. Writing unlocks when this finishes; your picks are kept.`}
                onRequest={(id) => pickLive(id, true)}
                onUnrequest={(id) => pickLive(id, false)}
                onStar={async (b) => { const x = (live?.brands || []).find(y => y.brand_id === b.brand_id); return x ? star({ ...x, starred: !!b.starred }) : false }}
                onPass={async (b) => { const x = (live?.brands || []).find(y => y.brand_id === b.brand_id); return x ? pass({ ...x, status: null }) : false }}
                onUnpass={async (b) => { const x = (live?.brands || []).find(y => y.brand_id === b.brand_id); return x ? pass({ ...x, status: 'skipped' }) : false }} />
            ) : (
            <div className="space-y-2">
              {(live?.brands || []).map(b => {
                const st = standingOfBrand(b)
                const blocked = noNewRequest(st)
                const taken = TAKEN.includes(b.status as Brand['status']) || blocked
                const on = livePick.has(b.brand_id) && !blocked
                const where = liveWhere(b)
                // Written but not sent: Send now is on the card, so it is not greyed as if done.
                const toSend = !!peekActions && !blocked && (b.status === 'drafted' || b.status === 'failed')
                const hits = (p: string) => kws.some(k => p.toLowerCase().includes(k.toLowerCase()))
                return (
                  // The whole card's hue: green for a % of sales, red for a % of ad spend only (Seb, 2026-11-25).
                  <label key={b.brand_id} title={payBasisTitle(payBasisOf(b.pay_basis))} className={`flex flex-wrap sm:flex-nowrap gap-3 rounded-xl border p-3.5 ${taken ? (toSend ? '' : 'opacity-60') : 'cursor-pointer'}`} style={{ borderColor: on ? PURPLE : payBasisOf(b.pay_basis) ? PAY_BASIS[payBasisOf(b.pay_basis)!].line : sweetSpot(b) ? SWEET.color : 'var(--border)', borderWidth: payBasisOf(b.pay_basis) || sweetSpot(b) ? 1.5 : undefined, background: on ? 'rgb(var(--brand-rgb) / 0.04)' : payBasisOf(b.pay_basis) ? PAY_BASIS[payBasisOf(b.pay_basis)!].soft : sweetSpot(b) ? SWEET.soft : undefined }}>
                    {!preview && <input type="checkbox" className="mt-3 accent-[#7C3AED]" checked={on} disabled={taken} aria-label={`Pick ${b.name}`}
                      onChange={e => pickLive(b.brand_id, e.target.checked)} />}
                    <BrandMark name={b.name} website={b.website} />
                    <span className="flex-1 min-w-0">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <BrandName id={b.brand_id} name={b.name} className="text-[15px] font-semibold" />
                        <RetainerBadge retainer={b.retainer} />
                        <FilmedChip filmed={b.filmed} />
                        {b.proof?.app && <AppChip />}
                        {sweetSpot(b) && <SweetChip words={sweetWords(b)} />}
                        {(() => { const tc = testCallOf(b); return tc ? <TestChip call={tc} /> : null })()}
                        <StarButton on={!!b.starred} onClick={() => void star(b)} />
                        {/* Where you already stand with it (lib/trybe-standing; Seb, 2026-12-05). */}
                        <StandingBadges st={st} onInvites={() => go('invites')} />
                        <CompareButton on={compare.some(x => x.brand_id === b.brand_id)} full={compare.length >= COMPARE_MAX} onClick={() => flipCompare(b)} />
                        {where && <span className="text-[11px] font-semibold rounded-full px-2 py-0.5" style={{ background: 'rgb(var(--brand-rgb) / 0.10)', color: PURPLE }}>{where}</span>}
                        {b.not_listed && <span className="text-[11px] font-semibold rounded-full px-2 py-0.5" style={{ background: 'rgba(217,119,6,0.12)', color: '#B45309' }} title="TRYBE's Discover list did not have it at the last check: it may have left TRYBE, or be a brand you joined.">Not on TRYBE&rsquo;s list at the last check</span>}
                        <TrybeLink brandId={b.brand_id} name={b.name} scout={scoutOpens} />
                        <a href={adLibraryUrl(b.name)} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="text-[12px] inline-flex items-center gap-0.5" style={soft} title="Its ads in Meta's Ad Library">Meta ads <ExternalLink size={10} /></a>
                        {b.website && <a href={b.website} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="text-[12px] inline-flex items-center gap-0.5" style={soft}><Globe size={11} /> {siteName(b.website)} <ExternalLink size={10} /></a>}
                        {/* Its own next step (Seb, 2026-12-08), pressed without ticking the card. */}
                        {peekActions && !blocked && <span className="ml-auto" onClick={e => { e.preventDefault(); e.stopPropagation() }}><RowAction id={b.brand_id} name={b.name} actions={peekActions} showWhere={false} /></span>}
                      </span>
                      {taken && (takenWhy(b.status) || blockedWhy(st)) && <span className="block text-[12.5px] mt-1" style={{ color: 'var(--text)' }}>{takenWhy(b.status) || blockedWhy(st)}</span>}
                      {b.proof && (
                        <span className="block text-[12px] mt-1" style={{ color: GREEN }}>
                          <Check size={11} className="inline -mt-0.5" /> Ad spend: {b.proof.spend.join(', ')}. {b.proof.app
                            ? <span style={{ color: APP.color }}><Check size={11} className="inline -mt-0.5" /> {b.proof.samples.charAt(0).toUpperCase() + b.proof.samples.slice(1)}.</span>
                            : <><Check size={11} className="inline -mt-0.5" /> Samples: {b.proof.samples}.</>}
                        </span>
                      )}
                      <span className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        <NewChip on={b.is_new} />
                        {sortBy !== 'picks' && <VerdictChip score={b.pick} read={b.pick_read} untouched={b.standing === 'untouched'} notFit={notFitIds.has(b.brand_id)} isNew={!!b.is_new} />}
                        <RoomPayChip roomPay={b.room_pay} crowd={b.crowd} windowDays={live?.crowdDays} />
                        <PayChip est={b.pay_est} payText={b.pay_text} />
                        <SpendChip spend={b.spend} />
                        {b.stats?.paidOut == null && <PaidOutChip bucket={b.earnings_bucket} up={b.tier_up} />}
                        <TikTokShopChip on={b.tiktok_shop} />
                        <RatingChip stars={b.review_rating} reviews={b.review_count} />
                        <AdsChip count={b.meta_ads} fresh={b.meta_fresh} trust={b.meta_trust} top100={b.top100_hits} />
                        <MomentumChip m={b.momentum} />
                        <PopularityChips b={b} perCreator={sortBy === 'adsPerCreator'} />
                        <ReviewChip review={b.review} />
                        <ApprovalChip rate={b.approval} />
                        <RepliesChip replies={b.replies} />
                        <StaticsChip on={b.statics} />
                        <SellsChip sells={b.sells} />
                        <CountedByChip by={b.counted_by} />
                        {b.trybe_score != null && <span className="text-[11px] font-semibold rounded-md px-2 py-0.5 inline-flex items-center gap-0.5 cursor-help" style={{ background: 'rgb(var(--brand-rgb) / 0.08)', color: PURPLE }} title="TRYBE's own rating of this brand, as shown on TRYBE."><Star size={10} /> TRYBE score {b.trybe_score}</span>}
                        {b.fit_score != null && <span className="text-[11px] font-semibold rounded-md px-2 py-0.5 cursor-help" style={b.fit_score >= FIT_STRONG ? { background: 'rgba(22,163,74,0.14)', color: GREEN } : { background: 'rgba(180,83,9,0.10)', color: AMBER }}
                          title={`Fit ${b.fit_score} of 100: MVP's AI check of how well what this brand sells matches your niches and keywords, from its TRYBE profile and website. ${FIT_STRONG}+ is a strong fit.`}>Fit {b.fit_score}</span>}
                        {b.total_creators != null && (b.total_creators > 0 || sortBy === 'creators') && <span className="text-[11px] rounded-md px-2 py-0.5" style={{ background: 'var(--surface-2, rgba(0,0,0,0.05))', color: 'var(--text-soft)' }}>{b.total_creators.toLocaleString()} creator{b.total_creators === 1 ? '' : 's'}</span>}
                        {sortBy === 'newest' && b.first_seen_at && <span className="text-[11px] rounded-md px-2 py-0.5" style={{ background: 'var(--surface-2, rgba(0,0,0,0.05))', color: 'var(--text-soft)' }}>First seen {new Date(b.first_seen_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>}
                      </span>
                      <BrandExtras amazon={b.amazon} stats={b.stats} />
                      <BrandProof evidence={b.evidence} retainer={b.retainer} />
                      {sortBy === 'picks' && (
                        <span className="flex flex-wrap items-center gap-1.5 mt-1.5">
                          <VerdictChip score={b.pick ?? 0} read={b.pick_read} untouched={b.standing === 'untouched'} notFit={notFitIds.has(b.brand_id)} isNew={!!b.is_new} />
                          {(b.pick_reasons || []).slice(0, 6).map(r => (
                            <span key={r.text} className="text-[11px] rounded-md px-2 py-0.5" style={r.tone === 'good' ? { background: 'rgba(22,163,74,0.10)', color: GREEN } : r.tone === 'bad' ? { background: 'rgba(220,38,38,0.08)', color: RED } : { background: 'var(--surface-2, rgba(0,0,0,0.05))', color: 'var(--text-soft)' }}>{r.text}</span>
                          ))}
                        </span>
                      )}
                      {b.fit_reason && <span className="block text-[12px] mt-1.5">{b.fit_reason}</span>}
                      {!b.fit_reason && b.about && <span className="block text-[12px] mt-1.5 line-clamp-2" style={soft}>{b.about}</span>}
                      {b.products.length > 0 && (
                        <span className="flex flex-wrap gap-1.5 mt-2">
                          {b.products.map(pr => (
                            <span key={pr} className="text-[11px] rounded-md border px-2 py-0.5 max-w-[16rem] truncate"
                              style={hits(pr) ? { borderColor: PURPLE, color: PURPLE, background: 'rgb(var(--brand-rgb) / 0.08)' } : { borderColor: 'var(--border)', color: 'var(--text-soft)' }}>{pr}</span>
                          ))}
                        </span>
                      )}
                      {b.categories.length > 0 && <span className="block text-[11px] mt-1.5" style={soft}>{b.categories.join(' • ')}</span>}
                    </span>
                    {/* One brand, one click: written straight into Ready to send.
                        On a phone, Message and Pass sit on their own line. */}
                    <span className="flex gap-2 basis-full sm:basis-auto justify-end shrink-0 self-start">
                    {!taken && !preview && (
                      <button onClick={e => { e.preventDefault(); e.stopPropagation(); void draftPicked([b.brand_id]) }} disabled={busy}
                        className="self-start shrink-0 inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[12px] font-semibold disabled:opacity-50"
                        style={{ border: `1px solid ${PURPLE}`, color: PURPLE }} title={busy ? `Busy: ${finding?.stage || 'sending'}. This unlocks when it finishes.` : 'Write this brand a message now'}>
                        <MessageCircle size={12} /> Message
                      </button>
                    )}
                    {(!taken || b.status === 'skipped') && <PassButton passed={b.status === 'skipped'} onClick={() => void pass(b)} />}
                    </span>
                  </label>
                )
              })}
            </div>
            )}
            {live && (live.hiddenMine || showMine) ? (
              <p className="text-[12px] mt-3" style={soft}>
                {showMine
                  ? <>Showing brands you already messaged too. <button onClick={() => setShowMine(false)} className="font-semibold underline" style={{ color: PURPLE }}>Hide them</button></>
                  : <>{live.hiddenMine} brand{live.hiddenMine === 1 ? '' : 's'} you already messaged, wrote to, passed on or removed {live.hiddenMine === 1 ? 'is' : 'are'} hidden. <button onClick={() => setShowMine(true)} className="font-semibold underline" style={{ color: PURPLE }}>Show them</button></>}
              </p>
            ) : null}
            {/* What the pay filter did, counted so the list is never quietly
                short: brands known to pay the other way are hidden; brands
                TRYBE's list gives no pay for stay, after the ones that match. */}
            {live && payType !== 'any' && ((live.payUnknown ?? 0) + (live.payOther ?? 0)) > 0 && (
              <p className="text-[12px] mt-3" style={soft}>
                {live.payUnknown ? `TRYBE's brand list does not say what ${live.payUnknown.toLocaleString()} of these brands pay, so they are listed after the ones that do. Open a brand on TRYBE to see its pay. ` : ''}
                {live.payOther ? `${live.payOther.toLocaleString()} brand${live.payOther === 1 ? '' : 's'} paying ${payType === 'flat' ? 'only a % of sales' : payType === 'both' ? 'only one of the two' : payType === 'percent' ? 'only a flat fee' : `other than ${payWords(payType)}`} ${live.payOther === 1 ? 'is' : 'are'} hidden. ` : ''}
                <button onClick={() => setPayType('any')} className="font-semibold underline" style={{ color: PURPLE }}>Show any pay</button>
              </p>
            )}
            {live && <FinderFilterNote hiddenBy={live.hiddenBy} blankBy={live.blankBy} unknownBy={live.unknownBy} />}
            {/* SPENDING ON ADS NEEDS THE COUNT: offered right where it is
                missing, not only under Best bets. */}
            {live && filters.spending && (live.unknownBy?.spending ?? 0) > 0 && canCountMeta && (
              <p className="text-[12px] mt-1.5" style={soft}>
                <button onClick={() => void checkMetaAds()} disabled={metaRun != null} className="inline-flex items-center gap-1 font-semibold underline disabled:opacity-50" style={{ color: PURPLE }}>
                  {metaRun != null ? <><Loader2 size={11} className="animate-spin" /> Reading Meta&rsquo;s Ad Library: {metaRun.done} of {metaRun.total} done</> : 'Count their Meta ads now (25 at a time, through SCOUT)'}
                </button>
                {signalNote && <span className="block mt-1" style={{ color: signalNote.tone === 'ok' ? GREEN : signalNote.tone === 'warn' ? AMBER : RED }}>{signalNote.text}</span>}
              </p>
            )}
            {/* Said whenever the list leans on it, or when no brand on it has a figure. */}
            {live?.spendKnown && (sortBy === 'spend' || !!filters.minSpend || live.spendKnown.recent + live.spendKnown.lifetime === 0) && <SpendNote known={live.spendKnown} windowDays={live.crowdDays} />}
            {live && live.matched > live.brands.length && (
              <p className="text-[12px] mt-3" style={soft}>Showing the best {live.brands.length} of {live.matched.toLocaleString()}{live.capped ? '+' : ''} matches. Add a keyword to narrow it down.</p>
            )}
            {compare.length > 0 && <div className="h-20" aria-hidden />}
            <TrybeCompare brands={compare} onRemove={(id) => setCompare(c => c.filter(x => x.brand_id !== id))} onClear={() => setCompare([])} />
          </div>
          </div>
        ) : preview ? (
          <p className="text-[13px]" style={soft}>MVP&rsquo;s copy of TRYBE&rsquo;s brands is not ready yet. Check back soon.</p>
        ) : (
        <div className={card} style={cardStyle}>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <p className="text-[14px] font-semibold">3. Brands that fit ({found.length})</p>
            <div className="ml-auto flex flex-wrap gap-2">
              <button onClick={() => void findBrands(false)} disabled={busy || access !== 'granted'} className={btn} style={{ border: '1px solid var(--border)' }}>
                {finding ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />} Find brands
              </button>
              <button onClick={() => void draftSelected()} disabled={busy || !found.some(b => selected.has(b.brand_id))} className={btn} style={{ background: PURPLE, color: '#fff' }}>
                <Sparkles size={13} /> Write {found.filter(b => selected.has(b.brand_id)).length} messages
              </button>
            </div>
          </div>
          <p className="text-[12px] mb-3" style={soft}>Be signed in to TRYBE in this browser. Best fits first; the top {DAILY_FIND} are ticked.</p>
          {isAdmin && directory && directory.brands > 0 && (
            <p className="text-[12px] mb-3" style={soft}>
              {directory.listed != null ? <>On TRYBE now: <b>{directory.listed.toLocaleString()}</b> brands{directory.brands > directory.listed ? <> (MVP also keeps {(directory.brands - directory.listed).toLocaleString()} that TRYBE no longer lists; they are left out of matches)</> : null}. </> : null}{directory.joinedSinceFirst != null && directory.firstCountAt ? <>New on TRYBE since MVP&rsquo;s first count ({new Date(directory.firstCountAt).toLocaleDateString()}): <b>{directory.joinedSinceFirst.toLocaleString()}</b>{directory.joinedStillListed != null && directory.joinedStillListed !== directory.joinedSinceFirst ? <>, {directory.joinedStillListed.toLocaleString()} of them still listed</> : null}. </> : null}MVP&rsquo;s copy of TRYBE: <b>{directory.brands.toLocaleString()}</b> brands ever seen, {directory.withWebsite.toLocaleString()} with a website, {directory.websitesRead.toLocaleString()} websites read so far{directory.websitesRead < directory.withWebsite ? ' (the rest are read in the background, so website matches grow every hour)' : ''}.{directory.lastCollectedAt ? ` Collected ${new Date(directory.lastCollectedAt).toLocaleString()}.` : ''}
            </p>
          )}
          {findNotes.some(n => isAdmin || !ADMIN_NOTE.test(n)) && (
            <ul className="text-[12px] mb-3 space-y-0.5">{findNotes.filter(n => isAdmin || !ADMIN_NOTE.test(n)).map((n, i) => <li key={i}>{n}</li>)}</ul>
          )}
          {unjudged.length > 0 && !finding && (
            <p className="text-[12px] mb-3" style={{ color: AMBER }}>{unjudged.length} brand{unjudged.length === 1 ? '' : 's'} not yet checked against this niche. <button onClick={() => void judge(unjudged).finally(() => setFinding(null)).then(() => load())} className="underline">Check them now</button></p>
          )}
          {!found.length && <p className="text-[13px]" style={soft}>{hasNiche ? 'No brands that fit yet. Press Find brands.' : layout ? 'Type what you review in the search above, then press Find brands.' : 'Pick your niche above, then press Find brands.'}</p>}
          <div className="space-y-2">
            {found.map(b => (
              <label key={b.brand_id} className="flex gap-3 rounded-xl border p-3 cursor-pointer" style={{ borderColor: selected.has(b.brand_id) ? PURPLE : 'var(--border)' }}>
                <input type="checkbox" className="mt-1 accent-[#7C3AED]" checked={selected.has(b.brand_id)}
                  onChange={e => setSelected(s => { const n = new Set(s); if (e.target.checked) n.add(b.brand_id); else n.delete(b.brand_id); return n })} />
                <span className="flex-1 min-w-0">
                  <span className="flex flex-wrap items-center gap-2 text-[13px]">
                    <span className="font-semibold">{b.name}</span>
                    {b.fit_score != null && <span className="text-[11px] rounded px-1.5 py-0.5" style={{ background: 'rgba(22,163,74,0.12)', color: GREEN }}>Fit {b.fit_score}</span>}
                    {promotes(b) && <span className="text-[11px] rounded px-1.5 py-0.5" style={{ background: 'rgba(22,163,74,0.12)', color: GREEN }}>You already promote them</span>}
                    {b.pay_text && <span className="text-[12px]" style={{ color: PURPLE }}>{b.pay_text}</span>}
                    {b.trybe_score != null && <span className="text-[12px] inline-flex items-center gap-0.5" style={soft}><Star size={11} /> Score {b.trybe_score}</span>}
                    {b.website && <a href={b.website} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="text-[12px] inline-flex items-center gap-0.5" style={soft}><Globe size={11} /> {siteName(b.website)} <ExternalLink size={10} /></a>}
                  </span>
                  <AmazonLine amazon={amz.brand(b.brand_id)} className="mt-1" />
                  {b.fit_reason && <span className="block text-[12px] mt-0.5">{b.fit_reason}</span>}
                  {b.categories && b.categories.length > 0 && <span className="block text-[11px] mt-0.5" style={soft}>{b.categories.join(' • ')}</span>}
                </span>
                <button onClick={e => { e.preventDefault(); void skip(b) }} className="self-start text-[11px] underline" style={soft}>Skip</button>
              </label>
            ))}
          </div>
          {notFit.length > 0 && (
            <div className="mt-4">
              <button onClick={() => setShowNotFit(v => !v)} className="text-[12px] underline" style={soft}>{showNotFit ? 'Hide' : 'Show'} {notFit.length} that do not fit</button>
              {showNotFit && (
                <div className="mt-2 space-y-1.5">
                  {notFit.map(b => (
                    <div key={b.brand_id} className="flex flex-wrap items-center gap-2 text-[12px]">
                      <span className="font-medium">{b.name}</span>
                      <span style={soft}>{b.fit_reason || 'Not a fit.'}</span>
                      <button onClick={() => void skip(b, true).then(() => load())} className="underline" style={{ color: PURPLE }}>Use anyway</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        )}
      </>)}

      {tab === 'queue' && (
        <div className={card} style={cardStyle}>
          <div className="flex flex-wrap items-center gap-3 mb-2">
            <p className="text-[14px] font-semibold">Ready to send ({queue.length})</p>
            <div data-tour="rts-actions" className="ml-auto flex items-center gap-2">
              {running && (scoutRun?.on ? (scoutRun.current ? null : scoutRun.nextAt) : waitUntil) ? <span className="text-[12px]" style={soft}>Next request in {Math.max(0, Math.ceil(((scoutRun?.on ? scoutRun.nextAt : waitUntil) as number - now) / 1000))}s</span> : null}
              {running
                ? <button onClick={() => void stopRun()} className={btn} style={{ border: '1px solid var(--border)' }}><Square size={13} /> Stop</button>
                : <>
                  {(() => {
                    // The ones written from an earlier core message, in one press.
                    const old = coreSavedAt ? queue.filter(b => !!b.drafted_at && Date.parse(b.drafted_at) < Date.parse(coreSavedAt)) : []
                    return old.length > 0 && old.length < queue.length ? <button onClick={() => void rewrite(old)} disabled={!!finding} className={btn} style={{ border: `1px solid ${AMBER}`, color: AMBER }} title="Write again the messages written before you last changed your core message">
                      <RotateCcw size={13} /> Rewrite the {old.length} from your earlier core message
                    </button> : null
                  })()}
                  {queue.length > 0 && <button onClick={() => void rewrite(queue)} disabled={!!finding} className={btn} style={{ border: '1px solid var(--border)' }} title="Write every message here again from your core message as it is now">
                    {finding ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />} Rewrite all
                  </button>}
                  <button onClick={() => void sendAll()} disabled={!!finding || !queue.length} className={btn} style={{ background: PURPLE, color: '#fff' }}
                    title={finding ? `Busy: ${finding.stage}. Send all unlocks when it finishes.` : sendBlocked || undefined}><Send size={13} /> Send all ({Math.min(queue.length, remaining)})</button>
                </>}
            </div>
          </div>
          <p data-tour="rts-daily" className="text-[12px] mb-3" style={soft}>
            {/* TRYBE MVP Free and Plus have no daily find (it runs on Pro only,
                the THE DAILY FIND effect): the line promised one every day. */}
            {free
              ? <>Pick brands in Find brands and add them here with your own message. Skim, edit or remove, then press Send all.</>
              : dailyFind && (!saved?.core.trim() || savedKey === prefsKey([], []))
              ? <>The daily messages are on, but they wait for a saved core message and a saved niche or keyword. Save both in Find brands.</>
              : dailyFind
              ? <>Every day, when you open this page, MVP and SCOUT find up to {DAILY_FIND} new brands that fit your niche and write their messages here.{lastFindAt ? ` Last found ${new Date(lastFindAt).toLocaleString()}.` : ''} Skim, edit or remove, then press Send all.</>
              : <>The daily messages are off. Turn them on in Find brands, or pick brands there yourself.</>}
          </p>
          {/* THE DAILY CAP ON TRYBE MVP FREE, and what Plus gives (lib/trybe-upsell). */}
          {free && !paid && <PlusCapNote className="mb-3" line={capCompare('sends')} />}
          {findNotes.some(n => isAdmin || !ADMIN_NOTE.test(n)) && (
            <ul className="text-[12px] mb-3 space-y-0.5">{findNotes.filter(n => isAdmin || !ADMIN_NOTE.test(n)).map((n, i) => <li key={i}>{n}</li>)}</ul>
          )}
          {sendBlocked && !running && queue.length > 0 && <p className="text-[12px] mb-3" style={{ color: AMBER }}>{sendBlocked}</p>}
          {scoutRun?.on && (
            <p className="text-[12px] mb-3" style={{ color: GREEN }}>
              SCOUT is sending these by itself, out of sight: {scoutRun.sent} sent, {Math.min(scoutRun.idx + (scoutRun.current ? 1 : 0), scoutRun.ids.length)} of {scoutRun.ids.length} done{scoutRun.current ? `, sending ${scoutRun.current.name} now` : ''}.
              {' '}You can close this tab or keep working. Nothing takes your screen; a request that does not go moves to Sent as Not sent, with the reason and a Queue it again button.
            </p>
          )}
          {!scoutRun?.on && scoutRun?.ended && scoutRun.endedAt && Date.now() - scoutRun.endedAt < 6 * 3600_000 && (
            <p className="text-[12px] mb-3" style={soft}>Last run by SCOUT, {new Date(scoutRun.endedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}: {scoutRun.ended}</p>
          )}
          {pageRunning && <p className="text-[12px] mb-3" style={{ color: AMBER }}>{ownTab
            ? `Keep this tab and your TRYBE tab open. SCOUT sends each request through your TRYBE tab, ${runSize < SHORT_RUN_UNDER ? `${SHORT_GAP_MS / 1000} seconds apart` : '45 seconds to 2 minutes apart, with a longer pause every five'}. Nothing opens or comes to the front.`
            : scoutAtLeast(scoutVersion, SCOUT_TRYBE_BACKGROUND_SEND_MIN_VERSION)
            ? `Keep this tab open. SCOUT sends each request in a TRYBE tab behind this one, ${runSize < SHORT_RUN_UNDER ? `${SHORT_GAP_MS / 1000} seconds apart` : '45 seconds to 2 minutes apart, with a longer pause every five'}. It comes to the front only if TRYBE needs it.`
            : `Keep this tab open. SCOUT opens TRYBE for each request and brings you back, ${runSize < SHORT_RUN_UNDER ? `${SHORT_GAP_MS / 1000} seconds apart` : '45 seconds to 2 minutes apart, with a longer pause every five'}.`}</p>}
          {runLog.length > 0 && (
            <div className="rounded-xl border p-3 mb-3 max-h-56 overflow-y-auto" style={{ borderColor: 'var(--border)' }}>
              <p className="text-[12px] font-semibold mb-1">Run log</p>
              {runLog.map((l, i) => (
                <p key={i} className="text-[12px]" style={{ color: l.tone === 'ok' ? GREEN : l.tone === 'bad' ? RED : l.tone === 'warn' ? AMBER : 'var(--text)' }}>
                  <span style={soft}>{new Date(l.at).toLocaleTimeString()}</span> <b>{l.name}</b>: {l.text}
                </p>
              ))}
            </div>
          )}
          {!queue.length && <p data-tour="rts-empty" className="text-[13px]" style={soft}>No messages ready yet. <button onClick={() => go('find')} className="font-semibold underline" style={{ color: PURPLE }}>Pick brands in Find brands</button> and press Write messages.</p>}
          <div className="space-y-3">
            {queue.map(b => <QueueRow key={b.brand_id} b={b} ownWords={free} stale={!!coreSavedAt && !!b.drafted_at && Date.parse(b.drafted_at) < Date.parse(coreSavedAt)} amazon={amz.brand(b.brand_id)} promotes={promotes(b)} busy={current === b.brand_id || scoutRun?.current?.id === b.brand_id} disabled={running} onSave={t => void saveDraft(b, t)} onRemove={() => void remove(b)} onRewrite={() => void rewrite([b])} rewriting={!!finding} scoutOpens={scoutOpens} onSendNow={t => void saveDraft(b, t).then(ok => { if (ok) void sendOne({ ...b, draft: t }) })} canSend={access === 'granted' && remaining > 0 && !finding} sendReason={finding ? `Busy: ${finding.stage}.` : sendBlocked} />)}
          </div>
          {/* Brands skipped before Remove existed: put back, or off the page. */}
          {brands.some(b => b.status === 'skipped') && (
            <div className="mt-4">
              <p className="text-[12px] font-semibold mb-1.5">Skipped</p>
              <div className="flex flex-wrap gap-2">
                {brands.filter(b => b.status === 'skipped').map(b => (
                  <span key={b.brand_id} className="inline-flex items-center gap-2 rounded-full border pl-3 pr-1.5 py-1 text-[12px]" style={{ borderColor: 'var(--border)' }}>
                    {b.name}
                    <button onClick={() => void skip(b, true)} title="Put it back" aria-label={`Put ${b.name} back`} className="inline-flex items-center gap-0.5 font-semibold" style={{ color: PURPLE }}><RotateCcw size={11} /> Restore</button>
                    <button onClick={() => void remove(b)} title="Remove it from this page" aria-label={`Remove ${b.name}`} className="rounded-full p-1" style={{ color: RED }}><Trash2 size={12} /></button>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'inbox' && <TrybeInbox scoutVersion={scoutVersion} allowed={access === 'granted'} openRequest={openChat} onOpened={() => setOpenChat(null)} onConvos={onInboxConvos}
        directory={inboxDirectory} free={free} canSuggest={paid} />}

      {tab === 'analytics' && canMyBrands && <TrybeAds canRead={canMyBrands} isAdmin={isAdmin} onPlan={() => go('week')} />}
      {tab === 'adwatch' && adWatch && <TrybeAdWatch attribution={attribution} />}
      {tab === 'attribution' && attribution && <TrybeAttribution plan={free ? (paid ? 'plus' : 'free') : null} />}
      {tab === 'retainers' && attribution && <TrybeRetainersPage canSend={canInbox} sendWhy={access === 'no-scout' ? 'Sending on Trybe goes through SCOUT, MVP\u2019s Chrome extension. Install SCOUT from the Chrome Web Store (top of this page) to send from here.' : access !== 'granted' ? 'Allow SCOUT on Trybe at the top of this page to send from here.' : 'Sending on Trybe needs a newer SCOUT. Let Chrome update it, then reload this page.'} />}
      {tab === 'submissions' && canMyBrands && <TrybeSubmissions canRead={canMyBrands} isAdmin={isAdmin} />}
      {tab === 'submissions' && !canMyBrands && (
        <p className="text-[13px] rounded-xl border p-4" style={{ borderColor: 'var(--border-2)', color: 'var(--text-2)' }}>
          {access === 'no-scout' ? 'Your submissions are read from your own TRYBE through SCOUT, MVP\u2019s Chrome extension. Install SCOUT from the Chrome Web Store (top of this page), and they show here.'
            : 'Your submissions are read from your own TRYBE through SCOUT. Allow SCOUT on TRYBE at the top of this page (or let Chrome update it), and they show here.'}
        </p>
      )}
      {tab === 'analytics' && !canMyBrands && (
        <p className="text-[13px] rounded-xl border p-4" style={{ borderColor: 'var(--border-2)', color: 'var(--text-2)' }}>
          {access === 'granted'
            ? 'Analytics needs a newer SCOUT. Chrome updates it by itself within a day; to do it now, open chrome://extensions, turn on Developer mode and press Update, then reload this page.'
            : access === 'no-scout' ? 'Analytics is read from your own TRYBE through SCOUT, MVP\u2019s Chrome extension. Install SCOUT from the Chrome Web Store (top of this page), and your numbers show here.'
            : 'Analytics is read from your own TRYBE through SCOUT. Allow SCOUT on TRYBE at the top of this page, and your numbers show here.'}
        </p>
      )}
      {/* Your core brands (Huntr's, Seb 2026-11-30): the brands that pay you every month, against your goal. */}
      {/* YOUR SALES BY BRAND (Seb, 2026-12-21): the sales TRYBE counted, commission and pay, for each brand that paid you. */}
      {tab === 'brands' && <TrybeSalesByBrand canRead={canMyBrands} />}
      {tab === 'brands' && <TrybeCoreBrands canRead={canMyBrands} />}
      {tab === 'brands' && canMyBrands && <TrybeRetainers canRead={canMyBrands} scoutOpens={scoutOpens} />}
      {tab === 'brands' && (
        <TrybeMyBrands canRead={canMyBrands} canSend={canInbox} convos={inbox ? inbox.convos : null} me={inbox?.me || []} myName={inbox?.myName || ''}
          isAdmin={isAdmin} scoutOpens={scoutOpens} needsUpdate={myBrandsUpdate} poolOptOut={poolOptOut} onPoolOptOut={setPoolOptOut} />
      )}

      {/* CURRENT EDITS (Seb, 2026-12-02: "a continuation of what the phone was doing"). */}
      {tab === 'edits' && (studio || paid) && !lockedTab && editingOff && <VideoEditingOff feature="Current edits" kept="Videos the Video Builder already made are in Edited videos." />}
      {tab === 'edits' && (studio || paid) && !lockedTab && !editingOff && (
        <TrybeCurrentEdits onCount={setEditsWaiting} onBuilder={() => go('studio')}
          onOpen={(e) => { setStudioStart((p) => ({ brandId: e.brandId, brand: e.brandName, product: e.product, n: (p?.n ?? 0) + 1, step: 'make', takePhone: true })); go('studio') }} />
      )}

      {/* EDITED VIDEOS (Seb, 2026-12-02: "so we can go back onto it if we need to change anything or download or submit"). */}
      {tab === 'edited' && (studio || paid) && !lockedTab && editingOff && <VideoEditingOff feature="Changing a video" kept />}
      {tab === 'edited' && (studio || paid) && !lockedTab && (
        <TrybeEditedVideos editingOff={editingOff} onBuilder={() => go('studio')}
          onOpen={(x) => { setStudioStart((p) => ({ brandId: x.brandId, brand: x.brandName, product: x.product, n: (p?.n ?? 0) + 1, step: 'make' })); go('studio') }} />
      )}

      {/* DEADLINES (Seb, 2026-12-02: "super important and needs to be prominent"). */}
      {tab === 'deadlines' && (
        <TrybeDeadlines canRead={canMyBrands} onDue={setLiveDue} onWeek={() => go('week')} onScripts={() => go('create')}
          onMake={(studio || paid) && !editingOff ? (x) => { if (x.brandId) setStudioStart((p) => ({ brandId: x.brandId as string, brand: x.brand, product: x.product, n: (p?.n ?? 0) + 1 })); go('studio') } : undefined}
          onUpload={() => go('upload')}
          onAsk={(x) => { setOpenChat((o) => ({ n: (o?.n ?? 0) + 1, brand: { id: x.brandId, name: x.brand }, draft: x.note })); go('inbox') }} />
      )}

      {/* SAMPLES (Seb, 2026-12-27): what came in the mail, ticked, and each sample's next steps. */}
      {tab === 'samples' && (
        <TrybeSamples canRead={canMyBrands} isAdmin={isAdmin} onCount={setSamplesWaiting}
          onUpload={(x) => { setUploadPreset((p) => ({ ...x, n: (p?.n ?? 0) + 1 })); go('upload') }}
          onAsk={(x) => { setOpenChat((o) => ({ n: (o?.n ?? 0) + 1, brand: { id: x.brandId, name: x.brand }, draft: x.note })); go('inbox') }} />
      )}

      {tab === 'week' && (
        // Accepted brands first, for the brand box (Seb, 2026-10-13); a brand
        // that declined is no brand to send a sample from.
        <TrybeWeek canRead={canMyBrands} isAdmin={isAdmin} free={free} proAsk={!(frame && free && !paid)} onDue={setLiveDue}
          onMake={(studio || paid) && !editingOff ? (x) => { if (x.brandId) setStudioStart((p) => ({ brandId: x.brandId as string, brand: x.brand, product: x.product, n: (p?.n ?? 0) + 1 })); go('studio') } : undefined}
          onUpload={() => go('upload')}
          onAsk={(x) => { setOpenChat((o) => ({ n: (o?.n ?? 0) + 1, brand: { id: x.brandId, name: x.brand }, draft: x.note })); go('inbox') }}
          knownBrands={[...sentRows.filter(r => r.rq?.state === 'accepted'), ...sentRows.filter(r => r.rq?.state !== 'accepted' && r.rq?.state !== 'declined')].map(r => ({ id: r.b.brand_id, name: r.b.name }))} />
      )}

      {tab === 'sent' && (
        <div className={card} style={cardStyle}>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <p className="text-[14px] font-semibold">Sent and tried</p>
            {canInbox && (
              <button onClick={() => { void loadInbox(); if (canRequests) void loadRequests(true) }} className="ml-auto inline-flex items-center gap-1 text-[12px] font-semibold" style={{ color: PURPLE }}><RotateCcw size={12} /> Check replies</button>
            )}
          </div>
          {/* WHO ANSWERED (Seb, 2026-10-07). Read from the TRYBE inbox: a brand
              whose conversation's last message is theirs has replied. A brand
              with no conversation has not answered on TRYBE yet. */}
          <p data-tour="snt-replies" className="text-[12px] mb-3" style={soft}>
            {inbox ? `${repliedCount} of ${wentCount} sent replied. Replies are read from your TRYBE inbox.`
              : inboxError ? `Replies could not be read from TRYBE: ${inboxError}`
              : canInbox ? 'Reading replies from your TRYBE inbox...' : 'Allow SCOUT on TRYBE to see which brands replied.'}
          </p>
          {/* WHAT TO DO NEXT, counted across the brands with a chat. */}
          {inbox && (() => {
            const states = sentRows.filter(r => r.c && r.reply === 'replied').map(r => afterStates[r.b.brand_id] || 'checking')
            const n = (k: string) => states.filter(x => x === k).length
            if (!states.length) return null
            return (
              <p className="text-[12px] mb-3 rounded-lg px-2.5 py-1.5" style={{ background: 'rgb(var(--brand-rgb) / 0.06)' }}>
                <b>Next steps:</b>{' '}
                {[n('send_first') && `${n('send_first')} accepted and waiting for your first message`, n('no_answer') && `${n('no_answer')} not answering (don't film for them yet)`, n('answered') && `${n('answered')} answered, safe to film 2 or 3`, n('waiting') && `${n('waiting')} waiting for an answer`, n('checking') && `${n('checking')} being read`, n('unknown') && `${n('unknown')} could not be read`].filter(Boolean).join(' · ')}.
              </p>
            )
          })()}
          {/* ACCEPTED, PENDING, DECLINED (upgrade 1), from TRYBE's own request
              list. Not read is said as not read, never as zero accepted. */}
          {(history.length > 0 || (requests?.invites.length ?? 0) > 0) && (() => {
            if (!canRequests) return access === 'granted' ? <p className="text-[12px] mb-3" style={soft}>Accepted, pending and declined show here with SCOUT {SCOUT_TRYBE_INBOX_MIN_VERSION} or newer. Yours is {scoutVersion || 'unknown'}; Chrome updates it by itself.</p> : null
            if (!requests && requestsFailed) return (
              <p className="text-[12px] mb-3" style={{ color: AMBER }}>
                MVP could not read where your requests stand on TRYBE: {requestsFailed} Make sure you are signed in to TRYBE in this Chrome.{' '}
                <button onClick={() => void loadRequests(true)} className="font-semibold underline" style={{ color: PURPLE }}>Read again</button>
              </p>
            )
            if (!requests) return (
              <p className="text-[12px] mb-3 inline-flex items-center gap-1.5" style={soft}>
                <Loader2 size={12} className="animate-spin" /> Reading where your requests stand on TRYBE{requestsPage ? `, ${requestsPage}` : ''}. SCOUT reads TRYBE&rsquo;s brand list in a tab behind this one.
              </p>
            )
            const went = sentRows.filter(r => WENT.includes(r.b.status))
            const states = went.map(r => r.rq?.state).filter((x): x is RequestState => !!x)
            const n = (k: RequestState) => states.filter(x => x === k).length
            const rate = acceptRate(states)
            // Only a whole read can say a brand is missing from TRYBE's list.
            const notListed = requests.complete ? went.filter(r => !requests.flags[r.b.brand_id]).length : 0
            const needInbox = went.filter(r => { const f = requests.flags[r.b.brand_id]; return f && !f.pendingRequest && !inbox }).length
            return (
              <div data-tour="snt-standing" className="text-[12px] mb-3 space-y-1">
                <p>
                  On TRYBE: <b style={{ color: GREEN }}>{n('accepted')} accepted</b>, <b style={{ color: AMBER }}>{n('pending')} pending</b>, <b style={{ color: RED }}>{n('declined')} declined or expired</b>
                  {rate != null ? `. ${rate}% of the brands that answered said yes` : ''}.{' '}
                  <span style={soft}>Read {new Date(requests.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.</span>{' '}
                  {requestsPage
                    ? <span className="inline-flex items-center gap-1" style={soft}><Loader2 size={11} className="animate-spin" /> Reading again, {requestsPage}</span>
                    : <button onClick={() => void loadRequests(true)} className="font-semibold underline" style={{ color: PURPLE }}>Read again</button>}
                </p>
                {notListed > 0 && <p style={soft}>{notListed} sent {notListed === 1 ? 'brand is' : 'brands are'} not in TRYBE&rsquo;s brand list now, so {notListed === 1 ? 'it is' : 'they are'} not tagged.</p>}
                {needInbox > 0 && <p style={soft}>{needInbox} {needInbox === 1 ? 'request is' : 'requests are'} no longer pending. Accepted or declined is told from your TRYBE inbox, which could not be read.</p>}
                {requestsNote && <p style={{ color: AMBER }}>{requestsNote}</p>}
                {requestsFailed && <p style={{ color: AMBER }}>The latest read failed ({requestsFailed}), so these are from {new Date(requests.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.</p>}
                {/* A brand that invited the creator is the warmest lead there is. */}
                {requests.invites.length > 0 && (
                  <p className="rounded-lg px-2.5 py-1.5 flex flex-wrap items-center gap-x-2 gap-y-1" style={{ background: 'rgba(22,163,74,0.10)' }}>
                    <b style={{ color: GREEN }}>{requests.invites.length} {requests.invites.length === 1 ? 'brand has' : 'brands have'} invited you on TRYBE:</b>
                    {requests.invites.slice(0, 8).map(f => <span key={f.brandId} className="inline-flex items-center gap-1">{f.name || 'A brand'} <TrybeLink brandId={f.brandId} name={f.name} scout={scoutOpens} /></span>)}
                    {requests.invites.length > 8 && <span style={soft}>and {requests.invites.length - 8} more</span>}
                  </p>
                )}
              </div>
            )
          })()}
          {(inbox || requests) && history.length > 0 && (
            <div data-tour="snt-filters" className="flex flex-wrap gap-1.5 mb-3">
              {([
                ['all', `All (${history.length})`],
                ...(inbox ? [['replied', `Replied (${repliedCount})`], ['waiting', `No reply yet (${sentRows.filter(r => r.reply !== 'replied' && WENT.includes(r.b.status)).length})`]] : []),
                ...(requests ? [['accepted', `Said yes (${sentRows.filter(r => r.rq?.state === 'accepted').length})`], ['pending', `Not answered on TRYBE (${sentRows.filter(r => r.rq?.state === 'pending').length})`], ['declined', `Said no or expired (${sentRows.filter(r => r.rq?.state === 'declined').length})`]] : []),
              ] as Array<[typeof sentFilter, string]>).map(([id, label]) => (
                <button key={id} onClick={() => setSentFilter(id)} className="rounded-full border px-3 py-1 text-[12px] font-semibold"
                  style={sentFilter === id ? { background: PURPLE, borderColor: PURPLE, color: '#fff' } : { borderColor: 'var(--border)' }}>{label}</button>
              ))}
            </div>
          )}
          {history.length > 0 && (
            <div className="relative mb-3 max-w-sm">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2" style={soft} />
              <input type="search" value={sentQuery} onChange={(e) => setSentQuery(e.target.value)} placeholder="Search a brand you sent to"
                className="w-full rounded-lg border pl-8 pr-3 py-1.5 text-[12.5px] bg-transparent" style={{ borderColor: 'var(--border)', color: 'var(--text)' }} />
            </div>
          )}
          {!history.length && <p data-tour="snt-empty" className="text-[13px]" style={soft}>Nothing sent yet.</p>}
          {(() => {
            const shown = sentRows.filter(r => sentShows(r, sentFilter, sentQuery))
            if (!history.length || shown.length) return null
            return <p className="text-[13px]" style={soft}>{sentQuery.trim() ? `No brand you sent to matches “${sentQuery.trim()}”${sentFilter === 'all' ? '' : ' in this list'}.` : 'No brands in this list.'}</p>
          })()}
          <div className="space-y-2">
            {sentRows.filter(r => sentShows(r, sentFilter, sentQuery)).map(({ b, c, reply, lastMine, rq }) => (
              <div key={b.brand_id} data-tour="snt-row" className="flex items-start gap-3 rounded-xl border p-3" style={{ borderColor: reply === 'replied' ? 'rgba(22,163,74,0.45)' : 'var(--border)' }}>
                <BrandMark name={b.name} website={b.website} size={36} />
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
                    <BrandName id={b.brand_id} name={b.name} className="text-[14px] font-semibold" />
                    <TrybeLink brandId={b.brand_id} name={b.name} scout={scoutOpens} />
                    {rq && <span className="text-[11px] font-semibold rounded-full px-2 py-0.5" style={{ background: REQUEST_WORDS[rq.state].bg, color: REQUEST_WORDS[rq.state].color }} title="Where this request stands in your TRYBE requests">{REQUEST_WORDS[rq.state].label}</span>}
                    {reply === 'replied' && <span className="text-[11px] font-semibold rounded-full px-2 py-0.5" style={{ background: 'rgba(22,163,74,0.12)', color: GREEN }}>Replied{b.replied_at ? ` ${new Date(b.replied_at).toLocaleDateString()}` : ''}</span>}
                    {reply === 'replied' && lastMine === true && <span className="text-[11px] font-semibold rounded-full px-2 py-0.5" style={{ background: 'rgb(var(--brand-rgb) / 0.10)', color: PURPLE }}>You wrote last</span>}
                    {reply === 'none' && (b.status === 'sent' || b.status === 'already') && <span className="text-[11px] font-semibold rounded-full px-2 py-0.5" style={{ background: 'var(--surface-2, rgba(0,0,0,0.05))', color: 'var(--text-soft)' }}>No reply yet</span>}
                    {c && c.unread > 0 && <span className="text-[11px] font-bold rounded-full px-1.5 text-white" style={{ background: PURPLE }}>{c.unread} new</span>}
                  </div>
                  <AmazonLine amazon={amz.brand(b.brand_id)} className="mt-1" />
                  <div className="text-[12px] mt-1">
                    {b.status === 'sent' && <span className="inline-flex items-center gap-1" style={{ color: GREEN }}><Check size={12} /> Request sent {b.sent_at ? new Date(b.sent_at).toLocaleString() : ''}</span>}
                    {b.status === 'already' && <span style={soft}>Already requested on TRYBE</span>}
                    {b.status === 'failed' && goneFromTrybe(b) && (
                      <span className="inline-flex flex-wrap items-center gap-2" style={{ color: AMBER }}>
                        <AlertTriangle size={12} /> No longer on TRYBE&rsquo;s Discover: SCOUT could not find it, and MVP&rsquo;s last full read of TRYBE&rsquo;s list ({new Date(b.left_trybe_at || '').toLocaleDateString()}) did not have it either.
                        {!running && <button onClick={() => void remove(b)} className="underline">Remove</button>}
                        {!running && b.draft && <button onClick={() => void requeue(b)} className="underline">Queue it again anyway</button>}
                      </span>
                    )}
                    {b.status === 'failed' && !goneFromTrybe(b) && (
                      <span className="inline-flex flex-wrap items-center gap-2" style={{ color: RED }}>
                        <AlertTriangle size={12} /> Not sent: {sendWords(b.error)}
                        {!running && b.draft && <button onClick={() => void requeue(b)} className="underline">Queue it again</button>}
                        {!running && <button onClick={() => void remove(b)} className="underline">Remove</button>}
                      </span>
                    )}
                    {/* Not while SCOUT itself is sending this one (its own run, after a reload). */}
                    {b.status === 'sending' && current !== b.brand_id && scoutRun?.current?.id !== b.brand_id && (
                      <span className="inline-flex flex-wrap items-center gap-2" style={{ color: AMBER }}>
                        <AlertTriangle size={12} /> Not confirmed{b.error ? `: ${sendWords(b.error)}` : ''}. Is it in TRYBE&rsquo;s Pending Requests?
                        <button onClick={() => void settle(b, true)} className="underline">Yes, it went</button>
                        <button onClick={() => void settle(b, false)} className="underline">No, queue it again</button>
                      </span>
                    )}
                    {b.status === 'sending' && current === b.brand_id && <span className="inline-flex items-center gap-1" style={soft}><Loader2 size={12} className="animate-spin" /> Sending now</span>}
                  </div>
                  {c?.last && <p className="text-[12px] mt-1.5 rounded-lg px-2.5 py-1.5 line-clamp-2" style={{ background: 'var(--surface-2, rgba(0,0,0,0.04))' }}>{c.last}</p>}
                  {/* AFTER A YES (Cole's playbook): message before you film,
                      don't film for a brand nobody answers for, then video ideas. */}
                  {c && inbox && reply === 'replied' && (
                    <TrybeAfterAccept b={b} chatId={c.id} lastAt={c.at} me={inbox.me} myName={inbox.myName} canSend={canInbox}
                      canReadWinners={canMyBrands} isAdmin={isAdmin} aiWrites={!free}
                      onPatch={p => patch(b.brand_id, p as Partial<Brand>)} onState={onAfterState} />
                  )}
                </div>
                {c && (
                  <button onClick={() => { setOpenChat(o => ({ id: c.id, n: (o?.n ?? 0) + 1 })); go('inbox') }}
                    className="self-start shrink-0 inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[12px] font-semibold"
                    style={reply === 'replied' ? { background: PURPLE, color: '#fff' } : { border: `1px solid ${PURPLE}`, color: PURPLE }}>
                    <MessageCircle size={12} /> Open chat
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
    </DossierCtx.Provider>
  )
}

function QueueRow({ b, busy, disabled, onSave, onRemove, onRewrite, rewriting, onSendNow, canSend, sendReason, scoutOpens, amazon, promotes, stale = false, ownWords = false }: {
  /** TRYBE MVP Free and Plus: the request is the creator's own message, not
   *  one MVP wrote from the brand's website, so it is never labelled as one. */
  ownWords?: boolean
  /** Written before the core message last changed (migration 457). */
  stale?: boolean
  /** The brand on Amazon, and whether to say "You already promote them". */
  amazon?: LiveAmazon | null; promotes?: boolean
  b: Brand; busy: boolean; disabled: boolean; onSave: (t: string) => void; onRemove: () => void; onRewrite: () => void; rewriting: boolean; scoutOpens: boolean
  /** Why Send now is off, when it is. */
  sendReason?: string | null
  /** Saves the text shown, then sends it: never an older copy. */
  onSendNow: (text: string) => void; canSend: boolean
}) {
  const [text, setText] = useState(b.draft || '')
  // COMPACT UNTIL OPENED (Seb, 2026-10-07): a short preview per brand, the
  // full box only for the one being edited.
  const [open, setOpen] = useState(false)
  useEffect(() => { setText(b.draft || '') }, [b.draft])
  const researched = !!(b.site_summary || (b.site_products && b.site_products.length))
  const soft = { color: 'var(--text-soft)' }
  return (
    <div data-tour="rts-row" className="rounded-xl border p-3.5" style={{ borderColor: busy ? PURPLE : 'var(--border)', background: 'var(--surface)' }}>
      <div className="flex items-start gap-3">
        <BrandMark name={b.name} website={b.website} size={36} />
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <BrandName id={b.brand_id} name={b.name} className="text-[14px] font-semibold" />
            {promotes && <span className="text-[11px] font-semibold rounded-full px-2 py-0.5" style={{ background: 'rgba(22,163,74,0.12)', color: GREEN }}>You already promote them</span>}
            {b.pay_text && <span className="text-[11px] font-semibold rounded-md px-2 py-0.5" style={{ background: 'rgba(22,163,74,0.10)', color: GREEN }}>{b.pay_text}</span>}
            {/* EARLIER WORDS (review 2026-10-24): written before the core message last changed. */}
            {stale && <button onClick={onRewrite} disabled={disabled || rewriting} className="text-[11px] font-semibold rounded-full px-2 py-0.5 disabled:opacity-50" style={{ background: 'rgba(217,119,6,0.12)', color: AMBER }} title="This message was written before you last changed your core message. Rewrite writes it again from the words you saved.">From your earlier core message: Rewrite</button>}
            {b.left_trybe_at && <span className="text-[11px] font-semibold rounded-full px-2 py-0.5" style={{ background: 'rgba(217,119,6,0.12)', color: AMBER }} title={`MVP's last full read of TRYBE's list (${new Date(b.left_trybe_at).toLocaleDateString()}) did not have this brand. It may have left TRYBE, or stopped taking creators. Open it on TRYBE to check before sending.`}>Not in TRYBE&rsquo;s list lately</span>}
            <TrybeLink brandId={b.brand_id} name={b.name} scout={scoutOpens} />
            {b.website && <a href={b.website} target="_blank" rel="noopener noreferrer" className="text-[12px] inline-flex items-center gap-0.5" style={soft}><Globe size={11} /> {siteName(b.website)} <ExternalLink size={10} /></a>}
            {busy && <span className="text-[11px] font-semibold inline-flex items-center gap-1" style={{ color: PURPLE }}><Loader2 size={11} className="animate-spin" /> Sending now</span>}
          </div>
          <AmazonLine amazon={amazon} className="mt-1" />
          {ownWords
            ? <p className="text-[11px] mt-0.5" style={soft}>Your own message, as you wrote it</p>
            : <p className="text-[11px] mt-0.5" style={{ color: researched ? GREEN : AMBER }}>
                {researched ? 'Written knowing their website' : `Website not read${b.site_error ? `: ${b.site_error}` : ''}`}
              </p>}
          {!open && (
            <button onClick={() => setOpen(true)} className="block w-full text-left mt-2 rounded-lg px-3 py-2 text-[13px] whitespace-pre-wrap line-clamp-3" style={{ background: 'var(--surface-2, rgba(0,0,0,0.04))' }} title="Open to read or edit">
              {text || 'No message yet.'}
            </button>
          )}
          {open && (<>
            <textarea value={text} onChange={e => setText(e.target.value)} onBlur={() => onSave(text)} rows={10} disabled={disabled} autoFocus
              className="w-full mt-2 rounded-lg border p-2.5 text-[13px] whitespace-pre-wrap" style={{ borderColor: 'var(--border)', background: 'transparent' }} />
            <p className="text-[11px] mt-1" style={soft}>{text.length} characters, sent as shown, line breaks included. Changes save when you click away.</p>
          </>)}
          {b.error && <p className="text-[11px] mt-1" style={{ color: RED }}>Last try: {sendWords(b.error)}</p>}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mt-2 text-[12px]">
            <button onClick={() => { if (open) onSave(text); setOpen(o => !o) }} className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--text)' }}>
              {open ? <><ChevronUp size={12} /> Done</> : <><Pencil size={11} /> Edit</>}
            </button>
            <button onClick={onRewrite} disabled={disabled || rewriting} className="inline-flex items-center gap-1 font-semibold disabled:opacity-50" style={{ color: PURPLE }} title="Write it again from your core message as it is now"><RotateCcw size={11} /> Rewrite</button>
            <button onClick={onRemove} disabled={disabled} className="inline-flex items-center gap-1 font-semibold disabled:opacity-50" style={{ color: RED }}><Trash2 size={11} /> Remove</button>
            <button onClick={() => onSendNow(text)} disabled={disabled || !canSend || !text.trim()} className="ml-auto inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-semibold disabled:opacity-50" style={{ background: PURPLE, color: '#fff' }}
              title={disabled ? 'Send all is running. This unlocks when it finishes.' : !text.trim() ? 'The message is empty.' : !canSend ? (sendReason || 'Sending is not available right now.') : 'Send just this one now'}>
              <Send size={11} /> Send now
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
