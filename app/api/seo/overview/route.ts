/**
 * GET /api/seo/overview
 *
 * The data behind the SEO hub. For every published post:
 *   - computes the on-page/AEO score (lib/seo-score, no network), and
 *   - if Google Search Console is connected: merges search performance
 *     (clicks/impressions/position) from ONE Search Analytics call, and the
 *     indexing status from URL Inspection (capped per request + cached in
 *     post_seo so we stay well under GSC's quota).
 *
 * Results are cached in post_seo; stale/missing rows are refreshed on demand.
 * Works without GSC — you still get the content score.
 *
 * MULTI-SITE: each post's wordpress_site_id determines which WP install
 * provides its sitemap + live-id reconciliation + base URL. The same GSC
 * property is queried for all sites (creators typically GSC-verify ONE
 * property covering their network; if they have separate properties we'd
 * need per-site GSC properties which is out of scope for v1).
 */
import { createAdminClient } from '@/lib/supabase/admin'
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { getValidGscToken, querySearchAnalytics, inspectUrl } from '@/lib/gsc'
import { scorePostSeo } from '@/lib/seo-score'
import { fetchSitemapSlugs } from '@/lib/sitemap'
import { createWordPressService } from '@/services/wordpress'
import { getWordPressCredentials, listSites } from '@/lib/wordpress-sites'
import { getAuthAndOwner } from '@/lib/agency-auth'
import { bareUrl, linkedAddresses, pickRelatedPosts, type LinkCandidate } from '@/lib/internal-links'

export const maxDuration = 120

const INSPECT_CAP = 25          // max URL Inspections per request (latency + quota guard)
const STALE_MS = 24 * 60 * 60 * 1000

function ymd(d: Date): string { return d.toISOString().slice(0, 10) }

// Per-site context cached during the overview call so we don't re-fetch a
// sitemap / live-id list for every post on the same site.
interface SiteContext {
  wpBase: string
  liveIds: Set<number> | null
  sitemapSlugs: Set<string>
  sitemapFound: boolean
}

export async function GET(request: Request) {
  // `?summaryOnly=1` → cheap slug→score list only (no GSC / sitemap / WP /
  // upsert). The Library "Posts" tab uses this for its score badges.
  const summaryOnly = new URL(request.url).searchParams.get('summaryOnly') === '1'
  const supabase = await createServerClient()
  // 2026-06-09 Phase 2 (VA): all resource reads (integrations, blog_posts,
  // post_seo, GSC token, WP credentials) go through ownerId so VAs see the
  // owner's SEO dashboard. user.id only used for the post_seo upsert below
  // where we keep it as ownerId too — post_seo lives on the owner's side.
  const auth = await getAuthAndOwner(supabase)
  if (auth.error) return auth.error
  const { ownerId } = auth

  // Per-user: GSC property only. WP credentials are per-site (loaded below).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: integ } = await (createAdminClient() as any)
    .from('integrations')
    .select('gsc_property')
    .eq('user_id', ownerId)
    .single()
  const property: string | null = integ?.gsc_property || null

  // Bounded read — the SEO overview UI shows the user's recent posts; we
  // cap at 300 so a 500-post user doesn't transfer 5-50MB of HTML on
  // every dashboard render (audit P01, 2026-06-04). The score for older
  // posts is already in post_seo cache and surfaces on the post-detail
  // page. Real fix: cache score_detail on post_seo + re-score on save,
  // tracked as a follow-up.
  const POSTS_OVERVIEW_CAP = 300
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: postsRaw } = await supabase
    .from('blog_posts')
    .select('id,title,slug,content,seo_keyword,post_type,wordpress_post_id,wordpress_site_id,published_at,wordpress_url')
    .eq('user_id', ownerId)
    .not('wordpress_post_id', 'is', null)
    .order('published_at', { ascending: false, nullsFirst: false })
    .limit(POSTS_OVERVIEW_CAP)
  type Post = { id: string; title: string; slug: string; content: string; seo_keyword: string | null; post_type: string | null; wordpress_post_id: number | null; wordpress_site_id: string | null; published_at: string | null; wordpress_url: string | null }
  const posts = (postsRaw as Post[] | null) ?? []

  // ── Lightweight path (Library Posts-tab badges) ──────────────────────────
  // Only needs slug→score. The score is content-derived (scorePostSeo is
  // network-free) or already cached in post_seo, so skip EVERYTHING expensive
  // below: WP sitemap + live-id reconciliation, the GSC token + Search
  // Analytics + URL-Inspection fan-out, and the post_seo upsert. Turns a ~120s
  // externally-throttled, DB-writing route into two cheap reads.
  if (summaryOnly) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: scoreRows } = await (supabase as any)
      .from('post_seo').select('post_id,score:seo_score').eq('user_id', ownerId)
    const scoreCache = new Map<string, number>(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (scoreRows ?? [])
        .filter((r: any) => typeof r?.score === 'number')
        .map((r: any) => [r.post_id as string, r.score as number]),
    )
    const summary = posts.map((p) => ({
      slug: p.slug,
      score: scoreCache.get(p.id) ?? scorePostSeo({
        title: p.title || '', contentHtml: p.content || '', siteHost: '', postType: p.post_type || 'review', seoKeyword: p.seo_keyword,
      }).score,
    }))
    return NextResponse.json({ summaryOnly: true, posts: summary })
  }

  // ── Multi-site setup: resolve every site referenced by these posts, once.
  // Build siteCache keyed by wordpress_sites.id (or LEGACY_BUCKET for nulls).
  const sites = await listSites(supabase, ownerId)
  const defaultSiteId = sites.find(s => s.isDefault)?.id ?? sites[0]?.id ?? null
  const LEGACY_BUCKET = '__legacy__'
  const referencedSiteIds = new Set<string>()
  for (const p of posts) referencedSiteIds.add(p.wordpress_site_id ?? defaultSiteId ?? LEGACY_BUCKET)

  // Perf (audit 2026-06-02): site context was built in a serial loop.
  // For 3-site Pro users that's ~2.4s of waterfall (each iteration:
  // credential lookup + getPublishedPostIds + sitemap fetch, each
  // ~800ms). The sites are independent — parallelize them.
  const siteCache = new Map<string, SiteContext | null>()
  const siteResults = await Promise.all(
    Array.from(referencedSiteIds).map(async (key): Promise<[string, SiteContext | null]> => {
      const lookupId = key === LEGACY_BUCKET ? null : key
      const creds = await getWordPressCredentials(supabase, ownerId, lookupId)
      if (!creds) return [key, null]
      const wpBase = creds.wordpress_url.replace(/\/$/, '')
      // Live IDs + sitemap can also run in parallel (independent
      // network calls).
      const [liveIds, sm] = await Promise.all([
        (async () => {
          try {
            const wpSvc = createWordPressService(
              creds.wordpress_url,
              creds.wordpress_username,
              creds.wordpress_app_password,
              creds.wordpress_api_token || undefined,
            )
            return await wpSvc.getPublishedPostIds()
          } catch { return null }
        })(),
        wpBase ? fetchSitemapSlugs(wpBase) : Promise.resolve({ slugs: new Set<string>(), found: false }),
      ])
      return [key, { wpBase, liveIds, sitemapSlugs: sm.slugs, sitemapFound: sm.found }]
    })
  )
  for (const [k, v] of siteResults) siteCache.set(k, v)

  // Per-post site context resolver — same pattern as fix-all/indexnow.
  function siteFor(p: Post): SiteContext | null {
    const key = p.wordpress_site_id ?? defaultSiteId ?? LEGACY_BUCKET
    return siteCache.get(key) ?? null
  }

  // Reconcile against the LIVE site: a post deleted/trashed in WordPress still
  // lingers in blog_posts and would score as a phantom 404 here. Drop any
  // catalog row whose WP post no longer exists ON ITS SITE. If the site's
  // REST can't be read (liveIds === null) or returns nothing usable, show
  // everything from that site — never hide real posts on a transient error.
  const livePosts = posts.filter(p => {
    const ctx = siteFor(p)
    if (!ctx) return true     // unreachable site → still surface its posts
    if (!ctx.liveIds || ctx.liveIds.size === 0) return true
    return p.wordpress_post_id != null && ctx.liveIds.has(p.wordpress_post_id)
  })

  // Existing cache (for serving stale indexing without re-inspecting).
  // Perf (audit 2026-06-02): narrowed from select('*'). The old query
  // pulled `score_detail` (JSONB blob, ~10KB per row) for the whole
  // catalog. For a 200-post user that's 2MB of JSON deserialized
  // every page load just to read 10 scalars. Cut to the actual fields
  // referenced below. score_detail isn't read by overview — only by
  // the per-post fix route.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: cacheRows } = await supabase
    .from('post_seo')
    .select('post_id,indexed_state,coverage_state,last_crawl,clicks,impressions,position,ctr,dropped_at,checked_at,score:seo_score')
    .eq('user_id', ownerId)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cache = new Map<string, any>((cacheRows ?? []).map((r: any) => [r.post_id, r]))

  // ── GSC connection + one performance call by page ────────────────────────
  let token: string | null = null
  let perfByPage: Map<string, { clicks: number; impressions: number; position: number; ctr: number }> = new Map()
  if (property) {
    token = await getValidGscToken(supabase, ownerId)
    if (token) {
      const end = new Date(); end.setDate(end.getDate() - 3)   // GSC has ~3-day lag
      const start = new Date(); start.setDate(start.getDate() - 31)
      const rows = await querySearchAnalytics(token, property, {
        startDate: ymd(start), endDate: ymd(end), dimensions: ['page'], rowLimit: 1000,
      })
      perfByPage = new Map(rows.map(r => [(r.keys?.[0] || ''), { clicks: r.clicks, impressions: r.impressions, position: r.position, ctr: r.ctr }]))
    }
  }
  const connected = !!(property && token)

  // Match a post's slug to a GSC page URL. Build a slug→page index ONCE (each
  // path segment of each GSC URL maps to that URL), then look up in O(1). The
  // old code linear-scanned all ~1000 GSC pages for every post (up to 300),
  // ~300k substring checks per load. Exact-segment matching is also cleaner than
  // the old substring test (which matched "/tv" inside "/tv-stand/").
  const pageBySlug = new Map<string, string>()
  for (const page of perfByPage.keys()) {
    const path = page.replace(/^https?:\/\/[^/]+/, '')
    for (const seg of path.split('/')) {
      if (seg && !pageBySlug.has(seg)) pageBySlug.set(seg, page)
    }
  }
  const findPageForSlug = (slug: string): string | null =>
    slug ? (pageBySlug.get(slug) ?? null) : null

  // Search Console reports one exact URL per page and WordPress may store the
  // other spelling of it, so a trailing slash must not be the reason a post's
  // clicks and impressions go missing.
  const perfKeyByNormalised = new Map<string, string>()
  for (const page of perfByPage.keys()) {
    perfKeyByNormalised.set(page.replace(/\/+$/, ''), page)
  }
  const matchPerfPage = (u: string): string | null => {
    const bare = u.replace(/\/+$/, '')
    return perfKeyByNormalised.get(bare) ?? null
  }

  const out: Record<string, unknown>[] = []
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const toUpsert: any[] = []

  // ── Phase 1: synchronous scoring + decide which rows need a fresh GSC ping
  // Build the list of work to do BEFORE we start inspecting, so we can fan
  // out the URL Inspections concurrently with a fixed concurrency cap.
  // Sequential was ~800ms/inspection × 25 = ~20s wall time. Parallel-of-5
  // brings that down to ~4s without hammering GSC.
  type Pending = {
    post: typeof livePosts[number]
    score: number
    checks: ReturnType<typeof scorePostSeo>['checks']
    url: string | null
    urlGuessed: boolean
    perf: { clicks: number; impressions: number; position: number; ctr: number } | undefined
    cached: ReturnType<typeof cache.get>
    needsInspect: boolean
    siteCtx: SiteContext | null
  }
  const pending: Pending[] = livePosts.map(p => {
    const siteCtx = siteFor(p)
    const wpBase = siteCtx?.wpBase ?? ''
    const { score, checks } = scorePostSeo({
      title: p.title || '', contentHtml: p.content || '', siteHost: wpBase, postType: p.post_type || 'review', seoKeyword: p.seo_keyword,
    })
    // The URL we ask Google about has to be the URL the post actually lives at.
    //
    // This used to prefer a page pulled out of Search Console's performance
    // report and, failing that, GUESS `${wpBase}/${slug}`. That guess is wrong
    // for most WordPress sites: the default permalink carries a trailing slash,
    // and plenty of sites prefix a category or a date. The result was circular.
    // A post only got its true URL if Google was already surfacing it, so every
    // post you actually wanted to diagnose was inspected at an address that does
    // not exist, came back "URL is unknown to Google", and was reported as not
    // indexed. Meanwhile Search Console was reporting impressions, which only
    // happen for pages that ARE indexed.
    //
    // WordPress hands back the real permalink when MVP publishes, and it is
    // stored. Use it first, and treat a guess as a guess.
    const stored = (p.wordpress_url || '').trim() || null
    const matchedPage = stored ? matchPerfPage(stored) : findPageForSlug(p.slug)
    const guessed = wpBase && p.slug ? `${wpBase}/${p.slug}` : null
    const url = stored || matchedPage || guessed
    // True when nothing but a guess was available, so the row can say that
    // rather than reporting Google's answer about a made-up address as fact.
    const urlGuessed = !stored && !matchedPage && !!guessed
    const perf = matchedPage ? perfByPage.get(matchedPage) : undefined
    const cached = cache.get(p.id)
    const stale = !cached || (Date.now() - new Date(cached.checked_at || 0).getTime()) > STALE_MS
    const needsInspect = !!(connected && token && property && url && stale)
    return { post: p, score, checks, url, urlGuessed, perf, cached, needsInspect, siteCtx }
  })

  // Apply the INSPECT_CAP — pick the first N that need inspection.
  const toInspect = pending.filter(p => p.needsInspect).slice(0, INSPECT_CAP)
  const inspectResults = new Map<string, Awaited<ReturnType<typeof inspectUrl>>>()
  if (toInspect.length && token && property) {
    const CONCURRENCY = 5
    for (let i = 0; i < toInspect.length; i += CONCURRENCY) {
      const chunk = toInspect.slice(i, i + CONCURRENCY)
      const results = await Promise.all(chunk.map(async pp => {
        const ins = await inspectUrl(token!, property!, pp.url!)
        return [pp.post.id, ins] as const
      }))
      for (const [id, ins] of results) inspectResults.set(id, ins)
    }
  }

  // Per-site sitemapComplete pre-computation — same logic as before but
  // per-site, since each post's "is it in MY sitemap" depends on its own site.
  const sitemapCompleteBySite = new Map<string, boolean>()
  for (const [key, ctx] of siteCache.entries()) {
    if (!ctx) { sitemapCompleteBySite.set(key, false); continue }
    const sitePostCount = livePosts.filter(p => (p.wordpress_site_id ?? defaultSiteId ?? LEGACY_BUCKET) === key).length
    sitemapCompleteBySite.set(key, ctx.sitemapFound && ctx.sitemapSlugs.size >= sitePostCount)
  }
  function sitemapCompleteFor(p: Post): boolean {
    const key = p.wordpress_site_id ?? defaultSiteId ?? LEGACY_BUCKET
    return sitemapCompleteBySite.get(key) ?? false
  }

  // ── Phase 2: assemble the output rows with whatever inspection data we got
  for (const pp of pending) {
    const { post: p, score, checks, url, urlGuessed, perf, cached, siteCtx } = pp
    let indexedState: string = cached?.indexed_state || 'unknown'
    let coverageState: string | null = cached?.coverage_state || null
    let lastCrawl: string | null = cached?.last_crawl || null
    const ins = inspectResults.get(p.id)
    if (ins) {
      indexedState = ins.indexed ? 'indexed' : 'not_indexed'
      coverageState = ins.coverageState
      lastCrawl = ins.lastCrawl
    }

    // Impressions settle it.
    //
    // Google cannot show a page in its results unless that page is in its index,
    // so a post with impressions in the last 28 days IS indexed. That is a
    // definition, not an inference. When URL Inspection disagrees it is
    // answering about a different address from the one being served, and
    // believing it produced the state this page was actually in: "Indexed by
    // Google: 0" printed directly above "Impressions: 490", with the creator
    // sent off to fix an indexing problem that was a measurement problem.
    const seenInSearch = (perf?.impressions ?? 0) > 0
    if (seenInSearch && indexedState !== 'indexed') {
      indexedState = 'indexed'
      coverageState = coverageState || 'Indexed, confirmed by Search Console impressions'
    }
    // A URL nobody has confirmed is not evidence of anything. Reporting "not
    // indexed" for an address MVP made up is worse than admitting we do not know
    // where the post lives.
    if (urlGuessed && indexedState === 'not_indexed' && !seenInSearch) {
      indexedState = 'unknown'
      coverageState = 'MVP does not know this post’s real address yet'
    }

    const inSitemap = !siteCtx?.sitemapFound
      ? null
      : (sitemapCompleteFor(p) ? true : siteCtx.sitemapSlugs.has((p.slug || '').toLowerCase()))

    const row = {
      postId: p.id, title: p.title, slug: p.slug, url,
      // Exposed so the SEO page can show "Rebuild from video" on each row —
      // the modal needs the live WP id to POST /api/blog/attach-video.
      wordpressPostId: p.wordpress_post_id,
      // Site identity so the UI can show "Wine Reviews" / "Tech Picks" pill
      // next to each row when the user has multi-site connected.
      wordpressSiteId: p.wordpress_site_id,
      // Whether MVP has this post's body stored locally. Legacy/imported posts
      // are live on WP but have an empty blog_posts.content — the auto-fixer
      // edits the STORED body, so without it "Fix all" can't run (the route
      // 422s). The UI uses this to steer those rows to Rebuild-from-video
      // instead of offering a fix that always fails.
      hasBody: !!(p.content && p.content.trim()),
      // The address was guessed rather than known, so every Google answer about
      // this row is about an address that may not exist.
      urlGuessed,
      score, checks,
      publishedAt: p.published_at,
      indexed: indexedState === 'indexed' ? true : indexedState === 'not_indexed' ? false : null,
      inSitemap,
      coverageState, lastCrawl,
      // When the nightly cron sees a post flip indexed → not_indexed, it stamps
      // dropped_at. Cleared (null) when the post comes back. The SEO page uses
      // this for the "recently dropped" banner + a per-row pill.
      droppedAt: (cached?.dropped_at as string | null | undefined) ?? null,
      clicks: perf?.clicks ?? cached?.clicks ?? 0,
      impressions: perf?.impressions ?? cached?.impressions ?? 0,
      position: perf?.position ?? cached?.position ?? null,
      ctr: perf?.ctr ?? cached?.ctr ?? null,
    }
    out.push(row)

    toUpsert.push({
      post_id: p.id, user_id: ownerId, url,
      indexed_state: indexedState, coverage_state: coverageState, last_crawl: lastCrawl,
      clicks: row.clicks, impressions: row.impressions, position: row.position, ctr: row.ctr,
      seo_score: score, score_detail: checks, checked_at: new Date().toISOString(),
    })
  }

  // ── Paths in: links from the creator's other posts, and social shares ─────
  // (SEO page board, 2026-10-11.) Which of your own posts link to each one,
  // counted from the stored bodies, so a post nothing points at can be named.
  // When too many bodies are missing from MVP the count would call linked posts
  // orphans, so it is reported as unknown (null) instead.
  const withBody = livePosts.filter(p => (p.content || '').trim()).length
  const linkCountable = livePosts.length > 0 && withBody / livePosts.length >= 0.6
  const idByBare = new Map<string, string>()
  const idByHostSlug = new Map<string, string>()
  for (const r of out) {
    const b = bareUrl(r.url as string | null)
    if (!b) continue
    idByBare.set(b, r.postId as string)
    const host = b.split('/')[0]
    const slug = String(r.slug || '').toLowerCase()
    if (slug) idByHostSlug.set(`${host}|${slug}`, r.postId as string)
  }
  const linkedFrom = new Map<string, Set<string>>()
  if (linkCountable) {
    for (const p of livePosts) {
      for (const addr of linkedAddresses(p.content)) {
        const segs = addr.split('/')
        const target = idByBare.get(addr) ?? idByHostSlug.get(`${segs[0]}|${segs[segs.length - 1]}`)
        if (!target || target === p.id) continue
        const set = linkedFrom.get(target) ?? new Set<string>()
        set.add(p.id)
        linkedFrom.set(target, set)
      }
    }
  }

  // Where MVP shared each post: the per-platform ids on the post, plus scheduled
  // pushes that went out. Read on its own so a column this database lacks costs
  // the share list, never the whole page.
  const sharedBy = new Map<string, Set<string>>()
  const addShare = (id: string, platform: string) => {
    const set = sharedBy.get(id) ?? new Set<string>()
    set.add(platform === 'twitter' ? 'x' : platform)
    sharedBy.set(id, set)
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: soc, error: socErr } = await (supabase as any)
      .from('blog_posts')
      .select('id,facebook_post_id,pinterest_pin_id,threads_post_id,linkedin_post_id,twitter_post_id,bluesky_post_uri,telegram_message_id')
      .eq('user_id', ownerId).not('wordpress_post_id', 'is', null)
      .order('published_at', { ascending: false, nullsFirst: false }).limit(POSTS_OVERVIEW_CAP)
    if (!socErr) {
      for (const r of (soc ?? []) as Record<string, string | null>[]) {
        if (r.facebook_post_id) addShare(r.id as string, 'facebook')
        if (r.pinterest_pin_id) addShare(r.id as string, 'pinterest')
        if (r.threads_post_id) addShare(r.id as string, 'threads')
        if (r.linkedin_post_id) addShare(r.id as string, 'linkedin')
        if (r.twitter_post_id) addShare(r.id as string, 'x')
        if (r.bluesky_post_uri) addShare(r.id as string, 'bluesky')
        if (r.telegram_message_id) addShare(r.id as string, 'telegram')
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: sched } = await (supabase as any)
      .from('scheduled_posts').select('blog_post_id,platform')
      .eq('user_id', ownerId).eq('status', 'completed').limit(5000)
    for (const r of (sched ?? []) as { blog_post_id: string; platform: string }[]) addShare(r.blog_post_id, r.platform)
  } catch { /* shares stay unknown; the board says "not shared from MVP" only from what it read */ }

  // Posts Google already shows that could link to the ones that need a path in.
  // Topical match (lib/internal-links), strongest first, never a post that
  // already links there.
  const indexedSources: (LinkCandidate & { postId: string })[] = out
    .filter(r => r.indexed === true && r.url)
    .sort((a, b) => (b.impressions as number) - (a.impressions as number))
    .slice(0, 150)
    .map(r => {
      const p = livePosts.find(x => x.id === r.postId)
      return {
        postId: r.postId as string,
        title: String(r.title || ''),
        url: String(r.url),
        keyword: p?.seo_keyword ?? null,
        contentSnippet: String(p?.content || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 800),
        postType: p?.post_type ?? null,
      }
    })
  const needsPath = (r: Record<string, unknown>) => {
    const pos = (r.position as number | null) ?? 0
    return r.indexed !== true || (r.impressions as number) < 30 || (pos >= 8 && pos <= 20)
  }
  let sourcesBudget = 150
  for (const r of out) {
    const id = r.postId as string
    r.linkedFrom = linkCountable ? [...(linkedFrom.get(id) ?? [])] : null
    r.shared = [...(sharedBy.get(id) ?? [])]
    r.linkSources = []
    if (!needsPath(r) || sourcesBudget <= 0 || indexedSources.length === 0) continue
    sourcesBudget--
    const already = linkedFrom.get(id) ?? new Set<string>()
    const p = livePosts.find(x => x.id === id)
    const pool = indexedSources.filter(c => c.postId !== id && !already.has(c.postId) && (livePosts.find(x => x.id === c.postId)?.wordpress_site_id ?? null) === (p?.wordpress_site_id ?? null))
    const picked = pickRelatedPosts({
      title: String(r.title || ''),
      keyword: p?.seo_keyword ?? null,
      contentSnippet: String(p?.content || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 800),
      postType: p?.post_type ?? null,
    }, pool, 3, 2) as (LinkCandidate & { postId: string })[]
    r.linkSources = picked.map(c => ({ postId: c.postId, title: c.title }))
  }

  // Persist the snapshot (best-effort; never block the response).
  if (toUpsert.length) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    try { await supabase.from('post_seo').upsert(toUpsert, { onConflict: 'post_id' }) } catch { /* non-fatal */ }
  }

  const total = out.length
  const avgScore = total ? Math.round(out.reduce((s, r) => s + (r.score as number), 0) / total) : 0
  // "Recently dropped" = posts whose dropped_at landed in the last 7 days. The
  // SEO page surfaces this count as an alert banner so unexpected de-indexings
  // are visible without digging through every row.
  const DROP_WINDOW_MS = 7 * 24 * 60 * 60 * 1000
  const now = Date.now()
  const recentlyDropped = out.filter(r => {
    const d = r.droppedAt as string | null
    if (!d) return false
    const t = new Date(d).getTime()
    return Number.isFinite(t) && (now - t) < DROP_WINDOW_MS && r.indexed === false
  }).length
  // sitemapFound is true if ANY of the user's sites has a readable sitemap.
  // (The per-row inSitemap is still per-site accurate; this is the global
  // UI flag for the "couldn't read your sitemap" banner.)
  const anySitemapFound = Array.from(siteCache.values()).some(c => c?.sitemapFound === true)

  // Count posts whose featured thumbnail failed to upload (migration 177) so the
  // SEO page can show a "N posts missing thumbnails · Re-attach" banner. Cheap
  // partial-index count; drift-safe (0 if the column isn't applied yet).
  let thumbnailBlocked = 0
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { count } = await (supabase as any)
      .from('blog_posts')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', ownerId)
      .eq('thumbnail_blocked', true)
    thumbnailBlocked = count || 0
  } catch { /* column may not exist yet */ }

  // Why aren't they indexed? Bucket the not-indexed posts by Google's own
  // coverage_state (from URL Inspection) so the page can mirror GSC's "Why pages
  // aren't indexed" breakdown — the user sees which pile is fixable (404 →
  // redirect) vs benign (noindex archives) vs waiting (discovered/crawled).
  const REASON_META: Record<string, { label: string; fixable: 'urgent' | 'redirect' | 'benign' | 'wait' | 'other' }> = {
    'not found (404)':                     { label: 'Not found (404)',            fixable: 'redirect' },
    'soft 404':                            { label: 'Soft 404',                   fixable: 'redirect' },
    'page with redirect':                  { label: 'Page with redirect',         fixable: 'other' },
    'redirect error':                      { label: 'Redirect error',             fixable: 'other' },
    // A POST with noindex is never harmless: only archive pages are noindexed on
    // purpose (the plugin), and archives are not in this list. (2026-10-11)
    "excluded by 'noindex' tag":           { label: 'Post set to noindex',        fixable: 'urgent' },
    'blocked by robots.txt':               { label: 'Blocked by robots.txt',      fixable: 'other' },
    'alternate page with proper canonical tag': { label: 'Alternate w/ canonical', fixable: 'benign' },
    'duplicate without user-selected canonical': { label: 'Duplicate, no canonical', fixable: 'other' },
    'discovered - currently not indexed':  { label: 'Discovered, not indexed',    fixable: 'wait' },
    'crawled - currently not indexed':     { label: 'Crawled, not indexed',       fixable: 'wait' },
  }
  const reasonCounts = new Map<string, number>()
  for (const r of out) {
    if (r.indexed !== false) continue
    const raw = String(r.coverageState || '').trim().toLowerCase()
    const key = raw || 'unknown'
    reasonCounts.set(key, (reasonCounts.get(key) || 0) + 1)
  }
  const reasons = Array.from(reasonCounts.entries())
    .map(([key, count]) => ({
      reason: REASON_META[key]?.label || (key === 'unknown' ? 'Not yet checked' : key.replace(/\b\w/g, c => c.toUpperCase())),
      fixable: REASON_META[key]?.fixable || 'other',
      count,
    }))
    .sort((a, b) => b.count - a.count)

  const summary = {
    total,
    avgScore,
    indexed: out.filter(r => r.indexed === true).length,
    notIndexed: out.filter(r => r.indexed === false).length,
    unknown: out.filter(r => r.indexed === null).length,
    notInSitemap: out.filter(r => r.inSitemap === false).length,
    // Posts whose address MVP had to guess because WordPress never handed one
    // back. Every Google answer about these is an answer about a URL that may
    // not exist, which is what made the whole indexing panel wrong. Counted so
    // the page can offer the one action that fixes it rather than another ping.
    urlGuessed: out.filter(r => r.urlGuessed === true).length,
    recentlyDropped,
    thumbnailBlocked,
    sitemapFound: anySitemapFound,
    reasons,
    totalClicks: out.reduce((s, r) => s + (r.clicks as number), 0),
    totalImpressions: out.reduce((s, r) => s + (r.impressions as number), 0),
    /** False when too few post bodies are stored in MVP to count links honestly. */
    linksCounted: linkCountable,
  }

  // Expose the connected sites so the SEO page can render a per-site filter.
  const exposedSites = sites.map(s => ({ id: s.id, label: s.label, isDefault: s.isDefault }))
  return NextResponse.json({ connected, property, summary, posts: out, sites: exposedSites })
}
