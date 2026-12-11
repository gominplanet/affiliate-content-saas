// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// RECONNECT WITH BRANDS, SENT BY SCOUT WITH THE PAGE CLOSED (SCOUT 1.68.0;
// Seb, 2026-12-10: "make it send overnight without the page opening").
// SCOUT wakes itself with Chrome's alarms and calls this with the run's own key
// (lib/reconnect-server: random, only its hash kept, replaced on every resume):
//
//   POST { action: 'next' }    the next brand, or how long to wait (window, day, paused)
//   POST { action: 'result', targetId, ok, reason, segments }
//
// The key opens this one run and nothing else: no other run, no other member,
// no account data. A key that is stale, or a run that is stopped or done,
// answers { stop: true } and SCOUT forgets it. So does a run whose member has
// left Pro (only their plan is read, and only stop goes back).

import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { nextBrand, recordResult, hashKey, type RunRow } from '@/lib/reconnect-server'
import { canUsePreview } from '@/lib/labs-preview'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

export async function POST(request: Request) {
  const key = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim()
  if (!/^[A-Za-z0-9_-]{30,80}$/.test(key)) return NextResponse.json({ stop: true, error: 'No key.' }, { status: 401 })
  const db = createAdminClient()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = db as any
  const { data: run } = await sb.from('reconnect_runs').select('*').eq('runner_key_hash', hashKey(key)).maybeSingle()
  if (!run) return NextResponse.json({ stop: true, error: 'This key no longer opens a run.' }, { status: 401 })
  const r = run as RunRow
  if (r.status === 'stopped' || r.status === 'done') return NextResponse.json({ stop: true, status: r.status })
  const now = new Date()
  // PRO, LIKE THE PAGE (Seb, 2026-12-11: "completely open to pro users"): a member who has left Pro stops sending
  // and the run pauses, saying why; Resume on the page picks it up once they are back. Only a plan read for sure
  // stops a run: a lookup that fails lets it carry on.
  const { data: plan, error: planErr } = await sb.from('integrations').select('tier').eq('user_id', r.user_id).maybeSingle()
  if (!planErr && plan && !canUsePreview('cc_reconnect', String(plan.tier || ''))) {
    try { await sb.from('reconnect_runs').update({ status: 'paused', paused_reason: 'Paused: Reconnect with brands is part of Pro.', runner_key_hash: null, updated_at: now.toISOString() }).eq('id', r.id) } catch { /* best effort */ }
    return NextResponse.json({ stop: true, error: 'Reconnect with brands is part of Pro.' })
  }
  // When SCOUT last checked in, so the page can say it is working.
  try { await sb.from('reconnect_runs').update({ runner_seen_at: now.toISOString() }).eq('id', r.id) } catch { /* best effort */ }
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const action = String(body.action || '')
  if (action === 'next') return NextResponse.json(await nextBrand(sb, r, now))
  if (action === 'result') {
    const out = await recordResult(sb, r, { targetId: String(body.targetId || ''), ok: body.ok === true, reason: body.reason, segments: body.segments }, now)
    return out.error ? NextResponse.json({ error: out.error }, { status: 404 }) : NextResponse.json(out)
  }
  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}
