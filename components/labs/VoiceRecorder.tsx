'use client'

// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// RECORD YOUR VOICE IN MVP (Seb, 2026-12-02: "have mvp record the voice
// coming from a computer or a phone and save it"). Press Record, pick the
// microphone if there is more than one, watch the level move, stop, listen
// back, then use it: the recording goes into the set exactly as an added
// file would (lib/voice-record says how it is saved).
//
// WHAT FAILURE LOOKS LIKE: a microphone MVP may not use, none found, or one
// another app holds, each says so with what to do. A recording is never
// lost to a failed save: it stays here, with Use it again and a copy to
// download, until it is saved or the member records over it.

import { useEffect, useRef, useState } from 'react'
import { Mic, Square, RotateCcw, Check, Download, Loader2, X, AlertTriangle } from 'lucide-react'
import { pickMime, needsWav, savedAs, toMono, encodeWav, clockWords, recordingName, micWords, levelOf, hearsNothing, HEARD_LEVEL, MAX_RECORD_SECONDS, WAV_RATE } from '@/lib/voice-record'

const ACCENT = 'var(--accent)'
const RED = '#e11d48'
const soft = { color: 'var(--text-3)' }

type Stage = 'idle' | 'asking' | 'recording' | 'preparing' | 'review' | 'saving'

/** A recording as a file MVP's video server can measure: WebM made WAV, MP4 as it is. */
async function toSavedFile(blob: Blob, at: Date): Promise<File> {
  const kind = savedAs(blob.type)
  if (!needsWav(blob.type)) return new File([blob], recordingName(at, kind.ext), { type: kind.type })
  const Ctx = (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)
  const ctx = new Ctx({ sampleRate: WAV_RATE })
  try {
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer())
    const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i))
    return new File([encodeWav(toMono(channels), audio.sampleRate)], recordingName(at, 'wav'), { type: 'audio/wav' })
  } finally { void ctx.close().catch(() => null) }
}

export default function VoiceRecorder({ onUse, label = 'Record', big = false, disabled = false, hint }: {
  /** Saves the recording; resolves true when it was saved, false to keep it here for another try. */
  onUse: (file: File, seconds: number) => Promise<boolean>
  label?: string
  /** The phone's big button. */
  big?: boolean
  disabled?: boolean
  /** A line under the controls, e.g. what to read. */
  hint?: string
}) {
  const [stage, setStage] = useState<Stage>('idle')
  const [error, setError] = useState<string | null>(null)
  const [seconds, setSeconds] = useState(0)
  const [level, setLevel] = useState(0)
  const [mics, setMics] = useState<MediaDeviceInfo[]>([])
  const [micId, setMicId] = useState<string>('')
  const [take, setTake] = useState<{ file: File; url: string; seconds: number } | null>(null)
  const heardAt = useRef(0)
  const takeUrl = useRef<string | null>(null)
  const rec = useRef<{ stream: MediaStream; recorder: MediaRecorder; chunks: Blob[]; ctx: AudioContext | null; raf: number; tick: number; started: number; lock: { release: () => Promise<void> } | null; cancelled: boolean } | null>(null)

  const stopAll = () => {
    const r = rec.current
    if (!r) return
    cancelAnimationFrame(r.raf); clearInterval(r.tick)
    r.stream.getTracks().forEach((t) => t.stop())
    void r.ctx?.close().catch(() => null)
    void r.lock?.release().catch(() => null)
  }
  useEffect(() => () => { stopAll(); if (takeUrl.current) URL.revokeObjectURL(takeUrl.current) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function start() {
    setError(null)
    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { setError(micWords({ name: 'NoRecorder' })); return }
    setStage('asking')
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { ...(micId ? { deviceId: { exact: micId } } : {}), echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    } catch (e) { setError(micWords(e)); setStage(take ? 'review' : 'idle'); return }
    // The microphones, once allowed (their names show only after permission).
    navigator.mediaDevices.enumerateDevices().then((all) => setMics(all.filter((d) => d.kind === 'audioinput' && d.deviceId))).catch(() => null)
    const mime = pickMime((t) => MediaRecorder.isTypeSupported(t))
    let recorder: MediaRecorder
    try { recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined) } catch (e) { stream.getTracks().forEach((t) => t.stop()); setError(micWords(e)); setStage('idle'); return }
    // The level meter, so a muted or wrong microphone shows before a whole take is lost.
    let ctx: AudioContext | null = null, raf = 0
    try {
      const Ctx = (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)
      ctx = new Ctx()
      const an = ctx.createAnalyser(); an.fftSize = 1024
      ctx.createMediaStreamSource(stream).connect(an)
      const buf = new Uint8Array(an.fftSize)
      const loop = () => { an.getByteTimeDomainData(buf); const l = levelOf(buf); if (l >= HEARD_LEVEL) heardAt.current = Date.now(); setLevel(l); raf = requestAnimationFrame(loop); if (rec.current) rec.current.raf = raf }
      raf = requestAnimationFrame(loop)
    } catch { /* no meter: the recording still works */ }
    // A phone's screen kept awake while it records (a sleeping phone stops the microphone).
    let lock: { release: () => Promise<void> } | null = null
    try { lock = await (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') ?? null } catch { lock = null }
    const chunks: Blob[] = []
    recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data) }
    recorder.onstop = async () => {
      const r = rec.current
      stopAll()
      if (!r || r.cancelled) { rec.current = null; setStage(take ? 'review' : 'idle'); return }
      const secs = Math.max(0, (Date.now() - r.started) / 1000)
      setStage('preparing')
      try {
        const file = await toSavedFile(new Blob(chunks, { type: recorder.mimeType || mime || 'audio/webm' }), new Date(r.started))
        if (takeUrl.current) URL.revokeObjectURL(takeUrl.current)
        const url = URL.createObjectURL(file)
        takeUrl.current = url
        setTake({ file, url, seconds: secs })
        setStage('review')
      } catch {
        setError('The recording could not be read back. Press Record again.')
        setStage('idle')
      }
      rec.current = null
    }
    const started = Date.now()
    heardAt.current = started
    const tick = window.setInterval(() => {
      const s = (Date.now() - started) / 1000
      setSeconds(s)
      if (s >= MAX_RECORD_SECONDS && recorder.state === 'recording') recorder.stop()
    }, 250)
    rec.current = { stream, recorder, chunks, ctx, raf, tick, started, lock, cancelled: false }
    setSeconds(0)
    recorder.start(1000)
    setStage('recording')
  }
  const stop = () => { const r = rec.current; if (r && r.recorder.state !== 'inactive') r.recorder.stop() }
  const cancel = () => { const r = rec.current; if (r) { r.cancelled = true; if (r.recorder.state !== 'inactive') r.recorder.stop() } }
  async function use() {
    if (!take) return
    setStage('saving'); setError(null)
    const ok = await onUse(take.file, take.seconds).catch(() => false)
    if (ok) { URL.revokeObjectURL(take.url); takeUrl.current = null; setTake(null); setStage('idle') } else setStage('review')
  }

  const btn = big ? 'w-full inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-4 text-[17px] font-bold min-h-[56px]' : 'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-semibold'
  const line = big ? 'text-[14px]' : 'text-[12.5px]'
  return (
    <div className={big ? 'grid gap-2' : 'inline-flex flex-col gap-2 max-w-full'}>
      {stage === 'idle' || stage === 'asking' ? (
        <div className={big ? 'grid gap-2' : 'flex flex-wrap items-center gap-2'}>
          <button type="button" onClick={() => void start()} disabled={disabled || stage === 'asking'} className={btn} style={big ? { background: RED, color: '#fff' } : { border: `1px solid ${RED}`, color: RED }}>
            {stage === 'asking' ? <Loader2 size={big ? 18 : 14} className="animate-spin" /> : <Mic size={big ? 18 : 14} />} {stage === 'asking' ? 'Allow the microphone' : label}
          </button>
          {mics.length > 1 && (
            <select id="voice-recorder-mic" value={micId} onChange={(e) => setMicId(e.target.value)} className={`rounded-lg border bg-transparent px-2 py-1 ${line}`} style={{ borderColor: 'var(--border)' }} aria-label="Microphone">
              <option value="">Default microphone</option>
              {mics.map((m, i) => <option key={m.deviceId} value={m.deviceId}>{m.label || `Microphone ${i + 1}`}</option>)}
            </select>
          )}
        </div>
      ) : null}

      {stage === 'recording' && (
        <div className={`rounded-xl border p-3 grid gap-2 ${big ? '' : 'min-w-[16rem]'}`} style={{ borderColor: RED }} role="status" aria-live="polite">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full animate-pulse" style={{ background: RED }} aria-hidden />
            <span className={`font-bold tabular-nums ${big ? 'text-[18px]' : 'text-[14px]'}`}>Recording {clockWords(seconds)}</span>
            <span className={line} style={soft}>of {clockWords(MAX_RECORD_SECONDS)} at most</span>
          </div>
          {/* The level: a bar that never moves is a muted or wrong microphone. */}
          <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--border)' }} aria-hidden>
            <div className="h-full rounded-full transition-[width] duration-75" style={{ width: `${Math.round(level * 100)}%`, background: level > 0.92 ? RED : ACCENT }} />
          </div>
          {hearsNothing(seconds, Date.now() - heardAt.current) && <p className={line} style={{ color: '#b45309' }}>MVP hears nothing: check the microphone is on and not muted.</p>}
          <div className={big ? 'grid grid-cols-2 gap-2' : 'flex gap-2'}>
            <button type="button" onClick={stop} className={btn} style={{ background: RED, color: '#fff' }}><Square size={big ? 16 : 12} /> Stop</button>
            <button type="button" onClick={cancel} className={btn} style={{ border: '1px solid var(--border)', color: 'var(--text-2)' }}><X size={big ? 16 : 12} /> Cancel</button>
          </div>
        </div>
      )}

      {stage === 'preparing' && <p className={`${line} inline-flex items-center gap-1.5`} style={soft}><Loader2 size={13} className="animate-spin" /> Getting the recording ready</p>}

      {(stage === 'review' || stage === 'saving') && take && (
        <div className="rounded-xl border p-3 grid gap-2" style={{ borderColor: 'var(--border)' }}>
          <p className={`${line} font-semibold`}>{take.file.name} · {clockWords(take.seconds)}</p>
          <audio controls src={take.url} className="w-full" preload="metadata" />
          <div className={big ? 'grid gap-2' : 'flex flex-wrap gap-2'}>
            <button type="button" onClick={() => void use()} disabled={stage === 'saving' || disabled} className={btn} style={{ background: ACCENT, color: '#fff', opacity: stage === 'saving' ? 0.7 : 1 }}>
              {stage === 'saving' ? <Loader2 size={big ? 18 : 14} className="animate-spin" /> : <Check size={big ? 18 : 14} />} {stage === 'saving' ? 'Saving' : 'Use this recording'}
            </button>
            <button type="button" onClick={() => void start()} disabled={stage === 'saving'} className={btn} style={{ border: '1px solid var(--border)', color: 'var(--text-2)' }}><RotateCcw size={big ? 16 : 12} /> Record again</button>
            <a href={take.url} download={take.file.name} className={btn} style={{ border: '1px solid var(--border)', color: 'var(--text-2)' }}><Download size={big ? 16 : 12} /> Keep a copy</a>
          </div>
        </div>
      )}

      {hint && stage !== 'recording' && <p className={line} style={soft}>{hint}</p>}
      {error && <p className={`${line} inline-flex items-start gap-1.5`} style={{ color: RED }}><AlertTriangle size={13} className="mt-0.5 shrink-0" /> {error}</p>}
    </div>
  )
}
