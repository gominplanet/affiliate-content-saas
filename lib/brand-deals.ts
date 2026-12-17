// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// YOUR OWN AD SET, AND A MONTHLY RETAINER (Seb, 2026-12-17). Two asks in
// Sales tracking beside the attribution question, drafted by MVP and sent by
// the member (MVP never sends):
//
//   Own ad set   Brands run creator ads in ABO campaigns (a budget for each
//                ad set) or CBO (one budget for the campaign, which Meta
//                moves to the ad sets doing best). In ABO a creator's own ad
//                set keeps its own spend. Seb's idea: ask the brand which it
//                runs and how many videos it would take. No brand has said a
//                number yet (the "5-10 videos" exchange Seb showed was an
//                idea, not a brand's reply, 2026-12-17), so MVP claims none:
//                the ask is offered from AD_SET_FROM approved videos, or near
//                a number a brand really gave (to the member, else to other
//                members), and again once the member reaches the number the
//                brand gave them.
//   Retainer     Whether the brand offers a monthly retainer for a set number
//                of videos a month. Seb: "Ask, no amounts". The message never
//                names a price; the brand names the terms.
//
// A message carries only facts read from TRYBE (how many of the member's
// videos the brand approved) and what the member types; never a guess.
// The brand's answer is recorded field by field and checked by the member.
// Ad set answers are shared with other members as facts about the brand
// (campaign type, own ad set, the number of videos), only with sharing on;
// a retainer answer is never shared: its terms are what the member earns.
//
// Pure, tested in scripts/test-brand-deals.ts.

import { waitingOf, type DealKind, type Request } from './attribution-check'

export type Campaign = 'abo' | 'cbo' | 'both' | 'unknown'
/** 'later': the brand gives one once the member reaches a number of videos. */
export type OwnAdSet = 'yes' | 'later' | 'no' | 'unknown'
export type RetainerSaid = 'yes' | 'maybe' | 'no' | 'unknown'
export type DealStage = 'ad-set-near' | 'ad-set-reached' | 'ad-set-asked' | 'retainer'

export interface DealAnswer {
  id?: string
  memberId?: string
  kind: DealKind
  campaign: Campaign
  ownAdSet: OwnAdSet
  videosMin: number | null
  videosMax: number | null
  retainer: RetainerSaid
  videosPerMonth: number | null
  quote: string | null
  answeredAt: string
  supersededBy?: string | null
  shared?: boolean
}

/** Approved videos from which the ad set ask is offered when no brand has
 *  given a number: MVP's own choice of when to ask, never said as what
 *  brands do. */
export const AD_SET_FROM = 3
/** How far under a number a brand gave the ask is offered. */
export const AD_SET_NEAR = 2
/** Approved videos from which a retainer is worth asking about. */
export const RETAINER_FROM = 5
/** Days an ask the member put off, or that got no answer, is not offered again. */
export const NOT_NOW_DAYS = 60

const DAY = 86_400_000
const n = (v: number) => v.toLocaleString('en-US')
const clean = (v: unknown, max = 400) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const dayWords = (iso: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso); return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}` : '' }
const monthYear = (iso: string) => { const d = new Date(iso); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` }

export const CAMPAIGN_WORDS: Record<Campaign, string> = {
  abo: 'ABO (a budget for each ad set)',
  cbo: 'CBO (one budget for the campaign)',
  both: 'ABO and CBO',
  unknown: 'Campaign type not said',
}
export const OWN_WORDS: Record<OwnAdSet, string> = {
  yes: 'Yes, I have my own ad set',
  later: 'Yes, once I reach a number of videos',
  no: 'No own ad set',
  unknown: 'Not said',
}
export const RETAINER_WORDS: Record<RetainerSaid, string> = {
  yes: 'Yes, it offers a monthly retainer',
  maybe: 'Maybe later',
  no: 'No monthly retainer',
  unknown: 'Not said',
}

/** "5 videos" or "5 to 10 videos". */
export function barWords(min: number | null, max: number | null): string | null {
  if (min == null) return null
  return max != null && max > min ? `${n(min)} to ${n(max)} videos` : `${n(min)} ${min === 1 ? 'video' : 'videos'}`
}

/** The member's latest answer of a kind: the one nothing superseded. */
export function latestDeal(answers: DealAnswer[], kind: DealKind): DealAnswer | null {
  return answers.filter((a) => a.kind === kind && !a.supersededBy).sort((x, y) => y.answeredAt.localeCompare(x.answeredAt))[0] ?? null
}

export interface PooledAdSet {
  campaign: Campaign
  /** Some member was given, or promised, their own ad set. */
  offered: boolean
  videosMin: number | null
  videosMax: number | null
  reports: number
  latestAt: string
}

/** Every sharing member's latest ad set answer at a brand, as facts about the
 *  brand only: never who asked, their counts or the brand's words (a quote
 *  can carry the contact's name). A retainer answer is never pooled. Pure. */
export function pooledAdSet(answers: DealAnswer[]): PooledAdSet | null {
  const byMember = new Map<string, DealAnswer>()
  answers.forEach((a, i) => {
    if (a.kind !== 'ad_set' || a.supersededBy || a.shared === false) return
    if (a.campaign === 'unknown' && a.ownAdSet === 'unknown' && a.videosMin == null) return
    const k = a.memberId || a.id || `#${i}`
    const had = byMember.get(k)
    if (!had || a.answeredAt > had.answeredAt) byMember.set(k, a)
  })
  const all = Array.from(byMember.values()).sort((x, y) => y.answeredAt.localeCompare(x.answeredAt))
  if (!all.length) return null
  const said = all.find((a) => a.campaign !== 'unknown')
  const bar = all.find((a) => a.videosMin != null && (a.ownAdSet === 'later' || a.ownAdSet === 'yes'))
  return {
    campaign: said?.campaign ?? 'unknown',
    offered: all.some((a) => a.ownAdSet === 'yes' || a.ownAdSet === 'later'),
    videosMin: bar?.videosMin ?? null, videosMax: bar?.videosMax ?? null,
    reports: all.length, latestAt: all[0].answeredAt,
  }
}

/** The number of videos for an own ad set that a brand really gave: to the
 *  member, else to other members. Null when no brand has said one. */
export function barOf(mine: DealAnswer | null, pooled: PooledAdSet | null): { min: number; max: number | null; from: 'brand' | 'members' } | null {
  if (mine && mine.videosMin != null) return { min: mine.videosMin, max: mine.videosMax, from: 'brand' }
  if (pooled && pooled.videosMin != null) return { min: pooled.videosMin, max: pooled.videosMax, from: 'members' }
  return null
}

export interface DealAsk { kind: DealKind; stage: DealStage; why: string }
export interface DealIn {
  brandName: string
  /** Videos the brand approved, from TRYBE: null when TRYBE was not read. */
  approved: number | null
  mine: DealAnswer[]
  pooled: PooledAdSet | null
  /** The member's deal requests at the brand (ad set and retainer). */
  requests: Array<Request & { trigger?: string | null }>
}

/** The ad set or retainer ask to offer at a brand now, or null. One open at a
 *  brand at a time (`open`); one put off, or unanswered after two follow-ups,
 *  is not offered again for NOT_NOW_DAYS; a brand on CBO is not asked for an
 *  own ad set. Pure. */
export function planDeal(i: DealIn, now: number, open: boolean): DealAsk | null {
  if (open) return null
  const brand = i.brandName
  const a = i.approved
  const recent = (kind: DealKind, test: (r: DealIn['requests'][number]) => boolean) =>
    i.requests.some((r) => r.kind === kind && test(r) && now - Date.parse(r.lastSentAt || r.sentAt || r.createdAt) < NOT_NOW_DAYS * DAY)
  const putOff = (kind: DealKind) => recent(kind, (r) => r.status === 'dismissed')
  const noAnswer = (kind: DealKind) => recent(kind, (r) => r.status === 'no_answer' || waitingOf(r, now).state === 'no_answer')
  const ad = latestDeal(i.mine, 'ad_set')
  if (!putOff('ad_set') && !noAnswer('ad_set') && a != null) {
    if (ad?.ownAdSet === 'later' && ad.videosMin != null && a >= ad.videosMin
      && !recent('ad_set', (r) => r.trigger === 'ad-set-reached' && Date.parse(r.createdAt) >= Date.parse(ad.answeredAt) - DAY)) {
      return { kind: 'ad_set', stage: 'ad-set-reached', why: `${brand} said your own ad set comes at ${barWords(ad.videosMin, ad.videosMax)}, and it has approved ${n(a)} of your videos now.` }
    }
    const campaign = ad?.campaign && ad.campaign !== 'unknown' ? ad.campaign : i.pooled?.campaign ?? 'unknown'
    if (!ad && campaign !== 'cbo') {
      const bar = barOf(null, i.pooled)
      if (bar ? a >= Math.max(1, bar.min - AD_SET_NEAR) : a >= AD_SET_FROM) {
        const said = bar ? ` Other members say ${brand} gives a creator their own ad set from ${barWords(bar.min, bar.max)}.` : ''
        return { kind: 'ad_set', stage: 'ad-set-near', why: `${brand} has approved ${n(a)} of your videos.${said} Ask whether it runs ABO and whether you could have your own ad set.` }
      }
    }
  }
  const rt = latestDeal(i.mine, 'retainer')
  if (!rt && !putOff('retainer') && !noAnswer('retainer') && ((a != null && a >= RETAINER_FROM) || ad?.ownAdSet === 'yes')) {
    const why = a != null ? `${brand} has approved ${n(a)} of your videos${ad?.ownAdSet === 'yes' ? ' and gives you your own ad set' : ''}.` : `${brand} gives you your own ad set.`
    return { kind: 'retainer', stage: 'retainer', why: `${why} Ask whether it offers a monthly retainer for a set number of videos a month.` }
  }
  return null
}

export interface DealFacts {
  brand: string
  contact?: string | null
  /** Videos the brand approved, from TRYBE. */
  approved?: number | null
  /** The bar the brand itself gave (the member's recorded answer). */
  videosMin?: number | null
  videosMax?: number | null
  /** Videos a month the member says they can commit to. */
  commit?: number | null
}

const hi = (contact?: string | null, mark = '!') => (clean(contact, 40) ? `Hi ${clean(contact, 40).split(' ')[0]}${mark}` : `Hi${mark === '!' ? ' there!' : ','}`)
const count = (v: number | null | undefined) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 100_000 ? v : null)

/** One message, in our own words. Only TRYBE's count and what the member
 *  typed go in, and never an amount of money. Pure. */
export function dealDraft(stage: DealStage, f: DealFacts): string {
  const brand = clean(f.brand, 80) || 'your brand'
  const a = count(f.approved)
  const c = count(f.commit)
  switch (stage) {
    case 'ad-set-reached': {
      const bar = barWords(count(f.videosMin), count(f.videosMax))
      return `${hi(f.contact)} You mentioned I could have my own ad set once I had ${bar ?? 'enough videos'} with ${brand}${a != null ? `, and you’ve approved ${n(a)} of mine now` : ''}. Could you set it up for my videos? Thanks so much!`
    }
    case 'retainer':
      // A brand that has approved none of the member's videos yet (the list below offers every brand) gets no
      // "I've really enjoyed making videos for you" (2026-12-17).
      return `${hi(f.contact)} ${a ? `I’ve really enjoyed making videos for ${brand}, and you’ve approved ${n(a)} of mine so far.` : `I’d love to make videos for ${brand} every month.`} Would you be interested in working with me on a monthly retainer, where I commit to a set number of videos for you each month?${c ? ` I could commit to ${n(c)} ${c === 1 ? 'video' : 'videos'} a month.` : ''} If so, I’d love to hear how it would work on your side: how many videos a month, and the terms. Thanks so much!`
    case 'ad-set-near':
    case 'ad-set-asked':
      return `${hi(f.contact)} I’m really enjoying making videos for ${brand}. Quick question so I can plan what I send you: do you run creator ads in ABO or CBO campaigns? If it’s ABO, I’d love my own ad set for my videos.${a ? ` You’ve approved ${n(a)} of my videos so far; how many would you need from me for that?` : ' How many videos would you need from me for that?'} Thanks so much!`
  }
}

/** The question in one line, for a follow-up. Pure. */
export function dealOneLine(stage: DealStage, f: DealFacts): string {
  const a = count(f.approved)
  switch (stage) {
    case 'ad-set-reached': return `whether you could set up my own ad set${a != null ? ` now that you’ve approved ${n(a)} of my videos` : ''}`
    // Seb, 2026-12-17: "asking plain and simply if they are interested in working with a retainer with us".
    case 'retainer': return 'whether you would be interested in working with me on a monthly retainer, where I commit to a set number of videos each month'
    default: return 'whether you run creator ads in ABO or CBO, and whether I could have my own ad set'
  }
}

export function dealFollowUp(stage: DealStage, f: DealFacts): string {
  return `${hi(f.contact, ',')} just bumping this in case it got buried: ${dealOneLine(stage, f)}? Thanks!`
}

/** The stage a sent request was for, from its trigger. */
export function stageOf(kind: DealKind, trigger: string | null | undefined): DealStage {
  if (kind === 'retainer') return 'retainer'
  return trigger === 'ad-set-reached' || trigger === 'ad-set-near' ? trigger : 'ad-set-asked'
}

// ── The brand's answer, read by rules for the member to check ────────────────

const WORD_NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30 }
const NUM = '(\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty)'
const toNum = (v: string) => (/^\d+$/.test(v) ? Number(v) : WORD_NUM[v.toLowerCase()] ?? null)
const UNIT = '(?:more\\s+)?(?:approved\\s+)?(?:videos?|submissions?|pieces|creatives|assets|ugc|ads|posts)'

export interface DealRead {
  campaign: Campaign
  ownAdSet: OwnAdSet
  videosMin: number | null
  videosMax: number | null
  retainer: RetainerSaid
  videosPerMonth: number | null
  quote: string
}

/** A brand's reply, read by simple rules: what it says about ABO or CBO, an
 *  own ad set and the number of videos for it, or a retainer and the videos a
 *  month. A thing the reply does not say is "not said", never a guess, and
 *  no amount of money is read out of it. Pure. */
export function readDealReply(kind: DealKind, text: string): DealRead {
  const t = String(text || '')
  const abo = /\babo\b|ad[\s-]?set[\s-]?(?:level\s+)?budget/i.test(t)
  const cbo = /\bcbo\b|campaign[\s-]?(?:level\s+)?budget|advantage\s*\+?\s*campaign budget/i.test(t)
  const campaign: Campaign = abo && cbo ? 'both' : abo ? 'abo' : cbo ? 'cbo' : 'unknown'
  let videosMin: number | null = null, videosMax: number | null = null
  // The number of videos for an own ad set: a range ("5-10 videos") or one
  // number ("8 videos"), never one said per month (that is a retainer's).
  const perMonth = (at: number) => /^\s*(?:a|per|\/|each|every)\s*month/i.test(t.slice(at, at + 20))
  for (const m of t.matchAll(new RegExp(`\\b${NUM}\\s*(?:(?:-|–|to|or)\\s*${NUM}\\s*)?\\+?\\s*${UNIT}`, 'gi'))) {
    if (perMonth((m.index ?? 0) + m[0].length)) continue
    const x = toNum(m[1]), y = m[2] ? toNum(m[2]) : null
    if (x == null) continue
    videosMin = y != null ? Math.min(x, y) : x
    videosMax = y != null && y !== x ? Math.max(x, y) : null
    break
  }
  const adSet = /\b(?:own|dedicated|separate|personal|your)\s+(?:ad[\s-]?sets?|slots?)\b/i.test(t)
  const noAdSet = /\b(?:no|not|don['’]?t|do not|can['’]?t|cannot|won['’]?t|isn['’]?t|aren['’]?t)\b[^.!?]{0,50}\b(?:own|dedicated|separate|individual)\s+(?:ad[\s-]?sets?|slots?)\b/i.test(t) || /\b(?:all|every)\s+creators?\b[^.!?]{0,40}\bshare\b/i.test(t)
  const conditional = /\b(?:if|once|when|after|as soon as)\b[^.!?]{0,80}\b(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty)\b/i.test(t)
    || new RegExp(`\\b(?:with|at|from)\\s+(?:least\\s+)?${NUM}\\s*\\+?\\s*${UNIT}`, 'i').test(t)
  const ownAdSet: OwnAdSet = kind !== 'ad_set' ? 'unknown' : noAdSet ? 'no' : adSet ? (conditional && videosMin != null ? 'later' : 'yes') : 'unknown'
  let retainer: RetainerSaid = 'unknown'
  let videosPerMonth: number | null = null
  if (kind === 'retainer') {
    const pm = new RegExp(`\\b${NUM}\\s*(?:-|–|to)?\\s*(?:${NUM}\\s*)?${UNIT}\\s*(?:a|per|\\/|each|every)\\s*month`, 'i').exec(t)
    if (pm) videosPerMonth = toNum(pm[1])
    const later = /\b(?:not (?:right )?now|not yet|not at the moment|in the future|down the (?:line|road)|maybe|possibly|later on|revisit|circle back|after (?:a|the) (?:trial|test))\b/i.test(t)
    const no = /\b(?:no|don['’]?t|do not|doesn['’]?t|aren['’]?t|isn['’]?t|not)\b[^.!?]{0,40}\bretainers?\b|\bretainers?\b[^.!?]{0,30}\b(?:not|aren['’]?t|isn['’]?t)\b/i.test(t)
    const yes = /\b(?:yes|yeah|yep|absolutely|definitely|sure|we do|we offer|we have|happy to)\b/i.test(t) || /\bretainers?\b[^.!?]{0,30}\b(?:available|possible|an option)\b/i.test(t) || videosPerMonth != null
    retainer = later ? 'maybe' : no ? 'no' : yes ? 'yes' : 'unknown'
  }
  return { campaign, ownAdSet, videosMin: kind === 'ad_set' ? videosMin : null, videosMax: kind === 'ad_set' ? videosMax : null, retainer, videosPerMonth, quote: clean(t, 1200) }
}

/** What the card says about the brand's answers, or null for nothing known. Pure. */
export function dealLines(i: { brandName: string; approved: number | null; mine: DealAnswer[]; pooled: PooledAdSet | null; now: number }): { adSet: string | null; retainer: string | null } {
  const ad = latestDeal(i.mine, 'ad_set')
  const rt = latestDeal(i.mine, 'retainer')
  const old = (at: string) => (i.now - Date.parse(at) > 90 * DAY ? ' (may be out of date)' : '')
  let adSet: string | null = null
  if (ad) {
    const bits = [ad.campaign !== 'unknown' ? CAMPAIGN_WORDS[ad.campaign] : null]
    if (ad.ownAdSet === 'yes') bits.push('your own ad set')
    else if (ad.ownAdSet === 'later') bits.push(`your own ad set at ${barWords(ad.videosMin, ad.videosMax) ?? 'a number of videos'}${i.approved != null ? ` (${n(i.approved)} approved so far)` : ''}`)
    else if (ad.ownAdSet === 'no') bits.push('no own ad set')
    const said = bits.filter(Boolean).join(', ')
    adSet = `${said ? said.charAt(0).toUpperCase() + said.slice(1) : 'Nothing clear about ad sets'}. ${i.brandName} told you on ${dayWords(ad.answeredAt)}${old(ad.answeredAt)}.`
  } else if (i.pooled) {
    const bits = [i.pooled.campaign !== 'unknown' ? CAMPAIGN_WORDS[i.pooled.campaign] : null, i.pooled.offered ? `own ad sets for creators${i.pooled.videosMin != null ? ` from ${barWords(i.pooled.videosMin, i.pooled.videosMax)}` : ''}` : null].filter(Boolean)
    if (bits.length) adSet = `Other members: ${bits.join(', ')}. Reported by ${n(i.pooled.reports)} ${i.pooled.reports === 1 ? 'creator' : 'creators'}, latest ${monthYear(i.pooled.latestAt)}.`
  }
  let retainer: string | null = null
  if (rt) retainer = `${RETAINER_WORDS[rt.retainer]}${rt.videosPerMonth != null ? `, ${n(rt.videosPerMonth)} ${rt.videosPerMonth === 1 ? 'video' : 'videos'} a month` : ''}. ${i.brandName} told you on ${dayWords(rt.answeredAt)}${old(rt.answeredAt)}.`
  return { adSet, retainer }
}

// ── EVERY BRAND, ONE LIST (Seb, 2026-12-17: "Yes, add the retainer tribe list") ──
// The retainer message ready for every Trybe brand the member works with, so
// they can ask them all in one sitting instead of one card at a time. MVP
// still sends nothing: each message is copied and sent on Trybe by the member.
// A brand is shown as it stands: ready, put off, waiting for a reply (one ask
// at a brand at a time, so an ad set ask still waiting holds it), or answered.

export type RetainerState = 'ready' | 'put-off' | 'no-answer' | 'follow-up-due' | 'waiting' | 'other-waiting' | 'answered'
/** The states the member can send from now (the server takes a new ask at a
 *  brand only when no ad set or retainer ask there is still open). */
export const RETAINER_SENDABLE: ReadonlySet<RetainerState> = new Set(['ready', 'put-off', 'no-answer'])
const RETAINER_STATE_RANK: Record<RetainerState, number> = { ready: 0, 'put-off': 1, 'no-answer': 2, 'follow-up-due': 3, waiting: 4, 'other-waiting': 5, answered: 6 }

export interface RetainerBrandIn {
  programId: string
  brandKey: string
  brandName: string
  approved: number | null
  mine: DealAnswer[]
  requests: Request[]
}
export interface RetainerRow {
  programId: string
  brandKey: string
  brandName: string
  approved: number | null
  state: RetainerState
  /** When it was asked, put off or answered. */
  since: string | null
  said: RetainerSaid | null
  /** The brand's answer to the own ad set ask, for that list. */
  adSet?: OwnAdSet | null
  /** The ask still open at the brand, which "Stop waiting" closes ('no-answer'). */
  openId: string | null
  /** What the row says about where the brand stands. */
  words: string
}

/** One row per brand (a brand with several programs is asked once), the ones
 *  to ask first: most videos approved, then by name. Pure. */
export function retainerList(items: RetainerBrandIn[], now: number): RetainerRow[] { return askList(items, now, 'retainer') }

/** The same list for either ask: the retainer, or your own ad set (the
 *  Retainers page sends both, Seb 2026-12-17). The two share one lane, so an
 *  open ask of either kind holds the brand. Pure. */
export function askList(items: RetainerBrandIn[], now: number, kind: DealKind): RetainerRow[] {
  const byBrand = new Map<string, RetainerBrandIn[]>()
  for (const it of items) { if (it.brandKey) byBrand.set(it.brandKey, [...(byBrand.get(it.brandKey) ?? []), it]) }
  const rows: RetainerRow[] = []
  for (const [brandKey, group] of byBrand) {
    const first = group[0]
    const seen = new Set<string>()
    const once = <T extends { id?: string }>(x: T, k: string) => { const key = x.id || k; if (seen.has(key)) return false; seen.add(key); return true }
    const requests = group.flatMap((g) => g.requests).filter((r, i) => (r.kind === 'retainer' || r.kind === 'ad_set') && once(r, `r${i}${r.createdAt}`))
    const mine = group.flatMap((g) => g.mine).filter((a, i) => once(a, `a${i}${a.answeredAt}`))
    const counts = group.map((g) => g.approved).filter((a): a is number => typeof a === 'number')
    const approved = counts.length ? Math.max(...counts) : null
    const base = { programId: first.programId, brandKey, brandName: first.brandName, approved, said: null as RetainerSaid | null, openId: null as string | null }
    const newest = (xs: Request[]) => [...xs].sort((x, y) => (y.lastSentAt || y.sentAt || y.createdAt).localeCompare(x.lastSentAt || x.sentAt || x.createdAt))[0] ?? null
    const open = newest(requests.filter((r) => r.status === 'drafted' || r.status === 'sent'))
    const asked = (r: Request) => r.sentAt || r.createdAt
    if (open) {
      const w = waitingOf(open, now)
      if (open.kind !== kind) rows.push({ ...base, state: 'other-waiting', since: asked(open), openId: open.id ?? null, words: `Your ${open.kind === 'ad_set' ? 'own ad set' : 'retainer'} ask, sent ${dayWords(asked(open))}, is still waiting. One ask at a brand at a time: record the answer or close it on the brand’s card in Sales tracking first.` })
      else if (w.state === 'no_answer') rows.push({ ...base, state: 'no-answer', since: asked(open), openId: open.id ?? null, words: `Asked ${dayWords(asked(open))}, no answer after two follow-ups.` })
      else if (w.state === 'follow_up_due') rows.push({ ...base, state: 'follow-up-due', since: asked(open), openId: open.id ?? null, words: `Asked ${dayWords(asked(open))}. Follow-up ${w.which} is due in your To do.` })
      else rows.push({ ...base, state: 'waiting', since: asked(open), openId: open.id ?? null, words: `Asked ${dayWords(asked(open))}, waiting for a reply.` })
      continue
    }
    const ad = kind === 'ad_set' ? latestDeal(mine, 'ad_set') : null
    if (ad) {
      const bits = [OWN_WORDS[ad.ownAdSet], ad.campaign !== 'unknown' ? CAMPAIGN_WORDS[ad.campaign] : null, ad.ownAdSet === 'later' ? barWords(ad.videosMin, ad.videosMax) : null].filter(Boolean)
      rows.push({ ...base, state: 'answered', since: ad.answeredAt, adSet: ad.ownAdSet, words: `${bits.join(', ')}. ${first.brandName} told you on ${dayWords(ad.answeredAt)}.` })
      continue
    }
    const rt = kind === 'retainer' ? latestDeal(mine, 'retainer') : null
    if (rt) {
      rows.push({ ...base, state: 'answered', since: rt.answeredAt, said: rt.retainer, words: `${RETAINER_WORDS[rt.retainer]}${rt.videosPerMonth != null ? `, ${n(rt.videosPerMonth)} ${rt.videosPerMonth === 1 ? 'video' : 'videos'} a month` : ''}. ${first.brandName} told you on ${dayWords(rt.answeredAt)}.` })
      continue
    }
    const recent = (r: Request) => now - Date.parse(r.lastSentAt || r.sentAt || r.createdAt) < NOT_NOW_DAYS * DAY
    const quiet = newest(requests.filter((r) => r.kind === kind && r.status === 'no_answer' && recent(r)))
    if (quiet) { rows.push({ ...base, state: 'no-answer', since: asked(quiet), words: `Asked ${dayWords(asked(quiet))}, no answer after two follow-ups.` }); continue }
    const off = newest(requests.filter((r) => r.kind === kind && r.status === 'dismissed' && recent(r)))
    if (off) { rows.push({ ...base, state: 'put-off', since: off.createdAt, words: `You put this off on ${dayWords(off.createdAt)}.` }); continue }
    rows.push({ ...base, state: 'ready', since: null, words: approved != null ? `Trybe: ${n(approved)} of your videos approved.` : 'Trybe’s count of your approved videos was not read.' })
  }
  return rows.sort((x, y) => RETAINER_STATE_RANK[x.state] - RETAINER_STATE_RANK[y.state] || (y.approved ?? -1) - (x.approved ?? -1) || x.brandName.localeCompare(y.brandName))
}
