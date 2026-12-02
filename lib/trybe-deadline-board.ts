// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// DEADLINES (Seb, 2026-12-02: "we also need a better way of seeing deadlines
// .. call it Deadlines and have it a sub menu of Home .. this is super
// important and needs to be prominent .. when users have multiple brands we
// need to be able to alert them of submission deadlines easily and quickly
// and very visually").
//
// Every sample video still owed to a brand, from the same reads as This week
// (lib/trybe-sample-deadlines): TRYBE's sample requests read through SCOUT
// this visit, else as MVP kept them last time. A sample ticked Submitted on
// MVP, or that TRYBE says was fulfilled, is done; one more than 14 days late
// is left out (TRYBE has closed it). Sorted into buckets by how close it is,
// laid on a 14 day strip, and grouped by brand.
//
// Pure, so it is tested (scripts/test-trybe-deadlines.ts).

import { dueState, dueWords, OVERDUE_KEEP_DAYS, type SampleDeadline } from '@/lib/trybe-sample-deadlines'

export type Bucket = 'late' | 'today' | 'soon' | 'week' | 'later'
export const BUCKETS: Bucket[] = ['late', 'today', 'soon', 'week', 'later']
export const BUCKET_WORDS: Record<Bucket, string> = { late: 'Late', today: 'Due today', soon: 'Next 3 days', week: 'This week', later: 'Later' }
/** Colour per bucket: red, red, amber, yellow, grey. */
export const BUCKET_COLOR: Record<Bucket, string> = { late: '#DC2626', today: '#E11D48', soon: '#D97706', week: '#CA8A04', later: '#64748B' }

export interface DeadlineItem {
  key: string
  brand: string
  brandId: string | null
  product: string
  dueAt: string
  /** TRYBE sent the date; false when it was worked out as 14 days from delivery. */
  fromTrybe: boolean
  deliveredAt: string | null
  /** The saved sample on MVP, to tick Submitted; null when only TRYBE has it. */
  rowId: string | null
  filmed: boolean
  bucket: Bucket
  /** Days left (negative when late). */
  days: number
}

/** A saved sample as MVP keeps it (app/api/labs/trybe/samples). */
export interface SavedSample {
  id: string; brand_id?: string | null; brand_name: string; product: string
  filmed_at?: string | null; submitted_at?: string | null
  due_at?: string | null; due_estimated?: boolean | null; delivered_at?: string | null; trybe_status?: string | null; trybe_fulfilled?: boolean | null
}

export const sampleKey = (brand: string, product: string) => `${brand.trim().toLowerCase()}|${product.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`

/** Which bucket a due date falls in. Pure. */
export function bucketOf(days: number): Bucket {
  return days < 0 ? 'late' : days === 0 ? 'today' : days <= 3 ? 'soon' : days <= 7 ? 'week' : 'later'
}

/** Every sample video still owed, soonest first: TRYBE's live read when there
 *  is one (cancelled or declined ones left out), else what MVP kept. Pure. */
export function deadlineItems(saved: SavedSample[], live: Array<SampleDeadline & { cancelled?: boolean }> | null, now = Date.now()): DeadlineItem[] {
  const byKey = new Map(saved.map((r) => [sampleKey(r.brand_name, r.product), r]))
  const submitted = new Set(saved.filter((r) => r.submitted_at).map((r) => sampleKey(r.brand_name, r.product)))
  const raw = live
    ? live.filter((d) => d.brand && d.dueAt && d.fulfilled !== true && !d.cancelled).map((d) => ({ brand: d.brand as string, brandId: d.brandId, product: d.product, dueAt: d.dueAt as string, fromTrybe: d.dueFromTrybe, deliveredAt: d.deliveredAt }))
    : saved.filter((r) => r.due_at && r.trybe_fulfilled !== true).map((r) => ({ brand: r.brand_name, brandId: r.brand_id ?? null, product: r.product, dueAt: r.due_at as string, fromTrybe: r.due_estimated !== true, deliveredAt: r.delivered_at ?? null }))
  const seen = new Set<string>()
  const out: DeadlineItem[] = []
  for (const x of raw) {
    const key = sampleKey(x.brand, x.product)
    if (seen.has(key) || submitted.has(key)) continue
    const st = dueState(x.dueAt, now)
    if (!st || st.days < -OVERDUE_KEEP_DAYS) continue
    seen.add(key)
    const row = byKey.get(key)
    out.push({ ...x, key, rowId: row?.id ?? null, filmed: !!row?.filmed_at, bucket: bucketOf(st.days), days: st.days })
  }
  return out.sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt) || a.brand.localeCompare(b.brand))
}

/** How many in each bucket, and across how many brands. Pure. */
export function bucketCounts(items: DeadlineItem[]): Record<Bucket, { n: number; brands: number }> {
  const out = Object.fromEntries(BUCKETS.map((b) => [b, { n: 0, brands: 0 }])) as Record<Bucket, { n: number; brands: number }>
  for (const b of BUCKETS) {
    const xs = items.filter((x) => x.bucket === b)
    out[b] = { n: xs.length, brands: new Set(xs.map((x) => x.brand.toLowerCase())).size }
  }
  return out
}

/** The one line at the top. Pure. */
export function headline(items: DeadlineItem[]): string {
  if (!items.length) return 'Nothing due: no sample video is owed to a brand right now.'
  const c = bucketCounts(items)
  const urgent = c.late.n + c.today.n + c.soon.n
  const brands = new Set(items.map((x) => x.brand.toLowerCase())).size
  const parts = [c.late.n && `${c.late.n} late`, c.today.n && `${c.today.n} due today`, c.soon.n && `${c.soon.n} in the next 3 days`].filter(Boolean)
  const all = `${items.length} sample video${items.length === 1 ? '' : 's'} owed to ${brands} brand${brands === 1 ? '' : 's'}`
  return urgent ? `${parts.join(', ')}. ${all}.` : `Nothing due in the next 3 days. ${all}.`
}

/** The big words on each card: "3 days late", "Due today", "1 day left". Pure. */
export function countdownWords(days: number): string {
  if (days < 0) return `${-days} day${days === -1 ? '' : 's'} late`
  if (days === 0) return 'Due today'
  return `${days} day${days === 1 ? '' : 's'} left`
}

/** The date line under the product: the due date, and how it was known. Pure. */
export function dueLine(x: Pick<DeadlineItem, 'dueAt' | 'fromTrybe' | 'deliveredAt'>, now = Date.now()): string {
  const delivered = x.deliveredAt ? `Delivered ${new Date(x.deliveredAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}. ` : ''
  return `${delivered}${dueWords(x.dueAt, x.fromTrybe, now)}${x.fromTrybe ? '' : ' (14 days from delivery; TRYBE did not send the date)'}`
}

export interface StripDay { key: string; label: string; date: string | null; items: DeadlineItem[]; worst: Bucket | null; today: boolean }

/** The strip: everything late in one cell, then each of the next 14 days. Pure. */
export function deadlineStrip(items: DeadlineItem[], now = Date.now(), days = 14): StripDay[] {
  const worst = (xs: DeadlineItem[]) => (xs.length ? BUCKETS.find((b) => xs.some((x) => x.bucket === b)) ?? null : null)
  const late = items.filter((x) => x.days < 0)
  const out: StripDay[] = [{ key: 'late', label: 'Late', date: null, items: late, worst: worst(late), today: false }]
  const d0 = new Date(now)
  for (let i = 0; i < days; i++) {
    const d = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i)
    const xs = items.filter((x) => x.days === i)
    out.push({ key: `d${i}`, label: i === 0 ? 'Today' : d.toLocaleDateString('en-US', { weekday: 'short' }), date: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), items: xs, worst: worst(xs), today: i === 0 })
  }
  return out
}

export interface BrandDeadlines { brand: string; brandId: string | null; items: DeadlineItem[]; next: DeadlineItem; late: number; urgent: number }

/** By brand: each brand's samples owed, the brand with the most pressing one first. Pure. */
export function byBrand(items: DeadlineItem[]): BrandDeadlines[] {
  const map = new Map<string, DeadlineItem[]>()
  for (const x of items) { const k = x.brand.trim().toLowerCase(); map.set(k, [...(map.get(k) ?? []), x]) }
  return [...map.values()].map((xs) => {
    const sorted = [...xs].sort((a, b) => a.days - b.days)
    return { brand: sorted[0].brand, brandId: sorted.find((x) => x.brandId)?.brandId ?? null, items: sorted, next: sorted[0], late: sorted.filter((x) => x.days < 0).length, urgent: sorted.filter((x) => x.days <= 3).length }
  }).sort((a, b) => a.next.days - b.next.days || b.items.length - a.items.length || a.brand.localeCompare(b.brand))
}

/** Two letters for a brand's badge. Pure. */
export function initials(brand: string): string {
  const w = brand.replace(/[^A-Za-z0-9 ]+/g, ' ').trim().split(/\s+/).filter(Boolean)
  return ((w[0]?.[0] ?? '?') + (w[1]?.[0] ?? w[0]?.[1] ?? '')).toUpperCase()
}
