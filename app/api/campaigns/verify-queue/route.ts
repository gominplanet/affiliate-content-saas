/**
 * POST /api/campaigns/verify-queue
 *
 * Checks every campaign currently in the user's queue and deletes the ones
 * whose ASIN is no longer a product. Companion to the auto-prune that fires
 * during carousel-video searches: this one handles items the user queued
 * BEFORE the auto-prune existed, OR items that were live at queue time but
 * got delisted afterward.
 *
 * READ FROM KEEPA, NEVER FROM AMAZON'S PAGE (owner's decision 2026-12-07).
 * It used to request each product page on amazon.com and read a 404 as
 * "delisted". carouselVideoVerdict (services/amazon) now asks Keepa: only
 * Keepa saying the ASIN is not a product ('not-found') drives deletion, and
 * no answer ('fetch-failed') is left alone for the next verify call.
 *
 * Also de-queues by hitting /api/campaigns/delete internally for each
 * dead one — that path already handles cleaning up the linked
 * blog_posts row + the WP post if any.
 *
 * Returns:
 *   { probed, deleted, deletedAsins, ambiguous, errors }
 */
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createWordPressService } from '@/services/wordpress'
import { getWordPressCredentials } from '@/lib/wordpress-sites'
import { carouselVideoVerdict } from '@/services/amazon'

export const runtime = 'nodejs'
// 100 items / 10 parallel = ~10 Keepa batches, plus DB cleanup.
export const maxDuration = 120

function slugFromUrl(url: string | null): string | null {
  if (!url) return null
  try {
    const path = new URL(url).pathname.replace(/\/+$/, '')
    const seg = path.split('/').filter(Boolean).pop()
    return seg ? decodeURIComponent(seg) : null
  } catch {
    return null
  }
}

export async function POST() {
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const admin = createAdminClient()

    // Load every queued campaign. Cap at 200 to bound the verify pass —
    // anyone with >200 queued has bigger problems than dead links.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: campaigns, error: listErr } = await (admin as any)
      .from('campaigns')
      .select('id, asin, blog_post_id, wordpress_url')
      .eq('user_id', user.id)
      .limit(200)
    if (listErr) {
      return NextResponse.json({ error: `Couldn't load your queue: ${listErr.message}` }, { status: 500 })
    }
    const rows = (campaigns ?? []) as Array<{ id: string; asin: string; blog_post_id: string | null; wordpress_url: string | null }>
    if (rows.length === 0) {
      return NextResponse.json({ probed: 0, deleted: 0, deletedAsins: [], ambiguous: 0, errors: [] })
    }

    // Pre-load the user's WP credentials once so we can clean up the
    // WordPress post during deletion (mirror of /api/campaigns/delete).
    // Decrypted creds via the canonical helper — reading integrations.* raw
    // hands the proxy/Basic-Auth an encrypted blob (enc:v1:…) so every write
    // falls through to the blocked cookie-login breaker. (Same bug fixed in
    // /api/campaigns/generate 2026-06-14.)
    const wp = await getWordPressCredentials(supabase, user.id)
    const wpService = wp?.wordpress_url
      ? createWordPressService(
          wp.wordpress_url,
          wp.wordpress_username,
          wp.wordpress_app_password,
          wp.wordpress_api_token || undefined,
        )
      : null

    // Check in 10-wide chunks, to keep Keepa's token spend paced.
    const CHUNK = 10
    const deletedIds: string[] = []
    const deletedAsins: string[] = []
    let ambiguous = 0
    const errors: string[] = []
    for (let i = 0; i < rows.length; i += CHUNK) {
      const batch = rows.slice(i, i + CHUNK)
      const verdicts = await Promise.all(batch.map(r => carouselVideoVerdict(r.asin)))
      // Tag each row with its verdict, then delete the not-found ones.
      // Other verdicts (has-video / no-video / fetch-failed) are left alone:
      // no answer is never read as "delisted".
      for (let j = 0; j < batch.length; j++) {
        const row = batch[j]
        const verdict = verdicts[j]
        if (verdict === 'not-found') {
          // Best-effort WP cleanup first (mirrors /api/campaigns/delete).
          if (wpService) {
            try {
              let wpPostId: number | null = null
              if (row.blog_post_id) {
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const { data: postRow } = await (admin as any)
                  .from('blog_posts').select('wordpress_post_id')
                  .eq('id', row.blog_post_id).eq('user_id', user.id).single()
                wpPostId = postRow?.wordpress_post_id ?? null
              }
              if (!wpPostId) {
                const slug = slugFromUrl(row.wordpress_url)
                if (slug) wpPostId = await wpService.getPostIdBySlug(slug)
              }
              if (wpPostId) await wpService.deletePost(wpPostId)
            } catch (e) {
              errors.push(`${row.asin}: WP cleanup failed (${e instanceof Error ? e.message : 'unknown'}) — campaign row still deleted`)
            }
          }
          if (row.blog_post_id) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            await (admin as any).from('blog_posts').delete().eq('id', row.blog_post_id).eq('user_id', user.id)
          }
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const { error: delErr } = await (admin as any)
            .from('campaigns').delete().eq('id', row.id).eq('user_id', user.id)
          if (delErr) {
            errors.push(`${row.asin}: campaign row delete failed (${delErr.message})`)
            continue
          }
          deletedIds.push(row.id)
          deletedAsins.push(row.asin)
        } else if (verdict === 'fetch-failed') {
          ambiguous++
        }
      }
    }

    return NextResponse.json({
      probed: rows.length,
      deleted: deletedIds.length,
      deletedAsins,
      // ambiguous count tells the user "Keepa had no answer for N items,
      // click Verify again later to recheck them". Critical so users don't
      // think the button silently failed.
      ambiguous,
      errors,
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
