// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Shared capabilities-tour body, rendered in two places:
//   - app/(dashboard)/pro-tour   (ctaMode="app")    — logged-in, deep links
//   - app/tour                   (ctaMode="public") — marketing, signup CTAs
//
// Single source of truth for the section prose so the in-app tour and the
// public marketing tour never drift. Server component (no hooks) so both
// host pages stay RSC. Fact-grounded tone — every line describes something
// that ships today; the one feature still pending third-party approval (TikTok)
// is omitted so the page never sells what doesn't work. Meta (Facebook /
// Instagram / Threads) went LIVE 2026-06-15 and Pinterest 2026-06-16 (App Review
// approved) — both are showcased in the "Social auto-posting" section.

import { VIDEO_EDITING_OFF } from '@/lib/video-editing'
import Link from 'next/link'
// EVERY PLAN NAME AND CAP ON THIS PAGE COMES FROM lib/tier.
//
// The tour described the product as Creator / Studio / Pro, listing which
// social networks each one unlocked and which caps Pro beat. Creator and
// Studio have been frozen since 2026-09-15 and checkout refuses both, so the
// page was teaching a reader the shape of a product they cannot buy, and the
// networks it attributed to them are on plans that are still sold.
//
// It survived the frozen-tier sweep because that guard matches plan-name
// SHAPES ("Studio plan", "Upgrade to Creator", "Creator or Pro") and this
// page wrote "Creator and Studio offer" and "Studio adds Pinterest", which
// match none of them.
//
// ONE PLAN (Seb, 2026-10-18). Pro is the only plan sold and there is no free
// trial, so the page describes Pro alone. The Amazon plan comparisons that
// stood here are gone: the in-app tour is read by members, and a section
// headed "what Pro adds on top of the Amazon plan" offers a plan nobody can buy.
import { TIERS } from '@/lib/tier'
import { FREE_WEEK_SENTENCE, FREE_WEEK_CTA } from '@/lib/guarantee'
import { INTRO_DAYS } from '@/lib/intro-allowance'
import { MAX_ITEMS as BULK_UPLOAD_MAX_VIDEOS } from '@/lib/launch-batch'
import { SHORTS_MONTHLY_CAP } from '@/lib/usage-cap'
import {
  FileText, Youtube, Search, Handshake,
  Layers, Users, Plug, MessageSquare, Sparkles, Share2,
  Radar, ShoppingBag, Scissors, Radio,
  ArrowRight, CheckCircle2, ArrowUpRight,
} from 'lucide-react'

export type TourCtaMode = 'app' | 'public'

// ── Table of contents structure ───────────────────────────────────────────
// Each entry maps to an in-page anchor below. The sticky sidebar reads as a
// real preview of the tour, not just labels.
const SECTIONS: Array<{ id: string; label: string }> = [
  { id: 'engine',       label: 'The blog content engine' },
  { id: 'copilot',      label: 'YouTube Co-Pilot' },
  { id: 'video',        label: 'Uploads, comments and Amazon Live' },
  { id: 'social',       label: 'Social auto-posting' },
  { id: 'deal-radar',   label: 'Amazon Deal Radar ⚡ new' },
  { id: 'linkbio',      label: 'Link in Bio: Shop page ⚡ new' },
  { id: 'clips',        label: 'Clip Factory: Shorts and Reels' },
  { id: 'seo',          label: 'SEO that moves rank' },
  { id: 'trybe',        label: 'TRYBE brand deals ⚡ new' },
  { id: 'collabs',      label: 'Brand outreach' },
  { id: 'finders',      label: 'Source & Earn: product finders' },
  { id: 'deals',        label: 'Deals Hub' },
  { id: 'multisite',    label: 'Multi-site WordPress' },
  { id: 'vas',          label: 'Team' },
  { id: 'plugin',       label: 'WordPress plugin + theme' },
  { id: 'helpdesk',     label: 'Ask MVP' },
  { id: 'misc',         label: 'Tools we built for ourselves' },
]

/**
 * The full tour: sticky TOC + article. `ctaMode` controls the calls to
 * action — `app` deep-links into the product for logged-in creators; `public`
 * drops the in-app links (they'd hit the login wall) and routes the closing
 * CTA to signup / pricing for prospects on the marketing site.
 */
export function TourBody({ ctaMode }: { ctaMode: TourCtaMode }) {
  const isApp = ctaMode === 'app'
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-10">

      {/* ── Sticky TOC ───────────────────────────────────────────────── */}
      <aside className="hidden lg:block">
        <nav data-tour="pt-toc" className="sticky top-24">
          <p className="text-[10px] font-semibold uppercase tracking-wider mb-3" style={{ color: 'var(--text-soft)' }}>
            In this tour
          </p>
          <ul className="space-y-1.5 text-[13px]">
            {SECTIONS.filter(s => !(VIDEO_EDITING_OFF && s.id === 'clips')).map(s => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  className="block py-1 hover:text-[#7C3AED] transition-colors"
                  style={{ color: 'var(--text-soft)' }}
                >
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      {/* ── Body ─────────────────────────────────────────────────────── */}
      <article className="space-y-12 min-w-0">

        {/* Opening — the philosophy */}
        <section
          data-tour="pt-promise"
          className="rounded-2xl border p-6"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
            boxShadow: 'var(--card-shadow)',
          }}
        >
          <div className="flex items-start gap-3">
            <CheckCircle2 size={20} className="text-[#7C3AED] flex-shrink-0 mt-0.5" />
            <div>
              <h2 className="text-[15px] font-semibold mb-2" style={{ color: 'var(--text)' }}>
                Fact-grounded, every time
              </h2>
              <p className="text-[14px] leading-relaxed" style={{ color: 'var(--text-soft)' }}>
                Every word you generate on MVP is fact-grounded. We never invent specs, prices, or experiences a creator
                didn&apos;t actually have. If your transcript says you tested it in your kitchen for three weeks, that&apos;s what
                the post says. If it doesn&apos;t say something, we don&apos;t make it up. That&apos;s the differentiator, and it&apos;s the
                kind of first-hand content search engines say they reward over generic AI text.
              </p>
            </div>
          </div>
        </section>

        {/* ── 1. Blog engine ───────────────────────────────────────── */}
        <Section id="engine" icon={<FileText size={18} />} title="The blog content engine">
          <p>
            This is the core of the toolbox. You connect your YouTube channel, sync your videos, and from any
            video MVP generates a full SEO blog post in about three minutes, complete with featured image, in-article
            images, internal links, schema markup, OG tags, alt text, and a quick verdict box. It auto-publishes to your
            WordPress site with one click.
          </p>
          <p>
            <strong>No video? Start from a link.</strong> MVP isn&apos;t only for YouTubers. Paste any product or service
            link (an Amazon ASIN, a store page, a brand site, even a SaaS) and MVP researches it (the link, its name,
            and the web), then writes the same fact-grounded review in your voice, recloaks the link through Geniuslink,
            and adds a hero image. The post lands in your library like any other, ready to schedule or push to socials.
            The whole engine works whether your starting point is a video or a link.
          </p>
          <h3>Built for a review business, not a single post</h3>
          <ul>
            <li>
              <strong>Comparison posts.</strong> Drop in 2 to 10 YouTube URLs of different products, MVP reads each one's details from Amazon's Creators API and Keepa, ranks them on real spec data, and writes a multi-product round-up with a verdict box, pros/cons
              table, and best-for categories. Same fact-grounded promise: no invented features.
            </li>
            <li>
              <strong>Buying guides.</strong> Write a &quot;how to pick a [category]&quot; guide that pulls together the products
              from your channel, your niche expertise, and structured buying criteria. Indexed differently than reviews
              and pulls a different search audience.
            </li>
            <li>
              <strong>Multi-site publishing.</strong> Connect up to 10 WordPress sites. Each post can be routed to any
              site, each site can run a different brand, each site gets its own Geniuslink tracking group, and the site
              picker is built into every generation surface.
            </li>
            <li>
              <strong>Room to publish every day.</strong> {TIERS.pro.postsPerMonth} posts and{' '}
              {TIERS.pro.thumbnailsPerMonth} Art Director thumbnails a month. In a new member&apos;s first{' '}
              {INTRO_DAYS} days each monthly allowance runs at a quarter, and the full amount opens on
              day {INTRO_DAYS + 1}.
            </li>
          </ul>
          <h3>Built into every post, but worth knowing about</h3>
          <p>
            <strong>The LEARN voice profile.</strong> Every time you publish, MVP reads what you just shipped and quietly
            updates a model of your voice: opening hook style, sentence length, what you love, what annoys you, the
            exact words you use for &quot;good enough&quot; vs &quot;skip it.&quot; The next post is more <em>you</em> than the last.
            After five published posts you start hearing yourself in the drafts.
          </p>
          <p>
            <strong>The rewrite feedback loop.</strong> When you click &quot;Rewrite&quot; with notes, those notes don&apos;t just apply
            to that one regeneration. They accumulate on your profile and get applied to every future generation. The
            AI gets smarter about your specific taste over time.
          </p>
          <p>
            <strong>In-article images.</strong> MVP uses scene-grounded generation to render shots of your actual product
            in real-world settings, never the listing photo, never a generic stock image. We vision-pick the clean
            product reference image first (Amazon&apos;s main image is often a lifestyle collage with props), then render fresh.
          </p>
          <p>
            <strong>Schedule + cascade.</strong> Pick a future date, MVP queues the post, schedules the WordPress
            publish, fires IndexNow when it goes live, and appends the YouTube description backlink, all on the same
            timer. Bulk-schedule a week&apos;s worth of videos in one shot.
          </p>
          <p>
            <strong>Rebuild legacy posts.</strong> If you have old WP posts from before MVP, point a YouTube video at
            them and we rewrite the body in your current voice without touching the slug or URL, preserving inbound
            links and SEO authority.
          </p>
          {isApp && <SectionCta href="/content" label="Open your Library" />}
        </Section>

        {/* ── 2. YouTube Co-Pilot ──────────────────────────────────── */}
        <Section id="copilot" icon={<Youtube size={18} />} title="YouTube Co-Pilot">
          <p>
            Your title, description, tags, pinned comment, and thumbnail generator for any YouTube video, all in one
            surface.
          </p>
          <ul>
            <li>
              Generates an optimized title, a search-engine-ready description with chapters and your affiliate link,
              pinned comment, and tag set in one shot.
            </li>
            <li>
              Builds AI thumbnails featuring your face and the real product. With the Chrome extension installed, MVP
              captures real frames from the video tab and uses them as a grounding reference, so the generated
              thumbnail matches your face, the actual product, the actual lighting, instead of looking like generic AI art.
            </li>
            <li>
              <strong>Variant generation:</strong> pick 1 to 10 variants per click. Most Pro creators generate three, test
              two on YouTube, keep the winner.
            </li>
            <li>
              <strong>Your Face models:</strong> upload 4 to 20 headshots, name the face (&quot;Me,&quot; &quot;Co-host,&quot; etc.), and MVP
              uses them as identity references in every composed thumbnail. Pro gives you {TIERS.pro.maxFaces} face slots, enough for
              the host, a co-host, and a project-specific look.
            </li>
            <li>
              <strong>Saved brand style:</strong> lock in your channel&apos;s thumbnail look (border, accent color, and
              default face) once, and MVP applies it on every generation.
            </li>
            <li>
              <strong>Per-video Amazon attribution:</strong> every YouTube description Geniuslink gets an{' '}
              <code>ascsubtag</code> matching the video ID, so when Amazon ships you the report you can see which video
              earned which dollar.
            </li>
          </ul>
          <p>
            <strong>Channels and runs.</strong> {TIERS.pro.label} connects up to {TIERS.pro.youtubeChannels} YouTube channels
            with {TIERS.pro.metadataGensPerMonth} Co-Pilot runs a month.
          </p>
          <p>
            The MVP-YOUTUBE Geniuslink group catches every YouTube-description click separately from your blog clicks,
            so your analytics dashboard tells you whether to invest the next hour writing a blog post or recording a video.
          </p>
          {isApp && <SectionCta href="/co-pilot" label="Open YouTube Co-Pilot" />}
        </Section>

        {/* ── 2a. The video tools (Seb, 2026-10-05) ──────────────────── */}
        <Section id="video" icon={<Radio size={18} />} title="Uploads, comments and Amazon Live">
          <p>
            The work around each video, all of it included in {TIERS.pro.label}.
          </p>
          <ul>
            <li>
              <strong>Bulk Amazon upload.</strong> Up to {BULK_UPLOAD_MAX_VIDEOS} review videos in one press, to your Amazon
              storefront through SCOUT, and to YouTube too when a channel is connected.
            </li>
            <li>
              <strong>Pinned comments.</strong> A comment with your product link, pinned under each YouTube video.
            </li>
            <li>
              <strong>On sale comments.</strong> When a product you reviewed goes on sale, the pinned comment says so, and
              the sale comes out again when it ends.
            </li>
            <li>
              <strong>Amazon Live prep and follow-up.</strong> The lineup and talking points before the show, then clips and
              a roundup post drafted from the replay, with no monthly limit on shows.
            </li>
          </ul>
          {isApp && <SectionCta href="/liftoff" label="Open Bulk Amazon upload" />}
        </Section>

        {/* ── 2b. Social auto-posting ──────────────────────────────── */}
        <Section id="social" icon={<Share2 size={18} />} title="Social auto-posting: one post, every channel">
          <p>
            Every review you publish goes out <strong>natively</strong> to your social channels, not as a bare link
            dump. MVP writes a caption tuned to each feed (short and punchy where that wins, a proper card with the
            thumbnail where the platform supports it), so the same post reads like it was made for that audience.
          </p>
          <p>
            <strong>Live today:</strong> your WordPress blog plus Facebook, Instagram, Threads, Pinterest, X, LinkedIn,
            Bluesky, Telegram and TikTok: nine channels, real first-party API posting (no &quot;link in bio&quot; workarounds).
            You can fire each post manually from the Social Push tab, or let it ride your publish schedule.
          </p>
          <ul>
            <li><strong>{TIERS.pro.label}</strong> posts to every one of those channels.</li>
            <li>Every post carries <strong>#ad #sponsored</strong> and labels where each link goes, so the FTC disclosure is never left to memory.</li>
          </ul>
          <p>
            TikTok posts your vertical Shorts straight to your feed{VIDEO_EDITING_OFF ? '' : ' from Clip Factory'}. Connect it once under
            Connections, Socials and grant posting access.
          </p>
          {isApp && <SectionCta href="/connect-socials" label="Connect your channels" />}
        </Section>

        {/* ── 2c. Amazon Deal Radar ────────────────────────────────── */}
        <Section id="deal-radar" icon={<Radar size={18} />} title="Amazon Deal Radar: live, price-verified deals on tap">
          <p>
            The hardest part of deal-posting used to be <em>finding</em> the deal. Deal Radar does it for you: it
            continuously scans Amazon and surfaces the deals actually worth posting, sorted by opportunity, filtered to
            your niche, and <strong>verified against real price history</strong> so you never promote a fake markdown.
            It&apos;s included in <strong>{TIERS.pro.label}</strong>.
          </p>
          <ul>
            <li>
              <strong>Price-history verified (no fake &quot;sales&quot;).</strong> The &quot;Real deals&quot; filter shows only products
              whose price history confirms a genuine discount, with lowest-price-of-year labels. If the &quot;40% off&quot; is
              just the price being quietly raised then crossed out, Deal Radar catches it and you don&apos;t post it.
            </li>
            <li>
              <strong>Lightning deals with a live countdown.</strong> A dedicated Lightning view lists the time-limited
              flash sales with an &quot;Ends in…&quot; timer ticking down, so you jump on the ones with runway and skip the ones
              about to expire.
            </li>
            <li>
              <strong>Filter to what converts.</strong> Slice by category (electronics, home, kitchen, beauty, and more),
              minimum discount, minimum rating, whether the brand runs an Amazon Creator Connections campaign, and sort by
              MVP&apos;s opportunity score.
            </li>
            <li>
              <strong>Two clicks from deal to content.</strong> <em>Make blog post</em> runs any deal straight through
              the content engine into a full, fact-grounded deal post on your blog. <em>Quick post</em> fires it directly
              to your connected socials with a caption tuned per channel. Posted products get a badge so you never
              double-cover the same deal.
            </li>
            <li>
              <strong>Curated roundups in one shot.</strong> Tick 2 to 12 deals and MVP writes a single SEO round-up post,
              &quot;Best [niche] deals this week&quot;, with a featured thumbnail, filed under a real Deals category on your site,
              and marks every product in it as covered.
            </li>
            <li>
              <strong>Hands-off weekly digest.</strong> Flip one toggle and MVP auto-publishes a &quot;Top deals in your
              niche&quot; roundup to your blog about once a week, price-verified picks only, completely automatic.
            </li>
            <li>
              <strong>Auto Instagram Stories.</strong> Turn any deal into a 9:16 Story with a baked-in &quot;link in bio&quot;
              call-to-action image that drives followers straight to your shoppable Shop page (next section). Stories
              can&apos;t carry links for most accounts, so we bake the CTA into the image and route it through your bio.
            </li>
          </ul>
          {isApp && <SectionCta href="/deal-radar" label="Open Deal Radar" />}
        </Section>

        {/* ── 2d. Link in Bio — Shop page ──────────────────────────── */}
        <Section id="linkbio" icon={<ShoppingBag size={18} />} title="Link in Bio: your own shoppable Shop page">
          <p>
            One clean, branded page at <code>/shop/your-handle</code> that turns your bio link into a storefront. It&apos;s
            the destination your Instagram Stories, TikTok, and every other &quot;link in bio&quot; points to: a Linktree that
            actually sells. Included in <strong>{TIERS.pro.label}</strong>.
          </p>
          <ul>
            <li>
              <strong>Shoppable product tiles.</strong> Every product tile links out through Geniuslink automatically,
              always your commissionable link, never a bare Amazon URL. Import products straight from the posts you&apos;ve
              already published.
            </li>
            <li>
              <strong>Two live sections, split by shelf life.</strong> A <em>Current Deals</em> row (the ones paired with
              your 24-hour Stories) sits above an <em>Other Sales I found</em> shelf, so followers see what&apos;s hot right
              now separately from your evergreen picks.
            </li>
            <li>
              <strong>Build Stories from the page.</strong> Tick which deals are live in your Instagram / TikTok Stories,
              hit <em>Create IG Stories</em> and MVP composes and posts them; <em>Clear all</em> resets the shelf when the
              24 hours are up.
            </li>
            <li>
              <strong>Your brand, ported automatically.</strong> Your logo/avatar imports from your blog, your connected
              social accounts show up as a tidy row of centered icon pills, and your other brand links (YouTube channel,
              site) sit right under the header.
            </li>
            <li>
              <strong>Publish + track.</strong> Toggle the page live, share the one link everywhere, and watch the clicks
              roll up per tile.
            </li>
          </ul>
          {isApp && <SectionCta href="/link-in-bio" label="Build your Shop page" />}
        </Section>

        {/* ── 2e. Clip Factory (Labs) ──────────────────────────────── */}
        {/* Left out while video editing is switched off for everyone (lib/video-editing). */}
        {!VIDEO_EDITING_OFF && (
        <Section
          id="clips"
          icon={<Scissors size={18} />}
          title="Clip Factory: long video into ready-to-post Shorts"
        >
          <p>
            Clip Factory turns one long review video into vertical Shorts and Reels, in three stages:{' '}
            <strong>create</strong> the clip, <strong>enhance</strong> it with a shoppable CTA, then <strong>publish</strong>.
            {TIERS.pro.label} gets {SHORTS_MONTHLY_CAP} clips a month, posted to Instagram and Facebook Reels, TikTok and
            YouTube Shorts.
          </p>
          <ul>
            <li>
              <strong>Finds the moments for you.</strong> Point it at a long video and MVP reads the transcript, picks the
              punchy 15 to 30 second moments, and cuts them to a 9:16 vertical clip. Or upload / pick an existing Short to
              skip straight to enhancing.
            </li>
            <li>
              <strong>Word-for-word captions.</strong> Running subtitles are burned in from what you actually said,
              timed to the real words and never invented, with a style toggle per clip.
            </li>
            <li>
              <strong>Enhance into a storefront clip.</strong> Burn a call-to-action overlay and attach a product link:
              the same Shop Burner engine, built in.
            </li>
            <li>
              <strong>Publish or download.</strong> Push the finished clip straight to Instagram, Facebook Reels, YouTube or
              TikTok, or just download it, with a caption and hashtags carried over from the clip.
            </li>
          </ul>
          {isApp && <SectionCta href="/clip-factory" label="Open Clip Factory" />}
        </Section>
        )}

        {/* ── 3. SEO ───────────────────────────────────────────────── */}
        <Section id="seo" icon={<Search size={18} />} title="SEO that actually moves rank">
          <p>
            The SEO hub is the dashboard most Pro creators check first thing every morning.
          </p>
          <ul>
            <li>
              Every published post listed with its on-page score, indexing status (indexed / submitted / unknown),
              last-crawl date, and 28-day clicks / impressions / position from Google Search Console.
            </li>
            <li>
              The score is calculated against current SEO best practices: answer-first lead lines, schema completeness,
              internal linking, keyword density, FAQ presence, image alt text. Click any post for the breakdown and a
              one-click &quot;fix all&quot; button.
            </li>
            <li>
              <strong>Revenue opportunities:</strong> MVP joins Search Console rank data with your Geniuslink click-out
              and ranks every post by the single highest-leverage fix: submit to Google, rebuild a decaying post,
              sharpen a low-CTR title, strengthen a CTA on a page that ranks but doesn&apos;t convert.
            </li>
            <li>
              <strong>Bulk index:</strong> select up to 50 posts and submit them all to IndexNow (Bing, Yandex, Copilot)
              sequentially. Google indexes via the daily GSC sweep separately.
            </li>
            <li>
              <strong>Title audit:</strong> scan your whole archive for posts whose title&apos;s product doesn&apos;t match the
              body&apos;s product. This catches the rare hallucination, the kind that sometimes slipped through before our newer
              fact-check layer existed. One click rewrites the title in WP without touching the slug.
            </li>
          </ul>
          {isApp && <SectionCta href="/seo" label="Open the SEO hub" />}
        </Section>

        {/* ── 5. Brand outreach ────────────────────────────────────── */}
        {/* TRYBE (Seb, 2026-10-18: "it is exploding right now"). Facts only:
            no promise of what a brand pays, which TRYBE and the brand set. */}
        <Section id="trybe" icon={<Handshake size={18} />} title="TRYBE brand deals">
          <p>
            TRYBE is the marketplace where brands pay creators to make videos. MVP works inside your own TRYBE
            account through the SCOUT Chrome extension and does the slow parts: choosing brands, pitching them,
            keeping up with the inbox and planning the videos. Included in {TIERS.pro.label}.
          </p>
          <ul>
            <li>
              <strong>Every brand, sorted for you.</strong> Best fit for your channel, fewest creators, highest total
              payouts or newest, with TRYBE&apos;s own score, a link to the brand&apos;s ads on Meta, and two or more
              brands side by side when you cannot decide.
            </li>
            <li>
              <strong>Pitches drafted and sent.</strong> MVP drafts your first message to each brand in your words,
              and SCOUT sends the requests for you a few at a time through the day.
            </li>
            <li>
              <strong>Your inbox, answered.</strong> Every TRYBE conversation in one place with a suggested reply,
              and a board of who answered and what to do next.
            </li>
            <li>
              <strong>Videos planned from the brief.</strong> Ten shooting scripts per brand that follow its brief,
              each with several hooks to test, and a plan for the week built around the samples you have on hand.
            </li>
            <li>
              <strong>What is working right now.</strong> How the top videos on TRYBE open, which brands are most
              active this week, and the ads they run on Meta.
            </li>
          </ul>
          <p>TRYBE is a separate service; what each brand pays is set by the brand on TRYBE.</p>
        </Section>

        <Section id="collabs" icon={<Handshake size={18} />} title="Brand outreach / Collaborations">
          <p>
            This is the surface that pays for the whole subscription for most Pro creators.
          </p>
          <ul>
            <li>
              <strong>AI-generated brand pitch emails.</strong> Enter the brand name, the products they sell, what
              you&apos;re offering (sponsored video, social posts, affiliate-only deal, free product in exchange for a
              review), and MVP writes a tailored cold email, researching the brand, citing your actual track record,
              listing your reach platforms, attaching your media kit URL.
            </li>
            <li>
              <strong>MVP drafts up to {TIERS.pro.collabsPerMonth} pitches a month for you on {TIERS.pro.label}.</strong>
            </li>
            <li>
              Auto-prefilled from your Brand Profile: every platform you&apos;ve connected or listed shows up as a &quot;your
              offer&quot; pill. Your portfolio URL, media kit URL, livestream link, banner-ad inventory, production-fee
              bracket, and shipping preferences flow in automatically.
            </li>
            <li>
              <strong>Multi-channel reach offer:</strong> blog, YouTube, Instagram, Facebook, Pinterest, X: every
              platform you&apos;ve listed shows up in the pitch, so brands see your full reach without you typing it twice.
            </li>
            <li>
              <strong>Track record + example links:</strong> list your three best previous collabs (with URLs) and MVP
              weaves them into every pitch as credibility anchors.
            </li>
          </ul>
          {isApp && <SectionCta href="/collaborations" label="Open Collaborations" />}
        </Section>

        {/* ── Source & Earn — the three product/campaign finders ────── */}
        <Section id="finders" icon={<Search size={18} />} title="Source & Earn: find products worth promoting">
          <p>
            Content is only half the game. You still have to pick WHAT to promote. Source &amp; Earn does the sourcing:
            it sweeps the affiliate programs you&apos;re in and surfaces only the campaigns and products actually worth
            your time, then hands each one straight to the content engine. Included in {TIERS.pro.label}.
          </p>
          <ul>
            <li>
              <strong>Three finders, one place.</strong> Amazon Creator Connections (Affiliate+ campaigns + onsite
              products), Levanta (the Amazon creator network), and PartnerBoost (Walmart, Amazon &amp; DTC brands), each
              scanned against MVP&apos;s proprietary criteria: commission, runway, monthly demand, rating, product
              quality, and whether the listing even has the review-video real estate that converts. A Focus/Wide toggle
              tightens or loosens the bar.
            </li>
            <li>
              <strong>Sweeps EVERY brand you&apos;re partnered with.</strong> Connected to 800 Levanta brands or 1,300
              PartnerBoost brands? MVP scans them all and ranks the best picks (no digging brand-by-brand) with a
              cached catalog so results come back fast.
            </li>
            <li>
              <strong>Message the brand in one click.</strong> If the product runs an Amazon Creator Connections
              campaign, MVP sends your pitch through Amazon&apos;s brand chat for you; otherwise it drafts the outreach
              and drops you on the brand&apos;s page with it ready to paste. Your greeting, offer, portfolio links, and
              shipping address flow in from your Outreach Profile.
            </li>
            <li>
              <strong>Buy-to-review math + a saved shortlist.</strong> Every pick shows the cost to buy vs. the
              commission back and the break-even, so you invest only in winners, and Save the ones you like to a
              buy-to-review shelf for later.
            </li>
            <li>
              <strong>One click to a post.</strong> Turn any find into a fact-grounded review or comparison with a real
              commissionable link, published to your blog. Same engine, now fed the right products.
            </li>
          </ul>
          {isApp && <SectionCta href="/amz-finder" label="Open Source & Earn" />}
        </Section>

        {/* ── 6. Deals Hub ─────────────────────────────────────────── */}
        <Section id="deals" icon={<Sparkles size={18} />} title="Deals Hub: timely deal posts">
          <p>
            The manual companion to Deal Radar: when you already have a specific deal in hand, paste any Amazon link,
            Geniuslink, or short link and MVP writes a timely deal post with a baked deal-badge thumbnail and your promo
            code wired into every CTA. (Deal Radar finds the deals for you; Deals Hub is for the one you bring.)
          </p>
          <ul>
            <li>
              The agent unwraps the link, reads the live Amazon listing for the current price, the strike-through
              &quot;was&quot; price, any deal badge (Lightning Deal, Prime Day), and the expiration date.
            </li>
            <li>
              <strong>Occasion auto-detection:</strong> Prime Day, Black Friday, Lightning Deal, Lowest Price YTD. The
              badge and framing adapt to the moment.
            </li>
            <li>
              <strong>Schedule publish:</strong> prep a Prime Day or Black Friday deal days ahead and MVP holds it,
              then takes it live automatically the moment the deal opens.
            </li>
            <li>
              <strong>Refresh price:</strong> re-read the current price from Amazon's Creators API and Keepa any time and MVP updates just the price-bearing lines on
              a live post: same URL, same SEO, same images.
            </li>
          </ul>
          {isApp && <SectionCta href="/deals" label="Open Deals Hub" />}
        </Section>


        {/* ── 8. Multi-site ────────────────────────────────────────── */}
        <Section id="multisite" icon={<Layers size={18} />} title="Multi-site WordPress + multi-channel">
          <p>
            If you run more than one review site (a main brand plus a niche-specific spinoff, or a multi-language
            network), Pro is built for you.
          </p>
          <ul>
            <li>
              Connect up to 10 sites. Each lives as its own entry in your Pro account with its own credentials, its own
              Geniuslink group, its own brand profile data flowing through, its own Customize settings.
            </li>
            <li>
              <strong>Multiple YouTube channels.</strong> Connect more than one channel, set a default channel per blog,
              and pull videos from any connected channel onto any site, so a portfolio of channels and sites stays
              cleanly separated. (Manage it under Set Up → Connect YouTube.)
            </li>
            <li>
              The Add Site modal accepts either the standard wp-admin connection or a one-shot Connection Token from
              the MVP Affiliate plugin: paste, it decodes, you&apos;re connected.
            </li>
            <li>
              Set a default site and use the site picker on every content surface (Library, Co-Pilot, Comparison,
              SEO) to route work to a specific site.
            </li>
            <li>
              Per-site SEO dashboard: your SEO hub shows posts from all sites with their site name as a column, so a
              3-site Pro user sees their whole network in one view.
            </li>
          </ul>
          {isApp && <SectionCta href="/setup" label="Manage your sites" />}
        </Section>

        {/* ── 9. Virtual Assistants ────────────────────────────────── */}
        <Section id="vas" icon={<Users size={18} />} title="Team">
          <p>You&apos;re not running this business alone anymore. Pro includes Team seats for your VAs.</p>
          <ul>
            <li>
              Invite a VA by email. They sign up under your account on your single Pro subscription, with no separate billing.
            </li>
            <li>
              <strong>Full workspace sharing.</strong> Your invited VA logs in and sees your videos, posts, brand
              profile, integrations, WordPress sites, face library, thumbnail styles, collaborations, performance
              dashboard, SEO data: everything they need to ship content on your behalf.
            </li>
            <li>Usage caps and AI cost still bill against your single Pro plan, so Team seats don&apos;t multiply your spend.</li>
            <li>
              <strong>Permission gating:</strong> VAs cannot access your billing, your integrations setup wizard, your
              Brand Profile editor, or invite other VAs. Read + content-generation access only.
            </li>
          </ul>
          {isApp && <SectionCta href="/agency" label="Invite someone to your team" />}
        </Section>

        {/* ── 10. WordPress plugin + theme ─────────────────────────── */}
        <Section id="plugin" icon={<Plug size={18} />} title="WordPress plugin + theme">
          <p>
            Pro creators use the MVP Affiliate theme + plugin (free, ships with every account). This is the
            infrastructure layer that makes the rest of MVP feel like one product.
          </p>
          <ul>
            <li>
              Theme self-updates from wp-admin: every new theme version shows a red &quot;Update now&quot; banner inside
              WordPress, one click installs.
            </li>
            <li>
              Plugin auto-installs when you connect a site. Manages all customization data via a single option that
              flows from MVP.
            </li>
            <li>
              <strong>Body-auth proxy:</strong> hosts that strip the Authorization header on POST (Hostinger, some
              shared LiteSpeed setups) used to break MVP writes. The plugin now exposes a proxy endpoint authenticated
              via request body, so writes survive any reverse-proxy quirk.
            </li>
            <li>
              <strong>Topic hub pages:</strong> auto-generated landing pages for each niche, pulling in your latest
              posts in that category.
            </li>
            <li>
              <strong>AI Product Finder:</strong> a branded recommendation widget embedded in every blog post that lets
              your readers narrow products by their actual constraints.
            </li>
            <li>
              Sticky TOC, footer customization, header banner, schema enrichment, OG
              image generation, IndexNow ping, LiteSpeed cache integration on save.
            </li>
          </ul>
          {isApp && <SectionCta href="/customize" label="Customize your blog" />}
        </Section>

        {/* ── 11. Help Desk ────────────────────────────────────────── */}
        <Section id="helpdesk" icon={<MessageSquare size={18} />} title="Ask MVP">
          <p>
            Ask MVP knows your account, your features, your brand, your voice, your recent posts, your
            published patterns.
          </p>
          <ul>
            <li>
              Ask it &quot;what should I publish this week&quot; and it reads your performance data and tells you.
            </li>
            <li>
              Ask it &quot;rewrite this section in my voice&quot; and it pulls your LEARN profile and your recent voice anchors.
            </li>
            <li>
              <strong>Memory:</strong> import your existing context from other AI tools (paste your existing memory
              dump, MVP normalizes and persists it).
            </li>
            <li>
              Auto-rolling memory: as you chat over weeks, Ask MVP distills patterns into a persistent memory
              layer that survives sessions.
            </li>
            <li>Renders markdown, auto-links internal MVP routes, surfaces feature documentation on demand.</li>
          </ul>
          {isApp && <SectionCta href="/assistant" label="Open Ask MVP" />}
        </Section>

        {/* ── 13. Misc tools ───────────────────────────────────────── */}
        <Section id="misc" icon={<Sparkles size={18} />} title="Tools that exist because we built them for ourselves">
          <p>A few features that didn&apos;t fit into the categories above but Pro creators rely on:</p>
          <ul>
            <li>
              <strong>Photobooth:</strong> AI-composed product-in-scene image generator that uses your face models.
              Generates lifestyle shots for in-blog embedding and visual asset libraries.
            </li>
            <li>
              <strong>Failed-schedule warnings:</strong> the Library surfaces any post whose scheduled publish or
              cascade leg failed, with a one-click retry.
            </li>
            <li>
              <strong>Schedule cascade:</strong> link a post&apos;s schedule to its social posts, and they all fire
              from the same master time.
            </li>
            <li>
              <strong>In-app notification bell:</strong> every failed job, every approval needed, every scheduling
              event surfaces in the bell so you don&apos;t have to monitor multiple dashboards.
            </li>
          </ul>
        </Section>

        {/* ── Closing CTA — differs by audience ────────────────────── */}
        <section
          data-tour="pt-why"
          className="rounded-2xl border p-7 sm:p-8"
          style={{
            background: 'linear-gradient(135deg, rgb(var(--brand-rgb) / 0.10), rgba(168, 85, 247, 0.06))',
            borderColor: 'rgb(var(--brand-rgb) / 0.30)',
          }}
        >
          <h2 className="text-xl font-bold mb-3" style={{ color: 'var(--text)' }}>
            Why Pro
          </h2>
          <p className="text-[14px] leading-relaxed mb-3" style={{ color: 'var(--text-soft)' }}>
            {TIERS.pro.label} is the whole of MVP. The storefront work (thumbnails, designs, brand deals, bulk video uploads{VIDEO_EDITING_OFF ? ' ' : ', Clip Factory '}
            and Co-Pilot) and the <em>business</em> on top of it: multiple sites, a team, a
            brand-deal pipeline, performance analytics that drive your editorial calendar, and the infrastructure
            to run all of it from one dashboard.
          </p>
          <p className={`text-[14px] leading-relaxed ${isApp ? 'mb-5' : 'mb-3'}`} style={{ color: 'var(--text-soft)' }}>
            If you&apos;re spending more than 8 hours a week on content operations across multiple tools, Pro is built to
            give you those hours back.
          </p>
          {!isApp && (
            <p className="text-[14px] leading-relaxed mb-5" style={{ color: 'var(--text-soft)' }}>
              Every new member starts on {TIERS.pro.label} with every feature open from day one. {FREE_WEEK_SENTENCE}
            </p>
          )}
          {isApp ? (
            <Link
              href="/billing"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-[13px] font-semibold text-white"
              style={{ background: 'var(--accent)' }}
            >
              Manage your plan <ArrowUpRight size={13} />
            </Link>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/signup?tier=pro"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-[13px] font-semibold text-white"
                style={{ background: 'var(--accent)' }}
              >
                {FREE_WEEK_CTA} <ArrowUpRight size={13} />
              </Link>
              <Link
                href="/pricing"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-[13px] font-semibold border"
                style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
              >
                See pricing <ArrowRight size={13} />
              </Link>
            </div>
          )}
        </section>

      </article>

      {/* Prose styling — hoisted once for the whole article. */}
      <style>{`
        .prose-tour h3 {
          font-size: 14px;
          font-weight: 700;
          letter-spacing: -0.01em;
          color: var(--text);
          margin-top: 1.5rem;
          margin-bottom: 0.5rem;
        }
        .prose-tour ul {
          list-style: disc;
          padding-left: 1.25rem;
          margin: 0.5rem 0;
        }
        .prose-tour li {
          margin: 0.5rem 0;
        }
        .prose-tour strong {
          color: var(--text);
          font-weight: 600;
        }
        .prose-tour code {
          font-family: var(--font-geist-mono, ui-monospace, monospace);
          font-size: 12.5px;
          padding: 1px 6px;
          border-radius: 4px;
          background: var(--surface-bright);
          color: var(--text);
        }
      `}</style>
    </div>
  )
}

// ── Section primitive ─────────────────────────────────────────────────────
// Wraps each capability section so headings, icon, anchor, and body prose
// styling stay consistent without copy-pasting a header per section.
function Section({
  id, icon, title, badge, children,
}: {
  id: string
  icon: React.ReactNode
  title: string
  badge?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section id={id} className="scroll-mt-24">
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <div
          className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
          style={{ background: 'rgb(var(--brand-rgb) / 0.12)', color: 'var(--accent)' }}
        >
          {icon}
        </div>
        <h2 className="text-xl font-bold tracking-tight" style={{ color: 'var(--text)' }}>
          {title}
        </h2>
        {badge}
      </div>
      <div className="prose-tour space-y-4 text-[14.5px] leading-relaxed" style={{ color: 'var(--text-soft)' }}>
        {children}
      </div>
    </section>
  )
}

// ── In-section CTA (app mode only) ────────────────────────────────────────
// A small inline "go use this now" link below each section so a logged-in
// reader who wants to act on what they just read has the route surfaced.
function SectionCta({ href, label }: { href: string; label: string }) {
  return (
    <div className="pt-2">
      <Link
        href={href}
        className="inline-flex items-center gap-1 text-[13px] font-semibold text-[#7C3AED] hover:text-[#9D6BFF]"
      >
        {label} <ArrowRight size={13} />
      </Link>
    </div>
  )
}
