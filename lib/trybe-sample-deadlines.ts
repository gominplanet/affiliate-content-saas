// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// SAMPLE DEADLINES AND THE SAMPLE SCORE (Seb, 2026-12-01, with TRYBE's own
// screens: "is there a way to see the sample score and have mvp alert users
// when submission deadlines are approaching.. and be able to deal with it").
//
// Read from the creator's own sample requests on TRYBE (GET /backend/api/
// creator/sample-requests, through SCOUT; lib/trybe-brand-page reads the
// rest). TRYBE's app shows each sample's timeline (requested, approved,
// shipped, delivered) and "Submit by" a date, and a Sample Score: "29 of 35
// samples fulfilled". MVP has not seen the names TRYBE gives those fields, so
// each is found by what its name says (a key with "deliver" and a date in
// it, a key with "due" or "deadline"), anywhere in the request.
//
// WHAT FAILURE LOOKS LIKE: a due date TRYBE did not send is worked out from
// the delivery (TRYBE gives 14 days: delivered Nov 23, submit by Dec 7) and
// said as "about"; with no delivery date there is no due date, never a guess.
// The score is TRYBE's when TRYBE sends one, else MVP's own count, said as
// MVP's, else nothing.

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '')
const DAY = 86_400_000

/** TRYBE's time to submit after delivery, as its own screens show it. */
export const SAMPLE_SUBMIT_DAYS = 14
/** Due within this many days is "soon": alerted in the menu and Today. */
export const DUE_SOON_DAYS = 3
/** Overdue longer than this is left out (Seb: "30 days after the submission
 *  deadline"). Until then a late sample stays listed and alerted. */
export const OVERDUE_KEEP_DAYS = 30

export interface SampleDeadline {
  id: string | null
  brandId: string | null
  brand: string | null
  product: string
  status: string
  requestedAt: string | null
  approvedAt: string | null
  shippedAt: string | null
  deliveredAt: string | null
  dueAt: string | null
  /** TRYBE gave the due date; false when it was worked out from the delivery. */
  dueFromTrybe: boolean
  /** A video was submitted for it, as TRYBE says; null when TRYBE does not say. */
  fulfilled: boolean | null
}

const KEY = {
  due: /(submi[a-z]*_?(by|due|deadline|until))|(due_?(date|at|by|on))|deadline|content_?due/i,
  delivered: /deliver(ed|y)?_?(at|date|on|time)/i,
  shipped: /(ship(ped)?|dispatch(ed)?)_?(at|date|on|time)/i,
  approved: /(approv(ed|al)|accept(ed)?)_?(at|date|on|time)/i,
  requested: /(request(ed)?|created)_?(at|date|on|time)/i,
  submitted: /(submitted|fulfilled|posted)_?(at|date|on|time)/i,
}
const isDate = (v: unknown) => { const s = str(v); return s.length >= 8 && /\d{4}-\d{2}-\d{2}|^\d{10,13}$/.test(s) && Number.isFinite(toMs(s)) }
function toMs(s: string): number { return /^\d{10,13}$/.test(s) ? Number(s) * (s.length === 10 ? 1000 : 1) : Date.parse(s) }
const iso = (v: unknown) => { const s = str(v); const t = toMs(s); return Number.isFinite(t) ? new Date(t).toISOString() : null }

/** Every [key, value] in the request and the objects inside it, two levels down. */
function entries(o: Obj, depth = 2): Array<[string, unknown]> {
  const out: Array<[string, unknown]> = []
  for (const [k, v] of Object.entries(o)) {
    out.push([k, v])
    if (depth > 0 && isObj(v)) for (const [k2, v2] of entries(v, depth - 1)) out.push([`${k}.${k2}`, v2])
  }
  return out
}
/** The first date under a key that says what it is (the last part of the key). */
function dateBy(all: Array<[string, unknown]>, re: RegExp): string | null {
  for (const [k, v] of all) { const last = k.split('.').pop() || k; if (re.test(last.replace(/([a-z])([A-Z])/g, '$1_$2')) && isDate(v)) return iso(v) }
  return null
}

function fulfilledOf(raw: Obj, all: Array<[string, unknown]>, status: string): boolean | null {
  for (const [k, v] of all) {
    const last = (k.split('.').pop() || k).replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase()
    if (/^(is_)?(fulfilled|video_submitted|content_submitted|submitted)$/.test(last) && typeof v === 'boolean') return v
  }
  if (dateBy(all, KEY.submitted)) return true
  if (/fulfil|content_submitted|video_submitted|^submitted$/.test(status)) return true
  if (Array.isArray(raw.submissions) && raw.submissions.length) return true
  return null
}

/** Each sample request with its dates, due date and whether it was fulfilled. Pure. */
export function readSampleDeadlines(json: unknown): SampleDeadline[] {
  const root = isObj(json) && (isObj(json.data) || Array.isArray(json.data)) ? json.data : json
  const list = Array.isArray(root) ? root : isObj(root) ? ([root.requests, root.items, root.sampleRequests, root.data].find(Array.isArray) as unknown[] | undefined) || [] : []
  const out: SampleDeadline[] = []
  for (const raw of list) {
    if (!isObj(raw)) continue
    const prod = isObj(raw.product) ? raw.product : isObj(raw.brandProduct) ? raw.brandProduct : {}
    const brand = isObj(raw.brand) ? raw.brand : {}
    const items = Array.isArray(raw.items) ? raw.items.filter(isObj) : []
    const product = (items.length ? str((isObj(items[0].product) ? (items[0].product as Obj).title : undefined) ?? items[0].productTitle ?? items[0].title ?? items[0].name) : str(prod.title ?? prod.name ?? raw.productTitle ?? raw.productName ?? raw.title)).slice(0, 160)
    if (!product) continue
    const all = entries(raw)
    const status = str(raw.status ?? raw.state).toLowerCase().replace(/[\s-]+/g, '_')
    const deliveredAt = dateBy(all, KEY.delivered)
    const given = dateBy(all, KEY.due)
    const dueAt = given ?? (deliveredAt ? new Date(Date.parse(deliveredAt) + SAMPLE_SUBMIT_DAYS * DAY).toISOString() : null)
    out.push({
      id: str(raw.id ?? raw._id ?? raw.requestId) || null,
      brandId: str(raw.brandId ?? brand.id) || null,
      brand: str(brand.name ?? raw.brandName) || null,
      product, status: status || 'requested',
      requestedAt: dateBy(all, KEY.requested), approvedAt: dateBy(all, KEY.approved), shippedAt: dateBy(all, KEY.shipped),
      deliveredAt, dueAt, dueFromTrybe: !!given,
      fulfilled: fulfilledOf(raw, all, status),
    })
  }
  return out
}

export interface SampleScore {
  /** 0 to 100. */
  score: number
  fulfilled: number | null
  total: number | null
  /** TRYBE's own score, or MVP's count from the requests. */
  from: 'trybe' | 'mvp'
}

/** TRYBE's sample score when its answer carries one; else MVP's count of
 *  delivered samples with a video, when TRYBE says which were fulfilled;
 *  else null. Pure. */
export function sampleScoreOf(json: unknown, reqs: SampleDeadline[]): SampleScore | null {
  const roots = [json, isObj(json) ? json.data : null, isObj(json) ? json.meta : null, isObj(json) && isObj(json.data) ? (json.data as Obj).meta : null].filter(isObj)
  for (const r of roots) {
    let score: number | null = null, fulfilled: number | null = null, total: number | null = null
    for (const [k, v] of Object.entries(r)) {
      const key = k.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase()
      const n = typeof v === 'number' ? v : Number(str(v))
      if (!Number.isFinite(n)) continue
      if (/^sample_?score$|^fulfil\w*_?(rate|score)$/.test(key)) score = n <= 1 && n > 0 ? Math.round(n * 100) : Math.round(n)
      else if (/^(samples_)?fulfilled(_count)?$|^fulfilled_samples$/.test(key)) fulfilled = n
      else if (/^(samples_)?total(_count)?$|^total_samples$/.test(key)) total = n
    }
    if (score == null && fulfilled != null && total) score = Math.round((fulfilled / total) * 100)
    if (score != null && score >= 0 && score <= 100) return { score, fulfilled, total, from: 'trybe' }
  }
  if (!reqs.some((q) => q.fulfilled != null)) return null
  const delivered = reqs.filter((q) => q.deliveredAt || q.fulfilled === true || /^(delivered|received)$/.test(q.status))
  if (!delivered.length) return null
  const done = delivered.filter((q) => q.fulfilled === true).length
  return { score: Math.round((done / delivered.length) * 100), fulfilled: done, total: delivered.length, from: 'mvp' }
}

export type DueState = 'late' | 'today' | 'soon' | 'later'
/** Where a due date stands, and the days left (negative when late). Pure. */
export function dueState(dueAt: string | null, now = Date.now()): { state: DueState; days: number } | null {
  const t = dueAt ? Date.parse(dueAt) : NaN
  if (!Number.isFinite(t)) return null
  // Calendar days, as TRYBE counts them (Dec 1 to Dec 7 is 6 days left).
  const day0 = (ms: number) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() }
  const days = Math.round((day0(t) - day0(now)) / DAY)
  return { state: days < 0 ? 'late' : days === 0 ? 'today' : days <= DUE_SOON_DAYS ? 'soon' : 'later', days }
}

/** "Due Dec 7, 6 days left", "about Dec 7", "3 days late". Pure. */
export function dueWords(dueAt: string | null, fromTrybe: boolean, now = Date.now()): string {
  const d = dueState(dueAt, now)
  if (!d || !dueAt) return ''
  const day = new Date(dueAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const when = `${fromTrybe ? 'Due' : 'Due about'} ${day}`
  if (d.state === 'late') return `${when}: ${-d.days} day${d.days === -1 ? '' : 's'} late`
  if (d.state === 'today') return `${when}: today`
  return `${when}: ${d.days} day${d.days === 1 ? '' : 's'} left`
}

/** Still to submit and inside the alert window (soon, today or a little late). Pure. */
export function needsAlert(dueAt: string | null, done: boolean, now = Date.now()): boolean {
  const d = dueState(dueAt, now)
  return !done && !!d && (d.state !== 'later') && d.days >= -OVERDUE_KEEP_DAYS
}

/** A short note to the brand asking for a few more days, in the creator's
 *  voice, never about pay (TRYBE messages never talk rates). Pure. */
export function moreTimeNote(brand: string, product: string, dueAt: string | null, extraDays = 3): string {
  const t = dueAt ? Date.parse(dueAt) : NaN
  const by = Number.isFinite(t) ? new Date(t + extraDays * DAY).toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) : ''
  return `Hi ${brand} team, thank you again for the ${product}. I want to give it the video it deserves and need a few more days. ${by ? `Could I send it to you by ${by}?` : 'Could I have a few more days?'} Thank you for your patience!`
}

/** The names of the fields one request came with, for the team's own check. Pure. */
export function sampleFieldNames(json: unknown): string[] {
  const root = isObj(json) && (isObj(json.data) || Array.isArray(json.data)) ? json.data : json
  const list = Array.isArray(root) ? root : isObj(root) ? ([root.requests, root.items, root.sampleRequests, root.data].find(Array.isArray) as unknown[] | undefined) || [] : []
  const first = list.find(isObj)
  return first ? entries(first as Obj).map(([k]) => k).slice(0, 80) : []
}
