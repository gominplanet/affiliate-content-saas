import { hashtagsFor } from '@/lib/hashtag-data'
import { writerTags } from '@/lib/hashtag-engine'
import { requestTelemetry } from '@/lib/request-telemetry'
import { NextResponse } from 'next/server'
import { descriptionLines } from '@/lib/yt-description-lines'
import { footerBlocks, sameUrl } from '@/lib/yt-description-footer'
import { clickableTitleRulesForYouTube, emphasizeOneWord } from '@/lib/clickable-titles'
import { scrubBanned, scrubTitle } from '@/lib/scrub'
import { createServerClient } from '@/lib/supabase/server'
import { fetchProductFacts } from '@/services/amazon'
import { discoverProductForVideo } from '@/lib/product-detect'
import { resolveProductLink } from '@/lib/product-link'
import { createGeniuslinkService } from '@/services/geniuslink'
import { resolveGeniuslinkYouTubeGroupId, appendAmazonSubtag, YOUTUBE_COPILOT_GROUP_NAME } from '@/lib/geniuslink-group'
import { getOrCreateAmazonGeniuslink } from '@/lib/geniuslink-cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { getDefaultSite } from '@/lib/wordpress-sites'
import { getOrCreatePassportLink, passportLinkUrl } from '@/lib/passport-links'
import { getLinkStyle } from '@/lib/link-cloak'
import { shortenBitly } from '@/lib/bitly'
import Anthropic from '@anthropic-ai/sdk'
import { createAnthropicClient } from '@/lib/anthropic'
import { YoutubeTranscript } from 'youtube-transcript'
import { recordAnthropicUsage, recordUsage, recordUsageNow } from '@/lib/ai-usage'
import { TIERS, nextTierFor, normalizeTier, type Tier } from '@/lib/tier'
import { canUsePassport } from '@/lib/feature-access'
import { spendGate } from '@/lib/ai-spend'
import { getAuthAndOwner } from '@/lib/agency-auth'
import { checkUsageCap, PRIMARY_FEATURE } from '@/lib/usage-cap'
import { introCap, withIntroNote } from '@/lib/intro-allowance'
import { subscribedAtFor } from '@/lib/intro-allowance-server'
import { scoreTitle } from '@/lib/thumbnail-score'
import { deriveProductName } from '@/lib/product-name'
import { youtubeTagsFor } from '@/lib/youtube-search-tags'
import { decryptIntegrationRow } from '@/lib/integration-secrets'
import { canUsePreview } from '@/lib/labs-preview'
import { readComparisonSlots, shortProductName, comparisonLinkLines } from '@/lib/comparison-products'
import { nameLinkStores, unconfirmedStoreWords, confirmLinkStores } from '@/lib/link-store'
import { resolveFinalUrl } from '@/lib/product-link'
import { asinFromAmazonUrl } from '@/lib/asin'
import { detectShorts } from '@/lib/shorts-detect'

/** Stores a description's product line can name (not "my blog" and the like). */
const SHOP_STORES = new Set(['Amazon', 'Walmart', 'LTK', 'TikTok Shop'])

export const maxDuration = 120

interface GearItem { name: string; url: string }
interface GearSection { title: string; items: GearItem[] }

// ── Retry wrapper for Anthropic 529 overloaded errors ────────────────────────
/**
 * Sanity-check that the Amazon product the ASIN resolves to is actually
 * what the video is about. Catches the common footgun: a user typos one
 * char of their hair-mask ASIN, MVP fetches a phone case, and writes
 * the entire description + thumbnail + tags around the phone case.
 *
 * Heuristic: tokenize product side (title + first 2 bullets) and video
 * side (title + first 400 chars of description). Strip stop words +
 * very short tokens. Require at least ONE shared meaningful token to
 * consider it a match. Returns null on match, or a list of distinguishing
 * tokens from each side on mismatch (so the error message can be specific).
 *
 * Permissive on purpose — generic words like "review", "best", "2026"
 * already get stripped, so even a one-word product noun match passes.
 * The point is to catch the dramatic mismatches (hair mask vs phone
 * case), not punish loose phrasing.
 */
function verifyAsinMatchesVideo(
  productTitle: string,
  productBullets: string[],
  videoTitle: string,
  videoDescription: string,
): { match: true } | { match: false; productWords: string[]; videoWords: string[] } {
  const STOP = new Set([
    'a','an','the','this','that','these','those','it','its','for','of','to','in','on','with','and','or','but','by','at','from',
    'is','are','was','were','be','been','being','am','do','does','did','have','has','had','will','would','could','should','can',
    'i','you','we','he','she','they','your','my','our','their','his','her','them',
    'review','reviews','reviewing','reviewed','test','tested','testing','best','top','vs','versus','any','new','old',
    'amazon','product','products','model','item','items','unboxing','demo','tutorial','guide','how','what','why','when','where',
    'video','watch','channel','subscribe','like','share','today','now','first','last','really','actually','just','also','full',
    '2024','2025','2026','2027','part','one','two','three','full','small','large','big','medium',
    // 3-letter grammatical filler — listed so lowering the length floor to 3 (to catch real
    // short product nouns like "bag", "cup", "pen", "kit", "fan", "mat", "jar", "lid") stays clean.
    'get','got','let','out','off','too','way','lot','use','put','via','per','all','not','but','was',
  ])
  const tokenize = (s: string): Set<string> => {
    const out = new Set<string>()
    for (const raw of (s || '').toLowerCase().split(/[^a-z0-9]+/)) {
      if (!raw) continue
      if (raw.length < 3) continue // 3, not 4 — so real short nouns count ("bag","cup","pen","kit","fan","mat","jar","lid","pcs")
      if (/^[a-z0-9]{10}$/.test(raw)) continue // ASIN-shaped junk
      if (/^\d+$/.test(raw)) continue
      if (STOP.has(raw)) continue
      out.add(raw)
    }
    return out
  }
  const productText = `${productTitle} ${(productBullets ?? []).slice(0, 2).join(' ')}`
  const videoText = `${videoTitle} ${(videoDescription ?? '').slice(0, 400)}`
  const productTokens = tokenize(productText)
  const videoTokens = tokenize(videoText)
  // Either side empty (e.g. Amazon scrape returned no title) — can't judge, pass.
  if (productTokens.size === 0 || videoTokens.size === 0) return { match: true }
  for (const t of productTokens) {
    if (videoTokens.has(t)) return { match: true }
  }
  return {
    match: false,
    productWords: Array.from(productTokens).slice(0, 5),
    videoWords: Array.from(videoTokens).slice(0, 5),
  }
}

/**
 * Semantic backstop for verifyAsinMatchesVideo. The word-overlap check
 * false-fires constantly on apparel + casual phrasing: a creator titles a video
 * "Green sweater" while the Amazon listing is "Men's Golf Pullover Quarter-Zip
 * Long Sleeve Sport Shirt" — zero shared words, but the SAME garment. Before we
 * block on a low-overlap verdict, ask Haiku whether the video could plausibly be
 * about the product. Returns true (plausible — don't block), false (clearly a
 * different category — block), or null (model failed → fail OPEN, don't block).
 * Cheap: ~5 output tokens, and only runs when the lexical check already failed.
 */
async function semanticAsinMatch(productTitle: string, videoTitle: string, videoDescription: string): Promise<boolean | null> {
  try {
    const anthropic = createAnthropicClient()
    const msg = await anthropic.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 5,
      system: 'You judge whether a YouTube video could plausibly be a review or feature of a given Amazon product. Creators use casual, short titles ("green sweater", "my new blender", "Mya\'s black pants") while Amazon titles are long and keyword-stuffed. A loose or casual name for the SAME kind of item is a MATCH — e.g. "green sweater" matches a green golf pullover / quarter-zip; "black pants" matches yoga leggings; "blender" matches a "Professional Countertop Smoothie Maker". Answer NO only when they are clearly DIFFERENT product categories (e.g. a phone case vs a hair mask). Reply with exactly one word: YES or NO.',
      messages: [{
        role: 'user',
        content: `Amazon product: "${productTitle}"\nVideo title: "${videoTitle}"\nVideo notes: "${(videoDescription || '').slice(0, 200)}"\n\nCould this video plausibly be about that product?`,
      }],
    })
    try { recordAnthropicUsage(msg, { userId: TELEMETRY.userId, tier: TELEMETRY.tier, feature: 'asin_match_check', model: 'claude-haiku-4-5-20251001' }) } catch { /* telemetry best-effort */ }
    const text = msg.content.filter(b => b.type === 'text').map(b => (b as { text: string }).text).join('').trim().toUpperCase()
    if (text.startsWith('YES')) return true
    if (text.startsWith('NO')) return false
    return null
  } catch {
    return null // model/network failed → don't block on a backstop we couldn't run
  }
}

// maxAttempts kept LOW + backoff capped LOW on purpose: this route runs a
// multi-agent swarm (~4 sequential Claude stages) inside a 120s function. The
// old 8 attempts × up-to-15s backoff (~70s/call) could stack across stages and
// blow the budget → the function TIMED OUT → Vercel returned a generic "Internal
// Server Error" page instead of our clean "Claude temporarily unavailable" JSON.
// 4 × ≤7s keeps the worst case well under 120s so a real Anthropic blip surfaces
// fast + clearly (and a recovered Anthropic just succeeds on retry). (2026-06-10)
async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 4): Promise<T> {
  let delay = 1500
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn()
    } catch (err) {
      const status = (err as Record<string, unknown>)?.status as number | undefined
      const msg = err instanceof Error ? err.message : String(err)
      // 2026-06-08: retry on transient upstream failures, not just 529 overloaded.
      // Anthropic SDK surfaces InternalServerError with msg="Internal Server
      // Error" and status=500. Previously bubbled raw to UI — same bug fix as
      // 61f7bc8 applied to /api/blog/generate, and 2026-06-08 to the twin
      // /api/youtube/generate-thumbnail route.
      const lower = msg.toLowerCase()
      const isTransient = status === 529 || status === 500 || status === 502 || status === 503
        || lower.includes('overloaded')
        || lower.includes('internal server error')
        || /\b5\d\d\b/.test(msg)
      if (!isTransient || attempt === maxAttempts) {
        if (isTransient) throw new Error('Claude AI is temporarily unavailable (upstream returned ' + (status || '5xx') + '). Please retry in a moment.')
        throw err
      }
      console.warn(`[anthropic-retry] transient (status=${status ?? '?'}, msg=${msg.slice(0, 80)}), attempt ${attempt}/${maxAttempts}, waiting ${delay}ms`)
      await new Promise(r => setTimeout(r, delay))
      delay = Math.min(delay * 1.5, 7000)
    }
  }
  throw new Error('Claude AI is temporarily unavailable. Please try again in a moment.')
}

// ── Agent runner helper ───────────────────────────────────────────────────────
// Telemetry context — set once at the top of POST and consumed by every
// runAgent call below, so each of the 5 swarm agents gets recorded with
// the right user/tier instead of bucketing as "unknown".
// One per request (lib/request-telemetry): a module variable was shared by
// every request on the instance, so usage was charged to whoever wrote last.
const TELEMETRY = requestTelemetry()

async function runAgent(
  anthropic: Anthropic,
  opts: { model: string; system: string; user: string; maxTokens?: number; feature: string }
): Promise<string> {
  const msg = await withRetry(() => anthropic.messages.create({
    model: opts.model,
    max_tokens: opts.maxTokens ?? 1000,
    system: opts.system,
    messages: [{ role: 'user', content: opts.user }],
  }))
  recordAnthropicUsage(msg, {
    userId: TELEMETRY.userId, tier: TELEMETRY.tier,
    feature: opts.feature, model: opts.model,
  })
  return (msg.content[0] as { type: string; text: string }).text.trim()
}

function parseJSON<T>(raw: string, fallback: T): T {
  const match = raw.match(/\{[\s\S]*\}|\[[\s\S]*\]/)
  if (!match) return fallback
  try { return JSON.parse(match[0]) as T } catch { return fallback }
}

// ── Transcript → video brief ──────────────────────────────────────────────────
// The single biggest reason Co-Pilot titles felt "unrelated to the video" is
// that the title agents never saw what the video actually SAYS — only the
// (often placeholder) original title + an optional Amazon listing. This distils
// the transcript into a tight, factual brief the downstream agents treat as
// ground truth. Haiku + a capped input keep it cheap; returns '' when there's no
// usable transcript so callers cleanly fall back to the title/description path.
async function distillVideoBrief(
  anthropic: Anthropic,
  transcript: string,
  videoTitle: string,
  niches: string,
): Promise<string> {
  const clip = (transcript || '').replace(/\s+/g, ' ').trim().slice(0, 9000)
  if (clip.length < 120) return ''
  try {
    const raw = await runAgent(anthropic, {
      model: 'claude-haiku-4-5-20251001',
      maxTokens: 450,
      feature: 'yt_meta_video_brief',
      system: 'You distil a YouTube video transcript into a tight, factual brief that a title writer will trust as ground truth. Use ONLY what is actually said — never invent, never generalise beyond the transcript. Auto-captions are messy and unpunctuated; infer the real subject anyway. Return plain text only, no preamble.',
      user: `Produce a brief from this transcript. Use EXACTLY this format:
SUBJECT: <one line — what the video is really about: the actual product, topic, or story>
MOMENTS:
- <4 to 6 concrete, specific things that actually happen or are said: real numbers, results, reactions, before/after, surprises, complaints, demos — each tight and grounded in the transcript>
VERDICT: <the creator's actual takeaway or conclusion in one line, or "none stated">

Niche: ${niches}
Original title (may be a placeholder/filename — do NOT trust it over the transcript): "${videoTitle}"

TRANSCRIPT:
${clip}`,
    })
    return raw.trim()
  } catch {
    return ''
  }
}

// ── AGENT 1: Product / Video Analyst ──────────────────────────────────────────
// In product mode this analyses an Amazon product for a review video.
// In general mode (no ASIN) this analyses the video's topic and intent
// instead — the JSON field names are reused but semantically describe
// the viewer rather than the buyer.
async function productAnalystAgent(
  anthropic: Anthropic,
  productContext: string,
  videoTitle: string,
  niches: string,
  isProduct: boolean,
): Promise<{ targetBuyer: string; topBenefits: string[]; painPoints: string[]; keywords: string[] }> {
  const raw = await runAgent(anthropic, {
    model: 'claude-haiku-4-5-20251001',
    maxTokens: 800,
    feature: 'yt_meta_product_analyst',
    system: isProduct
      ? 'You are a product research specialist. Analyse Amazon products for YouTube content. Return ONLY valid JSON.'
      : 'You are a YouTube content analyst. You break down videos by topic, intent, and the viewer they serve. Return ONLY valid JSON.',
    user: isProduct
      ? `Analyse this product for a YouTube review in the "${niches}" niche.

PRODUCT DATA:
${productContext}

VIDEO TITLE: "${videoTitle}"

Return JSON:
{
  "targetBuyer": "one sentence describing the ideal customer",
  "topBenefits": ["top 3 benefits that drive purchase decisions"],
  "painPoints": ["top 3 problems this product solves"],
  "keywords": ["10 exact search terms buyers type into YouTube/Google for this product — plain words only, no special characters"]
}`
      : `Analyse this YouTube video in the "${niches}" niche. It is NOT a product review — focus on the video's topic, story, and the viewer it serves.

VIDEO CONTEXT:
${productContext}

VIDEO TITLE: "${videoTitle}"

Return JSON (field names kept for compatibility — read them as viewer-focused):
{
  "targetBuyer": "one sentence describing the ideal viewer for this video",
  "topBenefits": ["top 3 things a viewer will learn / experience / take away"],
  "painPoints": ["top 3 questions or curiosities this video answers for the viewer"],
  "keywords": ["10 exact search terms people would type into YouTube/Google to find this kind of video — plain words only, no special characters"]
}`,
  })
  return parseJSON(raw, { targetBuyer: '', topBenefits: [], painPoints: [], keywords: [] })
}

// ── AGENT 2: Title Strategist ─────────────────────────────────────────────────
async function titleStrategistAgent(
  anthropic: Anthropic,
  productContext: string,
  videoTitle: string,
  tone: string,
  productAnalysis: { targetBuyer: string; topBenefits: string[]; painPoints: string[] },
  isProduct: boolean,
  /** The user's most recent generated titles — used as voice anchors
   *  so the title cadence matches their channel over time. */
  priorTitles?: string[] | null,
  /** Short product name extracted from the Amazon title — brand + model,
   *  no marketing fluff. Passed explicitly so the SEO rule below can be
   *  concrete ("use THIS exact name") rather than vague. */
  seoProductName?: string | null,
  /** True when a transcript-derived brief IS in productContext. When false we
   *  have NO idea what the creator did/said, so the prompt forbids inventing a
   *  first-person experience (the "My Clothes Survived a Humid 2-Week Trip"
   *  fabrication) and restricts titles to product-grounded claims. */
  hasBrief = false,
): Promise<{ best: string; alternatives: string[] }> {
  // Anti-fabrication guard for the no-transcript case (the common one until
  // SCOUT ships transcripts for drafts). Honors the standing "never fabricate
  // first person" rule — without a transcript we cannot know the creator's
  // lived experience, so titles must NOT claim one.
  const antiFabrication = hasBrief ? '' : `
0.5. NO-TRANSCRIPT MODE (CRITICAL): You do NOT have a transcript for this video — you do NOT know what the creator personally did, said, tested, or experienced. So you MUST NOT invent ANY first-person lived experience, personal story, specific trip, timeframe, or personal outcome (BANNED examples: "My Clothes Survived a Humid 2-Week Trip", "I Used It For 3 Weeks", "This Cut MY Luggage in Half", "I Stopped Doing X After…"). Inventing one is fabrication and is an automatic REJECT. Ground every title ONLY in the product's real features/benefits from the PRODUCT data — framed as a claim, a question, a comparison, or a benefit the product ENABLES ("Cusangel Vacuum Bags Can Halve Your Luggage Space — Pump Included"), never as something the creator lived through. In this mode the "Story snapshot", "Skeptic-to-believer", and "specific-result-from-my-own-use" angles are BANNED; use product-claim / question / comparison / direct-benefit angles instead.`
  const voiceAnchor = (priorTitles && priorTitles.length > 0)
    ? `\n\nUSER'S RECENT TITLES (match this cadence + hook style; do NOT copy):\n${priorTitles.map(t => `- "${t}"`).join('\n')}\n`
    : ''
  const seoRule = isProduct && seoProductName
    ? `SEO REQUIREMENT: At least 3 of the 5 titles MUST contain the exact product name "${seoProductName}" — people search YouTube for the brand + product name directly, so including it in most titles is non-negotiable for ranking. The product name can appear anywhere in the title but it must be spelled exactly as given. The remaining 1–2 titles may omit it if the hook is especially strong without it.`
    : isProduct
      ? '- Include the product name in at least 3 of the 5 titles for YouTube SEO — people search by product name and missing it hurts ranking.'
      : '- Make the video topic unmissable in the title.'
  const raw = await runAgent(anthropic, {
    model: 'claude-sonnet-4-6',
    maxTokens: 700,
    // Cost-only feature. The CAP counter `yt_meta_title_strategist` must be
    // written exactly once per SUCCESSFUL generation (recorded at the end of the
    // route), not here — the strategist runs before the content/engagement
    // agents, so counting the cap here charged failed generations and let the
    // client's overload-retry double- and triple-count. This keeps the real
    // token spend tracked without touching the cap.
    feature: 'yt_meta_title_strategist_cost',
    system: 'You are a viral YouTube title strategist. You write titles that dominate search and maximise click-through rate. Your titles READ LIKE A REAL CREATOR WROTE THEM ABOUT THIS SPECIFIC PRODUCT — never templated, never generic. Return ONLY valid JSON.',
    user: `Write 5 viral YouTube title options for this ${isProduct ? 'product review' : 'video (not a product review — it is general content)'}.

${isProduct ? 'PRODUCT' : 'VIDEO CONTEXT'}: ${productContext}
ORIGINAL TITLE: "${videoTitle}"
${isProduct ? 'TARGET BUYER' : 'TARGET VIEWER'}: ${productAnalysis.targetBuyer}
${isProduct ? 'TOP BENEFITS' : 'KEY TAKEAWAYS'}: ${productAnalysis.topBenefits.join(' • ')}
${isProduct ? 'PAIN POINTS' : 'VIEWER QUESTIONS'}: ${productAnalysis.painPoints.join(' • ')}
TONE: ${tone}

${seoRule}

CORE PRINCIPLES (do not violate):
0. RELEVANCE IS NON-NEGOTIABLE — THIS IS THE #1 FAILURE MODE. The ${isProduct ? 'PRODUCT' : 'VIDEO CONTEXT'} above may include a "WHAT ACTUALLY HAPPENS IN THIS VIDEO" section pulled from the transcript. If it's there, it is the GROUND TRUTH — every title MUST be about that exact subject and reflect a real moment from it. A title that is generic, that names a topic/product NOT in that section, or that could describe any random video, is an automatic REJECT. If the ORIGINAL TITLE disagrees with the transcript section (it may be a placeholder, a filename, or just vague), TRUST THE TRANSCRIPT, not the original title. If there is no transcript section, ground the titles in the product/video context and original title instead — but never invent a topic that isn't supported by what you were given.${antiFabrication}
1. EACH title must be GROUNDED in a SPECIFIC benefit, pain point, or moment from the analysis above${hasBrief ? '. Quote a real number, a real result, a real before/after — never generic filler' : ' — but per rule 0.5, only claims supported by the PRODUCT data, never an invented personal result'}.
2. EACH of the 5 alternatives must use a STRUCTURALLY DIFFERENT opening. If alt #1 starts with "I Tested…", #2 cannot start with "I Tried…" or "I Tested…". If #1 is a question, #2 must be a statement. The 5 titles together should read as 5 distinct creators wrote them.
3. NO TEMPLATED HOOKS. The following openings are BANNED across all 5 outputs because they've been overused: "Worth It?", "Before You Buy", "Don't Buy Until", "Real Talk", "Watch This First", "Is It Worth It?", "I Tested … for 30 Days", "The Truth About…", "What Nobody Tells You", "Here's What Happened When".
4. NEVER use the word "honest" anywhere.

5. NO HEALTH OR MEDICAL CLAIMS, in any form, including as a question. Never say or imply that a product treats, cures, prevents, relieves, boosts or supports any condition, symptom or body function. "Cut My Stress in Half", "Boost Your Energy", "Supports Testosterone" and "Can This Fix Insomnia?" are ALL forbidden. Write about the product, what it is, how it is made, what using it is like, how it compares. Never about what it does to a body.

6. NO PRICES. Never put a price, a dollar amount, a percentage off or a saving in a title, description, tag or comment. Amazon allows a price only from its own data with a time stamp, and a title or description is not updated when the price changes. Say "budget", "premium", "on sale" instead.

ALLOWED ANGLES (mix across the 5, never use the same angle twice). Every example below is deliberately free of body claims, match that:
- Specific-result hook: lead with a real number from the analysis ("I Ran This Blender For 30 Days. Here Is What Broke")
- Counter-intuitive setup: contradict an assumption ("This Budget Kettle Replaced My Espresso Setup")
- Surprised-curiosity: a thing the creator didn't expect ("I Was Wrong About Cast Iron Until I Tried This One")
- Direct-benefit headline: state the payoff plainly, about the PRODUCT ("The One Feature That Made Me Keep This Vacuum")
- Comparative / vs: contrast with an alternative ("Ninja vs Vitamix: Which One Survived My Kitchen?")
- Question grounded in the product: ("Is A Premium Pan Actually Any Different?")
- Story snapshot: ("The Week I Switched Coffee Grinders And Noticed The Difference")
- Skeptic-to-believer arc: ("I Didn't Buy The Hype About This Mattress. Then Week 3 Happened.")

${clickableTitleRulesForYouTube(5)}

- Under 100 characters each
- No ASIN, no hashtags, no emojis

Return JSON:
{
  "best": "the single strongest QUESTION title (must end with ?) — the one most likely to drive clicks AND rank for the product name",
  "alternatives": ["4 OTHER strong titles, each STRUCTURALLY DIFFERENT from each other and from 'best'"]
}${voiceAnchor}`,
  })
  return parseJSON(raw, { best: videoTitle, alternatives: [] })
}

// ── AGENT 3: SEO Researcher ───────────────────────────────────────────────────
async function seoResearcherAgent(
  anthropic: Anthropic,
  productContext: string,
  videoTitle: string,
  niches: string,
  productKeywords: string[],
  isProduct: boolean,
): Promise<{ tags: string[]; hashtags: string }> {
  const raw = await runAgent(anthropic, {
    model: 'claude-haiku-4-5-20251001',
    maxTokens: 900,
    feature: 'yt_meta_seo_researcher',
    system: 'You are a YouTube SEO expert. You suggest the keywords and hashtags buyers search for. Return ONLY valid JSON.',
    user: `Generate maximum-reach YouTube tags and hashtags for this ${isProduct ? 'product review' : 'video (not a product review — general content)'}.

${isProduct ? 'PRODUCT' : 'VIDEO CONTEXT'}: ${productContext}
VIDEO TITLE: "${videoTitle}"
CHANNEL'S USUAL TOPICS (for tone only, not for hashtags): ${niches}
KNOWN KEYWORDS: ${productKeywords.join(', ')}

RULES:
- Tags: plain text only, NO special characters (#"[]{}()), NO emojis, each tag under 30 words
${isProduct
  ? '- Hashtags: up to 8 SUGGESTED ones about THIS product only, space-separated (MVP keeps the best 3 to 5; YouTube ignores every hashtag past 15). No #ad, MVP adds it. Never a hashtag about the channel\'s other topics or a different kind of product: a flashlight review gets flashlight tags, never camera or kitchen ones. No model numbers as hashtags.\n- Mix: brand name, product type, use case, problem-solution terms'
  : '- Hashtags: up to 8 SUGGESTED niche-specific ones, space-separated (MVP keeps the best 3 to 5). Do NOT include #ad / #affiliate / #productreview: this is not a sponsored / product video.\n- Mix: topic, audience, use case, niche category'}

Return JSON:
{
  "tags": ["25 YouTube tags — plain words/phrases only, no special characters, mix of exact-match and long-tail"],
  "hashtags": "#hashtag1 #hashtag2 ... (up to 8, space-separated)"
}`,
  })
  return parseJSON(raw, { tags: [], hashtags: '' })
}

// ── AGENT 4: Content Writer ───────────────────────────────────────────────────
async function contentWriterAgent(
  anthropic: Anthropic,
  productAnalysis: { targetBuyer: string; topBenefits: string[]; painPoints: string[] },
  bestTitle: string,
  tone: string,
  niches: string,
  isProduct: boolean,
  /** The user's most recent generated descriptions — voice anchors
   *  so each new description sounds more like their channel's. */
  priorDescriptions?: string[] | null,
  /** COMPARISON VIDEO: the products' short names, in order. The description
   *  then compares them instead of describing one product. */
  comparisonNames?: string[] | null,
): Promise<{ productDescription: string }> {
  const voiceAnchor = (priorDescriptions && priorDescriptions.length > 0)
    ? `\n\nUSER'S RECENT DESCRIPTIONS (match the cadence + voice, do NOT copy):\n${priorDescriptions.map((d, i) => `── EXAMPLE ${i + 1} ──\n${d.slice(0, 400)}`).join('\n\n')}\n`
    : ''
  const raw = await runAgent(anthropic, {
    model: 'claude-haiku-4-5-20251001',
    maxTokens: 600,
    feature: 'yt_meta_content_writer',
    system: 'You are a YouTube content writer who optimises descriptions for AI answer engines (ChatGPT, Gemini, Perplexity). Return ONLY valid JSON.',
    user: `Write a ${isProduct ? 'product' : 'video'} description optimised for YouTube, Google, and AI search engines.

VIDEO TITLE: "${bestTitle}"
${isProduct ? 'TARGET BUYER' : 'TARGET VIEWER'}: ${productAnalysis.targetBuyer}
${isProduct ? 'TOP BENEFITS' : 'KEY TAKEAWAYS'}: ${productAnalysis.topBenefits.join(', ')}
${isProduct ? 'PAIN POINTS SOLVED' : 'VIEWER QUESTIONS ANSWERED'}: ${productAnalysis.painPoints.join(', ')}
TONE: ${tone}
NICHE: ${niches}

RULES:
- 3-4 sentences maximum
- ${comparisonNames && comparisonNames.length > 1
    ? `This video COMPARES ${comparisonNames.join(', ')}. Answer: What is being compared? Who is each one for? How do they differ? Name every product. Never say one wins or is the best unless the title says so.`
    : isProduct
    ? 'Answer: What is it? Who is it for? What is the #1 benefit? Is it worth buying?'
    : 'Answer: What is this video about? Who is it for? What will viewers learn or experience? Why should they keep watching?'}
- Use natural search language — write how people TALK, not how brands write
- Optimised for AI answer engines to feature in results
- No hashtags, no links, no special characters

Return JSON:
{
  "productDescription": "3-4 sentences..."
}${voiceAnchor}`,
  })
  return parseJSON(raw, { productDescription: '' })
}

// ── AGENT 5: Engagement Specialist ───────────────────────────────────────────
async function engagementAgent(
  anthropic: Anthropic,
  bestTitle: string,
  productAnalysis: { targetBuyer: string; topBenefits: string[] },
  affiliateUrl: string,
  tone: string,
  /** The user's most recent pinned comments — voice anchors so the
   *  pinned-comment voice matches their channel. */
  priorPinnedComments?: string[] | null,
): Promise<{ pinnedComment: string }> {
  const hasLink = !!affiliateUrl
  const voiceAnchor = (priorPinnedComments && priorPinnedComments.length > 0)
    ? `\n\nUSER'S RECENT PINNED COMMENTS (match the voice + hook style, do NOT copy):\n${priorPinnedComments.map((c, i) => `── EXAMPLE ${i + 1} ──\n${c.slice(0, 350)}`).join('\n\n')}\n`
    : ''
  const raw = await runAgent(anthropic, {
    model: 'claude-haiku-4-5-20251001',
    maxTokens: 400,
    feature: 'yt_meta_engagement',
    system: 'You are a YouTube engagement specialist who writes high-converting pinned comments. Return ONLY valid JSON.',
    user: `Write a pinned comment for this YouTube video that drives engagement.

VIDEO TITLE: "${bestTitle}"
${hasLink ? 'TARGET BUYER' : 'TARGET VIEWER'}: ${productAnalysis.targetBuyer}
${hasLink ? 'TOP BENEFIT' : 'KEY TAKEAWAY'}: ${productAnalysis.topBenefits[0] || 'a strong takeaway'}
${hasLink ? `AFFILIATE LINK: ${affiliateUrl}` : 'AFFILIATE LINK: (none — this is general video content, no product)'}
TONE: ${tone}

RULES:
- 2-3 punchy sentences
- Start with a hook or key insight from the video
${hasLink
  ? '- Put the affiliate link right after a short lead-in that names the product, like "Check out the [product] here:" (MVP adds which store it opens, so do not name a store yourself)\n- End with a CTA (check price, grab yours, limited stock, etc.)'
  : '- End with a CTA that drives engagement — invite a comment, ask a question, prompt a like or subscribe — never push a product link'}
- Feel human and conversational — not salesy

Return JSON:
{
  "pinnedComment": "${hasLink ? '2-3 sentence pinned comment with link' : '2-3 sentence pinned comment, no link'}..."
}${voiceAnchor}`,
  })
  return parseJSON(raw, { pinnedComment: '' })
}

// ── Main route ────────────────────────────────────────────────────────────────
export async function POST(request: Request) {
  try {
    // ── SERVICE MODE ──────────────────────────────────────────────────────
    //
    // The launch-batch worker calls this internally, off nobody's request, to
    // write the description and tags for a batch the creator set up and walked
    // away from. Same shared-secret pattern the thumbnail route and the
    // generation-job runner already use.
    //
    // WHY IT MATTERS MORE THAN IT LOOKS. The description is where the
    // affiliate link lives. Without it a batch video goes up with an empty
    // description while the CTA burned into the frame says "link in the
    // description", so the video points at nothing and earns nothing.
    const svcSecret = request.headers.get('x-mvp-service')
    const isServiceCall = !!svcSecret
      && !!process.env.CRON_SECRET
      && svcSecret === process.env.CRON_SECRET
    const svcUser = isServiceCall ? (request.headers.get('x-mvp-service-user') || '') : ''
    if (isServiceCall && !svcUser) {
      return NextResponse.json({ error: 'Service call missing identity' }, { status: 400 })
    }

    const supabase = isServiceCall
      ? (createAdminClient() as unknown as Awaited<ReturnType<typeof createServerClient>>)
      : await createServerClient()

    // 2026-06-09 Phase 2 (VA): resource reads use ownerId so VAs see the
    // owner's brand + integrations + history; usage cap + telemetry use
    // user.id so we bill the actual caller.
    let user: { id: string }
    let ownerId: string
    if (isServiceCall) {
      user = { id: svcUser }
      ownerId = request.headers.get('x-mvp-service-owner') || svcUser
    } else {
      const auth = await getAuthAndOwner(supabase)
      if (auth.error) return auth.error
      user = auth.user
      ownerId = auth.ownerId
    }

    const { asin, videoTitle, videoDescription, youtubeVideoId, skipAsinCheck = false, productOverride = null, transcript: bodyTranscript = null, comparisonProducts = null, isShort = false } = await request.json() as {
      asin?: string | null
      /** COMPARISON VIDEO (Labs): the 2 to 4 products the video compares, each
       *  an ASIN or a product link, in the creator's order. The first is the
       *  video's main product. Ignored for accounts without the preview. */
      comparisonProducts?: Array<{ input: string; label?: string }> | null
      /** SHORT MODE (Labs): YouTube says this video is a Short. Links in a
       *  Short's description and comments are not clickable, so the metadata
       *  is Short-shaped and points to the full review instead. */
      isShort?: boolean
      videoTitle: string
      videoDescription?: string
      /** Optional transcript the client already has (e.g. SCOUT fetched it from
       *  the browser IP for a draft the server can't reach). Trusted as the
       *  video's ground truth for title/description grounding when present. */
      transcript?: string | null
      /** YouTube native ID (e.g. dQw4w9WgXcQ). Used to persist
       *  generated metadata back to youtube_videos for the voice-
       *  anchor loop. Optional — generation still works without it. */
      youtubeVideoId?: string | null
      /** Set by the UI's "Generate anyway" button to bypass the ASIN-mismatch
       *  tripwire when the creator confirms the product is right (the word-overlap
       *  heuristic can false-fire on casual titles vs keyword-stuffed Amazon titles). */
      skipAsinCheck?: boolean
      /** Product details the SCOUT extension scraped client-side (the user's
       *  residential IP / logged-in Amazon session). The client passes this on a
       *  RETRY after the server-side scrape was blocked — we trust it over a
       *  re-scrape so a datacenter-IP block can't stop generation. */
      productOverride?: {
        title?: string; bullets?: string[]; description?: string
        price?: string | null; rating?: string | null; imageUrl?: string | null
      } | null
    }

    // ASIN is OPTIONAL. With a valid ASIN we treat the video as a product
    // review (Amazon scrape + affiliate URL + product-flavoured prompts).
    // Without one, we fall back to generic-video mode — same agent swarm,
    // but the prompts skip product framing and the description skips the
    // affiliate / disclosure block.
    let trimmedAsin = (asin || '').trim().toUpperCase()
    let isProduct = !!trimmedAsin && /^[A-Z0-9]{10}$/.test(trimmedAsin)
    let productDiscoverySource: 'title' | 'caller' | 'search' | 'none' = isProduct ? 'caller' : 'none'
    if (asin && asin.trim() && !isProduct) {
      return NextResponse.json({
        error: 'That looks like an ASIN but the format is wrong. Amazon ASINs are 10 characters, uppercase letters and digits.',
      }, { status: 400 })
    }
    if (!videoTitle?.trim()) {
      return NextResponse.json({ error: 'videoTitle is required' }, { status: 400 })
    }

    // ── Fetch brand + credentials (+ this video's already-resolved product
    //    link, if it was blogged) in parallel ──────────────────────────────────
    const [brandResult, intResult, videoRowResult] = await Promise.all([
      supabase
        .from('brand_profiles')
        .select('*')
        .eq('user_id', ownerId)
        .single(),
      // passport_links_enabled ships in migration 283, not yet in generated types.
      // The owner's row through the service key: a team member's own login
      // may read only their own row (migration 320).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (createAdminClient() as any)
        .from('integrations')
        .select('geniuslink_api_key,geniuslink_api_secret,amazon_associates_tag,amazon_country_tags,passport_links_enabled,tier,subscription_period_start,subscription_period_end')
        .eq('user_id', ownerId)
        .single(),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      youtubeVideoId
        ? (supabase as any)
            .from('youtube_videos')
            .select('id,product_url,transcript')
            .eq('user_id', ownerId)
            .eq('youtube_video_id', youtubeVideoId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ])

    const brand = brandResult.data as Record<string, unknown> | null
    // Geniuslink credentials on this row are encrypted at rest, and the
    // description builder below hands them to the link wrapper, so ciphertext
    // would be used as the API key and every link in the description would come
    // back unwrapped with no error to show for it.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const intRow = decryptIntegrationRow(intResult.data as any)
    // The affiliate/product link the blog already resolved for this video (stored
    // on youtube_videos.product_url at blog time). Reused so a REVIEW video keeps
    // its affiliate link + disclaimer in the YouTube description even when the
    // draft has no ASIN in the title and live discovery is unsure — exactly the
    // "any video works, no ASIN needed" promise.
    const storedProductUrl = ((videoRowResult?.data as { product_url?: string | null } | null)?.product_url || '').trim()

    // Bulletproof fallback: if no product_url is stored, pull the affiliate link
    // straight out of THIS video's published blog post (it's guaranteed present
    // for a review). This guarantees a blogged product video keeps PRODUCT mode
    // even when the YouTube draft has no ASIN/link and product_url was never set.
    let reusableProductLink = storedProductUrl
    if (!reusableProductLink) {
      const internalVideoId = (videoRowResult?.data as { id?: string | null } | null)?.id || null
      if (internalVideoId) {
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const { data: bp } = await (supabase as any)
            .from('blog_posts')
            .select('content')
            .eq('video_id', internalVideoId)
            .not('content', 'is', null)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle()
          const content = (bp?.content as string | null) || ''
          // First Geniuslink or Amazon product URL in the post = the CTA link.
          const m = content.match(/https?:\/\/(?:geni\.us|gnz\.[a-z]+|(?:[\w-]+\.)*amazon\.[a-z.]+)\/[^\s"'<>)]+/i)
          if (m) reusableProductLink = m[0]
        } catch { /* no post / not readable — fall through to live discovery */ }
      }
    }

    // Populate the module-level telemetry context that runAgent reads.
    const tier = normalizeTier(intRow?.tier)
    TELEMETRY.set({ userId: user.id, tier })

    // Co-Pilot metadata is FREE enrichment of a content piece (pricing model
    // 2026-06-15) — off the content-piece quota, bounded by the monthly
    // $-ceiling instead. Pre-flight so we never fire the 5-agent swarm when a
    // user has already blown their spend ceiling.
    const spendBlocked = await spendGate(ownerId, tier)
    if (spendBlocked) return spendBlocked

    // Hard monthly cap for Co-Pilot metadata generations — its OWN bucket,
    // counted off the `yt_meta_title_strategist` telemetry (one row per gen), so
    // it NEVER touches the blog-post / thumbnail quotas. Sits under the spend
    // ceiling as a clean, communicable number (Pro 250, Studio 100).
    // A quarter in the member's first 7 days (lib/intro-allowance).
    // The owner's: a team member's runs count in the owner's allowance (Seb,
    // 2026-12-20; lib/team-allowance), as the plan read above already is.
    const subscribedAt = await subscribedAtFor(ownerId)
    const metaCap = await checkUsageCap(
      supabase, ownerId, PRIMARY_FEATURE.metadata, introCap(TIERS[tier].metadataGensPerMonth, subscribedAt),
      intRow?.subscription_period_start ?? null, intRow?.subscription_period_end ?? null,
    )
    if (metaCap?.exceeded) {
      const nudge = nextTierFor(tier, 'metadataGensPerMonth')
      return NextResponse.json({
        error: withIntroNote(`You've used all ${metaCap.limit} Co-Pilot metadata generations this month${metaCap.resetLabel ? ` (resets ${metaCap.resetLabel})` : ''}. This is a separate allowance from your blog posts and thumbnails.${nudge?.limit ? ` ${nudge.label} includes ${nudge.limit}.` : ''}`, subscribedAt),
        capExceeded: true,
      }, { status: 429 })
    }

    const brandName = (brand?.name as string) || 'our channel'
    const authorName = (brand?.author_name as string) || ''
    const niches = ((brand?.niches as string[]) || []).join(', ') || 'consumer products'
    const tone = ((brand?.tone as string[]) || []).join(', ') || 'conversational, friendly'
    const websiteUrl = (brand?.website_url as string) || ''
    // Where brands should go to work with this creator, when that is NOT the
    // blog. Empty means "same as the blog", which is the common case and the
    // behaviour before the field existed.
    // THE MEDIA KIT IS A COLLABORATIONS PAGE. A creator who filled in a media
    // kit and no separate collaborations URL used to get the blog in the
    // "Let's Work Together" line; brands looking to work with them want the
    // kit. Order: collaborations URL, then media kit, then the blog.
    const mediaKitUrl = String((brand?.media_kit_url as string) || '').trim()
    const collabUrl = String((brand?.collab_url as string) || '').trim() || mediaKitUrl
    // Linktree / link hub: printed as its own line (below).
    const linkHubUrl = String((brand?.linktree_url as string) || '').trim()
    const contactEmail = (brand?.contact_email as string) || ''
    const contactPreference: 'website' | 'email' =
      (brand?.contact_preference as string) === 'email' ? 'email' : 'website'
    const gearSections = ((brand?.gear_sections as GearSection[]) || []).filter(s => s.title && s.items.length > 0)
    // Creator-managed custom block: appended verbatim to EVERY description
    // (their socials, discount codes, standard sign-off, etc.). Their exact
    // spacing/blank lines/emojis are preserved — it goes in as a single string
    // element so descParts.join('\n') never touches its internal formatting.
    // Trim only the outer edges so a stray leading/trailing blank line doesn't
    // add a lone separator gap.
    const customBlock = ((brand?.youtube_description_block as string) || '').replace(/^\n+/, '').replace(/\s+$/, '')

    // ── Resolve what to promote when the caller didn't pass an ASIN ───────────
    // Priority (mirrors the blog pipeline; HARD RULE = never blindly Amazon-
    // search when the creator linked the product directly):
    //   1. An Amazon /dp ASIN in the description → Amazon product treatment.
    //   2. A direct store / brand / Geniuslink in the description → promote
    //      THAT link (creators often sell off-Amazon). No Amazon search.
    //   3. Nothing usable → last-resort Amazon discovery by product name.
    let storeUrl: string | null = null          // a non-Amazon product link to promote
    let storeAlreadyGenius = false               // already a geni.us link → keep as-is

    // ── COMPARISON VIDEO (Labs) ────────────────────────────────────────────────
    // The creator said, before generating, that this video compares 2 to 4
    // products. Every one is resolved to an Amazon ASIN here, up front: a
    // comparison that silently lost a product would publish a description
    // with a link missing and titles about the wrong set. The first product
    // becomes the video's main product, so everything built for one product
    // (the product_url, the main link, the thumbnail memory) keeps working.
    type ComparisonItem = {
      asin: string; label: string; title: string; bullets: string[]
      price: string | null; rating: string | null; imageUrl: string | null
      link: string; linkNote: string | null
    }
    let comparison: ComparisonItem[] | null = null
    if (Array.isArray(comparisonProducts) && comparisonProducts.length > 0 && canUsePreview('comparison', tier)) {
      const { slots, error } = readComparisonSlots(comparisonProducts)
      if (error) return NextResponse.json({ error, comparisonError: true }, { status: 400 })
      const resolved: Array<{ asin: string; label: string }> = []
      for (const sl of slots) {
        let a = sl.asin
        if (!a && sl.url) {
          try { a = asinFromAmazonUrl(await resolveFinalUrl(sl.url)) } catch { a = null }
        }
        if (!a) {
          return NextResponse.json({
            error: `Could not find the Amazon product behind ${sl.url}. Paste that product's ASIN or its amazon.com link instead. Nothing was generated.`,
            comparisonError: true,
          }, { status: 400 })
        }
        if (!resolved.some((r) => r.asin === a)) resolved.push({ asin: a, label: sl.label })
      }
      if (resolved.length < 2) {
        return NextResponse.json({ error: 'Two of those links are the same product. A comparison needs at least 2 different products. Nothing was generated.', comparisonError: true }, { status: 400 })
      }
      comparison = resolved.map((r) => ({ asin: r.asin, label: r.label, title: '', bullets: [], price: null, rating: null, imageUrl: null, link: '', linkNote: null }))
      trimmedAsin = resolved[0].asin
      isProduct = true
      productDiscoverySource = 'caller'
    }
    const shortMode = isShort === true && canUsePreview('shorts_mode', tier)

    if (!isProduct) {
      // Append the reused product link (from product_url or the blog post) so a
      // REVIEW keeps product mode (affiliate link + disclaimer) even when the
      // YouTube draft has no link.
      const descForResolution = `${videoDescription || ''}\n${reusableProductLink}`.trim()
      const link = await resolveProductLink(videoTitle, descForResolution)
      if (link.kind === 'amazon') {
        trimmedAsin = link.asin
        isProduct = true
        productDiscoverySource = 'search'
      } else if (link.kind === 'store') {
        storeUrl = link.url
        storeAlreadyGenius = link.alreadyGeniuslink
      } else {
        // A "Bose QC Ultra review" with no link anywhere still deserves the
        // product treatment — Haiku decides if it's a buyable product, then
        // we scrape Amazon search for the ASIN. Failures fall back to general.
        const discovered = await discoverProductForVideo(videoTitle, videoDescription || '', { userId: user.id, tier })
        if (discovered.asin) {
          trimmedAsin = discovered.asin
          isProduct = true
          productDiscoverySource = discovered.source === 'search' ? 'search' : discovered.source
        }
      }
    }

    // ── Fetch product + build affiliate URL (product mode only) ────────────────
    let product: { asin: string; title: string; bullets: string[]; description: string; price: string | null; rating: string | null; imageUrl: string | null } = {
      asin: trimmedAsin || '', title: videoTitle, bullets: [], description: '', price: null, rating: null, imageUrl: null,
    }
    let affiliateUrl = ''
    let geniuslinkUsed = false
    let geniuslinkError: string | null = null
    let passportUsed = false
    let bitlyUsed = false
    // The creator's ONE chosen Link style, so YT descriptions match every other
    // surface. The passport branch below already gates on the same enabled+tier
    // condition getLinkStyle uses; this drives the Geniuslink/Bitly/Direct split.
    const ytStyle = await getLinkStyle(supabase, ownerId)

    if (isProduct) {
      if (productOverride && productOverride.title && productOverride.title.trim()) {
        // SCOUT extension already fetched the product on the user's residential
        // IP — trust it instead of re-scraping (which the server can't reach).
        product = {
          asin: trimmedAsin,
          title: productOverride.title.trim(),
          bullets: Array.isArray(productOverride.bullets) ? productOverride.bullets.filter(b => typeof b === 'string') : [],
          description: typeof productOverride.description === 'string' ? productOverride.description : '',
          price: productOverride.price ?? null,
          rating: productOverride.rating ?? null,
          imageUrl: productOverride.imageUrl ?? null,
        }
      } else {
        try {
          product = await fetchProductFacts(trimmedAsin)
        } catch {
          product = { asin: trimmedAsin, title: videoTitle, bullets: [], description: '', price: null, rating: null, imageUrl: null }
        }
      }

      // 2026-06-09: ASIN-mismatch tripwire. Block early if the fetched
      // Amazon product clearly isn't what the video is about — saves the
      // agent-swarm token cost AND prevents the worst-case footgun
      // (publishing a phone-case description on a hair-mask video). Only
      // runs when we got a real product back from Amazon — when the
      // scrape returns the videoTitle as a fallback, the heuristic
      // would always match itself and the check is moot. Only enforced
      // when the user EXPLICITLY supplied the ASIN; auto-discovered
      // ASINs (via title search) trust the discovery's match score.
      if (
        !skipAsinCheck
        // A comparison's title names several products, so no single one matches it.
        && !comparison
        && productDiscoverySource === 'caller'
        && product.title
        && product.title !== videoTitle
      ) {
        const verdict = verifyAsinMatchesVideo(
          product.title,
          product.bullets,
          videoTitle,
          videoDescription || '',
        )
        if (!verdict.match) {
          // Low word-overlap is NOT proof of a mismatch — a casual title
          // ("Green sweater") shares zero words with a keyword-stuffed Amazon
          // listing ("Men's Golf Pullover Quarter-Zip Sport Shirt") even when
          // it's the SAME item. Before blocking, ask a cheap model whether the
          // video could plausibly be about the product; only stop on a confident
          // "different category". null (model unavailable) → trust the creator.
          const plausible = await semanticAsinMatch(product.title, videoTitle, videoDescription || '')
          if (plausible === false) {
            return NextResponse.json({
              error:
                `That ASIN (${trimmedAsin}) points to "${product.title.slice(0, 80)}", which doesn't seem to match your video. ` +
                `Distinctive words in the product: ${verdict.productWords.join(', ')}. ` +
                `Distinctive words in your video: ${verdict.videoWords.join(', ')}. ` +
                `Double-check the ASIN in your title: one wrong character can land you on a totally different product.`,
              asinMismatch: true,
              productTitle: product.title,
              productWords: verdict.productWords,
              videoWords: verdict.videoWords,
            }, { status: 422 })
          }
        }
      }

      // Empty-scrape guard (2026-06-26). The mismatch tripwire above only fires
      // when Amazon returned a REAL product (title !== videoTitle). When the
      // scrape comes back with NOTHING usable — no bullets, no description, and
      // the title still the raw video title — we have zero real product data to
      // ground on, and the writer will HALLUCINATE a plausible-but-wrong product
      // from the bare filename (e.g. "Clear with black" → a "clear storage
      // organizer" when the video is actually Christmas ornaments). Refuse
      // instead of fabricating. The usual cause is Amazon rate-limiting the
      // server IP, so a retry typically succeeds. skipAsinCheck overrides.
      const scrapeEmpty =
        !skipAsinCheck &&
        !!trimmedAsin &&
        product.bullets.length === 0 &&
        !product.description &&
        (!product.title || product.title === videoTitle)
      if (scrapeEmpty) {
        return NextResponse.json({
          error:
            `MVP could not get the product details for ASIN ${trimmedAsin} from Amazon's Creators API ` +
            `or Keepa just now. Rather than guess at the product and write the wrong thing, we stopped. ` +
            `Hit Regenerate in a moment. If it keeps failing, double-check the ASIN in your title.`,
          scrapeFailed: true,
          // Which product failed, so the page's SCOUT retry fetches THAT one:
          // in a comparison it is the first compared product, not the card's.
          asin: trimmedAsin,
        }, { status: 422 })
      }

      // 2026-06-09: YT Co-Pilot routes EVERY description link to the
      // per-user "MVP-YOUTUBE" Geniuslink group — never the per-site
      // group used by /api/blog/generate. The split lets the creator
      // tell at a glance whether a click came from a YouTube
      // description (MVP-YOUTUBE) or from a blog post (their site's
      // own group, e.g. "gominreviews.com"). Per-video earnings still
      // attribute via ascsubtag={youtubeVideoId} so Amazon Associates
      // shows revenue per video too.
      const linkNote = youtubeVideoId
        ? `${youtubeVideoId} | ${YOUTUBE_COPILOT_GROUP_NAME}`
        : (product.title || videoTitle)
      // The destination carries the creator's Associates tag from the start.
      // It used to be added only on the Bitly and direct branches, so the URL
      // handed to Geniuslink was untagged: if that creator's Geniuslink account
      // has no Amazon affiliate settings of its own, every click through the
      // wrapped link earned nothing, and nothing on screen said so. Geniuslink
      // overrides the tag when it is configured to, which is what a Geniuslink
      // user expects; this only decides what happens when it is not.
      const taggedBase = intRow?.amazon_associates_tag
        ? `https://www.amazon.com/dp/${trimmedAsin}?tag=${intRow.amazon_associates_tag}`
        : `https://www.amazon.com/dp/${trimmedAsin}`
      const subtaggedDest = appendAmazonSubtag(taggedBase, youtubeVideoId)
      affiliateUrl = subtaggedDest

      // Passport Links (geo-routing) takes priority when on: one link that sends
      // each viewer to their own country's Amazon. The video id is baked into the
      // short code as the source, so the link stays clean (no ?s= tail) while our
      // click analytics still tag the source and it rides through to Amazon as the
      // per-video ascsubtag, preserving per-video earnings attribution.
      // Gate on tier too, not just the enabled flag: a user who turned Passport
      // on while eligible and later downgraded keeps the flag, but Passport is
      // Studio + Pro only.
      if (intRow?.passport_links_enabled && canUsePassport(tier)) {
        try {
          const site = await getDefaultSite(supabase, ownerId)
          const siteId = site && site.id !== 'legacy' ? site.id : null
          const code = await getOrCreatePassportLink(createAdminClient(), ownerId, siteId, { asin: trimmedAsin, label: product.title || videoTitle, source: youtubeVideoId || null })
          if (code) {
            affiliateUrl = passportLinkUrl(code)
            passportUsed = true
          }
        } catch (e) { console.warn('[generate-metadata] passport link skipped:', e instanceof Error ? e.message : e) }
      }

      // getLinkStyle read the same row, so its keys stand in when the local read
      // came back without them. One missing key here is the difference between a
      // geni.us link and a bare Amazon URL in a published description.
      const gKey = (intRow?.geniuslink_api_key as string | null) || ytStyle.geniuslinkKey
      const gSecret = (intRow?.geniuslink_api_secret as string | null) || ytStyle.geniuslinkSecret
      if (!passportUsed && ytStyle.style === 'geniuslink' && gKey && gSecret) {
        const groupId = await resolveGeniuslinkYouTubeGroupId({
          supabase,
          userId: ownerId,
          apiKey: gKey,
          apiSecret: gSecret,
        })
        try {
          const genius = createGeniuslinkService(gKey, gSecret)
          // Cache-first by ASIN: reuse a previously-minted geni.us code instantly
          // when we have one, so Geniuslink's flaky/slow create API is only ever
          // hit the first time we see a product. Every re-review / Regenerate of
          // the same ASIN then ships a geni.us link with no live dependency.
          const { url } = await getOrCreateAmazonGeniuslink({
            userId: ownerId,
            asin: trimmedAsin,
            destination: subtaggedDest,
            service: genius,
            groupId: groupId ?? undefined,
            note: linkNote,
          })
          affiliateUrl = url
          geniuslinkUsed = true
        } catch (err) {
          geniuslinkError = err instanceof Error ? err.message : String(err)
          console.error('[generate-metadata] Geniuslink failed:', geniuslinkError)
        }
      }
      // Bitly style → shorten the tagged link (no geo-routing, but the creator's
      // chosen shortener + click stats). Runs only when Passport/Geniuslink didn't.
      if (!passportUsed && !geniuslinkUsed && ytStyle.style === 'bitly' && ytStyle.bitlyToken) {
        const base = subtaggedDest
        const short = await shortenBitly(ytStyle.bitlyToken, base)
        affiliateUrl = short || base
        bitlyUsed = true
      }
      if (!passportUsed && !geniuslinkUsed && !bitlyUsed && intRow?.amazon_associates_tag) {
        affiliateUrl = subtaggedDest // already carries the tag and the ascsubtag
        // Keep the Geniuslink error visible — fallback to Associates is
        // safe revenue-wise but the user should still know their geni.us
        // link wasn't built so they can investigate (expired keys, group
        // not enabled, etc.). If Geniuslink wasn't configured at all,
        // there's no error to surface and we stay quiet.
        if (geniuslinkError) {
          geniuslinkError = `Geniuslink call failed: ${geniuslinkError}. Used your Amazon Associates tag as fallback.`
        }
      } else if (passportUsed) {
        // A Passport link was built, so "no affiliate link configured" would be
        // wrong. But a Passport link is only worth having if a tag exists for
        // the country it lands in: buildPassportDestination sends the visitor to
        // their local store with the local tag, falls back to the US store with
        // the default tag, and if NEITHER exists it sends them to Amazon with no
        // tag at all. The link works, the viewer buys, the creator earns
        // nothing, and every screen says Passport is on.
        //
        // That is the worst shape a bug can have here, so it is said plainly.
        const countryTags = (intRow?.amazon_country_tags as Record<string, string> | null) ?? {}
        const hasAnyTag = !!String(intRow?.amazon_associates_tag ?? '').trim()
          || Object.values(countryTags).some((t) => String(t ?? '').trim())
        if (!hasAnyTag) {
          geniuslinkError = geniuslinkError
            || 'Your Passport link was created, but you have no Amazon Associates tag saved, so it sends people to Amazon untagged and earns you nothing. Add your tag in Brand Profile → Affiliate Link Routing.'
        }
      } else if (!geniuslinkUsed && !intRow?.amazon_associates_tag) {
        geniuslinkError = geniuslinkError || 'No affiliate link configured. Add Geniuslink or an Amazon Associates tag in Brand Profile → Affiliate Link Routing'
      }
    } else if (storeUrl) {
      // Non-Amazon direct store / brand link the creator put in the
      // description. Geniuslink wraps ANY destination (not Amazon-only), so
      // we still get tracking. If it's already a geni.us link, keep it.
      const storeKey = (intRow?.geniuslink_api_key as string | null) || ytStyle.geniuslinkKey
      const storeSecret = (intRow?.geniuslink_api_secret as string | null) || ytStyle.geniuslinkSecret
      if (storeAlreadyGenius) {
        affiliateUrl = storeUrl
        geniuslinkUsed = true
      } else if (ytStyle.style === 'geniuslink' && storeKey && storeSecret) {
        // YT Co-Pilot path → MVP-YOUTUBE group (see Amazon branch above).
        const linkNote = youtubeVideoId
          ? `${youtubeVideoId} | ${YOUTUBE_COPILOT_GROUP_NAME}`
          : videoTitle
        const groupId = await resolveGeniuslinkYouTubeGroupId({
          supabase,
          userId: ownerId,
          apiKey: storeKey,
          apiSecret: storeSecret,
        })
        try {
          const genius = createGeniuslinkService(storeKey, storeSecret)
          affiliateUrl = await genius.createLink(storeUrl, videoTitle, {
            groupId: groupId ?? undefined,
            note: linkNote,
          })
          geniuslinkUsed = true
        } catch (err) {
          geniuslinkError = err instanceof Error ? err.message : String(err)
          console.error('[generate-metadata] Geniuslink (store link) failed:', geniuslinkError)
          affiliateUrl = storeUrl // still promote the real product link
        }
      } else if (ytStyle.style === 'bitly' && ytStyle.bitlyToken) {
        const short = await shortenBitly(ytStyle.bitlyToken, storeUrl)
        affiliateUrl = short || storeUrl
      } else {
        affiliateUrl = storeUrl
      }
    }

    // ── COMPARISON: every product's details and its own link ──────────────────
    // The first product went through the normal path above. The others get
    // the same link style the first one actually got (Passport, Geniuslink,
    // Bitly or the tagged Amazon link), each with its own ASIN and the video
    // id, so every product earns and each click says which product it was.
    // A product whose link fell back to another style says so in linkNote.
    if (comparison) {
      comparison[0] = { ...comparison[0], title: product.title, bullets: product.bullets, price: product.price, rating: product.rating, imageUrl: product.imageUrl, link: affiliateUrl }
      const tag = String(intRow?.amazon_associates_tag || '').trim()
      const linkForAsin = async (a: string, label: string): Promise<{ link: string; note: string | null }> => {
        const dest = appendAmazonSubtag(tag ? `https://www.amazon.com/dp/${a}?tag=${tag}` : `https://www.amazon.com/dp/${a}`, youtubeVideoId)
        if (passportUsed) {
          try {
            const site = await getDefaultSite(supabase, ownerId)
            const code = await getOrCreatePassportLink(createAdminClient(), ownerId, site && site.id !== 'legacy' ? site.id : null, { asin: a, label, source: youtubeVideoId || null })
            if (code) return { link: passportLinkUrl(code), note: null }
          } catch { /* said below */ }
          return { link: dest, note: 'The Passport link could not be made, so this one is your tagged Amazon link.' }
        }
        if (geniuslinkUsed) {
          const gk = (intRow?.geniuslink_api_key as string | null) || ytStyle.geniuslinkKey
          const gs = (intRow?.geniuslink_api_secret as string | null) || ytStyle.geniuslinkSecret
          if (gk && gs) {
            try {
              const groupId = await resolveGeniuslinkYouTubeGroupId({ supabase, userId: ownerId, apiKey: gk, apiSecret: gs })
              const { url } = await getOrCreateAmazonGeniuslink({
                userId: ownerId, asin: a, destination: dest, service: createGeniuslinkService(gk, gs),
                groupId: groupId ?? undefined, note: youtubeVideoId ? `${youtubeVideoId} | ${YOUTUBE_COPILOT_GROUP_NAME}` : label,
              })
              return { link: url, note: null }
            } catch { /* said below */ }
          }
          return { link: dest, note: 'The geni.us link could not be made, so this one is your tagged Amazon link.' }
        }
        if (bitlyUsed && ytStyle.bitlyToken) {
          const short = await shortenBitly(ytStyle.bitlyToken, dest)
          return short ? { link: short, note: null } : { link: dest, note: 'Bitly did not shorten this one, so it is your tagged Amazon link.' }
        }
        return { link: dest, note: null }
      }
      const rest = await Promise.all(comparison.slice(1).map(async (c) => {
        let p: { title: string; bullets: string[]; price: string | null; rating: string | null; imageUrl: string | null } =
          { title: c.asin, bullets: [], price: null, rating: null, imageUrl: null }
        try {
          const got = await fetchProductFacts(c.asin)
          p = { title: got.title || c.asin, bullets: got.bullets ?? [], price: got.price ?? null, rating: got.rating ?? null, imageUrl: got.imageUrl ?? null }
        } catch { /* the ASIN still gets its link; its title stays the ASIN, and the page shows that */ }
        const l = await linkForAsin(c.asin, p.title)
        return { ...c, ...p, link: l.link, linkNote: l.note }
      }))
      comparison = [comparison[0], ...rest]
    }

    // WHAT THE CREATOR CHOSE vs WHAT THIS DESCRIPTION GOT.
    //
    // Every style can fall back quietly: a Passport mint returns null, a
    // Geniuslink call throws or is skipped because the stored style says
    // something else, a Bitly shorten comes back empty. Each fallback publishes
    // a working link, so nothing looks broken, and Co-Pilot showed a green
    // "Associates link ✓" over a link the creator never picked. The chosen style
    // is a promise about every link MVP builds, so when this description could
    // not keep it, it says so here rather than letting the creator find out in a
    // published description weeks later.
    const linkStyleUsed: 'passport' | 'geniuslink' | 'bitly' | 'direct' =
      passportUsed ? 'passport' : geniuslinkUsed ? 'geniuslink' : bitlyUsed ? 'bitly' : 'direct'
    const STYLE_LABEL: Record<string, string> = {
      passport: 'Passport Links', geniuslink: 'Geniuslink', bitly: 'Bitly', direct: 'Direct',
    }
    const GOT_LABEL: Record<string, string> = {
      passport: 'a Passport link', geniuslink: 'a geni.us link',
      bitly: 'a Bitly short link', direct: 'a plain tagged Amazon link',
    }
    let geniuslinkSkippedByStyle = false
    // True when the creator's chosen style was actually delivered. Separates
    // "your setup is working and here is a detail" from "we could not build the
    // link you asked for", which the UI must not render the same way.
    let linkStyleHonoured = false
    const hasGeniuslinkKeys = !!((intRow?.geniuslink_api_key || ytStyle.geniuslinkKey)
      && (intRow?.geniuslink_api_secret || ytStyle.geniuslinkSecret))
    if (affiliateUrl && !geniuslinkError && ytStyle.style !== linkStyleUsed) {
      // A failure inside the chosen style (the mint or the API call did not come
      // back) reads differently from "your style points somewhere else", so the
      // creator is not sent to check credentials that are fine.
      geniuslinkSkippedByStyle = true
      geniuslinkError =
        `Your link style is ${STYLE_LABEL[ytStyle.style]}, but this description got ${GOT_LABEL[linkStyleUsed]}. `
        + (ytStyle.style === 'passport'
          ? 'The Passport link could not be created just now. Hit Regenerate, and check Brand Profile → Affiliate Link Routing if it keeps happening.'
          : ytStyle.style === 'bitly'
            ? 'The Bitly shorten did not come back. Hit Regenerate, and check your Bitly connection in Brand Profile → Affiliate Link Routing if it keeps happening.'
            : 'Hit Regenerate, and check Brand Profile → Affiliate Link Routing if it keeps happening.')
    } else if (affiliateUrl && !geniuslinkError && !geniuslinkUsed && hasGeniuslinkKeys) {
      // NOTHING IS WRONG HERE. The creator picked a style, MVP delivered that
      // style, and their old Geniuslink keys are simply idle because this style
      // does not use them. Worth mentioning once, because a paid service
      // sitting unused is worth knowing about.
      //
      // It used to be phrased and rendered exactly like the failure above: an
      // amber box, a warning triangle, opening with "Geniuslink not used", and
      // closing by telling them to go and change the setting. For a creator who
      // deliberately moved to Passport and left the keys behind, that fires on
      // EVERY generation, for ever, and reads as "your links are broken". One
      // did read it that way and reported the product as still wrong.
      //
      // So it now leads with what was used rather than what was not, drops the
      // instruction to change a setting that is already correct, and is flagged
      // as honoured so the UI can render it as information instead of alarm.
      geniuslinkSkippedByStyle = true
      linkStyleHonoured = true
      geniuslinkError = ytStyle.style === 'direct'
        ? 'This description uses a plain tagged Amazon link, which is your Direct link style. Your saved Geniuslink keys are not used by that style.'
        : `This description uses ${GOT_LABEL[linkStyleUsed]}, which is your ${STYLE_LABEL[ytStyle.style]} setting working as chosen. Your saved Geniuslink keys are not used by this style.`
    }

    // Build subject context for the agent swarm. In product mode this is
    // the Amazon scrape; in general mode it's the video's own metadata.
    // ── Ground the metadata in what the video ACTUALLY says ───────────────────
    // Resolve the transcript — the real "what is this video about" signal the
    // title agents were missing. Priority: client-supplied (SCOUT can grab it
    // from the browser IP for a draft the server can't reach) → cached on the
    // row → best-effort scraper (free, no API-quota cost; often IP-blocked on
    // servers, so a bonus not a guarantee). Whatever we get is cached back so
    // re-runs + the thumbnail path reuse it.
    const anthropic = createAnthropicClient()
    let videoTranscript = (bodyTranscript || '').trim()
    if (!videoTranscript) {
      videoTranscript = (((videoRowResult?.data as { transcript?: string | null } | null)?.transcript) || '').trim()
    }
    if (!videoTranscript && youtubeVideoId) {
      try {
        const segs = await YoutubeTranscript.fetchTranscript(youtubeVideoId, { lang: 'en' })
        const t = segs.map((s: { text: string }) => s.text).join(' ').trim()
        if (t.length >= 40) {
          videoTranscript = t
          try {
            await (supabase as any).from('youtube_videos')
              .update({ transcript: t }).eq('user_id', ownerId).eq('youtube_video_id', youtubeVideoId)
          } catch { /* cache-back is best-effort */ }
        }
      } catch { /* scraper blocked / no captions — degrade to title+description */ }
    }
    // NO PRODUCT AND NOTHING TO GO ON: stop and ask, never guess. With no
    // product found and no transcript, the only thing left to write from is
    // the title, and a product name like "EZbomb" (a spice) came back as a
    // video about explosives. The creator is asked which product it is, or
    // can say it is not about one ("Generate without a product").
    if (!isProduct && !videoTranscript.trim() && !skipAsinCheck) {
      return NextResponse.json({
        error: 'MVP could not tell which product this video is about, and it has no transcript to go on, so it stopped rather than guess from the title. Set the product above (paste its ASIN or Amazon link), or press Generate without a product if this video is not about one.',
        needsProduct: true,
      }, { status: 422 })
    }
    const videoBrief = await distillVideoBrief(anthropic, videoTranscript, videoTitle, niches)
    const briefBlock = videoBrief
      ? `WHAT ACTUALLY HAPPENS IN THIS VIDEO — from its transcript. Treat this as GROUND TRUTH: the title and description MUST reflect THIS. If the original title disagrees with it (e.g. it's a placeholder or filename), trust the transcript.\n${videoBrief}`
      : ''

    const productContext = comparison
      ? [
          briefBlock,
          `COMPARISON VIDEO: this video compares ${comparison.length} products, in this order. Name them, compare them, and treat them as equals. NEVER say one is the winner, the best or the one to buy unless WHAT ACTUALLY HAPPENS IN THIS VIDEO says the creator picked it. Titles should be comparison titles that name at least two of the products ("Brand A vs Brand B").`,
          ...comparison.map((c, i) => [
            `PRODUCT ${i + 1}${c.label ? ` (${c.label})` : ''}: ${c.title}`,
            c.rating ? `Rating: ${c.rating}/5` : '',
            c.bullets.length ? `Features:\n${c.bullets.slice(0, 4).map(b => `- ${b.slice(0, 180)}`).join('\n')}` : '',
          ].filter(Boolean).join('\n')),
          videoDescription ? `Video context: "${videoDescription.slice(0, 200)}"` : '',
        ].filter(Boolean).join('\n\n')
      : isProduct
      ? [
          briefBlock,
          product.title ? `Product: ${product.title}` : '',
          product.rating ? `Rating: ${product.rating}/5` : '',
          product.bullets.length ? `Features:\n${product.bullets.map(b => `- ${b}`).join('\n')}` : '',
          product.description ? `Description: ${product.description}` : '',
          videoDescription ? `Video context: "${videoDescription.slice(0, 200)}"` : '',
        ].filter(Boolean).join('\n')
      : [
          briefBlock,
          `(General video — no Amazon product attached. Build metadata around the video's topic.)`,
          `Video title: ${videoTitle}`,
          videoDescription ? `Video description / notes: "${videoDescription.slice(0, 800)}"` : '',
        ].filter(Boolean).join('\n')

    // A SHORT is titled and described like one: the same product facts, a
    // different shape. Said first so every agent reads it.
    const shortNote = shortMode
      ? 'THIS IS A YOUTUBE SHORT (vertical, under 3 minutes, watched in the Shorts feed). Titles must be under 50 characters, punchy and specific. The description is 2 short sentences at most.'
      : ''
    const agentContext = shortNote ? `${shortNote}\n\n${productContext}` : productContext

    // ── Voice anchors: pull this user's 2 most-recently-generated YT
    // metadata blocks so the title / description / pinned-comment
    // agents below match their channel voice over time. Excludes the
    // current video (would self-mirror on re-runs).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: priorMetaRows } = await supabase
      .from('youtube_videos')
      .select('generated_title,generated_description,generated_pinned_comment,youtube_video_id')
      .eq('user_id', ownerId)
      .not('metadata_generated_at', 'is', null)
      .neq('youtube_video_id', youtubeVideoId ?? '__none__')
      .order('metadata_generated_at', { ascending: false })
      .limit(2)
    const priorRows = (priorMetaRows as Array<{
      generated_title: string | null
      generated_description: string | null
      generated_pinned_comment: string | null
    }> | null) ?? []
    const priorTitles = priorRows.map(r => r.generated_title || '').filter(Boolean)
    const priorDescriptions = priorRows.map(r => r.generated_description || '').filter(Boolean)
    const priorPinnedComments = priorRows.map(r => r.generated_pinned_comment || '').filter(Boolean)

    // ── SWARM PHASE 1: Product Analyst + SEO Researcher run in parallel ────────
    // (anthropic client created above, before the transcript brief)

    // Extract a clean "brand + product name" from the keyword-stuffed Amazon
    // title for SEO anchoring in the title strategist. Shoppers search YouTube
    // for the brand + product name directly ("Xprite 42 LED Rooftop Beacon
    // Strobe Light Bar"), so most titles should carry it verbatim. Uses the
    // SAME shared helper as the blog title/H1 rules (lib/product-name.ts): it
    // strips storefront scaffolding ("Xprite Store" → "Xprite"), cuts at the
    // first use-case/connector word, and caps the length — so a YouTube title
    // and its matching blog post name the product identically.
    // A comparison is searched as "A vs B": the names of the products joined,
    // the first two when all of them would make the title too long.
    const comparisonNames = comparison
      ? comparison.map((c) => deriveProductName(c.title).canonical || shortProductName(c.title, 30))
      : null
    const seoProductName: string | null = comparisonNames
      ? (comparisonNames.join(' vs ').length <= 60 ? comparisonNames.join(' vs ') : comparisonNames.slice(0, 2).join(' vs '))
      : isProduct && product.title
      ? (deriveProductName(product.title).canonical || null)
      : null

    const [productAnalysis, seoData] = await Promise.all([
      productAnalystAgent(anthropic, agentContext, videoTitle, niches, isProduct),
      seoResearcherAgent(anthropic, agentContext, videoTitle, niches, [], isProduct),
    ])
    // THE HASHTAG ENGINE picks the description hashtags (lib/hashtag-engine):
    // 3 to 5, never near YouTube's 15 (past it YouTube ignores them all). The
    // researcher's are suggestions; your results, trends, the brand and the
    // category decide. A product video keeps #ad first, the disclosure.
    {
      const pick = await hashtagsFor({
        platform: shortMode ? 'youtube_short' : 'youtube',
        text: [videoTitle, seoProductName, product.title, agentContext.slice(0, 1500)].filter(Boolean).join('\n'),
        // What the video is about: its title and the product, where its
        // category is read from (never the channel's niche).
        about: [videoTitle, seoProductName, product.title].filter(Boolean).join('\n'),
        brand: isProduct ? (product.title || seoProductName) : null,
        niches: niches.split(',').map((n) => n.trim()).filter(Boolean),
        writer: writerTags(String(seoData.hashtags || '')),
        userId: ownerId,
      })
      seoData.hashtags = [isProduct ? '#ad' : '', ...pick.tags.map((t) => t.tag)].filter(Boolean).join(' ')
    }
    // THE TAGS FIELD FROM REAL YOUTUBE SEARCHES (lib/youtube-search-tags; Seb,
    // 2026-10-20: "build from what people actually type into YouTube search
    // boxes ... and keep only the ones that match the video"). The writer's
    // tags follow only when they are about the video. When YouTube does not
    // answer in time, the writer's that are about the video and what the
    // product is; never a tag that is not about the video. tagsResearch says which.
    const writerTagList: string[] = Array.isArray(seoData.tags) ? seoData.tags.map((t: unknown) => String(t)) : []
    const tagsResearch = await youtubeTagsFor(createAdminClient(), { videoTitle, productTitle: product.title || null, productName: seoProductName, text: agentContext.slice(0, 4000), writer: writerTagList })
    seoData.tags = tagsResearch.tags

    // ── SWARM PHASE 2: Title + Content + Engagement run in parallel ───────────
    // (Title strategist gets product analysis context; content + engagement agents get title)
    const titleResult = await titleStrategistAgent(
      anthropic, agentContext, videoTitle, tone, productAnalysis, isProduct, priorTitles, seoProductName, !!videoBrief,
    )

    // ── Internal title scoring (Phase 2 / Track A) ────────────────────────────
    // The swarm proposes a "best" + 4 alternatives, but that pick is an
    // unscored LLM guess. Score all 5 candidates on CTR-predictive factors
    // (curiosity, clarity, keyword-near-front, ≤60 chars) and promote the
    // strongest. Runs BEFORE the content + engagement agents so the
    // description and pinned comment are built around the title we actually
    // ship. Best-effort: scoreTitle returns null on failure, so a total
    // scoring failure leaves the swarm's own pick untouched.
    const titleKeyword = productAnalysis.keywords?.[0]
    let titleScores: Array<{ title: string; score: number; verdict: string }> = []
    {
      const candidates = Array.from(
        new Set([titleResult.best, ...titleResult.alternatives].map(t => (t || '').trim()).filter(Boolean)),
      )
      const scored = await Promise.all(
        candidates.map(async title => ({ title, s: await scoreTitle(title, { keyword: titleKeyword, ctx: { userId: user.id, tier } }) })),
      )
      const ranked = scored
        .filter(r => r.s !== null)
        .sort((a, b) => (b.s?.score ?? 0) - (a.s?.score ?? 0))
      if (ranked.length > 0) {
        const winner = ranked[0].title
        const rankedRest = ranked.slice(1).map(r => r.title)
        // Preserve any candidates we couldn't score at the tail so nothing is lost.
        const unscored = candidates.filter(c => c !== winner && !ranked.some(r => r.title === c))
        titleResult.best = winner
        titleResult.alternatives = [...rankedRest, ...unscored]
        titleScores = ranked.map(r => ({ title: r.title, score: r.s?.score ?? 0, verdict: r.s?.verdict ?? '' }))
      }
    }

    const [contentResult, engagementResult] = await Promise.all([
      contentWriterAgent(anthropic, productAnalysis, titleResult.best, tone, niches, isProduct, priorDescriptions, comparisonNames),
      engagementAgent(anthropic, titleResult.best, productAnalysis, affiliateUrl, tone, priorPinnedComments),
    ])

    // ── Guarantee the affiliate URL is verbatim in the pinned comment ─────────
    // (Product mode only — general videos don't have a URL to enforce.)
    if (comparison && engagementResult.pinnedComment) {
      // Every product's link, each named, so the pinned comment covers the whole comparison.
      const missing = comparison.filter((c) => c.link && !engagementResult.pinnedComment.includes(c.link))
      if (missing.length) {
        engagementResult.pinnedComment = engagementResult.pinnedComment.trimEnd() + '\n\n'
          + missing.map((c) => `${comparisonNames?.[comparison!.indexOf(c)] ?? shortProductName(c.title)}: ${c.link}`).join('\n')
      }
    } else if (affiliateUrl && engagementResult.pinnedComment && !engagementResult.pinnedComment.includes(affiliateUrl)) {
      engagementResult.pinnedComment = engagementResult.pinnedComment.trimEnd() + '\n' + affiliateUrl
    }

    // A Short's pinned comment cannot carry a working link, so it carries none
    // (and so needs no ad label): a dead link in the top comment reads as broken.
    if (shortMode && engagementResult.pinnedComment) {
      engagementResult.pinnedComment = engagementResult.pinnedComment
        .replace(/https?:\/\/\S+/g, '').replace(/^[^\n]{0,80}:[ \t]*$/gm, '').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
    }

    // ── FTC disclosure ────────────────────────────────────────────────────────
    // Affiliate / sponsored content must be labelled. Append "#ad #sponsored"
    // at the very end of the pinned comment (product mode only), unless an
    // equivalent disclosure is already present.
    if (affiliateUrl && engagementResult.pinnedComment && !shortMode) {
      const lc = engagementResult.pinnedComment.toLowerCase()
      if (!lc.includes('#ad') && !lc.includes('#sponsored')) {
        engagementResult.pinnedComment = engagementResult.pinnedComment.trimEnd() + '\n\n#ad #sponsored'
      }
    }

    // ── The store, named right before each link (Seb, 2026-10-10) ────────────
    // "Check out the X on Amazon: link". Only a store MVP CONFIRMED is named
    // (Passport looked up, short links followed); one it could not confirm is
    // left alone and the page says so, rather than guessing Amazon.
    let pinnedCommentStoreNote: string | null = null
    if (engagementResult.pinnedComment && /https?:\/\//.test(engagementResult.pinnedComment)) {
      const named = await nameLinkStores(user.id, engagementResult.pinnedComment, comparison ? null : seoProductName)
      engagementResult.pinnedComment = named.text
      pinnedCommentStoreNote = unconfirmedStoreWords(named.unconfirmed)
    }

    // ── Assemble description ──────────────────────────────────────────────────
    // Honor the creator's explicit preference (Brand Profile → Brand
     // Outreach Contact). Fall back to whichever channel they actually
     // filled in if the preferred one is empty.
    // Both footer lines used to be built here independently and both fell back
    // to websiteUrl, so a creator whose collaboration contact IS their website
    // got the same address printed twice, three lines apart. Neither line was
    // wrong alone; it was only visible in the assembled description. They are
    // now built together, by a module that can be read and tested as one block.
    // promoted: an affiliate description has a slot high up, under the
    // disclosure and above the hashtags, where the blog link is actually seen.
    // existingText: the creator's own custom block, so MVP never adds a link
    // they already wrote themselves.
    // The creator's own wording where they have set it, MVP's where they have
    // not. Defaults here are byte-identical to the strings this route used to
    // hard-code, so an account that has never touched them sees no change.
    const lineOverrides = (brand?.yt_description_lines as Record<string, unknown> | null) ?? null
    // THE STORE THE LINK OPENS, CONFIRMED (lib/link-store). A known ASIN is
    // Amazon; any other product link is looked up or followed, so a Walmart or
    // LTK link says so, and one MVP cannot confirm names no store at all.
    let linkShop = isProduct ? 'AMAZON' : 'the product'
    if (!isProduct && affiliateUrl && !comparison) {
      const c = await confirmLinkStores(user.id, affiliateUrl).catch(() => null)
      const store = c?.confirmed[0]?.store
      if (store && SHOP_STORES.has(store)) linkShop = store.toUpperCase()
    }
    const lineValues = {
      shop: linkShop,
      link: affiliateUrl || '',
      site: websiteUrl || '',
      collab: collabUrl || websiteUrl || '',
      email: contactEmail || '',
      hub: linkHubUrl,
    }
    const LINES = descriptionLines(lineOverrides, lineValues)

    const footer = footerBlocks({
      websiteUrl, contactEmail, contactPreference, collabUrl,
      promoted: !!affiliateUrl,
      existingText: customBlock || null,
      lines: {
        blogPromoted: LINES.blogPromoted,
        blogFull: LINES.blogFull,
        collabWebsite: LINES.collabWebsite,
        collabEmail: LINES.collabEmail,
        collabBoth: LINES.collabBoth,
        collabBothEmailFirst: LINES.collabBothEmailFirst,
        collabNoLink: LINES.collabNoLink,
      },
    })
    const collabLine = footer.collabLine ?? ''

    const gearBlock = gearSections.map(section => {
      const itemLines = section.items
        .filter(i => i.name && i.url)
        .map(i => `${i.name}: ${i.url}`)
        .join('\n')
      return `${section.title}: (Amazon affiliate links)\n${itemLines}`
    }).join('\n\n')

    // Description assembly differs by mode. Any video that resolved an
    // affiliate / product link leads with that link + disclosure; general
    // mode (no link at all) opens straight with the video summary.
    const descParts: string[] = []
    if (affiliateUrl) {
      if (comparison) {
        // ONE LINE PER PRODUCT, each with its own link, in the creator's order.
        descParts.push(
          `The products in this video (affiliate links):`,
          // Each line names the store its link opens: "1. Sony XM5 on Amazon: link".
          ...(await nameLinkStores(user.id, comparisonLinkLines(comparison.map((c, i) => ({ name: comparisonNames?.[i] ?? shortProductName(c.title), label: c.label, link: c.link }))).join('\n'))).text.split('\n'),
          `----------`,
          LINES.disclosureProduct,
        )
      } else {
        descParts.push(
          LINES.affiliateCta,
          LINES.affiliateLabel,
          `----------`,
          isProduct ? LINES.disclosureProduct : LINES.disclosureGeneral,
        )
      }
      // Blog backlink, promoted HIGH — right under the disclosure, above the
      // hashtags — with an arrow so it lands above YouTube's "...more" fold
      // where viewers actually see it.
      //
      // This is now the ONLY place the blog link is printed in an affiliate
      // description. It used to be a "shorter punchy version up here" with the
      // fuller line repeated lower down, which read as the same address twice
      // to the creator whose description it was. footerBlocks decides which
      // slot wins and blanks the other, so the two can never both fire.
      if (footer.promotedBlogLine) {
        descParts.push(`----------`, footer.promotedBlogLine)
      }
      descParts.push(
        `----------`,
        seoData.hashtags,
        `----------`,
        LINES.signOff,
      )
    } else {
      descParts.push(
        contentResult.productDescription,
        ``,
        seoData.hashtags,
        `----------`,
        `Thanks for watching! If this was useful, hit subscribe + like — it really helps the channel.`,
      )
    }
    // Blog backlink — creates a loop between every YouTube video and the user's
    // blog. Read from their saved Blog URL (brand_profiles.website_url). Skipped
    // when the user hasn't set one.
    if (footer.blogLine) {
      descParts.push(`----------`, footer.blogLine)
    }
    if (collabLine) descParts.push(`----------`, collabLine)
    // THE LINK HUB, once. Not when it is the same address as the blog or the
    // collaborations link already printed, nor when the creator's own block
    // already carries it.
    if (linkHubUrl && /^https?:\/\//i.test(linkHubUrl)
      && !sameUrl(linkHubUrl, websiteUrl) && !sameUrl(linkHubUrl, collabUrl)
      && !(customBlock || '').toLowerCase().includes(linkHubUrl.toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, ''))) {
      descParts.push(`----------`, LINES.linkHub)
    }
    if (comparison) {
      descParts.push(`----------`, `Product ASINs: ${comparison.map((c) => c.asin).join(', ')}`, `----------`, `About these products:`, contentResult.productDescription)
    } else if (isProduct) {
      descParts.push(`----------`, `Product ASIN: ${trimmedAsin}`, `----------`, `Product Description:`, contentResult.productDescription)
    }
    if (gearBlock) descParts.push(`----------`, gearBlock)
    // Creator's own custom block — last, as a single element so their exact
    // line breaks / paragraph spacing / emojis survive the join untouched.
    if (customBlock) descParts.push(`----------`, customBlock)

    // ── Geniuslink safety net ─────────────────────────────────────────────────
    // The affiliate link (a geni.us short link when Geniuslink is configured,
    // else the Associates-tagged Amazon URL) is the whole point of the
    // description — it MUST be present, at the top CTA. The normal path pushes it
    // first (line ~1054). This is the belt-and-suspenders: if assembly ever
    // dropped it (empty part, a future refactor, a mode we didn't foresee),
    // put the CTA back at the very top so a creator never publishes a
    // description missing the link.
    if (affiliateUrl && !descParts.some(p => typeof p === 'string' && p.includes(affiliateUrl))) {
      const shopLabel = linkShop
      descParts.unshift(
        `Check Today's Price and Availability on ${shopLabel} here: ${affiliateUrl}`,
        `(affiliate link)`,
        `----------`,
      )
    }

    // ── SHORT MODE: a Short's own description ─────────────────────────────────
    // Links in a Short's description are not clickable on YouTube, so the
    // description is short and sends viewers to the creator's full review of
    // the same product (which they can also set as the Short's Related video,
    // the clickable link a Short has). The product link and disclosure stay:
    // they cost nothing and keep the description honest where it is read.
    let fullReviewUrl: string | null = null
    if (shortMode && trimmedAsin && youtubeVideoId) {
      try {
        const asinsFor = comparison ? comparison.map((c) => c.asin) : [trimmedAsin]
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: others } = await (supabase as any).from('youtube_videos')
          .select('youtube_video_id,view_count').eq('user_id', ownerId).in('asin', asinsFor)
          .neq('youtube_video_id', youtubeVideoId).order('view_count', { ascending: false, nullsFirst: false }).limit(6)
        const ids = ((others ?? []) as Array<{ youtube_video_id: string }>).map((o) => o.youtube_video_id).filter((id) => /^[A-Za-z0-9_-]{11}$/.test(id))
        if (ids.length) {
          const shorts = await detectShorts(ids)
          // The most watched one that is not itself a Short.
          const pick = ids.find((id) => shorts.get(id) === false) ?? null
          if (pick) fullReviewUrl = `https://youtu.be/${pick}`
        }
      } catch { /* no full review to point to; the page says so */ }
    }
    const firstSentences = (t: string, n: number) => (String(t || '').match(/[^.!?]+[.!?]+/g) ?? [String(t || '')]).slice(0, n).join(' ').trim()
    const shortTags = (() => {
      const tags = String(seoData.hashtags || '').split(/\s+/).filter((h) => h.startsWith('#'))
      const keep = [...new Set(['#shorts', ...tags.map((h) => h.toLowerCase() === '#shorts' ? '#shorts' : h)])]
      return keep.slice(0, 6).join(' ')
    })()
    const description = shortMode
      ? [
          firstSentences(contentResult.productDescription, 2),
          fullReviewUrl ? `Watch the full review: ${fullReviewUrl}` : '',
          affiliateUrl ? `Product (affiliate link): ${affiliateUrl}` : '',
          affiliateUrl ? LINES.disclosureProduct : '',
          shortTags,
          customBlock || '',
        ].filter(Boolean).join('\n\n')
      : descParts.join('\n')
    // Confirm the link actually landed in the final text (true when there's no
    // link to place). Surfaced to the client so Co-Pilot can flag a missing link
    // instead of the creator discovering it after publishing.
    const geniuslinkVerified = !affiliateUrl || description.includes(affiliateUrl)
    if (!geniuslinkVerified) {
      console.error('[generate-metadata] affiliate link missing from description after assembly — video', youtubeVideoId, 'url', affiliateUrl)
    }

    // ── Persist generated metadata for the voice-anchor loop ─────────────────
    // Best-effort write — telemetry-style, never fails the request.
    //
    // 2026-06-08: this .update() silently no-ops for Co-Pilot users whose
    // youtube_videos row doesn't exist yet (same population as the Co-Pilot
    // push tracking bug — only /api/youtube/sync populates that table). The
    // voice-anchor loop then never learns from their metadata generations.
    // Use .select() to detect 0-rows and warn so we know if this regresses.
    // Extract the geni.us shortcode from the YT-side Geniuslink so the
    // /analytics page can attribute YouTube-description clicks to the
    // MVP-YOUTUBE group. Falls back to null when the user has no
    // Geniuslink keys (affiliateUrl is the raw Amazon URL in that case).
    let comparisonSaved: 'saved' | 'missing_column' | 'no_row' | 'failed' | null = null
    const ytGeniuslinkCode = affiliateUrl.match(/https?:\/\/(?:www\.)?geni\.us\/([A-Za-z0-9]+)/)?.[1] ?? null

    if (youtubeVideoId) {
      try {
        // Cast through `any` because the regenerated DB types lag
        // migration 114 (which added geniuslink_yt_code). Same pattern
        // as the per-site Geniuslink group write in lib/geniuslink-group.ts.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: updated, error: updErr } = await (supabase as any)
          .from('youtube_videos')
          .update({
            generated_title: emphasizeOneWord(scrubTitle(titleResult.best), seoProductName),
            generated_description: description,
            generated_pinned_comment: engagementResult.pinnedComment,
            generated_tags: seoData.tags,
            metadata_generated_at: new Date().toISOString(),
            // Only write when we actually got a code — preserves any prior
            // code if this generation fell back to the raw Amazon URL.
            ...(ytGeniuslinkCode ? { geniuslink_yt_code: ytGeniuslinkCode } : {}),
            // Remember the product we resolved (the raw destination) so a LATER
            // regeneration stays in product mode even after the first Apply
            // replaced the ASIN-bearing draft title with the clean SEO title.
            // Only when we resolved one AND nothing's stored yet — never clobber
            // the blog's canonical product_url.
            ...((trimmedAsin || storeUrl) && !storedProductUrl
              ? { product_url: trimmedAsin ? `https://www.amazon.com/dp/${trimmedAsin}` : storeUrl }
              : {}),
          })
          .eq('user_id', ownerId)
          .eq('youtube_video_id', youtubeVideoId)
          .select('id')
        if (updErr) {
          console.warn('[generate-metadata] persist failed:', updErr.message)
        } else if (!updated || updated.length === 0) {
          console.warn('[generate-metadata] persist no-op: no youtube_videos row for', youtubeVideoId, '— Co-Pilot user without sync? Voice-anchor loop will skip this generation.')
        }
      } catch (err) {
        console.warn('[generate-metadata] persist threw:', err instanceof Error ? err.message : String(err))
      }

      // A COMPARISON REMEMBERS ALL ITS PRODUCTS (migration 375), in its own
      // write so a database without the column loses only this, and the page
      // is told, rather than the whole metadata save failing.
      if (comparison) {
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const { data: upd, error: aErr } = await (supabase as any).from('youtube_videos')
            .update({ asins: comparison.map((c) => c.asin) })
            .eq('user_id', ownerId).eq('youtube_video_id', youtubeVideoId).select('id')
          comparisonSaved = aErr ? (aErr.code === '42703' ? 'missing_column' : 'failed') : (upd?.length ? 'saved' : 'no_row')
        } catch { comparisonSaved = 'failed' }
      }

      // Co-Pilot handled this video → record a GENERATED marker (migration 150)
      // so the drafts list moves it out of "Needs metadata" into "Metadata sent"
      // the moment it's generated — even if the creator finishes it in YouTube
      // Studio directly and never clicks Apply. Best-effort; keyed to the caller
      // so the drafts enrich (which reads by the viewer's id) picks it up. This
      // works for Co-Pilot users who never /api/youtube/sync (no youtube_videos
      // row), which the youtube_videos write above no-ops on.
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (supabase as any)
          .from('youtube_copilot_generated')
          .upsert(
            { user_id: user.id, youtube_video_id: youtubeVideoId, generated_at: new Date().toISOString() },
            { onConflict: 'user_id,youtube_video_id' },
          )
      } catch (err) {
        console.warn('[generate-metadata] generated-marker upsert failed (non-fatal):', err instanceof Error ? err.message : String(err))
      }
    }

    // Charge the monthly metadata cap EXACTLY ONCE, now that the full swarm
    // succeeded. `yt_meta_title_strategist` is PRIMARY_FEATURE.metadata (the cap
    // counter); writing it only on success means a failed generation never burns
    // a unit and the client's retry-on-overload can't double-count.
    // Waited for: nothing awaited follows, so a row still in flight when the
    // function freezes after answering was lost and the run never counted
    // (overnight audit, 2026-12-20).
    await recordUsageNow({ userId: user.id, tier, feature: 'yt_meta_title_strategist', model: 'claude-sonnet-4-6', input: 0, output: 0 })

    return NextResponse.json({
      ok: true,
      asin: trimmedAsin || null,
      // What the comparison actually got: each product's title, photo and the
      // link that went in the description, a note where a link fell back,
      // and whether the product list was saved on the video.
      comparison: comparison
        ? comparison.map((c) => ({ asin: c.asin, label: c.label, title: c.title, imageUrl: c.imageUrl, link: c.link, linkNote: c.linkNote }))
        : null,
      comparisonSaved,
      // SHORT MODE: whether this was written as a Short, and the full review it points to.
      shortMode,
      fullReviewUrl,
      isProduct,
      productDiscoverySource,
      affiliateUrl,
      geniuslinkUsed,
      geniuslinkError,
      geniuslinkVerified,
      linkStyle: linkStyleUsed,
      geniuslinkSkippedByStyle,
      linkStyleHonoured,
      // What the creator has already overridden, so Co-Pilot can compare an
      // edit against their current wording rather than MVP's defaults.
      descriptionLineOverrides: lineOverrides,
      // Where the tags came from: real YouTube searches, the writer's kept as
      // about the video, the writer's left out, and whether YouTube answered.
      tagsResearch,
      agentInsights: {
        targetBuyer: productAnalysis.targetBuyer,
        topBenefits: productAnalysis.topBenefits,
        painPoints: productAnalysis.painPoints,
      },
      product: {
        title: product.title,
        price: product.price,
        rating: product.rating,
        imageUrl: product.imageUrl,
      },
      productBullets: product.bullets,
      productDescription: contentResult.productDescription,
      // Scrub banned words from every string the user PUBLISHES to YouTube
      // (title/description/tags/pinned comment) — the "never HONEST" rule etc.
      // applies to live metadata, not just blog content.
      generated: {
        title: emphasizeOneWord(scrubTitle(titleResult.best), seoProductName),
        description: scrubBanned(description),
        tags: (seoData.tags || []).map((t: string) => scrubBanned(t)),
        pinnedComment: scrubBanned(engagementResult.pinnedComment),
        title_alternatives: (titleResult.alternatives || []).map((t: string) => emphasizeOneWord(scrubTitle(t), seoProductName)),
        title_scores: titleScores,
      },
      pinnedCommentStoreNote,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[generate-metadata swarm]', msg)
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
