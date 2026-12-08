// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TRYBE MVP+ LOGO (Seb, 2026-12-08: "only for the logo, it would be cool
// to have TRYBE MVP with the plus stylized. And anytime we talk or write about
// it, then yes, the full word ... Once we get onto TRYBE from MVP, we should
// have that little plus if people are obviously plus members"). He picked a
// navy plus on a gold badge: MVP's own, and well apart from TRYBE's own logo.
//
// Drawn from the shapes in lib/brand/trybe-mvp-logo (made by
// scripts/brand/trybe-mvp-logo.cjs), so it looks the same on every screen.
// The letters take the text colour unless `ink` is given, so the logo follows
// light and dark. Its name for screen readers is the full word: "TRYBE MVP
// Plus", or "TRYBE MVP" without the badge.

import type { CSSProperties } from 'react'
import { TRYBE_MVP_LETTERS, TRYBE_MVP_LOGO, TRYBE_MVP_COLOURS, TRYBE_MVP_PLUS } from '@/lib/brand/trybe-mvp-logo'

const GOLD_ID = 'trybe-mvp-gold'

function Gold() {
  return (
    <linearGradient id={GOLD_ID} x1="1" y1="0" x2="0" y2="1">
      <stop offset="0" stopColor={TRYBE_MVP_COLOURS.goldTop} />
      <stop offset="1" stopColor={TRYBE_MVP_COLOURS.goldBottom} />
    </linearGradient>
  )
}

/** TRYBE MVP, with the gold plus badge when `plus` (a TRYBE MVP Plus member, or the plan itself). */
export default function TrybeMvpLogo({ height = 24, plus = true, ink = 'currentColor', className, style }: { height?: number; plus?: boolean; ink?: string; className?: string; style?: CSSProperties }) {
  const L = TRYBE_MVP_LOGO
  const w = plus ? L.width : L.lettersWidth
  const name = plus ? 'TRYBE MVP Plus' : 'TRYBE MVP'
  return (
    <svg viewBox={`0 0 ${w} ${L.height}`} height={height} width={Math.round((height * w) / L.height)} role="img" aria-label={name} className={className} style={{ display: 'inline-block', flex: 'none', ...style }}>
      <title>{name}</title>
      {plus && <defs><Gold /></defs>}
      <path d={TRYBE_MVP_LETTERS} fill={ink} />
      {plus && (
        <>
          <rect x={L.badgeX} y={0} width={L.badge} height={L.badge} rx={L.badge * 0.24} fill={`url(#${GOLD_ID})`} />
          <path d={TRYBE_MVP_PLUS(L.badgeX, 0, L.badge)} fill={TRYBE_MVP_COLOURS.navy} />
        </>
      )}
    </svg>
  )
}

/** The gold plus badge alone: the TRYBE MVP Plus member mark. */
export function TrybeMvpPlusBadge({ size = 18, className, style }: { size?: number; className?: string; style?: CSSProperties }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label="TRYBE MVP Plus" className={className} style={{ display: 'inline-block', flex: 'none', ...style }}>
      <title>TRYBE MVP Plus</title>
      <defs><Gold /></defs>
      <rect width={100} height={100} rx={24} fill={`url(#${GOLD_ID})`} />
      <path d={TRYBE_MVP_PLUS(0, 0, 100)} fill={TRYBE_MVP_COLOURS.navy} />
    </svg>
  )
}
