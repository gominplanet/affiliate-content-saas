// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE FACE MAP FOR TALKING HEADS (editing with intent, step 3;
// docs/video-specs/intent-editing-prompt.md section 6: "The face map decides
// where ... Measure each take. Michelle sat lower in K55, so its strike moved
// to y 0.67 and the captions to 0.79"; "Never cover a face, the product's own
// packaging, or something held up to camera").
//
// Each talking clip is looked at once (stills every half second, or 24 spread
// over a longer clip, one model call) and its boxes kept on the clip: where
// the face is, and the product when it is held up to the camera. Boxes only:
// never who anyone is, never a word about them. A video's map is its clips'
// maps on its own timeline; each title is then moved, from its usual spot, to
// the nearest place that covers neither, and what could not be kept clear is
// said. Pure, so it is tested (scripts/test-face-map.ts); the call is in
// lib/face-map-ai.ts.

/** x, y, w, h as shares of the frame (0 to 1), from the top left. */
export type Box = [number, number, number, number]
/** One still: its second on the clip (or the video), the face, the product held up. */
export interface FaceSample { t: number; face: Box | null; product: Box | null }
/** What is kept on a clip (review_edits.info.faces). */
export interface ClipFaces { at: string; url: string; samples: FaceSample[]; missed?: string }

/** The most stills one clip is read from. */
export const FACE_STILLS = 24
/** The seconds to take stills at: every half second, or FACE_STILLS spread evenly over a longer clip, each inside it. Pure. */
export function faceTimes(seconds: number): number[] {
  const s = Number(seconds) || 0
  if (s <= 0.3) return []
  const step = Math.max(0.5, s / FACE_STILLS)
  const out: number[] = []
  for (let t = Math.min(0.25, s / 2); t < s - 0.05 && out.length < FACE_STILLS; t += step) out.push(Math.round(t * 100) / 100)
  return out
}

export const FACE_SYSTEM = 'You mark where things are in stills from one vertical video a creator filmed for a product: of themselves talking to the camera, or shots of the product itself. For each still, give two boxes as shares of the frame (x and y of the top left corner, then width and height, each from 0 to 1): the face, from the hairline to the chin and ear to ear, and the product when it is held up toward the camera or is what the shot shows (null when it is not in the still, or only far in the background). If there is no face in a still, the face is null. Boxes only: never say who anyone is, and never describe a person. Hand the boxes over through the tool, one entry per still, in order.'

const BOX = { type: ['array', 'null'], items: { type: 'number' }, minItems: 4, maxItems: 4 }
export const FACE_TOOL = {
  name: 'mark_boxes',
  description: 'Hand over the face box and the held-up product box for each still, in order.',
  input_schema: {
    type: 'object' as const,
    properties: { stills: { type: 'array', items: { type: 'object', properties: { t: { type: 'number' }, face: BOX, product: BOX }, required: ['t', 'face'] } } },
    required: ['stills'],
  },
}

const box = (v: unknown): Box | null => {
  if (!Array.isArray(v) || v.length !== 4) return null
  const n = v.map(Number)
  if (!n.every(Number.isFinite)) return null
  // A share of the frame; a model answering in pixels of a 1080 wide still is read as such.
  const k = n.some((x) => x > 1.5) ? [1 / 1080, 1 / 1920, 1 / 1080, 1 / 1920] : [1, 1, 1, 1]
  let [x, y, w, h] = n.map((x, i) => x * k[i])
  x = Math.max(0, Math.min(1, x)); y = Math.max(0, Math.min(1, y))
  w = Math.min(1 - x, w); h = Math.min(1 - y, h)
  if (w < 0.03 || h < 0.03) return null
  const r = (z: number) => Math.round(z * 1000) / 1000
  return [r(x), r(y), r(w), r(h)]
}

/** The model's boxes, read and cleaned against the stills asked for (one
 *  entry per still, in order, matched by second). Null when nothing could be
 *  read. Pure. */
export function readFaces(raw: unknown, times: number[]): FaceSample[] | null {
  const j = raw && typeof raw === 'object' ? (raw as { stills?: unknown }).stills : null
  if (!Array.isArray(j) || !j.length) return null
  const out: FaceSample[] = []
  times.forEach((t, i) => {
    const e = (j.find((x) => x && typeof x === 'object' && Math.abs(Number((x as { t?: unknown }).t) - t) < 0.05) ?? j[i]) as { face?: unknown; product?: unknown } | undefined
    if (!e || typeof e !== 'object') return
    out.push({ t, face: box(e.face), product: box(e.product) })
  })
  return out.length ? out : null
}

/** A video's map: each clip's samples moved onto the video's own timeline
 *  (its clips one after another). A clip with no map leaves a gap, never a
 *  guess. Pure. */
export function videoFaces(clips: Array<{ seconds: number; faces: FaceSample[] | null | undefined }>): FaceSample[] {
  const out: FaceSample[] = []
  let at = 0
  for (const c of clips) {
    for (const s of c.faces ?? []) if (s.t <= c.seconds) out.push({ ...s, t: Math.round((at + s.t) * 100) / 100 })
    at += Number(c.seconds) || 0
  }
  return out
}

/** Every box of one kind on screen while a title is (with a quarter second either side), as one box around them all. Pure. */
export function boxDuring(samples: FaceSample[], from: number, to: number, kind: 'face' | 'product'): Box | null {
  const bs = samples.filter((s) => s.t >= from - 0.25 && s.t <= to + 0.25).map((s) => s[kind]).filter((b): b is Box => !!b)
  if (!bs.length) return null
  const x = Math.min(...bs.map((b) => b[0])), y = Math.min(...bs.map((b) => b[1]))
  const x2 = Math.max(...bs.map((b) => b[0] + b[2])), y2 = Math.max(...bs.map((b) => b[1] + b[3]))
  const r = (z: number) => Math.round(z * 1000) / 1000
  return [r(x), r(y), r(x2 - x), r(y2 - y)]
}

/** Where the punches push toward: the middle of the face across the video, or null without a map. Pure. */
export function faceFocus(samples: FaceSample[]): { x: number; y: number } | null {
  const fs = samples.map((s) => s.face).filter((b): b is Box => !!b)
  if (fs.length < 2) return null
  const r = (z: number) => Math.round(z * 1000) / 1000
  return { x: r(fs.reduce((n, b) => n + b[0] + b[2] / 2, 0) / fs.length), y: r(fs.reduce((n, b) => n + b[1] + b[3] / 2, 0) / fs.length) }
}

/** The band titles may use, top and bottom: under the top edge, above the
 *  captions (which sit at 0.8 under a low title, spec section 6). */
export const BAND = { top: 0.1, bottom: 0.75 }

/** A title's centre y, moved from where it usually sits to the nearest place
 *  inside the band where it covers neither the face nor the product held up
 *  (with a little air). `half` is half its height and `xs` its left and right,
 *  as shares of the frame. Kept where it was, and said, when no such place
 *  exists. Pure. */
export function clearOf(o: { y: number; half: number; xs: [number, number]; face: Box | null; product: Box | null }): { y: number; covers: 'face' | 'product' | null } {
  const AIR = 0.02
  const hits = (b: Box | null) => !!b && b[0] < o.xs[1] && b[0] + b[2] > o.xs[0]
  const blocks = [o.face, o.product].filter((b): b is Box => hits(b)).map((b) => [b[1] - AIR, b[1] + b[3] + AIR] as [number, number])
  const clear = (y: number) => y - o.half >= BAND.top && y + o.half <= BAND.bottom && blocks.every(([a, b]) => y + o.half <= a || y - o.half >= b)
  if (clear(o.y)) return { y: o.y, covers: null }
  const tries = [...blocks.flatMap(([a, b]) => [b + o.half, a - o.half]), BAND.top + o.half, BAND.bottom - o.half].filter(clear).sort((p, q) => Math.abs(p - o.y) - Math.abs(q - o.y))
  if (tries.length) return { y: Math.round(tries[0] * 1000) / 1000, covers: null }
  const over = (b: Box | null) => hits(b) && o.y + o.half > b![1] && o.y - o.half < b![1] + b![3]
  return { y: o.y, covers: over(o.face) ? 'face' : over(o.product) ? 'product' : null }
}

/** How a video's face map went, said on its card. Pure. */
export function facesSaid(o: { clips: number; read: number; missed: string[] }): string {
  if (!o.clips) return ''
  if (o.read === o.clips) return `Titles placed off the face (MVP looked at ${o.clips === 1 ? 'its clip' : `all ${o.clips} clips`}).`
  if (!o.read) return `Titles in their usual spots: MVP could not see where the face is${o.missed[0] ? ` (${o.missed[0]})` : ''}.`
  return `Titles placed off the face on ${o.read} of ${o.clips} clips; the others${o.missed[0] ? ` (${o.missed[0]})` : ''} keep the usual spots.`
}
