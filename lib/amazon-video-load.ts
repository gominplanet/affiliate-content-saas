// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// LOADING A CREATOR'S AMAZON VIDEOS, FROM ANY PAGE. Two steps, both done by
// SCOUT in the creator's own Chrome and Amazon session: the video library
// (Creator Hub's video list, saved batch by batch into amazon_videos), then
// the products in each video (each video's public page, read from the
// creator's own connection; MVP's server reads no Amazon page, owner's
// decision 2026-12-07). Earnings ran both on its own; Match my Amazon needs
// them too once it is open to every member (Seb, 2026-12-19: "open it up to
// all users"), and Earnings is team only, so the steps live here and both
// pages call them.
//
// Each step reports what is STORED, not only what this run did: a run that
// adds nothing because the library is complete must not look like a run that
// failed, and a half-read library must never be called complete.

import { startCreatorHubVideosScan, getVideoScanStatus, type VideoScanStatus } from '@/lib/extension-frame'
import { readAllVideoProducts, readVideoProductsViaScout } from '@/lib/amazon-video-products-client'

export interface VideoLoadReport {
  /** What happened, said in full for the page. */
  text: string
  tone: 'good' | 'warn' | 'bad'
  /** A short toast, when one is worth showing. */
  toast: { kind: 'success' | 'error' | 'info'; text: string } | null
  /** The field paths of one real row from Amazon's answer (Earnings shows it). */
  sample: string | null
  /** SCOUT landed on a page that is not the video list: the page offers a box for its address. */
  wrongPage: boolean
  /** What MVP holds after the run. */
  stored: { count: number; pending: number }
}

async function storedNow(): Promise<{ count: number; pending: number }> {
  try {
    const d = await fetch('/api/amazon-videos', { signal: AbortSignal.timeout(20_000) }).then((x) => x.json())
    return { count: d?.count || 0, pending: d?.pendingProducts || 0 }
  } catch { return { count: 0, pending: 0 } }
}

const n = (x: number) => x.toLocaleString()

/**
 * Read the creator's whole Amazon video library into amazon_videos. SCOUT runs
 * it as a job and this watches it: a library of thousands takes minutes, and
 * Chrome reclaims SCOUT's worker mid-crawl, so an interruption restarts from
 * its own checkpoint (only while it moves) instead of asking for clicks.
 */
export async function loadAmazonVideoLibrary(o: { hubUrl?: string; onStatus: (s: string) => void }): Promise<VideoLoadReport> {
  const say = o.onStatus
  const out = (text: string, tone: VideoLoadReport['tone'], toast: VideoLoadReport['toast'], stored: VideoLoadReport['stored'], extra: Partial<VideoLoadReport> = {}): VideoLoadReport =>
    ({ text, tone, toast, sample: null, wrongPage: false, stored, ...extra })
  let have = 0
  try { have = (await fetch('/api/amazon-videos', { signal: AbortSignal.timeout(20_000) }).then((x) => x.json()))?.count || 0 } catch { /* start from zero */ }
  // A library stored without Amazon's metrics has no lengths and no product
  // counts, and resuming from its count would read nothing and change nothing:
  // start again from the top so the rows are rewritten with them.
  try {
    const ins = await fetch('/api/amazon-videos/insights', { signal: AbortSignal.timeout(20_000) }).then((x) => x.json())
    const known = ins?.deadWeight?.durationKnown ?? 0
    if (have > 0 && known === 0) {
      have = 0
      say('Re-reading your library from the start, so Amazon sends the video lengths and product counts it withholds unless asked.')
    }
  } catch { /* resume as normal */ }

  let status: VideoScanStatus | null = null
  let from = have
  for (let attempt = 0; attempt < 6; attempt++) {
    const started = await startCreatorHubVideosScan(o.hubUrl?.trim() || undefined, from)
    if (!started.ok) {
      const human =
        started.error === 'not-installed' ? 'Install SCOUT and sign in to Amazon in this Chrome to load your videos.'
        : started.error === 'needs-update' ? 'Your SCOUT is too old to load your Amazon videos. Update SCOUT, then try again.'
        : 'Could not start reading your Amazon videos.'
      return out(human, 'bad', { kind: 'error', text: human }, { count: have, pending: 0 })
    }
    say(from ? `Resuming from ${n(from)} videos.` : 'Opening your Amazon video list.')
    status = null
    for (let tick = 0; tick < 900; tick++) {
      await new Promise((r) => setTimeout(r, 2000))
      status = await getVideoScanStatus()
      if (!status) continue
      if (status.done || status.interrupted) break
      const read = status.offset || from
      say(`Reading your Amazon video library: ${n(read)}${status.total ? ` of ${n(status.total)}` : ''} so far${status.variant ? ` (${status.variant})` : ''}.`)
    }
    if (!status?.interrupted) break
    // Only worth restarting if it moved; one stuck in place would loop forever.
    if (status.offset <= from) break
    from = status.offset
    say(`Chrome paused SCOUT at ${n(from)} videos. Picking up from there.`)
  }

  const stored = await storedNow()
  const sample = status?.sample || null
  if (!status) return out('SCOUT stopped answering, so there is nothing to report. Reload the page and try again.', 'bad', { kind: 'error', text: 'SCOUT stopped answering.' }, stored)
  // Still going when the watch ran out: never fall through to "stored".
  if (!status.done && !status.interrupted) {
    return out(`Still reading, at ${n(status.offset)} videos, and it has taken longer than expected. ${n(stored.count)} are stored so far and are kept. Leave this page open, or run it again later to carry on.`, 'warn', { kind: 'info', text: `${n(stored.count)} videos stored so far, still reading.` }, stored, { sample })
  }
  // A reclaimed worker is not a failed read: everything reached is saved.
  if (status.interrupted) {
    return out(`Chrome stopped SCOUT part way through, at ${n(status.offset)} videos. ${n(stored.count)} are stored and kept. Run it again to carry on from there.`, 'warn', { kind: 'info', text: `${n(stored.count)} videos stored. Run it again to continue.` }, stored, { sample })
  }
  if (status.error) {
    if (status.error === 'wrong-page') {
      // Better to read nothing than the wrong page (an early version filed a shopping cart as the library).
      return out(`SCOUT opened ${status.landedOn || 'that page'} and it is not your video list${status.pageTitle ? ` (it says "${status.pageTitle}")` : ''}, so nothing was saved. Open your video list in Chrome, copy the address from the address bar, paste it in the box and run this again.${status.probe ? ` What was on the page: ${status.probe}` : ''}`, 'bad', { kind: 'error', text: 'That page is not your video list, so nothing was saved.' }, stored, { sample, wrongPage: true })
    }
    // Never a raw error code on screen.
    const human =
      status.error === 'signed-out' ? 'Amazon signed SCOUT out. Sign in to Amazon in this browser and try again.'
      : status.error === 'no-videos' ? 'That page loaded but SCOUT could not find any videos on it, so nothing was saved.'
      : status.error === 'list-api-empty' ? 'Amazon served your video list but SCOUT could not read it, so nothing was saved rather than saving something wrong.'
      : status.error === 'no-result' ? 'That page did not respond in a way SCOUT could read, so nothing was saved.'
      : 'Could not finish reading your Amazon videos.'
    return out(status.probe ? `${human} What was on the page: ${status.probe}` : human, 'bad', { kind: 'error', text: human }, stored, { sample })
  }
  if (status.partial) {
    return out(`Read ${n(status.saved)} videos across ${n(status.pages)} pages, then stopped: ${status.stopped || 'no reason given'}. ${n(stored.count)} are stored. Run it again to carry on.${status.scoutVersion ? ` SCOUT ${status.scoutVersion}.` : ''}`, 'warn', { kind: 'info', text: `${n(stored.count)} videos stored. The crawl stopped early.` }, stored, { sample })
  }
  return out(
    `${n(stored.count)} videos stored${status.saved ? `, ${n(status.saved)} read this run` : ' (nothing new to add)'}` +
    `${stored.pending ? `. ${n(stored.pending)} still need their products read.` : '.'}` +
    `${status.variant ? ` Amazon answered with ${status.variant}.` : ''}` +
    `${status.scoutVersion ? ` SCOUT ${status.scoutVersion}.` : ''}`,
    'good', { kind: 'success', text: `${n(stored.count)} Amazon videos stored.` }, stored, { sample })
}

/**
 * Read which products each stored video features. MVP's server reads no
 * Amazon page, so once the server says so, SCOUT reads the video pages from
 * the creator's own connection, with no tab.
 */
export async function loadAmazonVideoProducts(onStatus: (s: string) => void): Promise<VideoLoadReport> {
  const out = (text: string, tone: VideoLoadReport['tone'], toast: VideoLoadReport['toast'], stored: VideoLoadReport['stored']): VideoLoadReport =>
    ({ text, tone, toast, sample: null, wrongPage: false, stored })
  onStatus('Checking which of your videos still need their products read.')
  const first = await readAllVideoProducts((p) => {
    const total = p.total ?? 0
    onStatus(`Reading products: ${n(Math.max(0, total - (p.remaining ?? total)))} of ${n(total)} videos done. ${n(p.withProducts)} matched to a product this run.`)
  }, () => false)
  const p = first.p
  const tally = `${n(p.withProducts)} videos matched to their products this run${p.noProducts ? `, ${n(p.noProducts)} name no product on Amazon` : ''}${p.notFound ? `, ${n(p.notFound)} have no page on Amazon any more` : ''}${p.errors ? `, ${n(p.errors)} did not answer and are tried again later` : ''}.`
  if (first.kind === 'done') return out(`Every video is matched. ${tally}`, 'good', { kind: 'success', text: 'Every video now has its products.' }, await storedNow())
  if (first.kind === 'no-library') return out('Load your Amazon videos first, then read their products.', 'warn', null, await storedNow())
  if (first.kind === 'stuck') return out(`The read stopped: ${first.error}. ${tally} What was read is kept; press again to carry on.`, 'bad', { kind: 'error', text: 'The product read stopped early.' }, await storedNow())
  if (!(first.kind === 'blocked' || first.kind === 'scout-only')) return out(`The read stopped. ${tally} What was read is kept; press again to carry on.`, 'warn', null, await storedNow())
  // SCOUT reads the pages from this computer's connection.
  const via = await readVideoProductsViaScout((q) => {
    const total = q.total ?? 0
    onStatus(`SCOUT is reading your video pages from your connection, in the background with no tabs (MVP's server does not read Amazon pages): ${n(Math.max(0, total - (q.remaining ?? total)))} of ${n(total)} done, ${n(q.withProducts)} matched.`)
  }, () => false, p)
  const stored = await storedNow()
  if (via.kind === 'done') return out(`Every video is matched. ${n(via.p.withProducts)} videos matched this run.`, 'good', { kind: 'success', text: 'Every video now has its products.' }, stored)
  if (via.kind === 'old-scout') return out(`SCOUT reads your video pages (MVP's server does not read Amazon pages). Update SCOUT to 1.21.20 or later and it finishes the read in the background. ${tally}`, 'warn', null, stored)
  if (via.kind === 'no-scout') return out(`SCOUT reads your video pages (MVP's server does not read Amazon pages), and SCOUT is not installed. Install SCOUT to match your videos to their products. ${tally}`, 'bad', null, stored)
  return out(`The read stopped${via.kind === 'blocked' ? ': Amazon is pausing reads from your connection' : via.kind === 'stopped' ? '' : `: ${'error' in via && via.error ? via.error : 'no reason given'}`}. What was read is kept; press again later to carry on.`, 'warn', null, stored)
}
