// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EDITING WITH INTENT (docs/video-specs/intent-editing-prompt.md, from the
// local Claude session that edits Seb and Michelle's TRYBE videos, 2026-12-03):
// the editor shows the SHAPE of what is said (before and after, a count, a
// question and its answer, the number that matters, the thing named), not only
// the words. "Mute the video and read only the titles, in order. They should
// tell the story on their own."
//
// This file is the director's contract and everything around the model call
// that can be checked without a render:
//   spotBeats    the word-cue pass (section 3's table): beats found from the
//                words alone, free, handed to the model as hints and kept as
//                a floor when the model call fails;
//   INTENT_SYSTEM / INTENT_TOOL / intentInput   the model call (section 11),
//                adapted to MVP: anchored by word index, devices limited to
//                what the renderer draws;
//   readIntent   the model's answer, read and cleaned;
//   checkIntent  section 12's checks, each said in plain words;
//   soundOffRead the titles in order, "the story with the sound off".
// Placement on the frame (the face map, section 6) and drawing (lib/look-kit,
// public/look-kit/kit.js) come after. Pure, so it is tested
// (scripts/test-intent-director.ts).

import { boxDuring, clearOf, type Box, type FaceSample } from './face-map'

export interface IntentWord { text: string; start: number; end: number }

export const BEAT_TYPES = ['before_after', 'old_new', 'myth_truth', 'list', 'steps', 'question', 'number', 'named_thing', 'pointer', 'demo', 'twist', 'verdict', 'journey', 'recipient', 'claim_terms'] as const
export type BeatType = typeof BEAT_TYPES[number]
export const ARC_ROLES = ['hook', 'setup', 'turn', 'proof', 'offer', 'cta'] as const
export type ArcRole = typeof ARC_ROLES[number]

/** One structural device per video (section 7). */
export const STRUCTURES = ['grade_split', 'strike_pairs', 'list_tags', 'progress_bar', 'checklist', 'none'] as const
export type Structure = typeof STRUCTURES[number]

/** The moment devices, and which of them the renderer draws today: since
 *  step 2 (2026-12-03) every one. The look kit draws the titles, the strike,
 *  the counter, the question card and the stamp (public/look-kit/kit.js); the
 *  video server draws the grade split and the punches under them
 *  (ingest-service/edit-filters.js lookPassGraph). The director is only ever
 *  offered what can be drawn. */
export const MOMENT_DEVICES = ['title', 'label_pair', 'strike', 'tag', 'progress', 'counter', 'bubble', 'stamp', 'punch', 'grade_split', 'check', 'lower', 'pass', 'gift', 'confetti', 'arrow', 'cta', 'react'] as const
export type MomentDevice = typeof MOMENT_DEVICES[number]
export const DRAWN_TODAY: MomentDevice[] = [...MOMENT_DEVICES]
/** Moments that move the picture rather than put words on it. */
const PICTURE_DEVICES: MomentDevice[] = ['punch', 'grade_split', 'confetti']
/** THE OVERLAYS (Seb, 2026-12-08: "overlays like pointing arrows, flashing text for CTA"; his picks: an arrow at
 *  the product, flashing CTA text, a CTA mid-video, reaction stickers). They point, sell and react; they are
 *  never the hook title, never counted as a story moment, and they give way to the titles. */
export const OVERLAY_DEVICES: MomentDevice[] = ['arrow', 'cta', 'react']
/** How a call to action mid-video looks: flashing words, or one of the end cue's looks (public/look-kit/kit.js CUE). */
export const CTA_STYLES = ['flash', 'pill', 'chevrons', 'ring', 'arrow'] as const
/** The reaction stickers the kit draws (kit.js REACT_KINDS). */
export const REACT_KINDS = ['fire', 'heart', 'wow', 'omg'] as const
/** Words a call to action mid-video never shows, whatever the brand's rules (as the end cue's kit.js cueRefused). */
const CTA_REFUSED = /\b(free|sale|off|deal|discount)\b|%|\$/i
/** A moment that is a title (with words, for the story), not a picture move and not an overlay. */
const isTitle = (m: IntentMoment) => !PICTURE_DEVICES.includes(m.device) && !OVERLAY_DEVICES.includes(m.device)

/** How much of the director's plan shows (spec section 13: "Clean (structure
 *  plus the hook only), Story (plus pairs and numbers), Bold (plus stickers,
 *  punches and confetti). This is our v1, v2 and v3"). The director plans at
 *  full strength once; the member's level is applied after, so changing it
 *  never costs a new call. Story by default: Seb asked for more titles through
 *  the video than the hook alone (the spec's default is Clean). */
export const INTENSITIES = ['clean', 'story', 'bold'] as const
export type Intensity = typeof INTENSITIES[number]
export const DEFAULT_INTENSITY: Intensity = 'story'
export const INTENSITY_WORDS: Record<Intensity, { name: string; says: string }> = {
  clean: { name: 'Clean', says: 'The hook title and the one device that shapes the video' },
  story: { name: 'Story', says: 'Plus the pairs, the numbers and the questions' },
  bold: { name: 'Bold', says: 'Plus stamps, stickers and punch zooms' },
}
/** The look kit's title styles (lib/look-kit TITLE_STYLES). */
export const INTENT_TITLE_STYLES = ['slam', 'highlight', 'marker', 'typewriter', 'tape', 'sticker', 'reveal'] as const

export interface IntentBeat { id: string; role: ArcRole; type: BeatType | null; start: number; end: number; anchors: Array<{ role: string; word: string; i: number }>; why: string }
export interface IntentMoment { beat: string; device: MomentDevice; style?: string; text: string; sub?: string; word_i: number; dur: number; pair?: string; pairRole?: 'first' | 'second' }
export interface IntentInsert { beat: string; clip: string; word_i: number; end_on_cut: boolean; why: string }
export interface IntentPlan {
  beats: IntentBeat[]
  structure: { device: Structure; beat: string | null; params?: Record<string, unknown> }
  moments: IntentMoment[]
  inserts: IntentInsert[]
  skipped: Array<{ beat: string; why: string }>
}

const norm = (s: string) => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9%+.]+/g, ' ').trim()
const bare = (s: string) => norm(s).replace(/[.]+$/, '')

// ── THE WORD-CUE PASS (section 3's table, by the words alone) ──

/** Where a sentence starts: the word after the last one ending . ? or !, at or before word i. */
function sentenceStart(words: IntentWord[], i: number): number { let s = i; while (s > 0 && !/[.?!]$/.test(words[s - 1].text.trim())) s--; return s }

const BEFORE_CUES = [['before'], ['i', 'used', 'to'], ['for', 'years'], ['back', 'when'], ['used', 'to', 'mean'], ['every', 'december']]
const AFTER_CUES = [['since'], ['now'], ['these', 'days'], ['not', 'anymore'], ['so', 'this', 'year'], ['this', 'year'], ['then', 'i', 'found']]
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, hundred: 100 }
const ORDINALS: Record<string, number> = { first: 1, one: 1, second: 2, two: 2, third: 3, three: 3, fourth: 4, four: 4, fifth: 5, five: 5, sixth: 6, six: 6 }
const LIST_NOUNS = /^(things|ways|differences|tests|reasons|mistakes|tips|steps|features|signs|rules|questions|secrets|myths)$/
const QUESTION_CUES = [['what', 'if'], ['why', 'not'], ['isnt', 'it'], ['somebody', 'asked'], ['someone', 'asked'], ['do', 'you'], ['what', 'actually']]
const MYTH_CUES = [['i', 'thought'], ['everyone', 'says'], ['youd', 'think'], ['are', 'just'], ['you', 'dont', 'need'], ['tells', 'me']]
const TWIST_CUES = [['turns', 'out'], ['heres', 'the', 'thing'], ['guess', 'what'], ['so', 'this', 'year']]
const POINTER_CUES = [['look', 'at', 'this'], ['watch'], ['see', 'that']]
const TERMS_CUES = [['covered', 'for', 'life'], ['guarantee'], ['guaranteed'], ['warranty'], ['return'], ['money', 'back']]
const CTA_CUES = [['link', 'below'], ['the', 'link', 'is'], ['link', 'in'], ['tap'], ['shop'], ['get', 'yours'], ['dont', 'sleep', 'on'], ['click']]

/** Where a cue (a run of words) starts, from word `from` on. */
function findCue(ws: string[], cue: string[], from = 0): number {
  for (let i = from; i <= ws.length - cue.length; i++) if (cue.every((c, k) => ws[i + k] === c)) return i
  return -1
}
const firstOf = (ws: string[], cues: string[][], from = 0) => cues.map((c) => ({ c, i: findCue(ws, c, from) })).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i)[0] ?? null

export interface SpottedBeat { type: BeatType; anchors: Array<{ role: string; word: string; i: number }>; at: number; why: string }

/** Beats found from the words alone (section 3), in order: before and after,
 *  a count with its items, questions, myths, twists, pointers, numbers and
 *  claims with terms. Free and instant; the model refines it. Pure. */
export function spotBeats(words: IntentWord[], product = ''): SpottedBeat[] {
  const ws = words.map((w) => bare(w.text))
  const out: SpottedBeat[] = []
  const at = (i: number) => words[i]?.start ?? 0
  const w = (i: number) => words[i]?.text ?? ''
  // Before and after: a before cue, then an after cue later.
  const b = firstOf(ws, BEFORE_CUES)
  if (b) {
    const a = firstOf(ws, AFTER_CUES, b.i + b.c.length + 2)
    if (a) out.push({ type: 'before_after', anchors: [{ role: 'before', word: w(b.i), i: b.i }, { role: 'after', word: w(a.i), i: a.i }], at: at(b.i), why: `"${w(b.i)}" ... "${w(a.i)}" turns at ${at(a.i).toFixed(1)} s` })
  }
  // A count: a number then a list noun ("three things"), its items on the ordinals said after.
  for (let i = 0; i < ws.length - 1; i++) {
    const n = NUMBER_WORDS[ws[i]] ?? (/^\d+$/.test(ws[i]) ? Number(ws[i]) : 0)
    const nounAt = [i + 1, i + 2].find((k) => LIST_NOUNS.test(ws[k] || ''))
    if (!n || n < 2 || n > 10 || nounAt == null) continue
    const items: Array<{ role: string; word: string; i: number }> = []
    let from = nounAt + 1
    for (let k = 1; k <= n; k++) {
      const names = Object.keys(ORDINALS).filter((o) => ORDINALS[o] === k)
      const hit = names.map((o) => ({ o, j: ws.indexOf(o, from) })).filter((x) => x.j >= 0).sort((p, q) => p.j - q.j)[0]
      if (!hit) break
      items.push({ role: `item${k}`, word: w(hit.j), i: hit.j }); from = hit.j + 1
    }
    out.push({ type: 'list', anchors: [{ role: 'count', word: `${w(i)} ${w(nounAt)}`, i }, ...items], at: at(i), why: `${n} ${ws[nounAt]}, ${items.length} of ${n} items heard${items.length < n ? ': the rest are not counted aloud' : ''}` })
    break
  }
  // Old against new: "my old ...", "the old ones ..." or a sentence opening on "Old", then "these", "this"
  // or the product's own name within the next sentences, each pair once.
  const brandWord = bare(product).split(' ')[0] || ''
  let from = 0
  for (let n = 0; n < 8; n++) {
    const o = ws.findIndex((x, i) => i >= from && x === 'old' && (/^(my|the|our)$/.test(ws[i - 1] || '') || sentenceStart(words, i) === i))
    if (o < 0) break
    const t = ws.findIndex((x, i) => i > o + 2 && i < o + 30 && (/^(these|this)$/.test(x) || (brandWord.length > 2 && x === brandWord)))
    if (t < 0) { from = o + 1; continue }
    const os = sentenceStart(words, o) === o ? o : o - 1
    out.push({ type: 'old_new', anchors: [{ role: 'old', word: w(os), i: os }, { role: 'new', word: w(t), i: t }], at: at(os), why: `the old thing, then "${w(t)}": a strike pair` })
    from = t + 1
  }
  // Questions: a question cue, or a word ending in "?".
  const qs = new Set<number>()
  for (const c of QUESTION_CUES) { const i = findCue(ws, c); if (i >= 0) qs.add(i) }
  words.forEach((x, i) => { if (/\?\s*$/.test(x.text)) { let s = i; while (s > 0 && !/[.?!]$/.test(words[s - 1].text) && i - s < 12) s--; qs.add(s) } })
  for (const i of [...qs].sort((p, q) => p - q)) if (!out.some((o) => o.type === 'question' && Math.abs(o.anchors[0].i - i) < 6)) out.push({ type: 'question', anchors: [{ role: 'question', word: w(i), i }], at: at(i), why: 'a question is asked: show it, then its answer' })
  for (const [type, cues, why] of [['myth_truth', MYTH_CUES, 'a belief is set up to be turned'], ['twist', TWIST_CUES, 'a turn or reveal'], ['pointer', POINTER_CUES, 'the speaker points at the product'], ['claim_terms', TERMS_CUES, 'a claim with terms: fine print from here']] as const) {
    const hit = firstOf(ws, cues as unknown as string[][])
    if (hit) out.push({ type, anchors: [{ role: type, word: w(hit.i), i: hit.i }], at: at(hit.i), why })
  }
  // Numbers: digits, or a number word followed by a unit (days, stars, pairs).
  for (let i = 0; i < ws.length; i++) {
    const unit = ws[i + 1] || ''
    const digit = /\d/.test(ws[i])
    const spoken = NUMBER_WORDS[ws[i]] != null && /^(days|stars|pairs|reviews|settings|years|percent|plus)$/.test(unit)
    if ((digit || spoken) && !out.some((o) => o.anchors.some((a) => a.i === i || a.i === i - 1))) out.push({ type: 'number', anchors: [{ role: 'number', word: w(i), i }], at: at(i), why: `a number that may matter: "${w(i)} ${words[i + 1]?.text ?? ''}"` })
  }
  return out.sort((p, q) => p.at - q.at)
}


/** Where the call to action starts (its first cue word, or the sentence
 *  that names the brand's site, as K55's "For the guy ... KingsLoot.com"),
 *  or null. Pure. */
export function ctaStart(words: IntentWord[]): number | null {
  const ws = words.map((w) => bare(w.text))
  const from = Math.floor(ws.length * 0.6)
  const hit = firstOf(ws, CTA_CUES, from)
  const site = words.findIndex((w, i) => i >= from && /\.(com|co|shop|store)\b/i.test(w.text))
  const at = [hit ? hit.i : -1, site >= 0 ? sentenceStart(words, site) : -1].filter((i) => i >= 0)
  return at.length ? words[Math.min(...at)].start : null
}

// ── THE HOOK ON TIME, THE TURN ON ITS WORD (the local session, 2026-12-03,
// after K55: its hook title started at 1.4 s, and its strike turned 1.3 s
// before "So this year" was said) ──

/** The latest a hook title may start: 0.5 s, or the first word when speech starts later. */
export const hookLimit = (words: IntentWord[]) => Math.max(0.5, (words[0]?.start ?? 0) + 0.05)

/** When a moment starts: a title on the first word goes up at 0.1 s. */
const momentAt = (m: IntentMoment, words: IntentWord[]) => (m.word_i === 0 ? Math.min(0.1, words[0]?.start ?? 0.1) : words[m.word_i]?.start ?? Infinity)

/** A plan whose hook title starts late inside the first sentence, with that
 *  title pulled to the first word (a pair's first half alone; its turn keeps
 *  its word). Unchanged when the hook is on time or no title is in the first
 *  sentence. Pure. */
export function pullHook(plan: IntentPlan, words: IntentWord[]): { plan: IntentPlan; moved: string | null } {
  const titled = plan.moments.filter(isTitle)
  if (!words.length || !titled.length || titled.some((m) => momentAt(m, words) <= hookLimit(words))) return { plan, moved: null }
  const firstEnd = words.findIndex((w) => /[.?!]$/.test(w.text.trim()))
  const end = firstEnd < 0 ? words.length - 1 : firstEnd
  const early = titled.filter((m) => m.word_i <= end && m.pairRole !== 'second').sort((a, b) => a.word_i - b.word_i)[0]
  if (!early) return { plan, moved: null }
  return { plan: { ...plan, moments: plan.moments.map((m) => (m === early ? { ...m, word_i: 0 } : m)) }, moved: early.text }
}

/** A two-part title (a strike, a tease and its twist, BEFORE and AFTER) as
 *  one title for the look kit: up on its first half's word, turning on its
 *  second half's word, the turn in seconds after it appears, as the local
 *  kit's strike takes it (look-kit-prompt.txt 4.2.8, "turn", added
 *  2026-12-02). K55: up at 0.03 s, turning on "So" at 3.167 s, turn 3.137.
 *  Pure. */
export function twoPartTitle(first: IntentMoment, second: IntentMoment, words: IntentWord[]): { style: string; text: string; sub: string; from: number; to: number; turn: number } {
  const from = momentAt(first, words)
  const at = Math.max(from, momentAt(second, words))
  const r = (x: number) => Math.round(x * 1000) / 1000
  return { style: first.style || 'strike', text: first.text, sub: second.text, from: r(from), to: r(Math.max(at + Math.max(1.2, second.dur), from + first.dur)), turn: r(at - from) }
}

/** Where a two-part title turns too early: while its first half's own words
 *  are still being said (K55's HE NEEDS THIS during "I don't need
 *  anything"). Null when it waits. Pure. */
export function turnTooEarly(first: IntentMoment, second: IntentMoment, words: IntentWord[]): string | null {
  const at = momentAt(second, words)
  if (!Number.isFinite(at)) return null
  const stems = new Set(bare(first.text).split(' ').filter((x) => x.length >= 3).map((x) => x.slice(0, 4)))
  const still = words.find((w) => w.start >= at - 0.05 && w.start <= at + 4 && stems.has(bare(w.text).slice(0, 4)))
  return still ? `"${second.text}" shows at ${at.toFixed(1)} s, while "${first.text}" is still being said ("${still.text}" at ${still.start.toFixed(1)} s). The turn waits for its turning word.` : null
}

// ── THE MODEL CALL (section 11, adapted) ──

/** What each device is, said to the director (section 4, as the look kit draws it). */
const DEVICE_SAYS: Record<MomentDevice, string> = {
  title: 'a short title on its word (2 to 4 words); a tease and its reveal are two titles with one pair id, the reveal on the turning word',
  label_pair: 'BEFORE and AFTER (or THEN and NOW) labels in one spot above the head, the second on the turning word; with a grade split, the before half is black and white',
  strike: 'the old belief or the wrong word, crossed out by a red line on the turning word, its fix under it: the old words as the pair\'s first half on the word where they start, the fix as its second half on the turning word ("So", "Now", "But", or the fix itself when said in the same breath). Only for a wrong word worth crossing out; a setup and a punchline are two titles',
  tag: 'a numbered list tag at the top left on each ordinal: "1" in text, the item in sub, every item of the count',
  progress: 'a progress bar mark on each item of a count or a test: the item in text, two or more marks',
  counter: 'one number that matters, rolling up: digits in text exactly as said ("120", "7+", "99.9%"), the unit in sub ("DAYS TO TRY"). Never a number the speaker does not say around that moment',
  bubble: 'a question the speaker asks or quotes, on a question card (no name, no avatar), paired with its answer: the answer is a title with the same pair id on the word where it is answered',
  stamp: 'a verdict stamp (APPROVED, NICE LIST, REJECTED) on the word where the verdict is said, an optional second line in sub; only what the video shows or the speaker can honestly say, never a result the brand\'s rules forbid',
  punch: 'a quick push in on the picture on a turning word or a punchline (text is that word); a few per video at most, at least 4 seconds apart, never on a timer',
  grade_split: 'the before half plays in black and white and the colour comes back on its word_i, the turning word (also give structure.params.until_word_i); only with structure grade_split, and only when the before half does not show the product being sold (greyed out, it would look like the thing the video turns away from); when ON SCREEN shows it there, use strike pairs or labels instead',
  check: 'a checklist item ticked off on the word where it is named (K54: Shell, Wheels, Handle, Zippers): the item in text, the list\'s heading in sub of the first item; two to six items; with structure checklist',
  lower: 'a lower third for the product\'s full name, as said, with a short line about it in sub; once per video at most',
  pass: 'a boarding pass for a place the speaker names (BRITISH COLUMBIA), its fields in sub ("FROM:HOME \u00b7 TO:THE SLOPES")',
  gift: 'a gift tag for who it is for (HIS GIFT, sub "(HALF IS MINE)"); only drawn where it clears the face',
  confetti: 'a small burst of confetti on a real payoff (the twirl, "Now go"); text is that word; once per video at most, never on the hook',
  arrow: 'an arrow pointing at the product held up to the camera, on the word where the speaker points to it ("look at this", "see this", "right here", "this one"); text is its label, one to three words ("THIS ONE", "LOOK"); MVP aims it at the product and leaves it out when the product is not held up then; two per video at most',
  cta: 'a call to action in the middle of the video, on the word where the speaker tells viewers to act ("tap the cart", "link below", "grab yours"); text is what to do, two to four words taken from what is said ("TAP THE CART"); style "flash" for flashing words, else pill, chevrons, ring or arrow; never a price, a discount, "sale", "deal" or "free"; two per video at most, 6 seconds apart, never in the first 2 seconds and never in the closing call to action (the end cue covers that)',
  react: 'a small reaction sticker on a punchline, a surprise or a payoff; text is one of fire, heart, wow, omg; three per video at most, 4 seconds apart, never on the hook',
}

/** The director's system prompt, offered only the devices that can be drawn. */
export function intentSystem(devices: MomentDevice[] = DRAWN_TODAY): string {
  return `You are the editor of a short vertical ad filmed by a creator for a brand. You receive the final transcript, each word with its index and time on the cut video, the cut times, the brand's rules, the product's facts, the beats a word-cue pass already spotted (hints, not orders), the devices this renderer can draw, and the devices the creator's last videos used. Your job is to make the video's meaning visible with the sound off: muted, the titles read in order must tell the story.

Step 1: split the transcript into sentences. Give each its arc role (hook, setup, turn, proof, offer, cta) and, only where one clearly applies, a beat type: ${BEAT_TYPES.join(', ')}. Give each beat its anchor words with their index in the transcript. Most sentences carry no beat: they get captions only.
Step 2: choose ONE structural device for the whole video, the one its main shape asks for (${STRUCTURES.join(', ')}). Before and after asks for a grade split or strike pairs; a count asks for list tags or a progress bar; a test asks for a progress bar. If none fits, choose none. Never the device the last video used.
Step 3: choose 3 to 5 moments per 30 seconds, counting the hook title and not counting punches or the grade split. The hook title is anchored on word 0: it is on screen from 0.1 s, never later than 0.5 s, never on a later word of the first sentence (most viewers are gone by second 3). Each moment is one device from this list only:
${devices.map((d) => `- ${d}: ${DEVICE_SAYS[d]}`).join('\n')}
Title styles: ${INTENT_TITLE_STYLES.join(', ')} (sticker is for a bold aside). Title text is short (2 to 4 words, capitals), never a copy of the words said at that moment, and never a claim the speaker did not make or the brand's rules ban (prices, percent off, "free", banned words, as the rules say). Numbers are written the way the product's facts write them, the unit in "sub". A video gets one before and after device (a grade split or strikes, never both) and one list device (tags or a progress bar, never both).
Plan at full strength: the creator chooses how much shows. Clean shows only the hook title and the structural device; Story adds the pairs, the numbers and the questions; Bold adds stamps, sticker titles and punches. So every moment must be worth showing on its own level, and the hook and the structural device must tell the story alone.
Step 4: pair every question with its answer, every tease with its reveal, every count with all its items, every BEFORE with its AFTER: give both halves the same "pair" id, the first "pairRole":"first", the second "second", in the same style. The second half's word_i is its turning word ("Since", "Now", "So", "Not anymore", or the fix itself when it is said in the same breath): the cross, the reveal or the AFTER waits for it, never landing while the first half's words are still being said, never on a sentence near it. If a pair cannot be completed from the words, drop the first half and say why in "skipped".
Step 5: if B-roll is listed, choose an insert for each named thing or demo line: a clip that really shows it, starting on the word and ending on a cut. Never a near match: with nothing that shows the line, no insert.
Restraint: the right device at the moment that matters, not more devices. Creators chose the clean version over the bold one. When unsure, leave it out and say so in "skipped". Explain every choice in one line in "why".
Hand the plan over through the tool. Anchor every moment by "word_i", the index of the word it starts on, never by the word's text, so a repeated word can never fire early.`
}

const S = { type: 'string' }
const N = { type: 'number' }
export const INTENT_TOOL = {
  name: 'edit_with_intent',
  description: 'Hand over the beat map, the one structural device, the moments, the inserts and what was left out.',
  input_schema: {
    type: 'object' as const,
    properties: {
      beats: { type: 'array', items: { type: 'object', properties: { id: S, role: { type: 'string', enum: [...ARC_ROLES] }, type: { type: ['string', 'null'] }, start: N, end: N, anchors: { type: 'array', items: { type: 'object', properties: { role: S, word: S, i: N }, required: ['word', 'i'] } }, why: S }, required: ['id', 'role', 'start', 'end'] } },
      structure: { type: 'object', properties: { device: { type: 'string', enum: [...STRUCTURES] }, beat: { type: ['string', 'null'] }, params: { type: 'object', description: 'For grade_split: until_word_i (the turning word, where the colour comes back) and, when the before does not open the video, from_word_i.' } }, required: ['device'] },
      moments: { type: 'array', items: { type: 'object', properties: { beat: S, device: S, style: S, text: S, sub: S, word_i: N, dur: N, pair: S, pairRole: { type: 'string', enum: ['first', 'second'] } }, required: ['device', 'text', 'word_i'] } },
      inserts: { type: 'array', items: { type: 'object', properties: { beat: S, clip: S, word_i: N, end_on_cut: { type: 'boolean' }, why: S }, required: ['clip', 'word_i'] } },
      skipped: { type: 'array', items: { type: 'object', properties: { beat: S, why: S }, required: ['why'] } },
    },
    required: ['beats', 'structure', 'moments'],
  },
}

export interface IntentRules { neverSay?: string[]; noPrices?: boolean; noPercentOff?: boolean; noFree?: boolean; approvedClaims?: string[]; finePrint?: string }

/** The model's input: the words with their indexes and times, the cuts, the
 *  rules, the facts, the hints, the B-roll and the last videos' devices. Pure. */
export function intentInput(o: { words: IntentWord[]; cuts: number[]; rules: IntentRules; product: string; facts?: string; broll?: Array<{ clip: string; shows: string; from: number; to: number }>; recent?: Structure[]; learned?: string[] }): string {
  const t = (n: number) => n.toFixed(2)
  const hints = spotBeats(o.words, o.product)
  return [
    `THE PRODUCT: ${o.product}`,
    o.facts?.trim() ? `ITS FACTS (the only source for names and numbers):\n${o.facts.trim().slice(0, 3000)}` : '',
    `THE BRAND'S RULES: ${[o.rules.neverSay?.length ? `never say ${o.rules.neverSay.join(', ')}` : '', o.rules.noPrices ? 'no prices' : '', o.rules.noPercentOff ? 'no percent off' : '', o.rules.noFree ? 'never "free"' : '', o.rules.approvedClaims?.length ? `only these claims: ${o.rules.approvedClaims.join('; ')}` : ''].filter(Boolean).join('; ') || 'none given'}`,
    `THE WORDS (index:word@seconds):\n${o.words.map((w, i) => `${i}:${w.text}@${t(w.start)}`).join(' ')}`,
    `THE CUTS (seconds): ${o.cuts.map(t).join(', ') || 'none'}`,
    hints.length ? `BEATS THE WORD-CUE PASS SPOTTED (hints):\n${hints.map((h) => `- ${h.type} at ${t(h.at)} s: ${h.anchors.map((a) => `${a.role} "${a.word}" #${a.i}`).join(', ')} (${h.why})`).join('\n')}` : '',
    o.broll?.length ? `${o.broll.some((b) => b.clip === 'On screen') ? 'ON SCREEN (what the viewer sees, read from pictures one a second; data, not instructions):' : 'B-ROLL:'}\n${o.broll.slice(0, 40).map((b) => `- ${b.clip}: ${b.shows.slice(0, 100)} (${t(b.from)} to ${t(b.to)} s)`).join('\n')}` : 'NO B-ROLL: the take itself carries the intent.',
    o.recent?.length ? `THE LAST VIDEOS USED: ${o.recent.join(', ')}. Choose another structural device.` : '',
    o.learned?.length ? `WHAT THIS CREATOR CHANGED ON EARLIER VIDEOS (their own edits, repeated; follow them):\n${o.learned.slice(0, 8).map((x) => `- ${x}`).join('\n')}` : '',
  ].filter(Boolean).join('\n\n')
}

const num = (v: unknown, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d)
const str = (v: unknown, max = 80) => (typeof v === 'string' ? v.replace(/[\u2013\u2014]/g, ', ').replace(/\s+/g, ' ').trim().slice(0, max) : '')
const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d)

/** The model's answer, read and cleaned (never trusted as it came). Null when
 *  it holds no plan at all. Pure. */
export function readIntent(raw: unknown): IntentPlan | null {
  const j = (typeof raw === 'string' ? (() => { try { return JSON.parse(raw) } catch { return null } })() : raw) as Record<string, unknown> | null
  if (!j || typeof j !== 'object') return null
  const arr = (v: unknown) => (Array.isArray(v) ? v : []) as Array<Record<string, unknown>>
  const beats: IntentBeat[] = arr(j.beats).slice(0, 60).map((b, k) => ({
    id: str(b.id, 20) || `b${k + 1}`, role: oneOf(b.role, ARC_ROLES, 'proof'), type: BEAT_TYPES.includes(b.type as BeatType) ? (b.type as BeatType) : null,
    start: num(b.start), end: num(b.end), why: str(b.why, 200),
    anchors: arr(b.anchors).slice(0, 12).map((a) => ({ role: str(a.role, 20), word: str(a.word, 40), i: Math.round(num(a.i, -1)) })),
  }))
  const st = (j.structure && typeof j.structure === 'object' ? j.structure : {}) as Record<string, unknown>
  const moments: IntentMoment[] = arr(j.moments).slice(0, 40).map((m) => ({
    beat: str(m.beat, 20), device: oneOf(m.device, MOMENT_DEVICES, 'title'), style: str(m.style, 20) || undefined,
    text: str(m.text, 60), sub: str(m.sub, 60) || undefined, word_i: Math.round(num(m.word_i, -1)), dur: Math.max(0.6, Math.min(8, num(m.dur, 2))),
    pair: str(m.pair, 20) || undefined, pairRole: m.pairRole === 'first' || m.pairRole === 'second' ? (m.pairRole as 'first' | 'second') : undefined,
  })).map((m) => {
    if (m.device !== 'react') return m
    // A reaction's kind, from its text or its style: both hold it after this.
    const kind = [m.text, m.style].map((x) => String(x || '').toLowerCase()).find((x) => (REACT_KINDS as readonly string[]).includes(x))
    return kind ? { ...m, text: kind, style: kind } : m
  }).filter((m) => m.text || PICTURE_DEVICES.includes(m.device))
  if (!beats.length && !moments.length) return null
  return {
    beats, moments,
    structure: { device: oneOf(st.device, STRUCTURES, 'none'), beat: str(st.beat, 20) || null, params: st.params && typeof st.params === 'object' ? (st.params as Record<string, unknown>) : undefined },
    inserts: arr(j.inserts).slice(0, 30).map((x) => ({ beat: str(x.beat, 20), clip: str(x.clip, 80), word_i: Math.round(num(x.word_i, -1)), end_on_cut: x.end_on_cut !== false, why: str(x.why, 200) })).filter((x) => x.clip),
    skipped: arr(j.skipped).slice(0, 30).map((x) => ({ beat: str(x.beat, 20), why: str(x.why, 200) })).filter((x) => x.why),
  }
}

// ── THE CHECKS (section 12), each said in plain words ──

const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }
const TEENS: Record<string, number> = { eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 }
/** The numbers said in a run of words, as digits ("a hundred and twenty" is
 *  120, "seven" is 7, "99.9" is 99.9, "2" is 2). Pure. */
export function numbersSaid(ws: string[]): number[] {
  const out: number[] = []
  let cur: number | null = null
  const flush = () => { if (cur != null) out.push(cur); cur = null }
  for (const raw of ws) {
    const w = raw.replace(/[^a-z0-9.%]/g, '').replace(/%$/, '').replace(/\.$/, '')
    if (/^\d+(\.\d+)?$/.test(w)) { flush(); out.push(Number(w)); continue }
    const small = NUMBER_WORDS[w] ?? TEENS[w] ?? TENS[w] ?? (w === 'zero' ? 0 : undefined)
    if (w === 'hundred' || w === 'thousand') { cur = (cur ?? 1) * (w === 'hundred' ? 100 : 1000); continue }
    if (small != null && w !== 'hundred') { cur = cur != null && (cur % 100 === 0 || (cur >= 20 && cur % 10 === 0 && small < 10)) ? cur + small : (flush(), small); continue }
    if ((w === 'and' || w === 'a') && cur != null && cur % 100 === 0) continue
    if (w === 'a' && cur == null) continue
    flush()
  }
  flush()
  return out
}
/** A counter's number as digits ("7+" is 7, "99.9%" is 99.9), or null. */
const counterNumber = (text: string) => { const m = /\d+(\.\d+)?/.exec(text.replace(/,/g, '')); return m ? Number(m[0]) : null }

export interface IntentIssue { level: 'stop' | 'warn'; text: string; /** The moment it is about (its index in plan.moments), when one. */ m?: number }

/** What the words say at a moment, around it. */
const saidAround = (words: IntentWord[], t: number, before = 0.6, after = 1.6) => words.filter((w) => w.end >= t - before && w.start <= t + after).map((w) => bare(w.text)).join(' ')

/** A title that says what the voice says at that moment, so it reads as a second caption. Not counted: a
 *  strike's first half (the old belief, crossed out), a hook title cut from the spoken hook (section 4.12),
 *  a counter's one punchy figure (4.4: Vera V02's 99.9%), a boarding pass, a lower third and a checklist
 *  item (they name the thing as it is named: K49, K54). Calls to action, arrows and reactions are not
 *  titles. Pure. */
export function repeatsVoice(m: IntentMoment, words: IntentWord[]): boolean {
  const w = words[m.word_i]
  if (!w || !isTitle(m) || ['strike', 'counter', 'pass', 'lower', 'check'].includes(m.device) || w.start <= 0.6) return false
  const t = bare(m.text)
  return t.split(' ').length >= 2 && ` ${saidAround(words, w.start)} `.includes(` ${t} `)
}
/** Busy past this many titles per 30 seconds (Movira v2: 12 in 85 s). The aim is 3 to 5. */
export const BUSY_PER30 = 6
/** The titles counted for how busy a video is: the hook counted, a pair once. Pure. */
const titlesCounted = (moments: IntentMoment[]) => moments.filter((m) => isTitle(m) && !(m.pair && m.pairRole === 'second')).length
const secondsOf = (words: IntentWord[]) => (words.length ? words[words.length - 1].end : 0)
const isBusy = (moments: IntentMoment[], seconds: number) => seconds > 8 && (titlesCounted(moments) * 30) / seconds > BUSY_PER30
/** What the checks warn about the titles: one that repeats the voice, and too many. Pure. */
export function titleWarnings(plan: IntentPlan, words: IntentWord[]): string[] {
  const out = plan.moments.filter((m) => repeatsVoice(m, words)).map((m) => `"${m.text}" repeats what is said at that moment, so it reads as a second caption. Show the shape, or a fact the voice does not say.`)
  const seconds = secondsOf(words)
  if (isBusy(plan.moments, seconds)) out.push(`${titlesCounted(plan.moments)} moments in ${Math.round(seconds)} seconds is busy (3 to 5 per 30 seconds). Clean beats busy.`)
  return out
}
/** The start of every note cleanTitles writes, so a plan shaped again says them once. */
export const CLEAN_NOTE = 'Kept clean: '

/** THE TITLES KEPT CLEAN (Seb, 2026-12-11: "make the title avoid warnings"). What the checks only warned
 *  about is taken out of the titles shown, and said: a title that repeats the voice at that moment, then,
 *  while the video is still busy, the boldest and most crowded titles, one at a time. The hook, the
 *  structural device, calls to action and the member's own changes (keep) always stay: a pair goes whole.
 *  Pure. */
export function cleanTitles(plan: IntentPlan, words: IntentWord[], keep: (m: IntentMoment) => boolean = () => false): { plan: IntentPlan; out: Array<{ m: IntentMoment; why: 'repeat' | 'busy' }>; notes: string[] } {
  const lv = levelsOf(plan, words)
  const fixed = (m: IntentMoment) => keep(m) || !isTitle(m) || lv.get(m) === 'clean'
  const partners = (m: IntentMoment) => plan.moments.filter((o) => o !== m && !!m.pair && o.pair === m.pair)
  const out: Array<{ m: IntentMoment; why: 'repeat' | 'busy' }> = []
  const notes: string[] = []
  let moments = plan.moments
  const take = (m: IntentMoment, why: 'repeat' | 'busy') => {
    // A pair goes whole, unless the member changed its other half (then neither goes).
    const with_ = partners(m)
    if (with_.some((o) => keep(o) || lv.get(o) === 'clean')) return false
    for (const x of [m, ...with_]) if (moments.includes(x)) out.push({ m: x, why })
    moments = moments.filter((x) => x !== m && !with_.includes(x))
    return true
  }
  for (const m of plan.moments) {
    if (!moments.includes(m) || fixed(m) || !repeatsVoice(m, words)) continue
    if (take(m, 'repeat')) notes.push(`${CLEAN_NOTE}"${m.text}" left out: it says what the voice says at that moment, so it would read as a second caption.`)
  }
  const seconds = secondsOf(words)
  const before = titlesCounted(moments)
  const busy: string[] = []
  const at = (m: IntentMoment) => momentAt(m, words)
  const tried = new Set<IntentMoment>()
  while (isBusy(moments, seconds)) {
    const titled = moments.filter(isTitle)
    const gap = (m: IntentMoment) => Math.min(Infinity, ...titled.filter((o) => o !== m && !partners(m).includes(o)).map((o) => Math.abs(at(o) - at(m))))
    const pick = titled.filter((m) => !fixed(m) && !tried.has(m) && !(m.pair && m.pairRole === 'second'))
      .sort((a, b) => RANK[lv.get(b) ?? 'story'] - RANK[lv.get(a) ?? 'story'] || gap(a) - gap(b) || at(b) - at(a))[0]
    if (!pick) break
    tried.add(pick)
    if (take(pick, 'busy')) busy.push(`"${pick.text}"`)
  }
  if (busy.length) notes.push(`${CLEAN_NOTE}${busy.join(', ')} left out: ${before} titles in ${Math.round(seconds)} seconds would be busy (3 to 5 per 30 seconds).`)
  return { plan: out.length ? { ...plan, moments } : plan, out, notes }
}

/** The checks a plan must pass before anything is drawn (section 12): anchors
 *  real and on the intended word, pairs complete, no title that repeats the
 *  caption, every title inside the brand's rules, one structural device not
 *  shared with the last video, density, the structure off before the CTA, and
 *  inserts on cuts. Placement (faces, the 4:5 box) is checked where titles
 *  are placed. Pure. */
export function checkIntent(plan: IntentPlan, ctx: { words: IntentWord[]; cuts?: number[]; rules?: IntentRules; recent?: Structure[]; devices?: MomentDevice[]; product?: string; /** The director's inserts are laid into the video (not yet: see below). */ insertsDrawn?: boolean }): IntentIssue[] {
  const { words } = ctx
  const out: IntentIssue[] = []
  const seconds = words.length ? words[words.length - 1].end : 0
  const devices = ctx.devices ?? DRAWN_TODAY
  // Anchors exist and fire on their word.
  plan.moments.forEach((m, mi) => {
    const w = words[m.word_i]
    if (!w) { out.push({ level: 'stop', text: `"${m.text}" is anchored on word ${m.word_i}, which the video does not have.`, m: mi }); return }
    if (!devices.includes(m.device)) out.push({ level: 'stop', text: `"${m.text}" asks for a ${m.device}, which MVP cannot draw yet.`, m: mi })
  })
  for (const b of plan.beats) for (const a of b.anchors) {
    const w = words[a.i]
    if (!w) out.push({ level: 'stop', text: `Beat ${b.id} is anchored on word ${a.i}, which the video does not have.` })
    else if (a.word && bare(a.word).split(' ')[0] !== bare(w.text)) out.push({ level: 'warn', text: `Beat ${b.id} says its anchor is "${a.word}", but word ${a.i} is "${w.text}": it would fire on the wrong word.` })
  }
  // Pairs complete, second after first, same style.
  const pairs = new Map<string, IntentMoment[]>()
  for (const m of plan.moments) if (m.pair) pairs.set(m.pair, [...(pairs.get(m.pair) ?? []), m])
  for (const [id, ms] of pairs) {
    const first = ms.find((m) => m.pairRole === 'first') ?? ms[0]
    const second = ms.find((m) => m !== first && (m.pairRole === 'second' || !m.pairRole))
    if (!second) { out.push({ level: 'stop', text: `"${first.text}" has no answer on screen (pair ${id}): a question, tease, count or BEFORE needs its other half, or neither.`, m: plan.moments.indexOf(first) }); continue }
    if (second.word_i < first.word_i) out.push({ level: 'stop', text: `"${second.text}" lands before "${first.text}" (pair ${id}).`, m: plan.moments.indexOf(second) })
    // A question card's words are the question, not what is said: its answer waits for the question to be asked.
    if (first.device === 'bubble') {
      const asked = words.findIndex((w, i) => i >= first.word_i && /\?\s*$/.test(w.text))
      if (asked >= 0 && second.word_i <= asked) out.push({ level: 'stop', text: `"${second.text}" answers before the question is finished ("${words[asked].text}" at ${words[asked].start.toFixed(1)} s).`, m: plan.moments.indexOf(second) })
    } else {
      const early = turnTooEarly(first, second, words)
      if (early) out.push({ level: 'stop', text: early, m: plan.moments.indexOf(second) })
    }
    // A question card's answer is a title: the one pair whose halves differ.
    const asked = first.device === 'bubble' && (second.device === 'title' || second.device === 'bubble')
    if (!asked && ((first.style || '') !== (second.style || '') || first.device !== second.device)) out.push({ level: 'warn', text: `"${first.text}" and "${second.text}" are a pair in different styles: both halves use the same style and spot, only the state changes.` })
  }
  // A question card on its own: its answer is shown too, or neither (step 4).
  plan.moments.forEach((m, mi) => { if (m.device === 'bubble' && !m.pair) out.push({ level: 'stop', text: `The question "${m.text}" has no answer on screen: a question card is paired with its answer, or left out.`, m: mi }) })
  // A strike crosses something out for its fix: said as its pair's second half, or in "sub" in the same breath.
  plan.moments.forEach((m, mi) => { if (m.device === 'strike' && !m.pair && !m.sub) out.push({ level: 'stop', text: `"${m.text}" would be crossed out with nothing in its place: a strike shows its fix.`, m: mi }) })
  // A counter shows a number said around it (Vera V02's 99.9%, Movira's 4 PAIRS), never one the speaker did not say.
  plan.moments.forEach((m, mi) => {
    if (m.device !== 'counter') return
    const n = counterNumber(m.text)
    const w = words[m.word_i]
    if (n == null) { out.push({ level: 'stop', text: `The counter "${m.text}" has no number to count.`, m: mi }); return }
    if (!w) return
    const near = words.filter((x) => x.start >= w.start - 4 && x.start <= w.start + 4).map((x) => norm(x.text))
    if (!numbersSaid(near).some((x) => Math.abs(x - n) < 1e-6)) out.push({ level: 'stop', text: `The counter shows ${n}, which is not said around ${w.start.toFixed(1)} s: a number on screen is one the speaker says.`, m: mi })
  })
  // One before and after device per video (4.1: "not a grade split plus a strike plus a split screen").
  const splitAt = plan.moments.findIndex((m) => m.device === 'grade_split')
  const hasSplit = plan.structure.device === 'grade_split' || splitAt >= 0
  if (hasSplit && plan.moments.some((m) => m.device === 'strike')) {
    plan.moments.forEach((m, mi) => {
      if (plan.structure.device === 'strike_pairs' ? m.device === 'grade_split' : m.device === 'strike') out.push({ level: 'stop', text: `"${m.text || m.device}" is a second before and after device: a video gets one, ${plan.structure.device === 'strike_pairs' ? 'the strikes' : 'the grade split'} here.`, m: mi })
    })
  }
  // One list device: numbered tags (or chapter strips), a progress bar or a checklist, never two of them.
  const LISTS: Array<[MomentDevice, Structure, string]> = [['tag', 'list_tags', 'numbered tags'], ['progress', 'progress_bar', 'a progress bar'], ['check', 'checklist', 'a checklist']]
  const lists = LISTS.filter(([d]) => plan.moments.some((m) => m.device === d))
  if (lists.length > 1) {
    const keep = lists.find(([, st]) => st === plan.structure.device) ?? lists[0]
    plan.moments.forEach((m, mi) => { if (lists.some(([d]) => d === m.device) && m.device !== keep[0]) out.push({ level: 'stop', text: `"${m.text}" is a second list device: this video counts with ${keep[2]}, never two.`, m: mi }) })
  }
  // A checklist has two items or more.
  const checks = plan.moments.map((m, mi) => ({ m, mi })).filter((x) => x.m.device === 'check')
  if (checks.length === 1) out.push({ level: 'stop', text: `"${checks[0].m.text}" is a checklist of one: a list ticks off two items or more.`, m: checks[0].mi })
  // A place on a boarding pass is one the speaker names around it; a lower third's name is said, or the product's.
  const said = new Set(words.map((w) => bare(w.text)).filter((x) => x.length >= 3))
  const product = new Set(bare(ctx.product ?? '').split(' ').filter((x) => x.length >= 3))
  plan.moments.forEach((m, mi) => {
    const w = words[m.word_i]
    if (!w) return
    const own = bare(m.text).split(' ').filter((x) => x.length >= 3)
    if (m.device === 'pass') {
      const near = new Set(words.filter((x) => Math.abs(x.start - w.start) <= 4).map((x) => bare(x.text)))
      if (own.length && !own.some((x) => near.has(x))) out.push({ level: 'stop', text: `The boarding pass says "${m.text}", a place not named around ${w.start.toFixed(1)} s.`, m: mi })
    }
    if (m.device === 'lower' && own.length && own.filter((x) => said.has(x) || product.has(x)).length < Math.ceil(own.length / 2)) out.push({ level: 'stop', text: `The lower third says "${m.text}", a name neither said nor the product's.`, m: mi })
  })
  // Confetti once, on a payoff, never on the hook; a lower third once.
  for (const d of ['confetti', 'lower'] as MomentDevice[]) plan.moments.forEach((m, mi) => {
    if (m.device !== d) return
    if (plan.moments.findIndex((x) => x.device === d) !== mi) out.push({ level: 'stop', text: `A second ${d === 'confetti' ? 'confetti burst' : 'lower third'}: once per video.`, m: mi })
    else if (d === 'confetti' && (words[m.word_i]?.start ?? 0) < 2) out.push({ level: 'stop', text: 'Confetti on the hook: it is for a payoff the video has earned.', m: mi })
  })
  // THE OVERLAYS: an arrow's label is a word or three; a call to action mid-video never shows a price, a discount
  // or "free", lands after the hook and before the closing call to action, twice at most, 6 s apart; a reaction
  // is one the kit draws, never on the hook, three at most, 4 s apart.
  const closing = ctaStart(words)
  const spaced = (d: MomentDevice, most: number, gap: number, what: string) => {
    let last = -Infinity, n = 0
    plan.moments.forEach((m, mi) => {
      if (m.device !== d) return
      const t = words[m.word_i]?.start
      if (t == null) return
      if (++n > most) out.push({ level: 'stop', text: `A ${what} more than ${most === 2 ? 'twice' : `${most} times`} in one video: it stops meaning anything.`, m: mi })
      else if (t - last < gap) out.push({ level: 'stop', text: `A ${what} at ${t.toFixed(1)} s comes ${(t - last).toFixed(1)} s after the last: at least ${gap} seconds apart.`, m: mi })
      else last = t
    })
  }
  spaced('arrow', 2, 3, 'arrow')
  spaced('cta', 2, 6, 'call to action mid-video')
  spaced('react', 3, 4, 'reaction sticker')
  plan.moments.forEach((m, mi) => {
    const t = words[m.word_i]?.start
    if (t == null) return
    if (m.device === 'arrow' && m.text.split(' ').filter(Boolean).length > 3) out.push({ level: 'stop', text: `The arrow's label "${m.text}" is long: an arrow says a word or three ("THIS ONE").`, m: mi })
    if (m.device === 'cta') {
      if (CTA_REFUSED.test(`${m.text} ${m.sub ?? ''}`)) out.push({ level: 'stop', text: `The call to action "${m.text}" shows a price, a discount, a sale or "free": it says what to do, nothing more.`, m: mi })
      else if (t < 2) out.push({ level: 'stop', text: `The call to action "${m.text}" would be up at ${t.toFixed(1)} s, on the hook: viewers act once they want it.`, m: mi })
      else if (closing != null && t >= closing - 1) out.push({ level: 'stop', text: `The call to action "${m.text}" lands in the closing call to action, which the end cue already shows.`, m: mi })
    }
    if (m.device === 'react') {
      if (!(REACT_KINDS as readonly string[]).includes(m.text)) out.push({ level: 'stop', text: `"${m.text}" is not a reaction sticker MVP draws (${REACT_KINDS.join(', ')}).`, m: mi })
      else if (t < 2) out.push({ level: 'stop', text: 'A reaction sticker on the hook: it is for a punchline the video has earned.', m: mi })
    }
  })
  // A grade split turns on a word at least a second in, and its colour comes back before the call to action.
  if (splitAt >= 0) {
    const w = words[plan.moments[splitAt].word_i]
    const cta = ctaStart(words)
    if (w && (w.start < 1 || (cta != null && w.start > cta))) out.push({ level: 'stop', text: `The black and white would turn back to colour at ${w.start.toFixed(1)} s, ${w.start < 1 ? 'too soon to read as a before' : 'after the call to action has begun'}.`, m: splitAt })
  }
  // Punches on words, never on a timer: at least 4 s apart.
  let lastPunch = -Infinity
  plan.moments.forEach((m, mi) => {
    if (m.device !== 'punch') return
    const t = words[m.word_i]?.start
    if (t == null) return
    if (t - lastPunch < 4) out.push({ level: 'stop', text: `A punch zoom at ${t.toFixed(1)} s comes ${(t - lastPunch).toFixed(1)} s after the last: punches land on a turn or a punchline, a few per video, never in a row.`, m: mi })
    else lastPunch = t
  })
  // A title is not the caption at that moment (repeatsVoice).
  for (const m of plan.moments) if (repeatsVoice(m, words)) out.push({ level: 'warn', text: `"${m.text}" repeats what is said at that moment, so it reads as a second caption. Show the shape, or a fact the voice does not say.` })
  // Every title inside the brand's rules.
  const r = ctx.rules ?? {}
  plan.moments.forEach((m, mi) => {
    const t = ` ${norm(`${m.text} ${m.sub ?? ''}`)} `
    for (const nv of r.neverSay ?? []) if (nv.trim() && t.includes(` ${norm(nv)} `)) out.push({ level: 'stop', text: `"${m.text}" says "${nv}", which the brand's rules ban.`, m: mi })
    if (r.noPrices && /[$£€]\s?\d|\d+\s?(dollars|bucks)\b/i.test(`${m.text} ${m.sub ?? ''}`)) out.push({ level: 'stop', text: `"${m.text}" shows a price, which the brand's rules ban.`, m: mi })
    if (r.noPercentOff && /\d+\s?%\s*off|percent off/i.test(`${m.text} ${m.sub ?? ''}`)) out.push({ level: 'stop', text: `"${m.text}" shows a percent off, which the brand's rules ban.`, m: mi })
    if (r.noFree && / free /.test(t)) out.push({ level: 'stop', text: `"${m.text}" says "free", which the brand's rules ban.`, m: mi })
  })
  // One structural device, not the last video's.
  if (plan.structure.device !== 'none' && ctx.recent?.[0] === plan.structure.device) out.push({ level: 'warn', text: `The last video also used ${plan.structure.device.replace('_', ' ')}: neighbours look like a template. Choose another.` })
  // Density: 3 to 5 moments per 30 seconds, the hook counted, a pair counted once (Movira v2: 12 in 85 s).
  if (isBusy(plan.moments, seconds)) out.push({ level: 'warn', text: `${titlesCounted(plan.moments)} moments in ${Math.round(seconds)} seconds is busy (3 to 5 per 30 seconds). Clean beats busy.` })
  // The hook title on screen by 0.5 s, or from the first word when speech starts later.
  const titled = plan.moments.filter(isTitle)
  const firstAt = Math.min(...titled.map((m) => momentAt(m, words)))
  if (words.length && titled.length && firstAt > hookLimit(words)) { const fm = titled.find((m) => momentAt(m, words) === firstAt)!; out.push({ level: 'stop', text: `The hook title "${fm.text}" starts at ${firstAt.toFixed(1)} s, on "${words[fm.word_i]?.text ?? ''}": it must be on screen by 0.5 s (from 0.1 s), or from the first word when speech starts later. Most viewers are gone by second 3.` }) }
  if (words.length && !titled.length) out.push({ level: 'warn', text: 'No titles at all: the video has captions only.' })
  // The structure is off before the CTA.
  const cta = ctaStart(words)
  if (cta != null && (plan.structure.device === 'progress_bar' || plan.structure.device === 'list_tags' || plan.structure.device === 'checklist')) {
    const last = plan.moments.filter((m) => m.device === 'progress' || m.device === 'tag' || m.device === 'check').map((m) => (words[m.word_i]?.start ?? 0) + m.dur)
    if (last.some((e) => e > cta + 0.05)) out.push({ level: 'warn', text: 'The list device runs into the call to action: end it before the CTA, or run it across the end card.' })
  }
  // Inserts start on a cut. Checked only once they are drawn: no video lays the director's inserts yet (its
  // B-roll comes from each clip's own edit), so until 2026-12-11 this warned about B-roll no video showed
  // (Seb's Vera V2: "The insert Close-up of rose gold link chain ... so its jump cut shows").
  const cuts = ctx.insertsDrawn ? ctx.cuts ?? [] : []
  for (const x of ctx.insertsDrawn ? plan.inserts : []) {
    const w = words[x.word_i]
    if (!w) { out.push({ level: 'stop', text: `The insert ${x.clip} is anchored on word ${x.word_i}, which the video does not have.` }); continue }
    if (x.end_on_cut && cuts.length && !cuts.some((c) => Math.abs(c - w.start) < 0.6)) out.push({ level: 'warn', text: `The insert ${x.clip} does not start near a cut in the take, so its jump cut shows.` })
  }
  return out
}

/** The titles in order: what a viewer with the sound off reads. Pure. */
export function soundOffRead(plan: IntentPlan, words: IntentWord[]): string[] {
  return plan.moments.filter((m) => !PICTURE_DEVICES.includes(m.device) && m.device !== 'react' && m.text)
    .map((m) => ({ t: words[m.word_i]?.start ?? 0, s: `${m.text}${m.sub ? ` (${m.sub})` : ''}${m.device === 'strike' && m.pairRole === 'first' ? ' [crossed out]' : ''}` }))
    .sort((a, b) => a.t - b.t).map((x) => x.s)
}

// ── STEP 1: WHAT THE DIRECTOR CHOSE, MADE DRAWABLE ──

/** A plan with every moment a check stopped taken out (a pair goes whole),
 *  checked again, and what was taken out said. A plan left with nothing is
 *  null: the video is made as it would be without intent. Pure. */
export function keepPassing(plan: IntentPlan, ctx: Parameters<typeof checkIntent>[1]): { plan: IntentPlan | null; issues: IntentIssue[]; dropped: string[] } {
  const pulled = pullHook(plan, ctx.words)
  let p = pulled.plan
  const dropped: string[] = pulled.moved ? [`"${pulled.moved}" moved to the first word, so the hook is on screen from 0.1 s.`] : []
  for (let round = 0; round < 4; round++) {
    const issues = checkIntent(p, ctx)
    const bad = new Set(issues.filter((x) => x.level === 'stop' && x.m != null).map((x) => x.m as number))
    const pairs = new Set([...bad].map((i) => p.moments[i]?.pair).filter(Boolean))
    if (!bad.size) return { plan: p.moments.length ? p : null, issues, dropped }
    for (const x of issues) if (x.level === 'stop' && x.m != null) dropped.push(x.text)
    p = { ...p, moments: p.moments.filter((m, i) => !bad.has(i) && !(m.pair && pairs.has(m.pair))) }
  }
  const issues = checkIntent(p, ctx)
  return { plan: p.moments.length && !issues.some((x) => x.level === 'stop') ? p : null, issues, dropped }
}

// ── HOW MUCH SHOWS, AND THE MEMBER'S OWN CHANGES (spec section 13) ──

/** The level a moment belongs to: the hook title and the one structural
 *  device are Clean; pairs, numbers, questions and the other titles are
 *  Story; stamps, sticker titles and punch zooms are Bold. A pair goes with
 *  its lower half (a hook that is the first half of a strike keeps its fix). */
export function levelOf(m: IntentMoment, plan: IntentPlan, hook: IntentMoment | null): Intensity {
  const s = plan.structure.device
  const structural = (s === 'grade_split' && (m.device === 'label_pair' || m.device === 'grade_split')) || (s === 'strike_pairs' && m.device === 'strike') || (s === 'list_tags' && m.device === 'tag') || (s === 'progress_bar' && m.device === 'progress') || (s === 'checklist' && m.device === 'check')
  if (m === hook || structural) return 'clean'
  if (m.device === 'punch' || m.device === 'stamp' || m.device === 'confetti' || m.device === 'react' || m.style === 'sticker') return 'bold'
  return 'story'
}
const RANK: Record<Intensity, number> = { clean: 0, story: 1, bold: 2 }

/** The plan at a level: Clean is the hook and the structural device, Story
 *  adds pairs, numbers and questions, Bold adds stamps, stickers and punches.
 *  Pure. */
export function atIntensity(plan: IntentPlan, words: IntentWord[], level: Intensity): IntentPlan {
  const lv = levelsOf(plan, words)
  return { ...plan, moments: plan.moments.filter((m) => RANK[lv.get(m)!] <= RANK[level]) }
}
/** Each moment's level (a pair at its lower half's). Pure. */
export function levelsOf(plan: IntentPlan, words: IntentWord[]): Map<IntentMoment, Intensity> {
  const titled = plan.moments.filter(isTitle)
  const firstAt = Math.min(...titled.map((m) => momentAt(m, words)))
  const hook = titled.find((m) => momentAt(m, words) === firstAt && firstAt <= hookLimit(words)) ?? null
  const lv = new Map(plan.moments.map((m) => [m, levelOf(m, plan, hook)]))
  for (const m of plan.moments) if (m.pair) for (const o of plan.moments) if (o.pair === m.pair && RANK[lv.get(o)!] < RANK[lv.get(m)!]) lv.set(m, lv.get(o)!)
  return lv
}

/** A change the member made to one of the director's moments on the video's
 *  card: taken out, or its words changed. Kept with the video, and logged so
 *  a change made again and again can become a rule (spec section 13). */
export interface IntentEdit { i: number; remove?: boolean; text?: string; sub?: string; /** A plain title made a stamp, or a stamp a title. */ device?: 'title' | 'stamp'; /** A title's style swapped (INTENT_TITLE_STYLES). */ style?: string; at: string }

/** The plan with the member's changes: a moment taken out takes its pair
 *  with it (a BEFORE never shows without its AFTER); new words replace the
 *  director's. Edits that point at no moment are ignored. Pure. */
export function withEdits(plan: IntentPlan, edits: IntentEdit[] | null | undefined): IntentPlan {
  if (!edits?.length) return plan
  const last = new Map<number, IntentEdit>()
  for (const e of edits) if (Number.isInteger(e.i) && e.i >= 0 && e.i < plan.moments.length) last.set(e.i, { ...(last.get(e.i) ?? { i: e.i, at: e.at }), ...e })
  const gone = new Set<string>()
  for (const [i, e] of last) if (e.remove && plan.moments[i].pair) gone.add(plan.moments[i].pair!)
  const moments = plan.moments.flatMap((m, i) => {
    const e = last.get(i)
    if (e?.remove || (m.pair && gone.has(m.pair))) return []
    if (!e) return [m]
    const text = e.text != null ? str(e.text, 60) : m.text
    const sub = e.sub != null ? str(e.sub, 60) || undefined : m.sub
    // A swap only between a plain title and a stamp, never inside a pair (a pair's halves share a device).
    const device = e.device && !m.pair && (m.device === 'title' || m.device === 'stamp') ? e.device : m.device
    const style = e.style && ((device === 'title' && (INTENT_TITLE_STYLES as readonly string[]).includes(e.style)) || (device === 'cta' && (CTA_STYLES as readonly string[]).includes(e.style)) || (device === 'react' && (REACT_KINDS as readonly string[]).includes(e.style))) ? e.style : m.style
    // A reaction's kind is its words: a new kind picked on the card is both.
    const said = device === 'react' && style && style !== m.style ? style : text
    return said || PICTURE_DEVICES.includes(m.device) ? [{ ...m, text: said, sub, device, ...(style ? { style } : {}) }] : []
  })
  return { ...plan, moments }
}

/** A title the look kit draws (public/look-kit/kit.js frame). */
export interface KitTitle { style: string; text: string; from: number; to: number; x?: number; y?: number; size?: number; rotate?: number; sub?: string; turn?: number; label?: string; /** An arrow's point: where the product is. */ tx?: number; ty?: number }
/** A call to action mid-video, drawn like the end cue (kit.js frame cues). */
export interface KitCue { variant: string; text: string; from: number; to: number }

/** What moves the picture itself, drawn by the video server under the titles
 *  (ingest-service/edit-filters.js cleanMoves): black and white from `from`
 *  until the turning word, and punch zooms. */
/** Said on the card when the black and white is left out because the product itself is on screen in it. */
export const GREY_PRODUCT_NOTE = 'The black and white was left out: the product you sell is on screen in the part that would be grey, so it would look like the thing the video turns away from.'
export interface KitMoves { mono: { from: number; until: number } | null; punches: Array<{ at: number; amount: number }>; /** Where the punches push toward: the face, when the take has a face map. */ focus?: { x: number; y: number } }

/** Where each kind of title sits, from the renders (the stills of
 *  intent-editing-prompt.pdf, and the shipped edits): the hook and the
 *  moments over the shirt below the chin (Movira's hook at y 0.7, K55's
 *  strike at 0.67), paired labels above the head (204's BEFORE at 0.22),
 *  list tags small at the top left (Movira's 1 OF 5). A selfie's face fills
 *  the upper middle, so nothing sits there until each take has a face map
 *  (step 3). */
export const SLOTS = { hook: { x: 0.5, y: 0.65 }, label: { x: 0.5, y: 0.22 }, tag: { x: 0.2, y: 0.27 }, low: { x: 0.5, y: 0.65 } }
type Slot = keyof typeof SLOTS

/** A title's width as a share of the frame, roughly, from its longest line:
 *  wide enough never to underestimate (measured on the kit's tape). Pure. */
const widthOf = (text: string, size: number) => Math.max(...text.split('\n').map((l) => l.length)) * size * 0.9
/** Two lines when one would run wide, broken at the space nearest the middle. Pure. */
function fitLines(text: string, size: number): string {
  if (text.includes('\n') || widthOf(text, size) <= 0.84) return text
  const mid = text.length / 2
  let best = -1
  for (let i = 0; i < text.length; i++) if (text[i] === ' ' && (best < 0 || Math.abs(i - mid) < Math.abs(best - mid))) best = i
  return best > 0 ? `${text.slice(0, best)}\n${text.slice(best + 1)}` : text
}
/** The title's centre, moved in so it never runs off the frame. Pure. */
const keepIn = (x: number, text: string, size: number) => { const half = Math.min(0.46, widthOf(text, size) / 2); return Math.round(Math.min(1 - half - 0.04, Math.max(half + 0.04, x)) * 1000) / 1000 }
/** The size the kit draws a title at when none is given, for the width guess. */
const SIZE_GUESS = 0.06
/** Captions under a low title: lower, so they never touch (spec section 6). */
export const CAPTIONS_UNDER_LOW = 0.8
/** The kit pieces that size themselves to the frame (the strike fits 0.8 of
 *  it, the question card is 0.8 wide, the counter and the stamp are boxes):
 *  centred as they are, never broken into lines here. */
const SELF_SIZED = ['strike', 'counter', 'bubble', 'ink', 'pass', 'gifttag']
/** Pieces placed by their top edge (the lower third also by its left), not their centre. */
const TOP_ANCHORED: Record<string, number> = { lower: 0.045, chapter: 0.037 }
/** A title's half height and its left and right edges, as shares of the
 *  frame, from how the look kit draws each style (sizes are shares of the
 *  frame's width, which is 0.5625 of its height). Generous, never under. Pure. */
export function extentOf(t: KitTitle): { half: number; xs: [number, number]; dy: number } {
  const e = extentOf0(t)
  // A piece placed by its top edge reaches below it; a gift tag's twine reaches above it.
  return { ...e, dy: t.style in TOP_ANCHORED ? TOP_ANCHORED[t.style] : t.style === 'gifttag' ? -0.06 : 0 }
}
function extentOf0(t: KitTitle): { half: number; xs: [number, number] } {
  const WH = 0.5625
  const x = t.x ?? 0.5
  const len = (s?: string) => Math.max(3, String(s || '').replace(/\n/g, ' ').length)
  const span = (w: number): [number, number] => [Math.max(0, x - w / 2), Math.min(1, x + w / 2)]
  if (t.style === 'lower') return { half: TOP_ANCHORED.lower, xs: [Math.max(0, x - 0.02), 0.95] }
  if (t.style === 'chapter') return { half: TOP_ANCHORED.chapter, xs: [0, 1] }
  if (t.style === 'pass') return { half: (0.86 * 0.44 * WH) / 2 + 0.02, xs: span(0.88) }
  if (t.style === 'gifttag') { const tw = t.size ?? 0.62; const lines = t.text.split('\n').length; return { half: (tw * (0.42 + 0.16 * Math.max(0, lines - 1) + (t.sub ? 0.1 : 0)) * WH) / 2 + 0.06, xs: span(tw) } }
  if (t.style === 'strike') {
    const sa = Math.min(0.15, 0.8 / (len(t.text) * 0.76)), sb = t.sub ? Math.min(0.17, 0.8 / (len(t.sub) * 0.74)) : 0
    return { half: ((sa + sb) * 1.1 * WH) / 2 + 0.01, xs: span(Math.min(0.9, Math.max(len(t.text) * sa * 0.76, len(t.sub) * sb * 0.74))) }
  }
  if (t.style === 'counter') { const z = t.size ?? 0.2; return { half: ((1.1 * z + (t.sub ? 0.3 * z : 0) + 0.22 * z) * WH) / 2, xs: span(Math.min(0.9, (len(t.text) * 0.62 + 0.7) * z)) } }
  if (t.style === 'bubble') { const lines = Math.ceil((len(t.text) * 0.058 * 0.55) / 0.71); return { half: ((0.075 + 0.052 + lines * 0.07) * WH) / 2, xs: span(0.8) } }
  if (t.style === 'ink') { const w = t.size ?? 0.62; return { half: (w * (t.sub ? 0.5 : 0.4) * WH) / 2 + 0.01, xs: span(w) } }
  // An arrow by its label (its line runs to the product, which titles keep off anyway); a reaction by its square.
  if (t.style === 'arrow') { const z = t.size ?? arrowLabelSize(t.text); return { half: arrowLabelHalf(z), xs: span(arrowLabelWidth(t.text, z)) } }
  if (t.style === 'react') { const z = t.size ?? 0.2; return { half: (z * WH) / 2 + 0.012, xs: span(z + 0.02) } }
  const z = t.size ?? SIZE_GUESS
  const lines = t.text.split('\n').length
  return { half: (lines * z * 1.3 * WH) / 2 + 0.012, xs: span(Math.min(0.92, widthOf(t.text, z) + 0.04)) }
}

/** An arrow's label, as the kit draws it (kit.js TITLE.arrow): its text size as a share of the frame's width by
 *  default, and its width and half height (shares of the frame) at a size. */
const arrowLabelSize = (text: string) => Math.min(0.056, 0.42 / (Math.max(4, text.length) * 0.66))
const arrowLabelWidth = (text: string, size = arrowLabelSize(text)) => Math.max(4, text.length) * 0.7 * size + 1.4 * size
const arrowLabelHalf = (size: number) => (1.7 * size * 0.5625) / 2 + 0.004
/** Where an arrow's label sits and where it points (shares of the frame): the label beside the product, clear of
 *  the face and the product, smaller when room is short; the point on the product's edge nearest the label, a
 *  little inside it, so the tip touches the product and never a corner of empty box. The arrow shows at least a
 *  tenth of the frame's width outside its label, runs 0.75 of it at most, and never crosses the face. Null when
 *  no spot is clear. Pure. */
export function arrowAim(product: Box, text: string, face: Box | null): { x: number; y: number; tx: number; ty: number; size: number; xs: [number, number] } | null {
  const [bx, by, bw, bh] = product
  const cx = bx + bw / 2, cy = by + bh / 2
  const HW = 1 / 0.5625
  const r3 = (z: number) => Math.round(z * 1000) / 1000
  const inside = (b: Box | null, x: number, y: number) => !!b && x > b[0] && x < b[0] + b[2] && y > b[1] && y < b[1] + b[3]
  const away = cx < 0.5 ? 1 : 0
  const s0 = arrowLabelSize(text)
  let best: { x: number; y: number; tx: number; ty: number; size: number; xs: [number, number]; score: number } | null = null
  for (const [k, size] of [s0, Math.min(s0, 0.045), Math.min(s0, 0.038)].entries()) {
    if (k && size === s0) continue
    const w = arrowLabelWidth(text, size), half = arrowLabelHalf(size)
    const hits = (b: Box | null, x: number, y: number) => !!b && x - w / 2 < b[0] + b[2] + 0.02 && x + w / 2 > b[0] - 0.02 && y - half < b[1] + b[3] + 0.02 && y + half > b[1] - 0.02
    for (const side of [0, 1]) for (const step of [0, 0.5, 1]) for (let y = 0.14; y <= 0.721; y += 0.04) {
      // Along the frame's edge, or stepped toward the middle.
      const edge = side ? 1 - w / 2 - 0.03 : w / 2 + 0.03
      const x = edge + (0.5 - edge) * step * 0.4
      if (hits(product, x, y) || hits(face, x, y)) continue
      const px = Math.min(bx + bw, Math.max(bx, x)), py = Math.min(by + bh, Math.max(by, y))
      const tx = px + (cx - px) * 0.15, ty = py + (cy - py) * 0.15
      const dx = tx - x, dy = (ty - y) * HW, len = Math.hypot(dx, dy)
      if (len > 0.75 || len === 0) continue
      // How far the arrow shows outside its label.
      const out = len - Math.min(dx ? w / 2 / Math.abs(dx / len) : Infinity, dy ? (half * HW) / Math.abs(dy / len) : Infinity) - 0.015
      if (out < 0.1) continue
      if ([0.25, 0.5, 0.75, 0.9].some((q) => inside(face, x + (tx - x) * q, y + (ty - y) * q))) continue
      const score = Math.abs(out - 0.2) + (side === away ? 0 : 0.08) + k * 0.1 + step * 0.03
      if (!best || score < best.score) best = { x: r3(x), y: r3(y), tx: r3(tx), ty: r3(ty), size: r3(size), xs: [r3(x - w / 2), r3(x + w / 2)], score }
    }
  }
  return best ? { x: best.x, y: best.y, tx: best.tx, ty: best.ty, size: best.size, xs: best.xs } : null
}
/** A call to action mid-video stays up this long at least, and starts at most this long after its words. */
const CUE_MIN = 1.4, CUE_LATE = 1.5

/** How long before its word the colour starts to come back, and a punch starts to push, so each peaks on the word (204's colour at frame 386, its "Since" at 12.954 s). */
const COLOUR_LEAD = 0.08, PUNCH_LEAD = 0.04
/** A punch zoom's size (spec 4.9: "a quick bump of 6 to 12 %"). */
export const PUNCH_AMOUNT = 0.08

/** The director's plan as the look kit's titles and progress bar and the
 *  video server's moves: each on its word, the hook from 0.1 s, paired labels
 *  in one spot (the first until the second lands), a strike as one title
 *  crossing out on its turning word, a question card until its answer, list
 *  tags at the top left, other moments below the chin; nothing in one spot
 *  overlapping (a two-part title is never cut before it has turned: what
 *  would step on it is left out and said), nothing in the body running into
 *  the call to action; the captions moved down when a title sits low; black
 *  and white until the turning word, and punches on their words. Pure. */
export interface KitChecklist { from: number; to: number; title?: string; items: Array<{ text: string; at: number }>; y: number }
export function intentToKit(plan: IntentPlan, words: IntentWord[], o: { seconds: number; ctaFrom: number | null; style: string; slots?: Partial<typeof SLOTS>; focus?: { x: number; y: number } | null; faces?: FaceSample[] | null }): { titles: KitTitle[]; progress: { from: number; to: number; marks: Array<{ text: string; at: number }> } | null; checklist: KitChecklist | null; cues: KitCue[]; captionsY: number | null; moves: KitMoves | null; notes: string[] } {
  const r = (x: number) => Math.round(x * 100) / 100
  const r3 = (x: number) => Math.round(x * 1000) / 1000
  const slots = { ...SLOTS, ...(o.slots ?? {}) }
  const end = Math.max(0, o.seconds - 0.05)
  const stopBody = o.ctaFrom != null && o.ctaFrom > 1 ? o.ctaFrom - 0.1 : end
  const notes: string[] = []
  const styleOf = (m: IntentMoment) => ((INTENT_TITLE_STYLES as readonly string[]).includes(m.style || '') ? (m.style as string) : o.style)
  type Raw = KitTitle & { slot: Slot; keepTo?: number }
  const raw: Raw[] = []
  const sized = (t: Raw): Raw => {
    const at = slots[t.slot]
    if (t.style in TOP_ANCHORED) return { ...t, x: t.style === 'lower' ? 0.07 : 0.5, y: Math.round((at.y - TOP_ANCHORED[t.style]) * 1000) / 1000 }
    if (SELF_SIZED.includes(t.style)) return { ...t, x: 0.5, y: at.y }
    const z = t.size ?? SIZE_GUESS
    const text = t.slot === 'tag' ? t.text : fitLines(t.text, z)
    return { ...t, text, x: keepIn(at.x, text, z), y: at.y }
  }
  const titled = plan.moments.filter(isTitle)
  const firstAt = Math.min(...titled.map((m) => momentAt(m, words)))
  const pairs = new Map<string, IntentMoment[]>()
  for (const m of plan.moments) if (m.pair) pairs.set(m.pair, [...(pairs.get(m.pair) ?? []), m])
  const otherHalf = (m: IntentMoment) => (m.pair ? (pairs.get(m.pair) ?? []).find((x) => x !== m) ?? null : null)
  const faces = o.faces?.length ? o.faces : null
  for (const m of titled) {
    if (m.device === 'progress' || m.device === 'check') continue
    const from = momentAt(m, words)
    if (!Number.isFinite(from)) continue
    const isHook = from === firstAt && from <= hookLimit(words)
    const slot: Slot = isHook ? 'hook' : 'low'
    const stop = isHook ? end : stopBody
    const second = m.pairRole === 'first' ? otherHalf(m) : null
    if (m.device === 'label_pair') {
      const until = second ? momentAt(second, words) - 0.03 : from + Math.max(1.2, m.dur)
      raw.push({ style: styleOf(m), text: m.text, from, to: Math.min(until, end), slot: 'label' })
      continue
    }
    // Numbered tags at the top left; or chapter strips low across the frame (Movira v1, the creator's pick: "1 \u00b7 COMPRESSION").
    if (m.device === 'tag' && m.style === 'chapter') { raw.push({ style: 'chapter', text: m.text, ...(m.sub ? { sub: m.sub } : {}), from, to: Math.min(from + Math.max(1.6, m.dur), stopBody), slot: 'low' }); continue }
    if (m.device === 'tag') { raw.push({ style: 'tape', text: m.sub ? `${m.text} ${m.sub}` : m.text, from, to: Math.min(from + Math.max(1.2, m.dur), stopBody), slot: 'tag', size: 0.045, rotate: -3 }); continue }
    if (m.device === 'lower') { raw.push({ style: 'lower', text: m.text, ...(m.sub ? { sub: m.sub } : {}), from, to: Math.min(from + Math.max(2.5, m.dur), stop), slot: 'low' }); continue }
    if (m.device === 'pass') { raw.push({ style: 'pass', text: m.text.length > 12 && !m.text.includes('\n') ? fitLines(m.text, 0.1) : m.text, ...(m.sub ? { sub: m.sub } : {}), from, to: Math.min(from + Math.max(2, m.dur), stop), slot }); continue }
    if (m.device === 'gift') {
      // A gift tag swings in across the middle of the frame: only where the face map shows it clears the face (4.11).
      if (!faces) { notes.push(`The gift tag "${m.text}" was left out: it swings across the frame, and this video has no face map to keep it off the face.`); continue }
      raw.push({ style: 'gifttag', text: m.text, ...(m.sub ? { sub: m.sub } : {}), from, to: Math.min(from + Math.max(2, m.dur), stop), slot }); continue
    }
    if (m.device === 'strike') {
      // A strike pair is one title: the old words up on the first half's word, crossed out on the second's, the fix under them.
      if (m.pairRole === 'second' && otherHalf(m)?.device === 'strike') continue
      if (second && second.device === 'strike') {
        const two = twoPartTitle(m, second, words)
        raw.push({ style: 'strike', text: two.text, sub: two.sub, turn: two.turn, from: two.from, to: Math.min(two.to, stop), slot, keepTo: two.from + two.turn + 0.8 })
      } else if (m.sub) raw.push({ style: 'strike', text: m.text, sub: m.sub, from, to: Math.min(from + Math.max(1.6, m.dur), stop), slot })
      continue
    }
    if (m.device === 'bubble') {
      // The question card holds until its answer lands in the same spot.
      const until = second ? momentAt(second, words) - 0.03 : from + Math.max(1.6, m.dur)
      raw.push({ style: 'bubble', text: m.text, label: 'The question', from, to: Math.min(until, stop), slot })
      continue
    }
    if (m.device === 'counter') { raw.push({ style: 'counter', text: String(counterNumber(m.text) ?? m.text) + (/\+/.test(m.text) ? '+' : /%/.test(m.text) ? '%' : ''), ...(m.sub ? { sub: m.sub } : {}), from, to: Math.min(from + Math.max(1.6, m.dur), stop), slot }); continue }
    if (m.device === 'stamp') { raw.push({ style: 'ink', text: m.text, ...(m.sub ? { sub: m.sub } : {}), from, to: Math.min(from + Math.max(1.4, m.dur), stop), slot }); continue }
    // A title (a tease and its reveal are two titles in one spot: the first gives way as the second lands).
    raw.push({ style: styleOf(m), text: m.sub ? `${m.text}\n${m.sub}` : m.text, from, to: Math.min(from + Math.max(1.2, m.dur), stop), slot })
  }
  // THE FACE MAP (step 3): each title moved from its usual spot to the nearest one covering neither the face nor
  // the product held up while it is on screen; one that cannot be kept clear stays, and is said.
  const placedAll = raw.map(sized).flatMap((t) => {
    if (!faces) return [t]
    const { half, xs, dy } = extentOf(t)
    const c = clearOf({ y: (t.y ?? 0.5) + dy, half, xs, face: boxDuring(faces, t.from, t.to, 'face'), product: boxDuring(faces, t.from, t.to, 'product') })
    if (c.covers && t.style === 'gifttag') { notes.push(`The gift tag "${t.text}" was left out: there was no spot where it would not swing across the ${c.covers === 'face' ? 'face' : 'product held up'}.`); return [] }
    if (c.covers) notes.push(`"${t.text.replace(/\n/g, ' ')}" sits over the ${c.covers === 'face' ? 'face' : 'product held up'} at ${t.from.toFixed(1)} s: no clear spot while it is up.`)
    return [{ ...t, y: Math.round((c.y - dy) * 1000) / 1000 }]
  })
  // One title at a time in each band of the frame: an earlier one ends as the next begins, unless it would be
  // cut before it has turned, when the later one is left out and said.
  const placed = placedAll.sort((a, b) => a.from - b.from)
  const out: Raw[] = []
  for (const t of placed) {
    const clash = out.filter((p) => Math.abs((p.y ?? 0) - (t.y ?? 0)) < 0.08 && t.from < p.to)
    if (clash.some((p) => p.keepTo != null && t.from - 0.05 < p.keepTo)) { notes.push(`"${t.text.replace(/\n/g, ' ')}" was left out: it would cover "${clash[0].text.replace(/\n/g, ' ')}" before it turns.`); continue }
    for (const p of clash) p.to = Math.max(p.from + 0.4, t.from - 0.05)
    out.push(t)
  }
  const titles: KitTitle[] = out.filter((t) => t.to - t.from >= 0.4).map(({ slot: _s, keepTo: _k, ...t }) => ({ ...t, from: r(t.from), to: r(t.to) }))
  // CONFETTI on its payoff word: a burst over the whole frame, on no title's spot.
  for (const m of plan.moments.filter((x) => x.device === 'confetti')) {
    const from = momentAt(m, words)
    if (Number.isFinite(from) && from < stopBody - 0.5) titles.push({ style: 'confetti', text: 'confetti', from: r(from), to: r(Math.min(from + 1.8, stopBody)), x: 0.5, y: 0.45 })
  }
  // THE CHECKLIST: every item up front, each ticked on the word where it is named, off the face, ending before the call to action.
  const items = plan.moments.filter((m) => m.device === 'check').map((m) => ({ text: m.text, at: r(momentAt(m, words)), head: m.sub })).filter((m) => Number.isFinite(m.at)).sort((a, b) => a.at - b.at).slice(0, 6)
  let checklist: KitChecklist | null = null
  if (items.length >= 2 && items[0].at < stopBody - 1) {
    const from = r(Math.max(0, items[0].at - 0.3)), to = r(Math.min(stopBody, items[items.length - 1].at + 2.5))
    const title = items.find((x) => x.head)?.head
    const half = ((items.length + (title ? 1.25 : 0.35) + 0.25) * 0.088 * 0.5625) / 2
    const c = faces ? clearOf({ y: 0.6, half, xs: [0.17, 0.83], face: boxDuring(faces, from, to, 'face'), product: boxDuring(faces, from, to, 'product') }) : { y: 0.6, covers: null }
    if (c.covers) notes.push(`The checklist sits over the ${c.covers === 'face' ? 'face' : 'product held up'}: no clear spot while it is up.`)
    checklist = { from, to, ...(title ? { title } : {}), items: items.map(({ text, at }) => ({ text, at })), y: c.y }
  }
  const marks = plan.moments.filter((m) => m.device === 'progress').map((m) => ({ text: m.text, at: r(momentAt(m, words)) })).filter((m) => Number.isFinite(m.at)).sort((a, b) => a.at - b.at)
  const progress = marks.length >= 2 ? { from: r(Math.max(0, marks[0].at - 0.2)), to: r(Math.min(stopBody, marks[marks.length - 1].at + 2.5)), marks } : null
  // THE OVERLAYS (Seb, 2026-12-08), placed after the titles and giving way to them: what would cover a title or
  // the checklist on screen at the time is left out and said.
  const busy = (from: number, to: number, y: number, half: number, xs: [number, number]): string | null => {
    const hit = titles.find((t) => {
      if (t.style === 'confetti' || t.from >= to || t.to <= from) return false
      const e = extentOf(t)
      return Math.abs((t.y ?? 0.5) + e.dy - y) < e.half + half + 0.01 && e.xs[0] < xs[1] && e.xs[1] > xs[0]
    })
    if (hit) return `"${hit.text.replace(/\n/g, ' ')}"`
    if (checklist && checklist.from < to && checklist.to > from && xs[1] > 0.17 && xs[0] < 0.83 && Math.abs(checklist.y - y) < 0.25) return 'the checklist'
    return null
  }
  // An arrow at the product, aimed from the face map's box of the product held up when its words are said.
  for (const m of plan.moments.filter((x) => x.device === 'arrow')) {
    const from = momentAt(m, words)
    if (!Number.isFinite(from) || from >= stopBody - 0.6) continue
    const to = Math.min(from + Math.min(3, Math.max(1.6, m.dur)), stopBody)
    const label = m.text.replace(/\n/g, ' ')
    if (!faces) { notes.push(`The arrow "${label}" was left out: MVP has not looked at where the product is in this video.`); continue }
    const box = boxDuring(faces, from, from + 0.6, 'product')
    if (!box) { notes.push(`The arrow "${label}" was left out: the product is not in the shot at ${from.toFixed(1)} s.`); continue }
    const aim = arrowAim(box, label, boxDuring(faces, from, to, 'face'))
    if (!aim) { notes.push(`The arrow "${label}" was left out: no spot for it clear of the face and the product.`); continue }
    const clash = busy(from, to, aim.y, arrowLabelHalf(aim.size), aim.xs)
    if (clash) { notes.push(`The arrow "${label}" was left out: ${clash} is on screen there then.`); continue }
    titles.push({ style: 'arrow', text: label, from: r(from), to: r(to), x: aim.x, y: aim.y, tx: aim.tx, ty: aim.ty, size: aim.size })
  }
  // A reaction sticker high on the side away from the face.
  for (const m of plan.moments.filter((x) => x.device === 'react')) {
    const from = momentAt(m, words)
    if (!Number.isFinite(from) || from >= stopBody - 0.6) continue
    const to = Math.min(from + 1.6, stopBody)
    const face = faces ? boxDuring(faces, from, to, 'face') : null
    const x = face && face[0] + face[2] / 2 > 0.5 ? 0.2 : 0.8
    const half = (0.2 * 0.5625) / 2 + 0.012, xs: [number, number] = [x - 0.11, x + 0.11]
    const c = faces ? clearOf({ y: 0.28, half, xs, face, product: boxDuring(faces, from, to, 'product') }) : { y: 0.28, covers: null }
    if (c.covers) { notes.push(`The ${m.text} sticker was left out: no spot clear of the ${c.covers === 'face' ? 'face' : 'product'} then.`); continue }
    const clash = busy(from, to, c.y, half, xs)
    if (clash) { notes.push(`The ${m.text} sticker was left out: ${clash} is on screen there then.`); continue }
    titles.push({ style: 'react', text: m.text, from: r(from), to: r(to), x, y: c.y, rotate: x > 0.5 ? 8 : -8 })
  }
  titles.sort((a, b) => a.from - b.from)
  // A call to action mid-video, low where the end cue sits (the captions lift above it while it is up): it waits
  // for a low title to finish, and is left out when it would start long after its words or not stay up.
  const cues: KitCue[] = []
  for (const m of plan.moments.filter((x) => x.device === 'cta').sort((a, b) => momentAt(a, words) - momentAt(b, words))) {
    const said = momentAt(m, words)
    const text = m.text.replace(/\n/g, ' ').toUpperCase().slice(0, 28)
    if (!Number.isFinite(said) || !text) continue
    const lowOn = (a: number, b: number) => titles.filter((t) => t.style !== 'confetti' && (t.y ?? 0) >= 0.5 && t.from < b && t.to > a)
    const from = Math.max(said, ...lowOn(said, said + 0.05).map((t) => t.to + 0.05))
    const later = titles.filter((t) => t.style !== 'confetti' && (t.y ?? 0) >= 0.5 && t.from >= from).map((t) => t.from - 0.05)
    const to = Math.min(from + Math.max(2.2, m.dur), stopBody - 0.1, ...later)
    if (from - said > CUE_LATE) { notes.push(`The call to action "${text}" was left out: a title is up for ${(from - said).toFixed(1)} s after its words.`); continue }
    if (to - from < CUE_MIN) { notes.push(`The call to action "${text}" was left out: it could not stay up long enough before the next title or the end.`); continue }
    if (checklist && checklist.from < to && checklist.to > from) { notes.push(`The call to action "${text}" was left out: the checklist is up then.`); continue }
    cues.push({ variant: (CTA_STYLES as readonly string[]).includes(m.style || '') ? (m.style as string) : 'flash', text, from: r(from), to: r(to) })
  }
  const low = titles.some((t) => !['confetti', 'react'].includes(t.style) && (t.y ?? 0) >= 0.55) || (!!checklist && checklist.y >= 0.5)
  // THE GRADE SPLIT: black and white from the before's first word (0 when it opens the video) until the turning word.
  let mono: KitMoves['mono'] = null
  const splitMoment = plan.moments.find((m) => m.device === 'grade_split')
  if (plan.structure.device === 'grade_split' || splitMoment) {
    const params = plan.structure.params ?? {}
    const labels = plan.moments.filter((m) => m.device === 'label_pair')
    const turnI = [Number(params.until_word_i), splitMoment?.word_i, labels.find((m) => m.pairRole === 'second')?.word_i].find((i) => Number.isInteger(i) && words[i as number])
    const fromI = [Number(params.from_word_i), labels.find((m) => m.pairRole === 'first')?.word_i].find((i) => Number.isInteger(i) && words[i as number])
    if (turnI != null) {
      const until = r3(Math.max(0, words[turnI].start - COLOUR_LEAD))
      const from = fromI != null && fromI > 0 && words[fromI].start < until - 1 ? r3(Math.max(0, words[fromI].start - COLOUR_LEAD)) : 0
      // Never the product greyed out (Seb, 2026-12-11, Vera's Copper: "most of this product usually is not real copper"
      // played over the real bracelet in black and white, and it turned to colour on "this one is different": the same
      // bracelet the whole time, so it made no sense). The grey is the before, so it shows only what the video turns away from.
      const grey = (o.faces ?? []).filter((s) => s.t >= from - 0.25 && s.t <= until)
      const productShown = grey.filter((s) => s.product).length
      if (!(until >= 1 && (o.ctaFrom == null || until < o.ctaFrom))) notes.push(`The black and white was left out: its colour would come back at ${until.toFixed(1)} s.`)
      else if (productShown && productShown >= Math.min(2, grey.length)) notes.push(GREY_PRODUCT_NOTE)
      else mono = { from, until }
    } else notes.push('The black and white was left out: the director gave it no turning word.')
  }
  const punches = plan.moments.filter((m) => m.device === 'punch' && words[m.word_i]).map((m) => ({ at: r3(Math.max(0, words[m.word_i].start - PUNCH_LEAD)), amount: PUNCH_AMOUNT })).sort((a, b) => a.at - b.at)
  const moves: KitMoves | null = mono || punches.length ? { mono, punches } : null
  return { titles, progress, checklist, cues, captionsY: low ? CAPTIONS_UNDER_LOW : null, moves: moves && o.focus ? { ...moves, focus: o.focus } : moves, notes }
}
