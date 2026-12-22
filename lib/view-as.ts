// Admin-only "View as tier" override.
//
// Lets an admin preview the UI exactly as a Free Trial / Amazon / Pro user
// sees it — locked pages greyed out, gated features hidden, etc. —
// without changing their real tier in the DB.
//
// SECURITY: this is a CLIENT-SIDE PREVIEW only. effectiveTier() honours
// the override solely when the real tier is 'admin', so a non-admin
// tampering with localStorage gains nothing. Server routes always read
// the real DB tier, so impersonation never grants real access — actions
// you trigger while "viewing as" still run with your true admin rights.

import { normalizeTier, SELLABLE_TIERS, TIERS, type Tier } from '@/lib/tier'
import { seesProLocked } from '@/lib/pro-locked-nav'
import { TRYBE_FRAME_FOR_MEMBERS } from '@/lib/trybe-frame'

const KEY = 'mvp_view_as_tier'
const EVENT = 'mvp:view-as-changed'

/** The tiers this preview offers: the plans we sell, the free trial, and the
 *  legacy plans members still hold.
 *
 *  IT USED TO BE A HAND-WRITTEN LIST of every value the union allowed, with a
 *  comment saying to keep it in sync, which it twice was not: a selection of
 *  Studio round-tripped to null and snapped the dropdown back to "My view
 *  (Admin)", and Amazon did the same on 2026-08-13. Derived now, so adding a
 *  plan cannot repeat it.
 *
 *  IT HAPPENED A THIRD TIME (Seb, 2026-11-08: "my view as dropdown is not
 *  working .. always kicking me back to admin"). When Pro became the one plan
 *  sold, this list shrank to Free, Pro and Admin, while the sidebar's own
 *  hand-typed dropdown still offered Studio, Amazon and Creator: each was
 *  saved, read back as not offered, cleared, and the page came back as Admin.
 *  Both dropdowns are built from this list now.
 *
 *  Creator and Studio are back in it: nothing sells them, but members still
 *  hold them, and they now see every Pro tool locked (lib/pro-locked-nav), so
 *  what they see is a real question. Derived from that same rule. Amazon is
 *  not: nobody holds it. A stored value naming a tier not listed here is
 *  treated as absent below. */
const LEGACY_HELD: readonly Tier[] = (Object.keys(TIERS) as Tier[]).filter(seesProLocked)
export const VIEW_AS_TIERS: readonly Tier[] = ['trial', ...SELLABLE_TIERS, ...LEGACY_HELD, 'admin'] as const

/** What the View as dropdowns call a tier. */
export function viewAsLabel(t: Tier): string {
  if (t === 'admin') return 'My view (Admin)'
  return seesProLocked(t) ? `${TIERS[t].label} (legacy)` : TIERS[t].label
}

// THE VIEWS (Seb, 2026-12-19: "i should also get a preview view of MVP users
// (free and pro)"). Free members see the TRYBE-only app (lib/trybe-frame), as
// TRYBE MVP Free or as Plus, so those are the Free views. Before it was on
// for members there was a third, MVP Free with the full menu; it comes back
// only if TRYBE_FRAME_FOR_MEMBERS is switched off, since then that is what
// members see. One option per view, built from VIEW_AS_TIERS so no tier can
// go missing again. The app view is the Free tier plus a second stored key.
const FRAME_KEY = 'mvp_view_as_frame'
/** Which TRYBE-only app the team is previewing. */
export type FramePreview = 'free' | 'plus'
export interface ViewAsOption {
  value: string
  label: string
  /** The tier the menu and pages are gated as; null is the admin's own view. */
  tier: Tier | null
  frame: FramePreview | null
  /** Said under the dropdown while previewing. */
  hint: string
}
const tierOption = (t: Tier): ViewAsOption => ({ value: t, label: t === 'pro' ? 'MVP Pro' : viewAsLabel(t), tier: t, frame: null, hint: `Previewing as ${t === 'pro' ? 'MVP Pro' : viewAsLabel(t)}. The menu and pages are shown as that plan sees them; your access is unchanged.` })
const plusHint = 'Previewing TRYBE MVP Plus as members see it: its top bar, Pro panel and TRYBE page, with a fresh month of Plus allowances. What you press still runs on your own account.'
const freeOptions: ViewAsOption[] = TRYBE_FRAME_FOR_MEMBERS ? [
  { value: 'trybe-free', label: 'MVP Free (TRYBE MVP Free)', tier: 'trial', frame: 'free', hint: 'Previewing TRYBE MVP Free as members see it: the TRYBE-only app, with one MVP Affiliate Pro button. Your access is unchanged.' },
  { value: 'trybe-plus', label: 'TRYBE MVP Plus', tier: 'trial', frame: 'plus', hint: plusHint },
] : [
  { value: 'trial', label: 'MVP Free (full menu)', tier: 'trial', frame: null, hint: 'Previewing MVP Free as members see it today: the full menu, with every Pro page locked. Your access is unchanged.' },
  { value: 'trybe-free', label: 'TRYBE MVP Free (new app)', tier: 'trial', frame: 'free', hint: 'Previewing the TRYBE-only app as a TRYBE MVP Free member. Members do not have it yet.' },
  { value: 'trybe-plus', label: 'TRYBE MVP Plus (new app)', tier: 'trial', frame: 'plus', hint: plusHint },
]
/** Every view the dropdowns offer, in this order: your own, Pro, the Free
 *  views, then the legacy plans. */
export const VIEW_AS_OPTIONS: readonly ViewAsOption[] = [
  { value: 'admin', label: viewAsLabel('admin'), tier: null, frame: null, hint: '' },
  ...VIEW_AS_TIERS.filter((t) => t !== 'admin' && t !== 'trial' && !seesProLocked(t)).map(tierOption),
  ...(VIEW_AS_TIERS.includes('trial') ? freeOptions : []),
  ...VIEW_AS_TIERS.filter((t) => t !== 'admin' && t !== 'trial' && seesProLocked(t)).map(tierOption),
]

/** The TRYBE-only app being previewed, only while viewing as Free. With the
 *  app on for members, viewing as Free is always the app (Free unless Plus
 *  was picked), since that is what every Free member sees. */
export function getViewAsFrame(): FramePreview | null {
  if (typeof window === 'undefined') return null
  if (getViewAsTier() !== 'trial') return null
  const none: FramePreview | null = TRYBE_FRAME_FOR_MEMBERS ? 'free' : null
  try { const v = window.localStorage.getItem(FRAME_KEY); return v === 'free' || v === 'plus' ? v : none } catch { return none }
}

/** The dropdown value for a stored tier and app. */
export function viewAsValue(tier: Tier | null, frame: FramePreview | null): string {
  if (!tier || tier === 'admin') return 'admin'
  if (tier === 'trial' && frame) return frame === 'plus' ? 'trybe-plus' : 'trybe-free'
  return VIEW_AS_OPTIONS.some((o) => o.value === tier) ? tier : 'admin'
}

export function viewAsOption(value: string): ViewAsOption {
  return VIEW_AS_OPTIONS.find((o) => o.value === value) ?? VIEW_AS_OPTIONS[0]
}

/** Store a view picked in a dropdown. The page reloads after it. */
export function chooseViewAs(value: string) {
  const o = viewAsOption(value)
  setViewAsTier(o.tier)
  if (typeof window === 'undefined') return
  try { if (o.frame) window.localStorage.setItem(FRAME_KEY, o.frame); else window.localStorage.removeItem(FRAME_KEY) } catch { /* private mode: the tier alone */ }
}

export function getViewAsTier(): Tier | null {
  if (typeof window === 'undefined') return null
  const v = window.localStorage.getItem(KEY)
  // A stored tier that is no longer offered reads as absent AND is cleared.
  // Left in place, the <select> below would hold a value with no matching
  // option and the browser would render the first one instead, so the screen
  // would say "My view (Admin)" while the whole UI was still gated as Studio.
  if (v && !(VIEW_AS_TIERS as readonly string[]).includes(v)) {
    try { window.localStorage.removeItem(KEY) } catch { /* private mode */ }
    return null
  }
  return (VIEW_AS_TIERS as readonly string[]).includes(v ?? '') ? (v as Tier) : null
}

export function setViewAsTier(t: Tier | null) {
  if (typeof window === 'undefined') return
  if (t) window.localStorage.setItem(KEY, t)
  else window.localStorage.removeItem(KEY)
  // An app preview belongs to the Free view only: any other view drops it.
  if (t !== 'trial') { try { window.localStorage.removeItem(FRAME_KEY) } catch { /* private mode */ } }
  window.dispatchEvent(new Event(EVENT))
}

/**
 * The tier the UI should render as. For admins, returns the active
 * "view as" override (if any); for everyone else, the real tier
 * untouched. Pass the tier you fetched from the DB.
 */
export function effectiveTier(realTier: Tier | string | null | undefined): Tier {
  // normalizeTier guarantees a valid Tier — so consumers that do TIERS[tier]
  // (billing, content, studio) can never crash on a missing row (new trial
  // user, no integrations row yet) or a legacy/invalid value.
  const real = normalizeTier(realTier)
  if (real !== 'admin') return real
  return getViewAsTier() ?? 'admin'
}

export const VIEW_AS_EVENT = EVENT
