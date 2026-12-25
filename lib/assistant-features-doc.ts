/**
 * Master feature reference for the in-app AI assistant.
 *
 * Single source of truth for "how to do X in MVP" answers. Injected
 * verbatim into the chat assistant's system prompt so when a user
 * asks "how do I generate a thumbnail?" or "what's the difference
 * between Creator and Studio?", the answer comes from THIS file,
 * not from generic Claude knowledge.
 *
 * Maintenance rule: when a feature changes, update this file in the
 * SAME commit. One source of truth = one place to edit. Lives in
 * lib/ rather than docs/ so the TypeScript bundler picks it up and
 * the assistant route imports it like any other module — zero
 * runtime overhead and zero fs reads.
 *
 * Style guidelines for this doc:
 * - User-level only. Never describe internal architecture (RPCs,
 *   models, file paths). The assistant's confidentiality rules
 *   still apply on top of this content.
 * - Action-oriented. Lead with what the user clicks/types/picks.
 * - Include the URL or sidebar entry for every feature so the
 *   assistant can say "go to /co-pilot" or "click Your setup →
 *   Connections → Blog in the sidebar".
 * - Mention tier gates when they matter — saves a follow-up "but
 *   I'm on Creator and don't see it" exchange.
 */

import { APP_SEARCH_INDEX } from './app-search-index'
import { VIDEO_EDITING_OFF } from './video-editing'
import { TIERS, SELLABLE_TIERS, type Tier } from './tier'
import { SHORTS_MONTHLY_CAP, X_MONTHLY_CAP } from './usage-cap'
import { NEWSLETTER_FOR_MEMBERS } from './feature-flags'
import {
  AMAZON_COPILOT_RUNS_PER_MONTH, AMAZON_LIVE_SHOWS_PER_MONTH,
  AMAZON_FIND_MOMENTS_PER_MONTH, AMAZON_CLIPS_PER_MONTH, AMAZON_YOUTUBE_CHANNELS,
} from './amazon-plan'
import { MAX_ITEMS as BULK_UPLOAD_MAX_VIDEOS } from './launch-batch'
import { FREE_WEEK_SENTENCE, SUPPORT_EMAIL, LEGACY_REFUND_DAYS } from './guarantee'
import { INTRO_DAYS } from './intro-allowance'
import { PRO_SCRIPTS_MONTHLY, SCRIPTS_PER_SET } from './trybe-free'
import { PRICES_BEFORE, NEW_MEMBER_PRICES, priceRiseAhead, PRO_99_LIVE, PRICE_CHANGE_DAY } from './price-schedule'

// The member newsletter is retired (lib/feature-flags NEWSLETTER_FOR_MEMBERS),
// so the assistant is told that instead of how to use it, and never offers it.
// The full section is kept for the day the switch goes back on.
const NEWSLETTER_RETIRED_GUIDE = `## NEWSLETTER (RETIRED)

The Newsletter tool has been retired and is not part of any plan. If a user
asks about it, say plainly that it has been retired. Never suggest it, link to
/newsletter, or quote a subscriber or send limit.`

const NEWSLETTER_GUIDE = `## NEWSLETTER

URL: /newsletter · Sidebar: Blog → Newsletter

A built-in email list. Subscribers opt in via forms on the user's blog.

### Subscriber management
URL: /newsletter — view, tag, export, delete subscribers.
Tags are user-defined free-text labels (e.g. "paying", "lead", "archived")
used for segmenting later.

### Composing + sending
URL: /newsletter/compose — pick a recent blog post, customize the email,
hit Send. The newsletter pulls the post's title + hero image + intro and
formats them for email.

### Pro features
- **Segmented sends** — narrow by source / signup date range / tags.
  Live preview shows "Matches 47 of 312 active subscribers" before
  sending.
- **A/B subject lines** — two subjects, split-test, winner sends to the
  rest. Pro-only.
- **Scheduling** — schedule a broadcast for a future time. Pro.

### Tier caps for newsletter (current)
- Trial: locked (FeatureLockedCard shown)
- Pro: ${proNewsletter()}

### Legacy Creator grandfathering
NOT A PLAN ON SALE. Creator and Studio are frozen: checkout refuses both
and no screen offers them. Never suggest either as an upgrade; the only
plan anyone can buy is Pro. This section exists
so that if an EXISTING Creator subscriber asks why their numbers differ,
the answer is right rather than absent.
Creator users who were paying when the cap was lowered (2026-06-04)
keep the OLD numbers: 1,000 subs + 4 sends/month. A grandfather banner
on /newsletter and /billing explains this. Cancel + re-subscribe = new
caps apply.`

const FEATURE_GUIDE = `
# MVP AFFILIATE — FEATURE GUIDE (for assistant grounding)

Use this guide to answer user questions about how to use the app. Every fact
below is correct as of the last edit. If a user asks something this guide
doesn't cover, say so plainly and suggest the closest workflow that IS in here
rather than inventing a feature.

---

## NAVIGATION OVERVIEW

The left sidebar starts with Dashboard, then TRYBE, then groups tools by job,
one job per area (since 2026-11-09): Find products, Make videos, Post videos,
Social, Blog, Brand deals, Your setup, Help. Each area opens a page listing its
tools, and every tool's page has a strip of its sister tools at the top. Some
items open a page with tabs along the top; a sidebar direction written as
"Section → Item → Tab" means click the item, then the tab. A topbar "Search
MVP" box jumps straight to any tool by name.

On TRYBE MVP Free and TRYBE MVP Plus (since 2026-12-19) there is no left
sidebar: the app is TRYBE. A top bar holds the plan, what is left this month
and today, the bell, a "Find a TRYBE page" search, the account menu
(Plan and billing, SCOUT, the page's tour, Help and support, dark
mode, Sign out) and one button up to the next plan: TRYBE MVP Plus ($39 a
month, 3 days free) for a Free member, MVP Affiliate Pro for a Plus member.
Each lists what that plan adds. TRYBE MVP Plus has every TRYBE page, Star
brands and What changed included; on Free those two show a lock that opens
the Plus panel. Directions for those members go through TRYBE's own menu,
never the sidebar.

What sits under each area (renamed tools and areas show their old name once,
since members may still use it):
- TRYBE: its own page, right under the Dashboard. Its menu shows every page
  at once by title, under six headings: Home (Today, Brand invites,
  Deadlines, This week, What changed), Find brands, What's working, Messages
  (Inbox, Ready to send, Sent requests), Videos (Script writer, Upload
  videos, Submissions) and Earnings (Earnings, Earnings by brand, Ad Watch,
  Sales tracking, Retainers). Press a title to open its page; resting the
  pointer on it says what the page is for. Find brands holds Find brands, Star
  brands and Match my TikTok: the member types their TikTok handle, SCOUT
  reads their public TikTok videos in its own minimized window (it asks Chrome
  once to read tiktok.com), and MVP lists the TRYBE brands they already
  filmed, each marked Sure (a TikTok Shop product tag or an @tag of the
  brand's account) or Likely (the brand or its product named in the caption),
  with the videos and how MVP knows. A brand name that is an everyday word is
  only a possible match. Find brands then shows a "Filmed on TikTok" chip and
  has a "You filmed on TikTok" quick list. An optional daily check reads new
  videos once a day. Reading only: SCOUT never posts, likes or follows, and if
  TikTok shows a puzzle SCOUT stops and says so. Each match has Request
  partnership, Write scripts and a Download button per video (SCOUT 1.60.0 or
  newer) that saves the video to the computer's Downloads folder, ready to
  upload to TRYBE. SCOUT saves through Chrome's own downloads first, and a
  failed download says which way failed and why. In Messages, when a brand's
  messages hold links (Google Docs, Slides, Sheets, Drive files, Canva decks,
  pages), Read them for me reads what it can and writes a short TLDR (in
  short, say or show, avoid), and Brand scripts for that brand follow it. A
  Canva deck gives MVP only its title, so the creator can download it from
  Canva as a PDF and add it there. Booking pages and invites are not read.
  Find brands also holds Match my Amazon: Load my Amazon videos has SCOUT
  read the member's Amazon video list and the products in each video from
  their own Amazon account in their Chrome (MVP's server reads no Amazon
  page), and MVP lists the TRYBE brands among those products, each Sure,
  Likely or Maybe with how MVP knows (Creator Connections, the brand Amazon
  lists the product under, or the product's name), and what TRYBE shows of
  the brand: creators, how it pays, payouts, Meta ads. Request partnership
  there can send the member's own "we already made videos of your products
  on Amazon" message with up to 3 of their public Amazon videos linked, the
  most watched first. No AI and no amounts. Match my TikTok and Match my
  Amazon are open on Pro, TRYBE MVP Plus and TRYBE MVP Free.
  What's working (its own menu job) reads TRYBE's Top 100 through SCOUT and
  shows how those videos open with examples to watch, how long they run by
  category, the top creators behind them (their brands, videos and the sales
  range TRYBE itself shows, never an MVP estimate), the ads TRYBE brands have
  run longest on Meta, and the hook library. Pro and TRYBE MVP Plus see the
  whole tab; TRYBE MVP Free sees the top creators and Why the Top 100 wins.
  Top creators also has a row of its own under What's working, open on every
  plan, and the search box finds both by name.
- Find products: Product research (tabs: Catalog search, Amazon research),
  Deal Radar, CC campaigns (tabs: All CC campaigns, Joined, Saved, Best
  paying), Partner programs (tabs: Levanta, PartnerBoost and Walmart,
  Wayward, LTK), Idea lists.
- Make videos: Video Scripts, Scriptwriter, Thumbnails (formerly Thumbnail
  Generator), Clip Factory, Amazon Live (tabs: Prep, Follow-up), Video Kits
  (Pro). The Review Editor is closed while video editing is off.
- Post videos: Drop, Bulk Amazon upload (formerly Liftoff), YouTube Co-Pilot,
  YouTube comments (tabs: Pinned comments, On sale comments, formerly Encore).
  These were under Make videos and Share until 2026-11-09.
- Social (formerly Share): Social Push, Social designs (formerly Social
  Influencer), Social Launch Kit, Instagram Auto-DM, Meta Hub, Group Post
  Queue, Link in Bio, Passport links.
- Blog: Blog posts (formerly Blog Post Generator), Deals Hub (moved here from
  Share on 2026-11-09: it writes blog posts), Comparisons and guides (tabs:
  Comparisons, Buying guides), Articles, Ended deals, SEO and indexing, Ads,
  Blog design (formerly Customize Blog).
- Brand deals (formerly Work with brands): Brand pitches (formerly Brand
  Deals), Brand inbox (tabs: Inquiries, History, formerly Brand Hub, and
  Recap).
- Your setup: Connections (tabs: Blog, formerly WordPress, YouTube, Socials,
  Other tools), Brand and voice (tabs: Brand profile, Writing voice, formerly
  Voice Training), Face models, Team (formerly Virtual Assistant), Plan and
  usage (tabs: Plan and billing, Usage).
- Help: Ask MVP (formerly MVP Help Desk), Tutorials and support (tabs:
  Tutorials, Contact support, Community).

Members on the legacy Amazon plan (no longer sold) do not see Pro-only tools
as locked rows in each section; those are listed once in a "More with Pro"
section at the bottom of the sidebar. Which items a user sees depends on their
plan.

For the exact, always-current list of every page and its route, see the
"WHERE EVERYTHING LIVES" section at the very END of this guide. When a user
asks "where is X" or "how do I get to Y", answer from that list — it's kept
in sync with the real navigation automatically.

URLs cited below are exact (e.g. /setup, /brand, /co-pilot).

---

## ONBOARDING — BLOG SET UP

URL: /setup · Sidebar: Your setup → Connections → Blog tab (formerly Blog Set Up)

The first thing a new user does. Two paths picked from a mode picker:

### Path A: "I already have a WordPress blog"
Three steps: download the MVP Affiliate plugin → upload it in wp-admin →
click Connect WordPress with the site URL. The plugin handles the bridge so
the user never pastes a password or types an Application Password manually.

### Path B: "Build me a new review site from scratch" (4 steps)
1. **Get hosting + a domain** — sign up for Hostinger (Premium plan, $2.99/mo
   on multi-year). User gets a free domain for year one. They must save the
   Hostinger account password AND domain name in their password manager
   before closing the tab.
2. **Install WordPress** — open hPanel (hpanel.hostinger.com), Websites →
   their domain → Auto Installer → WordPress. Set a strong admin password
   and save it.
3. **Connect to MVP** — download the MVP Affiliate plugin zip, upload to
   wp-admin → Plugins → Add New → Upload, activate. A new "MVP Affiliate"
   menu appears. Click "Install & activate MVP Affiliate theme", then
   "Generate Connection Token". Copy the long string.
4. **Launch** — paste the Connection Token + pick a brand color, hit Launch.
   The app auto-installs the theme, builds the homepage + About + Privacy
   pages, and wires the sidebar/footer.

### After setup
The /setup page shows a Manager view for returning users:
- Connected WordPress sites list (Pro: up to ${TIERS.pro.sites})
- Run doctor link (diagnoses security plugins / CDNs blocking posts)
- Brand customizations shortcut → /brand

### Multi-site (Pro only)
Returning Pro users see an "+ Add another site" button. Two ways to add a
site: paste a Connection Token (if they installed our plugin on the new
site) OR paste an Application Password generated in wp-admin → Users →
Profile → Application Passwords.

---

## BRAND PROFILE

URL: /brand · Sidebar: Your setup → Brand and voice → Brand profile tab

Everything that makes content feel like the user's brand:

- **Brand Identity** — name, tagline, website URL, author name
- **Visuals** — logo, header banner, headshot (about-you photo)
- **Affiliate Niches** — pick the product categories you cover (drives
  Research + Outline agents when drafting reviews)
- **Affiliate Link Routing** ⭐️ — Geniuslink API Key + Secret (smart
  geo-routing for Amazon URLs) and Amazon Associates tracking tag fallback.
  Used to be in /setup → Integrations; moved here 2026-06-05 since it's
  the "how do my affiliate links work" answer.
- **Brand Outreach Contact** — how brands should reach the user (email
  vs website form). Drives the "Let's Work Together" line in YouTube
  descriptions and collab emails.
- **Social Links** — YouTube, Instagram, TikTok, Twitter/X, Pinterest,
  Facebook, Threads, Amazon Storefront, Linktree
- **Facebook Groups** — Groups the user admins. Their Group posts carry the
  affiliate link (SCOUT fills them in, the user presses Post); see "How MVP
  posts to Facebook" under CONNECT SOCIALS
- **Brand Tone** — Professional, Conversational, Bold, etc. (multi-select)
- **Brand Colors** — primary + secondary (pushed to WordPress theme)
- **Typography** — curated font themes (Editorial, Modern, Classic)
- **Product Sample Shipping** — name/address/phone for collab samples
  (private, only used in generated collab emails)

Save button at top AND bottom. Hitting Save also pushes brand styling
to WordPress automatically via /api/wordpress/sync-brand.

---

## YOUTUBE CO-PILOT

URL: /co-pilot · Sidebar: Post videos → YouTube Co-Pilot

The flagship feature. Workflow:

1. **In YouTube Studio**: save an unlisted draft of a review video. Put a
   10-character Amazon ASIN in the title (e.g. "Best Vacuum Review — B08TT4YHG1").
2. **In MVP**: /co-pilot shows a list of all the user's draft + scheduled
   YouTube videos. Click "Generate" on one.
3. The Co-Pilot generates: SEO-optimized YouTube title, full YouTube
   description (with affiliate links wired through Geniuslink or their
   Amazon tag), tags, hashtags, a baked thumbnail (with their face if
   they've trained one), and a full blog review on their WordPress site
   that links back to the video.
4. User reviews, edits if needed, clicks "Push to YouTube" — title +
   description + tags + thumbnail go live on the video.

### On the legacy Amazon plan (existing members only)
Included: ${AMAZON_YOUTUBE_CHANNELS} YouTube channel and ${AMAZON_COPILOT_RUNS_PER_MONTH} Co-Pilot
runs a month (titles, descriptions and tags). The Amazon plan has no blog, so
no blog review is written from the video. Connecting a channel is optional.

### Thumbnail variants
The user can pick 1-10 variants per generation. Each variant burns one
unit from their Generations cap (see TIERS below).

### Face Training
Upload 5-20 selfies → MVP trains a LoRA → next thumbnails put the user's
real face on them. Done in Your setup → Face models (/photobooth; the old
/face-training link opens the same page). Up to ${TIERS.pro.maxFaces} faces on Pro (${TIERS.amazon.maxFaces} on the legacy Amazon plan).

### Naming requirement
Without an ASIN in the video title or filename, the agent can't identify
the product, so generation fails. Always 10 chars, alphanumeric,
uppercase (Amazon's format). Tell users: "Vacuum — B08TT4YHG1".

---

## BLOG GENERATION TYPES

All blog posts publish to the user's WordPress site automatically.

### Regular Review
Generated from /co-pilot when the user clicks "Generate". Grounded in the
video transcript. ~2000-word long-form with verdict box, pros/cons,
FAQ, in-body product images, affiliate buttons.

### Comparison Posts (Pro)
URL: /comparison · Sidebar: Blog → Comparisons and guides → Comparisons tab
Pick 2-5 ASINs → MVP researches each, ranks them, writes a comparison
post with a verdict box, sortable spec table, pros/cons per product, and
"best for X" recommendations.

### Buying Guides
URL: /buying-guides · Sidebar: Blog → Comparisons and guides → Buying guides tab
Generate a topic-based guide ("Best Wireless Vacuums for Pet Hair").
Pro can use this — minimal but visible buying-guide template.

### Deal Posts
URL: /deals · Sidebar: Blog → Deals Hub
For TIME-SENSITIVE Amazon deals with a price drop or discount code.
Paste any Amazon URL, Geniuslink, amzn.to short link, or bare ASIN.
The agent writes a deal post with a baked thumbnail, end-date countdown
banner, and the user's promo code wired into every CTA. AMAZON ONLY —
non-Amazon links won't work. Users browse live deals at
affiliate-program.amazon.com/deals-hub.

### Rebuild from Video (Pro)
On /seo, the user can pick a published post and click "Rebuild from
video" to regenerate the entire article with the latest brand voice +
layout. Keeps the URL, replaces everything else.

---

${NEWSLETTER_FOR_MEMBERS ? NEWSLETTER_GUIDE : NEWSLETTER_RETIRED_GUIDE}

---

## CREATOR CAMPAIGNS (CC CAMPAIGNS)

URL: /cc-campaigns · Sidebar: Find products → CC campaigns (also linked
from the Amazon research launchpad). The older /campaigns queue still works but the main
surface is now /cc-campaigns (see the CC CAMPAIGNS BROWSER section below for
the richer, decision-data version).

For Amazon Creator Connections — campaigns the user can promote for
commission. Two paths:

### Search the catalog
The /campaigns page has a search bar over the master catalog (Amazon
Creator Connections export imported by admin weekly). Filter by min
commission, days left, budget. Hit "Queue" to add to the user's campaign
list.

### Queue → Research → Generate
Queued campaigns appear in the user's list. Click "Generate" → MVP
reads the current price and title from Amazon's Creators API and Keepa
(MVP's server never reads Amazon's pages), researches the product, writes
a full blog review, publishes to WordPress. ~3-4 min per campaign.

### Limits
- Max 100 queued at once (per Vercel function limits + post quality)
- Burns one unit from the Generations cap per generated review
- Stuck campaigns (10+ min in researching/generating) auto-fail via
  a cron worker so the user can retry

### Which plan
Finding, browsing and generating from campaigns are all in Pro. Members on the
legacy Amazon plan can find and browse campaigns but have no blog, so they
cannot generate a blog review from one. Amazon Creator Connections itself
requires Amazon Influencer status, which has its own qualifications.

---

## BRAND PITCHES (formerly Brand Deals)

URL: /collaborations · Sidebar: Brand deals → Brand pitches

Generates personalized brand-outreach pitch emails. Fill in the brand
name + product URL + the user's Brand Profile feeds the rest (their
audience, niches, contact preference, sample shipping address).

The user can plug in WhatsApp, Lark, and WeChat handles on Brand Profile
to give brands multiple ways to reach them — these get inserted into
generated emails.

The user has expertise in brand outreach — encode their proven method
into generated emails when possible.

---

## WRITING VOICE (formerly Voice Training)

URL: /learn · Sidebar: Your setup → Brand and voice → Writing voice tab

The single editing surface for the user's writing voice:

- **About You** — short bio in their own words (used as a voice sample)
- **Writing Style** — descriptive paragraph or sample post
- **Target Reader** — who they write for (drives tone + complexity)
- **Words to Avoid** — banned words/phrases (MVP enforces on every
  generation)

The LEARN voice profile is ALWAYS applied to every content generation —
no path skips it. Even partially-filled profiles are honored.

---

## CONNECT SOCIALS

URL: /connect-socials · Sidebar: Your setup → Connections → Socials tab
(YouTube also has its own tab: Your setup → Connections → YouTube, /connect-youtube)

Where users connect YouTube + every social platform they publish to.

### YouTube
Required for YouTube Co-Pilot. Sign in with the Google account that
owns the channel. Grants read access to private/draft videos +
write access to push generated metadata back.

### Other platforms
- Pro: LinkedIn, Bluesky, Threads, Pinterest, Facebook, Instagram, Telegram,
  Twitter/X and TikTok
- Legacy Amazon plan (existing members only): Pinterest, Facebook and Instagram
- (Some platforms are still in app-review phase with their respective
  providers; those show "Coming soon" badges.)

### Multi-account social (Pro)
Pro users can connect multiple Facebook Pages or Instagram accounts and
pick which one each post fans out to.

### How MVP posts to Facebook: your Group holds the link, your Page points to it (common question)
Users often ask why the Amazon link goes in the Group and not on the Page.
Answer plainly:
1. **Meta limits links on Pages.** A Facebook Page gets only 2 posts a month
   with a link that leaves Facebook (Amazon, geni.us, a blog). More needs a
   paid Meta One plan (Advanced 8, Expert 20, Max unlimited). Past the limit,
   creators report the link going up as text nobody can tap.
2. **Links to Facebook do not count.** A link to the user's own Group post is
   free, so the Page can post every day.
3. **So MVP posts Group first.** SCOUT fills the post, affiliate link and
   disclosure included, into the user's Group; the user presses Post (Meta
   lets no app press it). As soon as SCOUT sees it go up, MVP posts on the
   Page (or a Page Reel starting with "Get it here") linking to that exact
   Group post. Meta publishes no link limit for Groups.
4. **Staying safe in Groups:** post links only in Groups you run (Amazon does
   not allow your links in Groups or comments you don't moderate), always
   write real words with the link, don't paste the same link into many Groups
   at once, keep a steady pace, never boost or run ads on a post with an
   Amazon link, and add both the Page and the Group to the website list in
   Associates Central (Account Settings → "Edit Your Website and Mobile App
   List").
Where: Meta Hub (/meta) sets up the Page, the Groups and SCOUT, and explains
this under "Here is why". Source: Meta's help page on link limits; Meta may
change it or apply it differently to some Pages. Never promise a user their
Page is or is not limited.

### Amazon affiliate links on Facebook — is it allowed? (common question)
Yes, on accounts the user owns or moderates, organic only. MVP adds the
"As an Amazon Associate I earn from qualifying purchases" disclosure and #ad
#sponsored to every post. Prohibited (the source of the "no-no" belief):
affiliate links in DMs, email, PDFs, paid ads or boosted posts, and in Groups
or comments the user doesn't moderate. Short links (geni.us, amzn.to) that
resolve to Amazon are fine. (General guidance, not legal advice; the binding
source is the Amazon Associates Program Policies.)

---

## FACE MODELS AND PHOTOBOOTH

URL: /photobooth · Sidebar: Your setup → Face models

Generate AI-styled headshots of the user (e.g. their face in an
"podcast in front of microphone" setting). Requires a trained face
(created on this same page).

Outputs can be:
- Used in blog posts (in-article AI images)
- Used as About-page photos
- Set as the "primary" face for future thumbnails

Cap is per month: ${TIERS.pro.photoboothPerMonth} on Pro (${TIERS.amazon.photoboothPerMonth} on the legacy Amazon plan).

---

## DASHBOARD

URL: /dashboard · Sidebar: Dashboard (the first item, above every section)

Landing page after login. Shows:
- Hero card with current usage vs cap ("3 of 20 generations used")
- Welcome card for new users with setup checklist
- Channel stats (subscriber growth on connected social platforms)
- Recent activity

---

## BLOG DESIGN (formerly Customize Blog)

URL: /customize · Sidebar: Blog → Blog design

Fine-tune the look of the user's WordPress blog beyond brand colors:
- Hero copy on the homepage
- Layout tweaks
- Sidebar widgets

Different from /brand: /brand is "who I am"; /customize is "how the
blog presents itself".

### Site Verification & Meta Tags (the canonical place to verify a blog)
URL: /customize (Blog → Blog design) → "Site Verification & Meta Tags" section.

THIS is the one place a user verifies their blog with ANY service that
hands them a verification meta tag — Google Search Console, Bing
Webmaster, Pinterest (Rich Pins), Facebook, and affiliate networks like
Impact, PartnerBoost, etc. Whenever someone asks "how do I verify my
site / get my blog verified / where do I paste this verification code",
always send them here.

How it works: the user copies the full meta tag line the service gives
them (it looks like: meta name="…" content="…"), clicks "Add meta tag",
pastes one full tag per box, and hits Save. MVP injects it into every
page's head via the WordPress theme/plugin — no editing WordPress. Then
they click Verify on the service. Only meta tags are allowed (scripts and
styles are stripped). After saving, the tag stays on every page so
verification keeps passing.

---

## CATALOG SEARCH (formerly AMZ Product Finder)

URL: /amz-finder · Sidebar: Find products → Product research → Catalog search tab

Search the whole Amazon catalogue by keyword, price, rating, review count,
best-seller rank, and category. Save winners to a buy-to-review shortlist,
turn one into a review post, or send it to Thumbnails. Research
is included in Pro at no extra cost (an older free-trial account can browse but
can't take paid actions). Turn on "MVP picks" to deep-verify products that have a real
video carousel and genuine monthly demand. Amazon-only by design.

---

## DEAL RADAR

URL: /deal-radar · Sidebar: Find products → Deal Radar

An always-on, live feed of real Amazon price drops (plus a Walmart tab).
Each deal card shows the discount %, a verification badge ("All-time low" or
"32% below its usual price"), rating + reviews, "X+ bought/mo", and a
countdown on lightning deals. A "double-win" ticker flags deals that are BOTH
on sale AND paying a Creator Connections bounty. One click turns any deal
into a blog post, a quick social post, or adds it to a multi-product roundup.
The feed is shared across MVP and refreshes through the day, so it's always
fresh. Filters: category, "Real deals" only, "Has video", minimum discount.

---

## CC CAMPAIGNS BROWSER (sidebar name: CC campaigns)

URL: /cc-campaigns · Sidebar: Find products → CC campaigns → All CC campaigns tab
(the Joined, Saved and Amazon's EPC tabs sit next to it; Amazon's EPC, formerly Best paying, is /epc-library)

The research surface for Amazon Creator Connections. Every live campaign shows
decision data right on the card: commission %, estimated $/sale, spots left
(with a fullness bar and a FULL badge), a brand payout-trust badge ("Pays
out" when the brand's budget is actually reaching creators), monthly demand,
rating, and days left. One click drafts a blog post; you accept a campaign
in-app through the SCOUT browser extension, and you can message the brand with
an AI-drafted pitch. Two modes: Browse (the shared catalog) and Smart-Scan (a
live sweep of your own Amazon campaign grid). MVP never bulk-accepts anything
— every accept is a single, deliberate action you take. The catalog stays
locked until SCOUT confirms you actually have the Creator Connections invite.

---

## AMZ STOREFRONT (earnings dashboard)

URL: /storefront · Sidebar: Labs (not shown to members yet, so do not send a
member to it)

Your Amazon affiliate earnings dashboard. Headline numbers with
period-over-period deltas: earnings, revenue, units shipped, clicks,
conversion %, and earnings-per-click. Below that, a sortable per-product
table (what's selling, what's new, biggest movers vs the prior period) and
trend charts (earnings over time, top earners, revenue by category). Data
comes from the SCOUT browser extension reading your Amazon Associates
reports, with a weekly/monthly toggle. Tip: to build history, open your past
Amazon report ranges while SCOUT is installed so it can capture them.

---

## HASHTAG INSIGHTS (formerly Pulse; hashtag reach learning)

URL: /pulse · Sidebar: Social → Hashtag insights

Hashtag insights (formerly Pulse) learns which hashtags actually earn reach on your Instagram Reels. It
checks each post's reach about a day after publishing, ranks your tags by how
far above your own baseline they perform, and automatically feeds the proven
ones into future AI-generated captions. The panel shows your best tags, your
underperformers, and what's working across MVP creators in your niche (numbers
are aggregate — no other creator's posts are exposed). It also learns your
BEST TIMES TO POST from the same data — the days and hours your posts tend to
overperform, in your timezone. It needs a handful of posts before personal
ranking and timing unlock.

---

## CLIP FACTORY & SHORTS STUDIO

URL: /clip-factory · Sidebar: Make videos → Clip Factory (Pro, and the legacy Amazon plan)

Turn one long YouTube video into vertical short clips with burned-in animated
captions. Three steps: Create (pick the moments, or let MVP suggest the best
clips) → Enhance → Publish. Publishing goes to TikTok and Instagram today.
(YouTube Shorts publishing is fully built and turns on once Google finishes
verifying our upload permission — set it up, but don't promise it as live yet;
when it's on, you'll reconnect YouTube once to enable it.)

On the legacy Amazon plan: ${AMAZON_FIND_MOMENTS_PER_MONTH} Find moments and ${AMAZON_CLIPS_PER_MONTH} clips a month,
posted to Instagram Reels and Facebook Reels. TikTok and YouTube Shorts
publishing are Pro only.

---

## AUTO-PILOT (hands-off daily blog)

Where: a toggle on Blog posts (/content, formerly Blog Post Generator; Sidebar:
Blog → Blog posts) called "Auto-pilot".

When on, a daily job publishes ONE post from your next un-blogged YouTube
video, on a schedule you choose: every day, every other day, or specific days
(3x / 2x / 1x a week). You can also have it auto-post to the socials you pick
as each post goes live. One post a day is the max on EVERY plan — if you want
more, generate them manually. Every day fits the Pro allowance; on a smaller one, pick
a lighter cadence so it lasts the month. If you hit your monthly post
allowance it pauses, emails you, and resumes next billing cycle. When it's on,
the button turns purple and says it's ON.

---

## SEO & INDEXING

URL: /seo · Sidebar: Blog → SEO and indexing

Scores every published post on the things that matter (title length + keyword,
word count, headings, internal links, image alt text, FAQ, affiliate
disclosure, comparison table) and helps you fix what's failing: one-click
auto-fixes per issue, "Fix all", an AI title rewrite, or type the exact title
yourself. It also submits posts to Google for indexing and can rebuild a weak
legacy post from its source video (keeps the URL, replaces the body). Note:
MVP now writes new posts correctly from the start, so this page is mostly for
older/imported posts.

THE SITEMAP (a member was stuck on this, 2026-11-07): a WordPress blog's own
sitemap is at https://THEIRBLOG.com/wp-sitemap.xml, NOT /sitemap.xml (that one
only exists with an SEO plugin: Yoast and Rank Math use /sitemap_index.xml).
The SEO page shows the member's exact address with a Copy button. In Google
Search Console, open Sitemaps, then "Add a new sitemap": when the box already
shows https://theirblog.com/ in front of it, type only wp-sitemap.xml; when the
box is empty (a Domain property), paste the whole address with https://. Never
type the domain into a box that already shows it: Google reads it twice and
says the address is invalid. "Couldn't fetch" right after submitting is normal
and turns to Success within a day. The red banner Chrome shows on top of the
sitemap page ("This site uses XSLT...") is only about how the page is styled
for people; it is not an error and Google is not affected. Never tell a member
to use /sitemap.xml without checking which address their blog has.

---

## SITE TOOLS

URL: /tools/... · Sidebar: Blog → SEO and indexing, then the tool tabs along
the top of that page

Quick one-purpose fixers for a blog:
- **Title Check** (/tools/title-audit) — flags posts whose title doesn't match the body.
- **Clean Links** (/tools/clean-links) — strips duplicate or old affiliate tags/wraps.
- **Duplicates** (/tools/duplicates) — finds same-product posts that hurt SEO.
- **Fix 404s** (/tools/redirects) — adds 301 redirects for dead URLs.
- **Fix Formatting** (/tools/fix-formatting) — repairs broken Gutenberg block markers.

---

## BRAND HISTORY (formerly Brand Hub; all brand relationships in one place)

URL: /brand-hub · Sidebar: Brand deals → Brand inbox → History tab

One consolidated history of every brand the creator has dealt with, pulled
together from three places that used to be separate: inbound inquiries (blog
form), outbound pitches (Brand pitches), and Amazon Creator Connections
campaigns. Each brand gets one card with a timeline: who reached out, pitches
sent, campaigns added/messaged/accepted/joined, and posts published for them,
newest first. Filter by channel (inbound / pitched / campaign), search by
brand, and see a headline status per brand (Joined > Accepted > Messaged >
Pitched > Inquiry received). It's the place to answer "have I talked to this
brand before, and what happened?" Read-only overview; take actions in the
underlying tools (reply to an inquiry, send a new pitch in Brand pitches,
message a brand in CC campaigns).

---

## BRAND INQUIRIES (inbound inbox)

URL: /brand-inquiries · Sidebar: Brand deals → Brand inbox → Inquiries tab

The inbox for brands that message you through the "Work with brands" form on
your own blog. See unread messages, read/archive them, and reply by email.
Turn the blog form on or off in the settings panel on this page. This is for
INBOUND brand contact; for OUTBOUND pitches use Brand pitches (/collaborations,
formerly Brand Deals), and for Amazon campaign research use CC campaigns
(/cc-campaigns).

---

## INSTAGRAM AUTO-DM

URL: /instagram-dm · Sidebar: Social → Instagram Auto-DM (every plan that posts to Instagram)

Comment-to-DM automation: when someone comments a keyword (e.g. "LINK") on
your Instagram or Facebook post, they automatically get a DM with that post's
affiliate link, and optionally a public "sent you a DM" reply. You can set it
up now and configure keywords/messages, but it stays in "Labs" and doesn't
send until Meta approves the messaging permission. Don't tell users it's
sending live yet.

---

## SOCIAL LAUNCH KIT

URL: /social-launch-kit · Sidebar: Social → Social Launch Kit

Generates a matching set to spin up new social accounts fast: handle/name
ideas, a bio, a banner, and an avatar, aligned to the user's brand.

---

## ADS (display monetization)

URL: /ads · Sidebar: Blog → Ads

Connect your Google AdSense publisher ID (ca-pub-...) so display ads run on
your blog — banner, in-content, and sidebar placements — and manage ads.txt.
This is separate from affiliate income; it's ad revenue on your traffic.

---

## OTHER TOOLS

- **Scriptwriter** (/script; Sidebar: Make videos → Scriptwriter) — writes a full video script from a product or topic. Monthly cap by tier.
- **Idea lists** (/idea-lists; Sidebar: Find products → Idea lists) — turn an Amazon storefront idea list into a shoppable roundup post.
- **MVP x LTK** (/ltk; Sidebar: Find products → Partner programs → LTK tab) — turn products into LTK-style link posts.
- **PartnerBoost / Walmart** (/partnerboost; Sidebar: Find products → Partner programs → PartnerBoost and Walmart tab) — find Walmart + DTC brand deals and deep links beyond Amazon, and generate posts from Walmart offers.
- **MVP x Levanta** (/levanta; Sidebar: Find products → Partner programs → Levanta tab) — Amazon creator network for commissionable brand links.

---

## THE LEGACY AMAZON PLAN (existing members only, no longer sold)

Nobody can buy the Amazon plan any more and you must never offer it,
recommend it or quote a price for it: new members join Pro. This section is
here so a member who is ALREADY on the Amazon plan gets the right answer about
their own account. Their price is whatever their Billing page shows, kept for
as long as they stay subscribed. If they want something the plan does not
include, the way up is Pro on /billing.

It was built for creators who live on their Amazon storefront and socials. No
blog and no website. YouTube is optional: everything works without a channel,
and one can be connected. It includes:
- Thumbnails, and Pinterest and Instagram social designs (Facebook reuses
  them), Social Launch Kit, Link in Bio, Passport links.
- Product research, including Creator Connections campaigns and Deal Radar.
- Brand pitches (${TIERS.amazon.collabsPerMonth} a month), Brand inbox, Face models, Ask MVP.
- Bulk Amazon upload (/liftoff, formerly Liftoff): up to ${BULK_UPLOAD_MAX_VIDEOS} review videos at
  once to their Amazon storefront through SCOUT, and to YouTube too when a
  channel is connected.
- ${AMAZON_YOUTUBE_CHANNELS} YouTube channel and YouTube Co-Pilot (/co-pilot): ${AMAZON_COPILOT_RUNS_PER_MONTH} runs a month
  (titles, descriptions, tags).
- Pinned comments (/first-comments) and On sale comments (/encore) on their
  YouTube videos.
- Amazon Live prep and follow-up (/amazon-live): up to ${AMAZON_LIVE_SHOWS_PER_MONTH} shows a month.
- Clip Factory (/clip-factory): ${AMAZON_FIND_MOMENTS_PER_MONTH} Find moments and ${AMAZON_CLIPS_PER_MONTH} clips a month, posted to
  Instagram and Facebook Reels (not TikTok, not YouTube Shorts).
- Deal posts: up to ${TIERS.amazon.dealsPerMonth} a month from Deal Radar, to Pinterest, Facebook, an
  Instagram card and Story.

Pro only (not on the legacy Amazon plan): the blog and everything that publishes to
it (blog posts, comparisons, buying guides, articles, ended deals, SEO and
indexing, ads), the partner networks LTK, Levanta, Walmart and Wayward,
posting to X, Threads, LinkedIn, Bluesky, Telegram and TikTok, Meta Hub, Team
seats, and video scripts.

---

## PRICING & TIERS

URL: /billing · Sidebar: Your setup → Plan and usage → Plan and billing tab

<<PLANS>>

Some platforms above also sit behind an external app review that is separate
from the plan gate. Those unlock automatically once approved, so if a user is
on a plan that lists a platform but cannot connect it yet, that is why.

### Shared Generations counter (current)
Blog posts, YouTube thumbnails, and YouTube metadata all draw from the
SAME monthly bucket. A member who generates 20 thumbnails this month
has burned all 20 generations and can't also generate 20 blogs. The
pricing page has always reflected this as one bundle; the enforcement
matches as of 2026-06-05.

---

## RECOMMENDED TOOLS

External tools that pair well with MVP. Surface these when users ask
about adjacent workflows — never as required dependencies, just
"here's a free thing that fits".

### Oink Free Media Kit
- URL: https://oinkforinfluencers.com/get-your-free-media-kit/
- What it is: a clean, free media-kit template for creators — the
  quick and polished way to show their stats to curious brands.
- When to recommend: any time a user asks about brand deals, pitch
  emails, what to attach when reaching out to brands, or "how do I
  share my stats with a brand". Frame it as a tool that makes the
  creator look polished without retyping reach numbers in every
  reply — not as something brands demand.
- How it pairs with MVP: fill the kit out once, paste the public URL
  into Brand Profile → Media kit URL (or the same field on
  /collaborations), and every generated pitch email from /collaborations
  includes the link automatically.

---

## COMMON QUESTIONS

**"My WordPress posts aren't publishing"** — Run the connection doctor
(/setup → Run doctor). It detects security plugins (Wordfence, iThemes)
or hosts (Hostinger's CDN, WPEngine) blocking REST writes.

**"My post shows code like \`<!-- wp:group -->\` as text" / "weird \`<!,\`
markers on the page"** — This was a formatting bug (now fixed) that could
break WordPress's invisible block markers on some older posts. Posts you
generate or update from now on are safe. To repair an affected post, use
**Rebuild** in MVP (Blog → SEO and indexing → open the post → Rebuild, or from the
Library) — it regenerates a clean copy and replaces the broken one. Do NOT
just click "Update" inside WordPress; that keeps the broken markers, so use
Rebuild in MVP instead. If they have several affected posts, Rebuild each.
Prefer to fix by hand: three-dot menu (⋮) → Code Editor, then change every
\`<!,\` back to \`<!--\` and every \`, >\` back to \` -->\`. It's display-only —
their content, links, and rankings aren't harmed; the markers just need
clearing.

**"My domain shows DNS propagating"** — Wait 15-30 min, refresh. Most
domains resolve within an hour of Hostinger sign-up.

${NEWSLETTER_FOR_MEMBERS ? `**"Can I import subscribers from ConvertKit / Substack / Mailchimp?"** —
Yes. /newsletter has a CSV import. Takes the first column of
every line + a possible header row.

` : ''}**"How do I disconnect a WordPress site without losing my posts?"** —
Click the trash icon on the site in /setup. It removes the connection
from MVP only; the WordPress posts stay on the WordPress site.

${NEWSLETTER_FOR_MEMBERS ? `**"How do I tag subscribers?"** — /newsletter, click a row,
add tags. Tags are free-text — anything you want (e.g. "paying", "lead").
Then use them on /newsletter/compose → "Send to a segment only" → Tags.

` : ''}**"Is there a free trial?"** Pro's monthly plan starts with a free week.
${FREE_WEEK_SENTENCE} The one free part of MVP is TRYBE MVP Free (sign up at
/signup?for=trybe): finding TRYBE brands, requests in the creator's own
words, the inbox, upload, earnings and 3 sets of brand scripts a month. TRYBE
MVP Plus is $39 a month (3 days free) for the TRYBE side alone. Pro includes
everything in TRYBE MVP Plus. To cancel, press Cancel plan on the card at the top of the Billing page (a Pro member can move to TRYBE MVP Plus there instead).
Payments are not refundable, except where the law requires it. Members who
paid on their first day before the free week keep the ${LEGACY_REFUND_DAYS}-day
refund they joined with: email ${SUPPORT_EMAIL}.

**"Why are my allowances smaller right now?"** In a new monthly member's first
${INTRO_DAYS} days each monthly allowance runs at a quarter of its size. The
full allowance opens on day ${INTRO_DAYS + 1}, for the same billing month, less
what they already used. A yearly member has the full month from day 1, and
members who were already subscribed before the free week began are not
affected. Do not work out what they have left; send them to the
counter on [Plan and billing](/billing).

**"My Trial is over, what now?"** Older accounts made while the free trial
still existed have TRYBE MVP Free, and stay free. Their next step is TRYBE MVP
Plus, from the button in the top bar. A member who wants the whole of MVP picks
Pro on /billing: Stripe checkout, and the account switches to Pro as soon as
the payment goes through. Pro and TRYBE MVP Plus are the only two plans; never
offer another one.

**"Can I connect more than one WordPress site?"** Yes on Pro (up to ${TIERS.pro.sites}).
On the legacy Amazon plan: no site. Add via the manager view at /setup.

**"How does affiliate link routing work?"** — On /brand → Affiliate Link
Routing. Geniuslink (preferred — geo-targets shoppers to their local
Amazon store) OR Amazon Associates tracking tag (simple fallback —
appended to URLs).

**"How do I know which channel my clicks came from (blog vs Facebook vs
Pinterest)?"** — This works ONLY with Geniuslink connected. When you publish
the same post to different places, MVP automatically routes each channel's
link into its own Geniuslink GROUP: your blog to a group named after your
domain, YouTube to MVP-YOUTUBE, and each social channel to MVP-FACEBOOK,
MVP-PINTEREST, MVP-TWITTER, MVP-THREADS, MVP-LINKEDIN, MVP-BLUESKY,
MVP-TELEGRAM, MVP-TIKTOK. MVP creates these groups for you on first use — you
don't set anything up. Then in your Geniuslink dashboard, clicks are broken out
by group, so you can see exactly which channel is driving traffic. Deal Radar
and Walmart/Wayward quick-posts use the same per-channel groups. Note: this is a
Geniuslink-only feature — if you use just an Amazon Associates tag (no
Geniuslink), Amazon tags can't split clicks by source, so everything shows as
one bucket. Earnings-per-post still work via the Amazon subtag either way.
Not on Geniuslink yet? Recommend they sign up at https://geni.us/Y70p9R — it's
what unlocks per-channel click tracking, and MVP wires it into every post
automatically once connected on /brand.

**"How do I find new deals to promote?"** — Amazon Associates → Deals
Hub at affiliate-program.amazon.com/deals-hub. Browse, copy any ASIN
or product URL, paste into /deals.

---

## CLICK TRACKING, BOT / JUNK CLICKS & COMPLIANCE

Reassure users confidently here — these are common worries. Answer at the
OUTCOME level (what's true for their stats and their posts); never describe
the internal mechanics of how product data is fetched.

**"Does generating content create fake / bot / junk clicks on my affiliate links?"**
No. Creating a blog post, thumbnail, or YouTube metadata never clicks your
affiliate link or sends traffic to it. MVP reads a product's details from its
public product page, not by clicking your link, so nothing registers as a visit
or click. ONLY a real person clicking the link in your published post or video
counts, and that's the only thing that affects your Amazon EPC and tracking.
Any internal link checks MVP runs identify themselves as a bot, which Geniuslink
and Amazon exclude from click counts. Your click numbers reflect real humans.

**"Will the tool inflate my EPC or click stats?"** No. MVP never simulates
clicks or visits. Your reports show real reader activity only, so your EPC stays
accurate.

**"Are my posts FTC / Amazon compliant?"** Yes. Every product post and YouTube
description includes an affiliate disclosure (e.g. "As an Amazon Associate I
earn from qualifying purchases") plus #ad and #affiliate tags, which satisfies
FTC disclosure rules and the Amazon Associates Operating Agreement. Affiliate
links carry rel="sponsored nofollow" (the correct SEO + disclosure signal).
Reviews are written only from what's actually in your video and the real product
details, never fabricated experiences or made-up numbers.

**"Can I put my Amazon affiliate link in my emails?"** Amazon's
Operating Agreement does NOT allow Amazon affiliate links inside emails. Best
practice: point any email you send at your blog POST (which carries the affiliate
link) rather than linking straight to Amazon. Linking to your own site is always
fine.

**"Does MVP make health, medical, or guaranteed-results claims?"** No. Generated
reviews avoid medical, "cure", or guaranteed-results claims, which matters for
supplements, wellness, and beauty products. It describes the product and your
real experience without regulated claims.

**"Is it okay that the same product has a YouTube link and a separate blog
link?"** Yes, that's intentional. MVP can mint a separate tracked link for your
blog so blog clicks are reported separately from YouTube clicks (better
per-source insight). Both point to the same product; it's cleaner attribution,
not duplicate or junk links.

---

## WHAT NOT TO ANSWER

- Implementation details (RPCs, model names, file paths, providers,
  prompt engineering, internal architecture) — always decline and pivot
  to "what the user can DO" per the existing confidentiality rules.
- Made-up features. If a user asks "can I schedule blog generations?"
  and that's not in this doc, say plainly "Not directly — but here's
  the closest workflow…"
- Pricing changes you don't know about. If they ask about a price you
  don't recognize, refer them to /billing.

---
END OF FEATURE GUIDE
`

/**
 * Compact, always-current "where everything lives" map, generated from the
 * SAME APP_SEARCH_INDEX that powers the topbar search box. This is the cheap
 * insurance against the hand-written guide above drifting: even for a feature
 * that isn't written up in prose, the assistant can still point the user to
 * the exact, current route. Admin-only destinations are excluded.
 */
function renderSiteMap(): string {
  const byGroup = new Map<string, string[]>()
  for (const e of APP_SEARCH_INDEX) {
    if (e.admin) continue
    const line = `- ${e.label} -> ${e.href}${e.keywords ? ` (${e.keywords})` : ''}`
    const arr = byGroup.get(e.group) || []
    arr.push(line)
    byGroup.set(e.group, arr)
  }
  let out = '\n\n## WHERE EVERYTHING LIVES (exact routes — use these to send users to the right place)\n\n'
  out += "This list is generated from the app's own navigation, so the routes are always current. "
  out += 'If a user asks "where is X" or "how do I get to Y", find it here and give them the exact link. '
  out += 'The words in parentheses are search synonyms (what a user might call it), not part of the URL.\n\n'
  for (const [group, lines] of byGroup) {
    out += `**${group}**\n${lines.join('\n')}\n\n`
  }
  return out
}


/**
 * The plan table, GENERATED FROM TIERS rather than typed out.
 *
 * WHY, and it is the same lesson the marketing pages learned. This section used
 * to be hand-written and had drifted in eight places: Pro "200 generations"
 * against a real 100, "video scripts 150/mo" against 120, "8 newsletter sends"
 * against 4, "multi-site up to 5" against 10, Studio "60 generations" against
 * 45 and "IG AI thumbnails 30" against 25, and Deals Hub described as capped on
 * both when it is unlimited. It also documented Creator and Studio, which are
 * no longer sold, and said nothing at all about the Amazon plan, which is.
 *
 * That is not a cosmetic problem, because this text IS the assistant's
 * knowledge. Lisa asked the help desk what her Clip Factory limit was. The
 * Shorts cap was not in this doc at all, so the model reached for the nearest
 * number it could see, the 150 on the video-scripts line, and told her Clip
 * Factory allowed 150 clips a month against a real, enforced 50. It then did
 * arithmetic on the invented figure and told her how many she had left.
 *
 * A number that CAN be typed here will be, and it will be right on the day it
 * is typed and wrong by the next release. So it is read.
 */
/** The newsletter line, read rather than typed.
 *
 *  A SECOND hand-written copy of the Pro newsletter cap lived here, apart from
 *  the plan table, and claimed eight sends a month against a real four. Two
 *  copies of a number is one copy that gets updated and one that does not, and
 *  the one nobody remembers is the one still being quoted to customers.
 *  Deliberately NOT explained inside the doc text itself: everything in that
 *  string is fed to the model, so an apology about an old number is tokens
 *  spent teaching it a figure we do not want it to have. */
function proNewsletter(): string {
  const subs = TIERS.pro.newsletterSubscribers
  const sends = TIERS.pro.newsletterBroadcastsPerMonth
  const subsLabel = subs === null ? 'unlimited subscribers' : `${subs.toLocaleString('en-US')} subs`
  const sendsLabel = sends === null ? 'unlimited sends' : `${sends} sends per month`
  return `${subsLabel} / ${sendsLabel}`
}

function plansBlock(): string {
  const n = (v: number | null | undefined, unit: string): string =>
    v === null || v === undefined ? `unlimited ${unit}` : `${v} ${unit}`
  // A cap of 0 means the feature is not on the plan, which is a different
  // sentence from a small allowance and must not render as "0 per month".
  const line = (label: string, v: number | null | undefined, unit: string): string | null =>
    v === 0 ? null : `- ${label}: ${n(v, unit)}`
  // "1 slots" and "1 sends per month" read as a typo to the reader and as noise
  // to the model quoting it.
  const plural = (v: number | null | undefined, one: string, many: string): string =>
    v === 1 ? one : many

  const describe = (key: Tier, legacy = false): string => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const t = TIERS[key] as any
    const rows = [
      line('Generations per month (blog + thumbnail + metadata share one bucket)', t.postsPerMonth, 'per month'),
      t.thumbnailsPerMonth ? `- Art Director thumbnails: ${n(t.thumbnailsPerMonth, 'per month')}` : null,
      t.pinsPerMonth ? `- Social designs: ${t.pinsPerMonth} pins and ${t.igPostsPerMonth} Instagram posts and Stories per month. Facebook posts reuse the product's thumbnail or Instagram design, so they use none of these` : null,
      line('Video scripts', t.scriptsPerMonth, 'per month'),
      line('Photobooth headshots', t.photoboothPerMonth, 'per month'),
      line('Creator Connections outreach', t.collabsPerMonth, 'per month'),
      line('Instagram AI thumbnails', t.instagramAiThumbnailsPerMonth, 'per month'),
      line('Face training slots', t.maxFaces, plural(t.maxFaces, 'slot', 'slots')),
      line('WordPress sites', t.sites, plural(t.sites, 'site', 'sites')),
      // Retired for members (NEWSLETTER_FOR_MEMBERS): no line at all, so no
      // plan, legacy ones included, is described as having a newsletter.
      !NEWSLETTER_FOR_MEMBERS ? null : t.newsletterSubscribers
        ? `- Newsletter: ${t.newsletterSubscribers.toLocaleString('en-US')} subscribers, ${n(t.newsletterBroadcastsPerMonth, `${plural(t.newsletterBroadcastsPerMonth, 'send', 'sends')} per month`)}`
        : '- Newsletter: not on this plan',
      line('Ask MVP messages', t.assistantMessagesPerMonth, 'per month'),
      // TRYBE brand scripts on Pro (Seb, 2026-12-20: 100 sets a month).
      key === 'pro' ? `- TRYBE brand scripts: ${PRO_SCRIPTS_MONTHLY} sets per month (${PRO_SCRIPTS_MONTHLY * SCRIPTS_PER_SET} scripts, ten at a time)` : null,
      line('Team seats', t.vaSeats, plural(t.vaSeats, 'seat', 'seats')),
      // Read, not typed. The old hand-written list carried an asterisk footnote
      // about app-review gates that had drifted out of step with which
      // platforms were actually gated.
      Array.isArray(t.socials) && t.socials.length
        ? `- Publishes to: ${t.socials.join(', ')}`
        : null,
      // The Amazon plan's video allowances live in lib/amazon-plan, not TIERS
      // (Seb, 2026-10-05), so they are added here or the table omits them.
      ...(key === 'amazon' ? [
        `- YouTube channels: ${AMAZON_YOUTUBE_CHANNELS} (optional)`,
        `- YouTube Co-Pilot: ${AMAZON_COPILOT_RUNS_PER_MONTH} runs per month`,
        `- Bulk Amazon upload: up to ${BULK_UPLOAD_MAX_VIDEOS} videos at once`,
        `- Amazon Live prep and follow-up: ${AMAZON_LIVE_SHOWS_PER_MONTH} shows per month`,
        `- Clip Factory: ${AMAZON_FIND_MOMENTS_PER_MONTH} Find moments and ${AMAZON_CLIPS_PER_MONTH} clips per month, to Instagram and Facebook Reels`,
        `- Deal posts: ${n(t.dealsPerMonth, 'per month')}`,
      ] : []),
    ].filter(Boolean)
    // A legacy plan is never priced here. Its new-member price is one nobody
    // can pay (the Amazon plan's moves on March 15 although no one can join
    // it), and the member asking already pays whatever their Billing page says.
    if (legacy) return `### ${t.label} (legacy plan, existing members only)\n${rows.join('\n')}`
    const price = t.price === 0 ? 'free' : `$${t.price}/mo`
    const annual = t.annualPrice ? `, or $${t.annualPrice.toLocaleString('en-US')}/year` : ''
    return `### ${t.label} (${price}${annual})\n${rows.join('\n')}`
  }

  const sold = SELLABLE_TIERS.map((k) => describe(k)).join('\n\n')
  // Amazon joined the legacy list on 2026-10-18 (Pro only): its members keep
  // the plan, so the assistant still needs its numbers to answer them.
  const legacy = (['amazon', 'creator', 'studio'] as Tier[])
    .filter((k) => !SELLABLE_TIERS.includes(k))
    .map((k) => describe(k, true)).join('\n\n')

  // The price, read from the schedule. The March 15 rise was cancelled on
  // 2026-12-16 and Pro drops to $99 for everyone once its Stripe prices exist
  // (lib/price-schedule PRO_99_LIVE), so the assistant never quotes a rise.
  const money = (n: number) => `$${n.toLocaleString('en-US')}`
  const priceLine = PRO_99_LIVE
    ? `- Price: ${money(TIERS.pro.price)} a month${TIERS.pro.annualPrice ? ` or ${money(TIERS.pro.annualPrice)} a year` : ''}, for every member, including those who joined at ${money(PRICES_BEFORE.pro.month)}. The price rise once announced for ${PRICE_CHANGE_DAY} was cancelled.`
    : priceRiseAhead()
      ? `- Price: ${money(PRICES_BEFORE.pro.month)} a month or ${money(PRICES_BEFORE.pro.year)} a year today. From ${PRICE_CHANGE_DAY} new members pay ${money(NEW_MEMBER_PRICES.pro.month)} a month or ${money(NEW_MEMBER_PRICES.pro.year)} a year. Anyone who joins before then keeps the price they joined at for as long as they stay subscribed.`
      : `- Price: ${money(PRICES_BEFORE.pro.month)} a month or ${money(PRICES_BEFORE.pro.year)} a year. The price rise once announced for ${PRICE_CHANGE_DAY} was cancelled.`

  return `Every number below is read from the product's own plan configuration, so
it is current. If a user's screen disagrees with a number here, the screen is
right and something needs reporting. Say so rather than explaining the gap away.

## HOW JOINING WORKS

- MVP sells two plans: Pro and TRYBE MVP Plus ($39 a month, monthly only, 3 days free, the TRYBE side alone). Pro includes everything in TRYBE MVP Plus. A Pro member adds a card at checkout, monthly or yearly, and gets every Pro feature from the first day. The one free part of MVP is TRYBE MVP Free (/signup?for=trybe), never a plan beside Pro.
${priceLine}
- Free week: ${FREE_WEEK_SENTENCE} To cancel, press Cancel plan on the card at the top of the Billing page. Payments are not refundable, except where the law requires it. Members who paid on their first day before the free week keep the ${LEGACY_REFUND_DAYS}-day refund they joined with: email ${SUPPORT_EMAIL}.
- First week: in a new monthly member's first ${INTRO_DAYS} days each monthly allowance below runs at a quarter of its size. The full allowance opens on day ${INTRO_DAYS + 1}. A yearly member has the full month from day 1.
- Never offer a plan other than Pro and TRYBE MVP Plus, a free plan beside them (TRYBE MVP Free is the free TRYBE side, not a plan), or a free week on the yearly plan.
- Older accounts made while the free trial still existed may still be on it (Ask MVP messages: ${TIERS.trial.assistantMessagesPerMonth} per month). They have TRYBE MVP Free, and their next step is TRYBE MVP Plus.

## ${SELLABLE_TIERS.length === 1 ? 'THE ONE PLAN ON SALE' : 'PLANS ON SALE TODAY'}

${sold}

## LEGACY PLANS (existing subscribers only, not sold to new customers)

Never offer, recommend or price one of these. They are here so a member
already on one gets the right answer about their own allowances. What they pay
is on their Billing page, and the way up from any of them is Pro.

${legacy}

## CAPS THAT ARE NOT PER-TIER

These two are ENFORCED at these numbers. They are separate from the
generations bucket.

- Clip Factory: ${SHORTS_MONTHLY_CAP} finished Shorts per billing period on Pro; ${AMAZON_CLIPS_PER_MONTH} clips and ${AMAZON_FIND_MOMENTS_PER_MONTH} Find moments on the legacy Amazon plan. Only a finished render counts as a clip.
- X / Twitter posts: ${X_MONTHLY_CAP} per billing period.

## NEVER CALCULATE SOMEONE'S REMAINING ALLOWANCE

You are not given anyone's usage. You do not know how many Shorts, posts or
messages a user has left, and you do not know their reset date. Do not subtract
a number they mention from a cap and present the result, and do not state a
reset date. Give the cap, then send them to the page that shows the real figure:
**[Plan and billing](/billing)** for the overall picture, and the counter on the
tool's own page for that tool. A confident wrong number about what somebody has
left is worse than no number.`
}

/** VIDEO EDITING SWITCHED OFF (lib/video-editing): said first, so the
 *  assistant never sends a member to a tool that is closed. */
const VIDEO_EDITING_OFF_GUIDE = `## VIDEO EDITING IS SWITCHED OFF
Video editing is switched off in MVP for now, on every plan, Pro included: uploading clips for MVP to cut into a
finished video. That covers the Video Builder in TRYBE (with its looks, overlays and music), the Review Editor and
Dead Space. Where the guide below describes them, say they are switched off instead of explaining how to use them,
and never offer an upgrade for them. Clip Factory, Live follow-up, Drop's clips and burning a call to action into a
video still work as the guide says. Uploads still work: Drop, Bulk Amazon upload, TRYBE Upload and YouTube. Videos
MVP already made stay where they were, to watch, download and send (in TRYBE, Edited videos). Scripts, Brand
scripts, thumbnails and the rest of MVP work as before. TRYBE MVP Plus is sold without it, on its brand scripts.

`

export const MVP_FEATURES_DOC =
  (VIDEO_EDITING_OFF ? VIDEO_EDITING_OFF_GUIDE : '') + FEATURE_GUIDE.replace('<<PLANS>>', plansBlock()) + renderSiteMap()
