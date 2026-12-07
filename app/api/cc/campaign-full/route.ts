// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// POST /api/cc/campaign-full  { campaignId }
//
// SCOUT pressed Accept on a Creator Connections campaign and Amazon said it is
// full. The shared catalogue still showed spots from the last load, so every
// creator kept finding a campaign nobody can join. This sets its open spots to
// 0, and the "Has open spots" filter (on by default) hides it for everyone. The
// next catalogue load or live refresh sets the real count again, so a campaign
// that reopens comes back by itself.

import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { ccAccessOk } from '@/lib/cc-access'

/** The same daily budget a member's live scan has (app/api/campaigns/ingest-live
 *  DAILY_ROWS_PER_ACCOUNT): rows this account changed in the last 24 hours. */
const DAILY_ROWS_PER_ACCOUNT = 3000

export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  // THE SHARED CATALOGUE IS WRITTEN ONLY BY SOMEONE WHO MAY READ IT (review
  // 2026-12-07). This hid a campaign for every member on the word of ANY
  // signed-in account, with no limit: the write the 2026-10-06 audit closed
  // in ingest-live ("mark them all full for everyone") was still open here.
  // Same gate and the same daily budget as a live scan.
  const { data: intRow } = await supabase.from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
  if (!(await ccAccessOk(supabase, user.id, (intRow?.tier as string) ?? 'trial'))) {
    return NextResponse.json({ ok: false, marked: false, needsCcVerify: true, error: 'Verify your Creator Connections access first.' }, { status: 403 })
  }
  const body = await request.json().catch(() => ({})) as { campaignId?: unknown }
  const campaignId = typeof body.campaignId === 'string' ? body.campaignId.trim() : ''
  if (!/^amzn1\.campaign\.[A-Za-z0-9._-]{4,120}$/.test(campaignId)) return NextResponse.json({ error: 'Which campaign?' }, { status: 400 })
  // Stamped as a live check, so the card says "checked live just now" rather
  // than showing the upload's age (migration 413). A database without that
  // column still gets the 0.
  const db = createAdminClient() as any // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    const since = new Date(Date.now() - 86_400_000).toISOString()
    const { count, error: ce } = await db.from('cc_campaign_catalog').select('campaign_id', { count: 'exact', head: true })
      .eq('last_live_by', user.id).gte('last_live_at', since)
    if (!ce && (count ?? 0) >= DAILY_ROWS_PER_ACCOUNT) {
      return NextResponse.json({ ok: false, marked: false, capped: true, error: 'Your account has changed as many campaigns as it may today, so this one was not marked full.' }, { status: 429 })
    }
  } catch { /* no audit columns (migration 413): the cap steps aside, as in ingest-live */ }
  let { data, error } = await db.from('cc_campaign_catalog')
    .update({ available_slot: 0, last_live_at: new Date().toISOString(), last_live_by: user.id }).eq('campaign_id', campaignId).select('campaign_id')
  if (error && /last_live/i.test(error.message)) {
    ({ data, error } = await db.from('cc_campaign_catalog').update({ available_slot: 0 }).eq('campaign_id', campaignId).select('campaign_id'))
  }
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
  // Say whether a row changed: a campaign MVP never had is not "removed".
  return NextResponse.json({ ok: true, marked: (data ?? []).length > 0 })
}
