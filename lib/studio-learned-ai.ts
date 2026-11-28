// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE LAST LOOK AS A VIEWER (lib/studio-learned): the QA sheet and the words
// of a finished variation read by the model, its answer checked before use.
// The sheet is fetched with a deadline; a look that cannot run says so.

import { createAnthropicClient } from '@/lib/anthropic'
import { recordAnthropicUsage } from '@/lib/ai-usage'
import { jsonIn } from '@/lib/review-edit-plan'
import { VIEWER_SYSTEM, viewerAsk, readViewer, type LearnedRule } from './studio-learned'

const VIEW_MODEL = 'claude-sonnet-5'

export async function watchAsViewer(o: { sheetUrl: string; words: string; hook: string; offer: string; rules: LearnedRule[]; who: { userId: string; tier: string | null } }): Promise<{ pass: boolean; problems: string[] } | null> {
  try {
    const r = await fetch(o.sheetUrl, { signal: AbortSignal.timeout(20_000) })
    if (!r.ok) return null
    const jpg = Buffer.from(await r.arrayBuffer()).toString('base64')
    const msg = await createAnthropicClient().messages.create({
      model: VIEW_MODEL, max_tokens: 800, system: VIEWER_SYSTEM,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpg } }, { type: 'text', text: viewerAsk(o) }] as any }],
    }, { signal: AbortSignal.timeout(60_000) })
    recordAnthropicUsage(msg, { userId: o.who.userId, tier: o.who.tier, feature: 'studio_viewer_check', model: VIEW_MODEL })
    return readViewer(jsonIn((msg.content as Array<{ type: string; text?: string }>).map((b) => (b.type === 'text' ? b.text || '' : '')).join('')))
  } catch {
    return null
  }
}
