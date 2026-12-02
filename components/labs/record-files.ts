// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A RECORDING MADE IN THE BROWSER, TURNED INTO A FILE MVP'S VIDEO SERVER CAN
// MEASURE (lib/voice-record, lib/webm-duration). Chrome's WebM sound becomes a
// plain WAV; Safari's MP4 is kept; a WebM video is given its length. Shared by
// the plain recorder (VoiceRecorder) and the teleprompter (PromptStudio).

import { needsWav, savedAs, toMono, encodeWav, videoSavedAs, WAV_RATE } from '@/lib/voice-record'
import { setWebmDuration } from '@/lib/webm-duration'

/** A sound recording as a file: WebM and Ogg become WAV (they say no length). */
export async function audioFile(blob: Blob, nameFor: (ext: string) => string): Promise<File> {
  const kind = savedAs(blob.type)
  if (!needsWav(blob.type)) return new File([blob], nameFor(kind.ext), { type: kind.type })
  const Ctx = (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)
  const ctx = new Ctx({ sampleRate: WAV_RATE })
  try {
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer())
    const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i))
    return new File([encodeWav(toMono(channels), audio.sampleRate)], nameFor('wav'), { type: 'audio/wav' })
  } finally { void ctx.close().catch(() => null) }
}

/** A video recording as a file: a WebM is given its length (ms recorded); an MP4 already says it. */
export async function videoFile(blob: Blob, ms: number, nameFor: (ext: string) => string): Promise<File> {
  const kind = videoSavedAs(blob.type)
  if (!kind.webm) return new File([blob], nameFor(kind.ext), { type: kind.type })
  const fixed = setWebmDuration(await blob.arrayBuffer(), ms)
  if (!fixed) throw new Error('This browser recorded a video MVP cannot measure. Use Chrome or Safari, or film with your camera app and send the file.')
  return new File([fixed], nameFor(kind.ext), { type: kind.type })
}
