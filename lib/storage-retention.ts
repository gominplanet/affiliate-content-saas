// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// HOW LONG MVP KEEPS A VIDEO FILE (Seb, 2026-12-01). Supabase storage had
// reached about 132 GB against the Pro plan's 100 GB, almost all of it video
// files whose job was done: TRYBE uploads TRYBE already had, CTA copies,
// dubs, and Liftoff files whose video was gone. Seb picked the keep-times:
//
//   TRYBE uploads   14 days after they were sent to TRYBE, 30 if never sent
//   Drop uploads    14 days after every place they were sent to is done, else 30
//   CTA copies      7 days (the burned copy; the creator's own upload is kept)
//   Dubs            14 days
//   Liftoff files   2 days once no Liftoff video, kept original, drop or video
//                   points at them (Liftoff's own rules handle the rest)
//
// Finished Shorts and the originals Clip Factory keeps (video_masters) are
// never touched here. Neither is a file a Liftoff video still points at:
// app/api/cron/liftoff-cleanup has its own rules for those.
//
// WHAT FAILURE LOOKS LIKE: a file is only removed when every rule says so;
// anything unclear is kept and counted. A removed upload says so on its
// record (drop_items.file_removed_at), a removed dub on its Global Sync row.
//
// Pure, so it is tested (scripts/test-storage-retention.ts).

export const DAY_MS = 86_400_000
export const KEEP_DAYS = {
  trybeSent: 14,
  trybeUnsent: 30,
  dropSent: 14,
  dropUnsent: 30,
  ctaCopy: 7,
  dub: 14,
  liftoffOrphan: 2,
  /** A drop sent on to Liftoff is Liftoff's to clean; past this, nothing is still coming for it. */
  liftoffBackstop: 60,
} as const

export type FileKind = 'trybe' | 'drop' | 'cta-copy' | 'dub' | 'liftoff'

/** Which kind of file a storage path is ("<user>/<file>"), or null for any
 *  file these rules never touch (a creator's own CTA upload, a Short, a
 *  thumbnail). Pure. */
export function kindOf(path: string): FileKind | null {
  const file = String(path || '').split('/').pop() || ''
  const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
  if (new RegExp(`^trybe-${uuid}\\.[a-z0-9]+$`, 'i').test(file)) return 'trybe'
  if (new RegExp(`^drop-${uuid}\\.[a-z0-9]+$`, 'i').test(file)) return 'drop'
  if (new RegExp(`^batch-${uuid}\\.[a-z0-9]+$`, 'i').test(file)) return 'liftoff'
  // The burned copy is named by the time it was made; the creator's own upload by an id.
  if (/^cta-\d{10,}\.mp4$/i.test(file)) return 'cta-copy'
  if (/^dub-\d{10,}\.mp4$/i.test(file)) return 'dub'
  return null
}

/** A drop row's file: where each place it was asked to go has got to. */
export interface DropRef {
  to_trybe: boolean; trybe_state: string | null; trybe_at: string | null
  to_blog: boolean; blog_state: string | null; blog_at: string | null
  to_liftoff: boolean
  updated_at: string | null
}
/** What points at one file, from every table that can. */
export interface Refs {
  drops: DropRef[]
  /** A Liftoff video (launch_items) points at it. */
  liftoff: boolean
  /** Clip Factory keeps it as an original (video_masters). */
  kept: boolean
  /** A YouTube video row points at it as its source. */
  youtube: boolean
}
export const NO_REFS: Refs = { drops: [], liftoff: false, kept: false, youtube: false }

const ms = (iso: string | null | undefined) => { const t = iso ? Date.parse(iso) : NaN; return Number.isFinite(t) ? t : null }

/** Every place a drop row asked for is finished, and when the last one was.
 *  Null when something is still on its way. Pure. */
export function dropDoneAt(d: DropRef): number | null {
  const at: number[] = []
  if (d.to_trybe) {
    if (!['in_review', 'sent_unconfirmed'].includes(String(d.trybe_state))) return null
    at.push(ms(d.trybe_at) ?? ms(d.updated_at) ?? 0)
  }
  if (d.to_blog) {
    if (['wanted', 'writing'].includes(String(d.blog_state))) return null
    at.push(ms(d.blog_at) ?? ms(d.updated_at) ?? 0)
  }
  if (!at.length) return null
  return Math.max(...at)
}

export interface Decision { remove: boolean; why: string }

/** Whether one file goes now, and why, in words for the run's report. Pure. */
export function decide(o: { path: string; createdAt: string; refs: Refs; now?: number }): Decision {
  const now = o.now ?? Date.now()
  const kind = kindOf(o.path)
  const age = (now - (ms(o.createdAt) ?? now)) / DAY_MS
  const keep = (why: string): Decision => ({ remove: false, why })
  const go = (why: string): Decision => ({ remove: true, why })
  if (!kind) return keep('not a kind of file these rules touch')
  // Never: Clip Factory's kept originals, and files a Liftoff video points at (Liftoff's own rules).
  if (o.refs.kept) return keep('kept as an original for Clip Factory')
  if (o.refs.liftoff) return keep('a Liftoff video points at it (Liftoff cleans its own files)')

  if (kind === 'trybe' || kind === 'drop') {
    const sentDays = kind === 'trybe' ? KEEP_DAYS.trybeSent : KEEP_DAYS.dropSent
    const unsentDays = kind === 'trybe' ? KEEP_DAYS.trybeUnsent : KEEP_DAYS.dropUnsent
    if (o.refs.youtube) return keep('a YouTube video points at it')
    if (o.refs.drops.some((d) => d.to_liftoff)) return age >= KEEP_DAYS.liftoffBackstop ? go(`sent on to Liftoff ${Math.floor(age)} days ago`) : keep('sent on to Liftoff (Liftoff cleans its own files)')
    if (!o.refs.drops.length) return age >= unsentDays ? go(`never sent anywhere, ${Math.floor(age)} days old`) : keep(`not sent, kept ${unsentDays} days`)
    const done = o.refs.drops.map(dropDoneAt)
    if (done.every((t) => t != null)) {
      const since = (now - Math.max(...(done as number[]))) / DAY_MS
      return since >= sentDays ? go(`sent ${Math.floor(since)} days ago`) : keep(`sent, kept ${sentDays} days after`)
    }
    return age >= unsentDays ? go(`not finished after ${Math.floor(age)} days`) : keep(`not sent yet, kept ${unsentDays} days`)
  }
  if (kind === 'cta-copy') {
    if (o.refs.youtube && age < KEEP_DAYS.ctaCopy) return keep('a YouTube video points at it')
    return age >= KEEP_DAYS.ctaCopy ? go(`a CTA copy, ${Math.floor(age)} days old`) : keep(`a CTA copy, kept ${KEEP_DAYS.ctaCopy} days`)
  }
  if (kind === 'dub') return age >= KEEP_DAYS.dub ? go(`a dub, ${Math.floor(age)} days old`) : keep(`a dub, kept ${KEEP_DAYS.dub} days`)
  // liftoff: only once nothing points at it at all.
  if (o.refs.youtube || o.refs.drops.length) return keep('still pointed at')
  return age >= KEEP_DAYS.liftoffOrphan ? go(`a Liftoff file nothing points at, ${Math.floor(age)} days old`) : keep('a Liftoff file, kept 2 days')
}

/** The storage path of a public file address in this bucket, or null. Pure. */
export function pathOfUrl(url: string | null | undefined, bucket = 'instagram-videos'): string | null {
  const s = String(url || '')
  const at = s.indexOf(`/${bucket}/`)
  if (at < 0) return null
  const p = s.slice(at + bucket.length + 2).split('?')[0].split('#')[0]
  try { return decodeURIComponent(p) || null } catch { return p || null }
}

/** "12.3 GB", "640 MB". Pure. */
export function sizeWords(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  return `${Math.round(bytes / 1e6)} MB`
}

/** What a removed upload's card says. Pure. */
export function removedWords(at: string | null | undefined): string {
  const t = ms(at)
  if (t == null) return ''
  const day = new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  return `The video file was removed on ${day} to save space, after its sends were done. Add the video again to send it somewhere new.`
}

/** The migration this needs, said where it is missing. */
export const RETENTION_SQL_NOTE = 'Storage clean-up needs migration 482 (storage retention) in Supabase first.'
