// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// The first-week quarter (lib/intro-allowance), for the routes that read a cap
// without the member's integrations row in hand: Clip Factory, YouTube
// Co-Pilot, Photobooth and the AI ceiling (Seb, 2026-12-16: "Cut the free
// week to a quarter", so every monthly allowance the copy names is cut, not
// only the seven that lib/tier effectiveCap covered).

import { createAdminClient } from '@/lib/supabase/admin'

/** When this member's subscription started (migration 439), or null. Read
 *  with '*' so a database without the column answers null, not an error, and
 *  a read that fails answers null too: a member is never held back by a date
 *  we could not read. */
export async function subscribedAtFor(userId: string): Promise<string | null> {
  try {
    const admin = createAdminClient()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await (admin as any).from('integrations').select('*').eq('user_id', userId).maybeSingle()
    const v = (data as { subscribed_at?: string | null } | null)?.subscribed_at
    return typeof v === 'string' && v ? v : null
  } catch { return null }
}
