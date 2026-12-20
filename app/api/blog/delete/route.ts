import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createWordPressService } from '@/services/wordpress'
import { getWordPressCredentials } from '@/lib/wordpress-sites'
import { credsForPost, checkSamePost, hostOf } from '@/lib/post-site'

export async function DELETE(request: Request) {
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const body = await request.json()
    // Accept either postId (Supabase UUID) or wpPostId (WP integer)
    const postId = body.postId as string | undefined
    const wpPostId = body.wpPostId as number | undefined

    if (!postId && !wpPostId) {
      return NextResponse.json({ error: 'postId or wpPostId required' }, { status: 400 })
    }

    // Resolve the WP post ID + which site it lives on (multi-site routing:
    // delete must hit the WP install that hosts the post, not the user's
    // current default). Pull both wordpress_post_id AND wordpress_site_id
    // when we have a Supabase UUID; the WP integer alone can't tell us
    // which site without an extra lookup.
    let resolvedWpPostId: number | null = wpPostId ?? null
    let resolvedSiteId: string | null = null
    /** Set when only a WP number came in: the blog that number belongs to. */
    let defaultSiteId: string | null = null
    /** The post's own address, when a UUID came in (lib/post-site). */
    let postUrl: string | null = null

    if (postId) {
      const { data: postRow } = await supabase
        .from('blog_posts')
        .select('wordpress_post_id, wordpress_site_id, wordpress_url')
        .eq('id', postId)
        .eq('user_id', user.id)
        .single()
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pr = postRow as any
      if (!resolvedWpPostId) resolvedWpPostId = pr?.wordpress_post_id ?? null
      resolvedSiteId = pr?.wordpress_site_id ?? null
      postUrl = pr?.wordpress_url ?? null
    } else if (wpPostId) {
      // Caller only sent a WP integer: the All posts list, which shows the
      // DEFAULT blog's posts (/api/wordpress/posts with no siteId). So the post
      // is on the default blog. It used to be looked up by number across every
      // blog, and WordPress numbers its posts per site, so two blogs share
      // them: the delete could land on the wrong blog, and every MVP row with
      // that number, on any blog, was removed.
      const def = await getWordPressCredentials(supabase, user.id, null)
      defaultSiteId = def && def.site_id !== 'legacy' ? def.site_id : null
      resolvedSiteId = defaultSiteId
    }

    // Multi-site: route the WP delete to the SAME site this post lives on.
    // resolvedSiteId null → default site (legacy posts pre-Phase-3).
    // A post MVP has on file goes to the site its own address is on
    // (lib/post-site credsForPost), never the default by accident.
    const site = postId
      ? await credsForPost(supabase, user.id, { wordpress_url: postUrl, wordpress_site_id: resolvedSiteId })
      : await getWordPressCredentials(supabase, user.id, resolvedSiteId)

    // NO SITE, NO DELETE. With the blog paused or removed from MVP, the
    // WordPress delete was skipped, the row removed and ok answered: the card
    // vanished while the post stayed live, with nothing left to retry from
    // (overnight audit, 2026-12-20). The row stays and the reason is said.
    if (!site && resolvedWpPostId) {
      const where = hostOf(postUrl)
      return NextResponse.json({ error: `The blog this post is on${where ? ` (${where})` : ''} is not connected or is paused, so MVP could not delete it there. Nothing was deleted. Reconnect that blog, or delete the post in WordPress.` }, { status: 409 })
    }

    // Delete from WordPress
    //
    // A REFUSED DELETE STOPS HERE. This was "non-fatal": WordPress said no (a
    // timeout, a WAF, an expired password), MVP deleted its own row anyway and
    // answered ok, and the card vanished while the article stayed live on the
    // blog with nothing left in MVP to retry from. A post WordPress no longer
    // has (404 / invalid id) is already gone, which is what was asked.
    if (site && resolvedWpPostId) {
      try {
        const wpService = createWordPressService(
          site.wordpress_url,
          site.wordpress_username,
          site.wordpress_app_password,
          site.wordpress_api_token || undefined,
        )
        // The number must still name THIS post on that site: two blogs share
        // post numbers. A post already gone from WordPress is what was asked.
        let gone = false
        if (postId && postUrl) {
          const same = await checkSamePost(wpService, resolvedWpPostId, postUrl)
          if (!same.ok) {
            if (/is not on that site any more/.test(same.error)) gone = true
            else return NextResponse.json({ error: same.error }, { status: 409 })
          }
        }
        if (!gone) await wpService.deletePost(resolvedWpPostId)
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        if (!/\b404\b|\b410\b|rest_post_invalid_id|rest_already_trashed|invalid post id/i.test(msg)) {
          return NextResponse.json(
            { error: `WordPress did not delete the post, so it is still live and still here. ${msg.slice(0, 160)}` },
            { status: 502 },
          )
        }
      }
    }

    // Cancel any pending social pushes queued for this post BEFORE removing the
    // row — otherwise they fire minutes later against a deleted post and show up
    // as "failed / post no longer exists" in Recent activity. Only 'pending'
    // rows are touched (a push already 'completed' stays as history).
    if (postId) {
      await supabase.from('scheduled_posts').delete()
        .eq('blog_post_id', postId).eq('user_id', user.id).eq('status', 'pending')
    }

    // Remove from Supabase if we have a UUID
    if (postId) {
      await supabase.from('blog_posts').delete().eq('id', postId).eq('user_id', user.id)
    } else if (resolvedWpPostId) {
      // Only this blog's row for that number (or a row from before blogs were
      // tracked), never another blog's post that happens to share it. Its
      // pending social pushes are cancelled first, as for a UUID delete.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let rowsQ = (supabase as any).from('blog_posts').select('id')
        .eq('wordpress_post_id', resolvedWpPostId)
        .eq('user_id', user.id)
      if (defaultSiteId) rowsQ = rowsQ.or(`wordpress_site_id.eq.${defaultSiteId},wordpress_site_id.is.null`)
      const { data: rows } = await rowsQ
      const ids = ((rows ?? []) as Array<{ id: string }>).map((r) => r.id)
      if (ids.length) {
        await supabase.from('scheduled_posts').delete()
          .in('blog_post_id', ids).eq('user_id', user.id).eq('status', 'pending')
        await supabase.from('blog_posts').delete().in('id', ids).eq('user_id', user.id)
      }
    }

    return NextResponse.json({ ok: true })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
