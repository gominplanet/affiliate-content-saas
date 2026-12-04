// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE'S OWN SAMPLE SCORE, READ STRAIGHT FROM TRYBE (Seb, 2026-12-04: "Tribe's
// own fulfilled sample count. Yeah, let's read it straight from Tribe. So we
// are exact"). TRYBE's Samples page asks for it separately from the sample
// list (its request is named sample-score; Seb's capture):
//
//   { state: 'scored', score: 84, numerator: 31, denominator: 37,
//     summary: { headline: '31 of 37 samples fulfilled', impact: '6 samples impacting your score' },
//     attention: [{ sampleRequestId, brand: { id, name, logoUrl }, productTitle, itemCount,
//                   state: 'in_grace', label: 'Submission due by Dec. 7',
//                   detail: 'Submit a video for this brand by December 7, 2026. 3 days left.',
//                   daysLeft: 3, cta: { label: 'Submit video', action: 'submit_video', brandId } }],
//     explainer: { title, body, rules: [{ title, body }] }, brands: [...], earlyDeadlineAt: null }
//
// MVP shows TRYBE's numbers as TRYBE sent them: the score, the counts, each
// sample that needs attention with TRYBE's own due date and days left, and
// TRYBE's own rules. What MVP adds: how far the score rises if those videos
// are sent, and the step before Submit video (write the scripts, make it).
//
// WHAT FAILURE LOOKS LIKE: an answer without a score in 0 to 100 is not a
// score (null), so the page says MVP's own count instead and names it as
// MVP's. A sample TRYBE lists is owed, whatever MVP worked out before.
// Pure, tested (scripts/test-trybe-sample-score.ts).

import type { DeadlineItem } from '@/lib/trybe-deadline-board'
import type { SampleScore } from '@/lib/trybe-sample-deadlines'
import type { AttentionRow } from '@/lib/trybe-look'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const DAY = 86_400_000

/** Where TRYBE's Samples page reads the score. DevTools names the request
 *  sample-score; it sits beside /backend/api/creator/sample-requests. Tried
 *  in this order until one answers; SCOUT allows only these (1.63.0). */
export const SAMPLE_SCORE_PATHS = [
  '/backend/api/creator/sample-score',
  '/backend/api/creator/v2/sample-score',
  '/backend/api/creator/sample-requests/sample-score',
] as const

export interface TrybeAttention {
  sampleRequestId: string | null
  brandId: string | null
  brand: string
  product: string
  /** How many items were in the box. */
  itemCount: number | null
  /** TRYBE's word for where it stands ('in_grace'). */
  state: string
  /** "Submission due by Dec. 7", as TRYBE says it. */
  label: string
  /** TRYBE's sentence, its year left out. */
  detail: string
  /** Days left, as TRYBE counted them when it answered (negative when late). */
  daysLeft: number | null
}

export interface TrybeScoreRead {
  /** 'scored', or TRYBE's word for not scored yet. */
  state: string
  /** 0 to 100; null when TRYBE has not scored the creator yet. */
  score: number | null
  fulfilled: number | null
  total: number | null
  /** "31 of 37 samples fulfilled" */
  headline: string
  /** "6 samples impacting your score" */
  impact: string
  attention: TrybeAttention[]
  /** TRYBE's own "How it works": what counts, and by when. */
  explainer: string
  rules: Array<{ title: string; body: string }>
}

/** A sentence with its year left out: "by December 7, 2026." is "by December
 *  7." (MVP never writes the year), and no dashes. Pure. */
export function withoutYear(s: string): string {
  return s.replace(/\b([A-Z][a-z]{2,8}\.? \d{1,2}),? (19|20)\d{2}\b/g, '$1').replace(/\s*[–—]\s*/g, ', ').replace(/\s{2,}/g, ' ').trim()
}

/** TRYBE's sample score answer, read by TRYBE's own names. Null when it is
 *  not one. Pure. */
export function readTrybeSampleScore(json: unknown): TrybeScoreRead | null {
  const root = isObj(json) && isObj(json.data) && ('score' in json.data || 'numerator' in json.data || 'attention' in json.data) ? json.data : json
  if (!isObj(root)) return null
  const rawScore = num(root.score)
  const score = rawScore != null && rawScore >= 0 && rawScore <= 100 ? Math.round(rawScore) : null
  const fulfilled = num(root.numerator)
  const total = num(root.denominator)
  const state = str(root.state).toLowerCase()
  const attention: TrybeAttention[] = (Array.isArray(root.attention) ? root.attention : []).filter(isObj).map((a): TrybeAttention => {
    const brand = isObj(a.brand) ? a.brand : {}
    const cta = isObj(a.cta) ? a.cta : {}
    return {
      sampleRequestId: str(a.sampleRequestId) || null,
      brandId: str(brand.id) || str(cta.brandId) || null,
      brand: str(brand.name) || 'A brand',
      product: str(a.productTitle).slice(0, 160),
      itemCount: num(a.itemCount),
      state: str(a.state).toLowerCase(),
      label: withoutYear(str(a.label)),
      detail: withoutYear(str(a.detail)),
      daysLeft: num(a.daysLeft) != null ? Math.round(num(a.daysLeft) as number) : null,
    }
  })
  // Not TRYBE's score answer at all: nothing it names.
  if (score == null && fulfilled == null && !attention.length && !state) return null
  const summary = isObj(root.summary) ? root.summary : {}
  const ex = isObj(root.explainer) ? root.explainer : {}
  const rules = (Array.isArray(ex.rules) ? ex.rules : []).filter(isObj)
    .map((r) => ({ title: withoutYear(str(r.title)), body: withoutYear(str(r.body)) })).filter((r) => r.title && r.body).slice(0, 8)
  const counts = fulfilled != null && total != null ? `${fulfilled} of ${total} samples fulfilled` : ''
  return {
    state, score, fulfilled, total,
    headline: withoutYear(str(summary.headline)) || counts,
    impact: withoutYear(str(summary.impact)),
    attention,
    explainer: withoutYear(str(ex.body)),
    rules,
  }
}

/** TRYBE's score as the score MVP's pages draw. Null when TRYBE has not
 *  scored the creator. Pure. */
export function asSampleScore(r: TrybeScoreRead | null): SampleScore | null {
  if (!r || r.score == null) return null
  return { score: r.score, fulfilled: r.fulfilled, total: r.total, from: 'trybe' }
}

/** The calendar day TRYBE's days left lands on, at noon where the creator is
 *  (so it is the same day in every count MVP makes). Pure. */
export function dueFromDaysLeft(daysLeft: number, now = Date.now()): string {
  const d = new Date(now)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + daysLeft, 12).toISOString()
}

/** Each sample TRYBE lists, by its request id: the due date as TRYBE counts
 *  it. Pure. */
export function trybeDueDates(r: TrybeScoreRead | null, now = Date.now()): Map<string, string> {
  const out = new Map<string, string>()
  for (const a of r?.attention ?? []) if (a.sampleRequestId && a.daysLeft != null) out.set(a.sampleRequestId, dueFromDaysLeft(a.daysLeft, now))
  return out
}

/** The samples read from TRYBE, with TRYBE's own word on the ones it lists:
 *  owed, by TRYBE's date. A sample MVP had settled as sent but TRYBE still
 *  lists is owed (TRYBE's count is the one brands see). Pure. */
export function applyTrybeDue<T extends { id: string | null; dueAt: string | null; dueFromTrybe: boolean; fulfilled: boolean | null }>(samples: T[], r: TrybeScoreRead | null, now = Date.now()): T[] {
  const due = trybeDueDates(r, now)
  if (!due.size) return samples
  return samples.map((s) => (s.id && due.has(s.id) ? { ...s, dueAt: due.get(s.id) as string, dueFromTrybe: true, fulfilled: false } : s))
}

const toneOf = (a: TrybeAttention): AttentionRow['tone'] => {
  if (/late|overdue|miss|expired|past/.test(a.state) || (a.daysLeft != null && a.daysLeft < 0)) return 'late'
  if (a.daysLeft === 0) return 'today'
  return a.daysLeft != null && a.daysLeft <= 3 ? 'soon' : 'later'
}
const sameKey = (brand: string, product: string) => `${brand.trim().toLowerCase()}|${product.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`

/** TRYBE's Needs attention list, in TRYBE's words, soonest first, each tied
 *  to MVP's saved sample when there is one (for "I sent it"). Pure. */
export function trybeAttentionRows(r: TrybeScoreRead, items: DeadlineItem[], max = 5): { rows: AttentionRow[]; total: number } {
  const mine = new Map(items.map((x) => [sameKey(x.brand, x.product), x]))
  const sorted = [...r.attention].sort((a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999))
  const rows = sorted.slice(0, max).map((a, i): AttentionRow => {
    const m = mine.get(sameKey(a.brand, a.product))
    const days = a.daysLeft
    return {
      key: a.sampleRequestId || `${a.brandId ?? a.brand}-${i}`,
      brand: a.brand, brandId: a.brandId, product: a.product || 'Your sample',
      due: a.label || (days == null ? 'Submission due' : days < 0 ? `${-days} day${days === -1 ? '' : 's'} late` : days === 0 ? 'Submission due today' : `${days} day${days === 1 ? '' : 's'} left`),
      detail: a.detail,
      tone: toneOf(a), rowId: m?.rowId ?? null, fromTrybe: true,
    }
  })
  return { rows, total: r.attention.length }
}
