'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// BRANDS THAT INVITED YOU, FIRST (Seb, 2026-11-30: "When a brand requests or
// invites you, it would be nice to be able to see it with an MVP"). TRYBE's
// brand list flags every brand that invited the signed-in creator
// (hasPendingInvite, lib/trybe-invites), read through SCOUT exactly as the
// Sent tab reads it. A brand that asks first is the warmest lead there is, so
// it leads TRYBE's home: each brand, MVP's full read of it, scripts for it,
// and the way to answer it. Accepting stays on TRYBE's own button: MVP opens
// that brand on TRYBE, it never accepts or declines for the creator.
//
// What it shows is what happened: a read still going says so, a failed read
// says so (never "no invites"), no invites says when it was checked, and a
// read that stopped early says there may be more.

import { Loader2, AlertTriangle, Mail, PenLine, Eye, RefreshCw } from 'lucide-react'
import TrybeLink from '@/components/labs/TrybeLink'
import type { BrandFlags } from '@/lib/trybe-invites'

const GREEN = '#16A34A'
const AMBER = '#B45309'
const soft = { color: 'var(--text-soft)' }

/** The part of the Sent tab's read of TRYBE's brand list this needs. */
export interface InvitesRead { at: number; complete: boolean; pages: number; invites: BrandFlags[] }

/** How many invites the card lists before "and N more". */
export const INVITES_SHOWN = 12

const timeOf = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

export default function TrybeInvites({ read, failed = null, reading = null, scout, onOpen, onScripts, onReadAgain }: {
  /** The latest read of TRYBE's brand list, or null before the first. */
  read: InvitesRead | null
  /** Why the latest read failed, or null. */
  failed?: string | null
  /** The page being read now ("page 3 of 80"), or null when not reading. */
  reading?: string | null
  /** SCOUT opens a brand on TRYBE itself (else TRYBE's brand list opens). */
  scout: boolean
  /** Open MVP's full read of a brand. */
  onOpen: (brandId: string, name: string) => void
  /** Write brand scripts for it. */
  onScripts: (brandId: string, name: string) => void
  /** Read TRYBE's list again. */
  onReadAgain: () => void
}) {
  const again = (
    <button type="button" onClick={onReadAgain} disabled={!!reading} className="inline-flex items-center gap-1 font-semibold underline disabled:opacity-50" style={{ color: 'var(--accent-text)' }}>
      {reading ? <><Loader2 size={11} className="animate-spin" /> Checking, {reading}</> : <><RefreshCw size={11} /> Check again</>}
    </button>
  )

  if (!read) {
    if (failed) return (
      <p className="text-[12.5px] mb-4 inline-flex flex-wrap items-center gap-1.5" style={{ color: AMBER }}>
        <AlertTriangle size={13} /> MVP could not check TRYBE for brand invites: {failed} Make sure you are signed in to TRYBE in this Chrome. {again}
      </p>
    )
    if (reading) return (
      <p className="text-[12.5px] mb-4 inline-flex items-center gap-1.5" style={soft}>
        <Loader2 size={12} className="animate-spin" /> Checking TRYBE for brands that invited you, {reading}. SCOUT reads TRYBE&rsquo;s brand list in a tab behind this one.
      </p>
    )
    return null
  }

  const n = read.invites.length
  if (!n) return (
    <p className="text-[12px] mb-4 inline-flex flex-wrap items-center gap-1.5" style={soft}>
      <Mail size={12} /> {read.complete ? 'No brand has invited you on TRYBE right now.' : `No invites in the ${read.pages} pages of TRYBE’s brand list MVP read; it stopped early, so there may be some.`} Checked {timeOf(read.at)}. {again}
    </p>
  )

  return (
    <section className="rounded-2xl border p-4 sm:p-5 mb-5" style={{ borderColor: 'rgba(22,163,74,0.45)', background: 'rgba(22,163,74,0.07)' }} aria-label="Brands that invited you on TRYBE">
      <h2 className="text-[16px] font-bold inline-flex items-center gap-2" style={{ color: 'var(--text)' }}>
        <Mail size={17} style={{ color: GREEN }} /> {n === 1 ? '1 brand invited you on TRYBE' : `${n} brands invited you on TRYBE`}
      </h2>
      <p className="text-[12.5px] mt-1" style={soft}>A brand that asks first is the warmest lead there is. See MVP&rsquo;s read of it, then accept or decline it on TRYBE.</p>
      <ul className="mt-3 grid gap-2">
        {read.invites.slice(0, INVITES_SHOWN).map(f => {
          const name = f.name || 'A brand'
          return (
            <li key={f.brandId} className="rounded-xl border px-3 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
              <span className="text-[14.5px] font-semibold flex-1 min-w-[140px]" style={{ color: 'var(--text)' }}>{name}</span>
              <button type="button" onClick={() => onOpen(f.brandId, name)} className="inline-flex items-center gap-1 text-[12.5px] font-semibold rounded-lg px-2.5 py-1.5 border" style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>
                <Eye size={13} /> MVP&rsquo;s read
              </button>
              <button type="button" onClick={() => onScripts(f.brandId, name)} className="inline-flex items-center gap-1 text-[12.5px] font-semibold rounded-lg px-2.5 py-1.5 border" style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>
                <PenLine size={13} /> Write scripts
              </button>
              <span className="rounded-lg px-2.5 py-1.5 border" style={{ borderColor: 'rgba(22,163,74,0.55)', background: 'rgba(22,163,74,0.08)' }}>
                <TrybeLink brandId={f.brandId} name={name} scout={scout} label="Answer it on TRYBE" />
              </span>
            </li>
          )
        })}
      </ul>
      {n > INVITES_SHOWN && <p className="text-[12px] mt-2" style={soft}>and {n - INVITES_SHOWN} more on TRYBE.</p>}
      <p className="text-[11.5px] mt-2.5 inline-flex flex-wrap items-center gap-1.5" style={soft}>
        Checked {timeOf(read.at)}.{!read.complete && ' MVP read part of TRYBE’s brand list, so there may be more.'}{failed && ` The latest check failed (${failed}).`} {again}
      </p>
    </section>
  )
}
