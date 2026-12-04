// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHAT TRYBE'S NEW ANALYTICS SENDS, READ EXACTLY (Seb, 2026-12-04: "Would be
// great to get the stuff that MVP cannot read yet, like where our ads ran,
// the hook rate, the hold rate ... let's read it straight from Tribe. So we
// are exact"). Seb pasted the answer of GET /backend/api/creator/v2/
// analytics?period=30d (SCOUT 1.47.0 already reads it); these are its new
// parts, by the names TRYBE uses:
//
//   metrics.holdRate                 the hold rate, in percent
//   spendShare[{platform,label,percent}], spendShareTitle   where the ads ran
//   retention {p0,p25,p50,p75,p95,p100}   viewers left at each point of a video
//   notReportedReasons {metric: words}    "Not reported by TikTok or AppLovin"
//   submissions {total,pending,approved,revisionRequested,denied,approvalRate}
//
// And what MVP says about them that TRYBE does not: what to film for the
// network the ads run on, and where in the video people leave.
// Pure, tested (scripts/test-trybe-ad-extras.ts).

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const num = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'string' && v.trim() !== '') { const n = Number(v.replace(/[%\s,]/g, '')); return Number.isFinite(n) ? n : null }
  return null
}
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

export interface SpendSlice { platform: string; label: string; percent: number }
export interface RetentionPoint { at: number; pct: number }
export interface AdExtras {
  /** Hold rate, in percent; null when TRYBE did not send it. */
  holdRate: number | null
  /** Where the ads ran, the biggest first; empty when not sent. */
  spendShare: SpendSlice[]
  spendTitle: string | null
  /** Viewers left at each point of a video (0, 25, 50, 75, 95, 100). */
  retention: RetentionPoint[]
  /** TRYBE's own words for a number some networks do not report, by metric. */
  notReported: Record<string, string>
  /** TRYBE's own approval rate, in percent. */
  approvalRate: number | null
}
export const NO_EXTRAS: AdExtras = { holdRate: null, spendShare: [], spendTitle: null, retention: [], notReported: {}, approvalRate: null }

const LABELS: Record<string, string> = { meta: 'Meta', tiktok: 'TikTok', applovin: 'AppLovin', google: 'Google', youtube: 'YouTube', snapchat: 'Snapchat', pinterest: 'Pinterest' }

/** The new parts of TRYBE's analytics answer. Pure. */
export function readAdExtras(json: unknown): AdExtras {
  const root = isObj(json) && isObj(json.data) ? json.data : json
  if (!isObj(root)) return { ...NO_EXTRAS }
  const metrics = isObj(root.metrics) ? root.metrics : {}
  const holdRate = num(metrics.holdRate ?? root.holdRate)

  const shares: SpendSlice[] = Array.isArray(root.spendShare)
    ? (root.spendShare as unknown[]).filter(isObj).map((s) => {
      const platform = str(s.platform).toLowerCase()
      return { platform, label: str(s.label) || LABELS[platform] || platform || 'Other', percent: num(s.percent ?? s.share ?? s.display) ?? NaN }
    }).filter((s) => Number.isFinite(s.percent) && s.percent >= 0)
    : []
  shares.sort((a, b) => b.percent - a.percent)

  const ret = isObj(root.retention) ? root.retention : null
  const retention: RetentionPoint[] = ret
    ? Object.entries(ret).map(([k, v]) => ({ at: Number(/^p(\d+)$/.exec(k)?.[1] ?? NaN), pct: num(v) ?? NaN }))
      .filter((p) => Number.isFinite(p.at) && Number.isFinite(p.pct)).sort((a, b) => a.at - b.at)
    : []

  const notReported: Record<string, string> = {}
  if (isObj(root.notReportedReasons)) for (const [k, v] of Object.entries(root.notReportedReasons)) if (str(v)) notReported[k] = str(v)

  const subs = isObj(root.submissions) ? root.submissions : null
  return { holdRate, spendShare: shares, spendTitle: str(root.spendShareTitle) || null, retention, notReported, approvalRate: subs ? num(subs.approvalRate) : null }
}

/** WHAT TO FILM FOR WHERE THE ADS RUN (MVP's, not TRYBE's): the network
 *  with most of the spend, and what works there. Null below half the spend,
 *  where no one network decides it. Pure. */
export function spendAdvice(shares: SpendSlice[]): { platform: string; text: string } | null {
  const top = shares[0]
  if (!top || top.percent < 50) return null
  const p = top.platform
  const text = p === 'meta'
    ? `${top.percent}% of what brands spend on your videos runs on Meta: Facebook and Instagram, mostly as Reels. Film upright, keep captions on for people watching without sound, and show the product in the first 2 seconds.`
    : p === 'tiktok'
      ? `${top.percent}% runs on TikTok. Talk to the camera, keep it native and fast, and open on the moment that makes people stop.`
      : p === 'applovin'
        ? `${top.percent}% runs on AppLovin, inside mobile apps and games, where most people watch without sound. Big captions, and the product on screen from the first frame.`
        : `${top.percent}% runs on ${top.label}. Make the first seconds count there.`
  return { platform: p, text }
}

/** WHERE PEOPLE LEAVE (MVP's, not TRYBE's): the biggest drop between two
 *  points of the retention curve, and what to change for it. Null with
 *  fewer than three points. Pure. */
export function retentionRead(points: RetentionPoint[]): { from: number; to: number; lost: number; text: string; endPct: number | null } | null {
  if (points.length < 3) return null
  let best = { from: points[0].at, to: points[1].at, lost: points[0].pct - points[1].pct }
  for (let i = 1; i < points.length - 1; i++) {
    const lost = points[i].pct - points[i + 1].pct
    if (lost > best.lost) best = { from: points[i].at, to: points[i + 1].at, lost }
  }
  const end = points.find((p) => p.at === 100)?.pct ?? null
  const before = points.find((p) => p.at === 75)?.pct ?? null
  const r1 = (n: number) => Math.round(n * 10) / 10
  const where = best.from === 0
    ? `The most leave in the first quarter of your videos (${r1(best.lost)} of every 100 viewers). The hook stops them; the start of the body loses them. Get to the product and the result sooner.`
    : best.from < 50
      ? `The most leave between ${best.from}% and ${best.to}% of the way through (${r1(best.lost)} of every 100). Cut the slow part in the middle.`
      : `The most leave between ${best.from}% and ${best.to}% (${r1(best.lost)} of every 100). Your videos hold well; tighten the ending.`
  const cta = before != null && end != null && before > end ? ` ${r1(before)}% are still watching at three quarters and ${r1(end)}% at the end, so say the call to action before the last quarter.` : ''
  return { ...best, lost: r1(best.lost), text: where + cta, endPct: end }
}

export const SPEND_COLORS: Record<string, string> = { meta: '#1877F2', tiktok: '#111827', applovin: '#9CA3AF', google: '#EA4335', youtube: '#FF0000', snapchat: '#FACC15', pinterest: '#E60023' }
export const spendColor = (platform: string, i: number) => SPEND_COLORS[platform] ?? ['#7C3AED', '#0EA5E9', '#F59E0B'][i % 3]
