// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ONE BRAND, EVERYTHING MVP KNOWS (Seb, 2026-11-06: "a very high-end output
// of information, of data that comes from Tribe"). TrybeDaily shows what
// TRYBE's own list shows. MVP adds what only MVP has: what its creators got
// back from the brand (approved, paid, how fast), whether the samples they
// asked for came, whether the brand answered their messages, its Meta ads
// over time, its products open to samples, and its videos in TRYBE's Top 100.
//
// The scorecard reads six things a creator asks before spending a sample and
// a day of filming on a brand: does it pay, does it spend on ads, does it
// send samples, does it approve, does it decide fast, is there room. Each is
// said with where it came from, and anything not read is said as not read,
// never scored as good or bad.
//
// Members' numbers follow lib/trybe-changes poolBrands: shown only once
// POOL_MIN members have them and no one member is more than half, so no
// member's own results can be read back.
//
// Pure, so the page, the server and the tests read one copy.

import { partWord, readStarsOf, type TrybeScoreParts } from './trybe-score'
import { POOL_MIN, POOL_MAX_SHARE, type ChangeKind, changeLine } from '@/lib/trybe-changes'
import { SAMPLE_WAIT_DAYS } from '@/lib/trybe-top100'
import { NEW_BRAND_WORDS, NEW_BRAND_WHY } from '@/lib/trybe-pick'

const DAY = 86_400_000

/** Rounded to the nearest 5 points, so a small pool never reads exact. */
const to5 = (x: number) => Math.round((x * 100) / 5) * 5

// ── SAMPLES, AS MVP CREATORS LOGGED THEM ────────────────────────────────────

export interface SamplePool {
  shown: boolean
  /** How many MVP creators asked it for a sample: "at least POOL_MIN" once shown. */
  members: number
  /** Of the samples asked for, the share that arrived (rounded to 5 points). */
  arrivedRate: number | null
  /** The middle number of days from asking to arriving. */
  medianDays: number | null
  /** Asked SAMPLE_WAIT_DAYS ago or more and still nothing. */
  waitingLong: number
  why: string | null
}

/** Members' sample requests to one brand, pooled. Pure. */
export function samplePool(rows: Array<{ user_id: string; requested_at: string | null; received_at: string | null }>, now = Date.now()): SamplePool {
  const asked = rows.filter((r) => r.requested_at || r.received_at)
  const members = fairPool(asked).members
  if (!fairPool(asked).fair) {
    return { shown: false, members: Math.min(members, POOL_MIN), arrivedRate: null, medianDays: null, waitingLong: 0,
      why: members < POOL_MIN ? `Shown once ${POOL_MIN} MVP creators have asked it for a sample.` : 'Not shown yet: one creator is most of these requests.' }
  }
  // Only asks old enough to have arrived count toward the rate, and that
  // set must itself be POOL_MIN creators with no one most of it: a rate from
  // the one creator who asked weeks ago is that creator's own result.
  const due = asked.filter((r) => r.received_at || (r.requested_at && now - Date.parse(r.requested_at) >= SAMPLE_WAIT_DAYS * DAY))
  const arrived = due.filter((r) => r.received_at)
  const timed = arrived.filter((r) => {
    const d = r.requested_at && r.received_at ? (Date.parse(r.received_at) - Date.parse(r.requested_at)) / DAY : NaN
    return Number.isFinite(d) && d >= 0 && d < 120
  })
  const days = timed.map((r) => (Date.parse(r.received_at as string) - Date.parse(r.requested_at as string)) / DAY).sort((a, b) => a - b)
  const waiting = asked.filter((r) => !r.received_at && r.requested_at && now - Date.parse(r.requested_at) >= SAMPLE_WAIT_DAYS * DAY).length
  const dueOk = fairPool(due).fair
  return {
    shown: true, members: POOL_MIN,
    arrivedRate: dueOk ? to5(arrived.length / due.length) : null,
    medianDays: fairPool(timed).fair && days.length ? Math.max(1, Math.round(days[Math.floor(days.length / 2)])) : null,
    // Two or more, so one late sample never singles anyone out.
    waitingLong: dueOk && waiting >= 2 ? waiting : 0,
    why: dueOk ? null : `Arrival is shown once ${POOL_MIN} MVP creators asked it 3 or more weeks ago.`,
  }
}

/** Whether a set of members' rows can be shown: POOL_MIN creators or more,
 *  and no one creator more than POOL_MAX_SHARE of the rows. Pure. */
export function fairPool(rows: Array<{ user_id: string }>): { fair: boolean; members: number } {
  const by = new Map<string, number>()
  for (const r of rows) by.set(r.user_id, (by.get(r.user_id) || 0) + 1)
  const members = by.size
  return { fair: members >= POOL_MIN && rows.length > 0 && Array.from(by.values()).every((n) => n / rows.length <= POOL_MAX_SHARE), members }
}

// ── REPLIES, AS MVP CREATORS SAW THEM ───────────────────────────────────────

export interface ReplyPool {
  shown: boolean
  members: number
  /** Of the requests MVP creators sent, the share the brand answered. */
  rate: number | null
  /** The middle number of days to the answer. */
  medianDays: number | null
  why: string | null
}

/** Members' requests to one brand and whether it answered, pooled. Pure. */
export function replyPool(rows: Array<{ user_id: string; status: string | null; sent_at: string | null; replied_at: string | null }>): ReplyPool {
  const sent = rows.filter((r) => (r.status === 'sent' || r.status === 'already') && r.sent_at)
  const pool = fairPool(sent)
  if (!pool.fair) {
    return { shown: false, members: Math.min(pool.members, POOL_MIN), rate: null, medianDays: null,
      why: pool.members < POOL_MIN ? `Shown once ${POOL_MIN} MVP creators have messaged it.` : 'Not shown yet: one creator is most of these messages.' }
  }
  const replied = sent.filter((r) => r.replied_at)
  const timed = replied.filter((r) => { const d = (Date.parse(r.replied_at as string) - Date.parse(r.sent_at as string)) / DAY; return Number.isFinite(d) && d >= 0 && d < 90 })
  const days = timed.map((r) => (Date.parse(r.replied_at as string) - Date.parse(r.sent_at as string)) / DAY).sort((a, b) => a - b)
  // How fast only from POOL_MIN creators who got an answer, never one creator's own wait.
  return { shown: true, members: POOL_MIN, rate: to5(replied.length / sent.length), medianDays: fairPool(timed).fair && days.length ? Math.round(days[Math.floor(days.length / 2)] * 10) / 10 : null, why: null }
}

// ── META ADS OVER TIME ──────────────────────────────────────────────────────

export interface SeriesPoint { at: string; value: number }

/** The brand's Meta ads counts over time, from MVP's changes log ("ads": from
 *  before to after) and its latest count. Oldest first, one point a day at
 *  most (the day's last count). Pure. */
export function metaSeries(changes: Array<{ kind: string; before: string | null; after: string | null; at: string }>, latest: { count: number | null; at: string | null }): SeriesPoint[] {
  const pts: SeriesPoint[] = []
  const num = (v: string | null) => { const n = Number(v); return v != null && v !== '' && Number.isFinite(n) && n >= 0 ? n : null }
  const ads = changes.filter((c) => c.kind === 'ads' && Number.isFinite(Date.parse(c.at))).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  if (ads.length) {
    const first = num(ads[0].before)
    // The count before the first change, a day earlier, so the line starts where it was.
    if (first != null) pts.push({ at: new Date(Date.parse(ads[0].at) - DAY).toISOString(), value: first })
    for (const c of ads) { const a = num(c.after); if (a != null) pts.push({ at: c.at, value: a }) }
  }
  if (latest.count != null && latest.at && Number.isFinite(Date.parse(latest.at))) {
    const last = pts[pts.length - 1]
    if (!last || Date.parse(latest.at) > Date.parse(last.at)) pts.push({ at: latest.at, value: latest.count })
  }
  const byDay = new Map<string, SeriesPoint>()
  for (const p of pts) byDay.set(p.at.slice(0, 10), p)
  return Array.from(byDay.values()).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}

/** How a series moved, in words: "up 14 in 30 days". Null with fewer than two points. Pure. */
export function seriesMove(pts: SeriesPoint[], unit: string): string | null {
  if (pts.length < 2) return null
  const a = pts[0], b = pts[pts.length - 1]
  const days = Math.max(1, Math.round((Date.parse(b.at) - Date.parse(a.at)) / DAY))
  const d = b.value - a.value
  if (d === 0) return `steady at ${b.value} ${unit} over ${days} day${days === 1 ? '' : 's'}`
  return `${d > 0 ? 'up' : 'down'} ${Math.abs(d)} ${unit} in ${days} day${days === 1 ? '' : 's'}`
}

// ── WHAT HAPPENED TO IT ON TRYBE ────────────────────────────────────────────

export interface TimelineItem { at: string; kind: ChangeKind; line: string }

/** The brand's changes on TRYBE, newest first, in plain words. Pure. */
export function timelineOf(changes: Array<{ kind: string; before: string | null; after: string | null; at: string }>): TimelineItem[] {
  const kinds: ChangeKind[] = ['new', 'left', 'back', 'pay', 'tier', 'ads', 'top100']
  return changes
    .filter((c) => (kinds as string[]).includes(c.kind) && Number.isFinite(Date.parse(c.at)))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .map((c) => ({ at: c.at, kind: c.kind as ChangeKind, line: changeLine({ kind: c.kind as ChangeKind, before: c.before, after: c.after }) }))
}

// ── ITS PRODUCTS ON TRYBE ───────────────────────────────────────────────────

export interface DossierProduct { name: string; image: string | null; price: string | null; samples: boolean; featured: boolean; options: number }

/** TRYBE's public product list for the brand, for the page: active products,
 *  featured first, then open to samples. Only an explicit yes is a sample. Pure. */
export function dossierProducts(json: unknown): DossierProduct[] {
  const o = json && typeof json === 'object' ? json as Record<string, unknown> : {}
  const list = Array.isArray(o.data) ? o.data : Array.isArray(json) ? json : []
  const out: DossierProduct[] = []
  const seen = new Set<string>()
  for (const raw of list as unknown[]) {
    if (!raw || typeof raw !== 'object') continue
    const p = raw as Record<string, unknown>
    if (p.isActive === false) continue
    const name = String(p.title ?? p.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 140)
    if (!name || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    const meta = p.metadata && typeof p.metadata === 'object' ? p.metadata as Record<string, unknown> : {}
    const edges = meta.variants && typeof meta.variants === 'object' && Array.isArray((meta.variants as Record<string, unknown>).edges) ? (meta.variants as Record<string, unknown>).edges as unknown[] : []
    const prices = edges.map((e) => Number((e as { node?: { price?: unknown } })?.node?.price)).filter((n) => Number.isFinite(n) && n > 0)
    const lo = prices.length ? Math.min(...prices) : NaN
    const hi = prices.length ? Math.max(...prices) : NaN
    const money = (n: number) => `$${n.toFixed(2).replace(/\.00$/, '')}`
    const img = String(p.imageUrl ?? '')
    out.push({
      name, image: /^https:\/\//i.test(img) ? img : null,
      price: Number.isFinite(lo) ? (hi > lo ? `${money(lo)} to ${money(hi)}` : money(lo)) : null,
      samples: p.allowSamples === true, featured: p.isFeatured === true, options: edges.length,
    })
  }
  return out.sort((a, b) => Number(b.featured) - Number(a.featured) || Number(b.samples) - Number(a.samples))
}

// ── THE SCORECARD ───────────────────────────────────────────────────────────

export type Grade = 'strong' | 'fair' | 'weak' | 'unknown'
export type DimensionId = 'pay' | 'ads' | 'samples' | 'approval' | 'speed' | 'room'

export interface Dimension {
  id: DimensionId
  label: string
  grade: Grade
  /** 0 to 100, null when not read. */
  score: number | null
  /** The figure, short: "$45 a video", "38 Meta ads", "Not read". */
  value: string
  /** Where it came from, or why it is not known. */
  source: string
}

/** WHAT TRYBE ITSELF SHOWS about the brand (Seb, 2026-11-18: "I'm also not a
 *  huge fan of saying not enough yet, not enough yet, not known, depends on
 *  sales. We've got to figure out how to get this information from Tribe"):
 *  its creators, its rating, its TRYBE score and the videos it approved, from
 *  MVP's copy of TRYBE's list and the brand's own page read through SCOUT.
 *  Each box uses these when MVP creators' own results are not there yet. */
export interface TrybeFacts { creators: number | null; rating: number | null; reviews: number | null; score: number | null; approvedVideos: number | null; parts?: TrybeScoreParts | null }

export interface ScoreInput {
  /** percent: its % of sales; maxPer: the most one video can earn (lib/trybe-pay); earned: TRYBE's payout range. */
  pay: { dollars: number | null; short: string | null; basis: string | null; percent?: number | null; maxPer?: number | null; earned?: string | null }
  trybe?: TrybeFacts | null
  meta: { count: number | null; own: boolean; fresh: boolean; top100Hits: number | null }
  samples: { trybe: boolean | null; products: { open: number; total: number } | null; pool: SamplePool | null }
  pool: { approvalRate: number | null; reviewDays: number | null; slowShare: number | null } | null
  crowd: { level: 'open' | 'filling' | 'crowded' | null; why: string | null } | null
  replies: ReplyPool | null
}

const gradeOf = (score: number | null): Grade => (score == null ? 'unknown' : score >= 70 ? 'strong' : score >= 45 ? 'fair' : 'weak')
const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)))

/** The six things, each graded with where it came from. Pure. */
export function scorecard(s: ScoreInput): Dimension[] {
  const dims: Dimension[] = []

  // PAY: dollars per approved video when there is a figure ($60+ is top of
  // TRYBE, $15 the floor); else its % of sales, as TRYBE writes it (15% and
  // up is good, 10% the norm). A cap on what one video earns holds it down.
  {
    const d = s.pay.dollars
    const pct = s.pay.percent ?? null
    const max = s.pay.maxPer ?? null
    let score: number | null = null
    let value = s.pay.short || 'Pay not listed'
    let source = s.pay.short ? 'Pays on results only' : 'TRYBE shows no pay for it: open it on TRYBE to see its terms'
    if (d != null) {
      score = clamp(((d - 10) / 50) * 100)
      value = `$${Math.round(d)} a video`
      source = s.pay.basis === 'members' ? 'From MVP creators’ results' : s.pay.basis === 'yours' ? 'From your own results' : 'From its pay terms on TRYBE'
    } else if (pct != null) {
      score = pct >= 15 ? 80 : pct >= 10 ? 65 : pct >= 7 ? 50 : pct >= 5 ? 35 : 15
      value = `${pct}% of sales`
      // TRYBE's range is "$10K+"; a brand too new for one says "New!", which
      // is no amount ("Its creators have earned New!", 2026-12-16).
      source = `Paid on the sales your videos make${s.pay.earned && /\d/.test(s.pay.earned) ? `. Its creators have earned ${s.pay.earned}` : s.pay.earned ? '. TRYBE shows no creator earnings for it yet' : ''}`
    }
    if (max != null) {
      const w = max >= 1000 ? `$${(Math.round(max / 100) / 10).toLocaleString('en-US')}K` : `$${Math.round(max)}`
      score = score == null ? 20 : Math.min(score, 25)
      value = `${value}, max ${w}`
      source = `Capped: one video earns no more than ${w}, however well it sells.`
    }
    dims.push({ id: 'pay', label: 'Pays', grade: gradeOf(score), score, value, source })
  }

  // AD SPEND: its own Meta ads running now, and its videos in TRYBE's Top 100.
  {
    const m = s.meta
    let score: number | null = null
    let value = 'Not counted'
    let source = 'MVP has not counted its Meta ads yet'
    if (m.count != null && m.fresh && m.own) {
      score = clamp(m.count >= 40 ? 100 : m.count >= 20 ? 85 : m.count >= 8 ? 70 : m.count >= 3 ? 50 : m.count >= 1 ? 35 : 5)
      if ((m.top100Hits ?? 0) > 0) score = clamp(score + 15)
      value = `${m.count} Meta ad${m.count === 1 ? '' : 's'}`
      source = `Running now, Meta Ad Library${(m.top100Hits ?? 0) > 0 ? `, and ${m.top100Hits} video${m.top100Hits === 1 ? '' : 's'} in TRYBE’s Top 100` : ''}`
    } else if (m.count != null && m.fresh && !m.own) {
      value = 'Unclear'
      source = 'Its name is too common to count on Meta'
    } else if ((m.top100Hits ?? 0) > 0) {
      score = 75
      value = `${m.top100Hits} in Top 100`
      source = 'Videos in TRYBE’s Top 100 run as its ads'
    }
    dims.push({ id: 'ads', label: 'Spends on ads', grade: gradeOf(score), score, value, source })
  }

  // SAMPLES: MVP creators' arrivals first, then its products, then TRYBE's word.
  {
    const p = s.samples.pool
    const prod = s.samples.products
    let score: number | null = null
    let value = 'Not said'
    let source = 'Neither TRYBE nor its products say whether it sends samples'
    if (p?.shown && p.arrivedRate != null) {
      score = clamp(p.arrivedRate)
      value = `${p.arrivedRate}% arrived`
      source = `From ${POOL_MIN}+ MVP creators${p.medianDays != null ? `, in about ${p.medianDays} day${p.medianDays === 1 ? '' : 's'}` : ''}`
    } else if (s.samples.trybe === false || (prod && prod.total > 0 && prod.open === 0)) {
      score = 0
      value = 'No samples'
      source = prod && prod.total > 0 ? `None of its ${prod.total} products take sample requests` : 'TRYBE says it takes no sample requests'
    } else if (prod && prod.open > 0) {
      score = 65
      value = `${prod.open} of ${prod.total} products`
      source = 'Open to sample requests on TRYBE'
    } else if (s.samples.trybe === true) {
      score = 65
      value = 'Takes requests'
      source = 'TRYBE says it takes sample requests'
    } else if (prod && prod.total === 0) {
      // An empty list is an answer, not a gap (most are apps): said, not graded.
      value = 'No products listed'
      source = 'It lists no products on TRYBE to ask a sample of'
    }
    dims.push({ id: 'samples', label: 'Sends samples', grade: gradeOf(score), score, value, source })
  }

  // APPROVAL: the share of MVP creators' videos it approved. The pool gives a
  // fraction (0.65), so it is turned into points here: read as a percent, it
  // scored every brand 0 and the brand page said "0.65%".
  {
    const r = s.pool?.approvalRate != null ? Math.round(s.pool.approvalRate * 100) : null
    const t = s.trybe
    let score: number | null = r == null ? null : clamp(((r - 30) / 55) * 100)
    let value = r == null ? 'No rating yet' : `${r}% approved`
    let source = r == null ? 'Creators have not rated it on TRYBE' : `From ${POOL_MIN}+ MVP creators’ videos`
    // Before MVP creators' results: creators' own stars on TRYBE, then the
    // videos it has approved there.
    if (r == null && t?.rating != null && t.rating > 0) {
      score = t.rating >= 4.7 ? 80 : t.rating >= 4.5 ? 70 : t.rating >= 4.2 ? 55 : t.rating >= 4 ? 45 : 25
      if ((t.reviews ?? 0) < 3) score = Math.min(score, 60)
      value = `${t.rating.toFixed(1)} \u2605 from creators`
      source = `${t.reviews ?? 'A few'} creator review${t.reviews === 1 ? '' : 's'} on TRYBE${t.approvedVideos ? `, ${t.approvedVideos.toLocaleString('en-US')} videos approved` : ''}`
    } else if (r == null && t?.approvedVideos) {
      score = t.approvedVideos >= 100 ? 70 : t.approvedVideos >= 20 ? 55 : 40
      value = `${t.approvedVideos.toLocaleString('en-US')} approved`
      source = 'Videos it has approved on TRYBE since it joined'
    }
    dims.push({ id: 'approval', label: 'Approves videos', grade: gradeOf(score), score, value, source })
  }

  // SPEED: how many days it takes to decide a video.
  {
    const d = s.pool?.reviewDays ?? null
    const ts = s.trybe?.score ?? null
    let score: number | null = d == null ? null : clamp(100 - ((d - 2) / 18) * 100)
    let value = d == null ? 'Not timed yet' : `${d} day${d === 1 ? '' : 's'}`
    let source = d == null ? 'Open it on TRYBE through SCOUT to read its TRYBE score' : `Middle wait for a decision, ${POOL_MIN}+ MVP creators${s.pool?.slowShare != null ? `; ${Math.round(s.pool.slowShare * 100)}% still waited after a week` : ''}`
    // Before MVP creators have timed it: TRYBE's own score, which is how fast
    // it reviews, launches ads and replies.
    const parts = s.trybe?.parts ?? null
    // Its own part for reviewing videos, when SCOUT read it (lib/trybe-score):
    // arrae's overall 46 hid a 16 for submission reviews.
    if (d == null && parts?.reviews != null) {
      score = clamp(parts.reviews)
      value = `${partWord(parts.reviews)} to review, ${parts.reviews} of 100`
      source = `TRYBE’s own score for submission reviews${parts.chat != null ? `; answers chats ${partWord(parts.chat).toLowerCase()}, ${parts.chat} of 100` : ''}`
    } else if (d == null && ts != null && ts > 0 && ts <= 100) {
      score = clamp(ts)
      value = `TRYBE score ${Math.round(ts)}`
      source = 'TRYBE’s own score of 100: how fast it reviews videos, launches ads and replies'
    }
    dims.push({ id: 'speed', label: 'Decides fast', grade: gradeOf(score), score, value, source })
  }

  // ROOM: how crowded it is with creators.
  {
    const l = s.crowd?.level ?? null
    const c = s.trybe?.creators ?? null
    let score: number | null = l == null ? null : l === 'open' ? 90 : l === 'filling' ? 55 : 20
    let value = l == null ? 'Creators not counted' : l === 'open' ? 'Open' : l === 'filling' ? 'Filling' : 'Crowded'
    let source = s.crowd?.why || 'Open it on TRYBE through SCOUT to count its creators'
    // Before MVP has its recent videos: its creators on TRYBE. Fewer creators,
    // more of its budget for each.
    if (l == null && c != null) {
      score = c < 50 ? 90 : c < 200 ? 75 : c < 500 ? 60 : c < 1000 ? 40 : 20
      value = `${c.toLocaleString('en-US')} creator${c === 1 ? '' : 's'}`
      source = 'Working with it on TRYBE. Fewer creators, more of its budget for each'
    }
    dims.push({ id: 'room', label: 'Room for you', grade: gradeOf(score), score, value, source })
  }
  return dims
}

export interface Verdict { score: number | null; word: string; read: number; of: number; line: string; /** MVP judged the brand not a fit for this member's channel. */ notFit?: boolean }

/** One verdict from the six, with how many were read. A brand with fewer than
 *  three read says so instead of a score. No samples at all is never a strong bet.
 *  A brand MVP judged not a fit for the member's channel is never called a
 *  strong bet on the same page (Seb, 2026-12-15, Olphoria: "we can't have
 *  both statement at the same time"): the six rate the brand for any
 *  creator, the fit is about this member, so the headline says the fit and
 *  the line keeps the score as what it is. Pure. */
export function verdictOf(dims: Dimension[], o: { notFit?: boolean; isNew?: boolean } = {}): Verdict {
  const base = brandVerdict(dims)
  // NEW ON TRYBE AND TOO LITTLE READ (Seb, 2026-12-16): too early to tell,
  // said as that, instead of "Not enough read".
  const v = base.score == null && o.isNew
    ? { ...base, word: NEW_BRAND_WORDS, line: `${NEW_BRAND_WHY} MVP has read ${base.read} of the ${base.of} things that make a brand worth it; the rest fill in as creators work with it.` }
    : base
  if (!o.notFit) return v
  return {
    ...v, notFit: true, word: 'Not a fit for your channel',
    line: v.score == null
      ? 'MVP judged it not a fit for your channel, and has read too little to score the brand itself.'
      : `As a brand it scores ${v.score} of 100 for creators in its niche, but MVP judged it not a fit for yours. ${v.line}`,
  }
}

function brandVerdict(dims: Dimension[]): Verdict {
  const known = dims.filter((d) => d.score != null)
  const of = dims.length
  if (known.length < 3) return { score: null, word: 'Not enough read', read: known.length, of, line: `MVP has read ${known.length} of the ${of} things that make a brand worth it. The rest fill in as MVP creators work with it.` }
  const weights: Record<DimensionId, number> = { pay: 1.3, ads: 1.2, samples: 1.1, approval: 1.2, speed: 0.8, room: 0.7 }
  const total = known.reduce((n, d) => n + weights[d.id], 0)
  let score = Math.round(known.reduce((n, d) => n + (d.score as number) * weights[d.id], 0) / total)
  const noSamples = dims.find((d) => d.id === 'samples')?.score === 0
  if (noSamples) score = Math.min(score, 54)
  const word = score >= 75 ? 'Strong bet' : score >= 58 ? 'Worth a try' : score >= 40 ? 'Mixed' : 'Risky'
  const best = [...known].sort((a, b) => (b.score as number) - (a.score as number))[0]
  const worst = [...known].sort((a, b) => (a.score as number) - (b.score as number))[0]
  const line = best === worst ? `${best.label}: ${best.value}.` : `Best: ${best.label.toLowerCase()} (${best.value}). Weakest: ${worst.label.toLowerCase()} (${worst.value}).`
  return { score, word, read: known.length, of, line }
}

// ── LIVE FROM TRYBE ─────────────────────────────────────────────────────────
// The brand's own page on TRYBE (GET creator/v2/brands/{id}/details, read by
// SCOUT from the creator's signed-in tab): its numbers as TRYBE shows them
// today. TRYBE's field names are not published, so each is looked for under
// the names it is likely to have, one level deep, and only what is found is
// shown. The keys TRYBE sent are kept for the team, so a missing number can
// be traced.

export interface LiveBrandRead {
  numbers: Array<{ id: 'creators' | 'subs30' | 'subsTotal' | 'score' | 'payout' | 'rating' | 'earnings'; label: string; value: string; sub: string }>
  /** When the brand joined TRYBE, when its page says. */
  createdAt?: string | null
  /** How many creators rated it, as a number, when its page says. */
  ratingCount?: number | null
  /** Where its page keeps anything named like a rating or review, for the team. */
  ratingPaths?: string[]
  program: string | null
  approval: string | null
  keys: string[]
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

/** The numbers on the brand's TRYBE page, by name, one level deep. Pure. */
export function readLiveBrand(json: unknown): LiveBrandRead {
  const root = isObj(json) && isObj(json.data) ? json.data : json
  const o: Obj = isObj(root) ? (isObj(root.brand) ? { ...(root.brand as Obj), ...root } : root) : {}
  const nested = Object.values(o).filter(isObj)
  const find = (keys: string[]): unknown => {
    for (const k of keys) if (o[k] != null && o[k] !== '') return o[k]
    for (const n of nested) for (const k of keys) if (n[k] != null && n[k] !== '') return n[k]
    return undefined
  }
  // TRYBE'S OWN NAMES, UP TO THREE LEVELS DOWN, nearest first (Seb, 2026-11-20:
  // "the total creators and the Tribe score does not show on MVP"): its page
  // has kept them inside stats or metrics objects. Only names that cannot mean
  // anything else are looked for this deep; a bare "score" stays one level down.
  const levels: Obj[][] = [[o]]
  for (let dd = 0; dd < 3; dd++) levels.push(levels[dd].flatMap((x) => Object.values(x).filter(isObj)))
  const findDeep = (keys: string[]): unknown => {
    for (const lvl of levels) for (const x of lvl) for (const k of keys) if (x[k] != null && x[k] !== '') return x[k]
    return undefined
  }
  const num = (v: unknown): number | null => { const n = typeof v === 'number' ? v : typeof v === 'string' && /\d/.test(v) && !/[a-z]{3,}/i.test(v) ? parseFloat(v.replace(/[^0-9.]/g, '')) : NaN; return Number.isFinite(n) && n >= 0 ? n : null }
  const label = (v: unknown): string | null => (typeof v === 'string' && /\d/.test(v) && v.length <= 20 ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('en-US') : null)
  const numbers: LiveBrandRead['numbers'] = []
  const creators = label(findDeep(['creatorLabel', 'totalCreators', 'totalCreatorsLabel', 'creatorsCount', 'creatorCount', 'numCreators', 'activeCreators']) ?? find(['creators']))
  if (creators) numbers.push({ id: 'creators', label: 'Creators', value: creators, sub: 'Working with it on TRYBE' })
  const s30 = num(find(['submissionsLast30Days', 'submissions30d', 'subs30', 'last30DaysSubmissions', 'recentSubmissions', 'submissionsThisMonth']))
  if (s30 != null) numbers.push({ id: 'subs30', label: 'Videos in 30 days', value: s30.toLocaleString('en-US'), sub: 'Submitted to it in the last 30 days' })
  const st = num(find(['totalSubmissions', 'submissionsTotal', 'subsTotal', 'submissionCount', 'submissionsCount']))
  if (st != null) numbers.push({ id: 'subsTotal', label: 'Videos all time', value: st.toLocaleString('en-US'), sub: 'Submitted to it since it joined' })
  // A score sent as { value: 85 } or { score: 85 } counts too.
  const scoreOf = (v: unknown): number | null => (isObj(v) ? num(v.value ?? v.score ?? v.total ?? v.overall) : num(v))
  const score = scoreOf(findDeep(['trybeScore', 'brandScore', 'trybe_score'])) ?? scoreOf(find(['score']))
  if (score != null && score <= 100) numbers.push({ id: 'score', label: 'TRYBE score', value: `${Math.round(score)}`, sub: 'Of 100: how fast it reviews, launches ads and replies' })
  const pd = num(find(['payoutDays', 'payoutFrequencyDays', 'paidEveryDays', 'paymentTermsDays']))
  if (pd != null && pd > 0 && pd <= 90) numbers.push({ id: 'payout', label: 'Pays every', value: `${Math.round(pd)} day${pd === 1 ? '' : 's'}`, sub: pd <= 7 ? 'Weekly, the TRYBE norm' : 'Slower than weekly' })
  // Its stars and how many rated it: the names MVP knew, then any name that
  // means them, deeper down (lib/trybe-score readStarsOf; Chef Preserve's
  // page shows 146 reviews that the old names missed).
  const deepStars = readStarsOf(json)
  const rating = num(find(['reviewRating', 'averageRating'])) ?? deepStars.rating
  const rc = num(find(['reviewCount', 'ratingsCount', 'ratingCount'])) ?? deepStars.count
  if (rating != null && rating > 0 && rating <= 5) numbers.push({ id: 'rating', label: 'Rating', value: `${rating.toFixed(1)} ★`, sub: rc != null ? `From ${rc} creator review${rc === 1 ? '' : 's'}` : 'Creators’ stars' })
  // WHAT ITS CREATORS HAVE EARNED, as TRYBE says it ("$30K+").
  const ev = findDeep(['creatorEarnings', 'creatorEarningsLabel', 'earningsLabel', 'totalCreatorEarnings', 'earningsBucket'])
  // TRYBE's own label says "$500K+ earned"; the word is MVP's to add, once
  // (Chef Preserve's page read "creators have already earned $500K+ earned").
  const earned = typeof ev === 'string' && /\d/.test(ev) && ev.trim().length <= 20 ? ev.trim().replace(/\s*earned\s*$/i, '') : typeof ev === 'number' && Number.isFinite(ev) && ev > 0 ? '$' + Math.round(ev).toLocaleString('en-US') : null
  if (earned) numbers.push({ id: 'earnings', label: 'Creator earnings', value: earned, sub: 'Paid to its creators on TRYBE' })
  // WHEN IT JOINED TRYBE, from its own page; a date in the future is not one.
  const ca = find(['createdAt', 'launchedAt', 'joinedAt', 'listedAt'])
  const caT = typeof ca === 'string' ? Date.parse(ca) : NaN
  const createdAt = Number.isFinite(caT) && caT <= Date.now() ? new Date(caT).toISOString() : null
  const programs = [o.programs, o.commissionPrograms].find(Array.isArray) as unknown[] | undefined
  const prog = find(['programName']) ?? (programs && isObj(programs[0]) ? (programs[0] as Obj).name : undefined)
  const ap = find(['joinApproval', 'approvalType', 'joinType'])
  const auto = find(['autoApprove', 'autoApproval', 'autoAccept'])
  return {
    numbers,
    createdAt,
    ratingCount: rating != null && rc != null ? Math.round(rc) : null,
    ratingPaths: deepStars.paths,
    program: typeof prog === 'string' && prog.trim() ? prog.trim().slice(0, 80) : null,
    approval: auto === true ? 'Approves creators automatically' : auto === false ? 'Reviews each creator who asks to join' : typeof ap === 'string' ? (/auto/i.test(ap) ? 'Approves creators automatically' : /manual|review/i.test(ap) ? 'Reviews each creator who asks to join' : null) : null,
    keys: Object.keys(o).slice(0, 80),
  }
}

// ── WHY ITS PAGE WAS NOT READ, SAID (Seb, 2026-11-27, Brickell Men's Products:
// "should give me details.. too much unknown") ───────────────────────────────
// The brand panel said "SCOUT could not read its page on TRYBE (no answer)"
// for every answer that was not a page: a refused sign-in, a page TRYBE does
// not show, TRYBE being down. Now it says which, and whether reading it again
// can help.

// ITS DISCOVER PROFILE, WHEN ITS PAGE IS REFUSED (Seb, 2026-12-16: I'd Rather
// Be Naked's page answered 403 "Access denied" while TRYBE's own Discover
// popup showed its website, About and products). That popup reads the brand's
// profile, GET /backend/api/discovery/brands/<brand>/profiles/<profile>
// ?context=desktop (seen in Seb's Chrome, 2026-12-03; SCOUT allows exactly
// this GET since 1.62.1). The profile's id is the id of the brand's entry in
// TRYBE's brand list. Read only.
const PROFILE_ID = /^[A-Za-z0-9-]{6,80}$/
/** The address of a brand's Discover profile on TRYBE; null for an id SCOUT would not take. Pure. */
export function trybeProfilePath(brandId: string, profileId: string | null | undefined): string | null {
  if (!PROFILE_ID.test(brandId) || !profileId || !PROFILE_ID.test(profileId) || profileId === brandId) return null
  return `/backend/api/discovery/brands/${brandId}/profiles/${profileId}?context=desktop`
}

/** The brand's profile id from its entry in TRYBE's brand list: the entry's
 *  own id, when it is not the brand's. Pure. */
export function profileIdOf(raw: unknown): string | null {
  const id = isObj(raw) ? raw.id : null
  const s = typeof id === 'string' ? id.trim() : typeof id === 'number' ? String(id) : ''
  const brandObj = isObj(raw) && isObj(raw.brand) ? raw.brand : null
  const brandId = isObj(raw) ? String(raw.brandId ?? raw.brand_id ?? brandObj?.id ?? '') : ''
  return PROFILE_ID.test(s) && s !== brandId ? s : null
}

/** The About text in a brand answer from TRYBE (its page or profile). Pure. */
export function aboutOf(json: unknown): string | null {
  const root = isObj(json) && isObj(json.data) ? json.data : json
  if (!isObj(root)) return null
  for (const o of [root, isObj(root.brand) ? root.brand : null, isObj(root.profile) ? root.profile : null]) {
    if (!o) continue
    for (const k of ['description', 'about', 'bio', 'brandDescription', 'summary']) {
      const v = o[k]
      if (typeof v === 'string' && v.trim().length >= 12) return v.replace(/\s+/g, ' ').trim().slice(0, 1200)
    }
  }
  return null
}

/** What came back when SCOUT asked for the brand's page, in words, and
 *  whether MVP should ask again by itself. Pure. */
export function liveReadWhy(r: { ok?: boolean; status?: number | null; error?: string | null; json?: unknown }): { words: string; again: boolean } {
  const status = Number(r.status) || 0
  const err = String(r.error || '').trim()
  // TRYBE's own words, when its answer carries them ({ message } or { error }).
  const j = (r.json && typeof r.json === 'object' ? r.json : {}) as Record<string, unknown>
  const own = [j.message, j.error, j.detail].find((x) => typeof x === 'string' && x.trim()) as string | undefined
  const said = own ? `, TRYBE said "${own.trim().slice(0, 120)}"` : ''
  if (err === 'not-signed-in' || status === 401) return { words: `TRYBE says this Chrome is signed out of TRYBE (401${said}). Sign in to TRYBE once, then read it again`, again: false }
  if (status === 403) return { words: `TRYBE did not show this brand’s page to your account (403${said})`, again: false }
  if (status === 404) return { words: `TRYBE has no page for this brand (404${said}): it may have left TRYBE or changed its address`, again: false }
  if (status >= 500) return { words: `TRYBE’s page was not working (${status}${said})`, again: true }
  if (err) return { words: err.replace(/\.$/, ''), again: !/not allowed|no-access|install|update/i.test(err) }
  if (status && !r.ok) return { words: `TRYBE answered ${status}${said}`, again: true }
  if (r.ok && r.json == null) return { words: 'TRYBE answered with an empty page', again: true }
  return { words: 'SCOUT gave no answer', again: true }
}
