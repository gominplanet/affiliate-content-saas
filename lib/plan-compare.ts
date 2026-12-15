// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Amazon Influencer and the publishing plan are two products, not two rungs.
//
// Read as a price list they look like one ladder, and a storefront creator
// scanning it has no reason to think the cheaper one is the plan built for
// them. The difference is not size. One plan has no blog at all and asks for no
// website and no channel; the other is a content engine, and it will build the
// site for someone who has none. That is the sentence the page has to make
// unmissable, and these rows are how.
//
// TWO PLANS, NAMED. Creator and Studio are frozen: existing subscribers keep
// them and nobody new can buy one, so every row here compares the two plans
// that are actually for sale. A marketing surface that names a retired tier is
// selling something checkout will refuse, and the rows used to give three
// values per line for exactly that reason.
//
// EVERY NUMBER HERE IS READ FROM lib/tier.ts.
//
// Typed by hand, they go stale and oversell. The Amazon sales page advertised
// 300 pins against a 150 cap, 50 pitches against 40 and 100 posts against 60,
// because someone trimmed the plan and the marketing copy stayed where it was.
// A comparison table is the worst possible place for that: it is read by
// somebody deciding what to pay for.

import { SELLABLE_TIERS, TIERS } from '@/lib/tier'
import {
  AMAZON_COPILOT_RUNS_PER_MONTH, AMAZON_LIVE_SHOWS_PER_MONTH,
  AMAZON_FIND_MOMENTS_PER_MONTH, AMAZON_CLIPS_PER_MONTH, AMAZON_YOUTUBE_CHANNELS,
} from '@/lib/amazon-plan'
import { MAX_ITEMS as BULK_UPLOAD_MAX_VIDEOS } from '@/lib/launch-batch'
import { SHORTS_MONTHLY_CAP } from '@/lib/usage-cap'
import { VIDEO_EDITING_OFF } from '@/lib/video-editing'

const n = (v: number | null | undefined, fallback = 'unlimited') => (v == null ? fallback : String(v))

export interface CompareRow {
  label: string
  /** What the Amazon Influencer plan does. */
  amazon: string
  /** What the Pro publishing plan does. */
  ladder: string
  /** True for the rows that carry the actual distinction, so the page can lead
   *  with them rather than burying them in a list of equals. */
  decisive?: boolean
}

/** The comparison, shortest form that still answers "which one am I". */
export function planCompareRows(): CompareRow[] {
  const A = TIERS.amazon
  const P = TIERS.pro

  return [
    {
      label: 'Who it is for',
      amazon: 'You post Amazon products and review videos to your storefront and socials',
      ladder: 'You publish reviews on a site of your own, with or without a YouTube channel',
      decisive: true,
    },
    {
      label: 'What you need to start',
      amazon: 'An Amazon Associates tag. Nothing to connect.',
      // NOT "a WordPress site and a YouTube channel". MVP installs WordPress,
      // so requiring one turned this row into a reason not to buy for everybody
      // who has not started yet.
      ladder: 'An Amazon Associates tag. Bring a WordPress site or let MVP build you one.',
      decisive: true,
    },
    {
      label: 'Blog posts',
      // Stated as an absence, on purpose. "0 per month" reads like a limit you
      // could hit; "no blog" is the product boundary.
      amazon: A.postsPerMonth === 0 ? 'None. This plan has no blog.' : `${n(A.postsPerMonth)} a month`,
      ladder: `${n(P.postsPerMonth)} a month`,
      decisive: true,
    },
    {
      label: 'Thumbnails',
      amazon: `${n(A.thumbnailsPerMonth)} a month`,
      ladder: `${n(P.thumbnailsPerMonth)} a month`,
    },
    {
      label: 'Ready-to-post designs',
      // igPostsPerMonth counts Instagram posts and Stories (the 'ig' and 'story'
      // formats in generate-thumbnail), not Reels: Reels are Clip Factory's.
      amazon: `${n(A.pinsPerMonth)} pins · ${n(A.igPostsPerMonth)} Instagram posts · Facebook reuses them`,
      ladder: `${n(P.pinsPerMonth)} pins · ${n(P.igPostsPerMonth)} Instagram posts · Facebook reuses them`,
    },
    {
      label: 'Publishes to',
      // YouTube is in here since Seb, 2026-10-05, and is optional: the plan
      // still asks for no channel to start ("Nothing to connect" above).
      amazon: `Your Amazon storefront, ${AMAZON_YOUTUBE_CHANNELS} YouTube channel if you connect one, and ${A.socials.length} networks: Facebook, Instagram and Pinterest`,
      ladder: `Your blog, your storefront, up to ${n(P.youtubeChannels)} YouTube channels, and ${P.socials.length} networks: those three plus X, Threads, TikTok, LinkedIn, Bluesky and Telegram`,
      decisive: true,
    },
    // THE SIX VIDEO ADDITIONS (Seb, 2026-10-05, for current and new Amazon
    // members). Each Amazon number is the constant the route enforces.
    {
      label: 'Bulk Amazon upload',
      amazon: `Up to ${BULK_UPLOAD_MAX_VIDEOS} review videos at once to your storefront, and to YouTube when connected`,
      ladder: `Up to ${BULK_UPLOAD_MAX_VIDEOS} review videos at once to your storefront and YouTube`,
    },
    {
      label: 'YouTube channels',
      amazon: `${AMAZON_YOUTUBE_CHANNELS}, optional`,
      ladder: `${n(P.youtubeChannels)}`,
    },
    {
      label: 'YouTube Co-Pilot (titles, descriptions, tags)',
      amazon: `${AMAZON_COPILOT_RUNS_PER_MONTH} runs a month`,
      ladder: `${n(P.metadataGensPerMonth)} runs a month`,
    },
    {
      label: 'Pinned and On sale comments on your videos',
      amazon: 'Included',
      ladder: 'Included',
    },
    {
      label: 'Amazon Live prep and follow-up',
      amazon: `Up to ${AMAZON_LIVE_SHOWS_PER_MONTH} shows a month`,
      // lib/amazon-live-limit counts only the Amazon plan.
      ladder: 'No monthly limit',
    },
    ...(VIDEO_EDITING_OFF ? [] : [{
      label: 'Clip Factory',
      amazon: `${AMAZON_FIND_MOMENTS_PER_MONTH} Find moments and ${AMAZON_CLIPS_PER_MONTH} clips a month, posted to Instagram and Facebook Reels`,
      ladder: `${SHORTS_MONTHLY_CAP} clips a month, also to TikTok and YouTube Shorts`,
    }]),
    {
      label: 'Deal posts from Deal Radar',
      amazon: `Up to ${n(A.dealsPerMonth)} a month to Pinterest, Facebook, an Instagram card and Story`,
      ladder: P.dealsPerMonth == null ? 'From your monthly generations' : `Up to ${P.dealsPerMonth} a month`,
    },
    // Pro only: the Amazon plan walls these off (AMAZON_LOCKED_PREFIXES in
    // DashboardShellV2 includes /levanta) and has vaSeats: 0.
    {
      label: 'Partner programs: Levanta, PartnerBoost, Wayward, LTK',
      amazon: 'Not included',
      ladder: 'Turn their campaigns into posts with your links',
    },
    {
      label: 'Team seats',
      amazon: 'Not included',
      ladder: `${n(P.vaSeats)}, each with its own permissions`,
    },
    {
      label: 'Messaging brands on Creator Connections',
      // Uncapped on both, and worth a row of its own. The cap below is a
      // different tool, and putting one number beside this line is what made
      // people read a limit into outreach that has none.
      amazon: 'Unlimited',
      ladder: 'Unlimited',
    },
    {
      label: 'Brand pitches drafted for you',
      amazon: `${n(A.collabsPerMonth)} a month`,
      ladder: `${n(P.collabsPerMonth)} a month`,
    },
    {
      label: 'Your face on the designs',
      amazon: `${n(A.maxFaces)} models, ${n(A.photoboothPerMonth)} headshots`,
      ladder: `${n(P.maxFaces)} models, ${n(P.photoboothPerMonth)} headshots`,
    },
    {
      label: 'Amazon research + Deal Radar',
      amazon: 'Unlimited',
      ladder: 'Unlimited',
    },
    {
      label: 'Price',
      amazon: `$${A.price} a month`,
      ladder: `$${P.price} a month`,
    },
  ]
}

/** The two doors, in the words somebody would use about themselves. Shared so
 *  the pricing page and the Amazon sales page ask the same question. */
export interface TrackCard {
  key: 'amazon' | 'ladder'
  eyebrow: string
  title: string
  blurb: string
  /** The one line that settles it for someone who is unsure. */
  tell: string
  price: string
  href: string
}

/** Cheapest SELLABLE plan on the blog track. Derived, never typed: the last
 *  hardcoded number here outlived the plan it named. */
function ladderEntryPrice(): number {
  const prices = SELLABLE_TIERS
    .filter(t => t !== 'amazon')
    .map(t => TIERS[t].price)
    .filter(p => typeof p === 'number' && p > 0)
  return Math.min(...prices)
}

export function trackCards(): TrackCard[] {
  return [
    {
      key: 'amazon',
      // "no YouTube" came off on 2026-10-05 (Seb): the plan now includes one
      // YouTube channel, Co-Pilot and Clip Factory. A channel is still optional.
      eyebrow: 'No website needed · YouTube optional',
      title: 'I post Amazon products',
      blurb: 'Turn any product link into a finished thumbnail or a ready-to-post design with your face on it, upload review videos to your storefront in bulk, cut them into Reels, publish to Facebook, Instagram and Pinterest, and get matched to paid brand deals.',
      tell: 'If you do not have a blog and do not want one, this is your plan.',
      price: `$${TIERS.amazon.price} a month`,
      href: '/amazon-influencer',
    },
    {
      key: 'ladder',
      eyebrow: 'Blog + YouTube engine',
      // NOT "I have a blog". MVP builds the site: the Hostinger flow installs
      // WordPress, and the setup step wires the theme, categories and pages. The
      // old title turned this door away from everybody who has not started yet,
      // which is the group the product is best at serving.
      title: 'I want a site of my own',
      blurb: 'Turn your videos and product links into full written reviews on your own site, with thumbnails, metadata, scripts and social posts, all in your voice. No site yet? MVP builds you one.',
      tell: 'Bring a WordPress site or let MVP set one up for you. Either way, this is your plan.',
      // THE CHEAPEST PLAN SOMEONE CAN ACTUALLY BUY on this track, read from
      // SELLABLE_TIERS. It said "From $49", which is Creator: a frozen tier that
      // existing subscribers keep and nobody new can purchase. The pricing page
      // was quoting a price checkout will not sell.
      price: `$${ladderEntryPrice()} a month`,
      href: '#plans',
    },
  ]
}
