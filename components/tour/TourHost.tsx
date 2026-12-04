'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TOURS ON EVERY PAGE (Seb, 2026-12-04: "add tours to it all where you can").
// One host in the app's shell knows where the member is: the page's address
// ('page:/clip-factory'), or a place a page names for itself (TRYBE's tabs
// say 'trybe:deadlines'). When that place has a tour (lib/tours), the page
// header shows Take the tour (TourButton, drawn by PageHero), and the tour
// opens by itself once for an account made in the last 14 days, unless the
// member asked tours to stop opening by themselves. Never on a page shown as
// a locked preview. The tours load after the page, in their own file.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { Compass } from 'lucide-react'
import SpotlightTour, { tourSeen, toursOff } from '@/components/tour/SpotlightTour'
import { isNewAccount, type Tour } from '@/lib/spotlight-tour'
import { placeOfPath } from '@/lib/tours/place'
import { createBrowserClient } from '@/lib/supabase/client'

interface TourCtx { tour: Tour | null; start: () => void; setPlace: (place: string | null) => void }
const Ctx = createContext<TourCtx | null>(null)

// Asked once a visit: is this account new enough for tours to open by themselves?
let newAsk: Promise<boolean> | null = null
// Not known (signed out, no answer) is not new: no tour opens by surprise.
const isNew = () => (newAsk ??= (async () => {
  try { const { data } = await createBrowserClient().auth.getUser(); return isNewAccount(data.user?.created_at) } catch { return false }
})())

export default function TourHost({ children, off = false }: { children: ReactNode; /** A locked preview: no tours. */ off?: boolean }) {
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

  const [open, setOpen] = useState(false)
  const [auto, setAuto] = useState(false)
  // A new place closes a tour left open on the last one.
  useEffect(() => { setOpen(false) }, [place])

  // By itself, once per tour, for a new account.
  const asked = useRef(new Set<string>())
  useEffect(() => {
    if (!tour || asked.current.has(tour.id) || tourSeen(tour.id) || toursOff()) return
    let gone = false
    let wait: ReturnType<typeof setTimeout> | undefined
    void isNew().then((yes) => {
      if (gone) return
      asked.current.add(tour.id)
      if (yes) wait = setTimeout(() => { if (!gone) { setAuto(true); setOpen(true) } }, 1500)
    })
    return () => { gone = true; if (wait) clearTimeout(wait) }
  }, [tour])

  const start = useCallback(() => { setAuto(false); setOpen(true) }, [])
  const value = useMemo<TourCtx>(() => ({ tour, start, setPlace: setNamed }), [tour, start])
  return (
    <Ctx.Provider value={value}>
      {children}
      {tour && <SpotlightTour tour={tour} open={open} auto={auto} onClose={() => setOpen(false)} />}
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

/** Take the tour, shown only where there is one. */
export function TourButton({ className = '' }: { className?: string }) {
  const c = useTour()
  if (!c?.tour) return null
  return (
    <button type="button" data-tour="tour-again" onClick={c.start}
      className={`inline-flex items-center gap-1.5 text-[12.5px] font-semibold rounded-lg px-2.5 py-1.5 ${className}`}
      style={{ color: 'var(--accent-text, var(--accent))', border: '1px solid rgb(var(--brand-rgb) / 0.30)', background: 'var(--surface)' }}>
      <Compass size={14} /> Take the tour
    </button>
  )
}
