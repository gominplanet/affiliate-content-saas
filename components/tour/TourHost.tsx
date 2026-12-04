'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TOURS ON EVERY PAGE, AND A TOUR OF MVP ITSELF (Seb, 2026-12-04: "add tours
// to it all where you can", then "continue with the tour of everything").
// One host around the app's frame knows where the member is: the page's
// address ('page:/clip-factory'), or a place a page names for itself
// (TRYBE's tabs say 'trybe:deadlines'). Where that place has a tour
// (lib/tours), the page header shows Take the tour (TourButton, drawn by
// PageHero). The tour of MVP (lib/tours 'app': the menu, search, the blog
// switcher, alerts, the account) starts from Tour of MVP in the menu.
//
// EASY TO FIND (Seb, 2026-12-04: "make the tour button bigger and visible so
// people that are lost know where to get info and steps"): Take the tour is a
// big filled button in the header that pulses until that tour is taken, and
// when it scrolls out of sight (or a page has no tour of its own) a floating
// Lost? Take the tour stays in the corner (FloatingTourButton).
//
// By itself, once, for an account made in the last 14 days: the tour of MVP
// first, then each page's tour on the first visit after it, unless the member
// asked tours to stop opening by themselves. A page's tour never opens on a
// locked preview. The tours load after the page, in their own file.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { Compass, HelpCircle } from 'lucide-react'
import SpotlightTour, { tourSeen, toursOff } from '@/components/tour/SpotlightTour'
import { isNewAccount, type Tour } from '@/lib/spotlight-tour'
import { placeOfPath } from '@/lib/tours/place'
import { createBrowserClient } from '@/lib/supabase/client'

/** The place of the tour of MVP itself. */
export const APP_PLACE = 'app'

interface TourCtx {
  tour: Tour | null; app: Tour | null; start: () => void; startApp: () => void; setPlace: (place: string | null) => void
  /** This page's tour, or the tour of MVP, was taken in this browser. */
  seen: { page: boolean; app: boolean }
  /** A tour is open now (the floating button steps aside). */
  showing: boolean
  /** The header's Take the tour is on screen (the floating button waits). */
  headerInView: boolean; setHeaderInView: (v: boolean) => void
}
const Ctx = createContext<TourCtx | null>(null)

// Asked once a visit: is this account new enough for tours to open by themselves?
let newAsk: Promise<boolean> | null = null
// Not known (signed out, no answer) is not new: no tour opens by surprise.
const isNew = () => (newAsk ??= (async () => {
  try { const { data } = await createBrowserClient().auth.getUser(); return isNewAccount(data.user?.created_at) } catch { return false }
})())

export default function TourHost({ children, off = false }: { children: ReactNode; /** A locked preview: no page tour. */ off?: boolean }) {
  const pathname = usePathname() || ''
  const [named, setNamed] = useState<string | null>(null)
  const place = named ?? placeOfPath(pathname)
  const [tours, setTours] = useState<Record<string, Tour> | null>(null)
  useEffect(() => {
    let gone = false
    import('@/lib/tours').then((m) => { if (!gone) setTours(m.TOURS) }).catch(() => { if (!gone) setTours({}) })
    return () => { gone = true }
  }, [])
  const tour = !off && tours ? tours[place] ?? null : null
  const app = tours ? tours[APP_PLACE] ?? null : null

  const [open, setOpen] = useState<'page' | 'app' | null>(null)
  const [auto, setAuto] = useState(false)
  // A new place closes a page's tour left open on the last one.
  useEffect(() => { setOpen((o) => (o === 'page' ? null : o)) }, [place])

  // By itself, once per tour, for a new account: the tour of MVP before any page's.
  const asked = useRef(new Set<string>())
  useEffect(() => {
    const first = app && !tourSeen(app.id) ? app : tour && !tourSeen(tour.id) ? tour : null
    if (!first || asked.current.has(first.id) || toursOff()) return
    let gone = false
    let wait: ReturnType<typeof setTimeout> | undefined
    void isNew().then((yes) => {
      if (gone) return
      asked.current.add(first.id)
      if (yes) wait = setTimeout(() => { if (!gone) { setAuto(true); setOpen(first === app ? 'app' : 'page') } }, 1500)
    })
    return () => { gone = true; if (wait) clearTimeout(wait) }
  }, [tour, app])

  const start = useCallback(() => { setAuto(false); setOpen('page') }, [])
  const startApp = useCallback(() => { setAuto(false); setOpen('app') }, [])
  // Read after the page is drawn (the browser's memory), and again when a tour closes.
  const [seen, setSeen] = useState({ page: true, app: true })
  useEffect(() => { setSeen({ page: !tour || tourSeen(tour.id), app: !app || tourSeen(app.id) }) }, [tour, app, open])
  const [headerInView, setHeaderInView] = useState(false)
  const showing = open === 'app' ? app : open === 'page' ? tour : null
  const value = useMemo<TourCtx>(() => ({ tour, app, start, startApp, setPlace: setNamed, seen, showing: !!showing, headerInView, setHeaderInView }), [tour, app, start, startApp, seen, showing, headerInView])
  return (
    <Ctx.Provider value={value}>
      {children}
      <FloatingTourButton />
      {showing && <SpotlightTour key={showing.id} tour={showing} open auto={auto} onClose={() => setOpen(null)} />}
    </Ctx.Provider>
  )
}

/** The tour of where the member is, and a way to start it; null outside the host. */
export function useTour(): TourCtx | null { return useContext(Ctx) }

/** A page that is several places in one (TRYBE's tabs) names the one it shows. */
export function useTourPlace(place: string | null) {
  const c = useContext(Ctx)
  const set = c?.setPlace
  useEffect(() => {
    if (!set) return
    set(place)
    return () => set(null)
  }, [set, place])
}

/** Take the tour, big and filled, shown only where there is one. It pulses
 *  until this page's tour is taken, and tells the host when it is on screen. */
export function TourButton({ className = '' }: { className?: string }) {
  const c = useTour()
  const ref = useRef<HTMLButtonElement | null>(null)
  const report = c?.setHeaderInView
  const has = !!c?.tour
  useEffect(() => {
    const el = ref.current
    if (!el || !report || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => report(e.isIntersecting), { threshold: 0.5 })
    io.observe(el)
    return () => { io.disconnect(); report(false) }
  }, [report, has])
  if (!c?.tour) return null
  return (
    <button ref={ref} type="button" data-tour="tour-again" onClick={c.start} title="See how this page works, step by step"
      className={`relative inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[14px] font-bold shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${className}`}
      style={{ background: 'var(--accent)', color: '#fff', outlineColor: 'var(--accent)' }}>
      {!c.seen.page && <span aria-hidden="true" className="absolute inset-0 rounded-xl motion-safe:animate-ping" style={{ background: 'var(--accent)', opacity: 0.35 }} />}
      <Compass size={17} className="relative" /> <span className="relative">Take the tour</span>
    </button>
  )
}

/** LOST? TAKE THE TOUR, in the corner of every page: this page's tour when it
 *  has one, else the tour of MVP. Hidden while the header's own button is on
 *  screen (one button at a time) and while a tour is open. */
export function FloatingTourButton() {
  const c = useTour()
  if (!c || c.showing || (c.tour && c.headerInView) || (!c.tour && !c.app)) return null
  const page = !!c.tour
  const fresh = page ? !c.seen.page : !c.seen.app
  return (
    <button type="button" data-tour="tour-float" onClick={page ? c.start : c.startApp}
      title={page ? 'See how this page works, step by step' : 'A tour of how MVP is laid out'}
      aria-label={page ? 'Lost? Take the tour of this page' : 'Lost? Take the tour of MVP'}
      className="fixed z-30 right-4 bottom-20 sm:right-6 sm:bottom-6 inline-flex items-center gap-2 rounded-full pl-3.5 pr-4 py-3 text-[14px] font-bold shadow-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
      style={{ background: 'var(--accent)', color: '#fff', outlineColor: 'var(--accent)' }}>
      {fresh && <span aria-hidden="true" className="absolute inset-0 rounded-full motion-safe:animate-ping" style={{ background: 'var(--accent)', opacity: 0.3 }} />}
      <HelpCircle size={19} className="relative" />
      <span className="relative hidden sm:inline">Lost? {page ? 'Take the tour' : 'Tour of MVP'}</span>
      <span className="relative sm:hidden">Tour</span>
    </button>
  )
}

/** Tour of MVP, in the menu above the account (an icon alone when the menu is folded). */
export function AppTourButton({ collapsed = false }: { collapsed?: boolean }) {
  const c = useTour()
  if (!c?.app) return null
  return (
    <div className="px-3 pb-2">
      <button type="button" data-tour="app-tour-start" onClick={c.startApp} title="A tour of how MVP is laid out"
        className={`w-full inline-flex items-center gap-2 rounded-xl px-3 py-2.5 text-[14px] font-bold ${collapsed ? 'justify-center' : ''}`}
        style={{ color: 'var(--accent-text, var(--accent))', background: 'rgb(var(--brand-rgb) / 0.12)', border: '1px solid rgb(var(--brand-rgb) / 0.35)' }}
        aria-label="Tour of MVP">
        <Compass size={17} />{!collapsed && 'Tour of MVP'}
      </button>
    </div>
  )
}
