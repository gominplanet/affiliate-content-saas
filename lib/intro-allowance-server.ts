// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// The first-week quarter (lib/intro-allowance), for the routes that read a cap
// without the member's integrations row in hand: Clip Factory, YouTube
// Co-Pilot, Photobooth and the AI ceiling (Seb, 2026-12-16: "Cut the free
// week to a quarter", so every monthly allowance the copy names is cut, not
// only the seven that lib/tier effectiveCap covered).

import { createAdminClient } from '@/lib/supabase/admin'
import { introStart } from '@/lib/intro-allowance'

/** When this member's subscription started (migration 439), or null. Read
 *  with '*' so a database without the column answers null, not an error, and
 *  a read that fails answers null too: a member is never held back by a date
 *  we could not read. */
export async function subscribedAtFor(userId: string): Promise<string | null> {
  // introStart: null for a yearly plan, which gets the full month from day 1.
  return introStart(await integrationsRowFor(userId))
}

/** This member's integrations row, read with '*', or null when it cannot be
 *  read. For callers that need the subscription's dates and plan together
 *  (lib/ai-spend reads its billing month, first week and plan from one row). */
export async function integrationsRowFor(userId: string): Promise<Record<string, unknown> | null> {
  try {
    const admin = createAdminClient()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await (admin as any).from('integrations').select('*').eq('user_id', userId).maybeSingle()
    return data && typeof data === 'object' ? (data as Record<string, unknown>) : null
  } catch { return null }
}
