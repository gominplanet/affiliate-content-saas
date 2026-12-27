// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE MVP FREE (Seb, 2026-11-19: "open only the trybe feature for all users for
// free ... a great way to acquire new people who may want to look into the
// paid features"; then: "the search brand, definitely super important to be
// able to search and request ... create their own outreach setup and then
// search and request and message. Send their automatic message, not
// necessarily AI message ... That's what people are struggling the most,
// finding good brands and requesting", and upload videos, check earnings,
// the Top 100, look at their brands and create brand scripts: "I know it
// costs AI, but let's see how we can manage that").
//
// An account with no paid plan gets TRYBE, the same page as Pro, with:
//   - Find brands, Top 100, the brand pages, outreach setup, Ready to send,
//     Sent, the Inbox read and answered by hand, Upload videos, This week,
//     Analytics, Submissions and My brands;
//   - requests written from their OWN message (templateRequest), not AI, and
//     sent by SCOUT under FREE_DAILY_SENDS a day;
//   - brand scripts, FREE_SCRIPTS_MONTHLY sets a month;
// and Pro keeps what costs AI or saves the most time: messages written for
// each brand, the daily 20 found and written, reply suggestions, batches,
// edits, the planner, Star brands. (Match my TikTok and What's working's
// Top creators joined Free later; see FREE_TABS.)
//
// Off until TRYBE_FREE_LIVE is true; an admin sees it with View as Free.
// Enforced on the server by action (FREE_ACTIONS); the page only mirrors it.
// Pure, so it is tested (scripts/test-trybe-free.ts).

/** On for every account with no paid plan (Seb, 2026-11-19: "ok go live"). */
export const TRYBE_FREE_LIVE = true

/** Where a TRYBE MVP Free sign-up lands, and the sign-up that makes one (no card). */
export const TRYBE_FREE_LANDING = '/trybe'
export const TRYBE_FREE_SIGNUP = '/signup?for=trybe'

/** Who gets TRYBE MVP Free: an account with no plan, and members still on the
 *  legacy Creator and Studio plans (Seb, 2026-11-19: "give them free trybe
 *  too"), so a plan that pays never gets less TRYBE than no plan. */
export const TRYBE_FREE_TIERS: readonly string[] = ['trial', 'creator', 'studio']

/** Requests SCOUT sends a day on TRYBE MVP Free (Pro: 200). */
export const FREE_DAILY_SENDS = 20
/** Sets of brand scripts a calendar month on TRYBE MVP Free. */
export const FREE_SCRIPTS_MONTHLY = 3
/** Scripts in one set of brand scripts (lib/trybe-playbook VIDEO_IDEAS), so
 *  the pages can say scripts, not sets (Seb, 2026-12-03). */
export const SCRIPTS_PER_SET = 10
/** Brand scripts a month on TRYBE MVP Free, as the pages say it: 30. */
export const FREE_BRAND_SCRIPTS = FREE_SCRIPTS_MONTHLY * SCRIPTS_PER_SET
/** SETS OF BRAND SCRIPTS A BILLING MONTH ON PRO (Seb, 2026-12-20: "Go with
 *  100 sets a month for Pro"). Pro had no count, only its monthly AI ceiling,
 *  so the old promise of sets without end held only until the ceiling. A set
 *  costs about $0.15, so 100 is at most about $15 of Pro's $75. Kept here, not
 *  in lib/trybe-plan, because the Free and Plus words below say it and this
 *  file imports nothing. */
export const PRO_SCRIPTS_MONTHLY = 100
/** Briefs MVP reads for those scripts a calendar month. */
export const FREE_BRIEF_READS_MONTHLY = 10

/** TRYBE'S OWN DOMAIN (Seb, 2026-11-30: "I just purchased trybemvp.com ...
 *  That domain will forward any users that go into it onto a specific sales
 *  page for Tribe MVP"). Every address on it opens the TRYBE sales page on
 *  MVP, with its ad tags kept, so it works whether the registrar forwards it
 *  or it is pointed at MVP itself. */
export const TRYBE_DOMAINS: readonly string[] = ['trybemvp.com', 'www.trybemvp.com']
export const TRYBE_SALES_PAGE = '/trybe-free'

/** Where a creator joins TRYBE itself, free: MVP's referral link, the same one
 *  the dashboard's Join TRYBE button and TRYBE outreach use. */
export const TRYBE_JOIN_URL = 'https://jointrybe.com/r/HTLEJE47'

/** Where a visit to TRYBE's own domain goes, or null for any other host. Pure. */
export function trybeDomainTarget(host: string, search: string, appUrl = 'https://www.mvpaffiliate.io'): string | null {
  const h = String(host || '').toLowerCase().split(':')[0]
  if (!TRYBE_DOMAINS.includes(h)) return null
  const base = String(appUrl || 'https://www.mvpaffiliate.io').trim().replace(/\/+$/, '')
  const q = String(search || '').replace(/^\?/, '')
  return `${base}${TRYBE_SALES_PAGE}${q ? `?${q}` : ''}`
}

/** The tabs open on TRYBE MVP Free; the others show what Pro adds. Invites
 *  too (2026-12-04): the tour says brand invites are free, the Today banner
 *  and the menu count them, and they are TRYBE's own inbox read by SCOUT, so
 *  a locked Invites tab was a free feature shown as Pro. */
// Retainers joined on 2026-12-17 with Sales tracking, whose asks and answers it shares.
// Ad Watch (with the Paid link check) and Sales tracking joined on 2026-12-15 (Seb: "open all latest features to free mvp trybe users and pro").
// Match my TikTok and Match my Amazon joined on 2026-12-19 (Seb: "match my tiktok should also be open to all users",
// "open it up to all users"): no AI, SCOUT reads the member's own videos and MVP matches them.
// What's working joined on 2026-12-19 (Seb, "yes go" to: Plus gets the whole tab, Free its
// Top creators only): no AI per member. TRYBE MVP Free sees Top creators, Why the Top 100 wins
// (already open to it under Brand scripts) and what the rest is (WORKING_PLUS_PARTS); TRYBE MVP
// Plus and Pro see all of it. Top creators also has a row of its own ('creators', same day:
// "where is top creators?", "yes add both"), open on every plan.
export const FREE_TABS: readonly string[] = ['home', 'deadlines', 'samples', 'invites', 'find', 'top100', 'queue', 'sent', 'inbox', 'create', 'upload', 'week', 'analytics', 'submissions', 'brands', 'adwatch', 'attribution', 'retainers', 'filmed', 'amazonMatch', 'working', 'creators']

/** The part of What's working open on TRYBE MVP Free: Top creators in
 *  TRYBE's Top 100 (Seb, 2026-12-19). TRYBE MVP Plus and Pro see the whole tab. */
export const WORKING_FREE_PART = 'creators' as const

/** What the rest of What's working shows, said on TRYBE MVP Free where it is
 *  not open. Each is a section of components/labs/TrybeWorking that Free
 *  sees nowhere else. */
export const WORKING_PLUS_PARTS: readonly string[] = [
  'how the Top 100 videos open, with examples to watch',
  'how long they run in each category',
  'the ads TRYBE brands have run longest on Meta',
  'the hook library',
]

/** The server actions TRYBE MVP Free may call (POST). The GET that loads the
 *  page is allowed too. Everything else answers that it is on Pro. */
export const FREE_ACTIONS: ReadonlySet<string> = new Set([
  // Find brands and the brand pages
  'browse', 'star', 'pass', 'unskip', 'priorities', 'amazon_match', 'dossier', 'brand_products', 'brand_site', 'brand_top_seen',
  'directory', 'active', 'changes', 'home', 'found', 'top100', 'top_board', 'top_hooks', 'top100_hooks', 'meta_gallery',
  // What's working: the Top 100 brands' names, websites and categories from
  // MVP's copy of TRYBE, for Top creators and the category pick (a read, no AI).
  'brands_brief',
  // Why a best bet (the TRYBE home): the categories of the brands that
  // approved the member's videos, from MVP's copy of TRYBE (a read, no AI).
  'categories_of',
  // Top creators search: the days MVP saved of the Top 100 (a read, no AI).
  'creator_days',
  // The Top 100's winning templates, as the team worked them out (a read, no
  // AI): the "Why the Top 100 wins" card under Make videos (TrybeTemplates).
  'top100_templates_read',
  // A brand's public page and products on TRYBE as the member's SCOUT read
  // them (lib/trybe-public), kept for the brand page and the samples filter.
  'trybe_public',
  // Outreach: the setup, the list, sending
  'settings', 'adopt', 'import', 'shortlist', 'draft', 'edit', 'skip', 'replied', 'remove', 'reset', 'claim', 'result', 'voice_check',
  'intro_get', 'intro_upload_url', 'intro_saved', 'intro_trybe_saved', 'intro_toggle', 'intro_remove',
  // Upload videos (the note is the creator's template, uploadNote)
  'upload_note', 'kickoff_sent',
  // Earnings and My brands
  'my_stats', 'pooled', 'pool_setting', 'retainers', 'retainer_save', 'retainer_remove', 'challenges',
  // Make videos: brand scripts (capped, FREE_CAPPED) and the scripts kept
  'video_plan', 'brief_read', 'ideas', 'saved_scripts', 'script_done', 'idea_delete', 'idea_restore',
  'brand_scripts', 'top_scripts', 'hook_library', 'top_lines', 'top_scripts_seen', 'top_script_save', 'buyer_resolve', 'message_links_get',
])

/** The AI actions TRYBE MVP Free may call a few times a month, counted from the
 *  AI use MVP records under `feature` this calendar month. */
export const FREE_CAPPED: Record<string, { feature: string; monthly: number; words: string }> = {
  video_plan: { feature: 'trybe_video_plan', monthly: FREE_SCRIPTS_MONTHLY, words: 'sets of brand scripts' },
  brief_read: { feature: 'trybe_brief_read', monthly: FREE_BRIEF_READS_MONTHLY, words: 'brief reads' },
}

export type FreeVerdict = { ok: true } | { ok: false; error: string }

/** Whether TRYBE MVP Free may run this action, before any count. Pure. */
export function freeAllows(action: string): FreeVerdict {
  if (FREE_ACTIONS.has(action)) return { ok: true }
  return { ok: false, error: `${PRO_ONLY_WORDS[action] || 'This part of TRYBE'} is part of MVP Pro. TRYBE MVP Free has Find brands, your own requests, the Inbox, Upload, Earnings, the Top 100 and its top creators, and ${FREE_SCRIPTS_MONTHLY} sets of brand scripts a month.` }
}

const PRO_ONLY_WORDS: Record<string, string> = {
  match: 'Checking each brand’s fit from its website',
  suggest_reply: 'A reply written in your voice',
  kickoff: 'A message written for each brand',
  followup: 'A follow-up written for each brand',
  message_links: 'Reading what a brand sent you',
  top100_profile: 'Reading a top creator’s profile',
  intro_script: 'MVP writing the words for your intro video',
  daily_refresh: 'The daily brands',
}

/** The month's first moment in UTC, for counting a monthly allowance. Pure. */
export function monthStartUtc(now = Date.now()): string {
  const d = new Date(now)
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString()
}

/** What is left of a monthly allowance, in words for the page. Pure. */
export function freeLeftWords(left: number, monthly: number, words: string, more?: string): string {
  // `more`: what the next plan gives, said after the 1st (lib/trybe-upsell
  // capPlusLine: TRYBE MVP Plus, for a Free member while it is on sale).
  return left > 0
    ? `${left} of ${monthly} free ${words} left this month.`
    : more
      ? `Your ${monthly} free ${words} for this month are used. They come back on the 1st. ${more}`
      : `Your ${monthly} free ${words} for this month are used. They come back on the 1st, or Pro has more.`
}

/** WHAT TRYBE MVP FREE INCLUDES, SAID UP FRONT on Brand scripts (Seb,
 *  2026-11-25: "we need to make sure free users understand that 3 scripts a
 *  month is included and only 3"). Pure. */
export function freeScriptsTitle(monthly: number, plan = 'TRYBE MVP Free'): string {
  // TRYBE MVP PLUS IS SAID SOFTLY (Seb, 2026-12-20: "soften the first one,
  // 50 sets of brand scripts a month"): "and only" is for Free's 3 alone.
  if (plan !== 'TRYBE MVP Free') return `${plan} includes ${monthly} sets of brand scripts a month`
  return `${plan} includes ${monthly} sets of brand scripts a month, and only ${monthly}`
}

/** What is left, what a set is and when they come back. `left` is null when
 *  MVP could not count it (an admin's View as Free has no count). Pure. */
export function freeScriptsLine(left: number | null, monthly: number, perSet: number, more = `Pro has ${PRO_SCRIPTS_MONTHLY} sets a month.`): string {
  const what = `Each set is ${perSet} shooting scripts for one product, and writing one uses 1 of your ${monthly}.`
  const back = 'Unused sets do not carry over; you get a fresh ' + monthly + ' on the 1st of each month.'
  const pro = more
  if (left == null) return `${what} ${back} ${pro}`
  if (left <= 0) return `You have used all ${monthly} this month. Your next ${monthly} come on the 1st. ${pro}`
  return `${left} of ${monthly} left this month. ${what} ${back} ${pro}`
}

const BRAND_TOKEN = /\{\{\s*brand(?:\s*name)?\s*\}\}|\{\s*brand(?:\s*name)?\s*\}|\[\s*brand(?:\s*name)?\s*\]/gi
const GREETING = /^(hi|hello|hey|dear)\b[^\n]{0,40}$/i

/** A REQUEST FROM THE CREATOR'S OWN MESSAGE, no AI (TRYBE MVP Free): {brand},
 *  [Brand] or {{brand name}} become the brand's name; otherwise a short
 *  greeting line becomes "Hi <brand> team!", or one is put first. The rest is
 *  the creator's words, as they wrote them. Pure. */
export function templateRequest(core: string, brand: string): string {
  const name = brand.trim() || 'there'
  const text = core.replace(/\r\n/g, '\n').trim()
  if (!text) return ''
  if (BRAND_TOKEN.test(text)) { BRAND_TOKEN.lastIndex = 0; return text.replace(BRAND_TOKEN, name) }
  const lines = text.split('\n')
  const first = lines[0].trim()
  const m = first.match(GREETING)
  const hi = (w: string) => `${w[0].toUpperCase()}${w.slice(1).toLowerCase()} ${name} team!`
  if (m) return [hi(m[1]), ...lines.slice(1)].join('\n').trim()
  return `Hi ${name} team!\n\n${text}`
}

/** THE UPLOAD NOTE ON TRYBE MVP FREE: one short message for the brand's chat,
 *  from what was uploaded, no AI. The creator edits it before sending. Pure. */
export function uploadNoteTemplate(o: { brand: string; count: number; products: string[] }): string {
  const what = o.products.length ? ` for ${o.products.slice(0, 2).join(' and ')}` : ''
  const n = Math.max(1, Math.round(o.count || 1))
  return `Hi ${o.brand.trim() || 'there'} team! I just submitted ${n === 1 ? 'a new video' : `${n} new videos`}${what} on TRYBE. Let me know if you would like anything changed. Thank you!`
}
