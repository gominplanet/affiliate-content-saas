// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// MVP'S EYES (lib/set-eyes): the one call that looks at a clip's pictures,
// one a second, and the place each B-roll file's look is kept so a set pays
// for it once. A look that fails answers null and the caller says so.

import { createAnthropicClient } from '@/lib/anthropic'
import { recordAnthropicUsage } from '@/lib/ai-usage'
import { jsonIn } from '@/lib/review-edit-plan'
import { EYES_VERSION, type EyesFile } from './set-eyes'
import { CUTOUT_VERSION, isCutout, type CutoutKept } from './product-cutout'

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

/** ONE LOOK FOR THE SET, even with its clips read side by side (READ_AT_ONCE):
 *  the first clip to need a file's look (or the set's cut-out) claims the
 *  work; the others wait for what it keeps, up to `waitMs`, then do it
 *  themselves if it never comes. A claim left by a read that stopped is
 *  taken over after three minutes. `made` is true when this call did the work. */
export async function onceForSet<T>(db: Db, key: string, read: () => Promise<T | null>, make: () => Promise<T | null>, o: { waitMs?: number; pollMs?: number } = {}): Promise<{ value: T | null; made: boolean }> {
  const kept = await read()
  if (kept) return { value: kept, made: false }
  const claim = `eyes:claim:${key.replace(/^eyes:/, '')}`
  if (!(await claimed(db, claim))) {
    const until = Date.now() + (o.waitMs ?? 75_000)
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, o.pollMs ?? 5_000))
      const v = await read()
      if (v) return { value: v, made: false }
    }
  }
  try {
    return { value: await make(), made: true }
  } finally {
    try { await db.from('trybe_directory_meta').delete().eq('key', claim) } catch { /* taken over when stale */ }
  }
}
async function claimed(db: Db, claim: string): Promise<boolean> {
  try {
    const at = new Date().toISOString()
    const ins = await db.from('trybe_directory_meta').insert({ key: claim, value: { at }, updated_at: at })
    if (!ins.error) return true
    if (ins.error.code !== '23505') return true
    const { data } = await db.from('trybe_directory_meta').update({ value: { at }, updated_at: at }).eq('key', claim).lt('updated_at', new Date(Date.now() - 180_000).toISOString()).select('key')
    return Array.isArray(data) && data.length > 0
  } catch {
    return true
  }
}

/** A set's product cut-out, kept (lib/product-cutout): the cut, or why there is none. */
export async function keptCutout(db: Db, key: string): Promise<CutoutKept | null> {
  try {
    const { data } = await db.from('trybe_directory_meta').select('value').eq('key', key).maybeSingle()
    const v = data?.value as CutoutKept | undefined
    return v && v.v === CUTOUT_VERSION && (isCutout(v) || typeof (v as { missed?: unknown }).missed === 'string') ? v : null
  } catch {
    return null
  }
}
export async function keepCutout(db: Db, key: string, c: CutoutKept): Promise<void> {
  try { await db.from('trybe_directory_meta').upsert({ key, value: c, updated_at: new Date().toISOString() }, { onConflict: 'key' }) } catch { /* cut again next time */ }
}
