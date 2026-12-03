// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE FACE MAP'S ONE LOOK (lib/face-map): a talking clip's stills, taken by
// the video server (/frames), read into boxes by one model call, kept on the
// clip (review_edits.info.faces) so it is never paid for twice. Boxes only.
// A look that fails says why and is tried again on the next make; never a
// reason to stop a video.

import { createAnthropicClient } from '@/lib/anthropic'
import { recordAnthropicUsage } from '@/lib/ai-usage'
import { FACE_SYSTEM, FACE_TOOL, faceTimes, readFaces, type ClipFaces } from '@/lib/face-map'

export const FACE_MODEL = 'claude-sonnet-5'

type Frames = (path: string, body: Record<string, unknown>, timeoutMs: number) => Promise<{ ok: true; data: { stills?: Array<{ at: number; jpg: string }> } } | { ok: false; error: string; status?: number }>

/** One clip's face map: its stills from the video server, one look. Never throws. */
export async function mapClipFaces(o: { url: string; seconds: number; who: { userId: string; tier: string }; frames: Frames }): Promise<ClipFaces> {
  const at = new Date().toISOString()
  const missed = (why: string): ClipFaces => ({ at, url: o.url, samples: [], missed: why })
  const times = faceTimes(o.seconds)
  if (!times.length) return missed('the clip is too short to look at')
  const got = await o.frames('/frames', { url: o.url, userId: o.who.userId, times, width: 240 }, 45_000)
  if (!got.ok) return missed(got.status === 404 ? 'MVP’s video server is being updated' : `its stills could not be taken (${String(got.error).slice(0, 80)})`)
  const stills = (got.data.stills ?? []).filter((s) => s && typeof s.jpg === 'string' && s.jpg.length > 100).slice(0, times.length)
  if (stills.length < Math.min(2, times.length)) return missed('its stills could not be taken')
  const content: Array<Record<string, unknown>> = [{ type: 'text', text: `${stills.length} stills from one clip, in order. Mark the face and the product held up in each.` }]
  for (const s of stills) {
    content.push({ type: 'text', text: `Still at ${s.at}s:` })
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: s.jpg } })
  }
  try {
    const msg = await createAnthropicClient().messages.create({
      model: FACE_MODEL, max_tokens: 3000, system: FACE_SYSTEM,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      tools: [FACE_TOOL as any], tool_choice: { type: 'tool', name: FACE_TOOL.name },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      messages: [{ role: 'user', content: content as any }],
    }, { signal: AbortSignal.timeout(60_000) })
    recordAnthropicUsage(msg, { userId: o.who.userId, tier: o.who.tier, feature: 'intent_faces', model: FACE_MODEL })
    const tool = (msg.content as Array<{ type: string; input?: unknown }>).find((b) => b.type === 'tool_use')
    const samples = readFaces(tool?.input ?? null, stills.map((s) => s.at))
    return samples ? { at, url: o.url, samples } : missed('the look gave no boxes MVP could read')
  } catch (e) {
    return missed(e instanceof Error && e.name === 'TimeoutError' ? 'the look took too long' : 'the look did not answer')
  }
}
