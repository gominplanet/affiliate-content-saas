/**
 * GET /api/cron/review-edits — moves the review editor's queue (lib/review-
 * edit-server moveQueue): stuck work back in line, the next video sent to the
 * video server, the next one read, old raw uploads deleted, and a finished
 * video's captions and pictures checked when the check after its make fell
 * over. Every two
 * minutes, so a batch added at night is worked through by morning.
 * Auth: Vercel cron carries `Authorization: Bearer ${CRON_SECRET}`.
 */
import { NextResponse } from 'next/server'
import { moveQueue, captionChecksDue, pictureChecksDue, editDb } from '@/lib/review-edit-server'

export const runtime = 'nodejs'
export const maxDuration = 300

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: 'CRON_SECRET not set' }, { status: 500 })
  if (request.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    // Up to three read side by side (READ_AT_ONCE), so a Video Builder set's clips are read in a few minutes.
    const done = await moveQueue(editDb(), { readBudget: 3 })
    // A video whose caption check after its make fell over is checked here (lib/caption-check), one a tick.
    const captionsChecked = await captionChecksDue(editDb(), 1).catch(() => 0)
    // The same for a video's pictures against its brief (lib/picture-rules, Labs).
    const picturesChecked = await pictureChecksDue(editDb(), 1).catch(() => 0)
    return NextResponse.json({ ok: true, ...done, captionsChecked, picturesChecked })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    // Before the table exists, say so rather than failing every two minutes.
    if (/review_edits/.test(msg) && /does not exist|schema cache/i.test(msg)) return NextResponse.json({ ok: true, skipped: 'review_edits table not made yet (migration 459)' })
    return NextResponse.json({ ok: false, error: msg }, { status: 500 })
  }
}
