'use client'
// © 2026 Gominplanet / MVP Affiliate. Proprietary and confidential.
//
// THE MVP VIDEO KIT AS ONE BUTTON (Seb, 2026-12-22, option B of the TRYBE page
// top). The big banner made the top of TRYBE too long before the menu, so the
// kit is a button at the top instead: in the TRYBE-only app's top bar, and
// beside Your week for Pro. It never goes away, and pressing it says what the
// kit is, with the same words and the GitHub link the banner had
// (lib/video-kit), so a member still learns what it is before leaving MVP.

import { useEffect, useRef, useState } from 'react'
import { Clapperboard, Github, ExternalLink, X, Monitor, Sparkles, ShieldCheck, RefreshCw } from 'lucide-react'
import { VERTICAL_KIT, type VideoKitInfo } from '@/lib/video-kit'

const FACT_ICON: Record<string, typeof Monitor> = { where: Monitor, needs: Sparkles, you: ShieldCheck, updates: RefreshCw }
const soft = { color: 'var(--text-2, var(--text-soft))' }
const faint = { color: 'var(--text-3, var(--text-faint))' }

/** `compact`: the icon alone on a small screen (the top bar). */
export default function VideoKitButton({ kit = VERTICAL_KIT, compact = false }: { kit?: VideoKitInfo; compact?: boolean }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('mousedown', down); window.addEventListener('keydown', key)
    return () => { window.removeEventListener('mousedown', down); window.removeEventListener('keydown', key) }
  }, [open])
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={`${kit.name}: what it is, and where to get it`}
        className="inline-flex items-center gap-1.5 rounded-xl px-3 h-10 text-[13.5px] font-bold border whitespace-nowrap focus-visible:outline focus-visible:outline-2"
        style={{ borderColor: 'rgb(var(--brand-rgb) / 0.4)', background: 'rgb(var(--brand-rgb) / 0.07)', color: 'var(--accent-text, var(--accent))' }}>
        <Clapperboard size={16} aria-hidden="true" />
        <span className={compact ? 'hidden lg:inline' : ''}>Video Kit</span>
      </button>
      {open && (
        <div role="dialog" aria-label={kit.name} className="absolute right-0 top-12 w-[380px] max-w-[92vw] rounded-2xl p-4 z-50"
          style={{ background: 'var(--surface)', border: '1px solid var(--border-2, var(--border))', boxShadow: '0 18px 50px rgba(0,0,0,0.22)', color: 'var(--text)' }}>
          <div className="flex items-start gap-2">
            <p className="flex-1 text-[11.5px] font-bold uppercase" style={{ ...faint, letterSpacing: '0.09em' }}>{kit.name} &middot; {kit.tag}</p>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="rounded-lg p-0.5 -mt-0.5" style={faint}><X size={16} aria-hidden="true" /></button>
          </div>
          <p className="text-[16.5px] font-extrabold leading-snug mt-1" style={{ fontFamily: 'var(--font-sora), sans-serif', textWrap: 'balance' }}>{kit.title}</p>
          <p className="text-[13px] leading-relaxed mt-1.5" style={soft}>{kit.line}</p>
          <ul className="mt-3 space-y-2">
            {kit.facts.map((f) => {
              const Icon = FACT_ICON[f.key] || Sparkles
              return (
                <li key={f.key} className="flex items-start gap-2">
                  <Icon size={15} className="mt-0.5 shrink-0" style={{ color: 'var(--accent-text, var(--accent))' }} aria-hidden="true" />
                  <span className="min-w-0 text-[12.5px] leading-snug"><b>{f.title}.</b> <span style={soft}>{f.line}</span></span>
                </li>
              )
            })}
          </ul>
          <a href={kit.url} target="_blank" rel="noopener noreferrer"
            className="mt-4 flex items-center justify-center gap-2 rounded-xl px-4 min-h-[44px] text-[14px] font-extrabold text-white"
            style={{ background: 'var(--accent)' }}>
            <Github size={16} aria-hidden="true" /> {kit.linkText} <ExternalLink size={13} aria-hidden="true" />
          </a>
          <p className="text-[12px] leading-snug mt-2" style={faint}>{kit.downloadHint}</p>
        </div>
      )}
    </div>
  )
}
