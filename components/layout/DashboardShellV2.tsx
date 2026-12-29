// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential. No copying, redistribution, reverse-engineering, or reuse. See LICENSE.
//
// DashboardShellV2 — the new live dashboard chrome.
//
// Replaces the legacy components/layout/Sidebar.tsx as the wrapper for
// every (dashboard)/* route. Lifted from /app/preview/PreviewClientShell
// (the redesign we ran for ~2 weeks behind an admin gate) and adapted to
// production state: real nav routes, real user/tier/site data, next-themes
// integration, and the admin "View as tier" dropdown.
//
// Visual language summary (matches the preview tutorials were calibrated
// against):
//   - CSS-variable theme system (dark + light), toggled via sun/moon
//   - Grouped nav: Today / Create / Manage / Measure / Settings
//   - Collapsible sidebar with chevron toggle
//   - Site picker chip in the topbar (multi-site Pro users; single-site
//     users still see their site name)
//   - Notification bell + "Ask anything" kbd hint placeholder
//
// The legacy Sidebar.tsx component is intentionally NOT deleted — keep
// it for rollback while the new chrome bakes. Delete in a follow-up
// commit once we're confident.
'use client'

import SoldCampaignsDaily from '@/components/earnings/SoldCampaignsDaily'
import { previewOpenToPro, canUsePreview, trybeAccess } from '@/lib/labs-preview'
import { hasVideoTools } from '@/lib/amazon-plan'
import { canUseIgDm } from '@/lib/ig-dm-access'
import { NEWSLETTER_FOR_MEMBERS } from '@/lib/feature-flags'
import { useState, useEffect, useCallback, Fragment } from 'react'
import { installWordedFetch } from '@/lib/fetch-words'
import { usePathname, useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTheme } from 'next-themes'
import { createBrowserClient } from '@/lib/supabase/client'
import { getViewAsTier, getViewAsFrame, chooseViewAs, viewAsValue, viewAsOption, VIEW_AS_OPTIONS, type FramePreview } from '@/lib/view-as'
import { tierBadge } from '@/lib/tier-badge'
import { canUpgradeTier, TIERS } from '@/lib/tier'
import { canSeeNav, canBrowseDealRadar, canUsePassport } from '@/lib/feature-access'
import type { Tier } from '@/lib/tier'
import {
  Home, Youtube, Library, Mail, Palette, Brush, TrendingUp,
  Settings, CreditCard, Bot, ChevronsLeft, ChevronsRight,
  Bell, ChevronDown, Sparkles, PenLine, Scale, Calendar,
  Sun, Moon, BookOpen, BadgePercent, Handshake, Radar, Bookmark,
  KeyRound, Users, LogOut, ExternalLink,
  UserCog, AlertTriangle, DollarSign, Newspaper, Plug, Wrench, ImageOff,
  Camera, MessageCircle, Activity, BarChart3, Wand2, ShieldCheck,
  Share2, UserSquare, LifeBuoy, Link2, FlaskConical, Store, Send, ShoppingBag, Megaphone,
  Inbox, PackageSearch, Rocket, Database, History, Globe, Radio, Gauge, Repeat, Star, Pin, Menu, X, Scissors, ClipboardList, ListChecks, UploadCloud, Clapperboard, LayoutGrid, Lock } from 'lucide-react'
import { useNavFavorites, MAX_NAV_FAVORITES } from '@/lib/nav-favorites'
import { type Look } from '@/lib/look'
import { ShellNavContext, ShellSectionsContext, type ShellSection, ShellLookContext, ShellActiveContext, type ShellNavGroup, type ShellActive } from './shell-nav-context'
import { cn } from '@/lib/utils'
// Deals Hub runs only while Amazon has a real sale event on (Prime Day, Big
// Deal Days, Black Friday and so on) and is deliberately off between them. The
// badge says "Seasonal", never "Paused": paused reads as broken, and this is a
// working feature waiting for an event.
import { DEALS_HUB_PAUSED } from '@/lib/deal-occasion'
import NotificationBell from './NotificationBell'
import WpUpdateTopbarButton from './WpUpdateTopbarButton'
import TopbarSearch from './TopbarSearch'
import WpConnectionDoctorButton from './WpConnectionDoctorButton'
import RecapTopbarButton from './RecapTopbarButton'
import PurgeCacheTopbarButton from './PurgeCacheTopbarButton'
import ScoutTopbarButton from './ScoutTopbarButton'
import SocialHealthTopbarButton from './SocialHealthTopbarButton'
import UsageBar from './UsageBar'
import UsageNudge from './UsageNudge'
import { VIDEO_EDITING_OFF } from '@/lib/video-editing'
import { horizontalKitFor } from '@/lib/video-kit'
import AmazonTagNudge from './AmazonTagNudge'
import ScoutRequired from './ScoutRequired'
import ScoutQuietSync from '@/components/scout/ScoutQuietSync'
import InstagramTagReader from '@/components/scout/InstagramTagReader'
import BillingAlert from '@/components/layout/BillingAlert'
import { useTrybeAlerts } from './useTrybeAlerts'
import { useTrybeInvites } from './useTrybeInvites'
import { trybeBadge } from '@/lib/trybe-alerts'
// TRYBE referral link (direct, so it never depends on the Passport short domain).
import SiteSwitcherChip from './SiteSwitcherChip'
import { HelpDeskButton } from '@/components/HelpDeskSidebar'
import AmazonUpgradeGate from '@/components/upgrade/AmazonUpgradeGate'
import ProUpgradePanel from '@/components/upgrade/ProUpgradePanel'
import { lockProRows, lockedPageAt, seesProLocked, proLockedBody, lockAllBut, freeOpenPath } from '@/lib/pro-locked-nav'
import { regroupMenu } from '@/lib/menu-areas'
import PermalinkAutoHeal from '@/components/PermalinkAutoHeal'
import AnnouncementModal from '@/components/dashboard/AnnouncementModal'
import MvpNews from '@/components/dashboard/MvpNews'
import ReconnectCheckup from '@/components/dashboard/ReconnectCheckup'
import YouTubeReturnNotice from '@/components/layout/YouTubeReturnNotice'
import TourHost, { AppTourButton } from '@/components/tour/TourHost'
import { TRYBE_FREE_LIVE } from '@/lib/trybe-free'
import { trybeOnlyFrame, frameHome, type FramePlan } from '@/lib/trybe-frame'
import { TrybeFrameProvider, TrybeFrameBar } from '@/components/layout/TrybeFrame'

// Before any screen asks MVP for anything: a dropped connection is tried once
// more and then said in words, never as the browser's "Failed to fetch".
installWordedFetch()

// Wrapper to handle context safely
function HelpDeskButtonWrapper() {
  try {
    return <HelpDeskButton />
  } catch {
    return null
  }
}

interface NavItemDef {
  href: string
  icon: React.ReactNode
  label: string
  /** Small pill on the right: a count (e.g. unread) or a short status word
   *  like "Paused". */
  badge?: number | string
  /** Hide unless gate is true. Used for showBuyingGuides + showDeals
   *  + admin-only links. */
  gate?: boolean
  /** External link — opens in a new tab. Used for the Recommended Tools
   *  group (Oink, Levanta, etc.) — those are partner-affiliate links
   *  the user earns commission on, so they get a small ExternalLink
   *  glyph + always-new-tab behaviour. */
  external?: boolean
  /** Optional TEXT colour to make a row pop (e.g. Oink = Barbie pink, the
   *  highest-converting partner link). Tints the label + icon; background
   *  stays normal. Persists through hover/active. */
  highlight?: string
  /** Optional small sub-label rendered ABOVE this item, starting a visual
   *  sub-group inside a section (with a little top spacing). Used by the Amazon
   *  consolidated hub to break its long list into Create / Find & earn / etc. */
  subheading?: string
  /** The pages this row stands for, drawn as a tab bar above each of them
   *  (SectionTabs). The row is lit on any of them. */
  tabs?: NavItemDef[]
  /** Amazon plan: 'included' rows stay in their section, 'inside' rows are
   *  reached from within another page, anything else goes to More with Pro. */
  onAmazon?: 'included' | 'inside'
  /** Other addresses that light this row without being tabs of it (a page's
   *  own tab that belongs to this row, e.g. Social Push's scheduled queue). */
  alsoActiveOn?: string[]
  /** A Pro tool shown to a legacy Creator or Studio member: listed with a
   *  lock, and opening it shows the Pro upgrade panel (lockProRows). */
  locked?: boolean
}

interface NavGroupDef {
  label: string
  items: NavItemDef[]
  /** Optional accent colour for the section header — tints the label text +
   *  the leading icon so a special zone (e.g. Labs) reads as distinct from
   *  the default grey section headers. */
  accent?: string
  /** Optional leading icon rendered before the section label. Pairs with
   *  `accent` to give a group its own identity. */
  icon?: React.ReactNode
}

// ── Per-section sidebar identity ────────────────────────────────────────────
// Every nav section gets its own accent colour + a leading icon on its header
// (the treatment we first gave Labs), so the sidebar reads as colour-coded
// zones. Each accent is TWO tones — a bright one for the near-black dark
// sidebar (#0B0B0E) and a deeper one for the near-white light sidebar
// (#F4F2EE) — because a single mid-tone washes out on one end. Resolved per
// theme at render time, keyed by the group label. Hues are spread so adjacent
// sections stay distinct and steer clear of the brand violet (active state),
// Oink pink, and amber warnings.
const SECTION_ACCENTS: Record<string, { dark: string; light: string }> = {
  'Find products':     { dark: '#A3E635', light: '#4D7C0F' }, // green     — find products & campaigns
  'Make videos':       { dark: '#FACC15', light: '#A16207' }, // yellow    — the creative core
  'Blog':              { dark: '#60A5FA', light: '#1D4ED8' }, // blue      — written content
  'Share':             { dark: '#FB923C', light: '#C2410C' }, // orange    — out to the networks
  'Work with brands':  { dark: '#F472B6', light: '#BE185D' }, // pink      — deals / people
  'Your setup':        { dark: '#94A3B8', light: '#475569' }, // slate     — connections & account
  'Help':              { dark: '#5EEAD4', light: '#0D9488' }, // turquoise — support
  // The redrawn menu's areas (lib/menu-areas, labs-preview menu_v2).
  'Post videos':       { dark: '#F87171', light: '#B91C1C' }, // red       — out to YouTube and Amazon
  'Social':            { dark: '#FB923C', light: '#C2410C' }, // orange    — was Share
  'Brand deals':       { dark: '#F472B6', light: '#BE185D' }, // pink      — was Work with brands
  'More with Pro':     { dark: '#C084FC', light: '#7E22CE' }, // purple    — Amazon plan's upgrade shelf
  'Set up':            { dark: '#60A5FA', light: '#1D4ED8' }, // blue      — foundational
  'Create':            { dark: '#FACC15', light: '#A16207' }, // yellow    — creative core
  'Amazon Influencer': { dark: '#FB923C', light: '#C2410C' }, // orange    — Amazon storefront
  'Grow':              { dark: '#C084FC', light: '#7E22CE' }, // purple    — growth
  'Research':          { dark: '#A3E635', light: '#4D7C0F' }, // green     — find products & campaigns
  'Source & Earn':     { dark: '#A3E635', light: '#4D7C0F' }, // green     — find & monetize (legacy key)
  'Collaborate':       { dark: '#F472B6', light: '#BE185D' }, // pink      — deals / people
  'Labs':              { dark: '#F87171', light: '#DC2626' }, // red       — experimental
  'Help & Community':  { dark: '#5EEAD4', light: '#0D9488' }, // turquoise — support
  'Account':           { dark: '#94A3B8', light: '#475569' }, // slate     — neutral utility
  'Recommended tools': { dark: '#2DD4BF', light: '#0F766E' }, // teal      — discovery
  'Recommended programs': { dark: '#2DD4BF', light: '#0F766E' }, // teal    — earn / networks
  'Admin':             { dark: '#F87171', light: '#B91C1C' }, // red       — control / danger
}

// Leading icon per section header (matches the Labs flask). Keyed by label.
const SECTION_ICONS: Record<string, React.ReactNode> = {
  'Find products': <PackageSearch size={12} />,
  'Make videos': <Youtube size={12} />,
  'Blog': <Library size={12} />,
  'Share': <Share2 size={12} />,
  'Work with brands': <Handshake size={12} />,
  'Your setup': <Settings size={12} />,
  'Help': <LifeBuoy size={12} />,
  'Post videos': <Rocket size={12} />,
  'Social': <Share2 size={12} />,
  'Brand deals': <Inbox size={12} />,
  'More with Pro': <Sparkles size={12} />,
  'Set up': <Plug size={12} />,
  'Create': <Sparkles size={12} />,
  'Amazon Influencer': <ShoppingBag size={12} />,
  'Research': <PackageSearch size={12} />,
  'Source & Earn': <DollarSign size={12} />,
  'Grow': <BarChart3 size={12} />,
  'Collaborate': <Share2 size={12} />,
  'Labs': <FlaskConical size={12} />,
  'Help & Community': <LifeBuoy size={12} />,
  'Account': <UserCog size={12} />,
  'Recommended tools': <Wrench size={12} />,
  'Recommended programs': <ShoppingBag size={12} />,
  'Admin': <ShieldCheck size={12} />,
}

// Turn a #RRGGBB section accent into an rgba() wash so every section can render
// as its own colour-coded card (background + border) derived from its accent —
// one source of truth for the header colour AND the card tint.
function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return hex
  const n = parseInt(m[1], 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

// Per-theme CSS variable definitions. Components reference these via
// `style={{ background: 'var(--bg)' }}` so flipping a theme is one state
// change instead of editing every JSX color string.
const DARK_VARS: React.CSSProperties = {
  ['--bg' as string]: '#0E0E11',
  ['--bg-sidebar' as string]: '#0B0B0E',
  ['--surface' as string]: 'rgba(255,255,255,0.03)',
  ['--surface-hover' as string]: 'rgba(255,255,255,0.06)',
  ['--surface-bright' as string]: 'rgba(255,255,255,0.09)',
  ['--surface-selected' as string]: 'rgb(var(--brand-rgb) / 0.10)',
  ['--border' as string]: 'rgba(255,255,255,0.08)',
  ['--border-bright' as string]: 'rgba(255,255,255,0.14)',
  ['--text' as string]: '#F5F5F7',
  ['--text-muted' as string]: 'rgba(255,255,255,0.92)',
  // Body / nav items / most label text. Was 0.55 — too grey, users on
  // dark mode reported eye-strain on the sidebar. Bumped to 0.86 so a
  // resting nav row reads as actual white-ish, with the active state
  // staying accent-violet. Hover still goes to --text (pure white).
  ['--text-soft' as string]: 'rgba(255,255,255,0.86)',
  ['--text-subtle' as string]: 'rgba(255,255,255,0.78)',
  // Section labels (GROW, COLLABORATE…). Was 0.40 — barely visible.
  // Bumped to 0.65 with letter-spacing still in the component to keep
  // the "small caps section header" rhythm.
  ['--text-faint' as string]: 'rgba(255,255,255,0.65)',
  ['--text-dim' as string]: 'rgba(255,255,255,0.50)',
  ['--card-shadow' as string]: 'inset 0 1px 0 rgba(255,255,255,0.04), 0 1px 2px rgba(0,0,0,0.2)',
  ['--kbd-bg' as string]: 'rgba(255,255,255,0.06)',
  ['--hero-opacity' as string]: '0.35',
  ['--nav-active-bg' as string]: 'rgb(var(--brand-rgb) / 0.20)',
  ['--nav-active-text' as string]: '#D4C4FF',
}

const LIGHT_VARS: React.CSSProperties = {
  ['--bg' as string]: '#FAFAF8',
  ['--bg-sidebar' as string]: '#F4F2EE',
  ['--surface' as string]: '#FFFFFF',
  ['--surface-hover' as string]: 'rgba(0,0,0,0.04)',
  ['--surface-bright' as string]: 'rgba(0,0,0,0.06)',
  ['--surface-selected' as string]: 'rgb(var(--brand-rgb) / 0.08)',
  ['--border' as string]: 'rgba(0,0,0,0.10)',
  ['--border-bright' as string]: 'rgba(0,0,0,0.18)',
  ['--text' as string]: '#1D1D1F',
  ['--text-muted' as string]: 'rgba(0,0,0,0.86)',
  // Bumped to match the dark-mode readability calibration (0.82 → 0.78
  // → 0.65). Body / nav rows now look proper black-ink instead of
  // washed out grey.
  ['--text-soft' as string]: 'rgba(0,0,0,0.78)',
  ['--text-subtle' as string]: 'rgba(0,0,0,0.68)',
  ['--text-faint' as string]: 'rgba(0,0,0,0.55)',
  ['--text-dim' as string]: 'rgba(0,0,0,0.40)',
  ['--card-shadow' as string]: '0 1px 3px rgba(0,0,0,0.04), 0 0 0 1px rgba(0,0,0,0.02)',
  ['--kbd-bg' as string]: 'rgba(0,0,0,0.05)',
  ['--hero-opacity' as string]: '0.18',
  ['--nav-active-bg' as string]: 'rgb(var(--brand-rgb) / 0.10)',
  ['--nav-active-text' as string]: 'rgb(var(--brand-rgb))',
}

// THE TEAL POP LOOK (lib/look; Seb, 2026-11-03: "I like A"). A white menu with
// each section in its own colour, a solid teal row for the page you are on,
// cool greys, and orange for "New". The brand colour itself comes from
// globals.css [data-look="teal"], which every violet class follows.
const TEAL_LIGHT_VARS: React.CSSProperties = {
  ['--bg' as string]: '#F2F6F6',
  ['--bg-sidebar' as string]: '#FFFFFF',
  ['--surface' as string]: '#FFFFFF',
  ['--surface-hover' as string]: '#E6F0EF',
  ['--surface-bright' as string]: '#DCE9E8',
  ['--surface-selected' as string]: 'rgba(11,122,110,0.08)',
  ['--border' as string]: '#DCE6E6',
  ['--border-bright' as string]: '#C5D6D6',
  ['--text' as string]: '#0F1E1F',
  ['--text-muted' as string]: 'rgba(15,30,31,0.88)',
  ['--text-soft' as string]: '#2A3B3D',
  ['--text-subtle' as string]: '#3B4E50',
  ['--text-faint' as string]: '#4B5F61',
  ['--text-dim' as string]: '#748A8C',
  ['--card-shadow' as string]: '0 1px 2px rgba(15,42,43,0.05)',
  ['--kbd-bg' as string]: '#EAF1F1',
  ['--hero-opacity' as string]: '0.18',
  ['--nav-active-bg' as string]: '#0B7A6E',
  ['--nav-active-text' as string]: '#FFFFFF',
  ['--topbar-bg' as string]: 'rgba(242,246,246,0.88)',
  ['--hero-bg' as string]: '#0F2A2B',
  ['--hero-border' as string]: 'transparent',
  ['--new-bg' as string]: '#FFEDD5',
  ['--new-text' as string]: '#9A3412',
  // What a Dashboard "Needs you" tile asks: fix something, earn, or tidy up.
  ['--fix' as string]: '#B91C1C',
  ['--fix-bg' as string]: '#FEE2E2',
  ['--earn' as string]: '#15803D',
  ['--earn-bg' as string]: '#DCFCE7',
  ['--tidy' as string]: '#1D4ED8',
  ['--tidy-bg' as string]: '#DBEAFE',
}

const TEAL_DARK_VARS: React.CSSProperties = {
  ['--bg' as string]: '#0B1516',
  ['--bg-sidebar' as string]: '#0E1A1B',
  ['--surface' as string]: 'rgba(255,255,255,0.035)',
  ['--surface-hover' as string]: 'rgba(255,255,255,0.06)',
  ['--surface-bright' as string]: 'rgba(255,255,255,0.09)',
  ['--surface-selected' as string]: 'rgba(45,212,191,0.10)',
  ['--border' as string]: 'rgba(255,255,255,0.08)',
  ['--border-bright' as string]: 'rgba(255,255,255,0.14)',
  ['--text' as string]: '#ECF4F4',
  ['--text-muted' as string]: 'rgba(236,244,244,0.92)',
  ['--text-soft' as string]: 'rgba(236,244,244,0.86)',
  ['--text-subtle' as string]: 'rgba(236,244,244,0.78)',
  ['--text-faint' as string]: 'rgba(236,244,244,0.65)',
  ['--text-dim' as string]: 'rgba(236,244,244,0.50)',
  ['--card-shadow' as string]: 'inset 0 1px 0 rgba(255,255,255,0.04), 0 1px 2px rgba(0,0,0,0.25)',
  ['--kbd-bg' as string]: 'rgba(255,255,255,0.06)',
  ['--hero-opacity' as string]: '0.35',
  ['--nav-active-bg' as string]: '#14B8A6',
  ['--nav-active-text' as string]: '#04201D',
  ['--topbar-bg' as string]: 'rgba(11,21,22,0.86)',
  ['--hero-bg' as string]: '#0F2526',
  ['--hero-border' as string]: 'rgba(45,212,191,0.18)',
  ['--new-bg' as string]: 'rgba(251,146,60,0.16)',
  ['--new-text' as string]: '#FDBA74',
  ['--fix' as string]: '#F87171',
  ['--fix-bg' as string]: 'rgba(248,113,113,0.14)',
  ['--earn' as string]: '#4ADE80',
  ['--earn-bg' as string]: 'rgba(74,222,128,0.14)',
  ['--tidy' as string]: '#60A5FA',
  ['--tidy-bg' as string]: 'rgba(96,165,250,0.14)',
}

// The menu sections the Dashboard lists under "Everything MVP does": the jobs,
// not setup, help, Labs or admin.
const JOB_SECTIONS = ['Find products', 'Make videos', 'Blog', 'Share', 'Work with brands', 'Post videos', 'Social', 'Brand deals']

interface DashboardShellV2Props {
  email?: string
  wpSiteUrl: string | null
  tier: Tier | string
  showBuyingGuides: boolean
  showDeals: boolean
  showBurner: boolean
  /** Content-only ("bring your own theme") user — hide MVP-theme-only nav
   *  items like Customize Blog. Defaults false. */
  contentOnly?: boolean
  /** The look to draw (lib/look): the new one, for every account. The
   *  server hands it over, so the first paint is already right. */
  look?: Look
  /** TRYBE MVP Free (lib/trybe-free): an account with no plan, not a team member.
   *  Every page but TRYBE and its own account pages opens as a locked preview. */
  freeLocks?: boolean
  /** The member's TRYBE MVP Plus plan (lib/trybe-plan-server), read only when freeLocks. */
  trybePlan?: 'month' | 'year' | null
  children: React.ReactNode
}

export default function DashboardShellV2({
  email,
  wpSiteUrl,
  tier,
  showBuyingGuides,
  showDeals,
  showBurner,
  contentOnly = false,
  look = 'classic',
  freeLocks = false,
  trybePlan = null,
  children,
}: DashboardShellV2Props) {
  const pathname = usePathname() || ''
  useEffect(() => { setMobileOpen(false) }, [pathname])
  const router = useRouter()
  const { theme, setTheme } = useTheme()
  const supabase = createBrowserClient()
  const isDark = theme !== 'light' // default to dark when unset
  const teal = look === 'teal'
  // The same look on <html>, so a popup drawn on <body> (outside this shell)
  // matches the page it opened from. Taken off again on the way out.
  useEffect(() => {
    const root = document.documentElement
    if (teal) root.setAttribute('data-look', 'teal')
    else root.removeAttribute('data-look')
    return () => root.removeAttribute('data-look')
  }, [teal])

  // Some pages mutate the query string with raw history.replaceState (e.g.
  // /content switching to the Social-Push/Published tab). That doesn't change
  // `pathname` or fire a router update, so the active-highlight below — which
  // reads window.location.search — would go stale. Bump a counter on those
  // events so isActive recomputes and the right sidebar item lights up.
  const [locTick, setLocTick] = useState(0)
  useEffect(() => {
    const bump = () => setLocTick((t) => t + 1)
    window.addEventListener('popstate', bump)
    window.addEventListener('mvp:locationchange', bump)
    return () => {
      window.removeEventListener('popstate', bump)
      window.removeEventListener('mvp:locationchange', bump)
    }
  }, [])

  // Persist collapsed state across navigations.
  const [collapsed, setCollapsed] = useState(false)
  // PHONES: below md the sidebar is a drawer, opened from the menu button in
  // the top bar and closed by a tap outside or by moving to another page. On a
  // phone it always shows full width, whatever the desktop collapse state.
  const [mobileOpen, setMobileOpen] = useState(false)
  const [isNarrow, setIsNarrow] = useState(false)
  const railCollapsed = collapsed && !isNarrow
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(max-width: 767px)')
    const on = () => setIsNarrow(mq.matches)
    on()
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])
  useEffect(() => {
    try {
      const saved = localStorage.getItem('mvp_shell_collapsed')
      if (saved === '1') setCollapsed(true)
    } catch { /* ignore */ }
  }, [])
  useEffect(() => {
    try { localStorage.setItem('mvp_shell_collapsed', collapsed ? '1' : '0') } catch { /* ignore */ }
  }, [collapsed])

  // EVERY SECTION FOLDS. Each named section (Set up, Create, Research, Admin…)
  // is just its header until clicked open, so the menu is a short list of
  // sections rather than a long scroll of features. Unset, a section is open
  // only while it holds the page you are on; once you open or close one, that
  // choice is kept (this browser).
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({})
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('mvp_nav_sections') || '{}') as Record<string, boolean>
      // The Admin fold predates this and kept its own key.
      if (saved.Admin === undefined && localStorage.getItem('mvp_admin_nav_open') === '1') saved.Admin = true
      setOpenSections(saved)
    } catch { /* ignore */ }
  }, [])
  const toggleSection = (label: string, open: boolean) => {
    setOpenSections((prev) => {
      const next = { ...prev, [label]: open }
      try { localStorage.setItem('mvp_nav_sections', JSON.stringify(next)) } catch { /* ignore */ }
      return next
    })
  }
  // PINS LIVE ON THE DASHBOARD (Seb, 2026-11-08: "I don't think we need the
  // left tab or left area called My Features. That could be gone, and we could
  // have the dashboard have the pinned features instead"). The menu has no My
  // features any more; the classic menu's star pins to the same list, which the
  // Dashboard shows at its top.
  const { favorites, toggle: toggleFavorite, savedTo: favoritesSavedTo } = useNavFavorites()
  const [favoritesNote, setFavoritesNote] = useState<string | null>(null)
  const starFeature = (href: string, label: string, aliases: string[] = []) => {
    const { full } = toggleFavorite(href, aliases)
    setFavoritesNote(full ? `You can pin ${MAX_NAV_FAVORITES}. Unpin one to pin ${label}.` : null)
  }

  const isAdmin = tier === 'admin'

  // Admin "view as tier" — sourced from localStorage. This now re-gates the
  // SIDEBAR itself (not just the badge): previewing as Free Trial shows exactly
  // the nav a real trial user gets, so what's hidden/locked can be trusted. It
  // stays a VISUAL preview — the real account keeps its access and every route
  // still enforces the real tier; this only changes which nav entries render.
  const [viewAs, setViewAs] = useState<Tier>('admin')
  // Which TRYBE-only app the team is previewing, if any (lib/view-as).
  const [viewFrame, setViewFrame] = useState<FramePreview | null>(null)
  useEffect(() => { setViewAs(getViewAsTier() ?? 'admin'); setViewFrame(getViewAsFrame()) }, [])
  const viewValue = viewAsValue(viewAs, viewFrame)
  const pickView = (v: string) => { chooseViewAs(v); window.location.reload() }

  // The tier the SIDEBAR is drawn for: the previewed tier when an admin is
  // "viewing as", the real tier for everyone else. isAdmin deliberately stays on
  // the REAL tier so the admin tools + the view-as dropdown never vanish while
  // previewing (you'd have no way back).
  const effectiveTier: Tier = isAdmin && viewAs !== 'admin' ? viewAs : (tier as Tier)
  // TRYBE's level for the menu row; an admin viewing as Free sees TRYBE MVP Free (lib/trybe-free).
  const trybeAcc = trybeAccess(effectiveTier, { adminPreview: isAdmin })
  // THE TRYBE-ONLY FRAME (lib/trybe-frame; Seb, 2026-12-19): for TRYBE MVP
  // Free and Plus the app is TRYBE, a top bar and no left menu. The team sees
  // it on View as's TRYBE-only app views; members once TRYBE_FRAME_FOR_MEMBERS is on.
  const freeView = TRYBE_FREE_LIVE && (freeLocks || (isAdmin && effectiveTier === 'trial'))
  const trybeFrame = trybeOnlyFrame({ freeView, isAdmin, adminPreview: !!viewFrame })
  // The team's Plus view shows the Plus bar, panel and TRYBE page (lib/trybe-plan plusPreviewAllowances).
  const framePlan: FramePlan = isAdmin ? (viewFrame ?? 'free') : trybePlan ? 'plus' : 'free'
  useEffect(() => {
    if (!trybeFrame) return
    const to = frameHome(pathname)
    if (to) router.replace(to)
  }, [trybeFrame, pathname, router])
  // Unread TRYBE messages on the TRYBE Outreach item (upgrade 4), and the frame's bell.
  const trybeUnread = useTrybeAlerts(canUsePreview('trybe_outreach', effectiveTier) || trybeFrame, pathname)
  // Brands that invited the creator on TRYBE (Seb, 2026-11-30), TRYBE MVP Free and TRYBE MVP Plus too.
  const trybeInvites = useTrybeInvites(trybeAcc === 'full' || trybeAcc === 'free' || trybeAcc === 'paid', pathname)

  // Paid = any non-trial plan (Creator, Studio, Pro, admin). Not a feature
  // gate on its own — used for generic paid-vs-trial UI copy.
  const isPaid = effectiveTier !== 'trial'
  // Feature nav gates come from lib/feature-access.ts so the sidebar and
  // the enforcing routes are described in one place. See that file: the
  // nav is a hint, the route is the law.
  const isPro = canSeeNav('labs', effectiveTier)
  const canUseFinders = canSeeNav('finders', effectiveTier)
  // Server passes showBuyingGuides/showDeals for the REAL tier; recompute from
  // effectiveTier so the preview is accurate. Identical to the props when not
  // previewing (effectiveTier === tier then), so real users are unaffected.
  // Articles (Create → Articles): its own cap, open to Creator/Studio/Pro (+admin).
  // Only 0 (trial, Amazon) is NOT entitled; null (admin, unlimited) and any
  // positive cap ARE. Note: DON'T coalesce null→0 here — that hid it from admin.
  const canUseArticles = TIERS[effectiveTier]?.articlesPerMonth !== 0
  const showBuyingGuidesEff = isAdmin ? canSeeNav('buyingGuides', effectiveTier) : showBuyingGuides
  const showDealsEff = isAdmin ? canSeeNav('deals', effectiveTier) : showDeals
  // The Amazon Influencer section (thumbnails + research + social) is the
  // standalone Amazon tier's home, and is also shared into Studio + Pro.
  //
  // 'trial' is here because the free plan IS the Amazon trial now: an Amazon
  // product, a finished design with their own face on it, downloaded. Hiding the
  // hub from them hid the entire thing the ads are selling, and the trial's
  // limits are enforced by the caps in lib/tier.ts and the Associates-tag
  // qualifier in lib/free-trial.ts, not by the sidebar. Publishing those designs
  // stays paid (trial has no connected socials), so the wall lands when they try
  // to post, holding a finished design.
  // Creator was the only plan shut out of the Amazon hub, including the free
  // trial, which made "upgrade to Creator" a downgrade in visible surface. Every
  // plan sees it now and the ALLOCATION is what differs: Creator's Thumbnail
  // Generator and Research work on their own limits, and Social Influencer is
  // where their zero design allowance is stated plainly with the Amazon plan
  // offered. A tier gate on the door was hiding the reason to walk through it.
  const amazonHubFor = (t: Tier) => (['trial', 'creator', 'amazon', 'studio', 'pro', 'admin'] as string[]).includes(t)

  // Admin-only: count of OPEN support tickets (not yet answered/closed). Drives
  // the red "Support" alert in the topbar so the founder catches new tickets
  // from any page. Polls every 60s; only fetched for admins.
  const [openTickets, setOpenTickets] = useState(0)
  useEffect(() => {
    if (!isAdmin) return
    let cancelled = false
    const load = async () => {
      try {
        const res = await fetch('/api/admin/support-tickets/open-count', { signal: AbortSignal.timeout(20_000) })
        if (!res.ok || cancelled) return
        const d = await res.json()
        if (!cancelled) setOpenTickets(Number(d?.count) || 0)
      } catch { /* transient — interval retries */ }
    }
    load()
    const t = setInterval(load, 60_000)
    return () => { cancelled = true; clearInterval(t) }
  }, [isAdmin])
  const ticketAlert = isAdmin && openTickets > 0

  // Unread brand inquiries — drives the count badge on the "Brand Inquiries"
  // nav item so a creator sees at a glance how many new brand messages are
  // waiting. Cheap head-count query (?count=1); polled every 60s AND refetched
  // on navigation so the badge clears right after they open the inbox (which
  // marks everything read). Runs for every user — the query is owner-scoped and
  // returns 0 fast for anyone who hasn't enabled the feature.
  const [unreadBrand, setUnreadBrand] = useState(0)
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const res = await fetch('/api/brand-inquiries?count=1', { signal: AbortSignal.timeout(20_000) })
        if (!res.ok || cancelled) return
        const d = await res.json()
        if (!cancelled) setUnreadBrand(Number(d?.unread) || 0)
      } catch { /* transient — interval retries */ }
    }
    load()
    const t = setInterval(load, 60_000)
    return () => { cancelled = true; clearInterval(t) }
  }, [pathname])

  // Sidebar brand badge. Every tier has its own square lockup (the art already
  // contains the "MVP Affiliate" wordmark, so it replaces the mark AND title).
  // An admin previewing another tier sees that tier's badge. If art is ever
  // missing for a tier, the shell falls back to the purple "M" + title.
  const badgeTier: Tier | string = isAdmin && viewAs !== 'admin' ? viewAs : tier
  const brandBadge = tierBadge(badgeTier)

  // Amazon plan: see AMAZON_LOCKED_PREFIXES and orderedGroups below.
  const amazonView = effectiveTier === 'amazon'

  // ── Nav definition ────────────────────────────────────────────────────
  // MENU BY JOB (Seb approved the mockup 2026-10-05). The sidebar is grouped by
  // what a creator is trying to do: find a product, make a video, write for the
  // blog, share it, work with brands, set things up, get help. Pages that were
  // one tool spread over several menu rows are ONE row now, and their pages
  // share a tab bar (the `tabs` of a row, drawn above the page by SectionTabs
  // below). Every old address still opens; it just lights up its new row and
  // the right tab. Gates are unchanged: the nav is a hint, the route is the law.
  //
  // onAmazon says what the Amazon plan sees: 'included' rows sit in their job
  // sections, 'inside' rows are reached from within another page (the research
  // finders inside Product research), and everything else is listed once under
  // "More with Pro" instead of a locked row in every section.
  //
  // The menu is drawn for a plan (navFor), so the same rows can be drawn for
  // Pro too: a legacy Creator or Studio member sees every Pro tool, locked
  // (lockProRows below). For the member's own plan every value is the one
  // the shell already worked out above.
  const memberNav = { tier: effectiveTier, showBuyingGuides: showBuyingGuidesEff, showDeals: showDealsEff }
  const navFor = (forTier: Tier): NavGroupDef[] => {
    const effectiveTier = forTier
    const amazonView = forTier === 'amazon'
    const isPro = canSeeNav('labs', forTier)
    const canUseFinders = canSeeNav('finders', forTier)
    const canUseArticles = TIERS[forTier]?.articlesPerMonth !== 0
    const showBuyingGuidesEff = forTier === memberNav.tier ? memberNav.showBuyingGuides : canSeeNav('buyingGuides', forTier)
    const showDealsEff = forTier === memberNav.tier ? memberNav.showDeals : canSeeNav('deals', forTier)
    const canAmazonHub = amazonHubFor(forTier)
    return [
    // Headerless top item.
    {
      label: '',
      items: [
        { href: '/dashboard', icon: <Home size={15} />, label: 'Dashboard', onAmazon: 'included' },
      ],
    },
    {
      label: 'Find products',
      items: [
        // AMZ Research (the whole catalog + Creator Connections) and the Amazon
        // hub's Research are one job. The Amazon plan opens straight on its own.
        {
          href: amazonView ? '/amazon/research' : '/amz-finder', icon: <PackageSearch size={15} />, label: 'Product research', onAmazon: 'included',
          tabs: [
            { href: '/amz-finder', icon: null, label: 'Catalog search', gate: !amazonView },
            { href: '/amazon/research', icon: null, label: 'Amazon research', gate: canAmazonHub },
          ],
        },
        { href: '/deal-radar', icon: <Radar size={15} />, label: 'Deal Radar', gate: canBrowseDealRadar(effectiveTier), onAmazon: 'inside' },
        // Browse, join, save and the pay table are one Creator Connections tool.
        {
          href: '/cc-campaigns', icon: <BadgePercent size={15} />, label: 'CC campaigns', gate: canBrowseDealRadar(effectiveTier), onAmazon: 'inside',
          tabs: [
            { href: '/cc-campaigns', icon: null, label: 'All CC campaigns' },
            { href: '/joined-campaigns', icon: null, label: 'Joined' },
            { href: '/saved-campaigns', icon: null, label: 'Saved' },
            { href: '/epc-library', icon: null, label: "Amazon's EPC" },
            { href: '/cc-reconnect', icon: null, label: 'Reconnect with brands', gate: canUsePreview('cc_reconnect', effectiveTier) },
          ],
        },
        // The networks beyond Amazon. Each page is still gated by the member's
        // own key (Levanta, PartnerBoost, Wayward) or by plan (LTK).
        {
          href: '/levanta', icon: <Store size={15} />, label: 'Partner programs',
          tabs: [
            { href: '/levanta', icon: null, label: 'Levanta' },
            { href: '/partnerboost', icon: null, label: 'PartnerBoost and Walmart' },
            { href: '/wayward', icon: null, label: 'Wayward' },
            { href: '/ltk', icon: null, label: 'LTK', gate: canUseFinders },
          ],
        },
        { href: '/idea-lists', icon: <ShoppingBag size={15} />, label: 'Idea lists', gate: canUseFinders },
        // TRYBE Outreach: find TRYBE brands that fit, write each a first message
        // in the creator's words, SCOUT sends them. Open to Pro (Seb,
        // 2026-10-08: "unlock TRYBE for pro users and drop it inside of FIND
        // PRODUCTS").
        // The Amazon plan sees it too, as a preview: Find brands to browse.
        { href: '/trybe', icon: <Handshake size={15} />, label: 'TRYBE', gate: trybeAcc !== 'none', badge: trybeBadge(trybeUnread, trybeInvites.invites, trybeInvites.due) ?? (trybeAcc === 'preview' ? 'Preview' : trybeAcc === 'free' ? 'Free' : 'New') },
      ],
    },
    {
      label: 'Make videos',
      items: [
        // Drop: finished videos in, each one sent everywhere it belongs. On
        // its own switch (lib/labs-preview drop) rather than in Labs, so the
        // day it opens to Pro is one word there, and the sidebar, the page,
        // the API, What's new and the sales page card all follow it.
        { href: '/drop', icon: <UploadCloud size={15} />, label: 'Drop', gate: canUsePreview('drop', effectiveTier), badge: 'New' },
        // Video Kits: the MVP Horizontal Video Kit for YouTube and Amazon
        // reviews, with the vertical MVP Video Kit for TRYBE, edited with Claude
        // Code on the member's own computer (Seb, 2026-12-20: "have this
        // available to any paying MVP Pro affiliate"; lib/video-kit).
        { href: '/video-kit', icon: <Clapperboard size={15} />, label: 'Video Kits', gate: horizontalKitFor(effectiveTier), badge: 'New' },
        // Review editor: a review take and a B-roll take in, a finished video
        // out, worked through in the background. Left Labs for Pro 2026-11-03
        // (Seb: "open to pro"); on its own switch (lib/labs-preview review_edit),
        // which the page and every route ask too.
        { href: '/review-editor', icon: <Clapperboard size={15} />, label: 'Review Editor', gate: canUsePreview('review_edit', effectiveTier), badge: 'New' },
        // Dead Space: a talking head in, every mistake, retake and pause out
        // (Seb, 2026-11-29). Labs first (lib/labs-preview dead_space), which the page asks too.
        { href: '/dead-space', icon: <Scissors size={15} />, label: 'Dead Space', gate: canUsePreview('dead_space', effectiveTier), badge: 'Labs' },
        // Video Scripts: any product (a TikTok Shop or Amazon link, a page, a
        // screenshot) into five short scripts, scene by scene, by the same
        // agent as TRYBE's Brand scripts. Left Labs for Pro 2026-11-06 (Seb:
        // "open video script to members"); on its own switch
        // (lib/labs-preview product_scripts), which the page and route ask too.
        { href: '/video-scripts', icon: <Wand2 size={15} />, label: 'Video Scripts', gate: canUsePreview('product_scripts', effectiveTier), badge: 'New' },
        // The Amazon plan has its six video additions since 2026-10-05 (Seb):
        // one YouTube channel and Co-Pilot, Bulk Amazon upload, Clip Factory
        // with its own allowance, YouTube comments and Amazon Live.
        { href: '/co-pilot', icon: <Youtube size={15} />, label: 'YouTube Co-Pilot', onAmazon: 'included' },
        { href: '/amazon/thumbnails', icon: <Sparkles size={15} />, label: 'Thumbnails', gate: canAmazonHub, onAmazon: 'included' },
        { href: '/script', icon: <PenLine size={15} />, label: 'Scriptwriter' },
        // Pro, and the Amazon plan with its own allowance (lib/amazon-plan).
        { href: '/clip-factory', icon: <Scissors size={15} />, label: 'Clip Factory', gate: hasVideoTools(effectiveTier), onAmazon: 'included' },
        // Was Liftoff: up to ten videos to YouTube and every chosen Amazon
        // country from one press. Pro and the Amazon plan.
        { href: '/liftoff', icon: <Rocket size={15} />, label: 'Bulk Amazon upload', gate: hasVideoTools(effectiveTier), badge: 'New', onAmazon: 'included' },
        // Before the show and after it.
        {
          href: '/amazon-live', icon: <Radio size={15} />, label: 'Amazon Live', badge: 'New', onAmazon: 'included',
          gate: canUsePreview('amazon_live', effectiveTier),
          tabs: [
            { href: '/amazon-live', icon: null, label: 'Prep', gate: canUsePreview('amazon_live', effectiveTier) },
            { href: '/live-followup', icon: null, label: 'Follow-up', gate: canUsePreview('live_followup', effectiveTier) },
          ],
        },
      ],
    },
    {
      label: 'Blog',
      items: [
        { href: '/content', icon: <Library size={15} />, label: 'Blog posts' },
        {
          href: '/comparison', icon: <Scale size={15} />, label: 'Comparisons and guides',
          tabs: [
            { href: '/comparison', icon: null, label: 'Comparisons' },
            { href: '/buying-guides', icon: null, label: 'Buying guides', gate: showBuyingGuidesEff },
          ],
        },
        { href: '/articles', icon: <Newspaper size={15} />, label: 'Articles', gate: canUseArticles },
        // Deal posts whose sale is over become lasting reviews at the same address.
        { href: '/ended-deals', icon: <Wand2 size={15} />, label: 'Ended deals', gate: previewOpenToPro('deal_aftercare') ? isPro : isAdmin, badge: 'New' },
        { href: '/seo', icon: <TrendingUp size={15} />, label: 'SEO and indexing' },
        // AdSense injection works on BYO-theme sites too, so shown to everyone.
        { href: '/ads', icon: <Megaphone size={15} />, label: 'Ads' },
        // Drives the MVP theme, so useless for content-only ("bring your own
        // theme") sites.
        { href: '/customize', icon: <Brush size={15} />, label: 'Blog design', gate: !contentOnly },
        // Retired for members 2026-10-05 (lib/feature-flags NEWSLETTER_FOR_MEMBERS);
        // admin keeps it, and the page tells anyone else it has been retired.
        { href: '/newsletter', icon: <Mail size={15} />, label: 'Newsletter', gate: NEWSLETTER_FOR_MEMBERS || effectiveTier === 'admin' },
      ],
    },
    {
      label: 'Share',
      items: [
        // The "Published Posts & Social Push" tab of /content.
        { href: '/content?tab=posts', icon: <Send size={15} />, label: 'Social Push', alsoActiveOn: ['/content?tab=scheduled'] },
        // ONE DEALS HUB, NEAR THE TOP OF SHARE (Seb, 2026-10-19: "We only need
        // one. I don't need it in the labs. I need deals hub under share"). Its
        // page holds the file import too; the separate Labs link is gone.
        { href: '/deals', icon: <BadgePercent size={15} />, label: 'Deals Hub', gate: showDealsEff, badge: DEALS_HUB_PAUSED ? 'Seasonal' : 'Live' },
        // Was Social Influencer: pins, Instagram posts and stories for a product.
        { href: '/amazon/social', icon: <Share2 size={15} />, label: 'Social designs', gate: canAmazonHub, onAmazon: 'included' },
        { href: '/social-launch-kit', icon: <Rocket size={15} />, label: 'Social Launch Kit', gate: canUseFinders, onAmazon: 'included' },
        { href: '/meta', icon: <Users size={15} />, label: 'Meta Hub', gate: previewOpenToPro('facebook_setup') ? isPro : isAdmin, badge: 'New' },
        // Group Post Queue: Sponsored Products and Amazon videos in a batch, Group
        // first with the link (SCOUT fills it), then a Page post linking to it.
        // Live for Pro 2026-10-16, beside Meta Hub (lib/labs-preview group_queue).
        { href: '/group-queue', icon: <ListChecks size={15} />, label: 'Group Post Queue', gate: previewOpenToPro('group_queue') ? isPro : isAdmin, badge: 'New' },
        // Was Pulse: which hashtags actually earn reach, from your posts and
        // pooled across MVP per niche. Admin only since 2026-10-20 (Seb: "I
        // don't think users would ever need this"): captions use it anyway.
        { href: '/pulse', icon: <Activity size={15} />, label: 'Hashtag insights', gate: isAdmin },
        // IN SHARE, NOT MAKE VIDEOS (Seb, 2026-11-08: "Instagram auto DM
        // probably fits more into share. YouTube comments as well ... It has
        // nothing to do with make video"): both work on what is already posted.
        // Pinned Comments and Encore (on sale comments) both write the comment
        // under the creator's own videos; Encore edits the pinned one.
        {
          href: '/first-comments', icon: <Pin size={15} />, label: 'YouTube comments', badge: 'New', onAmazon: 'included',
          gate: canUsePreview('first_comment', effectiveTier) || canUsePreview('on_sale', effectiveTier),
          tabs: [
            { href: '/first-comments', icon: null, label: 'Pinned comments', gate: canUsePreview('first_comment', effectiveTier) },
            { href: '/encore', icon: null, label: 'On sale comments', gate: canUsePreview('on_sale', effectiveTier) },
          ],
        },
        // INSTAGRAM AUTO-DM, out of Labs (Seb, 2026-10-23, the day Meta approved
        // the messaging permissions: "let's open to users"). Every plan that
        // posts to Instagram (lib/ig-dm-access).
        { href: '/instagram-dm', icon: <MessageCircle size={15} />, label: 'Instagram Auto-DM', gate: canUseIgDm(effectiveTier), badge: 'New' },
        { href: '/link-in-bio', icon: <Link2 size={15} />, label: 'Link in Bio', gate: canSeeNav('dealRadar', effectiveTier), onAmazon: 'included' },
        // The Amazon plan includes Passport (lib/feature-access NAV_ACCESS.passport).
        { href: '/passport', icon: <Globe size={15} />, label: 'Passport links', gate: canUsePassport(effectiveTier), onAmazon: 'included' },
      ],
    },
    {
      label: 'Work with brands',
      items: [
        // Was Brand Deals: it writes and sends pitch emails.
        { href: '/collaborations', icon: <Handshake size={15} />, label: 'Brand pitches', onAmazon: 'included' },
        // Inbound messages, the timeline of every brand, and the recap to send them.
        {
          href: '/brand-inquiries', icon: <Inbox size={15} />, label: 'Brand inbox', badge: unreadBrand > 0 ? unreadBrand : undefined, onAmazon: 'included',
          tabs: [
            { href: '/brand-inquiries', icon: null, label: 'Inquiries', badge: unreadBrand > 0 ? unreadBrand : undefined },
            { href: '/brand-hub', icon: null, label: 'History' },
            { href: '/brand-recap', icon: null, label: 'Recap', gate: previewOpenToPro('brand_recap') ? isPro : isAdmin },
          ],
        },
      ],
    },
    {
      label: 'Your setup',
      items: [
        // Everything MVP posts to or reads from. The Amazon plan connects its
        // social networks inside Social designs (see AMAZON_LOCKED_PREFIXES)
        // and its one YouTube channel here.
        {
          href: amazonView ? '/connect-youtube' : '/setup', icon: <Plug size={15} />, label: 'Connections', onAmazon: 'included',
          tabs: [
            { href: '/setup', icon: null, label: 'Blog', gate: !amazonView },
            { href: '/connect-youtube', icon: null, label: 'YouTube' },
            { href: '/connect-socials', icon: null, label: 'Socials', gate: !amazonView },
            { href: '/external-integrations', icon: null, label: 'Other tools', gate: canUseFinders && !amazonView },
          ],
        },
        {
          href: '/brand', icon: <Palette size={15} />, label: 'Brand and voice', onAmazon: 'included',
          tabs: [
            { href: '/brand', icon: null, label: 'Brand profile' },
            { href: '/learn', icon: null, label: 'Writing voice', gate: !amazonView },
          ],
        },
        { href: '/photobooth', icon: <UserSquare size={15} />, label: 'Face models', onAmazon: 'included' },
        { href: '/agency', icon: <Users size={15} />, label: 'Team' },
        {
          href: '/billing', icon: <CreditCard size={15} />, label: 'Plan and usage', onAmazon: 'included',
          tabs: [
            { href: '/billing', icon: null, label: 'Plan and billing' },
            { href: '/usage', icon: null, label: 'Usage' },
          ],
        },
      ],
    },
    // LABS: ADMIN ONLY (Seb, 2026-10-02: "make Labs invisible to everyone
    // except me"). Every item here is gated isAdmin, and each page and route
    // refuses non-admins on its own. A feature leaves Labs to reach Pro.
    {
      label: 'Labs',
      items: [
        // AMZ Storefront: SCOUT-synced Amazon earnings + full-catalog analytics,
        // here while the full-year + full-storefront sync is finished.
        { href: '/storefront', icon: <BarChart3 size={15} />, label: 'AMZ Storefront', gate: isAdmin },
        // Admin only while in Labs (lib/labs-preview earnings).
        { href: '/earnings', icon: <TrendingUp size={15} />, label: 'Amazon Earnings', gate: isAdmin },
        // YouTube vs Amazon (Seb, 2026-11-11): every YouTube upload checked
        // against the Amazon storefront's videos by product. Admin while tested.
        { href: '/youtube-amazon', icon: <ListChecks size={15} />, label: 'YouTube vs Amazon', gate: isAdmin, badge: 'New' },
        // Brand Radar: storefront + TikTok ingestion into the brands a creator
        // has worked with. Ships dark until a provider token is set.
        { href: '/brand-radar', icon: <Radar size={15} />, label: 'Brand Radar', gate: isAdmin },
        // TikTok Shop: add a TikTok Shop product by pasting its link. Reads and
        // lists products; it does not yet make a post from one.
        { href: '/tiktok-shop', icon: <ShoppingBag size={15} />, label: 'TikTok Shop', gate: isAdmin, badge: 'New' },
        // Plan this video: a joined Creator Connections campaign turned into a
        // filming plan. Admin only while it is tested (lib/labs-preview video_plan).
        { href: '/plan-video', icon: <ClipboardList size={15} />, label: 'Plan This Video', gate: isAdmin, badge: 'New' },
      ],
    },
    {
      label: 'Help',
      items: [
        // Was MVP Help Desk: the assistant that answers questions about MVP.
        { href: '/assistant', icon: <Bot size={15} />, label: 'Ask MVP', onAmazon: 'included' },
        {
          href: '/tutorials', icon: <BookOpen size={15} />, label: 'Tutorials and support', onAmazon: 'included',
          tabs: [
            { href: '/tutorials', icon: null, label: 'Tutorials' },
            { href: '/support', icon: null, label: 'Contact support' },
            { href: '/community', icon: null, label: 'Community' },
          ],
        },
      ],
    },
    // Admin-only block. Only added to NAV_GROUPS when isAdmin so
    // non-admins never see these entries. Daily drivers up top.
    ...(isAdmin ? [{
      label: 'Admin',
      items: [
        { href: '/admin/users', icon: <UserCog size={15} />, label: 'Users (admin)' },
        { href: '/admin/support-tickets', icon: <LifeBuoy size={15} />, label: 'Support tickets' },
        { href: '/admin/failures', icon: <AlertTriangle size={15} />, label: 'Failures' },
        { href: '/admin/cron', icon: <Activity size={15} />, label: 'Cron health' },
        { href: '/admin/costs', icon: <DollarSign size={15} />, label: 'AI Cost (admin)' },
        { href: '/admin/subscriptions', icon: <CreditCard size={15} />, label: 'Duplicate Subs (admin)' },
        { href: '/admin/refunds', icon: <CreditCard size={15} />, label: 'Refunds (admin)' },
        { href: '/admin/cancellations', icon: <CreditCard size={15} />, label: 'Why members cancel' },
        { href: '/admin/blog-quality', icon: <Activity size={15} />, label: 'Blog Quality' },
        { href: '/admin/hotlinked', icon: <ImageOff size={15} />, label: 'Hot-linked posts' },
        { href: '/admin/link-reports', icon: <ShieldCheck size={15} />, label: 'Link reports (mvpl.ink)' },
        { href: '/admin/template-performance', icon: <BarChart3 size={15} />, label: 'Template Performance' },
        { href: '/admin/designer-text', icon: <Wand2 size={15} />, label: 'Designer Text Playground' },
        { href: '/admin/announcement', icon: <Newspaper size={15} />, label: 'News banner (admin)' },
        { href: '/admin/broadcast', icon: <Megaphone size={15} />, label: 'Broadcast email (admin)' },
        { href: '/admin/audio-tracks', icon: <Globe size={15} />, label: 'YouTube audio tracks' },
        { href: '/admin/youtube-cookies', icon: <ShieldCheck size={15} />, label: 'YouTube cookies (downloader)' },
        { href: '/admin/scout-quiet', icon: <ShieldCheck size={15} />, label: 'SCOUT out of sight (try)' },
        { href: '/admin/encrypt-secrets', icon: <ShieldCheck size={15} />, label: 'Encrypt Secrets' },
        { href: '/admin/cc-import', icon: <Database size={15} />, label: 'CC Catalog Import' },
        // Dormant with the Video Builder, the team included (lib/video-editing;
        // overnight audit, 2026-12-20).
        ...(VIDEO_EDITING_OFF ? [] : [{ href: '/admin/music-beds', icon: <Clapperboard size={15} />, label: 'Music beds (Video Builder test)' }]),
      ],
    }] : []),
    ]
  }

  // EVERY PRO TOOL, LOCKED, FOR THE LEGACY PLANS (Seb, 2026-11-08: "the legacy
  // people that are on the creator or studio tier ... should be able to see
  // everything ... that the full membership offers, but without having access
  // to it ... If they click on something ... they get asked to upgrade"). The
  // rows Pro opens and their plan does not are listed where Pro has them, with
  // a lock, and open the Pro upgrade panel (proLocked below). Labs and Admin
  // are staff rows, never offered.
  // TRYBE MVP FREE (Seb, 2026-11-20): an account with no plan sees every row, and
  // everything but TRYBE and its own account pages is locked, a preview with
  // the way to Pro. An admin viewing as Free sees the same.
  const legacyView = seesProLocked(effectiveTier) || freeView
  // THE MENU REDRAWN (lib/menu-areas, labs-preview menu_v2): the same rows,
  // gates and tabs, one job per area.
  // Every account on every plan once open (Seb, 2026-11-09: "turn it on for everyone").
  const menuV2 = previewOpenToPro('menu_v2') || canUsePreview('menu_v2', effectiveTier)
  const proRows: NavGroupDef[] = legacyView ? lockProRows<NavItemDef, NavGroupDef>(navFor(effectiveTier), navFor('pro')) : navFor(effectiveTier)
  const builtNav: NavGroupDef[] = freeView ? lockAllBut<NavItemDef, NavGroupDef>(proRows, freeOpenPath) : proRows
  const NAV_GROUPS: NavGroupDef[] = menuV2 ? regroupMenu<NavItemDef, NavGroupDef>(builtNav) : builtNav
  // A page outside the menu is locked on Free too, never opened by its address.
  const proLocked = freeView
    ? (freeOpenPath(pathname) ? undefined : lockedPageAt(NAV_GROUPS, pathname) ?? { href: pathname, label: 'This page', rowHref: pathname })
    : legacyView ? lockedPageAt(NAV_GROUPS, pathname) : undefined

  // Walled garden (2026-08-13): an Amazon Influencer opening anything outside
  // their plan (blog / YouTube / SEO / blog-tools) gets the upgrade
  // panel instead of the page. Denylist of PATH PREFIXES rather than an
  // allowlist, so account/billing/admin/support + every Amazon and shared
  // research-deal tool stay reachable by default (locking billing would trap the
  // user off the upgrade flow). Gated in the shell so it covers the sidebar
  // click, a dashboard card, and a pasted deep link from one place.
  const AMAZON_LOCKED_PREFIXES: { prefix: string; label: string; redirect?: { href: string; cta: string; body: string } }[] = [
    // Connect Socials isn't an upgrade for Amazon — they connect their approved
    // networks (Facebook, Pinterest, Instagram) from Social Influencer, so point
    // them there instead of showing the generic upsell.
    { prefix: '/connect-socials', label: 'Connect your socials', redirect: { href: '/amazon/social', cta: 'Go to Social designs', body: 'On the Amazon plan you connect your approved networks (Facebook, Pinterest and Instagram) right inside Social designs, where you also publish your designs. Connect them there in one place.' } },
    { prefix: '/setup', label: 'Blog connection' },
    { prefix: '/learn', label: 'Writing voice' },
    { prefix: '/customize', label: 'Blog design' },
    { prefix: '/content', label: 'Blog posts' },
    { prefix: '/comparison', label: 'Comparisons' },
    { prefix: '/buying-guides', label: 'Buying Guides' },
    { prefix: '/idea-lists', label: 'Idea lists' },
    { prefix: '/deals', label: 'Deals Hub' },
    { prefix: '/script', label: 'Scriptwriter' },
    // While the member newsletter is retired there is nothing to upgrade to,
    // so the page shows its retired notice instead of an upsell.
    ...(NEWSLETTER_FOR_MEMBERS ? [{ prefix: '/newsletter', label: 'Newsletter' }] : []),
    { prefix: '/ads', label: 'Ads' },
    { prefix: '/seo', label: 'SEO and indexing' },
    { prefix: '/pulse', label: 'Hashtag insights' },
    { prefix: '/tools', label: 'Blog Tools' },
    // Partner-network finders are Creator/Studio/Pro only (the Amazon plan is
    // Amazon-only, and these publish to a WordPress blog the plan doesn't have).
    // External Integrations only holds these finders' API keys, so it locks too.
    { prefix: '/levanta', label: 'Levanta' },
    { prefix: '/partnerboost', label: 'PartnerBoost and Walmart' },
    { prefix: '/wayward', label: 'Wayward' },
    { prefix: '/external-integrations', label: 'Other tools' },
  ]
  const amazonLocked = amazonView
    ? AMAZON_LOCKED_PREFIXES.find((l) => pathname === l.prefix || pathname.startsWith(`${l.prefix}/`) || pathname.startsWith(`${l.prefix}?`))
    : undefined
  // Amazon view: the job sections keep only what the plan includes, and every
  // other row is listed once under "More with Pro", above Labs and Admin (the
  // walled garden above shows the upgrade panel when one is opened). Rows the
  // plan reaches from inside another page ('inside') are not listed twice.
  const orderedGroups: NavGroupDef[] = (() => {
    if (!amazonView) return NAV_GROUPS
    const more: NavItemDef[] = []
    const jobs: NavGroupDef[] = []
    const staff: NavGroupDef[] = []
    for (const g of NAV_GROUPS) {
      if (g.label === 'Labs' || g.label === 'Admin') { staff.push(g); continue }
      for (const it of g.items) if (!it.onAmazon && it.gate !== false) more.push(it)
      const keep = g.items.filter((it) => it.onAmazon === 'included')
      if (keep.length) jobs.push({ ...g, items: keep })
    }
    return [...jobs, { label: 'More with Pro', items: more }, ...staff]
  })()


  // ── Active-route detection. Match by prefix so a child route still
  // highlights its parent (e.g. /admin/users/123 lights /admin/users).
  const isActive = useCallback((href: string) => {
    // Special case: /setup?tab=integrations vs /setup vs
    // /setup?tab=integrations#social-platforms — all three target /setup
    // but should highlight independently. Splitting on '#' first then '?'
    // lets us match against pathname + ?tab + #hash separately so the
    // sidebar correctly disambiguates "Integrations" from
    // "Connect Socials" (same tab, different hash anchor).
    if (href.includes('?') || href.includes('#')) {
      // Split hash off first so the query parser doesn't pick it up.
      const [pathAndQuery, hashTarget] = href.split('#')
      const [path, query] = pathAndQuery.split('?')
      const tabKey = query ? new URLSearchParams(query).get('tab') : null
      if (typeof window !== 'undefined') {
        if (pathname !== path) return false
        const currentTab = new URLSearchParams(window.location.search).get('tab')
        const currentHash = window.location.hash.slice(1)
        if (tabKey !== null && currentTab !== tabKey) return false
        if (hashTarget) {
          // Entries with a hash only highlight when that hash is in the
          // URL. Entries WITHOUT a hash should NOT highlight when a hash
          // entry is the active one — otherwise both light up.
          return currentHash === hashTarget
        }
        return !currentHash
      }
      return false
    }
    if (href === '/dashboard') return pathname === '/dashboard'
    if (href === '/setup') {
      if (pathname !== '/setup') return false
      if (typeof window !== 'undefined') {
        const currentTab = new URLSearchParams(window.location.search).get('tab')
        return currentTab !== 'integrations'
      }
      return true
    }
    // Blog posts (/content) vs Social Push (/content?tab=posts and its
    // scheduled queue): don't light the base item on Social Push's tabs.
    if (href === '/content') {
      if (pathname !== '/content') return false
      if (typeof window !== 'undefined') {
        const tab = new URLSearchParams(window.location.search).get('tab')
        return tab !== 'posts' && tab !== 'scheduled'
      }
      return true
    }
    return pathname === href || pathname.startsWith(`${href}/`)
    // locTick: force recompute when a page mutates ?tab via replaceState.
  }, [pathname, locTick])

  // A merged row (CC campaigns, Connections...) is lit on any of its tabs.
  const itemActive = useCallback(
    (item: NavItemDef) => isActive(item.href) || (item.tabs ?? []).some((t) => t.gate !== false && isActive(t.href))
      || (item.alsoActiveOn ?? []).some(isActive),
    [isActive],
  )
  // The row whose tab bar this page wears: one of its open tabs is this page
  // and it has at least two. Drawn above the page by SectionTabs.
  const tabbedItem = orderedGroups
    .flatMap((g) => g.items)
    .find((it) => it.gate !== false && (it.tabs ?? []).filter((t) => t.gate !== false).length > 1
      && (it.tabs ?? []).some((t) => t.gate !== false && isActive(t.href)))

  // The job sections as this member sees them, for the Dashboard's list of
  // everything MVP does (components/layout/shell-nav-context).
  const jobGroups: ShellNavGroup[] = orderedGroups
    .filter((g) => JOB_SECTIONS.includes(g.label))
    .map((g) => {
      const palette = SECTION_ACCENTS[g.label]
      const color = palette ? (isDark ? palette.dark : palette.light) : '#64748B'
      return {
        label: g.label,
        color,
        tint: hexToRgba(color, isDark ? 0.14 : 0.10),
        items: g.items
          .filter((it) => it.gate !== false && !it.external)
          .map((it) => ({ href: it.href, label: it.label, badge: it.badge, icon: it.icon, aliases: (it.tabs ?? []).map((t) => t.href).filter((h) => h !== it.href), locked: it.locked })),
      }
    })
    .filter((g) => g.items.length > 0)

  // ── MAIN AREAS ON THE LEFT, PAGES INSIDE (lib/labs-preview section_nav;
  // Seb, 2026-11-08: "Could this be just the ones that you see on the left?
  // ... if I click on find products, it would bring me to a page where inside
  // that page, I would have the different sub pages ... Tribe should be its
  // own kind of main menu"). The same menu, drawn as its areas: each opens
  // /area/<area> with its tools, and every page of an area wears a strip of its
  // sister pages (SectionStrip). TRYBE comes out of Find products to stand on
  // its own, and opens straight away, like the Dashboard.
  // Every account on every plan once open (Seb, 2026-11-08: "turn it on for everyone").
  const sectionNav = previewOpenToPro('section_nav') || canUsePreview('section_nav', effectiveTier)
  const slugOf = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  const navSections: Array<ShellSection & { rows: NavItemDef[] }> = (() => {
    const out: Array<ShellSection & { rows: NavItemDef[] }> = []
    const toItem = (it: NavItemDef) => ({ href: it.href, label: it.label, badge: it.badge, icon: it.icon, aliases: (it.tabs ?? []).map((t) => t.href).filter((h) => h !== it.href), locked: it.locked })
    for (const g of orderedGroups) {
      const rows = g.items.filter((it) => it.gate !== false && !it.external)
      if (!g.label) { for (const it of rows) out.push({ label: it.label, slug: slugOf(it.label), href: it.href, icon: it.icon, direct: true, items: [toItem(it)], rows: [it] }); continue }
      const palette = SECTION_ACCENTS[g.label]
      const color = g.accent ?? (palette ? (isDark ? palette.dark : palette.light) : undefined)
      const tint = color ? hexToRgba(color, isDark ? 0.14 : 0.10) : undefined
      const icon = g.icon ?? SECTION_ICONS[g.label]
      const trybe = rows.find((it) => it.href === '/trybe')
      const rest = trybe ? rows.filter((it) => it !== trybe) : rows
      // Pins are on the Dashboard, not in an area of their own.
      if (rest.length) out.push({ label: g.label, slug: slugOf(g.label), href: `/area/${slugOf(g.label)}`, color, tint, icon, direct: false, items: rest.map(toItem), rows: rest })
      if (trybe) out.push({ label: 'TRYBE', slug: 'trybe', href: '/trybe', color, tint, icon: trybe.icon, direct: true, items: [toItem(trybe)], rows: [trybe] })
    }
    // The redrawn menu puts TRYBE right under the Dashboard: the page members
    // use most (Seb, 2026-11-08: "Tribe is the one place where people are
    // going to be using MVP the most").
    if (menuV2) {
      const at = out.findIndex((s2) => s2.slug === 'trybe')
      if (at > 0) { const [t] = out.splice(at, 1); const dash = out.findIndex((s2) => s2.direct && s2.href === '/dashboard'); out.splice(dash + 1, 0, t) }
    }
    return out
  })()
  // The area the page you are on belongs to.
  const activeSection = navSections.find((s2) => !s2.direct && (pathname === s2.href || s2.rows.some((it) => itemActive(it))))
  const sectionLit = (s2: (typeof navSections)[number]) => pathname === s2.href || (s2.direct ? s2.rows.some((it) => itemActive(it)) : s2 === activeSection)
  const sectionBadge = (s2: (typeof navSections)[number]) => { const n = s2.rows.reduce((t, it) => t + (typeof it.badge === 'number' ? it.badge : 0), 0); return n > 0 ? n : undefined }

  // The row the page you are on belongs to, for the new look's page header.
  const activeNav: ShellActive = (() => {
    for (const g of orderedGroups) for (const it of g.items) {
      if (it.gate === false || !itemActive(it)) continue
      const palette = g.label ? SECTION_ACCENTS[g.label] : undefined
      const color = palette ? (isDark ? palette.dark : palette.light) : undefined
      return { section: g.label || null, color, tint: color ? hexToRgba(color, isDark ? 0.14 : 0.10) : undefined, label: it.label, icon: it.icon }
    }
    return null
  })()

  async function handleLogout() {
    await supabase.auth.signOut()
    router.push('/login')
  }

  const userInitial = (email || 'U').slice(0, 1).toUpperCase()
  const wpHostname = wpSiteUrl ? wpSiteUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '').slice(0, 24) : null

  return (
    <ShellLookContext.Provider value={look}>
    <ShellNavContext.Provider value={jobGroups}>
    <ShellSectionsContext.Provider value={navSections}>
    <ShellActiveContext.Provider value={activeNav}>
    {/* TOURS (components/tour/TourHost; Seb, 2026-12-04): the tour of MVP from
        the menu, and each page's own tour, never on a locked preview. */}
    <TourHost off={!!amazonLocked || !!proLocked}>
    <div
      data-look={teal ? 'teal' : undefined}
      style={{
        ...(teal ? (isDark ? TEAL_DARK_VARS : TEAL_LIGHT_VARS) : (isDark ? DARK_VARS : LIGHT_VARS)),
        backgroundColor: 'var(--bg)',
        color: 'var(--text)',
      }}
      // The new look takes its fonts from globals.css [data-look="teal"].
      className={cn('min-h-screen flex', !teal && 'font-[Inter,system-ui,sans-serif]')}
    >
      {/* ── Sidebar (none in the TRYBE-only frame) ──────────────────────── */}
      {!trybeFrame && <>
      {mobileOpen && (
        <div className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={() => setMobileOpen(false)} aria-hidden="true" />
      )}
      <aside
        className={`${railCollapsed ? 'md:w-[68px]' : 'md:w-[264px]'} w-[280px] flex-shrink-0 border-r flex flex-col transition-[width,transform] duration-200 fixed md:sticky top-0 left-0 z-40 h-dvh md:h-screen ${mobileOpen ? 'translate-x-0' : '-translate-x-full'} md:translate-x-0`}
        style={{ backgroundColor: 'var(--bg-sidebar)', borderColor: 'var(--border)' }}
      >
        {/* Brand + collapse toggle. Each tier shows its own square badge — the
            artwork already contains the "MVP Affiliate" wordmark, so it stands
            in for BOTH the mark and the title. The purple "M" + title branch is
            a fallback for any tier whose art is missing. */}
        {teal ? (
          // The new look's mark: a teal square and the name, small, so the menu
          // starts right under it. The plan is said under the email at the foot.
          <div className={cn('flex items-center', railCollapsed ? 'justify-center px-3 pt-5 pb-3' : 'justify-between px-4 pt-5 pb-4')}>
            <Link href="/dashboard" className="flex items-center gap-2.5" title="MVP Affiliate">
              <span
                className="w-9 h-9 rounded-[10px] flex items-center justify-center text-white text-[15px] font-extrabold flex-shrink-0"
                style={{ background: 'var(--accent)', fontFamily: 'var(--font-sora), sans-serif' }}
              >
                M
              </span>
              {!railCollapsed && (
                <span className="text-[19px] font-extrabold tracking-tight leading-none" style={{ color: 'var(--text)', fontFamily: 'var(--font-sora), sans-serif' }}>
                  MVP <span className="font-semibold" style={{ color: 'var(--text-faint)' }}>Affiliate</span>
                </span>
              )}
            </Link>
            {!railCollapsed && (
              <button onClick={() => (isNarrow ? setMobileOpen(false) : setCollapsed(true))} className="opacity-50 hover:opacity-100 transition-opacity" title={isNarrow ? 'Close the menu' : 'Collapse sidebar'} aria-label={isNarrow ? 'Close the menu' : 'Collapse sidebar'}>
                {isNarrow ? <X size={18} /> : <ChevronsLeft size={14} />}
              </button>
            )}
          </div>
        ) : brandBadge ? (
          <div className={`relative ${railCollapsed ? 'px-3 pt-4 pb-2' : 'px-4 pt-4 pb-3'}`}>
            <Link href="/dashboard" className="block" title={`MVP Affiliate ${brandBadge.label}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={brandBadge.src}
                alt={`MVP Affiliate ${brandBadge.label}`}
                width={railCollapsed ? 40 : 112}
                height={railCollapsed ? 40 : 112}
                draggable={false}
                className={`${railCollapsed ? 'w-10 h-10' : 'w-28 h-28'} mx-auto select-none`}
              />
            </Link>
            {!railCollapsed && (
              <button
                onClick={() => (isNarrow ? setMobileOpen(false) : setCollapsed(true))}
                className="absolute top-3 right-3 opacity-40 hover:opacity-90 transition-opacity"
                title={isNarrow ? 'Close the menu' : 'Collapse sidebar'}
                aria-label={isNarrow ? 'Close the menu' : 'Collapse sidebar'}
              >
                {isNarrow ? <X size={18} /> : <ChevronsLeft size={14} />}
              </button>
            )}
          </div>
        ) : (
          <div className="px-4 pt-5 pb-4 flex items-center justify-between">
            <Link href="/dashboard" className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#7C3AED] to-[#C026D3] flex items-center justify-center font-bold text-white text-[14px]">M</span>
              {!railCollapsed && (
                <span className="font-semibold text-[15px] tracking-tight" style={{ color: 'var(--text)' }}>
                  MVP Affiliate
                </span>
              )}
            </Link>
            {!railCollapsed && (
              <button onClick={() => (isNarrow ? setMobileOpen(false) : setCollapsed(true))} className="opacity-40 hover:opacity-90 transition-opacity" title={isNarrow ? 'Close the menu' : 'Collapse sidebar'} aria-label={isNarrow ? 'Close the menu' : 'Collapse sidebar'}>
                {isNarrow ? <X size={18} /> : <ChevronsLeft size={14} />}
              </button>
            )}
          </div>
        )}

        {/* Upgrade CTA, directly under the tier badge. Shown for every tier that
            can still move up a plan (Trial, Creator, Studio) — never for Pro
            (top plan) or admin (staff, nothing to buy). Follows the previewed
            tier when an admin uses "View as tier". */}
        {canUpgradeTier(badgeTier) && (
          <div className={`${railCollapsed ? 'px-2' : 'px-4'} -mt-1 mb-2 flex justify-center`}>
            <Link
              href="/billing"
              title="Upgrade your plan"
              className={`inline-flex items-center justify-center gap-1 rounded-full font-semibold transition-opacity hover:opacity-80 ${
                railCollapsed ? 'p-1.5' : 'px-2.5 py-1 text-[11px]'
              }`}
              style={{ color: 'var(--accent)', background: 'rgb(var(--brand-rgb) / 0.10)' }}
            >
              <Sparkles size={railCollapsed ? 15 : 12} />
              {!railCollapsed && 'Upgrade'}
            </Link>
          </div>
        )}

        {railCollapsed && (
          <button onClick={() => setCollapsed(false)} className="mx-auto mb-3 opacity-40 hover:opacity-90 transition-opacity" title="Expand sidebar">
            <ChevronsRight size={14} />
          </button>
        )}

        {/* Nav groups */}
        {/* A thin scrollbar: the wide one took a label's last letters. */}
        <nav data-tour="app-menu" className="flex-1 px-2 flex flex-col gap-3 overflow-y-auto pb-3 [scrollbar-width:thin]">
          {/* THE MAIN AREAS ONLY (section_nav): one row each, its tools inside. */}
          {sectionNav && (
            <div className="flex flex-col gap-0.5">
              {navSections.map((s2) => (
                <NavItem key={s2.href}
                  item={{ href: s2.href, label: s2.label, icon: s2.icon ?? <LayoutGrid size={15} />, badge: s2.direct && s2.rows[0]?.locked ? 'Pro' : sectionBadge(s2), locked: s2.direct && !!s2.rows[0]?.locked }}
                  active={sectionLit(s2)} collapsed={railCollapsed} tint={teal ? s2.color : undefined} teal={teal} />
              ))}
            </div>
          )}
          {!sectionNav && orderedGroups.map((group) => {
            const visibleItems = group.items.filter((it) => it.gate !== false)
            if (visibleItems.length === 0) return null
            // Per-section header identity (colour + icon), theme-aware, keyed by
            // label. group.accent/group.icon win if a group sets them explicitly.
            const palette = group.label ? SECTION_ACCENTS[group.label] : undefined
            const headerAccent = group.accent ?? (palette ? (isDark ? palette.dark : palette.light) : undefined)
            const headerIcon = group.icon ?? (group.label ? SECTION_ICONS[group.label] : undefined)
            // Every named section (except neutral Account / Admin) renders as its
            // own colour-coded card — a faint wash + border in the section's
            // accent hue, like Source & Earn's green. Derived from headerAccent so
            // the card tint always tracks the header colour (see SECTION_ACCENTS).
            // The new look draws sections on the plain white menu, each told
            // apart by its coloured header and icons instead of a tinted card.
            const isCard =
              !teal &&
              !!group.label &&
              group.label !== 'Account' &&
              group.label !== 'Admin' &&
              !railCollapsed &&
              !!headerAccent
            const cardStyle = isCard && headerAccent
              ? {
                  backgroundColor: hexToRgba(headerAccent, isDark ? 0.10 : 0.08),
                  borderColor: hexToRgba(headerAccent, isDark ? 0.30 : 0.22),
                }
              : undefined
            // Every named section folds to its header (see openSections). The
            // icon-only rail always shows its items.
            const collapsibleSection = !railCollapsed && !!group.label
            const holdsActive = visibleItems.some((it) => itemActive(it)) || (group.label === 'Admin' && pathname.startsWith('/admin'))
            const sectionOpen = !collapsibleSection || (openSections[group.label] ?? holdsActive)
            return (
              <Fragment key={group.label || 'dashboard'}>
              <div
                className={cn(isCard && 'rounded-xl border p-2')}
                style={cardStyle}
              >
                {!railCollapsed && group.label && (
                  collapsibleSection ? (
                    <button
                      type="button"
                      onClick={() => toggleSection(group.label, !sectionOpen)}
                      className={cn('w-full px-2.5 text-[11px] font-semibold flex items-center gap-1.5 hover:opacity-80 transition-opacity', sectionOpen && 'mb-1.5')}
                      style={{ color: headerAccent || 'var(--text-faint)' }}
                      aria-expanded={sectionOpen}
                      title={sectionOpen ? `Close ${group.label}` : `Open ${group.label}`}
                    >
                      {headerIcon}
                      {group.label}
                      <ChevronDown
                        size={12}
                        className="ml-auto transition-transform"
                        style={{ transform: sectionOpen ? 'rotate(0deg)' : 'rotate(-90deg)' }}
                      />
                    </button>
                  ) : (
                    <p
                      className="px-2.5 mb-1.5 text-[11px] font-semibold flex items-center gap-1.5"
                      style={{ color: headerAccent || 'var(--text-faint)' }}
                    >
                      {headerIcon}
                      {group.label}
                    </p>
                  )
                )}
                {sectionOpen && (
                  <div className="flex flex-col gap-0.5">
                    {visibleItems.map((item, idx) => (
                      <Fragment key={item.href + item.label}>
                        {!railCollapsed && item.subheading && (
                          <p
                            className={cn('px-2.5 pb-0.5 text-[10px] font-semibold', idx > 0 && 'pt-2')}
                            style={{ color: 'var(--text-faint)' }}
                          >
                            {item.subheading}
                          </p>
                        )}
                        <div className="relative group/nav">
                          <NavItem
                            item={item}
                            active={itemActive(item)}
                            collapsed={railCollapsed}
                            tint={teal ? headerAccent : undefined}
                            teal={teal}
                          />
                          {/* THE STAR: pins a feature to the top of the Dashboard,
                              or unpins it. Shown on hover, so the menu stays calm. */}
                          {!railCollapsed && !item.external && !item.locked && (() => {
                            // The row's own address and its tabs': a pin saved
                            // on a tab is this row's, so its star reads and
                            // clears all of them.
                            const aliases = (item.tabs ?? []).map((t) => t.href).filter((h) => h !== item.href)
                            const starred = [item.href, ...aliases].some((h) => favorites.includes(h))
                            return (
                              <button
                                type="button"
                                onClick={(e) => { e.preventDefault(); e.stopPropagation(); starFeature(item.href, item.label, aliases) }}
                                aria-label={starred ? `Unpin ${item.label} from your Dashboard` : `Pin ${item.label} to the top of your Dashboard`}
                                aria-pressed={starred}
                                title={starred ? 'Pinned to your Dashboard. Press to unpin.' : 'Pin to the top of your Dashboard'}
                                className={cn(
                                  'absolute right-1 top-1/2 -translate-y-1/2 p-1 rounded-md transition-opacity focus-visible:opacity-100',
                                  'opacity-0 group-hover/nav:opacity-100 [@media(hover:none)]:hidden',
                                )}
                                style={{ background: 'var(--bg-sidebar, var(--surface))', color: starred ? (isDark ? '#F472B6' : '#BE185D') : 'var(--text-faint)' }}
                              >
                                <Star size={13} fill={starred ? 'currentColor' : 'none'} />
                              </button>
                            )
                          })()}
                        </div>
                      </Fragment>
                    ))}
                  </div>
                )}
              </div>
              </Fragment>
            )
          })}

          {/* A pin that could not be added, or saved on this browser only, is said. */}
          {!sectionNav && !railCollapsed && (favoritesNote || favoritesSavedTo === 'device') && (
            <p className="px-2.5 text-[11px]" style={{ color: '#D97706' }}>
              {favoritesNote || 'Pins are saved on this browser only for now, so they will not show on your other devices.'}
            </p>
          )}

          {/* Admin View-as dropdown — same lib/view-as.ts wiring as the
              legacy sidebar. Only renders when the real DB tier is admin
              (gated server-side via the `tier` prop). */}
          {isAdmin && !railCollapsed && (
            <div className="px-2.5">
              <p className="mb-1.5 text-[10px] font-medium" style={{ color: 'var(--text-faint)' }}>
                Admin · view as
              </p>
              <select
                value={viewValue}
                onChange={(e) => pickView(e.target.value)}
                className="w-full text-[12px] rounded-md px-2 py-1.5 border"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                }}
                title="Preview MVP as each plan sees it. Re-gates the menu and pages so you see exactly what that plan sees; your real admin access is unchanged."
              >
                {/* Built from VIEW_AS_OPTIONS, derived from VIEW_AS_TIERS, the
                    list getViewAsTier reads back: an option typed here by hand
                    was saved, read back as not offered, and snapped to Admin
                    (lib/view-as). */}
                {VIEW_AS_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
              {viewValue !== 'admin' && (
                <p className="mt-1 text-[10px]" style={{ color: '#FF9500' }}>
                  {viewAsOption(viewValue).hint}
                </p>
              )}
            </div>
          )}
        </nav>


        {/* The tour of MVP, any time (components/tour/TourHost). */}
        <AppTourButton collapsed={railCollapsed} />
        {/* User pill */}
        <div data-tour="app-account" className="border-t p-3" style={{ borderColor: 'var(--border)' }}>
          <div
            className={`flex items-center gap-2 px-2 py-1.5 rounded-lg group ${railCollapsed ? 'justify-center' : ''}`}
            style={{ backgroundColor: 'transparent' }}
          >
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-emerald-400 to-cyan-400 flex items-center justify-center text-[13px] font-semibold text-white flex-shrink-0">
              {userInitial}
            </div>
            {!railCollapsed && (
              <>
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-semibold truncate" style={{ color: 'var(--text)' }}>
                    {email || 'Account'}
                  </p>
                  <p className="text-[11px] font-medium truncate" style={{ color: 'var(--text-faint)' }}>
                    {/* The plan by the name MVP sells it under (overnight audit,
                        2026-12-20): "Trial plan", "Creator plan" and "Studio
                        plan" named plans that are not sold. */}
                    {tier === 'pro' ? 'MVP Affiliate Pro' : tier === 'admin' ? 'MVP team' : tier === 'amazon' ? 'MVP Affiliate' : 'TRYBE MVP Free'}
                  </p>
                </div>
                <button
                  onClick={handleLogout}
                  className="opacity-40 group-hover:opacity-90 transition-opacity"
                  title="Sign out"
                >
                  <LogOut size={13} />
                </button>
              </>
            )}
          </div>
        </div>
      </aside>
      </>}

      {/* ── Main column ───────────────────────────────────────────────── */}
      <TrybeFrameProvider on={trybeFrame} plan={framePlan}>
      <div className="flex-1 flex flex-col min-w-0">
        {/* Topbar */}
        {trybeFrame ? (
          <TrybeFrameBar plan={framePlan} isAdmin={isAdmin} email={email} onLogout={handleLogout} isDark={isDark} onTheme={() => setTheme(isDark ? 'light' : 'dark')}
            bell={{ unread: trybeUnread, invites: trybeInvites.invites, due: trybeInvites.due }} extras={<ScoutTopbarButton />}
            viewAs={isAdmin ? viewValue : undefined} />
        ) : (
        <div
          className="border-b px-3 sm:px-5 md:px-8 py-3 flex items-center gap-2 sm:gap-3 backdrop-blur-md sticky top-0 z-20"
          style={{
            borderColor: 'var(--border)',
            backgroundColor: teal ? 'var(--topbar-bg)' : isDark ? 'rgba(14,14,17,0.85)' : 'rgba(250,250,248,0.85)',
          }}
        >
          {/* Site chip — shows the connected WordPress hostname. For single-site
              users it links to /setup (the multi-site manager). For Pro users
              with 2+ connected sites it becomes a real switcher: picking a blog
              sets it as the default, which the whole app follows. */}
          {/* The site chip is a WordPress switcher. Amazon Influencers have no
              WP site (sites: 0), so it would render "No WordPress yet" linking to
              a walled-off /setup — a confusing dead-end. Hide it for Amazon. */}
          <button
            onClick={() => setMobileOpen(true)}
            data-tour="app-menu-phone"
            className="md:hidden p-2 -ml-1 rounded-lg flex-shrink-0"
            style={{ color: 'var(--text)' }}
            aria-label="Open the menu"
          >
            <Menu size={18} />
          </button>
          {/* NEVER SHRINK THE CHIP. The phone layout gave its wrapper min-w-0,
              so on a crowded topbar it shrank to nothing while its text stayed
              visible, and the search box slid over it and took every click:
              a Pro member's blog switcher "stopped working". The chip keeps its
              width; the search box is what gives way. */}
          {!amazonView && <div data-tour="app-site" className="hidden sm:block flex-shrink-0"><SiteSwitcherChip currentHostname={wpHostname} /></div>}

          {/* Search MVP — jump to any page or section (Geniuslink, upload
              brand logo, AdSense…). ⌘K focuses it from anywhere. */}
          {/* The new look asks the question the menu answers: a wide box that
              says "What do you want to do?". */}
          <div data-tour="app-search" className={cn('min-w-0 flex-1', teal ? 'md:max-w-xl' : 'md:flex-initial md:basis-72 md:min-w-[11rem]')}><TopbarSearch isAdmin={isAdmin} wide={teal} /></div>

          <div data-tour="app-alerts" className="ml-auto flex items-center gap-2 sm:gap-3 flex-shrink-0">
            {/* Week recap: flashes until this week's recap is opened. */}
            <RecapTopbarButton />
            {/* Get / Update SCOUT — a load-unpacked extension never auto-
                updates, so the latest zip is reachable here next to the WP
                theme-update button. Renders nothing when SCOUT is current. */}
            <ScoutTopbarButton />
            {/* Dead social connection alert — self-hides unless a channel has
                failed several scheduled posts in a row (expired token, or a
                platform still in the schedule that was never connected). Not
                gated on wpSiteUrl: it's about socials, not WordPress. */}
            <SocialHealthTopbarButton />
            {/* WP admin shortcut — links straight into wp-admin if a site
                is connected. */}
            {wpSiteUrl && (
              <>
                {/* Global update alert — shows on EVERY page (not just the
                    Dashboard hero where WpUpdatePill lives) whenever a theme/
                    plugin update is available, so the user catches it from
                    wherever they are. Renders nothing when the site is current. */}
                <WpUpdateTopbarButton />
                {/* Fix connection — self-hides unless a recent publish was
                    blocked by the user's WordPress site (firewall/deactivated
                    plugin). Amber alert → Connection Doctor. Same
                    only-when-actionable pattern as the update button above. */}
                <WpConnectionDoctorButton />
                {/* Visit Blog — opens the LIVE WordPress site in a new
                    tab. Paired with WP Admin so both topbar shortcuts
                    are right next to each other. The old sidebar
                    "Your Blog" group was removed 2026-06-08 — these
                    two buttons replace it. */}
                <a
                  href={wpSiteUrl.replace(/\/+$/, '')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 rounded-lg border text-[12px] font-medium hidden lg:inline-flex items-center gap-1.5 transition-colors"
                  style={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-soft)',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--surface-hover)')}
                  onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'var(--surface)')}
                  title="Open your live blog in a new tab"
                >
                  Visit Blog <ExternalLink size={11} />
                </a>
                <a
                  href={`${wpSiteUrl.replace(/\/+$/, '')}/wp-admin`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 rounded-lg border text-[12px] font-medium hidden lg:inline-flex items-center gap-1.5 transition-colors"
                  style={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-soft)',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--surface-hover)')}
                  onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'var(--surface)')}
                  title="Open WordPress admin in a new tab"
                >
                  WP Admin <ExternalLink size={11} />
                </a>
                {/* Clear Cache — one click purges the site's page cache
                    (LiteSpeed/SG/Cloudflare) so brand + theme changes go live
                    immediately. Sits next to Visit Blog / WP Admin. */}
                <span className="hidden lg:contents"><PurgeCacheTopbarButton /></span>
              </>
            )}

            {/* Support tickets — always visible (not gated on a WP connection).
                Regular users go to /support to open a ticket. ADMIN goes to the
                ticket queue, and the button turns RED with a count whenever
                there are OPEN tickets waiting (admin only). */}
            <Link
              href={isAdmin ? '/admin/support-tickets' : '/support'}
              className="px-3 py-2 rounded-lg border text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors"
              style={
                ticketAlert
                  ? { backgroundColor: '#ff3b30', borderColor: '#ff3b30', color: '#fff' }
                  : { backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text-soft)' }
              }
              onMouseEnter={(e) => { if (!ticketAlert) e.currentTarget.style.backgroundColor = 'var(--surface-hover)' }}
              onMouseLeave={(e) => { if (!ticketAlert) e.currentTarget.style.backgroundColor = 'var(--surface)' }}
              title={ticketAlert
                ? `${openTickets} open support ticket${openTickets === 1 ? '' : 's'} waiting`
                : 'Open a support ticket'}
            >
              <LifeBuoy size={12} /> <span className="hidden 2xl:inline">Support</span>{ticketAlert ? ` (${openTickets})` : ''}
            </Link>

            {/* Theme toggle */}
            <button
              onClick={() => setTheme(isDark ? 'light' : 'dark')}
              className="p-1.5 rounded-lg transition-colors"
              style={{ color: 'var(--text-soft)' }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'var(--surface-hover)'
                e.currentTarget.style.color = 'var(--text)'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'transparent'
                e.currentTarget.style.color = 'var(--text-soft)'
              }}
              title={`Switch to ${isDark ? 'light' : 'dark'} mode`}
            >
              {isDark ? <Sun size={14} /> : <Moon size={14} />}
            </button>

            {/* Help Desk button — replaces the old "Ask anything" Link. Rendered here,
                opens the panel which persists via context. */}
            {/* Dynamic import to avoid server-side errors when HelpDeskButton needs context */}
            <div suppressHydrationWarning>
              <HelpDeskButtonWrapper />
            </div>

            {/* Notification bell — last 7 days of scheduled-post results
                (completed / failed). Driven by /api/notifications which
                queries scheduled_posts updated_at desc. Polling 60s.
                See components/layout/NotificationBell.tsx. */}
            <NotificationBell />
          </div>
        </div>
        )}

        {/* Plan-usage strip — every metered action for this plan, directly
            under the topbar so nothing capped is invisible. Self-hides on
            unlimited plans. */}
        {/* A payment that did not go through, or a plan that ended for it (lib/billing-alert). */}
        <BillingAlert />
        {/* The new look's Dashboard shows this month's usage in its own strip. */}
        {!(teal && pathname === '/dashboard') && !trybeFrame && <UsageBar />}
        {/* Proactive nudge when a limit is 80%+ this period. Dismissible per
            period; self-hides otherwise. */}
        {/* Not in the TRYBE-only app: its "Upgrade" led to Pro's pricing, and
            every TRYBE cap already says what Plus gives in place
            (lib/trybe-upsell; overnight audit, 2026-12-20). */}
        {!trybeFrame && <UsageNudge />}
        {/* Alert when no Amazon Associates tag is set — Amazon affiliate links
            can't earn without it. Dismissible; self-hides once a tag exists. */}
        {!trybeFrame && <AmazonTagNudge />}
        {/* SCOUT installed, current and working in the background, or a plain
            line saying which of those is missing. Also switches its background
            work on, so first comments post from Chrome, not the shared quota. */}
        <ScoutRequired tier={String(tier)} />
        {/* Which SCOUT jobs run out of sight (lib/scout-quiet). Silent. */}
        <ScoutQuietSync isAdmin={isAdmin} />
        {/* Instagram tag counts, read quietly through an open Instagram tab. Silent. */}
        <InstagramTagReader />

        {/* Page content. Generous max-width so the new chrome doesn't
            crush wide content (e.g. the comparison table on /comparison
            or the catalogue grid on /content). */}
        <main className="flex-1 overflow-y-auto w-full">
          {/* Silent daily self-heal for stale post URLs after a permalink change. */}
          <PermalinkAutoHeal />
          {/* Sold-product campaigns, accepted once a day through SCOUT. */}
          <SoldCampaignsDaily />
          {/* Action-needed announcement popup (admin-managed, variant 'modal'). */}
          <AnnouncementModal />
          {/* What's new in MVP, once a day: the last 7 days of updates for
              this plan, SCOUT's news, the latest MVP Affiliate videos, and
              Join TRYBE, Subscribe and the Facebook group. One card, so two
              never stack; it waits for any other popup to close. */}
          <MvpNews tier={String(effectiveTier)} />
          <ReconnectCheckup />
          {/* What Google answered after a YouTube trip (lib/youtube-upload-grant). */}
          <YouTubeReturnNotice />
          <div className={cn('max-w-7xl px-4 sm:px-6 lg:px-8 pt-6 pb-12', trybeFrame && 'mx-auto')}>
            {!amazonLocked && !trybeFrame && sectionNav && activeSection && !activeSection.direct && activeSection.rows.length > 0 && (
              <SectionStrip section={activeSection} rows={activeSection.rows} onHub={pathname === activeSection.href} itemActive={itemActive} />
            )}
            {!amazonLocked && !trybeFrame && tabbedItem && <SectionTabs item={tabbedItem} isActive={isActive} teal={teal} />}
            {amazonLocked ? <AmazonUpgradeGate feature={amazonLocked.label} redirect={amazonLocked.redirect} />
              // A PREVIEW OF THE PAGE, under the way to Pro (Seb, 2026-11-20): seen,
              // dimmed and inert, so nothing on it can be pressed or typed in,
              // and the toasts a page shows when its reads are refused are hidden.
              : proLocked ? (
                <div className="relative" data-pro-preview>
                  <style>{'[data-sonner-toaster]{display:none !important}'}</style>
                  <div inert aria-hidden="true" className="pointer-events-none select-none overflow-hidden" style={{ maxHeight: '82vh', opacity: 0.45, filter: 'blur(1.5px) saturate(0.8)', WebkitMaskImage: 'linear-gradient(to bottom, #000 45%, transparent)', maskImage: 'linear-gradient(to bottom, #000 45%, transparent)' }}>{children}</div>
                  <div className="absolute inset-x-0 top-0 px-1 pt-4">
                    <ProUpgradePanel feature={proLocked.label} body={proLockedBody(proLocked, freeView ? 'trial' : effectiveTier)} trybeFree={freeView} />
                  </div>
                </div>
              )
              : children}
          </div>
        </main>
      </div>
      </TrybeFrameProvider>
    </div>
    </TourHost>
    </ShellActiveContext.Provider>
    </ShellSectionsContext.Provider>
    </ShellNavContext.Provider>
    </ShellLookContext.Provider>
  )
}

// ── Sub-components ──────────────────────────────────────────────────────

function NavItem({ item, active, collapsed, tint, teal = false }: { item: NavItemDef; active: boolean; collapsed: boolean; tint?: string; teal?: boolean }) {
  // External items (Recommended tools) open in a new tab via a plain <a>
  // — Next.js Link's prefetcher is wasted on offsite URLs, and we want
  // target="_blank" + rel="noopener" for safety on partner links.
  const className = cn(
    // 14px + font-semibold + py-2 for legibility (calibrated for the
    // dark theme in commit 929cdb4).
    'relative flex items-center gap-2 py-2 rounded-lg text-[14px] font-semibold transition-colors',
    collapsed ? 'justify-center' : 'px-2.5',
  )
  // EVERY TITLE READS IN FULL (Seb, 2026-10-24: "the titles on the left
  // sidebar are always cutoff"). "Bulk Amazo...", "Instagram A..." and
  // "Comparisons and g..." were cut to one line beside a wide "New" chip. The
  // rail is wider, the chip is smaller, and a title that still does not fit
  // wraps to a second line instead of losing its end.
  const fullTitle = item.locked ? `${item.label} (part of Pro)` : collapsed ? item.label : item.label.length > 20 ? item.label : undefined
  // Barbie-pink (or any) TEXT colour for a spotlighted row (e.g. Oink) — the
  // letters + icon are tinted, background stays normal so it pops without a
  // heavy block. Stays pink on hover/active.
  const hl = item.highlight
  const style: React.CSSProperties = {
    backgroundColor: active ? 'var(--nav-active-bg)' : 'transparent',
    color: hl || (active ? 'var(--nav-active-text)' : 'var(--text-soft)'),
  }
  const onMouseEnter = (e: React.MouseEvent<HTMLElement>) => {
    if (active) return
    e.currentTarget.style.backgroundColor = 'var(--surface-hover)'
    if (!hl) e.currentTarget.style.color = 'var(--text)'
  }
  const onMouseLeave = (e: React.MouseEvent<HTMLElement>) => {
    if (active) return
    e.currentTarget.style.backgroundColor = 'transparent'
    if (!hl) e.currentTarget.style.color = 'var(--text-soft)'
  }

  const inner = (
    <>
      {/* Left indicator bar — only for active internal items. External
          tools never get the bar even on hover. */}
      {/* The new look marks the page you are on with a solid teal row instead. */}
      {active && !teal && <span className="absolute -left-2 top-2 bottom-2 w-[3px] rounded-r-full" style={{ background: hl || 'rgb(var(--brand-rgb))' }} />}
      {/* In the new look each icon wears its section's colour, so a section
          reads as one block at a glance. */}
      <span className="relative flex-shrink-0" style={teal && tint && !active && !hl ? { color: tint } : undefined}>
        {item.icon}
        {/* Collapsed sidebar has no room for the count pill, so an unread count
            shows as a red dot on the icon instead — otherwise a new brand
            inquiry would be completely invisible to anyone who collapses the
            nav. Numeric badges only: word badges ("Paused") aren't alerts. */}
        {collapsed && typeof item.badge === 'number' && item.badge > 0 && (
          <>
            <span
              className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full"
              style={{ backgroundColor: '#ff3b30', boxShadow: '0 0 0 2px var(--bg-sidebar)' }}
              aria-hidden="true"
            />
            <span className="sr-only">{item.badge} unread</span>
          </>
        )}
      </span>
      {!collapsed && <span className="flex-1 min-w-0 leading-[1.25] line-clamp-2 break-words">{item.label}</span>}
      {/* External-link glyph — small tail icon hinting "opens off-site".
          Hidden when the sidebar is collapsed (the row icon is already
          ExternalLink in that mode). */}
      {!collapsed && item.external && (
        <ExternalLink size={11} className="opacity-60 flex-shrink-0" />
      )}
      {/* A Pro tool on a legacy plan: a lock and the plan it comes with, so
          it reads as on offer, not as broken or as already open. */}
      {!collapsed && item.locked && (
        <span
          className="flex-shrink-0 inline-flex items-center gap-[3px] text-[10px] leading-none px-[5px] py-[3px] rounded-md font-bold"
          style={{ backgroundColor: active ? 'rgba(255,255,255,0.22)' : 'var(--surface-bright)', color: active ? 'var(--nav-active-text)' : 'var(--text-soft)' }}
        >
          <Lock size={9} aria-hidden="true" />Pro
        </span>
      )}
      {!collapsed && !item.locked && item.badge !== undefined && (
        // A numeric badge is an unread count (e.g. new brand inquiries) — render
        // it as a prominent red notification pill so it actually catches the
        // eye. Word badges (e.g. "Paused") stay subtle in the neutral style.
        typeof item.badge === 'number' ? (
          <span
            className="text-[11px] tabular-nums min-w-[18px] h-[18px] px-1.5 rounded-full font-bold flex flex-shrink-0 items-center justify-center text-white"
            style={{ backgroundColor: '#ff3b30' }}
          >
            {item.badge > 99 ? '99+' : item.badge}
          </span>
        ) : (
          // A small chip, so the title keeps the room: "NEW" took a third of
          // the row in 11px sentence case.
          <span
            className="flex-shrink-0 text-[10px] leading-none px-[5px] py-[3px] rounded-md font-bold"
            style={teal ? {
              // Orange, so what is new stands out from what is teal to press.
              backgroundColor: active ? 'rgba(255,255,255,0.22)' : 'var(--new-bg)',
              color: active ? 'var(--nav-active-text)' : 'var(--new-text)',
            } : {
              backgroundColor: active ? 'rgb(var(--brand-rgb) / 0.22)' : 'var(--surface-bright)',
              color: active ? 'var(--nav-active-text)' : 'var(--text-soft)',
            }}
          >
            {item.badge}
          </span>
        )
      )}
    </>
  )

  if (item.external) {
    return (
      <a
        href={item.href}
        target="_blank"
        rel="noopener noreferrer"
        title={fullTitle ? `${item.label} (opens in new tab)` : undefined}
        className={className}
        style={style}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
      >
        {inner}
      </a>
    )
  }

  return (
    <Link
      href={item.href}
      title={fullTitle}
      className={className}
      style={style}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      {inner}
    </Link>
  )
}


// The tab bar of a merged row (CC campaigns, Connections, Brand inbox...),
// drawn above each of its pages so the pages read as one tool. Only the tabs
// this account can open are shown; the current page is underlined.
/** THE AREA'S PAGES, ABOVE EVERY ONE OF THEM (section_nav): a band in the
 *  area's colour, its name opening the area's page, then each tool as a
 *  button, the one you are on solid. Tools with tabs keep their own tab bar
 *  (SectionTabs) under it. */
function SectionStrip({ section, rows, onHub, itemActive }: { section: ShellSection; rows: NavItemDef[]; onHub: boolean; itemActive: (it: NavItemDef) => boolean }) {
  const color = section.color || 'var(--accent)'
  return (
    <nav aria-label={section.label} className="mb-4 -mt-1 rounded-2xl px-3 py-2.5 flex flex-wrap items-center gap-2"
      style={{ background: section.tint || 'rgb(var(--brand-rgb) / 0.08)', border: `1px solid ${section.tint ? color : 'rgb(var(--brand-rgb) / 0.25)'}33` }}>
      <Link href={section.href} aria-current={onHub ? 'page' : undefined}
        className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-extrabold transition hover:brightness-[1.05]"
        style={onHub ? { background: color, color: '#fff' } : { color }}>
        {section.icon}{section.label}
      </Link>
      {rows.map((it) => {
        const on = !onHub && itemActive(it)
        return (
          <Link key={it.href + it.label} href={it.href} aria-current={on ? 'page' : undefined}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 text-[13px] font-bold transition hover:brightness-[1.04]"
            style={on ? { background: color, color: '#fff', border: `1px solid ${color}` } : { background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)' }}>
            {it.label}
            {it.locked && <Lock size={12} aria-label="Part of Pro" />}
            {typeof it.badge === 'number' && it.badge > 0 && <span className="rounded-full px-1.5 text-[10px] font-bold text-white" style={{ backgroundColor: '#ff3b30' }}>{it.badge > 99 ? '99+' : it.badge}</span>}
          </Link>
        )
      })}
    </nav>
  )
}

function SectionTabs({ item, isActive, teal = false }: { item: NavItemDef; isActive: (href: string) => boolean; teal?: boolean }) {
  const tabs = (item.tabs ?? []).filter((t) => t.gate !== false)
  // The new look: the same pages as round tabs, the one you are on in teal.
  if (teal) return (
    <nav aria-label={item.label} className="mb-5 flex flex-wrap gap-2">
      {tabs.map((t) => {
        const on = isActive(t.href)
        return (
          <Link key={t.href} href={t.href} aria-current={on ? 'page' : undefined}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border-[1.5px] px-4 py-2 text-[14px] font-bold transition-colors hover:border-[color:var(--accent)]"
            style={on ? { background: 'var(--accent)', borderColor: 'var(--accent)', color: '#fff' } : { borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}>
            {t.label}
            {t.locked && <Lock size={12} aria-label="Part of Pro" />}
            {typeof t.badge === 'number' && t.badge > 0 && (
              <span className="rounded-full px-1.5 text-[10px] font-bold text-white" style={{ backgroundColor: '#ff3b30' }}>{t.badge}</span>
            )}
          </Link>
        )
      })}
    </nav>
  )
  return (
    <nav aria-label={item.label} className="mb-5 flex gap-1 overflow-x-auto border-b" style={{ borderColor: 'var(--border)' }}>
      {tabs.map((t) => {
        const on = isActive(t.href)
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={on ? 'page' : undefined}
            className="-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-[13px] font-semibold transition-colors"
            style={{ color: on ? 'var(--text)' : 'var(--text-faint)', borderColor: on ? 'var(--accent)' : 'transparent' }}
          >
            {t.label}
            {t.locked && <Lock size={12} aria-label="Part of Pro" />}
            {typeof t.badge === 'number' && t.badge > 0 && (
              <span className="rounded-full px-1.5 text-[10px] font-bold text-white" style={{ backgroundColor: '#ff3b30' }}>{t.badge}</span>
            )}
          </Link>
        )
      })}
    </nav>
  )
}
