// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// GET /api/cron/purge-burned-videos — daily. Deletes overlay-burned videos 30
// days after they were made, keeping any that a post still to go out points
// at (lib/burn-retention; Seb, 2026-10-28). Says what it deleted, what it kept
// and why, and deletes nothing at all when it cannot read every queue: a
// video a scheduled post needs is never deleted on a guess.
//
// Auth: Vercel cron carries `Authorization: Bearer ${CRON_SECRET}`.

import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { BURN_BUCKET, STILL_TO_POST, burnsToDelete, pathsIn, type StoredFile } from '@/lib/burn-retention'
import { editFilesToGo, isEditOutput, removedNote, type EditOwner, type DropHold } from '@/lib/review-edit-retention'

export const runtime = 'nodejs'
export const maxDuration = 300

const PAGE = 1000
const MAX_FOLDERS = 20_000

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = any

/** Addresses per query, so a long list never outgrows the request. */
const URL_CHUNK = 40

/** The Drop items of one creator pointing at any of these addresses, read a
 *  few at a time; an error when any part could not be read. */
async function dropsPointingAt(sb: Sb, userId: string, urls: string[]): Promise<{ data: Array<{ source_url: string | null; updated_at: string | null }>; error: { message: string } | null }> {
  const data: Array<{ source_url: string | null; updated_at: string | null }> = []
  for (let i = 0; i < urls.length; i += URL_CHUNK) {
    const r = await sb.from('drop_items').select('source_url,updated_at').eq('user_id', userId).in('source_url', urls.slice(i, i + URL_CHUNK))
    if (r.error) return { data: [], error: r.error }
    data.push(...(r.data ?? []))
  }
  return { data, error: null }
}

/** A table this database does not have holds nothing to keep. */
const missingTable = (m: string | undefined) => /does not exist|could not find the table|schema cache|PGRST205|42P01/i.test(String(m || ''))

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: 'CRON_SECRET not set' }, { status: 500 })
  if (request.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const sb = createAdminClient() as Sb
  const started = Date.now()

  // 1. Everything still to go out, and the burned videos it points at.
  const keep = new Set<string>()
  for (const q of STILL_TO_POST) {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await sb.from(q.table).select('*').in(q.column, q.states).range(from, from + PAGE - 1)
      if (error) {
        if (missingTable(error.message)) break
        return NextResponse.json({ ok: false, deleted: 0, error: `Could not read ${q.table} (${error.message}), so nothing was deleted.` }, { status: 500 })
      }
      for (const p of pathsIn(data ?? [])) keep.add(p)
      if (!data || data.length < PAGE) break
    }
  }

  // 2. Each creator's folder: the burned videos past the window and not kept.
  let deleted = 0, kept = 0, failed = 0, folders = 0
  // The Review Editor's finished videos (lib/review-edit-retention): removed, kept by its rules, and the videos marked.
  let editsDeleted = 0, editsKept = 0, editsMarked = 0
  const deletedUrls: string[] = []
  const base = sb.storage.from(BURN_BUCKET)
  for (let off = 0; off < MAX_FOLDERS; off += PAGE) {
    const { data: top, error } = await base.list('', { limit: PAGE, offset: off })
    if (error) return NextResponse.json({ ok: false, deleted, error: `Could not list storage (${error.message}).` }, { status: 500 })
    for (const f of (top ?? []) as StoredFile[]) {
      if (f.id) continue // a file at the top, not a creator's folder
      if (Date.now() - started > 240_000) break
      folders++
      const files: StoredFile[] = []
      // Listing is by the start of the name: the burned videos, then the
      // Review Editor's videos (edit-*), which isBurnedVideo has always
      // counted but a burned- listing never found.
      for (const search of ['burned-', 'edit-']) {
        for (let o = 0; ; o += PAGE) {
          const { data: page, error: e } = await base.list(f.name, { limit: PAGE, offset: o, search })
          if (e) { failed++; break }
          files.push(...((page ?? []) as StoredFile[]))
          if (!page || page.length < PAGE) break
        }
      }
      kept += files.filter((x) => keep.has(`${f.name}/${x.name}`)).length
      let gone = burnsToDelete(f.name, files, keep)
      // A Review Editor video goes only by its own rules, and its card is told.
      const editPaths = gone.filter(isEditOutput)
      let mark: EditOwner[] = []
      if (editPaths.length) {
        const urls = editPaths.map((p) => base.getPublicUrl(p)?.data?.publicUrl ?? '').filter(Boolean)
        const [owners, drops] = await Promise.all([
          // EVERY CARD, PAGED. The server hands back 1,000 rows a read, so
          // .limit(5000) stopped at 1,000 and a kept brand video whose card
          // was past that was deleted as if no card held it (overnight audit,
          // 2026-12-20). Past 20,000 cards it reads as a failed read: nothing
          // of this creator's Review Editor goes this run.
          (async () => {
            const all: unknown[] = []
            for (let from = 0; ; from += 1000) {
              const r = await sb.from('review_edits').select('id,studio_brand_id,outputs,info,note').eq('user_id', f.name).not('outputs', 'is', null).order('id').range(from, from + 999)
              if (r.error) return { data: null, error: r.error }
              const got = (r.data ?? []) as unknown[]
              all.push(...got)
              if (got.length < 1000) return { data: all, error: null }
              if (all.length >= 20000) return { data: null, error: new Error('more than 20,000 Review Editor cards') }
            }
          })(),
          dropsPointingAt(sb, f.name, urls),
        ])
        if (owners.error || drops.error) {
          // Never on a guess: none of this creator's Review Editor videos goes this run.
          gone = gone.filter((p) => !isEditOutput(p)); editsKept += editPaths.length
        } else {
          const pick = editFilesToGo(editPaths, (owners.data ?? []) as EditOwner[], (drops.data ?? []) as DropHold[])
          const ok = new Set(pick.go)
          gone = gone.filter((p) => !isEditOutput(p) || ok.has(p))
          editsKept += pick.kept
          mark = pick.mark
        }
      }
      const removedHere = new Set<string>()
      for (let i = 0; i < gone.length; i += 100) {
        const chunk = gone.slice(i, i + 100)
        const { error: rmErr } = await base.remove(chunk)
        if (rmErr) { failed += chunk.length; continue }
        deleted += chunk.length
        for (const p of chunk) { removedHere.add(p); deletedUrls.push(base.getPublicUrl(p)?.data?.publicUrl ?? ''); if (isEditOutput(p)) editsDeleted++ }
      }
      // Each video whose copy is gone says so (info.outputsRemovedAt), so its
      // card reads "removed", never a player that cannot play.
      const at = new Date().toISOString()
      for (const r of mark) {
        const paths = Object.values(r.outputs || {}).flatMap((o) => [...pathsIn([o?.url ?? ''])])
        if (!paths.some((p) => removedHere.has(p))) continue
        const { error: mErr } = await sb.from('review_edits').update({ info: { ...(r.info || {}), outputsRemovedAt: at }, note: removedNote(r.note, at) }).eq('id', r.id)
        if (!mErr) editsMarked++
      }
      // A Drop item that held one says the file was removed (drop_items.file_removed_at, as lib/storage-retention does).
      const editUrls = [...removedHere].filter(isEditOutput).map((p) => base.getPublicUrl(p)?.data?.publicUrl ?? '').filter(Boolean)
      if (editUrls.length) {
        for (let i = 0; i < editUrls.length; i += URL_CHUNK) {
          const part = editUrls.slice(i, i + URL_CHUNK)
          const up = await sb.from('drop_items').update({ source_url: null, file_removed_at: at, updated_at: at }).eq('user_id', f.name).in('source_url', part)
          if (up.error && /file_removed_at/.test(up.error.message)) await sb.from('drop_items').update({ source_url: null, updated_at: at }).eq('user_id', f.name).in('source_url', part)
        }
      }
    }
    if (!top || top.length < PAGE || Date.now() - started > 240_000) break
  }

  // 3. Nothing points at a deleted video any more: a burn job that made one
  //    keeps its history, without a link to a file that is gone.
  for (let i = 0; i < deletedUrls.length; i += 200) {
    const urls = deletedUrls.slice(i, i + 200).filter(Boolean)
    if (urls.length) await sb.from('ig_burn_jobs').update({ result_url: null }).in('result_url', urls)
  }

  return NextResponse.json({ ok: true, deleted, keptForSchedules: kept, failed, folders, reviewEditor: { deleted: editsDeleted, kept: editsKept, marked: editsMarked }, seconds: Math.round((Date.now() - started) / 1000) })
}
