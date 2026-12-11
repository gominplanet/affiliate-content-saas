// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE MEMBER'S REVIEW OF WHAT THE DIRECTOR CHOSE (editing with intent, step 7;
// intent-editing-prompt.md section 13: "Show the beat map as coloured spans
// over the transcript ... each with its proposed treatment. The member can
// accept it, swap the device, edit the text, or remove it. Show the
// sound-off read ... before a render is spent. An intensity setting ... Log
// every change a member makes to a treatment. When the same change repeats,
// it becomes a rule, the way every rule in our CLAUDE.md came from a note on a
// render").
//
// The rows on a video's card, the read with the sound off as the member
// changes things (before anything is made), the changes cleaned, logged, and
// read back into rules the director follows on the creator's next videos.
// Pure and free of server code, so the card uses it too (tested in
// scripts/test-intent-review.ts).

import { withEdits, atIntensity, levelsOf, soundOffRead, cleanTitles, INTENT_TITLE_STYLES, CTA_STYLES, REACT_KINDS, INTENSITIES, type IntentPlan, type IntentWord, type IntentEdit, type Intensity, type MomentDevice, type BeatType } from './intent-director'

/** The video's words, kept small on the video (text, start, end), so its card can show the read and the beat map without the clips. */
export type PackedWords = Array<[string, number, number]>
export const packWords = (ws: IntentWord[]): PackedWords => ws.map((w) => [w.text, Math.round(w.start * 1000) / 1000, Math.round(w.end * 1000) / 1000])
export const unpackWords = (p: PackedWords | null | undefined): IntentWord[] => (Array.isArray(p) ? p.filter((x) => Array.isArray(x) && x.length === 3).map(([text, start, end]) => ({ text: String(text), start: Number(start), end: Number(end) })) : [])

/** Each device as the member reads it. */
export const DEVICE_WORDS: Record<MomentDevice, string> = {
  title: 'Title', label_pair: 'Before and after label', strike: 'Strike', tag: 'List tag', progress: 'Progress mark', counter: 'Counter',
  bubble: 'Question card', stamp: 'Stamp', punch: 'Punch zoom', grade_split: 'Black and white',
  check: 'Checklist item', lower: 'Lower third', pass: 'Boarding pass', gift: 'Gift tag', confetti: 'Confetti',
  arrow: 'Arrow at the product', cta: 'Call to action', react: 'Reaction sticker',
}
/** Each beat's colour on the beat map (the shape of what is said). */
export const BEAT_COLOURS: Partial<Record<BeatType, string>> = {
  before_after: '#7c3aed', old_new: '#7c3aed', myth_truth: '#db2777', list: '#0891b2', steps: '#0891b2', question: '#d97706',
  number: '#16a34a', twist: '#dc2626', verdict: '#dc2626', named_thing: '#2563eb', pointer: '#2563eb', demo: '#2563eb', claim_terms: '#64748b',
}

/** One of the director's moments on the card. */
export interface ReviewRow {
  i: number
  at: number
  device: MomentDevice
  name: string
  style: string | null
  /** The level it first shows at, and whether it shows at the video's level. */
  level: Intensity
  shows: boolean
  /** Left out by MVP to keep the titles clean (lib/intent-director cleanTitles): it repeats the voice, or
   *  the video was busy. A change to it makes it the member's, and it shows. */
  cleaned: 'repeat' | 'busy' | null
  text: string
  sub: string | null
  /** The other half of its pair, by row, when it has one (taking one out takes both). */
  pairWith: number | null
  /** What the member changed: taken out, or new words. */
  removed: boolean
  edited: boolean
  /** What may be swapped: a plain title for a stamp, a title's style. */
  swap: Array<'title' | 'stamp'>
  styles: string[]
}

/** The rows of a video's card: every moment the director chose, in time
 *  order, with the member's changes on them. Pure. */
export function reviewRows(plan: IntentPlan, words: IntentWord[], level: Intensity, edits: IntentEdit[] | null | undefined): ReviewRow[] {
  const lv = levelsOf(plan, words)
  const last = new Map<number, IntentEdit>()
  for (const e of edits ?? []) last.set(e.i, { ...(last.get(e.i) ?? { i: e.i, at: e.at }), ...e })
  const gonePairs = new Set([...last.values()].filter((e) => e.remove && plan.moments[e.i]?.pair).map((e) => plan.moments[e.i].pair!))
  const RANK: Record<Intensity, number> = { clean: 0, story: 1, bold: 2 }
  // What MVP leaves out to keep the titles clean at this level, as the video is made (lib/intent-run shapeKept).
  const cleaned = new Map(shownAt(plan, words, level, edits).out.map((x) => [plan.moments.indexOf(x.m), x.why]))
  return plan.moments.map((m, i) => {
    const e = last.get(i)
    const device = e?.device && !m.pair && (m.device === 'title' || m.device === 'stamp') ? e.device : m.device
    const level0 = lv.get(m) ?? 'story'
    const other = m.pair ? plan.moments.findIndex((o, k) => k !== i && o.pair === m.pair) : -1
    return {
      i, at: Math.round((m.word_i === 0 ? Math.min(0.1, words[0]?.start ?? 0.1) : words[m.word_i]?.start ?? 0) * 10) / 10,
      device, name: DEVICE_WORDS[device], style: (e?.style ?? m.style) || null,
      level: level0, shows: RANK[level0] <= RANK[level] && !cleaned.has(i), cleaned: cleaned.get(i) ?? null,
      text: e?.text ?? m.text, sub: (e?.sub ?? m.sub) || null, pairWith: other >= 0 ? other : null,
      removed: !!e?.remove || (!!m.pair && gonePairs.has(m.pair)), edited: !!e && (e.text != null || e.sub != null || !!e.device || !!e.style),
      swap: !m.pair && (m.device === 'title' || m.device === 'stamp') ? ['title', 'stamp'] as Array<'title' | 'stamp'> : [],
      // A title's style, a call to action's look (flashing words or a cue), a reaction's kind.
      styles: device === 'title' && !m.pair ? [...INTENT_TITLE_STYLES] : device === 'cta' ? [...CTA_STYLES] : device === 'react' ? [...REACT_KINDS] : [],
    }
  }).sort((a, b) => a.at - b.at || a.i - b.i)
}

/** What a viewer with the sound off would read, with these changes at this level, before anything is made. Pure. */
export function previewRead(plan: IntentPlan, words: IntentWord[], level: Intensity, edits: IntentEdit[] | null | undefined): string[] {
  return soundOffRead(shownAt(plan, words, level, edits).plan, words)
}
/** What shows at a level with the member's edits, the titles kept clean as the video is made (a moment the
 *  edits made new is the member's, and stays). Pure. */
function shownAt(plan: IntentPlan, words: IntentWord[], level: Intensity, edits: IntentEdit[] | null | undefined) {
  const original = new Set(plan.moments)
  return cleanTitles(atIntensity(withEdits(plan, edits), words, level), words, (m) => !original.has(m))
}

const clean = (v: unknown, max = 60) => (typeof v === 'string' ? v.replace(/[\u2013\u2014]/g, ', ').replace(/\s+/g, ' ').trim().slice(0, max) : null)

/** The member's changes as sent, cleaned: only moments the plan has, words
 *  without dashes and at most 60 characters, a swap only where one is
 *  offered; a change that changes nothing is dropped. Pure. */
export function cleanEdits(raw: unknown, plan: IntentPlan, at: string): IntentEdit[] {
  const out: IntentEdit[] = []
  for (const r of Array.isArray(raw) ? raw.slice(0, 80) : []) {
    if (!r || typeof r !== 'object') continue
    const o = r as Record<string, unknown>
    const i = Number(o.i)
    const m = Number.isInteger(i) ? plan.moments[i] : undefined
    if (!m) continue
    const e: IntentEdit = { i, at }
    if (o.remove === true) e.remove = true
    const text = clean(o.text)
    if (text != null && text !== m.text && (text || m.device === 'punch')) e.text = text
    const sub = clean(o.sub)
    if (sub != null && sub !== (m.sub ?? '')) e.sub = sub
    if ((o.device === 'title' || o.device === 'stamp') && o.device !== m.device && !m.pair && (m.device === 'title' || m.device === 'stamp')) e.device = o.device
    if (typeof o.style === 'string' && (INTENT_TITLE_STYLES as readonly string[]).includes(o.style) && o.style !== m.style && !m.pair) e.style = o.style
    if (Object.keys(e).length > 2) out.push(e)
  }
  return out
}

export const isIntensity = (v: unknown): v is Intensity => typeof v === 'string' && (INTENSITIES as readonly string[]).includes(v)

// ── LEARNING FROM THE MEMBER'S CHANGES ──

/** One change, as logged for the creator (trybe_directory_meta, key intentedits:<user>). */
export interface EditLogEntry { at: string; video: string; change: 'remove' | 'words' | 'device' | 'style' | 'level'; device: MomentDevice | null; style?: string | null; before?: string; after?: string }
export const editLogKey = (userId: string) => `intentedits:${userId}`
/** The most changes kept per creator. */
export const LOG_MAX = 300

/** The log lines for one save on one video: each removal, new words, swap and level change. Pure. */
export function logEntries(o: { plan: IntentPlan; edits: IntentEdit[]; before: IntentEdit[]; level: Intensity | null; levelBefore: Intensity | null; video: string; at: string }): EditLogEntry[] {
  const out: EditLogEntry[] = []
  const was = new Map<number, IntentEdit>()
  for (const e of o.before) was.set(e.i, { ...(was.get(e.i) ?? { i: e.i, at: e.at }), ...e })
  for (const e of o.edits) {
    const m = o.plan.moments[e.i]
    if (!m) continue
    const prior = was.get(e.i)
    const base = { at: o.at, video: o.video, device: m.device, style: m.style ?? null }
    if (e.remove && !prior?.remove) out.push({ ...base, change: 'remove', before: m.text })
    if (e.text != null && e.text !== (prior?.text ?? m.text)) out.push({ ...base, change: 'words', before: prior?.text ?? m.text, after: e.text })
    if (e.device && e.device !== (prior?.device ?? m.device)) out.push({ ...base, change: 'device', before: prior?.device ?? m.device, after: e.device })
    if (e.style && e.style !== (prior?.style ?? m.style)) out.push({ ...base, change: 'style', before: prior?.style ?? m.style ?? '', after: e.style })
  }
  if (o.level && o.level !== o.levelBefore) out.push({ at: o.at, video: o.video, change: 'level', device: null, before: o.levelBefore ?? '', after: o.level })
  return out
}

/** How often a change must repeat, on different videos, to become a rule. */
export const RULE_AFTER = 3

/** The creator's rules from their changes: what they took out again and
 *  again, the style they kept swapping to, the level they keep choosing, and
 *  their latest rewrites as examples. Each rule says how many times it was
 *  seen. Pure. */
export function learnedRules(log: EditLogEntry[]): string[] {
  const rules: string[] = []
  const videos = (xs: EditLogEntry[]) => new Set(xs.map((x) => x.video)).size
  const by = <K extends string>(xs: EditLogEntry[], key: (x: EditLogEntry) => K | null) => {
    const m = new Map<K, EditLogEntry[]>()
    for (const x of xs) { const k = key(x); if (k) m.set(k, [...(m.get(k) ?? []), x]) }
    return m
  }
  for (const [device, xs] of by(log.filter((x) => x.change === 'remove'), (x) => x.device)) {
    if (videos(xs) >= RULE_AFTER) rules.push(`They took out the ${DEVICE_WORDS[device].toLowerCase()} on ${videos(xs)} videos: use it only when nothing else shows the beat.`)
  }
  for (const [style, xs] of by(log.filter((x) => x.change === 'style'), (x) => (x.after as string) || null)) {
    if (videos(xs) >= RULE_AFTER) rules.push(`They changed titles to the ${style} style on ${videos(xs)} videos: prefer ${style} for plain titles.`)
  }
  for (const [to, xs] of by(log.filter((x) => x.change === 'device'), (x) => (x.after as string) || null)) {
    if (videos(xs) >= RULE_AFTER) rules.push(`They turned plain titles into ${to === 'stamp' ? 'stamps' : 'titles'} on ${videos(xs)} videos.`)
  }
  for (const [lvl, xs] of by(log.filter((x) => x.change === 'level'), (x) => (x.after as string) || null)) {
    if (videos(xs) >= RULE_AFTER) rules.push(`They chose ${lvl[0].toUpperCase()}${lvl.slice(1)} on ${videos(xs)} videos: plan so that level tells the story.`)
  }
  const rewrites = log.filter((x) => x.change === 'words' && x.before && x.after).slice(-5)
  if (rewrites.length >= 2) rules.push(`Their own rewrites, to write like: ${rewrites.map((x) => `"${x.before}" became "${x.after}"`).join('; ')}.`)
  const shorter = log.filter((x) => x.change === 'words' && x.before && x.after && x.after.split(' ').length < x.before.split(' ').length)
  if (videos(shorter) >= RULE_AFTER) rules.push(`They cut title words down on ${videos(shorter)} videos: keep titles shorter.`)
  return rules
}
