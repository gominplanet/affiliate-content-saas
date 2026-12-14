/**
 * What the EPC page says about a "Load all from Amazon" run.
 *
 * SCOUT reads rows from Amazon and MVP saves them. Those are two different
 * numbers, and the page used to show only the first: a load whose every save
 * failed said "Loaded 872 opportunities from Amazon" just like one that worked.
 * These words keep read, saved and new apart, and a save that failed reads as a
 * failure. Pure, so the checks can run it.
 */

export interface EpcLoadCounts {
  /** Rows SCOUT read from Amazon (no repeats). */
  loaded: number
  /** Rows MVP said it saved; null when SCOUT is too old to report it. */
  savedTotal: number | null
  /** Of those saved, how many were not in the library before. */
  addedTotal: number
  /** Rows MVP did not save, and the reason it gave. */
  saveFailed: number
  saveError: string | null
}

export interface EpcLoadEnd extends EpcLoadCounts {
  ok: boolean
  canceled?: boolean
  error?: string
}

export type ToastTone = 'success' | 'info' | 'warning' | 'error'

const n = (x: number) => Math.max(0, Math.round(Number(x) || 0)).toLocaleString('en-US')

/** The button's words while a load runs: read, and saved once SCOUT reports it. */
export function epcLoadingLabel(p: Partial<EpcLoadCounts> | null | undefined): string {
  if (!p || p.savedTotal == null) return `Loading… ${n(p?.loaded ?? 0)}`
  const failed = p.saveFailed ? `, ${n(p.saveFailed)} not saved` : ''
  return `Read ${n(p.loaded ?? 0)}, saved ${n(p.savedTotal)}${failed}…`
}

/** "saved 800 (12 new)" or the plain truth when SCOUT cannot say. */
function savedPart(c: EpcLoadCounts): string {
  if (c.savedTotal == null) return 'this SCOUT does not report what MVP saved, so update SCOUT to see it'
  const fresh = c.addedTotal > 0 ? `${n(c.addedTotal)} new to your library` : 'none of them new to your library'
  return `saved ${n(c.savedTotal)} (${fresh})`
}

function failedPart(c: EpcLoadCounts): string {
  return `${n(c.saveFailed)} did not save${c.saveError ? `: ${c.saveError}` : ''}`
}

/** Why a load stopped, in words, for the errors SCOUT reports. */
function stopWhy(error: string | undefined, loaded: number): string {
  switch (error) {
    case 'not-installed': return 'SCOUT isn’t installed.'
    // Two different empties, and they need two different answers. Amazon
    // answering with zero rows in every status is a real "you have no
    // campaigns"; not being able to ask at all is a "open the tab once".
    case 'no-rows-any-status': return 'Amazon answered, and reported no Sponsored Products campaigns in any status: not new, not accepted, not active. If you know you have accepted campaigns, open your Sponsored Products tab on Amazon, check they are listed there, then try again.'
    case 'no-rows':
    case 'no-accepted-set': return 'Couldn’t read any EPC rows (see the details line below). Open your Sponsored Products tab on Amazon once, then try again.'
    case 'no-capture': return 'Couldn’t read Amazon’s list request. Open your Sponsored Products tab on Amazon once, then try again.'
    case 'unauthorized': return 'Amazon rejected the request. Sign in to Creator Connections on Amazon, then retry.'
    case 'throttled': return `Amazon slowed the load down after ${n(loaded)}. Run it again to continue.`
    default: return `The load stopped (${error || 'unknown'}).`
  }
}

/** The toast at the end of a load. */
export function epcLoadToast(r: EpcLoadEnd): { tone: ToastTone; text: string } {
  const read = `Read ${n(r.loaded)} from Amazon`
  const nothingSaved = r.savedTotal === 0 && r.saveFailed > 0

  if (!r.ok && !r.canceled) {
    const why = stopWhy(r.error, r.loaded)
    if (!r.loaded) return { tone: 'error', text: why }
    if (nothingSaved) return { tone: 'error', text: `${why} ${read}, and none of it saved: ${r.saveError || 'MVP did not say why'}.` }
    const fail = r.saveFailed ? `; ${failedPart(r)}` : ''
    return { tone: 'error', text: `${why} ${read} and ${savedPart(r)}${fail}.` }
  }

  if (nothingSaved) {
    return { tone: 'error', text: `${read}, but none of it saved: ${r.saveError || 'MVP did not say why'}. Your library did not change.` }
  }
  if (r.saveFailed > 0) {
    return { tone: 'warning', text: `${read} and ${savedPart(r)}, but ${failedPart(r)}. Run it again to save the rest.` }
  }
  if (r.canceled) return { tone: 'info', text: `Stopped. ${read} and ${savedPart(r)}.` }
  if (!r.loaded) return { tone: 'warning', text: 'Amazon answered, but there was nothing to read.' }
  return { tone: r.savedTotal == null ? 'info' : 'success', text: `${read} and ${savedPart(r)}.` }
}

/** The save part of the "Scan check" line under the load button. */
export function epcSaveCheck(c: EpcLoadCounts): string {
  if (c.savedTotal == null) return 'saved: not reported (old SCOUT)'
  return `saved: ${c.savedTotal} · new: ${c.addedTotal}${c.saveFailed ? ` · not saved: ${c.saveFailed}${c.saveError ? ` (${c.saveError})` : ''}` : ''}`
}
