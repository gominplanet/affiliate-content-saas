// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// The one-click social fan-out. From one product it generates a format-correct
// MVP Art Director design for each CHOSEN network (Pinterest pin, Instagram
// story, Facebook post), sharing ONE art-director brief so the set looks like
// one campaign and the extra formats cost pennies, then publishes each. The
// per-network tabs stay the place to fine-tune; this is the shortcut.
//
// CHOSEN, not merely connected. It used to post to every connected network, and
// the button said "post to all connected", which was honest about doing the
// wrong thing: connecting an account is a one-off setup act, posting to it is a
// per-post decision, and welding them together meant a creator with three
// accounts linked could not send to two of them without disconnecting the third.
// The tiles are now the control, the picks are remembered, and the button names
// the networks it is about to post to.
'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, User, Package, Rocket, Check, AlertCircle, ExternalLink } from 'lucide-react'
import { productFields, firstProduct, productBoxHint, comparisonNote } from '@/lib/product-list'
import { HeadlineStyleToggle, useHeadlineStyle, headlineStyleValue } from '@/components/thumbnails/HeadlineStyleToggle'
import ThumbTextInput from '@/components/thumbnails/ThumbTextInput'
import { normalizeThumbText } from '@/lib/thumb-text'
import WearProductToggle, { useWearProduct } from '@/components/thumbnails/WearProductToggle'
import ExpressionPicker, { useExpression } from '@/components/thumbnails/ExpressionPicker'

interface FaceModel { id: string; name: string }
type NetKey = 'pinterest' | 'instagram' | 'facebook'

/** Remembered network picks. Same shape as the other design preferences. */
const PICK_KEY = 'mvp_post_to_all_picks'
interface NetState {
  label: string; accent: string; connected: boolean
  status: 'idle' | 'designing' | 'posting' | 'done' | 'error'
  url?: string
  error?: string
  /** Facebook: waiting in the Facebook queue, not posted (lib/facebook-queue). */
  queued?: boolean
  /** The publish route's note: it went out, and the affiliate link or the
   *  Link-in-Bio tile is not what the creator configured.
   *
   *  This was thrown away here. The per-network composers show it; the fan-out
   *  showed a green "posted" and dropped the sentence on the floor, which meant
   *  the one surface designed to post three places at once was the one place a
   *  substituted link could never be noticed. */
  note?: string
}

const NETS: { key: NetKey; label: string; accent: string; format: string; endpoint: string; extra?: Record<string, unknown> }[] = [
  { key: 'pinterest', label: 'Pinterest', accent: '#E60023', format: 'pin', endpoint: '/api/amazon/pin' },
  { key: 'instagram', label: 'Instagram', accent: '#E1306C', format: 'story', endpoint: '/api/amazon/ig', extra: { postType: 'story', ctaLinkInBio: true } },
  { key: 'facebook', label: 'Facebook', accent: '#1877F2', format: 'fb', endpoint: '/api/amazon/fb' },
]

export default function PostToAll({ presetProduct, defaultOpen = false, hideProductInput = false }: {
  presetProduct?: { value: string; nonce: number }
  /** Opened already, for a caller that has picked the product itself (a campaign
   *  card). The collapsed state exists so this does not dominate a page it shares
   *  with three composers; a modal built around it has no such problem. */
  defaultOpen?: boolean
  /** The product is settled by the caller and the field would only invite the
   *  creator to change it to something the surrounding page is not about. */
  hideProductInput?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const [product, setProduct] = useState('')
  const [mode, setMode] = useState<'face' | 'product'>('face')
  const [faces, setFaces] = useState<FaceModel[]>([])
  const [faceId, setFaceId] = useState('')
  const [busy, setBusy] = useState(false)
  const [question, setQuestion] = useHeadlineStyle()
  // The creator's own words for the design (lib/thumb-text), or '' for MVP's.
  const [ownText, setOwnText] = useState('')
  // "Make me wear it". Only reaches the design when the product turns out to be
  // something a person wears; the server works that out from its name, so this
  // being on for a power bank simply does nothing.
  const [wear, setWear] = useWearProduct()
  const [expression, setExpression] = useExpression()
  /** Which networks this post actually goes to.
   *
   *  Connected used to mean "posts". Connecting a network is a one-off setup
   *  act and posting to it is a per-post decision, and running them together
   *  meant a creator who had linked three accounts could not send to two of
   *  them without disconnecting the third. The button even said "post to all
   *  connected", which was honest about doing the wrong thing.
   *
   *  Remembered per browser like the other design controls, because the answer
   *  is usually the same next time. A network that is not connected can never
   *  be selected, so the stored set is intersected with the live one on load. */
  const [picked, setPicked] = useState<Record<NetKey, boolean>>({ pinterest: true, instagram: true, facebook: true })
  const [nets, setNets] = useState<Record<NetKey, NetState>>({
    pinterest: { label: 'Pinterest', accent: '#E60023', connected: false, status: 'idle' },
    instagram: { label: 'Instagram', accent: '#E1306C', connected: false, status: 'idle' },
    facebook: { label: 'Facebook', accent: '#1877F2', connected: false, status: 'idle' },
  })

  useEffect(() => { if (presetProduct?.value) setProduct(presetProduct.value) /* eslint-disable-next-line */ }, [presetProduct?.nonce])

  useEffect(() => {
    (async () => {
      try {
        const d = await fetch('/api/face-models').then(r => r.json()).catch(() => ({}))
        const ready = (d.models || []).filter((m: { status?: string }) => m.status === 'ready').map((m: { id: string; name: string }) => ({ id: m.id, name: m.name }))
        setFaces(ready)
        if (ready.length > 0) setFaceId(ready[0].id); else setMode('product')
      } catch { /* ignore */ }
      try {
        const s = await fetch('/api/amazon/social-status').then(r => r.json())
        setNets(prev => ({
          pinterest: { ...prev.pinterest, connected: !!s?.pinterest?.connected },
          instagram: { ...prev.instagram, connected: !!s?.instagram?.connected },
          facebook: { ...prev.facebook, connected: !!s?.facebook?.connected },
        }))
        // Restore the remembered picks, but only for networks that are actually
        // connected now: a stored "yes" for an account since disconnected must
        // never silently become a target again.
        try {
          const raw = localStorage.getItem(PICK_KEY)
          const stored = raw ? JSON.parse(raw) as Partial<Record<NetKey, boolean>> : null
          setPicked({
            pinterest: !!s?.pinterest?.connected && (stored?.pinterest ?? true),
            instagram: !!s?.instagram?.connected && (stored?.instagram ?? true),
            facebook: !!s?.facebook?.connected && (stored?.facebook ?? true),
          })
        } catch {
          setPicked({
            pinterest: !!s?.pinterest?.connected,
            instagram: !!s?.instagram?.connected,
            facebook: !!s?.facebook?.connected,
          })
        }
      } catch { /* ignore */ }
    })()
  }, [])

  const setNet = (k: NetKey, patch: Partial<NetState>) => setNets(prev => ({ ...prev, [k]: { ...prev[k], ...patch } }))

  const run = useCallback(async () => {
    // The image compares every product pasted; the post links the first.
    const raw = firstProduct(product)
    if (!raw) return
    if (mode === 'face' && !faceId) return
    // Connected AND chosen. Both, every time.
    const connectedNets = NETS.filter(n => nets[n.key].connected && picked[n.key])
    if (connectedNets.length === 0) return
    setBusy(true)
    const isUrl = /^https?:\/\//i.test(raw)
    const isAsin = /^[A-Z0-9]{10}$/i.test(raw)
    const productField = isUrl ? { productUrl: raw } : isAsin ? { asin: raw.toUpperCase() } : { productUrl: raw }
    const designFields = productFields(product)
    const bk = `${(isAsin ? raw.toUpperCase() : raw)}::all::${Date.now()}` // shared brief across all networks

    // Sequential so one shared art-director brief is generated first, then reused
    // (the cache is keyed on briefKey) for the rest — cheaper + consistent.
    for (const n of connectedNets) {
      setNet(n.key, { status: 'designing', url: undefined, error: undefined, note: undefined })
      try {
        const genRes = await fetch('/api/youtube/generate-thumbnail', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(290000),
          body: JSON.stringify({
            videoTitle: 'Product spotlight', textMode: 'graphic', format: n.format, briefKey: bk,
            headlineStyle: headlineStyleValue(question),
      ...(normalizeThumbText(ownText) ? { customHeadline: normalizeThumbText(ownText) } : {}),
            wearProduct: wear && mode === 'face',
            ...(mode === 'face' ? { expression } : {}),
            ...(n.extra || {}), ...designFields, ...(mode === 'product' ? { noHuman: true } : { faceModelId: faceId }),
          }),
        })
        const genData = await genRes.json().catch(() => ({}))
        if (!genRes.ok) throw new Error((genData.error as string) || 'Design failed')
        const imageUrl = (Array.isArray(genData.thumbnailUrls) && genData.thumbnailUrls[0]) || genData.thumbnailUrl
        if (!imageUrl) throw new Error('No design came back')

        const cmpNote = comparisonNote(genData.comparison)
        setNet(n.key, { status: 'posting' })
        const pubRes = await fetch(n.endpoint, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(120000),
          body: JSON.stringify({ imageUrl, ...productField, ...(n.key === 'instagram' ? { postType: 'story' } : {}) }),
        })
        const pubData = await pubRes.json().catch(() => ({}))
        if (!pubRes.ok) throw new Error((pubData.error as string) || 'Post failed')
        setNet(n.key, {
          status: 'done',
          queued: pubData.queued === true,
          url: (pubData.pinUrl || pubData.postUrl) as string | undefined,
          // Carry the sentence through. The routes return it as geniuslinkNote
          // for wire-compatibility, but it covers Passport substitutions and
          // Link-in-Bio tile failures too, and it is a complete sentence.
          // Fewer products in the image than were pasted is said too.
          note: (pubData.geniuslinkNote as string) ? [(pubData.geniuslinkNote as string), cmpNote].filter(Boolean).join(' ') : (cmpNote || undefined),
        })
      } catch (e) {
        setNet(n.key, { status: 'error', error: e instanceof Error ? e.message : 'Failed' })
      }
    }
    setBusy(false)
  }, [product, mode, faceId, nets, question, wear, expression])

  const anyConnected = NETS.some(n => nets[n.key].connected)
  const chosen = NETS.filter(n => nets[n.key].connected && picked[n.key])
  const toggle = (k: NetKey) => {
    if (!nets[k].connected) return
    setPicked(prev => {
      const next = { ...prev, [k]: !prev[k] }
      try { localStorage.setItem(PICK_KEY, JSON.stringify(next)) } catch { /* private window */ }
      return next
    })
  }

  if (!open) {
    return (
      <div className="mb-4">
        <button onClick={() => setOpen(true)}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-dashed border-gray-300 dark:border-white/15 text-sm font-semibold transition hover:bg-gray-50 dark:hover:bg-white/5" style={{ color: 'var(--text)' }}>
          <Rocket size={15} className="text-[color:var(--hub)]" /> Post to your socials at once
        </button>
      </div>
    )
  }

  return (
    <div className="mb-4 rounded-2xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/[0.03] p-5 flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Rocket size={16} className="text-[color:var(--hub)]" />
          <h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>Post to your socials at once</h2>
        </div>
        {!defaultOpen && <button onClick={() => setOpen(false)} className="text-[11px] hover:underline" style={{ color: 'var(--text-soft)' }}>Hide</button>}
      </div>
      <p className="text-[12px]" style={{ color: 'var(--text-soft)' }}>
        One product → a Pinterest pin, an Instagram story (with link-in-bio) and a Facebook post. Facebook reuses the thumbnail or Instagram design you already have for the product, so it costs nothing extra. Tick the networks you want; MVP remembers your choice. Fine-tune any of them in the tabs below instead.
      </p>

      {!hideProductInput && (
        <input value={product} onChange={e => setProduct(e.target.value)} placeholder="https://www.amazon.com/dp/B0…  or  B0D5H9M72G"
          className="w-full px-3 py-2 rounded-lg text-sm border border-[#d2d2d7] dark:border-[#3a3a3c] bg-white dark:bg-[#1c1c1e] text-[#1d1d1f] dark:text-[#f5f5f7] placeholder:text-[#a1a1a6]" />
      )}
      {!hideProductInput && <p className="text-[12px]" style={{ color: 'var(--text-2)' }}>{productBoxHint(product, true)}</p>}
      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => setMode('face')} disabled={faces.length === 0}
          className={`flex items-center justify-center gap-2 px-3 py-2 rounded-xl border text-sm font-medium transition disabled:opacity-40 ${mode === 'face' ? 'border-[color:var(--hub)] text-[color:var(--hub)] bg-[rgb(var(--hub-rgb)/0.05)]' : 'border-gray-200 dark:border-white/10'}`} style={mode !== 'face' ? { color: 'var(--text)' } : undefined}>
          <User size={15} /> With my face
        </button>
        <button onClick={() => setMode('product')}
          className={`flex items-center justify-center gap-2 px-3 py-2 rounded-xl border text-sm font-medium transition ${mode === 'product' ? 'border-[color:var(--hub)] text-[color:var(--hub)] bg-[rgb(var(--hub-rgb)/0.05)]' : 'border-gray-200 dark:border-white/10'}`} style={mode !== 'product' ? { color: 'var(--text)' } : undefined}>
          <Package size={15} /> Product only
        </button>
      </div>
      {mode === 'face' && faces.length > 1 && (
        <select value={faceId} onChange={e => setFaceId(e.target.value)}
          className="px-3 py-2 rounded-lg text-sm border border-[#d2d2d7] dark:border-[#3a3a3c] bg-white dark:bg-[#1c1c1e] text-[#1d1d1f] dark:text-[#f5f5f7]">
          {faces.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      )}

      <ThumbTextInput value={ownText} onChange={setOwnText} disabled={busy} compact label="Your own text on the design" />

      <HeadlineStyleToggle question={question} onChange={setQuestion} disabled={busy} compact />

      {mode === 'face' && (
        <>
          <WearProductToggle wear={wear} onChange={setWear} disabled={busy} />
          <ExpressionPicker value={expression} onChange={setExpression} disabled={busy} />
        </>
      )}

      {/* Per-network status */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {NETS.map(n => {
          const st = nets[n.key]
          const on = st.connected && picked[n.key]
          return (
            <button
              key={n.key}
              type="button"
              onClick={() => toggle(n.key)}
              disabled={!st.connected || busy}
              aria-pressed={on}
              title={!st.connected ? `${n.label} is not connected` : on ? `Don't post to ${n.label}` : `Post to ${n.label}`}
              className={`flex items-center gap-2 rounded-xl border p-2.5 text-left transition ${
                !st.connected ? 'border-gray-100 dark:border-white/5 opacity-50 cursor-not-allowed'
                : on ? 'border-[color:var(--hub)] bg-[rgb(var(--hub-rgb)/0.05)]'
                : 'border-gray-200 dark:border-white/10 opacity-60 hover:opacity-100'}`}>
              <input
                type="checkbox"
                checked={on}
                onChange={() => {}}
                disabled={!st.connected || busy}
                className="h-3.5 w-3.5 flex-shrink-0 accent-[color:var(--hub)] pointer-events-none"
              />
              <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: n.accent }} />
              <span className="text-[13px] font-semibold flex-1" style={{ color: 'var(--text)' }}>{n.label}</span>
              {!st.connected ? <span className="text-[10px]" style={{ color: 'var(--text-soft)' }}>not connected</span>
                : st.status === 'designing' ? <span className="text-[10px] inline-flex items-center gap-1" style={{ color: 'var(--text-soft)' }}><Loader2 size={11} className="animate-spin" /> designing</span>
                : st.status === 'posting' ? <span className="text-[10px] inline-flex items-center gap-1" style={{ color: 'var(--text-soft)' }}><Loader2 size={11} className="animate-spin" /> posting</span>
                : st.status === 'done' && st.queued ? (
                    <a href="/meta" className="text-[11px] font-semibold inline-flex items-center gap-0.5" style={{ color: '#1877F2' }} title="Waiting in your Facebook queue: send it Group first from Meta Hub">in your Facebook queue</a>
                  )
                : st.status === 'done' ? (
                    // Amber when there is a note: it went out, and something
                    // about it is not what they set up. A green tick over a
                    // substituted affiliate link is how that stays unnoticed.
                    st.url
                      ? <a href={st.url} target="_blank" rel="noreferrer" className="text-[11px] font-semibold inline-flex items-center gap-0.5" style={{ color: st.note ? '#ff9500' : '#34c759' }}>{st.note ? <AlertCircle size={12} /> : <Check size={12} />} posted <ExternalLink size={11} /></a>
                      : <span className="text-[11px] font-semibold inline-flex items-center gap-0.5" style={{ color: st.note ? '#ff9500' : '#34c759' }}>{st.note ? <AlertCircle size={12} /> : <Check size={12} />} posted</span>
                  )
                : st.status === 'error' ? <span className="text-[10px] text-[#b91c1c] dark:text-[#f87171] inline-flex items-center gap-1"><AlertCircle size={11} /> failed</span>
                : on ? <span className="text-[10px] text-[#34c759]">will post</span>
                : <span className="text-[10px]" style={{ color: 'var(--text-soft)' }}>skipped</span>}
            </button>
          )
        })}
      </div>

      {/* NAME THE NETWORKS. "Post to all connected" was a promise about the
          creator's account rather than about this post, so the button could not
          be read as a description of what the click does. */}
      <button onClick={run} disabled={busy || !product.trim() || chosen.length === 0}
        className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-white font-semibold text-sm transition disabled:opacity-60" style={{ backgroundColor: 'var(--hub)' }}>
        {busy
          ? <><Loader2 size={16} className="animate-spin" /> Designing + posting…</>
          : <><Rocket size={16} /> {chosen.length === 0 ? 'Pick a network above' : `Generate & post to ${chosen.map(n => n.label).join(' + ')}`}</>}
      </button>
      {/* WHAT HAPPENED, in words, under the tiles.
          The tile only has room for one word, and "failed" used to carry its
          reason in a title attribute — which does not exist on a phone, where
          most of this traffic is. A creator saw the word failed and had no way,
          ever, to find out why. Same for a note: the fan-out was the one
          surface that could publish three posts with a substituted link and
          say nothing at all about it. */}
      {NETS.some(n => nets[n.key].error || nets[n.key].note) && (
        <div className="flex flex-col gap-1.5">
          {NETS.map(n => {
            const st = nets[n.key]
            const msg = st.error || st.note
            if (!msg) return null
            return (
              <p key={n.key} className="flex items-start gap-1.5 text-[12px] leading-relaxed"
                style={{ color: st.error ? '#b91c1c' : 'var(--text)' }}>
                <AlertCircle size={13} className="mt-0.5 flex-shrink-0" style={{ color: st.error ? '#b91c1c' : '#ff9500' }} />
                <span><strong>{st.label}:</strong> {msg}</span>
              </p>
            )
          })}
        </div>
      )}

      {!anyConnected
        ? <p className="text-[12px]" style={{ color: 'var(--text-soft)' }}>Connect at least one network above first.</p>
        : chosen.length === 0
          ? <p className="text-[12px]" style={{ color: 'var(--text-soft)' }}>Every network is unticked, so this would post nowhere. Tick the ones you want.</p>
          : null}
    </div>
  )
}
