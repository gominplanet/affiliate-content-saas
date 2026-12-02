// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// RECORD THE VOICE IN MVP (Seb, 2026-12-02: "could we have a way to record
// the audio directly.. if someone is just wanting to add voice over.. have
// mvp record the voice coming from a computer or a phone and save it").
//
// The browser records the microphone (MediaRecorder). Chrome records WebM,
// whose files carry no length, and MVP's video server refuses a voice file
// it cannot measure; so a WebM recording is turned into a plain WAV in the
// browser before it is saved (exact length, read by everything). Safari
// records MP4 (AAC), which already says its length, and is saved as it is.
//
// Pure, so it is tested (scripts/test-voice-record.ts).

/** The longest recording, so a phone left recording does not fill the set. */
export const MAX_RECORD_SECONDS = 15 * 60
/** The voice is saved at this rate, one channel: what the video server makes of it anyway. */
export const WAV_RATE = 48_000

/** The recording format to ask for, in order: Opus in WebM (Chrome, Edge,
 *  Firefox, Android), AAC in MP4 (Safari, iPhone). '' lets the browser pick. Pure. */
export function pickMime(supported: (type: string) => boolean): string {
  for (const t of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/ogg;codecs=opus']) {
    try { if (supported(t)) return t } catch { /* an old browser that throws: try the next */ }
  }
  return ''
}

/** CLEAN SOUND (Seb, 2026-12-02: a talking-head take on an iPhone on a
 *  tripod "sounded awful ... poppy, not clean"). What the microphone is asked
 *  for: by default its own sound, with none of the phone-call processing
 *  (echo cancelling, noise gating, level evening) that chops a voice into
 *  pops while the camera runs; that processing only when the creator turns
 *  on Reduce background noise for a noisy room. Pure. */
export function micAsks(noiseCut: boolean, deviceId?: string | null): MediaTrackConstraints {
  return { ...(deviceId ? { deviceId: { exact: deviceId } } : {}), echoCancellation: noiseCut, noiseSuppression: noiseCut, autoGainControl: noiseCut }
}

/** Safari or any browser on an iPhone or iPad (all of them WebKit): there the
 *  level meter's own sound engine is paused while a camera take records, so
 *  nothing else touches the sound being recorded. Pure. */
export function appleRecorder(userAgent: string): boolean {
  const ua = String(userAgent || '')
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome|Chromium|Edg\/|Firefox/.test(ua))
}

/** The video format to ask for, in order: MP4 first (Safari, iPhone, and Chrome
 *  from version 126), whose files say their length; then WebM (Firefox, older
 *  Chrome), which is given its length before upload (lib/webm-duration). Pure. */
export function pickVideoMime(supported: (type: string) => boolean): string {
  for (const t of ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']) {
    try { if (supported(t)) return t } catch { /* an old browser that throws: try the next */ }
  }
  return ''
}

/** A video recording's own type and ending. Pure. */
export function videoSavedAs(type: string): { type: string; ext: string; webm: boolean } {
  return /webm/i.test(type) ? { type: 'video/webm', ext: 'webm', webm: true } : { type: 'video/mp4', ext: 'mp4', webm: false }
}

/** Whether a recording must become WAV before it is saved (it does not say its own length). Pure. */
export function needsWav(type: string): boolean {
  return /webm|ogg/i.test(type)
}

/** The file's own type and ending for what was recorded. Pure. */
export function savedAs(type: string): { type: string; ext: string } {
  if (needsWav(type)) return { type: 'audio/wav', ext: 'wav' }
  if (/mp4|aac|m4a/i.test(type)) return { type: 'audio/mp4', ext: 'm4a' }
  return { type: 'audio/wav', ext: 'wav' }
}

/** One channel from however many the microphone gave (their average). Pure. */
export function toMono(channels: Float32Array[]): Float32Array {
  if (!channels.length) return new Float32Array(0)
  if (channels.length === 1) return channels[0]
  const n = Math.min(...channels.map((c) => c.length))
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) { let s = 0; for (const c of channels) s += c[i]; out[i] = s / channels.length }
  return out
}

/** A 16-bit PCM WAV file of one channel. Pure. */
export function encodeWav(samples: Float32Array, rate = WAV_RATE): ArrayBuffer {
  const bytes = samples.length * 2
  const buf = new ArrayBuffer(44 + bytes)
  const v = new DataView(buf)
  const str = (at: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)) }
  str(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); str(8, 'WAVE')
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  str(36, 'data'); v.setUint32(40, bytes, true)
  for (let i = 0; i < samples.length; i++) {
    const x = Math.max(-1, Math.min(1, samples[i]))
    v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true)
  }
  return buf
}

/** "3:07". Pure. */
export function clockWords(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** A recording's name, from when it was made: "Voice Dec 2 14.05.wav". Pure. */
export function recordingName(at: Date, ext: string): string {
  const day = at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const hh = String(at.getHours()).padStart(2, '0'), mm = String(at.getMinutes()).padStart(2, '0')
  return `Voice ${day} ${hh}.${mm}.${ext}`
}

/** What went wrong with the microphone, in words, with what to do. Pure. */
export function micWords(e: unknown): string {
  const name = e && typeof e === 'object' && 'name' in e ? String((e as { name: unknown }).name) : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'MVP is not allowed to use your microphone. Allow it from the icon in the address bar (on a phone: Settings, then your browser, then Microphone), then press Record again.'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found. Plug one in or pick another, then press Record again.'
  if (name === 'NotReadableError' || name === 'AbortError') return 'Another app is using the microphone. Close it (a call, another recorder), then press Record again.'
  if (name === 'NoRecorder') return 'This browser cannot record sound. Use Chrome, Edge or Safari, or record on your phone and add the file.'
  return 'The microphone could not be started. Press Record again; if it keeps failing, record with another app and add the file.'
}

/** What went wrong with the camera, in words, with what to do. Pure. */
export function camWords(e: unknown): string {
  const name = e && typeof e === 'object' && 'name' in e ? String((e as { name: unknown }).name) : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'MVP is not allowed to use your camera or microphone. Allow both from the icon in the address bar (on a phone: Settings, then your browser, then Camera and Microphone), then press Start again.'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found on this device. Film with your phone, or send a video you made.'
  if (name === 'NotReadableError' || name === 'AbortError') return 'Another app is using the camera. Close it (a call, the camera app), then press Start again.'
  if (name === 'NoRecorder') return 'This browser cannot record video. Use Chrome or Safari, or film with your camera app and send the file.'
  return 'The camera could not be started. Press Start again; if it keeps failing, film with your camera app and send the file.'
}

/** The level a voice reaches; under it the microphone is taken as hearing nothing. */
export const HEARD_LEVEL = 0.02

/** Whether to say MVP hears nothing: past the first 3 seconds, and nothing heard for 3 in a row
 *  (a pause between lines is not a muted microphone). Pure. */
export function hearsNothing(seconds: number, msSinceHeard: number): boolean {
  return seconds > 3 && msSinceHeard > 3000
}

/** How loud the microphone is right now, 0 to 1, from its samples (for the meter). Pure. */
export function levelOf(samples: Uint8Array): number {
  let peak = 0
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i] - 128))
  return Math.min(1, peak / 128)
}
