'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// SAMPLES (TRYBE > Home > Samples; Seb, 2026-12-27: "a place where users can
// go to tick the products they received in the mail as samples.. this tells
// mvp how to organize the next steps and also organizes the creator with
// things to do next"). Two cards: What came in the mail? (tick, then Save)
// and Next steps (each sample's steps in order, soonest TRYBE deadline
// first). The same list as This week (table trybe_samples), so a tick here
// moves This week, Today and Deadlines too. TRYBE's own sample requests come
// in through SCOUT as they do on This week: missing ones are added. One TRYBE
// says was delivered is never ticked: the member is asked whether it is in
// their hands (Seb, 2026-12-27: "trybe saying delivered means nothing to
// some.. make sure to ask the user to double check that the sample is in
// their hand in reality").

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Check, ChevronDown, ChevronUp, Loader2, MessageSquare, Package, PackageX, Plus, Search, UploadCloud, Video, Wand2 } from 'lucide-react'
import TrybeVideoIdeas, { type SavedPlan } from '@/components/labs/TrybeVideoIdeas'
import { requestTrybeApi } from '@/lib/extension-frame'
import { readSampleRequests, sampleStage } from '@/lib/trybe-brand-page'
import { dueState, dueWords, moreTimeNote, readSampleDeadlines } from '@/lib/trybe-sample-deadlines'
import { stageOf } from '@/lib/trybe-week'
import { chaseNote, daysSince, deliveredChaseNote, isLate, isStale, mailList, matchesSearch, missingThoughDelivered, nowStep, requestPages, sampleCounts, stepsList, stepsOf, toCheck, trybeSays, STALE_DAYS, type PageSample, type StepKey } from '@/lib/trybe-samples-page'
import { neverCameNote, forgottenWords, FORGET_WORDS } from '@/lib/trybe-sample-never'

type Row = PageSample & { ideas: SavedPlan }

const card = 'rounded-2xl border p-5'
const cardStyle = { borderColor: 'var(--border)', background: 'var(--surface)' }
const soft = { color: 'var(--text-soft)' }
const btn = 'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-semibold disabled:opacity-50'
const field = 'rounded-lg border px-2.5 py-1.5 text-[13px] bg-transparent'
const fieldStyle = { borderColor: 'var(--border)', color: 'var(--text)' }
const ORANGE = '#EA580C'
const GREEN = '#16A34A'
const AMBER = '#B45309'
const BLUE = '#2563EB'
/** Pages of sample requests read in one visit (100 a page). */
const MAX_PAGES = 6
const keyOf = (b: string, p: string) => `${b.trim().toLowerCase()}|${p.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`

async function call(body?: Record<string, unknown>) {
  const r = await fetch('/api/labs/trybe/samples', body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) }
    : { cache: 'no-store', signal: AbortSignal.timeout(30_000) })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || `MVP answered ${r.status}`)
  return d
}

const askedWords = (d: number | null) => (d == null ? 'Not here yet' : `Asked ${d} day${d === 1 ? '' : 's'} ago, not here yet`)

export interface SamplesUpload { brandId: string; brandName: string; product: string }

export default function TrybeSamples({ canRead, isAdmin = false, onUpload, onAsk, onCount }: {
  /** SCOUT is on TRYBE: the creator's sample requests can be read. */
  canRead: boolean
  isAdmin?: boolean
  /** Upload, opened with this sample's brand and product picked. */
  onUpload: (s: SamplesUpload) => void
  /** The brand's chat, opened with this note written for the creator to send. */
  onAsk?: (s: { brandId: string | null; brand: string; note: string }) => void
  /** Samples on the way, for the number beside Samples in the menu. */
  onCount?: (n: number) => void
}) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)
  const [saveNote, setSaveNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [rowErr, setRowErr] = useState<Record<string, string>>({})
  const [scriptsFor, setScriptsFor] = useState<string | null>(null)
  const [doneOpen, setDoneOpen] = useState(false)
  // THE SEARCH BOX (Seb, 2026-12-27: "could we have a search bar.. when there are too many to go through").
  const [q, setQ] = useState('')
  const [oldOpen, setOldOpen] = useState(false)
  // What TRYBE said on this visit, by brand and product.
  const [live, setLive] = useState<Map<string, string>>(new Map())
  const [synced, setSynced] = useState<{ ok: boolean; text: string } | null>(null)
  const [syncing, setSyncing] = useState(false)
  const syncTried = useRef(false)
  // The add form, for a sample TRYBE does not list.
  const [adding, setAdding] = useState(false)
  const [addBrand, setAddBrand] = useState('')
  const [addProduct, setAddProduct] = useState('')
  const [addVideos, setAddVideos] = useState(3)
  const [addHere, setAddHere] = useState(true)
  const [addBusy, setAddBusy] = useState(false)
  const [addErr, setAddErr] = useState<string | null>(null)

  // NEVER CAME (lib/trybe-sample-never): forgotten on MVP, with a way back.
  const [never, setNever] = useState<Row[]>([])
  const [askNever, setAskNever] = useState<string | null>(null)
  const [neverSaid, setNeverSaid] = useState<{ text: string; back?: string } | null>(null)

  const load = useCallback(async () => {
    setLoadErr(null)
    try {
      const d = await call()
      setRows(((d.samples || []) as Row[]))
      setNever(Array.isArray(d.never) ? d.never as Row[] : [])
    } catch (e) {
      setLoadErr(e instanceof Error ? e.message : 'MVP did not answer.')
    }
  }, [])
  useEffect(() => { void load() }, [load])

  const counts = useMemo(() => sampleCounts(rows || []), [rows])
  useEffect(() => { if (rows) onCount?.(counts.onWay) }, [rows, counts.onWay, onCount])

  const patchRow = (id: string, p: Partial<Row>) => setRows((xs) => (xs || []).map((x) => (x.id === id ? { ...x, ...p } : x)))

  // YOUR TRYBE SAMPLE REQUESTS, AS ON THIS WEEK: one not listed is added, as
  // on the way; a cancelled or declined one never received comes off. What
  // TRYBE says about delivery and the video is shown on each row and never
  // ticks a box: the member checks each one is really in their hands. Every
  // page TRYBE says it has is read (up to MAX_PAGES), so an old request gets
  // TRYBE's later word too, not only the newest 100. Each change is said.
  useEffect(() => {
    if (!canRead || !rows || syncTried.current) return
    syncTried.current = true
    void (async () => {
      setSyncing(true)
      try {
        const path = (p: number) => `/backend/api/creator/sample-requests?limit=100${p > 1 ? `&page=${p}` : ''}`
        const r = await requestTrybeApi('GET', path(1)).catch(() => null)
        if (!r || !r.ok) {
          setSynced({ ok: false, text: r?.error === 'not-allowed'
            ? 'Update SCOUT and your TRYBE sample requests come in here by themselves.'
            : `MVP could not read your sample requests on TRYBE${r?.status ? ` (TRYBE answered ${r.status})` : ''}, so this list may be behind.` })
          return
        }
        const answers: unknown[] = [r.json]
        const pages = requestPages(r.json) ?? 1
        let pagesMissed = 0
        for (let p = 2; p <= Math.min(pages, MAX_PAGES); p++) {
          const more = await requestTrybeApi('GET', path(p)).catch(() => null)
          if (more && more.ok) answers.push(more.json); else pagesMissed++
        }
        const requests = answers.flatMap((j) => readSampleRequests(j))
        const facts = new Map(answers.flatMap((j) => readSampleDeadlines(j)).filter((d) => d.brand).map((d) => [keyOf(d.brand as string, d.product), d]))
        const have = new Map(rows.map((x) => [keyOf(x.brand_name, x.product), x]))
        const said = new Map<string, string>()
        let added = 0, dropped = 0, notSaved = 0
        for (const q of requests) {
          if (!q.brand) continue
          const stage = sampleStage(q.status)
          const k = keyOf(q.brand, q.product)
          said.set(k, q.status)
          const cur = have.get(k)
          try {
            if (stage === 'no') {
              if (cur && cur.requested_at && stageOf(cur) === 'on_the_way') {
                await call({ action: 'remove', id: cur.id })
                setRows((xs) => (xs || []).filter((x) => x.id !== cur.id)); have.delete(k); dropped++
              }
              continue
            }
            // Added as on the way, whatever TRYBE says: the member ticks it.
            if (!cur) {
              const d = await call({ action: 'add', brandName: q.brand, brandId: q.brandId, product: q.product, requestedAt: q.at })
              // Forgotten as never came: TRYBE's list does not bring it back.
              if (d.never) continue
              if (!d.sample) { notSaved++; continue }
              const row = d.sample as Row
              setRows((xs) => [row, ...(xs || []).filter((x) => x.id !== row.id)])
              have.set(k, row)
              if (!d.existing) added++
            }
          } catch { notSaved++ /* said below; the next visit tries again */ }
        }
        // TRYBE's own word (delivered date, status, video sent) on each row,
        // shown and kept for the next visit; it ticks nothing.
        const withWord = (x: Row): Row => {
          const f = facts.get(keyOf(x.brand_name, x.product))
          const st = said.get(keyOf(x.brand_name, x.product))
          return f || st ? { ...x, delivered_at: f?.deliveredAt ?? x.delivered_at ?? null, trybe_status: st || f?.status || x.trybe_status || null, trybe_fulfilled: f?.fulfilled ?? x.trybe_fulfilled ?? null } : x
        }
        setRows((xs) => (xs || []).map(withWord))
        const words = Array.from(have.values()).map(withWord).filter((x) => x.requested_at)
          .map((x) => ({ brandName: x.brand_name, product: x.product, deliveredAt: x.delivered_at ?? null, status: x.trybe_status ?? null, fulfilled: x.trybe_fulfilled ?? null }))
        for (let n = 0; n < words.length; n += 200) await call({ action: 'word', items: words.slice(n, n + 200) }).catch(() => null)
        setLive(said)
        const checkN = Array.from(have.values()).map(withWord).filter((x) => toCheck(x)).length
        const changes = [
          added ? `${added} added` : '',
          dropped ? `${dropped} taken off (TRYBE says cancelled or declined)` : '',
        ].filter(Boolean)
        const read = `MVP read ${requests.length} sample request${requests.length === 1 ? '' : 's'} on TRYBE`
        const check = checkN ? ` TRYBE says ${checkN} ${checkN === 1 ? 'was' : 'were'} delivered: check each one is in your hands below.` : ''
        const short = pagesMissed ? ` ${pagesMissed} page${pagesMissed === 1 ? '' : 's'} of them did not load, so some may be behind.` : pages > MAX_PAGES ? ` TRYBE has more than MVP reads at once; the oldest may be behind.` : ''
        // A change MVP could not save is said, never read as "nothing new".
        const unsaved = notSaved ? ` MVP could not save ${notSaved} change${notSaved === 1 ? '' : 's'} from TRYBE, so this list may be behind. Reload the page to try again.` : ''
        setSynced({ ok: !pagesMissed && !notSaved, text: `${read}${changes.length ? `: ${changes.join(', ')}.` : notSaved ? '.' : ', and nothing new.'}${unsaved}${check}${short}` })
      } finally {
        setSyncing(false)
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canRead, rows])

  async function tick(r: Row, fieldName: 'received' | 'filmed' | 'submitted', on: boolean) {
    setBusy(`${r.id}:${fieldName}`)
    setRowErr((m) => { const n = { ...m }; delete n[r.id]; return n })
    try {
      const d = await call({ action: 'tick', id: r.id, field: fieldName, on })
      if (d.sample) patchRow(r.id, d.sample as Row)
    } catch (e) {
      setRowErr((m) => ({ ...m, [r.id]: e instanceof Error ? e.message : 'MVP did not answer.' }))
    } finally {
      setBusy(null)
    }
  }

  // SAVE: every box ticked here came today. Each one is said if it failed.
  async function saveCame() {
    const list = (rows || []).filter((r) => picked.has(r.id) && stageOf(r) === 'on_the_way')
    if (!list.length) return
    setSaving(true); setSaveNote(null)
    let ok = 0
    const failed: string[] = []
    for (const r of list) {
      try {
        const d = await call({ action: 'tick', id: r.id, field: 'received', on: true })
        if (d.sample) patchRow(r.id, d.sample as Row)
        ok++
      } catch { failed.push(r.product) }
    }
    setPicked(new Set())
    setSaving(false)
    setSaveNote(failed.length
      ? { ok: false, text: `${ok ? `Saved ${ok}. ` : ''}MVP could not save ${failed.join(', ')}. Tick ${failed.length === 1 ? 'it' : 'them'} and press Save again.` }
      : { ok: true, text: `Saved: ${ok} came today. Their next steps are below.` })
  }

  // NOT HERE YET: TRYBE says delivered, the member says it has not come.
  async function notHere(r: Row) {
    setBusy(`${r.id}:not_here`)
    setRowErr((m) => { const n = { ...m }; delete n[r.id]; return n })
    try {
      const d = await call({ action: 'not_here', id: r.id })
      if (d.sample) patchRow(r.id, d.sample as Row)
      if (d.notKept) setRowErr((m) => ({ ...m, [r.id]: d.notKept }))
    } catch (e) {
      setRowErr((m) => ({ ...m, [r.id]: e instanceof Error ? e.message : 'MVP did not answer.' }))
    } finally {
      setBusy(null)
    }
  }

  // IT NEVER CAME, FORGET IT: off every list on MVP, kept so TRYBE's list
  // cannot bring it back; Bring it back undoes it.
  async function setNeverCame(r: Row, on: boolean) {
    setBusy(`${r.id}:never`)
    setRowErr((m) => { const n = { ...m }; delete n[r.id]; return n })
    try {
      const d = await call({ action: 'never', id: r.id, on })
      const row = (d.sample || r) as Row
      if (on) {
        setRows((xs) => (xs || []).filter((x) => x.id !== r.id)); setNever((xs) => [row, ...xs.filter((x) => x.id !== r.id)])
        setAskNever(null); setNeverSaid({ text: forgottenWords(r.brand_name, r.product), back: r.id })
      } else {
        setNever((xs) => xs.filter((x) => x.id !== r.id)); setRows((xs) => [row, ...(xs || []).filter((x) => x.id !== r.id)])
        setNeverSaid({ text: `${r.product} from ${r.brand_name} is back on your lists.` })
      }
    } catch (e) {
      const why = e instanceof Error ? e.message : 'MVP did not answer.'
      if (on) setRowErr((m) => ({ ...m, [r.id]: why })); else setNeverSaid({ text: `Not brought back: ${why}` })
    } finally {
      setBusy(null)
    }
  }

  async function addSample() {
    if (!addBrand.trim() || !addProduct.trim()) { setAddErr('Type the brand and the product.'); return }
    setAddBusy(true); setAddErr(null)
    try {
      const known = (rows || []).find((r) => r.brand_name.trim().toLowerCase() === addBrand.trim().toLowerCase() && r.brand_id)
      const d = await call({ action: 'add', brandName: addBrand.trim(), brandId: known?.brand_id ?? undefined, product: addProduct.trim(), videosPlanned: addVideos, received: addHere })
      if (d.sample) {
        const s = d.sample as Row
        setRows((xs) => [s, ...(xs || []).filter((x) => x.id !== s.id)])
        setSaveNote({ ok: true, text: d.existing ? `${s.product} was already on your list, so MVP used that one${addHere ? ' and ticked it as here' : ''}.` : `Added ${s.product} from ${s.brand_name}.` })
      }
      setAddProduct(''); setAdding(false)
    } catch (e) {
      setAddErr(e instanceof Error ? e.message : 'MVP did not answer.')
    } finally {
      setAddBusy(false)
    }
  }

  if (!rows) {
    return (
      <div className={card} style={cardStyle}>
        {loadErr
          ? <p className="text-[14px] flex items-start gap-1.5" style={{ color: AMBER }}><AlertTriangle size={16} className="mt-0.5 shrink-0" /> MVP could not read your samples: {loadErr} <button onClick={() => void load()} className="underline font-semibold">Try again</button></p>
          : <p className="text-[14px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={15} className="animate-spin" /> Reading your samples...</p>}
      </div>
    )
  }

  const searching = !!q.trim()
  const shown = (r: Row) => matchesSearch(r, q)
  const liveOf = (r: Row) => live.get(keyOf(r.brand_name, r.product)) || r.trybe_status || ''
  const mailAll = mailList(rows).filter(shown)
  // TRYBE says delivered, not yet checked: asked about first, never ticked.
  const check = mailAll.filter((r) => toCheck(r, liveOf(r)))
  const mail = mailAll.filter((r) => !toCheck(r, liveOf(r)) && !isStale(r))
  const mailOld = mailAll.filter((r) => !toCheck(r, liveOf(r)) && isStale(r))
  const steps = stepsList(rows).filter(shown)
  const matched = rows.filter(shown).length
  // Tick all shown never covers one TRYBE calls delivered: each is checked by hand.
  const tickable = mailAll.filter((r) => stageOf(r) === 'on_the_way' && !picked.has(r.id) && !toCheck(r, liveOf(r)))
  const done = rows.filter((r) => stageOf(r) === 'done' && shown(r))
    .sort((a, b) => Date.parse(b.submitted_at || '') - Date.parse(a.submitted_at || ''))
  const brandNames = Array.from(new Set(rows.map((r) => r.brand_name))).sort((a, b) => a.localeCompare(b))
  const pickedOpen = rows.filter((r) => picked.has(r.id) && stageOf(r) === 'on_the_way').length

  const COUNTS: Array<{ n: number; words: string; color: string }> = [
    { n: counts.onWay, words: 'On the way', color: ORANGE },
    { n: counts.toFilm, words: 'Here, to film', color: '#7C3AED' },
    { n: counts.toUpload, words: 'Filmed, to upload', color: '#DB2777' },
    { n: counts.sentThisMonth, words: 'Sent this month', color: GREEN },
  ]

  const chip = (text: string, color: string) => (
    <span className="text-[12px] font-semibold rounded-full px-2 py-0.5" style={{ background: `${color}1A`, color }}>{text}</span>
  )

  const stepButton = (r: Row, k: StepKey, primary: boolean) => {
    const style = primary ? { background: 'var(--accent)', color: '#fff' } : { border: '1px solid var(--border)' }
    if (k === 'came') return (
      <button onClick={() => void tick(r, 'received', true)} disabled={!!busy} className={btn} style={style}>
        {busy === `${r.id}:received` ? <Loader2 size={13} className="animate-spin" /> : <Package size={13} />} It came</button>
    )
    if (k === 'scripts') return (
      <button onClick={() => setScriptsFor((x) => (x === r.id ? null : r.id))} className={btn} style={style} aria-expanded={scriptsFor === r.id}>
        <Wand2 size={13} /> {scriptsFor === r.id ? 'Close scripts' : 'Write scripts'}</button>
    )
    if (k === 'film') return (
      <button onClick={() => void tick(r, 'filmed', true)} disabled={!!busy} className={btn} style={style}>
        {busy === `${r.id}:filmed` ? <Loader2 size={13} className="animate-spin" /> : <Video size={13} />} {Math.max(1, r.videos_planned || 1) === 1 ? 'I filmed it' : 'I filmed them'}</button>
    )
    return (
      <span className="inline-flex flex-wrap gap-1.5">
        <button onClick={() => onUpload({ brandId: r.brand_id || '', brandName: r.brand_name, product: r.product })} className={btn} style={style}>
          <UploadCloud size={13} /> Upload</button>
        <button onClick={() => void tick(r, 'submitted', true)} disabled={!!busy} className={btn} style={{ border: '1px solid var(--border)' }}>
          {busy === `${r.id}:submitted` ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} I already sent it</button>
      </span>
    )
  }

  const mailRow = (r: Row) => {
              const here = stageOf(r) !== 'on_the_way'
              const asked = daysSince(r.requested_at)
              const status = liveOf(r)
              const asks = toCheck(r, status)
              const missing = missingThoughDelivered(r, status)
              return (
                <li key={r.id} className="rounded-xl border px-3 py-2.5" style={{ borderColor: here ? `${GREEN}55` : 'var(--border)', background: here ? `${GREEN}0D` : 'transparent' }}>
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input type="checkbox" className="mt-1 w-4 h-4 shrink-0" checked={here || picked.has(r.id)} disabled={here}
                      onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n })} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] font-semibold leading-snug">{r.product}</span>
                      <span className="block text-[13px]" style={soft}>
                        {r.brand_name}{here ? ` \u00b7 came ${daysSince(r.received_at) === 0 ? 'today' : 'yesterday'}` : asked != null ? ` \u00b7 asked ${asked === 0 ? 'today' : `${asked} day${asked === 1 ? '' : 's'} ago`}` : ''}
                      </span>
                      <span className="flex flex-wrap gap-1.5 mt-1">
                        {asks && chip('TRYBE says delivered. Is it in your hands?', BLUE)}
                        {missing && chip('You said it has not come, though TRYBE says delivered', AMBER)}
                        {!here && !asks && isLate(r) && chip('Late', '#DC2626')}
                        {!here && !asks && !missing && status && chip(trybeSays(status), BLUE)}
                      </span>
                    </span>
                    {here && <button type="button" onClick={(e) => { e.preventDefault(); void tick(r, 'received', false) }} disabled={!!busy} className="text-[12px] underline shrink-0" style={soft}>Undo</button>}
                    {asks && (
                      <button type="button" onClick={(e) => { e.preventDefault(); void notHere(r) }} disabled={!!busy} className="text-[12px] font-semibold underline shrink-0" style={{ color: AMBER }}>
                        {busy === `${r.id}:not_here` ? 'Saving...' : 'Not here yet'}</button>
                    )}
                  </label>
                  {rowErr[r.id] && <p className="text-[12px] mt-1" style={{ color: AMBER }}>{rowErr[r.id]}</p>}
                </li>
              )
  }

  return (
    <div className="space-y-4">
      {/* HOW IT STANDS: four counts. */}
      <section className={card} style={cardStyle} aria-label="Samples">
        <div className="flex flex-wrap items-start gap-3">
          <span className="w-12 h-12 shrink-0 rounded-2xl inline-flex items-center justify-center" style={{ background: `${ORANGE}1F`, color: ORANGE }}><Package size={24} aria-hidden="true" /></span>
          <div className="min-w-0 flex-1 basis-[16rem]">
            <h2 className="text-[22px] font-semibold leading-tight">Samples</h2>
            <p className="text-[14px] mt-0.5" style={{ color: 'var(--text-2)' }}>Tick what came in the mail. MVP lines up what to do next with each one.</p>
            <p className="text-[13px] mt-1" style={synced && !synced.ok ? { color: AMBER } : soft}>
              {syncing ? 'Reading your sample requests on TRYBE...' : synced ? synced.text : canRead ? '' : 'Open TRYBE on your computer with SCOUT and your TRYBE sample requests come in here by themselves.'}
            </p>
            {neverSaid && (
              <p className="text-[13px] mt-1 flex flex-wrap items-center gap-2">
                <span>{neverSaid.text}</span>
                {neverSaid.back && never.some((x) => x.id === neverSaid.back) && <button onClick={() => { const r = never.find((x) => x.id === neverSaid.back); if (r) void setNeverCame(r, false) }} disabled={!!busy} className="font-semibold underline">Bring it back</button>}
              </p>
            )}
            {never.length > 0 && (
              <details className="mt-2 rounded-xl border px-3 py-2" style={{ borderColor: 'var(--border)' }}>
                <summary className="text-[13px] font-semibold cursor-pointer">Never came ({never.length})</summary>
                <p className="text-[12px] mt-1" style={soft}>You told MVP these never reached you, so they are off your lists here. TRYBE still counts each one until the brand cancels it.</p>
                <ul className="mt-1 divide-y" style={{ borderColor: 'var(--border)' }}>
                  {never.map((r) => (
                    <li key={r.id} className="py-2 flex flex-wrap items-center gap-2 text-[13px]" style={{ borderColor: 'var(--border)' }}>
                      <span className="min-w-0 flex-1"><span className="font-semibold">{r.brand_name}</span> <span style={soft}>{r.product}</span></span>
                      {onAsk && <button onClick={() => onAsk({ brandId: r.brand_id, brand: r.brand_name, note: neverCameNote(r.brand_name, r.product) })} className="underline" style={soft}>Remind {r.brand_name}</button>}
                      <button onClick={() => void setNeverCame(r, false)} disabled={!!busy} className="underline font-semibold">{busy === `${r.id}:never` ? 'Saving...' : 'Bring it back'}</button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5" data-tour="smp-counts">
          {COUNTS.map((c) => (
            <div key={c.words} className="rounded-2xl p-3.5 border-2" style={{ borderColor: c.n ? `${c.color}66` : 'var(--border)', background: c.n ? `${c.color}12` : 'transparent' }}>
              <span className="block text-[30px] font-semibold leading-none tabular-nums" style={{ color: c.n ? c.color : 'var(--text-soft)' }}>{c.n}</span>
              <span className="block text-[13px] font-semibold mt-1.5">{c.words}</span>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <label className="relative flex-1 min-w-[14rem] max-w-xl">
            <span className="sr-only">Search your samples</span>
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={soft} aria-hidden="true" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your samples by product or brand"
              className="w-full rounded-xl border pl-9 pr-3 py-2.5 text-[14px] bg-transparent" style={fieldStyle} data-tour="smp-search" />
          </label>
          {searching && <span className="text-[13px]" style={soft}>{matched} of {rows.length} sample{rows.length === 1 ? '' : 's'} match</span>}
          {searching && <button onClick={() => setQ('')} className="text-[13px] underline" style={soft}>Clear</button>}
        </div>
      </section>

      <div className="grid lg:grid-cols-2 gap-4 items-start">
        {/* WHAT CAME IN THE MAIL? */}
        <section className={card} style={cardStyle} aria-label="What came in the mail?" data-tour="smp-mail">
          <h3 className="text-[17px] font-semibold">What came in the mail?</h3>
          <p className="text-[13px] mt-0.5" style={soft}>Tick each sample that came, then press Save.</p>
          {!searching && mailAll.length === 0 && <p className="text-[13px] mt-3" style={soft}>No sample is on the way. Add one below when you ask a brand for one outside TRYBE.</p>}
          {searching && tickable.length > 1 && (
            <button onClick={() => setPicked((x) => { const n = new Set(x); tickable.forEach((r) => n.add(r.id)); return n })} className="mt-3 text-[13px] font-semibold underline" style={{ color: 'var(--accent)' }}>
              Tick all {tickable.length} shown as came</button>
          )}
          {check.length > 0 && (
            <div className="mt-3 rounded-xl border-2 p-3" style={{ borderColor: `${BLUE}55`, background: `${BLUE}0A` }} aria-label="TRYBE says these were delivered">
              <p className="text-[14px] font-semibold">TRYBE says {check.length === 1 ? 'this one was' : `these ${check.length} were`} delivered. {check.length === 1 ? 'Is it' : 'Are they'} in your hands?</p>
              <p className="text-[13px] mt-0.5" style={soft}>TRYBE marks some samples delivered before they arrive, and some never do. Tick only the ones you have in your hands, then press Save. Press Not here yet for any that have not come.</p>
              <ul className="mt-2 space-y-2">{check.map(mailRow)}</ul>
            </div>
          )}
          <ul className="mt-3 space-y-2">
            {mail.map(mailRow)}
          </ul>
          {mailOld.length > 0 && (
            <div className="mt-3">
              {!searching && (
                <button onClick={() => setOldOpen((o) => !o)} aria-expanded={oldOpen} className="w-full text-left rounded-xl border px-3 py-2.5" style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}>
                  <span className="flex items-center gap-1.5 text-[13px] font-semibold">{oldOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />} Asked over {STALE_DAYS} days ago ({mailOld.length})</span>
                  <span className="block text-[13px] mt-0.5" style={soft}>TRYBE has not said these came. Open the list to tick the ones that did, or search for one.</span>
                </button>
              )}
              {(oldOpen || searching) && <ul className="mt-2 space-y-2">{mailOld.map(mailRow)}</ul>}
            </div>
          )}
          {searching && mailAll.length === 0 && <p className="text-[13px] mt-3" style={soft}>No sample on the way matches &ldquo;{q.trim()}&rdquo;.</p>}

          {!adding
            ? <button onClick={() => { setAdding(true); setAddErr(null) }} className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: 'var(--accent)' }}><Plus size={14} /> Add a sample that is not on the list</button>
            : (
              <div className="mt-3 rounded-xl border p-3 flex flex-col gap-2" style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}>
                <div className="grid sm:grid-cols-2 gap-2">
                  <input className={field} style={fieldStyle} placeholder="Brand" value={addBrand} onChange={(e) => setAddBrand(e.target.value)} list="smp-brands" aria-label="Brand" />
                  <datalist id="smp-brands">{brandNames.map((b) => <option key={b} value={b} />)}</datalist>
                  <input className={field} style={fieldStyle} placeholder="Product" value={addProduct} onChange={(e) => setAddProduct(e.target.value)} aria-label="Product" />
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[13px]">
                  <label className="inline-flex items-center gap-1.5">Videos to make
                    <select className={field} style={fieldStyle} value={addVideos} onChange={(e) => setAddVideos(Number(e.target.value))}>
                      {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                  <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={addHere} onChange={(e) => setAddHere(e.target.checked)} /> It came already</label>
                </div>
                {addErr && <p className="text-[12px]" style={{ color: AMBER }}>{addErr}</p>}
                <div className="flex gap-2">
                  <button onClick={() => void addSample()} disabled={addBusy} className={btn} style={{ background: 'var(--accent)', color: '#fff' }}>{addBusy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Add it</button>
                  <button onClick={() => setAdding(false)} className={btn} style={{ border: '1px solid var(--border)' }}>Cancel</button>
                </div>
              </div>
            )}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button onClick={() => void saveCame()} disabled={!pickedOpen || saving} className={btn} style={{ background: pickedOpen ? GREEN : 'var(--surface-2)', color: pickedOpen ? '#fff' : 'var(--text-soft)' }}>
              {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} {pickedOpen ? `Save: ${pickedOpen} came today` : 'Tick what came, then Save'}
            </button>
          </div>
          {saveNote && <p className="text-[13px] mt-2" style={{ color: saveNote.ok ? GREEN : AMBER }}>{saveNote.text}</p>}
        </section>

        {/* NEXT STEPS: each sample's steps in order, soonest deadline first. */}
        <section className={card} style={cardStyle} aria-label="Next steps" data-tour="smp-steps">
          <h3 className="text-[17px] font-semibold">Next steps</h3>
          <p className="text-[13px] mt-0.5" style={soft}>For each sample, soonest TRYBE deadline first. Upload opens with the brand and product already picked.</p>
          {steps.length === 0 && <p className="text-[13px] mt-3" style={soft}>{searching ? <>No next step matches &ldquo;{q.trim()}&rdquo;.</> : 'Nothing to do yet. Tick a sample when it comes and its steps show here.'}</p>}
          <ul className="mt-3 space-y-3">
            {steps.map((r) => {
              const now = nowStep(r)
              const due = r.due_at ? dueWords(r.due_at, !r.due_estimated) : ''
              const late = r.due_at ? dueState(r.due_at)?.state === 'late' : false
              const onWay = stageOf(r) === 'on_the_way'
              const missing = missingThoughDelivered(r, liveOf(r))
              return (
                <li key={r.id} className="rounded-xl border p-3" style={{ borderColor: late || onWay ? '#DC262655' : 'var(--border)' }}>
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-[14px] font-semibold">{r.product}</span>
                    <span className="text-[13px]" style={soft}>{r.brand_name}</span>
                    {due && <span className="ml-auto text-[12px] font-semibold" style={{ color: late ? '#DC2626' : 'var(--text-2)' }}>{due}</span>}
                    {!due && onWay && <span className="ml-auto text-[12px] font-semibold" style={{ color: '#DC2626' }}>{askedWords(daysSince(r.requested_at))}</span>}
                  </div>
                  {missing && <p className="text-[12px] mt-1 font-semibold" style={{ color: AMBER }}>TRYBE says it was delivered, and you said it has not come.</p>}
                  {!onWay && r.trybe_fulfilled === true && !r.submitted_at && <p className="text-[12px] mt-1 font-semibold" style={{ color: BLUE }}>TRYBE says a video went to {r.brand_name}. If you sent it, press I already sent it.</p>}
                  <ol className="mt-2 space-y-1.5">
                    {stepsOf(r).map((s) => (
                      <li key={s.key} className="flex flex-wrap items-center gap-2 text-[13px]">
                        <span className="w-5 h-5 shrink-0 rounded-full inline-flex items-center justify-center" style={s.done ? { background: GREEN, color: '#fff' } : { border: `2px solid ${s.key === now ? 'var(--accent)' : 'var(--border)'}` }}>
                          {s.done && <Check size={12} aria-label="Done" />}
                        </span>
                        <span className={s.done ? 'line-through' : s.key === now ? 'font-semibold' : ''} style={s.done ? soft : undefined}>{s.words}</span>
                        {!s.done && (s.key === now || (s.key !== 'came' && !onWay)) && <span className="ml-auto">{stepButton(r, s.key, s.key === now)}</span>}
                      </li>
                    ))}
                  </ol>
                  {onWay && onAsk && (
                    <button onClick={() => onAsk({ brandId: r.brand_id, brand: r.brand_name, note: missing ? deliveredChaseNote(r.brand_name, r.product) : chaseNote(r.brand_name, r.product) })} className={`${btn} mt-2`} style={{ border: '1px solid var(--border)' }}>
                      <MessageSquare size={13} /> Ask {r.brand_name} about it</button>
                  )}
                  {!onWay && late && onAsk && (
                    <button onClick={() => onAsk({ brandId: r.brand_id, brand: r.brand_name, note: moreTimeNote(r.brand_name, r.product, r.due_at ?? null) })} className={`${btn} mt-2`} style={{ border: '1px solid var(--border)' }}>
                      <MessageSquare size={13} /> Ask {r.brand_name} for more time</button>
                  )}
                  {(onWay || late) && onAsk && <p className="text-[12px] mt-1" style={soft}>Opens your chat with {r.brand_name} with a note written. You read it and press Send yourself.</p>}
                  {/* It never came: remind the brand, or have MVP forget it. */}
                  {!r.filmed_at && !r.submitted_at && (
                    <button onClick={() => setAskNever((k) => (k === r.id ? null : r.id))} aria-expanded={askNever === r.id} className={`${btn} mt-2`} style={{ border: '1px solid var(--border)', color: 'var(--text-2)' }}>
                      <PackageX size={13} /> Never got it</button>
                  )}
                  {askNever === r.id && (
                    <div className="rounded-xl border p-3 mt-2" style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}>
                      <p className="text-[13px] font-semibold">The {r.product} sample never reached you?</p>
                      <p className="text-[12px] mt-0.5" style={soft}>{FORGET_WORDS}</p>
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {onAsk && <button onClick={() => onAsk({ brandId: r.brand_id, brand: r.brand_name, note: neverCameNote(r.brand_name, r.product) })} className={btn} style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}><MessageSquare size={13} /> Remind {r.brand_name}</button>}
                        <button onClick={() => void setNeverCame(r, true)} disabled={!!busy} className={btn} style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>{busy === `${r.id}:never` ? <Loader2 size={13} className="animate-spin" /> : <PackageX size={13} />} Forget it</button>
                        <button onClick={() => setAskNever(null)} className="text-[13px] underline px-2" style={soft}>Close</button>
                      </div>
                    </div>
                  )}
                  {rowErr[r.id] && <p className="text-[12px] mt-1" style={{ color: AMBER }}>{rowErr[r.id]}</p>}
                  {scriptsFor === r.id && (
                    <div className="mt-3">
                      <TrybeVideoIdeas brandId={r.brand_id || ''} sampleId={r.id} name={r.brand_name} plan={r.ideas} canRead={canRead} isAdmin={isAdmin}
                        onPlan={(p) => patchRow(r.id, { ideas: p })} />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>

          {done.length > 0 && (
            <div className="mt-4">
              <button onClick={() => setDoneOpen((o) => !o)} className="inline-flex items-center gap-1.5 text-[13px] font-semibold" aria-expanded={doneOpen}>
                {doneOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />} Done ({done.length})
              </button>
              {doneOpen && (
                <ul className="mt-2 space-y-1">
                  {done.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center gap-2 text-[13px]">
                      <Check size={13} style={{ color: GREEN }} aria-hidden="true" />
                      <span className="font-semibold">{r.product}</span>
                      <span style={soft}>{r.brand_name}{r.submitted_at ? ` \u00b7 sent ${new Date(r.submitted_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}</span>
                      <button onClick={() => void tick(r, 'submitted', false)} disabled={!!busy} className="ml-auto text-[12px] underline" style={soft}>Undo</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
