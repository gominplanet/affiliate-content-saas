// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE SALES PAGE QUOTES THE PRODUCT, NOT A MEMORY OF IT.
//
// Every number on the marketing site was typed in by hand, and the product
// moved underneath them. Found live on mvpaffiliate.io:
//
//   the Amazon price      $79 across five places, against a real 99. The page
//                         advertised a price Stripe does not charge.
//   the struck price      $129, against a real regularPrice of 179
//   the saving            "Save $50 for life", against a real 80
//   thumbnails            "200 / month", against 250
//   designs               "100 Reels · 40 FB", against 150 and 120. The same
//                         page said 120 Facebook in another section, so it
//                         contradicted itself.
//   brand deals           "40 / month", against 60
//   publishing            "60 posts / month", against 150
//   face models           "1 model · 6 headshots", against 2 and 12
//   the free trial        "5 full posts" and "No time limit", against a trial
//                         that contains NO posts at all (5 thumbnails, 5
//                         designs, 1 face, 2 headshots) and runs 30 days
//
// Every one of those understated the plan except the trial, which overstated
// it. The pricing page already imported TIERS and hardcoded the numbers
// anyway, which is the whole lesson: a number that CAN be typed will be, and
// it will be right on the day it is typed and wrong by the next release.
//
// So this file does not check the values. It checks that the marketing surfaces
// cannot state a number the product does not agree with.
import { existsSync, readFileSync } from 'node:fs'
import { SELLABLE_TIERS, TIERS } from '../lib/tier'
import { trackCards } from '../lib/plan-compare'
import { FREE_TRIAL } from '../lib/free-trial'

const failures: string[] = []
const check = (name: string, cond: boolean, detail?: string) => {
  if (!cond) failures.push(`${name}${detail ? `: ${detail}` : ''}`)
}

const LANDING = readFileSync('app/page.tsx', 'utf8')
const PRICING = readFileSync('app/pricing/page.tsx', 'utf8')
const SPLIT = readFileSync('components/landing/AudienceSplit.tsx', 'utf8')
// Comment lines first, everywhere. Each fix below is explained in a comment
// that quotes the OLD wrong number, so a grep over the raw file would flag the
// explanation as the bug.
const strip = (s: string) => s
  // Whole comment BLOCKS first. A line filter only drops the line a block
  // STARTS on, so lines 2..n of every JSX comment survive, and each of those
  // blocks quotes the old wrong number it exists to explain. This guard
  // flagged its own comments as the bug on the first run.
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n').filter(l => !/^\s*(\/\/|\*)/.test(l)).join('\n')
const landing = strip(LANDING)
const pricing = strip(PRICING)
const split = strip(SPLIT)

// ── no price is typed in ───────────────────────────────────────────────────
//
// The literal that was wrong in five places. Checked as a bare price token so
// a new hardcoded "$79" anywhere on these three surfaces fails, whatever
// sentence it is wrapped in.
{
  for (const [name, src] of [['landing', landing], ['pricing', pricing], ['audience split', split]] as const) {
    check(`${name} quotes no stale Amazon price`, !/\$79\b/.test(src),
      'the Amazon plan is $99; $79 is the price it was BEFORE the change and is not what Stripe charges')
    check(`${name} quotes no stale regular price`, !/\$129\b/.test(src),
      'the struck-through price is regularPrice, which is 179')
  }
  // PRO ONLY (2026-10-18): one plan, and its price is read from the tier.
  check('the pricing card reads the price', /price: TIERS\.pro\.price/.test(pricing))
  check('and the struck price', /regularPrice: TIERS\.pro\.regularPrice/.test(pricing))
  check('and COMPUTES the saving', /plan\.regularPrice - plan\.price/.test(pricing),
    '"Save $50" was typed next to a real saving of $80; a subtraction cannot be wrong')
  check('the landing page reads it too', /\$\{TIERS\.pro\.price\}/.test(landing) || /\$\{TIERS\.pro\.price\}|TIERS\.pro\.price/.test(landing))
  check('and the old two-plan fork is not on the page', !/<AudienceSplit/.test(landing) && split.length > 0)
}

// ── no cap is typed in ─────────────────────────────────────────────────────
//
// Each of these was a real number on the live page, lower than the truth. They
// are checked by SOURCE rather than by value: asserting the page says "250"
// would pass again the day the cap moves to 300 and the page does not.
{
  const reads = [
    ['thumbnailsPerMonth', 'thumbnails'],
    ['pinsPerMonth', 'pins'],
    ['igPostsPerMonth', 'Reels'],
    // Facebook designs are no longer a counted allowance (2026-10-05): Facebook
    // reuses the thumbnail or Instagram design, so there is no number to print.
    ['maxFaces', 'face models'],
    ['photoboothPerMonth', 'headshots'],
  ] as const
  // collabsPerMonth is deliberately NOT in that list any more. The Amazon card
  // it used to sit on is Creator Connections messaging, which is uncapped, so
  // requiring the page to print the number would be requiring it to state a
  // limit the product does not enforce. The number is still read on the Pro
  // Brand Deals bullet, which is the feature it actually belongs to.
  for (const [field, what] of reads) {
    check(`the ${what} cap is read, not typed`, new RegExp(`TIERS\\.pro\\.${field}`).test(pricing),
      `it was hardcoded and wrong; TIERS.pro.${field} is ${String((TIERS.pro as Record<string, unknown>)[field])}`)
  }
  // The specific literals that were on the page. A guard on the source alone
  // would not notice one of them being typed back in beside the read.
  for (const stale of ['200 / month', '100 Reels', '40 FB', '40 brand deals', '60 posts / month', '1 model · 6 headshots']) {
    check(`the stale "${stale}" is gone`, !pricing.includes(stale),
      'it understated the plan, which is the expensive direction to be wrong in')
  }
}

// ── there is no free trial, and the pages say so ───────────────────────────
//
// Pro only, no trial for new signups, a 7-day refund instead (2026-10-18). A
// page that still offers a trial nobody can get is the fastest way to a
// support ticket, and the refund is read from lib/guarantee, never typed.
{
  for (const [name, src] of [['landing', landing], ['pricing', pricing]] as const) {
    // TRYBE MVP Free (2026-11-19, lib/trybe-free) is the one free part, said in its
    // own block; outside it there is no trial and no free plan.
    // Strip the sanctioned TRYBE MVP Free copy before the sweep: the pricing page's
    // inline {TRYBE_FREE_LIVE && ( ... )} block, and the homepage's TRYBE MVP Free
    // band (bracketed by // trybe-free-band:start/end markers). TRYBE MVP Free is
    // the one free part of MVP (lib/trybe-free) and is allowed to say "free" and
    // "no card"; everywhere else there is still no trial for new signups. This
    // runs on the RAW source because strip() drops the // marker lines, so the
    // band must be removed first, then stripped of comments.
    const sansFree = strip((name === 'landing' ? LANDING : PRICING)
      .replace(/\/\/ trybe-free-band:start[\s\S]*?\/\/ trybe-free-band:end/, '')
      .replace(/\{TRYBE_FREE_LIVE && \([\s\S]*?\n      \)\}/, '')
      // LISTER'S BADGE (Seb, 2026-12-08): its title and alt are Lister's own
      // category name ("...Tools with a Free Trial"), kept as Lister gives them;
      // MVP's own words for the 7 free days are checked everywhere else.
      .replace(/\{\/\* RANKED ON LISTER[\s\S]*?<\/a>/, ''))
    check(`${name} offers no free trial`, !/free trial|no card|Start free|5 free|free posts/i.test(sansFree),
      'there is no trial for new signups; every new member starts on Pro')
    // The free week on the monthly plan replaced the refund (Seb, 2026-10-19).
    check(`${name} reads the free week from lib/guarantee`, /FREE_WEEK_(LABEL|SENTENCE|SHORT)/.test(src),
      'a typed "7 days free" goes stale the way every price on this page did')
    check(`${name} does not claim there is no time limit`, !/no time limit/i.test(src),
      'nothing on these pages should promise an open-ended free period')
  }
  const FAQ = strip(readFileSync('components/landing/islands.tsx', 'utf8'))
  check('nor does the FAQ', !/no time limit/i.test(FAQ),
    'it is the longest-form answer on the site and it said it outright')
  check('and the FAQ answers the free week question from the same sentence', /FREE_WEEK_SENTENCE/.test(FAQ))
}

// ── the collab cap is on the DRAFTING, not on the outreach ─────────────────
//
// collabsPerMonth gates ONE route: /api/collaborations/generate, the Claude
// call that writes a pitch from the creator's brand profile. Messaging a brand
// is not capped anywhere — campaigns/message-link and campaigns/mark-messaged
// have no tier check and no counter, because the message is sent on Amazon, in
// Amazon's own box. A creator past the cap can still pitch every brand they
// like; they just write it themselves.
//
// The pricing page said "60 brand deals / month" next to a card about browsing
// the catalogue, which puts a monthly ceiling on the two things that have none:
// how many campaigns you can see and how many brands you can approach. It
// understated the plan in the most expensive place to be wrong.
{
  // The Amazon plan's page redirects to the sales page since 2026-10-18.
  const surfaces = [
    ['landing', LANDING], ['pricing', PRICING],
  ] as const

  for (const [name, raw] of surfaces) {
    const src = strip(raw)
    check(`${name} does not cap brand DEALS`, !/brand deals\s*\/\s*month/i.test(src),
      'nothing limits how many deals a creator lands; the cap is on pitches MVP writes')
    check(`${name} does not cap outreach`, !/pitch emails\s*\/\s*month/i.test(src),
      '"emails / month" reads as a send limit, and sending is uncapped and happens on Amazon')
    // Wherever the number IS stated, it has to say what it counts.
    if (/collabsPerMonth/.test(src)) {
      check(`${name} says the pitches are DRAFTED`, /draft(ed|s)?\b/i.test(src),
        'the word is what separates "we write 60 for you" from "you may send 60"')
      // TWO FEATURES, TWO WRITERS, ONE CAP. collabsPerMonth belongs to
      // /api/collaborations/generate, the long-form Brand Deals EMAIL tool.
      // Creator Connections messages come from /api/campaigns/outreach, which
      // has no cap at all, so putting this number on a Creator Connections card
      // invents a limit the product does not enforce. It was on one.
      // "Brand pitches" is the sidebar's current name for Brand Deals (the copy was renamed to match).
      check(`${name} names Brand pitches where it states the figure`,
        /Brand Deals|Brand pitches|brand pitch/.test(src),
        'unlabelled, the number reads as a limit on Creator Connections messaging, which is uncapped')
    }
  }

  // Creator Connections drafting is uncapped and the pages have to be able to
  // say so. The bulk modal drafts ONE message and fills each brand's product
  // into it; a saved template re-sends with no drafting at all.
  {
    // strip() first. The route's header now explains WHY it has no cap, and
    // names collabsPerMonth to do it, so a raw grep finds the explanation and
    // calls it the bug. Third time this exact trap has fired today.
    const OUTREACH = strip(readFileSync('app/api/campaigns/outreach/route.ts', 'utf8'))
    check('the Creator Connections drafter is still uncapped',
      !/collabsPerMonth/.test(OUTREACH),
      'adding a cap here would make the "Unlimited" on three pages false')
    const BULK = readFileSync('components/campaigns/BulkMessageBrandModal.tsx', 'utf8')
    check('and the bulk modal still drafts once and reuses it',
      /\/api\/campaigns\/outreach/.test(BULK) && /template/i.test(BULK),
      'if bulk started drafting per brand, "unlimited" would depend on the spend ceiling instead')
  }

  // The claim that was simply false. There is no inbox: campaigns/message-link
  // caches Amazon's own detailsUrl and sends the creator there.
  for (const [name, raw] of surfaces) {
    check(`${name} does not claim conversations live in MVP`,
      !/keep every conversation in one place|negotiate with brands inside MVP/i.test(raw),
      'MVP hands over a link to Amazon\'s message box and stores no thread')
  }
}

// ── the plan grid has as many columns as there are plans ───────────────────
//
// It was a fixed lg:grid-cols-4, written when four plans were sold. Creator and
// Studio froze, two cards were left, and they rendered into a four-column row:
// each squeezed to a quarter width, packed to the left, the right half of the
// section empty and the copy wrapping every three words. On the one page whose
// job is to sell. Nothing caught it because it is a layout fact, not a number.
{
  const grid = PRICING.match(/const PLAN_GRID: Record<number, string> = \{([\s\S]*?)\n\}/)?.[1] ?? ''
  check('the plan grid is a lookup by count', grid.length > 0,
    'a fixed column count is what broke this; the layout has to follow plans.length')
  const entries = [...grid.matchAll(/(\d+):\s*'([^']+)'/g)]
  check('it covers one through four plans', entries.length >= 4, `${entries.length} entries`)
  for (const [, key, classes] of entries) {
    const cols = [...classes.matchAll(/grid-cols-(\d+)/g)].map(m => Number(m[1]))
    check(`${key} plan(s) lay out in ${key} column(s)`, Math.max(...cols) === Number(key),
      `widest breakpoint is grid-cols-${Math.max(...cols)}`)
  }
  check('and the grid is keyed on the real count', /PLAN_GRID\[plans\.length\]/.test(pricing),
    'hardcoding the key here would leave the lookup correct and unused')
}

// ── the two-door chooser quotes a price you can actually buy ───────────────
//
// The ladder card said "From $49 a month", which is Creator: a frozen tier that
// existing subscribers keep and nobody new can purchase. The front page of the
// pricing site was quoting a price checkout will not sell, and it had been
// since the lineup changed.
//
// It also said "I have a blog or a YouTube channel", which turned the door away
// from everyone who has not started one, on a product whose Hostinger flow
// installs WordPress for them.
{
  // PRO ONLY (2026-10-18): one plan, so no page asks "which one are you?".
  // The chooser components stay in the repo, unrendered; rendered, they would
  // quote the Amazon plan, which is no longer sold.
  check('no page renders the two-door chooser', !/<TrackPicker|<AudienceSplit/.test(LANDING + PRICING),
    'it quotes a plan nobody can buy')
  check('and the plans on sale are Pro alone', SELLABLE_TIERS.length === 1 && SELLABLE_TIERS[0] === 'pro' && trackCards().length > 0)
}

// ── the claims that are NOT numbers ────────────────────────────────────────
{
  // 9 is exactly the length of the Social union. If a platform is added or
  // dropped, the page has to be told rather than quietly becoming wrong.
  const TIER_SRC = readFileSync('lib/tier.ts', 'utf8')
  const socials = (TIER_SRC.match(/export type Social =([^\n]+)/)?.[1].match(/'/g)?.length ?? 0) / 2
  check('the Social union still has 9 platforms', socials === 9, `${socials}`)
  check('so "9 places" is true', /9 places|9 channels|9 outputs/.test(LANDING),
    'if the union changes, this check fails and the copy needs updating with it')

  // NO STALE COUNTDOWN. Two ways to satisfy that, and both are fine: have no
  // countdown at all, or have one that hides itself once its date passes.
  //
  // This used to require the self-expiry code specifically, which failed the
  // build the day the countdown was removed on request. A guard that fails
  // because the thing it guards no longer exists is a guard that teaches people
  // to delete it. The property it actually protects is that the page never
  // shows a deadline that has already gone, and an absent countdown protects
  // that perfectly.
  const hasCountdown = /FOUNDING_DEADLINE/.test(LANDING)
  check('the founding deadline self-expires',
    !hasCountdown || /end\.getTime\(\) <= Date\.now\(\) \) return null|end\.getTime\(\) <= Date\.now\(\)\) return null/.test(LANDING),
    'a countdown that keeps counting after the date is the most obvious kind of stale')

  // DROP'S BLOG POSTS COUNT (2026-12-17, Seb: "reword it"): Drop writes each blog post through the blog writer, so it
  // counts toward Pro's posts a month (20 since the $99 drop) and stops when they run out. The page said "Each one also
  // becomes a blog post", a promise a member dropping more videos than that would see broken.
  check('Drop says its blog posts count toward the monthly posts, the number read from the plan',
    !/Each one also becomes a blog post/.test(LANDING) && /blog posts count toward your \$\{TIERS\.pro\.postsPerMonth\} a month/.test(LANDING),
    'a blog post for every drop is more than the plan gives')

  // NO "EARLY ACCESS" PRICE (2026-12-17, Seb: "check all pages for old price"): /pricing still called $99 "Early access
  // pricing" and "these Early Access rates", the framing of a low price before the rise, which is cancelled. The
  // promise that a member's price stays while they stay subscribed is kept.
  check('the pricing page keeps the price promise without calling today\u2019s price early access',
    !/early access (pricing|rates?)/i.test(PRICING + LANDING) && /Your price stays the same for as long as you stay subscribed/.test(PRICING),
    'early access says the price is about to rise')

  // THE WHOLE-SITE AUDIT (2026-12-17, Seb: "Verify all media and all text on all pages to make sure that they represent
  // the features and the price that we have that is new"). Each line below was live on a public page that day.
  const TOUR_SRC = readFileSync('components/tour/tour-content.tsx', 'utf8')
  const FEATURES = readFileSync('app/features/page.tsx', 'utf8')
  const ADTABLE = readFileSync('components/landing/AdPricingTable.tsx', 'utf8')
  const PREVIEW = readFileSync('app/landing-preview/page.tsx', 'utf8')
  const PARTNER = readFileSync('app/partner/page.tsx', 'utf8')
  const TRYBE_PAGE = readFileSync('app/trybe-free/page.tsx', 'utf8')
  const ISLANDS = readFileSync('components/landing/islands.tsx', 'utf8')
  const ALL = [LANDING, PRICING, TOUR_SRC, FEATURES, ADTABLE, PREVIEW, PARTNER, TRYBE_PAGE, ISLANDS].join('\n')
  // "Founder pricing locked for life" framed $99 as a founding rate before the rise, which is cancelled.
  check('no page calls the price founder pricing; the promise is that it stays while you stay subscribed',
    !/founder pricing/i.test(ALL) && /Same price while you stay subscribed/.test(LANDING) && /Same price while you stay subscribed/.test(PREVIEW),
    'founder pricing says a rise is coming')
  // Brand scripts are ten at a time for every plan (no cap per brand, no batch door), each one its own hook.
  check('TRYBE scripts are ten at a time from each brand’s brief, never "ten per brand" or "several hooks" each',
    !/(ten|10) shooting scripts per brand/i.test(ALL) && !/several hooks to test/.test(ALL) && /ten at a time from each brand/.test(LANDING + PRICING + FEATURES + TOUR_SRC + ISLANDS),
    'ten per brand reads as a cap of ten scripts for a brand')
  // The Amazon plan is not sold; the ad pages listed "Everything in the Amazon plan" on Pro.
  check('no Pro list says "Everything in the Amazon plan"', !/Everything in the Amazon plan/.test(ALL), 'there is no Amazon plan to sell')
  // Passport is on Pro. TRYBE MVP Plus does not include it, so "every paid plan" and "every member" were wrong.
  check('Passport is said to be in Pro, not on every paid plan or for every member',
    !/included on every paid MVP plan|included for every member/.test(LANDING) && (LANDING.match(/included in Pro/g) || []).length >= 2,
    'TRYBE MVP Plus has no Passport')
  // Video editing is off: the MVP Loop said MVP runs "the edit".
  check('the MVP Loop does not say MVP does the edit', !/the research and the edit/.test(LANDING), 'video editing is switched off')
  // The first week runs at a quarter of each allowance, so "nothing is held back" and "the whole product from the first day" were not so.
  check('no page says nothing is held back in the free week, or the whole product from the first day',
    !/Nothing is held back/.test(PREVIEW) && /monthly allowance at a quarter/.test(PREVIEW) && !/whole product from the first day/.test(PARTNER),
    'the first 7 days run at a quarter of each allowance')
  // Two plans are sold: Pro, and TRYBE MVP Plus for TRYBE alone. The FAQ answered "No" to "Is there more than one plan?".
  check('"Is there more than one plan?" names TRYBE MVP Plus while it is on sale',
    /a: TRYBE_PLAN_LIVE\s*\?\s*`One plan covers all of MVP:/.test(ISLANDS) && /\$\{TRYBE_PLAN_NAME\}, \$\$\{TRYBE_PLAN_PRICE\.month\} a month, is the TRYBE-only plan/.test(ISLANDS),
    'Plus is a second plan')
  // Ad Watch with the Paid link check, and Sales tracking, are in TRYBE MVP Free since 2026-12-15 (lib/labs-preview TRYBE_FREE_ALSO).
  check('the TRYBE page lists Ad Watch and Sales tracking in TRYBE MVP Free (its list, a card and the FAQ)',
    /'Ad Watch: your clicks and earnings per video, and the Meta ads running your videos'/.test(TRYBE_PAGE) && /'Sales tracking: ask each brand how it counts your sales'/.test(TRYBE_PAGE)
      && /title: 'See where your videos run as ads'/.test(TRYBE_PAGE) && /earnings, Ad Watch and Sales tracking, and \$\{FREE_BRAND_SCRIPTS\} brand scripts/.test(TRYBE_PAGE),
    'a free feature nobody is told about is not sold')
}

{
  // Seb, 2026-12-17: one plan for the whole bundle, TRYBE MVP Plus the TRYBE-only
  // plan; no Shopify, ClickBank or Etsy anywhere, since MVP connects to none.
  const HOME = readFileSync('app/page.tsx', 'utf8')
  const PRICING = readFileSync('app/pricing/page.tsx', 'utf8')
  check('the hero picture is the one with the real integrations row', /src="\/png\/mvp-hero-integrations\.webp"/.test(HOME) && existsSync('public/png/mvp-hero-integrations.webp') && !existsSync('public/png/44bf146a-8a53-461d-a77f-57c81e7ef03a.webp') && !/44bf146a/.test(HOME))
  const pages = [HOME, PRICING, readFileSync('app/features/page.tsx', 'utf8'), readFileSync('components/tour/tour-content.tsx', 'utf8'), readFileSync('app/trybe-free/page.tsx', 'utf8'), readFileSync('components/landing/islands.tsx', 'utf8'), readFileSync('public/freeguide/index.html', 'utf8')]
  check('no page names Shopify, ClickBank or Etsy', pages.every((t) => !/\b(shopify|clickbank|etsy)\b/i.test(t)))
  check('pricing: one plan for all of MVP, and Plus said as the TRYBE-only plan', /One plan for all of MVP/.test(PRICING) && /is the TRYBE-only plan/.test(PRICING))
  // The guide's gear table linked product names through mvpl.ink, which hides
  // the store (CLAUDE.md: a short link's words must name it). Seb, 2026-12-17:
  // "fix those Amazon links in the gear table".
  const GUIDE = readFileSync('public/freeguide/index.html', 'utf8')
  const shortLinks = [...GUIDE.matchAll(/<a [^>]*href="https:\/\/(?:www\.)?mvpl\.ink\/[^"]+"[^>]*>([^<]*)<\/a>/g)].map((m) => m[1])
  check('every short link in the guide names Amazon in its words', shortLinks.length >= 4 && shortLinks.every((w) => /Amazon/.test(w)), shortLinks.filter((w) => !/Amazon/.test(w)).join(', '))
  // And the Amazon search links (the mic, the vacuums, the four brands), whose
  // words named only the product or brand.
  const searchLinks = [...GUIDE.matchAll(/<a [^>]*href="https:\/\/www\.amazon\.com\/s\?[^"]+"[^>]*>([^<]*)<\/a>/g)].map((m) => m[1])
  check('every Amazon search link in the guide names Amazon in its words', searchLinks.length >= 6 && searchLinks.every((w) => /Amazon/.test(w)), searchLinks.filter((w) => !/Amazon/.test(w)).join(', '))
  // No dash punctuation in what a reader sees (CLAUDE.md). Seb, 2026-12-17: "Fix
  // the en dashes in the guide too." Ranges read as words: "$100 to $250".
  for (const [name, page] of [['guide', GUIDE], ['checklist', readFileSync('public/freeguide/checklist.html', 'utf8')]] as const) {
    const shown = page.replace(/<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>/gi, '')
    const dashes = shown.match(/.{0,20}[\u2013\u2014].{0,20}/g) ?? []
    check(`the ${name} has no en or em dashes`, dashes.length === 0, dashes.slice(0, 3).join(' | '))
  }
}

if (failures.length) {
  console.error(`\n❌ sales-page-facts: ${failures.length} failure(s)\n`)
  for (const f of failures) console.error(`   • ${f}`)
  process.exit(1)
}
console.log('✅ sales-page-facts: every price and cap on the marketing pages is read from the product, not typed beside it')
