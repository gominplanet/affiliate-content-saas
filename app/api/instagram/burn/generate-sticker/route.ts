/**
 * POST /api/instagram/burn/generate-sticker
 *
 * Turn a short typed tag (e.g. "BUY BEFORE IT'S GONE") into a transparent CTA
 * badge PNG, styled like the hand-designed burner0X boxes, ready to burn onto a
 * vertical video. Pro-only.
 *
 *   1. Nano Banana Pro (Gemini 3 Pro Image) renders the badge from the tag,
 *      conditioned on a few of our example badges so the look matches — on a
 *      plain solid background, exact spelling.
 *   2. fal rembg strips the background → clean transparent PNG (segmentation,
 *      so the white inside the badge is preserved).
 *   3. Upload to Supabase storage → public URL the burner uses as a sticker.
 *
 * Input:  { tag: string }
 * Output: { ok: true, stickerUrl } | { error }
 */
import { createAdminClient } from '@/lib/supabase/admin'
import { NextResponse } from 'next/server'
import sharp from 'sharp'
import { createServerClient } from '@/lib/supabase/server'
import { fal } from '@fal-ai/client'
import { normalizeTier, type Tier } from '@/lib/tier'
import { spendGate } from '@/lib/ai-spend'
import { recordUsage } from '@/lib/ai-usage'
import { checkUsageCap, PRIMARY_FEATURE } from '@/lib/usage-cap'
import { allowanceOwnerOf } from '@/lib/billing-owner'
import {
  composeWithGptImage, composeWithNanoBananaPro, rehostAll, removeBackground,
  GPT_IMAGE_COMPOSE_COST_MODEL, NANO_BANANA_PRO_COST_MODEL,
} from '@/lib/thumbnail-generators'
import {
  ctaStickerUrl, platformBadges,
  type CtaDestination, type CtaMode,
} from '@/lib/cta-stickers'
import { fetchWithTimeout } from '@/lib/fetch-timeout'

export const maxDuration = 120

/**
 * Safety-net transparency: flood-fill the near-white background (connected to
 * the image border) to alpha 0. Used ONLY when fal rembg fails — the badge is
 * generated on a plain white background, so without this we'd save an OPAQUE
 * box that shows as a white rectangle burned onto the video. Interior whites
 * (text, highlights) are NOT connected to the border, so they're preserved.
 */
async function whiteBgToTransparent(buf: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const { width: w, height: h, channels: c } = info
  const N = w * h
  const near = (i: number, t: number) => data[i] >= t && data[i + 1] >= t && data[i + 2] >= t
  const visited = new Uint8Array(N)
  const stack: number[] = []
  const seed = (x: number, y: number) => { const p = y * w + x; if (!visited[p] && near(p * c, 230)) { visited[p] = 1; stack.push(p) } }
  for (let x = 0; x < w; x++) { seed(x, 0); seed(x, h - 1) }
  for (let y = 0; y < h; y++) { seed(0, y); seed(w - 1, y) }
  while (stack.length) {
    const p = stack.pop() as number
    data[p * c + (c - 1)] = 0
    const x = p % w, y = (p - x) / w
    if (x > 0) seed(x - 1, y); if (x < w - 1) seed(x + 1, y)
    if (y > 0) seed(x, y - 1); if (y < h - 1) seed(x, y + 1)
  }
  return await sharp(data, { raw: { width: w, height: h, channels: c } }).png().toBuffer()
}

// Fallback style refs (used only if a destination+mode has no finalized badge).
const FALLBACK_REF_FILES = ['burner07.png', 'burner08.png', 'burner013.png']
// Monthly cap on AI CTA-box generation (the only paid step in the burner —
// ~$0.13/box on Nano Banana Pro). Pro gets this many designs per billing
// period; admin is unlimited. One number to tune.
const CTA_BOX_MONTHLY_CAP = 50

// ── Destination × mode badge styles ──────────────────────────────────────────
// The badge is built for WHERE the clip is going and HOW the viewer buys:
//   shop → the platform's in-app shop (TikTok orange cart / IG product tag);
//          a big DOWNWARD arrow points at that on-screen buy button.
//   bio  → no in-app shop; a "LINK IN BIO" message + link icon sends them to
//          the profile link.
// Each combo is conditioned on the matching finalized platform badge(s) so the
// AI output looks like the genuine platform shop UI, not generic comic art.
type BadgeStyle = { defaultTag: string; style: string }
const BADGE_STYLES: Record<`${CtaDestination}-${CtaMode}`, BadgeStyle> = {
  'tiktok-shop': {
    defaultTag: 'SHOP NOW',
    style: `Style: a premium TikTok Shop badge — a glossy 3D neon pill/pennant with TikTok's signature cyan-and-magenta glow on a deep glossy black body, the TikTok music-note logo, bold chrome / gradient display lettering, and a BIG bold DOWNWARD-pointing arrow (bright yellow or white) that clearly points DOWN toward the on-screen TikTok orange shopping cart. High energy, "buy it now".`,
  },
  'tiktok-bio': {
    defaultTag: 'LINK IN BIO',
    style: `Style: a premium TikTok "link in bio" badge — a glossy 3D neon pill with TikTok's cyan-and-magenta glow on glossy black, the TikTok music-note logo, bold display lettering, and a small link / chain icon. It tells the viewer to tap the profile link; include an arrow curving UP toward the bio (NOT a downward shop arrow).`,
  },
  'instagram-shop': {
    defaultTag: 'SHOP NOW',
    style: `Style: a premium Instagram Shop badge — a glossy 3D shape in Instagram's orange-to-magenta-to-purple gradient, the Instagram camera logo, a white shopping-bag icon, bold display lettering, and a BIG bold DOWNWARD-pointing arrow at the on-screen product / shop tag. Vibrant and shoppable.`,
  },
  'instagram-bio': {
    defaultTag: 'LINK IN BIO',
    style: `Style: a premium Instagram Reels/Stories "link in bio" badge — a glossy 3D shape in Instagram's orange-magenta-purple gradient, the Instagram camera logo, a small link / chain icon, and bold display lettering telling the viewer the link is in the bio (NOT a downward shop arrow).`,
  },
}

// Platform-NEUTRAL badge themes — the same glossy sticker style, but with NO
// TikTok / Instagram / YouTube / Amazon logos. For a horizontal YouTube video or
// anywhere a creator just wants a clean "shop" CTA. Keyed by a `theme` param.
const GENERIC_STYLES: Record<string, BadgeStyle> = {
  shop: {
    defaultTag: 'SHOP NOW',
    style: `Style: a premium, high-energy shopping CTA badge — a glossy 3D neon pill/pennant with vivid gradient colors on a deep glossy body, a clean white shopping-cart or shopping-bag icon, bold chrome / gradient display lettering, and a bold arrow. Platform-neutral.`,
  },
  storefront: {
    defaultTag: 'SHOP MY STOREFRONT',
    style: `Style: a premium shopping CTA badge — a glossy 3D neon pill with a warm orange-to-gold gradient on a glossy body, a clean white shopping-bag / storefront icon, and bold gradient display lettering. Feels like "shop my picks". Platform-neutral.`,
  },
  link: {
    defaultTag: 'LINK IN DESCRIPTION',
    style: `Style: a premium "link in description" badge — a glossy 3D neon pill with vivid gradient colors, a small link / chain icon, bold display lettering, and an arrow pointing DOWN toward the description. Platform-neutral.`,
  },
  bold: {
    defaultTag: 'SHOP BELOW',
    style: `Style: a bold comic-burst CTA badge — a spiky starburst/explosion shape with vivid saturated colors, thick outline, and chunky display lettering with a small arrow. Loud and attention-grabbing. Platform-neutral.`,
  },
}
// Generic reference badges (no platform logos) for the neutral themes.
const GENERIC_REF_FILES = ['burner011.png', 'burner013.png', 'burner015.png', 'burner016.png']

export async function POST(request: Request) {
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    // A team member uses the owner's plan and allowance (lib/team-allowance).
    const allowanceId = await allowanceOwnerOf(user.id)
    const { data: intRow } = await (createAdminClient() as any)
      .from('integrations').select('tier,subscription_period_start,subscription_period_end').eq('user_id', allowanceId).single()
    const tier = normalizeTier(intRow?.tier) as Tier
    if (tier !== 'pro' && tier !== 'admin') {
      return NextResponse.json({
        error: 'Custom CTA boxes are a Pro feature.',
        limitReached: true, cap: 'instagram_burner', currentTier: tier,
        upgrade: { tier: 'pro', label: 'Pro', limit: null },
      }, { status: 403 })
    }

    const spendBlocked = await spendGate(allowanceId, tier)
    if (spendBlocked) return spendBlocked

    // Per-period cap on AI CTA-box generation (admin = unlimited). Counts
    // cta_sticker_gen rows in ai_usage this billing window. Checked BEFORE we
    // spend on the model. Picking a saved box / built-in gallery box is free
    // and uncapped — only fresh generation counts.
    const capLimit = tier === 'admin' ? null : CTA_BOX_MONTHLY_CAP
    const capCheck = await checkUsageCap(
      supabase, allowanceId, PRIMARY_FEATURE.ctaBox, capLimit,
      (intRow?.subscription_period_start as string | null) ?? null,
      (intRow?.subscription_period_end as string | null) ?? null,
    )
    if (capCheck?.exceeded) {
      return NextResponse.json({
        error: `You've used all ${capLimit} custom CTA boxes for this billing period. Your saved boxes still work — reuse any of them free. Resets ${capCheck.resetLabel}.`,
        limitReached: true, cap: 'cta_box', currentTier: tier,
      }, { status: 429 })
    }

    const body = await request.json() as { tag?: string; destination?: string; mode?: string; theme?: string }
    // A `theme` selects a platform-NEUTRAL badge (no TikTok/IG logos). Otherwise
    // destination + mode drive a platform badge. Default TikTok Shop.
    const theme = String(body.theme || '').toLowerCase()
    const generic = GENERIC_STYLES[theme]
    const destination: CtaDestination = body.destination === 'instagram' ? 'instagram' : 'tiktok'
    const mode: CtaMode = body.mode === 'bio' ? 'bio' : 'shop'
    const badgeStyle = generic || BADGE_STYLES[`${destination}-${mode}`]
    // The words on the badge. Optional — fall back to the combo's default
    // ("SHOP NOW" / "LINK IN BIO") so a one-tap generate still works.
    const tag = ((body.tag || '').replace(/\s+/g, ' ').trim() || badgeStyle.defaultTag).slice(0, 40)
    if (tag.split(' ').length > 6) {
      return NextResponse.json({ error: 'Keep the CTA short — 1 to 6 words.' }, { status: 400 })
    }

    if (!process.env.FAL_KEY) return NextResponse.json({ error: 'Image generation is not configured.' }, { status: 503 })
    fal.config({ credentials: process.env.FAL_KEY })

    // Style references — the finalized badge(s) for this destination+mode, so the
    // AI output matches the real platform shop look. gpt-image needs at least one
    // reference (compose-with adapter). Fall back to the generic examples if a
    // combo somehow has no finalized badge yet.
    const refFiles = generic ? GENERIC_REF_FILES : platformBadges(destination, mode).map(b => b.file)
    const refUrls = await rehostAll((refFiles.length ? refFiles : FALLBACK_REF_FILES).map(f => ctaStickerUrl(f)))
    if (refUrls.length === 0) return NextResponse.json({ error: 'Could not load style references.' }, { status: 502 })

    const prompt = generic
      ? `Design a single die-cut "call to action" sticker badge that reads EXACTLY: "${tag}".
${badgeStyle.style}
Match the neon/glossy 3D sticker treatment of the reference badges (shape, finish, vivid colors), but this is PLATFORM-NEUTRAL: DO NOT include any social-media or brand logos (no TikTok, no Instagram, no YouTube, no Amazon, no brand marks of any kind).
Spell the text PERFECTLY and make it large and legible — "${tag}". Besides that text, no extra sentences, no watermark.
The badge must be a self-contained graphic centred on a PLAIN SOLID FLAT WHITE background with NOTHING else around it (no scene, no phone, no hands, no photo). Crisp, polished, professional sticker with clean edges, high contrast and vivid, harmonious colors — premium.`
      : `Design a single die-cut "call to action" sticker badge that reads EXACTLY: "${tag}".
${badgeStyle.style}
Match the look, shape and finish of the reference badge(s): the same neon/glossy 3D treatment, the platform logo/icon, and the same arrow direction.
Spell the text PERFECTLY and make it large and legible — "${tag}". Besides that text and the platform's short label, no extra sentences, no watermark.
The badge must be a self-contained graphic centred on a PLAIN SOLID FLAT WHITE background with NOTHING else around it (no scene, no phone, no hands, no photo). Crisp, polished, professional sticker with clean edges, high contrast and vivid, harmonious colors — premium.`

    // PRIMARY: gpt-image (unified 2026-08-13); NB Pro stays as a resilience
    // fallback. Rendered on a solid white background, then rembg'd below.
    // Medium (not low) because the badge's baked lettering must stay legible.
    let generated = await composeWithGptImage({ prompt, referenceImageUrls: refUrls, aspectRatio: '4:3', numImages: 1, quality: 'medium' })
    let stickerModel = GPT_IMAGE_COMPOSE_COST_MODEL
    if (!generated[0]) {
      generated = await composeWithNanoBananaPro({ prompt, referenceImageUrls: refUrls, aspectRatio: '4:3', numImages: 1 })
      stickerModel = NANO_BANANA_PRO_COST_MODEL
    }
    const rawUrl = generated[0]
    if (!rawUrl) return NextResponse.json({ error: 'Could not generate the badge — try again or tweak the wording.' }, { status: 502 })
    // Track the real AI spend now (it happened), but DON'T advance the cap yet —
    // background-removal / fetch / storage can still fail below and leave the user
    // with no usable sticker. The cap feature `cta_sticker_gen` is recorded only
    // once we've saved a real stickerUrl (just before the success response).
    recordUsage({ userId: user.id, tier, feature: 'cta_sticker_cost', model: stickerModel, images: 1 })

    // Strip the solid background → transparent PNG via fal rembg.
    const cutoutUrl = await removeBackground(rawUrl)
    const rembgOk = !!cutoutUrl
    const cutout = cutoutUrl || rawUrl

    // Persist to storage so the burner has a stable public URL (the fal URL is
    // ephemeral). Same bucket + {uid}/ path shape as the burner's own uploads.
    const imgRes = await fetchWithTimeout(cutout)
    if (!imgRes.ok) return NextResponse.json({ error: 'Could not fetch the generated badge.' }, { status: 502 })
    let inputBuf: Buffer = Buffer.from(await imgRes.arrayBuffer())
    // Safety net: if rembg FAILED, the badge is still on its white background —
    // flood-fill it to transparent so we never save an opaque box that burns a
    // white rectangle onto the video.
    if (!rembgOk) {
      try { inputBuf = await whiteBgToTransparent(inputBuf) } catch { /* keep raw — better than nothing */ }
    }
    // Trim the transparent margins so the badge's bounding box is tight — this
    // is what makes the lower-/upper-LEFT placement actually sit against the
    // left edge instead of looking centred (the generated canvas has wide
    // transparent padding around the graphic). Best-effort.
    let bytes: Buffer | Uint8Array
    try {
      bytes = await sharp(inputBuf).trim().png().toBuffer()
    } catch {
      bytes = new Uint8Array(inputBuf)
    }
    const path = `${user.id}/cta-${crypto.randomUUID()}.png`
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error: upErr } = await (supabase.storage as any).from('instagram-videos').upload(path, bytes, {
      cacheControl: '3600', upsert: false, contentType: 'image/png',
    })
    if (upErr) return NextResponse.json({ error: `Could not save the badge: ${upErr.message}` }, { status: 500 })
    const { data: urlData } = supabase.storage.from('instagram-videos').getPublicUrl(path)
    const stickerUrl = urlData.publicUrl

    // Keep it in the creator's reusable "My boxes" list (migration 136) so they
    // don't pay to regenerate the same design later. Best-effort — a failed
    // insert shouldn't block the burn the user is about to do.
    let savedId: string | null = null
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: row } = await (supabase as any)
        .from('cta_stickers')
        .insert({ user_id: user.id, url: stickerUrl, tag })
        .select('id')
        .single()
      savedId = (row?.id as string) ?? null
    } catch { /* table may not exist yet — non-fatal */ }

    // Sticker is saved and downloadable — NOW charge the cap (the user got a
    // usable badge). A failure anywhere above returned early without this row.
    recordUsage({ userId: user.id, tier, feature: 'cta_sticker_gen', model: NANO_BANANA_PRO_COST_MODEL, images: 1 })

    return NextResponse.json({ ok: true, stickerUrl, tag, id: savedId })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[burn/generate-sticker] error:', msg)
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
