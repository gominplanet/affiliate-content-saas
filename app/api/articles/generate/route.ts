// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Articles v1 (ADMIN-ONLY) — informational long-form article generator.
//
// Unlike Buying Guides (product round-ups sourced from the review catalogue),
// Articles writes pure INFORMATIONAL content: a topic + options in, a
// researched, opinionated full article out (history, facts, stats, a data
// table + inline SVG chart, FAQ). Think a healthy-food blogger who wants
// supporting diet/nutrition articles alongside their product reviews.
//
// Gated to the admin/owner while we test. Mirrors the buying-guides route
// scaffolding: auth → admin gate → spendGate → Sonnet WITH web_search →
// scrubAiHtml → (optional) WordPress publish + blog_posts row (post_type
// 'article').
//
// NOTE (v1 scope): no hero-image generation here. Image generation is a
// deliberate fast-follow, not part of v1.
//
// POST /api/articles/generate
//   body: { topic, angle?, sections[], tone?, length?, keywords?, notes?, publish? }
//   publish falsy → { ok, title, html }              (preview only, no WP write)
//   publish true  → { ok, title, html, url, postId } (published to WordPress)

import { stripTitleYear } from '@/lib/title-year'
import { shortSlug } from '@/lib/short-slug'
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createWordPressService } from '@/services/wordpress'
import { getWordPressCredentials } from '@/lib/wordpress-sites'
import { createAnthropicClient } from '@/lib/anthropic'
import { toUserMessage } from '@/lib/friendly-error'
import { earlierPostSource } from '@/lib/earlier-work'
import { recordAnthropicUsage, recordUsage } from '@/lib/ai-usage'
import { spendGate } from '@/lib/ai-spend'
import { checkArticlesUsage, normalizeTier, TIERS } from '@/lib/tier'
import { scrubAiHtml } from '@/lib/html-scrub'
import { learnProfileToPrompt } from '@/lib/learn'
import { buildLearnedVoiceBlock } from '@/lib/voice-fingerprint'
import { repetitionGuardBlock } from '@/lib/repetition-guard'
import { scorePostSeo } from '@/lib/seo-score'
import { enforceSeoBasics } from '@/lib/seo-autofix'
import { writeContentSchema } from '@/lib/content-schema'
import { pickRelatedPosts, type LinkCandidate } from '@/lib/internal-links'
import { fal } from '@fal-ai/client'
import { NO_BRAND_IMAGE_CLAUSE } from '@/lib/image-guard'
import { composeWithGptImage, composeWithNanoBanana, rehostToFal, rehostFacePhotos, GPT_IMAGE_COMPOSE_COST_MODEL, NANO_BANANA_COST_MODEL } from '@/lib/thumbnail-generators'
import { pickBodyImageOffsets, insertImagesAtOffsets } from '@/lib/blog-body-images'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Best-effort per-user preview cooldown. A preview runs a coverage search + a
// Sonnet writer + a hero image (~$0.20) and does NOT count against the monthly
// article cap, so a double-click or an impatient re-click shouldn't each pay.
// In-memory (per warm instance), so it catches the common rapid-repeat case
// without new infrastructure; the monthly spendGate is the real ceiling.
const PREVIEW_COOLDOWN_MS = 8000
const lastPreviewAt = new Map<string, number>()

// Temporary/generated image hosts whose URLs expire — the in-article images
// come from these and must be re-hosted to WordPress media on publish.
const TEMP_IMG_HOST = /https?:\/\/[^"']*(fal\.(media|ai|run)|\.fal\.|oaidalle|openai|replicate\.delivery|blob\.core\.windows)/i

/**
 * Re-host in-body generated images (the opt-in in-article images) to WordPress
 * media so they survive their temporary source URL expiring. The in-body hero
 * reuses the featured image's WP url (no second upload); every other generated
 * <img src> is uploaded once and its src rewritten. Leaves stable URLs (e.g. the
 * related-reading YouTube thumbnails) untouched. Best-effort per image — a failed
 * upload keeps the (maybe-expiring) source rather than dropping the image.
 */
async function rehostArticleBodyImages(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  wpService: any, html: string, slug: string, heroUrl: string | null, heroWpUrl: string | null,
): Promise<string> {
  let out = html
  if (heroUrl && heroWpUrl) out = out.split(heroUrl).join(heroWpUrl) // in-body hero → featured WP url
  const srcs = new Set<string>()
  const re = /<img\b[^>]*\bsrc="([^"]+)"/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(out)) !== null) { if (TEMP_IMG_HOST.test(m[1])) srcs.add(m[1]) }
  let i = 0
  for (const src of srcs) {
    try {
      const media = await wpService.uploadImageFromUrl(src, `${slug}-body${++i}.jpg`)
      if (media?.source_url) out = out.split(src).join(media.source_url)
    } catch { /* keep the source URL rather than dropping the image */ }
  }
  return out
}

/**
 * "Related reading" — MVP picks the user's 3 most topically-related published
 * posts and renders their thumbnails in one row below the article. Selection is
 * the same free token-overlap scorer reviews use (pickRelatedPosts). Thumbnails
 * come from youtube_videos.thumbnail_url (the stored image for a creator's
 * posts). Best-effort: returns the html unchanged when there aren't ≥2 related
 * posts with a thumbnail. KSES-safe (table + a/img/strong + safe inline CSS) so
 * it survives WordPress.
 */
async function appendRelatedThumbs(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sb: any, userId: string, currentUrl: string | null,
  current: { title: string; keyword: string; snippet: string },
  html: string,
): Promise<string> {
  try {
    const { data: rows } = await sb
      .from('blog_posts')
      .select('title,seo_keyword,wordpress_url,post_type,youtube_videos(thumbnail_url)')
      .eq('user_id', userId)
      .eq('status', 'published')
      .not('wordpress_url', 'is', null)
      .order('published_at', { ascending: false, nullsFirst: false })
      .limit(60)
    if (!Array.isArray(rows)) return html

    const thumbByUrl = new Map<string, string>()
    const candidates: LinkCandidate[] = []
    for (const r of rows) {
      const url = (r.wordpress_url as string | null) || ''
      const thumb = (r.youtube_videos as { thumbnail_url?: string | null } | null)?.thumbnail_url || null
      // Only posts with a real thumbnail and not the article itself.
      if (!url || !thumb || url === currentUrl) continue
      thumbByUrl.set(url, thumb)
      candidates.push({ title: r.title as string, url, keyword: r.seo_keyword as string | null, postType: r.post_type as string | null })
    }
    if (candidates.length < 1) return html

    // Match ONLY on the article's title + keyword (the topic identity), NOT its
    // body snippet — the body is full of generic words ("relief", "active",
    // "daily"…) that create false matches (an elbow-brace review landing on a
    // juicer article). minOverlap=2 shared topical tokens keeps it tight. Show
    // whatever GENUINELY relates: one if only one relates, up to three. Never
    // pad the row with something off-topic just to reach a count.
    const picked = pickRelatedPosts(
      { title: current.title, keyword: current.keyword },
      candidates, 3, 2,
    )
    if (picked.length < 1) return html

    const w = picked.length >= 3 ? 33 : picked.length === 2 ? 50 : 60
    const cells = picked.map(p => {
      const thumb = thumbByUrl.get(p.url) || ''
      return `<td style="width:${w}%;padding:6px;vertical-align:top;text-align:center"><a href="${esc(p.url)}" style="color:#1d1d1f;text-decoration:none"><img src="${esc(thumb)}" alt="${esc(p.title)}" style="width:100%;border-radius:10px;margin-bottom:8px" /><strong style="font-size:13px;line-height:1.35">${esc(p.title)}</strong></a></td>`
    }).join('')

    const block = `\n<h2>Related reading</h2>\n<table style="width:100%;border-collapse:collapse;margin:16px 0;text-align:center"><tbody><tr>${cells}</tr></tbody></table>\n`
    return html + block
  } catch {
    return html
  }
}

/**
 * Key Takeaways box — a KSES-safe callout of the 3-6 most useful facts, rendered
 * at the top of the article (right after the answer-first intro). This is the
 * block AI answer engines lift verbatim, so it doubles as an AEO asset (the
 * schema's `speakable` selector points at `.mvp-takeaways`). Returns '' when
 * there aren't at least 2 takeaways.
 */
function renderTakeaways(items: string[]): string {
  const li = items.map(t => (t || '').trim()).filter(Boolean).slice(0, 6)
  if (li.length < 2) return ''
  const lis = li.map(t => `<li style="margin:6px 0">${esc(t)}</li>`).join('')
  return `\n<div class="mvp-takeaways" style="background:#f3efff;border-left:4px solid #7C3AED;border-radius:10px;padding:16px 20px;margin:20px 0"><p style="font-weight:700;margin:0 0 8px;color:#4c1d95;font-size:15px">Key takeaways</p><ul style="margin:0;padding-left:18px;font-size:15px;line-height:1.6">${lis}</ul></div>\n`
}

/**
 * Add stable anchor ids to every <h2> in the body and build a KSES-safe
 * "On this page" table of contents that jump-links to them. Only worth showing
 * on a multi-section article, so it returns an empty TOC (but still adds ids)
 * when there are fewer than 3 headings. Headings that already carry an id are
 * respected. No <nav> (WordPress KSES strips it) — a plain <div> + <ul>.
 */
function addAnchorsAndToc(html: string): { html: string; toc: string } {
  const seen = new Set<string>()
  const heads: Array<{ id: string; text: string }> = []
  const slug = (s: string): string => {
    let base = s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 60) || 'section'
    let out = base, n = 2
    while (seen.has(out)) out = `${base}-${n++}`
    seen.add(out)
    return out
  }
  const withIds = html.replace(/<h2(\b[^>]*)>([\s\S]*?)<\/h2>/gi, (m, attrs: string, inner: string) => {
    const text = inner.replace(/<[^>]+>/g, '').trim()
    if (!text) return m
    const existing = attrs.match(/\bid="([^"]+)"/)
    if (existing) { heads.push({ id: existing[1], text }); return m }
    const id = slug(text)
    heads.push({ id, text })
    return `<h2${attrs} id="${id}">${inner}</h2>`
  })
  if (heads.length < 3) return { html: withIds, toc: '' }
  const items = heads
    .map(h => `<li style="margin:4px 0"><a href="#${esc(h.id)}" style="color:#7C3AED;text-decoration:none">${esc(h.text)}</a></li>`)
    .join('')
  const toc = `\n<div class="mvp-toc" style="background:#faf7ff;border-radius:12px;padding:16px 20px;margin:20px 0"><p style="font-weight:700;margin:0 0 8px;color:#4c1d95;font-size:14px">On this page</p><ul style="margin:0;padding-left:18px;font-size:14px;line-height:1.7">${items}</ul></div>\n`
  return { html: withIds, toc }
}

export const maxDuration = 300

// ── Competitor term coverage (rivals Surfer/Koala) ───────────────────────────
// One small web_search pass that returns the subtopics/terms the top-ranking
// pages for the topic consistently cover, so the writer can address the same
// ground and we can score how complete the finished article is. Best-effort:
// returns [] on any error so generation never blocks on it.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function researchCoverageTerms(client: any, topic: string, usage: { userId: string; tier: string }): Promise<string[]> {
  try {
    const msg = await client.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 700,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 2 } as any],
      messages: [{ role: 'user', content: `Research the pages currently ranking for "${topic}". Identify the specific subtopics, entities and terms those pages consistently cover — what a comprehensive article on this topic must address to compete. Return ONLY a JSON array of 12 to 20 short lowercase terms or phrases (2 to 4 words each), no prose, e.g. ["term one","term two"].` }],
    })
    recordAnthropicUsage(msg, { userId: usage.userId, tier: usage.tier, feature: 'article_coverage', model: 'claude-sonnet-4-6' })
    let text = ''
    for (const b of msg.content) if (b.type === 'text') text += b.text
    const m = text.match(/\[[\s\S]*\]/)
    if (!m) return []
    const arr = JSON.parse(m[0]) as unknown
    if (!Array.isArray(arr)) return []
    return [...new Set(arr.map(x => String(x).trim().toLowerCase()).filter(t => t.length > 1 && t.length < 60))].slice(0, 20)
  } catch { return [] }
}

// The full set of toggleable sections. The client sends the subset the user
// ticked; we honor ONLY those (plus their order below for a sensible flow).
const SECTION_LABELS: Record<string, string> = {
  intro: 'Introduction — set up the topic and why it matters',
  history: 'History / background — how this came to be, key milestones',
  key_facts: 'Key facts — the concrete, researched things a reader should know',
  stats: 'Stats & data — numbers, a clean HTML data table AND a simple inline SVG bar chart built from that data',
  tips: 'Practical tips — actionable advice the reader can use',
  myths: 'Myths vs facts — common misconceptions, corrected',
  faq: 'FAQ — 4-6 real questions with answer-first responses',
  conclusion: 'Conclusion — a short opinionated wrap-up / takeaway',
}
const SECTION_ORDER = ['intro', 'history', 'key_facts', 'stats', 'tips', 'myths', 'faq', 'conclusion']

const LENGTH_WORDS: Record<string, string> = {
  short: 'about 800 words',
  medium: 'about 1500 words',
  long: 'about 2500 words',
}

const TONE_GUIDE: Record<string, string> = {
  friendly: 'warm and friendly, like explaining to a curious friend',
  authoritative: 'authoritative and expert, confident and well-sourced',
  conversational: 'conversational and casual, first-person, easy to read',
}

export async function POST(req: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // ── TIER GATE ─────────────────────────────────────────────────────────
  // Articles is a Creator/Studio/Pro feature (its own monthly cap). Trial +
  // Amazon (articlesPerMonth 0) can't use it; admin (null) is unlimited.
  const { data: integ } = await supabase
    .from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
  const tier = normalizeTier(integ?.tier)
  if (TIERS[tier].articlesPerMonth === 0) {
    return NextResponse.json({ error: 'Articles is a Pro feature.', code: 'tier_not_allowed', currentTier: tier }, { status: 403 })
  }

  // Monthly AI-spend circuit breaker (Sonnet writer + web search).
  const spendBlocked = await spendGate(user.id, tier)
  if (spendBlocked) return spendBlocked

  // ── Parse body ──────────────────────────────────────────────────────────
  let body: {
    /** Write a new article even though one on this topic exists. */
    again?: boolean
    /** Build on an article or post MVP already wrote (lib/earlier-work): its
     *  research carries over, so the coverage search is skipped and the
     *  writer gets fewer searches. Written fresh all the same. */
    basedOnPostId?: string
    topic?: string
    angle?: string
    sections?: string[]
    tone?: string
    length?: string
    keywords?: string
    notes?: string
    publish?: boolean
    // Hero image style: 'generic' (default), 'face' (creator's Face Model), or
    // 'product' (built around productImageUrl).
    heroStyle?: string
    productImageUrl?: string
    // Monetization mode: 'throughout' weaves inline links to the creator's own
    // relevant reviews into the body; 'end' (default) keeps the article purely
    // informational and only surfaces related posts in the end block.
    productMode?: string
    // Opt-in: place images INSIDE the article body. When on, we embed the hero
    // we already make at the top of the body AND generate one distinct editorial
    // image mid-article — two images, both alt-texted. Off = hero stays featured-
    // image-only (today's behavior).
    inArticleImages?: boolean
    // When publishing straight from a preview, the client sends back the exact
    // HTML + title it showed, so we publish those bytes instead of re-running
    // the (costly, non-deterministic) writer and shipping something different.
    html?: string
    title?: string
    // The previewed hero image URL, sent back on publish so we upload the same
    // image the user saw rather than generating a new one.
    heroUrl?: string
    // The previewed meta description, carried back so the published excerpt
    // matches what was reviewed.
    meta?: string
    // Voice: 'brand' (default) writes in the creator's trained voice — their
    // LEARN profile + writing sample + words-to-avoid. 'preset' uses the plain
    // tone dropdown instead. Falls back to the tone preset when nothing is
    // trained yet.
    voiceMode?: string
  }
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Bad request' }, { status: 400 }) }

  const topic = (body.topic || '').trim()
  if (!topic) return NextResponse.json({ error: 'topic required' }, { status: 400 })
  if (topic.length > 200) return NextResponse.json({ error: 'topic too long' }, { status: 400 })

  const angle = (body.angle || '').trim()
  const keywords = (body.keywords || '').trim()
  const notes = (body.notes || '').trim()
  const tone = (['friendly', 'authoritative', 'conversational'].includes(body.tone || '')
    ? body.tone : 'conversational') as string
  const length = (['short', 'medium', 'long'].includes(body.length || '')
    ? body.length : 'medium') as string
  const publish = body.publish === true
  const productMode: 'throughout' | 'end' = body.productMode === 'throughout' ? 'throughout' : 'end'

  // Preview cooldown (previews only — publishing has its own idempotency guard
  // below). Blocks a rapid re-click from paying for a second preview.
  if (!publish) {
    const prev = lastPreviewAt.get(user.id) || 0
    if (Date.now() - prev < PREVIEW_COOLDOWN_MS) {
      return NextResponse.json({ error: 'Give it a few seconds before generating another preview.', code: 'cooldown' }, { status: 429 })
    }
    lastPreviewAt.set(user.id, Date.now())
  }

  // Only honor known section keys, in the canonical order.
  const requested = Array.isArray(body.sections) ? body.sections : []
  const sections = SECTION_ORDER.filter(k => requested.includes(k))
  if (sections.length === 0) {
    return NextResponse.json({ error: 'Pick at least one section to include.' }, { status: 400 })
  }

  // Enforce the DEDICATED articles cap (Creator 5 / Studio 10 / Pro 15) — its
  // own allowance, NOT the shared postsPerMonth pool. Charged on PUBLISH (the
  // article is kept), not on preview (spendGate above backstops preview spend).
  // Admin (cap null) is exempt.
  if (publish) {
    // Idempotency guard against a double-submit (two tabs, a retry, a
    // double-click). The articles cap is a COUNT of published rows checked
    // before the ~30s writer runs, so two concurrent publishes could both pass
    // the count and both insert, exceeding articlesPerMonth and paying twice for
    // the AI. If this user already published an article on the SAME topic in the
    // last 2 minutes, return that one instead of generating again.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: recentDupe } = await (supabase as any)
      .from('blog_posts')
      .select('id, wordpress_url, title, content')
      .eq('user_id', user.id)
      .eq('post_type', 'article')
      .eq('seo_keyword', (body.topic || '').trim())
      .not('wordpress_url', 'is', null)
      .gte('created_at', new Date(Date.now() - 2 * 60 * 1000).toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (recentDupe?.wordpress_url) {
      return NextResponse.json({
        ok: true,
        title: (recentDupe.title as string) || (body.topic || '').trim(),
        html: (recentDupe.content as string) || '',
        url: recentDupe.wordpress_url as string,
        postId: (recentDupe.id as string) ?? null,
        deduped: true,
      })
    }

    const art = await checkArticlesUsage(supabase, user.id)
    if (!art.allowed) {
      return NextResponse.json({ error: art.reason, limitReached: true, cap: 'articles', currentTier: art.tier, upgrade: art.upgrade }, { status: 429 })
    }
  }

  // ── ALREADY WRITTEN (lib/made-before) ──────────────────────────────────
  // An article on this exact topic already published: say so and hand it back
  // before paying for the writer again, preview included (~$0.20). The creator
  // can still ask for a new one ("again"). Publishing a reviewed preview sends
  // its own html and runs no writer, so it is not stopped here.
  const sendsOwnHtml = publish && typeof body.html === 'string' && body.html.trim().length > 300
  if (!body.again && !sendsOwnHtml && (body.topic || '').trim()) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: before } = await (supabase as any)
      .from('blog_posts')
      .select('id, wordpress_url, title, created_at')
      .eq('user_id', user.id)
      .eq('post_type', 'article')
      .ilike('seo_keyword', (body.topic || '').trim().replace(/[%_]/g, ''))
      .not('wordpress_url', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (before?.wordpress_url) {
      return NextResponse.json({
        alreadyMade: true,
        url: before.wordpress_url as string,
        title: (before.title as string) || (body.topic || '').trim(),
        postId: (before.id as string) ?? null,
        error: `You already have an article on this topic: "${(before.title as string) || (body.topic || '').trim()}". Open it, or choose to write a new one.`,
      }, { status: 409 })
    }
  }

  // ── Build the writer prompt ──────────────────────────────────────────────
  const sectionList = sections.map(k => `- ${SECTION_LABELS[k]}`).join('\n')
  const wantsStats = sections.includes('stats')
  const wantsFaq = sections.includes('faq')

  // Monetization: when the creator wants products woven THROUGHOUT, pull their
  // most topically-relevant published reviews so the writer can link them inline
  // where they genuinely fit. 'end' mode skips this (the article stays purely
  // informational; the end-of-post related block still surfaces their reviews).
  let inlineReviews: { title: string; url: string }[] = []
  const isRepublish = publish && typeof body.html === 'string' && body.html.trim().length > 300
  if (productMode === 'throughout' && !isRepublish) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: rows } = await (supabase as any)
        .from('blog_posts')
        .select('title,seo_keyword,wordpress_url,post_type,content')
        .eq('user_id', user.id)
        .eq('status', 'published')
        .not('wordpress_url', 'is', null)
        .in('post_type', ['review', 'comparison', 'guide'])
        .order('published_at', { ascending: false, nullsFirst: false })
        .limit(60)
      const candidates: LinkCandidate[] = (Array.isArray(rows) ? rows : [])
        .filter((r: { wordpress_url?: string | null }) => r.wordpress_url)
        .map((r: { title: string; seo_keyword: string | null; wordpress_url: string; post_type: string | null; content: string | null }) => ({
          title: r.title, url: r.wordpress_url, keyword: r.seo_keyword, postType: r.post_type,
          contentSnippet: (r.content || '').replace(/<[^>]+>/g, ' ').slice(0, 300),
        }))
      // Only genuinely related reviews (>=2 shared topical tokens on title +
      // keyword). Better to offer the writer none than an off-topic product.
      const picked = pickRelatedPosts(
        { title: topic, keyword: `${topic} ${keywords}`.trim() },
        candidates, 5, 2,
      )
      inlineReviews = picked.map(p => ({ title: p.title, url: p.url }))
    } catch { /* best-effort — fall back to no inline reviews */ }
  }
  const inlineReviewsBlock = inlineReviews.length ? `
═══════════════════════════════════════
LINK THE CREATOR'S OWN REVIEWS (monetization — the reader should meet these products IN CONTEXT, not just at the end):
Where it genuinely helps a point you're making, link to these existing reviews by this creator using natural anchor text, as ordinary <a href="URL"> links inside the body. Use 2 to 4 of them, only where they fit the flow. Never dump them in a list, never force a mention, never invent a URL.
${inlineReviews.map(r => `- ${r.title} — ${r.url}`).join('\n')}
` : ''

  const client = createAnthropicClient()
  // Competitor term coverage — the terms the top-ranking pages cover, fed to the
  // writer and scored after. Skipped on a preview-republish (reuses exact bytes).
  // Building on earlier work: its research stands in for the coverage search.
  const earlier = isRepublish ? null : await earlierPostSource(supabase, user.id, body.basedOnPostId, 'This new article takes the angle and topic given below, so cover what the earlier one did not.')
  const mustCoverTerms = (isRepublish || earlier) ? [] : await researchCoverageTerms(client, topic, { userId: user.id, tier })
  const coverageBlock = mustCoverTerms.length ? `
═══════════════════════════════════════
COMPETITOR COVERAGE — the pages ranking for this topic consistently cover these subtopics and terms. Address the RELEVANT ones naturally (skip any that don't fit the angle; never keyword-stuff):
${mustCoverTerms.map(t => `- ${t}`).join('\n')}
` : ''

  // ── True brand voice (add-on D) ───────────────────────────────────────────
  // Default: write in the creator's OWN trained voice, not a generic tone preset.
  // Pull their LEARN profile (taste/style/thought-process), their writing sample,
  // and their words-to-avoid — the same voice the blog agents already use — and
  // hand it to the writer as high-priority instruction. 'preset' opts back to the
  // plain tone dropdown; either way an empty profile falls back to the tone preset.
  const useMyVoice = body.voiceMode !== 'preset'
  let voiceBlock = ''
  let voiceUsed = false
  // "Why this sounds like you" — the specific voice sources MVP applied, shown
  // back to the creator in the preview so they can see (and trust) it.
  let voiceWhy: { fingerprint: string | null; usedLearn: boolean; usedSample: boolean; usedAvoid: number } | null = null
  if (!isRepublish && useMyVoice) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: brand } = await (supabase as any)
      .from('brand_profiles')
      .select('learn_profile,writing_sample,words_to_avoid,voice_fingerprint')
      .eq('user_id', user.id).maybeSingle()
    const learn = learnProfileToPrompt(brand?.learn_profile)
    const learned = buildLearnedVoiceBlock(brand?.voice_fingerprint as string | null)
    const sample = (((brand?.writing_sample as string) || '').trim()).slice(0, 1500)
    const avoid = Array.isArray(brand?.words_to_avoid)
      ? (brand!.words_to_avoid as string[]).map((w: string) => (w || '').trim()).filter(Boolean).slice(0, 30) : []
    const parts: string[] = []
    if (learned) parts.push(learned)
    if (learn) parts.push(learn.trim())
    if (sample) parts.push(`THE CREATOR'S OWN WRITING SAMPLE — mirror this voice exactly: sentence rhythm, vocabulary, how they open and how they transition. Match the VOICE, not the topic:\n"""${sample}"""`)
    if (avoid.length) parts.push(`WORDS THE CREATOR NEVER USES — do not use any of these: ${avoid.join(', ')}.`)
    if (parts.length) {
      voiceBlock = parts.join('\n\n'); voiceUsed = true
      voiceWhy = {
        fingerprint: ((brand?.voice_fingerprint as string) || '').trim().slice(0, 700) || null,
        usedLearn: !!learn, usedSample: !!sample, usedAvoid: avoid.length,
      }
    }
  }

  // Self-repetition guard: show the writer how this creator's recent posts
  // opened so it does not start yet another one the same way. Skipped on a
  // preview republish (those bytes are reused verbatim).
  let repetitionBlock = ''
  if (!isRepublish) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: recent } = await (supabase as any)
        .from('blog_posts')
        .select('content')
        .eq('user_id', user.id)
        .eq('status', 'published')
        .not('content', 'is', null)
        .order('published_at', { ascending: false, nullsFirst: false })
        .limit(12)
      const openings = (Array.isArray(recent) ? recent : [])
        .map((r: { content: string | null }) => (r.content || ''))
        .filter(Boolean)
      repetitionBlock = repetitionGuardBlock(openings)
    } catch { /* best-effort — no guard rather than a failed generation */ }
  }

  const writerPrompt = `You are writing a researched, informational blog article about "${topic}". This is NOT a product review or a sales page. It is a genuine, opinionated, well-structured article a real blogger would publish to inform their readers.

Use the web_search tool to ground the article in real facts, current figures, and concrete examples. When you state a specific statistic, price, percentage, dated figure, study finding, or a direct quote you pulled from research, cite it INLINE right there in the sentence with a real link to the source, e.g. <p>According to <a href="https://www.example.com/report" rel="nofollow">Consumer Reports</a>, ...</p>. Every hard number in the article should be traceable to a linked source in the prose, not only in a list at the end. Use the actual result URL, name the source, and keep rel="nofollow".

═══════════════════════════════════════
TOPIC: ${topic}
${angle ? `\nTHE WRITER'S ANGLE / OPINION (make the article reflect this point of view): ${angle}` : ''}
${keywords ? `\nKEYWORDS to work in naturally (for SEO, no stuffing): ${keywords}` : ''}
${notes ? `\nEXTRA NOTES from the writer: ${notes}` : ''}
${earlier ? `\n${earlier}\n` : ''}

${voiceBlock ? `WRITE IN THE CREATOR'S OWN VOICE (below). This is the whole point of the article sounding like them, so it OVERRIDES any generic tone and must hold across every section, headings included.\n${voiceBlock}` : `TONE: ${TONE_GUIDE[tone]}`}
LENGTH: ${LENGTH_WORDS[length]}

═══════════════════════════════════════
INCLUDE ONLY THESE SECTIONS, in this order (do NOT add sections that aren't listed):
${sectionList}
${wantsStats ? `
FOR THE STATS SECTION, you MUST include BOTH:
  1. A clean HTML <table> of the real data you found, e.g.:
     <table style="width:100%;border-collapse:collapse;margin:20px 0;font-size:14px">
       <thead><tr style="background:#faf7ff"><th style="text-align:left;padding:8px 12px;border-bottom:2px solid #7C3AED">Label</th><th style="text-align:right;padding:8px 12px;border-bottom:2px solid #7C3AED">Value</th></tr></thead>
       <tbody><tr><td style="padding:8px 12px;border-bottom:1px solid #eee">…</td><td style="padding:8px 12px;text-align:right;border-bottom:1px solid #eee">…</td></tr></tbody>
     </table>
  2. A hand-built HTML/CSS BAR CHART of the SAME numeric data. CRITICAL: build it ONLY from <div> and <p> with inline styles — DO NOT use <svg>, <canvas>, <script>, or <style> tags (WordPress strips those, so the chart would vanish). Use ONLY these CSS properties (WordPress allows them): background, background-color, width, height, margin, padding, border-radius, color, font-weight, font-size, text-align. Each bar's width MUST be the value scaled to the largest value in the set, as a percentage (widthPct = round(value / maxValue * 100)). Use EXACTLY this structure, one label+track pair per data point:
     <div style="margin:24px 0;padding:16px;background:#faf7ff;border-radius:12px">
       <p style="font-weight:700;color:#4c1d95;margin:0 0 16px;font-size:15px">CHART TITLE</p>
       <p style="margin:0 0 5px;font-size:13px;color:#333">Label here — <strong>value</strong></p>
       <div style="background:#e9e0ff;border-radius:7px;height:22px;margin:0 0 16px"><div style="background:#7C3AED;height:22px;width:WIDTHPCT%;border-radius:7px"></div></div>
       <!-- repeat the label <p> + track <div> for every data point -->
     </div>
   Only compare like-for-like numbers in one chart (e.g. all percentages together, or all dollar values together). If the numbers aren't comparable, make two separate bar blocks.
` : ''}
${wantsFaq ? `
FOR THE FAQ SECTION: use an H2 "Frequently Asked Questions", then 4-6 questions as H3, each answered in 2-3 answer-first sentences specific to ${topic}.
` : ''}

${inlineReviewsBlock}
${coverageBlock}
═══════════════════════════════════════
SEO + AI-DISCOVERABILITY (REQUIRED — the article must score 80+ on-page and be quotable by AI Overviews / ChatGPT / Perplexity):
- ANSWER-FIRST INTRO: open with a direct, self-contained 2-3 sentence answer to "${topic}" BEFORE the first <h2> — the kind of summary an AI engine can quote verbatim. No preamble or throat-clearing.
- PRIMARY KEYWORD = "${topic}". Place it (or a very close variant) in ALL THREE of: the headline, the FIRST sentence of the intro, and at least ONE <h2> subheading. Natural, never stuffed.
- Use clear, specific <h2> headings, phrased as a question where it fits ("How does X actually work?") — question headings get pulled into AI answers.
- DEPTH: at least 700 words of real substance.
- Short, answer-first paragraphs and scannable lists — these are what AI engines cite.
- INLINE CITATIONS: every hard number, stat, price, percentage or quoted claim must carry an inline linked attribution to its real source in the sentence itself (named source + rel="nofollow" link), as described above. Fact-dense pages with visible sourcing get cited far more by AI engines.
- Any <img> you add MUST have descriptive alt text.

OUTPUT FORMAT (follow EXACTLY — FOUR tokens, each at the start of its own line):
Line 1: ###TITLE### then a space then the headline (plain text, 40-65 characters, specific, includes the primary keyword).
Line 2: ###META### then a space then a meta description (ONE sentence, 140-160 characters, includes the primary keyword, compelling in a search result).
Then a line with ###TAKEAWAYS### on its own, followed by 3 to 5 lines, each starting with "- ", each ONE short plain-text sentence capturing the single most useful facts or conclusions a reader (or an AI answer engine) should walk away with. No HTML, no links, no bold.
Then a line with ###ARTICLE### on its own.
Then the article body as semantic HTML.

The HTML body rules:
- Semantic HTML only: <h2>, <h3>, <p>, <ul>/<li>, <ol>/<li>, <table>, <div>, <blockquote>, <a>. Use ONE <blockquote> for a strong pull-quote or opinion if it fits. NEVER use <svg>, <canvas>, <script> or <style> — WordPress strips them (charts must be the <div>/CSS bars described above).
- Do NOT include an <h1> in the body (the headline is returned separately). Start the body with the answer-first intro <p>.
- Do NOT output markdown. Do NOT wrap in <html>/<head>/<body>. Do NOT wrap in a code fence.
- Concrete facts and real numbers wherever the research surfaced them.

VOICE / STYLE RULES:
- ABSOLUTE BAN on em-dashes (—) and en-dashes (–) EVERYWHERE. Use a comma, a period, or parentheses instead.
- Never use the word "honest" or any variant. Avoid: moreover, furthermore, additionally, in conclusion, to summarize, overall, delve, tapestry, elevate, utilize, game-changer, cutting-edge, genuinely, actually, "it's important to", "it's essential to".
- Contractions are good. Vary sentence length and openings. No invented statistics — if a number isn't backed by a search result, don't fabricate it.
${repetitionBlock ? `\n${repetitionBlock}` : ''}`

  // ── Publish the exact previewed bytes, if the client sent them back ────────
  // (preview → "Publish this" is deterministic: no fresh writer run).
  const preHtml = publish && typeof body.html === 'string' && body.html.trim().length > 300
    ? scrubAiHtml(body.html) : null
  const preTitle = publish && typeof body.title === 'string' && body.title.trim()
    ? scrubAiHtml(body.title.trim()).slice(0, 200) : null

  // ── Generate ─────────────────────────────────────────────────────────────
  const sources: { url: string; title: string }[] = []
  let title = preTitle || topic.replace(/\b\w/g, c => c.toUpperCase())
  // Meta description (search snippet). Carried back from the preview on publish.
  let metaDesc = (publish && typeof body.meta === 'string') ? scrubAiHtml(body.meta.trim()).slice(0, 200) : ''
  let html = preHtml || ''
  // Key takeaways (parsed from the writer output; empty on a preview republish
  // since those bytes already contain the rendered box).
  let takeaways: string[] = []
  if (!preHtml) try {
    const msg = await client.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 8000,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      // Two searches, not four, when an earlier piece already carries the research.
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: earlier ? 2 : 4 } as any],
      messages: [{ role: 'user', content: writerPrompt }],
    })
    recordAnthropicUsage(msg, { userId: user.id, tier, feature: 'article_generate', model: 'claude-sonnet-4-6' })

    // Concatenate text blocks (web_search interleaves tool blocks) and collect
    // the sources actually cited (text-block citations) plus any search results,
    // deduped by URL, so we can list them at the end of the article.
    let raw = ''
    const seenSrc = new Set<string>()
    const pushSrc = (url?: string, t?: string) => {
      if (!url || seenSrc.has(url) || !/^https?:\/\//i.test(url)) return
      seenSrc.add(url); sources.push({ url, title: (t || url).slice(0, 140) })
    }
    for (const b of msg.content) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const any = b as any
      if (b.type === 'text') {
        raw += b.text
        if (Array.isArray(any.citations)) for (const c of any.citations) pushSrc(c?.url, c?.title)
      } else if (any.type === 'web_search_tool_result' && Array.isArray(any.content)) {
        for (const r of any.content) pushSrc(r?.url, r?.title)
      }
    }
    raw = raw.trim()

    // Pull the headline + meta off the delimiter tokens.
    const titleMatch = raw.match(/###TITLE###\s*(.+)/)
    if (titleMatch) title = titleMatch[1].split('\n')[0].trim().slice(0, 200) || title
    const metaMatch = raw.match(/###META###\s*(.+)/)
    if (metaMatch) metaDesc = metaMatch[1].split('\n')[0].trim().slice(0, 200)
    // Key takeaways — the 3-5 lines between ###TAKEAWAYS### and ###ARTICLE###.
    const takeIdx = raw.indexOf('###TAKEAWAYS###')
    const artIdxForTake = raw.indexOf('###ARTICLE###')
    if (takeIdx >= 0 && artIdxForTake > takeIdx) {
      takeaways = raw.slice(takeIdx + '###TAKEAWAYS###'.length, artIdxForTake)
        .split('\n')
        .map(l => l.replace(/^\s*[-*•]\s*/, '').trim())
        .filter(Boolean)
        .slice(0, 6)
    }
    const artIdx = raw.indexOf('###ARTICLE###')
    const bodyRaw = artIdx >= 0 ? raw.slice(artIdx + '###ARTICLE###'.length) : raw
    html = scrubAiHtml(bodyRaw)
    // Belt-and-braces: strip any stray delimiter tokens that survived.
    html = html.replace(/###TITLE###.*$/m, '').replace(/###META###.*$/m, '').replace(/###TAKEAWAYS###[\s\S]*?(?=<)/m, '').replace(/###ARTICLE###/g, '').trim()
    // No year in a generated title (CLAUDE.md; overnight audit, 2026-12-20).
    title = stripTitleYear(scrubAiHtml(title)).trim() || title
    metaDesc = scrubAiHtml(metaDesc)
  } catch (err) {
    console.error('[articles] writer', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: toUserMessage(err, 'Couldn’t write the article just now. Please try again in a moment.') }, { status: 500 })
  }

  if (!html || html.length < 300) {
    return NextResponse.json({ error: 'Generation returned an empty article body' }, { status: 500 })
  }

  if (!preHtml) {
    // Key Takeaways box + Table of contents. Add anchor ids to the H2s and build
    // the TOC first, then splice the takeaways box + TOC in right after the
    // answer-first intro (before the first H2), so the intro AI quotes stays on
    // top and the reader gets a scannable map next. Both are KSES-safe.
    const { html: withIds, toc } = addAnchorsAndToc(html)
    html = withIds
    const takeBox = renderTakeaways(takeaways)
    if (takeBox || toc) {
      const at = html.search(/<h2\b/i)
      const inject = takeBox + toc
      html = at >= 0 ? html.slice(0, at) + inject + html.slice(at) : inject + html
    }

    // Sources — cite the research. When the article leans on external data, list
    // the pages the web search surfaced as a NUMBERED reference list at the end
    // (trust + AEO signal; the inline citations in the body link straight to the
    // source URLs). Capped, deduped, KSES-safe. (A preview-republish keeps the
    // exact bytes it already showed, sources included.)
    if (sources.length) {
      const items = sources.slice(0, 8)
        .map((s, i) => `<li id="mvp-src-${i + 1}" style="margin:4px 0"><a href="${esc(s.url)}" rel="nofollow noopener" target="_blank">${esc(s.title)}</a></li>`)
        .join('')
      html += `\n<h2>Sources</h2>\n<ol style="font-size:14px;line-height:1.6">${items}</ol>\n`
    }

    // Related reading — MVP's 3 most-related existing posts as a thumbnail row
    // below the conclusion. Best-effort; never blocks publish.
    html = await appendRelatedThumbs(
      supabase, user.id, null,
      { title, keyword: `${topic} ${keywords}`.trim(), snippet: html.replace(/<[^>]+>/g, ' ').slice(0, 800) },
      html,
    )
  }

  // Guarantee the mechanical SEO checks (answer-first lead + image alt) before
  // we score or publish — so the preview the user approves already complies.
  html = enforceSeoBasics(html, { title, seoKeyword: topic })

  // On-page SEO / AEO score (same scorer the reviews use) — surfaced in the
  // preview so the creator sees it clears 80 before publishing. siteHost is taken
  // from the LAST absolute link (the Related-reading row = the user's own blog),
  // so those internal links are correctly counted.
  let seoScore: number | null = null
  try {
    const hosts = [...html.matchAll(/href="https?:\/\/([^/"]+)/g)].map(m => m[1])
    const siteHost = hosts.length ? hosts[hosts.length - 1] : null
    seoScore = scorePostSeo({ title, metaDescription: metaDesc || null, contentHtml: html, seoKeyword: topic, postType: 'article', siteHost }).score
  } catch { /* non-fatal */ }

  // Term coverage — how many of the competitor terms the finished article actually
  // covers, plus the gaps, so the UI can show a Surfer-style completeness score.
  let termCoverage: { score: number; covered: string[]; missing: string[] } | null = null
  if (mustCoverTerms.length) {
    const bodyText = html.replace(/<[^>]+>/g, ' ').toLowerCase()
    const covered = mustCoverTerms.filter(t => bodyText.includes(t))
    const missing = mustCoverTerms.filter(t => !bodyText.includes(t))
    termCoverage = { score: Math.round((covered.length / mustCoverTerms.length) * 100), covered, missing }
  }

  // ── Hero image ────────────────────────────────────────────────────────────
  // Three styles (toggle): 'generic' (editorial Flux photo of the topic),
  // 'face' (the creator composed into an editorial scene, from their Face Model),
  // or 'product' (an editorial hero built around a product image the user gives).
  // Face/product compose with gpt-image (+ nano-banana fallbacks); all record the
  // single 'article_hero_image' feature with the real model so cost is accurate.
  // On a republish from preview we reuse the exact image URL the user saw.
  const heroStyle: 'generic' | 'face' | 'product' =
    body.heroStyle === 'face' || body.heroStyle === 'product' ? body.heroStyle : 'generic'
  let heroUrl: string | null = preHtml
    ? (typeof body.heroUrl === 'string' && body.heroUrl.trim() ? body.heroUrl.trim() : null)
    : null
  let heroModel: string | null = null
  if (!preHtml) {
    try {
      // With my face → compose the creator into an editorial scene.
      if (heroStyle === 'face') {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: fm } = await (supabase as any)
          .from('face_models').select('source_images')
          .eq('user_id', user.id).eq('status', 'ready')
          .not('source_images', 'is', null)
          .order('created_at', { ascending: false }).limit(1).maybeSingle()
        const srcs: string[] = Array.isArray(fm?.source_images) ? fm.source_images : []
        const refs = srcs.length ? await rehostFacePhotos(supabase, srcs, 5) : []
        if (refs.length) {
          const prompt = `A bright, aspirational EDITORIAL MAGAZINE hero photo (16:9) for an article about ${topic}. Feature the SAME real person shown in the reference photos — reproduce their EXACT face and identity (bone structure, features, skin tone, hair, apparent age), photorealistic and naturally flattering, never generic or altered. Dress them in a fresh, natural casual outfit that suits the scene (do NOT copy clothing from the reference photos). Place them naturally in a real setting that fits the topic, relaxed and engaged, premium editorial lighting. ${NO_BRAND_IMAGE_CLAUSE} Render ABSOLUTELY NO text, letters, words, numbers or logos anywhere.`
          let composed = await composeWithGptImage({ prompt, referenceImageUrls: refs, aspectRatio: '16:9', numImages: 1 })
          heroModel = GPT_IMAGE_COMPOSE_COST_MODEL
          // Fallback: regular Nano Banana ($0.039), not the $0.13 Pro tier (dropped 2026-08).
          if (!composed[0]) { composed = await composeWithNanoBanana({ prompt, referenceImageUrls: refs, aspectRatio: '16:9', numImages: 1 }); heroModel = NANO_BANANA_COST_MODEL }
          heroUrl = composed[0] || null
        }
        // No usable face model → fall through to the generic Flux hero below.
      }

      // Product → editorial hero built around the product image the user gave.
      if (!heroUrl && heroStyle === 'product') {
        const purl = (typeof body.productImageUrl === 'string' ? body.productImageUrl.trim() : '')
        const ref = purl ? await rehostToFal(purl) : null
        if (ref) {
          const prompt = `A bright, aspirational EDITORIAL MAGAZINE hero photo (16:9) for an article about ${topic}. Feature the ACTUAL product from the reference image as a clean hero object — true shape, colour and materials, never its retail box or packaging, and with no printed text, badges or callouts on it. Style it in a premium editorial scene that fits the topic. ${NO_BRAND_IMAGE_CLAUSE} Render NO text, letters, words, numbers or logos anywhere.`
          const composed = await composeWithGptImage({ prompt, referenceImageUrls: [ref], aspectRatio: '16:9', numImages: 1 })
          heroUrl = composed[0] || null
          if (heroUrl) heroModel = GPT_IMAGE_COMPOSE_COST_MODEL
        }
      }

      // Generic (default, or a face/product fallback) → editorial Flux photo.
      if (!heroUrl && process.env.FAL_KEY) {
        fal.config({ credentials: process.env.FAL_KEY })
        const heroPrompt = `An editorial hero photo representing ${topic}. Bright, aspirational, magazine-style editorial photography, clean composition, premium lighting, photorealistic. ${NO_BRAND_IMAGE_CLAUSE} No text, no words, no letters, no logos anywhere.`
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const r = await fal.subscribe('fal-ai/flux-pro/v1.1' as any, {
          // A deadline: with none, a stuck image held the whole request to its
          // limit and the post never published (overnight audit).
          abortSignal: AbortSignal.timeout(90_000),
          input: { prompt: heroPrompt, image_size: 'landscape_16_9', num_inference_steps: 28, guidance_scale: 3.5, num_images: 1, output_format: 'jpeg', safety_tolerance: '2' },
          pollInterval: 3000,
        })
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        heroUrl = ((r.data as any)?.images as Array<{ url: string }> | undefined)?.[0]?.url ?? null
        if (heroUrl) heroModel = 'fal-flux-pro-v1.1'
      }

      if (heroUrl && heroModel) recordUsage({ userId: user.id, tier, feature: 'article_hero_image', model: heroModel, images: 1 })
    } catch { /* article still publishes without a hero */ }
  }

  // ── In-article images (opt-in) ────────────────────────────────────────────
  // Reuse the hero at the TOP of the body (also stays the featured image) and
  // generate ONE distinct editorial image placed mid-article — two images, both
  // with descriptive alt text. Only on a fresh generation; a preview→publish
  // reuses the exact bytes (which already carry the images). The temporary
  // fal/gpt image URLs are re-hosted to WordPress at publish (rehostArticleBodyImages).
  const articleImg = (url: string, alt: string, top = false) =>
    `\n<div class="wp-block-image" style="margin:${top ? '0 0 22px' : '22px 0'}"><img src="${esc(url)}" alt="${esc(alt)}" style="width:100%;height:auto;border-radius:12px" /></div>\n`
  if (!preHtml && body.inArticleImages === true) {
    // Second, DISTINCT editorial image — always generic editorial Flux (a
    // different scene from the hero, and cheaper than re-composing a face).
    let bodyImageUrl: string | null = null
    try {
      if (process.env.FAL_KEY) {
        fal.config({ credentials: process.env.FAL_KEY })
        const p = `A distinct editorial photograph capturing a different facet of ${topic}. Candid, detail-rich, magazine-style editorial photography, natural lighting, photorealistic, a clearly different scene and composition from a typical hero shot. ${NO_BRAND_IMAGE_CLAUSE} No text, no words, no letters, no logos anywhere.`
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const r = await fal.subscribe('fal-ai/flux-pro/v1.1' as any, {
          // A deadline: with none, a stuck image held the whole request to its
          // limit and the post never published (overnight audit).
          abortSignal: AbortSignal.timeout(90_000),
          input: { prompt: p, image_size: 'landscape_16_9', num_inference_steps: 28, guidance_scale: 3.5, num_images: 1, output_format: 'jpeg', safety_tolerance: '2' },
          pollInterval: 3000,
        })
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        bodyImageUrl = ((r.data as any)?.images as Array<{ url: string }> | undefined)?.[0]?.url ?? null
        if (bodyImageUrl) recordUsage({ userId: user.id, tier, feature: 'article_body_image', model: 'fal-flux-pro-v1.1', images: 1 })
      }
    } catch { /* article still publishes without the mid image */ }

    // Top: the hero, embedded in the body. Alt = the headline (descriptive + keyword).
    if (heroUrl) html = articleImg(heroUrl, title, true) + html
    // Mid: the second image, before a usable mid-article section break.
    if (bodyImageUrl) {
      const offs = pickBodyImageOffsets(html, 1)
      const at = offs.length ? offs : [Math.floor(html.length / 2)]
      html = insertImagesAtOffsets(html, at, [articleImg(bodyImageUrl, topic)])
    }
  }

  // ── Preview only — no WordPress write ─────────────────────────────────────
  if (!publish) {
    return NextResponse.json({ ok: true, title, html, heroUrl, meta: metaDesc, seoScore, termCoverage, voiceUsed, voiceWhy })
  }

  // ── Publish to WordPress ──────────────────────────────────────────────────
  const site = await getWordPressCredentials(supabase, user.id)
  if (!site) return NextResponse.json({ error: 'No WordPress site connected.' }, { status: 400 })

  const wpService = createWordPressService(
    site.wordpress_url,
    site.wordpress_username,
    site.wordpress_app_password,
    site.wordpress_api_token || undefined,
  )

  const slug = shortSlug(title, 80)
    || `article-${Date.now()}`

  // Filed under an "Articles" category (nice touch — keeps informational
  // posts off the product-review feed) + tagged 'article'. Both best-effort.
  const [categoryId, tagIds] = await Promise.all([
    wpService.createCategory('Articles').catch(() => null),
    wpService.resolveTagIds(['article']).catch(() => [] as number[]),
  ])

  // Upload the hero as the featured image (best-effort — publish regardless).
  let featuredMedia: number | undefined
  let heroWpUrl: string | null = null
  if (heroUrl) {
    try {
      const media = await wpService.uploadImageFromUrl(heroUrl, `${slug}-hero.jpg`)
      if (media?.id) featuredMedia = media.id
      if (media?.source_url) heroWpUrl = media.source_url
    } catch { /* publish without a featured image */ }
  }

  // Re-host any in-body images (the opt-in in-article images) to WordPress media
  // so they don't 404 when the temporary fal/gpt source URL expires. The in-body
  // hero reuses the featured image's WP url (no second upload); the mid-article
  // image is uploaded once. No-op when the body has no generated images.
  html = await rehostArticleBodyImages(wpService, html, slug, heroUrl, heroWpUrl)

  let wpPost: { id: number; link: string }
  try {
    wpPost = await wpService.createPost({
      title,
      slug,
      content: html,
      status: 'publish',
      ...(metaDesc ? { excerpt: metaDesc } : {}),
      ...(categoryId ? { categories: [categoryId] } : {}),
      ...(tagIds.length ? { tags: tagIds } : {}),
      ...(featuredMedia ? { featured_media: featuredMedia } : {}),
      comment_status: 'closed',
      ping_status: 'closed',
    })
  } catch (err) {
    console.error('[articles] wp publish', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: toUserMessage(err, 'Couldn’t publish to WordPress just now. Please check your site connection and try again.') }, { status: 500 })
  }

  // ── SEO / AEO / GEO structured data ───────────────────────────────────────
  // Every piece of content MVP publishes carries a JSON-LD @graph (the plugin
  // renders it in <head>). Articles emit Article + Person (author) + Organization
  // + FAQPage + BreadcrumbList + speakable (the Key Takeaways box). Best-effort;
  // never blocks the publish.
  await writeContentSchema(supabase, wpService, {
    userId: user.id,
    siteUrl: site.wordpress_url,
    wpPostId: wpPost.id,
    pageUrl: wpPost.link,
    title,
    description: metaDesc || title,
    html,
    imageUrl: heroUrl || null,
    pageType: 'Article',
    category: 'Articles',
    speakableSelectors: ['.mvp-takeaways', 'h1'],
  })

  // ── Save the blog_posts row (post_type 'article') ─────────────────────────
  // video_id is nullable (informational articles aren't tied to a video, same
  // as weekly-digest deal posts) — never attach the article to an unrelated
  // video just to fill the column.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  // THE ERROR IS READ, and 'legacy' (a blog connected before multi-site) is
  // not a site id: written into the uuid column it failed the whole insert,
  // so the article was live on WordPress with no row in MVP and the member
  // was told it was saved.
  const { data: saved, error: saveErr } = await (supabase as any)
    .from('blog_posts')
    .insert({
      user_id: user.id,
      video_id: null,
      title,
      slug,
      content: html,
      excerpt: metaDesc || null,
      wordpress_post_id: wpPost.id,
      wordpress_url: wpPost.link,
      ...(site.site_id && site.site_id !== 'legacy' ? { wordpress_site_id: site.site_id } : {}),
      status: 'published',
      post_type: 'article',
      seo_keyword: topic,
      published_at: new Date().toISOString(),
    })
    .select('id')
    .single()
  if (saveErr) console.error('[articles/generate] row save failed', saveErr.message)

  return NextResponse.json({
    ok: true,
    title,
    html,
    url: wpPost.link,
    postId: saved?.id ?? null,
    // Said, not hidden: the article is live, but MVP has no record of it, so
    // it will not show in Posts or the SEO tools until it is added there.
    ...(saveErr ? { warning: `Your article is live at ${wpPost.link}, but MVP could not save its record (${saveErr.message.slice(0, 120)}), so it will not show in your Posts list. Nothing needs redoing on WordPress.` } : {}),
    seoScore,
    termCoverage,
    voiceUsed,
  })
}
