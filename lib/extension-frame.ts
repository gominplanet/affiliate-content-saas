/**
 * Client-side bridge to the MVP Affiliate Co-Pilot Helper extension.
 *
 * The extension (an extended build of CC-Scout) can open the user's YouTube
 * video, grab a real frame off the player, and hand it back as a data URL —
 * the "videoStill" the thumbnail generator grounds on (the creator + product
 * exactly as they appear in the video). All best-effort: every function
 * resolves to a falsy/empty value when the extension isn't installed, so the
 * Co-Pilot flow silently falls back to the maxres frame.
 *
 * Only runs in the browser. The extension ID must match the published listing
 * (set NEXT_PUBLIC_SCOUT_EXTENSION_ID; for unpacked dev, set it to the id from
 * chrome://extensions).
 */

import { rankScoutCopies, type ScoutCopy } from '@/lib/scout-copies'
import { isMvpApp, sendToNative } from '@/lib/mvp-app'
import { trybeTabError, TRYBE_NOT_OPEN, trybeDropped, trybeDroppedWords, TRYBE_DROP_WAITS_MS, type TrybeTabState } from '@/lib/trybe-tab'
import { scoutAtLeast, SCOUT_LATEST_VERSION, SCOUT_FB_GROUP_MIN_VERSION, SCOUT_FB_GROUP_MEDIA_MIN_VERSION, SCOUT_FB_GROUP_WATCH_MIN_VERSION, SCOUT_FB_ACCESS_MIN_VERSION, SCOUT_FB_GROUP_CLIP_MIN_VERSION, SCOUT_TRYBE_MIN_VERSION, SCOUT_TRYBE_TAB_OPEN_MIN_VERSION, SCOUT_HASHTAG_TRENDS_MIN_VERSION, SCOUT_FB_REEL_JOB_MIN_VERSION, SCOUT_FB_GROUP_SEARCH_MIN_VERSION, SCOUT_TIKTOK_LIBRARY_MIN_VERSION, SCOUT_TIKTOK_DOWNLOAD_MIN_VERSION, SCOUT_TIKTOK_DL_PROGRESS_MIN_VERSION, SCOUT_TIKTOK_VISIBLE_MIN_VERSION, SCOUT_AD_WATCH_MIN_VERSION, SCOUT_AD_PICTURES_MIN_VERSION, SCOUT_WINDOW_MIN_VERSION } from '@/lib/scout-version'
import type { ScoutWindowResult } from '@/lib/scout-window'

export const SCOUT_EXTENSION_ID = process.env.NEXT_PUBLIC_SCOUT_EXTENSION_ID || ''

/** The published Chrome Web Store extension ID (assigned by Google). SCOUT is
 *  migrating from load-unpacked (the per-env NEXT_PUBLIC_SCOUT_EXTENSION_ID,
 *  which is the baked-key id `inpklaogoifhgaimbnlgmijnnjkopnlc`) to the Web
 *  Store, which mints its OWN id. We message BOTH so there's no flag-day: the
 *  unpacked id keeps existing installs working, and this store id starts
 *  working the moment Google approves — no env change required. Once everyone's
 *  on the store build, the env id can be dropped. See extension/CHROME-WEB-STORE.md. */
export const SCOUT_STORE_EXTENSION_ID = 'blpmlneliggaekangckpgknphpacapkg'

/** The load-unpacked (sideloaded) build's id — the baked-key build. Kept as a
 *  reachable fallback so a user can TEST a newer sideloaded SCOUT (e.g. a build
 *  that's newer than the Web Store copy, before Google approves it): with the
 *  store build disabled, feature messages fall through to this id. Also revives
 *  any pre-store unpacked installs that never had NEXT_PUBLIC_SCOUT_EXTENSION_ID
 *  set. Declared here (before SCOUT_EXTENSION_IDS) and re-exported below. */
export const KNOWN_SIDELOAD_EXTENSION_ID = 'inpklaogoifhgaimbnlgmijnnjkopnlc'

/** Every id MVP will try, in order: env (explicit override) first, then the
 *  Web Store build (canonical, auto-updating), then the sideload build as a
 *  fallback. sendToExtension returns the FIRST id that answers — so the store
 *  build wins for normal users, and a sideloaded test build is only reached when
 *  the store one isn't installed/enabled. Deduped, no empties. */
const SCOUT_EXTENSION_IDS = Array.from(
  new Set([SCOUT_EXTENSION_ID, SCOUT_STORE_EXTENSION_ID, KNOWN_SIDELOAD_EXTENSION_ID].filter(Boolean)),
)

// ── Auto-discovered SCOUT id ────────────────────────────────────────────────
// SCOUT's bridge content script (mvp-bridge.js, v1.11.53+) runs on this page and
// postMessages its own chrome.runtime.id. We capture it so the app can reach
// WHATEVER build is installed — Web Store, keyed sideload, or an unpacked dev
// build with a RANDOM id the app couldn't know in advance. This kills the
// "SCOUT is installed but the app says not-installed" id-mismatch class.
//
// Safety: additive only (the hardcoded ids are always kept) + strict id-shape
// validation, so a page script can't spoof us into dropping a real id — at worst
// it makes us also try a dead id, which just no-ops.
//
// EVERY COPY, NOT THE LAST TO SPEAK (lib/scout-copies). With two copies
// installed, keeping only the last one to announce sent each visit's checks
// and sends to a different copy. All are kept with their versions; the newest
// answers.
const discoveredScouts = new Map<string, string | null>()
const SCOUT_ID_RE = /^[a-p]{32}$/ // Chrome extension ids are 32 chars, a–p
if (typeof window !== 'undefined') {
  window.addEventListener('message', (ev: MessageEvent) => {
    if (ev.source !== window) return
    const d = ev.data
    if (d && d.source === 'MVP_SCOUT' && d.type === 'SCOUT_HELLO' && typeof d.extensionId === 'string' && SCOUT_ID_RE.test(d.extensionId)) {
      const v = typeof d.version === 'string' && /^\d{1,3}(\.\d{1,4}){1,3}$/.test(d.version) ? d.version : null
      discoveredScouts.set(d.extensionId, v ?? discoveredScouts.get(d.extensionId) ?? null)
    }
  })
  // Prompt an announcement in case the bridge shouted before this listener
  // attached (it also announces proactively for a few seconds after load).
  try { window.postMessage({ source: 'MVP_APP', type: 'SCOUT_WHO' }, window.location.origin) } catch { /* ignore */ }
}

/** Ids to try: the copies that announced themselves, newest first (the Web
 *  Store copy between equals), then the hardcoded env/store/sideload ids.
 *  Deduped. */
function effectiveScoutIds(): string[] {
  const found = rankScoutCopies(scoutCopiesFound(), SCOUT_STORE_EXTENSION_ID).map((c) => c.id)
  return Array.from(new Set([...found, ...SCOUT_EXTENSION_IDS]))
}

/** Every SCOUT copy that announced itself on this page, with its version. */
export function scoutCopiesFound(): ScoutCopy[] {
  return Array.from(discoveredScouts, ([id, version]) => ({ id, version }))
}

/** Ask every copy to announce itself, give them a moment, then keep only the
 *  ones that still answer: a copy removed since it spoke is dropped, so "I
 *  removed it" is believed only once it is true. */
export async function findScoutCopies(waitMs = 700): Promise<ScoutCopy[]> {
  if (typeof window === 'undefined') return []
  try { window.postMessage({ source: 'MVP_APP', type: 'SCOUT_WHO' }, window.location.origin) } catch { /* ignore */ }
  await new Promise((r) => setTimeout(r, waitMs))
  const all = scoutCopiesFound()
  if (all.length < 2) return all
  const live = await Promise.all(all.map(async (c) => {
    const r = await sendToOneId<{ ok?: boolean; version?: string }>(c.id, { type: 'MVP_PING' }, 1500)
    if (!r.reached) { discoveredScouts.delete(c.id); return null }
    const version = typeof r.value?.version === 'string' ? r.value.version : c.version
    discoveredScouts.set(c.id, version)
    return { id: c.id, version }
  }))
  return live.filter((c): c is ScoutCopy => !!c)
}

// chrome.runtime is injected into mvpaffiliate.io pages only when the
// extension declares us in externally_connectable. Narrow, any-cast access.
function chromeRuntime(): { sendMessage?: (id: string, msg: unknown, cb: (resp: unknown) => void) => void } | null {
  if (typeof window === 'undefined') return null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const c = (window as any).chrome
  return c && c.runtime ? c.runtime : null
}

// Send to ONE extension id. `reached` is false when that id isn't installed /
// not connectable (chrome sets lastError almost immediately), so the caller can
// fall through to the next id; `reached` true means it answered (value may
// still be null). Reading lastError also "checks" it, suppressing Chrome's
// noisy "Unchecked runtime.lastError" console warning for the not-installed id.
function sendToOneId<T>(id: string, message: unknown, timeoutMs: number): Promise<{ reached: boolean; value: T | null }> {
  return new Promise((resolve) => {
    const rt = chromeRuntime()
    if (!rt?.sendMessage) { resolve({ reached: false, value: null }); return }
    let settled = false
    const done = (reached: boolean, value: T | null) => { if (!settled) { settled = true; resolve({ reached, value }) } }
    // A TIMEOUT IS AN ANSWER: the extension took the message and did not
    // reply in time. Treating it as "not installed" sent the same job to the
    // next SCOUT id, and with two builds installed it ran twice. A missing
    // extension fails fast through lastError below, not through this.
    const timer = setTimeout(() => done(true, null), timeoutMs)
    try {
      rt.sendMessage(id, message, (resp: unknown) => {
        clearTimeout(timer)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const err = (window as any).chrome?.runtime?.lastError
        if (err) { done(false, null); return } // not installed / not connectable → try next id
        done(true, (resp as T) ?? null)
      })
    } catch {
      clearTimeout(timer)
      done(false, null)
    }
  })
}

// Try each known id in turn; return the first one that actually answers. A
// not-installed id fails fast (lastError), so the fall-through is cheap.
function sendToExtension<T>(message: unknown, timeoutMs: number): Promise<T | null> {
  // Inside MVP Creator Studio (the iPhone app), the app is SCOUT (lib/mvp-app).
  // It answers for the SCOUT this MVP ships, and refuses what it cannot do.
  if (isMvpApp()) {
    if ((message as { type?: string } | null)?.type === 'MVP_PING') return Promise.resolve({ ok: true, version: SCOUT_LATEST_VERSION, app: true } as unknown as T)
    return sendToNative<T>(message, timeoutMs)
  }
  return (async () => {
    const ids = effectiveScoutIds()
    if (!chromeRuntime()?.sendMessage || ids.length === 0) return null
    for (const id of ids) {
      const { reached, value } = await sendToOneId<T>(id, message, timeoutMs)
      if (reached) return value
    }
    return null
  })()
}

export interface StorefrontDeliverResult { ok: boolean; results?: Array<{ targetId: string; ok: boolean; duplicate?: boolean; mediaAci?: string | null; error?: string | null
  /** The products really tagged on the Amazon video (SCOUT 1.55.0 and later;
   *  missing from an older SCOUT, which tags the first one only). */
  tagged?: string[]
  /** Extra products Amazon would not take on this store, and why. */
  notTagged?: Array<{ asin: string; reason: string }>
}>; error?: string }

/**
 * Ask SCOUT to upload each localized/dubbed video to its Amazon storefront via
 * the creator's logged-in Creator Hub. Best-effort: resolves, never throws.
 * Uploads run in background tabs entirely inside the user's Amazon session.
 */
export async function requestStorefrontDelivery(
  // moreAsins: up to two more products to tag on the same video (lib/launch-products).
  items: Array<{ targetId: string; domain: string; title: string; asin: string | null; moreAsins?: string[]; videoUrl: string; thumbnailUrl?: string | null }>,
): Promise<StorefrontDeliverResult> {
  // Large videos upload slowly (download from storage → PUT to S3, per market,
  // sequentially), so give the whole delivery a generous ceiling.
  // Three hours. SCOUT uploads two storefronts at a time and each listing can
  // take minutes; thirty minutes was shorter than a full batch, and the page
  // then gave up and recorded nothing while SCOUT was still uploading.
  const res = await sendToExtension<StorefrontDeliverResult>({ type: 'MVP_STOREFRONT_DELIVER', items }, 10_800_000)
  return res || { ok: false, error: 'SCOUT is not reachable. Is the extension installed, and are you signed into Amazon?' }
}

/** Per-marketplace sign-in / enrollment status ahead of an upload.
 *  - ready:          signed in AND the Creator Hub session token resolved
 *  - not_signed_in:  the marketplace redirected to sign-in
 *  - not_enrolled:   signed in, but no Creator/Influencer session (no slateToken)
 *  - unknown:        couldn't determine (tab failed to open, etc.) */
export type StorefrontMarketStatus = 'ready' | 'not_signed_in' | 'not_enrolled' | 'unknown'
export interface StorefrontPreflightResult {
  ok: boolean
  results?: Array<{ domain: string; status: StorefrontMarketStatus }>
  error?: string
}

/**
 * Pre-flight the storefront upload: for each marketplace domain, check whether
 * the creator is signed in and enrolled BEFORE any upload runs, so the app can
 * show a per-market checklist instead of failing silently in a background tab.
 * Best-effort: resolves, never throws.
 */
export async function requestStorefrontPreflight(domains: string[]): Promise<StorefrontPreflightResult> {
  const clean = Array.from(new Set((domains || []).map(d => String(d || '').trim()).filter(Boolean)))
  if (clean.length === 0) return { ok: true, results: [] }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const res = await sendToExtension<StorefrontPreflightResult>({ type: 'MVP_STOREFRONT_PREFLIGHT', domains: clean }, 180_000)
  return res || { ok: false, error: 'timeout' }
}

/** Progress of an Amazon earnings sync. `diag.assoc` carries the raw Associates
 *  response we have not mapped yet, so its shape can be read from a real run. */
export interface EarningsSyncStatus {
  running: boolean
  done?: boolean
  error?: string | null
  months?: number
  monthsDone?: number
  /** Months that actually returned data, as against months attempted. When
   *  Amazon's reporting is down these diverge, and the gap is the whole story. */
  monthsRead?: number
  savedPeriods?: number
  savedProducts?: number
  diag?: {
    stores?: string[]
    errors?: string[]
    assoc?: { url: string; status: number; body: string }
    /** The first per-ASIN record Amazon returned, plus which of its keys SCOUT read
     *  each figure from. Kept visible so the mapping can be checked against
     *  Amazon's own screen rather than assumed correct. */
    sample?: string
    mapping?: Record<string, string | null> | null
    /** Which reporting endpoints the page called itself, and which of them SCOUT
     *  replayed for the per-product rows. Endpoint paths are learned from the page
     *  rather than guessed, so seeing them is how we know the sync is talking to
     *  something real. */
    reportCalls?: string[]
    recipe?: string
    /** The page's own captured request body, so the fields steering the report
     *  are visible rather than inferred. */
    recipeBody?: string
    /** Products read per month, and the field the report paginates by. A month
     *  well below its neighbours is a truncated read, not a quiet month. */
    productCounts?: Record<string, number>
    productPaging?: string
    /** Product rows MVP could not file, and why. From 2026-09-09 Amazon groups
     *  low-activity products under "Others", which carries no ASIN, so this is
     *  the number that says how much of the breakdown is being lost. */
    skipped?: number
    skippedReasons?: string[]
  } | null
}

/**
 * Ask SCOUT to read the creator's Amazon earnings by replaying the calls the
 * reporting pages make in their own logged-in session. Covers Creator
 * Connections and EPC, onsite and offsite, one month at a time. Best-effort.
 */
export async function requestEarningsSync(from?: string, to?: string, stores?: string[]): Promise<{ ok: boolean; started?: boolean; already?: boolean; error?: string }> {
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const res = await sendToExtension<{ ok?: boolean; started?: boolean; already?: boolean }>({ type: 'MVP_EARNINGS_SYNC', from, to, stores }, 15_000)
  return res ? { ok: !!res.ok, started: res.started, already: res.already } : { ok: false, error: 'timeout' }
}

/** Poll the running sync. Resolves to null when SCOUT can't be reached. */
export async function requestEarningsStatus(): Promise<EarningsSyncStatus | null> {
  const res = await sendToExtension<{ ok?: boolean; status?: EarningsSyncStatus }>({ type: 'MVP_EARNINGS_STATUS' }, 8_000)
  return (res && res.status) || null
}

/** Where one marketplace has got to in a storefront run. `pct` is real byte
 *  progress during a transfer and null for the steps that aren't measurable. */
export interface StorefrontProgress {
  [domain: string]: {
    step?: string; pct?: number | null; at?: number
    /** SCOUT 1.46.1 and later: videos finished in this store, how many it
     *  was given, which one it is on, and that one's title. */
    done?: number; total?: number; current?: number; title?: string
  }
}

/**
 * Poll what each marketplace is doing right now. A storefront run moves hundreds
 * of megabytes per region and takes minutes, so the UI needs something truer than
 * a spinner. Best-effort: an empty object simply means no bars this tick.
 */
export async function requestStorefrontProgress(): Promise<StorefrontProgress> {
  const res = await sendToExtension<{ ok?: boolean; progress?: StorefrontProgress }>({ type: 'MVP_STOREFRONT_STATUS' }, 6_000)
  return (res && res.progress) || {}
}

/** One captured create-API call made by Amazon's OWN Creator Hub. */
export interface StorefrontDebugEntry {
  url: string; method: string; status: number
  request: string | null; response: string; ts: number; host?: string
}

/**
 * DIAGNOSTIC: what Amazon's own Creator Hub sent on its create-API calls (captured
 * when the creator publishes manually). When Amazon rejects OUR publish with a
 * validation error, this is the ground truth to diff against. Best-effort.
 */
export async function requestStorefrontDebug(): Promise<StorefrontDebugEntry[]> {
  const res = await sendToExtension<{ ok?: boolean; log?: StorefrontDebugEntry[] }>({ type: 'MVP_STOREFRONT_DEBUG' }, 10_000)
  return res && Array.isArray(res.log) ? res.log : []
}

/**
 * Open ONE marketplace's Creator Hub in a FOREGROUND tab so the creator can sign
 * in (or finish enrollment), then come back and retry. Best-effort.
 */
export async function requestStorefrontLogin(domain: string): Promise<{ ok: boolean; error?: string }> {
  const d = String(domain || '').trim()
  if (!d) return { ok: false, error: 'no-domain' }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const res = await sendToExtension<{ ok?: boolean; error?: string }>({ type: 'MVP_STOREFRONT_LOGIN', domain: d }, 15_000)
  return res ? { ok: !!res.ok, error: res.error } : { ok: false, error: 'timeout' }
}

export interface MessageBrandResult { ok: boolean; error?: string; reason?: string; steps?: Record<string, boolean>; diag?: Record<string, unknown>; groups?: number; leftOpen?: boolean }

/**
 * Compose-and-send from the MVP modal: the user reviewed the exact message and
 * clicked Send, so SCOUT opens the campaign in a BACKGROUND tab, fills the
 * Message Brand box and SUBMITS it — entirely inside the user's Amazon session,
 * no visible tab. Only sends when the full text is verified in the box.
 * Best-effort: resolves, never throws.
 */
export async function requestSendBrand(detailsUrl: string, message: string): Promise<MessageBrandResult> {
  if (!detailsUrl) return { ok: false, error: 'no-url' }
  if (!message.trim()) return { ok: false, error: 'no-message' }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; error?: string; reason?: string; steps?: Record<string, boolean>; diag?: Record<string, unknown>; groups?: number }>(
    { type: 'MVP_SEND_BRAND', detailsUrl, message },
    // Headroom: N messages sent one-by-one, each may pause on Amazon's "sharing
    // personal information" confirm (address messages) + a possible store-id
    // switch up front. 120s was too tight and surfaced as a false "timeout".
    180000,
  )
  if (!resp) return { ok: false, error: 'timeout' }
  return { ok: !!resp.ok, error: resp.error, reason: resp.reason, steps: resp.steps, diag: resp.diag, groups: resp.groups }
}

/**
 * ONE-tab "accept-if-needed, then send" for Send on Creator Connections. SCOUT
 * opens the campaign in a single background tab, accepts it when it's an
 * un-accepted opportunity (Amazon only opens the brand chat after acceptance),
 * then sends the message on the SAME tab — no cross-tab teardown race (which was
 * the "Frame with ID 0 was removed" failure). Best-effort: resolves, never throws.
 */
/**
 * DIRECT send by catalog campaign id(s) — skips SCOUT's grid search entirely.
 * The app resolves the product's ASIN to campaign_id(s) in the shared catalog
 * and hands them here; SCOUT deep-links straight to the campaign and runs the
 * same accept-if-needed + send, verifying the ASIN on the page first. This is
 * the reliable path (no grid scroll, no wrong-brand, no find timeout).
 */
export async function requestSendByCampaign(campaignIds: string[], message: string, asin?: string | null, fallbackCampaignIds?: string[]): Promise<MessageBrandResult & { detailsUrl?: string | null }> {
  const ids = [...new Set((campaignIds || []).filter(Boolean))]
  const fbids = [...new Set((fallbackCampaignIds || []).filter(Boolean))]
  if (!ids.length && !fbids.length) return { ok: false, error: 'no-campaign' }
  if (!message.trim()) return { ok: false, error: 'no-message' }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; error?: string; reason?: string; groups?: number; detailsUrl?: string | null; leftOpen?: boolean }>(
    { type: 'MVP_CC_SEND_BY_CAMPAIGN', campaignIds: ids, fallbackCampaignIds: fbids, message, asin: (asin || '').toUpperCase() || undefined },
    185000,
  )
  if (!resp) return { ok: false, error: 'timeout' }
  return { ok: !!resp.ok, error: resp.error, reason: resp.reason, groups: resp.groups, detailsUrl: resp.detailsUrl, leftOpen: resp.leftOpen }
}

/**
 * FULLY BACKGROUND send by ASIN — the catalog-free path. SCOUT resolves the ASIN
 * to the creator's accepted campaign through Amazon's own API (collaboration/
 * search), looks up the brand chat token (chat/search) and posts the recap
 * (chat/message/send), all in a hidden tab in the user's session. campaignIds are
 * optional hints from our catalog. Needs SCOUT to have learned the send API from a
 * prior real send. Best-effort: resolves, never throws.
 */
export async function requestSendByAsin(asin: string, message: string, campaignIds?: string[]): Promise<MessageBrandResult & { campaignId?: string; brand?: string | null }> {
  const a = (asin || '').toUpperCase()
  if (!/^[A-Z0-9]{10}$/.test(a)) return { ok: false, error: 'no-asin' }
  if (!message.trim()) return { ok: false, error: 'no-message' }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; error?: string; reason?: string; groups?: number; campaignId?: string; brand?: string | null }>(
    { type: 'MVP_CC_SEND_BY_ASIN', asin: a, message, campaignIds: [...new Set((campaignIds || []).filter(Boolean))] },
    125000,
  )
  if (!resp) return { ok: false, error: 'timeout' }
  return { ok: !!resp.ok, error: resp.error, reason: resp.reason, groups: resp.groups, campaignId: resp.campaignId, brand: resp.brand }
}

/** RECONNECT WITH BRANDS (SCOUT 1.67.0, lib/reconnect): every brand in the creator's Creator Connections
 *  Messages, from Amazon's own list behind that page, with Amazon's brand id. */
export interface CcBrand { gcorId: string; brand: string }
export async function requestCcBrands(): Promise<{ ok: boolean; brands?: CcBrand[]; seen?: number; error?: string }> {
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; brands?: CcBrand[]; seen?: number; error?: string }>({ type: 'MVP_CC_BRANDS' }, 42000)
  if (!resp) return { ok: false, error: 'timeout' }
  return { ok: !!resp.ok, brands: resp.brands, seen: resp.seen, error: resp.error }
}
/** One message to a brand by Amazon's brand id (SCOUT 1.67.0): SCOUT finds one of the creator's campaigns
 *  with it through Amazon's brand filter, then sends exactly as requestSendByAsin does. */
export async function requestSendByBrand(gcorId: string, message: string): Promise<MessageBrandResult & { campaignId?: string; brand?: string | null }> {
  const g = String(gcorId || '').trim()
  if (!/^[0-9]{1,12}$/.test(g)) return { ok: false, error: 'no-brand-id' }
  if (!message.trim()) return { ok: false, error: 'no-message' }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; error?: string; reason?: string; groups?: number; campaignId?: string; brand?: string | null }>({ type: 'MVP_CC_SEND_BY_BRAND', gcorId: g, message }, 125000)
  if (!resp) return { ok: false, error: 'timeout' }
  return { ok: !!resp.ok, error: resp.error, reason: resp.reason, groups: resp.groups, campaignId: resp.campaignId, brand: resp.brand }
}

/** SCOUT 1.68.0: hand a Reconnect run to SCOUT (on, with the run's key) so it sends with the page closed,
 *  or take it back (off). */
export async function requestReconnectAuto(on: boolean, key?: string, runId?: string): Promise<{ ok: boolean; on?: boolean; keepAwake?: boolean; error?: string }> {
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; on?: boolean; keepAwake?: boolean; error?: string }>({ type: 'MVP_RECONNECT_AUTO', on, ...(on ? { key, runId } : {}) }, 15000)
  if (!resp) return { ok: false, error: 'timeout' }
  return { ok: !!resp.ok, on: resp.on, keepAwake: resp.keepAwake, error: resp.error }
}
/** Whether SCOUT holds a Reconnect run, and when it wakes next. */
export async function requestReconnectState(): Promise<{ ok: boolean; on?: boolean; runId?: string | null; nextAt?: number | null; error?: string }> {
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; on?: boolean; runId?: string | null; nextAt?: number | null; error?: string }>({ type: 'MVP_RECONNECT_STATE' }, 10000)
  if (!resp) return { ok: false, error: 'timeout' }
  return { ok: !!resp.ok, on: resp.on, runId: resp.runId, nextAt: resp.nextAt }
}

export interface BrandChat { brand: string; lastMsgTs: number; lastReadTs: number; unread: boolean }
export interface BrandChatsResult { ok: boolean; chats?: BrandChat[]; error?: string }

/**
 * Read the creator's Creator Connections brand-chat inbox via SCOUT (a hidden
 * background tab), so MVP can flag brands that replied. `unread` = the brand's
 * last message is newer than the last one the creator read. Best-effort.
 */
/** A chat as SCOUT 1.70.0 reads it for Reconnect: the brand, its last message and, when its channel carries one, the brand id. */
export interface MessagesChat { brand: string; lastMsgTs: number; gcorId?: string }
export interface AllBrandChatsResult { ok: boolean; chats?: MessagesChat[]; pages?: number; more?: boolean; stalled?: boolean; diag?: { tokenAt?: string; sent?: string[] }; error?: string }
/** EVERY CHAT in the creator's Creator Connections Messages (SCOUT 1.70.0): 100 at a time with Amazon's next page
 *  token, for up to about two minutes. `more`: SCOUT stopped (time, or a page Amazon refused) with chats left. */
export async function requestAllBrandChats(): Promise<AllBrandChatsResult> {
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<AllBrandChatsResult>({ type: 'MVP_CC_CHATS_ALL' }, 135000)
  if (!resp) return { ok: false, error: 'timeout' }
  return { ok: !!resp.ok, chats: resp.chats, pages: resp.pages, more: resp.more, stalled: resp.stalled, diag: resp.diag, error: resp.error }
}

export async function requestBrandChats(): Promise<BrandChatsResult> {
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<BrandChatsResult>({ type: 'MVP_CC_CHATS' }, 42000)
  if (!resp) return { ok: false, error: 'timeout' }
  return { ok: !!resp.ok, chats: resp.chats, error: resp.error }
}

export interface CcSendDebug {
  ok: boolean
  hasRecipe?: boolean
  recipe?: Record<string, unknown> | null
  searchRecipe?: Record<string, unknown> | null
  ringCount?: number
  ring?: Array<Record<string, unknown>>
  responses?: Array<Record<string, unknown>>
  creatorId?: string | null
  creatorName?: string | null
  /** Diagnostic of the most recent background send (why it failed: which attempt,
   *  the tab's final url, executeScript result shape, any thrown error). */
  lastSend?: Record<string, unknown> | null
  error?: string
}

/**
 * DIAGNOSTIC — ask SCOUT what its network hook has captured on Creator Connections
 * and whether it has learned a send "recipe". This is how we SEE Amazon's real
 * send request (the endpoint/headers/body) so replay can be tuned to it, instead
 * of debugging blind. Best-effort: resolves, never throws.
 */
export async function requestCcSendDebug(): Promise<CcSendDebug> {
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<CcSendDebug>({ type: 'MVP_CC_DEBUG' }, 8000)
  if (!resp) return { ok: false, error: 'timeout' }
  return resp
}

/** One learned request template (safe to persist — no cookies/headers). */
export interface CcRecipeTemplate { url: string; method: string; bodyTemplate: string }

/** Read SCOUT's currently-learned CC send + search recipe templates (or null),
 *  so the app can back them up to the creator's account. Best-effort. */
export async function getScoutCcRecipe(): Promise<{ send: CcRecipeTemplate | null; search: CcRecipeTemplate | null }> {
  if (!(await isExtensionAvailable())) return { send: null, search: null }
  const resp = await sendToExtension<{ ok?: boolean; send?: CcRecipeTemplate | null; search?: CcRecipeTemplate | null }>({ type: 'MVP_CC_GET_RECIPE' }, 8000)
  return { send: resp?.send ?? null, search: resp?.search ?? null }
}

/** Which jobs SCOUT runs out of sight (SCOUT 1.50.2, lib/scout-quiet). The
 *  answer is what SCOUT now holds, or null when it did not answer. */
export async function setScoutQuietJobs(jobs: Record<string, boolean>): Promise<Record<string, boolean> | null> {
  if (!(await isExtensionAvailable())) return null
  const resp = await sendToExtension<{ ok?: boolean; jobs?: Record<string, boolean> }>({ type: 'MVP_SCOUT_QUIET', jobs }, 8000)
  return resp?.ok && resp.jobs ? resp.jobs : null
}

/** Restore a saved CC recipe INTO SCOUT (only fills in when SCOUT has none, so a
 *  fresh local learn is never clobbered by a stale backup). Best-effort. */
export async function setScoutCcRecipe(recipe: { send: CcRecipeTemplate; search: CcRecipeTemplate }): Promise<{ ok: boolean; applied?: boolean }> {
  if (!(await isExtensionAvailable())) return { ok: false }
  const resp = await sendToExtension<{ ok?: boolean; applied?: boolean }>({ type: 'MVP_CC_SET_RECIPE', ...recipe }, 8000)
  return { ok: !!resp?.ok, applied: !!resp?.applied }
}

export async function requestAcceptAndSendBrand(detailsUrl: string, message: string, asin?: string | null): Promise<MessageBrandResult & { accepted?: boolean; full?: boolean }> {
  if (!detailsUrl) return { ok: false, error: 'no-url' }
  if (!message.trim()) return { ok: false, error: 'no-message' }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  // Pass the ASIN so SCOUT can VERIFY the campaign it opened really sells this
  // product before sending — the last line of defence against a stale cached URL
  // delivering the recap to the wrong brand.
  const resp = await sendToExtension<{ ok?: boolean; error?: string; reason?: string; groups?: number; accepted?: boolean; full?: boolean; said?: string }>(
    { type: 'MVP_CC_ACCEPT_AND_SEND', detailsUrl, message, asin: (asin || '').toUpperCase() || undefined },
    185000,
  )
  if (!resp) return { ok: false, error: 'timeout' }
  // FULL ON AMAZON, from the accept-and-message path too (SCOUT 1.43.0): mark it
  // full for every creator, as plain Accept does. The message may still have
  // gone out (Amazon lets a creator message a brand they have not joined).
  if (resp.full) {
    try {
      const campaignId = new URL(detailsUrl).searchParams.get('campaignId') || ''
      if (campaignId) await fetch('/api/cc/campaign-full', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ campaignId }), signal: AbortSignal.timeout(15000) })
    } catch { /* the result still says it is full */ }
  }
  return { ok: !!resp.ok, error: resp.error, reason: resp.full && !resp.ok ? 'This campaign is full on Amazon, so it could not be joined. MVP has taken it off the list for everyone.' : resp.reason, groups: resp.groups, accepted: resp.accepted, full: !!resp.full }
}

export interface AcceptCampaignResult {
  ok: boolean; accepted?: boolean; already?: boolean; error?: string; reason?: string
  /** Amazon said the campaign is full; MVP has marked it full in the catalogue. */
  full?: boolean
  /** Amazon's own words about it, when SCOUT read them. */
  said?: string
}

/**
 * "Accept on Amazon" from the /epc list: SCOUT opens the campaign's details page
 * in the user's session and clicks its Accept button — background-first, with a
 * brief foreground fallback if the page's React didn't render headless. Accepting
 * is a deliberate choice made in MVP (importing never accepts). Best-effort:
 * resolves, never throws.
 */
/**
 * Which products does this campaign actually cover?
 *
 * The shared catalog's asins column is empty for a large share of campaigns, so
 * MVP recovers a single ASIN from the campaign's name and everything downstream
 * inherits that one product as though it were the whole campaign. Amazon's own
 * campaign page lists them all; SCOUT reads it in a hidden tab.
 */
export async function requestCampaignAsins(detailsUrl: string): Promise<{ ok: boolean; asins: string[]; reason?: string; error?: string }> {
  if (!(await isExtensionAvailable())) return { ok: false, asins: [], error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; asins?: string[]; reason?: string; error?: string }>(
    { type: 'MVP_CC_CAMPAIGN_ASINS', detailsUrl }, 65000,
  )
  if (!resp) return { ok: false, asins: [], error: 'timeout' }
  return { ok: !!resp.ok, asins: Array.isArray(resp.asins) ? resp.asins : [], reason: resp.reason, error: resp.error }
}

export async function requestAcceptCampaign(detailsUrl: string): Promise<AcceptCampaignResult> {
  if (!detailsUrl) return { ok: false, error: 'no-url' }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; accepted?: boolean; already?: boolean; error?: string; reason?: string; full?: boolean; said?: string }>(
    { type: 'MVP_CC_ACCEPT', detailsUrl },
    95000,
  )
  if (!resp) return { ok: false, error: 'timeout' }
  // FULL ON AMAZON: the catalogue still showed spots, so mark it full for every
  // creator (app/api/cc/campaign-full), and say it plainly, wherever the Accept
  // was pressed. Every caller shows `reason` on a failed accept.
  if (resp.full) {
    let marked = false
    try {
      const campaignId = new URL(detailsUrl).searchParams.get('campaignId') || ''
      if (campaignId) {
        const r = await fetch('/api/cc/campaign-full', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ campaignId }), signal: AbortSignal.timeout(15000) })
        marked = !!(await r.json().catch(() => null))?.marked
      }
    } catch { /* the message still says it is full */ }
    return {
      ok: false, full: true, error: 'full', said: resp.said,
      reason: `This campaign is full on Amazon, so it can't be joined right now.${marked ? ' MVP has taken it off the list for everyone.' : ''}`,
    }
  }
  return { ok: !!resp.ok, accepted: resp.accepted, already: resp.already, error: resp.error, reason: resp.reason }
}

/**
 * Ask SCOUT to open a campaign's Amazon page (the user's logged-in session),
 * open its "Message Brand" box and drop in a drafted message — leaving it for
 * the user to review and Send. Human-in-the-loop: SCOUT never clicks Send.
 * Best-effort: resolves, never throws.
 */
export interface MyCcCampaign {
  campaignId: string
  asin: string | null
  brand: string | null
  name: string | null
  asinCount?: number
  image?: string | null
  commissionPct?: number | null
  rating?: number | null
  reviewCount?: number | null
  status?: string | null
}

/**
 * List the creator's accepted/active Creator Connections campaigns straight from
 * Amazon (their real CC dashboard), so MVP can show ALL joined campaigns under
 * "Joined only" — including ones joined directly on Amazon, not just via MVP.
 * Best-effort: resolves, never throws.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function requestMyCcCampaigns(opts?: { keyword?: string; maxPages?: number }): Promise<{ ok: boolean; campaigns: MyCcCampaign[]; total?: number; hasMore?: boolean; error?: string; reason?: string; diag?: any }> {
  if (!(await isExtensionAvailable())) return { ok: false, campaigns: [], error: 'not-installed' }
  const resp = await sendToExtension<{
    ok?: boolean; campaigns?: MyCcCampaign[]; total?: number; hasMore?: boolean; error?: string; reason?: string
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    diag?: any
  }>(
    { type: 'MVP_CC_MY_CAMPAIGNS', keyword: opts?.keyword || '', maxPages: opts?.maxPages },
    95000,
  )
  if (!resp) return { ok: false, campaigns: [], error: 'timeout' }
  return { ok: !!resp.ok, campaigns: Array.isArray(resp.campaigns) ? resp.campaigns : [], total: resp.total, hasMore: resp.hasMore, error: resp.error, reason: resp.reason, diag: resp.diag }
}

/** UPDATE BRAND LIST (SCOUT 1.69.0): one part of the creator's accepted campaigns, from where the last
 *  part stopped (Amazon's cursor, or a page number). nextToken / nextPage say where the next part starts;
 *  both null means Amazon's list ended. Best-effort: resolves, never throws. */
export async function requestCcBrandRead(opts: { startToken?: string | null; startPage?: number | null; maxPages?: number; pageSize?: number }): Promise<{ ok: boolean; campaigns: MyCcCampaign[]; total?: number; hasMore?: boolean; nextToken?: string | null; nextPage?: number | null; error?: string; reason?: string }> {
  if (!(await isExtensionAvailable())) return { ok: false, campaigns: [], error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; campaigns?: MyCcCampaign[]; total?: number; hasMore?: boolean; nextToken?: string | null; nextPage?: number | null; error?: string; reason?: string }>(
    { type: 'MVP_CC_BRAND_READ', startToken: opts.startToken || null, startPage: opts.startPage || 1, maxPages: opts.maxPages ?? 150, pageSize: opts.pageSize ?? 100, pauseMs: 250 },
    340000,
  )
  if (!resp) return { ok: false, campaigns: [], error: 'timeout' }
  return { ok: !!resp.ok, campaigns: Array.isArray(resp.campaigns) ? resp.campaigns : [], total: resp.total, hasMore: resp.hasMore, nextToken: resp.nextToken ?? null, nextPage: resp.nextPage ?? null, error: resp.error, reason: resp.reason }
}

/**
 * LIVE brand search of NEW Creator Connections opportunities in the creator's own
 * grid — the top-up that makes Browse match Amazon's live count. SCOUT opens the
 * opportunity grid and replays its search filtered by the brand keyword, so a
 * brand search reflects what Amazon actually shows right now (not just the shared
 * catalog snapshot). Best-effort: resolves, never throws.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function requestCcBrandSearch(keyword: string, opts?: { maxPages?: number }): Promise<{ ok: boolean; campaigns: MyCcCampaign[]; total?: number; hasMore?: boolean; error?: string; diag?: any }> {
  const kw = (keyword || '').trim()
  if (!kw) return { ok: false, campaigns: [], error: 'no-keyword' }
  if (!(await isExtensionAvailable())) return { ok: false, campaigns: [], error: 'not-installed' }
  const resp = await sendToExtension<{
    ok?: boolean; campaigns?: MyCcCampaign[]; total?: number; hasMore?: boolean; error?: string
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    diag?: any
  }>(
    { type: 'MVP_CC_BRAND_SEARCH', keyword: kw, maxPages: opts?.maxPages },
    95000,
  )
  if (!resp) return { ok: false, campaigns: [], error: 'timeout' }
  return { ok: !!resp.ok, campaigns: Array.isArray(resp.campaigns) ? resp.campaigns : [], total: resp.total, hasMore: resp.hasMore, error: resp.error, diag: resp.diag }
}

/**
 * Amazon's newest Creator Connections campaigns, for the team's daily pull
 * (SCOUT 1.53.0): the opportunity grid with Amazon's own "early access" filter,
 * which holds each campaign's first week. `filterIgnored` is SCOUT saying the
 * same query without the filter gave the same total, so nothing was paged.
 * Best-effort: resolves, never throws.
 */
export async function requestCcNewCampaigns(opts?: { maxPages?: number }): Promise<{ ok: boolean; campaigns: MyCcCampaign[]; total?: number; hasMore?: boolean; filterIgnored?: boolean; error?: string; diag?: Record<string, unknown> }> {
  if (!(await isExtensionAvailable())) return { ok: false, campaigns: [], error: 'not-installed' }
  const resp = await sendToExtension<{
    ok?: boolean; campaigns?: MyCcCampaign[]; total?: number; hasMore?: boolean; filterIgnored?: boolean; error?: string
    diag?: Record<string, unknown>
  }>({ type: 'MVP_CC_NEW_CAMPAIGNS', maxPages: opts?.maxPages }, 6 * 60 * 1000 + 5000)
  if (!resp) return { ok: false, campaigns: [], error: 'timeout' }
  return { ok: !!resp.ok, campaigns: Array.isArray(resp.campaigns) ? resp.campaigns : [], total: resp.total, hasMore: resp.hasMore, filterIgnored: !!resp.filterIgnored, error: resp.error, diag: resp.diag }
}

/** What MVP said it saved, apart from what SCOUT read from Amazon. `savedTotal`
 *  is null when SCOUT is too old to report it, so "not known" never reads as 0. */
export interface EpcSaveCounts { savedTotal: number | null; saveFailed: number; saveError: string | null }
export interface EpcApiLoadProgress extends EpcSaveCounts { loaded: number; total: number | null; pages: number; addedTotal: number }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface EpcApiLoadResult extends EpcSaveCounts { ok: boolean; loaded: number; total: number | null; addedTotal: number; error?: string; sample?: string | null; canceled?: boolean; diag?: any }

// A running EPC API load, as reported by the background job.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
interface EpcJobSnapshot { ok?: boolean; running?: boolean; started?: boolean; already?: boolean; loaded?: number; total?: number | null; done?: boolean; error?: string | null; pages?: number; addedTotal?: number; savedTotal?: number; saveFailed?: number; saveError?: string | null; sample?: string | null; diag?: any }

/** The save counts of a SCOUT job snapshot. */
export function epcSaveCounts(snap: { savedTotal?: unknown; saveFailed?: unknown; saveError?: unknown } | null | undefined): EpcSaveCounts {
  const saved = snap && typeof snap.savedTotal === 'number' && Number.isFinite(snap.savedTotal) ? snap.savedTotal : null
  const failed = snap && typeof snap.saveFailed === 'number' && Number.isFinite(snap.saveFailed) ? snap.saveFailed : 0
  const err = snap && typeof snap.saveError === 'string' && snap.saveError.trim() ? snap.saveError.trim().slice(0, 200) : null
  return { savedTotal: saved, saveFailed: failed, saveError: err }
}

/**
 * Load the creator's ENTIRE EPC / Sponsored-Products opportunity list straight
 * from Amazon's own connect API (the ViralVue approach) instead of DOM-scraping
 * the virtualized grid. The extension opens the spcc grid, learns the page's list
 * query, and paginates it in the background, ingesting each batch into MVP's EPC
 * library live. This is a LONG job (tens of thousands at ~30/page, throttle-paced),
 * so we start it, then poll for the running count and drive `onProgress` until it
 * finishes. `shouldCancel` lets the caller stop it. Best-effort: resolves, never
 * throws.
 */
export async function loadEpcViaApi(
  onProgress?: (p: EpcApiLoadProgress) => void,
  shouldCancel?: () => boolean,
): Promise<EpcApiLoadResult> {
  const none = { savedTotal: null, saveFailed: 0, saveError: null }
  if (!(await isExtensionAvailable())) return { ok: false, loaded: 0, total: null, addedTotal: 0, ...none, error: 'not-installed' }
  const start = await sendToExtension<EpcJobSnapshot>({ type: 'MVP_EPC_LOAD_START' }, 20000)
  if (!start || !start.ok) return { ok: false, loaded: 0, total: null, addedTotal: 0, ...none, error: (start && start.error) || 'start-failed' }

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
  let last: EpcJobSnapshot = start
  // Poll until the job reports done. Each poll re-arms the service worker, so the
  // long paginate keeps running between polls. Generous guard cap (~2h at 2.5s).
  for (let i = 0; i < 3000; i++) {
    if (shouldCancel && shouldCancel()) {
      await sendToExtension<EpcJobSnapshot>({ type: 'MVP_EPC_LOAD_CANCEL' }, 8000)
      // SCOUT saves what it already read before it stops, so wait (briefly)
      // for it to finish: the counts then include that last save.
      for (let w = 0; w < 8; w++) {
        const after = await sendToExtension<EpcJobSnapshot>({ type: 'MVP_EPC_LOAD_POLL' }, 8000)
        if (after) last = after
        if (!after || after.done) break
        await sleep(1500)
      }
      return { ok: true, canceled: true, loaded: Number(last.loaded) || 0, total: last.total ?? null, addedTotal: Number(last.addedTotal) || 0, ...epcSaveCounts(last), sample: last.sample ?? null }
    }
    await sleep(2500)
    const snap = await sendToExtension<EpcJobSnapshot>({ type: 'MVP_EPC_LOAD_POLL' }, 8000)
    if (!snap) continue // transient — keep polling
    last = snap
    if (onProgress) onProgress({ loaded: Number(snap.loaded) || 0, total: snap.total ?? null, pages: Number(snap.pages) || 0, addedTotal: Number(snap.addedTotal) || 0, ...epcSaveCounts(snap) })
    if (snap.done) {
      return { ok: !snap.error, loaded: Number(snap.loaded) || 0, total: snap.total ?? null, addedTotal: Number(snap.addedTotal) || 0, ...epcSaveCounts(snap), error: snap.error || undefined, sample: snap.sample ?? null, diag: snap.diag ?? null }
    }
  }
  return { ok: false, loaded: Number(last.loaded) || 0, total: last.total ?? null, addedTotal: Number(last.addedTotal) || 0, ...epcSaveCounts(last), error: 'poll-timeout', sample: last.sample ?? null, diag: last.diag ?? null }
}

// ── AD WATCH (SCOUT 1.73.0; lib/ad-watch) ─────────────────────────────────
export interface AdWatchProgress { phase: string; read: number; byPage: number; bySearch: number; expected: number | null }
export interface AdWatchBrandResult {
  ok: boolean
  error?: string
  /** The cards SCOUT read, page and search merged (raw: lib/ad-watch cleanCard checks them). */
  cards: unknown[]
  ended: { page: boolean; search: boolean }
  expected: number | null
  pageIds: string[]
  pageName: string | null
  pageWhy: string | null
  /** 1.73.1: where the page came from ('known', 'cards', 'suggestion'), the words searched, and "no-ads" when Meta said so. */
  pageFrom?: string | null
  searched?: string | null
  searchNote?: string | null
  /** 1.74.0: how the pictures went, with their fingerprints (raw: lib/ad-picture checks them). Null when SCOUT compared none. */
  pictures?: Record<string, unknown> | null
  /** The SCOUT that read it, so a page can say when pictures need a newer one. */
  scoutVersion?: string | null
  /** This SCOUT compares pictures (1.74.0 or newer). */
  picturesReady?: boolean
}
interface AdWatchSnap { ok?: boolean; running?: boolean; done?: boolean; error?: string | null; phase?: string; read?: number; byPage?: number; bySearch?: number; expected?: number | null; ended?: { page?: boolean; search?: boolean }; pageIds?: string[]; pageName?: string | null; pageWhy?: string | null; pageFrom?: string | null; searched?: string | null; searchNote?: string | null; cards?: unknown[]; pictures?: Record<string, unknown> | null }

/**
 * Read one brand's Meta ads through SCOUT: its advertiser Page(s), then a
 * search for its name. Long (minutes for a big brand), so it is started, then
 * asked how it is going every 2.5 seconds. Stopping this page's asking stops
 * SCOUT within a minute and a half. Resolves, never throws.
 */
export async function adWatchScanBrand(
  brand: { name: string; pageIds: string[]; findPage: boolean; /** 1.74.0: the member's TRYBE thumbnails at this brand, to compare with its ads' pictures. */ pictures?: Array<{ sid: string; url: string }> },
  onProgress?: (p: AdWatchProgress) => void,
  shouldCancel?: () => boolean,
): Promise<AdWatchBrandResult> {
  const empty = (error: string): AdWatchBrandResult => ({ ok: false, error, cards: [], ended: { page: false, search: false }, expected: null, pageIds: [], pageName: null, pageWhy: null })
  const status = await getScoutStatus()
  if (!status.installed) return empty('SCOUT isn\u2019t installed in this browser.')
  if (!status.version || !scoutAtLeast(status.version, SCOUT_AD_WATCH_MIN_VERSION)) return empty(`Ad Watch needs SCOUT ${SCOUT_AD_WATCH_MIN_VERSION} or newer; this browser has ${status.version || 'an older one'}.`)
  const picturesReady = scoutAtLeast(status.version, SCOUT_AD_PICTURES_MIN_VERSION)
  const start = await sendToExtension<AdWatchSnap>({ type: 'MVP_AD_WATCH_START', brand: picturesReady ? brand : { name: brand.name, pageIds: brand.pageIds, findPage: brand.findPage } }, 20000)
  if (!start || !start.ok) return empty((start && start.error) || 'SCOUT did not start the scan.')
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
  let last: AdWatchSnap = start
  // About 35 minutes at most: two Pages and the search, each with its own limit in SCOUT.
  for (let i = 0; i < 850; i++) {
    if (shouldCancel && shouldCancel()) await sendToExtension<AdWatchSnap>({ type: 'MVP_AD_WATCH_CANCEL' }, 8000)
    await sleep(2500)
    const snap = await sendToExtension<AdWatchSnap>({ type: 'MVP_AD_WATCH_POLL', take: true }, 30000)
    if (!snap) continue
    last = snap
    if (onProgress) onProgress({ phase: String(snap.phase || ''), read: Number(snap.read) || 0, byPage: Number(snap.byPage) || 0, bySearch: Number(snap.bySearch) || 0, expected: snap.expected ?? null })
    if (snap.done) {
      return {
        ok: !snap.error, error: snap.error || undefined, cards: Array.isArray(snap.cards) ? snap.cards : [],
        ended: { page: !!snap.ended?.page, search: !!snap.ended?.search }, expected: snap.expected ?? null,
        pageIds: Array.isArray(snap.pageIds) ? snap.pageIds : [], pageName: snap.pageName ?? null, pageWhy: snap.pageWhy ?? null,
        pageFrom: snap.pageFrom ?? null, searched: snap.searched ?? null, searchNote: snap.searchNote ?? null,
        pictures: snap.pictures && typeof snap.pictures === 'object' ? snap.pictures : null, scoutVersion: status.version, picturesReady,
      }
    }
  }
  return { ...empty('The scan took too long and was stopped.'), cards: Array.isArray(last.cards) ? last.cards : [] }
}

export async function requestMessageBrand(detailsUrl: string, message: string): Promise<MessageBrandResult> {
  if (!detailsUrl) return { ok: false, error: 'no-url' }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; error?: string; reason?: string }>(
    { type: 'MVP_MESSAGE_BRAND', detailsUrl, message },
    60000,
  )
  if (!resp) return { ok: false, error: 'timeout' }
  return { ok: !!resp.ok, error: resp.error, reason: resp.reason }
}

export interface IdeaScanResult {
  ok: boolean; count?: number; upserted?: number; error?: string; partial?: boolean
  /** How many pages the crawl turned, and why it stopped. A library of thousands
   *  that reports a few hundred has stopped early, and the reason is the only way
   *  to tell "that is all of them" from "the grid stalled". */
  pages?: number
  stopped?: string | null
  /** Pager-ish control labels the crawl could see, for when it finds none. */
  pagerSeen?: string[]
  /** Where the scan actually landed, when it refused to harvest. */
  landedOn?: string
  pageTitle?: string | null
  heading?: string | null
  /** A readable description of what was on the page, when nothing was found. */
  probe?: string
  /** The SCOUT build that produced this result. A reported number means
   *  nothing without knowing which code wrote it. */
  scoutVersion?: string | null
  /** Which route produced the answer: the page's list API, or the DOM crawl. */
  source?: string
  /** Endpoints the page called while we crawled. The route to replacing a DOM
   *  crawl with a replayed request. */
  apiCalls?: string[]
}

/**
 * Read a single Amazon idea list in a BACKGROUND SCOUT tab and push its products
 * to MVP, then close the tab. The user never leaves MVP (no foreground tab, no
 * focus steal). Best-effort: resolves with { ok:false, error } when SCOUT isn't
 * installed so the caller can fall back to the old window.open flow.
 */
/**
 * Force a page URL to an absolute https:// URL before it's handed to the
 * extension. A scheme-less value (e.g. "www.amazon.com/shop/name") is resolved by
 * the extension RELATIVE TO ITS OWN chrome-extension:// origin, producing
 * "chrome-extension://<id>/www.amazon.com/shop/name" — which it can't open ("Cannot
 * access contents of url …"). Every scan that takes a URL runs its input through
 * this so a pasted bare host can never break the crawl.
 */
function absoluteUrl(url: string): string {
  const t = (url || '').trim()
  if (!t) return t
  if (/^https?:\/\//i.test(t)) return t
  return `https://${t.replace(/^\/+/, '')}`
}

export async function requestIdeaListScan(url: string): Promise<IdeaScanResult> {
  if (!url) return { ok: false, error: 'no-url' }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<IdeaScanResult>({ type: 'MVP_SCAN_IDEA_LIST', url: absoluteUrl(url) }, 120000)
  if (!resp) return { ok: false, error: 'timeout' }
  return { ok: !!resp.ok, count: resp.count, upserted: resp.upserted, error: resp.error }
}

/**
 * Enumerate the creator's storefront idea lists in a BACKGROUND SCOUT tab and
 * push the metadata to MVP, then close the tab. Same no-foreground contract as
 * requestIdeaListScan.
 */
export async function requestStorefrontScan(url: string): Promise<IdeaScanResult> {
  if (!url) return { ok: false, error: 'no-url' }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<IdeaScanResult>({ type: 'MVP_SCAN_STOREFRONT', url: absoluteUrl(url) }, 120000)
  if (!resp) return { ok: false, error: 'timeout' }
  return { ok: !!resp.ok, count: resp.count, error: resp.error }
}

/**
 * Walk the creator's PUBLIC storefront (idea lists → product tiles) in a
 * BACKGROUND SCOUT tab and record EVERY product they feature — past the ~100
 * earnings cap — then push the catalog to MVP. Bigger crawl, so a longer wait.
 */
export async function requestStorefrontCatalogScan(url: string): Promise<IdeaScanResult> {
  if (!url) return { ok: false, error: 'no-url' }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<IdeaScanResult>({ type: 'MVP_SCAN_STOREFRONT_CATALOG', url: absoluteUrl(url) }, 180000)
  if (!resp) return { ok: false, error: 'timeout' }
  return { ok: !!resp.ok, count: resp.count, partial: resp.partial, error: resp.error }
}

/** Live state of the video library crawl. The crawl runs for minutes, so it is
 *  a job that reports progress, not a call that returns an answer. */
export interface VideoScanStatus {
  running: boolean
  done: boolean
  error: string | null
  /** How far through the library the crawl has read. */
  offset: number
  /** Videos saved to MVP by this run. */
  saved: number
  pages: number
  /** What Amazon says the library holds, when it says. */
  total: number | null
  /** Which request shape Amazon accepted, so a missing metric is explainable. */
  variant: string | null
  partial: boolean
  stopped: string | null
  source: string | null
  probe: string | null
  landedOn?: string | null
  pageTitle?: string | null
  scoutVersion: string | null
  /** The field paths of one real row from Amazon's answer. Metrics come back
   *  but length and product count do not, and this is how we find out whether
   *  Amazon omits them or simply calls them something else, rather than
   *  guessing at a field name for the fourth time. */
  sample?: string | null
  /** The worker was reclaimed mid-crawl. Everything read so far is saved; the
   *  run simply needs starting again from where it stopped. */
  interrupted?: boolean
}

/**
 * Start reading the creator's Amazon video library in a BACKGROUND SCOUT tab.
 *
 * Returns as soon as the job is running. It does NOT wait for the crawl: a
 * library of thousands takes minutes, and an MV3 service worker gets reclaimed
 * while it waits between requests, which killed the reply channel and made a
 * working run look like a timeout. Poll `getVideoScanStatus` instead.
 */
export async function startCreatorHubVideosScan(url?: string, startAt?: number): Promise<{ ok: boolean; started?: boolean; already?: boolean; error?: string }> {
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<{ ok: boolean; started?: boolean; already?: boolean; error?: string }>(
    { type: 'MVP_SCAN_CREATORHUB_VIDEOS', ...(url ? { url } : {}), ...(startAt ? { startAt } : {}) },
    20000,
  )
  // A SCOUT too old to know this message never answers. That is an update, not
  // a failure of the crawl, and saying "timeout" again would be the third
  // different fault wearing the same word.
  if (!resp) return { ok: false, error: 'needs-update' }
  return { ok: !!resp.ok, started: resp.started, already: resp.already, error: resp.error }
}

/** Live state of the per-video product read: one call per video, thousands of
 *  them, so it reports progress rather than returning an answer. */
export interface VideoProductsStatus {
  running: boolean
  done: boolean
  error: string | null
  /** Videos whose products have been read this run. */
  read: number
  /** Of those, how many actually had a product on them. */
  withProducts: number
  savedProducts: number
  /** Videos still waiting, straight from MVP rather than counted here. */
  remaining: number | null
  /** The request Amazon's own page made, which this replays. Named so a failure
   *  can be diagnosed without another session. */
  endpoint: string | null
  sample: string | null
  probe: string | null
  /** Whether the detail call carries the length the list call withholds. */
  durationsFound: number
  scoutVersion: string | null
  interrupted?: boolean
}

/**
 * Start reading the products on each video.
 *
 * The endpoint is discovered rather than guessed: SCOUT opens the video list,
 * watches what Amazon's own code asks for, and replays the request that carries
 * a single video's id. If no such request appears it reports what it saw and
 * stores nothing, which is the opposite of what guessing at a shape has done to
 * this feature every previous time.
 */
export async function startVideoProductsScan(url?: string): Promise<{ ok: boolean; started?: boolean; already?: boolean; error?: string }> {
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<{ ok: boolean; started?: boolean; already?: boolean; error?: string }>(
    { type: 'MVP_SCAN_VIDEO_PRODUCTS', ...(url ? { url } : {}) },
    20000,
  )
  if (!resp) return { ok: false, error: 'needs-update' }
  return { ok: !!resp.ok, started: resp.started, already: resp.already, error: resp.error }
}

/** Where the product read has got to. Short call, safe to poll. */
export async function getVideoProductsStatus(): Promise<VideoProductsStatus | null> {
  if (!(await isExtensionAvailable())) return null
  const resp = await sendToExtension<{ ok: boolean; status: VideoProductsStatus | null }>({ type: 'MVP_SCAN_VIDEO_PRODUCTS_STATUS' }, 15000)
  return (resp && resp.status) || null
}

/** Where the crawl has got to. Short call, safe to poll every few seconds. */
export async function getVideoScanStatus(): Promise<VideoScanStatus | null> {
  if (!(await isExtensionAvailable())) return null
  const resp = await sendToExtension<{ ok: boolean; status: VideoScanStatus | null }>({ type: 'MVP_SCAN_VIDEOS_STATUS' }, 15000)
  return (resp && resp.status) || null
}

/**
 * One-click storefront sync: SCOUT opens the Amazon Associates earnings report
 * in a BACKGROUND tab, scrapes the current view + the quick-ranges (Last Week /
 * This Month / Last Month), pushes them to MVP, and closes the tab. The user
 * stays on /storefront. Best-effort: resolves { ok:false } when SCOUT isn't
 * installed so the caller can show the manual fallback.
 */
export async function requestEarningsScan(): Promise<IdeaScanResult> {
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<IdeaScanResult>({ type: 'MVP_SCAN_EARNINGS' }, 120000)
  if (!resp) return { ok: false, error: 'timeout' }
  return { ok: !!resp.ok, count: resp.count, upserted: resp.upserted, error: resp.error }
}

/** Compact per-export summary SCOUT returns for the CC catalog refresh — enough
 *  to verify the header mapping landed without shipping back 700k rows. */
export interface CcExportSummary {
  ok: boolean
  rows?: number
  files?: string[]
  headers?: string[]
  headerMap?: Record<string, string>
  sample?: Record<string, unknown>
  error?: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  diag?: any
}

export interface CcCatalogScanResult {
  ok: boolean
  staged?: number
  armed?: boolean
  armMessage?: string
  armError?: string
  needsConfirm?: boolean
  available?: CcExportSummary | null
  accepted?: CcExportSummary | null
  error?: string
}

/**
 * Admin-only: refresh the SHARED Creator Connections catalog with one click.
 * SCOUT opens the CC requests page in a BACKGROUND tab, clicks Amazon's two
 * native "Download all …" exports (available + accepted), waits out the
 * server-side build, captures + unzips + parses the CSV ZIPs, stages every row
 * into cc_campaign_catalog_import, and arms the server-side background drain
 * (merge → purge). Replaces the weekly manual download + Supabase upload.
 *
 * Long budget: Amazon can take minutes to build each export, so the channel is
 * held open up to ~13 minutes. Best-effort — resolves { ok:false } when SCOUT
 * isn't installed so the caller can show the manual fallback.
 */
export async function requestCcCatalogScan(): Promise<CcCatalogScanResult> {
  // This scan needs the MVP_SCAN_CC_CATALOG handler that shipped in 1.16.25. An
  // older SCOUT answers the ping but has no handler for this message, so the
  // channel closes with no reply and the bridge would report a bare "timeout".
  // Gate on the version so the button says "update SCOUT" instead.
  const status = await getScoutStatus()
  if (!status.installed) return { ok: false, error: 'not-installed' }
  if (_cmpVersion(status.version, CC_CATALOG_MIN_SCOUT) < 0) {
    return { ok: false, error: `outdated-scout:${status.version || 'unknown'}` }
  }
  const resp = await sendToExtension<CcCatalogScanResult>({ type: 'MVP_SCAN_CC_CATALOG' }, 780000)
  if (!resp) return { ok: false, error: 'timeout' }
  return resp
}

/** Minimum SCOUT version with the robust CC catalog scan (polls for the export
 *  button + returns diagnostics). 1.16.25 had a fragile first cut. */
export const CC_CATALOG_MIN_SCOUT = '1.16.28'

/** -1 / 0 / 1 dotted-version compare; a null/unknown left side sorts oldest. */
function _cmpVersion(a: string | null | undefined, b: string): number {
  if (!a) return -1
  const pa = a.split('.').map(n => parseInt(n, 10) || 0)
  const pb = b.split('.').map(n => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0, y = pb[i] ?? 0
    if (x !== y) return x < y ? -1 : 1
  }
  return 0
}

/** Ping SCOUT, tolerant of a cold MV3 service worker.
 *
 *  Chrome unloads an extension's service worker after ~30s idle. A single short
 *  ping can miss the wake-up window and wrongly report SCOUT "not installed"
 *  while it's right there (the "Get SCOUT" / "Install / enable SCOUT" false
 *  negative). We give the worker a generous budget and retry once so a sleeping
 *  worker gets time to boot and answer. This adds latency ONLY when SCOUT is
 *  present-but-asleep: a genuinely-absent extension makes chrome.sendMessage set
 *  lastError almost immediately, so sendToExtension returns fast and the retry
 *  loop still bails in a few ms. */
async function pingScout(): Promise<{ ok?: boolean; version?: string } | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const resp = await sendToExtension<{ ok?: boolean; version?: string }>({ type: 'MVP_PING' }, 4000)
    if (resp?.ok) return resp
  }
  return null
}

/** SCOUT's own window, brought up at the member's press (SCOUT 1.74.1; the
 *  SCOUT button in the top bar, lib/scout-window). SCOUT opens it again if it
 *  was closed. Says what happened: no SCOUT, a SCOUT too old to do it, the
 *  window up (and whether it had to be opened again), or SCOUT's refusal. */
export async function showScoutWindow(): Promise<ScoutWindowResult> {
  const status = await getScoutStatus()
  if (!status.installed) return { state: 'none' }
  if (!scoutAtLeast(status.version, SCOUT_WINDOW_MIN_VERSION)) return { state: 'old', version: status.version }
  const r = await sendToExtension<{ ok?: boolean; reopened?: boolean; working?: number; error?: string }>({ type: 'MVP_SCOUT_WINDOW' }, 8000)
  if (!r?.ok) return { state: 'failed', version: status.version, error: r?.error ? String(r.error).slice(0, 160) : null }
  return { state: 'shown', version: status.version, reopened: !!r.reopened, working: Math.max(0, Number(r.working) || 0) }
}

/** True if the helper extension is installed and responds to a ping. */
export async function isExtensionAvailable(): Promise<boolean> {
  return !!(await pingScout())?.ok
}

/** Installed state + version (the ping returns the manifest version). Lets the
 *  EPC page show an "update SCOUT" banner when it's behind SCOUT_LATEST_VERSION.
 *  version is null when the extension isn't installed / didn't respond. */
export async function getScoutStatus(): Promise<{ installed: boolean; version: string | null }> {
  const resp = await pingScout()
  return { installed: !!resp?.ok, version: (resp && typeof resp.version === 'string') ? resp.version : null }
}

/** Which SCOUT is installed: the auto-updating Web Store build, the old
 *  manually-loaded (sideloaded) build, or none. Powers the one-time "move to
 *  the Web Store" nudge so legacy sideloaders get Chrome's auto-updates. We
 *  ping the STORE id first (the destination); only if that's absent do we check
 *  the sideload id — so a user who already has the store build reads as 'store'
 *  even if the old copy is still lying around. */
//
// THE COPY MVP TALKS TO (lib/scout-copies). With more than one copy
// installed, what is reported is the copy every check and send goes to, the
// newest, and `copies` lists them all so the banner can say so.
export async function getScoutInstallKind(): Promise<{ kind: 'store' | 'sideload' | 'none'; version: string | null; copies: ScoutCopy[] }> {
  if (!chromeRuntime()?.sendMessage) return { kind: 'none', version: null, copies: [] }
  const copies = await findScoutCopies()
  const top = rankScoutCopies(copies, SCOUT_STORE_EXTENSION_ID)[0]
  if (top?.version) {
    const one = await sendToOneId<{ ok?: boolean; version?: string }>(top.id, { type: 'MVP_PING' }, 1500)
    if (one.reached && one.value?.ok) {
      return { kind: top.id === SCOUT_STORE_EXTENSION_ID ? 'store' : 'sideload', version: typeof one.value.version === 'string' ? one.value.version : top.version, copies }
    }
  }
  const store = await sendToOneId<{ ok?: boolean; version?: string }>(SCOUT_STORE_EXTENSION_ID, { type: 'MVP_PING' }, 1500)
  if (store.reached && store.value?.ok) {
    return { kind: 'store', version: typeof store.value.version === 'string' ? store.value.version : null, copies }
  }
  const side = await sendToOneId<{ ok?: boolean; version?: string }>(KNOWN_SIDELOAD_EXTENSION_ID, { type: 'MVP_PING' }, 1500)
  if (side.reached && side.value?.ok) {
    return { kind: 'sideload', version: typeof side.value.version === 'string' ? side.value.version : null, copies }
  }
  return { kind: 'none', version: null, copies }
}

/**
 * Ask the extension to grab SEVERAL real frames from the user's video (one per
 * fraction of the runtime). Returns an array of JPEG data URLs, or [] on any
 * failure (extension missing, ad blocked, blank frames, timeout) — callers fall
 * back to the maxres frame. MVP then vision-picks the best one (face + product).
 */
export async function requestVideoFrames(
  youtubeVideoId: string,
  // 8 frames spread across the video — gives the vision picker more face-shot
  // options, and 3 of them are sent as identity refs to gpt-image for better
  // likeness lock. Avoids the end-screen zone (>85%). ~200KB each = ~1.6 MB total.
  fractions: number[] = [0.08, 0.18, 0.28, 0.38, 0.48, 0.58, 0.68, 0.78],
): Promise<string[]> {
  const resp = await sendToExtension<{ ok?: boolean; frames?: string[]; dataUrl?: string; error?: string }>(
    { type: 'MVP_CAPTURE_FRAME', youtubeVideoId, fractions },
    120000,
  )
  if (resp?.ok && Array.isArray(resp.frames)) {
    return resp.frames.filter((f) => typeof f === 'string' && f.startsWith('data:image/'))
  }
  // Back-compat with an older extension that returned a single dataUrl.
  if (resp?.ok && typeof resp.dataUrl === 'string' && resp.dataUrl.startsWith('data:image/')) {
    return [resp.dataUrl]
  }
  return []
}

/** Single-frame convenience wrapper (kept for back-compat). */
export async function requestVideoFrame(youtubeVideoId: string, seekFraction = 0.5): Promise<string | null> {
  const frames = await requestVideoFrames(youtubeVideoId, [seekFraction])
  return frames[0] ?? null
}

export interface PinCommentResult { ok: boolean; pinned?: boolean; already?: boolean; clicked?: boolean; error?: string; steps?: string }

/**
 * Ask SCOUT (1.21.14+) to pin a comment MVP posted: YouTube's API cannot pin.
 * SCOUT opens the video in the creator's signed-in YouTube for a few seconds,
 * pins the comment and reports whether the pinned badge actually showed.
 * Resolves, never throws; `pinned` is only true when the badge was seen.
 */
export interface FacebookGroupPrefillResult { ok: boolean; filled: boolean; error?: string; steps?: string; /** A clip was asked for: whether the dialog showed the video. */ clipAttached?: boolean; /** What happened to the hero, in a sentence: attached, or why not. */ media?: string; /** Set when SCOUT is watching for the post to go up. */ watchId?: string; /** True when this SCOUT will report the post going up. */ canWatch?: boolean; /** 1.52.1: true when this SCOUT carries on with the Facebook tab closed. */ canSearch?: boolean }
export type FacebookGroupMedia = { kind: 'thumbnail' | 'video' | 'clip'; url: string } | null

/**
 * Ask SCOUT to open one of the creator's Facebook Groups and fill MVP's post
 * into its "Write something" box. SCOUT never presses Post: the creator does.
 * Meta lets no app post into a Group, so this is as far as any tool can go
 * without becoming an automated poster.
 *
 * Resolves, never throws. `filled` is only true when SCOUT saw the text land
 * in the box, so the page can tell "ready, press Post" apart from every kind
 * of "it did not go in", and say which.
 */
export async function requestFacebookGroupPrefill(groupUrl: string, text: string, media: FacebookGroupMedia = null): Promise<FacebookGroupPrefillResult> {
  const status = await getScoutStatus()
  if (!status.installed) {
    return { ok: false, filled: false, error: 'SCOUT is not installed or not switched on in this browser, so nothing was filled. The post is copied: paste it in the Group yourself.' }
  }
  if (!scoutAtLeast(status.version, SCOUT_FB_GROUP_MIN_VERSION)) {
    return { ok: false, filled: false, error: `Your SCOUT is version ${status.version ?? 'unknown'}, and filling Group posts needs ${SCOUT_FB_GROUP_MIN_VERSION}. Chrome updates it by itself soon. Until then the post is copied: paste it in the Group yourself.` }
  }
  // A clip needs SCOUT 1.40.0: an older one would fill the text and leave the
  // video out, a Group post without the thing it is about. Stopped, and said.
  if (media?.kind === 'clip' && !scoutAtLeast(status.version, SCOUT_FB_GROUP_CLIP_MIN_VERSION)) {
    return { ok: false, filled: false, error: `Your SCOUT is version ${status.version ?? 'unknown'}, and attaching a clip to a Group post needs ${SCOUT_FB_GROUP_CLIP_MIN_VERSION}. Chrome updates it by itself soon; nothing was filled.` }
  }
  // An older SCOUT fills the text but cannot attach the hero, and says nothing
  // about it. Said here instead, so "no image" is never a silent difference.
  const canMedia = scoutAtLeast(status.version, SCOUT_FB_GROUP_MEDIA_MIN_VERSION)
  const res = await sendToExtension<FacebookGroupPrefillResult>({ type: 'MVP_FB_GROUP_PREFILL', groupUrl, text, media: canMedia ? media : null }, 245_000)
  if (res && res.filled && media && !canMedia) {
    return { ...res, media: `Your SCOUT (${status.version}) can't attach the ${media.kind === 'video' ? 'video card' : 'thumbnail'} yet; it needs ${SCOUT_FB_GROUP_MEDIA_MIN_VERSION}. Add it yourself for now.` }
  }
  // canWatch says whether this SCOUT will report the post going up, so an
  // older one shows "paste the link" instead of a wait that never ends.
  const canWatch = scoutAtLeast(status.version, SCOUT_FB_GROUP_WATCH_MIN_VERSION) && !!res?.watchId
  // canSearch: this SCOUT carries on with the Facebook tab closed (1.52.1).
  const canSearch = canWatch && scoutAtLeast(status.version, SCOUT_FB_GROUP_SEARCH_MIN_VERSION)
  return res ? { ...res, canWatch, canSearch } : { ok: false, filled: false, error: 'SCOUT did not answer, so nothing was filled. The post is copied: paste it in the Group yourself.' }
}

/** Is SCOUT allowed on Facebook (Facebook setup, step 3). ask: show the Allow
 *  window now when it is not. 'old' is a SCOUT that cannot answer: it asks
 *  on the first Group fill instead. Resolves, never throws. */
export async function requestFacebookAccess(ask: boolean): Promise<{ state: 'granted' | 'not-granted' | 'no-scout' | 'old'; version?: string | null }> {
  const status = await getScoutStatus()
  if (!status.installed) return { state: 'no-scout' }
  if (!scoutAtLeast(status.version, SCOUT_FB_ACCESS_MIN_VERSION)) return { state: 'old', version: status.version ?? null }
  const res = await sendToExtension<{ granted?: boolean }>({ type: 'MVP_FB_ACCESS', ask }, ask ? 185_000 : 10_000)
  return { state: res?.granted ? 'granted' : 'not-granted', version: status.version ?? null }
}

/** SCOUT 1.53.2+: is a TRYBE tab open in this Chrome for SCOUT to work
 *  through, and signed in (lib/trybe-tab). Opens nothing. Resolves, never
 *  throws. */
export async function requestTrybeTab(): Promise<TrybeTabState> {
  const res = await sendToExtension<{ open?: boolean; signedIn?: boolean; allowed?: boolean }>({ type: 'MVP_TRYBE_TAB' }, 20_000)
  if (!res) return 'unknown'
  // SCOUT answers allowed: false when it has lost jointrybe.com (reinstalled
  // by hand drops it): that is not "closed", and Open TRYBE would fail.
  if (res.allowed === false) return 'not-allowed'
  return !res.open ? 'closed' : res.signedIn === false ? 'signed-out' : 'open'
}

export interface TrybeMorning {
  on: boolean
  /** The hour and minute on this computer's clock. */
  hour: number
  minute: number
  /** When it next runs (ms), null when off. */
  next: number | null
  /** When it last opened MVP's page for a run (ms), and how that went. */
  lastAt: number | null
  lastResult: 'opened' | 'signed-out' | 'could-not-open' | null
}

/** SCOUT 1.56.0+: the team's "Every morning" Daily refresh. With `set`, turns
 *  it on or off at an hour; always answers how it stands. Null when SCOUT
 *  did not answer. Resolves, never throws. */
export async function requestTrybeMorning(set?: { on: boolean; hour: number; minute: number }): Promise<TrybeMorning | null> {
  const res = await sendToExtension<{ ok?: boolean; on?: boolean; hour?: number; minute?: number; next?: number | null; lastAt?: number | null; lastResult?: string | null }>({ type: 'MVP_TRYBE_MORNING', ...(set || {}) }, 10_000)
  if (!res || !res.ok) return null
  const lr = res.lastResult
  return { on: !!res.on, hour: typeof res.hour === 'number' ? res.hour : 4, minute: typeof res.minute === 'number' ? res.minute : 0, next: typeof res.next === 'number' ? res.next : null, lastAt: typeof res.lastAt === 'number' ? res.lastAt : null, lastResult: lr === 'opened' || lr === 'signed-out' || lr === 'could-not-open' ? lr : null }
}

/** SCOUT 1.53.5+: open TRYBE in a tab next to MVP's, behind it, when none is
 *  open; with `focus`, bring the TRYBE tab to the front (to sign in there).
 *  Resolves, never throws. */
export async function requestTrybeTabOpen(focus = false): Promise<{ open: boolean; opened?: boolean; error?: string }> {
  // SCOUT 1.54.0 answers once TRYBE has loaded (up to half a minute).
  const res = await sendToExtension<{ open?: boolean; opened?: boolean; error?: string }>({ type: 'MVP_TRYBE_TAB_OPEN', focus }, 45_000)
  return res ? { open: !!res.open, opened: !!res.opened, error: res.error } : { open: false, error: 'SCOUT did not answer.' }
}

// TRYBE FIRST, ALWAYS (Seb, 2026-11-03: "at times it does not load.. as if
// scout is not opening the trybe page in the background.. this should always
// be the first thing it does for it to work"). Everything on TRYBE goes
// through the creator's TRYBE tab. Until now MVP's TRYBE page opened it once
// a visit, and a request that found it closed (closed later, or asked before
// the page had opened it) failed with "TRYBE is not open". Now the first step
// of every TRYBE request is this: TRYBE looked for, opened behind MVP's tab
// when it is not open (SCOUT 1.53.5+), and waited for until it has loaded,
// then the request is asked again. Requests that find TRYBE closed at the
// same moment all wait on the one opening, so it is never opened twice.
let trybeEnsuring: Promise<TrybeTabState> | null = null
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** Make sure TRYBE is open for SCOUT to work through, opening it behind
 *  MVP's tab when it is not. Resolves the state it ended in ('open',
 *  'signed-out', 'closed' when it could not be opened, 'not-allowed',
 *  'unknown'); never throws. */
export function ensureTrybeTab(): Promise<TrybeTabState> {
  if (trybeEnsuring) return trybeEnsuring
  trybeEnsuring = (async (): Promise<TrybeTabState> => {
    let t = await requestTrybeTab()
    // A SCOUT Chrome had put to sleep can miss the first question.
    if (t === 'unknown') { await pause(1500); t = await requestTrybeTab() }
    if (t !== 'closed') return t
    const status = await getScoutStatus()
    if (!scoutAtLeast(status.version, SCOUT_TRYBE_TAB_OPEN_MIN_VERSION)) return 'closed'
    const r = await requestTrybeTabOpen(false)
    if (!r.open) return r.error === 'no-access' ? 'not-allowed' : 'closed'
    for (let i = 0; i < 12; i++) {
      t = await requestTrybeTab()
      if (t !== 'closed' && t !== 'unknown') return t
      await pause(1500)
    }
    return t
  })().finally(() => { trybeEnsuring = null })
  return trybeEnsuring
}

/** A TRYBE request, asked again once if SCOUT found TRYBE closed: TRYBE is
 *  opened first (ensureTrybeTab). Safe for a send too: SCOUT answers
 *  'trybe-not-open' before it has touched anything. */
async function withTrybeOpen<T>(ask: () => Promise<T>, notOpen: (r: T) => boolean): Promise<T> {
  const first = await ask()
  if (!notOpen(first)) return first
  const t = await ensureTrybeTab()
  return t === 'open' ? ask() : first
}

/** TRYBE outreach (Labs). Is SCOUT allowed on TRYBE; ask: show Chrome's
 *  Allow window now when it is not. Resolves, never throws. */
export async function requestTrybeAccess(ask: boolean): Promise<{ state: 'granted' | 'not-granted' | 'no-scout' | 'old' | 'no-answer'; version?: string | null }> {
  const status = await getScoutStatus()
  if (!status.installed) return { state: 'no-scout' }
  if (!scoutAtLeast(status.version, SCOUT_TRYBE_MIN_VERSION)) return { state: 'old', version: status.version ?? null }
  const res = await sendToExtension<{ granted?: boolean }>({ type: 'MVP_TRYBE_ACCESS', ask }, ask ? 185_000 : 10_000)
  // NO REPLY IS NOT "NOT ALLOWED" (review 2026-10-24): a SCOUT that did not
  // answer the quiet check is said as such, never sent to a 3 minute Allow.
  if (res == null && !ask) return { state: 'no-answer', version: status.version ?? null }
  return { state: res?.granted ? 'granted' : 'not-granted', version: status.version ?? null }
}

/** Hashtag trends (Labs, SCOUT 1.49.0+). Is SCOUT allowed to read TikTok
 *  Creative Center and Instagram's tag counts; ask: show the Allow window now.
 *  Resolves, never throws. */
export async function requestHashtagAccess(ask: boolean): Promise<{ state: 'granted' | 'not-granted' | 'no-scout' | 'old'; tiktok?: boolean; instagram?: boolean; version?: string | null }> {
  const status = await getScoutStatus()
  if (!status.installed) return { state: 'no-scout' }
  if (!scoutAtLeast(status.version, SCOUT_HASHTAG_TRENDS_MIN_VERSION)) return { state: 'old', version: status.version ?? null }
  const res = await sendToExtension<{ granted?: boolean; tiktok?: boolean; instagram?: boolean }>({ type: 'MVP_HASHTAG_ACCESS', ask }, ask ? 185_000 : 10_000)
  return { state: res?.granted ? 'granted' : 'not-granted', tiktok: !!res?.tiktok, instagram: !!res?.instagram, version: status.version ?? null }
}

/** Match my TikTok (SCOUT 1.59.0+). Is SCOUT allowed to read tiktok.com;
 *  ask: show the Allow window now. Resolves, never throws. */
export async function requestTikTokLibraryAccess(ask: boolean): Promise<{ state: 'granted' | 'not-granted' | 'no-scout' | 'old'; version?: string | null }> {
  const status = await getScoutStatus()
  if (!status.installed) return { state: 'no-scout' }
  if (!scoutAtLeast(status.version, SCOUT_TIKTOK_LIBRARY_MIN_VERSION)) return { state: 'old', version: status.version ?? null }
  const res = await sendToExtension<{ granted?: boolean }>({ type: 'MVP_TIKTOK_ACCESS', ask }, ask ? 185_000 : 10_000)
  return { state: res?.granted ? 'granted' : 'not-granted', version: status.version ?? null }
}

/** SCOUT 1.59.0+: read @handle's public TikTok videos for MVP's scan. Answers
 *  at once; SCOUT hands each batch to MVP itself, so the scan goes on with
 *  this tab closed. 'busy': SCOUT is already reading. */
export async function requestTikTokLibraryScan(handle: string, scanId: string): Promise<{ ok: boolean; error?: string }> {
  const res = await sendToExtension<{ ok?: boolean; error?: string }>({ type: 'MVP_TIKTOK_SCAN', handle, scanId }, 15_000)
  return res ? { ok: !!res.ok, error: res.error } : { ok: false, error: 'SCOUT did not answer.' }
}

/** SCOUT 1.59.0+: stop the scan SCOUT is running. */
export async function requestTikTokLibraryStop(): Promise<void> {
  await sendToExtension({ type: 'MVP_TIKTOK_STOP' }, 5_000)
}

export interface TikTokDownloadResult {
  ok: boolean; error?: string; way?: string; from?: string; bytes?: number | null; file?: string
  tried?: Array<{ from: string; way: string; result: string }>
  /** SCOUT 1.60.2: the step it reached and how much had come in, also when it ran out of time. */
  step?: string; total?: number
  /** SCOUT 1.60.3: what the video's page and the profile showed, when neither gave an address. */
  seen?: string
  /** SCOUT 1.60.4: the status TikTok's page gave instead of the video (10204, 10216, 10222). */
  status?: number | null
  /** The SCOUT version that answered, for the report MVP keeps. */
  scout?: string | null
  /** SCOUT 1.60.6: every step with its time, for Copy details. */
  trace?: string
}
/** How far a download is, as SCOUT 1.60.2 says (MVP_TIKTOK_DL_STATUS). */
export interface TikTokDownloadProgress {
  /** Another video's download is running first. */
  waiting: boolean
  step: string
  bytes: number
  total: number
  /** Chrome is asking where to save the file. */
  asking: boolean
}
/** SCOUT 1.60.0+: save one of the creator's own TikTok videos to their
 *  Downloads folder. 'old': this SCOUT cannot yet. SCOUT 1.60.2 also says how
 *  far it is while it runs (onProgress), and follows a slow download to the
 *  end, so MVP waits for its answer rather than giving up at a fixed time. */
export async function requestTikTokDownload(handle: string, videoId: string, filename: string, onProgress?: (p: TikTokDownloadProgress) => void, opts: { visible?: boolean } = {}): Promise<TikTokDownloadResult & { state?: 'old' | 'no-scout' }> {
  const status = await getScoutStatus()
  if (!status.installed) return { ok: false, error: 'SCOUT is not installed in this Chrome.', state: 'no-scout' }
  if (!scoutAtLeast(status.version, SCOUT_TIKTOK_DOWNLOAD_MIN_VERSION)) return { ok: false, error: `Downloading needs SCOUT ${SCOUT_TIKTOK_DOWNLOAD_MIN_VERSION}.`, state: 'old' }
  const tells = scoutAtLeast(status.version, SCOUT_TIKTOK_DL_PROGRESS_MIN_VERSION)
  // A visible TikTok tab (SCOUT 1.60.4); an older SCOUT ignores the ask and uses its own window.
  const visible = !!opts.visible && scoutAtLeast(status.version, SCOUT_TIKTOK_VISIBLE_MIN_VERSION)
  let poll: ReturnType<typeof setInterval> | null = null
  if (tells && onProgress) {
    poll = setInterval(() => {
      void sendToExtension<{ ok?: boolean; waiting?: number; now?: { videoId: string; step: string; bytes: number; total: number; asking: boolean; done: boolean } | null }>({ type: 'MVP_TIKTOK_DL_STATUS' }, 3_000).then((r) => {
        if (!r?.ok || !poll) return
        const n = r.now
        if (!n || n.videoId !== videoId || n.done) { if ((r.waiting ?? 0) > 0) onProgress({ waiting: true, step: 'waiting', bytes: 0, total: 0, asking: false }); return }
        onProgress({ waiting: false, step: n.step, bytes: n.bytes || 0, total: n.total || 0, asking: !!n.asking })
      })
    }, 1_500)
  }
  try {
    // 1.60.2 always answers (its own limit is under five minutes, more while
    // Chrome waits for a folder, after any download queued before it).
    const res = await sendToExtension<TikTokDownloadResult>({ type: 'MVP_TIKTOK_DOWNLOAD', handle, videoId, filename, visible }, tells ? 20 * 60_000 : 150_000)
    return { ...(res || { ok: false, error: 'SCOUT did not answer.' }), scout: status.version ?? null }
  } finally {
    if (poll) clearInterval(poll)
    poll = null
  }
}

export interface TikTokScoutState { on?: boolean; handle?: string; scanId?: string; read?: number; phase?: string; error?: string | null; ended?: string | null; endedAt?: number | null; reachedEnd?: boolean }
/** SCOUT 1.59.0+: what SCOUT's TikTok scan is doing, as SCOUT sees it. */
export async function requestTikTokLibraryStatus(): Promise<{ running: boolean; state: TikTokScoutState | null } | null> {
  const res = await sendToExtension<{ ok?: boolean; running?: boolean; state?: TikTokScoutState | null }>({ type: 'MVP_TIKTOK_STATUS' }, 5_000)
  return res?.ok ? { running: !!res.running, state: res.state ?? null } : null
}

/** SCOUT 1.59.0+: check the creator's TikTok for new videos once a day, in this Chrome. */
export async function requestTikTokLibraryDaily(on: boolean, handle: string): Promise<{ ok: boolean; on?: boolean; next?: number | null }> {
  const res = await sendToExtension<{ ok?: boolean; on?: boolean; next?: number | null }>({ type: 'MVP_TIKTOK_DAILY', on, handle }, 8_000)
  return res ? { ok: !!res.ok, on: res.on, next: res.next ?? null } : { ok: false }
}

export interface TikTokTrendsResult {
  ok: boolean; error?: string
  /** Creative Center's own answers, as { url, body }; MVP's server reads them (lib/hashtag-trends parseTikTokCC). */
  bodies?: unknown[]
  /** What SCOUT read off the page itself, when the answers were not there. */
  rows?: Array<{ name: string; rank: number | null; posts: string | null }>
  country?: string; period?: number; shown?: boolean; steps?: string[]
}

/** SCOUT 1.49.0+: TikTok Creative Center's trending hashtags, read in SCOUT's
 *  own window. Nothing is posted. */
export async function requestTikTokTrends(country = 'US', period = 7): Promise<TikTokTrendsResult> {
  const res = await sendToExtension<TikTokTrendsResult>({ type: 'MVP_HASHTAG_TIKTOK', country, period }, 120_000)
  return res || { ok: false, error: 'SCOUT did not answer.' }
}

export interface InstagramTagCountsResult {
  ok: boolean; error?: string | null; signedIn?: boolean
  items?: Array<{ tag: string; posts: number | null; error: string | null }>
}

/** SCOUT 1.49.0+: how many posts each tag has on Instagram, asked from the
 *  creator's own signed-in Instagram (up to 20 tags, unhurried). `quiet`
 *  (SCOUT 1.53.6+): only through an Instagram tab the creator has open,
 *  never opening one; 'no-tab' when there is none. */
export async function requestInstagramTagCounts(tags: string[], opts: { quiet?: boolean } = {}): Promise<InstagramTagCountsResult> {
  const res = await sendToExtension<InstagramTagCountsResult>({ type: 'MVP_HASHTAG_INSTAGRAM', tags: tags.slice(0, 20), quiet: !!opts.quiet }, 120_000)
  return res || { ok: false, error: 'SCOUT did not answer.' }
}

export interface TrybeScannedBrand {
  brandId: string; brandUrl: string; name: string; categories: string[]; payText: string | null
  rating: number | null; reviews: number | null; creatorEarnings: string | null; totalCreators: string | null
  trybeScore: string | null; website: string | null; about: string | null; alreadyRequested: boolean
}
export interface TrybeScanPass { kind: 'search' | 'category' | 'list'; term: string; applied: boolean; listed: number; read: number; sample?: string[] }
export interface TrybeScanResult {
  ok: boolean; error?: string; listed?: number
  brands?: TrybeScannedBrand[]
  failures?: Array<{ name: string; error: string; steps?: string[] }>
  /** SCOUT 1.41.1+: each search, category filter and plain list pass, and
   *  what it found. Older SCOUT reads the plain list only and omits this. */
  passes?: TrybeScanPass[]
}

/** SCOUT opens TRYBE's Discover Brands in a tab and reads up to `max` brands
 *  not in `knownNames`: first by searching the keywords, then by pressing the
 *  categories as TRYBE's filters (1.41.1+), then from the plain list. Takes a
 *  few seconds per brand. */
export async function requestTrybeScan(knownNames: string[], max: number, keywords: string[] = [], categories: string[] = []): Promise<TrybeScanResult> {
  const res = await sendToExtension<TrybeScanResult>({ type: 'MVP_TRYBE_SCAN', knownNames, max, keywords, categories }, 900_000)
  return res || { ok: false, error: 'SCOUT did not answer.' }
}

export interface TrybeApiResult { ok: boolean; status?: number; json?: unknown; text?: string | null; error?: string; signedIn?: boolean }

/** SCOUT 1.41.5+: one request to TRYBE's own backend, made from the creator's
 *  signed-in TRYBE tab. SCOUT allows only the conversation and brand-list
 *  addresses, reading, posting a message or marking read. Resolves, never
 *  throws. */
export async function requestTrybeApi(method: 'GET' | 'POST' | 'DELETE' | 'PATCH', path: string, body?: unknown): Promise<TrybeApiResult> {
  const once = async (): Promise<TrybeApiResult> => {
    const res = await withTrybeOpen(
      () => sendToExtension<TrybeApiResult>({ type: 'MVP_TRYBE_API', method, path, body: body === undefined ? null : body }, 85_000),
      (r) => r?.error === TRYBE_NOT_OPEN,
    )
    return res ? { ...res, error: trybeTabError(res.error) } : { ok: false, error: 'SCOUT did not answer.' }
  }
  // Writes are never queued, shared or repeated, and a read that started
  // before a write is never handed to a read after it (a reply, then the
  // conversation read again to confirm it). A write whose connection dropped
  // is said as not known, never sent again by itself.
  if (method !== 'GET') {
    trybeInFlight.clear()
    const w = await once()
    return !w.ok && trybeDropped(w) ? { ...w, error: trybeDroppedWords(true) } : w
  }
  const kept = trybeInFlight.get(path)
  if (kept) return kept
  const p: Promise<TrybeApiResult> = trybeSlot(async () => {
    let r = await once()
    if (!r.ok && TRYBE_ASK_AGAIN(r)) r = await once()
    // A dropped connection (the TRYBE tab reloading): asked again after a
    // pause, twice, then said in words.
    for (const wait of TRYBE_DROP_WAITS_MS) {
      if (r.ok || !trybeDropped(r)) break
      await new Promise((ok) => setTimeout(ok, wait))
      r = await once()
    }
    return !r.ok && trybeDropped(r) ? { ...r, error: trybeDroppedWords(false) } : r
  }).finally(() => { if (trybeInFlight.get(path) === p) trybeInFlight.delete(path) })
  trybeInFlight.set(path, p)
  return p
}

// THE PAGE'S TRYBE READS, QUEUED (Seb, 2026-10-24: "MVP could not read your
// brands on TRYBE: timeout"). My brands opened with up to eight reads at once
// through one TRYBE tab (the brand list, the same 30 days for Retainers and
// the monthly goal, the ad numbers for two periods), and the list everything
// waits on ran past SCOUT's 75 seconds. Reads now go a few at a time, a read
// already on its way is shared instead of sent twice, and one that timed out,
// got no answer from the page or met a busy TRYBE is asked once more.
const TRYBE_READS_AT_ONCE = 3
let trybeReading = 0
const trybeWaiting: Array<() => void> = []
const trybeInFlight = new Map<string, Promise<TrybeApiResult>>()
const TRYBE_ASK_AGAIN = (r: TrybeApiResult) => r.error === 'timeout' || r.error === 'no-answer-from-page' || r.status === 502 || r.status === 503 || r.status === 504
/** One read at a time per slot; a finished read hands its slot straight to
 *  the next one waiting, so no more than TRYBE_READS_AT_ONCE ever run. */
async function trybeSlot<T>(run: () => Promise<T>): Promise<T> {
  if (trybeReading < TRYBE_READS_AT_ONCE) trybeReading++
  else await new Promise<void>((r) => trybeWaiting.push(r))
  try { return await run() } finally { const next = trybeWaiting.shift(); if (next) next(); else trybeReading-- }
}

export interface TrybePutResult { ok: boolean; status?: number; etag?: string | null; bytes?: number; error?: string | null; detail?: string }

/** SCOUT 1.52.0 (Send to TRYBE): one video, or the bytes [start, end) of it,
 *  from MVP's storage to the upload link TRYBE gave, from SCOUT's TRYBE tab.
 *  Up to 16 minutes: a big part on a slow line takes a while. */
export async function requestTrybePutFile(o: { fileUrl: string; uploadUrl: string; contentType: string; start?: number; end?: number }): Promise<TrybePutResult> {
  const res = await withTrybeOpen(() => sendToExtension<TrybePutResult>({ type: 'MVP_TRYBE_PUT_FILE', ...o }, 970_000), (r) => r?.error === TRYBE_NOT_OPEN)
  return res ? { ...res, error: trybeTabError(res.error) } : { ok: false, error: 'SCOUT did not answer.' }
}

export interface MetaAdsResult { ok: boolean; error?: string; results?: Array<{ brandId: string; name: string; text: string | null; error: string | null
  /** SCOUT 1.51.0, asked with `cards`: the words of up to 8 ad cards, as the page showed them. Absent from an older SCOUT. */
  cards?: Array<{ text: string; video: boolean; preview: string | null; /** SCOUT 1.53.9: the video file on Meta's servers. */ videoUrl?: string | null }>
  /** SCOUT 1.53.8: how many of the brand's ads it looked at before copying the 8 running longest. */
  cardsSeen?: number | null
  /** SCOUT 1.57.0: counted on the brand's own advertiser Page ('page') or by
   *  its exact name ('phrase'); the Page it used or found, and why none. */
  basis?: 'page' | 'phrase'; pageId?: string | null; pageName?: string | null; pageWhy?: string | null; pageSeen?: string[] | null }>; /** Brands SCOUT had no time left for. */ notReached?: string[] }

/** One brand for SCOUT to count: with the Page MVP knows for it, or asked to
 *  look for one (SCOUT 1.57.0; an older SCOUT counts by the name). */
export interface MetaAdsBrand { brandId: string; name: string; pageId?: string | null; findPage?: boolean }

/** SCOUT 1.45.0+: how many active Meta ads mention each brand, read from
 *  Meta's public Ad Library in SCOUT's own window (up to 25 at a time). The
 *  page text is returned as read; lib/trybe-pick readAdLibraryCount reads it. */
export async function requestMetaAdsCounts(brands: MetaAdsBrand[], cards = false): Promise<MetaAdsResult> {
  const res = await sendToExtension<MetaAdsResult>({ type: 'MVP_TRYBE_META_ADS', brands: brands.slice(0, 25), ...(cards ? { cards: true } : {}) }, 300_000)
  return res || { ok: false, error: 'SCOUT did not answer.' }
}

export interface TrybeHarvestResult {
  ok: boolean; error?: string | null
  pages?: number; totalPages?: number | null; total?: number | null
  /** TRYBE's entries as it wrote them; MVP's server reads the fields. */
  items?: unknown[]
  categories?: unknown
  /** True only when every page came back. */
  complete?: boolean
  /** Where SCOUT found the TRYBE sign-in: 'page', 'cookie' or 'storage'. */
  tokenFrom?: string | null
  /** SCOUT 1.75.1+: pages TRYBE still failed on after three more tries,
   *  stepped over, as "54 (status-500)". */
  skipped?: string[]
}

/** SCOUT 1.41.2+: every brand on TRYBE, page by page from TRYBE's own list,
 *  in a background tab. Nothing is pressed or sent. */
// EVERY PAGE (Seb's Refresh everything, 2026-12-21): TRYBE lists 143 pages
// now, and 120 stopped short of them. SCOUT reads up to 200.
export async function requestTrybeHarvest(maxPages = 200): Promise<TrybeHarvestResult> {
  const res = await withTrybeOpen(() => sendToExtension<TrybeHarvestResult>({ type: 'MVP_TRYBE_HARVEST', maxPages }, 600_000), (r) => r?.error === TRYBE_NOT_OPEN)
  return res ? { ...res, error: trybeTabError(res.error) } : { ok: false, error: 'SCOUT did not answer.' }
}

export interface TrybeSendResult {
  outcome: 'sent' | 'already' | 'failed' | 'unconfirmed'; error?: string | null; steps?: string[]
  /** SCOUT 1.47.1+: the brands TRYBE listed when this one was not among them. */
  seen?: string[]
  /** SCOUT 1.53.7+: true when the request went with the intro video. */
  withVideo?: boolean
}

/** SCOUT presses Request to Join for one brand with this message. A missing
 *  answer is 'unconfirmed', never 'failed': SCOUT may have pressed Send. */
export async function requestTrybeSend(url: string, name: string, message: string, sample?: { url: string; mimeType: string } | null): Promise<TrybeSendResult> {
  // sample (SCOUT 1.53.7+): the intro video's TRYBE link, sent with the request.
  // Found closed, nothing was pressed: TRYBE is opened and it is sent then.
  const res = await withTrybeOpen(() => sendToExtension<TrybeSendResult>({ type: 'MVP_TRYBE_SEND', url, name, message, sample: sample || null }, 160_000), (r) => r?.error === TRYBE_NOT_OPEN && (r?.steps ?? []).length === 0)
  return res && res.outcome ? res : { outcome: 'unconfirmed', error: 'SCOUT did not answer.' }
}

/** SCOUT 1.48.0+: a Send all run SCOUT does by itself (see background.js
 *  TRYBE SENDS, RUN BY SCOUT ITSELF). */
export interface TrybeRun {
  on: boolean; ids: string[]; idx: number; sent: number; label?: string
  current: { id: string; name: string } | null; nextAt: number; startedAt: number; endedAt?: number; ended?: string
  nextFreeAt?: string | null
  log: Array<{ at: number; name: string; text: string; tone: 'ok' | 'bad' | 'warn' | 'info' }>
}
export async function requestTrybeRun(ids: string[], label: string): Promise<{ ok: boolean; error?: string; run?: TrybeRun | null }> {
  // TRYBE first, so the run's first send has a tab to go through.
  await ensureTrybeTab()
  const res = await sendToExtension<{ ok: boolean; error?: string; run?: TrybeRun | null }>({ type: 'MVP_TRYBE_RUN', ids, label }, 20_000)
  return res || { ok: false, error: 'SCOUT did not answer.' }
}
export async function requestTrybeRunStatus(): Promise<TrybeRun | null> {
  const res = await sendToExtension<{ ok: boolean; run?: TrybeRun | null }>({ type: 'MVP_TRYBE_RUN_STATUS' }, 8_000)
  return res && res.ok ? res.run ?? null : null
}
export async function requestTrybeRunStop(): Promise<TrybeRun | null> {
  const res = await sendToExtension<{ ok: boolean; run?: TrybeRun | null }>({ type: 'MVP_TRYBE_RUN_STOP' }, 8_000)
  return res && res.ok ? res.run ?? null : null
}

export interface TrybeOpenResult { ok: boolean; error?: string; via?: string }

/** SCOUT 1.41.8+: opens TRYBE in front on one brand's own popup, so the
 *  creator can request samples. Nothing is pressed. */
export async function requestTrybeOpenBrand(brandId: string, name: string): Promise<TrybeOpenResult> {
  const res = await sendToExtension<TrybeOpenResult>({ type: 'MVP_TRYBE_OPEN', brandId, name }, 70_000)
  return res || { ok: false, error: 'SCOUT did not answer.' }
}

/** SCOUT 1.50.0+: hand the Group post watch its Page Reel job, so SCOUT
 *  tells MVP's server when the post is up (or why not) and the server posts
 *  the Reel. 'old' is a SCOUT that cannot: the page posts it as before. */
export async function requestFacebookReelJob(watchId: string, job: { id: string; token: string }): Promise<{ state: 'handed' | 'old' | 'failed'; watch?: string; error?: string }> {
  const status = await getScoutStatus()
  if (!status.installed || !scoutAtLeast(status.version, SCOUT_FB_REEL_JOB_MIN_VERSION)) return { state: 'old' }
  const res = await sendToExtension<{ ok?: boolean; state?: string; error?: string }>({ type: 'MVP_FB_GROUP_REEL_JOB', watchId, job }, 10_000)
  return res?.ok ? { state: 'handed', watch: res.state } : { state: 'failed', error: res?.error || 'SCOUT did not answer.' }
}

/** Where the Group post SCOUT filled stands, after the creator presses Post.
 *  posted: `url` is the post's own address. posted_no_link: SCOUT saw it go
 *  up but could not read its address. not_seen / closed / timeout / lost /
 *  unknown: SCOUT has no address, and says why. */
export interface FacebookGroupPostStatus {
  state: 'watching' | 'posted' | 'posted_no_link' | 'not_seen' | 'closed' | 'timeout' | 'lost' | 'unknown'
  url?: string
  via?: string
  /** SCOUT 1.46.4+: what Facebook's own page sent while SCOUT watched. Only
   *  each request's name and any post numbers or post addresses in its answer,
   *  never its contents. Copied by the creator for support. */
  log?: FacebookRequestNote[]
  /** SCOUT 1.52.1+: what the watch is doing and what it last saw, so a long
   *  wait says why. mode 'search' means the Facebook tab is closed and SCOUT
   *  is looking in the Group itself. */
  ctx?: {
    mode?: 'tab' | 'search'
    searchWhy?: 'closed' | 'stale' | 'not_in_tab' | ''
    started?: number
    searches?: number
    seeing?: {
      at?: number; dialog?: boolean; processing?: boolean; seen?: boolean; created?: boolean
      readFails?: number; asleep?: boolean; searching?: boolean; searches?: number; tabClosed?: boolean
      notInTab?: boolean; foundNoLink?: boolean; error?: string | null; nextAt?: number; why?: 'closed' | 'stale' | 'not_in_tab'
    } | null
  }
}

export interface FacebookRequestNote {
  /** Seconds since SCOUT filled the post; t2 is the last repeat's. */
  t: number
  t2?: number
  /** Facebook's own name for the request, or the upload place. */
  name: string
  len: number
  ids: string[]
  urls: string[]
  /** One of the names SCOUT already reads a new post from. */
  hit?: boolean
  /** Times it came, when it came again with nothing in it. */
  n?: number
}

/** The "What Facebook sent" text the creator copies for support. An empty or
 *  missing log says so in words, so it never reads like a clean run. */
export function facebookLogText(st: FacebookGroupPostStatus | null, scoutVersion?: string | null): string {
  const head = [
    `SCOUT ${scoutVersion || 'version unknown'}`,
    `Watch: ${st ? st.state : 'no answer from SCOUT'}${st?.url ? ` ${st.url}` : ''}${st?.via ? ` (found by ${st.via})` : ''}`,
  ]
  if (!st || !Array.isArray(st.log)) return [...head, 'No request log: this SCOUT does not record one (it needs 1.46.4 or later).'].join('\n')
  if (!st.log.length) return [...head, 'Request log is empty: Facebook\'s page sent nothing SCOUT could see.'].join('\n')
  const rows = st.log.map((e) => {
    const when = `+${e.t.toFixed(1)}s${e.n && e.n > 1 ? ` (x${e.n} to +${(e.t2 ?? e.t).toFixed(1)}s)` : ''}`
    const bits = [when, e.name, `${e.len}b`]
    if (e.hit) bits.push('[watched]')
    if (e.ids.length) bits.push(`ids: ${e.ids.join(', ')}`)
    if (e.urls.length) bits.push(`urls: ${e.urls.join(' ')}`)
    return bits.join('  ')
  })
  return [...head, `${st.log.length} requests:`, ...rows].join('\n')
}

// ONE MISSED ANSWER IS NOT THE END OF THE WATCH (Seb, 2026-10-15: "it does
// not want to post the group post into the page"). Every caller polls every
// few seconds, and a single check SCOUT did not answer in time (a busy
// Facebook tab, the MVP tab in the background) read as "SCOUT stopped
// watching", so the Page Reel never went out though SCOUT was still watching.
// A miss now reads as still watching until SCOUT has missed for 30 seconds
// in a row; then it is said as "unknown".
const groupWatchMisses = new Map<string, { since: number }>()
export const GROUP_WATCH_MISS_MS = 30_000
export async function getFacebookGroupPostStatus(watchId: string): Promise<FacebookGroupPostStatus> {
  const res = await sendToExtension<FacebookGroupPostStatus>({ type: 'MVP_FB_GROUP_POST_STATUS', watchId }, 8_000)
  if (res && res.state && res.state !== 'unknown') { groupWatchMisses.delete(watchId); return res }
  const miss = groupWatchMisses.get(watchId) ?? { since: Date.now() }
  groupWatchMisses.set(watchId, miss)
  return Date.now() - miss.since < GROUP_WATCH_MISS_MS ? { state: 'watching' } : { state: 'unknown' }
}

export interface PostCommentResult { ok: boolean; commentId?: string; already?: boolean; notPublic?: boolean; error?: string; detail?: string; steps?: string[] }

/**
 * Post a first comment as the creator, from a tab behind theirs, at no
 * YouTube quota (SCOUT 1.26.0+). Only as the video's own channel, only on a
 * public video, and never twice: a comment with the same words already on the
 * video is answered with its id.
 */
export async function requestPostComment(youtubeVideoId: string, text: string): Promise<PostCommentResult> {
  const res = await sendToExtension<PostCommentResult>({ type: 'MVP_YT_POST_COMMENT', youtubeVideoId, text }, 80_000)
  return res || { ok: false, error: 'timeout', detail: 'SCOUT did not answer' }
}

export async function requestPinComment(youtubeVideoId: string, commentId: string): Promise<PinCommentResult> {
  const res = await sendToExtension<PinCommentResult>({ type: 'MVP_YT_PIN_COMMENT', youtubeVideoId, commentId }, 95_000)
  return res || { ok: false, error: 'SCOUT did not answer. Is it installed and up to date?' }
}

/**
 * Ask SCOUT to pull the video's TRANSCRIPT from the user's own browser session.
 * The server can't reliably fetch captions (its IP is throttled, and the Data
 * API costs 200 quota units), and it can't reach the user's PRIVATE drafts at
 * all — but SCOUT can, because it opens the watch page inside the user's logged-
 * in YouTube session. The transcript then grounds the metadata generator so
 * titles reflect what the video actually says.
 *
 * Returns '' on any failure (extension missing, no captions yet on a still-
 * processing draft, timeout) — the caller simply omits `transcript` and the
 * server falls back to product-grounded, non-fabricated titles.
 */
export async function requestVideoTranscript(youtubeVideoId: string): Promise<string> {
  if (!youtubeVideoId) return ''
  const resp = await sendToExtension<{ ok?: boolean; transcript?: string; error?: string }>(
    { type: 'MVP_YT_TRANSCRIPT', youtubeVideoId },
    45000,
  )
  return resp?.ok && typeof resp.transcript === 'string' ? resp.transcript : ''
}

/** A TIMESTAMPED caption line as SCOUT reads it off YouTube's json3 track:
 *  `offset`/`duration` are in milliseconds (the server's normalizeCues detects
 *  the unit). This is what Clip Factory needs to cut real 15–30s windows. */
export interface VideoTranscriptCue { text: string; offset: number; duration: number }

/**
 * Ask SCOUT for the video's TIMESTAMPED transcript from the user's own browser
 * session. This is the reliable path for Clip Factory: YouTube throttles MVP's
 * datacenter IP (so the server-side scraper and audio ingest fail a lot), but
 * SCOUT reads the caption track from the watch page in the creator's logged-in
 * session — even for private/unlisted drafts — and now keeps the per-line
 * timings the planner needs.
 *
 * Returns [] on any failure (extension missing, no captions, timeout) so the
 * caller just falls back to the server transcript pipeline — no regression.
 */
export async function requestVideoTranscriptCues(youtubeVideoId: string): Promise<VideoTranscriptCue[]> {
  if (!youtubeVideoId) return []
  const resp = await sendToExtension<{ ok?: boolean; cues?: VideoTranscriptCue[]; error?: string }>(
    { type: 'MVP_YT_TRANSCRIPT', youtubeVideoId },
    45000,
  )
  return resp?.ok && Array.isArray(resp.cues) ? resp.cues : []
}

/** One Amazon Influencer video harvested from the user's Manage Content page
 *  (their logged-in session). `asin` is the product the video is attached to,
 *  parsed from the vdp URL — lets MVP match a video to a post reliably. */
export interface AmazonVideo {
  vdpUrl: string
  asin: string | null
  title?: string
}

/** What the harvester saw — surfaced so a 0-result is debuggable (which page it
 *  landed on, signed-in state, how many /vdp/ references existed). */
export interface AmazonScanDiag {
  url?: string
  title?: string
  htmlLen?: number
  anchorCount?: number
  vdpAnchorCount?: number
  vdpHtmlHits?: number
  vdpHtmlMatched?: number
}

export type AmazonScanResult =
  | { ok: true; videos: AmazonVideo[]; signedOut?: boolean; diag?: AmazonScanDiag }
  | { ok: false; error: 'not-installed' | 'scan-failed' | 'timeout' | string; diag?: AmazonScanDiag }

/**
 * Ask the extension to read the user's Amazon Manage Content page and return
 * every uploaded video + the product ASIN it's attached to. Best-effort:
 * resolves, never throws. Used by the "Share with brand" modal to find the
 * creator's real Amazon video link for a post (matched by ASIN).
 */
export async function requestAmazonVideos(): Promise<AmazonScanResult> {
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; videos?: AmazonVideo[]; signedOut?: boolean; error?: string; diag?: AmazonScanDiag }>(
    { type: 'MVP_AMZ_SCAN' },
    120000,
  )
  if (!resp) return { ok: false, error: 'timeout' }
  if (resp.ok && Array.isArray(resp.videos)) {
    const videos = resp.videos.filter(v => v && typeof v.vdpUrl === 'string')
    return { ok: true, videos, signedOut: resp.signedOut, diag: resp.diag }
  }
  return { ok: false, error: resp.error || 'scan-failed', diag: resp.diag }
}

/** Result of the OINK-piggyback scan: open the product page for an ASIN and
 *  read the creator's video link OINK injects there. `oinkDetected` lets the
 *  app recommend OINK when it isn't installed. */
export interface AmazonVideoForAsinResult {
  ok: boolean
  video?: AmazonVideo | null
  oinkDetected?: boolean
  /** Amazon's native "Content Made" label was on the page (true even without
   *  OINK). Lets the app say "video exists but link unreadable" vs "no video". */
  contentMadeSeen?: boolean
  signedOut?: boolean
  /** Where SCOUT read the page: a background tab (1.21.19+), or a visible one
   *  because Amazon would not show the link in the background. Absent from an
   *  older SCOUT, which always used a visible tab. */
  mode?: 'background' | 'foreground'
  /** Set on the one lookup where SCOUT found it had to use a visible tab. */
  switchedToForeground?: boolean
  error?: string
}

/**
 * Find the creator's Amazon video for ONE product by ASIN, by piggybacking on
 * OINK: the extension opens the product page (their logged-in session), waits
 * for OINK to inject its "Content Made" /vdp/ link, and returns it. Best-effort.
 */
export async function requestAmazonVideoForAsin(asin: string): Promise<AmazonVideoForAsinResult> {
  if (!asin) return { ok: false, error: 'no-asin' }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; video?: AmazonVideo | null; oinkDetected?: boolean; contentMadeSeen?: boolean; signedOut?: boolean; mode?: 'background' | 'foreground'; switchedToForeground?: boolean; error?: string }>(
    { type: 'MVP_AMZ_SCAN', asin },
    // A lookup that has to confirm in a visible tab does two page reads.
    90000,
  )
  if (!resp) return { ok: false, error: 'timeout' }
  if (resp.ok) {
    return { ok: true, video: resp.video ?? null, oinkDetected: !!resp.oinkDetected, contentMadeSeen: !!resp.contentMadeSeen, signedOut: resp.signedOut, mode: resp.mode, switchedToForeground: resp.switchedToForeground }
  }
  return { ok: false, error: resp.error || 'scan-failed' }
}

/** SCOUT reads Amazon video pages by fetch from the creator's own connection,
 *  with no tab (1.21.20+). The fallback when Amazon robot-checks MVP's server.
 *  `error: 'needs-update'` from an older SCOUT that does not know the message. */
export async function requestVdpReads(ids: string[]): Promise<{ ok: boolean; results?: Array<{ id: string; state: string; asins?: string[] }>; stoppedBlocked?: boolean; error?: string }> {
  const st = await getScoutStatus()
  if (!st.installed) return { ok: false, error: 'not-installed' }
  // An older SCOUT does not answer this message at all, so ask its version
  // first rather than wait out the timeout.
  if (_cmpVersion(st.version, '1.21.20') < 0) return { ok: false, error: 'needs-update' }
  const resp = await sendToExtension<{ ok?: boolean; results?: Array<{ id: string; state: string; asins?: string[] }>; stoppedBlocked?: boolean; error?: string }>(
    { type: 'MVP_AMZ_VDP', ids }, 180000,
  )
  if (!resp) return { ok: false, error: 'timeout' }
  if (resp.ok && Array.isArray(resp.results)) return { ok: true, results: resp.results, stoppedBlocked: !!resp.stoppedBlocked }
  return { ok: false, error: resp.error || 'needs-update' }
}

/** The creator's own video file, fetched by SCOUT from YouTube Studio in
 *  their signed-in browser and uploaded straight to MVP (1.21.22+).
 *  `error`: 'not-installed', 'needs-update', 'signed-out', 'not-your-video',
 *  'no-download-url', 'too-large', 'download-blocked', 'timeout', or an
 *  HTTP step ('studio-http-…', 'download-http-…', 'upload-http-…'). */
export async function requestStudioVideoFile(videoId: string, uploadUrl: string, maxBytes: number): Promise<{ ok: boolean; bytes?: number; error?: string }> {
  const st = await getScoutStatus()
  if (!st.installed) return { ok: false, error: 'not-installed' }
  if (_cmpVersion(st.version, '1.21.22') < 0) return { ok: false, error: 'needs-update' }
  const resp = await sendToExtension<{ ok?: boolean; bytes?: number; error?: string }>(
    { type: 'MVP_STUDIO_VIDEO_FILE', videoId, uploadUrl, maxBytes }, 295000,
  )
  if (!resp) return { ok: false, error: 'timeout' }
  return { ok: !!resp.ok, bytes: resp.bytes, error: resp.error }
}

/** What SCOUT read from an Amazon Live replay page (1.22.1+): the stream
 *  addresses the player loaded, the products on the page, and the length. */
export type LiveReplayRead = {
  ok: boolean; streams?: string[]; asins?: string[]; title?: string; durationSec?: number | null; url?: string; error?: string
}
export async function requestLiveReplay(url: string): Promise<LiveReplayRead> {
  const st = await getScoutStatus()
  if (!st.installed) return { ok: false, error: 'not-installed' }
  if (_cmpVersion(st.version, '1.22.1') < 0) return { ok: false, error: 'needs-update' }
  const resp = await sendToExtension<LiveReplayRead>({ type: 'MVP_AMZ_LIVE_REPLAY', url }, 95000)
  if (!resp) return { ok: false, error: 'timeout' }
  return resp
}

/** One product's answer from a live Amazon store, read by SCOUT with fetch
 *  and no tab (1.21.21+). `localAsin` is the same product under that store's
 *  own ASIN, found by brand and model or name and confirmed on its page. */
export interface StoreCheckAnswer { asin: string; status: 'found' | 'not-listed' | 'unknown'; searched?: boolean; localAsin?: string | null; how?: string | null; detail?: string | null }

/** Liftoff's countries step, for a store no server can check (Australia).
 *  `error`: 'not-installed', 'needs-update', 'intl-permission-needed' (the
 *  popup's International Amazon switch is off) or 'timeout'. */
export async function requestStoreCheck(domain: string, items: Array<{ asin: string; brand?: string | null; title?: string | null; model?: string | null }>): Promise<{ ok: boolean; results?: StoreCheckAnswer[]; blocked?: boolean; error?: string }> {
  const st = await getScoutStatus()
  if (!st.installed) return { ok: false, error: 'not-installed' }
  if (_cmpVersion(st.version, '1.21.21') < 0) return { ok: false, error: 'needs-update' }
  const resp = await sendToExtension<{ ok?: boolean; results?: StoreCheckAnswer[]; blocked?: boolean; error?: string }>(
    { type: 'MVP_AMZ_STORE_CHECK', domain, items }, 175000,
  )
  if (!resp) return { ok: false, error: 'timeout' }
  if (resp.ok && Array.isArray(resp.results)) return { ok: true, results: resp.results, blocked: !!resp.blocked }
  return { ok: false, error: resp.error || 'check-failed' }
}

/** Product details SCOUT scraped off the Amazon product page (in the user's
 *  own browser / residential IP — the request Amazon doesn't block). Used as a
 *  fallback when the server-side scrape is blocked. */
export interface ScrapedAmazonProduct {
  asin: string
  title: string
  bullets: string[]
  description: string
  price: string | null
  rating: string | null
  imageUrl: string | null
  images: string[]
}

/** One Amazon review as SCOUT read it (1.58.0): its stars and words only. */
export interface AmazonReview { stars: number | null; title: string; body: string }

/** The buyers' words for Video Scripts (SCOUT 1.58.0): the reviews the
 *  product page shows, Amazon's "Customers say" summary and its topics, and
 *  the critical reviews, with why those are missing when they are. */
export interface AmazonReviews {
  onPage: AmazonReview[]
  critical: AmazonReview[]
  customersSay: string
  aspects: string[]
  criticalWhy: 'signed-out' | 'captcha' | 'none-shown' | 'not-read' | null
}

export interface AmazonProductResult {
  ok: boolean
  product?: ScrapedAmazonProduct | null
  signedOut?: boolean
  captcha?: boolean
  error?: string
  /** Only when asked for, and only from SCOUT 1.58.0 or later. */
  reviews?: AmazonReviews | null
}

/**
 * Fetch an Amazon product's details by ASIN through the extension — it opens
 * amazon.com/dp/<ASIN> in the user's logged-in browser and reads the title,
 * bullets, description, price, rating and images off the rendered page. This
 * succeeds where the server scrape fails because the request comes from a real
 * residential IP, not a datacenter. Best-effort: resolves, never throws.
 */
export async function requestAmazonProduct(asin: string, opts: { reviews?: boolean } = {}): Promise<AmazonProductResult> {
  if (!asin) return { ok: false, error: 'no-asin' }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; product?: ScrapedAmazonProduct | null; signedOut?: boolean; captcha?: boolean; error?: string; reviews?: AmazonReviews | null }>(
    { type: 'MVP_AMZ_PRODUCT', asin, ...(opts.reviews ? { reviews: true } : {}) },
    opts.reviews ? 110000 : 60000,
  )
  if (!resp) return { ok: false, error: 'timeout' }
  if (resp.ok) return { ok: true, product: resp.product ?? null, signedOut: resp.signedOut, captcha: resp.captcha, reviews: resp.reviews ?? null }
  return { ok: false, error: resp.error || 'scan-failed' }
}

/** Whether an ASIN is listed on a given Amazon marketplace, read by SCOUT from
 *  the real /dp page in the creator's own session. `status`:
 *   - 'found'      — the product page rendered (definitively listed there)
 *   - 'not-listed' — Amazon's 404 / "couldn't find that page"
 *   - 'unknown'    — captcha, sign-in redirect, unreadable, or SCOUT absent */
export type AmazonAsinCheckStatus = 'found' | 'not-listed' | 'unknown'

/**
 * Video Launchpad geo check for marketplaces Keepa can't answer (e.g.
 * amazon.com.au — Keepa dropped Australia). MVP's server-side /dp probe gets
 * blocked from datacenter IPs; SCOUT reads the page in the creator's own
 * logged-in browser on a residential IP, so the answer is reliable. Best-effort:
 * resolves { status:'unknown' } when SCOUT isn't installed so the caller just
 * leaves the geo "Not confirmed".
 */
export async function requestAmazonAsinCheck(asin: string, domain: string): Promise<{ ok: boolean; status: AmazonAsinCheckStatus; error?: string }> {
  const a = (asin || '').toUpperCase()
  const d = String(domain || '').trim()
  if (!/^[A-Z0-9]{10}$/.test(a)) return { ok: false, status: 'unknown', error: 'no-asin' }
  if (!d) return { ok: false, status: 'unknown', error: 'no-domain' }
  if (!(await isExtensionAvailable())) return { ok: false, status: 'unknown', error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; status?: AmazonAsinCheckStatus; error?: string }>(
    { type: 'MVP_AMZ_ASIN_CHECK', asin: a, domain: d },
    45000,
  )
  if (!resp) return { ok: false, status: 'unknown', error: 'timeout' }
  const status: AmazonAsinCheckStatus = resp.status === 'found' || resp.status === 'not-listed' ? resp.status : 'unknown'
  return { ok: !!resp.ok, status, error: resp.error }
}

/** SCOUT's local-ASIN resolution for a marketplace where the source ASIN isn't
 *  listed. `asin` is a confident brand+title match (or null when none cleared
 *  the bar); `error` distinguishes not-installed / intl-permission-needed /
 *  amazon-blocked so the UI can guide the creator. */
export interface ResolveLocalAsinResult {
  ok: boolean
  asin?: string | null
  title?: string | null
  image?: string | null
  confidence?: number
  reason?: string
  error?: string
}

/**
 * Find a product's LOCAL ASIN in a marketplace (e.g. amazon.de) when the US ASIN
 * isn't listed there — the same product is often relisted under a different code
 * abroad. SCOUT searches by brand + title in the creator's own signed-in session
 * and returns the best confident match. Best-effort: resolves { asin:null } when
 * nothing matches confidently, so the caller can offer a manual paste field.
 * Non-US needs the popup's "International Amazon" permission.
 */
export async function requestResolveLocalAsin(opts: { brand?: string | null; title: string; sourceAsin: string; domain: string }): Promise<ResolveLocalAsinResult> {
  const title = (opts.title || '').trim()
  const domain = String(opts.domain || '').trim()
  if (!title) return { ok: false, error: 'no-title' }
  if (!domain) return { ok: false, error: 'no-domain' }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<ResolveLocalAsinResult>(
    { type: 'MVP_AMZ_RESOLVE_ASIN', brand: opts.brand || '', title, sourceAsin: (opts.sourceAsin || '').toUpperCase(), domain },
    65000,
  )
  if (!resp) return { ok: false, error: 'timeout' }
  return {
    ok: !!resp.ok,
    asin: resp.asin && /^[A-Z0-9]{10}$/i.test(resp.asin) ? resp.asin.toUpperCase() : null,
    title: resp.title ?? null,
    image: resp.image ?? null,
    confidence: resp.confidence,
    reason: resp.reason,
    error: resp.error,
  }
}

/** Product details SCOUT scraped off a NON-Amazon store page (Walmart, Target,
 *  Best Buy, …). Read from JSON-LD / Open Graph in the user's own browser, so
 *  it works where MVP's server scrape is IP-blocked. `sourceUrl` echoes the page
 *  actually read (after any redirect). */
export interface ScrapedProduct {
  title: string
  description: string
  bullets: string[]
  brand: string | null
  price: string | null
  rating: string | null
  imageUrl: string | null
  images: string[]
  sourceUrl?: string
}

export interface ScrapeUrlResult {
  ok: boolean
  product?: ScrapedProduct | null
  /** Structured reasons the UI maps to guidance: 'not-installed' (SCOUT absent),
   *  'store-not-supported' (host outside SCOUT's allowed retailer list),
   *  'permission-needed' (the retail hosts are optional — the user must flip
   *  "Read non-Amazon products" on in the SCOUT popup), 'no-result' (page read
   *  but no product data), 'timeout'. */
  error?: string
  diag?: Record<string, unknown>
}

/**
 * Ask SCOUT to open ANY supported store URL (Walmart, Target, etc.) in the
 * user's own browser and read its product data — the workaround for stores that
 * block MVP's datacenter-IP server scrape. Best-effort: resolves, never throws;
 * returns { ok:false, error:'not-installed' } when SCOUT isn't present so the
 * caller can fall back to URL-slug name + web-search research.
 */
export async function requestScrapeUrl(url: string): Promise<ScrapeUrlResult> {
  if (!url) return { ok: false, error: 'no-url' }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; product?: ScrapedProduct | null; error?: string; diag?: Record<string, unknown> }>(
    { type: 'MVP_SCRAPE_URL', url },
    70000,
  )
  if (!resp) return { ok: false, error: 'timeout' }
  if (resp.ok) return { ok: true, product: resp.product ?? null, diag: resp.diag }
  return { ok: false, error: resp.error || 'scan-failed', diag: resp.diag }
}

/** One product SCOUT found + deep-checked from an Amazon search (Product Finder). */
export interface FinderProduct {
  asin: string
  title: string
  price: string | null
  image: string | null
  rating: string | null
  reviews?: number | null
  monthlySales: number | null
  carouselPos: 'top' | 'bottom' | 'none' | null
  hasVideo?: boolean
  marketplace?: string
}

export interface ProductSearchResult {
  ok: boolean
  products?: FinderProduct[]
  scanned?: number    // how many products were deep-checked
  totalFound?: number // how many appeared in Amazon's search
  blocked?: boolean   // Amazon rate-limited us mid-scan — results are partial
  /** Why deep-checked candidates dropped (card = failed price/rating/reviews
   *  before any deep check). */
  drops?: { card: number; sales: number; carousel: number; rating: number; unreadable: number }
  /** ASINs deep-checked this call (pass or fail) — pass back as excludeAsins
   *  on the next wave so it digs deeper into the pool. */
  checkedAsins?: string[]
  /** True when every gated candidate in the search pool has been checked —
   *  further waves won't find more. */
  poolExhausted?: boolean
  error?: string
}

/**
 * Product Finder: ask SCOUT to run an Amazon keyword search in the user's own
 * browser, deep-check each result (monthly sales + carousel-video position), and
 * return the ones that pass the rules — the live, in-MVP alternative to a
 * third-party product database. Slow (a /dp visit per product), so a long
 * timeout. Best-effort: resolves, never throws.
 */
export async function requestProductSearch(
  query: string,
  rules: {
    minSales?: number; mustVideo?: boolean; maxResults?: number; priceMin?: number; priceMax?: number
    minRating?: number; minReviews?: number
    /** us (default) | ca | uk | au — non-US needs the popup's International toggle. */
    marketplace?: string
    /** ASINs already deep-checked in earlier waves — skipped so this wave digs deeper. */
    excludeAsins?: string[]
  },
): Promise<ProductSearchResult> {
  if (!query.trim()) return { ok: false, error: 'no-query' }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<ProductSearchResult>(
    { type: 'MVP_PRODUCT_SEARCH', query, opts: rules },
    430000,
  )
  if (!resp) return { ok: false, error: 'timeout' }
  if (resp.ok) return { ok: true, products: resp.products ?? [], scanned: resp.scanned, totalFound: resp.totalFound, blocked: resp.blocked, drops: resp.drops, checkedAsins: resp.checkedAsins, poolExhausted: resp.poolExhausted }
  return { ok: false, error: resp.error || 'search-failed', products: resp.products ?? [], blocked: resp.blocked }
}

export interface FindCampaignResult {
  ok: boolean
  found?: boolean
  status?: 'opportunity' | 'active' | 'completed' | null // which CC tab it was found in
  campaignId?: string | null   // the CC campaign id (amzn1.campaign.…) read off the card
  detailsUrl?: string | null
  campaignName?: string | null
  brand?: string | null
  commissionPct?: number | null
  endsAt?: string | null
  scanned?: number    // how many result cards the ASIN search rendered
  total?: number      // how many campaigns Amazon's search returned
  error?: string
  // What SCOUT saw per tab (cards seen, brands, whether it matched) — surfaced in
  // the UI so a miss is diagnosable instead of a silent "couldn't find it".
  diag?: FindCampaignDiag | null
}

export interface FindCampaignDiag {
  wantBrand?: string | null
  program?: string | null
  tabs?: Array<{ status: string; cards: number; searched?: boolean; brands?: string[]; matched?: boolean }>
}

/**
 * Live "is this product a Creator Connections campaign?" lookup. SCOUT SEARCHES
 * THE CC GRID BY THE ASIN (Amazon's CC search matches ASINs) — an exact query
 * returns that product's campaign card if one exists, so there's no keyword
 * guessing or per-card ASIN resolution. Returns the campaign id + details URL so
 * the caller can show it and auto-send a brand message. Used by the Product
 * Finder's "Check CC" / Message flow. Best-effort: resolves, never throws.
 * (The `query` param is unused now — kept for call-site compatibility.)
 */
export async function requestFindCampaign(query: string, asin: string, brand?: string | null, campaignIds?: string[] | null): Promise<FindCampaignResult> {
  if (!/^[A-Za-z0-9]{10}$/.test(asin || '')) return { ok: false, error: 'no-asin' }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<{
    ok?: boolean; found?: boolean; status?: 'opportunity' | 'active' | 'completed' | null
    campaignId?: string | null; detailsUrl?: string | null; campaignName?: string | null
    brand?: string | null; commissionPct?: number | null; endsAt?: string | null
    scanned?: number; total?: number; error?: string; diag?: FindCampaignDiag | null
    // brand + campaignIds from our catalog let SCOUT match the exact campaign
  }>({ type: 'MVP_CC_FIND', query: query || '', asin, brand: brand || null, campaignIds: campaignIds || null }, 240000)
  if (!resp) return { ok: false, error: 'timeout' }
  if (resp.ok) {
    return {
      ok: true, found: !!resp.found,
      status: resp.status ?? null,
      campaignId: resp.campaignId ?? null,
      detailsUrl: resp.detailsUrl ?? null,
      campaignName: resp.campaignName ?? null,
      brand: resp.brand ?? null,
      commissionPct: resp.commissionPct ?? null,
      endsAt: resp.endsAt ?? null,
      scanned: resp.scanned, total: resp.total,
      diag: resp.diag ?? null,
    }
  }
  return { ok: false, error: resp.error || 'find-failed', diag: resp.diag ?? null }
}

export interface CampaignMatch {
  asin: string
  campaignId: string | null    // the CC campaign id (amzn1.campaign.…) read off the card
  detailsUrl: string | null
  campaignName: string | null
  brand: string | null
  commissionPct: number | null
}
export interface CcMatchResult {
  ok: boolean
  matches?: CampaignMatch[]
  scanned?: number
  total?: number
  error?: string
}

/**
 * "Check all CC" — batch version of requestFindCampaign. SCOUT searches the CC
 * grid by EACH ASIN in turn (same rule as the single check) and returns which
 * products have a campaign, each with its campaign id + details URL. Paced
 * between searches to stay under Amazon's rate limits, and capped, so a long
 * list can't run away. Slow (one CC search per product), so a long timeout.
 * (The `keyword` param is unused now — kept for call-site compatibility.)
 * Best-effort: resolves, never throws.
 */
export async function requestCcMatch(keyword: string, asins: string[]): Promise<CcMatchResult> {
  const clean = Array.from(new Set((asins || []).map((a) => String(a || '').trim().toUpperCase()).filter((a) => /^[A-Z0-9]{10}$/.test(a))))
  if (clean.length === 0) return { ok: true, matches: [] }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; matches?: CampaignMatch[]; scanned?: number; total?: number; error?: string }>(
    { type: 'MVP_CC_MATCH', keyword: keyword || '', asins: clean },
    310000,
  )
  if (!resp) return { ok: false, error: 'timeout' }
  if (resp.ok) return { ok: true, matches: resp.matches ?? [], scanned: resp.scanned, total: resp.total }
  return { ok: false, error: resp.error || 'match-failed' }
}

/**
 * MVP Smart Scan — SCOUT sweeps the whole Affiliate+ opportunities grid and
 * applies the MVP rulebook (lib/cc-smart-rules.ts, sent along so the extension
 * never carries its own copy of the numbers), deep-checking the best candidates
 * for price / monthly units / rating / video-carousel placement. Returns raw
 * matches; the app re-gates + scores them. Slow by design (paced deep-checks),
 * so a very long timeout. Best-effort: resolves, never throws.
 */
export interface CcSmartScanResult {
  ok: boolean
  matches?: import('./cc-smart-rules').SmartScanMatch[]
  /** SCOUT 1.41.6+: every campaign id seen on the grid (up to 200), passing
   *  the rulebook or not. What proves Creator Connections access. */
  seenIds?: string[]
  stats?: import('./cc-smart-rules').SmartScanStats & { truncated?: boolean }
  foreground?: boolean
  error?: string
}
/** One catalog campaign the app hands SCOUT to verify by ASIN. */
export interface CatalogCandidate {
  campaignId: string | null
  campaignName: string | null
  brand: string | null
  asin: string
  detailsUrl?: string | null
  commissionPct: number | null
  endsAt: string | null
  daysLeft: number | null
}
export interface CcVerifyResult {
  ok: boolean
  results?: import('./cc-smart-rules').SmartScanMatch[]
  deepChecked?: number
  blocked?: boolean
  drops?: { unreadable: number; price: number; sales: number; rating: number; carousel: number; category: number }
  error?: string
}
/**
 * Catalog-first "Campaigns ON": the app pre-filters the shared CC catalog
 * (commission / runway / avoid-list — instant SQL) and hands SCOUT this
 * shortlist to live-verify by ASIN (price / units / rating / carousel) straight
 * on each /dp — no Creator Connections grid. Returns the passers with live
 * signals so the app can score + rank. Best-effort: resolves, never throws.
 */
export async function requestCcVerify(
  candidates: CatalogCandidate[],
  rules: import('./cc-smart-rules').CcSmartRules & { wantPassers?: number },
): Promise<CcVerifyResult> {
  if (!candidates.length) return { ok: true, results: [] }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<CcVerifyResult>({ type: 'MVP_CC_VERIFY', candidates, rules }, 430000)
  if (!resp) return { ok: false, error: 'timeout' }
  return resp
}

export async function requestCcSmartScan(
  rules: import('./cc-smart-rules').CcSmartRules,
  /** Optional focus keyword — drives Amazon's own CC search first so the sweep
   *  covers the FULL catalog matching it and the deep-check budget concentrates
   *  on that niche. Empty = whole opportunities grid. */
  keyword?: string,
): Promise<CcSmartScanResult> {
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<CcSmartScanResult>(
    { type: 'MVP_CC_SMART', rules, keyword: (keyword || '').trim().slice(0, 80) },
    430000,
  )
  if (!resp) return { ok: false, error: 'timeout' }
  return resp
}

/** A raw Creator Connections campaign row as scraped by the extension. All
 *  filtering / ranking happens in the app — this is the unfiltered harvest. */
export interface ScoutedCampaign {
  asin: string
  campaignName?: string
  brand?: string
  epc?: string            // display string, e.g. "Up to $0.38"
  epcValue?: number | null
  endsAt?: string | null
  price?: string | null
  priceValue?: number | null
  rating?: string | null
  budget?: string | null  // "Low" | "Medium" | "High"
  image?: string | null
}

/** Why a scan returned what it did — surfaced so a 0 result explains itself. */
export interface ScoutDiag {
  url: string
  title: string
  gridFound: boolean
  ariaLabelCount: number
  asinCellCount: number
  signedOut: boolean
  /** EPC scan extras (Sponsored Products path). */
  sponsored?: boolean
  asinNodes?: number
  parsed?: number
}

export type ScoutResult =
  | { ok: true; campaigns: ScoutedCampaign[]; diag?: ScoutDiag | null }
  | { ok: false; error: ScoutError; diag?: ScoutDiag | null }

/** Structured failure reasons the EPC page maps to guidance copy. */
export type ScoutError =
  | 'not-installed'            // extension absent / didn't ping
  | 'no-cc-tab'                // user isn't on a Creator Connections tab
  | 'content-script-unreachable' // CC tab open but needs a reload
  | 'scan-failed'              // grid not found / Amazon layout changed
  | 'timeout'

/**
 * Ask the extension to scrape the user's ALREADY-OPEN Creator Connections tab
 * (we never open one — they must be on the opportunities/EPC view). Returns the
 * raw campaign rows for in-app filtering, or a structured error. Best-effort:
 * resolves, never throws.
 */
export async function scoutCreatorConnections(): Promise<ScoutResult> {
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; campaigns?: ScoutedCampaign[]; error?: string; diag?: ScoutDiag | null }>(
    { type: 'MVP_CC_SCAN' },
    150000, // deep grid-scroll harvest on a huge list; in-page scroll self-limits to ~95s
  )
  if (!resp) return { ok: false, error: 'timeout' }
  if (resp.ok && Array.isArray(resp.campaigns)) return { ok: true, campaigns: resp.campaigns, diag: resp.diag ?? null }
  const e = (resp.error || 'scan-failed') as ScoutError
  return { ok: false, error: e }
}

/** One scheduled video as SCOUT read it from YouTube Studio's Content list. */
export interface StudioScheduledVideo {
  videoId: string
  title: string
  publishAt: string // ISO
}

export interface StudioScheduleResult {
  ok: boolean
  videos: StudioScheduledVideo[]
  error?: string
  // Diagnostics from the Studio scrape (ytcfg presence, HTTP status, counts) —
  // surfaced so we can tune the unofficial-endpoint shape without guessing.
  debug?: Record<string, unknown>
}

/**
 * Ask SCOUT to read the user's YouTube Studio Content list and return EVERY
 * scheduled video with its publish date. This is the only complete source on
 * large channels — the public Data API truncates the uploads playlist (~2,575)
 * and caps search (~500), missing most scheduled videos. SCOUT opens a
 * background Studio tab and calls Studio's own internal list endpoint with the
 * user's session. Best-effort: resolves, never throws.
 */
export async function requestStudioSchedule(): Promise<StudioScheduleResult> {
  if (!(await isExtensionAvailable())) return { ok: false, videos: [], error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; videos?: StudioScheduledVideo[]; error?: string; debug?: Record<string, unknown> }>(
    { type: 'MVP_STUDIO_SCHEDULE' },
    120000, // opening Studio + paginating the internal API can take a while
  )
  if (!resp) return { ok: false, videos: [], error: 'timeout' }
  if (resp.ok && Array.isArray(resp.videos)) return { ok: true, videos: resp.videos, debug: resp.debug }
  return { ok: false, videos: [], error: resp.error || 'scan-failed', debug: resp.debug }
}

/** One video as SCOUT read it from YouTube Studio's Content list — the whole
 *  library, quota-free. status mirrors the app's privacyStatus (a scheduled
 *  video is 'private' with publishAt set). Feeds the Co-Pilot draft list. */
export interface StudioVideo {
  videoId: string
  title: string
  status: 'public' | 'unlisted' | 'private'
  publishedAt: string      // ISO, only meaningful for public
  publishAt: string | null // ISO when scheduled
  thumbnailUrl: string
}

export interface StudioVideosResult {
  ok: boolean
  videos: StudioVideo[]
  error?: string
  debug?: Record<string, unknown>
}

/**
 * Ask SCOUT to read the user's ENTIRE YouTube Studio video library (drafts,
 * private, scheduled, unlisted, public) via Studio's own internal endpoint —
 * completely free of the YouTube Data API daily quota (it runs in the user's
 * logged-in Studio session, not through our OAuth project). MVP uses this to
 * populate the Co-Pilot draft list without spending quota, falling back to the
 * Data API only when SCOUT isn't installed. Best-effort: resolves, never throws.
 */
export async function requestStudioVideos(): Promise<StudioVideosResult> {
  if (!(await isExtensionAvailable())) return { ok: false, videos: [], error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; videos?: StudioVideo[]; error?: string; debug?: Record<string, unknown> }>(
    { type: 'MVP_STUDIO_VIDEOS' },
    120000, // opening Studio + paginating the internal API can take a while
  )
  if (!resp) return { ok: false, videos: [], error: 'timeout' }
  if (resp.ok && Array.isArray(resp.videos)) return { ok: true, videos: resp.videos, debug: resp.debug }
  return { ok: false, videos: [], error: resp.error || 'scan-failed', debug: resp.debug }
}

/** One step of the Studio "finish" pass (monetization / endscreen). `ok` means
 *  SCOUT completed the step; `partial` means it got the user most of the way
 *  (e.g. opened the end-screen import) but a manual click remains. `debug`
 *  carries the controls it saw so unofficial-UI selectors are easy to tune. */
export interface StudioFinishStep {
  step: string
  ok: boolean
  certOk?: boolean
  partial?: boolean
  /** Step didn't apply to this channel (e.g. monetization on a non-monetized
   *  channel) — render as a neutral note, not a failure. */
  skipped?: boolean
  /** SCOUT stopped before this step, so it was not attempted. Counts as not
   *  done: a run that stopped at the disclosure did not do the rest. */
  notReached?: boolean
  detail?: string
  error?: string
  /** What Studio showed AFTER the click, read off the page again. The only
   *  thing a tick on screen is allowed to be based on. */
  readBack?: Record<string, unknown>
  debug?: Record<string, unknown>
}

export interface StudioFinishResult {
  ok: boolean
  steps: StudioFinishStep[]
  error?: string
  /** Which route Studio took: 'draft' (the Edit draft modal, walked page by
   *  page), 'video' (an uploaded video's own panels), or 'unknown' when Studio
   *  showed neither. */
  path?: 'draft' | 'video' | 'unknown'
}

/** What SCOUT does on the Visibility page of a draft. 'keep' leaves the draft
 *  alone; 'schedule' needs `publishAt` (ISO). Ignored for a video that is not a
 *  draft: those are scheduled through the YouTube API instead. */
export type StudioVisibility =
  | { mode: 'keep' }
  | { mode: 'public' | 'private' | 'unlisted' }
  | { mode: 'schedule'; publishAt: string }

/** Which Studio-only actions the user opted into. */
export interface StudioFinishOpts {
  /** Details page: paid-promotion ✓, AI-use = No, embedding on, and set
   *  "Publish to subscriptions feed & notify subscribers" to `notifySubscribers`. */
  details: boolean
  monetize: boolean
  selfCert: boolean
  endScreen: boolean
  /** Whether SCOUT should leave the subscriber notification ON (true) or off
   *  (false/undefined). Mirrors the API publish path's Yes/No choice. */
  notifySubscribers?: boolean
  /** The channel that OWNS the video. Pass it whenever you know it: Studio is
   *  opened channel-scoped, so a creator with more than one channel doesn't land
   *  on Studio's generic error page (which silently failed every step). */
  channelId?: string | null
  /** Tag the reviewed product on the video via YouTube Shopping's "Tag products"
   *  flow (only works for enrolled creators). Requires `productUrl`. */
  tagProduct?: boolean
  /** The product link SCOUT pastes into the Tag-products search box. */
  productUrl?: string
  /** The Amazon product page for the video's ASIN, tried first when tagging:
   *  YouTube resolves it to the product more often than a short link. */
  amazonUrl?: string
  /** The product's name. When given, SCOUT only tags a result whose name
   *  shares words with it, and says so when the top result does not. */
  productTitle?: string
  /** Drafts only: a schedule Studio will not take is saved Private instead,
   *  so the video leaves draft and MVP sets the time (Liftoff's own drafts). */
  privateIfScheduleFails?: boolean
  /** Drafts only: the last page of the modal. See StudioVisibility. */
  visibility?: StudioVisibility
  /** Run from Liftoff's background tab: Studio opens behind, never in front,
   *  and SCOUT does not switch back to the calling tab afterwards. */
  background?: boolean
}

export interface LiftoffAutoState {
  ok: boolean
  on: boolean
  /** What the last background run did: opened, waiting, all-done,
   *  signed-out, timed-out, could-not-open. */
  lastRun: string | null
  lastRunAt: number | null
  /** False on a SCOUT without the alarms permission (older than 1.21.0). */
  hasAlarms: boolean
  /** Why SCOUT said no: 'bad-origin', or 'no-reply' when it did not answer. */
  error?: string
}

/**
 * Ask SCOUT to keep Liftoff running in the background (or to stop). SCOUT
 * wakes itself every few minutes while Chrome is open and, when no Liftoff tab
 * is open, opens one pinned in the background to finish the Studio steps and
 * the Amazon uploads. Resolves null when SCOUT did not answer.
 */
export async function setLiftoffAuto(on: boolean, inMinutes?: number): Promise<LiftoffAutoState | null> {
  if (!(await isExtensionAvailable())) return null
  const r = await sendToExtension<LiftoffAutoState>({ type: 'MVP_LIFTOFF_AUTO', on, inMinutes }, 6000)
  // NO ANSWER IS AN ANSWER: a SCOUT older than 1.21.0 does not know this
  // message, and "On" must not be shown over a switch that did nothing.
  return r && typeof r === 'object' ? r : { ok: false, on: false, lastRun: null, lastRunAt: null, hasAlarms: false, error: 'no-reply' }
}

/** The background tab is finished for now: SCOUT closes it and decides when
 *  to look again. `signature` is a short fingerprint of what is still pending,
 *  so SCOUT can wait longer when nothing has moved. */
/** The background tab is still working: SCOUT pushes its close back by
 *  fifteen minutes. A tab that stops saying so is closed. */
export async function liftoffAlive(): Promise<void> {
  await sendToExtension({ type: 'MVP_LIFTOFF_ALIVE' }, 4000)
}

export async function liftoffDone(more: boolean, signature: string, nextInMinutes = 5): Promise<void> {
  await sendToExtension({ type: 'MVP_LIFTOFF_DONE', more, signature, nextInMinutes }, 6000)
}

/**
 * Ask SCOUT to "finish" a video in YouTube Studio — the fields the public Data
 * API can't set. The user must explicitly opt in (a checkbox in Co-Pilot that
 * states each action). SCOUT opens Studio in the user's own logged-in session
 * and drives the real UI controls: turn Monetization on, submit the
 * ad-suitability self-certification, and copy the end screen from the last
 * video. Best-effort and non-destructive — a missing control safely no-ops.
 * Resolves, never throws.
 */
export async function requestStudioFinish(
  videoId: string,
  opts: StudioFinishOpts,
): Promise<StudioFinishResult> {
  if (!videoId) return { ok: false, steps: [], error: 'no-video-id' }
  if (!(await isExtensionAvailable())) return { ok: false, steps: [], error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; steps?: StudioFinishStep[]; error?: string; path?: StudioFinishResult['path'] }>(
    // The toggle as an explicit boolean. SCOUT ticks Studio's notify box only
    // on `true`, so undefined is already No; said outright so it cannot drift.
    { type: 'MVP_STUDIO_FINISH', videoId, opts: { ...opts, notifySubscribers: opts.notifySubscribers === true } },
    // A draft is walked through every page of its modal, product search and
    // end-screen editor included. SCOUT gives up at 290s; this waits a little
    // longer so its own answer, not ours, is the one that arrives.
    300000,
  )
  if (!resp) return { ok: false, steps: [], error: 'timeout' }
  return { ok: !!resp.ok, steps: Array.isArray(resp.steps) ? resp.steps : [], error: resp.error, path: resp.path }
}

export interface StudioUploadOpts {
  itemId: string
  channelId: string
  fileUrl: string
  fileName: string
  title: string
  description: string
  /** The drafts walker's answers (paid promotion, AI use, notify). SCOUT
   *  always saves the upload as Private; MVP sets its time afterwards. */
  want: Partial<StudioFinishOpts>
  /** Set on Details by SCOUT 1.26.0+, so none of them costs MVP's quota. */
  tags?: string[]
  thumbnailUrl?: string | null
  /** The playlist's name, as Studio's list shows it. */
  playlist?: string | null
  /** Schedule at the video's time, Public for one agreed to go now, else Private. */
  visibility?: { mode: 'schedule'; publishAt: string } | { mode: 'public' } | { mode: 'private' }
  background?: boolean
}

export interface StudioUploadResult {
  ok: boolean
  videoId?: string
  saved?: boolean
  already?: boolean
  error?: string
  detail?: string
  /** What SCOUT set and read back (1.26.0+). */
  did?: Record<string, unknown> | null
  steps: StudioFinishStep[]
}

/**
 * Liftoff: upload one finished video through YouTube Studio (SCOUT 1.25.0+),
 * which costs nothing from MVP's shared YouTube quota. SCOUT keeps the new
 * video's id the moment Studio shows it, so asking again for the same item
 * answers with that id rather than uploading a second copy.
 */
export async function requestStudioUpload(opts: StudioUploadOpts): Promise<StudioUploadResult> {
  if (!(await isExtensionAvailable())) return { ok: false, steps: [], error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; videoId?: string; saved?: boolean; already?: boolean; error?: string; detail?: string; did?: Record<string, unknown> | null; steps?: StudioFinishStep[] }>(
    { type: 'MVP_STUDIO_UPLOAD', opts: { ...opts, want: { ...opts.want, notifySubscribers: opts.want.notifySubscribers === true } } },
    // SCOUT allows the file an hour to send and gives up at 70 minutes.
    72 * 60_000,
  )
  if (!resp) return { ok: false, steps: [], error: 'timeout' }
  return {
    ok: !!resp.ok, videoId: resp.videoId, saved: resp.saved, already: resp.already,
    error: resp.error, detail: resp.detail, did: resp.did ?? null, steps: Array.isArray(resp.steps) ? resp.steps : [],
  }
}

export interface YtSaveRecipe {
  via?: string
  url: string
  headerKeys?: string[]
  headers?: Record<string, string>
  body?: string
  ts?: number
}

/**
 * Read back the YouTube Studio "save" requests SCOUT captured (yt-hook), newest
 * first. Used to LEARN the real InnerTube metadata_update shape (endpoint +
 * disclosure field names) so the paid-promotion / AI-disclosure replay is exact
 * rather than guessed. Returns [] when the extension isn't installed or nothing
 * has been captured yet.
 */
export async function requestYtSaveRecipes(): Promise<YtSaveRecipe[]> {
  if (!(await isExtensionAvailable())) return []
  const resp = await sendToExtension<{ ok?: boolean; recipes?: YtSaveRecipe[]; error?: string }>(
    { type: 'MVP_YT_RECIPE' },
    8000,
  )
  return resp && resp.ok && Array.isArray(resp.recipes) ? resp.recipes : []
}

export interface YtDisclosureOpts {
  paidPromotion?: boolean
  aiDisclosure?: boolean
  hasAlteredContent?: boolean
  monetize?: boolean
  /** Publish to subscriptions feed & notify subscribers (drives it via Studio's
   *  own save, since the Data API path for this is unreliable). */
  notify?: boolean
}

/**
 * Replay YouTube Studio's own metadata_update to set the disclosure fields
 * (paid promotion, AI/altered content, monetization) via the internal API in the
 * user's logged-in session — no DOM clicking. Returns the raw result incl. the
 * HTTP status/response body so the request can be tuned against YouTube's answer.
 */
export async function requestYtApplyDisclosures(
  videoId: string,
  opts: YtDisclosureOpts,
): Promise<{ ok: boolean; detail?: string; error?: string; debug?: Record<string, unknown> }> {
  if (!videoId) return { ok: false, error: 'no-video-id' }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; detail?: string; error?: string; debug?: Record<string, unknown> }>(
    // EXPLICIT, because here undefined is NOT No: SCOUT leaves Studio's
    // current setting alone, which may be on.
    { type: 'MVP_YT_APPLY_DISCLOSURES', videoId, opts: { ...opts, notify: opts.notify === true } },
    60000,
  )
  if (!resp) return { ok: false, error: 'timeout' }
  return { ok: !!resp.ok, detail: resp.detail, error: resp.error, debug: resp.debug }
}

/**
 * Set the disclosure fields by INJECTING them into Studio's own signed
 * metadata_update (SCOUT opens the video's edit page, dirties it, hits Save; the
 * hook rewrites the outgoing request to carry paid-promotion / AI / monetization).
 * This carries YouTube's real BotGuard token, so the change actually sticks.
 */
/**
 * What Studio reports the video's settings to be AFTER the save.
 *
 * Every field is tri-state and null means "we could not read it", never "off".
 * The Data API exposes none of these, so a read-back through Studio is the only
 * confirmation that exists, and a failed read has to stay distinguishable from
 * a setting that genuinely did not take.
 */
export interface YtDisclosureVerified {
  paidPromotion: boolean | null
  /** true = disclosed as altered, false = disclosed as NOT altered, null =
   *  never answered. YouTube treats those as three states and so must we. */
  alteredContent: boolean | null
  monetize: boolean | null
  selfCertified: boolean | null
}

export async function requestYtInjectDisclosures(
  videoId: string,
  opts: YtDisclosureOpts,
): Promise<{
  ok: boolean
  uncertain?: boolean
  verifyFailed?: boolean
  verified?: YtDisclosureVerified | null
  detail?: string
  error?: string
  debug?: Record<string, unknown>
}> {
  if (!videoId) return { ok: false, error: 'no-video-id' }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<{
    ok?: boolean; uncertain?: boolean; verifyFailed?: boolean
    verified?: YtDisclosureVerified | null
    detail?: string; error?: string; debug?: Record<string, unknown>
  }>(
    // Longer than the old 60s: the flow now saves, RELOADS the editor and reads
    // the settings back, and a Studio page load is not fast.
    // Explicit for the same reason as the apply path above.
    { type: 'MVP_YT_INJECT_DISCLOSURES', videoId, opts: { ...opts, notify: opts.notify === true } },
    120000,
  )
  if (!resp) return { ok: false, error: 'timeout' }
  // `uncertain` = the save fired and SCOUT could not confirm the fields rode
  // along. It survives for an older SCOUT that cannot read back; a current one
  // resolves it to ok or verifyFailed and this stays false.
  return {
    ok: !!resp.ok,
    uncertain: !!resp.uncertain,
    verifyFailed: !!resp.verifyFailed,
    verified: resp.verified ?? null,
    detail: resp.detail,
    error: resp.error,
    debug: resp.debug,
  }
}

export interface VideoDownloadResult {
  ok: boolean
  /** The Short's MP4 as a data URL (data:video/mp4;base64,…). */
  dataUrl?: string
  mimeType?: string
  sizeBytes?: number
  /** 'not-installed' | 'not-owner' | 'no-download' | 'signed-out' | 'timeout' | … */
  error?: string
}

/**
 * Ask SCOUT to download the creator's OWN Short straight from YouTube Studio —
 * so the user never has to open Studio and download it by hand for Shop Burner.
 *
 * SCOUT opens the video in a background Studio tab (the user's logged-in
 * session), triggers Studio's built-in owner Download, captures the resulting
 * signed googlevideo MP4 in the browser, and returns it as a data URL. The page
 * then uploads it to storage and persists it as the Short's vertical MP4. This
 * is the ToS-clean path: the user's own video, their own Studio Download, all in
 * their own browser — MVP never fetches the file server-side (Google throttles
 * datacenter IPs anyway). Best-effort: resolves, never throws.
 *
 * Long timeout: opening Studio + the owner-download handshake + reading bytes.
 * ▶ SCOUT contract (implement on the extension side): handle
 *   { type: 'MVP_VIDEO_DOWNLOAD', youtubeVideoId } → respond
 *   { ok: true, dataUrl: 'data:video/mp4;base64,…', mimeType, sizeBytes } or
 *   { ok: false, error }.
 */
export async function requestVideoDownload(youtubeVideoId: string): Promise<VideoDownloadResult> {
  if (!youtubeVideoId) return { ok: false, error: 'no-video-id' }
  if (!(await isExtensionAvailable())) return { ok: false, error: 'not-installed' }
  const resp = await sendToExtension<{ ok?: boolean; dataUrl?: string; mimeType?: string; sizeBytes?: number; error?: string }>(
    { type: 'MVP_VIDEO_DOWNLOAD', youtubeVideoId },
    180000,
  )
  if (!resp) return { ok: false, error: 'timeout' }
  if (resp.ok && typeof resp.dataUrl === 'string' && resp.dataUrl.startsWith('data:')) {
    return { ok: true, dataUrl: resp.dataUrl, mimeType: resp.mimeType, sizeBytes: resp.sizeBytes }
  }
  return { ok: false, error: resp.error || 'download-failed' }
}
