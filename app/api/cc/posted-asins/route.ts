// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential. No copying, redistribution, reverse-engineering, or reuse. See LICENSE.
//
// GET /api/cc/posted-asins  → { ok, posted: { [ASIN]: url } }
//
// The UNIVERSAL "have I made content for this product" map, keyed by ASIN.
// Gathers published posts from every flow so the CC Campaigns "Posted" badge +
// "View post" light up no matter how the post was made:
//   A. campaigns table — CC-flow + deal posts (status='published').
//   B. blog_posts (published) → their videos' ASINs (migration 204) — the
//      regular Blog Post Generator path, which doesn't create a campaigns row.
//
// Session-authed. Reads are paged and the ASIN columns are indexed.

import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 })

    const posted: Record<string, string> = {}
    const setUrl = (asin: unknown, url: unknown) => {
      const a = String(asin || '').toUpperCase()
      if (!/^[A-Z0-9]{10}$/.test(a)) return
      if (!posted[a]) posted[a] = (typeof url === 'string' && url) ? url : ''
    }

    // Every read is paged: Supabase hands back at most 1,000 rows, so the old
    // .limit(4000) reads lost the Posted badge for a member past 1,000 posts,
    // and the video lookup sent up to 2,000 ids in one address, too long for
    // the request. A failed read is answered as a failure, never as "not
    // posted" (overnight audit, 2026-12-20).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabase as any
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    async function allRows<T>(build: () => any, max = 20_000): Promise<T[]> {
      const out: T[] = []
      for (let from = 0; from < max; from += 1000) {
        const { data, error } = await build().range(from, from + 999)
        if (error) throw new Error(error.message)
        out.push(...((data ?? []) as T[]))
        if ((data ?? []).length < 1000) break
      }
      return out
    }

    // A — campaigns table (CC + deal posts).
    const camps = await allRows<{ asin: string | null; wordpress_url: string | null }>(() => sb
      .from('campaigns')
      .select('id,asin,status,wordpress_url')
      .eq('user_id', user.id)
      .eq('status', 'published')
      .order('id', { ascending: true }))
    for (const c of camps) if (c?.wordpress_url) setUrl(c.asin, c.wordpress_url)

    // B — published blog posts → their videos' ASINs (Blog Post Generator).
    const bp = await allRows<{ video_id: string | null; wordpress_url: string | null }>(() => sb
      .from('blog_posts')
      .select('id,video_id,wordpress_url')
      .eq('user_id', user.id)
      .eq('status', 'published')
      .not('video_id', 'is', null)
      .order('id', { ascending: true }))
    const urlByVideo = new Map<string, string>()
    for (const p of bp) {
      if (p?.video_id && !urlByVideo.has(p.video_id)) urlByVideo.set(p.video_id, typeof p.wordpress_url === 'string' ? p.wordpress_url : '')
    }
    const videoIds = [...urlByVideo.keys()]
    for (let i = 0; i < videoIds.length; i += 100) {
      const { data: vids, error: vidErr } = await sb
        .from('youtube_videos')
        .select('id,asin')
        .eq('user_id', user.id)
        .in('id', videoIds.slice(i, i + 100))
        .not('asin', 'is', null)
      if (vidErr) throw new Error(vidErr.message)
      for (const v of vids ?? []) setUrl(v?.asin, urlByVideo.get(v?.id))
    }

    return NextResponse.json({ ok: true, posted })
  } catch (err) {
    return NextResponse.json({ ok: false, error: String(err) }, { status: 500 })
  }
}
