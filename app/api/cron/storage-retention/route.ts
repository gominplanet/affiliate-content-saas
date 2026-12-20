// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// GET /api/cron/storage-retention — daily. Removes video files whose job is
// done, by the keep-times Seb chose on 2026-12-01 (lib/storage-retention):
// TRYBE and Drop uploads 14 days after they were sent (30 if never sent), CTA
// copies after 7 days, dubs after 14, Liftoff files nothing points at. Storage
// had reached about 132 GB against the Pro plan's 100 GB.
//
// Each file is checked against everything that can point at it (its drop,
// Liftoff, Clip Factory's kept originals, YouTube rows, Global Sync); a file
// anything still needs is kept. A creator whose rows could not all be read
// is skipped whole, never guessed at. A removed upload says so on its drop
// row (file_removed_at); a removed dub on its Global Sync row. The run's
// report is kept in trybe_directory_meta (storage_retention_last) and
// returned, in counts and sizes, never file names.
//
// Auth: Vercel cron carries `Authorization: Bearer ${CRON_SECRET}`.

import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { decide, kindOf, pathOfUrl, sizeWords, NO_REFS, RETENTION_SQL_NOTE, type Refs, type DropRef, type FileKind } from '@/lib/storage-retention'

export const runtime = 'nodejs'
export const maxDuration = 300

const BUCKET = 'instagram-videos'
const DEADLINE_MS = 240_000
const REPORT_KEY = 'storage_retention_last'
const UID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Sb = any // eslint-disable-line @typescript-eslint/no-explicit-any
type FileRow = { name: string; bytes: number; created_at: string }

/** Every row a read matches, 1,000 at a time, ordered so no page repeats or
 *  skips one. Past `max` rows it answers an error: the creator is skipped and
 *  every file kept, never a partial list taken for the whole. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function pagedRefs(make: () => any, key = 'id', max = 20_000): Promise<{ data: any[]; error: { message: string } | null }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out: any[] = []
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await make().order(key, { ascending: true }).range(from, from + 999)
    if (error) return { data: out, error }
    out.push(...(data ?? []))
    if (!data || data.length < 1000) return { data: out, error: null }
  }
  return { data: out, error: { message: `more than ${max} rows` } }
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: 'CRON_SECRET not set' }, { status: 500 })
  if (request.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const started = Date.now()
  const sb: Sb = createAdminClient()
  const { data, error } = await sb.rpc('storage_retention_candidates', { p_limit: 2000 })
  if (error) {
    const needs = /storage_retention_candidates|function/i.test(error.message)
    return NextResponse.json({ error: needs ? RETENTION_SQL_NOTE : error.message, needsSql: needs }, { status: needs ? 503 : 500 })
  }
  const files = ((data ?? []) as FileRow[]).filter((f) => UID.test(f.name.split('/')[0]))
  const byUser = new Map<string, FileRow[]>()
  for (const f of files) { const u = f.name.split('/')[0]; byUser.set(u, [...(byUser.get(u) ?? []), f]) }

  const removed: Partial<Record<FileKind, { files: number; bytes: number }>> = {}
  let kept = 0, failed = 0, skippedUsers = 0, stoppedForTime = false
  // A file that is gone while a row still points at it: the card shows a broken
  // video instead of "removed", and no later run comes back for it.
  let pointersLeft = 0
  // An upload is only removed when its card can say so (migration 482's column).
  const probe = await sb.from('drop_items').select('file_removed_at').limit(1)
  let dropColumnMissing = !!probe.error && /file_removed_at/.test(probe.error.message)
  const keptWhy: Record<string, number> = {}

  for (const [uid, list] of byUser) {
    if (Date.now() - started > DEADLINE_MS) { stoppedForTime = true; break }
    // EVERYTHING THAT CAN POINT AT THIS CREATOR'S FILES. One read that fails skips the creator.
    // PAGED, EVERY ROW (overnight audit, 2026-12-20): .limit(5000) still
    // stops at 1,000 rows a read, so a creator with more than 1,000 of one
    // kind had references missing and a file still in use could be deleted.
    // A creator with more rows than one run reads is skipped, files kept.
    const [drops, launch, masters, yt, sync] = await Promise.all([
      pagedRefs(() => sb.from('drop_items').select('id,source_url,to_trybe,trybe_state,trybe_at,to_blog,blog_state,blog_at,to_liftoff,updated_at').eq('user_id', uid).not('source_url', 'is', null)),
      pagedRefs(() => sb.from('launch_items').select('source_url,rendered_url,clean_url').eq('user_id', uid).or('source_url.not.is.null,rendered_url.not.is.null,clean_url.not.is.null')),
      // video_masters has no id: its key is (user_id, youtube_video_id).
      pagedRefs(() => sb.from('video_masters').select('file_url').eq('user_id', uid), 'youtube_video_id'),
      pagedRefs(() => sb.from('youtube_videos').select('id,source_video_url').eq('user_id', uid).not('source_video_url', 'is', null)),
      pagedRefs(() => sb.from('global_sync_targets').select('id,video_url').eq('user_id', uid).not('video_url', 'is', null)),
    ])
    const syncMissing = sync.error && /global_sync_targets/.test(sync.error.message) && /does not exist|schema cache/i.test(sync.error.message)
    if (drops.error || launch.error || masters.error || yt.error || (sync.error && !syncMissing)) { skippedUsers++; kept += list.length; continue }

    const refsOf = new Map<string, Refs>()
    const at = (url: string | null | undefined) => { const p = pathOfUrl(url, BUCKET); if (!p) return null; if (!refsOf.has(p)) refsOf.set(p, { ...NO_REFS, drops: [] }); return refsOf.get(p)! }
    const dropIds = new Map<string, string[]>()
    for (const d of (drops.data ?? []) as Array<DropRef & { id: string; source_url: string }>) {
      const r = at(d.source_url); if (!r) continue
      r.drops.push(d)
      const p = pathOfUrl(d.source_url, BUCKET)!
      dropIds.set(p, [...(dropIds.get(p) ?? []), d.id])
    }
    for (const l of (launch.data ?? []) as Array<{ source_url: string | null; rendered_url: string | null; clean_url: string | null }>) for (const u of [l.source_url, l.rendered_url, l.clean_url]) { const r = at(u); if (r) r.liftoff = true }
    for (const m of (masters.data ?? []) as Array<{ file_url: string }>) { const r = at(m.file_url); if (r) r.kept = true }
    const ytIds = new Map<string, string[]>()
    for (const y of (yt.data ?? []) as Array<{ id: string; source_video_url: string }>) { const r = at(y.source_video_url); if (!r) continue; r.youtube = true; const p = pathOfUrl(y.source_video_url, BUCKET)!; ytIds.set(p, [...(ytIds.get(p) ?? []), y.id]) }
    const syncIds = new Map<string, string[]>()
    for (const t of ((syncMissing ? [] : sync.data) ?? []) as Array<{ id: string; video_url: string }>) { const p = pathOfUrl(t.video_url, BUCKET); if (p) syncIds.set(p, [...(syncIds.get(p) ?? []), t.id]) }

    // WHAT GOES, by the rules; uploads only when their card can say so.
    const go: FileRow[] = []
    for (const f of list) {
      const kind = kindOf(f.name)
      const d = decide({ path: f.name, createdAt: f.created_at, refs: refsOf.get(f.name) ?? NO_REFS })
      if (!d.remove || !kind) { kept++; keptWhy[d.why.replace(/\d+/g, 'N')] = (keptWhy[d.why.replace(/\d+/g, 'N')] ?? 0) + 1; continue }
      if ((kind === 'trybe' || kind === 'drop') && dropColumnMissing && dropIds.has(f.name)) { kept++; continue }
      go.push(f)
    }
    for (let i = 0; i < go.length; i += 100) {
      const chunk = go.slice(i, i + 100)
      const { data: gone, error: rmErr } = await sb.storage.from(BUCKET).remove(chunk.map((f) => f.name))
      if (rmErr) { failed += chunk.length; continue }
      const goneSet = new Set(((gone ?? []) as Array<{ name: string }>).map((g) => g.name))
      const now = new Date().toISOString()
      for (const f of chunk) {
        if (!goneSet.has(f.name)) { failed++; continue }
        const kind = kindOf(f.name)!
        const slot = removed[kind] ?? { files: 0, bytes: 0 }
        slot.files++; slot.bytes += Number(f.bytes) || 0
        removed[kind] = slot
        // Every pointer to the file is cleared, and says why where it can.
        const ids = dropIds.get(f.name)
        if (ids?.length) {
          let up = await sb.from('drop_items').update({ source_url: null, file_removed_at: now, updated_at: now }).in('id', ids)
          if (up.error && /file_removed_at/.test(up.error.message)) { dropColumnMissing = true; up = await sb.from('drop_items').update({ source_url: null, updated_at: now }).in('id', ids) }
          if (up.error) pointersLeft++
        }
        const y = ytIds.get(f.name)
        if (y?.length && (await sb.from('youtube_videos').update({ source_video_url: null }).in('id', y)).error) pointersLeft++
        const s = syncIds.get(f.name)
        if (s?.length && (await sb.from('global_sync_targets').update({ video_url: null, detail: 'The dubbed video file was removed after 14 days to save space. Dub it again to get it back.', updated_at: now }).in('id', s)).error) pointersLeft++
      }
    }
  }

  const freed = Object.values(removed).reduce((t, r) => t + (r?.bytes ?? 0), 0)
  const report = {
    at: new Date().toISOString(), looked: files.length, kept, failed, pointersLeft, skippedUsers, stoppedForTime,
    removed: Object.fromEntries(Object.entries(removed).map(([k, r]) => [k, { files: r!.files, size: sizeWords(r!.bytes) }])),
    freed: sizeWords(freed), keptWhy,
    ...(dropColumnMissing ? { note: RETENTION_SQL_NOTE } : {}),
  }
  await sb.from('trybe_directory_meta').upsert({ key: REPORT_KEY, value: report, updated_at: report.at }).then(() => null, () => null)
  return NextResponse.json({ ok: true, ...report })
}
