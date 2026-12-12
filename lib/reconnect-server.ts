// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// RECONNECT WITH BRANDS, THE SENDING (lib/reconnect). One place for "which
// brand next" and "what happened to it", used by the Reconnect page
// (app/api/cc/reconnect) and by SCOUT sending overnight with the page closed
// (app/api/cc/reconnect/runner, SCOUT 1.68.0; Seb, 2026-12-10: "make it send
// overnight without the page opening"). The window, the day's amount, one
// brand at a time and five failures in a row pausing the run all live here,
// so the page and SCOUT keep the very same rules.
//
// SCOUT'S KEY: a run gets a random key when SCOUT takes it over; only its hash
// is kept (reconnect_runs.runner_key_hash). It can ask for the next brand of
// that one run and report what happened, nothing else, and it is replaced
// each time the member resumes, so an old key stops working.

import { createHash, randomBytes } from 'node:crypto'
import { inWindow, allowance, gapSeconds, messageFor, type Audience } from './reconnect'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

export interface RunRow { id: string; user_id: string; audience: Audience; versions: string[][]; per_day: number; window_hours: number; start_hour: number; time_zone: string; skip_days: number; status: string; total: number; created_at: string; runner?: string | null; paused_reason?: string | null; runner_seen_at?: string | null }

/** Failures in a row that pause a run, with the last reason said. */
export const PAUSE_AFTER_FAILS = 5

export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex')
/** A new key for SCOUT: random, url safe. */
export const newRunnerKey = () => randomBytes(32).toString('base64url')

export async function sentTimes(db: Db, userId: string): Promise<string[]> {
  const since = new Date(Date.now() - 864e5).toISOString()
  const { data } = await db.from('reconnect_targets').select('sent_at').eq('user_id', userId).gt('sent_at', since).order('sent_at', { ascending: false }).limit(1000)
  return ((data ?? []) as Array<{ sent_at: string }>).map((r) => r.sent_at)
}

export type NextAnswer =
  | { target: { id: string; brand: string; asin: string | null; gcorId: string | null; campaignId: string | null; product: string | null }; segments: string[]; gapSeconds: number; leftToday: number }
  | { wait: 'paused'; status: string; reason?: string | null }
  | { wait: 'window'; opensInMinutes: number }
  | { wait: 'day'; sentToday: number }
  | { wait: 'busy' }
  | { done: boolean }

/** The next brand of a run, when the window is open and the day's amount allows: leased to one sender. */
export async function nextBrand(db: Db, run: RunRow, now = new Date()): Promise<NextAnswer> {
  if (run.status !== 'running') return { wait: 'paused', status: run.status, reason: run.paused_reason ?? null }
  const win = inWindow(now, { timeZone: run.time_zone, startHour: run.start_hour, hours: run.window_hours })
  if (!win.open) return { wait: 'window', opensInMinutes: win.opensIn }
  const sent = await sentTimes(db, run.user_id)
  const { left } = allowance(sent, run.per_day, now)
  if (left <= 0) return { wait: 'day', sentToday: sent.length }
  // Hand back one brand that went missing mid send (a closed tab, a sleeping computer), then the next in line.
  await db.from('reconnect_targets').update({ state: 'queued', leased_at: null }).eq('run_id', run.id).eq('state', 'sending').lt('leased_at', new Date(now.getTime() - 10 * 60_000).toISOString())
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: cand } = await db.from('reconnect_targets').select('*').eq('run_id', run.id).eq('state', 'queued').order('rank', { ascending: true }).limit(1).maybeSingle()
    if (!cand) {
      const { count } = await db.from('reconnect_targets').select('id', { count: 'exact', head: true }).eq('run_id', run.id).eq('state', 'sending')
      if (!count) await db.from('reconnect_runs').update({ status: 'done', updated_at: now.toISOString() }).eq('id', run.id)
      return { done: !count }
    }
    const { data: got } = await db.from('reconnect_targets').update({ state: 'sending', leased_at: now.toISOString(), tries: (cand.tries || 0) + 1, updated_at: now.toISOString() }).eq('id', cand.id).eq('state', 'queued').select('id')
    if (!got?.length) continue
    const segments = messageFor(run.versions, cand.rank, { brand: cand.brand_name, product: cand.product || '', asin: cand.asin })
    return { target: { id: cand.id, brand: cand.brand_name, asin: cand.asin, gcorId: cand.gcor_id ?? null, campaignId: cand.cc_campaign_id, product: cand.product }, segments, gapSeconds: gapSeconds({ left, minutesLeft: win.minutesLeft, r: Math.random() }), leftToday: left - 1 }
  }
  return { wait: 'busy' }
}

/** Why a run pauses after failures in a row, in words: the last reason, and what to check. Pure. */
export function pauseWords(reasons: string[]): string {
  const last = reasons[0] || 'no reason given'
  const signIn = reasons.some((r) => /sign|login|401|403/i.test(r))
  return `Paused: ${PAUSE_AFTER_FAILS} brands in a row did not go (the last: ${last}). ${signIn ? 'Amazon looks signed out in Chrome: sign in, then press Resume.' : 'Check you are signed in to Amazon in Chrome, then press Resume.'}`
}

/** What happened to a brand: sent (logged for Brand Hub and the skip window) or did not go, with the reason.
 *  Five failures in a row pause the run and say why. */
export async function recordResult(db: Db, run: RunRow, o: { targetId: string; ok: boolean; reason?: unknown; segments?: unknown }, now = new Date()): Promise<{ ok: boolean; paused?: string; error?: string }> {
  const { data: t } = await db.from('reconnect_targets').select('*').eq('id', o.targetId).eq('run_id', run.id).maybeSingle()
  if (!t) return { ok: false, error: 'Not found.' }
  const reason = o.ok ? null : String(o.reason || 'SCOUT did not say').slice(0, 200)
  await db.from('reconnect_targets').update({ state: o.ok ? 'sent' : 'failed', reason, sent_at: o.ok ? now.toISOString() : null, leased_at: null, updated_at: now.toISOString() }).eq('id', t.id)
  if (o.ok) {
    const text = (Array.isArray(o.segments) ? o.segments : []).map(String).join('\n\n').slice(0, 6000)
    if (t.asin) { try { await db.from('campaigns').update({ messaged_at: now.toISOString(), ...(text ? { last_message: text.slice(0, 4000) } : {}) }).eq('user_id', run.user_id).eq('asin', t.asin) } catch { /* best effort */ } }
    try { await db.from('brand_messages').insert({ user_id: run.user_id, brand_name: t.brand_name, direction: 'outbound', channel: 'cc', body: text || '(reconnect message)' }) } catch { /* best effort */ }
    return { ok: true }
  }
  const { data: last } = await db.from('reconnect_targets').select('state,reason').eq('run_id', run.id).in('state', ['sent', 'failed']).order('updated_at', { ascending: false }).limit(PAUSE_AFTER_FAILS)
  const rows = (last ?? []) as Array<{ state: string; reason: string | null }>
  if (rows.length >= PAUSE_AFTER_FAILS && rows.every((r) => r.state === 'failed')) {
    const words = pauseWords(rows.map((r) => r.reason || ''))
    await db.from('reconnect_runs').update({ status: 'paused', paused_reason: words, updated_at: now.toISOString() }).eq('id', run.id)
    return { ok: true, paused: words }
  }
  return { ok: true }
}
