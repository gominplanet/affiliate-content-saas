// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A BROWSER'S WEBM RECORDING, GIVEN ITS LENGTH. Chrome before version 126 and
// Firefox record video as WebM and never write how long it is (they write as
// they go and cannot go back). MVP's video server refuses a file it cannot
// measure, so the length is written into the file in the browser before it is
// uploaded: a Duration in the Segment's Info, the way a finished file has it.
// (Checked on 2026-12-02: ffprobe reads no length from a Chrome WebM, and
// reads it once this has run.)
//
// Pure: bytes in, bytes out (scripts/test-teleprompter.ts).

const SEGMENT = 0x18538067
const INFO = 0x1549a966
const CLUSTER = 0x1f43b675
const TIMECODE_SCALE = 0x2ad7b1
const DURATION = 0x4489

/** An element's ID (its marker bits kept): 1 to 4 bytes. */
function readId(b: Uint8Array, at: number): { id: number; len: number } | null {
  const first = b[at]
  if (first === undefined || first === 0) return null
  let len = 1
  while (len <= 4 && !(first & (0x80 >> (len - 1)))) len++
  if (len > 4 || at + len > b.length) return null
  let id = 0
  for (let i = 0; i < len; i++) id = id * 256 + b[at + i]
  return { id, len }
}

/** A size: 1 to 8 bytes, its marker bit dropped; all ones is "unknown" (written as it went). */
function readSize(b: Uint8Array, at: number): { size: number; len: number; unknown: boolean } | null {
  const first = b[at]
  if (first === undefined || first === 0) return null
  let len = 1
  while (len <= 8 && !(first & (0x80 >> (len - 1)))) len++
  if (len > 8 || at + len > b.length) return null
  let size = first & (0xff >> len)
  let ones = size === (0xff >> len)
  for (let i = 1; i < len; i++) { size = size * 256 + b[at + i]; if (b[at + i] !== 0xff) ones = false }
  return { size, len, unknown: ones }
}

/** A size written in 8 bytes. */
function size8(n: number): Uint8Array {
  const out = new Uint8Array(8)
  out[0] = 0x01
  let v = n
  for (let i = 7; i >= 1; i--) { out[i] = v % 256; v = Math.floor(v / 256) }
  return out
}

function readUint(b: Uint8Array, at: number, len: number): number {
  let v = 0
  for (let i = 0; i < len; i++) v = v * 256 + b[at + i]
  return v
}

/** The file with its length written in (in milliseconds); the same file when
 *  it already says its length; null when it is not a WebM this can read. */
export function setWebmDuration(input: ArrayBuffer, ms: number): ArrayBuffer | null {
  const b = new Uint8Array(input)
  if (!(ms > 0) || b.length < 16) return null
  // The EBML header, then the Segment.
  const head = readId(b, 0)
  if (!head || head.id !== 0x1a45dfa3) return null
  const headSize = readSize(b, head.len)
  if (!headSize || headSize.unknown) return null
  let at = head.len + headSize.len + headSize.size
  const seg = readId(b, at)
  if (!seg || seg.id !== SEGMENT) return null
  const segSize = readSize(b, at + seg.len)
  if (!segSize) return null
  const segSizeAt = at + seg.len
  at = segSizeAt + segSize.len
  // The Info, before the first Cluster.
  const limit = Math.min(b.length, at + 65536)
  while (at < limit) {
    const el = readId(b, at)
    if (!el) return null
    const sz = readSize(b, at + el.len)
    if (!sz || sz.unknown) return null
    if (el.id === CLUSTER) return null
    if (el.id === INFO) {
      const dataAt = at + el.len + sz.len
      const end = dataAt + sz.size
      if (end > b.length) return null
      let scale = 1_000_000
      let p = dataAt
      while (p < end) {
        const c = readId(b, p)
        if (!c) return null
        const cs = readSize(b, p + c.len)
        if (!cs || cs.unknown) return null
        const v = p + c.len + cs.len
        if (c.id === TIMECODE_SCALE && cs.size >= 1 && cs.size <= 8) scale = readUint(b, v, cs.size) || scale
        if (c.id === DURATION) {
          // Already there: kept when it says a length, written when it says 0.
          const dv = new DataView(input, v, cs.size)
          const had = cs.size === 8 ? dv.getFloat64(0) : cs.size === 4 ? dv.getFloat32(0) : 0
          if (had > 0) return input
          const out = input.slice(0)
          const w = new DataView(out, v, cs.size)
          if (cs.size === 8) w.setFloat64(0, ms * 1_000_000 / scale); else if (cs.size === 4) w.setFloat32(0, ms * 1_000_000 / scale); else return null
          return out
        }
        p = v + cs.size
      }
      // Not there: a Duration added at the end of the Info, its size written again.
      const dur = new Uint8Array(11)
      dur[0] = 0x44; dur[1] = 0x89; dur[2] = 0x88
      new DataView(dur.buffer).setFloat64(3, ms * 1_000_000 / scale)
      const newInfoSize = size8(sz.size + dur.length)
      const delta = dur.length + newInfoSize.length - sz.len
      const parts: Uint8Array[] = []
      // A Segment of known size grows by what was added.
      if (segSize.unknown) parts.push(b.subarray(0, at))
      else { parts.push(b.subarray(0, segSizeAt), size8(segSize.size + delta), b.subarray(segSizeAt + segSize.len, at)) }
      parts.push(b.subarray(at, at + el.len), newInfoSize, b.subarray(dataAt, end), dur, b.subarray(end))
      const total = parts.reduce((n, x) => n + x.length, 0)
      const out = new Uint8Array(total)
      let o = 0
      for (const x of parts) { out.set(x, o); o += x.length }
      return out.buffer
    }
    at += el.len + sz.len + sz.size
  }
  return null
}

/** The length a WebM says it has, in milliseconds, or null (for the test). Pure. */
export function webmDurationMs(input: ArrayBuffer): number | null {
  const b = new Uint8Array(input)
  const head = readId(b, 0)
  if (!head || head.id !== 0x1a45dfa3) return null
  const headSize = readSize(b, head.len)
  if (!headSize) return null
  let at = head.len + headSize.len + headSize.size
  const seg = readId(b, at)
  if (!seg || seg.id !== SEGMENT) return null
  const segSize = readSize(b, at + seg.len)
  if (!segSize) return null
  at += seg.len + segSize.len
  const limit = Math.min(b.length, at + 65536)
  while (at < limit) {
    const el = readId(b, at)
    const sz = el && readSize(b, at + el.len)
    if (!el || !sz || sz.unknown) return null
    if (el.id === INFO) {
      let p = at + el.len + sz.len, scale = 1_000_000, dur: number | null = null
      const end = p + sz.size
      while (p < end) {
        const c = readId(b, p), cs = c && readSize(b, p + c.len)
        if (!c || !cs) return null
        const v = p + c.len + cs.len
        if (c.id === TIMECODE_SCALE) scale = readUint(b, v, cs.size)
        if (c.id === DURATION) { const dv = new DataView(input, v, cs.size); dur = cs.size === 8 ? dv.getFloat64(0) : dv.getFloat32(0) }
        p = v + cs.size
      }
      return dur == null ? null : dur * scale / 1_000_000
    }
    at += el.len + sz.len + sz.size
  }
  return null
}
