'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE BEST NEW BRANDS (Huntr's "Today's Hunt"; Seb 2026-10-14: "do
// 1,2,3,4,5"). At the top of What changed: the brands new on TRYBE, ranked by
// Best bets with your priorities, five at a time. The same search as Find
// brands (action 'browse', New only, Best bets), so the two never disagree.
// A failed read says so, never "no new brands".
//
// TODAY'S HUNT (Seb, 2026-11-30, from Huntr: "let's do number 4"): the same
// card for the last 24 hours, on TRYBE's home, with when MVP last read
// TRYBE's whole list, so a quiet day reads as a quiet day and an old read as
// an old read.
//
// MESSAGE FROM THE BOX (Seb, 2026-12-08, from a member: "is there a way to
// add these ones to the send message / apply queue?"; Seb: "make sure users
// can send messages and request directly from this box"). Each row carries
// its next step without opening it: Add to Ready to send (the same draft as
// Find brands, from the creator's own core message, never rates), then Send
// now. One press adds every row not written yet. The row says where the
// brand stands now (In Ready to send, Sent, Already requested), never the plan.

import { useEffect, useState } from 'react'
import { Loader2, Sparkles, AlertTriangle, ChevronDown, MessageCircle, Send, ArrowRight } from 'lucide-react'
import TrybeLink from '@/components/labs/TrybeLink'
import { BrandName, useBrandOpen } from '@/components/labs/trybe-dossier-context'
import TrybeBrandPeek, { PEEK_WHERE, type PeekActions, type PeekStatus } from '@/components/labs/TrybeBrandPeek'
import { VerdictChip, RoomPayChip, PayChip, BrandWhat, type LivePayEst } from '@/components/labs/TrybeFinderControls'
import { payBasisOf, payBasisCard, payBasisTitle } from '@/components/labs/trybe-ui'
import type { CrowdRead, RoomPayRead } from '@/lib/trybe-finder'
import type { PickReason } from '@/lib/trybe-pick'

const PURPLE = 'var(--accent)'
const AMBER = '#B45309'

interface NewBrand { brand_id: string; name: string; pick?: number; pick_read?: number; standing?: string; pick_reasons?: PickReason[]; crowd?: CrowdRead | null; room_pay?: RoomPayRead | null; pay_est?: LivePayEst | null; pay_text?: string | null; pay_basis?: 'sales' | 'adSpend' | null; categories?: string[]; about?: string | null }

/** Today's Hunt: joined TRYBE in the last day; else the last two weeks. */
export const HUNT_HOURS = 24

const ago = (iso: string | null) => {
  if (!iso || !Number.isFinite(Date.parse(iso))) return null
  const h = Math.round((Date.now() - Date.parse(iso)) / 3_600_000)
  return h < 1 ? 'less than an hour ago' : h < 36 ? `${h} hour${h === 1 ? '' : 's'} ago` : `${Math.round(h / 24)} days ago`
}

/** Not written to yet, so a message can be added: the same rule as the brand's details. */
export const canWriteTo = (status: PeekStatus | null | undefined) => !status || status === 'new' || status === 'not_fit'

const BUSY = 'Busy with another send or draft. This unlocks when it finishes.'

/** A row's own next step, so a brand is messaged without opening it. */
export function RowAction({ id, name, actions }: { id: string; name: string; actions: PeekActions }) {
  const [doing, setDoing] = useState<'message' | 'send' | null>(null)
  const status = actions.mineOf(id)?.status ?? null
  const where = status ? PEEK_WHERE[status] : undefined
  const run = async (what: 'message' | 'send') => {
    setDoing(what)
    try { await (what === 'message' ? actions.message(id) : actions.send(id)) } finally { setDoing(null) }
  }
  const btn = 'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[12px] font-semibold disabled:opacity-50'
  if (canWriteTo(status)) {
    return (
      <button type="button" onClick={() => void run('message')} disabled={actions.busy || !!doing} className={btn} style={{ border: `1px solid ${PURPLE}`, color: PURPLE }}
        title={actions.busy ? BUSY : `Write ${name} a message from your core message, into Ready to send. Nothing goes to TRYBE until you send it.`}>
        {doing === 'message' ? <Loader2 size={12} className="animate-spin" /> : <MessageCircle size={12} />} Add to Ready to send
      </button>
    )
  }
  if (status === 'drafted' || status === 'failed') {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        {where && <span className="text-[11.5px] font-semibold" style={{ color: where.color }}>{where.text}</span>}
        <button type="button" onClick={() => void run('send')} disabled={actions.busy || !!doing || !!actions.sendBlocked} className={btn} style={{ background: PURPLE, color: '#fff' }}
          title={actions.sendBlocked || (actions.busy ? BUSY : `SCOUT sends this request to ${name} on TRYBE now. It counts toward your daily sends.`)}>
          {doing === 'send' ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />} Send now
        </button>
        {status === 'drafted' && <button type="button" onClick={() => actions.openList('queue')} className="inline-flex items-center gap-0.5 text-[12px] font-semibold" style={{ color: PURPLE }}>Edit <ArrowRight size={11} /></button>}
        {actions.sendBlocked && <span className="text-[11.5px]" style={{ color: AMBER }}>{actions.sendBlocked}</span>}
      </span>
    )
  }
  if (!where) return null
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="text-[11.5px] font-semibold" style={{ color: where.color }}>{where.text}</span>
      {(status === 'sent' || status === 'sending' || status === 'already') && <button type="button" onClick={() => actions.openList('sent')} className="inline-flex items-center gap-0.5 text-[12px] font-semibold" style={{ color: PURPLE }}>See it <ArrowRight size={11} /></button>}
    </span>
  )
}

export default function TrybeBestNew({ scoutOpens, onSeeAll, actions, today = false }: { scoutOpens: boolean; onSeeAll?: () => void; actions?: PeekActions; today?: boolean }) {
  const [hunt, setHunt] = useState(today)
  const [collectedAt, setCollectedAt] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  // A press anywhere on a row opens the brand's page (Seb, 2026-11-06).
  const onOpen = useBrandOpen()
  const [list, setList] = useState<NewBrand[] | null>(null)
  const [total, setTotal] = useState(0)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let gone = false
    setList(null); setError(null)
    ;(async () => {
      try {
        const r = await fetch('/api/labs/trybe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(60_000),
          body: JSON.stringify({ action: 'browse', categories: [], keywords: [], sort: 'picks', limit: 5, filters: hunt ? { newOnly: true, newHours: HUNT_HOURS } : { newOnly: true } }) })
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`)
        if (!gone) { setList((d.brands || []) as NewBrand[]); setTotal(Number(d.matched) || 0); setCollectedAt(typeof d.tally?.collectedAt === 'string' ? d.tally.collectedAt : null) }
      } catch (e) { if (!gone) setError(e instanceof Error ? e.message : 'MVP could not read the new brands.') }
    })()
    return () => { gone = true }
  }, [hunt])

  // Every row not written to yet, for the one press that adds them all.
  const [addingAll, setAddingAll] = useState(false)
  const writable = actions && list ? list.filter((b) => canWriteTo(actions.mineOf(b.brand_id)?.status)) : []
  const addAll = async () => {
    if (!actions || !writable.length) return
    setAddingAll(true)
    try {
      const ids = writable.map((b) => b.brand_id)
      if (actions.messageMany) await actions.messageMany(ids)
      else for (const id of ids) await actions.message(id)
    } finally { setAddingAll(false) }
  }

  const soft = { color: 'var(--text-soft)' }
  return (
    <section className="rounded-2xl border p-4" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} aria-label={hunt ? 'Today\u2019s Hunt' : 'Best new brands'}>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <Sparkles size={15} style={{ color: PURPLE }} />
        <p className="text-[14px] font-bold flex-1 min-w-[12rem]">{hunt ? 'Today\u2019s Hunt' : 'Best new brands on TRYBE'}</p>
        <span className="inline-flex rounded-lg border overflow-hidden text-[12px] font-semibold" style={{ borderColor: 'var(--border)' }} role="group" aria-label="How new">
          {([[true, 'Today'], [false, 'Last 2 weeks']] as const).map(([on, label]) => (
            <button key={label} type="button" onClick={() => setHunt(on)} aria-pressed={hunt === on} className="px-2.5 py-1" style={hunt === on ? { background: PURPLE, color: '#fff' } : { color: 'var(--text-soft)' }}>{label}</button>
          ))}
        </span>
        {onSeeAll && total > 0 && !hunt && <button onClick={onSeeAll} className="text-[12.5px] font-semibold underline" style={{ color: PURPLE }}>See all {total.toLocaleString()} new</button>}
      </div>
      <p className="text-[12px] mb-2" style={soft}>{hunt
        ? <>The best brands that joined TRYBE in the last {HUNT_HOURS} hours, ranked by Best bets with Your priorities and your niches.{ago(collectedAt) ? ` MVP last read TRYBE\u2019s whole list ${ago(collectedAt)}.` : ''}</>
        : <>New in the last weeks, ranked by Best bets with Your priorities. Getting in early is how you become a brand&rsquo;s top creator.</>}</p>
      {actions && writable.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <button type="button" onClick={() => void addAll()} disabled={actions.busy || addingAll} className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold disabled:opacity-50" style={{ background: PURPLE, color: '#fff' }}
            title={actions.busy ? BUSY : 'MVP writes each of these brands a message from your core message, into Ready to send. Nothing goes to TRYBE until you send.'}>
            {addingAll ? <Loader2 size={12} className="animate-spin" /> : <MessageCircle size={12} />} Add all {writable.length} to Ready to send
          </button>
          <span className="text-[12px]" style={soft}>Or add them one by one below. Nothing goes to TRYBE until you press Send.</span>
        </div>
      )}
      {error && <p className="text-[12.5px] inline-flex items-start gap-1.5" style={{ color: AMBER }}><AlertTriangle size={13} className="mt-0.5 shrink-0" /> {error}</p>}
      {!error && !list && <p className="text-[12.5px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={12} className="animate-spin" /> Ranking the new brands...</p>}
      {list && list.length === 0 && (hunt
        ? <p className="text-[12.5px]" style={soft}>No brand joined TRYBE in the last {HUNT_HOURS} hours that you have not already messaged{ago(collectedAt) ? `, as of MVP\u2019s last read of TRYBE\u2019s whole list ${ago(collectedAt)}` : ''}. <button type="button" onClick={() => setHunt(false)} className="font-semibold underline" style={{ color: PURPLE }}>See the last 2 weeks</button></p>
        : <p className="text-[12.5px]" style={soft}>No new brands on TRYBE that you have not already messaged. MVP checks again with every read of TRYBE&rsquo;s list.</p>)}
      {list && list.length > 0 && (
        <ol className="divide-y" style={{ borderColor: 'var(--border)' }}>
          {list.map((b, i) => {
            const why = (b.pick_reasons || []).find((r) => r.tone === 'good')?.text
            return (
              <li key={b.brand_id} className={`py-2 flex flex-wrap items-center gap-x-2 gap-y-1${onOpen ? ' cursor-pointer transition-colors hover:bg-[rgb(var(--brand-rgb)/0.05)]' : ''}`} title={payBasisTitle(payBasisOf(b.pay_basis))} style={{ borderColor: 'var(--border)', ...(payBasisOf(b.pay_basis) ? { ...payBasisCard(payBasisOf(b.pay_basis)), borderRadius: 10, paddingLeft: 8, paddingRight: 8 } : {}) }} onClick={onOpen?.(b.brand_id, b.name)}>
                <span className="text-[12px] font-bold tabular-nums w-4" style={soft}>{i + 1}</span>
                <BrandName id={b.brand_id} name={b.name} className="text-[13.5px] font-semibold" />
                <VerdictChip score={b.pick} read={b.pick_read} untouched={b.standing === 'untouched'} />
                <RoomPayChip roomPay={b.room_pay} crowd={b.crowd} />
                <PayChip est={b.pay_est} payText={b.pay_text} />
                <TrybeLink brandId={b.brand_id} name={b.name} scout={scoutOpens} />
                <button onClick={() => setOpen(open === b.brand_id ? null : b.brand_id)} aria-expanded={open === b.brand_id} className="inline-flex items-center gap-0.5 text-[12.5px] font-semibold" style={{ color: PURPLE }}>
                  {open === b.brand_id ? 'Hide' : actions ? 'Details and message' : 'Details'} <ChevronDown size={13} className={open === b.brand_id ? 'rotate-180' : ''} />
                </button>
                {actions && <span className="ml-auto" data-own-click><RowAction id={b.brand_id} name={b.name} actions={actions} /></span>}
                <span className="basis-full pl-6"><BrandWhat categories={b.categories} about={b.about} /></span>
                {why && <span className="basis-full pl-6 text-[12px]" style={soft}>{why}</span>}
                {open === b.brand_id && <div className="basis-full pl-6 cursor-auto" data-own-click><TrybeBrandPeek brandId={b.brand_id} name={b.name} actions={actions} /></div>}
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
