// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE CC CATALOGUE COUNTS, ONE PASS (migration 485, cc_catalog_health_counts),
// shared by the admin CC box and the daily cleanup cron.
//
// A COUNT THAT RUNS LONG IS KEPT, NOT LOST (Seb, 2026-12-07: the box read
// "TimeoutError: The operation was aborted due to timeout"). Every count that
// finishes is stored (system_flags cc_counts_last) with its time; when a live
// count runs out of time, the box shows the last stored one, said with its
// age and why it is not fresh. The daily cron counts with far more time, so
// a stored count is never more than a day old.

export const CC_COUNTS_FLAG = 'cc_counts_last'

export interface CcCounts {
  running: number | null
  openSpots: number | null
  full: number | null
  noCount: number | null
  liveDay: number | null
  liveWeek: number | null
  liveFullDay: number | null
}

const num = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v))

/** Reads the counts in one database pass. Never throws: a failure comes back
 *  as words in `error`, with `counts` null. Stores a count that finished. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function countCcCatalog(admin: any, timeoutMs: number): Promise<{ counts: CcCounts | null; error: string | null }> {
  const secs = Math.round(timeoutMs / 1000)
  try {
    const { data, error } = await admin.rpc('cc_catalog_health_counts').abortSignal(AbortSignal.timeout(timeoutMs))
    if (error) {
      const m = String(error.message || '')
      if (/abort|timeout/i.test(m)) return { counts: null, error: `Counting took longer than ${secs} seconds.` }
      if (/cc_catalog_health_counts|function/i.test(m)) return { counts: null, error: 'The counting function is missing. Run migration 485.' }
      return { counts: null, error: m || 'the database gave no reason' }
    }
    const r = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null
    const counts: CcCounts = {
      running: num(r?.running), openSpots: num(r?.open_spots), full: num(r?.full_now), noCount: num(r?.no_count),
      liveDay: num(r?.live_day), liveWeek: num(r?.live_week), liveFullDay: num(r?.live_full_day),
    }
    if (counts.running == null) return { counts: null, error: 'The database answered without a count.' }
    try {
      const at = new Date().toISOString()
      await admin.from('system_flags').upsert({ key: CC_COUNTS_FLAG, active: false, value: { at, counts }, updated_at: at }, { onConflict: 'key' })
    } catch { /* the live answer still shows */ }
    return { counts, error: null }
  } catch (e) {
    return { counts: null, error: e instanceof Error && /abort|timeout/i.test(`${e.name} ${e.message}`) ? `Counting took longer than ${secs} seconds.` : 'The database did not answer.' }
  }
}
