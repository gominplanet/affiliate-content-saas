// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// The daily Creator Connections catalogue cleanup (Seb, 2026-12-07), shared by
// the cron (app/api/cron/prune-cc-catalog) and the admin CC catalogue box.

/** A campaign is removed this many days after it ended, if no member uses it. */
export const CC_PRUNE_DAYS = 7

/** system_flags row the cron writes after every run. */
export const CC_PRUNE_FLAG = 'cc_prune_last'

export interface CcPruneReport {
  at: string
  outcome: 'done' | 'stopped early' | 'skipped' | 'failed'
  deleted: number
  error?: string
  reason?: string
}

/** One sentence for the admin box, telling a run that removed nothing apart
 *  from one that never ran, stopped early, was skipped or failed. Pure. */
export function ccPruneWords(r: Partial<CcPruneReport> | null | undefined, when: (iso: string) => string): string {
  if (!r || typeof r.at !== 'string') return `The daily cleanup has not run yet. It removes campaigns that ended more than ${CC_PRUNE_DAYS} days ago and that no member joined or saved.`
  const n = Number(r.deleted ?? 0).toLocaleString()
  if (r.outcome === 'failed') return `The last cleanup (${when(r.at)}) failed: ${r.error || 'no reason given'}. Nothing more was removed.`
  if (r.outcome === 'skipped') return `The last cleanup (${when(r.at)}) was skipped: ${r.reason || 'no reason given'} It runs again tomorrow.`
  if (r.outcome === 'stopped early') return `The last cleanup (${when(r.at)}) removed ${n} ended campaigns nobody uses and ran out of time; it carries on tomorrow.`
  return `The last cleanup (${when(r.at)}) removed ${n} ended campaigns nobody uses${Number(r.deleted ?? 0) === 0 ? ' (there were none to remove)' : ''}.`
}
