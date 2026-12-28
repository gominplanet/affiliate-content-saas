'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A BRAND'S NEXT STEP, ON ITS ROW (Seb, 2026-12-08: "make sure users can send
// messages and request directly from this box", then "add the row buttons to
// the star brands too", "add the row buttons to find brands too", "add the row
// buttons to the top 100 board too", "add the row buttons to most active
// too"). Best new brands, Star brands, Find brands (the table and the cards),
// the Top 100 board and Most active share it: Add to
// Ready to send (the same draft as Find brands, from the creator's own core
// message, never rates), then Send now and Edit once written. It reads where
// the brand stands now from the page's own list, never the plan.

import { useState } from 'react'
import { Loader2, MessageCircle, Send, ArrowRight } from 'lucide-react'
import { PEEK_WHERE, type PeekActions, type PeekStatus } from '@/components/labs/TrybeBrandPeek'
import { noNewRequest, STANDING_WORDS } from '@/lib/trybe-standing'

const PURPLE = 'var(--accent)'
const AMBER = '#B45309'

/** Not written to yet, so a message can be added: the same rule as the brand's details. */
export const canWriteTo = (status: PeekStatus | null | undefined) => !status || status === 'new' || status === 'not_fit'

export const BUSY = 'Busy with another send or draft. This unlocks when it finishes.'

/** NEVER A SECOND REQUEST: a brand you work with, that invited you or that you
 *  asked on TRYBE itself, as the page knows it; null when a request may go. */
export function noRequestWhy(actions: PeekActions, id: string, name: string) {
  const st = actions.standingOf?.(id, name) ?? []
  if (!noNewRequest(st)) return null
  return STANDING_WORDS[st.find((x) => x !== 'messaged') ?? st[0]]
}

/** A row's own next step, so a brand is messaged without opening it. */
export function RowAction({ id, name, actions, color = PURPLE, showWhere = true }: {
  id: string; name: string; actions: PeekActions; color?: string
  /** False where the list already says where the brand stands (Find brands), so it is not said twice. */
  showWhere?: boolean
}) {
  const [doing, setDoing] = useState<'message' | 'send' | null>(null)
  const status = actions.mineOf(id)?.status ?? null
  const where = status ? PEEK_WHERE[status] : undefined
  const run = async (what: 'message' | 'send') => {
    setDoing(what)
    try { await (what === 'message' ? actions.message(id) : actions.send(id)) } finally { setDoing(null) }
  }
  const btn = 'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[12px] font-semibold disabled:opacity-50'
  if (canWriteTo(status)) {
    // Asked on TRYBE itself: say so instead of offering a request MVP would refuse.
    const no = noRequestWhy(actions, id, name)
    if (no) return <span className="text-[12px] font-semibold" style={{ color: no.color }} title={no.why}>{no.label}</span>
    return (
      <button type="button" onClick={() => void run('message')} disabled={actions.busy || !!doing} className={btn} style={{ border: '1px solid var(--border-2, var(--border))', color: 'var(--text)' }}
        title={actions.busy ? BUSY : `Write ${name} a message from your core message, into Ready to send. Nothing goes to TRYBE until you send it.`}>
        {doing === 'message' ? <Loader2 size={12} className="animate-spin" /> : <MessageCircle size={12} />} Add to Ready to send
      </button>
    )
  }
  if (status === 'drafted' || status === 'failed') {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        {showWhere && where && <span className="text-[12px] font-semibold" style={{ color: where.color }}>{where.text}</span>}
        <button type="button" onClick={() => void run('send')} disabled={actions.busy || !!doing || !!actions.sendBlocked} className={btn} style={{ background: color, color: '#fff' }}
          title={actions.sendBlocked || (actions.busy ? BUSY : `SCOUT sends this request to ${name} on TRYBE now. It counts toward your daily sends.`)}>
          {doing === 'send' ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />} Send now
        </button>
        {status === 'drafted' && <button type="button" onClick={() => actions.openList('queue')} className="inline-flex items-center gap-0.5 text-[12px] font-semibold" style={{ color }}>Edit <ArrowRight size={11} /></button>}
        {actions.sendBlocked && <span className="text-[12px]" style={{ color: AMBER }}>{actions.sendBlocked}</span>}
      </span>
    )
  }
  if (!where) return null
  const seeIt = status === 'sent' || status === 'sending' || status === 'already'
  if (!showWhere && !seeIt) return null
  return (
    <span className="inline-flex items-center gap-1.5">
      {showWhere && <span className="text-[12px] font-semibold" style={{ color: where.color }}>{where.text}</span>}
      {seeIt && <button type="button" onClick={() => actions.openList('sent')} className="inline-flex items-center gap-0.5 text-[12px] font-semibold" style={{ color }}>See it <ArrowRight size={11} /></button>}
    </span>
  )
}
