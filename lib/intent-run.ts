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
import type { FaceSample } from '@/lib/face-map'
import { packWords, type PackedWords } from '@/lib/intent-review'
import { recordAnthropicUsage } from '@/lib/ai-usage'
import { hashText } from '@/lib/studio-rules'
import { intentSystem, INTENT_TOOL, intentInput, readIntent, keepPassing, intentToKit, soundOffRead, ctaStart, atIntensity, withEdits, cleanTitles, titleWarnings, CLEAN_NOTE, DRAWN_TODAY, DEFAULT_INTENSITY, INTENSITY_WORDS, type IntentWord, type IntentRules, type Structure, type KitTitle, type KitMoves, type KitChecklist, type KitCue, type IntentPlan, type Intensity, type IntentEdit, type SLOTS } from '@/lib/intent-director'

export const INTENT_MODEL = 'claude-sonnet-5'
/** Bumped when the prompt changes, so kept plans are made again. v2
 *  (2026-12-03, step 2): every device drawable, planned at full strength.
 *  v3 (2026-12-08): the overlays, an arrow at the product, a call to action
 *  mid-video and reaction stickers. */
export const INTENT_VERSION = 'v3'

/** What the member changed on the video's card (step 7): how much shows, and
 *  their own edits to the director's moments. Kept across makes; edits go
 *  when the words change (they point at the old plan's moments). */
export interface IntentMember { intensity?: Intensity; edits?: IntentEdit[] }

/** What is kept on the video (review_edits.info.intent) and shown on its card. */
export interface IntentKept {
  key: string
  at: string
  /** The director's plan after the checks, at full strength: what every level and edit is made from, with no new call. */
  plan?: IntentPlan
  /** The titles in order at the level shown: the story with the sound off. */
  read: string[]
  device: Structure
  /** Warnings left after the checks, and what the checks or the placement took out. */
  warnings: string[]
  dropped: string[]
  /** Why there is no intent on this video (the call failed, nothing passed, nothing at this level). */
  missed?: string
  /** The call itself failed (it is tried again the next time the video is made). */
  failed?: boolean
  /** The level shown, and the member's own choices. */
  intensity?: Intensity
  /** How the titles were placed: off the face from the clips' face maps, or in their usual spots and why (lib/face-map facesSaid). */
  placedBy?: string
  /** The video's words, small, so its card shows the read and the beat map as the member changes things (lib/intent-review). */
  words?: PackedWords
  member?: IntentMember
  kit?: { titles: KitTitle[]; progress: { from: number; to: number; marks: Array<{ text: string; at: number }> } | null; checklist?: KitChecklist | null; cues?: KitCue[]; captionsY: number | null; moves?: KitMoves | null }
}

/** The key a video's intent is kept under: its words, rules and product (not
 *  its look or level, which are applied after the call). Pure. */
export function intentKey(o: { words: IntentWord[]; rules: IntentRules; product: string; broll?: IntentScreen }): string {
  // What is on screen joins the key only when it was seen (lib/set-eyes), so plans kept without it stay kept.
  const seen = o.broll?.length ? [o.broll.map((b) => [b.shows, Math.round(b.from * 10), Math.round(b.to * 10)])] : []
  return hashText(JSON.stringify([INTENT_VERSION, o.words.map((w) => [w.text, Math.round(w.start * 10), Math.round(w.end * 10)]), o.rules, o.product, ...seen]))
}

/** What is on screen through the video, as MVP saw it one picture a second (lib/set-eyes). */
export type IntentScreen = Array<{ clip: string; shows: string; from: number; to: number }>

/** The level a video shows: the member's choice on its card, else the look's, else Story. Pure. */
export function intensityOf(kept: IntentKept | null | undefined, chosen: unknown): Intensity {
  const ok = (v: unknown): v is Intensity => typeof v === 'string' && v in INTENSITY_WORDS
  return ok(kept?.member?.intensity) ? kept!.member!.intensity! : ok(chosen) ? chosen : DEFAULT_INTENSITY
}

/** The two title warnings (lib/intent-director titleWarnings), said again for what shows; and the warning
 *  about the director's inserts, kept on videos made before 2026-12-11, which no video draws. */
const TITLE_WARNING = /repeats what is said at that moment, so it reads as a second caption|seconds is busy \(3 to 5 per 30 seconds\)|near a cut in the take, so its jump cut shows/

/** A kept plan shown at a level with the member's edits: placed, read with the
 *  sound off, what an edit broke taken out and said. No model call. Pure. */
export function shapeKept(kept: IntentKept, o: { words: IntentWord[]; cuts: number[]; rules: IntentRules; recent: Structure[]; seconds: number; style: string; ctaFrom?: number | null; intensity: Intensity; product?: string; slots?: Partial<typeof SLOTS>; focus?: { x: number; y: number } | null; faces?: FaceSample[] | null }): IntentKept {
  if (!kept.plan) return { ...kept, read: [], kit: undefined, intensity: o.intensity }
  // The member's edits are checked like the director's moments (a word the brand bans is not shown, and said).
  const edited = withEdits(kept.plan, kept.member?.edits)
  const ctx = { words: o.words, cuts: o.cuts, rules: o.rules, recent: o.recent, devices: DRAWN_TODAY, product: o.product }
  const checked = kept.member?.edits?.length ? keepPassing(edited, ctx) : { plan: edited, dropped: [] as string[] }
  const level = checked.plan ? atIntensity(checked.plan, o.words, o.intensity) : null
  // THE TITLES KEPT CLEAN (Seb, 2026-12-11: "make the title avoid warnings"; lib/intent-director cleanTitles):
  // a title that repeats the voice, and titles past busy, left out of what shows and said. The member's own
  // changes stay (a moment the edits made new is theirs).
  const original = new Set(kept.plan.moments)
  const tidy = level ? cleanTitles(level, o.words, (m) => !original.has(m)) : null
  const shown = tidy ? tidy.plan : null
  // The title warnings said for what shows, not for the whole plan.
  const warnings = [...(kept.warnings ?? []).filter((w) => !TITLE_WARNING.test(w)), ...(shown ? titleWarnings(shown, o.words) : [])]
  const base = { ...kept, intensity: o.intensity, warnings }
  const dropped = [...kept.dropped.filter((d) => !d.startsWith('Your change: ') && !d.startsWith(CLEAN_NOTE)), ...checked.dropped.map((d) => `Your change: ${d}`), ...(tidy?.notes ?? [])]
  if (!shown || !shown.moments.length) return { ...base, dropped, read: [], kit: undefined, missed: `nothing the director chose shows at ${INTENSITY_WORDS[o.intensity].name}` }
  const kit = intentToKit(shown, o.words, { seconds: o.seconds, ctaFrom: o.ctaFrom ?? ctaStart(o.words), style: o.style, slots: o.slots, focus: o.focus, faces: o.faces })
  // Shaped again on each make (and again with the faces), so a note is said once.
  const all = [...new Set([...dropped, ...kit.notes])]
  if (!kit.titles.length && !kit.progress && !kit.checklist && !kit.cues.length && !kit.moves) return { ...base, dropped: all, read: [], kit: undefined, missed: 'nothing the director chose could be placed' }
  return { ...base, missed: undefined, dropped: all, read: soundOffRead(shown, o.words), kit: { titles: kit.titles, progress: kit.progress, checklist: kit.checklist, cues: kit.cues, captionsY: kit.captionsY, moves: kit.moves } }
}

/** The director, once per video's words: its plan checked, then shown at the
 *  video's level with the member's edits. A plan already kept for the same
 *  words is shaped again without a call. Never throws. */
export async function runIntent(o: { words: IntentWord[]; cuts: number[]; rules: IntentRules; product: string; recent: Structure[]; seconds: number; style: string; ctaFrom?: number | null; who: { userId: string; tier: string }; kept?: IntentKept | null; intensity?: Intensity; slots?: Partial<typeof SLOTS>; focus?: { x: number; y: number } | null; learned?: string[]; broll?: IntentScreen }): Promise<IntentKept> {
  const key = intentKey(o)
  const intensity = o.intensity ?? intensityOf(o.kept, null)
  const shape = (k: IntentKept) => ({ ...shapeKept(k, { ...o, intensity }), words: packWords(o.words) })
  // Kept for the same words: shaped again, no call. A call that failed is tried again; a plan with nothing that passed is not.
  if (o.kept && o.kept.key === key && (o.kept.plan || (o.kept.missed && !o.kept.failed))) return o.kept.plan ? shape(o.kept) : o.kept
  // New words: the member's level stays, edits to the old plan's moments go.
  const member: IntentMember | undefined = o.kept?.member?.intensity ? { intensity: o.kept.member.intensity } : undefined
  const at = new Date().toISOString()
  const missed = (why: string): IntentKept => ({ key, at, read: [], device: 'none', warnings: [], dropped: [], missed: why, ...(member ? { member } : {}) })
  if (o.words.length < 6) return missed('too few words to read for intent')
  let raw: unknown = null
  try {
    const msg = await createAnthropicClient().messages.create({
      model: INTENT_MODEL, max_tokens: 4000, system: intentSystem(DRAWN_TODAY),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      tools: [INTENT_TOOL as any], tool_choice: { type: 'tool', name: INTENT_TOOL.name },
      messages: [{ role: 'user', content: intentInput({ words: o.words, cuts: o.cuts, rules: o.rules, product: o.product, recent: o.recent, learned: o.learned, broll: o.broll }) }],
    }, { signal: AbortSignal.timeout(75_000) })
    recordAnthropicUsage(msg, { userId: o.who.userId, tier: o.who.tier, feature: 'intent_edit', model: INTENT_MODEL })
    const tool = (msg.content as Array<{ type: string; input?: unknown }>).find((b) => b.type === 'tool_use')
    raw = tool?.input ?? null
  } catch (e) {
    return { ...missed(`the director did not answer (${e instanceof Error ? (e.name === 'TimeoutError' ? 'it took too long' : e.message.slice(0, 120)) : 'no answer'})`), failed: true }
  }
  const plan = readIntent(raw)
  if (!plan) return missed('the director gave no plan MVP could read')
  const ctx = { words: o.words, cuts: o.cuts, rules: o.rules, recent: o.recent, devices: DRAWN_TODAY, product: o.product }
  const kept = keepPassing(plan, ctx)
  if (!kept.plan) return { ...missed('nothing the director chose passed the checks'), dropped: kept.dropped }
  return shape({ key, at, plan: kept.plan, read: [], device: kept.plan.structure.device, warnings: kept.issues.filter((x) => x.level === 'warn').map((x) => x.text), dropped: kept.dropped, ...(member ? { member } : {}) })
}

/** The intent's titles and bar laid into a look kit plan: they take the
 *  place of the hook title when the director chose one for the first words;
 *  the captions move down under a low title. Pure. */
export function withIntent(plan: Record<string, unknown> | null, kept: IntentKept | null): Record<string, unknown> | null {
  if (!plan || !kept?.kit) return plan
  const hookAt = kept.kit.titles.some((t) => t.from <= 0.5)
  const own = Array.isArray(plan.titles) ? (plan.titles as Array<{ from: number }>) : []
  // Nothing of the director's is up under the end cue (it is where the captions move up to): each ends before it.
  const cueAt = plan.cta && typeof plan.cta === 'object' && Number.isFinite(Number((plan.cta as { from?: unknown }).from)) ? Number((plan.cta as { from: number }).from) - 0.1 : Infinity
  const mine = kept.kit.titles.filter((t) => t.from < cueAt - 0.4).map((t) => (t.to > cueAt ? { ...t, to: Math.round(cueAt * 100) / 100 } : t))
  const titles = [...(hookAt ? own.filter((t) => t.from > 0.5) : own), ...mine]
  const next: Record<string, unknown> = { ...plan, titles }
  if (kept.kit.checklist && kept.kit.checklist.from < cueAt - 0.4) next.checklist = { ...kept.kit.checklist, to: Math.min(kept.kit.checklist.to, Math.round(cueAt * 100) / 100) }
  if (kept.kit.progress && kept.kit.progress.from < cueAt - 0.4) next.progress = { ...kept.kit.progress, to: Math.min(kept.kit.progress.to, Math.round(cueAt * 100) / 100), marks: kept.kit.progress.marks.filter((m) => m.at < cueAt) }
  // Calls to action mid-video, each over before the end cue.
  const cues = (kept.kit.cues ?? []).filter((c) => c.from < cueAt - 0.4).map((c) => (c.to > cueAt ? { ...c, to: Math.round(cueAt * 100) / 100 } : c))
  if (cues.length) next.cues = cues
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

/** The grade split and the punches as the video server says it drew them,
 *  against what was asked: drawn, or not drawn and said (a server from before
 *  step 2 draws neither). Empty when none was asked. Pure. */
/** The editor's kit with the moves the member turned off taken out (Seb, 2026-12-11: give people the option to turn
 *  things off): no punch-ins, or no black and white. Everything downstream (what is drawn, the sound effects on them,
 *  what the video says it drew) reads this, so it never claims a move it was told to leave out. Pure. */
export function movesKept(kept: IntentKept | null, on: { punches: boolean; mono: boolean }): IntentKept | null {
  const m = kept?.kit?.moves
  if (!kept || !kept.kit || !m || (on.punches && on.mono)) return kept
  const mono = on.mono ? m.mono : null
  const punches = on.punches ? m.punches : []
  return { ...kept, kit: { ...kept.kit, moves: mono || punches.length ? { ...m, mono, punches } : null } }
}

export function movesSaid(asked: KitMoves | null | undefined, back: unknown): string {
  if (!asked || (!asked.mono && !asked.punches.length)) return ''
  const b = back && typeof back === 'object' ? (back as { mono?: unknown; punches?: unknown }) : null
  if (!b) return ' The black and white and the punch zooms were not drawn: MVP\u2019s video server is being updated.'
  const parts: string[] = []
  const until = Number(b.mono)
  if (asked.mono) parts.push(Number.isFinite(until) && b.mono != null ? `black and white until ${until.toFixed(1)} s, then colour` : 'no black and white (the server left it out)')
  const n = Array.isArray(b.punches) ? b.punches.length : 0
  if (asked.punches.length) parts.push(n ? `${n} punch ${n === 1 ? 'zoom' : 'zooms'} on ${n === 1 ? 'its word' : 'their words'}` : 'no punch zooms (the server left them out)')
  return ` Picture: ${parts.join('; ')}.`
}

/** The seconds of a video's stills sheet (spec section 12: "one frame 0.7 s
 *  into each treatment"): each title the editor placed, and 0.3 s after the
 *  colour comes back; at most 8, in order, inside the video. Pure. */
export function stillsAt(kit: NonNullable<IntentKept['kit']>, seconds: number): number[] {
  const r = (x: number) => Math.round(x * 100) / 100
  const ts = [...kit.titles.filter((t) => t.style !== 'confetti').map((t) => r(Math.min(t.to - 0.05, t.from + 0.7))), ...(kit.cues ?? []).map((c) => r(Math.min(c.to - 0.05, c.from + 0.7))), ...(kit.checklist ? [r(kit.checklist.items[kit.checklist.items.length - 1].at + 0.7)] : []), ...(kit.moves?.mono ? [r(kit.moves.mono.until + 0.3)] : [])]
  return [...new Set(ts)].filter((t) => t >= 0 && t < seconds - 0.05).sort((a, b) => a - b).slice(0, 8)
}
