'use client'

/**
 * Photobooth — the home of everything "your likeness" (Pro).
 *
 * One place to (1) teach the AI your face by uploading photos, and (2) generate
 * studio-quality headshots from them in any look + expression. The SAME photos
 * power your thumbnails, social posts, and the in-product identity anchor — so
 * setting a face up here is the highest-leverage thing a creator can do.
 *
 * (Merged from the old /face-training + /photobooth pages; /face-training now
 * redirects here.)
 */
import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { createBrowserClient } from '@/lib/supabase/client'
import PageHero from '@/components/layout/PageHero'
import { FaceModelsGuide } from '@/components/guide/tool-guides'
import { useConfirm } from '@/components/ui/useConfirm'
import { effectiveTier } from '@/lib/view-as'
import { TIERS, normalizeTier } from '@/lib/tier'
import {
  Camera, Loader2, Sparkles, Download, AlertCircle, UserCircle2, Trash2,
  Upload, X, CheckCircle,
} from 'lucide-react'
import { fetchUnlessMade } from '@/lib/already-made-client'

interface FaceModel {
  id: string
  name: string
  status: 'uploading' | 'training' | 'ready' | 'failed'
  source_images: string[]
  outfit_pref?: string | null
  failure_reason?: string | null
}

const MIN_IMAGES = 4
const MAX_IMAGES = 20
const MAX_FILE_BYTES = 10 * 1024 * 1024

const STYLE_OPTS: Array<{ key: string; label: string; desc: string }> = [
  { key: 'studio',    label: 'Studio',    desc: 'Clean neutral backdrop' },
  { key: 'office',    label: 'Office',    desc: 'Desk / computer behind' },
  { key: 'linkedin',  label: 'LinkedIn',  desc: 'Business, neutral bg' },
  { key: 'magazine',  label: 'Magazine',  desc: 'Bright editorial' },
  { key: 'cinematic', label: 'Cinematic', desc: 'Moody, filmic' },
  { key: 'outdoor',   label: 'Outdoor',   desc: 'Natural daylight' },
]

const EXPRESSION_OPTS: Array<{ key: string; label: string }> = [
  { key: 'neutral',   label: 'Neutral' },
  { key: 'happy',     label: 'Happy' },
  { key: 'excited',   label: 'Excited' },
  { key: 'surprised', label: 'Surprised' },
  { key: 'laughing',  label: 'Laughing' },
  { key: 'focused',   label: 'Focused' },
  { key: 'serious',   label: 'Serious' },
  { key: 'angry',     label: 'Angry' },
]

const SIZE_OPTS: Array<{ key: '1024x1024' | '1024x1536' | '1536x1024'; label: string }> = [
  { key: '1024x1024', label: 'Square (profiles, avatars)' },
  { key: '1024x1536', label: 'Portrait (bios, posters)' },
  { key: '1536x1024', label: 'Landscape (banners)' },
]

interface Shot { id: string; url: string; style: string; expression?: string; starred?: boolean; path?: string }
interface UsageInfo { used: number; limit: number | null; remaining: number | null; resetLabel: string }

export default function PhotoboothPage() {
  const supabase = createBrowserClient()
  const { confirm, ConfirmHost } = useConfirm()
  const [tier, setTier] = useState('trial')
  const [faces, setFaces] = useState<FaceModel[]>([])
  const [loading, setLoading] = useState(true)

  // ── Face creation/management ──────────────────────────────────────────────
  const [newFaceOpen, setNewFaceOpen] = useState(false)
  const [name, setName] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null)
  const [faceError, setFaceError] = useState<string | null>(null)
  // A list that failed to load is not "No faces yet".
  const [facesLoadError, setFacesLoadError] = useState(false)

  // ── Generator ───────────────────────────────────────────────────────────--
  const [faceId, setFaceId] = useState<string>('')
  const [style, setStyle] = useState('studio')
  const [expression, setExpression] = useState('neutral')
  const [customPrompt, setCustomPrompt] = useState('')
  const [size, setSize] = useState<'1024x1024' | '1024x1536' | '1536x1024'>('1024x1024')
  const [generating, setGenerating] = useState(false)
  const [genError, setGenError] = useState<string | null>(null)
  const [shots, setShots] = useState<Shot[]>([])
  const [usage, setUsage] = useState<UsageInfo | null>(null)

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    let resolvedTier = 'trial'
    if (user) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = await supabase.from('integrations').select('tier').eq('user_id', user.id).single()
      resolvedTier = (data?.tier as string) || 'trial'
    }
    setTier(effectiveTier(resolvedTier))
    try {
      const r = await fetch('/api/face-models')
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const d = await r.json()
      const models = (d.models || []) as FaceModel[]
      setFaces(models)
      setFacesLoadError(false)
      setFaceId(prev => prev && models.some(m => m.id === prev) ? prev : (models[0]?.id || ''))
    } catch { setFacesLoadError(true) }
    try {
      const ur = await fetch('/api/photobooth')
      const ud = await ur.json()
      if (ud?.usage) setUsage(ud.usage as UsageInfo)
      if (Array.isArray(ud?.shots)) {
        setShots((ud.shots as Array<{ path: string; url: string; style: string; expression?: string; starred?: boolean }>).map(s => ({
          id: s.path, url: s.url, style: s.style, expression: s.expression || 'neutral', starred: !!s.starred, path: s.path,
        })))
      }
    } catch { /* ignore */ }
    setLoading(false)
  }, [supabase])

  useEffect(() => { load() }, [load])

  // Poll any face still settling (rare — instant faces are ready immediately).
  useEffect(() => {
    const inFlight = faces.filter(m => m.status === 'training' || m.status === 'uploading')
    if (inFlight.length === 0) return
    const t = setInterval(async () => {
      const updates = await Promise.all(inFlight.map(async m => {
        try {
          const r = await fetch(`/api/face-models/${m.id}`)
          if (!r.ok) return null
          const d = await r.json()
          return d.model as FaceModel
        } catch { return null }
      }))
      setFaces(prev => prev.map(m => updates.find(u => u?.id === m.id) || m))
    }, 12000)
    return () => clearInterval(t)
  }, [faces])

  // Every paid tier gets face models (trial is the only one with maxFaces 0).
  // Was an explicit list that omitted 'amazon' and 'studio', locking them out
  // of a feature they pay for (amazon: "your face on every design").
  const isPaid = tier !== 'trial'
  const isAdmin = tier === 'admin'
  // READ FROM THE TIER, NOT TYPED.
  //
  // This was `const MAX_FACES = 2` for everybody. The API has always enforced
  // the real per-tier cap (TIERS[tier].maxFaces), so a Pro creator, who pays
  // for three, saw "2/2" and a disabled Add button while the server would have
  // accepted a third. One of them wrote in asking how to delete a face to make
  // room for her husband's, when she had a free slot the whole time.
  //
  // null means unlimited, which is what admin gets; Infinity keeps the
  // comparisons below honest without a special case at every use.
  const tierFaces = (TIERS[normalizeTier(tier)]?.maxFaces ?? null)
  const MAX_FACES = tierFaces === null ? Infinity : tierFaces
  const atFaceCap = !isAdmin && faces.length >= MAX_FACES
  const noneLeft = !!usage && usage.remaining === 0
  const hasFace = faces.length > 0

  function onPickFiles(picked: FileList | null) {
    if (!picked) return
    const next = [...files]
    for (const f of Array.from(picked)) {
      if (!f.type.startsWith('image/')) { setFaceError(`${f.name} isn't an image. Use JPG, PNG, or WebP.`); continue }
      if (f.size > MAX_FILE_BYTES) { setFaceError(`${f.name} is too large (${(f.size / 1024 / 1024).toFixed(1)}MB). Max 10 MB per file.`); continue }
      if (next.length >= MAX_IMAGES) { setFaceError(`Max ${MAX_IMAGES} images.`); break }
      next.push(f)
    }
    setFiles(next)
  }

  async function submitFace() {
    setFaceError(null)
    if (!name.trim()) { setFaceError('Give this face a name (e.g. "Me").'); return }
    if (files.length < MIN_IMAGES) { setFaceError(`Add at least ${MIN_IMAGES} images.`); return }
    setUploading(true)
    setUploadProgress({ done: 0, total: files.length })
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('Not signed in')
      const folder = `${user.id}/face-training/${crypto.randomUUID()}`
      const imagePaths: string[] = []
      for (let i = 0; i < files.length; i++) {
        const f = files[i]
        const ext = (f.name.split('.').pop() || 'jpg').toLowerCase()
        const path = `${folder}/${String(i + 1).padStart(2, '0')}.${ext}`
        const { error: upErr } = await supabase.storage
          .from('headshots').upload(path, f, { upsert: false, cacheControl: '31536000' })
        if (upErr) throw new Error(`Upload failed on image ${i + 1}: ${upErr.message}`)
        imagePaths.push(path)
        setUploadProgress({ done: i + 1, total: files.length })
      }
      const res = await fetch('/api/face-models', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), imagePaths }),
      })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error || 'Failed to save face')
      setName(''); setFiles([]); setNewFaceOpen(false)
      await load()
    } catch (e) {
      setFaceError(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setUploading(false); setUploadProgress(null)
    }
  }

  async function deleteModel(id: string) {
    const ok = await confirm({
      title: 'Delete this face?',
      // WHAT DELETING ACTUALLY DOES, which is less than this used to claim.
      //
      // The old wording said "any thumbnails/posts that rely on it will lose
      // your likeness", and a creator read that as her published work breaking.
      // She asked whether she needed to go back through her blog and YouTube
      // checking that images had not vanished.
      //
      // They had not, and they cannot. Nothing has a foreign key to
      // face_models, nothing cascades from it, and no component reads it when
      // rendering. A generated thumbnail is a finished image file; the face
      // model is an input to MAKING one. The DELETE route removes the training
      // selfies and the row, and touches no output.
      //
      // So the warning was scaring people out of a safe action, and the one
      // real consequence (future generations lose that face) was buried behind
      // a false one.
      description: 'Your published thumbnails and posts are not affected: those images are already made and they stay exactly as they are. What you lose is the ability to put this face on anything NEW, and the uploaded photos, so you would have to upload them again to use it later.',
      confirmLabel: 'Delete',
      destructive: true,
    })
    if (!ok) return
    const res = await fetch(`/api/face-models/${id}`, { method: 'DELETE' }).catch(() => null)
    if (!res?.ok) { toast.error('Could not delete that face. It is still saved.'); return }
    setFaces(prev => prev.filter(m => m.id !== id))
  }

  // Add more selfies to an existing face (up to 20 total).
  const [addingFaceId, setAddingFaceId] = useState<string | null>(null)
  async function addPhotos(faceId: string, picked: FileList | null) {
    if (!picked || picked.length === 0) return
    const face = faces.find(f => f.id === faceId)
    if (!face) return
    const room = MAX_IMAGES - face.source_images.length
    if (room <= 0) return
    const chosen = Array.from(picked)
      .filter(f => f.type.startsWith('image/') && f.size <= MAX_FILE_BYTES)
      .slice(0, room)
    if (chosen.length === 0) return
    setAddingFaceId(faceId)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('Not signed in')
      const folder = `${user.id}/face-training/${crypto.randomUUID()}`
      const paths: string[] = []
      for (let i = 0; i < chosen.length; i++) {
        const f = chosen[i]
        const ext = (f.name.split('.').pop() || 'jpg').toLowerCase()
        const path = `${folder}/${String(i + 1).padStart(2, '0')}.${ext}`
        const { error: upErr } = await supabase.storage
          .from('headshots').upload(path, f, { upsert: false, cacheControl: '31536000' })
        if (upErr) throw new Error(upErr.message)
        paths.push(path)
      }
      const res = await fetch(`/api/face-models/${faceId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ addImagePaths: paths }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok || !Array.isArray(d.source_images)) throw new Error(d.error || 'The photos were not added to this face.')
      setFaces(prev => prev.map(m => m.id === faceId ? { ...m, source_images: d.source_images } : m))
      // Drop any open preview so it re-fetches with the new photos.
      setPhotoView(prev => { const n = { ...prev }; delete n[faceId]; return n })
      toast.success(`Added ${chosen.length} photo${chosen.length === 1 ? '' : 's'}.`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The photos were not added to this face.')
    }
    finally { setAddingFaceId(null) }
  }

  // Per-face wardrobe: pin an outfit (e.g. "a white lab coat") so every thumbnail
  // keeps that look instead of the generator's random outfit.
  const [outfitDraft, setOutfitDraft] = useState<Record<string, string>>({})
  const [savingOutfit, setSavingOutfit] = useState<string | null>(null)
  async function saveOutfit(faceId: string) {
    const value = (outfitDraft[faceId] ?? '').trim()
    setSavingOutfit(faceId)
    try {
      const res = await fetch(`/api/face-models/${faceId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outfitPref: value }),
      })
      if (!res.ok) throw new Error()
      setFaces(prev => prev.map(m => m.id === faceId ? { ...m, outfit_pref: value || null } : m))
      setOutfitDraft(prev => { const n = { ...prev }; delete n[faceId]; return n })
    } catch { toast.error('Could not save the outfit. Try again.') }
    finally { setSavingOutfit(null) }
  }

  // On-demand preview of a face's uploaded photos (signed URLs).
  const [photoView, setPhotoView] = useState<Record<string, { original: string[] } | 'loading'>>({})
  async function viewPhotos(id: string) {
    if (photoView[id]) { setPhotoView(prev => { const n = { ...prev }; delete n[id]; return n }); return }
    setPhotoView(prev => ({ ...prev, [id]: 'loading' }))
    try {
      const r = await fetch(`/api/face-models/${id}/photos`)
      const d = await r.json()
      setPhotoView(prev => ({ ...prev, [id]: { original: d.original || [] } }))
    } catch {
      setPhotoView(prev => ({ ...prev, [id]: { original: [] } }))
    }
  }

  async function generate() {
    if (!faceId) { setGenError('Pick a face first.'); return }
    setGenerating(true); setGenError(null)
    try {
      // Same face, look and expression already in the album: asked first
      // (lib/already-made-client), so a repeat is a choice, not a charge.
      const res = await fetchUnlessMade('/api/photobooth', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ faceModelId: faceId, style, expression, customPrompt: customPrompt.trim() || undefined, size }),
      })
      const d = await res.json().catch(() => ({} as Record<string, unknown>))
      if (d && d.usage) setUsage(d.usage as UsageInfo)
      if (!res.ok) {
        throw new Error((d.error as string) || (
          res.status === 504 || res.status === 502
            ? 'That took too long and timed out. Please try again. High-quality headshots can take 1 to 3 minutes.'
            : `Generation failed (HTTP ${res.status}). Please try again.`
        ))
      }
      const newShot: Shot = {
        id: (d.path as string) || crypto.randomUUID(),
        url: d.image as string,
        style: d.style as string,
        expression,
        starred: false,
        path: (d.path as string) || undefined,
      }
      setShots(prev => [newShot, ...prev].slice(0, 20))
    } catch (e) {
      setGenError(e instanceof Error ? e.message : 'Generation failed')
    } finally {
      setGenerating(false)
    }
  }

  async function downloadShot(s: Shot) {
    try {
      const res = await fetch(s.url)
      const blob = await res.blob()
      const href = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = href; a.download = `headshot-${s.style}-${s.id.slice(-6)}.png`
      document.body.appendChild(a); a.click(); a.remove()
      URL.revokeObjectURL(href)
    } catch {
      window.open(s.url, '_blank')
    }
  }

  function removeShot(shot: Shot) {
    setShots(prev => prev.filter(s => s.id !== shot.id))
    if (shot.path) {
      // A delete that did not happen puts the headshot back, rather than
      // letting it reappear on the next visit as if it came back by itself.
      fetch('/api/photobooth', {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: shot.path }),
      }).then(r => r.ok).catch(() => false).then(ok => {
        if (ok) return
        toast.error('Could not delete that headshot.')
        setShots(prev => prev.some(s => s.id === shot.id) ? prev : [shot, ...prev])
      })
    }
  }

  // Re-tag a shot's expression. The server renames the file (the tag the
  // thumbnail caster reads) and returns the new path/URL. Optimistic.
  return (
    <>
      <PageHero
        steps={[['Upload your selfies', 'A few clear photos of your face, once.'], ['MVP learns your face', 'Done once, then used every time you ask for your face.'], ['You are in every design', 'Thumbnails, posts and studio headshots, with the real you.']]}
        guide={<FaceModelsGuide />}
        title="Face Models"
        subtitle="Teach MVP your face once, then put the real you in every thumbnail, post, and studio-quality headshot."
      />

      {!isPaid && (
        <div className="card p-5 mb-6 flex items-start gap-3" style={{ background: 'linear-gradient(180deg, rgba(0,113,227,0.05) 0%, transparent 100%)', borderColor: 'rgba(0,113,227,0.25)' }}>
          <div className="w-9 h-9 rounded-full bg-[#7C3AED]/15 flex items-center justify-center flex-shrink-0">
            <Sparkles size={18} className="text-[#7C3AED]" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">Putting your face in thumbnails, posts &amp; headshots is a paid feature</p>
            <p className="text-xs text-[#6e6e73] dark:text-[#ebebf0] mt-0.5 mb-3">
              Add a few photos of yourself once, and every generated thumbnail, social image, and headshot can include the real you, not a generic stock-photo person. No training wait; ready the moment you save.
            </p>
            <Link href="/pricing" className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#7C3AED] text-white hover:bg-[#6D28D9]">
              <Sparkles size={11} /> Upgrade to Pro
            </Link>
          </div>
        </div>
      )}

      <div className={`max-w-4xl flex flex-col gap-6 ${!isPaid ? 'opacity-60 pointer-events-none' : ''}`}>

        {/* ── Explainer — FULL onboarding for first-timers; once a face exists
              it collapses to a quiet "How it works" so returning users land
              straight on their faces + the generator (no wall of text). ──── */}
        {!loading && (hasFace ? (
          <details className="card p-4">
            <summary className="cursor-pointer select-none flex items-center gap-2 text-sm font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">
              <Sparkles size={14} className="text-[#7C3AED]" /> How Face Models work
            </summary>
            <div className="mt-3 flex flex-col gap-2 text-[13px] leading-relaxed text-[#3a3a3c] dark:text-[#ebebf0]">
              <p>Each face is a set of your photos MVP uses as the reference whenever it casts you: thumbnails, Instagram images, and the headshots below.</p>
              <p>Add {MIN_IMAGES} to {MAX_IMAGES} clear photos per face (mix angles, expressions, lighting). It&apos;s ready instantly. More and clearer photos = stronger likeness.</p>
            </div>
          </details>
        ) : (
          <div className="card p-5">
            <h2 className="text-base font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-1.5">Start here: teach MVP your face</h2>
            <p className="text-[13px] leading-relaxed text-[#3a3a3c] dark:text-[#ebebf0] mb-3">
              Before MVP can put <strong className="text-[#1d1d1f] dark:text-[#f5f5f7]">you</strong> in your thumbnails and posts, it has to learn what you look like, so it casts the real you everywhere instead of a stock-photo stranger.
            </p>
            <ul className="text-[13px] leading-relaxed text-[#3a3a3c] dark:text-[#ebebf0] flex flex-col gap-1.5 list-disc pl-5">
              <li>Click <strong className="text-[#1d1d1f] dark:text-[#f5f5f7]">Add a face</strong> and upload <strong className="text-[#1d1d1f] dark:text-[#f5f5f7]">{MIN_IMAGES} to {MAX_IMAGES} clear photos</strong>: mix angles, expressions, and lighting.</li>
              <li>Ready <strong className="text-[#1d1d1f] dark:text-[#f5f5f7]">instantly</strong>, no training wait. More (and clearer) photos = stronger likeness.</li>
            </ul>
          </div>
        ))}

        {/* ── Your faces (create/manage) ────────────────────────────────────── */}
        <div data-tour="booth-faces">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <UserCircle2 size={18} className="text-[#7C3AED]" />
              <p className="text-sm font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">Your faces{!isAdmin && <span className="font-normal text-[#86868b]"> ({faces.length}/{Number.isFinite(MAX_FACES) ? MAX_FACES : '∞'})</span>}</p>
            </div>
            <button
              onClick={() => { if (atFaceCap) return; setNewFaceOpen(true); setFaceError(null); setFiles([]); setName('') }}
              disabled={atFaceCap}
              title={atFaceCap ? `Maximum ${MAX_FACES} faces: delete one to add another` : 'Add a face'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#7C3AED] text-white hover:bg-[#6D28D9] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Camera size={11} /> Add a face
            </button>
          </div>

          {loading ? (
            <div className="flex items-center gap-2 text-sm text-[#86868b] py-10 justify-center">
              <Loader2 size={14} className="animate-spin" /> Loading…
            </div>
          ) : facesLoadError ? (
            <div className="card p-6 text-center">
              <p className="text-sm font-medium text-[#ff3b30] mb-2">Your faces could not be loaded.</p>
              <button onClick={() => { setLoading(true); void load() }} className="text-xs font-semibold text-[#7C3AED] hover:underline">Try again</button>
            </div>
          ) : !hasFace ? (
            <div className="card p-8 text-center">
              <UserCircle2 size={32} className="text-[#86868b] mx-auto mb-3" />
              <p className="text-sm font-medium text-[#1d1d1f] dark:text-[#f5f5f7] mb-1">No faces yet</p>
              <p className="text-xs text-[#6e6e73] dark:text-[#ebebf0]">Click <span className="font-semibold">Add a face</span> to upload {MIN_IMAGES} to {MAX_IMAGES} photos of yourself. Ready to use instantly.</p>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {faces.map(m => (
                <div key={m.id} className="card p-4">
                 <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-[#7C3AED]/10 flex items-center justify-center flex-shrink-0">
                    <UserCircle2 size={20} className="text-[#7C3AED]" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] truncate">{m.name}</p>
                      {m.status === 'ready' && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-[#34c759]/10 text-[#34c759]"><CheckCircle size={9} /> Ready</span>
                      )}
                      {m.status === 'training' && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-[#ff9500]/10 text-[#ff9500]"><Loader2 size={9} className="animate-spin" /> Settling</span>
                      )}
                      {m.status === 'failed' && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-[#ff3b30]/10 text-[#ff3b30]"><AlertCircle size={9} /> Failed</span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#86868b] dark:text-[#8e8e93] mt-0.5">
                      {m.source_images.length} reference photo{m.source_images.length !== 1 ? 's' : ''} · used in thumbnails, posts &amp; headshots
                    </p>
                    {m.failure_reason && <p className="text-[11px] text-[#ff3b30] mt-1">{m.failure_reason}</p>}
                    {m.status === 'ready' && m.source_images.length > 0 && (
                      <div className="mt-1.5 flex items-center gap-3">
                        <button onClick={() => viewPhotos(m.id)} className="text-[10px] text-[#86868b] hover:text-[#7C3AED] underline">
                          {photoView[m.id] ? 'hide photos' : 'view photos'}
                        </button>
                        {m.source_images.length < MAX_IMAGES ? (
                          <label className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border border-[#7C3AED] text-[#7C3AED] transition ${addingFaceId === m.id ? 'opacity-60' : 'hover:bg-[#7C3AED] hover:text-white cursor-pointer'}`}>
                            {addingFaceId === m.id
                              ? <><Loader2 size={10} className="animate-spin" /> Adding…</>
                              : <><Upload size={10} /> Add photos ({MAX_IMAGES - m.source_images.length} left)</>}
                            <input type="file" accept="image/*" multiple className="hidden" disabled={addingFaceId === m.id}
                              onChange={e => { addPhotos(m.id, e.target.files); e.currentTarget.value = '' }} />
                          </label>
                        ) : (
                          <span className="text-[10px] text-[#86868b]">Max {MAX_IMAGES} photos</span>
                        )}
                      </div>
                    )}
                  </div>
                  <button
                    onClick={() => deleteModel(m.id)}
                    className="text-[#86868b] hover:text-[#ff3b30] p-1.5 rounded-md hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                    title="Delete this face"
                  >
                    <Trash2 size={14} />
                  </button>
                 </div>

                  {/* Wardrobe: pin an outfit so thumbnails keep this look. */}
                  {m.status === 'ready' && (() => {
                    const draft = outfitDraft[m.id] ?? (m.outfit_pref || '')
                    const dirty = draft.trim() !== (m.outfit_pref || '').trim()
                    return (
                      <div className="mt-3 pt-3 border-t border-gray-100 dark:border-white/10">
                        <label className="block text-[11px] font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-1">Outfit in thumbnails <span className="font-normal text-[#86868b]">(optional)</span></label>
                        <div className="flex items-center gap-2">
                          <input
                            value={draft}
                            onChange={e => setOutfitDraft(prev => ({ ...prev, [m.id]: e.target.value }))}
                            onKeyDown={e => { if (e.key === 'Enter' && dirty) void saveOutfit(m.id) }}
                            placeholder="e.g. a white lab coat"
                            maxLength={120}
                            className="flex-1 h-8 px-2.5 text-[12px] rounded-lg border bg-transparent outline-none focus:border-[#7C3AED] border-gray-200 dark:border-white/10 text-[#1d1d1f] dark:text-[#f5f5f7]"
                          />
                          <button type="button" onClick={() => void saveOutfit(m.id)} disabled={!dirty || savingOutfit === m.id}
                            className="h-8 px-3 inline-flex items-center gap-1 rounded-lg text-[12px] font-semibold text-white disabled:opacity-50" style={{ background: 'var(--accent)' }}>
                            {savingOutfit === m.id ? <Loader2 size={12} className="animate-spin" /> : 'Save'}
                          </button>
                        </div>
                        <p className="text-[10px] text-[#86868b] mt-1">
                          {m.outfit_pref
                            ? `Pinned: every thumbnail puts you in ${m.outfit_pref}.`
                            : 'Leave blank to let MVP vary your outfit. Set it to always appear in the same clothing.'}
                        </p>
                      </div>
                    )
                  })()}

                  {/* Uploaded photo preview (on demand). */}
                  {photoView[m.id] && (
                    <div className="mt-3 pt-3 border-t border-gray-100 dark:border-white/10">
                      {photoView[m.id] === 'loading' ? (
                        <p className="text-[11px] text-[#86868b] flex items-center gap-1"><Loader2 size={11} className="animate-spin" /> Loading photos…</p>
                      ) : (
                        <div className="flex gap-1.5 flex-wrap">
                          {(photoView[m.id] as { original: string[] }).original.map((u, i) => (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img key={i} src={u} alt={`photo ${i + 1}`} className="w-14 h-14 rounded-md object-cover border border-gray-200 dark:border-white/10" />
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ── Photobooth generator ──────────────────────────────────────────── */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <Camera size={18} className="text-[#7C3AED]" />
            <p className="text-sm font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">Photobooth: headshots for profiles &amp; socials</p>
          </div>

          {!hasFace ? (
            <div className="card p-6 text-center">
              <Camera size={26} className="text-[#86868b] mx-auto mb-2" />
              <p className="text-xs text-[#6e6e73] dark:text-[#ebebf0]">Create a face above first, then generate studio-quality headshots in any look + expression.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Controls */}
              <div data-tour="booth-controls" className="card p-5 space-y-4">
                {faces.length > 1 && (
                  <div>
                    <label className="block text-xs font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-1.5">Whose face</label>
                    <select value={faceId} onChange={e => setFaceId(e.target.value)} className="input-field text-sm">
                      {faces.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-1.5">Look</label>
                  <div className="grid grid-cols-2 gap-2">
                    {STYLE_OPTS.map(s => (
                      <button
                        key={s.key}
                        onClick={() => setStyle(s.key)}
                        className={`text-left p-2.5 rounded-lg border transition-colors ${style === s.key ? 'border-[#7C3AED] bg-[#7C3AED]/5' : 'border-gray-200 dark:border-white/10 hover:border-gray-300'}`}
                      >
                        <span className="block text-sm font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">{s.label}</span>
                        <span className="block text-[11px] text-[#86868b] dark:text-[#8e8e93]">{s.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-1.5">Expression</label>
                  <div className="flex flex-wrap gap-2">
                    {EXPRESSION_OPTS.map(e => (
                      <button
                        key={e.key}
                        onClick={() => setExpression(e.key)}
                        className={`px-3 py-1.5 rounded-full border text-xs font-medium transition-colors ${expression === e.key ? 'border-[#7C3AED] text-[#7C3AED] bg-[#7C3AED]/5' : 'border-gray-200 dark:border-white/10 text-[#6e6e73] dark:text-[#ebebf0] hover:border-gray-300'}`}
                      >
                        {e.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-1.5">Add your own direction <span className="font-normal text-[#86868b]">(optional)</span></label>
                  <textarea
                    value={customPrompt}
                    onChange={e => setCustomPrompt(e.target.value)}
                    rows={2}
                    maxLength={400}
                    placeholder="e.g. wearing a navy blazer, soft window light, plant in the background"
                    className="input-field text-sm resize-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-1.5">Shape</label>
                  <select value={size} onChange={e => setSize(e.target.value as typeof size)} className="input-field text-sm">
                    {SIZE_OPTS.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
                  </select>
                </div>

                {genError && <p className="text-xs text-[#ff3b30] flex items-center gap-1.5"><AlertCircle size={12} /> {genError}</p>}

                <button
                  onClick={generate}
                  disabled={generating || !faceId || noneLeft}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold text-white bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-50 transition-colors w-full justify-center"
                >
                  {generating ? <><Loader2 size={14} className="animate-spin" /> Generating… (up to ~3 min)</> : <><Camera size={14} /> Generate headshot</>}
                </button>

                <p className="text-[11px] text-center text-[#86868b] dark:text-[#8e8e93] -mt-1">Rendered at high quality: allow <span className="font-medium">1 to 3 minutes</span> per headshot.</p>

                {usage && usage.limit !== null ? (
                  <p className="text-[11px] text-center text-[#86868b] dark:text-[#8e8e93]">
                    {noneLeft ? (
                      <span className="text-[#ff3b30]">You&apos;ve used all {usage.limit} headshots this month. Resets {usage.resetLabel}.</span>
                    ) : (
                      <><span className="font-semibold text-[#1d1d1f] dark:text-[#f5f5f7]">{usage.remaining} of {usage.limit}</span> headshots left this month{usage.resetLabel ? ` · resets ${usage.resetLabel}` : ''}. Each generation creates one shot.</>
                    )}
                  </p>
                ) : (
                  <p className="text-[11px] text-[#86868b] dark:text-[#8e8e93] text-center">Each generation creates one shot. Generate again for variations.</p>
                )}
              </div>

              {/* Results */}
              <div data-tour="booth-shots">
                {shots.length === 0 ? (
                  <div className="card p-8 text-center h-full flex flex-col items-center justify-center">
                    <Camera size={28} className="text-[#86868b] mx-auto mb-3" />
                    <p className="text-sm text-[#6e6e73] dark:text-[#ebebf0]">Your headshots will appear here.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    {shots.map(s => (
                      <div key={s.id} className="card p-2 relative">
                        <button
                          onClick={() => removeShot(s)}
                          aria-label="Delete headshot"
                          title="Delete"
                          className="absolute top-3 right-3 w-7 h-7 rounded-full bg-black/55 hover:bg-[#ff3b30] text-white flex items-center justify-center backdrop-blur-sm transition-colors"
                        >
                          <Trash2 size={13} />
                        </button>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={s.url} alt={`Headshot: ${s.style}`} className="w-full rounded-lg" />
                        {/* Headshots are just for downloading (profiles/socials) —
                            no expression tag or favorite. */}
                        <button
                          onClick={() => downloadShot(s)}
                          className="mt-2 inline-flex items-center justify-center gap-1.5 w-full px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#34c759] text-white hover:opacity-90"
                        >
                          <Download size={12} /> Download
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Add-face modal */}
      {newFaceOpen && isPaid && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4" onClick={() => !uploading && setNewFaceOpen(false)}>
          <div className="bg-white dark:bg-[#1c1c1e] rounded-2xl shadow-2xl max-w-xl w-full p-5 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-1">Add your face</h3>
            <p className="text-xs text-[#6e6e73] dark:text-[#ebebf0] mb-4">
              Upload {MIN_IMAGES} to {MAX_IMAGES} clear photos of yourself. The more the better. No training wait; it&apos;s ready to use the moment you save.
            </p>

            <div className="card p-3 mb-4" style={{ background: 'rgba(0,113,227,0.05)', borderColor: 'rgba(0,113,227,0.2)' }}>
              <p className="text-[11px] font-semibold text-[#7C3AED] mb-1.5">📸 Tips for better results</p>
              <ul className="text-[11px] text-[#6e6e73] dark:text-[#ebebf0] space-y-1">
                <li>• Use clear, front-facing photos with good lighting</li>
                <li>• The face should take up most of the image</li>
                <li>• Avoid group photos: one person per image works best</li>
                <li>• Mix expressions and angles (smiling, neutral, ¾ view)</li>
                <li>• More photos = stronger likeness: aim for 10+ if you can</li>
                <li>• JPG or PNG, at least 512×512 px, max 10 MB each</li>
              </ul>
            </div>

            <div className="mb-4">
              <label className="block text-xs font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-1">Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder='e.g. "Me", "My partner"'
                disabled={uploading}
                className="w-full text-sm px-3 py-1.5 rounded-md bg-white dark:bg-[#0a0a0a] border border-gray-200 dark:border-white/10 text-[#1d1d1f] dark:text-[#f5f5f7] focus:border-[#7C3AED] focus:outline-none"
              />
            </div>

            <div className="mb-4">
              <label className="block text-xs font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-1">
                Images <span className={`font-normal ${files.length < MIN_IMAGES ? 'text-[#ff9500]' : 'text-[#34c759]'}`}>({files.length}/{MAX_IMAGES}: minimum {MIN_IMAGES})</span>
              </label>
              <label className="flex flex-col items-center justify-center gap-1.5 p-4 rounded-lg border-2 border-dashed border-gray-300 dark:border-white/15 text-xs text-[#86868b] hover:border-[#7C3AED] hover:text-[#7C3AED] cursor-pointer transition-colors">
                <Upload size={18} />
                <span>Click to add images (or drop here)</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  className="hidden"
                  disabled={uploading}
                  onChange={(e) => { onPickFiles(e.target.files); e.target.value = '' }}
                />
              </label>
              {files.length > 0 && (
                <div className="grid grid-cols-5 gap-2 mt-3">
                  {files.map((f, i) => (
                    <div key={i} className="relative aspect-square rounded-md overflow-hidden bg-gray-100 dark:bg-[#2c2c2e]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={URL.createObjectURL(f)} alt={f.name} className="w-full h-full object-cover" />
                      <button
                        onClick={() => setFiles(prev => prev.filter((_, idx) => idx !== i))}
                        disabled={uploading}
                        className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 text-white text-xs flex items-center justify-center hover:bg-[#ff3b30]"
                      >
                        <X size={10} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {faceError && <p className="text-xs text-[#ff3b30] mb-3">{faceError}</p>}
            {uploading && uploadProgress && (
              <p className="text-xs text-[#7C3AED] mb-3">Uploading {uploadProgress.done}/{uploadProgress.total}…</p>
            )}

            <div className="flex items-center justify-end gap-2">
              <button onClick={() => setNewFaceOpen(false)} disabled={uploading} className="px-3 py-2 rounded-lg text-xs font-medium text-[#86868b]">Cancel</button>
              <button
                onClick={submitFace}
                disabled={uploading || files.length < MIN_IMAGES || !name.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-50"
              >
                {uploading ? <><Loader2 size={11} className="animate-spin" /> Uploading…</> : <><Sparkles size={11} /> Save face</>}
              </button>
            </div>
          </div>
        </div>
      )}
      <ConfirmHost />
    </>
  )
}
