// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// POST /api/amazon-videos/read-products — how many of the creator's Amazon
// videos still need their products read (lib/amazon-video-products). MVP's
// server reads no Amazon page (owner's decision 2026-12-07), so the answer is
// stoppedFor 'scout-only' while any are unread: the page then has SCOUT read
// them from the creator's own connection.
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAuthAndOwner } from '@/lib/agency-auth'
import { readVideoProducts } from '@/lib/amazon-video-products'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST() {
  const supabase = await createServerClient()
  const auth = await getAuthAndOwner(supabase)
  if ('error' in auth && auth.error) return auth.error
  const { ownerId } = auth as { ownerId: string }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = createAdminClient() as any
  const { count: total } = await admin.from('amazon_videos').select('aci', { count: 'exact', head: true }).eq('user_id', ownerId)
  const run = await readVideoProducts(admin, ownerId, { budgetMs: 40_000, concurrency: 4 })
  return NextResponse.json({ ok: !run.error, total: total ?? null, ...run })
}
