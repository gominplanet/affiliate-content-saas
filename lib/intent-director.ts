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

export interface IntentWord { text: string; start: number; end: number }

export const BEAT_TYPES = ['before_after', 'old_new', 'myth_truth', 'list', 'steps', 'question', 'number', 'named_thing', 'pointer', 'demo', 'twist', 'verdict', 'journey', 'recipient', 'claim_terms'] as const
export type BeatType = typeof BEAT_TYPES[number]
export const ARC_ROLES = ['hook', 'setup', 'turn', 'proof', 'offer', 'cta'] as const
export type ArcRole = typeof ARC_ROLES[number]

/** One structural device per video (section 7). */
export const STRUCTURES = ['grade_split', 'strike_pairs', 'list_tags', 'progress_bar', 'checklist', 'none'] as const
export type Structure = typeof STRUCTURES[number]

/** The moment devices, and which of them the renderer draws today. The rest
 *  are in the build order (docs/video-specs/intent-editing-answer.md); the
 *  director is only ever offered what can be drawn. */
export const MOMENT_DEVICES = ['title', 'label_pair', 'strike', 'tag', 'progress', 'counter', 'bubble', 'stamp', 'punch', 'grade_split'] as const
export type MomentDevice = typeof MOMENT_DEVICES[number]
export const DRAWN_TODAY: MomentDevice[] = ['title', 'label_pair', 'progress']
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

const BEFORE_CUES = [['before'], ['i', 'used', 'to'], ['for', 'years'], ['back', 'when'], ['used', 'to', 'mean'], ['every', 'december']]
const AFTER_CUES = [['since'], ['now'], ['these', 'days'], ['not', 'anymore'], ['this', 'year'], ['then', 'i', 'found']]
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, hundred: 100 }
const ORDINALS: Record<string, number> = { first: 1, one: 1, second: 2, two: 2, third: 3, three: 3, fourth: 4, four: 4, fifth: 5, five: 5, sixth: 6, six: 6 }
const LIST_NOUNS = /^(things|ways|differences|tests|reasons|mistakes|tips|steps|features|signs|rules|questions|secrets|myths)$/
const QUESTION_CUES = [['what', 'if'], ['why', 'not'], ['isnt', 'it'], ['somebody', 'asked'], ['someone', 'asked'], ['do', 'you'], ['what', 'actually']]
const MYTH_CUES = [['i', 'thought'], ['everyone', 'says'], ['youd', 'think'], ['are', 'just'], ['you', 'dont', 'need'], ['tells', 'me']]
const TWIST_CUES = [['turns', 'out'], ['heres', 'the', 'thing'], ['guess', 'what'], ['so', 'this', 'year']]
const POINTER_CUES = [['look', 'at', 'this'], ['watch'], ['see', 'that']]
const TERMS_CUES = [['covered', 'for', 'life'], ['guarantee'], ['guaranteed'], ['warranty'], ['return'], ['money', 'back']]
const CTA_CUES = [['link', 'below'], ['tap'], ['shop'], ['get', 'yours'], ['dont', 'sleep', 'on'], ['click']]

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
export function spotBeats(words: IntentWord[]): SpottedBeat[] {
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
  // Old against new: "my old ..." or "the old ones ..." then "these" within the next sentences, each pair once.
  let from = 0
  for (let n = 0; n < 8; n++) {
    const o = ws.findIndex((x, i) => i >= from && x === 'old' && /^(my|the|our)$/.test(ws[i - 1] || ''))
    if (o < 0) break
    const t = ws.findIndex((x, i) => i > o + 2 && i < o + 30 && /^(these|this)$/.test(x))
    if (t < 0) { from = o + 1; continue }
    out.push({ type: 'old_new', anchors: [{ role: 'old', word: w(o - 1), i: o - 1 }, { role: 'new', word: w(t), i: t }], at: at(o - 1), why: `the old thing, then "${w(t)}": a strike pair` })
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

/** Where the call to action starts (its first cue word), or null. Pure. */
export function ctaStart(words: IntentWord[]): number | null {
  const ws = words.map((w) => bare(w.text))
  const hit = firstOf(ws, CTA_CUES, Math.floor(ws.length * 0.6))
  return hit ? words[hit.i].start : null
}

// ── THE MODEL CALL (section 11, adapted) ──

/** The director's system prompt, offered only the devices that can be drawn. */
export function intentSystem(devices: MomentDevice[] = DRAWN_TODAY): string {
  return `You are the editor of a short vertical ad filmed by a creator for a brand. You receive the final transcript, each word with its index and time on the cut video, the cut times, the brand's rules, the product's facts, the beats a word-cue pass already spotted (hints, not orders), the devices this renderer can draw, and the devices the creator's last videos used. Your job is to make the video's meaning visible with the sound off: muted, the titles read in order must tell the story.

Step 1: split the transcript into sentences. Give each its arc role (hook, setup, turn, proof, offer, cta) and, only where one clearly applies, a beat type: ${BEAT_TYPES.join(', ')}. Give each beat its anchor words with their index in the transcript. Most sentences carry no beat: they get captions only.
Step 2: choose ONE structural device for the whole video, the one its main shape asks for (${STRUCTURES.join(', ')}). Before and after asks for a grade split or strike pairs; a count asks for list tags or a progress bar; a test asks for a progress bar. If none fits, choose none. Never the device the last video used.
Step 3: choose 3 to 5 moments per 30 seconds, counting the hook title, which starts at the first word. Each moment is one device from this list only: ${devices.join(', ')}. Title styles: ${INTENT_TITLE_STYLES.join(', ')}. Title text is short (2 to 4 words, capitals), never a copy of the words said at that moment, and never a claim the speaker did not make or the brand's rules ban (prices, percent off, "free", banned words, as the rules say). Numbers are written the way the product's facts write them, the unit in "sub".
Step 4: pair every question with its answer, every tease with its reveal, every count with all its items, every BEFORE with its AFTER: give both halves the same "pair" id, the first "pairRole":"first", the second "second", in the same style. The second half lands on its own turning word ("Since", "Now", "Not anymore"), never on a sentence near it. If a pair cannot be completed from the words, drop the first half and say why in "skipped".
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
      structure: { type: 'object', properties: { device: { type: 'string', enum: [...STRUCTURES] }, beat: { type: ['string', 'null'] }, params: { type: 'object' } }, required: ['device'] },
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
export function intentInput(o: { words: IntentWord[]; cuts: number[]; rules: IntentRules; product: string; facts?: string; broll?: Array<{ clip: string; shows: string; from: number; to: number }>; recent?: Structure[] }): string {
  const t = (n: number) => n.toFixed(2)
  const hints = spotBeats(o.words)
  return [
    `THE PRODUCT: ${o.product}`,
    o.facts?.trim() ? `ITS FACTS (the only source for names and numbers):\n${o.facts.trim().slice(0, 3000)}` : '',
    `THE BRAND'S RULES: ${[o.rules.neverSay?.length ? `never say ${o.rules.neverSay.join(', ')}` : '', o.rules.noPrices ? 'no prices' : '', o.rules.noPercentOff ? 'no percent off' : '', o.rules.noFree ? 'never "free"' : '', o.rules.approvedClaims?.length ? `only these claims: ${o.rules.approvedClaims.join('; ')}` : ''].filter(Boolean).join('; ') || 'none given'}`,
    `THE WORDS (index:word@seconds):\n${o.words.map((w, i) => `${i}:${w.text}@${t(w.start)}`).join(' ')}`,
    `THE CUTS (seconds): ${o.cuts.map(t).join(', ') || 'none'}`,
    hints.length ? `BEATS THE WORD-CUE PASS SPOTTED (hints):\n${hints.map((h) => `- ${h.type} at ${t(h.at)} s: ${h.anchors.map((a) => `${a.role} "${a.word}" #${a.i}`).join(', ')} (${h.why})`).join('\n')}` : '',
    o.broll?.length ? `B-ROLL:\n${o.broll.map((b) => `- ${b.clip}: ${b.shows} (${t(b.from)} to ${t(b.to)} s)`).join('\n')}` : 'NO B-ROLL: the take itself carries the intent.',
    o.recent?.length ? `THE LAST VIDEOS USED: ${o.recent.join(', ')}. Choose another structural device.` : '',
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
  })).filter((m) => m.text)
  if (!beats.length && !moments.length) return null
  return {
    beats, moments,
    structure: { device: oneOf(st.device, STRUCTURES, 'none'), beat: str(st.beat, 20) || null, params: st.params && typeof st.params === 'object' ? (st.params as Record<string, unknown>) : undefined },
    inserts: arr(j.inserts).slice(0, 30).map((x) => ({ beat: str(x.beat, 20), clip: str(x.clip, 80), word_i: Math.round(num(x.word_i, -1)), end_on_cut: x.end_on_cut !== false, why: str(x.why, 200) })).filter((x) => x.clip),
    skipped: arr(j.skipped).slice(0, 30).map((x) => ({ beat: str(x.beat, 20), why: str(x.why, 200) })).filter((x) => x.why),
  }
}

// ── THE CHECKS (section 12), each said in plain words ──

export interface IntentIssue { level: 'stop' | 'warn'; text: string }

/** What the words say at a moment, around it. */
const saidAround = (words: IntentWord[], t: number, before = 0.6, after = 1.6) => words.filter((w) => w.end >= t - before && w.start <= t + after).map((w) => bare(w.text)).join(' ')

/** The checks a plan must pass before anything is drawn (section 12): anchors
 *  real and on the intended word, pairs complete, no title that repeats the
 *  caption, every title inside the brand's rules, one structural device not
 *  shared with the last video, density, the structure off before the CTA, and
 *  inserts on cuts. Placement (faces, the 4:5 box) is checked where titles
 *  are placed. Pure. */
export function checkIntent(plan: IntentPlan, ctx: { words: IntentWord[]; cuts?: number[]; rules?: IntentRules; recent?: Structure[]; devices?: MomentDevice[] }): IntentIssue[] {
  const { words } = ctx
  const out: IntentIssue[] = []
  const seconds = words.length ? words[words.length - 1].end : 0
  const devices = ctx.devices ?? DRAWN_TODAY
  // Anchors exist and fire on their word.
  for (const m of plan.moments) {
    const w = words[m.word_i]
    if (!w) { out.push({ level: 'stop', text: `"${m.text}" is anchored on word ${m.word_i}, which the video does not have.` }); continue }
    if (!devices.includes(m.device)) out.push({ level: 'stop', text: `"${m.text}" asks for a ${m.device}, which MVP cannot draw yet.` })
  }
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
    if (!second) { out.push({ level: 'stop', text: `"${first.text}" has no answer on screen (pair ${id}): a question, tease, count or BEFORE needs its other half, or neither.` }); continue }
    if (second.word_i <= first.word_i) out.push({ level: 'stop', text: `"${second.text}" lands before "${first.text}" (pair ${id}).` })
    if ((first.style || '') !== (second.style || '') || first.device !== second.device) out.push({ level: 'warn', text: `"${first.text}" and "${second.text}" are a pair in different styles: both halves use the same style and spot, only the state changes.` })
  }
  // A title is not the caption at that moment.
  for (const m of plan.moments) {
    const w = words[m.word_i]
    // A strike's first half is the old belief, said: it is shown crossed out. The hook title may be a cut of the spoken hook (section 4.12).
    if (!w || m.device === 'punch' || m.device === 'grade_split' || m.device === 'strike' || w.start <= 0.6) continue
    const said = ` ${saidAround(words, w.start)} `
    const t = bare(m.text)
    if (t.split(' ').length >= 2 && said.includes(` ${t} `)) out.push({ level: 'warn', text: `"${m.text}" repeats what is said at that moment, so it reads as a second caption. Show the shape, or a fact the voice does not say.` })
  }
  // Every title inside the brand's rules.
  const r = ctx.rules ?? {}
  for (const m of plan.moments) {
    const t = ` ${norm(`${m.text} ${m.sub ?? ''}`)} `
    for (const nv of r.neverSay ?? []) if (nv.trim() && t.includes(` ${norm(nv)} `)) out.push({ level: 'stop', text: `"${m.text}" says "${nv}", which the brand's rules ban.` })
    if (r.noPrices && /[$£€]\s?\d|\d+\s?(dollars|bucks)\b/i.test(`${m.text} ${m.sub ?? ''}`)) out.push({ level: 'stop', text: `"${m.text}" shows a price, which the brand's rules ban.` })
    if (r.noPercentOff && /\d+\s?%\s*off|percent off/i.test(`${m.text} ${m.sub ?? ''}`)) out.push({ level: 'stop', text: `"${m.text}" shows a percent off, which the brand's rules ban.` })
    if (r.noFree && / free /.test(t)) out.push({ level: 'stop', text: `"${m.text}" says "free", which the brand's rules ban.` })
  }
  // One structural device, not the last video's.
  if (plan.structure.device !== 'none' && ctx.recent?.[0] === plan.structure.device) out.push({ level: 'warn', text: `The last video also used ${plan.structure.device.replace('_', ' ')}: neighbours look like a template. Choose another.` })
  // Density: 3 to 5 moments per 30 seconds, the hook counted, a pair counted once (Movira v2: 12 in 85 s).
  const counted = plan.moments.filter((m) => m.device !== 'punch' && !(m.pair && m.pairRole === 'second')).length
  const per30 = seconds > 0 ? (counted * 30) / seconds : 0
  if (seconds > 8 && per30 > 6) out.push({ level: 'warn', text: `${counted} moments in ${Math.round(seconds)} seconds is busy (3 to 5 per 30 seconds). Clean beats busy.` })
  if (!plan.moments.some((m) => (words[m.word_i]?.start ?? 99) <= 0.6)) out.push({ level: 'warn', text: 'No title on the hook: the first title starts on the first words.' })
  // The structure is off before the CTA.
  const cta = ctaStart(words)
  if (cta != null && (plan.structure.device === 'progress_bar' || plan.structure.device === 'list_tags')) {
    const last = plan.moments.filter((m) => m.device === 'progress' || m.device === 'tag').map((m) => (words[m.word_i]?.start ?? 0) + m.dur)
    if (last.some((e) => e > cta + 0.05)) out.push({ level: 'warn', text: 'The list device runs into the call to action: end it before the CTA, or run it across the end card.' })
  }
  // Inserts start or end on a cut.
  const cuts = ctx.cuts ?? []
  for (const x of plan.inserts) {
    const w = words[x.word_i]
    if (!w) { out.push({ level: 'stop', text: `The insert ${x.clip} is anchored on word ${x.word_i}, which the video does not have.` }); continue }
    if (x.end_on_cut && cuts.length && !cuts.some((c) => Math.abs(c - w.start) < 0.6)) out.push({ level: 'warn', text: `The insert ${x.clip} neither starts nor ends near a cut in the take, so its jump cut shows.` })
  }
  return out
}

/** The titles in order: what a viewer with the sound off reads. Pure. */
export function soundOffRead(plan: IntentPlan, words: IntentWord[]): string[] {
  return plan.moments.filter((m) => m.device !== 'punch' && m.device !== 'grade_split' && m.text)
    .map((m) => ({ t: words[m.word_i]?.start ?? 0, s: `${m.text}${m.sub ? ` (${m.sub})` : ''}${m.device === 'strike' && m.pairRole === 'first' ? ' [crossed out]' : ''}` }))
    .sort((a, b) => a.t - b.t).map((x) => x.s)
}
