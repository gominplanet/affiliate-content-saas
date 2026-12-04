// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Amazon Influencer → Thumbnail Generator. Paste an Amazon product link (or an
// ASIN), pick who's in it (a trained face, or product-only), and MVP Art
// Director designs a full 1280×720 thumbnail. No YouTube video required — the
// product link IS the source. Calls POST /api/youtube/generate-thumbnail.
'use client'

import { useCallback, useEffect, useState } from 'react'
import MadeBefore from '@/components/product/MadeBefore'
import { normalizeAsinInput } from '@/lib/asin'
import Link from 'next/link'
import { Sparkles, Loader2, User, Package, AlertCircle, Wand2 } from 'lucide-react'
import DownloadDesign from '@/components/amazon/DownloadDesign'
import PageExplainer from '@/components/amazon/PageExplainer'
import { HeadlineStyleToggle, useHeadlineStyle, headlineStyleValue } from '@/components/thumbnails/HeadlineStyleToggle'
import ThumbTextInput from '@/components/thumbnails/ThumbTextInput'
import { normalizeThumbText, thumbTextProblem } from '@/lib/thumb-text'
import WearProductToggle, { useWearProduct } from '@/components/thumbnails/WearProductToggle'
import ExpressionPicker, { useExpression } from '@/components/thumbnails/ExpressionPicker'
import FramingPicker, { useFraming } from '@/components/thumbnails/FramingPicker'
import { productFields, readProductList, comparisonNote } from '@/lib/product-list'
import PageHero from '@/components/layout/PageHero'
import { useLook } from '@/components/layout/shell-nav-context'

interface FaceModel { id: string; name: string; outfit_pref?: string | null }

export default function AmazonThumbnailsPage() {
  const [product, setProduct] = useState('')
  const [headline, setHeadline] = useState('')
  /** What the creator thinks of it, in their words: the headline is written from this. */
  const [take, setTake] = useState('')
  const [mode, setMode] = useState<'face' | 'product'>('face')
  // The new look (lib/look): the shared header card, and teal for what you
  // press in place of the Amazon pages' amber.
  const teal = useLook() === 'teal'
  const picked = teal ? 'border-[color:var(--accent)] bg-[rgb(var(--brand-rgb)/0.10)] text-[color:var(--accent-text)]' : 'border-[color:var(--hub)] bg-[rgb(var(--hub-rgb)/0.10)] text-[color:var(--hub)]'
  const [faces, setFaces] = useState<FaceModel[]>([])
  const [faceId, setFaceId] = useState<string>('')
  const [outfit, setOutfit] = useState('')
  const [loadingFaces, setLoadingFaces] = useState(true)

  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState<string | null>(null)
  /** The render, plus WHAT WENT IN to make it. A wrong-coloured garment is
   *  either the wrong source photo or a bad prompt, and you cannot tell which
   *  from the output alone. */
  const [result, setResult] = useState<{
    url: string; hook: string
    /** The hook is the creator's own words, not MVP's. */
    ownText?: boolean
    /** Several products pasted: how many made it in, said when not all. */
    cmpShown?: number; cmpNote?: string | null
    sourceTitle?: string | null; sourceImage?: string | null
    expressionUsed?: string; wearApplied?: boolean; expressionViaPortrait?: boolean
    garmentMatch?: boolean | null; garmentNote?: string | null; garmentRetried?: boolean
    garmentChecked?: boolean
    productMatch?: boolean | null; productMatchNote?: string | null
    productChecked?: boolean; productRefFound?: boolean; productRefSource?: string | null
    expressionVerified?: boolean | null; expressionRetried?: boolean
    refsHeadOnly?: boolean; headCropNote?: string | null
    framingUsed?: 'bust' | 'full'; framingNote?: string | null
    /** Set when this is a thumbnail MVP already made, reused rather than rendered. */
    reused?: string
  } | null>(null)
  const [question, setQuestion] = useHeadlineStyle()
  const [wear, setWear] = useWearProduct()
  const [expression, setExpression] = useExpression()
  const { framing, setFraming, build, setBuild, height, setHeight } = useFraming()

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/face-models')
        const data = await res.json().catch(() => ({}))
        const ready = (data.models || [])
          .filter((m: { status?: string }) => m.status === 'ready')
          .map((m: { id: string; name: string; outfit_pref?: string | null }) => ({ id: m.id, name: m.name, outfit_pref: m.outfit_pref ?? null }))
        setFaces(ready)
        if (ready.length > 0) { setFaceId(ready[0].id); setOutfit(ready[0].outfit_pref || '') }
        else setMode('product')
      } catch { /* leave empty */ }
      finally { setLoadingFaces(false) }
    })()
  }, [])

  // Prefill the product from ?asin= — lets Brainstorm's "Make the thumbnail"
  // land here ready to generate for that exact product.
  useEffect(() => {
    try {
      const asin = new URLSearchParams(window.location.search).get('asin')
      if (asin && /^[A-Z0-9]{10}$/i.test(asin)) setProduct(asin.toUpperCase())
    } catch { /* no query param */ }
  }, [])

  // The outfit field is the face's saved wardrobe. Persist any edit to the face
  // before generating, so the render (which reads the saved value) uses it and the
  // choice sticks for next time. Best-effort — never blocks generation.
  const saveOutfitIfDirty = useCallback(async () => {
    if (mode !== 'face' || !faceId) return
    const face = faces.find(f => f.id === faceId)
    const next = outfit.trim()
    if (!face || next === (face.outfit_pref || '')) return
    try {
      await fetch(`/api/face-models/${faceId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outfitPref: next }),
      })
      setFaces(prev => prev.map(f => f.id === faceId ? { ...f, outfit_pref: next || null } : f))
    } catch { /* best-effort */ }
  }, [mode, faceId, faces, outfit])

  const generate = useCallback(async () => {
    const raw = product.trim()
    if (!raw) { setError('Paste an Amazon product link or ASIN first.'); return }
    if (mode === 'face' && !faceId) { setError('Pick a face, or switch to Product only.'); return }
    { const why = thumbTextProblem(headline); if (why) { setError(why); return } }

    setBusy(true); setError(null); setResult(null); setStatus('Designing your thumbnail…')
    await saveOutfitIfDirty()

    // Two to four products pasted: one image that compares them.
    const body: Record<string, unknown> = {
      videoTitle: headline.trim() || 'Product spotlight',
      textMode: 'graphic',
      // Filed under this page in the product's image memory.
      memorySurface: 'Thumbnail Generator',
      ...productFields(raw),
      ...(mode === 'product' ? { noHuman: true } : { faceModelId: faceId }),
      ...(normalizeThumbText(headline) ? { customHeadline: normalizeThumbText(headline) } : {}),
      // YOUR TAKE (Seb, 2026-11-03: "we need it to be based on the product and
      // the review"). The creator's own words, the strongest grounding the
      // headline writer has; the server uses 20 characters or more.
      ...(take.trim().length >= 20 ? { sourceText: take.trim().slice(0, 2000) } : {}),
      headlineStyle: headlineStyleValue(question),
      // Apparel goes ON the person. Meaningless without a face, and the server
      // ignores it for a product nobody wears.
      wearProduct: wear && mode === 'face',
      ...(mode === 'face' ? { expression, framing, bodyBuild: build, bodyHeight: height } : {}),
    }

    try {
      const res = await fetch('/api/youtube/generate-thumbnail', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(290000),
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        // Surface the ACTUAL engine reason so a persistent failure is diagnosable
        // rather than a generic "snag".
        const why = typeof data.gfxFallbackReason === 'string' ? data.gfxFallbackReason.slice(0, 220) : ''
        const base = (data.message as string) || (data.error as string) || 'Generation failed. Try again.'
        throw new Error(why && !base.includes(why) ? `${base} (${why})` : base)
      }
      const url = (Array.isArray(data.thumbnailUrls) && data.thumbnailUrls[0]) || data.thumbnailUrl
      if (!url) throw new Error('No thumbnail came back. Try again.')
      const cmp = data.comparison as { asked?: number; shown?: number } | null | undefined
      setResult({
        url, hook: (data.overlayHook as string) || '', ownText: typeof data.ownText === 'string' && !!data.ownText,
        cmpShown: cmp?.shown, cmpNote: comparisonNote(cmp),
        sourceTitle: (data.sourceProductTitle as string | null) ?? null,
        sourceImage: (data.sourceProductImageUrl as string | null) ?? null,
        expressionUsed: (data.expressionUsed as string) || 'auto',
        expressionViaPortrait: !!data.expressionViaPortrait,
        garmentMatch: (data.garmentMatch as boolean | null) ?? null,
        garmentNote: (data.garmentNote as string | null) ?? null,
        garmentRetried: !!data.garmentRetried,
        garmentChecked: !!data.garmentChecked,
        productMatch: (data.productMatch as boolean | null) ?? null,
        productMatchNote: (data.productMatchNote as string | null) ?? null,
        productChecked: !!data.productChecked,
        productRefFound: !!data.productRefFound,
        productRefSource: (data.productRefSource as string | null) ?? null,
        expressionVerified: (data.expressionVerified as boolean | null) ?? null,
        expressionRetried: !!data.expressionRetried,
        wearApplied: !!data.wearApplied,
        refsHeadOnly: !!data.refsHeadOnly,
        headCropNote: (data.headCropNote as string | null) ?? null,
        framingUsed: (data.framingUsed as 'bust' | 'full') ?? 'bust',
        framingNote: (data.framingNote as string | null) ?? null,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Generation failed. Try again.')
    } finally {
      setBusy(false); setStatus('')
    }
    // framing/build/height belong here for the reason expression did: a missing
    // dep meant the card reported one expression while the picker showed
    // another, and several test rounds were spent measuring the wrong thing.
  }, [product, headline, mode, faceId, question, wear, expression, framing, build, height, saveOutfitIfDirty])

  return (
    <div className={teal ? 'max-w-5xl mx-auto' : 'max-w-3xl mx-auto'}>
      {teal ? (
        <PageHero title="MVP Art Director" subtitle="Paste an Amazon product link or ASIN. The Art Director finds the real product and designs a scroll-stopping 1280×720 thumbnail, with you in it or product only." />
      ) : (
        <header className="mb-7">
          <div className="flex items-center gap-2 mb-3">
            <Sparkles size={14} className="text-[color:var(--hub)]" />
            <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-soft)' }}>
              Make videos · Thumbnails
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight mb-2" style={{ color: 'var(--text)' }}>
            MVP Art Director
          </h1>
          <p className="text-sm max-w-2xl" style={{ color: 'var(--text-soft)' }}>
            Paste an Amazon product link or ASIN. The Art Director resolves the real product and designs a scroll-stopping 1280×720 thumbnail, with you in it or product-only.
          </p>
        </header>
      )}

      <PageExplainer
        heading="Turn any product into a click-worthy thumbnail"
        intro="A thumbnail is the cover image that makes shoppers stop and click, on your storefront video reviews, your idea lists, and every social post. MVP designs a professional one from just the product link. No video, no Canva, no design skills."
        steps={[
          { title: 'Paste a product', body: 'Copy any Amazon product link (or its 10-character ASIN) and paste it in. That is your source, no video needed.' },
          { title: 'Choose who’s in it', body: 'Star your own face in the design, or pick “Product only.” Add your face once under Face Models and it is reused every time.' },
          { title: 'Add a headline (optional)', body: 'Type a punchy line like “WORTH IT?!”, or leave it blank and the Art Director writes one that fits the product.' },
          { title: 'Generate & use it', body: 'MVP designs the full 1280×720 thumbnail in seconds. Download it, or send it to Social designs to post everywhere.' },
        ]}
        footnote={<>Want your face in designs? Set it up once under <Link href="/photobooth" className="font-semibold" style={{ color: 'var(--hub)' }}>Face models</Link>. Ready to post? Head to <Link href="/amazon/social" className="font-semibold" style={{ color: 'var(--hub)' }}>Social designs</Link>.</>}
      />

      <div className="rounded-2xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/[0.03] p-5 flex flex-col gap-5">
        {/* Product input */}
        <label data-tour="at-product" className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold" style={{ color: 'var(--text)' }}>Amazon product link or ASIN</span>
          <input
            value={product}
            onChange={e => setProduct(e.target.value)}
            placeholder="https://www.amazon.com/dp/B0…  or  B0D5H9M72G  or a geni.us link"
            className="w-full px-3 py-2 rounded-lg text-sm border border-[#d2d2d7] dark:border-[#3a3a3c] bg-white dark:bg-[#1c1c1e] text-[#1d1d1f] dark:text-[#f5f5f7] placeholder:text-[#a1a1a6]"
          />
          <span className="text-[11.5px]" style={{ color: 'var(--text-2)' }}>
            {readProductList(product).length >= 2
              ? `${readProductList(product).length} products: MVP designs one thumbnail that compares them side by side.`
              : 'Comparing products? Paste 2 to 4 ASINs or links, separated by commas or spaces, and the thumbnail shows all of them.'}
          </span>
        </label>

        {/* A thumbnail MVP already made for this product: reuse it for free
            instead of designing it again (lib/made-before). */}
        {/* Several products: a single product's old thumbnail is not a
            comparison, so nothing is offered for reuse. */}
        {readProductList(product).length < 2 && (
        <div className="empty:hidden">
            <MadeBefore asin={normalizeAsinInput(product)} only={['thumbnail', 'liftoff', 'instagram']}
              heading="MVP already made thumbnails for this product. Reuse one for free, or design a new one below."
              onUseImage={(url, it) => {
                setError(null)
                setResult({ url, hook: '', reused: it.label })
                setTimeout(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }), 60)
              }} />
          </div>
        )}

        {/* Mode toggle */}
        <div data-tour="at-who" className="flex flex-col gap-2">
          <span className="text-xs font-semibold" style={{ color: 'var(--text)' }}>Who&apos;s in the thumbnail?</span>
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => setMode('face')}
              disabled={faces.length === 0}
              className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-sm font-medium transition disabled:opacity-40 ${mode === 'face' ? picked : 'border-gray-200 dark:border-white/10 text-[#1d1d1f] dark:text-[#f5f5f7]'}`}
            >
              <User size={15} /> With my face
            </button>
            <button
              onClick={() => setMode('product')}
              className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-sm font-medium transition ${mode === 'product' ? picked : 'border-gray-200 dark:border-white/10 text-[#1d1d1f] dark:text-[#f5f5f7]'}`}
            >
              <Package size={15} /> Product only
            </button>
          </div>

          {mode === 'face' && (
            loadingFaces ? (
              <p className="text-xs" style={{ color: 'var(--text-soft)' }}>Loading your faces…</p>
            ) : faces.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--text-soft)' }}>
                No face yet. <Link href="/photobooth" className="text-[color:var(--hub)] font-semibold hover:underline">Upload your selfies</Link> to put yourself in the thumbnail, or use Product only.
              </p>
            ) : (
              <div className="flex flex-col gap-2.5">
                <select
                  value={faceId}
                  onChange={e => {
                    const id = e.target.value
                    setFaceId(id)
                    // Load the picked face's saved wardrobe into the field.
                    setOutfit(faces.find(f => f.id === id)?.outfit_pref || '')
                  }}
                  className="px-3 py-2 rounded-lg text-sm border border-[#d2d2d7] dark:border-[#3a3a3c] bg-white dark:bg-[#1c1c1e] text-[#1d1d1f] dark:text-[#f5f5f7]"
                >
                  {faces.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>

                {/* Wardrobe — pins the outfit so you always appear the same way.
                    Saved to this face and reused everywhere. */}
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold" style={{ color: 'var(--text)' }}>Outfit <span className="font-normal" style={{ color: 'var(--text-soft)' }}>(optional, keeps you in the same clothing)</span></span>
                  <input
                    value={outfit}
                    onChange={e => setOutfit(e.target.value)}
                    onBlur={() => { void saveOutfitIfDirty() }}
                    placeholder="e.g. a white lab coat"
                    maxLength={120}
                    className="px-3 py-2 rounded-lg text-sm border border-[#d2d2d7] dark:border-[#3a3a3c] bg-white dark:bg-[#1c1c1e] text-[#1d1d1f] dark:text-[#f5f5f7] outline-none focus:border-[color:var(--hub)]"
                  />
                  <span className="text-[11px]" style={{ color: 'var(--text-soft)' }}>
                    Leave blank to let the Art Director vary it. Saved to this face for next time.
                  </span>
                </label>
              </div>
            )
          )}
        </div>

        {/* Your own thumbnail text: the same box and rules as every other
            thumbnail surface (lib/thumb-text). */}
        <ThumbTextInput value={headline} onChange={setHeadline} disabled={busy} />

        {/* YOUR TAKE: what MVP writes the headline from, when it writes it. */}
        {!headline.trim() && (
          <label data-tour="at-take" className="flex flex-col gap-1.5">
            <span className="flex items-center gap-1.5 font-semibold uppercase tracking-[0.08em] text-[11px]" style={{ color: 'var(--text-2, #6e6e73)' }}>
              Your take on it <span className="font-normal normal-case tracking-normal">(optional)</span>
            </span>
            <textarea value={take} onChange={(e) => setTake(e.target.value.slice(0, 2000))} disabled={busy} rows={2}
              placeholder="What you think of it, in a sentence or two. e.g. Took 20 minutes to build and finally cleared my garage floor."
              className="w-full rounded-lg border bg-transparent px-3 py-2 text-[13px] focus:outline-none focus:border-[#7C3AED] disabled:opacity-50"
              style={{ borderColor: 'var(--border, rgba(0,0,0,0.12))', color: 'var(--text, #1d1d1f)' }} />
            <span className="text-[11px]" style={{ color: 'var(--text-soft)' }}>
              {take.trim().length > 0 && take.trim().length < 20 ? 'A few more words, so MVP has something to go on.' : 'MVP writes the headline from your words and this product, never a line that would fit any product.'}
            </span>
          </label>
        )}

        {/* Headline style — Polished (default) vs Question hook (curiosity
            question + matching face). Only meaningful when the Art Director
            writes the headline (no custom headline typed above). */}
        {!headline.trim() && (
          <HeadlineStyleToggle question={question} onChange={setQuestion} disabled={busy} />
        )}

        {/* Apparel goes ON the person. Independent of the headline style, which
            is why it sits outside that block. */}
        {mode === 'face' && (
          <>
            <WearProductToggle wear={wear} onChange={setWear} disabled={busy} />
            <ExpressionPicker value={expression} onChange={setExpression} disabled={busy} />
            {/* autoIsFull comes from the last render rather than a guess: the
                page knows the ASIN, not the product's category, so the honest
                answer before the first generation is the historic default. */}
            <FramingPicker
              framing={framing} onFraming={setFraming}
              build={build} onBuild={setBuild}
              height={height} onHeight={setHeight}
              autoIsFull={result?.framingUsed === 'full'}
              disabled={busy}
            />
          </>
        )}

        <button
          data-tour="at-generate"
          onClick={generate}
          disabled={busy}
          className={teal
            ? 'flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-[color:var(--accent)] hover:bg-[rgb(var(--brand-strong-rgb))] text-white font-extrabold text-[15px] transition disabled:opacity-60'
            : 'flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[color:var(--hub)] hover:bg-[color:var(--hub-strong)] text-white font-semibold text-sm transition disabled:opacity-60'}
        >
          {busy ? <><Loader2 size={16} className="animate-spin" /> {status || 'Working…'}</> : <><Wand2 size={16} /> Generate thumbnail</>}
        </button>

        {error && (
          <div className="flex items-start gap-2 text-[13px] text-[#b91c1c] dark:text-[#f87171]">
            <AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> <span>{error}</span>
          </div>
        )}
      </div>

      {result && (
        <div data-tour="at-result" className="mt-6 rounded-2xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/[0.03] p-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={result.url} alt="Generated thumbnail" className="w-full rounded-xl border border-gray-200 dark:border-white/10" />
          <div className="flex flex-wrap items-center gap-3 mt-3">
            {/* Was an <a download> pointing straight at fal's CDN. The HTML
                download attribute is IGNORED cross-origin, so this has never
                saved a file on desktop: it opened a tab. The image is fetched
                and saved from a blob now, and says so when it cannot. */}
            <DownloadDesign url={result.url} filename="mvp-thumbnail.jpg" />
            {result.hook && <span className="text-xs px-2 py-1 rounded-full bg-[rgb(var(--hub-rgb)/0.10)] text-[color:var(--hub)] font-medium">{result.ownText ? 'Your text: ' : 'MVP wrote: '}{result.hook}</span>}
            {result.reused && <span className="text-xs text-[#86868b]">Reused, nothing new was made: {result.reused}</span>}
            {!result.cmpNote && (result.cmpShown ?? 0) >= 2 && <span className="text-xs text-[#16a34a] font-medium">All {result.cmpShown} products are in it</span>}
          </div>
          {result.cmpNote && <p className="mt-2 text-xs text-[color:var(--hub)]">{result.cmpNote}</p>}

          {/* WHAT WENT IN. If the garment in the render is not the garment on
              this card, MVP was handed the wrong product photo and no amount of
              prompt wording will fix it. Check the ASIN, not the design.
              Amazon lists each colour of a shirt as its own ASIN, so a variant
              is the single easiest thing to get wrong. */}
          {(result.sourceImage || result.sourceTitle) && (
            <div className="mt-4 pt-3 border-t border-gray-200 dark:border-white/10">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#86868b] mb-2">What MVP used</p>
              <div className="flex items-start gap-3">
                {result.sourceImage && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={result.sourceImage} alt="Product reference MVP used"
                    className="w-16 h-16 object-contain rounded-lg border border-gray-200 dark:border-white/10 bg-white flex-shrink-0" />
                )}
                <div className="min-w-0">
                  {result.sourceTitle && (
                    <p className="text-[12px] text-[#1d1d1f] dark:text-[#f5f5f7] leading-snug">{result.sourceTitle}</p>
                  )}
                  <p className="text-[11px] text-[#86868b] mt-1">
                    Expression: {result.expressionUsed === 'auto' ? 'Auto' : result.expressionUsed}
                    {result.expressionViaPortrait ? ' (posed reference)' : result.expressionUsed !== 'auto' ? ' (prompt only)' : ''}
                    {result.expressionVerified === true ? ' ✓' : result.expressionVerified === false ? '. The face did not come out as asked' : ''}
                    {result.expressionRetried ? ' (took a second attempt)' : ''}
                    {result.wearApplied ? ' · worn on you' : ''}
                  </p>
                  {/* ── IS IT THE RIGHT PRODUCT ────────────────────────────
                      The thumbnail was the only generated-image surface with no
                      such check, which made it the one place a wrong product
                      could ship unremarked. Three states, never two, because a
                      blank verdict reading like a pass is how that happens. */}
                  {result.productRefFound === false ? (
                    <p className="text-[11px] mt-0.5 leading-relaxed" style={{ color: '#b45309' }}>
                      No product photo was found for this video, so the product in this image is
                      invented from the title. Paste the product link and generate again.
                    </p>
                  ) : result.productMatch === false ? (
                    <p className="text-[11px] mt-0.5 leading-relaxed" style={{ color: '#b45309' }}>
                      This may not be your product
                      {result.productMatchNote ? `: ${result.productMatchNote}` : '.'} Generate again,
                      or use it if it is close enough.
                    </p>
                  ) : result.productMatch === true ? (
                    <p className="text-[11px] text-[#1f7a4d] mt-0.5">
                      Product checked against the real photo.
                    </p>
                  ) : result.productRefFound ? (
                    /* Nobody looked. Said, because silence here reads as a pass
                       and this is the check that catches the wrong product. */
                    <p className="text-[11px] text-[#86868b] mt-0.5">
                      {result.productMatchNote || 'The product could not be checked this time'}, so
                      compare it against the photo yourself.
                    </p>
                  ) : null}
                  {/* The garment judge's verdict, when one ran. A creator should
                      not have to compare a render against a product page pixel by
                      pixel to find out MVP already knew. */}
                  {result.garmentMatch === false ? (
                    <p className="text-[11px] mt-0.5 leading-relaxed" style={{ color: '#b45309' }}>
                      The garment still does not match the product{result.garmentRetried ? ', after a second attempt' : ''}
                      {result.garmentNote ? `: ${result.garmentNote}` : '.'} Generate again, or use it if it is close enough.
                    </p>
                  ) : result.garmentMatch === true ? (
                    <p className="text-[11px] text-[#1f7a4d] mt-0.5">
                      Garment checked against the product photo{result.garmentRetried ? ' (took a second attempt)' : ''}.
                    </p>
                  ) : result.wearApplied ? (
                    /* A blank line here used to look exactly like a passed
                       check. It is not: it means nobody looked. */
                    <p className="text-[11px] text-[#86868b] mt-0.5">
                      The garment could not be checked this time, so compare it against the photo yourself.
                    </p>
                  ) : null}
                  {/* Whether the creator's own clothes were cropped out of the
                      reference photos. When they were not, a render in the wrong
                      shirt is very likely and this is the reason why, so it says
                      so before the creator goes looking for a different cause. */}
                  {result.wearApplied && result.headCropNote && (
                    <p className="text-[11px] mt-0.5 leading-relaxed"
                      style={{ color: result.refsHeadOnly ? '#86868b' : '#b45309' }}>
                      {result.refsHeadOnly
                        ? 'Your reference photos were cropped to head and neck, so only the product photo decides the clothing.'
                        : `Heads up: ${result.headCropNote}.`}
                    </p>
                  )}
                  {/* A generated body must never pass for a photographed one. */}
                  {result.framingNote && (
                    <p className="text-[11px] text-[#86868b] mt-0.5 leading-relaxed">{result.framingNote}</p>
                  )}
                  <p className="text-[11px] text-[#86868b] mt-0.5">
                    If this is not the product you meant, the ASIN is the wrong colour or variant.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
