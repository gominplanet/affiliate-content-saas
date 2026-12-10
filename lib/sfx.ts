// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// SOUND EFFECTS (Seb, 2026-12-10: "add sound effects that make sense to the
// clip ... if the user wants it"; then "make the sound effects library").
//
// THE LIBRARY: 24 short sounds made once with ElevenLabs sound effects
// (eleven_text_to_sound_v3), 4 takes of each, trimmed and levelled alike
// (scripts/make-sfx-library.sh) and shipped inside the video server's image
// (ingest-service/sfx/<name>-<take>.mp3). Nothing is generated per video and
// no member's video ever calls ElevenLabs.
//
// THE PLACING: no model listens to anything. Each sound is put where the
// video already says something happens, from the times MVP placed: where one
// clip meets the next, each title the director put up (by its style: a slam
// lands with a thump, a typewriter types), the punch zooms, the colour coming
// back after black and white, a price tag or a code, and the call to action.
// The product sounds (spray, pump, cap, droplet, box, zip, shutter) are in the
// library for when MVP watches the B-roll (the director, next); they are not
// placed yet.
//
// THE MIX: on the video server, over the joined voice and music, each sound
// set against the voice's own measured loudness (ingest-service/clip-join.js
// sfxGraph), so a quiet recording never gets loud effects. What was mixed is
// said on the video, and a mix that fails leaves the video without them,
// said (sfxWords). Pure, so it is tested (scripts/test-sfx.ts).

export const SFX_LEVELS = ['none', 'subtle', 'normal'] as const
export type SfxLevel = typeof SFX_LEVELS[number]
export const SFX_WORDS: Record<SfxLevel, { name: string; says: string }> = {
  none: { name: 'None', says: 'No sound effects' },
  subtle: { name: 'Subtle', says: 'A soft whoosh where one part meets the next, a sound on the hook title and a chime on the call to action' },
  normal: { name: 'Normal', says: 'Plus a sound on every title, zoom, sticker and price tag, each picked for what it shows' },
}

/** Every sound in the library: how many takes, what it is, and a trim in dB
 *  on top of the library's common level (a riser or a sparkle carries further
 *  than a click at the same loudness). */
export const SFX_LIBRARY = {
  'whoosh-fast': { takes: 4, what: 'fast air whoosh', trim: -2 },
  'whoosh-soft': { takes: 4, what: 'soft airy swoosh', trim: 0 },
  swipe: { takes: 4, what: 'crisp swipe', trim: -1 },
  pop: { takes: 2, what: 'soft bubble pop', trim: 0 },
  click: { takes: 2, what: 'interface click', trim: 0 },
  shutter: { takes: 4, what: 'camera shutter', trim: -1 },
  ding: { takes: 4, what: 'notification ding', trim: -2 },
  sparkle: { takes: 4, what: 'sparkle shimmer', trim: -4 },
  riser: { takes: 4, what: 'short airy riser', trim: -5 },
  thump: { takes: 4, what: 'soft bass thump', trim: -1 },
  kaching: { takes: 4, what: 'cash register', trim: -3 },
  typing: { takes: 4, what: 'three key clicks', trim: -2 },
  spray: { takes: 3, what: 'spray mist', trim: -2 },
  cap: { takes: 4, what: 'bottle cap click', trim: 0 },
  pump: { takes: 4, what: 'lotion pump', trim: 0 },
  droplet: { takes: 4, what: 'water droplet', trim: -1 },
  box: { takes: 4, what: 'box flaps opening', trim: -2 },
  scratch: { takes: 4, what: 'record scratch', trim: -4 },
  tick: { takes: 4, what: 'clock ticks', trim: -2 },
  wrong: { takes: 4, what: 'wrong answer buzzer', trim: -5 },
  correct: { takes: 4, what: 'correct answer chime', trim: -3 },
  blip: { takes: 4, what: 'pop-up blip', trim: -2 },
  zip: { takes: 4, what: 'zipper', trim: -2 },
  drop: { takes: 4, what: 'whoosh down into a thud', trim: -3 },
} as const satisfies Record<string, { takes: number; what: string; trim: number }>
export type SfxName = keyof typeof SFX_LIBRARY
export const SFX_NAMES = Object.keys(SFX_LIBRARY) as SfxName[]

/** One sound in a video: which, which take, when (the finished video's
 *  seconds) and its gain in dB against the library level. */
export interface SfxCue { name: SfxName; take: number; at: number; gain: number }

/** How far under the voice the effects sit, in dB (the video server sets each
 *  sound this far under the voice's measured loudness, then adds the cue's own
 *  gain). */
export const SFX_UNDER_VOICE: Record<Exclude<SfxLevel, 'none'>, number> = { subtle: 12, normal: 8 }
/** Sounds never start closer together than this, in seconds. */
export const SFX_GAP = 0.6
/** At most one sound for this many seconds of video, and never more than SFX_MAX. */
export const SFX_EVERY = 1.6
export const SFX_MAX = 14

/** The sound a title gets, by the style it is drawn in (lib/look-kit
 *  TITLE_STYLES, lib/intent-director intentToKit, lib/event-packs). */
export const TITLE_SOUND: Record<string, SfxName> = {
  slam: 'thump', highlight: 'swipe', marker: 'swipe', typewriter: 'typing', tape: 'pop', sticker: 'pop', reveal: 'whoosh-soft',
  strike: 'scratch', bubble: 'blip', counter: 'tick', ink: 'thump', lower: 'whoosh-soft', pass: 'whoosh-soft', chapter: 'swipe',
  gifttag: 'sparkle', confetti: 'sparkle', pricetag: 'kaching', badge: 'kaching', ticket: 'ding', ends: 'tick', sash: 'whoosh-soft',
  arrow: 'pop', react: 'pop', check: 'correct',
}

/** Which take of a sound a video uses: the same for the same video and
 *  sound (a remake sounds the same), different across a set. Pure. */
export function sfxTake(seed: string, name: SfxName, n: number): number {
  let h = 2166136261
  for (const ch of `${seed}:${name}:${n}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) }
  return 1 + ((h >>> 0) % SFX_LIBRARY[name].takes)
}

interface Want { name: SfxName; at: number; rank: number; gain?: number }

/** The sounds one video gets. `cuts`: where one clip meets the next;
 *  `plan`: the look kit plan sent to the video server (titles, cues, cta);
 *  `moves`: punches and the colour coming back. Subtle keeps the cuts, the
 *  first title and the call to action; Normal adds the rest. Never two sounds
 *  within SFX_GAP, the more important kept; never more than one for every
 *  SFX_EVERY seconds. Pure. */
export function sfxPlan(o: { level: SfxLevel; seconds: number; cuts: number[]; plan: Record<string, unknown> | null; moves?: { mono?: { until: number } | null; punches?: Array<{ at: number }> } | null; seed: string
  /** PRODUCT SOUNDS where the footage shows them (lib/set-eyes): a spray, a pump, a cap, at either level. */
  actions?: Array<{ at: number; name: SfxName }> }): SfxCue[] {
  if (o.level === 'none' || !(o.seconds > 1)) return []
  const end = o.seconds - 0.25
  const want: Want[] = []
  // Where one clip meets the next: the whoosh peaks on the cut.
  for (const c of o.cuts) if (c > 0.3 && c < end) want.push({ name: o.level === 'normal' ? 'whoosh-fast' : 'whoosh-soft', at: c - 0.18, rank: 1 })
  const titles = (Array.isArray(o.plan?.titles) ? (o.plan!.titles as Array<{ style?: unknown; from?: unknown }>) : [])
    .map((t) => ({ style: String(t.style || ''), from: Number(t.from) }))
    .filter((t) => Number.isFinite(t.from) && t.from >= 0 && t.from < end)
    .sort((a, b) => a.from - b.from)
  titles.forEach((t, i) => {
    const name: SfxName = TITLE_SOUND[t.style] ?? 'pop'
    // The first title is the hook's: Subtle keeps it.
    if (i === 0 && t.from <= 1.5) want.push({ name, at: t.from, rank: 2 })
    else if (o.level === 'normal') want.push({ name, at: t.from, rank: name === 'kaching' || name === 'ding' ? 3 : 5 })
  })
  const cta = o.plan?.cta && typeof o.plan.cta === 'object' ? Number((o.plan.cta as { from?: unknown }).from) : NaN
  if (Number.isFinite(cta) && cta < end) want.push({ name: 'ding', at: cta, rank: 1 })
  // What the viewer sees happen, heard as it happens (just ahead of the frame, as sound reads late).
  for (const a of o.actions ?? []) if (Number.isFinite(a.at) && a.at >= 0 && a.at < end && a.name in SFX_LIBRARY) want.push({ name: a.name, at: a.at - 0.04, rank: 2 })
  if (o.level === 'normal') {
    for (const c of Array.isArray(o.plan?.cues) ? (o.plan!.cues as Array<{ from?: unknown }>) : []) {
      const at = Number(c.from)
      if (Number.isFinite(at) && at < end) want.push({ name: 'ding', at, rank: 4 })
    }
    for (const p of o.moves?.punches ?? []) if (Number.isFinite(p.at) && p.at < end) want.push({ name: 'whoosh-fast', at: p.at - 0.12, rank: 6, gain: -3 })
    // The colour coming back: a short riser that lands on it.
    const until = Number(o.moves?.mono?.until)
    if (Number.isFinite(until) && until > 1.4 && until < end) want.push({ name: 'riser', at: until - 1.2, rank: 4 })
  }
  const cap = Math.min(SFX_MAX, Math.max(1, Math.floor(o.seconds / SFX_EVERY)))
  const kept: Want[] = []
  for (const w of [...want].sort((a, b) => a.rank - b.rank || a.at - b.at)) {
    const at = Math.max(0, Math.min(end, w.at))
    if (kept.length >= cap) break
    if (kept.some((k) => Math.abs(k.at - at) < SFX_GAP)) continue
    kept.push({ ...w, at })
  }
  const count = new Map<SfxName, number>()
  return kept.sort((a, b) => a.at - b.at).map((w) => {
    const n = count.get(w.name) ?? 0
    count.set(w.name, n + 1)
    return { name: w.name, take: sfxTake(o.seed, w.name, n), at: Math.round(w.at * 1000) / 1000, gain: SFX_LIBRARY[w.name].trim + (w.gain ?? 0) }
  })
}

/** What the video server said it did with the sounds, against what was
 *  asked: mixed, or left out and why. Empty when none were asked. Pure. */
export function sfxWords(asked: number, back: unknown, on = asked > 0): string {
  if (!on) return ''
  // Asked for, but nothing to put one on: said, so silence never reads as a pass.
  if (!asked) return ' Sound effects were on, but this video had no cut, title or call to action to put one on.'
  const b = back && typeof back === 'object' ? (back as { mixed?: unknown; missing?: unknown; left?: unknown }) : null
  if (!b) return ' The sound effects were not mixed in: MVP’s video server is being updated.'
  if (typeof b.left === 'string' && b.left) return ` The sound effects were left out: ${b.left.replace(/[.\s]+$/, '')}.`
  const n = Number(b.mixed) || 0
  const missing = Number(b.missing) || 0
  if (!n) return ' No sound effects were mixed in: the video server could not find them.'
  return ` ${n} sound ${n === 1 ? 'effect' : 'effects'} mixed in${missing ? ` (${missing} could not be found and were left out)` : ''}.`
}
