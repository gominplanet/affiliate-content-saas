'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Amazon Live follow-up (Labs). Paste the replay link, SCOUT reads the page,
// MVP transcribes it, finds each product's moment and cuts a clip per product.
// Every clip opens in Clip Factory as a draft; nothing posts from here.
// Each step shows what actually happened, failure included (lib/live-followup).
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Loader2, Radio, Scissors, Copy, Trash2, Download, ArrowRight } from 'lucide-react'
import { toast } from 'sonner'
import { requestLiveReplay } from '@/lib/extension-frame'
import { fmtClock, shortTitle, windowShare, type LiveMoment } from '@/lib/live-followup'
import { useLook } from '@/components/layout/shell-nav-context'
import PageHero from '@/components/layout/PageHero'

type Followup = {
  audio_url?: string | null
  id: string; plan_id: string | null; replay_url: string; title: string | null; stream_url: string | null
  page_asins: string[]; duration_sec: number | null; moments: LiveMoment[]; missing: Array<{ asin: string; title: string }>
  state: 'read' | 'transcribed' | 'matched'; error: string | null; created_at: string
}
type ListRow = { id: string; title: string | null; state: string; error: string | null; moments: LiveMoment[]; created_at: string }
type Plan = { id: string; title: string; updated_at: string }

const SCOUT_ERRORS: Record<string, string> = {
  'not-installed': 'SCOUT is not installed in this browser.',
  'needs-update': 'SCOUT needs updating to read Live replays. Chrome updates it on its own; restart Chrome if it has not.',
  'signed-out': 'Amazon asked SCOUT to sign in. Sign in to Amazon in this browser and try again.',
  'no-stream': 'SCOUT opened the replay but the video never started. Open the link yourself to check it plays, then try again.',
  'not-a-live-page': 'That is not an amazon.com/live link.',
  'bad-url': 'That link could not be read.',
  timeout: 'SCOUT did not answer in time.',
}

async function post(body: Record<string, unknown>) {
  const r = await fetch('/api/live/followup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  return { ok: r.ok, j }
}

export default function LiveFollowup() {
  // The new look (lib/look, behind Labs): the shared header card.
  const teal = useLook() === 'teal'
  const [list, setList] = useState<ListRow[] | null>(null)
  const [listError, setListError] = useState<string | null>(null)
  const [plans, setPlans] = useState<Plan[]>([])
  const [url, setUrl] = useState('')
  const [planId, setPlanId] = useState('')
  const [reading, setReading] = useState(false)
  const [usingScout, setUsingScout] = useState(false)
  const [readError, setReadError] = useState<string | null>(null)
  const [current, setCurrent] = useState<Followup | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [roundup, setRoundup] = useState<{ text: string; noLink: string[] } | null>(null)

  const loadList = useCallback(async () => {
    try {
      const r = await fetch('/api/live/followup', { cache: 'no-store' })
      const j = await r.json()
      if (j.error) setListError(j.error)
      setList(j.followups ?? [])
    } catch (e) { setListError(String(e)); setList([]) }
  }, [])
  useEffect(() => {
    loadList()
    fetch('/api/live/plans', { cache: 'no-store' }).then((r) => r.json()).then((j) => setPlans(j.plans ?? [])).catch(() => {})
  }, [loadList])

  const open = useCallback(async (id: string) => {
    setRoundup(null)
    const r = await fetch(`/api/live/followup?id=${id}`, { cache: 'no-store' })
    const j = await r.json()
    if (j.followup) setCurrent(j.followup)
    else toast.error(j.error || 'Could not open it.')
  }, [])

  async function readReplay() {
    setReading(true); setReadError(null)
    try {
      // SCOUT reads the replay in the creator's browser: MVP's server never
      // reads an Amazon page (lib/amazon-page-guard). The first call answers
      // tryScout, and the second carries what SCOUT read.
      let res = await post({ action: 'create', replayUrl: url.trim(), planId: planId || null })
      if (!res.ok && res.j.tryScout) {
        setUsingScout(true)
        const read = await requestLiveReplay(url.trim())
        if (!read.ok) { setReadError(`SCOUT could not read this replay: ${SCOUT_ERRORS[read.error || ''] || read.error || 'unknown'}`); return }
        res = await post({ action: 'create', replayUrl: url.trim(), planId: planId || null, read })
      }
      if (!res.ok) { setReadError(res.j.error || 'Could not save it.'); return }
      setCurrent(res.j.followup); setUrl(''); loadList()
      const n = res.j.followup?.page_asins?.length ?? 0
      toast.success(`Found the replay and ${n} product${n === 1 ? '' : 's'} you showed${res.j.captions === 'amazon' ? `, with Amazon's captions (${res.j.words} words), so no transcription is needed` : ''}`)
    } finally { setReading(false); setUsingScout(false) }
  }

  async function step(action: 'transcribe' | 'match', label: string) {
    if (!current) return
    setBusy(action)
    try {
      const { ok, j } = await post({ action, id: current.id })
      if (j.followup) setCurrent(j.followup)
      if (!ok) toast.error(j.error || `${label} failed`)
      else toast.success(action === 'transcribe' ? `Transcribed: ${j.words} words` : `Found ${j.followup?.moments?.length ?? 0} products in the replay`)
      loadList()
    } finally { setBusy(null) }
  }

  // The creator's framing while they adjust it, per product, before a cut.
  const [draftX, setDraftX] = useState<Record<string, number>>({})

  async function cut(m: LiveMoment) {
    if (!current) return
    setBusy(`clip:${m.asin}`)
    try {
      const x = draftX[m.asin]
      const { ok, j } = await post({ action: 'clip', id: current.id, asin: m.asin, ...(x != null ? { cropX: x } : {}), layout: m.layout ?? 'center' })
      if (j.followup) setCurrent(j.followup)
      setDraftX((d) => { const n = { ...d }; delete n[m.asin]; return n })
      if (!ok) toast.error(j.error || 'The clip could not be cut')
    } finally { setBusy(null) }
  }

  async function frame(m: LiveMoment, extra: Record<string, unknown> = {}) {
    if (!current) return
    setBusy(`frame:${m.asin}`)
    try {
      const { ok, j } = await post({ action: 'frame', id: current.id, asin: m.asin, refind: true, ...extra })
      if (j.followup) setCurrent(j.followup)
      setDraftX((d) => { const n = { ...d }; delete n[m.asin]; return n })
      if (!ok) toast.error(j.error || 'No frame could be read')
    } finally { setBusy(null) }
  }

  async function setLayout(m: LiveMoment, layout: 'center' | 'split') {
    if (!current) return
    const moments = current.moments.map((x) => (x.asin === m.asin ? { ...x, layout } : x))
    setCurrent({ ...current, moments })
  }

  async function writeRoundup() {
    if (!current) return
    setBusy('roundup')
    try {
      const { ok, j } = await post({ action: 'roundup', id: current.id })
      if (!ok) toast.error(j.error || 'Could not write it')
      else setRoundup({ text: j.text, noLink: j.noLink ?? [] })
    } finally { setBusy(null) }
  }

  async function remove(id: string) {
    await post({ action: 'delete', id })
    if (current?.id === id) setCurrent(null)
    loadList()
  }

  const card = 'rounded-2xl border p-5 flex flex-col gap-3'
  const cardStyle = { borderColor: 'var(--border)', background: 'var(--surface)' }
  const btn = 'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold disabled:opacity-50'

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">
      {teal ? (
        <PageHero
          title="Live follow-up"
          subtitle="After a Live, paste the replay link. MVP finds the moment you showed each product, cuts a vertical clip for each, and writes an everything I showed post. Nothing posts from here: each clip opens in Clip Factory as a draft."
        />
      ) : (
        <>
          <header>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: 'var(--text-faint)' }}>Amazon Live</p>
            <h1 className="text-[24px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>Live follow-up</h1>
            <p className="text-[13px] max-w-2xl" style={{ color: 'var(--text-soft)' }}>
              After a Live, paste the replay link. MVP finds the moment you showed each product, cuts a vertical clip for each, and writes an &quot;everything I showed&quot; post. Nothing posts from here: each clip opens in Clip Factory as a draft.
            </p>
          </header>
        </>
      )}

      <section className={card} style={cardStyle}>
        <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>New follow-up</h2>
        <label className="flex flex-col gap-1">
          <span className="text-[12px]" style={{ color: 'var(--text-soft)' }}>Replay link (amazon.com/live/...)</span>
          <input id="live-replay-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.amazon.com/live/broadcast/..."
            className="rounded-lg border px-3 py-2 text-[13px] bg-transparent" style={{ borderColor: 'var(--border)', color: 'var(--text)' }} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[12px]" style={{ color: 'var(--text-soft)' }}>Show plan from Amazon Live Prep (recommended: MVP looks for those products in that order)</span>
          <select id="live-plan" value={planId} onChange={(e) => setPlanId(e.target.value)} className="rounded-lg border px-3 py-2 text-[13px] bg-transparent" style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>
            <option value="">No plan: use the products on the replay page</option>
            {plans.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
        </label>
        <div className="flex items-center gap-3 flex-wrap">
          <button data-tour="lf-read" onClick={readReplay} disabled={reading || !/amazon\.com\/live\//i.test(url)} className={`${btn} text-white bg-[#7C3AED]`}>
            {reading ? <Loader2 size={13} className="animate-spin" /> : <Radio size={13} />} {reading ? (usingScout ? 'SCOUT is reading the replay…' : 'Reading the replay…') : 'Read the replay'}
          </button>
          {reading && usingScout && <span className="text-[12px]" style={{ color: 'var(--text-faint)' }}>A tab opens for a few seconds while the video starts, then closes.</span>}
        </div>
        {readError && <p className="text-[12.5px] text-[#ff3b30]">{readError}</p>}
      </section>

      {current && (
        <section className={card} style={cardStyle}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold truncate" style={{ color: 'var(--text)' }}>{current.title || 'Amazon Live replay'}</h2>
              <p className="text-[12px]" style={{ color: 'var(--text-faint)' }}>
                {current.duration_sec ? `${fmtClock(current.duration_sec)} long · ` : ''}{current.page_asins.length} products on the page · <a href={current.replay_url} target="_blank" rel="noopener noreferrer" className="underline">open the replay</a>
              </p>
            </div>
            <button onClick={() => remove(current.id)} aria-label="Delete" title="Delete" className="p-1.5" style={{ color: 'var(--text-faint)' }}><Trash2 size={15} /></button>
          </div>
          {current.error && <p className="text-[12.5px] text-[#ff3b30]">Last step failed: {current.error}</p>}
          {current.state !== 'read' && !current.audio_url && (
            <p className="text-[12px]" style={{ color: 'var(--text-faint)' }}>Using Amazon&apos;s own captions for this replay, so no transcription was needed.</p>
          )}

          <div className="flex flex-wrap gap-2">
            <button onClick={() => step('transcribe', 'Transcribing')} disabled={!!busy} className={`${btn} border`} style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>
              {busy === 'transcribe' && <Loader2 size={13} className="animate-spin" />}
              {current.state === 'read' ? '1. Transcribe the replay' : current.audio_url ? 'Transcribe again' : 'Transcribe with Whisper instead'}
            </button>
            <button onClick={() => step('match', 'Finding the products')} disabled={!!busy || current.state === 'read'} className={`${btn} border`} style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>
              {busy === 'match' && <Loader2 size={13} className="animate-spin" />}
              {current.state === 'matched' ? 'Find the products again' : '2. Find each product'}
            </button>
            <button onClick={writeRoundup} disabled={!!busy} className={`${btn} border`} style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>
              {busy === 'roundup' && <Loader2 size={13} className="animate-spin" />} Write the roundup post
            </button>
          </div>
          {busy === 'transcribe' && <p className="text-[12px]" style={{ color: 'var(--text-faint)' }}>Pulling the audio and transcribing. An hour long Live takes a few minutes.</p>}

          {current.state === 'matched' && current.moments.length === 0 && (
            <p className="text-[12.5px] text-[#ff9500]">No product could be placed in the replay. Check the plan matches this Live.</p>
          )}

          {current.moments.length > 0 && (
            <ul className="flex flex-col gap-3">
              {current.moments.map((m) => (
                <li key={m.asin} className="rounded-xl border p-3 flex flex-col sm:flex-row gap-3" style={{ borderColor: 'var(--border)' }}>
                  {m.clipUrl
                    ? <video src={m.clipUrl} controls playsInline className="w-full sm:w-36 aspect-[9/16] rounded-lg bg-black object-cover flex-shrink-0" />
                    : <div className="w-full sm:w-36 aspect-[9/16] rounded-lg flex-shrink-0 grid place-items-center text-[11px] text-center px-2" style={{ background: 'var(--border)', color: 'var(--text-faint)' }}>{busy === `clip:${m.asin}` ? 'Cutting…' : 'No clip yet'}</div>}
                  <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                    <p className="text-[13.5px] font-semibold" style={{ color: 'var(--text)' }}>{shortTitle(m.title)}</p>
                    <p className="text-[12px] tabular-nums" style={{ color: 'var(--text-faint)' }}>{fmtClock(m.startSec)} to {fmtClock(m.endSec)} in the replay ({Math.round(m.endSec - m.startSec)}s)</p>
                    {m.hook && <p className="text-[12.5px]" style={{ color: 'var(--text-soft)' }}>&ldquo;{m.hook}&rdquo;</p>}
                    {m.clipError && <p className="text-[12px] text-[#ff3b30]">{m.clipError}</p>}
                    <Framing m={m} x={draftX[m.asin] ?? m.cropX ?? 0.5} busy={busy === `frame:${m.asin}`} disabled={!!busy}
                      onX={(x) => setDraftX((d) => ({ ...d, [m.asin]: x }))} onFind={() => frame(m)} onLayout={(l) => setLayout(m, l)} edited={draftX[m.asin] != null} />
                    <div className="flex flex-wrap gap-2 mt-1">
                      <button onClick={() => cut(m)} disabled={!!busy} className={`${btn} border`} style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>
                        {busy === `clip:${m.asin}` ? <Loader2 size={13} className="animate-spin" /> : <Scissors size={13} />} {m.clipUrl ? 'Cut again with this framing' : 'Cut the clip'}
                      </button>
                      {m.clipUrl && (<>
                        <Link href={`/clip-factory?liveClip=${encodeURIComponent(m.clipUrl)}&product=${m.asin}&name=${encodeURIComponent(shortTitle(m.title))}`} className={`${btn} text-white bg-[#7C3AED]`}>
                          Open in Clip Factory <ArrowRight size={12} />
                        </Link>
                        <a href={m.clipUrl} target="_blank" rel="noopener noreferrer" className={`${btn}`} style={{ color: 'var(--text-soft)' }}><Download size={13} /> Download</a>
                      </>)}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {current.missing.length > 0 && (
            <p className="text-[12px] text-[#ff9500]">Not found in the replay: {current.missing.map((x) => shortTitle(x.title)).join(', ')}.</p>
          )}

          {roundup && (
            <div className="flex flex-col gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-soft)' }}>Roundup post</span>
              <textarea id="live-roundup" value={roundup.text} onChange={(e) => setRoundup({ ...roundup, text: e.target.value })} rows={10}
                className="rounded-lg border p-2 text-[12.5px] bg-transparent" style={{ borderColor: 'var(--border)', color: 'var(--text)' }} />
              {roundup.noLink.length > 0 && <p className="text-[12px] text-[#ff9500]">No link could be made for: {roundup.noLink.map(shortTitle).join(', ')}. They are left out.</p>}
              <button onClick={() => { navigator.clipboard.writeText(roundup.text).then(() => toast.success('Copied'), () => toast.error('Copy failed: select the text instead')) }} className={`${btn} border self-start`} style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>
                <Copy size={13} /> Copy
              </button>
            </div>
          )}
        </section>
      )}

      <section data-tour="lf-earlier" className="flex flex-col gap-2">
        <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>Earlier follow-ups</h2>
        {listError && <p className="text-[12.5px] text-[#ff3b30]">{listError}</p>}
        {list === null && <p className="text-[12.5px]" style={{ color: 'var(--text-faint)' }}><Loader2 size={13} className="inline animate-spin" /> Loading…</p>}
        {list && list.length === 0 && !listError && <p className="text-[12.5px]" style={{ color: 'var(--text-faint)' }}>None yet.</p>}
        {list && list.length > 0 && (
          <ul className="rounded-xl border divide-y" style={{ borderColor: 'var(--border)' }}>
            {list.map((f) => (
              <li key={f.id}>
                <button onClick={() => open(f.id)} className="w-full text-left px-4 py-2.5 text-[13px] flex items-center justify-between gap-3" style={{ color: 'var(--text)' }}>
                  <span className="truncate">{f.title || 'Amazon Live replay'}</span>
                  <span className="text-[11.5px] flex-shrink-0" style={{ color: f.error ? '#ff3b30' : 'var(--text-faint)' }}>
                    {f.error ? 'needs a retry' : f.state === 'matched' ? `${(f.moments ?? []).length} products` : f.state}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

/** Where the 9:16 window sits on the frame: the still from the moment with
 *  the window drawn on it, a slider to move it, and the layout. Before any
 *  still exists, one button gets it (and finds the speaker). */
function Framing(p: { m: LiveMoment; x: number; busy: boolean; disabled: boolean; edited: boolean; onX: (x: number) => void; onFind: () => void; onLayout: (l: 'center' | 'split') => void }) {
  const { m } = p
  const w = windowShare(m.frameAspect)
  const status = p.edited ? 'Your framing: cut again to use it.'
    : m.framing === 'auto' ? 'MVP found the speaker and centred the clip on them.'
      : m.framing === 'manual' ? 'Your framing.'
        : m.framing === 'centre' ? `Centred: ${m.frameNote || 'no speaker was found.'}` : null
  if (!m.frameUrl) {
    return (
      <div className="flex items-center gap-2 flex-wrap">
        <button onClick={p.onFind} disabled={p.disabled} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold border disabled:opacity-50" style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>
          {p.busy && <Loader2 size={13} className="animate-spin" />} {p.busy ? 'Finding the speaker…' : 'Frame on the speaker'}
        </button>
        {status && <span className="text-[12px]" style={{ color: m.framing === 'centre' ? '#ff9500' : 'var(--text-faint)' }}>{status}</span>}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-2 rounded-xl border p-3" style={{ borderColor: 'var(--border)' }}>
      <div className="relative w-full max-w-md rounded-lg overflow-hidden bg-black" style={{ aspectRatio: String(m.frameAspect || 16 / 9) }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={m.frameUrl} alt="A still from this moment" className="absolute inset-0 w-full h-full object-cover" />
        {m.layout !== 'split' && (<>
          <div className="absolute inset-y-0 left-0 bg-black/55" style={{ width: `${p.x * (1 - w) * 100}%` }} />
          <div className="absolute inset-y-0 border-2 border-white rounded-sm" style={{ left: `${p.x * (1 - w) * 100}%`, width: `${w * 100}%` }} />
          <div className="absolute inset-y-0 right-0 bg-black/55" style={{ width: `${(1 - w - p.x * (1 - w)) * 100}%` }} />
        </>)}
      </div>
      {m.layout !== 'split' && (
        <label className="flex items-center gap-2 text-[12px]" style={{ color: 'var(--text-soft)' }}>
          Left
          <input id={`frame-x-${m.asin}`} type="range" min={0} max={1000} value={Math.round(p.x * 1000)} onChange={(e) => p.onX(Number(e.target.value) / 1000)} className="flex-1 max-w-xs" />
          Right
        </label>
      )}
      <div className="flex items-center gap-2 flex-wrap text-[12px]">
        <button onClick={() => p.onLayout('center')} className={`rounded-full border px-2.5 py-1 ${m.layout !== 'split' ? 'font-semibold' : ''}`} style={{ borderColor: m.layout !== 'split' ? '#7C3AED' : 'var(--border)', color: m.layout !== 'split' ? '#7C3AED' : 'var(--text-soft)' }}>Crop to the speaker</button>
        <button onClick={() => p.onLayout('split')} className={`rounded-full border px-2.5 py-1 ${m.layout === 'split' ? 'font-semibold' : ''}`} style={{ borderColor: m.layout === 'split' ? '#7C3AED' : 'var(--border)', color: m.layout === 'split' ? '#7C3AED' : 'var(--text-soft)' }}>Split screen (whole frame below)</button>
        <button onClick={p.onFind} disabled={p.disabled} className="underline disabled:opacity-50" style={{ color: 'var(--text-faint)' }}>{p.busy ? 'Finding…' : 'Find the speaker again'}</button>
      </div>
      {status && <p className="text-[12px]" style={{ color: m.framing === 'centre' && !p.edited ? '#ff9500' : 'var(--text-faint)' }}>{status}</p>}
    </div>
  )
}
