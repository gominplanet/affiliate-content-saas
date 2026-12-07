// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE REVIEW EDITOR'S FINISHED VIDEOS, 30 DAYS ON (lib/burn-retention
// isBurnedVideo: <user>/edit-<time>-wide|vertical.mp4). The card has always
// said "MVP keeps its copy until <date>, 30 days after it was made", but the
// daily clean-up (app/api/cron/purge-burned-videos) listed only burned-*
// files, so these were never removed. Now they are, by these rules:
//
//   - a Video Builder video or clip (studio_brand_id) is never touched here:
//     lib/edited-videos and sweepBuilderVideos keep those by their own rules;
//   - a file a Drop item sent or changed in the last 14 days is kept;
//   - anything a post still to go out points at is kept (the cron's keep set);
//   - otherwise it goes, and its video says so (info.outputsRemovedAt), so
//     the card says the copy was removed instead of showing a broken player.
//
// Pure, so it is tested (scripts/test-video-review-fixes.ts).

import { pathsIn } from '@/lib/burn-retention'

/** A Drop item sent or changed this recently still needs its file. */
export const DROP_RECENT_DAYS = 14
const DAY_MS = 86_400_000

/** A review_edits row, the parts these rules read. */
export interface EditOwner { id: string; studio_brand_id: string | null; outputs: Record<string, { url: string }> | null; info: Record<string, unknown> | null; note?: string | null }
/** A drop_items row pointing at a file. */
export interface DropHold { source_url: string | null; updated_at: string | null }

/** A Review Editor output, by its file name. Pure. */
export const isEditOutput = (path: string) => /^edit-/.test(String(path || '').split('/').pop() || '')

/** Of the edit-* paths already past 30 days and wanted by no post still to go
 *  out, the ones that go now, how many are kept, and the videos to mark. Pure. */
export function editFilesToGo(paths: string[], owners: EditOwner[], drops: DropHold[], now = Date.now()): { go: string[]; kept: number; mark: EditOwner[] } {
  const ownerOf = new Map<string, EditOwner>()
  for (const o of owners) for (const out of Object.values(o.outputs || {})) for (const p of pathsIn([out?.url ?? ''])) ownerOf.set(p, o)
  const recent = new Set<string>()
  for (const d of drops) {
    const at = Date.parse(String(d.updated_at || ''))
    if (Number.isFinite(at) && now - at < DROP_RECENT_DAYS * DAY_MS) for (const p of pathsIn([d.source_url ?? ''])) recent.add(p)
  }
  const go: string[] = []
  const mark = new Map<string, EditOwner>()
  let kept = 0
  for (const p of paths) {
    const o = ownerOf.get(p)
    if ((o && o.studio_brand_id) || recent.has(p)) { kept++; continue }
    go.push(p)
    if (o) mark.set(o.id, o)
  }
  return { go, kept, mark: [...mark.values()] }
}

/** When MVP removed this video's copy, if it was after the video was last
 *  made (a video made again has a new copy), else null. Pure. */
export function outputsRemovedAt(info: { outputsRemovedAt?: unknown } | null | undefined, madeAt: string | null | undefined): string | null {
  const at = typeof info?.outputsRemovedAt === 'string' ? info.outputsRemovedAt : null
  if (!at || !Number.isFinite(Date.parse(at))) return null
  const made = Date.parse(String(madeAt || ''))
  return Number.isFinite(made) && made > Date.parse(at) ? null : at
}

/** The line a video's note ends with once its copy is removed, so every card
 *  that shows the note (Review Editor, Dead Space, a TRYBE batch) says it. Pure. */
export function removedNote(note: string | null | undefined, at: string): string {
  const day = new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const line = `MVP removed its copy of this video on ${day}, 30 days after it was made, to save space.`
  const was = String(note || '').trim()
  return (was.includes('MVP removed its copy') ? line : `${was ? `${was} ` : ''}${line}`).slice(0, 2000)
}
