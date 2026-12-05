'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHERE YOU ALREADY STAND WITH A BRAND, AS BADGES (lib/trybe-standing; Seb,
// 2026-12-05): Already working with, Invited you, Already requested, Already
// messaged. The same badges on Star brands and on Find brands (its cards, its
// table, and For you). Invited you opens Invites, where an invite is accepted.

import { STANDING_WORDS, type Standing } from '@/lib/trybe-standing'

export default function StandingBadges({ st, onInvites, small = false }: { st: Standing[]; onInvites?: () => void; small?: boolean }) {
  if (!st.length) return null
  const cls = `rounded-full px-2 py-0.5 font-bold whitespace-nowrap ${small ? 'text-[10.5px]' : 'text-[11.5px]'}`
  return (
    <>
      {st.map((x) => (
        x === 'invited' && onInvites
          ? <button key={x} type="button" data-own-click onClick={(e) => { e.preventDefault(); e.stopPropagation(); onInvites() }} title={STANDING_WORDS[x].why} className={`${cls} underline`} style={{ color: STANDING_WORDS[x].color, background: STANDING_WORDS[x].bg }}>{STANDING_WORDS[x].label}</button>
          : <span key={x} title={STANDING_WORDS[x].why} className={cls} style={{ color: STANDING_WORDS[x].color, background: STANDING_WORDS[x].bg }}>{STANDING_WORDS[x].label}</span>
      ))}
    </>
  )
}

/** Why a brand cannot get a new request, in one sentence; null when it can. */
export function blockedWhy(st: Standing[]): string | null {
  const first = st.find((x) => x !== 'messaged')
  return first ? STANDING_WORDS[first].why : null
}
