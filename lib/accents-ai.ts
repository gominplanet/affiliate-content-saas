// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE WORDS OF THE ACCENTS, PICKED BY THE EDITOR (lib/accents): one demo
// phrase, the hook's key words, the old way a "this instead" hook replaces.
// Checked by lib/accents; when the pick cannot run there are no word
// accents, and the offer and the shapes still go on.

import { createAnthropicClient } from '@/lib/anthropic'
import { recordAnthropicUsage } from '@/lib/ai-usage'
import { jsonIn } from '@/lib/review-edit-plan'
import { ACCENT_SYSTEM, accentAsk, readAccents, type AccentPick } from './accents'
import type { LineTime } from './variation'

const ACCENT_MODEL = 'claude-haiku-4-5-20251001'

export async function pickAccents(o: { lines: LineTime[]; who: { userId: string; tier: string | null } }): Promise<AccentPick> {
  try {
    const msg = await createAnthropicClient().messages.create({
      model: ACCENT_MODEL, max_tokens: 400, system: ACCENT_SYSTEM,
      messages: [{ role: 'user', content: accentAsk(o.lines) }],
    }, { signal: AbortSignal.timeout(45_000) })
    recordAnthropicUsage(msg, { userId: o.who.userId, tier: o.who.tier, feature: 'studio_accents', model: ACCENT_MODEL })
    return readAccents(jsonIn((msg.content as Array<{ type: string; text?: string }>).map((b) => (b.type === 'text' ? b.text || '' : '')).join('')), o.lines)
  } catch {
    return {}
  }
}
