// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EDITED VIDEOS (Seb, 2026-12-02: "If I leave the editing ... and I haven't
// downloaded anything, I haven't pushed anything to the brand, how do I get
// back to that page? ... the last few videos that we've done and be able to
// trash them, and also have a notice that says ... how much time do we have
// until MVP deletes the videos ... we also have to have edited videos so we
// can go back onto it if we need to change anything or download or submit").
//
// HOW LONG A FINISHED VIDEO IS KEPT (Seb, 2026-12-02: "yes do the 14 days
// and 30 days if never sent"): 14 days after it was sent to the brand, 30
// days after it was made when it never was (the same as TRYBE uploads, lib/
// storage-retention). Removed then by lib/review-edit-server sweepBuilderVideos,
// as Remove does it: its files, its row, and its clips once no video uses
// them (the storage sweep, app/api/cron/purge-shorts-sources, never touches
// edit-* files). Nothing is removed before SWEEP_FROM, so a video already past
// its time on the day this began shows its date for a week first. The takes a video was
// cut from are deleted 2 days after it is made (lib/review-edit-server
// RAW_KEEP_MS, app/api/cron/review-edits), so its cuts can be changed until
// then. A video put together from clips (lib/studio-clips) is changed through
// its clips: their takes decide.
//
// Pure, so it is tested (scripts/test-edited-videos.ts).

/** The takes are kept this long after a video is made (review-edit-server RAW_KEEP_MS). */
export const TAKES_KEEP_MS = 48 * 3600_000

/** A finished video: kept this long after it was sent to the brand, or after it was made when never sent. */
export const KEEP_SENT_DAYS = 14
export const KEEP_UNSENT_DAYS = 30
/** A clip no video uses is kept this long after it was made. */
export const KEEP_CLIP_DAYS = 30
/** Nothing is removed before this: a week's notice for videos already past their time. */
export const SWEEP_FROM = '2026-12-09T17:00:00.000Z'
const DAY = 86_400_000

export interface TakeSource { madeAt: string | null; rawDeletedAt: string | null; status: string }

/** Until when a video's cuts can be changed (its takes, or its clips' takes,
 *  are still in MVP), or that they are gone. Null until it is made. Pure. */
export function takesWindow(sources: TakeSource[]): { until: string | null; gone: boolean } {
  if (!sources.length) return { until: null, gone: false }
  if (sources.some((s) => !!s.rawDeletedAt)) return { until: null, gone: true }
  const made = sources.map((s) => (s.madeAt ? Date.parse(s.madeAt) : NaN)).filter((n) => Number.isFinite(n))
  if (made.length < sources.length) return { until: null, gone: false }
  return { until: new Date(Math.min(...made) + TAKES_KEEP_MS).toISOString(), gone: false }
}

const at = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** The video's own line about its takes. Pure. */
export function takesWords(w: { until: string | null; gone: boolean }, now = Date.now()): { tone: 'ok' | 'warn' | 'soft'; text: string } | null {
  if (w.gone) return { tone: 'soft', text: 'Its takes are deleted, so its cuts cannot be changed. You can still watch, download and send it as it is.' }
  if (!w.until) return null
  const left = Date.parse(w.until) - now
  if (left <= 0) return { tone: 'warn', text: 'Its takes are being deleted now: change its cuts right away if you need to.' }
  const hours = Math.round(left / 3600_000)
  return { tone: hours < 12 ? 'warn' : 'ok', text: `You can change its cuts until ${at(w.until)} (${hours < 1 ? 'less than an hour' : `${hours} hour${hours === 1 ? '' : 's'}`} left). After that its takes are deleted; the video itself stays.` }
}

export interface SendLike { state?: string; at?: string | null; note?: string | null }

/** Sent to the brand, as recorded (in review, or sent and not yet confirmed). */
export const wasSent = (send: SendLike | null | undefined) => !!send && (send.state === 'in_review' || send.state === 'sent_unconfirmed') && !!send.at && Number.isFinite(Date.parse(send.at))

/** When MVP removes a finished video, and why then. Pure. */
export function videoDeleteAt(v: { madeAt: string | null; createdAt: string; send?: SendLike | null }): { at: string; basis: 'sent' | 'made' } {
  const sent = wasSent(v.send)
  const from = sent ? Date.parse(v.send!.at as string) : Date.parse(v.madeAt || v.createdAt)
  const due = (Number.isFinite(from) ? from : 0) + (sent ? KEEP_SENT_DAYS : KEEP_UNSENT_DAYS) * DAY
  return { at: new Date(Math.max(due, Date.parse(SWEEP_FROM))).toISOString(), basis: sent ? 'sent' : 'made' }
}

/** The video's line about when MVP deletes it. Pure. */
export function deleteWords(d: { at: string; basis: 'sent' | 'made' }, now = Date.now()): { tone: 'ok' | 'warn'; text: string } {
  const left = Date.parse(d.at) - now
  const days = Math.max(0, Math.ceil(left / DAY))
  const when = new Date(d.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const why = d.basis === 'sent' ? `${KEEP_SENT_DAYS} days after it was sent to the brand` : `${KEEP_UNSENT_DAYS} days after it was made, as it was not sent`
  if (left <= 0) return { tone: 'warn', text: `MVP deletes it today (${why}). Download it now to keep a copy.` }
  return { tone: days <= 3 ? 'warn' : 'ok', text: `MVP deletes it on ${when}, in ${days} day${days === 1 ? '' : 's'} (${why}).${days <= 3 ? ' Download it to keep a copy.' : ''}` }
}

/** Which finished videos are due to go now (made or failed; never one being
 *  worked on or being sent). Pure. */
export function dueToGo<T extends { status: string; madeAt: string | null; createdAt: string; send?: SendLike | null }>(rows: T[], now = Date.now()): T[] {
  const busy = new Set(['queued', 'reading', 'ready_to_make', 'making'])
  return rows.filter((r) => !busy.has(r.status) && r.send?.state !== 'sending' && Date.parse(videoDeleteAt(r).at) <= now)
}

/** Where it stands with the brand, as recorded. Pure. */
export function sentWords(send: SendLike | null | undefined, brandName: string): { tone: 'ok' | 'warn' | 'bad' | 'soft'; text: string } {
  const who = brandName || 'the brand'
  const when = send?.at ? ` ${new Date(send.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''
  if (!send?.state) return { tone: 'soft', text: `Not sent to ${who} yet` }
  if (send.state === 'in_review') return { tone: 'ok', text: `Sent to ${who} on TRYBE${when}, in review` }
  if (send.state === 'sent_unconfirmed') return { tone: 'warn', text: `Sent to ${who}${when}, not confirmed by TRYBE yet` }
  if (send.state === 'sending') return { tone: 'soft', text: `Being sent to ${who}` }
  return { tone: 'bad', text: `Sending to ${who} failed${send.note ? `: ${send.note}` : ''}` }
}

/** The notice over the page: what MVP keeps, and for how long. */
export const KEEP_NOTICE = 'MVP deletes a finished video 14 days after it is sent to the brand, or 30 days after it is made if it is never sent: each video says its date, so download any you want to keep. The takes a video was cut from are deleted 2 days after it is made, so change its cuts within those 2 days. Phone recordings waiting in Current edits are kept 7 days.'

export interface SetGroup<V> { setId: string | null; brandId: string; brandName: string; product: string | null; videos: V[]; latest: string }

/** Videos by their set (brand and product), the set with the newest video first. Pure. */
export function bySet<V extends { setId: string | null; brandId: string; brandName: string; product: string | null; createdAt: string }>(videos: V[]): Array<SetGroup<V>> {
  const groups = new Map<string, SetGroup<V>>()
  for (const v of videos) {
    const key = v.setId || `brand:${v.brandId}`
    let g = groups.get(key)
    if (!g) { g = { setId: v.setId, brandId: v.brandId, brandName: v.brandName, product: v.product, videos: [], latest: v.createdAt }; groups.set(key, g) }
    g.videos.push(v)
    if (Date.parse(v.createdAt) > Date.parse(g.latest)) g.latest = v.createdAt
  }
  for (const g of groups.values()) g.videos.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
  return [...groups.values()].sort((a, b) => Date.parse(b.latest) - Date.parse(a.latest))
}
