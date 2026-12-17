'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// RETAINERS, A PAGE OF ITS OWN (Seb, 2026-12-17: "We should have a retainers
// section or submenu just for retainers ... where brands have accepted to
// work with us with retainers, and the details or the spec of what the
// retainer comprises ... But it also would contain ... a place where we can
// actually send, not just copy paste, but actually send to the tribe brands a
// message asking, not just asking about ABO ad sets, but also asking plain
// and simply if they are interested in working with a retainer with us").
//
// Two parts:
//   1. Your retainers: each one a brand agreed, with what it comprises
//      (lib/retainers; table retainers, migration 497), its next due date and
//      what Trybe shows sent to the brand this month. Only the member sees it.
//   2. Ask brands: the retainer question, or the own ad set question, for
//      every Trybe brand, sent into the brand's Trybe chat through SCOUT when
//      the member presses Send (components/labs/trybe-chat-send: sent means
//      seen in the chat afterwards). A press for several brands waits 30 to 60
//      seconds between them and stops at the daily most. No message names an
//      amount, and none goes without the member's press.
// A deal tracked in My brands (components/labs/TrybeRetainers, its 30 day
// smart retainer kept in trybe_outreach_settings) shows here until its
// details are added, so no retainer is kept in one place and missed in the other.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Handshake, Plus, Pencil, Trash2, Copy, ExternalLink, Check, Send, Square, CalendarClock } from 'lucide-react'
import { toast } from 'sonner'
import { requestTrybeApi } from '@/lib/extension-frame'
import { readBrandStats, readSubmissions } from '@/lib/trybe-mybrands'
import { askList, dealDraft, latestDeal, RETAINER_SENDABLE, type DealStage, type RetainerRow } from '@/lib/brand-deals'
import { amountIn, retainerCommit, RETAINER_COMMIT_MAX } from '@/lib/retainer-ask'
import {
  CURRENCIES, PAY_PERS, PAY_PER_WORDS, RETAINER_SEND_DAY_MAX, RETAINER_SEND_GAP_S, RETAINER_SEND_STOP_AFTER, RETAINER_STATUSES, STATUS_WORDS,
  dateWords, moneyWords, monthOnTrybe, nextDue, retainerLine, retainerTotals, sortRetainers, type Retainer,
} from '@/lib/retainers'
import { api as attributionApi, dealFactsOf, trybeBrandUrl, copyText, Chip, CHANNEL_WORDS, type ProgramView, type ViewData } from '@/components/labs/TrybeAttribution'
import { listChats, type TrybeChat } from '@/components/labs/brand-chat'
import { findBrandChat } from '@/lib/studio-chat'
import { sendInTrybeChat } from '@/components/labs/trybe-chat-send'
import { readRetainers, type Retainer as TrackedDeal } from '@/lib/trybe-retainer'

const PURPLE = 'var(--accent)'
const AMBER = '#B45309'
const RED = '#DC2626'
const soft = { color: 'var(--text-2)' }
const box = { borderColor: 'var(--border-2)' }
const input = { borderColor: 'var(--border-2)', background: 'var(--surface)' }
const n = (x: number) => x.toLocaleString('en-US')
/** The member's own today, YYYY-MM-DD. */
const todayHere = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
/** Recorded with the ask, so the daily most counts what this page sent (/api/retainers 'room'). */
const PAGE_TRIGGER = 'retainers-page'
const STAGE_OF: Record<'retainer' | 'ad_set', DealStage> = { retainer: 'retainer', ad_set: 'ad-set-asked' }
const STATE_WORDS: Record<RetainerRow['state'], string> = { ready: 'Ready', 'put-off': 'Put off', 'no-answer': 'No answer', 'follow-up-due': 'Follow-up due', waiting: 'Waiting', 'other-waiting': 'Other ask waiting', answered: 'Answered' }

/** The deals tracked in My brands (/api/labs/trybe 'retainers'); none when that cannot be read. */
async function trackedInMyBrands(): Promise<TrackedDeal[]> {
  try {
    const r = await fetch('/api/labs/trybe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'retainers' }), signal: AbortSignal.timeout(30_000) })
    return r.ok ? readRetainers((await r.json().catch(() => ({})))?.retainers) : []
  } catch { return [] }
}

async function retainersApi<T>(body: Record<string, unknown>): Promise<{ ok: boolean; data: (T & { needsSql?: boolean }) | null; error: string | null }> {
  try {
    const r = await fetch('/api/retainers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) })
    const d = await r.json().catch(() => ({})) as T & { error?: string; needsSql?: boolean }
    return { ok: r.ok, data: d, error: r.ok ? null : (d?.error || `MVP answered ${r.status}`) }
  } catch (e) {
    return { ok: false, data: null, error: e instanceof Error && e.name === 'TimeoutError' ? 'MVP did not answer in time' : 'MVP could not be reached' }
  }
}

type Draft = Partial<Omit<Retainer, 'payAmount' | 'videosPerMonth' | 'dueDay'>> & { payAmount?: string; videosPerMonth?: string; dueDay?: string }
const draftOf = (r: Partial<Retainer>): Draft => ({ ...r, payAmount: r.payAmount != null ? String(r.payAmount) : '', videosPerMonth: r.videosPerMonth != null ? String(r.videosPerMonth) : '', dueDay: r.dueDay != null ? String(r.dueDay) : '' })

export default function TrybeRetainersPage({ canSend = false, sendWhy = '' }: { /** SCOUT can send in Trybe's chat (the Inbox's own gate). */ canSend?: boolean; sendWhy?: string }) {
  const [view, setView] = useState<ViewData | null>(null)
  const [retainers, setRetainers] = useState<Retainer[] | null>(null)
  const [tableReady, setTableReady] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [now, setNow] = useState(() => Date.now())
  const [form, setForm] = useState<Draft | null>(null)
  const [month, setMonth] = useState<Record<string, { sent: number; approved: number } | null>>({})
  const [tracked, setTracked] = useState<TrackedDeal[]>([])
  const today = todayHere()

  const load = useCallback(async () => {
    setLoading(true)
    const [stats, mine, old] = await Promise.all([
      requestTrybeApi('GET', '/backend/api/creator/v2/brands/stats?period=all').catch(() => null),
      retainersApi<{ retainers: Retainer[]; ready: boolean }>({ action: 'list' }),
      trackedInMyBrands(),
    ])
    setTracked(old)
    let brands: unknown = null
    if (stats?.ok) brands = readBrandStats(stats.json).map((b) => ({ id: b.id, name: b.name, programs: b.programs, enrolledAt: b.enrolledAt, submitted: b.submitted, approved: b.approved }))
    setNote(stats?.ok ? null : `SCOUT could not read your brands from Trybe (${stats?.error || 'no answer'}), so only the brands MVP already knows are shown. Open Trybe in this browser and reload to see them all.`)
    if (mine.ok && mine.data) { setRetainers(mine.data.retainers); setTableReady(mine.data.ready !== false) } else setError(mine.error)
    const v = await attributionApi<ViewData>({ action: 'view', brands }, 90_000)
    setLoading(false)
    setNow(Date.now())
    if (!v.ok) { setError(v.error); return }
    setView(v.data)
  }, [])
  useEffect(() => { void load() }, [load])

  // WHAT TRYBE SHOWS SENT THIS MONTH, per live retainer with a Trybe brand: the member's own submissions to it.
  useEffect(() => {
    if (!retainers) return
    const live = retainers.filter((r) => r.trybeBrandId && (r.status === 'active' || r.status === 'starting') && !(r.trybeBrandId in month))
    if (!live.length) return
    let gone = false
    void (async () => {
      for (const r of live) {
        const x = await requestTrybeApi('GET', `/backend/api/creator/v2/brands/${encodeURIComponent(r.trybeBrandId!)}/submissions?period=all&page=1&limit=100`).catch(() => null)
        if (gone) return
        setMonth((m) => ({ ...m, [r.trybeBrandId!]: x?.ok ? monthOnTrybe(readSubmissions(x.json), todayHere()) : null }))
      }
    })()
    return () => { gone = true }
  }, [retainers, month])

  const save = async () => {
    if (!form) return
    const r = await retainersApi<{ retainer: Retainer }>({ action: 'save', retainer: form })
    if (!r.ok || !r.data?.retainer) { toast.error(r.error || 'Not saved.'); if (r.data?.needsSql) setTableReady(false); return }
    const saved = r.data.retainer
    setRetainers((xs) => [...(xs ?? []).filter((x) => x.id !== saved.id), saved])
    setForm(null)
    toast.success(`Saved the retainer with ${saved.brandName}.`)
  }
  const remove = async (x: Retainer) => {
    if (!window.confirm(`Delete the retainer with ${x.brandName}? Its details are gone for good.`)) return
    const r = await retainersApi({ action: 'delete', id: x.id })
    if (!r.ok) { toast.error(r.error || 'Not deleted.'); return }
    setRetainers((xs) => (xs ?? []).filter((y) => y.id !== x.id))
    toast.success('Deleted.')
  }

  const brands = useMemo(() => {
    const seen = new Set<string>()
    return (view?.programs ?? []).filter((p) => (seen.has(p.brandKey) ? false : (seen.add(p.brandKey), true))).sort((a, b) => a.brandName.localeCompare(b.brandName))
  }, [view])
  // Brands that said yes to a retainer (their answer recorded in Sales tracking) with no details here yet.
  const saidYes = useMemo(() => brands.filter((p) => latestDeal(p.deals.mine, 'retainer')?.retainer === 'yes' && !(retainers ?? []).some((r) => r.brandKey === p.brandKey)), [brands, retainers])
  // Deals tracked in My brands with no details here yet.
  const fromMyBrands = tracked.filter((d) => !(retainers ?? []).some((r) => r.trybeBrandId === d.brandId || r.brandKey === `t:${d.brandId}`))
  const sorted = sortRetainers(retainers ?? [])
  const totals = retainerTotals(retainers ?? [])

  return (
    <section className="rounded-xl border p-3.5 mb-4 space-y-4" style={{ ...box, background: 'var(--surface)' }} aria-label="Retainers">
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-8 h-8 shrink-0 rounded-lg inline-flex items-center justify-center" style={{ background: 'rgb(var(--brand-rgb) / 0.12)', color: PURPLE }}><Handshake size={16} /></span>
        <p className="min-w-[12rem] flex-1 text-[12px]" style={soft}>
          The retainers brands agreed with you and what each one comprises, and the retainer question for every brand you work with on Trybe. Your retainers are yours alone: MVP never shares one, and never puts an amount in a message.
        </p>
      </div>
      {error && <p className="text-[12.5px] rounded-lg px-3 py-2" style={{ background: 'rgb(220 38 38 / 0.08)', color: RED }}>{error}</p>}
      {note && <p className="text-[12px] rounded-lg px-3 py-2" style={{ background: 'rgb(180 83 9 / 0.08)', color: AMBER }}>{note}</p>}

      {/* ── 1. YOUR RETAINERS ── */}
      <div>
        <div className="flex flex-wrap items-center gap-2 mb-1.5">
          <h3 className="text-[13px] font-semibold flex-1">Your retainers</h3>
          {tableReady && !form && <button onClick={() => setForm(draftOf({ status: 'active', payCurrency: 'USD', payPer: 'month' }))} className="text-[12px] font-semibold px-2.5 py-1 rounded-lg text-white inline-flex items-center gap-1.5" style={{ background: PURPLE }}><Plus size={12} /> Add a retainer</button>}
        </div>
        {!tableReady && <p className="text-[12px] mb-2 rounded-lg px-3 py-2" style={{ background: 'rgb(180 83 9 / 0.08)', color: AMBER }}>Saving retainers needs a database update first (migration 497). Asking brands below works already.</p>}
        {retainers === null && loading && <p className="text-[12.5px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={12} className="animate-spin" /> Reading your retainers…</p>}
        {totals.count > 0 && (
          <p className="text-[12.5px] mb-2">
            <span className="font-semibold">{n(totals.count)} {totals.count === 1 ? 'retainer' : 'retainers'} running</span>
            {totals.videos > 0 ? `: ${n(totals.videos)} videos a month` : ''}
            {totals.pay.length ? `, ${totals.pay.map((p) => `${moneyWords(p.amount, p.currency)}`).join(' and ')} a month` : ''}.
            {totals.payUnknown > 0 && <span style={soft}> {n(totals.payUnknown)} without a monthly pay to count.</span>}
          </p>
        )}
        {retainers !== null && fromMyBrands.length > 0 && (
          <ul className="space-y-1.5 mb-2">{fromMyBrands.map((d) => (
            <li key={`mb-${d.brandId}`} className="rounded-lg px-3 py-2 text-[12.5px] flex flex-wrap items-center gap-2" style={{ background: 'rgb(22 163 74 / 0.08)' }}>
              <span className="flex-1 min-w-[12rem]"><span className="font-semibold">{d.name}</span>: {moneyWords(d.amount, 'USD')} for {n(d.videos)} videos ({d.kind === 'smart' ? 'smart retainer' : 'retainer'}), tracked in My brands since {dateWords(d.startedAt.slice(0, 10))}. Add what it comprises so it is kept here too.</span>
              {tableReady && <button onClick={() => setForm(draftOf({ brandName: d.name, brandKey: `t:${d.brandId}`, trybeBrandId: d.brandId, status: 'active', videosPerMonth: d.videos, payAmount: d.amount, payCurrency: 'USD', payPer: 'month', startsOn: d.startedAt.slice(0, 10), notes: d.kind === 'smart' ? 'Smart retainer: my commission counts toward the amount, and the brand tops up the rest.' : null }))} className="text-[12px] font-semibold px-2.5 py-1 rounded-lg border" style={box}>Add its details</button>}
            </li>
          ))}</ul>
        )}
        {saidYes.length > 0 && (
          <ul className="space-y-1.5 mb-2">{saidYes.map((p) => {
            const a = latestDeal(p.deals.mine, 'retainer')
            return (
              <li key={p.brandKey} className="rounded-lg px-3 py-2 text-[12.5px] flex flex-wrap items-center gap-2" style={{ background: 'rgb(22 163 74 / 0.08)' }}>
                <span className="flex-1 min-w-[12rem]"><span className="font-semibold">{p.brandName}</span> said yes to a retainer{a?.videosPerMonth ? `, ${a.videosPerMonth} videos a month` : ''}. Add what it comprises so it is kept here.</span>
                {tableReady && <button onClick={() => setForm(draftOf({ brandName: p.brandName, brandKey: p.brandKey, trybeBrandId: p.brandId, status: 'starting', videosPerMonth: a?.videosPerMonth ?? null, payCurrency: 'USD', payPer: 'month' }))} className="text-[12px] font-semibold px-2.5 py-1 rounded-lg border" style={box}>Add its details</button>}
              </li>
            )
          })}</ul>
        )}
        {form && <RetainerForm form={form} setForm={setForm} brands={brands} onSave={() => void save()} />}
        {retainers && retainers.length === 0 && !form && <p className="text-[12.5px]" style={soft}>No retainers yet. When a brand agrees to one, press Add a retainer and keep what it comprises here: the videos a month, the pay, the dates, what you deliver and how you are paid.</p>}
        <ul className="space-y-2">
          {sorted.map((r) => (
            <li key={r.id}><RetainerCard r={r} today={today} month={r.trybeBrandId ? month[r.trybeBrandId] : undefined} onEdit={() => setForm(draftOf(r))} onDelete={() => void remove(r)} /></li>
          ))}
        </ul>
      </div>

      {/* ── 2. ASK BRANDS ── */}
      {view && <AskBrands programs={view.programs} now={now} canSend={canSend} sendWhy={sendWhy} onChanged={load} />}
      {!view && loading && <p className="text-[12.5px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={12} className="animate-spin" /> Reading your brands…</p>}
    </section>
  )
}

function RetainerCard({ r, today, month, onEdit, onDelete }: { r: Retainer; today: string; month: { sent: number; approved: number } | null | undefined; onEdit: () => void; onDelete: () => void }) {
  const due = nextDue(r, today)
  const tone = r.status === 'active' ? 'ok' : r.status === 'starting' ? 'info' : r.status === 'paused' ? 'warn' : 'info'
  const details: Array<[string, string | null]> = [['What you deliver', r.deliverables], ['Usage rights', r.usageRights], ['How you are paid', r.paymentTerms], ['Contact', r.contact], ['Notes', r.notes]]
  return (
    <div className="rounded-lg border p-2.5 text-[12.5px]" style={{ ...box, opacity: r.status === 'ended' ? 0.75 : 1 }}>
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold text-[13px] flex-1 min-w-[10rem]">{r.brandName}</p>
        <Chip text={STATUS_WORDS[r.status]} tone={tone} />
        <button onClick={onEdit} className="text-[12px] inline-flex items-center gap-1" style={soft} aria-label={`Edit the retainer with ${r.brandName}`}><Pencil size={12} /> Edit</button>
        <button onClick={onDelete} className="text-[12px] inline-flex items-center gap-1" style={soft} aria-label={`Delete the retainer with ${r.brandName}`}><Trash2 size={12} /></button>
      </div>
      <p className="mt-0.5">{retainerLine(r, today)}.</p>
      {due && <p className="mt-0.5 inline-flex items-center gap-1.5" style={{ color: due.days <= 3 ? AMBER : 'var(--text)' }}><CalendarClock size={12} /> Next videos due {dateWords(due.date)}{due.days === 0 ? ', today' : due.days === 1 ? ', tomorrow' : `, in ${due.days} days`}.</p>}
      {r.trybeBrandId && (r.status === 'active' || r.status === 'starting') && (
        <p className="mt-0.5" style={soft}>{month === undefined ? 'Reading what you sent on Trybe this month…'
          : month === null ? 'MVP could not read your Trybe submissions to this brand just now.'
            : `On Trybe this month: ${n(month.sent)} sent${r.videosPerMonth ? ` of ${n(r.videosPerMonth)}` : ''}, ${n(month.approved)} approved.`}</p>
      )}
      {details.some(([, v]) => v) && (
        <dl className="mt-1.5 grid gap-x-3 gap-y-0.5" style={{ gridTemplateColumns: 'max-content 1fr' }}>
          {details.filter(([, v]) => v).flatMap(([k, v]) => [<dt key={`k-${k}`} style={soft}>{k}</dt>, <dd key={`v-${k}`} className="whitespace-pre-wrap">{v}</dd>])}
        </dl>
      )}
    </div>
  )
}

function RetainerForm({ form, setForm, brands, onSave }: { form: Draft; setForm: (f: Draft | null) => void; brands: ProgramView[]; onSave: () => void }) {
  const [busy, setBusy] = useState(false)
  const set = (k: keyof Draft, v: string | null) => setForm({ ...form, [k]: v })
  const fromList = brands.find((b) => b.brandKey === form.brandKey)
  const label = 'inline-flex flex-col gap-0.5 text-[11.5px]'
  const field = 'rounded border px-2 py-1 text-[12.5px]'
  return (
    <div className="rounded-lg border p-3 mb-2 space-y-2 text-[12.5px]" style={box}>
      <p className="font-semibold text-[13px]">{form.id ? `Edit the retainer with ${form.brandName}` : 'A retainer a brand agreed'}</p>
      <div className="flex flex-wrap gap-2">
        <label className={label} style={soft}>Brand
          <select value={fromList ? form.brandKey : '__other'} onChange={(e) => { const b = brands.find((x) => x.brandKey === e.target.value); setForm(b ? { ...form, brandKey: b.brandKey, brandName: b.brandName, trybeBrandId: b.brandId } : { ...form, brandKey: undefined, trybeBrandId: null, brandName: '' }) }} className={field} style={input}>
            {brands.map((b) => <option key={b.brandKey} value={b.brandKey}>{b.brandName}</option>)}
            <option value="__other">Another brand (type its name)</option>
          </select>
        </label>
        {!fromList && <label className={label} style={soft}>Brand name<input value={form.brandName ?? ''} onChange={(e) => set('brandName', e.target.value)} maxLength={120} className={field} style={input} /></label>}
        <label className={label} style={soft}>Where it stands
          <select value={form.status ?? 'active'} onChange={(e) => set('status', e.target.value)} className={field} style={input}>{RETAINER_STATUSES.map((s) => <option key={s} value={s}>{STATUS_WORDS[s]}</option>)}</select>
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <label className={label} style={soft}>Videos a month<input value={form.videosPerMonth ?? ''} onChange={(e) => set('videosPerMonth', e.target.value.replace(/\D/g, '').slice(0, 3))} inputMode="numeric" placeholder="8" className={`${field} w-24`} style={input} /></label>
        <label className={label} style={soft}>Pay<input value={form.payAmount ?? ''} onChange={(e) => set('payAmount', e.target.value.replace(/[^0-9.,]/g, '').slice(0, 14))} inputMode="decimal" placeholder="1200" className={`${field} w-28`} style={input} /></label>
        <label className={label} style={soft}>Currency
          <select value={form.payCurrency ?? 'USD'} onChange={(e) => set('payCurrency', e.target.value)} className={field} style={input}>{CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}</select>
        </label>
        <label className={label} style={soft}>Paid
          <select value={form.payPer ?? 'month'} onChange={(e) => set('payPer', e.target.value)} className={field} style={input}>{PAY_PERS.map((p) => <option key={p} value={p}>{PAY_PER_WORDS[p]}</option>)}</select>
        </label>
        <label className={label} style={soft}>Videos due by (day of the month)<input value={form.dueDay ?? ''} onChange={(e) => set('dueDay', e.target.value.replace(/\D/g, '').slice(0, 2))} inputMode="numeric" placeholder="25" className={`${field} w-24`} style={input} /></label>
      </div>
      <div className="flex flex-wrap gap-2">
        <label className={label} style={soft}>Starts<input type="date" value={form.startsOn ?? ''} onChange={(e) => set('startsOn', e.target.value || null)} className={field} style={input} /></label>
        <label className={label} style={soft}>Ends or renews<input type="date" value={form.endsOn ?? ''} onChange={(e) => set('endsOn', e.target.value || null)} className={field} style={input} /></label>
        <label className={label} style={soft}>Contact at the brand<input value={form.contact ?? ''} onChange={(e) => set('contact', e.target.value)} maxLength={120} placeholder="Rachael" className={field} style={input} /></label>
      </div>
      <label className={`${label} w-full`} style={soft}>What you deliver (platforms, raw files, hooks, anything else)<textarea value={form.deliverables ?? ''} onChange={(e) => set('deliverables', e.target.value)} rows={2} maxLength={1500} placeholder="8 TikTok style videos a month on Trybe, 3 hooks each, raw files" className={field} style={input} /></label>
      <label className={`${label} w-full`} style={soft}>Usage rights<input value={form.usageRights ?? ''} onChange={(e) => set('usageRights', e.target.value)} maxLength={600} placeholder="Paid ads on Meta and TikTok for 90 days" className={field} style={input} /></label>
      <label className={`${label} w-full`} style={soft}>How and when you are paid<input value={form.paymentTerms ?? ''} onChange={(e) => set('paymentTerms', e.target.value)} maxLength={600} placeholder="On the 1st, through Trybe" className={field} style={input} /></label>
      <label className={`${label} w-full`} style={soft}>Notes<textarea value={form.notes ?? ''} onChange={(e) => set('notes', e.target.value)} rows={2} maxLength={3000} className={field} style={input} /></label>
      <div className="flex flex-wrap items-center gap-2">
        <button disabled={busy} onClick={async () => { setBusy(true); await Promise.resolve(onSave()); setBusy(false) }} className="text-[12px] font-semibold px-2.5 py-1 rounded-lg text-white inline-flex items-center gap-1.5" style={{ background: PURPLE }}>{busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Save</button>
        <button onClick={() => setForm(null)} className="text-[12px] px-2.5 py-1 rounded-lg border" style={box}>Cancel</button>
        <span className="text-[11.5px]" style={soft}>Only you see this. MVP never shares a retainer or puts its pay in a message.</span>
      </div>
    </div>
  )
}

// ── 2. ASK BRANDS, AND SEND IT ON TRYBE ──────────────────────────────────────
type Mark = 'sent' | 'put-off' | 'closed'

function AskBrands({ programs, now, canSend, sendWhy, onChanged }: { programs: ProgramView[]; now: number; canSend: boolean; sendWhy: string; onChanged: () => void }) {
  const [kind, setKind] = useState<'retainer' | 'ad_set'>('retainer')
  const [commit, setCommit] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [marks, setMarks] = useState<Record<string, Mark>>({})
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [run, setRun] = useState<{ done: number; total: number; on: string; wait: number; said: string } | null>(null)
  const stop = useRef(false)
  const chats = useRef<{ chats: TrybeChat[]; me: string[] } | null>(null)
  const list = useMemo(() => askList(programs.map((v) => ({ programId: v.programId, brandKey: v.brandKey, brandName: v.brandName, approved: v.approved, mine: v.deals.mine, requests: v.requests })), now, kind), [programs, now, kind])
  const byId = useMemo(() => new Map(programs.map((v) => [v.programId, v])), [programs])
  const c = retainerCommit(commit)
  const stage = STAGE_OF[kind]
  const sendable = (r: RetainerRow) => (marks[r.brandKey] === 'closed' || (RETAINER_SENDABLE.has(r.state) && !(r.state === 'no-answer' && r.openId))) && marks[r.brandKey] !== 'sent' && marks[r.brandKey] !== 'put-off'
  const textOf = (r: RetainerRow) => { const v = byId.get(r.programId); return edits[`${kind}:${r.brandKey}`] ?? (v ? dealDraft(stage, dealFactsOf(v, { commit: kind === 'retainer' ? c : null })) : '') }
  const ready = list.filter(sendable)
  const shown = showAll ? list : list.slice(0, 20)
  const mark = (k: string, m: Mark) => setMarks((x) => ({ ...x, [k]: m }))

  // One brand: the message into its Trybe chat through SCOUT, seen there afterwards, then recorded for follow-ups.
  const sendOne = async (r: RetainerRow): Promise<{ ok: boolean; why?: string }> => {
    const v = byId.get(r.programId)
    if (!v) return { ok: false, why: 'MVP lost this brand; reload the page.' }
    const text = textOf(r).trim()
    const money = amountIn(text)
    if (money) return { ok: false, why: `The message names an amount (${money}). MVP does not send amounts; take it out first.` }
    if (!text) return { ok: false, why: 'The message is empty.' }
    const room = await retainersApi<{ room: number; sentToday: number; max: number }>({ action: 'room' })
    if (!room.ok || !room.data) return { ok: false, why: `MVP could not check today’s sends (${room.error || 'no answer'}).` }
    if (room.data.room <= 0) return { ok: false, why: `MVP has sent ${n(room.data.sentToday)} of these on Trybe in the last 24 hours, the most for a day. The rest can go tomorrow.` }
    if (!chats.current) {
      const all = await listChats(3)
      if (!all.ok) return { ok: false, why: all.why }
      chats.current = { chats: all.chats, me: all.me }
    }
    const chat = findBrandChat(chats.current.chats, { id: v.brandId || `name:${v.brandName}`, name: v.brandName })
    if (!chat) return { ok: false, why: `MVP found no chat with ${v.brandName} in your latest ${n(chats.current.chats.length)} chats on Trybe. Open ${v.brandName} on Trybe and send it there, then press I sent it.` }
    const sent = await sendInTrybeChat(chat.id, text, chats.current.me, '')
    if (!sent.sent) return { ok: false, why: sent.text }
    const rec = await attributionApi({ action: 'sent', programId: v.programId, kind, trigger: PAGE_TRIGGER, text, channel: 'trybe' })
    mark(r.brandKey, 'sent')
    if (!rec.ok) toast.warning(`Sent to ${v.brandName} on Trybe${sent.already ? ' (it was already in the chat)' : ''}, but MVP could not record it: ${rec.error}. MVP will not remind you to follow up on it.`)
    return { ok: true, why: sent.already ? 'It was already in the chat, so it was not sent twice.' : undefined }
  }

  const sendPicked = async () => {
    const rows = list.filter((r) => picked.has(r.brandKey) && sendable(r))
    if (!rows.length) return
    stop.current = false
    let fails = 0, done = 0
    const said: string[] = []
    for (let i = 0; i < rows.length; i++) {
      if (stop.current) { said.push('Stopped.'); break }
      if (i > 0) {
        const wait = RETAINER_SEND_GAP_S[0] + Math.floor(Math.random() * (RETAINER_SEND_GAP_S[1] - RETAINER_SEND_GAP_S[0] + 1))
        for (let s = wait; s > 0 && !stop.current; s--) { setRun({ done, total: rows.length, on: rows[i].brandName, wait: s, said: '' }); await new Promise((res) => setTimeout(res, 1000)) }
        if (stop.current) { said.push('Stopped.'); break }
      }
      setRun({ done, total: rows.length, on: rows[i].brandName, wait: 0, said: '' })
      const r = await sendOne(rows[i])
      if (r.ok) { done++; fails = 0; setPicked((p) => { const q = new Set(p); q.delete(rows[i].brandKey); return q }) }
      else {
        fails++
        said.push(`${rows[i].brandName}: ${r.why}`)
        if (/the most for a day/.test(r.why || '')) break
        if (fails >= RETAINER_SEND_STOP_AFTER) { said.push(`Stopped after ${RETAINER_SEND_STOP_AFTER} failed sends in a row.`); break }
      }
    }
    setRun(null)
    if (done) toast.success(`Sent to ${n(done)} ${done === 1 ? 'brand' : 'brands'} on Trybe. MVP will remind you to follow up after 5 days.`)
    if (said.length) toast.error(said.join(' '), { duration: 15_000 })
  }

  const close = () => { if (Object.keys(marks).length) { setMarks({}); onChanged() } }
  if (!list.length) return null
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-1.5">
        <h3 className="text-[13px] font-semibold flex-1">Ask brands</h3>
        <Chip text={`${n(ready.length)} ready to ask`} tone={ready.length ? 'info' : 'ok'} />
        {Object.keys(marks).length > 0 && <button onClick={close} className="text-[12px] underline" style={soft}>Refresh the list</button>}
      </div>
      <div className="flex flex-wrap gap-3 text-[12.5px] mb-1.5" role="radiogroup" aria-label="Which question">
        <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="radio" disabled={!!run} checked={kind === 'retainer'} onChange={() => { setKind('retainer'); setPicked(new Set()) }} /> Would you work with me on a monthly retainer?</label>
        <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="radio" disabled={!!run} checked={kind === 'ad_set'} onChange={() => { setKind('ad_set'); setPicked(new Set()) }} /> Do you run ABO, and could I have my own ad set?</label>
      </div>
      {kind === 'retainer' && (
        <label className="flex flex-wrap items-center gap-2 text-[12.5px] mb-1.5">
          <span>Videos a month you could commit to (optional, goes in every message)</span>
          <input type="number" min={1} max={RETAINER_COMMIT_MAX} inputMode="numeric" disabled={!!run} value={commit} onChange={(e) => setCommit(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="8" aria-label="Videos a month you could commit to" className="rounded border px-2 py-1 text-[12.5px] w-20" style={input} />
        </label>
      )}
      <p className="text-[12px] mb-2" style={soft}>
        Each message says only what Trybe shows (how many of your videos the brand approved){kind === 'retainer' ? ' and the number you type' : ''}, and never names an amount: the brand says its terms. Nothing goes until you press Send. Send puts it in the brand&rsquo;s Trybe chat through SCOUT and checks that it shows there. Several at once go {RETAINER_SEND_GAP_S[0]} to {RETAINER_SEND_GAP_S[1]} seconds apart, at most {RETAINER_SEND_DAY_MAX} a day, so keep this page open while they go. One ask at a brand at a time.
      </p>
      {!canSend && <p className="text-[12px] mb-2 rounded-lg px-3 py-2" style={{ background: 'rgb(180 83 9 / 0.08)', color: AMBER }}>{sendWhy || 'Sending from MVP needs SCOUT in this browser with Trybe open.'} You can still copy each message and send it on Trybe yourself.</p>}
      {canSend && (
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <button disabled={!!run || !picked.size} onClick={() => void sendPicked()} className="text-[12px] font-semibold px-2.5 py-1 rounded-lg text-white inline-flex items-center gap-1.5 disabled:opacity-60" style={{ background: PURPLE }}><Send size={12} /> Send to {n(list.filter((r) => picked.has(r.brandKey) && sendable(r)).length)} ticked {picked.size === 1 ? 'brand' : 'brands'}</button>
          <button disabled={!!run} onClick={() => setPicked(new Set(ready.map((r) => r.brandKey)))} className="text-[12px] px-2.5 py-1 rounded-lg border" style={box}>Tick all {n(ready.length)} ready</button>
          {picked.size > 0 && !run && <button onClick={() => setPicked(new Set())} className="text-[12px] underline" style={soft}>Untick all</button>}
          {run && <button onClick={() => { stop.current = true }} className="text-[12px] px-2.5 py-1 rounded-lg border inline-flex items-center gap-1.5" style={box}><Square size={11} /> Stop</button>}
        </div>
      )}
      {run && <p className="text-[12.5px] mb-2 inline-flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> {run.wait ? `${n(run.done)} of ${n(run.total)} sent. Next: ${run.on} in ${run.wait} s.` : `Sending to ${run.on} (${n(run.done + 1)} of ${n(run.total)})…`}</p>}
      <ul className="space-y-1.5">
        {shown.map((r) => {
          const v = byId.get(r.programId)
          if (!v) return null
          return (
            <li key={`${kind}-${r.brandKey}`}>
              <AskRow r={r} v={v} kind={kind} text={textOf(r)} mark={marks[r.brandKey] ?? null} sendable={sendable(r)} canSend={canSend} busy={!!run}
                picked={picked.has(r.brandKey)} onPick={(on) => setPicked((p) => { const q = new Set(p); if (on) q.add(r.brandKey); else q.delete(r.brandKey); return q })}
                onEdit={(t) => setEdits((x) => ({ ...x, [`${kind}:${r.brandKey}`]: t }))} onMark={(m) => mark(r.brandKey, m)} onSend={() => sendOne(r)} />
            </li>
          )
        })}
      </ul>
      {list.length > 20 && <button onClick={() => setShowAll((x) => !x)} className="text-[12px] font-semibold underline mt-1.5" style={{ color: PURPLE }}>{showAll ? 'Show fewer' : `Show all ${n(list.length)} brands`}</button>}
    </div>
  )
}

function AskRow({ r, v, kind, text, mark, sendable, canSend, busy: running, picked, onPick, onEdit, onMark, onSend }: {
  r: RetainerRow; v: ProgramView; kind: 'retainer' | 'ad_set'; text: string; mark: Mark | null; sendable: boolean; canSend: boolean; busy: boolean
  picked: boolean; onPick: (on: boolean) => void; onEdit: (t: string) => void; onMark: (m: Mark) => void; onSend: () => Promise<{ ok: boolean; why?: string }>
}) {
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [channel, setChannel] = useState('trybe')
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null)
  const recordSent = async () => {
    setBusy(true)
    const x = await attributionApi({ action: 'sent', programId: v.programId, kind, trigger: 'retainers-copied', text, channel })
    setBusy(false)
    if (!x.ok) { toast.error(x.error || 'Not recorded.'); return }
    toast.success(`Recorded. MVP will remind you to follow up if ${v.brandName} has not answered in 5 days.`)
    onMark('sent')
  }
  const notNow = async () => {
    setBusy(true)
    // Its own trigger: a put off is not a send, so it does not count toward the daily most.
    const x = await attributionApi({ action: 'not-now', programId: v.programId, kind, trigger: 'retainers-put-off' })
    setBusy(false)
    if (!x.ok) { toast.error(x.error || 'Not saved.'); return }
    toast.success(`Put off. MVP will not offer it at ${v.brandName} again for 60 days.`)
    onMark('put-off')
  }
  const stopWaiting = async () => {
    if (!r.openId) return
    setBusy(true)
    const x = await attributionApi({ action: 'dismiss', requestId: r.openId })
    setBusy(false)
    if (!x.ok) { toast.error(x.error || 'Not closed.'); return }
    toast.success('Closed. You can ask again now.')
    onMark('closed')
  }
  const send = async () => {
    setBusy(true); setSaid(null)
    const x = await onSend()
    setBusy(false)
    setSaid(x.ok ? { text: x.why || 'Sent on Trybe, and it shows in the chat. MVP will remind you to follow up.', bad: false } : { text: x.why || 'Not sent.', bad: true })
  }
  const line = mark === 'sent' ? 'Sent. MVP will remind you to follow up after 5 days.' : mark === 'put-off' ? 'Put off for 60 days.' : mark === 'closed' ? 'The unanswered ask is closed. You can ask again.' : r.words
  const chip = mark === 'sent' ? 'Sent' : mark === 'put-off' ? 'Put off' : mark === 'closed' ? 'Ready again' : r.state === 'ready' ? null : STATE_WORDS[r.state]
  const tone: 'ok' | 'warn' | 'info' = mark === 'sent' || r.state === 'answered' ? 'ok' : r.state === 'follow-up-due' || r.state === 'other-waiting' ? 'warn' : 'info'
  return (
    <div className="rounded border px-2 py-1.5 text-[12.5px]" style={box}>
      <div className="flex flex-wrap items-center gap-2">
        {canSend && sendable && <input type="checkbox" checked={picked} disabled={running} onChange={(e) => onPick(e.target.checked)} aria-label={`Tick ${v.brandName}`} />}
        <p className="font-semibold flex-1 min-w-[9rem]">{v.brandName}</p>
        {chip && <Chip text={chip} tone={tone} />}
      </div>
      <p style={soft}>{line}</p>
      {sendable && (
        <>
          {!editing && <p className="mt-1 truncate" style={soft} title={text}>&ldquo;{text}&rdquo;</p>}
          {editing && (
            <div className="mt-1.5 space-y-1.5">
              <textarea value={text} onChange={(e) => onEdit(e.target.value)} rows={4} className="w-full rounded border px-2 py-1.5 text-[12.5px] leading-snug" style={input} aria-label={`The message to ${v.brandName}`} />
              <label className="text-[12px] inline-flex items-center gap-1" style={soft}>If you send it yourself, sent by
                <select value={channel} onChange={(e) => setChannel(e.target.value)} className="rounded border px-1.5 py-0.5" style={input}>{Object.entries(CHANNEL_WORDS).map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select>
              </label>
            </div>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {canSend && <button disabled={busy || running} onClick={() => void send()} className="text-[12px] font-semibold px-2 py-0.5 rounded-lg text-white inline-flex items-center gap-1 disabled:opacity-60" style={{ background: PURPLE }}>{busy ? <Loader2 size={11} className="animate-spin" /> : <Send size={11} />} Send on Trybe</button>}
            <button onClick={() => void copyText(text)} className="text-[12px] px-2 py-0.5 rounded-lg border inline-flex items-center gap-1" style={box}><Copy size={11} /> Copy</button>
            <a href={trybeBrandUrl(v.brandId)} target="_blank" rel="noopener noreferrer" className="text-[12px] px-2 py-0.5 rounded-lg border inline-flex items-center gap-1" style={{ ...box, color: 'var(--text)' }}><ExternalLink size={11} /> Open {v.brandName} on Trybe</a>
            <button disabled={busy || running} onClick={() => void recordSent()} className="text-[12px] px-2 py-0.5 rounded-lg border inline-flex items-center gap-1" style={box}><Check size={11} /> I sent it myself</button>
            {r.state === 'ready' && !mark && <button disabled={busy || running} onClick={() => void notNow()} className="text-[12px] px-2 py-0.5 rounded-lg border" style={box}>Not now</button>}
            <button onClick={() => setEditing((x) => !x)} className="text-[12px] px-2 py-0.5 underline" style={soft}>{editing ? 'Done editing' : 'See or edit the message'}</button>
          </div>
        </>
      )}
      {said && <p className="mt-1 text-[12px]" style={{ color: said.bad ? RED : 'var(--text)' }}>{said.text}</p>}
      {r.state === 'no-answer' && r.openId && !mark && <button disabled={busy} onClick={() => void stopWaiting()} className="mt-1.5 text-[12px] px-2 py-0.5 rounded-lg border" style={box}>Stop waiting, so you can ask again</button>}
      {r.state === 'other-waiting' && <a href={`/trybe?tab=attribution&brand=${encodeURIComponent(r.brandKey)}`} className="mt-1 inline-block text-[12px] underline" style={{ color: PURPLE }}>Open {v.brandName} in Sales tracking</a>}
    </div>
  )
}
