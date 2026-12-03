// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EDITING WITH INTENT, STEP 1 (docs/video-specs/intent-editing-answer.md;
// Seb, 2026-12-03, through the local editing session: "start step 1 ... at
// one AI call per video"). Once per Video Builder video, where it is put
// together from its clips (lib/review-edit-server startAssembling): the
// director reads the joined words and chooses (lib/intent-director), the
// checks take out what breaks a rule, and what is left becomes the look
// kit's titles and progress bar. Labs (admin) first. A failed call, or a plan
// with nothing left, makes the video as before and says so; never a reason to
// stop it. Kept on the video with its key, so the video made again from the
// same words, rules and look costs nothing.

import { createAnthropicClient } from '@/lib/anthropic'
import { recordAnthropicUsage } from '@/lib/ai-usage'
import { hashText } from '@/lib/studio-rules'
import { intentSystem, INTENT_TOOL, intentInput, readIntent, keepPassing, intentToKit, soundOffRead, ctaStart, DRAWN_TODAY, type IntentWord, type IntentRules, type Structure, type KitTitle } from '@/lib/intent-director'

export const INTENT_MODEL = 'claude-sonnet-5'
/** Bumped when the prompt or the placement changes, so kept plans are made again. */
export const INTENT_VERSION = 'v1'

/** What is kept on the video (review_edits.info.intent) and shown on its card. */
export interface IntentKept {
  key: string
  at: string
  /** The titles in order: the story with the sound off. */
  read: string[]
  device: Structure
  /** Warnings left after the checks, and what the checks took out. */
  warnings: string[]
  dropped: string[]
  /** Why there is no intent on this video (the call failed, nothing passed). */
  missed?: string
  kit?: { titles: KitTitle[]; progress: { from: number; to: number; marks: Array<{ text: string; at: number }> } | null; captionsY: number | null }
}

/** The key a video's intent is kept under: its words, rules, product and look. Pure. */
export function intentKey(o: { words: IntentWord[]; rules: IntentRules; product: string; style: string }): string {
  return hashText(JSON.stringify([INTENT_VERSION, o.words.map((w) => [w.text, Math.round(w.start * 10), Math.round(w.end * 10)]), o.rules, o.product, o.style]))
}

/** The director, once: its plan checked and placed. Never throws. */
export async function runIntent(o: { words: IntentWord[]; cuts: number[]; rules: IntentRules; product: string; recent: Structure[]; seconds: number; style: string; ctaFrom?: number | null; who: { userId: string; tier: string }; kept?: IntentKept | null }): Promise<IntentKept> {
  const key = intentKey(o)
  if (o.kept && o.kept.key === key && (o.kept.kit || o.kept.missed)) return o.kept
  const at = new Date().toISOString()
  const missed = (why: string): IntentKept => ({ key, at, read: [], device: 'none', warnings: [], dropped: [], missed: why })
  if (o.words.length < 6) return missed('too few words to read for intent')
  let raw: unknown = null
  try {
    const msg = await createAnthropicClient().messages.create({
      model: INTENT_MODEL, max_tokens: 4000, system: intentSystem(DRAWN_TODAY),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      tools: [INTENT_TOOL as any], tool_choice: { type: 'tool', name: INTENT_TOOL.name },
      messages: [{ role: 'user', content: intentInput({ words: o.words, cuts: o.cuts, rules: o.rules, product: o.product, recent: o.recent }) }],
    }, { signal: AbortSignal.timeout(90_000) })
    recordAnthropicUsage(msg, { userId: o.who.userId, tier: o.who.tier, feature: 'intent_edit', model: INTENT_MODEL })
    const tool = (msg.content as Array<{ type: string; input?: unknown }>).find((b) => b.type === 'tool_use')
    raw = tool?.input ?? null
  } catch (e) {
    return missed(`the director did not answer (${e instanceof Error ? (e.name === 'TimeoutError' ? 'it took too long' : e.message.slice(0, 120)) : 'no answer'})`)
  }
  const plan = readIntent(raw)
  if (!plan) return missed('the director gave no plan MVP could read')
  const ctx = { words: o.words, cuts: o.cuts, rules: o.rules, recent: o.recent, devices: DRAWN_TODAY }
  const kept = keepPassing(plan, ctx)
  if (!kept.plan) return { ...missed('nothing the director chose passed the checks'), dropped: kept.dropped }
  const kit = intentToKit(kept.plan, o.words, { seconds: o.seconds, ctaFrom: o.ctaFrom ?? ctaStart(o.words), style: o.style })
  if (!kit.titles.length && !kit.progress) return { ...missed('nothing the director chose could be placed'), dropped: kept.dropped }
  return { key, at, read: soundOffRead(kept.plan, o.words), device: kept.plan.structure.device, warnings: kept.issues.filter((x) => x.level === 'warn').map((x) => x.text), dropped: kept.dropped, kit }
}

/** The intent's titles and bar laid into a look kit plan: they take the
 *  place of the hook title when the director chose one for the first words;
 *  the captions move down under a low title. Pure. */
export function withIntent(plan: Record<string, unknown> | null, kept: IntentKept | null): Record<string, unknown> | null {
  if (!plan || !kept?.kit) return plan
  const hookAt = kept.kit.titles.some((t) => t.from <= 0.5)
  const own = Array.isArray(plan.titles) ? (plan.titles as Array<{ from: number }>) : []
  const titles = [...(hookAt ? own.filter((t) => t.from > 0.5) : own), ...kept.kit.titles]
  const next: Record<string, unknown> = { ...plan, titles }
  if (kept.kit.progress) next.progress = kept.kit.progress
  if (kept.kit.captionsY != null && plan.captions && typeof plan.captions === 'object') next.captions = { ...(plan.captions as Record<string, unknown>), y: kept.kit.captionsY }
  return next
}

/** Run `jobs` at most `at` at a time, none started after `budgetMs`; the
 *  ones not started answer null. Never throws. */
export async function eachLimited<T>(jobs: Array<() => Promise<T>>, at: number, budgetMs: number): Promise<Array<T | null>> {
  const out: Array<T | null> = jobs.map(() => null)
  const until = Date.now() + budgetMs
  let next = 0
  const lane = async () => { while (next < jobs.length && Date.now() < until) { const i = next++; try { out[i] = await jobs[i]() } catch { out[i] = null } } }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(at, jobs.length)) }, lane))
  return out
}
