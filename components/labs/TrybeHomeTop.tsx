'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TOP OF THE TRYBE HOME, AS THE MOCKUP SEB APPROVED (2026-12-21: "yes
// build as shown"): a greeting with when MVP last read your TRYBE and Read
// again; four money cards (coming to you, the last 7 days against the 7
// before, the last 30 days a day, approved of sent); what needs you, as
// chips; your brands' pay changes in percent next to where to focus; and the
// best bets, each saying why it is here, with Not for me. The figures are
// worked out in lib/trybe-home-top. A figure not read says so, never $0.

import { useState, type MouseEvent, type ReactNode } from 'react'
import { Loader2, RefreshCw, Ban, PenLine, ArrowUpRight } from 'lucide-react'
import { ui } from '@/components/labs/trybe-ui'
import { BrandName, BrandOpen, useBrandOpen } from '@/components/labs/trybe-dossier-context'
import { BrandMark } from '@/components/labs/TrybeFinderControls'
import { FOCUS_TAG_WORDS, BET_TAG_WORDS, type FocusPick, type FocusTag, type BetTag, type WeekChange } from '@/lib/trybe-home-top'
import { walletLine, type Wallet } from '@/lib/trybe-wallet'

const UP = '#059669'
const DOWN = '#DC2626'
const toneColor = (t: 'up' | 'down' | 'flat' | null) => (t === 'up' ? UP : t === 'down' ? DOWN : 'var(--text-2)')

const ago = (at: number | null) => {
  if (!at) return 'not yet'
  const m = Math.round((Date.now() - at) / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`
  const h = Math.round(m / 60)
  return `${h} hour${h === 1 ? '' : 's'} ago`
}

/** $2,360 with its cents smaller, as TRYBE sends it. */
function Cash({ n }: { n: number }) {
  const c = Math.round(n * 100)
  const whole = Math.floor(c / 100)
  return <>{`$${whole.toLocaleString('en-US')}`}<span style={{ fontSize: '0.6em', opacity: 0.72 }}>.{String(c % 100).padStart(2, '0')}</span></>
}

// ── THE GREETING ─────────────────────────────────────────────────────────────

export function HomeGreeting({ name, canMoney, readAt, reading, onReadAgain }: { name: string; canMoney: boolean; readAt: number | null; reading: boolean; onReadAgain: () => void }) {
  const h = new Date().getHours()
  const hello = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
  const first = (name || '').trim().split(/\s+/)[0] || ''
  const who = /^[A-Za-z\u00C0-\u024F][A-Za-z\u00C0-\u024F'-]{0,19}$/.test(first) ? `, ${first.charAt(0).toUpperCase()}${first.slice(1)}` : ''
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[13px] font-semibold" style={ui.mid} suppressHydrationWarning>{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
        <h2 className="text-[28px] sm:text-[32px] font-bold leading-tight mt-0.5" style={{ ...ui.num, ...ui.text }} suppressHydrationWarning>{hello}{who}</h2>
      </div>
      {canMoney ? (
        <div className="flex flex-wrap items-center gap-2.5 rounded-2xl pl-3.5 pr-1.5 py-1.5" style={ui.card}>
          <span className="text-[13px]" style={ui.mid}>Read from your TRYBE through SCOUT <b style={ui.text}>{reading ? 'now' : ago(readAt)}</b></span>
          <button type="button" onClick={onReadAgain} disabled={reading} className="inline-flex items-center gap-1.5 rounded-xl px-3.5 min-h-[40px] text-[13px] font-bold disabled:opacity-60" style={{ background: 'var(--accent)', color: '#fff' }}>
            {reading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Read again
          </button>
        </div>
      ) : (
        <p className="text-[13px] rounded-2xl px-3.5 py-2.5" style={{ ...ui.card, ...ui.mid }}>Your money on TRYBE shows here once SCOUT reads your TRYBE.</p>
      )}
    </div>
  )
}

// ── THE MONEY CARDS ──────────────────────────────────────────────────────────

function Card({ label, onClick, accent = false, children }: { label: string; onClick: () => void; accent?: boolean; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="text-left rounded-[18px] p-5 flex flex-col gap-2.5 transition-[box-shadow,transform] hover:-translate-y-px hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
      style={accent ? { background: 'var(--accent)', color: '#fff', border: '1px solid transparent', outlineColor: 'var(--accent)' } : { ...ui.card, outlineColor: 'var(--accent)' }}>
      <span className="text-[13px] font-bold" style={accent ? { opacity: 0.92 } : ui.mid}>{label}</span>
      {children}
    </button>
  )
}
const Big = ({ children, muted = false, onAccent = false }: { children: ReactNode; muted?: boolean; onAccent?: boolean }) => (
  <span className="font-bold leading-none" style={{ ...ui.num, fontSize: muted ? 18 : 32, opacity: muted ? (onAccent ? 0.92 : 0.6) : 1 }}>{children}</span>
)

export function MoneyCards({ canMoney, wallet, walletWhy, last7, last30, week, pace, sent, approved, pending, notCounted = 0, reading, go }: {
  canMoney: boolean
  wallet: Wallet | null
  walletWhy: string
  last7: number | null
  last30: number | null
  week: WeekChange
  pace: { words: string; tone: 'up' | 'down' | 'flat' | null }
  sent: number | null
  approved: number | null
  pending: number | null
  /** Brands whose videos TRYBE did not count in the sum (not read). */
  notCounted?: number
  reading: boolean
  go: (tab: 'analytics' | 'submissions') => void
}) {
  const notRead = canMoney ? (reading ? 'Reading TRYBE' : 'Not read') : 'Needs SCOUT'
  const parts = wallet && wallet.total ? [wallet.available ?? 0, wallet.processing ?? 0].map((x) => Math.max(0, Math.min(100, (x / (wallet.total as number)) * 100))) : null
  const before = week.before
  const peak = Math.max(last7 ?? 0, before ?? 0, 0.01)
  return (
    <div data-tour="home-tiles" className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))' }}>
      <Card label="Coming to you" accent onClick={() => go('analytics')}>
        {wallet && wallet.total != null ? <Big><Cash n={wallet.total} /></Big> : <Big muted onAccent>{canMoney ? (walletWhy || notRead) : notRead}</Big>}
        {parts && (
          <span className="flex h-2 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.25)' }} aria-hidden="true">
            <span style={{ width: `${parts[0]}%`, background: '#fff' }} /><span style={{ width: `${parts[1]}%`, background: 'rgba(255,255,255,0.65)' }} />
          </span>
        )}
        <span className="text-[12.5px] leading-snug" style={{ opacity: 0.95 }}>{wallet ? `${walletLine(wallet)}. TRYBE\u2019s own wallet.` : 'Available, processing and upcoming, from TRYBE\u2019s wallet.'}</span>
      </Card>
      <Card label="Last 7 days" onClick={() => go('analytics')}>
        {last7 != null ? <Big><Cash n={last7} /></Big> : <Big muted>{notRead}</Big>}
        {last7 != null && (
          <span className="flex items-end gap-2">
            {before != null && (
              <span className="flex items-end gap-1 shrink-0" role="img" aria-label={`The 7 days before: $${Math.round(before).toLocaleString('en-US')}. Last 7 days: $${Math.round(last7).toLocaleString('en-US')}.`}>
                <span className="w-5 rounded-md" style={{ height: Math.max(4, Math.round((before / peak) * 34)), background: 'var(--surface-2)', border: '1px solid var(--border)' }} />
                <span className="w-5 rounded-md" style={{ height: Math.max(4, Math.round((last7 / peak) * 34)), background: 'var(--accent)' }} />
              </span>
            )}
            <span className="text-[12.5px] font-bold leading-snug" style={{ color: toneColor(week.tone) }}>{week.words || (reading ? 'Reading the 7 days before' : 'The 7 days before were not read')}</span>
          </span>
        )}
      </Card>
      <Card label="Last 30 days" onClick={() => go('analytics')}>
        {last30 != null ? <Big><Cash n={last30} /></Big> : <Big muted>{notRead}</Big>}
        {pace.words && <PaceLine words={pace.words} tone={pace.tone} />}
      </Card>
      <Card label="Approved, last 30 days" onClick={() => go('submissions')}>
        {approved != null && sent != null ? <Big>{approved.toLocaleString('en-US')} <span className="text-[15px] font-semibold" style={ui.soft}>of {sent.toLocaleString('en-US')} sent</span></Big> : <Big muted>{notRead}</Big>}
        {approved != null && sent != null && sent > 0 && (
          <>
            <span className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--surface-2)' }} aria-hidden="true"><span className="block h-full" style={{ width: `${Math.min(100, (approved / sent) * 100)}%`, background: 'var(--accent)' }} /></span>
            <span className="text-[12.5px]" style={ui.mid}>{Math.round((approved / sent) * 100)}% of what you sent.{pending != null ? ` ${pending} waiting for a brand.` : ''}{notCounted > 0 ? ` ${notCounted} brand${notCounted === 1 ? '' : 's'} not read, so not counted.` : ''}</span>
          </>
        )}
      </Card>
    </div>
  )
}

/** The month a day, then the week against it in its colour. */
function PaceLine({ words, tone }: { words: string; tone: 'up' | 'down' | 'flat' | null }) {
  const k = words.indexOf('. ')
  if (k < 0) return <span className="text-[12.5px] leading-snug" style={ui.mid}>{words}</span>
  return <span className="text-[12.5px] leading-snug" style={ui.mid}>{words.slice(0, k + 1)} <b style={{ color: toneColor(tone) }}>{words.slice(k + 2)}</b></span>
}

// ── WHAT NEEDS YOU, AS CHIPS ─────────────────────────────────────────────────

export interface NeedChip { key: string; text: string; onClick: () => void; late?: boolean }
export function NeedsChips({ chips, notRead, waiting }: { chips: NeedChip[]; notRead: string[]; waiting: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2.5" data-tour="needs-you">
      <span className="text-[14px] font-bold" style={ui.text}>
        {waiting ? 'Working out what needs you' : chips.length ? `${chips.length} thing${chips.length === 1 ? '' : 's'} need${chips.length === 1 ? 's' : ''} you` : notRead.length ? 'Nothing needs you in what MVP could read' : 'Nothing needs you right now'}
      </span>
      {chips.map((c) => (
        <button key={c.key} type="button" onClick={c.onClick} className="inline-flex items-center gap-1.5 rounded-full px-3.5 min-h-[40px] text-[13px] font-semibold"
          style={{ background: c.late ? 'rgba(220,38,38,0.10)' : 'rgba(217,119,6,0.12)', border: `1px solid ${c.late ? 'rgba(220,38,38,0.35)' : 'rgba(217,119,6,0.35)'}`, color: 'var(--text)' }}>
          {c.text} <ArrowUpRight size={13} aria-hidden="true" />
        </button>
      ))}
      {notRead.length > 0 && <span className="text-[12.5px]" style={ui.soft}>Not read yet: {notRead.join(', ')}.</span>}
    </div>
  )
}

// ── YOUR BRANDS' PAY CHANGED ─────────────────────────────────────────────────

export interface PayRow { brand_id: string; name: string; before: string | null; after: string | null; at: string; pct: number | null; dir: 'up' | 'down' | null }
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

export function PayChanged({ rows, read, failed = null, retry = true, onAll }: { rows: PayRow[]; read: boolean; failed?: string | null; retry?: boolean; onAll: () => void }) {
  return (
    <section className="rounded-[18px] p-5 flex flex-col gap-3.5" style={ui.card} aria-label="Your brands' pay changed">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <h3 className="text-[17px] font-bold" style={{ ...ui.num, ...ui.text }}>Your brands&rsquo; pay changed</h3>
        <button type="button" onClick={onAll} className="text-[13px] font-bold hover:underline" style={{ color: ui.accentText }}>See all in What changed</button>
      </div>
      {!read && failed ? <p className="text-[13.5px]" style={ui.mid}>MVP could not read what changed on TRYBE: {failed}.{retry ? ' Open What changed to try again.' : ''}</p>
        : !read ? <p className="text-[13.5px] inline-flex items-center gap-2" style={ui.soft}><Loader2 size={14} className="animate-spin" /> Reading what changed on TRYBE&hellip;</p>
        : rows.length === 0 ? <p className="text-[13.5px]" style={ui.mid}>None of the brands on your list changed pay in the last 7 days.</p> : rows.slice(0, 3).map((r, i) => {
        const tone = r.dir === 'up' ? UP : r.dir === 'down' ? DOWN : 'var(--text-2)'
        return (
          <BrandOpen key={`${r.brand_id}${i}`} id={r.brand_id} name={r.name} className="flex items-center gap-3.5 rounded-2xl p-3.5" style={{ background: r.dir === 'up' ? 'rgba(5,150,105,0.08)' : r.dir === 'down' ? 'rgba(220,38,38,0.07)' : 'var(--surface-2)', border: `1px solid ${r.dir === 'up' ? 'rgba(5,150,105,0.28)' : r.dir === 'down' ? 'rgba(220,38,38,0.25)' : 'var(--border)'}` }}>
            <BrandMark name={r.name} website={null} size={42} />
            <div className="min-w-0 flex-1">
              <span className="text-[11.5px] font-bold uppercase block" style={{ color: tone, letterSpacing: '0.05em' }}>{r.dir === 'up' ? 'Pay raised' : r.dir === 'down' ? 'Pay lowered' : 'Pay changed'}</span>
              <BrandName id={r.brand_id} name={r.name} className="text-[15px] font-bold block truncate" style={ui.text} />
              <span className="text-[13px] block" style={ui.mid}>{r.before && r.after ? `${r.before} to ${r.after}` : `Now ${r.after || 'not shown'}`}</span>
            </div>
            <div className="text-right shrink-0">
              {r.pct != null && r.pct !== 0 && <span className="block text-[22px] font-bold leading-none" style={{ ...ui.num, color: tone }}>{r.pct > 0 ? 'Up' : 'Down'} {Math.abs(r.pct)}%</span>}
              <span className="block text-[12px] mt-1" style={ui.soft}>{day(r.at)}</span>
            </div>
          </BrandOpen>
        )
      })}
    </section>
  )
}

// ── WHERE TO FOCUS ───────────────────────────────────────────────────────────

const TAG_LOOK: Record<FocusTag, { background: string; color: string }> = {
  top: { background: 'var(--text)', color: 'var(--bg, #fff)' },
  more: { background: 'rgba(5,150,105,0.14)', color: 'var(--text)' },
  next: { background: 'rgb(var(--brand-rgb) / 0.14)', color: 'var(--accent-text, var(--accent))' },
}

export function WhereToFocus({ picks, note, onAll }: { picks: FocusPick[]; note: string | null; onAll: () => void }) {
  return (
    <section className="rounded-[18px] p-5 flex flex-col gap-2" style={ui.card} aria-label="Where to focus">
      <div className="flex items-baseline justify-between gap-3 flex-wrap mb-1">
        <h3 className="text-[17px] font-bold" style={{ ...ui.num, ...ui.text }}>Where to focus</h3>
        <button type="button" onClick={onAll} className="text-[13px] font-bold hover:underline" style={{ color: ui.accentText }}>Open My brands</button>
      </div>
      {picks.length === 0 ? <p className="text-[13.5px]" style={ui.mid}>{note || 'Nothing to say yet.'}</p> : picks.map((p, i) => (
        <BrandOpen key={p.id} id={p.id} name={p.name} className="flex items-start gap-3 rounded-xl px-1 py-2.5" style={{ borderTop: i ? '1px solid var(--border)' : undefined }}>
          <BrandMark name={p.name} website={null} size={38} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <BrandName id={p.id} name={p.name} className="text-[15px] font-bold" style={ui.text} />
              <span className="text-[11.5px] font-bold rounded-full px-2.5 py-[3px]" style={TAG_LOOK[p.tag]}>{FOCUS_TAG_WORDS[p.tag]}</span>
            </div>
            <p className="text-[13px] mt-1 leading-snug" style={ui.mid}>{p.why}</p>
          </div>
        </BrandOpen>
      ))}
      {picks.length > 0 && note && <p className="text-[11.5px] mt-1" style={ui.soft}>{note}</p>}
    </section>
  )
}

// ── BEST BETS, EACH SAYING WHY ───────────────────────────────────────────────

export interface BetCardIn { brand_id: string; name: string; website: string | null; categories: string[]; pay: string | null; line: string; tags: BetTag[]; fallback: string | null }

function OpenBrand({ id, name }: { id: string; name: string }) {
  const open = useBrandOpen()
  if (!open) return null
  return (
    <button type="button" onClick={(e: MouseEvent<HTMLElement>) => open(id, name)(e)} className="inline-flex items-center rounded-xl px-4 min-h-[44px] text-[13.5px] font-bold" style={{ border: '1px solid var(--border-2, var(--border))', color: 'var(--text)' }}>
      Brand page
    </button>
  )
}

export function BetCards({ bets, aside, onPass, onAsk, onSeeAll }: { bets: BetCardIn[]; aside: string; onPass?: (id: string) => Promise<boolean>; onAsk?: (id: string) => Promise<void>; onSeeAll: () => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const run = async (key: string, job: () => Promise<unknown>) => { setBusy(key); try { await job() } finally { setBusy(null) } }
  return (
    <section id="trybe-best-bets" className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h3 className="text-[20px] font-bold" style={{ ...ui.num, ...ui.text }}>Best bets for you today</h3>
        <span className="text-[13px]" style={ui.soft}>{aside}</span>
      </div>
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
        {bets.map((b) => (
          <BrandOpen key={b.brand_id} id={b.brand_id} name={b.name} lift className="rounded-[18px] p-4 flex flex-col gap-3" style={ui.card}>
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-wrap gap-1.5 min-h-[24px]">
                {b.tags.map((t) => (
                  <span key={t} className="text-[11.5px] font-bold rounded-full px-2.5 py-1" style={t === 'pays' ? { background: 'rgb(var(--brand-rgb) / 0.14)', color: 'var(--accent-text, var(--accent))' } : { background: 'rgba(14,116,144,0.13)', color: 'var(--text)' }}>{BET_TAG_WORDS[t]}</span>
                ))}
              </div>
              {onPass && (
                <button type="button" disabled={!!busy} onClick={() => void run(`pass:${b.brand_id}`, () => onPass(b.brand_id))} className="shrink-0 inline-flex items-center gap-1 rounded-lg px-2 min-h-[32px] text-[12.5px] font-semibold disabled:opacity-50" style={ui.mid} title="Hide it from your best bets and Find brands (you can undo it in Find brands)">
                  {busy === `pass:${b.brand_id}` ? <Loader2 size={12} className="animate-spin" /> : <Ban size={12} />} Not for me
                </button>
              )}
            </div>
            <div className="flex items-center gap-3 min-w-0">
              <BrandMark name={b.name} website={b.website} size={42} />
              <div className="min-w-0">
                <BrandName id={b.brand_id} name={b.name} className="text-[15.5px] font-bold block truncate" style={ui.text} />
                <span className="text-[12.5px] block truncate" style={ui.soft}>{b.categories.slice(0, 2).join(', ') || 'No category'}</span>
              </div>
            </div>
            {b.pay && <span className="text-[18px] font-bold leading-tight" style={{ ...ui.num, color: 'var(--accent-text, var(--accent))' }}>{b.pay}</span>}
            <p className="text-[13.5px] leading-relaxed" style={ui.mid}>{b.line || b.fallback || 'MVP picked it for your channel. Open it to see why.'}</p>
            <div className="mt-auto flex flex-wrap gap-2">
              {onAsk && (
                <button type="button" disabled={!!busy} onClick={() => void run(`ask:${b.brand_id}`, () => onAsk(b.brand_id))} className="inline-flex items-center gap-1.5 rounded-xl px-4 min-h-[44px] text-[13.5px] font-bold disabled:opacity-60" style={{ background: 'var(--accent)', color: '#fff' }}>
                  {busy === `ask:${b.brand_id}` ? <Loader2 size={14} className="animate-spin" /> : <PenLine size={14} />} Write my request
                </button>
              )}
              <OpenBrand id={b.brand_id} name={b.name} />
            </div>
          </BrandOpen>
        ))}
      </div>
      <button type="button" onClick={onSeeAll} className="self-start text-[13px] font-semibold hover:underline" style={{ color: ui.accentText }}>See all of them in Find brands</button>
    </section>
  )
}
