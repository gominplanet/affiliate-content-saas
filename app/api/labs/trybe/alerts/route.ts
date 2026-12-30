// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// /api/labs/trybe/alerts — the TRYBE reply alert (lib/trybe-alerts.ts).
//
// GET   { unread, names, checkedAt,      for the menu count. `unread` is null
//         invites, inviteNames,        when no current count is known, and
//         invitesCheckedAt }           `invites` likewise.
// POST  { unread, names }              what SCOUT just read from the inbox.
// POST  { kind: 'invites', invites,    the brands that invited the creator, as
//         names }                      SCOUT just read TRYBE's brand list.
//
// Needs migration 420 (inbox_unread, inbox_unread_names, inbox_checked_at on
// trybe_outreach_settings) and, for invites, 480 (invites_count,
// invites_names, invites_checked_at). Before them, GET says so instead of a
// zero, and the inbox count never waits on the invites columns.

import { NextResponse } from 'next/server'
import { needsAlert } from '@/lib/trybe-sample-deadlines'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAuthAndOwner } from '@/lib/agency-auth'
import { canUsePreview, trybeAccess } from '@/lib/labs-preview'
import { freshUnread } from '@/lib/trybe-alerts'
import { NOT_NEVER } from '@/lib/trybe-sample-never'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

async function gate() {
  const supabase = await createServerClient()
  const auth = await getAuthAndOwner(supabase)
  if ('error' in auth && auth.error) return { error: auth.error }
  const { user, ownerId } = auth as { user: { id: string }; ownerId: string }
  const admin = createAdminClient() as Db
  const { data: intg } = await admin.from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
  // TRYBE MVP Free has these too (lib/trybe-free).
  if (!canUsePreview('trybe_outreach', intg?.tier) && trybeAccess(intg?.tier) !== 'free') return { error: NextResponse.json({ error: 'TRYBE is part of the Pro plan.' }, { status: 403 }) }
  return { admin, ownerId }
}

const missing = (m: string) => /column .* does not exist|schema cache/i.test(m)

export async function GET() {
  const g = await gate()
  if ('error' in g) return g.error
  const { data, error } = await g.admin.from('trybe_outreach_settings').select('inbox_unread, inbox_unread_names, inbox_checked_at').eq('user_id', g.ownerId).maybeSingle()
  if (error) return NextResponse.json({ unread: null, names: [], checkedAt: null, error: missing(error.message) ? 'TRYBE reply alerts need migration 420 in Supabase first.' : error.message }, { status: missing(error.message) ? 200 : 500 })
  const checkedAt = (data?.inbox_checked_at as string | null) ?? null
  const unread = freshUnread({ unread: data?.inbox_unread ?? null, checkedAt })
  // Invites on their own read: before migration 480 the inbox count still shows.
  const inv = await g.admin.from('trybe_outreach_settings').select('invites_count, invites_names, invites_checked_at').eq('user_id', g.ownerId).maybeSingle()
  const invitesCheckedAt = inv.error ? null : ((inv.data?.invites_checked_at as string | null) ?? null)
  const invites = inv.error ? null : freshUnread({ unread: inv.data?.invites_count ?? null, checkedAt: invitesCheckedAt })
  // SAMPLE VIDEOS DUE (lib/trybe-sample-deadlines; Seb, 2026-12-01): the
  // samples still to submit that are due within 3 days or a little late, and
  // the latest sample score. Before migration 481 there are none to say.
  let due: { samplesDue: number | null; dueNames: string[]; nextDueAt: string | null; nextDueEstimated: boolean; dueError?: string } = { samplesDue: null, dueNames: [], nextDueAt: null, nextDueEstimated: false }
  {
    // A sample the member said never came and forgot is not alerted (lib/trybe-sample-never).
    const dueRead = () => g.admin.from('trybe_samples').select('brand_name, product, due_at, due_estimated, submitted_at, trybe_fulfilled').eq('user_id', g.ownerId).not('due_at', 'is', null).is('submitted_at', null)
    let r = await dueRead().or(NOT_NEVER).limit(300)
    if (r.error && /received_by/.test(r.error.message)) r = await dueRead().limit(300)
    if (r.error) due = { ...due, dueError: /due_at|schema cache|does not exist/i.test(r.error.message) ? 'Sample deadlines need migration 481 in Supabase first.' : r.error.message }
    else {
      const list = ((r.data || []) as Array<{ brand_name: string; product: string; due_at: string; due_estimated: boolean | null; trybe_fulfilled: boolean | null }>)
        .filter((x) => needsAlert(x.due_at, x.trybe_fulfilled === true)).sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at))
      due = { samplesDue: list.length, dueNames: list.slice(0, 6).map((x) => `${x.brand_name} ${x.product}`.slice(0, 90)), nextDueAt: list[0]?.due_at ?? null, nextDueEstimated: list[0]?.due_estimated === true }
    }
  }
  const sc = await g.admin.from('trybe_outreach_settings').select('sample_score, sample_fulfilled, sample_total, sample_score_from, sample_checked_at').eq('user_id', g.ownerId).maybeSingle()
  const sampleScore = !sc.error && typeof sc.data?.sample_score === 'number' ? { score: sc.data.sample_score as number, fulfilled: (sc.data.sample_fulfilled as number | null) ?? null, total: (sc.data.sample_total as number | null) ?? null, from: sc.data.sample_score_from === 'trybe' ? 'trybe' : 'mvp', checkedAt: (sc.data.sample_checked_at as string | null) ?? null } : null
  return NextResponse.json({
    unread, names: unread ? (data?.inbox_unread_names || []) : [], checkedAt,
    invites, inviteNames: invites ? (inv.data?.invites_names || []) : [], invitesCheckedAt,
    ...due, sampleScore,
    ...(inv.error ? { invitesError: missing(inv.error.message) ? 'TRYBE invite alerts need migration 480 in Supabase first.' : inv.error.message } : {}),
  })
}

export async function POST(request: Request) {
  const g = await gate()
  if ('error' in g) return g.error
  const body = await request.json().catch(() => ({})) as Record<string, unknown>
  // THE SAMPLE SCORE, as last read on TRYBE through SCOUT (lib/trybe-sample-deadlines).
  if (body.kind === 'samples') {
    const score = Number(body.score)
    if (!Number.isFinite(score) || score < 0 || score > 100) return NextResponse.json({ error: 'score must be 0 to 100' }, { status: 400 })
    const whole = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.min(99999, Math.round(Number(v))) : null)
    const at = new Date().toISOString()
    const { error } = await g.admin.from('trybe_outreach_settings').upsert({
      user_id: g.ownerId, sample_score: Math.round(score), sample_fulfilled: whole(body.fulfilled), sample_total: whole(body.total), sample_score_from: body.from === 'trybe' ? 'trybe' : 'mvp', sample_checked_at: at,
    }, { onConflict: 'user_id' })
    if (error) return NextResponse.json({ error: missing(error.message) ? 'The sample score needs migration 481 in Supabase first.' : error.message }, { status: 500 })
    return NextResponse.json({ ok: true, checkedAt: at })
  }
  if (body.kind === 'invites') {
    const k = Number(body.invites)
    if (!Number.isFinite(k) || k < 0) return NextResponse.json({ error: 'invites must be a number' }, { status: 400 })
    const inviteNames = (Array.isArray(body.names) ? body.names : []).filter((x): x is string => typeof x === 'string').map(x => x.slice(0, 80)).slice(0, 10)
    const at = new Date().toISOString()
    const { error } = await g.admin.from('trybe_outreach_settings').upsert({
      user_id: g.ownerId, invites_count: Math.min(9999, Math.round(k)), invites_names: inviteNames, invites_checked_at: at,
    }, { onConflict: 'user_id' })
    if (error) return NextResponse.json({ error: missing(error.message) ? 'TRYBE invite alerts need migration 480 in Supabase first.' : error.message }, { status: 500 })
    return NextResponse.json({ ok: true, checkedAt: at })
  }
  const n = Number(body.unread)
  if (!Number.isFinite(n) || n < 0) return NextResponse.json({ error: 'unread must be a number' }, { status: 400 })
  const names = (Array.isArray(body.names) ? body.names : []).filter((x): x is string => typeof x === 'string').map(x => x.slice(0, 80)).slice(0, 10)
  const now = new Date().toISOString()
  const { error } = await g.admin.from('trybe_outreach_settings').upsert({
    user_id: g.ownerId, inbox_unread: Math.min(9999, Math.round(n)), inbox_unread_names: names, inbox_checked_at: now,
  }, { onConflict: 'user_id' })
  if (error) return NextResponse.json({ error: missing(error.message) ? 'TRYBE reply alerts need migration 420 in Supabase first.' : error.message }, { status: 500 })
  return NextResponse.json({ ok: true, checkedAt: now })
}
