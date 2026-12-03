// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A SAMPLE IS DONE WHEN ITS VIDEO WENT TO THE BRAND (Seb, 2026-12-03: "check
// alejandro.. Says 25 late but he delivered and got those approved and
// everything so it shouldn't show up"). TRYBE's sample requests do not say
// that a video was sent for them (lib/trybe-sample-deadlines looked for a
// "fulfilled" or "submitted" field that TRYBE does not send), so a delivered
// sample stayed "late" after its video was approved. The creator's own
// submissions to each brand (GET /backend/api/creator/v2/brands/{id}/
// submissions, which SCOUT already reads for Submissions) say it: a video
// sent to that brand after the sample arrived settles that sample.
//
// Matched one video to one sample, within each brand: a video naming the
// sample's product first, then the oldest sample still open. A video the
// brand rejected does not settle anything (it may ask for another); one in
// review, asked for changes or approved does. A brand whose submissions
// could not be read is left as it was, never settled on a guess.

import { readSubmissions, type Submission } from '@/lib/trybe-mybrands'
import type { SampleDeadline } from '@/lib/trybe-sample-deadlines'

const DAY = 86_400_000
/** A video sent a day before TRYBE marked the sample delivered still counts. */
const EARLY_MS = DAY
/** At most this many brands' submissions are read per check. */
export const SETTLE_BRANDS_MAX = 40

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
/** Does a video's product name the sample's product (either way round)? Pure. */
export function sameProduct(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = norm(a || ''), y = norm(b || '')
  if (x.length < 3 || y.length < 3) return false
  return x.includes(y) || y.includes(x)
}

/** When the sample could first be filmed: delivered, else shipped, else approved, else requested. */
const fromOf = (d: SampleDeadline): number | null => {
  for (const v of [d.deliveredAt, d.shippedAt, d.approvedAt, d.requestedAt]) { const t = Date.parse(String(v ?? '')); if (Number.isFinite(t)) return t }
  return null
}

export type Settled = SampleDeadline & { settledBy?: { submissionId: string; status: string; at: number | null } }

/** The samples, each one a video settled marked fulfilled, with the video
 *  that settled it. `subsByBrand` holds only brands whose submissions were
 *  read; the others are left as they were. Pure. */
export function settleBySubmissions(samples: SampleDeadline[], subsByBrand: Map<string, Submission[]>): Settled[] {
  const out: Settled[] = samples.map((d) => ({ ...d }))
  const byBrand = new Map<string, number[]>()
  out.forEach((d, i) => { if (d.brandId && d.fulfilled !== true && subsByBrand.has(d.brandId)) byBrand.set(d.brandId, [...(byBrand.get(d.brandId) ?? []), i]) })
  for (const [brandId, idxs] of byBrand) {
    const subs = (subsByBrand.get(brandId) ?? []).filter((s) => s.status !== 'rejected').slice().sort((a, b) => (a.at ?? 0) - (b.at ?? 0))
    const used = new Set<string>()
    const open = idxs.slice().sort((a, b) => (fromOf(out[a]) ?? 0) - (fromOf(out[b]) ?? 0))
    const fits = (i: number, s: Submission) => { const from = fromOf(out[i]); return s.at == null || from == null || s.at >= from - EARLY_MS }
    const settle = (i: number, s: Submission) => { used.add(s.id); out[i] = { ...out[i], fulfilled: true, settledBy: { submissionId: s.id, status: s.rawStatus || s.status, at: s.at } } }
    // A video naming the sample's product first.
    for (const i of open) {
      const s = subs.find((x) => !used.has(x.id) && sameProduct(x.product, out[i].product) && fits(i, x))
      if (s) settle(i, s)
    }
    // Then the oldest sample still open takes the oldest video left that fits.
    for (const i of open) {
      if (out[i].fulfilled === true) continue
      const s = subs.find((x) => !used.has(x.id) && fits(i, x) && !(x.product && out.some((o, k) => k !== i && o.brandId === brandId && o.fulfilled !== true && sameProduct(x.product, o.product))))
      if (s) settle(i, s)
    }
  }
  return out
}

type Ask = (method: 'GET', path: string) => Promise<{ ok: boolean; status?: number; json?: unknown; error?: string }>

/** Read the submissions of each brand that still has a sample open, and
 *  settle what they cover. Says how many brands could not be read. Never throws. */
export async function settleWithTrybe(samples: SampleDeadline[], ask: Ask): Promise<{ samples: Settled[]; read: number; failed: number }> {
  const brands = [...new Set(samples.filter((d) => d.brandId && d.fulfilled !== true && (d.deliveredAt || d.dueAt)).map((d) => d.brandId as string))].slice(0, SETTLE_BRANDS_MAX)
  const subsByBrand = new Map<string, Submission[]>()
  let failed = 0
  for (const id of brands) {
    const r = await ask('GET', `/backend/api/creator/v2/brands/${encodeURIComponent(id)}/submissions?period=all&page=1&limit=50`).catch(() => null)
    if (r && r.ok) subsByBrand.set(id, readSubmissions(r.json))
    else failed++
  }
  return { samples: settleBySubmissions(samples, subsByBrand), read: subsByBrand.size, failed }
}
