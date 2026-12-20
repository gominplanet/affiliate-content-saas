'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// AD WATCH, in TRYBE's Track (lib/ad-watch; Seb, 2026-12-14). Scan my ads:
//   1. your Trybe video IDs, read from your TRYBE through SCOUT;
//   2. the brands you sent videos to, and their Meta pages;
//   3. each brand due (at most once a day), read by SCOUT from Meta's public
//      Ad Library in this browser: its page, then a search for its name;
//   4. what was read, saved per brand, with a line that says what happened.
// Then: what needs you, by brand, every ad (grouped by Trybe video), the ads
// brands run from their own page, settings, and the .xlsx export.
//
// Nothing runs while this page is closed: SCOUT stops when the page stops
// asking. A scan that did not finish says so, and is never read as "no ads".
//
// TRYBE vs Meta (lib/ad-gap; Seb, 2026-12-15): TRYBE's own count of the live
// ads it tracks per brand (its Analytics, last 30 days) beside what Meta shows.
//
// Paid link check (TrybePaidLink, lib/paid-link; Seb, 2026-12-15): per video,
// whether TRYBE's own clicks and earnings show orders coming through your
// Trybe link, the brands to check, and the note TRYBE support asked for.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Radar, Download, ExternalLink, AlertTriangle, Check, X, Settings2, Square, Info } from 'lucide-react'
import { toast } from 'sonner'
import { requestTrybeApi, adWatchScanBrand, type AdWatchProgress, type AdWatchBrandResult } from '@/lib/extension-frame'
import { pictureMatches, pictureLine, cleanPicReport } from '@/lib/ad-picture'
import { readBrandStats } from '@/lib/trybe-mybrands'
import { adGaps, gapAlerts, trybeReadOf, trybeRank, trybeWords, TRYBE_GAP_DAYS, TRYBE_LIST_MAX, type AdGap, type TrybeRead } from '@/lib/ad-gap'
import { readAds } from './useTrybeAds'
import TrybePaidLink, { type PageLink } from './TrybePaidLink'
import { myVideosOf, submissionsIn, submissionIdOf, submissionShape, pageStep, TRYBE_PAGE, TRYBE_PAGES_MAX, adLibraryAdUrl, landingPage, withoutTrybeId, slimCards, scanNote, emptyScanLine, heldBack, scoutWhyWords, idCheckLine, nothingFoundLine, normName, pictureInputs, type AdWatchView, type BrandSummary, type ShownAd, type MyVideo, type AdCardIn } from '@/lib/ad-watch'

const PURPLE = 'var(--accent)'
const GREEN = '#16A34A'
const AMBER = '#B45309'
const RED = '#DC2626'
const soft = { color: 'var(--text-2)' }

type BrandInfo = { brandKey: string; brandId: string | null; name: string; pageIds: string[]; foundPageId?: string | null; lastScannedAt: string | null; paysOnSpend: boolean; notConnected: boolean; read: number; expected: number | null; complete: boolean }
type State = { metaNames: string[]; lastScannedAt: string | null; view: AdWatchView; brands: BrandInfo[]; videos: number }
type Target = { brandKey: string; brandId: string | null; name: string; pageIds: string[]; findPage: boolean; lastScannedAt: string | null; due: boolean; nextAt: string | null }
/** One of the member's TRYBE thumbnails at a brand (the route's 'thumbs' action). */
type Thumb = { sid: string; url: string; product: string | null }
type Pane = 'alerts' | 'paid' | 'gap' | 'brands' | 'ads' | 'brandpage' | 'settings'

const PHASE: Record<string, string> = { starting: 'starting', 'finding-page': 'finding its Meta page', page: 'reading its page', search: 'searching its name', pictures: 'comparing its ads’ pictures with your videos', done: 'saving' }
const n = (x: number) => x.toLocaleString('en-US')
// Between brands: 20 to 40 seconds (BRAND_GAP_MS plus up to as much again).
const BRAND_GAP_MS = 20_000
const dateWords = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never')

async function api<T>(body: Record<string, unknown>, ms = 60_000): Promise<{ ok: boolean; data: T | null; error: string | null }> {
  try {
    const r = await fetch('/api/ad-watch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) })
    const d = await r.json().catch(() => ({})) as T & { error?: string }
    return { ok: r.ok, data: r.ok ? d : null, error: r.ok ? null : (d?.error || `MVP answered ${r.status}`) }
  } catch (e) {
    return { ok: false, data: null, error: e instanceof Error && e.name === 'TimeoutError' ? 'MVP did not answer in time' : 'MVP could not be reached' }
  }
}

/** One brand's scan to MVP: only what MVP uses (lib/ad-watch slimCards),
 *  gzipped, and tried again twice when the connection drops (Kings Loot's
 *  2,398 cards once never arrived). A refusal from MVP is not tried again. */
async function sendScan<T>(body: Record<string, unknown>): Promise<{ ok: boolean; data: T | null; error: string | null }> {
  const json = JSON.stringify(body)
  let payload: BodyInit = json
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  try {
    if (typeof CompressionStream !== 'undefined') {
      payload = await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()
      headers['X-Body-Encoding'] = 'gzip'
    }
  } catch { payload = json; delete headers['X-Body-Encoding'] }
  let last = 'MVP could not be reached'
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, attempt * 5000))
    try {
      const r = await fetch('/api/ad-watch', { method: 'POST', headers, body: payload, signal: AbortSignal.timeout(90_000) })
      const d = await r.json().catch(() => ({})) as T & { error?: string }
      if (r.ok) return { ok: true, data: d, error: null }
      return { ok: false, data: null, error: d?.error || `MVP answered ${r.status}` }
    } catch (e) {
      last = e instanceof Error && e.name === 'TimeoutError' ? 'MVP did not answer in time' : 'MVP could not be reached'
    }
  }
  return { ok: false, data: null, error: `${last}, three times` }
}

export default function TrybeAdWatch({ attribution = false }: { /** Sales tracking is open (labs-preview attribution_check): alerts open the brand's question there. */ attribution?: boolean } = {}) {
  const [state, setState] = useState<State | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  // THE ANSWER FIRST (Seb, 2026-12-15: "I don't know what I'm supposed to be seeing"):
  // Paid link check needs no scan and answers "are my ads paying me".
  const [pane, setPane] = useState<Pane>('paid')
  // The scan's step by step lines, folded: the step running now and the last line show.
  const [showLog, setShowLog] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [lines, setLines] = useState<Array<{ text: string; tone: 'ok' | 'warn' | 'bad' | 'info' }>>([])
  const [now, setNow] = useState<{ brand: string; i: number; of: number; p: AdWatchProgress | null; waitS?: number } | null>(null)
  const stopRef = useRef(false)
  const [brandFilter, setBrandFilter] = useState<string>('all')
  // TRYBE's live ads per brand: read once (kept five minutes), or why not.
  const [trybe, setTrybe] = useState<{ read: TrybeRead | null; why: string | null; loading: boolean }>({ read: null, why: null, loading: true })
  const readTrybeAds = useCallback(async (fresh = false): Promise<TrybeRead | null> => {
    setTrybe((t) => ({ ...t, loading: true }))
    const r = await readAds('30d', fresh).catch(() => ({ read: null, problem: { kind: 'failed' as const, text: 'SCOUT did not answer.' } }))
    const got = trybeReadOf(r.read, r.problem?.text ?? null)
    setTrybe({ ...got, loading: false })
    return got.read
  }, [])
  useEffect(() => { void readTrybeAds() }, [readTrybeAds])

  const load = useCallback(async () => {
    const r = await fetch('/api/ad-watch', { signal: AbortSignal.timeout(30_000) }).catch(() => null)
    const d = r ? await r.json().catch(() => null) : null
    if (!r || !r.ok) { setLoadError(d?.error || 'Could not read Ad Watch just now.'); return }
    setLoadError(null)
    setState(d as State)
  }, [])
  useEffect(() => { void load() }, [load])

  const say = (text: string, tone: 'ok' | 'warn' | 'bad' | 'info' = 'info') => setLines((l) => [...l, { text, tone }])

  /** The Trybe links the Paid link check read from videos' own TRYBE pages:
   *  kept as those videos' real IDs, then the view is read again. */
  const keepPageLinks = async (links: PageLink[]) => {
    const saved = await api<{ saved: number }>({ action: 'videos', videos: links.map((l) => ({ ...l, from: 'link' })) })
    if (!saved.ok) toast.error(`The Trybe links read from TRYBE were not saved: ${saved.error}`)
    else await load()
  }

  /** Your Trybe video IDs and the brands you sent videos to, read from TRYBE through SCOUT. */
  const readTrybe = async (live: TrybeRead | null): Promise<Array<{ brandId: string; name: string }> | null> => {
    say('Reading your brands and video IDs from TRYBE…')
    const stats = await requestTrybeApi('GET', '/backend/api/creator/v2/brands/stats?period=all')
    if (!stats.ok) { say(`Could not read your brands from TRYBE: ${stats.error || `TRYBE answered ${stats.status}`}. Open TRYBE in this browser, sign in, then press Scan again.`, 'bad'); return null }
    const brands = readBrandStats(stats.json).filter((b) => (b.submitted ?? 0) > 0 || (b.approved ?? 0) > 0)
    if (!brands.length) { say('TRYBE lists no brands you sent videos to, so there is nothing to watch yet.', 'warn'); return [] }
    const videos: MyVideo[] = []
    const lists: Array<{ brandId: string; name: string; listed: number; complete: boolean }> = []
    let notRead = 0
    const found = { shape: null as string | null }
    // Every page of each brand's list, 100 videos a page, so a brand with more
    // than 100 of your videos is read whole. Said when it may not be.
    const readBrand = async (b: { id: string; name: string }) => {
      const seen = new Set<string>()
      for (let page = 1; page <= TRYBE_PAGES_MAX; page++) {
        if (stopRef.current) break
        const r = await requestTrybeApi('GET', `/backend/api/creator/v2/brands/${encodeURIComponent(b.id)}/submissions?page=${page}&limit=${TRYBE_PAGE}&period=all`)
        if (!r.ok) { if (page === 1) notRead++; else lists.push({ brandId: b.id, name: b.name, listed: seen.size, complete: false }); return }
        if (page === 1 && !found.shape) found.shape = submissionShape(r.json)
        const rows = submissionsIn(r.json)
        let fresh = 0
        for (const raw of rows) { const id = submissionIdOf(raw); if (id && !seen.has(id)) { seen.add(id); fresh++ } }
        videos.push(...myVideosOf(r.json, { id: b.id, name: b.name }))
        const step = pageStep(rows.length, fresh, page)
        if (step !== 'more') { lists.push({ brandId: b.id, name: b.name, listed: seen.size, complete: step === 'complete' }); return }
      }
      lists.push({ brandId: b.id, name: b.name, listed: seen.size, complete: false })
    }
    for (let i = 0; i < brands.length; i += 4) {
      if (stopRef.current) break
      await Promise.all(brands.slice(i, i + 4).map(readBrand))
    }
    const ids = new Set(videos.map((v) => v.trybeId))
    if (videos.length || lists.length) {
      // 2,000 at a time; the brand lists go with the first.
      for (let i = 0; i < Math.max(videos.length, 1); i += 2000) {
        const saved = await api<{ saved: number; listsSaved: boolean | null }>({ action: 'videos', videos: videos.slice(i, i + 2000), ...(i === 0 ? { lists } : {}) })
        if (!saved.ok) { say(`Your video IDs were read but not saved: ${saved.error}`, 'bad'); break }
        if (i === 0 && saved.data?.listsSaved === false) say('Whether each brand’s list of your videos was whole was not kept (MVP’s database needs an update), so at brands with 100 or more videos an unknown Trybe ID stays amber.', 'warn')
      }
    }
    const fromLinks = videos.some((v) => v.from === 'link')
    const how = fromLinks ? 'from their Trybe links' : videos.some((v) => v.from === 'short-id') ? 'from TRYBE’s short video IDs' : 'from the first 8 characters of each TRYBE video id. TRYBE sent no link itself, so the ads with your name check whether these are the IDs in your links: the line on your IDs says whether they are proven'
    say(ids.size
      ? `Read ${n(ids.size)} of your Trybe video IDs at ${n(brands.length)} brands (${how})${notRead ? `; ${n(notRead)} brands could not be read` : ''}.`
      : `TRYBE gave no video IDs MVP could read at ${n(brands.length)} brands, so ads are found by your name, and their Trybe IDs teach MVP yours.`, ids.size && fromLinks ? 'ok' : ids.size ? 'info' : 'warn')
    // The picture match needs TRYBE's thumbnails: said when there are none.
    if (ids.size && !videos.some((v) => v.thumbnail)) say('TRYBE sent no thumbnails with your videos, so Ad Watch cannot compare the pictures on brands’ own ads with them.', 'warn')
    const cut = lists.filter((l) => !l.complete)
    if (cut.length) say(`At ${cut.length === 1 ? '1 brand' : `${n(cut.length)} brands`} TRYBE’s list of your videos may leave some out (${cut.slice(0, 4).map((l) => `${l.name}, ${n(l.listed)} read`).join('; ')}${cut.length > 4 ? '; and more' : ''}), so a Trybe ID MVP does not know there stays amber, never red.`, 'warn')
    // Where the link lives, when TRYBE sent none MVP could find: the names of
    // the fields TRYBE sends for a video, never what is in them.
    if (ids.size && !fromLinks && found.shape) say(`TRYBE sends these fields for each video, and none held a Trybe link: ${found.shape}.`, 'info')
    // The likeliest to show your ads first, read before Meta tires of this
    // browser: where TRYBE tracks the most live ads, then the most approvals.
    const rank = (b: { id: string; name: string }) => trybeRank(live, { brandId: b.id, name: b.name })
    return brands.slice().sort((a, b) => rank(b) - rank(a) || (b.approved ?? 0) - (a.approved ?? 0) || (b.submitted ?? 0) - (a.submitted ?? 0)).map((b) => ({ brandId: b.id, name: b.name }))
  }

  /** The brand's own ads whose picture is one of the member's videos (lib/ad-picture):
   *  their Trybe IDs kept as the member's before the scan is saved, so the save keeps
   *  those ads as theirs. Hands back the line to say, or null when nothing was compared. */
  const keepPictures = async (t: Target, res: AdWatchBrandResult, cards: AdCardIn[], thumbs: Thumb[]) => {
    const report = cleanPicReport(res.pictures)
    if (!report) return null
    const inputs = pictureInputs(res.pictures, cards, state?.metaNames ?? [])
    const result = inputs.ads.length && inputs.videos.length ? pictureMatches(inputs.ads, inputs.videos) : null
    let saved: number | null = null
    let saveError: string | null = null
    if (result?.matches.length) {
      const bySid = new Map(thumbs.map((x) => [x.sid, x]))
      const r = await api<{ saved: number }>({ action: 'videos', videos: result.matches.map((m) => ({ trybeId: m.trybeId, from: 'picture', submissionId: m.submissionId, brandId: t.brandId, brandName: t.name, product: bySid.get(m.submissionId)?.product ?? null, thumbnail: bySid.get(m.submissionId)?.url ?? null })) })
      if (r.ok) saved = r.data?.saved ?? 0
      else saveError = r.error
    }
    return pictureLine(t.name, { report, result, thumbsKnown: thumbs.length, saved, saveError })
  }

  const scanTargets = async (targets: Target[], live: TrybeRead | null) => {
    // Where TRYBE tracks live ads first, then a brand whose Meta page is known
    // (read directly): the surest answers come before any stop for held back
    // results. Otherwise the order they came in.
    const first = (t: Target) => (trybeRank(live, t) > 0 ? 2 : 0) + (t.pageIds.length > 0 ? 1 : 0)
    const due = targets.filter((t) => t.due).sort((a, b) => first(b) - first(a))
    const later = targets.filter((t) => !t.due)
    if (later.length) say(`${n(later.length)} brands were read in the last day and are left until tomorrow${later.length <= 4 ? ` (${later.map((t) => t.name).join(', ')})` : ''}.`, 'info')
    if (!due.length) { say('No brand is due a scan right now.', 'info'); return }
    let heldInRow = 0
    let toldOld = false
    for (let i = 0; i < due.length; i++) {
      if (stopRef.current) { say(`Stopped before ${due[i].name}. ${n(due.length - i)} brands were not read.`, 'warn'); break }
      const t = due[i]
      // SLOWLY (the spec's word): 20 to 40 seconds between brands, so Meta is
      // never asked for brand after brand without a break.
      if (i > 0) {
        const wait = BRAND_GAP_MS + Math.floor(Math.random() * BRAND_GAP_MS)
        setNow({ brand: t.name, i: i + 1, of: due.length, p: null, waitS: Math.round(wait / 1000) })
        for (const until = Date.now() + wait; Date.now() < until && !stopRef.current;) await new Promise((r) => setTimeout(r, 500))
        if (stopRef.current) { say(`Stopped before ${t.name}. ${n(due.length - i)} brands were not read.`, 'warn'); break }
      }
      setNow({ brand: t.name, i: i + 1, of: due.length, p: null })
      // Your TRYBE thumbnails here, for SCOUT to compare with the brand's own ads' pictures.
      const th = await api<{ thumbs: Thumb[] }>({ action: 'thumbs', brandId: t.brandId, name: t.name })
      const thumbs = th.ok ? th.data?.thumbs ?? [] : []
      const res = await adWatchScanBrand({ name: t.name, pageIds: t.pageIds, findPage: t.findPage, pictures: thumbs.map((x) => ({ sid: x.sid, url: x.url })) }, (p) => setNow({ brand: t.name, i: i + 1, of: due.length, p }), () => stopRef.current)
      if (thumbs.length && res.picturesReady === false && !toldOld) {
        toldOld = true
        say(`SCOUT ${res.scoutVersion || 'in this browser'} does not compare pictures yet, so brands’ own ads are not matched to your videos by picture. SCOUT 1.74.0 does; Chrome updates SCOUT by itself.`, 'info')
      }
      // Meta stopped this browser: the whole scan ends, nothing is worked
      // around. The ads read before it are kept, as an incomplete scan.
      const blocked = res.error === 'meta-blocked'
      const blockedLine = `${scoutWhyWords('meta-blocked')}, so Ad Watch stopped at ${t.name}. ${n(due.length - i - 1)} brands were not read; scan again tomorrow.`
      if (!res.cards.length && blocked) { say(`${t.name}: not read. ${blockedLine}`, 'bad'); break }
      // No ads at a brand read with ads before ("No ads match", or nothing at
      // all): Meta may be holding results back from this browser. Twice in a
      // row ends the scan, so SCOUT does not keep asking (Seb, 2026-12-15:
      // NOBL, Gamblin' Golf and BRYN).
      const readBefore = state?.brands.find((b) => b.brandKey === t.brandKey)?.read ?? 0
      if (heldBack(res, readBefore)) heldInRow++
      else if (res.cards.length || res.error) heldInRow = 0
      if (!res.cards.length) {
        say(`${emptyScanLine(t.name, res, readBefore)} ${scanNote(t.name, res, readBefore)}`.trim(), res.error ? 'bad' : 'warn')
        if (heldInRow >= 2) { say(`Ad Watch stopped: Meta showed no ads for ${n(heldInRow)} brands in a row that had ads before, so it may be limiting this browser. ${n(due.length - i - 1)} brands were not read; scan again tomorrow.`, 'bad'); break }
        if (/needs SCOUT|isn.t installed|no-access/i.test(res.error || '')) { say(res.error === 'no-access' ? 'SCOUT needs your OK to read Meta’s Ad Library. Press Scan again and allow it.' : 'Scan stopped.', 'bad'); break }
        continue
      }
      const cards = slimCards(res.cards, state?.metaNames ?? [])
      const pictures = await keepPictures(t, res, cards, thumbs)
      const saved = await sendScan<{ line: string; complete: boolean; saved: boolean }>({ action: 'ingest', brandKey: t.brandKey, brandId: t.brandId, name: t.name, cards, ended: res.ended, expected: res.expected, pageIds: res.pageIds, pageName: res.pageName, pageFrom: res.pageFrom ?? null, error: res.error ?? null })
      if (!saved.ok) say(`${t.name}: ${n(res.cards.length)} ads read, but MVP did not save them: ${saved.error}. It was not counted as scanned, so it can be scanned again.`, 'bad')
      else say(`${saved.data!.line} ${scanNote(t.name, res)}`.trim(), saved.data!.complete ? 'ok' : 'warn')
      if (pictures) say(pictures.text, pictures.tone)
      await load()
      if (blocked) { say(blockedLine, 'bad'); break }
    }
  }

  const scan = async (only?: { brandId: string | null; name: string }) => {
    if (scanning) return
    stopRef.current = false
    setScanning(true)
    setLines([])
    try {
      if (!state?.metaNames.length) say('No Meta name is set, so ads are found by your Trybe video IDs only. Add the name Meta shows on your partnership ads in Settings ("Gomin Planet with Kings Loot" shows "Gomin Planet").', 'warn')
      const live = trybe.read ?? await readTrybeAds()
      const brands = only ? [{ brandId: only.brandId ?? '', name: only.name }] : await readTrybe(live)
      if (!brands || !brands.length || stopRef.current) return
      const t = await api<{ targets: Target[] }>({ action: 'targets', brands })
      if (!t.ok) { say(`Could not get the brands to read: ${t.error}`, 'bad'); return }
      await scanTargets(t.data!.targets, live)
      if (!stopRef.current) say('Done.', 'ok')
    } finally {
      setNow(null)
      setScanning(false)
      void load()
    }
  }

  const saveNames = async (text: string) => {
    const names = text.split(',').map((x) => x.trim()).filter(Boolean)
    const r = await api<{ metaNames: string[] }>({ action: 'settings', metaNames: names })
    if (!r.ok) { toast.error(r.error || 'Could not save.'); return }
    toast.success(r.data!.metaNames.length ? `Saved: ${r.data!.metaNames.join(', ')}` : 'Saved: no names.')
    void load()
  }
  const saveBrand = async (b: BrandInfo, patch: Record<string, unknown>) => {
    const r = await api<{ pageIds: string[] }>({ action: 'brand', brandKey: b.brandKey, name: b.name, ...patch })
    if (!r.ok) { toast.error(r.error || 'Could not save.'); return false }
    void load()
    return true
  }

  const v = state?.view
  const readAll = (state?.brands ?? []).reduce((s, b) => s + (b.read || 0), 0)
  // TRYBE against Meta, per brand (lib/ad-gap): only once TRYBE was read.
  const gaps = useMemo<AdGap[]>(() => (v && trybe.read ? adGaps(v.brands.map((b) => {
    const info = state?.brands.find((x) => x.brandKey === b.brandKey)
    return { brandKey: b.brandKey, brandId: info?.brandId ?? null, name: b.name, active: b.active, withMyId: b.withMyId, unsure: b.learned + b.pictured + b.hidden, scanned: !!b.lastScannedAt || (info?.read ?? 0) > 0, complete: b.complete }
  }), trybe.read) : []), [v, state, trybe.read])
  const gapNeeds = gapAlerts(gaps)
  // What Ad Watch read in Meta for one brand, for the Paid link check: by TRYBE brand id, else by name.
  const metaOf = (brandId: string | null, name: string) => {
    const info = state?.brands.find((x) => (brandId && x.brandId === brandId) || normName(x.name) === normName(name))
    if (!info) return null
    const b = v?.brands.find((x) => x.brandKey === info.brandKey)
    return { active: b?.active ?? 0, withMyId: b?.withMyId ?? 0, learned: b?.learned ?? 0, pictured: b?.pictured ?? 0, hidden: b?.hidden ?? 0, scanned: !!info.lastScannedAt || (info.read ?? 0) > 0 }
  }
  const brandsRead = (state?.brands ?? []).filter((b) => (b.read || 0) > 0).length
  const shownAds = useMemo(() => (v?.ads || []).filter((a) => a.rule && !a.stoppedOn && (brandFilter === 'all' || a.brandKey === brandFilter)), [v, brandFilter])
  const groups = useMemo(() => {
    const m = new Map<string, ShownAd[]>()
    for (const a of shownAds) { const k = `${a.brandName}|${a.trybeVideoId || 'none'}`; m.set(k, [...(m.get(k) ?? []), a]) }
    return Array.from(m.entries()).map(([k, ads]) => ({ k, ads })).sort((x, y) => y.ads.length - x.ads.length)
  }, [shownAds])

  return (
    <section className="rounded-xl border p-3.5 mb-4" style={{ borderColor: 'var(--border-2)', background: 'var(--surface)' }} aria-label="Ad Watch">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <span className="w-8 h-8 shrink-0 rounded-lg inline-flex items-center justify-center" style={{ background: 'rgb(var(--brand-rgb) / 0.12)', color: PURPLE }}><Radar size={16} /></span>
        <p className="min-w-[12rem] flex-1 text-[12px]" style={soft}>
          SCOUT reads Meta&rsquo;s public Ad Library in this browser, brand by brand, each brand at most once a day. Nothing is read while this page is closed.
        </p>
        {!scanning
          ? <button onClick={() => void scan()} className="text-[12.5px] font-semibold px-3 py-1.5 rounded-lg text-white inline-flex items-center gap-1.5" style={{ background: PURPLE }}><Radar size={13} /> Scan my ads</button>
          : <button onClick={() => { stopRef.current = true }} className="text-[12.5px] font-semibold px-3 py-1.5 rounded-lg border inline-flex items-center gap-1.5" style={{ borderColor: 'var(--border-2)' }}><Square size={12} /> Stop</button>}
        <a href="/api/ad-watch?export=xlsx" className="text-[12.5px] font-semibold px-3 py-1.5 rounded-lg border inline-flex items-center gap-1.5" style={{ borderColor: 'var(--border-2)', color: 'var(--text)' }}><Download size={13} /> Export .xlsx</a>
      </div>

      {loadError && <p className="text-[12.5px] mb-3 rounded-lg px-3 py-2" style={{ background: 'rgb(220 38 38 / 0.08)', color: RED }}>{loadError}</p>}

      {(scanning || lines.length > 0) && (
        <div className="rounded-lg border p-2.5 mb-3 text-[12.5px]" style={{ borderColor: 'var(--border-2)', background: 'var(--surface-2)' }} aria-live="polite">
          {now && (
            <p className="font-semibold inline-flex items-center gap-1.5 mb-1"><Loader2 size={12} className="animate-spin" />
              Brand {now.i} of {now.of}: {now.brand}, {now.waitS ? `next after a ${now.waitS} second pause, so Meta is not asked too fast` : PHASE[now.p?.phase || 'starting'] || now.p?.phase}{now.p ? `, ${n(now.p.read)} ads read${now.p.expected ? ` of about ${n(now.p.expected)} on its page` : ''}` : ''}
            </p>
          )}
          {(showLog ? lines : lines.slice(-1)).map((l, i) => (
            <p key={i} className="leading-snug py-0.5" style={{ color: l.tone === 'bad' ? RED : l.tone === 'warn' ? AMBER : l.tone === 'ok' ? 'var(--text)' : 'var(--text-2)' }}>{l.text}</p>
          ))}
          {lines.length > 1 && <button onClick={() => setShowLog((x) => !x)} className="text-[11.5px] font-semibold underline" style={{ color: PURPLE }}>{showLog ? 'Show only the last step' : `Show every step (${n(lines.length)})`}</button>}
          {scanning && <p className="text-[11.5px] mt-1" style={soft}>Keep this page open: SCOUT stops when it is closed. A big brand takes several minutes.</p>}
        </div>
      )}

      {v && pane !== 'paid' && v.totals.active > 0 && (
        <div className="flex flex-wrap gap-2 mb-3 text-[12px]">
          <Stat label="Active ads running your videos" value={n(v.totals.active)} />
          <Stat label="Carry your Trybe ID" value={`${n(v.totals.withMyId)} of ${n(v.totals.active)}`} tone={v.totals.active && v.totals.withMyId < v.totals.active ? AMBER : undefined} />
          {v.totals.learned > 0 && <Stat label="ID seen only on your ads" value={n(v.totals.learned)} tone={AMBER} />}
          {v.totals.pictured > 0 && <Stat label="Matched to your video by picture" value={n(v.totals.pictured)} tone={AMBER} />}
          {v.totals.hidden > 0 && <Stat label="Link MVP could not see" value={n(v.totals.hidden)} tone={AMBER} />}
          <Stat label="Brands running your videos" value={n(v.totals.brands)} />
          <Stat label="Ads read" value={`${n(readAll)} at ${n(brandsRead)} ${brandsRead === 1 ? 'brand' : 'brands'}`} tone={readAll ? undefined : AMBER} />
          <Stat label="From a brand's own page" value={n(v.totals.brandPage)} />
          <Stat label="Your Trybe video IDs known" value={n(v.totals.myVideoIds)} tone={v.totals.myVideoIds && !v.totals.picturedIds && (idCheckLine(v.idCheck)?.ok ?? v.idCheck.trybeHow !== 'id-start') ? undefined : AMBER} />
          {v.totals.picturedIds > 0 && <Stat label="Of them, known by picture" value={n(v.totals.picturedIds)} tone={AMBER} />}
          {v.totals.guessedIds > 0 && <Stat label="Guessed from TRYBE video ids, not proven" value={n(v.totals.guessedIds)} tone={AMBER} />}
          <Stat label="Last scan" value={dateWords(state?.lastScannedAt ?? null)} />
        </div>
      )}
      {/* WHAT AN AD WITHOUT YOUR ID COSTS (TRYBE support, 2026-12-15): pay follows the link, never Meta's count. */}
      {v && pane !== 'paid' && noIdAds(v) > 0 && (
        <p className="text-[12.5px] mb-3 rounded-lg px-3 py-2" style={{ background: 'rgb(220 38 38 / 0.08)', color: RED }}>{n(noIdAds(v))} of the {n(v.totals.active)} ads running your videos {noIdAds(v) === 1 ? 'does' : 'do'} not carry your Trybe ID in {noIdAds(v) === 1 ? 'its' : 'their'} link. Sales from {noIdAds(v) === 1 ? 'it' : 'those'} pay you nothing, even when Meta counts them.</p>
      )}
      {/* Neither yes nor no: never folded into the red line above, never shown as yours. */}
      {v && pane !== 'paid' && (v.totals.learned > 0 || v.totals.pictured > 0 || v.totals.hidden > 0) && (
        <p className="text-[12.5px] mb-3 rounded-lg px-3 py-2" style={{ background: 'rgb(180 83 9 / 0.08)', color: AMBER }}>{[
          v.totals.learned ? `${n(v.totals.learned)} ${v.totals.learned === 1 ? 'ad carries a Trybe ID' : 'ads carry Trybe IDs'} MVP saw only on ads with your name. TRYBE's list of your videos does not show ${v.totals.learned === 1 ? 'it' : 'them'}, so MVP cannot confirm ${v.totals.learned === 1 ? 'it is' : 'they are'} yours.` : '',
          v.totals.pictured ? `${n(v.totals.pictured)} ${v.totals.pictured === 1 ? 'ad is' : 'ads are'} the brand's own, matched to one of your videos by ${v.totals.pictured === 1 ? 'its picture' : 'their pictures'}. TRYBE has not confirmed ${v.totals.pictured === 1 ? 'its Trybe ID' : 'their Trybe IDs'} as yours, so check those brands' earnings on Trybe.` : '',
          v.totals.hidden ? `MVP could not see the link of ${n(v.totals.hidden)} ${v.totals.hidden === 1 ? 'ad' : 'ads'} with your name (no link on the card, or a short link), so whether ${v.totals.hidden === 1 ? 'it carries' : 'they carry'} your Trybe ID is not known.` : '',
        ].filter(Boolean).join(' ')}</p>
      )}
      {/* Nothing tied to you: because nothing was read, or because nothing read was yours. Never just zeros. */}
      {v && pane !== 'paid' && !v.totals.active && !scanning && (
        <p className="text-[12.5px] mb-3 rounded-lg px-3 py-2" style={{ background: 'rgb(180 83 9 / 0.08)', color: AMBER }}>{v.totals.stoppedBrands > 0
          ? `None of your videos runs in an ad now. ${v.totals.stopped === 1 ? 'The 1 ad' : `The ${n(v.totals.stopped)} ads`} MVP saw running them at ${v.totals.stoppedBrands === 1 ? '1 brand' : `${n(v.totals.stoppedBrands)} brands`} ${v.totals.stopped === 1 ? 'has' : 'have'} stopped. By brand marks each of them Stopped.`
          : nothingFoundLine({ watched: state?.brands.length ?? 0, read: readAll, brandsRead, names: state?.metaNames ?? [] })}</p>
      )}
      {/* Whether the IDs read from TRYBE are the IDs in your links, said once an ad with your name shows one. */}
      {v && pane !== 'paid' && v.totals.active > 0 && idCheckLine(v.idCheck) && (
        <p className="text-[12.5px] mb-3 rounded-lg px-3 py-2" style={idCheckLine(v.idCheck)!.ok ? { background: 'rgb(22 163 74 / 0.08)', color: 'var(--text)' } : { background: 'rgb(180 83 9 / 0.08)', color: AMBER }}>{idCheckLine(v.idCheck)!.text}</p>
      )}

      <p className="text-[12.5px] mb-2" style={soft}><strong style={{ color: 'var(--text)' }}>Start with Paid link check.</strong> It reads TRYBE&rsquo;s own clicks and earnings for each of your videos and needs no scan. The other tabs show what SCOUT reads in Meta&rsquo;s Ad Library when you press Scan my ads.</p>
      <div className="flex flex-wrap gap-1 mb-3" role="tablist" aria-label="Ad Watch views">
        {([['paid', 'Paid link check'], ['alerts', `Meta alerts${(v?.alerts.length ?? 0) + gapNeeds.length ? ` (${(v?.alerts.length ?? 0) + gapNeeds.length})` : ''}`], ['gap', 'TRYBE vs Meta'], ['brands', 'By brand'], ['ads', 'Every ad'], ['brandpage', 'Brand-page ads'], ['settings', 'Settings']] as Array<[Pane, string]>).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={pane === id} onClick={() => setPane(id)} className="text-[12.5px] font-semibold px-2.5 py-1 rounded-lg"
            style={pane === id ? { background: PURPLE, color: '#fff' } : { color: 'var(--text-2)', background: 'var(--surface-2)' }}>{label}</button>
        ))}
      </div>

      {!state && !loadError && <p className="text-[12.5px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={12} className="animate-spin" /> Loading…</p>}

      {/* TRYBE against Meta first: ads Trybe does not track, or ads Ad Watch cannot find. */}
      {v && pane === 'alerts' && gapNeeds.length > 0 && (
        <ul className="space-y-2 mb-2">{gapNeeds.map((g) => (
          <li key={`gap-${g.brandKey ?? g.brand}`} className="rounded-lg border p-2.5" style={{ borderColor: 'var(--border-2)' }}>
            <p className="text-[13px] font-semibold inline-flex items-start gap-1.5"><AlertTriangle size={14} className="mt-0.5 shrink-0" style={{ color: g.kind === 'missing-on-meta' ? AMBER : RED }} /><span>{g.text}</span></p>
            <p className="text-[12.5px] mt-0.5 ml-5" style={soft}>{g.kind === 'missing-on-meta' ? 'Scan this brand again; if it still finds none, its ads run somewhere Ad Watch does not read yet.' : `Ask ${g.brand} whether these ads run through its ad account connected to Trybe, and how their sales are credited to you.`}</p>
            {attribution && g.brandKey && g.kind !== 'missing-on-meta' && (
              <a href={`/trybe?tab=attribution&brand=${encodeURIComponent(g.brandKey)}`} className="text-[12px] font-semibold mt-1 ml-5 inline-block underline" style={{ color: PURPLE }}>Draft the question for {g.brand} in Sales tracking</a>
            )}
          </li>
        ))}</ul>
      )}
      {v && pane === 'alerts' && (
        v.alerts.length === 0
          ? (gapNeeds.length ? null : <p className="text-[12.5px]" style={soft}>{state?.lastScannedAt ? 'Nothing needs you from the last scan.' : 'Press Scan my ads to find the Meta ads that run your videos.'}</p>)
          : <ul className="space-y-2">{v.alerts.map((a, i) => (
            <li key={i} className="rounded-lg border p-2.5" style={{ borderColor: 'var(--border-2)' }}>
              <p className="text-[13px] font-semibold inline-flex items-start gap-1.5">
                {a.kind === 'brand-page' || a.kind === 'new' || a.kind === 'stopped' ? <Info size={14} className="mt-0.5 shrink-0" style={{ color: PURPLE }} /> : <AlertTriangle size={14} className="mt-0.5 shrink-0" style={{ color: a.kind === 'not-connected' || a.kind === 'no-id' ? RED : AMBER }} />}
                <span>{a.text}</span>
              </p>
              <p className="text-[12.5px] mt-0.5 ml-5" style={soft}>{a.next}</p>
              {/* The matching question to the brand, drafted in Sales tracking (MVP never sends it). */}
              {attribution && a.brandKey && (a.kind === 'not-connected' || a.kind === 'no-id' || a.kind === 'low-tracking' || a.kind === 'new') && (
                <a href={`/trybe?tab=attribution&brand=${encodeURIComponent(a.brandKey)}`} className="text-[12px] font-semibold mt-1 ml-5 inline-block underline" style={{ color: PURPLE }}>Draft the question for {a.brand} in Sales tracking</a>
              )}
              {a.ids.length > 0 && <p className="text-[11.5px] mt-1 ml-5" style={soft}>Library IDs: {a.ids.slice(0, 6).map((id, k) => <a key={id} href={adLibraryAdUrl(id)} target="_blank" rel="noopener noreferrer" className="underline">{id}{k < Math.min(6, a.ids.length) - 1 ? ', ' : ''}</a>)}{a.ids.length > 6 ? ` and ${n(a.ids.length - 6)} more` : ''}</p>}
            </li>
          ))}</ul>
      )}

      {pane === 'paid' && <TrybePaidLink metaOf={metaOf} onScan={(b) => void scan(b)} scanning={scanning} onLinks={(links) => void keepPageLinks(links)} />}

      {v && pane === 'gap' && (
        <div className="text-[12.5px]">
          <p className="mb-2" style={soft}>TRYBE&rsquo;s Analytics count the live ads Trybe tracks from each brand&rsquo;s ad account connected to Trybe, over the last {TRYBE_GAP_DAYS} days. Meta&rsquo;s count is what Ad Watch read in Meta&rsquo;s Ad Library. Where Meta shows more, the rest may not be credited to you.</p>
          {trybe.loading && <p className="inline-flex items-center gap-1.5" style={soft}><Loader2 size={12} className="animate-spin" /> Reading your live ads from TRYBE…</p>}
          {!trybe.loading && !trybe.read && (
            <p className="rounded-lg px-3 py-2 mb-2" style={{ background: 'rgb(180 83 9 / 0.08)', color: AMBER }}>
              TRYBE&rsquo;s live ads were not read, so nothing is compared: {trybe.why} <button onClick={() => void readTrybeAds(true)} className="font-semibold underline">Read TRYBE again</button>
            </p>
          )}
          {trybe.read && (
            <>
              {trybe.read.listed >= TRYBE_LIST_MAX && <p className="mb-2" style={{ color: AMBER }}>TRYBE listed its top {n(TRYBE_LIST_MAX)} videos by earnings, so a brand outside them may show as tracking none.</p>}
              {gaps.length === 0
                ? <p style={soft}>Nothing to compare yet: TRYBE lists no live ads of yours in the last {TRYBE_GAP_DAYS} days, and Ad Watch has found none in Meta.</p>
                : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-[12.5px]">
                      <thead><tr className="text-left" style={soft}>{['Brand', 'Meta shows', `TRYBE tracks (${TRYBE_GAP_DAYS} days)`, 'Not tracked', 'What it means'].map((h) => <th key={h} className="font-semibold py-1 pr-3 whitespace-nowrap">{h}</th>)}</tr></thead>
                      <tbody>{gaps.map((g) => (
                        <tr key={`${g.brandKey ?? g.brand}`} className="border-t align-top" style={{ borderColor: 'var(--border-2)' }}>
                          <td className="py-1.5 pr-3 font-semibold whitespace-nowrap">{g.brand}</td>
                          <td className="py-1.5 pr-3 tabular-nums whitespace-nowrap">{g.meta == null ? <span style={soft}>Not read yet</span> : `${n(g.meta)} ${g.meta === 1 ? 'ad' : 'ads'}`}</td>
                          <td className="py-1.5 pr-3 tabular-nums whitespace-nowrap">{g.trybe ? trybeWords(g.trybe) : 'None live'}</td>
                          <td className="py-1.5 pr-3 tabular-nums whitespace-nowrap" style={{ color: (g.untracked ?? 0) > 0 ? RED : undefined }}>{g.untracked == null ? <span style={soft}>Not known</span> : n(g.untracked)}</td>
                          <td className="py-1.5 pr-3 max-w-[52ch]">{g.text}
                            {attribution && g.brandKey && (g.kind === 'more-on-meta' || g.kind === 'none-on-trybe') && <a href={`/trybe?tab=attribution&brand=${encodeURIComponent(g.brandKey)}`} className="block text-[12px] font-semibold mt-0.5 underline" style={{ color: PURPLE }}>Draft the question for {g.brand} in Sales tracking</a>}
                          </td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                )}
              <button onClick={() => void readTrybeAds(true)} disabled={trybe.loading} className="text-[12px] font-semibold underline mt-2 disabled:opacity-40" style={{ color: PURPLE }}>Read TRYBE again</button>
            </>
          )}
        </div>
      )}

      {v && pane === 'brands' && (
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead><tr className="text-left" style={soft}>{['Brand', 'Active ads', 'Carry your ID', 'First start', 'Last start', 'Landing pages', 'Store', "Creators' ads with a Trybe ID", 'Last scan', ''].map((h) => <th key={h} className="font-semibold py-1 pr-3 whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody>{v.brands.map((b) => {
              const info = state!.brands.find((x) => x.brandKey === b.brandKey)
              return (
                <tr key={b.brandKey} className="border-t align-top" style={{ borderColor: 'var(--border-2)' }}>
                  <td className="py-1.5 pr-3 font-semibold">{b.name} <StatePill state={b.state} /><p className="font-normal text-[11.5px] max-w-[28ch]" style={soft}>{b.note}</p></td>
                  <td className="py-1.5 pr-3 tabular-nums">{n(b.active)}{b.brandPage ? <span style={soft}> ({n(b.brandPage)} from its page)</span> : null}{b.stopped ? <p className="text-[11px]" style={soft}>{n(b.stopped)} stopped</p> : null}</td>
                  <td className="py-1.5 pr-3 tabular-nums" style={{ color: b.active && b.withMyId < b.active ? AMBER : undefined }}>{b.active ? `${n(b.withMyId)} of ${n(b.active)}` : ''}{b.learned ? <p className="text-[11px]">{n(b.learned)} seen only on your ads</p> : null}{b.hidden ? <p className="text-[11px]">{n(b.hidden)} link{b.hidden === 1 ? '' : 's'} not visible</p> : null}</td>
                  <td className="py-1.5 pr-3 whitespace-nowrap">{b.firstStart ?? ''}</td>
                  <td className="py-1.5 pr-3 whitespace-nowrap">{b.lastStart ?? ''}</td>
                  <td className="py-1.5 pr-3 text-[11.5px]">{b.landings.slice(0, 4).map((l) => `${l.page} (${l.ads})`).join(', ')}{b.landings.length > 4 ? ` and ${b.landings.length - 4} more` : ''}</td>
                  <td className="py-1.5 pr-3 whitespace-nowrap" style={{ color: b.store === 'not connected' ? RED : undefined }}>{b.store === 'not checked' ? 'Not checked yet' : b.store === 'not connected' ? 'Not connected' : 'Pays on ad spend'}</td>
                  <td className="py-1.5 pr-3 tabular-nums" style={{ color: b.tracking.low ? AMBER : undefined }}>{b.tracking.creatorAds ? `${n(b.tracking.withId)} of ${n(b.tracking.creatorAds)}` : ''}</td>
                  <td className="py-1.5 pr-3 whitespace-nowrap">{dateWords(b.lastScannedAt)}{b.lastScannedAt && !b.complete ? <span style={{ color: AMBER }}> (not complete)</span> : null}</td>
                  <td className="py-1.5">{info && <button disabled={scanning || (!!info.lastScannedAt && Date.now() - Date.parse(info.lastScannedAt) < 24 * 3600_000)} onClick={() => void scan(info)} className="text-[12px] font-semibold underline disabled:opacity-40 disabled:no-underline" style={{ color: PURPLE }} title={info.lastScannedAt && Date.now() - Date.parse(info.lastScannedAt) < 24 * 3600_000 ? 'Read in the last day' : 'Scan this brand now'}>Scan</button>}</td>
                </tr>
              )
            })}</tbody>
          </table>
          {v.brands.length === 0 && <p className="text-[12.5px] mt-2" style={soft}>No brands yet. Press Scan my ads.</p>}
        </div>
      )}

      {v && (pane === 'ads' || pane === 'brandpage') && (
        <div>
          {pane === 'ads' && (
            <label className="text-[12.5px] inline-flex items-center gap-1.5 mb-2">Brand
              <select value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)} className="rounded border px-1.5 py-0.5 text-[12.5px]" style={{ borderColor: 'var(--border-2)', background: 'var(--surface)' }}>
                <option value="all">All brands</option>
                {v.brands.filter((b) => b.active).map((b) => <option key={b.brandKey} value={b.brandKey}>{b.name} ({b.active})</option>)}
              </select>
            </label>
          )}
          {pane === 'brandpage' && <p className="text-[12.5px] mb-2" style={soft}>Ads a brand runs from its own page, under its own name, whose link carries one of your Trybe video IDs. This is normal: commission still comes through the Trybe ID in the link.</p>}
          {(pane === 'ads' ? groups : groups.map((g) => ({ ...g, ads: g.ads.filter((a) => a.kind === 'brand-only') })).filter((g) => g.ads.length)).map((g) => (
            <div key={g.k} className="rounded-lg border mb-2" style={{ borderColor: 'var(--border-2)' }}>
              <div className="flex items-center gap-2 px-2.5 py-1.5 border-b" style={{ borderColor: 'var(--border-2)', background: 'var(--surface-2)' }}>
                {g.ads[0].video?.thumbnail && <img src={g.ads[0].video.thumbnail} alt="" className="w-7 h-10 object-cover rounded" />}
                <p className="text-[12.5px] font-semibold">{g.ads[0].brandName}: {g.ads[0].trybeVideoId ? <>Trybe video ID <span className="font-mono">{g.ads[0].trybeVideoId}</span></> : 'no Trybe ID in the link'}{g.ads[0].video?.product ? <span style={soft}> ({g.ads[0].video.product})</span> : null}</p>
                <span className="text-[12px] ml-auto" style={soft}>{n(g.ads.length)} {g.ads.length === 1 ? 'ad' : 'ads'}</span>
              </div>
              <div className="overflow-x-auto"><table className="w-full text-[12px]"><tbody>{g.ads.map((a) => <AdLine key={a.libraryId} a={a} />)}</tbody></table></div>
            </div>
          ))}
          {pane === 'ads' && groups.length === 0 && <p className="text-[12.5px]" style={soft}>No active ads with your videos{brandFilter === 'all' ? '' : ' at this brand'} yet.</p>}
          {pane === 'brandpage' && v.unmatched.length > 0 && (
            <div className="rounded-lg border p-2.5 mt-2 text-[12.5px]" style={{ borderColor: 'var(--border-2)' }}>
              <p className="font-semibold">Brand-page ads with a Trybe ID MVP cannot tie to you yet</p>
              <p className="mb-1" style={soft}>These links carry a Trybe video ID that is not among the {n(v.totals.myVideoIds)} MVP knows as yours. While a scan reads a brand, SCOUT compares these ads&rsquo; pictures with your TRYBE thumbnails there; one that matches shows above. The pictures of the rest are not kept.</p>
              {v.unmatched.map((u) => <p key={u.brand}><span className="font-semibold">{u.brand}</span>: {n(u.ads)} ads, IDs <span className="font-mono">{u.trybeIds.slice(0, 12).join(', ')}</span>{u.trybeIds.length > 12 ? ` and ${n(u.trybeIds.length - 12)} more` : ''}</p>)}
            </div>
          )}
        </div>
      )}

      {state && pane === 'settings' && <AdWatchSettings state={state} saveNames={saveNames} saveBrand={saveBrand} />}

      <details className="mt-3 text-[12px]" style={soft}>
        <summary className="cursor-pointer font-semibold">What Ad Watch can and cannot see</summary>
        <ul className="list-disc ml-5 mt-1 space-y-0.5">
          <li>SCOUT reads Meta&rsquo;s Ad Library for the United States only, so an ad shown only in other countries is not seen.</li>
          <li>Meta shows no spend, views or sales for US ads. Ad Watch shows where your videos run, not what they earn; TRYBE&rsquo;s Earnings show that.</li>
          <li>Only active ads can be seen, so history starts with your first scan. An ad is called stopped only when a complete scan no longer finds it.</li>
          <li>Meta groups some ads under one card (&ldquo;N ads use this creative&rdquo;), so a few can be missed even reading both the page and the search.</li>
          <li>Not covered: TikTok and other networks, ads that stopped before your first scan, and brand-page ads whose link carries no Trybe ID.</li>
          <li>An ad is called yours only when its link carries one of your Trybe video IDs, or it shows your Meta name as &ldquo;your name with the brand&rdquo;.</li>
          <li>A link shows green only when TRYBE lists its Trybe ID as one of your videos. An ID MVP saw only on ads with your name shows amber, and a card with no link or a short link shows as not known: MVP never opens a link that carries your Trybe ID, so it cannot see behind a short link.</li>
          {v && !v.totals.active && idCheckLine(v.idCheck) && <li>{idCheckLine(v.idCheck)!.text}</li>}
        </ul>
      </details>
    </section>
  )
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-lg border px-2.5 py-1.5" style={{ borderColor: 'var(--border-2)' }}>
      <p className="text-[11px]" style={soft}>{label}</p>
      <p className="text-[14px] font-bold tabular-nums" style={{ color: tone }}>{value}</p>
    </div>
  )
}

/** Ads running the member's videos whose link is seen and does not carry their ID. */
/** Where a brand stands, said in a word beside its name: running, stopped,
 *  none found, or not scanned (Seb, 2026-12-20). Colour and words both, so it
 *  reads without colour too. */
function StatePill({ state }: { state: BrandSummary['state'] }) {
  const look: Record<BrandSummary['state'], { words: string; color: string; bg: string }> = {
    running: { words: 'Running', color: GREEN, bg: 'rgb(22 163 74 / 0.10)' },
    stopped: { words: 'Stopped', color: AMBER, bg: 'rgb(180 83 9 / 0.10)' },
    none: { words: 'No ads found', color: 'var(--text-2)', bg: 'var(--surface-2, rgb(127 127 127 / 0.10))' },
    'not scanned': { words: 'Not scanned', color: 'var(--text-2)', bg: 'var(--surface-2, rgb(127 127 127 / 0.10))' },
  }
  const l = look[state] ?? look.none
  return <span className="inline-block align-middle text-[10.5px] font-semibold rounded px-1.5 py-px ml-1 whitespace-nowrap" style={{ color: l.color, background: l.bg }}>{l.words}</span>
}

const noIdAds = (v: AdWatchView): number => Math.max(0, v.totals.active - v.totals.withMyId - v.totals.learned - v.totals.pictured - v.totals.hidden)

function AdLine({ a }: { a: ShownAd }) {
  const carries = a.idState === 'mine'
    ? <span className="inline-flex items-center gap-1" style={{ color: GREEN }}><Check size={12} /> The link carries your Trybe ID</span>
    : a.idState === 'learned' ? <span style={{ color: AMBER }} title="TRYBE's list of your videos does not show this ID, so MVP cannot confirm it is yours.">Trybe ID {a.trybeVideoId}, seen only on ads with your name</span>
    : a.idState === 'picture' ? <span style={{ color: AMBER }} title="SCOUT matched this ad's picture to one of your TRYBE thumbnails. TRYBE has not confirmed the ID.">Trybe ID {a.trybeVideoId}: its picture is one of your videos</span>
    : a.idState === 'hidden' ? <span style={{ color: AMBER }}>{a.landingDomain ? `A short link (${a.landingDomain}): MVP cannot see whether it carries your Trybe ID` : 'No link on the card: whether it carries your Trybe ID is not known'}</span>
    : a.idState === 'none' ? <span className="inline-flex items-center gap-1" style={{ color: RED }}><X size={12} /> No Trybe ID in the link</span>
      : a.idState === 'other' ? <span style={{ color: RED }}>Another Trybe ID: {a.trybeVideoId}</span>
        : <span style={{ color: AMBER }}>Trybe ID {a.trybeVideoId}, not yet tied to you</span>
  return (
    <tr className="border-t align-top" style={{ borderColor: 'var(--border-2)' }}>
      <td className="p-2 w-12">{a.mediaUrl ? <img src={a.mediaUrl} alt="" className="w-10 h-14 object-cover rounded" loading="lazy" referrerPolicy="no-referrer" /> : null}</td>
      <td className="p-2 whitespace-nowrap">
        <a href={adLibraryAdUrl(a.libraryId)} target="_blank" rel="noopener noreferrer" className="font-mono underline inline-flex items-center gap-1">{a.libraryId} <ExternalLink size={11} /></a>
        <p className="text-[11px]" style={soft}>Open in Meta&rsquo;s Ad Library</p>
      </td>
      <td className="p-2 whitespace-nowrap">{a.startedOn ? `Started ${a.startedOn}` : 'Start not shown'}{a.daysRunning != null ? <p className="text-[11px]" style={soft}>{n(a.daysRunning)} days running</p> : null}{a.isNew ? <p className="text-[11px] font-semibold" style={{ color: PURPLE }}>New</p> : null}</td>
      <td className="p-2">{a.landingUrl && withoutTrybeId(a.landingUrl) ? <a href={withoutTrybeId(a.landingUrl)!} target="_blank" rel="noopener noreferrer" className="underline" title="Opens the store page without your Trybe ID, so it does not count as a click on your video">{landingPage(a.landingUrl, a.landingDomain)}</a> : a.landingUrl ? <span title="A short link is never opened from MVP: it may carry your Trybe ID, and a visit would count as a click on your video">{landingPage(a.landingUrl, a.landingDomain)}</span> : 'No link'}<p className="text-[11px]">{carries}</p></td>
      <td className="p-2 max-w-[32ch]" style={soft}>{a.adText ? `${a.adText.slice(0, 110)}${a.adText.length > 110 ? '…' : ''}` : ''}</td>
      <td className="p-2 text-[11px] whitespace-nowrap" style={soft}>
        {a.kind === 'brand-only' ? 'Runs from the brand’s own page' : 'Partnership with your name'}
        <br />{a.rule === 'trybe-id' ? 'Matched by your Trybe ID' : 'Matched by your name'}
        <br />{a.foundBy === 'both' ? 'Found on the page and in the search' : a.foundBy === 'search' ? 'Found only in the name search' : 'Found on the brand’s page'}
        {a.grouped ? <><br />Meta shows {n(a.grouped)} ads as this card</> : null}
      </td>
    </tr>
  )
}

function AdWatchSettings({ state, saveNames, saveBrand }: { state: State; saveNames: (t: string) => Promise<void>; saveBrand: (b: BrandInfo, patch: Record<string, unknown>) => Promise<boolean> }) {
  const [names, setNames] = useState(state.metaNames.join(', '))
  const [pageText, setPageText] = useState<Record<string, string>>({})
  return (
    <div className="space-y-3 text-[12.5px]">
      <div className="rounded-lg border p-2.5" style={{ borderColor: 'var(--border-2)' }}>
        <p className="font-semibold inline-flex items-center gap-1.5"><Settings2 size={13} /> Your names on Meta</p>
        <p className="mb-1.5" style={soft}>The name Meta shows on your partnership ads: &ldquo;Gomin Planet with Kings Loot&rdquo; shows &ldquo;Gomin Planet&rdquo;. Your Facebook page and Instagram names, separated by commas. Spaces and capitals do not matter.</p>
        <div className="flex gap-2">
          <input value={names} onChange={(e) => setNames(e.target.value)} placeholder="Gomin Planet" className="flex-1 rounded border px-2 py-1" style={{ borderColor: 'var(--border-2)', background: 'var(--surface)' }} />
          <button onClick={() => void saveNames(names)} className="font-semibold px-3 py-1 rounded text-white" style={{ background: PURPLE }}>Save</button>
        </div>
      </div>
      <div className="rounded-lg border p-2.5" style={{ borderColor: 'var(--border-2)' }}>
        <p className="font-semibold">Brands</p>
        <p className="mb-1.5" style={soft}>You do not need to add pages. SCOUT finds each brand&rsquo;s Meta page itself, from its name and from its ads that send people to its website on Trybe, and MVP shares a page found once with every member who works with that brand. A brand can advertise from several pages (Kings Loot also runs Kings Loot Voyage): paste one&rsquo;s Ad Library address only to read it too. Mark a store not connected when the brand or you know its sales are not reported to Trybe, and a brand that pays on ad spend so it is not flagged for missing Trybe links.</p>
        {state.brands.length === 0 && <p style={soft}>No brands yet. Press Scan my ads first.</p>}
        <ul className="space-y-2">{state.brands.map((b) => (
          <li key={b.brandKey} className="border-t pt-2" style={{ borderColor: 'var(--border-2)' }}>
            <p className="font-semibold">{b.name}</p>
            <p style={soft}>Meta pages read: {b.pageIds.length ? b.pageIds.map((p) => (
              <span key={p} className="inline-flex items-center gap-1 mr-2"><a className="underline font-mono" target="_blank" rel="noopener noreferrer" href={`https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=US&media_type=all&search_type=page&view_all_page_id=${p}`}>{p}</a>
                <button aria-label={`Stop reading page ${p}`} onClick={() => void saveBrand(b, { removePage: p })}><X size={11} /></button></span>
            )) : b.foundPageId ? <a className="underline font-mono" target="_blank" rel="noopener noreferrer" href={`https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=US&media_type=all&search_type=page&view_all_page_id=${b.foundPageId}`}>{b.foundPageId} in Meta&rsquo;s Ad Library</a> : 'none yet (SCOUT looks for it at the next scan)'}
              {!b.pageIds.length && b.foundPageId && <span> (found by MVP, read at the next scan)</span>}</p>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <input value={pageText[b.brandKey] || ''} onChange={(e) => setPageText((t) => ({ ...t, [b.brandKey]: e.target.value }))} placeholder="Ad Library page address or number" className="min-w-[16rem] flex-1 rounded border px-2 py-0.5" style={{ borderColor: 'var(--border-2)', background: 'var(--surface)' }} />
              <button onClick={async () => { if (await saveBrand(b, { addPage: pageText[b.brandKey] || '' })) setPageText((t) => ({ ...t, [b.brandKey]: '' })) }} className="font-semibold underline" style={{ color: PURPLE }}>Add page</button>
              <label className="inline-flex items-center gap-1"><input type="checkbox" checked={b.notConnected} onChange={(e) => void saveBrand(b, { notConnected: e.target.checked })} /> Store not connected to Trybe</label>
              <label className="inline-flex items-center gap-1"><input type="checkbox" checked={b.paysOnSpend} onChange={(e) => void saveBrand(b, { paysOnSpend: e.target.checked })} /> Pays on ad spend</label>
            </div>
          </li>
        ))}</ul>
      </div>
    </div>
  )
}

