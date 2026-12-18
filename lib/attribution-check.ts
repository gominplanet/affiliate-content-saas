// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ATTRIBUTION CHECK (Seb, 2026-12-15: "ASK EVERY BRAND HOW IT COUNTS A
// MEMBER'S SALES"). On Trybe a creator is paid when a sale is credited to
// their video, and how a sale is credited is a setting the BRAND picks for its
// program. Creators see "% of GMV" whichever it is, but the pay rule under the
// words says which (lib/trybe-pay salesCountedBy, from Seb's count of TRYBE's
// brand list on 2026-12-18), so MVP reads it for each brand first. Where the
// rule cannot say, or Meta's window is not known, MVP drafts a short, friendly
// question, the member sends it (MVP never sends for them), MVP keeps the
// answer with its date and the brand's own words, follows up when nobody
// answers, and says what it means for the member's videos.
//
// The two ways a program can count a sale. In Trybe's own words (the brand's
// commission rules, "Attribution Model: Applies to every % of GMV and $ per
// order rule in this offer", as a Trybe brand team showed it on 2026-12-18):
//   "Trybe, % of GMV: Server-side tracking. Precisely matches orders to
//    creator submissions using a 7-day last-click model. Typically lower
//    than what Meta reports."  MVP calls it Trybe attribution: the creator's
//    ad must be the very last thing the buyer clicked in 7 days.
//   "Meta, % of SALES: Matches your Meta campaign attribution. Consistent
//    with Ads Manager reporting."  MVP calls it platform attribution: Meta's
//    own count with the brand's window, often 7-day click / 1-day view, so
//    any click in the window, or a view in a day.
// The question names that setting, so the brand can answer at a glance.
//
// Everything here is pure, so it is tested (scripts/test-attribution-check).
// A label is a hint, never the recorded model; a draft carries only what MVP
// knows, never a guess; a brand is never called dishonest.

// ── WORDS ────────────────────────────────────────────────────────────────────

// per_click (Seb's count, 2026-12-18: 17 Trybe brands pay "$0.10 per click (max
// $150.00 per submission)"): paid on clicks counted from Meta, so how sales are
// credited does not change it.
export type PayBasis = 'pct_of_sales_or_gmv' | 'ad_spend' | 'per_submission' | 'per_click' | 'flat_fee' | 'mixed' | 'unknown'
export type Model = 'trybe' | 'platform' | 'not_applicable' | 'unknown' | 'no_clear_answer'
export type ReqKind = 'first' | 'confirm' | 'window' | 'gap' | 'store' | 'ad_spend' | 'reconfirm'
/** The asks that are not about how sales are counted (lib/brand-deals): a
 *  creator's own ad set and a monthly retainer. They share the requests
 *  table and its follow-ups, one open at a brand at a time, apart from the
 *  attribution question. */
export type DealKind = 'ad_set' | 'retainer'
export const DEAL_KINDS: DealKind[] = ['ad_set', 'retainer']
export const isDealKind = (k: unknown): k is DealKind => k === 'ad_set' || k === 'retainer'
export type Connected = 'yes' | 'no' | 'unknown'
export interface Store { domain: string; connected: Connected; note?: string | null }
/** Who counts the sales a brand's pay rule on Trybe pays on, read from the
 *  rule itself (lib/trybe-pay salesCountedBy): Trybe's own tracking (7-day
 *  last click), Meta's numbers, or both. Not the brand's answer, and never
 *  stored as one. */
export type TrybeCounts = 'trybe' | 'platform' | 'both'

export const MODEL_WORDS: Record<Model, string> = {
  trybe: 'Trybe attribution (last click)',
  platform: 'Platform attribution (the ad platform’s own numbers)',
  not_applicable: 'Not about sales: pays on ad spend or per video',
  unknown: 'Not known yet',
  no_clear_answer: 'No clear answer',
}
export const BASIS_WORDS: Record<PayBasis, string> = {
  pct_of_sales_or_gmv: 'a share of sales',
  ad_spend: 'a share of ad spend',
  per_submission: 'a fee per video',
  per_click: 'a fee per click on the ad',
  flat_fee: 'a flat fee',
  mixed: 'a mix of sales and fees',
  unknown: 'not read',
}

const DAY = 86_400_000
/** Days to wait for a reply before the first follow-up, then before the second. */
export const FOLLOW_UP_DAYS = [5, 7] as const
/** Days after the second follow-up before it is called no answer. */
export const NO_ANSWER_DAYS = 7
/** An answer older than this is re-confirmed, and said as maybe out of date. */
export const RECONFIRM_DAYS = 90
/** The member's own ads at a brand from which "many ads" asks the gap question. */
export const GAP_ADS = 20
/** Ads Meta shows that TRYBE does not track, from which the gap question is
 *  asked whatever the total (lib/ad-gap GAP_MIN). */
export const GAP_UNTRACKED = 5

const n = (v: number) => v.toLocaleString('en-US')
const clean = (v: unknown, max = 400) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
export const normKey = (v: unknown) => String(v ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()

// ── 1. THE PAY LISTING ───────────────────────────────────────────────────────

export interface Listing {
  basis: PayBasis
  /** The share of sales, the highest one listed. */
  pct: number | null
  perSubmission: number | null
  /** Dollars for each click on the ad running the video. */
  perClick: number | null
  flatFee: number | null
  adSpendPct: number | null
  perOrder: number | null
  /** What the words suggest about the model. Never the recorded model. */
  hint: 'platform' | null
  hintWhy: string | null
  parts: string[]
}

const money = (s: string) => { const v = parseFloat(s.replace(/,/g, '')); return Number.isFinite(v) && v > 0 ? v : null }

/** "30% of GMV (Videos) · $25.00 per submission (Videos) · 30% of GMV
 *  (Statics)" as what the program pays on. The label alone never sets the
 *  model: "% of Purchase Value" (Meta's word for revenue) is only a hint that
 *  Meta's numbers are used, and "% of GMV" says nothing since Trybe shows it
 *  for every program. Pure. */
export function parseListing(text: string | null | undefined): Listing {
  const raw = String(text || '')
  const parts = raw.split(/\s*(?:·|\||;|\n|•)\s*/).map((x) => x.trim()).filter(Boolean)
  const kinds = new Set<'sales' | 'ad_spend' | 'per_submission' | 'per_click' | 'flat_fee'>()
  let perClick: number | null = null
  let pct: number | null = null, perSubmission: number | null = null, flatFee: number | null = null, adSpendPct: number | null = null, perOrder: number | null = null
  let hint: Listing['hint'] = null, hintWhy: string | null = null
  for (const p of parts) {
    const pc = /(\d+(?:\.\d+)?)\s*%\s*(?:of\s+)?(?:the\s+)?(gmv|sales?|purchase value|revenue|ad spend|spend|media spend)/i.exec(p)
    if (pc) {
      const v = parseFloat(pc[1])
      if (/spend/i.test(pc[2])) { kinds.add('ad_spend'); adSpendPct = Math.max(adSpendPct ?? 0, v) }
      else {
        kinds.add('sales'); pct = Math.max(pct ?? 0, v)
        if (/purchase value/i.test(pc[2])) { hint = 'platform'; hintWhy = '"Purchase Value" is Meta’s word for revenue, so this program likely counts sales with Meta’s numbers' }
        if (/sales from its ads/i.test(p)) { hint = 'platform'; hintWhy = 'Trybe lists this rule as sales from the brand’s ads, which likely means Meta’s numbers' }
      }
      continue
    }
    // "$0.10 per click (max $150.00 per submission)": a fee per click; its cap is not a fee per video.
    const click = /\$\s?([\d,]+(?:\.\d+)?)\s*(?:per|\/|a)\s*(?:link\s+)?click\b/i.exec(p)
    if (click) { kinds.add('per_click'); perClick = Math.max(perClick ?? 0, money(click[1]) ?? 0) || null; continue }
    const sub = /\$\s?([\d,]+(?:\.\d+)?)\s*(?:per|\/|a)\s*(?:approved\s+)?(?:submission|video|approved video|post|content)/i.exec(p)
    if (sub) { kinds.add('per_submission'); perSubmission = Math.max(perSubmission ?? 0, money(sub[1]) ?? 0) || null; continue }
    const ord = /\$\s?([\d,]+(?:\.\d+)?)\s*(?:per|\/|a)\s*(?:order|sale|purchase)/i.exec(p)
    if (ord) { kinds.add('sales'); perOrder = money(ord[1]); continue }
    const flat = /(?:guaranteed|flat|retainer|one[\s-]?time|fixed)[^$]*\$\s?([\d,]+(?:\.\d+)?)|\$\s?([\d,]+(?:\.\d+)?)\s*(?:flat|fixed|one[\s-]?time|retainer|fee)/i.exec(p)
    if (flat) { kinds.add('flat_fee'); flatFee = money(flat[1] || flat[2] || ''); continue }
  }
  const basis: PayBasis = kinds.size > 1 ? 'mixed'
    : kinds.has('sales') ? 'pct_of_sales_or_gmv'
      : kinds.has('ad_spend') ? 'ad_spend'
        : kinds.has('per_submission') ? 'per_submission'
          : kinds.has('per_click') ? 'per_click'
          : kinds.has('flat_fee') ? 'flat_fee' : 'unknown'
  return { basis, pct, perSubmission, perClick, flatFee, adSpendPct, perOrder, hint, hintWhy, parts: parts.slice(0, 12) }
}

/** Whether how sales are counted changes what the member is paid at all. */
export const salesMatter = (b: PayBasis) => b === 'pct_of_sales_or_gmv' || b === 'mixed' || b === 'unknown'

// ── 2. THE WINDOW ────────────────────────────────────────────────────────────

export interface Window { raw: string; clickDays: number | null; viewDays: number | null; engagedView: boolean | null }

/** "7-day click, 1-day view", "7DC/1DV", "1 day click only", "28-day click
 *  and engaged-view" as days. Null when the words name no window: "standard
 *  settings" is not a window, and is never turned into one. Pure. */
export function parseWindow(text: string | null | undefined): Window | null {
  const t = String(text || '')
  const click = /(\d{1,2})[\s-]*days?[\s-]*(?:of\s+)?click/i.exec(t) || /\b(\d{1,2})\s*dc\b/i.exec(t)
  const view = /(\d{1,2})[\s-]*days?[\s-]*(?:of\s+)?view(?![\s-]*(?:through)?[\s-]*(?:not|doesn))/i.exec(t) || /\b(\d{1,2})\s*dv\b/i.exec(t)
  const engaged = /engaged[\s-]*view/i.test(t)
  const noView = /click[\s-]*only|no[\s-]*view|views?(?:[\s-]*through)? (?:do(?:es)?n['’]?t|do(?:es)? not) count/i.test(t)
  if (!click && !view && !engaged && !noView) return null
  const m = /(\d{1,2}[\s-]*days?[\s-]*click[^.;\n]{0,60})/i.exec(t)
  return {
    raw: clean(m ? m[1] : t, 120),
    clickDays: click ? Number(click[1]) : null,
    viewDays: view ? Number(view[1]) : noView ? 0 : null,
    engagedView: engaged ? true : noView ? false : null,
  }
}

/** A window in words: "7-day click, 1-day view". Pure. */
export function windowWords(w: { clickDays: number | null; viewDays: number | null; engagedView: boolean | null; raw?: string | null } | null): string | null {
  if (!w) return null
  const bits: string[] = []
  if (w.clickDays != null) bits.push(`${w.clickDays}-day click`)
  if (w.viewDays != null) bits.push(w.viewDays ? `${w.viewDays}-day view` : 'no view-through')
  if (w.engagedView) bits.push('engaged-view')
  return bits.length ? bits.join(', ') : (w.raw || null)
}

// ── 3. THE ANSWERS ───────────────────────────────────────────────────────────

export interface Answer {
  id?: string
  memberId?: string
  model: Model
  basis?: PayBasis | null
  window: Window | null
  channels: string[]
  stores: Store[]
  quote: string | null
  answeredAt: string
  supersededBy?: string | null
  shared?: boolean
}

/** A member's latest answer for a program: the one nothing superseded, newest first. */
export function latestAnswer(answers: Answer[]): Answer | null {
  return answers.filter((a) => !a.supersededBy).sort((x, y) => y.answeredAt.localeCompare(x.answeredAt))[0] ?? null
}

const SLOW = /\b(luggage|suitcase|carry[\s-]?on|travel bag|jewel(?:le)?ry|rings?|necklace|bracelet|earrings?|watch(?:es)?|mattress|furniture|sofa|couch|bed frame|appliance|e-?bike|bicycle|golf clubs?|stroller|car seat|camera|laptop|television|tv|grill|smoker|treadmill|rowing machine|hot tub|sauna|engagement)\b/i
/** A product people usually think over before buying: expensive, or a kind
 *  bought after comparing (luggage, jewelry, furniture). With last click, a
 *  sale made days later, or after the buyer clicks something else, usually
 *  is not credited. Pure. */
export function slowToBuy(o: { price?: number | null; words?: string | null }): boolean {
  if (o.price != null && o.price >= 150) return true
  return SLOW.test(String(o.words || ''))
}

// ── 4. THE DRAFTS (the member sends them; MVP never does) ────────────────────

export interface DraftFacts {
  brand: string
  program?: string | null
  contact?: string | null
  /** The member's own active ads Ad Watch found at the brand. */
  adCount?: number | null
  /** TRYBE's count of the live ads it tracks there: null for none, absent when not read. */
  trybeLive?: { count: number; unit: 'ads' | 'videos' } | null
  /** The earliest start date of those ads (YYYY-MM-DD). */
  firstStart?: string | null
  /** Sales Trybe credits, as the member reads them in Trybe, and over how many weeks. */
  creditedSales?: number | null
  weeks?: number | null
  /** The brand's other Meta pages Ad Watch saw sending people to its store. */
  otherPages?: string[]
  domain?: string | null
  /** What MVP already understands (from other creators, or the listing), to confirm. */
  understood?: { model: Model; window?: Window | null } | null
  hintWhy?: string | null
}

const hi = (contact?: string | null, mark = '!') => (clean(contact, 40) ? `Hi ${clean(contact, 40).split(' ')[0]}${mark}` : `Hi${mark === '!' ? ' there!' : ','}`)
/** The program as said in a message: its own name when it has one that is not just the brand's. */
export function programWords(brand: string, program?: string | null): string {
  const p = clean(program, 80)
  if (!p || normKey(p) === normKey(brand) || /^(default|main|standard|general)( program)?$/i.test(p)) return 'your'
  return /program$/i.test(p) ? `the ${p}` : `the ${p} program`
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "2026-12-01" as "Dec 1", never with the year. */
export function dayWords(iso: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''))
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}` : null
}
const dollars = (v: number) => `$${v >= 100 ? Math.round(v).toLocaleString('en-US') : v.toFixed(2).replace(/\.00$/, '')}`
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)

/** The model MVP understands, said the way the brand would say it. */
function understoodWords(u: { model: Model; window?: Window | null }): string {
  if (u.model === 'trybe') return 'Trybe attribution'
  const w = windowWords(u.window ?? null)
  return w ? `platform attribution (Meta’s own numbers) with a ${w} window` : 'platform attribution (Meta’s own numbers)'
}

/** One draft, in our own words (section 4). Only what MVP knows goes in. Pure. */
export function draftText(kind: ReqKind, f: DraftFacts): string {
  const brand = clean(f.brand, 80) || 'your brand'
  const prog = programWords(brand, f.program)
  const progIs = prog === 'your' ? 'your program' : prog
  switch (kind) {
    case 'first':
      return `${hi(f.contact)} Quick question so I can make the right kind of content for ${brand}: in the Trybe settings for ${progIs}, is the Attribution Model set to Meta or to Trybe (7-day last click)? And if it’s Meta, which attribution setting do you use in Ads Manager for the ads running our videos (for example 7-day click, 1-day view)? Thanks so much!`
    case 'confirm':
    case 'reconfirm': {
      const u = f.understood
      if (u && (u.model === 'trybe' || u.model === 'platform')) {
        const askWindow = u.model === 'platform' && !windowWords(u.window ?? null)
        return `${hi(f.contact)} Quick check so I can make the right kind of content for ${brand}: I understand ${progIs} uses ${understoodWords(u)}. Is that still right?${askWindow ? ' And which attribution window is set in Meta for the ads running our videos (click days, and whether view-through counts)?' : ''} Thanks so much!`
      }
      if (f.hintWhy) return `${hi(f.contact)} Quick question so I can make the right kind of content for ${brand}: ${progIs === 'your program' ? 'the program' : progIs} lists its pay as a share of Purchase Value, which usually means Meta’s own numbers. Is the Attribution Model in its Trybe settings set to Meta, or to Trybe (7-day last click)? And if it’s Meta, which attribution setting do you use for the ads running our videos (for example 7-day click, 1-day view)? Thanks so much!`
      return draftText('first', f)
    }
    case 'window':
      return `Thanks${clean(f.contact, 40) ? ` ${clean(f.contact, 40).split(' ')[0]}` : ''}! One more so I understand the numbers: which attribution window is set in Meta for those campaigns (click days, and whether view-through counts)?`
    case 'gap': {
      const said: string[] = []
      const since = dayWords(f.firstStart)
      // TRYBE's own count beside Meta's, only when it shows a gap: two facts, never a guess.
      const t = f.trybeLive
      const trybeSaid = !f.adCount || t === undefined ? ''
        : t === null ? ', while Trybe’s analytics show no live ads for us there'
          : t.unit === 'ads' && t.count < f.adCount ? `, while Trybe’s analytics show ${n(t.count)} live ${t.count === 1 ? 'ad' : 'ads'} for us there`
            : ''
      if (f.adCount) said.push(`We’re really happy to see our videos running: we count ${n(f.adCount)} active ${f.adCount === 1 ? 'ad' : 'ads'} in Meta’s Ad Library${since ? ` since ${since}` : ''}${trybeSaid}.`)
      else said.push('We’re really happy to see our videos running.')
      if (f.creditedSales != null && f.weeks) said.push(`On our side Trybe shows ${dollars(f.creditedSales)} in sales over the last ${n(f.weeks)} ${f.weeks === 1 ? 'week' : 'weeks'}, which feels low for that many ads.`)
      said.push(`Could you check whether ${progIs} uses Trybe or platform attribution, and how Meta’s purchase numbers for these ads compare?`)
      const pages = (f.otherPages ?? []).map((x) => clean(x, 60)).filter(Boolean).slice(0, 4)
      said.push(pages.length
        ? `Also, do any of our videos run from your other pages (${list(pages)}) or with links that don’t carry our Trybe link?`
        : 'Also, do any of our videos run with links that don’t carry our Trybe link?')
      return `${hi(f.contact)} ${said.join(' ')} Thanks!`
    }
    case 'store':
      return `${hi(f.contact)} I noticed some of our ads link to ${clean(f.domain, 80) || 'another store'}. Is that store connected to Trybe, so those orders are credited to the videos?`
    case 'ad_spend':
      return `${hi(f.contact)} Since ${progIs === 'your program' ? 'the program' : progIs} pays on ad spend, could you tell me how we’ll see the spend on our videos, and which of our videos are running right now?`
  }
}

/** The question in one line, for a follow-up. Pure. */
export function oneLine(kind: ReqKind, f: DraftFacts): string {
  const brand = clean(f.brand, 80) || 'your brand'
  const prog = programWords(brand, f.program)
  const progIs = prog === 'your' ? 'your program' : prog
  switch (kind) {
    case 'window': return 'which attribution window is set in Meta for the ads running our videos'
    case 'store': return `whether ${clean(f.domain, 80) || 'that store'} is connected to Trybe`
    case 'ad_spend': return 'how we’ll see the ad spend on our videos, and which are running now'
    case 'gap': return `whether ${progIs} uses Trybe or platform attribution, and how Meta’s purchase numbers for our ads compare`
    case 'confirm': case 'reconfirm':
      if (f.understood && (f.understood.model === 'trybe' || f.understood.model === 'platform')) return `whether ${progIs} still uses ${understoodWords(f.understood)}`
      return `whether ${progIs} tracks sales with Trybe attribution or platform attribution`
    default: return `whether ${progIs} tracks sales with Trybe attribution or platform attribution (and which Meta setting, if platform)`
  }
}

/** A follow-up (4.6). Pure. */
export function followUpText(kind: ReqKind, f: DraftFacts): string {
  return `${hi(f.contact, ',')} just bumping this in case it got buried: ${oneLine(kind, f)}? Thanks!`
}

// ── 5. A MESSAGE SENT, AND WHEN TO FOLLOW UP ─────────────────────────────────

export interface Request {
  id?: string
  brandKey: string
  programKey: string
  kind: ReqKind | DealKind
  status: 'drafted' | 'sent' | 'answered' | 'no_answer' | 'dismissed'
  sentAt: string | null
  lastSentAt: string | null
  followUps: number
  createdAt: string
}
export type Waiting = { state: 'drafted' } | { state: 'waiting'; days: number; dueAt: string } | { state: 'follow_up_due'; which: 1 | 2; days: number } | { state: 'no_answer'; days: number } | { state: 'closed' }

/** Where a request stands now: waiting, a follow-up due (5 days after it was
 *  sent, then 7 after the first follow-up), or no answer (7 days after the
 *  second). Pure. */
export function waitingOf(r: Request, now: number): Waiting {
  if (r.status === 'answered' || r.status === 'dismissed') return { state: 'closed' }
  if (r.status === 'no_answer') return { state: 'no_answer', days: r.sentAt ? Math.floor((now - Date.parse(r.sentAt)) / DAY) : 0 }
  if (r.status === 'drafted' || !r.sentAt) return { state: 'drafted' }
  const last = Date.parse(r.lastSentAt || r.sentAt)
  const days = Math.floor((now - Date.parse(r.sentAt)) / DAY)
  if (r.followUps >= 2) return now - last >= NO_ANSWER_DAYS * DAY ? { state: 'no_answer', days } : { state: 'waiting', days, dueAt: new Date(last + NO_ANSWER_DAYS * DAY).toISOString() }
  const wait = FOLLOW_UP_DAYS[r.followUps] * DAY
  if (now - last >= wait) return { state: 'follow_up_due', which: (r.followUps + 1) as 1 | 2, days }
  return { state: 'waiting', days, dueAt: new Date(last + wait).toISOString() }
}
/** When the next follow-up is due after one is sent at `at`. */
export function nextFollowUpAt(followUpsAfter: number, at: number): string {
  return new Date(at + (followUpsAfter >= 2 ? NO_ANSWER_DAYS : FOLLOW_UP_DAYS[followUpsAfter]) * DAY).toISOString()
}

// ── 6. ONE PROGRAM: WHAT TO ASK, WHAT IS WRONG, WHAT IT MEANS ────────────────

export interface AdFacts {
  /** The member's own active ads at the brand (Ad Watch). */
  active: number
  firstStart: string | null
  /** Ads with the member's name whose link carries no Trybe ID. */
  withoutId: number
  /** Store domains the member's ads link to. */
  domains: string[]
  otherPages: string[]
  /** The member marked the brand's store as not connected in Ad Watch. */
  notConnected: boolean
  paysOnSpend: boolean
  /** TRYBE's own count of the live ads it tracks at the brand (lib/ad-gap,
   *  its Analytics, last 30 days): null when it tracks none, absent when
   *  TRYBE was not read. */
  trybe?: { count: number; unit: 'ads' | 'videos' } | null
}

/** Meta's ads at the brand beyond the ones TRYBE tracks, when both count ads;
 *  null when that cannot be said. Pure. */
export function untrackedOf(ads: AdFacts | null | undefined): number | null {
  if (!ads || ads.trybe === undefined) return null
  if (ads.trybe === null) return ads.active
  return ads.trybe.unit === 'ads' ? Math.max(0, ads.active - ads.trybe.count) : null
}

export interface ProgramIn {
  brandKey: string
  brandName: string
  programKey: string
  programName: string | null
  listing: Listing
  joinedAt: string | null
  submitted: number | null
  words?: string | null
  price?: number | null
  ads: AdFacts | null
  mine: Answer[]
  requests: Request[]
  pooled: Pooled | null
  /** What the brand's pay rule on Trybe says counts its sales; null when it
   *  has no sales rule or MVP has no copy of it. */
  trybeCounts?: TrybeCounts | null
}

/** What the model is: the brand's own answer to the member first, then what
 *  its pay rule on Trybe says, then what other members were told. Members'
 *  answers still add Meta's window when they agree with the rule. Pure. */
export function modelOf(p: ProgramIn): { model: Model; window: Window | null; from: 'mine' | 'trybe' | 'pooled' | null } {
  const a = latestAnswer(p.mine)
  if (a && a.model !== 'unknown') return { model: a.model, window: a.window, from: 'mine' }
  const pooled = p.pooled && p.pooled.model !== 'unknown' && p.pooled.model !== 'no_clear_answer' ? p.pooled : null
  const tc = p.trybeCounts === 'trybe' || p.trybeCounts === 'platform' ? p.trybeCounts : null
  if (tc) return { model: tc, window: tc === 'platform' && pooled?.model === 'platform' ? pooled.window : null, from: 'trybe' }
  if (pooled) return { model: pooled.model, window: pooled.window, from: 'pooled' }
  return { model: 'unknown', window: null, from: null }
}
const knownModel = modelOf

/** What the brand's pay rule on Trybe says, in words for its card. Pure. */
export function trybeCountsWords(tc: TrybeCounts, brand: string): string {
  const b = clean(brand, 80) || 'This brand'
  if (tc === 'trybe') return `Trybe attribution, 7-day last click: ${b}\u2019s sales rule on Trybe is tracked by Trybe itself, so a sale counts when your ad is the last thing the buyer clicked within 7 days.`
  if (tc === 'platform') return `Platform attribution: ${b}\u2019s sales rule on Trybe is counted with Meta\u2019s own numbers. The window (for example 7-day click, 1-day view) is set in Meta, so Trybe\u2019s rule does not show it.`
  return `${b}\u2019s rules on Trybe count some sales with Trybe attribution (7-day last click) and some with Meta\u2019s numbers. Ask which applies to your videos.`
}

export function basisOf(p: ProgramIn): PayBasis {
  const a = latestAnswer(p.mine)
  if (a?.basis && a.basis !== 'unknown') return a.basis
  if (p.ads?.paysOnSpend) return 'ad_spend'
  return p.listing.basis
}

/** The store domains the member's ads link to that the answer does not say
 *  are connected to Trybe. */
export function unconfirmedStores(p: ProgramIn): string[] {
  const a = latestAnswer(p.mine)
  const said = new Map((a?.stores ?? []).map((s) => [s.domain.replace(/^www\./, '').toLowerCase(), s.connected]))
  return (p.ads?.domains ?? []).map((d) => d.replace(/^www\./, '').toLowerCase()).filter((d) => !said.has(d))
}

export interface Ask { kind: ReqKind; why: string; trigger: 'joined' | 'before-first-video' | 'ads-running' | 'gap' | 'store' | 'window' | 'reconfirm' | 'pooled' | 'hint' | 'ad-spend' | 'trybe-data' }

/** The message to draft for a program now, or null (section 3). One message
 *  per brand at a time: `openAtBrand` is true while one is drafted or waiting
 *  for a reply there. Pure. */
export function planAsk(p: ProgramIn, now: number, openAtBrand: boolean): Ask | null {
  if (openAtBrand) return null
  // An answer that did not say the model still counts for its stores and
  // window, but the model is still asked about.
  const answered = latestAnswer(p.mine)
  const mine = answered && answered.model !== 'unknown' ? answered : null
  const basis = basisOf(p)
  const brand = p.brandName
  const ads = p.ads
  if (mine) {
    if (mine.model === 'platform' && !windowWords(mine.window) && !p.requests.some((r) => r.kind === 'window' && r.status !== 'dismissed' && Date.parse(r.createdAt) >= Date.parse(mine.answeredAt) - DAY)) return { kind: 'window', trigger: 'window', why: `${brand} uses platform attribution but did not say which window.` }
    const store = unconfirmedStores(p)[0]
    if (store && salesMatter(basis)) return { kind: 'store', trigger: 'store', why: `Your ads at ${brand} link to ${store}, and ${brand} has not said whether it is connected to Trybe.` }
    if (now - Date.parse(mine.answeredAt) >= RECONFIRM_DAYS * DAY) return { kind: 'reconfirm', trigger: 'reconfirm', why: `${brand} answered ${Math.floor((now - Date.parse(mine.answeredAt)) / DAY)} days ago; brands change this setting.` }
    return null
  }
  if (basis === 'ad_spend') return { kind: 'ad_spend', trigger: 'ad-spend', why: `${brand} pays on ad spend, so ask how you will see the spend.` }
  if (basis === 'per_submission' || basis === 'per_click' || basis === 'flat_fee') return null
  const untracked = untrackedOf(ads)
  if (ads && untracked != null && untracked >= GAP_UNTRACKED) return { kind: 'gap', trigger: 'gap', why: `Meta shows ${n(ads.active)} of your ads running at ${brand}, and TRYBE tracks ${ads.trybe ? n(ads.trybe.count) : 'none'} of them. How it counts sales is not known.` }
  if (ads && ads.active >= GAP_ADS) return { kind: 'gap', trigger: 'gap', why: `Ad Watch sees ${n(ads.active)} of your ads running at ${brand}, and how it counts sales is not known.` }
  const store = ads?.notConnected ? unconfirmedStores(p)[0] ?? null : null
  if (store) return { kind: 'store', trigger: 'store', why: `You marked a store of ${brand}’s as not connected to Trybe.` }
  const k = knownModel(p)
  // Trybe's own rule settles it: Trybe's tracking has one window (7-day last
  // click), so nothing to ask; Meta's numbers leave the window to ask about.
  if (k.from === 'trybe' && k.model === 'trybe') return null
  if (k.from === 'trybe' && k.model === 'platform') {
    const w = windowWords(k.window)
    return { kind: 'confirm', trigger: 'trybe-data', why: w
      ? `${brand}’s sales rule on Trybe is counted with Meta’s numbers, and other members say its window is ${w}. Confirm it for your program.`
      : `${brand}’s sales rule on Trybe is counted with Meta’s numbers, and the window it uses in Meta is not known.` }
  }
  if (k.from === 'pooled') return { kind: 'confirm', trigger: 'pooled', why: `Other creators say ${brand} uses ${MODEL_WORDS[k.model].toLowerCase()}. Confirm it for your program.` }
  if (p.listing.hint && p.trybeCounts !== 'both') return { kind: 'confirm', trigger: 'hint', why: p.listing.hintWhy || 'The listing hints at Meta’s numbers.' }
  if (ads && ads.active > 0) return { kind: 'first', trigger: 'ads-running', why: `Ad Watch sees ${n(ads.active)} of your ${ads.active === 1 ? 'ad' : 'ads'} running at ${brand}, and how it counts sales is not known.` }
  if (!p.submitted) return { kind: 'first', trigger: 'before-first-video', why: `You haven’t asked ${brand} how it counts sales yet, and you have not sent it a video.` }
  return { kind: 'first', trigger: 'joined', why: `You work with ${brand}, and how it counts sales is not known.` }
}

/** The facts a draft is filled with, from what MVP knows about the program. */
export function draftFactsOf(p: ProgramIn, extra: Partial<DraftFacts> = {}): DraftFacts {
  const k = knownModel(p)
  return {
    brand: p.brandName, program: p.programName,
    adCount: p.ads?.active || null, trybeLive: p.ads?.trybe, firstStart: p.ads?.firstStart ?? null, otherPages: p.ads?.otherPages ?? [],
    domain: unconfirmedStores(p)[0] ?? p.ads?.domains[0] ?? null,
    understood: k.model === 'trybe' || k.model === 'platform' ? { model: k.model, window: k.window } : null,
    hintWhy: p.listing.hintWhy,
    ...extra,
  }
}

export type FlagKind = 'no-answer' | 'no-clear-answer' | 'store-not-tracked' | 'links-without-id' | 'platform-no-window' | 'slow-to-buy' | 'differs-from-trybe'
export interface Flag { kind: FlagKind; red: boolean; text: string; next: string }

/** What is wrong, said as facts, never as the brand being dishonest (section 7). Pure. */
export function flagsOf(p: ProgramIn, now: number): Flag[] {
  const out: Flag[] = []
  const brand = p.brandName
  const mine = latestAnswer(p.mine)
  const basis = basisOf(p)
  const k = knownModel(p)
  const lastAsk = [...p.requests].sort((x, y) => y.createdAt.localeCompare(x.createdAt))[0]
  if (!mine && lastAsk && waitingOf(lastAsk, now).state === 'no_answer') {
    out.push({ kind: 'no-answer', red: true, text: `${brand} has not said how it counts sales after your question and two follow-ups.`, next: 'A brand that will not say how sales are credited is worth being careful with. Ask once more in a different place (email or the group chat), and weigh how much work you put in until it answers.' })
  }
  // The brand's answer and its rule on Trybe disagree: said as two facts, never as the brand being wrong.
  const tc = p.trybeCounts
  if (mine && (mine.model === 'trybe' || mine.model === 'platform') && (tc === 'trybe' || tc === 'platform') && mine.model !== tc) {
    out.push({ kind: 'differs-from-trybe', red: false, text: `${brand} told you ${mine.model === 'trybe' ? 'Trybe attribution' : 'platform attribution (Meta’s numbers)'}${dayWords(mine.answeredAt) ? ` on ${dayWords(mine.answeredAt)}` : ''}, and its sales rule on Trybe is counted ${tc === 'trybe' ? 'by Trybe (7-day last click)' : 'with Meta’s numbers'}.`, next: `The setting may have changed since. Ask ${brand} to check the Attribution Model in its Trybe settings.` })
  }
  if (mine?.model === 'no_clear_answer') out.push({ kind: 'no-clear-answer', red: true, text: `${brand} answered, but not clearly how it counts sales.`, next: 'Ask the plain question again: Trybe attribution or platform attribution?' })
  const notTracked = (mine?.stores ?? []).filter((s) => s.connected === 'no')
  if (notTracked.length) {
    out.push({ kind: 'store-not-tracked', red: true, text: `An ad store isn’t tracked: ${list(notTracked.map((s) => s.domain))} ${notTracked.length === 1 ? 'is' : 'are'} not connected to Trybe, so orders there are not credited to your videos on their own.${notTracked.map((s) => s.note ? ` ${brand}: ${clean(s.note, 160)}` : '').join('')}`, next: `Check those orders are credited${notTracked.some((s) => s.note) ? ' as the brand said' : ''}, and ask ${brand} to connect the store to Trybe.` })
  } else if (p.ads?.notConnected && salesMatter(basis)) {
    out.push({ kind: 'store-not-tracked', red: true, text: `You marked ${brand}’s store as not connected to Trybe in Ad Watch.`, next: `Ask ${brand} whether those orders are credited, and how.` })
  }
  if (k.model === 'trybe' && p.ads && p.ads.withoutId > 0 && basis !== 'ad_spend') {
    out.push({ kind: 'links-without-id', red: true, text: `${brand} counts sales with Trybe attribution, but ${n(p.ads.withoutId)} of your ${p.ads.withoutId === 1 ? 'ad links does' : 'ad links do'} not carry your Trybe link, so those sales cannot be credited to you.`, next: `Ask ${brand} to relaunch ${p.ads.withoutId === 1 ? 'it' : 'them'} with your Trybe link.` })
  }
  if (k.model === 'platform' && !windowWords(k.window)) {
    const windowAsk = p.requests.find((r) => r.kind === 'window')
    const gaveUp = !!windowAsk && waitingOf(windowAsk, now).state === 'no_answer'
    out.push({ kind: 'platform-no-window', red: gaveUp, text: gaveUp ? `${brand} uses platform attribution but has not said which window, after a follow-up question.` : `${brand} uses platform attribution; the window is not known yet.`, next: gaveUp ? 'Without the window you cannot tell which sales should count. Ask again, or weigh how much work you put in.' : 'Ask which attribution window is set in Meta.' })
  }
  if (k.model === 'trybe' && slowToBuy({ price: p.price, words: p.words })) {
    out.push({ kind: 'slow-to-buy', red: false, text: `${brand} uses Trybe attribution (last click) on a product people usually think over. That is not wrong, but a sale made days later, or after the buyer clicks something else, usually won’t count.`, next: 'Make videos that give a reason to tap now, and expect Trybe to credit fewer sales than the brand sees.' })
  }
  return out
}

// ── 7. WHAT IT MEANS FOR THE MEMBER'S VIDEOS (section 8) ─────────────────────

export interface Advice { title: string; points: string[] }

/** Guidance for the member's videos from how the program counts and pays.
 *  Guidance only, never a promise of earnings. Pure. */
export function adviceFor(model: Model, basis: PayBasis, ads?: { active: number; brand: string } | null): Advice | null {
  const out: Advice[] = []
  if (basis === 'ad_spend') out.push({ title: 'Pays on ad spend', points: ['The brand chooses which videos to put money behind, so make many distinct hooks and angles: more videos picked means more spend.'] })
  else if (basis === 'per_submission' || basis === 'flat_fee') out.push({ title: 'Pays per video', points: ['Volume and delivering exactly what the brief asks matter most here.'] })
  else if (basis === 'per_click') out.push({ title: 'Pays per click', points: ['Each click on the ad running your video pays, whoever buys, so a clear reason to tap, early in the video, matters most.', 'Clicks come only while the brand keeps running your video as an ad, up to its most per video.'] })
  if (salesMatter(basis)) {
    if (model === 'trybe') out.push({ title: 'Trybe attribution: the click is what pays', points: [
      'Give people a reason to tap now, early in the video.',
      'Show the product early, and name a specific offer when the brand allows one.',
      'Close with a clear "tap the link" style ending.',
      'Pure awareness pieces earn less here: the buyer has to click your ad last.',
    ] })
    else if (model === 'platform') out.push({ title: 'Platform attribution: views and later buys can count', points: [
      'Story-led and awareness videos can earn too, depending on the window.',
      'A strong hook that holds attention matters most.',
    ] })
  }
  if (!out.length) return null
  const any = ads && ads.active > 0 ? `${ads.brand} runs ${n(ads.active)} of your ${ads.active === 1 ? 'ad' : 'ads'} on Meta right now (Ad Watch).` : null
  const points = out.flatMap((a) => a.points)
  points.push('Brands with steady ad budgets keep spend behind a video; small brands can cut spend without telling creators, so the same video earns less predictably.')
  if (any) points.push(any)
  return { title: out.map((a) => a.title).join(' · '), points }
}

// ── 8. WHAT EVERY MEMBER KNOWS TOGETHER (section 6) ──────────────────────────

export interface Pooled {
  model: Model
  window: Window | null
  basis: PayBasis | null
  stores: Store[]
  reports: number
  latestAt: string
  conflict: boolean
  /** Each different answer with its date, newest first, when they disagree. */
  history: Array<{ model: Model; window: string | null; at: string }>
  stale: boolean
}

/** Every sharing member's latest answer for one program, pooled: only facts
 *  about the brand (model, window, stores, pay basis, date), never who asked,
 *  what they earn or the brand contact's name. Pure. */
export function pooledFacts(answers: Answer[], now: number): Pooled | null {
  const byMember = new Map<string, Answer>()
  answers.forEach((a, i) => {
    if (a.supersededBy || a.shared === false || a.model === 'unknown') return
    const k = a.memberId || a.id || `#${i}`
    const had = byMember.get(k)
    if (!had || a.answeredAt > had.answeredAt) byMember.set(k, a)
  })
  const all = Array.from(byMember.values()).sort((x, y) => y.answeredAt.localeCompare(x.answeredAt))
  if (!all.length) return null
  const latest = all[0]
  const models = new Set(all.map((a) => a.model).filter((m) => m === 'trybe' || m === 'platform'))
  const agree = all.filter((a) => a.model === latest.model)
  const stores = new Map<string, Store>()
  for (const a of [...all].reverse()) for (const s of a.stores) stores.set(s.domain.replace(/^www\./, '').toLowerCase(), { domain: s.domain.replace(/^www\./, '').toLowerCase(), connected: s.connected })
  const seen = new Set<string>()
  const history: Pooled['history'] = []
  for (const a of all) {
    const key = `${a.model}|${windowWords(a.window) ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    history.push({ model: a.model, window: windowWords(a.window), at: a.answeredAt })
  }
  return {
    model: latest.model, window: latest.window ?? agree.find((a) => a.window)?.window ?? null, basis: latest.basis ?? null,
    stores: Array.from(stores.values()), reports: agree.length, latestAt: latest.answeredAt,
    conflict: models.size > 1, history: models.size > 1 ? history : [],
    stale: now - Date.parse(latest.answeredAt) >= RECONFIRM_DAYS * DAY,
  }
}

const monthYear = (iso: string) => { const d = new Date(iso); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` }
/** "Attribution: Trybe attribution (last click). Reported by 3 creators,
 *  latest Dec 2026. Stores: kingsloot.com ✓". A date, not copy, so the year
 *  is said. Pure. */
export function factLine(p: Pooled): { model: string; reported: string; stores: string | null; stale: boolean; conflict: string | null } {
  const w = p.model === 'platform' ? windowWords(p.window) : null
  return {
    model: `${MODEL_WORDS[p.model]}${w ? `, ${w}` : ''}`,
    reported: `Reported by ${n(p.reports)} ${p.reports === 1 ? 'creator' : 'creators'}, latest ${monthYear(p.latestAt)}${p.stale ? ' (may be out of date)' : ''}.`,
    stores: p.stores.length ? p.stores.map((s) => `${s.domain} ${s.connected === 'yes' ? '✓' : s.connected === 'no' ? '✗ not tracked' : '?'}`).join(', ') : null,
    stale: p.stale,
    conflict: p.conflict ? p.history.map((h) => `${monthYear(h.at)}: ${h.model === 'trybe' ? 'Trybe' : h.model === 'platform' ? `platform${h.window ? `, ${h.window}` : ''}` : MODEL_WORDS[h.model]}`).join(' / ') : null,
  }
}

// ── 9. READING THE BRAND'S REPLY (section 5) ─────────────────────────────────

export interface ReplyRead {
  model: Model
  basis: PayBasis | null
  window: Window | null
  channels: string[]
  stores: Store[]
  quote: string
  role: string | null
  unclear: string | null
}

const PLATFORM_CUE = /\b(meta|facebook|fb|ads? manager|platform attribution|platform's|platform’s|tiktok's|tiktok’s|applovin|view[\s-]*through|\d{1,2}[\s-]*day[\s-]*click)\b/i
const TRYBE_CUE = /\b(trybe(?:'s|’s)?\s+(?:attribution|tracking|tracks|pixel|links?|tracker|numbers|model|setting)|(?:set|switched|changed) to trybe|attribution model (?:is |set to )?trybe|(?:tracked|counted|credited) (?:by|through|with|in) trybe|trybe attribution|server[\s-]*side|last[\s-]*click)\b/i
const DOMAIN = /\b((?:[a-z0-9-]+\.)+(?:com|co|shop|store|net|io|us|ca|co\.uk|au))\b/gi

/** The reply read by rules: the fallback when the AI read fails, and the
 *  check on it. A reply naming neither way is "unknown", never a guess. Pure. */
export function ruleRead(text: string): ReplyRead {
  const t = String(text || '')
  const p = PLATFORM_CUE.test(t), tr = TRYBE_CUE.test(t)
  const spend = /\bad[\s-]*spend\b/i.test(t) && /\bpa(y|ys|id)\b/i.test(t)
  const model: Model = spend ? 'not_applicable' : p && !tr ? 'platform' : tr && !p ? 'trybe' : 'unknown'
  const stores: Store[] = []
  for (const m of t.matchAll(DOMAIN)) {
    const d = m[1].toLowerCase().replace(/^www\./, '')
    if (/(facebook|instagram|tiktok|trybe|meta|google)\./.test(d) || stores.some((s) => s.domain === d)) continue
    // The sentence the domain is in, so "x.com is not connected. y.com is." reads each on its own.
    const at = m.index ?? 0, endAt = at + m[0].length
    const from = Math.max(...['. ', '! ', '? ', '\n'].map((b) => t.lastIndexOf(b, at)), -1) + 1
    const ends = ['. ', '! ', '? ', '\n'].map((b) => t.indexOf(b, endAt)).filter((i) => i >= 0)
    const near = t.slice(from, ends.length ? Math.min(...ends) : t.length)
    const connected: Connected = /\b(not|isn['’]?t|aren['’]?t|no longer)\b[^.]{0,30}\b(connected|tracked|linked|integrated)\b|\bby hand\b|\bmanually\b/i.test(near) ? 'no' : /\b(is|are)\s+(connected|tracked|linked|integrated)\b/i.test(near) ? 'yes' : 'unknown'
    stores.push({ domain: d, connected })
  }
  const channels = [/\b(meta|facebook|instagram|fb)\b/i.test(t) ? 'Meta' : '', /\btiktok\b/i.test(t) ? 'TikTok' : '', /\bapplovin\b/i.test(t) ? 'AppLovin' : ''].filter(Boolean)
  return {
    model, basis: spend ? 'ad_spend' : null, window: parseWindow(t), channels, stores, quote: clean(t, 1200), role: null,
    unclear: model === 'unknown' ? (p && tr ? 'The reply mentions both Trybe and Meta.' : 'The reply does not say Trybe attribution or platform attribution.') : null,
  }
}

const MODELS: Model[] = ['trybe', 'platform', 'not_applicable', 'unknown', 'no_clear_answer']
const BASES: PayBasis[] = ['pct_of_sales_or_gmv', 'ad_spend', 'per_submission', 'per_click', 'flat_fee', 'mixed', 'unknown']

/** The AI's read of a reply, checked against the reply itself: a window only
 *  when its numbers are in the reply ("standard settings" is no window), a
 *  store only when its domain is, a quote only from the reply's own words.
 *  Anything the AI sent that is not one of the fields is dropped. Pure. */
export function checkReplyRead(ai: unknown, text: string): ReplyRead {
  const rules = ruleRead(text)
  if (!ai || typeof ai !== 'object') return rules
  const r = ai as Record<string, unknown>
  const model: Model = MODELS.includes(r.attribution_model as Model) ? r.attribution_model as Model : rules.model
  const basis: PayBasis | null = BASES.includes(r.pay_basis as PayBasis) ? r.pay_basis as PayBasis : rules.basis
  const lower = text.toLowerCase()
  const digits = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 90 && new RegExp(`\\b${v}\\b`).test(text) ? v : null)
  const wRaw = clean(r.platform_window_raw, 120)
  let window: Window | null = null
  const fromRule = rules.window
  const click = digits(r.click_days), view = digits(r.view_days)
  if (click != null || view != null || fromRule) {
    window = { raw: wRaw || fromRule?.raw || '', clickDays: click ?? fromRule?.clickDays ?? null, viewDays: view ?? fromRule?.viewDays ?? null, engagedView: r.engaged_view === true && /engaged/i.test(text) ? true : fromRule?.engagedView ?? null }
  }
  const stores: Store[] = []
  for (const s of Array.isArray(r.stores) ? r.stores : []) {
    if (!s || typeof s !== 'object') continue
    const d = clean((s as Record<string, unknown>).domain, 120).toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '')
    if (!d || !lower.includes(d) || stores.some((x) => x.domain === d)) continue
    const c = (s as Record<string, unknown>).connected
    stores.push({ domain: d, connected: c === 'yes' || c === 'no' ? c : 'unknown', note: clean((s as Record<string, unknown>).note, 200) || null })
  }
  for (const s of rules.stores) if (!stores.some((x) => x.domain === s.domain)) stores.push(s)
  const q = clean(r.quote, 1200)
  const quote = q && lower.replace(/\s+/g, ' ').includes(q.toLowerCase().slice(0, 60)) ? q : rules.quote
  const channels = (Array.isArray(r.channels) ? r.channels : []).map((c) => clean(c, 20)).filter((c) => ['Meta', 'TikTok', 'AppLovin', 'Other'].includes(c))
  return {
    model, basis, window, channels: channels.length ? channels : rules.channels, stores, quote,
    role: clean(r.answered_by_role, 60) || null,
    unclear: model === 'unknown' || model === 'no_clear_answer' ? (clean(r.unclear_reason, 200) || rules.unclear) : null,
  }
}

/** The instructions for the one AI call that reads a brand's reply. */
export const REPLY_SYSTEM = `You read a brand's reply to a creator who asked how the brand's Trybe program counts the creator's sales. Return only JSON with these fields:
{"attribution_model": "trybe" | "platform" | "not_applicable" | "unknown" | "no_clear_answer",
 "pay_basis": "pct_of_sales_or_gmv" | "ad_spend" | "per_submission" | "per_click" | "flat_fee" | "mixed" | "unknown",
 "platform_window_raw": string or null, "click_days": integer or null, "view_days": integer or null, "engaged_view": true | false | null,
 "channels": array of "Meta" | "TikTok" | "AppLovin" | "Other",
 "stores": array of {"domain": string, "connected": "yes" | "no" | "unknown", "note": string or null},
 "quote": the brand's own sentence that answers the question, copied exactly,
 "answered_by_role": string or null, "unclear_reason": string or null}
Rules:
- "trybe": the brand says Trybe's tracking, Trybe attribution, Trybe links or pixel, server-side, last click, or that the Attribution Model in its Trybe commission rules is set to Trybe.
- "platform": the brand says sales are counted with Meta's (or another ad platform's) own numbers, Ads Manager, a click or view window, or that the Attribution Model in its Trybe commission rules is set to Meta.
- "not_applicable": the program pays on ad spend or per video, so sales are not counted for pay.
- "unknown": the reply does not say which. "no_clear_answer": the brand answered but avoided saying how sales are counted.
- Never guess a window: click_days and view_days only when the numbers are in the reply. "Standard settings" or "default" is not a window: leave them null.
- A store is connected "no" when the reply says it is not connected, not tracked, or its orders are credited by hand; put that in its note.
- Copy nothing that is not in the reply.`
