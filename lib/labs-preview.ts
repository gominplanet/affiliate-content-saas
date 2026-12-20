// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Labs features still being tested by the owner, before any Pro user sees them.
//
// ONE SWITCH PER FEATURE, IN ONE PLACE. Each new tool is shown only to admin
// until it has been tried on the live site. Opening one to Pro is a one-word
// change here, and the nav, the pages and the routes all follow it.

import { normalizeTier } from '@/lib/tier'
import { canSeeNav } from '@/lib/feature-access'
import { TRYBE_FREE_LIVE, TRYBE_FREE_TIERS } from '@/lib/trybe-free'
import { VIDEO_EDITING_OFF, videoEditingOpen } from '@/lib/video-editing'

export type PreviewFeature = 'on_sale' | 'amazon_live' | 'comparison' | 'shorts_mode' | 'first_comment' | 'brand_recap' | 'deal_aftercare' | 'post_refresh' | 'facebook_reels' | 'whole_video' | 'sold_campaigns' | 'liftoff_split' | 'earnings' | 'live_followup' | 'video_plan' | 'studio_upload' | 'facebook_setup' | 'group_queue' | 'trybe_outreach' | 'hashtag_trends' | 'drop' | 'video_qr' | 'deals_import' | 'product_scripts' | 'review_edit' | 'creator_look' | 'new_look' | 'trybe_v2' | 'section_nav' | 'trybe_layout' | 'menu_v2' | 'trybe_batch' | 'trybe_top_board' | 'trybe_edit' | 'live_trybe' | 'music_beds' | 'trybe_studio' | 'dead_space' | 'quick_clips' | 'look_kit' | 'intent_edit' | 'trybe_app_send' | 'event_packs' | 'cc_reconnect' | 'sound_effects' | 'set_eyes' | 'picture_rules' | 'long_take' | 'ad_watch' | 'attribution_check' | 'amazon_match' | 'creator_ranking'

/** Who may use each preview feature: 'admin' while testing, 'labs' once open to Pro. */
const OPEN_TO: Record<PreviewFeature, 'admin' | 'labs'> = {
  // MVP Creator Studio (the iPhone app): send a finished video to a TRYBE
  // brand from the phone. Admin only until TRYBE answers whether a creator
  // app may upload submissions (asked 2026-12).
  trybe_app_send: 'admin',
  // The MVP creator ranking on Top creators: members who share their own
  // TRYBE sales see their place among each other (Seb, 2026-12-20; lib/trybe-ranking).
  // Admin only while it is tried on the live site.
  creator_ranking: 'admin',
  // Encore: open to Pro, and in the Create menu since it left Labs.
  on_sale: 'labs',
  // Amazon Live prep: graduated out of Labs to Pro 2026-09, in Amazon Influencer.
  amazon_live: 'labs',
  // Co-Pilot comparison videos: 2 to 4 products in one video. Open to Pro.
  comparison: 'labs',
  // Co-Pilot Short mode: Shorts get Short-shaped metadata (links in Shorts are not clickable).
  shorts_mode: 'labs',
  // Pinned comments (Co-Pilot, Liftoff, older videos): graduated out of Labs
  // to Pro 2026-09. The page is Create > Pinned Comments.
  first_comment: 'labs',
  // Brand recap: one message per Creator Connections brand with every link made
  // for it. Graduated out of Labs to Pro 2026-09, in Collaborate.
  brand_recap: 'labs',
  // Ended deals: deal posts whose sale is over, turned into lasting reviews in
  // place. Graduated out of Labs to Pro 2026-09, in Create beside Deals Hub.
  deal_aftercare: 'labs',
  // Post updates: after 90 days, the creator adds one first-hand line to a review.
  post_refresh: 'labs',
  // Clip Factory clips published as Reels on the creator's Facebook Page.
  facebook_reels: 'labs',
  // Clip Factory: post the whole video (up to 10 minutes) as one vertical clip.
  whole_video: 'labs',
  // Earnings: accept Creator Connections campaigns for products already selling.
  // Back to admin 2026-10-01 with the Earnings page it lives on: its daily
  // switch is on that page, and its product rows come from that sync.
  sold_campaigns: 'admin',
  // Liftoff in two parts: YouTube first (no countries), then Amazon when
  // YouTube is done, started with its own button.
  // All six above opened to Pro 2026-09-30 (Seb: "pro should get it all").
  liftoff_split: 'labs',
  // Amazon Earnings page: back in Labs, admin only, 2026-10-01 (Seb: "put it
  // into labs for now"). The product sync reads 0 rows.
  earnings: 'admin',
  // Amazon Live follow-up: clips and a roundup post from a Live replay.
  // Opened to Pro 2026-10-01 (Seb: "open up to Pro"). Drafts only.
  live_followup: 'labs',
  // Plan this video: a joined Creator Connections campaign turned into a video
  // plan. Admin only while it is tested (Seb, 2026-10-01: "behind labs first").
  video_plan: 'admin',
  // Review editor: a review take and a B-roll take in, a finished video out,
  // worked through in the background. Admin only while it was tested (Seb,
  // 2026-10-30); open to Pro 2026-11-03 (Seb: "open to pro"), with 100 edited
  // videos a month, 25 in the first week, and turns between members.
  review_edit: 'labs',
  // The Creator thumbnail look (lib/visual-presets 'creator'): in the look
  // picker for admin only while it is tested (Seb, 2026-11-02).
  creator_look: 'admin',
  // The Teal Pop look (Seb, 2026-11-03: "I like A"): teal and orange, Sora
  // and Plus Jakarta Sans, the menu, the Dashboard and every page redrawn.
  // Admin only while it was tried on the live site; open to Pro the same day
  // (Seb: "open it to pro"), with the switch back to the old look (lib/look).
  new_look: 'labs',
  // Liftoff uploads through SCOUT in YouTube Studio instead of YouTube's API,
  // so an upload costs nothing from the shared daily quota. Admin only while
  // it is tested (Seb, 2026-10-02: "we need to rely on scout"). Opened to Pro
  // 2026-10-05 after one back catalogue of API comments used the whole day's
  // shared quota by 2 pm (Seb: "get scout running and helping out for all
  // users right away"). Pro members already run SCOUT for the Amazon side.
  studio_upload: 'labs',
  // Meta Hub (Page, niche Groups, SCOUT, Reels, reviews) and the Group-first
  // Facebook post in Social Push, one switch for both. Open to Pro first (Seb,
  // 2026-10-05: "pro first"); the Amazon plan keeps the direct Page post.
  facebook_setup: 'labs',
  // Group Post Queue: Sponsored Products and Amazon videos in a batch, Group
  // first (SCOUT fills the post with the link), then a Page post linking to
  // it. Live for Pro 2026-10-16 (Seb: "the group post queue should go live").
  group_queue: 'labs',
  // TRYBE outreach: SCOUT reads TRYBE's Discover Brands, MVP drafts a first
  // message per brand, the creator approves the Ready to send list, SCOUT sends it slowly.
  // Opened to Pro 2026-10-08, in Find products (Seb: "unlock TRYBE for pro users").
  trybe_outreach: 'labs',
  // THE NEW TRYBE (Seb, 2026-11-06: "I would like to wake up ... and see a
  // different Tribe feature"): the brand page, the TRYBE home and the brand
  // table. Opened to Pro 2026-11-06 (Seb: "open it all to members now.. as
  // we refine things"), after a day as team only.
  trybe_v2: 'labs',
  // TRYBE'S NEW MENU AND FIND BRANDS (Seb, 2026-11-08: "when I click on tribe,
  // I am met with a lot of confusion ... Can we have a better hierarchy of
  // things? ... It should be a lot easier to find brands"). Five jobs in the
  // order a creator works: Home, Find brands, Messages, Videos, Earnings; and
  // Find brands with its filters in one column. Admin while Seb tried it;
  // opened to Pro 2026-11-09 (Seb: "push it live").
  trybe_layout: 'labs',
  // THE LEFT MENU REDRAWN (lib/menu-areas; Seb, 2026-11-08: "still not
  // organized the way I want it to be organized. It's a little bit all over
  // the place"): one job per area, TRYBE right under the Dashboard, and the
  // Dashboard with Needs you first. Admin while Seb tried it; on for every
  // account on every plan 2026-11-09 (Seb: "turn it on for everyone").
  menu_v2: 'labs',
  // SCOUT reading TikTok Creative Center and Instagram's tag counts for the
  // hashtag engine (Seb, 2026-10-16). Admin while it is tested on real pages.
  hashtag_trends: 'admin',
  // Drop: drop finished videos, say once where each goes, press one Launch
  // (Liftoff for YouTube and Amazon, the blog after the video, TRYBE through
  // SCOUT). Opened to Pro 2026-10-18 for the first creator to test it, who was
  // being told to upgrade to the plan he already pays for.
  drop: 'labs',
  // QR codes burned into the YouTube cut, for viewers watching on a
  // television who cannot click a description link (docs/qr-on-youtube-plan).
  // Admin while it is tested: a published video cannot be reburned, so a
  // mistake here is permanent in somebody else's work.
  video_qr: 'admin',
  // Deals Hub file import: the member's own Deals Hub list, read in their
  // browser and never uploaded, posted to social as each deal starts (Seb,
  // 2026-10-19). Opened to Pro the same day, after Seb's 494 MB Black Friday
  // file read (Seb: "make sure that the Deals Hub works for users").
  deals_import: 'labs',
  // Video Scripts: any product (a TikTok Shop or Amazon link, a page, a
  // screenshot or a name) in, five short scripts out, written by the same
  // script agent as TRYBE's Brand scripts (Alejandro, via Seb 2026-11-06).
  // Opened to Pro the same day (Seb: "open video script to members"), in
  // Make videos.
  product_scripts: 'labs',
  // SECTIONS ON THE LEFT, PAGES INSIDE (Seb, 2026-11-08: "Could this be just
  // the ones that you see on the left? ... if I click on find products, it
  // would bring me to a page where inside that page, I would have the
  // different sub pages ... Tribe should be its own kind of main menu"). The
  // menu shows only the main areas; each opens a page with its tools, and
  // every page of an area wears a strip of its sister pages. Admin first;
  // on for every account on every plan 2026-11-08 (Seb: "turn it on for
  // everyone"), so the shell reads it with previewOpenToPro.
  section_nav: 'labs',
  // BATCH SCRIPTS FOR A BRAND CHALLENGE (Seb, 2026-11-14: "we need to add a
  // functionality into trybe scriptwriting so people can do batches of
  // scripts"): a campaign set up once, 50 to 300 story-time scripts written
  // in rounds, checked against the brief's rules, tracked to accepted, and a
  // PDF to shoot from (lib/trybe-batch). Open to Pro 2026-11-16 with the new
  // Brand scripts page (Seb: "make it available for everyone").
  trybe_batch: 'labs',
  // THE TOP 100 BOARD (Seb, 2026-11-16, after TrybeDaily's Top brands: "MVP
  // should be really the place where people go"; of four layouts, "a little
  // mix of everything"): who is winning TRYBE's Top 100 and who is worth
  // contacting, from the Top 100 MVP saves every day (lib/trybe-topboard).
  // A page of its own under Find brands. Admin first; open to Pro the same
  // day, with each video kept day by day (Seb: "open it all to pro yes").
  trybe_top_board: 'labs',
  // FILM AND EDIT INSIDE A TRYBE BATCH (Seb, 2026-11-16: "users shoot and
  // then come back and could potentially edit all of their vertical trybe
  // videos inside of mvp before being able to submit them"): takes dropped in
  // a batch, each matched to its script, cut with it and checked against the
  // brief (lib/trybe-edit). Admin first. The TRYBE ads' own allowance (200 a
  // month) is on for everyone already.
  trybe_edit: 'admin',
  // AN AMAZON LIVE FROM YOUR TRYBE SAMPLES (Seb, 2026-11-18: "let's prepare
  // an Amazon Live with Tribe products that exist on Amazon"): Live Prep finds
  // which samples you received are on Amazon and lines them up (lib/live-trybe).
  // Admin first.
  live_trybe: 'admin',
  // MUSIC BEDS (Seb, 2026-11-26: "tick a few boxes in terms of mood and tempo
  // and style, and then be able to preview it and accept"): Stable Audio 3 on
  // fal, checked for voices (lib/music-bed). Admin first, then the Video Builder.
  music_beds: 'admin',
  // THE EDIT STUDIO (Seb, 2026-11-26: "this whole entire build is for users
  // who submit content to brands through trybe"): the brand's rules read from
  // every source, vertical uploads edited as TRYBE ads with the options the
  // creator ticks, each checked against the rules, and sent in one press
  // (components/labs/TrybeStudio). Admin first.
  trybe_studio: 'admin',
  // DEAD SPACE (Seb, 2026-11-29): a talking head in, every mistake, retake
  // and pause out, the last proper take of each line kept (components/dead-space). Admin first.
  dead_space: 'admin',
  // QUICK HOOKS AND CTAS (Seb, 2026-11-30: "Where can we save some money so we
  // can add more volume for users?"): a Video Builder set ticked for it edits
  // its hooks and CTAs from their words alone, kept as said with the dead air
  // out, and keeps MVP's AI plan for the bodies (lib/studio-clips quickPlanFor).
  // Admin first, to compare on real takes.
  quick_clips: 'admin',
  // THE LOOK KIT (Seb, 2026-12-01: "Have that as an option or user option"):
  // the look picker in the Video Builder (Auto, Clean, Story, Bold, My own,
  // Classic) and a saved default, drawn by Chromium on the video server
  // (ingest-service kit-render). Admin first, so Seb sees real videos made
  // with it before members do. OPEN since 2026-12-08 (Seb: "Open the
  // overlays to Pro and Plus"): Pro here, and TRYBE MVP Plus too, through
  // lib/trybe-plan lookKitOpen, which is what the Video Builder asks.
  look_kit: 'labs',
  // EDITING WITH INTENT, step 1 (lib/intent-run; Seb, 2026-12-03): titles that follow what is said, one AI call per video.
  // Open with the look kit since 2026-12-08, the overlays with it.
  intent_edit: 'labs',
  // EVENT PACKS (lib/event-packs; Seb, 2026-12-09: "build a holiday pack the best way you know how. Then ...
  // a sales pack ... Then ... Valentine's Day ... And then ... the biggest events of the year"): snow, lights,
  // hearts, fireworks, a sale's badge and code, put on a Video Builder video that talks about the event in its
  // weeks, or about a sale. Admin first; OPEN since 2026-12-10 (Seb, after the preview reel: "Open the
  // [packs] to Pro and Plus"): wherever the look kit is, Pro and TRYBE MVP Plus (lib/event-packs packsOpen).
  event_packs: 'labs',
  // RECONNECT WITH BRANDS (lib/reconnect; Seb, 2026-12-10: "send a mass message to all of the brands they've ever
  // communicated with, or even better, all of the brands that are on their active accepted campaigns"): one
  // message per Creator Connections brand, sent by SCOUT across a window the member picks (11 PM for 6 hours by
  // default), at most 1,000 a day. Admin first; OPEN to Pro since 2026-12-11, the day SCOUT 1.69.0 went live in the
  // Chrome Web Store (Seb: "we can unlock it for all pro subscribers").
  cc_reconnect: 'labs',
  // SOUND EFFECTS (lib/sfx; Seb, 2026-12-10: "add sound effects that make sense to the clip ... if the user wants
  // it"): a library of 24 sounds made once, placed on a Video Builder video's cuts, titles, zooms and call to
  // action, mixed under the voice. None unless the set's look asks. Admin first.
  // OPEN since 2026-12-15 (Seb: "yes open to pro and free user"): everyone the Video Builder is open to, Pro and
  // TRYBE MVP Plus (lib/trybe-plan builderFeatureOpen); TRYBE MVP Free has no Video Builder.
  sound_effects: 'labs',
  // MVP'S EYES (lib/set-eyes; Seb, 2026-12-10, "Go ahead and build step 1"): every clip of a Video Builder set
  // looked at one picture a second, the B-roll once for the set, the voice levelled. Admin first.
  // OPEN since 2026-12-15 (Seb: "yes open to pro and free user"): everyone the Video Builder is open to, Pro and
  // TRYBE MVP Plus (lib/trybe-plan builderFeatureOpen); TRYBE MVP Free has no Video Builder.
  set_eyes: 'labs',
  // THE BRIEF'S PICTURE RULES (lib/picture-rules; Seb, 2026-12-12: "go ahead and build"): a finished Video Builder
  // video looked at one picture a second for what its brief says must be shown (and by when), must never be shown,
  // and how long the product waits, said on its card. Nothing is blocked. Admin first.
  // OPEN since 2026-12-15 (Seb: "yes open to pro and free user"): everyone the Video Builder is open to, Pro and
  // TRYBE MVP Plus (lib/trybe-plan builderFeatureOpen); TRYBE MVP Free has no Video Builder.
  picture_rules: 'labs',
  // ONE LONG TAKE AS ONE VIDEO (lib/review-edit LINE_PACE; Seb, 2026-12-12: "yes go ahead and build it"): the hook,
  // body and CTA cut from one long take are edited as one video, the best try of each line kept whole, cuts only
  // between lines with a punch-in, and B-roll under whole lines over about half the video. Admin first.
  // OPEN since 2026-12-15 (Seb: "yes open to pro and free user"): everyone the Video Builder is open to, Pro and
  // TRYBE MVP Plus (lib/trybe-plan builderFeatureOpen); TRYBE MVP Free has no Video Builder.
  long_take: 'labs',
  // AD WATCH (lib/ad-watch; Seb, 2026-12-14, from the audit of Gomin Planet's Meta ads: "scout can do it on behalf
  // of every user one by one slowly"): every Meta ad that runs one of the member's TRYBE videos, read by SCOUT from
  // Meta's public Ad Library in their own browser when they press Scan, each brand at most once a day. With the
  // Paid link check. Open to Pro, TRYBE MVP Free and TRYBE MVP Plus on 2026-12-15 (Seb: "open all latest features
  // to free mvp trybe users and pro"; TRYBE_FREE_ALSO).
  ad_watch: 'labs',
  // ATTRIBUTION CHECK (lib/attribution-check; Seb, 2026-12-15: "ask every brand how it counts a member's sales"): MVP
  // drafts the question for each brand (Trybe attribution or platform attribution, which window), the member sends it,
  // MVP keeps the answer, follows up, flags what is wrong and pools the facts across members. Open to Pro, TRYBE MVP
  // Free and TRYBE MVP Plus on 2026-12-15, as Sales tracking (the AI read of a brand's reply: Pro and Plus).
  attribution_check: 'labs',
  // MATCH MY AMAZON (lib/amazon-trybe-match; Seb, 2026-12-18: "Build the match my Amazon page and see what it does"):
  // every TRYBE brand in the creator's own Amazon videos, sure, likely or maybe, with how MVP knows. Admin first,
  // while loading Amazon videos was on Earnings only (team only). OPEN since 2026-12-19 (Seb: "once it's done,
  // open it up to all users"): Pro, TRYBE MVP Plus and TRYBE MVP Free (TRYBE_FREE_ALSO), with the video load on
  // the page itself (lib/amazon-video-load). No AI: the match and the Amazon request are the member's own words.
  amazon_match: 'labs',
  // ONE-CLICK BLOG THEMES left Labs on 2026-12-07 (Seb: "launch it public"):
  // the Themes picker in Blog design is for every member (lib/blog-looks).
}

/** Every preview feature. A check can then ask which are still admin only
 *  instead of naming one, which goes stale the moment that one graduates. */
export const PREVIEW_FEATURES = Object.keys(OPEN_TO) as PreviewFeature[]

/** Pro features the AMAZON plan has too (Seb, 2026-10-05: "add all six",
 *  for current and new Amazon members): pinned comments, On sale comments,
 *  Amazon Live and its follow-up, uploads through SCOUT in Studio, and Clip
 *  Factory's Reels to Facebook. Only features already open to Pro; one still
 *  'admin' stays admin. The Amazon plan's own allowances are in lib/amazon-plan. */
const ALSO_AMAZON: ReadonlySet<PreviewFeature> = new Set<PreviewFeature>([
  'first_comment', 'on_sale', 'amazon_live', 'live_followup', 'studio_upload',
  'facebook_reels', 'whole_video', 'liftoff_split', 'comparison', 'shorts_mode',
])

/** THE VIDEO EDITING FEATURES (lib/video-editing): the tools a creator
 *  uploads clips to for MVP to edit (Seb, 2026-12-16: "What I want to take
 *  out is people uploading clips for video editing. So video editing only
 *  will be taken out"): the Review Editor, Dead Space and the Video Builder
 *  with its extras. While that switch is off each is closed to everyone,
 *  whatever OPEN_TO says; OPEN_TO keeps who had it, so the switch going back
 *  on restores them as they were. Clip Factory (whole_video), Live
 *  follow-up's clips, the QR burned into a video (video_qr), CTA burning and
 *  posting are not this, so not here (Seb: "CTA burning, clip factory and all
 *  that, that's okay. We can keep all of that"). */
export const EDITING_FEATURES: ReadonlySet<PreviewFeature> = new Set<PreviewFeature>([
  'review_edit', 'dead_space', 'trybe_edit', 'trybe_studio', 'music_beds', 'quick_clips', 'look_kit', 'intent_edit',
  'event_packs', 'sound_effects', 'set_eyes', 'picture_rules', 'long_take',
])

/** Who the plan gives the feature to, before the video editing switch. */
function openByPlan(feature: PreviewFeature, rawTier: unknown): boolean {
  const tier = normalizeTier(rawTier)
  if (OPEN_TO[feature] === 'admin') return tier === 'admin'
  return canSeeNav('labs', tier) || (tier === 'amazon' && ALSO_AMAZON.has(feature))
}

export function canUsePreview(feature: PreviewFeature, rawTier: unknown): boolean {
  if (EDITING_FEATURES.has(feature) && !videoEditingOpen(rawTier)) return false
  return openByPlan(feature, rawTier)
}

/** Whether the plan had this feature, video editing switch or not: who may
 *  still watch, download and send the videos it already made. */
export function hadPreview(feature: PreviewFeature, rawTier: unknown): boolean {
  return openByPlan(feature, rawTier)
}

/** TRYBE features open to TRYBE MVP Free and TRYBE MVP Plus as well as Pro
 *  (Seb, 2026-12-15: "open all latest features to free mvp trybe users and
 *  pro"): Ad Watch with the Paid link check, and Sales tracking; Match my
 *  Amazon since 2026-12-19 ("open it up to all users"). Only a feature open
 *  to Pro; one still 'admin' stays admin. */
const TRYBE_FREE_ALSO: ReadonlySet<PreviewFeature> = new Set<PreviewFeature>(['ad_watch', 'attribution_check', 'amazon_match'])

/** Pro, or a TRYBE MVP Free or Plus account where the feature is open to it.
 *  Used on the page and on the server alike. */
export function canUseTrybePreview(feature: PreviewFeature, rawTier: unknown): boolean {
  if (canUsePreview(feature, rawTier)) return true
  if (OPEN_TO[feature] !== 'labs' || !TRYBE_FREE_ALSO.has(feature)) return false
  return trybeAccess(rawTier) === 'free'
}

/** Is this feature open to the Amazon plan as well as Pro. */
export function previewOpenToAmazon(feature: PreviewFeature): boolean {
  return previewOpenToPro(feature) && ALSO_AMAZON.has(feature)
}

export function previewOpenToPro(feature: PreviewFeature): boolean {
  if (VIDEO_EDITING_OFF && EDITING_FEATURES.has(feature)) return false
  return OPEN_TO[feature] === 'labs'
}

// ── TRYBE ON THE AMAZON PLAN (Seb, 2026-10-14: "build the amazon plan
// preview") ─────────────────────────────────────────────────────────────────
// Pro gets all of TRYBE. The Amazon plan gets Find brands to browse: the
// Amazon match, filters, priorities, stars and pass. Nothing that calls AI
// (messages, scripts, briefs, replies, fit checks) and nothing SCOUT sends or
// writes to the shared copy of TRYBE. Enforced on the server by action.

export type TrybeAccess = 'full' | 'preview' | 'free' | 'paid' | 'none'

/** `adminPreview`: an admin viewing as Free sees TRYBE MVP Free before it is
 *  live (the page only; the server reads the real plan). `trybePlan`: the
 *  account's TRYBE MVP Plus plan (lib/trybe-plan), read on the server. */
export function trybeAccess(rawTier: unknown, opts: { adminPreview?: boolean; trybePlan?: 'month' | 'year' | null } = {}): TrybeAccess {
  if (canUsePreview('trybe_outreach', rawTier)) return 'full'
  const t = normalizeTier(rawTier)
  if (t === 'amazon') return 'preview'
  // TRYBE MVP Plus (lib/trybe-plan): TRYBE MVP Free and more, on an account whose
  // tier stays a free one.
  if (TRYBE_FREE_TIERS.includes(t) && opts.trybePlan) return 'paid'
  // TRYBE MVP FREE (lib/trybe-free): an account with no paid plan, and the
  // legacy Creator and Studio plans.
  if (TRYBE_FREE_TIERS.includes(t) && (TRYBE_FREE_LIVE || opts.adminPreview)) return 'free'
  return 'none'
}

/** The server actions the Amazon plan's preview may call (POST); the GET
 *  that loads the page is allowed too. Everything else is Pro. */
export const TRYBE_PREVIEW_ACTIONS: ReadonlySet<string> = new Set(['browse', 'star', 'pass', 'unskip', 'priorities'])
