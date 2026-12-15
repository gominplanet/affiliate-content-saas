/**
 * POST /api/instagram/burn
 *
 * Instagram Burner — takes a user-uploaded video (public URL), burns a styled
 * caption (e.g. "LINK IN BIO") into it via Cloudinary, and optionally researches
 * a product (ASIN or URL) to compose a Reel caption (3 niche hashtags + FTC
 * disclaimer). Returns the burned video URL + the composed caption for the user
 * to review. This route does NOT publish — publishing is a separate, explicit
 * user action via /api/instagram/publish-burned (Meta policy: no auto-posting).
 * Pro-only.
 */
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { normalizeTier, type Tier } from '@/lib/tier'
import { videoEditingOpen, videoEditingOffBody } from '@/lib/video-editing'
import { cloudinaryConfigured, overlayCaptionOnVideo, getLastOverlayError, type OverlayPosition, type CaptionStyle } from '@/services/cloudinary'
import { recordUsage } from '@/lib/ai-usage'
import { burnErrorMessage } from '@/lib/burn-error'
import { ingestConfigured } from '@/lib/youtube-ingest'
import { burnOnRenderServer, storageSaver } from '@/lib/overlay-burn'
import { createAdminClient } from '@/lib/supabase/admin'
import { researchProductContext, composeReelCaption } from '@/lib/ig-burn'
import { metaEnabledForUser } from '@/lib/feature-flags'
import { getCtaSticker, ctaStickerUrl } from '@/lib/cta-stickers'

// A long clip can go to MVP's own render server after Cloudinary turns it
// down, and that re-encode alone can take minutes.
export const maxDuration = 600

const POSITIONS: OverlayPosition[] = ['lower-left', 'upper-left']
const STYLES: CaptionStyle[] = ['white-pill', 'black-pill', 'yellow-pill', 'white-shadow']

export async function POST(request: Request) {
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!(await metaEnabledForUser(supabase, user))) return NextResponse.json({ error: 'Instagram publishing is temporarily unavailable while our Meta integration is under review.' }, { status: 503 })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: intRow } = await supabase
      .from('integrations')
      .select('tier,instagram_user_id,instagram_access_token,instagram_username')
      .eq('user_id', user.id).single()
    const tier = normalizeTier(intRow?.tier) as Tier
    // Making clips is video editing, switched off for members (lib/video-editing).
    if (!videoEditingOpen(tier)) return NextResponse.json(videoEditingOffBody(), { status: 403 })
    if (tier !== 'pro' && tier !== 'admin') {
      return NextResponse.json({
        error: 'Instagram Burner is a Pro feature. Upgrade to Pro to caption and publish your videos.',
        limitReached: true, cap: 'instagram_burner', currentTier: tier,
        upgrade: { tier: 'pro', label: 'Pro', limit: null },
      }, { status: 403 })
    }
    if (!ingestConfigured() && !cloudinaryConfigured()) {
      return NextResponse.json({ error: 'Video captioning is not configured yet. Try again shortly.' }, { status: 503 })
    }

    const body = await request.json() as {
      videoUrl?: string; caption?: string; position?: string; style?: string
      product?: string; productName?: string; stickerId?: string; customStickerUrl?: string
      stickerDurationSec?: number
      placement?: { xPct?: number; yPct?: number }; stickerWidthPct?: number
      /** The clip's length, when the page knows it. */
      durationSec?: number
    }
    // How long the CTA stays on screen: 5 / 10 / 30s, or 0 = the whole video.
    // Clamp to the allowed set so a bad value can't produce a weird transform.
    const ALLOWED_DURATIONS = [0, 5, 10, 30]
    const stickerDurationSec = ALLOWED_DURATIONS.includes(Number(body.stickerDurationSec))
      ? Number(body.stickerDurationSec) : 0
    const videoUrl = (body.videoUrl || '').trim()
    if (!/^https:\/\//i.test(videoUrl)) return NextResponse.json({ error: 'Upload a video first.' }, { status: 400 })
    const overlayText = (body.caption || 'LINK IN BIO').trim().slice(0, 60) || 'LINK IN BIO'
    const position = (POSITIONS.includes(body.position as OverlayPosition) ? body.position : 'lower-left') as OverlayPosition
    const style = (STYLES.includes(body.style as CaptionStyle) ? body.style : 'white-pill') as CaptionStyle
    // Optional CTA sticker. Either a pre-designed PNG from the gallery
    // (stickerId → public/cta-burner/) OR an AI-generated badge the user just
    // made (customStickerUrl, hosted on our Supabase storage). Custom wins.
    const sticker = body.stickerId ? getCtaSticker(body.stickerId.trim()) : undefined
    const customStickerUrl = (body.customStickerUrl || '').trim()
    // Only accept generated badges from our own Supabase storage — never an
    // arbitrary remote URL passed in by the client.
    const customOk = /^https:\/\/[^/]+\.supabase\.(co|in)\//i.test(customStickerUrl)
    const productInput = (body.product || '').trim()
    // Creator-supplied product name — used as the caption source for TikTok Shop
    // links (which we never scrape) and as a fallback when a store URL won't parse.
    const productName = (body.productName || '').trim()

    // Free placement + size from the drag preview (WYSIWYG). Both clamped so a
    // bad client value can't produce a broken transform.
    const px = Number(body.placement?.xPct), py = Number(body.placement?.yPct)
    const placement = Number.isFinite(px) && Number.isFinite(py)
      ? { xPct: Math.min(1, Math.max(0, px)), yPct: Math.min(1, Math.max(0, py)) }
      : undefined
    const cw = Number(body.stickerWidthPct)
    const clientWidthPct = Number.isFinite(cw) && cw >= 0.1 && cw <= 0.95 ? cw : undefined

    // ── 1. Burn the overlay into the video (1080×1920) ────────────────────────
    // A CTA sticker (PNG) takes precedence over the text caption when picked.
    const stickerOverlayUrl = customOk ? customStickerUrl : sticker ? ctaStickerUrl(sticker.file) : null
    const widthPct = clientWidthPct ?? (customOk ? 0.55 : sticker?.widthPct)
    const started = Date.now()
    // MVP'S OWN RENDER SERVER BURNS IT (Seb, 2026-10-28: Cloudinary disabled
    // MVP's account, "just make sure that people can do the burn ... as they
    // used to"). lib/overlay-burn draws the caption in the same look, puts it
    // on the same spot, and makes the same 1080x1920 frame Cloudinary did,
    // with no limit on the clip's length. Cloudinary is only the backup now,
    // for a short clip when the render server cannot be reached.
    const LONG_CLIP_SEC = 120
    const dur = Number(body.durationSec)
    const long = Number.isFinite(dur) && dur > LONG_CLIP_SEC
    let burnedUrl: string | null = null
    let via: 'cloudinary' | 'render-server' = 'render-server'
    let renderReason: string | null = null
    let cloudReason: string | null = null
    if (ingestConfigured()) {
      const out = await burnOnRenderServer(videoUrl, {
        text: overlayText,
        position,
        style,
        stickerUrl: stickerOverlayUrl,
        stickerWidthPct: widthPct,
        placement: stickerOverlayUrl ? placement : null,
        durationSec: stickerDurationSec,
      }, { userId: user.id, save: storageSaver(createAdminClient()), timeoutMs: 420_000 })
      if (out.ok) burnedUrl = out.url
      else renderReason = out.reason === 'render-timeout' ? 'it ran out of time' : out.reason
    }
    if (!burnedUrl && !long && cloudinaryConfigured() && Date.now() - started < 300_000) {
      const burned = await overlayCaptionOnVideo(videoUrl, overlayText, stickerOverlayUrl
        ? { position, placement, stickerUrl: stickerOverlayUrl, stickerWidthPct: widthPct, stickerDurationSec }
        : { position, style, stickerDurationSec })
      burnedUrl = burned?.url ?? null
      if (burnedUrl) via = 'cloudinary'
      else cloudReason = getLastOverlayError()
    }
    if (!burnedUrl) {
      const why = renderReason ? `MVP's render server could not burn it (${renderReason}).` : ''
      return NextResponse.json({
        error: `${why}${why && cloudReason ? ' ' : ''}${cloudReason ? burnErrorMessage(cloudReason) : ''}`.trim()
          || 'Could not burn the overlay. Press "Skip and publish as is" to post it without the overlay, or try again.',
        detail: { renderServer: renderReason, cloudinary: cloudReason },
      }, { status: 500 })
    }
    recordUsage({ userId: user.id, tier, feature: 'instagram_burn', model: via, images: 1 })

    // ── 2. Research the product (if given) + compose the Reel caption ─────────
    // Publishing is intentionally NOT done here. The user reviews the preview +
    // caption, then publishes via an explicit action (/api/instagram/publish-burned).
    const productContext = (productInput || productName)
      ? await researchProductContext(productInput, { userId: user.id, tier }, { productName })
      : ''
    const composedCaption = productContext ? await composeReelCaption(productContext, { userId: user.id, tier }) : null

    return NextResponse.json({
      ok: true,
      url: burnedUrl,
      caption: composedCaption,
      // Said, not hidden: which burner made it.
      via,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[instagram/burn] error:', msg)
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
