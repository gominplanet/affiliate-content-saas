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
import { CC_COUNTS_FLAG, countCcCatalog, type CcCounts } from '@/lib/cc-counts'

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
  const live = await countCcCatalog(admin, 25_000)
  const countError = live.error
  let lastUploadAt: string | null = null
  let uploadRunning = false
  let prune: Record<string, unknown> | null = null
  let kept: { at: string; counts: CcCounts } | null = null
  try {
    const { data: flags } = await admin.from('system_flags').select('key, value').in('key', [CC_LAST_UPLOAD_FLAG, 'cc_import_drain', CC_PRUNE_FLAG, CC_COUNTS_FLAG]).abortSignal(AbortSignal.timeout(10_000))
    const rows = (flags ?? []) as Array<{ key: string; value: Record<string, unknown> | null }>
    const at = rows.find((f) => f.key === CC_LAST_UPLOAD_FLAG)?.value?.at
    lastUploadAt = typeof at === 'string' ? at : null
    const phase = rows.find((f) => f.key === 'cc_import_drain')?.value?.phase
    uploadRunning = typeof phase === 'string' && phase !== 'done' && phase !== 'idle'
    prune = rows.find((f) => f.key === CC_PRUNE_FLAG)?.value ?? null
    const k = rows.find((f) => f.key === CC_COUNTS_FLAG)?.value as { at?: unknown; counts?: unknown } | null | undefined
    if (k && typeof k.at === 'string' && k.counts && typeof k.counts === 'object') kept = { at: k.at, counts: k.counts as CcCounts }
  } catch { /* the box says the upload date is unknown */ }

  const due = ccUploadDue(lastUploadAt, Date.now())
  // A live count that ran out of time shows the last one that finished,
  // with its time, never a row of "not counted" when one is on record.
  const c: CcCounts | null = live.counts ?? kept?.counts ?? null
  return NextResponse.json({
    ok: true,
    countedAt: live.counts ? new Date().toISOString() : kept?.at ?? null,
    stale: !live.counts && !!kept,
    running: c?.running ?? null, openSpots: c?.openSpots ?? null, full: c?.full ?? null, noCount: c?.noCount ?? null, countError,
    liveCheckedDay: c?.liveDay ?? null, liveCheckedWeek: c?.liveWeek ?? null, liveFoundFullDay: c?.liveFullDay ?? null,
    lastUploadAt, uploadRunning, uploadDue: due.due,
    // The daily cleanup of ended campaigns nobody uses (lib/cc-prune).
    prune,
  })
}
