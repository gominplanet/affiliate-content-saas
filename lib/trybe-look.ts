// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE'S NEW LOOK, BROUGHT IN (Seb, 2026-12-04: "I like the tribe's new look
// ... the row of tiles at the top ... The samples, scoring, 30 out of 37
// fulfilled, needs attention list ... a submit video button on every row ...
// an approval rate gauge. Let's take it and bring it in"). The sums behind
// it, pure and tested (scripts/test-trybe-look.ts); the pieces that draw it
// are components/labs/trybe-look.tsx.
//
// Where MVP does better than the screen it copies:
//   - the approval rate is counted as TRYBE counts it (approved out of the
//     videos a brand decided), so the two never disagree, and says how many
//     are still in review;
//   - the sample score says how far it rises if the videos owed are sent,
//     not only where it stands;
//   - every Needs attention row says what to do next besides Submit video:
//     write the scripts, or make the video in the Video Builder.

import type { DeadlineItem } from '@/lib/trybe-deadline-board'
import type { SampleScore } from '@/lib/trybe-sample-deadlines'

// ── the gauge ─────────────────────────────────────────────────────────────

export interface GaugePart { key: string; value: number; color: string }
export type GaugeArc = GaugePart & { from: number; to: number }

/** Each part's share of a half circle, in degrees from its left end (0) to
 *  its right end (180), with a small gap between parts. Parts of 0 take no
 *  room. Pure. */
export function gaugeArcs(parts: GaugePart[], gapDeg = 2.5): GaugeArc[] {
  const shown = parts.filter((p) => p.value > 0)
  const total = shown.reduce((s, p) => s + p.value, 0)
  if (!total) return []
  const gaps = gapDeg * Math.max(0, shown.length - 1)
  const room = 180 - gaps
  const out: GaugeArc[] = []
  let at = 0
  for (const p of shown) {
    const span = (p.value / total) * room
    out.push({ ...p, from: at, to: at + span })
    at += span + gapDeg
  }
  // The last one ends exactly at the right end, whatever the rounding.
  out[out.length - 1].to = 180
  return out
}

const r3 = (n: number) => Math.round(n * 1000) / 1000
/** An SVG path for a stretch of a half circle (0 is the left end, 180 the
 *  right end, over the top). Pure. */
export function arcPath(cx: number, cy: number, r: number, from: number, to: number): string {
  const at = (t: number) => { const a = ((180 - t) * Math.PI) / 180; return [r3(cx + r * Math.cos(a)), r3(cy - r * Math.sin(a))] }
  const [x0, y0] = at(from), [x1, y1] = at(to)
  return `M ${x0} ${y0} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x1} ${y1}`
}

// ── approval, as TRYBE counts it ─────────────────────────────────────────

/** Approved out of the videos brands decided (approved, revision, rejected),
 *  as TRYBE's Analytics shows it: 80 approved, 3 revision, 0 rejected is 96%,
 *  whatever is still pending. Null before any was decided. Pure. */
export function decidedApproval(c: { approved: number; revision: number; rejected: number }): number | null {
  const decided = c.approved + c.revision + c.rejected
  return decided ? c.approved / decided : null
}

export const SUB_COLORS = { approved: '#16A34A', pending: '#2563EB', revision: '#F59E0B', rejected: '#DC2626' } as const

// ── the sample score ─────────────────────────────────────────────────────

/** "30 of 37 samples fulfilled", and where the number came from. Pure. */
export function scoreLine(s: SampleScore | null): { score: number | null; line: string; from: string } {
  if (!s) return { score: null, line: 'Not read yet', from: '' }
  const of = s.fulfilled != null && s.total != null ? `${s.fulfilled} of ${s.total} samples fulfilled` : `${s.score} of 100`
  return { score: s.score, line: of, from: s.from === 'trybe' ? 'TRYBE’s own score' : 'Counted by MVP from your samples and videos' }
}

/** Where the score goes if the videos owed are sent: fulfilled up by the
 *  number owed, never past every sample. Null when TRYBE's counts are not
 *  known or nothing is owed. Pure. */
export function scoreLift(s: SampleScore | null, owed: number): { after: number; n: number } | null {
  if (!s || s.fulfilled == null || !s.total || owed <= 0) return null
  const n = Math.min(owed, s.total - s.fulfilled)
  if (n <= 0) return null
  return { after: Math.round(((s.fulfilled + n) / s.total) * 100), n }
}

// ── needs attention ──────────────────────────────────────────────────────

export interface AttentionRow {
  key: string
  brand: string
  brandId: string | null
  product: string
  /** "Submission due by Dec 7", or "3 days late, due Dec 1". */
  due: string
  /** "Submit a video for this brand by December 7. 3 days left." */
  detail: string
  tone: 'late' | 'today' | 'soon' | 'later'
  rowId: string | null
  fromTrybe: boolean
}

const short = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
const long = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

/** The sample videos owed, soonest first, said as TRYBE's Samples page says
 *  them (the date as TRYBE gave it, or "about" when MVP worked it out). The
 *  year is never written. Pure. */
export function needsAttention(items: DeadlineItem[], max = 5): { rows: AttentionRow[]; total: number } {
  const sorted = [...items].sort((a, b) => a.days - b.days)
  const rows = sorted.slice(0, max).map((x): AttentionRow => {
    const about = x.fromTrybe ? '' : 'about '
    const tone = x.days < 0 ? 'late' : x.days === 0 ? 'today' : x.days <= 3 ? 'soon' : 'later'
    return {
      key: x.key, brand: x.brand, brandId: x.brandId, product: x.product, rowId: x.rowId, fromTrybe: x.fromTrybe, tone,
      due: x.days < 0 ? `${plural(-x.days, 'day')} late, due ${about}${short(x.dueAt)}` : x.days === 0 ? `Submission due today` : `Submission due by ${about}${short(x.dueAt)}`,
      detail: x.days < 0 ? `Send it now, or ask the brand for a few more days.`
        : x.days === 0 ? `Submit a video for this brand today.`
        : `Submit a video for this brand by ${about}${long(x.dueAt)}. ${plural(x.days, 'day')} left.`,
    }
  })
  return { rows, total: items.length }
}

// ── each sample's status ─────────────────────────────────────────────────

export type PillTone = 'pending' | 'approved' | 'denied' | 'cancelled' | 'done'
export interface SamplePill { label: string; tone: PillTone; ship: string | null }

/** A sample's status as TRYBE's Samples page shows it (Pending, Approved,
 *  Denied, Cancelled), with where the box is: waiting for the brand to ship,
 *  on its way, delivered, or its video already sent. Pure. */
export function samplePill(d: { status: string; shippedAt?: string | null; deliveredAt?: string | null; fulfilled?: boolean | null }): SamplePill {
  const s = String(d.status || '').toLowerCase().replace(/[\s-]+/g, '_')
  if (/cancel|expire/.test(s)) return { label: 'Cancelled', tone: 'cancelled', ship: null }
  if (/reject|declin|denied/.test(s)) return { label: 'Denied', tone: 'denied', ship: null }
  if (d.fulfilled === true) return { label: 'Video sent', tone: 'done', ship: null }
  const delivered = !!d.deliveredAt || /^(delivered|received|complete|completed|fulfilled)$/.test(s)
  if (delivered) return { label: 'Approved', tone: 'approved', ship: 'Delivered, video owed' }
  if (d.shippedAt || /ship|transit|on_the_way|dispatch/.test(s)) return { label: 'Approved', tone: 'approved', ship: 'On its way' }
  if (/approv|accept/.test(s)) return { label: 'Approved', tone: 'approved', ship: 'Waiting for brand to ship' }
  return { label: 'Pending', tone: 'pending', ship: null }
}

export const PILL_COLORS: Record<PillTone, { fg: string; bg: string }> = {
  pending: { fg: '#2563EB', bg: 'rgba(37,99,235,0.12)' },
  approved: { fg: '#15803D', bg: 'rgba(22,163,74,0.13)' },
  denied: { fg: '#DC2626', bg: 'rgba(220,38,38,0.12)' },
  cancelled: { fg: '#DC2626', bg: 'rgba(220,38,38,0.08)' },
  done: { fg: '#0F766E', bg: 'rgba(15,118,110,0.13)' },
}
