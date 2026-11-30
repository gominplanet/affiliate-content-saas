// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// The account's TRYBE MVP Plus plan, read on the server (lib/trybe-plan). A
// database without the plan's columns yet, or a read that fails, reads as no
// plan: TRYBE MVP Free, never a paid plan granted by mistake.

import { trybePlanOf } from '@/lib/trybe-plan'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

export async function trybePlanFor(db: Db, userId: string): Promise<'month' | 'year' | null> {
  if (!userId) return null
  try {
    const { data, error } = await db.from('integrations').select('trybe_plan, trybe_plan_status').eq('user_id', userId).maybeSingle()
    if (error) return null
    return trybePlanOf(data as Record<string, unknown> | null)
  } catch {
    return null
  }
}

/** Whether the plan's columns exist yet, asked once per server. */
let columnsKnown: boolean | null = null
export async function trybePlanColumns(db: Db): Promise<boolean> {
  if (columnsKnown !== null) return columnsKnown
  try {
    const { error } = await db.from('integrations').select('trybe_plan').limit(1)
    columnsKnown = !error
  } catch {
    columnsKnown = false
  }
  return columnsKnown
}
