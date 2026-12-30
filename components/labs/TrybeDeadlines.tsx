'use client'

// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// DEADLINES, UNDER HOME (Seb, 2026-12-02: "we also need a better way of
// seeing deadlines .. call it Deadlines and have it a sub menu of Home ..
// super important and needs to be prominent .. when users have multiple
// brands we need to be able to alert them of submission deadlines easily
// and quickly and very visually").
//
// Every sample video still owed to a brand (lib/trybe-deadline-board):
//   the count in each bucket (late, today, next 3 days, this week, later),
//   big and coloured, each one a filter;
//   the next 14 days as a strip, late first, each day with its count;
//   then every sample by date or by brand, each with its countdown and what
//   to do: make the videos, upload them, ask the brand for more time, or
//   mark it sent.
// Read from TRYBE through SCOUT when it can (and kept for the menu, Today
// and the phone), else as MVP kept it last time, and said which.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, RotateCcw, AlertTriangle, Check, CalendarClock, Clapperboard, UploadCloud, MessageCircle, CircleCheck, Undo2, PenLine, ChevronRight, PackageX } from 'lucide-react'
import { neverKeys, isForgotten, neverCameNote, forgottenWords, FORGET_WORDS } from '@/lib/trybe-sample-never'
import { requestTrybeApi } from '@/lib/extension-frame'
import { sampleStage } from '@/lib/trybe-brand-page'
import { readSampleDeadlines, moreTimeNote, sampleScoreOf, type SampleDeadline, type SampleScore } from '@/lib/trybe-sample-deadlines'
import { scoreLine, scoreLift, needsAttention, samplePill, type PillTone } from '@/lib/trybe-look'
import { StatusPill } from '@/components/labs/trybe-look'
import { ScoreRing } from '@/components/labs/trybe-ui'
import { settleWithTrybe } from '@/lib/trybe-sample-settle'
import { asSampleScore, applyTrybeDue, trybeAttentionRows } from '@/lib/trybe-sample-score'
import { readTrybeScore, scoreReadNote, type TrybeScoreResult } from '@/components/labs/trybe-sample-score-read'
import { deadlineItems, bucketCounts, headline, countdownWords, dueLine, deadlineStrip, byBrand, initials, BUCKETS, BUCKET_WORDS, BUCKET_COLOR, type Bucket, type DeadlineItem, type SavedSample } from '@/lib/trybe-deadline-board'

const ACCENT = 'var(--accent)'
const GREEN = '#16A34A'
const card = 'rounded-2xl border p-5'
const cardStyle = { borderColor: 'var(--border)', background: 'var(--surface)' }
const soft = { color: 'var(--text-soft)' }
const btn = 'inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-semibold disabled:opacity-50'
const tint = (hex: string, a: number) => `${hex}${Math.round(a * 255).toString(16).padStart(2, '0')}`

type Live = Array<SampleDeadline & { cancelled?: boolean }>
type Filter = { kind: 'bucket'; b: Bucket } | { kind: 'day'; key: string; label: string } | null

export default function TrybeDeadlines({ canRead, onMake, onScripts, onUpload, onAsk, onDue, onWeek }: {
  /** SCOUT can read TRYBE: the deadlines are read fresh. */
  canRead: boolean
  onMake?: (s: { brandId: string | null; brand: string; product: string }) => void
  /** Write the brand's scripts (every plan; the Video Builder is Plus and Pro). */
  onScripts?: (s: { brandId: string | null; brand: string; product: string }) => void
  onUpload?: () => void
  onAsk?: (s: { brandId: string | null; brand: string; note: string }) => void
  /** How many are late or due within 3 days, for the red number in the menu. */
  onDue?: (n: number) => void
  /** This week, where the samples are planned. */
  onWeek?: () => void
}) {
  const [saved, setSaved] = useState<SavedSample[] | null>(null)
  const [savedErr, setSavedErr] = useState<string | null>(null)
  const [live, setLive] = useState<Live | null>(null)
  const [reading, setReading] = useState(false)
  const [readNote, setReadNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [view, setView] = useState<'date' | 'brand'>('date')
  const [filter, setFilter] = useState<Filter>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [said, setSaid] = useState<{ text: string; undo?: { id: string }; back?: string } | null>(null)
  // NEVER CAME (lib/trybe-sample-never): the samples forgotten on MVP, and the row whose two choices are open.
  const [never, setNever] = useState<SavedSample[]>([])
  const [askNever, setAskNever] = useState<string | null>(null)
  const gone = useMemo(() => neverKeys(never), [never])
  // The sample score, TRYBE's own when its answer carries one (lib/trybe-sample-deadlines).
  const [score, setScore] = useState<SampleScore | null>(null)
  const [allSamples, setAllSamples] = useState(false)
  // TRYBE's own score answer (lib/trybe-sample-score): the score, the counts,
  // each sample that needs attention with TRYBE's date, and its rules.
  const [trybeScore, setTrybeScore] = useState<TrybeScoreResult | null>(null)
  const [showRules, setShowRules] = useState(false)
  const treadAll = trybeScore?.why === 'ok' ? trybeScore.read : null
  // TRYBE's own list, without the samples the member said never came and forgot.
  const tread = useMemo(() => (treadAll && gone.size ? { ...treadAll, attention: treadAll.attention.filter((a) => !isForgotten(gone, a.brand, a.product)) } : treadAll), [treadAll, gone])
  const liveKept = useMemo(() => (live && gone.size ? live.filter((d) => !isForgotten(gone, d.brand, d.product)) : live), [live, gone])

  const loadSaved = useCallback(async () => {
    setSavedErr(null)
    try {
      const r = await fetch('/api/labs/trybe/samples', { cache: 'no-store', signal: AbortSignal.timeout(20_000) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok || !Array.isArray(d.samples)) throw new Error(d.error || `MVP answered ${r.status}`)
      setSaved(d.samples as SavedSample[])
      setNever(Array.isArray(d.never) ? d.never as SavedSample[] : [])
    } catch (e) { setSavedErr(e instanceof Error ? e.message : 'MVP could not read your samples.') }
  }, [])
  useEffect(() => { void loadSaved() }, [loadSaved])

  // FRESH FROM TRYBE, through SCOUT; kept on each sample for the menu, Today and the phone.
  const readTrybe = useCallback(async () => {
    if (!canRead || reading) return
    setReading(true)
    try {
      // TRYBE'S OWN SCORE, read beside the samples (Seb, 2026-12-04: "read it
      // straight from Tribe. So we are exact").
      const [r, ts] = await Promise.all([requestTrybeApi('GET', '/backend/api/creator/sample-requests?limit=100').catch(() => null), readTrybeScore()])
      setTrybeScore(ts)
      const exactScore = ts.why === 'ok' ? ts.read : null
      if (exactScore) setScore(asSampleScore(exactScore))
      if (!r || !r.ok) {
        setReadNote({ ok: false, text: r?.error === 'not-allowed' ? 'Update SCOUT to read your sample deadlines from TRYBE. Showing what MVP kept last time.' : `MVP could not read your sample requests on TRYBE${r?.status ? ` (TRYBE answered ${r.status})` : ''}. Showing what MVP kept last time.` })
        return
      }
      const names = new Map((saved ?? []).filter((x) => x.brand_id).map((x) => [x.brand_id as string, x.brand_name]))
      // A SAMPLE IS DONE WHEN ITS VIDEO WENT TO THE BRAND (Seb, 2026-12-03:
      // Alejandro's 25 late were delivered and approved): each brand's own
      // submissions settle its samples (lib/trybe-sample-settle).
      const before = readSampleDeadlines(r.json)
      const settled = await settleWithTrybe(before, requestTrybeApi)
      // A sample TRYBE lists as needing attention is owed, by TRYBE's own date.
      const exact = applyTrybeDue(settled.samples, exactScore)
      const dl: Live = exact.map((d) => ({ ...d, brand: d.brand || (d.brandId ? names.get(d.brandId) ?? null : null), cancelled: sampleStage(d.status) === 'no' }))
      setLive(dl)
      setScore(asSampleScore(exactScore) ?? sampleScoreOf(r.json, settled.samples))
      const nSettled = exact.filter((d) => d.settledBy && d.fulfilled === true).length
      const nExact = exact.filter((d) => d.dueFromTrybe).length
      setReadNote({ ok: settled.failed === 0, text: `Read from TRYBE at ${new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.${exactScore ? ` Score${nExact ? ' and due dates' : ''} as TRYBE counts them.` : ''}${nSettled ? ` ${nSettled} sample${nSettled === 1 ? '' : 's'} already have a video on TRYBE, so ${nSettled === 1 ? 'it is' : 'they are'} not owed.` : ''}${settled.failed ? ` MVP could not read your videos for ${settled.failed} brand${settled.failed === 1 ? '' : 's'}, so a sample you already sent there may still show here.` : ''}` })
      const items = dl.filter((d) => d.brand && (d.dueAt || d.deliveredAt)).map((d) => ({ brandName: d.brand, brandId: d.brandId, product: d.product, dueAt: d.dueAt, dueEstimated: !d.dueFromTrybe, deliveredAt: d.deliveredAt, status: d.status, fulfilled: d.fulfilled }))
      if (items.length) await fetch('/api/labs/trybe/samples', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'due', items }), signal: AbortSignal.timeout(30_000) }).catch(() => null)
    } finally { setReading(false) }
  }, [canRead, reading, saved])
  useEffect(() => { if (saved && canRead && !live && !readNote) void readTrybe() }, [saved, canRead, live, readNote, readTrybe])

  const items = useMemo(() => (saved ? deadlineItems(saved, liveKept) : []), [saved, liveKept])
  useEffect(() => { if (saved) onDue?.(items.filter((x) => x.days <= 3).length) }, [items, saved, onDue])
  const counts = useMemo(() => bucketCounts(items), [items])
  const strip = useMemo(() => deadlineStrip(items), [items])
  const shown = useMemo(() => {
    if (!filter) return items
    if (filter.kind === 'bucket') return items.filter((x) => x.bucket === filter.b)
    return strip.find((d) => d.key === filter.key)?.items ?? []
  }, [items, filter, strip])
  const brands = useMemo(() => byBrand(shown), [shown])
  const worst = BUCKETS.find((b) => counts[b].n > 0 && b !== 'later' && b !== 'week') ?? null
  // TRYBE'S SAMPLES PAGE, BROUGHT IN (Seb, 2026-12-04: "The samples, scoring,
  // 30 out of 37 fulfilled, needs attention list ... a submit video button on
  // every row"): the score and how far it rises, the videos owed soonest
  // first, and every sample with its status.
  // TRYBE's own list when TRYBE answered (its words, its dates), else MVP's.
  const att = useMemo(() => (tread ? trybeAttentionRows(tread, items, 5) : needsAttention(items, 5)), [tread, items])
  const sl = scoreLine(score)
  // The videos TRYBE says are owed in time; else MVP's own list.
  const lift = scoreLift(score, tread ? tread.attention.length : items.length)
  const whyNot = scoreReadNote(trybeScore)
  const yours = useMemo(() => {
    const rank: Record<PillTone, number> = { approved: 0, pending: 1, done: 2, denied: 3, cancelled: 4 }
    const rows = liveKept
      ? liveKept.map((d) => ({ key: `${d.id ?? ''}${d.brand}${d.product}`, brand: d.brand || 'A brand', product: d.product, pill: samplePill(d) }))
      : (saved ?? []).map((s) => ({ key: s.id, brand: s.brand_name, product: s.product, pill: samplePill({ status: s.trybe_status || '', deliveredAt: s.delivered_at, fulfilled: s.trybe_fulfilled === true || !!s.submitted_at }) }))
    // Owed first (delivered, then on its way, then waiting to ship), then pending, sent, denied, cancelled.
    const ship = (x: string | null) => (x?.startsWith('Delivered') ? 0 : x === 'On its way' ? 1 : 2)
    return rows.sort((a, b) => rank[a.pill.tone] - rank[b.pill.tone] || ship(a.pill.ship) - ship(b.pill.ship))
  }, [liveKept, saved])
  const toneColor = (t: string) => (t === 'late' ? '#DC2626' : t === 'today' || t === 'soon' ? '#B45309' : 'var(--text-2)')

  // I SENT IT: ticked Submitted on MVP (This week shows it too), with an undo.
  async function tickSent(id: string, on: boolean): Promise<SavedSample> {
    const r = await fetch('/api/labs/trybe/samples', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'tick', id, field: 'submitted', on }), signal: AbortSignal.timeout(20_000) })
    const d = await r.json().catch(() => ({}))
    if (!r.ok || !d.sample) throw new Error(d.error || `MVP answered ${r.status}`)
    setSaved((xs) => (xs ?? []).map((s) => (s.id === id ? { ...s, ...(d.sample as SavedSample) } : s)))
    return d.sample as SavedSample
  }
  async function markSent(x: DeadlineItem) {
    if (!x.rowId || busy) return
    setBusy(x.key)
    try { await tickSent(x.rowId, true); setSaid({ text: `Marked sent: ${x.product} for ${x.brand}. TRYBE's own count changes once TRYBE has the video.`, undo: { id: x.rowId } }) }
    catch (e) { setSaid({ text: `Not marked: ${e instanceof Error ? e.message : 'no answer'}. Try again.` }) } finally { setBusy(null) }
  }
  async function unmark(id: string) {
    if (busy) return
    setBusy(id)
    try { const s = await tickSent(id, false); setSaid({ text: `${s.product} for ${s.brand_name} is back on the list.` }) }
    catch (e) { setSaid({ text: `Not undone: ${e instanceof Error ? e.message : 'no answer'}. Try again.` }) } finally { setBusy(null) }
  }

  // NEVER CAME, FORGET IT: kept on the sample's row (made first when only
  // TRYBE has it), so reading TRYBE again cannot bring it back.
  async function forget(x: { key: string; brand: string; brandId: string | null; product: string; rowId: string | null }) {
    if (busy) return
    setBusy(`never:${x.key}`)
    const post = async (body: Record<string, unknown>) => {
      const r = await fetch('/api/labs/trybe/samples', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || `MVP answered ${r.status}`)
      return d as { sample?: SavedSample | null }
    }
    try {
      let id = x.rowId ?? (saved ?? []).find((s) => isForgotten(neverKeys([s]), x.brand, x.product))?.id ?? null
      if (!id) id = (await post({ action: 'add', brandName: x.brand, brandId: x.brandId ?? undefined, product: x.product })).sample?.id ?? null
      if (!id) throw new Error('MVP could not list this sample to forget it')
      const d = await post({ action: 'never', id, on: true })
      const row = (d.sample ?? { id, brand_name: x.brand, product: x.product }) as SavedSample
      setNever((xs) => [row, ...xs.filter((s) => s.id !== row.id)])
      setSaved((xs) => (xs ?? []).filter((s) => s.id !== row.id))
      setAskNever(null)
      setSaid({ text: forgottenWords(x.brand, x.product), back: row.id })
    } catch (e) { setSaid({ text: `Not forgotten: ${e instanceof Error ? e.message : 'no answer'}. Try again.` }) } finally { setBusy(null) }
  }
  async function bringBack(id: string) {
    if (busy) return
    setBusy(`back:${id}`)
    try {
      const r = await fetch('/api/labs/trybe/samples', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'never', id, on: false }), signal: AbortSignal.timeout(20_000) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok || !d.sample) throw new Error(d.error || `MVP answered ${r.status}`)
      const row = d.sample as SavedSample
      setNever((xs) => xs.filter((s) => s.id !== id))
      setSaved((xs) => [row, ...(xs ?? []).filter((s) => s.id !== id)])
      setSaid({ text: `${row.product} from ${row.brand_name} is back on your lists.` })
    } catch (e) { setSaid({ text: `Not brought back: ${e instanceof Error ? e.message : 'no answer'}. Try again.` }) } finally { setBusy(null) }
  }
  // The small "Never got it" button on a row, and its two choices once pressed.
  const neverBtn = (key: string, cls: string) => (
    <button onClick={() => setAskNever((k) => (k === key ? null : key))} aria-expanded={askNever === key} className={cls} style={{ border: '1px solid var(--border)', color: 'var(--text-2)' }}><PackageX size={13} /> Never got it</button>
  )
  const neverChoice = (x: { key: string; brand: string; brandId: string | null; product: string; rowId: string | null }) => askNever === x.key && (
    <div className="basis-full rounded-xl border p-3 mt-1" style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}>
      <p className="text-[13px] font-semibold">The {x.product} sample never reached you?</p>
      <p className="text-[12px] mt-0.5" style={soft}>{FORGET_WORDS}</p>
      <div className="flex flex-wrap gap-1.5 mt-2">
        {onAsk && <button onClick={() => onAsk({ brandId: x.brandId, brand: x.brand, note: neverCameNote(x.brand, x.product) })} className={btn} style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}><MessageCircle size={14} /> Remind {x.brand}</button>}
        <button onClick={() => void forget(x)} disabled={!!busy} className={btn} style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>{busy === `never:${x.key}` ? <Loader2 size={14} className="animate-spin" /> : <PackageX size={14} />} Forget it</button>
        <button onClick={() => setAskNever(null)} className="text-[13px] underline px-2" style={soft}>Close</button>
      </div>
      {onAsk && <p className="text-[12px] mt-1.5" style={soft}>Remind opens your chat with {x.brand} with a note written. You read it and press Send yourself.</p>}
    </div>
  )

  const pill = (x: DeadlineItem, big = true) => (
    <span className={`shrink-0 inline-flex items-center justify-center rounded-xl font-semibold tabular-nums text-center ${big ? 'px-3 py-2 text-[15px] min-w-[7.5rem]' : 'px-2 py-0.5 text-[12px]'}`} style={{ background: x.bucket === 'later' || x.bucket === 'week' ? tint(BUCKET_COLOR[x.bucket], 0.14) : BUCKET_COLOR[x.bucket], color: x.bucket === 'later' || x.bucket === 'week' ? BUCKET_COLOR[x.bucket] : '#fff' }}>
      {countdownWords(x.days)}
    </span>
  )
  const actions = (x: DeadlineItem) => (
    <div className="flex flex-wrap gap-1.5">
      {onMake && <button onClick={() => onMake({ brandId: x.brandId, brand: x.brand, product: x.product })} className={btn} style={{ background: ACCENT, color: '#fff' }}><Clapperboard size={14} /> Make the videos</button>}
      {onUpload && <button onClick={onUpload} className={btn} style={{ border: '1px solid var(--border)' }}><UploadCloud size={14} /> Upload to TRYBE</button>}
      {onAsk && x.days <= 3 && <button onClick={() => onAsk({ brandId: x.brandId, brand: x.brand, note: moreTimeNote(x.brand, x.product, x.dueAt) })} className={btn} style={{ border: '1px solid var(--border)' }}><MessageCircle size={14} /> Ask for more time</button>}
      {x.rowId && <button onClick={() => void markSent(x)} disabled={busy === x.key} className={btn} style={{ border: '1px solid var(--border)', color: GREEN }}>{busy === x.key ? <Loader2 size={14} className="animate-spin" /> : <CircleCheck size={14} />} I sent it</button>}
      {neverBtn(x.key, btn)}
      {neverChoice(x)}
    </div>
  )

  // ── NOTHING READ YET ──
  if (!saved) {
    return (
      <div className={card} style={cardStyle}>
        {savedErr
          ? <p className="text-[14px] flex items-start gap-1.5" style={{ color: '#B45309' }}><AlertTriangle size={16} className="mt-0.5 shrink-0" /> MVP could not read your samples: {savedErr} <button onClick={() => void loadSaved()} className="underline font-semibold">Try again</button></p>
          : <p className="text-[14px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={15} className="animate-spin" /> Reading your deadlines...</p>}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* 1. HOW IT STANDS: the headline, and each bucket big and coloured, each a filter. */}
      <section className={card} style={{ ...cardStyle, borderColor: worst ? BUCKET_COLOR[worst] : 'var(--border)', borderWidth: worst ? 2 : 1 }} aria-label="Deadlines">
        <div className="flex flex-wrap items-start gap-3">
          <span className="w-12 h-12 shrink-0 rounded-2xl inline-flex items-center justify-center" style={{ background: worst ? tint(BUCKET_COLOR[worst], 0.12) : 'rgb(var(--brand-rgb) / 0.1)', color: worst ? BUCKET_COLOR[worst] : ACCENT }}><CalendarClock size={24} /></span>
          <div className="min-w-0 flex-1 basis-[16rem]">
            <h2 className="text-[22px] font-semibold leading-tight">Deadlines</h2>
            <p className="text-[15px] font-semibold mt-0.5" style={{ color: worst ? BUCKET_COLOR[worst] : 'var(--text)' }}>{headline(items)}</p>
            <p className="text-[13px] mt-1" style={readNote && !readNote.ok ? { color: '#B45309' } : soft}>
              {reading ? 'Reading your sample requests on TRYBE...' : readNote ? readNote.text : canRead ? '' : 'As MVP last kept them from TRYBE. Open TRYBE on your computer with SCOUT to read them again.'}
            </p>
          </div>
          {canRead && <button onClick={() => { setReadNote(null); setLive(null); void readTrybe() }} disabled={reading} className={btn} style={{ border: '1px solid var(--border)' }}>{reading ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />} Read again from TRYBE</button>}
        </div>
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {BUCKETS.map((b) => {
            const c = counts[b], on = filter?.kind === 'bucket' && filter.b === b, hot = c.n > 0 && (b === 'late' || b === 'today' || b === 'soon')
            return (
              <button key={b} onClick={() => setFilter(on ? null : { kind: 'bucket', b })} disabled={!c.n} aria-pressed={on}
                className={`text-left rounded-2xl p-3.5 border-2 transition-colors disabled:cursor-default ${b === 'late' ? 'col-span-2 sm:col-span-1' : ''}`}
                style={{ borderColor: on ? BUCKET_COLOR[b] : hot ? tint(BUCKET_COLOR[b], 0.45) : 'var(--border)', background: hot ? tint(BUCKET_COLOR[b], 0.1) : 'transparent', opacity: c.n ? 1 : 0.55 }}>
                <span className="block text-[34px] font-semibold leading-none tabular-nums" style={{ color: c.n ? BUCKET_COLOR[b] : 'var(--text-soft)' }}>{c.n}</span>
                <span className="block text-[13px] font-semibold mt-1.5">{BUCKET_WORDS[b]}</span>
                <span className="block text-[12px]" style={soft}>{c.n ? `${c.brands} brand${c.brands === 1 ? '' : 's'}` : 'none'}</span>
              </button>
            )
          })}
        </div>
      </section>

      {/* 1b. THE SCORE, WHAT NEEDS ATTENTION, AND EVERY SAMPLE (TRYBE's new Samples page, in MVP). */}
      <div className="grid lg:grid-cols-2 gap-4 items-start">
        <div className="space-y-4 min-w-0">
          <section className={card} style={cardStyle} aria-label="Sample score">
            <div className="flex items-center gap-4">
              <ScoreRing score={sl.score} size={92} />
              <div className="min-w-0">
                <p className="text-[19px] font-semibold leading-tight">Sample score</p>
                <p className="text-[14px] mt-0.5" style={{ color: 'var(--text-2)' }}>{sl.line}</p>
                {tread?.impact && score?.from === 'trybe' && <p className="text-[13px] font-semibold mt-0.5" style={{ color: tread.attention.length || (score.total ?? 0) > (score.fulfilled ?? 0) ? '#B45309' : GREEN }}>{tread.impact}</p>}
                {sl.from && <p className="text-[12px] mt-0.5" style={soft}>{sl.from}{score?.from === 'mvp' && whyNot ? `. ${whyNot}` : ''}</p>}
                {!score && <p className="text-[12px] mt-0.5" style={soft}>{reading ? 'Reading it from TRYBE...' : whyNot || (canRead ? 'TRYBE did not send a score with your samples.' : 'Read when SCOUT can reach TRYBE.')}</p>}
              </div>
            </div>
            {/* BETTER THAN THE SCREEN IT COPIES: where the score goes, not only where it is. */}
            {lift && <p className="mt-3 text-[13px] font-semibold rounded-xl px-3 py-2" style={{ background: 'rgb(var(--brand-rgb) / 0.10)', color: 'var(--accent-text, var(--accent))' }}>Send the {lift.n} video{lift.n === 1 ? '' : 's'} you owe and your score goes up to {lift.after}.</p>}
            {/* TRYBE's own rules, as TRYBE sent them: what counts, and by when. */}
            {tread && tread.rules.length > 0 && (
              <div className="mt-3">
                <button onClick={() => setShowRules((v) => !v)} aria-expanded={showRules} className="text-[13px] font-semibold inline-flex items-center gap-0.5" style={{ color: 'var(--accent-text, var(--accent))' }}>How TRYBE counts it <ChevronRight size={13} style={{ transform: showRules ? 'rotate(90deg)' : 'none' }} /></button>
                {showRules && (
                  <div className="mt-2 space-y-2">
                    {tread.explainer && <p className="text-[13px]" style={{ color: 'var(--text-2)' }}>{tread.explainer}</p>}
                    <ul className="space-y-1.5">
                      {tread.rules.map((x) => <li key={x.title} className="text-[13px]"><span className="font-semibold">{x.title}.</span> <span style={soft}>{x.body}</span></li>)}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>

          <section className={card} style={cardStyle} aria-label="Needs attention">
            <p className="text-[17px] font-semibold inline-flex items-center gap-2">Needs attention
              <span className="rounded-full px-2 py-0.5 text-[13px] font-semibold tabular-nums" style={{ background: att.total ? 'rgba(245,158,11,0.18)' : 'var(--surface-2)', color: att.total ? '#B45309' : 'var(--text-3)' }}>{att.total}</span>
            </p>
            <p className="text-[12px] mt-0.5" style={soft}>{tread ? 'TRYBE’s own list, with TRYBE’s due dates.' : 'Worked out by MVP from your samples.'}</p>
            {att.rows.length === 0 ? <p className="text-[13px] mt-2" style={soft}>{tread ? 'TRYBE lists nothing that needs attention. Nice.' : 'No sample video owed. Nice.'}</p> : (
              <ul className="mt-2 divide-y" style={{ borderColor: 'var(--border)' }}>
                {att.rows.map((x) => (
                  <li key={x.key} className="py-3 flex flex-wrap items-start gap-3" style={{ borderColor: 'var(--border)' }}>
                    <span className="w-11 h-11 shrink-0 rounded-xl inline-flex items-center justify-center text-[14px] font-semibold" style={{ background: 'var(--surface-2)', color: 'var(--text)' }} aria-hidden="true">{initials(x.brand)}</span>
                    <div className="min-w-0 flex-1 basis-[12rem]">
                      <p className="text-[15px] font-semibold leading-tight">{x.brand}</p>
                      <p className="text-[13px] truncate" style={{ color: 'var(--text-2)' }}>{x.product}</p>
                      <p className="text-[13px] font-semibold" style={{ color: toneColor(x.tone) }}>{x.due}</p>
                      <p className="text-[13px]" style={soft}>{x.detail}</p>
                    </div>
                    <div className="flex flex-col gap-1.5 shrink-0">
                      {onUpload && <button onClick={onUpload} className="inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold" style={{ background: 'rgb(var(--brand-rgb) / 0.14)', color: 'var(--accent-text, var(--accent))' }}><UploadCloud size={14} /> Submit video</button>}
                      {/* The step before Submit video, which TRYBE leaves to you. */}
                      {onMake ? <button onClick={() => onMake({ brandId: x.brandId, brand: x.brand, product: x.product })} className="inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-1.5 text-[13px] font-semibold border" style={{ borderColor: 'var(--border)' }}><Clapperboard size={13} /> Make it with MVP</button>
                        : onScripts ? <button onClick={() => onScripts({ brandId: x.brandId, brand: x.brand, product: x.product })} className="inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-1.5 text-[13px] font-semibold border" style={{ borderColor: 'var(--border)' }}><PenLine size={13} /> Write the scripts</button> : null}
                      {/* Close to the date: a note to the brand asking for a few more days. */}
                      {onAsk && x.tone !== 'later' && <button onClick={() => onAsk({ brandId: x.brandId, brand: x.brand, note: moreTimeNote(x.brand, x.product, null) })} className="inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-1.5 text-[13px] font-semibold border" style={{ borderColor: 'var(--border)' }}><MessageCircle size={13} /> Ask for more time</button>}
                      {neverBtn(`att:${x.key}`, 'inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-1.5 text-[13px] font-semibold')}
                    </div>
                    {neverChoice({ ...x, key: `att:${x.key}` })}
                  </li>
                ))}
              </ul>
            )}
            {att.total > att.rows.length && <p className="text-[13px] mt-1" style={soft}>{att.total - att.rows.length} more below, by date.</p>}
          </section>
        </div>

        <section className={`${card} min-w-0`} style={cardStyle} aria-label="Your samples">
          <div className="flex items-center gap-2">
            <p className="text-[17px] font-semibold">Your samples</p>
            <span className="text-[13px]" style={soft}>{yours.length}</span>
            {onWeek && <button onClick={onWeek} className="ml-auto text-[13px] font-semibold inline-flex items-center gap-0.5" style={{ color: 'var(--accent-text, var(--accent))' }}>Plan them on This week <ChevronRight size={13} /></button>}
          </div>
          {yours.length === 0 ? <p className="text-[13px] mt-2" style={soft}>{live || saved ? 'No sample requests yet.' : 'Reading...'}</p> : (
            <ul className="mt-2 divide-y" style={{ borderColor: 'var(--border)' }}>
              {(allSamples ? yours : yours.slice(0, 8)).map((x) => (
                <li key={x.key} className="py-2.5 flex items-center gap-3" style={{ borderColor: 'var(--border)' }}>
                  <span className="w-10 h-10 shrink-0 rounded-xl inline-flex items-center justify-center text-[13px] font-semibold" style={{ background: 'var(--surface-2)' }} aria-hidden="true">{initials(x.brand)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-semibold leading-tight truncate">{x.brand}</p>
                    <p className="text-[13px] truncate" style={{ color: 'var(--text-2)' }}>{x.product}</p>
                    {x.pill.ship && <p className="text-[13px] font-semibold" style={{ color: x.pill.ship.startsWith('Delivered') ? '#B45309' : '#2563EB' }}>{x.pill.ship}</p>}
                  </div>
                  <StatusPill pill={x.pill} />
                </li>
              ))}
            </ul>
          )}
          {yours.length > 8 && <button onClick={() => setAllSamples((v) => !v)} className="mt-1 text-[13px] font-semibold underline" style={soft}>{allSamples ? 'Show fewer' : `Show all ${yours.length}`}</button>}
          {!live && saved && saved.length > 0 && <p className="text-[12px] mt-1" style={soft}>As MVP kept them last time; read again from TRYBE for where each one is now.</p>}
          {never.length > 0 && (
            <details className="mt-3 rounded-xl border px-3 py-2" style={{ borderColor: 'var(--border)' }}>
              <summary className="text-[13px] font-semibold cursor-pointer">Never came ({never.length})</summary>
              <p className="text-[12px] mt-1" style={soft}>You told MVP these never reached you, so they are off your lists here. TRYBE still counts each one until the brand cancels it.</p>
              <ul className="mt-1 divide-y" style={{ borderColor: 'var(--border)' }}>
                {never.map((s) => (
                  <li key={s.id} className="py-2 flex flex-wrap items-center gap-2 text-[13px]" style={{ borderColor: 'var(--border)' }}>
                    <span className="min-w-0 flex-1"><span className="font-semibold">{s.brand_name}</span> <span style={soft}>{s.product}</span></span>
                    {onAsk && <button onClick={() => onAsk({ brandId: s.brand_id ?? null, brand: s.brand_name, note: neverCameNote(s.brand_name, s.product) })} className="underline" style={soft}>Remind {s.brand_name}</button>}
                    <button onClick={() => void bringBack(s.id)} disabled={!!busy} className="underline font-semibold">{busy === `back:${s.id}` ? 'Saving...' : 'Bring it back'}</button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      </div>

      {/* 2. THE NEXT 14 DAYS, late first: each day with how many are due, coloured by the worst. */}
      {items.length > 0 && (
        <section className={card} style={cardStyle} aria-label="The next 14 days">
          <p className="text-[15px] font-semibold">The next 14 days</p>
          {/* Late and the 14 days: three rows of five on a phone, one row on a wide screen. */}
          <div className="mt-3 grid gap-1.5 grid-cols-5 lg:grid-cols-[repeat(15,minmax(0,1fr))]">
            {strip.map((d) => {
              const on = filter?.kind === 'day' && filter.key === d.key, color = d.worst ? BUCKET_COLOR[d.worst] : null
              return (
                <button key={d.key} onClick={() => setFilter(on ? null : { kind: 'day', key: d.key, label: d.date ? `${d.label} ${d.date}` : d.label })} disabled={!d.items.length} aria-pressed={on}
                  className="min-w-0 rounded-xl border-2 px-1 py-2 text-center disabled:cursor-default min-h-[5.6rem] flex flex-col items-center"
                  style={{ borderColor: on ? (color ?? ACCENT) : d.today ? ACCENT : 'var(--border)', background: color ? tint(color, 0.08) : 'transparent' }}
                  aria-label={`${d.label}${d.date ? ` ${d.date}` : ''}: ${d.items.length} due`}>
                  <span className="text-[12px] font-semibold" style={d.key === 'late' && d.items.length ? { color: BUCKET_COLOR.late } : soft}>{d.label}</span>
                  {d.date && <span className="text-[12px]" style={soft}>{d.date}</span>}
                  {d.items.length
                    ? <span className="mt-1 w-8 h-8 rounded-full inline-flex items-center justify-center text-[15px] font-semibold tabular-nums" style={{ background: color!, color: '#fff' }}>{d.items.length}</span>
                    : <span className="mt-1 w-8 h-8 inline-flex items-center justify-center text-[13px]" style={soft}>&middot;</span>}
                  {d.items.length > 0 && <span className="mt-1 text-[11px] font-semibold leading-tight line-clamp-2 break-words" style={soft}>{[...new Set(d.items.map((x) => x.brand))].slice(0, 2).join(', ')}{new Set(d.items.map((x) => x.brand)).size > 2 ? ` +${new Set(d.items.map((x) => x.brand)).size - 2}` : ''}</span>}
                </button>
              )
            })}
          </div>
        </section>
      )}

      {/* 3. EVERY SAMPLE, by date or by brand. */}
      {items.length > 0 ? (
        <section className={card} style={cardStyle} aria-label="Every sample video owed">
          <div data-tour="dl-view" className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl p-1 border" style={{ borderColor: 'var(--border)' }} role="tablist">
              {(['date', 'brand'] as const).map((v) => (
                <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} className="rounded-lg px-3.5 py-1.5 text-[13px] font-semibold" style={view === v ? { background: ACCENT, color: '#fff' } : soft}>{v === 'date' ? 'By date' : 'By brand'}</button>
              ))}
            </div>
            {filter && (
              <button onClick={() => setFilter(null)} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-semibold border" style={{ borderColor: 'var(--border)' }}>
                Showing {filter.kind === 'bucket' ? BUCKET_WORDS[filter.b].toLowerCase() : filter.label}: {shown.length} <span aria-hidden>&times;</span><span className="sr-only">Show all</span>
              </button>
            )}
          </div>
          {said && (
            <p className="text-[13px] mt-3 flex flex-wrap items-center gap-2 rounded-xl px-3 py-2" style={{ background: 'rgb(var(--brand-rgb) / 0.07)' }}>
              <Check size={15} style={{ color: GREEN }} /> <span className="flex-1 min-w-[12rem]">{said.text}</span>
              {said.undo && <button onClick={() => void unmark(said.undo!.id)} disabled={!!busy} className="inline-flex items-center gap-1 font-semibold underline"><Undo2 size={13} /> Undo</button>}
              {said.back && <button onClick={() => void bringBack(said.back!)} disabled={!!busy} className="inline-flex items-center gap-1 font-semibold underline"><Undo2 size={13} /> Bring it back</button>}
            </p>
          )}

          {view === 'date' ? (
            <div className="mt-4 space-y-5">
              {BUCKETS.map((b) => {
                const xs = shown.filter((x) => x.bucket === b)
                if (!xs.length) return null
                return (
                  <div key={b}>
                    <p className="text-[13px] font-semibold mb-2 flex items-center gap-2" style={{ color: BUCKET_COLOR[b] }}><span className="w-2.5 h-2.5 rounded-full" style={{ background: BUCKET_COLOR[b] }} /> {BUCKET_WORDS[b]} · {xs.length}</p>
                    <ul className="grid gap-2">
                      {xs.map((x) => (
                        <li key={x.key} className="rounded-2xl border overflow-hidden flex" style={{ borderColor: b === 'later' || b === 'week' ? 'var(--border)' : tint(BUCKET_COLOR[b], 0.5) }}>
                          <span className="w-1.5 shrink-0" style={{ background: BUCKET_COLOR[b] }} aria-hidden />
                          <div className="flex-1 min-w-0 p-3.5 flex flex-wrap items-center gap-x-4 gap-y-3">
                            {pill(x)}
                            <div className="min-w-0 flex-1 basis-[15rem]">
                              <p className="text-[15px] font-semibold leading-snug">{x.product}</p>
                              <p className="text-[13px] font-semibold inline-flex items-center gap-1.5 mt-0.5"><span className="w-5 h-5 rounded-full inline-flex items-center justify-center text-[10px] font-semibold" style={{ background: tint(BUCKET_COLOR[b], 0.15), color: BUCKET_COLOR[b] }} aria-hidden>{initials(x.brand)}</span>{x.brand}</p>
                              <p className="text-[13px] mt-0.5" style={soft}>{dueLine(x)}{x.filmed ? ' · Filmed on MVP' : ''}</p>
                            </div>
                            {actions(x)}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              })}
            </div>
          ) : (
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {brands.map((g) => {
                const color = BUCKET_COLOR[g.next.bucket]
                return (
                  <li key={g.brand} className="rounded-2xl border-2 p-4" style={{ borderColor: g.urgent ? tint(color, 0.55) : 'var(--border)' }}>
                    <div className="flex items-center gap-3">
                      <span className="w-11 h-11 shrink-0 rounded-full inline-flex items-center justify-center text-[15px] font-semibold" style={{ background: color, color: '#fff' }} aria-hidden>{initials(g.brand)}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[16px] font-semibold truncate">{g.brand}</p>
                        <p className="text-[13px]" style={soft}>{g.items.length} owed{g.late ? ` · ${g.late} late` : ''}{g.urgent && g.urgent > g.late ? ` · ${g.urgent - g.late} due within 3 days` : ''}</p>
                      </div>
                      {pill(g.next, false)}
                    </div>
                    <ul className="mt-3 grid gap-1.5">
                      {g.items.map((x) => (
                        <li key={x.key} className="flex items-center gap-2 text-[13px]">
                          <span className="w-2 h-2 shrink-0 rounded-full" style={{ background: BUCKET_COLOR[x.bucket] }} aria-hidden />
                          <span className="min-w-0 flex-1 truncate font-semibold">{x.product}</span>
                          <span className="shrink-0 text-[13px] font-semibold" style={{ color: BUCKET_COLOR[x.bucket] }}>{countdownWords(x.days)}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-3">{actions(g.next)}</div>
                  </li>
                )
              })}
            </ul>
          )}
          <p className="text-[12px] mt-4" style={soft}>TRYBE&rsquo;s own &ldquo;Need more time to submit&rdquo; is under Report an issue on the sample in the TRYBE app: MVP cannot send that one for you. &ldquo;Ask for more time&rdquo; writes the brand a message in your Inbox.</p>
        </section>
      ) : (
        <section className={card} style={cardStyle}>
          <p className="text-[16px] font-semibold inline-flex items-center gap-2"><CircleCheck size={20} style={{ color: GREEN }} /> No sample video is owed right now.</p>
          <p className="text-[13px] mt-1.5" style={soft}>Deadlines come from your sample requests on TRYBE: SCOUT reads them when you open TRYBE here on your computer, and each one shows here once the sample is delivered (TRYBE gives 14 days to submit).</p>
          {onWeek && <button onClick={onWeek} className={`${btn} mt-3`} style={{ border: '1px solid var(--border)' }}>See your samples in This week</button>}
        </section>
      )}
    </div>
  )
}
