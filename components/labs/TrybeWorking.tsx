'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHAT'S WORKING ON TRYBE (Seb, 2026-10-13, screenshots of TrybeDaily). The
// videos TRYBE picked for its Top 100 right now, read through SCOUT from the
// creator's own TRYBE, with the words of the first ones: how their opening
// lines start, real examples to watch, and how long they run. Every count
// says what it is out of; what TRYBE did not share is said, never guessed.
//
// Seb, 2026-10-17 ("do ... four, five, six", after TrybeDaily's What's
// Working and Creators): one category narrows the whole tab, the top creators
// behind the Top 100 (lib/trybe-creators), and the ads TRYBE brands run on
// Meta (components/labs/TrybeAdsGallery).
//
// THE WORDS COME FROM THE SHARED COPY (Seb, 2026-10-19: "this takes too long
// and i'm not sure i get the value for users"). Each visit asked TRYBE,
// through SCOUT, for the words of 40 videos one at a time, a minute or more,
// and TRYBE has words for few (4 of 25). The team's copy (trybe_top_scripts,
// transcribed where TRYBE has none) had 85 that evening, so they are read
// from MVP in one answer, and the tab says how many of the 100 had words.
//
// ON TRYBE MVP FREE, TOP CREATORS (Seb, 2026-12-19, "yes go" to: Plus gets
// the whole tab, Free its Top creators only). `part`:
//   'all'      the whole tab (TRYBE MVP Plus and Pro);
//   'free'     Why the Top 100 wins, Top creators, and what the rest shows
//              (lib/trybe-free WORKING_PLUS_PARTS) with where Plus is;
//   'creators' Top creators alone, its own row in the menu (Seb: "where is
//              top creators?", then "yes add both"), on every plan.
// Without the whole tab the Top 100 is read for its creators alone, no words.
//
// FIND A CREATOR (Seb, 2026-12-20): a search box beside Category searches all
// of the Top 100 whatever category is picked, with each creator's place
// overall and in each category, Find me for the member's own TRYBE username,
// and the days MVP saved (components/labs/TrybeCreatorSearch).

import { PlusLocked } from '@/components/trybe/PlusNudge'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, AlertTriangle, RotateCcw, Play, Users, X, Search, UserRound } from 'lucide-react'
import { requestTrybeApi } from '@/lib/extension-frame'
import { keysOf } from '@/lib/trybe-mybrands'
import { readTopEntries, topEntryFields, openingLine, hookType, hookCounts, middleHalf, HOOK_TYPES, type TopVideoEntry, type HookType } from '@/lib/trybe-working'
import { topCreators, placesByCategory } from '@/lib/trybe-creators'
import { normalizeSearch } from '@/lib/trybe-creator-search'
import { cleanTrybeUsername, publicProfilePath, publicIdentity } from '@/lib/trybe-me'
import { SCOUT_TRYBE_PROFILE_MIN_VERSION } from '@/lib/scout-version'
import CreatorResults, { useCreatorDays, TrackingLine } from '@/components/labs/TrybeCreatorSearch'
import TrybeRankCheck from '@/components/labs/TrybeRankCheck'
import { BrandMark } from '@/components/labs/TrybeFinderControls'
import TrybeAdsGallery from '@/components/labs/TrybeAdsGallery'
import TrybeHookLibrary from '@/components/labs/TrybeHookLibrary'
import TrybeTemplates from '@/components/labs/TrybeTemplates'

const PURPLE = 'var(--accent)'
const AMBER = '#B45309'
// v4: entries carry TRYBE's creator id, which Top creators groups by (2026-12-20).
// v5: and the creator photo and brand logo, under the names TRYBE sends (2026-12-21).
const CACHE_KEY = 'mvp.trybe.working.v5'
// TRYBE MVP Free's read has no words, so it is kept apart from the whole tab's.
const CREATORS_CACHE_KEY = 'mvp.trybe.working.creators.v3'
// The member's own TRYBE username and ids, from Find me, for when SCOUT cannot read them.
const ME_KEY = 'mvp.trybe.me.v1'

interface Read { at: number; entries: TopVideoEntry[]; lines: Record<string, string>; tried: number; keys: string; waiting: number; fields?: string }

function cached(key: string): Read | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(key) || 'null') as Read | null
    return v && Date.now() - v.at < 6 * 3600_000 ? v : null
  } catch { return null }
}

/** A brand's categories and website, from MVP's copy of TRYBE. */
type Brief = { categories: string[]; website: string | null }
const CREATORS_SHOWN = 10

export default function TrybeWorking({ canRead, isAdmin, newToTop, scoutVersion = null, part = 'all' }: {
  /** SCOUT 1.46.0+ allowed on TRYBE. */
  canRead: boolean
  /** Which part of the tab shows (above). */
  part?: 'all' | 'free' | 'creators'
  isAdmin: boolean
  /** Brands that entered the Top 100 in the last days, from What changed. */
  newToTop: Array<{ id: string; name: string }> | null
  scoutVersion?: string | null
}) {
  const [data, setData] = useState<Read | null>(null)
  // CATEGORY (Seb, 2026-10-17: "do ... six"): one pick narrows every part of the tab.
  const [cat, setCat] = useState<string | null>(null)
  const [brief, setBrief] = useState<Record<string, Brief>>({})
  const [creatorsShown, setCreatorsShown] = useState(CREATORS_SHOWN)
  const [error, setError] = useState<string | null>(null)
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null)
  const [pick, setPick] = useState<HookType | null>(null)
  const [playing, setPlaying] = useState<TopVideoEntry | null>(null)
  // FIND A CREATOR: what was typed, and the member's own TRYBE ids after Find me.
  const [q, setQ] = useState('')
  const [meIds, setMeIds] = useState<string[]>([])
  const [finding, setFinding] = useState(false)
  const [findNote, setFindNote] = useState<{ tone: 'warn' | 'info'; text: string } | null>(null)
  // THIS IS MY TRYBE USERNAME: the member names their own when Find me cannot.
  const [askMine, setAskMine] = useState(false)
  const [mineDraft, setMineDraft] = useState('')
  const [checkingMine, setCheckingMine] = useState(false)
  // The team's save of today's Top 100 with its creators, from this page's read.
  const [daySaved, setDaySaved] = useState<string | null>(null)
  const [daysNonce, setDaysNonce] = useState(0)

  const creatorsOnly = part !== 'all'
  const cacheKey = creatorsOnly ? CREATORS_CACHE_KEY : CACHE_KEY
  const load = useCallback(async (fresh = false) => {
    if (!fresh) { const c = cached(cacheKey); if (c) { setData(c); return } }
    setError(null); setProgress({ done: 0, of: 0 })
    try {
      const r = await requestTrybeApi('GET', '/backend/api/creator/v2/top-creatives')
      if (!r.ok) { setError(`MVP could not read TRYBE's Top 100: ${r.error === 'not-allowed' ? 'this needs SCOUT 1.46.0 or newer.' : r.error || 'SCOUT did not answer.'}${r.status ? ` (TRYBE answered ${r.status})` : ''}`); return }
      const entries = readTopEntries(r.json)
      if (!entries.length) { setError(`TRYBE answered, but MVP could not read the Top 100 from it.${isAdmin ? ` (TRYBE sent: ${keysOf(r.json)})` : ''}`); return }
      // TOP CREATORS, DAY BY DAY: the team's read is saved as today's copy
      // (the server keeps only a team member's). Said in the Admin: line.
      if (isAdmin) {
        fetch('/api/labs/trybe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'top100_creators', json: r.json }), signal: AbortSignal.timeout(30_000) })
          .then((res) => res.json()).then((d: { creatorDay?: { saved?: number; day?: string; error?: string }; error?: string }) => {
            const c = d.creatorDay
            setDaySaved(c?.saved ? `today\u2019s Top 100 saved with its creators (${c.saved} videos, ${c.day})` : `today\u2019s Top 100 not saved with its creators: ${c?.error || d.error || 'no answer'}`)
            if (c?.saved) setDaysNonce((n) => n + 1)
          }).catch((e) => setDaySaved(`today\u2019s Top 100 not saved with its creators: ${e instanceof Error ? e.message : 'no answer'}`))
      }
      const ids = entries.map((e) => e.id).filter(Boolean) as string[]
      // Top creators needs no words: TRYBE MVP Free's read stops here.
      if (creatorsOnly) {
        const read: Read = { at: Date.now(), entries, lines: {}, tried: 0, keys: keysOf(r.json), waiting: 0, fields: topEntryFields(r.json) }
        setData(read)
        try { sessionStorage.setItem(cacheKey, JSON.stringify(read)) } catch { /* read again next visit */ }
        return
      }
      setProgress({ done: 0, of: ids.length })
      const res = await fetch('/api/labs/trybe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'top_lines', ids }), signal: AbortSignal.timeout(30_000) })
      const d = await res.json().catch(() => ({})) as { lines?: Record<string, string>; asked?: number; waiting?: number; error?: string }
      if (!res.ok) { setError(`MVP could not read the words of the Top 100: ${d.error || `HTTP ${res.status}`}`); return }
      const lines: Record<string, string> = {}
      for (const [id, words] of Object.entries(d.lines || {})) { const line = openingLine(words); if (line) lines[id] = line }
      const read: Read = { at: Date.now(), entries, lines, tried: d.asked ?? ids.length, keys: keysOf(r.json), waiting: d.waiting ?? 0, fields: topEntryFields(r.json) }
      setData(read)
      try { sessionStorage.setItem(cacheKey, JSON.stringify(read)) } catch { /* read again next visit */ }
    } catch (e) { setError(e instanceof Error ? e.message : 'MVP could not read the Top 100.') }
    finally { setProgress(null) }
  }, [isAdmin, creatorsOnly, cacheKey])
  useEffect(() => { if (canRead) void load() }, [canRead, load])
  // Each Top 100 brand's categories and website from MVP's copy of TRYBE, for
  // the category pick and the brand marks. Without it, the Top 100's own
  // category word is used.
  useEffect(() => {
    if (!data?.entries.length) return
    const ids = Array.from(new Set(data.entries.map((e) => e.brandId).filter(Boolean))) as string[]
    const names = Array.from(new Set(data.entries.filter((e) => !e.brandId && e.brandName).map((e) => e.brandName as string)))
    fetch('/api/labs/trybe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'brands_brief', ids: ids.slice(0, 200), names: names.slice(0, 200) }), signal: AbortSignal.timeout(30_000) })
      .then((r) => r.json()).then((d) => {
        const out: Record<string, Brief> = {}
        for (const b of (d.brands || []) as Array<{ brand_id: string; name: string; website: string | null; categories: string[] | null }>) {
          const v = { categories: b.categories || [], website: b.website }
          out[b.brand_id] = v; if (b.name) out[`name:${b.name.toLowerCase()}`] = v
        }
        setBrief(out)
      }).catch(() => { /* the Top 100's own category word is used */ })
  }, [data])
  const briefOf = useCallback((e: TopVideoEntry): Brief | null => (e.brandId && brief[e.brandId]) || (e.brandName && brief[`name:${e.brandName.toLowerCase()}`]) || null, [brief])
  const catsOf = useCallback((e: TopVideoEntry): string[] => Array.from(new Set([...(e.category ? [e.category] : []), ...(briefOf(e)?.categories || [])])), [briefOf])
  const catOptions = useMemo(() => {
    const m = new Map<string, { name: string; n: number }>()
    for (const e of data?.entries || []) for (const c of catsOf(e)) { const k = c.toLowerCase(); const cur = m.get(k) ?? { name: c, n: 0 }; cur.n++; m.set(k, cur) }
    return Array.from(m.values()).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))
  }, [data, catsOf])
  const entries = useMemo(() => (data?.entries || []).filter((e) => !cat || catsOf(e).some((c) => c.toLowerCase() === cat.toLowerCase())), [data, cat, catsOf])

  const lineList = useMemo(() => entries.filter((e) => e.id && data?.lines[e.id]).map((e) => data!.lines[e.id as string]), [entries, data])
  const counts = useMemo(() => hookCounts(lineList), [lineList])
  const top = counts[0]
  const lengths = useMemo(() => middleHalf(entries.map((e) => e.seconds || 0)), [entries])
  const byCategory = useMemo(() => {
    const m = new Map<string, number[]>()
    for (const e of data?.entries || []) if (e.category && e.seconds) m.set(e.category, [...(m.get(e.category) || []), e.seconds])
    return Array.from(m.entries()).map(([cat, s]) => ({ cat, mid: middleHalf(s) })).filter((x) => x.mid).sort((a, b) => (a.mid!.low - b.mid!.low))
  }, [data])
  const brands = useMemo(() => new Set(entries.map((e) => e.brandId || e.brandName)).size, [entries])
  const examples = useMemo(() => entries.filter((e) => e.id && data?.lines[e.id] && (!pick || hookType(data.lines[e.id]) === pick)).slice(0, 6), [entries, data, pick])
  const creators = useMemo(() => topCreators(entries), [entries])
  // The search looks through all of the Top 100, whatever category is picked.
  const allCreators = useMemo(() => topCreators(data?.entries || [], catsOf), [data, catsOf])
  const catPlaces = useMemo(() => placesByCategory(data?.entries || [], catsOf), [data, catsOf])
  const searching = normalizeSearch(q).length > 0 || meIds.length > 0
  const { days, loading: daysLoading, failed: daysFailed } = useCreatorDays(q, meIds, daysNonce)
  const websiteOf = useCallback((b: { id: string | null; name: string }) => (b.id && brief[b.id]?.website) || brief[`name:${b.name.toLowerCase()}`]?.website || null, [brief])
  const grouped = useMemo(() => ({ id: allCreators.filter((c) => c.keyKind === 'id').length, username: allCreators.filter((c) => c.keyKind === 'username').length, name: allCreators.filter((c) => c.keyKind === 'name').length }), [allCreators])

  /** FIND ME: the member's own TRYBE username, CONFIRMED ON TRYBE (SCOUT
   *  1.75.0). TRYBE's own profile address answers 404, so MVP asks TRYBE's
   *  public profile (the address TRYBE's Profile page reads, Seb's capture,
   *  2026-12-21) for the member's own usernames only: the one Find me used
   *  last, then the TikTok and Instagram accounts connected to MVP. Never
   *  what is in the search box: that may be another creator they searched. A username TRYBE
   *  does not know is forgotten and never searched; the member then types their own below,
   *  and MVP checks it on TRYBE before keeping it. The first TRYBE knows gives their TRYBE ids,
   *  so their videos are found by id. Only the username, name and ids are
   *  taken from it (lib/trybe-me). An older SCOUT, or a username TRYBE does
   *  not know, searches as before and says so. */
  /** One username, asked on TRYBE's public profile through SCOUT. Found
   *  only when TRYBE answers with that same username. */
  const askTrybe = async (h: string): Promise<{ kind: 'found'; h: string; ids: string[]; name: string } | { kind: 'missing'; status: number } | { kind: 'refused'; why: string }> => {
    const path = publicProfilePath(h)
    if (!path) return { kind: 'missing', status: 0 }
    const r = await requestTrybeApi('GET', path).catch((e) => ({ ok: false as const, status: 0, error: e instanceof Error ? e.message : 'SCOUT did not answer' }))
    if (r.ok) {
      const id = publicIdentity(r.json)
      return id.username && normalizeSearch(id.username) === normalizeSearch(h) ? { kind: 'found', h: id.username, ids: id.ids, name: id.name } : { kind: 'missing', status: 200 }
    }
    if (r.status === 404) return { kind: 'missing', status: 404 } // TRYBE has no creator by that username
    return { kind: 'refused', why: r.error === 'not-allowed' ? `this needs SCOUT ${SCOUT_TRYBE_PROFILE_MIN_VERSION}, which Chrome installs by itself within a day` : r.status ? `TRYBE answered ${r.status}` : r.error || 'SCOUT did not answer' }
  }
  const keepMine = (handle: string, ids: string[]) => { try { localStorage.setItem(ME_KEY, JSON.stringify({ handle, ids })) } catch { /* asked again next time */ } }

  const findMe = async () => {
    setFindNote(null); setFinding(true)
    type Mine = { tiktok: string | null; instagram: string | null }
    const mine: Mine | null = await fetch('/api/labs/trybe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'creator_days', q: '', me: true }), signal: AbortSignal.timeout(15_000) })
      .then((res) => res.json()).then((d: { mine?: Mine | null }) => d.mine ?? null)
      .catch(() => null) // the typed and remembered ones only
    let kept: string | null = null
    try { kept = (JSON.parse(localStorage.getItem(ME_KEY) || 'null') as { handle?: string | null } | null)?.handle ?? null } catch { /* nothing kept */ }
    const SOURCE: Record<string, string> = { kept: 'the username Find me used last time', tiktok: 'the TikTok account connected to MVP', instagram: 'the Instagram account connected to MVP' }
    const options: { h: string; from: string }[] = []
    for (const [h, from] of [[kept, 'kept'], [mine?.tiktok, 'tiktok'], [mine?.instagram, 'instagram']] as const) {
      const u = cleanTrybeUsername(h)
      if (u && !options.some((o) => normalizeSearch(o.h) === normalizeSearch(u))) options.push({ h: u, from })
    }
    // ON TRYBE: at most three usernames, one at a time.
    let found: { h: string; from: string; ids: string[]; name: string } | null = null
    let refused = '' // SCOUT or TRYBE said no to the read itself
    const asked: string[] = []
    const missing: { h: string; from: string }[] = [] // TRYBE has no creator by these
    for (const o of options.slice(0, 3)) {
      const a = await askTrybe(o.h)
      asked.push(`@${o.h} ${a.kind === 'found' ? 'found' : a.kind === 'missing' ? `(${a.status || 'not a username'})` : `(${a.why})`}`)
      if (a.kind === 'found') { found = { h: a.h, from: o.from, ids: a.ids, name: a.name }; break }
      if (a.kind === 'missing') { missing.push(o); continue }
      refused = a.why
      break
    }
    setFinding(false)
    const admin = isAdmin && asked.length ? ` Admin: TRYBE\u2019s public profile asked for ${asked.join(', ')}.` : ''
    // FORGET A USERNAME TRYBE DOES NOT KNOW, so Find me never goes back to it
    // (Seb, 2026-12-21: "why does it always revert back").
    if (missing.some((o) => o.from === 'kept')) { try { localStorage.removeItem(ME_KEY) } catch { /* nothing kept */ } }
    if (found) {
      setMeIds(found.ids); setQ(`@${found.h}`); setAskMine(false)
      setFindNote({ tone: 'info', text: `Found @${found.h} on TRYBE${found.name ? ` (${found.name})` : ''}, from ${SOURCE[found.from]}.${found.ids.length ? '' : ' TRYBE gave no id for it, so MVP searched by username.'}${admin}` })
      keepMine(found.h, found.ids)
      return
    }
    const isMissing = (h: string) => missing.some((o) => normalizeSearch(o.h) === normalizeSearch(h))
    const typed = cleanTrybeUsername(q)
    setMineDraft(typed && !isMissing(typed) ? typed : '')
    setAskMine(true)
    // NOT CONFIRMED: never search or keep a username TRYBE said it does not know.
    const left = options.filter((o) => !isMissing(o.h))
    const pick = left.find((o) => allCreators.some((c) => normalizeSearch(c.handle || '') === normalizeSearch(o.h))) ?? left[0] ?? null
    if (!pick) {
      setMeIds([]); if (isMissing(q)) setQ('')
      setFindNote({ tone: 'warn', text: missing.length
        ? `TRYBE has no creator ${missing.map((o) => `@${o.h} (${SOURCE[o.from]})`).join(' or ')}. Type your TRYBE username below and MVP checks it on TRYBE.${admin}`
        : `MVP does not know your TRYBE username yet. Type it below and MVP checks it on TRYBE.${admin}` })
      return
    }
    // NOT CHECKED (an older SCOUT, or TRYBE did not answer): search the likeliest, and say why.
    setMeIds([]); setQ(`@${pick.h}`)
    setFindNote({ tone: 'info', text: `Searched @${pick.h}, ${SOURCE[pick.from]}. ${refused ? `MVP could not check it on TRYBE: ${refused}.` : ''} If your TRYBE username is different, type it below.${admin}`.replace(/\s{2,}/g, ' ') })
    keepMine(pick.h, [])
  }

  /** THIS IS MY TRYBE USERNAME: the member names their own, MVP checks it on
   *  TRYBE, and keeps it for Find me only when TRYBE knows it. */
  const checkMine = async () => {
    const u = cleanTrybeUsername(mineDraft)
    if (!u) { setFindNote({ tone: 'warn', text: 'That is not a TRYBE username. Use the one on your TRYBE profile: letters, numbers, dots, dashes or underscores.' }); return }
    setCheckingMine(true)
    const a = await askTrybe(u)
    setCheckingMine(false)
    if (a.kind === 'found') {
      setMeIds(a.ids); setQ(`@${a.h}`); setAskMine(false); setMineDraft('')
      setFindNote({ tone: 'info', text: `Found @${a.h} on TRYBE${a.name ? ` (${a.name})` : ''}. Find me uses it from now on.${a.ids.length ? '' : ' TRYBE gave no id for it, so MVP searched by username.'}` })
      keepMine(a.h, a.ids)
      return
    }
    setFindNote({ tone: 'warn', text: a.kind === 'missing' ? `TRYBE has no creator @${u}. Check the spelling against the username on your TRYBE profile.` : `MVP could not check @${u} on TRYBE: ${a.why}.` })
  }
  const clearSearch = () => { setQ(''); setMeIds([]); setFindNote(null); setAskMine(false) }
  const topBrands = useMemo(() => Array.from(new Map((data?.entries || []).filter((e) => e.brandId && e.brandName).map((e) => [e.brandId as string, { brandId: e.brandId as string, name: e.brandName as string }])).values()), [data])

  const soft = { color: 'var(--text-soft)' }
  const tile = 'rounded-2xl border px-5 py-4 flex flex-col'

  // The ads gallery is MVP's own copy, so it shows even when the Top 100 cannot be read.
  // The hook library is MVP's own copy too: it shows with or without SCOUT.
  // On TRYBE MVP Free the gallery and hook library are not open: what they and
  // the rest of the tab show is said instead, with where TRYBE MVP Plus is.
  const plusNote = (
    <div id="ww-plus" className="scroll-mt-24">
      <PlusLocked k="working" intro="You are on TRYBE MVP Free: it shows the top creators above. The rest of this page is locked." />
    </div>
  )
  const gallery = part === 'creators' ? null : part === 'free' ? plusNote : <><TrybeAdsGallery isAdmin={isAdmin} scoutVersion={scoutVersion} canRead={canRead} topBrands={topBrands} category={data ? cat : null} /><TrybeHookLibrary /></>
  if (!canRead) {
    return (
      <div className="space-y-7">
        <div className={tile} style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}><p className="text-[14px] font-semibold">{part === 'creators' ? 'Top creators' : <>What&rsquo;s working</>} needs SCOUT on TRYBE</p><p className="text-[13px] mt-1" style={soft}>Install SCOUT, allow it on TRYBE and sign in to TRYBE in this browser. MVP then reads TRYBE&rsquo;s Top 100, how those videos open and who made them.</p></div>
        {gallery}
      </div>
    )
  }
  if (error) {
    return (
      <div className="space-y-7">
        <div className={tile} style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
          <p className="text-[13px] inline-flex items-start gap-1.5" style={{ color: AMBER }}><AlertTriangle size={14} className="mt-0.5 shrink-0" /> {error}</p>
          <button onClick={() => void load(true)} className="mt-2 self-start inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[13px] font-semibold" style={{ border: '1px solid var(--border)' }}><RotateCcw size={12} /> Try again</button>
        </div>
        {gallery}
      </div>
    )
  }
  if (!data) {
    return <p className="text-[13px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={13} className="animate-spin" /> {progress && progress.of ? `Reading the words of TRYBE's top ${progress.of} videos` : 'Reading TRYBE’s Top 100 through SCOUT...'}</p>
  }

  return (
    <div className="space-y-7">
      {/* WHY THE TOP 100 WINS: the templates every script writer uses (lib/trybe-templates). */}
      {part !== 'creators' && <TrybeTemplates />}
      {playing && <ExamplePlayer entry={playing} isAdmin={isAdmin} onClose={() => setPlaying(null)} />}
      <div data-tour="work-bar" className="flex flex-wrap items-center gap-2">
        {!creatorsOnly && <nav className="flex flex-wrap gap-1.5" aria-label="On this tab">
          {[['ww-glance', 'At a glance'], ['ww-hooks', 'Hooks'], ['ww-lengths', 'Video lengths'], ['ww-creators', 'Top creators'], ['ww-ads', 'Longest running ads'], ['ww-library', 'Hook library']].map(([id, label]) => (
            <a key={id} href={`#${id}`} className="rounded-full px-3 py-1 text-[13px] font-semibold border hover:border-[#7C3AED]/50" style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>{label}</a>
          ))}
        </nav>}
        <label className="ml-auto inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[13px] w-full sm:w-auto" style={{ borderColor: searching ? PURPLE : 'var(--border)' }}>
          <Search size={14} style={soft} aria-hidden />
          <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setMeIds([]); setFindNote(null) }} placeholder="Search a creator by name or @username" aria-label="Search a creator by name or @username"
            className="bg-transparent outline-none min-w-0 flex-1 sm:w-[17rem]" style={{ color: 'var(--text)' }} />
        </label>
        <button onClick={() => void findMe()} disabled={finding} className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[13px] font-semibold" style={{ borderColor: 'var(--border)', color: PURPLE }} title="Find yourself in TRYBE’s Top 100 by your TRYBE username">
          {finding ? <Loader2 size={12} className="animate-spin" /> : <UserRound size={13} />} Find me
        </button>
        <label className="inline-flex items-center gap-1.5 rounded-lg border pl-2.5 pr-1.5 py-1.5 text-[13px]" style={{ borderColor: cat ? PURPLE : 'var(--border)' }}>
          <span style={soft}>Category</span>
          <select value={cat ?? ''} onChange={(e) => { setCat(e.target.value || null); setCreatorsShown(CREATORS_SHOWN) }} aria-label="Category" className="bg-transparent font-semibold outline-none cursor-pointer max-w-[14rem]" style={{ color: cat ? PURPLE : 'var(--text)' }}>
            <option value="" style={{ background: 'var(--surface-2)', color: 'var(--text)' }}>All categories</option>
            {catOptions.map((c) => <option key={c.name} value={c.name} style={{ background: 'var(--surface-2)', color: 'var(--text)' }}>{c.name} ({c.n})</option>)}
          </select>
        </label>
        {creatorsOnly && <button onClick={() => void load(true)} className="inline-flex items-center gap-1 text-[13px] font-semibold" style={{ color: PURPLE }}><RotateCcw size={12} /> Read again</button>}
      </div>
      {findNote && <p className="text-[13px] -mt-4" style={{ color: findNote.tone === 'warn' ? AMBER : 'var(--text-soft)' }}>{findNote.text}{findNote.tone === 'info' && meIds.length > 0 && !askMine && <> <button type="button" onClick={() => { setMineDraft(''); setAskMine(true) }} className="font-semibold underline" style={{ color: PURPLE }}>Not you?</button></>}</p>}
      {askMine && (
        <form onSubmit={(e) => { e.preventDefault(); void checkMine() }} className="flex flex-wrap items-center gap-2 -mt-2">
          <label className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[13px]" style={{ borderColor: PURPLE }}>
            <span style={soft}>Your TRYBE username</span>
            <input value={mineDraft} onChange={(e) => setMineDraft(e.target.value)} placeholder="@username" aria-label="Your TRYBE username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              className="bg-transparent outline-none min-w-0 w-[11rem]" style={{ color: 'var(--text)' }} />
          </label>
          <button type="submit" disabled={checkingMine || !mineDraft.trim()} className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[13px] font-semibold text-white disabled:opacity-50" style={{ background: PURPLE }}>
            {checkingMine ? <Loader2 size={12} className="animate-spin" /> : <UserRound size={13} />} Check on TRYBE
          </button>
          <button type="button" onClick={() => setAskMine(false)} className="text-[13px] font-semibold" style={soft}>Cancel</button>
        </form>
      )}
      {searching && (
        <CreatorResults q={q} ids={meIds} creators={allCreators} catPlaces={catPlaces} entries={data.entries} days={days} loading={daysLoading}
          websiteOf={websiteOf} onPlay={setPlaying} onClear={clearSearch} />
      )}

      {!creatorsOnly && <div id="ww-glance" className="flex flex-wrap items-baseline gap-2 scroll-mt-24">
        <h2 className="text-[22px] font-semibold tracking-tight">TRYBE&rsquo;s Top 100 at a glance{cat ? `: ${cat}` : ''}</h2>
        <span className="text-[13px]" style={soft}>read {new Date(data.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
        <button onClick={() => void load(true)} className="ml-auto inline-flex items-center gap-1 text-[13px] font-semibold" style={{ color: PURPLE }}><RotateCcw size={12} /> Read again</button>
      </div>}
      {cat && entries.length === 0 && <p className="text-[13px]" style={soft}>No Top 100 video right now is from a brand in {cat}. <button onClick={() => setCat(null)} className="font-semibold underline" style={{ color: PURPLE }}>Show all categories</button></p>}

      {!creatorsOnly && (<>
      <div data-tour="work-glance" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Glance color={HOOK_TYPES.find((h) => h.type === top?.type)?.color || PURPLE} label="Most common opening"
          big={top && top.n ? `${Math.round(top.share * 100)}%` : 'Not read'}
          title={top && top.n ? HOOK_TYPES.find((h) => h.type === top.type)?.label || '' : ''}
          sub={top && top.n ? `${top.n} of ${top.of} openings MVP has the words for${data.waiting ? `; ${data.waiting} more are being transcribed` : ''}` : `MVP has the words of none of the ${data.tried} videos yet${data.waiting ? `; ${data.waiting} are being transcribed` : ''}.`} />
        <Glance color="#0E7490" label="Typical length" big={lengths ? `${lengths.low} to ${lengths.high}s` : 'Not shared'}
          title={lengths ? 'Where the middle half lands' : ''} sub={lengths ? `${lengths.n} Top 100 videos with a length` : 'TRYBE did not send video lengths with its Top 100.'} />
        <Glance color="#16A34A" label="New to the Top 100" big={newToTop ? `${newToTop.length} brand${newToTop.length === 1 ? '' : 's'}` : 'Not counted'}
          title={newToTop ? 'In the last 7 days' : ''} sub={newToTop ? (newToTop.slice(0, 3).map((b) => b.name).join(', ') || 'None this week') : 'Open What changed once to count them.'} />
        <Glance color="#DB2777" label="Brands in it" big={String(brands)} title="Brands with a Top 100 video" sub={cat ? `${entries.length} of the ${data.entries.length} Top 100 videos are in ${cat}` : `${data.entries.length} videos in TRYBE's Top 100 right now`} />
      </div>

      <section id="ww-hooks" className="scroll-mt-24">
        <div className="flex flex-wrap items-baseline gap-2">
          <h2 className="text-[22px] font-semibold tracking-tight">How the top videos open</h2>
          <span className="text-[12px] font-semibold rounded-full px-2 py-0.5" style={{ background: 'rgb(var(--brand-rgb) / 0.10)', color: PURPLE }}>{lineList.length} openings</span>
        </div>
        <p className="text-[13px] mt-0.5" style={soft}>The first line of the videos TRYBE picked for its Top 100. Press a kind to see examples of it.</p>
        {lineList.length === 0 ? (
          // The words come from MVP's own copy (top_lines), written down from
          // each video: when there are none, it is MVP that has not got them.
          <p className="text-[13px] mt-3" style={soft}>{data?.waiting
            ? `MVP is still writing down the words of these videos (${data.waiting} to go), so it cannot count how they open yet. Check back tomorrow, or watch a few from the Top 100 on TRYBE and note their first 2 seconds.`
            : 'MVP does not have the words of these videos yet, so it cannot count how they open. Watch a few from the Top 100 on TRYBE and note their first 2 seconds.'}</p>
        ) : (
          <div className="mt-3 grid gap-3 grid-cols-2 lg:grid-cols-5">
            {HOOK_TYPES.map((h) => {
              const c = counts.find((x) => x.type === h.type)!
              const on = pick === h.type
              return (
                <button key={h.type} onClick={() => setPick(on ? null : h.type)} aria-pressed={on} className="text-left rounded-2xl border px-4 py-3.5 transition-colors"
                  style={{ borderColor: on ? h.color : 'var(--border)', background: 'var(--surface)' }}>
                  <p className="text-[14px] font-semibold leading-snug">{h.label}</p>
                  <p className="text-[12px] mt-0.5 min-h-[2.5em]" style={soft}>{h.says}</p>
                  <p className="text-[26px] font-semibold mt-1 tabular-nums" style={{ color: h.color }}>{Math.round(c.share * 100)}%</p>
                  <span className="block h-1.5 rounded-full mt-1" style={{ background: 'var(--border)' }}><span className="block h-1.5 rounded-full" style={{ width: `${Math.max(2, Math.round(c.share * 100))}%`, background: h.color }} /></span>
                  <p className="text-[12px] mt-1.5 tabular-nums" style={soft}>{c.n} of {c.of}</p>
                </button>
              )
            })}
          </div>
        )}
        {examples.length > 0 && (
          <div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {examples.map((e) => (
              <article key={e.id} className="rounded-2xl border p-3 flex gap-3" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
                <button type="button" onClick={() => e.video && setPlaying(e)} disabled={!e.video} aria-label={`Watch the ${e.brandName || 'TRYBE'} example`} className="relative shrink-0 w-[84px] rounded-xl overflow-hidden border" style={{ aspectRatio: '9 / 16', borderColor: 'var(--border)', background: 'rgba(0,0,0,0.05)' }} title="Watch it">
                  {e.thumbnail
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={e.thumbnail} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover" />
                    : <span className="absolute inset-0 flex items-center justify-center text-[11px]" style={soft}>No cover</span>}
                </button>
                <div className="min-w-0 flex flex-col">
                  <p className="text-[14px] font-semibold leading-snug">&ldquo;{data.lines[e.id as string]}&rdquo;</p>
                  <p className="mt-1.5 text-[13px] flex flex-wrap items-center gap-1.5">
                    <b>{e.brandName || 'A brand'}</b>
                    {e.rank != null && <span className="text-[11px] font-semibold rounded-full px-1.5 py-0.5" style={{ background: 'rgb(var(--brand-rgb) / 0.10)', color: PURPLE }}>TRYBE #{e.rank}</span>}
                  </p>
                  <p className="text-[12px]" style={soft}>{[e.category, e.creator ? `Creator: ${e.creator}` : null].filter(Boolean).join(' · ')}</p>
                  {e.video && <button type="button" onClick={() => setPlaying(e)} className="mt-auto pt-1.5 inline-flex items-center gap-1 text-[13px] font-semibold self-start" style={{ color: PURPLE }}><Play size={12} /> Watch this example</button>}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {byCategory.length > 0 && (
        <section id="ww-lengths" className="scroll-mt-24">
          <h2 className="text-[22px] font-semibold tracking-tight">Video length by category</h2>
          <p className="text-[13px] mt-0.5" style={soft}>Where the middle half of the Top 100 videos land, on a 0 to 75 second scale. Not a target, just where they fall.</p>
          <div className="mt-3 rounded-2xl border" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
            <table className="w-full text-[13px]">
              <tbody>
                {byCategory.map(({ cat: c, mid }) => (
                  <tr key={c} className="border-t first:border-t-0" style={{ borderColor: 'var(--border)', ...(cat && c.toLowerCase() === cat.toLowerCase() ? { background: 'rgb(var(--brand-rgb) / 0.06)' } : {}) }}>
                    <td className="px-4 py-2.5 font-semibold w-[34%]">{c}</td>
                    <td className="py-2.5 w-[42%]"><span className="block relative h-2 rounded-full" style={{ background: 'var(--border)' }}><span className="absolute h-2 rounded-full" style={{ left: `${Math.min(100, (mid!.low / 75) * 100)}%`, width: `${Math.max(2, Math.min(100, ((mid!.high - mid!.low) / 75) * 100))}%`, background: PURPLE }} /></span></td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{mid!.low} to {mid!.high}s</td>
                    <td className="pr-4 py-2.5 text-right tabular-nums" style={soft}>{mid!.n} videos</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      </>)}
      {/* TOP CREATORS (Seb, 2026-10-17: "do ... four"): who is behind the Top 100. */}
      <section id="ww-creators" className="scroll-mt-24">
        <div className="flex flex-wrap items-baseline gap-2">
          <h2 className="text-[22px] font-semibold tracking-tight">Top creators in TRYBE&rsquo;s Top 100</h2>
          {creators.length > 0 && <span className="text-[12px] font-semibold rounded-full px-2 py-0.5" style={{ background: 'rgb(var(--brand-rgb) / 0.10)', color: PURPLE }}>{creators.length} creator{creators.length === 1 ? '' : 's'}</span>}
        </div>
        <p className="text-[13px] mt-0.5" style={soft}>The creators with the most videos TRYBE picked for its Top 100 right now{cat ? ` in ${cat}` : ''}, their best place, the brands, and the videos to watch.{creators.some((c) => c.sales) ? ' Sales ranges are TRYBE’s own.' : ''} Search a name or @username above to find anyone in it.</p>
        <div className="mt-1"><TrackingLine days={days} failed={daysFailed} /></div>
        {creators.length === 0 ? (
          <p className="text-[13px] mt-3" style={soft}>{entries.length ? 'TRYBE did not say who made these videos, so MVP cannot list the creators.' : 'No Top 100 videos to list creators from.'}</p>
        ) : (
          <ol className="mt-3 rounded-2xl border divide-y overflow-hidden" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
            {creators.slice(0, creatorsShown).map((c, i) => (
              <li key={`${c.handle || c.name}-${i}`} className="px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2" style={{ borderColor: 'var(--border)' }}>
                <span className="w-7 h-7 rounded-full inline-flex items-center justify-center text-[13px] font-semibold tabular-nums shrink-0" style={i < 3 ? { background: PURPLE, color: '#fff' } : { background: 'var(--surface-2)', color: 'var(--text-2)' }}>{i + 1}</span>
                {c.avatar
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={c.avatar} alt="" loading="lazy" className="w-10 h-10 rounded-full object-cover border shrink-0" style={{ borderColor: 'var(--border)' }} />
                  : <span className="w-10 h-10 rounded-full inline-flex items-center justify-center shrink-0" style={{ background: 'rgb(var(--brand-rgb) / 0.12)', color: PURPLE }}><Users size={16} /></span>}
                <div className="min-w-[9rem] flex-1">
                  <p className="text-[14px] font-semibold leading-tight">{c.name}</p>
                  {c.handle && c.handle.toLowerCase() !== c.name.toLowerCase() && <p className="text-[13px]" style={soft}>@{c.handle}</p>}
                  {c.sales && <p className="text-[12px] font-semibold" style={{ color: '#16A34A' }}>TRYBE sales range: {c.sales}</p>}
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[12px] font-semibold rounded-full px-2 py-0.5 tabular-nums" style={{ background: 'rgba(219,39,119,0.10)', color: '#DB2777' }}>{c.videos} video{c.videos === 1 ? '' : 's'}</span>
                  {c.best != null && <span className="text-[12px] font-semibold rounded-full px-2 py-0.5 tabular-nums" style={{ background: 'var(--surface-2)', color: 'var(--text-2)' }}>Best #{c.best}</span>}
                </div>
                <div className="flex flex-wrap items-center gap-2 min-w-[10rem] flex-1">
                  {c.brands.slice(0, 3).map((b) => (
                    <span key={b.name} className="inline-flex items-center gap-1.5 text-[13px] font-semibold">
                      <BrandMark name={b.name} website={(b.id && brief[b.id]?.website) || brief[`name:${b.name.toLowerCase()}`]?.website || null} size={22} />{b.name}
                    </span>
                  ))}
                  {c.brands.length > 3 && <span className="text-[12px]" style={soft}>+{c.brands.length - 3} more</span>}
                </div>
                <div className="flex gap-1.5">
                  {c.clips.slice(0, 3).map((v, k) => (
                    <button type="button" key={`${v.id || k}`} onClick={() => { const full = entries.find((x) => x.id && x.id === v.id); if (full?.video || v.video) setPlaying(full ?? { id: v.id, rank: v.rank, brandId: null, brandName: v.brand, brandLogo: null, category: null, creator: c.name, thumbnail: v.thumbnail, video: v.video, seconds: null }) }} title={`Watch ${v.brand || 'this video'}${v.rank ? `, TRYBE #${v.rank}` : ''}`}
                      className="relative w-[46px] rounded-lg overflow-hidden border shrink-0" style={{ aspectRatio: '9 / 16', borderColor: 'var(--border)', background: 'var(--surface-2)' }}>
                      {v.thumbnail
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={v.thumbnail} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover" />
                        : null}
                      <span className="absolute inset-0 flex items-center justify-center"><span className="w-5 h-5 rounded-full inline-flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.55)', color: '#fff' }}><Play size={10} /></span></span>
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ol>
        )}
        {creators.length > creatorsShown && <button onClick={() => setCreatorsShown((n) => n + 25)} className="mt-2 text-[13px] font-semibold" style={{ color: PURPLE }}>Show more ({creators.length - creatorsShown} left)</button>}
      </section>

      {/* THE MVP CREATOR RANKING IS SHELVED (Seb, 2026-12-21: "we just keep the top 100 ... we're going to shelve the shared ranking"). Its code stays (components/labs/TrybeRanking); nothing leads to it. */}

      {gallery}

      {isAdmin && part !== 'free' && <TrybeRankCheck entries={data.entries} />}

      {isAdmin && <p className="text-[11px]" style={soft}>Admin: TRYBE&rsquo;s Top 100 answer had {data.keys}. {creatorsOnly ? 'Top creators asks for no words, so none were read.' : <>Words from MVP&rsquo;s shared copy for {Object.keys(data.lines).length} of {data.tried} videos{data.waiting ? `, ${data.waiting} waiting to be transcribed` : ''}.</>} Top creators grouped by TRYBE&rsquo;s creator id: {grouped.id}, by username: {grouped.username}, by name: {grouped.name}{grouped.id === 0 && allCreators.length ? ' (TRYBE sent no creator id MVP could find)' : ''}.{data.fields ? ` First entry fields: ${data.fields}.` : ''}{daysFailed ? ` Saved days not read: ${daysFailed}.` : days?.note ? ` Saved days: ${days.note}` : ''}{daySaved ? ` This read: ${daySaved}.` : ''}</p>}
    </div>
  )
}

function Glance({ color, label, big, title, sub }: { color: string; label: string; big: string; title: string; sub: string }) {
  return (
    <div className="rounded-2xl border px-5 py-4" style={{ borderColor: 'var(--border)', background: 'var(--surface)', borderTop: `4px solid ${color}` }}>
      <p className="text-[13px] font-semibold" style={{ color: 'var(--text-soft)' }}>{label}</p>
      <p className="text-[30px] font-semibold leading-tight mt-1 tabular-nums" style={{ color }}>{big}</p>
      {title && <p className="text-[14px] font-semibold mt-0.5">{title}</p>}
      <p className="text-[13px] mt-1" style={{ color: 'var(--text-soft)' }}>{sub}</p>
    </div>
  )
}

/** WATCH THE WHOLE VIDEO (Seb, 2026-10-24: "when i click on watch example i
 *  can always only see the first 3 seconds"). Plays in the page, trying each
 *  link TRYBE sent, the whole file first: a link that ends well before
 *  TRYBE's own length (or within six seconds when TRYBE gives none) moves on
 *  to the next. When every link is that short, the longest plays and the
 *  player says TRYBE shares only that much, never as if it were the video. */
function ExamplePlayer({ entry, isAdmin, onClose }: { entry: TopVideoEntry; isAdmin: boolean; onClose: () => void }) {
  const links = entry.videos?.length ? entry.videos : entry.video ? [{ url: entry.video, from: 'video' }] : []
  const want = entry.seconds && entry.seconds > 8 ? entry.seconds - 2 : 6
  const [at, setAt] = useState(0)
  const [lengths, setLengths] = useState<Record<number, number | 'failed'>>({})
  const settled = useRef(false)
  const [final, setFinal] = useState(false)
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  /** Every link tried and none long enough: the longest that played. */
  const settle = (got: Record<number, number | 'failed'>) => {
    settled.current = true; setFinal(true)
    const best = Object.entries(got).filter(([, v]) => typeof v === 'number').sort((a, b) => (b[1] as number) - (a[1] as number))[0]
    if (best && Number(best[0]) !== at) setAt(Number(best[0]))
  }
  const tried = (v: number | 'failed') => {
    const got = { ...lengths, [at]: v }
    setLengths(got)
    if (settled.current) return
    if (typeof v === 'number' && v >= want) { settled.current = true; setFinal(true); return }
    if (at + 1 < links.length) setAt(at + 1)
    else settle(got)
  }
  const len = lengths[at]
  const short = final && typeof len === 'number' && len < want
  const allFailed = links.length > 0 && Object.keys(lengths).length === links.length && Object.values(lengths).every((v) => v === 'failed')
  const soft = { color: 'var(--text-soft)' }
  return (
    <div role="dialog" aria-modal="true" aria-label={`${entry.brandName || 'TRYBE'} example`} className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.6)' }} onClick={onClose}>
      <div className="relative rounded-2xl p-3 max-w-[420px] w-full space-y-2" style={{ background: 'var(--surface)' }} onClick={(ev) => ev.stopPropagation()}>
        <button type="button" onClick={onClose} aria-label="Close" className="absolute top-2 right-2 rounded-full p-1" style={{ background: 'var(--surface-2)' }}><X size={14} /></button>
        <p className="text-[13px] font-semibold pr-8">{entry.brandName || 'TRYBE'}{entry.rank ? `, TRYBE #${entry.rank}` : ''}{entry.creator ? ` · ${entry.creator}` : ''}</p>
        {links.length === 0 || allFailed
          ? <p className="text-[13px]" style={{ color: AMBER }}>This video did not play from the {links.length ? `${links.length} link${links.length === 1 ? '' : 's'}` : 'nothing'} TRYBE sent for it.</p>
          : <video key={links[at].url} src={links[at].url} poster={entry.thumbnail || undefined} controls autoPlay playsInline className="w-full rounded-xl max-h-[70vh] bg-black"
              onLoadedMetadata={(ev) => { const d = ev.currentTarget.duration; if (Number.isFinite(d)) tried(d) }} onError={() => tried('failed')} />}
        {short && <p className="text-[13px]" style={{ color: AMBER }}>TRYBE shares only the first {Math.round(len as number)} seconds of this video{entry.seconds ? ` (it runs ${entry.seconds} seconds)` : ''}, so that is all MVP can play.</p>}
        {links[at] && <a href={links[at].url} target="_blank" rel="noopener noreferrer" className="text-[12px] font-semibold" style={{ color: PURPLE }}>Open the video file in a new tab</a>}
        {isAdmin && links.length > 0 && (
          <p className="text-[11px]" style={soft}>Links TRYBE sent: {links.map((l, k) => `${l.from} ${lengths[k] === 'failed' ? '(did not play)' : typeof lengths[k] === 'number' ? `(${Math.round(lengths[k] as number)}s)` : '(not tried)'}`).join(', ')}{entry.seconds ? `. TRYBE's length: ${entry.seconds}s` : ''}</p>
        )}
      </div>
    </div>
  )
}
