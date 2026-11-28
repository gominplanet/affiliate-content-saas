// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE SHOTS OF ONE VARIATION, CHOSEN LINE BY LINE (lib/variation): the
// planner picks catalog moments for each line by its Film note and the
// method's rules; lib/variation checks the picks and lays them end to end.
// A planner that cannot run gives no picks, and the lines are laid from the
// catalog in order, said on the video.

import { createAnthropicClient } from '@/lib/anthropic'
import { recordAnthropicUsage } from '@/lib/ai-usage'
import { jsonIn } from '@/lib/review-edit-plan'
import { ROLE_PLAN_SYSTEM, rolePlanAsk, readRolePlan, type LineTime, type RolePick } from './variation'
import type { CatalogClip } from './shot-catalog'
import type { HookKind } from './shoot-sheet'

const PLAN_MODEL = 'claude-sonnet-5'

export async function planRoleShots(o: { lines: LineTime[]; clips: CatalogClip[]; hookKind: HookKind | null; pairs: Array<{ before: string; after: string }>; who: { userId: string; tier: string | null }; rules?: string }): Promise<RolePick[] | null> {
  try {
    const msg = await createAnthropicClient().messages.create({
      model: PLAN_MODEL, max_tokens: 2000, system: ROLE_PLAN_SYSTEM,
      messages: [{ role: 'user', content: rolePlanAsk(o.lines, o.clips, o.hookKind, o.pairs, o.rules) }],
    }, { signal: AbortSignal.timeout(90_000) })
    recordAnthropicUsage(msg, { userId: o.who.userId, tier: o.who.tier, feature: 'studio_role_shots', model: PLAN_MODEL })
    const picks = readRolePlan(jsonIn((msg.content as Array<{ type: string; text?: string }>).map((b) => (b.type === 'text' ? b.text || '' : '')).join('')), o.lines, o.clips)
    return picks.length ? picks : null
  } catch {
    return null
  }
}
