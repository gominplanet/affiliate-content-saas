// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// MVP'S EYES (lib/set-eyes): the one call that looks at a clip's pictures,
// one a second, and the place each B-roll file's look is kept so a set pays
// for it once. A look that fails answers null and the caller says so.

import { createAnthropicClient } from '@/lib/anthropic'
import { recordAnthropicUsage } from '@/lib/ai-usage'
import { jsonIn } from '@/lib/review-edit-plan'
import { EYES_VERSION, type EyesFile } from './set-eyes'

export const EYES_MODEL = 'claude-sonnet-5'
type Who = { userId: string; tier: string | null }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any
const textOf = (msg: { content: Array<{ type: string; text?: string }> }) => msg.content.map((b) => (b.type === 'text' ? b.text || '' : '')).join('')

/** One clip's pictures looked at, each with its second: the answer, or null. */
export async function lookWithEyes(o: { system: string; ask: string; stills: Array<{ at: number; jpg: string }>; who: Who; feature: string }): Promise<Record<string, unknown> | null> {
  if (!o.stills.length) return null
  const content: Array<Record<string, unknown>> = [{ type: 'text', text: o.ask }]
  for (const s of o.stills) {
    content.push({ type: 'text', text: `Picture at ${s.at}s:` })
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: s.jpg } })
  }
  try {
    const msg = await createAnthropicClient().messages.create({
      model: EYES_MODEL, max_tokens: 3000, system: o.system,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      messages: [{ role: 'user', content: content as any }],
    }, { signal: AbortSignal.timeout(120_000), maxRetries: 1 })
    recordAnthropicUsage(msg, { userId: o.who.userId, tier: o.who.tier, feature: o.feature, model: EYES_MODEL })
    if (msg.stop_reason === 'refusal' || msg.stop_reason === 'max_tokens') return null
    return jsonIn(textOf(msg as never))
  } catch {
    return null
  }
}

/** A B-roll file's kept look (the creator's own key-value row), or null. */
export async function keptLook(db: Db, key: string): Promise<EyesFile | null> {
  try {
    const { data } = await db.from('trybe_directory_meta').select('value').eq('key', key).maybeSingle()
    const v = data?.value as EyesFile | undefined
    return v && v.v === EYES_VERSION && Array.isArray(v.moments) && Number(v.seconds) > 0 ? v : null
  } catch {
    return null
  }
}

/** Keep a file's look for the set's other clips. Best effort: a look not kept is looked at again. */
export async function keepLook(db: Db, key: string, look: EyesFile): Promise<void> {
  try { await db.from('trybe_directory_meta').upsert({ key, value: look, updated_at: new Date().toISOString() }, { onConflict: 'key' }) } catch { /* looked at again next time */ }
}

/** Kept looks go with the footage: a look not used for this long is removed (the daily clean up). */
export const EYES_KEEP_DAYS = 14
export async function sweepLooks(db: Db, now = Date.now()): Promise<number | null> {
  try {
    const { count, error } = await db.from('trybe_directory_meta').delete({ count: 'exact' }).like('key', 'eyes:%').lt('updated_at', new Date(now - EYES_KEEP_DAYS * 86_400_000).toISOString())
    return error ? null : count ?? 0
  } catch { return null /* next day */ }
}
