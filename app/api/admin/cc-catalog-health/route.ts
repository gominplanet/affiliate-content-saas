// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// GET /api/admin/cc-catalog-health   (admin only)
//
// The CC catalogue in numbers, for the admin box on Find Products (Seb,
// 2026-12-07: "are we able to see the current count of CC campaigns, because
// they're getting filled out very quickly ... does it make sense for me to
// continue uploading that zip file"). Every figure is counted in the database
// at the moment of asking; a count that fails comes back as null and the box
// says it could not count it, never a zero.

import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { normalizeTier } from '@/lib/tier'
import { CC_LAST_UPLOAD_FLAG, ccUploadDue } from '@/lib/cc-upload-due'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { data: intRow } = await supabase.from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
  if (normalizeTier(intRow?.tier) !== 'admin') return NextResponse.json({ error: 'Admin only' }, { status: 403 })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = createAdminClient() as any
  const today = new Date().toISOString().slice(0, 10)
  const dayAgo = new Date(Date.now() - 86_400_000).toISOString()
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString()

  // One counted query per figure, run together. A figure whose query fails or
  // runs past the deadline is null, so the box can say it was not counted.
  const count = async (build: (q: any) => any): Promise<number | null> => { // eslint-disable-line @typescript-eslint/no-explicit-any
    try {
      const q = build(admin.from('cc_campaign_catalog').select('campaign_id', { count: 'exact', head: true }))
      const { count: n, error } = await q.abortSignal(AbortSignal.timeout(20_000))
      return error || typeof n !== 'number' ? null : n
    } catch { return null }
  }
  const [running, openSpots, full, noCount, liveDay, liveWeek, liveFullDay] = await Promise.all([
    count((q) => q.gte('ends_at', today)),
    count((q) => q.gte('ends_at', today).gt('available_slot', 0)),
    count((q) => q.gte('ends_at', today).eq('available_slot', 0)),
    count((q) => q.gte('ends_at', today).is('available_slot', null)),
    count((q) => q.gte('ends_at', today).gte('last_live_at', dayAgo)),
    count((q) => q.gte('ends_at', today).gte('last_live_at', weekAgo)),
    count((q) => q.gte('ends_at', today).gte('last_live_at', dayAgo).lte('available_slot', 0)),
  ])

  let lastUploadAt: string | null = null
  let uploadRunning = false
  try {
    const { data: flags } = await admin.from('system_flags').select('key, value').in('key', [CC_LAST_UPLOAD_FLAG, 'cc_import_drain']).abortSignal(AbortSignal.timeout(10_000))
    const rows = (flags ?? []) as Array<{ key: string; value: Record<string, unknown> | null }>
    const at = rows.find((f) => f.key === CC_LAST_UPLOAD_FLAG)?.value?.at
    lastUploadAt = typeof at === 'string' ? at : null
    const phase = rows.find((f) => f.key === 'cc_import_drain')?.value?.phase
    uploadRunning = typeof phase === 'string' && phase !== 'done' && phase !== 'idle'
  } catch { /* the box says the upload date is unknown */ }

  const due = ccUploadDue(lastUploadAt, Date.now())
  return NextResponse.json({
    ok: true,
    countedAt: new Date().toISOString(),
    running, openSpots, full, noCount,
    liveCheckedDay: liveDay, liveCheckedWeek: liveWeek, liveFoundFullDay: liveFullDay,
    lastUploadAt, uploadRunning, uploadDue: due.due,
  })
}
