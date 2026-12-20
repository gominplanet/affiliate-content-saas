// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHOSE ALLOWANCE A USE COMES OUT OF (Seb, 2026-12-20; lib/team-allowance).
// For a team member it is the owner of the account they work in; for anyone
// else it is themselves. Read from agency_members (a seat not revoked), kept
// for five minutes per server instance so the counting on every AI call costs
// one read per member, not one per call. A read that fails answers the user
// themselves: counting a use on the person who made it is never a lost use.

import { createAdminClient } from '@/lib/supabase/admin'
import { countsOnOwnPlan } from '@/lib/team-allowance'

const KEEP_MS = 5 * 60_000
const known = new Map<string, { owner: string; at: number }>()

/** The answer already in hand, or undefined. For the fire-and-forget usage
 *  record, so a known member's row is sent at once with no read first. */
export function knownAllowanceOwner(userId: string): string | undefined {
  const k = known.get(userId)
  return k && Date.now() - k.at < KEEP_MS ? k.owner : undefined
}

/** The account whose allowance this user's work uses: the owner they work
 *  for, or themselves. Never throws. */
export async function allowanceOwnerOf(userId: string | null | undefined): Promise<string> {
  const id = String(userId || '')
  if (!id) return id
  const hit = knownAllowanceOwner(id)
  if (hit) return hit
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (createAdminClient() as any)
      .from('agency_members')
      .select('owner_user_id')
      .eq('member_user_id', id)
      .is('revoked_at', null)
      .limit(1)
      .maybeSingle()
    if (error) return id
    const owner = (data?.owner_user_id as string | undefined) || id
    known.set(id, { owner, at: Date.now() })
    return owner
  } catch {
    return id
  }
}

/** Who a recorded use counts on: the owner for everything but TRYBE, which a
 *  team member uses on their own plan (lib/team-allowance). Never throws. */
export async function usageUserFor(userId: string | null | undefined, feature: string): Promise<string | null> {
  if (!userId) return null
  if (countsOnOwnPlan(feature)) return userId
  return allowanceOwnerOf(userId)
}
