'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE'S NEW LOOK, IN MVP'S OWN COLOURS (Seb, 2026-12-04: "the row of tiles
// at the top ... an approval rate gauge ... Let's take it and bring it in").
// The pieces: a row of tiles, a half-circle gauge in parts, and a status
// pill. The sums are lib/trybe-look.

import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { gaugeArcs, arcPath, PILL_COLORS, type GaugePart, type SamplePill } from '@/lib/trybe-look'
import { ui } from '@/components/labs/trybe-ui'

export interface Tile {
  key: string
  icon: ReactNode
  label: string
  /** The number, or null when it was not read (said as "Not read", never 0). */
  value: string | null
  line?: string | null
  /** Opens the page behind the number. */
  onClick?: () => void
  /** Drawn in the accent, as TRYBE draws its Wallet. */
  accent?: boolean
  /** Something waits here (a late sample, an invite). */
  hot?: boolean
}

/** A row of tiles, each one a number and what it opens. */
export function StatTiles({ tiles }: { tiles: Tile[] }) {
  return (
    <div className={`grid grid-cols-2 sm:grid-cols-3 ${tiles.length >= 6 ? 'xl:grid-cols-6' : tiles.length >= 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'} gap-3`}>
      {tiles.map((t) => {
        const inner = (
          <>
            <span className="flex items-center gap-2 text-[13px] font-semibold" style={t.accent ? { color: 'var(--accent-text, var(--accent))' } : ui.mid}>
              {t.icon ? <span aria-hidden="true" className="shrink-0 inline-flex">{t.icon}</span> : null}
              <span className="truncate">{t.label}</span>
              {t.onClick && <ChevronRight size={14} className="ml-auto shrink-0" style={ui.soft} />}
            </span>
            <span className="block mt-2 leading-none" style={{ ...ui.num, fontSize: t.value == null ? 15 : 28, fontWeight: t.value == null ? 600 : 750, color: t.value == null ? 'var(--text-3)' : t.accent ? 'var(--accent-text, var(--accent))' : t.hot ? '#DC2626' : 'var(--text)' }}>
              {t.value ?? 'Not read'}
            </span>
            {t.line && <span className="block mt-1.5 text-[12px] leading-snug" style={ui.soft}>{t.line}</span>}
          </>
        )
        const style = {
          background: t.accent ? 'rgb(var(--brand-rgb) / 0.08)' : 'var(--surface)',
          border: `1px solid ${t.hot ? 'rgba(220,38,38,0.45)' : t.accent ? 'rgb(var(--brand-rgb) / 0.30)' : 'var(--border)'}`,
          borderRadius: 18,
        }
        return t.onClick
          // Top aligned: a button centres what is in it, and a tile with a
          // two-line note sat higher than its neighbours.
          ? <button key={t.key} type="button" onClick={t.onClick} className="text-left p-4 min-w-0 flex flex-col justify-start transition-transform hover:-translate-y-px focus-visible:outline focus-visible:outline-2" style={style}>{inner}</button>
          : <div key={t.key} className="p-4 min-w-0 flex flex-col justify-start" style={style}>{inner}</div>
      })}
    </div>
  )
}

/** A half circle split into its parts, the big number inside and a line under it. */
export function SegmentGauge({ parts, big, caption, size = 240, label }: { parts: GaugePart[]; big: ReactNode; caption?: ReactNode; size?: number; label: string }) {
  const stroke = Math.round(size / 13)
  const r = (size - stroke) / 2
  const cx = size / 2, cy = r + stroke / 2
  const h = Math.round(cy + stroke / 2 + 4)
  const arcs = gaugeArcs(parts)
  return (
    <div className="relative shrink-0" style={{ width: size, height: h }} role="img" aria-label={label}>
      <svg width={size} height={h} viewBox={`0 0 ${size} ${h}`}>
        <path d={arcPath(cx, cy, r, 0, 180)} fill="none" stroke="var(--surface-2)" strokeWidth={stroke} strokeLinecap="round" />
        {arcs.map((a, i) => (
          <path key={a.key} d={arcPath(cx, cy, r, a.from, a.to)} fill="none" stroke={a.color} strokeWidth={stroke}
            strokeLinecap={i === 0 || i === arcs.length - 1 ? 'round' : 'butt'} />
        ))}
      </svg>
      <div className="absolute left-0 right-0 flex flex-col items-center" style={{ bottom: 2 }}>
        <span className="leading-none" style={{ ...ui.num, ...ui.text, fontSize: size * 0.19, fontWeight: 750 }}>{big}</span>
        {caption && <span className="text-[12.5px] mt-1.5" style={ui.mid}>{caption}</span>}
      </div>
    </div>
  )
}

/** HOW FAR PEOPLE WATCH (TRYBE sends it, its page does not draw it): the
 *  share of viewers still watching at each point of a video. */
export function RetentionChart({ points, height = 130 }: { points: Array<{ at: number; pct: number }>; height?: number }) {
  if (points.length < 2) return null
  const W = 520, H = height, L = 34, R = 10, T = 10, B = 22
  const x = (at: number) => L + (at / 100) * (W - L - R)
  const y = (pct: number) => T + (1 - Math.min(100, Math.max(0, pct)) / 100) * (H - T - B)
  const line = points.map((p) => `${x(p.at)},${y(p.pct)}`).join(' ')
  const area = `${x(points[0].at)},${y(0)} ${line} ${x(points[points.length - 1].at)},${y(0)}`
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`Viewers still watching: ${points.map((p) => `${Math.round(p.pct)}% at ${p.at}%`).join(', ')}`}>
      {[0, 50, 100].map((g) => (
        <g key={g}>
          <line x1={L} x2={W - R} y1={y(g)} y2={y(g)} stroke="var(--border)" strokeDasharray={g ? '3 4' : undefined} />
          <text x={L - 6} y={y(g) + 4} textAnchor="end" fontSize="11" fill="var(--text-3)">{g}%</text>
        </g>
      ))}
      <polygon points={area} fill="rgb(var(--brand-rgb) / 0.12)" />
      <polyline points={line} fill="none" stroke="var(--accent)" strokeWidth={2.5} strokeLinejoin="round" />
      {points.map((p) => (
        <g key={p.at}>
          <circle cx={x(p.at)} cy={y(p.pct)} r={3.5} fill="var(--accent)" />
          {p.at > 0 && <text x={x(p.at)} y={y(p.pct) - 8} textAnchor="middle" fontSize="11" fontWeight={600} fill="var(--text-2)">{Math.round(p.pct)}%</text>}
          {/* Quarter marks only along the bottom: 95% sat on top of End. */}
          {p.at % 25 === 0 && <text x={x(p.at)} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--text-3)">{p.at === 0 ? 'Start' : p.at === 100 ? 'End' : `${p.at}%`}</text>}
        </g>
      ))}
    </svg>
  )
}

/** A sample's status, coloured as TRYBE colours it. */
export function StatusPill({ pill }: { pill: SamplePill }) {
  const c = PILL_COLORS[pill.tone]
  return (
    <span className="shrink-0 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px] font-semibold whitespace-nowrap" style={{ background: c.bg, color: c.fg }}>
      <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full" style={{ background: c.fg }} />
      {pill.label}
    </span>
  )
}
