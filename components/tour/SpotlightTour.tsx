'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE SPOTLIGHT TOUR (lib/spotlight-tour; Seb, 2026-12-04: "these types of
// tours where things get highlighted and explained step by step"). The page
// goes dim, the step's element is ringed in the accent, and a card beside it
// says what it is, with "2 of 9", Back, Next and Skip tour. Keys: Escape
// closes, the arrows move. The card takes the keyboard focus and keeps it
// while open. Nothing on the page can be pressed under it, so a tour never
// does anything by itself. People who ask for less motion get no movement.
// A tour that opened by itself also offers to stop tours opening by
// themselves (Take the tour still works on every page).

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { placeCard, resolveSteps, tourSeenKey, tourSelector, TOURS_OFF_KEY, type Box, type Tour } from '@/lib/spotlight-tour'

const PAD = 8
const CARD_W = 360

/** Remembered in this browser only; a browser that will not keep it shows the tour again, never breaks. */
export function tourSeen(id: string): boolean {
  try { return !!window.localStorage.getItem(tourSeenKey(id)) } catch { return false }
}
function markSeen(id: string) {
  try { window.localStorage.setItem(tourSeenKey(id), new Date().toISOString()) } catch { /* kept for this visit only */ }
}
/** Tours no longer open by themselves in this browser. */
export function toursOff(): boolean {
  try { return !!window.localStorage.getItem(TOURS_OFF_KEY) } catch { return false }
}
function turnToursOff() {
  try { window.localStorage.setItem(TOURS_OFF_KEY, new Date().toISOString()) } catch { /* this visit only */ }
}

// A data-tour name or a CSS selector (lib/spotlight-tour tourSelector); a selector the browser refuses finds nothing.
const find = (name: string) => { if (typeof document === 'undefined') return null; try { return document.querySelector<HTMLElement>(tourSelector(name)) } catch { return null } }
const visible = (el: HTMLElement | null) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 }

export default function SpotlightTour({ tour, open, onClose, auto = false }: { tour: Tour; open: boolean; onClose: (how: 'done' | 'skip') => void; /** It opened by itself: offer to stop that. */ auto?: boolean }) {
  const [i, setI] = useState(0)
  const [box, setBox] = useState<Box | null>(null)
  const [view, setView] = useState({ width: 1280, height: 800 })
  const [cardH, setCardH] = useState(220)
  const cardRef = useRef<HTMLDivElement | null>(null)
  const nextRef = useRef<HTMLButtonElement | null>(null)
  const still = useMemo(() => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, [])

  // The steps this page has, worked out once the page is drawn (never
  // before, when nothing on it can be found yet).
  const [steps, setSteps] = useState<ReturnType<typeof resolveSteps>>([])
  useEffect(() => {
    if (!open) { setSteps([]); return }
    setI(0)
    setSteps(resolveSteps(tour.steps, (n) => visible(find(n))))
  }, [open, tour])
  const step = steps.length ? steps[Math.min(i, steps.length - 1)] : undefined

  const close = useCallback((how: 'done' | 'skip') => { markSeen(tour.id); onClose(how) }, [onClose, tour.id])
  const next = useCallback(() => { if (i >= steps.length - 1) close('done'); else setI((n) => n + 1) }, [i, steps.length, close])
  const back = useCallback(() => setI((n) => Math.max(0, n - 1)), [])

  // Bring the lit element into view, then follow it while the page moves.
  useEffect(() => {
    if (!open || !step) return
    const el = step.at ? find(step.at) : null
    if (el) el.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' })
    let raf = 0
    const measure = () => {
      setView({ width: window.innerWidth, height: window.innerHeight })
      if (!el) { setBox(null); return }
      const r = el.getBoundingClientRect()
      setBox({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 })
    }
    // Every frame for the first moment (the scroll), then on resize and scroll.
    const until = Date.now() + 700
    const loop = () => { measure(); if (Date.now() < until) raf = requestAnimationFrame(loop) }
    loop()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true) }
  }, [open, step, still])

  useLayoutEffect(() => { if (cardRef.current) setCardH(cardRef.current.offsetHeight) }, [step, view.width])
  useEffect(() => { if (open) nextRef.current?.focus() }, [open, i, steps.length])

  // Keys, and the focus kept inside the card.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close('skip') }
      else if (e.key === 'ArrowRight') { e.preventDefault(); next() }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); back() }
      else if (e.key === 'Tab' && cardRef.current) {
        const f = Array.from(cardRef.current.querySelectorAll<HTMLElement>('button'))
        if (!f.length) return
        const at = f.indexOf(document.activeElement as HTMLElement)
        e.preventDefault()
        f[(at + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, close, next, back])

  if (!open || !step || typeof document === 'undefined') return null
  const width = Math.min(CARD_W, view.width - 24)
  const place = box ? placeCard(box, { width, height: cardH }, view) : null
  const move = still ? undefined : 'top 220ms ease, left 220ms ease, width 220ms ease, height 220ms ease'
  const titleId = `tour-title-${tour.id}`

  return createPortal(
    <div className="fixed inset-0 z-[1000]">
      {/* Nothing under the tour can be pressed. Dimmed in full when no element is lit. */}
      <div className="absolute inset-0" style={{ background: box ? 'transparent' : 'rgba(12, 10, 24, 0.55)' }} />
      {box && (
        <div aria-hidden="true" className="absolute pointer-events-none rounded-2xl"
          style={{ top: box.top, left: box.left, width: box.width, height: box.height, boxShadow: '0 0 0 9999px rgba(12, 10, 24, 0.55)', outline: '3px solid var(--accent)', outlineOffset: 0, transition: move }} />
      )}
      <div ref={cardRef} role="dialog" aria-modal="true" aria-labelledby={titleId}
        className="absolute rounded-2xl p-5 shadow-2xl"
        style={{ width, background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', transition: move,
          ...(place ? { top: place.top, left: place.left } : { top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }) }}>
        {place && (place.side === 'below' || place.side === 'above') && (
          <span aria-hidden="true" className="absolute w-3.5 h-3.5 rotate-45"
            style={{ left: place.arrowX - 7, background: 'var(--surface)', border: '1px solid var(--border)', ...(place.side === 'below' ? { top: -8, borderRight: 'none', borderBottom: 'none' } : { bottom: -8, borderLeft: 'none', borderTop: 'none' }) }} />
        )}
        {/* Beside a tall part (the menu), the arrow points sideways at it. */}
        {place && (place.side === 'right' || place.side === 'left') && (
          <span aria-hidden="true" className="absolute w-3.5 h-3.5 rotate-45"
            style={{ top: place.arrowY - 7, background: 'var(--surface)', border: '1px solid var(--border)', ...(place.side === 'right' ? { left: -8, borderRight: 'none', borderTop: 'none' } : { right: -8, borderLeft: 'none', borderBottom: 'none' }) }} />
        )}
        <div className="flex items-center justify-between gap-3">
          <span className="rounded-full px-2.5 py-0.5 text-[12.5px] font-bold tabular-nums" style={{ background: 'rgb(var(--brand-rgb) / 0.12)', color: 'var(--accent-text, var(--accent))' }}>{i + 1} of {steps.length}</span>
          <button type="button" onClick={() => close('skip')} aria-label="Close the tour" className="rounded-lg p-1.5" style={{ color: 'var(--text-2)' }}><X size={18} /></button>
        </div>
        <p id={titleId} className="text-[18px] font-extrabold leading-tight mt-2.5" style={{ textWrap: 'balance' as never }}>{step.title}</p>
        <p className="text-[14px] leading-relaxed mt-1.5" style={{ color: 'var(--text-2)' }}>{step.body}</p>
        <div className="mt-4 flex items-center gap-2">
          <button type="button" onClick={() => close('skip')} className="text-[13.5px] font-semibold mr-auto rounded-lg px-1 py-1" style={{ color: 'var(--text-2)' }}>Skip tour</button>
          {i > 0 && <button type="button" onClick={back} className="rounded-full px-4 py-2 text-[14px] font-bold" style={{ border: '1px solid var(--border)', color: 'var(--text)' }}>Back</button>}
          <button ref={nextRef} type="button" onClick={next} className="rounded-full px-5 py-2 text-[14px] font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2" style={{ background: 'var(--accent)', color: '#fff', outlineColor: 'var(--accent)' }}>{i >= steps.length - 1 ? 'Done' : 'Next'}</button>
        </div>
        {auto && <button type="button" onClick={() => { turnToursOff(); close('skip') }} className="mt-3 text-[12px] underline" style={{ color: 'var(--text-3, var(--text-2))' }}>Stop opening tours by themselves</button>}
      </div>
    </div>,
    document.body,
  )
}
