'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// YOUR ADS, LIVE, read from the creator's own TRYBE through SCOUT 1.47.0
// (lib/trybe-ads). Each period's totals and videos are read once and kept
// for this visit (five minutes), so switching 7, 14 and 30 days is instant.
// An older SCOUT, a signed out TRYBE and an answer MVP cannot read are each
// said in their own words, never shown as zeros. With an older SCOUT, what
// you earned per period is still read from your brand totals (SCOUT 1.46.0).

import { useCallback, useEffect, useState } from 'react'
import { requestTrybeApi, type TrybeApiResult } from '@/lib/extension-frame'
import { readBrandStats, keysOf } from '@/lib/trybe-mybrands'
import { readAdExtras, type AdExtras } from '@/lib/trybe-ad-extras'
import { readAdTotals, readAdVideos, adVideoRows, rowShape, readVideoNumbers, fillTotals, readCount, adBrands, adWinners, NO_TOTALS, PERIOD_DAYS, type AdPeriod, type AdTotals, type AdVideo, type AdWinner, type VideoNumbers } from '@/lib/trybe-ads'

export interface AdsRead {
  period: AdPeriod
  totals: AdTotals
  videos: AdVideo[]
  /** 'full': SCOUT 1.47.0 read your ad results. 'earnings': an older SCOUT,
   *  so only what you earned per brand was read. */
  source: 'full' | 'earnings'
  /** Which of TRYBE's two answers came back (review 2026-10-24): totals not
   *  read are added up from the videos (at most 100) and said so; videos not
   *  read are never "no videos ran as ads". Absent on older kept reads. */
  totalsRead?: boolean
  videosRead?: boolean
  /** Why the videos did not read, in TRYBE's or SCOUT's own words (Seb,
   *  2026-10-24: "not loading here", with no reason on screen). */
  videosWhy?: string | null
  /** For an admin when the answer had nothing MVP knows: its keys. */
  keys: string | null
  /** TRYBE's new Analytics parts (lib/trybe-ad-extras): hold rate, where the
   *  ads ran, how far people watch, its own approval rate. Absent on an
   *  older SCOUT and on kept reads from before. */
  extras?: AdExtras | null
  /** How many videos TRYBE sent, and the page size it took (100, 50, or
   *  none asked): fewer than the page size means the list is whole. */
  rows?: number
  listLimit?: number | null
  /** The field names one video entry carries (lib/trybe-ads rowShape), said
   *  when a number MVP needs per video did not come. Names only. */
  shape?: string | null
  at: number
}

export type AdsProblem = { kind: 'old' | 'signedout' | 'failed'; text: string }

const TTL = 5 * 60_000
const cache = new Map<AdPeriod, AdsRead>()

const problemOf = (error: string | undefined, status?: number): AdsProblem =>
  error === 'not-allowed' ? { kind: 'old', text: 'Your ad results need SCOUT 1.47.0. Chrome updates SCOUT by itself within a day; to do it now, open chrome://extensions, turn on Developer mode and press Update, then reload this page.' }
    : status === 401 || status === 403 ? { kind: 'signedout', text: 'TRYBE says you are signed out. Sign in to TRYBE in this browser, then press Read again.' }
      : { kind: 'failed', text: `MVP could not read your ad results from TRYBE just now${error ? ` (${error}${status ? `, TRYBE answered ${status}` : ''})` : ''}. Press Read again.` }

/** What a refused request said: TRYBE's status and its own message, or SCOUT's. */
function whyNot(r: TrybeApiResult): string {
  const j = r.json as Record<string, unknown> | null | undefined
  const said = j && typeof j === 'object' ? [j.message, j.error, j.detail].find((x) => typeof x === 'string' && x.trim()) as string | undefined : undefined
  const words = (said || (r.text || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 140)
  return r.status ? `TRYBE answered ${r.status}${words ? `: ${words}` : ''}`
    : r.error === 'timeout' ? 'TRYBE did not answer within 75 seconds, asked twice'
    : (r.error || 'SCOUT did not answer')
}

/** THE AD VIDEOS, ASKED MORE THAN ONE WAY. TRYBE needs a sort: it answered
 *  400 "sort is required and must be one of: earnings, hook" (Seb's screen,
 *  2026-10-24), so the best earners come first. Its page size was never
 *  confirmed: one TRYBE does not take is refused (400 or 422) while the
 *  totals still read, and a busy TRYBE (500s) or a slow tab answers the next
 *  time. So: 100, then 50, then no page size, stopping at signed out or not
 *  found. */
async function readVideos(period: AdPeriod, sort: 'earnings' | 'hook' = 'earnings'): Promise<TrybeApiResult & { limit: number | null }> {
  const base = `/backend/api/creator/v2/analytics/submissions?period=${period}&sort=${sort}`
  let last: TrybeApiResult = { ok: false, error: 'SCOUT did not answer.' }
  let limit: number | null = null
  for (const [path, size] of [[`${base}&limit=100`, 100], [`${base}&limit=50`, 50], [base, null]] as Array<[string, number | null]>) {
    last = await requestTrybeApi('GET', path)
    limit = size
    if (last.ok || last.status === 401 || last.status === 403 || last.status === 404) break
  }
  return { ...last, limit }
}

/** THE SAME VIDEOS BY HOOK RATE, TRYBE's other sort (Paid link check, Seb,
 *  2026-12-15): the earnings list puts the videos that earned nothing last,
 *  and those are the ones whose link needs checking. Kept five minutes. Null
 *  when it did not read; complete when TRYBE sent fewer than it was asked for. */
const hookCache = new Map<AdPeriod, { videos: AdVideo[]; complete: boolean; at: number }>()
export async function readHookVideos(period: AdPeriod, fresh = false): Promise<{ videos: AdVideo[]; complete: boolean } | null> {
  const kept = hookCache.get(period)
  if (!fresh && kept && Date.now() - kept.at < TTL) return kept
  const r = await readVideos(period, 'hook')
  if (!r.ok) return null
  const rows = adVideoRows(r.json).length
  const got = { videos: readAdVideos(r.json), complete: r.limit != null && rows < r.limit, at: Date.now() }
  hookCache.set(period, got)
  return got
}

/** ONE VIDEO'S OWN PAGE ON TRYBE (Paid link check, Seb, 2026-12-15): its
 *  link clicks, orders and "Trybe tracked", which the list of videos does
 *  not send. GET /backend/api/creator/v2/submissions/<id>/analytics, allowed
 *  by SCOUT since 1.47.0 and never read before, so the form TRYBE answers is
 *  learned on the first video: asked for the period, then without one (its
 *  numbers then cover a window MVP does not know: windowed false), then the
 *  same without v2. Stops at signed out. Kept five minutes per video. */
export type VideoOwn = { ok: true; numbers: VideoNumbers; windowed: boolean } | { ok: false; why: string; status?: number }
const OWN_FORMS = [
  (id: string, p: AdPeriod) => ({ path: `/backend/api/creator/v2/submissions/${id}/analytics?period=${p}`, windowed: true }),
  (id: string) => ({ path: `/backend/api/creator/v2/submissions/${id}/analytics`, windowed: false }),
  (id: string, p: AdPeriod) => ({ path: `/backend/api/creator/submissions/${id}/analytics?period=${p}`, windowed: true }),
  (id: string) => ({ path: `/backend/api/creator/submissions/${id}/analytics`, windowed: false }),
]
let ownForm: number | null = null
const ownCache = new Map<string, VideoOwn & { at: number }>()
export async function readVideoOwn(id: string, period: AdPeriod = '30d', fresh = false): Promise<VideoOwn> {
  if (!/^[A-Za-z0-9-]{6,80}$/.test(id)) return { ok: false, why: 'Not a TRYBE video ID' }
  const key = `${id}|${period}`
  const kept = ownCache.get(key)
  if (!fresh && kept && Date.now() - kept.at < TTL) return kept
  let last: VideoOwn = { ok: false, why: 'SCOUT did not answer' }
  for (const i of ownForm != null ? [ownForm] : OWN_FORMS.map((_, k) => k)) {
    const { path, windowed } = OWN_FORMS[i](encodeURIComponent(id), period)
    const r = await requestTrybeApi('GET', path).catch(() => ({ ok: false, error: 'SCOUT did not answer' }) as TrybeApiResult)
    if (r.ok) {
      ownForm = i
      last = { ok: true, numbers: readVideoNumbers(r.json), windowed }
      break
    }
    last = { ok: false, why: whyNot(r), status: r.status }
    // Signed out, or SCOUT too old to ask: no other form will answer either.
    if (r.status === 401 || r.status === 403 || r.error === 'not-allowed') break
  }
  ownCache.set(key, { ...last, at: Date.now() })
  return last
}

/** One period, read: the ad results when SCOUT can, else what you earned. */
export async function readAds(period: AdPeriod, fresh = false): Promise<{ read: AdsRead | null; problem: AdsProblem | null }> {
  const kept = cache.get(period)
  if (!fresh && kept && Date.now() - kept.at < TTL) return { read: kept, problem: null }
  const [t, v0] = await Promise.all([
    requestTrybeApi('GET', `/backend/api/creator/v2/analytics?period=${period}`),
    readVideos(period),
  ])
  // An empty list by earnings while TRYBE counts live ads: asked again by
  // hook rate, in case the earnings list leaves out videos that earned
  // nothing yet (Seb's answer, 2026-10-24: $0 earned, 7 live ads, no videos).
  let v = v0, hookEmpty = false
  if (v0.ok && t.ok && adVideoRows(v0.json).length === 0 && (readAdTotals(t.json).liveAds ?? 0) > 0) {
    const h = await readVideos(period, 'hook')
    if (h.ok && adVideoRows(h.json).length > 0) v = h
    else hookEmpty = h.ok
  }
  if (t.ok || v.ok) {
    // The totals answer carries a submissions entry: when it is the list of
    // videos, it stands in for a videos answer that did not come. Only a list
    // with videos in it counts, so an empty one is never "no ads ran".
    const fromTotals = !v.ok && t.ok ? readAdVideos(t.json) : []
    const videos = v.ok ? readAdVideos(v.json) : fromTotals
    // TRYBE's list was never seen before it answered (2026-10-24): an answer
    // MVP finds no videos in while TRYBE counts live ads is a form MVP does
    // not read yet, said so, never "no videos ran as ads".
    const liveCounted = t.ok ? readAdTotals(t.json).liveAds ?? 0 : 0
    const unreadForm = v.ok && videos.length === 0 && liveCounted > 0
    const videosRead = (v.ok && !unreadForm) || fromTotals.length > 0
    const totals = fillTotals(t.ok ? readAdTotals(t.json) : { ...NO_TOTALS }, videos)
    const rowsSent = v.ok ? adVideoRows(v.json).length : 0
    const read: AdsRead = { period, totals, videos, source: 'full', extras: t.ok ? readAdExtras(t.json) : null, totalsRead: t.ok, videosRead, rows: rowsSent, listLimit: v.ok ? v.limit : null, shape: v.ok ? rowShape(v.json) : null, videosWhy: videosRead ? null : unreadForm ? (rowsSent === 0 ? `TRYBE sent an empty list of videos for these ${PERIOD_DAYS[period]} days${hookEmpty ? ', by earnings and by hook rate,' : ''} while counting ${liveCounted} live ads` : `TRYBE sent the list, but in a form MVP does not read yet: ${keysOf(v.json)}`) : whyNot(v), keys: readCount(totals) ? null : `analytics: ${t.ok ? keysOf(t.json) : 'not read'}; submissions: ${v.ok ? keysOf(v.json) : 'not read'}`, at: Date.now() }
    cache.set(period, read)
    return { read, problem: null }
  }
  const problem = problemOf(t.error, t.status)
  if (problem.kind === 'signedout') return { read: null, problem }
  // An older SCOUT, or an answer TRYBE refused: what you earned with each
  // brand in the period still reads from your brand totals.
  const b = await requestTrybeApi('GET', `/backend/api/creator/v2/brands/stats?period=${period}`)
  if (!b.ok) return { read: null, problem }
  const brands = readBrandStats(b.json)
  const earned = brands.reduce((n, x) => n + (x.earnings ?? 0), 0)
  const videos: AdVideo[] = brands.filter((x) => (x.earnings ?? 0) > 0).map((x) => ({ ...NO_TOTALS, id: `brand-${x.id}`, title: null, brand: x.name, brandId: x.id, thumbnail: null, live: null, earned: x.earnings }))
  const read: AdsRead = { period, totals: { ...NO_TOTALS, earned: brands.some((x) => x.earnings != null) ? earned : null }, videos, source: 'earnings', keys: null, at: Date.now() }
  cache.set(period, read)
  return { read, problem: problem.kind === 'old' ? problem : { kind: 'failed', text: `${problem.text.replace(/ Press Read again\.$/, '')} What you earned with each brand is shown instead.` } }
}

/** THE LAST 7 DAYS AND THE 14 (the TRYBE home's Last 7 days card, Seb
 *  2026-12-21): TRYBE's own analytics totals for both windows, asked at the
 *  same moment, so the 7 days before (14 less 7) never mixes two reads made
 *  minutes apart or two kinds of answer (TRYBE refuses a 1 day window and
 *  gives 7, 14 and 30). Null when TRYBE did not answer, never 0. A pair read
 *  whole is kept five minutes. */
export interface WeekPair { last7: number | null; last14: number | null; at: number }
let pairKept: WeekPair | null = null
async function analyticsEarned(period: AdPeriod): Promise<number | null> {
  const r = await requestTrybeApi('GET', `/backend/api/creator/v2/analytics?period=${period}`).catch(() => null)
  return r && r.ok ? readAdTotals(r.json).earned : null
}
export async function readWeekPair(fresh = false): Promise<WeekPair> {
  if (!fresh && pairKept && Date.now() - pairKept.at < TTL) return pairKept
  const [last7, last14] = await Promise.all([analyticsEarned('7d'), analyticsEarned('14d')])
  const pair = { last7, last14, at: Date.now() }
  if (last7 != null && last14 != null) pairKept = pair
  return pair
}

/** The brands winning on ads in the last 30 days, for Your stage. Null when
 *  they could not be read (an older SCOUT included): the stage then judges
 *  by approvals and pay only, as before. */
export async function readAdWinners(): Promise<AdWinner[] | null> {
  const { read } = await readAds('30d').catch(() => ({ read: null }))
  if (!read || read.source !== 'full' || !read.videos.length) return null
  return adWinners(adBrands(read.videos), 30)
}

export function useTrybeAds(canRead: boolean, period: AdPeriod) {
  const [read, setRead] = useState<AdsRead | null>(() => cache.get(period) ?? null)
  const [week, setWeek] = useState<AdTotals | null>(() => cache.get('7d')?.totals ?? null)
  const [month, setMonth] = useState<AdTotals | null>(() => cache.get('30d')?.totals ?? null)
  const [problem, setProblem] = useState<AdsProblem | null>(null)
  const [loading, setLoading] = useState(false)
  const [nonce, setNonce] = useState(0)
  const reload = useCallback(() => setNonce((n) => n + 1), [])

  useEffect(() => {
    if (!canRead) return
    let gone = false
    setLoading(true)
    ;(async () => {
      const fresh = nonce > 0
      const r = await readAds(period, fresh).catch((e) => ({ read: null, problem: { kind: 'failed' as const, text: e instanceof Error ? e.message : 'SCOUT did not answer.' } }))
      if (gone) return
      setRead(r.read); setProblem(r.problem)
      // The pace: a day in the last 7 against a day in the last 30.
      const [w, m] = await Promise.all([
        period === '7d' ? Promise.resolve(r) : readAds('7d', fresh).catch(() => ({ read: null })),
        period === '30d' ? Promise.resolve(r) : readAds('30d', fresh).catch(() => ({ read: null })),
      ])
      if (gone) return
      setWeek(w.read?.totals ?? null); setMonth(m.read?.totals ?? null)
    })().finally(() => { if (!gone) setLoading(false) })
    return () => { gone = true }
  }, [canRead, period, nonce])

  return { read, week, month, problem, loading, reload, days: PERIOD_DAYS[period] }
}
