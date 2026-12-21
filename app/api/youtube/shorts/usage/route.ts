/**
 * GET /api/youtube/shorts/usage — how many Shorts the user has rendered this
 * billing period vs their monthly cap. Powers the "X / 50 this month" counter in
 * Clip Factory. Admin = unlimited (limit null).
 */
import { createAdminClient } from '@/lib/supabase/admin'
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { normalizeTier, type Tier } from '@/lib/tier'
import { checkUsageCap, PRIMARY_FEATURE, shortsCapFor } from '@/lib/usage-cap'
import { allowanceOwnerOf } from '@/lib/billing-owner'
import { introCap } from '@/lib/intro-allowance'
import { subscribedAtFor } from '@/lib/intro-allowance-server'

export const runtime = 'nodejs'

export async function GET() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // A team member counts on the owner's plan (lib/team-allowance).
  const allowanceId = await allowanceOwnerOf(user.id)
  const { data: intRow } = await (createAdminClient() as any)
    .from('integrations')
    .select('tier,subscription_period_start,subscription_period_end')
    .eq('user_id', allowanceId).single()
  const tier = normalizeTier(intRow?.tier) as Tier
  // The same first-week quarter the render gate claims against.
  const limit = introCap(shortsCapFor(tier), await subscribedAtFor(allowanceId))

  const cap = await checkUsageCap(
    supabase, allowanceId, PRIMARY_FEATURE.short, limit,
    (intRow?.subscription_period_start as string | null) ?? null,
    (intRow?.subscription_period_end as string | null) ?? null,
  )
  const used = cap?.used ?? 0
  return NextResponse.json({
    used,
    limit,
    remaining: limit === null ? null : Math.max(0, limit - used),
    resetLabel: cap?.resetLabel ?? '',
  })
}
