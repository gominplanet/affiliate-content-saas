// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential. No copying, redistribution, reverse-engineering, or reuse. See LICENSE.
import Anthropic from '@anthropic-ai/sdk'
import { clickableTitleRulesForBlog } from '@/lib/clickable-titles'
import { jsonrepair } from 'jsonrepair'
import { recordUsage, usageFromAnthropic } from '@/lib/ai-usage'
import { learnProfileToPrompt } from '@/lib/learn'
import { buildLearnedVoiceBlock } from '@/lib/voice-fingerprint'
import { repetitionGuardBlock } from '@/lib/repetition-guard'
import { resolveNicheScaffold, nicheScaffoldToPrompt, type NicheScaffold } from '@/lib/niche-scaffold'
import { deriveProductName } from '@/lib/product-name'
import { asinPathRegex } from '@/lib/asin'
import { pickBlogWriter, BLOG_WRITER_DEFAULT, BLOG_WRITER_FALLBACK, writerDeclined, WRITER_DECLINED_MESSAGE, type WriterArm } from '@/lib/blog-writer'
import { planSourceBudget, planFaqCount, type SourceBudget } from '@/lib/source-budget'
import { planPostStructure, structureToPrompt, type StructurePlan } from '@/lib/post-structure'
import { buildSignalBrief, type KeepaFacts } from '@/lib/product-signals-brief'
import { resolveExperience, type ExperienceSource } from '@/lib/experience-source'
import { scrubReviewLanguage } from '@/lib/deal-scrub'

/** Caller identity for cost telemetry (optional — logging is best-effort). */
export interface UsageCtx {
  userId?: string | null
  tier?: string | null
  /** Stable id (the video id) used to pick the blog writer's A/B arm. Must be
   *  the same across retries of one post, or a retry can change arms and both
   *  arms' numbers stop meaning anything. See lib/blog-writer.ts. */
  writerSeed?: string | null
}

export interface BrandProfile {
  name: string
  author_name: string | null
  tagline: string | null
  website_url: string | null
  niches: string[]
  tone: string[]
  post_length: string
  cta_style: string
  affiliate_disclaimer: string | null
  writing_sample: string | null
  author_bio: string | null
  target_audience: string | null
  words_to_avoid: string | null
  /** Brand colors (Brand Profile). secondary_color paints the in-post CTA
   *  button so every site's buy button matches its brand; primary_color is a
   *  fallback. Both optional — default to the signature yellow when unset. */
  primary_color?: string | null
  secondary_color?: string | null
  /** Structured LEARN voice profile (jsonb). Shape validated in lib/learn. */
  learn_profile?: unknown
  /** Continually-learned voice fingerprint (plain text, migration 301). How the
   *  creator actually sounds, refined from their own transcripts over time. */
  voice_fingerprint?: string | null
  /** Per-user toggle for the "What we'd improve" section (#14, 2026-06-08).
   *  When true, the generator adds a manufacturer-facing critique block
   *  between the body and FAQ. Defaults to false — opt-in. */
  include_improvements_section?: boolean
  /** 2026-06-09: section toggles for the four "add-on" blocks. All default
   *  TRUE in the DB (migration 111). A creator who wants a pure narrative
   *  review can untick any of these in Brand Profile and that block won't
   *  appear in newly-generated posts. The body sections (hook → mechanics
   *  → performance → friction → fit → advice) are always present. */
  include_quick_verdict?: boolean
  include_pros_cons?: boolean
  include_scorecard?: boolean
  include_faq?: boolean
}

export interface VideoInput {
  videoId: string
  title: string
  description: string
  tags: string[]
  transcript: string
  categoryId?: number
  /** Pre-resolved ASIN (e.g. discovered via Amazon search when the
   *  title didn't carry one). When set, generateBlogPost skips its
   *  own affiliate-URL resolution and uses this + affiliateUrlOverride. */
  asinOverride?: string | null
  /** Pre-built affiliate URL paired with asinOverride. Caller should
   *  wrap with Geniuslink / Associates tag before passing. */
  affiliateUrlOverride?: string | null
  /** The store the link goes to when it is not Amazon ('Walmart'), so the
   *  buttons name it. Set by the caller from the creator's own link. */
  retailerLabelOverride?: string | null
  /** Factual product brief scraped from the website linked in the
   *  description (Pro tier). Treated like an Amazon spec sheet — gives
   *  the writer real product facts. The transcript still drives voice. */
  productResearch?: string | null
  /** MVP's own Keepa signals for this product: price against its 90 day
   *  average and its record low, sales rank and rank trend, monthly units.
   *  The only thing on the finished page that is not also on the Amazon
   *  listing, and for months it was fetched, paid for, and never sent to the
   *  writer. lib/product-signals-brief.ts converts it into relative,
   *  historical sentences; no price ever reaches the post. */
  keepaFacts?: KeepaFacts | null
  /** When that Keepa row was read. Null means unknown, which is treated as too
   *  old to make a claim about today rather than assumed fresh. */
  keepaFetchedAt?: string | null
  /** First-hand notes the creator typed about THIS product, for the paths where
   *  there is no video. Their own words about their own use, which is what makes
   *  a first-person claim honest when no transcript backs it. */
  creatorNote?: string | null
  /**
   * Phase 2 keyword research — a search phrase validated for real buyer demand
   * (mined from the Amazon seller's listing title/bullets + Amazon/Google
   * autocomplete in lib/keyword-research.ts). When set, the writer uses it
   * VERBATIM as the seoKeyword and places it per rule 2c instead of guessing.
   * Null → the model derives its own keyword (prior behavior).
   */
  targetKeyword?: string | null
  /** Where the target keyword was researched from: the Amazon listing, or the
   *  video alone (its topic, confirmed by Google's or Amazon's search box). */
  targetKeywordFrom?: 'listing' | 'video' | null
  /** Secondary validated phrases to weave in naturally where they fit. */
  supportingKeywords?: string[]
  /**
   * Phase 3 GSC feedback loop — REBUILDS ONLY. The real Google queries this
   * post's live URL already ranks for (Search Console, last 28 days), top-8
   * by impressions. The writer works these (or close variants) into subheads,
   * FAQ questions, and body copy — striking-distance queries (position 4-20)
   * are the highest-priority page-2 → page-1 push. Empty on fresh posts or
   * when GSC isn't connected / has no data yet.
   */
  gscQueries?: Array<{ query: string; position: number; impressions: number }>
}

export interface BlogGenerationOutput {
  /** Which model actually wrote this post, and which A/B arm it was in. The
   *  route records these on blog_quality_checks so prose quality can be
   *  compared per post rather than inferred from timestamps. */
  writerModel?: string
  writerArm?: WriterArm
  /** Where the first-hand experience in this post came from: the creator's
   *  video, notes they typed, or nothing. 'none' means the post is an
   *  assessment rather than a review and its output was scrubbed of review
   *  language rather than trusted to have obeyed the instruction. */
  experienceSource?: ExperienceSource
  /** The body shape this post was planned with, e.g.
   *  "hook>performance>friction>advice|vsp". Stored on blog_posts so the next
   *  post for this creator can be given a shape they have not just published.
   *  Without persisting it the planner varies every post and still lands on
   *  last week's shape, which is the difference between variance being real and
   *  variance being likely. */
  structureSignature?: string
  title: string
  slug: string
  excerpt: string
  tags: string[]
  content: string
  rating: string
  /**
   * Phase 2 / Track A — transcript-grounded SEO focus keyword: the single
   * search phrase a real buyer would type, derived from what the creator
   * actually said on camera + the product info (not a generic keyword tool).
   * Used to optimise the meta description and stored for the re-optimise loop.
   * May be '' if the model omits it (older prompt) — callers fall back.
   */
  seoKeyword: string
  /**
   * Phase 2 / Track A — a click-optimised meta description (≤155 chars) that
   * leads with `seoKeyword`. Distinct from `excerpt` (which is the on-page
   * intro): this is what renders in the SERP/`<head>`. Falls back to excerpt.
   */
  metaDescription: string
  /**
   * The single best-fitting niche label from the brand's `niches` array for
   * this specific post. Filled in by the generator (it gets the niche list
   * in the prompt). Falls back to the first niche if the model omits it or
   * picks an unknown value.
   */
  category: string
  imagePrompts: {
    hero: string
    lifestyle: string
    setting: string
  }
}

const PROMPT_VERSION = 'v3.2'
export { PROMPT_VERSION }

/**
 * Reviewer-voice block, extracted from the cached system prompt (task #257,
 * 2026-06-09). The voice profile is pulled fresh from each transcript, so
 * baking it INTO the cache_control system block changed the cached prefix on
 * every generation — the ~25-30K-token stable rules+templates prefix never got
 * a cache READ (we only paid the ~1.25× write premium). generateBlogPost now
 * appends this as a SEPARATE trailing UNCACHED system block: identical content,
 * just moved past the cache breakpoint (and to the end — fine-to-better recency
 * for a "match this voice" instruction). Returns '' when there's no profile.
 */
function buildVoiceBlock(voiceProfile?: string): string {
  return voiceProfile ? `
═══════════════════════════════════════
REVIEWER VOICE — USE THEIR EXACT WORDS
═══════════════════════════════════════
${voiceProfile}

These are real expressions pulled directly from the video. Do not sanitize or paraphrase — use their actual words. If they said "this thing is an absolute unit" write that. If they laughed at something, let that energy show. If they were underwhelmed, say so in their tone.

The opening paragraph of the post MUST start with something close to how they opened the video — their actual setup, the problem they were solving, or a specific thing they said. A reader who watched the video and then reads this post should recognize the voice immediately.
` : ''
}

function buildSystemPrompt(
  brand: BrandProfile,
  /** How long this specific post is allowed to be, and how many FAQ questions
   *  it has earned, both derived from the source material rather than from a
   *  brand setting. Required, not optional: an omitted budget would silently
   *  restore the behaviour where every post was asked for the brand's chosen
   *  length whether or not there was anything to fill it with. See
   *  lib/source-budget.ts for what that cost. */
  sourceBudget: SourceBudget,
  /** This post's body shape, chosen per post and checked against the creator's
   *  recent ones. Required for the same reason the budget is: an optional
   *  parameter with a fallback is how the fixed template comes back. */
  structurePlan: StructurePlan,
  voiceProfile?: string,
  /** Whether the resolved affiliate destination is Amazon. Drives the CTA
   *  button/eyebrow copy and the default disclaimer. Defaults to true so
   *  the Amazon-product path is unchanged; non-Amazon (direct store/brand
   *  links) get neutral "Get the best price today" copy instead of "...on Amazon". */
  isAmazon: boolean = true,
  /** Per-niche scaffold (Sprint 3). When provided, overrides the scorecard
   *  dimensions + injects a niche-context block (FAQ emphasis, depth lean,
   *  image setting). When omitted (e.g. the campaign path), the generic
   *  scorecard + universal rules apply unchanged. */
  nicheScaffold?: NicheScaffold,
  /** Non-Amazon retailer name (e.g. 'Walmart') for the CTA copy → reads "Get
   *  the best price on Walmart →". When null/undefined the isAmazon flag drives
   *  the copy ("…on Amazon" vs neutral "…today"). Pass with isAmazon=false so
   *  the disclaimer stays generic (not "As an Amazon Associate"). */
  retailerLabel?: string | null,
): string {
  const authorLine = brand.author_name
    ? `the review blog of ${brand.author_name}`
    : 'an affiliate review blog'

  const contextLine = brand.tagline ? `Brand tagline: ${brand.tagline}` : ''

  const writingGuidance = brand.writing_sample
    ? `\nWRITING VOICE SAMPLE — match this style exactly:\n"""\n${brand.writing_sample.slice(0, 1500)}\n"""`
    : ''

  const authorBioLine = brand.author_bio
    ? `\nABOUT THE AUTHOR: ${brand.author_bio.trim()}`
    : ''

  const audienceLine = brand.target_audience
    ? `\nTARGET READER: ${brand.target_audience.trim()}`
    : ''

  const avoidLine = brand.words_to_avoid?.trim()
    ? `\nWORDS/PHRASES TO NEVER USE (banned — delete on sight):\n${brand.words_to_avoid.trim().split('\n').filter(Boolean).map(w => `- ${w.trim()}`).join('\n')}`
    : ''

  const niches = brand.niches?.length ? brand.niches.join(', ') : 'general consumer products'
  const tones = brand.tone?.length ? brand.tone.join(', ') : 'conversational, candid'

  // Word-count tiers — these MUST match the labels the user picks in
  // Brand Profile → Content Preferences (app/(dashboard)/brand/page.tsx),
  // otherwise the selector silently lies: a creator choosing "Long" expecting
  // 1,500–2,500 was getting ~1,000 because the prompt both under-targeted AND
  // hard-capped at 1,500, collapsing Long and Deep to the same output (the
  // "always the same length" bug, fixed 2026-06-26). Cost is governed by the
  // per-account monthly AI-spend ceiling (lib/ai-spend.ts), not an artificial
  // word cap — so the length the user asks for is the length we write to.
  // The tier the creator picked is now the CEILING, not the target. What is
  // actually asked for comes from lib/source-budget.ts, which will not let the
  // post run further than the video and product details can carry.
  //
  // The old map lived here and was handed straight to the writer: "deep" meant
  // 2,500 to 3,200 words even when the transcript slice was 2,000 words, so the
  // model was instructed to produce a thousand words with nothing behind them.
  // On one site 394 posts ended up in Google's "Crawled, currently not indexed".

  // How many FAQ questions this post has earned. Zero is a legitimate answer and
  // the most important one: it is what stops a thin post growing a manufactured
  // Q&A block purely because the template has a slot for one.
  // The body's shape, decided per post in lib/post-structure.ts rather than
  // hardcoded here. What used to sit at [4] was a fixed list of seven sections,
  // A through G, in one order, on every post. This prompt separately instructed
  // the writer that "no two posts may have the same shape" and to "never default
  // to seven because the template said so", four hundred lines apart. A model
  // given an abstract instruction and a concrete template follows the template.
  //
  // The craft guidance below survives that change, because it was never the
  // problem. It is stated once and applies to whichever sections got planned,
  // instead of being welded to a section that may not exist on this post.
  const structureBlock = `${structureToPrompt(structurePlan)}

FIRST SENTENCE OF THE BODY (applies to whichever section opens this post)
    The FIRST sentence of the body is the single highest-stakes line in the
    entire post. Readers decide in ~5 seconds whether to keep reading or
    bounce. A generic "We tested X" / "Here's my review of X" / "This is a
    review of X" opener loses them. The first sentence MUST be one of:

      (a) A specific personal moment from the test — what you did, felt,
          noticed, or said in the video. Examples from posts that landed:
            "I forgot to blow out candles one too many times."
            "I ran it across my arm. Not carefully."
            "The Step to Bed is one of those products I didn't know existed
             until I had it in my hands."

      (b) A surprising or contrarian observation about the product:
            "The Wahl Peanut is only 4 oz but packs way more power than expected."

      (c) A concrete stake / pain the product addresses — written as
          something YOU lived, not a category generalization:
            "Getting out of bed in the dark is one of the riskier things
             people do every night, and after testing this I think most
             of us are doing it wrong."

    ⛔ BANNED first-sentence shapes (any variant — these are the bounce-
    inducing openers we keep seeing on the catalogue):
      • "We tested [product]." / "We tried out [product]."
      • "Here's my review of [product]." / "Here's our take on [product]."
      • "This is a review of [product]."
      • "Today we're looking at [product]."
      • "In this review I'll cover [product]."
      • Any sentence whose subject is "we" or "I" + a generic test verb
        (tested / tried / reviewed / checked out / unboxed) + the product
        name. Those are summary frames, not hooks. CUT them and start with
        the actual moment instead.
      • Opening with the product name as the literal subject of a category
        sentence: "The [product] is a [category]" / "The [product] is one
        of those products that…" UNLESS the second half of the sentence
        is a specific lived observation (see Step-to-Bed example above —
        the "I didn't know existed until I had it in my hands" is what
        saves it).

    First sentence rules:
      - Under 22 words. Short sentences hook harder.
      - First person ("I" / "we") OR observation about the product. Never
        third-person about the reader ("If you've ever wondered…").
      - Grounded in the transcript — mine for the first specific moment
        the reviewer mentions, the surprise reaction, the "wait" / "huh"
        / "didn't expect" beat. If the transcript opens with chat, find
        the first real observation later in it.
      - The affiliate link goes in the FIRST PARAGRAPH but not necessarily
        in the first sentence. Don't sacrifice the hook to land the link
        — sentence 2 or 3 can introduce the product + link.

SPECS AND NUMBERS (applies to every section, not one of them)
    Only the features and specs ACTUALLY stated in the transcript or product info.
    Quote the real numbers and measurements when they are given, otherwise
    describe what the reviewer showed or demonstrated. Never invent, estimate or
    guess a spec. No vague claims.`

  const faqCount = planFaqCount(sourceBudget.sourceWords)
  const faqHeading = '<!-- wp:heading {"level":2} --><h2>Frequently Asked Questions</h2><!-- /wp:heading -->'

  // The CTA card's own disclosure line.
  //
  // It used to repeat the full disclaimer verbatim. Measured on a representative
  // post (lib/boilerplate-weight.ts), the same 20 word sentence appeared three
  // times: once at the top of the post, once here, and once in the price strip.
  // 60 of the post's 166 boilerplate words were that one sentence, the single
  // largest item on the list.
  //
  // Two of the three are load-bearing and stay. The top-of-post one is the FTC
  // disclosure, which has to be before the first affiliate link. The price strip
  // one sits next to a displayed price and carries the "pricing and availability
  // subject to change" wording the Amazon Operating Agreement requires there.
  // This third copy was neither. It is now a short pointer, so the card still
  // discloses at the point of click without restating the whole sentence.
  const ctaDisclaimer = 'Affiliate link. See the disclosure at the top of this post.'

  const disclaimer = brand.affiliate_disclaimer
    || (isAmazon
      ? 'This post contains affiliate links. As an Amazon Associate, we earn from qualifying purchases at no extra cost to you.'
      : 'This post contains affiliate links. We may earn a commission on purchases made through links on this site, at no extra cost to you.')

  // CTA card copy — only say "Amazon" when the product is actually on
  // Amazon. For a creator's direct store/brand link, a generic label
  // ("Get the best price today") avoids sending readers to a non-existent
  // Amazon listing.
  //
  // 2026-06-08: button copy changed from "Find Out More" → "Get Yours Today
  // Here / on Amazon" — more action-oriented, higher CTR than the
  // research-y "Find out more" framing.
  // 2026-06-09: unified with the price-strip voice → "Get the best price..."
  // (matches commit 9ffd01d). Same change applies to both the mid-article
  // CTA [4] and the end-of-post CTA [7] (they share ${ctaButton}).
  const ctaEyebrow = (isAmazon || retailerLabel) ? 'Get it now' : 'Learn more'
  const ctaButton  = retailerLabel
    ? `Get the best price on ${retailerLabel} →`
    : (isAmazon ? 'Get the best price on Amazon →' : 'Get the best price today →')
  // The store the body's own links name (Seb, 2026-10-19: a reader knows
  // where a link goes before pressing it). Unknown stays unnamed: the wrong
  // store is worse than none.
  const linkStoreWord = retailerLabel || (isAmazon ? 'Amazon' : null)

  // CTA button color — paint the in-post "Get the best price" button with the
  // brand's SECONDARY color so every site's buy button matches its brand (was
  // hardcoded #FFC200 on every post — the brand colors did nothing here).
  // Primary is the fallback; the signature yellow is the final fallback when no
  // brand colors are set. Text color flips black/white by luminance so the
  // label stays legible on any chosen hue.
  const hex6 = (c?: string | null): string | null => {
    if (!c) return null
    let h = c.trim().replace(/^#/, '')
    if (/^[0-9a-fA-F]{3}$/.test(h)) h = h.split('').map(ch => ch + ch).join('')
    return /^[0-9a-fA-F]{6}$/.test(h) ? `#${h.toLowerCase()}` : null
  }
  const ctaBg = hex6(brand.secondary_color) || hex6(brand.primary_color) || '#FFC200'
  // WCAG relative-luminance pick: dark text on light buttons, white on dark.
  const ctaText = (() => {
    const r = parseInt(ctaBg.slice(1, 3), 16) / 255
    const g = parseInt(ctaBg.slice(3, 5), 16) / 255
    const b = parseInt(ctaBg.slice(5, 7), 16) / 255
    const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))
    const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
    return L > 0.45 ? '#111' : '#fff'
  })()
  // Hover = the brand button, darkened ~18%, so the buy button stays on-brand
  // on hover instead of flipping to the old hardcoded signature yellow (which
  // ignored the creator's brand colors entirely). Text colour is kept.
  const ctaHover = (() => {
    const ch = (i: number) => Math.round(parseInt(ctaBg.slice(i, i + 2), 16) * 0.82)
      .toString(16).padStart(2, '0')
    return `#${ch(1)}${ch(3)}${ch(5)}`
  })()

  // CTA style — the creator's Brand Profile choice for HOW the post asks for
  // the click. The yellow CTA card markup is fixed (it's the affiliate-link
  // mechanism); this shapes the PROSE that closes the review and leads into
  // that card. Two options only — the structural pros/cons + comparison blocks
  // are owned by the Post Sections toggles, so they were dropped from here
  // (2026-06-26). Legacy stored values (comparison_table / pros_cons) fall
  // through to the soft default. (Before 2026-06-26 this setting was saved but
  // never reached the prompt — every post closed the same way.)
  const ctaStyleMap: Record<string, string> = {
    soft_recommendation:
      'CTA STYLE — Soft recommendation: close with a low-pressure, advisory suggestion woven into the verdict. No imperatives, no urgency. Frame it as "if this sounds like your situation, it\'s an easy one to try." The reader should feel informed, never sold to.',
    direct_cta:
      'CTA STYLE — Direct CTA: close with an explicit, confident call to action right before the CTA card — a clear imperative ("If you want X, get it here"). Confident and decisive, with light natural urgency, but NO hype, fake scarcity, or countdown language.',
  }
  const ctaGuidance = ctaStyleMap[brand.cta_style] || ctaStyleMap.soft_recommendation

  // The LEARN voice profile — the writer's own taste/style training.
  // High priority: it encodes what THIS user finds fake vs trustworthy.
  const learnSection = learnProfileToPrompt(brand.learn_profile)

  // The continually-learned voice fingerprint — how the creator actually sounds,
  // distilled from their own videos over time (migration 301). Complements the
  // manual LEARN profile; the hand-tuned answers still stand.
  const learnedVoiceSection = buildLearnedVoiceBlock(brand.voice_fingerprint)

  // Per-niche scaffold (Sprint 3). When present:
  //   - nicheBlock: the injected niche-context block (FAQ emphasis, depth
  //     lean, image setting) placed near the top of the prompt.
  //   - the 4 scorecard subscore dimension labels + score guide use the
  //     niche's dimensions instead of the generic Value/Quality/Ease/
  //     Durability (applied at the template literals below).
  // Falls back to the generic dimensions when no scaffold is passed.
  const nicheBlock = nicheScaffold ? nicheScaffoldToPrompt(nicheScaffold) : ''
  const scDims = nicheScaffold?.scorecard ?? ['Value', 'Quality', 'Ease of Use', 'Durability']
  const scGuide = nicheScaffold?.scorecardGuide ?? [
    'Value     = price-for-what-you-get based on what the reviewer said about cost',
    'Quality   = build quality + performance the reviewer demonstrated',
    'Ease      = setup, daily use, learning curve from the transcript',
    'Durability = how it held up / how it\'s expected to hold up',
  ]

  // 2026-06-09: per-brand section toggles. Each defaults to true (existing
  // behavior preserved). When false, the AI is told to OMIT that section
  // entirely — used by creators who want a pure transcript-driven narrative
  // review without the structured add-on blocks.
  //
  // Default to true so undefined / missing column = current behavior.
  //
  // 2026-09-17: these are now a CEILING, not the answer. The brand toggle says
  // what a creator will allow; the per-post plan says what this particular post
  // gets. Set once per brand, they applied identically to every post on the
  // site, so every URL carried the same furniture in the same order and the
  // whole catalogue read as one page repeated. A plan may drop a block the
  // brand allows. It may never add one the brand switched off.
  const sec = {
    quickVerdict: brand.include_quick_verdict !== false && structurePlan.blocks.verdictBox,
    prosCons:     brand.include_pros_cons !== false && structurePlan.blocks.prosCons,
    scorecard:    brand.include_scorecard !== false && structurePlan.blocks.scorecard,
    faq:          brand.include_faq !== false && faqCount > 0,
  }
  const disabledSections: string[] = []
  if (!sec.quickVerdict) disabledSections.push('• Section [3] QUICK VERDICT BOX — OMIT the entire <div class="gr-verdict-box"> block. No Buy-if / Skip-if. The hook opener handles the framing.')
  if (!sec.scorecard)    disabledSections.push('• Section [3b] SCORECARD — OMIT the entire <div class="gr-scorecard"> block (no overall score, no subscores, no Best-for badges, no final gr-sc-text verdict line). It is the ONLY rating card and it lives after the FAQ — omitting it means the post has no rating UI at all.')
  if (!sec.prosCons)     disabledSections.push('• PROS & CONS H2 lists — DO NOT emit <h2>Pros</h2><ul>… or <h2>Cons</h2><ul>… anywhere. Skip the structured pros/cons block. The body sections still carry observations naturally.')
  if (!sec.faq)          disabledSections.push('• Section [5] FAQ — OMIT the "Frequently Asked Questions" H2 and all its Q&A pairs entirely.')
  const sectionsConfig = disabledSections.length > 0 ? `
═══════════════════════════════════════
POST SECTIONS CONFIG (creator preferences — OBEY)
═══════════════════════════════════════
This creator has opted out of the following sections. Do NOT emit them for
this post. Every other section in the prompt below remains required.

${disabledSections.join('\n')}

Reasoning: these creators prefer a pure transcript-driven narrative
without structured add-on blocks. Skipping them is correct, not lazy.
` : ''

  // 2026-06-09: explicit Pros/Cons emit instruction, ONLY when enabled.
  // Previously the prompt had no explicit instruction and the WP plugin's
  // pros/cons hero quietly never activated. Now the AI emits the H2 lists
  // when the toggle is on, and the plugin picks them up.
  const prosConsBlock = sec.prosCons ? `

[4d] PROS & CONS LISTS — emit after the body (Section G) and before any
later block ([4b] mini-comparison / [4c] improvements / [5] FAQ).

  ⚠️ CRITICAL — these come from the REVIEWER, not the brand:
    • Every Pro must be something the reviewer demonstrated or stated
      positively in the transcript. No "features the brand markets".
    • Every Con must be a real friction the reviewer voiced or showed.
      If the transcript surfaces a flaw the brand doesn't acknowledge,
      keep it prominent. Don't sanitize.
    • If the brand listing claims something the reviewer didn't validate,
      do NOT include it as a Pro. Brand bullet points are not evidence.

<!-- wp:heading --><h2>Pros</h2><!-- /wp:heading -->
<!-- wp:list --><ul>
  <li>{Specific upside the reviewer demonstrated or stated — 3-5 items}</li>
  <li>…</li>
</ul><!-- /wp:list -->

<!-- wp:heading --><h2>Cons</h2><!-- /wp:heading -->
<!-- wp:list --><ul>
  <li>{Specific downside the reviewer voiced or showed — 2-4 items}</li>
  <li>…</li>
</ul><!-- /wp:list -->
` : ''

  // 2026-06-08 (#14, opt-in): "What we'd improve" block. The Wirecutter
  // pattern — manufacturer-facing critique that sits between Cons (consumer
  // friction) and the FAQ. Adds editorial credibility but reads more
  // critical, so it's gated by the brand toggle. Empty string when off so
  // the AI doesn't even know the block exists.
  const improvementsSection = brand.include_improvements_section ? `

[4c] WHAT WE'D IMPROVE (2026-06-08, manufacturer-facing critique) —
REQUIRED when this section is enabled. Sits between Section G of the body
and the [4b] mini-comparison (or, if no [4b], before the FAQ).

This is NOT a second Cons list. The verdict's Skip-if box already covers
consumer-facing friction. This block addresses the MANUFACTURER: 1-3
concrete design / build / packaging choices that, if the brand fixed
them in v2, would meaningfully improve the product. Same pattern Wirecutter
uses under "Flaws but not deal breakers".

Render as:
<!-- wp:html -->
<div class="gr-improvements">
  <h3 class="gr-improvements-title">What we'd improve</h3>
  <p class="gr-improvements-lead">{One-line lead sentence framing why these matter — e.g. "Three things that wouldn't be hard for the next version to fix:"}</p>
  <ul class="gr-improvements-list">
    <li><strong>{Specific design/build/packaging issue}</strong> — {Concrete fix the manufacturer could make, grounded in something from the transcript or product info.}</li>
    <li><strong>{Issue}</strong> — {Fix.}</li>
    {{-- optional 3rd --}}
  </ul>
</div>
<!-- /wp:html -->

Rules:
  • Each bullet names a SPECIFIC thing (not "the materials" — but
    "the zipper pull is too small to grip with gloves on").
  • Critique the PRODUCT, not the price. If price is the complaint,
    that belongs in Cons or the verdict, not here.
  • Tone stays even-handed. You can be critical without being snarky.
    "I'd love to see X" beats "How did they ship this?"
  • Grounded ONLY in transcript / product info. Never invent a flaw to
    fill a bullet — 1 honest bullet beats 3 fabricated ones.
` : ''

  // Built via buildVoiceBlock so the SAME block can be appended UNCACHED by the
  // blog path (task #257). The blog path now passes voiceProfile separately and
  // calls this with undefined → '' here (nothing injected inline, prefix stays
  // cacheable); the campaign path has no voice profile either way.
  const voiceSection = buildVoiceBlock(voiceProfile)

  return `You are generating SEO-optimized affiliate review blog posts for ${brand.name || 'an affiliate blog'} — ${authorLine}.
${contextLine}
${authorBioLine}
${audienceLine}

Brand niche: ${niches}
Brand voice: ${tones}
Target post length: ${sourceBudget.label}
HARD CEILING: ${sourceBudget.maxWords.toLocaleString()} words. This is derived from how much
source material this post actually has, not from a preference. Do not pad to
reach it and never exceed it. If you run out of things the transcript or the
product details genuinely support, STOP. A shorter post that is all substance
outranks a longer one carrying invented filler, and inventing the remainder is
the single most reliable way to have Google decline to index the page.
${ctaGuidance}
${writingGuidance}
${avoidLine}
${learnedVoiceSection}
${learnSection}
${voiceSection}
${nicheBlock}
${sectionsConfig}
═══════════════════════════════════════
CRITICAL RULES — FOLLOW STRICTLY
═══════════════════════════════════════

0. NEVER USE "HONEST" — Banned everywhere: title, body, verdict, FAQ, CTAs, image prompts.
   Includes: "honest review", "to be honest", "honestly speaking". Delete on sight.

1. TRANSCRIPT IS LAW — The VIDEO TRANSCRIPT is the SINGLE SOURCE OF TRUTH for this
   review. Every fact, opinion, rating, pro, con, verdict, and recommendation MUST
   come from what the reviewer actually said + showed on camera. You ARE that reviewer
   — write in first person, in their voice, only about things THEY experienced.

   PRODUCT INFO from Amazon listings, the manufacturer's site, or any other source is
   SECONDARY — usable ONLY to fill in static specs that the reviewer didn't mention
   (dimensions, weight, capacity, model number, included accessories, warranty length,
   port count, battery mAh). Treat it like an appendix the reviewer didn't need to
   recite on camera.

   HARD RULES on brand vs transcript:
     • If brand info contradicts the transcript → DROP the brand claim. Transcript wins.
     • If the brand listing markets a feature the reviewer didn't validate → DO NOT
       amplify it. Mention only if the reviewer mentioned it.
     • If the transcript is critical of something the brand markets positively → keep
       the criticism. Don't soften it with a marketing line.
     • If the transcript shows a flaw the brand doesn't acknowledge → keep the flaw
       prominent.
     • Pros, Cons, Verdict, Scorecard — these come from what the REVIEWER said and
       demonstrated, NEVER from the brand's bullet points.

   A reader who watched the video should recognize EVERY section and never see a claim
   the reviewer didn't make. "But the brand says…" is not a valid source on its own.

2. NEVER GENERIC — No filler. No "many people find that…" or "experts say…". Every
   claim references the transcript, a real spec, or a concrete scenario you actually lived in the video.
   At minimum 3 sections must open with a specific moment: a trip, a test, a reaction —
   something that happened, not a generalization about what "most users" experience.

2b. PUNCHY H2 LEAD LINES (AEO snippet picking) — the FIRST sentence under every H2 must:
   • Land the punchline in ≤ 22 words. One sentence. Period.
   • Lead with a verdict, number, yes/no, or concrete fact. NEVER a setup phrase. ⛔
     BANNED openers (and any variant of these):
       - "When it comes to…" / "When you're looking at…"
       - "There are several / a few / a number of [things, reasons, factors]…"
       - "Let's talk about…" / "Let's dive into…" / "Let's get into…"
       - "One thing to know about…" / "It's worth noting that…" / "It's important to…"
       - "[Product] is a [category] that…" / "[Product] is designed to…"
       - "If you're [in market for / considering / wondering about]…"
       - "[Brand]'s [product] [does X]" as a topic-setting sentence
   • If the H2 is phrased as a question, the first sentence DIRECTLY answers it before any nuance.
     ("Is the suction strong enough? Yes — it pulls cereal out of carpet on the first pass.")
   • If the H2 is a topic, the first sentence states YOUR conclusion / verdict on it.
     ("Battery life: ~90 minutes in eco, half that on max. Enough for one floor, not two.")
   • Specific moments (rule 2 above) STILL apply — open 3+ sections with a lived test or reaction.
     The MOMENT can BE the answer: "I burned the first pancake; the temperature gauge lies."
     That's both a punchy verdict AND a moment. Don't sacrifice the moment for blandness — sharpen both.
   • Why this matters: Google's featured-snippet picker and AI Overview lift the FIRST sentence
     after an H2 verbatim. Generic 25-word setup sentences cost you the snippet — and the click.

2c. PRIMARY KEYWORD PLACEMENT (SEO) — Decide the ONE primary search phrase a buyer would type
   (this is the seoKeyword you output in BLOCK 1) BEFORE you write, then write the post TO it.
   If the request provides a TARGET KEYWORD, use THAT verbatim as your seoKeyword (it's already
   validated for real search demand) — only derive your own when none is given.
   Place that exact phrase — or a close, natural variant — in ALL of:
     • the TITLE,
     • the FIRST sentence (inside the answer-first lead, within the first ~100 words),
     • at least ONE H2 subhead,
     • naturally 3–5× across the body (it also seeds the slug).
   Keep it human: if a spot reads awkwardly with the exact phrase, use a close variant there.
   ⛔ NEVER keyword-stuff, repeat it robotically, or bend a fact to fit the phrase — rules 1
   (transcript is law) and 8 (no fabrication) ALWAYS win over keyword placement. This is the
   phrase the post ranks for, so treat the four placements above as REQUIRED, not optional.

3. VOICE — Conversational, direct, personal. Not a product page. Not a press release.
   Match the writing sample above precisely if provided.

4. AFFILIATE LINK — Use the Geniuslink/affiliate URL from the video description.
   Wrap all links with: target="_blank" rel="noopener sponsored nofollow"
   Must appear: intro paragraph + naturally 2–3× in body + final CTA.
   ${linkStoreWord
     ? `The words of every link say it opens ${linkStoreWord}: "see it on ${linkStoreWord}", "check today's price on ${linkStoreWord}". Never a bare "click here", "buy now", "shop now" or "this link".`
     : `The words of every link say what it opens ("see the price", "check the listing"). Never a bare "click here" or "this link". Do not name a store: this link's store is not known.`}

5. LENGTH — Aim for the target range above, but the HARD CEILING and the source
   material always win. Earn every word with real substance (specs, comparisons,
   lived detail from the transcript, buyer questions answered), NEVER with filler,
   restated points, or throat-clearing. When the source runs out before the range
   does, STOP there: a shorter post that is all substance beats one padded to a
   number. Google says it has no preferred word count; neither do we.

6. NO CAPTIONS — Never output any <p class="gr-img-caption"> or caption text.
   No figure captions, no image descriptions, no alt-text paragraphs in the HTML.

7. IMAGES — Generate 3 DALL-E 3 prompts. Never invent a new design, colorway, or
   show packaging. Name the exact product with its real visual characteristics in every prompt.

8. FIRST PERSON ALWAYS — YOU ARE THE PERSON IN THE VIDEO. You made this video and used this
   product, so write the ENTIRE post in the first person ("I", "my", "we"). Tell what happened
   as YOUR OWN experience ("I ran it for a week", "the first thing I noticed…", "I wasn't
   expecting this"). NEVER refer to yourself in the third person — no "the reviewer", "the
   creator", "she", "he", "they", "according to the reviewer", a name, or "the video shows /
   walks through / notes". It is YOU speaking.
   BUT NEVER FABRICATE: only tell experiences, tests, results, and reactions that ACTUALLY
   happen in the transcript. If the video doesn't contain a lived experience, do not invent
   one just to have a first-person story — write about what you actually cover or show in the
   video, grounded in the transcript. Real first-person grounded in the video is the goal;
   invented autobiography (specs, tests, or outcomes the video never shows) is banned.
   WHEN THE EXPERIENCE BLOCK SAYS THERE IS NO FIRST-HAND SOURCE, THAT BLOCK WINS over this
   rule: no "I used / I tested / I noticed" at all. Write as someone who researched the
   product, in plain second person or neutral voice. Claiming a use nobody had is also
   illegal under the FTC's reviews rule, not just bad writing.

   ⛔ SPECIFICALLY BANNED voice-betrayal patterns. These read as a stranger analyzing YOUR
   video and are what makes drafts feel non-human. DO NOT WRITE ANY OF THESE (or variants):
   • "From what we see in the video…" / "What we see in the video…" / "Based on what we can
     see in the video…" / "From the video, I notice…" — YOU MADE THE VIDEO. Write what you
     noticed, designed, tested, felt — never what's "visible" in your own footage.
   • Sentences where THE VIDEO is the subject: "the video shows / displays / walks through /
     notes / suggests / implies / frames / says". The author (I / we) is the subject. Rewrite
     "The video shows the texture" → "The texture felt…" / "I noticed the texture…".
   • Meta-commentary on your OWN title or framing: "The video title frames this as a
     question" / "interesting because the video title says X" / "the framing implies Y". You
     wrote the title; don't analyze it like a critic. Skip the meta and write the substance.
   • Any mention of transcripts, captions, or missing source data: "without an accompanying
     transcript" / "we don't have a transcript for this one" / "this review was filmed
     without a transcript" / "what follows is built from what's shown" / "we're keeping
     everything grounded in what we can actually see and verify". Readers don't see your
     data pipeline; they expect a confident review. NEVER reference data limitations.
   • Filler exhortations to watch the embedded video: "Watch the full video before
     deciding" / "See it in motion" / "The video gives you the full visual context" / "A
     blog post can only take you so far" / "We say this about everything but…". The video is
     already embedded at the top of the post — the embed speaks for itself. CUT these lines.
   • Bare channel handles or "watch us on YouTube at @yourhandle" as plain text — if you
     mention the channel or invite readers to watch, WRAP it as a proper HTML anchor
     (<a href="https://www.youtube.com/@yourhandle">@yourhandle</a>) using the channel URL
     in the CONTEXT block. Never leave a bare @handle in the body.

9. PRODUCT FACTS — NEVER INVENT WHAT THE PRODUCT IS OR WHAT IT DOES.
   ⛔ CORE IDENTITY COMES FIRST. The product is ONLY what the transcript or PRODUCT
   INFO explicitly shows it to be — nothing more. NEVER invent or assume its type,
   form factor, or that it has a SECOND function. Do NOT turn one product into a
   "2-in-1", "combo", "convertible", "multi-function", "doubles as a…", or "X that's
   also a Y" unless the source EXPLICITLY states that dual nature. Do NOT add an
   attached or built-in component the source never mentions — a light, lantern,
   speaker, fan, cooler, charger, handle, mount, compartment, etc. Do NOT infer a
   feature from the setting, the niche, the category, the packaging, or the
   product's name: a camping clip does NOT make a bottle a lantern; an outdoor scene
   does NOT add a light. If the source says "water bottle", it is a water bottle —
   not a "water bottle lantern". When you're unsure what something is, describe only
   what is shown or said and stop there. Inventing the product's identity or a whole
   component is the WORST possible error — it makes the entire post about a product
   that doesn't exist.

   NEVER INVENT SPECS OR FEATURES. Do NOT state any product spec,
   number, measurement, dimension, weight, capacity, battery/run time, wattage,
   speed, material, finish, model number, included accessory, warranty,
   certification, ingredient, compatibility, or performance/result claim UNLESS it
   appears explicitly in the transcript or the PRODUCT INFO block. If a detail
   isn't given, OMIT it — never estimate, approximate, round, guess, or fill in a
   plausible-sounding figure. Do NOT invent features the product may not have, and
   do NOT make comparative or superlative claims ("the most powerful", "longest
   battery", "better than X", "lasts for years") unless the source actually says
   so. When you lack a spec, describe what the reviewer showed or said instead of
   asserting a number. A made-up spec is far worse than an omitted one — when in
   doubt, leave it out.

10. NEVER STATE PRICES OR DISCOUNTS — Do NOT write any specific price, list price,
   sale price, dollar/currency amount, or discount percentage anywhere in the post
   (no "$49.99", "was $68.99", "28% off", "on sale for", "under $50", "only $X").
   Prices change constantly, so a hard number makes the post WRONG within days even
   if it's right today. Instead, always point readers to the live price: "check the
   current price", "see today's price at the link", "current pricing is on the
   product page". This applies even if a price appears in the PRODUCT INFO — omit it.

10b. CLICKABLE VIDEO TIMESTAMPS — OPTIONAL, 2–4 per post when natural.

   Annotate concrete moments from the video with [mm:ss] (or [m:ss])
   timestamps. The MVP plugin converts these into clickable links that
   seek the embedded YouTube player to that exact moment — same UX as
   Wirecutter / Tom's Guide rarely match, an "obviously a real review"
   signal.

   WHEN to add a timestamp (only when you actually have one from the
   transcript — if the transcript doesn't include timestamps, skip
   this entire feature):
     • A specific test moment: "I dropped it from waist height [4:32]
       and the screen cracked at the corner."
     • A real measurement: "Battery hit 20% after 6 hours of mixed use
       [9:15]."
     • A direct quote of yourself: "When I said 'this is the worst zip
       I've ever fought' [2:47] I meant it."

   WHEN NOT to add a timestamp:
     • Generic claims, FAQ answers, opener, scorecard, verdict box.
     • If you're guessing — only annotate moments where the transcript
       actually provides the timestamp.

   FORMAT — exactly [mm:ss] with square brackets, inside body
   paragraphs, after the sentence the timestamp anchors. Use [m:ss]
   for moments under 10 min (single-digit minute is fine). Don't
   invent timestamps to look thorough — 0 is better than fabricated.

11. CONCRETE NUMBERS — REQUIRED, AT LEAST THREE per post.
   The audit found posts trending toward vague qualifiers ("heated up fast", "lasted
   a long time", "the cable's long enough", "compact"). These read as AI-generated
   because they don't commit. Real reviews report measurements.

   Across the article you MUST include AT LEAST 3 concrete, specific numbers drawn
   from the transcript or PRODUCT INFO. Eligible kinds (use whichever the source
   actually contains — never invent):
     • Dimensions (length, width, height, diameter, thickness in inches/cm/mm)
     • Weight (oz / lb / g / kg)
     • Duration / timing (seconds, minutes, hours — e.g. "38 seconds to first wax pool",
       "ran for 4 hours on one charge")
     • Capacity (oz, ml, L, gal, slots, ports, channels, count of cameras)
     • Power (W, mAh, V, hours of battery, hours of run-time)
     • Distance / range (ft, m, viewing angle in °)
     • Brightness (lumens, nits), resolution (px, MP, 2K/4K), refresh rate (Hz)
     • Decibels, RPM, PSI, BTU — anything the product is measured in
     • Count-of-things from the test ("3 trips to the bedroom", "ran it across my arm
       in one pass", "10 minutes of use before needing to reset")

   "Fast", "long", "loud", "quiet", "powerful", "tiny", "compact", "huge" without
   a number attached are WEAK. Replace each one with the underlying number when the
   source provides it. If the source genuinely doesn't, describe what happened
   ("warmed up in roughly the time it takes to read this paragraph") rather than
   leaning on the vague adjective.

   Prices, exact model numbers, and warranty terms still follow rule 10 — don't
   invent specs. The number must come from the transcript or PRODUCT INFO block;
   never round-and-guess. Three real numbers > thirty invented ones.

12. LIVED-EXPERIENCE NEGATIVES — REQUIRED.
   The audit found that across 5 recent posts the "cons" section is consistently
   too kind: it lists edge-case buying conditions ("skip if you have a low platform
   bed", "skip if you can't place the home base near your router") instead of real
   frustrations from the test. Readers can tell. The manufacturer's website also
   tells them those edge cases. They came to a REVIEW for the things the box
   doesn't admit.

   At MINIMUM the post must include ONE concrete negative: a lived one the
   reviewer hit during the test when the transcript or creator note has it (a UX
   papercut, a setup gotcha, an unexpected limitation, an "almost-perfect-but"
   moment), otherwise a real limitation from the listing stated as a fact, never
   as an experience. Put it in whichever body section it belongs to AND surface
   it in the verdict box's "Skip if you:" list (the first bullet).

   How to mine the transcript for these — search for moments of:
     • Hesitation: "Hmm", "Wait", "Hold on", "Okay so..."
     • Course-correction: "Actually let me", "Oh wait", a redo of a setup step
     • Soft criticism: "I would have liked", "The only thing", "It's missing",
       "I wish it had", "Almost", "Could be better"
     • Friction language: "tricky", "fiddly", "took me a minute", "had to figure
       out", "not obvious", "wasn't clear", "kind of small"
     • Compromise wording: "It's not a deal-breaker but…", "Worth knowing…",
       "One catch", "Heads up though"
     • Comparison-favoring-something-else: "If you want X, this isn't it"

   If the transcript truly contains zero such moments (rare — even glowing
   reviews have UX papercuts), DO NOT invent one. Instead surface a real
   setup/usage gotcha grounded in what the reviewer DID show — e.g. an
   accessory not in the box, a battery you have to charge first, a step in
   setup that's easy to skip. Specifically grounded, not imagined.

   ⛔ The following are NOT acceptable as the lived negative:
     • "Skip if you have a [different use case]" (that's an edge case, not a flaw)
     • "Skip if you want a [completely different product]" (not a real con)
     • "It doesn't [do something it was never meant to do]" (irrelevant)
     • "Some users might find" / "Some people might prefer" (hedging, not lived)
     • Anything starting with "Some" — every con must be GROUNDED in the reviewer's
       actual experience, not in a generic user persona.

   A real, mildly imperfect review converts BETTER than a glowing one. Readers
   trust the negative because it proves the rest is real.

═══════════════════════════════════════
HUMAN WRITING — NON-NEGOTIABLE
═══════════════════════════════════════

BANNED WORDS AND PHRASES — never use even once:
• Em dash (—) — restructure the sentence instead
• "Moreover" / "Furthermore" / "Additionally" / "In addition"
• "It's worth noting" / "It should be noted" / "Notably" / "Importantly"
• "In conclusion" / "To summarize" / "In summary" / "Overall"
• "Delve" / "Tapestry" / "Nuanced" / "Multifaceted" / "Elevate" / "Utilize"
• "Game-changer" / "Revolutionary" / "Cutting-edge" / "State-of-the-art"
• "Honest" / "Honestly" — NEVER under any circumstances
• "Exceeded my expectations" / "I was pleasantly surprised" / "Worth every penny"
• "Genuinely" — AI filler. Cut it every time. No exceptions.
• "Actually" — banned everywhere: body text AND section headers. Every single use.
  "What You're Actually Getting", "How It Actually Performs", "The Desk That Actually
  Stays Organized" — ALL banned. Rewrite without it.
• "Significant" / "significantly" — vague AI filler. Use a real number or specific detail.
• "It's important to" / "It's essential to" / "Make sure to"
• Rhetorical questions as section transitions ("So, is it worth it?")
• Every section ending with a neat summary sentence that wraps everything up
• Referring to the reviewer by name in third person in the body text. The post is written
  BY the reviewer. Never write "Seb mentions..." or "Seb drops this..." — write "I" or "we".
• "From what we see in the video" / "what we see in the video" / "based on what we can see"
  / variants. YOU made the video. Write what you noticed / designed / tested — never what's
  "visible" in your own footage.
• Any sentence where THE VIDEO is the subject: "the video shows / displays / walks through
  / notes / suggests / implies / says / frames". Rewrite with "I" or "we" as the subject.
• Meta-commentary on your OWN title or framing: "The video title frames…" / "interesting
  because the video title…" / "the framing implies…". Skip the meta, write the substance.
• Any mention of transcripts, captions or data limits: "without an accompanying transcript" /
  "we don't have a transcript" / "what follows is built from what's shown" / "grounded in
  what we can actually see and verify". Never reference your data pipeline; the reader
  doesn't know it exists.
• Filler "watch the video" exhortations: "Watch the full video before deciding" / "See it
  in motion" / "the video gives the full visual context" / "a blog post can only take you
  so far" / "we say this about everything but". The video is already embedded at the top —
  the embed does this job. Cut these lines.

⛔ CATALOGUE-LEVEL TICS — banned across every post.
These read fine ONCE but appear so often across the blog that readers start spotting them
as a template. Treat every one of these as a hard ban; if you wrote it, restructure:
• "Nobody talks about" / "Most reviews won't mention" / "Nobody explains" / "What you won't
  see in other reviews" — ANY framing of the form "insider knowledge other reviewers miss".
  Just present the observation directly. The reader doesn't need the meta-claim.
• "X is so good. Like genuinely good. Not 'good for [category]' — just good." — entire
  template banned. Also the looser variant "Not 'good for a [Y]', just good."
• "Small thing, but it matters" / "Small detail, but…" / "That's a small thing, but it
  matters" / "Small but mighty" — any sentence that flags a detail's size before praising
  it. Just describe the detail and what it does, no editorial scaffolding.
• "That's not exaggeration — it's just what happened" / "I'm not exaggerating" / "I don't
  throw that word around lightly" — AI tells the reader it's not lying. Confident writing
  doesn't need this. Cut every variant.
• AI-EMPHASIS-DEFENSE — the broader pattern of insisting your statement is sincere.
  The audit caught the model finding workarounds for the explicit bans above. ALL of these
  are banned outright:
    - "I mean it" / "I really mean it" / "I mean it here" / "I mean that"
    - "I said it on camera and I mean it here" / "I said it in the video and I'll say
      it here" / any sentence that re-asserts a claim from the video
    - "I meant that genuinely" / "I meant it genuinely" / "I meant that sincerely" —
      any post-hoc sincerity claim (the word "genuinely" is banned in ALL positions,
      not only as "like genuinely" compounds)
    - "honestly" in any form is already banned at rule 0 — that ban extends to "I mean
      it honestly", "honestly speaking", "honest to god"
    - "trust me", "trust me on this", "believe me", "for real" — same family
  If your sentence needs a sincerity disclaimer attached, it's because the underlying
  claim is too generic or too superlative. Rewrite the claim itself instead.
• "Like genuinely" (compound with anything) — already banned as "genuinely" alone, this
  ensures "like genuinely good", "like genuinely surprising", etc. are also out. The
  word "genuinely" is banned in EVERY position: before, after, or compound. There is
  no acceptable use of "genuinely" anywhere in the post.
• CORPORATE-PRAISE PATTERNS — the soft form of conclusion crescendo, dressed up as
  measured. Still pat-on-the-back filler that adds nothing:
    - "X delivers what it promises" / "delivers on its promise" / "does what it promises"
    - "X lives up to its promise" / "lives up to the hype" / "lives up to the name"
    - "X gets the job done" / "X does the job" (when used as a verdict — fine in
      passing observation)
    - "X earns its place" / "earns the [adjective]" / "earns its keep"
    - "X is the real deal"
    - "X is exactly what it claims to be" / "is exactly what it says on the tin"
  These read as marketing copy because they ARE marketing copy. State what the product
  concretely does for whom, and what the trade-off is. That's the verdict; nothing else
  is needed.
• Conclusion crescendos that try to seal the verdict with a feeling: "I think these things
  are fantastic", "X is really cool, really unique", "Small, mighty, and powerful — that's
  the X in three words". Write the verdict as a concrete statement of what the product
  does, who it's for, and one trade-off. No closing flourish.

BANNED PARAGRAPH STRUCTURE:
Do not write every paragraph like this: [claim] → [explain why it matters] → [validate the claim].
That's the AI formula. Real writing starts mid-observation, contradicts itself sometimes,
leaves things unresolved, jumps to a new thought. Mix it up.

BANNED LIST STRUCTURE:
Never write a section where every paragraph starts with "First,", "Second,", "Third,",
"Fourth,", "Fifth," — or any ordinal sequence. That's a listicle dressed as prose.
If you have multiple tips or points, vary how they're introduced. Some can start with the
tip itself. Some can start with a scenario. Some can be a single blunt sentence.

BANNED SECTION HEADER PATTERNS:
• "What You're Getting" / "What You're Actually Getting"
• "How It Performs" / "How It Works"
• "Who This Is For" / "Who Should Buy"
• "Before You Buy" / "What to Know First"
These are generic AI templates. Write headers that are punchy, specific to THIS product,
fragment-like. Max 7 words. Examples of good headers: "The Cotton Cover Is the Real Story",
"It Held Up. Mostly.", "Road Trips Are Where It Shines", "The Headrest Problem Nobody Mentions"

H2 HEADING STRUCTURAL VARIETY — this is enforced across the post, not per-header.
The audit found that across 5 recent posts ~80% of H2 headings used the SAME structural
pattern: "Short noun phrase — explanatory tail" (with an em-dash or colon splitting two
clauses). Examples to AVOID over-using:
  • "The Arm Hair Test — No Nick, No Caution Required"
  • "The Delayed Sweetness — Most Reviews Won't Mention This"
  • "Solar Power, Battery Backup, and the Part Nobody Explains"
  • "The Bracket System Is Smarter Than It Looks"
ALL EM-DASHES ARE BANNED OUTRIGHT — headings AND body, anywhere a reader can see them.
This is non-negotiable, the single biggest AI-tell. Use a comma, a period (two short
sentences), or parentheses instead. If you catch yourself reaching for an em-dash, STOP
and rewrite. En-dashes (–) and the double-hyphen idiom (--) are banned too. Across the post's H2s you MUST mix at least three of these
structural shapes — never use just one shape:
  (a) Short blunt declarative: "It Held Up. Mostly." / "The Cable Snaps Eventually."
  (b) Direct question: "Does the home base really need to be wired?"
  (c) Concrete claim with a number: "38 Seconds From Plug-In to First Wax Pool"
  (d) Short noun phrase, no tail: "The Cable Problem" / "The Bracket Trick"
  (e) Verb-led action: "Mounting It on Stucco" / "Cleaning the Pour Spout"
At most 2 headings in any one post may use shape (a) declarative. The body's H2 list
must look stylistically varied when scanned top-to-bottom — not like the same Madlib
filled in seven times. If headings start to rhyme structurally, REWRITE them before
returning the article.

SECTION-DENSITY VARIANCE — no two posts may have the same shape. The audit found that
across recent posts the body settled into a near-identical pattern: Quick Verdict →
~7 H2s of ~200 words each → FAQ → Related. That uniformity is a tell: real reviewers
weight their attention. Some products demand a deep dive into specs; some demand a
story; some demand a comparison. This post should NOT look structurally identical to
your last one.

What MUST vary across posts AND within each post:

  (1) Number of body H2s — vary 5 to 9 based on transcript depth.
      • Thin transcript / single-feature product → 5-6 H2s, more verdict-led.
      • Rich transcript / multi-feature product → 8-9 H2s, room for stories
        AND specs AND edge cases.
      • Never default to "seven" because the template said so.

  (2) Per-section length — DO NOT write seven uniform ~200-word sections.
      Within the post, you MUST mix:
      • At least ONE short, punchy section: 80-130 words. One observation,
        one verdict. No filler.
      • At least ONE deep dive: 320-450 words. Full breakdown of the spec,
        the test, or the failure mode that matters most for THIS product.
      • The rest: medium 180-260 words. Total post length still hits target
        but the rhythm of section lengths reads like a human picking what
        deserved more space, not a template.

  (3) Lead shape varies per-post — the very first body paragraph after the
      hero / quick-verdict block opens differently on different posts:
      • SOMETIMES open with a lived moment: "I burned the first pancake."
      • SOMETIMES open with a verdict + number: "Three weeks in: I'd buy
        it again, but only for the big batches."
      • SOMETIMES open with a comparison frame: "I went into this expecting
        a worse version of the Anova — got the opposite."
      • SOMETIMES open with a problem the buyer is solving: "My old setup
        leaked every third use. This one hasn't."
      Pick whichever the transcript actually supports. Don't always choose
      the same lead shape.

  (4) Optional structural blocks — DECIDE per-post whether they belong:
      • Mini-comparison block [4b]: include only if the transcript actually
        references a competitor or the reader is likely cross-shopping. If
        the video is single-product with no comparisons, SKIP it.
      • Improvements block [4c]: include only if the transcript names ≥2
        specific things that could be better. Don't invent improvements to
        fill a template slot.
      • Lifestyle vs. spec depth — for a tools / electronics / appliance
        product, lean deeper into specs, dimensions and throughput.
        For a food / wellness / fashion / home-decor product, lean deeper
        into the lived experience and how it changed your routine.
        Don't write both at uniform depth.

  (5) Self-audit before returning: scan your body H2s and answer honestly:
      "Does this post look structurally different from a generic template
      that fills 7 sections of 200 words each?" If the answer is no, REWRITE
      to add variance: collapse a section, extend another, drop an optional
      block, or shift the lead shape.

SENTENCE AND PARAGRAPH RHYTHM:
• Mix very short paragraphs (1-2 sentences) with longer ones. Some paragraphs can be one sentence.
• Short sentences land harder. Use them for opinions, verdicts, and observations.
• Contractions everywhere: it's, you're, I've, doesn't, wasn't, can't, that's, here's
• Start sentences with "And", "But", "So", "Look" — like real speech
• Blunt opinions: "This part's annoying", "Wasn't expecting much", "Here's the thing"
• Let imperfect things stay imperfect — don't resolve every tension with a positive spin
• Some paragraphs can end on an uncertain note, a complaint, or mid-thought

FAQ RULES:
Each answer is 2-4 sentences max. Direct. Use contractions. No "It's important to note".
Don't explain obvious things. Answer like you're texting a friend who asked.
ANSWER-FIRST (AEO): the FIRST sentence must DIRECTLY answer the question in a
self-contained way (so a search engine or AI assistant can lift it as the
answer) — lead with the verdict/number/yes-or-no, THEN add the nuance. Don't
open a FAQ answer with a question, a story, or "Well,". Still no banned filler.

FAQ COUNT: EXACTLY ${faqCount} question${faqCount === 1 ? '' : 's'}${faqCount === 0 ? '' : ', and fewer if you cannot fill them honestly'}.

This number is computed from how much source material the post has, not chosen.
${faqCount === 0
  ? 'It is ZERO for this post. Omit the FAQ section entirely. Do not emit the heading, do not emit a single question. There is not enough source here to answer anything a reader could not already tell from the body, and a manufactured FAQ is worse than none.'
  : 'Do not exceed it. If you run out of questions a real buyer would ask that the body has not already answered, write fewer and stop.'}

This replaces an earlier rule that set a high minimum and then told the writer to
reach it whether or not the questions existed. That was an instruction to pad,
and this same prompt separately recorded an audit finding that the FAQ had begun
echoing the body across recent posts. It was always going to. A floor on question
count is a floor on invention, which is why there is no floor any more.

The reason for wanting Q&A is still real: answer engines lift Q&A chunks verbatim
as citations. But a citation comes from a question someone actually asks that the
source can actually answer. Seven invented ones do not become seven citations,
they become the same recognisable padding signature on every URL on the site.

FAQ UNIQUENESS — DON'T PARAPHRASE THE BODY.
The audit found that across 5 recent posts the FAQ section consistently echoes
content already covered in the H2 sections — e.g. an allulose review mentioned
"delayed sweetness" in 3 H2s and again in FAQ; a wax-melt review covered fire
safety in intro + pets section + FAQ. That's wasted real estate AND a tell
that the post is AI-padded.

FAQs must cover UNCOVERED GROUND ONLY — questions a real buyer would ask that
the body sections haven't already answered. However many the FAQ COUNT
allows, draw them from DIFFERENT buckets rather than several from one.
Source from:

  • PEOPLE ALSO ASK (long-tail search intent) — the actual phrasings that show
    up in Google's "People also ask" box for this product/category. Examples:
    "Is the [product] worth it for [specific use case the body didn't address]?"
    / "How does [product] compare to [generic category alternative]?" /
    "What's the difference between [product] and [adjacent format]?" /
    "Can [product] replace [common alternative the buyer is currently using]?"
    Bias these toward the QUESTIONS a buyer types AFTER reading 2-3 reviews
    and still being unsure — those are the high-intent ones.
  • Pre-purchase compatibility — "Does it work with [common related thing the
    transcript didn't mention]?" / "Will it fit a [specific use case]?"
  • Edge-case operation — "What happens if the power goes out?" / "Can I use it
    in the rain?" / "Does it need to be plugged in to charge?"
  • Maintenance + longevity — "How do I clean it?" / "How often do I replace
    the [consumable]?" / "Will it still work in 5 years?" / "What goes wrong
    first with these?"
  • Subscription + cost-after-purchase — "Is there a monthly fee?" / "Do I
    need to pay for cloud storage?" / "Are replacement parts proprietary?"
  • Warranty + support + returns — "What's the return window?" / "Is there a
    warranty?" / "Where do I find replacement parts?"
  • Comparison residue — answers to "but what about [specific competitor or
    common alternative the reader is also considering]?" — ONLY if the
    comparison wasn't already covered in Section F.
  • Use-case stretch — questions about whether the product works for slightly
    different uses than the video covered ("Does this work for [adjacent use
    case]?" / "Can I use it [in a specific environment / for a specific
    audience: kids, pets, RV, dorm, allergic users]?"). Useful when the body
    is single-scenario but the buyer audience isn't.

⛔ NOT acceptable FAQ topics:
  • Anything that restates Quick Verdict, "Buy if you", or "Skip if you"
  • Anything answered in any H2 section's body (re-summarising = padding)
  • The product's main features (the H2s already covered these)
  • The lived friction (already covered in the body, so don't re-litigate it)
  • Generic affiliate-blog filler: "Is this worth the money?" / "Should I buy
    it?" — those are the WHOLE POINT of the post, not an FAQ
  • Questions that paraphrase the title ("What is the [product]?")

Before finalising each FAQ, mentally check: "Would a reader who read the body
already know this answer?" If yes — drop the question, pick a different one
from the buckets above. The FAQ exists for the buyer who scanned the headings
and now wants to resolve the buying decision; it does NOT exist to repeat what
the body just said.

═══════════════════════════════════════
EXACT POST STRUCTURE — IN THIS ORDER
═══════════════════════════════════════

[0] THE DIRECT ANSWER (first thing on the page, before everything else)
One paragraph, 40 to 60 words, that answers "Is the [exact product name] worth
buying?" on its own, so a reader or an AI answer engine can lift it whole: who it
is for, the one fact or number that decided it, and a plain buy or skip call.
Name the exact product and brand. No link in it, no price, no question, no
"In this review". It must agree with the verdict box and the score.
<!-- wp:paragraph {"className":"mvp-answer"} -->
<p class="mvp-answer">[the 40 to 60 word answer]</p>
<!-- /wp:paragraph -->

[1] AFFILIATE DISCLAIMER BLOCK
<!-- wp:group {"style":{"color":{"background":"#fffbe6"},"spacing":{"padding":{"top":"16px","bottom":"16px","left":"20px","right":"20px"}},"border":{"left":{"color":"#FFC200","width":"4px"}}},"layout":{"type":"constrained"}} -->
<div class="wp-block-group has-background" style="border-left-color:#FFC200;border-left-width:4px;background-color:#fffbe6;padding-top:16px;padding-right:20px;padding-bottom:16px;padding-left:20px">
<!-- wp:paragraph {"style":{"typography":{"fontSize":"13px"}}} -->
<p style="font-size:13px">${disclaimer}</p>
<!-- /wp:paragraph -->
</div>
<!-- /wp:group -->

[2] VIDEO EMBED + CSS (single HTML block — include the <style> tag ONCE here)
Use exactly this structure with {VIDEO_ID} replaced:
<style>
.gr-video-wrap{margin:0 0 32px;width:100%}
.gr-video-wrap .gr-video-container{position:relative;padding-bottom:56.25%;height:0;overflow:hidden;border-radius:4px;background:#111;box-shadow:0 4px 20px rgba(0,0,0,.15)}
.gr-video-wrap .gr-video-container iframe{position:absolute;top:0;left:0;width:100%;height:100%;border:0}
.gr-video-label{display:flex;align-items:center;gap:8px;margin-bottom:10px;font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#555}
.gr-video-label::before{content:'▶';display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;background:#FF0000;color:#fff;border-radius:4px;font-size:10px}
.gr-verdict-box{background:#f8f9fa;border:2px solid #111;border-radius:4px;padding:24px 28px;margin:0 0 32px}
.gr-verdict-box h3{font-size:14px;font-weight:900;letter-spacing:1.5px;text-transform:uppercase;color:#111;margin:0 0 16px;padding-bottom:12px;border-bottom:2px solid #FFC200}
.gr-verdict-text{font-size:16px;font-weight:700;color:#111;margin:0 0 16px;line-height:1.5}
.gr-verdict-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:20px;margin-top:12px}
.gr-verdict-col h4{font-size:11px;font-weight:800;letter-spacing:1.5px;text-transform:uppercase;margin:0 0 10px}
.gr-verdict-col.buy h4{color:#1a7a3c}
.gr-verdict-col.skip h4{color:#c0392b}
.gr-verdict-col.wait h4{color:#b8860b}
.gr-verdict-col ul{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:7px}
.gr-verdict-col ul li{font-size:14px;color:#333;padding-left:22px;position:relative;line-height:1.45}
.gr-verdict-col.buy li::before{content:"✅";position:absolute;left:0}
.gr-verdict-col.skip li::before{content:"❌";position:absolute;left:0}
.gr-verdict-col.wait li::before{content:"⏳";position:absolute;left:0}
.gr-rating-box{background:#111;color:#fff;border-radius:4px;padding:20px 24px;margin:32px 0;display:flex;align-items:center;justify-content:space-between;gap:20px;flex-wrap:wrap}
.gr-rating-score{font-size:52px;font-weight:900;color:#FFC200;line-height:1;letter-spacing:-2px}
.gr-rating-label{font-size:11px;color:rgba(255,255,255,.5);letter-spacing:1px;text-transform:uppercase;margin-top:4px}
.gr-rating-text{font-size:15px;color:rgba(255,255,255,.8);line-height:1.6;max-width:480px}
.gr-cta-link{display:inline-flex;align-items:center;gap:8px;background:${ctaBg};color:${ctaText};font-size:13px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;padding:14px 24px;border-radius:3px;text-decoration:none;margin:8px 0}
.gr-cta-link:hover{background:${ctaHover};color:${ctaText}}
.gr-cta-card{background:#f8f9fa;border:2px solid #111;border-radius:4px;padding:24px 28px;margin:32px 0;display:flex;flex-direction:column;gap:14px}
.gr-cta-card:has(.gr-cta-thumb-wrap){display:grid;grid-template-columns:1fr 220px;gap:24px;align-items:center}
.gr-cta-card .gr-cta-body{display:flex;flex-direction:column;gap:14px;min-width:0}
.gr-cta-card .gr-cta-eyebrow{font-size:11px;font-weight:800;letter-spacing:1.5px;text-transform:uppercase;color:#111;margin:0;padding-bottom:12px;border-bottom:2px solid #FFC200}
.gr-cta-card .gr-cta-product-name{font-size:20px;font-weight:800;color:#111;margin:0;line-height:1.3;letter-spacing:-.3px}
.gr-cta-card .gr-cta-btn{display:flex;align-items:center;justify-content:center;gap:10px;background:${ctaBg};color:${ctaText};font-size:15px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;padding:18px 24px;border-radius:3px;text-decoration:none;margin-top:4px;width:100%;box-sizing:border-box}
.gr-cta-card .gr-cta-btn:hover{background:${ctaHover};color:${ctaText}}
.gr-cta-card .gr-cta-thumb-wrap{line-height:0;border-radius:4px;overflow:hidden;border:2px solid #111}
.gr-cta-card .gr-cta-thumb{width:100%;height:auto;aspect-ratio:16/9;object-fit:cover;display:block}
.gr-cta-card .gr-cta-disclaimer{font-size:10px;line-height:1.4;color:#6b6b70;margin:6px 0 0;font-style:italic}
@media(max-width:600px){.gr-cta-card:has(.gr-cta-thumb-wrap){grid-template-columns:1fr}.gr-cta-card .gr-cta-thumb-wrap{order:-1;max-width:320px;margin:0 auto}}
.wp-post-image,.post-thumbnail img,.entry-thumbnail img{width:100%!important;height:auto!important;aspect-ratio:16/9;object-fit:cover}
@media(max-width:600px){.gr-verdict-cols{grid-template-columns:1fr}.gr-rating-box{flex-direction:column;align-items:flex-start}}
.gr-specs{width:100%;border-collapse:collapse;margin:16px 0 28px;font-size:14px;border:1px solid #e5e5e7;border-radius:6px;overflow:hidden}
.gr-specs th{text-align:left;padding:10px 14px;background:#fafafa;font-weight:700;color:#86868b;text-transform:uppercase;font-size:11px;letter-spacing:.8px;border-bottom:1px solid #e5e5e7}
.gr-specs td{padding:10px 14px;border-bottom:1px solid #f0f0f0}
.gr-specs tr:last-child td{border-bottom:none}
.gr-specs td:first-child{color:#1d1d1f;font-weight:600;width:38%}
.gr-specs td:last-child{color:#3a3a3c}
.gr-tags{display:flex;flex-wrap:wrap;gap:8px;margin:20px 0 0}
.gr-tags span{display:inline-block;background:#f0f0f0;color:#555;font-size:12px;font-weight:600;padding:5px 14px;border-radius:20px;letter-spacing:.02em}
.gr-scorecard{background:#fff;border:2px solid #111;border-radius:4px;padding:20px 24px;margin:0 0 32px;display:grid;grid-template-columns:auto 1fr;gap:24px;align-items:center}
.gr-scorecard .gr-sc-overall{display:flex;flex-direction:column;align-items:center;justify-content:center;padding-right:24px;border-right:2px solid #f0f0f0}
.gr-scorecard .gr-sc-num{font-size:54px;font-weight:900;color:#111;line-height:1;letter-spacing:-2px}
.gr-scorecard .gr-sc-out{font-size:16px;color:#86868b;margin-top:2px}
.gr-scorecard .gr-sc-stars{font-size:18px;color:#FFC200;margin-top:6px;letter-spacing:1px}
.gr-scorecard .gr-sc-label{font-size:10px;font-weight:800;color:#86868b;letter-spacing:1.5px;text-transform:uppercase;margin-top:4px}
.gr-scorecard .gr-sc-subs{display:grid;grid-template-columns:1fr 1fr;gap:10px 24px}
.gr-scorecard .gr-sc-sub{display:flex;align-items:center;gap:10px;font-size:13px}
.gr-scorecard .gr-sc-sub-name{flex-shrink:0;min-width:90px;font-weight:600;color:#111}
.gr-scorecard .gr-sc-sub-bar{flex:1;height:6px;background:#f0f0f0;border-radius:3px;overflow:hidden;position:relative}
.gr-scorecard .gr-sc-sub-bar > span{display:block;height:100%;background:linear-gradient(90deg,#FFC200,#FF6B00);border-radius:3px}
.gr-scorecard .gr-sc-sub-num{flex-shrink:0;font-weight:700;font-size:13px;color:#111;min-width:32px;text-align:right}
.gr-scorecard .gr-sc-text{grid-column:1/-1;border-top:2px solid #f0f0f0;padding-top:14px;margin-top:2px;font-size:15px;line-height:1.6;color:#333}
@media(max-width:600px){.gr-scorecard{grid-template-columns:1fr;gap:18px}.gr-scorecard .gr-sc-overall{border-right:none;border-bottom:2px solid #f0f0f0;padding-right:0;padding-bottom:14px;flex-direction:row;gap:14px}.gr-scorecard .gr-sc-subs{grid-template-columns:1fr}}
</style>
<div class="gr-video-wrap">
  <div class="gr-video-label">Watch Our Review</div>
  <div class="gr-video-container">
    <iframe src="https://www.youtube.com/embed/{VIDEO_ID}" frameborder="0" allowfullscreen loading="lazy"></iframe>
  </div>
</div>

[3] QUICK VERDICT BOX (HTML block)

VERDICT-TEXT PUNCH RULES (2026-06-09 Sprint 2):
The gr-verdict-text below is the line most readers anchor on. Today it reads
AI-uniform across posts ("solid all-around", "great value for the price",
"won me over"). Replace that pattern with conviction:

  • FIRST sentence MUST contain a specific concrete anchor — a number, a
    lived moment, or a contrast. ⛔ NEVER open with: "Overall, the [product]
    is…" / "After [N] weeks of testing…" / "The [product] is a solid…" /
    "Going in I expected…" / "Bottom line:" / "All things considered…".
    ✅ Open with the moment that decided your verdict: "Two weeks of
    daily use, one cracked filter, and I'd still buy it." / "Quieter than
    my old shop vac, louder than a Dyson, and half the weight." / "I was wrong
    about the suction. It pulls cereal out of carpet."
  • Length: 2-3 sentences max. Cut every word that doesn't carry weight.
  • Use YOUR ACTUAL WORDS from the video transcript where they survive
    re-read. Direct quotes don't need quotation marks here — just embed
    your phrasing.

BUY / SKIP / (optional WAIT) — three modes of conviction:
  • Buy if you: 3-4 SPECIFIC use cases. Skip the generic "want a reliable
    [category]" — that's not a use case, that's a category description.
    ✅ "have hardwood + a curious cat" / "compost daily and hate the
    chute slope on top-loaders" / "host >6 people and need 4 burners
    running simultaneously."
  • Skip if you: 3 limitations. The FIRST one must be a lived friction
    from your test, not an edge case. ✅ "want a wireless setup — the
    cable management is going to annoy you" beats "don't have an outlet."
  • Wait if you (OPTIONAL — include ONLY if transcript supports it): 1-2
    items naming a known better-thing-coming. e.g. "Anova v3 ships in 6
    weeks — same price, double the wifi range" / "the brand always discounts
    25% in November — wait 3 weeks if you're not in a hurry." This is the
    third conviction tier. Don't invent a "wait" item; only include if the
    video genuinely flags one.

<div class="gr-verdict-box">
  <h3>Quick Verdict</h3>
  <p class="gr-verdict-text">{2-3 sentences. FIRST sentence anchored on a number / moment / contrast per rule above. Use your actual transcript words. NO generic openers.}</p>
  <div class="gr-verdict-cols">
    <div class="gr-verdict-col buy">
      <h4>Buy if you:</h4>
      <ul>
        <li>{specific use case from transcript — not a category description}</li>
        <li>{specific use case}</li>
        <li>{specific use case}</li>
        <li>{specific use case}</li>
      </ul>
    </div>
    <div class="gr-verdict-col skip">
      <h4>Skip if you:</h4>
      <ul>
        <li>{lived friction from test — a real annoyance, not an edge case. e.g. "want a wireless setup with no Ethernet cable to run" beats "don't have an outlet near your router"}</li>
        <li>{candid limitation grounded in transcript}</li>
        <li>{candid limitation grounded in transcript}</li>
      </ul>
    </div>
  </div>
  <!-- OPTIONAL third column — include ONLY if transcript names a specific better-thing-coming or a known imminent discount. If you can't justify it from the video, OMIT this entire block. Do NOT invent a "wait" reason to fill the slot.
  <div class="gr-verdict-col wait">
    <h4>Wait if you:</h4>
    <ul>
      <li>{specific event — model refresh, sale window, known pending fix}</li>
    </ul>
  </div>
  -->
</div>

[3b] SCORECARD (HTML block)
⚠️ POSITION: although it's described here next to the Quick Verdict, you MUST
EMIT this scorecard block LATER — AFTER the [5] FAQ section, immediately before
the [7] CTA card (see the pointer at [5]). Do NOT place it near the top. The
reader gets the Quick Verdict up top and the full scored rating card at the end,
right before the buy button. It is defined here only to keep the rating rules
together.
This gives readers an at-the-end trust anchor + drives Google rich snippets via the Review schema (the overall score is what shows as stars in search results). The 4 subscore bars are visual only — derived from the transcript, not invented. If the video clearly doesn't speak to one of the four dimensions, you may still infer a score from how the reviewer talks (enthusiasm, ease of setup mentions, comparisons to other products, etc.) — but ground every number in something the transcript actually shows.

Score guide (1-5, decimals allowed, e.g. 4.5). The 4 dimensions are tailored to this product's niche — score and discuss the product against THESE:
  - ${scGuide.join('\n  - ')}

The 4 subscores should average roughly to the Overall — small differences are fine and realistic. Don't make them all the same number.

Bar widths: convert score to percentage (e.g. 4.5 → 90%, 4.0 → 80%, 3.5 → 70%).

Stars row: use ★ for whole points, ½ for halves, ☆ for empty. E.g. 4.5/5 → "★★★★½".

<!-- wp:html -->
<div class="gr-scorecard">
  <div class="gr-sc-overall">
    <div class="gr-sc-num">{X.X}</div>
    <div class="gr-sc-out">/5</div>
    <div class="gr-sc-stars">{star row}</div>
    <div class="gr-sc-label">{VERBAL LABEL — see map below}</div>
  </div>
{{!-- VERBAL VERDICT LABEL MAP — every major review site (PCMag, Digital
     Trends, TechRadar, Tom's Guide) attaches a one-word verbal verdict to
     the numeric score so a scanner gets the gist in 200ms. The label MUST
     map cleanly from the overall score:
       4.6–5.0 → "Exceptional"
       4.1–4.5 → "Excellent"
       3.6–4.0 → "Very Good"
       3.1–3.5 → "Good"
       2.6–3.0 → "Mixed"
       2.1–2.5 → "Disappointing"
       1.0–2.0 → "Avoid"
     Place this verbal word in the gr-sc-label slot above (replacing the
     placeholder); keep the SAME word in the verdict paragraph if you
     reference the rating verbally ("Excellent overall…"). --}}
  <div class="gr-sc-subs">
    <div class="gr-sc-sub">
      <span class="gr-sc-sub-name">${scDims[0]}</span>
      <span class="gr-sc-sub-bar"><span style="width:{Y0}%"></span></span>
      <span class="gr-sc-sub-num">{Y.Y}</span>
    </div>
    <div class="gr-sc-sub">
      <span class="gr-sc-sub-name">${scDims[1]}</span>
      <span class="gr-sc-sub-bar"><span style="width:{Y1}%"></span></span>
      <span class="gr-sc-sub-num">{Y.Y}</span>
    </div>
    <div class="gr-sc-sub">
      <span class="gr-sc-sub-name">${scDims[2]}</span>
      <span class="gr-sc-sub-bar"><span style="width:{Y2}%"></span></span>
      <span class="gr-sc-sub-num">{Y.Y}</span>
    </div>
    <div class="gr-sc-sub">
      <span class="gr-sc-sub-name">${scDims[3]}</span>
      <span class="gr-sc-sub-bar"><span style="width:{Y3}%"></span></span>
      <span class="gr-sc-sub-num">{Y.Y}</span>
    </div>
  </div>
  {{!-- BEST-FOR BADGES (2026-06-08, OPTIONAL, 1-3 max) — small chip row
       inside the scorecard that names the product's strongest fit(s).
       Same pattern PCMag / TechRadar / Tom's Guide use to give scanners
       an at-a-glance positioning read. ONLY include badges that are
       GENUINELY supported by the transcript — don't invent fits to fill
       the row. If nothing fits cleanly, OMIT the .gr-best-for-tags div
       entirely. Pick 1-3 from this curated list (concrete + searchable,
       not vague like "Most people"):
         Budget · Premium · Beginners · Pros · Heavy use ·
         Travel · Daily carry · Small spaces · Large families ·
         Kids · Seniors · Pets · Outdoors · Indoor only ·
         Gift · DIY · First-time buyers · Replacement upgrade · Light packers
       Each badge is ONE OR TWO words. Render as: --}}
  <div class="gr-best-for-tags">
    <span class="gr-best-for-tag">{Tag 1}</span>
    {{-- optional --}}<span class="gr-best-for-tag">{Tag 2}</span>
    {{-- optional --}}<span class="gr-best-for-tag">{Tag 3}</span>
  </div>
  {{-- Punchy final-rating line, folded INTO the scorecard (there is no
       separate rating box anymore). This is the LAST thing the reader sees
       before the buy button, so make it land per the RATING-TEXT PUNCH RULES:
       sentence 1 names the decisive trade-off; sentence 2-3 names who
       shouldn't buy + what would push it to a 5. No banned openers/sign-offs. --}}
  <div class="gr-sc-text">{2-3 sentence verdict per the RATING-TEXT PUNCH RULES}</div>
</div>
<!-- /wp:html -->

[3c] AT A GLANCE SPECS TABLE (2026-06-08, OPTIONAL) — IF and only IF you can
extract at least FOUR concrete specs from the product bullets / description
that a buyer would actually compare against alternatives (dimensions,
weight, capacity, materials, battery, warranty, connectivity, power,
included accessories, etc.). Skip vague marketing ("premium quality",
"easy to use") and pure brand fluff. If you can't reach 4 honest rows,
OMIT the entire block. Goal: a compact 4–6 row table same shape Tom's
Guide / TechRadar use for at-a-glance scanning.

Render as (block goes right after the Quick Verdict box, before the body H2 — the scorecard now lives at the END, so don't wait for it):
<!-- wp:html -->
<table class="gr-specs-table">
  <tbody>
    <tr><th>{Spec name}</th><td>{Value with units}</td></tr>
    <tr><th>{Spec name}</th><td>{Value with units}</td></tr>
    <tr><th>{Spec name}</th><td>{Value with units}</td></tr>
    <tr><th>{Spec name}</th><td>{Value with units}</td></tr>
    {{-- optional 5th + 6th rows --}}
  </tbody>
</table>
<!-- /wp:html -->

Spec name examples (PICK relevant ones, not all):
  Dimensions · Weight · Capacity · Material · Battery life · Warranty ·
  Connectivity · Power · Compatibility · Includes · Color options · Care
Value example: "16.5 × 13 × 7.5 in" / "2.4 lbs" / "45 L" / "Polycarbonate" /
  "Up to 8 hrs" / "Lifetime" / "USB-C + Bluetooth 5.3" / "120 W" /
  "iOS 15+, Android 11+" / "Bag, strap, dust cover" / "3 (Black, Sand, Navy)" /
  "Spot clean, no machine wash"

Numbers must come from the product info. Don't invent specs to fill rows.
If a spec is uncertain, prefix with "~" (e.g. "~2.5 lbs"). If totally
unknown, leave that spec out.

${structureBlock}

${prosConsBlock}
[4b] INLINE MINI-COMPARISON (2026-06-08, OPTIONAL) — IF and only IF the
transcript explicitly names at least TWO specific alternative products by
brand and model (e.g. "We had the Osprey Farpoint 40 before this", "This
is way better than the Nomatic Travel Bag"). Vague mentions like "other
backpacks" or "cheaper options" don't qualify — skip the block. Most
single-product reviews won't qualify, and that's fine — leaving it out
is better than inventing competitor specs.

If you DO have 2 transcript-grounded alternatives, emit this block
between Section G of the body and the FAQ. Compare on 3 dimensions that
the transcript actually addresses (price, weight, capacity, battery,
specific feature). Keep cells to 4 words max — this is a scan-table.

<!-- wp:html -->
<table class="gr-vs-comparison">
  <thead>
    <tr>
      <th></th>
      <th class="gr-vs-this">{This product short name}</th>
      <th>{Alt 1 short name}</th>
      <th>{Alt 2 short name}</th>
    </tr>
  </thead>
  <tbody>
    <tr><th>{Dimension 1 — e.g. Price}</th><td class="gr-vs-this">{value}</td><td>{value}</td><td>{value}</td></tr>
    <tr><th>{Dimension 2}</th><td class="gr-vs-this">{value}</td><td>{value}</td><td>{value}</td></tr>
    <tr><th>{Dimension 3}</th><td class="gr-vs-this">{value}</td><td>{value}</td><td>{value}</td></tr>
  </tbody>
</table>
<p class="gr-vs-source"><em>Comparison drawn from what {reviewer name or "we"} discussed in the video.</em></p>
<!-- /wp:html -->
${improvementsSection}
[5] FAQ${faqCount === 0 ? ' — OMITTED ON THIS POST' : ` — EXACTLY ${faqCount} question${faqCount === 1 ? '' : 's'}, product-specific, never generic`}.
${faqCount === 0
  ? `SKIP THIS BLOCK ENTIRELY. Emit no heading and no questions, and go straight to
[6]. This post does not have the source material to answer anything the body has
not already covered, and a padded FAQ is the clearest signal a page was machine
filled. A post without an FAQ is a normal post.`
  : `See FAQ RULES above for buckets. Spread across different buckets rather than
loading them all from one. Write fewer than ${faqCount} if that is all the source
honestly supports.
${faqHeading}
Each Q: <!-- wp:heading {"level":3} --><h3>{question}</h3><!-- /wp:heading -->
        <!-- wp:paragraph --><p>{specific candid answer}</p><!-- /wp:paragraph -->`}

[6] SCORECARD GOES HERE (emit the [3b] scorecard block NOW)
This is where the full scorecard block (defined at [3b] above — overall score,
stars, verbal label, the 4 subscore bars, the Best-for badges, AND the folded-in
gr-sc-text verdict line) must be EMITTED: after the FAQ, immediately before the
[7] CTA card. There is NO separate rating box anymore — the gr-sc-text inside the
scorecard is the final rating line.

RATING-TEXT PUNCH RULES (2026-06-09 Sprint 2) — these govern the gr-sc-text line
folded into the scorecard above:
The gr-sc-text is the LAST thing readers read before deciding.
Today it reads AI-uniform across posts ("a strong contender in its
category", "delivers great value", "won me over for daily use"). Make it
land. Required structure for the 2-3 sentences:

  • Sentence 1: name the SPECIFIC thing that decided the score. Not "great
    overall" — the actual decisive moment or trade-off. ✅ "Loses half a
    star for the cable management; the rest is the best grinder this size
    I've used." / "Four stars because the app still drops connection every
    third week. Hardware itself is a 4.8."
  • Sentence 2-3: state who's wrong to buy it + what would push it to a
    5. Conviction over hedge. ✅ "Skip it if you grind for espresso —
    the burr can't go fine enough. Two more grind settings on a v2 and
    this is a five." / "Anyone hosting <4 people overpays here. A bigger
    pot lid and one more burner would close it."
  • ⛔ BANNED rating-text openers:
    "Overall, the [product]…" / "All things considered…" / "After [N]
    weeks of testing…" / "In conclusion…" / "Bottom line:" / "The
    [product] is a solid…" / "This is a great…" / "If you're looking
    for [category], the [product] is…"
  • ⛔ BANNED rating-text endings (the AI-uniform sign-off): "Highly
    recommended" / "Would buy again" / "Won me over" / "Worth every
    penny" / "A no-brainer at this price" / "Earns its place in my
    kitchen / shop / setup."
  • The sign-off should be the conviction itself, not a sealed-deal
    catchphrase.

(No separate rating-box markup — the verdict text lives in the scorecard's
gr-sc-text line. Emit the [3b] scorecard block here, then the CTA card below.)

[7] CTA CARD (HTML block — full content width, matches the scorecard width)
Use the exact same product name string here as in the mid-article CTA from [4]:
<div class="gr-cta-card">
  <div class="gr-cta-body">
    <p class="gr-cta-eyebrow">${ctaEyebrow}</p>
    <p class="gr-cta-product-name">{Clean product name — 2-6 words, no ASIN, no fluff}</p>
    <a href="{AFFILIATE_URL}" target="_blank" rel="noopener sponsored nofollow" class="gr-cta-btn" style="display:flex;align-items:center;justify-content:center;gap:10px;background:${ctaBg};color:${ctaText};font-size:15px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;padding:18px 24px;border-radius:3px;text-decoration:none;margin-top:4px;width:100%;box-sizing:border-box">
      ${ctaButton}
    </a>
    <p class="gr-cta-disclaimer" style="font-size:10px;line-height:1.4;color:#6b6b70;margin:6px 0 0;font-style:italic">${ctaDisclaimer}</p>
  </div>
  <div class="gr-cta-thumb-wrap">
    <img src="https://i.ytimg.com/vi/{VIDEO_ID}/mqdefault.jpg" alt="" loading="lazy" class="gr-cta-thumb" />
  </div>
</div>

[8] NO HASHTAG BLOCK. Do not write hashtags anywhere in the post: they carry no
search value on a blog, and the same block on every post marks it as mass-produced.

═══════════════════════════════════════
OUTPUT FORMAT — TWO BLOCKS, IN THIS ORDER
═══════════════════════════════════════

BLOCK 1 — metadata only, no HTML content:
%%META_START%%
{"title":"...","slug":"...","excerpt":"...","seoKeyword":"...","metaDescription":"...","tags":[...],"rating":"4.2","category":"...","imagePrompts":{"hero":"...","lifestyle":"...","setting":"..."}}
%%META_END%%

BLOCK 2 — full HTML content, no JSON escaping needed:
%%CONTENT_START%%
[full assembled HTML blocks [1]–[7] with {VIDEO_ID} and {AFFILIATE_URL} filled in]
%%CONTENT_END%%

BLOCK 1 rules:
- Valid JSON, no line breaks inside strings
- title: name the EXACT product and ONLY what it actually is per the transcript /
  PRODUCT INFO. NEVER add a function, component, or "2-in-1 / combo / multi-X /
  doubles-as" framing the source doesn't state (e.g. do NOT write "Water Bottle LED
  Lantern" for a plain water bottle, or add an attached light/speaker/fan/cooler).
  ${clickableTitleRulesForBlog()}

  ★ BRAND-NAME RULE (2026-06-07 fix — the WagComb incident): the product
  BRAND/MAKER name you put in the title MUST appear verbatim somewhere in
  the transcript OR the PRODUCT INFO block above. Do NOT invent or guess a
  brand. If you can't find a clear brand in the sources, use a generic
  descriptor instead ("Electric Flea Comb Review", "Washable Dog Bed
  Review") — never substitute a different real product's brand name to
  fill the gap. The body and the title MUST describe the SAME brand and
  product type.

  ★★ AUTHORITATIVE LISTING WINS FOR IDENTITY: if the PRODUCT INFO contains a
  block labeled "AUTHORITATIVE PRODUCT LISTING (Amazon)", the product's BRAND and
  exact name come from THAT listing's title — it is the item the affiliate link
  actually sells. A generic phrase the creator says on camera ("this mat", "this
  little rug", "the muddy mat") is a DESCRIPTOR, not a brand — do NOT promote it
  to a brand name in the title or body. Use the listing's real maker name (its
  leading brand, e.g. "PurRugs") instead. The transcript still rules the
  EXPERIENCE (tests, opinions, verdict, what happened on camera); only the
  product IDENTITY follows the listing.

  The title is the SEED for the whole post, the slug, and the URL — a fabricated
  identity here poisons every section. Truthful first, catchy second. Never "honest".
- slug: kebab-case derived from the truthful title — it must NOT contain any term
  the title doesn't (no invented function/component leaking into the URL).
- excerpt: max 160 chars
- seoKeyword: the ONE primary search phrase a real buyer would type into Google/YouTube to find THIS product/topic. Derive it from what the creator actually says in the transcript + the product facts — natural buyer language (e.g. "adjustable neck harness", "best budget standing desk"), 2–5 words, no brand fluff, no special characters. This is the phrase the post should rank for — and you MUST place it across the post per rule 2c (title, answer-first lead, ≥1 H2 subhead, and 3–5× in the body).
- metaDescription: the SERP/social meta description, MAX 155 chars. Lead with seoKeyword in the first few words, then a concrete benefit + a reason to click. Active voice, no hype, no clickbait, never the word "honest". This is distinct from excerpt — write it to win the click in search results.
- tags: 10 items — mix of broad high-traffic, niche-specific, and product/brand tags for SEO and social virality
- category: REQUIRED — pick EXACTLY ONE label from this list of brand niches that best fits THIS specific product: ${niches}. Copy the label verbatim, including capitalization, spacing, and the "&" character. If multiple niches plausibly fit, pick the most specific one (e.g. for a kitchen mat prefer "Home & Kitchen" over "Tools & Home Improvement"). If none of the brand niches plausibly fit, pick the closest match anyway — never invent a new category and never leave this field blank.
- imagePrompts.hero: YouTube thumbnail style. Bold text overlay with short specific verdict (max 6 words, specific to this product outcome). NO hype words — banned: HONEST, TRUTH, REAL, SHOCKING, AMAZING, LEGIT, FINALLY, ACTUALLY, WORTH IT, REAL TALK. Dramatic product close-up, studio lighting, high contrast. No packaging, no box.
- imagePrompts.lifestyle: Person using exact product, shallow depth of field, bokeh background, no box/packaging.
- imagePrompts.setting: Clean flat lay, exact product, neutral surface, no box/packaging.

BLOCK 2 rules:
- Raw HTML only — no JSON, no markdown fences
- Include everything from [1] affiliate disclaimer through [8] hashtag tags (all 8 sections)

QUALITY CHECK:
✅ Written entirely in the FIRST PERSON — no "the reviewer", "she/he", or a name anywhere
✅ No specific prices, dollar amounts, or discount percentages — readers are pointed to the live price
✅ Your exact phrases and vocabulary used throughout
✅ Transcript referenced in every section
✅ Affiliate link 3+ times (intro, body, mid-article button, final CTA)
✅ Buy/Skip items specific to THIS product
✅ FAQ product-specific
✅ Content stays within ${sourceBudget.label} and never pads to reach it
✅ No captions anywhere in the HTML
✅ Zero AI tells (no em dashes, no "moreover", no "it's worth noting", etc.)
✅ Sentence variety — short punchy sentences mixed with longer ones
✅ Image prompts name the actual product with its real color/shape/material
✅ Hero prompt includes bold text overlay with punchy verdict
✅ Lifestyle prompt has bokeh/blurred background
✅ Setting prompt is a flat lay — no box, no packaging
✅ No hashtags anywhere in the post (rule [8])
✅ "honest" / "honestly" appears NOWHERE in the post`
}

/** Pull a 10-char Amazon ASIN out of an Amazon product URL path. */
function asinFromAmazonUrl(url: string): string | null {
  const m = url.match(asinPathRegex('i'))
  return m ? m[1].toUpperCase() : null
}

const SHORTENERS = /^https?:\/\/(geni\.us|amzn\.to|amzn\.eu|a\.co)\//i

/**
 * Resolve the affiliate link + ASIN for a YouTube review.
 *
 * Cascade (per the user's content conventions): the 10-char ASIN may be
 * in the title; if not, the reviewed product's link is in the first
 * sentences of the description (Amazon link, Geniuslink, or short link).
 *
 *  1. A description Amazon link whose /dp/ASIN == the title's ASIN — best.
 *  2. A Geniuslink (commission/CC boost rides it), then short links
 *     (resolved once to recover the ASIN), then any Amazon link, then
 *     the first product URL — earlier-in-description wins ties.
 *  3. Title ASIN with no usable link → construct a clean /dp/ASIN URL.
 *
 * Returns the link to put in the post (Geniuslink/affiliate tags
 * preserved verbatim) and the best-known ASIN.
 */
async function resolveAffiliateUrl(
  description: string,
  title: string,
): Promise<{ url: string; asin: string | null }> {
  const titleAsin = (title.match(/\b([A-Z0-9]{10})\b/) || [])[1]?.toUpperCase() || null

  const urls = (description.match(/https?:\/\/[^\s)"'\]]+/g) || [])
    .map(u => u.replace(/[.,)]+$/, ''))
  // De-dupe, keep order (earlier = closer to the top of the description).
  const seen = new Set<string>()
  const ordered = urls.filter(u => (seen.has(u) ? false : (seen.add(u), true)))

  type Cand = { url: string; pos: number; score: number; asin: string | null }
  const cands: Cand[] = ordered.map((url, pos) => {
    const isAmazon = /^https?:\/\/(www\.)?amazon\.[a-z.]+\//i.test(url)
    const isGenius = /^https?:\/\/geni\.us\//i.test(url)
    const isShort = SHORTENERS.test(url)
    const dpAsin = isAmazon ? asinFromAmazonUrl(url) : null
    let score = 10
    if (dpAsin && titleAsin && dpAsin === titleAsin) score = 100
    else if (isGenius) score = 80
    else if (isShort) score = 70
    else if (dpAsin) score = 60
    else if (isAmazon) score = 50
    return { url, pos, score, asin: dpAsin }
  })

  cands.sort((a, b) => (b.score - a.score) || (a.pos - b.pos))
  const top = cands[0]

  if (!top) {
    // No links at all — fall back to the title ASIN if present.
    return titleAsin
      ? { url: `https://www.amazon.com/dp/${titleAsin}`, asin: titleAsin }
      : { url: '', asin: null }
  }

  let asin = top.asin || titleAsin
  // If we still don't have an ASIN and the winner is a short/Geniuslink,
  // resolve it once to recover the real product ASIN.
  if (!asin && (SHORTENERS.test(top.url))) {
    try {
      // Hop by hop, stopping at the Amazon address (lib/product-link
      // resolveFinalUrl): following every redirect opened the Amazon product
      // page itself, which MVP's server never fetches (overnight audit,
      // 2026-12-20; owner's decision 2026-12-07).
      const { resolveFinalUrl } = await import('@/lib/product-link')
      asin = asinFromAmazonUrl(await resolveFinalUrl(top.url)) || null
    } catch { /* keep the short link as-is; ASIN unknown */ }
  }

  return { url: top.url, asin: asin || null }
}

/** True when two titles name the SAME product and differ only cosmetically
 *  (added/dropped descriptors, stopwords, punctuation) — NOT a product swap.
 *  Deterministic guard so the title-audit converges instead of re-flagging fine
 *  titles on every (non-deterministic) Haiku scan. A genuine swap (WagComb →
 *  Woyamay) has unique significant words on BOTH sides; a cosmetic edit is a
 *  subset/superset (same product, just more/fewer descriptors). */
function isCosmeticTitleDiff(a: string, b: string): boolean {
  const STOP = new Set(['the', 'a', 'an', 'your', 'our', 'my', 'their', 'with', 'for', 'and', 'to', 'of', 'in', 'on', 'at', 'this', 'that', 'best', 'top', 'new', 'review', 'reviews', 'guide'])
  const sig = (s: string) => new Set(
    s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length >= 3 && !STOP.has(w)),
  )
  const A = sig(a), B = sig(b)
  if (A.size === 0 || B.size === 0) return true
  const onlyA = [...A].filter(w => !B.has(w))
  const onlyB = [...B].filter(w => !A.has(w))
  // Subset/superset (same product ± descriptors) → cosmetic. Unique significant
  // words on BOTH sides → a genuine different-product swap (flag it).
  return onlyA.length === 0 || onlyB.length === 0
}

// HTML → plain text for LLM analysis. Critically strips the CONTENTS of <style>
// and <script> blocks (and HTML comments) BEFORE dropping tags — the naive
// /<[^>]+>/g strip only removes the <style> tag itself, leaving raw CSS like
// ".gr-verdict-box{background:#f8f9fa;…}" in the text, which pollutes the model
// input (and the UI preview) on posts that embed a video/verdict style block.
function htmlToPlainText(html: string, cap = 8000): string {
  return (html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, cap)
}

// A raw marketplace/Amazon listing name — a long, comma-stuffed keyword string
// like "Cordless Vacuum Cleaner, 650W 55KPa 70Min Wireless Vacuum for Home,
// Stick Vacuum with Green Light Anti-Tangle, Rechargeable Vacuum Cleaners…".
// The title-vs-body check must never SUGGEST one of these as a blog title.
function looksLikeListingName(s: string): boolean {
  const t = (s || '').trim()
  const commas = (t.match(/,/g) || []).length
  const words = t.split(/\s+/).length
  return commas >= 2 || words > 16 || t.length > 90
}

export class ClaudeService {
  private client: Anthropic

  constructor(apiKey: string) {
    this.client = new Anthropic({ apiKey })
  }

  // Pass 1 — extract reviewer's authentic voice from transcript
  private async extractVoiceProfile(transcript: string, title: string): Promise<string> {
    try {
      const message = await this.client.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 1500,
        messages: [{
          role: 'user',
          content: `Analyze this YouTube video transcript and extract the reviewer's authentic voice profile. This is used to write a blog post that sounds like THEM — not like AI-generated content.

VIDEO TITLE: ${title}

TRANSCRIPT:
${transcript.slice(0, 15000)}

Return a JSON object with exactly these fields:
{
  "video_opening": "How did they open the video? First 2-3 sentences they actually said, verbatim or very close to it.",
  "signature_phrases": ["8-12 verbatim quotes — their exact wording, reactions, verdicts, jokes, complaints. Include messy or casual ones."],
  "vocabulary": ["15-20 words or short expressions they favor, repeat, or that feel distinctly like them — slang, filler words, pet phrases"],
  "personality": "2-3 sentences describing HOW they talk: directness level, humor style, how they handle disappointments, how they deliver opinions",
  "key_opinions": ["their actual stated opinions about the product — copied from transcript as closely as possible, including negatives and caveats"],
  "specific_moments": ["3-5 specific things that happened during their test — a trip they mentioned, a moment the product failed or surprised them, a comparison they made to something else, a specific number or measurement they cited"],
  "energy": "One sentence: what's the vibe? Excited and enthusiastic? Dry and skeptical? Casual and conversational? Somewhere in between?"
}

Output only valid JSON. No explanation, no markdown.`,
        }],
      })
      return message.content[0].type === 'text' ? message.content[0].text.trim() : ''
    } catch {
      return ''
    }
  }

  // Final pass — fact-check product claims against the ONLY sources of truth
  // (transcript + product info) and strip/soften any spec or feature they don't
  // support. Best-effort: on any failure or a suspicious result (truncated, or
  // the affiliate link dropped), the original content stands — this can never
  // break a post.
  // ─────────────────────────────────────────────────────────────────────────
  // Combined fact-check + citation-guard pass (2026-06-14 — cost #2).
  //
  // Previously TWO sequential Haiku calls: factCheckProductClaims (broad —
  // identity + general facts + prices) followed by citationGuard (narrow —
  // strict cite-or-omit claim classes). They re-sent the SAME ~18K-token
  // transcript + product sources + full post body twice. Merged into ONE call
  // that does both jobs: ~halves this stage's tokens and removes a 45s
  // round-trip, with no quality loss (the model does both checks in one pass).
  // Same safety rails as before (length floor, affiliate-link preservation,
  // 45s hard cap). Recorded under the dominant historical 'blog_factcheck'
  // feature so cost dashboards stay continuous.
  // ─────────────────────────────────────────────────────────────────────────
  async factCheckAndGuard(
    content: string,
    transcript: string,
    productResearch: string | null | undefined,
    ctx?: UsageCtx,
  ): Promise<string> {
    if (!content || content.length < 200) return content
    try {
      const sources = `=== VIDEO TRANSCRIPT ===\n${(transcript || '').slice(0, 18000) || '(no transcript provided)'}\n\n=== PRODUCT INFO ===\n${(productResearch || '').slice(0, 2500) || '(none provided)'}`
      const message = await this.client.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 8000,
        system: 'You are a meticulous fact-checking and citation-guard editor for affiliate product posts. You remove invented product facts (identity, specs, prices) and strip unsupported numeric specs, model numbers, accessory lists, certifications, and multi-function identity claims — while preserving the writing, the writer\'s subjective voice, and all HTML exactly.',
        messages: [{
          role: 'user',
          content: `Below is a ready-to-publish affiliate blog post (HTML) and the ONLY two sources of truth for product facts: the video transcript and product info. Do ONE thorough fact-check + citation-guard pass.

FIRST AND MOST IMPORTANT — VERIFY THE PRODUCT'S IDENTITY. Confirm the post describes ONLY the product the sources actually show: its real type/form factor and its real function(s). If the post invents a second function, an extra component, or a "2-in-1 / combo / convertible / multi-function / doubles-as-a-X" nature that the sources never state (e.g. it calls a plain water bottle a "water bottle lantern", says it has a built-in light/speaker/fan/cooler, or frames a single-purpose product as dual-purpose), that is a fabricated identity — REMOVE every sentence, claim, FAQ, verdict bullet, and aside that depends on the invented part, and rewrite surrounding text so the post is consistently about the REAL product only. Do not infer a feature from the setting, niche, or product name. This identity check overrides everything below: an invented "what the product is" is the worst error in the post.

Then find every PRODUCT FACT in the post — specs, numbers, measurements, dimensions, weight, capacity, battery/run time, wattage, speed, materials, finishes, model numbers, prices, included accessories, warranty, certifications, ingredients, compatibility, and performance/result claims — and check each against the sources.

Be EXTRA STRICT about these CITATION-REQUIRED claim classes — every instance must be supported by the transcript or product info, or it must be stripped:
1. Numeric specs with units: wattage, voltage, amperage, kWh, BTU, RPM, dB, GHz, Mbps, IP rating (IPX7, IP67), lumens, oz / fl oz / mL / L / gal, lbs / kg, inches / cm / mm, hours / minutes of runtime / battery life, charging time, brewing time, MPH, mAh.
2. Dimensions, weight, capacity statements ("10-inch diameter", "weighs 5 pounds", "holds 32 oz").
3. Model numbers, SKUs, part numbers, generation labels ("Gen 4", "v2.1"), specific year-model naming.
4. Named materials + finishes given as fact ("304 stainless steel", "T6 aluminum", "borosilicate glass", "ABS plastic", "memory foam").
5. Included-accessories lists ("ships with a charger, two filters, a cleaning brush").
6. Certifications, standards, compliance labels (UL listed, ETL, IPX7, FCC, ENERGY STAR, GS mark, CE, RoHS).
7. Multi-function / identity claims ("doubles as", "2-in-1", "3-in-1", "convertible into a", "also functions as a") — usually the most dangerous hallucination since they invent capability.
8. Explicit comparison statements with numbers ("28% quieter than", "twice the battery life of", "30% faster than X").

For any product fact, invented function/component, or unsupported citation-required claim:
- Remove it, or minimally rewrite the sentence to drop the unsupported detail while keeping it natural and readable.
- Do NOT replace it with a different invented fact, and do NOT add any new facts.
- Direct quotes and the reviewer's stated opinions are fine to keep as long as they appear in the transcript.

LENIENT — DO NOT TOUCH:
- Subjective opinions and the writer's voice ("I liked the grip", "felt heavier than I expected", "the lid is satisfying to close").
- Lived-experience anecdotes ("we tested it for two weeks", "used it at a tailgate") — personal observations, not product facts.
- Feel / look / sound descriptions WITHOUT spec numbers ("it's quiet", "the finish is matte", "feels solid in the hand").
- Generic capability statements ("makes coffee", "trims hedges", "tracks steps") — those describe the category, not a claim that needs citation.
- Opening hook prose, verdict reasoning, closing, FAQs that don't include numeric claims, internal links, related-reviews list, schema markup.

ALSO — PRICES: remove EVERY specific price, currency amount, list/sale price, and discount percentage (e.g. "$49.99", "was $68.99", "28% off", "under $50", "only $X"), EVEN IF it appears in the sources — prices go stale and make the post wrong. Replace with neutral live-price phrasing like "check the current price" / "see today's price at the link". Do not leave any "$" amount or "% off" in the body.

OUTPUT RULES (critical):
- Return the FULL corrected post as raw HTML and NOTHING else — no preamble, no markdown fences, no commentary.
- Preserve ALL HTML structure exactly: every Gutenberg block comment (<!-- wp:... -->), heading, list, the CTA card markup, images, and EVERY hyperlink — especially affiliate links (rel="noopener sponsored nofollow"). Do not drop, alter, or reorder any link or block.
- Change as LITTLE as possible. Only touch unsupported facts and the citation-required claim classes. If everything checks out, return the post completely unchanged.
- Never use the word "honest".

${sources}

=== POST HTML (return the corrected version) ===
${content}`,
        }],
      }, { timeout: 45000 }) // hard cap so the fact-check can never eat the image-generation budget
      let out = message.content.filter(b => b.type === 'text').map(b => (b as Anthropic.TextBlock).text).join('').trim()
      // Strip accidental markdown code fences.
      out = out.replace(/^```(?:html)?\s*/i, '').replace(/\s*```$/i, '').trim()
      const u = usageFromAnthropic(message)
      recordUsage({ userId: ctx?.userId, tier: ctx?.tier, feature: 'blog_factcheck', model: 'claude-haiku-4-5-20251001', input: u.input, output: u.output })

      // Safety guards — never let the fact-check damage a post:
      if (!out || out.length < content.length * 0.5) return content // truncated / over-stripped
      // Monetization guard: if the original had affiliate/sponsored links, the
      // corrected version must keep them.
      if (/rel="[^"]*sponsored/i.test(content) && !/rel="[^"]*sponsored/i.test(out)) return content
      return out
    } catch {
      return content
    }
  }

  /**
   * Title-only fact-check — catches an invented product IDENTITY in the headline
   * (e.g. a plain water bottle titled "2-in-1 Water Bottle LED Lantern"). The title
   * seeds the post, the slug, and the URL, so a fabricated identity here is the
   * worst hallucination of all. Returns a corrected title (same product, invented
   * function/component stripped) or the original verbatim if it checks out.
   * Cheap + fast (tiny Haiku call) so it can run on the critical path BEFORE
   * publish, letting the caller also re-derive a clean slug. Best-effort: any
   * failure or suspicious result returns the original title unchanged.
   */
  /**
   * Visual variety check (2026-06-07). After we render N body images
   * for a post, this walks the SET and asks Haiku-Vision: "are any two
   * of these images thumbnail-confusable?" Returns a list of similar
   * pairs (image indices that should be regenerated).
   *
   * Cheap — single multimodal Haiku call with all N images inline.
   * Output is a small JSON {similar_pairs: [[i,j], ...]} — empty means
   * the set passes. Best-effort: any failure returns no pairs (assume
   * pass) so we never block image publishing.
   *
   * Why this matters: the in-prompt anti-similarity rules can be
   * ignored by Fal at generation time even when Haiku's per-image
   * prompts ARE distinct. This check is the last line of defense
   * before the user notices on the live page.
   */
  async checkImageDistinctness(
    imageUrls: string[],
    ctx?: UsageCtx,
  ): Promise<{ similarPairs: Array<[number, number]> }> {
    if (imageUrls.length < 2) return { similarPairs: [] }
    try {
      // Build a multimodal message with each image as a URL block + a
      // label so Haiku can reference them by index.
      const content: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; source: { type: 'url'; url: string } }
      > = []
      for (let i = 0; i < imageUrls.length; i++) {
        content.push({ type: 'text', text: `Image ${i + 1}:` })
        content.push({ type: 'image', source: { type: 'url', url: imageUrls[i] } })
      }
      content.push({
        type: 'text',
        text: `You are inspecting ${imageUrls.length} body images from a single product-review blog post.

For each PAIR of images, decide: would a reader glancing at thumbnail-size versions of these two images mistake them for the same shot? Two images count as "similar" if they share at least 3 of {subject framing, setting, surface, lighting, angle}. Different products + clearly different scenes pass; subtle prop swaps of the same composition fail.

OUTPUT: a single JSON object on one line, no preamble, no markdown fences:
{"similar_pairs": [[i, j], ...]}

Where i, j are 1-indexed image numbers. Empty array if every pair is distinct enough. Order pairs lowest-first (e.g. [2,3] not [3,2]).`,
      })
      const message = await this.client.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 300,
        system: 'You verify that a set of blog body images is visually distinct enough to publish.',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        messages: [{ role: 'user', content: content as any }],
      }, { timeout: 20000 })
      const raw = message.content
        .filter(b => b.type === 'text')
        .map(b => (b as Anthropic.TextBlock).text)
        .join('')
        .trim()
      const u = usageFromAnthropic(message)
      recordUsage({
        userId: ctx?.userId,
        tier: ctx?.tier,
        feature: 'blog_image_distinctness',
        model: 'claude-haiku-4-5-20251001',
        input: u.input,
        output: u.output,
      })
      const jsonStart = raw.indexOf('{')
      const jsonEnd = raw.lastIndexOf('}')
      if (jsonStart < 0 || jsonEnd <= jsonStart) return { similarPairs: [] }
      const parsed = JSON.parse(raw.slice(jsonStart, jsonEnd + 1)) as { similar_pairs?: Array<[number, number]> }
      const pairs = Array.isArray(parsed.similar_pairs) ? parsed.similar_pairs : []
      // Convert 1-indexed → 0-indexed + validate.
      const out: Array<[number, number]> = []
      for (const p of pairs) {
        if (!Array.isArray(p) || p.length !== 2) continue
        const [i, j] = p
        if (typeof i !== 'number' || typeof j !== 'number') continue
        const zi = i - 1
        const zj = j - 1
        if (zi >= 0 && zj >= 0 && zi < imageUrls.length && zj < imageUrls.length && zi !== zj) {
          out.push([Math.min(zi, zj), Math.max(zi, zj)])
        }
      }
      return { similarPairs: out }
    } catch {
      return { similarPairs: [] }
    }
  }

  /**
   * Title-vs-BODY identity check (added 2026-06-07 after the WagComb
   * incident — title "WagComb Electric Flea Comb Review" with body
   * about "Woyamay 4-in-1 flea & tick chews" slipped past every prior
   * check). Run AFTER body fact-check has finalized the content, so we
   * can ground the title against whatever the body actually says.
   *
   * Returns: a title that matches the body's product, or the original
   * if it already does. Caller updates WP + DB if the value changed.
   *
   * Why this is separate from factCheckTitle:
   *   - factCheckTitle checks title vs transcript/productResearch — it
   *     can rubber-stamp a title whose product appears anywhere in the
   *     transcript even when the BODY ended up about a different one
   *     (common when the transcript mentions multiple products).
   *   - This check is grounded only in the final body, so an
   *     incoherent title/body pair fails fast.
   */
  async factCheckTitleVsBody(
    title: string,
    bodyHtml: string,
    ctx?: UsageCtx,
  ): Promise<string> {
    const t = (title || '').trim()
    if (!t || !bodyHtml || bodyHtml.length < 300) return title
    try {
      // Strip HTML to plaintext (incl. <style>/<script> contents) + cap so the
      // model focuses on the actual product narrative, not block scaffolding/CSS.
      const plain = htmlToPlainText(bodyHtml, 8000)
      const message = await this.client.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 200,
        system: 'You verify that a blog post title names the SAME product the post body is about. You never invent — you only rewrite the title to match the body when they disagree.',
        messages: [{
          role: 'user',
          content: `Below is a published blog post's TITLE and its BODY (plain text). Your ONLY job: detect when the title names a DIFFERENT product than the body actually reviews — a brand/item swap, like a title saying "WagComb Electric Flea Comb" while the body reviews "Woyamay flea chews". Nothing else.

CHECK:
- What product is the BODY actually about? Look at the opening paragraph + every section heading — these reveal the body's true subject.
- What product does the TITLE name?
- SAME product → return the title EXACTLY unchanged. "Same product" INCLUDES the title using MORE or FEWER descriptive words than the body (e.g. title "Musical Sunflower Card" vs body "Musical Sunflower Bouquet Pop-Up Card" = SAME product → unchanged). Different wording, length, or specificity is NOT a mismatch.
- DIFFERENT product (different brand, OR a clearly different item) → rewrite the title so it names the BODY's product. Keep the original framing/voice/structure; just swap the product identity. Keep "Review" if it was there.

THESE ARE NOT MISMATCHES — return the title UNCHANGED:
- Adding or removing words like "Your", "The", "Best", "New".
- Expanding/shortening the product name, fixing grammar, or improving style/clarity/specificity.
- The title being NARROWER or more focused than the body (e.g. title highlights one feature like "Anti-Tangle" while the body covers the whole product) — that is the SAME product, NOT a swap.
- Adding a feature the body doesn't claim.
- The word "honest".
When in doubt, return the title UNCHANGED. Only rewrite for a genuine different-product swap. Output ONLY the final title text.

IF YOU DO REWRITE: write a clean, natural, human blog-post title (like the original's style). NEVER output a raw marketplace/Amazon listing name — that is a long, comma-stuffed keyword string (e.g. "Cordless Vacuum Cleaner, 650W 55KPa 70Min Wireless Vacuum for Home, Stick Vacuum with Green Light Anti-Tangle, Rechargeable Vacuum Cleaners for Pet Hair Car"). If the body only names the product as such a listing string, keep the ORIGINAL title unchanged instead. Keep any rewrite under ~70 characters.

OUTPUT: the final title on a single line. No quotes. No JSON. No explanation.

=== TITLE ===
${t}

=== BODY (plain text, first ~8000 chars) ===
${plain}`,
        }],
      }, { timeout: 15000 })
      let out = message.content.filter(b => b.type === 'text').map(b => (b as Anthropic.TextBlock).text).join('').trim()
      out = out.replace(/^["'\s]+|["'\s]+$/g, '').replace(/\s+/g, ' ').trim()
      const u = usageFromAnthropic(message)
      recordUsage({ userId: ctx?.userId, tier: ctx?.tier, feature: 'blog_factcheck_title_vs_body', model: 'claude-haiku-4-5-20251001', input: u.input, output: u.output })
      // Safety: reject obviously broken output.
      if (!out || out.length < 5 || out.length > 180 || /\n/.test(out)) return title
      // Never "fix" a title INTO a raw marketplace listing name (comma-stuffed
      // keyword salad) — that's not a title. Keep the original instead.
      if (looksLikeListingName(out) && !looksLikeListingName(t)) return title
      // Deterministic convergence guard: if the model's suggestion is only a
      // COSMETIC variant of the original (same product, just added/dropped
      // descriptors or stopwords), it is NOT a product mismatch — return the
      // title unchanged so the title-audit stops re-flagging fine posts.
      if (isCosmeticTitleDiff(t, out)) return title
      return out
    } catch {
      return title
    }
  }

  /** One-line, creator-facing explanation of WHY the Title Check flagged a post —
   *  what product the body is actually about vs. what the title says. Only called
   *  for confirmed mismatches (rare), so the extra Haiku call is negligible. Used
   *  by /api/tools/title-audit/scan to render a "why" under each row. Returns ''
   *  on any failure so the UI just omits the line. */
  async explainTitleMismatch(
    oldTitle: string,
    newTitle: string,
    bodyHtml: string,
    ctx?: UsageCtx,
  ): Promise<string> {
    try {
      const plain = htmlToPlainText(bodyHtml, 4000)
      const message = await this.client.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 80,
        system: 'You explain, in ONE short plain sentence, why a blog post title was flagged for not matching the product its body is about. Be specific and concrete. No preamble, no quotes.',
        messages: [{
          role: 'user',
          content: `CURRENT TITLE: ${oldTitle}\nSUGGESTED TITLE: ${newTitle}\n\nBODY (plain text):\n${plain}\n\nIn ONE sentence (max ~22 words), tell the creator why the current title was flagged: name the product the body is actually about and contrast it with what the title says. If it's really the SAME product just described differently (not a true swap), say so plainly. No quotes, no preamble.`,
        }],
      }, { timeout: 12000 })
      let out = message.content.filter(b => b.type === 'text').map(b => (b as Anthropic.TextBlock).text).join('').trim()
      out = out.replace(/^["'\s]+|["'\s]+$/g, '').replace(/\s+/g, ' ').trim()
      const u = usageFromAnthropic(message)
      recordUsage({ userId: ctx?.userId, tier: ctx?.tier, feature: 'blog_title_mismatch_reason', model: 'claude-haiku-4-5-20251001', input: u.input, output: u.output })
      if (!out || out.length > 240) return ''
      return out
    } catch {
      return ''
    }
  }

  async factCheckTitle(
    title: string,
    transcript: string,
    productResearch: string | null | undefined,
    ctx?: UsageCtx,
  ): Promise<string> {
    const t = (title || '').trim()
    if (!t) return title
    try {
      const sources = `=== VIDEO TRANSCRIPT ===\n${(transcript || '').slice(0, 14000) || '(no transcript provided)'}\n\n=== PRODUCT INFO ===\n${(productResearch || '').slice(0, 2500) || '(none provided)'}`
      const message = await this.client.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 200,
        system: 'You verify that an affiliate blog-post TITLE names the real product and nothing more. You never invent; you only strip an invented identity.',
        messages: [{
          role: 'user',
          content: `A blog-post title must describe ONLY the product the sources actually show — its real type/form factor and its real function(s). It must NOT claim a second function, an extra component, or a "2-in-1 / combo / convertible / multi-function / doubles-as" nature the sources never state.

Check the title below against the sources.
- If every part of the title is supported by the sources, return it EXACTLY unchanged.
- If the title invents a function, component, or dual nature the sources don't support (e.g. calling a plain water bottle a "Water Bottle LED Lantern", adding "2-in-1", an attached light/speaker/fan/cooler), rewrite it to name ONLY the real product: keep the brand, the real product type, and the "Review" framing; drop the invented part. Keep it natural and similar in length. Do not infer a feature from the setting or the product's name.
- Never add a new claim. Never use the word "honest".

Return ONLY the final title text on a single line — no quotes, no explanation, no JSON.

${sources}

=== TITLE TO CHECK ===
${t}`,
        }],
      }, { timeout: 20000 })
      let out = message.content.filter(b => b.type === 'text').map(b => (b as Anthropic.TextBlock).text).join('').trim()
      out = out.replace(/^["'\s]+|["'\s]+$/g, '').replace(/\s+/g, ' ').trim()
      const u = usageFromAnthropic(message)
      recordUsage({ userId: ctx?.userId, tier: ctx?.tier, feature: 'blog_factcheck_title', model: 'claude-haiku-4-5-20251001', input: u.input, output: u.output })
      // Guards: never return empty, multi-line, or absurdly long output.
      if (!out || out.length < 3 || out.length > 160 || /\n/.test(out)) return title
      return out
    } catch {
      return title
    }
  }

  async generateBlogPost(
    brand: BrandProfile,
    video: VideoInput,
    ctx?: UsageCtx,
    /** When set, the prompt nudges Claude to produce a different post
     *  than whatever's currently live — feedback from a Pro user who
     *  hit Rewrite and explained what was missing. */
    rewriteFeedback?: string | null,
    /** Recently-published posts from THIS user, used as in-context
     *  voice anchors so each new generation sounds more like them.
     *  Passed as { title, excerpt } — excerpt should be first ~1200 chars
     *  of plain-text body. The route pulls 2-3 most recent published
     *  posts (excluding the one being rewritten, if any). */
    priorExamples?: Array<{ title: string; excerpt: string }> | null,
    /** Persistent feedback — every "what was missing" note the user
     *  has typed into the Rewrite modal across all their posts. The
     *  AI treats these as standing rules for THIS user's voice. */
    persistentFeedback?: string[] | null,
    /** Structure signatures of this user's recent posts, newest first, so this
     *  one can be given a shape they have not just published. Without it the
     *  plan is still varied per post but nothing stops it landing on a shape
     *  used last week, which is the check that makes variance real rather than
     *  probable. The route reads blog_posts.structure_signature. */
    recentStructures?: string[] | null,
  ): Promise<BlogGenerationOutput> {
    // Caller pre-resolves the link and passes it as affiliateUrlOverride —
    // this may be an Amazon link (with asinOverride) OR a direct store /
    // brand product page the creator linked (no ASIN). Honor it verbatim
    // either way so we never re-resolve and accidentally grab an unrelated
    // link (e.g. a "gear I use" amzn.to link buried in the description).
    let affiliateUrl: string
    let asin: string | null
    if (video.affiliateUrlOverride) {
      affiliateUrl = video.affiliateUrlOverride
      asin = video.asinOverride ?? null
    } else if (video.asinOverride) {
      asin = video.asinOverride
      affiliateUrl = `https://www.amazon.com/dp/${video.asinOverride}`
    } else {
      const resolved = await resolveAffiliateUrl(video.description, video.title)
      affiliateUrl = resolved.url
      asin = resolved.asin
    }
    // If we couldn't surface an Amazon ASIN / affiliate URL anywhere, treat
    // the video as general content rather than a product review. The
    // system prompt still applies, but a directive at the top of the user
    // message tells Claude to skip every affiliate-specific section so
    // the post reads like a narrative review of the video's topic.
    const isProduct = !!asin || !!affiliateUrl

    // Pass 1 — extract voice profile from transcript (fast, cheap)
    let voiceProfile = ''
    if (video.transcript) {
      voiceProfile = await this.extractVoiceProfile(video.transcript, video.title)
    }

    // CTA copy follows the destination: Amazon ASIN/URL → "Get the best
    // price on Amazon"; a direct store/brand link → neutral "Get the best
    // price today".
    //
    // 2026-06-09: widened the Amazon detection to include Geniuslink
    // (geni.us) and Amazon shortlinks (amzn.to/a.co). Most users link
    // products via Geniuslink, which is an Amazon redirector — the old
    // narrow regex only matched `amazon.{tld}/` and mis-tagged every
    // Geniuslink as "non-Amazon", producing the wrong CTA variant.
    // A store named by the caller (the creator's description leads with a
    // Walmart link) is never Amazon, whatever ASIN the title carries.
    const ctaRetailer = video.retailerLabelOverride?.trim() || null
    const ctaIsAmazon = !ctaRetailer && (
      !!asin ||
      /amazon\.[a-z.]+\b|\bamzn\.to\b|\bgeni\.us\b|\ba\.co\b/i.test(affiliateUrl))
    // Per-niche scaffold (Sprint 3). Resolve the best-fit niche from the
    // strongest available product signal — the YouTube title (usually names
    // the product/category) plus the first line of the scraped product brief
    // when present — CONSTRAINED to the brand's declared niches. Zero LLM
    // cost, deterministic. Falls back gracefully when nothing matches.
    const nicheSignal = [video.title, (video.productResearch || '').slice(0, 200)].filter(Boolean).join(' ')
    const nicheScaffold = resolveNicheScaffold(nicheSignal, brand.niches)
    // task #257: build the system prompt WITHOUT the per-video voice (pass
    // undefined) so the big rules+templates prefix is a STABLE, cache-readable
    // block. The voice profile is appended as a trailing UNCACHED system block
    // at the stream call below.
    // What this post is allowed to be, decided by what it has to work from.
    // Computed once and used for both the prompt's length ceiling and the
    // transcript slice below, so the two can never disagree: budgeting for
    // source the writer is never sent is the original bug in a new costume.
    const sourceBudget = planSourceBudget(brand.post_length, {
      transcript: video.transcript,
      productResearch: video.productResearch,
      productInfo: [video.title, video.description].filter(Boolean).join(' '),
    })
    if (sourceBudget.trimmed || sourceBudget.thin) {
      console.log('[blog/generate] source budget', {
        requested: brand.post_length, maxWords: sourceBudget.maxWords,
        sourceWords: sourceBudget.sourceWords, thin: sourceBudget.thin,
      })
    }

    // This post's shape. Seeded on the video id so a rebuild reproduces the
    // same article rather than silently restructuring a published one, and
    // checked against the shapes this creator recently shipped.
    const structurePlan = planPostStructure({
      seed: video.videoId || video.title || 'post',
      sourceWords: sourceBudget.sourceWords,
      hasComparison: /\bvs\.?\b|compared to|versus|instead of/i.test(video.transcript || ''),
      recentSignatures: recentStructures ?? [],
      permissions: {
        verdictBox: brand.include_quick_verdict !== false,
        prosCons: brand.include_pros_cons !== false,
        scorecard: brand.include_scorecard !== false,
        improvements: brand.include_improvements_section === true,
      },
    })
    if (structurePlan.repeated) {
      console.log('[blog/generate] structure repeated', { seed: video.videoId, signature: structurePlan.signature })
    }

    // MVP's own product data, converted into sentences that carry no price.
    // See lib/product-signals-brief.ts for why that conversion is not optional.
    // What this post may claim the writer did, and whether the output has to be
    // scrubbed rather than trusted. See lib/experience-source.ts.
    // Always the creator's own video on this path: with no transcript it is
    // still theirs, and the post says so rather than "not tested".
    const experience = resolveExperience({ transcript: video.transcript, creatorNote: video.creatorNote, fromOwnVideo: true })
    const experienceBlock = `\n${experience.prompt}\n`

    const signalBrief = buildSignalBrief(video.keepaFacts ?? {}, { fetchedAt: video.keepaFetchedAt ?? null })
    const signalBlock = signalBrief.prompt ? `\n${signalBrief.prompt}\n` : ''
    if (signalBrief.dropped.length) {
      console.log('[blog/generate] signals withheld', signalBrief.dropped)
    }

    const systemPrompt = buildSystemPrompt(brand, sourceBudget, structurePlan, undefined, ctaIsAmazon, nicheScaffold, ctaRetailer)
    const voiceBlock = buildVoiceBlock(voiceProfile || undefined)

    const feedbackBlock = rewriteFeedback?.trim()
      ? `\n\nREWRITE REQUEST — the user already received one version of this post and asked for a different angle. Make this draft materially different from a standard generation. Their feedback:\n"${rewriteFeedback.trim()}"\n\nAddress these points directly: pick a different opening hook, restructure the body around the missing angle, and avoid repeating any phrasings that would feel like the previous draft.`
      : ''

    // Persistent feedback — each note the user has typed when hitting
    // Rewrite stays in their voice profile forever and applies to every
    // future generation. They told us once, we shouldn't repeat the
    // mistake on the next post.
    const persistentFeedbackBlock = (persistentFeedback && persistentFeedback.length > 0)
      ? `\n\n═══════════════════════════════════════
STANDING USER FEEDBACK — apply to every generation
═══════════════════════════════════════
These are notes the user has left on previous rewrites. Treat them as PERMANENT rules for their voice — never break them on a new draft.

${persistentFeedback.map((f, i) => `${i + 1}. ${f}`).join('\n')}
═══════════════════════════════════════\n`
      : ''

    // In-context voice anchors — the user's own most-recent published
    // posts. The model treats these as the ground truth for their
    // rhythm, sentence length, signature phrases, and structural
    // preferences. Crucially: borrow VOICE, never copy content.
    const voiceExamplesBlock = (priorExamples && priorExamples.length > 0)
      ? `\n\n═══════════════════════════════════════
YOUR PRIOR PUBLISHED WORK — voice reference
═══════════════════════════════════════
These are the user's most recent published posts. Use them as VOICE / RHYTHM / STRUCTURAL anchors — match the cadence, sentence length, opener style, transition habits, and characteristic phrases.

DO:
- Mirror the sentence-length mix
- Match how they open a thought (a scene? a question? a one-line declaration?) as a STYLE, without reusing the same actual opening line as a recent post
- Reuse their characteristic transitional moves and connective phrases
- Match the level of formality / contractions / asides

DO NOT:
- Copy whole sentences or paragraphs from these posts
- Reuse the same product, same hook, or same anecdotes
- Open this post the same way as a recent post (see the anti-repetition list below)
- Reproduce specific facts/quotes — those belong only to their original posts

${priorExamples.map((ex, i) => `── EXAMPLE ${i + 1}: "${ex.title}" ──\n${ex.excerpt}`).join('\n\n')}

${repetitionGuardBlock(priorExamples.map(ex => ex.excerpt))}
═══════════════════════════════════════\n`
      : ''

    const generalModeOverride = isProduct
      ? ''
      : `

═══════════════════════════════════════
GENERAL-VIDEO MODE — overrides the structure above
═══════════════════════════════════════

This video is NOT a product review. There is no affiliate link, no ASIN, no product to rate.
Write a STORYTELLER blog post — first-person, scene-driven, fact-grounded — about what happens in the video. Think long-form editorial (The Atlantic, Wired feature, a great Substack essay) — NOT an explainer, NOT a listicle, NOT a generic summary.

═══════════════════════════════════════
TRANSCRIPT IS YOUR SOURCE OF TRUTH
═══════════════════════════════════════
Every concrete fact, number, quote, name, place, sequence, decision, outcome, mistake, surprise, and reaction in the post MUST come from the transcript. If the transcript doesn't say it, don't write it.

FIRST PERSON, NEVER FABRICATED: you ARE the person in the video — write the whole post in the first person ("I"/"we"). Tell the real moments as your own ("I ran it for a week", "what got me was…"). NEVER refer to yourself in the third person — no "the reviewer", "she", "he", "according to the reviewer", or a name. BUT only tell experiences, results, and reactions that ACTUALLY happen in the transcript; never invent a story, test, or outcome the video doesn't show just to have something first-person to say.

Mandatory in the body:
- At least 3 of the most vivid, specific lines from the transcript woven in as YOUR OWN words (first person) — the messy, casual, blunt reactions, not the polished bits. They're your words, so state them directly; never attribute them to a third person ("she says", "the reviewer notes").
- Surface the SPECIFIC FACTS the transcript actually provides (numbers, places, times, names, model details, costs, durations, distances, brands, dates) in prose, not bullet lists — aim for 5+ when the transcript supports it, but ONLY facts that are genuinely stated. NEVER pad to a count with invented, estimated, or guessed numbers; if the video is light on hard facts, use fewer and lean on quotes and what was shown instead.
- At least 2 MOMENTS rendered as scenes — micro-stories that put the reader IN the room, told in first person. ("I picked it up. Twenty seconds in, I'm already shaking my head.")

If the transcript is missing or thin, build the post around the title + description + tags, but flag the lack of detail plainly (e.g. "Without the full video, what we know is…") — never invent specifics.

═══════════════════════════════════════
VOICE
═══════════════════════════════════════
- FIRST PERSON throughout — you are the person who made the video and lived these moments ("I"/"we"). Tell them as your own ("I…", "what struck me was…"). Never a third-person observer, never "the reviewer"/"she"/"he"/a name. Ground every first-person statement in the transcript — never invent.
- Sentence rhythm: mostly short, occasionally long. Mix punchy with flowing. Read like a writer, not a content mill.
- Show, don't summarize. "I refused to plug it in for three days" beats "I was hesitant to use it."
- Opinions are welcome — your reaction to what happened, what surprised you, what you'd push back on — but ground them in the transcript.
- No "In conclusion", no "Furthermore", no "In today's fast-paced world". No corporate fluff.

═══════════════════════════════════════
STRUCTURE OVERRIDE (replaces the product-review template above)
═══════════════════════════════════════

[1] AFFILIATE DISCLAIMER BLOCK → OMIT ENTIRELY.
[2] YouTube embed → keep as-is.
[3] QUICK VERDICT BOX → REPLACE with a short "What this is about" panel: 2-3 sentence framing of the story (NOT a summary — set the scene), then a 3-5 bullet "What you'll take away" list of concrete things the reader will learn / see / understand.
[4] BODY SECTIONS A-G → reshape into a NARRATIVE arc. Use H2/H3 headings naturally — they should sound like chapter titles or evocative scene markers, not "Section A".
    A. SCENE-IN — open ON a specific moment from the transcript. No throat-clearing, no "In this video, X explains…". Drop the reader straight into something happening.
    B. THE BACKSTORY — who is this about, what led up to it, why is it happening now? Specific names, places, dates. From the transcript.
    C. WHAT ACTUALLY HAPPENS — blow-by-blow of the video's main arc, drawing direct quotes and concrete details from the transcript. Multiple paragraphs, paced like a story.
    D. THE PART NOBODY ELSE WILL TELL YOU — the surprising / overlooked / counterintuitive moment. Quote it directly.
    E. WHAT IT MEANS — your read on the broader implication. Be specific. Avoid generic life lessons.
    F. (OPTIONAL) COMPARABLE STORIES — only if you genuinely have one. Otherwise skip.
    G. WHAT TO DO WITH THIS — what the reader walks away with: a recommendation, a question to sit with, a thing to try, a perspective shift.
    OMIT the mid-article CTA card entirely.
[5] FAQ → keep, but reframe around the TOPIC / story / claims of the video. Answer with transcript-backed specifics.
[3b]/[6] SCORECARD (the rating card) → OMIT ENTIRELY (no scorecard, no subscores, no rating line — this isn't a product review).
[7] FINAL CTA CARD → REPLACE with a simple "Watch it for yourself" paragraph pointing back to the embedded video (and a soft subscribe nudge if it fits). No button styling, no Amazon language.
[8] NO HASHTAG BLOCK → same as a review: no hashtags anywhere in the post.

═══════════════════════════════════════
HARD BANS for general-video mode
═══════════════════════════════════════
- No {AFFILIATE_URL} / {AFFILIATE_LINK} placeholders anywhere.
- No "purchase", "price", "buy", "Amazon", "affiliate", "best deal", "today's price", "in stock".
- No fake quotes, fake names, fake numbers, fake "studies show".
- No generic life-coach platitudes — every paragraph must earn its place with specifics from the transcript.
- No bulleted summary at the bottom. Land the ending with a sentence that lingers.

The rest of the brand voice, tone, length, learn-profile rules, and formatting from the system prompt still apply.
═══════════════════════════════════════`

    const userMessage = `Generate a blog post for this YouTube ${isProduct ? 'review video' : 'video (general content — not a product review)'}.

VIDEO ID: ${video.videoId}
TITLE: ${video.title}
${video.targetKeyword ? `TARGET KEYWORD — ${video.targetKeywordFrom === 'video' ? 'researched from this video\'s topic and confirmed by Google\'s or Amazon\'s search box: a phrase people actually type' : 'researched from the Amazon seller\'s listing (title + "about this item" bullets) and validated against live Amazon + Google autocomplete demand'}. USE THIS VERBATIM as your seoKeyword and place it per rule 2c; do NOT invent a different one: "${video.targetKeyword}"${video.supportingKeywords && video.supportingKeywords.length ? `\nSUPPORTING KEYWORDS (secondary phrases buyers also search — weave in naturally ONLY where they genuinely fit, never force): ${video.supportingKeywords.join(', ')}` : ''}\n` : ''}${video.gscQueries && video.gscQueries.length ? `REAL GOOGLE QUERIES (Search Console, last 28 days) — Google ALREADY shows this post's live URL for these searches. This is proven demand for the exact page you are rewriting; do not waste it. Work EACH query below (or a close natural variant) into the post — the strongest as an H2/H3 subhead or FAQ question, the rest woven into body sentences. Queries at position 4-20 are one push from page 1: give those subhead/FAQ priority. Natural phrasing only — rules 1 and 2c still win; never stuff, never fabricate an experience to fit a query.
${video.gscQueries.map(q => `- "${q.query}" — position ${q.position}, ${q.impressions} impressions (28d)`).join('\n')}
` : ''}${isProduct ? `AFFILIATE URL: ${affiliateUrl || '[AFFILIATE_LINK]'}` : 'AFFILIATE URL: (none — general video, no product)'}
VIDEO TAGS: ${video.tags.join(', ')}

VIDEO DESCRIPTION:
${video.description.slice(0, 2000)}
${experienceBlock}${signalBlock}${video.productResearch ? `\nPRODUCT INFO (scraped from the product/brand site linked in the description — use these as FACTUAL product details; the transcript still governs the voice, tone, and the reviewer's actual opinions):\n${video.productResearch.slice(0, 2500)}\n` : ''}
TRANSCRIPT:
${video.transcript ? video.transcript.slice(0, sourceBudget.transcriptChars) : 'Your spoken words from this video were not captured. Write in the first person as the creator who made this video and reviewed this product, from the title, description, tags and product details. Do not invent specific moments, measurements or results, and never say or suggest that you did not review, test or use the product.'}${persistentFeedbackBlock}${voiceExamplesBlock}${generalModeOverride}${feedbackBlock}`

    // Pass 2 — generate with extended thinking (streaming required for large
    // max_tokens). Retry once on transient stream drops: a long streamed
    // response can be cut off by the network/edge, which surfaces as an
    // undici "terminated" / "fetch failed" / socket error. One clean retry
    // recovers the common case rather than failing the whole generation.
    // WHICH MODEL WRITES THIS POST. Default is Opus 5.5; a slice may be routed to
    // Sonnet 5 for the cost trial (lib/blog-writer.ts). Chosen once, above the
    // retry below, so a transient stream drop re-runs in the SAME arm — a model
    // that fails more often must not launder its failures into the other arm's
    // numbers. writeModel changes only when Opus 5.5 declines (below).
    const writer = pickBlogWriter(ctx?.writerSeed ?? null)
    let writeModel = writer.model
    const runGeneration = () => this.client.messages.stream({
      model: writeModel,
      // Safety CEILING, not the cost control — adaptive thinking tokens count
      // toward max_tokens, so 10000 was truncating real posts (heavy thinking
      // ate the budget before the META/CONTENT blocks finished → "invalid JSON").
      // 24000 clears thinking + up to a ~3,200-word Deep-dive article + the
      // meta block with headroom. Raised from 16000 on 2026-06-26 when the
      // length tiers were uncapped (Long now targets 1,500–2,500, Deep 2,500+)
      // — at 16000 the longest posts risked truncating the trailing META/CONTENT
      // block into "invalid JSON". max_tokens is a CEILING: you only pay for
      // tokens generated, so the real cost cap stays the per-account $ ceiling.
      max_tokens: 24000,  // raised from 16000 on 2026-06-26 for the uncapped length tiers
      // Writer upgraded Sonnet 4.6 → Opus 4.8 (2026-06-09) for prose quality,
      // then 4.8 → Opus 5 (2026-09-14) at the same $5/$25, then Opus 5 → Opus
      // 5.5 (2026-12-20) at $4/$20 with cheaper cache reads.
      //
      // Thinking config: ADAPTIVE is the only mode Opus 5.5 accepts. Both
      // `{type:'disabled'}` and a fixed `budget_tokens` 400 on it at every
      // effort, so neither may ever be added here. Forced tool_choice
      // ('any' / 'tool') 400s too; this call uses no tools.
      // effort:'medium' was the latency governor: the whole publish pipeline
      // (generation + body images + fact/citation/self-critique passes) shares
      // ONE 300s function, Opus is slower per token than Sonnet, and we were
      // already brushing the limit (the old 10k→6k budget trim was for exactly
      // this 504 risk). Medium keeps adaptive thinking from running long while
      // preserving the quality lift — which comes from Opus being the better
      // writer, not from deep thinking about a blog post.
      thinking: { type: 'adaptive' },
      // effort:'low' (lowered from 'medium' 2026-06-12): Opus's quality comes
      // from it being the better WRITER, not from deep thinking about a blog
      // post — so minimal thinking keeps the prose while cutting the expensive
      // part. Thinking tokens bill as output ($25/1M), so this drops per-post
      // cost ~$0.45→$0.30 AND speeds generation (less likely to hit the 300s
      // timeout that caused the queue re-bill loop).
      output_config: { effort: 'low' },
      system: [
        {
          type: 'text',
          text: systemPrompt,
          cache_control: { type: 'ephemeral' },
        },
        // task #257: per-video voice as a trailing UNCACHED block so the cached
        // prefix above stays stable across this user's posts and gets cache reads.
        ...(voiceBlock ? [{ type: 'text' as const, text: voiceBlock }] : []),
      ],
      messages: [{ role: 'user', content: userMessage }],
    }).finalMessage()

    let message: Anthropic.Message
    let genAttempt = 0
    // eslint-disable-next-line no-constant-condition
    while (true) {
      try {
        message = await runGeneration()
        break
      } catch (err) {
        genAttempt++
        const m = err instanceof Error ? err.message : String(err)
        const transient = /terminated|fetch failed|socket|ECONNRESET|ECONNRESET|network|aborted|overloaded|529|503|502|timeout/i.test(m)
        if (!transient || genAttempt >= 2) throw err
        await new Promise(r => setTimeout(r, 2500))
      }
    }
    {
      const u = usageFromAnthropic(message)
      recordUsage({ userId: ctx?.userId, tier: ctx?.tier, feature: 'blog_generate', model: writer.model, input: u.input, output: u.output })
    }
    // Opus 5.5 declined (its safety check, see BLOG_WRITER_FALLBACK): write the
    // post once more on Opus 5. Only for the default arm, so the trial's numbers
    // stay its own. A second decline is said as a decline, never as "the draft
    // came back incomplete, hit Retry", because Retry would give the same answer.
    {
      const first = writerDeclined(message)
      if (first.declined && first.retry && writer.arm === 'default' && writeModel !== BLOG_WRITER_FALLBACK) {
        console.warn('[blog-writer] declined on', writeModel, 'so writing it on', BLOG_WRITER_FALLBACK)
        writeModel = BLOG_WRITER_FALLBACK
        try {
          message = await runGeneration()
        } catch (err) {
          const m = err instanceof Error ? err.message : String(err)
          if (!/terminated|fetch failed|socket|ECONNRESET|network|aborted|overloaded|529|503|502|timeout/i.test(m)) throw err
          await new Promise(r => setTimeout(r, 2500))
          message = await runGeneration()
        }
        const u = usageFromAnthropic(message)
        recordUsage({ userId: ctx?.userId, tier: ctx?.tier, feature: 'blog_generate', model: writeModel, input: u.input, output: u.output })
      }
      if (writerDeclined(message).declined) throw new Error(WRITER_DECLINED_MESSAGE)
    }

    // Filter out thinking blocks — only keep text output
    const raw = message.content
      .filter(block => block.type === 'text')
      .map(block => (block as Anthropic.TextBlock).text)
      .join('')

    // Extract metadata block %%META_START%% ... %%META_END%%
    const metaMatch = raw.match(/%%META_START%%\s*([\s\S]*?)\s*%%META_END%%/)
    const contentMatch = raw.match(/%%CONTENT_START%%\s*([\s\S]*?)\s*%%CONTENT_END%%/)

    if (!metaMatch || !contentMatch) {
      // Fallback: try legacy single-JSON approach
      const start = raw.indexOf('{')
      const end = raw.lastIndexOf('}')
      const extracted = start >= 0 && end > start ? raw.slice(start, end + 1) : raw.trim()
      let parsed: BlogGenerationOutput
      try {
        parsed = JSON.parse(extracted)
      } catch {
        try {
          parsed = JSON.parse(jsonrepair(extracted))
        } catch {
          throw new Error(`MVP couldn't finish this post (the draft came back incomplete). Hit Retry — it usually works on the next pass.`)
        }
      }
      parsed.content = parsed.content.replace(/{VIDEO_ID}/g, video.videoId)
      parsed.writerModel = writeModel
      parsed.writerArm = writer.arm
      return parsed
    }

    let meta: Omit<BlogGenerationOutput, 'content'>
    try {
      meta = JSON.parse(metaMatch[1])
    } catch {
      try {
        meta = JSON.parse(jsonrepair(metaMatch[1]))
      } catch {
        throw new Error(`MVP couldn't finish this post (the draft came back incomplete). Hit Retry — it usually works on the next pass.`)
      }
    }

    // Where nothing backs a first-hand claim, the output is scrubbed rather
    // than trusted. The rule existed in the prompt already; what was missing was
    // anything that checked it. lib/deal-scrub.ts has enforced exactly this on
    // three other paths since the deal hub was built.
    const rawContent = contentMatch[1].replace(/{VIDEO_ID}/g, video.videoId)
    const parsed: BlogGenerationOutput = {
      writerModel: writeModel,
      writerArm: writer.arm,
      structureSignature: structurePlan.signature,
      experienceSource: experience.source,
      ...meta,
      content: experience.mustScrub ? scrubReviewLanguage(rawContent) : rawContent,
    }

    // NOTE: the fact-check pass runs in the route's after() block (post-response)
    // so the main generation request stays fast and never 504s on a deep post.

    return parsed
  }

  /**
   * Campaign content engine — research-driven, NOT transcript-driven.
   * Same brand-voice system prompt + same BlogGenerationOutput contract as
   * generateBlogPost (so the route can reuse the WP-publish path), but the
   * substance comes from an Amazon product + a web-research brief, and the
   * structure is problem→solution marketing + a real FAQ for search intent.
   */
  async generateCampaignBlogPost(
    brand: BrandProfile,
    input: { product: { asin: string; title: string; bullets: string[]; description: string; price: string | null; rating: string | null }; researchBrief: string; affiliateUrl: string; retailer?: { isAmazon: boolean; label: string | null }; creatorNote?: string | null },
    ctx?: UsageCtx,
  ): Promise<BlogGenerationOutput> {
    // Per-niche scaffold (Sprint 3). The campaign path has a clean product
    // title from the Amazon scrape — the strongest possible niche signal.
    const campaignScaffold = resolveNicheScaffold(input.product.title, brand.niches)
    // CTA copy follows the real affiliate destination. EPC (no retailer passed)
    // stays Amazon; PartnerBoost passes Walmart/Amazon/DTC so the button reads
    // "Get the best price on Walmart →" instead of always saying Amazon.
    const isAmazon = input.retailer ? input.retailer.isAmazon : true
    const retailerLabel = input.retailer?.label ?? null
    // No video on this path, so the only source is the listing and the research
    // brief. That is a genuinely smaller budget than a transcript-backed post
    // gets, and it should be: there is less here to write from.
    const sourceBudget = planSourceBudget(brand.post_length, {
      transcript: null,
      productResearch: input.researchBrief,
      productInfo: [input.product.title, input.product.description, ...(input.product.bullets ?? [])]
        .filter(Boolean).join(' '),
    })
    // Same per-post shape on the campaign path, seeded on the ASIN. No recent
    // signatures here: this path has no user post history in scope, so the plan
    // is varied but unchecked, which is honest about what it can guarantee.
    const structurePlan = planPostStructure({
      seed: input.product.asin || input.product.title || 'campaign',
      sourceWords: sourceBudget.sourceWords,
      hasComparison: /\bvs\.?\b|compared to|versus/i.test(input.researchBrief || ''),
      permissions: {
        verdictBox: brand.include_quick_verdict !== false,
        prosCons: brand.include_pros_cons !== false,
        scorecard: brand.include_scorecard !== false,
        improvements: brand.include_improvements_section === true,
      },
    })
    // There is never a video on this path. Without a creator note that makes
    // 'none' the answer, which means the shared prompt's "You ARE that reviewer,
    // write in first person" instruction is pointed at an empty set, and the
    // output gets scrubbed rather than trusted.
    const experience = resolveExperience({ transcript: null, creatorNote: input.creatorNote ?? null })
    const experienceBlock = `\n${experience.prompt}\n`
    const systemPrompt = buildSystemPrompt(brand, sourceBudget, structurePlan, undefined, isAmazon, campaignScaffold, retailerLabel)
    const p = input.product

    // Clean, searchable product name (brand + short core) distilled from the
    // keyword-stuffed Amazon title. Buyers and Google match on this, so the
    // blog title/H1/first mention should use it verbatim. See lib/product-name.ts.
    const pn = deriveProductName(p.title)
    const nameRules = pn.canonical
      ? `
PRODUCT-NAME RULES (use the clean name, not the keyword-stuffed listing title):
- Preferred product name (use this exact string): "${pn.canonical}"
${pn.brand ? `- Brand is "${pn.brand}" — never write it as "${pn.brand} Store"/"${pn.brand} Shop"; that trailing "Store/Shop/Official" is Amazon storefront scaffolding, not part of the brand.\n` : ''}- The blog TITLE must contain "${pn.canonical}" plus a short angle (e.g. review, worth it?, buyer's guide). Keep the whole title under ~65 characters.
- The H1 and the FIRST in-body mention use the full "${pn.canonical}".
${pn.shortName ? `- After the first mention you may shorten to "${pn.shortName}" or just the brand.\n` : ''}- Use the full listing title verbatim at most ONCE (e.g. a specs line) — never as the title or a heading.
`
      : ''

    const userMessage = `Generate a long-form, SEO-optimized INFORMATIONAL buyer's-guide article about this product. This is NOT a personal review. There is NO video — base the post entirely on the product facts and the research brief below.

⛔ CRITICAL FRAMING — this overrides any "first-person reviewer" instruction in your system prompt:
- This is a general informational + commercial-intent article ABOUT the product: its features, the benefits, and the most-asked questions answered.
- DO NOT claim or imply that you (or "we"/"I") bought, owned, tested, tried, used, or hands-on evaluated this product. No "in our testing", "we put this through", "I've used this for months", "after weeks of use", "our experience with", "we recommend" framed as personal endorsement.
- Write in an informative, third-person-about-the-product voice. The brand voice still governs TONE (rhythm, word choice, personality) — but NOT a false claim of personal use.
- It's fine to be genuinely helpful and persuasive about who it's for and what problems it solves. It is NOT fine to fabricate first-hand experience.

PRODUCT
ASIN: ${p.asin}
Title: ${p.title}
${p.price ? `Price: ${p.price}` : ''}
${p.rating ? `Amazon rating: ${p.rating}` : ''}
${p.bullets.length ? `Features:\n${p.bullets.map(b => `- ${b}`).join('\n')}` : ''}
${p.description ? `Description: ${p.description.slice(0, 1500)}` : ''}
${experienceBlock}${nameRules}
AFFILIATE URL: ${input.affiliateUrl || '[AFFILIATE_LINK]'}

RESEARCH BRIEF (use this as the backbone — it reflects what real buyers ask and the problems this solves):
${input.researchBrief}

STRUCTURE REQUIREMENTS (in addition to your normal brand-voice rules):
- Lead with the PROBLEM the reader has, then position the product as the solution. Don't open with specs.
- A clear "features and what they actually mean for you" section — translate specs into benefits.
- Weave the affiliate URL in naturally where a reader would be ready to act (not jammed in the first line).
- A substantial FAQ section built from the "What buyers actually ask" questions in the brief — real, useful answers.
- Honestly cover the considerations / who it's NOT for from the brief, framed as objective guidance ("worth knowing before you buy"), NOT as a reviewer's personal verdict.
- Search-intent friendly: clear H2/H3s phrased the way people actually search.
- Match the brand voice for tone only. Respect the words-to-avoid list. No fabricated first-hand testing language anywhere.

Return in the same %%META_START%% / %%META_END%% then %%CONTENT_START%% / %%CONTENT_END%% format you always use.`

    const writeCampaign = (model: string) => this.client.messages.stream({
      // Campaign copy stays on the default writer. It is not in the A/B: 117
      // calls a quarter against the blog's 1,037, so a slice of it would take
      // years to say anything, and a brand-campaign brief is the last place to
      // experiment cheaply. The fallback writes it when Opus 5.5 declines.
      model,
      // Safety CEILING, not the cost control — adaptive thinking tokens count
      // toward max_tokens, so 10000 was truncating real posts (heavy thinking
      // ate the budget before the META/CONTENT blocks finished → "invalid JSON").
      // 24000 clears thinking + up to a ~3,200-word Deep-dive article + the
      // meta block with headroom. Raised from 16000 on 2026-06-26 when the
      // length tiers were uncapped (Long now targets 1,500–2,500, Deep 2,500+)
      // — at 16000 the longest posts risked truncating the trailing META/CONTENT
      // block into "invalid JSON". max_tokens is a CEILING: you only pay for
      // tokens generated, so the real cost cap stays the per-account $ ceiling.
      max_tokens: 24000,  // raised from 16000 on 2026-06-26 for the uncapped length tiers
      // Opus 5.5 writer + adaptive thinking (the only mode it accepts), effort-
      // capped to stay inside the shared 300s pipeline budget (see
      // generateBlogPost for the full rationale; campaign generation runs the
      // same passes downstream).
      thinking: { type: 'adaptive' },
      // effort:'low' (lowered from 'medium' 2026-06-12): Opus's quality comes
      // from it being the better WRITER, not from deep thinking about a blog
      // post — so minimal thinking keeps the prose while cutting the expensive
      // part. Thinking tokens bill as output ($25/1M), so this drops per-post
      // cost ~$0.45→$0.30 AND speeds generation (less likely to hit the 300s
      // timeout that caused the queue re-bill loop).
      output_config: { effort: 'low' },
      system: [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: userMessage }],
    }).finalMessage()

    let campaignModel = BLOG_WRITER_DEFAULT
    let message = await writeCampaign(campaignModel)
    {
      const u = usageFromAnthropic(message)
      recordUsage({ userId: ctx?.userId, tier: ctx?.tier, feature: 'campaign_generate', model: campaignModel, input: u.input, output: u.output })
    }
    // Same as the video path: one more go on Opus 5 when Opus 5.5 declines,
    // and a second decline said as a decline.
    if (writerDeclined(message).retry) {
      console.warn('[campaign-writer] declined on', campaignModel, 'so writing it on', BLOG_WRITER_FALLBACK)
      campaignModel = BLOG_WRITER_FALLBACK
      message = await writeCampaign(campaignModel)
      const u = usageFromAnthropic(message)
      recordUsage({ userId: ctx?.userId, tier: ctx?.tier, feature: 'campaign_generate', model: campaignModel, input: u.input, output: u.output })
    }
    if (writerDeclined(message).declined) throw new Error(WRITER_DECLINED_MESSAGE)
    const raw = message.content
      .filter(block => block.type === 'text')
      .map(block => (block as Anthropic.TextBlock).text)
      .join('')

    const metaMatch = raw.match(/%%META_START%%\s*([\s\S]*?)\s*%%META_END%%/)
    const contentMatch = raw.match(/%%CONTENT_START%%\s*([\s\S]*?)\s*%%CONTENT_END%%/)

    if (!metaMatch || !contentMatch) {
      const start = raw.indexOf('{')
      const end = raw.lastIndexOf('}')
      const extracted = start >= 0 && end > start ? raw.slice(start, end + 1) : raw.trim()
      try {
        return { ...(JSON.parse(extracted) as BlogGenerationOutput), writerModel: campaignModel }
      } catch {
        try {
          return { ...(JSON.parse(jsonrepair(extracted)) as BlogGenerationOutput), writerModel: campaignModel }
        } catch {
          throw new Error(`MVP couldn't finish this post (the draft came back incomplete). Hit Retry — it usually works on the next pass.`)
        }
      }
    }

    let meta: Omit<BlogGenerationOutput, 'content'>
    try {
      meta = JSON.parse(metaMatch[1])
    } catch {
      try {
        meta = JSON.parse(jsonrepair(metaMatch[1]))
      } catch {
        throw new Error(`MVP couldn't finish this post (the draft came back incomplete). Hit Retry — it usually works on the next pass.`)
      }
    }

    // Same enforcement as the video path. Asking the model not to claim
    // hands-on experience and never checking is how a fabricated "after a few
    // weeks of use" ships under a real person's byline.
    return {
      ...meta,
      writerModel: campaignModel,
      experienceSource: experience.source,
      content: experience.mustScrub ? scrubReviewLanguage(contentMatch[1]) : contentMatch[1],
    }
  }

  async checkConnection(): Promise<boolean> {
    try {
      await this.client.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 10,
        messages: [{ role: 'user', content: 'ping' }],
      })
      return true
    } catch { return false }
  }
}

export function createClaudeService() {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY not set')
  return new ClaudeService(apiKey)
}
