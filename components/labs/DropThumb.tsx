'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Drop: a still from the creator's own file, read in the browser (nothing is
// uploaded for it), in the video's own shape. After a reload the file is gone,
// so the still is read from the uploaded copy instead. A frame the browser
// cannot read shows the shape and an icon instead of an empty box.
//
// PLAYED WHERE IT IS (Seb, 2026-11-29: "it would be nice if we could actually
// see a little preview and play the preview to remember what video it is to
// know the brand that it is"). A press plays it from the start, with sound,
// right in its box; another press pauses. One plays at a time: starting one
// pauses any other. A file the browser cannot play says so on the box.

import { useEffect, useRef, useState } from 'react'
import { Film, Smartphone, Play, Pause } from 'lucide-react'

/** Starting one preview pauses the others on the page. */
const PLAYING = 'mvp-thumb-playing'

export default function DropThumb({ file, src, vertical, className = '', size = 'sm', label = 'this video', playable = true }: {
  file: File | null; src?: string | null; vertical: boolean; className?: string
  /** sm: a list row's still; md: a card's preview, big enough to recognise while it plays. */
  /** fill: as wide as its box, for a grid of tiles (TRYBE Upload's batch). */
  size?: 'sm' | 'md' | 'fill'
  /** The video's name, for the play button's label. */
  label?: string
  playable?: boolean
}) {
  const [local, setLocal] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [pct, setPct] = useState(0)
  const started = useRef(false)
  const ref = useRef<HTMLVideoElement>(null)
  const me = useRef(Math.random().toString(36).slice(2))
  useEffect(() => {
    if (!file) return
    const u = URL.createObjectURL(file)
    setLocal(u)
    return () => URL.revokeObjectURL(u)
  }, [file])
  // Another preview started: this one pauses.
  useEffect(() => {
    const other = (e: Event) => { if ((e as CustomEvent<string>).detail !== me.current) ref.current?.pause() }
    window.addEventListener(PLAYING, other)
    return () => window.removeEventListener(PLAYING, other)
  }, [])
  const url = local ?? (src && /^https:\/\//.test(src) ? src : null)
  const box = size === 'fill'
    ? (vertical ? 'aspect-[9/16] w-full' : 'aspect-video w-full')
    : size === 'md'
    ? (vertical ? 'aspect-[9/16] w-[96px]' : 'aspect-video w-[168px]')
    : (vertical ? 'aspect-[9/16] w-[64px]' : 'aspect-video w-[112px]')
  const big = size !== 'sm'
  const canPlay = playable && !!url && !failed

  const toggle = () => {
    const v = ref.current
    if (!v) return
    if (!v.paused) { v.pause(); return }
    // The still is a second in; the first press plays it from the start.
    if (!started.current) { v.currentTime = 0; started.current = true }
    window.dispatchEvent(new CustomEvent(PLAYING, { detail: me.current }))
    v.muted = false
    // A browser that refuses sound without more of a gesture plays it muted rather than not at all.
    void v.play().catch(() => { v.muted = true; void v.play().catch(() => setFailed(true)) })
  }

  const still = (
    <>
      {url && !failed && (
        // #t=1: a frame a second in, past a black first frame.
        <video ref={ref} src={`${url}#t=1`} playsInline preload="metadata" muted onError={() => setFailed(true)}
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); started.current = false; setPct(0) }}
          onTimeUpdate={(e) => { const v = e.currentTarget; setPct(v.duration > 0 ? Math.min(100, (v.currentTime / v.duration) * 100) : 0) }}
          className="absolute inset-0 w-full h-full object-cover" aria-hidden />
      )}
      {(!url || failed) && (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-center px-1" style={{ color: 'var(--text-3)' }}>
          {vertical ? <Smartphone size={18} /> : <Film size={18} />}
          {failed && playable && big && <span className="text-[10.5px] leading-tight">No preview in this browser</span>}
        </span>
      )}
      {canPlay && (
        <span className={`absolute inset-0 flex items-center justify-center transition-opacity ${playing ? 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100' : 'opacity-100'}`}>
          <span className="rounded-full flex items-center justify-center" style={{ width: big ? 34 : 26, height: big ? 34 : 26, background: 'rgb(0 0 0 / 0.55)', color: '#fff' }}>
            {playing ? <Pause size={big ? 15 : 12} /> : <Play size={big ? 15 : 12} className="ml-0.5" />}
          </span>
        </span>
      )}
      {canPlay && (playing || pct > 0) && (
        <span className="absolute left-0 right-0 bottom-0 h-1" style={{ background: 'rgb(0 0 0 / 0.35)' }}>
          <span className="block h-full" style={{ width: `${pct}%`, background: 'var(--accent)' }} />
        </span>
      )}
    </>
  )

  return canPlay ? (
    <button type="button" onClick={toggle} aria-label={playing ? `Pause ${label}` : `Play ${label}`} aria-pressed={playing}
      className={`${box} group shrink-0 overflow-hidden rounded-lg relative focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${className}`} style={{ background: 'var(--surface-2)' }}>
      {still}
    </button>
  ) : (
    <div className={`${box} shrink-0 overflow-hidden rounded-lg relative ${className}`} style={{ background: 'var(--surface-2)' }}>
      {still}
    </div>
  )
}
