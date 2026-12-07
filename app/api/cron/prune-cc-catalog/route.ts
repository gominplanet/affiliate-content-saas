// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// GET /api/cron/prune-cc-catalog — daily.
//
// CLEARS ENDED CREATOR CONNECTIONS CAMPAIGNS NOBODY USES (Seb, 2026-12-07:
// "Yes, do the cleanup of the catalog"). The catalogue had reached 1.54
// million campaigns, 3.7 GB of the 4.9 GB database, because an "add only"
// upload never deletes. Each run removes campaigns that ended more than a week
// ago and that no member joined or keeps in their campaign library
// (migration 485, prune_ended_cc_campaigns), in batches until none are left or
// time runs out; the next run carries on.
//
// WHAT FAILURE LOOKS LIKE: every run writes what it did to system_flags
// (cc_prune_last), and the admin CC catalogue box shows it, so "removed 0"
// (nothing to remove), "stopped early" (more left for tomorrow), "skipped"
// (an upload was merging) and "failed" (with the reason, or "run migration
// 485") all read differently.
//
// Auth: Vercel cron carries `Authorization: Bearer ${CRON_SECRET}`.
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { CC_PRUNE_DAYS, CC_PRUNE_FLAG } from '@/lib/cc-prune'
import { countCcCatalog } from '@/lib/cc-counts'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

const BATCH = 10_000
const DEADLINE_MS = 220_000

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: 'CRON_SECRET not set' }, { status: 500 })
  if (request.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const started = Date.now()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = createAdminClient() as any
  const report = async (value: Record<string, unknown>) => {
    try {
      await admin.from('system_flags').upsert(
        { key: CC_PRUNE_FLAG, active: false, value: { at: new Date().toISOString(), days: CC_PRUNE_DAYS, ...value }, updated_at: new Date().toISOString() },
        { onConflict: 'key' },
      )
    } catch { /* the response still says what happened */ }
  }

  // Never while an upload is being merged: the merge and the cleanup would
  // both be rewriting the same table.
  try {
    const { data } = await admin.from('system_flags').select('value').eq('key', 'cc_import_drain').maybeSingle()
    const phase = (data?.value as { phase?: unknown } | null)?.phase
    if (typeof phase === 'string' && phase !== 'done' && phase !== 'idle' && phase !== 'aborted') {
      await report({ outcome: 'skipped', reason: 'An upload was being merged.', deleted: 0 })
      return NextResponse.json({ ok: true, skipped: 'upload merging' })
    }
  } catch { /* an unreadable flag does not block the cleanup */ }

  let deleted = 0
  let calls = 0
  let finished = false
  let error: string | null = null
  while (Date.now() - started < DEADLINE_MS) {
    const { data, error: e } = await admin.rpc('prune_ended_cc_campaigns', { p_days: CC_PRUNE_DAYS, p_limit: BATCH })
    if (e) {
      error = /prune_ended_cc_campaigns|function/i.test(e.message || '') ? 'The cleanup function is missing. Run migration 485.' : (e.message || 'unknown error')
      break
    }
    calls++
    const row = Array.isArray(data) ? data[0] : data
    const n = Number((row as { deleted?: unknown } | null)?.deleted ?? 0)
    deleted += Number.isFinite(n) ? n : 0
    if (!(n >= BATCH)) { finished = true; break }
  }

  const outcome = error ? 'failed' : finished ? 'done' : 'stopped early'
  await report({ outcome, deleted, calls, seconds: Math.round((Date.now() - started) / 1000), ...(error ? { error } : {}) })
  // Then count, with the time left, and keep it for the admin CC box: its
  // own live count has 25 seconds, this has up to a minute.
  const left = 290_000 - (Date.now() - started)
  if (left > 20_000) await countCcCatalog(admin, Math.min(left - 5_000, 60_000))
  return NextResponse.json({ ok: !error, outcome, deleted, calls, ...(error ? { error } : {}) }, { status: error ? 500 : 200 })
}
