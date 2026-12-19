'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// MATCH MY AMAZON (Seb, 2026-12-18: "Build the match my Amazon page and see
// what it does"). Every TRYBE brand in the creator's own Amazon videos, with
// how MVP knows each one (lib/amazon-trybe-match), and the same actions as
// Match my TikTok: write the request, send it, write scripts.
//
// WHAT HAPPENED, NOT WHAT WAS MEANT (CLAUDE.md "Reporting"). An empty list
// never stands alone: the page says how many videos and products MVP holds,
// how many videos still wait for their products to be read, and what could
// not be read, so "no brands" from an empty library never looks like "none of
// your products is on TRYBE".

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, ShoppingBag, ExternalLink, Check, RefreshCw, Send, Clapperboard, Handshake, Tag, Type, Eye, Store, Users, Wallet, Megaphone, Trophy, Star, Film } from 'lucide-react'
import { AMAZON_SURENESS_WORDS, isAmazonMatch, shortTitle, type AmazonHow, type AmazonMatch, type AmazonSureness, loadFailWords } from '@/lib/amazon-match-words'
import { BrandMark } from '@/components/labs/TrybeFinderControls'
import { COUNTED_BY_WORDS, COUNTED_BY_FROM } from '@/lib/trybe-finder'
import type { AmazonBrandFacts } from '@/lib/amazon-match-facts'
import { amazonAskDefault, amazonAskText, productWords, topVideo, AMAZON_ASK_MAX, AMAZON_ASK_MAX_VIDEOS } from '@/lib/amazon-request'
import { BrandName } from '@/components/labs/trybe-dossier-context'
import { loadAmazonVideoLibrary, loadAmazonVideoProducts, type VideoLoadReport } from '@/lib/amazon-video-load'
import TrybeLink from '@/components/labs/TrybeLink'

const API = '/api/labs/amazon-match'
const ACCENT = 'var(--accent)'
const soft = { color: 'var(--text-3)' }
const AMBER = '#B45309'
const RED = '#B91C1C'

interface Video { aci: string; url: string | null; words: string | null; views: number | null; publishedAt: string | null }
interface Library { videos: number; productsRead: number; productsWaiting: number; lastLoadedAt: string | null; productRows: number; products: number; brandsChecked: number; brandsComplete: boolean; amazonBrands: number; ccProducts: number
  /** Creator Connections is read a part at a time and kept (migration 499): products read so far, products left, and whether MVP keeps them. */
  ccRead?: number; ccLeft?: number; ccKept?: boolean }
interface Data {
  library: Library
  matches: AmazonMatch[]
  videos: Record<string, Video>
  brands: Record<string, { website: string | null; categories: string[]; requested: string | null; facts?: AmazonBrandFacts | null }>
  storefront: Array<{ brandId: string; name: string; products: number }>
  counts: { sure: number; likely: number; maybe: number }
  notes: string[]
  /** The member's Amazon message (migration 500): null when not written yet; kept false before 500. */
  ask?: { message: string | null; kept: boolean | null }
  /** How long MVP took, in all and by step (the route's `took`). */
  tookMs?: number
  took?: Record<string, number>
}

/** The route's steps, in words, for the line saying how long the read took. */
const STEP_WORDS: Record<string, string> = { videos: 'videos', products: 'products', trybeBrands: 'TRYBE brands', amazonBrands: 'Amazon\u2019s brands', ccKept: 'Creator Connections already read', creatorConnections: 'Creator Connections', matching: 'matching', videoPages: 'video pages', brandDetails: 'brand details', brandFacts: 'TRYBE facts', storefront: 'storefront' }
/** Rounds the page reads Creator Connections on by itself, at most, while each one gets further. */
const CC_ROUNDS = 30
const secs = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`


const HOW_ICON: Record<AmazonHow, typeof Tag> = { cc: Handshake, brand: Tag, title: Type }
const SURE_CLS: Record<AmazonSureness, string> = {
  sure: 'bg-[rgba(22,163,74,0.14)] text-[#15803D] dark:text-[#4ADE80]',
  likely: 'bg-[rgba(13,148,136,0.14)] text-[#0F766E] dark:text-[#2DD4BF]',
  maybe: 'bg-[color:var(--surface-2)] text-[color:var(--text-2)]',
}
const ASKED: Record<string, string> = { sent: 'Asked on TRYBE', sending: 'Sending now', already: 'Already asked', drafted: 'Request written, not sent', replied: 'Replied', accepted: 'Accepted' }
/** Statuses where the request has gone (or is going) to TRYBE. */
const GONE = new Set(['sent', 'sending', 'already', 'replied', 'accepted'])

const day = (at: string | null) => { const t = at ? Date.parse(at) : NaN; return Number.isFinite(t) ? new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : null }
const compact = (n: number | null) => (n == null ? null : n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M` : n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K` : String(n))
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

/** A public Amazon video of a product Amazon ties to the brand: one the Amazon message can link. */
interface Tied { aci: string; url: string; views: number | null; publishedAt: string | null; product: string | null }
/** What a card needs for the Amazon message: the videos it can link, the ones ticked, and the words it writes. */
interface CardAsk { tied: Tied[]; picks: string[]; toggle: (aci: string, on: boolean) => void; preview: string }

interface Actions {
  request: (id: string) => Promise<void>
  send?: (id: string) => Promise<void>
  sendBlocked?: string | null
  scripts?: (id: string, name: string, product: string | null) => void
  openQueue?: () => void
}

/** Load my Amazon videos, and Read their products when some wait. Says what
 *  each run stored, in amber or red when it stopped short, never as success. */
function VideoLoad({ lib, step, status, report, hubUrl, setHubUrl, onLoad, onProducts }: {
  lib: { videos: number; productsWaiting: number }; step: 'library' | 'products' | null; status: string | null; report: VideoLoadReport | null
  hubUrl: string; setHubUrl: (v: string) => void; onLoad: () => void; onProducts: () => void
}) {
  const busy = !!step
  const b = 'rounded-lg px-3 py-1.5 text-[12.5px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50'
  return (
    <div className="mt-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onLoad} disabled={busy} className={b} style={lib.videos === 0 ? { background: ACCENT, color: '#fff' } : { border: '1px solid var(--border-2)', color: 'var(--text)' }}
          title="SCOUT reads your Amazon video list in your own Amazon account in this Chrome, then which products are in each video.">
          {step === 'library' ? <Loader2 size={13} className="animate-spin" /> : <Film size={13} />} {lib.videos === 0 ? 'Load my Amazon videos' : 'Load new Amazon videos'}
        </button>
        {lib.videos > 0 && lib.productsWaiting > 0 && (
          <button type="button" onClick={onProducts} disabled={busy} className={b} style={{ background: ACCENT, color: '#fff' }}
            title="SCOUT reads each video's public page on Amazon from your own connection, with no tabs. MVP's server reads no Amazon page.">
            {step === 'products' ? <Loader2 size={13} className="animate-spin" /> : <Tag size={13} />} Read their products
          </button>
        )}
      </div>
      {busy && status && <p className="text-[12.5px] mt-1.5 inline-flex items-start gap-1.5" style={{ color: 'var(--text-2)' }} role="status"><Loader2 size={12} className="animate-spin shrink-0 mt-0.5" /> <span>{status} Keep this page open; what is read is kept as it goes.</span></p>}
      {!busy && report && <p className="text-[12.5px] mt-1.5" style={{ color: report.tone === 'good' ? 'var(--text-2)' : report.tone === 'warn' ? AMBER : RED }} role="status">{report.tone === 'good' && <Check size={12} className="inline mr-1" />}{report.text}</p>}
      {!busy && report?.wrongPage && (
        <div className="flex flex-wrap items-center gap-2 mt-1.5">
          <input value={hubUrl} onChange={(e) => setHubUrl(e.target.value)} placeholder="Your Amazon video list address" aria-label="Your Amazon video list address"
            className="px-2.5 py-1.5 rounded-lg border text-[12.5px] bg-transparent min-w-[16rem] flex-1" style={{ borderColor: 'var(--border)', color: 'var(--text)' }} />
          <button type="button" onClick={onLoad} disabled={!hubUrl.trim()} className={b} style={{ background: ACCENT, color: '#fff' }}>Try again</button>
        </div>
      )}
    </div>
  )
}

export default function TrybeAmazonMatch({ hasCore, core = '', onWrite, scoutOpens = false, onSend, sendBlocked = null, onScripts, onOpenQueue }: {
  hasCore: boolean; core?: string; onWrite: (ids: string[], ask?: { message: string; videos: Record<string, string[]> }) => Promise<string[] | void>; scoutOpens?: boolean
  onSend?: (id: string) => Promise<void>; sendBlocked?: string | null
  onScripts?: (id: string, name: string, product: string | null) => void; onOpenQueue?: () => void
}) {
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [showMaybe, setShowMaybe] = useState(false)
  const [showStore, setShowStore] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [writing, setWriting] = useState(false)

  // LOADING YOUR AMAZON VIDEOS HERE (Seb, 2026-12-19: "open it up to all
  // users"): Earnings is team only, so the two SCOUT steps it ran (your video
  // list, then the products in each video) run from this page too
  // (lib/amazon-video-load), and Match runs again when they finish.
  const [videoStep, setVideoStep] = useState<'library' | 'products' | null>(null)
  const [videoStatus, setVideoStatus] = useState<string | null>(null)
  const [videoReport, setVideoReport] = useState<VideoLoadReport | null>(null)
  const [hubUrl, setHubUrl] = useState('')

  // Creator Connections does not fit in one read of 7,000 products, so each
  // Match reads a part and MVP keeps it; the page then matches again by itself
  // while each round gets further, and says plainly when one did not.
  const [carrying, setCarrying] = useState(false)
  const [stalled, setStalled] = useState(false)
  const rounds = useRef(0)
  const lastLeft = useRef<number | null>(null)
  const next = useRef<ReturnType<typeof setTimeout> | null>(null)
  const gone = useRef(false)

  const load = useCallback(async function load(auto = false) {
    if (next.current) { clearTimeout(next.current); next.current = null }
    if (!auto) { rounds.current = 0; lastLeft.current = null; setStalled(false) }
    setLoading(true)
    const t0 = Date.now()
    let again = false
    try {
      const res = await fetch(API, { cache: 'no-store', signal: AbortSignal.timeout(70_000) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok || j.ok === false) throw new Error(j.error || `MVP answered ${res.status}`)
      const d = j as Data
      if (gone.current) return
      setData(d)
      setLoadError(null)
      const left = d.library?.ccLeft ?? 0
      if (left > 0 && d.library?.ccKept) {
        const moved = lastLeft.current == null || left < lastLeft.current
        lastLeft.current = left
        if (moved && rounds.current < CC_ROUNDS) { rounds.current += 1; again = true }
        else setStalled(true)
      } else { lastLeft.current = left; setStalled(false) }
    } catch (e) {
      if (!gone.current) setLoadError(`Match my Amazon could not be read. ${loadFailWords(e, Date.now() - t0)}${auto ? ' Creator Connections stopped there: press Match again to carry on.' : ''}`)
    } finally {
      if (!gone.current) {
        setLoading(false)
        setCarrying(again)
        if (again) next.current = setTimeout(() => { void load(true) }, 600)
      }
    }
  }, [])
  useEffect(() => {
    gone.current = false
    void load()
    return () => { gone.current = true; if (next.current) clearTimeout(next.current) }
  }, [load])

  const matches = data?.matches ?? []
  const shown = useMemo(() => matches.filter(isAmazonMatch), [matches])
  const maybes = useMemo(() => matches.filter((m) => !isAmazonMatch(m)), [matches])
  const askable = (id: string) => !data?.brands?.[id]?.requested
  const pickable = shown.filter((m) => askable(m.brandId))

  // THE AMAZON REQUEST (Seb, 2026-12-19; lib/amazon-request): for a brand
  // Amazon ties to the member's videos, Request partnership writes their
  // Amazon message with the videos ticked on its card, the most watched one
  // ticked first. Every other brand gets the usual message.
  const [askMsg, setAskMsg] = useState('')
  const [askSaved, setAskSaved] = useState<string | null>(null)
  const [askKept, setAskKept] = useState<boolean | null>(null)
  const [askSaving, setAskSaving] = useState(false)
  const [askNote, setAskNote] = useState<string | null>(null)
  const [useAsk, setUseAsk] = useState(true)
  const [vidPicks, setVidPicks] = useState<Record<string, string[]>>({})
  const askInit = useRef(false)
  useEffect(() => { try { if (window.localStorage.getItem('mvp.amazonAsk.off') === '1') setUseAsk(false) } catch { /* the default stands */ } }, [])
  useEffect(() => {
    if (!data || askInit.current) return
    askInit.current = true
    setAskMsg(data.ask?.message || amazonAskDefault(core))
    setAskSaved(data.ask?.message ?? null)
    setAskKept(data.ask?.kept ?? null)
  }, [data, core])
  const tiedOf = useCallback((m: AmazonMatch): Tied[] => {
    // Sure matches only, from products Amazon itself ties to the brand, and only videos Amazon shows publicly (the server checks the same).
    if (m.sureness !== 'sure') return []
    const out: Tied[] = []
    for (const p of m.products) {
      if (p.how !== 'cc' && p.how !== 'brand') continue
      for (const aci of p.acis) { const v = data?.videos?.[aci]; if (v?.url && !out.some((x) => x.aci === aci)) out.push({ aci, url: v.url, views: v.views, publishedAt: v.publishedAt, product: p.title }) }
    }
    return out
  }, [data])
  const picksOf = (m: AmazonMatch): string[] => {
    const t = tiedOf(m)
    const mine = (vidPicks[m.brandId] || []).filter((a) => t.some((x) => x.aci === a))
    if (mine.length) return mine
    const top = topVideo(t)
    return top ? [top] : []
  }
  const askFor = (m: AmazonMatch) => useAsk && !!askMsg.trim() && tiedOf(m).length > 0
  const askOf = (m: AmazonMatch): CardAsk | null => {
    if (!askFor(m)) return null
    const tied = tiedOf(m), picks = picksOf(m)
    return {
      tied, picks,
      toggle: (aci, on) => {
        if (!on && picks.length <= 1 && picks.includes(aci)) { toast.message('The Amazon message links at least one video. Tick another one first, or turn the Amazon message off above.'); return }
        if (on && picks.length >= AMAZON_ASK_MAX_VIDEOS) { toast.message(`One request links ${AMAZON_ASK_MAX_VIDEOS} videos at most. Untick one first.`); return }
        setVidPicks((p) => ({ ...p, [m.brandId]: on ? [...picks.filter((x) => x !== aci), aci] : picks.filter((x) => x !== aci) }))
      },
      preview: amazonAskText({ message: askMsg, brand: m.name, core, videos: picks.map((a) => tied.find((t) => t.aci === a)).filter((t): t is Tied => !!t) }),
    }
  }
  const askBody = (ms: AmazonMatch[]) => ({ message: askMsg, videos: Object.fromEntries(ms.filter(askFor).map((m) => [m.brandId, picksOf(m)])) })
  const askCount = shown.filter((m) => tiedOf(m).length > 0).length
  function turnAsk(on: boolean) { setUseAsk(on); try { window.localStorage.setItem('mvp.amazonAsk.off', on ? '0' : '1') } catch { /* this visit only */ } }
  async function saveAsk() {
    setAskSaving(true); setAskNote(null)
    try {
      const res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'save_message', message: askMsg }), signal: AbortSignal.timeout(20_000) })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { if (d.missing) setAskKept(false); setAskNote(d.error || `MVP answered ${res.status}, so your Amazon message was not saved.`); return }
      setAskSaved(askMsg.trim()); setAskKept(true); toast.success('Amazon message saved')
    } catch (e) { setAskNote(`Your Amazon message was not saved: ${loadFailWords(e, 20_000)}`) } finally { setAskSaving(false) }
  }

  const actions: Actions = {
    request: async (id) => {
      const m = matches.find((x) => x.brandId === id)
      const viaAmazon = !!m && askFor(m)
      if (!viaAmazon && !hasCore) { toast.error('Write your core message in Find brands first: requests are written from it.'); return }
      await onWrite([id], viaAmazon && m ? askBody([m]) : undefined); await load()
    },
    send: onSend ? async (id) => { await onSend(id); await load() } : undefined,
    sendBlocked, scripts: onScripts, openQueue: onOpenQueue,
  }
  async function writeRequests() {
    const ids = Array.from(picked)
    if (!ids.length) return
    const ask = askBody(matches.filter((m) => picked.has(m.brandId)))
    if (!hasCore && ids.some((id) => !(id in ask.videos))) { toast.error('Write your core message in Find brands first: brands without an Amazon video tied to them get your usual request.'); return }
    setWriting(true)
    try { await onWrite(ids, Object.keys(ask.videos).length ? ask : undefined); setPicked(new Set()); await load() } finally { setWriting(false) }
  }
  const pickedNeedCore = !hasCore && matches.some((m) => picked.has(m.brandId) && !askFor(m))
  const loadToast = (t: VideoLoadReport['toast']) => { if (!t) return; if (t.kind === 'success') toast.success(t.text); else if (t.kind === 'error') toast.error(t.text); else toast(t.text) }
  // Your video list, then (when it stored any) their products, then Match again.
  async function loadVideos(productsOnly = false) {
    if (videoStep) return
    setVideoReport(null)
    try {
      let r: VideoLoadReport | null = null
      if (!productsOnly) {
        setVideoStep('library')
        setVideoStatus('Asking SCOUT to open your Amazon video list.')
        r = await loadAmazonVideoLibrary({ hubUrl, onStatus: setVideoStatus })
        if (gone.current) return
        setVideoReport(r)
        if (r.tone === 'bad' || r.stored.count === 0) { loadToast(r.toast); return }
      }
      if (productsOnly || (r && r.stored.pending > 0)) {
        setVideoStep('products')
        setVideoStatus('Reading which products are in each video.')
        const p = await loadAmazonVideoProducts(setVideoStatus)
        if (gone.current) return
        // Both steps said, the products second.
        r = r ? { ...p, text: `${r.text} ${p.text}`, tone: r.tone === 'good' ? p.tone : r.tone } : p
        setVideoReport(r)
      }
      loadToast(r?.toast ?? null)
    } catch (e) {
      if (!gone.current) setVideoReport({ text: `Loading your Amazon videos stopped: ${e instanceof Error ? e.message : String(e)}. What was stored is kept; press again to carry on.`, tone: 'bad', toast: null, sample: null, wrongPage: false, stored: { count: 0, pending: 0 } })
    } finally {
      if (!gone.current) { setVideoStep(null); setVideoStatus(null); void load() }
    }
  }
  const lib = data?.library ?? null
  const onPick = (id: string) => (on: boolean) => setPicked((p) => { const n = new Set(p); if (on) n.add(id); else n.delete(id); return n })

  return (
    <section className="rounded-2xl border p-4 sm:p-5 mb-4" style={{ borderColor: 'var(--border-2)', background: 'var(--surface)' }} aria-label="Match my Amazon">
      <div className="flex flex-wrap items-start gap-3 mb-4">
        <span className="w-9 h-9 shrink-0 rounded-xl inline-flex items-center justify-center" style={{ background: 'rgb(var(--brand-rgb) / 0.12)', color: ACCENT }}><ShoppingBag size={18} /></span>
        <div className="min-w-[14rem] flex-1">
          <h2 className="text-[17px] font-extrabold leading-tight">Match my Amazon</h2>
          <p className="text-[13px] mt-0.5 max-w-[68ch]" style={{ color: 'var(--text-2)' }}>The TRYBE brands you already filmed for Amazon. MVP takes every product in your Amazon videos, which SCOUT loads from your own Amazon account, and finds each TRYBE brand among them: by Amazon&rsquo;s Creator Connections list, the brand Amazon lists the product under, or the product&rsquo;s name. Matching reads nothing from Amazon and sends nothing.</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="text-[12.5px] inline-flex items-center gap-1 underline disabled:opacity-60" style={soft}>
          {loading ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Match again
        </button>
      </div>

      {loadError && <p className="text-[13px] mb-3" style={{ color: RED }}>{loadError}</p>}
      {loading && !data && <p className="text-[13px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={13} className="animate-spin" /> Matching your Amazon videos to every brand on TRYBE...</p>}

      {lib && (
        <div className="rounded-xl border p-3.5 mb-4" style={{ borderColor: 'var(--border)' }}>
          {lib.videos === 0 ? (
            <p className="text-[13px]" style={{ color: AMBER }}>MVP holds none of your Amazon videos yet, so there is nothing to match. Press Load my Amazon videos: SCOUT reads your video list in your Amazon account in this Chrome, then which products are in each video, and MVP matches them. Nothing is posted or changed on Amazon.</p>
          ) : (
            <>
              <p className="text-[13.5px]"><span className="font-semibold tabular-nums">{plural(lib.videos, 'Amazon video')}</span> held by MVP, <span className="tabular-nums">{lib.productsRead.toLocaleString()}</span> with their products read: <span className="font-semibold tabular-nums">{plural(lib.products, 'product')}</span> checked against <span className="tabular-nums">{lib.brandsChecked.toLocaleString()}</span> brands on TRYBE.</p>
              <p className="text-[12px] mt-1" style={soft}>{lib.lastLoadedAt ? `Videos last loaded ${day(lib.lastLoadedAt)}. ` : ''}Amazon&rsquo;s brand known for {lib.amazonBrands.toLocaleString()} of the products, and {lib.ccProducts.toLocaleString()} in a Creator Connections campaign{(lib.ccLeft ?? 0) > 0 ? ` of the ${(lib.ccRead ?? 0).toLocaleString()} looked up there so far` : ''}.</p>
              {(lib.ccLeft ?? 0) > 0 && lib.ccKept && (carrying || (loading && !stalled)) && (
                <p className="text-[12.5px] mt-1.5 inline-flex items-center gap-1.5" style={{ color: 'var(--text-2)' }} role="status"><Loader2 size={12} className="animate-spin shrink-0" /> Reading the rest of Creator Connections: {(lib.ccRead ?? 0).toLocaleString()} of {plural(lib.products, 'product')} looked up. MVP keeps each part and carries on by itself, so more matches can turn sure.</p>
              )}
              {(lib.ccLeft ?? 0) > 0 && lib.ccKept && stalled && !carrying && !loading && (
                <p className="text-[12.5px] mt-1.5" style={{ color: AMBER }} role="status">Creator Connections stopped at {(lib.ccRead ?? 0).toLocaleString()} of {plural(lib.products, 'product')}: the last read added none. {plural(lib.ccLeft ?? 0, 'product')} not looked up there yet can still turn sure. Press Match again to carry on.</p>
              )}
              {lib.ccLeft === 0 && (lib.ccRead ?? 0) > 0 && <p className="text-[12px] mt-1" style={soft}>All {plural(lib.products, 'product')} looked up in Creator Connections.</p>}
              {lib.productsWaiting > 0 && <p className="text-[12.5px] mt-1.5" style={{ color: AMBER }}>The products of {plural(lib.productsWaiting, 'video')} are not read yet, so brands in them cannot match yet. Press Read their products below.</p>}
            </>
          )}
          <VideoLoad lib={lib} step={videoStep} status={videoStatus} report={videoReport} hubUrl={hubUrl} setHubUrl={setHubUrl} onLoad={() => void loadVideos()} onProducts={() => void loadVideos(true)} />
          {(data?.notes || []).map((n) => <p key={n} className="text-[12.5px] mt-1.5" style={{ color: AMBER }}>{n}</p>)}
          {typeof data?.tookMs === 'number' && <p className="text-[11.5px] mt-1.5 tabular-nums" style={soft}>Read in {secs(data.tookMs)}{data.took ? `: ${Object.entries(data.took).filter(([k]) => STEP_WORDS[k]).map(([k, ms]) => `${STEP_WORDS[k]} ${secs(ms)}`).join(', ')}` : ''}.</p>}
        </div>
      )}

      {lib && lib.videos > 0 && (
        <div className="rounded-xl border p-3.5 mb-4" style={{ borderColor: 'var(--border)' }} aria-label="Your Amazon request">
          <div className="flex flex-wrap items-center gap-2">
            <Handshake size={15} style={{ color: ACCENT }} />
            <h3 className="text-[14.5px] font-bold">Your Amazon request</h3>
            <span className="text-[12px] tabular-nums" style={soft}>{askCount} of the {plural(shown.length, 'brand')} here can get it</span>
            <span className="flex-1" />
            <label className="inline-flex items-center gap-1.5 text-[12.5px] cursor-pointer" style={{ color: 'var(--text-2)' }}>
              <input type="checkbox" className="accent-[#7C3AED]" checked={useAsk} onChange={(e) => turnAsk(e.target.checked)} /> Use it for Request partnership
            </label>
          </div>
          <p className="text-[12.5px] mt-1 max-w-[80ch]" style={{ color: 'var(--text-2)' }}>
            For a brand Amazon ties to your videos (a sure match with a public Amazon video), Request partnership writes this message instead of your usual one. {'{brand}'} becomes the brand&rsquo;s name, and the videos ticked on its card go at the end, each with its Amazon link. Each card starts with your most watched video ticked. Every other brand gets your usual message. Nothing is sent until you send it from Ready to send.
          </p>
          {useAsk && (
            <>
              <textarea value={askMsg} onChange={(e) => setAskMsg(e.target.value)} rows={4} maxLength={AMAZON_ASK_MAX} aria-label="Your Amazon message"
                className="mt-2 w-full rounded-lg border p-2.5 text-[13px] leading-relaxed" style={{ borderColor: 'var(--border-2)', background: 'var(--surface)', color: 'var(--text)' }} />
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <button type="button" onClick={() => void saveAsk()} disabled={askSaving || !askMsg.trim() || askMsg.trim() === (askSaved ?? '')}
                  className="rounded-lg px-3 py-1.5 text-[12.5px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50" style={{ background: ACCENT, color: '#fff' }}>
                  {askSaving ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Save message
                </button>
                <button type="button" onClick={() => setAskMsg(amazonAskDefault(core))} className="text-[12.5px] underline" style={soft}>Start from MVP&rsquo;s words</button>
                <span className="text-[12px]" role="status" style={{ color: askKept === false ? AMBER : 'var(--text-3)' }}>
                  {askKept === false ? 'MVP cannot keep it until migration 500 is in Supabase. Requests still use the words in the box.'
                    : !askMsg.trim() ? 'Write a message first: with none, every brand gets your usual message.'
                      : askSaved == null ? 'These are MVP\u2019s starting words: change them and press Save message.'
                        : askMsg.trim() === askSaved ? 'Saved.' : 'Changed, not saved yet. Requests use the words in the box.'}
                </span>
              </div>
              {askNote && <p className="text-[12.5px] mt-1.5" style={{ color: RED }}>{askNote}</p>}
            </>
          )}
        </div>
      )}

      {lib && lib.videos > 0 && (
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <h3 className="text-[15px] font-bold">TRYBE brands you filmed for Amazon</h3>
            <span className="text-[12px] rounded-full px-2 py-0.5 font-semibold bg-[rgba(13,148,136,0.14)] text-[#0F766E] dark:text-[#2DD4BF]">{shown.length}</span>
            {data && shown.length > 0 && <span className="text-[12px]" style={soft}>{data.counts.sure} sure, {data.counts.likely} likely</span>}
            <span className="flex-1" />
            {pickable.length > 0 && (
              <button type="button" onClick={() => setPicked(picked.size ? new Set() : new Set(pickable.map((m) => m.brandId)))} className="text-[12.5px] font-semibold underline" style={{ color: ACCENT }}>{picked.size ? 'Clear picks' : `Pick all ${pickable.length} not asked yet`}</button>
            )}
            <button type="button" onClick={() => void writeRequests()} disabled={!picked.size || writing || pickedNeedCore} title={pickedNeedCore ? 'Write your core message in Find brands first: brands without an Amazon video tied to them get your usual request.' : undefined}
              className="rounded-lg px-3.5 py-1.5 text-[13px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50" style={{ background: ACCENT, color: '#fff' }}>
              {writing ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Write requests{picked.size ? ` to ${picked.size}` : ''}
            </button>
          </div>
          {pickedNeedCore && <p className="text-[12.5px] mb-2" style={{ color: AMBER }}>Write your core message in Find brands first: brands without an Amazon video tied to them get your usual request, written from it.</p>}
          {shown.length === 0 ? (
            <p className="text-[13px] rounded-lg px-3 py-2.5" style={{ background: 'var(--surface-2)', color: 'var(--text-2)' }}>
              None of the {plural(lib.products, 'product')} in your Amazon videos is a TRYBE brand&rsquo;s, by Creator Connections, the brand Amazon lists it under, or its name.{lib.productsWaiting > 0 ? ' Videos whose products are not read yet were not checked.' : ''}{maybes.length ? ' The possible matches below need a look.' : ''}
            </p>
          ) : (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
              {shown.map((m) => <AmazonCard key={m.brandId} m={m} videos={data?.videos ?? {}} brand={data?.brands?.[m.brandId]} picked={picked.has(m.brandId)} onPick={onPick(m.brandId)} scoutOpens={scoutOpens} actions={actions} ask={askOf(m)} askOn={useAsk && !!askMsg.trim()} />)}
            </div>
          )}
          {maybes.length > 0 && (
            <div className="mt-4">
              <button type="button" onClick={() => setShowMaybe((v) => !v)} className="text-[12.5px] font-semibold underline" style={soft}>
                {showMaybe ? 'Hide' : 'Show'} {maybes.length} possible {maybes.length === 1 ? 'match' : 'matches'}: brands named after an everyday word, matched by the product&rsquo;s name only, so check the product
              </button>
              {showMaybe && (
                <div className="grid grid-cols-[minmax(0,1fr)] gap-3 mt-3">
                  {maybes.map((m) => <AmazonCard key={m.brandId} m={m} videos={data?.videos ?? {}} brand={data?.brands?.[m.brandId]} picked={picked.has(m.brandId)} onPick={onPick(m.brandId)} scoutOpens={scoutOpens} actions={actions} ask={askOf(m)} askOn={useAsk && !!askMsg.trim()} />)}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {data && data.storefront.length > 0 && (
        <div className="mt-5">
          <button type="button" onClick={() => setShowStore((v) => !v)} className="text-[12.5px] font-semibold underline inline-flex items-center gap-1.5" style={{ color: 'var(--text-2)' }}>
            <Store size={12} /> {showStore ? 'Hide' : 'Show'} {plural(data.storefront.length, 'more TRYBE brand')} in your Amazon storefront that none of your videos shows
          </button>
          {showStore && (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {data.storefront.map((s) => (
                <li key={s.brandId} className="rounded-full border px-2.5 py-1 text-[12.5px] inline-flex items-center gap-1.5" style={{ borderColor: 'var(--border)' }}>
                  <BrandName id={s.brandId} name={s.name} className="font-semibold" />
                  <span style={soft}>{plural(s.products, 'product')} in your storefront</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

// WHAT IT IS ON TRYBE (Seb, 2026-12-19: "more info from each brand matched..
// especially number of creators and type of payment structure.. ad spend,
// gmv"). Its pay terms as chips, green for a % of sales, red for a % of ad
// spend, amber for a retainer, then creators, payouts, videos, Meta ads, Top
// 100 and rating. What TRYBE did not give says so (lib/amazon-match-facts).
const PAY_CHIP: Record<string, string> = {
  gmv: 'bg-[rgba(22,163,74,0.14)] text-[#15803D] dark:text-[#4ADE80]',
  adSpend: 'bg-[rgba(220,38,38,0.12)] text-[#B91C1C] dark:text-[#F87171]',
  retainer: 'bg-[rgba(245,158,11,0.18)] text-[#92400E] dark:text-[#FBBF24]',
}
const PAY_TITLE: Record<string, string> = {
  gmv: 'A share of the sales your videos make (GMV).',
  adSpend: 'A share of what the brand spends running your videos as ads: it earns only while the brand runs them.',
  retainer: 'A retainer set in its TRYBE pay terms.',
  flat: 'A flat fee for each video it approves.',
}
function TrybeFacts({ f }: { f: AmazonBrandFacts | null }) {
  if (!f) return <p className="text-[12px] mt-1" style={soft}>Its TRYBE pay, creators and payouts were not read just now.</p>
  const fact = 'inline-flex items-center gap-1 whitespace-nowrap'
  const strong = { color: 'var(--text)' }
  const metaDay = day(f.metaAt)
  return (
    <div className="mt-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {f.pay.length ? f.pay.map((p, i) => (
          <span key={`${p.kind}-${i}`} title={`${PAY_TITLE[p.kind] ?? 'Its pay on TRYBE.'} TRYBE says: \u201C${p.text}\u201D`}
            className={`text-[11.5px] font-semibold rounded-full px-2 py-0.5 cursor-help ${PAY_CHIP[p.kind] ?? 'bg-[color:var(--surface-2)] text-[color:var(--text)]'}`}>{p.words}</span>
        )) : <span className="text-[11.5px] rounded-full px-2 py-0.5" style={{ background: 'var(--surface-2)', color: 'var(--text-3)' }}>Pay not shown on TRYBE</span>}
        {f.retainer && !f.pay.some((p) => p.kind === 'retainer') && (
          <span title={f.retainer.says} className="text-[11.5px] font-semibold rounded-full px-2 py-0.5 cursor-help" style={{ border: '1.5px solid #F59E0B', color: 'var(--text)' }}>Retainer mentioned</span>
        )}
        {f.countedBy && <span title={`${COUNTED_BY_WORDS[f.countedBy].says} ${COUNTED_BY_FROM}`} className="text-[11.5px] rounded-full px-2 py-0.5 cursor-help" style={{ background: 'var(--surface-2)', color: f.countedBy === 'platform' ? '#0E7490' : 'var(--text-2)' }}>{COUNTED_BY_WORDS[f.countedBy].chip}</span>}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3.5 gap-y-0.5 text-[12px] tabular-nums" style={soft}>
        <span className={fact} title="Creators working with it, as TRYBE says."><Users size={11} />{f.creators != null ? <><span className="font-semibold" style={strong}>{f.creators.toLocaleString()}</span> {f.creators === 1 ? 'creator' : 'creators'}</> : 'Creators not shown'}</span>
        <span className={fact} title="What its creators have earned with it on TRYBE, as TRYBE says it."><Wallet size={11} />{f.earned ? <>Paid out <span className="font-semibold" style={strong}>{f.earned}</span></> : f.earnedNew ? 'New on TRYBE, no payouts shown yet' : 'Payouts not shown'}</span>
        {f.videosApproved != null && <span className={fact} title="Videos it approved on TRYBE."><Film size={11} /><span className="font-semibold" style={strong}>{f.videosApproved.toLocaleString()}</span> videos approved{f.videos30d != null ? `, ${f.videos30d.toLocaleString()} in 30 days` : ''}</span>}
        <span className={fact} title={f.metaState === 'unclear' ? 'MVP counted ads, but not on its own Facebook Page or mostly other advertisers\u2019, so the count is not used.' : 'Ads running on Meta for this brand, as SCOUT counted them in Meta\u2019s Ad Library.'}><Megaphone size={11} />
          {f.metaState === 'counted' ? <><span className="font-semibold" style={strong}>{(f.metaAds ?? 0).toLocaleString()}</span> Meta ads{metaDay ? ` (${metaDay})` : ''}</>
            : f.metaState === 'old' ? <>{(f.metaAds ?? 0).toLocaleString()} Meta ads when counted{metaDay ? ` ${metaDay}` : ''}</>
              : f.metaState === 'unclear' ? 'Meta ads unclear' : 'Meta ads not counted'}
        </span>
        {(f.top100 ?? 0) > 0 && <span className={fact} title="Its videos in TRYBE&rsquo;s Top 100 when MVP last read it."><Trophy size={11} style={{ color: '#F59E0B' }} /><span className="font-semibold" style={strong}>{f.top100}</span> in Top 100</span>}
        {f.rating && <span className={fact} title="TRYBE&rsquo;s rating from creators&rsquo; reviews."><Star size={11} /><span className="font-semibold" style={strong}>{f.rating.stars}</span>{f.rating.reviews != null ? ` (${plural(f.rating.reviews, 'review')})` : ''}</span>}
      </div>
    </div>
  )
}

function AmazonCard({ m, videos, brand, picked, onPick, scoutOpens, actions, ask = null, askOn = false }: { ask?: CardAsk | null; askOn?: boolean; m: AmazonMatch; videos: Record<string, Video>; brand?: { website: string | null; requested: string | null; facts?: AmazonBrandFacts | null }; picked: boolean; onPick: (on: boolean) => void; scoutOpens: boolean; actions: Actions }) {
  const [busy, setBusy] = useState<'request' | 'send' | null>(null)
  const [preview, setPreview] = useState(false)
  const status = brand?.requested ?? null
  const asked = status ? ASKED[status] || 'On your TRYBE list' : null
  const gone = !!status && GONE.has(status)
  const drafted = status === 'drafted'
  const run = async (kind: 'request' | 'send', fn: () => Promise<void>) => { setBusy(kind); try { await fn() } finally { setBusy(null) } }
  const btn = 'rounded-lg px-3 py-1.5 text-[12.5px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50'
  const products = m.products.slice(0, 4)
  // The request names a video only for a sure match, from a product Amazon itself ties to the brand (lib/amazon-filmed).
  const namesVideo = m.sureness === 'sure' && m.products.some((p) => (p.how === 'cc' || p.how === 'brand') && p.acis.some((a) => videos[a]?.url))
  return (
    <div className="min-w-0 rounded-xl border p-3 sm:p-3.5 flex items-start gap-2.5 sm:gap-3" style={{ borderColor: picked ? ACCENT : 'var(--border)' }}>
      <input type="checkbox" className="mt-3 accent-[#7C3AED]" checked={picked} disabled={!!asked} onChange={(e) => onPick(e.target.checked)} aria-label={`Pick ${m.name}`} />
      <BrandMark name={m.name} website={brand?.website ?? null} />
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <BrandName id={m.brandId} name={m.name} className="text-[15px] font-semibold" />
          <span className={`text-[11.5px] font-bold rounded-full px-2 py-0.5 cursor-help ${SURE_CLS[m.sureness]}`} title={AMAZON_SURENESS_WORDS[m.sureness].says}>{AMAZON_SURENESS_WORDS[m.sureness].label}</span>
          <span className="text-[12px]" style={soft}>{plural(m.videos, 'Amazon video')}, {plural(m.products.length, 'product')}</span>
          {asked && <span className="text-[11px] font-semibold rounded-full px-2 py-0.5" style={{ background: 'var(--surface-2)', color: 'var(--text-2)' }}>{asked}</span>}
          <TrybeLink brandId={m.brandId} name={m.name} scout={scoutOpens} />
        </div>
        <TrybeFacts f={brand?.facts ?? null} />
        <ul className="mt-1.5 space-y-0.5">
          {m.how.map((h) => {
            const Icon = HOW_ICON[h.kind]
            return <li key={h.kind} className="text-[12.5px] flex items-start gap-1.5" style={{ color: 'var(--text-2)' }}><Icon size={12} className="mt-[3px] shrink-0" style={soft} /><span>{h.text}</span></li>
          })}
        </ul>
        <ul className="mt-2 space-y-1.5">
          {products.map((p) => (
            <li key={p.asin} className="text-[12.5px] rounded-lg px-2.5 py-1.5" style={{ background: 'var(--surface-2)' }}>
              <span className="block leading-snug [overflow-wrap:anywhere]" style={{ color: 'var(--text)' }}>{shortTitle(p.title, 110) || <>Product {p.asin} <span style={soft}>(MVP holds no name for it)</span></>}</span>
              <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                <a href={`https://www.amazon.com/dp/${p.asin}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline font-semibold" style={{ color: ACCENT }}>See it on Amazon <ExternalLink size={10} /></a>
                {p.acis.slice(0, 3).map((aci, i) => {
                  const v = videos[aci]
                  const when = day(v?.publishedAt ?? null)
                  const label = `${p.acis.length > 1 ? `Video ${i + 1}` : 'Your video'}${when ? `, ${when}` : ''}`
                  return v?.url
                    ? (ask && ask.tied.some((t) => t.aci === aci)
                      ? <span key={aci} className="inline-flex items-center gap-1"><input type="checkbox" className="accent-[#7C3AED]" checked={ask.picks.includes(aci)} onChange={(e) => ask.toggle(aci, e.target.checked)} aria-label={`Link ${label} in your Amazon message`} title="Link this video in your Amazon message" /><a href={v.url} target="_blank" rel="noopener noreferrer" title={v.words || undefined} className="inline-flex items-center gap-1 underline" style={{ color: 'var(--text-2)' }}>Watch on Amazon ({label}){v.views != null && <span className="inline-flex items-center gap-0.5 no-underline" style={soft}><Eye size={10} />{compact(v.views)}</span>}</a></span>
                      : <a key={aci} href={v.url} target="_blank" rel="noopener noreferrer" title={v.words || undefined} className="inline-flex items-center gap-1 underline" style={{ color: 'var(--text-2)' }}>Watch on Amazon ({label}){v.views != null && <span className="inline-flex items-center gap-0.5 no-underline" style={soft}><Eye size={10} />{compact(v.views)}</span>}</a>)
                    : !v
                      ? <span key={aci} style={soft} title="MVP ran out of time before reading this video&rsquo;s Amazon page. Press Match again.">{label}, page not read</span>
                      : <span key={aci} style={soft} title="Amazon does not show this video publicly yet (still processing, or not approved), so there is no link to it.">{label}, not public on Amazon</span>
                })}
                {p.acis.length > 3 && <span style={soft}>and {p.acis.length - 3} more</span>}
              </span>
            </li>
          ))}
          {m.products.length > products.length && <li className="text-[12px]" style={soft}>and {plural(m.products.length - products.length, 'more product')}</li>}
        </ul>
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {!gone && !drafted && (
            <button type="button" onClick={() => void run('request', () => actions.request(m.brandId))} disabled={!!busy} className={btn} style={{ background: ACCENT, color: '#fff' }}
              title={ask ? 'MVP writes your Amazon message with the videos ticked, each with its Amazon link. It waits in Ready to send for you to read or send.' : namesVideo ? 'MVP writes your request from your core message and adds a line with your Amazon video of this brand. It waits in Ready to send for you to read or send.' : m.sureness === 'sure' ? 'MVP writes your request from your core message. It names no video: none of your videos of this brand is public on Amazon yet. It waits in Ready to send for you to read or send.' : 'MVP writes your request from your core message. It names no video, since only the product\u2019s name ties it to this brand. It waits in Ready to send for you to read or send.'}>
              {busy === 'request' ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Request partnership
            </button>
          )}
          {drafted && actions.send && (
            <button type="button" onClick={() => void run('send', () => actions.send!(m.brandId))} disabled={!!busy || !!actions.sendBlocked} title={actions.sendBlocked || 'SCOUT sends it on TRYBE now, under your daily limit.'} className={btn} style={{ background: ACCENT, color: '#fff' }}>
              {busy === 'send' ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Send request now
            </button>
          )}
          {drafted && actions.openQueue && (
            <button type="button" onClick={actions.openQueue} className="text-[12.5px] font-semibold underline" style={{ color: ACCENT }}>Read it first in Ready to send</button>
          )}
          {actions.scripts && (
            <button type="button" onClick={() => actions.scripts!(m.brandId, m.name, m.products[0]?.title ? shortTitle(m.products[0].title, 80) : null)} className={`${btn} border`} style={{ borderColor: 'var(--border-2)', color: 'var(--text)' }}
              title="Brand scripts for this brand from its TRYBE brief. Before it accepts you, write them from its product in Video Scripts.">
              <Clapperboard size={13} /> Write scripts
            </button>
          )}
          {drafted && actions.sendBlocked && <span className="text-[12px]" style={{ color: AMBER }}>{actions.sendBlocked}</span>}
        </div>
        {/* WHAT REQUEST PARTNERSHIP WRITES HERE (lib/amazon-request): the Amazon message and the videos it links, or why this brand gets the usual one. */}
        {!gone && !drafted && ask && (
          <div className="mt-2 text-[12px]" style={soft}>
            <span>Request partnership writes your Amazon message with {ask.picks.length === 1 ? 'this video' : `these ${ask.picks.length} videos`} linked: </span>
            {ask.picks.map((a, i) => { const t = ask.tied.find((x) => x.aci === a); return t ? <span key={a} style={{ color: 'var(--text-2)' }}>{i ? ', ' : ''}{productWords(t.product, m.name) || 'your video'}{t.views != null ? ` (${compact(t.views)} views)` : ''}</span> : null })}
            <span>. {ask.tied.length > 1 ? `Tick up to ${AMAZON_ASK_MAX_VIDEOS} beside the videos above. ` : ''}</span>
            <button type="button" onClick={() => setPreview((v) => !v)} className="underline font-semibold" style={{ color: ACCENT }}>{preview ? 'Hide the message' : 'Preview the message'}</button>
            {preview && <p className="mt-1.5 whitespace-pre-wrap rounded-lg p-2.5 text-[12.5px] leading-relaxed [overflow-wrap:anywhere]" style={{ background: 'var(--surface-2)', color: 'var(--text)' }}>{ask.preview}</p>}
          </div>
        )}
        {!gone && !drafted && !ask && askOn && (
          <p className="mt-2 text-[12px]" style={soft}>{m.sureness === 'sure' ? 'Gets your usual request: none of your videos of its products is public on Amazon, so there is nothing to link.' : 'Gets your usual request: it matched by its product\u2019s name, and Amazon does not tie the product to it, so MVP does not say you filmed for it.'}</p>
        )}
      </div>
    </div>
  )
}
