// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Per-post SEO + AEO score. Pure content analysis (no network, no GSC) so every
// post gets a score even before Search Console is connected. The GSC signals
// (indexed?, impressions, position) are layered on in /api/seo/overview.
//
// Each check has a weight; score = round(100 * passedWeight / totalWeight).
// `hint` tells the user (and the future one-click fixer) what to do.

import { extractFaqFromHtml } from '@/lib/seo-schema'

export interface SeoCheck {
  id: string
  label: string
  pass: boolean
  weight: number
  hint?: string
}

export interface SeoScoreInput {
  title: string
  metaDescription?: string | null
  contentHtml: string
  /** The user's site host, to identify INTERNAL links (e.g. gominreviews.com). */
  siteHost?: string | null
  postType?: string // 'review' | 'comparison' | 'guide'
  /**
   * The post's primary target keyword (blog_posts.seo_keyword), if set. Drives the
   * keyword-placement checks. When absent, those checks are neutral-weighted so
   * un-keyworded / legacy posts aren't penalized.
   */
  seoKeyword?: string | null
}

export interface SeoScoreResult {
  score: number
  checks: SeoCheck[]
}

function plainText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Words too generic to require for a keyword match (so "best budget standing desk"
// still matches a "Budget Standing Desk" title that drops "best").
const KW_STOPWORDS = new Set(['the', 'a', 'an', 'for', 'and', 'or', 'of', 'to', 'with', 'in', 'on', 'best', 'top', 'review', 'reviews'])

function normalizeForKeyword(s: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
}

// Tolerant keyword matcher: accepts an exact-phrase hit, or all significant tokens
// (length ≥ 3, minus stopwords) present in the text. Forgiving of plurals and word
// order — "dog harness" matches "harness for dogs" — which is what natural on-page
// keyword usage looks like. Substring token match is intentional (favors recall).
function keywordHit(haystack: string, keyword: string): boolean {
  const hay = normalizeForKeyword(haystack)
  const kw = normalizeForKeyword(keyword)
  if (!hay || !kw) return false
  if (hay.includes(kw)) return true
  const tokens = kw.split(' ').filter(t => t.length >= 3 && !KW_STOPWORDS.has(t))
  if (tokens.length === 0) return false
  return tokens.every(t => hay.includes(t))
}

export function scorePostSeo(input: SeoScoreInput): SeoScoreResult {
  const html = input.contentHtml || ''
  const text = plainText(html)
  const words = text ? text.split(/\s+/).filter(Boolean).length : 0
  const title = (input.title || '').trim()
  const host = (input.siteHost || '').replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '').toLowerCase()

  const h2s = (html.match(/<h2[\s>]/gi) || []).length
  const images = html.match(/<img\b[^>]*>/gi) || []
  const imagesWithAlt = images.filter(img => /\balt\s*=\s*["'][^"']+["']/i.test(img)).length

  // Internal links = anchors pointing at the user's own host.
  let internalLinks = 0
  for (const a of html.match(/<a\b[^>]*href=["']([^"']+)["'][^>]*>/gi) || []) {
    const m = a.match(/href=["']([^"']+)["']/i)
    const href = m?.[1] || ''
    if (host && (href.includes(host) || href.startsWith('/'))) internalLinks++
  }

  // Answer-first: a substantial paragraph appears BEFORE the first H2 (the
  // direct-answer lead AI Overviews reward), or the first ~600 chars carry
  // a real paragraph of prose.
  const beforeFirstH2 = html.split(/<h2[\s>]/i)[0] || ''
  const leadText = plainText(beforeFirstH2)
  const leadWords = leadText.split(/\s+/).filter(Boolean).length
  const answerFirst = leadWords >= 30

  // Primary-keyword discipline (Phase 1). Neutral-weighted when no seoKeyword is set
  // so legacy / un-keyworded posts aren't penalized.
  const h2Texts = (html.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi) || []).map(plainText)
  const kw = (input.seoKeyword || '').trim()
  const hasKw = kw.length >= 2
  const kwInTitle = hasKw && keywordHit(title, kw)
  const kwInIntro = hasKw && keywordHit(leadText, kw)
  const kwInSubhead = hasKw && h2Texts.some(h => keywordHit(h, kw))

  const faqCount = (() => { try { return extractFaqFromHtml(html).length } catch { return 0 } })()
  const hasFaq = faqCount > 0 || /frequently asked|<h2[^>]*>\s*FAQ/i.test(html)
  const hasTable = /<table[\s>]|wp:table/i.test(html)
  const hasDisclosure = /(affiliate|commission|as an amazon associate|earn from qualifying)/i.test(text)
  const isComparison = input.postType === 'comparison' || input.postType === 'guide'

  const checks: SeoCheck[] = [
    {
      id: 'title_length', label: 'Title is a good length (30 to 65 characters)',
      pass: title.length >= 30 && title.length <= 65, weight: 10,
      hint: title.length < 30 ? 'Title is short. Add the product and a benefit.' : 'Title is long. Trim it to about 60 characters so it isn’t cut off in results.',
    },
    {
      id: 'word_count', label: 'Enough depth (600+ words)',
      pass: words >= 600, weight: 12,
      hint: 'Add more first-hand detail: testing notes, specs, who it’s for.',
    },
    {
      id: 'headings', label: 'Clear H2 structure (2+ sections)',
      pass: h2s >= 2, weight: 8,
      hint: 'Break the review into scannable H2 sections (Verdict, Pros/Cons, Who it’s for…).',
    },
    {
      id: 'answer_first', label: 'Answer-first intro (AI Overview signal)',
      pass: answerFirst, weight: 14,
      hint: 'Open with a direct 2 to 3 sentence answer before the first section: this is what AI Overviews quote.',
    },
    {
      id: 'keyword_title', label: 'Primary keyword in the title',
      pass: hasKw ? kwInTitle : true, weight: hasKw ? 10 : 0,
      hint: 'Work your target search phrase into the title: it’s the strongest on-page ranking signal.',
    },
    {
      id: 'keyword_intro', label: 'Primary keyword in the opening',
      pass: hasKw ? kwInIntro : true, weight: hasKw ? 8 : 0,
      hint: 'Use the target phrase in the first sentence or lead: Google and AI Overviews weight it heavily.',
    },
    {
      id: 'keyword_subhead', label: 'Primary keyword in a subhead',
      pass: hasKw ? kwInSubhead : true, weight: hasKw ? 6 : 0,
      hint: 'Put the target phrase (or a close variant) in at least one H2 subheading.',
    },
    {
      id: 'internal_links', label: 'Internal links (2+)',
      pass: internalLinks >= 2, weight: 10,
      hint: 'Link to 2+ of your related reviews to build topical authority.',
    },
    {
      id: 'image_alt', label: 'Images have alt text',
      pass: images.length === 0 || imagesWithAlt >= Math.ceil(images.length / 2), weight: 8,
      hint: 'Add descriptive alt text to your in-article images.',
    },
    {
      id: 'faq', label: 'FAQ section (rich-result + AEO)',
      pass: hasFaq, weight: 12,
      hint: 'Add 3 to 5 FAQs with direct answers: strong for AI Overviews and FAQ rich results.',
    },
    {
      id: 'disclosure', label: 'Affiliate disclosure present',
      pass: hasDisclosure, weight: 8,
      hint: 'Add a visible affiliate disclosure (FTC requirement + a trust signal).',
    },
    {
      id: 'comparison_table', label: isComparison ? 'Comparison table present' : 'Comparison/spec table',
      // Only weighted for comparison/guide posts; informational for single reviews.
      pass: isComparison ? hasTable : true, weight: isComparison ? 8 : 0,
      hint: 'Add a feature/spec comparison table: tables get cited heavily in AI Overviews.',
    },
  ]

  const totalWeight = checks.reduce((s, c) => s + c.weight, 0) || 1
  const passedWeight = checks.reduce((s, c) => s + (c.pass ? c.weight : 0), 0)
  const score = Math.round((passedWeight / totalWeight) * 100)
  return { score, checks }
}
