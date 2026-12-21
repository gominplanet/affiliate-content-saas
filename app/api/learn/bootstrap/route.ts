// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// POST /api/learn/bootstrap — "Learn my voice from my videos now."
// Fetches transcripts for the creator's recent videos and refines the voice
// fingerprint on the spot, so a new creator sounds like themselves from their
// first post instead of waiting to publish a few times. Best-effort; returns
// how many transcripts it read and whether the fingerprint updated.
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAuthAndOwner } from '@/lib/agency-auth'
import { normalizeTier } from '@/lib/tier'
import { spendGate } from '@/lib/ai-spend'
import { bootstrapVoiceFromChannel } from '@/lib/voice-bootstrap'

export const runtime = 'nodejs'
export const maxDuration = 300

export async function POST() {
  const supabase = await createServerClient()
  const auth = await getAuthAndOwner(supabase)
  if (auth.error) return auth.error
  const { ownerId, isOwner } = auth
  // A VA's session cannot read the owner's plan or YouTube connection
  // (integrations is owner-only, migration 320) nor save transcripts and the
  // voice on the owner's rows (shared read-only, migration 116). The server
  // does it for them, every query filtered by the owner's id.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = (isOwner ? supabase : createAdminClient()) as any

  const { data: integ } = await (createAdminClient() as any)
    .from('integrations').select('tier').eq('user_id', ownerId).maybeSingle()
  const tier = normalizeTier(integ?.tier)

  const blocked = await spendGate(ownerId, tier)
  if (blocked) return blocked

  const result = await bootstrapVoiceFromChannel(db, { userId: ownerId, tier })
  return NextResponse.json(result)
}
