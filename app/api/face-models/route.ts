/**
 * Face Models API
 *
 * POST /api/face-models      — create + start training a new LoRA from
 *                              10-20 uploaded headshots (Pro+ only)
 * GET  /api/face-models      — list this user's face models
 *
 * Per-model endpoints live in ./[id]/route.ts (status poll + delete).
 *
 * Pipeline:
 *   1. Client uploads 10-20 images to Supabase storage
 *      under `headshots/face-training/{user_id}/{slug}/{idx}.{ext}`.
 *   2. Client POSTs here with the storage paths + a name.
 *   3. Server downloads each image, ZIPs them in-memory (Fal's
 *      LoRA training expects a single ZIP URL), uploads the ZIP back
 *      to Supabase storage, and kicks off `fal-ai/flux-lora-fast-training`.
 *   4. Server inserts a face_models row with status=training and the
 *      Fal request id. Client polls /api/face-models/[id].
 */
import { createAdminClient } from '@/lib/supabase/admin'
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { TIERS, normalizeTier } from '@/lib/tier'
import { freeTrialImageBlock, freeTrialExpiredBlock } from '@/lib/free-trial'
import { accountSignupISO } from '@/lib/free-trial-signup'
import { getAuthAndOwner } from '@/lib/agency-auth'
import { ownStoragePath } from '@/lib/own-storage-path'

// LoRA training retired (2026-05-22): gpt-image-1/2 uses the uploaded photos
// directly as identity references at generation time — no training job, no
// Fal cost, no 10-minute wait. A "face model" is now just a saved set of
// reference photos, ready to use immediately.
export const maxDuration = 30

const MIN_IMAGES = 4
const MAX_IMAGES = 20

export async function GET() {
  const supabase = await createServerClient()
  // 2026-06-09 Phase 2 (VA): faces saved on the owner's workspace so anyone
  // generating thumbnails for that creator sees + uses the same face models.
  const auth = await getAuthAndOwner(supabase)
  if (auth.error) return auth.error
  const { ownerId } = auth

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await supabase
    .from('face_models')
    .select('id,name,trigger_token,status,lora_url,failure_reason,source_images,outfit_pref,created_at')
    .eq('user_id', ownerId)
    .order('created_at', { ascending: false })

  return NextResponse.json({ models: data || [] })
}

export async function POST(request: Request) {
  const supabase = await createServerClient()
  const auth = await getAuthAndOwner(supabase)
  if (auth.error) return auth.error
  const { ownerId } = auth

  // ── Paid-tier gate (maxFaces 0 = feature off for this tier) ───────────────
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: intRow } = await (createAdminClient() as any)
    .from('integrations').select('tier,amazon_associates_tag').eq('user_id', ownerId).single()
  const tier = normalizeTier(intRow?.tier)
  const maxFaces = TIERS[tier].maxFaces
  // The free trial gets one face model: putting the creator's own face on the
  // designs is what makes them feel like theirs, and it is the reason the trial
  // converts at all. Gated on the Associates tag like every other free-tier
  // generation (lib/free-trial.ts), not on a paywall.
  {
    const block = freeTrialImageBlock({ tier, amazonTag: (intRow as { amazon_associates_tag?: string | null } | null)?.amazon_associates_tag })
    if (block) return NextResponse.json({ error: block, code: 'associates_tag_required' }, { status: 403 })
    // And the free month has to still be running. Building a face model is the
    // single most expensive thing a free account does, so an expired trial must
    // not be able to start another one.
    const over = freeTrialExpiredBlock({ tier, signupISO: tier === 'trial' ? await accountSignupISO(ownerId) : null })
    if (over) return NextResponse.json({ error: over, code: 'trial_over', limitReached: true, currentTier: tier }, { status: 403 })
  }
  if (maxFaces === 0) {
    return NextResponse.json({
      error: `Saved faces are available on the ${TIERS.pro.label} plan. Upgrade to ${TIERS.pro.label} to put your face in thumbnails and posts.`,
      limitReached: true,
      cap: 'face_models',
      currentTier: tier,
      upgrade: { tier: 'pro', label: TIERS.pro.label, limit: TIERS.pro.maxFaces },
    }, { status: 403 })
  }

  // ── Face count cap (cost guard — each face seeds cached gpt-image anchors) ─
  if (maxFaces !== null) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { count } = await supabase
      .from('face_models').select('id', { count: 'exact', head: true }).eq('user_id', ownerId)
    if ((count ?? 0) >= maxFaces) {
      return NextResponse.json({
        error: `You can keep up to ${maxFaces} faces. Delete one to add another.`,
        limitReached: true,
        cap: 'face_models',
        currentTier: tier,
      }, { status: 429 })
    }
  }

  const { name, imagePaths } = await request.json() as {
    name?: string
    /** Supabase storage paths under the `headshots` bucket. Client
     *  uploads first, then sends the paths so this endpoint stays
     *  small and the upload UX is responsive. */
    imagePaths?: string[]
  }

  const trimmedName = (name || '').trim()
  if (!trimmedName) return NextResponse.json({ error: 'Name is required (e.g. "Me")' }, { status: 400 })
  if (!Array.isArray(imagePaths) || imagePaths.length < MIN_IMAGES) {
    return NextResponse.json({ error: `At least ${MIN_IMAGES} images required. You sent ${imagePaths?.length || 0}.` }, { status: 400 })
  }
  if (imagePaths.length > MAX_IMAGES) {
    return NextResponse.json({ error: `Up to ${MAX_IMAGES} images. You sent ${imagePaths.length}.` }, { status: 400 })
  }
  // Only the member's own uploads (theirs, or the owner's for a team member):
  // these paths are signed later with the service key.
  if (!imagePaths.every((p) => ownStoragePath(p, [auth.user.id, ownerId]))) {
    return NextResponse.json({ error: 'One of those photos is not one of your uploads. Add the photos again.' }, { status: 400 })
  }

  // No training step. gpt-image uses these photos directly as identity
  // references, so the model is ready the moment the photos are saved.
  // trigger_token is kept only for back-compat with old rows; it's unused.
  const slug = trimmedName.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 10) || 'face'
  const triggerToken = `${slug}${Math.random().toString(16).slice(2, 6)}`

  // ── Persist the face_models row (ready immediately) ───────────────────────
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: row, error: insertErr } = await supabase
    .from('face_models')
    .insert({
      user_id: ownerId,
      name: trimmedName,
      trigger_token: triggerToken,
      status: 'ready',
      source_images: imagePaths,
    })
    .select()
    .single()
  if (insertErr) {
    return NextResponse.json({ error: insertErr.message }, { status: 500 })
  }

  return NextResponse.json({ ok: true, model: row })
}
