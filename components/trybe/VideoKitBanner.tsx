'use client'
// © 2026 Gominplanet / MVP Affiliate. Proprietary and confidential.
//
// THE MVP VIDEO KIT BANNER (Seb, 2026-12-20: "share the MVP Video Kit with all
// TrybeMVP Users.. as a link and banner that is prominent.. with details on
// what it is"). Shown at the top of TRYBE to every member who has TRYBE (TRYBE
// MVP Free, Plus, and Pro), and as one line on the phone page. Its words come
// from lib/video-kit. A member can fold it to one line; it never goes away, so
// the link is always one press from TRYBE.

import { useEffect, useState } from 'react'
import { Clapperboard, Github, ExternalLink, ChevronUp, ChevronDown, Monitor, Sparkles, ShieldCheck, RefreshCw } from 'lucide-react'
import { VERTICAL_KIT, type VideoKitInfo } from '@/lib/video-kit'

const FACT_ICON: Record<string, typeof Monitor> = { where: Monitor, needs: Sparkles, you: ShieldCheck, updates: RefreshCw }

const soft = { color: 'var(--text-2, var(--text-soft))' }
const faint = { color: 'var(--text-3, var(--text-faint))' }

/** `phone`: the one-line form only, since the kit is downloaded on a computer.
 *  `kit`: the vertical kit for TRYBE (the default), or the horizontal kit for
 *  YouTube and Amazon reviews, which MVP shows to Pro members (lib/video-kit). */
export default function VideoKitBanner({ phone = false, kit = VERTICAL_KIT }: { phone?: boolean; kit?: VideoKitInfo }) {
  const [small, setSmall] = useState(false)
  useEffect(() => {
    try { setSmall(localStorage.getItem(kit.bannerKey) === 'small') } catch { /* storage blocked: shown in full */ }
  }, [kit.bannerKey])
  const fold = (to: boolean) => {
    setSmall(to)
    try { if (to) localStorage.setItem(kit.bannerKey, 'small'); else localStorage.removeItem(kit.bannerKey) } catch { /* this view only */ }
  }

  if (phone || small) {
    return (
      <section aria-label={kit.name} className="rounded-2xl border px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-2"
        style={{ borderColor: 'rgb(var(--brand-rgb) / 0.35)', background: 'rgb(var(--brand-rgb) / 0.06)', color: 'var(--text)' }}>
        <span className="w-8 h-8 rounded-lg grid place-items-center shrink-0 text-white" style={{ background: 'var(--accent)' }}><Clapperboard size={16} aria-hidden="true" /></span>
        <p className="flex-1 min-w-[14rem] text-[14px] font-semibold leading-snug">
          {kit.smallLine}
          {phone && <span className="block text-[12.5px] font-normal mt-0.5" style={soft}>Download it on your Mac or PC; it runs there.</span>}
        </p>
        <a href={kit.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-[13.5px] font-bold underline" style={{ color: 'var(--accent-text, var(--accent))' }}>
          {phone ? `See the ${kit.name} on GitHub` : kit.shortLinkText} <ExternalLink size={13} aria-hidden="true" />
        </a>
        {!phone && (
          <button type="button" onClick={() => fold(false)} className="inline-flex items-center gap-1 text-[12.5px] font-semibold rounded-lg px-2 py-1 hover:bg-[var(--surface-2,var(--surface-hover))]" style={soft}>
            What it is <ChevronDown size={13} aria-hidden="true" />
          </button>
        )}
      </section>
    )
  }

  return (
    <section aria-labelledby={`${kit.key}-kit-title`} className="rounded-2xl border overflow-hidden"
      style={{ borderColor: 'rgb(var(--brand-rgb) / 0.4)', background: 'linear-gradient(135deg, rgb(var(--brand-rgb) / 0.12), rgb(var(--brand-rgb) / 0.03) 60%), var(--surface)', color: 'var(--text)' }}>
      <div className="px-4 sm:px-6 pt-5 pb-5 sm:pb-6">
        <div className="flex items-start gap-3 sm:gap-4">
          <span className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl grid place-items-center shrink-0 text-white shadow-sm" style={{ background: 'var(--accent)' }}>
            <Clapperboard size={22} aria-hidden="true" />
          </span>
          <div className="flex-1 min-w-0">
            <p className="text-[11.5px] font-bold uppercase" style={{ ...faint, letterSpacing: '0.09em' }}>{kit.name} &middot; {kit.tag}</p>
            <h2 id={`${kit.key}-kit-title`} className="text-[20px] sm:text-[23px] font-extrabold leading-tight mt-1" style={{ fontFamily: 'var(--font-sora), sans-serif', textWrap: 'balance' }}>{kit.title}</h2>
            <p className="text-[14.5px] leading-relaxed mt-1.5 max-w-[72ch]" style={soft}>{kit.line}</p>
          </div>
          <button type="button" onClick={() => fold(true)} aria-label={`Fold the ${kit.name} banner to one line`}
            className="shrink-0 inline-flex items-center gap-1 text-[12.5px] font-semibold rounded-lg px-2 py-1 hover:bg-[var(--surface-2,var(--surface-hover))]" style={soft}>
            <span className="hidden sm:inline">Show less</span> <ChevronUp size={14} aria-hidden="true" />
          </button>
        </div>

        <ul className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {kit.facts.map((f) => {
            const Icon = FACT_ICON[f.key] || Sparkles
            return (
              <li key={f.key} className="rounded-xl px-3 py-2.5 flex items-start gap-2.5" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
                <Icon size={16} className="mt-0.5 shrink-0" style={{ color: 'var(--accent-text, var(--accent))' }} aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-bold leading-tight">{f.title}</span>
                  <span className="block text-[12.5px] leading-snug mt-0.5" style={soft}>{f.line}</span>
                </span>
              </li>
            )
          })}
        </ul>

        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <a href={kit.url} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-xl px-4 py-2 min-h-[44px] text-[14.5px] font-extrabold text-white shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
            style={{ background: 'var(--accent)' }}>
            <Github size={17} aria-hidden="true" /> {kit.linkText} <ExternalLink size={14} aria-hidden="true" />
          </a>
          <p className="text-[12.5px] leading-snug flex-1 min-w-[16rem] max-w-[60ch]" style={faint}>{kit.downloadHint}</p>
        </div>
      </div>
    </section>
  )
}
