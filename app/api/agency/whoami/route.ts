// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// GET /api/agency/whoami  { isVa, ownerId, ownerEmail, ownerTier, canPublish }
//
// Lets a page tell a Virtual Assistant whose account they are working in, and
// whether they may publish through it (lib/agency-publish). An owner gets
// { isVa: false }.

import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { resolveAgencyContext, hasPermission } from '@/lib/agency'
import { normalizeTier } from '@/lib/tier'

export const dynamic = 'force-dynamic'

export async function GET() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const ctx = await resolveAgencyContext(user.id)
  if (ctx.effectiveOwnerUserId === user.id) return NextResponse.json({ isVa: false, canPublish: true })
  let ownerEmail: string | null = null
  try {
    const { data } = await createAdminClient().auth.admin.getUserById(ctx.effectiveOwnerUserId)
    ownerEmail = data?.user?.email ?? null
  } catch { /* the page says "the account owner" instead */ }
  // The owner's plan, read by the server: an assistant works on the owner's
  // features, and their own row is usually the free one. null when unread, so a
  // page keeps its own answer rather than guessing.
  let ownerTier: string | null = null
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await (createAdminClient() as any).from('integrations').select('tier').eq('user_id', ctx.effectiveOwnerUserId).maybeSingle()
    ownerTier = data?.tier ? normalizeTier(data.tier) : null
  } catch { /* unread */ }
  return NextResponse.json({ isVa: true, ownerId: ctx.effectiveOwnerUserId, ownerEmail, ownerTier, canPublish: hasPermission(ctx, 'publish_to_socials') })
}
