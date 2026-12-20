'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// FREE TO PLUS, ON THE PAGE (lib/trybe-upsell; Seb, 2026-12-20: "if something
// is blocked because they're not on Plus, it should be locked, and it should
// tell them what they would be seeing if they were on Plus. And if something
// is capped ... it should tell them what they would have if they were on
// Plus"). Three pieces every TRYBE page uses for a TRYBE MVP Free member:
//   - SeePlus: the way to Plus (the TRYBE-only app's Plus panel, else the
//     page that sells it);
//   - PlusCapNote: under a cap, what Plus gives instead;
//   - PlusLocked: a locked page or part, with what it shows on Plus and
//     Plus's own checkout (its free days, what the card pays and when).
// Nothing here is drawn while Plus is not on sale.

import Link from 'next/link'
import { Lock, Sparkles, Check, ArrowRight } from 'lucide-react'
import { useTrybeFrame } from '@/components/layout/TrybeFrame'
import TrybePlanButton from '@/components/trybe/TrybePlanButton'
import { TRYBE_PLAN_NAME } from '@/lib/trybe-plan'
import { PLUS_LOCKS, PLUS_OFFERED, lockTitle, type PlusLock } from '@/lib/trybe-upsell'

/** Where Plus is sold outside the TRYBE-only app. */
export const PLUS_PAGE = '/trybe-free#plans'

const ACCENT = 'var(--accent-text, var(--accent))'

/** "See TRYBE MVP Plus". `why`: the line the Plus panel opens with. */
export function SeePlus({ solid = false, why, label }: { solid?: boolean; why?: string; label?: string }) {
  const frame = useTrybeFrame()
  if (!PLUS_OFFERED) return null
  const cls = 'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-semibold whitespace-nowrap'
  const style = solid ? { background: 'var(--accent)', color: '#fff' } : { border: '1px solid var(--accent)', color: ACCENT }
  const words = <>{label || `See ${TRYBE_PLAN_NAME}`} <ArrowRight size={13} aria-hidden="true" /></>
  return frame
    ? <button type="button" onClick={() => frame.openUpgrade(why ? { tab: '', label: '', line: why } : undefined)} className={cls} style={style}>{words}</button>
    : <Link href={PLUS_PAGE} className={cls} style={style}>{words}</Link>
}

/** Under a cap: what TRYBE MVP Plus gives instead, and the way there. */
export function PlusCapNote({ line, className = '' }: { line: string; className?: string }) {
  if (!PLUS_OFFERED) return null
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] ${className}`} data-plus-cap="">
      <span className="inline-flex items-start gap-1.5 font-semibold min-w-0" style={{ color: 'var(--text)' }}><Sparkles size={14} className="mt-0.5 shrink-0" style={{ color: ACCENT }} aria-hidden="true" /> {line}</span>
      <SeePlus why={line} />
    </div>
  )
}

/** A button where a locked tool would be: says it comes with Plus, and opens
 *  the Plus panel with the tool's own line. */
export function PlusLockButton({ k }: { k: PlusLock }) {
  const frame = useTrybeFrame()
  if (!PLUS_OFFERED) return null
  const lock = PLUS_LOCKS[k]
  const cls = 'inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-semibold'
  const style = { border: '1px solid var(--accent)', color: ACCENT }
  const words = <><Lock size={13} aria-hidden="true" /> {lockTitle(k)}</>
  return frame
    ? <button type="button" onClick={() => frame.openUpgrade({ tab: '', label: '', line: lock.line })} title={lock.line} className={cls} style={style}>{words}</button>
    : <Link href={PLUS_PAGE} title={lock.line} className={cls} style={style}>{words}</Link>
}

/** A locked page or part of one: locked, what it shows on TRYBE MVP Plus, and
 *  Plus's own checkout. */
export function PlusLocked({ k, intro, onBack, backLabel = 'Back' }: { k: PlusLock; intro?: string; onBack?: () => void; backLabel?: string }) {
  const frame = useTrybeFrame()
  const lock = PLUS_LOCKS[k]
  return (
    <section aria-label={lockTitle(k)} data-plus-lock={k} className="rounded-2xl border p-5" style={{ borderColor: 'var(--border-2, var(--border))', background: 'var(--surface)', color: 'var(--text)' }}>
      <p className="text-[16px] font-bold flex items-center gap-2"><Lock size={16} className="shrink-0" style={{ color: ACCENT }} aria-hidden="true" /> {lockTitle(k)}</p>
      {intro && <p className="text-[13.5px] mt-1" style={{ color: 'var(--text-2, var(--text-soft))' }}>{intro}</p>}
      <p className="text-[12px] font-bold uppercase mt-4" style={{ letterSpacing: '0.08em', color: 'var(--text-3, var(--text-faint))' }}>On {TRYBE_PLAN_NAME} you would see</p>
      <ul className="mt-2 space-y-1.5 max-w-[68ch]">
        {lock.shows.map((s) => <li key={s} className="flex items-start gap-2 text-[14px]"><Check size={15} className="mt-0.5 shrink-0" style={{ color: ACCENT }} aria-hidden="true" /> {s}</li>)}
      </ul>
      {PLUS_OFFERED && <div className="mt-4 max-w-[440px]"><TrybePlanButton accent="var(--accent)" /></div>}
      {((frame && PLUS_OFFERED) || onBack) && (
        <div className="mt-3 flex flex-wrap items-center gap-4 text-[13px]">
          {frame && PLUS_OFFERED && <button type="button" onClick={() => frame.openUpgrade()} className="font-semibold underline" style={{ color: ACCENT }}>See everything {TRYBE_PLAN_NAME} adds</button>}
          {onBack && <button type="button" onClick={onBack} className="font-semibold" style={{ color: 'var(--text-2, var(--text-soft))' }}>{backLabel}</button>}
        </div>
      )}
    </section>
  )
}
