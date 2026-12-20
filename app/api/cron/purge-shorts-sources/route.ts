/**
 * GET /api/cron/purge-shorts-sources — retention sweep for Shorts Studio /
 * Clip Factory source video files.
 *
 * We never keep the raw source once a creator has cut their clips from it: this
 * deletes fetched/uploaded long-form sources older than a short window from both
 * Supabase Storage and Cloudinary, and clears the DB pointers. Finished rendered
 * Shorts are the deliverable and are NOT touched. Intermediate trim clips are
 * already deleted the moment a Short renders (see shorts/render).
 *
 * Auth: Vercel cron carries `Authorization: Bearer ${CRON_SECRET}`.
 */
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { deleteVideoAsset } from '@/services/cloudinary'
import { storagePathFromPublicUrl } from '@/lib/storage-url'
import { phoneTakes, PHONE_TAKE_KEEP_MS, type CutJob } from '@/lib/voice-split'
import { readCatalog, catalogKept, CATALOG_KEEP_DAYS } from '@/lib/shot-catalog'
import { readTable } from '@/lib/voice-lines'
import { sweepLooks } from '@/lib/set-eyes-ai'

/** A Video Builder set's one recording (its line table), as a storage path
 *  in the set owner's own folder, or null. */
function recordingPath(lines: unknown, userId: string): string | null {
  const t = readTable(lines)
  const p = t ? (typeof t.path === 'string' && t.path ? t.path : storagePathFromPublicUrl(t.url, BUCKET)) : null
  return p && p.split('/')[0] === userId ? p : null
}

/** The uploaded files of a review editor take (lib/review-edit-server Src:
 *  the first file and any joined after it), as storage paths. */
type EditTake = { kind?: string; path?: string; more?: EditTake[] } | null
const editTakePaths = (s: EditTake): string[] => (s ? [s, ...(Array.isArray(s.more) ? s.more : [])] : [])
  .filter((f) => f?.kind === 'upload' && typeof f.path === 'string').map((f) => f!.path!)

export const runtime = 'nodejs'
export const maxDuration = 300

// Keep a fetched/uploaded source around this long so a creator can render
// several clips in one sitting, then purge it.
const RETENTION_HOURS = 24
const BUCKET = 'instagram-videos'

export async function GET(request: Request) {
  const auth = request.headers.get('authorization')
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: 'CRON_SECRET not set' }, { status: 500 })
  if (auth !== `Bearer ${secret}`) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const admin = createAdminClient()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = admin as any
  const cutoffMs = Date.now() - RETENTION_HOURS * 3600 * 1000
  const cutoff = new Date(cutoffMs).toISOString()

  // Sources past the retention window. Uploaded rows may lack an uploaded_at
  // timestamp, so also sweep any source whose row hasn't changed since cutoff.
  const { data: rows, error } = await sb.from('youtube_videos')
    .select('id,user_id,source_video_url,cloudinary_source_id,source_video_uploaded_at,updated_at')
    .not('source_video_url', 'is', null)
    .or(`source_video_uploaded_at.lt.${cutoff},and(source_video_uploaded_at.is.null,updated_at.lt.${cutoff})`)
    .limit(300)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // ORIGINALS MVP KEEPS (migration 389) are never deleted here: a Co-Pilot or
  // Liftoff upload's own file is what Clip Factory cuts clips from, and
  // deleting it after a day is why clips had to come back from YouTube.
  // The pointer is still cleared; Clip Factory re-attaches the original.
  // Asked by the files themselves, 50 at a time (overnight audit,
  // 2026-12-20): one read of every owner's originals stopped at 1,000 rows,
  // so a kept original past that was deleted. A read that fails, other than
  // the table not being there, stops this run before anything is deleted.
  const kept = new Set<string>()
  {
    const urls = [...new Set(((rows || []) as Array<{ source_video_url: string | null }>).map((r) => r.source_video_url).filter((u): u is string => !!u))]
    for (let i = 0; i < urls.length; i += 50) {
      const { data: masters, error: mErr } = await sb.from('video_masters').select('file_url').in('file_url', urls.slice(i, i + 50))
      if (mErr) {
        if (/video_masters/.test(mErr.message) && /does not exist|schema cache/i.test(mErr.message)) break
        return NextResponse.json({ error: `Kept originals could not be read, so nothing was deleted: ${mErr.message}` }, { status: 500 })
      }
      for (const m of (masters || []) as Array<{ file_url: string }>) kept.add(m.file_url)
    }
  }

  let storageDeleted = 0, cloudinaryDeleted = 0, cleared = 0
  for (const r of (rows || [])) {
    const isKept = kept.has(r.source_video_url as string)
    const path = isKept ? null : storagePathFromPublicUrl(r.source_video_url as string, BUCKET)
    // SECURITY: source_video_url is user-writable (RLS), and this runs as the
    // service role (RLS-bypassing). Only ever delete a file that lives under
    // this row's OWN user-id folder, so a user can't point their row at another
    // user's storage path and have the cron delete it for them.
    if (path && path.split('/')[0] === r.user_id) {
      const { error: rmErr } = await admin.storage.from(BUCKET).remove([path])
      if (!rmErr) storageDeleted++
    }
    if (r.cloudinary_source_id) {
      // Wrap so one Cloudinary error doesn't throw out of the loop and abort the
      // remaining purges this tick, and count only on a real success.
      try {
        await deleteVideoAsset(r.cloudinary_source_id as string)
        cloudinaryDeleted++
      } catch (e) {
        console.warn('[purge-shorts] cloudinary delete failed', { id: r.id, error: e instanceof Error ? e.message : String(e) })
      }
    }
    const { error: upErr } = await sb.from('youtube_videos')
      .update({ source_video_url: null, source_video_uploaded_at: null, cloudinary_source_id: null })
      .eq('id', r.id)
    if (!upErr) cleared++
  }

  // --- Storage sweep: Shop Burner uploads + orphaned trim clips ---------------
  // burner-* (upload-to-burn inputs) and clip-* (intermediate trims) aren't held
  // by a durable DB column, so we find them by listing and age them out. Exclude
  // any upload a still-pending batch job references (schedules run up to 30 days
  // out) so we never delete a file a queued job still needs. ingest-* is left to
  // the DB-driven purge above, which nulls the row pointer as it deletes.
  const excluded = new Set<string>()
  try {
    const { data: jobs } = await sb.from('ig_burn_jobs')
      .select('source_video_url').in('status', ['pending', 'processing']).limit(5000)
    for (const j of (jobs || [])) {
      const p = storagePathFromPublicUrl(j.source_video_url as string, BUCKET)
      if (p) excluded.add(p)
    }
  } catch { /* if we can't read the queue, skip the sweep to stay safe */ }

  // THE REVIEW EDITOR'S TAKES (source-edit-*): a take a video still needs is
  // never swept here. The editor deletes its own (lib/review-edit-server
  // deleteRaw), two days after the video is made. This sweep used to take
  // them after a day (found 2026-11-04), so a video still waiting in the
  // queue, or made again on its second day, had lost its take. A take no
  // video holds (a batch from the computer stopped mid-way) still goes after
  // a day. When the editor's videos cannot be read, none of its takes is swept.
  let editTakesKnown = true
  try {
    const { data: edits, error: editErr } = await sb.from('review_edits')
      .select('user_id,review_src,broll_src').is('raw_deleted_at', null).limit(20000)
    if (editErr) throw editErr
    for (const r of (edits || []) as { user_id: string; review_src: EditTake; broll_src: EditTake }[]) {
      for (const path of [...editTakePaths(r.review_src), ...editTakePaths(r.broll_src)]) {
        if (path.split('/')[0] === r.user_id) excluded.add(path)
      }
    }
  } catch { editTakesKnown = false }

  // A PHONE'S RECORDINGS WAITING FOR THE COMPUTER (lib/voice-split
  // phoneTakes; Seb, 2026-12-01): their cut parts (source-edit-*) are kept 7
  // days, until the mixer uses them. When they cannot be read, no take is swept.
  try {
    const since = new Date(Date.now() - PHONE_TAKE_KEEP_MS).toISOString()
    // trybe_directory_meta is newer than the generated database types.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: cuts, error: cutErr } = await (sb as any).from('trybe_directory_meta').select('value').like('key', 'studiocut:%').gte('updated_at', since).limit(5000)
    if (cutErr) throw cutErr
    for (const { job } of phoneTakes(((cuts || []) as Array<{ value: CutJob }>).map((x) => ({ job: x.value })))) {
      for (const p of job.parts || []) {
        const path = storagePathFromPublicUrl(p.url, BUCKET)
        if (path && path.split('/')[0] === job.userId) excluded.add(path)
      }
    }
  } catch { editTakesKnown = false }

  // A SET'S FOOTAGE (lib/shot-catalog; Seb, 2026-12-02: "7 days"): the
  // ready B-roll clips a Video Builder set lists are kept while the set is
  // worked on and for 7 days after (a change to the set, or a video made
  // from it). Then the set's list is emptied and says so, and the files go
  // with this sweep. Before 2026-12-02 this sweep took them after a day,
  // even while the set still listed them. When the sets cannot be read, no
  // take is swept; when a list cannot be emptied, its clips are kept.
  let catalogKeptClips = 0, catalogRemovedClips = 0, catalogSets = 0
  let recordingsKept = 0, recordingsRemoved = 0
  try {
    const since = new Date(Date.now() - CATALOG_KEEP_DAYS * 86_400_000).toISOString()
    const [projects, recent, recordings] = await Promise.all([
      sb.from('studio_projects').select('id,user_id,updated_at,catalog:options->catalog').not('options->catalog', 'is', null).limit(5000),
      sb.from('review_edits').select('studio_project_id,created_at').not('studio_project_id', 'is', null).gte('created_at', since).limit(20000),
      // THE SET'S ONE RECORDING (lib/voice-lines line table, options.lines):
      // every planned video's voice is joined from it each time Make is
      // pressed, so it is kept as long as the set's footage. This sweep took
      // it after a day, and the next day's Make failed to join any voice.
      sb.from('studio_projects').select('id,user_id,updated_at,lines:options->lines').not('options->lines', 'is', null).limit(5000),
    ])
    if (projects.error) throw projects.error
    if (recent.error) throw recent.error
    if (recordings.error) throw recordings.error
    const madeFrom = new Map<string, string>()
    for (const r of (recent.data || []) as Array<{ studio_project_id: string; created_at: string }>) {
      if ((madeFrom.get(r.studio_project_id) || '') < r.created_at) madeFrom.set(r.studio_project_id, r.created_at)
    }
    const nowIso = new Date().toISOString()
    for (const p of (projects.data || []) as Array<{ id: string; user_id: string; updated_at: string; catalog: unknown }>) {
      const clips = readCatalog(p.catalog).clips
      if (!clips.length) continue
      const paths = clips.map((c) => (c.path && c.path.split('/')[0] === p.user_id ? c.path : storagePathFromPublicUrl(c.url, BUCKET))).filter((x): x is string => !!x && x.split('/')[0] === p.user_id)
      if (catalogKept([p.updated_at, madeFrom.get(p.id)])) { for (const x of paths) excluded.add(x); catalogKeptClips += clips.length; continue }
      // Not worked on for 7 days: the list emptied first (only if the set was
      // not touched since it was read), then its files are free to go.
      const { data: full, error: readErr } = await sb.from('studio_projects').select('options').eq('id', p.id).eq('updated_at', p.updated_at).maybeSingle()
      const options = (full?.options && typeof full.options === 'object' ? full.options : null) as Record<string, unknown> | null
      const cleared = !readErr && options ? await sb.from('studio_projects').update({ options: { ...options, catalog: { clips: [], check: null, removed: { at: nowIso, n: clips.length } } } }).eq('id', p.id).eq('updated_at', p.updated_at).select('id') : null
      if (!cleared || cleared.error || !(cleared.data || []).length) { for (const x of paths) excluded.add(x); catalogKeptClips += clips.length; continue }
      catalogRemovedClips += clips.length; catalogSets++
    }
    for (const p of (recordings.data || []) as Array<{ id: string; user_id: string; updated_at: string; lines: unknown }>) {
      const path = recordingPath(p.lines, p.user_id)
      if (!path) continue
      if (catalogKept([p.updated_at, madeFrom.get(p.id)])) { excluded.add(path); recordingsKept++; continue }
      // Not worked on for 7 days: the set forgets the recording first (only if
      // it was not touched since it was read), so Make asks for it again
      // instead of failing on a file that is gone. Kept when that fails.
      const { data: full, error: readErr } = await sb.from('studio_projects').select('options').eq('id', p.id).maybeSingle()
      const options = (full?.options && typeof full.options === 'object' ? full.options : null) as Record<string, unknown> | null
      if (readErr || !options || recordingPath(options.lines, p.user_id) !== path) { excluded.add(path); recordingsKept++; continue }
      const cleared = await sb.from('studio_projects').update({ options: { ...options, lines: null } }).eq('id', p.id).eq('options->lines->>path', path).select('id')
      if (cleared.error || !(cleared.data || []).length) { excluded.add(path); recordingsKept++; continue }
      recordingsRemoved++
    }
  } catch { editTakesKnown = false }

  let sweptFiles = 0
  try {
    const { data: folders } = await admin.storage.from(BUCKET).list('', { limit: 1000 })
    for (const folder of (folders || [])) {
      // Top-level entries with an id are stray files; the user-id folders we want
      // to descend into come back with id === null.
      if (folder.id) continue
      const { data: files } = await admin.storage.from(BUCKET).list(folder.name, { limit: 1000 })
      const stale = (files || []).filter((f) => {
        if (!f.id || !f.name) return false                        // skip sub-folders
        if (!/^(burner|clip|source)-/.test(f.name)) return false  // transient inputs + orphaned clip sources (never `short-` deliverables)
        if (!editTakesKnown && f.name.startsWith('source-edit-')) return false  // the editor's videos unread: keep its takes
        const created = f.created_at ? new Date(f.created_at).getTime() : 0
        if (!created || created >= cutoffMs) return false  // still within window
        return !excluded.has(`${folder.name}/${f.name}`)
      }).map((f) => `${folder.name}/${f.name}`)
      if (stale.length) {
        const { error: rmErr } = await admin.storage.from(BUCKET).remove(stale)
        if (!rmErr) sweptFiles += stale.length
      }
    }
  } catch { /* non-fatal */ }

  // WHAT MVP SAW (lib/set-eyes): a file's look is kept 14 days, then read again if the file is used again.
  const looksSwept = await sweepLooks(sb)

  return NextResponse.json({ ok: true, scanned: rows?.length || 0, storageDeleted, cloudinaryDeleted, cleared, sweptFiles, looksSwept, footage: { keptClips: catalogKeptClips, removedClips: catalogRemovedClips, sets: catalogSets, recordingsKept, recordingsRemoved, takesSwept: editTakesKnown } })
}
