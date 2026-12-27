// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE SAMPLES PAGE (Seb, 2026-12-27: "a place where users can go to tick the
// products they received in the mail as samples.. this tells mvp how to
// organize the next steps and also organizes the creator with things to do
// next"). TRYBE > Home > Samples (components/labs/TrybeSamples): what came in
// the mail, ticked, then each sample's next steps in order. It is the same
// list as This week (table trybe_samples), so a tick here moves This week,
// Today and Deadlines too. Pure: the words and the order, nothing fetched.

import { stageOf, CHASE_DAYS } from './trybe-week'

export interface PageSample {
  id: string
  brand_id: string | null
  brand_name: string
  product: string
  videos_planned: number
  requested_at: string | null
  received_at: string | null
  filmed_at: string | null
  submitted_at: string | null
  /** The sample's own scripts (TrybeVideoIdeas), when written. */
  ideas?: unknown
  due_at?: string | null
  due_estimated?: boolean | null
  /** Who said it came (lib/trybe-week Sample.received_by). */
  received_by?: string | null
  /** TRYBE's own word, kept on the row (migration 481). */
  delivered_at?: string | null
  trybe_status?: string | null
  trybe_fulfilled?: boolean | null
}

const DAY = 86_400_000

/** Asked this long ago with no word from TRYBE that it came: folded away in
 *  What came in the mail, and kept out of Next steps, where asking the brand
 *  "has it shipped?" no longer fits. */
export const STALE_DAYS = 45

/** Whole days since a date, or null without one. */
export function daysSince(iso: string | null | undefined, now = Date.now()): number | null {
  const t = iso ? Date.parse(iso) : NaN
  return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / DAY)) : null
}

const time = (iso: string | null | undefined, empty: number) => {
  const t = iso ? Date.parse(iso) : NaN
  return Number.isFinite(t) ? t : empty
}

/** On the way, asked CHASE_DAYS ago or more: worth asking the brand about. */
export function isLate(s: PageSample, now = Date.now()): boolean {
  if (stageOf(s) !== 'on_the_way') return false
  const d = daysSince(s.requested_at, now)
  return d != null && d >= CHASE_DAYS
}

/** Asked STALE_DAYS ago or more and still on the way. */
export function isStale(s: PageSample, now = Date.now()): boolean {
  if (stageOf(s) !== 'on_the_way') return false
  const d = daysSince(s.requested_at, now)
  return d != null && d >= STALE_DAYS
}

// TRYBE'S "DELIVERED" IS A QUESTION, NEVER A TICK (Seb, 2026-12-27: "trybe
// saying delivered means nothing to some.. make sure to ask the user to
// double check that the sample is in their hand in reality"). TRYBE's status
// words as lib/trybe-brand-page sampleStage reads them: a refusal or a word
// that only looks delivered is not.
const SAYS_NO = /reject|declin|cancel|expire|denied|undeliver|not_received|not_delivered|lost|returned/
const SAYS_HERE = /^(delivered|received|complete|completed|fulfilled)$/

/** TRYBE says it was delivered: its own delivered date or status, or a tick
 *  MVP once made from that word. `status`: what TRYBE said on this visit. */
export function trybeSaysDelivered(s: Pick<PageSample, 'delivered_at' | 'trybe_status' | 'received_by'>, status?: string | null): boolean {
  if (s.received_by === 'trybe' || s.delivered_at) return true
  const w = (status || s.trybe_status || '').toLowerCase().replace(/[\s-]+/g, '_')
  return !!w && !SAYS_NO.test(w) && SAYS_HERE.test(w)
}

/** To check: TRYBE says delivered, and the member has said neither that it
 *  is in their hands nor that it has not come. */
export function toCheck(s: PageSample, status?: string | null): boolean {
  return stageOf(s) === 'on_the_way' && s.received_by !== 'not_here' && trybeSaysDelivered(s, status)
}

/** The member said it has not come, though TRYBE says delivered. */
export function missingThoughDelivered(s: PageSample, status?: string | null): boolean {
  return stageOf(s) === 'on_the_way' && s.received_by === 'not_here' && trybeSaysDelivered(s, status)
}

/** The search box: every word typed is in the product or the brand. Pure. */
export function matchesSearch(s: Pick<PageSample, 'product' | 'brand_name'>, q: string): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = `${s.product} ${s.brand_name}`.toLowerCase()
  return words.every((w) => hay.includes(w))
}

/** How many pages of sample requests TRYBE says it has, from its own answer
 *  (pagination.totalPages, as its other lists send), or null when it does
 *  not say. MVP reads more pages only when TRYBE says there are more. */
export function requestPages(json: unknown): number | null {
  const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
  if (!obj(json)) return null
  const pg = [json.pagination, json.meta, obj(json.data) ? json.data.pagination : null].find(obj)
  const n = pg ? Number(pg.totalPages ?? pg.pages ?? pg.lastPage) : NaN
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null
}

/** What came in the mail?: every sample on the way, oldest ask first (the
 *  late ones lead), then the ones ticked in the last day, so a tick stays in
 *  sight with Undo beside it. */
export function mailList<T extends PageSample>(rows: T[], now = Date.now()): T[] {
  const coming = rows.filter((s) => stageOf(s) === 'on_the_way')
    .sort((a, b) => time(a.requested_at, Infinity) - time(b.requested_at, Infinity))
  const justCame = rows.filter((s) => stageOf(s) === 'to_film' && (daysSince(s.received_at, now) ?? 99) <= 1)
    .sort((a, b) => time(b.received_at, 0) - time(a.received_at, 0))
  return [...coming, ...justCame]
}

export type StepKey = 'came' | 'scripts' | 'film' | 'upload'
export interface Step { key: StepKey; words: string; done: boolean }

/** A sample's steps, in the order a creator does them. Scripts count as
 *  done once it is filmed: filming without MVP's scripts is fine. */
export function stepsOf(s: PageSample): Step[] {
  const n = Math.max(1, s.videos_planned || 1)
  return [
    { key: 'came', words: 'It came in the mail', done: stageOf(s) !== 'on_the_way' },
    { key: 'scripts', words: `Write ${n} script${n === 1 ? '' : 's'} from ${s.brand_name}\u2019s brief`, done: !!s.ideas || !!s.filmed_at || !!s.submitted_at },
    { key: 'film', words: `Film the ${n === 1 ? 'video' : `${n} videos`}`, done: !!s.filmed_at || !!s.submitted_at },
    { key: 'upload', words: `Upload ${n === 1 ? 'it' : 'them'} to ${s.brand_name}`, done: !!s.submitted_at },
  ]
}

/** The step to do now, or null once it went to the brand. */
export function nowStep(s: PageSample): StepKey | null {
  return stepsOf(s).find((x) => !x.done)?.key ?? null
}

/** Next steps: samples here or filmed, soonest TRYBE deadline first, then
 *  the one waiting longest; after them, late ones still on the way (asked
 *  CHASE_DAYS to STALE_DAYS ago: worth asking the brand about). One TRYBE
 *  says was delivered is asked about in What came in the mail first. */
export function stepsList<T extends PageSample>(rows: T[], now = Date.now()): T[] {
  const work = rows.filter((s) => { const st = stageOf(s); return st === 'to_film' || st === 'to_submit' })
    .sort((a, b) => time(a.due_at, Infinity) - time(b.due_at, Infinity) || time(a.filmed_at || a.received_at, 0) - time(b.filmed_at || b.received_at, 0))
  const late = rows.filter((s) => isLate(s, now) && !isStale(s, now) && !toCheck(s)).sort((a, b) => time(a.requested_at, 0) - time(b.requested_at, 0))
  return [...work, ...late]
}

/** The four counts at the top. `sentThisMonth`: submitted this calendar month. */
export function sampleCounts(rows: PageSample[], now = Date.now()): { onWay: number; toCheck: number; toFilm: number; toUpload: number; sentThisMonth: number } {
  const d = new Date(now)
  const monthStart = new Date(d.getFullYear(), d.getMonth(), 1).getTime()
  const out = { onWay: 0, toCheck: 0, toFilm: 0, toUpload: 0, sentThisMonth: 0 }
  for (const s of rows) {
    const st = stageOf(s)
    if (st === 'on_the_way') { out.onWay++; if (toCheck(s)) out.toCheck++ }
    else if (st === 'to_film') out.toFilm++
    else if (st === 'to_submit') out.toUpload++
    else if (time(s.submitted_at, 0) >= monthStart) out.sentThisMonth++
  }
  return out
}

/** The note for a sample TRYBE shows as delivered that never reached the
 *  creator. Never about pay. */
export function deliveredChaseNote(brand: string, product: string): string {
  return `Hi ${brand} team! TRYBE shows the ${product} sample as delivered, but it has not reached me. Could you check the tracking for me? I would love to start filming as soon as it arrives. Thank you!`
}

/** The short note asking a brand about a sample that has not come, in the
 *  creator's voice. Never about pay: TRYBE messages carry no amounts. */
export function chaseNote(brand: string, product: string): string {
  return `Hi ${brand} team! Just checking in on the ${product} sample. It has not arrived yet, and I would love to start filming as soon as it does. Could you let me know if it has shipped? Thank you!`
}

/** What TRYBE says about a request, in words ("TRYBE says shipped"), or ''. */
export function trybeSays(status: string | null | undefined): string {
  const s = (status || '').toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  return s ? `TRYBE says ${s}` : ''
}

/** The brand's product a sample names, for opening Upload with it already
 *  picked: the same name, or one name holding the other. Null when no
 *  product, or more than one, fits: then the creator picks. Pure. */
export function matchProduct<P extends { id: string; name: string }>(products: P[], name: string): P | null {
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const want = norm(name)
  if (!want) return null
  const same = products.filter((p) => norm(p.name) === want)
  if (same.length === 1) return same[0]
  if (same.length > 1) return null
  const near = products.filter((p) => { const n = norm(p.name); return !!n && (n.includes(want) || want.includes(n)) })
  return near.length === 1 ? near[0] : null
}
