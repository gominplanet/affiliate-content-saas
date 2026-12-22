// Plan set: trial (free, 5 posts lifetime, no card) / creator $49 / studio $99
// / pro $199 / admin (internal, unlimited).
//
// Rewritten 2026-06-04 per tier-restructure session. Key changes:
//   - Generation caps DROPPED for paid tiers (Creator 40→20, Studio 80→60,
//     Pro unchanged at 200). Tier copy now sells "blog + thumbnail +
//     metadata" as a bundle that burns 1 unit; postsPerMonth /
//     thumbnailsPerMonth read the same cap.
//     True atomic shared counter is a follow-up RPC (see follow-up task).
//   - metadataGensPerMonth is a SEPARATE, higher allowance (see the field on each
//     tier): Co-Pilot re-titling is ~35× cheaper than a post and back-catalog
//     cleanup is a first-months behaviour. Enforced in /api/youtube/generate-metadata
//     via checkUsageCap(PRIMARY_FEATURE.metadata) — its own bucket, never the
//     post/thumbnail quota.
//   - Scripts open to Creator and above; the cap is `scriptsPerMonth` per tier.
//   - Face models: LoRA training was retired 2026-05-22 — the Art Director now
//     uses the uploaded selfies directly (gpt-image). Faces are capped by
//     maxFaces (1/1/2/3), NOT a train-job cap. (faceTrainJobs removed.)
//   - Deals: a deal is a content piece drawn from the shared postsPerMonth pool
//     for tiers that have one (Creator/Studio/Pro). Amazon has no blog pool, so
//     it uses its own dealsPerMonth via checkDealsUsage. dealsPerMonth is
//     null for the shared-pool tiers so it never advertises a cap that isn't real.
//   - IG AI thumbnails opens to Studio (was Pro-only); cap is
//     `instagramAiThumbnailsPerMonth`.
//   - Topic hubs / Refresh images go to Studio+.
//   - Comparison posts / Buying guides / Rebuild-from-video → Pro-only.
//   - Newsletter access opens to Creator (taster: 500 subs, 1 send/mo);
//     Studio = weekly (5k/4); Pro = twice-weekly (10k/8).
//   - Newsletter A/B + Segmented = Pro-only; Scheduling = Studio+.
//   - Social matrix per tier:
//       Creator: LinkedIn, Bluesky, Facebook*, Threads* (no Pinterest: it is
//                an Amazon-plan channel, and Creator's pinsPerMonth is 0)
//       Amazon: Facebook*, Pinterest, Instagram* — its own three, NOT a step on
//               the Creator→Studio→Pro ladder. It is the only plan below Studio
//               with Instagram or Pinterest.
//       Studio: + Instagram*, Telegram
//       Pro:    + Twitter, TikTok*
//       (* = pending external app-review gate, separate from tier gate)
//   - VA seats: Pro 3 with granular perms.
//   - API access + White-label: still Pro-only but HIDDEN from nav until
//     real demand surfaces (route + page stay alive).
//   - Priority queue + Discord priority support: Studio + Pro.
import { introCap, withIntroNote, introStart, INTRO_DAYS } from '@/lib/intro-allowance'
import { NEWSLETTER_FOR_MEMBERS } from './feature-flags'

export type Tier ='trial' | 'creator' | 'amazon' | 'studio' | 'pro' | 'admin'

/** Default tier for a brand-new account (no Stripe subscription yet). */
export const DEFAULT_TIER: Tier = 'trial'

/**
 * Coerce any stored tier value into a valid Tier. DB rows can hold null or
 * pre-migration values ('free', 'starter', 'growth'); a bare `?? 'trial'`
 * only catches null/undefined, so a legacy string would slip through and make
 * `TIERS[tier]` undefined — which crashed generation with
 * "cannot read properties of undefined (reading 'lifetimeMax')".
 * Map legacy values to their new equivalents; anything unknown → DEFAULT_TIER.
 */
export function normalizeTier(raw: unknown): Tier {
  if (
    raw === 'trial' ||
    raw === 'creator' ||
    raw === 'amazon' ||
    raw === 'studio' ||
    raw === 'pro' ||
    raw === 'admin'
  ) return raw
  if (raw === 'starter') return 'creator'
  if (raw === 'growth') return 'pro'
  return DEFAULT_TIER // 'free', null, undefined, or any unknown value → trial
}

export type Social = 'facebook' | 'threads' | 'linkedin' | 'pinterest' | 'twitter' | 'bluesky' | 'telegram' | 'instagram' | 'tiktok'

// ── PRICES ──────────────────────────────────────────────────────────────────
// Amazon and Pro prices change for NEW members on March 15 (lib/price-schedule).
// They are getters so a server that has been running since before the change
// still reads the new price after it. Members who joined earlier keep their
// Stripe price; the billing page shows that real amount (api/stripe/plan-status),
// never this table, and checkout refuses a Stripe price that does not match the
// one shown here (lib/price-guard).
export { NEW_MEMBER_PRICES, PRICES_BEFORE, PRICE_CHANGE_AT, newPricesLive, priceRiseAhead } from './price-schedule'

import { livePrice, regularPrice, PRO_99_LIVE, PRO_99_FROM_ISO } from './price-schedule'
import { AMAZON_COPILOT_RUNS_PER_MONTH, AMAZON_YOUTUBE_CHANNELS } from './amazon-plan'

/** PRO AT $199 AND AT $99 (Seb, 2026-12-16). Measured over 90 days, Pro
 *  members cost $16 to $75 of AI a month, most of it the blog ($0.50 to $0.73
 *  a post) and X ($0.20 a post through X's API). At $99: 20 new posts a month
 *  (one of the members writing 60 a month had 2 of 412 posts in Google, the
 *  one writing 15 had a third of his), with unlimited post updates in the
 *  member's own words (lib/post-refresh, no AI), 30 X posts, 75 thumbnails,
 *  100 pins and 100 Instagram designs, 30 find moments, 400 assistant
 *  messages, and a $75 AI ceiling. Everything at its full use is about $83,
 *  so the ceiling is what holds a member under the $99 they pay.
 *  PRO_CAPS is the set in force: the $99 one once its Stripe price is in
 *  (lib/price-schedule PRO_99_LIVE). A billing month that began before the
 *  drop keeps the $199 set to its end (steppedCap). */
export const PRO_199_CAPS = {
  postsPerMonth: 100, thumbnailsPerMonth: 200, pinsPerMonth: 145, igPostsPerMonth: 145,
  assistantMessagesPerMonth: 800, xPostsPerMonth: 75, findMomentsPerMonth: 60, aiCeilingUsd: 130,
} as const
export const PRO_99_CAPS = {
  postsPerMonth: 20, thumbnailsPerMonth: 75, pinsPerMonth: 100, igPostsPerMonth: 100,
  assistantMessagesPerMonth: 400, xPostsPerMonth: 30, findMomentsPerMonth: 30, aiCeilingUsd: 75,
} as const
export const PRO_CAPS: { [K in keyof typeof PRO_199_CAPS]: number } = PRO_99_LIVE ? PRO_99_CAPS : PRO_199_CAPS

/** Did this billing window begin before the $99 drop went live? Then it keeps
 *  the $199 allowances to its end. False before the drop and after it. */
export function windowBeganBeforePro99(windowStartISO: string | null | undefined): boolean {
  return PRO_99_LIVE && !!PRO_99_FROM_ISO && !!windowStartISO && windowStartISO < PRO_99_FROM_ISO
}

/** Pro's monthly AI ceiling. IT COUNTS BY THE MEMBER'S BILLING MONTH (Seb,
 *  2026-12-20: "Move the ceiling to the billing month"), like every other
 *  allowance, so a billing month that began before the drop keeps $130 to its
 *  end and the next one is $75. Pass the window's start (lib/tier
 *  billingWindow); a Date, or nothing, reads the calendar month it falls in,
 *  which is what billingWindow answers when no period is on file. */
export function proAiCeilingUsd(windowStart?: string | Date | null): number {
  const d = windowStart instanceof Date ? windowStart : null
  const startISO = typeof windowStart === 'string' && windowStart
    ? windowStart
    : (() => { const n = d ?? new Date(); return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), 1)).toISOString() })()
  return windowBeganBeforePro99(startISO) ? PRO_199_CAPS.aiCeilingUsd : PRO_CAPS.aiCeilingUsd
}

export const TIERS = {
  trial:   {
    label: 'Free',
    price: 0,
    regularPrice: 0,
    /** Yearly price in USD, or null when this tier is not sold yearly. Read by
     *  the pricing page; the Stripe price id it maps to lives in
     *  STRIPE_PRICE_<TIER>_ANNUAL. Both must be present for a yearly option to
     *  appear, so a price shown here can never be one Stripe cannot charge. */
    annualPrice: null as number | null,
    /** Hard monthly AI-spend ceiling (USD of real ai_usage cost). When an
     *  account crosses this in a calendar month, generation is paused with an
     *  upgrade nudge — a circuit breaker on top of the per-feature caps,
     *  catching runaways + uncapped admin testing (the overnight-$60 case).
     *  Set ~2× the expected max so normal users never hit it. null = no ceiling. */
    /** Raised 5 → 15 when the free tier became the Amazon trial (see
     *  lib/free-trial.ts). Five thumbnails, five designs, a face model and its
     *  headshots do not fit under $5: the breaker fired mid-trial, on the most
     *  engaged users first, and a generation that simply stops working reads as
     *  a broken product rather than a limit. Now a once-per-account cost rather
     *  than a monthly one, since the free allowances no longer renew. */
    monthlyAiSpendCeilingUsd: 15 as number | null,
    /** Shared "Generations" counter: blog + thumbnail + metadata each
     *  burn 1 unit. Trial is gated by lifetimeMax below, not monthly. */
    postsPerMonth: null as number | null,
    /** 5 posts LIFETIME (not monthly) — hard wall after the 5th, no card.
     *  The "aha" run. Every OTHER allowance on this tier is bounded by the free
     *  month instead (FREE_TRIAL.trialDays); this one was always a lifetime
     *  count and stays one. */
    lifetimeMax: 5 as number | null,
    collabsPerMonth: 0 as number | null,
    /** Tied to the 5 Co-Pilot videos the trial covers. Shares the same
     *  bucket as postsPerMonth — the cap value mirrors it. */
    thumbnailsPerMonth: 5 as number | null,
    metadataGensPerMonth: 5 as number | null,
    instagramAiThumbnailsPerMonth: 0 as number | null,
    /** Deal posts (Amazon CSV + single-link form share this bucket). Publishing
     *  stays paid: the free loop ends at the download, on purpose. */
    dealsPerMonth: 0 as number | null,
    /** Per-format caps are NOT consulted on this tier — socialDesignsPerMonth
     *  below pools all three into one allowance. Left at 0 so that a tier which
     *  ever loses its pool falls closed rather than open. */
    pinsPerMonth: 0 as number | null,
    igPostsPerMonth: 0 as number | null,
    facebookPostsPerMonth: 0 as number | null, // Facebook reuses the thumbnail or Instagram design (2026-10-05)
    /** Five ready-to-post designs, POOLED across pins / Instagram / Facebook.
     *  The free loop is "make a design and hold it", not "make a pin, and
     *  separately make a story", so one pool is the honest shape. Null on every
     *  paid tier, where a pin cap and an Instagram cap are separate promises.
     *  Read via pooledDesignCap() in lib/free-trial.ts. */
    socialDesignsPerMonth: 5 as number | null,
    /** The face model is the trial's whole argument: "your face on every design"
     *  is what makes five designs feel like theirs instead of generic output.
     *
     *  Headshots were 6, which is exactly what the $79 Amazon plan gets. A paid
     *  subscriber with the same allowance as somebody paying nothing is not a
     *  trial. Two is enough to watch your own face come out of the machine,
     *  which is all this number has to do, and it leaves the paid plan 3x the
     *  room. Mirrors FREE_TRIAL.photobooth in lib/free-trial.ts, which is what
     *  the sales pages print. */
    photoboothPerMonth: 2 as number | null,
    maxFaces: 1 as number | null,
    blogImagesPerPost: 2,
    assistantMessagesPerMonth: 20 as number | null,
    /** Newsletter is Creator-min as of 2026-06-04 tier restructure. Trial
     *  loses the 100 subs / 1 broadcast taster — sees FeatureLockedCard. */
    newsletterSubscribers: 0 as number | null,
    newsletterBroadcastsPerMonth: 0 as number | null,
    /** Newsletter feature flags. */
    newsletterScheduling: false,
    newsletterABTesting: false,
    newsletterSegmentedSends: false,
    /** Pre-production: video script & shot list. Separate counter from
     *  postsPerMonth (different point in the workflow — before video). */
    scriptsPerMonth: 0 as number | null,
    /** Informational Articles (Create → Articles). Its OWN monthly cap, separate
     *  from the postsPerMonth content pool. Creator 5 / Studio 10 / Pro 15. */
    articlesPerMonth: 0 as number | null,
    /** Content-type gates. */
    comparisonPosts: false,
    buyingGuides: false,
    topicHubs: false,
    refreshImages: false,
    rebuildFromVideo: false,
    basePosts: 5,
    bonusPosts: 0,
    sites: 1,
    youtubeChannels: 1,
    socials: [] as readonly Social[],
    multiAccountSocial: false,
    /** Multi-account fan-out cap: how many connected accounts of ONE platform
     *  (Facebook Pages / Instagram / Threads) a single post may publish to.
     *  1 = single account only (no fan-out). Pro 5, admin unlimited. Read via
     *  socialAccountCap(tier); enforced at post time. */
    maxSocialAccountsPerPlatform: 1 as number | null,
    publishAll: false,
    /** Cascade-only schedules per month — distinct blog_posts you can
     *  queue a "social cascade for already-live post" against. Per-post
     *  re-schedules don't count again. Null = unlimited. The
     *  schedule-cascade-only route enforces this server-side (2026-06-07). */
    cascadeOnlySchedulesPerMonth: 5 as number | null,
    /** Power-user / Pro-only gates. */
    apiAccess: false,
    whiteLabel: false,
    vaSeats: 0,
    priorityQueue: false,
    prioritySupport: false,
  },
  creator: {
    label: 'Creator',
    price: 49,
    regularPrice: 99,
    /** Yearly price in USD, or null when this tier is not sold yearly. Read by
     *  the pricing page; the Stripe price id it maps to lives in
     *  STRIPE_PRICE_<TIER>_ANNUAL. Both must be present for a yearly option to
     *  appear, so a price shown here can never be one Stripe cannot charge. */
    annualPrice: null as number | null,
    /** Monthly AI-spend circuit breaker (USD of real ai_usage cost) — see trial.
     *  Sized ABOVE the cost of the full postsPerMonth allotment (image-heavy
     *  posts run ~$1.7 each → 20 posts ≈ $34) so postsPerMonth is the real
     *  limit and this only trips on a runaway loop/bug — never a paying user
     *  using the posts they bought. Raised 15→45 on 2026-07-13 after a Creator
     *  hit the old ceiling ~halfway through her 20 posts. */
    monthlyAiSpendCeilingUsd: 45 as number | null,
    /** Shared counter: 20 generations/mo across blog + thumbnail + metadata.
     *  Each path currently enforces its own cap at this value (true atomic
     *  shared bucket is a follow-up RPC — see TASK_X). */
    postsPerMonth: 20,
    lifetimeMax: null as number | null,
    collabsPerMonth: 5 as number | null,
    thumbnailsPerMonth: 20 as number | null,
    // Metadata is its own (higher) bucket — see the Studio/Pro note above. Creator
    // gets 75 so a new user can clear a real back-catalog of old videos early on
    // without hitting the wall (metadata is ~$0.05 a gen).
    metadataGensPerMonth: 75 as number | null,
    instagramAiThumbnailsPerMonth: 0 as number | null,
    /** Deals draw from this tier's shared content pool (postsPerMonth), not a
     *  separate cap — null so nothing advertises a deal limit that isn't gated. */
    dealsPerMonth: null as number | null,
    pinsPerMonth: 0 as number | null,
    igPostsPerMonth: 0 as number | null,
    facebookPostsPerMonth: 0 as number | null, // Facebook reuses the thumbnail or Instagram design (2026-10-05)
    /** Per-format design caps stand on their own here: a pin allowance and an
     *  Instagram allowance are two separate promises on a paid plan. Only the
     *  free trial pools them (see lib/free-trial.ts). */
    socialDesignsPerMonth: null as number | null,
    photoboothPerMonth: 10 as number | null,
    maxFaces: 1 as number | null,
    blogImagesPerPost: 3,
    assistantMessagesPerMonth: 200 as number | null,
    /** Taster newsletter: 500 subs, 1 send/mo. Subs at the cap = upsell
     *  pull to Studio (5k subs). 0 while the member newsletter is retired
     *  (NEWSLETTER_FOR_MEMBERS), so Pro stays a superset of this plan. */
    newsletterSubscribers: (NEWSLETTER_FOR_MEMBERS ? 500 : 0) as number | null,
    newsletterBroadcastsPerMonth: (NEWSLETTER_FOR_MEMBERS ? 1 : 0) as number | null,
    newsletterScheduling: false,
    newsletterABTesting: false,
    newsletterSegmentedSends: false,
    /** Video Scripts open to Creator at 10/mo (was 0). */
    scriptsPerMonth: 10 as number | null,
    articlesPerMonth: 5 as number | null,
    comparisonPosts: false,
    buyingGuides: false,
    topicHubs: false,
    refreshImages: false,
    rebuildFromVideo: false,
    basePosts: 20,
    bonusPosts: 0,
    sites: 1,
    youtubeChannels: 1,
    /** Creator unlocks: LinkedIn, Bluesky, Facebook, Threads. (Pinterest moved
     *  up to Studio+ on 2026-06-16 to make it an upgrade perk.) */
    socials: ['linkedin', 'bluesky', 'facebook', 'threads'] as readonly Social[],
    multiAccountSocial: false,
    maxSocialAccountsPerPlatform: 1 as number | null,
    publishAll: false,
    cascadeOnlySchedulesPerMonth: 30 as number | null,
    apiAccess: false,
    whiteLabel: false,
    vaSeats: 0,
    priorityQueue: false,
    prioritySupport: false,
  },
  // Amazon Influencer tier ($99). ONE OF THE TWO PLANS (2026-09-14): Creator
  // and Studio are frozen legacy tiers kept only so existing subscribers keep
  // their allowances; everything new is sold as Amazon $99 or Pro $199.
  //
  // A focused, blog-free, YouTube-free plan for storefront creators: the MVP
  // Art Director (400 medium thumbnails), all product research, Creator
  // Connections + SCOUT earnings, and FB / Pinterest / Instagram pushes with AI
  // caption + affiliate link + IG link-in-bio. High-quality rendering stays a
  // Pro perk (the tier-gate already gives non-Pro 'medium'). Also surfaced as a
  // shared section inside Studio + Pro.
  //
  // STILL blog-free and YouTube-free on purpose, and the allowances below have
  // to stay consistent with that: `sites: 0` and `youtubeChannels: 0` mean a
  // blog or metadata allowance here would be a number with nowhere to spend it.
  // That is why postsPerMonth / scriptsPerMonth / articlesPerMonth /
  // metadataGensPerMonth are 0 rather than small.
  //
  // Consequently it is still NOT on the blog/YouTube upgrade ladder
  // (nextTierFor), so it never appears as an upgrade target for a blog or
  // script cap. Blog is the reason to buy Pro.
  amazon:  {
    // MAXED-OUT COST (2026-10-05, Seb). A plan must cost less than its price when
    // ONE user uses every allowance to the full, not on average. Lowered:
    // thumbnails 250 -> 200, designs 420 -> 320 (pins 115, IG 115, FB 90, the old
    // proportions), assistant 600 -> 300, collabs 60 -> 30. Photobooth and the
    // daily CC digest unchanged. Maxed: about $16 thumbnails + $22 designs + $6
    // assistant + $3.60 collabs + $2.28 Photobooth + ~$2 digest/captions = ~$52,
    // against $99.
    label: 'Amazon',
    // New-member price; changes on March 15 (lib/price-schedule).
    get price(): number { return livePrice('amazon', 'month') },
    // THE STRUCK PRICE IS A REAL ONE: what new members pay from March 15
    // (lib/price-schedule). It was 179, a price never charged anywhere. On and
    // after the change it equals price, and the pages show no strike at all.
    // No rise ahead since 2026-12-16 (lib/price-schedule priceRiseAhead), so
    // this equals price and the pages show no strike.
    get regularPrice(): number { return regularPrice('amazon') },
    /** Yearly price in USD, or null when this tier is not sold yearly. Read by
     *  the pricing page; the Stripe price id it maps to lives in
     *  STRIPE_PRICE_<TIER>_ANNUAL. Both must be present for a yearly option to
     *  appear, so a price shown here can never be one Stripe cannot charge. */
    get annualPrice(): number | null { return livePrice('amazon', 'year') },
    /** Every render on this tier is gpt-image at MEDIUM quality (~$0.06), not
     *  $0.19: gfxQuality in generate-thumbnail is tier-gated and high is the Pro
     *  perk. Until 2026-09-14 the telemetry logged the model name rather than
     *  the quality, so these renders were BOOKED at $0.19 — roughly 3x — and
     *  this ceiling was sized against the inflated figure. Both are corrected.
     *
     *  CAP-FIT POLICY CHANGED 2026-09-14. The old rule was that maxing EVERY cap
     *  simultaneously had to stay under this ceiling. That rule is what produced
     *  a Facebook cap of 40 on a plan sold to video creators: sizing fourteen
     *  caps to be maxable at once means each one is sized for a customer who
     *  does not exist. Maxing everything here now costs ~$109 against this $75.
     *
     *  So the caps are per-feature PROMISES and this is a global backstop for a
     *  runaway. The number that matters: a creator genuinely shipping 100 videos
     *  a month (200 thumbnails, 300 social designs) costs about $42 and never
     *  comes near it. Those two are an example WORKLOAD, not the caps; the caps
     *  are the literals on each field below. */
    monthlyAiSpendCeilingUsd: 75 as number | null,
    /** No blog, and `sites: 0` below is why. Thumbnails have their own cap. */
    postsPerMonth: 0,
    lifetimeMax: null as number | null,
    /** Brand Deals collab emails. 60 -> 30 -> 15 on 2026-10-05 (Seb): two
     *  members had ever used them and none in the last 30 days. */
    collabsPerMonth: 15 as number | null,
    /** The headline feature: Art Director thumbnails at medium quality.
     *
     *  Raised from 200 on 2026-09-14. At 2 designs per video this carries 125
     *  videos a month, which is the leeway a creator shipping daily needs in
     *  order not to ration.
     *
     *  NO CAP NUMBER IN THIS COMMENT, deliberately. It used to name a figure
     *  well above the literal below it and describe a raise to that figure,
     *  so the intended change and the applied one had drifted apart and the
     *  prose was the more confident of the two. The value below is the only
     *  answer, the pricing page reads it, and scripts/test-sales-page-facts
     *  holds that page to reading it. */
    thumbnailsPerMonth: 200 as number | null,
    /** Social Influencer design caps. Each is its own format-correct render
     *  (a pin is not a cropped FB post), but a batch that pushes one product to
     *  several networks shares the art-director brief, so secondary formats cost
     *  ~$0.06 not $0.08. Publishing + captions on top are free.
     *
     *  Raised on 2026-09-14 under the new cap policy above, from pins 150,
     *  IG 100 and FB 40. Facebook was the binding wall: at 40 it stopped a
     *  creator pushing one video a day partway through the month, on a plan
     *  sold to people who ship daily.
     *
     *  The NEW numbers are deliberately not repeated here either. This comment
     *  used to claim three figures that none of the three literals below
     *  matched, describing a plan nobody was on. Read the three lines. */
    pinsPerMonth: 115 as number | null,
    igPostsPerMonth: 115 as number | null,
    facebookPostsPerMonth: 0 as number | null, // Facebook reuses the thumbnail or Instagram design (2026-10-05)
    /** YouTube Co-Pilot runs: 100 since 2026-10-05, when the Amazon plan got
     *  one YouTube channel (lib/amazon-plan AMAZON_COPILOT_RUNS_PER_MONTH). */
    metadataGensPerMonth: AMAZON_COPILOT_RUNS_PER_MONTH as number | null,
    instagramAiThumbnailsPerMonth: 0 as number | null,
    /** Deal / product social posts (their core publishing action). 60 -> 150 on
     *  2026-09-14: at 60 it was the second wall after Facebook, and a creator
     *  posting one deal per video stopped two thirds of the way through. */
    dealsPerMonth: 150 as number | null,
    /** Per-format design caps stand on their own here: a pin allowance and an
     *  Instagram allowance are two separate promises on a paid plan. Only the
     *  free trial pools them (see lib/free-trial.ts). */
    socialDesignsPerMonth: null as number | null,
    /** 12 professional Photobooth shots (6 -> 8 -> 12, 2026-09-15). Face setup
     *  is close to one-time so this is not a volume lever, and at ~$0.19 a shot
     *  the extra four cost about 76c a month. It is the feature that makes every
     *  other design look like the creator, so it is the wrong cap to be stingy
     *  with on the plan whose whole pitch is "your face on the thumbnail".
     *
     *  (The comment for this field used to sit above socialDesignsPerMonth,
     *  describing a number two lines below it.) */
    photoboothPerMonth: 12 as number | null,
    /** Two face models (1 -> 2, 2026-09-14), up to 20 selfies each. */
    maxFaces: 2 as number | null,
    blogImagesPerPost: 0,
    assistantMessagesPerMonth: 300 as number | null,
    newsletterSubscribers: 0 as number | null,
    newsletterBroadcastsPerMonth: 0 as number | null,
    newsletterScheduling: false,
    newsletterABTesting: false,
    newsletterSegmentedSends: false,
    scriptsPerMonth: 0 as number | null,
    articlesPerMonth: 0 as number | null,
    comparisonPosts: false,
    buyingGuides: false,
    topicHubs: false,
    refreshImages: false,
    rebuildFromVideo: false,
    basePosts: 0,
    bonusPosts: 0,
    /** No WordPress, no YouTube — onboards without either. */
    sites: 0,
    youtubeChannels: AMAZON_YOUTUBE_CHANNELS, // since 2026-10-05 (lib/amazon-plan)
    /** Only the three visual networks Amazon influencers push to. */
    socials: ['facebook', 'pinterest', 'instagram'] as readonly Social[],
    multiAccountSocial: false,
    maxSocialAccountsPerPlatform: 1 as number | null,
    /** Push the Art Director thumbnail to all three at once. */
    publishAll: true,
    cascadeOnlySchedulesPerMonth: null as number | null,
    /** Creator Connections (brand deals) — a headline value for this buyer. */
    apiAccess: false,
    whiteLabel: false,
    vaSeats: 0,
    priorityQueue: true,
    prioritySupport: true,
  },
  studio:  {
    label: 'Studio',
    price: 99,
    regularPrice: 199,
    /** Yearly price in USD, or null when this tier is not sold yearly. Read by
     *  the pricing page; the Stripe price id it maps to lives in
     *  STRIPE_PRICE_<TIER>_ANNUAL. Both must be present for a yearly option to
     *  appear, so a price shown here can never be one Stripe cannot charge. */
    annualPrice: null as number | null,
    /** Monthly AI-spend circuit breaker — sized above the full 45-post
     *  allotment cost (~$77) so postsPerMonth is the real limit and this only
     *  catches runaway spend. Raised 40→90 on 2026-07-13. */
    monthlyAiSpendCeilingUsd: 90 as number | null,
    /** Shared counter: 45 generations/mo (lowered 60 → 45, 2026-06-14). Honest
     *  cap: 45 image-posts (~$28) + 30 scripts (~$3) sits comfortably under the
     *  $40 ceiling, so a Studio user can consume the FULL advertised allowance
     *  before the spendGate wall — the wall now only trips on abuse. */
    postsPerMonth: 45,
    lifetimeMax: null as number | null,
    collabsPerMonth: 15 as number | null,
    // Cut 250 → 90 (2026-08-22, cap-fit). These are YouTube CTR heroes
    // (yt_thumb_graphic on gpt-image-2) which LOG at $0.19 each regardless of
    // the medium render quality, so 250 was $47/mo of ledger cost — over half the
    // ceiling on its own, and never deliverable alongside the rest of the plan.
    // 90 heroes ≈ $17 and leaves room for the full plan under $90. (The Amazon
    // Art Director's own designed graphics on Studio go through the pin/IG/FB
    // caps below, not this counter, so this is purely the YT/blog hero budget.)
    thumbnailsPerMonth: 90 as number | null,
    // Metadata (Co-Pilot re-titling/description) is its OWN cap, sized well above
    // posts/thumbnails: it's ~$0.05 a gen (35× cheaper than a post), and creators
    // clearing an old back-catalog want to run a lot of them early on.
    metadataGensPerMonth: 100 as number | null,
    /** IG AI thumbnails open to Studio (30→25, 2026-08-22 cap-fit). */
    instagramAiThumbnailsPerMonth: 0 as number | null, // retired 2026-10-05 (lib/ig-ai-images)
    /** Deals draw from Studio's shared content pool (postsPerMonth: 45), not a
     *  separate cap — a deal is one content piece. null so we don't advertise a
     *  standalone deal limit that isn't enforced. */
    dealsPerMonth: null as number | null,
    // Amazon-style designed social graphics, finite + metered (usage bars).
    // Render on gpt-image-1 medium (~$0.06 each). Trimmed 2026-08-22 (pins
    // 200→90, IG 120→70, FB 100→45) so the whole plan maxed still fits $90.
    pinsPerMonth: 90 as number | null,
    igPostsPerMonth: 70 as number | null,
    facebookPostsPerMonth: 0 as number | null, // Facebook reuses the thumbnail or Instagram design (2026-10-05)
    /** Per-format design caps stand on their own here: a pin allowance and an
     *  Instagram allowance are two separate promises on a paid plan. Only the
     *  free trial pools them (see lib/free-trial.ts). */
    socialDesignsPerMonth: null as number | null,
    photoboothPerMonth: 12 as number | null,
    maxFaces: 2 as number | null,
    blogImagesPerPost: 3,
    assistantMessagesPerMonth: 400 as number | null,
    /** Weekly newsletter cadence: 5k subs, 4 sends/mo. 0 while the member
     *  newsletter is retired (NEWSLETTER_FOR_MEMBERS), so Pro stays a superset. */
    newsletterSubscribers: (NEWSLETTER_FOR_MEMBERS ? 5000 : 0) as number | null,
    newsletterBroadcastsPerMonth: (NEWSLETTER_FOR_MEMBERS ? 4 : 0) as number | null,
    /** Scheduling opens to Studio. A/B + Segments stay Pro-only. */
    newsletterScheduling: NEWSLETTER_FOR_MEMBERS,
    newsletterABTesting: false,
    newsletterSegmentedSends: false,
    scriptsPerMonth: 30 as number | null,
    articlesPerMonth: 8 as number | null,
    /** Studio gates. */
    comparisonPosts: false,
    buyingGuides: false,
    topicHubs: true,
    refreshImages: true,
    rebuildFromVideo: false,
    basePosts: 45,
    bonusPosts: 0,
    sites: 1,
    youtubeChannels: 1,
    /** Studio = Creator's + Pinterest + Instagram + Telegram. */
    socials: ['linkedin', 'bluesky', 'pinterest', 'facebook', 'threads', 'instagram', 'telegram'] as readonly Social[],
    multiAccountSocial: false,
    maxSocialAccountsPerPlatform: 1 as number | null,
    publishAll: false,
    cascadeOnlySchedulesPerMonth: null as number | null,
    apiAccess: false,
    whiteLabel: false,
    vaSeats: 0,
    /** Priority queue + Discord priority support kick in at Studio. */
    priorityQueue: true,
    prioritySupport: true,
  },
  pro:     {
    // MAXED-OUT COST (2026-10-05, Seb). Priced on one user using every
    // allowance in full. Lowered: blog posts 100 -> 60, thumbnails 300 -> 200
    // (still high quality), designs 550 -> 400 (pins 145, IG 145, FB 110, the
    // old proportions, still above Amazon's), X 100 -> 75 (lib/usage-cap), and
    // dubs are gone entirely (lib/markets DUBS_ENABLED).
    label: 'Pro',
    // New-member price; changes on March 15 (lib/price-schedule).
    get price(): number { return livePrice('pro', 'month') },
    // The price after a rise, never one that was not charged. No rise is
    // ahead since 2026-12-16, so this equals price and nothing is struck.
    get regularPrice(): number { return regularPrice('pro') },
    /** Yearly price in USD, or null when this tier is not sold yearly. Read by
     *  the pricing page; the Stripe price id it maps to lives in
     *  STRIPE_PRICE_<TIER>_ANNUAL. Both must be present for a yearly option to
     *  appear, so a price shown here can never be one Stripe cannot charge. */
    get annualPrice(): number | null { return livePrice('pro', 'year') },
    /** Monthly AI-spend circuit breaker (USD of real ai_usage cost) — see trial.
     *  185 -> 130 on 2026-09-14, on measured costs rather than estimates.
     *
     *  185 was set against "image-heavy posts ~$1.7 each". The 90-day audit put
     *  a real blog post at $0.69 all in, so the old ceiling was more than double
     *  what the allowance it was protecting actually costs, and sat close enough
     *  to the $199 price that a pathological month could still run underwater.
     *
     *  Pro renders at HIGH quality ($0.19 a design against the $0.06 every other
     *  tier pays), so its design caps are the expensive half of this plan, not
     *  the blog. Maxing every cap here is well over 130; per the cap policy on
     *  the Amazon tier that is expected and this is the backstop. A real Pro
     *  writes about 30 posts a month, not 100. */
    // $75 from the $99 drop (PRO_CAPS above); the month it goes live keeps
    // $130 (proAiCeilingUsd, read by lib/ai-spend).
    monthlyAiSpendCeilingUsd: PRO_CAPS.aiCeilingUsd as number | null,
    /** Shared counter of generations a month (200 -> 100 on 2026-06-14).
     *  Briefly 60 on 2026-10-05, then back to 100 the same day (Seb): the
     *  extra 40 posts cost $27.60 maxed (40 x $0.69 measured), paid for by
     *  Find moments moving from 10 a day to 60 a month (lib/find-moments-limit),
     *  which saves $48 maxed. 20 at $99 (PRO_CAPS, Seb 2026-12-16). */
    postsPerMonth: PRO_CAPS.postsPerMonth,
    lifetimeMax: null as number | null,
    // Brand Deals collab emails: 100 -> 30 on 2026-10-05 (Seb, usage data:
    // two members ever, none in 30 days). Pro members from before keep 100.
    collabsPerMonth: 30 as number | null,
    // Pro must be a superset of Amazon on EVERY cap under the two-plan
    // structure. Pro renders at HIGH quality ($0.19 plus about $0.03 of
    // art-director text), which makes this the costliest cap on the plan.
    thumbnailsPerMonth: PRO_CAPS.thumbnailsPerMonth as number | null,
    // Metadata is its OWN cap, sized well above posts/thumbnails (see Studio note):
    // ~$0.013/gen, back-catalog cleanup is a first-few-months behaviour. 250→200
    // (2026-08-22) — still ~$2.60/mo, trivial against the ceiling.
    metadataGensPerMonth: 200 as number | null,
    instagramAiThumbnailsPerMonth: 0 as number | null, // retired 2026-10-05 (lib/ig-ai-images)
    /** Deals draw from Pro's shared content pool (postsPerMonth: 100), not a
     *  separate cap — a deal is one content piece. null so we don't advertise a
     *  standalone deal limit that isn't enforced. */
    dealsPerMonth: null as number | null,
    // Amazon-style designed social graphics, finite + metered. Render on
    // gpt-image-1 MEDIUM (~$0.06 each) on every plan including this one: the
    // high-quality perk is the hero thumbnail, not bulk social (2026-09-14, see
    // the downgrade in generate-thumbnail). Until then Pro rendered these at
    // high, $0.19 apiece, which at these caps is $133/mo on pictures viewed at
    // 1000x1500 on a phone.
    //
    // 200/200/150, a superset of Amazon's 150/150/120 as the two-plan structure
    // requires. Briefly 250/250/200 on 2026-09-14 before the usage data arrived:
    // measured amazon_pin is FIVE a user a month, so those were sized for
    // nobody and the headroom cost ceiling rather than buying goodwill.
    pinsPerMonth: PRO_CAPS.pinsPerMonth as number | null,
    igPostsPerMonth: PRO_CAPS.igPostsPerMonth as number | null,
    facebookPostsPerMonth: 0 as number | null, // Facebook reuses the thumbnail or Instagram design (2026-10-05)
    /** Per-format design caps stand on their own here: a pin allowance and an
     *  Instagram allowance are two separate promises on a paid plan. Only the
     *  free trial pools them (see lib/free-trial.ts). */
    socialDesignsPerMonth: null as number | null,
    photoboothPerMonth: 20 as number | null,
    maxFaces: 3 as number | null,
    blogImagesPerPost: 4,
    assistantMessagesPerMonth: PRO_CAPS.assistantMessagesPerMonth as number | null,
    /** Newsletter retired for members (lib/feature-flags NEWSLETTER_FOR_MEMBERS, zero sends ever), so Pro includes none.
     *  With the switch back on: 10k subs, 4 sends/mo, Scheduling, A/B subject
     *  lines and Segmented sends, as before. */
    newsletterSubscribers: (NEWSLETTER_FOR_MEMBERS ? 10000 : 0) as number | null,
    newsletterBroadcastsPerMonth: (NEWSLETTER_FOR_MEMBERS ? 4 : 0) as number | null,
    newsletterScheduling: NEWSLETTER_FOR_MEMBERS,
    newsletterABTesting: NEWSLETTER_FOR_MEMBERS,
    newsletterSegmentedSends: NEWSLETTER_FOR_MEMBERS,
    scriptsPerMonth: 120 as number | null,
    /** 10 a month, their own, apart from the 20 new blog posts (Seb,
     *  2026-12-20). Was 15, and each also used one of the posts. A billing
     *  month that began before the change keeps 15 (articlesCapFor). */
    articlesPerMonth: 10 as number | null,
    /** Pro content-type gates. */
    comparisonPosts: true,
    buyingGuides: true,
    topicHubs: true,
    refreshImages: true,
    rebuildFromVideo: true,
    basePosts: PRO_CAPS.postsPerMonth,
    bonusPosts: 0,
    /** Pro multi-site: up to 10 WP sites. */
    sites: 10,
    /** Pro multi-channel: connect multiple YouTube channels (one default per WP site, plus pull from others). */
    youtubeChannels: 10,
    /** Pro = Studio's + Twitter + TikTok*. */
    socials: ['linkedin', 'bluesky', 'pinterest', 'facebook', 'threads', 'instagram', 'telegram', 'twitter', 'tiktok'] as readonly Social[],
    /** Multi-account social: per-post FB Page / IG account picker. */
    multiAccountSocial: true,
    maxSocialAccountsPerPlatform: 5 as number | null,
    publishAll: true,
    cascadeOnlySchedulesPerMonth: null as number | null,
    /** API access HIDDEN from nav for now (link commented out in
     *  DashboardShellV2 until real demand surfaces). White-label is OFF —
     *  not offered or on the roadmap for now (2026-06-10): the /branding UI
     *  404s and it's not advertised anywhere. */
    apiAccess: true,
    whiteLabel: false,
    /** VA / Agency seats: up to 3 invitees with granular permissions. */
    vaSeats: 3,
    priorityQueue: true,
    prioritySupport: true,
  },
  admin:   {
    label: 'Admin',
    price: 0,
    regularPrice: 0,
    /** Yearly price in USD, or null when this tier is not sold yearly. Read by
     *  the pricing page; the Stripe price id it maps to lives in
     *  STRIPE_PRICE_<TIER>_ANNUAL. Both must be present for a yearly option to
     *  appear, so a price shown here can never be one Stripe cannot charge. */
    annualPrice: null as number | null,
    /** Even internal/admin accounts get a ceiling — this is the lever that
     *  catches the uncapped-testing overnight-$60 case. Generous, not infinite. */
    monthlyAiSpendCeilingUsd: 500 as number | null,
    postsPerMonth: null as number | null,
    lifetimeMax: null as number | null,
    collabsPerMonth: null as number | null,
    thumbnailsPerMonth: null as number | null,
    metadataGensPerMonth: null as number | null,
    instagramAiThumbnailsPerMonth: null as number | null,
    dealsPerMonth: null as number | null,
    pinsPerMonth: null as number | null,
    igPostsPerMonth: null as number | null,
    facebookPostsPerMonth: null as number | null,
    /** Per-format design caps stand on their own here: a pin allowance and an
     *  Instagram allowance are two separate promises on a paid plan. Only the
     *  free trial pools them (see lib/free-trial.ts). */
    socialDesignsPerMonth: null as number | null,
    photoboothPerMonth: null as number | null,
    maxFaces: null as number | null,
    blogImagesPerPost: 6,
    assistantMessagesPerMonth: null as number | null,
    newsletterSubscribers: null as number | null,
    newsletterBroadcastsPerMonth: null as number | null,
    newsletterScheduling: true,
    newsletterABTesting: true,
    newsletterSegmentedSends: true,
    scriptsPerMonth: null as number | null,
    articlesPerMonth: null as number | null,
    comparisonPosts: true,
    buyingGuides: true,
    topicHubs: true,
    refreshImages: true,
    rebuildFromVideo: true,
    basePosts: 0,
    bonusPosts: 0,
    sites: 999,
    youtubeChannels: 999,
    socials: ['facebook', 'threads', 'linkedin', 'pinterest', 'twitter', 'bluesky', 'telegram', 'instagram', 'tiktok'] as readonly Social[],
    multiAccountSocial: true,
    maxSocialAccountsPerPlatform: null as number | null,
    publishAll: true,
    cascadeOnlySchedulesPerMonth: null as number | null,
    apiAccess: true,
    whiteLabel: true,
    vaSeats: 999,
    priorityQueue: true,
    prioritySupport: true,
  },
} as const

/** In-body blog image ceiling for a post. Single source of truth for
 *  the blog generator's image count.
 *
 *  - If the user set `brand_profiles.blog_image_count` explicitly
 *    (0..4), respect it — clamped to the tier ceiling so a Trial user
 *    can't pick 4. Including 0 (no in-body images at all).
 *  - Otherwise fall back to the legacy word-count-scaled default
 *    (~1 image per 1500 words, min 2, clamped to tier ceiling).
 *
 *  Added userPreference parameter 2026-06-07. */
export function allowedBlogImages(
  tier: Tier,
  wordCount: number,
  userPreference?: number | null,
): number {
  // HARD COST CAP: at most ONE in-body image per 750 words, AND never more than
  // 2 images per post total. The global 2-cap (2026-06-26) is the cost backstop
  // now that post length is uncapped (a Deep-dive is 2,500–3,200 words, so the
  // per-750 rule alone would allow 4–5) — images are the main per-post AI cost
  // driver, so 2 is the ceiling regardless of tier, length, or stored
  // preference. Mirrors the Default/0/1/2 options in the Brand Profile UI.
  const HARD_IMAGE_CAP = 2
  const wordCap = Math.max(1, Math.ceil((wordCount || 0) / 750))
  const ceiling = Math.min(TIERS[normalizeTier(tier)].blogImagesPerPost, wordCap, HARD_IMAGE_CAP)
  if (typeof userPreference === 'number' && userPreference >= 0) {
    // User has an explicit preference — respect it, clamped to the (now
    // word-capped) ceiling. 0 is valid and means "no in-body images".
    return Math.min(ceiling, userPreference)
  }
  // Default when images are requested: the full word-scaled allowance.
  return ceiling
}

/** Whether a given tier can publish to a specific social platform. */
export function tierAllowsSocial(tier: Tier, social: Social): boolean {
  return TIERS[normalizeTier(tier)].socials.includes(social)
}

/** The lowest tier ON THE BLOG LADDER whose plan includes this social. Used to
 *  show "needs Studio" / "needs Pro" + an upgrade nudge on a locked channel.
 *  Admin is excluded (it allows everything but isn't an upgrade target).
 *  Returns null if no ladder tier includes it.
 *
 *  THE ORDER BELOW IS THE SELLABLE PLANS ONLY (2026-09-14). Creator and Studio
 *  are frozen legacy tiers: existing subscribers keep them, nobody new can buy
 *  one. Leaving them in the ladder meant this function answered "Instagram?
 *  you need Studio" — naming a plan with no checkout behind it, which is a
 *  dead end dressed as an upsell. Every answer now names a plan you can buy.
 *
 *  Amazon sits above trial and carries facebook / pinterest / instagram, so the
 *  three visual networks resolve to the $99 plan and everything else to Pro.
 *  A legacy Creator or Studio subscriber is unaffected: this returns the
 *  MINIMUM tier that includes the social, and their own tier's `socials` list
 *  is what actually gates them. */
export function minTierForSocial(social: Social): Tier | null {
  // Only plans on sale (and the free account) are offered as the way in.
  const order: Tier[] = ['trial', 'pro']
  for (const t of order) {
    if (TIERS[t].socials.includes(social)) return t
  }
  return null
}

/** Human-friendly label for a tier (e.g. 'Studio', 'Pro', 'Free Trial'). */
export function tierLabel(tier: Tier): string {
  return TIERS[normalizeTier(tier)].label
}

/**
 * The plans a NEW subscription can be created on (2026-09-15).
 *
 * 'creator' and 'studio' are frozen: five existing subscribers keep their plan,
 * their allowances and their price, and nobody new can buy one. Studio at $99
 * gave less than Amazon at $79 on thumbnails, Pinterest, Instagram and collabs,
 * so it was never a rung above Amazon — it was a different product at a higher
 * price, and any customer who compared the two pages could see it.
 *
 * They are NOT removed from TIERS or from PRICE_IDS, and that distinction is
 * load-bearing. Renewals, the Stripe portal and the webhook's price-to-tier
 * mapping all still have to resolve those plans, or the five legacy accounts
 * break at their next billing date. What stops is CHECKOUT.
 *
 * 'trial' is not sellable because it is what you get for free, and 'admin' is
 * internal staff.
 */
// PRO ONLY (Seb, 2026-10-18): nobody was on Amazon and every member is on
// Pro, so Pro is the one plan sold. Amazon stays a tier, like Creator and
// Studio, so its code paths keep resolving; nothing offers it any more.
export const SELLABLE_TIERS: readonly Tier[] = ['pro'] as const

/** Can a new subscription be started on this plan? Checkout's gate. */
export function isSellableTier(raw: unknown): boolean {
  return (SELLABLE_TIERS as readonly string[]).includes(String(raw))
}

/** Can this tier still move up a plan? Drives the sidebar's "Upgrade" CTA.
 *  Pro is the top purchasable plan, and admin is internal staff with no plan to
 *  buy — neither should ever be shown an upgrade prompt. */
export function canUpgradeTier(tier: Tier | string): boolean {
  return tier === 'trial' || tier === 'creator' || tier === 'amazon' || tier === 'studio'
}

/** Newsletter subscriber cap for the given tier. null = unlimited (admin).
 *  Used by /api/newsletter/subscribe to reject new sign-ups past the cap
 *  with an upgrade nudge instead of silently dropping them.
 *
 *  Grandfathering: pass { legacyCreatorNewsletter: true } to return the
 *  pre-2026-06-04 cap (1000) for Creator users who were paying when the
 *  cap was lowered. The flag is stored on integrations.legacy_creator_newsletter
 *  and set true for any Creator with an active Stripe sub at migration
 *  100 run time. No-op for other tiers. */
export function allowedNewsletterSubscribers(
  tier: Tier,
  opts?: { legacyCreatorNewsletter?: boolean },
): number | null {
  const t = normalizeTier(tier)
  // No grandfathered list while the member newsletter is retired.
  if (NEWSLETTER_FOR_MEMBERS && opts?.legacyCreatorNewsletter && t === 'creator') return 1000
  return TIERS[t].newsletterSubscribers
}

/** Newsletter broadcast-send cap per billing month. null = unlimited. Used
 *  by /api/newsletter/send to gate the send button + render the upgrade
 *  banner once the creator hits the ceiling.
 *
 *  Grandfathering: same pattern as allowedNewsletterSubscribers — legacy
 *  Creator users get the pre-2026-06-04 cap (4/month) when the
 *  legacyCreatorNewsletter flag is true. */
export function allowedNewsletterBroadcasts(
  tier: Tier,
  opts?: { legacyCreatorNewsletter?: boolean },
): number | null {
  const t = normalizeTier(tier)
  if (NEWSLETTER_FOR_MEMBERS && opts?.legacyCreatorNewsletter && t === 'creator') return 4
  return TIERS[t].newsletterBroadcastsPerMonth
}

/** Unified "generations per billing month" cap across blog posts, YouTube
 *  thumbnails, and YouTube metadata. The 2026-06-04 restructure declared
 *  these one bundle (Creator 20, Studio 60, Pro 200) but each route
 *  enforced its own cap independently — letting a Creator burn 60. The
 *  RPC try_consume_generation_quota() (migration 101) sums all three
 *  counters under a per-user lock; this helper returns the cap value to
 *  pass into it. Reads the postsPerMonth slot since the three numbers
 *  are deliberately mirrored. */
export function allowedGenerationsPerMonth(tier: Tier): number | null {
  return TIERS[normalizeTier(tier)].postsPerMonth
}

// ── Lowered caps land on the NEXT billing window, never mid-cycle ──────────
//
// The rule since the 2026-06-14 step-down: when a cap goes down, a member
// keeps the old one for any billing window that STARTED before the change,
// and the new one applies from their next window. New signups get the new cap
// at once. No mid-cycle cut-off, and no permanent grandfathering either.
//
// The 2026-10-05 changes (Seb: price on a fully used plan) skipped that rule,
// and a Pro member 54 generations into his month watched his cap drop from
// 100 to 60 overnight. These are the values each lowered cap had before.
// Seb, same day: Pro members from before the change keep the old caps for
// good (LEGACY_PRO_COHORT below), so the Pro row here is permanent. The other
// rows only matter until every window that began before CAP_STEPDOWN_ISO has
// rolled over (by about 2026-11-06).
export const CAP_STEPDOWN_ISO = '2026-10-06T00:00:00.000Z'
export type SteppedCap =
  | 'postsPerMonth' | 'thumbnailsPerMonth' | 'pinsPerMonth' | 'igPostsPerMonth'
  | 'facebookPostsPerMonth' | 'assistantMessagesPerMonth' | 'collabsPerMonth' | 'xPostsPerMonth'
const PREV_CAPS: Partial<Record<Tier, Partial<Record<SteppedCap, number>>>> = {
  pro: { thumbnailsPerMonth: 300, pinsPerMonth: 200, igPostsPerMonth: 200, xPostsPerMonth: 100, collabsPerMonth: 100 },
  amazon: { thumbnailsPerMonth: 250, pinsPerMonth: 150, igPostsPerMonth: 150, assistantMessagesPerMonth: 600, collabsPerMonth: 60 },
}

/** Pro members who were on Pro before the 2026-10-05 change keep these caps
 *  for good (Seb, 2026-10-05). Migration 405 marks them in
 *  integrations.limits_cohort. */
export const LEGACY_PRO_COHORT = 'pro-before-2026-10-06'

/** The cap in force for this member and this billing window. `current` is the
 *  cap the caller would otherwise use (the TIERS value, or X_MONTHLY_CAP for
 *  X). The older, higher cap applies when:
 *    - the member is a Pro member from before the change (cohort), for good, or
 *    - the billing window began before the change (anyone else, this window only).
 *  `cohort` is integrations.limits_cohort; read the row with select('*') so a
 *  database without migration 405 simply has none. Pure. */
export function effectiveCap(
  tier: Tier, key: SteppedCap, current: number | null,
  windowStartISO: string | null | undefined, cohort?: string | null,
  /** integrations.subscribed_at (migration 439): a member in their first
   *  7 days gets a quarter of the cap (lib/intro-allowance). */
  subscribedAtISO?: string | null,
): number | null {
  return introCap(steppedCap(tier, key, current, windowStartISO, cohort), subscribedAtISO)
}

function steppedCap(
  tier: Tier, key: SteppedCap, current: number | null,
  windowStartISO: string | null | undefined, cohort?: string | null,
): number | null {
  if (current === null) return null
  const t = normalizeTier(tier)
  // THE $99 DROP (Seb, 2026-12-16) keeps the same rule: a billing window that
  // began before it keeps the $199 allowance (a legacy member's older, bigger
  // one included) to its end. From the next window everyone, the legacy
  // cohort included, is on the $99 allowances, with the $99 price.
  if (t === 'pro' && PRO_99_LIVE) {
    if (!windowBeganBeforePro99(windowStartISO)) return current
    const at199 = (PRO_199_CAPS as Partial<Record<SteppedCap, number>>)[key] ?? current
    const legacy = cohort === LEGACY_PRO_COHORT ? (PREV_CAPS.pro?.[key] ?? 0) : 0
    return Math.max(current, at199, legacy)
  }
  const prev = PREV_CAPS[t]?.[key]
  if (prev == null || prev <= current) return current
  if (t === 'pro' && cohort === LEGACY_PRO_COHORT) return prev
  if (windowStartISO && windowStartISO < CAP_STEPDOWN_ISO) return prev
  return current
}

/** The generation cap in force (see effectiveCap). */
export function effectivePostCap(tier: Tier, windowStartISO: string, cohort?: string | null, subscribedAtISO?: string | null): number | null {
  const t = normalizeTier(tier)
  return effectiveCap(t, 'postsPerMonth', TIERS[t].postsPerMonth, windowStartISO, cohort, subscribedAtISO)
}

/** Generic feature-flag lookup. Cleaner than scattering `tier === 'pro'`
 *  checks across routes; reads one source of truth. Use for boolean gates:
 *    tierHas(tier, 'comparisonPosts') / 'buyingGuides' / 'rebuildFromVideo' /
 *    'topicHubs' / 'refreshImages' / 'newsletterScheduling' /
 *    'newsletterABTesting' / 'newsletterSegmentedSends' /
 *    'apiAccess' / 'whiteLabel' / 'multiAccountSocial' / 'publishAll' /
 *    'priorityQueue' / 'prioritySupport'.
 *
 *  Numeric caps stay on TIERS[tier].X directly — this helper is for booleans
 *  + the few "feature-on/off" flags where the answer is yes/no, not how-many. */
export function tierHas(
  tier: Tier,
  key:
    | 'comparisonPosts'
    | 'buyingGuides'
    | 'topicHubs'
    | 'refreshImages'
    | 'rebuildFromVideo'
    | 'newsletterScheduling'
    | 'newsletterABTesting'
    | 'newsletterSegmentedSends'
    | 'apiAccess'
    | 'whiteLabel'
    | 'multiAccountSocial'
    | 'publishAll'
    | 'priorityQueue'
    | 'prioritySupport',
): boolean {
  return TIERS[normalizeTier(tier)][key]
}

/** Next-tier upgrade hint for capped actions. Returns null when the
 *  user is already on Pro / Admin (no upward path). Used by routes to
 *  build a "Upgrade to Pro → 300 thumbnails / mo" call-to-action when
 *  a user hits a cap. */
export function nextTierFor(
  tier: Tier,
  cap: 'postsPerMonth' | 'collabsPerMonth' | 'thumbnailsPerMonth' | 'metadataGensPerMonth' | 'instagramAiThumbnailsPerMonth' | 'scriptsPerMonth' | 'dealsPerMonth' | 'articlesPerMonth',
  opts?: {
    /** The plan this particular surface should offer first, when it actually
     *  gives more of this cap than the caller's current plan.
     *
     *  The ladder below is the BLOG ladder and 'amazon' is not on it, because it
     *  is not a rung: it is the other product. Without this, a free user who ran
     *  out of ready-to-post designs was told to upgrade to Creator, which has
     *  pinsPerMonth: 0 and cannot make a single one. We were answering "you are
     *  out of designs" with "buy the plan that has no designs".
     *
     *  So the surface that knows which product the person is using says so. An
     *  Amazon design cap offers the Amazon plan; everything else is untouched. */
    preferTier?: Tier
  },
): { tier: Tier; label: string; limit: number | null } | null {
  tier = normalizeTier(tier)

  // PRO IS THE ONE PLAN SOLD (CLAUDE.md). The ladder used to walk trial,
  // creator, studio, pro, so a capped free or Creator member was told to
  // "upgrade to Creator" or "Studio", plans nobody can buy (overnight audit,
  // 2026-12-20). A preference for any plan but Pro is ignored for the same
  // reason, and the only rung left is Pro, offered when it gives more.
  if (opts?.preferTier && opts.preferTier !== tier && opts.preferTier === 'pro') {
    const pref = TIERS[opts.preferTier]
    const currentLimit = TIERS[tier][cap]
    const prefLimit = pref[cap]
    // EXACTLY the ladder's own rule below, applied to one extra candidate.
    // A null current limit means "this plan is not capped this way" (the trial
    // is governed by lifetimeMax, not postsPerMonth), NOT zero. Treating it as
    // zero made the Amazon plan's 0 blog posts look like an upgrade over it,
    // which is the original bug mirrored.
    if (prefLimit === null || (typeof prefLimit === 'number' && typeof currentLimit === 'number' && prefLimit > currentLimit)) {
      return { tier: opts.preferTier, label: pref.label, limit: prefLimit }
    }
  }

  if (tier === 'pro' || tier === 'admin') return null
  const next: Tier = 'pro'
  const currentLimit = TIERS[tier][cap]
  const nextLimit = TIERS[next][cap]
  // Unlimited (null) beats any number; a higher cap beats a lower one.
  if (nextLimit === null || (currentLimit !== null && nextLimit > currentLimit)) {
    return { tier: next, label: TIERS[next].label, limit: nextLimit }
  }
  return null
}

/** Whether a given tier can use the one-click Publish All flow. */
export function tierAllowsPublishAll(tier: Tier): boolean {
  return TIERS[normalizeTier(tier)].publishAll
}

/** Whether a tier can use the product/campaign FINDERS — the "Source & Earn"
 *  section: Amazon (Creator Connections + onsite), Levanta, PartnerBoost.
 *  ALL PAID tiers (Creator, Studio, Pro, admin) — everyone EXCEPT the free
 *  Trial (2026-07-07). Single source of truth for all three finders + routes. */
export function tierAllowsFinders(tier: Tier): boolean {
  // normalizeTier so a legacy stored value ('free'/'starter'/'growth') can't
  // slip past the gate: a raw 'free' is !== 'trial' and would wrongly pass.
  return normalizeTier(tier) !== 'trial'
}

/** Whether a tier can use Creator Campaigns (Amazon Creator Connections +
 *  EPC scouting → research/write/publish). Same gate as the finders. */
export function tierAllowsCampaigns(tier: Tier): boolean {
  return tierAllowsFinders(tier)
}

/**
 * How many connected accounts of a SINGLE platform (Facebook Pages /
 * Instagram / Threads) one post may fan out to. `null` = unlimited (admin).
 * Non-multi-account tiers are pinned to 1 (single account, no fan-out) even
 * if the stored cap drifts. The per-post multi-select picker and the post
 * routes both clamp the chosen account list to this number.
 */
export function socialAccountCap(tier: Tier): number | null {
  // normalizeTier so a legacy stored value ('free'/'starter'/'growth') doesn't
  // make TIERS[tier] undefined and throw when a post/fan-out route calls this.
  const t = TIERS[normalizeTier(tier)]
  if (!t.multiAccountSocial) return 1
  return t.maxSocialAccountsPerPlatform ?? null
}

/**
 * The user's current quota window. Paid subscribers get their actual
 * Stripe billing cycle (period_start → period_end), so a user who
 * subscribed on the 14th sees their quota reset on the 14th, not the
 * 1st. Falls back to calendar-month when those columns are null — free
 * tier, no Stripe subscription yet, or legacy rows before we started
 * capturing period_start (migration 041).
 *
 * Single source of truth: enforcement (checkUsageLimit, collab cap)
 * and the dashboard Plan & usage card all read this so they can't
 * disagree about the window or the displayed reset date.
 */
/** Longer than this and a Stripe period is not a month, so it is sliced (see
 *  billingWindow). Forty-five days clears a 31-day month and every quirk of a
 *  proration or a trial extension, without reaching a two-month plan. */
const LONG_PERIOD_MS = 45 * 24 * 60 * 60 * 1000
/** Defensive bound on the slicing loop. A year is twelve. */
const MAX_MONTHS_IN_PERIOD = 24

/**
 * Add whole months in UTC, clamping to the last valid day of the target month.
 *
 * The clamp is the reason this is not a one-liner. A subscription that starts
 * on 31 January has no 31 February to renew on, and `setUTCMonth(+1)` silently
 * rolls over into March, which would hand that customer a window starting three
 * days after their actual anniversary every other month. Stripe clamps to the
 * last day of the month; so does this.
 */
export function addMonthsUTC(d: Date, n: number): Date {
  const day = d.getUTCDate()
  const target = new Date(Date.UTC(
    d.getUTCFullYear(), d.getUTCMonth() + n, 1,
    d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds(),
  ))
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(day, lastDay))
  return target
}

export function billingWindow(opts: {
  periodStart?: string | null
  periodEnd?: string | null
  /** Injectable for tests. Defaults to now. */
  now?: Date
}): { startISO: string; resetLabel: string } {
  const fmt = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  if (opts.periodStart) {
    const start = new Date(opts.periodStart)
    const end = opts.periodEnd ? new Date(opts.periodEnd) : null
    const now = opts.now ?? new Date()
    // ── AN ANNUAL PLAN IS TWELVE MONTHLY WINDOWS, NOT ONE ENORMOUS ONE ─────
    //
    // Every allowance in this file is monthly: posts, Shorts, thumbnails,
    // pins, assistant messages. They are enforced by counting usage rows since
    // this window's start, and until annual billing existed the window WAS the
    // Stripe period, because a Stripe period was always a month.
    //
    // An annual subscription has a period a year long. Handing that straight
    // back would make every monthly cap an annual one: a Pro annual customer
    // would get fifty Shorts for the year rather than fifty a month, and one
    // month of posts to last twelve. They would pay more, up front, and
    // receive a twelfth of the product, with the usage card cheerfully
    // reporting a reset date next summer.
    //
    // So a period longer than a month is sliced into monthly windows anchored
    // on the subscription's own start date, which is what the customer expects
    // and what they were sold. The bound on the loop is defensive: a stale
    // period_start must not spin.
    if (end && end.getTime() - start.getTime() > LONG_PERIOD_MS) {
      let k = 0
      while (k < MAX_MONTHS_IN_PERIOD && addMonthsUTC(start, k + 1).getTime() <= now.getTime()) k++
      return {
        startISO: addMonthsUTC(start, k).toISOString(),
        resetLabel: fmt(addMonthsUTC(start, k + 1)),
      }
    }
    // THE FREE WEEK IS PART OF THE FIRST MONTH (Seb, 2026-12-22; lib/billing-
    // period-heal allowancePeriodOf). Stripe's period in the free week ends on
    // day 8, but nothing resets then: the quarter opens to the full month,
    // and the month runs to a month after the first charge.
    const DAY = 24 * 60 * 60 * 1000
    if (end && Math.abs(end.getTime() - start.getTime() - INTRO_DAYS * DAY) <= DAY) {
      return { startISO: start.toISOString(), resetLabel: fmt(addMonthsUTC(end, 1)) }
    }
    return {
      startISO: start.toISOString(),
      resetLabel: end ? fmt(end) : 'your next billing date',
    }
  }
  const now = opts.now ?? new Date()
  const startISO = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
  return { startISO, resetLabel: fmt(reset) }
}

// Returns { allowed: true } or { allowed: false, reason, tier, upgrade? }
export async function checkUsageLimit(
  supabase: Awaited<ReturnType<typeof import('@/lib/supabase/server').createServerClient>>,
  userId: string,
): Promise<
  | { allowed: true }
  | { allowed: false; reason: string; tier: Tier; upgrade: ReturnType<typeof nextTierFor> }
> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: ig } = await supabase
    .from('integrations')
    .select('*') // '*' so limits_cohort (migration 405) is read when present
    .eq('user_id', userId)
    .single()

  const tier = normalizeTier(ig?.tier)
  const limits = TIERS[tier]

  // Admin — unlimited
  if (tier === 'admin') return { allowed: true }

  // The actual gate goes through try_consume_post_quota() (migration 080) —
  // a Postgres function that takes a per-user advisory lock + counts + decides
  // atomically. Replaces the old check-then-write pattern that let two
  // concurrent generates both pass when the user was 1 below their cap.
  //
  // resetLabel is computed here (NOT in SQL) so we can render the
  // user-friendly "Resets Jun 1" string in the error message regardless of
  // which gate path we took.
  const { startISO, resetLabel } = billingWindow({
    periodStart: ig?.subscription_period_start ?? null,
    periodEnd: ig?.subscription_period_end ?? null,
  })

  // Lowered caps: current Pro members keep theirs, others from next window.
  const monthlyCap = effectivePostCap(tier, startISO, (ig as { limits_cohort?: string | null } | null)?.limits_cohort, introStart(ig))

  // The RPC's bigint params can't be null; null in our tier config means
  // "no cap" (admin). Coerce to a number bigger than any real monthly
  // post volume so the SQL UPDATE ... < cap predicate always passes.
  const NO_CAP = 1_000_000_000
  const { data: ok } = await supabase.rpc('try_consume_post_quota', {
    p_user: userId,
    p_lifetime: limits.lifetimeMax ?? NO_CAP,
    p_monthly: monthlyCap ?? NO_CAP,
    p_window_start: startISO,
  })

  if (ok === true) return { allowed: true }

  // Quota denied — build the right reason string based on whether the cap
  // was a lifetime or monthly one.
  const next = nextTierFor(tier, 'postsPerMonth')
  if (limits.lifetimeMax !== null) {
    const nextHint = next
      ? ` Upgrade to ${next.label} for ${next.limit === null ? 'unlimited' : `${next.limit} posts / month`}.`
      : ''
    return {
      allowed: false,
      reason: `You've used all ${limits.lifetimeMax} free posts.${nextHint}`,
      tier,
      upgrade: next,
    }
  }
  if (monthlyCap !== null) {
    const nextHint = next
      ? ` Upgrade to ${next.label} for ${next.limit === null ? 'unlimited' : `${next.limit} / month`}.`
      : ''
    return {
      allowed: false,
      reason: `You've reached your ${monthlyCap} posts limit on the ${limits.label} plan for this billing period.${nextHint} Resets ${resetLabel}.`,
      tier,
      upgrade: next,
    }
  }

  // No cap configured but the RPC returned false — shouldn't happen, but
  // fail-closed and surface a generic message.
  return {
    allowed: false,
    reason: 'Post quota check failed. Try again in a moment.',
    tier,
    upgrade: next,
  }
}

/**
 * Video Script & Shot List monthly cap. Counts rows in `video_scripts` for
 * this user since the 1st of the current UTC month, against the tier's
 * `scriptsPerMonth`. Creator+ tiers all have access now — trial returns
 * "feature off" since trial is onboarding-only.
 *
 * Returns the current count + cap on success too, so the page can render a
 * "X of 30 used this month" meter without a second query.
 */
export async function checkScriptUsage(
  supabase: Awaited<ReturnType<typeof import('@/lib/supabase/server').createServerClient>>,
  userId: string,
  /** The service-role client: ai_usage has no member policy, so only it can
   *  count the scripts written (see below). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  usageDb?: any,
): Promise<
  | { allowed: true; tier: Tier; used: number; cap: number | null; resetLabel: string }
  | { allowed: false; reason: string; tier: Tier; used: number; cap: number | null; upgrade: ReturnType<typeof nextTierFor> }
> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  // '*' so subscribed_at (migration 439) is read when present.
  const { data: ig } = await supabase
    .from('integrations')
    .select('*')
    .eq('user_id', userId)
    .single()
  const tier = normalizeTier(ig?.tier)
  // A quarter in the member's first 7 days (lib/intro-allowance).
  const subscribedAt = introStart(ig)
  const cap = introCap(TIERS[tier].scriptsPerMonth, subscribedAt)

  // Calendar month window — independent of billing cycle on purpose; the
  // script cap is small enough that a billing-aligned reset would feel arbitrary
  // to users.
  const now = new Date()
  const startISO = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
  const resetLabel = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
    .toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { count } = await supabase
    .from('video_scripts')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .gte('created_at', startISO)
  // SCRIPTS WRITTEN, NOT SCRIPTS KEPT. Counting saved rows alone gave a
  // deleted script its allowance back, so 120 scripts could be written,
  // deleted and written again without end. Every script written records a
  // script_generate row, which a delete does not touch; the larger of the two
  // counts is used, so a row lost in flight never lowers it either (overnight
  // audit, 2026-12-20).
  let written = 0
  if (usageDb) {
    try {
      const r = await usageDb.from('ai_usage').select('id', { count: 'exact', head: true })
        .eq('user_id', userId).eq('feature', 'script_generate').gte('created_at', startISO)
      written = r.count ?? 0
    } catch { /* the saved count stands */ }
  }
  const used = Math.max(count ?? 0, written)

  // Admin — uncapped (cap === null).
  if (cap === null) return { allowed: true, tier, used, cap: null, resetLabel }

  // Tiers with cap === 0 (trial only now — Creator opened to 10/mo in the
  // 2026-06-04 tier restructure) → upsell instead of usage block.
  if (cap === 0) {
    const next = nextTierFor(tier, 'scriptsPerMonth')
    return {
      allowed: false,
      reason: 'Video scripts are a paid-tier feature. Upgrade to start generating film-ready scripts in your voice.',
      tier,
      used: 0,
      cap: 0,
      upgrade: next,
    }
  }

  if (used >= cap) {
    return {
      allowed: false,
      // No plan name: a legacy Creator or Studio member was told the name of a
      // plan that is no longer sold (overnight audit, 2026-12-20).
      reason: withIntroNote(`You've used all ${cap} scripts this month. Resets ${resetLabel}.`, subscribedAt),
      tier,
      used,
      cap,
      upgrade: nextTierFor(tier, 'scriptsPerMonth'),
    }
  }

  return { allowed: true, tier, used, cap, resetLabel }
}

/**
 * Deals Hub monthly cap. Counts rows in `blog_posts` where post_type='deal'
 * (or deal_meta IS NOT NULL) since the start of the user's billing window.
 * The cap is `dealsPerMonth`, which is null on the shared-pool tiers because a
 * deal comes out of postsPerMonth there. Creator + Trial return "feature off".
 */
export async function checkDealsUsage(
  supabase: Awaited<ReturnType<typeof import('@/lib/supabase/server').createServerClient>>,
  userId: string,
): Promise<
  | { allowed: true; tier: Tier; used: number; cap: number | null; resetLabel: string }
  | { allowed: false; reason: string; tier: Tier; used: number; cap: number | null; upgrade: ReturnType<typeof nextTierFor> }
> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: ig } = await supabase
    .from('integrations')
    .select('tier,subscription_period_start,subscription_period_end')
    .eq('user_id', userId)
    .single()
  const tier = normalizeTier(ig?.tier)
  const cap = TIERS[tier].dealsPerMonth
  const { startISO, resetLabel } = billingWindow({
    periodStart: ig?.subscription_period_start ?? null,
    periodEnd: ig?.subscription_period_end ?? null,
  })

  // cap === null means THIS COUNTER DOES NOT APPLY, not "unlimited for admin".
  // Creator, Studio and Pro all have a real post allowance, so a deal post
  // spends one of those through checkGenerationLimit and never reaches here.
  // (The comment that used to sit here said "Studio + Pro have caps > 0. Trial
  // + Creator have cap 0", which was wrong in both halves: the only tier with a
  // cap above zero is Amazon, and it is the one the sentence left out.)
  if (cap === null) return { allowed: true, tier, used: 0, cap: null, resetLabel }

  // cap 0 is the free trial.
  if (cap === 0) {
    return {
      allowed: false,
      reason: 'Deals Hub is a paid feature. Upgrade to publish timely deal posts with countdown banners for Amazon sales.',
      tier,
      used: 0,
      cap: 0,
      upgrade: nextTierFor(tier, 'dealsPerMonth'),
    }
  }

  // Count deal posts in window. deal_meta column is on blog_posts
  // (migration 093). post_type='deal' is the canonical signal.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { count } = await supabase
    .from('blog_posts')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('post_type', 'deal')
    .gte('created_at', startISO)
  const used = count ?? 0

  if (used >= cap) {
    return {
      allowed: false,
      reason: `You've used all ${cap} deal posts this month on the ${TIERS[tier].label} plan. Resets ${resetLabel}.`,
      tier,
      used,
      cap,
      upgrade: nextTierFor(tier, 'dealsPerMonth'),
    }
  }

  return { allowed: true, tier, used, cap, resetLabel }
}

/** ARTICLES ARE NOT BLOG POSTS FOR THE 20 (Seb, 2026-12-20: "20 new blog
 *  posts is the cap... a cap of 10 articles a month"). Every count of the new
 *  blog post allowance leaves articles out with this filter, as the database
 *  gate does (try_consume_generation_quota, migration 503). A plain
 *  neq('post_type', 'article') would also drop every row whose post_type is
 *  empty, which is most reviews, so the empty one is kept by name.
 *  Use as .or(NOT_ARTICLE). */
export const NOT_ARTICLE = 'post_type.is.null,post_type.neq.article'

/** When Pro's articles went from 15 to 10 a month. */
export const ARTICLES_10_FROM_ISO = '2026-12-20T00:00:00.000Z'

/** The articles allowance in force for a billing month. A LOWERED ALLOWANCE
 *  LANDS ON THE NEXT BILLING MONTH: a Pro month that began before the change
 *  keeps 15 to its end, as every other lowered Pro allowance does. Pure. */
export function articlesCapFor(tier: unknown, windowStartISO: string | null | undefined): number | null {
  const t = normalizeTier(tier)
  const cap = TIERS[t].articlesPerMonth
  if (t === 'pro' && cap != null && windowStartISO && windowStartISO < ARTICLES_10_FROM_ISO) return Math.max(cap, 15)
  return cap
}

/**
 * Informational-Articles monthly cap. Its OWN allowance (Pro 10), separate
 * from the postsPerMonth content pool: an article does NOT use one of the new
 * blog posts (NOT_ARTICLE). Counts blog_posts rows with post_type='article' in
 * the billing window. Mirrors checkDealsUsage.
 */
export async function checkArticlesUsage(
  supabase: Awaited<ReturnType<typeof import('@/lib/supabase/server').createServerClient>>,
  userId: string,
): Promise<
  | { allowed: true; tier: Tier; used: number; cap: number | null; resetLabel: string }
  | { allowed: false; reason: string; tier: Tier; used: number; cap: number | null; upgrade: ReturnType<typeof nextTierFor> }
> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: ig } = await supabase
    .from('integrations')
    // '*' so subscribed_at (migration 439) is read when present.
    .select('*')
    .eq('user_id', userId)
    .single()
  const tier = normalizeTier(ig?.tier)
  // A quarter in the member's first 7 days, like every other monthly
  // allowance (lib/intro-allowance; overnight audit, 2026-12-20).
  const subscribedAt = introStart(ig)
  const { startISO, resetLabel } = billingWindow({
    periodStart: ig?.subscription_period_start ?? null,
    periodEnd: ig?.subscription_period_end ?? null,
  })
  const cap = introCap(articlesCapFor(tier, startISO), subscribedAt)

  // Admin — uncapped.
  if (cap === null) return { allowed: true, tier, used: 0, cap: null, resetLabel }

  // Creator/Studio/Pro have caps > 0. Trial + Amazon have cap 0 → upsell.
  if (cap === 0) {
    return {
      allowed: false,
      reason: 'Articles is a Pro feature. Upgrade to publish researched informational articles alongside your reviews.',
      tier,
      used: 0,
      cap: 0,
      upgrade: nextTierFor(tier, 'articlesPerMonth'),
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { count } = await supabase
    .from('blog_posts')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('post_type', 'article')
    .gte('created_at', startISO)
  const used = count ?? 0

  if (used >= cap) {
    return {
      allowed: false,
      reason: withIntroNote(`You've used all ${cap} articles this billing month on the ${TIERS[tier].label} plan. Resets ${resetLabel}.`, subscribedAt),
      tier,
      used,
      cap,
      upgrade: nextTierFor(tier, 'articlesPerMonth'),
    }
  }

  return { allowed: true, tier, used, cap, resetLabel }
}

/**
 * Unified generation cap check across blog, YouTube thumbnail, and
 * YouTube metadata. Wraps the try_consume_generation_quota() RPC
 * (migration 101) so all three routes go through one chokepoint.
 *
 * Replaces the previous per-route gates that each enforced
 * postsPerMonth / thumbnailsPerMonth / metadataGensPerMonth
 * independently — that pattern let a Creator burn 20 of each = 60
 * ops/mo instead of the intended 20.
 *
 * `units` matters because the thumbnail route supports N variants per
 * call (variantCount=1..10). Pass variantCount so the pre-flight
 * accounts for the full batch the user is asking for, not just one.
 *
 * Returns the same shape as checkUsageLimit so route migration is a
 * straight swap.
 */
export async function checkGenerationLimit(
  supabase: Awaited<ReturnType<typeof import('@/lib/supabase/server').createServerClient>>,
  userId: string,
  opts: { units?: number } = {},
): Promise<
  | { allowed: true }
  | { allowed: false; reason: string; tier: Tier; upgrade: ReturnType<typeof nextTierFor> }
> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: ig } = await supabase
    .from('integrations')
    .select('*') // '*' so limits_cohort (migration 405) is read when present
    .eq('user_id', userId)
    .single()
  const tier = normalizeTier(ig?.tier)

  // Admin — unlimited, never gated.
  if (tier === 'admin') return { allowed: true }

  const { startISO, resetLabel } = billingWindow({
    periodStart: ig?.subscription_period_start ?? null,
    periodEnd: ig?.subscription_period_end ?? null,
  })

  // A lowered cap lands on the next billing window, never mid-cycle (see
  // effectiveCap).
  const limit = effectivePostCap(tier, startISO, (ig as { limits_cohort?: string | null } | null)?.limits_cohort, introStart(ig))
  // null = unlimited (admin only — handled above; this is a safety net).
  if (limit === null) return { allowed: true }

  const units = Math.max(1, opts.units ?? 1)

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: ok } = await (supabase as any).rpc('try_consume_generation_quota', {
    p_user: userId,
    p_monthly: limit,
    p_window_start: startISO,
    p_units: units,
  })

  if (ok === true) return { allowed: true }

  const next = nextTierFor(tier, 'postsPerMonth')
  const nextHint = next
    ? ` Upgrade to ${next.label} for ${next.limit === null ? 'unlimited' : `${next.limit}/month`}.`
    : ''
  return {
    allowed: false,
    // Says what really counts: only the routes that write a post call this
    // (reviews, comparisons, buying guides, roundups, deal posts, campaign
    // posts). Thumbnails and titles have their own allowances; it used to say
    // they shared this one.
    reason: `You've written all ${limit} posts for this billing month. Every new post counts: reviews, comparisons, buying guides, roundups and deal posts.${tier === 'pro' ? ' Adding an update to an older review never counts.' : ''}${nextHint} Resets ${resetLabel}.`,
    tier,
    upgrade: next,
  }
}
