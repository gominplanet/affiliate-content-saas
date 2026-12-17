// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// RETAINERS (Seb, 2026-12-17: "a place where brands have accepted to work
// with us with retainers, and the details or the spec of what the retainer
// comprises, how many videos or how much money ... all the details of each
// retainer would be in that submenu called retainers").
//
// The member's own record of each retainer a brand agreed: how many videos a
// month, the pay, the dates, when the videos are due, what is delivered, the
// usage rights and how the brand pays. The member types it; MVP never reads
// an amount out of a brand's message, never puts one in a message, and never
// shares a retainer with anyone (table retainers, migration 497, row level
// security on and no policy).
//
// The same page sends the retainer question (and the own ad set question) to
// Trybe brands through SCOUT, at a person's pace: RETAINER_SEND_GAP_S between
// brands and at most RETAINER_SEND_DAY_MAX a day. Pure, so it is tested
// without a database.

export type RetainerStatus = 'starting' | 'active' | 'paused' | 'ended'
export type PayPer = 'month' | 'video' | 'total'

export const RETAINER_STATUSES: RetainerStatus[] = ['active', 'starting', 'paused', 'ended']
export const STATUS_WORDS: Record<RetainerStatus, string> = {
  starting: 'Agreed, not started yet',
  active: 'Active',
  paused: 'Paused',
  ended: 'Ended',
}
export const PAY_PERS: PayPer[] = ['month', 'video', 'total']
export const PAY_PER_WORDS: Record<PayPer, string> = { month: 'a month', video: 'a video', total: 'in all' }
export const CURRENCIES = ['USD', 'CAD', 'GBP', 'EUR', 'AUD'] as const

/** Retainer asks MVP sends on Trybe for a member in any 24 hours. */
export const RETAINER_SEND_DAY_MAX = 50
/** The wait between two brands in one press, in seconds: a person's pace. */
export const RETAINER_SEND_GAP_S: [number, number] = [30, 60]
/** A run stops after this many failed sends in a row, and says why. */
export const RETAINER_SEND_STOP_AFTER = 2

export interface Retainer {
  id: string
  brandKey: string
  brandName: string
  /** TRYBE's id for the brand, when picked from the member's Trybe brands. */
  trybeBrandId: string | null
  status: RetainerStatus
  videosPerMonth: number | null
  payAmount: number | null
  payCurrency: string
  payPer: PayPer
  /** YYYY-MM-DD. */
  startsOn: string | null
  /** YYYY-MM-DD: when it ends or comes up for renewal. */
  endsOn: string | null
  /** The day of the month the videos are due, 1 to 31. */
  dueDay: number | null
  /** What is delivered: platforms, raw files, hooks, anything else. */
  deliverables: string | null
  usageRights: string | null
  /** How and when the brand pays. */
  paymentTerms: string | null
  contact: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
}
export type RetainerInput = Omit<Retainer, 'id' | 'brandKey' | 'createdAt' | 'updatedAt'> & { id?: string; brandKey?: string }

const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.replace(/\r/g, '').trim().slice(0, max) : null)
const whole = (v: unknown, lo: number, hi: number) => {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) && Number.isInteger(n) && n >= lo && n <= hi ? n : undefined
}
const DAY_RX = /^(\d{4})-(\d{2})-(\d{2})$/
const dayOk = (v: unknown): string | null | undefined => {
  if (v == null || v === '') return null
  const m = DAY_RX.exec(String(v))
  if (!m) return undefined
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? String(v) : undefined
}

/** A retainer as the member typed it, checked; or what is wrong, in words. Pure. */
export function cleanRetainer(raw: unknown): { ok: true; value: RetainerInput } | { ok: false; error: string } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const brandName = text(r.brandName, 120)
  if (!brandName) return { ok: false, error: 'Say which brand the retainer is with.' }
  const videos = whole(r.videosPerMonth, 1, 500)
  if (videos === undefined) return { ok: false, error: 'Videos a month is a whole number from 1 to 500.' }
  let amount: number | null = null
  if (r.payAmount != null && r.payAmount !== '') {
    const a = Number(String(r.payAmount).replace(/[$€£,\s]/g, ''))
    if (!Number.isFinite(a) || a < 0 || a > 10_000_000) return { ok: false, error: 'The pay is a number, like 1200 or 1200.50.' }
    amount = Math.round(a * 100) / 100
  }
  const due = whole(r.dueDay, 1, 31)
  if (due === undefined) return { ok: false, error: 'The day videos are due is a day of the month, 1 to 31.' }
  const startsOn = dayOk(r.startsOn), endsOn = dayOk(r.endsOn)
  if (startsOn === undefined || endsOn === undefined) return { ok: false, error: 'A date is not a real date.' }
  if (startsOn && endsOn && endsOn < startsOn) return { ok: false, error: 'The end or renewal date is before the start.' }
  const currency = String(r.payCurrency || 'USD').toUpperCase()
  return {
    ok: true,
    value: {
      id: typeof r.id === 'string' && /^[0-9a-f-]{36}$/i.test(r.id) ? r.id : undefined,
      brandKey: text(r.brandKey, 200) ?? undefined,
      brandName,
      trybeBrandId: text(r.trybeBrandId, 80),
      status: RETAINER_STATUSES.includes(r.status as RetainerStatus) ? r.status as RetainerStatus : 'active',
      videosPerMonth: videos,
      payAmount: amount,
      payCurrency: (CURRENCIES as readonly string[]).includes(currency) ? currency : 'USD',
      payPer: PAY_PERS.includes(r.payPer as PayPer) ? r.payPer as PayPer : 'month',
      startsOn, endsOn, dueDay: due,
      deliverables: text(r.deliverables, 1500),
      usageRights: text(r.usageRights, 600),
      paymentTerms: text(r.paymentTerms, 600),
      contact: text(r.contact, 120),
      notes: text(r.notes, 3000),
    },
  }
}

/** "$1,200" or "€300.50", in the currency the member chose. Pure. */
export function moneyWords(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 }).format(amount)
  } catch {
    return `${amount.toLocaleString('en-US')} ${currency}`
  }
}

const MONTH_MS = 30.4375 * 86_400_000
/** Months a retainer runs, start to end, at least 1, when both are known. */
function monthsOf(r: Pick<Retainer, 'startsOn' | 'endsOn'>): number | null {
  if (!r.startsOn || !r.endsOn) return null
  return Math.max(1, Math.round((Date.parse(`${r.endsOn}T00:00:00Z`) - Date.parse(`${r.startsOn}T00:00:00Z`)) / MONTH_MS))
}

/** What it pays a month, when that can be worked out from what was typed:
 *  the monthly pay; a video's pay times the videos a month; a total over the
 *  months from start to end. Null when it cannot. Pure. */
export function monthlyPay(r: Pick<Retainer, 'payAmount' | 'payPer' | 'videosPerMonth' | 'startsOn' | 'endsOn'>): number | null {
  if (r.payAmount == null) return null
  if (r.payPer === 'month') return r.payAmount
  if (r.payPer === 'video') return r.videosPerMonth != null ? Math.round(r.payAmount * r.videosPerMonth * 100) / 100 : null
  const m = monthsOf(r)
  return m ? Math.round((r.payAmount / m) * 100) / 100 : null
}

/** The pay in words: "$1,200 a month ($150 a video)". Null when no pay was
 *  typed. Pure. */
export function payWords(r: Pick<Retainer, 'payAmount' | 'payCurrency' | 'payPer' | 'videosPerMonth' | 'startsOn' | 'endsOn'>): string | null {
  if (r.payAmount == null) return null
  const main = `${moneyWords(r.payAmount, r.payCurrency)} ${PAY_PER_WORDS[r.payPer]}`
  const v = r.videosPerMonth
  if (r.payPer === 'month' && v) return `${main} (${moneyWords(Math.round((r.payAmount / v) * 100) / 100, r.payCurrency)} a video)`
  if (r.payPer === 'video' && v) return `${main} (${moneyWords(Math.round(r.payAmount * v * 100) / 100, r.payCurrency)} a month)`
  if (r.payPer === 'total') { const m = monthlyPay(r); return m != null ? `${main} (about ${moneyWords(m, r.payCurrency)} a month)` : main }
  return main
}

const ORD = (d: number) => `${d}${d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th'}`
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "Dec 25" from YYYY-MM-DD. */
export const dateWords = (iso: string | null): string => { const m = iso ? DAY_RX.exec(iso) : null; return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}` : '' }
const ymd = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate()

/** When the next videos are due, from the day of the month, in the member's
 *  own calendar (`today` is their YYYY-MM-DD). A 31st in a 30 day month is
 *  the 30th. Null without a due day, or for a retainer that ended or is
 *  paused. Pure. */
export function nextDue(r: Pick<Retainer, 'dueDay' | 'status' | 'startsOn' | 'endsOn'>, today: string): { date: string; days: number } | null {
  if (r.dueDay == null || r.status === 'ended' || r.status === 'paused') return null
  const m = DAY_RX.exec(today)
  if (!m) return null
  const from = r.startsOn && r.startsOn > today ? r.startsOn : today
  const f = DAY_RX.exec(from)!
  let y = Number(f[1]), mo = Number(f[2]) - 1
  let date = ymd(y, mo, Math.min(r.dueDay, lastDay(y, mo)))
  if (date < from) { mo += 1; if (mo > 11) { mo = 0; y += 1 }; date = ymd(y, mo, Math.min(r.dueDay, lastDay(y, mo))) }
  if (r.endsOn && date > r.endsOn) return null
  const days = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
  return { date, days }
}

/** The retainer in one line: videos, pay, due day, dates (`today` is the
 *  member's YYYY-MM-DD, for "starts" or "started"). Pure. */
export function retainerLine(r: Retainer, today: string): string {
  const bits = [
    r.videosPerMonth != null ? `${r.videosPerMonth} ${r.videosPerMonth === 1 ? 'video' : 'videos'} a month` : null,
    payWords(r),
    r.dueDay != null ? `due by the ${ORD(r.dueDay)}` : null,
    r.startsOn ? `${r.startsOn > today ? 'starts' : 'started'} ${dateWords(r.startsOn)}` : null,
    r.endsOn ? `ends or renews ${dateWords(r.endsOn)}` : null,
  ].filter(Boolean)
  return bits.length ? bits.join(', ') : 'No details yet.'
}

/** Active and starting retainers added up: how many, the videos a month, and
 *  the pay a month in each currency (with how many had no pay to count). Pure. */
export function retainerTotals(rs: Retainer[]): { count: number; videos: number; videosUnknown: number; pay: Array<{ currency: string; amount: number }>; payUnknown: number } {
  const live = rs.filter((r) => r.status === 'active' || r.status === 'starting')
  const pay = new Map<string, number>()
  let payUnknown = 0, videos = 0, videosUnknown = 0
  for (const r of live) {
    if (r.videosPerMonth != null) videos += r.videosPerMonth
    else videosUnknown++
    const m = monthlyPay(r)
    if (m == null) payUnknown++
    else pay.set(r.payCurrency, Math.round(((pay.get(r.payCurrency) ?? 0) + m) * 100) / 100)
  }
  return { count: live.length, videos, videosUnknown, pay: [...pay].map(([currency, amount]) => ({ currency, amount })).sort((a, b) => b.amount - a.amount), payUnknown }
}

/** The videos sent to the brand on Trybe in the month of `today`, and how many
 *  of those it approved: from the member's own Trybe submissions. Pure. */
export function monthOnTrybe(subs: Array<{ at: number | null; status: string }>, today: string): { sent: number; approved: number } {
  const month = today.slice(0, 7)
  // In the member's own calendar (the page runs in their browser).
  const monthOf = (at: number) => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }
  const mine = subs.filter((x) => x.at != null && monthOf(x.at) === month)
  return { sent: mine.length, approved: mine.filter((x) => x.status === 'approved').length }
}

/** Order: active, then agreed and not started, then paused, then ended; by
 *  brand within each. Pure. */
export function sortRetainers(rs: Retainer[]): Retainer[] {
  const rank: Record<RetainerStatus, number> = { active: 0, starting: 1, paused: 2, ended: 3 }
  return [...rs].sort((a, b) => rank[a.status] - rank[b.status] || a.brandName.localeCompare(b.brandName))
}
