'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ATTRIBUTION CHECK, in TRYBE's Track (lib/attribution-check; Seb,
// 2026-12-15). For every brand the member works with: how it counts their
// sales (Trybe attribution or platform attribution, which window, which
// stores), what to ask when that is not known, the follow-ups when nobody
// answers, what is wrong, and what it means for their videos.
//
// MVP drafts; the member sends. Nothing on this page sends a message: "I sent
// it" only records that they did, so MVP can follow up.
//
// Beside it (lib/brand-deals; Seb, 2026-12-17): asking a brand for your own
// ad set (ABO or CBO), and whether it offers a monthly retainer for a set
// number of videos a month, never naming an amount.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, MessageSquareText, Copy, ExternalLink, AlertTriangle, Info, Check, ClipboardPaste, ChevronDown, ChevronUp, Handshake } from 'lucide-react'
import { toast } from 'sonner'
import { requestTrybeApi } from '@/lib/extension-frame'
import { readBrandStats } from '@/lib/trybe-mybrands'
import { trybeFactFor, trybeReadOf, type TrybeRead } from '@/lib/ad-gap'
import { readAds } from './useTrybeAds'
import { TRYBE_PAY_RULE, TRYBE_PAY_RULE_FROM } from '@/lib/paid-link'
import {
  BASIS_WORDS, MODEL_WORDS, adviceFor, basisOf, dayWords, draftFactsOf, draftText, factLine, flagsOf, followUpText, isDealKind, latestAnswer,
  parseListing, planAsk, waitingOf, windowWords,
  type AdFacts, type Answer, type Ask, type DealKind, type Model, type PayBasis, type Pooled, type ProgramIn, type ReplyRead, type ReqKind, type Request, type Store,
} from '@/lib/attribution-check'
import {
  AD_SET_FROM, CAMPAIGN_WORDS, OWN_WORDS, RETAINER_SENDABLE, RETAINER_WORDS, barWords, dealDraft, dealFollowUp, dealLines, latestDeal, planDeal, readDealReply, retainerList, stageOf,
  type Campaign, type RetainerRow, type DealAnswer, type DealAsk, type DealFacts, type DealStage, type OwnAdSet, type PooledAdSet, type RetainerSaid,
} from '@/lib/brand-deals'
import { RETAINER_COMMIT_MAX, retainerCommit } from '@/lib/retainer-ask'

const PURPLE = 'var(--accent)'
const AMBER = '#B45309'
const RED = '#DC2626'
const GREEN = '#16A34A'
const soft = { color: 'var(--text-2)' }
const box = { borderColor: 'var(--border-2)' }
const input = { borderColor: 'var(--border-2)', background: 'var(--surface)' }
const n = (x: number) => x.toLocaleString('en-US')

type SentRequest = Request & { id: string; programId: string; text: string; channel: string | null; trigger: string | null }
type ProgramView = {
  programId: string; brandKey: string; brandId: string | null; brandName: string; programKey: string; programName: string | null
  listingText: string | null; joinedAt: string | null; submitted: number | null; approved: number | null; words: string
  ads: AdFacts | null; mine: Answer[]; requests: SentRequest[]; pooled: Pooled | null
  deals: { mine: DealAnswer[]; pooled: PooledAdSet | null }
}
type ViewData = { share: boolean; dealsReady: boolean; programs: ProgramView[] }

const CHANNEL_WORDS: Record<string, string> = { trybe: 'Trybe messages', email: 'Email', group: 'Group chat', other: 'Somewhere else' }
const STAGE_RANK: Record<DealStage, number> = { 'ad-set-reached': 0, 'ad-set-near': 1, retainer: 2, 'ad-set-asked': 3 }
const DEAL_TITLE: Record<DealStage, (b: string) => string> = {
  'ad-set-reached': (b) => `Ask ${b} to set up your own ad set`,
  'ad-set-near': (b) => `Ask ${b} for your own ad set`,
  'ad-set-asked': (b) => `Ask ${b} for your own ad set`,
  retainer: (b) => `Ask ${b} about a monthly retainer`,
}
const TRIGGER_RANK: Record<Ask['trigger'], number> = { gap: 0, store: 1, window: 2, 'ad-spend': 3, 'ads-running': 4, pooled: 5, hint: 6, 'before-first-video': 7, joined: 8, reconfirm: 9 }

async function api<T>(body: Record<string, unknown>, ms = 60_000): Promise<{ ok: boolean; data: T | null; error: string | null }> {
  try {
    const r = await fetch('/api/attribution', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) })
    const d = await r.json().catch(() => ({})) as T & { error?: string }
    return { ok: r.ok, data: r.ok ? d : null, error: r.ok ? null : (d?.error || `MVP answered ${r.status}`) }
  } catch (e) {
    return { ok: false, data: null, error: e instanceof Error && e.name === 'TimeoutError' ? 'MVP did not answer in time' : 'MVP could not be reached' }
  }
}

/** One program, with TRYBE's own count of the live ads it tracks at the brand
 *  beside Ad Watch's (lib/ad-gap), when TRYBE was read. */
const programIn = (v: ProgramView, trybe: TrybeRead | null = null): ProgramIn => ({
  brandKey: v.brandKey, brandName: v.brandName, programKey: v.programKey, programName: v.programName, listing: parseListing(v.listingText),
  joinedAt: v.joinedAt, submitted: v.submitted, words: v.words, price: null,
  ads: v.ads && trybe ? { ...v.ads, trybe: trybeFactFor(trybe, { brandId: v.brandId, name: v.brandName }) } : v.ads,
  // The attribution question's lane only: an ad set or retainer ask is apart.
  mine: v.mine, requests: v.requests.filter((r) => !isDealKind(r.kind)), pooled: v.pooled,
})
const dealIn = (v: ProgramView) => ({ brandName: v.brandName, approved: v.approved, mine: v.deals.mine, pooled: v.deals.pooled, requests: v.requests.filter((r) => isDealKind(r.kind)) })
const dealFactsOf = (v: ProgramView, extra: Partial<DealFacts> = {}): DealFacts => {
  const ad = latestDeal(v.deals.mine, 'ad_set')
  return { brand: v.brandName, approved: v.approved, videosMin: ad?.videosMin ?? null, videosMax: ad?.videosMax ?? null, ...extra }
}
const trybeBrandUrl = (id: string | null) => (id ? `https://jointrybe.com/creator/brands/${encodeURIComponent(id)}` : 'https://jointrybe.com/creator')
const copyText = async (t: string) => { try { await navigator.clipboard.writeText(t); toast.success('Copied. Paste it to the brand and send it yourself.') } catch { toast.error('Could not copy: select the text and copy it.') } }

export default function TrybeAttribution() {
  const [data, setData] = useState<ViewData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [showAll, setShowAll] = useState(false)
  const [showAllDeals, setShowAllDeals] = useState(false)
  const [focus, setFocus] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  // TRYBE's live ads per brand (its Analytics, through SCOUT), for the gap question.
  const [trybe, setTrybe] = useState<TrybeRead | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    // The brands the member works with, from Trybe through SCOUT; else the ones MVP already knows.
    let brands: unknown = null
    const [stats, live] = await Promise.all([
      requestTrybeApi('GET', '/backend/api/creator/v2/brands/stats?period=all').catch(() => null),
      readAds('30d').catch(() => ({ read: null, problem: null })),
    ])
    setTrybe(trybeReadOf(live.read, live.problem?.text ?? null).read)
    if (stats?.ok) brands = readBrandStats(stats.json).map((b) => ({ id: b.id, name: b.name, programs: b.programs, enrolledAt: b.enrolledAt, submitted: b.submitted, approved: b.approved }))
    setNote(stats?.ok ? null : `SCOUT could not read your brands from Trybe (${stats?.error || 'no answer'}), so only the brands Ad Watch and your questions know are shown. Open Trybe in this browser and reload to see them all.`)
    const r = await api<ViewData>({ action: 'view', brands }, 90_000)
    setLoading(false)
    setNow(Date.now())
    if (!r.ok) { setError(r.error); return }
    setError(null)
    setData(r.data)
  }, [])
  useEffect(() => {
    try { const q = new URLSearchParams(window.location.search); setFocus(q.get('brand')) } catch { /* none */ }
    void load()
  }, [load])

  const rows = useMemo(() => {
    if (!data) return []
    const isOpen = (r: SentRequest) => r.status === 'drafted' || r.status === 'sent'
    const open = new Set(data.programs.flatMap((p) => p.requests.filter((r) => !isDealKind(r.kind) && isOpen(r)).map((r) => r.brandKey)))
    const dealOpen = new Set(data.programs.flatMap((p) => p.requests.filter((r) => isDealKind(r.kind) && isOpen(r)).map((r) => r.brandKey)))
    const asked = new Set<string>()
    const dealt = new Set<string>()
    const newest = (xs: SentRequest[]) => [...xs].sort((x, y) => y.createdAt.localeCompare(x.createdAt))[0] ?? null
    return data.programs.map((v) => {
      const p = programIn(v, trybe)
      const last = newest(v.requests.filter((r) => !isDealKind(r.kind)))
      const waiting = last ? waitingOf(last, now) : null
      // One message per brand at a time: only the first program at a brand gets its question.
      const ask = planAsk(p, now, open.has(v.brandKey) || asked.has(v.brandKey))
      if (ask) asked.add(v.brandKey)
      // The ad set or retainer ask: its own lane, one at a brand at a time.
      const dealLast = newest(v.requests.filter((r) => isDealKind(r.kind) && r.status !== 'dismissed'))
      const dealWaiting = dealLast ? waitingOf(dealLast, now) : null
      const deal = planDeal(dealIn(v), now, dealOpen.has(v.brandKey) || dealt.has(v.brandKey))
      dealt.add(v.brandKey)
      return { v, p, last, waiting, ask, flags: flagsOf(p, now), answer: latestAnswer(v.mine), dealLast, dealWaiting, deal }
    }).sort((a, b) => (b.flags.some((f) => f.red) ? 1 : 0) - (a.flags.some((f) => f.red) ? 1 : 0) || (b.v.ads?.active ?? 0) - (a.v.ads?.active ?? 0) || a.v.brandName.localeCompare(b.v.brandName))
  }, [data, now, focus, trybe])

  const followUps = rows.filter((r) => r.waiting?.state === 'follow_up_due')
  const asks = rows.filter((r) => r.ask).sort((a, b) => TRIGGER_RANK[a.ask!.trigger] - TRIGGER_RANK[b.ask!.trigger] || (b.v.ads?.active ?? 0) - (a.v.ads?.active ?? 0) || a.v.brandName.localeCompare(b.v.brandName))
  const focused = focus ? asks.filter((r) => r.v.brandKey === focus) : []
  const taskAsks = [...focused, ...asks.filter((r) => !focused.includes(r))]
  const shownAsks = showAll ? taskAsks : taskAsks.slice(0, 6)
  const dealFollowUps = rows.filter((r) => r.dealWaiting?.state === 'follow_up_due')
  const dealAsks = rows.filter((r) => r.deal).sort((a, b) => STAGE_RANK[a.deal!.stage] - STAGE_RANK[b.deal!.stage] || (b.v.approved ?? 0) - (a.v.approved ?? 0) || a.v.brandName.localeCompare(b.v.brandName))
  const shownDeals = showAllDeals ? dealAsks : dealAsks.slice(0, 6)

  const setShare = async (share: boolean) => {
    const r = await api<{ share: boolean }>({ action: 'settings', share })
    if (!r.ok) { toast.error(r.error || 'Not saved.'); return }
    toast.success(share ? 'Your answers are shared with other MVP members, as facts about each brand only.' : 'Your answers are kept to you.')
    setData((d) => (d ? { ...d, share } : d))
  }

  return (
    <section className="rounded-xl border p-3.5 mb-4" style={{ ...box, background: 'var(--surface)' }} aria-label="How brands count your sales">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <span className="w-8 h-8 shrink-0 rounded-lg inline-flex items-center justify-center" style={{ background: 'rgb(var(--brand-rgb) / 0.12)', color: PURPLE }}><MessageSquareText size={16} /></span>
        <p className="min-w-[12rem] flex-1 text-[12px]" style={soft}>
          Each brand chooses how Trybe credits your sales, and Trybe no longer shows which: every program reads &ldquo;% of GMV&rdquo;. MVP drafts a short question for each brand. You send it; MVP never sends anything for you.
        </p>
        {data && (
          <label className="text-[12px] inline-flex items-center gap-1.5 cursor-pointer" title="Only the facts about the brand are shared: how it counts sales, the window, its stores and the date. Never who asked, what you earn, your ads or the brand contact's name.">
            <input type="checkbox" checked={data.share} onChange={(e) => void setShare(e.target.checked)} /> Share my answers with other members (facts about the brand only)
          </label>
        )}
      </div>

      {/* WHAT TRYBE SUPPORT SAYS PAYS (2026-12-15): kept beside the questions, so a brand's "your ad made sales" is read against it. */}
      <p className="text-[12.5px] mb-3 rounded-lg px-3 py-2 inline-flex items-start gap-1.5" style={{ background: 'rgb(var(--brand-rgb) / 0.08)', color: 'var(--text)' }}>
        <Info size={14} className="mt-0.5 shrink-0" style={{ color: PURPLE }} /><span>{TRYBE_PAY_RULE} <span style={soft}>{TRYBE_PAY_RULE_FROM} When a brand mentions sales you do not see in your earnings, ask it whether its ads send people through your Trybe link.</span></span>
      </p>
      {error && <p className="text-[12.5px] mb-3 rounded-lg px-3 py-2" style={{ background: 'rgb(220 38 38 / 0.08)', color: RED }}>{error}</p>}
      {note && <p className="text-[12px] mb-3 rounded-lg px-3 py-2" style={{ background: 'rgb(180 83 9 / 0.08)', color: AMBER }}>{note}</p>}
      {loading && !data && <p className="text-[12.5px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={12} className="animate-spin" /> Reading your brands…</p>}

      {data && (
        <>
          <h3 className="text-[13px] font-semibold mb-1.5">To do</h3>
          {followUps.length === 0 && asks.length === 0 && <p className="text-[12.5px] mb-3" style={soft}>Nothing to ask right now. Every brand you work with has answered, or has a question waiting for a reply.</p>}
          <ul className="space-y-2 mb-4">
            {followUps.map((r) => <li key={`f-${r.v.programId}`}><FollowUpTask row={r.v} req={r.last!} p={r.p} which={r.waiting?.state === 'follow_up_due' ? r.waiting.which : 1} days={r.waiting && 'days' in r.waiting ? r.waiting.days : 0} onDone={load} /></li>)}
            {shownAsks.map((r) => <li key={`a-${r.v.programId}`}><AskTask row={r.v} p={r.p} ask={r.ask!} onDone={load} open={focus === r.v.brandKey} /></li>)}
          </ul>
          {taskAsks.length > 6 && <button onClick={() => setShowAll((x) => !x)} className="text-[12px] font-semibold mb-4 underline" style={{ color: PURPLE }}>{showAll ? 'Show fewer' : `Show all ${n(taskAsks.length)} brands to ask`}</button>}

          <h3 className="text-[13px] font-semibold mb-1">Your own ad set, and retainers</h3>
          <p className="text-[12px] mb-1.5" style={soft}>Brands run creator ads in ABO (a budget for each ad set, so your own ad set keeps its own spend) or CBO (one budget for the campaign, which Meta moves to the ad sets doing best). MVP offers the ask once a brand has approved {AD_SET_FROM} of your videos, or when you near a number the brand gave you or other members, and asks about monthly retainers without ever naming an amount.</p>
          {!data.dealsReady && <p className="text-[12px] mb-2 rounded-lg px-3 py-2" style={{ background: 'rgb(180 83 9 / 0.08)', color: AMBER }}>Saving a brand&rsquo;s answer about ad sets and retainers needs a database update first (migration 496). The messages still work.</p>}
          {dealFollowUps.length === 0 && dealAsks.length === 0 && <p className="text-[12.5px] mb-3" style={soft}>{rows.some((r) => r.v.approved != null) ? 'Nothing to ask right now. MVP offers these once a brand has approved a few of your videos.' : 'MVP offers these from how many of your videos each brand approved, which it reads from Trybe through SCOUT. Open Trybe in this browser and reload.'}</p>}
          <ul className="space-y-2 mb-4">
            {dealFollowUps.map((r) => <li key={`df-${r.v.programId}`}><DealFollowUpTask row={r.v} req={r.dealLast!} which={r.dealWaiting?.state === 'follow_up_due' ? r.dealWaiting.which : 1} days={r.dealWaiting && 'days' in r.dealWaiting ? r.dealWaiting.days : 0} onDone={load} /></li>)}
            {shownDeals.map((r) => <li key={`d-${r.v.programId}`}><DealTask row={r.v} ask={r.deal!} onDone={load} offered /></li>)}
          </ul>
          {dealAsks.length > 6 && <button onClick={() => setShowAllDeals((x) => !x)} className="text-[12px] font-semibold mb-4 underline" style={{ color: PURPLE }}>{showAllDeals ? 'Show fewer' : `Show all ${n(dealAsks.length)} brands`}</button>}

          <RetainerList programs={data.programs} now={now} onChanged={load} />

          <h3 className="text-[13px] font-semibold mb-1.5">Your brands</h3>
          {rows.length === 0 && <p className="text-[12.5px]" style={soft}>No brands yet. Join a brand on Trybe, or scan your ads in Ad Watch.</p>}
          <ul className="space-y-2">
            {rows.map((r) => <li key={r.v.programId} id={`attr-${r.v.brandKey}`}><ProgramCard r={r as Row} now={now} onDone={load} open={focus === r.v.brandKey} /></li>)}
          </ul>
        </>
      )}
    </section>
  )
}

function Chip({ text, tone }: { text: string; tone: 'ok' | 'warn' | 'bad' | 'info' }) {
  const c = tone === 'ok' ? GREEN : tone === 'warn' ? AMBER : tone === 'bad' ? RED : 'var(--text-2)'
  return <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded" style={{ color: c, background: 'var(--surface-2)' }}>{text}</span>
}

function statusChip(r: { waiting: ReturnType<typeof waitingOf> | null; answer: Answer | null; ask: Ask | null }): { text: string; tone: 'ok' | 'warn' | 'bad' | 'info' } {
  const w = r.waiting
  if (w?.state === 'follow_up_due') return { text: `Follow-up ${w.which} due (asked ${w.days} days ago)`, tone: 'warn' }
  if (w?.state === 'waiting') return { text: `Waiting for a reply (asked ${w.days === 0 ? 'today' : `${w.days} ${w.days === 1 ? 'day' : 'days'} ago`})`, tone: 'info' }
  if (w?.state === 'no_answer' && !r.answer) return { text: 'No answer after two follow-ups', tone: 'bad' }
  if (r.answer) return { text: `Answered ${dayWords(r.answer.answeredAt) ?? ''}`, tone: 'ok' }
  return { text: 'Not asked yet', tone: r.ask ? 'warn' : 'info' }
}

type Row = { v: ProgramView; p: ProgramIn; last: SentRequest | null; waiting: ReturnType<typeof waitingOf> | null; ask: Ask | null; flags: ReturnType<typeof flagsOf>; answer: Answer | null; dealLast: SentRequest | null; dealWaiting: ReturnType<typeof waitingOf> | null; deal: DealAsk | null }

/** Where the ad set or retainer ask stands, when one was sent. */
function dealChip(r: Row): { text: string; tone: 'ok' | 'warn' | 'bad' | 'info' } | null {
  const w = r.dealWaiting
  if (!r.dealLast || !w) return null
  const what = r.dealLast.kind === 'retainer' ? 'Retainer ask' : 'Ad set ask'
  if (w.state === 'follow_up_due') return { text: `${what}: follow-up ${w.which} due`, tone: 'warn' }
  if (w.state === 'waiting') return { text: `${what}: waiting (asked ${w.days === 0 ? 'today' : `${w.days} ${w.days === 1 ? 'day' : 'days'} ago`})`, tone: 'info' }
  if (w.state === 'no_answer') return { text: `${what}: no answer after two follow-ups`, tone: 'info' }
  return null
}

function ProgramCard({ r, now, onDone, open }: { r: Row; now: number; onDone: () => void; open: boolean }) {
  const { v, p, answer, flags } = r
  const [more, setMore] = useState(open)
  const [pasting, setPasting] = useState(false)
  const [dealPasting, setDealPasting] = useState(false)
  const [dealAsk, setDealAsk] = useState<DealStage | null>(null)
  const deals = dealLines({ brandName: v.brandName, approved: v.approved, mine: v.deals.mine, pooled: v.deals.pooled, now })
  const dealC = dealChip(r)
  const dealWaitingNow = r.dealWaiting?.state === 'waiting' || r.dealWaiting?.state === 'follow_up_due'
  useEffect(() => { if (open) { try { document.getElementById(`attr-${v.brandKey}`)?.scrollIntoView({ block: 'center' }) } catch { /* fine */ } } }, [open, v.brandKey])
  const basis = basisOf(p)
  const model: Model = answer && answer.model !== 'unknown' ? answer.model : v.pooled?.model ?? 'unknown'
  const advice = adviceFor(model, basis, v.ads ? { active: v.ads.active, brand: v.brandName } : null)
  const pooled = v.pooled ? factLine(v.pooled) : null
  const chip = statusChip(r)
  const program = v.programName && v.programName.toLowerCase() !== v.brandName.toLowerCase() ? v.programName : null
  return (
    <div className="rounded-lg border p-2.5 text-[12.5px]" style={{ ...box, outline: open ? `2px solid ${PURPLE}` : undefined }}>
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold text-[13px] flex-1 min-w-[10rem]">{v.brandName}{program ? <span className="font-normal" style={soft}> · {program}</span> : null}</p>
        <Chip {...chip} />
        {dealC && <Chip {...dealC} />}
        <button onClick={() => setMore((x) => !x)} className="inline-flex items-center gap-1 text-[12px]" style={soft} aria-expanded={more}>{more ? <ChevronUp size={13} /> : <ChevronDown size={13} />} {more ? 'Less' : 'More'}</button>
      </div>
      <p className="mt-1"><span className="font-semibold">Attribution:</span>{' '}
        {answer && answer.model !== 'unknown'
          ? <>{MODEL_WORDS[answer.model]}{answer.model === 'platform' && windowWords(answer.window) ? `, ${windowWords(answer.window)}` : ''}. <span style={soft}>{v.brandName} told you on {dayWords(answer.answeredAt)}{now - Date.parse(answer.answeredAt) > 90 * 86_400_000 ? ' (may be out of date)' : ''}.</span></>
          : pooled ? <>{pooled.model}. <span style={soft}>{pooled.reported}</span></>
            : <span style={soft}>Not known yet.</span>}
      </p>
      {pooled?.conflict && <p className="mt-0.5" style={{ color: AMBER }}>Members&rsquo; answers differ: {pooled.conflict}. Ask {v.brandName} again.</p>}
      {(answer?.stores.length || pooled?.stores) ? <p className="mt-0.5"><span className="font-semibold">Stores:</span> {answer?.stores.length ? answer.stores.map((s) => `${s.domain} ${s.connected === 'yes' ? '✓' : s.connected === 'no' ? '✗ not tracked' : '?'}`).join(', ') : pooled?.stores}</p> : null}
      {deals.adSet && <p className="mt-0.5"><span className="font-semibold">Ad set:</span> {deals.adSet}</p>}
      {deals.retainer && <p className="mt-0.5"><span className="font-semibold">Retainer:</span> {deals.retainer}</p>}
      {v.approved != null && <p className="mt-0.5" style={soft}>Trybe: {n(v.approved)} of your videos approved at {v.brandName}.</p>}
      <p className="mt-0.5" style={soft}>Pays: {BASIS_WORDS[basis]}{v.listingText ? ` (${v.listingText.slice(0, 140)})` : ''}.{p.listing.hint && !answer ? ` ${p.listing.hintWhy}: a hint, not an answer.` : ''}{v.ads?.active ? ` Ad Watch: ${n(v.ads.active)} of your ads running${v.ads.firstStart ? ` since ${dayWords(v.ads.firstStart)}` : ''}.` : ''}</p>
      {flags.length > 0 && (
        <ul className="mt-1.5 space-y-1">{flags.map((f) => (
          <li key={f.kind} className="rounded px-2 py-1" style={{ background: f.red ? 'rgb(220 38 38 / 0.07)' : 'rgb(180 83 9 / 0.07)' }}>
            <p className="inline-flex items-start gap-1.5" style={{ color: f.red ? RED : AMBER }}>{f.red ? <AlertTriangle size={13} className="mt-0.5 shrink-0" /> : <Info size={13} className="mt-0.5 shrink-0" />}<span>{f.text}</span></p>
            <p className="ml-5" style={soft}>{f.next}</p>
          </li>
        ))}</ul>
      )}
      {more && (
        <div className="mt-2 space-y-2">
          {advice && (
            <div className="rounded px-2 py-1.5" style={{ background: 'var(--surface-2)' }}>
              <p className="font-semibold">For your videos: {advice.title}</p>
              <ul className="list-disc ml-5">{advice.points.map((t, i) => <li key={i}>{t}</li>)}</ul>
              <p className="text-[11.5px] mt-0.5" style={soft}>Guidance, not a promise of earnings.</p>
            </div>
          )}
          {answer?.quote && <p style={soft}>{v.brandName} said: &ldquo;{answer.quote}&rdquo;</p>}
          {v.mine.length > 1 && <p style={soft}>Earlier answers: {v.mine.filter((a) => a.supersededBy).map((a) => `${dayWords(a.answeredAt)}: ${MODEL_WORDS[a.model]}`).join('; ')}</p>}
          {r.last && <p style={soft}>Last question: {dayWords(r.last.sentAt || r.last.createdAt)}{r.last.channel ? ` by ${CHANNEL_WORDS[r.last.channel] || r.last.channel}` : ''}{r.last.followUps ? `, ${r.last.followUps} follow-up${r.last.followUps === 1 ? '' : 's'}` : ''}.</p>}
          {!r.ask && !(r.waiting?.state === 'waiting' || r.waiting?.state === 'follow_up_due') && <AskTask row={v} p={p} ask={{ kind: answer ? 'reconfirm' : 'first', trigger: answer ? 'reconfirm' : 'joined', why: answer ? `Ask ${v.brandName} again whenever you want to be sure.` : `Ask ${v.brandName} how it counts sales.` }} onDone={onDone} open={false} />}
          {v.deals.mine.filter((d) => !d.supersededBy && d.quote).map((d) => <p key={d.id ?? d.kind} style={soft}>{v.brandName} said about {d.kind === 'retainer' ? 'a retainer' : 'ad sets'}: &ldquo;{d.quote}&rdquo;</p>)}
          {!dealWaitingNow && (
            <div className="flex flex-wrap gap-2">
              <button onClick={() => setDealAsk((x) => (x === 'ad-set-asked' ? null : 'ad-set-asked'))} className="text-[12px] px-2.5 py-1 rounded-lg border inline-flex items-center gap-1.5" style={box}><Handshake size={12} /> Ask for your own ad set</button>
              <button onClick={() => setDealAsk((x) => (x === 'retainer' ? null : 'retainer'))} className="text-[12px] px-2.5 py-1 rounded-lg border inline-flex items-center gap-1.5" style={box}><Handshake size={12} /> Ask about a monthly retainer</button>
            </div>
          )}
          {dealAsk && !dealWaitingNow && <DealTask row={v} ask={{ kind: dealAsk === 'retainer' ? 'retainer' : 'ad_set', stage: dealAsk, why: dealAsk === 'retainer' ? `Ask ${v.brandName} whether it offers a monthly retainer for a set number of videos a month.` : `Ask ${v.brandName} whether it runs ABO or CBO, and whether you could have your own ad set.` }} onDone={() => { setDealAsk(null); onDone() }} offered={false} />}
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        <button onClick={() => setPasting((x) => !x)} className="text-[12px] font-semibold px-2.5 py-1 rounded-lg border inline-flex items-center gap-1.5" style={box}><ClipboardPaste size={12} /> {pasting ? 'Close' : `Paste ${v.brandName}’s reply`}</button>
        {r.last && r.last.status === 'sent' && <button onClick={async () => { const x = await api({ action: 'dismiss', requestId: r.last!.id }); if (x.ok) { toast.success('Closed. MVP will not follow up on it.'); onDone() } else toast.error(x.error || 'Not closed.') }} className="text-[12px] px-2.5 py-1 rounded-lg border" style={box}>Stop waiting for this reply</button>}
        <button onClick={() => setDealPasting((x) => !x)} className="text-[12px] font-semibold px-2.5 py-1 rounded-lg border inline-flex items-center gap-1.5" style={box}><Handshake size={12} /> {dealPasting ? 'Close' : `Record ${v.brandName}’s answer on ad sets or retainers`}</button>
        {r.dealLast && r.dealLast.status === 'sent' && <button onClick={async () => { const x = await api({ action: 'dismiss', requestId: r.dealLast!.id }); if (x.ok) { toast.success('Closed. MVP will not follow up on it.'); onDone() } else toast.error(x.error || 'Not closed.') }} className="text-[12px] px-2.5 py-1 rounded-lg border" style={box}>Stop waiting about {r.dealLast.kind === 'retainer' ? 'the retainer' : 'the ad set'}</button>}
      </div>
      {pasting && <ReplyBox v={v} onDone={() => { setPasting(false); onDone() }} />}
      {dealPasting && <DealReplyBox v={v} kind={r.dealLast && r.dealLast.status === 'sent' && isDealKind(r.dealLast.kind) ? r.dealLast.kind : 'ad_set'} onDone={() => { setDealPasting(false); onDone() }} />}
    </div>
  )
}

function AskTask({ row, p, ask, onDone, open }: { row: ProgramView; p: ProgramIn; ask: Ask; onDone: () => void; open: boolean }) {
  const [expanded, setExpanded] = useState(open)
  const [contact, setContact] = useState('')
  const [sales, setSales] = useState('')
  const [weeks, setWeeks] = useState('')
  const [channel, setChannel] = useState('trybe')
  const [edited, setEdited] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const facts = draftFactsOf(p, { contact, creditedSales: sales && Number(sales.replace(/[$,]/g, '')) >= 0 ? Number(sales.replace(/[$,]/g, '')) : null, weeks: weeks && Number(weeks) > 0 ? Number(weeks) : null })
  const text = edited ?? draftText(ask.kind, facts)
  const title = ask.kind === 'gap' ? `Ask ${row.brandName} about the gap between your ads and your credited sales`
    : ask.kind === 'store' ? `Ask ${row.brandName} whether ${facts.domain || 'its other store'} is connected to Trybe`
      : ask.kind === 'window' ? `Ask ${row.brandName} which attribution window it uses`
        : ask.kind === 'ad_spend' ? `Ask ${row.brandName} how you will see its ad spend on your videos`
          : `Ask ${row.brandName} how it counts sales`
  const sent = async () => {
    setBusy(true)
    const r = await api({ action: 'sent', programId: row.programId, kind: ask.kind, trigger: ask.trigger, text, channel })
    setBusy(false)
    if (!r.ok) { toast.error(r.error || 'Not recorded.'); return }
    toast.success(`Recorded. MVP will remind you to follow up if ${row.brandName} has not answered in 5 days.`)
    onDone()
  }
  return (
    <div className="rounded-lg border p-2.5 text-[12.5px]" style={box}>
      <button onClick={() => setExpanded((x) => !x)} className="w-full text-left" aria-expanded={expanded}>
        <p className="font-semibold text-[13px] inline-flex items-center gap-1.5"><MessageSquareText size={13} style={{ color: PURPLE }} /> {title}</p>
        <p className="ml-5" style={soft}>{ask.why}</p>
      </button>
      {expanded && (
        <div className="mt-2 ml-5 space-y-2">
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex flex-col text-[11.5px]" style={soft}>Contact&rsquo;s first name (optional)
              <input value={contact} onChange={(e) => { setContact(e.target.value); setEdited(null) }} placeholder="Rachael" className="rounded border px-2 py-1 text-[12.5px]" style={input} />
            </label>
            {ask.kind === 'gap' && <>
              <label className="inline-flex flex-col text-[11.5px]" style={soft}>Sales Trybe credits you (optional, from Trybe)
                <input value={sales} onChange={(e) => { setSales(e.target.value); setEdited(null) }} placeholder="$754" className="rounded border px-2 py-1 text-[12.5px] w-32" style={input} />
              </label>
              <label className="inline-flex flex-col text-[11.5px]" style={soft}>Over how many weeks
                <input value={weeks} onChange={(e) => { setWeeks(e.target.value); setEdited(null) }} placeholder="6" className="rounded border px-2 py-1 text-[12.5px] w-20" style={input} />
              </label>
            </>}
          </div>
          {ask.kind === 'gap' && <p className="text-[11.5px]" style={soft}>The message says only what MVP knows: the ads Ad Watch counted{facts.otherPages?.length ? ', the other pages it saw' : ''}, and the sales only if you fill them in.</p>}
          <textarea value={text} onChange={(e) => setEdited(e.target.value)} rows={5} className="w-full rounded border px-2 py-1.5 text-[12.5px] leading-snug" style={input} aria-label="The message to send" />
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => void copyText(text)} className="text-[12px] font-semibold px-2.5 py-1 rounded-lg text-white inline-flex items-center gap-1.5" style={{ background: PURPLE }}><Copy size={12} /> Copy</button>
            <a href={trybeBrandUrl(row.brandId)} target="_blank" rel="noopener noreferrer" className="text-[12px] font-semibold px-2.5 py-1 rounded-lg border inline-flex items-center gap-1.5" style={{ ...box, color: 'var(--text)' }}><ExternalLink size={12} /> Open {row.brandName} on Trybe</a>
            <label className="text-[12px] inline-flex items-center gap-1" style={soft}>Sent by
              <select value={channel} onChange={(e) => setChannel(e.target.value)} className="rounded border px-1.5 py-0.5" style={input}>{Object.entries(CHANNEL_WORDS).map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select>
            </label>
            <button disabled={busy} onClick={() => void sent()} className="text-[12px] font-semibold px-2.5 py-1 rounded-lg border inline-flex items-center gap-1.5" style={box}>{busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} I sent it</button>
          </div>
          <p className="text-[11.5px]" style={soft}>MVP does not send this. Copy it, send it to {row.brandName} yourself, then press &ldquo;I sent it&rdquo; so MVP can remind you to follow up.</p>
        </div>
      )}
    </div>
  )
}

function FollowUpTask({ row, req, p, which, days, onDone }: { row: ProgramView; req: SentRequest; p: ProgramIn; which: 1 | 2; days: number; onDone: () => void }) {
  const [contact, setContact] = useState('')
  const [busy, setBusy] = useState(false)
  const text = followUpText(req.kind as ReqKind, draftFactsOf(p, { contact }))
  const sent = async () => {
    setBusy(true)
    const r = await api({ action: 'followed-up', requestId: req.id })
    setBusy(false)
    if (!r.ok) { toast.error(r.error || 'Not recorded.'); return }
    toast.success(which === 1 ? `Recorded. MVP waits 7 more days for ${row.brandName}.` : `Recorded. If ${row.brandName} has not answered in 7 days, MVP will say so on its card.`)
    onDone()
  }
  return (
    <div className="rounded-lg border p-2.5 text-[12.5px]" style={{ ...box, background: 'rgb(180 83 9 / 0.05)' }}>
      <p className="font-semibold text-[13px]">Follow up with {row.brandName} (asked {days} {days === 1 ? 'day' : 'days'} ago{which === 2 ? ', second follow-up' : ''})</p>
      <div className="mt-1.5 space-y-2">
        <input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Contact's first name (optional)" className="rounded border px-2 py-1 text-[12.5px]" style={input} />
        <p className="rounded border px-2 py-1.5" style={box}>{text}</p>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => void copyText(text)} className="text-[12px] font-semibold px-2.5 py-1 rounded-lg text-white inline-flex items-center gap-1.5" style={{ background: PURPLE }}><Copy size={12} /> Copy</button>
          <a href={trybeBrandUrl(row.brandId)} target="_blank" rel="noopener noreferrer" className="text-[12px] font-semibold px-2.5 py-1 rounded-lg border inline-flex items-center gap-1.5" style={{ ...box, color: 'var(--text)' }}><ExternalLink size={12} /> Open {row.brandName} on Trybe</a>
          <button disabled={busy} onClick={() => void sent()} className="text-[12px] font-semibold px-2.5 py-1 rounded-lg border inline-flex items-center gap-1.5" style={box}>{busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} I sent the follow-up</button>
        </div>
      </div>
    </div>
  )
}

function ReplyBox({ v, onDone }: { v: ProgramView; onDone: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [read, setRead] = useState<ReplyRead | null>(null)
  const [how, setHow] = useState<string | null>(null)
  const [model, setModel] = useState<Model>('unknown')
  const [basis, setBasis] = useState<PayBasis | ''>('')
  const [click, setClick] = useState('')
  const [view, setView] = useState('')
  const [stores, setStores] = useState<Store[]>([])
  const [channel, setChannel] = useState('trybe')
  const [addDomain, setAddDomain] = useState('')
  const doRead = async () => {
    setBusy(true)
    const r = await api<{ read: ReplyRead; how: 'ai' | 'rules'; why: string | null }>({ action: 'read-reply', programId: v.programId, text }, 60_000)
    setBusy(false)
    if (!r.ok || !r.data) { toast.error(r.error || 'Not read.'); return }
    const d = r.data.read
    setRead(d); setModel(d.model); setBasis(d.basis ?? ''); setClick(d.window?.clickDays != null ? String(d.window.clickDays) : ''); setView(d.window?.viewDays != null ? String(d.window.viewDays) : ''); setStores(d.stores)
    setHow(r.data.how === 'ai' ? 'Read by AI. Check each field before you save.' : `${r.data.why || 'The AI read did not run'}, so MVP read it by simple rules. Check each field before you save.`)
  }
  const save = async () => {
    setBusy(true)
    const r = await api<{ shared: boolean }>({
      action: 'answer', programId: v.programId, model, basis: basis || null, channel,
      clickDays: click === '' ? null : Number(click), viewDays: view === '' ? null : Number(view), engagedView: read?.window?.engagedView ?? null,
      windowRaw: read?.window?.raw ?? null, channels: read?.channels ?? [], stores, quote: read?.quote ?? text, role: read?.role ?? null,
    })
    setBusy(false)
    if (!r.ok) { toast.error(r.error || 'Not saved.'); return }
    toast.success(r.data?.shared ? 'Saved, and shared with other members as facts about the brand.' : 'Saved, kept to you.')
    onDone()
  }
  return (
    <div className="mt-2 rounded border p-2 space-y-2" style={box}>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} placeholder={`Paste what ${v.brandName} answered`} className="w-full rounded border px-2 py-1.5 text-[12.5px]" style={input} />
      <button disabled={busy || text.trim().length < 2} onClick={() => void doRead()} className="text-[12px] font-semibold px-2.5 py-1 rounded-lg text-white inline-flex items-center gap-1.5" style={{ background: PURPLE }}>{busy && !read ? <Loader2 size={12} className="animate-spin" /> : null} Read the reply</button>
      {read && (
        <div className="space-y-1.5">
          {how && <p className="text-[11.5px]" style={{ color: how.startsWith('Read by AI') ? 'var(--text-2)' : AMBER }}>{how}</p>}
          {read.unclear && <p className="text-[12px]" style={{ color: AMBER }}>{read.unclear}</p>}
          <div className="flex flex-wrap gap-2 items-end">
            <label className="inline-flex flex-col text-[11.5px]" style={soft}>How {v.brandName} counts sales
              <select value={model} onChange={(e) => setModel(e.target.value as Model)} className="rounded border px-1.5 py-1 text-[12.5px]" style={input}>
                {(['trybe', 'platform', 'not_applicable', 'unknown', 'no_clear_answer'] as Model[]).map((m) => <option key={m} value={m}>{MODEL_WORDS[m]}</option>)}
              </select>
            </label>
            {model === 'platform' && <>
              <label className="inline-flex flex-col text-[11.5px]" style={soft}>Click days<input value={click} onChange={(e) => setClick(e.target.value.replace(/\D/g, ''))} className="rounded border px-2 py-1 text-[12.5px] w-16" style={input} /></label>
              <label className="inline-flex flex-col text-[11.5px]" style={soft}>View days<input value={view} onChange={(e) => setView(e.target.value.replace(/\D/g, ''))} className="rounded border px-2 py-1 text-[12.5px] w-16" style={input} /></label>
            </>}
            <label className="inline-flex flex-col text-[11.5px]" style={soft}>Pays on
              <select value={basis} onChange={(e) => setBasis(e.target.value as PayBasis | '')} className="rounded border px-1.5 py-1 text-[12.5px]" style={input}>
                <option value="">As Trybe lists it</option>
                {(['pct_of_sales_or_gmv', 'ad_spend', 'per_submission', 'flat_fee', 'mixed'] as PayBasis[]).map((b) => <option key={b} value={b}>{BASIS_WORDS[b]}</option>)}
              </select>
            </label>
            <label className="inline-flex flex-col text-[11.5px]" style={soft}>Answered by
              <select value={channel} onChange={(e) => setChannel(e.target.value)} className="rounded border px-1.5 py-1 text-[12.5px]" style={input}>{Object.entries(CHANNEL_WORDS).map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select>
            </label>
          </div>
          {model === 'platform' && click === '' && view === '' && <p className="text-[12px]" style={{ color: AMBER }}>No window in the reply. After you save, MVP drafts the question that asks for it.</p>}
          {stores.map((st, i) => (
            <div key={st.domain} className="flex flex-wrap gap-2 items-center text-[12px]">
              <span className="font-semibold">{st.domain}</span>
              <select value={st.connected} onChange={(e) => setStores((xs) => xs.map((x, k) => (k === i ? { ...x, connected: e.target.value as Store['connected'] } : x)))} className="rounded border px-1.5 py-0.5" style={input}>
                <option value="yes">connected to Trybe</option><option value="no">not connected</option><option value="unknown">not said</option>
              </select>
              <input value={st.note ?? ''} onChange={(e) => setStores((xs) => xs.map((x, k) => (k === i ? { ...x, note: e.target.value } : x)))} placeholder="Note (for example: credits those orders by hand weekly)" className="flex-1 min-w-[12rem] rounded border px-2 py-0.5" style={input} />
            </div>
          ))}
          <div className="flex flex-wrap gap-2 items-center text-[12px]">
            <input value={addDomain} onChange={(e) => setAddDomain(e.target.value)} placeholder={v.ads?.domains[0] ? `Add a store, for example ${v.ads.domains[0]}` : 'Add a store the brand named'} className="rounded border px-2 py-0.5 min-w-[14rem]" style={input} />
            <button onClick={() => { const d = addDomain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, ''); if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d) && !stores.some((x) => x.domain === d)) { setStores((xs) => [...xs, { domain: d, connected: 'unknown', note: null }]); setAddDomain('') } }} className="px-2 py-0.5 rounded border" style={box}>Add store</button>
          </div>
          <button disabled={busy} onClick={() => void save()} className="text-[12px] font-semibold px-2.5 py-1 rounded-lg border inline-flex items-center gap-1.5" style={box}>{busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Save the answer</button>
          <p className="text-[11.5px]" style={soft}>Saved with today&rsquo;s date and {v.brandName}&rsquo;s own words. An earlier answer is kept and marked as replaced, never overwritten.</p>
        </div>
      )}
    </div>
  )
}

/** The ad set or retainer ask (lib/brand-deals). MVP drafts it from TRYBE's
 *  count of approved videos and what the member types; the member sends it. */
// ── EVERY BRAND, ONE LIST (Seb, 2026-12-17: "Yes, add the retainer tribe list") ──
// The retainer message for every Trybe brand, ready to copy, so the member can ask them all in one sitting. Sending
// stays the member's: copy, send on Trybe, press "I sent it". Marks made here show at once; the page reads Trybe
// again when the list is closed.
function RetainerList({ programs, now, onChanged }: { programs: ProgramView[]; now: number; onChanged: () => void }) {
  const [open, setOpen] = useState(false)
  const [commit, setCommit] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [marks, setMarks] = useState<Record<string, 'sent' | 'put-off' | 'closed'>>({})
  const list = useMemo(() => retainerList(programs.map((v) => ({ programId: v.programId, brandKey: v.brandKey, brandName: v.brandName, approved: v.approved, mine: v.deals.mine, requests: v.requests })), now), [programs, now])
  const byId = useMemo(() => new Map(programs.map((v) => [v.programId, v])), [programs])
  const c = retainerCommit(commit)
  const ready = list.filter((r) => RETAINER_SENDABLE.has(r.state) && marks[r.brandKey] !== 'sent' && marks[r.brandKey] !== 'put-off').length
  const shown = showAll ? list : list.slice(0, 15)
  const toggle = () => {
    if (open && Object.keys(marks).length) { setMarks({}); onChanged() }
    setOpen((x) => !x)
  }
  if (!list.length) return null
  return (
    <div className="rounded-lg border p-2.5 mb-4 text-[12.5px]" style={box}>
      <button onClick={toggle} className="w-full text-left flex flex-wrap items-center gap-2" aria-expanded={open}>
        <Handshake size={14} style={{ color: PURPLE }} />
        <span className="font-semibold text-[13px] flex-1 min-w-[12rem]">Retainer messages for all your brands</span>
        <Chip text={`${n(ready)} ready to send`} tone={ready ? 'info' : 'ok'} />
        {open ? <ChevronUp size={13} style={soft} /> : <ChevronDown size={13} style={soft} />}
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          <p style={soft}>A message for every Trybe brand you work with, so you can ask them all in one sitting. Each asks whether the brand offers monthly retainers for creators who commit to a set number of videos a month, and names no amount: the brand says its terms. It says only what Trybe shows (how many of your videos the brand approved) and the number you type here.</p>
          <label className="flex flex-wrap items-center gap-2">
            <span>Videos a month you could commit to (optional, goes in every message)</span>
            <input type="number" min={1} max={RETAINER_COMMIT_MAX} inputMode="numeric" value={commit} onChange={(e) => setCommit(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="8" aria-label="Videos a month you could commit to" className="rounded border px-2 py-1 text-[12.5px] w-20" style={input} />
          </label>
          <p style={soft}>MVP does not send these. Copy each one, send it to the brand on Trybe, then press &ldquo;I sent it&rdquo; so MVP can remind you to follow up. One ask at a brand at a time, so a brand still answering your ad set ask waits.</p>
          <ul className="space-y-1.5">
            {shown.map((r) => { const v = byId.get(r.programId); return v ? <li key={r.brandKey}><RetainerListRow r={r} v={v} commit={c} mark={marks[r.brandKey] ?? null} onMark={(m) => setMarks((x) => ({ ...x, [r.brandKey]: m }))} /></li> : null })}
          </ul>
          {list.length > 15 && <button onClick={() => setShowAll((x) => !x)} className="text-[12px] font-semibold underline" style={{ color: PURPLE }}>{showAll ? 'Show fewer' : `Show all ${n(list.length)} brands`}</button>}
        </div>
      )}
    </div>
  )
}

function RetainerListRow({ r, v, commit, mark, onMark }: { r: RetainerRow; v: ProgramView; commit: number | null; mark: 'sent' | 'put-off' | 'closed' | null; onMark: (m: 'sent' | 'put-off' | 'closed') => void }) {
  const [editing, setEditing] = useState(false)
  const [contact, setContact] = useState('')
  const [channel, setChannel] = useState('trybe')
  const [edited, setEdited] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const text = edited ?? dealDraft('retainer', dealFactsOf(v, { contact, commit }))
  const sendable = (RETAINER_SENDABLE.has(r.state) && (r.state !== 'no-answer' || !r.openId)) || mark === 'closed'
  const sent = async () => {
    setBusy(true)
    const x = await api({ action: 'sent', programId: v.programId, kind: 'retainer', trigger: 'retainer-list', text, channel })
    setBusy(false)
    if (!x.ok) { toast.error(x.error || 'Not recorded.'); return }
    toast.success(`Recorded. MVP will remind you to follow up if ${v.brandName} has not answered in 5 days.`)
    onMark('sent')
  }
  const notNow = async () => {
    setBusy(true)
    const x = await api({ action: 'not-now', programId: v.programId, kind: 'retainer', trigger: 'retainer-list' })
    setBusy(false)
    if (!x.ok) { toast.error(x.error || 'Not saved.'); return }
    toast.success(`Put off. MVP will not offer it at ${v.brandName} again for 60 days.`)
    onMark('put-off')
  }
  const stopWaiting = async () => {
    if (!r.openId) return
    setBusy(true)
    const x = await api({ action: 'dismiss', requestId: r.openId })
    setBusy(false)
    if (!x.ok) { toast.error(x.error || 'Not closed.'); return }
    toast.success('Closed. You can ask again now.')
    onMark('closed')
  }
  const said = mark === 'sent' ? 'Sent just now. MVP will remind you to follow up.' : mark === 'put-off' ? 'Put off for 60 days.' : mark === 'closed' ? 'The unanswered ask is closed. You can ask again.' : r.words
  const tone: 'ok' | 'warn' | 'info' = mark === 'sent' || r.state === 'answered' ? 'ok' : r.state === 'follow-up-due' || r.state === 'ad-set-waiting' ? 'warn' : 'info'
  return (
    <div className="rounded border px-2 py-1.5" style={box}>
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold flex-1 min-w-[9rem]">{v.brandName}</p>
        {r.state !== 'ready' || mark ? <Chip text={mark === 'sent' ? 'Sent' : mark === 'put-off' ? 'Put off' : mark === 'closed' ? 'Ready again' : RETAINER_STATE_WORDS[r.state]} tone={tone} /> : null}
      </div>
      <p style={soft}>{said}</p>
      {sendable && mark !== 'sent' && mark !== 'put-off' && (
        <>
          {!editing && <p className="mt-1 truncate" style={soft} title={text}>&ldquo;{text}&rdquo;</p>}
          {editing && (
            <div className="mt-1.5 space-y-1.5">
              <label className="inline-flex flex-col text-[11.5px]" style={soft}>Contact&rsquo;s first name (optional)
                <input value={contact} onChange={(e) => { setContact(e.target.value); setEdited(null) }} placeholder="Rachael" className="rounded border px-2 py-1 text-[12.5px]" style={input} />
              </label>
              <textarea value={text} onChange={(e) => setEdited(e.target.value)} rows={4} className="w-full rounded border px-2 py-1.5 text-[12.5px] leading-snug" style={input} aria-label={`The message to ${v.brandName}`} />
              <label className="text-[12px] inline-flex items-center gap-1" style={soft}>Sent by
                <select value={channel} onChange={(e) => setChannel(e.target.value)} className="rounded border px-1.5 py-0.5" style={input}>{Object.entries(CHANNEL_WORDS).map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select>
              </label>
            </div>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <button onClick={() => void copyText(text)} className="text-[12px] font-semibold px-2 py-0.5 rounded-lg text-white inline-flex items-center gap-1" style={{ background: PURPLE }}><Copy size={11} /> Copy</button>
            <a href={trybeBrandUrl(v.brandId)} target="_blank" rel="noopener noreferrer" className="text-[12px] px-2 py-0.5 rounded-lg border inline-flex items-center gap-1" style={{ ...box, color: 'var(--text)' }}><ExternalLink size={11} /> Open {v.brandName} on Trybe</a>
            <button disabled={busy} onClick={() => void sent()} className="text-[12px] font-semibold px-2 py-0.5 rounded-lg border inline-flex items-center gap-1" style={box}>{busy ? <Loader2 size={11} className="animate-spin" /> : <Check size={11} />} I sent it</button>
            {r.state === 'ready' && !mark && <button disabled={busy} onClick={() => void notNow()} className="text-[12px] px-2 py-0.5 rounded-lg border" style={box}>Not now</button>}
            <button onClick={() => setEditing((x) => !x)} className="text-[12px] px-2 py-0.5 underline" style={soft}>{editing ? 'Done editing' : 'See or edit the message'}</button>
          </div>
        </>
      )}
      {r.state === 'no-answer' && r.openId && !mark && <button disabled={busy} onClick={() => void stopWaiting()} className="mt-1.5 text-[12px] px-2 py-0.5 rounded-lg border" style={box}>Stop waiting, so you can ask again</button>}
      {r.state === 'ad-set-waiting' && <a href={`#attr-${r.brandKey}`} className="mt-1 inline-block text-[12px] underline" style={{ color: PURPLE }}>Go to {v.brandName} under Your brands</a>}
    </div>
  )
}

const RETAINER_STATE_WORDS: Record<RetainerRow['state'], string> = {
  ready: 'Ready', 'put-off': 'Put off', 'no-answer': 'No answer', 'follow-up-due': 'Follow-up due', waiting: 'Waiting', 'ad-set-waiting': 'Ad set ask waiting', answered: 'Answered',
}

function DealTask({ row, ask, onDone, offered }: { row: ProgramView; ask: DealAsk; onDone: () => void; offered: boolean }) {
  const [expanded, setExpanded] = useState(!offered)
  const [contact, setContact] = useState('')
  const [commit, setCommit] = useState('')
  const [channel, setChannel] = useState('trybe')
  const [edited, setEdited] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const facts = dealFactsOf(row, { contact, commit: commit && Number(commit) > 0 ? Math.round(Number(commit)) : null })
  const text = edited ?? dealDraft(ask.stage, facts)
  const sent = async () => {
    setBusy(true)
    const r = await api({ action: 'sent', programId: row.programId, kind: ask.kind, trigger: ask.stage, text, channel })
    setBusy(false)
    if (!r.ok) { toast.error(r.error || 'Not recorded.'); return }
    toast.success(`Recorded. MVP will remind you to follow up if ${row.brandName} has not answered in 5 days.`)
    onDone()
  }
  const notNow = async () => {
    setBusy(true)
    const r = await api({ action: 'not-now', programId: row.programId, kind: ask.kind, trigger: ask.stage })
    setBusy(false)
    if (!r.ok) { toast.error(r.error || 'Not saved.'); return }
    toast.success(`MVP will not offer this ask at ${row.brandName} again for 60 days. You can still send it from the brand's card.`)
    onDone()
  }
  return (
    <div className="rounded-lg border p-2.5 text-[12.5px]" style={box}>
      <button onClick={() => setExpanded((x) => !x)} className="w-full text-left" aria-expanded={expanded}>
        <p className="font-semibold text-[13px] inline-flex items-center gap-1.5"><Handshake size={13} style={{ color: PURPLE }} /> {DEAL_TITLE[ask.stage](row.brandName)}</p>
        <p className="ml-5" style={soft}>{ask.why}</p>
      </button>
      {expanded && (
        <div className="mt-2 ml-5 space-y-2">
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex flex-col text-[11.5px]" style={soft}>Contact&rsquo;s first name (optional)
              <input value={contact} onChange={(e) => { setContact(e.target.value); setEdited(null) }} placeholder="Rachael" className="rounded border px-2 py-1 text-[12.5px]" style={input} />
            </label>
            {ask.kind === 'retainer' && (
              <label className="inline-flex flex-col text-[11.5px]" style={soft}>Videos a month you could commit to (optional)
                <input value={commit} onChange={(e) => { setCommit(e.target.value.replace(/\D/g, '').slice(0, 3)); setEdited(null) }} placeholder="8" className="rounded border px-2 py-1 text-[12.5px] w-24" style={input} />
              </label>
            )}
          </div>
          <p className="text-[11.5px]" style={soft}>{ask.kind === 'retainer'
            ? 'The message names no amount: the brand says its terms. It says only what Trybe shows (how many of your videos it approved) and the number you type.'
            : `The message says only what Trybe shows: ${row.approved != null ? `${n(row.approved)} of your videos approved` : 'nothing, as Trybe was not read'}${ask.stage === 'ad-set-reached' ? ', and the number of videos the brand gave you' : ''}.`}</p>
          <textarea value={text} onChange={(e) => setEdited(e.target.value)} rows={5} className="w-full rounded border px-2 py-1.5 text-[12.5px] leading-snug" style={input} aria-label="The message to send" />
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => void copyText(text)} className="text-[12px] font-semibold px-2.5 py-1 rounded-lg text-white inline-flex items-center gap-1.5" style={{ background: PURPLE }}><Copy size={12} /> Copy</button>
            <a href={trybeBrandUrl(row.brandId)} target="_blank" rel="noopener noreferrer" className="text-[12px] font-semibold px-2.5 py-1 rounded-lg border inline-flex items-center gap-1.5" style={{ ...box, color: 'var(--text)' }}><ExternalLink size={12} /> Open {row.brandName} on Trybe</a>
            <label className="text-[12px] inline-flex items-center gap-1" style={soft}>Sent by
              <select value={channel} onChange={(e) => setChannel(e.target.value)} className="rounded border px-1.5 py-0.5" style={input}>{Object.entries(CHANNEL_WORDS).map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select>
            </label>
            <button disabled={busy} onClick={() => void sent()} className="text-[12px] font-semibold px-2.5 py-1 rounded-lg border inline-flex items-center gap-1.5" style={box}>{busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} I sent it</button>
            {offered && <button disabled={busy} onClick={() => void notNow()} className="text-[12px] px-2.5 py-1 rounded-lg border" style={box}>Not now</button>}
          </div>
          <p className="text-[11.5px]" style={soft}>MVP does not send this. Copy it, send it to {row.brandName} yourself, then press &ldquo;I sent it&rdquo; so MVP can remind you to follow up.</p>
        </div>
      )}
    </div>
  )
}

function DealFollowUpTask({ row, req, which, days, onDone }: { row: ProgramView; req: SentRequest; which: 1 | 2; days: number; onDone: () => void }) {
  const [contact, setContact] = useState('')
  const [busy, setBusy] = useState(false)
  const kind: DealKind = req.kind === 'retainer' ? 'retainer' : 'ad_set'
  const text = dealFollowUp(stageOf(kind, req.trigger), dealFactsOf(row, { contact }))
  const sent = async () => {
    setBusy(true)
    const r = await api({ action: 'followed-up', requestId: req.id })
    setBusy(false)
    if (!r.ok) { toast.error(r.error || 'Not recorded.'); return }
    toast.success(which === 1 ? `Recorded. MVP waits 7 more days for ${row.brandName}.` : `Recorded. If ${row.brandName} has not answered in 7 days, MVP will say so on its card.`)
    onDone()
  }
  return (
    <div className="rounded-lg border p-2.5 text-[12.5px]" style={{ ...box, background: 'rgb(180 83 9 / 0.05)' }}>
      <p className="font-semibold text-[13px]">Follow up with {row.brandName} about {kind === 'retainer' ? 'a monthly retainer' : 'your own ad set'} (asked {days} {days === 1 ? 'day' : 'days'} ago{which === 2 ? ', second follow-up' : ''})</p>
      <div className="mt-1.5 space-y-2">
        <input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Contact's first name (optional)" className="rounded border px-2 py-1 text-[12.5px]" style={input} />
        <p className="rounded border px-2 py-1.5" style={box}>{text}</p>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => void copyText(text)} className="text-[12px] font-semibold px-2.5 py-1 rounded-lg text-white inline-flex items-center gap-1.5" style={{ background: PURPLE }}><Copy size={12} /> Copy</button>
          <a href={trybeBrandUrl(row.brandId)} target="_blank" rel="noopener noreferrer" className="text-[12px] font-semibold px-2.5 py-1 rounded-lg border inline-flex items-center gap-1.5" style={{ ...box, color: 'var(--text)' }}><ExternalLink size={12} /> Open {row.brandName} on Trybe</a>
          <button disabled={busy} onClick={() => void sent()} className="text-[12px] font-semibold px-2.5 py-1 rounded-lg border inline-flex items-center gap-1.5" style={box}>{busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} I sent the follow-up</button>
        </div>
      </div>
    </div>
  )
}

/** The brand's answer about an own ad set or a retainer, read by MVP's rules
 *  and checked by the member field by field before it is saved. */
function DealReplyBox({ v, kind: first, onDone }: { v: ProgramView; kind: DealKind; onDone: () => void }) {
  const [kind, setKind] = useState<DealKind>(first)
  const [text, setText] = useState('')
  const [read, setRead] = useState(false)
  const [campaign, setCampaign] = useState<Campaign>('unknown')
  const [own, setOwn] = useState<OwnAdSet>('unknown')
  const [lo, setLo] = useState('')
  const [hi, setHi] = useState('')
  const [retainer, setRetainer] = useState<RetainerSaid>('unknown')
  const [perMonth, setPerMonth] = useState('')
  const [channel, setChannel] = useState('trybe')
  const [busy, setBusy] = useState(false)
  const doRead = () => {
    const d = readDealReply(kind, text)
    setCampaign(d.campaign); setOwn(d.ownAdSet); setLo(d.videosMin != null ? String(d.videosMin) : ''); setHi(d.videosMax != null ? String(d.videosMax) : '')
    setRetainer(d.retainer); setPerMonth(d.videosPerMonth != null ? String(d.videosPerMonth) : '')
    setRead(true)
  }
  const save = async () => {
    setBusy(true)
    const r = await api<{ shared: boolean }>({
      action: 'deal-answer', programId: v.programId, kind, channel, quote: text,
      campaign, ownAdSet: own, videosMin: lo === '' ? null : Number(lo), videosMax: hi === '' ? null : Number(hi),
      retainer, videosPerMonth: perMonth === '' ? null : Number(perMonth),
    })
    setBusy(false)
    if (!r.ok) { toast.error(r.error || 'Not saved.'); return }
    toast.success(r.data?.shared ? 'Saved, and shared with other members as facts about the brand.' : 'Saved, kept to you.')
    onDone()
  }
  const bar = barWords(lo === '' ? null : Number(lo), hi === '' ? null : Number(hi))
  return (
    <div className="mt-2 rounded border p-2 space-y-2" style={box}>
      <label className="text-[12px] inline-flex items-center gap-1.5" style={soft}>The answer is about
        <select value={kind} onChange={(e) => { setKind(e.target.value as DealKind); setRead(false) }} className="rounded border px-1.5 py-0.5" style={input}>
          <option value="ad_set">your own ad set (ABO or CBO)</option><option value="retainer">a monthly retainer</option>
        </select>
      </label>
      <textarea value={text} onChange={(e) => { setText(e.target.value); setRead(false) }} rows={4} placeholder={`Paste what ${v.brandName} answered`} className="w-full rounded border px-2 py-1.5 text-[12.5px]" style={input} />
      <button disabled={text.trim().length < 2} onClick={doRead} className="text-[12px] font-semibold px-2.5 py-1 rounded-lg text-white" style={{ background: PURPLE }}>Read the reply</button>
      {read && (
        <div className="space-y-1.5">
          <p className="text-[11.5px]" style={{ color: AMBER }}>Read by MVP&rsquo;s simple rules. Check each field before you save.</p>
          <div className="flex flex-wrap gap-2 items-end">
            {kind === 'ad_set' ? <>
              <label className="inline-flex flex-col text-[11.5px]" style={soft}>Campaigns
                <select value={campaign} onChange={(e) => setCampaign(e.target.value as Campaign)} className="rounded border px-1.5 py-1 text-[12.5px]" style={input}>
                  {(['abo', 'cbo', 'both', 'unknown'] as Campaign[]).map((c) => <option key={c} value={c}>{CAMPAIGN_WORDS[c]}</option>)}
                </select>
              </label>
              <label className="inline-flex flex-col text-[11.5px]" style={soft}>Your own ad set
                <select value={own} onChange={(e) => setOwn(e.target.value as OwnAdSet)} className="rounded border px-1.5 py-1 text-[12.5px]" style={input}>
                  {(['yes', 'later', 'no', 'unknown'] as OwnAdSet[]).map((o) => <option key={o} value={o}>{OWN_WORDS[o]}</option>)}
                </select>
              </label>
              <label className="inline-flex flex-col text-[11.5px]" style={soft}>Videos needed, from<input value={lo} onChange={(e) => setLo(e.target.value.replace(/\D/g, '').slice(0, 3))} className="rounded border px-2 py-1 text-[12.5px] w-16" style={input} /></label>
              <label className="inline-flex flex-col text-[11.5px]" style={soft}>to (optional)<input value={hi} onChange={(e) => setHi(e.target.value.replace(/\D/g, '').slice(0, 3))} className="rounded border px-2 py-1 text-[12.5px] w-16" style={input} /></label>
            </> : <>
              <label className="inline-flex flex-col text-[11.5px]" style={soft}>Monthly retainer
                <select value={retainer} onChange={(e) => setRetainer(e.target.value as RetainerSaid)} className="rounded border px-1.5 py-1 text-[12.5px]" style={input}>
                  {(['yes', 'maybe', 'no', 'unknown'] as RetainerSaid[]).map((x) => <option key={x} value={x}>{RETAINER_WORDS[x]}</option>)}
                </select>
              </label>
              <label className="inline-flex flex-col text-[11.5px]" style={soft}>Videos a month<input value={perMonth} onChange={(e) => setPerMonth(e.target.value.replace(/\D/g, '').slice(0, 3))} className="rounded border px-2 py-1 text-[12.5px] w-16" style={input} /></label>
            </>}
            <label className="inline-flex flex-col text-[11.5px]" style={soft}>Answered by
              <select value={channel} onChange={(e) => setChannel(e.target.value)} className="rounded border px-1.5 py-1 text-[12.5px]" style={input}>{Object.entries(CHANNEL_WORDS).map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select>
            </label>
          </div>
          {kind === 'ad_set' && own === 'later' && !bar && <p className="text-[12px]" style={{ color: AMBER }}>Add the number of videos {v.brandName} named, so MVP can tell you when you reach it.</p>}
          {kind === 'ad_set' && own === 'later' && bar && v.approved != null && <p className="text-[12px]" style={soft}>{v.approved >= Number(lo) ? `You have ${n(v.approved)} approved already: after you save, MVP drafts the message asking ${v.brandName} to set it up.` : `You have ${n(v.approved)} approved; MVP drafts the message to ${v.brandName} when you reach ${n(Number(lo))}.`}</p>}
          <button disabled={busy} onClick={() => void save()} className="text-[12px] font-semibold px-2.5 py-1 rounded-lg border inline-flex items-center gap-1.5" style={box}>{busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Save the answer</button>
          <p className="text-[11.5px]" style={soft}>Saved with today&rsquo;s date and {v.brandName}&rsquo;s own words, kept to you. {kind === 'ad_set' ? 'With sharing on, other members see only the campaign type, the own ad set and the number of videos, never your words or who asked.' : 'A retainer answer is never shared: its terms are yours.'}</p>
        </div>
      )}
    </div>
  )
}
