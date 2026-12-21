// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE MVP CREATOR RANKING (Seb, 2026-12-20: "ranking by sales ... Only
// members who share their own numbers ... the TRYBE name and the @
// username"). lib/trybe-ranking says what is read, kept and shown.
//
//   GET    whether the member shares; if they do, the ranking (others as a
//          sales range, the member's own exact number); if not, only how
//          many members share
//   POST   { action: 'save', consent: true, identity, sales, from, field }
//          joins, or keeps the member's newest read
//   POST   { action: 'leave' } deletes the member's row
//
// The numbers come from each member's own TRYBE, read by SCOUT in their own
// tab; MVP's server never signs in to TRYBE. Labs (creator_ranking) while
// it is tried. Migration 506.

import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { canUsePreview } from '@/lib/labs-preview'
import { rankBoard, cleanCreatorId, cleanUsername, RANK_SALES_MAX, type RankRow } from '@/lib/trybe-ranking'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

/** Only the team is told about the migration; a member is told it is not open. */
const setupNote = (tier: unknown) => String(tier) === 'admin' ? 'The ranking needs migration 506 in Supabase first.' : 'The MVP creator ranking is not open yet.'
const missingTable = (m: string) => /trybe_rank_members/.test(m) && /does not exist|schema cache/.test(m)

async function gate(): Promise<{ error: NextResponse } | { admin: Db; userId: string; tier: unknown }> {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: NextResponse.json({ error: 'Sign in first.' }, { status: 401 }) }
  const admin = createAdminClient() as Db
  const { data: me } = await admin.from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
  if (!canUsePreview('creator_ranking', me?.tier)) return { error: NextResponse.json({ error: 'The MVP creator ranking is being tried by the MVP team first.' }, { status: 403 }) }
  // TRYBE is each member's own: a team member shares their own TRYBE, never the owner's.
  return { admin, userId: user.id, tier: me?.tier }
}

export async function GET() {
  const g = await gate()
  if ('error' in g) return g.error
  const { admin, userId } = g
  const { data, error } = await admin.from('trybe_rank_members')
    .select('user_id, trybe_name, trybe_username, sales_30d, read_at, sales_from')
    .order('sales_30d', { ascending: false, nullsFirst: false })
    .limit(5000)
    .abortSignal(AbortSignal.timeout(15_000))
  if (error) return NextResponse.json({ error: missingTable(error.message) ? setupNote(g.tier) : error.message, setup: missingTable(error.message) }, { status: 500 })
  const rows = (data || []) as RankRow[]
  const joined = rows.some((r) => r.user_id === userId)
  // Only a member who shares sees the others (Seb: "Only members who share their own numbers").
  if (!joined) return NextResponse.json({ ok: true, joined: false, sharing: rows.length })
  return NextResponse.json({ ok: true, joined: true, sharing: rows.length, board: rankBoard(rows, userId, Date.now()) })
}

export async function POST(request: Request) {
  const g = await gate()
  if ('error' in g) return g.error
  const { admin, userId } = g
  const body = await request.json().catch(() => ({})) as Record<string, unknown>
  const action = String(body.action || '')

  if (action === 'leave') {
    const { error } = await admin.from('trybe_rank_members').delete().eq('user_id', userId).abortSignal(AbortSignal.timeout(15_000))
    if (error) return NextResponse.json({ error: missingTable(error.message) ? setupNote(g.tier) : error.message }, { status: 500 })
    return NextResponse.json({ ok: true, left: true })
  }

  if (action === 'save') {
    if (body.consent !== true) return NextResponse.json({ error: 'Tick that you agree to share these first.' }, { status: 400 })
    const id = (body.identity || {}) as Record<string, unknown>
    const creatorId = cleanCreatorId(id.creatorId)
    const name = typeof id.name === 'string' ? id.name.replace(/\s+/g, ' ').trim().slice(0, 80) || null : null
    const username = cleanUsername(id.username)
    const sales = typeof body.sales === 'number' && Number.isFinite(body.sales) ? Math.round(body.sales * 100) / 100 : null
    // TRYBE stopped saying who a creator is (Seb's check, 2026-12-21: its
    // profile and contexts answer 404), so the @username may be the one the
    // member typed. It is needed: Seb's ranking shows it. The TRYBE id is
    // kept when TRYBE gives one, and never cleared when it does not.
    if (!username) return NextResponse.json({ error: typeof id.username === 'string' && id.username.trim() ? 'That @username has characters TRYBE usernames do not use. Use letters, numbers, dots and underscores.' : 'Type your TRYBE @username, so other members can see who you are.' }, { status: 400 })
    if (sales == null || sales < 0 || sales > RANK_SALES_MAX) return NextResponse.json({ error: 'TRYBE did not show sales MVP could use, so you are not placed.' }, { status: 400 })
    const from = typeof body.from === 'string' ? body.from.slice(0, 300) : null
    const row = { user_id: userId, ...(creatorId ? { trybe_creator_id: creatorId } : {}), trybe_name: name, trybe_username: username, sales_30d: sales, sales_from: from, read_at: new Date().toISOString() }
    const { error } = await admin.from('trybe_rank_members').upsert(row, { onConflict: 'user_id' }).abortSignal(AbortSignal.timeout(15_000))
    if (error) {
      if (/duplicate key|unique/i.test(error.message)) return NextResponse.json({ error: 'This TRYBE account or @username is already in the ranking from another MVP account.' }, { status: 409 })
      return NextResponse.json({ error: missingTable(error.message) ? setupNote(g.tier) : error.message, setup: missingTable(error.message) }, { status: 500 })
    }
    return NextResponse.json({ ok: true, saved: true })
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}
