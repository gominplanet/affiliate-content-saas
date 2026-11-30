// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TOP 100 STRIP on the TRYBE sales page (lib/trybe-strip): the brands in
// TRYBE's Top 100 on MVP's last saved day, as phone-shaped cards drifting
// left, each with its place, its move, its category, MVP's verdict and score,
// and a drawn bar where the name would be. The names never reach the page.
// CSS only (no script): it stops on hover and stays still for anyone who asks
// their device for less motion, scrolling by hand instead.

import { ArrowUp, ArrowDown, Flame } from 'lucide-react'
import type { StripItem } from '@/lib/trybe-strip'

const VERDICT_TONE: Record<StripItem['verdict'], { bg: string; fg: string }> = {
  strong: { bg: 'rgba(22,163,74,0.14)', fg: '#15803D' },
  good: { bg: 'rgba(22,163,74,0.09)', fg: '#15803D' },
  look: { bg: 'rgba(217,119,6,0.13)', fg: '#B45309' },
  skip: { bg: 'rgba(28,25,23,0.07)', fg: '#57534E' },
  unknown: { bg: 'rgba(28,25,23,0.07)', fg: '#57534E' },
}

/** A soft hue per category, the same every day. */
function hueOf(s: string | null): number {
  let h = 0
  for (const ch of s || 'TRYBE') h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}

function Card({ it }: { it: StripItem }) {
  const h = hueOf(it.category)
  const tone = VERDICT_TONE[it.verdict]
  return (
    <div className="shrink-0 w-[168px] h-[298px] rounded-[22px] p-3.5 flex flex-col justify-between relative overflow-hidden"
      style={{ background: `linear-gradient(165deg, hsl(${h} 46% 94%), hsl(${(h + 28) % 360} 38% 84%))`, border: '1px solid rgba(28,25,23,0.08)', boxShadow: '0 1px 3px rgba(28,25,23,0.05), 0 14px 30px -16px rgba(28,25,23,0.28)' }}>
      <div className="flex items-start justify-between">
        <span className="rounded-full px-2.5 py-1 text-[13px] font-extrabold tabular-nums text-white" style={{ background: '#1C1917' }}>#{it.rank}</span>
        {it.move != null && it.move !== 0 && (
          <span className="inline-flex items-center gap-0.5 rounded-full px-2 py-1 text-[11.5px] font-bold tabular-nums" style={{ background: 'rgba(255,255,255,0.75)', color: it.move > 0 ? '#15803D' : '#B91C1C' }}>
            {it.move > 0 ? <ArrowUp size={11} /> : <ArrowDown size={11} />}{Math.abs(it.move)}
          </span>
        )}
      </div>
      <div className="flex flex-col items-center text-center gap-2">
        <span className="text-[10.5px] font-extrabold uppercase tracking-[0.14em]" style={{ color: `hsl(${h} 35% 30%)` }}>{it.category || 'TRYBE brand'}</span>
        {/* Where the name would be: a drawn bar, not a hidden word. */}
        <span aria-hidden className="block h-3.5 w-24 rounded-full" style={{ background: `linear-gradient(90deg, hsl(${h} 30% 62%), hsl(${h} 25% 72%))`, filter: 'blur(2.5px)' }} />
        <span aria-hidden className="block h-2.5 w-16 rounded-full" style={{ background: `hsl(${h} 25% 74%)`, filter: 'blur(2px)' }} />
      </div>
      <div className="rounded-2xl p-2.5 flex flex-col gap-1.5" style={{ background: 'rgba(255,255,255,0.82)' }}>
        <div className="flex items-baseline justify-between gap-1">
          <span className="text-[26px] leading-none font-extrabold tabular-nums" style={{ color: '#1C1917' }}>{it.score}</span>
          <span className="text-[10px] font-bold uppercase tracking-[0.1em]" style={{ color: '#78716C' }}>MVP score</span>
        </div>
        <span className="rounded-md px-1.5 py-0.5 text-[11px] font-bold leading-tight" style={{ background: tone.bg, color: tone.fg }}>{it.verdictWords}</span>
        <span className="text-[11px] inline-flex items-center gap-1" style={{ color: '#57534E' }}>
          <Flame size={11} />{it.days > 1 ? `${it.days} days running` : 'New today'}{it.paid ? ` · ${it.paid} paid` : ''}
        </span>
      </div>
    </div>
  )
}

export default function TopStrip({ items, day }: { items: StripItem[]; day: string | null }) {
  if (items.length < 6) return null
  return (
    <section aria-label="TRYBE's Top 100, as MVP scores it" className="py-10 sm:py-14 overflow-hidden" style={{ background: 'linear-gradient(180deg, #FBF7F2 0%, #F6EDE4 100%)' }}>
      <style>{`
        @keyframes mvpStrip { from { transform: translateX(0) } to { transform: translateX(-50%) } }
        .mvp-strip-track { animation: mvpStrip 70s linear infinite; }
        .mvp-strip:hover .mvp-strip-track { animation-play-state: paused; }
        @media (prefers-reduced-motion: reduce) {
          .mvp-strip-track { animation: none; }
          .mvp-strip { overflow-x: auto; }
        }
      `}</style>
      <div className="mvp-strip relative" style={{ maskImage: 'linear-gradient(90deg, transparent, #000 6%, #000 94%, transparent)', WebkitMaskImage: 'linear-gradient(90deg, transparent, #000 6%, #000 94%, transparent)' }}>
        <div className="mvp-strip-track flex gap-4 w-max px-4">
          {[...items, ...items].map((it, i) => <Card key={`${it.rank}-${i}`} it={it} />)}
        </div>
      </div>
      <p className="text-center mt-7 text-[14.5px] px-5" style={{ color: '#78716C' }}>
        From TRYBE&apos;s Top 100{day ? `, ${day}` : ''}. <b style={{ color: '#1C1917' }}>MVP scores every brand in it</b>, and every brand you could work with.
      </p>
    </section>
  )
}
