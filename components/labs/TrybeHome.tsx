'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TRYBE HOME (Seb, 2026-11-06: "I would like to wake up ... and see a
// different Tribe feature happening"). The first thing a creator sees: what
// needs them today, then what moved on TRYBE this week, read from MVP's own
// daily copy (lib/trybe-home): new brands, who is pouring money into Meta
// ads, who raised or cut pay, who climbed a payout tier, who entered the Top
// 100, new brands already advertising, and what TRYBE brands pay as a market.
// Every brand's name opens its page. Every figure says the window it covers.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, AlertTriangle, Inbox, Send, Package, Search, TrendingUp, TrendingDown, Sparkles, Trophy, ArrowUpRight, RefreshCw, Mail, CalendarClock, ChevronRight, CircleCheck } from 'lucide-react'
import { useTrybeSubmissions } from '@/components/labs/useTrybeSubmissions'
import { ui, Section, Tag, Spark } from '@/components/labs/trybe-ui'
import { BrandName, BrandOpen } from '@/components/labs/trybe-dossier-context'
import { BrandMark } from '@/components/labs/TrybeFinderControls'
import { useTrybeAds, readWeekPair, type WeekPair } from '@/components/labs/useTrybeAds'
import { changeLine, CHANGE_WORDS, type ChangeKind } from '@/lib/trybe-changes'
import { nextSteps, restStep, type NextStep, type NextTone } from '@/lib/trybe-next-step'
import { deadlineItems, type SavedSample } from '@/lib/trybe-deadline-board'
import { useTrybeWallet, walletWhyNot } from '@/components/labs/useTrybeWallet'
import { HomeGreeting, MoneyCards, NeedsChips, PayChanged, WhereToFocus, BetCards, type NeedChip, type PayRow, type BetCardIn } from '@/components/labs/TrybeHomeTop'
import { weekChange, paceWords, payChangePct, focusPicks, betReason, approvedCategories, type WindowBrand } from '@/lib/trybe-home-top'

interface Card { brand_id: string; name: string; website: string | null; categories: string[]; pay: string | null; metaAds: number | null; bucket: string | null; top100: number | null; rating: number | null; /** Whether the count is the brand's own (lib/trybe-pick metaTrustOf). */ metaTrust?: 'own' | 'capped' | 'mixed' | 'unchecked' }
interface HomeRead {
  at: string; listed: number | null; total: number | null; collectedAt: string | null; joinedSinceFirst: number | null; firstCountAt: string | null
  series: Record<string, number[]>; totals: Record<string, { now: number; before: number }>
  movers: Array<Card & { from: number; to: number; gain: number; at: string }>
  pays: Array<Card & { before: string; after: string; dir: 'up' | 'down' | 'changed'; delta: string | null; at: string }>
  tiers: Array<Card & { before: string | null; after: string | null; at: string }>
  tops: Array<Card & { rank: number | null; at: string }>
  fresh: Array<Card & { at: string }>
  newWeek: number
  payIndex: { brands: number; read: number; rows: Array<{ kind: string; label: string; brands: number; share: number; median: number | null; p25: number | null; p75: number | null; unit: '$' | '%' }>; flatBands: Array<{ label: string; n: number }> } | null
  kept?: boolean
  /** A read behind the home failed: said, never shown as a quiet week. */
  readError?: string | null
}

const ago = (iso: string | null) => {
  if (!iso) return 'not yet'
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000)
  if (m < 60) return `${Math.max(1, m)} minute${m === 1 ? '' : 's'} ago`
  const h = Math.round(m / 60)
  if (h < 36) return `${h} hour${h === 1 ? '' : 's'} ago`
  const d = Math.round(h / 24)
  return `${d} day${d === 1 ? '' : 's'} ago`
}
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const fmt = (n: number | null | undefined) => (n == null ? 'Not read' : n.toLocaleString())
// Cents under $10 (a fee per click is $0.10, never "$0").
const val = (n: number | null, unit: '$' | '%') => (n == null ? '' : unit === '$' ? (n < 10 && !Number.isInteger(n) ? `$${n.toFixed(2)}` : `$${Math.round(n)}`) : `${Math.round(n * 10) / 10}%`)

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ForYou = Record<string, any>

export default function TrybeHome({ go, unread, queue, repliedWeek, inboxRead, forYou = [], forYouWhy = '', canMoney = false, yours = [], yoursRead = true, yoursFailed = null, view = 'all', stage = null, hunt = null, invites = null, inviteCount = null, owedSoon = 0, myName = '', onPass, onAsk }: {
  /** The member's name on TRYBE, for the greeting (its first word). */
  myName?: string
  /** Not for me on a best bet: passed on, so it leaves the list. */
  onPass?: (brandId: string) => Promise<boolean>
  /** Write my request on a best bet: its message into Ready to send. */
  onAsk?: (brandId: string) => Promise<void>
  /** What changed this week was read (so none is not a failed read). */
  yoursRead?: boolean
  /** Why What changed could not be read, when it could not. */
  yoursFailed?: string | null
  /** YOUR STAGE (components/labs/TrybeStage): volume first, then double down
   *  on your winners, right under the week (Seb, 2026-11-20: "should not be
   *  inside of my outreach setup. It should be in the home of Tribe ... really
   *  prominent so people know what to double down on"). */
  stage?: React.ReactNode
  /** TODAY'S HUNT (Huntr's, Seb 2026-11-30): the best brands that joined TRYBE today, under your stage. */
  hunt?: React.ReactNode
  /** BRANDS THAT INVITED YOU (components/labs/TrybeInvites; Seb, 2026-11-30):
   *  the warmest leads, first on the creator's own home. */
  invites?: React.ReactNode
  /** Open a TRYBE tab. */
  go: (tab: 'find' | 'queue' | 'inbox' | 'week' | 'changes' | 'stars' | 'sent' | 'analytics' | 'submissions' | 'brands' | 'invites' | 'deadlines') => void
  /** Brands inviting you on TRYBE now (TRYBE's own inbox), null when not read. */
  inviteCount?: number | null
  /** Sample videos late or due within 3 days. */
  owedSoon?: number
  unread: number
  queue: number
  repliedWeek: number
  /** The inbox was read through SCOUT (so its counts are real). */
  inboxRead: boolean
  /** Find brands' best bets for the creator's niche, not yet on their list. */
  forYou?: ForYou[]
  /** The niche those were found for, in words. */
  forYouWhy?: string
  /** SCOUT can read the creator's own TRYBE earnings and ad results. */
  canMoney?: boolean
  /** What changed this week on brands already on the creator's list (What changed's read). */
  yours?: Array<{ brand_id: string; kind: ChangeKind; before: string | null; after: string | null; at: string; name: string | null; categories: string[] }>
  /** TODAY AND WHAT CHANGED, APART (the new TRYBE menu, labs-preview
   *  trybe_layout; Seb, 2026-11-09: "do everything that you're supposed
   *  to", after both pages were found listing the same market news). 'today'
   *  is the creator's own: what needs them, their money, best bets, their
   *  brands, and the week's numbers in one row that opens What changed.
   *  'market' is the week on TRYBE for What changed: who pours money into
   *  Meta, pay moves, tiers, the Top 100, what brands pay. 'all' is both, as
   *  the page was before the new menu. */
  view?: 'all' | 'today' | 'market'
}) {
  const mine = view !== 'market'
  const market = view !== 'today'
  // YOUR TRYBE, LAST 30 DAYS: the same read as Earnings, shared, so opening
  // Earnings after this reads nothing twice.
  const ads = useTrybeAds(canMoney, '30d')
  // The tiles' submissions: the same read as Analytics, shared and kept 5 minutes.
  const subs = useTrybeSubmissions(canMoney && view !== 'market', '30d')
  // READ AGAIN (the new top, Seb 2026-12-21: "yes build as shown"): the
  // wallet, the 7, 14 and 30 day earnings and the submissions, read afresh.
  const [again, setAgain] = useState(0)
  // COMING TO YOU (lib/trybe-wallet; Seb, 2026-12-05): TRYBE's own wallet, live.
  const wallet = useTrybeWallet(canMoney && view !== 'market', again)
  // THE 7 DAYS BEFORE: TRYBE's 14 day total less its 7, both asked at the
  // same moment (lib useTrybeAds readWeekPair; TRYBE refuses 1 day windows).
  const [pair, setPair] = useState<WeekPair | null | undefined>(undefined)
  useEffect(() => {
    if (!canMoney || !mine) return
    let gone = false
    setPair(undefined)
    readWeekPair(again > 0).then((v) => { if (!gone) setPair(v) }, () => { if (!gone) setPair(null) })
    return () => { gone = true }
  }, [canMoney, mine, again])
  const readAgain = () => { ads.reload(); subs.reload(); setAgain((n) => n + 1) }
  // Your brands over the last 30 days, from the same read as the tiles. A
  // count TRYBE did not split by status is not read (null), never 0.
  const windowBrands: WindowBrand[] = useMemo(() => (subs.read?.brands || []).map((b) => ({
    id: b.id, name: b.name, earned: b.earned ?? null,
    sent: b.read ? b.counts.total : null,
    approved: b.read && !b.partial ? b.counts.approved : null,
    pending: b.read && !b.partial ? b.counts.pending : null,
    rejected: b.read && !b.partial ? b.counts.rejected : null,
  })), [subs.read])
  // The categories of the brands that approved your videos, from MVP's copy
  // of TRYBE's list, for the best bets' reasons. Not read: no category said.
  const [catsOf, setCatsOf] = useState<Record<string, string[]>>({})
  const approvedIds = windowBrands.filter((b) => (b.approved ?? 0) > 0).map((b) => b.id).sort().join(',')
  useEffect(() => {
    if (!approvedIds) return
    let gone = false
    fetch('/api/labs/trybe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'categories_of', ids: approvedIds.split(',') }), signal: AbortSignal.timeout(20_000) })
      .then((r) => (r.ok ? r.json() : null)).then((j) => { if (!gone && j?.cats && typeof j.cats === 'object') setCatsOf(j.cats) }).catch(() => {})
    return () => { gone = true }
  }, [approvedIds])
  const [d, setD] = useState<HomeRead | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  // undefined while reading, null when the read failed (never 0).
  const [samples, setSamples] = useState<{ here: number; coming: number; late: number; soonest: { brand: string; product: string; days: number } | null; urgent: number } | null | undefined>(undefined)

  const load = useCallback(async (fresh = false) => {
    setLoading(true); setErr(null)
    try {
      const r = await fetch('/api/labs/trybe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'home', fresh }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || `The server answered ${r.status}`)
      setD(j as HomeRead)
    } catch (e) { setErr(e instanceof Error ? e.message : 'no answer') } finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    fetch('/api/labs/trybe/samples', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => {
      // A failed read is not an empty list: the card says Not read.
      if (!j || !Array.isArray(j.samples)) { setSamples(null); return }
      const list = j.samples as Array<{ received_at: string | null; received_by?: string | null; filmed_at: string | null; submitted_at: string | null; requested_at: string | null; done?: boolean | null }>
      const open = list.filter((s) => !s.submitted_at && !s.done)
      // Here only when the member said so: a tick MVP once made from TRYBE's
      // "delivered" and not yet checked is still on the way (Seb, 2026-12-27).
      const came = (s: (typeof list)[number]) => !!s.received_at && s.received_by !== 'trybe'
      // The videos owed, soonest first (TRYBE's own date once Deadlines read it).
      const owed = deadlineItems(j.samples as SavedSample[], null)
      setSamples({
        soonest: owed[0] ? { brand: owed[0].brand, product: owed[0].product, days: owed[0].days } : null,
        urgent: owed.filter((x) => x.days <= 3).length,
        here: open.filter((s) => came(s) && !s.filmed_at).length,
        coming: open.filter((s) => !came(s) && !s.filmed_at).length,
        late: open.filter((s) => !came(s) && !s.filmed_at && s.requested_at && Date.now() - Date.parse(s.requested_at) > 21 * 86_400_000).length,
      })
    }).catch(() => setSamples(null))
  }, [])

  // DO THIS NEXT (lib/trybe-next-step; Seb, 2026-12-04): the one thing that
  // matters most now, then the two after it. Worked out once the samples are read.
  const steps = samples === undefined ? null : nextSteps({
    soonest: samples?.soonest ?? null, urgent: samples?.urgent ?? 0,
    invites: inviteCount, unread: inboxRead ? unread : null, toFilm: samples ? samples.here : null,
    queue, bestBet: forYou[0]?.name ? { name: String(forYou[0].name) } : null,
  })
  const first: NextStep | null = steps ? (steps[0] ?? restStep({ unread: inboxRead ? unread : null, invites: inviteCount, toFilm: samples ? samples.here : null })) : null
  // Your week is one bar at the top of every TRYBE page (TrybeOutreach), its
  // best bets part opening the Best bets list below (Seb, 2026-12-19).

  const t = d?.totals || {}
  // Today's headline is what waits for the creator; the market's is the week.
  const todo = [
    inboxRead && unread > 0 ? `${unread} brand chat${unread === 1 ? '' : 's'} waiting` : null,
    queue > 0 ? `${queue} message${queue === 1 ? '' : 's'} ready to send` : null,
    samples && samples.here > 0 ? `${samples.here} sample${samples.here === 1 ? '' : 's'} to film` : null,
  ].filter(Boolean)
  const headline = d ? [
    t.new?.now ? `${t.new.now.toLocaleString()} new brand${t.new.now === 1 ? '' : 's'}` : null,
    t.pay?.now ? `${t.pay.now} pay change${t.pay.now === 1 ? '' : 's'}` : null,
    t.tier?.now ? `${t.tier.now} climbed a payout tier` : null,
    t.top100?.now ? `${t.top100.now} entered the Top 100` : null,
  ].filter(Boolean) : []

  // THE NEW TOP (the mockup Seb approved, 2026-12-21). A figure not read
  // says so, never $0.
  const all = subs.read?.all ?? null
  const last7 = canMoney ? (pair?.last7 ?? ads.week?.earned ?? null) : null
  const last30 = canMoney ? (ads.month?.earned ?? null) : null
  const week = weekChange(pair?.last7 ?? null, pair?.last14 ?? null)
  const pace = paceWords(last30, last7)
  const readAt = ads.read?.at ?? subs.read?.at ?? null
  const reading = canMoney && (ads.loading || subs.loading || pair === undefined || wallet === null)
  const walletOk = wallet?.why === 'ok' ? wallet.wallet : null
  // WHAT NEEDS YOU, AS CHIPS: only what was read and is waiting; what was
  // not read is said apart, so "nothing" is never a read that failed.
  const chips: NeedChip[] = []
  if (inviteCount) chips.push({ key: 'invites', text: `${inviteCount} brand${inviteCount === 1 ? '' : 's'} invited you`, onClick: () => go('invites') })
  if (owedSoon) chips.push({ key: 'owed', text: `${owedSoon} video${owedSoon === 1 ? '' : 's'} late or due in 3 days`, onClick: () => go('deadlines'), late: true })
  if (inboxRead && unread > 0) chips.push({ key: 'chats', text: `${unread} brand chat${unread === 1 ? '' : 's'} waiting`, onClick: () => go('inbox') })
  if (queue > 0) chips.push({ key: 'queue', text: `${queue} message${queue === 1 ? '' : 's'} ready to send`, onClick: () => go('queue') })
  if (samples && samples.here > 0) chips.push({ key: 'film', text: `${samples.here} sample${samples.here === 1 ? '' : 's'} to film`, onClick: () => go('week') })
  const notRead = [!inboxRead ? 'your TRYBE inbox' : null, inviteCount == null ? 'your invites' : null, samples === null ? 'your samples' : null].filter((x): x is string => !!x)
  // YOUR BRANDS' PAY CHANGED: What changed's pay moves on brands on your
  // list in the last 7 days, newest first, each with its change in percent
  // when both sides are the same kind of pay.
  const payRows: PayRow[] = yours.filter((c) => c.kind === 'pay' && Date.now() - Date.parse(c.at) <= 7 * 86_400_000).map((c) => {
    const ch = payChangePct(c.before, c.after)
    return { brand_id: c.brand_id, name: c.name || 'A brand MVP no longer lists', before: c.before, after: c.after, at: c.at, pct: ch.pct, dir: ch.dir }
  })
  // WHY EACH BEST BET: what it shares with the brands that approved you, its
  // pay against the middle of TRYBE's listed brands, its room and its ads.
  const middle = (kind: string) => d?.payIndex?.rows.find((r) => r.kind === kind)?.median ?? null
  const approvedIn = approvedCategories(windowBrands, catsOf)
  const bets: BetCardIn[] = forYou.map((b) => {
    const r = betReason({ categories: b.categories, pay_text: b.pay_text, total_creators: b.total_creators, crowd: b.crowd, meta_ads: b.meta_ads, meta_fresh: b.meta_fresh }, { approvedIn, days: 30, flatMiddle: middle('flat'), salesMiddle: middle('gmv') })
    const pay = b.pay_est?.dollars != null ? `$${Math.round(b.pay_est.dollars).toLocaleString('en-US')} a video` : b.pay_est?.short ? String(b.pay_est.short).slice(0, 40) : null
    return { brand_id: String(b.brand_id), name: String(b.name), website: b.website ?? null, categories: Array.isArray(b.categories) ? b.categories : [], pay, line: r.line, tags: r.tags, fallback: b.room_pay?.why || b.crowd?.why || null }
  })
  const picks = focusPicks(windowBrands, bets[0] ? { id: bets[0].brand_id, name: bets[0].name, why: bets[0].line || bets[0].fallback || 'Your best bet today.' } : null)
  // Nothing to focus on says why: not read, read without the 30 day pay
  // (TRYBE answered all time only), the paying brands judged Drop, or none paid.
  const paid30 = windowBrands.filter((b) => (b.earned ?? 0) > 0)
  const focusNote = !canMoney ? 'Your brands show here once SCOUT reads your TRYBE.' : subs.loading ? 'Reading your brands from TRYBE.' : !subs.read ? 'MVP could not read your brands from TRYBE yet.'
    : picks.some((p) => p.tag !== 'next') ? 'From your last 30 days on TRYBE, as My brands judges them.'
    : windowBrands.length > 0 && windowBrands.every((b) => b.earned == null) ? 'TRYBE did not say what each brand paid you in the last 30 days, so MVP names none to focus on. Open My brands for all time.'
    : paid30.length > 0 ? `The brand${paid30.length === 1 ? '' : 's'} that paid you in the last 30 days approve${paid30.length === 1 ? 's' : ''} too few of your videos for MVP to call ${paid30.length === 1 ? 'it' : 'them'} Focus. My brands says why.`
    : 'No brand has paid you in the last 30 days yet, so MVP names none to focus on.'

  return (
    <div className="flex flex-col gap-8">
      {mine && (
        <div className="flex flex-col gap-5">
          <HomeGreeting name={myName} canMoney={canMoney} readAt={readAt} reading={reading} onReadAgain={readAgain} />
          <MoneyCards canMoney={canMoney} wallet={walletOk} walletWhy={walletOk ? '' : walletWhyNot(wallet)} last7={last7} last30={last30} week={week} pace={pace}
            sent={all ? all.total : null} approved={all ? all.approved : null} pending={all ? all.pending : null} notCounted={subs.read && subs.read.source !== 'analytics' ? subs.read.notRead : 0} reading={reading} go={go} />
          {ads.problem?.text && !ads.loading && last30 == null && canMoney && <p className="text-[13px] inline-flex items-center gap-1.5" style={ui.mid}><AlertTriangle size={14} style={{ color: '#F59E0B' }} /> {ads.problem.text}</p>}
          <NeedsChips chips={chips} notRead={notRead} waiting={samples === undefined} />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <PayChanged rows={payRows} read={yoursRead} failed={yoursFailed} retry={yoursFailed !== 'a preview does not read it'} onAll={() => go('changes')} />
            <WhereToFocus picks={picks} note={focusNote} onAll={() => go('brands')} />
          </div>
          {bets.length > 0 && <BetCards bets={bets} aside={forYouWhy ? `For ${forYouWhy}, not on your list yet` : 'Not on your list yet'} onPass={onPass} onAsk={onAsk} onSeeAll={() => go('find')} />}
        </div>
      )}
      {/* ── DO THIS NEXT: one thing first, the two after it under Then ── */}
      {mine && (
        <section data-tour="do-next" className="rounded-[22px] p-5 sm:p-6" style={ui.card} aria-label="Do this next">
          <p className="text-[11px] font-bold uppercase" style={{ ...ui.soft, letterSpacing: '0.1em' }}>Do this next</p>
          {!first ? <p className="text-[13.5px] mt-2 inline-flex items-center gap-2" style={ui.soft}><Loader2 size={14} className="animate-spin" /> Working out what needs you first&hellip;</p> : (
            <>
              <div className="mt-2.5 flex flex-wrap items-center gap-4">
                <span className="w-12 h-12 shrink-0 rounded-2xl inline-flex items-center justify-center" style={{ background: TONE_BG[first.tone], color: TONE_FG[first.tone] }} aria-hidden="true">{stepIcon(first)}</span>
                <div className="min-w-0 flex-1 basis-[14rem]">
                  <p className="text-[19px] font-extrabold leading-tight" style={{ ...ui.text, textWrap: 'balance' as never }}>{first.title}</p>
                  <p className="text-[13.5px] mt-1" style={ui.mid}>{first.line}</p>
                </div>
                <button type="button" onClick={() => go(first.tab)} className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-[13.5px] font-bold shrink-0" style={{ background: 'var(--accent)', color: '#fff' }}>{first.cta} <ArrowUpRight size={14} /></button>
              </div>
              {steps && steps.length > 1 && (
                <div className="mt-4 pt-3 flex flex-col gap-1" style={{ borderTop: '1px solid var(--border)' }}>
                  <p className="text-[11.5px] font-bold uppercase" style={{ ...ui.soft, letterSpacing: '0.08em' }}>Then</p>
                  {steps.slice(1, 3).map((s) => (
                    <button key={s.key} type="button" onClick={() => go(s.tab)} className="text-left flex items-center gap-2.5 rounded-lg py-1.5 hover:underline">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ background: TONE_FG[s.tone] }} aria-hidden="true" />
                      <span className="text-[13.5px] font-semibold min-w-0 flex-1" style={ui.text}>{s.title}</span>
                      <span className="text-[12.5px] inline-flex items-center gap-0.5 shrink-0" style={{ color: 'var(--accent-text, var(--accent))' }}>{s.cta} <ChevronRight size={13} /></span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      )}
      {/* ── BRANDS THAT INVITED YOU: the warmest leads, before anything else ── */}
      {mine && invites ? <div className="-mb-3">{invites}</div> : null}
      {/* ── THE WEEK, IN ONE LINE ─────────────────────────────────────────── */}
      <div className="rounded-[22px] p-6 sm:p-7 relative overflow-hidden" style={{ background: 'linear-gradient(135deg, rgb(var(--brand-rgb) / 0.10), rgb(var(--brand-rgb) / 0.02) 60%), var(--surface)', border: '1px solid var(--border)' }}>
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="min-w-0 max-w-[720px]">
            <p className="text-[11px] font-bold uppercase" style={{ ...ui.soft, letterSpacing: '0.1em' }}>{view === 'today' ? 'Today' : 'This week on TRYBE'}</p>
            <h2 className="text-[26px] sm:text-[30px] font-bold leading-[1.15] mt-1.5" style={{ ...ui.num, ...ui.text, textWrap: 'balance' as never }}>
              {view === 'today'
                ? (todo.length ? `${todo.join(', ')}.` : inboxRead ? 'You are all caught up.' : 'Here is what waits for you on TRYBE.')
                : d ? (headline.length ? `${headline.join(', ')}.` : 'A quiet week on TRYBE so far.') : loading ? 'Reading what moved on TRYBE…' : 'What moved on TRYBE'}
            </h2>
            {view === 'today' && d && (
              <p className="text-[13px] mt-1.5" style={ui.mid}>
                This week on TRYBE: {headline.length ? headline.join(', ') : 'a quiet week so far'}.{' '}
                <button type="button" onClick={() => go('changes')} className="font-semibold underline" style={{ color: 'var(--accent-text, var(--accent))' }}>See what changed</button>
              </p>
            )}
            <p className="text-[13px] mt-2" style={ui.mid}>
              {d ? <>MVP keeps its own copy of TRYBE&rsquo;s brand list: {fmt(d.listed)} brands listed now, checked {ago(d.collectedAt)}.{d.joinedSinceFirst != null && d.firstCountAt ? <> {d.joinedSinceFirst.toLocaleString()} joined since {day(d.firstCountAt)}.</> : null}</> : 'Counted from MVP’s daily copy of TRYBE.'}
            </p>
          </div>
          <button type="button" onClick={() => void load(true)} disabled={loading} className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold rounded-xl px-3 py-2 disabled:opacity-50" style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }}>
            {loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} {d?.kept ? `Counted ${ago(d.at)}` : 'Count again'}
          </button>
        </div>
        {err && <p className="mt-3 text-[13px] inline-flex items-center gap-1.5" style={{ color: 'var(--text)' }}><AlertTriangle size={14} style={{ color: '#F59E0B' }} /> MVP could not count this week: {err}. <button type="button" className="font-semibold underline" onClick={() => void load(true)}>Try again</button></p>}
        {d?.readError && <p className="mt-3 text-[13px] inline-flex items-center gap-1.5" style={{ color: 'var(--text)' }}><AlertTriangle size={14} style={{ color: '#F59E0B' }} /> Part of this week did not load: {d.readError}. The lists below may be short. <button type="button" className="font-semibold underline" onClick={() => void load(true)}>Count again</button></p>}
      </div>

      {/* ── YOUR STAGE: what to double down on ──────────────────────────── */}
      {stage}

      {/* ── TODAY'S HUNT: the best brands that joined TRYBE today ─────────── */}
      {mine && hunt}

      {/* ── YOUR VIDEOS AS ADS, LAST 30 DAYS ──────────────────────────────────────── */}
      {mine && canMoney && (
        <Section title="Your videos as ads, last 30 days" aside={<button type="button" onClick={() => go('analytics')} className="font-semibold hover:underline" style={{ color: 'var(--accent-text, var(--accent))' }}>Open Earnings</button>}>
          {ads.month ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <Money label="Running as ads" value={ads.month.liveAds != null ? String(ads.month.liveAds) : 'Not read'} line="Your videos brands run now" />
              <Money label="Brands spent" value={ads.month.spend != null ? `$${Math.round(ads.month.spend).toLocaleString()}` : 'Not read'} line="Running your videos as ads" />
              <Money label="Hook rate" value={ads.month.hookRate != null ? `${Math.round(ads.month.hookRate * 10) / 10}%` : 'Not read'} line="Stopped scrolling in 3 seconds" />
              <Money label="Click rate" value={ads.month.ctr != null ? `${Math.round(ads.month.ctr * 100) / 100}%` : 'Not read'} line="Clicked through to the brand" />
              <Money label="Watched" value={ads.month.avgWatchSec != null ? `${Math.round(ads.month.avgWatchSec)}s` : 'Not read'} line={ads.month.avgWatchPct != null ? `${Math.round(ads.month.avgWatchPct)}% of a video, on average` : 'Average watch time'} />
            </div>
          ) : ads.loading ? <p className="text-[13px] inline-flex items-center gap-2" style={ui.soft}><Loader2 size={14} className="animate-spin" /> Reading your earnings from TRYBE through SCOUT&hellip;</p>
            : <Empty>{ads.problem?.text || 'MVP could not read your earnings from TRYBE yet.'}</Empty>}
        </Section>
      )}

      {/* ── YOUR BRANDS THIS WEEK ─────────────────────────────────────────── */}
      {mine && yours.length > 0 && (
        <Section id="trybe-your-brands" title="Your brands this week" aside={<button type="button" onClick={() => go('changes')} className="font-semibold hover:underline" style={{ color: 'var(--accent-text, var(--accent))' }}>Every change</button>}>
          <div className="rounded-2xl overflow-hidden" style={ui.card}>
            {yours.slice(0, 8).map((c, i) => (
              <BrandOpen key={`${c.brand_id}${c.kind}${i}`} id={c.brand_id} name={c.name || ''} className="flex items-start gap-3 px-4 py-3" style={{ borderTop: i ? '1px solid var(--border)' : undefined }}>
                <span className="text-[12px] w-14 shrink-0 pt-0.5" style={{ ...ui.soft, ...ui.num }}>{day(c.at)}</span>
                <div className="min-w-0 flex-1">
                  {c.name ? <BrandName id={c.brand_id} name={c.name} className="text-[13.5px] font-semibold" style={ui.text} /> : <span className="text-[13.5px] font-semibold" style={ui.text}>A brand MVP no longer lists</span>}
                  <span className="text-[12px] block" style={ui.mid}><span className="font-semibold">{CHANGE_WORDS[c.kind]}:</span> {changeLine(c)}</span>
                </div>
              </BrandOpen>
            ))}
          </div>
          <p className="text-[11.5px]" style={ui.soft}>Brands on your list: messaged, written to, or joined.</p>
        </Section>
      )}

      {/* ── THE MARKET, IN NUMBERS ────────────────────────────────────────── */}
      {d && (
        <Section id="trybe-numbers" title="TRYBE this week, in numbers" aside={view === 'today' ? <button type="button" onClick={() => go('changes')} className="font-semibold hover:underline" style={{ color: 'var(--accent-text, var(--accent))' }}>Every change, in What changed</button> : 'Last 7 days next to the 7 before. The line is 30 days.'}>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <Pulse label="New brands" k="new" d={d} good="up" />
            <Pulse label="Left TRYBE" k="left" d={d} good="down" />
            <Pulse label="Pay changes" k="pay" d={d} />
            <Pulse label="Payout tier up" k="tier" d={d} good="up" />
            <Pulse label="More Meta ads" k="ads" d={d} good="up" />
            <Pulse label="Into the Top 100" k="top100" d={d} good="up" />
          </div>
        </Section>
      )}

      {/* ── POURING MONEY INTO META ───────────────────────────────────────── */}
      {market && d && (
        <Section id="trybe-meta-ads" title="Pouring money into Meta ads" aside="Most new Meta ads in the last 14 days, counted in Meta’s Ad Library">
          {d.movers.length ? (
            <div className="rounded-2xl overflow-hidden" style={ui.card}>
              {d.movers.map((m, i) => {
                const max = Math.max(...d.movers.map((x) => x.to), 1)
                return (
                  <BrandOpen key={m.brand_id} id={m.brand_id} name={m.name} className="flex items-center gap-3 px-4 py-3" style={{ borderTop: i ? '1px solid var(--border)' : undefined }}>
                    <span className="w-5 text-[12px] font-bold text-right shrink-0" style={{ ...ui.num, ...ui.soft }}>{i + 1}</span>
                    <BrandMark name={m.name} website={m.website} size={34} />
                    <div className="min-w-0 flex-1">
                      <BrandName id={m.brand_id} name={m.name} className="text-[14px] font-semibold block truncate" style={ui.text} />
                      <span className="text-[11.5px] block truncate" style={ui.soft}>{[m.categories[0], m.pay].filter(Boolean).join(' · ')}</span>
                    </div>
                    <div className="hidden sm:block w-[200px] shrink-0">
                      <div className="h-2 rounded-full relative" style={{ background: 'var(--surface-2)' }}>
                        <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(m.from / max) * 100}%`, background: 'rgb(var(--brand-rgb) / 0.35)' }} />
                        <div className="absolute inset-y-0 rounded-full" style={{ left: `${(m.from / max) * 100}%`, width: `${((m.to - m.from) / max) * 100}%`, background: 'var(--accent)' }} />
                      </div>
                    </div>
                    <span className="text-right shrink-0 w-[92px]">
                      <span className="text-[15px] font-bold block" style={{ ...ui.num, ...ui.text }}>+{m.gain}</span>
                      <span className="text-[11px] block" style={{ ...ui.num, ...ui.soft }}>{m.from} to {m.to} ads</span>
                    </span>
                  </BrandOpen>
                )
              })}
            </div>
          ) : <Empty>No brand&rsquo;s Meta ads grew in the last 14 days, or MVP has not counted them yet. Star brands counts them through SCOUT.</Empty>}
        </Section>
      )}

      {/* ── PAY ───────────────────────────────────────────────────────────── */}
      {market && d && (
        <div data-tour="chg-pay" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Section title="Pay raised" aside="Last 14 days">
            <MoveList rows={d.pays.filter((p) => p.dir === 'up').slice(0, 8)} empty="No pay raises in the last 14 days." icon="up" />
          </Section>
          <Section title="Pay cut or changed" aside="Your rate is locked on the day you join">
            <MoveList rows={d.pays.filter((p) => p.dir !== 'up').slice(0, 8)} empty="No pay cuts in the last 14 days." icon="down" />
          </Section>
        </div>
      )}

      {/* ── TIERS AND TOP 100 ─────────────────────────────────────────────── */}
      {market && d && (
        <div data-tour="chg-tiers" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Section title="Climbed a payout tier" aside="What TRYBE shows it has paid creators">
            {d.tiers.length ? (
              <div className="rounded-2xl overflow-hidden" style={ui.card}>
                {d.tiers.slice(0, 8).map((x, i) => (
                  <Row key={`${x.brand_id}${i}`} c={x} first={!i} right={<span className="text-[12.5px] font-semibold whitespace-nowrap" style={{ ...ui.num, ...ui.text }}>{x.before || 'None'} <ArrowUpRight size={12} className="inline -mt-0.5" style={{ color: '#10B981' }} /> {x.after}</span>} sub={day(x.at)} />
                ))}
              </div>
            ) : <Empty>No brand climbed a payout tier in the last 14 days.</Empty>}
          </Section>
          <Section title="Into TRYBE&rsquo;s Top 100" aside="Its videos are running as winning ads">
            {d.tops.length ? (
              <div className="rounded-2xl overflow-hidden" style={ui.card}>
                {d.tops.slice(0, 8).map((x, i) => (
                  <Row key={`${x.brand_id}${i}`} c={x} first={!i} right={<span className="inline-flex items-center gap-1 text-[12.5px] font-semibold" style={{ ...ui.num, ...ui.text }}><Trophy size={13} style={{ color: '#F59E0B' }} />{x.rank ? `#${x.rank}` : 'In'}</span>} sub={day(x.at)} />
                ))}
              </div>
            ) : <Empty>No new brands in the Top 100 in the last 14 days.</Empty>}
          </Section>
        </div>
      )}

      {/* ── NEW, ALREADY ADVERTISING ──────────────────────────────────────── */}
      {view === 'all' && d && d.fresh.length > 0 && (
        <Section title="New on TRYBE this week" aside="The ones already running Meta ads first">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {d.fresh.slice(0, 9).map((c) => (
              <BrandOpen key={c.brand_id} id={c.brand_id} name={c.name} lift className="rounded-2xl p-4 flex flex-col gap-2.5" style={ui.card}>
                <div className="flex items-center gap-3 min-w-0">
                  <BrandMark name={c.name} website={c.website} size={38} />
                  <div className="min-w-0">
                    <BrandName id={c.brand_id} name={c.name} className="text-[14px] font-semibold block truncate" style={ui.text} />
                    <span className="text-[11.5px] block truncate" style={ui.soft}>{c.categories.join(', ') || 'No category'} &middot; joined {day(c.at)}</span>
                  </div>
                </div>
                <p className="text-[12.5px] line-clamp-2 min-h-[2.4em]" style={ui.mid}>{c.pay || 'TRYBE shows no pay for it yet'}</p>
                <div className="flex gap-1.5 flex-wrap">
                  {c.metaTrust === 'capped' ? <Tag>Meta ads: name too common to count</Tag> : c.metaTrust === 'mixed' ? <Tag>Meta ads: mostly other advertisers</Tag> : c.metaAds != null ? <Tag tone={c.metaAds > 0 ? 'good' : 'plain'}>{c.metaAds > 0 ? `${c.metaAds.toLocaleString('en-US')} Meta ads` : 'No Meta ads'}</Tag> : <Tag>Meta ads not counted</Tag>}
                  {c.rating != null && <Tag>{c.rating.toFixed(1)} &#9733;</Tag>}
                </div>
              </BrandOpen>
            ))}
          </div>
        </Section>
      )}

      {/* ── WHAT TRYBE BRANDS PAY ─────────────────────────────────────────── */}
      {market && d?.payIndex && d.payIndex.rows.length > 0 && (
        <Section id="trybe-pay-index" title="What TRYBE brands pay" aside={`From the pay of ${d.payIndex.read.toLocaleString()} of ${d.payIndex.brands.toLocaleString()} listed brands MVP could read`}>
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-3">
            <div className="rounded-2xl overflow-x-auto" style={ui.card}>
              <table className="w-full text-[13px]" style={{ fontVariantNumeric: 'tabular-nums' }}>
                <thead>
                  <tr className="text-left text-[11px] uppercase" style={{ ...ui.soft, letterSpacing: '0.06em' }}>
                    <th className="px-4 py-3 font-semibold">Kind of pay</th><th className="px-2 py-3 font-semibold">Brands</th><th className="px-2 py-3 font-semibold w-[28%]">Share</th><th className="px-2 py-3 font-semibold">Middle</th><th className="px-4 py-3 font-semibold">Typical</th>
                  </tr>
                </thead>
                <tbody>
                  {d.payIndex.rows.map((r) => (
                    <tr key={r.kind} style={{ borderTop: '1px solid var(--border)' }}>
                      <td className="px-4 py-3 font-semibold" style={ui.text}>{r.label}</td>
                      <td className="px-2 py-3" style={ui.mid}>{r.brands.toLocaleString()}</td>
                      <td className="px-2 py-3"><div className="flex items-center gap-2"><div className="h-1.5 rounded-full flex-1" style={{ background: 'var(--surface-2)' }}><div className="h-full rounded-full" style={{ width: `${r.share}%`, background: 'var(--accent)' }} /></div><span className="text-[11.5px] w-9 text-right" style={ui.soft}>{r.share}%</span></div></td>
                      <td className="px-2 py-3 font-bold" style={{ ...ui.num, ...ui.text }}>{val(r.median, r.unit)}</td>
                      <td className="px-4 py-3 whitespace-nowrap" style={ui.mid}>{r.p25 != null && r.p75 != null && r.p25 !== r.p75 ? `${val(r.p25, r.unit)} to ${val(r.p75, r.unit)}` : val(r.median, r.unit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="rounded-2xl p-5" style={ui.card}>
              <p className="text-[12.5px] font-semibold" style={ui.mid}>Flat fees per approved video</p>
              <div className="flex items-end gap-2 h-[120px] mt-4">
                {d.payIndex.flatBands.map((b) => {
                  const max = Math.max(1, ...d.payIndex!.flatBands.map((x) => x.n))
                  return (
                    <div key={b.label} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                      <span className="text-[11px] font-bold" style={{ ...ui.num, ...ui.text }}>{b.n.toLocaleString()}</span>
                      <div className="w-full rounded-t-md" style={{ height: `${Math.max(3, (b.n / max) * 100)}%`, background: 'var(--accent)', opacity: 0.35 + 0.65 * (b.n / max) }} />
                    </div>
                  )
                })}
              </div>
              <div className="flex gap-2 mt-2">
                {d.payIndex.flatBands.map((b) => <span key={b.label} className="flex-1 text-[10.5px] text-center leading-tight" style={ui.soft}>{b.label}</span>)}
              </div>
              <p className="text-[11.5px] mt-3" style={ui.soft}>A percent of sales or ad spend pays only when the brand runs your video as an ad. A flat fee pays on approval.</p>
            </div>
          </div>
        </Section>
      )}

      {view === 'all' && d && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => go('changes')} className="text-[13px] font-semibold rounded-xl px-3.5 py-2" style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }}>Every change, day by day</button>
          <button type="button" onClick={() => go('stars')} className="text-[13px] font-semibold rounded-xl px-3.5 py-2" style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }}>Star brands</button>
        </div>
      )}
    </div>
  )
}

// The colour of each kind of step: late red, soon amber, warm the accent, calm plain.
const TONE_FG: Record<NextTone, string> = { late: '#DC2626', soon: '#D97706', warm: 'var(--accent)', calm: 'var(--text-2)' }
const TONE_BG: Record<NextTone, string> = { late: 'rgba(220,38,38,0.12)', soon: 'rgba(217,119,6,0.13)', warm: 'rgb(var(--brand-rgb) / 0.12)', calm: 'var(--surface-2)' }
function stepIcon(s: NextStep) {
  if (s.key === 'due' || s.key === 'due-later') return <CalendarClock size={22} />
  if (s.key === 'chats') return <Inbox size={22} />
  if (s.key === 'invites') return <Mail size={22} />
  if (s.key === 'film') return <Package size={22} />
  if (s.key === 'queue') return <Send size={22} />
  if (s.key === 'rest') return <CircleCheck size={22} />
  return <Search size={22} />
}

function Money({ label, value, line }: { label: string; value: string; line: string }) {
  const read = value !== 'Not read'
  return (
    <div className="rounded-2xl p-4 flex flex-col gap-1" style={ui.card}>
      <span className="text-[11.5px] font-semibold" style={ui.mid}>{label}</span>
      <span className="font-bold leading-tight" style={{ ...ui.num, ...ui.text, fontSize: read ? 22 : 15, opacity: read ? 1 : 0.55 }}>{value}</span>
      <span className="text-[11px] leading-snug" style={ui.soft}>{line}</span>
    </div>
  )
}

function Pulse({ label, k, d, good }: { label: string; k: string; d: HomeRead; good?: 'up' | 'down' }) {
  const w = d.totals[k] || { now: 0, before: 0 }
  const diff = w.now - w.before
  const better = good == null || diff === 0 ? null : (good === 'up') === diff > 0
  return (
    <div className="rounded-2xl p-4 flex flex-col gap-1.5" style={ui.card}>
      <span className="text-[11.5px] font-semibold" style={ui.mid}>{label}</span>
      <span className="text-[24px] font-bold leading-none" style={{ ...ui.num, ...ui.text }}>{w.now.toLocaleString()}</span>
      <span className="text-[11px] font-semibold inline-flex items-center gap-1" style={{ color: better == null ? 'var(--text-3)' : better ? '#059669' : '#DC2626' }}>
        {diff > 0 ? <TrendingUp size={11} /> : diff < 0 ? <TrendingDown size={11} /> : null}
        {diff === 0 ? 'Same as the 7 days before' : `${Math.abs(diff).toLocaleString()} ${diff > 0 ? 'more' : 'fewer'} than the 7 days before`}
      </span>
      <Spark values={d.series[k] || []} width={120} height={26} />
    </div>
  )
}

function Row({ c, right, sub, first }: { c: Card; right: React.ReactNode; sub: string; first: boolean }) {
  return (
    <BrandOpen id={c.brand_id} name={c.name} className="flex items-center gap-3 px-4 py-3" style={{ borderTop: first ? undefined : '1px solid var(--border)' }}>
      <BrandMark name={c.name} website={c.website} size={30} />
      <div className="min-w-0 flex-1">
        <BrandName id={c.brand_id} name={c.name} className="text-[13.5px] font-semibold block truncate" style={ui.text} />
        <span className="text-[11.5px] block truncate" style={ui.soft}>{[c.categories[0], sub].filter(Boolean).join(' · ')}</span>
      </div>
      {right}
    </BrandOpen>
  )
}

function MoveList({ rows, empty, icon }: { rows: HomeRead['pays']; empty: string; icon: 'up' | 'down' }) {
  if (!rows.length) return <Empty>{empty}</Empty>
  return (
    <div className="rounded-2xl overflow-hidden" style={ui.card}>
      {rows.map((p, i) => (
        <BrandOpen key={`${p.brand_id}${i}`} id={p.brand_id} name={p.name} className="flex items-start gap-3 px-4 py-3" style={{ borderTop: i ? '1px solid var(--border)' : undefined }}>
          <BrandMark name={p.name} website={p.website} size={30} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <BrandName id={p.brand_id} name={p.name} className="text-[13.5px] font-semibold" style={ui.text} />
              <span className="text-[11px]" style={ui.soft}>{day(p.at)}</span>
            </div>
            <span className="text-[12px] block mt-0.5" style={ui.mid}>
              {icon === 'up' ? <TrendingUp size={12} className="inline -mt-0.5 mr-1" style={{ color: '#10B981' }} /> : <TrendingDown size={12} className="inline -mt-0.5 mr-1" style={{ color: p.dir === 'down' ? '#EF4444' : 'var(--text-3)' }} />}
              {p.delta || `${p.before} to ${p.after}`}
            </span>
            {p.delta && <span className="text-[11px] block mt-0.5 truncate" style={ui.soft}>Now: {p.after}</span>}
          </div>
        </BrandOpen>
      ))}
    </div>
  )
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-[13px] rounded-2xl p-4 inline-flex items-start gap-2" style={{ ...ui.card, ...ui.soft }}><Sparkles size={14} className="mt-0.5 shrink-0" />{children}</p>
}
