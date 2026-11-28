// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE SHOT CATALOG'S TWO LOOKS (lib/shot-catalog): one clip's stills read
// into moments and roles, and the whole set checked against the sheet
// (BEFORE and AFTER pairs, claims against the label, shots never filmed).
// Each answer is checked by lib/shot-catalog before it is used; a look that
// fails says so instead of passing for an empty clip.

import { createAnthropicClient } from '@/lib/anthropic'
import { recordAnthropicUsage } from '@/lib/ai-usage'
import { jsonIn } from '@/lib/review-edit-plan'
import { CATALOG_SYSTEM, CHECK_SYSTEM, checkAsk, readCheckReply, type CatalogCheck, type CatalogClip } from './shot-catalog'
import type { ModularScripts } from './studio-scripts'

const LOOK_MODEL = 'claude-sonnet-5'
type Who = { userId: string; tier: string | null }
const textOf = (msg: { content: Array<{ type: string; text?: string }> }) => msg.content.map((b) => (b.type === 'text' ? b.text || '' : '')).join('')

/** One clip's stills looked at: the model's answer, or null when it could not look. */
export async function lookAtClip(o: { stills: Array<{ at: number; jpg: string }>; ask: string; who: Who }): Promise<Record<string, unknown> | null> {
  if (!o.stills.length) return null
  const content: Array<Record<string, unknown>> = [{ type: 'text', text: o.ask }]
  for (const s of o.stills) {
    content.push({ type: 'text', text: `Still at ${s.at}s:` })
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: s.jpg } })
  }
  try {
    const msg = await createAnthropicClient().messages.create({
      model: LOOK_MODEL, max_tokens: 2500, system: CATALOG_SYSTEM,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      messages: [{ role: 'user', content: content as any }],
    }, { signal: AbortSignal.timeout(120_000) })
    recordAnthropicUsage(msg, { userId: o.who.userId, tier: o.who.tier, feature: 'studio_shot_catalog', model: LOOK_MODEL })
    return jsonIn(textOf(msg as never))
  } catch {
    return null
  }
}

/** The set checked as a whole, or null when the check could not run. */
export async function checkCatalog(o: { scripts: ModularScripts; clips: CatalogClip[]; who: Who }): Promise<CatalogCheck | null> {
  try {
    const msg = await createAnthropicClient().messages.create({
      model: LOOK_MODEL, max_tokens: 3000, system: CHECK_SYSTEM,
      messages: [{ role: 'user', content: checkAsk(o.scripts, o.clips) }],
    }, { signal: AbortSignal.timeout(120_000) })
    recordAnthropicUsage(msg, { userId: o.who.userId, tier: o.who.tier, feature: 'studio_catalog_check', model: LOOK_MODEL })
    const raw = jsonIn(textOf(msg as never))
    return raw ? readCheckReply(raw, o.scripts, o.clips, new Date().toISOString()) : null
  } catch {
    return null
  }
}
