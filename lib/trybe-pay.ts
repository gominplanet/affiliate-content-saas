// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHAT A VIDEO PAYS (Seb, 2026-10-14, after Rob's Oink Suite video: "build
// all 4"). Oink turns TRYBE's payout terms into one dollar figure per
// approved video; this does the same, the honest way:
//
//   1. TRYBE's own pay lines, read from the brand's entry. TRYBE's page code
//      writes each rule as displayValue + displayLabel ("15%" "of GMV") or a
//      displayText, and MVP read only text/label/description before, so most
//      brands had no pay at all. Every way TRYBE pays is read: a flat fee per
//      video, % of sales (GMV), % of ad spend, a fee per order, a guaranteed
//      retainer ("Guaranteed $500 this period if you submit 10 videos"), a
//      bonus, and a cap ("up to $100").
//   2. One figure per approved video, from the best source there is: what
//      YOU earned per approved video with the brand, then what MVP members
//      earned (pooled, never one member), then the fixed part of its terms.
//      A % of sales or ad spend is never turned into a guessed dollar amount:
//      it is said as "plus 15% of sales", and a brand that pays only that way
//      reads "depends on sales", never $0. Terms MVP cannot read say so.
//
// This is for the creator's own choice of brands. It never goes into a
// message to a brand: on TRYBE the brand sets the pay. Pure, so it is tested
// (scripts/test-trybe-pay).

import { readPay, type PayRead } from '@/lib/trybe-outreach'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const clean = (v: unknown, max = 160): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : typeof v === 'number' && Number.isFinite(v) ? String(v) : '')

/** One pay rule's words, the way TRYBE's own page shows it. Pure. */
export function ruleText(r: unknown): string {
  if (typeof r === 'string') return clean(r)
  if (!isObj(r)) return ''
  const value = clean(r.displayValue), label = clean(r.displayLabel)
  if (value && label) return `${value} ${label}`
  return clean(r.displayText) || value || clean(r.text) || clean(r.label) || clean(r.description) || clean(r.title)
}

// ── TRYBE'S PAY RULES AS IT SENDS THEM NOW ──────────────────────────────────
// Seb's check, 2026-11-06: 0 of 8,354 brands had a pay line in MVP's copy.
// TRYBE's brand list carries each brand's pay under program.rules, one rule
// per way it pays (FLAT_PER_APPROVED_SUBMISSION, PERCENTAGE_GMV,
// META_ANALYTICS, FLAT_PER_ORDER), each with its own words (displayText:
// "$100.00 per submission", "15% of GMV"), and MVP looked everywhere else.
// One brand in five pays in another currency (AUD, EUR, GBP, CAD and more).

/** About how many US dollars one unit of each currency is worth (2026-11).
 *  Only to put brands side by side: every converted figure says "about", and
 *  the brand's own amount is kept next to it. */
export const USD_PER: Record<string, number> = {
  USD: 1, AUD: 0.66, CAD: 0.72, EUR: 1.08, GBP: 1.27, NZD: 0.59, SEK: 0.095, NOK: 0.092, DKK: 0.145, CHF: 1.13,
  JPY: 0.0066, INR: 0.012, ZAR: 0.055, MXN: 0.054, PLN: 0.25, AED: 0.272, ILS: 0.27, PHP: 0.017, MAD: 0.1, TRY: 0.029,
}
// Only signs no other currency shares: a "$" in "C$" or "A$" would read as dollars.
const SIGN: Record<string, string> = { EUR: '€', GBP: '£', JPY: '¥', INR: '₹' }
const amountWords = (n: number) => (n >= 100 ? Math.round(n).toLocaleString('en-US') : n.toFixed(2).replace(/\.00$/, ''))

/** The brand's currency on TRYBE (brand.currency), USD when it does not say. Pure. */
export function payCurrency(raw: unknown): string {
  const brand = isObj(raw) && isObj(raw.brand) ? raw.brand : null
  const c = brand && typeof brand.currency === 'string' ? brand.currency.trim().toUpperCase() : ''
  return /^[A-Z]{3}$/.test(c) ? c : 'USD'
}

/** Each active rule under program.rules, in words MVP's pay reader takes. A
 *  flat amount in another currency is said in that currency with about how
 *  many dollars ("100 CAD per approved video (about $72)"), so it is never
 *  read as dollars; a currency MVP has no rate for is said without dollars
 *  and stays out of the dollar figure. A percent is the same in any
 *  currency, so TRYBE's own words are kept. Pure. */
export function programRuleLines(raw: unknown): string[] {
  if (!isObj(raw)) return []
  const program = isObj(raw.program) ? raw.program : null
  const rules = program && Array.isArray(program.rules) ? program.rules : []
  const cur = payCurrency(raw)
  const out: string[] = []
  for (const r of rules.slice(0, 12)) {
    if (!isObj(r) || r.isActive === false) continue
    const type = String(r.type || '').toUpperCase()
    const n = parseFloat(String(r.value ?? '').replace(/,/g, ''))
    const amount = Number.isFinite(n) && n > 0 ? n : null
    const perOrder = type === 'FLAT_PER_ORDER'
    const flat = type === 'FLAT_PER_APPROVED_SUBMISSION' || perOrder
    if (flat && amount != null && cur !== 'USD') {
      const what = perOrder ? 'per order' : 'per approved video'
      const local = SIGN[cur] ? `${SIGN[cur]}${amountWords(amount)}` : `${amountWords(amount)} ${cur}`
      const rate = USD_PER[cur]
      out.push(rate ? `${local} ${what} (about $${amountWords(amount * rate)})` : `${local} ${what}, not counted in dollars`)
      continue
    }
    const words = ruleText(r)
    if (words) { out.push(words); continue }
    if (amount == null) continue
    if (type === 'FLAT_PER_APPROVED_SUBMISSION') out.push(`$${amountWords(amount)} per approved video`)
    else if (perOrder) out.push(`$${amountWords(amount)} per order`)
    else if (type === 'PERCENTAGE_GMV') out.push(`${amount}% of GMV`)
    // META_ANALYTICS is pay read from the brand's Meta numbers, by its metric
    // (Seb's count, 2026-12-18, of 3,197 brands with such a rule): a share of
    // purchase value (1,875), of ad spend (1,160), a fee per purchase (146),
    // per click (17), per 1K impressions (14), per trial (10) or per custom
    // event. Trybe writes the words, so this is only for a rule without any.
    else if (type === 'META_ANALYTICS') out.push(/click/i.test(String(r.metricType || '')) ? `$${amountWords(amount)} per click` : `${amount}% of sales from its ads`)
  }
  return out
}

// ── WHO COUNTS ITS SALES: TRYBE OR META (Seb, 2026-12-18) ───────────────────
// A Trybe brand team showed the brand-side setting on 2026-12-18: "Attribution
// Model: Applies to every % of GMV and $ per order rule in this offer", either
// "Trybe | % of GMV: Server-side tracking ... a 7-day last-click model" or
// "Meta | % of SALES: Matches your Meta campaign attribution". Creators see
// the same "% of GMV" words either way, but the rule underneath differs, and
// Seb's count of TRYBE's brand list the same day shows it: PERCENTAGE_GMV
// (7,523 brands) and FLAT_PER_ORDER (201) are counted by Trybe; META_ANALYTICS
// with a purchase value metric (1,875 brands, words still "% of GMV") or
// "conversions" ($ per purchase, 146) are counted from Meta. A share of ad
// spend, a fee per video, per click or per impression is no sale, so it says
// nothing here. Meta's window (7-day click, 1-day view) is set in Meta and is
// not in the rule.
export type SalesCountedBy = 'trybe' | 'platform' | 'both'

/** Who counts the sales a brand's active rules pay on: 'trybe' (Trybe's own
 *  tracking, 7-day last click), 'platform' (Meta's numbers), 'both', or null
 *  when no rule pays on sales. Takes program.rules. Pure. */
export function salesCountedBy(rules: unknown): SalesCountedBy | null {
  if (!Array.isArray(rules)) return null
  let trybe = false, meta = false
  for (const r of rules.slice(0, 24)) {
    if (!isObj(r) || r.isActive === false || r.deactivatedAt) continue
    const type = String(r.type || '').toUpperCase()
    const metric = String(r.metricType || '').toLowerCase()
    if (type === 'PERCENTAGE_GMV' || type === 'FLAT_PER_ORDER') trybe = true
    else if (type === 'META_ANALYTICS' && (/purchase_value/.test(metric) || metric === 'conversions')) meta = true
  }
  return trybe && meta ? 'both' : trybe ? 'trybe' : meta ? 'platform' : null
}

/** Every pay line in a TRYBE brand entry: its commission rules (on the entry,
 *  its brand, or its programs), then commissionRate and perSubmission, then a
 *  pay line MVP kept before. Duplicates once. Pure. */
export function payLines(raw: unknown, kept?: string | null): string[] {
  const out: string[] = []
  const add = (s: string) => { const t = s.trim(); if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t) }
  if (isObj(raw)) {
    // TRYBE's own rules first, the way it sends them now.
    for (const l of programRuleLines(raw)) add(l)
    const brand = isObj(raw.brand) ? raw.brand : null
    const programs = [raw.programs, brand?.programs].find(Array.isArray) as unknown[] | undefined
    const ruleLists = [raw.commissionRules, brand?.commissionRules, ...(programs || []).map((p) => (isObj(p) ? p.commissionRules : null))]
    for (const list of ruleLists) if (Array.isArray(list)) for (const r of list.slice(0, 12)) add(ruleText(r))
    for (const v of [raw.commissionRate, raw.perSubmission, brand?.commissionRate, brand?.perSubmission]) add(clean(v))
    for (const p of programs || []) {
      if (!isObj(p)) continue
      const pct = Number((p.program && isObj(p.program) ? p.program.commissionPercentage : p.commissionPercentage))
      if (Number.isFinite(pct) && pct > 0) add(`${Math.trunc(pct * 100) / 100}% of GMV`)
    }
  }
  // MVP's own kept line splits on " · " (how it joined rules before).
  for (const part of String(kept || '').split(/\s+·\s+/)) add(clean(part))
  return out.slice(0, 12)
}

// PER CLICK AND PER RESULT (Seb's count, 2026-12-18: 17 brands on TRYBE pay
// "$0.10 per click (max $150.00 per submission)", 14 "$0.50 per 1K
// impressions", 10 "$1.00 per trial started", and a few a fee per lead or per
// app conversion, all counted from Meta). Read before, each was a flat fee a
// video, guaranteed: wrong on every count. A fee per click or per result
// depends on how the brand's ads do, so it is said beside the figure, never in it.
export type TermKind = 'flat' | 'gmv' | 'adSpend' | 'perOrder' | 'perClick' | 'perResult' | 'retainer' | 'bonus'
export interface PayTerm {
  kind: TermKind
  /** Dollars for flat, perOrder, perClick, perResult, retainer, bonus; a percent for gmv and adSpend. */
  amount: number
  /** "up to $100": the most this term pays per video, in dollars. */
  cap: number | null
  /** A retainer's videos ("if you submit 10 videos"). */
  videos: number | null
  text: string
}

const MONEY = /\$\s*(\d+(?:\.\d+)?)\s*(k)?/i
const dollarsIn = (s: string): number | null => {
  const m = s.replace(/,(?=\d{3}\b)/g, '').match(MONEY)
  if (!m) return null
  const n = parseFloat(m[1]) * (m[2] ? 1000 : 1)
  return Number.isFinite(n) && n > 0 ? n : null
}
const pctIn = (s: string): number | null => {
  const m = s.match(/(\d+(?:\.\d+)?)\s*%/)
  const n = m ? parseFloat(m[1]) : NaN
  return Number.isFinite(n) && n > 0 && n <= 100 ? n : null
}
const capIn = (s: string): number | null => {
  const m = s.replace(/,(?=\d{3}\b)/g, '').match(/(?:up to|max(?:imum)?(?: of)?|capped at|cap(?:ped)? of|no more than)\s*\$\s*(\d+(?:\.\d+)?)\s*(k)?/i)
  const n = m ? parseFloat(m[1]) * (m[2] ? 1000 : 1) : NaN
  return Number.isFinite(n) && n > 0 ? n : null
}

/** A fee for something the brand's ads bring in that is not a video, a click
 *  or an order: "per 1K impressions", "per trial started", "per Lead: Salon
 *  Suite", "per App Conversion", "per Profile & Intake Conversion". */
const RESULT_WORD = /\b(?:impressions?|views?|trials?|leads?|installs?|sign[\s-]?ups?|subscri\w*|downloads?|registrations?|conversions?|bookings?|appointments?)\b/
const VIDEO_WORD = /^(?:approved\s+)?(?:videos?|submissions?|posts?|pieces?|content|creatives?|ugc)\b/
/** Read from the first "per" only, so "$50 per video with 10k views" stays a
 *  fee per video and a cap's own "per submission" does not hide the result. */
const isPerResult = (low: string): boolean => {
  if (/\bcpm\b/.test(low)) return true
  const m = low.replace(/(\d),(?=\d{3}\b)/g, '$1').match(/\bper\s+([^(),;]{1,60})/)
  return !!m && !VIDEO_WORD.test(m[1].trim()) && RESULT_WORD.test(m[1])
}

/** One pay line, read. Null when it has no number MVP can place. Pure. */
export function readTerm(text: string): PayTerm | null {
  const s = clean(text, 200)
  if (!s) return null
  const low = s.toLowerCase()
  const cap = capIn(s)
  // A cap's own dollars are not the amount: read the amount without it.
  const body = cap != null ? s.replace(/(?:up to|max(?:imum)?(?: of)?|capped at|cap(?:ped)? of|no more than)\s*\$\s*[\d.,]+\s*k?/i, ' ') : s
  const pct = pctIn(body)
  const usd = dollarsIn(body)
  if (/guarantee|retainer/.test(low)) {
    const v = low.match(/(\d+)\s*(?:videos?|submissions?|pieces?|posts?)/)
    const amount = usd ?? cap
    return amount != null ? { kind: 'retainer', amount, cap: null, videos: v ? parseInt(v[1], 10) || null : null, text: s } : null
  }
  if (pct != null && /ad spend|ad performance|of spend|media spend/.test(low)) return { kind: 'adSpend', amount: pct, cap, videos: null, text: s }
  if (pct != null) return { kind: 'gmv', amount: pct, cap, videos: null, text: s }
  if (usd != null && /\bper\s+(?:link\s+)?click\b|\/\s*click\b|\bcpc\b/.test(low)) return { kind: 'perClick', amount: usd, cap, videos: null, text: s }
  if (usd != null && /bonus/.test(low)) return { kind: 'bonus', amount: usd, cap, videos: null, text: s }
  if (usd != null && /per\s+(order|sale|conversion|purchase)|\/\s*(order|sale)|each (order|sale)/.test(low)) return { kind: 'perOrder', amount: usd, cap, videos: null, text: s }
  if (usd != null && isPerResult(low)) return { kind: 'perResult', amount: usd, cap, videos: null, text: s }
  if (usd != null) return { kind: 'flat', amount: usd, cap, videos: null, text: s }
  // "50 per video" with no currency sign is still a flat fee.
  const bare = low.match(/(\d+(?:\.\d+)?)\s*(?:usd|dollars?)?\s*(?:per|\/|a|each)\s*(?:approved\s+)?(?:video|submission|post|piece|content|creative)/)
  if (bare) { const n = parseFloat(bare[1]); if (n > 0) return { kind: 'flat', amount: n, cap, videos: null, text: s } }
  if (cap != null) return { kind: 'flat', amount: cap, cap, videos: null, text: s }
  return null
}

/** Every pay line read; the ones MVP could not place are kept as words. Pure. */
export function readTerms(lines: string[]): { terms: PayTerm[]; unread: string[] } {
  const terms: PayTerm[] = [], unread: string[] = []
  for (const line of lines) {
    // "$25 per approved video plus 5% of sales" is two terms: read as one, the
    // percent hid the flat fee (review 2026-10-24). A line with a dollar
    // figure and a percent is split where it says plus, +, and, "&", a middle
    // dot or a semicolon.
    const parts = /\$\s*\d/.test(line) && /\d\s*%/.test(line) && !/guarantee|retainer|up to|max|capped|cap of|no more than/i.test(line)
      ? line.split(/\s+(?:\+|plus|and|&)\s+|\s*[\u00b7;]\s*/i).filter((x) => x.trim())
      : [line]
    for (const l of parts.length > 1 ? parts : [line]) { const t = readTerm(l); if (t) terms.push(t); else if (/\d/.test(l)) unread.push(l) }
  }
  return { terms, unread }
}

export type PayBasis = 'yours' | 'members' | 'terms' | 'variable' | 'unknown'
export interface PayEstimate {
  /** Dollars per approved video; null when no dollar figure is honest. */
  dollars: number | null
  basis: PayBasis
  /** The short label for a brand card. */
  short: string
  /** How the figure was worked out, line by line. */
  math: string[]
  /** What it pays on top that is not in the figure ("plus 15% of sales"). */
  plus: string[]
  /** A term's cap held the figure down. */
  capped: boolean
  /** Part of the figure is guaranteed (a flat fee or a retainer). */
  guaranteed: boolean
  /** The kinds of pay it has, for the pay filter. */
  kinds: TermKind[]
  /** Its best % of sales, when it pays one. */
  percent: number | null
  /** THE CAP PER VIDEO (Seb, 2026-11-18: "some brands will actually write a
   *  max, such as max $5,000 per submission ... a brand that maxes out their
   *  commission per submission is not a good brand"): the most one video can
   *  earn from its sales, ad spend or orders, in dollars; null when uncapped. */
  maxPer: number | null
}

export const money = (n: number) => `$${n >= 100 ? Math.round(n).toLocaleString('en-US') : n.toFixed(2).replace(/\.00$/, '')}`

/** "$1.00 per trial started (Meta only)" as "$1 per trial started (Meta
 *  only)": the brand's own words for what is counted, from "per" on, after
 *  its cap is taken out. */
function resultWords(t: PayTerm): string {
  const per = t.text.replace(/\(?\s*(?:up to|max(?:imum)?(?: of)?|capped at|cap(?:ped)? of|no more than)\s*\$\s*[\d.,]+\s*k?[^)]*\)?/i, ' ').match(/\bper\b.*$/i)
  return per ? `${money(t.amount)} ${per[0].replace(/\s+/g, ' ').replace(/[\s,;(]+$/, '').trim()}` : `${money(t.amount)} for each result (${t.text})`
}

/** The figure per approved video. `yours` and `members` are dollars per
 *  approved video from real results (yours with the brand, MVP members'
 *  pooled); they come first. Pure. */
export function estimatePay(input: { lines: string[]; yours?: { earnings: number; approved: number } | null; members?: number | null }): PayEstimate {
  const { terms, unread } = readTerms(input.lines)
  const kinds = Array.from(new Set(terms.map((t) => t.kind)))
  const gmv = terms.filter((t) => t.kind === 'gmv').map((t) => t.amount)
  const percent = gmv.length ? Math.max(...gmv) : null
  const caps = terms.filter((t) => (t.kind === 'gmv' || t.kind === 'adSpend' || t.kind === 'perOrder' || t.kind === 'perClick' || t.kind === 'perResult') && t.cap != null).map((t) => t.cap as number)
  const maxPer = caps.length ? Math.min(...caps) : null
  const plus: string[] = []
  const math: string[] = []
  let capped = false
  for (const t of terms) {
    const cap = t.cap != null ? `, up to ${money(t.cap)}` : ''
    if (t.kind === 'gmv') plus.push(`plus ${t.amount}% of the sales your videos make${cap}`)
    if (t.kind === 'adSpend') plus.push(`plus ${t.amount}% of what the brand spends running your videos as ads${cap}`)
    if (t.kind === 'perOrder') plus.push(`plus ${money(t.amount)} per order${cap}`)
    if (t.kind === 'perClick') plus.push(`plus ${money(t.amount)} for each click on your video\u2019s ad${t.cap != null ? `, up to ${money(t.cap)} a video` : ''}`)
    if (t.kind === 'perResult') plus.push(`plus ${resultWords(t)}${t.cap != null ? `, up to ${money(t.cap)} a video` : ''}`)
    if (t.kind === 'bonus') plus.push(`a ${money(t.amount)} bonus (${t.text})`)
  }
  // The fixed part: the best flat fee (a cap holds it down) plus a retainer
  // spread over the videos it asks for.
  const flats = terms.filter((t) => t.kind === 'flat')
  const bestFlat = flats.length ? Math.max(...flats.map((t) => (t.cap != null ? Math.min(t.amount, t.cap) : t.amount))) : null
  if (flats.some((t) => t.cap != null && t.cap < t.amount)) capped = true
  const ret = terms.find((t) => t.kind === 'retainer') || null
  const retPer = ret ? (ret.videos ? ret.amount / ret.videos : null) : null
  const fixed = bestFlat != null || retPer != null ? (bestFlat ?? 0) + (retPer ?? 0) : null
  if (bestFlat != null) math.push(`${money(bestFlat)} flat fee per approved video${capped ? ' (capped)' : ''}`)
  if (ret && retPer != null) math.push(`${money(ret.amount)} guaranteed for ${ret.videos} videos: ${money(retPer)} a video`)
  else if (ret) plus.push(`${money(ret.amount)} guaranteed (${ret.text})`)

  const y = input.yours
  if (y && y.approved > 0 && y.earnings > 0) {
    const per = y.earnings / y.approved
    return { dollars: per, basis: 'yours', short: `${money(per)} a video (yours)`, capped, guaranteed: fixed != null, kinds, percent, maxPer,
      math: [`You earned ${money(y.earnings)} for ${y.approved} approved video${y.approved === 1 ? '' : 's'} with it: ${money(per)} each`, ...math], plus }
  }
  const m = input.members
  if (typeof m === 'number' && m > 0) {
    return { dollars: m, basis: 'members', short: `About ${money(m)} a video (members)`, capped, guaranteed: fixed != null, kinds, percent, maxPer,
      math: [`MVP members earned ${money(m)} per approved video with it, on average (5 members at least)`, ...math], plus }
  }
  if (fixed != null) {
    return { dollars: fixed, basis: 'terms', short: `${money(fixed)} a video${plus.length ? ' +' : ''}`, capped, guaranteed: true, kinds, percent, maxPer, math, plus }
  }
  if (terms.length) {
    const lead = terms.find((t) => t.kind === 'gmv') ? 'Depends on sales' : terms.find((t) => t.kind === 'adSpend') ? 'Depends on ad spend' : terms.find((t) => t.kind === 'perClick') ? 'Depends on clicks' : terms.find((t) => t.kind === 'perResult') ? 'Depends on results' : 'Depends on orders'
    return { dollars: null, basis: 'variable', short: lead, capped, guaranteed: false, kinds, percent, maxPer,
      math: ['It pays on results only, so MVP gives no dollar figure until members have results with it.'], plus }
  }
  return { dollars: null, basis: 'unknown', short: input.lines.length || unread.length ? 'Pay terms unclear' : 'Pay not listed', capped: false, guaranteed: false, kinds, percent, maxPer,
    math: [input.lines.length ? `MVP could not read these pay terms: ${input.lines.slice(0, 3).join(' · ')}. Open the brand on TRYBE to see them.` : 'TRYBE’s list gives no pay for it. Open the brand on TRYBE to see its terms.'], plus }
}

/** The pay line for the pay filter and Highest pay: the fixed dollars per
 *  video (never a retainer's whole amount), the best percent, and every kind
 *  of pay it has. Lines MVP could not place fall back to the plain reading. Pure. */
export function payReadOf(lines: string[]): PayRead {
  const { terms } = readTerms(lines)
  if (!terms.length) return { ...readPay(lines.join(' · ')), kinds: [] }
  const est = estimatePay({ lines })
  // A percent of SALES only: a percent of ad spend is another kind of pay
  // (kinds has 'adSpend', the Pay filter's own choice), and counting it here
  // passed "% of sales" and read "Pays 3% of sales" for a brand paying none.
  const pcts = terms.filter((t) => t.kind === 'gmv').map((t) => t.amount)
  const dollars = est.basis === 'terms' ? est.dollars : null
  const percent = pcts.length ? Math.max(...pcts) : null
  const kind = dollars != null && percent != null ? 'both' : dollars != null ? 'flat' : percent != null ? 'percent' : null
  return { kind, dollars, percent, kinds: est.kinds }
}

/** GREEN OR RED IN THE BRAND LISTS (Seb, 2026-11-25: "highlight for users the
 *  brands on Trybe that offer % of GMV and not % of adspend"). 'sales': it
 *  pays a percent of the SALES the creator's videos make (green), whatever
 *  else it pays too. 'adSpend': it pays a percent of what the brand spends on
 *  ads with the videos and no percent of sales (red): the creator earns only
 *  while the brand keeps paying to run them, and a brand that shelves a video
 *  pays nothing for it. Null for everything else (a flat fee, per order, a
 *  retainer, or terms MVP could not read): no colour, never a guess. Pure. */
// BLUE FOR A RETAINER, FIRST (Seb, 2026-11-25: "blue being any brand that
// offers retainers"; a guaranteed retainer is the strongest pay signal, so it
// wins over green and red). `hasRetainer` is a retainer MVP read anywhere:
// its TRYBE terms, its own words on TRYBE, or its website.
export type PayHighlight = 'retainer' | 'sales' | 'adSpend' | null
export function payHighlight(kinds: readonly (TermKind | string)[] | null | undefined, hasRetainer = false): PayHighlight {
  const k = kinds || []
  if (hasRetainer || k.includes('retainer')) return 'retainer'
  if (k.includes('gmv')) return 'sales'
  if (k.includes('adSpend')) return 'adSpend'
  return null
}

/** The words beside the colour. Pure. */
export const PAY_HIGHLIGHT_WORDS: Record<'retainer' | 'sales' | 'adSpend', { chip: string; why: string }> = {
  retainer: { chip: 'Retainer', why: 'Offers a retainer: a guaranteed amount when you deliver its videos. The Retainer badge says where MVP read it; one mentioned only in the brand\u2019s own words is worth confirming with the brand.' },
  sales: { chip: '% of sales', why: 'Pays you a share of the sales your videos make.' },
  adSpend: { chip: '% of ad spend only', why: 'Pays only a share of what the brand spends on ads with your videos. If it stops running them, you earn nothing from them.' },
}
