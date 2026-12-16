'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// FOR YOU, ONE BRAND AT A TIME (Seb, 2026-11-30, from Huntr: "let's do
// number 6"). Find brands' own search, matched to your niches and ranked as
// you sorted it, shown as one card at a time, good on a phone: swipe right
// (or press Request) to pick it for your requests, left to pass, up to star.
// Request ticks the brand exactly as its box in the list does, and Write
// messages under the card writes them all at once, from your message or
// MVP's. Each press says what it did; one that failed says so and the card
// stays.
//
// NEVER LOCKED BY WORK IN THE BACKGROUND (Seb, 2026-11-30: "I can swipe left
// or right or up but can never request?"): the buttons were off whenever MVP
// was collecting TRYBE's list or sending, while a swipe still worked. A pick,
// a star or a pass never clashes with that work, so only the browse-only
// preview locks the deck, buttons, swipes and keys alike, and says why. Only
// writing the messages waits, and says what for.
// Pure decisions in lib/trybe-foryou (tested in scripts/test-trybe-huntr-six.ts).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { X, Star, Send, Undo2, ExternalLink, PenLine } from 'lucide-react'
import { BrandMark, VerdictChip, PayChip, RoomPayChip, MomentumChip, type LivePayEst } from '@/components/labs/TrybeFinderControls'
import { BrandName } from '@/components/labs/trybe-dossier-context'
import StandingBadges, { blockedWhy } from '@/components/labs/StandingBadges'
import { noNewRequest, type Standing } from '@/lib/trybe-standing'
import { deckOf, swipeOf, SWIPE_PX, type DeckMove } from '@/lib/trybe-foryou'
import type { PickReason } from '@/lib/trybe-pick'
import type { AdMomentum } from '@/lib/trybe-momentum'
import type { CrowdRead, RoomPayRead } from '@/lib/trybe-finder'

const PURPLE = 'var(--accent)'
const GREEN = '#15803D'
const RED = '#B91C1C'
const AMBER = '#B45309'

export interface DeckBrand {
  brand_id: string; name: string; website: string | null; categories: string[]; about: string | null; products: string[]
  status: string | null; starred?: boolean; standing?: string
  pick?: number; pick_read?: number; pick_reasons?: PickReason[]; is_new?: boolean
  pay_est?: LivePayEst | null; pay_text: string | null; room_pay?: RoomPayRead | null; crowd?: CrowdRead | null; momentum?: AdMomentum | null
}

export default function TrybeForYou({ brands, picked, onRequest, onUnrequest, onStar, onPass, onUnpass, locked = null, onWrite, writeWait = null, niche, standingOf, onInvites, writesAsPicked = false }: {
  /** Where the creator already stands with each brand (lib/trybe-standing). */
  standingOf?: (b: { brand_id: string; name: string }) => Standing[]
  /** Open Invites, where an invite is accepted. */
  onInvites?: () => void
  brands: DeckBrand[]
  /** The brands ticked for Write messages. */
  picked: Set<string>
  onRequest: (id: string) => void
  /** Each pick is written at once (Write each message as I tick its box). */
  writesAsPicked?: boolean
  onUnrequest: (id: string) => void
  /** Star or unstar; resolves false when the save failed. */
  onStar: (b: DeckBrand) => Promise<boolean>
  onPass: (b: DeckBrand) => Promise<boolean>
  onUnpass: (b: DeckBrand) => Promise<boolean>
  /** Why the deck cannot be used at all (the browse-only preview), or null. */
  locked?: string | null
  /** Write the messages for every brand picked. */
  onWrite?: () => void
  /** Why writing must wait (MVP is collecting TRYBE's list or sending), or null. */
  writeWait?: string | null
  /** The niches this search is for, in words. */
  niche: string
}) {
  // THE DECK IS SET WHEN THE SEARCH LOADS: the list as it came, less brands
  // already on your list or passed. A pass or a star made here changes a
  // brand, not the deck, so the next card is the next one, and Undo goes back.
  const allKey = brands.map((b) => b.brand_id).join(',')
  const ids = useMemo(() => deckOf(brands).map((b) => b.brand_id), [allKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const byId = useMemo(() => new Map(brands.map((b) => [b.brand_id, b])), [brands])
  const deck = useMemo(() => ids.map((id) => byId.get(id)).filter((b): b is DeckBrand => !!b), [ids, byId])
  const [at, setAt] = useState(0)
  const [done, setDone] = useState<Array<{ id: string; move: DeckMove }>>([])
  const [note, setNote] = useState<{ text: string; tone: 'ok' | 'bad' } | null>(null)
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const working = useRef(false)
  // A new search starts the deck again.
  useEffect(() => { setAt(0); setDone([]); setNote(null) }, [allKey])

  const card = deck[at] ?? null
  // Never a second request: a brand you work with, that invited you, or that you asked.
  const cardSt = card && standingOf ? standingOf(card) : []
  const cardBlocked = blockedWhy(cardSt)
  const act = useCallback(async (move: DeckMove) => {
    if (!card || working.current) return
    if (locked) { setNote({ text: locked, tone: 'bad' }); return }
    working.current = true
    try {
      if (move === 'request') {
        if (noNewRequest(cardSt)) { setNote({ text: `${card.name}: ${cardBlocked}`, tone: 'bad' }); return }
        onRequest(card.brand_id)
        setNote({ text: writesAsPicked ? `${card.name} picked: its message is being written into Ready to send. Nothing is sent until you send it.` : `${card.name} picked for your requests. Press Write messages below when you are done.`, tone: 'ok' })
      } else if (move === 'star') {
        const ok = card.starred ? true : await onStar(card)
        if (!ok) { setNote({ text: `${card.name} was not starred: the save failed. It is still here.`, tone: 'bad' }); return }
        setNote({ text: `${card.name} starred.`, tone: 'ok' })
      } else {
        const ok = await onPass(card)
        if (!ok) { setNote({ text: `Not passed on ${card.name}: the save failed. It is still here.`, tone: 'bad' }); return }
        setNote({ text: `Passed on ${card.name}.`, tone: 'ok' })
      }
      setDone((d) => [...d, { id: card.brand_id, move }])
      setAt((i) => i + 1)
    } finally { working.current = false }
  }, [card, locked, onRequest, onStar, onPass, cardSt, cardBlocked, writesAsPicked])

  const undo = useCallback(async () => {
    const last = done[done.length - 1]
    if (!last || working.current || locked) return
    const b = deck.find((x) => x.brand_id === last.id)
    if (!b) return
    working.current = true
    try {
      if (last.move === 'request') onUnrequest(b.brand_id)
      else if (last.move === 'star') { if (!(await onStar({ ...b, starred: true }))) { setNote({ text: `Could not unstar ${b.name}.`, tone: 'bad' }); return } }
      else if (!(await onUnpass({ ...b, status: 'skipped' }))) { setNote({ text: `Could not bring ${b.name} back.`, tone: 'bad' }); return }
      setDone((d) => d.slice(0, -1))
      setAt((i) => Math.max(0, i - 1))
      setNote({ text: `${b.name} is back.`, tone: 'ok' })
    } finally { working.current = false }
  }, [done, deck, locked, onUnrequest, onStar, onUnpass])

  // Arrow keys: right requests, left passes, up stars.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      if (e.key === 'ArrowRight') { e.preventDefault(); void act('request') }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); void act('pass') }
      else if (e.key === 'ArrowUp') { e.preventDefault(); void act('star') }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [act])

  const soft = { color: 'var(--text-soft)' }
  const asked = done.filter((d) => d.move === 'request' && picked.has(d.id)).length
  if (!deck.length) return <p className="text-[13px] rounded-xl border p-4" style={{ ...soft, borderColor: 'var(--border)' }}>No brands left in this search that you have not messaged, joined or passed on. Change the search, or switch to the table to see them all.</p>

  const lean = drag ? swipeOf(drag.x, drag.y) : null
  return (
    <section aria-label="For you, one brand at a time" className="max-w-[560px] mx-auto">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <p className="text-[13px] font-semibold flex-1">For you{niche ? `: ${niche}` : ''}</p>
        <span className="text-[12px] tabular-nums" style={soft}>{Math.min(at + 1, deck.length)} of {deck.length}{asked ? `, ${asked} picked` : ''}</span>
        <button type="button" onClick={() => void undo()} disabled={!done.length || !!locked} className="inline-flex items-center gap-1 text-[12.5px] font-semibold disabled:opacity-40" style={{ color: PURPLE }}><Undo2 size={13} /> Undo</button>
      </div>
      {!card ? (
        <div className="rounded-2xl border p-5 text-center" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
          <p className="text-[15px] font-semibold">That is every brand in this search.</p>
          <p className="text-[13px] mt-1" style={soft}>{asked ? `${asked} picked for your requests: press Write messages below to write them.` : 'Change the search for more, or undo the last one.'}</p>
        </div>
      ) : (
        <div
          className="rounded-2xl border p-4 select-none touch-pan-y"
          style={{ borderColor: lean === 'request' ? GREEN : lean === 'pass' ? RED : lean === 'star' ? AMBER : 'var(--border)', background: 'var(--surface)', transform: drag ? `translate(${drag.x}px, ${Math.min(0, drag.y)}px) rotate(${drag.x / 30}deg)` : undefined, transition: drag ? 'none' : 'transform 160ms ease-out' }}
          onPointerDown={(e) => { if ((e.target as HTMLElement).closest('a,button')) return; start.current = { x: e.clientX, y: e.clientY }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) }}
          onPointerMove={(e) => { if (start.current) setDrag({ x: e.clientX - start.current.x, y: e.clientY - start.current.y }) }}
          onPointerUp={() => { const d = drag; start.current = null; setDrag(null); const m = d ? swipeOf(d.x, d.y) : null; if (m) void act(m) }}
          onPointerCancel={() => { start.current = null; setDrag(null) }}
        >
          <div className="flex items-start gap-3">
            <BrandMark name={card.name} website={card.website} size={48} />
            <div className="min-w-0 flex-1">
              <BrandName id={card.brand_id} name={card.name} className="text-[17px] font-bold block" />
              <p className="text-[12px] truncate" style={soft}>{card.categories.slice(0, 3).join(', ') || 'No category on TRYBE'}</p>
              {card.website && <a href={card.website} target="_blank" rel="noopener noreferrer" className="text-[12px] inline-flex items-center gap-0.5" style={soft}>Its website <ExternalLink size={10} /></a>}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-3">
            <StandingBadges st={cardSt} onInvites={onInvites} />
            <VerdictChip score={card.pick} read={card.pick_read} untouched={card.standing === 'untouched'} notFit={card.status === 'not_fit'} isNew={!!card.is_new} />
            <PayChip est={card.pay_est} payText={card.pay_text} />
            <RoomPayChip roomPay={card.room_pay} crowd={card.crowd} />
            <MomentumChip m={card.momentum} />
          </div>
          {(card.pick_reasons || []).length > 0 && (
            <ul className="mt-3 space-y-1">
              {(card.pick_reasons || []).slice(0, 5).map((r) => (
                <li key={r.text} className="text-[12.5px] flex gap-1.5" style={{ color: r.tone === 'good' ? GREEN : r.tone === 'bad' ? RED : 'var(--text-2)' }}><span aria-hidden>{r.tone === 'good' ? '+' : r.tone === 'bad' ? '−' : '·'}</span>{r.text}</li>
              ))}
            </ul>
          )}
          {card.about && <p className="text-[12.5px] mt-3 line-clamp-3" style={soft}>{card.about}</p>}
          {card.products.length > 0 && <p className="text-[12px] mt-2 truncate" style={soft}>Sells: {card.products.slice(0, 4).join(', ')}</p>}
        </div>
      )}
      {card && (
        <div className="grid grid-cols-3 gap-2 mt-3">
          <button type="button" onClick={() => void act('pass')} disabled={!!locked} className="rounded-xl border py-2.5 text-[13.5px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50" style={{ borderColor: 'var(--border)', color: RED }} aria-label={`Pass on ${card.name}`}><X size={15} /> Pass</button>
          <button type="button" onClick={() => void act('star')} disabled={!!locked} className="rounded-xl border py-2.5 text-[13.5px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50" style={{ borderColor: 'var(--border)', color: AMBER }} aria-label={`Star ${card.name}`}><Star size={15} /> {card.starred ? 'Starred' : 'Star'}</button>
          <button type="button" onClick={() => void act('request')} disabled={!!locked || !!cardBlocked} title={cardBlocked ?? undefined} className="rounded-xl py-2.5 text-[13.5px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50" style={{ background: PURPLE, color: '#fff' }} aria-label={`Pick ${card.name} for your requests`}><Send size={15} /> Request</button>
        </div>
      )}
      {/* THE NEXT STEP, RIGHT UNDER THE BUTTONS (Seb, 2026-11-30: "we should have the count and the write message button right there lower so they don't have to look for it"): the brands picked are written to in one go. */}
      {onWrite && picked.size > 0 && (
        <div className="mt-3 rounded-xl border p-3 text-center" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
          <button type="button" onClick={onWrite} disabled={!!writeWait || !!locked} className="w-full rounded-xl py-2.5 text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50" style={{ background: GREEN, color: '#fff' }}>
            <PenLine size={15} /> Write messages for {picked.size} picked
          </button>
          <p className="text-[12px] mt-1.5" style={{ color: writeWait ? AMBER : 'var(--text-soft)' }}>{writeWait || 'Each is written from your message and lands in your queue, where you check it before it is sent.'}</p>
        </div>
      )}
      <p className="text-[11.5px] mt-2 text-center" style={soft}>Swipe right to request, left to pass, up to star. On a computer, the arrow keys do the same. A swipe needs {SWIPE_PX} pixels.</p>
      {note && <p className="text-[12.5px] mt-2 text-center" style={{ color: note.tone === 'bad' ? RED : 'var(--text-2)' }}>{note.text}</p>}
      {locked && !note && <p className="text-[12.5px] mt-2 text-center" style={{ color: AMBER }}>{locked}</p>}
    </section>
  )
}
