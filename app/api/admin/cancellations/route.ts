// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// /api/admin/cancellations: why members cancel (Seb, 2026-12-27), read from
// plan_cancellations (migration 508). Team only. GET returns the newest rows
// (up to 500) with each member's email, for the page to count and search.
// A missing table is said as such, never as "no cancels yet".

import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

const LIMIT = 500
const EMAILS_MAX = 200

export async function GET() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: caller } = await (supabase as any).from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
  if (caller?.tier !== 'admin') return NextResponse.json({ error: 'Admin only' }, { status: 403 })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = createAdminClient() as any
  const { data, error } = await admin.from('plan_cancellations')
    .select('id, user_id, plan, billing_interval, status_at_start, reason, note, outcome, ends_at, created_at')
    .order('created_at', { ascending: false }).limit(LIMIT)
  if (error) {
    const missing = /plan_cancellations/.test(error.message) && /does not exist|could not find|schema cache/i.test(error.message)
    return NextResponse.json({ error: missing ? 'The plan_cancellations table is not in the database yet (migration 508).' : error.message, needsSql: missing }, { status: missing ? 503 : 500 })
  }
  const rows = (data || []) as Array<{ user_id: string }>
  // Each member's email, read once per member, a few at a time.
  const ids = Array.from(new Set(rows.map((r) => r.user_id))).slice(0, EMAILS_MAX)
  const emails = new Map<string, string | null>()
  for (let i = 0; i < ids.length; i += 20) {
    await Promise.all(ids.slice(i, i + 20).map(async (id) => {
      try {
        const { data: u } = await admin.auth.admin.getUserById(id)
        emails.set(id, u?.user?.email ?? null)
      } catch { emails.set(id, null) }
    }))
  }
  return NextResponse.json({
    ok: true,
    rows: rows.map((r) => ({ ...r, email: emails.get(r.user_id) ?? null })),
    full: rows.length >= LIMIT,
  })
}
