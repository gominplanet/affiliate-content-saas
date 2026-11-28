// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE SHOOT SHEET'S TWO READS BY THE EDITOR (lib/shoot-sheet): the brand's
// sheet copied word for word into the set's scripts, and every hook and body
// pair read as one script (the KB01 rule). Each answer is checked by
// lib/shoot-sheet before it is used; a read that fails says so, and the pair
// check falls back to the hooks' words, never to "every pair works".

import { createAnthropicClient } from '@/lib/anthropic'
import { recordAnthropicUsage } from '@/lib/ai-usage'
import { jsonIn } from '@/lib/review-edit-plan'
import { PAIR_SYSTEM, SHEET_READ_SYSTEM, pairAsk, readPairCheck, readSheetReply, type PairCheck, type SheetFacts } from './shoot-sheet'
import type { ModularScripts, VideoType } from './studio-scripts'

const SHEET_MODEL = 'claude-sonnet-5'
type Who = { userId: string; tier: string | null }
const textOf = (msg: { content: Array<{ type: string; text?: string }> }) => msg.content.map((b) => (b.type === 'text' ? b.text || '' : '')).join('')

/** The brand's sheet as the set's scripts, or why not. */
export async function readBrandSheet(o: { text: string; type: VideoType; from: string; who: Who }): Promise<{ scripts: ModularScripts; facts: SheetFacts } | { error: string }> {
  try {
    const msg = await createAnthropicClient().messages.create({
      model: SHEET_MODEL, max_tokens: 6000, system: SHEET_READ_SYSTEM,
      messages: [{ role: 'user', content: `THE SHOOT SHEET:\n${o.text.slice(0, 40000)}` }],
    }, { signal: AbortSignal.timeout(150_000) })
    recordAnthropicUsage(msg, { userId: o.who.userId, tier: o.who.tier, feature: 'studio_sheet_read', model: SHEET_MODEL })
    const got = readSheetReply(textOf(msg as never), o.text, o.type, o.from, new Date().toISOString())
    return got ?? { error: 'MVP read the sheet but found no hook and body in it. Check that it is the shoot sheet, or paste its text.' }
  } catch (e) {
    return { error: `MVP could not read the sheet: ${e instanceof Error ? e.message.slice(0, 160) : 'no answer'}. Try again.` }
  }
}

/** Every hook and body pair read as one script (the KB01 rule). */
export async function checkPairs(o: { scripts: ModularScripts; product: string; who: Who; rules?: string }): Promise<PairCheck> {
  const at = new Date().toISOString()
  try {
    const msg = await createAnthropicClient().messages.create({
      model: SHEET_MODEL, max_tokens: 4000, system: PAIR_SYSTEM,
      messages: [{ role: 'user', content: pairAsk(o.scripts, o.product, o.rules) }],
    }, { signal: AbortSignal.timeout(120_000) })
    recordAnthropicUsage(msg, { userId: o.who.userId, tier: o.who.tier, feature: 'studio_pair_check', model: SHEET_MODEL })
    return readPairCheck(jsonIn(textOf(msg as never)), o.scripts, at)
  } catch {
    return readPairCheck(null, o.scripts, at)
  }
}
