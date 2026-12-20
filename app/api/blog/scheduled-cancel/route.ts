/**
 * POST /api/blog/scheduled-cancel
 *
 * Marks a pending scheduled post as cancelled so the cron worker skips
 * it. No-op (with 409) if the row has already moved past pending.
 *
 * Body: { id: string }
 */
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { getPublishContext } from '@/lib/agency-publish'

export async function POST(request: Request) {
  try {
    // A Virtual Assistant publishes through the owner's accounts (lib/agency-publish).
    const pub = await getPublishContext(await createServerClient())
    if ('error' in pub) return pub.error
    const { supabase, user } = pub

    const { id } = await request.json() as { id?: string }
    if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

    // Only allow cancelling rows that are still pending — once they
    // move to processing/completed/failed/cancelled it's a no-op.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await supabase
      .from('scheduled_posts')
      .update({ status: 'cancelled', updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', user.id)
      .eq('status', 'pending')
      .select('id, blog_post_id, platform')
      .maybeSingle()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!data) {
      return NextResponse.json({ error: 'Already published or cancelled, so there is nothing to cancel.' }, { status: 409 })
    }

    // Cascade — cancelling a kind='blog_publish' parent row also cancels
    // every still-pending social child queued behind it. ON DELETE
    // CASCADE on parent_id would handle a hard delete, but we keep
    // the parent row for audit (it just changes status to 'cancelled'),
    // so the cascade has to be an explicit UPDATE. Best-effort —
    // failure here doesn't undo the parent cancel.
    let cascadedChildCount = 0
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: children, error: childErr } = await (supabase as any)
        .from('scheduled_posts')
        .update({ status: 'cancelled', updated_at: new Date().toISOString() })
        .eq('parent_id', id)
        .eq('user_id', user.id)
        .eq('status', 'pending')
        .select('id')
      // supabase-js answers errors, it does not throw them: a failed cascade
      // said "cancelled" while the social posts behind it still went out
      // (overnight audit, 2026-12-20). Only a missing parent_id column (pre
      // migration 103) is passed over, as before.
      if (childErr && !/parent_id/.test(String(childErr.message || ''))) {
        return NextResponse.json({ error: `The publish was cancelled, but the social posts queued behind it were not (${childErr.message}), so they can still go out. Try again.` }, { status: 500 })
      }
      cascadedChildCount = (children ?? []).length
    } catch (e) {
      // Pre-migration-103 databases don't have a parent_id column —
      // swallow the column-doesn't-exist error so the route still works
      // for rows scheduled before the migration ran. Drop the try/catch
      // once the migration has landed everywhere.
      console.warn('[scheduled-cancel] cascade skipped:', e instanceof Error ? e.message : String(e))
    }

    // A CANCELLED PUBLISH ROW MUST STOP THE PUBLISH. The missed-schedule sweep
    // (lib/missed-schedule-heal) publishes any draft-flip draft whose
    // scheduled_for has passed, row or no row, so a cancel that left the
    // post's time in place still let it go live half an hour later
    // (support, 2026-11-21). Clear it, and say so if that fails.
    const row = data as { blog_post_id?: string | null; platform?: string | null }
    if (row.platform == null && row.blog_post_id) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: clearErr } = await (supabase as any).from('blog_posts').update({ scheduled_for: null }).eq('id', row.blog_post_id).eq('user_id', user.id)
      if (clearErr) return NextResponse.json({ error: `The publish was cancelled, but the post's time was not cleared (${clearErr.message}), so it can still publish. Try again.` }, { status: 500 })
    }

    return NextResponse.json({ ok: true, cascadedChildCount })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
