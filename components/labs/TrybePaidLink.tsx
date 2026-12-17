'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// PAID LINK CHECK, a tab of Ad Watch (lib/paid-link; Seb, 2026-12-15). Every
// video of yours TRYBE lists for 30 days, judged from TRYBE's own numbers:
// earnings, click rate, when it was sent, and link clicks old enough to have
// had their 7 days. TRYBE's list sends no link clicks (Seb's screen: earnings,
// ctr, createdAt, platforms[]), so each video that earned nothing has its own
// page on TRYBE read too, a few at a time, for its link clicks, orders and
// "Trybe tracked". What that read found, or why it did not answer, is said.
// The brands to check come first, with what Ad Watch read in Meta beside
// them, a Scan for just that brand, and the note TRYBE support asked for,
// for you to send. A read that failed is said, never shown as zeros.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, AlertTriangle, Check, Copy, Radar, Info, ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import { readAds, readHookVideos, readVideoOwn } from './useTrybeAds'
import type { AdVideo } from '@/lib/trybe-ads'
import { idStartOf, pageLinkLine } from '@/lib/ad-watch'
import { trackingWordsLine, paidCheck, metaLine, trybeNote, settledWindow, nothingParts, TRYBE_PAY_RULE, TRYBE_PAY_RULE_FROM, TRYBE_SUPPORT_URL, TRYBE_SUPPORT_STEPS, PAID_WORDS, PAID_ORDER, CHECK_CLICKS, PAID_READ_DAYS, PAY_WINDOW_DAYS, type OwnNumbers, type PaidBrand, type PaidState } from '@/lib/paid-link'

const PURPLE = 'var(--accent)'
const GREEN = '#16A34A'
const AMBER = '#B45309'
const RED = '#DC2626'
const soft = { color: 'var(--text-2)' }
const n = (x: number) => x.toLocaleString('en-US')
const TONE: Record<PaidState, string | undefined> = { untracked: RED, check: RED, clicked: AMBER, few: AMBER, zero: AMBER, idle: undefined, ordered: GREEN, waiting: undefined, 'no-clicks': undefined, unknown: AMBER, earning: GREEN }
/** Videos whose own page is read, at most, per visit. */
const OWN_MAX = 120
/** Own pages answered with no number MVP reads before the read stops. */
const OWN_PROBE = 3
/** A flagged brand's videos listed in its card: untracked first, then the most clicks past 7 days. */
const FLAG_LIST = 5
const flaggedVideos = (b: PaidBrand) => [
  ...b.videos.filter((v) => v.state === 'untracked'),
  ...b.videos.filter((v) => v.state !== 'untracked' && v.earned === 0 && !((v.orders ?? 0) > 0) && (v.settled ?? 0) > 0).sort((x, y) => (y.settled ?? 0) - (x.settled ?? 0)),
]
const dayOf = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : null)

/** Both lists by id, the first one's entry kept. */
function union(a: AdVideo[], b: AdVideo[] | undefined): AdVideo[] {
  const seen = new Set(a.map((v) => v.id))
  return [...a, ...(b ?? []).filter((v) => !seen.has(v.id))]
}

type Base = { month: AdVideo[]; week: AdVideo[] | null; weekWhole: boolean; cut: boolean; shape: string | null }
type Own = {
  state: 'idle' | 'reading' | 'done' | 'failed' | 'empty' | 'stopped'
  done: number
  total: number
  why?: string
  shape?: string | null
  /** Field names and kinds inside videoSheet, byPlatform and spendSummary. */
  deep?: string | null
  clicks: number
  orders: number
  tracked: number
  /** Pages that showed the video's Trybe link, and of those, whose ID is the start of the video id. */
  links: number
  agree: number
  /** TRYBE's own words on each page's tracking card, and on how many pages. */
  words: Record<string, number>
  windowed: boolean | null
}
const NO_OWN: Own = { state: 'idle', done: 0, total: 0, clicks: 0, orders: 0, tracked: 0, links: 0, agree: 0, words: {}, windowed: null }


/** A Trybe link read from a video's own TRYBE page, kept by Ad Watch as that video's real ID. */
export type PageLink = { trybeId: string; submissionId: string; brandId: string | null; brandName: string | null; product: string | null }

/** An ad platform as people write it (TRYBE sends "meta", "tiktok"). */
const PLATFORM_NAMES: Record<string, string> = { meta: 'Meta', facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', snapchat: 'Snapchat', pinterest: 'Pinterest', google: 'Google', x: 'X', twitter: 'X' }
const platformName = (p: string) => PLATFORM_NAMES[p.toLowerCase()] ?? (p ? p[0].toUpperCase() + p.slice(1) : p)

export default function TrybePaidLink({ metaOf, onScan, scanning, onLinks }: {
  /** What Ad Watch read in Meta for this brand, or null when it has no row. */
  metaOf: (brandId: string | null, name: string) => { active: number; withMyId: number; scanned: boolean } | null
  /** Scan just this brand in Meta's Ad Library. */
  onScan?: (b: { brandId: string | null; name: string }) => void
  scanning: boolean
  /** Trybe links read from videos' own pages, for Ad Watch to keep. */
  onLinks?: (links: PageLink[]) => void
}) {
  const [base, setBase] = useState<Base | null>(null)
  const [why, setWhy] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [own, setOwn] = useState<Map<string, OwnNumbers>>(() => new Map())
  const [ownRun, setOwnRun] = useState<Own>(NO_OWN)
  const runRef = useRef(0)
  const linksRef = useRef<PageLink[]>([])
  const sendLinks = useCallback(() => {
    const l = linksRef.current
    linksRef.current = []
    if (l.length && onLinks) onLinks(l)
  }, [onLinks])

  /** EACH VIDEO'S OWN PAGE, for the videos that earned nothing while the
   *  list sent no clicks for them: the clicked ones first. One is asked
   *  first; when it does not answer, or answers with nothing MVP reads, the
   *  rest are not asked and that is said. Two at a time after that. */
  const readOwn = useCallback(async (b: Base, fresh: boolean) => {
    const run = ++runRef.current
    const live = () => runRef.current === run
    const targets = b.month
      .filter((v) => v.earned === 0 && v.clicks == null && /^[A-Za-z0-9-]{6,80}$/.test(v.id))
      .sort((x, y) => (y.ctr ?? -1) - (x.ctr ?? -1))
      .slice(0, OWN_MAX)
    setOwn(new Map())
    if (!targets.length) { setOwnRun(NO_OWN); return }
    const got = new Map<string, OwnNumbers>()
    const tally: Own = { ...NO_OWN, words: {}, state: 'reading', total: targets.length }
    setOwnRun(tally)
    let answeredEmpty = 0, lastShape: string | null = null, lastDeep: string | null = null
    linksRef.current = []
    const one = async (v: AdVideo): Promise<'ok' | 'empty' | { why: string }> => {
      const r = await readVideoOwn(v.id, '30d', fresh)
      if (!r.ok) return { why: r.why }
      const x = r.numbers
      lastShape = x.shape
      lastDeep = x.deepShape ?? lastDeep
      tally.deep = lastDeep
      if (x.trackedWords) tally.words[x.trackedWords] = (tally.words[x.trackedWords] ?? 0) + 1
      // The video's real Trybe link, when its page shows one (round 2).
      if (x.trybeId) {
        tally.links++
        if (idStartOf(v.id) === x.trybeId) tally.agree++
        linksRef.current.push({ trybeId: x.trybeId, submissionId: v.id, brandId: v.brandId, brandName: v.brand, product: v.title })
      }
      const known = x.clicks != null || x.orders != null || x.tracked != null || x.liveAds != null || x.impressions != null || x.trybeId != null
      if (!known) return 'empty'
      let recent: number | null | undefined
      // Any clicks: their 7 days read too, so the check knows how many are past
      // their window (Seb's read: 91 to 93 clicks showed "Not known" when
      // only videos past 100 were asked). A brand adds them all up.
      const sent = v.createdAt ? Date.parse(v.createdAt) : NaN
      const young = Number.isFinite(sent) && Date.now() - sent < PAY_WINDOW_DAYS * 86_400_000
      if (r.windowed && (x.clicks ?? 0) > 0 && !young) {
        const w = await readVideoOwn(v.id, '7d', fresh)
        recent = w.ok && w.windowed ? w.numbers.clicks : null
      }
      got.set(v.id, { clicks: x.clicks, recent, orders: x.orders, tracked: x.tracked, liveAds: x.liveAds, windowed: r.windowed })
      tally.clicks += x.clicks != null ? 1 : 0
      tally.orders += x.orders != null ? 1 : 0
      tally.tracked += x.tracked != null ? 1 : 0
      tally.windowed = r.windowed
      return 'ok'
    }
    const first = await one(targets[0])
    if (!live()) return
    tally.done = 1
    if (typeof first === 'object') { setOwnRun({ ...tally, state: 'failed', why: first.why }); return }
    if (first === 'empty') answeredEmpty++
    setOwn(new Map(got)); setOwnRun({ ...tally })
    let next = 1
    const worker = async () => {
      while (live() && next < targets.length) {
        const v = targets[next++]
        const r = await one(v)
        if (!live()) return
        tally.done++
        if (r === 'empty') answeredEmpty++
        // Answered, but with nothing MVP reads, for every one asked so far: stop and say what came.
        if (answeredEmpty >= OWN_PROBE && got.size === 0) { runRef.current++; setOwnRun({ ...tally, state: 'empty', shape: lastShape }); sendLinks(); return }
        setOwn(new Map(got)); setOwnRun({ ...tally })
      }
    }
    await Promise.all([worker(), worker()])
    if (!live()) return
    setOwn(new Map(got))
    setOwnRun({ ...tally, state: got.size === 0 && answeredEmpty > 0 ? 'empty' : 'done', shape: lastShape })
    sendLinks()
  }, [sendLinks])

  const read = useCallback(async (fresh = false) => {
    runRef.current++
    setLoading(true); setWhy(null)
    const fail = (e: unknown) => ({ read: null, problem: { kind: 'failed' as const, text: e instanceof Error ? e.message : 'SCOUT did not answer.' } })
    const [m, w] = await Promise.all([readAds('30d', fresh).catch(fail), readAds('7d', fresh).catch(fail)])
    const stop = (text: string) => { setBase(null); setWhy(text); setLoading(false) }
    if (!m.read) return stop(m.problem?.text ?? 'TRYBE did not answer.')
    if (m.read.source !== 'full') return stop(m.problem?.text ?? 'Link clicks per video need SCOUT 1.47.0 or later.')
    if (m.read.videosRead === false) return stop(`TRYBE's list of your videos was not read: ${m.read.videosWhy ?? 'no reason given'}.`)
    // The videos that earned nothing come last by earnings: the hook list reaches them.
    const [mh, wh] = await Promise.all([readHookVideos('30d', fresh).catch(() => null), readHookVideos('7d', fresh).catch(() => null)])
    const whole = (x: { rows?: number; listLimit?: number | null }) => x.rows != null && x.listLimit != null && x.rows < x.listLimit
    const month = union(m.read.videos, mh?.videos)
    const weekRead = w.read && w.read.source === 'full' && w.read.videosRead !== false ? w.read : null
    const week = weekRead ? union(weekRead.videos, wh?.videos) : null
    const weekWhole = !!weekRead && (whole(weekRead) || !!wh?.complete)
    const b: Base = { month, week, weekWhole, cut: !(whole(m.read) || !!mh?.complete), shape: m.read.shape ?? null }
    setBase(b); setLoading(false)
    void readOwn(b, fresh)
  }, [readOwn])
  useEffect(() => { void read(); return () => { runRef.current++ } }, [read])

  const check = useMemo(() => (base ? paidCheck(base.month, base.week, base.weekWhole, { own }) : null), [base, own])
  const note = useMemo(() => (check ? trybeNote(check.brands, new Date()) : ''), [check])
  const toCheck = check?.brands.filter((b) => b.check > 0 || b.untracked > 0) ?? []
  const nothingBrands = check?.brands.filter((b) => b.earnedNothing > 0 && !toCheck.includes(b)) ?? []
  // No clicks for any video, from the list or from their own pages: nothing could be checked by clicks, and that is said.
  const noClicks = !!check && check.videos.length > 0 && check.clicksKnown === 0
  const reading = ownRun.state === 'reading'
  const anyCtr = !!check?.videos.some((v) => v.ctr != null)
  const anyOrders = !!check?.videos.some((v) => v.orders != null)
  const copy = async () => {
    try { await navigator.clipboard.writeText(note); toast.success('Copied. On TRYBE, open Settings, then Contact support, and paste it in Message.') } catch { toast.error('Could not copy: select the text and copy it.') }
  }

  const brandCard = (b: PaidBrand, flagged: boolean) => {
    const m = metaLine(metaOf(b.brandId, b.brand), b.brand, b.clicks)
    const parts = nothingParts(b)
    return (
      <li key={b.brandKey} className="rounded-lg border p-2.5" style={{ borderColor: 'var(--border-2)' }}>
        {flagged ? (
          <p className="text-[13px] font-semibold inline-flex items-start gap-1.5"><AlertTriangle size={14} className="mt-0.5 shrink-0" style={{ color: RED }} />
            <span>{b.brand}: {[
              b.check > 0 ? `${n(b.settled)} link clicks more than 7 days old on ${b.check === 1 ? 'one video' : `${n(b.check)} videos`} that earned nothing, and not one paid order` : '',
              b.untracked > 0 ? `${b.untracked === 1 ? 'one video' : `${n(b.untracked)} videos`} shown on TRYBE as not Trybe tracked` : '',
            ].filter(Boolean).join('; ')}{b.earning ? `, while ${b.earning === 1 ? 'one other video' : `${n(b.earning)} other videos`} earned` : ''}.</span></p>
        ) : (
          <p className="text-[13px] font-semibold">{b.brand}: {b.earnedNothing === 1 ? 'one video' : `${n(b.earnedNothing)} videos`} earned nothing in {PAID_READ_DAYS} days{b.earning ? `, while ${b.earning === 1 ? 'one other' : `${n(b.earning)} others`} did` : ''}.</p>
        )}
        {parts && <p className={`mt-0.5 ${flagged ? 'ml-5' : ''}`} style={soft}>{parts}</p>}
        <p className={`mt-0.5 ${flagged ? 'ml-5' : ''}`} style={{ color: m.tone === 'bad' ? RED : m.tone === 'ok' ? 'var(--text)' : 'var(--text-2)' }}>Meta: {m.text}</p>
        {flagged && (
          <ul className="mt-1 ml-5 list-disc pl-4" style={soft}>{flaggedVideos(b).slice(0, FLAG_LIST).map((v) => (
            <li key={v.id}>{v.title || (v.createdAt ? `The video sent ${dayOf(v.createdAt)}` : 'A video with no title')}: {v.state === 'untracked' ? 'not Trybe tracked' : `${n(v.settled ?? 0)} clicks past 7 days`}{v.liveAds ? `, ${n(v.liveAds)} live ${v.liveAds === 1 ? 'ad' : 'ads'}` : ''}</li>
          ))}{flaggedVideos(b).length > FLAG_LIST && <li>and {n(flaggedVideos(b).length - FLAG_LIST)} more, in Every video below</li>}</ul>
        )}
        {onScan && (
          <button onClick={() => onScan({ brandId: b.brandId, name: b.brand })} disabled={scanning} className={`text-[12px] font-semibold mt-1.5 inline-flex items-center gap-1 underline disabled:opacity-40 ${flagged ? 'ml-5' : ''}`} style={{ color: PURPLE }}>
            <Radar size={12} /> Scan {b.brand} in Meta&rsquo;s Ad Library
          </button>
        )}
      </li>
    )
  }

  return (
    <div className="text-[12.5px]">
      <p className="rounded-lg px-3 py-2 mb-2 inline-flex items-start gap-1.5" style={{ background: 'rgb(var(--brand-rgb) / 0.08)', color: 'var(--text)' }}>
        <Info size={14} className="mt-0.5 shrink-0" style={{ color: PURPLE }} /><span>{TRYBE_PAY_RULE} <span style={soft}>{TRYBE_PAY_RULE_FROM}</span></span>
      </p>
      <p className="mb-2" style={soft}>Each video of yours TRYBE lists for the last {PAID_READ_DAYS} days, judged from TRYBE&rsquo;s own numbers: what it earned, its click rate, when it was sent, and its link clicks that are more than 7 days old, so their whole window has passed. {n(CHECK_CLICKS)} or more of those on a brand&rsquo;s videos that earned nothing, added up, with not one paid order, is the sign to check that brand&rsquo;s link. This is for brands that pay you a share of sales; a brand that pays only a flat fee pays nothing on orders.</p>

      {loading && <p className="inline-flex items-center gap-1.5" style={soft}><Loader2 size={12} className="animate-spin" /> Reading your videos&rsquo; clicks and earnings from TRYBE, for 30 days and for 7…</p>}
      {!loading && !check && (
        <p className="rounded-lg px-3 py-2 mb-2" style={{ background: 'rgb(180 83 9 / 0.08)', color: AMBER }}>
          Nothing was checked: {why} <button onClick={() => void read(true)} className="font-semibold underline">Read TRYBE again</button>
        </p>
      )}

      {check && (
        <>
          <div className="flex flex-wrap gap-2 mb-2">
            {PAID_ORDER.filter((s) => check.counts[s] > 0).map((s) => (
              <span key={s} className="rounded-lg border px-2.5 py-1" style={{ borderColor: 'var(--border-2)' }}>
                <span className="font-semibold tabular-nums" style={{ color: TONE[s] }}>{n(check.counts[s])}</span> <span style={soft}>{PAID_WORDS[s].toLowerCase()}</span>
              </span>
            ))}
            {check.videos.length === 0 && <span style={soft}>TRYBE lists no video of yours with ads or clicks in the last {PAID_READ_DAYS} days.</span>}
          </div>
          {!check.recentKnown && <p className="mb-2" style={{ color: AMBER }}>TRYBE&rsquo;s 7 day list did not read, so no click is known to be past its window and nothing is flagged to check.</p>}
          {base?.cut && <p className="mb-2" style={{ color: AMBER }}>TRYBE listed its top 100 videos by earnings and by hook rate; a video outside both is not checked here.</p>}

          {/* EACH VIDEO'S OWN PAGE: reading, what came, or why it did not. */}
          {reading && (
            <p className="mb-2 inline-flex items-center gap-1.5 flex-wrap" style={soft}>
              <Loader2 size={12} className="animate-spin" /> Reading each video&rsquo;s own page on TRYBE for its link clicks, orders and Trybe tracking: {n(ownRun.done)} of {n(ownRun.total)} videos that earned nothing.
              <button onClick={() => { runRef.current++; setOwnRun((o) => ({ ...o, state: 'stopped' })); sendLinks() }} className="font-semibold underline" style={{ color: PURPLE }}>Stop</button>
            </p>
          )}
          {ownRun.state === 'failed' && (
            <p className="rounded-lg px-3 py-2 mb-2" style={{ background: 'rgb(180 83 9 / 0.08)', color: AMBER }}>MVP asked TRYBE for one video&rsquo;s own page (its link clicks and orders), and it did not answer: {ownRun.why}. So only the list&rsquo;s numbers are used below.</p>
          )}
          {ownRun.state === 'empty' && (
            <div className="rounded-lg px-3 py-2 mb-2" style={{ background: 'rgb(180 83 9 / 0.08)', color: AMBER }}>
              <p>TRYBE answered for each video&rsquo;s own page, but with no link clicks, orders or tracking MVP reads, so only the list&rsquo;s numbers are used below.</p>
              {ownRun.shape && <p className="mt-1 text-[11.5px] break-words" style={soft}>What TRYBE sends for one video&rsquo;s page (field names only): {ownRun.shape}</p>}
            </div>
          )}
          {(ownRun.state === 'done' || ownRun.state === 'stopped') && ownRun.done > 0 && (
            <p className="mb-2" style={soft}>
              {ownRun.state === 'stopped' ? `Stopped after ${n(ownRun.done)} of ${n(ownRun.total)}. ` : ''}Each video&rsquo;s own page on TRYBE, read for {n(ownRun.done)} {ownRun.done === 1 ? 'video' : 'videos'} that earned nothing: link clicks came for {n(ownRun.clicks)}, orders for {n(ownRun.orders)}, Trybe tracking for {n(ownRun.tracked)}.
              {ownRun.windowed === false && ' TRYBE did not take a 30 day window for a video’s own page, so the link clicks there cover a window MVP does not know: they are said in each video’s line, not counted.'}
            </p>
          )}
          {/* What did not come is said, with the names that did, so it can be read next (Seb's read: orders and tracking came for 0). */}
          {(ownRun.state === 'done' || ownRun.state === 'stopped') && ownRun.done > 0 && (ownRun.orders === 0 || ownRun.tracked === 0) && ownRun.shape && (
            <p className="mb-2 text-[11.5px] break-words" style={soft}>{ownRun.orders === 0 && ownRun.tracked === 0 ? 'Orders and Trybe tracking' : ownRun.orders === 0 ? 'Orders' : 'Trybe tracking'} did not come under any name MVP reads. What TRYBE sends for one video&rsquo;s page (field names only): {ownRun.shape}</p>
          )}
          {/* TRYBE's own words for tracking, as sent, beside MVP's count of what it could read as yes or no. */}
          {(ownRun.state === 'done' || ownRun.state === 'stopped' || ownRun.state === 'empty') && trackingWordsLine(ownRun.words) && (
            <p className="mb-2" style={soft}>{trackingWordsLine(ownRun.words)}{ownRun.tracked < ownRun.done ? ` MVP read ${n(ownRun.tracked)} of them as tracked or not tracked; the rest say it in words MVP does not take as a yes or a no.` : ''}</p>
          )}
          {/* Round 2: the video's real Trybe link, when its own page shows one, and what is inside the page when it does not. */}
          {(ownRun.state === 'done' || ownRun.state === 'stopped' || ownRun.state === 'empty') && ownRun.done > 0 && pageLinkLine({ read: ownRun.done, links: ownRun.links, agree: ownRun.agree }) && (
            <p className="mb-2" style={pageLinkLine({ read: ownRun.done, links: ownRun.links, agree: ownRun.agree })!.ok ? soft : { color: AMBER }}>{pageLinkLine({ read: ownRun.done, links: ownRun.links, agree: ownRun.agree })!.text}</p>
          )}
          {(ownRun.state === 'done' || ownRun.state === 'stopped' || ownRun.state === 'empty') && ownRun.done > 0 && ownRun.deep && (ownRun.orders === 0 || ownRun.tracked === 0 || ownRun.links === 0) && (
            <p className="mb-2 text-[11.5px] break-words" style={soft}>Inside one video&rsquo;s page (field names and kinds, never values): {ownRun.deep}</p>
          )}

          {noClicks && !reading && (
            <div className="rounded-lg px-3 py-2 mb-2" style={{ background: 'rgb(180 83 9 / 0.08)', color: AMBER }}>
              <p className="font-semibold">No link clicks came from TRYBE, so no brand could be checked by its clicks.</p>
              <p className="mt-0.5">TRYBE&rsquo;s list of your videos sends what each earned and its click rate, but not how many link clicks. So the videos that earned nothing are split below by what TRYBE does send: clicked (a click rate above 0), no clicks, no ad platform listed, or sent under 7 days ago. Clicked with nothing earned is the one to look at: people reached the brand from your video and no order paid you.</p>
              {base?.shape && <p className="mt-1 text-[11.5px] break-words" style={soft}>What TRYBE sends for each video (field names only): {base.shape}</p>}
            </div>
          )}

          {toCheck.length > 0 && (
            <>
              <h4 className="text-[13px] font-semibold mt-3 mb-1.5">Brands to check</h4>
              <ul className="space-y-2 mb-2">{toCheck.map((b) => brandCard(b, true))}</ul>
            </>
          )}
          {!noClicks && toCheck.length === 0 && !reading && (
            <p className="mb-2 inline-flex items-center gap-1.5" style={soft}><Check size={13} style={{ color: GREEN }} /> No brand has {n(CHECK_CLICKS)} or more link clicks past their 7 days with no paid order, among the {n(check.clicksKnown)} {check.clicksKnown === 1 ? 'video' : 'videos'} TRYBE sent link clicks for.</p>
          )}

          {note && (
            <div className="rounded-lg border p-2.5 mb-3" style={{ borderColor: 'var(--border-2)' }}>
              <p className="font-semibold mb-1">The note TRYBE support asked for</p>
              <p className="mb-1.5" style={soft}>TRYBE wrote that it checks a brand&rsquo;s ad tracking when you send the brand name and approximate dates. The dates are the days whose clicks have had their whole 7 days ({settledWindow(new Date())}). You send it; MVP never does.</p>
              <textarea readOnly value={note} rows={Math.min(14, note.split('\n').length + 1)} className="w-full rounded-lg border p-2 text-[12.5px] font-mono" style={{ borderColor: 'var(--border-2)', background: 'var(--surface-2)', color: 'var(--text)' }} aria-label="Note to TRYBE support" />
              <div className="flex flex-wrap items-center gap-2 mt-1.5">
                <button onClick={() => void copy()} className="text-[12.5px] font-semibold px-3 py-1.5 rounded-lg text-white inline-flex items-center gap-1.5" style={{ background: PURPLE }}><Copy size={13} /> Copy the note</button>
                <a href={TRYBE_SUPPORT_URL} target="_blank" rel="noopener noreferrer" className="text-[12.5px] font-semibold px-3 py-1.5 rounded-lg border inline-flex items-center gap-1.5" style={{ borderColor: 'var(--border-2)', color: PURPLE }}><ExternalLink size={13} /> Open TRYBE Settings to contact support</a>
              </div>
              <p className="mt-1.5" style={soft}>{TRYBE_SUPPORT_STEPS}</p>
            </div>
          )}

          {nothingBrands.length > 0 && (
            <>
              <h4 className="text-[13px] font-semibold mt-3 mb-1.5">Brands whose videos earned nothing</h4>
              <ul className="space-y-2 mb-2">{nothingBrands.map((b) => brandCard(b, false))}</ul>
            </>
          )}
          {noClicks && nothingBrands.length === 0 && toCheck.length === 0 && (
            <p className="mb-2" style={soft}>Every video in TRYBE&rsquo;s list earned something in {PAID_READ_DAYS} days. TRYBE&rsquo;s list may leave out videos that earned nothing, so this does not show that all of them pay.</p>
          )}

          {check.videos.length > 0 && (
            <>
              <h4 className="text-[13px] font-semibold mt-3 mb-1.5">Every video</h4>
              {!noClicks && check.videos.some((v) => !v.ownRead && v.clicks == null) && <p className="mb-1.5 text-[11.5px]" style={soft}>TRYBE&rsquo;s list sends no link clicks, so they come from each video&rsquo;s own page on TRYBE, which MVP reads only for videos that earned nothing. A video that earned is paying through your link already, so its clicks say Not read.</p>}
              <div className="overflow-x-auto">
                <table className="w-full text-[12.5px]">
                  <thead><tr className="text-left" style={soft}>{['Video', 'Brand', ...(anyCtr ? ['Click rate'] : []), ...(noClicks ? [] : [`Link clicks (${PAID_READ_DAYS} days)`, 'Under 7 days old']), ...(anyOrders ? ['Orders'] : []), `Earned (${PAID_READ_DAYS} days)`, 'What it means'].map((h) => <th key={h} className="font-semibold py-1 pr-3 whitespace-nowrap">{h}</th>)}</tr></thead>
                  <tbody>{check.videos.map((v) => (
                    <tr key={v.id} className="border-t align-top" style={{ borderColor: 'var(--border-2)' }}>
                      <td className="py-1.5 pr-3">
                        <div className="flex items-start gap-2 min-w-[16ch] max-w-[26ch]">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {v.thumbnail && /^https:\/\//.test(v.thumbnail) && <img src={v.thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" className="w-8 h-12 rounded object-cover shrink-0" style={{ background: 'var(--surface-2)' }} />}
                          <span>
                            {v.title && <span className="block">{v.title}</span>}
                            <span className="block" style={soft}>{v.createdAt ? `Sent ${dayOf(v.createdAt)}` : v.title ? '' : 'No title or date sent'}</span>
                            {v.platforms && v.platforms.length > 0 && <span className="block text-[11.5px]" style={soft}>{v.platforms.map(platformName).join(', ')}</span>}
                          </span>
                        </div>
                      </td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{v.brand}</td>
                      {anyCtr && <td className="py-1.5 pr-3 tabular-nums">{v.ctr == null ? <span style={soft}>Not sent</span> : `${v.ctr.toLocaleString('en-US', { maximumFractionDigits: 2 })}%`}</td>}
                      {/* Not read: MVP did not ask (the video earned). Not sent: asked, and TRYBE's page had none. */}
                      {!noClicks && <td className="py-1.5 pr-3 tabular-nums">{v.clicks == null ? <span style={soft}>{v.ownRead ? 'Not sent' : 'Not read'}</span> : n(v.clicks)}</td>}
                      {!noClicks && <td className="py-1.5 pr-3 tabular-nums">{v.recent == null ? <span style={soft}>{v.ownRead ? 'Not known' : 'Not read'}</span> : n(v.recent)}</td>}
                      {anyOrders && <td className="py-1.5 pr-3 tabular-nums">{v.orders == null ? <span style={soft}>{v.ownRead ? 'Not sent' : 'Not read'}</span> : n(v.orders)}</td>}
                      <td className="py-1.5 pr-3 tabular-nums">{v.earned == null ? <span style={soft}>Not sent</span> : `$${v.earned.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}</td>
                      <td className="py-1.5 pr-3 max-w-[56ch]"><span className="font-semibold" style={{ color: TONE[v.state] }}>{PAID_WORDS[v.state]}.</span> {v.text}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </>
          )}
          <button onClick={() => void read(true)} disabled={loading || reading} className="text-[12px] font-semibold underline mt-2 disabled:opacity-40" style={{ color: PURPLE }}>Read TRYBE again</button>
        </>
      )}
    </div>
  )
}
