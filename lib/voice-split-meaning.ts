// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ONE RECORDING READ LIKE AN EDITOR WOULD (Seb, 2026-11-28: "If a user wants
// to just record any type of voice, MVP should be able to take the context of
// the voiceover and the context of the videos and be able to match them and
// edit that together like a professional editor"). The recording's phrases,
// with the set's scripts as a hint only, go to the model, which says which
// phrases open a video, which carry its middle and which close it. Its answer
// is checked by lib/voice-split (partsFromMeaning): only phrases that exist,
// in order, never overlapping. Null when it cannot run, so the caller falls
// back to the recording's shape and never turns the voice away.

import { createAnthropicClient } from '@/lib/anthropic'
import { recordAnthropicUsage } from '@/lib/ai-usage'
import { jsonIn } from '@/lib/review-edit-plan'
import { MEANING_SYSTEM, meaningAsk, partsFromMeaning, partsFromScripts, phrasesOf, type HeardWord, type SplitResult } from './voice-split'
import type { ModularScripts } from './studio-scripts'

const MEANING_MODEL = 'claude-sonnet-5'

export async function splitByMeaning(o: { words: HeardWord[]; scripts: ModularScripts | null | undefined; product?: string | null; duration: number; who: { userId: string; tier: string | null } }): Promise<SplitResult | null> {
  const phrases = phrasesOf(o.words)
  if (!phrases.length) return null
  const parts = partsFromScripts(o.scripts)
  try {
    const msg = await createAnthropicClient().messages.create({
      model: MEANING_MODEL, max_tokens: 3000, system: MEANING_SYSTEM,
      messages: [{ role: 'user', content: meaningAsk(phrases, parts, o.product) }],
    }, { signal: AbortSignal.timeout(75_000) })
    recordAnthropicUsage(msg, { userId: o.who.userId, tier: o.who.tier, feature: 'studio_voice_split', model: MEANING_MODEL })
    const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
    const r = partsFromMeaning(jsonIn(text), o.words, phrases, parts, o.duration)
    return r.found.length ? r : null
  } catch {
    return null
  }
}
