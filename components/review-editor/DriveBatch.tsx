'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A BATCH FROM THE A-ROLL AND B-ROLL FOLDERS (lib/review-edit-batch). The two
// folders are set once and remembered. A batch is two picks: the new talking
// takes in the A-roll folder, then their B-roll in the B-roll folder (the
// picker opens in each, Shift or Ctrl to pick many). MVP pairs them, reads
// from each take's shape whether it is a review or a TRYBE ad, and shows the
// pairs to check and change before any of them is queued. Every pair that
// could not be added says why. Takes already made are left out and listed,
// so picking everything in the folders each time is safe.
//
// Each file says which video it is for (Seb, 2026-11-02: "users should be
// able to let MVP know.. these files are for video #1"): two talking files
// for one video are joined into one, in order, and a video can have several
// B-roll files. MVP's first guess joins takes filmed back to back, and says
// so on the video, with a way to keep them apart.

import { useState } from 'react'
import { toast } from 'sonner'
import { Loader2, FolderOpen, Layers, Check, AlertTriangle } from 'lucide-react'
import { pickFolder, pickMany, type DriveState, type DriveFolderRef } from '@/components/review-editor/drive-picker'
import { batchVideos, addBody, type BatchVideo, type DriveTake } from '@/lib/review-edit-batch'
import { cleanSettings, type EditSettings, type VideoKind } from '@/lib/review-edit'
import BatchCheck, { mixed } from '@/components/review-editor/BatchCheck'

// The brand colour: violet in the old look, teal in the new one (globals.css).
const PURPLE = 'var(--accent)'
const BLUE = '#1a73e8'
const soft = { color: 'var(--text-3)' }

export default function DriveBatch({ drive, loadDrive, settings, onAdded, left = null, trybeLeft = null, trybe = null, studio = null, deadSpace = false }: {
  drive: DriveState
  loadDrive: () => Promise<DriveState | null>
  /** The look chosen above (logo, zooms, colour...), used for every video. */
  settings: EditSettings
  onAdded: () => Promise<void>
  /** Edited reviews left this month, or null for no limit. */
  left?: number | null
  /** Edited TRYBE ads left this month, their own allowance, or null for no limit. */
  trybeLeft?: number | null
  /** A TRYBE batch these takes are for (lib/trybe-edit): every video is a
   *  TRYBE ad, and MVP finds each one's script from what is said. */
  trybe?: { campaignId: string } | null
  /** An Video Builder brand: every video is a TRYBE ad for it, vertical 9:16 only. */
  /** A Video Builder brand, and the set the page is showing (its videos are listed by set). */
  studio?: { brandId: string; projectId?: string | null } | null
  /** Dead Space (components/dead-space): talking takes only, each cleaned up as a talking head. */
  deadSpace?: boolean
}) {
  // Dead Space: every video is a talking head cleaned up, counted as an edited video.
  const kindOf = (v: BatchVideo): VideoKind => (deadSpace ? 'deadspace' : trybe || studio ? 'trybe' : v.kind)
  /** The allowance a kind counts against: TRYBE ads their own, everything else the edited videos. */
  const bucket = (k: VideoKind): 'review' | 'trybe' => (k === 'trybe' ? 'trybe' : 'review')
  const capOf = (k: VideoKind) => (bucket(k) === 'trybe' ? trybeLeft : left)
  /** More videos of a kind than its allowance has left: said before adding. */
  const overWords = (vs: BatchVideo[]): string | null => {
    for (const k of ['review', 'trybe'] as const) {
      const cap = capOf(k)
      const n = vs.filter((v) => bucket(kindOf(v)) === k).length
      if (cap !== null && n > cap) return `You have ${cap} ${k === 'trybe' ? 'TRYBE ad edits' : `edited ${cap === 1 ? 'video' : 'videos'}`} left this month, so only the first ${cap} of these ${n} will be added.`
    }
    return null
  }
  const [busy, setBusy] = useState<string | null>(null)
  const [videos, setVideos] = useState<BatchVideo[] | null>(null)
  const [pool, setPool] = useState<DriveTake[]>([])
  const [problems, setProblems] = useState<string[]>([])
  /** Takes left out because they are already made or in the queue. */
  const [skipped, setSkipped] = useState<string[]>([])
  /** False when the video server could not say when the takes were filmed. */
  const [filmedRead, setFilmedRead] = useState(true)
  const [added, setAdded] = useState<{ ok: number; failed: string[]; stop?: string } | null>(null)

  const fresh = async () => {
    const st = await loadDrive()
    if (!st?.connected || !st.token || !st.appId) { toast.error(st?.error || 'Connect Google Drive first.'); return null }
    return st as DriveState & { token: string; appId: string }
  }

  const setFolder = async (which: 'aRoll' | 'bRoll') => {
    setBusy(which)
    try {
      const st = await fresh()
      if (!st) return
      const f: DriveFolderRef | null = await pickFolder({ token: st.token, appId: st.appId, key: st.key, title: which === 'aRoll' ? 'Choose your A-roll folder (your talking takes)' : 'Choose your B-roll folder' })
      if (!f) return
      const r = await fetch('/api/review-edit/drive', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'folders', [which]: f }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) { toast.error(d.error || 'The folder was not saved.'); return }
      await loadDrive()
      toast.success(`${which === 'aRoll' ? 'A-roll' : 'B-roll'} folder: ${f.name}`)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Google’s picker did not open.') } finally { setBusy(null) }
  }

  const pickBatch = async () => {
    if (!drive.aRoll) return
    setBusy('pick'); setAdded(null); setProblems([]); setSkipped([]); setFilmedRead(true)
    try {
      const st = await fresh()
      if (!st) return
      const a = await pickMany({ token: st.token, appId: st.appId, key: st.key, folderId: drive.aRoll.id, title: `Select the talking takes for this batch, in ${drive.aRoll.name}` })
      if (!a.length) return
      const b = drive.bRoll && !deadSpace ? await pickMany({ token: st.token, appId: st.appId, key: st.key, folderId: drive.bRoll.id, title: `Now select their B-roll, in ${drive.bRoll.name} (or close this for none)` }) : []
      setBusy('read')
      const r = await fetch('/api/review-edit/drive', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'files', ids: [...a, ...b].map((f) => f.id) }) })
      const d = await r.json().catch(() => ({})) as { files?: DriveTake[]; problems?: { id: string; error: string }[]; used?: string[]; filmedRead?: boolean; error?: string }
      if (!r.ok) { toast.error(d.error || 'MVP could not read the files you picked.'); return }
      // Already made, or in the queue: left out, and said.
      const used = new Set(d.used ?? [])
      setSkipped((d.files ?? []).filter((f) => used.has(f.id)).map((f) => f.name))
      setFilmedRead(d.filmedRead !== false)
      const all = (d.files ?? []).filter((f) => !used.has(f.id))
      // THE EDIT STUDIO TAKES VERTICAL 9:16 ONLY: a sideways file is left out and named.
      const sideways = studio ? all.filter((f) => f.width && f.height && f.width > f.height) : []
      const files = all.filter((f) => !sideways.includes(f))
      const aIds = new Set(a.map((f) => f.id)), bIds = new Set(b.map((f) => f.id))
      const aT = files.filter((f) => aIds.has(f.id)), bT = files.filter((f) => bIds.has(f.id))
      const named = new Map([...a, ...b].map((f) => [f.id, f.name]))
      setProblems([...(d.problems ?? []).map((p) => `${named.get(p.id) || 'A file'}: ${p.error}`), ...sideways.map((f) => `${f.name}: filmed sideways. The Video Builder takes vertical 9:16 video only.`)])
      setPool(bT)
      setVideos(batchVideos(aT, bT))
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Google’s picker did not open.') } finally { setBusy(null) }
  }

  const blocked = (videos ?? []).filter(mixed).length

  const addAll = async () => {
    if (!videos?.length || blocked) return
    setBusy('add')
    let ok = 0
    const failed: { id: string; why: string }[] = []
    let stop: string | undefined
    for (let i = 0; i < videos.length; i++) {
      const v = videos[i]
      const label = `Video ${i + 1} (${v.a.map((f) => f.name).join(' + ')})`
      setBusy(`add:${i + 1}`)
      try {
        // The look on every video. A title left empty is written by MVP for
        // each video; one typed (a disclosure) is the same on all of them.
        const look = cleanSettings({ ...settings, kind: kindOf(v), callouts: v.callouts ?? [] }, settings)
        const r = await fetch('/api/review-edit', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'add', name: v.product || v.a[0].name.replace(/\.[^.]+$/, ''), ...addBody(v), product: v.product, settings: look, ...(v.idea?.trim() ? { idea: v.idea } : {}), ...(trybe ? { trybe: { campaignId: trybe.campaignId } } : {}), ...(studio ? { studio: { brandId: studio.brandId, ...(studio.projectId ? { projectId: studio.projectId } : {}) } } : {}) }),
        })
        const d = await r.json().catch(() => ({}))
        if (r.ok) ok++
        else if (d.allowanceFull) {
          // The month's edited videos are used up: the rest are not tried, said once.
          for (const rest of videos.slice(i)) failed.push({ id: rest.a[0].id, why: `Video ${videos.indexOf(rest) + 1}` })
          stop = d.error
          break
        }
        else failed.push({ id: v.a[0].id, why: `${label}: ${d.error || 'not added'}` })
      } catch { failed.push({ id: v.a[0].id, why: `${label}: not added (no answer)` }) }
    }
    setAdded({ ok, failed: failed.map((f) => f.why), stop })
    if (ok) { setVideos(failed.length ? videos.filter((v) => failed.some((f) => f.id === v.a[0].id)) : null); await onAdded() }
    setBusy(null)
  }

  const folderTile = (which: 'aRoll' | 'bRoll', label: string, hint: string) => {
    const f = which === 'aRoll' ? drive.aRoll : drive.bRoll
    return (
      <div className="rounded-xl border p-3 flex items-center gap-3" style={{ borderColor: f ? 'var(--border-2)' : `${BLUE}55`, background: 'var(--surface)' }}>
        <FolderOpen size={18} style={{ color: BLUE }} className="shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-[11.5px] font-semibold uppercase tracking-wider" style={soft}>{label}</p>
          <p className="text-[13.5px] font-semibold truncate">{f ? f.name : <span className="font-normal" style={soft}>{hint}</span>}</p>
        </div>
        <button type="button" onClick={() => void setFolder(which)} disabled={!!busy} className="text-[12.5px] font-semibold underline shrink-0" style={{ color: BLUE }}>
          {busy === which ? <Loader2 size={12} className="animate-spin inline" /> : null} {f ? 'Change' : which === 'aRoll' ? 'Choose your A-roll folder' : 'Choose your B-roll folder'}
        </button>
      </div>
    )
  }

  return (
    <div aria-label="A batch from Google Drive">
      <ol className="text-[13px] flex flex-col gap-1 list-decimal pl-5" style={{ color: 'var(--text-2)' }}>
        <li>Film one product at a time: its talking take, then its B-roll (or the B-roll first, as long as you always do it the same way).</li>
        <li>Put the talking takes in your A-roll folder and the B-roll in your B-roll folder. Any names: MVP reads when each was filmed from the file itself.</li>
        <li>Press <b>Pick this batch</b> and select everything in each folder. MVP pairs them and leaves out anything already made.</li>
        <li>Check which video each file is for. Two talking files for one video are joined into one.</li>
      </ol>
      <div className="grid sm:grid-cols-2 gap-2 mt-3">
        {folderTile('aRoll', 'A-roll folder', 'Your talking takes')}
        {!deadSpace && folderTile('bRoll', 'B-roll folder', 'Optional')}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void pickBatch()} disabled={!drive.aRoll || !!busy}
          className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[13.5px] font-semibold text-white disabled:opacity-50" style={{ background: BLUE }}>
          {busy === 'pick' || busy === 'read' ? <Loader2 size={14} className="animate-spin" /> : <Layers size={14} />} {busy === 'read' ? 'Reading the files you picked' : 'Pick this batch'}
        </button>
        <span className="text-[12px]" style={soft}>{!drive.aRoll ? 'Choose your A-roll folder first.' : deadSpace ? 'Each video is made in the shape you filmed it.' : 'Upright takes become TRYBE ads; sideways ones, Amazon and YouTube reviews. They use your look above.'}</span>
      </div>

      {skipped.length > 0 && <p className="mt-2 text-[12.5px]" style={soft}>Left out, already made or in the queue ({skipped.length}): {skipped.join(', ')}.</p>}
      {videos && !filmedRead && <p className="mt-2 text-[12.5px] inline-flex items-start gap-1.5" style={{ color: '#B45309' }}><AlertTriangle size={13} className="mt-0.5 shrink-0" /> MVP could not read when these were filmed, so they are paired by name and file order, and none are joined. Check each video.</p>}
      {problems.length > 0 && (
        <ul className="mt-2 text-[12.5px] flex flex-col gap-0.5" style={{ color: '#B45309' }}>
          {problems.map((p) => <li key={p} className="inline-flex items-start gap-1.5"><AlertTriangle size={13} className="mt-0.5 shrink-0" /> {p}</li>)}
        </ul>
      )}

      {videos && videos.length > 0 && (
        <div>
          <BatchCheck videos={videos} setVideos={setVideos} pool={pool} locked={!!busy?.startsWith('add')} talkingOnly={deadSpace} />
          <button type="button" onClick={() => void addAll()} disabled={!!busy || blocked > 0}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[13.5px] font-semibold text-white disabled:opacity-50" style={{ background: PURPLE }}>
            {busy?.startsWith('add') ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} {busy?.startsWith('add:') ? `Adding ${busy.slice(4)} of ${videos.length}` : `Add all ${videos.length} to the queue`}
          </button>
          <p className="text-[12px] mt-1" style={blocked || overWords(videos) ? { color: '#B45309' } : soft}>{blocked ? `${blocked === 1 ? 'One video mixes' : `${blocked} videos mix`} upright and sideways files: fix that first.`
            : overWords(videos) || 'They use your look above.'}</p>
        </div>
      )}
      {added && (
        <p className="text-[12.5px] mt-2" style={{ color: added.failed.length ? '#B45309' : '#15803D' }}>
          {added.ok} added to the queue{added.failed.length ? `; ${added.failed.length} not added: ${added.failed.join('; ')}` : '. MVP works through them in the background.'}{added.stop ? ` ${added.stop}` : ''}
        </p>
      )}
    </div>
  )
}
