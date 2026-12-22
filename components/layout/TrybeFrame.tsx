'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TRYBE-ONLY FRAME (lib/trybe-frame; Seb, 2026-12-19: "yes build that").
// For TRYBE MVP Free and Plus the app is TRYBE: this top bar takes the place
// of the left menu. It holds the plan, what is left this month, the bell, a
// search of TRYBE's pages, the account menu, and one button up to the next
// plan: TRYBE MVP Plus for a Free member, MVP Affiliate Pro for a Plus member
// (lib/trybe-frame frameUpgrade; Seb, 2026-12-19: "I should only be asked to
// upgrade to the $39 one"). Its panel lists what that plan adds, and a locked
// TRYBE page opens the same panel (useTrybeFrame().openUpgrade, from
// components/labs/TrybeOutreach).

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Sparkles, Bell, ChevronDown, Search, X, Check, ArrowRight, Lock, CreditCard, Puzzle, Compass, LifeBuoy, Moon, Sun, LogOut, PenLine, Upload, Share2, FileText, Handshake, Star, MessageSquare, Send, BarChart3, TrendingUp, Rocket, Clapperboard } from 'lucide-react'
import { PRO_ADDS, PLUS_ADDS, proOffer, frameUpgrade, upgradeButton, lockedLine, allowanceLines, allowanceRows, bellRows, TRYBE_FRAME_FOR_MEMBERS, type FramePlan, type FrameAllowance } from '@/lib/trybe-frame'
import TrybePlanButton from '@/components/trybe/TrybePlanButton'
import { PLUS_TOPBAR_LINE } from '@/lib/trybe-upsell'
import { navGroups, PAGE_LINES } from '@/components/labs/TrybeNav'
import { VIDEO_EDITING_OFF } from '@/lib/video-editing'
import { TRYBE_PLAN_NAME, TRYBE_PLAN_PRICE } from '@/lib/trybe-plan'
import { SCOUT_STORE_LISTING_URL } from '@/lib/scout-version'
import { VIDEO_KIT_URL } from '@/lib/video-kit'
import VideoKitButton from '@/components/trybe/VideoKitButton'
import { useTour } from '@/components/tour/TourHost'
import { chooseViewAs, VIEW_AS_OPTIONS } from '@/lib/view-as'

/** Why the panel opened: a locked TRYBE page (`tab`, `label`), or a locked
 *  tool or used cap that says its own `line` (components/trybe/PlusNudge). */
export interface UpgradeWhy { tab: string; label: string; line?: string }
/** A page the TRYBE menu shows this account, for the page search. */
export interface FramePage { tab: string; label: string; group: string }
interface FrameCtx {
  /** Open the panel for the plan one step up. `page`: the locked TRYBE page
   *  that asked, so the panel can say it comes with that plan. */
  openUpgrade: (page?: UpgradeWhy) => void
  setAllowance: (a: FrameAllowance | null) => void
  /** The pages the TRYBE menu shows (components/labs/TrybeOutreach sends them). */
  setPages: (p: FramePage[] | null) => void
}
const Ctx = createContext<FrameCtx | null>(null)

/** Inside the TRYBE-only frame: open the upgrade panel, and say this month's allowance. Null elsewhere. */
export function useTrybeFrame(): FrameCtx | null { return useContext(Ctx) }

// The one door to Pro: ink on the light look, near white on the dark one, like
// the TRYBE menu's job bars (app/globals.css .trybe-map-head).
const PRO_INK = 'trybe-pro-ink'

const ADD_ICON: Record<string, typeof Search> = { find: Search, make: PenLine, post: Upload, social: Share2, blog: FileText, deals: Handshake, trybe: Star, assistant: MessageSquare,
  scripts: PenLine, requests: Send, replies: MessageSquare, sales: BarChart3, working: TrendingUp, stars: Rocket, changes: Bell }
const ADD_COLOR: Record<string, string> = { find: '#2563EB', make: '#DB2777', post: '#C2410C', social: '#7C3AED', blog: '#15803D', deals: '#B45309', trybe: '#0F8579', assistant: '#475569',
  scripts: '#DB2777', requests: '#2563EB', replies: '#7C3AED', sales: '#15803D', working: '#C2410C', stars: '#C026D3', changes: '#0284C7' }

/** Holds the upgrade panel and the allowance the TRYBE page read; draws the panel.
 *  Off (every account outside the frame): the same tree, with no frame to
 *  find, so pages behave as they always have and nothing remounts. */
export function TrybeFrameProvider({ on, plan, children }: { on: boolean; plan: FramePlan; children: ReactNode }) {
  const [panel, setPanel] = useState<{ page: UpgradeWhy | null } | null>(null)
  const [allowance, setAllowance] = useState<FrameAllowance | null>(null)
  const [pages, setPages] = useState<FramePage[] | null>(null)
  // Where the TRYBE page draws its plan box, inside the counter's panel.
  const [planSlot, setPlanSlot] = useState<HTMLElement | null>(null)
  const slot = useMemo(() => ({ planSlot: on ? planSlot : null, setPlanSlot }), [on, planSlot])
  const openUpgrade = useCallback((page?: UpgradeWhy) => setPanel({ page: page ?? null }), [])
  const closePanel = useCallback(() => setPanel(null), [])
  const value = useMemo(() => (on ? { openUpgrade, setAllowance, setPages } : null), [on, openUpgrade])
  const read = useMemo(() => ({ allowance, pages }), [allowance, pages])
  return (
    <Ctx.Provider value={value}>
      <ReadCtx.Provider value={read}>
        <SlotCtx.Provider value={slot}>
          {children}
          {on && panel && <UpgradePanel plan={plan} page={panel.page} onClose={closePanel} />}
        </SlotCtx.Provider>
      </ReadCtx.Provider>
    </Ctx.Provider>
  )
}
const ReadCtx = createContext<{ allowance: FrameAllowance | null; pages: FramePage[] | null }>({ allowance: null, pages: null })

// THE PLAN BOX IN THE TOP BAR (Seb, 2026-12-22, option B: "too much
// information on the top of page before seeing the main menus"). The TRYBE
// page's TRYBE MVP Plus box no longer sits above the menu: the counter's panel
// holds an empty place, and the page draws the same box into it while the
// panel is open (components/labs/TrybeOutreach). Kept apart from ReadCtx so
// the TRYBE page does not redraw when the allowance changes.
const SlotCtx = createContext<{ planSlot: HTMLElement | null; setPlanSlot: (el: HTMLElement | null) => void }>({ planSlot: null, setPlanSlot: () => {} })

/** The open counter panel's place for the plan box, or null (closed, or outside the frame). */
export function useTrybePlanSlot(): HTMLElement | null { return useContext(SlotCtx).planSlot }

/** Before the TRYBE page has said which pages this account has: the pages
 *  every TRYBE MVP Free member has (no Labs pages, no video editing). */
function basicPages(): FramePage[] {
  return navGroups({ layout: true, editingOff: VIDEO_EDITING_OFF }).flatMap((g) => g.items.map((it) => ({ tab: it.tabs[0], label: it.label, group: g.label })))
}

/** A dropdown that closes on a press outside it and on Escape. */
function useDropdown() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('mousedown', down); window.addEventListener('keydown', key)
    return () => { window.removeEventListener('mousedown', down); window.removeEventListener('keydown', key) }
  }, [open])
  return { open, setOpen, ref }
}

const menuBox = { background: 'var(--surface)', border: '1px solid var(--border-2, var(--border))', boxShadow: '0 18px 50px rgba(0,0,0,0.22)' }

/** TRYBE's pages, found by title, by what each is for, or by its section. */
function PageSearch() {
  const router = useRouter()
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const { open, setOpen, ref } = useDropdown()
  const known = useContext(ReadCtx).pages
  const pages = useMemo(() => (known || basicPages()).map((p) => ({ ...p, line: (PAGE_LINES as Record<string, string | undefined>)[p.tab] || '' })), [known])
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const hits = words.length ? pages.filter((p) => { const hay = `${p.label} ${p.group} ${p.line}`.toLowerCase(); return words.every((w) => hay.includes(w)) })
    .sort((a, b) => Number(b.label.toLowerCase().startsWith(words[0])) - Number(a.label.toLowerCase().startsWith(words[0]))).slice(0, 8) : []
  const go = (tab: string) => { setOpen(false); setQ(''); router.push(`/trybe?tab=${tab}`) }
  return (
    <div ref={ref} className="relative hidden md:block w-full max-w-[340px]">
      <label className="flex items-center gap-2 rounded-xl px-3 h-10 text-[13.5px]" style={{ background: 'var(--surface-2, var(--surface-hover))' }}>
        <Search size={15} style={{ color: 'var(--accent)' }} aria-hidden="true" />
        <input value={q} onChange={(e) => { setQ(e.target.value); setActive(0); setOpen(true) }} onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, Math.max(0, hits.length - 1))) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)) }
            else if (e.key === 'Enter' && hits[active]) { e.preventDefault(); go(hits[active].tab) }
          }}
          placeholder="Find a TRYBE page" aria-label="Find a TRYBE page" className="flex-1 bg-transparent outline-none min-w-0" style={{ color: 'var(--text)' }} />
      </label>
      {open && words.length > 0 && (
        <div className="absolute left-0 right-0 top-12 rounded-2xl p-1.5 z-50" style={menuBox} role="listbox" aria-label="TRYBE pages">
          {hits.length === 0 ? <p className="px-3 py-2.5 text-[13px]" style={{ color: 'var(--text-3, var(--text-faint))' }}>No TRYBE page matches &ldquo;{q.trim()}&rdquo;.</p>
            : hits.map((p, i) => (
              <button key={p.tab} type="button" role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)} onClick={() => go(p.tab)}
                className="w-full text-left rounded-xl px-3 py-2" style={i === active ? { background: 'var(--surface-2, var(--surface-hover))' } : undefined}>
                <span className="block text-[14px] font-semibold" style={{ color: 'var(--text)' }}>{p.label} <span className="font-medium text-[12px]" style={{ color: 'var(--text-3, var(--text-faint))' }}>in {p.group}</span></span>
                {p.line && <span className="block text-[12.5px]" style={{ color: 'var(--text-2, var(--text-soft))' }}>{p.line}</span>}
              </button>
            ))}
        </div>
      )}
    </div>
  )
}

export function TrybeFrameBar({ plan, isAdmin, email, onLogout, isDark, onTheme, bell, extras, viewAs }: {
  plan: FramePlan
  isAdmin: boolean
  email: string | null | undefined
  onLogout: () => void
  isDark: boolean
  onTheme: () => void
  bell: { unread: number; invites: number; due: number }
  /** Shown only when there is something to do (Get or Update SCOUT). */
  extras?: ReactNode
  /** The team's View as choice (lib/view-as): with no left menu, the strip carries the dropdown. */
  viewAs?: string
}) {
  const frame = useTrybeFrame()
  const { allowance } = useContext(ReadCtx)
  const { setPlanSlot } = useContext(SlotCtx)
  const tour = useTour()
  const acct = useDropdown(), bellBox = useDropdown(), planBox = useDropdown()
  const lines = allowanceLines(allowance)
  const planRows = allowanceRows(allowance)
  const rows = bellRows(bell)
  const plus = plan === 'plus'
  const upKind = frameUpgrade(plan)
  const up = upgradeButton(upKind)
  const initial = (email || 'U').slice(0, 1).toUpperCase()
  const row = 'w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[14px] font-medium text-left hover:bg-[var(--surface-2,var(--surface-hover))]'
  return (
    <>
      {isAdmin && (
        <div className="px-4 py-1.5 text-[12px] font-semibold flex flex-wrap items-center gap-x-3 gap-y-1" style={{ background: '#FFF7E6', color: '#7A4B00', borderBottom: '1px solid #F2D59B' }}>
          <span>Team view: MVP as {plus ? TRYBE_PLAN_NAME : 'TRYBE MVP Free'} members see it{plus ? ' (with a fresh month of Plus allowances; what you press runs on your own account)' : ''}.{TRYBE_FRAME_FOR_MEMBERS ? '' : ' Members do not have it yet.'}</span>
          <label className="inline-flex items-center gap-1.5">View as
            <select value={viewAs ?? 'admin'} onChange={(e) => { chooseViewAs(e.target.value); window.location.reload() }} className="rounded-md px-1.5 py-0.5 text-[12px] font-semibold" style={{ background: '#fff', color: '#7A4B00', border: '1px solid #E8C77E' }}>
              {VIEW_AS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <button type="button" className="underline" onClick={() => { chooseViewAs('admin'); window.location.reload() }}>Back to the admin view</button>
        </div>
      )}
      <header className="sticky top-0 z-30" style={{ background: 'var(--surface)', borderBottom: '1px solid var(--border-2, var(--border))' }}>
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center gap-2 sm:gap-3">
          <Link href="/trybe" className="flex items-center gap-2.5 min-w-0 shrink-0" title="TRYBE home">
            <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-[10px] grid place-items-center text-white text-[14px] sm:text-[15px] font-extrabold shrink-0" style={{ background: 'var(--accent)', fontFamily: 'var(--font-sora), sans-serif' }}>M</span>
            <span className="text-[16px] sm:text-[19px] font-extrabold tracking-tight leading-none whitespace-nowrap" style={{ color: 'var(--text)', fontFamily: 'var(--font-sora), sans-serif' }}>TRYBE <span className="font-semibold" style={{ color: 'var(--text-3, var(--text-faint))' }}>MVP</span></span>
            <span className="rounded-full px-2 py-0.5 text-[11.5px] font-bold" style={plus ? { background: 'rgb(var(--brand-rgb) / 0.14)', color: 'var(--accent-text, var(--accent))' } : { background: 'var(--surface-2, var(--surface-hover))', color: 'var(--text-2, var(--text-soft))' }}>{plus ? 'Plus' : 'Free'}</span>
          </Link>
          <div className="ml-3 flex-1 min-w-0 hidden md:block"><PageSearch /></div>
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2 shrink-0">
            {lines.length > 0 && (
              <div ref={planBox.ref} className="relative hidden lg:block mr-1">
                <button type="button" onClick={() => planBox.setOpen((o) => !o)} aria-expanded={planBox.open} className="block text-right text-[12.5px] font-semibold leading-tight rounded-lg px-1.5 py-1 hover:bg-[var(--surface-2,var(--surface-hover))]" style={{ color: 'var(--text-2, var(--text-soft))' }} title={upKind === 'plus' ? `What is left on TRYBE MVP Free. ${PLUS_TOPBAR_LINE}` : 'What is left on your plan'}>
                  {lines[0]}{lines[1] && <><br /><span className="font-medium" style={{ color: 'var(--text-3, var(--text-faint))' }}>{lines[1]}</span></>}
                </button>
                {/* WHAT IS LEFT, AND THE PLAN (Seb, 2026-12-22, option B): the plan box
                    that sat above TRYBE's menu opens from here instead. */}
                {planBox.open && (
                  <div className="absolute right-0 top-12 w-[440px] max-w-[92vw] rounded-2xl p-3 z-50 text-left" style={menuBox}>
                    <p className="px-1 text-[12px] font-bold uppercase" style={{ color: 'var(--text-3, var(--text-faint))', letterSpacing: '0.08em' }}>What is left</p>
                    {planRows.length > 0 && (
                      <dl className="mt-1 px-1">
                        {planRows.map((r) => (
                          <div key={r.label} className="flex items-baseline justify-between gap-3 py-1.5 text-[13.5px]" style={{ borderBottom: '1px solid var(--border)' }}>
                            <dt style={{ color: 'var(--text-2, var(--text-soft))' }}>{r.label}</dt>
                            <dd className="font-bold" style={{ color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{r.value}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {/* The TRYBE page draws its plan box here while this is open (useTrybePlanSlot). */}
                    <div ref={setPlanSlot} className="mt-3 empty:hidden" />
                    <button type="button" onClick={() => { planBox.setOpen(false); frame?.openUpgrade() }} className="mt-3 w-full rounded-xl px-3 py-2 text-[13.5px] font-bold text-left hover:bg-[var(--surface-2,var(--surface-hover))]" style={{ color: 'var(--accent-text, var(--accent))' }}>
                      {upKind === 'plus' ? `See what ${TRYBE_PLAN_NAME} adds` : 'See what MVP Affiliate Pro adds'} <ArrowRight size={13} className="inline -mt-0.5" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            )}
            {/* THE MVP VIDEO KIT (Seb, 2026-12-20), one button at the top of TRYBE since
                2026-12-22 (option B). The phone page keeps its one line. */}
            <div className="hidden sm:block"><VideoKitButton compact /></div>
            {extras}
            <div ref={bellBox.ref} className="relative">
              <button type="button" onClick={() => bellBox.setOpen((o) => !o)} aria-expanded={bellBox.open} aria-label={rows.length ? `${rows.length} thing${rows.length === 1 ? '' : 's'} waiting on TRYBE` : 'Nothing waiting on TRYBE'}
                className="relative w-10 h-10 rounded-xl grid place-items-center hover:bg-[var(--surface-2,var(--surface-hover))]" style={{ color: 'var(--text-2, var(--text-soft))' }}>
                <Bell size={18} aria-hidden="true" />
                {rows.length > 0 && <span className="absolute top-2 right-2 w-2 h-2 rounded-full" style={{ background: '#ff3b30' }} aria-hidden="true" />}
              </button>
              {bellBox.open && (
                <div className="absolute right-0 top-12 w-[290px] rounded-2xl p-1.5 z-50" style={menuBox}>
                  {rows.length === 0 ? <p className="px-3 py-2.5 text-[13.5px]" style={{ color: 'var(--text-2, var(--text-soft))' }}>Nothing waiting on TRYBE right now.</p>
                    : rows.map((r) => <Link key={r.href} href={r.href} onClick={() => bellBox.setOpen(false)} className={row} style={{ color: 'var(--text)' }}><span className="w-2 h-2 rounded-full shrink-0" style={{ background: '#ff3b30' }} aria-hidden="true" />{r.text}<ArrowRight size={14} className="ml-auto" aria-hidden="true" /></Link>)}
                </div>
              )}
            </div>
            <button type="button" onClick={() => frame?.openUpgrade()} aria-label={up.label} className={`${PRO_INK} inline-flex items-center gap-2 rounded-xl px-3 sm:px-4 h-9 sm:h-10 text-[13px] sm:text-[14px] font-extrabold shadow-sm`}>
              <Sparkles size={16} className="trybe-pro-spark" aria-hidden="true" />
              <span className="hidden sm:inline">{up.label}</span><span className="sm:hidden">{up.short}</span>
            </button>
            <div ref={acct.ref} className="relative">
              <button type="button" onClick={() => acct.setOpen((o) => !o)} aria-expanded={acct.open} aria-label="Your account" className="inline-flex items-center gap-1 rounded-xl pl-1 pr-1.5 h-10 hover:bg-[var(--surface-2,var(--surface-hover))]">
                <span className="w-8 h-8 rounded-full grid place-items-center text-[13px] font-bold text-white" style={{ background: '#0D9488' }} aria-hidden="true">{initial}</span>
                <ChevronDown size={14} className="hidden sm:block" style={{ color: 'var(--text-3, var(--text-faint))' }} aria-hidden="true" />
              </button>
              {acct.open && (
                <div className="absolute right-0 top-12 w-[290px] rounded-2xl p-2 z-50" style={menuBox}>
                  <div className="px-3 pt-2 pb-3 mb-1" style={{ borderBottom: '1px solid var(--border)' }}>
                    <p className="text-[14.5px] font-bold truncate" style={{ color: 'var(--text)' }}>{email || 'Your account'}</p>
                    <p className="text-[12.5px] mt-0.5" style={{ color: 'var(--text-3, var(--text-faint))' }}>{plus ? TRYBE_PLAN_NAME : 'TRYBE MVP Free'}</p>
                    {lines.map((l) => <p key={l} className="text-[12.5px] mt-0.5" style={{ color: 'var(--text-2, var(--text-soft))' }}>{l}</p>)}
                    {upKind === 'plus' && <button type="button" onClick={() => { acct.setOpen(false); frame?.openUpgrade() }} className="mt-2 text-left text-[12.5px] font-semibold leading-snug" style={{ color: 'var(--accent-text, var(--accent))' }}>{PLUS_TOPBAR_LINE}</button>}
                  </div>
                  {/* No Settings row (overnight audit, 2026-12-20): /settings is no
                      page, so it opened a 404. Plan and billing is the account's page. */}
                  <Link href="/billing" onClick={() => acct.setOpen(false)} className={row} style={{ color: 'var(--text)' }}><CreditCard size={16} aria-hidden="true" /> Plan and billing</Link>
                  <a href={SCOUT_STORE_LISTING_URL} target="_blank" rel="noopener noreferrer" className={row} style={{ color: 'var(--text)' }}><Puzzle size={16} aria-hidden="true" /> SCOUT in the Chrome Web Store</a>
                  {/* The MVP Video Kit, free on GitHub (lib/video-kit; Seb, 2026-12-20). */}
                  <a href={VIDEO_KIT_URL} target="_blank" rel="noopener noreferrer" className={row} style={{ color: 'var(--text)' }}><Clapperboard size={16} aria-hidden="true" /> MVP Video Kit on GitHub</a>
                  {tour?.tour && <button type="button" onClick={() => { acct.setOpen(false); tour.start() }} className={row} style={{ color: 'var(--text)' }}><Compass size={16} aria-hidden="true" /> Take the tour of this page</button>}
                  <Link href="/support" onClick={() => acct.setOpen(false)} className={row} style={{ color: 'var(--text)' }}><LifeBuoy size={16} aria-hidden="true" /> Help and support</Link>
                  <button type="button" onClick={onTheme} className={row} style={{ color: 'var(--text)' }}>{isDark ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />} {isDark ? 'Light mode' : 'Dark mode'}</button>
                  <div className="my-1" style={{ borderTop: '1px solid var(--border)' }} />
                  <button type="button" onClick={onLogout} className={row} style={{ color: 'var(--text)' }}><LogOut size={16} aria-hidden="true" /> Sign out</button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>
    </>
  )
}

/** The panel for the plan one step up: TRYBE MVP Plus for a Free member,
 *  MVP Affiliate Pro for a Plus member. When a locked page opened it, its
 *  first line says that page comes with the plan, only where that is true
 *  (lib/trybe-frame lockedLine). */
function UpgradePanel({ plan, page, onClose }: { plan: FramePlan; page: UpgradeWhy | null; onClose: () => void }) {
  const kind = frameUpgrade(plan)
  // A tool's own line is said only on the Plus panel it was written for.
  const why = page?.line ? (kind === 'plus' ? page.line : null) : page ? lockedLine({ plan, tab: page.tab, label: page.label }) : null
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', key)
    const was = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = was; back?.focus?.() }
  }, [onClose])
  const title = kind === 'plus' ? TRYBE_PLAN_NAME : 'MVP Affiliate Pro'
  const sub = kind === 'plus' ? 'Everything in TRYBE MVP Free stays. Plus gives you more of it, and every TRYBE page.' : 'Your TRYBE stays as it is. Pro opens the rest of MVP Affiliate.'
  const adds = kind === 'plus' ? PLUS_ADDS : PRO_ADDS
  return (
    <div className="fixed inset-0 z-[60] flex justify-end" style={{ background: 'rgba(8,15,16,0.45)' }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <aside role="dialog" aria-modal="true" aria-label={title} className="trybe-pro-panel h-full w-[480px] max-w-full flex flex-col" style={{ background: 'var(--surface)', borderLeft: '1px solid var(--border-2, var(--border))', boxShadow: '-20px 0 60px rgba(0,0,0,0.25)' }}>
        <div className={`${PRO_INK} px-6 pt-6 pb-5`}>
          <div className="flex items-start gap-3">
            <span className="trybe-pro-badge w-11 h-11 rounded-xl grid place-items-center shrink-0"><Sparkles size={22} aria-hidden="true" /></span>
            <div className="flex-1 min-w-0">
              <h2 className="text-[24px] font-extrabold leading-tight" style={{ color: 'inherit' }}>{title}</h2>
              <p className="text-[14px] mt-1 opacity-80">{sub}</p>
            </div>
            <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="opacity-70 hover:opacity-100 rounded-lg p-1"><X size={20} aria-hidden="true" /></button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-3">
          {why && <p className="mx-2 mt-1 mb-2 rounded-xl px-3 py-2.5 text-[14px] font-bold flex items-center gap-2" style={{ background: 'var(--surface-2, var(--surface-hover))', color: 'var(--text)' }}>{page?.line ? <Sparkles size={14} aria-hidden="true" className="shrink-0" style={{ color: 'var(--accent-text, var(--accent))' }} /> : <Lock size={14} aria-hidden="true" className="shrink-0" style={{ color: 'var(--accent-text, var(--accent))' }} />} {why}</p>}
          <p className="px-2 pt-1 pb-2 text-[12px] font-bold uppercase" style={{ color: 'var(--text-3, var(--text-faint))', letterSpacing: '0.08em' }}>{kind === 'plus' ? 'What Plus adds' : 'What you are missing'}</p>
          <ul>
            {adds.map((m) => { const Icon = ADD_ICON[m.key] || Star; return (
              <li key={m.key} className="flex items-start gap-3 px-2 py-2.5">
                <span className="w-9 h-9 rounded-lg grid place-items-center shrink-0" style={{ background: ADD_COLOR[m.key] || '#475569', color: '#fff' }}><Icon size={17} aria-hidden="true" /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-bold leading-tight flex items-center gap-1.5" style={{ color: 'var(--text)' }}>{m.title}{kind === 'pro' && <Lock size={12} aria-label="Pro" style={{ color: 'var(--text-3, var(--text-faint))' }} />}</p>
                  <p className="text-[13px] leading-snug mt-0.5" style={{ color: 'var(--text-2, var(--text-soft))' }}>{m.line}</p>
                </div>
              </li>
            ) })}
          </ul>
        </div>
        {kind === 'plus' ? <PlusFooter /> : <ProFooter plan={plan} onClose={onClose} />}
      </aside>
    </div>
  )
}

/** TRYBE MVP Plus: its price, and its own checkout button, which says the
 *  free days and what the card pays, or that this account already had them
 *  (components/trybe/TrybePlanButton). */
function PlusFooter() {
  return (
    <div className="px-6 pt-4 pb-6" style={{ borderTop: '1px solid var(--border)', color: 'var(--text)' }}>
      <p className="text-[15px]"><span className="text-[26px] font-extrabold" style={{ fontFamily: 'var(--font-sora), sans-serif' }}>${TRYBE_PLAN_PRICE.month}</span> a month</p>
      <div className="mt-3"><TrybePlanButton accent="var(--accent)" /></div>
    </div>
  )
}

/** MVP Affiliate Pro: its price, and the way to it. */
function ProFooter({ plan, onClose }: { plan: FramePlan; onClose: () => void }) {
  const offer = proOffer(plan)
  return (
    <div className="px-6 pt-4 pb-6" style={{ borderTop: '1px solid var(--border)' }}>
      <p className="text-[15px]" style={{ color: 'var(--text)' }}><span className="text-[26px] font-extrabold" style={{ fontFamily: 'var(--font-sora), sans-serif' }}>{offer.price}</span> a month <span style={{ color: 'var(--text-3, var(--text-faint))' }}>{offer.year}</span></p>
      <p className="text-[13px] mt-1 flex items-start gap-1.5" style={{ color: 'var(--text-2, var(--text-soft))' }}><Check size={14} className="mt-0.5 shrink-0" style={{ color: 'var(--accent-text, var(--accent))' }} aria-hidden="true" /> {offer.note}</p>
      <Link href={offer.href} onClick={onClose} className="mt-3 flex items-center justify-center gap-2 rounded-xl h-12 text-[15px] font-extrabold text-white" style={{ background: 'var(--accent)' }}>{offer.cta} <ArrowRight size={16} aria-hidden="true" /></Link>
      {offer.plusLink && <p className="text-[13px] mt-3 text-center" style={{ color: 'var(--text-2, var(--text-soft))' }}>Only want more TRYBE? <Link href={offer.plusLink.href} onClick={onClose} className="font-bold underline" style={{ color: 'var(--accent-text, var(--accent))' }}>{offer.plusLink.text}</Link></p>}
    </div>
  )
}
