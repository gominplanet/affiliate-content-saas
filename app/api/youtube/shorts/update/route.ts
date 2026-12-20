/**
 * PATCH /api/youtube/shorts/update
 *
 * Edit a planned Short before (or after) rendering: adjust the trim window and
 * tweak the on-screen hook + post caption. The in-app editor (ShortsStudioModal)
 * saves through here; the next render uses the edited values.
 *
 * Body: { shortId, startSec?, endSec?, hook?, caption? }
 * Returns: { ok, short } | { error }
 */
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { rowToShort } from '@/lib/shorts-row'
import { sliceCuesToWindow } from '@/lib/shorts-captions'

export async function PATCH(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json().catch(() => ({})) as {
    shortId?: string; startSec?: number; endSec?: number; hook?: string; caption?: string
  }
  const shortId = (body.shortId || '').trim()
  if (!shortId) return NextResponse.json({ error: 'shortId is required.' }, { status: 400 })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabase as any
  const { data: short } = await sb.from('youtube_shorts')
    .select('id,start_sec,end_sec,video_id,subtitles').eq('id', shortId).eq('user_id', user.id).maybeSingle()
  if (!short) return NextResponse.json({ error: 'Clip not found.' }, { status: 404 })

  // Only write fields that were actually provided. Trim is validated together so
  // start/end can't cross; length is clamped to a sane Short window (3–180s).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const patch: Record<string, any> = { updated_at: new Date().toISOString() }

  let start = Number(short.start_sec)
  let end = Number(short.end_sec)
  if (Number.isFinite(Number(body.startSec))) start = Math.max(0, Math.round(Number(body.startSec) * 10) / 10)
  if (Number.isFinite(Number(body.endSec))) end = Math.max(0, Math.round(Number(body.endSec) * 10) / 10)
  if (body.startSec !== undefined || body.endSec !== undefined) {
    if (!(end > start)) return NextResponse.json({ error: 'End must be after start.' }, { status: 400 })
    const len = end - start
    if (len < 3) return NextResponse.json({ error: 'Clip must be at least 3 seconds.' }, { status: 400 })
    if (len > 180) return NextResponse.json({ error: 'Clip must be under 3 minutes.' }, { status: 400 })
    patch.start_sec = start
    patch.end_sec = end
    // THE CAPTIONS FOLLOW THE NEW WINDOW. Subtitles are saved clip-relative
    // for the window the planner picked, so a moved start or end burned the
    // old words at the wrong times, and a longer clip had no words on its new
    // part (overnight audit, 2026-12-20). They are cut again from the video's
    // saved transcript, the planner's own way; with no transcript saved, the
    // words already held are shifted onto the new start and the ones outside
    // the new window dropped.
    const oldStart = Number(short.start_sec)
    if (start !== oldStart || end !== Number(short.end_sec)) {
      let recut: { startSec: number; endSec: number; text: string }[] | null = null
      if (short.video_id) {
        const { data: vid } = await sb.from('youtube_videos').select('transcript_cues').eq('id', short.video_id).eq('user_id', user.id).maybeSingle()
        const raw: unknown[] = Array.isArray(vid?.transcript_cues) ? vid.transcript_cues : []
        const cues = raw.flatMap((c) => {
          const r = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>
          const cs = Number(r.start), ce = Number(r.end), text = typeof r.text === 'string' ? r.text : ''
          return Number.isFinite(cs) && Number.isFinite(ce) && ce >= cs && text.trim() ? [{ start: cs, end: ce, text }] : []
        })
        if (cues.length) recut = sliceCuesToWindow(cues, start, end).map((c) => ({ startSec: c.start, endSec: c.end, text: c.text }))
      }
      if (!recut && Array.isArray(short.subtitles)) {
        const shift = oldStart - start
        const len = end - start
        recut = (short.subtitles as { startSec?: number; endSec?: number; text?: string }[]).flatMap((w) => {
          const ws = Number(w.startSec) + shift, we = Number(w.endSec) + shift
          if (!Number.isFinite(ws) || !Number.isFinite(we) || we <= 0 || ws >= len || typeof w.text !== 'string') return []
          return [{ startSec: Math.round(Math.max(0, ws) * 10) / 10, endSec: Math.round(Math.min(len, we) * 10) / 10, text: w.text }]
        })
      }
      if (recut) patch.subtitles = recut
    }
  }
  if (typeof body.hook === 'string') patch.hook = body.hook.slice(0, 90).trim()
  if (typeof body.caption === 'string') patch.caption = body.caption.slice(0, 600).trim()

  const { data: updated, error } = await sb.from('youtube_shorts')
    .update(patch).eq('id', shortId).eq('user_id', user.id).select('*').maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ ok: true, short: updated ? rowToShort(updated) : null })
}
