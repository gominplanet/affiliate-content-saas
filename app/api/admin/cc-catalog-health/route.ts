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
import { CC_PRUNE_FLAG } from '@/lib/cc-prune'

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

  // ONE PASS, NOT SEVEN (Seb, 2026-12-07: every figure read "not counted").
  // Seven separate counts each read the whole 1.5 million row table and ran
  // out of time. cc_catalog_health_counts (migration 485) answers all seven
  // from one small index. When it cannot, the box says why instead of a row
  // of "not counted".
  let running: number | null = null, openSpots: number | null = null, full: number | null = null, noCount: number | null = null
  let liveDay: number | null = null, liveWeek: number | null = null, liveFullDay: number | null = null
  let countError: string | null = null
  try {
    const { data, error } = await admin.rpc('cc_catalog_health_counts').abortSignal(AbortSignal.timeout(25_000))
    if (error) {
      countError = /cc_catalog_health_counts|function/i.test(error.message || '') ? 'The counting function is missing. Run migration 485.' : (error.message || 'the database gave no reason')
    } else {
      const r = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null
      const num = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v))
      running = num(r?.running); openSpots = num(r?.open_spots); full = num(r?.full_now); noCount = num(r?.no_count)
      liveDay = num(r?.live_day); liveWeek = num(r?.live_week); liveFullDay = num(r?.live_full_day)
      if (running == null) countError = 'The database answered without a count.'
    }
  } catch (e) {
    countError = e instanceof Error && /abort|timeout/i.test(`${e.name} ${e.message}`) ? 'Counting took longer than 25 seconds.' : 'The database did not answer.'
  }

  let lastUploadAt: string | null = null
  let uploadRunning = false
  let prune: Record<string, unknown> | null = null
  try {
    const { data: flags } = await admin.from('system_flags').select('key, value').in('key', [CC_LAST_UPLOAD_FLAG, 'cc_import_drain', CC_PRUNE_FLAG]).abortSignal(AbortSignal.timeout(10_000))
    const rows = (flags ?? []) as Array<{ key: string; value: Record<string, unknown> | null }>
    const at = rows.find((f) => f.key === CC_LAST_UPLOAD_FLAG)?.value?.at
    lastUploadAt = typeof at === 'string' ? at : null
    const phase = rows.find((f) => f.key === 'cc_import_drain')?.value?.phase
    uploadRunning = typeof phase === 'string' && phase !== 'done' && phase !== 'idle'
    prune = rows.find((f) => f.key === CC_PRUNE_FLAG)?.value ?? null
  } catch { /* the box says the upload date is unknown */ }

  const due = ccUploadDue(lastUploadAt, Date.now())
  return NextResponse.json({
    ok: true,
    countedAt: new Date().toISOString(),
    running, openSpots, full, noCount, countError,
    liveCheckedDay: liveDay, liveCheckedWeek: liveWeek, liveFoundFullDay: liveFullDay,
    lastUploadAt, uploadRunning, uploadDue: due.due,
    // The daily cleanup of ended campaigns nobody uses (lib/cc-prune).
    prune,
  })
}
