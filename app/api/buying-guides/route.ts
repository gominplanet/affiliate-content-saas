// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Buying Guides v1.1 — keyword/topic-centric (not category-centric).
//
// Real reviews on the platform almost never have a "category" set — they're
// authored from per-video transcripts and carry a `seo_keyword` instead (the
// long-tail buyer search phrase) plus an `affiliate_keywords` array. The
// useful signal for "what guides could this site write" is therefore
// clustering by SHARED seo_keyword tokens, not a single category column.
//
// Contract:
//   GET  /api/buying-guides
//     → { suggestions: [{topic, count}], guides: [{id,title,url,topic,created_at}] }
//     suggestions are computed by tokenizing each review's
//     `seo_keyword + title` into bigrams/trigrams and surfacing any phrase
//     that appears across ≥3 reviews.
//
//   POST /api/buying-guides body: { topic: string }
//     1. Pulls every published review's title+excerpt+seo_keyword+url+image
//     2. Haiku picks 5-7 best-fit reviews + a "Best for X" label for each
//     3. Sonnet writes the long-form "Best <topic> for <year>" round-up
//     4. Publish to WordPress (tagged buying-guide) + save as post_type='guide'
//     5. Returns { ok, postId, url, title }
//
// Images come from youtube_videos.thumbnail_url joined via video_id since
// blog_posts has no featured_image_url column.

import { storeOf } from '@/lib/store-name'
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createWordPressService } from '@/services/wordpress'
import { getWordPressCredentials } from '@/lib/wordpress-sites'
import { createAnthropicClient } from '@/lib/anthropic'
import { toUserMessage } from '@/lib/friendly-error'
import { recordAnthropicUsage } from '@/lib/ai-usage'
import { spendGate } from '@/lib/ai-spend'
import { checkGenerationLimit } from '@/lib/tier'
import { scrubAiHtml } from '@/lib/html-scrub'
import { enforceSeoBasics } from '@/lib/seo-autofix'
import { writeContentSchema } from '@/lib/content-schema'
import { fetchWithTimeout } from '@/lib/fetch-timeout'
import { getLinkStyle, resolveCloakedLink } from '@/lib/link-cloak'
import { postProductDestination, postProductAsin } from '@/lib/post-product-link'
import { isAmazonProductUrl } from '@/lib/asin'
import { injectPickBlocks, describePickCoverage, type GuidePick, type InjectionReport } from '@/lib/guide-pick-blocks'
import { scrubTitle } from '@/lib/scrub'

export const maxDuration = 300

interface ReviewRow {
  id: string
  title: string
  slug: string
  excerpt: string | null
  wordpress_url: string | null
  seo_keyword: string | null
  affiliate_keywords: string[] | null
  video_id: string
  youtube_videos: { thumbnail_url: string | null } | null
}

// ─── Topic clustering helpers ──────────────────────────────────────────────
const STOP = new Set([
  'the','a','an','and','or','for','of','to','in','on','at','vs','with','by','best',
  'review','reviews','that','this','my','our','your','from','is','are','was','were',
  'i','it','its','as','if','than','then','can','do','does','use','used','get','got',
  'has','have','had','one','two','more','most','some','any','no','not','only','just',
  'how','what','why','when','where','which','who','should','will','would','could',
  '2024','2025','2026','2027','really','very','too','really','also','worth','vs',
])
function tokens(s: string): string[] {
  return s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(t => t && !STOP.has(t) && t.length > 2)
}
function ngrams(toks: string[], n: number): string[] {
  const out: string[] = []
  for (let i = 0; i + n <= toks.length; i++) out.push(toks.slice(i, i + n).join(' '))
  return out
}

interface SuggestionItem { topic: string; count: number }

/** AI-powered topic clustering. Sends the catalogue titles to Haiku and
 *  asks it to identify natural topic clusters that group at least 3
 *  reviews each. Much better than n-gram matching when product titles
 *  are distinct (which they usually are on an affiliate review site).
 *
 *  Falls back to the n-gram suggester if the AI call fails. */
async function suggestTopicsAI(reviews: ReviewRow[], who: { userId: string; tier: string }): Promise<SuggestionItem[]> {
  if (reviews.length < 6) return suggestTopicsNgram(reviews)
  // Counted and held to the month's AI ceiling (overnight audit, 2026-12-20):
  // every visit to the page ran this read uncounted. Past the ceiling the
  // topics come from the member's own review titles instead.
  if (await spendGate(who.userId, who.tier)) return suggestTopicsNgram(reviews)

  // Compact catalogue — title only is enough for clustering
  const catalogue = reviews.slice(0, 120).map((r, i) =>
    `[${i}] ${r.title}${r.seo_keyword ? ` (${r.seo_keyword})` : ''}`
  ).join('\n')

  const prompt = `You are clustering a review-blog catalogue into TOPIC GROUPS that could each become a "Best [topic]" buying guide (never a year in a title).

Each topic group must:
- Cover at least 3 reviews from the catalogue
- Use 1-3 word topic names (e.g. "sleep masks", "kitchen knives", "air purifiers", "outdoor lighting")
- Be the kind of phrase a real buyer would type into Google (high commercial intent)
- NOT be too broad ("home", "tech") or too narrow ("Brand X specifically")

Catalogue (index → title · optional SEO keyword):
${catalogue}

Return ONLY this JSON (no prose, no markdown fence):
{"topics":[{"topic":"<1-3 word topic>","indices":[<numbers>]}]}

Rules:
- Return at most 12 topics, ranked by indices.length (largest first)
- Every index must come from the catalogue above
- A single review may belong to multiple topics
- Skip clusters with fewer than 3 indices
- NEVER use the word "honest" in any output`

  try {
    const client = createAnthropicClient()
    const msg = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 2000,
      messages: [{ role: 'user', content: prompt }],
    })
    recordAnthropicUsage(msg, { userId: who.userId, tier: who.tier, feature: 'buying_guide_topics', model: 'claude-haiku-4-5-20251001' })
    const text = (msg.content[0] as { type: string; text: string })?.text || ''
    const m = text.match(/\{[\s\S]*\}/)
    if (!m) return suggestTopicsNgram(reviews)
    const parsed = JSON.parse(m[0]) as { topics?: Array<{ topic?: string; indices?: number[] }> }
    const out: SuggestionItem[] = []
    const seen = new Set<string>()
    for (const t of parsed.topics || []) {
      const topic = (t.topic || '').trim().toLowerCase()
      const indices = (t.indices || []).filter(i => Number.isInteger(i) && i >= 0 && i < reviews.length)
      if (!topic || indices.length < 3) continue
      // De-dup near-identical topics ("sleep mask" + "sleep masks")
      const stem = topic.replace(/s$/, '')
      if (seen.has(stem)) continue
      seen.add(stem)
      out.push({ topic, count: indices.length })
      if (out.length >= 12) break
    }
    return out.length >= 3 ? out : suggestTopicsNgram(reviews)
  } catch {
    return suggestTopicsNgram(reviews)
  }
}

/** Legacy n-gram fallback — finds phrases that literally appear in 3+
 *  titles. Rarely produces good clusters on a real review site (every
 *  product title is unique) but kept as the fallback when AI is down. */
function suggestTopicsNgram(reviews: ReviewRow[]): SuggestionItem[] {
  // Dedup key is wordpress_url, NOT r.id — WP-REST-only rows have id=''
  // (no MVP blog_posts row yet), so keying by id collapses them all onto
  // a single bucket and the cluster counts come out as 1 instead of N.
  const counts = new Map<string, Set<string>>() // phrase → set of canonical URLs
  for (const r of reviews) {
    const key = r.wordpress_url || r.id
    if (!key) continue
    const text = `${r.seo_keyword || ''} ${r.title}`
    const t = tokens(text)
    const phrases = [...ngrams(t, 2), ...ngrams(t, 3)]
    for (const p of phrases) {
      if (!counts.has(p)) counts.set(p, new Set())
      counts.get(p)!.add(key)
    }
  }
  // Keep phrases that appear in ≥3 reviews. Prefer trigrams over bigrams when
  // the count matches (more specific topic). De-dup near-duplicates by string
  // containment so "best sleep mask" and "sleep mask" don't both show.
  const raw = Array.from(counts.entries())
    .filter(([, ids]) => ids.size >= 3)
    .map(([topic, ids]) => ({ topic, count: ids.size }))
    .sort((a, b) => (b.topic.split(' ').length - a.topic.split(' ').length) || (b.count - a.count))
  const kept: SuggestionItem[] = []
  for (const cand of raw) {
    const dupe = kept.some(k => k.topic.includes(cand.topic) || cand.topic.includes(k.topic))
    if (!dupe) kept.push(cand)
    if (kept.length >= 12) break
  }
  return kept.sort((a, b) => b.count - a.count)
}

// ─── Helper: pull every published review for a user ────────────────────────
//
// Primary source is the live WordPress REST API — that's the ground truth
// for "what's on this blog right now". Many users' reviews were authored
// outside MVP (legacy posts, manual WP edits, imported content) so reading
// only blog_posts misses most of the catalogue. We then enrich each WP
// row with MVP's seo_keyword + thumbnail when blog_posts has a matching
// row (matched by wordpress_url).
async function loadReviews(supabase: Awaited<ReturnType<typeof createServerClient>>, userId: string): Promise<ReviewRow[]> {
  const stripUrl = (u: string) => u.replace(/\/+$/, '').toLowerCase()
  const stripHtml = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim()
  const byUrl = new Map<string, ReviewRow>()

  // 1. Pull from MVP first to learn the WP base URL (integrations.wordpress_url).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: integ } = await supabase
    .from('integrations')
    .select('wordpress_url')
    .eq('user_id', userId)
    .maybeSingle()
  const wpBase = (integ?.wordpress_url as string | null)?.replace(/\/+$/, '') || ''

  // 2. MVP blog_posts — preserves video_id (needed for the FK on insert) +
  //    seo_keyword + youtube thumbnail. This is the enrichment source.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: mvpRows } = await (supabase as any)
    .from('blog_posts')
    .select('id, title, slug, excerpt, wordpress_url, seo_keyword, affiliate_keywords, video_id, youtube_videos(thumbnail_url)')
    .eq('user_id', userId)
    .eq('post_type', 'review')
    .not('wordpress_url', 'is', null)
    .order('published_at', { ascending: false, nullsFirst: false })
    .limit(200)
  for (const r of (mvpRows ?? []) as ReviewRow[]) {
    byUrl.set(stripUrl(r.wordpress_url!), r)
  }

  // 3. WP REST — the wider catalogue. For each WP post not already mapped
  //    to an MVP row, fabricate a ReviewRow using { title, excerpt, link }.
  //    video_id is left empty for these (used only by the POST insert path,
  //    which falls back to the top MVP-tracked pick to keep the FK valid).
  //
  //    Filter OUT posts tagged buying-guide or comparison — those are
  //    round-up content, not the source reviews we want to cluster from.
  if (wpBase) {
    try {
      // Resolve excluded tag ids up front (1 round-trip). If the tags
      // don't exist on this site, exclude params just have no effect.
      // Cache 5 min — these IDs rarely change.
      let excludeTagIds: number[] = []
      try {
        const tagRes = await fetchWithTimeout(`${wpBase}/wp-json/wp/v2/tags?slug=buying-guide,comparison&_fields=id`, {
          signal: AbortSignal.timeout(3000),
          headers: { Accept: 'application/json' },
          next: { revalidate: 300 },
        })
        if (tagRes.ok) {
          const tags = await tagRes.json() as Array<{ id: number }>
          excludeTagIds = tags.map(t => t.id).filter(Boolean)
        }
      } catch { /* non-fatal */ }
      const excludeParam = excludeTagIds.length ? `&tags_exclude=${excludeTagIds.join(',')}` : ''

      const res = await fetchWithTimeout(`${wpBase}/wp-json/wp/v2/posts?per_page=100${excludeParam}&_embed=wp:featuredmedia&_fields=link,title,excerpt,_links,_embedded`, {
        signal: AbortSignal.timeout(8000),
        headers: { Accept: 'application/json' },
        next: { revalidate: 300 },
      })
      if (res.ok) {
        const wpPosts = await res.json() as Array<{
          link: string
          title: { rendered: string }
          excerpt: { rendered: string }
          _embedded?: { 'wp:featuredmedia'?: Array<{ source_url?: string }> }
        }>
        for (const p of wpPosts) {
          if (!p.link) continue
          const key = stripUrl(p.link)
          const img = p._embedded?.['wp:featuredmedia']?.[0]?.source_url || null
          const existing = byUrl.get(key)
          if (existing) {
            // Patch image onto the MVP row if it didn't have one
            if (!existing.youtube_videos?.thumbnail_url && img) {
              existing.youtube_videos = { thumbnail_url: img }
            }
          } else {
            byUrl.set(key, {
              id: '',
              title: stripHtml(p.title?.rendered || ''),
              slug: '',
              excerpt: stripHtml(p.excerpt?.rendered || '').slice(0, 280),
              wordpress_url: p.link,
              seo_keyword: null,
              affiliate_keywords: null,
              video_id: '',
              youtube_videos: img ? { thumbnail_url: img } : null,
            })
          }
        }
      }
    } catch { /* non-fatal — fall through to MVP-only */ }
  }

  return Array.from(byUrl.values())
}

// ─── Helper: feature gate ──────────────────────────────────────────────────
//
// Buying Guides only earns its keep above a 500-post catalogue. We check
// the live WP X-WP-Total header (with Next's 5-min fetch cache) so the
// signal is the same one the sidebar uses to decide whether to surface
// the nav entry. Admin always passes.
async function isUnlocked(supabase: Awaited<ReturnType<typeof createServerClient>>, userId: string): Promise<{ unlocked: boolean; total: number; tier: string }> {
  const { data: integ } = await supabase
    .from('integrations')
    .select('wordpress_url, tier')
    .eq('user_id', userId)
    .maybeSingle()
  const tier = (integ?.tier as string | null) || 'trial'
  if (tier === 'admin') return { unlocked: true, total: Infinity, tier }
  const wpUrl = integ?.wordpress_url as string | null
  if (!wpUrl) return { unlocked: false, total: 0, tier }
  try {
    const res = await fetchWithTimeout(`${wpUrl.replace(/\/+$/, '')}/wp-json/wp/v2/posts?per_page=1&_fields=id`, {
      signal: AbortSignal.timeout(2500),
      headers: { Accept: 'application/json' },
      next: { revalidate: 300 },
    })
    if (!res.ok) return { unlocked: false, total: 0, tier }
    const total = parseInt(res.headers.get('x-wp-total') || '0', 10)
    return { unlocked: total >= 500, total, tier }
  } catch {
    return { unlocked: false, total: 0, tier }
  }
}
const UNLOCK_THRESHOLD = 500

// ─── GET ───────────────────────────────────────────────────────────────────
export async function GET() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const gate = await isUnlocked(supabase, user.id)
  if (!gate.unlocked) {
    return NextResponse.json({
      locked: true,
      threshold: UNLOCK_THRESHOLD,
      currentPostCount: gate.total,
      suggestions: [],
      guides: [],
      reviewCount: 0,
    })
  }

  const reviews = await loadReviews(supabase, user.id)
  const suggestions = await suggestTopicsAI(reviews, { userId: user.id, tier: gate.tier })

  // ── Previously generated guides ───────────────────────────────────────────
  // Two sources, deduped by URL:
  //   1. blog_posts where post_type='guide' — what MVP knows about
  //   2. WP REST posts tagged 'buying-guide' — the actual published reality
  //
  // WP REST is authoritative for "what's live on the blog" — blog_posts can
  // miss rows when the insert fails silently (NOT-NULL constraint on
  // video_id pre-migration-024, RLS edge cases, etc).
  // `rebuildable` = this guide was built from a tracked video set (manual
  // 2-10 URL mode → affiliate_keywords holds the sorted video ids), so the
  // "Rebuild" action can re-resolve links/hero/CTA in place. Catalogue guides
  // + WP-only rows can't be rebuilt that way.
  type GuideOut = { id: string; title: string; url: string | null; topic: string | null; created_at: string; rebuildable: boolean }
  const guidesByUrl = new Map<string, GuideOut>()

  const stripUrl = (u: string) => u.replace(/\/+$/, '').toLowerCase()
  const stripHtml = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim()

  // 1. blog_posts source
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: guideRows } = await (supabase as any)
    .from('blog_posts')
    .select('id, title, wordpress_url, seo_keyword, created_at, affiliate_keywords')
    .eq('user_id', user.id)
    .eq('post_type', 'guide')
    .order('created_at', { ascending: false })
    .limit(30)
  for (const g of (guideRows ?? []) as Array<{ id: string; title: string; wordpress_url: string | null; seo_keyword: string | null; created_at: string; affiliate_keywords: string[] | null }>) {
    if (!g.wordpress_url) continue
    guidesByUrl.set(stripUrl(g.wordpress_url), {
      id: g.id, title: g.title, url: g.wordpress_url, topic: g.seo_keyword, created_at: g.created_at,
      rebuildable: Array.isArray(g.affiliate_keywords) && g.affiliate_keywords.length >= 2,
    })
  }

  // 2. WP REST source — find the buying-guide tag, then pull posts with it
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: integForGuides } = await supabase
    .from('integrations').select('wordpress_url').eq('user_id', user.id).maybeSingle()
  const wpBaseForGuides = (integForGuides?.wordpress_url as string | null)?.replace(/\/+$/, '') || ''
  if (wpBaseForGuides) {
    try {
      const tagRes = await fetchWithTimeout(`${wpBaseForGuides}/wp-json/wp/v2/tags?slug=buying-guide&_fields=id`, {
        signal: AbortSignal.timeout(3000),
        headers: { Accept: 'application/json' },
        next: { revalidate: 300 },
      })
      if (tagRes.ok) {
        const tags = await tagRes.json() as Array<{ id: number }>
        const tagId = tags[0]?.id
        if (tagId) {
          const postsRes = await fetchWithTimeout(`${wpBaseForGuides}/wp-json/wp/v2/posts?tags=${tagId}&per_page=30&_fields=id,link,title,date`, {
            signal: AbortSignal.timeout(5000),
            headers: { Accept: 'application/json' },
            next: { revalidate: 60 },
          })
          if (postsRes.ok) {
            const wpGuides = await postsRes.json() as Array<{ id: number; link: string; title: { rendered: string }; date: string }>
            for (const g of wpGuides) {
              if (!g.link) continue
              const key = stripUrl(g.link)
              if (guidesByUrl.has(key)) continue // blog_posts row wins (has the seo_keyword as topic)
              guidesByUrl.set(key, {
                id: `wp-${g.id}`,
                title: stripHtml(g.title?.rendered || ''),
                url: g.link,
                topic: null,
                created_at: g.date,
                rebuildable: false, // WP-only row — no tracked video set
              })
            }
          }
        }
      }
    } catch { /* non-fatal */ }
  }

  const guides = Array.from(guidesByUrl.values())
    .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
    .slice(0, 30)

  return NextResponse.json({
    reviewCount: reviews.length,
    suggestions,
    guides,
  })
}

// ─── DELETE — remove a guide from WP + the MVP row (if any) ───────────────
//
// Two ID shapes from the GET payload:
//   - "wp-{n}"   → WP-only guide (no MVP blog_posts row). Just delete on WP.
//   - "<uuid>"   → MVP-tracked guide. Look up wordpress_post_id +
//                  wordpress_site_id, delete on WP, then delete the
//                  blog_posts row.
//
// WP deletion uses force=true via wpService.deletePost so the post skips
// trash and is gone for good.
export async function DELETE(req: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Pro/admin gate — same as POST, only owners delete their own content.
  const { data: integ } = await supabase
    .from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
  const tier = (integ?.tier as string | undefined) ?? 'trial'
  if (tier !== 'pro' && tier !== 'admin') {
    return NextResponse.json({ error: 'Pro tier required.', code: 'tier_not_allowed' }, { status: 403 })
  }

  let body: { id?: string }
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Bad request' }, { status: 400 }) }
  const id = (body.id || '').trim()
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  // Resolve WP post id + site, depending on id shape.
  let wpPostId: number | null = null
  let wpSiteId: string | null = null
  let mvpRowId: string | null = null

  if (id.startsWith('wp-')) {
    // WP-only guide. Use the default site for credentials — multi-site
    // users may have published to a non-default site; we don't have that
    // info here, so we accept the limitation and refuse if multi-site
    // (rare). The DELETE then no-ops; user can delete from wp-admin
    // directly.
    const n = parseInt(id.slice(3), 10)
    if (!isFinite(n) || n <= 0) return NextResponse.json({ error: 'bad id' }, { status: 400 })
    wpPostId = n
  } else {
    // MVP-tracked guide — look up by row id, scoped to user.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: row } = await (supabase as any)
      .from('blog_posts')
      .select('id, wordpress_post_id, wordpress_site_id, user_id, post_type')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle()
    if (!row) return NextResponse.json({ error: 'Guide not found.' }, { status: 404 })
    if (row.post_type !== 'guide') return NextResponse.json({ error: 'Not a guide row.' }, { status: 400 })
    mvpRowId = row.id as string
    wpPostId = (row.wordpress_post_id as number | null) || null
    wpSiteId = (row.wordpress_site_id as string | null) || null
  }

  // Delete on WP. Best-effort: if the WP call fails (already deleted,
  // network blip, etc.) we still continue to clean up the MVP row,
  // because leaving an orphan blog_posts row is worse than the alternative.
  if (wpPostId) {
    const wpOnly = !mvpRowId
    try {
      const site = await getWordPressCredentials(supabase, user.id, wpSiteId)
      // A guide MVP only found on WordPress was listed from the site in
      // integrations.wordpress_url, and its id is a post id THERE. Deleting it
      // on the default site, when that is another site, removed whichever post
      // has the same number (overnight audit, 2026-12-20). Nothing is deleted
      // unless the two are the same site.
      if (wpOnly) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: integ } = await (supabase as any).from('integrations').select('wordpress_url').eq('user_id', user.id).maybeSingle()
        const hostOf = (u: unknown) => { try { return new URL(String(u || '')).hostname.toLowerCase().replace(/^www\./, '') } catch { return '' } }
        const listedOn = hostOf(integ?.wordpress_url)
        if (!site || !listedOn || hostOf(site.wordpress_url) !== listedOn) {
          return NextResponse.json({ error: `MVP could not be sure which of your WordPress sites this guide is on, so nothing was deleted. Delete it in WordPress${listedOn ? ` on ${listedOn}` : ''}.` }, { status: 409 })
        }
      }
      if (site) {
        const wpService = createWordPressService(
          site.wordpress_url,
          site.wordpress_username,
          site.wordpress_app_password,
          site.wordpress_api_token || undefined,
        )
        await wpService.deletePost(wpPostId)
      }
    } catch (err) {
      // Log but don't fail — let the MVP cleanup proceed.
      console.warn('[buying-guides DELETE] WP delete failed:', err instanceof Error ? err.message : err)
      // A guide that lives only on WordPress has nothing else to clean up:
      // its failed delete is said, never a quiet success.
      if (wpOnly) return NextResponse.json({ error: `WordPress did not delete the guide (${err instanceof Error ? err.message : 'no answer'}). Try again, or delete it in WordPress.` }, { status: 502 })
    }
  }

  // Clean up the MVP row if we have one.
  if (mvpRowId) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (supabase as any).from('blog_posts').delete().eq('id', mvpRowId).eq('user_id', user.id)
  }

  return NextResponse.json({ ok: true })
}

// ─── POST — generate + publish ─────────────────────────────────────────────
export async function POST(req: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const gate = await isUnlocked(supabase, user.id)
  if (!gate.unlocked) {
    return NextResponse.json({
      error: `Buying Guides unlocks at ${UNLOCK_THRESHOLD} published posts. You currently have ${gate.total}.`,
      code: 'catalogue_too_small',
    }, { status: 403 })
  }

  // Pro/admin gate
  const { data: integ } = await supabase
    .from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
  const tier = (integ?.tier as string | undefined) ?? 'trial'
  if (tier !== 'pro' && tier !== 'admin') {
    return NextResponse.json({ error: 'Buying guides require the Pro tier.', code: 'tier_not_allowed' }, { status: 403 })
  }

  // Monthly AI-spend circuit breaker (Sonnet writer + hero image).
  const spendBlocked = await spendGate(user.id, tier)
  if (spendBlocked) return spendBlocked

  // One buying guide = one content piece against the monthly pool.
  const gen = await checkGenerationLimit(supabase, user.id)
  if (!gen.allowed) {
    return NextResponse.json({ error: gen.reason, limitReached: true, cap: 'generations', currentTier: gen.tier, upgrade: gen.upgrade }, { status: 429 })
  }

  // POST accepts three flows:
  //   1. { topic }                            → FULL AUTO: pick + write + publish
  //   2. { topic, preview: true }             → LET ME SEE step 1: run picker only, return picks
  //   3. { topic, approvedPicks: [{ wordpress_url, label }] }
  //                                           → LET ME SEE step 2: skip picker, use these,
  //                                             run writer + publish
  let body: { topic?: string; preview?: boolean; approvedPicks?: Array<{ wordpress_url?: string; label?: string }> }
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Bad request' }, { status: 400 }) }
  const topic = (body.topic || '').trim()
  if (!topic) return NextResponse.json({ error: 'topic required' }, { status: 400 })
  if (topic.length > 200) return NextResponse.json({ error: 'topic too long' }, { status: 400 })
  const previewMode = body.preview === true
  const approvedPicksInput = Array.isArray(body.approvedPicks) ? body.approvedPicks : null

  const reviews = await loadReviews(supabase, user.id)
  if (reviews.length < 3) {
    return NextResponse.json({ error: `Need at least 3 published reviews. Found ${reviews.length}.` }, { status: 400 })
  }

  // Resolve WP
  const site = await getWordPressCredentials(supabase, user.id)
  if (!site) return NextResponse.json({ error: 'No WordPress site connected.' }, { status: 400 })

  // Brand context
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: brand } = await supabase
    .from('brand_profiles')
    .select('name, author_name')
    .eq('user_id', user.id)
    .maybeSingle()
  const brandName = (brand?.name as string) || 'our reviews'
  const reviewerName = (brand?.author_name as string) || 'we'

  const client = createAnthropicClient()

  // ── 1. Haiku: pick the best 5-7 reviews for the topic + a "Best for X" label
  const catalogue = reviews.map((r, i) => `[${i}] ${r.title}${r.seo_keyword ? ` (kw: ${r.seo_keyword})` : ''}\n    ${(r.excerpt || '').slice(0, 280)}`).join('\n\n')
  const pickerPrompt = `You are selecting picks for a "Best ${topic}" buying-guide round-up. From the catalogue below, choose the 5 to 7 reviews that BEST match the topic. If fewer than 3 are a sensible match, return what you have.

Topic: "${topic}"

Catalogue (index → title → 1-line excerpt):
${catalogue}

Return ONLY this JSON (no prose, no fence):
{"picks":[{"index": <number>, "label": "<2-3 word slot, e.g. 'Best Overall', 'Best on a Budget', 'Best for Side Sleepers', 'Best Splurge', 'Best for Travel'>"}]}

Rules:
- The FIRST pick must be labelled "Best Overall".
- Labels must be DISTINCT (no two picks share the same label).
- Labels must reference real differentiating use cases when possible.
- Picks ordered best-fit first.
- If nothing in the catalogue fits the topic, return {"picks":[]}.
- NEVER use the word "honest".`

  let picks: Array<{ review: ReviewRow; label: string }> = []

  if (approvedPicksInput && approvedPicksInput.length > 0) {
    // LET ME SEE step 2 — user already approved a set of picks. Skip
    // the Haiku picker pass entirely. Resolve approved picks against
    // the catalogue by wordpress_url; reject if any pick can't be
    // matched (a review may have been deleted between preview + publish).
    const byUrl = new Map<string, ReviewRow>()
    for (const r of reviews) {
      if (r.wordpress_url) byUrl.set(r.wordpress_url.toLowerCase(), r)
    }
    const resolved: Array<{ review: ReviewRow; label: string }> = []
    for (const ap of approvedPicksInput) {
      const url = (ap.wordpress_url || '').toLowerCase().trim()
      if (!url) continue
      const r = byUrl.get(url)
      if (!r) continue
      resolved.push({ review: r, label: ((ap.label as string) || 'Best Overall').toString().slice(0, 60) })
    }
    if (resolved.length < 3) {
      return NextResponse.json({ error: 'Need at least 3 approved picks to publish.', code: 'too_few_picks' }, { status: 400 })
    }
    picks = resolved.slice(0, 7)
  } else {
    // FULL AUTO / LET ME SEE step 1 — run the Haiku picker pass.
    try {
      const pickerMsg = await client.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 800,
        messages: [{ role: 'user', content: pickerPrompt }],
      })
      recordAnthropicUsage(pickerMsg, { userId: user.id, tier, feature: 'buying_guide_picker', model: 'claude-haiku-4-5-20251001' })
      const text = (pickerMsg.content[0] as { type: string; text: string })?.text || ''
      const m = text.match(/\{[\s\S]*\}/)
      if (m) {
        const parsed = JSON.parse(m[0]) as { picks?: Array<{ index?: number; label?: string }> }
        picks = (parsed.picks || [])
          .map(p => {
            const r = typeof p.index === 'number' ? reviews[p.index] : null
            if (!r) return null
            return { review: r, label: (p.label || 'Best Overall').slice(0, 60) }
          })
          .filter(Boolean) as Array<{ review: ReviewRow; label: string }>
      }
    } catch (err) {
      console.error('[buying-guides] picker', err instanceof Error ? err.message : err)
      return NextResponse.json({ error: toUserMessage(err, 'Couldn’t pick the products just now. Please try again in a moment.') }, { status: 500 })
    }

    if (picks.length < 3) {
      return NextResponse.json({ error: `Couldn't find 3 reviews matching "${topic}". Try a broader topic or add more reviews first.` }, { status: 400 })
    }
    picks = picks.slice(0, 7)

    // LET ME SEE step 1 — return picks for user approval, skip writer + publish.
    if (previewMode) {
      return NextResponse.json({
        ok: true,
        preview: true,
        topic,
        picks: picks.map(p => ({
          wordpress_url: p.review.wordpress_url,
          title: p.review.title,
          excerpt: p.review.excerpt,
          image: p.review.youtube_videos?.thumbnail_url || null,
          label: p.label,
        })),
      })
    }
  }

  // ── 1b. What each pick's section will carry ──────────────────────────────
  //
  // A guide used to send every click to the review post: no video, no way to
  // buy. The reader who was sold by section three had to click through, hunt for
  // the button, and click again, and the impulse was gone by then.
  //
  // Both extras come from the review the pick IS: its source video, and the
  // product link already living in its body. One targeted read for the handful
  // of picked rows — `content` is the whole article, so it is never pulled for
  // the full catalogue.
  const pickIds = picks.map(p => p.review.id).filter(Boolean)
  const pickDetail = new Map<string, { content: string | null; geniuslink_code: string | null; youtubeVideoId: string | null; thumbnailUrl: string | null }>()
  if (pickIds.length) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: detailRows, error: detailErr } = await (supabase as any)
      .from('blog_posts')
      .select('id, content, geniuslink_code, youtube_videos(youtube_video_id, thumbnail_url)')
      .eq('user_id', user.id)
      .in('id', pickIds)
    if (detailErr) {
      // Not fatal: the guide still publishes, just with review links only. It is
      // logged because "every section lost its video" has one cause and this is
      // where it would be.
      console.error('[buying-guides] pick detail read failed', detailErr.message)
    }
    for (const r of (detailRows ?? []) as Array<{ id: string; content: string | null; geniuslink_code: string | null; youtube_videos: { youtube_video_id: string | null; thumbnail_url: string | null } | null }>) {
      pickDetail.set(r.id, {
        content: r.content,
        geniuslink_code: r.geniuslink_code,
        youtubeVideoId: r.youtube_videos?.youtube_video_id ?? null,
        thumbnailUrl: r.youtube_videos?.thumbnail_url ?? null,
      })
    }
  }

  // The buy link is the review's OWN product destination, re-cloaked under the
  // creator's current link style. Never the raw stored geni.us code on its own:
  // that is what put dead Geniuslink URLs on a Passport creator's posts for
  // months. postProductDestination returns a destination, resolveCloakedLink
  // makes the decision, and the style is read once for all of them.
  const guideLinkStyle = await getLinkStyle(supabase, user.id)
  const guidePicks: GuidePick[] = await Promise.all(picks.map(async (p, i) => {
    const d = p.review.id ? pickDetail.get(p.review.id) : undefined
    const name = (p.review.title || '').replace(/\s*[-–—:|]\s*review\b.*$/i, '').trim().slice(0, 60) || 'this pick'
    const destination = d
      ? postProductDestination({ content: d.content, geniuslink_code: d.geniuslink_code }, { linkStyle: guideLinkStyle.style })
      : null
    const asin = d ? postProductAsin({ content: d.content }) : null
    let buyUrl: string | null = null
    if (destination) {
      buyUrl = await resolveCloakedLink({
        supabase, userId: user.id, destination, asin, channel: 'blog',
        label: name, source: 'guide', config: guideLinkStyle,
      })
    }
    return {
      index: i + 1,
      name,
      reviewUrl: p.review.wordpress_url,
      youtubeVideoId: d?.youtubeVideoId ?? null,
      thumbnailUrl: d?.thumbnailUrl ?? p.review.youtube_videos?.thumbnail_url ?? null,
      buyUrl,
      // Amazon is asserted from the DESTINATION, not the cloaked link: a
      // Passport or geni.us URL says nothing about where it lands, and the
      // button's words are what keep the creator inside Associates policy 6(w).
      buyIsAmazon: !!asin || isAmazonProductUrl(destination),
      buyStore: destination ? storeOf(destination, asin) : null,
    }
  }))

  // ── 2. Sonnet: write the guide HTML ──────────────────────────────────────
  const year = new Date().getUTCFullYear()
  const picksContext = picks.map((p, i) => `
${i + 1}. ${p.review.title}  (Label: "${p.label}")
   URL: ${p.review.wordpress_url}
   SEO keyword: ${p.review.seo_keyword || 'n/a'}
   Excerpt: ${(p.review.excerpt || '').slice(0, 320)}
`).join('\n')

  const writerPrompt = `You are writing a "Best ${topic}" buying guide for ${brandName}. The guide is built from the ${picks.length} picks below. Every fact must come from those picks; never invent products, specs, or use cases. NEVER use the word "honest" or any variant. NEVER put a calendar year or date in the title, the meta description, or any heading (no "${year}", no "in ${year}", no "${year} Edition"). A dated title ages badly, keep it evergreen.

═══════════════════════════════════════
PICKS (#1 is "Best Overall"; keep ordering as given)
═══════════════════════════════════════
${picksContext}

═══════════════════════════════════════
OUTPUT: one block of valid WordPress block-HTML (Gutenberg comments OK). No prose before or after the HTML.
═══════════════════════════════════════

1. ANSWER-FIRST LEAD — 2-3 plain <p> sentences that come FIRST, BEFORE any <h2> or heading of any kind. Open with a direct answer to "what's the best ${topic}": name the top pick and, in one line, who the other picks suit. This is the summary an AI Overview quotes, so it must be self-contained prose (40+ words) and the very first thing in the post. NO heading above it.

2. QUICK RECAP (H2 "Quick recap" + 1-2 short first-person paragraphs)
   - Who this guide is for, one sentence
   - What ${reviewerName} actually tested to compile it
   - How many ended up worth recommending (${picks.length})

3. QUICK PICKS TABLE (HTML, one row per pick with name, label, "Read full review" link):
<table class="gr-picks" style="width:100%;border-collapse:collapse;margin:24px 0;font-size:14px;border:1px solid #e5e5e7;border-radius:6px;overflow:hidden">
  <thead><tr style="background:#fafafa">
    <th style="text-align:left;padding:10px 14px;font-weight:700;color:#86868b;text-transform:uppercase;font-size:11px;letter-spacing:.8px;border-bottom:1px solid #e5e5e7">Pick</th>
    <th style="text-align:left;padding:10px 14px;font-weight:700;color:#86868b;text-transform:uppercase;font-size:11px;letter-spacing:.8px;border-bottom:1px solid #e5e5e7">Best for</th>
    <th style="text-align:left;padding:10px 14px;font-weight:700;color:#86868b;text-transform:uppercase;font-size:11px;letter-spacing:.8px;border-bottom:1px solid #e5e5e7">Read</th>
  </tr></thead>
  <tbody>
    <tr><td style="padding:10px 14px;border-bottom:1px solid #f0f0f0;color:#1d1d1f;font-weight:600">{name}</td><td style="padding:10px 14px;border-bottom:1px solid #f0f0f0;color:#3a3a3c">{label}</td><td style="padding:10px 14px;border-bottom:1px solid #f0f0f0"><a href="{review url}" style="color:#0071e3;text-decoration:none;font-weight:600">Full review →</a></td></tr>
    {one row per pick}
  </tbody>
</table>

4. PER-PICK SECTIONS (one H2 per pick, in order):
   - H2: "{N}. {product name from title}, {label}" (e.g. "1. Step to Bed, Best Overall") — ALWAYS start the heading with the pick's number followed by a full stop
   - IMMEDIATELY after the H2, on its own line, output the exact marker <!--MVP_MEDIA_{N}--> and NOTHING else on that line. Do not write an <img>, a <figure> or an embed yourself.
   - 3-4 short FIRST-PERSON paragraphs covering: why this pick wins its slot, the specific feature that seals it, one trade-off, one quick "pick this over the others when…" scenario
   - END the pick's section with the exact marker <!--MVP_CTA_{N}--> on its own line. Do not write any button, link or call to action yourself: the buy link and the review link are inserted there afterwards.
   - Never write a URL anywhere in a pick section. Refer to the product by name and let the markers carry the links.

5. FAQ (H2 "Frequently Asked Questions" + 4-6 H3 questions):
   - Each answer 2-3 sentences, ANSWER-FIRST
   - Cover: how to choose, compatibility/returns/warranty, who shouldn't buy a ${topic} at all
   - Each question must reference something specific to ${topic} (not generic)

6. WRAP-UP (H2 "Which one should you pick?"):
   - Two short paragraphs pointing to the #1 pick + one scenario where an
     alternative wins
   - End with a soft CTA inviting readers to read the full review of their top match

VOICE / STYLE RULES:
- First person throughout. Match how ${reviewerName} writes.
- Contractions everywhere (it's, you'll, I've, can't).
- Short blunt sentences mixed with longer ones.
- ABSOLUTE BAN on em-dashes (—) and en-dashes (–). EVERYWHERE. Body,
  headings, parenthetical asides, image alts. Use a comma, a period
  (split into two sentences), or parentheses instead. If you catch
  yourself reaching for an em-dash, STOP and rewrite that sentence.
  This is the single most common AI-tell readers spot.
- Never use the word "honest" or any variant. Never use: moreover,
  furthermore, additionally, in addition, in conclusion, to summarize,
  in summary, overall, delve, tapestry, elevate, utilize, game-changer,
  revolutionary, cutting-edge, genuinely (any position), actually
  (anywhere), it's important to, it's essential to.
- Avoid AI-rhythm phrases: "the trade-off is", "plays nicely",
  "sounds like your situation", "your main focus", "narrow fix",
  "where it shines", "skip straight to", "if you're prepared to". One
  of these per article max, and only if it earns the line.
- Vary sentence openings. Don't start three paragraphs in a row with
  "The..." or "If you...".
- No invented specs, prices, or features.`

  // ── 3. Publish ───────────────────────────────────────────────────────────
  // Kick the hero image upload (P08) + tag resolve in parallel with the
  // Sonnet writer pass. The upload only needs the picks (already resolved)
  // and the WP service; the writer is independent. Saves 1-2s wall-time.
  const titleCase = topic.replace(/\b\w/g, c => c.toUpperCase())
  // No year in the title (hard rule) — it ages the post. Year stays in the slug
  // for URL uniqueness only.
  const wpTitle = scrubTitle(`Best ${titleCase}: ${picks.length} Picks We Actually Tested`)
  const slug = `best-${topic.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}-${year}`
  const wpService = createWordPressService(site.wordpress_url, site.wordpress_username, site.wordpress_app_password, site.wordpress_api_token || undefined)

  // Featured image: use the FIRST pick that has an image (WP REST
  // featuredmedia or matched MVP youtube thumbnail — already brand-
  // consistent). Best-effort: a failed upload publishes without a hero.
  const heroSrc = picks.find(p => p.review.youtube_videos?.thumbnail_url)?.review.youtube_videos?.thumbnail_url || null
  const heroPromise: Promise<number | undefined> = heroSrc
    ? wpService.uploadImageFromUrl(heroSrc, `${slug}-hero.jpg`).then(m => m?.id).catch(() => undefined)
    : Promise.resolve(undefined)
  const tagPromise: Promise<number[]> = wpService.resolveTagIds(['buying-guide']).catch(() => [] as number[])

  // Category resolution — without this, WP files the guide under the
  // default category ("Blog" / "Uncategorized") which looks unprofessional
  // on the homepage feed. We pull the user's WP categories and pick the
  // best match for the topic via a tiny Haiku call. Best-effort: a failed
  // lookup publishes uncategorized, same as before.
  const categoryPromise: Promise<number[]> = (async () => {
    try {
      const wpBase = site.wordpress_url.replace(/\/+$/, '')
      const catRes = await fetchWithTimeout(`${wpBase}/wp-json/wp/v2/categories?per_page=100&_fields=id,name,slug`, {
        signal: AbortSignal.timeout(3000),
        headers: { Accept: 'application/json' },
        next: { revalidate: 300 },
      })
      if (!catRes.ok) return []
      const cats = (await catRes.json()) as Array<{ id: number; name: string; slug: string }>
      // Filter out junk defaults — these are catch-alls, not topical.
      const candidates = cats.filter(c => !['uncategorized', 'blog', 'general'].includes(c.slug.toLowerCase()))
      if (candidates.length === 0) return []

      // Cheap Haiku pick — returns just the index of the best category.
      const catList = candidates.map((c, i) => `[${i}] ${c.name}`).join('\n')
      const pickPrompt = `Topic: "${topic}"\n\nWordPress categories on the site:\n${catList}\n\nPick the SINGLE best category for this topic. If none fits well (would be a stretch), reply with -1. Reply with ONLY the number, nothing else.`
      const pickMsg = await client.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 10,
        messages: [{ role: 'user', content: pickPrompt }],
      })
      recordAnthropicUsage(pickMsg, { userId: user.id, tier, feature: 'buying_guide_category_pick', model: 'claude-haiku-4-5-20251001' })
      const text = (pickMsg.content[0] as { type: string; text: string })?.text || ''
      const idx = parseInt(text.trim(), 10)
      if (!isFinite(idx) || idx < 0 || idx >= candidates.length) return []
      return [candidates[idx].id]
    } catch {
      return []
    }
  })()

  let html = ''
  let pickReport: InjectionReport | null = null
  try {
    const writerMsg = await client.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 8000,
      messages: [{ role: 'user', content: writerPrompt }],
    })
    recordAnthropicUsage(writerMsg, { userId: user.id, tier, feature: 'buying_guide_writer', model: 'claude-sonnet-4-6' })
    const raw = (writerMsg.content[0] as { type: string; text: string })?.text || ''
    // Two scrubs:
    //   1. Strip the ```html / ``` markdown fence Sonnet sometimes wraps
    //      the output in (otherwise renders as literal text in WP).
    //   2. Replace every em-dash with a comma — the user's hard rule
    //      that the prompt repeats but models still ignore.
    html = scrubAiHtml(raw)
    // Guarantee the mechanical SEO checks (answer-first lead + image alt) before
    // publish, so a guide never lands with a fixable SEO gap.
    html = enforceSeoBasics(html, { title: wpTitle, seoKeyword: topic })
    // Put the video, the buy link and the review link into each section. Built
    // from data and placed here rather than written by the model: a mistyped
    // affiliate URL pays someone else and looks perfectly fine on the page.
    const injected = injectPickBlocks(html, guidePicks)
    html = injected.html
    pickReport = injected.report
  } catch (err) {
    console.error('[buying-guides] writer', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: toUserMessage(err, 'Couldn’t write the guide just now. Please try again in a moment.') }, { status: 500 })
  }
  if (!html || html.length < 500) {
    return NextResponse.json({ error: 'Generation returned empty body' }, { status: 500 })
  }

  let wpPost: { id: number; link: string }
  try {
    const [featuredMedia, tagIds, categoryIds] = await Promise.all([heroPromise, tagPromise, categoryPromise])

    wpPost = await wpService.createPost({
      title: wpTitle,
      slug,
      content: html,
      excerpt: `${reviewerName} tested ${picks.length} ${topic} picks. Here's the round-up: best overall, best on a budget, best for specific use cases.`,
      status: 'publish',
      tags: tagIds,
      ...(categoryIds.length ? { categories: categoryIds } : {}),
      ...(featuredMedia ? { featured_media: featuredMedia } : {}),
      comment_status: 'closed',
      ping_status: 'closed',
    })
  } catch (err) {
    console.error('[buying-guides] wp publish', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: toUserMessage(err, 'Couldn’t publish to WordPress just now. Please check your site connection and try again.') }, { status: 500 })
  }

  // ── 4. Save row ──────────────────────────────────────────────────────────
  // The post is ALREADY LIVE on WordPress at this point. If this insert fails,
  // the guide exists on the blog and MVP has no record of it, and every later
  // action on it — Change thumbnail, Manual edit, the social buttons, Rebuild —
  // answers "Post not found" about a post the creator can see on the page.
  //
  // This used to be `const { data: saved } = await …insert(…)` with no error
  // branch, and the route returned ok either way. A whole class of orphaned
  // posts came from that one missing check.
  //
  // Two shapes of failure are worth handling rather than just reporting:
  //
  //  video_id: blog_posts.video_id is a uuid FK to youtube_videos. A guide is
  //  built from several videos, so it has no single canonical one, and null is
  //  correct (migration 024 made the column nullable; the comparison route has
  //  written null since). On a database where 024 never ran, the insert fails
  //  with a not-null violation, so that ONE case retries with a source video's
  //  id. It is a worse row (the guide reads as video-backed) but it exists.
  //
  //  wordpress_site_id: 'legacy' is a sentinel meaning "no wordpress_sites row",
  //  not a uuid, and writing it into a uuid column fails the whole insert.
  const firstSourceVideoId: string | null = picks.find(p => p.review.video_id)?.review.video_id || null

  const baseRow = {
    user_id: user.id,
    title: wpTitle,
    slug,
    content: html,
    excerpt: null,
    wordpress_post_id: wpPost.id,
    wordpress_url: wpPost.link,
    ...(site.site_id && site.site_id !== 'legacy' ? { wordpress_site_id: site.site_id } : {}),
    status: 'published',
    post_type: 'guide',
    seo_keyword: topic,
    published_at: new Date().toISOString(),
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let { data: saved, error: saveErr } = await (supabase as any)
    .from('blog_posts')
    .insert({ ...baseRow, video_id: null })
    .select('id')
    .maybeSingle()

  // 23502 = not_null_violation. Only retry for that, and only with a real id.
  if (saveErr && saveErr.code === '23502' && firstSourceVideoId) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const retry = await (supabase as any)
      .from('blog_posts')
      .insert({ ...baseRow, video_id: firstSourceVideoId })
      .select('id')
      .maybeSingle()
    saved = retry.data
    saveErr = retry.error
  }

  if (saveErr || !saved?.id) {
    // Do NOT fail the request: the guide is live and unpublishing it to keep the
    // database tidy would be the wrong trade. Report it instead, loudly enough
    // that the creator knows this post is only half-created.
    console.error('[buying-guides] blog_posts insert failed', {
      userId: user.id, wpPostId: wpPost.id, slug,
      code: saveErr?.code, message: saveErr?.message, details: saveErr?.details,
    })
  }

  await writeContentSchema(supabase, wpService, {
    userId: user.id,
    siteUrl: site.wordpress_url,
    wpPostId: wpPost.id,
    pageUrl: wpPost.link,
    title: wpTitle,
    html,
    imageUrl: heroSrc,
    pageType: 'BlogPosting',
    category: 'Buying Guides',
  })

  return NextResponse.json({
    ok: true,
    postId: saved?.id ?? null,
    // `tracked: false` is the difference between "published" and "published and
    // usable". An untracked guide is live on the blog but invisible to the rest
    // of MVP, and the UI says so rather than showing a plain success.
    tracked: !!saved?.id,
    trackingError: saved?.id ? null : (saveErr?.message ?? 'The guide published but MVP could not record it.'),
    wpPostId: wpPost.id,
    url: wpPost.link,
    title: wpTitle,
    picksUsed: picks.map(p => ({ id: p.review.id, title: p.review.title, label: p.label })),
    // What the published guide actually carries per section. A guide with five
    // sections and one buy button looks identical to a healthy one otherwise.
    sections: pickReport
      ? { withVideo: pickReport.withVideo, withBuyLink: pickReport.withBuyLink, total: pickReport.picks.length, unplaced: pickReport.unplaced }
      : null,
    sectionsSummary: pickReport ? describePickCoverage(pickReport) : null,
  })
}
