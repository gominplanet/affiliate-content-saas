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

import { useCallback, useEffect, useState } from 'react'
import { Loader2, AlertTriangle, Inbox, Send, Package, Search, TrendingUp, TrendingDown, Sparkles, Trophy, ArrowUpRight, RefreshCw, DollarSign, Clapperboard, Store, Mail, CalendarClock, ChevronRight, CircleCheck } from 'lucide-react'
import { StatTiles } from '@/components/labs/trybe-look'
import { useTrybeSubmissions } from '@/components/labs/useTrybeSubmissions'
import { ui, Section, Tag, Spark } from '@/components/labs/trybe-ui'
import { BrandName, BrandOpen } from '@/components/labs/trybe-dossier-context'
import { BrandMark } from '@/components/labs/TrybeFinderControls'
import { useTrybeAds } from '@/components/labs/useTrybeAds'
import { changeLine, CHANGE_WORDS, type ChangeKind } from '@/lib/trybe-changes'
import { nextSteps, restStep, yourWeek, type NextStep, type NextTone } from '@/lib/trybe-next-step'
import { deadlineItems, type SavedSample } from '@/lib/trybe-deadline-board'
import { useTrybeWallet, walletWhyNot } from '@/components/labs/useTrybeWallet'
import { walletLine } from '@/lib/trybe-wallet'
import { Wallet as WalletIcon } from 'lucide-react'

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

export default function TrybeHome({ go, unread, queue, repliedWeek, inboxRead, forYou = [], forYouWhy = '', canMoney = false, yours = [], view = 'all', stage = null, hunt = null, invites = null, inviteCount = null, owedSoon = 0 }: {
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
  // COMING TO YOU (lib/trybe-wallet; Seb, 2026-12-05): TRYBE's own wallet, live.
  const wallet = useTrybeWallet(canMoney && view !== 'market')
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
      const list = j.samples as Array<{ received_at: string | null; filmed_at: string | null; submitted_at: string | null; requested_at: string | null; done?: boolean | null }>
      const open = list.filter((s) => !s.submitted_at && !s.done)
      // The videos owed, soonest first (TRYBE's own date once Deadlines read it).
      const owed = deadlineItems(j.samples as SavedSample[], null)
      setSamples({
        soonest: owed[0] ? { brand: owed[0].brand, product: owed[0].product, days: owed[0].days } : null,
        urgent: owed.filter((x) => x.days <= 3).length,
        here: open.filter((s) => s.received_at && !s.filmed_at).length,
        coming: open.filter((s) => !s.received_at).length,
        late: open.filter((s) => !s.received_at && s.requested_at && Date.now() - Date.parse(s.requested_at) > 21 * 86_400_000).length,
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
  // YOUR WEEK, IN ONE LINE: your brands that changed, and the best bets for you.
  const week = yourWeek(yours, forYou.length)
  const jump = (id: string) => {
    const still = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    document.getElementById(id)?.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' })
  }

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

  // THE ROW OF TILES, AS TRYBE'S NEW HOME HAS IT (Seb, 2026-12-04: "the row
  // of tiles at the top. I think that's good"): your last 30 days, each one
  // opening its page. A number not read says so, never 0.
  const money = (n: number | null | undefined) => (n == null ? null : `$${Math.round(n).toLocaleString()}`)
  const all = subs.read?.all ?? null
  const tiles = [
    // TRYBE's wallet: the total coming to you, and Available, Processing and Upcoming in TRYBE's words.
    { key: 'wallet', icon: <WalletIcon size={16} />, label: 'Coming to you', value: canMoney && wallet?.why === 'ok' && wallet.wallet.total != null ? money(wallet.wallet.total) : null, line: canMoney ? (wallet?.why === 'ok' ? walletLine(wallet.wallet) : walletWhyNot(wallet)) : 'Needs SCOUT on TRYBE', onClick: () => go('analytics'), accent: wallet?.why === 'ok' && (wallet.wallet.available ?? 0) > 0 },
    { key: 'earned', icon: <DollarSign size={16} />, label: 'Earned', value: canMoney ? money(ads.month?.earned) : null, line: ads.week?.earned != null ? `${money(ads.week.earned)} in the last 7 days` : null, onClick: () => go('analytics') },
    { key: 'subs', icon: <Clapperboard size={16} />, label: 'Submissions', value: all ? all.total.toLocaleString() : null, line: all ? `${all.approved} approved, ${all.pending} in review` : subs.loading ? 'Reading from TRYBE' : null, onClick: () => go('submissions') },
    { key: 'brands', icon: <Store size={16} />, label: 'Brands', value: subs.read ? subs.read.brands.length.toLocaleString() : null, line: 'You sent videos to', onClick: () => go('brands') },
    { key: 'invites', icon: <Mail size={16} />, label: 'Invites', value: inviteCount == null ? null : String(inviteCount), line: inviteCount ? 'Brands asking you to join' : 'None waiting', onClick: () => go('invites'), accent: !!inviteCount },
    { key: 'owed', icon: <Package size={16} />, label: 'Videos owed', value: samples ? String(samples.here) : null, line: owedSoon ? `${owedSoon} late or due within 3 days` : samples ? 'Samples here, not filmed' : 'From your samples', onClick: () => go('deadlines'), hot: owedSoon > 0 },
  ]

  return (
    <div className="flex flex-col gap-8">
      {/* ── YOUR WEEK, IN ONE LINE: each count jumps to its list below ── */}
      {mine && week && (
        <div data-tour="your-week" className="rounded-2xl px-4 py-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[14px]" style={{ border: '1px solid rgb(var(--brand-rgb) / 0.30)', background: 'rgb(var(--brand-rgb) / 0.05)' }} aria-label="Your week">
          <span className="w-2 h-2 rounded-full shrink-0" style={{ background: 'var(--accent)' }} aria-hidden="true" />
          <span className="font-bold" style={{ color: 'var(--accent-text, var(--accent))' }}>Your week</span>
          {week.brands > 0 && <button type="button" onClick={() => jump('trybe-your-brands')} className="font-semibold hover:underline" style={ui.text}>{week.brands} of your brands changed</button>}
          {week.brands > 0 && week.picks > 0 && <span style={ui.soft} aria-hidden="true">&middot;</span>}
          {week.picks > 0 && <button type="button" onClick={() => jump('trybe-best-bets')} className="font-semibold hover:underline" style={ui.text}>{week.picks} best bet{week.picks === 1 ? '' : 's'} for you</button>}
        </div>
      )}
      {mine && (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-[13px] font-semibold" style={ui.mid}>Your last 30 days on TRYBE</p>
          </div>
          <div data-tour="home-tiles"><StatTiles tiles={tiles} /></div>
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

      {/* ── WHAT NEEDS YOU ────────────────────────────────────────────────── */}
      {mine && <Section title="What needs you today">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Desk icon={Inbox} label="Brand chats waiting" value={inboxRead ? String(unread) : 'Not read'} line={inboxRead ? (unread ? 'Answer while they are interested' : `All answered. ${repliedWeek} replied this week`) : 'SCOUT reads your TRYBE inbox'} hot={inboxRead && unread > 0} onClick={() => go('inbox')} cta="Open the inbox" />
          <Desk icon={Send} label="Messages ready to send" value={String(queue)} line={queue ? 'Written in your words, waiting for SCOUT' : 'Nothing written yet'} hot={queue > 0} onClick={() => go(queue ? 'queue' : 'find')} cta={queue ? 'Send them' : 'Find brands'} />
          <Desk icon={Package} label="Samples here, not filmed" value={samples ? String(samples.here) : 'Not read'} line={samples ? (samples.late ? `${samples.coming} on the way, ${samples.late} late by 3+ weeks` : `${samples.coming} on the way`) : 'From your samples list'} hot={!!samples?.here} onClick={() => go('week')} cta="Plan them" />
          <Desk icon={Search} label="New brands this week" value={d ? d.newWeek.toLocaleString() : '…'} line="Rank them for your channel" onClick={() => go('find')} cta="Find brands" />
        </div>
      </Section>}

      {/* ── YOUR TRYBE, LAST 30 DAYS ──────────────────────────────────────── */}
      {mine && canMoney && (
        <Section title="Your TRYBE, last 30 days" aside={<button type="button" onClick={() => go('analytics')} className="font-semibold hover:underline" style={{ color: 'var(--accent-text, var(--accent))' }}>Open Earnings</button>}>
          {ads.month ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <Money label="Earned" value={ads.month.earned != null ? `$${Math.round(ads.month.earned).toLocaleString()}` : 'Not read'} line={ads.week?.earned != null ? `$${Math.round(ads.week.earned).toLocaleString()} in the last 7 days` : 'From TRYBE’s Analytics'} />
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

      {/* ── BEST BETS FOR YOU ─────────────────────────────────────────────── */}
      {mine && forYou.length > 0 && (
        <Section id="trybe-best-bets" title="Best bets for you" aside={forYouWhy ? `For ${forYouWhy}, not on your list yet` : 'Not on your list yet'}>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {forYou.map((b) => (
              <BrandOpen key={b.brand_id} id={b.brand_id} name={b.name} lift className="rounded-2xl p-4 flex flex-col gap-2.5" style={ui.card}>
                <div className="flex items-center gap-3 min-w-0">
                  <BrandMark name={b.name} website={b.website} size={38} />
                  <div className="min-w-0 flex-1">
                    <BrandName id={b.brand_id} name={b.name} className="text-[14px] font-semibold block truncate" style={ui.text} />
                    <span className="text-[11.5px] block truncate" style={ui.soft}>{(b.categories || []).slice(0, 2).join(', ') || 'No category'}</span>
                  </div>
                  {typeof b.pick === 'number' && <span className="text-[18px] font-bold shrink-0" style={{ ...ui.num, ...ui.text }} title="MVP pick, of 100">{Math.round(b.pick)}</span>}
                </div>
                <div className="flex gap-1.5 flex-wrap">
                  {b.pay_est?.dollars != null ? <Tag tone="good">${Math.round(b.pay_est.dollars)} a video</Tag> : b.pay_est?.short ? <Tag>{String(b.pay_est.short).slice(0, 24)}</Tag> : null}
                  {typeof b.meta_ads === 'number' && b.meta_fresh && b.meta_ads > 0 && <Tag tone="good">{b.meta_ads} Meta ads</Tag>}
                  {b.stats?.samples === true && <Tag tone="good">Samples</Tag>}
                  {b.room_pay?.words ? <Tag tone={b.room_pay.tone === 'strong' ? 'good' : b.room_pay.tone === 'fair' ? 'warn' : 'bad'} title={b.room_pay.why}>{b.room_pay.words}</Tag>
                    : b.crowd?.level === 'open' && <Tag tone="accent">Room for you</Tag>}
                  {b.is_new && <Tag tone="accent">New</Tag>}
                </div>
              </BrandOpen>
            ))}
          </div>
          <button type="button" onClick={() => go('find')} className="self-start text-[13px] font-semibold hover:underline" style={{ color: 'var(--accent-text, var(--accent))' }}>See all of them in Find brands</button>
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

function Desk({ icon: Icon, label, value, line, hot, onClick, cta }: { icon: typeof Inbox; label: string; value: string; line: string; hot?: boolean; onClick: () => void; cta: string }) {
  return (
    <button type="button" onClick={onClick} className="text-left rounded-2xl p-4 flex flex-col gap-2 transition-[box-shadow,transform] hover:-translate-y-px hover:shadow-md focus-visible:outline focus-visible:outline-2"
      style={{ ...ui.card, outlineColor: 'var(--accent)', borderColor: hot ? 'rgb(var(--brand-rgb) / 0.45)' : 'var(--border)' }}>
      <span className="flex items-center justify-between">
        <span className="inline-flex items-center justify-center w-8 h-8 rounded-xl" style={{ background: hot ? 'var(--accent)' : 'var(--surface-2)', color: hot ? '#fff' : 'var(--text-2)' }}><Icon size={15} /></span>
        <span className="text-[11.5px] font-semibold" style={{ color: 'var(--accent-text, var(--accent))' }}>{cta}</span>
      </span>
      <span className="text-[28px] font-bold leading-none mt-1" style={{ ...ui.num, ...ui.text }}>{value}</span>
      <span className="text-[12.5px] font-semibold" style={ui.text}>{label}</span>
      <span className="text-[11.5px] leading-snug" style={ui.soft}>{line}</span>
    </button>
  )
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
