// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE'S OWN SAMPLE SCORE, READ THROUGH SCOUT (lib/trybe-sample-score). One
// GET from the creator's own TRYBE tab, the request TRYBE's Samples page makes
// (read only; SCOUT 1.63.0 allows it). The address that answers is kept for
// the visit, so later reads ask once. Never throws: an older SCOUT, or TRYBE
// not answering, says why (scoreReadNote), and the page shows MVP's own
// count named as MVP's.
'use client'

import { requestTrybeApi } from '@/lib/extension-frame'
import { readTrybeSampleScore, SAMPLE_SCORE_PATHS, type TrybeScoreRead } from '@/lib/trybe-sample-score'

export type TrybeScoreResult =
  | { read: TrybeScoreRead; why: 'ok' }
  | { read: null; why: 'update-scout' | 'not-found' | 'failed'; status?: number }

let found: string | null = null

export async function readTrybeScore(): Promise<TrybeScoreResult> {
  const paths = found ? [found] : [...SAMPLE_SCORE_PATHS]
  let status: number | undefined
  try {
    for (const p of paths) {
      const r = await requestTrybeApi('GET', p).catch(() => null)
      if (!r) return { read: null, why: 'failed' }
      if (!r.ok && r.error === 'not-allowed') return { read: null, why: 'update-scout' }
      status = r.status
      if (r.ok) {
        const read = readTrybeSampleScore(r.json)
        if (read) { found = p; return { read, why: 'ok' } }
        continue
      }
      // Only "no such address" moves on to the next one; anything else is TRYBE's answer.
      if (r.status !== 404 && r.status !== 405) return { read: null, why: 'failed', status: r.status }
    }
  } catch {
    return { read: null, why: 'failed', status }
  }
  found = null
  return { read: null, why: 'not-found', status }
}

/** Why TRYBE's own score is not shown, in one sentence; empty when it is. */
export function scoreReadNote(r: TrybeScoreResult | null): string {
  if (!r || r.why === 'ok') return ''
  if (r.why === 'update-scout') return 'TRYBE’s own score comes with the newest SCOUT.'
  if (r.why === 'not-found') return 'TRYBE did not answer with its score.'
  return `MVP could not read TRYBE’s score${r.status ? ` (TRYBE answered ${r.status})` : ''}.`
}
