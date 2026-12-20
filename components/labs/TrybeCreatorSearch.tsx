'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// FIND A CREATOR IN TRYBE'S TOP 100 (Seb, 2026-12-20). The results under the
// search box on Top creators: everyone in the Top 100 the page read just now
// whose name or @username matches, whatever category is picked, with their
// place overall and in each of their categories; and, from the copy MVP saves
// each day (migration 505, route action 'creator_days'), anyone found only on
// a saved day, when they were last in it, their best place and how they moved.
//
// What it never says: someone not found is "Not in TRYBE's Top 100 right
// now", never that they are doing badly or are not on TRYBE.

import { useEffect, useMemo, useState } from 'react'
import { Loader2, Play, Users } from 'lucide-react'
import type { TopVideoEntry } from '@/lib/trybe-working'
import type { TopCreator } from '@/lib/trybe-creators'
import { matchCreators, matchScore, normalizeSearch, liveMove, moveWords, type CreatorHistory, type HistorySummary, type Move } from '@/lib/trybe-creator-search'
import { BrandMark } from '@/components/labs/TrybeFinderControls'

const PURPLE = 'var(--accent)'
const SHOWN = 12

export interface CreatorDays {
  since: string | null
  summary: HistorySummary
  creators: CreatorHistory[]
  more: number
  partial: boolean
  /** Why the saved days could not be read, for the team. */
  note: string | null
}

/** UTC, the same day the server saves under. */
export const todayUtc = () => new Date().toISOString().slice(0, 10)
export const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString([], { month: 'short', day: 'numeric' })

/** The saved days for what was typed (or the member's TRYBE ids), asked a
 *  moment after typing stops. With nothing typed, only when tracking started. */
export function useCreatorDays(q: string, ids: string[], nonce = 0): { days: CreatorDays | null; loading: boolean; failed: string | null } {
  const [days, setDays] = useState<CreatorDays | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const term = normalizeSearch(q)
  const idKey = ids.join(',')
  useEffect(() => {
    const ask = term.length >= 2 || idKey.length > 0
    const ctl = new AbortController()
    let deadline: ReturnType<typeof setTimeout> | undefined
    // A newer search replaced this one: nothing it finds is shown.
    let gone = false
    const t = setTimeout(async () => {
      setLoading(true); setFailed(null)
      deadline = setTimeout(() => ctl.abort(), 20_000)
      try {
        const res = await fetch('/api/labs/trybe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'creator_days', q: ask ? term : '', ids: ask && idKey ? idKey.split(',') : [] }), signal: ctl.signal })
        const d = await res.json().catch(() => ({})) as Partial<CreatorDays> & { error?: string }
        if (gone) return
        if (!res.ok || !d.summary) { setFailed(d.error || `HTTP ${res.status}`); return }
        setDays({ since: d.since ?? null, summary: d.summary, creators: d.creators || [], more: d.more || 0, partial: !!d.partial, note: (d as { note?: string }).note ?? null })
      } catch (e) { if (!gone) setFailed(ctl.signal.aborted ? 'MVP took too long to read the saved days.' : e instanceof Error ? e.message : 'not read') }
      finally { clearTimeout(deadline); if (!gone) setLoading(false) }
    }, ask ? 350 : 0)
    return () => { gone = true; clearTimeout(t); clearTimeout(deadline); ctl.abort() }
  }, [term, idKey, nonce])
  return { days, loading, failed }
}

/** Since when MVP has kept the Top 100, said every time (Seb: "Always show
 *  the date tracking started"). */
export function TrackingLine({ days, failed }: { days: CreatorDays | null; failed: string | null }) {
  const soft = { color: 'var(--text-soft)' }
  if (!days) return <p className="text-[12.5px]" style={soft}>{failed ? 'MVP could not check just now since when it has saved TRYBE’s Top 100. Search still finds everyone in it right now.' : 'Checking since when MVP has saved TRYBE’s Top 100...'}</p>
  if (!days.since) return <p className="text-[12.5px]" style={soft}>MVP saves one copy of TRYBE&rsquo;s Top 100 a day, starting with its next daily read. A creator&rsquo;s days in it, best place and moves show from then.</p>
  return (
    <p className="text-[12.5px]" style={soft}>
      MVP has saved TRYBE&rsquo;s Top 100 since <b style={{ color: 'var(--text)' }}>{fmtDay(days.since)}</b>, {days.summary.saved30} of the last 30 days{days.summary.latest ? `, the latest on ${fmtDay(days.summary.latest)}` : ''}. A day MVP did not save counts as not saved, never as out of the Top 100.
    </p>
  )
}

type Joined = { live: TopCreator; hist: CreatorHistory | null }

export default function CreatorResults({ q, ids, creators, catPlaces, entries, days, loading, websiteOf, onPlay, onClear }: {
  q: string
  ids: string[]
  /** Every creator in the Top 100 read just now, all categories, in place order. */
  creators: TopCreator[]
  /** Each category's places (lib/trybe-creators placesByCategory). */
  catPlaces: Map<string, { name: string; of: number; places: Map<string, number> }>
  entries: TopVideoEntry[]
  days: CreatorDays | null
  loading: boolean
  websiteOf: (b: { id: string | null; name: string }) => string | null
  onPlay: (e: TopVideoEntry) => void
  onClear: () => void
}) {
  const soft = { color: 'var(--text-soft)' }
  const today = todayUtc()
  const live = useMemo(() => matchCreators(creators, q, ids), [creators, q, ids])
  // Only saved creators this search matches: an answer for the last thing
  // typed is never shown under the next.
  const saved = useMemo(() => (days?.creators || []).filter((h) => matchScore({ name: h.name, handle: h.username }, q) > 0 || (!!h.id && ids.includes(h.id))), [days, q, ids])
  const joined: Joined[] = useMemo(() => {
    const hs = saved
    return live.map((c) => {
      const byKey = hs.find((h) => h.key === c.key)
      const byUser = !byKey && c.handle ? hs.find((h) => h.username && h.username.toLowerCase() === c.handle!.toLowerCase()) : undefined
      const byId = !byKey && !byUser && c.id ? hs.find((h) => h.id === c.id) : undefined
      return { live: c, hist: byKey || byUser || byId || null }
    })
  }, [live, saved])
  const onlySaved = useMemo(() => {
    const used = new Set(joined.map((j) => j.hist?.key).filter(Boolean))
    return saved.filter((h) => !used.has(h.key))
  }, [joined, saved])
  const summary = days?.summary ?? null
  const history = !!summary && !!summary.latest

  const nothing = live.length === 0 && onlySaved.length === 0
  return (
    <section aria-label="Creator search results" className="rounded-2xl border p-4 space-y-3" style={{ borderColor: PURPLE, background: 'var(--surface)' }}>
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="text-[16px] font-bold">{ids.length && !q ? 'You in TRYBE’s Top 100' : `Creators matching “${q}”`}</h3>
        {!nothing && <span className="text-[12px]" style={soft}>{live.length} in the Top 100 right now{onlySaved.length ? `, ${onlySaved.length} more on days MVP saved` : ''}</span>}
        <button onClick={onClear} className="ml-auto text-[12.5px] font-semibold" style={{ color: PURPLE }}>Clear search</button>
      </div>

      {nothing && !loading && <p className="text-[14px] font-semibold">Not in TRYBE&rsquo;s Top 100 right now.</p>}
      {nothing && loading && <p className="text-[13px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={13} className="animate-spin" /> Not in the Top 100 read just now. Checking the days MVP saved...</p>}

      {joined.slice(0, SHOWN).map(({ live: c, hist }) => {
        const move = summary ? liveMove(c.place, hist, summary, today) : null
        const moveText = move ? moveWords(move, today, today, fmtDay) : null
        const bestEver = hist?.bestPlace != null ? Math.min(hist.bestPlace, c.place) : c.place
        const clips = entries.filter((e) => c.clips.some((v) => v.id && v.id === e.id))
        return (
          <article key={c.key} className="rounded-xl border p-3 space-y-2" style={{ borderColor: 'var(--border)' }}>
            <Head avatar={c.avatar} name={c.name} handle={c.handle} badge="In TRYBE’s Top 100 right now" />
            <div className="flex flex-wrap gap-1.5">
              <Stat strong label="Overall" value={`#${c.place} of ${creators.length} top creators`} />
              {c.best != null && <Stat label="Best video" value={`TRYBE #${c.best}`} />}
              <Stat label="Videos in the Top 100" value={String(c.videos)} />
              {c.sales && <Stat label="TRYBE sales range" value={c.sales} />}
            </div>
            {c.categories.length > 0 && (
              <p className="text-[12.5px] flex flex-wrap gap-x-3 gap-y-1">
                {c.categories.map((cat) => {
                  const cp = catPlaces.get(cat.toLowerCase())
                  const p = cp?.places.get(c.key)
                  return <span key={cat}><span style={soft}>In {cat}:</span> <b className="tabular-nums">{p ? `#${p} of ${cp!.of} creator${cp!.of === 1 ? '' : 's'}` : 'not placed'}</b></span>
                })}
              </p>
            )}
            <Brands brands={c.brands} websiteOf={websiteOf} />
            {history && (
              <p className="text-[12.5px] flex flex-wrap gap-x-3 gap-y-1" style={soft}>
                <span>Best place ever: <b style={{ color: 'var(--text)' }}>#{bestEver}</b>{hist?.bestPlace != null && hist.bestPlace < c.place && hist.bestPlaceDay ? ` on ${fmtDay(hist.bestPlaceDay)}` : ''}</span>
                <span>In the Top 100 on <b style={{ color: 'var(--text)' }}>{hist?.days30 ?? 0} of {summary!.saved30}</b> saved day{summary!.saved30 === 1 ? '' : 's'} in the last 30{summary!.latest !== today ? ', not counting today' : ''}</span>
                {moveText && <MoveText move={move as Move} text={moveText} />}
              </p>
            )}
            <Clips clips={clips.length ? clips : []} fallback={c.clips} name={c.name} onPlay={onPlay} />
          </article>
        )
      })}
      {joined.length > SHOWN && <p className="text-[12.5px]" style={soft}>{joined.length - SHOWN} more match. Type more of the name to narrow it.</p>}

      {onlySaved.slice(0, SHOWN).map((h) => {
        const moveText = summary ? moveWords(h.move, summary.latest, today, fmtDay) : null
        return (
          <article key={h.key} className="rounded-xl border p-3 space-y-2" style={{ borderColor: 'var(--border)' }}>
            <Head avatar={h.avatar} name={h.name} handle={h.username} badge={null} />
            <p className="text-[13px]"><b>Not in TRYBE&rsquo;s Top 100 right now.</b> Last seen {fmtDay(h.lastSeen)}{h.lastPlace != null ? <>, at #{h.lastPlace} among top creators</> : null}{h.lastBest != null ? <> with a video at TRYBE #{h.lastBest}</> : null}.</p>
            <p className="text-[12.5px] flex flex-wrap gap-x-3 gap-y-1" style={soft}>
              {h.bestPlace != null && <span>Best place ever: <b style={{ color: 'var(--text)' }}>#{h.bestPlace}</b>{h.bestPlaceDay ? ` on ${fmtDay(h.bestPlaceDay)}` : ''}</span>}
              {summary && <span>In the Top 100 on <b style={{ color: 'var(--text)' }}>{h.days30} of {summary.saved30}</b> saved day{summary.saved30 === 1 ? '' : 's'} in the last 30</span>}
              {moveText && <MoveText move={h.move} text={moveText} />}
            </p>
            {h.lastCategories.length > 0 && <p className="text-[12.5px]"><span style={soft}>Categories on {fmtDay(h.lastSeen)}:</span> {h.lastCategories.join(', ')}</p>}
            <Brands brands={h.lastBrands.map((name) => ({ id: null, name }))} websiteOf={websiteOf} label={`Brands on ${fmtDay(h.lastSeen)}`} />
          </article>
        )
      })}
      {(onlySaved.length > SHOWN || (days?.more ?? 0) > 0) && <p className="text-[12.5px]" style={soft}>More creators on saved days match. Type more of the name to narrow it.</p>}
      {days?.partial && <p className="text-[12.5px]" style={soft}>So many saved days match this search that MVP read the most recent ones only. Type more of the name to see every day.</p>}
      {!nothing && loading && <p className="text-[12.5px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={12} className="animate-spin" /> Checking the days MVP saved...</p>}

      {!nothing && <p className="text-[12px]" style={soft}>How places are counted: among the creators in TRYBE&rsquo;s Top 100 right now, the one with the most videos in it comes first, and between creators with the same number, the one whose best video is placed higher. A category place counts only the creators with a video in that category. Best place ever and days in the Top 100 come from the days MVP saved.</p>}
    </section>
  )
}

function Head({ avatar, name, handle, badge }: { avatar: string | null; name: string; handle: string | null; badge: string | null }) {
  // A saved photo link TRYBE no longer serves shows the plain mark, not a broken picture.
  const [broken, setBroken] = useState(false)
  return (
    <div className="flex items-center gap-3">
      {avatar && !broken
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={avatar} alt="" loading="lazy" onError={() => setBroken(true)} className="w-11 h-11 rounded-full object-cover border shrink-0" style={{ borderColor: 'var(--border)' }} />
        : <span className="w-11 h-11 rounded-full inline-flex items-center justify-center shrink-0" style={{ background: 'rgb(var(--brand-rgb) / 0.12)', color: PURPLE }}><Users size={17} /></span>}
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold leading-tight">{name || (handle ? `@${handle}` : 'A creator')}</p>
        {handle && handle.toLowerCase() !== (name || '').toLowerCase() && <p className="text-[12.5px]" style={{ color: 'var(--text-soft)' }}>@{handle}</p>}
      </div>
      {badge && <span className="text-[11.5px] font-bold rounded-full px-2 py-0.5" style={{ background: 'rgba(22,163,74,0.12)', color: '#15803D' }}>{badge}</span>}
    </div>
  )
}

function Stat({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <span className="text-[12.5px] rounded-lg px-2 py-1 tabular-nums" style={strong ? { background: 'rgb(var(--brand-rgb) / 0.10)', color: PURPLE } : { background: 'var(--surface-2)', color: 'var(--text-2)' }}>
      {label}: <b>{value}</b>
    </span>
  )
}

function MoveText({ move, text }: { move: Move; text: string }) {
  const color = move.kind === 'up' ? '#15803D' : 'var(--text)'
  return <span style={{ color }}><b>{text}</b></span>
}

function Brands({ brands, websiteOf, label }: { brands: Array<{ id: string | null; name: string }>; websiteOf: (b: { id: string | null; name: string }) => string | null; label?: string }) {
  if (!brands.length) return null
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      {label && <span className="text-[12.5px]" style={{ color: 'var(--text-soft)' }}>{label}:</span>}
      {brands.map((b) => (
        <span key={b.name} className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold">
          <BrandMark name={b.name} website={websiteOf(b)} size={20} />{b.name}
        </span>
      ))}
    </div>
  )
}

function Clips({ clips, fallback, name, onPlay }: { clips: TopVideoEntry[]; fallback: TopCreator['clips']; name: string; onPlay: (e: TopVideoEntry) => void }) {
  const list = fallback.slice(0, 8)
  if (!list.length) return null
  return (
    <div className="flex flex-wrap gap-1.5">
      {list.map((v, k) => {
        const full = clips.find((x) => x.id && x.id === v.id)
        const play = full ?? { id: v.id, rank: v.rank, brandId: null, brandName: v.brand, brandLogo: null, category: null, creator: name, thumbnail: v.thumbnail, video: v.video, seconds: null }
        return (
          <button type="button" key={`${v.id || k}`} onClick={() => { if (play.video) onPlay(play) }} disabled={!play.video} title={`Watch ${v.brand || 'this video'}${v.rank ? `, TRYBE #${v.rank}` : ''}`}
            className="relative w-[52px] rounded-lg overflow-hidden border shrink-0" style={{ aspectRatio: '9 / 16', borderColor: 'var(--border)', background: 'var(--surface-2)' }}>
            {v.thumbnail
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={v.thumbnail} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover" />
              : null}
            <span className="absolute inset-0 flex items-center justify-center"><span className="w-5 h-5 rounded-full inline-flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.55)', color: '#fff' }}><Play size={10} /></span></span>
            {v.rank != null && <span className="absolute bottom-0 inset-x-0 text-[10px] font-bold text-center" style={{ background: 'rgba(0,0,0,0.55)', color: '#fff' }}>#{v.rank}</span>}
          </button>
        )
      })}
    </div>
  )
}
