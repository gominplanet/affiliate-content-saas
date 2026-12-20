/**
 * GET /api/usage/generations: read-only monthly consumption for the dashboard
 * gauge. Mirrors the ENFORCED quota (try_consume_generation_quota as migration
 * 131 left it): new blog posts (blog_posts rows) in the billing window, or
 * lifetime for a trial, against the post cap with the first week's quarter.
 * Thumbnails and YouTube metadata have their own allowances on the usage page.
 * Until 2026-12-20 this still added thumbnails and title runs to the posts
 * (migration 101's old sum), so a Pro member with 5 posts read "75 / 20, 0
 * left" with 15 posts to go (overnight audit). It never consumes quota.
 */
import { NextResponse } from 'next/server'
import { introStart } from '@/lib/intro-allowance'
import { createServerClient } from '@/lib/supabase/server'
import { TIERS, billingWindow, effectivePostCap, normalizeTier, NOT_ARTICLE, type Tier } from '@/lib/tier'

export const dynamic = 'force-dynamic'

export async function GET() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabase as any
  const { data: ig } = await sb
    .from('integrations')
    .select('*') // '*' reads limits_cohort (migration 405) when present
    .eq('user_id', user.id)
    .maybeSingle()

  const tier = normalizeTier(ig?.tier)
  const plan = TIERS[tier] ?? TIERS.trial
  const lifetime = plan.lifetimeMax !== null // trial = a one-time lifetime allowance

  const { startISO, resetLabel } = billingWindow({
    periodStart: (ig?.subscription_period_start as string | null) ?? null,
    periodEnd: (ig?.subscription_period_end as string | null) ?? null,
  })
  // Trial → lifetime allowance (count everything). Paid → grandfather-aware
  // monthly cap counted within the billing window. Admin → effectivePostCap null.
  const limit = lifetime ? plan.lifetimeMax : effectivePostCap(tier, startISO, (ig as { limits_cohort?: string | null } | null)?.limits_cohort, introStart(ig))
  const windowStart = lifetime ? null : startISO

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const applyWindow = (q: any, col: string) => (windowStart ? q.gte(col, windowStart) : q)

  let used = 0
  try {
    // Articles have their own allowance (lib/tier NOT_ARTICLE).
    const blog = await applyWindow(sb.from('blog_posts').select('id', { count: 'exact', head: true }).eq('user_id', user.id).or(NOT_ARTICLE), 'published_at')
    if (blog.error) throw blog.error
    used = blog.count ?? 0
  } catch {
    // Count read failed → neutral "unlimited-looking" payload so the gauge hides
    // rather than showing a wrong number.
    return NextResponse.json({ tier, used: 0, limit: null, remaining: null, unlimited: true, resetLabel: null, lifetime })
  }

  const remaining = limit === null ? null : Math.max(0, limit - used)
  return NextResponse.json({
    tier,
    used,
    limit,
    remaining,
    unlimited: limit === null,
    resetLabel: lifetime ? null : resetLabel,
    lifetime,
  })
}
