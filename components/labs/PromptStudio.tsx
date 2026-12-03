'use client'

// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TELEPROMPTER STUDIO (Seb, 2026-12-02: "the script is teleprompted. They
// can record their vocals one by one or in one go, all of their scripts in one
// go ... or they could also have the talking head with the teleprompter as
// well ... make it like a full production, high valued production setup").
//
// Full screen, on a phone or a computer. The set's script scrolls past a
// reading line at the pace the creator sets (lib/teleprompter):
//   voice          the text fills the screen; the microphone records
//   talking head   the front camera fills the screen, the text sits at the
//                  top by the lens so the eyes stay on the camera
// One by one: each hook, body and CTA is its own take, kept or taken again,
// then all sent as the set's parts (nothing to cut). All in one go: every
// part in one take, handed to the set to be split by what was said.
// Before each take: 3, 2, 1. While recording: tap the text to pause it, drag
// to move it, - and + for the pace. The light, the sound and the phone's
// angle are watched, and said on screen when they will spoil the take.

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Settings2, Check, RotateCcw, Loader2, AlertTriangle, Minus, Plus, Play, Pause, Send, SwitchCamera, Square, Download, Mic, Video } from 'lucide-react'
import {
  type PromptPart, type PromptKind, type PromptSettings, type TextSize,
  PROMPT_DEFAULTS, SETTINGS_KEY, readPromptSettings, clampWpm, WPM_MIN, WPM_MAX, WPM_STEP, TEXT_PX,
  scrollPxPerSecond, readSeconds, lengthWords, paceWords, nextToRecord, keptWords, takeName, tooDark, addCue, partsSummary, onItsSide, takeSideways, uprightCrop, cameraAsks, cutWords, TAKE_W, TAKE_H, KIND_WORDS,
  recordCameraItself, pictureStopsEarly, pictureStopsWords,
} from '@/lib/teleprompter'
import { pickMime, pickVideoMime, micWords, camWords, levelOf, hearsNothing, HEARD_LEVEL, clockWords, MAX_RECORD_SECONDS, micAsks, appleRecorder } from '@/lib/voice-record'
import { audioFile, videoFile } from '@/components/labs/record-files'

export interface StudioTake {
  /** The part (one by one), or null for every part in one take. */
  label: string | null
  kind: PromptKind | null
  title: string | null
  file: File
  url: string
  seconds: number
  width: number | null
  height: number | null
  /** Where its picture ends, read back on this device (null: not known). */
  pictureEnd?: number | null
}

type Phase = 'setup' | 'starting' | 'ready' | 'countdown' | 'recording' | 'saving' | 'review' | 'sending'

const RED = '#EF4444'
const TEAL = '#2DD4BF'
const INK = '#0B1212'
/** Where the line being read sits, as a share of the text's window. */
const LINE_VOICE = 0.32
const LINE_CAMERA = 0.22

/** The live picture's size once it is known (3 seconds at most). */
function liveShape(v: HTMLVideoElement | null, ms = 3000): Promise<{ w: number; h: number } | null> {
  return new Promise((ok) => {
    if (!v) { ok(null); return }
    const done = () => ok(v.videoWidth ? { w: v.videoWidth, h: v.videoHeight } : null)
    if (v.videoWidth) { done(); return }
    const t = window.setTimeout(done, ms)
    v.addEventListener('loadedmetadata', () => { window.clearTimeout(t); window.setTimeout(done, 60) }, { once: true })
  })
}

/** A recorded video's own shape, read by the browser's player (8 seconds at most). */
function videoShape(file: File): Promise<{ width: number | null; height: number | null }> {
  return new Promise((ok) => {
    const v = document.createElement('video')
    const url = URL.createObjectURL(file)
    const done = (w: number | null, h: number | null) => { URL.revokeObjectURL(url); ok({ width: w, height: h }) }
    const t = window.setTimeout(() => done(null, null), 8000)
    v.preload = 'metadata'; v.muted = true
    v.onloadedmetadata = () => { window.clearTimeout(t); done(v.videoWidth || null, v.videoHeight || null) }
    v.onerror = () => { window.clearTimeout(t); done(null, null) }
    v.src = url
  })
}

/** WHERE A TAKE'S PICTURE ENDS, read back on this device: the take is opened
 *  and played for a moment near its end, and the time of the frame shown is
 *  read. Where no frame shows there, its start is tried (so a browser that
 *  shows none at all is never read as short), then the middle, halving, to
 *  find where its picture stops. Null when the browser cannot say. */
function pictureEnd(file: File, seconds: number): Promise<number | null> {
  type FrameVideo = HTMLVideoElement & { requestVideoFrameCallback?: (cb: (now: number, m: { mediaTime: number }) => void) => number; cancelVideoFrameCallback?: (id: number) => void }
  const v = document.createElement('video') as FrameVideo
  if (!v.requestVideoFrameCallback || !(seconds > 2)) return Promise.resolve(null)
  const url = URL.createObjectURL(file)
  v.muted = true; v.playsInline = true; v.preload = 'auto'
  Object.assign(v.style, { position: 'fixed', left: '0', bottom: '0', width: '4px', height: '4px', opacity: '0.01', pointerEvents: 'none' })
  document.body.appendChild(v)
  const loaded = new Promise<boolean>((ok) => { v.onloadedmetadata = () => ok(true); v.onerror = () => ok(false); window.setTimeout(() => ok(false), 6000) })
  v.src = url
  // The frame shown when played from `at`, or null when none shows within a second.
  const frameAt = (at: number) => new Promise<number | null>((ok) => {
    let id = 0
    const t = window.setTimeout(() => { if (id) v.cancelVideoFrameCallback?.(id); v.pause(); ok(null) }, 1200)
    v.onseeked = () => {
      v.onseeked = null
      id = v.requestVideoFrameCallback!((_n, m) => { window.clearTimeout(t); v.pause(); ok(Number.isFinite(m.mediaTime) ? m.mediaTime : null) })
      void v.play().catch(() => null)
    }
    v.currentTime = Math.max(0, at)
  })
  const find = async (): Promise<number | null> => {
    if (!(await loaded)) return null
    const end = Number.isFinite(v.duration) && v.duration > 0 ? Math.min(v.duration, seconds) : seconds
    // Its end, twice (a slow phone may not show it the first time).
    const last = (await frameAt(end - 0.6)) ?? (await frameAt(end - 1.2))
    if (last != null) return last
    const first = await frameAt(0)
    if (first == null) {
      // No frame at its start either: no picture at all when it played there
      // and not one frame was decoded; else this browser cannot say.
      const q = (v as HTMLVideoElement & { getVideoPlaybackQuality?: () => { totalVideoFrames: number } }).getVideoPlaybackQuality?.()
      return q && q.totalVideoFrames === 0 && v.currentTime > 0.5 ? 0 : null
    }
    let lo = first, hi = end - 0.6
    while (hi - lo > 0.75) {
      const mid = (lo + hi) / 2
      const got = await frameAt(mid)
      if (got != null && got >= lo) lo = Math.max(got, mid - 0.1); else hi = mid
    }
    return lo
  }
  const stop = new Promise<null>((ok) => window.setTimeout(() => ok(null), 20_000))
  return Promise.race([find(), stop]).finally(() => { try { v.pause() } catch { /* gone */ } v.remove(); URL.revokeObjectURL(url) })
}

/** On top of the whole page, whatever it sits in (its spacing, its transforms). */
export default function PromptStudio(props: Parameters<typeof Studio>[0]) {
  return typeof document === 'undefined' ? null : createPortal(<Studio {...props} />, document.body)
}

function Studio({ title, subtitle, parts: firstParts, camera, onAll, onParts, onClose, keep = false }: {
  /** Kept on this device, not sent (Script writer: the creator edits on their own). */
  keep?: boolean
  title: string
  subtitle?: string
  parts: PromptPart[]
  /** Talking to camera: the front camera, the text by the lens. Otherwise the voice alone. */
  camera: boolean
  /** All in one go: the one take, handed to the set (which closes the studio). */
  onAll: (take: StudioTake) => void
  /** One by one: the kept parts, sent; null once sent (the set then closes the studio), or what went wrong. */
  onParts: (takes: StudioTake[], progress: (text: string) => void) => Promise<string | null>
  onClose: () => void
}) {
  const [phase, setPhase] = useState<Phase>('setup')
  const [oneByOne, setOneByOne] = useState(true)
  const [parts, setParts] = useState<PromptPart[]>(firstParts)
  const scripted = parts.some((p) => !p.cue)
  const [current, setCurrent] = useState<string | null>(firstParts[0]?.label ?? null)
  const [kept, setKept] = useState<Map<string, StudioTake>>(() => new Map())
  const [take, setTake] = useState<StudioTake | null>(null)
  const [settings, setSettings] = useState<PromptSettings>(PROMPT_DEFAULTS)
  const [showSettings, setShowSettings] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [count, setCount] = useState(3)
  const [seconds, setSeconds] = useState(0)
  const [paused, setPaused] = useState(false)
  const [rehearsing, setRehearsing] = useState(false)
  const [quiet, setQuiet] = useState(false)
  const [dark, setDark] = useState(false)
  const [sideways, setSideways] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  const [facing, setFacing] = useState<'user' | 'environment'>('user')
  const [mics, setMics] = useState<MediaDeviceInfo[]>([])
  const [micId, setMicId] = useState('')
  const [sent, setSent] = useState(false)
  /** The camera's own picture size, once known (a wide one is cut to upright 9:16). */
  const [src, setSrc] = useState<{ w: number; h: number } | null>(null)
  const fitted = useRef(false)

  const stream = useRef<MediaStream | null>(null)
  const live = useRef<HTMLVideoElement | null>(null)
  const box = useRef<HTMLDivElement | null>(null)
  const text = useRef<HTMLDivElement | null>(null)
  /** The script alone (not the room left below it), whose height sets the pace. */
  const content = useRef<HTMLDivElement | null>(null)
  const meter = useRef<HTMLDivElement | null>(null)
  const offset = useRef(0)
  const drag = useRef<{ y: number; from: number; moved: boolean } | null>(null)
  const analyser = useRef<{ ctx: AudioContext; an: AnalyserNode; buf: Uint8Array<ArrayBuffer> } | null>(null)
  const heardAt = useRef(0)
  const rec = useRef<{ recorder: MediaRecorder; cancelled: boolean } | null>(null)
  const countdown = useRef(0)
  const lock = useRef<{ release: () => Promise<void> } | null>(null)
  const urls = useRef<Set<string>>(new Set())
  // What the animation loop reads without re-rendering.
  const state = useRef({ phase, paused, rehearsing, wpm: settings.wpm, words: 0 })

  // The settings kept on this device (a convenience: the studio works without them).
  useEffect(() => {
    try { const raw = window.localStorage.getItem(SETTINGS_KEY); if (raw) setSettings(readPromptSettings(JSON.parse(raw))) } catch { /* private window: the defaults */ }
  }, [])
  const set = (patch: Partial<PromptSettings>) => setSettings((s) => {
    const n = { ...s, ...patch, wpm: clampWpm(patch.wpm ?? s.wpm) }
    try { window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(n)) } catch { /* not kept: still used now */ }
    return n
  })

  const shown = useMemo(() => (oneByOne ? parts.filter((p) => p.label === current) : parts), [oneByOne, parts, current])
  const words = shown.reduce((n, p) => n + p.words, 0)
  state.current = { phase, paused, rehearsing, wpm: settings.wpm, words }
  const keptSet = useMemo(() => new Set(kept.keys()), [kept])
  const part = parts.find((p) => p.label === current) ?? null

  // ── THE TEXT MOVING PAST THE READING LINE, AND THE SOUND METER ──
  useEffect(() => {
    let raf = 0, last = 0
    const loop = (t: number) => {
      const dt = last ? Math.min(0.1, (t - last) / 1000) : 0
      last = t
      const b = box.current, x = text.current
      if (b && x) {
        const st = state.current
        const height = content.current?.offsetHeight ?? x.offsetHeight
        const run = (st.phase === 'recording' || st.rehearsing) && !st.paused && !drag.current
        if (run) offset.current = Math.min(height, offset.current + scrollPxPerSecond(height, st.words, st.wpm) * dt)
        x.style.transform = `translateY(${Math.round(b.clientHeight * (camera ? LINE_CAMERA : LINE_VOICE) - offset.current)}px)`
      }
      const a = analyser.current
      if (a) {
        a.an.getByteTimeDomainData(a.buf)
        const l = levelOf(a.buf)
        if (l >= HEARD_LEVEL) heardAt.current = Date.now()
        if (meter.current) { meter.current.style.width = `${Math.round(l * 100)}%`; meter.current.style.background = l > 0.92 ? RED : TEAL }
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [camera])
  // A new part, a new take or a new mode starts from the top.
  useEffect(() => { offset.current = 0 }, [current, oneByOne])

  // ── THE CAMERA AND THE MICROPHONE ──
  const stopStream = () => {
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
    void analyser.current?.ctx.close().catch(() => null)
    analyser.current = null
  }
  // HELD UPRIGHT? Read from how the phone is turned, never from the camera's
  // picture size (iPhone Safari reports a front camera as wide while the
  // phone is upright). Each take's real shape is checked once it is recorded.
  const checkShape = () => {
    if (camera) setSideways(onItsSide(window.innerWidth, window.innerHeight, typeof screen !== 'undefined' ? screen.orientation?.type : null))
  }
  async function open(face = facing, mic = micId, noiseCut = settings.noiseCut) {
    setErr(null); setPhase('starting')
    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErr(camera ? camWords({ name: 'NoRecorder' }) : micWords({ name: 'NoRecorder' })); setPhase('setup'); return
    }
    stopStream()
    try {
      // CLEAN SOUND (lib/voice-record micAsks): the microphone's own sound,
      // unless Reduce background noise is on.
      const audio = micAsks(noiseCut, mic)
      const ask = cameraAsks(navigator.userAgent)[0]
      const s = await navigator.mediaDevices.getUserMedia(camera
        ? { audio, video: { facingMode: face, width: { ideal: ask.width }, height: { ideal: ask.height }, frameRate: { ideal: 30 } } }
        : { audio })
      stream.current = s
      fitted.current = false; setSrc(null)
      if (camera && live.current) { live.current.srcObject = s; void live.current.play().catch(() => null) }
      try {
        const Ctx = (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)
        // The meter runs at the microphone's own rate, so the phone never
        // switches its sound hardware to another rate under the recording.
        const rate = s.getAudioTracks()[0]?.getSettings?.().sampleRate
        let ctx: AudioContext
        try { ctx = rate ? new Ctx({ sampleRate: rate }) : new Ctx() } catch { ctx = new Ctx() }
        const an = ctx.createAnalyser(); an.fftSize = 1024
        ctx.createMediaStreamSource(s).connect(an)
        analyser.current = { ctx, an, buf: new Uint8Array(an.fftSize) }
      } catch { analyser.current = null }
      navigator.mediaDevices.enumerateDevices().then((all) => setMics(all.filter((d) => d.kind === 'audioinput' && d.deviceId))).catch(() => null)
      checkShape()
      // The screen kept awake while the studio is open (a sleeping phone stops the camera).
      try { lock.current = await (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') ?? null } catch { lock.current = null }
      setPhase('ready')
    } catch (e) {
      setErr(camera ? camWords(e) : micWords(e)); setPhase('setup')
    }
  }
  // The live picture once the camera is on (the video element appears with the studio).
  useEffect(() => {
    if (!camera || phase === 'setup' || !live.current || !stream.current) return
    if (live.current.srcObject !== stream.current) { live.current.srcObject = stream.current; void live.current.play().catch(() => null) }
  }, [camera, phase])
  // AN UPRIGHT PICTURE: once the camera shows, its size is read; a wide one
  // while the phone is upright gets the other size asked for, once. Whatever
  // comes, each take is cut to upright 9:16 (begin).
  useEffect(() => {
    if (!camera || phase !== 'ready' || fitted.current || !stream.current) return
    fitted.current = true
    void (async () => {
      const v = live.current
      let shape = await liveShape(v)
      if (shape && shape.w > shape.h && !onItsSide(window.innerWidth, window.innerHeight, typeof screen !== 'undefined' ? screen.orientation?.type : null)) {
        const other = cameraAsks(navigator.userAgent)[1]
        try { await stream.current?.getVideoTracks()[0]?.applyConstraints({ width: { ideal: other.width }, height: { ideal: other.height }, frameRate: { ideal: 30 } }) } catch { /* the first size stays */ }
        await new Promise((r) => window.setTimeout(r, 800))
        shape = v?.videoWidth ? { w: v.videoWidth, h: v.videoHeight } : shape
      }
      setSrc(shape)
    })()
  }, [camera, phase])

  // Everything let go when the studio closes.
  useEffect(() => () => {
    window.clearInterval(countdown.current)
    const r = rec.current
    if (r) { r.cancelled = true; if (r.recorder.state !== 'inactive') r.recorder.stop() }
    stopStream()
    void lock.current?.release().catch(() => null)
    for (const u of urls.current) URL.revokeObjectURL(u)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // The phone turned: is the picture still upright?
  useEffect(() => {
    if (!camera) return
    const on = () => window.setTimeout(checkShape, 300)
    window.addEventListener('resize', on)
    window.addEventListener('orientationchange', on)
    return () => { window.removeEventListener('resize', on); window.removeEventListener('orientationchange', on) }
  }, [camera]) // eslint-disable-line react-hooks/exhaustive-deps
  // The light, every second and a half while the camera is on.
  useEffect(() => {
    // Paused while a take records: copying the picture out stalls the phone.
    if (!camera || phase === 'setup' || phase === 'starting' || phase === 'recording') return
    const c = document.createElement('canvas'); c.width = 24; c.height = 42
    const g = c.getContext('2d', { willReadFrequently: true })
    const iv = window.setInterval(() => {
      const v = live.current
      if (!g || !v || !v.videoWidth) return
      try { g.drawImage(v, 0, 0, c.width, c.height); setDark(tooDark(g.getImageData(0, 0, c.width, c.height).data)) } catch { /* no frame yet */ }
    }, 1500)
    return () => window.clearInterval(iv)
  }, [camera, phase])

  // ── RECORDING ──
  function start() {
    if (!stream.current) return
    if (camera && sideways) { setErr('Turn the phone upright first: the Video Builder takes upright 9:16 video only.'); return }
    if (oneByOne && !part) return
    setErr(null); setRehearsing(false); setPaused(false); offset.current = 0
    if (!settings.countdown) { begin(); return }
    let n = 3
    setCount(n); setPhase('countdown')
    countdown.current = window.setInterval(() => {
      n -= 1
      if (n <= 0) { window.clearInterval(countdown.current); begin() } else setCount(n)
    }, 1000)
  }
  function begin() {
    const s = stream.current
    if (!s) { setPhase('ready'); return }
    const mime = camera ? pickVideoMime((t) => MediaRecorder.isTypeSupported(t)) : pickMime((t) => MediaRecorder.isTypeSupported(t))
    // THE TAKE IS ALWAYS UPRIGHT 9:16: the camera's picture is drawn, its
    // upright middle, onto a 1080 by 1920 frame that is what gets recorded
    // (unmirrored), with the microphone's sound. Without a canvas stream the
    // camera is recorded as it comes, and its shape is checked after.
    let input: MediaStream = camera ? s : new MediaStream(s.getAudioTracks())
    let stopFrames: (() => void) | null = null
    const v = live.current
    // THE CAMERA ITSELF on an iPhone, iPad or Safari whose picture is already
    // upright (Seb, 2026-12-03: B1's picture stopped 5.4 seconds into a 29
    // second take): Safari can stop recording a drawn copy part way through.
    const itself = camera && !!v && recordCameraItself(appleRecorder(navigator.userAgent), v.videoWidth, v.videoHeight)
    const canvas = camera && v && !itself ? document.createElement('canvas') : null
    const g = canvas?.getContext('2d', { alpha: false }) ?? null
    // A STEADY 30 FRAMES A SECOND (Seb, 2026-12-02: videos from iPhone takes
    // came out half as long as their sound, words cut and captions off).
    // Asked for no rate of its own, the frame is taken only when it is drawn,
    // and Safari then wrote takes whose picture ran shorter than their sound.
    const frames = canvas && g ? (canvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }).captureStream?.(30) : undefined
    if (camera && v && canvas && g && frames) {
      canvas.width = TAKE_W; canvas.height = TAKE_H
      // Kept in the page (out of sight): a canvas outside it can stop being recorded.
      Object.assign(canvas.style, { position: 'fixed', left: '0', bottom: '0', width: '4px', height: '4px', opacity: '0.01', pointerEvents: 'none' })
      document.body.appendChild(canvas)
      let alive = true
      type FrameVideo = HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }
      const fv = v as FrameVideo
      const next = () => { if (!alive) return; if (fv.requestVideoFrameCallback) fv.requestVideoFrameCallback(draw); else requestAnimationFrame(draw) }
      const draw = () => {
        if (!alive) return
        if (v.videoWidth) { const k = uprightCrop(v.videoWidth, v.videoHeight); try { g.drawImage(v, k.sx, k.sy, k.sw, k.sh, 0, 0, TAKE_W, TAKE_H) } catch { /* a frame not ready */ } }
        next()
      }
      draw()
      input = new MediaStream([...frames.getVideoTracks(), ...s.getAudioTracks()])
      stopFrames = () => { alive = false; frames.getTracks().forEach((t) => t.stop()); canvas.remove() }
    }
    let recorder: MediaRecorder
    try {
      recorder = new MediaRecorder(input, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 128_000, ...(camera ? { videoBitsPerSecond: 8_000_000 } : {}) })
    } catch (e) { stopFrames?.(); setErr(camera ? camWords(e) : micWords(e)); setPhase('ready'); return }
    const chunks: Blob[] = []
    const label = oneByOne ? current : null
    const p = label ? parts.find((x) => x.label === label) ?? null : null
    const started = Date.now()
    // NOTHING ELSE TOUCHES THE SOUND (Seb, 2026-12-02: "poppy, not clean"):
    // on an iPhone, iPad or Safari the meter's sound engine rests while a
    // camera take records (so no "can't hear you" warning then: the take is
    // heard back before it is kept), and the screen updates once a second.
    const meterOff = camera && appleRecorder(navigator.userAgent) && !!analyser.current
    if (meterOff) { void analyser.current?.ctx.suspend().catch(() => null); if (meter.current) meter.current.style.width = '0%' }
    const tick = window.setInterval(() => {
      const sec = (Date.now() - started) / 1000
      setSeconds(sec)
      setQuiet(meterOff ? false : hearsNothing(sec, Date.now() - heardAt.current))
      if (sec >= MAX_RECORD_SECONDS && recorder.state === 'recording') recorder.stop()
    }, 1000)
    recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data) }
    recorder.onstop = async () => {
      window.clearInterval(tick)
      stopFrames?.()
      if (meterOff) void analyser.current?.ctx.resume().catch(() => null)
      const r = rec.current
      rec.current = null
      if (!r || r.cancelled) { setPhase('ready'); offset.current = 0; return }
      const ms = Date.now() - started
      setPhase('saving')
      try {
        const at = new Date(started)
        const blob = new Blob(chunks, { type: recorder.mimeType || mime || (camera ? 'video/webm' : 'audio/webm') })
        const nameFor = (ext: string) => takeName(p?.title ?? null, at, ext)
        const file = camera ? await videoFile(blob, ms, nameFor) : await audioFile(blob, nameFor)
        const shape = camera ? await videoShape(file) : { width: null, height: null }
        // Its picture read back to its end, so a take whose picture stops early is said now, not after the edit.
        const end = camera ? await pictureEnd(file, ms / 1000) : null
        const url = URL.createObjectURL(file)
        urls.current.add(url)
        setTake({ label, kind: p?.kind ?? null, title: p?.title ?? null, file, url, seconds: ms / 1000, ...shape, pictureEnd: end })
        setPhase('review')
      } catch (e) {
        setErr(e instanceof Error ? e.message : 'The take could not be read back. Record it again.')
        setPhase('ready')
      }
    }
    heardAt.current = started
    rec.current = { recorder, cancelled: false }
    setSeconds(0); setQuiet(false)
    // A PIECE EVERY SECOND, as before 2026-12-02 and as the voice recorder
    // does (Seb, 2026-12-03: long iPhone takes kept in one piece came out with
    // 5.4, then 0.0 seconds of picture under 29 and 33 seconds of sound, while
    // the short ones were whole).
    recorder.start(1000)
    setPhase('recording')
  }
  const stop = () => { const r = rec.current; if (r && r.recorder.state !== 'inactive') r.recorder.stop() }
  const restart = () => {
    window.clearInterval(countdown.current)
    const r = rec.current
    if (r) { r.cancelled = true; if (r.recorder.state !== 'inactive') r.recorder.stop() } else setPhase('ready')
    offset.current = 0; setPaused(false)
  }

  // ── AFTER A TAKE ──
  function keepTake() {
    if (!take || !take.label) return
    const label = take.label
    const next = new Map(kept)
    const had = next.get(label)
    if (had) { URL.revokeObjectURL(had.url); urls.current.delete(had.url) }
    next.set(label, take)
    setKept(next)
    setTake(null)
    setCurrent(nextToRecord(parts, new Set(next.keys()), label) ?? label)
    offset.current = 0
    setPhase('ready')
  }
  function retake() {
    if (take) { URL.revokeObjectURL(take.url); urls.current.delete(take.url) }
    setTake(null); offset.current = 0; setPhase('ready')
  }
  function handAll() {
    if (!take) return
    urls.current.delete(take.url)
    setSent(true)
    onAll(take)
  }
  async function sendParts() {
    const list = parts.map((p) => kept.get(p.label)).filter((t): t is StudioTake => !!t)
    if (!list.length) return
    setErr(null); setPhase('sending'); setProgress('Getting ready')
    const e = await onParts(list, setProgress).catch((x) => (x instanceof Error ? x.message : 'The parts were not sent. Send them again.'))
    setProgress(null)
    if (e) { setErr(e); setPhase('ready'); return }
    setSent(true)
  }
  function close() {
    if (phase === 'recording' || phase === 'countdown') restart()
    if (!sent && kept.size > 0 && !window.confirm(`${kept.size} recorded part${kept.size === 1 ? ' is' : 's are'} not sent to MVP yet. Leave without sending ${kept.size === 1 ? 'it' : 'them'}?`)) return
    onClose()
  }

  // Space pauses the text, the arrows change the pace (on a computer).
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (showSettings || (e.target as HTMLElement | null)?.closest('input, select, textarea')) return
      if (e.key === ' ' && (phase === 'recording' || rehearsing)) { e.preventDefault(); setPaused((p) => !p) }
      if (e.key === 'ArrowUp') { e.preventDefault(); set({ wpm: settings.wpm + WPM_STEP }) }
      if (e.key === 'ArrowDown') { e.preventDefault(); set({ wpm: settings.wpm - WPM_STEP }) }
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }) // eslint-disable-line react-hooks/exhaustive-deps

  // ── THE TEXT: TAP TO PAUSE, DRAG TO MOVE ──
  const onDown = (e: React.PointerEvent) => { drag.current = { y: e.clientY, from: offset.current, moved: false }; (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId) }
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dy = e.clientY - d.y
    if (Math.abs(dy) > 6) d.moved = true
    if (d.moved) offset.current = Math.max(0, Math.min(content.current?.offsetHeight ?? 0, d.from - dy))
  }
  const onUp = () => {
    const d = drag.current
    drag.current = null
    if (d && !d.moved && (phase === 'recording' || rehearsing)) setPaused((p) => !p)
  }

  const px = Math.round(TEXT_PX[settings.size] * (camera ? 0.8 : 1))
  const total = readSeconds(parts.reduce((n, p) => n + p.words, 0), settings.wpm)
  const recording = phase === 'recording'
  const busy = phase === 'saving' || phase === 'sending' || phase === 'starting'
  const roundBtn = 'w-11 h-11 shrink-0 rounded-full inline-flex items-center justify-center'
  const glass = { background: 'rgba(0,0,0,.45)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)' } as const

  // ── THE FIRST SCREEN: HOW TO RECORD ──
  if (phase === 'setup' || (phase === 'starting' && !stream.current)) {
    const choice = (on: boolean, pick: () => void, head: string, body: string) => (
      <button type="button" onClick={pick} className="w-full text-left rounded-2xl p-4 border-2 transition-colors" style={{ borderColor: on ? TEAL : 'rgba(255,255,255,.14)', background: on ? 'rgba(45,212,191,.10)' : 'rgba(255,255,255,.04)' }} aria-pressed={on}>
        <span className="flex items-center gap-2 text-[17px] font-bold">{on ? <Check size={18} style={{ color: TEAL }} /> : <span className="w-[18px] h-[18px] rounded-full border-2" style={{ borderColor: 'rgba(255,255,255,.4)' }} />} {head}</span>
        <span className="block text-[14px] mt-1 opacity-75">{body}</span>
      </button>
    )
    return (
      <div className="fixed inset-0 z-[1100] overflow-y-auto" style={{ background: INK, color: '#fff' }} role="dialog" aria-modal="true" aria-label="Teleprompter">
        <div className="max-w-lg mx-auto px-4 pb-10" style={{ paddingTop: 'max(16px, env(safe-area-inset-top))' }}>
          <div className="flex items-center gap-2">
            <button type="button" onClick={close} className={roundBtn} style={{ background: 'rgba(255,255,255,.08)' }} aria-label="Close the teleprompter"><X size={20} /></button>
            <span className="text-[13px] font-semibold uppercase tracking-wider opacity-70">Teleprompter</span>
          </div>
          <h1 className="text-[26px] font-extrabold leading-tight mt-5" style={{ textWrap: 'balance', color: '#fff' }}>{title}</h1>
          <p className="text-[15px] mt-1 opacity-75 inline-flex items-center gap-1.5">{camera ? <Video size={15} /> : <Mic size={15} />} {subtitle || (camera ? 'Talking to camera' : 'Voiceover')}</p>
          <p className="text-[14px] mt-3 rounded-xl px-3 py-2.5" style={{ background: 'rgba(255,255,255,.06)' }}>
            {scripted
              ? <>{partsSummary(parts)} to read. All of it takes {lengthWords(total)} at {settings.wpm} words a minute.</>
              : <>No script for this set: each card says what the part is for, and you say it your way.</>}
          </p>
          <div className="grid gap-2.5 mt-5">
            {choice(oneByOne, () => setOneByOne(true), 'One by one', 'Each hook, body and CTA is its own take. Take any one again until it is right. Nothing to cut.')}
            {choice(!oneByOne, () => setOneByOne(false), 'All in one go', keep ? 'Read every part in one take, a breath between them.' : 'Read every part in one take, a breath between them. MVP finds each part and splits them.')}
          </div>
          <p className="text-[13.5px] mt-5 opacity-70">
            {camera
              ? 'Prop the phone upright at eye level, with the light in front of you. The words sit at the top, by the lens, so you look at the camera while you read.'
              : 'Hold the phone a hand’s width from your mouth, in a quiet room. Soft things around you (curtains, a closet of clothes) take the echo away.'}
          </p>
          {err && <p className="text-[14px] mt-4 flex items-start gap-1.5" style={{ color: '#FCA5A5' }}><AlertTriangle size={16} className="mt-0.5 shrink-0" /> {err}</p>}
          <button type="button" onClick={() => void open()} disabled={phase === 'starting'} className="mt-5 w-full rounded-2xl min-h-[58px] text-[18px] font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-60" style={{ background: RED, color: '#fff' }}>
            {phase === 'starting' ? <Loader2 size={20} className="animate-spin" /> : camera ? <Video size={20} /> : <Mic size={20} />}
            {phase === 'starting' ? (camera ? 'Allow the camera and microphone' : 'Allow the microphone') : camera ? 'Open the camera' : 'Turn on the microphone'}
          </button>
        </div>
      </div>
    )
  }

  // ── THE STUDIO ──
  const chips = oneByOne && (
    <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1" role="list" aria-label="Parts">
      {parts.map((p) => {
        const on = p.label === current, done = keptSet.has(p.label)
        return (
          <button key={p.label} role="listitem" type="button" disabled={recording || phase === 'countdown' || busy} onClick={() => { setCurrent(p.label); setTake(null); setPhase('ready') }}
            className="shrink-0 rounded-full px-3 min-h-[36px] text-[13.5px] font-bold inline-flex items-center gap-1 border" aria-current={on ? 'step' : undefined}
            style={{ borderColor: on ? '#fff' : 'rgba(255,255,255,.18)', background: done ? 'rgba(45,212,191,.22)' : on ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.35)', color: '#fff' }}>
            {done && <Check size={14} style={{ color: TEAL }} />} {p.label}
          </button>
        )
      })}
      {!scripted && (['hook', 'body', 'cta'] as const).map((k) => (
        <button key={k} type="button" disabled={recording || busy} onClick={() => setParts((ps) => addCue(ps, k))} className="shrink-0 rounded-full px-3 min-h-[36px] text-[13px] font-semibold inline-flex items-center gap-1 border border-dashed" style={{ borderColor: 'rgba(255,255,255,.3)', color: 'rgba(255,255,255,.8)' }}>
          <Plus size={13} /> {KIND_WORDS[k]}
        </button>
      ))}
    </div>
  )

  const warnings = [
    sideways && camera && 'The phone is on its side. Turn it upright: the Video Builder takes upright video only.',
    dark && camera && 'Too dark: face a window or turn on a light.',
    recording && quiet && 'MVP hears nothing: check the microphone is on and not muted.',
  ].filter(Boolean) as string[]

  const prompter = (
    <div ref={box} className="relative h-full overflow-hidden select-none touch-none cursor-grab" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
      style={{ transform: settings.mirror ? 'scaleX(-1)' : undefined, maskImage: 'linear-gradient(transparent 0, #000 12%, #000 80%, transparent 100%)', WebkitMaskImage: 'linear-gradient(transparent 0, #000 12%, #000 80%, transparent 100%)' }}
      aria-label={recording || rehearsing ? (paused ? 'The text is paused. Tap to go on.' : 'Tap to pause the text') : 'The script'}>
      {/* The reading line. */}
      <div className="absolute left-0 right-0 pointer-events-none" style={{ top: `${(camera ? LINE_CAMERA : LINE_VOICE) * 100}%`, height: Math.round(px * 1.4), marginTop: -Math.round(px * 0.15), background: 'rgba(45,212,191,.10)', borderTop: '1px solid rgba(45,212,191,.35)', borderBottom: '1px solid rgba(45,212,191,.18)' }} aria-hidden>
        <span className="absolute -left-0.5 top-1/2 -translate-y-1/2 w-0 h-0" style={{ borderTop: '8px solid transparent', borderBottom: '8px solid transparent', borderLeft: `10px solid ${TEAL}` }} />
      </div>
      <div ref={text} className="absolute left-0 right-0 top-0 px-6 will-change-transform" style={{ fontSize: px, lineHeight: 1.38 }}>
        <div ref={content} className={camera ? '' : 'max-w-3xl mx-auto'}>
          {shown.map((p, i) => (
            <div key={p.label} className="pb-[1.2em]">
              {(!oneByOne || p.cue) && <p className="text-[13px] font-bold uppercase tracking-[0.14em] mb-1.5" style={{ color: TEAL, lineHeight: 1.2 }}>{p.title}{p.cue ? ' · say it your way' : ''}</p>}
              {p.text.split('\n').map((line, j) => <p key={j} className={`font-semibold ${p.cue ? 'opacity-80 italic' : ''}`} style={{ textWrap: 'pretty', marginTop: j ? '0.45em' : 0 }}>{line}</p>)}
              {!oneByOne && i < shown.length - 1 && <p className="text-[14px] font-semibold mt-[0.9em] opacity-50" style={{ lineHeight: 1.2 }}>Breathe. Next: {shown[i + 1].title}</p>}
            </div>
          ))}
        </div>
        <p className={`text-[14px] font-semibold opacity-40 pb-[60vh] ${camera ? '' : 'max-w-3xl mx-auto'}`} style={{ lineHeight: 1.2 }}>{oneByOne ? 'End of this part' : 'End of the script'}</p>
      </div>
    </div>
  )

  const speed = (
    <div className="inline-flex shrink-0 items-center rounded-full p-1" style={glass}>
      <button type="button" onClick={() => set({ wpm: settings.wpm - WPM_STEP })} className="w-8 h-9 rounded-full inline-flex items-center justify-center" aria-label="Slower"><Minus size={16} /></button>
      <span className="text-[12.5px] font-bold tabular-nums w-[46px] text-center leading-tight">{settings.wpm}<span className="block text-[9.5px] font-semibold opacity-70">words/min</span></span>
      <button type="button" onClick={() => set({ wpm: settings.wpm + WPM_STEP })} className="w-8 h-9 rounded-full inline-flex items-center justify-center" aria-label="Faster"><Plus size={16} /></button>
    </div>
  )

  // THE TAKE'S REAL SHAPE, as players show it (never the live picture's).
  const wide = !!take && camera && takeSideways(take.width, take.height)
  const stopsEarly = !!take && camera && pictureStopsEarly(take.pictureEnd ?? null, take.seconds)
  const unusable = wide || stopsEarly
  const review = take && (phase === 'review') && (
    <div className="rounded-2xl p-3.5 grid gap-2.5" style={{ background: 'rgba(11,18,18,.92)', border: '1px solid rgba(255,255,255,.12)' }}>
      <p className="text-[14px] font-bold">{take.title ?? 'Every part'} · {clockWords(take.seconds)}</p>
      {camera && !wide && cutWords(src?.w ?? null, src?.h ?? null) && <p className="text-[12.5px] rounded-xl px-3 py-2" style={{ background: 'rgba(255,255,255,.08)' }}>{cutWords(src?.w ?? null, src?.h ?? null)}</p>}
      {wide && <p className="text-[13.5px] font-semibold rounded-xl px-3 py-2 flex items-start gap-1.5" style={{ background: 'rgba(180,83,9,.85)' }}><AlertTriangle size={15} className="mt-0.5 shrink-0" /> This take came out sideways ({take.width} by {take.height}). The Video Builder takes upright video only, so it cannot be used. Hold the phone upright and take it again.</p>}
      {stopsEarly && <p className="text-[13.5px] font-semibold rounded-xl px-3 py-2 flex items-start gap-1.5" style={{ background: 'rgba(185,28,28,.9)' }}><AlertTriangle size={15} className="mt-0.5 shrink-0" /> {pictureStopsWords(take.pictureEnd as number, take.seconds)}</p>}
      {camera
        ? <video src={take.url} controls playsInline className="w-full max-h-[38vh] rounded-xl bg-black" />
        : <audio src={take.url} controls className="w-full" />}
      {take.label ? (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={retake} className="rounded-xl min-h-[50px] text-[16px] font-bold inline-flex items-center justify-center gap-1.5 border" style={{ borderColor: 'rgba(255,255,255,.25)' }}><RotateCcw size={17} /> Take again</button>
          <button type="button" onClick={keepTake} disabled={unusable} className="rounded-xl min-h-[50px] text-[16px] font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-40" style={{ background: TEAL, color: INK }}><Check size={18} /> Keep {take.label}</button>
        </div>
      ) : (
        <>
          <button type="button" onClick={handAll} disabled={unusable} className="rounded-xl min-h-[52px] text-[17px] font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-40" style={{ background: TEAL, color: INK }}>{keep ? <><Download size={18} /> Save to this device</> : <><Send size={18} /> Send to MVP</>}</button>
          <div className={keep ? 'grid' : 'grid grid-cols-2 gap-2'}>
            <button type="button" onClick={retake} className="rounded-xl min-h-[46px] text-[15px] font-bold inline-flex items-center justify-center gap-1.5 border" style={{ borderColor: 'rgba(255,255,255,.25)' }}><RotateCcw size={16} /> Record again</button>
            {!keep && <a href={take.url} download={take.file.name} className="rounded-xl min-h-[46px] text-[15px] font-bold inline-flex items-center justify-center gap-1.5 border" style={{ borderColor: 'rgba(255,255,255,.25)' }}><Download size={16} /> Keep a copy</a>}
          </div>
        </>
      )}
    </div>
  )

  const allKept = parts.length > 0 && parts.every((p) => keptSet.has(p.label))
  const controls = (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2.5 min-w-0">
      {warnings.map((w) => <p key={w} className="text-[13.5px] font-semibold rounded-xl px-3 py-2 flex items-start gap-1.5" style={{ background: 'rgba(180,83,9,.85)' }}><AlertTriangle size={15} className="mt-0.5 shrink-0" /> {w}</p>)}
      {err && <p className="text-[13.5px] font-semibold rounded-xl px-3 py-2 flex items-start gap-1.5" style={{ background: 'rgba(185,28,28,.9)' }}><AlertTriangle size={15} className="mt-0.5 shrink-0" /> {err}</p>}
      {review}
      {phase === 'sending' && <p className="text-[15px] font-semibold rounded-xl px-3 py-3 flex items-center gap-2" style={glass}><Loader2 size={17} className="animate-spin shrink-0" /> {progress || 'Sending'}. Keep this screen open.</p>}
      {phase === 'saving' && <p className="text-[15px] font-semibold rounded-xl px-3 py-3 flex items-center gap-2" style={glass}><Loader2 size={17} className="animate-spin shrink-0" /> Getting the take ready</p>}
      {(phase === 'ready' || phase === 'recording' || phase === 'countdown') && (
        <>
          {chips}
          {oneByOne && kept.size > 0 && phase === 'ready' && (
            <button type="button" onClick={() => void sendParts()} className="rounded-xl min-h-[48px] text-[16px] font-extrabold inline-flex items-center justify-center gap-1.5" style={allKept ? { background: TEAL, color: INK } : { ...glass, border: `1px solid ${TEAL}`, color: '#fff' }}>
              {keep ? <Download size={17} /> : <Send size={17} />} {keep ? `Save ${allKept ? 'all ' : ''}${kept.size} part${kept.size === 1 ? '' : 's'} to this device` : allKept ? `Send all ${kept.size} parts to MVP` : `Send ${kept.size} part${kept.size === 1 ? '' : 's'} to MVP`}
            </button>
          )}
          <div className="flex items-center justify-between gap-2 min-w-0">
            {speed}
            {recording || phase === 'countdown'
              ? <button type="button" onClick={stop} disabled={phase === 'countdown'} className="shrink-0 w-[78px] h-[78px] rounded-full inline-flex items-center justify-center border-4 disabled:opacity-60" style={{ borderColor: '#fff', background: RED }} aria-label="Stop recording"><Square size={28} fill="#fff" /></button>
              : <button type="button" onClick={start} disabled={busy || (oneByOne && !part)} className="shrink-0 w-[78px] h-[78px] rounded-full inline-flex items-center justify-center border-4 disabled:opacity-50" style={{ borderColor: '#fff', background: 'transparent' }} aria-label={oneByOne && part ? `Record ${part.title}` : 'Record every part'}><span className="w-[60px] h-[60px] rounded-full" style={{ background: RED }} /></button>}
            {recording || phase === 'countdown'
              ? <button type="button" onClick={restart} className="shrink-0 rounded-full px-3 min-h-[44px] min-w-[44px] text-[14px] font-bold inline-flex items-center justify-center gap-1.5" style={glass} aria-label="Restart the take"><RotateCcw size={16} /> <span className="max-[369px]:hidden">Restart</span></button>
              : <button type="button" onClick={() => { setRehearsing((r) => !r); setPaused(false); if (!rehearsing) offset.current = 0 }} className="shrink-0 rounded-full px-3 min-h-[44px] min-w-[44px] text-[14px] font-bold inline-flex items-center justify-center gap-1.5" style={glass} aria-pressed={rehearsing} aria-label={rehearsing ? 'Stop practising' : 'Practise without recording'}>{rehearsing ? <Pause size={16} /> : <Play size={16} />} <span className="max-[369px]:hidden">{rehearsing ? 'Stop' : 'Practise'}</span></button>}
          </div>
          {!recording && phase === 'ready' && <p className="text-[12.5px] text-center opacity-70">{oneByOne && part ? `${part.title}: ${lengthWords(readSeconds(part.words, settings.wpm))}` : `Every part: ${lengthWords(readSeconds(words, settings.wpm))}`} at {settings.wpm} words a minute. Tap the text to pause it, drag it to move it.</p>}
        </>
      )}
    </div>
  )

  const header = (
    <div className="flex items-center gap-2 px-3" style={{ paddingTop: 'max(10px, env(safe-area-inset-top))' }}>
      <button type="button" onClick={close} className={roundBtn} style={glass} aria-label="Close the teleprompter"><X size={20} /></button>
      <div className="min-w-0 flex-1">
        <p className="text-[14.5px] font-bold truncate">{title}</p>
        <p className="text-[12px] opacity-75 truncate">{oneByOne ? (part ? `${part.title} · ${keptWords(parts, keptSet)}` : keptWords(parts, keptSet)) : 'All in one go'}</p>
      </div>
      {recording && <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[14px] font-bold tabular-nums" style={{ background: RED }}><span className="w-2 h-2 rounded-full bg-white animate-pulse" /> {clockWords(seconds)}</span>}
      {recording && paused && <span className="rounded-full px-2.5 py-1 text-[12.5px] font-bold" style={glass}>Paused</span>}
      {camera && !recording && <button type="button" onClick={() => { const f = facing === 'user' ? 'environment' : 'user'; setFacing(f); void open(f) }} disabled={busy} className={roundBtn} style={glass} aria-label="Switch camera"><SwitchCamera size={19} /></button>}
      <button type="button" onClick={() => setShowSettings(true)} disabled={recording} className={roundBtn} style={glass} aria-label="Teleprompter settings"><Settings2 size={19} /></button>
    </div>
  )

  const meterBar = (
    <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,.15)' }} aria-hidden><div ref={meter} className="h-full rounded-full" style={{ width: '0%', background: TEAL }} /></div>
  )

  const sheet = showSettings && (
    <div className="fixed inset-0 z-[1110] flex items-end sm:items-center justify-center" style={{ background: 'rgba(0,0,0,.55)' }} onClick={() => setShowSettings(false)}>
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 grid gap-4" style={{ background: '#121B1B', color: '#fff', paddingBottom: 'max(20px, env(safe-area-inset-bottom))' }} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Teleprompter settings">
        <div className="flex items-center justify-between"><p className="text-[18px] font-extrabold">Teleprompter</p><button type="button" onClick={() => setShowSettings(false)} className={roundBtn} style={{ background: 'rgba(255,255,255,.08)' }} aria-label="Close settings"><X size={18} /></button></div>
        <label className="grid gap-1.5">
          <span className="text-[14px] font-bold">Pace: {paceWords(settings.wpm)}</span>
          <input type="range" min={WPM_MIN} max={WPM_MAX} step={5} value={settings.wpm} onChange={(e) => set({ wpm: Number(e.target.value) })} className="w-full" style={{ accentColor: TEAL }} />
          <span className="text-[12.5px] opacity-70">Most people speak at 130 to 160 on camera. The text moves at this pace while you record; tap it to pause.</span>
        </label>
        <div className="grid gap-1.5">
          <span className="text-[14px] font-bold">Text size</span>
          <div className="grid grid-cols-4 gap-1.5">
            {(['s', 'm', 'l', 'xl'] as TextSize[]).map((sz) => (
              <button key={sz} type="button" onClick={() => set({ size: sz })} className="rounded-xl min-h-[44px] font-bold border" style={{ fontSize: 11 + ['s', 'm', 'l', 'xl'].indexOf(sz) * 3, borderColor: settings.size === sz ? TEAL : 'rgba(255,255,255,.18)', background: settings.size === sz ? 'rgba(45,212,191,.15)' : 'transparent' }} aria-pressed={settings.size === sz}>Aa</button>
            ))}
          </div>
        </div>
        {([
          ['countdown', '3, 2, 1 before each take', 'A moment to get ready after pressing record.'],
          ['mirror', 'Mirror the text', 'For a teleprompter glass in front of the lens.'],
          ...(camera ? [['grid', 'Framing lines', 'Thirds over the picture: eyes on the top line.']] : []),
          ['noiseCut', 'Reduce background noise', 'Only in a noisy room. Off gives the cleanest voice: the phone\u2019s noise cutting can make it sound choppy.'],
        ] as Array<[keyof PromptSettings, string, string]>).map(([k, label, hint]) => (
          <label key={k} className="flex items-center gap-3 cursor-pointer">
            <span className="flex-1"><span className="block text-[14px] font-bold">{label}</span><span className="block text-[12.5px] opacity-70">{hint}</span></span>
            <input type="checkbox" checked={!!settings[k]} onChange={(e) => { set({ [k]: e.target.checked } as Partial<PromptSettings>); if (k === 'noiseCut' && phase === 'ready') void open(facing, micId, e.target.checked) }} className="w-5 h-5" style={{ accentColor: TEAL }} />
          </label>
        ))}
        {mics.length > 1 && (
          <label className="grid gap-1.5">
            <span className="text-[14px] font-bold">Microphone</span>
            <select value={micId} onChange={(e) => { setMicId(e.target.value); void open(facing, e.target.value) }} className="rounded-xl px-3 min-h-[44px] text-[14px]" style={{ background: 'rgba(255,255,255,.08)', color: '#fff' }}>
              <option value="">The default microphone</option>
              {mics.map((m, i) => <option key={m.deviceId} value={m.deviceId}>{m.label || `Microphone ${i + 1}`}</option>)}
            </select>
          </label>
        )}
      </div>
    </div>
  )

  const countdownView = phase === 'countdown' && (
    <div className="absolute inset-0 flex items-center justify-center pointer-events-none" aria-live="assertive">
      <span key={count} className="text-[140px] font-black tabular-nums" style={{ textShadow: '0 4px 30px rgba(0,0,0,.6)', animation: 'mvp-count 1s ease-out' }}>{count}</span>
      <style>{'@keyframes mvp-count{from{transform:scale(1.4);opacity:0}25%{opacity:1}to{transform:scale(1);opacity:.85}}@media (prefers-reduced-motion: reduce){@keyframes mvp-count{from{opacity:1}to{opacity:1}}}'}</style>
    </div>
  )

  if (camera) {
    return (
      <div className="fixed inset-0 z-[1100] overflow-hidden" style={{ background: '#000', color: '#fff', height: '100dvh' }} role="dialog" aria-modal="true" aria-label="Teleprompter">
        <video ref={live} autoPlay muted playsInline className="absolute inset-0 w-full h-full object-cover" style={{ transform: facing === 'user' ? 'scaleX(-1)' : undefined }} />
        {settings.grid && (
          <div className="absolute inset-0 pointer-events-none" aria-hidden style={{ backgroundImage: 'linear-gradient(to right, transparent calc(33.33% - 0.5px), rgba(255,255,255,.35) calc(33.33% - 0.5px), rgba(255,255,255,.35) calc(33.33% + 0.5px), transparent calc(33.33% + 0.5px), transparent calc(66.66% - 0.5px), rgba(255,255,255,.35) calc(66.66% - 0.5px), rgba(255,255,255,.35) calc(66.66% + 0.5px), transparent calc(66.66% + 0.5px)), linear-gradient(to bottom, transparent calc(33.33% - 0.5px), rgba(255,255,255,.35) calc(33.33% - 0.5px), rgba(255,255,255,.35) calc(33.33% + 0.5px), transparent calc(33.33% + 0.5px), transparent calc(66.66% - 0.5px), rgba(255,255,255,.35) calc(66.66% - 0.5px), rgba(255,255,255,.35) calc(66.66% + 0.5px), transparent calc(66.66% + 0.5px))' }} />
        )}
        {/* The words at the top, by the lens. */}
        <div className="absolute top-0 left-0 right-0 flex flex-col" style={{ height: '46%', background: 'linear-gradient(rgba(0,0,0,.82), rgba(0,0,0,.66) 70%, rgba(0,0,0,0))' }}>
          {header}
          <div className="flex-1 min-h-0 mt-1">{prompter}</div>
        </div>
        {countdownView}
        <div className="absolute left-0 right-0 bottom-0 px-3 grid grid-cols-[minmax(0,1fr)] gap-2.5" style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom))', background: 'linear-gradient(rgba(0,0,0,0), rgba(0,0,0,.55) 35%)' }}>
          {recording && meterBar}
          {controls}
        </div>
        {sheet}
      </div>
    )
  }
  return (
    <div className="fixed inset-0 z-[1100] flex flex-col" style={{ background: INK, color: '#fff', height: '100dvh' }} role="dialog" aria-modal="true" aria-label="Teleprompter">
      {header}
      <div className="flex-1 min-h-0 relative mt-2">{prompter}{countdownView}</div>
      <div className="px-3 pt-2 grid grid-cols-[minmax(0,1fr)] gap-2.5 max-w-3xl w-full mx-auto" style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom))' }}>
        {meterBar}
        {controls}
      </div>
      {sheet}
    </div>
  )
}
