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
//
// WHAT THE BRAND SAID (Seb, 2026-11-30: "number 1"): each brand's own message
// and what TRYBE says it pays, read through SCOUT (lib/trybe-invite-detail).
// A message MVP could not find says so and points to TRYBE, never a blank. The
// team sees every address MVP tried and what it answered, to pin down where
// TRYBE keeps invites.
//
// ITS OWN PAGE, WITH AN ALERT (Seb, 2026-12-03: "show the invites and be able
// to quickly accept those invites ... an alert system, just like we do with
// messages, just like we do with deadlines"): Invites under Home, with the
// red number, a banner on Today and the Today list. A brand MVP has not shown
// the creator before says New. Accept on TRYBE has SCOUT open the brand on
// TRYBE, where TRYBE's own Accept is one press.
//
// ACCEPT, HERE (SCOUT 1.62.1; Seb, 2026-12-03, with TRYBE's own Accept seen in
// his Chrome): one press sends TRYBE's own Accept for that invite
// (lib/trybe-invite-accept). It says what happened: accepted (and whether
// TRYBE's list was read again to see it gone), or why not, with Accept on
// TRYBE still there. An older SCOUT keeps Accept on TRYBE and says to update.
//
// MESSAGE THE BRAND, HERE (Seb, 2026-12-07: "a way for us to either message
// the brand back from their invite here or reject"): Message opens MVP's
// Inbox at that brand's chat on TRYBE, where the reply is written (or
// suggested) and sent through TRYBE's own chat, as every reply in Inbox is.
// When TRYBE has no chat with the brand yet, Inbox says so.
//
// DECLINE, HERE (SCOUT 1.65.0; TRYBE's own Decline seen in Seb's Chrome the
// same day): Decline asks once to be sure, then sends TRYBE's own Decline for
// that invite (lib/trybe-invite-accept). Said as declined only when TRYBE's
// box no longer lists it; otherwise why not, with Open on TRYBE still there.

import { useEffect, useState } from 'react'
import { Loader2, AlertTriangle, Mail, PenLine, Eye, RefreshCw, Check, MessageCircle, X } from 'lucide-react'
import TrybeLink from '@/components/labs/TrybeLink'
import type { BrandFlags } from '@/lib/trybe-invites'
import type { InviteDetailsRead } from '@/lib/trybe-invite-detail'
import type { AcceptResult } from '@/lib/trybe-invite-accept'

const GREEN = '#16A34A'
const AMBER = '#B45309'
const soft = { color: 'var(--text-soft)' }

/** The part of the Sent tab's read of TRYBE's brand list this needs. */
export interface InvitesRead { at: number; complete: boolean; pages: number; invites: BrandFlags[] }

/** How many invites the card lists before "and N more". */
export const INVITES_SHOWN = 12
/** The brands this browser has shown as invites, so a new one says New. */
export const INVITES_SEEN_KEY = 'mvp.trybe.invitesSeen'

/** Which invites are new: not shown before in this browser. A browser that
 *  never showed any (nothing kept) calls none new, so the first visit is not
 *  all New. Pure. */
export function newInvites(ids: string[], seen: string[] | null): Set<string> {
  if (!seen) return new Set()
  const had = new Set(seen)
  return new Set(ids.filter((id) => !had.has(id)))
}

const timeOf = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

export default function TrybeInvites({ read, failed = null, reading = null, scout, onOpen, onScripts, onMessage, onReadAgain, details = null, detailsBusy = false, onReadDetails, team = false, accept, acceptNeedsUpdate = false, decline, declineNeedsUpdate = false, suggests = true }: {
  /** Suggested replies are open on this plan (Pro and TRYBE MVP Plus): TRYBE
   *  MVP Free was told the Message button offers one. */
  suggests?: boolean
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
  /** Open MVP's Inbox at this brand's chat; absent where Inbox is not open to the member. */
  onMessage?: (brandId: string, name: string) => void
  /** Read TRYBE's list again. */
  onReadAgain: () => void
  /** What each brand said (lib/trybe-invite-detail), or null before the read. */
  details?: InviteDetailsRead | null
  /** The brands' words are being read now. */
  detailsBusy?: boolean
  /** Read the brands' words again. */
  onReadDetails?: () => void
  /** The MVP team: show every address tried and what it answered. */
  team?: boolean
  /** Accept the invite here (SCOUT 1.62.1); absent, Accept on TRYBE only. */
  accept?: (brandId: string, name: string) => Promise<AcceptResult>
  /** SCOUT is too old to accept here: say to update it. */
  acceptNeedsUpdate?: boolean
  /** Decline the invite here (SCOUT 1.65.0); absent, decline on TRYBE only. */
  decline?: (brandId: string, name: string) => Promise<AcceptResult>
  /** SCOUT is too old to decline here: say to update it. */
  declineNeedsUpdate?: boolean
}) {
  // Each Accept pressed here: sending, or what TRYBE did. Accepted ones stay
  // said after the list drops them.
  const [acc, setAcc] = useState<Record<string, { name: string; busy: boolean; res: AcceptResult | null }>>({})
  const doAccept = async (brandId: string, name: string) => {
    if (!accept || acc[brandId]?.busy) return
    setAcc((a) => ({ ...a, [brandId]: { name, busy: true, res: null } }))
    let res: AcceptResult
    try { res = await accept(brandId, name) } catch { res = { ok: false, why: 'refused', said: 'SCOUT did not answer. Nothing is known to be sent: check TRYBE before pressing again.' } }
    setAcc((a) => ({ ...a, [brandId]: { name, busy: false, res } }))
  }
  // Each Decline: asked to be sure first, then sending, or what TRYBE did.
  const [dec, setDec] = useState<Record<string, { name: string; sure: boolean; busy: boolean; res: AcceptResult | null }>>({})
  const askDecline = (brandId: string, name: string) => setDec((d) => ({ ...d, [brandId]: { name, sure: true, busy: false, res: null } }))
  const keepIt = (brandId: string) => setDec((d) => { const n = { ...d }; delete n[brandId]; return n })
  const doDecline = async (brandId: string, name: string) => {
    if (!decline || dec[brandId]?.busy) return
    setDec((d) => ({ ...d, [brandId]: { name, sure: false, busy: true, res: null } }))
    let res: AcceptResult
    try { res = await decline(brandId, name) } catch { res = { ok: false, why: 'refused', said: 'SCOUT did not answer. Nothing is known to be sent: check TRYBE before pressing again.' } }
    setDec((d) => ({ ...d, [brandId]: { name, sure: false, busy: false, res } }))
  }
  const declined = Object.entries(dec).filter(([, v]) => v.res?.ok)
  const declinedNote = declined.length > 0 && (
    <p className="text-[13px] mb-3 rounded-xl px-3 py-2 inline-flex flex-wrap items-center gap-1.5" style={{ background: 'rgba(0,0,0,0.05)', color: 'var(--text)' }} role="status">
      <X size={14} /> <b>Declined on TRYBE: {declined.map(([, v]) => v.name).join(', ')}.</b>
      <span style={soft}>{declined.some(([, v]) => v.res?.ok && v.res.checked === 'not-read') ? 'TRYBE said yes; MVP could not read your invites again to see it gone.' : 'TRYBE no longer lists the invite.'}</span>
    </p>
  )
  const accepted = Object.entries(acc).filter(([, v]) => v.res?.ok)
  const acceptedNote = accepted.length > 0 && (
    <p className="text-[13px] mb-3 rounded-xl px-3 py-2 inline-flex flex-wrap items-center gap-1.5" style={{ background: 'rgba(22,163,74,0.10)', color: '#15803D' }} role="status">
      <Check size={14} /> <b>Accepted on TRYBE: {accepted.map(([, v]) => v.name).join(', ')}.</b>
      <span style={soft}>{accepted.some(([, v]) => v.res?.ok && v.res.checked === 'not-read') ? 'TRYBE said yes; MVP could not read your invites again to see it gone.' : 'TRYBE no longer lists the invite.'} The brand&rsquo;s chat shows in Inbox.</span>
    </p>
  )

  // New since this browser last showed the invites; kept for this visit.
  const ids = (read?.invites || []).map((f) => f.brandId)
  const idsKey = ids.join(',')
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  useEffect(() => {
    if (!idsKey) return
    let seen: string[] | null = null
    try { const v = JSON.parse(localStorage.getItem(INVITES_SEEN_KEY) || 'null'); seen = Array.isArray(v) ? v.map(String) : null } catch { /* this browser only */ }
    setFresh((was) => { const now = newInvites(idsKey.split(','), seen); was.forEach((id) => now.add(id)); return now })
    try { localStorage.setItem(INVITES_SEEN_KEY, JSON.stringify([...new Set([...(seen || []), ...idsKey.split(',')])].slice(-300))) } catch { /* this browser only */ }
  }, [idsKey])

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
        <Loader2 size={12} className="animate-spin" /> Checking TRYBE for brands that invited you, {reading}. SCOUT reads your TRYBE invites in a tab behind this one.
      </p>
    )
    return null
  }

  const n = read.invites.length
  if (!n) return (
    <>
      {acceptedNote}
      {declinedNote}
      <p data-tour="inv-check" className="text-[12px] mb-4 inline-flex flex-wrap items-center gap-1.5" style={soft}>
        <Mail size={12} /> {read.complete ? 'No brand has invited you on TRYBE right now.' : `No invites in the ${read.pages} pages of TRYBE’s brand list MVP read; it stopped early, so there may be some.`} Checked {timeOf(read.at)}. {again}
      </p>
    </>
  )

  return (
    <section className="rounded-2xl border p-4 sm:p-5 mb-5" style={{ borderColor: 'rgba(22,163,74,0.45)', background: 'rgba(22,163,74,0.07)' }} aria-label="Brands that invited you on TRYBE">
      {acceptedNote}
      {declinedNote}
      <h2 className="text-[16px] font-bold inline-flex items-center gap-2" style={{ color: 'var(--text)' }}>
        <Mail size={17} style={{ color: GREEN }} /> {n === 1 ? '1 brand invited you on TRYBE' : `${n} brands invited you on TRYBE`}
      </h2>
      <p className="text-[12.5px] mt-1" style={soft}>{accept
        ? <>A brand that asks first is the warmest lead there is. See MVP&rsquo;s read of it, then press Accept: SCOUT accepts the invite on TRYBE for you, exactly as TRYBE&rsquo;s own Accept Invite button does.{onMessage && ' Message opens your chat with the brand in Inbox.'}{decline ? ' Decline turns it down on TRYBE, the same as TRYBE\u2019s own Decline button.' : ` To decline, open it on TRYBE.${declineNeedsUpdate ? ' Update SCOUT to 1.65.0 to decline right here.' : ''}`}</>
        : <>A brand that asks first is the warmest lead there is. See MVP&rsquo;s read of it, then press Accept on TRYBE: SCOUT opens the brand in your TRYBE tab, where TRYBE&rsquo;s own Accept is one press. MVP sees it on its next check.{acceptNeedsUpdate && ' Update SCOUT to 1.62.1 to accept right here.'}</>}</p>
      <ul className="mt-3 grid gap-2">
        {read.invites.slice(0, INVITES_SHOWN).map(f => {
          const name = f.name || 'A brand'
          return (
            <li key={f.brandId} data-tour="inv-row" className="rounded-xl border px-3 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
              <span className="text-[14.5px] font-semibold flex-1 min-w-[140px] inline-flex items-center gap-2" style={{ color: 'var(--text)' }}>
                {name}
                {fresh.has(f.brandId) && <span className="text-[10.5px] font-bold uppercase rounded-full px-2 py-0.5 text-white" style={{ background: GREEN, letterSpacing: '0.06em' }}>New</span>}
              </span>
              <button type="button" onClick={() => onOpen(f.brandId, name)} className="inline-flex items-center gap-1 text-[12.5px] font-semibold rounded-lg px-2.5 py-1.5 border" style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>
                <Eye size={13} /> MVP&rsquo;s read
              </button>
              <button type="button" onClick={() => onScripts(f.brandId, name)} className="inline-flex items-center gap-1 text-[12.5px] font-semibold rounded-lg px-2.5 py-1.5 border" style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>
                <PenLine size={13} /> Write scripts
              </button>
              {onMessage && (
                <button type="button" data-tour="inv-message" onClick={() => onMessage(f.brandId, name)} title={suggests ? `Opens your chat with ${name} in Inbox, where you write or get a suggested reply and send it on TRYBE.` : `Opens your chat with ${name} in Inbox, where you write your message and send it on TRYBE.`}
                  className="inline-flex items-center gap-1 text-[12.5px] font-semibold rounded-lg px-2.5 py-1.5 border" style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>
                  <MessageCircle size={13} /> Message
                </button>
              )}
              {accept && (
                <button type="button" data-tour="inv-accept" onClick={() => void doAccept(f.brandId, name)} disabled={!!acc[f.brandId]?.busy}
                  className="inline-flex items-center gap-1 text-[13px] font-bold rounded-lg px-3 py-1.5 text-white disabled:opacity-60" style={{ background: GREEN }}>
                  {acc[f.brandId]?.busy ? <><Loader2 size={13} className="animate-spin" /> Accepting on TRYBE</> : <><Check size={13} /> Accept</>}
                </button>
              )}
              {decline && !dec[f.brandId]?.sure && (
                <button type="button" data-tour="inv-decline" onClick={() => askDecline(f.brandId, name)} disabled={!!dec[f.brandId]?.busy || !!acc[f.brandId]?.busy}
                  className="inline-flex items-center gap-1 text-[12.5px] font-semibold rounded-lg px-2.5 py-1.5 border disabled:opacity-60" style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>
                  {dec[f.brandId]?.busy ? <><Loader2 size={13} className="animate-spin" /> Declining on TRYBE</> : <><X size={13} /> Decline</>}
                </button>
              )}
              <span data-tour="inv-trybe" className="rounded-lg px-2.5 py-1.5 border" style={{ borderColor: 'rgba(22,163,74,0.55)', background: 'rgba(22,163,74,0.08)' }}>
                <TrybeLink brandId={f.brandId} name={name} scout={scout} label={accept ? 'Open on TRYBE' : 'Accept on TRYBE'} />
              </span>
              {decline && dec[f.brandId]?.sure && (
                <p className="basis-full text-[13px] inline-flex flex-wrap items-center gap-2 rounded-lg px-3 py-2" style={{ background: 'rgba(180,83,9,0.08)', color: 'var(--text)' }} role="alertdialog" aria-label={`Decline ${name}'s invite`}>
                  <span>Decline {name}&rsquo;s invite on TRYBE? MVP cannot take it back.</span>
                  <button type="button" onClick={() => void doDecline(f.brandId, name)} className="text-[12.5px] font-bold rounded-lg px-2.5 py-1 text-white" style={{ background: AMBER }}>Yes, decline</button>
                  <button type="button" onClick={() => keepIt(f.brandId)} className="text-[12.5px] font-semibold underline" style={{ color: 'var(--accent-text)' }}>Keep it</button>
                </p>
              )}
              {dec[f.brandId]?.res && !dec[f.brandId]!.res!.ok && (
                <p className="basis-full text-[12.5px] inline-flex items-start gap-1.5" style={{ color: AMBER }} role="alert">
                  <AlertTriangle size={13} className="mt-0.5 shrink-0" /> {(dec[f.brandId]!.res as Extract<AcceptResult, { ok: false }>).said}
                </p>
              )}
              {acc[f.brandId]?.res && !acc[f.brandId]!.res!.ok && (
                <p className="basis-full text-[12.5px] inline-flex items-start gap-1.5" style={{ color: AMBER }} role="alert">
                  <AlertTriangle size={13} className="mt-0.5 shrink-0" /> {(acc[f.brandId]!.res as Extract<AcceptResult, { ok: false }>).said}
                </p>
              )}
              <InviteWords name={name} d={details?.byBrand[f.brandId]} busy={detailsBusy} read={!!details} openWord={accept ? 'Open on TRYBE' : 'Accept on TRYBE'} />
            </li>
          )
        })}
      </ul>
      {n > INVITES_SHOWN && <p className="text-[12px] mt-2" style={soft}>and {n - INVITES_SHOWN} more on TRYBE.</p>}
      <p data-tour="inv-check" className="text-[11.5px] mt-2.5 inline-flex flex-wrap items-center gap-1.5" style={soft}>
        Checked {timeOf(read.at)}.{!read.complete && ' MVP read part of TRYBE’s brand list, so there may be more.'}{failed && ` The latest check failed (${failed}).`} {again}
      </p>
      {team && details && (
        <details className="mt-2 text-[11.5px]" style={soft}>
          <summary className="cursor-pointer font-semibold">Where MVP looked for the brands&rsquo; messages (team only)</summary>
          <ul className="mt-1.5 grid gap-1">
            {details.tried.map((t, i) => (
              <li key={i} className="break-all">
                <b style={{ color: t.result === 'found' ? GREEN : t.result === 'nothing' ? 'var(--text)' : AMBER }}>{t.result === 'found' ? 'Found' : t.result === 'nothing' ? 'No message' : t.result === 'refused' ? 'Refused' : 'Failed'}</b>{' '}
                <code>{t.path}</code>: {t.note}{t.keys.length ? `. Fields: ${t.keys.join(', ')}` : ''}
              </li>
            ))}
            {!details.tried.length && <li>Nothing was tried.</li>}
          </ul>
          {onReadDetails && <button type="button" onClick={onReadDetails} disabled={detailsBusy} className="mt-1.5 font-semibold underline disabled:opacity-50" style={{ color: 'var(--accent-text)' }}>Look again</button>}
        </details>
      )}
    </section>
  )
}

/** What one brand said, what it pays, or why there is nothing to show. */
function InviteWords({ name, d, busy, read, openWord }: { name: string; d?: InviteDetailsRead['byBrand'][string]; busy: boolean; read: boolean; /** What the TRYBE link beside it says. */ openWord: string }) {
  if (!d) {
    if (busy) return <p className="basis-full text-[12px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={11} className="animate-spin" /> Reading what {name} said</p>
    // Only the first brands are looked up one by one (INVITE_DETAIL_MAX).
    return read ? <p className="basis-full text-[12px]" style={soft}>Open it on TRYBE to read what {name} said.</p> : null
  }
  return (
    <div data-tour="inv-words" className="basis-full grid gap-1">
      {d.pay && <p className="text-[12px]" style={soft}>On TRYBE, {name} pays <b style={{ color: 'var(--text)' }}>{d.pay}</b>.</p>}
      {d.message
        ? <blockquote className="text-[13px] rounded-lg px-3 py-2 m-0" style={{ background: 'var(--surface-2, rgba(0,0,0,0.03))', color: 'var(--text)', borderLeft: `3px solid ${GREEN}` }}>
            <span className="block text-[11px] font-bold uppercase mb-0.5" style={{ ...soft, letterSpacing: '0.06em' }}>Message from {name}{d.sentAt && Number.isFinite(Date.parse(d.sentAt)) ? `, ${new Date(d.sentAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}` : ''}</span>
            {d.message}
          </blockquote>
        : <p className="text-[12px]" style={soft}>MVP could not read {name}&rsquo;s message yet. It is on TRYBE: {openWord} opens it.</p>}
    </div>
  )
}
