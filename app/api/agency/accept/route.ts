/**
 * POST /api/agency/accept
 * Body: { token: "agi_..." }
 *
 * Called from /agency/accept/[token] when an invitee is logged in (or just
 * signed up). We hash the token, look up the matching pending invite,
 * verify the caller's email matches the invite's email, then:
 *   1. Mark agency_invites.accepted_at
 *   2. Insert into agency_members (owner_user_id, member_user_id, role)
 *
 * Uses the admin client because RLS on agency_members.INSERT would
 * require auth.uid() = owner_user_id, but the INSERTING user is the
 * MEMBER. We enforce authorization manually via the token match.
 */

import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { hashAgencyToken, INVITE_TTL_DAYS } from '@/lib/agency'

export async function POST(req: NextRequest) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({
      error: 'You must sign up or sign in before accepting an invite',
      code: 'unauthenticated',
    }, { status: 401 })
  }

  const body = await req.json().catch(() => ({}))
  const token = String(body.token || '').trim()
  if (!token || !token.startsWith('agi_')) {
    return NextResponse.json({ error: 'Invalid invite token' }, { status: 400 })
  }

  const admin = createAdminClient()
  const hash = hashAgencyToken(token)

  // Find the matching pending invite.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: invite } = await (admin as any)
    .from('agency_invites')
    .select('id, owner_user_id, email, role, permissions, created_at, accepted_at, declined_at')
    .eq('token_hash', hash)
    .maybeSingle()

  if (!invite) {
    return NextResponse.json({ error: 'Invite not found', code: 'not_found' }, { status: 404 })
  }
  if (invite.accepted_at) {
    return NextResponse.json({ error: 'This invite has already been accepted', code: 'already_used' }, { status: 410 })
  }
  if (invite.declined_at) {
    return NextResponse.json({ error: 'This invite was declined', code: 'declined' }, { status: 410 })
  }
  // TTL — invites are dead after INVITE_TTL_DAYS regardless of accept state.
  const ageDays = (Date.now() - new Date(invite.created_at as string).getTime()) / 86400000
  if (ageDays > INVITE_TTL_DAYS) {
    return NextResponse.json({ error: 'This invite has expired', code: 'expired' }, { status: 410 })
  }

  // Email match — invitee must sign in with the email the invite was sent
  // to. Prevents someone with a leaked link from accepting on a random
  // account.
  const callerEmail = (user.email || '').toLowerCase()
  if (callerEmail !== (invite.email as string).toLowerCase()) {
    return NextResponse.json({
      error: `This invite was sent to ${invite.email}. Sign in with that email to accept.`,
      code: 'email_mismatch',
    }, { status: 403 })
  }

  // Reject if the caller is already a member of any agency (the unique
  // constraint on agency_members.member_user_id would also catch this,
  // but a clean error is friendlier).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: existing } = await (admin as any)
    .from('agency_members')
    .select('id, owner_user_id, revoked_at')
    .eq('member_user_id', user.id)
    .maybeSingle()
  if (existing && !existing.revoked_at) {
    return NextResponse.json({
      error: 'You are already a member of another agency. Leave that one first.',
      code: 'already_member',
    }, { status: 409 })
  }

  // All checks passed. THE MEMBERSHIP FIRST, THEN THE INVITE.
  //
  // agency_members allows one row per member (UNIQUE member_user_id, migration
  // 089) and a revoke only stamps revoked_at, so the row stays. Inserting a
  // second row for someone whose seat was revoked broke on that constraint,
  // and the invite had already been marked accepted, so the link then said
  // "already been accepted": a revoked assistant could never be added back.
  // Their old row is reused instead, and the invite is only spent once the
  // membership is saved.
  const membership = {
    owner_user_id: invite.owner_user_id,
    role: invite.role,
    // Carry over the permission snapshot from the invite — owners
    // toggled these at invite-time and the VA inherits them on accept.
    // Owners can adjust later via PATCH /api/agency/members/[id].
    permissions: invite.permissions ?? null,
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error: memberErr } = existing?.revoked_at
    ? await (admin as any)
      .from('agency_members')
      .update({ ...membership, revoked_at: null, created_at: new Date().toISOString() })
      .eq('id', existing.id)
      .not('revoked_at', 'is', null)
    : await (admin as any)
      .from('agency_members')
      .insert({ ...membership, member_user_id: user.id })

  if (memberErr) {
    console.error('[agency/accept] membership not saved', memberErr.message)
    return NextResponse.json({
      error: 'MVP could not add you to the team just now. Your invite is still valid, so try the link again.',
      code: 'not_saved',
    }, { status: 500 })
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error: updateErr } = await (admin as any)
    .from('agency_invites')
    .update({ accepted_at: new Date().toISOString() })
    .eq('id', invite.id)
  // The seat is saved, which is what the invitee came for. An invite left
  // looking pending only shows on the owner's Team page until it expires.
  if (updateErr) console.error('[agency/accept] seat saved but invite not marked accepted', updateErr.message)

  return NextResponse.json({
    ok: true,
    ownerUserId: invite.owner_user_id,
    role: invite.role,
  })
}
