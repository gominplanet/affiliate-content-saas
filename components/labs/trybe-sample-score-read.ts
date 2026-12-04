// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE'S OWN SAMPLE SCORE, READ THROUGH SCOUT (lib/trybe-sample-score). One
// GET from the creator's own TRYBE tab, the request TRYBE's Samples page makes
// (read only; SCOUT 1.63.0 allows it). Never throws: an older SCOUT, or TRYBE
// not answering, says why (scoreReadNote), and the page shows MVP's own
// count named as MVP's.
'use client'

import { requestTrybeApi } from '@/lib/extension-frame'
import { readTrybeSampleScore, SAMPLE_SCORE_PATH, type TrybeScoreRead } from '@/lib/trybe-sample-score'

export type TrybeScoreResult =
  | { read: TrybeScoreRead; why: 'ok' }
  | { read: null; why: 'update-scout' | 'not-found' | 'failed'; status?: number }

export async function readTrybeScore(): Promise<TrybeScoreResult> {
  try {
    const r = await requestTrybeApi('GET', SAMPLE_SCORE_PATH).catch(() => null)
    if (!r) return { read: null, why: 'failed' }
    if (!r.ok && r.error === 'not-allowed') return { read: null, why: 'update-scout' }
    if (!r.ok) return { read: null, why: r.status === 404 ? 'not-found' : 'failed', status: r.status }
    const read = readTrybeSampleScore(r.json)
    return read ? { read, why: 'ok' } : { read: null, why: 'not-found', status: r.status }
  } catch {
    return { read: null, why: 'failed' }
  }
}

/** Why TRYBE's own score is not shown, in one sentence; empty when it is. */
export function scoreReadNote(r: TrybeScoreResult | null): string {
  if (!r || r.why === 'ok') return ''
  if (r.why === 'update-scout') return 'TRYBE’s own score comes with the newest SCOUT.'
  if (r.why === 'not-found') return 'TRYBE did not answer with its score.'
  return `MVP could not read TRYBE’s score${r.status ? ` (TRYBE answered ${r.status})` : ''}.`
}
