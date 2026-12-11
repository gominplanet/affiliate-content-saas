// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE LOOK KIT FOR MEMBERS (Seb, 2026-12-01: "how are the users able to
// select or pre-select things they want or the looks that they want for
// their videos? Have that as an option or user option"). The pieces are the
// ones Seb approved on the preview reel the same day ("The pieces in the
// reel are good. I'll approve all of them"), drawn on MVP's video server by
// Chromium from ingest-service/kit/kit.js.
//
// A member picks a look for a Video Builder set (kept with the set's options)
// and can make it the look every new set starts from (their saved look,
// review_edit_looks). The choices:
//   Auto   a different mix for each video, neighbours never sharing a title
//          style, caption style or grade (the kit's section 5);
//   Clean, Story, Bold   the kit's v1, v2 and v3, one look on every video;
//   My own                the member's title, captions, end cue, colour and grade;
//   Classic               MVP's look from before the kit;
//   None                  just the edit: the captions when they are on, nothing
//                         else drawn (Seb, 2026-12-11: "if it's none, then people
//                         just get their video edited with captions").
// And each piece can be turned off on its own (KIT_PIECES): the hook title, the
// end cue, the colour grade, the editor's titles, its punch-ins and its black
// and white ("there's so many different things that we need to give people
// optionality").
//
// Each video's look becomes a plan for the kit (kitPlan): its hero title on
// the hook, its captions, its end cue on the CTA and its fine print.
//
// Pure, so it is tested (scripts/test-look-kit.ts).

import { PACK_CHOICES, type PackChoice } from './event-packs'

export const TITLE_STYLES = ['slam', 'highlight', 'marker', 'typewriter', 'tape', 'sticker', 'reveal'] as const
export type TitleStyle = typeof TITLE_STYLES[number]
/** The caption styles members can pick: the four on the approved reel. */
export const CAPTION_STYLES = ['pop', 'wordbox', 'karaoke', 'boxed'] as const
export type CaptionStyle = typeof CAPTION_STYLES[number]
export const CUE_VARIANTS = ['pill', 'chevrons', 'ring', 'arrow'] as const
export type CueVariant = typeof CUE_VARIANTS[number]
/** The nine grades (the video server's ffmpeg GRADES). */
export const KIT_GRADES = ['natural', 'bright', 'warm', 'cool', 'film', 'teal', 'pastel', 'neon', 'punch'] as const
export type KitGrade = typeof KIT_GRADES[number]
export const LOOK_MODES = ['auto', 'clean', 'story', 'bold', 'own', 'classic', 'none'] as const
export type LookMode = typeof LOOK_MODES[number]

/** When Seb approved the pieces members can pick (the preview reel). */
export const KIT_APPROVED_ON = '2026-12-01'

/** What each piece is, in a member's words. */
export const TITLE_WORDS: Record<TitleStyle, { name: string; says: string }> = {
  slam: { name: 'Slam', says: 'One huge word that drops in and shakes' },
  highlight: { name: 'Highlight', says: 'Lines that appear with a highlighter swipe' },
  marker: { name: 'Marker', says: 'Handwritten words with a wobbly underline' },
  typewriter: { name: 'Typewriter', says: 'Letters typing onto a paper strip' },
  tape: { name: 'Label tape', says: 'A label maker strip, letters punching in' },
  sticker: { name: 'Sticker', says: 'A die cut word sticker that slaps on' },
  reveal: { name: 'Reveal', says: 'Tall words rising one by one' },
}
export const CAPTION_WORDS: Record<CaptionStyle, { name: string; says: string }> = {
  pop: { name: 'Pop', says: 'Big bold words, one to three at a time' },
  wordbox: { name: 'Word box', says: 'The word being said in a colour box' },
  karaoke: { name: 'Karaoke', says: 'Sentences that light up as they are said' },
  boxed: { name: 'Boxed', says: 'Sentence lines on a solid colour block' },
}
export const CUE_WORDS: Record<CueVariant, { name: string; says: string }> = {
  pill: { name: 'Pill', says: 'A colour pill with a bouncing arrow' },
  chevrons: { name: 'Chevrons', says: 'A label with three pulsing arrows' },
  ring: { name: 'Ring', says: 'A label with a pulsing ring' },
  arrow: { name: 'Arrow', says: 'A label with a big bouncing arrow' },
}
export const GRADE_WORDS: Record<KitGrade, string> = {
  natural: 'Natural', bright: 'Bright', warm: 'Warm', cool: 'Cool', film: 'Film', teal: 'Teal', pastel: 'Pastel', neon: 'Neon', punch: 'Punch',
}
/** The accent colours offered: the kit's own. One per video. */
export const KIT_COLORS = ['#ffd400', '#e4572e', '#ff2e63', '#ff4f8b', '#7b2ff7', '#2fbf62', '#00a6c8', '#f6c945', '#141414'] as const

/** One video's look. A grade of none: the colour is left as filmed. */
export interface KitMix { title: TitleStyle | 'none'; captions: CaptionStyle | 'none'; cue: CueVariant | 'none'; grade: KitGrade | 'none'; color: string }

/** THE PIECES A MEMBER CAN TURN OFF, whatever the look (Seb, 2026-12-11). */
export const KIT_PIECES = ['title', 'cue', 'grade', 'editor', 'punches', 'mono'] as const
export type KitPiece = typeof KIT_PIECES[number]
export const PIECE_WORDS: Record<KitPiece, { name: string; says: string }> = {
  title: { name: 'Hook title', says: 'The big title on the hook' },
  cue: { name: 'End cue', says: 'The label that points to the product at the end' },
  grade: { name: 'Colour grade', says: 'The look’s colour; off, the colour stays as filmed' },
  editor: { name: 'Editor’s titles', says: 'The titles MVP places from what you say: a before and after, a count, the number that matters' },
  punches: { name: 'Punch-ins', says: 'A quick push toward your face on a key word' },
  mono: { name: 'Black and white', says: 'A before in black and white that turns to colour on its word' },
}

/** THE MIXES AUTO ROTATES THROUGH (the kit's section 5): neighbours never
 *  share a title style, title font, caption style or grade, and five in a row
 *  use five grades. Video k gets AUTO_MIXES[k % 5]. */
export const AUTO_MIXES: KitMix[] = [
  { title: 'slam', captions: 'wordbox', cue: 'pill', grade: 'bright', color: '#e4572e' },
  { title: 'typewriter', captions: 'karaoke', cue: 'arrow', grade: 'film', color: '#f6c945' },
  { title: 'highlight', captions: 'pop', cue: 'ring', grade: 'warm', color: '#ffd400' },
  { title: 'tape', captions: 'boxed', cue: 'chevrons', grade: 'teal', color: '#2fbf62' },
  { title: 'reveal', captions: 'karaoke', cue: 'pill', grade: 'punch', color: '#ff2e63' },
]
/** The kit's three ready-made looks (section 5: v1 clean, v2 story, v3 bold). */
export const PRESETS: Record<'clean' | 'story' | 'bold', KitMix & { name: string; says: string }> = {
  clean: { name: 'Clean', says: 'Calm and clear: highlighted titles, boxed captions', title: 'highlight', captions: 'boxed', cue: 'pill', grade: 'natural', color: '#ffd400' },
  story: { name: 'Story', says: 'A tease that types out, karaoke captions, film colour', title: 'typewriter', captions: 'karaoke', cue: 'arrow', grade: 'film', color: '#f6c945' },
  bold: { name: 'Bold', says: 'Slam titles, word boxes, punchy colour', title: 'slam', captions: 'wordbox', cue: 'chevrons', grade: 'punch', color: '#ff4f8b' },
}
export const MODE_WORDS: Record<LookMode, { name: string; says: string }> = {
  auto: { name: 'Auto', says: 'A different look for each video, so a batch never looks the same twice' },
  clean: { name: PRESETS.clean.name, says: PRESETS.clean.says },
  story: { name: PRESETS.story.name, says: PRESETS.story.says },
  bold: { name: PRESETS.bold.name, says: PRESETS.bold.says },
  own: { name: 'My own', says: 'Pick the title, captions, end cue, colour and grade yourself' },
  classic: { name: 'Classic', says: 'MVP’s look from before the kit' },
  none: { name: 'None', says: 'Just your edit: the captions when they are on above, and nothing else drawn on it' },
}

/** The look chosen for a set, kept in its options and in the member's saved look. */
export interface KitChoice {
  mode: LookMode
  own: KitMix
  /** The end cue's words, when the member wrote their own (short, never a price or sale word). */
  cueText: string
  /** Fine print to the end of the video, e.g. "Results vary." Empty for none. */
  finePrint: string
  /** How much of the editor's titles show (lib/intent-director INTENSITIES): Clean, Story or Bold. Labs. */
  intensity?: 'clean' | 'story' | 'bold'
  /** The event pack (lib/event-packs): Auto (when the video talks about an event in its weeks, or a sale), Off, or one chosen. Labs. */
  pack?: PackChoice
  /** Sound effects (lib/sfx): Subtle or Normal; none when unset. Labs. */
  sfx?: 'subtle' | 'normal'
  /** Product pop-outs (lib/product-cutout): the product cut out of the set's B-roll, popped on screen. Off when unset. Labs. */
  cutout?: boolean
  /** The pieces turned off (KIT_PIECES); none when unset. */
  off?: KitPiece[]
}

/** Whether a piece is on under a choice: off when the member turned it off, and everything is off under None. Pure. */
export function pieceOn(choice: KitChoice | null | undefined, piece: KitPiece): boolean {
  if (!choice || choice.mode === 'classic' || choice.mode === 'none') return false
  if (choice.mode === 'own' && (piece === 'title' || piece === 'cue' || piece === 'grade')) return choice.own[piece] !== 'none'
  return !(choice.off ?? []).includes(piece)
}
/** Whether the extras (sound effects, product pop-outs, event looks) may be added: never under None or Classic. Pure. */
export function extrasOn(choice: KitChoice | null | undefined): boolean {
  return !!choice && choice.mode !== 'classic' && choice.mode !== 'none'
}

export const DEFAULT_KIT: KitChoice = { mode: 'auto', own: { ...PRESETS.bold }, cueText: '', finePrint: '' }
// The preset's own name and words are not part of a mix.
delete (DEFAULT_KIT.own as Partial<typeof PRESETS.bold>).name
delete (DEFAULT_KIT.own as Partial<typeof PRESETS.bold>).says

const pick = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? v as T : d)
const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)

/** Words an end cue never says unless the brand allows them (the kit's 4.7):
 *  free, sale, off, deal, discount, a percent or a dollar sign. */
export function cueRefused(text: string): boolean {
  return /\b(free|sale|off|deal|discount)\b|%|\$/i.test(text)
}
/** The longest end cue that fits the frame in the kit's type (4.7: the label never wraps). */
export const CUE_MAX = 18

/** A choice as saved, kept to what the kit has. Pure. */
export function cleanKit(raw: unknown): KitChoice {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const o = (r.own && typeof r.own === 'object' ? r.own : {}) as Record<string, unknown>
  const d = DEFAULT_KIT.own
  const cue = typeof r.cueText === 'string' ? r.cueText.replace(/[\u2013\u2014]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, CUE_MAX) : ''
  return {
    mode: pick(r.mode, LOOK_MODES, DEFAULT_KIT.mode),
    own: {
      title: o.title === 'none' ? 'none' : pick(o.title, TITLE_STYLES, d.title as TitleStyle),
      captions: o.captions === 'none' ? 'none' : pick(o.captions, CAPTION_STYLES, d.captions as CaptionStyle),
      cue: o.cue === 'none' ? 'none' : pick(o.cue, CUE_VARIANTS, d.cue as CueVariant),
      grade: o.grade === 'none' ? 'none' : pick(o.grade, KIT_GRADES, d.grade as KitGrade),
      color: isHex(o.color) ? o.color.toLowerCase() : d.color,
    },
    cueText: cue && !cueRefused(cue) ? cue : '',
    finePrint: typeof r.finePrint === 'string' ? r.finePrint.replace(/[\u2013\u2014]/g, ', ').replace(/\s+/g, ' ').trim().slice(0, 140) : '',
    ...(r.intensity === 'clean' || r.intensity === 'story' || r.intensity === 'bold' ? { intensity: r.intensity } : {}),
    ...(typeof r.pack === 'string' && (PACK_CHOICES as readonly string[]).includes(r.pack) && r.pack !== 'auto' ? { pack: r.pack as PackChoice } : {}),
    ...(r.sfx === 'subtle' || r.sfx === 'normal' ? { sfx: r.sfx } : {}),
    ...(r.cutout === true ? { cutout: true } : {}),
    ...(Array.isArray(r.off) && r.off.some((x) => (KIT_PIECES as readonly unknown[]).includes(x)) ? { off: KIT_PIECES.filter((x) => (r.off as unknown[]).includes(x)) } : {}),
  }
}

/** Video k's look under a choice; null for Classic (MVP's earlier look). None is the captions alone, in the
 *  member's caption style and colour. A piece turned off is left out of the mix. Pure. */
export function mixFor(choice: KitChoice, k: number): KitMix | null {
  if (choice.mode === 'classic') return null
  if (choice.mode === 'none') return { title: 'none', captions: choice.own.captions === 'none' ? 'wordbox' : choice.own.captions, cue: 'none', grade: 'none', color: choice.own.color }
  const base: KitMix = choice.mode === 'own' ? { ...choice.own }
    : choice.mode === 'auto' ? { ...AUTO_MIXES[((Math.floor(k) % AUTO_MIXES.length) + AUTO_MIXES.length) % AUTO_MIXES.length] }
      : (({ title, captions, cue, grade, color }) => ({ title, captions, cue, grade, color }))(PRESETS[choice.mode])
  // My own picks its title, end cue and grade itself (each has a None), so the switches are for the other looks.
  const off = new Set(choice.mode === 'own' ? [] : choice.off ?? [])
  return { ...base, ...(off.has('title') ? { title: 'none' as const } : {}), ...(off.has('cue') ? { cue: 'none' as const } : {}), ...(off.has('grade') ? { grade: 'none' as const } : {}) }
}

/** A title broken into at most two lines near its middle, for the styles
 *  that stack (a long hook drawn on one line would be tiny). Pure. */
export function twoLines(text: string, max = 14): string {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length <= max || !t.includes(' ')) return t
  const words = t.split(' ')
  let best = 1, score = Infinity
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ').length, b = words.slice(i).join(' ').length
    if (Math.max(a, b) < score) { score = Math.max(a, b); best = i }
  }
  return `${words.slice(0, best).join(' ')}\n${words.slice(best).join(' ')}`
}

/** How long a hero title stays: typed styles get time to finish (1.1 to 1.25
 *  frames a letter, the kit's gotcha) and a second to be read. Seconds. Pure. */
export function heroSeconds(style: TitleStyle, text: string): number {
  const letters = text.replace(/\s/g, '').length
  const typing = style === 'typewriter' ? (4 + letters * 1.25) / 30 : style === 'tape' ? (5 + letters * 1.1) / 30 : 0.5
  return Math.round(Math.min(4.5, Math.max(2.6, typing + 1.6)) * 100) / 100
}

/** The end cue's words: the member's own, else GET and the brand, else a
 *  plain invitation when the brand's name is too long for the frame. Pure. */
export function cueTextFor(choice: KitChoice, brand: string | null | undefined): string {
  if (choice.cueText) return choice.cueText
  const b = String(brand || '').replace(/\s+/g, ' ').trim().toUpperCase()
  const own = b ? `GET ${b}` : ''
  return own && own.length <= CUE_MAX && !cueRefused(own) ? own : 'SEE IT BELOW'
}

export interface KitWord { text: string; start: number; end: number }
/** The plan the video server's kit draws for one video (ingest-service
 *  kit-render cleanKitPlan reads it). Times in the finished video's seconds.
 *  ctaFrom: when the call to action starts (null: the last 2.5 seconds).
 *  hookEnd: when the hook line ends, if known. Pure. */
export function kitPlan(o: { mix: KitMix; seconds: number; words: KitWord[]; title: string | null; hookEnd?: number | null; ctaFrom?: number | null; cueText: string; finePrint?: string }): Record<string, unknown> | null {
  const { mix } = o
  const end = Math.max(0, o.seconds)
  const r = (x: number) => Math.round(x * 100) / 100
  const plan: Record<string, unknown> = {}
  const text = (o.title || '').replace(/[\u2013\u2014]/g, ', ').replace(/\s+/g, ' ').trim().slice(0, 60)
  if (mix.title !== 'none' && text && end > 1.5) {
    const stacked = mix.title !== 'tape'
    const t = stacked ? twoLines(mix.title === 'typewriter' ? text : text, mix.title === 'typewriter' ? 18 : 14) : text
    const want = heroSeconds(mix.title, t)
    const until = Math.min(end - 0.2, o.hookEnd && o.hookEnd > 1.8 ? Math.max(want, Math.min(o.hookEnd, want + 1.5)) : want)
    plan.titles = [{ style: mix.title, text: t, from: 0.1, to: r(Math.max(0.6, until)), y: t.includes('\n') ? 0.32 : 0.3, color: mix.title === 'highlight' || mix.title === 'sticker' ? mix.color : undefined, accent: ['typewriter', 'marker', 'reveal'].includes(mix.title) ? mix.color : undefined }]
  }
  const ctaFrom = o.ctaFrom != null && o.ctaFrom < end - 0.8 ? Math.max(0, o.ctaFrom) : Math.max(0, end - 2.5)
  if (mix.cue !== 'none' && o.cueText && end > 2) plan.cta = { variant: mix.cue, text: o.cueText, from: r(ctaFrom + 0.2), to: r(end + 0.5), color: mix.color }
  if (mix.captions !== 'none' && o.words.length) plan.captions = { style: mix.captions, color: mix.color, words: o.words.map((w) => ({ text: w.text, start: r(w.start), end: r(w.end) })) }
  if (o.finePrint) plan.disclaimer = { text: o.finePrint, from: r(plan.cta ? ctaFrom + 0.2 : Math.max(0, end - 3)) }
  return Object.keys(plan).length ? plan : null
}

/** What was put on a video, in a member's words, from what the video server
 *  said it drew (never from the choice alone). Pure. */
export function kitSaid(k: { drawn?: boolean; missed?: string; titles?: number; captions?: boolean; cue?: boolean; finePrint?: boolean } | null | undefined, mix: KitMix | null): string {
  if (!k || !mix) return ''
  if (!k.drawn) return `The look could not be drawn this time (${k.missed || 'no reason given'}), so this video has MVP’s classic captions and titles.`
  const parts = [
    k.titles ? `${TITLE_WORDS[mix.title as TitleStyle]?.name ?? 'A'} title` : null,
    k.captions && mix.captions !== 'none' ? `${CAPTION_WORDS[mix.captions].name} captions` : null,
    k.cue && mix.cue !== 'none' ? `${CUE_WORDS[mix.cue].name} end cue` : null,
    k.finePrint ? 'fine print' : null,
  ].filter(Boolean)
  const colour = mix.grade === 'none' ? 'colour as filmed' : `${GRADE_WORDS[mix.grade].toLowerCase()} colour`
  return parts.length ? `Look: ${parts.join(', ')}, ${colour}.` : ''
}
