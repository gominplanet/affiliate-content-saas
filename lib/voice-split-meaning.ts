// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ONE RECORDING READ LIKE AN EDITOR WOULD (Seb, 2026-11-28: "If a user wants
// to just record any type of voice, MVP should be able to take the context of
// the voiceover and the context of the videos and be able to match them and
// edit that together like a professional editor"). The recording's phrases,
// with the set's scripts as a hint only, go to the model, which says which
// phrases open a video, which carry its middle and which close it. Its answer
// is checked by lib/voice-split (partsFromMeaning): only phrases that exist,
// in order, never overlapping. No result (and why) when it cannot run, so the
// caller falls back, says so, and never turns the voice away.

import { createAnthropicClient } from '@/lib/anthropic'
import { recordAnthropicUsage } from '@/lib/ai-usage'
import { jsonIn } from '@/lib/review-edit-plan'
import { MEANING_SYSTEM, meaningAsk, partsFromMeaning, partsFromScripts, phrasesOf, type HeardWord, type SplitResult } from './voice-split'
import type { ModularScripts } from './studio-scripts'

const MEANING_MODEL = 'claude-sonnet-5'

export async function splitByMeaning(o: { words: HeardWord[]; scripts: ModularScripts | null | undefined; product?: string | null; duration: number; who: { userId: string; tier: string | null } }): Promise<{ result: SplitResult | null; why?: string }> {
  const phrases = phrasesOf(o.words)
  if (!phrases.length) return { result: null, why: 'it heard no sentences to read' }
  const parts = partsFromScripts(o.scripts)
  // ASKED TWICE BEFORE GIVING UP (Seb, 2026-12-12: one CTA found in a long
  // take, the hook and the body missed, and nothing said about why): an
  // answer that did not come, could not be read or held no part is asked
  // for once more, and the last reason is given back to be said on the page.
  let why = 'the AI editor gave no answer'
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const msg = await createAnthropicClient().messages.create({
        model: MEANING_MODEL, max_tokens: 4000, system: MEANING_SYSTEM,
        messages: [{ role: 'user', content: meaningAsk(phrases, parts, o.product) }],
      }, { signal: AbortSignal.timeout(70_000), maxRetries: 1 })
      recordAnthropicUsage(msg, { userId: o.who.userId, tier: o.who.tier, feature: 'studio_voice_split', model: MEANING_MODEL })
      const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
      const raw = jsonIn(text)
      if (!raw) { why = msg.stop_reason === 'max_tokens' ? 'the AI editor\u2019s answer was cut short' : msg.stop_reason === 'refusal' ? 'the AI editor would not read it' : 'the AI editor\u2019s answer could not be read'; continue }
      const r = partsFromMeaning(raw, o.words, phrases, parts, o.duration)
      if (r.found.length) return { result: r }
      why = 'the AI editor found no hook, body or CTA in what you said'
    } catch (e) {
      const m = e instanceof Error ? `${e.name} ${e.message}` : ''
      why = /timeout|timed out|abort/i.test(m) ? 'the AI editor did not answer in time' : 'the AI editor could not be reached'
    }
  }
  return { result: null, why }
}
