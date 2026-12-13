'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// MORE B-ROLL FOR A VIDEO ALREADY ADDED (Seb, 2026-12-13: "easier to add
// shots"). A video made without a shot the creator wanted, or with no B-roll
// at all, used to need adding again from the start. Here the new files are
// dropped on the card (or picked on the computer or in Google Drive), go after
// the ones it has, and the video is read and cut again with all of them
// (/api/review-edit add_broll). Its look and its idea stay.

import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, Film, HardDrive, Check, Layers } from 'lucide-react'
import { createBrowserClient } from '@/lib/supabase/client'
import { BULK_VIDEO_MAX_BYTES, tooBigWords } from '@/lib/clip-source-limits'
import { uploadTake } from '@/components/review-editor/upload-take'
import { pickVideosFromDrive, type DriveState } from '@/components/review-editor/drive-picker'
import { MAX_FILES } from '@/lib/review-edit-batch'

const PURPLE = 'var(--accent)'
const GREEN = '#15803D'
const RED = '#B91C1C'
const BLUE = '#1a73e8'
const soft = { color: 'var(--text-3)' }
const mb = (n: number) => `${Math.round(n / 1048576)} MB`

interface Item { key: string; name: string; bytes: number; sent: number; url: string | null; driveId?: string; error: string | null; preview?: string }

export default function MoreBroll({ id, has, upright, drive, loadDrive, onDone, onClose }: {
  /** The video. */ id: string
  /** How many B-roll files it has now. */ has: number
  upright: boolean
  drive: DriveState | null; loadDrive: () => Promise<DriveState | null>
  onDone: () => Promise<void>; onClose: () => void
}) {
  const supabase = createBrowserClient()
  const room = Math.max(0, MAX_FILES - has)
  const [items, setItemsState] = useState<Item[]>([])
  const now = useRef<Item[]>([])
  const setItems = (next: Item[] | ((l: Item[]) => Item[])) => { now.current = typeof next === 'function' ? next(now.current) : next; setItemsState(now.current) }
  const [picking, setPicking] = useState(false)
  const [sending, setSending] = useState(false)
  const [over, setOver] = useState(false)

  const forget = (list: Item[]) => { for (const u of list) if (u.preview) URL.revokeObjectURL(u.preview) }
  const addItems = (fresh: Item[]): Item[] => {
    const list = now.current
    const unseen = fresh.filter((x) => !list.some((y) => y.key === x.key))
    const added = unseen.slice(0, Math.max(0, room - list.length))
    forget(unseen.filter((x) => !added.includes(x)))
    setItems([...list, ...added])
    const left = unseen.length - added.length
    if (left > 0) toast.error(`This video can take ${room} more B-roll ${room === 1 ? 'file' : 'files'}, so ${left === 1 ? 'one was' : `${left} were`} left out.`)
    return added
  }
  const fromComputer = async (files: File[]) => {
    const videos = files.filter((f) => f.type.startsWith('video/'))
    if (videos.length < files.length) toast.error(`${files.length - videos.length === 1 ? 'One file is' : `${files.length - videos.length} files are`} not a video and ${files.length - videos.length === 1 ? 'was' : 'were'} left out.`)
    if (!videos.length) return
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { toast.error('Sign in again, then add the B-roll.'); return }
    const its = videos.map((file) => ({
      key: `u:${file.name}:${file.size}:${file.lastModified}`, name: file.name, bytes: file.size, sent: 0, url: null as string | null,
      error: file.size > BULK_VIDEO_MAX_BYTES ? tooBigWords(file.size) : null, preview: URL.createObjectURL(file), file,
    }))
    const added = addItems(its.map(({ file: _f, ...u }) => u))
    for (const it of its) {
      // Taken out while the ones before it went up: not uploaded.
      if (it.error || !added.some((a) => a.key === it.key) || !now.current.some((b) => b.key === it.key)) continue
      try {
        const { url } = await uploadTake(supabase, user.id, it.file, (sent) => setItems((l) => l.map((u) => (u.key === it.key ? { ...u, sent } : u))))
        setItems((l) => l.map((u) => (u.key === it.key ? { ...u, sent: it.bytes, url } : u)))
      } catch (e) {
        setItems((l) => l.map((u) => (u.key === it.key ? { ...u, error: e instanceof Error ? e.message : 'The upload failed.' } : u)))
      }
    }
  }
  const fromDrive = async () => {
    setPicking(true)
    try {
      const st = await loadDrive()
      if (!st?.connected || !st.token) { toast.error(st?.error || 'Connect Google Drive first.'); return }
      if (!st.appId) { toast.error('MVP’s Google project number is missing, so the picker cannot open.'); return }
      const picked = await pickVideosFromDrive({ token: st.token, appId: st.appId, key: st.key, title: `Choose more B-roll (up to ${room - now.current.length})` })
      const videos = picked.filter((f) => f.mimeType.startsWith('video/'))
      if (videos.length < picked.length) toast.error(`${picked.length - videos.length === 1 ? 'One file is' : `${picked.length - videos.length} files are`} not a video and ${picked.length - videos.length === 1 ? 'was' : 'were'} left out.`)
      addItems(videos.map((f) => ({ key: `d:${f.id}`, name: f.name, bytes: f.bytes ?? 0, sent: f.bytes ?? 0, url: null, driveId: f.id, error: null })))
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Google’s picker did not open.') } finally { setPicking(false) }
  }

  const ready = (u: Item) => !u.error && (!!u.url || !!u.driveId)
  const asTake = (u: Item) => (u.driveId ? { driveId: u.driveId, name: u.name, bytes: u.bytes } : { url: u.url, name: u.name, bytes: u.bytes })
  const good = items.filter(ready)
  const uploading = items.some((u) => !ready(u) && !u.error)
  const bad = items.some((u) => !!u.error)
  const send = async () => {
    if (!good.length || uploading || bad) return
    setSending(true)
    try {
      const r = await fetch('/api/review-edit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'add_broll', id, broll: { ...asTake(good[0]), ...(good.length > 1 ? { more: good.slice(1).map(asTake) } : {}) } }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'The B-roll was not added.')
      toast.success(`${d.added === 1 ? 'Added' : `${d.added} files added`}. MVP reads it again with all ${d.files} B-roll files and cuts it afresh.`)
      forget(now.current); setItems([])
      await onDone()
      onClose()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'The B-roll was not added.') } finally { setSending(false) }
  }
  const close = () => { forget(now.current); setItems([]); onClose() }

  if (room === 0) {
    return (
      <div className="mt-3 rounded-xl border p-3 text-[12.5px]" style={{ borderColor: 'var(--border-2)' }}>
        <p>This video already has {MAX_FILES} B-roll files, the most one video takes. To use other shots, add it again as a new video with the files you want.</p>
        <button type="button" onClick={close} className="mt-1 underline" style={soft}>Close</button>
      </div>
    )
  }
  return (
    <div className="mt-3 rounded-xl border border-dashed p-3 flex flex-col gap-2"
      onDragOver={(ev) => { ev.preventDefault(); setOver(true) }}
      onDragLeave={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) setOver(false) }}
      onDrop={(ev) => { ev.preventDefault(); setOver(false); const fs = Array.from(ev.dataTransfer.files ?? []); if (fs.length) void fromComputer(fs) }}
      style={{ borderColor: over ? PURPLE : 'var(--border-2)', background: over ? 'rgb(var(--brand-rgb) / 0.06)' : undefined }}>
      <p className="text-[13px] font-semibold">Add more B-roll <span className="font-normal" style={soft}>({has ? `it has ${has}; up to ${room} more` : `up to ${room} files`}, {upright ? 'filmed upright' : 'filmed sideways'})</span></p>
      <p className="text-[12px]" style={soft}>Drop video files here, or pick them below. MVP reads the video again with all its B-roll, puts each shot where you talk about what it shows, and decides the cuts afresh. Your look and your idea stay.</p>
      {items.length > 0 && (
        <ul className="flex flex-col gap-1">
          {items.map((u) => (
            <li key={u.key} className="flex items-center gap-2 text-[12.5px]">
              {u.preview ? <video src={`${u.preview}#t=0.5`} muted playsInline preload="metadata" aria-hidden className="h-9 w-14 rounded object-cover bg-black shrink-0" /> : <span className="h-9 w-14 rounded shrink-0 flex items-center justify-center" style={{ background: 'var(--surface-2)' }}><HardDrive size={14} style={soft} /></span>}
              <span className="flex-1 min-w-0">
                {u.error ? <span style={{ color: RED }}>{u.name}: {u.error}</span>
                  : u.driveId ? <span className="inline-flex items-center gap-1" style={{ color: GREEN }}><Check size={13} /> {u.name}, from Google Drive</span>
                  : u.url ? <span className="inline-flex items-center gap-1" style={{ color: GREEN }}><Check size={13} /> {u.name} is up ({mb(u.bytes)})</span>
                  : <span className="inline-flex items-center gap-1.5" style={soft}><Loader2 size={12} className="animate-spin" /> {u.sent > 0 ? `Uploading ${u.name}: ${Math.round((u.sent / Math.max(1, u.bytes)) * 100)}%` : `${u.name}: waiting its turn to upload`}</span>}
              </span>
              <button type="button" onClick={() => { if (u.preview) URL.revokeObjectURL(u.preview); setItems((l) => l.filter((x) => x.key !== u.key)) }} className="text-[12px] underline shrink-0" style={soft} aria-label={`Take ${u.name} out`}>Take out</button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {drive?.connected && (
          <button type="button" onClick={() => void fromDrive()} disabled={picking || items.length >= room}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold text-white disabled:opacity-50" style={{ background: BLUE }}>
            {picking ? <Loader2 size={13} className="animate-spin" /> : <HardDrive size={13} />} From Google Drive
          </button>
        )}
        <label className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold ${items.length >= room ? 'opacity-50 pointer-events-none' : 'cursor-pointer'}`} style={{ borderColor: 'var(--border-2)' }}>
          <Film size={13} /> Upload from this computer
          <input type="file" accept="video/*" multiple className="hidden" onChange={(ev) => { const fs = Array.from(ev.target.files ?? []); if (fs.length) void fromComputer(fs); ev.target.value = '' }} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button type="button" onClick={() => void send()} disabled={!good.length || uploading || bad || sending}
          className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[13px] font-semibold text-white disabled:opacity-50" style={{ background: PURPLE }}>
          {sending ? <Loader2 size={13} className="animate-spin" /> : <Layers size={13} />} Cut it again with {good.length > 1 ? `these ${good.length}` : 'this B-roll'}
        </button>
        <button type="button" onClick={close} className="text-[12px] underline" style={soft}>Cancel</button>
        <span className="text-[12px]" style={bad ? { color: RED } : soft}>{!items.length ? 'Add a file first.' : uploading ? 'Waiting for the uploads to finish.' : bad ? 'A file did not come in. Take it out, or add it again.' : ''}</span>
      </div>
    </div>
  )
}
