// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// MVP LISTENS TO ONE TOP 100 VIDEO, for the words TRYBE did not share.
//
// One implementation for the two callers: the team's Collect press (the
// top_script_hear action in app/api/labs/trybe) and the daily job that does it
// on its own (app/api/cron/trybe-top-hear, Seb 2026-10-18: "could we not do
// this automatically once a day?"). Listening is the part that costs, so it
// is counted in ai_usage on every attempt, and the job reads that count to
// stay under its daily cap.
//
// Server only.

import { transcribeToCuesStrict } from '@/lib/shorts-transcribe'
import { assertPublicHttpUrl } from '@/lib/ssrf-guard'
import { listenFailWords, refusedByChecker } from '@/lib/listen-why'
import { cleanScript } from '@/lib/trybe-scripts'

/** The ledger line for one listen. Model is the service, so the count can be
 *  read back; nothing else in it is priced. */
export const LISTEN_FEATURE = 'trybe_top100_listen'
export const LISTEN_MODEL = 'fal-ai/whisper'

export type HearResult =
  | { heard: 1; partial?: boolean }
  | { heard: 0; already: true }
  | { heard: 0; why: string }
  | { heard: 0; error: string; refusedTwice?: boolean }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

async function countListen(sb: Db): Promise<void> {
  try {
    await sb.from('ai_usage').insert({
      user_id: null, tier: 'team', feature: LISTEN_FEATURE, model: LISTEN_MODEL,
      input_tokens: 0, output_tokens: 0, web_searches: 0, images: 0,
    })
  } catch { /* the count is a brake, never a reason to fail */ }
}

/** Listens done in the last 24 hours, by the team's press and the job alike.
 *  Fails closed: no answer reads as the cap reached, so a broken count never
 *  turns into unlimited spending. */
export async function listensToday(sb: Db): Promise<number> {
  try {
    const since = new Date(Date.now() - 86_400_000).toISOString()
    const { count, error } = await sb.from('ai_usage').select('id', { count: 'exact', head: true })
      .eq('feature', LISTEN_FEATURE).gte('created_at', since)
    if (error) return Number.POSITIVE_INFINITY
    return count ?? 0
  } catch { return Number.POSITIVE_INFINITY }
}

export async function hearTopVideo(sb: Db, row: { submission_id: string; video_url: string | null; state: string; seconds?: number | null; detail?: string | null }): Promise<HearResult> {
  const now = new Date().toISOString()
  const id = row.submission_id
  if (row.state === 'ready') return { heard: 0, already: true }
  const url = String(row.video_url || '')
  if (!/^https:\/\//i.test(url)) {
    await sb.from('trybe_top_scripts').update({ state: 'none', detail: 'TRYBE gave no video file for this one.', updated_at: now }).eq('submission_id', id)
    return { heard: 0, why: 'no video file' }
  }
  try {
    await assertPublicHttpUrl(url)
    await countListen(sb)
    const cues = await transcribeToCuesStrict(url)
    const cleaned = cleanScript(cues.map((c) => c.text).join(' '))
    if (!cleaned.ok) {
      await sb.from('trybe_top_scripts').update({ state: 'none', source: 'none', detail: `MVP listened to it and heard ${cleaned.why}.`, updated_at: now }).eq('submission_id', id)
      return { heard: 0, why: cleaned.why }
    }
    // A PREVIEW, SAID AS ONE: TRYBE's link can be a clip of the first seconds
    // (lib/trybe-working). The words are kept, and the winning templates
    // leave such a script out (lib/trybe-templates).
    const partial = heardOnlyPart(cues, row.seconds)
    await sb.from('trybe_top_scripts').update({
      script: cleaned.script, hook: cleaned.hook, source: 'transcribed', state: 'ready', detail: partial, updated_at: now,
    }).eq('submission_id', id)
    return { heard: 1, ...(partial ? { partial: true } : {}) }
  } catch (e) {
    const why = listenFailWords(e)
    // LEFT WAITING, NOT MARKED DONE. A transcription that fell over is not
    // a video with no words, and the next pass should try it again.
    await sb.from('trybe_top_scripts').update({ detail: `MVP could not listen to it: ${why}`.slice(0, 400), updated_at: now }).eq('submission_id', id)
    // Refused by the service's content checker now and the time before: the
    // listen pass may set it aside (setAsideRefused), but only when the
    // service is taking other videos.
    return { heard: 0, error: why, ...(refusedByChecker(why) && refusedByChecker(row.detail) ? { refusedTwice: true } : {}) }
  }
}

/** "MVP heard only the first 9 of 41 seconds..." when the words stop well
 *  before the video does (TRYBE gave a preview), else null. Pure. */
export function heardOnlyPart(cues: Array<{ end: number }>, seconds: number | null | undefined): string | null {
  const len = Number(seconds) || 0
  if (len < 20 || !cues.length) return null
  const last = Math.max(...cues.map((c) => Number(c.end) || 0))
  return last < len * 0.6 ? `MVP heard only the first ${Math.round(last)} of ${Math.round(len)} seconds: TRYBE gave a preview of this one.` : null
}

/** REFUSED TWICE, SET ASIDE (Seb's Refresh everything, 2026-12-22: the same 8
 *  videos were refused by the listening service's content checker every run,
 *  and the 23 behind them were never tried). Marked done with the reason, so
 *  later passes move on. Called only when the service is taking other videos:
 *  when it refuses everything, the videos are not the problem and stay waiting. */
export async function setAsideRefused(sb: Db, ids: string[]): Promise<number> {
  if (!ids.length) return 0
  const { error } = await sb.from('trybe_top_scripts').update({
    state: 'none', detail: 'Set aside: the listening service refused this video twice (its content checker flagged it), so MVP does not try it again.', updated_at: new Date().toISOString(),
  }).in('submission_id', ids).eq('state', 'waiting')
  return error ? 0 : ids.length
}

/** MVP's own 15 second clip, a part of the TRYBE MVP Free tour's narration
 *  (public/audio, open without sign-in in middleware.ts). */
export const LISTEN_CHECK_PATH = '/audio/listen-check.mp3'
const LISTEN_CHECK_KEY = 'listen_check'
const LISTEN_CHECK_KEEP_MS = 60 * 60_000

export interface ListenCheck { heard: boolean; words: number; why: string | null; at: string }

/** IS IT THE VIDEOS OR THE SERVICE? (Seb, 2026-12-22: all 31 waiting Top 100
 *  videos refused by the listening service's content checker.) When every
 *  video in a pass is refused, MVP sends its own narrated clip too: heard
 *  means the service works and refuses those videos; not heard means the
 *  service is refusing everything, which every other feature that listens to
 *  a video feels as well. Kept an hour, so a run asks once. */
export async function listenCheck(sb: Db, origin: string): Promise<ListenCheck> {
  try {
    const { data } = await sb.from('trybe_directory_meta').select('value, updated_at').eq('key', LISTEN_CHECK_KEY).maybeSingle()
    const kept = data?.value as ListenCheck | undefined
    if (kept && typeof kept.heard === 'boolean' && Date.now() - Date.parse(String(data.updated_at)) < LISTEN_CHECK_KEEP_MS) return kept
  } catch { /* asked again below */ }
  const at = new Date().toISOString()
  let out: ListenCheck
  try {
    await countListen(sb)
    const cues = await transcribeToCuesStrict(`${origin.replace(/\/+$/, '')}${LISTEN_CHECK_PATH}`)
    const words = cues.map((c) => c.text).join(' ').split(/\s+/).filter(Boolean).length
    out = { heard: words >= 3, words, why: words >= 3 ? null : 'it heard no words in a clip that has some', at }
  } catch (e) {
    out = { heard: false, words: 0, why: listenFailWords(e), at }
  }
  try { await sb.from('trybe_directory_meta').upsert({ key: LISTEN_CHECK_KEY, value: out, updated_at: at }) } catch { /* the answer still goes back */ }
  return out
}
