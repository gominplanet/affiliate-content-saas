'use client'

// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EDITED VIDEOS (lib/edited-videos; Seb, 2026-12-02: "If I leave the editing
// ... and I haven't downloaded anything, I haven't pushed anything to the
// brand, how do I get back to that page? We should be able to have like the
// last few videos that we've done and be able to trash them, and also have a
// notice that says ... how much time do we have until MVP deletes the videos
// ... we also have to have edited videos so we can go back onto it if we need
// to change anything or download or submit"). Under Videos: every Video
// Builder video, by brand and product, newest first. Watch, download, open
// its set to change it or send it, or remove it; and what MVP keeps, for how long.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, AlertTriangle, Film, Play, Download, Trash2, Wand2, RefreshCw, Info, Send, X } from 'lucide-react'
import { bySet, sentWords, takesWords, deleteWords, KEEP_NOTICE } from '@/lib/edited-videos'
import { downloadHref, downloadName } from '@/lib/storage-url'

const ACCENT = 'var(--accent)'
const AMBER = '#B45309'
const RED = '#DC2626'
const GREEN = '#15803D'
const soft = { color: 'var(--text-3)' }
const TONE: Record<string, string> = { ok: GREEN, warn: AMBER, bad: RED, soft: 'var(--text-3)' }

export interface EditedVideo {
  id: string; name: string | null; status: string; note: string | null; createdAt: string; madeAt: string | null
  outputs: Record<string, { url: string; seconds: number }> | null
  keep?: string | null
  studio: { brandId: string; send: { state?: string; at?: string | null; note?: string | null } | null; role?: string | null } | null
  setId: string | null; brandName: string; setProduct: string | null
  takes: { until: string | null; gone: boolean }
  /** When MVP deletes it, and why then (lib/edited-videos videoDeleteAt). */
  deleteAt?: { at: string; basis: 'sent' | 'made' } | null
}

const STATUS: Record<string, { text: string; tone: string }> = {
  done: { text: 'Ready', tone: 'ok' }, failed: { text: 'Not made', tone: 'bad' },
  making: { text: 'Being made', tone: 'soft' }, ready_to_make: { text: 'Waiting its turn', tone: 'soft' },
  reading: { text: 'Being read', tone: 'soft' }, queued: { text: 'In line', tone: 'soft' },
}

export default function TrybeEditedVideos({ onOpen, onBuilder, editingOff = false }: {
  /** Open the set in the Video Builder at its Make step, to change or send a video. */
  onOpen: (set: { brandId: string; brandName: string; product: string }) => void
  onBuilder: () => void
  /** Video editing switched off (lib/video-editing): no button leads into the
   *  Video Builder, which is dormant; watching, downloading and removing stay. */
  editingOff?: boolean
}) {
  const [videos, setVideos] = useState<EditedVideo[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [watching, setWatching] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [asked, setAsked] = useState<string | null>(null)
  const [said, setSaid] = useState<{ id: string; tone: 'ok' | 'bad'; text: string } | null>(null)

  const load = useCallback(async () => {
    setBusy(true); setErr(null)
    try {
      const r = await fetch('/api/review-edit?builder=all', { cache: 'no-store', signal: AbortSignal.timeout(60_000) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || `MVP answered ${r.status}`)
      setVideos(Array.isArray(j.videos) ? j.videos as EditedVideo[] : [])
    } catch (e) { setErr(e instanceof Error ? (e.name === 'TimeoutError' ? 'MVP took too long to answer' : e.message) : 'No answer') } finally { setBusy(false) }
  }, [])
  useEffect(() => { void load() }, [load])

  const groups = useMemo(() => bySet((videos ?? []).map((v) => ({ ...v, brandId: v.studio?.brandId ?? '', product: v.setProduct }))), [videos])

  async function remove(v: EditedVideo) {
    setRemoving(v.id); setSaid(null)
    try {
      const r = await fetch('/api/review-edit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'remove', id: v.id }), signal: AbortSignal.timeout(60_000) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || `MVP answered ${r.status}`)
      setVideos((xs) => (xs ?? []).filter((x) => x.id !== v.id))
      setSaid({ id: v.id, tone: 'ok', text: `Removed ${v.name || 'the video'}: its file is deleted from MVP.` })
    } catch (e) { setSaid({ id: v.id, tone: 'bad', text: `Not removed: ${e instanceof Error ? e.message : 'no answer'}` }) } finally { setRemoving(null); setAsked(null) }
  }

  return (
    <section className="rounded-2xl border p-5 space-y-4" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }} aria-label="Edited videos">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-[16rem]">
          <h2 className="text-[20px] font-semibold inline-flex items-center gap-2"><Film size={19} style={{ color: ACCENT }} /> Edited videos</h2>
          <p className="text-[13px]" style={soft}>Every video the Video Builder made for you, by brand and product, newest first. {editingOff ? 'Watch it, download it, or remove it.' : 'Watch it, download it, open it to change or send it, or remove it.'}</p>
        </div>
        <button onClick={() => void load()} disabled={busy} className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[13px] font-semibold disabled:opacity-50" style={{ borderColor: 'var(--border)' }}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Check again
        </button>
      </div>
      <p data-tour="edv-keep" className="rounded-xl px-3.5 py-3 text-[13px] flex items-start gap-2" style={{ background: 'rgb(var(--brand-rgb) / 0.06)' }}><Info size={15} className="mt-0.5 shrink-0" style={{ color: ACCENT }} /> <span>{KEEP_NOTICE}</span></p>

      {!videos && !err && <p className="text-[13px] inline-flex items-center gap-1.5" style={soft}><Loader2 size={14} className="animate-spin" /> Reading your videos...</p>}
      {err && <p className="text-[13px] inline-flex items-start gap-1.5" style={{ color: AMBER }}><AlertTriangle size={15} className="mt-0.5 shrink-0" /> MVP could not read your videos: {err}. Press Check again.</p>}
      {videos && videos.length === 0 && (
        <div data-tour="edv-empty" className="rounded-xl p-4" style={{ background: 'rgb(var(--brand-rgb) / 0.05)' }}>
          <p className="text-[14px] font-semibold">No edited videos yet.</p>
          <p className="text-[13px] mt-1" style={soft}>{editingOff ? 'Videos the Video Builder made before video editing was switched off show here.' : 'Videos the Video Builder makes show here, so you can come back to them.'}</p>
          {!editingOff && <button onClick={onBuilder} className="mt-3 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[14px] font-semibold" style={{ background: ACCENT, color: '#fff' }}><Wand2 size={15} /> Open the Video Builder</button>}
        </div>
      )}

      {groups.map((g) => (
        <div key={g.setId || g.brandId} data-tour="edv-set" className="rounded-xl border" style={{ borderColor: 'var(--border)' }}>
          <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b" style={{ borderColor: 'var(--border)' }}>
            <p className="flex-1 min-w-[14rem] text-[15px] font-semibold">{g.brandName}{g.product ? <><span className="font-normal" style={soft}> · </span>{g.product}</> : null} <span className="text-[13px] font-normal" style={soft}>{g.videos.length} video{g.videos.length === 1 ? '' : 's'}</span></p>
            {g.product && g.brandId && !editingOff && (
              <button onClick={() => onOpen({ brandId: g.brandId, brandName: g.brandName, product: g.product! })} className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-semibold" style={{ background: ACCENT, color: '#fff' }}>
                <Wand2 size={14} /> Change or send in the Video Builder
              </button>
            )}
          </div>
          <ul className="divide-y" style={{ borderColor: 'var(--border)' }}>
            {g.videos.map((v) => {
              const out = v.outputs ? Object.values(v.outputs)[0] ?? null : null
              const st = STATUS[v.status] ?? { text: v.status, tone: 'soft' }
              const sent = sentWords(v.studio?.send, g.brandName)
              const takes = v.status === 'done' ? takesWords(v.takes) : null
              const name = v.name || 'A video'
              return (
                <li key={v.id} className="px-4 py-3 grid gap-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[14px] font-semibold flex-1 min-w-[12rem]">{name}</p>
                    <span className="text-[12px] font-semibold rounded-full px-2.5 py-0.5" style={{ color: TONE[st.tone], background: 'var(--surface-2, rgba(0,0,0,.04))' }}>{st.text}</span>
                  </div>
                  <p className="text-[13px] flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="inline-flex items-center gap-1" style={{ color: TONE[sent.tone] }}><Send size={12} /> {sent.text}.</span>
                    <span style={soft}>Made {new Date(v.madeAt || v.createdAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}{out?.seconds ? `, ${Math.round(out.seconds)} seconds` : ''}.</span>
                  </p>
                  {v.status === 'failed' && v.note && <p className="text-[13px]" style={{ color: RED }}>{v.note}</p>}
                  {takes && <p className="text-[13px]" style={{ color: TONE[takes.tone] }}>{takes.text}</p>}
                  {/* WHEN MVP DELETES IT (Seb, 2026-12-02: 14 days after sent, 30 if never sent). */}
                  {v.deleteAt && (() => { const d = deleteWords(v.deleteAt); return <p className="text-[13px] font-semibold" style={{ color: TONE[d.tone] }}>{d.text}</p> })()}
                  <div data-tour="edv-actions" className="flex flex-wrap items-center gap-2 mt-0.5">
                    {out && <button onClick={() => setWatching(watching === v.id ? null : v.id)} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-semibold" style={{ borderColor: 'var(--border)' }}>{watching === v.id ? <X size={13} /> : <Play size={13} />} {watching === v.id ? 'Close' : 'Watch'}</button>}
                    {out && <a href={downloadHref(out.url, downloadName(v.keep || name, out.url))} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-semibold" style={{ borderColor: 'var(--border)' }}><Download size={13} /> Download</a>}
                    {asked === v.id ? (
                      <span className="inline-flex items-center gap-2 text-[13px]">
                        <span style={{ color: RED }}>{v.studio?.send?.state === 'in_review' || v.studio?.send?.state === 'sent_unconfirmed' ? `Remove it from MVP for good? The one you sent stays with ${g.brandName} on TRYBE.` : 'Remove it for good?'}</span>
                        <button onClick={() => void remove(v)} disabled={removing === v.id} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold disabled:opacity-50" style={{ background: RED, color: '#fff' }}>{removing === v.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />} Remove</button>
                        <button onClick={() => setAsked(null)} className="font-semibold" style={soft}>Keep it</button>
                      </span>
                    ) : (
                      <button onClick={() => { setAsked(v.id); setSaid(null) }} disabled={v.status === 'making'} title={v.status === 'making' ? 'It is being made right now: remove it once it is done.' : undefined} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-semibold disabled:opacity-40" style={{ borderColor: 'var(--border)', color: RED }}><Trash2 size={13} /> Remove</button>
                    )}
                  </div>
                  {said?.id === v.id && <p className="text-[13px]" style={{ color: said.tone === 'ok' ? GREEN : RED }}>{said.text}</p>}
                  {watching === v.id && out && <video src={out.url} controls playsInline autoPlay className="mt-1 w-full max-w-[280px] rounded-xl bg-black" style={{ aspectRatio: '9 / 16' }} />}
                </li>
              )
            })}
          </ul>
        </div>
      ))}
      {said && !(videos ?? []).some((v) => v.id === said.id) && <p className="text-[13px]" style={{ color: said.tone === 'ok' ? GREEN : RED }}>{said.text}</p>}
    </section>
  )
}
