'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE > Create > Upload videos (Seb, 2026-10-18: "upload your video
// directly to trybe in this page as well.. what the DROP feature does but
// directly here").
//
// Drop already sends a vertical video to a TRYBE brand. This is that same
// send, with a TRYBE-shaped front door: a creator who is already looking at
// their brands does not want to leave for another page, pick places they do
// not need, and come back.
//
// ONE IMPLEMENTATION, NOT TWO. The upload is the same storage path, the
// record is the same drop (/api/drop `create`, which makes its own drop and
// never touches the one the Drop page is setting up), the brand choices are
// Drop's own picker, and the send is lib/drop-run sendDropToTrybe through
// SCOUT. Nothing about submitting to TRYBE is reimplemented here, so nothing
// about it can drift.
//
// ONE BRAND FOR THE WHOLE BATCH (Seb, 2026-12-27: "if someone has multiple
// videos for the same product we should be able to batch upload and only ask
// the user to select a single time what brand and what product it is for ..
// drop videos in a box, pick a brand and send videos to that brand"). The
// videos dropped together are a batch with one pick: brand, program, angle,
// products, Only on TRYBE and the note. Send copies that pick onto each video
// (so Try again, the This week tick and Tell the brand use what it was sent
// with) and sends every video that is uploaded; one still uploading goes the
// moment it is done. Videos for another brand go in the next batch.
//
// WHAT FAILURE LOOKS LIKE IS THE POINT. Each video says where it actually got
// to: still uploading, waiting to send, being sent, in that brand's review,
// taken by TRYBE but not yet listed in your submissions, or not sent with the
// reason. A silent tile is never a sent tile, and one that failed never hides
// behind the ones that went: its reason is written under the tiles, with Try
// this one again.

import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import { toast } from 'sonner'
import { Loader2, UploadCloud, X, Send, Check, AlertTriangle, Plus } from 'lucide-react'
import { createBrowserClient } from '@/lib/supabase/client'
import { uploadResumable, ResumableUnavailable } from '@/lib/upload-resumable'
import { uploadWithProgress } from '@/lib/upload-progress'
import { freshAccessToken, saysExpired } from '@/lib/fresh-token'
import { storageSizeRefusal, BULK_VIDEO_MAX_BYTES, tooBigWords } from '@/lib/clip-source-limits'
import { getScoutStatus, requestTrybeApi, requestTrybePutFile } from '@/lib/extension-frame'
import { scoutAtLeast, SCOUT_TRYBE_SUBMIT_MIN_VERSION } from '@/lib/scout-version'
import { readBrandStats, type MyBrand } from '@/lib/trybe-mybrands'
import { browserHttp, sendDropToTrybe } from '@/lib/drop-run'
import { dropGroups } from '@/lib/drop-plan'
import DropTrybePicker, { emptyChoice, choiceBlocker, type TrybeChoice } from '@/components/labs/DropTrybePicker'
import TrybeBriefCheck from '@/components/labs/TrybeBriefCheck'
import TrybeUploadTell from '@/components/labs/TrybeUploadTell'
import DropThumb from '@/components/labs/DropThumb'
import { chatFor } from '@/components/labs/TrybeMyBrands'
import type { Conversation } from '@/components/labs/TrybeInbox'

/** How far a video has got. Each value is a different sentence on the tile,
 *  so "nothing happened" can never look like "it went". */
type Stage = 'uploading' | 'ready' | 'sending' | 'in_review' | 'sent_unconfirmed' | 'failed'

interface Vid {
  key: string
  /** The batch it was dropped into: one brand and product for all of it. */
  batch: string
  /** Send was pressed for its batch: it goes as soon as it is uploaded. */
  queued: boolean
  file: File | null
  name: string
  size: number
  type: string
  width: number
  height: number
  duration: number
  vertical: boolean
  stage: Stage
  /** Bytes up, for the bar. */
  sent: number
  url: string | null
  /** The drop_items row, once the drop is made. */
  itemId: string | null
  /** What it is sent with: its batch's pick, copied when Send is pressed. */
  choice: TrybeChoice
  /** What is happening right now, in words, while it is being sent. */
  step: string | null
  /** Why it stopped, or what TRYBE said. Never empty on a failed video. */
  note: string | null
}

/** Videos dropped together, and the one pick they all go with. */
interface Batch {
  id: string
  choice: TrybeChoice
  /** Send was pressed: the pick is fixed and the videos are going. */
  launched: boolean
  /** What happened to the sample in This week after TRYBE took the batch. */
  week: { ok: boolean; text: string } | null
  /** Opened from a sample: its product, picked once the brand's products are read. */
  prefer?: string
}

const newBatch = (): Batch => ({ id: crypto.randomUUID(), choice: emptyChoice(), launched: false, week: null })

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(n > 100 * 1024 * 1024 ? 0 : 1)} MB`

/** The frame size and length, read by the browser without uploading. Zeroes
 *  mean it could not tell, and the card says so rather than guessing. */
function probe(file: File): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve) => {
    try {
      const v = document.createElement('video')
      v.preload = 'metadata'
      v.onloadedmetadata = () => {
        const d = Number(v.duration)
        resolve({ duration: Number.isFinite(d) ? Math.round(d) : 0, width: Number(v.videoWidth) || 0, height: Number(v.videoHeight) || 0 })
        URL.revokeObjectURL(v.src)
      }
      v.onerror = () => resolve({ duration: 0, width: 0, height: 0 })
      v.src = URL.createObjectURL(file)
    } catch { resolve({ duration: 0, width: 0, height: 0 }) }
  })
}

const card = 'rounded-2xl border p-4'
const cardStyle = { borderColor: 'var(--border)', background: 'var(--surface)' }
const soft = { color: 'var(--text-soft)' }

/** After TRYBE takes a video: tick Submitted on the sample it is for, in
 *  This week. Only when exactly one sample of that brand (and product, when
 *  one was picked) is still waiting; otherwise it says what to tick by hand.
 *  Never throws. Returns the words to show, or '' when there is no sample. */
async function tickSubmitted(c: { brandId: string; brandName: string; productNames?: string[] }): Promise<string> {
  const norm = (t: string) => t.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim()
  try {
    const r = await fetch('/api/labs/trybe/samples', { signal: AbortSignal.timeout(20_000) })
    const d = await r.json().catch(() => ({}))
    if (!r.ok || !Array.isArray(d.samples)) return 'This week was not updated: MVP could not read your samples. Tick Submitted there.'
    type S = { id: string; brand_id: string | null; brand_name: string; product: string; submitted_at: string | null }
    const mine = (d.samples as S[]).filter((x) => !x.submitted_at && ((c.brandId && x.brand_id === c.brandId) || norm(x.brand_name) === norm(c.brandName)))
    if (!mine.length) return ''
    const names = (c.productNames || []).map(norm).filter(Boolean)
    const hits = names.length ? mine.filter((x) => { const k = norm(x.product); return names.some((n) => n === k || (n.length > 3 && (k.includes(n) || n.includes(k)))) }) : mine
    if (hits.length !== 1) return `Tick Submitted in This week for the right ${c.brandName} sample: ${hits.length || mine.length} of them are waiting.`
    const t = await fetch('/api/labs/trybe/samples', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'tick', id: hits[0].id, field: 'submitted', on: true }), signal: AbortSignal.timeout(20_000) })
    return t.ok ? `Ticked Submitted for ${hits[0].product} in This week.` : 'This week was not updated: the tick did not save. Tick Submitted there.'
  } catch {
    return 'This week was not updated: MVP did not answer. Tick Submitted there.'
  }
}

/** Opened from TRYBE > Samples: the brand and product start picked. `n`
 *  counts presses, so pressing Upload again on another sample moves the pick. */
export interface UploadPreset { n: number; brandId: string; brandName: string; product: string }

export default function TrybeUpload({ inbox = null, canChat = false, onOpenChat, preset = null, onPresetUsed }: {
  /** The creator's TRYBE chats, read by the TRYBE page, for telling a brand
   *  about the videos just sent (TrybeUploadTell). */
  inbox?: { convos: Conversation[]; me: string[]; myName: string } | null
  canChat?: boolean
  onOpenChat?: (chatId: string) => void
  preset?: UploadPreset | null
  /** Called once the pick is made, so a later visit starts empty. */
  onPresetUsed?: () => void
} = {}) {
  const supabase = createBrowserClient()
  const [vids, setVids] = useState<Vid[]>([])
  const vidsRef = useRef<Vid[]>([])
  vidsRef.current = vids
  // The batch being filled is always the last one; the ones before it are sent.
  const [batches, setBatches] = useState<Batch[]>(() => [newBatch()])
  const batchesRef = useRef<Batch[]>(batches)
  batchesRef.current = batches
  const [scout, setScout] = useState<{ installed: boolean; version: string | null } | null>(null)
  const [brands, setBrands] = useState<MyBrand[] | null>(null)
  const [brandsError, setBrandsError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const sendingRef = useRef(false)
  const ticking = useRef<Set<string>>(new Set())
  const [over, setOver] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const mark = useCallback((key: string, patch: Partial<Vid>) => {
    setVids((list) => list.map((v) => (v.key === key ? { ...v, ...patch } : v)))
  }, [])
  const markBatch = useCallback((id: string, patch: Partial<Batch>) => {
    setBatches((list) => list.map((b) => (b.id === id ? { ...b, ...patch } : b)))
  }, [])

  // FROM A SAMPLE (TRYBE > Samples > Upload, as Seb asked for it): the batch
  // being filled starts on that brand and product. A batch already sending
  // keeps its pick; a new one is started for the sample instead.
  // A sample added by hand may have no TRYBE id: its brand is found by name
  // once SCOUT has read the creator's brands.
  useEffect(() => {
    if (!preset) return
    const brandId = preset.brandId || brands?.find((x) => x.name.trim().toLowerCase() === preset.brandName.trim().toLowerCase())?.id || ''
    if (!brandId) { if (brands !== null || brandsError) onPresetUsed?.(); return }
    const pick = { choice: { ...emptyChoice(), brandId, brandName: preset.brandName }, prefer: preset.product }
    setBatches((list) => {
      const cur = list.slice(-1)[0]
      if (cur && !cur.launched) return list.map((b) => (b.id === cur.id ? { ...b, ...pick } : b))
      return [...list, { ...newBatch(), ...pick }]
    })
    onPresetUsed?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset?.n, brands, brandsError])

  // SCOUT, and through it the brands this creator actually works with. The
  // same read Drop makes, so both screens offer the same brands.
  useEffect(() => {
    getScoutStatus().then((st) => {
      setScout(st)
      if (!st.installed || !scoutAtLeast(st.version, SCOUT_TRYBE_SUBMIT_MIN_VERSION)) return
      requestTrybeApi('GET', '/backend/api/creator/v2/brands/stats?period=all').then((r) => {
        if (!r.ok) { setBrandsError(`TRYBE did not answer${r.status ? ` (${r.status})` : ''}. Sign in to TRYBE in this Chrome, then reload.`); return }
        setBrands(readBrandStats(r.json))
      }).catch((e) => setBrandsError(e instanceof Error ? e.message : 'SCOUT did not answer.'))
    }).catch(() => setScout({ installed: false, version: null }))
  }, [])

  const canSend = !!scout?.installed && scoutAtLeast(scout.version, SCOUT_TRYBE_SUBMIT_MIN_VERSION)

  // SEND WHAT IS QUEUED AND UPLOADED. Runs again whenever an upload finishes
  // or a send ends, so a video still uploading when Send was pressed goes the
  // moment it is done, without a second press.
  useEffect(() => {
    if (sending || !canSend) return
    if (vids.some((v) => v.queued && v.stage === 'ready' && v.url)) void sendAll()
    // sendAll reads the refs; only a change to the videos or the send matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vids, sending, canSend])

  async function add(files: FileList | File[] | null) {
    const all = Array.from(files ?? [])
    const picked = all.filter((f) => f.type.startsWith('video/'))
    const left = all.filter((f) => !f.type.startsWith('video/')).length
    if (left > 0) toast.error(left === 1 ? 'One file is not a video, so it was left out.' : `${left} files are not videos, so they were left out.`)
    if (!picked.length) return
    const batch = batchesRef.current.slice(-1)[0]
    if (!batch || batch.launched) { toast.error('Press Start the next batch, then add these.'); return }
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { toast.error('Sign in again, then add the video.'); return }

    const rows: Vid[] = []
    for (const file of picked) {
      const p = await probe(file)
      rows.push({
        key: crypto.randomUUID(), batch: batch.id, queued: false, file, name: file.name, size: file.size, type: file.type || 'video/mp4',
        width: p.width, height: p.height, duration: p.duration, vertical: p.height > p.width,
        stage: 'uploading', sent: 0, url: null, itemId: null, choice: emptyChoice(), step: null, note: null,
      })
    }
    setVids((list) => [...list, ...rows])

    for (const r of rows) {
      if (r.size > BULK_VIDEO_MAX_BYTES) {
        mark(r.key, { stage: 'failed', note: `${tooBigWords(r.size)} Export a smaller copy of it.` })
        continue
      }
      const ext = r.name.split('.').pop()?.toLowerCase() || 'mp4'
      let path = `${user.id}/trybe-${crypto.randomUUID()}.${ext}`
      try {
        try {
          await uploadResumable({
            supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL!, anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
            getAccessToken: (force) => freshAccessToken(supabase, force),
            bucket: 'instagram-videos', path, file: r.file!, contentType: r.type,
            onProgress: ({ sent }) => mark(r.key, { sent }),
          })
        } catch (e) {
          if (!(e instanceof ResumableUnavailable)) throw e
          path = `${user.id}/trybe-${crypto.randomUUID()}.${ext}`
          const token = await freshAccessToken(supabase, true)
          if (!token) throw new Error('Signed out during the upload. Sign in again and add it again.')
          await uploadWithProgress({
            supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL!, anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, accessToken: token,
            bucket: 'instagram-videos', path, file: r.file!, contentType: r.type,
            onProgress: ({ sent }) => mark(r.key, { sent }),
          })
        }
        const url = supabase.storage.from('instagram-videos').getPublicUrl(path).data.publicUrl
        mark(r.key, { stage: 'ready', sent: r.size, url })
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'The upload failed.'
        mark(r.key, {
          stage: 'failed',
          note: storageSizeRefusal(msg, r.size)
            || (saysExpired(msg) ? 'Your sign-in ran out during the upload. Refresh the page and add it again.' : msg),
        })
      }
    }
  }

  /** Send: every video of the batch being filled takes its pick, and each
   *  goes once it is uploaded (the effect above). The pick is then fixed. */
  function launch() {
    const b = batchesRef.current.slice(-1)[0]
    if (!b || b.launched || choiceBlocker(b.choice)) return
    setVids((list) => list.map((v) => (v.batch === b.id && (v.stage === 'uploading' || v.stage === 'ready') ? { ...v, queued: true, choice: b.choice, note: null } : v)))
    markBatch(b.id, { launched: true })
  }

  /** The videos whose record was refused went back to ready, saying why. */
  function sendAgain(batchId: string) {
    setVids((list) => list.map((v) => (v.batch === batchId && v.stage === 'ready' && !v.queued ? { ...v, queued: true, note: null } : v)))
  }

  /** A new empty batch, with videos dropped on its button if any. */
  function startNext(files?: FileList | null) {
    const nb = newBatch()
    batchesRef.current = [...batchesRef.current, nb]
    setBatches((list) => [...list, nb])
    if (files?.length) void add(files)
  }

  /**
   * Send every queued video that is uploaded.
   *
   * ITS OWN DROP, every time. /api/drop `create` makes a new one from these
   * videos alone. It deliberately does not reuse the draft the Drop page
   * keeps, because launching that draft from here would delete the videos the
   * creator is still setting up over there.
   *
   * ANY NUMBER, IN GROUPS OF 20 (Seb asked what A drop holds 20 videos means
   * when uploading many videos inside TRYBE).
   * A drop holds 20 because one drop is one Liftoff batch, which a TRYBE send
   * never uses. This page let any number be added, then sent them all as one
   * drop, so 21 or more were refused whole and nothing went. Now each 20 is
   * its own record, sent one video at a time as before.
   */
  async function sendAll() {
    if (sendingRef.current) return
    const go = vidsRef.current.filter((v) => v.queued && v.stage === 'ready' && v.url && !choiceBlocker(v.choice))
    if (!go.length) return
    sendingRef.current = true
    setSending(true)
    const groups = dropGroups(go)
    const took: string[] = []
    try {
      for (const [gi, group] of groups.entries()) {
        for (const v of group) mark(v.key, { queued: false, stage: 'sending', step: gi === 0 ? 'Making the record' : 'Waiting for the videos before it', note: null })
      }
      for (const [gi, group] of groups.entries()) {
        for (const v of group) mark(v.key, { step: 'Making the record' })
        const made = await browserHttp('/api/drop', { method: 'POST', body: {
          action: 'create',
          name: `TRYBE ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}${groups.length > 1 ? `, ${gi + 1} of ${groups.length}` : ''}`,
          items: group.map((v) => ({
            fileName: v.name, sourceUrl: v.url, mimeType: v.type, sizeBytes: v.size,
            durationSeconds: v.duration, width: v.width, height: v.height,
            kind: v.vertical ? 'vertical' : 'long',
            toLiftoff: false, toBlog: false, toTrybe: true, places: [], trybe: v.choice,
          })),
        } })
        const items = (made.json.items ?? []) as Array<{ id: string; position: number }>
        if (!made.ok || !items.length) {
          // Nothing of this group, or after it, reached TRYBE: those videos go
          // back to ready, saying why, and Send the ones not sent is there to
          // press again. Groups before it keep what each video says.
          const why = String(made.json.error || 'MVP could not keep the record of this send.')
          for (const v of groups.slice(gi).flat()) mark(v.key, { stage: 'ready', step: null, note: `Not sent yet: ${why}` })
          const notTried = groups.slice(gi).flat().length
          toast.error(gi > 0 ? `The first videos were sent or tried. The other ${notTried} were not: ${why}` : why, { duration: 12000 })
          return
        }
        for (const m of items) {
          const v = group[m.position]
          if (v) mark(v.key, { itemId: m.id })
        }
        // One at a time, each through SCOUT, each with its own answer.
        for (const m of items) {
          const v = group[m.position]
          if (!v) continue
          if ((await sendOne({ ...v, itemId: m.id })) === 'in_review') took.push(v.batch)
        }
      }
    } catch (e) {
      // The record call itself threw: anything still "sending" never left.
      const why = e instanceof Error ? e.message : 'The send stopped.'
      for (const v of go) {
        const now = vidsRef.current.find((x) => x.key === v.key)
        if (now?.stage === 'sending' && !now.itemId) mark(v.key, { stage: 'ready', step: null, note: `Not sent yet: ${why}` })
      }
      toast.error(why, { duration: 12000 })
    } finally {
      sendingRef.current = false
      setSending(false)
      // THIS WEEK FOLLOWS (Seb's follow up to the TRYBE review): once per
      // batch TRYBE took, its sample is ticked Submitted, and anything short
      // of that is said under the batch.
      Array.from(new Set(took)).forEach((id) => { void tickWeek(id) })
    }
  }

  /** Tick Submitted in This week for a batch TRYBE took, once. */
  async function tickWeek(batchId: string) {
    const b = batchesRef.current.find((x) => x.id === batchId)
    if (!b || b.week || ticking.current.has(batchId)) return
    ticking.current.add(batchId)
    try {
      const tick = await tickSubmitted(b.choice)
      if (tick) markBatch(batchId, { week: { ok: /^Ticked Submitted/.test(tick), text: tick } })
    } finally {
      ticking.current.delete(batchId)
    }
  }

  async function sendOne(v: Vid & { itemId: string }): Promise<Stage> {
    const brand = v.choice.brandName || 'the brand'
    mark(v.key, { stage: 'sending', step: `Sending to ${brand}`, note: null })
    try {
      const res = await sendDropToTrybe({
        id: v.itemId, source_url: v.url, file_name: v.name, mime_type: v.type, size_bytes: v.size,
        trybe_brand_id: v.choice.brandId, trybe_program_id: v.choice.programId, trybe_angle_id: v.choice.angleId,
        trybe_product_ids: v.choice.productIds, trybe_exclusive: v.choice.exclusive, trybe_notes: v.choice.notes,
      }, browserHttp, {
        api: requestTrybeApi, put: requestTrybePutFile,
        onStep: (t, done, total) => mark(v.key, { step: total && total > 1 ? `${t} (${done ?? 0} of ${total})` : t }),
      })
      if (!res) {
        mark(v.key, { stage: 'failed', step: null, note: 'Another tab is already sending this one.' })
        return 'failed'
      } else if (res.state === 'in_review') {
        mark(v.key, { stage: 'in_review', step: null, note: `${brand} has it, waiting on their review.` })
        return 'in_review'
      } else if (res.state === 'sent_unconfirmed') {
        mark(v.key, { stage: 'sent_unconfirmed', step: null, note: `TRYBE took it, but it is not in your ${brand} submissions yet. Check TRYBE before sending it again.` })
        return 'sent_unconfirmed'
      } else {
        mark(v.key, { stage: 'failed', step: null, note: `Not sent to ${brand}: ${res.error || 'TRYBE did not take it.'}` })
        return 'failed'
      }
    } catch (e) {
      mark(v.key, { stage: 'failed', step: null, note: e instanceof Error ? e.message : 'The send stopped.' })
      return 'failed'
    }
  }

  async function retry(v: Vid) {
    if (!v.itemId) return
    if ((await sendOne({ ...v, itemId: v.itemId })) === 'in_review') void tickWeek(v.batch)
  }

  // ── Drawing ──────────────────────────────────────────────────────────────
  const stepCls = 'text-[11.5px] font-semibold uppercase tracking-wide mt-4 mb-2'
  const dropZone = (onFiles: (f: FileList) => void) => ({
    onDragOver: (e: DragEvent<HTMLElement>) => { e.preventDefault(); if (!over) setOver(true) },
    onDragLeave: () => setOver(false),
    onDrop: (e: DragEvent<HTMLElement>) => { e.preventDefault(); setOver(false); onFiles(e.dataTransfer.files) },
  })
  const dropStyle = { borderColor: over ? 'var(--accent)' : 'var(--border)', background: over ? 'var(--surface-2)' : 'transparent' }

  /** One video: its preview to play, its name, and where it got to. */
  function tile(v: Vid, launched: boolean) {
    const pct = v.size > 0 ? Math.min(100, Math.round((v.sent / v.size) * 100)) : 0
    const canRemove = !v.queued && (v.stage === 'uploading' || v.stage === 'ready' || v.stage === 'failed')
    const brand = v.choice.brandName || 'the brand'
    return (
      <div key={v.key} className="min-w-0">
        <div className="relative">
          {/* A PREVIEW TO PLAY, so the creator knows which video this is (components/labs/DropThumb). From the file on this computer, so it is there before the upload finishes. */}
          <DropThumb file={v.file} src={v.url} vertical={v.width === 0 || v.vertical} size="fill" label={v.name} />
          {canRemove && (
            <button type="button" aria-label={`Remove ${v.name}`} onClick={() => setVids((list) => list.filter((x) => x.key !== v.key))}
              className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full flex items-center justify-center" style={{ background: 'rgb(0 0 0 / 0.55)', color: '#fff' }}>
              <X size={13} />
            </button>
          )}
          {v.stage === 'in_review' && (
            <span className="absolute left-1.5 bottom-2.5 rounded-full px-2 py-0.5 text-[10.5px] font-semibold inline-flex items-center gap-1 pointer-events-none" style={{ background: '#fff', color: '#15803D' }}>
              <Check size={11} /> In review
            </span>
          )}
        </div>
        <p className="text-[12px] font-semibold truncate mt-1.5" title={v.name}>{v.name}</p>
        {v.stage === 'uploading' && (
          <>
            <div className="h-1 rounded-full overflow-hidden mt-1" style={{ background: 'var(--border)' }}>
              <div className="h-full" style={{ width: `${pct}%`, background: 'var(--accent)' }} />
            </div>
            <p className="text-[11px] mt-0.5" style={soft}>Uploading {pct}%{v.queued ? ', then it goes' : ''}</p>
          </>
        )}
        {v.stage === 'ready' && (
          <p className="text-[11px] mt-0.5 font-semibold" style={{ color: !launched ? '#15803D' : v.queued ? 'var(--text-soft)' : '#B45309' }}>
            {!launched ? 'Uploaded' : v.queued ? 'Waiting to send' : 'Not sent yet'}
          </p>
        )}
        {v.stage === 'sending' && (
          <p className="text-[11px] mt-0.5 flex items-start gap-1" style={soft}>
            <Loader2 size={11} className="animate-spin mt-0.5 flex-shrink-0" /> <span>{v.step || 'Sending'}</span>
          </p>
        )}
        {v.stage === 'in_review' && <p className="text-[11px] mt-0.5 font-semibold" style={{ color: '#15803D' }}>In {brand}&rsquo;s review</p>}
        {v.stage === 'sent_unconfirmed' && <p className="text-[11px] mt-0.5 font-semibold" style={{ color: '#B45309' }}>Taken, not listed yet</p>}
        {v.stage === 'failed' && <p className="text-[11px] mt-0.5 font-semibold" style={{ color: '#B91C1C' }}>{v.url ? 'Not sent' : 'Not uploaded'}</p>}
      </div>
    )
  }

  /** What needs saying about any video, under the tiles: why one failed or
   *  waits, with Try this one again, so a failure is never just a red word. */
  function notes(list: Vid[]) {
    const said = list.filter((v) => v.stage === 'failed' || v.stage === 'sent_unconfirmed' || (v.stage === 'ready' && !!v.note)
      || ((v.stage === 'uploading' || v.stage === 'ready') && v.width > 0 && !v.vertical))
    if (!said.length) return null
    return (
      <ul className="mt-3 space-y-1.5">
        {said.map((v) => (
          <li key={v.key} className="text-[12.5px] flex items-start gap-1.5" style={{ color: v.stage === 'failed' ? '#B91C1C' : '#B45309' }}>
            <AlertTriangle size={13} className="mt-0.5 flex-shrink-0" />
            <span className="min-w-0">
              <span className="font-semibold">{v.name}</span>{': '}
              {v.stage === 'failed' && (v.note || 'It did not go, and MVP did not record why.')}
              {v.stage === 'sent_unconfirmed' && v.note}
              {v.stage === 'ready' && v.note && <>{v.note} </>}
              {(v.stage === 'uploading' || v.stage === 'ready') && v.width > 0 && !v.vertical && 'It is not a vertical video, which is what TRYBE brands ask for.'}
              {v.stage === 'failed' && v.url && v.itemId && (
                <button type="button" onClick={() => void retry(v)} disabled={!canSend}
                  className="ml-2 rounded-lg border px-2.5 py-1 text-[12px] font-semibold disabled:opacity-50" style={{ borderColor: 'var(--border)', color: 'var(--text)' }}>
                  Try this one again
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    )
  }

  /** The batch being filled: drop, pick once, send. */
  function fillCard(b: Batch) {
    const list = vids.filter((v) => v.batch === b.id)
    const going = list.filter((v) => v.stage === 'uploading' || v.stage === 'ready').length
    const stillUp = list.filter((v) => v.stage === 'uploading').length
    const blocker = choiceBlocker(b.choice)
    const brand = b.choice.brandName
    return (
      <div className={card} style={cardStyle}>
        <h3 className="text-[15px] font-semibold">Upload videos</h3>
        <p className="text-[13.5px] mt-1" style={soft}>
          Drop every video you made for one brand, pick the brand and product once, and send them all to TRYBE without leaving this page. This is the same send Drop makes, so anything you send here shows up in Drop too.
        </p>

        {!scout && <p className="text-[13px] mt-3 inline-flex items-center gap-1.5" style={soft}><Loader2 size={13} className="animate-spin" /> Looking for SCOUT...</p>}
        {scout && !canSend && (
          <p className="text-[13px] mt-3 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--border)', ...soft }}>
            Sending to TRYBE needs SCOUT {SCOUT_TRYBE_SUBMIT_MIN_VERSION}{scout.version ? ` (this Chrome has ${scout.version})` : ' (not installed in this Chrome)'}. You can still add videos here; they stay until SCOUT is ready.
          </p>
        )}

        {list.length === 0 ? (
          <button type="button" data-tour="upl-add" onClick={() => fileInput.current?.click()} {...dropZone((f) => void add(f))}
            className="mt-3 w-full rounded-2xl border-2 border-dashed px-4 py-8 flex flex-col items-center text-center" style={dropStyle}>
            <span className="w-11 h-11 rounded-xl flex items-center justify-center" style={{ background: 'rgba(219,39,119,0.08)', color: '#DB2777' }}><UploadCloud size={22} /></span>
            <span className="text-[15px] font-semibold mt-2.5">Drop your videos here</span>
            <span className="text-[12.5px] mt-1" style={soft}>or press here to choose them. As many as you like.</span>
          </button>
        ) : (
          <>
            <p className={stepCls} style={soft}>1. {list.length} {list.length === 1 ? 'video' : 'videos'}</p>
            <div data-tour="upl-video" className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">{list.map((v) => tile(v, false))}</div>
            {notes(list)}
            <button type="button" data-tour="upl-add" onClick={() => fileInput.current?.click()} {...dropZone((f) => void add(f))}
              className="mt-3 w-full rounded-xl border-2 border-dashed px-3 py-2.5 text-[13px] font-semibold inline-flex items-center justify-center gap-1.5" style={dropStyle}>
              <Plus size={14} /> Drop more videos
            </button>
          </>
        )}

        <p className={stepCls} style={soft}>{list.length ? '2. ' : ''}These videos are for</p>
        <div data-tour="upl-pick">
          <DropTrybePicker plural brands={brands} brandsError={brandsError} value={b.choice} preferProduct={b.prefer} onChange={(c) => markBatch(b.id, { choice: c, ...(c.brandId !== b.choice.brandId ? { prefer: undefined } : {}) })} />
          {b.choice.brandId && <TrybeBriefCheck brandId={b.choice.brandId} brandName={b.choice.brandName || 'the brand'} />}
        </div>

        <button type="button" onClick={launch} disabled={!going || !!blocker || !canSend}
          className="mt-4 w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-[14px] font-semibold text-white disabled:opacity-50"
          style={{ backgroundColor: 'var(--accent)' }}>
          <Send size={15} />
          {going ? `Send ${going} ${going === 1 ? 'video' : 'videos'} to ${brand || 'TRYBE'}` : 'Send videos'}
        </button>
        <p className="text-[12px] mt-2 text-center" style={soft}>
          {!list.length ? 'Add videos and pick a brand to send.'
            : !going ? 'None of these can go: each one says why above.'
              : blocker ? `${blocker.replace(/ it shows$/, ' they show')} before these can go.`
                : !canSend ? `Sending needs SCOUT ${SCOUT_TRYBE_SUBMIT_MIN_VERSION}.`
                  : stillUp ? `${stillUp} still uploading. ${stillUp === 1 ? 'It goes as soon as it is' : 'They go as soon as they are'} done.`
                    : 'Ready to send.'}
        </p>
      </div>
    )
  }

  /** A batch after Send: where each video got to, and what to do next. */
  function sentCard(b: Batch, isCur: boolean) {
    const list = vids.filter((v) => v.batch === b.id)
    if (!list.length) return null
    const brand = b.choice.brandName || 'the brand'
    const inReview = list.filter((v) => v.stage === 'in_review').length
    const busy = list.filter((v) => v.stage === 'sending' || v.queued).length
    // The heading counts what TRYBE took: a batch where none went never says Sent.
    const took = list.filter((v) => v.stage === 'in_review' || v.stage === 'sent_unconfirmed').length
    const unsent = list.filter((v) => v.stage === 'ready' && !v.queued).length
    return (
      <div key={b.id} className={card} style={cardStyle}>
        {isCur && <h3 className="text-[15px] font-semibold">Upload videos</h3>}
        <p className={`${stepCls} flex items-center gap-1.5`} style={soft}>
          {busy ? <Loader2 size={13} className="animate-spin" /> : took === list.length ? <Check size={13} /> : <AlertTriangle size={13} />}
          {busy ? `Sending to ${brand}` : took === list.length ? `Sent to ${brand}` : took ? `${took} of ${list.length} sent to ${brand}` : `Not sent to ${brand}`}
        </p>
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">{list.map((v) => tile(v, true))}</div>
        <p className="text-[13px] mt-3" style={{ color: busy ? 'var(--text-soft)' : inReview === list.length ? '#15803D' : '#B45309' }}>
          {busy
            ? `${list.filter((v) => v.stage !== 'sending' && !v.queued).length} of ${list.length} done. Stay on this page until the rest go.`
            : `${inReview} of ${list.length} ${inReview === 1 ? 'is' : 'are'} in ${brand}\u2019s review.`}
        </p>
        {b.week && <p className="text-[12.5px] mt-1" style={{ color: b.week.ok ? '#15803D' : '#B45309' }}>{b.week.text}</p>}
        {notes(list)}
        {unsent > 0 && !busy && (
          <button type="button" onClick={() => sendAgain(b.id)} disabled={!canSend}
            className="mt-3 rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold disabled:opacity-50" style={{ borderColor: 'var(--border)' }}>
            Send the {unsent} not sent again
          </button>
        )}
        {isCur && (
          <button type="button" onClick={() => startNext()} {...dropZone((f) => startNext(f))}
            className="mt-4 w-full rounded-xl border-2 border-dashed px-3 py-2.5 text-[13px] font-semibold inline-flex items-center justify-center gap-1.5" style={dropStyle}>
            <Plus size={14} /> Start the next batch
          </button>
        )}
      </div>
    )
  }

  const cur = batches.slice(-1)[0]
  const earlier = batches.slice(0, -1).filter((b) => b.launched).reverse()

  return (
    <div className="space-y-4">
      {cur.launched ? sentCard(cur, true) : fillCard(cur)}
      <input ref={fileInput} type="file" accept="video/*" multiple className="hidden" onChange={(e) => { void add(e.target.files); e.target.value = '' }} />

      {/* TELL THE BRAND (Seb, 2026-10-29): one box per brand with videos now
          in its review, one message for all of them, sent only by a tap. */}
      {(() => {
        const sentTo = new Map<string, { brandName: string; videos: { products: string[] }[] }>()
        for (const v of vids) {
          if (v.stage !== 'in_review' || !v.choice.brandId) continue
          const g = sentTo.get(v.choice.brandId) ?? { brandName: v.choice.brandName, videos: [] }
          g.videos.push({ products: v.choice.productNames ?? [] })
          sentTo.set(v.choice.brandId, g)
        }
        return [...sentTo].map(([brandId, g]) => (
          <TrybeUploadTell key={brandId} brandId={brandId} brandName={g.brandName} videos={g.videos}
            chat={inbox ? chatFor(g.brandName, inbox.convos) : null} convos={inbox?.convos} chatsRead={!!inbox} canChat={canChat}
            me={inbox?.me ?? []} myName={inbox?.myName ?? ''} onOpenChat={onOpenChat} />
        ))
      })()}

      {earlier.map((b) => sentCard(b, false))}
    </div>
  )
}
