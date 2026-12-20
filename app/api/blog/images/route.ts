import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createWordPressService } from '@/services/wordpress'
import { credsForPost, checkSamePost } from '@/lib/post-site'

// Uses the YouTube thumbnail as the featured image — no AI generation needed
export const maxDuration = 30

export async function POST(request: Request) {
  try {
    return await handleImages(request)
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

async function handleImages(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { postId } = await request.json()
  if (!postId) return NextResponse.json({ error: 'postId is required' }, { status: 400 })

  // ── 1. Load blog post + its video ────────────────────────────────────────
  const { data: post } = await supabase
    .from('blog_posts')
    .select('*, youtube_videos(youtube_video_id, thumbnail_url, title)')
    .eq('id', postId)
    .eq('user_id', user.id)
    .single()

  if (!post) return NextResponse.json({ error: 'Post not found' }, { status: 404 })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p = post as any
  const videoId = p.youtube_videos?.youtube_video_id as string | null
  const thumbnailUrl = p.youtube_videos?.thumbnail_url as string | null

  if (!videoId) return NextResponse.json({ error: 'No YouTube video linked to this post' }, { status: 400 })

  // ── 2. Load WordPress credentials for the SAME site this post lives on
  //       (multi-site: each post can be on a different WP install). The
  //       post row already carries wordpress_site_id from publish-time.
  // The site is the one the post's own address is on (lib/post-site), and
  // the post number is checked against that address before anything is
  // written: a saved site id can be stale, and post #1234 exists on every blog.
  const site = await credsForPost(supabase, user.id, p)
  if (!site) {
    return NextResponse.json({ error: 'The blog this post is on is not connected, so nothing was changed. Reconnect it in Setup and try again.' }, { status: 400 })
  }
  if (!p.wordpress_post_id) {
    return NextResponse.json({ error: 'This post is not on WordPress yet, so there is no featured image to set.' }, { status: 400 })
  }

  const wpService = createWordPressService(
    site.wordpress_url,
    site.wordpress_username,
    site.wordpress_app_password,
    site.wordpress_api_token || undefined,
  )
  const same = await checkSamePost(wpService, p.wordpress_post_id as number, p.wordpress_url as string | null)
  if (!same.ok) return NextResponse.json({ error: same.error }, { status: 409 })

  // ── 3. Upload YouTube thumbnail as featured image ─────────────────────────
  // Try maxresdefault first, fall back to hqdefault
  const thumbUrl = thumbnailUrl
    || `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`

  const slug = (p.slug as string || 'post').slice(0, 50)

  let heroMediaId: number | undefined
  try {
    const heroMedia = await wpService.uploadImageFromUrl(thumbUrl, `${slug}-hero.jpg`)
    heroMediaId = heroMedia.id
  } catch {
    // Try fallback thumbnail quality
    try {
      const fallback = `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`
      const heroMedia = await wpService.uploadImageFromUrl(fallback, `${slug}-hero.jpg`)
      heroMediaId = heroMedia.id
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Thumbnail upload failed'
      return NextResponse.json({ error: msg }, { status: 500 })
    }
  }

  // ── 4. Set as WordPress featured image ───────────────────────────────────
  try {
    await wpService.updatePost(p.wordpress_post_id as number, {
      featured_media: heroMediaId,
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'WordPress update failed'
    return NextResponse.json({ error: msg }, { status: 500 })
  }

  // ── 5. Update blog_posts record ───────────────────────────────────────────
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await supabase
    .from('blog_posts')
    .update({ has_images: true })
    .eq('id', postId)

  return NextResponse.json({ success: true, heroMediaId })
}
