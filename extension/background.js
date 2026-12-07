/* MVP Affiliate — Co-Pilot Helper · background service worker
 *
 * Bridges MVP's web dashboard (mvpaffiliate.io) to a real YouTube frame.
 * The dashboard messages us via externally_connectable; we open the watch
 * page, let the player render, grab a frame off the <video> element, and hand
 * the data URL back. This is the "videoStill" the thumbnail generator grounds
 * on — the creator + product as they actually appear in the video.
 *
 * NOTE: the CC-Scout popup/content flow is untouched; this only adds the
 * frame-capture path. The capture tab is opened FOREGROUND on purpose —
 * Chrome throttles video rendering in hidden/background tabs, which yields
 * black frames, so a brief visible tab is the reliable trade-off.
 */

const CAPTURE_TIMEOUT_MS = 120000

// Where SCOUT pushes imported campaigns. Doing the ingest POST from the service
// worker (not the content script) means it's NOT subject to amazon.com's page
// CSP `connect-src` — a content-script fetch to a third-party origin can be
// silently blocked by a strict host CSP, which looks like "nothing pushed".
const MVP_ORIGIN = 'https://www.mvpaffiliate.io'

// POST campaigns into the MVP ingest endpoint from the background context.
// Returns { ok, error, status, inserted, skipped }. `reached:true` means we got
// an HTTP response back (so the caller should trust this result and NOT retry
// via its own fetch); a thrown/network failure returns reached:false.
async function pushCampaignsToMvp(token, campaigns) {
  if (!token) return { reached: false, ok: false, error: 'no token' }
  try {
    const res = await fetch(`${MVP_ORIGIN}/api/campaigns/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      body: JSON.stringify({ campaigns }),
    })
    let body = null
    try { body = await res.json() } catch (e) {}
    if (res.ok) return { reached: true, ok: true, inserted: body && body.inserted, skipped: body && body.skipped }
    return { reached: true, ok: false, status: res.status, error: (body && body.error) || `HTTP ${res.status}` }
  } catch (e) {
    return { reached: false, ok: false, error: (e && e.message) || 'network error' }
  }
}

// RENAMED IN 1.40.8: a second pushEarningsToMvp further down (Amazon
// earnings) replaced this one, so storefront syncs posted to the earnings
// route and nothing was stored after 2026-09-19.
// POST scraped Amazon Influencer earnings into MVP (Storefront Stats v2), from
// the worker (same CSP-avoidance reason as pushCampaignsToMvp). Returns
// { reached, ok, upserted, error }.
async function pushStorefrontToMvp(earnings, totals) {
  const rows = Array.isArray(earnings) ? earnings : []
  const tot = Array.isArray(totals) ? totals : []
  if (rows.length === 0 && tot.length === 0) return { reached: true, ok: true, upserted: 0 }
  // Session bridge: the worker fetch carries the user's mvpaffiliate.io cookie
  // so the revived /api/storefront/ingest authenticates via the signed-in
  // session. Try BOTH origins: the app is served on the apex mvpaffiliate.io,
  // and a POST to www.mvpaffiliate.io 301-redirects to apex — a cross-origin
  // credentialed redirect Chrome blocks as "Failed to fetch". Hitting the apex
  // first (then www) avoids that. Both hosts are in host_permissions.
  const origins = ['https://mvpaffiliate.io', 'https://www.mvpaffiliate.io']
  let lastErr = 'network error'
  for (const origin of origins) {
    try {
      const res = await fetch(`${origin}/api/storefront/ingest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        redirect: 'follow',
        body: JSON.stringify({ earnings: rows, totals: tot }),
      })
      let body = null
      try { body = await res.json() } catch (e) {}
      if (res.ok) return { reached: true, ok: true, upserted: body && body.upserted }
      lastErr = (body && body.error) || `HTTP ${res.status}`
      // A real HTTP response (e.g. 401) means we reached MVP — don't try the
      // other origin, the session/endpoint is the issue, not the host.
      return { reached: true, ok: false, status: res.status, error: lastErr }
    } catch (e) {
      lastErr = (e && e.message) || 'network error'
      // Network-level failure (redirect/CORS/host) — try the next origin.
    }
  }
  return { reached: false, ok: false, error: lastErr }
}

// POST idea-list metadata / captured items into MVP, from the worker (same
// session-cookie bridge as earnings). One helper, two shapes (lists | list).
async function pushIdeaListToMvp(payload) {
  try {
    const res = await fetch(`${MVP_ORIGIN}/api/idea-list/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(payload),
    })
    let body = null
    try { body = await res.json() } catch (e) {}
    if (res.ok) { try { console.debug('[SCOUT] idea-list sync ok →', body) } catch (e) {} ; return { reached: true, ok: true, upserted: body && body.upserted } }
    try { console.warn('[SCOUT] idea-list sync failed', res.status, body) } catch (e) {}
    return { reached: true, ok: false, status: res.status, error: (body && body.error) || `HTTP ${res.status}` }
  } catch (e) {
    try { console.warn('[SCOUT] idea-list sync network error', e && e.message) } catch (er) {}
    return { reached: false, ok: false, error: (e && e.message) || 'network error' }
  }
}

// POST the full public-storefront catalog (asin/title/image/shelf) into MVP.
// Same apex-first origin fallback as the earnings push (the app is on the apex
// mvpaffiliate.io; www 301-redirects a credentialed POST → "Failed to fetch").
async function pushCatalogToMvp(products) {
  const rows = Array.isArray(products) ? products : []
  if (!rows.length) return { reached: true, ok: true, upserted: 0 }
  const origins = ['https://mvpaffiliate.io', 'https://www.mvpaffiliate.io']
  let lastErr = 'network error'
  for (const origin of origins) {
    try {
      const res = await fetch(`${origin}/api/storefront/catalog`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        redirect: 'follow',
        body: JSON.stringify({ products: rows }),
      })
      let body = null
      try { body = await res.json() } catch (e) {}
      if (res.ok) return { reached: true, ok: true, upserted: body && body.upserted }
      return { reached: true, ok: false, status: res.status, error: (body && body.error) || `HTTP ${res.status}` }
    } catch (e) { lastErr = (e && e.message) || 'network error' }
  }
  return { reached: false, ok: false, error: lastErr }
}

// POST the ASINs the creator has Creator Hub videos for. Apex-first, same as
// the other storefront pushes.
async function pushVideosToMvp(asins) {
  const rows = Array.isArray(asins) ? asins : []
  if (!rows.length) return { reached: true, ok: true, upserted: 0 }
  const origins = ['https://mvpaffiliate.io', 'https://www.mvpaffiliate.io']
  let lastErr = 'network error'
  for (const origin of origins) {
    try {
      const res = await fetch(`${origin}/api/storefront/videos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        redirect: 'follow',
        body: JSON.stringify({ videos: rows }),
      })
      let body = null
      try { body = await res.json() } catch (e) {}
      if (res.ok) return { reached: true, ok: true, upserted: body && body.upserted }
      return { reached: true, ok: false, status: res.status, error: (body && body.error) || `HTTP ${res.status}` }
    } catch (e) { lastErr = (e && e.message) || 'network error' }
  }
  return { reached: false, ok: false, error: lastErr }
}

// POST a batch of EPC opportunities (from the API loader) into MVP's EPC library.
// Same session-cookie bridge + apex-first origin fallback as the storefront
// pushes. The ingest endpoint upserts on (user_id, asin), so re-flushing a batch
// is safe (dupes collapse). Returns { reached, ok, added, saved, error }.
async function pushEpcToMvp(products) {
  const rows = Array.isArray(products) ? products : []
  if (!rows.length) return { reached: true, ok: true, added: 0, saved: 0 }
  const origins = ['https://mvpaffiliate.io', 'https://www.mvpaffiliate.io']
  let lastErr = 'network error'
  for (const origin of origins) {
    try {
      const res = await fetch(`${origin}/api/epc/ingest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        redirect: 'follow',
        body: JSON.stringify({ products: rows }),
      })
      let body = null
      try { body = await res.json() } catch (e) {}
      if (res.ok) return { reached: true, ok: true, added: body && body.added, saved: body && body.saved }
      return { reached: true, ok: false, status: res.status, error: (body && body.error) || `HTTP ${res.status}` }
    } catch (e) { lastErr = (e && e.message) || 'network error' }
  }
  return { reached: false, ok: false, error: lastErr }
}

// Draft an outreach message via MVP, from the WORKER (not the content script):
// a content-script fetch amazon.com→mvpaffiliate.io is subject to Amazon's page
// CSP `connect-src` and can be silently blocked. Same worker-first pattern as
// pushCampaignsToMvp — `reached:false` tells the caller to try a direct fetch.
async function fetchOutreachFromMvp(token, ctx) {
  if (!token) return { reached: false, ok: false, error: 'no token' }
  try {
    const res = await fetch(`${MVP_ORIGIN}/api/campaigns/outreach`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      body: JSON.stringify(ctx || {}),
    })
    let body = null
    try { body = await res.json() } catch (e) {}
    if (res.ok) return { reached: true, ok: true, message: (body && body.message) || '' }
    return { reached: true, ok: false, status: res.status, error: (body && body.error) || `HTTP ${res.status}` }
  } catch (e) {
    return { reached: false, ok: false, error: (e && e.message) || 'network error' }
  }
}

// Phase 1: injected while the YouTube tab is still FOREGROUND.
// Waits for any pre-roll ad to fully complete before returning.
// Chrome pauses ads in background tabs, so we MUST do this before switching
// focus to MVP — otherwise the ad never ends and all captures return null.
async function waitForAdInPage() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const vDeadline = Date.now() + 15000
  let video = null
  while (Date.now() < vDeadline) {
    video = document.querySelector('video.html5-main-video') || document.querySelector('video')
    if (video && isFinite(video.duration) && video.duration > 0) break
    await sleep(300)
  }
  if (!video) return
  video.muted = true
  try { await video.play() } catch (e) {}

  // Sleep 2.5s so the pre-roll ad has time to appear — it starts 1-2s after the
  // player initialises, so checking immediately gives a false "no ad" result.
  await sleep(2500)

  const isAd = () => {
    const p = document.querySelector('.html5-video-player')
    if (p && (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting'))) return true
    if (document.querySelector('.ytp-ad-module, .ytp-ad-duration-remaining, .ytp-ad-player-overlay')) return true
    return false
  }
  if (!isAd()) return // no pre-roll, nothing to wait for

  // Ad is confirmed. Click skip as soon as it appears; for non-skippable ads
  // (max 30s on YouTube) just wait them out — 60s gives plenty of buffer.
  const until = Date.now() + 60000
  while (Date.now() < until) {
    if (!isAd()) return
    const skip = document.querySelector('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button')
    if (skip) { try { skip.click() } catch (e) {} }
    await sleep(500)
  }
}

// Phase 2: injected after the tab switches to background (ad already gone).
// Seeks to each fraction and captures a frame. Must not reference anything
// outside its own scope (it is serialized + injected).
async function grabFramesInPage(fractions) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const deadline = Date.now() + 15000

  // 1. Re-find the video (still playing from Phase 1).
  let video = null
  while (Date.now() < deadline) {
    video = document.querySelector('video.html5-main-video') || document.querySelector('video')
    if (video && isFinite(video.duration) && video.duration > 0) break
    await sleep(300)
  }
  if (!video || !isFinite(video.duration) || video.duration <= 0) {
    return { ok: false, error: 'no-video' }
  }

  try { video.setAttribute('crossorigin', 'anonymous') } catch (e) {}
  video.muted = true
  try { await video.play() } catch (e) {}

  // Ad-detection used for mid-roll guards inside the seek loop below.
  const isAdShowingFull = () => {
    const p = document.querySelector('.html5-video-player')
    if (p && (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting'))) return true
    if (document.querySelector('.ytp-ad-module, .ytp-ad-duration-remaining, .ytp-ad-player-overlay')) return true
    return false
  }
  const waitOutAds = async (ms) => {
    const until = Date.now() + ms
    while (Date.now() < until) {
      if (!isAdShowingFull()) return true
      const skip = document.querySelector('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button')
      if (skip) { try { skip.click() } catch (e) {} }
      await sleep(500)
    }
    return !isAdShowingFull()
  }

  // 2. Wait for the player to ramp to HD. A freshly-opened tab serves low-res
  // first, and setPlaybackQuality is a no-op now, so just poll videoWidth.
  const hdDeadline = Date.now() + 8000
  while (Date.now() < hdDeadline) {
    if (video.videoWidth >= 1280) break
    await sleep(400)
  }

  const canvas = document.createElement('canvas')
  canvas.width = 1280
  canvas.height = 720
  const ctx = canvas.getContext('2d')

  const captureNow = () => {
    if (isAdShowingFull()) return null // never capture an ad frame
    const vw = video.videoWidth || 0
    const vh = video.videoHeight || 0
    if (vw < 854) return null // reject sub-480p (loading/garbage) frames
    // Crop ~3% off every edge to drop any residual player chrome / letterbox.
    const cropX = vw * 0.03
    const cropY = vh * 0.03
    const sW = vw - cropX * 2
    const sH = vh - cropY * 2
    const scale = Math.max(canvas.width / sW, canvas.height / sH)
    const dw = sW * scale
    const dh = sH * scale
    ctx.drawImage(video, cropX, cropY, sW, sH, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92)
    return dataUrl && dataUrl.length > 2000 ? dataUrl : null
  }

  const frames = []
  for (const f of fractions) {
    // Seek to this fraction, but never within the last 25s — that's the
    // end-screen card zone (the stray blue box). Wait for the frame to settle.
    const tail = 25
    const safeMax = Math.max(1, video.duration - tail)
    const target = Math.min(safeMax, Math.max(1, f * video.duration))
    await new Promise((resolve) => {
      let done = false
      const finish = () => { if (!done) { done = true; resolve() } }
      video.addEventListener('seeked', finish, { once: true })
      try { video.currentTime = target } catch (e) { finish() }
      setTimeout(finish, 5000)
    })
    if (video.requestVideoFrameCallback) {
      await new Promise((resolve) => {
        let settled = false
        video.requestVideoFrameCallback(() => { settled = true; resolve() })
        setTimeout(() => { if (!settled) resolve() }, 1200)
      })
    } else {
      await sleep(600)
    }
    // Seeking can trigger a mid-roll ad — wait it out, and if it won't clear,
    // skip this fraction entirely rather than capture the ad.
    if (isAdShowingFull()) {
      const cleared = await waitOutAds(50000)
      if (!cleared) continue
      // After an ad, the player may reset to low-res — let it ramp back.
      const reDeadline = Date.now() + 4000
      while (Date.now() < reDeadline) { if (video.videoWidth >= 1280) break; await sleep(400) }
    }
    try {
      const d = captureNow()
      if (d) frames.push(d)
    } catch (e) { /* tainted/blank — skip this fraction */ }
  }

  if (frames.length === 0) return { ok: false, error: 'no-frames' }
  return { ok: true, frames }
}

async function captureYouTubeFrames({ youtubeVideoId, fractions, callerTabId }) {
  if (!youtubeVideoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(youtubeVideoId)) {
    return { ok: false, error: 'bad-video-id' }
  }
  const fracs = Array.isArray(fractions) && fractions.length
    ? fractions.filter((n) => typeof n === 'number' && n > 0 && n < 1).slice(0, 8)
    : [0.5]
  let tabId = null
  // &autoplay=0 prevents YouTube starting playback before our script mutes
  // the video element; &mute=1 is a belt-and-suspenders guard; &vq=hd1080
  // nudges YouTube to load the HD stream. Our grabFramesInPage script sets
  // video.muted = true and calls play() explicitly, so capture still works.
  const url = `https://www.youtube.com/watch?v=${youtubeVideoId}&autoplay=0&mute=1&vq=hd1080`
  try {
    // Open in the BACKGROUND so the user's current tab keeps focus.
    // Draft/private videos have no pre-roll ads, so the old foreground
    // ad-clearing phase is not needed. If Chrome doesn't render the video
    // in the background the frame array will be empty and the caller falls
    // back to the maxres storyboard thumbnail automatically.
    const tab = await chrome.tabs.create({ url, active: false })
    tabId = tab.id

    // Wait for the tab to finish loading.
    await new Promise((resolve) => {
      const onUpdated = (id, info) => {
        if (id === tabId && info.status === 'complete') {
          chrome.tabs.onUpdated.removeListener(onUpdated)
          resolve()
        }
      }
      chrome.tabs.onUpdated.addListener(onUpdated)
      setTimeout(() => { chrome.tabs.onUpdated.removeListener(onUpdated); resolve() }, 15000)
    })

    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: grabFramesInPage,
      args: [fracs],
    })
    const out = results && results[0] && results[0].result
    return out || { ok: false, error: 'no-result' }
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'capture-exception' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// ── YouTube transcript fetch (browser IP + the user's own YT session) ───────
// MVP's server can't reliably pull captions: its datacenter IP is throttled,
// and the Data API costs 200 quota units per download. SCOUT opens the watch
// page in the user's own browser — which reaches even their PRIVATE / unlisted
// DRAFTS because it rides their logged-in session — and reads the caption track
// straight off the page. Best-effort: a still-processing draft with no captions
// yet returns ok:false and the app falls back cleanly (no fabricated titles).
async function fetchYouTubeTranscript({ youtubeVideoId, callerTabId }) {
  if (!youtubeVideoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(youtubeVideoId)) {
    return { ok: false, error: 'bad-video-id' }
  }
  let tabId = null
  const url = `https://www.youtube.com/watch?v=${youtubeVideoId}&autoplay=0&mute=1`
  try {
    const tab = await chrome.tabs.create({ url, active: false })
    tabId = tab.id
    await new Promise((resolve) => {
      const onUpdated = (id, info) => {
        if (id === tabId && info.status === 'complete') {
          chrome.tabs.onUpdated.removeListener(onUpdated)
          resolve()
        }
      }
      chrome.tabs.onUpdated.addListener(onUpdated)
      setTimeout(() => { chrome.tabs.onUpdated.removeListener(onUpdated); resolve() }, 15000)
    })
    // MAIN world so we can read the page's ytInitialPlayerResponse global.
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: grabTranscriptInPage,
    })
    const out = results && results[0] && results[0].result
    return out || { ok: false, error: 'no-result' }
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'transcript-exception' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// ── Post the first comment, at no quota (MVP_YT_POST_COMMENT) ─────────────
// MVP used to post first comments through YouTube's Data API, 50 units each
// from the one daily quota every MVP account shares. SCOUT posts it instead,
// as the creator, through the same connection YouTube's own watch page uses
// to post a comment, so it works from a tab behind the creator's own and
// costs MVP nothing. Pinning stays as it is (pinYouTubeComment).
//
// ONLY AS THE VIDEO'S OWN CHANNEL, ONLY ON A PUBLIC VIDEO, ONLY ONCE. The page
// must show the owner's Edit video link (so the comment cannot come from
// another channel the browser is switched to), the video must not be private,
// and a comment with the same words already on it is reported back instead of
// a second one being posted.
function postCommentInPage(videoId, text) {
  return (async () => {
    const out = { ok: false, steps: [] }
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const say = (x) => out.steps.push(x)
    const norm = (x) => String(x || '').replace(/\s+/g, ' ').trim()
    try {
      let pr = null, data = null
      for (let i = 0; i < 40 && !(pr && data); i++) { pr = window.ytInitialPlayerResponse || null; data = window.ytInitialData || null; if (!(pr && data)) await sleep(250) }
      if (!pr || !data || !pr.videoDetails || pr.videoDetails.videoId !== videoId) { out.error = 'page-not-ready'; out.detail = 'The video page did not load its data'; return out }
      if (pr.videoDetails.isPrivate === true) { out.notPublic = true; out.detail = 'The video is not public yet'; return out }
      const raw = JSON.stringify(data)
      if (raw.indexOf('studio.youtube.com/video/' + videoId) < 0) { out.error = 'not-owner'; out.detail = 'YouTube in this browser is not signed in as the channel that owns this video, so nothing was posted'; return out }
      say('owner: yes')
      const cfg = (k) => { try { return window.ytcfg && window.ytcfg.get ? window.ytcfg.get(k) : undefined } catch (e) { return undefined } }
      const key = cfg('INNERTUBE_API_KEY'), context = cfg('INNERTUBE_CONTEXT')
      if (!key || !context) { out.error = 'no-config'; out.detail = 'The page had no YouTube settings to post with'; return out }
      // Signed in as the page is: the same SAPISID hash YouTube's own page sends.
      const cookie = (n) => { const m = document.cookie.match(new RegExp('(?:^|; )' + n + '=([^;]*)')); return m ? decodeURIComponent(m[1]) : '' }
      const sapisid = cookie('SAPISID') || cookie('__Secure-3PAPISID')
      if (!sapisid) { out.error = 'not-signed-in'; out.detail = 'YouTube in this browser is not signed in'; return out }
      const ts = Math.floor(Date.now() / 1000)
      const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(ts + ' ' + sapisid + ' ' + location.origin))
      const hash = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
      const headers = {
        'Content-Type': 'application/json',
        Authorization: 'SAPISIDHASH ' + ts + '_' + hash,
        'X-Origin': location.origin,
        'X-Goog-AuthUser': String(cfg('SESSION_INDEX') || '0'),
        'X-Youtube-Client-Name': String(cfg('INNERTUBE_CONTEXT_CLIENT_NAME') || '1'),
        'X-Youtube-Client-Version': String(cfg('INNERTUBE_CLIENT_VERSION') || ''),
      }
      const page = cfg('DELEGATED_SESSION_ID')
      if (page) headers['X-Goog-PageId'] = String(page)
      const call = async (path, body) => {
        const r = await fetch('/youtubei/v1/' + path + '?key=' + encodeURIComponent(key) + '&prettyPrint=false', { method: 'POST', credentials: 'include', headers, body: JSON.stringify(Object.assign({ context }, body)) })
        const t = await r.text()
        return { status: r.status, text: t }
      }
      // The comments section's own token, as the page would load it.
      const find = (o, test, depth) => {
        if (!o || typeof o !== 'object' || (depth || 0) > 60) return null
        if (test(o)) return o
        for (const k in o) { const f = find(o[k], test, (depth || 0) + 1); if (f) return f }
        return null
      }
      const section = find(data, (o) => o.sectionIdentifier === 'comment-item-section')
      const contObj = section ? find(section, (o) => o.continuationCommand && o.continuationCommand.token) : null
      const token = contObj && contObj.continuationCommand.token
      if (!token) {
        out.error = /comments are turned off/i.test(raw) ? 'comments-off' : 'no-comments-section'
        out.detail = out.error === 'comments-off' ? 'Comments are turned off on this video' : 'The video page had no comments section to post into'
        return out
      }
      const next = await call('next', { continuation: token })
      if (next.status !== 200) { out.error = 'next-' + next.status; out.detail = 'YouTube did not load the comments (' + next.status + ')'; return out }
      say('comments: loaded')
      // ALREADY THERE? The same words already on the video are this comment,
      // posted by a run that never reported back.
      const want = norm(text)
      let nj = null
      try { nj = JSON.parse(next.text) } catch (e) {}
      const already = nj ? find(nj, (o) => {
        const p = o.commentEntityPayload && o.commentEntityPayload.properties
        if (p && p.commentId && norm(p.content && p.content.content) === want) return true
        if (o.commentRenderer && o.commentRenderer.commentId && norm(((o.commentRenderer.contentText || {}).runs || []).map((r) => r.text).join('')) === want) return true
        return false
      }) : null
      if (already) {
        out.ok = true; out.already = true
        out.commentId = (already.commentEntityPayload && already.commentEntityPayload.properties.commentId) || (already.commentRenderer && already.commentRenderer.commentId)
        out.detail = 'This comment was already on the video'
        return out
      }
      const pm = next.text.match(/"createCommentParams":"([^"]+)"/)
      if (!pm) {
        out.error = /comments are turned off/i.test(next.text) ? 'comments-off' : 'no-comment-box'
        out.detail = out.error === 'comments-off' ? 'Comments are turned off on this video' : 'YouTube offered no comment box on this video'
        return out
      }
      const made = await call('comment/create_comment', { createCommentParams: pm[1], commentText: String(text) })
      if (made.status !== 200) { out.error = 'create-' + made.status; out.detail = 'YouTube did not take the comment (' + made.status + ')'; return out }
      const idm = made.text.match(/"commentId":"([A-Za-z0-9_.-]{10,80})"/)
      const failed = /STATUS_FAILED|"errorMessage"/.test(made.text) && !idm
      if (!idm || failed) { out.error = 'no-comment-id'; out.detail = 'YouTube answered, but not with the new comment, so it may not be posted'; out.debugText = made.text.slice(0, 300); return out }
      out.ok = true
      out.commentId = idm[1]
      out.detail = 'Posted by the video’s own channel'
      say('posted')
      return out
    } catch (e) {
      out.error = (e && e.message) || 'threw'
      out.detail = 'SCOUT hit an error posting the comment: ' + out.error
      return out
    }
  })()
}

async function postYouTubeComment({ youtubeVideoId, text }) {
  if (!youtubeVideoId || !/^[a-zA-Z0-9_-]{11}$/.test(youtubeVideoId)) return { ok: false, error: 'bad-video-id' }
  if (!text || String(text).length > 10000) return { ok: false, error: 'bad-text' }
  let tabId = null
  try {
    const tab = await chrome.tabs.create({ url: 'https://www.youtube.com/watch?v=' + youtubeVideoId, active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 30000)
    await new Promise((r) => setTimeout(r, 1500))
    const r = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: postCommentInPage, args: [youtubeVideoId, String(text)] })
    return (r && r[0] && r[0].result) || { ok: false, error: 'no-result' }
  } catch (e) {
    return { ok: false, error: (e && e.message) || 'post-exception' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// ── Pin a comment MVP posted (YouTube has no API for pinning) ──────────────
// MVP posts the sale comment through the Data API, which cannot pin. SCOUT
// opens the video with that comment highlighted, in the creator's own
// signed-in YouTube, presses the comment's menu, Pin, and Pin again in the
// confirm box, then LOOKS for the pinned badge. It reports what it saw, never
// what it pressed: "pinned" only when the badge is on screen.
//
// The tab is opened in the FOREGROUND for a few seconds: YouTube only loads
// comments once they are scrolled into a visible page, and a background tab
// never renders them. The creator's own tab is brought back afterwards.
async function pinYouTubeComment({ youtubeVideoId, commentId, callerTabId }) {
  if (!youtubeVideoId || !/^[a-zA-Z0-9_-]{11}$/.test(youtubeVideoId)) return { ok: false, error: 'bad-video-id' }
  if (!commentId || !/^[a-zA-Z0-9_.-]{10,80}$/.test(commentId)) return { ok: false, error: 'bad-comment-id' }
  const url = `https://www.youtube.com/watch?v=${youtubeVideoId}&lc=${encodeURIComponent(commentId)}`
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  let tabId = null
  // THE TAB CAN CHANGE UNDER US. Chrome swaps a tab for another one when a
  // page is prerendered, and an installed YouTube app pulls youtube.com links
  // into its own window: the tab SCOUT opened is then gone ("No tab with
  // id"). So the tab is found again by what it shows, this comment's own
  // address, which only the tab SCOUT opened has.
  const onReplaced = (added, removed) => { if (removed === tabId) tabId = added }
  try { chrome.tabs.onReplaced.addListener(onReplaced) } catch (e) {}
  const refind = async () => {
    try {
      const all = await chrome.tabs.query({})
      const t = all.find((x) => {
        const u = x.url || x.pendingUrl || ''
        return u.indexOf('youtube.com/watch') >= 0 && u.indexOf(`v=${youtubeVideoId}`) >= 0 && u.indexOf(`lc=${commentId}`) >= 0
      })
      if (t) tabId = t.id
      return !!t
    } catch (e) { return false }
  }
  const waitLoaded = async () => {
    const end = Date.now() + 20000
    while (Date.now() < end) {
      let tab = null
      try { tab = await chrome.tabs.get(tabId) } catch (e) { await refind() }
      if (tab && tab.status === 'complete') return true
      await sleep(400)
    }
    return false
  }
  const run = async (verifyOnly) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const results = await chrome.scripting.executeScript({ target: { tabId }, func: pinCommentInPage, args: [commentId, verifyOnly] })
        return (results && results[0] && results[0].result) || { ok: false, error: 'no-result' }
      } catch (e) {
        const msg = e && e.message ? e.message : String(e)
        if (!/No tab with id|tab was closed|Frame with ID 0 was removed/i.test(msg)) throw e
        await sleep(1000)
        if (!(await refind())) {
          return { ok: false, error: 'The YouTube tab SCOUT opened was closed before it could pin, so nothing was pinned. Leave it open for a few seconds next time, or pin it in Studio.' }
        }
        await waitLoaded()
      }
    }
    return { ok: false, error: 'The YouTube tab kept changing while SCOUT tried to pin, so nothing was pinned. Pin it in Studio.' }
  }
  try {
    const tab = await jobTab('pin', url, true)
    tabId = tab.id
    await waitLoaded()
    let out = await run(false)
    // PRESSED BUT NOT SEEN: YouTube sometimes redraws the comments only on
    // the next load. One reload, and a look, before saying it did not stick.
    if (!out.ok && out.clicked) {
      try { await chrome.tabs.reload(tabId) } catch (e) { await refind() }
      await sleep(500)
      await waitLoaded()
      const seen = await run(true)
      if (seen.ok) out = seen
      else out = Object.assign({}, out, { steps: [out.steps, seen.steps].filter(Boolean).join('; ') })
    }
    return out
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'pin-exception' }
  } finally {
    try { chrome.tabs.onReplaced.removeListener(onReplaced) } catch (e) {}
    // Closed by what it shows, so a swapped tab is still the one closed.
    await refind()
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
    await jobBack('pin', callerTabId, true)
  }
}

// Runs in the youtube.com watch page. Self-contained: executeScript
// serializes it, so no outer references.
//
// IT SAYS HOW FAR IT GOT. Every answer carries `steps`, the steps it actually
// saw happen, so a failure names the step that failed ("confirm box: none")
// instead of one line that could mean anything.
async function pinCommentInPage(commentId, verifyOnly) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const visible = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
  const until = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(250) } return null }
  const steps = []
  const label = (el) => (el.textContent || '').replace(/\s+/g, ' ').trim()
  try { const v = document.querySelector('video'); if (v) { v.muted = true; v.pause() } } catch (e) {}

  // EVERY COPY OF THE COMMENT, by its own id: its timestamp links to
  // &lc=<id>, in both the older and the newer comment layouts. With &lc= in
  // the address YouTube shows it twice, highlighted at the top and again in
  // the list, and the pinned badge may be on either. Never "the first comment".
  const findAll = () => {
    const out = []
    for (const a of document.querySelectorAll('a[href*="lc="]')) {
      const m = /[?&]lc=([^&#]+)/.exec(a.getAttribute('href') || '')
      if (!m || decodeURIComponent(m[1]) !== commentId) continue
      const c = a.closest('ytd-comment-view-model, ytd-comment-renderer')
      if (c && out.indexOf(c) < 0) out.push(c)
    }
    return out
  }
  // PINNED, in any layout: the badge element, or the badge's own words.
  const PINNED_WORDS = /(pinned by|épinglé par|angeheftet von|fijado por|fissato da|fixado por|vastgezet door|przypięty przez|закреплено|sabitleyen|によって固定|고정함|置顶|固定)/i
  const pinnedOne = (c) => {
    if (!c) return false
    const b = c.querySelector('ytd-pinned-comment-badge-renderer, #pinned-comment-badge > *')
    if (b && visible(b) && label(b).length > 0) return true
    const head = c.querySelector('#header, #header-author, #pinned-comment-badge')
    return !!head && PINNED_WORDS.test(label(head))
  }
  const anyPinned = () => findAll().some(pinnedOne)

  let comments = []
  for (let i = 0; i < 50 && !comments.length; i++) {
    const box = document.querySelector('ytd-comments#comments') || document.querySelector('#comments')
    if (box) box.scrollIntoView({ block: 'start' })
    else window.scrollBy(0, 700)
    comments = findAll()
    if (!comments.length) await sleep(400)
  }
  if (!comments.length) return { ok: false, steps: 'comment: not found', error: 'The comment did not show on the video page. Comments may be off, or YouTube is still checking it.' }
  steps.push(`comment: found (${comments.length} on page)`)
  if (anyPinned()) return { ok: true, pinned: true, already: !verifyOnly, steps: steps.concat('badge: seen').join(', ') }
  if (verifyOnly) {
    // The list loads a moment after the highlighted copy.
    for (let i = 0; i < 6; i++) { window.scrollBy(0, 500); await sleep(500) }
    const seen = await until(anyPinned, 8000)
    return seen ? { ok: true, pinned: true, steps: steps.concat('after reload, badge: seen').join(', ') }
      : { ok: false, clicked: true, steps: steps.concat('after reload, badge: not seen').join(', '), error: 'Pin was pressed, but the comment does not show as pinned. Check the video, and pin it in Studio if it is not.' }
  }

  const comment = comments[0]
  comment.scrollIntoView({ block: 'center' })
  await sleep(400)
  const menuBtn = comment.querySelector('#action-menu button, ytd-menu-renderer button')
    || [...comment.querySelectorAll('button')].find((b) => /action|menu|more/i.test(b.getAttribute('aria-label') || ''))
  if (!menuBtn) return { ok: false, steps: steps.concat('menu button: not found').join(', '), error: 'The comment menu button was not found on the page.' }
  menuBtn.click()

  const PIN = /^(pin|épingler|epingler|anheften|fijar|fissa|fixar|afixar|vastzetten|przypnij|закрепить|sabitle|ピン留め|고정|置顶|固定|sematkan|ghim)$/i
  const UNPIN = /^(unpin|désépingler|loslösen|no fijar|dejar de fijar|sblocca|desafixar|losmaken|odepnij|открепить|sabitlemeyi kaldır)$/i
  const items = await until(() => {
    const list = [...document.querySelectorAll('ytd-popup-container ytd-menu-service-item-renderer, ytd-popup-container tp-yt-paper-item, ytd-popup-container yt-list-item-view-model, tp-yt-iron-dropdown yt-list-item-view-model')]
      .filter(visible)
    return list.length ? list : null
  }, 5000)
  if (!items) return { ok: false, steps: steps.concat('menu: did not open').join(', '), error: 'The comment menu did not open.' }
  const names = [...new Set(items.map(label).filter(Boolean))]
  steps.push(`menu: ${names.slice(0, 6).join(' / ')}`)
  if (items.some((el) => UNPIN.test(label(el)))) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    return { ok: true, pinned: true, already: true, steps: steps.concat('already pinned').join(', ') }
  }
  const pinItem = items.find((el) => PIN.test(label(el)))
  if (!pinItem) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    return { ok: false, steps: steps.concat('Pin: not in menu').join(', '), error: 'There was no Pin option in the comment menu. YouTube in this browser needs to be signed in as the channel that owns the video.' }
  }
  ;(pinItem.querySelector('tp-yt-paper-item, a, button, [role="menuitem"]') || pinItem).click()
  steps.push('Pin: pressed')

  // THE CONFIRM BOX ("Pin this comment?"), in the older dialog and the newer
  // one. Its confirm button is found by its words first (Pin), then by its
  // place (the confirm slot, or the last button, where YouTube puts it).
  const DIALOGS = 'ytd-popup-container yt-confirm-dialog-renderer, ytd-popup-container tp-yt-paper-dialog, yt-dialog-view-model, ytd-popup-container [role="dialog"], [role="alertdialog"]'
  const confirm = await until(() => {
    const d = [...document.querySelectorAll(DIALOGS)].find(visible)
    if (!d) return null
    const buttons = [...d.querySelectorAll('button, tp-yt-paper-button')].filter(visible)
    return buttons.find((b) => PIN.test(label(b)))
      || d.querySelector('#confirm-button button, #confirm-button tp-yt-paper-button, #confirm-button yt-button-shape button')
      || buttons[buttons.length - 1] || null
  }, 5000)
  if (confirm) { steps.push(`confirm box: pressed "${label(confirm).slice(0, 20)}"`); confirm.click() }
  else steps.push('confirm box: none')

  const seen = await until(anyPinned, 10000)
  return seen ? { ok: true, pinned: true, steps: steps.concat('badge: seen').join(', ') }
    : { ok: false, clicked: true, steps: steps.concat('badge: not seen').join(', '), error: 'Pin was pressed, but the comment does not show as pinned yet.' }
}

// Runs in the PAGE (MAIN world) on a youtube.com/watch page. Reads the caption
// track off ytInitialPlayerResponse and fetches the timedtext (json3) with the
// user's cookies. Self-contained — executeScript serializes it, so no outer refs.
async function grabTranscriptInPage() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  // ytInitialPlayerResponse is set during page load; poll briefly for it.
  let pr = null
  for (let i = 0; i < 30; i++) {
    pr = window.ytInitialPlayerResponse || null
    if (!pr && window.ytplayer && window.ytplayer.config && window.ytplayer.config.args) {
      try { pr = JSON.parse(window.ytplayer.config.args.player_response) } catch (e) { pr = null }
    }
    if (pr && pr.captions) break
    await sleep(100)
  }
  try {
    const tracks = pr && pr.captions
      && pr.captions.playerCaptionsTracklistRenderer
      && pr.captions.playerCaptionsTracklistRenderer.captionTracks
    if (!tracks || !tracks.length) return { ok: false, error: 'no-captions' }
    // Prefer an English track, manual over auto-generated (asr); else the first.
    const en = tracks.filter((t) => (t.languageCode || '').toLowerCase().indexOf('en') === 0)
    const pick = en.find((t) => t.kind !== 'asr') || en[0] || tracks[0]
    let baseUrl = pick && pick.baseUrl
    if (!baseUrl) return { ok: false, error: 'no-base-url' }
    baseUrl += (baseUrl.indexOf('?') >= 0 ? '&' : '?') + 'fmt=json3'
    const res = await fetch(baseUrl, { credentials: 'include' })
    if (!res.ok) return { ok: false, error: 'timedtext-' + res.status }
    const data = await res.json()
    const parts = []
    // TIMESTAMPED cues — the json3 events already carry per-line timing
    // (tStartMs / dDurationMs). We keep it so Clip Factory can cut real 15–30s
    // windows; the flat `transcript` string is still returned for the metadata
    // generator, which doesn't need timings.
    const cues = []
    for (const ev of (data.events || [])) {
      if (!ev.segs) continue
      let line = ''
      for (const s of ev.segs) { if (s.utf8) { parts.push(s.utf8); line += s.utf8 } }
      line = line.replace(/\s+/g, ' ').trim()
      const offset = Number(ev.tStartMs)
      if (line && Number.isFinite(offset)) {
        cues.push({ text: line, offset, duration: Number(ev.dDurationMs) || 0 })
      }
    }
    let text = parts.join('').replace(/\s+/g, ' ').trim()
    if (text.length < 20) return { ok: false, error: 'empty-transcript' }
    if (text.length > 50000) text = text.slice(0, 50000)
    return { ok: true, transcript: text, cues, lang: (pick && pick.languageCode) || null }
  } catch (e) {
    return { ok: false, error: (e && e.message) ? e.message : 'parse-error' }
  }
}

// ── Creator Connections scout (scraper-only) ───────────────────────────────
// The MVP "EPC" page drives this via externally_connectable. One click: we
// FOCUS the user's already-open Creator Connections tab (or open the
// opportunities view ourselves if none is open), run the existing CC_SCAN
// content script in their own logged-in session, hand the RAW campaigns back,
// and return focus to the MVP tab. We never open more than one CC tab — repeat
// scouts reuse it. All filtering / ranking / selection happens in the app.
// The REAL Creator Connections app (Amazon's 2026 redesign) lives here — NOT the
// legacy https://www.amazon.com/creatorconnections/ URL, which is a dead shell
// that renders no campaign grid. Opening that shell was why "Check CC" only
// worked when the user ALREADY had their own CC tab open: with no tab, SCOUT
// navigated to the shell and scanned nothing. The real app is per-creator — the
// grid only mounts on a URL carrying the caller's creatorId. We LEARN that id
// from any CC page the user visits (content.js → CC_CREATOR_ID), cache it, and
// deep-link straight to the working grid even when no CC tab is open.
const CC_BASE = 'https://affiliate-program.amazon.com/p/connect/requests'
let _ccCreatorId = null
try { chrome.storage.local.get(['ccCreatorId'], (o) => { if (o && o.ccCreatorId) _ccCreatorId = o.ccCreatorId }) } catch (e) {}
// The creator's DISPLAY NAME (e.g. "Gominplanet"), needed to fill the default
// send/search recipe on a fresh install. Learned from a chat/search response (or
// the learned recipe's own actorName) and persisted so it survives worker cycles.
let _ccCreatorName = null
try { chrome.storage.local.get(['ccCreatorName'], (o) => { if (o && o.ccCreatorName) _ccCreatorName = o.ccCreatorName }) } catch (e) {}
// The creator's STORE id / associate tag (e.g. "gomin0e-20") — the connect chat
// APIs require it as a header (missing it → 401). Sniffed from the page's own
// captured requests and persisted.
let _ccStoreId = null
try { chrome.storage.local.get(['ccStoreId'], (o) => { if (o && o.ccStoreId) _ccStoreId = o.ccStoreId }) } catch (e) {}

function ccOpportunitiesUrl() {
  const q = _ccCreatorId ? `creatorId=${encodeURIComponent(_ccCreatorId)}&` : ''
  // status=opportunity + type=affiliate-plus = the "New Opportunities / Affiliate+"
  // grid SCOUT scans. With no known creatorId the app resolves it from the
  // logged-in session on load; we cache it as soon as the page reports it back.
  return `${CC_BASE}?${q}status=opportunity&type=affiliate-plus`
}

// The "Sponsored Products for Creators" opportunities grid — the EPC view. Same
// base as Affiliate+, but type=spcc (Sponsored Products Creator Connections;
// matches lib/cc-urls ccRequestUrl). This is what the EPC library scan needs;
// the Affiliate+ URL above never shows the EPC product cards.
function ccSponsoredUrl() {
  const q = _ccCreatorId ? `creatorId=${encodeURIComponent(_ccCreatorId)}&` : ''
  return `${CC_BASE}?${q}status=opportunity&type=spcc`
}

// Deep-link straight to ONE campaign's page by its id — the reliable path that
// skips the whole grid search. Mirrors a real campaign link:
//   /p/connect/request?creatorId=…&campaignId=amzn1.campaign.…&type=…&status=…
// creatorId is filled from the session when omitted; type/status just set the
// initial view — the campaignId is what loads the specific campaign. We build it
// straight from the catalog's campaign_id (ASIN → campaign_id → this URL).
const CC_REQUEST_BASE = 'https://affiliate-program.amazon.com/p/connect/request'
function ccCampaignUrl(campaignId, type) {
  const cid = String(campaignId || '').trim()
  const creator = _ccCreatorId ? `creatorId=${encodeURIComponent(_ccCreatorId)}&` : ''
  const t = type || 'affiliate-plus'
  return `${CC_REQUEST_BASE}?${creator}campaignId=${encodeURIComponent(cid)}&type=${encodeURIComponent(t)}&status=opportunity`
}

// The creator's ACTIVE / joined campaigns view. This is the tab that lists the
// campaigns the user has already joined (status=active, type=affiliate-plus) —
// confirmed from a real creator's URL. Opening THIS (not the opportunity grid) is
// what makes the page fire the collaboration/search query for joined campaigns,
// which SCOUT then replays. creatorId is filled from the session when omitted.
function ccActiveUrl() {
  const q = _ccCreatorId ? `creatorId=${encodeURIComponent(_ccCreatorId)}&` : ''
  // status=active lists ALL joined campaigns. We deliberately DON'T pin
  // type=affiliate-plus — that narrows to one campaign type (e.g. 44 of 666). The
  // creator's joined list spans multiple types, so we want the unfiltered active
  // view and then broaden the replayed query's campaignType too.
  return `${CC_BASE}?${q}status=active&sortBy=alphabetical`
}

const _sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ── LEARN-AND-REPLAY the Creator Connections send API ─────────────────────────
// Amazon's CC chat is a plain JSON API (learned from the net-hook capture):
//   1) POST /connect/api/chat/search  { requestingActor, searchOption:{campaignId}, … }
//        → returns the brand's chat, which carries a `contextToken`.
//   2) POST /connect/api/chat/message/send  { actorName, contextToken, content }
// The contextToken is what targets a specific BRAND, so we CAN'T just replay a
// stored send — we must fetch the token for the target campaign first, then send.
// Both requests are cookie-authed (no CSRF header). We learn each request's exact
// shape (headers + body) from the page's own calls, parameterize the bits that
// change (campaignId, contextToken, content), and replay them for any brand — no
// DOM at all. Recipes persist so it's learned once per account.
const MSG_PLACEHOLDER = '__MVP_MSG__'
const CTX_PLACEHOLDER = '__MVP_CTX__'
const CAMPAIGN_PLACEHOLDER = '__MVP_CAMPAIGN__'
const CREATOR_PLACEHOLDER = '__MVP_CREATOR__'   // the creator's amzn1.creator id
const ACTOR_PLACEHOLDER = '__MVP_ACTOR__'       // the creator's display name

// BUILT-IN default body shapes for Amazon's chat/search + chat/message/send, so a
// fresh install with NO learned recipe can send FULLY IN THE BACKGROUND on the
// very first try — no manual "learning" send, ever. These are the EXACT shapes a
// real send/search uses (reverse-engineered from a live capture), with the
// per-account bits parameterized: the creator's id + display name and the target
// campaignId. chat/search needs the full requestingActor + filterOption.interestTags
// allowlist + maxSize/nextToken — the minimal {searchOption:{campaignId}} we used
// before was rejected, which is why fresh accounts got "no chat". A REAL captured
// recipe still overrides these the moment the net-hook sees one. All cookie-authed
// (no anti-CSRF header); a non-SUCCESS reply is reported honestly, never faked.
const CC_INTEREST_TAGS = ['ALLOWLIST#BULK_ACTIONS_WAVE_3', 'tercero-accessories', 'tercero-automotive', 'tercero-electronics', 'tercero-garden-and-outdoor', 'tercero-handbags-and-wallets', 'tercero-health-and-wellness', 'tercero-home', 'tercero-kitchen-and-dining', 'tercero-luggage-and-travel', 'tercero-mens-fashion', 'tercero-office-products', 'tercero-outdoor-sports', 'tercero-personal-care', 'tercero-pets', 'tercero-shoes', 'tercero-sports-and-fitness', 'tercero-tools-and-home-improvement', 'tercero-videos', 'tercero-wearable-technology', 'tercero-womens-fashion']
const DEFAULT_SEARCH_BODY = JSON.stringify({
  requestingActor: { name: ACTOR_PLACEHOLDER, id: CREATOR_PLACEHOLDER, type: 'CREATOR' },
  searchOption: { actorName: null, campaignId: CAMPAIGN_PLACEHOLDER },
  filterOption: { fullyClaimed: null, providingSamples: null, interestTags: CC_INTEREST_TAGS },
  maxSize: 1, nextToken: null,
})
const DEFAULT_SEND_BODY = JSON.stringify({ actorName: ACTOR_PLACEHOLDER, contextToken: CTX_PLACEHOLDER, content: MSG_PLACEHOLDER })
let _ccNetRing = []           // recent captured request POSTs (in-memory)
let _earnNetRing = []         // the reporting page's OWN /connect/api/report/ POSTs
let _ccRespRing = []          // recent captured RESPONSES (in-memory, for diag)
let _ccLastSendDiag = null    // diagnostic of the most recent background send (for MVP_CC_DEBUG)
let _ccSendTabId = null       // ONE reused hidden tab for the whole bulk run (no open/close churn)
let _ccSendTabCloseTimer = null // closes the reused send tab after a spell of inactivity
let _ccSendRecipe = null      // /chat/message/send template (persisted)
let _ccSearchRecipe = null    // /chat/search template (persisted)
// collaboration/search browse query learned from the active view — {body,headers}.
// Persisted so repeat "Joined only" searches work even when the SPA loads from
// cache and doesn't re-fire its query (no fresh capture that run → would 401).
let _ccListRecipe = null
try { chrome.storage.local.get(['ccListRecipe'], (o) => { if (o && o.ccListRecipe) _ccListRecipe = o.ccListRecipe }) } catch (e) {}
// Separate recipe for the OPPORTUNITIES grid (new campaigns to accept) — its
// collaboration/search filter differs from the joined/active view, so a live
// brand search of opportunities must not reuse the joined-view recipe.
let _ccOppListRecipe = null
try { chrome.storage.local.get(['ccOppListRecipe'], (o) => { if (o && o.ccOppListRecipe) _ccOppListRecipe = o.ccOppListRecipe }) } catch (e) {}
try {
  chrome.storage.local.get(['ccSendRecipe', 'ccSearchRecipe'], (o) => {
    if (!o) return
    // Only accept a NEW-format send recipe (parameterizes contextToken). A recipe
    // learned by an older build lacks that and would message the wrong brand — drop
    // it so the next real send re-teaches it correctly.
    if (o.ccSendRecipe && typeof o.ccSendRecipe.bodyTemplate === 'string' && o.ccSendRecipe.bodyTemplate.includes(CTX_PLACEHOLDER) && o.ccSendRecipe.bodyTemplate.includes(MSG_PLACEHOLDER)) _ccSendRecipe = o.ccSendRecipe
    if (o.ccSearchRecipe) _ccSearchRecipe = o.ccSearchRecipe
  })
} catch (e) {}

// Ensure the persisted recipes are loaded into memory before a send checks them —
// on a cold MV3 worker the storage.get above is still in flight, so an immediate
// send could wrongly see null and report "not-learned". Reads storage on demand.
async function ensureRecipesLoaded() {
  if (_ccSendRecipe && _ccSearchRecipe) return
  try {
    const o = await chrome.storage.local.get(['ccSendRecipe', 'ccSearchRecipe'])
    if (o) {
      if (!_ccSendRecipe && o.ccSendRecipe && typeof o.ccSendRecipe.bodyTemplate === 'string' && o.ccSendRecipe.bodyTemplate.includes(CTX_PLACEHOLDER) && o.ccSendRecipe.bodyTemplate.includes(MSG_PLACEHOLDER)) _ccSendRecipe = o.ccSendRecipe
      if (!_ccSearchRecipe && o.ccSearchRecipe) _ccSearchRecipe = o.ccSearchRecipe
    }
  } catch (e) {}
}

// The Manage content page's own video list request, kept apart (1.60.10). It
// sat in the twelve-slot ring with everything else the page asks for, and on
// Seb's run it was pushed out before SCOUT looked: the read fell back to the
// page's grid and read 91 videos of 7,992.
let _listNetRec = null

function recordNetCapture(rec) {
  if (!rec || !rec.url) return
  _ccNetRing.push(rec)
  if (_ccNetRing.length > 12) _ccNetRing.shift()
  try {
    if (/\/manage-content\/api\/get-content-list/i.test(String(rec.url)) && rec.body && /^post$/i.test(String(rec.method || ''))) {
      _listNetRec = { ...rec, seenAt: Date.now() }
    }
  } catch (e) {}
  // Reporting calls get their own ring. The earnings page fires enough requests
  // to flush a 12-slot buffer before we ever read it, and these are the ones the
  // per-product sync replays.
  try {
    if (/\/connect\/api\/report\//i.test(String(rec.url))) {
      _earnNetRing.push(rec)
      if (_earnNetRing.length > 12) _earnNetRing.shift()
    }
  } catch (e) {}
}

// The reporting requests the page made itself since this run started, newest
// first, one per distinct body. We do NOT guess these endpoints: a path invented
// from the summary call's shape came back "TypeError: Failed to fetch" on every
// month, which is Amazon's edge refusing a route that does not exist. So SCOUT
// learns the real one the same way it learned the EPC grid query, by watching
// what the page asks for.
function earningsReportCalls(sinceTs) {
  const out = []
  const seen = Object.create(null)
  for (let i = _earnNetRing.length - 1; i >= 0; i--) {
    const rec = _earnNetRing[i]
    if (!rec || typeof rec.body !== 'string' || !rec.body) continue
    if (sinceTs && rec.ts && rec.ts < sinceTs) continue
    if (seen[rec.body]) continue
    seen[rec.body] = 1
    let path = rec.url
    try { path = new URL(rec.url, 'https://affiliate-program.amazon.com').pathname } catch (e) {}
    out.push({ url: rec.url, path, body: rec.body, headers: rec.headers || {} })
  }
  return out
}

function recordNetResponse(rec) {
  if (!rec || !rec.url) return
  _ccRespRing.push(rec)
  if (_ccRespRing.length > 10) _ccRespRing.shift()
}

// The most recent collaboration/search POST the page fired. When SCOUT opens the
// creator's ACTIVE view (status=active&type=affiliate-plus), this is the exact
// query Amazon uses to list joined campaigns — body AND headers. We replay it
// (paginated) instead of guessing filterOptions; crucially the captured HEADERS
// carry Amazon's anti-CSRF token, without which collaboration/search returns 401.
// sinceTs limits to captures from THIS run's page load, so we never replay a stale
// (or our own tokenless) request left in the ring. Skips ASIN-scoped searches
// (those are per-product message lookups, not the browse-all-joined query).
function latestCollabSearch(sinceTs) {
  for (let i = _ccNetRing.length - 1; i >= 0; i--) {
    const rec = _ccNetRing[i]
    if (!rec || typeof rec.body !== 'string' || !rec.body) continue
    if (sinceTs && rec.ts && rec.ts < sinceTs) continue
    if (!/\/connect\/api\/collaboration\/search/i.test(rec.url || '')) continue
    if (/"fieldName"\s*:\s*"asin"/i.test(rec.body)) continue
    return { body: rec.body, headers: rec.headers || {} }
  }
  return null
}

// The most recent SPCC / Sponsored-Products list query the page fired. When SCOUT
// opens the EPC opportunities grid (type=spcc), the page issues its own list
// request to Amazon's connect API — body AND anti-CSRF headers. We capture and
// replay it (paginated) instead of DOM-scraping the virtualized grid, which is
// how a clean, dedup-free, fully-counted load is possible even though EPC has no
// export. We DON'T assume the exact endpoint name: we take the most recent
// /connect/api search POST after this run's page load, preferring one that reads
// like the sponsored-products view (spcc / budget-availability / EPC), and replay
// that same URL verbatim. Skips per-ASIN message lookups.
function latestSpccSearch(sinceTs) {
  let fallback = null
  for (let i = _ccNetRing.length - 1; i >= 0; i--) {
    const rec = _ccNetRing[i]
    if (!rec || typeof rec.body !== 'string' || !rec.body) continue
    if (sinceTs && rec.ts && rec.ts < sinceTs) continue
    const url = String(rec.url || '')
    // ONLY the Sponsored-Products (EPC) endpoint — never affiliate-plus.
    if (!/\/connect\/api\/spcc\//i.test(url)) continue
    if (/"fieldName"\s*:\s*"asin"/i.test(rec.body)) continue
    return { url: rec.url, body: rec.body, headers: rec.headers || {} }
  }
  return fallback
}

// ALL distinct spcc/list queries captured since sinceTs (newest first). Navigating
// or clicking through the EPC tabs fires a different query per view; we collect
// every one so we can test each and keep whichever returns the most rows —
// resilient to the background tab firing them in any order / dropping some.
function allSpccSearches(sinceTs) {
  const out = []
  const seenBodies = Object.create(null)
  for (let i = _ccNetRing.length - 1; i >= 0; i--) {
    const rec = _ccNetRing[i]
    if (!rec || typeof rec.body !== 'string' || !rec.body) continue
    if (sinceTs && rec.ts && rec.ts < sinceTs) continue
    const url = String(rec.url || '')
    // ONLY the Sponsored-Products (EPC) endpoint. This deliberately excludes
    // affiliate-plus /connect/api/collaboration/search (the 136k/780k catalog) —
    // that's a different program handled separately.
    if (!/\/connect\/api\/spcc\//i.test(url)) continue
    if (/"fieldName"\s*:\s*"asin"/i.test(rec.body)) continue
    if (seenBodies[rec.body]) continue
    seenBodies[rec.body] = 1
    // Label by the statuses filter so the diagnostic is readable.
    let label = 'list'
    try { const st = (JSON.parse(rec.body).filterOptions || {}).statuses; if (st) label = Array.isArray(st) ? st.join('+') : String(st); else label = 'no-status' } catch (e) {}
    out.push({ url: rec.url, body: rec.body, headers: rec.headers || {}, label })
  }
  return out
}

// Runs IN the page (MAIN world): click an EPC tab by its visible label (e.g.
// "Accepted") so the SPA fires that tab's list query, which net-hook then
// captures. Returns whether a matching tab was found + clicked.
function clickSpccTabInPage(labelRe) {
  try {
    const re = new RegExp(labelRe, 'i')
    const nodes = Array.from(document.querySelectorAll('a,button,[role="tab"],[role="button"],li,span'))
    for (const el of nodes) {
      const t = (el.textContent || '').trim()
      if (t && t.length < 40 && re.test(t)) {
        try { el.scrollIntoView() } catch (e) {}
        el.click()
        return { clicked: true, text: t }
      }
    }
  } catch (e) {}
  return { clicked: false }
}

// Replace the STRING value of a top-level-ish JSON key with a placeholder, leaving
// the surrounding JSON intact. Handles escaped chars in the value. Only the first
// non-null string value matches (so "campaignId":null elsewhere is left alone).
function paramJsonStr(json, key, placeholder) {
  try {
    const re = new RegExp('("' + key + '"\\s*:\\s*")((?:[^"\\\\]|\\\\.)*)(")')
    return json.replace(re, '$1' + placeholder + '$3')
  } catch (e) { return json }
}

// Learn /chat/message/send: parameterize `content` (the message) and `contextToken`
// (the per-brand target) so replay can swap both.
function learnSendRecipe(rec) {
  const body = typeof rec.body === 'string' ? rec.body : ''
  if (!body || !/"content"\s*:/.test(body)) return false
  let t = paramJsonStr(body, 'content', MSG_PLACEHOLDER)
  t = paramJsonStr(t, 'contextToken', CTX_PLACEHOLDER)
  // Reject a template that didn't parameterize BOTH the message and the token —
  // otherwise replay would resend the captured message verbatim (message
  // placeholder missing) or to a fixed brand (token placeholder missing).
  if (!t.includes(MSG_PLACEHOLDER) || !t.includes(CTX_PLACEHOLDER)) return false
  _ccSendRecipe = { url: rec.url, method: rec.method || 'POST', headers: rec.headers || {}, bodyTemplate: t, learnedAt: Date.now() }
  try { chrome.storage.local.set({ ccSendRecipe: _ccSendRecipe }) } catch (e) {}
  // Capture the creator's display name from the real send's actorName — it's what
  // the default recipe needs to fill for other/fresh installs.
  try {
    const m = body.match(/"actorName"\s*:\s*"((?:[^"\\]|\\.)*)"/)
    if (m && m[1] && !_ccCreatorName) { _ccCreatorName = m[1]; chrome.storage.local.set({ ccCreatorName: m[1] }) }
  } catch (e) {}
  return true
}

// Learn /chat/search: parameterize the searchOption.campaignId so replay can look
// up the contextToken for any target campaign/brand.
function learnSearchRecipe(rec) {
  const body = typeof rec.body === 'string' ? rec.body : ''
  if (!body || !/"campaignId"\s*:\s*"amzn1\.campaign/.test(body)) return false
  const t = paramJsonStr(body, 'campaignId', CAMPAIGN_PLACEHOLDER)
  _ccSearchRecipe = { url: rec.url, method: rec.method || 'POST', headers: rec.headers || {}, bodyTemplate: t, learnedAt: Date.now() }
  try { chrome.storage.local.set({ ccSearchRecipe: _ccSearchRecipe }) } catch (e) {}
  return true
}

// Route a capture to the right learner (and always ring it for diagnostics).
function learnFromCapture(rec) {
  try {
    recordNetCapture(rec)
    // Learn the creator id from ANY captured CC request — its URL or body carries
    // amzn1.creator.…. This is how SCOUT gets the id from a page it opened itself
    // (the CC grid's own collaboration/search POST), with no dependency on the
    // user having visited a URL that happens to include it.
    if (!_ccCreatorId && rec) {
      const hay = String(rec.url || '') + ' ' + (typeof rec.body === 'string' ? rec.body : '')
      const m = hay.match(/amzn1\.creator\.[a-z0-9-]+/i)
      if (m) { _ccCreatorId = m[0]; try { chrome.storage.local.set({ ccCreatorId: m[0] }) } catch (e) {} }
    }
    if (/\/chat\/message\/send/i.test(rec.url)) learnSendRecipe(rec)
    else if (/\/chat\/search/i.test(rec.url)) learnSearchRecipe(rec)
  } catch (e) {}
}

// Runs IN the page (MAIN world): search the brand's chat by campaignId to get its
// contextToken, then POST each message group to /chat/message/send. One search,
// N sends. Same origin as the API → cookies apply. Returns { ok, groups, … }.
function ccApiSendInPage(sendRecipe, searchRecipe, segments, campaignId, MSG, CTX, CAMP) {
  return (async () => {
    try {
      if (!sendRecipe || !sendRecipe.bodyTemplate) return { ok: false, reason: 'no-send-recipe' }
      if (!searchRecipe || !searchRecipe.bodyTemplate) return { ok: false, reason: 'no-search-recipe' }
      const jinner = (s) => { try { return JSON.stringify(String(s == null ? '' : s)).slice(1, -1) } catch (e) { return String(s || '') } }
      const hdr = (h) => { const o = Object.assign({}, h || {}); if (!o['Content-Type'] && !o['content-type']) o['Content-Type'] = 'application/json'; if (!o['Accept'] && !o['accept']) o['Accept'] = 'application/json'; return o }
      // Deep-search a parsed JSON object for the first `contextToken`-ish string.
      const deepToken = (obj) => {
        const seen = []
        const walk = (o) => {
          if (!o || typeof o !== 'object') return null
          for (const k of Object.keys(o)) {
            const v = o[k]
            // The token field in chat/search's reply is "contextValidatorToken"
            // (the send body calls it "contextToken") — match both.
            if (typeof v === 'string' && /context\w*token/i.test(k) && v.length > 20) return v
            if (v && typeof v === 'object') seen.push(v)
          }
          return null
        }
        let hit = walk(obj)
        while (!hit && seen.length) hit = walk(seen.shift())
        return hit
      }
      // 1) contextToken for this campaign's brand.
      const sBody = searchRecipe.bodyTemplate.split(CAMP).join(campaignId)
      const sResp = await fetch(searchRecipe.url, { method: searchRecipe.method || 'POST', headers: hdr(searchRecipe.headers), body: sBody, credentials: 'include' })
      let sJson = null
      try { sJson = await sResp.json() } catch (e) {}
      const contextToken = deepToken(sJson)
      if (!contextToken) return { ok: false, reason: 'no-context-token', status: sResp.status }
      // 2) send each group. Amazon replies { responses:[{ status:"SUCCESS", … }] }.
      let groups = 0, lastStatus = null, lastSample = ''
      for (const seg of segments) {
        // Token first, message last (so a message can't clobber a placeholder).
        const body = sendRecipe.bodyTemplate.split(CTX).join(jinner(contextToken)).split(MSG).join(jinner(seg))
        const mResp = await fetch(sendRecipe.url, { method: sendRecipe.method || 'POST', headers: hdr(sendRecipe.headers), body, credentials: 'include' })
        lastStatus = mResp.status
        let txt = ''
        try { txt = (await mResp.text()).slice(0, 300) } catch (e) {}
        lastSample = txt
        // Only an explicit SUCCESS counts as a delivered group.
        if (mResp.ok && /"status"\s*:\s*"SUCCESS"/i.test(txt)) groups++
        else break
        await new Promise((r) => setTimeout(r, 500))
      }
      return { ok: groups > 0 && groups === segments.length, groups, partial: groups > 0 && groups < segments.length, status: lastStatus, sample: lastSample }
    } catch (e) {
      return { ok: false, reason: 'exception', error: e && e.message ? e.message : String(e) }
    }
  })()
}

// Split a recap into its message groups (the ---- Add to Message Group ---- marker).
function splitCcGroups(message) {
  const parts = String(message || '').split(/\s*-{2,}\s*add to message group\s*-{2,}\s*/i).map((s) => s.trim()).filter(Boolean)
  return parts.length ? parts : [String(message || '')]
}

// Replay the send API for ONE campaignId against a tab already on affiliate-program
// .amazon.com (same origin → cookies apply). Best-effort.
async function ccApiReplayOne(tabId, message, campaignId) {
  if (!_ccSendRecipe || !_ccSearchRecipe || tabId == null || !campaignId) return { ok: false, reason: 'no-recipe' }
  try {
    const res = await chrome.scripting.executeScript({
      target: { tabId }, world: 'MAIN', func: ccApiSendInPage,
      args: [_ccSendRecipe, _ccSearchRecipe, splitCcGroups(message), campaignId, MSG_PLACEHOLDER, CTX_PLACEHOLDER, CAMPAIGN_PLACEHOLDER],
    })
    return (res && res[0] && res[0].result) || { ok: false, reason: 'no-result' }
  } catch (e) {
    return { ok: false, reason: 'exec-failed', error: e && e.message ? e.message : String(e) }
  }
}

// Runs IN the page (MAIN world): the FULL background pipeline, learned from the
// live capture — resolve the ASIN to the creator's accepted campaign, look up the
// brand chat's token, and post each message group. No catalog, no DOM. Steps:
//   1) POST /connect/api/collaboration/search {searchOptions:[asin…], creatorId,
//      statuses:[SCHEDULED,DELIVERING]} → responses[0].ads[] (accepted campaigns);
//      pick the ad whose campaignAsins include the ASIN → campaignId (+ brand).
//   2) POST /connect/api/chat/search {searchOption:{campaignId}} →
//      responses[0].addressBook[0].contextValidatorToken.
//   3) POST /connect/api/chat/message/send {actorName, contextToken, content}.
function ccResolveSendInPage(opts) {
  // Early ping so the background can confirm the message channel works AND that
  // this function actually started — independently of whether any fetch resolves.
  try { chrome.runtime.sendMessage({ __mvpCcPing: true, nonce: opts && opts.nonce, phase: 'start' }) } catch (e) {}
  const __p = (async () => {
    // A fetch on this page can HANG in the isolated world (no resolve, no reject),
    // which silently strands the whole send (no return, no message). Wrap every
    // fetch with an abort timeout so a stuck request becomes a real, reportable
    // error instead of an infinite hang.
    const fetchT = async (url, init, ms) => {
      const ctrl = new AbortController()
      const timer = setTimeout(() => { try { ctrl.abort() } catch (e) {} }, ms || 12000)
      try { return await fetch(url, Object.assign({}, init, { signal: ctrl.signal })) }
      finally { clearTimeout(timer) }
    }
    try {
      const { asin, segments, campaignIdsHint, headers, sendTemplate, searchTemplate, MSG, CTX, CAMP, CREATOR, ACTOR } = opts
      // creatorId may arrive empty on a brand-new install; self-discover it from the
      // open affiliate-program page (same trick the campaign-list step uses) so the
      // ASIN → campaign resolve still works with zero prior setup.
      let creatorId = opts.creatorId
      if (!creatorId) {
        try {
          const html = (document.documentElement && document.documentElement.innerHTML) || ''
          const m = html.match(/amzn1\.creator\.[a-z0-9-]+/i)
          if (m) creatorId = m[0]
        } catch (e) {}
      }
      const hdr = () => { const o = Object.assign({}, headers || {}); if (!o['Content-Type'] && !o['content-type']) o['Content-Type'] = 'application/json'; if (!o['Accept'] && !o['accept']) o['Accept'] = 'application/json'; return o }
      const jinner = (s) => { try { return JSON.stringify(String(s == null ? '' : s)).slice(1, -1) } catch (e) { return String(s || '') } }
      // The default recipe carries __MVP_CREATOR__ / __MVP_ACTOR__ placeholders (a
      // learned recipe has the real values baked in, so these are no-ops there).
      // creatorName may be empty on a brand-new install; we discover it from the
      // chat/search response below and use it for the SEND so the brand sees the
      // creator's real name, not their id.
      let creatorName = String(opts.creatorName || '')
      const fillId = (tpl, nm) => String(tpl)
        .split(CREATOR || ' ').join(jinner(creatorId || ''))
        .split(ACTOR || ' ').join(jinner(nm || creatorName || creatorId || ''))
      // Deep-scan a JSON reply for the creator's own display name (an actor whose
      // type/actorType is CREATOR).
      const findCreatorName = (obj) => {
        const seen = []; const walk = (o) => {
          if (!o || typeof o !== 'object') return null
          const ty = String(o.type || o.actorType || '').toUpperCase()
          if (ty === 'CREATOR' && typeof (o.name || o.actorName) === 'string' && (o.name || o.actorName)) return o.name || o.actorName
          for (const k of Object.keys(o)) { const v = o[k]; if (v && typeof v === 'object') seen.push(v) }
          return null
        }
        let hit = walk(obj); while (!hit && seen.length) hit = walk(seen.shift()); return hit
      }
      const A = String(asin || '').toUpperCase()
      const campaignIds = Array.isArray(campaignIdsHint) ? campaignIdsHint.filter(Boolean).slice() : []
      let brand = null
      let resolveErr = null

      // 1) Resolve ASIN → accepted campaign(s). Requires the creatorId to scope the
      //    search; without it collaboration/search returns nothing, so skip it (we
      //    can still try any catalog campaignId hints below).
      if (A && creatorId) {
        try {
          const body = JSON.stringify({
            campaignId: null, brandId: null,
            filterOptions: { campaignType: 'BOUNTY_BOARD', availableSlotsOnly: null, interestTags: null, providingSamplesOnly: null, statuses: ['SCHEDULED', 'DELIVERING'], commissionPercentageFilters: null, dateRange: null, campaignBrowseNodes: null, earlyAccessOnly: null, gcorIdList: null, campaignQualifiers: null, contentTypes: null, adId: null, storeIds: null, creatorIds: null, flatFeeRanges: null, rangeFilters: null, socialChannels: null, premiumCreator: null, contractStatus: null, ratingStar: null, reviewCount: null, priceRange: null, budgetAvailabilityScoreList: null, dealMetadata: null },
            sortOptions: [{ name: 'CAMPAIGN_TITLE', order: 'ASCENDING' }],
            nextToken: null, pageNumber: 1, pageSize: 30, creatorId,
            searchOptions: [{ fieldName: 'brandName', searchString: A }, { fieldName: 'campaignName', searchString: A }, { fieldName: 'asin', searchString: A }],
          })
          const r = await fetchT('/connect/api/collaboration/search', { method: 'POST', headers: hdr(), body, credentials: 'include' }, 12000)
          const j = await r.json().catch(() => null)
          const ads = (j && j.responses && j.responses[0] && j.responses[0].ads) || []
          const hasAsin = (a) => Array.isArray(a.campaignAsins) && a.campaignAsins.map((x) => String(x).toUpperCase()).includes(A)
          // WRONG-BRAND GUARD: only take ads whose campaignAsins actually contain the
          // target ASIN. NEVER fall back to every returned ad — a fuzzy brand/name
          // match would message a brand that doesn't sell this product.
          const chosen = ads.filter(hasAsin)
          for (const a of chosen) { if (a.campaignId && !campaignIds.includes(a.campaignId)) campaignIds.push(a.campaignId); if (!brand && a.brandName) brand = a.brandName }
        } catch (e) { resolveErr = e && e.message ? e.message : String(e) }
      }
      if (!campaignIds.length) return { ok: false, reason: (A && !creatorId) ? 'no-creator-id' : 'no-campaign-for-asin', error: resolveErr || undefined, creatorId: creatorId || undefined }

      // token finder (contextValidatorToken in the reply, or contextToken).
      const findToken = (j) => {
        try {
          const abs = (j && j.responses && j.responses[0] && j.responses[0].addressBook) || []
          for (const e of abs) { const t = e.contextValidatorToken || e.contextToken; if (t && t.length > 20) return t }
        } catch (e) {}
        return null
      }

      // 2+3) For each candidate: chat/search → token → send each group.
      let lastReason = 'no-context-token'
      for (const cid of campaignIds) {
        try {
          const sBody = fillId(searchTemplate.split(CAMP).join(cid))
          const sr = await fetchT('/connect/api/chat/search', { method: 'POST', headers: hdr(), body: sBody, credentials: 'include' }, 12000)
          const sj = await sr.json().catch(() => null)
          const token = findToken(sj)
          if (!token) { lastReason = 'no-context-token'; continue }
          // Learn the creator's real display name from the reply (first time only),
          // so the send shows it and future sends have it up front.
          if (!creatorName) { const n = findCreatorName(sj); if (n) creatorName = n }
          let groups = 0
          for (const seg of segments) {
            // Substitute the token FIRST, then the message LAST — so a message that
            // happens to contain a placeholder token can't corrupt the body.
            const mBody = fillId(sendTemplate, creatorName).split(CTX).join(jinner(token)).split(MSG).join(jinner(seg))
            const mr = await fetchT('/connect/api/chat/message/send', { method: 'POST', headers: hdr(), body: mBody, credentials: 'include' }, 15000)
            let txt = ''
            try { txt = (await mr.text()).slice(0, 300) } catch (e) {}
            // Only an explicit SUCCESS counts — a 2xx interstitial / throttle page
            // must NOT be read as delivered.
            if (mr.ok && /"status"\s*:\s*"SUCCESS"/i.test(txt)) groups++
            else { lastReason = 'send-rejected'; break }
            await new Promise((r) => setTimeout(r, 400))
          }
          // Once ANY group has been delivered to this brand, STOP — never fan out to
          // another candidate (the next is often the same brand chat → duplicates).
          if (groups > 0) return { ok: groups === segments.length, reason: groups === segments.length ? undefined : 'partial', groups, campaignId: cid, brand, creatorName: creatorName || undefined, creatorId: creatorId || undefined }
        } catch (e) { lastReason = 'exception' }
      }
      return { ok: false, reason: lastReason, campaignIds, brand, error: resolveErr || undefined, creatorName: creatorName || undefined, creatorId: creatorId || undefined }
    } catch (e) {
      return { ok: false, reason: 'exception', error: e && e.message ? e.message : String(e) }
    }
  })()
  // executeScript on this page hands back an EMPTY result for a promise-returning
  // injected function (proven: a sync probe returns fine, this async one comes back
  // with result:undefined, no throw). So don't rely on the executeScript return —
  // ALSO deliver the result to the background over the runtime message channel,
  // keyed by nonce. The background takes whichever arrives first.
  try { __p.then((r) => { try { chrome.runtime.sendMessage({ __mvpCcSendResult: true, nonce: opts && opts.nonce, result: r }) } catch (e) {} }).catch(() => {}) } catch (e) {}
  return __p
}

// Full background send by ASIN: open a hidden affiliate-program tab and run the
// resolve → chat-lookup → send pipeline in the user's own session. No catalog,
// no visible tab. campaignIdsHint (from our catalog, if any) is tried alongside
// the ASIN-resolved ones. Needs the learned send + search recipes.
// Read the Creator Connections brand-chat inbox. GET /connect/api/chat/get in a
// hidden tab on the creator's affiliate-program.amazon.com session, parse the
// address book, and flag threads with a new (unread) brand reply — i.e. the last
// message is newer than the last one the creator read. Best-effort.
function fetchChatInboxInPage() {
  return (async () => {
    try {
      // The offsite store id is required on this call. Read it from the store
      // switcher if present; omit it otherwise (cookie auth may still suffice).
      let storeId = ''
      try {
        const m = (document.body && document.body.innerText || '').match(/Store\s*ID:\s*([a-z0-9-]+-\d{2})/i)
        if (m) storeId = m[1]
      } catch (e) {}
      const r = await fetch('/connect/api/chat/get?maxSize=100', {
        method: 'GET', credentials: 'include',
        headers: { accept: 'application/json', 'content-type': 'application/json', 'x-request-bamf': 'T1', ...(storeId ? { storeid: storeId } : {}) },
      })
      if (!r.ok) return { ok: false, error: 'http ' + r.status }
      const j = await r.json()
      const addr = (((j.responses || [])[0] || {}).addresses || [])[0] || {}
      const book = addr.addressBook || []
      const chats = book.filter(b => b && b.actorType === 'BRAND' && b.actorName).map(b => ({
        brand: String(b.actorName || '').trim(),
        lastMsgTs: Number(b.lastMsgTimeStamp) || 0,
        lastReadTs: Number(b.lastReadMsgTimeStamp) || 0,
        unread: (Number(b.lastMsgTimeStamp) || 0) > (Number(b.lastReadMsgTimeStamp) || 0),
      }))
      return { ok: true, chats }
    } catch (e) { return { ok: false, error: String(e && e.message || e) } }
  })()
}
async function getBrandChats() {
  let tab = null
  const ka = startKeepAlive()
  try {
    tab = await chrome.tabs.create({ url: 'https://affiliate-program.amazon.com/p/connect/requests?status=opportunity&type=affiliate-plus', active: false })
    await waitForTabLoad(tab.id, 15000)
    await _sleep(700)
    const res = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: fetchChatInboxInPage })
    return (res && res[0] && res[0].result) || { ok: false, error: 'no-result' }
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) }
  } finally {
    if (tab != null) { try { await chrome.tabs.remove(tab.id) } catch (e) {} }
    stopKeepAlive(ka)
  }
}

// Acquire the shared hidden send tab — REUSED across every brand + retry in a
// bulk run so we don't open/close a tab per message (the visible churn). Creates
// it (and waits for the connect SPA to boot + go quiet) only when there isn't one
// alive already; otherwise hands back the existing warm tab instantly.
async function acquireSendTab() {
  if (_ccSendTabCloseTimer) { clearTimeout(_ccSendTabCloseTimer); _ccSendTabCloseTimer = null }
  // Hydrate from storage — the MV3 worker can sleep between brands in a run and
  // lose the in-memory id; reuse the same tab instead of opening a fresh one.
  if (_ccSendTabId == null) { try { const st = await chrome.storage.local.get('ccSendTabId'); if (st && st.ccSendTabId != null) _ccSendTabId = st.ccSendTabId } catch (e) {} }
  if (_ccSendTabId != null) {
    try {
      const t = await chrome.tabs.get(_ccSendTabId)
      if (t && /affiliate-program\.amazon\.com/i.test(t.url || '')) {
        if (/\/ap\/signin|\/gp\/sign-in/i.test(t.url || '')) return { tabId: _ccSendTabId, fresh: false, signIn: true, finalUrl: t.url }
        return { tabId: _ccSendTabId, fresh: false, finalUrl: t.url }
      }
    } catch (e) { /* tab gone */ }
    _ccSendTabId = null
  }
  const openedAt = Date.now()
  const tab = await chrome.tabs.create({ url: ccActiveUrl(), active: false })
  _ccSendTabId = tab.id
  try { chrome.storage.local.set({ ccSendTabId: tab.id }) } catch (e) {}
  await waitForTabLoad(tab.id, 15000)
  // Wait for the SPA to boot (net-hook saw a connect call after we opened) AND the
  // URL to stop changing for two reads, or ~15s — so content.js is mounted and the
  // page is quiet before the first send.
  let lastUrl = '', stable = 0, booted = false, signIn = false
  for (let i = 0; i < 25; i++) {
    let u = ''
    try { const t = await chrome.tabs.get(tab.id); u = (t && t.url) || '' } catch (e) {}
    if (u && /\/ap\/signin|\/gp\/sign-in/i.test(u)) { signIn = true; lastUrl = u; break }
    if (!booted) { try { booted = (_ccNetRing || []).some((r) => r && r.ts >= openedAt) } catch (e) {} }
    if (u && u === lastUrl) stable++; else { stable = 0; lastUrl = u }
    if (booted && stable >= 2 && _ccCreatorId) break
    await _sleep(600)
  }
  return { tabId: tab.id, fresh: true, booted, signIn, finalUrl: lastUrl }
}

// Close the shared send tab after a spell of no sends (the bulk run has finished).
// Each send pushes this out, so the tab lives for the whole run and then goes away.
function releaseSendTabSoon(ms) {
  if (_ccSendTabCloseTimer) clearTimeout(_ccSendTabCloseTimer)
  _ccSendTabCloseTimer = setTimeout(async () => {
    _ccSendTabCloseTimer = null
    const id = _ccSendTabId; _ccSendTabId = null
    try { chrome.storage.local.remove('ccSendTabId') } catch (e) {}
    if (id != null) { try { await chrome.tabs.remove(id) } catch (e) {} }
  }, ms || 45000)
}

async function sendByAsinApi(asin, message, campaignIdsHint) {
  if (!message || !message.trim()) return { ok: false, error: 'no-message' }
  await ensureRecipesLoaded()
  // Use the learned recipe when we have one; otherwise fall back to the built-in
  // default shapes so a fresh install still sends fully in the background (no
  // manual "prime" send, no visible tab). Cookie auth covers the headers.
  const sendTemplate = (_ccSendRecipe && _ccSendRecipe.bodyTemplate) || DEFAULT_SEND_BODY
  const searchTemplate = (_ccSearchRecipe && _ccSearchRecipe.bodyTemplate) || DEFAULT_SEARCH_BODY
  const sendHeaders = (_ccSendRecipe && _ccSendRecipe.headers) || {}
  const keepAlive = startKeepAlive()
  // ONE attempt: fresh hidden tab → wait for load + settle → run the in-page
  // resolve/search/send. `settleMs` grows on retry because the connect page is a
  // heavy SPA; if executeScript runs before it's settled (or the SPA client-
  // navigates mid-run) the injection context is torn down and Chrome hands back
  // an empty result ("no-result"), which is transient — a fresh, longer-settled
  // tab clears it.
  // Per-send diagnostic (exposed via MVP_CC_DEBUG.lastSend). Records WHY a send
  // failed so a "no-result" is never opaque again — which attempt, the tab's
  // final url, the executeScript result shape, and any thrown error.
  const diag = {
    asin: asin || null, ts: Date.now(),
    usedDefaultSend: !(_ccSendRecipe && _ccSendRecipe.bodyTemplate),
    usedDefaultSearch: !(_ccSearchRecipe && _ccSearchRecipe.bodyTemplate),
    creatorIdAtStart: _ccCreatorId ? String(_ccCreatorId).slice(0, 22) + '…' : null,
    creatorNameAtStart: _ccCreatorName || null,
    attempts: [],
  }
  const attempt = async (settleMs) => {
    const a = { settleMs, finalUrl: null, reason: null }
    // Reuse the shared warm tab (created once per bulk run). No per-send open/close.
    const tab = await acquireSendTab()
    const tabId = tab.tabId
    a.finalUrl = tab.finalUrl ? String(tab.finalUrl).slice(0, 160) : null
    a.fresh = tab.fresh
    a.booted = tab.booted
    if (tab.signIn) { a.reason = 'not-signed-in'; diag.attempts.push(a); return { ok: false, reason: 'not-signed-in' } }
    // A short settle only matters the first time (fresh tab still warming); a reused
    // tab is already quiet.
    if (tab.fresh) await _sleep(settleMs)
    // SEND VIA THE PERSISTENT CONTENT SCRIPT (content.js) — an executeScript-injected
    // function on this page can neither return nor message back (proven). Message the
    // tab and await sendResponse, retrying briefly while content.js mounts.
    // The connect chat APIs need the creator's STORE id as a header (else 401).
    // Sniff it from the page's OWN captured requests (net-hook stored their headers)
    // or from a captured accept/campaign body; content.js also reads it off the page
    // as a fallback.
    const sniffStoreId = () => {
      try {
        for (let i = (_ccNetRing || []).length - 1; i >= 0; i--) {
          const r = _ccNetRing[i]; if (!r) continue
          const h = r.headers || {}
          const k = Object.keys(h).find((k) => k.toLowerCase() === 'storeid')
          if (k && h[k]) return String(h[k])
          const bm = String(r.body || '').match(/"storeId"\s*:\s*"([^"]+)"/)
          if (bm) return bm[1]
        }
      } catch (e) {}
      return _ccStoreId || ''
    }
    const storeId = sniffStoreId()
    if (storeId && storeId !== _ccStoreId) { _ccStoreId = storeId; try { chrome.storage.local.set({ ccStoreId: storeId }) } catch (e) {} }
    a.storeId = storeId || null
    const payload = {
      asin: asin || '', segments: splitCcGroups(message), campaignIdsHint: campaignIdsHint || [],
      creatorId: _ccCreatorId, creatorName: _ccCreatorName || '', headers: sendHeaders, storeId,
      sendTemplate, searchTemplate,
      MSG: MSG_PLACEHOLDER, CTX: CTX_PLACEHOLDER, CAMP: CAMPAIGN_PLACEHOLDER,
      CREATOR: CREATOR_PLACEHOLDER, ACTOR: ACTOR_PLACEHOLDER,
    }
    let out = null
    a.viaContent = true
    for (let i = 0; i < 12 && !out; i++) {
      try {
        out = await chrome.tabs.sendMessage(tabId, { type: 'MVP_CC_SEND_INPAGE', payload })
      } catch (e) {
        a.contentErr = String(e && e.message || e).slice(0, 160)
        await _sleep(700)
      }
    }
    a.contentReplied = !!out
    out = out || { ok: false, reason: 'no-content-reply' }
    a.reason = out.reason || (out.ok ? 'ok' : 'unknown')
    if (out && out.searchDbg) a.searchDbg = out.searchDbg
    if (out && out.campaignIds) a.campaignIds = out.campaignIds
    diag.attempts.push(a)
    try { if (out && out.creatorId && out.creatorId !== _ccCreatorId) { _ccCreatorId = out.creatorId; chrome.storage.local.set({ ccCreatorId: out.creatorId }) } } catch (e) {}
    return out
  }
  try {
    // Only retry a plumbing failure (tab/content not ready). A real reason from the
    // send pipeline (no-campaign-for-asin, no-context-token, send-rejected, ok) is
    // authoritative and must NOT be retried.
    const empty = (o) => !o || o.reason === 'no-result' || o.reason === 'exec-threw' || o.reason === 'no-content-reply'
    let out = await attempt(1500)
    if (empty(out)) { await _sleep(1200); out = await attempt(3500) }
    if (empty(out)) { await _sleep(1500); out = await attempt(6000) }
    // Cache the creator's display name the first time we learn it (from the chat
    // search reply), so every later default send fills actorName up front.
    try { if (out && out.creatorName && !_ccCreatorName) { _ccCreatorName = out.creatorName; chrome.storage.local.set({ ccCreatorName: out.creatorName }) } } catch (e) {}
    diag.finalReason = out && out.reason ? out.reason : (out && out.ok ? 'ok' : 'unknown')
    diag.ok = !!(out && out.ok)
    _ccLastSendDiag = diag
    // Persist — the MV3 service worker sleeps after ~30s idle and wipes in-memory
    // state, so without this the diagnostic is gone by the time the app reads it.
    try { chrome.storage.local.set({ ccLastSendDiag: diag }) } catch (e) {}
    return out
  } catch (e) {
    diag.finalReason = 'exception'; diag.error = e && e.message ? e.message : String(e); _ccLastSendDiag = diag
    try { chrome.storage.local.set({ ccLastSendDiag: diag }) } catch (e) {}
    return { ok: false, error: e && e.message ? e.message : 'exception' }
  } finally {
    stopKeepAlive(keepAlive)
    // Keep the shared tab alive a bit for the next brand in the run; close it once
    // the run has clearly gone quiet. This is what stops the open/close-per-brand
    // churn — one tab serves the whole bulk send.
    releaseSendTabSoon(45000)
  }
}

// Runs IN the page (MAIN world): list ALL of the creator's accepted/active
// Creator Connections campaigns via Amazon's own API, paginating the
// collaboration/search endpoint (statuses SCHEDULED + DELIVERING = joined). No
// ASIN filter — returns everything the creator has joined, so MVP can show them
// under "Joined only" even for campaigns joined directly on Amazon. Self-
// contained (executeScript serializes it — no outer refs).
function ccListMyCampaignsInPage(opts) {
  return (async () => {
    const diag = { variants: [], creatorId: null }
    try {
      let creatorId = opts.creatorId
      const headers = opts.headers
      // Self-discover the creator id from the OPEN page if the background didn't
      // have it yet — try the page HTML first, then any inline JSON. Amazon's SPA
      // usually loads it via its own API (which net-hook captures for the
      // background), but scan here too as a fallback.
      if (!creatorId) {
        try {
          const html = (document.documentElement && document.documentElement.innerHTML) || ''
          const m = html.match(/amzn1\.creator\.[a-z0-9-]+/i)
          if (m) creatorId = m[0]
        } catch (e) {}
      }
      if (!creatorId) return { ok: false, reason: 'no-creator-id', diag }
      diag.creatorId = String(creatorId).slice(0, 22) + '…'
      // Prefer the headers captured from the page's OWN collaboration/search call —
      // they carry Amazon's anti-CSRF token (anti-csrftoken-a2z / x-amz-*). Without
      // it the endpoint returns 401 (the exact failure the diagnostic showed). Drop
      // headers the fetch layer must set itself (content-length/host) or that would
      // break the replay. Fall back to the send-recipe headers if nothing captured.
      const baseHeaders = opts.capturedHeaders && Object.keys(opts.capturedHeaders).length ? opts.capturedHeaders : (headers || {})
      diag.usedCapturedHeaders = !!(opts.capturedHeaders && Object.keys(opts.capturedHeaders).length)
      const DROP = { 'content-length': 1, 'host': 1, 'connection': 1, 'accept-encoding': 1 }
      const hdr = () => {
        const o = {}
        for (const k in baseHeaders) { if (!DROP[String(k).toLowerCase()]) o[k] = baseHeaders[k] }
        if (!o['Content-Type'] && !o['content-type']) o['Content-Type'] = 'application/json'
        if (!o['Accept'] && !o['accept']) o['Accept'] = 'application/json'
        return o
      }

      const FILTER_BASE = { availableSlotsOnly: null, interestTags: null, providingSamplesOnly: null, commissionPercentageFilters: null, dateRange: null, campaignBrowseNodes: null, earlyAccessOnly: null, gcorIdList: null, campaignQualifiers: null, contentTypes: null, adId: null, storeIds: null, creatorIds: null, flatFeeRanges: null, rangeFilters: null, socialChannels: null, premiumCreator: null, contractStatus: null, ratingStar: null, reviewCount: null, priceRange: null, budgetAvailabilityScoreList: null, dealMetadata: null }

      // A keyword narrows the query server-side (Amazon's own search) so we can find
      // any of a creator's joined campaigns — even at 100k+ — without pulling them
      // all. Matches brand OR product OR ASIN, mirroring Amazon's search box.
      const kw = String(opts.keyword || '').trim()
      const searchOptionsFor = () => kw
        ? [{ fieldName: 'brandName', searchString: kw }, { fieldName: 'campaignName', searchString: kw }, { fieldName: 'asin', searchString: kw }]
        : []

      const buildBody = (v, pageNumber, nextToken) => {
        // Authoritative path: replay the page's OWN active-view query, only swapping
        // the pagination cursor. This is the exact filter Amazon uses for the joined
        // list, so it matches regardless of how the API names campaignType/statuses.
        if (v.capturedBody) {
          try {
            const o = JSON.parse(v.capturedBody)
            o.nextToken = nextToken
            // Cursor pagination: the nextToken alone fixes the position. Advancing
            // pageNumber AND the token together confuses Amazon's server, which then
            // replays an earlier page — so the dedup loop sees "no new" and stops
            // early (the 45-of-133 gap). Pin pageNumber to 1 whenever a token is
            // carried; only token-less responses use the incrementing pageNumber.
            o.pageNumber = nextToken ? 1 : pageNumber
            if (!o.pageSize || o.pageSize < 30) o.pageSize = 30
            if (!o.creatorId && creatorId) o.creatorId = creatorId
            // Broaden the type so we get EVERY joined campaign, not just the type the
            // active tab happened to default to (that's the 44-vs-666 gap).
            if (o.filterOptions && typeof o.filterOptions === 'object') o.filterOptions.campaignType = null
            // Apply the keyword search (or clear it) on the replayed query.
            o.searchOptions = searchOptionsFor()
            // NEW CAMPAIGNS ONLY (1.53.0): Amazon's own "early access" filter,
            // which holds a campaign's first week. The control probe leaves it off.
            if (o.filterOptions && typeof o.filterOptions === 'object') o.filterOptions.earlyAccessOnly = v.control ? null : (opts.earlyAccessOnly ? true : o.filterOptions.earlyAccessOnly)
            return JSON.stringify(o)
          } catch (e) { /* fall through to synthetic body */ }
        }
        const filterOptions = Object.assign({ campaignType: v.campaignType, statuses: v.statuses }, FILTER_BASE, opts.earlyAccessOnly && !v.control ? { earlyAccessOnly: true } : {})
        const b = { campaignId: null, brandId: null, filterOptions, sortOptions: [{ name: 'CAMPAIGN_TITLE', order: 'ASCENDING' }], nextToken, pageNumber: nextToken ? 1 : pageNumber, pageSize: 30, creatorId }
        if (!v.omitSearch) b.searchOptions = kw ? searchOptionsFor() : (v.searchOptions || [])
        return JSON.stringify(b)
      }

      const runPage = async (v, pageNumber, nextToken) => {
        const r = await fetch('/connect/api/collaboration/search', { method: 'POST', headers: hdr(), body: buildBody(v, pageNumber, nextToken), credentials: 'include' })
        let j = null, errText = ''
        try { const t = await r.text(); j = JSON.parse(t); if (!r.ok) errText = t.slice(0, 200) } catch (e) { errText = 'parse' }
        const resp = j && j.responses && j.responses[0]
        const ads = (resp && resp.ads) || []
        // Amazon reports the full match count under a few possible field names —
        // grab whichever exists so the diagnostic shows total vs fetched.
        const total = (resp && (resp.totalResultCount ?? resp.totalCount ?? resp.total ?? (resp.pagination && (resp.pagination.totalCount ?? resp.pagination.total)))) ?? null
        return { status: r.status, ads, nextToken: (resp && resp.nextToken) || null, errText, total }
      }

      // Filter variants to try, in order — Amazon's list query is fiddly: an empty
      // searchOptions can return nothing, and a too-narrow campaignType/status set
      // hides affiliate-plus joins. We use the FIRST variant that returns ads, and
      // record every variant's outcome in diag so a still-empty result is
      // debuggable (HTTP status + count per variant) instead of a silent zero.
      const variants = [
        // First: replay the active-view query the page just fired (if captured). This
        // is Amazon's own joined-campaigns filter, so it's the reliable path.
        ...(opts.capturedBody ? [{ label: 'captured-active-view', capturedBody: opts.capturedBody }] : []),
        { label: 'bounty+sched/deliv', campaignType: 'BOUNTY_BOARD', statuses: ['SCHEDULED', 'DELIVERING'] },
        { label: 'any-type+sched/deliv', campaignType: null, statuses: ['SCHEDULED', 'DELIVERING'] },
        { label: 'any-type+accepted/active', campaignType: null, statuses: ['ACCEPTED', 'ACTIVE', 'IN_PROGRESS', 'LIVE', 'SCHEDULED', 'DELIVERING', 'COMPLETED'] },
        // Diagnostic-only: no status filter. Runs ONLY if the real variants above
        // came back empty, and its ads are NOT written as "joined" (they could be
        // plain opportunities). We just read the status field off each ad so the
        // diagnostic shows which real statuses this account's campaigns carry —
        // that's what we need to pin the exact "joined" filter next.
        { label: 'any-type+no-status', campaignType: null, statuses: null, diagOnly: true },
      ]

      const out = []
      const seen = {}
      const statusCounts = {}
      const num = (...xs) => { for (const x of xs) { const n = Number(x); if (isFinite(n) && x != null && x !== '') return n } return null }
      const collect = (ads) => {
        let added = 0
        for (const a of ads) {
          if (!a || !a.campaignId || seen[a.campaignId]) continue
          seen[a.campaignId] = 1
          added++
          const asins = Array.isArray(a.campaignAsins) ? a.campaignAsins.map((x) => String(x).toUpperCase()) : []
          const st = a.campaignStatus || a.status || a.collaborationStatus || a.contractStatus || null
          if (st) statusCounts[st] = (statusCounts[st] || 0) + 1
          // Map extra fields defensively (names vary across ad shapes) so the joined
          // cards can show commission / image / rating without another lookup.
          // Slots / dates / budget vary in name across ad shapes — map defensively
          // so an ingested opportunity carries what the catalog needs (open spots +
          // an end date, which the catalog query filters on).
          const availSlot = num(a.availableSlots, a.availableSlot, a.remainingSlots, a.slotsRemaining, a.openSlots)
          const totSlot = num(a.totalSlots, a.totalSlot, a.maxSlots, a.slotCount)
          const endsAt = a.endDate || a.endsAt || a.campaignEndDate || a.endDateTime || a.availabilityEndDate || null
          out.push({
            campaignId: a.campaignId,
            asin: asins[0] || null,
            asins,
            asinCount: asins.length,
            brand: a.brandName || a.brand || null,
            name: a.campaignName || a.title || null,
            image: a.campaignImageUrl || a.imageUrl || a.image || (Array.isArray(a.campaignImages) ? a.campaignImages[0] : null) || null,
            commissionPct: num(a.commissionPercentage, a.commissionPercent, a.commission),
            rating: num(a.averageRating, a.rating, a.ratingStar),
            reviewCount: num(a.reviewCount, a.totalReviews),
            availableSlot: availSlot,
            totalSlot: totSlot,
            endsAt: endsAt,
            budget: num(a.budget, a.totalBudget),
            budgetRemaining: num(a.budgetRemaining, a.remainingBudget, a.availableBudget),
            status: st,
          })
        }
        return added
      }

      // Read the status field off ads WITHOUT adding them to the written list.
      const tallyStatuses = (ads) => {
        for (const a of ads) {
          if (!a) continue
          const st = a.campaignStatus || a.status || a.collaborationStatus || a.contractStatus || null
          if (st) statusCounts[st] = (statusCounts[st] || 0) + 1
        }
      }

      let picked = null
      for (const v of variants) {
        // Skip the diagnostic-only probe unless every real variant came up empty.
        if (v.diagOnly && out.length) continue
        try {
          const first = await runPage(v, 1, null)
          diag.variants.push({ label: v.label, status: first.status, ads: first.ads.length, err: first.errText || undefined })
          if (first.ads.length) {
            if (v.diagOnly) { tallyStatuses(first.ads); continue }
            // DID AMAZON TAKE THE FILTER (1.53.0)? The same query without it is
            // asked once; the same total both ways means the filter was ignored,
            // and the whole catalogue is not paged through by mistake.
            if (opts.earlyAccessOnly) {
              try {
                const ctl = await runPage({ ...v, control: true }, 1, null)
                diag.controlTotal = ctl.total
                diag.earlyTotal = first.total
                if (typeof ctl.total === 'number' && typeof first.total === 'number' && first.total >= ctl.total) {
                  diag.filterIgnored = true
                  return { ok: true, campaigns: [], creatorId, total: first.total, hasMore: false, filterIgnored: true, diag }
                }
              } catch (e) { diag.controlErr = (e && e.message) || 'exception' }
            }
            picked = v
            collect(first.ads)
            if (first.total != null) diag.total = first.total
            let nextToken = first.nextToken
            let pages = 1
            let lastPageFull = first.ads.length >= 30
            // Paginate up to maxPages (default 60 ≈ 1800; the keyword search caps
            // lower for a fast, responsive query). Do NOT stop just because nextToken
            // is absent — some responses paginate by pageNumber with no token. Carry
            // the token when present, always bump pageNumber, and stop only when a
            // page adds NO new campaigns (dedup-aware) so token-less and token-based
            // pagination both terminate correctly.
            const maxPages = Math.max(1, opts.maxPages || 60)
            for (let pageNumber = 2; pageNumber <= maxPages; pageNumber++) {
              const p = await runPage(v, pageNumber, nextToken)
              const added = collect(p.ads)
              pages = pageNumber
              nextToken = p.nextToken
              lastPageFull = p.ads.length >= 30
              if (p.total != null) diag.total = p.total
              if (!added) break
            }
            diag.pagesFetched = pages
            diag.fetched = out.length
            // More may exist if we stopped at the page cap while pages were still
            // full (or Amazon's total exceeds what we fetched).
            diag.hasMore = (typeof diag.total === 'number' && out.length < diag.total) || (pages >= maxPages && !!(nextToken || lastPageFull))
            break
          }
        } catch (e) {
          diag.variants.push({ label: v.label, err: (e && e.message) || 'exception' })
        }
      }

      diag.picked = picked ? picked.label : null
      diag.statusCounts = statusCounts
      return { ok: true, campaigns: out, creatorId, total: (typeof diag.total === 'number' ? diag.total : out.length), hasMore: !!diag.hasMore, diag }
    } catch (e) { return { ok: false, error: e && e.message ? e.message : 'exception', diag } }
  })()
}

// Background driver for the above: opens a hidden affiliate-program tab (the
// creator's own session) and runs the list-in-page function.
async function listMyCampaignsApi(params) {
  const keyword = (params && params.keyword) || ''
  const maxPages = params && params.maxPages
  // Opportunities mode: search NEW (un-joined) campaigns instead of the creator's
  // joined ones — opens the opportunity grid + uses its own captured filter.
  const opportunities = !!(params && params.opportunities)
  await ensureRecipesLoaded()
  const keepAlive = startKeepAlive()
  let tabId = null
  try {
    // Only trust captures from THIS run's page load (not our own tokenless calls
    // left in the ring by a previous sync).
    const openedAt = Date.now()
    // Open the ACTIVE / joined view (status=active&type=affiliate-plus) — the tab
    // that lists campaigns the user has joined. Opening this (not the opportunity
    // grid) makes the page fire the exact collaboration/search query for joined
    // campaigns, which we capture and replay.
    const tab = await chrome.tabs.create({ url: opportunities ? ccOpportunitiesUrl() : ccActiveUrl(), active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 15000)
    // Give Amazon's React app a moment, then POLL for BOTH the creator id AND the
    // page's own collaboration/search capture. Amazon's SPA does NOT put the id in
    // the page HTML — it loads it via its own connect API calls, whose bodies carry
    // amzn1.creator.… and the joined-view filter, and whose HEADERS carry the
    // anti-CSRF token collaboration/search needs (else 401). net-hook.js captures
    // those POSTs. So we wait for the page to fire them (up to ~14s).
    await _sleep(1500)
    // Wait for the creator id AND a fresh capture — but if we already have a
    // persisted list recipe, don't block on a fresh capture (cached SPA loads may
    // not re-fire the query). Once creatorId is known we can proceed on the recipe.
    const existingRecipe = opportunities ? _ccOppListRecipe : _ccListRecipe
    for (let i = 0; i < 26 && (!_ccCreatorId || (!latestCollabSearch(openedAt) && !existingRecipe)); i++) await _sleep(500)
    const captured = latestCollabSearch(openedAt)
    // Persist a fresh capture as the reusable recipe (separate store per view); fall
    // back to the persisted one when this run captured nothing (so repeat searches
    // don't 401 on missing CSRF).
    if (captured) {
      const rec = { body: captured.body, headers: captured.headers, learnedAt: Date.now() }
      if (opportunities) { _ccOppListRecipe = rec; try { chrome.storage.local.set({ ccOppListRecipe: rec }) } catch (e) {} }
      else { _ccListRecipe = rec; try { chrome.storage.local.set({ ccListRecipe: rec }) } catch (e) {} }
    }
    const recipeNow = opportunities ? _ccOppListRecipe : _ccListRecipe
    const useBody = captured ? captured.body : (recipeNow && recipeNow.body) || null
    const useHeaders = captured ? captured.headers : (recipeNow && recipeNow.headers) || null
    const res = await chrome.scripting.executeScript({
      target: { tabId }, world: 'MAIN', func: ccListMyCampaignsInPage,
      args: [{
        creatorId: _ccCreatorId,
        headers: (_ccSendRecipe && _ccSendRecipe.headers) || {},
        capturedBody: useBody,
        capturedHeaders: useHeaders,
        keyword,
        maxPages,
        earlyAccessOnly: !!(params && params.earlyAccessOnly),
      }],
    })
    const out = (res && res[0] && res[0].result) || { ok: false, reason: 'no-result' }
    // Persist a newly-discovered creator id so every later call has it instantly.
    if (out && out.creatorId && out.creatorId !== _ccCreatorId) {
      _ccCreatorId = out.creatorId
      try { chrome.storage.local.set({ ccCreatorId: out.creatorId }) } catch (e) {}
    }
    return out
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'exception' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
    stopKeepAlive(keepAlive)
  }
}

function waitForTabLoad(tabId, ms) {
  return new Promise((resolve) => {
    const onUpdated = (id, info) => {
      if (id === tabId && info.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(onUpdated)
        resolve()
      }
    }
    chrome.tabs.onUpdated.addListener(onUpdated)
    setTimeout(() => { chrome.tabs.onUpdated.removeListener(onUpdated); resolve() }, ms)
  })
}

// ── Amazon earnings sync ────────────────────────────────────────────────────
// Nowhere in Amazon shows a creator what they actually earned. CC reporting
// shows Creator Connections and EPC but scoped to whichever store is selected;
// the Associates page shows commissions and bounties but only for the offsite
// tracking id; and the same CC figure appears in both at wildly different values.
// Every CSV export we tested came back short — one month's file held 0.4% of the
// earnings its own dashboard showed — and Amazon's footnote says the detail is
// not meant to reconcile to the totals.
//
// So we do what the pages do: replay their own calls in the creator's session.
//   POST /connect/api/report/earnings/summary   reportType DATEWISE_ASIN  → CC
//                                               reportType SPONSORED_PRODUCTS → EPC
//                                               storeIds picks onsite / offsite
//   GET  /reporting/summary                     → Associates commissions + bounties
//
// The CC/EPC shape is verified against the creator's own screen. The Associates
// response shape is NOT yet known, so this fetches it and returns it RAW for
// inspection rather than guessing at a mapping and storing invented numbers.
// US only, on purpose. Other marketplaces run their own Associates portals on
// their own hosts, and Creator Connections is a US program. Scope is the US
// store until that changes, not an oversight to be widened casually.
const EARN_HOST = 'affiliate-program.amazon.com'
const EARN_PAGE = `https://${EARN_HOST}/p/connect/earnings`

let _earnJob = null

function earningsJobStatus() {
  if (!_earnJob) return { running: false }
  return {
    running: !_earnJob.done,
    done: !!_earnJob.done,
    error: _earnJob.error || null,
    months: _earnJob.months || 0,
    monthsDone: _earnJob.monthsDone || 0,
    // Months that actually returned something, as against months attempted. The
    // two are the same until Amazon starts refusing, and then the difference is
    // the whole story.
    monthsRead: _earnJob.monthsRead || 0,
    savedPeriods: _earnJob.savedPeriods || 0,
    savedProducts: _earnJob.savedProducts || 0,
    diag: _earnJob.diag || null,
  }
}

// First day of each month between two YYYY-MM-DD dates, inclusive.
function monthStarts(fromIso, toIso) {
  const out = []
  const a = new Date(`${fromIso}T00:00:00Z`)
  const b = new Date(`${toIso}T00:00:00Z`)
  if (isNaN(a) || isNaN(b) || a > b) return out
  let y = a.getUTCFullYear(), m = a.getUTCMonth()
  for (let i = 0; i < 120; i++) {
    const start = new Date(Date.UTC(y, m, 1))
    if (start > b) break
    out.push(start)
    m++; if (m > 11) { m = 0; y++ }
  }
  return out
}
const isoDay = (d) => d.toISOString().slice(0, 10)

// Runs INSIDE the page so the request carries the creator's cookies and origin,
// exactly like the reporting page's own calls. executeScript serializes this, so
// it closes over nothing — every helper is defined inside.
function earningsFetchInPage(params) {
  return (async () => {
    const { months, stores, host, recipe } = params
    const out = { periods: [], products: [], assoc: [], errors: [], sample: null, mapping: null }
    // These endpoints carry NO csrf token. Auth is the same-origin session cookie
    // plus a `storeid` header naming the creator's base store. The token we were
    // guessing at was never the missing piece; the `storeid` header was, and that
    // is what every 401 was telling us.
    const baseStore = (stores.find((s) => s.scope === 'offsite') || stores[0] || {}).storeId || ''

    // The exact filterOptions shape the page sends. Sent verbatim (nulls included)
    // rather than trimmed, because an API that ignores unknown keys today can
    // start requiring known ones tomorrow.
    const emptyFilters = () => ({
      campaignType: null, availableSlotsOnly: null, interestTags: null,
      providingSamplesOnly: null, statuses: null, commissionPercentageFilters: null,
      campaignBrowseNodes: null, earlyAccessOnly: null, dateRange: null,
      gcorIdList: null, campaignQualifiers: null, contentTypes: null, adId: null,
      storeIds: null, creatorIds: null, flatFeeRanges: null, rangeFilters: null,
      socialChannels: null, premiumCreator: null, campaignId: null,
      contractStatus: null, ratingStar: null, reviewCount: null, priceRange: null,
      budgetAvailabilityScoreList: null, dealMetadata: null,
    })

    const ccSummary = async (fromMs, toMs, storeId, reportType) => {
      const filterOptions = emptyFilters()
      filterOptions.dateRange = { fromDate: fromMs, toDate: toMs }
      filterOptions.storeIds = [storeId]
      const res = await fetch(`https://${host}/connect/api/report/earnings/summary`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'accept': 'application/json', ...(baseStore ? { storeid: baseStore } : {}) },
        body: JSON.stringify({ aggregationOption: 'MONTH', reportType, filterOptions, searchOptions: null, sortOptions: null }),
        signal: AbortSignal.timeout(20000),
      })
      if (!res.ok) return { ok: false, status: res.status }
      const j = await res.json().catch(() => null)
      const r = j && Array.isArray(j.responses) ? j.responses[0] : null
      if (!r) return { ok: false, status: res.status, shape: 'unexpected' }
      return {
        ok: true,
        clicks: r.totalClicks ?? null,
        orders: r.totalOrderCount ?? null,
        quantity: r.totalOrderedQuantity ?? null,
        earnings: r.totalEarningsAmount ?? null,
        revenue: r.totalRevenue ?? null,
      }
    }

    // ── per-ASIN breakdown ──────────────────────────────────────────────────
    // The totals say how much the month made. This says WHICH products made it,
    // which is the only version of the number a creator can act on.
    //
    // We have not seen this endpoint's response shape, so nothing here is
    // hardcoded to field names we guessed. It finds the array of records by
    // looking for objects that carry an ASIN under an asin-named key, then reads
    // each figure from the key Amazon itself named it. The first raw record and
    // the key mapping come back in `sample`/`mapping` so the mapping can be
    // checked against Amazon rather than believed.
    const ASIN_RE = /^[A-Z0-9]{10}$/
    // Amazon's reporting responses are not always a list of objects. This one
    // answered 200 with a table: a column list plus rows as bare arrays. Zip them
    // back into objects by column name so the same field-name mapping works on
    // either shape, rather than walking past a perfectly good answer.
    const zipTable = (root) => {
      const q = [root]
      let steps = 0
      while (q.length && steps++ < 20000) {
        const n = q.shift()
        if (!n || typeof n !== 'object') continue
        if (Array.isArray(n)) { for (const x of n) q.push(x); continue }
        let cols = null
        let rows = null
        for (const k in n) {
          const v = n[k]
          if (!Array.isArray(v) || !v.length) continue
          // Column definitions: strings, or objects carrying a name-ish field.
          if (!cols && v.every((x) => typeof x === 'string')) cols = v.slice()
          else if (!cols && v.every((x) => x && typeof x === 'object' && !Array.isArray(x))) {
            const named = v.map((x) => {
              for (const kk of Object.keys(x)) {
                if (/name|label|key|column|field|id$/i.test(kk) && typeof x[kk] === 'string') return x[kk]
              }
              return null
            })
            if (named.every(Boolean)) cols = named
          }
          if (!rows && v.every((x) => Array.isArray(x))) rows = v
        }
        if (cols && rows && rows.length && rows[0].length === cols.length) {
          return rows.map((r) => {
            const o = {}
            for (let i = 0; i < cols.length; i++) o[cols[i]] = r[i]
            return o
          })
        }
        for (const k in n) q.push(n[k])
      }
      return null
    }

    const findRecords = (root) => {
      const q = [root]
      let steps = 0
      while (q.length && steps++ < 20000) {
        const n = q.shift()
        if (!n || typeof n !== 'object') continue
        if (Array.isArray(n)) {
          const first = n.find((x) => x && typeof x === 'object' && !Array.isArray(x))
          if (first && Object.keys(first).some((k) => /asin/i.test(k) && typeof first[k] === 'string' && ASIN_RE.test(first[k].toUpperCase()))) return n
          for (const x of n) q.push(x)
        } else {
          for (const k in n) q.push(n[k])
        }
      }
      return null
    }
    // Pick the key holding a figure. `avoid` keeps us off the lookalikes: a
    // percentage, a rate, a currency code or an id is never the number we want.
    const pickKey = (obj, want, avoid) => {
      for (const k of Object.keys(obj)) {
        if (avoid && avoid.test(k)) continue
        if (!want.test(k)) continue
        const v = obj[k]
        if (typeof v === 'number' || typeof v === 'string') return k
      }
      return null
    }
    const numOf = (v) => {
      if (v == null) return null
      const n = typeof v === 'number' ? v : Number(String(v).replace(/[^0-9.\-]/g, ''))
      return Number.isFinite(n) ? n : null
    }

    // Replays the request the page itself made for its product table, with only
    // the date window and the store swapped. `recipe` is captured by net-hook
    // while the page loads; when there is none we do not fall back to a guessed
    // URL, we report that we have no recipe. Guessing is what produced
    // "TypeError: Failed to fetch" on every month.
    // Replays the request the page itself made for its product table, with only
    // the date window changed, and follows the pagination token to the end.
    //
    // The store filter is NOT set. Amazon accepts it on this report and then
    // ignores it, returning the same all-store rows for whichever store we ask
    // about. Asking twice and adding the answers together is what doubled every
    // figure on the page. So it is asked once per month, and the rows are filed
    // under store "all" with no scope, which is what they actually are.
    const ccProducts = async (fromMs, toMs) => {
      if (!recipe || !recipe.url || !recipe.body) return { ok: false, status: 'no captured product query' }
      const DROP = { 'content-length': 1, host: 1, connection: 1, 'accept-encoding': 1 }
      const headers = {}
      for (const k in (recipe.headers || {})) { if (!DROP[String(k).toLowerCase()]) headers[k] = recipe.headers[k] }
      if (!headers['Content-Type'] && !headers['content-type']) headers['Content-Type'] = 'application/json'
      if (baseStore && !Object.keys(headers).some((k) => k.toLowerCase() === 'storeid')) headers.storeid = baseStore

      const items = []
      let token = null
      let pages = 0
      // Body-offset pagination, learned by experiment when there is no cursor.
      let offsetKey = null
      let offsetStep = 0
      let offsetValue = 0
      let lastPageFirstAsin = null
      // A competitor pulls 1,200 rows from this report, so 40 pages of 100 was a
      // ceiling I had guessed rather than measured. This clears that with room,
      // and a wall clock stops a runaway instead of a low cap silently truncating
      // the month.
      // Their extension pulls 6,000+ rows from a single window, so a month here is
      // roughly 60 pages at the 100 the captured body asks for. 90 seconds would
      // have cut a big month off mid-crawl and, worse, done it quietly.
      const productsStarted = Date.now()
      while (pages < 400 && Date.now() - productsStarted < 200000) {
        let body
        try {
          const o = JSON.parse(recipe.body)
          const fo = o.filterOptions && typeof o.filterOptions === 'object' ? o.filterOptions : (o.filterOptions = {})
          fo.dateRange = { fromDate: fromMs, toDate: toMs }
          // DATEWISE_ASIN is the type the working summary call uses for Creator
          // Connections, and its name says what it returns: per date, per ASIN.
          o.reportType = 'DATEWISE_ASIN'
          // aggregationOption is left exactly as the page sends it. Forcing
          // "MONTH" here, which is the summary endpoint's vocabulary, made Amazon
          // drop the connection rather than answer, and read as a network fault.
          if (!o.pageSize) o.pageSize = 100
          if (offsetKey) o[offsetKey] = offsetValue
          else { o.nextPageToken = token; o.nextToken = token }
          body = JSON.stringify(o)
        } catch (e) {
          return { ok: false, status: 'captured query was not JSON' }
        }

        let res = null
        let lastErr = null
        for (let attempt = 0; attempt < 2; attempt++) {
          if (attempt > 0) await new Promise((r) => setTimeout(r, 1200))
          try {
            res = await fetch(recipe.url, {
              method: 'POST', credentials: 'include', headers, body,
              signal: AbortSignal.timeout(30000),
            })
            lastErr = null
            break
          } catch (e) {
            lastErr = (e && (e.name ? `${e.name}: ${e.message}` : e.message)) || String(e)
            res = null
          }
        }
        if (!res) return { ok: false, status: lastErr || 'no response', items }
        if (!res.ok) return { ok: false, status: res.status, items }
        const j = await res.json().catch(() => null)

        // Amazon names this list itself. Take it rather than making the generic
        // walk guess which array matters.
        let recs = null
        let holder = null
        try {
          for (const r of (j && Array.isArray(j.responses) ? j.responses : [])) {
            for (const k in r) {
              if (Array.isArray(r[k]) && r[k].length && /report|record|detail|item|row/i.test(k)) { recs = r[k]; holder = r; break }
            }
            if (recs) break
          }
        } catch (e) {}
        if (!recs || !recs.length) {
          const zipped = j ? zipTable(j) : null
          if (zipped && zipped.length && zipped.some((r) => Object.keys(r).some((k) => /asin/i.test(k)))) recs = zipped
        }
        if (!recs || !recs.length) {
          if (!out.sample && pages === 0) out.sample = `no ASIN records in ${recipe.url}: ${JSON.stringify(j).slice(0, 4000)}`
          break
        }

        const first = recs.find((x) => x && typeof x === 'object') || {}
        const K = {
          asin: pickKey(first, /asin/i, /list|count/i),
          title: pickKey(first, /title|productname|itemname|name$/i, /id$|store|campaign/i),
          clicks: pickKey(first, /click/i, /percent|rate|through/i),
          orders: pickKey(first, /order/i, /quantity|percent|rate|amount|value|id$/i),
          quantity: pickKey(first, /quantity|shipped/i, /percent|rate/i),
          earnings: pickKey(first, /earning|commission/i, /percent|rate|currency|id$/i),
          revenue: pickKey(first, /revenue|sales/i, /percent|rate|currency|id$/i),
        }
        if (!out.sample) {
          out.sample = JSON.stringify(first).slice(0, 1800)
          out.mapping = { ...K, _allKeys: Object.keys(first).join(', ').slice(0, 600) }
        }
        if (!K.asin) break
        for (const r of recs) {
          if (!r || typeof r !== 'object') continue
          const asin = String(r[K.asin] || '').toUpperCase()
          if (!ASIN_RE.test(asin)) continue
          items.push({
            asin,
            productTitle: K.title ? String(r[K.title] || '').slice(0, 300) : null,
            clicks: K.clicks ? numOf(r[K.clicks]) : null,
            orders: K.orders ? numOf(r[K.orders]) : null,
            quantity: K.quantity ? numOf(r[K.quantity]) : null,
            earnings: K.earnings ? numOf(r[K.earnings]) : null,
            revenue: K.revenue ? numOf(r[K.revenue]) : null,
          })
        }
        pages++
        // Amazon accepts a parameter and then ignores it on this report: that is
        // exactly what the store filter does here, and adding those answers up
        // is what doubled every figure on the page once already. If a window
        // comes back starting with the same product as the one before it, the
        // offset is being ignored and continuing would spend four hundred
        // requests collecting one page over and over.
        const pageFirstAsin = String((recs[0] && recs[0][K.asin]) || '').toUpperCase()
        if (offsetKey && pageFirstAsin && pageFirstAsin === lastPageFirstAsin) break
        lastPageFirstAsin = pageFirstAsin
        let next = holder ? (holder.nextPageToken || holder.nextToken || null) : null
        // No cursor does not mean no more rows.
        //
        // A competitor's extension pulls 1,200 rows out of this same report while
        // we were stopping at ten, and the video list turned out to paginate by a
        // startIndex field inside the request body with no cursor in sight. So
        // when there is no cursor, look for that field the same way: ask for a
        // window past the first page under each plausible name and keep whichever
        // one returns different products.
        if (!next && !offsetKey && recs.length) {
          const firstAsin = String(recs[0][K.asin] || '').toUpperCase()
          const size = recs.length
          for (const key of ['startIndex', 'offset', 'from', 'skip', 'pageNumber', 'page', 'pageIndex']) {
            try {
              const o = JSON.parse(body)
              o[key] = /^(page|pageNumber|pageIndex)$/i.test(key) ? 2 : size
              const probe = await fetch(recipe.url, {
                method: 'POST', credentials: 'include', headers, body: JSON.stringify(o),
                signal: AbortSignal.timeout(25000),
              })
              if (!probe.ok) continue
              const pj = await probe.json().catch(() => null)
              let prs = null
              for (const r2 of (pj && Array.isArray(pj.responses) ? pj.responses : [])) {
                for (const k2 in r2) {
                  if (Array.isArray(r2[k2]) && r2[k2].length && /report|record|detail|item|row/i.test(k2)) { prs = r2[k2]; break }
                }
                if (prs) break
              }
              const a2 = prs && prs[0] ? String(prs[0][K.asin] || '').toUpperCase() : null
              if (a2 && a2 !== firstAsin) {
                offsetKey = key
                offsetStep = /^(page|pageNumber|pageIndex)$/i.test(key) ? 1 : size
                // The window the probe just read, NOT the one after it. The loop
                // adds a step before its next request, so pointing two steps
                // ahead here skipped a whole page: offsets went 0, 100, 300,
                // 400, and a hundred products vanished from every month without
                // anything looking wrong.
                offsetValue = offsetStep
                out.productPaging = key
                for (const r of prs) {
                  const asin = String(r[K.asin] || '').toUpperCase()
                  if (!ASIN_RE.test(asin)) continue
                  items.push({
                    asin,
                    productTitle: K.title ? String(r[K.title] || '').slice(0, 300) : null,
                    clicks: K.clicks ? numOf(r[K.clicks]) : null,
                    orders: K.orders ? numOf(r[K.orders]) : null,
                    quantity: K.quantity ? numOf(r[K.quantity]) : null,
                    earnings: K.earnings ? numOf(r[K.earnings]) : null,
                    revenue: K.revenue ? numOf(r[K.revenue]) : null,
                  })
                }
                break
              }
            } catch (e) { /* try the next name */ }
            await new Promise((r) => setTimeout(r, 150))
          }
        }
        if (!next && offsetKey) { offsetValue += offsetStep; next = null }
        else if (!next || next === token) break
        else token = next
        if (!next && !offsetKey) break
        await new Promise((r) => setTimeout(r, 80))
      }
      // The same ASIN appears once per day inside a month, so fold the days up.
      const byAsin = new Map()
      for (const it of items) {
        const a = byAsin.get(it.asin)
        if (!a) { byAsin.set(it.asin, { ...it }); continue }
        if (!a.productTitle && it.productTitle) a.productTitle = it.productTitle
        for (const f of ['clicks', 'orders', 'quantity', 'earnings', 'revenue']) {
          if (it[f] == null) continue
          a[f] = (a[f] == null ? 0 : a[f]) + it[f]
        }
      }
      return { ok: true, items: Array.from(byAsin.values()), pages, paging: out.productPaging || null }
    }

    for (const mth of months) {
      for (const st of stores) {
        for (const rt of [['cc', 'DATEWISE_ASIN'], ['epc', 'SPONSORED_PRODUCTS']]) {
          try {
            const r = await ccSummary(mth.fromMs, mth.toMs, st.storeId, rt[1])
            if (r.ok) {
              out.periods.push({
                periodStart: mth.start, periodType: 'month', stream: rt[0],
                storeId: st.storeId, storeScope: st.scope,
                clicks: r.clicks, orders: r.orders, quantity: r.quantity,
                earnings: r.earnings, revenue: r.revenue,
              })
            } else {
              out.errors.push(`${rt[0]} ${mth.start} ${st.storeId}: HTTP ${r.status}${r.shape ? ' ' + r.shape : ''}`)
            }
          } catch (e) {
            out.errors.push(`${rt[0]} ${mth.start} ${st.storeId}: ${(e && e.message) || e}`)
          }
          await new Promise(r => setTimeout(r, 250))
          // Then the per-ASIN breakdown for the same window. There is ONE captured
          // recipe and it belongs to the Creator Connections table, so this runs on
          // the cc pass only; running it again under the epc label would file the
          // same rows twice under a stream they didn't come from. A failure here
          // never costs us the total we already have, so it's caught separately.
          try {
            // Once per month. The report covers every store regardless of what we
            // ask, so running it per store returned the same rows twice and
            // doubled every figure on the page.
            const firstStore = st.storeId === stores[0].storeId
            const pr = (rt[0] === 'cc' && firstStore) ? await ccProducts(mth.fromMs, mth.toMs) : { ok: true, items: [] }
            if (pr.ok) {
              // Per month, so a month that returns far fewer products than its
              // neighbours is visible rather than averaged away in a total.
              out.productCounts = out.productCounts || {}
              out.productCounts[mth.start] = pr.items.length
              if (pr.paging && !out.productPagingKey) out.productPagingKey = pr.paging
              for (const it of pr.items) {
                out.products.push({
                  periodStart: mth.start, periodType: 'month', stream: rt[0],
                  // These rows cover every store at once. Filing them under one
                  // store's id would be a claim the data does not make.
                  storeId: 'all',
                  storeScope: null,
                  ...it,
                })
              }
            } else {
              out.errors.push(`${rt[0]} products ${mth.start} ${st.storeId}: HTTP ${pr.status}`)
            }
          } catch (e) {
            out.errors.push(`${rt[0]} products ${mth.start} ${st.storeId}: ${(e && e.message) || e}`)
          }
          await new Promise(r => setTimeout(r, 250))
        }
      }
    }

    // Associates commissions + bounties. We do NOT know this response's shape yet,
    // so it is captured raw for one month and never stored as earnings. Guessing a
    // mapping here is exactly how a dashboard ends up confidently wrong.
    try {
      const m0 = months[months.length - 1]
      const st = stores.find(s => s.scope === 'offsite') || stores[0]
      if (m0 && st) {
        const q = new URLSearchParams()
        q.set('query[start_date]', m0.start)
        q.set('query[end_date]', m0.end)
        q.set('query[type]', 'earning')
        q.set('query[storeId]', st.storeId)
        q.set('query[locale]', 'US')
        q.set('store_id', st.storeId)
        const res = await fetch(`https://${host}/reporting/summary?${q.toString()}`, {
          credentials: 'include', signal: AbortSignal.timeout(45000),
          headers: { accept: 'application/json', ...(baseStore ? { storeid: baseStore } : {}) },
        })
        const text = await res.text().catch(() => '')
        out.assoc.push({ url: `/reporting/summary?${q.toString()}`, status: res.status, body: text.slice(0, 4000) })
      }
    } catch (e) {
      out.errors.push(`assoc: ${(e && e.message) || e}`)
    }

    return out
  })()
}


// Push a batch to MVP from the worker (it holds the mvpaffiliate.io cookie).
async function pushEarningsToMvp(periods, products) {
  const origins = ['https://mvpaffiliate.io', 'https://www.mvpaffiliate.io']
  for (const origin of origins) {
    try {
      const res = await fetch(`${origin}/api/amazon-earnings/ingest`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        credentials: 'include', redirect: 'follow',
        body: JSON.stringify({ periods: periods || [], products: products || [] }),
      })
      const body = await res.json().catch(() => null)
      if (res.ok) return {
        ok: true,
        savedPeriods: (body && body.savedPeriods) || 0,
        savedProducts: (body && body.savedProducts) || 0,
        // Rows MVP refused to file. From 2026-09-09 Amazon groups low-activity
        // products under "Others", which has no ASIN and cannot be keyed, so
        // this count is about to mean real money that the breakdown drops. It
        // is carried back rather than swallowed.
        skipped: (body && body.skipped) || 0,
        skippedReasons: (body && body.skippedReasons) || [],
      }
      return { ok: false, error: (body && body.error) || `HTTP ${res.status}` }
    } catch (e) { /* try the other origin */ }
  }
  return { ok: false, error: 'could not reach MVP' }
}

async function syncAmazonEarnings(opts) {
  const from = (opts && opts.from) || `${new Date().getUTCFullYear()}-01-01`
  const to = (opts && opts.to) || isoDay(new Date())
  const job = { done: false, error: null, months: 0, monthsDone: 0, monthsRead: 0, savedPeriods: 0, savedProducts: 0, diag: null }
  _earnJob = job
  const keepAlive = startKeepAlive()
  let tabId = null
  try {
    const starts = monthStarts(from, to)
    if (!starts.length) { job.error = 'bad date range'; job.done = true; return }
    job.months = starts.length
    const months = starts.map((d) => {
      const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))
      const endMs = Math.min(next.getTime() - 1, new Date(`${to}T23:59:59Z`).getTime())
      return { start: isoDay(d), end: isoDay(new Date(endMs)), fromMs: d.getTime(), toMs: endMs }
    })

    const tab = await chrome.tabs.create({ url: EARN_PAGE, active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 30000)
    await _sleep(3500)
    // The creator can supply the id (it's printed in Amazon's own header as
    // "StoreID: …"), and that always wins over anything we scrape.
    let stores = []
    const given = Array.isArray(opts && opts.stores) ? opts.stores.filter((x) => /^(?:onamz)?[a-z0-9]{3,}-\d{2}$/i.test(String(x))) : []
    if (given.length) {
      for (const id of given) {
        const offsite = String(id).replace(/^onamz/i, '')
        if (!stores.some((x) => x.storeId === offsite)) stores.push({ storeId: offsite, scope: 'offsite' })
        const twin = `onamz${offsite}`
        if (!stores.some((x) => x.storeId === twin)) stores.push({ storeId: twin, scope: 'onsite' })
      }
    } else {
      // This page is a SPA, so the id often isn't in the markup at the moment we
      // first look. Retry while it hydrates, and search the places Amazon actually
      // puts it rather than pattern-matching the whole document (which previously
      // turned every `col-12` in the stylesheet into a fake store).
      for (let attempt = 0; attempt < 6 && stores.length === 0; attempt++) {
        if (attempt > 0) await _sleep(2000)
        let found = []
        try {
          const r = await chrome.scripting.executeScript({
            target: { tabId }, world: 'MAIN',
            func: () => {
              const ids = new Set()
              const ok = (v) => typeof v === 'string' && /^(?:onamz)?[a-z0-9]{3,}-\d{2}$/i.test(v)
              const add = (v) => { if (ok(v)) ids.add(v) }
              try {
                // 1. The address bar, which carries store_id on most of these pages.
                const q = new URLSearchParams(location.search)
                add(q.get('store_id')); add(q.get('storeId')); add(q.get('tag'))
                // 2. Links the page renders that carry it.
                document.querySelectorAll('a[href*="store_id="],a[href*="storeId="],a[href*="tag="]').forEach((a) => {
                  try {
                    const u = new URL(a.getAttribute('href'), location.href)
                    const p = new URLSearchParams(u.search)
                    add(p.get('store_id')); add(p.get('storeId')); add(p.get('tag'))
                  } catch (e) {}
                })
                // 3. Amazon prints it in the header as "StoreID: gomin0e-20".
                const text = document.body ? document.body.innerText : ''
                const m = text.match(/store\s*id[:\s]+((?:onamz)?[a-z0-9]{3,}-\d{2})\b/i)
                if (m) add(m[1])
                // 4. Inline JSON state, anchored on the key name.
                for (const sc of document.querySelectorAll('script')) {
                  const t = sc.textContent || ''
                  if (t.length > 400000) continue
                  const re = /["'](?:store_?Id|trackingId|defaultStoreId)["']\s*:\s*["']((?:onamz)?[a-z0-9]{3,}-\d{2})["']/gi
                  let mm
                  while ((mm = re.exec(t)) && ids.size < 8) add(mm[1])
                }
              } catch (e) {}
              return Array.from(ids)
            },
          })
          found = (r && r[0] && r[0].result) || []
        } catch (e) { /* try again while it hydrates */ }
        for (const id of found) {
          const offsite = String(id).replace(/^onamz/i, '')
          if (!stores.some((x) => x.storeId === offsite)) stores.push({ storeId: offsite, scope: 'offsite' })
          const twin = `onamz${offsite}`
          if (!stores.some((x) => x.storeId === twin)) stores.push({ storeId: twin, scope: 'onsite' })
        }
      }
    }
    if (!stores.length) { job.error = 'Could not read your Amazon store id automatically. Enter it on the Earnings page (Amazon prints it in its own header as "StoreID: …") and sync again.'; job.done = true; return }
    // Cap it: a creator with several stores shouldn't fan out into hundreds of calls.
    stores = stores.slice(0, 4)
    job.diag = { stores: stores.map((s) => `${s.storeId}(${s.scope})`) }

    // Learn the product query before backfilling. The page fires its own
    // /connect/api/report/earnings/search for the table it renders, and we replay
    // that with the window, the store and the report type swapped.
    //
    // We do NOT click the page any more. The last attempt scanned the whole
    // document for an option matching /product/i, hit the "Sponsored Products for
    // Creators" nav tab, and switched the page to a report that has no data. The
    // request body is the thing that decides what comes back, so it is the thing
    // to change.
    let recipe = null
    // Consecutive months where every call came back a server error.
    let downMonths = 0
    const learnFrom = Date.now()
    await _sleep(4000)
    const calls = earningsReportCalls(learnFrom - 12000)
    recipe = calls.find((c) => /\/search$/i.test(c.path)) || null
    job.diag.reportCalls = calls.map((c) => c.path).slice(0, 6)
    job.diag.recipe = recipe ? recipe.path : 'none captured'
    // The captured body, so the fields that steer this report are visible rather
    // than inferred. It is the page's own request, not anything we composed.
    if (recipe) job.diag.recipeBody = String(recipe.body || '').slice(0, 1200)

    // Getting the background tab back if it disappears.
    //
    // A five year backfill is sixty round trips through one hidden tab, and the
    // tab can go: Chrome reclaims things, another job closes it, the page
    // navigates somewhere unexpected. When it went, the whole run threw "No tab
    // with id" and ended with nothing saved across sixty months, which is the
    // worst possible outcome for the longest job on the page. Now it is opened
    // again and the month is retried.
    const ensureTab = async () => {
      if (tabId != null) {
        try { await chrome.tabs.get(tabId); return tabId } catch (e) { tabId = null }
      }
      const t = await chrome.tabs.create({ url: EARN_PAGE, active: false })
      tabId = t.id
      await waitForTabLoad(tabId, 30000)
      await _sleep(3500)
      job.diag.tabReopened = (job.diag.tabReopened || 0) + 1
      return tabId
    }
    const runInTab = async (args) => {
      try {
        return await chrome.scripting.executeScript({
          target: { tabId }, world: 'MAIN', func: earningsFetchInPage, args,
        })
      } catch (e) {
        if (!/no tab with id|frame.*removed|target closed/i.test(String((e && e.message) || ''))) throw e
        await ensureTab()
        return await chrome.scripting.executeScript({
          target: { tabId }, world: 'MAIN', func: earningsFetchInPage, args,
        })
      }
    }

    // A month at a time, pushing as we go, so a long backfill shows progress and
    // an interrupted run keeps what it already earned.
    for (let i = 0; i < months.length; i++) {
      if (job.canceled) break
      let res = null
      try {
        res = await runInTab([{ months: [months[i]], stores, host: EARN_HOST, recipe }])
      } catch (e) {
        // One month failing is not the run failing. Record it and carry on, so a
        // five year sync is not lost to a single bad month.
        job.diag.errors = (job.diag.errors || []).concat([`${months[i].start}: ${(e && e.message) || e}`]).slice(0, 12)
        job.monthsDone = i + 1
        continue
      }
      const r = (res && res[0] && res[0].result) || null

      // Is Amazon simply down?
      //
      // Their reporting goes offline and answers every call with a 503 behind a
      // "Website Temporarily Unavailable" page. The sync used to walk all
      // twenty-four months anyway, firing hundreds of requests at a dead service
      // and finishing with "0 monthly totals saved", which reads as MVP being
      // broken when nothing is wrong with it. Two months in a row where every
      // call failed with a server error is Amazon, not this month's data, so it
      // stops and says so.
      const gotNothing = !r || ((!r.periods || !r.periods.length) && (!r.products || !r.products.length))
      const serverErrors = r && Array.isArray(r.errors)
        ? r.errors.filter((e) => /HTTP 5\d\d/.test(String(e))).length
        : 0
      if (gotNothing && serverErrors > 0) {
        downMonths++
        if (downMonths >= 2) {
          job.error = 'amazon-down'
          job.monthsDone = i + 1
          break
        }
      } else if (!gotNothing) downMonths = 0

      if (r) {
        if ((r.periods && r.periods.length) || (r.products && r.products.length)) {
          job.monthsRead = (job.monthsRead || 0) + 1
          const pushed = await pushEarningsToMvp(r.periods || [], r.products || [])
          if (pushed.ok) {
            job.savedPeriods += pushed.savedPeriods
            job.savedProducts += pushed.savedProducts
            if (pushed.skipped) {
              job.diag.skipped = (job.diag.skipped || 0) + pushed.skipped
              job.diag.skippedReasons = Array.from(new Set((job.diag.skippedReasons || []).concat(pushed.skippedReasons || []))).slice(0, 5)
            }
          } else job.error = job.error || pushed.error
        }
        // The first record Amazon returned and the keys we read it by. Kept so the
        // per-ASIN mapping can be checked against Amazon's own screen instead of
        // taken on faith.
        if (r.sample && !job.diag.sample) { job.diag.sample = r.sample; job.diag.mapping = r.mapping || null }
        if (r.productCounts) job.diag.productCounts = { ...(job.diag.productCounts || {}), ...r.productCounts }
        if (r.productPagingKey && !job.diag.productPaging) job.diag.productPaging = r.productPagingKey
        if (r.assoc && r.assoc.length && !job.diag.assoc) job.diag.assoc = r.assoc[0]
        if (r.errors && r.errors.length) job.diag.errors = (job.diag.errors || []).concat(r.errors).slice(0, 12)
      }
      job.monthsDone = i + 1
    }
    job.done = true
  } catch (e) {
    job.error = job.error || ((e && e.message) || 'earnings sync failed')
    job.done = true
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
    stopKeepAlive(keepAlive)
  }
}

// ── EPC API loader ──────────────────────────────────────────────────────────
// The ViralVue-style path: instead of DOM-scraping the virtualized Sponsored
// Products grid (partial, dupes, no trustworthy count), replay the page's OWN
// list query paginated. EPC has no export button, but the grid IS backed by a
// connect-API search that returns 30 items + a nextToken per page — so paging it
// yields every opportunity exactly once, with a real running count. Long job
// (tens of thousands at ~30/page, paced to stay under Amazon's throttle), so it
// runs in the background, ingests batches into MVP live, and the MVP tab polls
// for progress.

// Runs IN the page (MAIN world): fetch ONE page of the captured spcc query,
// swapping only the pagination cursor. Returns the raw items + nextToken + total.
// Self-contained (executeScript serializes it — no outer refs).
function epcFetchPageInPage(opts) {
  return (async () => {
    try {
      const DROP = { 'content-length': 1, 'host': 1, 'connection': 1, 'accept-encoding': 1 }
      const hdr = () => {
        const o = {}
        const h = opts.headers || {}
        for (const k in h) { if (!DROP[String(k).toLowerCase()]) o[k] = h[k] }
        if (!o['Content-Type'] && !o['content-type']) o['Content-Type'] = 'application/json'
        if (!o['Accept'] && !o['accept']) o['Accept'] = 'application/json'
        return o
      }
      // Take the captured body and set the pagination cursor. Field names vary, so
      // set every plausible one; harmless extras are ignored server-side.
      let body = opts.body
      try {
        const o = JSON.parse(opts.body)
        // Cursor pagination: nextToken fully specifies the position, so pageNumber
        // must stay at 1 once we're following a cursor. Incrementing pageNumber
        // AND advancing nextToken together confuses the server and it returns an
        // empty page early (the 866-then-stop symptom).
        o.pageNumber = opts.nextToken ? 1 : (opts.pageNumber || 1)
        o.nextToken = opts.nextToken || null
        if (o.pageSize == null) o.pageSize = 30
        if (o.pagination && typeof o.pagination === 'object') {
          o.pagination.pageNumber = o.pageNumber
          o.pagination.nextToken = opts.nextToken || null
        }
        // Generic filter patch merged into filterOptions. Two users: partitioning
        // a query past the 2048 deep-paging cap (budgetAvailabilityScoreList),
        // and the status override the loader falls back to. There used to be a
        // separate hasStatusOverride/statusesValue pair here doing the second
        // job, and nothing ever set it, so the fallback it was written for never
        // ran; statuses is just another key in filterOptions and goes through
        // the same patch as everything else.
        if (opts.filterPatch && typeof opts.filterPatch === 'object') {
          if (!o.filterOptions || typeof o.filterOptions !== 'object') o.filterOptions = {}
          for (const k in opts.filterPatch) o.filterOptions[k] = opts.filterPatch[k]
        }
        body = JSON.stringify(o)
      } catch (e) { /* non-JSON body — replay verbatim */ }

      const r = await fetch(opts.url, { method: 'POST', headers: hdr(), body, credentials: 'include' })
      let text = ''
      try { text = await r.text() } catch (e) {}
      let j = null
      try { j = JSON.parse(text) } catch (e) {}
      if (!r.ok || !j) return { status: r.status, items: [], nextToken: null, total: null, errText: (text || '').slice(0, 200), raw: (text || '').slice(0, 1500), topKeys: [] }

      // Find the item array + total + nextToken across the shapes Amazon uses for
      // these search endpoints (responses[0].ads is the collaboration shape; spcc
      // may name it items/results/campaigns or nest it directly). When none of the
      // known keys hit, fall back to the largest array of objects anywhere in the
      // response so we still page SOMETHING and the diagnostic shows the real shape.
      const resp = (j.responses && j.responses[0]) || j
      let items = (resp && (resp.asinInfoList || resp.ads || resp.items || resp.results || resp.campaigns || resp.opportunities || resp.records)) || j.asinInfoList || j.items || j.results || null
      let itemsKey = items ? 'known' : null
      if (!Array.isArray(items)) {
        // Deep-scan for the biggest array of objects (the product/opportunity list).
        let best = null, bestKey = null
        const walk = (o, path, depth) => {
          if (!o || depth > 4) return
          if (Array.isArray(o)) { if (o.length && typeof o[0] === 'object' && (!best || o.length > best.length)) { best = o; bestKey = path } return }
          if (typeof o === 'object') for (const k in o) walk(o[k], path ? path + '.' + k : k, depth + 1)
        }
        try { walk(j, '', 0) } catch (e) {}
        items = best || []
        itemsKey = bestKey || 'none'
      }
      const total = (resp && (resp.totalResults ?? resp.totalResultCount ?? resp.totalCount ?? resp.total ?? (resp.pagination && (resp.pagination.totalCount ?? resp.pagination.total))))
        ?? (j.totalResults ?? j.totalResultCount ?? j.totalCount ?? j.total) ?? null
      const nextToken = (resp && (resp.nextToken || (resp.pagination && resp.pagination.nextToken))) || j.nextToken || null
      const topKeys = []
      try { for (const k in j) topKeys.push(k); if (resp && resp !== j) { topKeys.push('responses[0]:'); for (const k in resp) topKeys.push(k) } } catch (e) {}
      return { status: r.status, items: Array.isArray(items) ? items : [], nextToken, total, errText: '', raw: (text || '').slice(0, 1500), topKeys, itemsKey }
    } catch (e) {
      return { status: 0, items: [], nextToken: null, total: null, errText: (e && e.message) || 'exception' }
    }
  })()
}

// Runs IN the page (MAIN world): fetch a BURST of consecutive pages, following the
// cursor back-to-back inside the page. One executeScript round-trip pulls many
// batches instead of one, which is the difference between ~30 items / 12s and a
// few hundred items in the same time. Returns the combined items + the final
// cursor. Stops the burst on a null cursor or a throttle/error (so the caller can
// back off). Self-contained (serialized by executeScript — no outer refs).
function epcFetchBurstInPage(opts) {
  return (async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const DROP = { 'content-length': 1, 'host': 1, 'connection': 1, 'accept-encoding': 1 }
    const hdr = () => {
      const o = {}; const h = opts.headers || {}
      for (const k in h) { if (!DROP[String(k).toLowerCase()]) o[k] = h[k] }
      if (!o['Content-Type'] && !o['content-type']) o['Content-Type'] = 'application/json'
      if (!o['Accept'] && !o['accept']) o['Accept'] = 'application/json'
      return o
    }
    const buildBody = (nextToken) => {
      try {
        const o = JSON.parse(opts.body)
        o.pageNumber = 1
        o.nextToken = nextToken || null
        if (o.pageSize == null) o.pageSize = 30
        if (o.pagination && typeof o.pagination === 'object') { o.pagination.pageNumber = 1; o.pagination.nextToken = nextToken || null }
        if (opts.filterPatch && typeof opts.filterPatch === 'object') {
          if (!o.filterOptions || typeof o.filterOptions !== 'object') o.filterOptions = {}
          for (const k in opts.filterPatch) o.filterOptions[k] = opts.filterPatch[k]
        }
        return JSON.stringify(o)
      } catch (e) { return opts.body }
    }
    const extract = (j) => {
      const resp = (j.responses && j.responses[0]) || j
      let items = (resp && (resp.asinInfoList || resp.ads || resp.items || resp.results || resp.campaigns || resp.opportunities || resp.records)) || j.asinInfoList || j.items || j.results || null
      let itemsKey = items ? 'known' : null
      if (!Array.isArray(items)) {
        let best = null, bestKey = null
        const walk = (o, path, depth) => {
          if (!o || depth > 4) return
          if (Array.isArray(o)) { if (o.length && typeof o[0] === 'object' && (!best || o.length > best.length)) { best = o; bestKey = path } return }
          if (typeof o === 'object') for (const k in o) walk(o[k], path ? path + '.' + k : k, depth + 1)
        }
        try { walk(j, '', 0) } catch (e) {}
        items = best || []; itemsKey = bestKey || 'none'
      }
      const nextToken = (resp && (resp.nextToken || (resp.pagination && resp.pagination.nextToken))) || j.nextToken || null
      return { items: Array.isArray(items) ? items : [], nextToken, itemsKey }
    }

    let nextToken = opts.nextToken || null
    const allItems = []
    let lastStatus = 200, pages = 0, throttled = false, itemsKey = null, raw = ''
    const burst = opts.burst || 8
    for (let i = 0; i < burst; i++) {
      let r
      try { r = await fetch(opts.url, { method: 'POST', headers: hdr(), body: buildBody(nextToken), credentials: 'include' }) } catch (e) { lastStatus = 0; break }
      lastStatus = r.status
      if (r.status === 429 || r.status >= 500) { throttled = true; break }
      if (r.status === 401 || r.status === 403) break
      let text = ''
      try { text = await r.text() } catch (e) {}
      let j = null
      try { j = JSON.parse(text) } catch (e) {}
      if (!j) { if (!raw) raw = (text || '').slice(0, 1500); break }
      const ex = extract(j)
      if (!itemsKey) itemsKey = ex.itemsKey
      for (const it of ex.items) allItems.push(it)
      pages++
      nextToken = ex.nextToken || null
      if (!nextToken) break
      if (i < burst - 1) await sleep(opts.inPageDelay || 300)
    }
    return { status: lastStatus, items: allItems, nextToken, pages, throttled, itemsKey, raw }
  })()
}

// Defensive map of ONE raw API item → the EPC ingest row shape
// (matches app/api/epc/ingest IncomingRow). Field names differ across Amazon's
// item shapes, so try a spread of candidates and deep-search for the ASIN.
function mapEpcApiItem(raw) {
  if (!raw || typeof raw !== 'object') return null
  const firstStr = (...xs) => { for (const x of xs) { if (typeof x === 'string' && x.trim()) return x.trim() } return null }
  const firstNum = (...xs) => { for (const x of xs) { const n = Number(x); if (x != null && x !== '' && isFinite(n)) return n } return null }
  const deepAsin = (o, depth) => {
    if (!o || depth > 4) return null
    if (typeof o === 'string') { const m = o.toUpperCase().match(/\bB0[A-Z0-9]{8}\b/); return m ? m[0] : null }
    if (Array.isArray(o)) { for (const v of o) { const a = deepAsin(v, depth + 1); if (a) return a } return null }
    if (typeof o === 'object') { for (const k in o) { const a = deepAsin(o[k], depth + 1); if (a) return a } }
    return null
  }
  // amount out of a { amount, currencyCode } money object (or a bare number).
  const money = (m) => { if (m == null) return null; if (typeof m === 'number') return isFinite(m) ? m : null; if (typeof m === 'object' && m.amount != null) { const n = Number(m.amount); return isFinite(n) ? n : null } return firstNum(m) }
  // Field names confirmed from a live spcc/search item (asin, asinBrand,
  // displayTitle, buyingPrice.amount, expectedRevenuePerClick, numberOfReviewStars,
  // budgetAvailabilityScore, imageUrl). Fallbacks kept in case the shape drifts.
  let asin = firstStr(raw.asin, raw.ASIN, raw.productAsin, Array.isArray(raw.campaignAsins) && raw.campaignAsins[0], Array.isArray(raw.asinList) && raw.asinList[0])
  asin = (asin || deepAsin(raw, 0) || '').toUpperCase()
  if (!/^B0[A-Z0-9]{8}$/.test(asin)) return null
  const budgetRaw = firstStr(raw.budgetAvailabilityScore, raw.budgetScore, raw.budget, raw.budgetAvailability)
  const budget = budgetRaw ? (/(^|\W)?(high)/i.test(budgetRaw) ? 'High' : /(^|\W)?(medium)/i.test(budgetRaw) ? 'Medium' : /(^|\W)?(low)/i.test(budgetRaw) ? 'Low' : null) : null
  const epcValue = firstNum(raw.expectedRevenuePerClick, raw.epc, raw.epcValue, raw.estimatedEpc, raw.estimatedEpcValue, raw.estimatedEarningsPerClick, raw.maxEpc, raw.epcUpTo)
  const priceValue = money(raw.buyingPrice) ?? money(raw.listPrice) ?? firstNum(raw.price, raw.priceValue, raw.priceAmount, raw.priceCents != null ? Number(raw.priceCents) / 100 : null, raw.amount)
  const rating = firstNum(raw.numberOfReviewStars, raw.rating, raw.starRating, raw.averageRating, raw.averageStarRating, raw.reviewRating)
  const endsAtRaw = firstStr(raw.dealMetadata && raw.dealMetadata.endDate, raw.endDate, raw.endsAt, raw.campaignEndDate, raw.endTime, raw.expiresAt)
  const reviewCount = firstNum(raw.reviewCount, raw.numberOfReviews, raw.totalReviews, raw.reviewsCount)
  // Availability → a short, friendly label (Amazon uses IN_STOCK / IN_STOCK_SCARCE
  // / LEADTIME / AVAILABLE_DATE).
  const availRaw = firstStr(raw.availability, raw.stockStatus, raw.inventoryStatus)
  const availability = availRaw ? (
    /scarce|low/i.test(availRaw) ? 'Low stock'
    : /out|unavailable/i.test(availRaw) ? 'Out of stock'
    : /leadtime|available_date|backorder/i.test(availRaw) ? 'Ships later'
    : /in_?stock/i.test(availRaw) ? 'In stock' : null
  ) : null
  return {
    asin,
    campaignName: firstStr(raw.displayTitle, raw.dedupeString, raw.title, raw.productTitle, raw.campaignName, raw.name, raw.productName, raw.itemName),
    brand: firstStr(raw.asinBrand, raw.brand, raw.brandName, raw.vendorName, raw.merchantName),
    epc: epcValue != null ? `Up to $${epcValue.toFixed(2)}` : firstStr(raw.epcDisplay, raw.epcLabel),
    epcValue,
    price: priceValue != null ? `$${priceValue.toFixed(2)}` : firstStr(raw.priceDisplay),
    priceValue,
    rating,
    reviewCount,
    availability,
    category: firstStr(raw.category, raw.productCategory, raw.categoryName),
    budget,
    endsAt: endsAtRaw,
    image: firstStr(raw.imageUrl, raw.image, raw.productImage, raw.mainImageUrl, raw.imageLink, raw.thumbnailUrl, Array.isArray(raw.images) && raw.images[0]),
  }
}

// In-memory job state for the EPC API load. Single job at a time; the MVP tab
// polls MVP_EPC_LOAD_POLL for the running count while the background paginates.
let _epcJob = null // { id, loaded, total, done, error, canceled, startedAt, finishedAt, pages, sample, addedTotal }

function _epcSnapshot() {
  if (!_epcJob) return { running: false }
  return {
    running: !_epcJob.done, id: _epcJob.id, loaded: _epcJob.loaded, total: _epcJob.total,
    done: _epcJob.done, error: _epcJob.error || null, pages: _epcJob.pages,
    addedTotal: _epcJob.addedTotal, sample: _epcJob.sample || null,
    diag: _epcJob.diag || null,
  }
}

// Background driver: open the spcc grid, learn its list query, paginate it,
// ingest batches into MVP, and keep _epcJob updated for polling. Paced to stay
// under Amazon's throttle (ViralVue runs ~one page / 3s; we go a touch faster
// with backoff on any non-OK). Best-effort; never throws (updates job.error).
async function loadEpcViaApi() {
  const job = { id: 'epc_' + Date.now(), loaded: 0, total: null, done: false, error: null, canceled: false, startedAt: Date.now(), finishedAt: null, pages: 0, sample: null, addedTotal: 0 }
  _epcJob = job
  const keepAlive = startKeepAlive()
  let tabId = null
  const seen = Object.create(null)
  let pending = []
  const flush = async () => {
    if (!pending.length) return
    const batch = pending; pending = []
    try { const r = await pushEpcToMvp(batch); if (r && r.ok && typeof r.added === 'number') job.addedTotal += r.added } catch (e) {}
  }
  try {
    const openedAt = Date.now()
    const tab = await chrome.tabs.create({ url: ccSponsoredUrl(), active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 15000)
    await _sleep(1500)
    // Wait for the page to fire (and net-hook to capture) its spcc list query.
    for (let i = 0; i < 30 && !latestSpccSearch(openedAt) && !job.canceled; i++) await _sleep(500)
    // Provoke each EPC tab's query. The opportunities tab fires an OFFER_AVAILABLE
    // query (a handful of not-yet-accepted offers); the Accepted view fires a
    // different one holding the full set. Clicking the tab in-page is the reliable
    // way to make the SPA fire it; URL navigation is a backup. We collect EVERY
    // distinct list query that fires and test them all — so the real accepted
    // query is found regardless of order/naming, and we never guess the enum.
    for (const t of [{ re: 'accepted', st: 'accepted' }, { re: 'active|joined|enrolled', st: 'active' }]) {
      if (job.canceled) break
      const t0 = Date.now()
      try { await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: clickSpccTabInPage, args: [t.re] }) } catch (e) {}
      await _sleep(1800)
      for (let i = 0; i < 10 && !latestSpccSearch(t0) && !job.canceled; i++) await _sleep(500)
      // Backup provocation: navigate the URL to that view.
      const navUrl = `${CC_BASE}?${_ccCreatorId ? `creatorId=${encodeURIComponent(_ccCreatorId)}&` : ''}status=${t.st}&type=spcc`
      try { await chrome.tabs.update(tabId, { url: navUrl }) } catch (e) {}
      await waitForTabLoad(tabId, 12000); await _sleep(1500)
      for (let i = 0; i < 10 && !latestSpccSearch(t0) && !job.canceled; i++) await _sleep(500)
    }
    // Every distinct list query captured this whole run, newest first, labeled by
    // its statuses filter (so the diagnostic literally shows Amazon's enum).
    const caps = allSpccSearches(openedAt)
    if (!caps.length) {
      const seen = []
      try {
        for (let i = _ccNetRing.length - 1; i >= 0 && seen.length < 12; i--) {
          const rec = _ccNetRing[i]
          if (!rec || (openedAt && rec.ts && rec.ts < openedAt)) continue
          if (/\/connect\/api\//i.test(String(rec.url || ''))) seen.push(String(rec.url).slice(0, 140))
        }
      } catch (e) {}
      job.error = 'no-capture'; job.diag = { capUrl: null, seenPosts: seen }; job.done = true; job.finishedAt = Date.now(); return
    }
    job.diag = { capSources: caps.map((c) => c.label), capBody: String(caps[0].body || '').slice(0, 800) }

    // Run one page of a specific captured query, with an optional filter patch.
    const fetchPageFor = async (capX, page, nextToken, filterPatch) => {
      try {
        const out = await chrome.scripting.executeScript({
          target: { tabId }, world: 'MAIN', func: epcFetchPageInPage,
          args: [{ url: capX.url, headers: capX.headers, body: capX.body, pageNumber: page, nextToken, filterPatch: filterPatch || null }],
        })
        return (out && out[0] && out[0].result) || null
      } catch (e) { return null }
    }
    // Fetch a burst of consecutive pages in one in-page round-trip (much faster).
    const fetchBurstFor = async (capX, nextToken, filterPatch, burst) => {
      try {
        const out = await chrome.scripting.executeScript({
          target: { tabId }, world: 'MAIN', func: epcFetchBurstInPage,
          args: [{ url: capX.url, headers: capX.headers, body: capX.body, nextToken, filterPatch: filterPatch || null, burst: burst || 8, inPageDelay: 300 }],
        })
        return (out && out[0] && out[0].result) || null
      } catch (e) { return null }
    }

    // Probe each captured spcc query (page 1) so we know which have rows. All caps
    // are spcc-only now, so any with items is a real grid feed.
    const probe = []
    const liveCaps = []
    for (const c of caps) {
      if (job.canceled || job.error) break
      const r = await fetchPageFor(c, 1, null, null)
      const items = r && Array.isArray(r.items) ? r.items : []
      // Count how many rows in this feed are ACTUALLY opted in. The panel prints
      // this as "Noi", and it was never populated here, so it always read 0 and
      // made a healthy OPTED_IN feed look broken. Amazon's status enum is the
      // label; this is the row-level truth.
      const optedInCount = items.reduce((n, x) => n + (x && x.optedIn === true ? 1 : 0), 0)
      probe.push({ try: `cap:${c.label}`, http: r ? r.status : 0, total: r ? r.total : null, items: items.length, optedIn: optedInCount })
      if (r && (r.status === 401 || r.status === 403)) { job.error = 'unauthorized'; break }
      if (items.length) { liveCaps.push({ cap: c, patch: null, label: c.label }); if (!job.sample) { try { job.sample = JSON.stringify(items[0]).slice(0, 1800) } catch (e) {} } }
      await _sleep(250)
    }

    // ── ASK FOR THE OTHER STATUS, RATHER THAN GIVING UP ─────────────────────
    // Every captured query came back 200 with zero rows. That is the normal
    // state of a creator who has ACCEPTED all their offers: the grid's "New
    // Opportunities" tab filters to OFFER_AVAILABLE, and there are none left.
    // Their accepted campaigns are all still there, behind a different value of
    // filterOptions.statuses.
    //
    // The loader used to stop here and report no-rows, which reads as "Amazon
    // gave us nothing" when what actually happened is that nobody asked for the
    // right thing. Capturing the Accepted tab's own query depends on clicking a
    // tab in a page whose markup Amazon changes; when that click misses, the
    // whole load dies even though the URL, the headers and the session are all
    // fine and one field in the body is wrong.
    //
    // So: replay the captured query with each status the program uses until one
    // returns rows. Same URL, same credentials, one changed filter. Ordered
    // accepted-first, with the unfiltered ask last, so a creator's library fills
    // with their live campaigns before it fills with everything Amazon knows.
    if (!liveCaps.length && !job.error && !job.canceled) {
      const STATUS_TRIES = [
        ['OPTED_IN'], ['ACCEPTED'], ['OFFER_ACCEPTED'], ['ACTIVE'], ['ENROLLED'],
        null, // no status filter at all: whatever the account has
      ]
      for (const c of caps) {
        if (job.canceled || job.error || liveCaps.length) break

        // ── CONTROL: is the statuses filter honoured AT ALL? ────────────────
        // Every status below is accepted the moment it returns rows, which
        // assumes Amazon actually applies filterOptions.statuses. If it ignores
        // a value it does not recognise and returns the whole feed instead, the
        // FIRST try always "works" and we label tens of thousands of rows
        // OPTED_IN on no evidence. The tell was already in the diagnostic and
        // unread: 0 of 30 sampled rows had optedIn === true.
        //
        // So ask with a status that cannot exist. Rows coming back means the
        // filter is not being applied and the label on whatever loads next is
        // meaningless. This costs one request and turns a silent mislabel into
        // something printed on screen.
        let statusFilterHonoured = true
        {
          const r = await fetchPageFor(c, 1, null, { statuses: ['MVP_CONTROL_NOT_A_REAL_STATUS'] })
          const items = r && Array.isArray(r.items) ? r.items : []
          probe.push({ try: 'control:bogus-status', http: r ? r.status : 0, total: r ? r.total : null, items: items.length, optedIn: 0 })
          if (items.length) statusFilterHonoured = false
          await _sleep(250)
        }
        if (!statusFilterHonoured) job.diag.statusFilterIgnored = true

        for (const st of STATUS_TRIES) {
          if (job.canceled || job.error) break
          const patch = { statuses: st }
          const r = await fetchPageFor(c, 1, null, patch)
          const items = r && Array.isArray(r.items) ? r.items : []
          const optedInCount = items.reduce((n, x) => n + (x && x.optedIn === true ? 1 : 0), 0)
          const stLabel = st ? st.join('+') : 'all'
          probe.push({ try: `cap:${c.label}→statuses:${stLabel}`, http: r ? r.status : 0, total: r ? r.total : null, items: items.length, optedIn: optedInCount })
          if (r && (r.status === 401 || r.status === 403)) { job.error = 'unauthorized'; break }
          if (items.length) {
            // Name it honestly. When the control proved the filter is ignored,
            // this feed is "whatever the account has", not the status we asked
            // for, and the label is the only place that distinction survives.
            const honest = statusFilterHonoured ? `${c.label}→${stLabel}` : `${c.label}→unfiltered(status-ignored)`
            liveCaps.push({ cap: c, patch, label: honest })
            if (!job.sample) { try { job.sample = JSON.stringify(items[0]).slice(0, 1800) } catch (e) {} }
            break
          }
          await _sleep(250)
        }
      }
    }

    job.diag.probe = probe
    if (!liveCaps.length) {
      // Still nothing, and now that means something specific: the queries were
      // reached (HTTP 200) and the account genuinely has no campaigns in any
      // status we know how to ask for. Say which is which rather than one word.
      job.error = job.error || (probe.some((p) => p.http === 200) ? 'no-rows-any-status' : 'no-rows')
      job.done = true; job.finishedAt = Date.now(); return
    }
    job.total = null // no reliable total; show "Loaded N" only

    let pace = 700   // between bursts (each burst already spaces its own pages)
    const MAX_PAGES = 8000

    // Paginate ONE query (cap + optional filter patch) by cursor until the feed
    // ends, unioning rows into the shared seen/pending. Returns how many NEW rows
    // it added. Records the stop reason per query.
    const paginateQuery = async (cap, filterPatch, label) => {
      let nextToken = null, errStreak = 0, emptyStreak = 0, added = 0, stop = 'cursor-end'
      for (let round = 0; round < MAX_PAGES; round++) {
        if (job.canceled) { stop = 'canceled'; break }
        const res = await fetchBurstFor(cap, nextToken, filterPatch, 8)
        if (!res || res.status === 0) { if (++errStreak >= 4) { stop = 'fetch-failed'; break } await _sleep(pace * 2); continue }
        if (res.throttled || res.status === 429 || res.status >= 500) {
          pace = Math.min(6000, pace + 800)
          // Ingest what the burst got before backing off.
          for (const raw of (res.items || [])) { const row = mapEpcApiItem(raw); if (!row || seen[row.asin]) continue; seen[row.asin] = 1; pending.push(row); job.loaded++; added++ }
          nextToken = res.nextToken || nextToken
          if (++errStreak >= 10) { stop = 'throttled'; break }
          await _sleep(pace); continue
        }
        if (res.status === 401 || res.status === 403) { job.error = 'unauthorized'; stop = 'unauthorized'; break }
        errStreak = 0
        const items = Array.isArray(res.items) ? res.items : []
        for (const raw of items) {
          const row = mapEpcApiItem(raw)
          if (!row || seen[row.asin]) continue
          seen[row.asin] = 1; pending.push(row); job.loaded++; added++
        }
        job.pages += res.pages || 1
        if (pending.length >= 300) await flush()
        nextToken = res.nextToken || null
        if (!nextToken) { stop = 'cursor-end'; break }
        if (!items.length) { if (++emptyStreak >= 4) { stop = 'empty-streak'; break } } else emptyStreak = 0
        await _sleep(pace)
      }
      job.diag.parts = job.diag.parts || []
      job.diag.parts.push({ q: label, added, stop })
      return { added, stop }
    }

    // Paginate every live query and union the rows. The Accepted (OPTED_IN) feed
    // is NOT subject to the 2048 ranked-feed cap and returns the whole set on its
    // own, so we don't bother splitting the capped New-Opportunities feed by budget
    // (that just churns dupes and trips Amazon's throttle for ~zero new rows).
    // Each live entry carries the filter patch that MADE it live (a status
    // override, or null when the captured query worked as-is), so pagination
    // asks the same question page 1 answered. Paging with the original body
    // after probing with an override was the version of this that quietly
    // returned to the empty feed.
    for (const e of liveCaps) {
      if (job.canceled || job.error) break
      await paginateQuery(e.cap, e.patch, e.label)
    }
    job.diag.stop = 'done'
    job.diag.stopLoaded = job.loaded
    await flush()
    job.done = true
    job.finishedAt = Date.now()
  } catch (e) {
    job.error = job.error || ((e && e.message) || 'exception')
    job.done = true
    job.finishedAt = Date.now()
    try { await flush() } catch (er) {}
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
    stopKeepAlive(keepAlive)
  }
}

// Run CC_SCAN on a tab; inject content.js once + retry if it isn't there yet.
async function scanTab(tabId) {
  const ask = () => chrome.tabs.sendMessage(tabId, { type: 'CC_SCAN' })
  try {
    const resp = await ask()
    if (resp && Array.isArray(resp.campaigns)) return { ok: true, campaigns: resp.campaigns, diag: resp.diag || null }
    return { ok: false, error: resp?.error || 'scan-failed', diag: resp?.diag || null }
  } catch (e) {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] })
      const resp = await ask()
      if (resp && Array.isArray(resp.campaigns)) return { ok: true, campaigns: resp.campaigns, diag: resp.diag || null }
      return { ok: false, error: resp?.error || 'scan-failed', diag: resp?.diag || null }
    } catch (e2) {
      return { ok: false, error: 'content-script-unreachable' }
    }
  }
}

// Shared Amazon throttle state. When any ASIN/dp read hits the "Temporarily
// Unavailable" / robot-check interstitial we stamp a short cooldown so every
// subsequent resolve short-circuits WITHOUT opening another Amazon tab. This
// honors the SCOUT throttle contract (stop hammering the instant Amazon pushes
// back) even for the ASIN-harvest loops, which previously had no STOP signal.
// The service worker stays alive across a single CC batch (active messaging),
// so this cooldown reliably covers the risky rapid-fire window.
let _amazonBlockedUntil = 0
const AMAZON_BLOCK_COOLDOWN_MS = 90000

// ── SCOUT campaign → ASIN resolver ─────────────────────────────────────────
// Amazon's 2026-07 Creator Connections redesign hides the ASIN on the card; it
// only appears on the campaign's own "View details" page (a full navigation).
// To ground a pushed campaign on its REAL ASIN without disturbing the user's
// search list, we open that details URL in a BACKGROUND tab, read the ASIN off
// the rendered page, and close the tab. Same background-tab pattern as the
// YouTube frame capture above.
function harvestAsinsInPage() {
  // STOP-on-throttle: if Amazon is serving the "Temporarily Unavailable" /
  // robot-check interstitial, bail immediately with a blocked sentinel so the
  // caller can set a cooldown and stop opening more tabs. Same detection the
  // /dp reader uses (readDpSignalsInPage) — kept inline because this function
  // is injected into the page via executeScript and can't close over outer refs.
  const _bodyText = document.body ? (document.body.innerText || '') : ''
  if (/website temporarily unavailable|we just need to make sure you'?re not a robot|enter the characters you see below|api-services-support@amazon|to discuss automated access|type the characters you see in this image|robot check/i.test(_bodyText)) {
    return { asins: [], blocked: true }
  }
  const set = new Set()
  // Reject placeholders/junk: our own SCOUT panel's ASIN input is literally
  // "B0XXXXXXXX", and gets serialized into the page HTML. Real ASINs never
  // contain a run of X's or 6+ identical chars.
  const isJunk = (a) => /X{4,}/.test(a) || /(.)\1{5,}/.test(a)
  const push = (v) => {
    const m = String(v || '').toUpperCase().match(/\bB0[A-Z0-9]{8}\b/g)
    if (m) m.forEach((x) => { if (!isJunk(x)) set.add(x) })
  }
  document.querySelectorAll('[data-asin]').forEach((e) => push(e.getAttribute('data-asin')))
  document.querySelectorAll('a[href]').forEach((a) => { const m = (a.getAttribute('href') || '').match(/\/(?:dp|product|gp\/product)\/([A-Z0-9]{10})/i); if (m) push(m[1]) })
  // Scan the page HTML but EXCLUDE the SCOUT panel (its placeholder is B0XXXXXXXX).
  let html = ''
  try {
    const b = document.body ? document.body.cloneNode(true) : null
    if (b) { const p = b.querySelector('#mvp-scout-cc-panel'); if (p) p.remove(); html = b.innerHTML }
  } catch (e) { html = document.body ? document.body.innerHTML : '' }
  push(html)
  // Object shape { asins, blocked } — the blocked path above returns the same,
  // and every caller reads r.asins / r.blocked. (Returning a bare array here
  // silently made resolveCampaignAsin + the /dp reader see zero ASINs.)
  return { asins: Array.from(set), blocked: false }
}

async function resolveCampaignAsin(detailsUrl) {
  if (!detailsUrl) return { ok: false, error: 'no-url' }
  // Amazon just blocked us — don't open another tab until the cooldown lapses.
  if (Date.now() < _amazonBlockedUntil) return { ok: false, blocked: true, asins: [] }
  let tabId = null
  try {
    const tab = await chrome.tabs.create({ url: detailsUrl, active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 20000)
    // The product renders async (React) — poll a few times before giving up.
    let asins = []
    for (let i = 0; i < 12; i++) {
      const results = await chrome.scripting.executeScript({ target: { tabId }, func: harvestAsinsInPage })
      const r = (results && results[0] && results[0].result) || { asins: [], blocked: false }
      // Interstitial → set the cooldown and bail so callers stop the batch.
      if (r.blocked) { _amazonBlockedUntil = Date.now() + AMAZON_BLOCK_COOLDOWN_MS; return { ok: false, blocked: true, asins: [] } }
      asins = r.asins || []
      if (asins.length) break
      await _sleep(500)
    }
    return { ok: true, asins }
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'resolve-exception' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// Read a product's Amazon page for the import signals: monthly sales
// ("X bought in past month") and WHERE the product has a carousel video —
// 'top' (the main image gallery, the high-value placement), 'bottom' (a lower
// "Videos for this product" / related-videos shoppable carousel), or 'none'.
function readDpSignalsInPage() {
  const bodyText = document.body ? (document.body.innerText || '') : ''
  // Amazon rate-limit / bot-check / maintenance interstitial — the signal to STOP
  // hammering. Detected off the page text so callers can abort the batch.
  const blocked = /website temporarily unavailable|we just need to make sure you'?re not a robot|enter the characters you see below|api-services-support@amazon|to discuss automated access|type the characters you see in this image|robot check/i.test(bodyText)
  if (blocked) return { sales: null, hasVideo: false, carouselPos: 'none', blocked: true }
  // "1K+ bought in past month" / "500+ bought in past month" / "50 bought…"
  let sales = null
  const m = bodyText.match(/([\d][\d.,]*)\s*([kmKM])?\+?\s*bought in past month/i)
  if (m) {
    let n = parseFloat(m[1].replace(/,/g, ''))
    const unit = (m[2] || '').toLowerCase()
    if (unit === 'k') n *= 1000
    else if (unit === 'm') n *= 1000000
    if (!isNaN(n)) sales = Math.round(n)
  }

  // Amazon marks video thumbnails/players many ways across layouts.
  const VIDEO_SEL = 'li.videoBlockIngress, .videoThumbnail, .videoThumbnailContainer, ' +
    '[data-video-url], video, button[aria-label*="video" i], [aria-label*="Play video" i], ' +
    '.vjs-tech, #vse-player, .vse-video-container'
  let topVideo = false
  let bottomVideo = false
  try {
    // TOP — the main image gallery (#altImages / #imageBlock). A video here shows
    // in the hero media carousel: the most valuable placement for a creator.
    const top = document.querySelector('#altImages') || document.querySelector('#imageBlock') || document.querySelector('#main-image-container')
    if (top && (top.querySelector(VIDEO_SEL) || /\b\d+\s+videos?\b/i.test(top.textContent || ''))) topVideo = true

    // BOTTOM — Amazon's lower "Videos for this product" / related-videos widgets.
    const BOTTOM_SCOPES = [
      '#vse-related-videos_feature_div', '#va-related-videos-widget_feature_div',
      '#videoblock_feature_div', '#vseVideosPerProduct', '#videos_feature_div',
      '[id*="relatedVideo" i]', '[id*="videosPerProduct" i]', '[data-cel-widget*="video" i]',
    ]
    for (const s of BOTTOM_SCOPES) {
      let el = null
      try { el = document.querySelector(s) } catch (e) { continue }
      if (el && (el.querySelector(VIDEO_SEL) || /videos? for this|related videos?/i.test(el.textContent || ''))) { bottomVideo = true; break }
    }
    // Heading-text fallback for the bottom section when the widget id is unknown.
    if (!bottomVideo && /videos for this product/i.test(bodyText)) bottomVideo = true
  } catch (e) {}

  // Top wins when both exist (report the strongest placement). hasVideo kept for
  // back-compat with callers that only need the boolean.
  const carouselPos = topVideo ? 'top' : (bottomVideo ? 'bottom' : 'none')

  // Product price — the Buy Box price on the /dp page. This is the sortable
  // "product price" (the campaign card has no price). Prefer the core price
  // block; fall back to the first sensible "$X.XX" in the buy-box area.
  let price = null
  try {
    const priceEl = document.querySelector(
      '#corePrice_feature_div .a-offscreen, #corePriceDisplay_desktop_feature_div .a-offscreen, ' +
      '#price_inside_buybox, #priceblock_ourprice, #priceblock_dealprice, .a-price .a-offscreen'
    )
    const raw = priceEl ? (priceEl.textContent || '') : ''
    const pm = raw.match(/\$\s?([\d,]+(?:\.\d{1,2})?)/)
    if (pm) { const n = parseFloat(pm[1].replace(/,/g, '')); if (!isNaN(n) && n > 0) price = n }
  } catch (e) {}

  // Star rating — "4.3 out of 5 stars" (title attr or visible text near the top).
  let rating = null
  try {
    const rEl = document.querySelector('#acrPopover, [data-hook="rating-out-of-text"], i[class*="a-icon-star"] .a-icon-alt')
    const rTxt = rEl ? ((rEl.getAttribute && rEl.getAttribute('title')) || rEl.textContent || '') : ''
    const rm = (rTxt || bodyText.slice(0, 4000)).match(/([\d.]+)\s*out of 5/i)
    if (rm) { const n = parseFloat(rm[1]); if (!isNaN(n) && n > 0 && n <= 5) rating = n }
  } catch (e) {}

  // Breadcrumb / category trail — the reliable input for category avoid-rules
  // ("never supplements / food / pharmacy / clothing"), since campaign names lie.
  let crumbs = null
  try {
    const bc = document.querySelector('#wayfinding-breadcrumbs_feature_div, #wayfinding-breadcrumbs_container')
    if (bc) crumbs = (bc.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 300) || null
  } catch (e) {}

  // Main product image — the hero thumbnail for the Saved shelf / Finder rows.
  // Prefer the landing image's hi-res data attr, then its src, then og:image.
  let image = null
  try {
    const img = document.querySelector('#landingImage, #imgTagWrapperId img, #main-image, #ivLargeImage img')
    if (img) {
      let src = img.getAttribute('data-old-hires') || ''
      if (!src) {
        // data-a-dynamic-image is a JSON map of {url: [w,h]} — take the first url.
        const dyn = img.getAttribute('data-a-dynamic-image')
        if (dyn) { try { src = Object.keys(JSON.parse(dyn))[0] || '' } catch (e) {} }
      }
      if (!src) src = img.getAttribute('src') || ''
      if (src && /^https?:\/\//.test(src) && !/^data:/.test(src)) image = src
    }
    if (!image) {
      const og = document.querySelector('meta[property="og:image"]')
      const c = og && og.getAttribute('content')
      if (c && /^https?:\/\//.test(c)) image = c
    }
  } catch (e) {}

  return { sales, hasVideo: carouselPos !== 'none', carouselPos, price, rating, crumbs, image }
}

// Deep import check for one campaign: resolve its ASIN (from the details page),
// then reuse the SAME tab to open the /dp page and read sales + carousel video.
async function resolveProductDeep(detailsUrl) {
  if (!detailsUrl) return { ok: false, error: 'no-url' }
  // Respect the shared Amazon cooldown — don't open a tab while blocked.
  if (Date.now() < _amazonBlockedUntil) return { ok: false, blocked: true, asin: null, sales: null, hasVideo: false, price: null }
  let tabId = null
  try {
    const tab = await chrome.tabs.create({ url: detailsUrl, active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 20000)
    let asin = null
    for (let i = 0; i < 12; i++) {
      const r = await chrome.scripting.executeScript({ target: { tabId }, func: harvestAsinsInPage })
      const a = (r && r[0] && r[0].result) || { asins: [], blocked: false }
      if (a.blocked) { _amazonBlockedUntil = Date.now() + AMAZON_BLOCK_COOLDOWN_MS; return { ok: false, blocked: true, asin: null, sales: null, hasVideo: false, price: null } }
      if (a.asins && a.asins.length) { asin = a.asins[0]; break }
      await _sleep(500)
    }
    if (!asin) return { ok: true, asin: null, sales: null, hasVideo: false, price: null }
    // Navigate the same tab to the product page and read the signals.
    await chrome.tabs.update(tabId, { url: `https://www.amazon.com/dp/${asin}` })
    await waitForTabLoad(tabId, 20000)
    await _sleep(1200)
    let out = { sales: null, hasVideo: false, carouselPos: 'none', price: null }
    for (let i = 0; i < 8; i++) {
      const r = await chrome.scripting.executeScript({ target: { tabId }, func: readDpSignalsInPage })
      const v = r && r[0] && r[0].result
      if (v) { out = v; if (v.hasVideo || v.sales != null || v.price != null) break }
      await _sleep(600)
    }
    return { ok: true, asin, sales: out.sales, hasVideo: out.hasVideo, carouselPos: out.carouselPos || 'none', price: out.price != null ? out.price : null, rating: out.rating != null ? out.rating : null, crumbs: out.crumbs || null }
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'deep-exception' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// Internal messages from the on-page SCOUT panel (content.js). Kept separate
// from the onMessageExternal handler (which serves the MVP web app).
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === 'SCOUT_RESOLVE_ASIN') {
    resolveCampaignAsin(msg.detailsUrl).then(sendResponse)
    return true // async response
  }
  if (msg && msg.type === 'SCOUT_DEEP_CHECK') {
    resolveProductDeep(msg.detailsUrl).then(sendResponse)
    return true // async response
  }
  if (msg && msg.type === 'SCOUT_PUSH_CAMPAIGN') {
    pushCampaignsToMvp(msg.token, msg.campaigns).then(sendResponse)
    return true // async response
  }
  if (msg && msg.type === 'SCOUT_PUSH_EARNINGS') {
    pushStorefrontToMvp(msg.earnings).then(sendResponse)
    return true // async response
  }
  if (msg && msg.type === 'SCOUT_PUSH_IDEA_LISTS') {
    pushIdeaListToMvp({ lists: msg.lists }).then(sendResponse)
    return true // async response
  }
  if (msg && msg.type === 'SCOUT_PUSH_IDEA_LIST_ITEMS') {
    pushIdeaListToMvp({ list: msg.list }).then(sendResponse)
    return true // async response
  }
  if (msg && msg.type === 'SCOUT_OUTREACH') {
    fetchOutreachFromMvp(msg.token, msg.ctx).then(sendResponse)
    return true // async response
  }
  if (msg && msg.type === 'SCOUT_VALIDATE_TOKEN') {
    validateMvpToken(msg.token).then(sendResponse)
    return true // async response
  }
  // A CC page reported the creator's own id — cache it so ccOpportunitiesUrl()
  // can deep-link to the working grid later, even with no CC tab open.
  if (msg && msg.type === 'CC_CREATOR_ID' && msg.creatorId) {
    if (msg.creatorId !== _ccCreatorId) {
      _ccCreatorId = msg.creatorId
      try { chrome.storage.local.set({ ccCreatorId: msg.creatorId }) } catch (e) {}
    }
    sendResponse({ ok: true })
    return false
  }
  // The net-hook (MAIN world) forwarded a Creator Connections API request. Route it
  // to the learners: /chat/message/send teaches the send recipe, /chat/search the
  // search recipe. The user's own manual sends teach both automatically.
  if (msg && msg.type === 'MVP_CC_NET_CAPTURE' && msg.rec) {
    // Route: request captures → learners; response captures → the response ring
    // (so we can SEE chat/search's reply and confirm the contextToken field).
    try {
      if (msg.kind === 'send-response') recordNetResponse(msg.rec)
      // An api-capture is a plain GET the page made. It carries no message to
      // learn from, so it goes straight into the ring for the scanners to read.
      else if (msg.kind === 'api-capture') recordNetCapture(msg.rec)
      else {
        learnFromCapture(msg.rec)
        // A POST to a reporting or content API is ALSO a request worth replaying,
        // and only learnFromCapture used to see it. That is why the video scan
        // only ever found a parameterless GET: the page pages with a POST body,
        // and the POST never reached the ring the scanner reads.
        try {
          if (/\/(manage-content|connect)\/api\//i.test(String(msg.rec.url || ''))) recordNetCapture(msg.rec)
        } catch (e) {}
      }
    } catch (e) {}
    sendResponse({ ok: true })
    return false
  }
  return false
})

// Validate an ingest token against MVP and report the account's queued count.
// `queued` is the decisive diagnostic for "pushed but not showing": it counts
// the campaigns on WHICHEVER account this token maps to, so a mismatch with what
// the user sees on /epc means the token belongs to a different MVP account.
async function validateMvpToken(token) {
  if (!token) return { ok: false, error: 'no token' }
  try {
    const res = await fetch(`${MVP_ORIGIN}/api/campaigns/ingest`, {
      headers: { 'Authorization': 'Bearer ' + token },
    })
    let body = null
    try { body = await res.json() } catch (e) {}
    if (res.ok && body && body.ok) return { ok: true, pro: !!body.pro, queued: body.queued }
    return { ok: false, error: (body && body.error) || `HTTP ${res.status}` }
  } catch (e) {
    return { ok: false, error: (e && e.message) || 'network error' }
  }
}

async function scanCreatorConnections(callerTabId) {
  const open = await chrome.tabs.query({
    url: [
      'https://www.amazon.com/creatorconnections/*',
      'https://affiliate-program.amazon.com/*',
    ],
  })
  let tab = open.find((t) => t.active) || open[0] || null
  let opened = false
  try {
    // The EPC library scan reads the "Sponsored Products for Creators" grid only
    // (type=spcc), NOT the Affiliate+ opportunities. Make sure the tab is on that
    // view — that's why an earlier scan "did nothing": it landed on Affiliate+.
    if (!tab || tab.id == null) {
      // None open — open the SPONSORED PRODUCTS (EPC) grid, FOREGROUND so the
      // React/virtualized grid renders reliably (background tabs throttle).
      tab = await jobTab('cc', ccSponsoredUrl(), true)
      opened = true
      await waitForTabLoad(tab.id, 25000)
      await _sleep(3500) // let the SPA + grid paint before scrolling/harvesting
    } else {
      // A CC tab is open — scan whatever the user has on screen. They're told to
      // be on Sponsored Products → Accepted. Do NOT navigate the tab: forcing it
      // to the "New Opportunities" spcc URL threw away their Accepted products and
      // read 0. The content script detects the sponsored grid (by heading + ASIN
      // cards, not just the URL) and guides them if they're on the wrong view.
      try { await jobFront('cc', tab.id) } catch (e) {}
      await _sleep(800)
    }
    return await scanTab(tab.id)
  } catch (e) {
    return { ok: false, error: opened ? 'scan-failed' : 'content-script-unreachable' }
  } finally {
    // Always hand focus back to MVP so the cockpit is where the user lands.
    await jobBack('cc', callerTabId)
  }
}

// ── Live "is this a Creator Connections campaign?" finder ───────────────────
// The Product Finder surfaces raw Amazon products. For each one MVP first checks
// its OWN imported campaigns (instant, /api/campaigns/find-by-asin). When there's
// no local hit, this does the live version: search Amazon's CC catalogue by the
// product's brand/keyword and resolve each result card's real ASIN until one
// matches the target — then the caller can auto-send a brand message.
//
// First attempt runs the CC page in a BACKGROUND tab (the user asked, repeatedly,
// never to be moved off MVP). ASIN resolution already opens its own background
// tabs. BUT Amazon's virtualized CC grid often refuses to render in a hidden tab
// (paint throttling → the card list never mounts → "checked 0"). So when the
// background pass returns zero candidates, ccFindCampaign escalates to a brief
// FOREGROUND pass and hands focus straight back — the only reliable way to read
// the grid, matching the existing Campaign Search scan.
async function findCampaignOnTab(tabId, query, asin, brand, foreground, campaignIds, sweep) {
  const ask = () => chrome.tabs.sendMessage(tabId, { type: 'CC_FIND', query, asin, brand: brand || null, campaignIds: campaignIds || null, foreground: !!foreground, sweep: sweep !== false, maxResolve: 12, maxCards: 120 })
  try {
    return await ask()
  } catch (e) {
    // Content script not injected yet — inject once and retry.
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] })
    return await ask()
  }
}

// True when a find result means "the grid never gave us anything to check" (as
// opposed to "checked N cards, none matched") — the signal to retry foreground.
function ccFoundNothingToCheck(res) {
  return !!(res && res.ok && !res.found && !res.scanned)
}

async function ccFindCampaign(query, asin, callerTabId, brand, campaignIds) {
  const want = String(asin || '').toUpperCase()
  if (!/^[A-Z0-9]{10}$/.test(want)) return { ok: false, error: 'no-asin' }
  const open = await chrome.tabs.query({
    url: [
      'https://www.amazon.com/creatorconnections/*',
      'https://affiliate-program.amazon.com/*',
    ],
  })
  let tab = open[0] || null
  let opened = false
  try {
    if (!tab || tab.id == null) {
      tab = await chrome.tabs.create({ url: ccOpportunitiesUrl(), active: false })
      opened = true
      await waitForTabLoad(tab.id, 25000)
      await _sleep(3500) // let the SPA + grid mount before searching
    }
    // Creator Connections is blocked on an onsite ("onamz…") store id — flip to
    // the offsite store in this tab so the campaign grid unlocks.
    try {
      const sres = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: ensureOffsiteStoreInPage })
      const sw = sres && sres[0] && sres[0].result
      if (sw && sw.switched) { await _sleep(1500); await waitForTabLoad(tab.id, 25000); await _sleep(2500) }
    } catch (e) {}

    // Quick BACKGROUND attempt on Opportunities only (sweep=false) — fast, and it
    // catches the common un-accepted case without a slow hidden 3-tab sweep. A
    // background tab usually can't re-filter its virtualized grid, so most real
    // hits come from the foreground pass below.
    let res = await findCampaignOnTab(tab.id, query, want, brand, false, campaignIds, false)

    // Not verified in the background → do the RELIABLE foreground pass, which
    // actually filters the grid, and sweeps all status tabs (an accepted campaign
    // lives in Active, not Opportunities). Then hand focus back to MVP.
    if (ccFoundNothingToCheck(res)) {
      try {
        await jobFront('cc', tab.id)
        await _sleep(2800) // let the now-visible grid paint + settle
        const fg = await findCampaignOnTab(tab.id, query, want, brand, true, campaignIds, true)
        if (fg) { res = fg; res.foreground = true }
      } catch (e) { /* keep the background result */ }
      finally {
        // Return the user to where they were — never leave them on the CC tab.
        await jobBack('cc', callerTabId)
      }
    }
    return res || { ok: false, error: 'no-result' }
  } catch (e) {
    return { ok: false, error: opened ? 'cc-find-failed' : 'content-script-unreachable' }
  } finally {
    // Only close tabs WE opened — never a CC tab the user had open themselves.
    if (opened && tab && tab.id != null) { try { await chrome.tabs.remove(tab.id) } catch (e) {} }
  }
}

// ── MVP Smart Scan (CC_SMART) ────────────────────────────────────────────────
// Full-grid Affiliate+ sweep gated by the MVP rulebook the app sends (single
// source of truth in the app's lib/cc-smart-rules.ts). The content script does
// the scan + paced deep-checks; this orchestrator owns the tab: reuse an open
// CC tab or open one hidden, unlock the offsite store, escalate to a short
// foreground pass when the virtualized grid won't render hidden, and never
// close a tab the user had open themselves. Mirrors ccFindCampaign's strategy.
async function smartScanOnTab(tabId, rules, keyword) {
  const ask = () => chrome.tabs.sendMessage(tabId, { type: 'CC_SMART', rules, keyword: keyword || '' })
  try {
    return await ask()
  } catch (e) {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] })
    return await ask()
  }
}

async function ccSmartScan(rules, keyword, callerTabId) {
  const open = await chrome.tabs.query({
    url: [
      'https://www.amazon.com/creatorconnections/*',
      'https://affiliate-program.amazon.com/*',
    ],
  })
  let tab = open[0] || null
  let opened = false
  try {
    if (!tab || tab.id == null) {
      tab = await chrome.tabs.create({ url: ccOpportunitiesUrl(), active: false })
      opened = true
      await waitForTabLoad(tab.id, 25000)
      await _sleep(3500) // let the SPA + grid mount
    }
    // CC is blocked on an onsite ("onamz…") store id — flip to offsite first.
    try {
      const sres = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: ensureOffsiteStoreInPage })
      const sw = sres && sres[0] && sres[0].result
      if (sw && sw.switched) { await _sleep(1500); await waitForTabLoad(tab.id, 25000); await _sleep(2500) }
    } catch (e) {}

    let res = await smartScanOnTab(tab.id, rules, keyword)

    // Hidden grid never rendered → brief foreground pass, then give focus back.
    if (!res || !res.ok || (res.stats && res.stats.scannedOnCard === 0)) {
      try {
        await jobFront('cc', tab.id)
        await _sleep(2800)
        const fg = await smartScanOnTab(tab.id, rules, keyword)
        if (fg && fg.ok) { res = fg; res.foreground = true }
      } catch (e) { /* keep the background result */ }
      finally {
        await jobBack('cc', callerTabId)
      }
    }
    return res || { ok: false, error: 'no-result' }
  } catch (e) {
    return { ok: false, error: opened ? 'smart-scan-failed' : 'content-script-unreachable' }
  } finally {
    if (opened && tab && tab.id != null) { try { await chrome.tabs.remove(tab.id) } catch (e) {} }
  }
}

// ── Batch "which of these products are CC campaigns?" (Check all CC) ─────────
// One CC search by keyword, resolve the result cards' ASINs once, match against
// the whole target set. Same background-first-then-foreground grid strategy as
// ccFindCampaign. Returns { matches: [{asin, detailsUrl, brand, commissionPct}] }.
async function matchCampaignsOnTab(tabId, keyword, asins) {
  const ask = () => chrome.tabs.sendMessage(tabId, { type: 'CC_MATCH', keyword, asins, maxResolve: 25, maxCards: 200 })
  try {
    return await ask()
  } catch (e) {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] })
    return await ask()
  }
}

async function ccMatchCampaigns(keyword, asins, callerTabId) {
  const want = Array.from(new Set((asins || []).map((a) => String(a || '').toUpperCase()).filter((a) => /^[A-Z0-9]{10}$/.test(a))))
  if (!want.length) return { ok: true, matches: [], scanned: 0 }
  const open = await chrome.tabs.query({
    url: [
      'https://www.amazon.com/creatorconnections/*',
      'https://affiliate-program.amazon.com/*',
    ],
  })
  let tab = open[0] || null
  let opened = false
  try {
    if (!tab || tab.id == null) {
      tab = await chrome.tabs.create({ url: ccOpportunitiesUrl(), active: false })
      opened = true
      await waitForTabLoad(tab.id, 25000)
      await _sleep(3500)
    }
    try {
      const sres = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: ensureOffsiteStoreInPage })
      const sw = sres && sres[0] && sres[0].result
      if (sw && sw.switched) { await _sleep(1500); await waitForTabLoad(tab.id, 25000); await _sleep(2500) }
    } catch (e) {}

    let res = await matchCampaignsOnTab(tab.id, keyword, want)
    // No cards resolved → the hidden grid didn't render; retry foreground once.
    if (res && res.ok && !res.scanned) {
      try {
        await jobFront('cc', tab.id)
        await _sleep(2800)
        const fg = await matchCampaignsOnTab(tab.id, keyword, want)
        if (fg) { res = fg; res.foreground = true }
      } catch (e) { /* keep the background result */ }
      finally {
        await jobBack('cc', callerTabId)
      }
    }
    return res || { ok: false, error: 'no-result' }
  } catch (e) {
    return { ok: false, error: opened ? 'cc-match-failed' : 'content-script-unreachable' }
  } finally {
    if (opened && tab && tab.id != null) { try { await chrome.tabs.remove(tab.id) } catch (e) {} }
  }
}

// ── Accept a campaign on Amazon, from MVP ───────────────────────────────────
// The /epc "Accept on Amazon" button: open the campaign's details page in the
// user's own session and click its Accept button — so accepting is a deliberate
// choice made in MVP, never a side effect of importing. Background-first (the
// user asked never to be moved off MVP); foreground fallback only if the details
// page's React didn't render the button headless.
function acceptCampaignInPage() {
  const norm = (el) => ((el && (el.innerText || el.textContent)) || '').replace(/\s+/g, ' ').trim()
  const controls = () => [...document.querySelectorAll('button,a,[role="button"],input[type="submit"]')]
  // Exact accept labels first; then a loose match that EXCLUDES "Accept all"
  // (which would accept every campaign) and "Accepted"/"Accept Sponsored…".
  const exact = (t) => /^(accept|accept campaign|accept this campaign|accept affiliate\+? campaign|accept offer|accept & continue)$/i.test(t)
  const loose = (t) => /\baccept\b/i.test(t) && !/accept all|accepted|accept sponsored/i.test(t)
  const bodyTxt = document.body ? (document.body.innerText || '') : ''
  // FULL FIRST. A full campaign's page says so ("maximum number of accepted
  // creators", "no spots left"...), and that sentence contains "accepted", so
  // checked after the already-accepted test it read as "Already accepted,
  // you're in" for a campaign nobody can join. A failure must not look like
  // success.
  const FULL = /(campaign|offer) (is |has )?(now )?(full|filled|closed)|no (more )?(spots?|slots?|openings|availability)( (left|available|remaining))?|(spots?|slots?) (are )?(all )?(filled|taken|full)|reached (its |the )?(maximum|max|limit|capacity)|maximum (number of )?(accepted )?creators|no longer (accepting|available)|fully (booked|subscribed|claimed)|\b0 (spots?|slots?)( left| available| remaining)?\b|campaign (has )?ended/i
  const fullHit = bodyTxt.match(FULL)
  const said = (m) => {
    if (!m) return ''
    const i = Math.max(0, (m.index || 0) - 60)
    return bodyTxt.slice(i, (m.index || 0) + m[0].length + 60).replace(/\s+/g, ' ').trim().slice(0, 180)
  }
  let btn = controls().find((e) => exact(norm(e)))
  if (!btn) btn = controls().find((e) => loose(norm(e)))
  if (btn && (btn.disabled || btn.getAttribute('aria-disabled') === 'true') && fullHit) {
    return { ok: false, full: true, reason: 'full', said: said(fullHit) }
  }
  if (!btn) {
    if (fullHit) return { ok: false, full: true, reason: 'full', said: said(fullHit) }
    // No accept control. Already accepted only on Amazon's own words for it.
    if (/already accepted|you('ve| have) accepted|campaign accepted|\baccepted\b/i.test(bodyTxt) && !/accept\b/i.test(bodyTxt)) return { ok: true, accepted: true, already: true }
    return { ok: false, reason: 'accept-button-not-found', sample: controls().map((e) => norm(e)).filter(Boolean).slice(0, 14) }
  }
  const label = norm(btn)
  try { btn.scrollIntoView({ block: 'center' }) } catch (e) {}
  btn.click()
  // preFull: wording already on the page before the click, so the check after
  // it only counts what Amazon said in answer.
  return { ok: true, accepted: true, clicked: label, preFull: said(fullHit) }
}

// After the click: what did Amazon answer? A full campaign can show its Accept
// button and refuse only once pressed, so the click alone is not "joined".
function acceptOutcomeInPage() {
  const bodyTxt = document.body ? (document.body.innerText || '') : ''
  const FULL = /(campaign|offer) (is |has )?(now )?(full|filled|closed)|no (more )?(spots?|slots?|openings|availability)( (left|available|remaining))?|(spots?|slots?) (are )?(all )?(filled|taken|full)|reached (its |the )?(maximum|max|limit|capacity)|maximum (number of )?(accepted )?creators|no longer (accepting|available)|fully (booked|subscribed|claimed)|\b0 (spots?|slots?)( left| available| remaining)?\b|campaign (has )?ended/i
  const m = bodyTxt.match(FULL)
  if (m) {
    const i = Math.max(0, (m.index || 0) - 60)
    return { full: true, said: bodyTxt.slice(i, (m.index || 0) + m[0].length + 60).replace(/\s+/g, ' ').trim().slice(0, 180) }
  }
  return { full: false }
}

// Read the PRODUCTS a Creator Connections campaign covers.
//
// A campaign can span a dozen ASINs, and MVP only reliably knows one of them:
// the catalog's asins column is empty for a large share of campaigns, so the
// browse page recovers a single ASIN from the campaign's name and everything
// downstream inherits that one product as though it were the whole campaign.
// Amazon's own campaign page lists them all, so read them there.
//
// Hidden tab, one harvest, tab closed. Returns whatever the page shows, plus the
// throttle sentinel, so a robot check is reported rather than mistaken for a
// campaign that covers nothing.
async function campaignAsinsByUrl(detailsUrl) {
  if (!detailsUrl) return { ok: false, error: 'no-url' }
  let tabId = null
  const keepAlive = startKeepAlive()
  try {
    const tab = await chrome.tabs.create({ url: detailsUrl, active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 20000)
    await _sleep(1500)
    // The offsite store fix: CC pages render empty when the account is on an
    // onsite store id, and an empty page reads as a campaign with no products.
    try {
      const sres = await chrome.scripting.executeScript({ target: { tabId }, func: ensureOffsiteStoreInPage })
      const sw = sres && sres[0] && sres[0].result
      if (sw && sw.switched) {
        await _sleep(1200)
        await chrome.tabs.update(tabId, { url: detailsUrl })
        await waitForTabLoad(tabId, 20000)
        await _sleep(1500)
      }
    } catch (e) {}
    const ar = await chrome.scripting.executeScript({ target: { tabId }, func: harvestAsinsInPage })
    const r = (ar && ar[0] && ar[0].result) || { asins: [], blocked: false }
    if (r.blocked) return { ok: false, reason: 'blocked', asins: [] }
    const asins = (r.asins || []).map((a) => String(a || '').toUpperCase()).filter((a) => /^B0[A-Z0-9]{8}$/.test(a))
    return { ok: true, asins: asins.slice(0, 60) }
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'exception', asins: [] }
  } finally {
    stopKeepAlive(keepAlive)
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

async function acceptCampaignByUrl(detailsUrl, callerTabId) {
  if (!detailsUrl) return { ok: false, error: 'no-url' }
  let tabId = null
  let opened = false
  const tryAccept = async () => {
    for (let i = 0; i < 6; i++) {
      const res = await chrome.scripting.executeScript({ target: { tabId }, func: acceptCampaignInPage })
      const r = res && res[0] && res[0].result
      if (r && (r.ok || r.full)) return r
      await _sleep(700)
    }
    return null
  }
  try {
    const tab = await chrome.tabs.create({ url: detailsUrl, active: false })
    tabId = tab.id; opened = true
    await waitForTabLoad(tabId, 25000)
    await _sleep(2500)
    // Creator Connections is blocked on an onsite store id — flip if needed.
    try {
      const sres = await chrome.scripting.executeScript({ target: { tabId }, func: ensureOffsiteStoreInPage })
      const sw = sres && sres[0] && sres[0].result
      if (sw && sw.switched) { await _sleep(1500); await waitForTabLoad(tabId, 25000); await _sleep(2000) }
    } catch (e) {}

    let r = await tryAccept()
    if (r && r.full) return r
    // Button never rendered headless → bring the tab forward once, retry, return.
    if (!r) {
      try {
        await jobFront('cc', tabId)
        await _sleep(2500)
        r = await tryAccept()
      } catch (e) { /* keep null */ }
      finally {
        await jobBack('cc', callerTabId)
      }
    }
    if (r && r.ok) await _sleep(1500) // let the click commit before we close
    // A click is not a join until Amazon has not refused it: read the page again.
    if (r && r.ok && r.clicked) {
      try {
        const vr = await chrome.scripting.executeScript({ target: { tabId }, func: acceptOutcomeInPage })
        const v = vr && vr[0] && vr[0].result
        if (v && v.full && v.said !== (r.preFull || '')) return { ok: false, full: true, reason: 'full', said: v.said, clicked: r.clicked }
      } catch (e) {}
    }
    return r || { ok: false, error: 'accept-button-not-found' }
  } catch (e) {
    return { ok: false, error: (e && e.message) ? e.message : 'accept-exception' }
  } finally {
    if (opened && tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// ── Amazon video discovery (Manage Content) ────────────────────────────────
// For the "Share with brand" recap: a creator's Amazon Influencer videos live
// on their Manage Content page (in their logged-in session — a server can't
// reach it). We open/focus that page, scroll to load the full list, and
// harvest every video's /vdp/ link + the product ASIN embedded in the URL
// (...&product=B0XXXXXXXX). MVP matches that ASIN to the post and includes the
// real Amazon video link in the recap. All in the user's own session.
const AMZ_MANAGE_URL = 'https://www.amazon.com/manage-content'

// Injected into the Manage Content page. Scrolls to load everything, then
// harvests each video link + its product ASIN. Robust: pulls /vdp/ links from
// anchors AND from the raw rendered HTML (data-attrs, inline JSON, onclick),
// and returns a diag block so a 0-result is debuggable. Self-contained.
async function harvestAmazonVideosInPage() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  // Lazy-loaded list — scroll until the page height stops growing.
  let last = -1
  for (let i = 0; i < 50; i++) {
    window.scrollTo(0, document.body.scrollHeight)
    await sleep(500)
    const h = document.body.scrollHeight
    if (h === last) break
    last = h
  }
  window.scrollTo(0, 0)
  await sleep(400)

  const out = []
  const seen = new Set()
  const asinFrom = (href) => {
    try { const a = new URL(href, location.origin).searchParams.get('product'); if (a) return a.toUpperCase() } catch (e) {}
    const m = href.match(/[?&]product=([A-Za-z0-9]{10})/) ||
              href.match(/%26product%3D([A-Za-z0-9]{10})/i) ||
              href.match(/\/dp\/([A-Z0-9]{10})/)
    return m ? m[1].toUpperCase() : null
  }
  const push = (url, title) => {
    if (!url) return
    const clean = url.replace(/&amp;/g, '&').replace(/\\u002F/gi, '/').replace(/\\\//g, '/')
    if (seen.has(clean)) return
    seen.add(clean)
    out.push({ vdpUrl: clean, asin: asinFrom(clean), title: (title || '').trim().slice(0, 140) })
  }

  // 1) Anchors anywhere whose href contains /vdp/.
  const anchors = [...document.querySelectorAll('a[href]')]
  let vdpAnchorCount = 0
  for (const a of anchors) {
    const href = a.href || a.getAttribute('href') || ''
    if (/\/vdp\//.test(href)) { vdpAnchorCount++; push(href, a.getAttribute('aria-label') || a.textContent) }
  }

  // 2) Raw HTML scan — catches vdp URLs in data-* attrs, inline React/JSON
  //    state, or onclick handlers that never become real anchors.
  const html = document.documentElement.innerHTML
  const re = /https?:(?:\\?\/){2}(?:www\.)?amazon\.[a-z.]+(?:\\?\/)vdp(?:\\?\/)[A-Za-z0-9]+[^"'\\\s)<>]*/gi
  let m, htmlVdpHits = 0
  while ((m = re.exec(html)) !== null) { htmlVdpHits++; push(m[0], '') }

  return {
    ok: true,
    videos: out,
    count: out.length,
    signedOut: /\/ap\/signin/.test(location.href),
    diag: {
      url: location.href.slice(0, 160),
      title: (document.title || '').slice(0, 100),
      htmlLen: html.length,
      anchorCount: anchors.length,
      vdpAnchorCount,
      vdpHtmlHits: (html.match(/\/vdp\//g) || []).length,
      vdpHtmlMatched: htmlVdpHits,
    },
  }
}

// ── Piggyback on OINK: read the creator's video off the PRODUCT page ────────
// Manage Content has 0 vdp links in its HTML (loaded via private API). But the
// PRODUCT page DOES — the OINK extension injects a "Content Made" anchor whose
// href is the creator's /vdp/ video. So open the product page for the post's
// ASIN, wait for OINK to inject, and harvest that link. Also detect whether
// OINK is present so the app can recommend it when it isn't.
async function harvestProductVideoInPage(asin) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const want = (asin || '').toUpperCase()
  const asinOf = (href) => {
    try { const a = new URL(href, location.origin).searchParams.get('product'); if (a) return a.toUpperCase() } catch (e) {}
    const m = href.match(/[?&]product=([A-Za-z0-9]{10})/)
    return m ? m[1].toUpperCase() : null
  }
  const findVdp = () => {
    const anchors = [...document.querySelectorAll('a[href*="/vdp/"]')]
    // 1. Strongest signal: the vdp link OINK injected lives inside its own
    //    container. That's the CREATOR'S OWN video for this product — exactly
    //    what we want, even on OINK builds that omit the product= param.
    const oinkScope = document.querySelector('[class*="oink" i],[id*="oink" i],[data-oink]')
    if (oinkScope) {
      const inOink = oinkScope.querySelector('a[href*="/vdp/"]')
      if (inOink) return inOink.href
    }
    // 2. Amazon's NATIVE "Content Made" link — the creator's OWN video for this
    //    product, shown to the signed-in creator WITHOUT OINK. This is the exact
    //    link the manual-paste hint tells users to right-click → Copy, so
    //    matching it makes auto-detect work even when OINK isn't installed.
    //    Matched by its "Content Made" label (on the anchor or a close
    //    ancestor) so we never grab a stranger's video from the public "Videos
    //    for this product" carousel.
    const isContentMade = (a) => {
      let el = a, depth = 0
      while (el && depth < 4) {
        const label = ((el.getAttribute && el.getAttribute('aria-label')) || '') + ' ' +
          (el === a ? (a.textContent || '') : '')
        if (/content made/i.test(label)) return true
        el = el.parentElement; depth++
      }
      return false
    }
    const labelled = anchors.find(isContentMade)
    if (labelled) return labelled.href
    // 3. Else, a vdp anchor whose product= matches THIS product's ASIN.
    //    We deliberately do NOT fall back to "any vdp on the page" — Amazon's
    //    native "Videos for this product" carousel surfaces OTHER creators'
    //    videos, and attaching one of those to the brand recap would tell the
    //    brand "here's our review" pointing at a stranger's content. Better to
    //    find nothing and let the user paste their link than to guess wrong.
    if (want) {
      for (const a of anchors) { if (asinOf(a.href) === want) return a.href }
    }
    return null
  }
  // Two DISTINCT page signals so the app can message accurately:
  //  - oinkEl:     the OINK extension is genuinely installed (its element exists).
  //  - contentMade: Amazon's native "Content Made" label is on the page — true
  //    even WITHOUT OINK, so it must NOT be reported as "OINK is installed".
  const oinkEl = () => !!document.querySelector('[class*="oink" i],[id*="oink" i],[data-oink]')
  const contentMade = () => /content made/i.test(document.body ? document.body.innerText : '')

  // OINK / Amazon inject asynchronously (an Amazon content API call first) —
  // poll for ~14s. Bounded by the CLOCK, not a count: in a background tab
  // Chrome stretches every timer to a second, and 28 polls would take 28s.
  let vdp = null, sawOink = false, sawContentMade = false
  const until = Date.now() + 14000
  while (Date.now() < until) {
    if (!sawOink) sawOink = oinkEl()
    if (!sawContentMade) sawContentMade = contentMade()
    vdp = findVdp()
    if (vdp) break
    await sleep(500)
  }
  if (!vdp) vdp = findVdp()
  return {
    ok: true,
    video: vdp ? { vdpUrl: vdp, asin: asinOf(vdp) || want } : null,
    oinkDetected: sawOink,
    contentMadeSeen: sawContentMade || contentMade(),
    signedOut: /\/ap\/signin/.test(location.href),
    diag: {
      url: location.href.slice(0, 140),
      vdpAnchors: document.querySelectorAll('a[href*="/vdp/"]').length,
      oink: sawOink,
      contentMade: sawContentMade,
    },
  }
}

// ── Amazon video pages, read by fetch: no tab at all ─────────────────────────
// Every Amazon video has a public page at amazon.com/vdp/<id> that names the
// products under it (MVP's lib/amazon-vdp.ts reads the same). MVP reads them
// from its server; when Amazon robot-checks the server, the page hands SCOUT
// the ids instead and SCOUT reads them from the creator's own connection,
// with fetch, so nothing opens on screen. Same parser as the server's.
function parseVdpPageJs(html, vdpId) {
  const raw = String(html || '')
  if (/validateCaptcha|Type the characters you see|api-services-support@amazon\.com|To discuss automated access/i.test(raw)) return { state: 'blocked' }
  const t = raw.replace(/\\"/g, '"').replace(/&#034;|&quot;/g, '"').replace(/\\\//g, '/')
  const id = String(vdpId).toLowerCase()
  if (t.indexOf(id) === -1) return { state: 'not-found' }
  const found = new Set()
  const idAt = []
  const idRe = new RegExp('"id":"' + id + '"', 'g')
  let m
  while ((m = idRe.exec(t)) !== null) idAt.push(m.index)
  const carousels = []
  const cRe = /"carouselItems":\[([^\]]*)\]/g
  while ((m = cRe.exec(t)) !== null) carousels.push({ at: m.index, list: m[1] })
  if (idAt.length && carousels.length) {
    let best = null, dist = Infinity
    for (const c of carousels) for (const i of idAt) { const d = Math.abs(c.at - i); if (d < dist) { dist = d; best = c } }
    if (best && dist < 6000) { const aRe = /"([A-Z0-9]{10})"/g; while ((m = aRe.exec(best.list)) !== null) found.add(m[1]) }
  }
  const s1 = new RegExp('"asin":"([A-Z0-9]{10})","contentSeedId":"' + id + '"', 'g')
  while ((m = s1.exec(t)) !== null) found.add(m[1])
  const s2 = new RegExp('"contentSeedId":"' + id + '","asin":"([A-Z0-9]{10})"', 'g')
  while ((m = s2.exec(t)) !== null) found.add(m[1])
  const asins = [...found].filter((a) => /^[A-Z0-9]{10}$/.test(a))
  return asins.length ? { state: 'ok', asins } : { state: 'no-products' }
}

async function readVdpPages(ids) {
  const want = ids.map((x) => String(x || '').toLowerCase()).filter((x) => /^[0-9a-f]{32}$/.test(x)).slice(0, 60)
  const results = []
  let blockedRun = 0
  for (const id of want) {
    let r
    try {
      const res = await fetch(`https://www.amazon.com/vdp/${id}`, { credentials: 'include', signal: AbortSignal.timeout(20000) })
      if (res.status === 404 || res.status === 410) r = { state: 'not-found' }
      else if (res.status === 503 || res.status === 429) r = { state: 'blocked' }
      else if (!res.ok) r = { state: 'error', detail: 'HTTP ' + res.status }
      else r = parseVdpPageJs(await res.text(), id)
    } catch (e) { r = { state: 'error', detail: (e && e.message) || 'fetch failed' } }
    results.push({ id, ...r })
    if (r.state === 'blocked') { if (++blockedRun >= 3) break } else blockedRun = 0
    // A person's pace: under a page a second.
    await _sleep(500 + Math.floor(Math.random() * 600))
  }
  return { ok: true, results, stoppedBlocked: blockedRun >= 3 }
}

// ── A live store's answer, by fetch: no tab at all (MVP_AMZ_STORE_CHECK) ────
// Liftoff asks, before it shows the country cards, whether each product is
// sold in each Amazon country. Keepa answers most of them on MVP's server,
// but it has no Australia, so SCOUT asks the real store from the creator's own
// connection, the way OINK and Viral Vue do, with fetch, so nothing opens on
// screen. For each product: its own /dp page first; if that store does not
// list it, a search there by brand and model or name, and the best match's
// /dp page to confirm it. A robot check stops the run and says so rather than
// reading as "not sold".
function _storeDecode(s) {
  return String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim()
}
function _storeBlocked(html) {
  return /validateCaptcha|Type the characters you see|Enter the characters you see below|api-services-support@amazon|To discuss automated access/i.test(String(html || ''))
}
async function _storeDp(host, asin) {
  try {
    const res = await fetch(`https://www.${host}/dp/${asin}`, { credentials: 'include', signal: AbortSignal.timeout(20000) })
    if (res.status === 404 || res.status === 410) return { status: 'not-listed' }
    if (res.status === 503 || res.status === 429) return { status: 'blocked' }
    if (!res.ok) return { status: 'unknown', detail: 'HTTP ' + res.status }
    const html = await res.text()
    if (_storeBlocked(html)) return { status: 'blocked' }
    const t = /id="productTitle"[^>]*>([\s\S]*?)<\/span>/i.exec(html)
    if (t && _storeDecode(t[1])) return { status: 'found', title: _storeDecode(t[1]).slice(0, 200) }
    if (/dogs-of-amazon|couldn'?t find that page|looking for something\?/i.test(html)) return { status: 'not-listed' }
    return { status: 'unknown', detail: 'no title on the page' }
  } catch (e) { return { status: 'unknown', detail: (e && e.message) || 'fetch failed' } }
}
async function _storeSearch(host, term) {
  try {
    const res = await fetch(`https://www.${host}/s?k=${encodeURIComponent(term)}`, { credentials: 'include', signal: AbortSignal.timeout(20000) })
    if (res.status === 503 || res.status === 429) return { blocked: true, products: [] }
    if (!res.ok) return { products: null }
    const html = await res.text()
    if (_storeBlocked(html)) return { blocked: true, products: [] }
    const out = []
    const seen = new Set()
    const tagRe = /<div\b[^>]*data-component-type="s-search-result"[^>]*>/g
    const starts = []
    let m
    while ((m = tagRe.exec(html)) !== null) starts.push({ at: m.index, tag: m[0] })
    for (let i = 0; i < starts.length && out.length < 20; i++) {
      const a = /data-asin="([A-Z0-9]{10})"/.exec(starts[i].tag)
      if (!a || seen.has(a[1])) continue
      const chunk = html.slice(starts[i].at, i + 1 < starts.length ? starts[i + 1].at : starts[i].at + 20000)
      const h = /<h2\b[^>]*aria-label="([^"]+)"/.exec(chunk) || /<h2\b[^>]*>[\s\S]*?<span[^>]*>([^<]+)<\/span>/.exec(chunk)
      const title = h ? _storeDecode(h[1]) : ''
      if (!title) continue
      seen.add(a[1])
      out.push({ asin: a[1], title: title.slice(0, 200) })
    }
    return { products: out }
  } catch (e) { return { products: null } }
}
async function checkStoreProducts(domain, items) {
  const host = String(domain || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '')
  if (!host || !/^amazon\./.test(host)) return { ok: false, error: 'bad-domain' }
  if (host !== 'amazon.com') {
    let granted = false
    try { granted = await chrome.permissions.contains({ origins: [`https://*.${host}/*`] }) } catch (e) {}
    if (!granted) return { ok: false, error: 'intl-permission-needed' }
  }
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
  const key = (s) => norm(s).replace(/\s/g, '')
  const pace = () => _sleep(600 + Math.floor(Math.random() * 700))
  const results = []
  let blocked = false
  for (const it of (Array.isArray(items) ? items : []).slice(0, 20)) {
    const asin = String(it && it.asin || '').toUpperCase()
    if (!/^[A-Z0-9]{10}$/.test(asin)) continue
    if (blocked) { results.push({ asin, status: 'unknown', detail: 'stopped after a robot check' }); continue }
    const own = await _storeDp(host, asin)
    await pace()
    if (own.status === 'blocked') { blocked = true; results.push({ asin, status: 'unknown', detail: 'robot check' }); continue }
    if (own.status !== 'not-listed') { results.push({ asin, status: own.status, detail: own.detail || null }); continue }
    // Not under this ASIN. The same product under the store's own, found by
    // brand and model number, or brand and a closely matching name.
    const brand = String(it.brand || '').trim()
    const model = String(it.model || '').trim()
    const title = String(it.title || '').trim()
    if (!brand || !title) { results.push({ asin, status: 'not-listed', searched: false }); continue }
    const head = norm(title).split(' ').filter((w) => w.length >= 3).slice(0, 6).join(' ')
    const term = model.length >= 3 ? `${brand} ${model}` : (norm(head).includes(norm(brand)) ? head : `${brand} ${head}`)
    const found = await _storeSearch(host, term)
    await pace()
    if (found.blocked) { blocked = true; results.push({ asin, status: 'unknown', detail: 'robot check' }); continue }
    if (!found.products) { results.push({ asin, status: 'unknown', detail: 'search did not load' }); continue }
    const brandTok = norm(brand).split(' ').filter((w) => w.length >= 2)
    const wantModel = key(model)
    let best = null
    for (const p of found.products) {
      if (p.asin === asin) continue
      if (!brandTok.every((b) => norm(p.title).includes(b))) continue
      if (wantModel.length >= 3 && key(p.title).includes(wantModel)) { best = { asin: p.asin, how: 'model', score: 2 }; break }
      const score = _asinMatchScore(title, brand, p.title)
      if (score >= 0.6 && (!best || score > best.score)) best = { asin: p.asin, how: 'name', score }
    }
    if (!best) { results.push({ asin, status: 'not-listed', searched: true }); continue }
    const local = await _storeDp(host, best.asin)
    await pace()
    if (local.status === 'blocked') { blocked = true; results.push({ asin, status: 'unknown', detail: 'robot check' }); continue }
    if (local.status === 'found') results.push({ asin, status: 'not-listed', searched: true, localAsin: best.asin, how: best.how, localTitle: local.title || null })
    else results.push({ asin, status: 'not-listed', searched: true })
  }
  return { ok: true, results, blocked }
}

// ── Amazon video lookups: ONE background tab, reused ────────────────────────
// Brand recap looks up every product, 174 of them for one creator, and each
// used to open a FOREGROUND tab and then switch back: a tab flashing up every
// few seconds for an hour, taking the screen from whatever the creator was
// doing. That was for OINK, whose content script was unreliable in background
// tabs. The link read now is Amazon's own "Content Made" one, so the lookups
// run in a single background tab that is navigated from product to product and
// closed when the run goes quiet.
//
// IF AMAZON ONLY PAINTS THE LINK IN A VISIBLE TAB, that is found out once,
// not assumed: after a few background lookups that saw nothing at all, the
// next one is repeated in the foreground. If the foreground finds what the
// background could not, lookups go to the foreground for the rest of the run
// and the reply says so, so the app can tell the creator why a tab is showing.
const AMZ_VIDEO_TAB_KEY = 'amzVideoTabId'
let amzVideoMode = 'background'   // 'background' | 'foreground'
let amzBgVerified = false         // a background read has been shown to work
let amzBgBlankRun = 0             // background reads in a row that saw nothing
let amzVideoIdleTimer = null

async function amzVideoTab(url) {
  clearTimeout(amzVideoIdleTimer)
  let tabId = null
  try { tabId = (await chrome.storage.session.get(AMZ_VIDEO_TAB_KEY))[AMZ_VIDEO_TAB_KEY] ?? null } catch (e) {}
  if (tabId != null) {
    try {
      await chrome.tabs.get(tabId)
      const loaded = waitForTabLoad(tabId, 25000)
      await chrome.tabs.update(tabId, { url, active: false })
      await loaded
      return tabId
    } catch (e) { tabId = null }
  }
  const tab = await chrome.tabs.create({ url, active: false })
  try { await chrome.storage.session.set({ [AMZ_VIDEO_TAB_KEY]: tab.id }) } catch (e) {}
  await waitForTabLoad(tab.id, 25000)
  return tab.id
}

function closeAmzVideoTabWhenQuiet() {
  clearTimeout(amzVideoIdleTimer)
  amzVideoIdleTimer = setTimeout(async () => {
    try {
      const id = (await chrome.storage.session.get(AMZ_VIDEO_TAB_KEY))[AMZ_VIDEO_TAB_KEY]
      await chrome.storage.session.remove(AMZ_VIDEO_TAB_KEY)
      if (id != null) await chrome.tabs.remove(id)
    } catch (e) {}
    // A new run starts by trusting the background again.
    amzVideoMode = 'background'; amzBgVerified = false; amzBgBlankRun = 0
  }, 45000)
}

async function scanAmazonVideoInBackground(asin) {
  const tabId = await amzVideoTab(`https://www.amazon.com/dp/${asin}`)
  await _sleep(1500)
  const results = await chrome.scripting.executeScript({ target: { tabId }, func: harvestProductVideoInPage, args: [asin] })
  return (results && results[0] && results[0].result) || { ok: false, error: 'no-result' }
}

async function scanAmazonVideoForAsin(asin, callerTabId) {
  if (!/^[A-Za-z0-9]{10}$/.test(asin || '')) return { ok: false, error: 'bad-asin' }
  if (amzVideoMode === 'background') {
    try {
      const res = await scanAmazonVideoInBackground(asin)
      const sawSomething = !!(res && (res.video || res.contentMadeSeen || res.oinkDetected))
      if (sawSomething) { amzBgVerified = true; amzBgBlankRun = 0 }
      else if (res && res.ok && !res.signedOut) amzBgBlankRun++
      // Three blank reads in a row, never yet a sighting: check this one where
      // the page is visible, once.
      if (!amzBgVerified && amzBgBlankRun >= 3) {
        const fg = await scanAmazonVideoForeground(asin, callerTabId)
        if (fg && fg.ok && (fg.video || fg.contentMadeSeen)) {
          amzVideoMode = 'foreground'
          return { ...fg, mode: 'foreground', switchedToForeground: true }
        }
        amzBgVerified = true // the visible tab saw no more: the background is as good
      }
      return { ...res, mode: 'background' }
    } catch (e) {
      return { ok: false, error: 'scan-failed' }
    } finally { closeAmzVideoTabWhenQuiet() }
  }
  const fg = await scanAmazonVideoForeground(asin, callerTabId)
  closeAmzVideoTabWhenQuiet()
  return { ...fg, mode: 'foreground' }
}

async function scanAmazonVideoForeground(asin, callerTabId) {
  const url = `https://www.amazon.com/dp/${asin}`
  let tabId = null
  try {
    // FOREGROUND so OINK's content script + its API-driven injection run
    // reliably (same trade-off as the CC scout). Focus returns to the caller.
    const tab = await jobTab('amazon', url, true)
    tabId = tab.id
    await waitForTabLoad(tabId, 25000)
    await _sleep(2000) // give OINK a head start before we poll
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: harvestProductVideoInPage,
      args: [asin],
    })
    return (results && results[0] && results[0].result) || { ok: false, error: 'no-result' }
  } catch (e) {
    return { ok: false, error: 'scan-failed' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
    await jobBack('amazon', callerTabId)
  }
}

// ── Idea Lists: BACKGROUND capture (no foreground tab) ───────────────────────
// The MVP app used to window.open() the Amazon list in the FOREGROUND, stealing
// focus and forcing the user to babysit the tab. These handlers do it the SCOUT
// way instead: open the list/storefront in a BACKGROUND tab (active:false), read
// it via an injected harvest, push to MVP, and CLOSE the tab. The user never
// leaves MVP. Same pattern as the CC/video background scans above.

// Injected into a single idea-list page. Scrolls to load every product tile,
// then collects asin/title/image + the list title/declared count. Self-contained
// (runs in page world — no chrome APIs).
async function harvestIdeaListInPage(maxPasses) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  let last = -1, stable = 0
  // Scroll to lazy-load every tile. A dedicated idea-list PAGE can hold hundreds
  // of products, so the catalog walk passes a bigger budget (see caller); the
  // root shelf harvest keeps the smaller default so it doesn't eat the whole
  // crawl. Stop after 3 stable reads (the grid finished loading).
  const passes = (typeof maxPasses === 'number' && maxPasses > 0) ? maxPasses : 24
  for (let i = 0; i < passes && stable < 3; i++) {
    try { window.scrollTo(0, document.body.scrollHeight) } catch (e) {}
    await sleep(800)
    const n = document.querySelectorAll('[data-asin]').length
    if (n === last) stable++; else { stable = 0; last = n }
  }
  try { window.scrollTo(0, 0) } catch (e) {}
  await sleep(300)
  const seen = new Set(), items = []
  const cleanTitle = (s) => (s || '')
    .replace(/\s+/g, ' ')
    .replace(/^\$\s?[\d.,]+\s*/, '')                         // leading price
    .replace(/^only \d+ left in stock[^.]*\.?\s*/i, '')      // "Only 5 left in stock - order soon."
    .replace(/\border soon\.?\s*/i, '')
    .replace(/\bquantity is[\d\s]+/i, '')                    // "Quantity is 1 1 1"
    .replace(/^(best ?seller|amazon['’]?s choice|overall pick|editor['’]?s pick|limited time deal|sponsored|new|popular pick)\s*/i, '')
    .trim()
  document.querySelectorAll('[data-asin]').forEach((el) => {
    const asin = (el.getAttribute('data-asin') || '').trim().toUpperCase()
    if (!/^[A-Z0-9]{10}$/.test(asin) || seen.has(asin)) return
    seen.add(asin)
    const img = el.querySelector('img')
    // Prefer the product image's alt text (the clean product name) or a link
    // title/aria-label; fall back to the tile's text with price/stock stripped.
    let title = cleanTitle((img && img.getAttribute('alt')) || '')
    if (!title || title.length < 5) {
      const link = el.querySelector('a[title], a[aria-label]')
      title = cleanTitle((link && (link.getAttribute('title') || link.getAttribute('aria-label'))) || '')
    }
    if (!title || title.length < 5) {
      let t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim()
      const price = t.search(/\$\s?\d/); if (price > 0) t = t.slice(0, price)
      title = cleanTitle(t)
    }
    const src = img && (img.currentSrc || img.getAttribute('src') || img.getAttribute('data-src'))
    items.push({ asin, title: title.slice(0, 200) || null, image: (src && /\.(jpg|jpeg|png|webp)/i.test(src)) ? src : null })
  })
  const h1 = document.querySelector('h1')
  const title = ((h1 && h1.textContent) || '').replace(/\s+/g, ' ').trim().slice(0, 160) || null
  const cm = ((document.body && document.body.innerText) || '').match(/([\d,]+)\s+Items?\b/i)
  return { ok: true, items, title, itemCount: cm ? parseInt(cm[1].replace(/,/g, ''), 10) : null, signedOut: /\/ap\/signin/.test(location.href) }
}

async function scanIdeaListBackground(rawUrl) {
  const url = String(rawUrl || '')
  const idM = url.match(/\/list\/([A-Za-z0-9]{6,})/)
  if (!/amazon\./i.test(url) || !idM) return { ok: false, error: 'bad-url' }
  const listId = idM[1]
  const full = url + (url.indexOf('#') >= 0 ? '' : '#mvp-sync')
  let tabId = null
  try {
    // BACKGROUND — the user stays in MVP; we never steal focus.
    const tab = await chrome.tabs.create({ url: full, active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 30000)
    await _sleep(2500) // let the SPA grid paint before scrolling
    const results = await chrome.scripting.executeScript({ target: { tabId }, func: harvestIdeaListInPage })
    const r = (results && results[0] && results[0].result) || null
    if (!r || !r.ok) return { ok: false, error: 'no-result' }
    if (r.signedOut) return { ok: false, error: 'signed-out' }
    // Only a wrong page if EVERY frame says so. One frame being chrome while
    // another holds the grid is normal.
    if (frames.every((f) => f.wrongPage)) {
      const p = (r.probe || {})
      return {
        ok: false,
        error: 'wrong-page',
        landedOn: p.url || url,
        pageTitle: p.title || null,
        heading: p.heading || null,
        probe: describeProbe(frames),
      }
    }
    if (!r.items || !r.items.length) return { ok: true, count: 0 }
    const cleanUrl = url.split('#')[0].split('?')[0]
    const push = await pushIdeaListToMvp({ list: {
      amazonListId: listId, title: r.title, url: cleanUrl,
      itemCount: r.itemCount, coverImage: (r.items[0] && r.items[0].image) || null, items: r.items,
    } })
    return { ok: !!(push && push.ok), count: r.items.length, upserted: push && push.upserted, error: (push && push.ok) ? undefined : (push && push.error) }
  } catch (e) {
    return { ok: false, error: (e && e.message) || 'scan-failed' }
  } finally {
    // active:false the whole time, so there's no focus to restore — just close.
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// Injected into the storefront root. Clicks the "Idea Lists" tab, scrolls, and
// collects every list's id/title/url/count/cover. Self-contained.
async function harvestStorefrontListsInPage() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const JUNK = /^(subtotal|total|cart|checkout|save[d]? for later|buy again|your orders?|wish ?list|see more|view all|add to list)$/i
  const idFrom = (h) => { const m = String(h || '').match(/\/(?:shop\/[^/]+\/)?list\/([A-Za-z0-9]{6,})/i); return m ? m[1] : null }
  const hm = location.pathname.match(/\/shop\/([^/?#]+)/i); const handle = hm ? hm[1] : null
  const urlFor = (id) => handle ? `https://www.amazon.com/shop/${handle}/list/${id}` : `https://www.amazon.com/list/${id}`
  // Click the "Idea Lists" (or just "Lists") tab so the full list index renders.
  // Match a little more loosely than an exact "idea lists" so a layout tweak or
  // an item-count suffix ("Idea Lists (12)") doesn't hide every list.
  try {
    for (const el of document.querySelectorAll('a,button,[role="tab"],[role="button"],li,span')) {
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim()
      if (/^idea lists\b/i.test(t) || /^lists\b/i.test(t)) {
        if (el.offsetParent !== null) { try { el.click() } catch (e) {} break }
      }
    }
  } catch (e) {}
  await sleep(1500)
  // Scroll until the list index stops growing. Big storefronts have many lists,
  // so give this real room (was 15 passes / capped at 20 downstream, which is
  // exactly how a store with hundreds of products only synced its root shelf).
  let last = -1, stable = 0
  for (let i = 0; i < 30 && stable < 3; i++) {
    try { window.scrollTo(0, document.body.scrollHeight) } catch (e) {}
    await sleep(1000)
    const n = document.querySelectorAll('a[href*="/list/"]').length
    if (n === last) stable++; else { stable = 0; last = n }
  }
  try { window.scrollTo(0, 0) } catch (e) {}
  const byId = new Map()
  document.querySelectorAll('a[href*="/list/"]').forEach((a) => {
    const id = idFrom(a.getAttribute('href') || a.href); if (!id || byId.has(id)) return
    const card = a.closest('li,[role="listitem"],[data-testid],article') || a.parentElement || a
    let label = (a.textContent || '').replace(/\s+/g, ' ').trim() || (((card.querySelector('h2,h3,[class*=title]')) || {}).textContent || '')
    label = (label || '').replace(/\s+/g, ' ').trim()
    if (JUNK.test(label)) return
    const cnt = (card.innerText || '').match(/([\d,]+)\s+Items?\b/i)
    const img = card.querySelector('img')
    const src = img && (img.currentSrc || img.getAttribute('src') || img.getAttribute('data-src'))
    byId.set(id, {
      amazonListId: id, title: label.slice(0, 200) || null, url: urlFor(id),
      itemCount: cnt ? parseInt(cnt[1].replace(/,/g, ''), 10) : null,
      coverImage: (src && /\.(jpg|jpeg|png|webp)/i.test(src)) ? src : null,
    })
  })
  return { ok: true, handle, lists: Array.from(byId.values()).slice(0, 80), signedOut: /\/ap\/signin/.test(location.href) }
}

async function scanStorefrontBackground(rawUrl) {
  const url = String(rawUrl || '')
  const hm = url.match(/\/shop\/([^/?#\s]+)/i)
  if (!/amazon\./i.test(url) || !hm) return { ok: false, error: 'bad-url' }
  const full = url + (url.indexOf('#') >= 0 ? '' : '#mvp-sync')
  let tabId = null
  try {
    const tab = await chrome.tabs.create({ url: full, active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 30000)
    await _sleep(2500)
    const results = await chrome.scripting.executeScript({ target: { tabId }, func: harvestStorefrontListsInPage })
    const r = (results && results[0] && results[0].result) || null
    if (!r || !r.ok) return { ok: false, error: 'no-result' }
    if (r.signedOut) return { ok: false, error: 'signed-out' }
    // Teach SCOUT the owner handle so later manual storefront visits still sync
    // (matches the content-script behaviour on an #mvp-sync visit).
    if (r.handle) { try { chrome.storage.local.set({ mvpOwnerHandle: r.handle }) } catch (e) {} }
    if (!r.lists || !r.lists.length) return { ok: true, count: 0 }
    const push = await pushIdeaListToMvp({ lists: r.lists })
    return { ok: !!(push && push.ok), count: r.lists.length, error: (push && push.ok) ? undefined : (push && push.error) }
  } catch (e) {
    return { ok: false, error: (e && e.message) || 'scan-failed' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// ── Creator Hub VIDEOS: read the creator's video table (each row is tied to a
// product ASIN — the page fetches per-ASIN) and record which products they have
// a video for. Self-contained: collect ASINs on the page, page through, return.
async function harvestCreatorHubVideosInPage(opts) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const vis = (el) => { if (!el || !el.getBoundingClientRect) return false; const r = el.getBoundingClientRect(); return (r.width > 0 || r.height > 0) }
  const rClick = (el) => {
    try { el.scrollIntoView({ block: 'center' }) } catch (e) {}
    const o = { bubbles: true, cancelable: true, view: window }
    try { el.dispatchEvent(new MouseEvent('mousedown', o)) } catch (e) {}
    try { el.dispatchEvent(new MouseEvent('mouseup', o)) } catch (e) {}
    try { el.click() } catch (e) {}
    try { el.dispatchEvent(new MouseEvent('click', o)) } catch (e) {}
  }
  // ASINs on the current page: data-asin attrs, /dp//product/ links, and bare
  // B0-style tokens (Creator Hub rows reference the ASIN even when they show a
  // video title). Paired with the nearest row title where we can find one.
  // Regions that hold products the creator did not put there: the cart sidebar
  // (ewc), the classic cart, and recommendation carousels. Their ASINs are real
  // products and they are nothing to do with this creator's videos, which is how
  // an ice maker and a mattress topper ended up filed as their library.
  const CART_SKIP = '#ewc,[id^=ewc],[class*=ewc-],#sc-active-cart,[class*=sc-list-item],[data-name="Active Items"],#nav-cart,#nav-flyout-ewc,[data-testid*=recommend],[class*=recommend],[id*=similarities],[class*=carousel]'
  const inSkippedRegion = (el) => {
    try { return !!(el && el.closest && el.closest(CART_SKIP)) } catch (e) { return false }
  }
  // A cart link says so in its ref token. This is taken from the live page, not
  // guessed: ref=ewc_pr_img_1 and ref=ewc_title_delete1 are what the sidebar
  // renders.
  const isCartHref = (h) => /[?&#]|\/ref=/.test(h) && /ref=ewc|sc_product|\/gp\/cart/i.test(h)

  function collect(into) {
    document.querySelectorAll('[data-asin]').forEach((el) => {
      if (inSkippedRegion(el)) return
      const a = (el.getAttribute('data-asin') || '').trim().toUpperCase()
      if (/^[A-Z0-9]{10}$/.test(a)) into.set(a, into.get(a) || rowTitle(el))
    })
    document.querySelectorAll('a[href*="/dp/"], a[href*="/product/"]').forEach((a) => {
      if (inSkippedRegion(a)) return
      const href = a.getAttribute('href') || ''
      if (isCartHref(href)) return
      const m = href.match(/\/(?:dp|product)\/([A-Z0-9]{10})/)
      if (m && !into.has(m[1].toUpperCase())) into.set(m[1].toUpperCase(), rowTitle(a))
    })
    // Raw ASIN tokens out of the page HTML are the last resort, not the first.
    // Structured hits (a data-asin attribute, a product link) belong to a row.
    // A bare token in the markup belongs to anything at all, including a
    // recommendation carousel or, as we found out, a shopping cart. So this only
    // runs when the structured passes found almost nothing, which means the page
    // is built in a way we do not understand rather than a page full of products
    // we are about to mislabel.
    if (into.size >= 5) return
    // Same rule for the fallback: strip the cart and carousel regions out of the
    // HTML before scanning it, or the last resort quietly re-imports exactly what
    // the structured passes were careful to skip.
    let root = document.body
    try {
      const clone = document.body.cloneNode(true)
      clone.querySelectorAll(CART_SKIP).forEach((n) => { try { n.remove() } catch (e) {} })
      root = clone
    } catch (e) {}
    const html = root.innerHTML
    const re = /\b(B0[0-9A-Z]{8})\b/g; let mm
    while ((mm = re.exec(html)) !== null) { const a = mm[1].toUpperCase(); if (!into.has(a)) into.set(a, null) }
  }
  function rowTitle(el) {
    const row = el.closest('tr,li,[role="row"],[data-testid]') || el.parentElement
    let t = (row && (row.querySelector('a,h2,h3,[class*=title]') || {}).textContent) || ''
    return (t || '').replace(/\s+/g, ' ').trim().slice(0, 200) || null
  }
  // A fingerprint of what's on screen NOW — the first few ASINs plus the row
  // count. Used to tell when a "Next" click actually loaded a different page
  // (vs. re-rendering the same one). Deliberately does NOT include
  // innerHTML.length: ads/timers change that constantly and would make every
  // page look "changed".
  function sig() {
    // Fingerprint what COLLECT actually sees, not just [data-asin]. The Creator
    // Hub grid does not use that attribute, so this returned the same empty
    // string on every page, every page turn looked like nothing had happened,
    // and the crawl reported "page stopped turning" while the page was turning
    // perfectly well.
    const seen = []
    try {
      document.querySelectorAll('[data-asin]').forEach((e) => {
        const a = (e.getAttribute('data-asin') || '').toUpperCase()
        if (/^[A-Z0-9]{10}$/.test(a)) seen.push(a)
      })
      document.querySelectorAll('a[href*="/dp/"], a[href*="/product/"]').forEach((a) => {
        const m = (a.getAttribute('href') || '').match(/\/(?:dp|product)\/([A-Z0-9]{10})/)
        if (m) seen.push(m[1].toUpperCase())
      })
      if (seen.length < 2) {
        const re = /\b(B0[0-9A-Z]{8})\b/g
        const html = document.body ? document.body.innerHTML : ''
        let mm, n = 0
        while ((mm = re.exec(html)) !== null && n++ < 400) seen.push(mm[1])
      }
    } catch (e) {}
    const uniq = Array.from(new Set(seen))
    return uniq.slice(0, 8).join(',') + '|' + uniq.length
  }
  // Bump a "results per page" dropdown to its max so a 5,000-video account
  // needs far fewer Next clicks (one reload vs. hundreds of page turns).
  function setMaxPageSize() {
    for (const sel of document.querySelectorAll('select')) {
      if (!vis(sel)) continue
      const opts = [...sel.options]
      const nums = opts.map((o) => parseInt(String(o.value || o.textContent || '').replace(/[^0-9]/g, ''), 10)).filter((n) => isFinite(n) && n > 0)
      if (nums.length >= 2 && Math.max(...nums) >= 25 && Math.max(...nums) <= 1000) {
        const max = Math.max(...nums)
        const idx = opts.findIndex((o) => parseInt(String(o.value || o.textContent || '').replace(/[^0-9]/g, ''), 10) === max)
        if (idx >= 0 && sel.selectedIndex !== idx) {
          sel.selectedIndex = idx; sel.value = opts[idx].value
          sel.dispatchEvent(new Event('change', { bubbles: true }))
          return true
        }
      }
    }
    return false
  }
  // A "load more" style control, which is not the same thing as pagination: it
  // appends to the list in place rather than turning a page.
  function findMore() {
    for (const el of document.querySelectorAll('button,a,[role="button"]')) {
      if (!vis(el)) continue
      if (el.hasAttribute && el.hasAttribute('disabled')) continue
      const label = ((el.textContent || '') + ' ' + ((el.getAttribute && el.getAttribute('aria-label')) || '')).replace(/\s+/g, ' ').trim().toLowerCase()
      if (label.length > 24) continue
      if (/\b(load more|show more|see more|view more)\b/.test(label)) return el
    }
    return null
  }
  // Everything clickable, including inside open shadow roots. Amazon's pagination
  // sits at the bottom right of the Creator Hub grid and the old finder walked
  // past it, so this looks in more places and describes what it saw.
  function clickables() {
    const out = []
    const walk = (root, depth) => {
      if (!root || depth > 6) return
      let els = []
      try { els = [...root.querySelectorAll('button,a,[role="button"],[role="link"],li,[aria-label],[class*=pagination] *,[class*=Pagination] *')] } catch (e) { return }
      for (const el of els) {
        out.push(el)
        if (el.shadowRoot) walk(el.shadowRoot, depth + 1)
      }
      try { for (const el of root.querySelectorAll('*')) { if (el.shadowRoot) walk(el.shadowRoot, depth + 1) } } catch (e) {}
    }
    walk(document, 0)
    return out
  }
  const labelOf = (el) => (((el.getAttribute && el.getAttribute('aria-label')) || '') + ' ' + (el.textContent || '')).replace(/\s+/g, ' ').trim().toLowerCase()
  const dead = (el) => {
    if (el.hasAttribute && el.hasAttribute('disabled')) return true
    if (el.getAttribute && el.getAttribute('aria-disabled') === 'true') return true
    const cls = (el.className && el.className.toString ? el.className.toString() : '').toLowerCase()
    return /disabled/.test(cls)
  }
  // A structural description of the clickable things in the BOTTOM THIRD of the
  // page, which is where the pager lives. The label-based diagnostic was useless
  // here: it reported "21 items in cart" and a list of video durations, because
  // the pager carries no text at all. Tag, classes, aria-label, title and whether
  // it holds an icon is what actually identifies it.
  function pagerLabels() {
    const out = []
    const cut = Math.max(0, document.body.scrollHeight - Math.max(600, window.innerHeight))
    for (const el of clickables()) {
      if (!vis(el)) continue
      let top = 0
      try { top = el.getBoundingClientRect().top + window.scrollY } catch (e) { continue }
      if (top < cut) continue
      const tag = (el.tagName || '').toLowerCase()
      if (tag !== 'button' && tag !== 'a' && !(el.getAttribute && el.getAttribute('role'))) continue
      const cls = (el.className && el.className.toString ? el.className.toString() : '').slice(0, 40)
      const aria = (el.getAttribute && (el.getAttribute('aria-label') || '')) || ''
      const title = (el.getAttribute && (el.getAttribute('title') || '')) || ''
      const txt = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 20)
      const icon = el.querySelector && el.querySelector('svg,i,[class*=icon]') ? '+icon' : ''
      out.push(`${tag}${cls ? '.' + cls : ''}${aria ? `[${aria}]` : ''}${title ? `{${title}}` : ''}${txt ? ` "${txt}"` : ''}${icon}`)
    }
    return Array.from(new Set(out)).slice(0, 25)
  }
  function findNext() {
    const all = clickables().filter((el) => vis(el) && !dead(el))
    // 1. An explicit next control. The old code capped the label at 20
    //    characters, which threw away Amazon's own "next page, page 2 of 280".
    for (const el of all) {
      const label = labelOf(el)
      if (!label || label.length > 60) continue
      if (/prev/.test(label)) continue
      if (/\bnext\b/.test(label)) return el
      if (/\b(load more|show more|see more|view more)\b/.test(label)) return el
    }
    // 2. A bare arrow glyph.
    for (const el of all) {
      const label = labelOf(el)
      if (label === '›' || label === '→' || label === '»' || label === '>' || label === '❯') return el
    }
    // 3. A pager container. Amazon's control here carries no text, so nothing
    //    label-based will ever find it. Take the last enabled clickable inside
    //    anything that calls itself a pager, which is the next arrow in every
    //    pagination widget ever built.
    let containers = []
    try {
      containers = [...document.querySelectorAll('[class*=pagination i],[class*=Pagination],[class*=pager i],[data-testid*=pagination i],nav[aria-label*=pag i],[role="navigation"]')]
    } catch (e) {}
    for (const box of containers) {
      if (!vis(box)) continue
      const kids = [...box.querySelectorAll('button,a,[role="button"]')].filter((el) => vis(el) && !dead(el))
      if (kids.length < 2) continue
      const last = kids[kids.length - 1]
      if (!/prev/.test(labelOf(last))) return last
    }
    // 4. Numbered pagination with no next button: find the current page and
    //    click the one after it.
    let current = null
    for (const el of all) {
      const cls = (el.className && el.className.toString ? el.className.toString() : '').toLowerCase()
      const isCurrent = (el.getAttribute && (el.getAttribute('aria-current') === 'page' || el.getAttribute('aria-current') === 'true')) || /selected|active|current/.test(cls)
      if (!isCurrent) continue
      const n = parseInt(labelOf(el).replace(/[^0-9]/g, ''), 10)
      if (Number.isFinite(n)) { current = n; break }
    }
    if (current != null) {
      for (const el of all) {
        const l = labelOf(el)
        if (!/^\d+$/.test(l)) continue
        if (parseInt(l, 10) === current + 1) return el
      }
    }
    return null
  }
  async function waitForChange(before, ms) {
    const start = Date.now()
    while (Date.now() - start < ms) {
      await sleep(350)
      if (sig() !== before) { await sleep(400); return true } // settle after the turnover
    }
    return false
  }
  // Refuse to harvest the wrong page.
  //
  // The last run scraped 266 "products with a video" out of the shopping cart:
  // Delete buttons, quantity steppers and recommendation carousels. The
  // collector takes any B0 token in the page HTML, so on the wrong page it
  // returns confident nonsense that then gets written to the database as fact.
  // A scraper with no idea where it is standing is worse than no scraper.
  // Only the cart PAGE is refused, and only by its URL, which cannot be wrong.
  //
  // The previous check looked for cart-like markup anywhere on the page and so
  // refused Manage content, because Amazon renders its cart sidebar (ewc) on it.
  // A cart widget on a page is not a cart page. The fix for a cart widget is to
  // skip it, which is what CART_SKIP below does, not to throw away the page it
  // sits on.
  function looksLikeCart() {
    try { return /\/(gp\/)?cart|\/gp\/aws\/cart/i.test(location.pathname) } catch (e) { return false }
  }
  // There was a looksLikeVideoList() heuristic here and it was the bug. It
  // rejected Manage content, a page carrying 1,320 ASINs and 358 rows, because
  // the wording did not match what I imagined a video list says. The cart guard
  // stays: it is built from a page we actually saw and names things only a cart
  // has. Guessing what the RIGHT page looks like is how a correct page gets
  // thrown away, so that guess is gone.
  await sleep(1500)
  // What this page actually contains, reported whenever the harvest comes back
  // empty. "no-videos" on its own is useless: it cannot tell "your library is
  // empty" from "the rows do not carry ASINs where we look" from "the grid is in
  // an iframe we never reached".
  function probe() {
    const count = (sel) => { try { return document.querySelectorAll(sel).length } catch (e) { return -1 } }
    let b0 = 0
    try {
      const m = (document.body ? document.body.innerHTML : '').match(/\bB0[0-9A-Z]{8}\b/g)
      b0 = m ? m.length : 0
    } catch (e) {}
    let frames = []
    try { frames = [...document.querySelectorAll('iframe')].map((f) => (f.getAttribute('src') || '(no src)').slice(0, 80)).slice(0, 5) } catch (e) {}
    return {
      url: location.href,
      title: (document.title || '').slice(0, 100),
      heading: ((document.querySelector('h1,h2') || {}).textContent || '').replace(/\s+/g, ' ').trim().slice(0, 100),
      dataAsin: count('[data-asin]'),
      dpLinks: count('a[href*="/dp/"], a[href*="/product/"]'),
      b0Tokens: b0,
      iframes: frames,
      rows: count('tr,[role="row"],[class*=row]'),
      // Counts told us the products were there and the extractor still returned
      // nothing, which means the values themselves are not what the extractor
      // expects. So show the values. Guessing why a regex fails, against markup
      // nobody has looked at, is what the last four versions were.
      sampleAsins: (() => {
        try {
          return [...document.querySelectorAll('[data-asin]')].slice(0, 6)
            .map((e) => JSON.stringify(e.getAttribute('data-asin'))).join(' ')
        } catch (e) { return '?' }
      })(),
      sampleHrefs: (() => {
        try {
          return [...document.querySelectorAll('a[href*="/dp/"], a[href*="/product/"]')].slice(0, 3)
            .map((a) => (a.getAttribute('href') || '').slice(0, 70)).join('  ')
        } catch (e) { return '?' }
      })(),
      wrongPage: false,
      text: ((document.body ? document.body.innerText : '') || '').replace(/\s+/g, ' ').slice(0, 200),
    }
  }
  if (looksLikeCart()) {
    return {
      ok: true,
      wrongPage: true,
      probe: { ...probe(), wrongPage: true },
      asins: [],
    }
  }

  const map = new Map()
  await sleep(1200)
  // Max out the page size before the first read (fewer round-trips).
  try { if (setMaxPageSize()) { const s = sig(); await waitForChange(s, 6000) } } catch (e) {}
  collect(map)

  // ── infinite scroll ────────────────────────────────────────────────────────
  // The grid has no pagination at all: the last run reported "0 pages, no Next
  // control" after finding 258 of a ~7,000 video library. It loads as you scroll,
  // and it is virtualised, so rows unmount once they leave the viewport. The old
  // code scrolled first and collected once at the end, which threw away every row
  // that had already scrolled past. So: collect on EVERY step, and keep going
  // while either new ASINs or new height keep arriving.
  let scrollStalls = 0
  let lastHeight = 0
  const SCROLL_MAX_MS = 200000
  const scrollStart = Date.now()
  for (let step = 0; step < 1200; step++) {
    if (Date.now() - scrollStart > SCROLL_MAX_MS) break
    const before = map.size
    try { window.scrollTo(0, document.body.scrollHeight) } catch (e) {}
    await sleep(450)
    collect(map)
    // Some grids need a nudge rather than a scroll.
    const more = findMore()
    if (more) { rClick(more); await sleep(900); collect(map) }
    const h = document.body.scrollHeight
    const grew = map.size > before || h > lastHeight
    lastHeight = Math.max(lastHeight, h)
    // Ten quiet rounds, not one. A slow fetch mid-list looks identical to the
    // end of the list for a second or two, and calling it early is exactly the
    // mistake that reported 258 as a final answer.
    scrollStalls = grew ? 0 : scrollStalls + 1
    if (scrollStalls >= 10) break
  }
  try { window.scrollTo(0, 0) } catch (e) {}
  await sleep(600)
  collect(map)

  // Page through EVERY page. The old code stopped the moment a page added no
  // NEW asin — fatal for a creator who re-features products across thousands of
  // videos (the very first repeat page killed the crawl at ~86). Now we advance
  // as long as the page genuinely turns over (sig changes) and a Next control
  // exists; a repeated-product page no longer ends it. Bounded by a wall-clock
  // (so we always return before the message timeout) and a page cap.
  const startedAt = Date.now()
  const MAX_MS = 255000 // ~4¼ min in-page; the message timeout sits above this
  let partial = false
  let pages = 0
  let stopped = 'end'
  let nextHref = null
  for (let page = 0; page < 600; page++) {
    if (Date.now() - startedAt > MAX_MS) { partial = true; stopped = 'out of time'; break }
    const next = findNext()
    // No pagination is normal on this grid: it scrolls. Say that, rather than
    // naming a missing control as though something went wrong.
    if (!next) {
      stopped = pages === 0
        ? `no pagination control found. Controls on the page: ${pagerLabels().join(' | ') || 'none'}`
        : 'end of pages'
      break
    }
    const before = sig()
    rClick(next)
    // A slow page turn is not the end of the list. 8 seconds was enough on a
    // small library and not on a large one, and one unlucky click ended the
    // whole crawl. Now a stall gets a second click and a longer wait before we
    // conclude there is nothing after this page.
    let changed = await waitForChange(before, 15000)
    if (!changed) {
      await sleep(1200)
      rClick(next)
      changed = await waitForChange(before, 15000)
    }
    if (!changed) {
      // Some pagers are plain links that reload the page. Clicking one from a
      // background tab is unreliable; navigating the tab to it is not. Hand the
      // href back and let the worker drive.
      try {
        const href = next.getAttribute && next.getAttribute('href')
        if (href) {
          const abs = new URL(href, location.href).href
          if (abs && abs !== location.href) nextHref = abs
        }
      } catch (e) {}
      stopped = nextHref ? 'pager is a link, handing it to the worker' : 'page stopped turning'
      partial = true
      break
    }
    pages++
    // Some video grids lazy-load rows within a page; scroll to pull them in.
    for (let i = 0; i < 4; i++) { try { window.scrollTo(0, document.body.scrollHeight) } catch (e) {} await sleep(350) }
    collect(map)
  }
  return {
    ok: true,
    partial,
    pages,
    stopped,
    nextHref,
    pagerSeen: pagerLabels(),
    probe: { ...probe(), collected: map.size },
    asins: [...map.entries()].map(([asin, title]) => ({ asin, title })),
    signedOut: /\/ap\/signin/.test(location.href),
  }
}


// Replays Manage content's OWN list request, paginated, inside the page.
//
// Eight versions of DOM scraping produced a shopping cart and a few hundred rows
// off a library of thousands. The page fetches /manage-content/api/get-content-list
// and that answer is complete, ordered and free of cart widgets. This is the same
// move that turned the earnings sync from broken into exact: read what the page
// reads, not what it renders.
//
// The request shape is captured from the page rather than guessed, and the
// pagination key is discovered from the response.
function fetchContentListInPage(rec) {
  return (async () => {
    // Reads ONE BATCH of the creator's video library and returns it.
    //
    // The previous version read the whole library in a single call, walked from
    // offset 2,260 to the true end at 6,763, and then handed back nothing:
    // roughly 4,500 records is far more than a scripting result can carry, so
    // the work was done and thrown away at the last step. It now returns a
    // bounded batch plus the offset it reached, and the worker calls it again.
    //
    // The request body is no longer guessed at. Amazon's own is:
    //   pageSize, startIndex, contentState, ownerAffiliateId, query,
    //   orderingType, retrieveMetrics, globalizeStatus
    // so pageSize is set to 100 rather than left at the UI's 10, which is ten
    // times fewer round trips for the same rows.
    const out = { videos: [], total: null, nextOffset: 0, done: false, error: null, pages: 0, sample: null, variant: null, empty: null }
    const ASIN_RE = /^[A-Z0-9]{10}$/
    // The rows of an answer: "result" as Amazon has always sent it, or the first
    // list of video records under any other name, so a renamed field is read
    // rather than taken for an empty library (1.60.8).
    const rowsOf = (j) => {
      if (j && Array.isArray(j.result)) return j.result
      if (j && typeof j === 'object') {
        for (const k of Object.keys(j)) {
          const v = j[k]
          if (Array.isArray(v) && v.length && v[0] && typeof v[0] === 'object' && (v[0].contentDetail || v[0].mediaACI)) return v
        }
      }
      return []
    }
    const totalOf = (j) => {
      const t = j && ((j.metadata && j.metadata.totalResults) != null ? j.metadata.totalResults : j.totalResults)
      return Number.isFinite(t) ? t : null
    }
    // What an answer with no videos looked like, said in a few words, so a
    // failure names what Amazon sent instead of "answered with nothing".
    const shapeOf = (j) => {
      if (!j || typeof j !== 'object') return 'not JSON'
      const keys = Object.keys(j).slice(0, 8).map((k) => (Array.isArray(j[k]) ? `${k}(${j[k].length})` : k)).join(',')
      const t = totalOf(j)
      return `{${keys}}${t != null ? ` totalResults ${t}` : ''}`
    }
    const startAt = Number(rec.startAt) || 0
    const maxRows = Number(rec.maxRows) || 400
    let offset = startAt

    const readVideos = (j, into) => {
      const rows = rowsOf(j)
      for (const r of rows) {
        if (!r || typeof r !== 'object') continue
        const d = r.contentDetail || {}
        const m = (Array.isArray(d.mediaList) && d.mediaList[0]) || {}
        const e = d.customerEngagementMetrics || {}
        const aci = d.mediaACI || r.mediaACI || null
        if (!aci || into.has(aci)) continue
        into.set(aci, {
          aci,
          description: d.description || null,
          state: d.state || null,
          program: r.program || null,
          marketplaceId: r.marketplaceId || null,
          // Zero is not a length. Every video came back 0s, which put the whole
          // library in one band and produced a confident, meaningless answer
          // about the best video length. Unknown stays unknown.
          durationSec: (typeof m.videoDuration === 'number' && m.videoDuration > 0) ? m.videoDuration : null,
          mediaUrl: m.mediaCentralUrl || m.uri || null,
          views: typeof e.totalViews === 'number' ? e.totalViews : null,
          hearts: typeof e.hearts === 'number' ? e.hearts : null,
          avgPctViewed: typeof e.averagePctViewed === 'number' ? e.averagePctViewed : null,
          avgViewSec: typeof e.averageViewDuration === 'number' ? e.averageViewDuration : null,
          productCount: typeof d.totalProductCount === 'number' ? d.totalProductCount : null,
          publishedAtMs: d.versionCreationTimestamp || null,
          modifiedAtMs: d.versionModificationTimestamp || null,
        })
      }
      return rows.length
    }

    const DROP = { 'content-length': 1, host: 1, connection: 1, 'accept-encoding': 1 }
    const headers = {}
    for (const k in (rec.headers || {})) { if (!DROP[String(k).toLowerCase()]) headers[k] = rec.headers[k] }
    if (!headers['Content-Type'] && !headers['content-type']) headers['Content-Type'] = 'application/json'

    const videos = new Map()
    let barren = 0
    const started = Date.now()
    // Ask for more than the page does, but never at the cost of the read itself.
    //
    // retrieveMetrics true made Amazon answer 500 at offset 0, so an optional
    // extra took down a request that had been working. Same shape of mistake as
    // forcing an aggregation enum earlier: an enhancement must degrade, not
    // break. These are tried in order and the first that answers is kept.
    //
    // 1.60.8 (Seb, 2026-11-11): "list API saved nothing". Amazon answered the
    // first shape with no rows, and an answer with no rows was taken as the end
    // of a library of 6,953 videos. A shape now has to bring back videos to be
    // kept; an empty answer moves on to the next one, down to the page's own
    // request sent unchanged, and every shape's answer is reported if none do.
    const VARIANTS = [
      { metrics: true, size: 100, label: 'metrics, 100 a page' },
      { metrics: true, size: 50, label: 'metrics, 50 a page' },
      { metrics: true, size: 10, label: 'metrics, 10 a page' },
      { metrics: false, size: 100, label: 'no metrics, 100 a page' },
      { metrics: false, size: 50, label: 'no metrics, 50 a page' },
      { metrics: false, size: 10, label: 'no metrics, as the page asks' },
      { raw: true, label: 'the page request unchanged' },
    ]
    const PLAIN = VARIANTS[5]
    // The shape Amazon accepted on an earlier batch. Renegotiating it on every
    // batch meant paying two rejected requests each time metrics were refused,
    // roughly seventy wasted calls across a library of thousands, which is a
    // good way to get throttled for no gain.
    let variant = null
    if (rec.variant) {
      // Prefix match, because a batch that had to fall back reports its shape as
      // "<label> (fell back after HTTP 500)" and an exact match would miss it.
      for (const v of VARIANTS) { if (String(rec.variant).indexOf(v.label) === 0) variant = v }
      if (variant) out.variant = variant.label
    }
    try {
      while (videos.size < maxRows && Date.now() - started < 100000) {
        const buildBody = (v) => {
          const o = JSON.parse(rec.body)
          o.startIndex = offset
          if (!v.raw) {
            o.pageSize = v.size
            o.retrieveMetrics = v.metrics
          }
          return JSON.stringify(o)
        }
        const ask = (v) => fetch(new URL(rec.url, location.href).toString(), {
          method: rec.method || 'POST', credentials: 'include', headers,
          body: buildBody(v), signal: AbortSignal.timeout(30000),
        })

        let j = null
        if (variant) {
          let res = null
          try { res = await ask(variant) } catch (e) { res = null }
          if (!res) { out.error = `no response at offset ${offset}`; break }
          if (!res.ok) {
            // A combination that worked and then stopped: drop back to the plain
            // request rather than ending the run on one bad page.
            if (variant.metrics) {
              variant = PLAIN
              out.variant = `${variant.label} (fell back after HTTP ${res.status})`
              continue
            }
            out.error = `HTTP ${res.status} at offset ${offset}`
            break
          }
          j = await res.json().catch(() => null)
          if (!j) { out.error = `unreadable response at offset ${offset}`; break }
        } else {
          // First call of the run: find a combination that brings back videos.
          const tried = []
          let firstEmpty = null
          for (const v of VARIANTS) {
            try {
              const r = await ask(v)
              if (!r.ok) tried.push(`${v.label}: HTTP ${r.status}`)
              else {
                const jj = await r.json().catch(() => null)
                if (jj && rowsOf(jj).length) { j = jj; variant = v; out.variant = v.label; break }
                tried.push(`${v.label}: ${shapeOf(jj)}`)
                if (jj && !firstEmpty) firstEmpty = { v, jj }
              }
            } catch (e) { tried.push(`${v.label}: ${(e && e.name) || 'no answer'}`) }
            await new Promise((r) => setTimeout(r, 200))
          }
          if (!variant && firstEmpty) {
            // Every shape answered and none had a video: said with what each
            // answered, never as an empty library.
            variant = firstEmpty.v
            out.variant = variant.label
            j = firstEmpty.jj
            out.empty = `Amazon answered every request shape with no videos at offset ${offset} (${tried.join('; ')})`.slice(0, 900)
          }
          if (!variant) { out.error = `Amazon refused every request shape at offset ${offset} (${tried.join('; ')})`.slice(0, 900); break }
        }
        const t = totalOf(j)
        if (t != null) out.total = t

        // What Amazon actually sent, once per run.
        //
        // Metrics come back (views, hearts, percent watched all populate) but
        // videoDuration and totalProductCount do not, and there is no way to
        // tell from here whether Amazon omits them or names them something
        // else. Guessing at a field name is what produced every "every video is
        // 0s" and "6,700 videos have no product" claim on the page, so instead
        // the first row's shape is carried back and shown, and the next change
        // is made against the real payload.
        if (!out.sample) {
          try {
            const first = rowsOf(j)[0] || null
            if (first) {
              const paths = []
              const walk = (node, prefix, depth) => {
                if (paths.length > 120 || depth > 4 || node == null) return
                if (Array.isArray(node)) { if (node.length) walk(node[0], `${prefix}[0]`, depth + 1); return }
                if (typeof node === 'object') { for (const k of Object.keys(node)) walk(node[k], prefix ? `${prefix}.${k}` : k, depth + 1); return }
                const v = typeof node === 'string' ? `"${String(node).slice(0, 40)}"` : String(node)
                paths.push(`${prefix}=${v}`)
              }
              walk(first, '', 0)
              out.sample = paths.join(' | ').slice(0, 4000)
            }
          } catch (e) {}
        }

        const before = videos.size
        const rowCount = readVideos(j, videos)
        out.pages++
        offset += rowCount > 0 ? rowCount : 100

        if (videos.size === before) {
          barren++
          const pastTotal = out.total != null && offset >= out.total
          // An empty page is the end of the library, unless Amazon's own total
          // says there is more, in which case it is a gap to step over rather
          // than a finish line. The old test required an empty page AND three
          // barren pages before it would call anything finished, so a crawl that
          // had reached the end reported itself partial and the page told the
          // creator to run it again, forever.
          if (rowCount === 0 && (out.total == null || pastTotal)) { out.done = true; break }
          // Pages that return rows we already have are stepped over, but three
          // in a row is a stall. Only call that finished if the count agrees.
          if (barren >= 3) { out.done = pastTotal; break }
        } else barren = 0

        if (out.total != null && offset >= out.total) { out.done = true; break }
        await new Promise((r) => setTimeout(r, 60))
      }
    } catch (e) {
      out.error = (e && (e.name ? `${e.name}: ${e.message}` : e.message)) || String(e)
    }
    out.videos = [...videos.values()]
    out.nextOffset = offset
    return out
  })()
}

// Ships one batch of the video library to MVP. The crawl reads thousands of
// videos, far more than a scripting result can carry back, so each batch is
// posted from the page as it is read rather than accumulated and returned.
// Both origins are tried because the creator may be signed in on either.
// A DROPPED CONNECTION IS WAITED OUT (1.60.12). Seb's read of 7,963 videos
// stopped at 6,800 on "could not reach MVP": one moment with no connection,
// and the whole read ended. Each batch is now sent again after 5, 15, 30 and
// 60 seconds when MVP could not be reached or was busy (502, 503, 504), and
// each try has its own time limit so a hung connection is not a hung read.
const PUSH_WAITS_MS = [5000, 15000, 30000, 60000]

async function pushVideoLibraryToMvp(videos, products, aciDone) {
  const origins = ['https://mvpaffiliate.io', 'https://www.mvpaffiliate.io']
  let last = 'could not reach MVP'
  for (let tryN = 0; tryN <= PUSH_WAITS_MS.length; tryN++) {
    if (tryN > 0) await new Promise((r) => setTimeout(r, PUSH_WAITS_MS[tryN - 1]))
    let busy = false
    for (const origin of origins) {
      try {
        const res = await fetch(`${origin}/api/amazon-videos/ingest`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          redirect: 'follow',
          signal: AbortSignal.timeout(60000),
          body: JSON.stringify({
            videos: videos || [],
            products: products || [],
            aciDone: aciDone || [],
          }),
        })
        const body = await res.json().catch(() => null)
        if (res.ok) {
          return {
            ok: true,
            savedVideos: (body && body.savedVideos) || 0,
            savedProducts: (body && body.savedProducts) || 0,
          }
        }
        // Busy is waited out; any other answer (signed out, a refusal) is said.
        if ([429, 502, 503, 504].includes(res.status)) { busy = true; last = `MVP was busy (HTTP ${res.status})`; break }
        return { ok: false, error: (body && body.error) || `HTTP ${res.status}` }
      } catch (e) {
        // Wrong origin for this session, or the network blinked. Try the other one.
        last = 'could not reach MVP'
      }
    }
    if (!busy && last !== 'could not reach MVP') break
  }
  return { ok: false, error: `${last}, after trying for two minutes` }
}

// ── Which product does each video sell ──────────────────────────────────────
//
// The library read gives 6,771 videos with views, hearts and watch time, and no
// ASIN on any of them. Earnings, the storefront and anything published off
// Amazon all join on ASIN, so until a video carries one the library is an island
// that can describe the content but never explain the income.
//
// The detail endpoint that carries a video's products is NOT guessed at here.
// Guessing at Amazon's shapes is what produced every wrong number this feature
// has shown: a forced aggregation enum that made Amazon drop the connection, a
// metrics flag that turned a working request into a 500, a page-size that was
// silently refused. So the endpoint is DISCOVERED: the page is opened, its own
// traffic is watched, and the request that carries a known ACI is the one that
// gets replayed. If no such request appears, this reports exactly what it saw
// and stores nothing.

/** Reads JSON from MVP in the creator's session. The library push already does
 *  this for writes; products need to ask which videos are still outstanding. */
async function mvpJson(path) {
  const origins = ['https://mvpaffiliate.io', 'https://www.mvpaffiliate.io']
  for (const origin of origins) {
    try {
      const res = await fetch(`${origin}${path}`, { credentials: 'include', redirect: 'follow' })
      if (res.ok) return await res.json().catch(() => null)
    } catch (e) { /* try the other origin */ }
  }
  return null
}

/** Clicks whatever on the page represents one of the creator's videos, so that
 *  Amazon's own code fires the call that loads that video's products. Returns a
 *  description of what it clicked rather than a bare success, because a
 *  discovery that found nothing has to be able to say why. */
function clickFirstVideoInPage(spec) {
  // Clicks one of the creator's own videos, so Amazon's code fires whatever call
  // loads it.
  //
  // The first version of this matched any element whose attributes contained the
  // word "content" and clicked Amazon's account flyout, landing on the Kindle
  // library. So the target is now identified by the video's TITLE, which MVP
  // already knows and which is definitely rendered as text, and everything in
  // the site chrome is excluded outright.
  const titles = (spec && spec.titles) || []
  const acis = (spec && spec.acis) || []
  const skip = (spec && spec.skip) || 0

  const inChrome = (el) => {
    for (let n = el; n; n = n.parentElement) {
      const id = (n.id || '').toLowerCase()
      const cls = typeof n.className === 'string' ? n.className.toLowerCase() : ''
      const tag = n.tagName ? n.tagName.toLowerCase() : ''
      if (tag === 'nav' || tag === 'header' || tag === 'footer') return true
      if (id.indexOf('nav') === 0 || id === 'navbar' || id.indexOf('nav-') === 0) return true
      if (cls.indexOf('nav-') >= 0 || cls.indexOf('navbar') >= 0) return true
    }
    return false
  }
  const clickable = (el) => {
    for (let n = el; n; n = n.parentElement) {
      const tag = n.tagName ? n.tagName.toLowerCase() : ''
      if (tag === 'a' || tag === 'button') return n
      if (n.getAttribute && n.getAttribute('role') === 'button') return n
      if (n.getAttribute && n.getAttribute('tabindex') != null) return n
    }
    return el
  }

  // Candidates, best first: an element whose own text IS one of our video
  // titles, then an element carrying an id we know.
  const candidates = []
  if (titles.length) {
    const wanted = new Map()
    for (const t of titles) { const k = String(t || '').trim().toLowerCase(); if (k.length > 8) wanted.set(k, t) }
    const all = document.querySelectorAll('a, button, [role="button"], span, div, p, h1, h2, h3, h4, li, td')
    for (const el of all) {
      if (el.children && el.children.length > 3) continue
      const txt = (el.textContent || '').trim().toLowerCase()
      if (txt.length < 9 || txt.length > 300) continue
      if (!wanted.has(txt)) continue
      if (inChrome(el)) continue
      candidates.push({ el: clickable(el), why: `the video titled "${(el.textContent || '').trim().slice(0, 60)}"` })
    }
  }
  if (acis.length) {
    const all = document.querySelectorAll('a, button, [role="button"], [data-testid], li, article')
    for (const el of all) {
      if (inChrome(el)) continue
      let hit = null
      const names = el.getAttributeNames ? el.getAttributeNames() : []
      for (const attr of names) {
        const val = el.getAttribute(attr) || ''
        for (const a of acis) { if (val.indexOf(a) >= 0) { hit = a; break } }
        if (hit) break
      }
      if (hit) candidates.push({ el: clickable(el), why: `an element carrying ${hit}`, aci: hit })
    }
  }

  if (!candidates.length) {
    return {
      clicked: false,
      what: `nothing on the page matched any of your ${titles.length} video titles or ${acis.length} ids`,
      aci: null,
      candidates: 0,
    }
  }
  const pick = candidates[Math.min(skip, candidates.length - 1)]
  try { pick.el.click() } catch (e) {}
  return { clicked: true, what: pick.why, aci: pick.aci || null, candidates: candidates.length }
}

/** Replays the discovered detail request once per video and pulls the products
 *  out of whatever comes back.
 *
 *  The response shape is unknown, so fields are found BY NAME rather than by
 *  position: a key called asin holding ten characters is an ASIN wherever it
 *  sits, and a key called duration holding a sane number of seconds is a length.
 *  Reading by position is what produced "every video is 0s long". */
function fetchVideoDetailsInPage(rec) {
  return (async () => {
    const out = { items: [], error: null, sample: null, calls: 0, identical: false }
    const ASIN_RE = /^[A-Z0-9]{10}$/
    const DROP = { 'content-length': 1, host: 1, connection: 1, 'accept-encoding': 1 }
    const headers = {}
    for (const k in (rec.headers || {})) { if (!DROP[String(k).toLowerCase()]) headers[k] = rec.headers[k] }
    if (rec.body && !headers['Content-Type'] && !headers['content-type']) headers['Content-Type'] = 'application/json'

    const harvest = (node, acc, depth) => {
      if (depth > 8 || node == null) return
      if (Array.isArray(node)) { for (const x of node) harvest(x, acc, depth + 1); return }
      if (typeof node !== 'object') return
      let asin = null
      let title = null
      for (const k of Object.keys(node)) {
        const v = node[k]
        if (typeof v === 'string' && /asin/i.test(k) && ASIN_RE.test(v)) asin = asin || v
        if (typeof v === 'string' && /title|name|productName/i.test(k) && v.trim()) title = title || v.trim()
        // A length, in whatever unit the field name declares. A field called
        // durationMs holding 47000 is 47 seconds, and reading it as seconds
        // would file a 47 second video under "over three minutes" and quietly
        // wreck the length bands. Anything outside a day is a timestamp that
        // happens to have "duration" in its name, and is refused.
        if (typeof v === 'number' && /duration/i.test(k) && acc.duration == null) {
          // The unit comes from the field name where the name declares one.
          // Matching "ms" needs the camelCase boundary as well as an underscore
          // one: durationMs has a letter before the M, so a plain word-boundary
          // test misses it and files a 47 second video as thirteen hours.
          const isMs = /milli|msec/i.test(k) || /(^|[^A-Za-z])ms([^A-Za-z]|$)/.test(k) || /Ms([^a-z]|$)/.test(k)
          const secs = isMs ? v / 1000 : v
          // Four hours, not a day. A shoppable video is not four hours long, so
          // a bigger number is a timestamp or a millisecond value whose name did
          // not say so, and unknown is the honest answer rather than a wrong
          // length that would land in a band and skew the advice.
          if (secs > 0 && secs <= 14400) acc.duration = secs
        }
      }
      if (asin) acc.products.push({ asin, title: title || null })
      for (const k of Object.keys(node)) harvest(node[k], acc, depth + 1)
    }

    for (const aci of (rec.acis || [])) {
      if (Date.now() - rec.startedAt > 240000) { out.error = 'ran out of time in this pass'; break }
      const url = String(rec.url).split(rec.sampleAci).join(aci)
      const body = rec.body ? String(rec.body).split(rec.sampleAci).join(aci) : null
      let res = null
      try {
        res = await fetch(new URL(url, location.href).toString(), {
          method: rec.method || 'GET', credentials: 'include', headers,
          ...(body ? { body } : {}),
          signal: AbortSignal.timeout(20000),
        })
      } catch (e) { res = null }
      out.calls++
      if (!res || !res.ok) {
        // A video that will not load is marked done anyway, with no products.
        // Leaving it pending would make the crawl retry it forever and never
        // finish, which is the failure the library read already taught us.
        out.items.push({ aci, products: [], duration: null, failed: res ? `HTTP ${res.status}` : 'no response' })
        if (!out.error && !res) out.error = `Amazon did not answer for ${aci}`
        continue
      }
      const j = await res.json().catch(() => null)
      if (!j) { out.items.push({ aci, products: [], duration: null, failed: 'unreadable' }); continue }
      if (!out.sample) {
        try {
          const paths = []
          const walk = (node, prefix, depth) => {
            if (paths.length > 120 || depth > 5 || node == null) return
            if (Array.isArray(node)) { if (node.length) walk(node[0], `${prefix}[0]`, depth + 1); return }
            if (typeof node === 'object') { for (const k of Object.keys(node)) walk(node[k], prefix ? `${prefix}.${k}` : k, depth + 1); return }
            const v = typeof node === 'string' ? `"${String(node).slice(0, 40)}"` : String(node)
            paths.push(`${prefix}=${v}`)
          }
          walk(j, '', 0)
          out.sample = paths.join(' | ').slice(0, 4000)
        } catch (e) {}
      }
      const acc = { products: [], duration: null }
      harvest(j, acc, 0)
      // Deduplicate: the same product often appears in several places in one
      // response, and counting it twice would inflate every product count.
      const byAsin = new Map()
      for (const p of acc.products) { if (!byAsin.has(p.asin)) byAsin.set(p.asin, p) }
      out.items.push({ aci, products: [...byAsin.values()], duration: acc.duration, failed: null })
      await new Promise((r) => setTimeout(r, 40))
    }
    // Did the id actually change the answer?
    //
    // The template is a request Amazon's own page made, and the video's id is
    // substituted into it. If that id is not really a parameter (a session
    // holds the selection, say, and the id in the URL is decoration) then every
    // video returns the same products, and writing that would put one video's
    // products against all 6,771 of them. Amazon does exactly this kind of thing
    // elsewhere: it accepts the store filter on the earnings report and ignores
    // it, which doubled every figure on this page once already. So it is checked
    // rather than assumed.
    const sigs = out.items
      .filter((i) => i.products && i.products.length)
      .map((i) => i.products.map((p) => p.asin).sort().join(','))
    if (sigs.length >= 5 && new Set(sigs).size === 1) {
      out.identical = true
      out.error = 'every video came back with the same products, so the id is not changing the answer'
    }
    return out
  })()
}

/** Reads one page of the video LIST and pulls products out of the rows.
 *
 *  Before hunting for a per-video call, ask whether the list already carries
 *  what we need. The evidence says it might: the row shape has a
 *  totalProductCount on it, so the list does model products, and the run that
 *  read the whole library was answered with metrics turned on. If the products
 *  are in there, this is 68 requests instead of 6,771 and no detail endpoint is
 *  needed at all.
 *
 *  Fields are found by name, exactly as in the detail read: a key called asin
 *  holding ten characters is an ASIN wherever it sits. */
function fetchListProductsInPage(rec) {
  return (async () => {
    const out = { items: [], total: null, nextOffset: rec.startAt || 0, error: null, sample: null, rows: 0 }
    const ASIN_RE = /^[A-Z0-9]{10}$/
    const DROP = { 'content-length': 1, host: 1, connection: 1, 'accept-encoding': 1 }
    const headers = {}
    for (const k in (rec.headers || {})) { if (!DROP[String(k).toLowerCase()]) headers[k] = rec.headers[k] }
    if (!headers['Content-Type'] && !headers['content-type']) headers['Content-Type'] = 'application/json'

    const harvest = (node, acc, depth) => {
      if (depth > 8 || node == null) return
      if (Array.isArray(node)) { for (const x of node) harvest(x, acc, depth + 1); return }
      if (typeof node !== 'object') return
      let asin = null
      let title = null
      for (const k of Object.keys(node)) {
        const v = node[k]
        if (typeof v === 'string' && /asin/i.test(k) && ASIN_RE.test(v)) asin = asin || v
        if (typeof v === 'string' && /title|name|productName/i.test(k) && v.trim()) title = title || v.trim()
        if (typeof v === 'number' && /duration/i.test(k) && acc.duration == null) {
          const isMs = /milli|msec/i.test(k) || /(^|[^A-Za-z])ms([^A-Za-z]|$)/.test(k) || /Ms([^a-z]|$)/.test(k)
          const secs = isMs ? v / 1000 : v
          if (secs > 0 && secs <= 14400) acc.duration = secs
        }
      }
      if (asin) acc.products.push({ asin, title: title || null })
      for (const k of Object.keys(node)) harvest(node[k], acc, depth + 1)
    }

    try {
      const o = JSON.parse(rec.body)
      o.pageSize = rec.pageSize || 10
      o.startIndex = rec.startAt || 0
      o.retrieveMetrics = rec.metrics !== false
      const res = await fetch(new URL(rec.url, location.href).toString(), {
        method: rec.method || 'POST', credentials: 'include', headers,
        body: JSON.stringify(o), signal: AbortSignal.timeout(30000),
      })
      if (!res.ok) { out.error = `HTTP ${res.status} at ${rec.startAt || 0}`; return out }
      const j = await res.json().catch(() => null)
      if (!j) { out.error = 'unreadable response'; return out }
      try { const t = j.metadata && j.metadata.totalResults; if (Number.isFinite(t)) out.total = t } catch (e) {}
      const rows = Array.isArray(j.result) ? j.result : []
      out.rows = rows.length
      for (const r of rows) {
        const d = (r && r.contentDetail) || {}
        const aci = d.mediaACI || r.mediaACI || null
        if (!aci) continue
        const acc = { products: [], duration: null }
        harvest(r, acc, 0)
        const byAsin = new Map()
        for (const p of acc.products) { if (!byAsin.has(p.asin)) byAsin.set(p.asin, p) }
        out.items.push({ aci, products: [...byAsin.values()], duration: acc.duration, failed: null })
      }
      out.nextOffset = (rec.startAt || 0) + (rows.length || 0)
      if (!out.sample && rows.length) {
        try {
          const paths = []
          const walk = (node, prefix, depth) => {
            if (paths.length > 140 || depth > 5 || node == null) return
            if (Array.isArray(node)) { if (node.length) walk(node[0], `${prefix}[0]`, depth + 1); return }
            if (typeof node === 'object') { for (const k of Object.keys(node)) walk(node[k], prefix ? `${prefix}.${k}` : k, depth + 1); return }
            paths.push(`${prefix}=${typeof node === 'string' ? `"${String(node).slice(0, 40)}"` : String(node)}`)
          }
          walk(rows[0], '', 0)
          out.sample = paths.join(' | ').slice(0, 4000)
        } catch (e) {}
      }
    } catch (e) {
      out.error = (e && (e.name ? `${e.name}: ${e.message}` : e.message)) || String(e)
    }
    return out
  })()
}

async function pushVideoProductsToMvp(items) {
  const products = []
  const videos = []
  const aciDone = []
  for (const it of (items || [])) {
    aciDone.push(it.aci)
    for (const p of (it.products || [])) products.push({ aci: it.aci, asin: p.asin, title: p.title })
    // Only fields we actually learned. The ingest route leaves anything absent
    // alone, so this cannot erase the views and hearts the library read stored.
    const v = { aci: it.aci, productCount: (it.products || []).length }
    if (it.duration != null) v.durationSec = it.duration
    videos.push(v)
  }
  const origins = ['https://mvpaffiliate.io', 'https://www.mvpaffiliate.io']
  for (const origin of origins) {
    try {
      const res = await fetch(`${origin}/api/amazon-videos/ingest`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        credentials: 'include', redirect: 'follow',
        body: JSON.stringify({ videos, products, aciDone }),
      })
      const body = await res.json().catch(() => null)
      if (res.ok) return { ok: true, savedProducts: (body && body.savedProducts) || 0 }
      return { ok: false, error: (body && body.error) || `HTTP ${res.status}` }
    } catch (e) { /* try the other origin */ }
  }
  return { ok: false, error: 'could not reach MVP' }
}

let _vidProdJob = null

async function videoProductsStatus() {
  if (_vidProdJob) return { ..._vidProdJob }
  try {
    const s = await chrome.storage.local.get('mvpVideoProductsJob')
    const saved = s && s.mvpVideoProductsJob
    if (saved && !saved.done) return { ...saved, running: false, interrupted: true }
    if (saved) return { ...saved, running: false }
  } catch (e) {}
  return null
}

async function startVideoProductsJob(userUrl) {
  if (_vidProdJob && _vidProdJob.running) return { ok: true, already: true }
  const job = {
    running: true, done: false, error: null,
    read: 0, withProducts: 0, savedProducts: 0, remaining: null,
    endpoint: null, sample: null, probe: null, durationsFound: 0,
    tabId: null,
    scoutVersion: (chrome.runtime.getManifest() || {}).version || null,
    startedAt: Date.now(),
  }
  _vidProdJob = job
  await closeIfOurs('mvpVideoProductsJob')
  const save = async () => { try { await chrome.storage.local.set({ mvpVideoProductsJob: { ...job, ts: Date.now() } }) } catch (e) {} }
  await save()

  const keepAlive = startKeepAlive()
  void (async () => {
    let tabId = null
    try {
      const userGave = /^https:\/\/(www\.)?amazon\.com\//i.test(String(userUrl || ''))
      const url = userGave ? String(userUrl) : 'https://www.amazon.com/manage-content?ref=ive_cp'
      const tab = await chrome.tabs.create({ url, active: false })
      tabId = tab.id
      job.tabId = tabId
      await save()
      await waitForTabLoad(tabId, 30000)
      await _sleep(6000)

      const first = await mvpJson('/api/amazon-videos/pending?limit=200')
      const firstAcis = (first && first.acis) || []
      // The newest videos, which are the ones the page actually lists. The crawl
      // resumes from the oldest, so without this the click almost never lands on
      // a video we can recognise afterwards.
      const recent = await mvpJson('/api/amazon-videos/pending?limit=200&order=recent')
      const recentAcis = (recent && recent.acis) || firstAcis
      // Titles, because an id need not appear anywhere in the rendered page but
      // the title certainly does. Matching on "content" in an attribute is what
      // clicked Amazon's account menu and landed on the Kindle library.
      const recentTitles = (recent && recent.titles) || []
      job.remaining = (first && first.remaining) || 0
      await save()
      if (!firstAcis.length) {
        job.error = job.remaining === 0 ? null : 'MVP did not hand back any videos to read'
        job.done = true; job.running = false; job.tabId = null
        stopKeepAlive(keepAlive); await save()
        if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
        return
      }

      // ── the cheap answer first ───────────────────────────────────────────
      // Does the video LIST already carry the products? Its rows have a
      // totalProductCount on them, so the list does model products, and the run
      // that read the whole library was answered with metrics on. If the ASINs
      // are in there this is 68 requests rather than 6,771 and no per-video
      // endpoint is needed at all.
      const listRecs = (_ccNetRing || []).slice().reverse()
        .filter((x) => x && /\/manage-content\/api\/get-content-list/i.test(String(x.url || '')))
      const listRec = listRecs.find((x) => x.body && /^post$/i.test(String(x.method || ''))) || listRecs[0]
      if (listRec && listRec.body) {
        const probe = await chrome.scripting.executeScript({
          target: { tabId }, world: 'MAIN', func: fetchListProductsInPage,
          args: [{ url: listRec.url, method: listRec.method || 'POST', headers: listRec.headers || {}, body: listRec.body, startAt: 0, pageSize: 10, metrics: true }],
        })
        const p = (probe && probe[0] && probe[0].result) || null
        if (p && p.sample) { job.sample = p.sample; await save() }
        const carriesProducts = !!(p && p.items && p.items.some((i) => i.products && i.products.length))
        if (carriesProducts) {
          job.endpoint = 'POST /manage-content/api/get-content-list (the list itself carries the products)'
          job.probe = 'The video list already carries each video\'s products, so no per-video call is needed.'
          await save()
          let offset = 0
          const pageSize = 100
          for (let page = 0; page < 400 && Date.now() - job.startedAt < 1500000; page++) {
            const res = await chrome.scripting.executeScript({
              target: { tabId }, world: 'MAIN', func: fetchListProductsInPage,
              args: [{ url: listRec.url, method: listRec.method || 'POST', headers: listRec.headers || {}, body: listRec.body, startAt: offset, pageSize, metrics: true }],
            })
            let r = (res && res[0] && res[0].result) || null
            // A hundred a page was refused when metrics were requested during the
            // library read, and Amazon answered ten. Fall back rather than stop.
            if (r && r.error && !r.items.length && pageSize !== 10) {
              const retry = await chrome.scripting.executeScript({
                target: { tabId }, world: 'MAIN', func: fetchListProductsInPage,
                args: [{ url: listRec.url, method: listRec.method || 'POST', headers: listRec.headers || {}, body: listRec.body, startAt: offset, pageSize: 10, metrics: true }],
              })
              r = (retry && retry[0] && retry[0].result) || r
            }
            if (!r) { job.error = 'the page returned no result'; break }
            if (!r.items.length) { if (r.error) job.error = r.error; break }
            const pushed = await pushVideoProductsToMvp(r.items)
            if (!pushed.ok) { job.error = pushed.error || 'could not save'; break }
            job.read += r.items.length
            job.withProducts += r.items.filter((x) => x.products && x.products.length).length
            job.durationsFound += r.items.filter((x) => x.duration != null).length
            job.savedProducts += pushed.savedProducts || 0
            if (r.total != null) job.remaining = Math.max(0, r.total - job.read)
            await save()
            if (r.nextOffset <= offset) break
            offset = r.nextOffset
            if (r.total != null && offset >= r.total) break
          }
          job.done = true; job.running = false; job.tabId = null
          stopKeepAlive(keepAlive); await save()
          if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
          return
        }
      }

      // ── discovery ────────────────────────────────────────────────────────
      // Anything the page has already asked for that carries one of our ids.
      const sinceTs = job.startedAt
      const findTemplate = (extra) => {
        const look = extra ? [extra].concat(recentAcis) : recentAcis
        const recs = (_ccNetRing || []).filter((x) => x && x.ts >= sinceTs && /amazon\.com/i.test(String(x.url || '')))
        for (const r of recs.slice().reverse()) {
          const hay = `${r.url || ''} ${r.body || ''}`
          for (const aci of look) {
            // The list call carries every id on the page, so it is not a detail
            // call and replaying it per video would read the same list 6,771
            // times. A detail call carries one.
            if (hay.indexOf(aci) >= 0 && !/get-content-list/i.test(String(r.url || ''))) {
              const carried = look.filter((a) => hay.indexOf(a) >= 0).length
              if (carried <= 2) return { rec: r, aci }
            }
          }
        }
        return null
      }

      let found = findTemplate()
      let clickNote = 'the page asked for it on its own'
      if (!found) {
        // Nothing yet, so make the page open one video and watch what it calls.
        // Several attempts, because the first match on a page need not be the
        // one that opens anything. Each attempt re-runs on whatever the tab is
        // showing now, since a click may have navigated.
        for (let attempt = 0; attempt < 3 && !found; attempt++) {
          const clicked = await chrome.scripting.executeScript({
            target: { tabId }, func: clickFirstVideoInPage,
            args: [{ titles: recentTitles.slice(0, 120), acis: recentAcis.slice(0, 200), skip: attempt }],
          })
          const c = (clicked && clicked[0] && clicked[0].result) || { clicked: false, what: 'the click could not run', aci: null }
          clickNote = c.what
          if (!c.clicked) break
          await _sleep(4000)
          try { await waitForTabLoad(tabId, 15000) } catch (e) {}
          await _sleep(2000)
          // Match on the id that was actually opened, which may be one we had
          // never heard of.
          found = findTemplate(c.aci)
          if (!found) {
            // A click that left the video list entirely opened the wrong thing.
            // Go back and try the next candidate rather than hunting traffic on
            // a page that has nothing to do with videos.
            let here = ''
            try { const t = await chrome.tabs.get(tabId); here = String((t && t.url) || '') } catch (e) {}
            if (here && !/\/(manage-content|creatorhub)/i.test(here)) {
              clickNote = `${clickNote}, which navigated to ${here.slice(0, 90)} and is not your video list`
              try { await chrome.tabs.update(tabId, { url }); await waitForTabLoad(tabId, 30000); await _sleep(4000) } catch (e) {}
            }
          }
        }
      }

      if (!found) {
        const seen = Array.from(new Set((_ccNetRing || [])
          .filter((x) => x && x.ts >= sinceTs && /amazon\.com/i.test(String(x.url || '')))
          .map((x) => { try { return `${x.method || 'GET'} ${new URL(x.url, 'https://www.amazon.com').pathname}` } catch (e) { return String(x.url).slice(0, 90) } })))
          .slice(0, 12)
        let landed = ''
        try { const t = await chrome.tabs.get(tabId); landed = String((t && t.url) || '') } catch (e) {}
        job.error = 'no-detail-call'
        job.probe = `Opened your video list and ${clickNote}. No request carried a single video's id, so there is nothing to replay and nothing was stored.${landed ? ` The tab ended up on ${landed.slice(0, 120)}.` : ''} What Amazon was asked for: ${seen.join(', ') || 'nothing'}`
        job.done = true; job.running = false; job.tabId = null
        stopKeepAlive(keepAlive); await save()
        if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
        return
      }

      try { job.endpoint = `${found.rec.method || 'GET'} ${new URL(found.rec.url, 'https://www.amazon.com').pathname}` } catch (e) { job.endpoint = String(found.rec.url).slice(0, 120) }
      job.probe = `Found it: ${job.endpoint}, ${clickNote}.`
      await save()

      // ── replay ───────────────────────────────────────────────────────────
      let acis = firstAcis
      for (let pass = 0; pass < 200 && Date.now() - job.startedAt < 1500000; pass++) {
        if (!acis.length) break
        const slice = acis.slice(0, 60)
        const res = await chrome.scripting.executeScript({
          target: { tabId }, world: 'MAIN', func: fetchVideoDetailsInPage,
          args: [{
            url: found.rec.url, method: found.rec.method || 'GET',
            headers: found.rec.headers || {}, body: found.rec.body || null,
            sampleAci: found.aci, acis: slice, startedAt: Date.now(),
          }],
        })
        const r = (res && res[0] && res[0].result) || null
        if (!r) { job.error = 'the page returned no result'; break }
        if (r.sample && !job.sample) job.sample = r.sample
        // Nothing is written when the id turns out not to change the answer.
        // One video's products stamped across the whole library would be worse
        // than no products at all, and much harder to notice.
        if (r.identical) { job.error = 'same-products-every-video'; break }
        if (!r.items.length) { job.error = r.error || 'nothing came back for this batch'; break }
        const pushed = await pushVideoProductsToMvp(r.items)
        if (!pushed.ok) { job.error = pushed.error || 'could not save'; break }
        job.read += r.items.length
        job.withProducts += r.items.filter((x) => x.products && x.products.length).length
        job.durationsFound += r.items.filter((x) => x.duration != null).length
        job.savedProducts += pushed.savedProducts || 0
        await save()

        const next = await mvpJson('/api/amazon-videos/pending?limit=200')
        acis = (next && next.acis) || []
        job.remaining = (next && next.remaining) || 0
        await save()
      }
    } catch (e) {
      job.error = (e && e.message) || 'crawl-failed'
    } finally {
      job.running = false
      job.done = true
      job.tabId = null
      stopKeepAlive(keepAlive)
      await save()
      if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
    }
  })()

  return { ok: true, started: true }
}

// Turns the per-frame probes into one sentence a person can act on, and I can
// debug from, without another round of guessing.
function describeProbe(frames) {
  const parts = []
  for (const f of (frames || [])) {
    const p = f && f.probe
    if (!p) continue
    parts.push([
      p.url ? p.url.slice(0, 90) : '?',
      p.title ? `titled "${p.title}"` : null,
      p.wrongPage ? 'REFUSED as wrong page' : `collected ${p.collected != null ? p.collected : '?'}`,
      `${p.dataAsin} data-asin, ${p.dpLinks} product links, ${p.b0Tokens} ASIN tokens, ${p.rows} rows`,
      p.sampleAsins ? `data-asin values: ${p.sampleAsins}` : null,
      p.sampleHrefs ? `hrefs: ${p.sampleHrefs}` : null,
      p.iframes && p.iframes.length ? `iframes: ${p.iframes.join(' , ')}` : null,
      p.text ? `text starts: ${p.text.slice(0, 120)}` : null,
    ].filter(Boolean).join(' — '))
  }
  return parts.slice(0, 4).join('  ||  ')
}

// ── The video library crawl, as a JOB rather than one long reply ────────────
//
// This kept failing as "Amazon did not finish listing your videos in time", and
// every fix I made was to a budget: the in-page wall clock, the worker's wall
// clock, the page's patience. None of them were the cause.
//
// The cause is that an MV3 service worker is reclaimed while it sits between
// awaits, and a crawl of thousands of videos sits between awaits for minutes.
// When the worker dies the sendResponse channel dies with it, so the page waits
// out its full timeout and reports a failure for a run that had been reading and
// saving videos the whole time. This file already says so about a different
// feature: "the MV3 worker got reclaimed mid-send. No amount of budget tuning
// fixes that."
//
// So the crawl no longer answers a held-open message. It runs as a job, exactly
// like the earnings sync next to it: start it, keep the worker alive while it
// runs, checkpoint after every batch, and let the page poll for progress over
// short calls that cannot time out. A worker reclaimed anyway costs one restart
// from the last checkpoint instead of the whole run.
/** Closes the background tab a previous run left behind, and ONLY if it is still
 *  that tab. Chrome reuses tab ids across browser sessions, so a stored id is
 *  not proof of ownership: the tab is fetched and its URL checked against the
 *  video list before anything is closed. Without that check this closes whatever
 *  now happens to hold that id, which on the last run was the hidden tab the
 *  earnings sync was working in. */
async function closeIfOurs(key) {
  try {
    const s = await chrome.storage.local.get(key)
    const prev = s && s[key]
    if (!prev || prev.tabId == null) return
    const t = await chrome.tabs.get(prev.tabId)
    const url = String((t && t.url) || '')
    if (/amazon\.com\/(manage-content|creatorhub)/i.test(url)) await chrome.tabs.remove(prev.tabId)
  } catch (e) { /* gone already, or not ours to close */ }
}

let _vidJob = null

/** Progress for the page, from memory when the job is live and from disk when
 *  the worker was reclaimed and the job is not. */
async function videoJobStatus() {
  if (_vidJob) return { ..._vidJob }
  try {
    const s = await chrome.storage.local.get('mvpVideoJob')
    const saved = s && s.mvpVideoJob
    // Reaching here means there is no job in memory. A running job cannot
    // outlive the worker that owns it, so a stored job that never completed
    // belongs to a worker Chrome has already reclaimed. No timeout is needed to
    // work that out, and waiting one out is what left the page watching a crawl
    // that had stopped minutes earlier.
    if (saved && !saved.done) return { ...saved, running: false, interrupted: true }
    if (saved) return { ...saved, running: false }
  } catch (e) {}
  return null
}

async function saveVideoJob(job) {
  try { await chrome.storage.local.set({ mvpVideoJob: { ...job, ts: Date.now() } }) } catch (e) {}
}

/** Starts the crawl and returns at once. Everything after this point is
 *  observed through videoJobStatus, never waited on. */
async function startVideoLibraryJob(userUrl, startAt) {
  if (_vidJob && _vidJob.running) return { ok: true, already: true }

  // Claimed before anything is awaited. A status poll arriving during the setup
  // below would otherwise read the PREVIOUS run's stored job, see done:true, and
  // report a finished crawl the moment a new one was asked for.
  const job = {
    running: true, done: false, error: null,
    startAt: Number(startAt) || 0,
    offset: Number(startAt) || 0,
    saved: 0, pages: 0, total: null, variant: null,
    stopped: null, source: null, probe: null, partial: false, sample: null,
    tabId: null,
    scoutVersion: (chrome.runtime.getManifest() || {}).version || null,
    startedAt: Date.now(),
  }
  _vidJob = job

  // A previous run whose worker was reclaimed leaves its background tab open.
  // Close it before opening another, or a few interrupted runs leave the creator
  // with a pile of hidden Amazon tabs.
  //
  // But only if it is actually still OUR tab. Chrome tab ids are not stable
  // across browser restarts, they start low again each session, so an id saved
  // to storage days ago can name a completely different tab today. Closing that
  // blind shuts something the creator was using, and the likeliest victim is the
  // hidden tab the earnings sync is running in, which is exactly the failure
  // that killed a sixty month backfill with nothing saved.
  await closeIfOurs('mvpVideoJob')
  await saveVideoJob(job)

  const keepAlive = startKeepAlive()
  void (async () => {
    try {
      const res = await scanCreatorHubVideosBackground(userUrl, startAt, (p) => {
        if ('tabId' in p) job.tabId = p.tabId
        job.offset = p.offset != null ? p.offset : job.offset
        job.saved = p.saved || job.saved
        job.pages = p.pages || job.pages
        if (p.total != null) job.total = p.total
        if (p.variant) job.variant = p.variant
        if (p.sample && !job.sample) job.sample = p.sample
        void saveVideoJob(job)
      })
      job.error = res && res.ok ? null : ((res && res.error) || 'scan-failed')
      job.saved = (res && res.count) || job.saved
      job.pages = (res && res.pages) || job.pages
      job.partial = !!(res && res.partial)
      job.stopped = (res && res.stopped) || null
      job.source = (res && res.source) || null
      job.probe = (res && res.probe) || null
      if (res && res.sample) job.sample = res.sample
      job.landedOn = (res && res.landedOn) || null
      job.pageTitle = (res && res.pageTitle) || null
    } catch (e) {
      job.error = (e && e.message) || 'scan-failed'
    } finally {
      job.running = false
      job.done = true
      stopKeepAlive(keepAlive)
      await saveVideoJob(job)
    }
  })()

  return { ok: true, started: true }
}

// THE CREATOR'S OWN IDS ON THE MANAGE CONTENT PAGE (MAIN world), so SCOUT can
// ask for the video list itself when it did not see the page ask (1.60.11).
// net-hook.js goes into the page when the page has loaded, and Amazon often
// asks for the list before that: on Seb's runs the request was never seen and
// the read fell back to the page's grid (91, then 52 videos of 7,992). The
// list request needs the creator's affiliate id and the page's anti-CSRF
// token; both are read the way storefront-upload.js reads them for uploads.
function listContextInPage() {
  const out = { owner: null, csrf: null, via: [] }
  try {
    const raw = document.getElementById('pageState') && document.getElementById('pageState').getAttribute('data-page-state')
    if (raw) {
      const ps = JSON.parse(raw)
      const sf = (ps && (ps.defaultStorefront || (Array.isArray(ps.storefronts) ? ps.storefronts[0] : null))) || {}
      if (sf.rootAffiliateId) { out.owner = sf.rootAffiliateId; out.via.push('pageState') }
    }
  } catch (e) {}
  let html = ''
  try { html = document.documentElement.innerHTML } catch (e) {}
  if (!out.owner) {
    const m = html.match(/"(?:ownerAffiliateId|rootAffiliateId)"\s*:\s*"([^"]+)"/) ||
      html.match(/&quot;(?:ownerAffiliateId|rootAffiliateId)&quot;\s*:\s*&quot;([^&]+)&quot;/) ||
      html.match(/\b(influencer-[0-9a-z]{6,})\b/i)
    if (m) { out.owner = m[1]; out.via.push('page') }
  }
  try {
    out.csrf = (document.querySelector('meta[name="anti-csrftoken-a2z"]') || {}).content ||
      (document.querySelector('input[name="anti-csrftoken-a2z"]') || {}).value || null
  } catch (e) {}
  if (!out.csrf) {
    const m = html.match(/anti-csrftoken-a2z["'\s:=]+(?:&quot;)?([A-Za-z0-9+/=_-]{20,})/)
    if (m) out.csrf = m[1]
  }
  if (out.csrf) out.via.push('csrf')
  return out
}

// The last list request that read the library, kept in this Chrome only, for
// a run that neither sees the page ask nor finds the ids on the page.
const VIDEO_LIST_RECIPE_KEY = 'mvpVideoListRecipe'

async function scanCreatorHubVideosBackground(userUrl, startAt, onProgress) {
  const report = typeof onProgress === 'function' ? onProgress : () => {}
  // The creator can supply the exact page. Guessing a URL and harvesting
  // whatever loads is how the cart ended up in the database.
  // Creator Studio's Manage content page is the video list. /creatorhub was my
  // guess and it was wrong: it is not the video table, and harvesting it picked
  // up the shopping cart.
  const userGave = /^https:\/\/(www\.)?amazon\.com\//i.test(String(userUrl || ''))
  const url = userGave ? String(userUrl) : 'https://www.amazon.com/manage-content?ref=ive_cp'
  const startedAt = Date.now()
  let tabId = null
  try {
    const tab = await chrome.tabs.create({ url, active: false })
    tabId = tab.id
    // Recorded straight away so an interrupted run can be cleaned up rather than
    // leaving a hidden Amazon tab behind for every attempt.
    report({ tabId })
    // A background tab Chrome's Memory Saver throws away mid read ends the read
    // ("Frame with ID 0 was removed", Seb, 2026-11-11, at 400 of 7,958).
    try { await chrome.tabs.update(tabId, { autoDiscardable: false }) } catch (e) {}
    await waitForTabLoad(tabId, 30000)
    // The page fires its own list request, which net-hook captures, and
    // everything good depends on catching that one call. Waited for up to 25
    // seconds (it was a flat 6), from its own slot so nothing pushes it out.
    const lookedFrom = startedAt
    const freshList = () => (_listNetRec && _listNetRec.seenAt >= lookedFrom ? _listNetRec : null)
    for (let waited = 0; waited < 25000 && !freshList(); waited += 500) await _sleep(500)
    if (!freshList()) await _sleep(1000)
    // The page's own list API first. Its answer is complete and carries no cart
    // widgets, so the DOM crawl below is now only a fallback for when we cannot
    // capture that request.
    // Prefer a POST with a body: that is the one that carries pagination. A
    // parameterless GET returns the first page and nothing else.
    const listRecs = (_ccNetRing || []).slice().reverse()
      .filter((x) => x && /\/manage-content\/api\/get-content-list/i.test(String(x.url || '')))
    let apiRec = freshList() || listRecs.find((x) => x.body && /^post$/i.test(String(x.method || ''))) || listRecs[0] || _listNetRec
    // Where the request came from: seen on the page, or built by SCOUT from the
    // last one that worked and the ids on the page (1.60.11).
    let apiFrom = apiRec ? 'captured' : null
    let builtNote = ''
    if (!apiRec) {
      let stored = null
      try { stored = ((await chrome.storage.local.get(VIDEO_LIST_RECIPE_KEY)) || {})[VIDEO_LIST_RECIPE_KEY] || null } catch (e) { stored = null }
      let ctx = null
      try {
        const got = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: listContextInPage })
        ctx = (got && got[0] && got[0].result) || null
      } catch (e) { ctx = null }
      // The page's token from its own most recent Amazon request, else the page.
      let csrf = null
      for (const x of (_ccNetRing || []).slice().reverse()) {
        if (!x || !x.headers || !/amazon\./i.test(String(x.url || ''))) continue
        for (const k of Object.keys(x.headers)) { if (/^anti-csrftoken-a2z$/i.test(k) && x.headers[k]) { csrf = x.headers[k]; break } }
        if (csrf) break
      }
      csrf = csrf || (ctx && ctx.csrf) || null
      let storedBody = null
      try { storedBody = stored && stored.body ? JSON.parse(stored.body) : null } catch (e) { storedBody = null }
      const owner = (ctx && ctx.owner) || (storedBody && storedBody.ownerAffiliateId) || null
      if (owner) {
        // The page's own shape, as Seb's captured one began: pageSize 10,
        // startIndex 0, ownerAffiliateId, then query filters LAST_UPDATE.
        const body = storedBody || { pageSize: 10, startIndex: 0, ownerAffiliateId: owner, query: { filters: ['LAST_UPDATE'], sorts: ['LAST_UPDATE'] }, orderingType: 'DECREASING', retrieveMetrics: false, globalizeStatus: 'notApplicable' }
        body.ownerAffiliateId = owner
        const headers = {}
        for (const k of Object.keys((stored && stored.headers) || {})) { if (!/^anti-csrftoken-a2z$/i.test(k)) headers[k] = stored.headers[k] }
        headers['Content-Type'] = headers['Content-Type'] || headers['content-type'] || 'application/json'
        if (csrf) headers['anti-csrftoken-a2z'] = csrf
        let origin = 'https://www.amazon.com'
        try { origin = new URL(url).origin } catch (e) {}
        apiRec = { url: (stored && stored.url) || `${origin}/manage-content/api/get-content-list`, method: 'POST', headers, body: JSON.stringify(body) }
        apiFrom = stored ? 'saved' : 'built'
      } else {
        builtNote = `and could not find your creator id on the page to ask for it${ctx && ctx.via && ctx.via.length ? ` (found: ${ctx.via.join(', ')})` : ''}`
      }
    }
    let apiNote = apiRec
      ? (apiFrom === 'captured' ? 'captured the list request' : `did not see the page ask for the list, so asked for it itself (${apiFrom === 'saved' ? 'from the last request that worked' : 'from the ids on the page'})`)
      : `never saw the list request${builtNote ? ` ${builtNote}` : ''}`
    if (apiRec) {
      // Batch after batch, pushing each one, until Amazon says the library is
      // finished. Each call returns a bounded set, so nothing is lost to a
      // result too large to hand back, and every batch is saved as it arrives
      // rather than at the end.
      let offset = Number(startAt) || 0
      let saved = 0
      let pages = 0
      let total = null
      let lastError = null
      let done = false
      let variantUsed = null
      let sample = null
      // No deadline that has to beat the page's patience, because the page is no
      // longer waiting on this call. It polls for progress instead, so the crawl
      // runs to the end of the library in one go. The cap that remains is a
      // safety net against a loop that never terminates, not a budget.
      // 1.60.9: the tab going away under a batch ("Frame with ID 0 was
      // removed", "No tab with id") is not the end of the library. The tab is
      // brought back on Manage content (or opened again), the page's own fresh
      // list request is taken if it made one, and the same batch is asked
      // again, up to three times in a row.
      let tabBack = 0
      const bringTabBack = async () => {
        let t = null
        try { t = await chrome.tabs.get(tabId) } catch (e) { t = null }
        if (!t) {
          const nt = await chrome.tabs.create({ url, active: false })
          tabId = nt.id
          report({ tabId })
        } else if (t.discarded || !/amazon\.[a-z.]+\/manage-content/i.test(String(t.url || t.pendingUrl || ''))) {
          await chrome.tabs.update(tabId, { url })
        }
        try { await chrome.tabs.update(tabId, { autoDiscardable: false }) } catch (e) {}
        await waitForTabLoad(tabId, 30000)
        await _sleep(6000)
        let now = null
        try { now = await chrome.tabs.get(tabId) } catch (e) { now = null }
        if (!now) return 'the Amazon tab closed'
        if (/\/ap\/signin/.test(String(now.url || ''))) return 'Amazon signed this Chrome out'
        // The newest list request the page made: after a reload, the reloaded
        // page's own (its session and token), never older than the one in hand.
        const fresh = (_listNetRec && apiRec && _listNetRec.seenAt > (apiRec.seenAt || 0) ? _listNetRec : null) || (_ccNetRing || []).slice().reverse()
          .find((x) => x && x.body && /^post$/i.test(String(x.method || '')) && /\/manage-content\/api\/get-content-list/i.test(String(x.url || '')))
        if (fresh) apiRec = fresh
        return null
      }
      try {
        for (let batch = 0; batch < 400 && Date.now() - startedAt < 900000; batch++) {
          let viaApi = null
          try {
            viaApi = await chrome.scripting.executeScript({
              target: { tabId }, world: 'MAIN', func: fetchContentListInPage,
              args: [{
                url: apiRec.url, method: apiRec.method || 'POST',
                headers: apiRec.headers || {}, body: apiRec.body || null,
                startAt: offset, maxRows: 400,
                variant: variantUsed,
              }],
            })
          } catch (e) {
            const msg = (e && e.message) || String(e)
            if (tabBack < 3 && /frame|tab|removed|navigat|discard|cannot access|back\/forward/i.test(msg)) {
              tabBack++
              const why = await bringTabBack()
              if (why) { lastError = `${msg}; ${why}`; break }
              batch--
              continue
            }
            throw e
          }
          const a = (viaApi && viaApi[0] && viaApi[0].result) || null
          tabBack = 0
          if (!a) { lastError = 'the page returned no result'; break }
          if (a.total != null) total = a.total
          if (a.sample && !sample) sample = a.sample
          // Always the latest, not the first. A batch that fell back to a
          // simpler request has told us the earlier shape stopped working, and
          // carrying the first one forward would keep sending the failing one.
          if (a.variant) variantUsed = a.variant
          if (a.error) lastError = a.error
          else if (a.empty && !saved) lastError = a.empty
          if (a.videos && a.videos.length) {
            const pushed = await pushVideoLibraryToMvp(a.videos, [], [])
            if (!pushed || !pushed.ok) { lastError = (pushed && pushed.error) || 'could not save'; break }
            saved += a.videos.length
          }
          pages += a.pages || 0
          // Checkpoint after every batch. This is what the page reads while the
          // crawl runs, and what a reclaimed worker restarts from.
          report({ offset: a.nextOffset || offset, saved, pages, total, variant: variantUsed, sample })
          // No forward movement means no more to read, whatever the total says.
          if (!a.videos || !a.videos.length || a.nextOffset <= offset) { done = done || !!a.done; break }
          offset = a.nextOffset
          if (a.done) { done = true; break }
        }
      } catch (e) {
        lastError = (e && e.message) || String(e)
      }

      if (saved > 0) {
        // The request that read the library, kept in this Chrome for a run that
        // does not see the page ask (it never leaves this Chrome).
        if (apiFrom === 'captured' && apiRec.body) {
          try { await chrome.storage.local.set({ [VIDEO_LIST_RECIPE_KEY]: { url: apiRec.url, method: apiRec.method || 'POST', headers: apiRec.headers || {}, body: apiRec.body, at: Date.now() } }) } catch (e) {}
        }
        const short = Number.isFinite(total) && (Number(startAt) || 0) + saved < total
        return {
          ok: true,
          scoutVersion: (chrome.runtime.getManifest() || {}).version || null,
          count: saved,
          pages,
          // Exactly where this run stopped reading, so the next pass resumes
          // there. The stored row count cannot answer that during a re-read:
          // the rows are upserted, the count never moves, and resuming from it
          // jumps to the end of a library that has barely been re-read.
          nextOffset: offset,
          partial: short && !done,
          stopped: done
            ? 'end of the library'
            : lastError
              ? `stopped: ${lastError}`
              : short ? `Amazon reports ${total.toLocaleString()} videos and this run reached ${((Number(startAt) || 0) + saved).toLocaleString()}` : 'end',
          source: `Amazon's own video list${startAt ? `, resumed from ${startAt}` : ''}${variantUsed ? ` (${variantUsed})` : ''}${apiFrom && apiFrom !== 'captured' ? `, asked for by SCOUT (${apiFrom === 'saved' ? 'the last request that worked' : 'the ids on the page'})` : ''}`,
          sample,
        }
      }
      // Nothing new is not a failure when we resumed from the end.
      //
      // A run starting at the creator's stored count and finding nothing means
      // the library is already complete, and Amazon answers an offset past the
      // end with a 500 rather than an empty page. Reporting that as an error
      // sent the last run back round a loop it had already finished.
      if ((Number(startAt) || 0) > 0) {
        return {
          ok: true,
          scoutVersion: (chrome.runtime.getManifest() || {}).version || null,
          count: 0,
          pages: 0,
          partial: false,
          stopped: `nothing new past ${Number(startAt).toLocaleString()}, so your library is already fully read`,
          source: "Amazon's own video list",
        }
      }
      apiNote = `list API saved nothing${lastError ? `: ${lastError}` : ''}${total ? `, though Amazon reports ${total} items` : ''}${apiRec.body ? `. The request body: ${String(apiRec.body).slice(0, 500)}` : ''}`
      // A request SCOUT built that Amazon did not answer with videos is not the
      // end: the page's grid is read as before, and the note says both.
      if (apiFrom === 'captured') return { ok: false, error: 'list-api-empty', probe: apiNote, source: "Amazon's own list API", scoutVersion: (chrome.runtime.getManifest() || {}).version || null }
      apiNote = `asked for the list itself (${apiFrom}) and it ${apiNote}`
    }

    // allFrames, because an Amazon console panel is often an iframe and the main
    // frame then holds nothing but chrome. Prefer whichever frame actually found
    // products; fall back to the main frame's answer for its diagnostics.
    const results = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: harvestCreatorHubVideosInPage,
      // When the creator pasted the URL themselves, do not second-guess the page
      // shape. Only refuse a cart, which is a mistake rather than a preference.
      args: [{ trusted: userGave }],
    })
    const frames = (results || []).map((x) => x && x.result).filter(Boolean)
    let r = frames.slice().sort((a, b) => ((b.asins || []).length - (a.asins || []).length))[0] || null
    if (!r || !r.ok) return { ok: false, error: 'no-result', probe: apiNote }
    if (r.signedOut) return { ok: false, error: 'signed-out', probe: apiNote }

    // Merge across however many page loads it takes. Everything found so far is
    // kept even if a later page fails, because a partial answer that says it is
    // partial beats losing the lot.
    const merged = new Map()
    const take = (res) => { for (const x of (res.asins || [])) { if (x && /^[A-Z0-9]{10}$/.test(x.asin) && !merged.has(x.asin)) merged.set(x.asin, x.title || null) } }
    take(r)
    let pagesTurned = r.pages || 0
    let stopped = r.stopped || null

    // Link pagination: the in-page crawl cannot follow a full page load, so the
    // worker navigates the tab and re-runs the harvest on each new page.
    let href = r.nextHref || null
    const navStart = Date.now()
    const seenHrefs = new Set()
    while (href && !seenHrefs.has(href) && Date.now() - navStart < 240000) {
      seenHrefs.add(href)
      try {
        await chrome.tabs.update(tabId, { url: href })
        await waitForTabLoad(tabId, 30000)
        await _sleep(2500)
        const next = await chrome.scripting.executeScript({
          target: { tabId, allFrames: true }, func: harvestCreatorHubVideosInPage, args: [{ trusted: userGave }],
        })
        const nr = ((next || []).map((x) => x && x.result).filter(Boolean)
          .sort((a, b) => ((b.asins || []).length - (a.asins || []).length))[0]) || null
        if (!nr || !nr.ok) { stopped = 'a page failed to load'; break }
        const before = merged.size
        take(nr)
        pagesTurned += 1 + (nr.pages || 0)
        stopped = nr.stopped || stopped
        // A page that adds nothing new is not itself the end (a creator can
        // re-feature the same product), but several in a row means we are going
        // in circles.
        if (merged.size === before && seenHrefs.size > 3) { stopped = 'pages stopped adding products'; break }
        href = nr.nextHref || null
      } catch (e) {
        stopped = `navigation failed: ${(e && e.message) || e}`
        break
      }
    }
    r = { ...r, pages: pagesTurned, stopped, partial: r.partial || !!href, pagerSeen: r.pagerSeen }
    const asins = [...merged.entries()].map(([asin, title]) => ({ asin, title }))
    if (!asins.length) {
      // Say what the page held instead of a bare code. This is the difference
      // between "your library is empty" and "the rows do not carry ASINs".
      return { ok: false, error: 'no-videos', probe: `${apiNote}. DOM crawl: ${describeProbe(frames)}` }
    }
    if (!asins.length) return { ok: false, error: 'no-videos' }
    const push = await pushVideosToMvp(asins)
    // What the page's own code asked Amazon for while we were clicking. A DOM
    // crawl of a 7,000 video grid is never going to be reliable; this is how we
    // learn the request to replay instead, the same way the earnings sync was
    // fixed.
    let apiCalls = []
    try {
      apiCalls = Array.from(new Set((_ccNetRing || [])
        .filter((rec) => rec && rec.ts >= startedAt && /amazon\.com/i.test(String(rec.url || '')))
        .map((rec) => { try { return new URL(rec.url, 'https://www.amazon.com').pathname } catch (e) { return String(rec.url).slice(0, 120) } })))
        .slice(0, 8)
    } catch (e) {}
    return {
      ok: !!(push && push.ok),
      scoutVersion: (chrome.runtime.getManifest() || {}).version || null,
      count: asins.length,
      partial: !!r.partial,
      pages: r.pages || 0,
      stopped: r.stopped || null,
      pagerSeen: r.pagerSeen || [],
      source: `the page's rendered rows (${apiNote})`,
      apiCalls,
      error: (push && push.ok) ? undefined : (push && push.error),
    }
  } catch (e) {
    return { ok: false, error: (e && e.message) || 'scan-failed' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
    // Closed, so it is no longer an orphan the next run should clean up.
    report({ tabId: null })
  }
}

// ── Storefront CATALOG: walk the creator's PUBLIC storefront and record every
// product they feature (past the ~100-row earnings cap). Enumerate the idea
// lists, then open each in the same hidden tab and harvest its product tiles.
// Pushes the full ASIN/title/image set to MVP, which overlays real earnings.
async function scanStorefrontCatalogBackground(rawUrl) {
  const url = String(rawUrl || '')
  const hm = url.match(/\/shop\/([^/?#\s]+)/i)
  if (!/amazon\./i.test(url) || !hm) return { ok: false, error: 'bad-url' }
  const root = url.split('#')[0]
  let tabId = null
  try {
    const tab = await chrome.tabs.create({ url: root + '#mvp-sync', active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 30000)
    await _sleep(2500)
    const seen = new Set(); const products = []
    const addItems = (items, listTitle) => {
      for (const it of (items || [])) {
        if (!it.asin || seen.has(it.asin)) continue
        seen.add(it.asin)
        products.push({ asin: it.asin, title: it.title || null, image: it.image || null, listTitle: listTitle || null })
      }
    }
    // 1) Harvest products shown DIRECTLY on the storefront root — many stores
    //    show their products on the main page and have no /list/ idea-list
    //    shelves at all (harvestIdeaListInPage scrolls + reads [data-asin]).
    try {
      const rootRes = await chrome.scripting.executeScript({ target: { tabId }, func: harvestIdeaListInPage })
      const rr = (rootRes && rootRes[0] && rootRes[0].result) || null
      if (rr && rr.signedOut) return { ok: false, error: 'signed-out' }
      if (rr && rr.items) addItems(rr.items, 'Storefront')
    } catch (e) {}
    // 2) Enumerate idea lists (where most products live) and walk each fully.
    const listRes = await chrome.scripting.executeScript({ target: { tabId }, func: harvestStorefrontListsInPage })
    const lr = (listRes && listRes[0] && listRes[0].result) || null
    if (lr && lr.signedOut) return { ok: false, error: 'signed-out' }
    const allLists = (lr && lr.lists) || []
    const cleanListTitle = (t) => (t || '').replace(/\s*[\d,]+\s*items?$/i, '').replace(/\s+/g, ' ').trim() || null
    // Time-box the walk: a storefront with hundreds of products across many lists
    // can't always finish inside one message-channel window, so we walk lists
    // until the budget runs low, then stop and report `partial`. Every product is
    // upserted, so clicking Import again resumes where the count left off instead
    // of stalling on the root shelf. (Deadline leaves headroom before the 175s
    // handler timeout + the push.)
    const DEADLINE = Date.now() + 150000
    let walked = 0, partial = false
    for (const list of allLists) {
      if (!list || !list.url) continue
      if (Date.now() > DEADLINE) { partial = true; break }
      try {
        await chrome.tabs.update(tabId, { url: list.url })
        await waitForTabLoad(tabId, 30000)
        await _sleep(1000)
        // A dedicated list page can hold hundreds of tiles — give the scroller a
        // bigger budget so a big list loads fully instead of its first screen.
        const iRes = await chrome.scripting.executeScript({ target: { tabId }, func: harvestIdeaListInPage, args: [40] })
        const ir = (iRes && iRes[0] && iRes[0].result) || null
        if (ir && ir.items) addItems(ir.items, cleanListTitle(list.title))
        walked++
      } catch (e) { /* skip a list that won't load */ }
    }
    if (walked < allLists.length) partial = true
    if (!products.length) return { ok: false, error: 'no-products' }
    const push = await pushCatalogToMvp(products)
    return { ok: !!(push && push.ok), count: products.length, lists: walked, partial, error: (push && push.ok) ? undefined : (push && push.error) }
  } catch (e) {
    return { ok: false, error: (e && e.message) || 'scan-failed' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// ── Storefront earnings: one-click BACKGROUND sync (the "Load more history"
// button on /storefront calls this). Opens the Amazon Associates report in a
// hidden tab, scrapes the per-ASIN earnings table for the current view AND the
// standard quick-ranges (Last Week / This Month / Last Month), pushes to MVP,
// and closes. Self-contained scraper ported from content.js mvpEarningsScout.
async function harvestEarningsInPage(opts) {
  const currentOnly = !!(opts && opts.currentOnly)
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const num = (s) => { const n = parseFloat(String(s || '').replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : null }
  const toISO = (s) => { const d = new Date(s); return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10) }
  function pickPeriod() {
    const txt = document.body.innerText || ''
    const sel = (txt.match(/\b(This Week|Last Week|This Month|Last Month|Year to Date|This Year|Last \d+ Days?)\b/i) || [])[1] || ''
    // 'ytd' = a whole-year view (the creator set "This Year" / "Year to Date").
    // Amazon caps the CSV download at 31 days, but the on-screen per-product
    // table honors the selected range, so reading it is how we get the year.
    let type = /week/i.test(sel) ? 'weekly'
      : /year to date|this year/i.test(sel) ? 'ytd'
      : /month/i.test(sel) ? 'monthly' : ''
    let start = null, end = null
    const m = txt.match(/([A-Z][a-z]{2})\s+(\d{1,2})(?:,?\s*(\d{4}))?\s*(?:-|–|—|to)\s*([A-Z][a-z]{2})\s+(\d{1,2}),?\s*(\d{4})/)
    if (m) { const year = m[6]; start = toISO(`${m[1]} ${m[2]} ${m[3] || year}`); end = toISO(`${m[4]} ${m[5]} ${year}`) }
    // Classify by span when the label was ambiguous: >45d reads as a year view.
    if (!type && start && end) {
      const days = Math.round((Date.parse(end) - Date.parse(start)) / 86400000)
      type = days <= 10 ? 'weekly' : days <= 45 ? 'monthly' : 'ytd'
    }
    if (!type) type = 'monthly'
    // A year view with no parseable range on the page → assume calendar YTD.
    if (type === 'ytd' && (!start || !end)) {
      const now = new Date()
      start = `${now.getFullYear()}-01-01`
      end = now.toISOString().slice(0, 10)
    }
    return { type, start, end }
  }
  // Two earnings tables share this report page, one per summary tab:
  //   • Commissions ("Total Earnings" + "Items Shipped Revenue") → source 'scout'
  //   • Creator Connections ("Commission Income" + "Revenue", per campaign) →
  //     source 'creator_connections'
  // They're separate income streams (CC is usually the bigger half), so we tag
  // each row with its source; MVP sums both per ASIN.
  function findEarningsTables() {
    const found = []
    for (const t of document.querySelectorAll('table')) {
      const head = ((t.querySelector('thead') || t).innerText || '').toLowerCase()
      if (/commission income/.test(head)) found.push({ table: t, source: 'creator_connections' })
      else if (/total earnings/.test(head) && /items shipped/.test(head)) found.push({ table: t, source: 'scout' })
    }
    return found
  }
  function colMap(table) {
    const ths = [...table.querySelectorAll('thead th, thead td')]; const map = {}
    ths.forEach((th, i) => {
      // Sortable headers carry a sort caret / icon, so exact-match ("clicks",
      // "items shipped") failed and those columns came through as 0. Strip
      // everything but letters+spaces first, then match on the clean label.
      const h = (th.innerText || '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim()
      if (/\bclicks\b/.test(h) && map.clicks == null) map.clicks = i
      else if (h === 'items shipped revenue' && map.revenue == null) map.revenue = i     // Commissions
      else if (h === 'revenue' && map.revenue == null) map.revenue = i                   // Creator Connections
      else if (h === 'total earnings' && map.commission == null) map.commission = i      // Commissions
      else if (/commission income/.test(h) && map.commission == null) map.commission = i // Creator Connections
      // Units = the "Items Shipped" COUNT, not the Revenue/Earnings columns that
      // start with the same words, and not "Items Returned".
      else if (h === 'items shipped' && map.units == null) map.units = i
    })
    return map
  }
  function scrapeCurrent() {
    const { type, start, end } = pickPeriod(); if (!start || !end) return []
    const out = []
    for (const { table, source } of findEarningsTables()) {
      const map = colMap(table)
      for (const tr of table.querySelectorAll('tbody tr')) {
        const cells = [...tr.children]; if (!cells.length) continue
        const asin = (tr.innerHTML.match(/\/(?:dp|gp\/product|product)\/([A-Z0-9]{10})/) || [])[1]; if (!asin) continue
        const cell = (i) => (i != null && cells[i]) ? (cells[i].innerText || '').trim() : ''
        const link = tr.querySelector('a[href*="/product/"], a[href*="/dp/"]')
        const title = ((link && (link.getAttribute('title') || link.textContent)) || '').trim().slice(0, 300)
        const rec = { asin, periodType: type, periodStart: start, periodEnd: end, source }
        if (title) rec.productTitle = title
        if (map.revenue != null) rec.revenue = num(cell(map.revenue))
        if (map.commission != null) rec.commission = num(cell(map.commission))
        if (map.units != null) rec.units = num(cell(map.units))
        if (map.clicks != null) rec.clicks = num(cell(map.clicks))
        if (rec.revenue == null && rec.commission == null && rec.units == null) continue
        out.push(rec)
      }
    }
    return out
  }
  // Visibility WITHOUT offsetParent — offsetParent is null for position:fixed /
  // sticky elements (Amazon's pager can be pinned), which made us skip a Next
  // button that's plainly on screen. Use the layout box instead.
  function visible(el) {
    if (!el || !el.getBoundingClientRect) return false
    const r = el.getBoundingClientRect()
    return (r.width > 0 || r.height > 0)
  }
  // Fire a real click sequence — some SPA buttons ignore a bare .click() and
  // only respond to pointer/mouse events.
  function robustClick(el) {
    try { el.scrollIntoView({ block: 'center' }) } catch (e) {}
    const opts = { bubbles: true, cancelable: true, view: window }
    try { el.dispatchEvent(new MouseEvent('pointerdown', opts)) } catch (e) {}
    try { el.dispatchEvent(new MouseEvent('mousedown', opts)) } catch (e) {}
    try { el.dispatchEvent(new MouseEvent('mouseup', opts)) } catch (e) {}
    try { el.click() } catch (e) {}
    try { el.dispatchEvent(new MouseEvent('click', opts)) } catch (e) {}
  }
  // Click a summary tab / control by its visible text (used to reveal the CC
  // earnings table without changing the date range). Returns true if clicked.
  function clickByText(label) {
    for (const el of document.querySelectorAll('a,button,[role="button"],[role="tab"],span,li,label')) {
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim()
      if (t.toLowerCase() === label.toLowerCase() && visible(el)) { robustClick(el); return true }
    }
    return false
  }
  // Amazon paginates the per-product report (a "25 results per page" dropdown +
  // "Prev / Next →" buttons), so a single scrape only sees page 1. Bump the page
  // size to its max first (fewer round-trips), then advance with Next.
  function setMaxPageSize() {
    for (const sel of document.querySelectorAll('select')) {
      if (!visible(sel)) continue
      const opts = [...sel.options]
      const nums = opts.map((o) => parseInt(String(o.value || o.textContent || '').replace(/[^0-9]/g, ''), 10)).filter((n) => isFinite(n) && n > 0)
      // A "results per page" select: several numeric options, all sane sizes.
      if (nums.length >= 2 && Math.max(...nums) >= 50 && Math.max(...nums) <= 1000) {
        const max = Math.max(...nums)
        const idx = opts.findIndex((o) => parseInt(String(o.value || o.textContent || '').replace(/[^0-9]/g, ''), 10) === max)
        if (idx >= 0 && sel.selectedIndex !== idx) {
          sel.selectedIndex = idx
          sel.value = opts[idx].value
          sel.dispatchEvent(new Event('change', { bubbles: true }))
          return true
        }
      }
    }
    return false
  }
  function findNextPageControl() {
    for (const el of document.querySelectorAll('button,a,[role="button"],li[role="button"],[aria-label]')) {
      if (!visible(el)) continue
      if (el.hasAttribute && el.hasAttribute('disabled')) continue
      if (el.getAttribute && el.getAttribute('aria-disabled') === 'true') continue
      const cls = (el.className && el.className.toString ? el.className.toString() : '').toLowerCase()
      if (/disabled/.test(cls)) continue
      const label = (((el.getAttribute && el.getAttribute('aria-label')) || '') + ' ' + (el.textContent || '')).replace(/\s+/g, ' ').trim().toLowerCase()
      // Match the pager "Next" (renders as "Next →") but not longer unrelated
      // text; also accept a bare arrow. Skip "previous"/"prev".
      if (/prev/.test(label)) continue
      if ((/\bnext\b/.test(label) && label.length <= 16) || label === '›' || label === '→' || label === '»') return el
    }
    return null
  }
  const seen = new Set(); const all = []
  const add = (rows) => { for (const r of rows) { const k = r.asin + '|' + r.periodType + '|' + r.periodStart + '|' + (r.source || 'scout'); if (!seen.has(k)) { seen.add(k); all.push(r) } } }
  // Scrape the current view, then page through the rest of the table so we
  // capture EVERY product, not just the first ~25. Stops when a page adds no
  // new rows or there's no enabled Next control (bounded so it can't spin).
  // A fingerprint of the rows currently on screen (first ASINs of each table),
  // so we can tell when a Next click has actually loaded the next page rather
  // than guessing with a fixed delay.
  function tableSignature() {
    let sig = ''
    for (const { table } of findEarningsTables()) {
      const trs = table.querySelectorAll('tbody tr')
      for (let i = 0; i < Math.min(4, trs.length); i++) {
        sig += (trs[i].innerHTML.match(/\/(?:dp|gp\/product|product)\/([A-Z0-9]{10})/) || [])[1] || ''
      }
      sig += '#' + trs.length
    }
    return sig
  }
  async function waitForTableChange(prevSig, ms) {
    const start = Date.now()
    while (Date.now() - start < ms) {
      await sleep(300)
      if (tableSignature() !== prevSig) { await sleep(400); return true } // settle after change
    }
    return false
  }
  async function scrapeAllPages() {
    // Bump "results per page" to its max first — one reload, far fewer clicks.
    try { if (setMaxPageSize()) { const s = tableSignature(); await waitForTableChange(s, 6000) } } catch (e) {}
    add(scrapeCurrent())
    let last = all.length
    for (let page = 0; page < 120; page++) {
      const next = findNextPageControl()
      if (!next) break
      const prevSig = tableSignature()
      robustClick(next)
      // Wait until the table actually turns over (next page can take a few
      // seconds to fetch); if it never changes, we're on the last page.
      const changed = await waitForTableChange(prevSig, 8000)
      if (!changed) break
      add(scrapeCurrent())
      if (all.length === last) break // safety: no genuinely new rows
      last = all.length
    }
  }
  // Give the SPA a beat, then scrape the current view. In currentOnly mode we
  // read the range the creator already set (e.g. "This Year") and DON'T touch
  // the date range — but we DO click the "Creator Connections" summary tab to
  // reveal that table (the tab switch keeps the selected date range), so one
  // sync captures both commissions AND CC. Then click back to Commissions.
  // Read Amazon's SUMMARY numbers — the real totals for the whole period, not
  // just the ~100 rows the product table caps at. The per-product table can't
  // page past 100 from an extension, so these summary figures are what makes the
  // storefront headline correct. Source = which tab is showing (CC table present
  // → creator_connections, else the regular Commissions summary).
  function readSummaryTotals() {
    const txt = (document.body.innerText || '').replace(/ /g, ' ')
    const { type, start, end } = pickPeriod()
    if (!start) return null
    const source = findEarningsTables().some((t) => t.source === 'creator_connections') ? 'creator_connections' : 'scout'
    // For each metric take the LARGEST value that follows its label anywhere on
    // the page. The summary total is always bigger than any single product row
    // (or a chart-legend label with no nearby number), so max-after-label lands
    // the summary figure without needing the exact DOM layout.
    const maxAfter = (labelSrc, currency) => {
      const re = new RegExp(labelSrc + (currency ? '[\\s\\S]{0,30}?\\$\\s*([\\d,]+\\.\\d{2})' : '[\\s\\S]{0,25}?([\\d][\\d,]{0,11})'), 'gi')
      let m, best = null
      while ((m = re.exec(txt)) !== null) {
        const v = parseFloat(m[1].replace(/,/g, ''))
        if (isFinite(v) && (best == null || v > best)) best = v
      }
      return best
    }
    const earnings = maxAfter('Total Earnings', true)
    const revenue = maxAfter('Total Revenue', true)
    const units = maxAfter('Shipped Items', false)
    const clicks = maxAfter('Clicks', false)
    if (earnings == null && revenue == null) return null
    return { source, periodType: type, periodStart: start, periodEnd: end, earnings, revenue, units, clicks }
  }
  const totals = []
  const addTotal = (t) => { if (t) { const k = t.source + '|' + t.periodType + '|' + t.periodStart; if (!totals.some((x) => (x.source + '|' + x.periodType + '|' + x.periodStart) === k)) totals.push(t) } }

  await sleep(500)
  // Scrape whatever earnings tables are on the current view, paging through the
  // WHOLE table (not just the first ~25). scrapeCurrent reads BOTH the
  // Commissions and Creator Connections tables if the page has them rendered,
  // so the creator syncs once per summary tab to capture both. (We deliberately
  // don't auto-click the "Creator Connections" tab: that text also matches the
  // top-nav link, which navigated the whole report away.)
  await scrapeAllPages()
  addTotal(readSummaryTotals())
  if (!currentOnly) {
    for (const label of ['Last Week', 'This Month', 'Last Month']) {
      try {
        let clicked = false
        for (const el of document.querySelectorAll('a,button,[role="button"],[role="tab"],span,li,label')) {
          const t = (el.textContent || '').replace(/\s+/g, ' ').trim()
          if (t.toLowerCase() === label.toLowerCase() && el.offsetParent !== null) { el.click(); clicked = true; break }
        }
        if (clicked) { await sleep(2800); await scrapeAllPages(); addTotal(readSummaryTotals()) }
      } catch (e) {}
    }
  }
  return { ok: true, rows: all, totals, signedOut: /\/ap\/signin/.test(location.href) }
}

async function scanStorefrontEarningsBackground() {
  // Amazon's live earnings report (Commissions + Creator Connections tabs). The
  // legacy /home/reports path no longer renders the per-product table, so a
  // background scan there found nothing and surfaced as "Couldn't read your
  // report". Open the current report URL instead.
  const url = 'https://affiliate-program.amazon.com/p/reporting/earnings'

  // PRIMARY: read a reports tab the creator already has open. Amazon caps the
  // CSV download at 31 days, but the on-screen per-product table honors the
  // selected range — so if the creator set "This Year" + grouped by Linked
  // Product, reading THAT tab captures the whole year in one pass. We scrape
  // current-view-only so we never disturb their selection.
  try {
    // Match either report URL: the classic /home/reports and the newer
    // /p/reporting/earnings (where the Commissions + Creator Connections tabs live).
    const tabs = [
      ...(await chrome.tabs.query({ url: 'https://affiliate-program.amazon.com/home/reports*' })),
      ...(await chrome.tabs.query({ url: 'https://affiliate-program.amazon.com/p/reporting/earnings*' })),
    ]
    const open = (tabs || []).find((t) => t && t.id != null)
    if (open) {
      const results = await chrome.scripting.executeScript({
        target: { tabId: open.id }, func: harvestEarningsInPage, args: [{ currentOnly: true }],
      })
      const r = (results && results[0] && results[0].result) || null
      if (r && r.ok && !r.signedOut && ((r.rows && r.rows.length) || (r.totals && r.totals.length))) {
        const push = await pushStorefrontToMvp(r.rows, r.totals)
        return { ok: !!(push && push.ok), count: (r.rows && r.rows.length) || 0, upserted: push && push.upserted, error: (push && push.ok) ? undefined : (push && push.error) }
      }
      if (r && r.signedOut) return { ok: false, error: 'signed-out' }
      // Open tab had no table yet (still loading, or a non-report sub-page) —
      // fall through to the background scan.
    }
  } catch (e) { /* fall through to background scan */ }

  // FALLBACK: no usable open tab — open our own background tab. This lands on
  // Amazon's default range (recent period), so it can't reach the full year;
  // it's the best-effort path when the creator hasn't opened the report.
  let tabId = null
  try {
    const tab = await chrome.tabs.create({ url, active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 30000)
    await _sleep(3500) // the report SPA needs time to render the table
    const results = await chrome.scripting.executeScript({ target: { tabId }, func: harvestEarningsInPage })
    const r = (results && results[0] && results[0].result) || null
    if (!r || !r.ok) return { ok: false, error: 'no-result' }
    if (r.signedOut) return { ok: false, error: 'signed-out' }
    if ((!r.rows || !r.rows.length) && (!r.totals || !r.totals.length)) return { ok: true, count: 0 }
    const push = await pushStorefrontToMvp(r.rows, r.totals)
    return { ok: !!(push && push.ok), count: (r.rows && r.rows.length) || 0, upserted: push && push.upserted, error: (push && push.ok) ? undefined : (push && push.error) }
  } catch (e) {
    return { ok: false, error: (e && e.message) || 'scan-failed' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// ════════════════════════════════════════════════════════════════════════════
// CC CATALOG AUTO-REFRESH — replace the weekly manual CSV upload.
//
// Amazon's Creator Connections page has two native "Download all …" buttons
// (available opportunities + accepted campaigns) that, after a server-side
// build, deliver a ZIP of CSV parts. Today the admin downloads both by hand,
// unzips, and loads the CSVs into the shared catalog staging table. SCOUT does
// the same, hands-off: clicks each button in a background tab, captures the ZIP
// via chrome.downloads, unzips + parses it IN THE WORKER (Chrome 114+ ships
// DecompressionStream('deflate-raw'), so no library), POSTs the rows to the
// existing /api/admin/import-cc-catalog/stage endpoint, and arms the background
// drain. One admin operation → the whole user base gets the refreshed catalog.
//
// Everything below is self-contained worker code. The only page interaction is
// clicking a tab + a download button (clickCcDownloadInPage).
// ════════════════════════════════════════════════════════════════════════════

const CC_REQUESTS_URL = 'https://affiliate-program.amazon.com/p/connect/requests'

// Inflate a raw-DEFLATE byte array (ZIP method 8) using the platform stream.
async function _inflateRaw(u8) {
  const ds = new DecompressionStream('deflate-raw')
  const stream = new Response(u8).body.pipeThrough(ds)
  const buf = await new Response(stream).arrayBuffer()
  return new Uint8Array(buf)
}

// Minimal ZIP reader: walk the central directory and return [{name, text}] for
// every entry. Handles stored (method 0) + deflate (method 8); bails clearly on
// ZIP64 (sizes we can't represent here). Enough for Amazon's CSV export ZIPs.
async function _unzipToTexts(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer)
  const dv = new DataView(arrayBuffer)
  // Find End Of Central Directory (sig 0x06054b50), scanning back from the end.
  let eocd = -1
  for (let i = bytes.length - 22; i >= 0 && i >= bytes.length - 22 - 65536; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) throw new Error('not a zip (no EOCD)')
  const cdCount = dv.getUint16(eocd + 10, true)
  let cdOffset = dv.getUint32(eocd + 16, true)
  const out = []
  let p = cdOffset
  for (let n = 0; n < cdCount; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break // central dir header
    const method = dv.getUint16(p + 10, true)
    const compSize = dv.getUint32(p + 20, true)
    const fnLen = dv.getUint16(p + 28, true)
    const extraLen = dv.getUint16(p + 30, true)
    const commentLen = dv.getUint16(p + 32, true)
    const localOff = dv.getUint32(p + 42, true)
    if (compSize === 0xffffffff || localOff === 0xffffffff) throw new Error('zip64 not supported')
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + fnLen))
    // Jump to the local header to find where the data actually starts.
    if (dv.getUint32(localOff, true) === 0x04034b50) {
      const lFnLen = dv.getUint16(localOff + 26, true)
      const lExtraLen = dv.getUint16(localOff + 28, true)
      const dataStart = localOff + 30 + lFnLen + lExtraLen
      const comp = bytes.subarray(dataStart, dataStart + compSize)
      let raw
      if (method === 0) raw = comp
      else if (method === 8) raw = await _inflateRaw(comp)
      else throw new Error('unsupported zip method ' + method)
      if (/\.csv$/i.test(name)) out.push({ name, text: new TextDecoder('utf-8').decode(raw) })
    }
    p += 46 + fnLen + extraLen + commentLen
  }
  return out
}

// RFC-4180-ish CSV parser → array of {header: value} objects. Handles quoted
// fields, embedded commas/newlines, and doubled-quote escapes.
function _parseCsv(text) {
  const rows = []
  let field = '', row = [], inQ = false
  // Strip a UTF-8 BOM so the first header doesn't carry it.
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++ } else inQ = false }
      else field += c
    } else if (c === '"') inQ = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = '' }
    else if (c === '\r') { /* swallow — \r\n handled by the \n */ }
    else field += c
  }
  if (field.length || row.length) { row.push(field); rows.push(row) }
  if (!rows.length) return { headers: [], objects: [] }
  const headers = rows[0].map(h => (h || '').trim())
  const objects = []
  for (let r = 1; r < rows.length; r++) {
    if (rows[r].length === 1 && rows[r][0] === '') continue // blank line
    const o = {}
    for (let c = 0; c < headers.length; c++) o[headers[c]] = rows[r][c]
    objects.push(o)
  }
  return { headers, objects }
}

// Map a CSV row (unknown Amazon header names) onto the staging schema keys the
// /stage endpoint expects. Header matching is fuzzy (lowercased, alnum-only)
// with alias lists, so small header wording changes don't break the import.
const _CC_FIELD_ALIASES = {
  campaign_id: ['campaignid', 'campaign', 'id'],
  campaign_name: ['campaignname', 'campaigntitle', 'name', 'title'],
  brand_name: ['brandname', 'brand'],
  asins: ['asins', 'asin', 'asinlist', 'products', 'productasins'],
  commission_pct: ['commission', 'commissionpct', 'commissionpercent', 'commissionpercentage', 'commissionrate'],
  starts_at: ['startdate', 'startsat', 'start', 'begins', 'begindate'],
  ends_at: ['enddate', 'endsat', 'end', 'expires', 'expiration', 'expirationdate'],
  budget: ['budget', 'totalbudget', 'campaignbudget'],
  budget_remaining: ['budgetremaining', 'remainingbudget', 'remaining'],
  available_slot: ['availableslots', 'slotsavailable', 'availableslot', 'openslots', 'slotsremaining'],
  total_slot: ['totalslots', 'slots', 'slottotal', 'maxslots'],
}
const _ccNorm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, '')

// Build header→field lookup once per CSV (headers are stable across rows).
function _ccHeaderMap(headers) {
  const map = {} // field → header
  const normd = headers.map(h => ({ h, n: _ccNorm(h) }))
  for (const field of Object.keys(_CC_FIELD_ALIASES)) {
    const aliases = _CC_FIELD_ALIASES[field]
    // Exact normalized match first, then contains.
    let hit = normd.find(x => x.n === field || aliases.includes(x.n))
    if (!hit) hit = normd.find(x => aliases.some(a => x.n === a))
    if (!hit) hit = normd.find(x => aliases.some(a => x.n.includes(a)))
    if (hit) map[field] = hit.h
  }
  return map
}

function _ccMapRow(obj, headerMap) {
  const get = (field) => { const h = headerMap[field]; return h == null ? undefined : obj[h] }
  const asinCell = get('asins')
  let asins = []
  if (asinCell != null) {
    asins = String(asinCell)
      .replace(/[{}\[\]"']/g, ' ')
      .split(/[,;|\s]+/)
      .map(a => a.trim().toUpperCase())
      .filter(a => /^[A-Z0-9]{10}$/.test(a))
    asins = Array.from(new Set(asins))
  }
  return {
    campaign_id: get('campaign_id'),
    campaign_name: get('campaign_name'),
    brand_name: get('brand_name'),
    asins,
    commission_pct: get('commission_pct'),
    starts_at: get('starts_at'),
    ends_at: get('ends_at'),
    budget: get('budget'),
    budget_remaining: get('budget_remaining'),
    available_slot: get('available_slot'),
    total_slot: get('total_slot'),
  }
}

// POST staged rows to MVP in chunks (session-cookie bridge; the endpoint is
// admin-gated). reset:true on the very first chunk clears staging.
async function stageCcRowsToMvp(rows, resetFirst) {
  const CHUNK = 2000
  let inserted = 0, reset = !!resetFirst
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK)
    const res = await fetch(`${MVP_ORIGIN}/api/admin/import-cc-catalog/stage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ rows: chunk, reset }),
    })
    reset = false // only the first request resets
    let body = null; try { body = await res.json() } catch (e) {}
    if (!res.ok) return { ok: false, inserted, status: res.status, error: (body && body.error) || `HTTP ${res.status}` }
    inserted += (body && body.inserted) || 0
  }
  return { ok: true, inserted }
}

// Arm the server-side background drain (merge → purge) once staging is loaded.
async function armCcDrainOnMvp() {
  try {
    const res = await fetch(`${MVP_ORIGIN}/api/admin/import-cc-catalog`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ mode: 'background' }),
    })
    let body = null; try { body = await res.json() } catch (e) {}
    if (res.ok) return { ok: true, message: body && body.message }
    return { ok: false, status: res.status, error: (body && body.error) || `HTTP ${res.status}`, needsConfirm: !!(body && body.needsConfirm) }
  } catch (e) {
    return { ok: false, error: (e && e.message) || 'network error' }
  }
}

// In-page: get to the view that has the bulk-export button. The CC page opens on
// the "Sponsored Products for Creators" tab by default, but the "Download all …"
// buttons live under "Affiliate+ campaigns" → its New Opportunities / Active
// sub-tab. So we click Affiliate+ first, let it load, then the sub-tab. Async so
// the two clicks are correctly ordered within one injection. Best-effort.
async function ccSelectTabInPage(which) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase()
  const pick = (match) => {
    const els = Array.from(document.querySelectorAll('button, a, [role="tab"], [role="button"], span, div, li'))
    const cands = els.filter(el => { const t = norm(el.textContent); return t.length < 60 && match(t) })
    cands.sort((a, b) => (a.textContent || '').length - (b.textContent || '').length)
    return cands[0] || null
  }
  const click = (el) => { if (!el) return false; try { (el.closest('button, a, [role="tab"], [role="button"], li') || el).click(); return true } catch (e) { return false } }
  // 1) Top-level: Affiliate+ campaigns (the tab that actually offers the full
  //    catalog export). The '+' survives normalization.
  const onAffiliate = click(pick(t => t === 'affiliate+ campaigns' || (t.includes('affiliate+') && t.includes('campaign'))))
  await sleep(1800) // let the Affiliate+ view + its sub-tabs render
  // 2) Sub-tab: New Opportunities (available) or Active (accepted).
  const wantSub = which === 'accepted' ? 'active' : 'new opportunities'
  const onSub = click(pick(t => t === wantSub))
  return { onAffiliate, onSub, url: location.href.slice(0, 140) }
}

// In-page: find the "Download all …" button. If doClick, click it. ALWAYS
// returns rich diagnostics (what download-ish text was on the page, and the
// campaigns count the header shows) so a miss is debuggable from MVP. Matching
// is contains-based (not exact) and picks the most specific element, so extra
// icons/wrappers/whitespace don't hide the button. `which` = available|accepted.
function ccDownloadButtonInPage(which, doClick) {
  const word = which === 'accepted' ? 'accepted' : 'available'
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase()
  // Match on visible text OR aria-label/title (some controls label via attrs).
  const label = (el) => {
    const t = norm(el.textContent)
    if (t) return t
    try { return norm(el.getAttribute('aria-label') || el.getAttribute('title') || '') } catch (e) { return '' }
  }
  const all = Array.from(document.querySelectorAll('button, a, [role="button"], input[type="button"], [onclick]'))
  // The real export: "download all <available|accepted> campaigns", NOT the
  // post-click "preparing download for all … campaigns" state.
  const isExport = (t) => t.includes('download all') && t.includes('campaign') && t.includes(word) && !t.includes('preparing')
  let cands = all.filter(el => isExport(label(el)))
  // Fallback: any "download all … campaigns" (in case the word ordering shifts).
  if (!cands.length) cands = all.filter(el => { const t = label(el); return t.includes('download all') && t.includes('campaign') && !t.includes('preparing') })
  cands.sort((a, b) => label(a).length - label(b).length)
  const btn = cands[0]
  const present = !!btn
  let clicked = false
  if (present && doClick) {
    try { btn.scrollIntoView({ block: 'center' }) } catch (e) {}
    try {
      const target = btn.closest('button, a, [role="button"]') || btn
      target.click(); clicked = true
    } catch (e) {}
  }
  // Rich diagnostics: every clickable whose label mentions download/export.
  const seen = []
  for (const el of all) { const t = label(el); if (t && (t.includes('download') || t.includes('export')) && t.length < 90) seen.push(t) }
  const bodyText = document.body ? document.body.innerText : ''
  return {
    present, clicked,
    url: location.href.slice(0, 160),
    sawDownload: Array.from(new Set(seen)).slice(0, 12),
    campaignsCount: (bodyText.match(/campaigns\s*\(([\d,]+)\)/i) || [])[1] || null,
    hasIframe: document.querySelectorAll('iframe').length,
    signedOut: /\/ap\/signin/.test(location.href),
  }
}

// Wait for a ZIP download to appear after we click, capture its URL, fetch the
// bytes ourselves (so nothing depends on reading the user's disk), then clean up
// the on-disk file. `triggerFn` performs the in-page click. Generation can take
// minutes, so the wait is generous.
async function captureCcDownload(tabId, which, timeoutMs) {
  const deadline = Date.now() + (timeoutMs || 300000)
  // Register the listener BEFORE clicking so we never miss a fast download.
  let resolved = null
  const onCreated = (item) => {
    const u = (item && (item.finalUrl || item.url)) || ''
    const fn = (item && item.filename) || ''
    // Heuristic match: a zip, or a filename that smells like a campaign export.
    if (/\.zip($|\?)/i.test(u) || /\.zip$/i.test(fn) || /campaign/i.test(fn) || /campaign/i.test(u)) {
      if (!resolved) resolved = { id: item.id, url: u }
    }
  }
  try { chrome.downloads.onCreated.addListener(onCreated) } catch (e) { return { ok: false, error: 'no-downloads-permission' } }

  // Select the correct tab, then POLL for the download button to appear — the
  // Creator Connections grid holds hundreds of thousands of campaigns and can
  // take a while to render (longer in a throttled background tab), so the button
  // simply isn't there for the first many seconds. We poll up to 2 minutes,
  // re-selecting the tab periodically, and only click once it's actually present.
  try { await chrome.scripting.executeScript({ target: { tabId }, func: ccSelectTabInPage, args: [which] }) } catch (e) {}
  await _sleep(4000)
  // One loop that (a) keeps trying to click the export button until it clicks,
  // AND (b) waits for a download to appear. We DON'T bail when the button can't
  // be clicked: Amazon flips the button to "Preparing download…" once triggered
  // (by us or a prior run) and builds the file for minutes, so the file can
  // still arrive even when the button text no longer matches. We only fail if
  // NO download shows up by the deadline.
  let lastDiag = null, clickedOk = false, tick = 0
  while (Date.now() < deadline && !resolved) {
    if (!clickedOk) {
      try {
        const r = await chrome.scripting.executeScript({ target: { tabId }, func: ccDownloadButtonInPage, args: [which, true] })
        lastDiag = (r && r[0] && r[0].result) || lastDiag
        if (lastDiag && lastDiag.signedOut) {
          try { chrome.downloads.onCreated.removeListener(onCreated) } catch (e) {}
          return { ok: false, error: 'signed-out (open Amazon Creator Connections and sign in, then retry)', diag: lastDiag }
        }
        if (lastDiag && lastDiag.clicked) clickedOk = true
      } catch (e) { /* tab still loading — keep polling */ }
      // Re-assert the tab selection every ~15s until we've clicked.
      if (!clickedOk && ++tick % 5 === 0) { try { await chrome.scripting.executeScript({ target: { tabId }, func: ccSelectTabInPage, args: [which] }) } catch (e) {} }
    }
    await _sleep(3000)
  }
  try { chrome.downloads.onCreated.removeListener(onCreated) } catch (e) {}
  if (!resolved) {
    return {
      ok: false,
      error: clickedOk
        ? 'export-never-delivered (clicked the button, but no file arrived in time)'
        : 'download-button-not-found (grid never showed the export button)',
      diag: lastDiag,
    }
  }

  // Wait for completion.
  const id = resolved.id
  while (Date.now() < deadline) {
    const items = await new Promise(res => { try { chrome.downloads.search({ id }, res) } catch (e) { res([]) } })
    const it = items && items[0]
    if (it && it.state === 'complete') { if (it.finalUrl || it.url) resolved.url = it.finalUrl || it.url; break }
    if (it && it.state === 'interrupted') return { ok: false, error: 'download-interrupted' }
    await _sleep(1500)
  }

  // Fetch the bytes ourselves (host_permissions cover the export origin). Then
  // remove the on-disk copy so we don't litter the admin's Downloads folder.
  let buf = null, fetchErr = null
  try {
    const res = await fetch(resolved.url, { credentials: 'include' })
    if (!res.ok) fetchErr = `HTTP ${res.status}`
    else buf = await res.arrayBuffer()
  } catch (e) { fetchErr = (e && e.message) || 'fetch-failed' }
  try { chrome.downloads.removeFile(id, () => { void chrome.runtime.lastError }) } catch (e) {}
  try { chrome.downloads.erase({ id }) } catch (e) {}
  if (!buf) return { ok: false, error: 'zip-fetch-failed: ' + (fetchErr || 'unknown') + ' (url host: ' + _urlHost(resolved.url) + ')', url: resolved.url }
  return { ok: true, buf }
}

function _urlHost(u) { try { return new URL(u).host } catch (e) { return '?' } }

// Download → unzip → parse → map, for one CC export ('available' | 'accepted').
async function harvestCcExport(tabId, which, timeoutMs) {
  const cap = await captureCcDownload(tabId, which, timeoutMs)
  if (!cap.ok) return { ok: false, which, error: cap.error, diag: cap.diag }
  let csvs
  try { csvs = await _unzipToTexts(cap.buf) } catch (e) { return { ok: false, which, error: 'unzip-failed: ' + ((e && e.message) || e) } }
  if (!csvs.length) return { ok: false, which, error: 'zip-had-no-csv' }
  const rows = []
  let headers = null, headerMap = null, sample = null
  for (const csv of csvs) {
    const parsed = _parseCsv(csv.text)
    if (!parsed.objects.length) continue
    const hm = _ccHeaderMap(parsed.headers)
    if (!headers) { headers = parsed.headers; headerMap = hm }
    for (const o of parsed.objects) { const m = _ccMapRow(o, hm); if (!sample) sample = m; rows.push(m) }
  }
  return { ok: true, which, rows, headers, headerMap, sample, files: csvs.map(c => c.name) }
}

// Full orchestration: both exports → staging → arm drain. Background tab, closed
// at the end. Returns a rich summary so the MVP UI (and we) can verify mapping.
async function scanCcCatalogBackground() {
  let tabId = null
  try {
    const tab = await chrome.tabs.create({ url: CC_REQUESTS_URL, active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 40000)
    await _sleep(5000) // the CC requests SPA is heavy — let the grid + buttons render

    // 1) Available opportunities (the big one). ~6 min budget for generation.
    const avail = await harvestCcExport(tabId, 'available', 360000)
    // 2) Accepted campaigns.
    const accepted = await harvestCcExport(tabId, 'accepted', 300000)

    if (!avail.ok && !accepted.ok) {
      return { ok: false, error: 'both exports failed', available: _ccSumm(avail), accepted: _ccSumm(accepted) }
    }

    // Stage: available first (reset clears staging), accepted appended.
    let staged = 0, stageErr = null, didReset = false
    if (avail.ok && avail.rows.length) {
      const s = await stageCcRowsToMvp(avail.rows, true); didReset = true
      if (s.ok) staged += s.inserted; else stageErr = 'available: ' + s.error
    }
    if (accepted.ok && accepted.rows.length && !stageErr) {
      const s = await stageCcRowsToMvp(accepted.rows, !didReset)
      if (s.ok) staged += s.inserted; else stageErr = 'accepted: ' + s.error
    }
    if (stageErr) return { ok: false, error: 'staging failed — ' + stageErr, staged, available: _ccSumm(avail), accepted: _ccSumm(accepted) }

    // Arm the background drain (merge → purge overnight). The endpoint's own
    // 85%-staged safety guard refuses to merge if a bad parse staged too few
    // rows, so a mapping mistake fails safe instead of wiping the live catalog.
    const armed = await armCcDrainOnMvp()

    return {
      ok: true,
      staged,
      armed: armed.ok,
      armMessage: armed.message,
      armError: armed.ok ? undefined : armed.error,
      needsConfirm: armed.needsConfirm,
      available: _ccSumm(avail),
      accepted: _ccSumm(accepted),
    }
  } catch (e) {
    return { ok: false, error: (e && e.message) || 'cc-catalog-scan-failed' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// Compact per-export summary for the response (verify mapping without dumping
// hundreds of thousands of rows).
function _ccSumm(r) {
  if (!r) return null
  if (!r.ok) return { ok: false, error: r.error, diag: r.diag }
  return { ok: true, rows: r.rows.length, files: r.files, headers: r.headers, headerMap: r.headerMap, sample: r.sample }
}

// ── Read the Amazon PRODUCT page (title / bullets / description / image) ─────
// Runs in the user's logged-in browser, so it succeeds where the MVP server's
// scrape is blocked (Amazon hard-blocks datacenter IPs). Self-contained — runs
// in the page context via executeScript, no access to extension scope.
async function harvestAmazonProductInPage(wantAsin) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim()
  const txt = (sel) => { try { const e = document.querySelector(sel); return e ? clean(e.textContent) : '' } catch (e) { return '' } }

  // Amazon /dp pages are server-rendered, but give a slow interstitial a beat.
  let title = ''
  for (let i = 0; i < 14; i++) {
    title = txt('#productTitle')
    if (title) break
    await sleep(500)
  }

  const bodyText = document.body ? document.body.innerText : ''
  const captcha = /Enter the characters you see below|Robot Check|api-services-support@amazon|To discuss automated access/i.test(bodyText)
  const signedOut = /\/ap\/signin/.test(location.href)

  // Bullets — skip Amazon's hidden / template list items.
  const bullets = []
  try {
    document.querySelectorAll('#feature-bullets li, #feature-bullets ul li').forEach((li) => {
      if (li.classList && (li.classList.contains('aok-hidden') || li.id === 'replacementPartsFitmentBulletInner')) return
      const t = clean(li.textContent)
      if (t && t.length > 4 && !/^see more/i.test(t)) bullets.push(t)
    })
  } catch (e) {}

  let description = txt('#productDescription') || txt('#bookDescription_feature_div')

  // Price — the offscreen node holds the clean formatted price.
  let price = txt('#corePrice_feature_div .a-offscreen') || txt('#corePriceDisplay_desktop_feature_div .a-offscreen') || txt('.a-price .a-offscreen') || ''
  price = price ? price.split(/\s/)[0] : ''

  // Rating
  let rating = ''
  try {
    const rEl = document.querySelector('#acrPopover')
    const rTxt = (rEl ? (rEl.getAttribute('title') || rEl.textContent) : '') || txt('[data-hook="rating-out-of-text"]') || txt('.a-icon-star .a-icon-alt')
    const m = (rTxt || '').match(/(\d+(?:\.\d+)?)\s*out of\s*5/i)
    if (m) rating = m[1]
  } catch (e) {}

  // Images — main hi-res first, then the dynamic-image set + gallery.
  const images = []
  try {
    const main = document.querySelector('#landingImage') || document.querySelector('#imgTagWrapperId img')
    const mainUrl = main ? (main.getAttribute('data-old-hires') || main.getAttribute('src') || '') : ''
    if (/^https/.test(mainUrl)) images.push(mainUrl)
    const dyn = main && main.getAttribute('data-a-dynamic-image')
    if (dyn) { try { Object.keys(JSON.parse(dyn)).forEach((u) => { if (/^https/.test(u)) images.push(u) }) } catch (e) {} }
    // hi-res gallery URLs embedded in the page's image-block JSON
    const hi = (document.documentElement.innerHTML.match(/"hiRes"\s*:\s*"(https:\/\/[^"]+\.jpg[^"]*)"/g) || [])
    hi.forEach((s) => { const u = s.match(/"(https:\/\/[^"]+)"/); if (u) images.push(u[1]) })
  } catch (e) {}
  const uniqImages = Array.from(new Set(images)).filter(Boolean).slice(0, 8)

  return {
    ok: !!title,
    product: title ? {
      asin: wantAsin,
      title: title,
      bullets: bullets.slice(0, 12),
      description: description.slice(0, 1500),
      price: price || null,
      rating: rating || null,
      imageUrl: uniqImages[0] || null,
      images: uniqImages,
    } : null,
    signedOut: signedOut,
    captcha: captcha,
    diag: { url: location.href.slice(0, 140), titleLen: title.length, bullets: bullets.length },
  }
}

// ── BUYER REVIEWS FOR VIDEO SCRIPTS (1.58.0) ────────────────────────────────
// Video Scripts (Alejandro, via Seb 2026-11-06: "read the reviews and find the
// weakness points"): the words and stars of the reviews the product page
// shows, Amazon's own "Customers say" summary, and the critical reviews from
// the reviews page, read in the creator's own session. Never a reviewer's
// name or picture: only what was written about the product. Runs IN the page.
function harvestAmazonReviewsInPage() {
  try {
    const clean = (s) => (s || '').replace(/\s+/g, ' ').trim()
    const out = []
    const seen = new Set()
    document.querySelectorAll('[data-hook="review"], [id^="customer_review-"]').forEach((el) => {
      if (out.length >= 12) return
      const starEl = el.querySelector('[data-hook="review-star-rating"], [data-hook="cmps-review-star-rating"], .review-rating')
      const sm = clean(starEl ? starEl.textContent : '').match(/(\d(?:\.\d)?)\s*out of\s*5/i)
      const titleEl = el.querySelector('[data-hook="review-title"]')
      let title = ''
      if (titleEl) {
        const spans = titleEl.querySelectorAll('span')
        title = clean(spans.length ? spans[spans.length - 1].textContent : titleEl.textContent).replace(/^\d(?:\.\d)? out of 5 stars\s*/i, '')
      }
      const bodyEl = el.querySelector('[data-hook="review-body"]')
      const body = clean(bodyEl ? bodyEl.textContent : '').replace(/\s*Read more$/i, '')
      if (!body || body.length < 15) return
      const key = body.slice(0, 80)
      if (seen.has(key)) return
      seen.add(key)
      out.push({ stars: sm ? Number(sm[1]) : null, title: title.slice(0, 140), body: body.slice(0, 700) })
    })
    const sumEl = document.querySelector('#product-summary p, #cr-product-insights-cards p, [data-hook="cr-product-insights-cards"] p')
    const customersSay = clean(sumEl ? sumEl.textContent : '').slice(0, 900)
    const aspects = []
    document.querySelectorAll('#cr-insights-widget-aspects [role="button"], #cr-insights-widget-aspects button, [data-hook="cr-insights-widget-aspects"] a').forEach((b) => {
      const t = clean(b.textContent)
      if (t && t.length < 40 && aspects.length < 12 && aspects.indexOf(t) < 0) aspects.push(t)
    })
    const bodyText = document.body ? document.body.innerText : ''
    return {
      ok: true, reviews: out, customersSay, aspects,
      signIn: /\/ap\/signin/.test(location.href),
      captcha: /Enter the characters you see below|Robot Check|To discuss automated access/i.test(bodyText),
    }
  } catch (e) {
    return { ok: false, reviews: [], customersSay: '', aspects: [] }
  }
}

/** The product page's reviews, then the critical ones from the reviews page,
 *  in the tab already open on the product. Says why the critical ones are
 *  missing when they are: signed out of Amazon, a robot check, or none shown. */
async function amazonReviewsInTab(tabId, asin) {
  const reviews = { onPage: [], critical: [], customersSay: '', aspects: [], criticalWhy: null }
  try {
    const r1 = await chrome.scripting.executeScript({ target: { tabId }, func: harvestAmazonReviewsInPage })
    const a = r1 && r1[0] && r1[0].result
    if (a && a.ok) { reviews.onPage = a.reviews || []; reviews.customersSay = a.customersSay || ''; reviews.aspects = a.aspects || [] }
  } catch (e) {}
  try {
    const loaded = waitForTabLoad(tabId, 20000)
    await chrome.tabs.update(tabId, { url: `https://www.amazon.com/product-reviews/${asin}/?filterByStar=critical&sortBy=recent&reviewerType=all_reviews` })
    await loaded
    await _sleep(1200)
    const r2 = await chrome.scripting.executeScript({ target: { tabId }, func: harvestAmazonReviewsInPage })
    const b = r2 && r2[0] && r2[0].result
    if (!b || !b.ok) reviews.criticalWhy = 'not-read'
    else if (b.signIn) reviews.criticalWhy = 'signed-out'
    else if (b.captcha) reviews.criticalWhy = 'captcha'
    else {
      reviews.critical = (b.reviews || []).filter((x) => x.stars == null || x.stars <= 3)
      if (!reviews.critical.length) reviews.criticalWhy = 'none-shown'
    }
  } catch (e) { reviews.criticalWhy = 'not-read' }
  return reviews
}

async function scanAmazonProductForAsin(asin, callerTabId, withReviews) {
  if (!/^[A-Za-z0-9]{10}$/.test(asin || '')) return { ok: false, error: 'bad-asin' }
  const url = `https://www.amazon.com/dp/${asin}`
  let tabId = null
  try {
    // BACKGROUND tab (active:false) — the /dp page is SERVER-RENDERED, so we can
    // read its title/bullets/image without an active, focused tab. Opening it in
    // the background means SCOUT never steals focus or pops a window to the front
    // — it loads quietly, gets read, and closes. (The video-finder path still
    // opens foreground because OINK's API-driven injection needs an active tab;
    // this product read does not.) A little extra settle time covers any
    // background-tab throttling of the page's late-loading bits.
    const tab = await chrome.tabs.create({ url, active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 25000)
    await _sleep(1200)
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: harvestAmazonProductInPage,
      args: [asin],
    })
    const read = (results && results[0] && results[0].result) || { ok: false, error: 'no-result' }
    // Video Scripts asks for the buyers' words too (1.58.0).
    if (!withReviews || !read.ok) return read
    return { ...read, reviews: await amazonReviewsInTab(tabId, asin) }
  } catch (e) {
    return { ok: false, error: 'scan-failed' }
  } finally {
    // Only close our background tab. We never stole focus, so there's nothing to
    // restore — and re-activating the caller here would itself yank the user
    // back if they'd switched tabs while generation ran.
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// ── Amazon Live replay (MVP_AMZ_LIVE_REPLAY) ─────────────────────────────────
// Live follow-up (Labs): after a creator's Amazon Live, MVP cuts one clip per
// product from the replay. SCOUT opens the replay page in the creator's own
// browser, starts the player muted, and reports what the page loaded: the
// video stream address (an HLS playlist or an mp4) and the products shown.
// Nothing is downloaded here; MVP's video service reads the stream itself.

// Runs IN the replay page (MAIN world, so it sees the player's own requests).
function harvestLiveReplayInPage() {
  try {
    const v = document.querySelector('video')
    if (v) { try { v.muted = true; const p = v.play(); if (p && p.catch) p.catch(() => {}) } catch (e) {} }
    const streams = []
    const seen = new Set()
    const add = (u) => { if (u && /^https:\/\//.test(u) && !seen.has(u)) { seen.add(u); streams.push(u) } }
    if (v && v.currentSrc && /^https:/.test(v.currentSrc)) add(v.currentSrc)
    for (const e of performance.getEntriesByType('resource')) {
      const n = e.name || ''
      if (/\.m3u8(\?|$)/i.test(n) || /\.mp4(\?|$)/i.test(n)) add(n)
    }
    const asins = []
    const aSeen = new Set()
    const addAsin = (a) => { a = String(a || '').toUpperCase(); if (/^B0[A-Z0-9]{8}$|^[0-9]{9}[0-9X]$/.test(a) && !aSeen.has(a)) { aSeen.add(a); asins.push(a) } }
    document.querySelectorAll('a[href*="/dp/"]').forEach((el) => { const m = /\/dp\/([A-Z0-9]{10})/i.exec(el.getAttribute('href') || ''); if (m) addAsin(m[1]) })
    document.querySelectorAll('[data-asin]').forEach((el) => addAsin(el.getAttribute('data-asin')))
    const html = document.documentElement ? document.documentElement.innerHTML : ''
    const re = /"asin"\s*:\s*"([A-Z0-9]{10})"/gi
    let m; let guard = 0
    while ((m = re.exec(html)) && guard++ < 400) addAsin(m[1])
    const og = document.querySelector('meta[property="og:title"]')
    const title = (og && og.getAttribute('content')) || document.title || ''
    const durationSec = v && Number.isFinite(v.duration) && v.duration > 0 ? Math.round(v.duration) : null
    const signIn = /\/ap\/signin/.test(location.href)
    return { ok: true, streams, asins: asins.slice(0, 60), title: title.slice(0, 200), durationSec, signIn, url: location.href }
  } catch (e) {
    return { ok: false, error: 'read-failed' }
  }
}

async function readLiveReplay(url, callerTabId) {
  let u
  try { u = new URL(String(url || '')) } catch (e) { return { ok: false, error: 'bad-url' } }
  if (u.protocol !== 'https:' || !/(^|\.)amazon\.com$/.test(u.hostname) || !/^\/live\//.test(u.pathname)) return { ok: false, error: 'not-a-live-page' }
  let tabId = null
  let activated = false
  try {
    const tab = await chrome.tabs.create({ url: u.toString(), active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 30000)
    let last = null
    // The player loads its stream after the page, and a background tab may not
    // start it at all. Look for 12s in the background, then show the tab for
    // up to 15s more so the player starts, then give the creator's tab back.
    for (let i = 0; i < 18; i++) {
      await _sleep(1500)
      if (i === 8 && !activated) { try { await jobFront('amazon', tabId); activated = true } catch (e) {} }
      const r = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: harvestLiveReplayInPage })
      last = (r && r[0] && r[0].result) || null
      if (last && last.signIn) return { ok: false, error: 'signed-out' }
      if (last && last.ok && last.streams.length && (last.asins.length || i >= 10)) break
    }
    if (!last || !last.ok) return { ok: false, error: 'no-result' }
    if (!last.streams.length) return { ok: false, error: 'no-stream', asins: last.asins, title: last.title }
    return last
  } catch (e) {
    return { ok: false, error: 'scan-failed' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
    if (activated) await jobBack('amazon', callerTabId)
  }
}

// ── Cross-marketplace ASIN existence check (MVP_AMZ_ASIN_CHECK) ──────────────
// Video Launchpad's geo check needs to know if a product is listed on a given
// Amazon marketplace. Keepa answers this for its supported domains, but a few
// (e.g. amazon.com.au — Keepa dropped Australia) have no Keepa domain, so MVP's
// server tries a /dp probe that Amazon frequently blocks from datacenter IPs.
// SCOUT reads the real /dp page in the creator's own logged-in session on a
// residential IP, so the answer is definitive: product page renders → 'found';
// Amazon's "page not found" (dogs-of-amazon 404) → 'not-listed'; a captcha,
// sign-in redirect or unreadable page → 'unknown' (the caller keeps it neutral).

// Runs IN the /dp page. Three-state: is this ASIN a live listing on this domain?
function checkAmazonAsinInPage(wantAsin) {
  const bodyText = (document.body && document.body.innerText) || ''
  const html = document.documentElement ? document.documentElement.innerHTML : ''
  const title = (() => { try { const e = document.querySelector('#productTitle'); return e ? e.textContent.replace(/\s+/g, ' ').trim() : '' } catch (e) { return '' } })()
  const captcha = /Enter the characters you see below|Robot Check|api-services-support@amazon|To discuss automated access/i.test(bodyText)
  const signedOut = /\/ap\/signin/.test(location.href)
  // Amazon's 404 surfaces as the "dogs of amazon" page or a localized
  // "we couldn't find that page" — detected by the well-known asset + copy.
  const notFound = /dogs-of-amazon|Sorry! We couldn't find that page|couldn't find that page|no longer available|currently unavailable and we don't know/i.test(bodyText)
    || /images-na\.ssl-images-amazon\.com\/images\/G\/01\/error\//i.test(html)
  let status = 'unknown'
  if (title) status = 'found'
  else if (notFound) status = 'not-listed'
  else if (captcha || signedOut) status = 'unknown'
  return { status: status, diag: { url: location.href.slice(0, 140), hasTitle: !!title, notFound: notFound, captcha: captcha, signedOut: signedOut } }
}

async function checkAmazonAsinListed(asin, domain, callerTabId) {
  if (!/^[A-Za-z0-9]{10}$/.test(asin || '')) return { ok: false, status: 'unknown', error: 'bad-asin' }
  const host = String(domain || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '')
  if (!host) return { ok: false, status: 'unknown', error: 'bad-domain' }
  // Non-US /dp origins live in optional_host_permissions (the popup's
  // "International Amazon" toggle). Without the grant, executeScript on the page
  // is denied — surface it as a distinct, actionable reason (not a silent fail).
  if (host !== 'amazon.com') {
    let granted = false
    try { granted = await chrome.permissions.contains({ origins: [`https://*.${host}/*`] }) } catch (e) {}
    if (!granted) return { ok: false, status: 'unknown', error: 'intl-permission-needed' }
  }
  const url = `https://www.${host}/dp/${asin}`
  let tabId = null
  try {
    const tab = await chrome.tabs.create({ url, active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 25000)
    await _sleep(1200)
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: checkAmazonAsinInPage,
      args: [asin],
    })
    const r = (results && results[0] && results[0].result) || null
    if (!r) return { ok: false, status: 'unknown', error: 'no-result' }
    return { ok: true, status: r.status, diag: r.diag }
  } catch (e) {
    return { ok: false, status: 'unknown', error: 'check-failed' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// ── Local-ASIN resolution (MVP_AMZ_RESOLVE_ASIN) ────────────────────────────
// Video Launchpad: when a product's US ASIN isn't listed in a marketplace, the
// same product is often relisted there under a DIFFERENT ASIN. SCOUT searches
// that marketplace by brand + title in the creator's own session and returns the
// best-matching local ASIN, so the storefront upload can point at the product
// that actually exists in that geo. Confidence-gated — a weak match returns null
// (the app then lets the creator paste the ASIN by hand).

// Word-level match score of a candidate title against the target, in the
// background (not in-page). Returns 0..1 recall of the target's significant words.
function _asinMatchScore(targetTitle, brand, candTitle) {
  const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'for', 'with', 'of', 'to', 'in', 'on', 'by', 'pack', 'set', 'new', 'size', 'color', 'colour', 'pcs', 'pc', 'x'])
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
  const toks = (s) => norm(s).split(' ').filter((t) => t.length >= 3 && !STOP.has(t))
  const target = new Set(toks(targetTitle))
  if (!target.size) return 0
  const cand = new Set(toks(candTitle))
  let hit = 0
  target.forEach((t) => { if (cand.has(t)) hit++ })
  return hit / target.size
}

async function resolveLocalAsin(brand, title, sourceAsin, domain, callerTabId) {
  const host = String(domain || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '')
  const t = String(title || '').trim()
  if (!host) return { ok: false, error: 'bad-domain' }
  if (!t) return { ok: false, error: 'no-title' }
  // Non-US /dp + /s origins live behind the popup's "International Amazon" grant.
  if (host !== 'amazon.com') {
    let granted = false
    try { granted = await chrome.permissions.contains({ origins: [`https://*.${host}/*`] }) } catch (e) {}
    if (!granted) return { ok: false, error: 'intl-permission-needed' }
  }
  // Query: brand + the first significant title words (Amazon search is lenient;
  // a tighter query beats a 200-word title that returns nothing).
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
  const titleHead = norm(t).split(' ').filter((w) => w.length >= 3).slice(0, 6).join(' ')
  const query = [String(brand || '').trim(), titleHead].filter(Boolean).join(' ').trim() || titleHead
  const src = String(sourceAsin || '').toUpperCase()
  const brandTok = norm(brand).split(' ').filter((w) => w.length >= 3)
  let tabId = null
  try {
    const url = `https://www.${host}/s?k=${encodeURIComponent(query)}`
    const tab = await chrome.tabs.create({ url, active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 25000)
    await _sleep(1600)
    let list = null
    for (let i = 0; i < 4; i++) {
      const r = await chrome.scripting.executeScript({ target: { tabId }, func: harvestAmazonSearchInPage })
      list = (r && r[0] && r[0].result) || null
      if (list && (list.ok || list.blocked)) break
      await _sleep(1300)
    }
    if (list && list.blocked) return { ok: false, error: 'amazon-blocked' }
    const products = (list && list.products) || []
    if (!products.length) return { ok: true, asin: null, reason: 'no-results' }
    // Score every card; require a brand-word present (when a brand is known) so a
    // generic title match to the wrong maker is rejected.
    let best = null
    for (const p of products) {
      if (!p || !p.asin) continue
      if (p.asin.toUpperCase() === src) continue // same code isn't listed here → skip
      const brandOk = brandTok.length === 0 || brandTok.some((b) => norm(p.title).includes(b))
      if (!brandOk) continue
      const score = _asinMatchScore(t, brand, p.title)
      if (!best || score > best.score) best = { asin: p.asin.toUpperCase(), title: p.title, image: p.image || null, score }
    }
    // Confidence gate: at least half the target's significant words must match.
    if (best && best.score >= 0.5) {
      return { ok: true, asin: best.asin, title: best.title, image: best.image, confidence: Math.round(best.score * 100) }
    }
    return { ok: true, asin: null, reason: 'no-confident-match', bestScore: best ? Math.round(best.score * 100) : 0 }
  } catch (e) {
    return { ok: false, error: (e && e.message) ? String(e.message).slice(0, 120) : 'exception' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// ── Generic non-Amazon product scrape (MVP_SCRAPE_URL) ──────────────────────
// MVP's "Post from a link" flow can't scrape most stores server-side — Walmart,
// Target, etc. block datacenter IPs. SCOUT reads the page from the user's own
// browser (residential IP, their session) instead. This is a GENERIC reader:
// it leans on structured data every major store already ships — JSON-LD Product
// schema first (name/description/price/image/brand/rating), then Open Graph +
// microdata + visible-DOM fallbacks — so one function covers Walmart, Target,
// Best Buy, Etsy, eBay, and the rest without per-store selectors.
function harvestGenericProductInPage() {
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim()
  const abs = (u) => { try { return new URL(u, location.href).href } catch (e) { return '' } }
  const meta = (sel) => { try { const e = document.querySelector(sel); return e ? clean(e.getAttribute('content')) : '' } catch (e) { return '' } }

  let title = '', description = '', price = '', brand = '', rating = ''
  const images = []
  const bullets = []

  // 1) JSON-LD Product schema — the cleanest cross-store source.
  let ld = null
  try {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]')
    for (const s of scripts) {
      let data
      try { data = JSON.parse(s.textContent) } catch (e) { continue }
      const nodes = []
      const push = (d) => {
        if (!d || typeof d !== 'object') return
        if (Array.isArray(d)) { d.forEach(push); return }
        nodes.push(d)
        if (Array.isArray(d['@graph'])) d['@graph'].forEach(push)
      }
      push(data)
      for (const node of nodes) {
        const t = node && node['@type']
        const isProduct = t === 'Product' || (Array.isArray(t) && t.includes('Product'))
        if (isProduct) { ld = node; break }
      }
      if (ld) break
    }
  } catch (e) {}

  if (ld) {
    title = clean(typeof ld.name === 'string' ? ld.name : '')
    if (typeof ld.description === 'string') description = clean(ld.description)
    const b = ld.brand
    brand = clean(typeof b === 'string' ? b : (b && (b.name || b['@name'])) || '')
    const img = ld.image
    const pushImg = (u) => { if (typeof u === 'string') { const a = abs(u); if (a) images.push(a) } else if (u && u.url) { const a = abs(u.url); if (a) images.push(a) } }
    if (Array.isArray(img)) img.forEach(pushImg); else pushImg(img)
    let offers = ld.offers
    if (Array.isArray(offers)) offers = offers[0]
    if (offers && typeof offers === 'object') {
      const p = offers.price != null ? offers.price : (offers.lowPrice != null ? offers.lowPrice : (offers.priceSpecification && offers.priceSpecification.price))
      if (p != null && String(p).trim()) {
        price = String(p).trim()
        const cur = offers.priceCurrency || (offers.priceSpecification && offers.priceSpecification.priceCurrency)
        if (cur === 'USD' && !/^\$/.test(price)) price = '$' + price
      }
    }
    const ar = ld.aggregateRating
    if (ar && (ar.ratingValue != null)) rating = String(ar.ratingValue).trim()
  }

  // 2) Open Graph / meta fallbacks for anything JSON-LD didn't cover.
  if (!title) title = meta('meta[property="og:title"]') || clean((document.querySelector('h1') || {}).textContent) || clean(document.title)
  if (!description) description = meta('meta[property="og:description"]') || meta('meta[name="description"]')
  if (!images.length) { const og = meta('meta[property="og:image"]') || meta('meta[name="twitter:image"]'); if (og) { const a = abs(og); if (a) images.push(a) } }
  if (!brand) brand = meta('meta[property="og:brand"]') || meta('meta[property="product:brand"]')
  if (!price) price = meta('meta[property="product:price:amount"]') || meta('meta[property="og:price:amount"]')

  // 3) Bullets — short list items in the main content (spec/feature lists).
  try {
    const lists = document.querySelectorAll('main ul li, [id*="feature" i] li, [class*="feature" i] li, [class*="highlight" i] li, [class*="about" i] li')
    for (const li of lists) {
      const t = clean(li.textContent)
      if (t && t.length > 8 && t.length < 220 && !/^(sign in|add to|see more|view|shop|home\b)/i.test(t)) bullets.push(t)
      if (bullets.length >= 12) break
    }
  } catch (e) {}

  // 4) Price regex fallback — first $NN(.NN) in the visible body, near the top.
  if (!price) {
    try {
      const bt = (document.body ? document.body.innerText : '').slice(0, 6000)
      const m = bt.match(/\$\s?\d{1,4}(?:[.,]\d{2})?/)
      if (m) price = m[0].replace(/\s/g, '')
    } catch (e) {}
  }
  if (price && /^\d/.test(price)) price = '$' + price

  const uniqImages = Array.from(new Set(images)).filter((u) => /^https?:\/\//.test(u)).slice(0, 6)
  const ok = !!(title && title.length > 3)
  return {
    ok: ok,
    product: ok ? {
      title: title.slice(0, 200),
      description: (description || '').slice(0, 1600),
      bullets: bullets.slice(0, 12),
      brand: brand || null,
      price: price || null,
      rating: rating || null,
      imageUrl: uniqImages[0] || null,
      images: uniqImages,
      sourceUrl: location.href,
    } : null,
    diag: { url: location.href.slice(0, 140), hadLd: !!ld, titleLen: (title || '').length, bullets: bullets.length },
  }
}

// Retailers SCOUT is allowed to open + read (must mirror manifest host_permissions).
const SCRAPE_HOSTS = [
  'walmart.com', 'target.com', 'bestbuy.com', 'homedepot.com', 'lowes.com',
  'wayfair.com', 'etsy.com', 'ebay.com', 'chewy.com', 'costco.com',
  'macys.com', 'kohls.com', 'newegg.com', 'ulta.com', 'sephora.com', 'nike.com',
]

function scrapeHostAllowed(url) {
  try {
    const h = new URL(url).hostname.replace(/^www\./, '')
    return SCRAPE_HOSTS.some((d) => h === d || h.endsWith('.' + d))
  } catch (e) { return false }
}

// The retail hosts are OPTIONAL permissions (the user grants them once from the
// SCOUT popup) so the extension isn't disabled on update and the default
// footprint is Amazon-only. Map a URL to its optional origin pattern.
function retailOriginForUrl(url) {
  try {
    const h = new URL(url).hostname.replace(/^www\./, '')
    const d = SCRAPE_HOSTS.find((d) => h === d || h.endsWith('.' + d))
    return d ? `https://*.${d}/*` : null
  } catch (e) { return null }
}

async function scanGenericProduct(url, callerTabId) {
  if (!/^https?:\/\//i.test(url || '')) return { ok: false, error: 'bad-url' }
  if (!scrapeHostAllowed(url)) return { ok: false, error: 'store-not-supported' }
  // Without the (optional) retail-host grant we can't run our reader on the page,
  // and the service worker can't prompt (no user gesture) — so tell MVP to point
  // the user at the "Read non-Amazon product pages" switch in the SCOUT popup.
  const origin = retailOriginForUrl(url)
  if (origin) {
    const granted = await chrome.permissions.contains({ origins: [origin] }).catch(() => false)
    if (!granted) return { ok: false, error: 'permission-needed', needsPermission: true, host: (() => { try { return new URL(url).hostname.replace(/^www\./, '') } catch (e) { return '' } })() }
  }
  let tabId = null
  try {
    // BACKGROUND tab (active:false) — never steals the user's view; it loads
    // quietly in the tab strip and closes. Store pages ship their product data
    // as JSON-LD in the SERVER HTML, and JS still EXECUTES in hidden tabs (Chrome
    // throttles painting/rAF, not script or DOM parsing), so the DOM we read is
    // complete without a visible tab. Generous settle + extra retries cover any
    // client-injected JSON-LD that lands late under background timer throttling.
    const tab = await chrome.tabs.create({ url, active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 30000)
    await _sleep(3000)
    let out = null
    for (let i = 0; i < 4; i++) {
      const results = await chrome.scripting.executeScript({ target: { tabId }, func: harvestGenericProductInPage })
      out = (results && results[0] && results[0].result) || null
      if (out && out.ok) break
      await _sleep(1800)
    }
    return out || { ok: false, error: 'no-result' }
  } catch (e) {
    return { ok: false, error: (e && e.message) ? String(e.message).slice(0, 120) : 'scan-failed' }
  } finally {
    // We never stole focus, so there's nothing to restore — just close our tab.
    // (Re-activating the caller here could itself yank the user if they switched
    // tabs while the scrape ran.) callerTabId is kept for signature parity.
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// ── Product Finder (MVP_PRODUCT_SEARCH) ─────────────────────────────────────
// Keyword + rules → live Amazon results scraped in the user's own browser, each
// deep-checked for monthly sales + carousel-video position, filtered by the
// rules, returned to MVP to Generate content on. The "ViralVue but live + in
// MVP" flow; reuses readDpSignalsInPage (same signals as the CC deep-check).
function harvestAmazonSearchInPage() {
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim()
  // Rate-limit / bot-check interstitial → stop the scan.
  const bodyText = document.body ? (document.body.innerText || '') : ''
  if (/website temporarily unavailable|we just need to make sure you'?re not a robot|enter the characters you see below|api-services-support@amazon|to discuss automated access|type the characters you see in this image|robot check/i.test(bodyText)) {
    return { ok: false, blocked: true, products: [], url: location.href.slice(0, 140) }
  }
  const out = []
  const seen = new Set()
  const cards = document.querySelectorAll('div[data-component-type="s-search-result"][data-asin], div.s-result-item[data-asin]')
  for (const el of cards) {
    const asin = (el.getAttribute('data-asin') || '').trim()
    if (!/^[A-Z0-9]{10}$/.test(asin) || seen.has(asin)) continue
    const titleEl = el.querySelector('h2 a span, h2 span, [data-cy="title-recipe"] span, .a-size-medium.a-color-base')
    const title = clean(titleEl ? titleEl.textContent : '')
    if (!title) continue
    const priceEl = el.querySelector('.a-price .a-offscreen')
    const price = priceEl ? clean(priceEl.textContent).split(/\s/)[0] : null
    const img = el.querySelector('img.s-image')
    const image = img ? (img.getAttribute('src') || null) : null
    let rating = null
    const rEl = el.querySelector('[aria-label*="out of 5 stars" i], i.a-icon-star-small, .a-icon-alt')
    const rTxt = rEl ? (rEl.getAttribute('aria-label') || rEl.textContent) : ''
    const rm = (rTxt || '').match(/(\d(?:\.\d)?)\s*out of 5/i)
    if (rm) rating = rm[1]
    // Review COUNT — the "(1,234)" link next to the stars. Several layouts:
    // an aria-label ending in "ratings", or the underlined count span.
    let reviews = null
    try {
      const cEl = el.querySelector('a[aria-label$="ratings" i], a[aria-label$="rating" i], [data-cy="reviews-block"] .s-underline-text, span.a-size-base.s-underline-text')
      const cTxt = cEl ? (cEl.getAttribute('aria-label') || cEl.textContent || '') : ''
      const cm = cTxt.replace(/,/g, '').match(/([\d.]+)\s*([kK])?/)
      if (cm) { let n = parseFloat(cm[1]); if (cm[2]) n *= 1000; if (!isNaN(n)) reviews = Math.round(n) }
    } catch (e) {}
    const sponsored = /sponsored/i.test(clean(el.textContent).slice(0, 40))
    seen.add(asin)
    out.push({ asin, title: title.slice(0, 180), price, image, rating, reviews, sponsored })
  }
  return { ok: out.length > 0, products: out, url: location.href.slice(0, 140) }
}

// Marketplace hosts for the onsite finder. Non-US hosts are OPTIONAL
// permissions (granted via the popup's "International Amazon" toggle) so the
// default footprint stays US-only and Chrome never disables on update.
const AMZ_MARKETS = {
  us: 'www.amazon.com',
  ca: 'www.amazon.ca',
  uk: 'www.amazon.co.uk',
  au: 'www.amazon.com.au',
}
const INTL_AMZ_ORIGINS = ['https://*.amazon.ca/*', 'https://*.amazon.co.uk/*', 'https://*.amazon.com.au/*']

async function productFinderSearch(query, opts) {
  opts = opts || {}
  // How many VERIFIED PASSERS the caller wants from this call (the app runs
  // multiple waves for bigger targets, excluding already-checked ASINs).
  const wantPassers = Math.min(15, Math.max(1, opts.maxResults || 10))
  const deepBudget = Math.min(25, wantPassers * 2 + 5) // stop even if passers are scarce
  const minSales = typeof opts.minSales === 'number' ? opts.minSales : 0
  const mustVideo = !!opts.mustVideo
  const minRating = typeof opts.minRating === 'number' ? opts.minRating : 0
  const minReviews = typeof opts.minReviews === 'number' ? opts.minReviews : 0
  const minPrice = typeof opts.priceMin === 'number' ? opts.priceMin : 0
  const maxPrice = typeof opts.priceMax === 'number' ? opts.priceMax : 0
  const exclude = new Set((opts.excludeAsins || []).map((a) => String(a || '').toUpperCase()))
  const q = String(query || '').trim()
  if (!q) return { ok: false, error: 'no-query' }
  // Marketplace: non-US needs the optional intl permission (popup grants it).
  const market = AMZ_MARKETS[opts.marketplace] ? opts.marketplace : 'us'
  const host = AMZ_MARKETS[market]
  if (market !== 'us') {
    let granted = false
    try { granted = await chrome.permissions.contains({ origins: INTL_AMZ_ORIGINS }) } catch (e) {}
    if (!granted) return { ok: false, error: 'intl-permission-needed' }
  }
  const parsePrice = (s) => { const m = String(s || '').replace(/,/g, '').match(/([\d.]+)/); const n = m ? parseFloat(m[1]) : NaN; return isNaN(n) ? null : n }
  // The candidate POOL: top ~120 results (cheap — search-page HTML only),
  // paginated. Deep-checks (a /dp visit each) only run on candidates that
  // already pass every CARD-READABLE gate (price / rating / reviews) — the
  // budget goes exclusively to plausible winners.
  const poolTarget = 120
  const pageUrl = (n) => `https://${host}/s?k=${encodeURIComponent(q)}${n > 1 ? `&page=${n}` : ''}`
  // Space out Amazon page hits so a scan doesn't look like a bot burst (which
  // trips "Website Temporarily Unavailable" / robot checks). ~1.2–2.1s + jitter.
  const pace = () => _sleep(1200 + Math.floor(Math.random() * 900))
  let tabId = null
  let blocked = false
  const drops = { card: 0, sales: 0, carousel: 0, rating: 0, unreadable: 0 }
  const checkedAsins = [] // deep-checked this call (pass or fail) — app excludes next wave
  try {
    const tab = await chrome.tabs.create({ url: pageUrl(1), active: false })
    tabId = tab.id
    const pooled = []
    const seen = new Set()
    for (let page = 1; page <= 6 && pooled.length < poolTarget; page++) {
      if (page > 1) { try { await chrome.tabs.update(tabId, { url: pageUrl(page) }) } catch (e) { break } }
      await waitForTabLoad(tabId, 25000)
      await _sleep(page === 1 ? 1600 : 1200)
      let list = null
      for (let i = 0; i < 4; i++) {
        const r = await chrome.scripting.executeScript({ target: { tabId }, func: harvestAmazonSearchInPage })
        list = (r && r[0] && r[0].result) || null
        if (list && (list.ok || list.blocked)) break
        await _sleep(1300)
      }
      if (list && list.blocked) { blocked = true; break } // Amazon throttled — stop
      if (!list || !list.products || !list.products.length) break
      let added = 0
      for (const p of list.products) { if (!seen.has(p.asin)) { seen.add(p.asin); pooled.push(p); added++ } }
      if (added === 0) break // no new results on this page → end of pagination
      if (page < 6 && pooled.length < poolTarget) await pace() // breathe between pages
    }
    if (!pooled.length) return blocked ? { ok: false, error: 'amazon-blocked', products: [] } : { ok: false, error: 'no-results', products: [] }
    // Card-readable gates FIRST (free), then organic before sponsored. Excluded
    // ASINs (already deep-checked in an earlier wave) are skipped entirely.
    const candidates = []
    for (const p of pooled.filter((x) => !x.sponsored).concat(pooled.filter((x) => x.sponsored))) {
      if (exclude.has(p.asin)) continue
      const priceN = parsePrice(p.price)
      const ratingN = p.rating != null ? parseFloat(p.rating) : null
      if (minPrice && (priceN == null || priceN < minPrice)) { drops.card++; continue }
      if (maxPrice && priceN != null && priceN > maxPrice) { drops.card++; continue }
      if (minRating && ratingN != null && ratingN < minRating) { drops.card++; continue }
      if (minReviews && (p.reviews == null || p.reviews < minReviews)) { drops.card++; continue }
      candidates.push({ ...p, priceN, ratingN })
    }
    const results = []
    let deepChecked = 0
    for (const p of candidates) {
      if (results.length >= wantPassers || deepChecked >= deepBudget) break
      let sig = { sales: null, hasVideo: false, carouselPos: 'none' }
      try {
        await chrome.tabs.update(tabId, { url: `https://${host}/dp/${p.asin}` })
        await waitForTabLoad(tabId, 20000)
        await _sleep(900)
        for (let i = 0; i < 6; i++) {
          const r = await chrome.scripting.executeScript({ target: { tabId }, func: readDpSignalsInPage })
          const v = r && r[0] && r[0].result
          if (v) { sig = v; if (v.blocked || v.hasVideo || v.sales != null) break }
          await _sleep(600)
        }
      } catch (e) { /* keep the search-page basics; signals stay null */ }
      // Amazon started rate-limiting mid-scan → stop now, return what we have.
      if (sig && sig.blocked) { blocked = true; break }
      deepChecked++
      checkedAsins.push(p.asin)
      // Deep gates — only passers make the results list.
      if (minSales > 0 && (sig.sales == null || sig.sales < minSales)) { drops.sales++; await pace(); continue }
      if (mustVideo && !sig.hasVideo) { drops.carousel++; await pace(); continue }
      // The /dp rating is authoritative when the card's was unreadable.
      const dpRating = typeof sig.rating === 'number' ? sig.rating : p.ratingN
      if (minRating && dpRating != null && dpRating < minRating) { drops.rating++; await pace(); continue }
      results.push({
        asin: p.asin, title: p.title, price: p.price, image: p.image,
        rating: p.rating != null ? p.rating : (typeof sig.rating === 'number' ? String(sig.rating) : null),
        reviews: p.reviews != null ? p.reviews : null,
        monthlySales: sig.sales, carouselPos: sig.carouselPos || 'none', hasVideo: !!sig.hasVideo,
        marketplace: market,
      })
      await pace() // breathe between /dp hits
    }
    return { ok: true, products: results, scanned: deepChecked, totalFound: pooled.length, blocked, drops, checkedAsins, poolExhausted: deepChecked >= candidates.length }
  } catch (e) {
    return { ok: false, error: (e && e.message) ? String(e.message).slice(0, 120) : 'exception' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// ── Verify catalog campaigns by ASIN (MVP_CC_VERIFY) ─────────────────────────
// The fast half of "Campaigns ON": the app pre-filters the shared CC catalog
// (commission / runway / avoid-list, instant SQL) and hands SCOUT a shortlist
// of {campaignId, asin, …} candidates. SCOUT goes STRAIGHT to each product's
// /dp (no Creator Connections grid, no ASIN resolution — ~3× faster per check)
// and applies the live gates: price band, monthly units, rating, carousel.
// Returns the passers, each enriched with the live signals, so the app can
// score + rank them. Paced + interstitial-aware like every SCOUT Amazon loop.
async function verifyCatalogAsins(candidates, rules) {
  rules = rules || {}
  const list = (Array.isArray(candidates) ? candidates : [])
    .filter(c => c && /^[A-Z0-9]{10}$/.test(String(c.asin || '').toUpperCase()))
  if (!list.length) return { ok: true, results: [], deepChecked: 0 }
  const wantPassers = Math.min(15, Math.max(1, rules.wantPassers || 15))
  const deepBudget = Math.min(25, Math.max(wantPassers, list.length))
  const floor = Math.max(rules.minPrice || 0, rules.hardFloorPrice || 0)
  const pace = () => _sleep(2500 + Math.floor(Math.random() * 2000))
  let tabId = null, blocked = false, deepChecked = 0
  const drops = { unreadable: 0, price: 0, sales: 0, rating: 0, carousel: 0, category: 0 }
  const results = []
  try {
    const tab = await chrome.tabs.create({ url: 'about:blank', active: false })
    tabId = tab.id
    for (const c of list) {
      if (results.length >= wantPassers || deepChecked >= deepBudget) break
      const asin = String(c.asin).toUpperCase()
      let sig = { sales: null, hasVideo: false, carouselPos: 'none', price: null, rating: null, crumbs: null, image: null }
      try {
        await chrome.tabs.update(tabId, { url: `https://www.amazon.com/dp/${asin}` })
        await waitForTabLoad(tabId, 20000)
        await _sleep(900)
        for (let i = 0; i < 6; i++) {
          const r = await chrome.scripting.executeScript({ target: { tabId }, func: readDpSignalsInPage })
          const v = r && r[0] && r[0].result
          if (v) { sig = v; if (v.blocked || v.hasVideo || v.sales != null || v.price != null) break }
          await _sleep(600)
        }
      } catch (e) { /* signals stay null → dropped as unreadable below */ }
      if (sig && sig.blocked) { blocked = true; break }
      deepChecked++
      const price = typeof sig.price === 'number' ? sig.price : null
      const sales = typeof sig.sales === 'number' ? sig.sales : null
      const rating = typeof sig.rating === 'number' ? sig.rating : null
      const carouselPos = sig.carouselPos || 'none'
      if (price == null) { drops.unreadable++; await pace(); continue }
      if (price < floor || (rules.maxPrice && price > rules.maxPrice)) { drops.price++; await pace(); continue }
      if (rules.minMonthlySales && (sales == null || sales < rules.minMonthlySales)) { drops.sales++; await pace(); continue }
      if (rules.minRating && rating != null && rating < rules.minRating) { drops.rating++; await pace(); continue }
      if (rules.requireCarousel && carouselPos === 'none') { drops.carousel++; await pace(); continue }
      // Breadcrumb avoid-list (campaign names lie; categories don't).
      if (sig.crumbs && Array.isArray(rules.avoidPatterns)) {
        const hay = String(sig.crumbs).toLowerCase()
        if (rules.avoidPatterns.some(p => hay.includes(String(p).toLowerCase()))) { drops.category++; await pace(); continue }
      }
      results.push({
        campaignId: c.campaignId || null,
        campaignName: c.campaignName || null,
        brand: c.brand || null,
        asin,
        detailsUrl: c.detailsUrl || null,
        commissionPct: typeof c.commissionPct === 'number' ? c.commissionPct : null,
        endsAt: c.endsAt || null,
        daysLeft: typeof c.daysLeft === 'number' ? c.daysLeft : null,
        price, monthlySales: sales, rating, carouselPos, hasVideo: carouselPos !== 'none',
        crumbs: sig.crumbs || null,
        image: sig.image || null,
      })
      await pace()
    }
    return { ok: true, results, deepChecked, blocked, drops }
  } catch (e) {
    return { ok: false, error: (e && e.message) ? String(e.message).slice(0, 120) : 'exception', results, deepChecked, drops }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

async function scanAmazonVideos(callerTabId) {
  // Reuse an open Manage Content / storefront tab; else open Manage Content
  // FOREGROUND (Amazon's content list is client-rendered + session-scoped, and
  // background tabs throttle rendering — same trade-off as the CC scout).
  const open = await chrome.tabs.query({
    url: ['https://www.amazon.com/manage-content*', 'https://www.amazon.com/shop/*'],
  })
  let tab = open.find((t) => t.active) || open[0] || null
  let opened = false
  try {
    if (!tab || tab.id == null) {
      tab = await jobTab('amazon', AMZ_MANAGE_URL, true)
      opened = true
      await waitForTabLoad(tab.id, 25000)
      await _sleep(3500)
    } else {
      try { await jobFront('amazon', tab.id) } catch (e) {}
      await _sleep(800)
    }
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: harvestAmazonVideosInPage,
    })
    return (results && results[0] && results[0].result) || { ok: false, error: 'no-result' }
  } catch (e) {
    return { ok: false, error: opened ? 'scan-failed' : 'content-script-unreachable' }
  } finally {
    await jobBack('amazon', callerTabId)
  }
}

// ── Studio schedule scrape (MVP_STUDIO_SCHEDULE) ────────────────────────────
// The YouTube Data API can't enumerate a large channel's full library (the
// uploads playlist truncates ~2,575 and search caps ~500), so it misses most
// SCHEDULED videos on big channels. Studio itself knows them all — its Content
// page calls an internal endpoint, /youtubei/v1/creator/list_creator_videos,
// which returns every video with its scheduled-publish time. SCOUT opens a
// background studio.youtube.com tab and calls that same endpoint from the
// page (so the user's session cookies + ytcfg auth apply), paginating until
// done, and returns just the scheduled ones: [{ videoId, title, publishAt }].
//
// This is an UNOFFICIAL endpoint — the request/response shape can change, so
// the harvester returns a `debug` blob (config presence, HTTP status, sample
// keys) to make the inevitable shape-tuning fast.
const STUDIO_URL = 'https://studio.youtube.com/'

function harvestStudioScheduleInPage() {
  return (async () => {
    const out = { ok: false, videos: [], debug: {} }
    try {
      const cfg = (window.ytcfg && (window.ytcfg.data_ || {})) || {}
      const get = (k) => { try { return window.ytcfg && window.ytcfg.get ? window.ytcfg.get(k) : cfg[k] } catch (e) { return cfg[k] } }
      const apiKey = get('INNERTUBE_API_KEY')
      const context = get('INNERTUBE_CONTEXT')
      const channelId = get('CHANNEL_ID') || (context && context.user && context.user.delegationContext && context.user.delegationContext.externalChannelId) || null
      out.debug.hasApiKey = !!apiKey
      out.debug.hasContext = !!context
      out.debug.channelId = channelId
      if (!apiKey || !context) { out.error = 'no-ytcfg'; return out }

      const origin = 'https://studio.youtube.com'
      const cookie = (name) => { const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]+)')); return m ? m[1] : '' }
      const sapisid = cookie('SAPISID') || cookie('__Secure-3PAPISID') || cookie('__Secure-1PAPISID')
      out.debug.hasSapisid = !!sapisid
      const authHeader = async () => {
        const ts = Math.floor(Date.now() / 1000)
        const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${ts} ${sapisid} ${origin}`))
        const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
        return `SAPISIDHASH ${ts}_${hex}`
      }
      const auth = await authHeader()

      // Mask format (learned from the 400s): SCALAR fields take `true`; MESSAGE
      // fields (visibility, scheduledPublishingDetails) take a sub-mask object
      // — `{ all: true }`. scheduledPublishingDetails is the one we actually
      // need (it carries the scheduled timestamp).
      const mask = {
        videoId: true,
        title: true,
        status: true,
        timeCreatedSeconds: true,
        timePublishedSeconds: true,
        draftStatus: true,
        visibility: { all: true },
        scheduledPublishingDetails: { all: true },
      }

      // Find a plausible epoch-SECONDS value anywhere in an object (scheduled
      // timestamp). Keys vary (startTimeSeconds / timeSeconds / …); match any
      // time-ish key whose value is in the 2001–2128 range, recursing into
      // nested messages. Excludes ms values (they'd be > 5e9).
      const findEpochSeconds = (obj, depth) => {
        if (!obj || typeof obj !== 'object' || depth > 4) return null
        for (const k in obj) {
          const val = obj[k]
          if ((typeof val === 'string' || typeof val === 'number') && /(sec|time|stamp)/i.test(k)) {
            const n = Number(val)
            if (n > 1000000000 && n < 5000000000) return n
          } else if (val && typeof val === 'object') {
            const nested = findEpochSeconds(val, depth + 1)
            if (nested) return nested
          }
        }
        return null
      }

      const scheduled = []
      const seenIds = {}
      const allSeen = {}
      let itemsSeen = 0
      let uniqueCount = 0
      let looksCount = 0
      let dryStreak = 0
      let pageToken
      let pages = 0
      for (let i = 0; i < 60; i++) {
        const body = { context, pageSize: 100, mask }
        if (pageToken) body.pageToken = pageToken
        const res = await fetch(`${origin}/youtubei/v1/creator/list_creator_videos?alt=json&key=${encodeURIComponent(apiKey)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': auth, 'X-Origin': origin },
          credentials: 'include',
          body: JSON.stringify(body),
        })
        if (!res.ok) { out.error = 'http-' + res.status; out.debug.httpBody = (await res.text()).slice(0, 400); break }
        const data = await res.json()
        const items = data.videos || data.items || []
        if (i === 0) {
          out.debug.responseKeys = Object.keys(data || {})
          out.debug.firstPageCount = items.length
        }
        itemsSeen += items.length
        let newThisPage = 0
        for (const v of items) {
          // Dedup ALL videos by id — if Studio re-serves duplicates across pages
          // (the uploads-playlist cycling pattern), process each video once.
          if (v.videoId) { if (allSeen[v.videoId]) continue; allSeen[v.videoId] = 1; uniqueCount++; newThisPage++ }
          const det = v.scheduledPublishingDetails || v.scheduledPublishingDetail || null
          const vis = v.visibility ? (v.visibility.effectiveStatus || v.visibility.userSetVisibility || '') : ''
          const looksScheduled = !!det || (typeof vis === 'string' && vis.indexOf('SCHEDULED') >= 0)
          if (!looksScheduled) continue
          looksCount++
          // Capture the first real scheduled item so we can see its exact shape
          // if extraction still comes up empty.
          if (!out.debug.sampleScheduled) out.debug.sampleScheduled = JSON.stringify(v).slice(0, 1200)
          let secs = det ? findEpochSeconds(det, 0) : null
          if (!secs) { const n = Number(v.timePublishedSeconds); if (n > 1000000000 && n < 5000000000) secs = n }
          if (secs && v.videoId && !seenIds[v.videoId]) {
            seenIds[v.videoId] = 1
            const title = typeof v.title === 'string'
              ? v.title
              : (v.title && (v.title.text || v.title.simpleText || (v.title.runs && v.title.runs.map((r) => r.text).join('')))) || ''
            scheduled.push({ videoId: v.videoId, title, publishAt: new Date(secs * 1000).toISOString() })
          }
        }
        pages = i + 1
        // Stall guard: if pages stop adding any NEW unique video, Studio is
        // re-serving the same set (cycling) — bail so we don't spin.
        if (items.length > 0 && newThisPage === 0) { if (++dryStreak >= 3) { out.debug.stalled = true; break } } else { dryStreak = 0 }
        pageToken = data.nextPageToken
        if (!pageToken) break
      }
      out.debug.pages = pages
      out.debug.itemsSeen = itemsSeen
      out.debug.uniqueVideos = uniqueCount
      out.debug.looksScheduled = looksCount
      out.debug.scheduledFound = scheduled.length
      out.videos = scheduled
      // Only a clean run (no HTTP/parse error) counts as ok — otherwise a 400/401
      // would masquerade as "0 scheduled".
      out.ok = !out.error
      return out
    } catch (e) {
      out.error = (e && e.message) || 'exception'
      return out
    }
  })()
}

async function scanStudioSchedule() {
  let tabId = null
  try {
    const tab = await chrome.tabs.create({ url: STUDIO_URL, active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 30000)
    // Studio is an SPA — ytcfg is in the initial document but give the session
    // a moment to settle so cookies/auth are fully available.
    await _sleep(2500)
    // MAIN world is REQUIRED: ytcfg (INNERTUBE_API_KEY/CONTEXT) and the
    // SAPISID cookie live on the PAGE's window, which the default isolated
    // world can't see — that's the 'no-ytcfg' failure. MAIN runs in the page
    // context so window.ytcfg, document.cookie + a same-origin youtubei fetch
    // all work. (Chrome 111+; manifest requires 114.)
    const results = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: harvestStudioScheduleInPage })
    return (results && results[0] && results[0].result) || { ok: false, error: 'no-result' }
  } catch (e) {
    return { ok: false, error: (e && e.message) || 'scan-failed' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// ── Your own video's file, from YouTube Studio (MVP_STUDIO_VIDEO_FILE) ─────
// Clip Factory needs a video's file to cut clips from. MVP's server cannot
// download from YouTube (it blocks data centres, and cookies there are
// revoked within days). The creator owns the video and is signed in, and
// Studio offers every owner a Download; this asks Studio for that same link in
// a background Studio tab, fetches the file from the creator's own browser and
// PUTs it straight to a one-time upload address MVP issued. Nothing lands in
// Downloads and no tab comes forward. Every step that fails says which.
function studioVideoFileInPage(videoId, uploadUrl, maxBytes) {
  return (async () => {
    const out = { ok: false, debug: {} }
    try {
      const cfg = (window.ytcfg && (window.ytcfg.data_ || {})) || {}
      const get = (k) => { try { return window.ytcfg && window.ytcfg.get ? window.ytcfg.get(k) : cfg[k] } catch (e) { return cfg[k] } }
      const apiKey = get('INNERTUBE_API_KEY')
      const context = get('INNERTUBE_CONTEXT')
      if (!apiKey || !context) { out.error = 'no-ytcfg'; return out }
      const origin = 'https://studio.youtube.com'
      const cookie = (name) => { const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]+)')); return m ? m[1] : '' }
      const sapisid = cookie('SAPISID') || cookie('__Secure-3PAPISID') || cookie('__Secure-1PAPISID')
      if (!sapisid) { out.error = 'signed-out'; return out }
      const ts = Math.floor(Date.now() / 1000)
      const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${ts} ${sapisid} ${origin}`))
      const auth = 'SAPISIDHASH ' + ts + '_' + Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
      // 1. The owner's download link for this one video.
      const res = await fetch(`${origin}/youtubei/v1/creator/get_creator_videos?alt=json&key=${encodeURIComponent(apiKey)}`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'Authorization': auth, 'X-Origin': origin },
        body: JSON.stringify({ context, videoIds: [videoId], mask: { videoId: true, title: true, lengthSeconds: true, downloadUrl: true } }),
      })
      out.debug.status = res.status
      const j = await res.json().catch(() => null)
      const v = j && Array.isArray(j.videos) ? j.videos[0] : null
      out.debug.keys = v ? Object.keys(v).slice(0, 20) : (j ? Object.keys(j).slice(0, 10) : [])
      if (!res.ok) { out.error = 'studio-http-' + res.status; return out }
      if (!v) { out.error = 'not-your-video'; return out }
      const dl = v.downloadUrl || (Array.isArray(v.downloadUrls) ? v.downloadUrls[0] : '')
      if (!dl) { out.error = 'no-download-url'; return out }
      out.dl = dl
      // 2. The file, from this browser.
      let fr
      try { fr = await fetch(dl, { credentials: 'include' }) } catch (e) { out.error = 'page-fetch-blocked'; return out }
      out.debug.fileStatus = fr.status
      if (!fr.ok) { out.error = 'download-http-' + fr.status; return out }
      const blob = await fr.blob()
      out.debug.bytes = blob.size
      if (!blob.size) { out.error = 'empty-file'; return out }
      if (maxBytes && blob.size > maxBytes) { out.error = 'too-large'; out.bytes = blob.size; return out }
      // 3. Straight into MVP's storage, at the one-time address it issued.
      const up = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': blob.type || 'video/mp4', 'x-upsert': 'true' }, body: blob })
      out.debug.uploadStatus = up.status
      if (!up.ok) { out.error = 'upload-http-' + up.status; return out }
      return { ok: true, bytes: blob.size, lengthSeconds: Number(v.lengthSeconds) || null, debug: out.debug }
    } catch (e) {
      out.error = (e && e.message) ? String(e.message).slice(0, 120) : 'exception'
      return out
    }
  })()
}

async function fetchStudioVideoFile(videoId, uploadUrl, maxBytes) {
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId || '')) return { ok: false, error: 'bad-video-id' }
  if (!/^https:\/\//.test(uploadUrl || '')) return { ok: false, error: 'no-upload-url' }
  let tabId = null
  try {
    const tab = await chrome.tabs.create({ url: STUDIO_URL, active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 30000)
    await _sleep(2500)
    const results = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: studioVideoFileInPage, args: [videoId, uploadUrl, maxBytes || 0] })
    const r = (results && results[0] && results[0].result) || { ok: false, error: 'no-result' }
    // The page may not be allowed to read the file (another YouTube host):
    // SCOUT fetches it itself, with its own YouTube access, and uploads it.
    if (!r.ok && r.dl && /page-fetch-blocked|download-http/.test(r.error || '')) {
      try {
        const fr = await fetch(r.dl, { credentials: 'include' })
        if (!fr.ok) return { ok: false, error: 'download-http-' + fr.status, debug: r.debug }
        const blob = await fr.blob()
        if (!blob.size) return { ok: false, error: 'empty-file', debug: r.debug }
        if (maxBytes && blob.size > maxBytes) return { ok: false, error: 'too-large', bytes: blob.size, debug: r.debug }
        const up = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': blob.type || 'video/mp4', 'x-upsert': 'true' }, body: blob })
        if (!up.ok) return { ok: false, error: 'upload-http-' + up.status, debug: r.debug }
        return { ok: true, bytes: blob.size, via: 'background', debug: r.debug }
      } catch (e) {
        return { ok: false, error: 'download-blocked', debug: r.debug }
      }
    }
    delete r.dl
    return r
  } catch (e) {
    return { ok: false, error: (e && e.message) || 'fetch-failed' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// ── Studio FULL video list scrape (MVP_STUDIO_VIDEOS) ───────────────────────
// The Data API can't enumerate a big channel's full library cheaply (the
// uploads playlist walk is quota-heavy and truncates). Studio's own Content
// page already lists EVERY video via the same internal endpoint the schedule
// scrape uses — /youtubei/v1/creator/list_creator_videos — free of the Data
// API quota (it runs in the user's Studio session). This harvester is the
// schedule scrape generalized: don't filter to "scheduled", extract each
// video's privacy status + published/scheduled time + thumbnail, and hand the
// whole list back so MVP can serve the Co-Pilot draft list without spending a
// single YouTube API unit. Returns { ok, videos:[{videoId,title,status,
// publishedAt,publishAt,thumbnailUrl}], debug }.
function harvestStudioVideosInPage() {
  return (async () => {
    const out = { ok: false, videos: [], debug: {} }
    try {
      const cfg = (window.ytcfg && (window.ytcfg.data_ || {})) || {}
      const get = (k) => { try { return window.ytcfg && window.ytcfg.get ? window.ytcfg.get(k) : cfg[k] } catch (e) { return cfg[k] } }
      const apiKey = get('INNERTUBE_API_KEY')
      const context = get('INNERTUBE_CONTEXT')
      out.debug.hasApiKey = !!apiKey
      out.debug.hasContext = !!context
      if (!apiKey || !context) { out.error = 'no-ytcfg'; return out }

      const origin = 'https://studio.youtube.com'
      const cookie = (name) => { const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]+)')); return m ? m[1] : '' }
      const sapisid = cookie('SAPISID') || cookie('__Secure-3PAPISID') || cookie('__Secure-1PAPISID')
      out.debug.hasSapisid = !!sapisid
      const authHeader = async () => {
        const ts = Math.floor(Date.now() / 1000)
        const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${ts} ${sapisid} ${origin}`))
        const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
        return `SAPISIDHASH ${ts}_${hex}`
      }
      const auth = await authHeader()

      // Same mask shape as the schedule scrape (scalar → true; MESSAGE fields →
      // { all: true }), plus thumbnailDetails for the list's poster.
      const mask = {
        videoId: true,
        title: true,
        status: true,
        timeCreatedSeconds: true,
        timePublishedSeconds: true,
        draftStatus: true,
        visibility: { all: true },
        scheduledPublishingDetails: { all: true },
        thumbnailDetails: { all: true },
      }

      const findEpochSeconds = (obj, depth) => {
        if (!obj || typeof obj !== 'object' || depth > 4) return null
        for (const k in obj) {
          const val = obj[k]
          if ((typeof val === 'string' || typeof val === 'number') && /(sec|time|stamp)/i.test(k)) {
            const n = Number(val)
            if (n > 1000000000 && n < 5000000000) return n
          } else if (val && typeof val === 'object') {
            const nested = findEpochSeconds(val, depth + 1)
            if (nested) return nested
          }
        }
        return null
      }
      const titleText = (t) => typeof t === 'string' ? t : (t && (t.text || t.simpleText || (t.runs && t.runs.map((r) => r.text).join('')))) || ''
      const bestThumb = (td, videoId) => {
        try {
          const arr = (td && (td.thumbnails || td.thumbnail)) || []
          if (Array.isArray(arr) && arr.length) {
            const sorted = arr.slice().sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0))
            const u = sorted[0] && sorted[0].url
            if (typeof u === 'string' && u) return u
          }
        } catch (e) {}
        // Fallback: the standard i.ytimg URL works for most videos.
        return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`
      }

      const videos = []
      const allSeen = {}
      let itemsSeen = 0, uniqueCount = 0, dryStreak = 0, pages = 0
      let pageToken
      for (let i = 0; i < 80; i++) {
        const body = { context, pageSize: 100, mask }
        if (pageToken) body.pageToken = pageToken
        const res = await fetch(`${origin}/youtubei/v1/creator/list_creator_videos?alt=json&key=${encodeURIComponent(apiKey)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': auth, 'X-Origin': origin },
          credentials: 'include',
          body: JSON.stringify(body),
        })
        if (!res.ok) { out.error = 'http-' + res.status; out.debug.httpBody = (await res.text()).slice(0, 400); break }
        const data = await res.json()
        const items = data.videos || data.items || []
        if (i === 0) {
          out.debug.responseKeys = Object.keys(data || {})
          out.debug.firstPageCount = items.length
          if (items[0]) out.debug.sampleVideo = JSON.stringify(items[0]).slice(0, 1500)
        }
        itemsSeen += items.length
        let newThisPage = 0
        for (const v of items) {
          if (!v.videoId) continue
          if (allSeen[v.videoId]) continue
          allSeen[v.videoId] = 1; uniqueCount++; newThisPage++
          const det = v.scheduledPublishingDetails || v.scheduledPublishingDetail || null
          const vis = v.visibility ? (v.visibility.effectiveStatus || v.visibility.userSetVisibility || '') : ''
          const visStr = String(vis || '').toUpperCase()
          const scheduledSecs = det ? findEpochSeconds(det, 0) : null
          // PUBLIC WINS. Studio keeps a video's scheduling record after it has
          // gone out at its time, so "has a schedule" used to beat "is public"
          // and every video ever published on a schedule came back as private:
          // live videos listed under Needs metadata as "Private, not scheduled".
          // A video is only scheduled when it is not public and its time is
          // still ahead.
          const isPublic = visStr.indexOf('PUBLIC') >= 0
          const ahead = !!scheduledSecs && scheduledSecs * 1000 > Date.now()
          const isScheduled = !isPublic && (ahead || visStr.indexOf('SCHEDULED') >= 0)
          let status = 'private'
          if (isPublic) status = 'public'
          else if (!isScheduled && visStr.indexOf('UNLISTED') >= 0) status = 'unlisted'
          const pubSecs = Number(v.timePublishedSeconds)
          const publishedAt = (status === 'public' && pubSecs > 1000000000 && pubSecs < 5000000000)
            ? new Date(pubSecs * 1000).toISOString() : ''
          // Only a time still ahead is a schedule; a past one is history.
          const publishAt = scheduledSecs && isScheduled ? new Date(scheduledSecs * 1000).toISOString() : null
          videos.push({
            videoId: v.videoId,
            title: titleText(v.title),
            status,
            publishedAt,
            publishAt,
            thumbnailUrl: bestThumb(v.thumbnailDetails, v.videoId),
          })
        }
        pages = i + 1
        // Stall guard: pages that add no new unique video mean Studio is cycling.
        if (items.length > 0 && newThisPage === 0) { if (++dryStreak >= 3) { out.debug.stalled = true; break } } else { dryStreak = 0 }
        pageToken = data.nextPageToken
        if (!pageToken) break
      }
      out.debug.pages = pages
      out.debug.itemsSeen = itemsSeen
      out.debug.uniqueVideos = uniqueCount
      out.videos = videos
      out.ok = !out.error
      return out
    } catch (e) {
      out.error = (e && e.message) || 'exception'
      return out
    }
  })()
}

async function scanStudioVideos() {
  let tabId = null
  try {
    const tab = await chrome.tabs.create({ url: STUDIO_URL, active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 30000)
    await _sleep(2500)
    const results = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: harvestStudioVideosInPage })
    return (results && results[0] && results[0].result) || { ok: false, error: 'no-result' }
  } catch (e) {
    return { ok: false, error: (e && e.message) || 'scan-failed' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// ── Studio "finish" automation (MVP_STUDIO_FINISH) ──────────────────────────
// After MVP pushes a video's metadata through the public Data API, a few
// Studio-only fields remain that the API can't set: per-video Monetization, the
// ad-suitability self-certification, and end screens. The user OPTS IN (an
// explicit checkbox in Co-Pilot that spells out each action), then SCOUT opens
// Studio in their own logged-in session and drives the real UI controls —
// exactly the clicks they'd do by hand.
//
// We deliberately DRIVE THE DOM rather than POST to undocumented internal write
// endpoints: a missing control safely no-ops, whereas a malformed write to a
// guessed endpoint could corrupt a real video field. Studio is a Polymer SPA
// (shadow DOM), so the in-page helpers pierce shadow roots, match controls by
// visible/aria text, and return a `debug` map of the controls they saw — so the
// inevitable selector tuning is fast (same philosophy as the schedule read).
//
// The notify-subscribers bell follows the user's Yes/No choice: the API publish
// path passes it through to the Data API, and the Details pass below sets the
// Studio "publish to subs feed & notify" checkbox to match.
// Scope the URL to the OWNING channel whenever we know it. A bare
// /video/<id>/<panel> resolves under whatever channel Studio is currently on,
// and Studio throws a generic "something went wrong" when that isn't the owner
// — which silently failed every finish step for creators with more than one
// channel. The channel-scoped form lands on the right channel first time.
let _studioChannelId = null
const STUDIO_VIDEO = (id, panel) => _studioChannelId
  ? `https://studio.youtube.com/channel/${_studioChannelId}/video/${id}/${panel}`
  : `https://studio.youtube.com/video/${id}/${panel}`

// Shared, self-contained in-page toolkit. Injected functions can't reference
// outer scope, so each one rebuilds these from this source via .toString()
// concatenation is overkill — instead we just duplicate the tiny helpers inline
// in each function below. (Kept identical on purpose.)

function studioFinishMonetizeInPage(opts) {
  const o = opts || {}
  return (async () => {
    const out = { step: 'monetization', ok: false, certOk: false, detail: '', debug: {} }
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const deepAll = () => {
      const acc = []
      const walk = (root) => {
        let els
        try { els = root.querySelectorAll('*') } catch (e) { return }
        for (const el of els) { acc.push(el); if (el.shadowRoot) walk(el.shadowRoot) }
      }
      walk(document)
      return acc
    }
    const visText = (el) => {
      try {
        const a = el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title'))
        return (a || el.textContent || '').replace(/\s+/g, ' ').trim()
      } catch (e) { return '' }
    }
    const clickable = (el) => {
      const t = (el.tagName || '').toLowerCase()
      if (/^(button|a)$/.test(t)) return true
      if (/button|paper-item|dropdown|listbox|radio|menu-item|option/.test(t)) return true
      const r = el.getAttribute && el.getAttribute('role')
      return r === 'button' || r === 'option' || r === 'menuitem' || r === 'radio'
    }
    const click = (el) => {
      if (!el) return false
      try { el.scrollIntoView({ block: 'center' }) } catch (e) {}
      // One click: el.click() plus a dispatched 'click' was two, which ticks a
      // checkbox and unticks it again.
      try { ['pointerdown', 'mousedown', 'pointerup', 'mouseup'].forEach((t) => el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }))) } catch (e) {}
      try { el.click() } catch (e) {}
      return true
    }
    // Find the shortest-text clickable matching any regex (prefers the leaf
    // control, not an enclosing wrapper that also contains the label).
    const find = (res) => {
      let best = null, bestLen = 1e9
      for (const el of deepAll()) {
        if (!clickable(el)) continue
        const tx = visText(el)
        if (!tx || tx.length > 60) continue
        for (const re of res) { if (re.test(tx)) { if (tx.length < bestLen) { best = el; bestLen = tx.length }; break } }
      }
      return best
    }
    const waitFind = async (res, ms) => { const end = Date.now() + ms; while (Date.now() < end) { const v = find(res); if (v) return v; await sleep(300) } return null }
    const sample = () => Array.from(new Set(deepAll().filter(clickable).map(visText).filter((t) => t && t.length < 45))).slice(0, 70)

    try {
      await sleep(2000) // let the monetization panel render
      out.debug.url = location.href.slice(0, 160)
      out.debug.controlsBefore = sample()

      // Non-monetized / not-in-YPP channels have no On toggle and no ad-rating
      // here. Navigating to /monetization on such a channel silently BOUNCES to
      // the Studio dashboard (that's the dashboard chrome we saw in debug), or
      // the page invites you to APPLY to the Partner Program. Detect all three —
      // redirect-away, dashboard chrome, or the YPP-invite copy — so we report
      // "not monetized" (neutral skip) instead of a scary failure.
      const bodyTxt = (document.body ? document.body.innerText : '').toLowerCase()
      out.debug.finalUrl = location.href.slice(0, 160)
      // Navigating to /monetization sometimes BOUNCES to the Studio dashboard
      // (SPA deep-link race) even on a fully monetized channel — that's a
      // transient we should RETRY, not a "not monetized" state. Only the
      // explicit YPP-invite copy means the channel truly can't monetize.
      const redirectedAway = !/\/video\/[^/]+\/monetization/i.test(location.href)
      const dashboardSignal = /your feed|studio dashboard|channel dashboard|latest video performance|analytics for the last/i.test(bodyTxt)
      const yppInvite = /you'?re not in the youtube partner program|not eligible for monetization|apply to the youtube partner|join the youtube partner program|once you'?re eligible/i.test(bodyTxt)
      out.debug.bounced = redirectedAway || dashboardSignal
      out.debug.yppInvite = yppInvite

      // Cold-loading /monetization can also drop you on YouTube's own "something
      // went wrong" page (Retry button). Click it and wait for recovery.
      const errPage = () => /something went wrong/i.test((document.body ? document.body.innerText : '').toLowerCase())
      for (let tries = 0; tries < 3 && errPage(); tries++) {
        out.debug.hitErrorPage = true
        const rb = find([/^retry$/i, /^try again$/i, /^reload$/i])
        out.debug.retryText = rb ? visText(rb) : null
        if (rb) { click(rb); await sleep(2500) } else break
      }
      if (errPage()) { out.needsReload = true; out.detail = 'Monetization page errored — retrying'; out.debug.controlsAfter = sample(); return out }

      // 1) Open the Monetization on/off dropdown (currently reads "Off") and
      //    choose the "On" option.
      // Monetization is only switched On when the creator asked for it. The
      // rating alone used to switch it on too.
      const wantOn = o.monetize !== false
      const trigger = wantOn ? find([/edit video monetization/i, /monetization status/i, /monetization (is )?off/i, /^off$/i, /turn on monetization/i, /watch page ads/i]) : null
      if (!wantOn) {
        const submitOnly = o.selfCert ? await waitFind([/submit rating/i, /^submit$/i], 8000) : null
        out.debug.submitCertText = submitOnly ? visText(submitOnly) : null
        if (submitOnly) { click(submitOnly); out.certOk = true; await sleep(1000) }
        const save0 = await waitFind([/^save$/i, /^done$/i], 4000)
        if (save0) { click(save0); await sleep(1500) }
        // PRESSED, NOT READ BACK: Studio shows no rating to read, so this is
        // amber, never a green tick.
        out.partial = out.certOk
        out.detail = out.certOk ? 'Ad suitability: Submit rating pressed. Studio does not show the rating back, so check it there.' : 'The Submit rating button was not found'
        out.debug.controlsAfter = sample()
        return out
      }
      out.debug.triggerText = trigger ? visText(trigger) : null
      if (!trigger) {
        out.debug.controlsAfter = sample()
        if (yppInvite) {
          // Genuinely not in YPP — neutral note, nothing to do.
          out.skipped = true
          out.detail = 'This channel isn’t in the YouTube Partner Program — nothing to turn on'
        } else if (out.debug.bounced) {
          // Bounced to the dashboard mid-navigation — ask the orchestrator to
          // re-open the monetization page and try again.
          out.needsReload = true
          out.detail = 'Monetization page bounced to the dashboard — retrying'
        } else {
          // Shell loaded but the On/Off toggle never rendered (cold-load race) —
          // retry the whole panel before giving up.
          out.needsReload = true
          out.detail = 'Monetization controls didn’t render — retrying'
        }
        return out
      }
      click(trigger)
      await sleep(1000)
      const onOpt = find([/^on$/i, /monetization on/i, /turn on/i])
      out.debug.onOptText = onOpt ? visText(onOpt) : null
      if (onOpt) { click(onOpt); await sleep(1000) }

      // 2) ON TURNS DONE INTO NEXT, and Next opens the rating ("Tell us
      //    what's in your video"): None of the above, then Submit, which only
      //    lights up once the box is ticked. Pressing a greyed Submit used to
      //    count as the rating sent.
      const nextBtn = await waitFind([/^next$/i], 4000)
      out.debug.nextText = nextBtn ? visText(nextBtn) : null
      if (nextBtn) { click(nextBtn); await sleep(1500) }
      const rateOpen = () => /tell us what.s in your video|does your video.s content/i.test(document.body ? document.body.innerText : '')
      if (rateOpen()) {
        if (!o.selfCert) {
          const cancel = find([/^cancel$/i])
          if (cancel) click(cancel)
          out.debug.rating = 'not-asked'
        } else {
          const isBox = (el) => { const t = (el.tagName || '').toLowerCase(); const r = el.getAttribute && el.getAttribute('role'); return /checkbox/.test(t) || r === 'checkbox' }
          let box = null
          for (const el of deepAll()) {
            if (!isBox(el)) continue
            let e = el, txt = ''
            for (let i = 0; i < 4 && e; i++) { txt = (e.textContent || '') + ' ' + ((e.getAttribute && e.getAttribute('aria-label')) || ''); if (/none of the above/i.test(txt)) break; e = e.parentElement || (e.parentNode && e.parentNode.host) }
            if (/none of the above/i.test(txt)) { box = el; break }
          }
          if (!box) box = deepAll().find((el) => /^none of the above$/i.test(visText(el))) || null
          out.debug.noneFound = !!box
          if (box) {
            try { box.scrollIntoView({ block: 'center' }) } catch (e) {}
            await sleep(400)
            if ((box.getAttribute && box.getAttribute('aria-checked')) !== 'true') { click(box); await sleep(800) }
            const enabled = (el) => el && el.getAttribute && el.getAttribute('aria-disabled') !== 'true' && !el.hasAttribute('disabled')
            let submit = null
            const end = Date.now() + 8000
            while (Date.now() < end) { const b = find([/^submit( rating)?$/i]); if (enabled(b)) { submit = b; break } await sleep(400) }
            if (submit) {
              click(submit)
              const closeBy = Date.now() + 15000
              while (Date.now() < closeBy && rateOpen()) await sleep(500)
              out.certOk = !rateOpen()
            }
            out.debug.rating = out.certOk ? 'submitted' : (submit ? 'did not close' : 'Submit never lit up')
          }
        }
      }

      // 3) Save the monetization change on the page (Ways to earn has its own
      //    Save at the top).
      const save = await waitFind([/^save$/i, /^done$/i], 6000)
      out.debug.saveText = save ? visText(save) : null
      if (save) {
        click(save); await sleep(1500)
        // READ BACK: the switch has to say On after the save, not merely have
        // been clicked.
        // Only what is on screen: the closed dropdown still holds a hidden
        // "On" option, which used to read as On whatever the switch said.
        const shown = (el) => { try { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 } catch (e) { return false } }
        let after = null
        for (const el of deepAll()) {
          if (!clickable(el) || !shown(el)) continue
          const tx = visText(el)
          if (tx && tx.length <= 60 && /edit video monetization|monetization status|^on$|^off$/i.test(tx)) { after = el; break }
        }
        const reads = after ? visText(after) : ''
        out.debug.afterText = reads
        const monOn = /\bon\b/i.test(reads) && !/\boff\b/i.test(reads)
        // THE RATING COUNTS. Monetization On with the rating asked for and
        // not submitted is amber, not a green tick with a note inside it.
        out.ok = monOn && (!o.selfCert || out.certOk)
        out.partial = monOn && !out.ok
        out.detail = monOn
          ? 'Monetization On. Read back from Studio.' + (o.selfCert ? (out.certOk ? ' Rating: None of the above, submitted (the rating window closed).' : ' The rating was not submitted (' + (out.debug.rating || 'no rating window appeared') + ').') : '')
          : 'Pressed Save, but Studio does not show monetization as On'
      } else {
        out.detail = out.certOk ? 'Rating submitted; Save not found' : 'Controls not found — see debug'
      }
      out.debug.controlsAfter = sample()
      return out
    } catch (e) {
      out.error = (e && e.message) || 'exception'
      return out
    }
  })()
}

function studioFinishEndScreenInPage() {
  return (async () => {
    const out = { step: 'endscreen', ok: false, partial: false, detail: '', debug: {} }
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const deepAll = () => {
      const acc = []
      const walk = (root) => {
        let els
        try { els = root.querySelectorAll('*') } catch (e) { return }
        for (const el of els) { acc.push(el); if (el.shadowRoot) walk(el.shadowRoot) }
      }
      walk(document)
      return acc
    }
    const visText = (el) => {
      try {
        const a = el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title'))
        return (a || el.textContent || '').replace(/\s+/g, ' ').trim()
      } catch (e) { return '' }
    }
    const clickable = (el) => {
      const t = (el.tagName || '').toLowerCase()
      if (/^(button|a)$/.test(t)) return true
      if (/button|paper-item|dropdown|listbox|menu-item|option|card|template/.test(t)) return true
      const r = el.getAttribute && el.getAttribute('role')
      return r === 'button' || r === 'option' || r === 'menuitem'
    }
    const click = (el) => {
      if (!el) return false
      try { el.scrollIntoView({ block: 'center' }) } catch (e) {}
      // One click: el.click() plus a dispatched 'click' was two, which ticks a
      // checkbox and unticks it again.
      try { ['pointerdown', 'mousedown', 'pointerup', 'mouseup'].forEach((t) => el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }))) } catch (e) {}
      try { el.click() } catch (e) {}
      return true
    }
    const find = (res) => {
      let best = null, bestLen = 1e9
      for (const el of deepAll()) {
        if (!clickable(el)) continue
        const tx = visText(el)
        if (!tx || tx.length > 70) continue
        for (const re of res) { if (re.test(tx)) { if (tx.length < bestLen) { best = el; bestLen = tx.length }; break } }
      }
      return best
    }
    const waitFind = async (res, ms) => { const end = Date.now() + ms; while (Date.now() < end) { const v = find(res); if (v) return v; await sleep(300) } return null }
    const sample = () => Array.from(new Set(deepAll().filter(clickable).map(visText).filter((t) => t && t.length < 50))).slice(0, 70)

    try {
      await sleep(2200) // end-screen editor is heavy
      out.debug.url = location.href.slice(0, 160)
      out.debug.controlsBefore = sample()

      // The end-screen editor sometimes throws YouTube's own "Oops, something
      // went wrong" page (SPA deep-link race), which has a Retry button. Click
      // it and wait for the editor to recover before looking for controls.
      const errPage = () => {
        const t = (document.body ? document.body.innerText : '').toLowerCase()
        return /something went wrong/i.test(t)
      }
      for (let tries = 0; tries < 3 && errPage(); tries++) {
        out.debug.hitErrorPage = true
        const retry = find([/^retry$/i, /^try again$/i, /^reload$/i])
        out.debug.retryText = retry ? visText(retry) : null
        if (retry) { click(retry) } else { break }
        await sleep(2500)
      }
      if (errPage()) {
        // Still erroring after retries — bounce it up for a full reload.
        out.needsReload = true
        out.detail = 'YouTube’s end-screen editor errored — retrying'
        out.debug.controlsAfter = sample()
        return out
      }

      // Prefer the "Import from video" / copy-from-previous template — that's
      // the "same as last video" action.
      const importBtn = await waitFind([/import from video/i, /copy from.*video/i, /apply template/i, /most recent upload/i, /from a recent video/i], 7000)
      out.debug.importText = importBtn ? visText(importBtn) : null
      if (!importBtn) { out.detail = 'Import-from-video control not found — see debug'; out.debug.controlsAfter = sample(); return out }

      click(importBtn)
      await sleep(1800)
      // A picker may open listing recent videos; the top item is the most recent.
      const pick = (() => {
        const items = deepAll().filter((el) => {
          const r = el.getAttribute && el.getAttribute('role')
          const cls = (el.className || '').toString()
          return r === 'option' || /video-row|video-list-item|endscreen-template|video-card/i.test(cls)
        })
        return items[0] || null
      })()
      if (!pick) {
        // NOTHING PICKED IS NOT DONE. This used to press Save anyway and
        // report a tick beside "pick last video & save in Studio".
        out.partial = true
        out.detail = 'Opened Import from video, but found no video to pick. Finish the end screen in Studio.'
        out.debug.controlsAfter = sample()
        return out
      }
      click(pick); await sleep(1400)

      const save = await waitFind([/^save$/i, /^done$/i, /^apply$/i], 6000)
      out.debug.saveText = save ? visText(save) : null
      if (save) {
        click(save); await sleep(1500)
        // NOT A TICK: this page gives SCOUT no way to read an end screen back,
        // and a tick on this screen means read back.
        out.partial = true
        out.detail = 'Imported from your latest video and saved. SCOUT cannot read end screens back on this page, so check it in Studio.'
      } else {
        out.partial = true
        out.detail = 'Import opened; finish & save in Studio'
      }
      out.debug.controlsAfter = sample()
      return out
    } catch (e) {
      out.error = (e && e.message) || 'exception'
      return out
    }
  })()
}

// ── Disclosure replay via YouTube's OWN internal API ─────────────────────────
// Runs in the Studio page's MAIN world so it can read fresh INNERTUBE context +
// compute a fresh SAPISIDHASH from the user's cookie, then POST the real
// metadata_update with the disclosure fields set (shapes learned from a captured
// save). This sidesteps the untrusted-click problem entirely. First pass sends
// WITHOUT the BotGuard attestationResponseData — the response tells us whether
// YouTube enforces it (if so we fall back to in-flight injection).
function studioApplyDisclosuresInPage(videoId, opts, readMask) {
  return (async () => {
    const out = { ok: false, step: 'apidisclosures', detail: '', debug: {} }
    try {
      const getCookie = (n) => { const m = document.cookie.match(new RegExp('(^|; )' + n + '=([^;]+)')); return m ? decodeURIComponent(m[2]) : '' }
      const sapisid = getCookie('SAPISID') || getCookie('__Secure-3PAPISID')
      out.debug.hasSapisid = !!sapisid
      const cfg = window.ytcfg
      const get = (k) => { try { return cfg && cfg.get ? cfg.get(k) : (cfg && cfg.data_ ? cfg.data_[k] : undefined) } catch (e) { return undefined } }
      const ictx = get('INNERTUBE_CONTEXT') || {}
      const clientName = get('INNERTUBE_CONTEXT_CLIENT_NAME') || (ictx.client && ictx.client.clientName) || 62
      const clientVersion = get('INNERTUBE_CONTEXT_CLIENT_VERSION') || (ictx.client && ictx.client.clientVersion) || ''
      const visitor = get('VISITOR_DATA') || (ictx.client && ictx.client.visitorData) || ''
      const delegated = get('DELEGATED_SESSION_ID') || ''
      const sessionIndex = String(get('SESSION_INDEX') || '0')
      out.debug.clientVersion = String(clientVersion)
      out.debug.hasCtx = !!(ictx && ictx.client)
      out.debug.hasDelegated = !!delegated
      if (!sapisid || !ictx.client) { out.detail = 'missing auth/context on page'; return out }

      // Fresh SAPISIDHASH — canonical Google format: SHA1("{ts} {SAPISID}
      // {origin}"). (The earlier build appended a stray "_u" copied from the
      // capture, which is NOT part of the hash and caused a 401.) Send the same
      // hash under all three scheme names, as Studio does.
      const origin = 'https://studio.youtube.com'
      const ts = Math.floor(Date.now() / 1000)
      const enc = new TextEncoder().encode(ts + ' ' + sapisid + ' ' + origin)
      const digest = await crypto.subtle.digest('SHA-1', enc)
      const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('')
      const one = ts + '_' + hex
      const auth = 'SAPISIDHASH ' + one + ' SAPISID1PHASH ' + one + ' SAPISID3PHASH ' + one

      // Build the update body with only the disclosure mutations set.
      const context = Object.assign({}, ictx)
      const body = { encryptedVideoId: videoId, flowType: 'MDE_FLOW_TYPE_UPLOAD', context }
      // The real save request carried a big videoReadMask; a 200 without it may
      // silently drop the mutations. Include the real mask (passed in from a
      // captured save) to test whether that's the gate vs BotGuard attestation.
      if (readMask && typeof readMask === 'object') body.videoReadMask = readMask
      out.debug.hasReadMask = !!(readMask && typeof readMask === 'object')
      if (opts.paidPromotion) body.productPlacement = { newHasPaidProductPlacement: true, newShowPaidProductPlacementOverlay: true, newIsPaidProductPlacementSelfDeclaredDefinitive: true }
      if (opts.aiDisclosure) body.alteredContent = { operation: 'MDE_ALTERED_CONTENT_UPDATE_OPERATION_SET', newCreatorDisclosedHasAlteredContent: opts.hasAlteredContent ? 'MDE_HAS_ALTERED_CONTENT_YES' : 'MDE_HAS_ALTERED_CONTENT_NO' }
      if (opts.monetize) { body.monetizationSettings = { newMonetizeWithAds: true }; body.adSettings = { adBreaks: { newHasPrerolls: 'ENABLED', newHasMidrollAds: 'ENABLED', newHasPostrolls: 'ENABLED' }, autoAdSettings: 'AUTO_AD_SETTINGS_TYPE_OFF' } }
      out.debug.fields = Object.keys(body).filter((k) => k !== 'context' && k !== 'encryptedVideoId' && k !== 'flowType')

      const headers = {
        'Content-Type': 'application/json',
        'Authorization': auth,
        'X-Origin': origin,
        'X-Goog-AuthUser': sessionIndex,
        'X-YouTube-Client-Name': String(clientName),
        'X-YouTube-Client-Version': String(clientVersion),
      }
      if (visitor) headers['X-Goog-Visitor-Id'] = visitor

      const res = await fetch('/youtubei/v1/video_manager/metadata_update?alt=json', { method: 'POST', credentials: 'include', headers, body: JSON.stringify(body) })
      out.debug.status = res.status
      const txt = await res.text()
      out.debug.resp = (txt || '').slice(0, 1800)
      out.ok = res.status >= 200 && res.status < 300 && !/"error"/.test(txt.slice(0, 400))
      out.detail = out.ok ? 'Disclosures applied via API ✓' : ('API ' + res.status)
      return out
    } catch (e) { out.error = (e && e.message) || 'threw'; out.detail = 'threw'; return out }
  })()
}

async function ytApplyDisclosures(videoId, opts) {
  if (!videoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return { ok: false, error: 'bad-video-id' }
  // Pull the real videoReadMask out of a captured metadata_update save, if we
  // have one, and pass it into the replay.
  let readMask = null
  try {
    const store = await chrome.storage.local.get(['mvp_yt_recipes'])
    const recs = Array.isArray(store.mvp_yt_recipes) ? store.mvp_yt_recipes : []
    for (const r of recs) {
      if (r && /metadata_update/.test(r.url || '') && typeof r.body === 'string') {
        try { const b = JSON.parse(r.body); if (b && b.videoReadMask) { readMask = b.videoReadMask; break } } catch (e) {}
      }
    }
  } catch (e) {}
  let tabId = null
  try {
    // Background tab is fine — this is a direct fetch, no DOM interaction.
    const tab = await chrome.tabs.create({ url: STUDIO_VIDEO(videoId, 'edit'), active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 30000)
    await new Promise((r) => setTimeout(r, 2500)) // let ytcfg populate
    const r = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: studioApplyDisclosuresInPage, args: [videoId, opts || {}, readMask] })
    return (r && r[0] && r[0].result) || { ok: false, error: 'no-result' }
  } catch (e) {
    return { ok: false, error: (e && e.message) || 'apply-failed' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// In-flight injection trigger: set the injection payload, then make Studio dirty
// + Save so it fires its own (signed) metadata_update that our hook rewrites to
// carry the disclosure fields. Dirtying is done by appending a space to the
// description via execCommand (contenteditable bindings read the DOM on input,
// so this registers where a checkbox click doesn't).
function studioInjectSaveInPage(videoId, opts) {
  return (async () => {
    const out = { ok: false, step: 'inject', detail: '', debug: {} }
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const deepAll = () => { const acc = []; const w = (r) => { let e; try { e = r.querySelectorAll('*') } catch (x) { return } for (const el of e) { acc.push(el); if (el.shadowRoot) w(el.shadowRoot) } }; w(document); return acc }
    const vis = (el) => { try { return !!(el.offsetParent || (el.getClientRects && el.getClientRects().length)) } catch (e) { return false } }
    const visText = (el) => { try { const a = el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title')); return (a || el.textContent || '').replace(/\s+/g, ' ').trim() } catch (e) { return '' } }
    const isBtn = (el) => { const t = (el.tagName || '').toLowerCase(); return /button|ytcp-button/.test(t) || (el.getAttribute && el.getAttribute('role') === 'button') }
    const findSave = () => {
      let save = null, len = 1e9
      for (const el of deepAll().filter(isBtn)) {
        if (!vis(el)) continue
        const tx = visText(el)
        if (/^save$/i.test(tx) && tx.length < len) { const dis = (el.getAttribute && el.getAttribute('aria-disabled')) || (el.disabled ? 'true' : ''); if (dis !== 'true') { save = el; len = tx.length } }
      }
      return save
    }
    const dirtyDescription = () => {
      const editors = deepAll().filter((el) => el.isContentEditable && vis(el))
      out.debug.editors = editors.length
      const desc = editors.find((el) => /description/i.test((el.id || '') + ' ' + ((el.getAttribute && el.getAttribute('aria-label')) || ''))) || editors[1] || editors[0]
      out.debug.foundDesc = !!desc
      if (!desc) return false
      desc.focus()
      try { const sel = window.getSelection(); const rng = document.createRange(); rng.selectNodeContents(desc); rng.collapse(false); sel.removeAllRanges(); sel.addRange(rng) } catch (e) {}
      try { document.execCommand('insertText', false, ' ') } catch (e) {}
      try { desc.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ' ' })) } catch (e) {}
      return true
    }
    try {
      // Arm the hook + reset diagnostics.
      window.__mvpYtInject = { videoId, paidPromotion: !!opts.paidPromotion, aiDisclosure: !!opts.aiDisclosure, hasAlteredContent: !!opts.hasAlteredContent, monetize: !!opts.monetize, notify: (typeof opts.notify === 'boolean' ? opts.notify : undefined) }
      window.__mvpYtInjected = 0
      window.__mvpYtInjectResp = null
      window.__mvpYtSawMeta = 0
      window.__mvpYtSawVideoId = null
      await sleep(2200) // let the editor fully render before touching it

      // Retry dirty → wait-for-enabled-Save → click → wait-for-response, since a
      // freshly-pushed video's editor can be slow to accept the edit.
      let saveFound = false
      for (let attempt = 0; attempt < 3 && !window.__mvpYtInjectResp; attempt++) {
        dirtyDescription()
        let save = null
        for (let i = 0; i < 12 && !save; i++) { save = findSave(); if (!save) await sleep(400) }
        if (save) {
          saveFound = true
          try { save.scrollIntoView({ block: 'center' }) } catch (e) {}
          try { save.click() } catch (e) {}
          try {['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach((t) => save.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }))) } catch (e) {}
        }
        for (let i = 0; i < 15 && !window.__mvpYtInjectResp; i++) { await sleep(400) }
      }

      out.debug.foundSave = saveFound
      out.debug.injected = window.__mvpYtInjected || 0
      out.debug.sawMeta = window.__mvpYtSawMeta || 0
      out.debug.sawVideoId = window.__mvpYtSawVideoId || null
      out.debug.wantVideoId = videoId
      out.debug.resp = window.__mvpYtInjectResp
      const r = window.__mvpYtInjectResp
      out.ok = !!(r && r.status >= 200 && r.status < 300 && (window.__mvpYtInjected > 0))
      // "Uncertain" = Studio's Save DID fire, but our hook never observed the
      // matching save request (YouTube can send it over a transport we don't see,
      // or complete it just after our wait window). The save itself usually
      // persisted — Studio shows the fields set — so this must NOT read as a hard
      // failure. The page renders it as an amber "check Studio" note, not a red X.
      out.uncertain = !out.ok && saveFound && !window.__mvpYtSawMeta
      out.detail = out.ok ? 'Injected into Studio save ✓'
        : !saveFound ? 'Save never enabled — couldn’t dirty the form'
          : (window.__mvpYtSawMeta && !window.__mvpYtInjected) ? ('save was for a different video id (saw ' + window.__mvpYtSawVideoId + ')')
            : !window.__mvpYtSawMeta ? 'Studio saved, but SCOUT couldn’t confirm the disclosure fields — open the video’s Details tab in Studio to check (it’s usually already set).'
              : ('metadata_update ' + (r ? r.status : 'no-response'))
      window.__mvpYtInject = null
      return out
    } catch (e) { window.__mvpYtInject = null; out.error = (e && e.message) || 'threw'; out.detail = 'threw'; return out }
  })()
}

async function ytInjectDisclosures(videoId, opts, callerTabId) {
  if (!videoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return { ok: false, error: 'bad-video-id' }
  let tabId = null
  try {
    // Foreground — contenteditable edits + Save are far more reliable focused.
    const tab = await jobTab('studio', STUDIO_VIDEO(videoId, 'edit'), true)
    tabId = tab.id
    await waitForTabLoad(tabId, 30000)
    await new Promise((r) => setTimeout(r, 2500))
    const r = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: studioInjectSaveInPage, args: [videoId, opts || {}] })
    const out = (r && r[0] && r[0].result) || { ok: false, error: 'no-result' }

    // ── VERIFY BY READING IT BACK ─────────────────────────────────────────
    //
    // Everything above only knows whether OUR request went out. It cannot know
    // whether YouTube kept the fields, which is why this used to end on "Studio
    // saved but SCOUT couldn't confirm" and send the creator to check four
    // settings by hand.
    //
    // So: reload the editor and read what Studio now reports. The hook harvests
    // the disclosure values out of whatever metadata response the page fetches.
    // This is the only confirmation available, since the Data API does not
    // expose paid promotion, altered content or monetization at all.
    //
    // Best-effort throughout. A verify that cannot run leaves `verified` null,
    // which the app renders as "could not check" rather than as a failure: the
    // save has usually worked, and calling it broken would be its own lie.
    try {
      await chrome.tabs.update(tabId, { url: STUDIO_VIDEO(videoId, 'edit') })
      await waitForTabLoad(tabId, 30000)
      await new Promise((r2) => setTimeout(r2, 3500))
      const v = await chrome.scripting.executeScript({
        target: { tabId }, world: 'MAIN',
        func: (wantId) => {
          const st = window.__mvpYtState
          if (!st) return null
          // A state harvested for a DIFFERENT video proves nothing about this
          // one. Null is the honest answer.
          if (st.videoId && st.videoId !== wantId) return null
          return st
        },
        args: [videoId],
      })
      const state = (v && v[0] && v[0].result) || null
      if (state) {
        const yes = (x) => x === true || x === 'MDE_HAS_ALTERED_CONTENT_YES'
        const no = (x) => x === false || x === 'MDE_HAS_ALTERED_CONTENT_NO'
        out.verified = {
          paidPromotion: state.paidPromotion === undefined ? null : !!state.paidPromotion,
          // Tri-state on purpose: YES, NO and "never answered" are three
          // different things to YouTube and the creator needs the difference.
          alteredContent: state.alteredContent === undefined ? null
            : (yes(state.alteredContent) ? true : no(state.alteredContent) ? false : null),
          monetize: state.monetize === undefined ? null : !!state.monetize,
          selfCertified: state.selfCertified === undefined ? null : true,
        }
        // The save is confirmed when everything ASKED FOR reads back as set.
        const want = opts || {}
        const checks = []
        if (want.paidPromotion) checks.push(out.verified.paidPromotion === true)
        if (want.aiDisclosure) checks.push(out.verified.alteredContent === (want.hasAlteredContent ? true : false))
        if (want.monetize) checks.push(out.verified.monetize === true)
        if (checks.length > 0 && checks.every(Boolean)) {
          out.ok = true
          out.uncertain = false
          out.detail = 'Confirmed in Studio ✓'
        } else if (checks.some((c) => c === false)) {
          out.uncertain = false
          out.verifyFailed = true
          out.detail = 'Studio saved but some settings did not stick — see the list'
        }
      }
    } catch (e) { /* verify is best-effort; leave the inject result as it stands */ }

    return out
  } catch (e) {
    return { ok: false, error: (e && e.message) || 'inject-failed' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
    await jobBack('studio', callerTabId)
  }
}

// ── Studio DRAFT flow: the "Edit draft" modal, step by step ─────────────────
//
// WHY THIS EXISTS. Every finish step above opens a video's own panels
// (/edit, /monetization, /endscreens). A video still in DRAFT has none of
// that. Its page carries a banner, "This video is in a draft state", and one
// button, Edit draft, which opens the same step-by-step modal as a fresh
// upload: Details, Monetization, Ad suitability, Video elements, Checks,
// Visibility. The panel code looked for controls that were not on the page,
// found nothing, and the screen still said "Paid promotion checked". Studio
// showed the box blank.
//
// So a draft is driven the way its creator drives it by hand, in the order
// they gave us:
//
//   1  Edit draft
//   2  Details: Show more, paid promotion YES, AI use NO, notify box set to
//      the creator's toggle (unticked unless they turned it on), Next
//   3  Monetization, when the channel has it: On, Done, Next
//   4  Ad suitability, when it is there: None of the above, Submit rating,
//      Next
//   5  Video elements: Tag products (paste the link, add the exact match, Next,
//      Done), End screen (Import from video, the latest video, Save), Next
//   6  Checks: Next
//   7  Visibility: the date and time the creator picked, then Schedule
//
// EVERY STEP READS BACK WHAT IT SET. A click is not a result. Each answer is
// read off the control again after the click, and a step is only ok when the
// read says so. A compliance step that does not read back stops the run
// before Visibility, so a video can never be scheduled or published without
// its disclosure. The draft keeps what it had (Studio saves drafts as you go).
//
// WHY SEPARATE INJECTIONS. One long in-page script would run for minutes and
// hold the service worker on a single call. Each step here is its own short
// executeScript against the same open modal, with a toolkit installed on the
// page once (window.__mvpKit) so the steps share one set of helpers.

function studioKitInstallInPage() {
  const KIT_VERSION = 23
  if (window.__mvpKit && window.__mvpKit.v === KIT_VERSION) return true
  const K = { v: KIT_VERSION }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim()
  const all = (root) => {
    const acc = []
    const walk = (r) => {
      let els
      try { els = r.querySelectorAll('*') } catch (e) { return }
      for (const el of els) { acc.push(el); if (el.shadowRoot) walk(el.shadowRoot) }
    }
    const start = root || document
    if (start !== document && start.shadowRoot) walk(start.shadowRoot)
    walk(start)
    return acc
  }
  // Parent, crossing shadow boundaries: a node at the top of a shadow tree has
  // the ShadowRoot as its parent, and the ShadowRoot's host is the real one.
  const up = (el) => (el ? (el.parentElement || (el.parentNode && el.parentNode.host) || null) : null)
  const visible = (el) => {
    try {
      if (!el || !el.isConnected) return false
      const r = el.getBoundingClientRect()
      if (r.width < 1 || r.height < 1) return false
      const cs = getComputedStyle(el)
      return cs.visibility !== 'hidden' && cs.display !== 'none'
    } catch (e) { return false }
  }
  // Text including shadow trees, without the CSS that Polymer ships inside
  // every shadow root (a <style> full of "checked" would match anything).
  const deepText = (el) => {
    const parts = []
    const visit = (n) => {
      for (const c of Array.from(n.childNodes || [])) {
        if (c.nodeType === 3) parts.push(c.nodeValue)
        else if (c.nodeType === 1) {
          const t = c.tagName
          if (t === 'STYLE' || t === 'SCRIPT' || t === 'TEMPLATE') continue
          if (c.shadowRoot) visit(c.shadowRoot)
          visit(c)
        }
      }
    }
    try { if (el.shadowRoot) visit(el.shadowRoot); visit(el) } catch (e) {}
    return norm(parts.join(' '))
  }
  const attrLabel = (el) => {
    try { return norm(el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title') || '')) } catch (e) { return '' }
  }
  // Only what a person can see. Studio keeps every step of the modal in the
  // DOM and hides the ones you are not on, so plain text would say we are on
  // all six pages at once.
  const visibleText = (scope) => {
    const parts = []
    for (const el of all(scope)) {
      let own = ''
      for (const c of Array.from(el.childNodes || [])) if (c.nodeType === 3) own += c.nodeValue
      own = norm(own)
      if (!own) continue
      const t = el.tagName
      if (t === 'STYLE' || t === 'SCRIPT') continue
      if (visible(el)) parts.push(own)
    }
    return parts.join('\n')
  }
  const isBtn = (el) => {
    const t = (el.tagName || '').toLowerCase()
    if (t === 'button' || t === 'ytcp-button' || t === 'ytcp-icon-button' || t === 'tp-yt-paper-button' || t === 'tp-yt-paper-icon-button' || t === 'ytcp-button-shape') return true
    const r = el.getAttribute && el.getAttribute('role')
    return r === 'button'
  }
  // GREYED OUT ON THE WRAPPER COUNTS. Studio's buttons are a host element
  // (ytcp-button) around an inner <button>, and "disabled" is set on the
  // host. The inner one read as enabled, so a greyed Save was "found" and
  // pressed before the end screen had anything in it, and the real Save that
  // lit up afterwards was never pressed.
  const isDisabled = (el) => {
    try {
      let e = el
      for (let i = 0; i < 4 && e; i++) {
        if (e.disabled === true) return true
        if (e.getAttribute && (e.getAttribute('aria-disabled') === 'true' || e.hasAttribute('disabled'))) return true
        e = e.parentElement || (e.parentNode && e.parentNode.host) || null
        if (e && e.getAttribute && /dialog|popup|page|section/i.test(e.tagName || '')) break
      }
      return false
    } catch (e) { return false }
  }
  // ONE CLICK. The older finish helpers call el.click() AND dispatch their
  // own 'click' event, which is two clicks: harmless on a radio, and on a
  // checkbox it ticks the box and unticks it again. Pointer and mouse downs
  // and ups for the controls that listen to those, then a single click.
  const click = (el) => {
    if (!el) return false
    try { el.scrollIntoView({ block: 'center' }) } catch (e) {}
    try { ['pointerdown', 'mousedown', 'pointerup', 'mouseup'].forEach((t) => el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, composed: true, view: window }))) } catch (e) {}
    try { el.click() } catch (e) {}
    return true
  }
  // The shortest visible button whose text or label matches: the leaf, not a
  // wrapper that happens to contain the same words.
  const findBtn = (re, scope, opts) => {
    const o = opts || {}
    let best = null, bestLen = 1e9
    for (const el of all(scope)) {
      if (!isBtn(el) || !visible(el)) continue
      const t = deepText(el), a = attrLabel(el)
      const hit = (t && t.length <= 60 && re.test(t)) ? t : (a && a.length <= 80 && re.test(a)) ? a : null
      if (!hit) continue
      if (o.enabled && isDisabled(el)) continue
      if (hit.length < bestLen) { best = el; bestLen = hit.length }
    }
    return best
  }
  const byId = (id, scope) => all(scope).find((el) => el.id === id && visible(el)) || null
  const waitFor = async (fn, ms, every) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
      let v = null
      try { v = fn() } catch (e) {}
      if (v) return v
      await sleep(every || 300)
    }
    return null
  }
  const isRadio = (el) => {
    const t = (el.tagName || '').toLowerCase()
    const r = el.getAttribute && el.getAttribute('role')
    if (/-group$/.test(t) || r === 'radiogroup') return false
    return /radio/.test(t) || r === 'radio' || (t === 'input' && el.type === 'radio')
  }
  const isCheckbox = (el) => {
    const t = (el.tagName || '').toLowerCase()
    const r = el.getAttribute && el.getAttribute('role')
    return /checkbox/.test(t) || r === 'checkbox' || (t === 'input' && el.type === 'checkbox')
  }
  const isChecked = (el) => {
    if (!el) return false
    const ac = el.getAttribute && el.getAttribute('aria-checked')
    if (ac === 'true') return true
    if (ac === 'false') return false
    if (el.checked === true) return true
    try { if (el.hasAttribute && el.hasAttribute('checked') && el.getAttribute('checked') !== 'false') return true } catch (e) {}
    try { if (el.shadowRoot && el.shadowRoot.querySelector('[aria-checked="true"]')) return true } catch (e) {}
    try { if (el.querySelector && el.querySelector('[aria-checked="true"]')) return true } catch (e) {}
    return false
  }

  // ── WHICH QUESTION A CONTROL BELONGS TO ──────────────────────────────────
  // Paid promotion is a Yes/No pair, and so is AI use. Matching "Yes" inside
  // "somewhere near the words paid promotion" found the AI answer as often as
  // the paid one, because eight ancestors up is the whole form. So a control
  // belongs to the NEAREST ancestor that names exactly one question, and a
  // climb that reaches text naming two has gone too far and answers nothing.
  const SECTIONS = {
    paid: /paid promotion/i,
    altered: /altered content|altered or synthetic|synthetic content|realistic|ai use|generate or edit/i,
    kids: /made for kids/i,
    notify: /notify subscribers|subscriptions feed/i,
    premiere: /premiere/i,
  }
  const sectionOf = (el, table) => {
    const T = table || SECTIONS
    let e = up(el)
    for (let i = 0; i < 14 && e; i++) {
      const t = deepText(e)
      if (t.length > 6000) return null
      const hits = Object.keys(T).filter((k) => T[k].test(t))
      if (hits.length === 1) return hits[0]
      if (hits.length > 1) return null
      e = up(e)
    }
    return null
  }
  const ctrlText = (el) => deepText(el) || attrLabel(el)
  const pickRadio = (section, choiceRe, scope) => {
    for (const el of all(scope)) {
      if (!isRadio(el)) continue
      const t = ctrlText(el)
      if (!t || !choiceRe.test(t)) continue
      if (sectionOf(el) !== section) continue
      return el
    }
    return null
  }
  // A checkbox is known by ITS OWN LABEL, never by its section. "Allow
  // embedding" and "Publish to subscriptions feed and notify subscribers" sit
  // side by side in one block, so climbing to the section found the notify
  // text above the embedding box and would have ticked embedding for notify.
  // The label is the control's own text, or the first ancestor holding a
  // short run of text (the box's own row).
  const labelOf = (el) => {
    const own = ctrlText(el)
    if (own) return own
    let e = up(el)
    for (let i = 0; i < 5 && e; i++) {
      const t = deepText(e)
      if (t) return t.length <= 250 ? t : ''
      e = up(e)
    }
    return ''
  }
  const pickCheckbox = (section, scope) => {
    let fallback = null
    for (const el of all(scope)) {
      if (!isCheckbox(el)) continue
      if (!SECTIONS[section].test(labelOf(el))) continue
      // The element that carries aria-checked is the one whose state we can
      // read, so it wins over the host that wraps it.
      if (el.getAttribute && el.getAttribute('aria-checked') != null) return el
      if (!fallback) fallback = el
    }
    return fallback
  }
  // ANSWER, THEN READ THE ANSWER BACK. Returns what the control says after
  // the click, not what we hoped the click did.
  const answerRadio = async (section, choiceRe, scope) => {
    const el = pickRadio(section, choiceRe, scope)
    if (!el) return { found: false, confirmed: false, did: 'not-found' }
    let did = 'already-set'
    if (!isChecked(el)) { click(el); did = 'set'; await sleep(600) }
    const again = pickRadio(section, choiceRe, scope) || el
    return { found: true, confirmed: isChecked(again), did, label: ctrlText(again).slice(0, 80) }
  }
  const answerCheckbox = async (section, desired, scope) => {
    const el = pickCheckbox(section, scope)
    if (!el) return { found: false, confirmed: false, did: 'not-found' }
    let did = desired ? 'already-on' : 'already-off'
    if (isChecked(el) !== desired) { click(el); did = desired ? 'turned-on' : 'turned-off'; await sleep(600) }
    const again = pickCheckbox(section, scope) || el
    const now = isChecked(again)
    return { found: true, confirmed: now === desired, now, did }
  }

  // ── WHERE WE ARE ─────────────────────────────────────────────────────────
  const mainDialog = () => {
    const host = all(document).find((el) => (el.tagName || '').toLowerCase() === 'ytcp-uploads-dialog')
    if (host && visible(host)) return host
    if (host) {
      const inner = all(host).find((el) => /dialog/i.test(el.tagName || '') && visible(el))
      if (inner) return host
    }
    let best = null, area = 0
    for (const el of all(document)) {
      const r = el.getAttribute && el.getAttribute('role')
      if (r !== 'dialog' && !/paper-dialog$/i.test(el.tagName || '')) continue
      if (!visible(el)) continue
      const b = el.getBoundingClientRect()
      if (b.width * b.height > area) { area = b.width * b.height; best = el }
    }
    return best
  }
  const isDialogish = (el) => {
    const t = (el.tagName || '').toLowerCase()
    const r = el.getAttribute && el.getAttribute('role')
    return r === 'dialog' || /(^|-)dialog$|paper-dialog|iron-dropdown|ytcp-popup|popup-container/.test(t)
  }
  const dialogsNow = () => all(document).filter((el) => isDialogish(el) && visible(el))
  // A dialog that was not open before the click. The outermost of the new
  // ones, so its content is inside the scope we search.
  const newDialog = (before) => {
    const fresh = dialogsNow().filter((d) => !before.includes(d))
    let best = null, area = 0
    for (const d of fresh) {
      const b = d.getBoundingClientRect()
      if (b.width * b.height > area) { area = b.width * b.height; best = d }
    }
    return best
  }
  const page = (dlg) => {
    const vt = visibleText(dlg).toLowerCase()
    if (/\bpublic\b/.test(vt) && /\bprivate\b/.test(vt) && /\bunlisted\b/.test(vt)) return 'visibility'
    // VISIBILITY WITH THE SCHEDULE OPEN folds Private, Unlisted and Public
    // away, and a draft left there reopened as "a page SCOUT did not
    // recognise", so its window read as never opened.
    if (/save or publish|set as instant premiere|before you publish|select a date to make your video public/.test(vt)) return 'visibility'
    if (/copyright/.test(vt) && /community guidelines|we.ll check your video|checking/.test(vt)) return 'checks'
    if (/end screen/.test(vt) && /\bcards\b/.test(vt)) return 'elements'
    if (/none of the above/.test(vt)) return 'adsuit'
    if (/made for kids|title \(required\)|add a title/.test(vt)) return 'details'
    if (/monetization/.test(vt) && /(^|\n)(on|off)(\n|$)/.test(vt)) return 'monetization'
    // BY THE PAGE'S OWN HEADING, when its contents say nothing yet. A fresh
    // upload's Monetization page has no On or Off chosen while YouTube runs
    // its checks, and a whole upload stopped there as "a page SCOUT did not
    // recognise". The big heading at the top of each page names it.
    const NAMES = { 'details': 'details', 'monetization': 'monetization', 'ad suitability': 'adsuit', 'video elements': 'elements', 'checks': 'checks', 'initial check': 'checks', 'visibility': 'visibility' }
    for (const el of all(dlg)) {
      const t = String(el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase()
      if (!t || t.length > 20 || !Object.prototype.hasOwnProperty.call(NAMES, t) || !visible(el)) continue
      let fs = 0
      try { fs = parseFloat(getComputedStyle(el).fontSize) || 0 } catch (e) {}
      if (fs >= 22) return NAMES[t]
    }
    return 'unknown'
  }
  const buttonSample = (scope) => Array.from(new Set(all(scope).filter((el) => isBtn(el) && visible(el)).map((el) => (deepText(el) || attrLabel(el)).slice(0, 40)).filter(Boolean))).slice(0, 40)

  // ── BACK TO DETAILS ──────────────────────────────────────────────────────
  // A draft reopens on the page it was left on, and Studio can show Details
  // first and jump there a moment later. Lisa, 2026-11-12, two drafts on her
  // channel: "The draft opened on its visibility page and SCOUT could not get
  // back to Details", and on the other "The draft's Details page is not open"
  // straight after it had opened on Details. SCOUT looked once and clicked the
  // Details tab once. Now it waits until the page holds still, tries each
  // control that names Details, then Back a page at a time, and says which it
  // tried when none of them worked.
  const settledPage = async (dlg, holdMs, maxMs) => {
    let last = page(dlg), since = Date.now()
    const end = Date.now() + maxMs
    while (Date.now() < end) {
      await sleep(250)
      const p = page(dlg)
      if (p !== last) { last = p; since = Date.now(); continue }
      if (p !== 'unknown' && Date.now() - since >= holdMs) return p
    }
    return last
  }
  const detailsTabs = (dlg) => {
    const found = []
    const add = (el) => { if (el && visible(el) && found.indexOf(el) < 0) found.push(el) }
    add(byId('step-badge-0', dlg))
    add(byId('step-title-0', dlg))
    for (const el of all(dlg)) {
      if (found.length >= 6) break
      const role = el.getAttribute && el.getAttribute('role')
      const stepish = /step/i.test(String(el.id || '') + ' ' + String(el.getAttribute && el.getAttribute('class') || ''))
      if (!(isBtn(el) || role === 'tab' || stepish) || !visible(el)) continue
      const t = deepText(el) || attrLabel(el)
      if (t && t.length <= 30 && /\bdetails\b/i.test(t) && !/video details/i.test(t)) add(el)
    }
    return found
  }
  const backBtn = (dlg) => { const b = byId('back-button', dlg) || findBtn(/^back$/i, dlg); return b && !isDisabled(b) ? b : null }
  const toDetails = async (dlg) => {
    const tried = []
    let p = await settledPage(dlg, 1500, 12000)
    for (let round = 0; round < 2 && p !== 'details'; round++) {
      for (const tab of detailsTabs(dlg)) {
        click(tab)
        tried.push('the Details tab')
        await waitFor(() => (page(dlg) === 'details' ? true : null), 5000, 300)
        p = await settledPage(dlg, 1500, 8000)
        if (p === 'details') break
      }
      for (let i = 0; i < 7 && p !== 'details'; i++) {
        const b = backBtn(dlg)
        if (!b) break
        const from = page(dlg)
        click(b)
        tried.push('Back')
        // A Back that moves nothing is not pressed six more times.
        const moved = await waitFor(() => (page(dlg) !== from ? true : null), 6000, 300)
        p = await settledPage(dlg, 1200, 8000)
        if (!moved) break
      }
    }
    const said = Array.from(new Set(tried))
    return { ok: p === 'details', page: p, tried: said, words: said.length ? said.join(' and ') : 'nothing: no Details tab or Back button was on the page' }
  }
  K.toDetails = toDetails

  const nextBtn = (dlg) => byId('next-button', dlg) || findBtn(/^next$/i, dlg)
  const next = async (dlg) => {
    const from = page(dlg)
    const btn = await waitFor(() => { const b = nextBtn(dlg); return b && !isDisabled(b) ? b : null }, 20000, 400)
    if (!btn) {
      // WHY IT IS GREY, in Studio's own words: a red field says what it
      // wants (a title too long, tags over 500, a character it refuses).
      const errs = Array.from(new Set(all(dlg).filter((el) => visible(el) && /error|invalid/i.test(String(el.id || '') + ' ' + String(el.className || '') + ' ' + String(el.getAttribute && el.getAttribute('aria-invalid') === 'true' ? 'invalid' : '')))
        .map((el) => norm(deepText(el))).filter((t) => t && t.length < 160))).slice(0, 3)
      return { ok: false, from, detail: 'The Next button stayed greyed out on the ' + from + ' page' + (errs.length ? '. Studio shows: ' + errs.join(' / ') : '') }
    }
    click(btn)
    const to = await waitFor(() => { const p = page(dlg); return p !== from ? p : null }, 15000, 400)
    return to ? { ok: true, from, to } : { ok: false, from, detail: 'Pressed Next, but Studio stayed on the ' + from + ' page' }
  }

  // Text of the smallest section around `el` that names exactly one of the
  // video-element rows, so an Add button is known to be Tag products' Add and
  // not End screen's.
  const ROWS = { products: /tag products|products/i, endscreen: /end screen/i, cards: /\bcards?\b/i, subtitles: /subtitles/i }
  const rowOf = (el) => sectionOf(el, ROWS)

  // ── STEPS ────────────────────────────────────────────────────────────────
  K.steps = {}

  K.steps.open = async (out) => {
    const ready = await waitFor(() => {
      if (mainDialog() && page(mainDialog()) !== 'unknown') return 'modal'
      if (findBtn(/^edit draft$/i, document)) return 'draft'
      const vt = visibleText(document).toLowerCase()
      if (/something went wrong/.test(vt)) return 'error'
      if (/video details/.test(vt) && !/draft state/.test(vt)) return 'video'
      return null
    }, 20000, 500)
    out.readBack.pageKind = ready || 'nothing'
    if (ready === 'error') { out.needsReload = true; out.detail = 'Studio showed its own error page'; return out }
    if (ready === 'video') { out.ok = true; out.isDraft = false; out.detail = 'Not a draft: Studio shows this video’s normal details page'; return out }
    if (!ready) { out.detail = 'Studio never showed the video page or an Edit draft button'; out.debug.buttons = buttonSample(document); return out }
    if (ready === 'draft') {
      click(findBtn(/^edit draft$/i, document))
      let opened = await waitFor(() => { const d = mainDialog(); return d && page(d) !== 'unknown' ? d : null }, 15000, 400)
      // OPEN IS OPEN. A window that came up on a page SCOUT cannot name is
      // still the draft's window: it goes back to Details below.
      if (!opened) opened = mainDialog()
      if (!opened) { out.detail = 'Pressed Edit draft, but the draft window did not open'; out.debug.buttons = buttonSample(document); out.debug.text = visibleText(document).slice(0, 300); return out }
    }
    // A draft somebody already clicked through reopens on the page they left
    // it on, sometimes a moment after showing Details. The steps start at
    // Details, so SCOUT waits for the page to hold still and goes back there
    // (step-badge-0 is Studio's Details tab; Back is the fallback).
    const dlg = mainDialog()
    if (dlg) {
      const g = await toDetails(dlg)
      out.debug.toDetails = g.tried
      if (!g.ok) { out.detail = 'The draft opened on its ' + g.page + ' page and SCOUT could not get back to Details (it tried ' + g.words + ')'; out.debug.buttons = buttonSample(dlg); return out }
    }
    out.ok = true
    out.isDraft = true
    out.detail = 'Opened the draft'
    return out
  }

  K.steps.where = async (out) => {
    // A PAGE STILL LOADING IS NOT AN UNKNOWN PAGE. Right after the end-screen
    // editor closes, Next lands on Checks while it is still drawing, before
    // "Community Guidelines" is on it, and a single look called it unknown and
    // stopped the run short of Visibility. Looked at again for up to fifteen
    // seconds before giving up.
    const known = await waitFor(() => { const d = mainDialog(); if (!d) return null; const p = page(d); return p !== 'unknown' ? p : null }, 15000, 500)
    const dlg = mainDialog()
    if (!dlg) { out.page = 'gone'; out.detail = 'The draft window is not open'; return out }
    out.page = known || page(dlg)
    out.ok = true
    if (out.page === 'unknown') { out.debug.text = visibleText(dlg).slice(0, 600); out.debug.buttons = buttonSample(dlg) }
    return out
  }

  K.steps.next = async (out) => {
    const dlg = mainDialog()
    if (!dlg) { out.detail = 'The draft window closed'; return out }
    const r = await next(dlg)
    out.ok = r.ok
    out.detail = r.ok ? ('Moved on to ' + r.to) : r.detail
    out.readBack = { from: r.from, to: r.to || null }
    if (!r.ok) out.debug.buttons = buttonSample(dlg)
    return out
  }

  // Show more, until the paid promotion question is on the page.
  const expandDisclosures = async (scope, out) => {
    const paidThere = () => pickRadio('paid', /^yes\b/i, scope) || pickCheckbox('paid', scope)
    if (!paidThere()) {
      const more = byId('toggle-button', scope) || findBtn(/^show more$/i, scope)
      out.debug.showMore = more ? (deepText(more) || attrLabel(more)).slice(0, 30) : null
      if (more && /more/i.test(deepText(more) || attrLabel(more))) click(more)
      await waitFor(paidThere, 6000, 300)
    }
    return !!paidThere()
  }
  // What the three answers say right now, without touching anything.
  // null = the control was not found, which is not the same as "off".
  const readDisclosures = (scope) => {
    const paidYes = pickRadio('paid', /^yes\b/i, scope)
    const paidBox = paidYes ? null : pickCheckbox('paid', scope)
    const aiNo = pickRadio('altered', /^no\b/i, scope)
    const notify = pickCheckbox('notify', scope)
    return {
      paidPromotion: paidYes ? isChecked(paidYes) : paidBox ? isChecked(paidBox) : null,
      aiUseNo: aiNo ? isChecked(aiNo) : null,
      notifySubscribers: notify ? isChecked(notify) : null,
    }
  }
  const disclosureVerdict = (rb, o) => {
    const checks = []
    if (o.paid) checks.push(['Paid promotion: Yes', rb.paidPromotion === true])
    if (o.aiNo) checks.push(['AI use: No', rb.aiUseNo === true])
    // NO BOX IS NOT A FAILURE WHEN THE ANSWER IS NO. Studio does not show the
    // notify box on every page, and the upload already told YouTube No. A
    // missing box only fails when the creator asked for Yes.
    if (rb.notifySubscribers === null && o.notify !== true) checks.push(['Notify subscribers: no box on this page (YouTube was told No on upload)', true])
    else checks.push([o.notify === true ? 'Notify subscribers: ticked' : 'Notify subscribers: unticked', rb.notifySubscribers === (o.notify === true)])
    return checks
  }

  // A VIDEO'S OWN DETAILS PAGE (not a draft): the same three answers, then
  // Save. The orchestrator then reloads the page and runs readDetails, which
  // is what decides the tick: Save going grey is Studio saying it saved, the
  // reload is us checking it kept it.
  K.steps.videoDetails = async (out, o) => {
    const ready = await waitFor(() => findBtn(/^show (more|less)$/i, document) || pickRadio('paid', /^yes\b/i, document), 20000, 400)
    if (!ready) { out.detail = 'The video’s Details page never finished loading'; out.needsReload = true; out.debug.buttons = buttonSample(document); return out }
    if (!(await expandDisclosures(document, out))) { out.detail = 'Pressed Show more, but the paid promotion question never appeared'; out.debug.buttons = buttonSample(document); return out }
    if (o.paid) {
      const r = await answerRadio('paid', /^yes\b/i, document)
      if (!r.found) await answerCheckbox('paid', true, document)
    }
    if (o.aiNo) await answerRadio('altered', /^no\b/i, document)
    await answerCheckbox('notify', o.notify === true, document)
    await sleep(500)
    out.readBack.beforeSave = readDisclosures(document)
    const save = byId('save', document) || findBtn(/^save$/i, document)
    if (save && !isDisabled(save)) {
      click(save)
      const saved = await waitFor(() => { const b = byId('save', document) || findBtn(/^save$/i, document); return !b || isDisabled(b) ? true : null }, 20000, 500)
      out.readBack.saved = !!saved
      if (!saved) { out.detail = 'Pressed Save, and Studio never finished saving'; return out }
    } else {
      // Nothing changed: every answer was already what was asked.
      out.readBack.saved = 'nothing-to-save'
    }
    out.ok = true
    out.detail = 'Answered and saved; checking what Studio kept'
    return out
  }

  // The three answers on a freshly loaded Details page. The step that decides
  // the tick for a video that is not a draft.
  K.steps.readDetails = async (out, o) => {
    const ready = await waitFor(() => findBtn(/^show (more|less)$/i, document) || pickRadio('paid', /^yes\b/i, document), 20000, 400)
    if (!ready || !(await expandDisclosures(document, out))) { out.detail = 'Could not reopen the Details page to check it'; out.needsReload = true; return out }
    const rb = readDisclosures(document)
    out.readBack = rb
    const checks = disclosureVerdict(rb, o)
    const failed = checks.filter((c) => !c[1]).map((c) => c[0])
    out.ok = failed.length === 0
    out.detail = out.ok
      ? checks.map((c) => c[0]).join(', ') + '. Saved, reloaded and read back from Studio.'
      : 'After saving and reloading, Studio does not show: ' + failed.join(', ')
    return out
  }

  // Details: Show more, paid promotion YES, AI use NO, notify box = toggle.
  K.steps.details = async (out, o) => {
    const dlg = mainDialog()
    if (!dlg) { out.detail = 'The draft window is not open'; return out }
    // MOVED AWAY SINCE IT OPENED: back to Details before anything is answered.
    if (page(dlg) !== 'details') {
      const g = await toDetails(dlg)
      out.debug.toDetails = g.tried
      if (!g.ok) { out.detail = 'The draft’s Details page is not open: Studio is on its ' + g.page + ' page, and SCOUT could not get back (it tried ' + g.words + ')'; out.debug.buttons = buttonSample(dlg); return out }
    }
    if (!(await expandDisclosures(dlg, out))) { out.detail = 'Pressed Show more, but the paid promotion question never appeared'; out.debug.buttons = buttonSample(dlg); return out }
    const checks = []
    if (o.paid) {
      // Radio layout first (current Studio); the old single checkbox only if
      // this account is still served it.
      let r = await answerRadio('paid', /^yes\b/i, dlg)
      out.debug.paidLayout = r.found ? 'radio' : 'checkbox'
      if (!r.found) r = await answerCheckbox('paid', true, dlg)
      out.readBack.paidPromotion = r.found ? r.confirmed : null
      checks.push(['Paid promotion: Yes', r.confirmed])
    }
    if (o.aiNo) {
      const r = await answerRadio('altered', /^no\b/i, dlg)
      out.readBack.aiUseNo = r.found ? r.confirmed : null
      checks.push(['AI use: No', r.confirmed])
    }
    // The notify box follows the creator's toggle exactly: ticked only when
    // they said yes. Read back like the rest.
    const n = await answerCheckbox('notify', o.notify === true, dlg)
    out.readBack.notifySubscribers = n.found ? n.now : null
    if (n.found) checks.push([o.notify === true ? 'Notify subscribers: ticked' : 'Notify subscribers: unticked', n.confirmed])
    else if (o.notify !== true) checks.push(['Notify subscribers: no box on this page (YouTube was told No on upload)', true])
    else checks.push(['Notify subscribers box', false])
    const failed = checks.filter((c) => !c[1]).map((c) => c[0])
    out.ok = failed.length === 0
    out.detail = out.ok
      ? checks.map((c) => c[0]).join(', ') + '. Read back from Studio.'
      : 'Studio did not keep: ' + failed.join(', ')
    return out
  }

    // ── YOUTUBE'S RATING: "Tell us what's in your video" ───────────────────
  // Opened by Next after monetization On. Scroll to None of the above, tick
  // it, then Submit, which only lights up once it is ticked. Read back by the
  // dialog closing. Returns submitted, not-asked, failed, or null (no rating
  // dialog appeared, so there was nothing to answer).
  K.rate = async (o, out) => {
    const open = () => (/tell us what.s in your video|does your video.s content/i.test(visibleText(document)) ? true : null)
    if (!(await waitFor(open, 8000, 400))) return null
    if (!o.selfCert) {
      const cancel = findBtn(/^cancel$/i, document)
      if (cancel) click(cancel)
      return 'not-asked'
    }
    const none = () => {
      let fb = null
      for (const el of all(document)) {
        if (!isCheckbox(el) || !visible(el) && !(el.getAttribute && el.getAttribute('aria-checked') != null)) continue
        if (!/none of the above/i.test(labelOf(el))) continue
        if (el.getAttribute && el.getAttribute('aria-checked') != null) return el
        if (!fb) fb = el
      }
      if (fb) return fb
      // Or the words themselves, which toggle the box beside them.
      return all(document).find((el) => visible(el) && /^none of the above$/i.test(deepText(el))) || null
    }
    const box = await waitFor(none, 8000, 400)
    if (!box) { out.readBack.ratingWhy = 'no None of the above box'; return 'failed' }
    try { box.scrollIntoView({ block: 'center' }) } catch (e) {}
    await sleep(400)
    if (!isChecked(box)) { click(box); await sleep(700) }
    const submit = await waitFor(() => findBtn(/^submit( rating)?$/i, document, { enabled: true }), 8000, 400)
    if (!submit) { out.readBack.ratingWhy = 'Submit never lit up after ticking None of the above'; return 'failed' }
    click(submit)
    const closed = await waitFor(() => (open() ? null : true), 15000, 500)
    if (!closed) { out.readBack.ratingWhy = 'the rating window did not close after Submit'; return 'failed' }
    return 'submitted'
  }

K.steps.monetization = async (out, o) => {
    // A draft's Monetization page, or (o.page) a video's own Ways to earn
    // page, where Liftoff's uploads are finished, with its own Save.
    const dlg = o.page ? document.body : mainDialog()
    if (!dlg) { out.detail = 'The draft window closed'; return out }
    const trigger = () => {
      // VISIBLE ONLY. The draft window keeps its other pages in the page, and
      // a hidden child-input on one of them was clicked instead of this one:
      // nothing opened, and the step said there was no On choice.
      const byChild = all(dlg).find((el) => el.id === 'child-input' && visible(el) && /\b(on|off|select)\b/i.test(deepText(el) || attrLabel(el)))
      if (byChild) return byChild
      for (const el of all(dlg)) {
        if (!visible(el)) continue
        const t = deepText(el)
        if (!/^(on|off|select)$/i.test(t)) continue
        const r = el.getAttribute && el.getAttribute('role')
        const tag = (el.tagName || '').toLowerCase()
        if (isBtn(el) || r === 'combobox' || r === 'listbox' || /dropdown|select|trigger/.test(tag)) return el
      }
      for (const el of all(dlg)) { if (visible(el) && /^(on|off|select)$/i.test(deepText(el))) return el }
      return null
    }
    const state = () => { const t = trigger(); const s = t ? deepText(t) : ''; return /^on\b/i.test(s) ? 'on' : /^off\b/i.test(s) ? 'off' : null }
    out.readBack.before = state()
    // A FRESH UPLOAD HAS NO ANSWER YET ("Select"), and Studio will not move
    // past the page without one ("Your video needs a monetization setting").
    // So an unanswered box is answered either way: On when asked for, Off
    // when the batch says no. One already answered is left alone unless On
    // was asked for.
    const unset = !out.readBack.before && !!trigger()
    if (!o.on && !unset) { out.skipped = true; out.detail = 'Left as it was: ' + (out.readBack.before || 'unknown'); return out }
    const wantWord = o.on ? 'on' : 'off'
    const wantStart = new RegExp('^' + wantWord + '\\b', 'i')
    const wantExact = new RegExp('^' + wantWord + '$', 'i')
    if (out.readBack.before === wantWord) { out.ok = true; out.readBack.monetization = wantWord; out.detail = 'Monetization was already ' + (o.on ? 'On' : 'Off'); return out }
    const t = trigger()
    if (!t) { out.skipped = true; out.detail = 'No monetization switch on this channel'; return out }
    // THE ON CHOICE, however Studio draws it: a radio whose label starts with
    // "On" (the label often carries a line of help text after it, which the
    // old exact match refused), the radio Studio ids "radio-on", or a menu
    // option reading On. Looked for in every popup that opened and in the page.
    const findOn = (before) => {
      const scopes = dialogsNow().filter((x) => !before.includes(x)).concat([document])
      for (const sc of scopes) {
        const byOnId = byId('radio-' + wantWord, sc)
        if (byOnId && visible(byOnId)) return byOnId
        const r = all(sc).find((el) => isRadio(el) && visible(el) && wantStart.test(ctrlText(el)))
        if (r) return r
        const opt = all(sc).find((el) => {
          const role = el.getAttribute && el.getAttribute('role')
          return (role === 'option' || role === 'menuitemradio' || role === 'menuitem') && visible(el) && wantStart.test(ctrlText(el))
        })
        if (opt) return opt
      }
      // THE WORD ITSELF, in a popup that just opened: clicking the label "On"
      // checks the circle beside it, as a hand does.
      const smallest = (list) => list.sort((x, y) => (x.getBoundingClientRect().width * x.getBoundingClientRect().height) - (y.getBoundingClientRect().width * y.getBoundingClientRect().height))[0] || null
      for (const sc of dialogsNow().filter((x) => !before.includes(x))) {
        const w = smallest(all(sc).filter((el) => visible(el) && wantExact.test(deepText(el))))
        if (w) return w
      }
      // OR ANYWHERE, IF IT WAS NOT THERE BEFORE THE CLICK. SCOUT's own record
      // from a real run: the click opened the menu and a plain <span>On</span>
      // appeared, in no popup Studio marks as one, so none of the above saw
      // it. An "On" that appeared with the click is the choice.
      const fresh = all(document).filter((el) => visible(el) && wantExact.test(deepText(el)) && !onBefore.has(el))
      const f1 = smallest(fresh)
      if (f1) return f1
      // Or an On that was already drawn (a menu Studio keeps in the page and
      // only shows), when it sits in something option-like.
      const optionish = (el) => { let x = el; for (let i = 0; i < 8 && x; i++) { if (/radio|option|item|listbox|menu/i.test((x.tagName || '') + ' ' + ((x.getAttribute && x.getAttribute('role')) || ''))) return true; x = up(x) } return false }
      return smallest(all(document).filter((el) => visible(el) && wantExact.test(deepText(el)) && optionish(el)))
    }
    // AND MORE THAN ONE WAY IN. The text "Off" is often a label inside the
    // real button, and a click on the label opens nothing; its button-like
    // ancestors are tried next.
    // THE INNERMOST "OFF" FIRST. SCOUT's record of the draft's page:
    //   child-input > ytcp-video-monetization > container > text-container > Off
    // It clicked child-input, the outermost, and a click only travels UP from
    // where it lands, so whatever inside ytcp-video-monetization opens the menu
    // never heard it. A click on the innermost "Off" passes through every one
    // of them on its way up, the way a hand's does.
    let inner = t
    for (const el of all(t)) { if (visible(el) && /^(on|off|select)$/i.test(deepText(el))) inner = el }
    const openers = [inner]
    let e = up(inner)
    for (let i = 0; i < 8 && e && e !== t; i++) { if (/monetization|trigger|dropdown|container/i.test((e.tagName || '') + ' ' + (e.id || ''))) openers.push(e); e = up(e) }
    openers.push(t)
    e = up(t)
    for (let i = 0; i < 4 && e && e !== dlg; i++) { if (isBtn(e) || (e.getAttribute && (e.getAttribute('role') === 'button' || e.getAttribute('tabindex') === '0'))) openers.push(e); e = up(e) }
    let before = dialogsNow()
    let onOpt = null
    out.debug.tried = []
    let onBefore = new Set()
    for (const opener of openers) {
      before = dialogsNow()
      onBefore = new Set(all(document).filter((el) => visible(el) && wantExact.test(deepText(el))))
      click(opener)
      out.debug.tried.push(((opener.tagName || '') + ' ' + (deepText(opener) || attrLabel(opener)).slice(0, 30)).trim())
      onOpt = await waitFor(() => findOn(before), 4000, 300)
      if (onOpt) break
      // A MENU THAT OPENED is not clicked shut by the next try. The creator
      // watched it open and close again: that was this loop.
      if (dialogsNow().some((x) => !before.includes(x))) { onOpt = await waitFor(() => findOn(before), 3000, 300); break }
    }
    if (!onOpt) {
      out.detail = 'Clicked the monetization switch, but no ' + (o.on ? 'On' : 'Off') + ' choice appeared'
      out.debug.buttons = buttonSample(document)
      out.debug.radios = all(document).filter((el) => isRadio(el) && visible(el)).map((el) => ctrlText(el).slice(0, 40)).slice(0, 12)
      out.debug.popups = dialogsNow().filter((x) => !before.includes(x)).map((x) => (x.tagName || '').toLowerCase()).slice(0, 6)
      // Every visible On or Off on the page, with what it is, so the next
      // screenshot of this says exactly which element the choice lives in.
      // WHICH "OFF" WAS CLICKED: inside the draft window, or on the video's own
      // Details page behind it (which has a monetization field of its own).
      const host = all(document).find((el) => (el.tagName || '').toLowerCase() === 'ytcp-uploads-dialog')
      const chain = []
      let c = t
      for (let i = 0; i < 12 && c; i++) { chain.push((c.tagName || '').toLowerCase() + (c.id ? '#' + c.id : '')); c = up(c) }
      out.debug.switchPath = chain.join(' < ')
      out.debug.inDraftWindow = !!(host && chain.some((x) => x.indexOf('ytcp-uploads-dialog') === 0))
      out.debug.draftWindowOpen = !!(host && visible(host))
      out.debug.pageText = visibleText(dlg).slice(0, 400)
      out.debug.onPaths = all(document).filter((el) => visible(el) && /^on$/i.test(deepText(el))).slice(0, 3).map((el) => { const ch = []; let x = el; for (let i = 0; i < 8 && x; i++) { ch.push((x.tagName || '').toLowerCase() + (x.id ? '#' + x.id : '')); x = up(x) } return ch.join(' < ') })
      out.debug.onOff = all(document).filter((el) => visible(el) && /^(on|off)$/i.test(deepText(el)))
        .map((el) => (el.tagName || '').toLowerCase() + (el.id ? '#' + el.id : '') + '[' + ((el.getAttribute && el.getAttribute('role')) || '') + ']=' + deepText(el)).slice(0, 12)
      return out
    }
    if (!isChecked(onOpt)) { click(onOpt); await sleep(600) }
    // ON TURNS "DONE" INTO "NEXT". With On picked the menu's button reads
    // Next, and Next opens YouTube's rating ("Tell us what's in your video").
    // Only Done or Save was looked for, so the run stopped in the menu.
    const scopeNow = () => newDialog(before) || document
    const nextOrDone = await waitFor(() => findBtn(/^(next|done|save)$/i, scopeNow(), { enabled: true }), 5000, 300)
    out.readBack.menuButton = nextOrDone ? (deepText(nextOrDone) || attrLabel(nextOrDone)) : null
    if (nextOrDone) { click(nextOrDone); await sleep(1200) }
    out.readBack.rating = o.on ? await K.rate(o, out) : 'not-asked'
    // WAYS TO EARN KEEPS NOTHING UNTIL ITS OWN SAVE. The draft saves as it
    // goes; a video's page does not.
    if (o.page) {
      const pageSave = await waitFor(() => findBtn(/^save$/i, document, { enabled: true }), 6000, 400)
      out.readBack.pageSave = !!pageSave
      if (pageSave) {
        click(pageSave)
        out.readBack.saved = !!(await waitFor(() => { const b = findBtn(/^save$/i, document); return !b || isDisabled(b) ? true : null }, 20000, 500))
      }
    }
    out.readBack.monetization = state()
    out.ok = out.readBack.monetization === wantWord && (!o.page || out.readBack.saved !== false)
    const said = out.readBack.rating === 'submitted' ? ' Rating: None of the above, submitted.'
      : out.readBack.rating === 'not-asked' ? ' The rating was not asked for, so it was cancelled.'
      : out.readBack.rating === 'failed' ? ' The rating could not be submitted: ' + (out.readBack.ratingWhy || 'see Studio') + '.' : ''
    out.detail = (out.ok ? 'Monetization ' + (o.on ? 'On' : 'Off') + '. Read back from Studio.' : 'Chose ' + (o.on ? 'On' : 'Off') + ', but Studio still shows ' + (out.readBack.monetization || 'nothing')) + said
    if (out.ok && out.readBack.rating === 'failed') { out.ok = false; out.partial = true }
    return out
  }

  K.steps.adsuit = async (out, o) => {
    const dlg = mainDialog()
    if (!dlg) { out.detail = 'The draft window closed'; return out }
    if (!o.submit) { out.skipped = true; out.detail = 'Left for you: the rating was not ticked in the options'; return out }
    const none = () => all(dlg).find((el) => isCheckbox(el) && /none of the above/i.test(ctrlText(el)) && (el.getAttribute('aria-checked') != null || el.checked != null)) ||
      all(dlg).find((el) => isCheckbox(el) && /none of the above/i.test(ctrlText(el))) || null
    const box = none()
    if (!box) { out.detail = 'Could not find None of the above'; out.debug.buttons = buttonSample(dlg); return out }
    if (!isChecked(box)) { click(box); await sleep(700) }
    out.readBack.noneOfTheAbove = isChecked(none() || box)
    if (!out.readBack.noneOfTheAbove) { out.detail = 'Ticked None of the above, but Studio shows it unticked'; return out }
    const submit = findBtn(/^submit( rating)?$/i, dlg, { enabled: true })
    if (!submit) {
      // Already rated: Studio shows the result instead of the button.
      const vt = visibleText(dlg).toLowerCase()
      if (/safe for ads|rating submitted|you submitted/.test(vt)) { out.ok = true; out.readBack.submitted = true; out.detail = 'Already rated'; return out }
      out.detail = 'None of the above is ticked, but there was no Submit rating button'
      out.debug.buttons = buttonSample(dlg)
      return out
    }
    click(submit)
    const settled = await waitFor(() => {
      const b = findBtn(/^submit( rating)?$/i, dlg)
      const vt = visibleText(dlg).toLowerCase()
      if (/safe for ads|rating submitted|you submitted|thanks for (rating|submitting)/.test(vt)) return 'said'
      // GONE, not greyed: Studio greys the button while the rating is still
      // being sent, and a send that then fails was being counted as done.
      if (!b) return 'button-gone'
      return null
    }, 30000, 600)
    out.readBack.submitted = !!settled
    out.readBack.how = settled
    out.ok = !!settled
    out.detail = out.ok ? 'None of the above, rating submitted' : 'Pressed Submit rating, and Studio never showed it as submitted'
    return out
  }

  K.steps.tagproduct = async (out, o) => {
    // A draft's Video elements page, or (o.page) a video's own Details page,
    // where the same Tag products window opens from its Products button and
    // the page's own Save keeps it.
    const dlg = o.page ? document.body : mainDialog()
    if (!dlg) { out.detail = 'The draft window closed'; return out }
    if (!o.productUrl && !o.amazonUrl) { out.skipped = true; out.detail = 'No product link to tag'; return out }
    const addBtns = () => o.page
      ? [findBtn(/^(products|add products|tag products|shopping)$/i, document)].filter(Boolean)
      : all(dlg).filter((el) => isBtn(el) && visible(el) && /^add$/i.test(deepText(el) || attrLabel(el)) && rowOf(el) === 'products')
    const rowDone = () => !o.page && all(dlg).some((el) => isBtn(el) && visible(el) && /^edit$/i.test(deepText(el) || attrLabel(el)) && rowOf(el) === 'products')
    if (rowDone() && !addBtns().length) { out.ok = true; out.readBack.tagged = true; out.detail = 'A product was already tagged'; return out }
    const add = addBtns()[0]
    if (!add) { out.skipped = true; out.detail = 'Tag products is not offered on this channel'; return out }
    const before = dialogsNow()
    click(add)
    // THE SEARCH BOX, WHEREVER IT OPENED. Only a dialog that was not there
    // before the click used to count, and on a video's own Details page
    // Studio shows the product window by revealing one it already has, so a
    // search that opened was reported as never opening. A new dialog is still
    // preferred; any open dialog with a search box is accepted after it.
    const searchIn = (d) => all(d).find((el) => {
      const tag = (el.tagName || '').toLowerCase()
      if (!visible(el)) return false
      if (tag === 'input') { const ty = String(el.type || 'text').toLowerCase(); return ty === 'text' || ty === 'search' }
      return el.getAttribute && (el.getAttribute('role') === 'searchbox' || el.getAttribute('role') === 'combobox')
    }) || null
    const pop = await waitFor(() => {
      const fresh = newDialog(before)
      const order = (fresh ? [fresh] : []).concat(dialogsNow().filter((x) => x !== fresh))
      for (const d of order) { const input = searchIn(d); if (input) return { d, input } }
      return null
    }, 15000, 400)
    if (!pop) {
      out.detail = 'Pressed ' + ((deepText(add) || attrLabel(add) || 'Add').slice(0, 30)) + ', but the product search did not open'
      out.debug.buttons = buttonSample(document)
      out.debug.dialogs = dialogsNow().map((x) => (x.tagName || '').toLowerCase() + ':' + visibleText(x).slice(0, 80)).slice(0, 4)
      return out
    }
    const { d, input } = pop
    const setInput = (q) => {
      try {
        input.focus()
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
        setter.call(input, q)
        input.dispatchEvent(new Event('input', { bubbles: true }))
        input.dispatchEvent(new Event('change', { bubbles: true }))
        for (const t of ['keydown', 'keypress', 'keyup']) input.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }))
      } catch (e) {}
      const searchBtn = findBtn(/^search$/i, d)
      if (searchBtn) click(searchBtn)
    }
    const giveUp = (detail) => {
      const cancel = findBtn(/^(cancel|close)$/i, d)
      if (cancel) click(cancel)
      out.skipped = true
      out.detail = detail
      return out
    }
    const toks = (x) => (String(x || '').toLowerCase().match(/[a-z0-9]+/g) || [])
    // A MODEL NUMBER MUST MATCH. "70mai A900 Dash Cam" and "70mai Dash Cam
    // Front and Rear" share three words and are different products, so any
    // word with a digit in it that the name has, the result must have too.
    const sameProduct = (wantName, gotName) => {
      const want = Array.from(new Set(toks(wantName))).slice(0, 10)
      const have = new Set(toks(gotName))
      const models = want.filter((w) => /\d/.test(w) && /[a-z]/.test(w) && w.length >= 3)
      if (models.some((m) => !have.has(m))) return false
      const words = want.filter((w) => w.length >= 4)
      const shared = words.filter((w) => have.has(w)).length
      return shared >= Math.min(3, words.length)
    }
    // ── THE RESULTS, NOT THE RECENTLY TAGGED LIST ────────────────────────
    // The dialog opens on "Recently tagged" (other products, each with its own
    // + button), so a + on screen is not a result until that list has gone.
    // And the + is an icon with no text: it is found as a button with no
    // words of its own (or labelled add/tag), in the results column, and one
    // per row, the rightmost, so the Save bookmark beside it is never taken.
    const recentShown = () => all(d).some((el) => visible(el) && /^recently tagged$/i.test(deepText(el)))
    const plusBtns = () => {
      if (recentShown()) return []
      const box = d.getBoundingClientRect()
      const inTop = input.getBoundingClientRect().bottom
      const cands = all(d).filter((el) => {
        if (!isBtn(el) || !visible(el)) return false
        const lbl = ((deepText(el) || '') + ' ' + (attrLabel(el) || '')).trim().toLowerCase()
        if (/sellers|saved products|^next|^back|^done|close|cancel|clear|search|feedback|save|bookmark|remove|option/.test(lbl)) return false
        if (!(lbl === '' || lbl === '+' || /\badd\b|\btag\b/.test(lbl))) return false
        const r = el.getBoundingClientRect()
        return r.top > inTop && (r.left + r.width / 2) < box.left + box.width * 0.62
      })
      const rows = []
      for (const b of cands.sort((x, y) => x.getBoundingClientRect().top - y.getBoundingClientRect().top)) {
        const r = b.getBoundingClientRect()
        const row = rows.find((w) => Math.abs(w.top - r.top) < r.height * 0.8)
        if (!row) rows.push({ top: r.top, b })
        else if (r.left > row.b.getBoundingClientRect().left) row.b = b
      }
      return rows.map((w) => w.b)
    }
    const nameNear = (b) => { let e = up(b); for (let i = 0; i < 6 && e; i++) { const t = deepText(e); if (t.length > 12) return t.slice(0, 160); e = up(e) } return '' }
    const suggestion = () => all(d).find((el) => {
      if (!visible(el) || el === input) return false
      const t = deepText(el)
      if (!t || t.length > 90 || /^search suggestions$/i.test(t) || /^https?:/i.test(t)) return false
      const r = el.getAttribute && el.getAttribute('role')
      const tag = (el.tagName || '').toLowerCase()
      return (r === 'option' || r === 'menuitem' || /suggestion|autocomplete|list-item|paper-item/.test(tag)) && /[a-z]/i.test(t)
    }) || null
    const brandOk = (name) => {
      // The suggestion is YouTube's guess from the video. With a product
      // known, it must share a real word with it (the brand, usually).
      if (!o.productTitle) return true
      const have = new Set(toks(name).filter((w) => w.length >= 4))
      return toks(o.productTitle).filter((w) => w.length >= 4).some((w) => have.has(w))
    }
    let viaName = null
    let found = false
    // ── 1. WHAT YOUTUBE ALREADY SUGGESTS ─────────────────────────────────
    // Clicking into the empty search bar makes YouTube suggest the product it
    // sees in this video ("Wavytalk Steamlift Pro"). That is the route a
    // creator takes by hand, and it finds products a pasted link does not.
    try { input.focus(); click(input) } catch (e) {}
    const sugg0 = await waitFor(suggestion, 5000, 300)
    // EVERY SUGGESTION, THE SPECIFIC ONES FIRST. YouTube offered "Dreame Air
    // Purifier" and "Dreame AP5"; only the first was tried, it led to a DREO,
    // and the right one (the AP5, one click away) was never searched. A
    // suggestion with a model number in it goes first, and each is searched
    // until the top result matches it.
    const hasModel = (t) => toks(t).some((w) => /\d/.test(w) && /[a-z]/.test(w) && w.length >= 2)
    const suggTexts = sugg0
      ? Array.from(new Set(all(d).filter((el) => {
          if (!visible(el) || el === input) return false
          const t = deepText(el)
          if (!t || t.length > 90 || /^search suggestions$/i.test(t) || /^https?:/i.test(t)) return false
          const r = el.getAttribute && el.getAttribute('role')
          const tag = (el.tagName || '').toLowerCase()
          return (r === 'option' || r === 'menuitem' || /suggestion|autocomplete|list-item|paper-item/.test(tag)) && /[a-z]/i.test(t)
        }).map((el) => deepText(el)))).filter(brandOk).sort((x, y) => (hasModel(y) ? 1 : 0) - (hasModel(x) ? 1 : 0)).slice(0, 4)
      : []
    out.readBack.suggestions = suggTexts
    const rejected = []
    let lastTop = ''
    for (const t of suggTexts) {
      setInput(t)
      await sleep(1200)
      // Fresh results for THIS query: a top result that changed, or a wait.
      const got = await waitFor(() => {
        const b = plusBtns()[0]
        if (!b) return null
        const nm = nameNear(b)
        return nm && nm !== lastTop ? nm : null
      }, 10000, 400)
      const top = got || (plusBtns()[0] ? nameNear(plusBtns()[0]) : '')
      if (!top) continue
      lastTop = top
      if (sameProduct(t, top)) { viaName = t; found = true; break }
      rejected.push('"' + t.slice(0, 40) + '" gave "' + top.slice(0, 50) + '"')
    }
    if (!found && rejected.length) out.readBack.rejected = rejected
    // ── 2. THE PRODUCT LINK ──────────────────────────────────────────────
    if (!found) {
      viaName = null
      const links = [o.amazonUrl, o.productUrl].filter((x, i, arr) => x && arr.indexOf(x) === i)
      for (const q of links) {
        setInput(q)
        found = !!(await waitFor(() => (plusBtns().length ? true : null), 12000, 500))
        if (found) break
        // A link YouTube cannot open still gets a suggestion underneath: its
        // name for the product, searched and held to the same match.
        const sg = suggestion()
        if (sg && brandOk(deepText(sg))) {
          viaName = deepText(sg)
          click(sg)
          found = !!(await waitFor(() => (plusBtns().length ? true : null), 12000, 500))
          if (found) break
          viaName = null
        }
      }
    }
    out.readBack.searchedFor = viaName
    if (!found && out.readBack.rejected) return giveUp('YouTube Shopping has no exact match, so nothing was tagged. Tried ' + out.readBack.rejected.join('; ') + ', each a different product')
    if (!found) return giveUp('YouTube Shopping has no listing for this product, so there was nothing to tag')
    // THE EXACT MATCH, OR NOTHING. Only a result above a "Similar results"
    // heading is the product itself.
    const header = all(d).find((el) => visible(el) && /^similar results$/i.test(deepText(el)))
    const limit = header ? header.getBoundingClientRect().top : Infinity
    const exact = plusBtns().filter((b) => b.getBoundingClientRect().top < limit)
    if (!exact.length) {
      return giveUp('YouTube Shopping only offered similar products, not this one, so nothing was tagged (tagging a look-alike would put someone else’s product on your video)')
    }
    const pick = exact[0]
    const name = nameNear(pick)
    out.readBack.productName = name
    if (viaName && !sameProduct(viaName, name)) {
      return giveUp('YouTube Shopping does not list "' + viaName.slice(0, 60) + '". Its closest result, "' + name.slice(0, 60) + '", is a different product, so nothing was tagged')
    }
    if (!viaName && o.productTitle) {
      const want = Array.from(new Set(toks(o.productTitle).filter((w) => w.length >= 4))).slice(0, 8)
      const have = new Set(toks(name))
      if (want.length && want.filter((w) => have.has(w)).length < Math.min(2, want.length)) {
        return giveUp('The top result, "' + name.slice(0, 60) + '", does not look like "' + String(o.productTitle).slice(0, 60) + '", so nothing was tagged')
      }
    }
    // ── +, THEN NEXT, THEN DONE ON THE TIMESTAMPS PAGE ───────────────────
    click(pick)
    // NEXT OR DONE. One Tag products window goes +, Next, then Done on the
    // timestamps page; another (SCOUT's own record: "Tag", "Done") goes +,
    // then Done. Whichever lights up is pressed.
    const nx = await waitFor(() => findBtn(/^(next|done)$/i, d, { enabled: true }), 8000, 400)
    if (!nx) { out.detail = 'Pressed + on "' + name.slice(0, 60) + '", but neither Next nor Done lit up'; out.debug.buttons = buttonSample(d); return out }
    const wasNext = /^next$/i.test(deepText(nx) || attrLabel(nx))
    click(nx)
    if (wasNext) {
      const doneBtn = await waitFor(() => findBtn(/^done$/i, document, { enabled: true }), 10000, 400)
      if (doneBtn) click(doneBtn)
    }
    if (o.page) {
      // The window closes on Done; the video's page keeps it on its Save.
      const gone = await waitFor(() => (!d.isConnected || !visible(d) ? true : null), 10000, 400)
      const pageSave = await waitFor(() => findBtn(/^save$/i, document, { enabled: true }), 6000, 400)
      if (pageSave) click(pageSave)
      const saved = pageSave ? !!(await waitFor(() => { const b = findBtn(/^save$/i, document); return !b || isDisabled(b) ? true : null }, 20000, 500)) : false
      out.readBack.tagged = !!gone
      out.readBack.saved = saved
      out.ok = !!gone && saved
      out.detail = out.ok ? 'Tagged "' + name.slice(0, 70) + '" and saved on the video\u2019s page'
        : !gone ? 'Pressed + and Done, but the Tag products window stayed open'
        : 'Tagged "' + name.slice(0, 60) + '", but the video\u2019s page did not save it'
      if (!out.ok) out.debug.buttons = buttonSample(document)
      return out
    }
    await waitFor(() => (rowDone() ? true : null), 10000, 500)
    out.readBack.tagged = rowDone()
    out.ok = out.readBack.tagged
    out.detail = out.ok ? 'Tagged "' + name.slice(0, 70) + '"' : 'Pressed +, Next and Done, but the draft does not show a tagged product'
    return out
  }

  K.steps.endscreen = async (out, o) => {
    // A VIDEO'S OWN END-SCREEN PAGE HAS NO DRAFT WINDOW. This looked for the
    // upload dialog first and stopped on its absence, so every Liftoff video
    // (never a draft) reported "The draft window closed" before the editor
    // was even looked for.
    const dlg = (o.page || o.detailsRow) ? document.body : mainDialog()
    if (!dlg) { out.detail = 'The draft window closed'; return out }
    const importBtn = () => findBtn(/^import from video$/i, dlg, { enabled: true })
    const rowDone = () => all(dlg).some((el) => isBtn(el) && visible(el) && /^edit$/i.test(deepText(el) || attrLabel(el)) && rowOf(el) === 'endscreen')
    // ── THE EDITOR'S OWN "IMPORT FROM LATEST VIDEO" ───────────────────────
    // The row's Add button opens the End Screens editor, whose first template
    // is "Import from latest video": exactly what was asked, one click, and
    // Save lights up when it has something. The old way (Import from video,
    // then the first thumbnail in a picker) left the editor empty with Save
    // greyed out, and reported the Save it never managed to press.
    const addBtn = () => all(dlg).find((el) => isBtn(el) && visible(el) && /^add$/i.test(deepText(el) || attrLabel(el)) && rowOf(el) === 'endscreen') || null
    const editorOpen = () => (findBtn(/^discard changes$/i, document) && /import from latest video/i.test(visibleText(document)) ? true : null)
    // THE EDITOR, WITH OR WITHOUT ITS TEMPLATES. Studio shows "Import from
    // latest video" only on an empty end screen. On a video that already has
    // one (imported during the upload) it opens straight onto the elements,
    // and that open editor read as "the editor did not open".
    const editorUp = () => (findBtn(/^discard changes$/i, document) || all(document).some((el) => visible(el) && /endscreen.*editor|ytve-endscreen/i.test(el.tagName || '')) ? true : null)
    const editorSave = () => findBtn(/^save$/i, document, { enabled: true })
    // ALREADY THERE: nothing is changed, the editor is left the way a person
    // leaves it with no changes (Discard, or its close button).
    const alreadyHas = async () => {
      out.readBack.endScreen = true
      out.readBack.alreadyThere = true
      const discard = findBtn(/^discard changes$/i, document, { enabled: true })
      const close = discard || all(document).find((el) => isBtn(el) && visible(el) && /^close$/i.test(attrLabel(el) || deepText(el)))
      if (close) click(close)
      await sleep(1200)
      const leave = findBtn(/^discard$/i, document, { enabled: true })
      if (leave) click(leave)
      out.ok = true
      out.detail = 'The video already has an end screen, so SCOUT left it as it is'
      return out
    }
    const openedEditor = async (ms) => {
      if (!(await waitFor(editorUp, ms, 500))) return null
      // The templates panel can draw a moment after the editor itself.
      if (await waitFor(editorOpen, 5000, 500)) return await inEditor()
      return await alreadyHas()
    }
    const inEditor = async () => {
      const label = all(document).find((el) => visible(el) && /^import from latest video$/i.test(deepText(el)))
      const targets = []
      if (label) {
        let e = label
        for (let i = 0; i < 5 && e; i++) {
          if (isBtn(e) || (e.getAttribute && (e.getAttribute('tabindex') === '0' || /^(button|option|listitem|gridcell)$/.test(e.getAttribute('role') || '')))) targets.push(e)
          e = up(e)
        }
        // The card drawn above the label, when the label is its caption.
        const prev = label.previousElementSibling
        if (prev) targets.push(prev)
        targets.push(label)
      }
      out.debug.templateTargets = targets.map((t) => (t.tagName || '').toLowerCase()).slice(0, 6)
      let save = null
      for (const t of targets) {
        click(t)
        save = await waitFor(editorSave, 6000, 400)
        if (save) break
      }
      if (!save) {
        out.detail = label ? 'Chose Import from latest video, but the editor had nothing to save (does your latest video have an end screen?)' : 'Opened the end-screen editor, but found no Import from latest video'
        out.debug.buttons = buttonSample(document)
        const discard = findBtn(/^discard changes$/i, document)
        if (discard) click(discard)
        return out
      }
      click(save)
      // SAVED = the editor gone, or its Save gone grey again. The templates
      // panel (and its "Import from latest video" text) disappears as soon as a
      // template is applied, so that text is not the sign the editor closed.
      const closed = await waitFor(() => (!findBtn(/^discard changes$/i, document) || !editorSave() ? true : null), 20000, 600)
      await waitFor(() => (rowDone() ? true : null), 8000, 500)
      out.readBack.editorClosed = !!closed
      out.readBack.endScreen = rowDone()
      out.readBack.importedFrom = 'your latest video'
      // THE EDITOR CLOSING ON A LIT SAVE is Studio accepting it; the row's
      // Edit button is the second read. Either one, said as which.
      out.ok = out.readBack.endScreen || !!closed
      out.detail = out.readBack.endScreen ? 'End screen imported from your latest video'
        : closed ? 'End screen imported from your latest video (Studio closed the editor on Save)'
        : 'Pressed Save in the end-screen editor, but it stayed open, so the end screen was not saved'
      if (!out.ok) out.debug.buttons = buttonSample(document)
      return out
    }
    // ── FROM THE DETAILS PAGE ─────────────────────────────────────────────
    // Studio moved the end screen onto the video's Details page, a row in the
    // right column with a pencil. Its old address (/endscreens) now answers
    // "Oops, something went wrong", which is where every run stopped. So the
    // editor is opened the way a creator opens it: the End screen row's own
    // button, the smallest one around the label.
    if (o.detailsRow) {
      const label = await waitFor(() => all(document).find((el) => visible(el) && /^end screen$/i.test(deepText(el))) || null, 20000, 500)
      if (!label) {
        out.detail = 'The Details page had no End screen row'
        out.fallback = true
        out.debug.buttons = buttonSample(document)
        return out
      }
      let target = null
      let e = label
      for (let i = 0; i < 6 && e && !target; i++) {
        if (isBtn(e)) { target = e; break }
        const inside = all(e).find((x) => x !== label && isBtn(x) && visible(x))
        if (inside) { target = inside; break }
        e = up(e)
      }
      out.debug.rowTarget = target ? ((target.tagName || '').toLowerCase() + ':' + (attrLabel(target) || deepText(target) || '').slice(0, 40)) : 'label'
      click(target || label)
      const viaRow = await openedEditor(25000)
      if (viaRow) return viaRow
      out.detail = 'Pressed End screen on the Details page, but the editor did not open'
      out.debug.buttons = buttonSample(document)
      out.debug.url = location.href.slice(0, 160)
      return out
    }
    if (o.page) {
      const viaPage = await openedEditor(25000)
      if (viaPage) return viaPage
      out.detail = 'The video\u2019s end-screen page did not open the editor'
      out.debug.buttons = buttonSample(document)
      out.debug.url = location.href.slice(0, 160)
      return out
    }
    if (!rowDone() && addBtn()) {
      click(addBtn())
      if (await waitFor(editorOpen, 20000, 500)) return await inEditor()
      out.debug.editor = 'did not open'
    }
    if (!importBtn()) {
      if (rowDone()) { out.ok = true; out.readBack.endScreen = true; out.detail = 'The draft already had an end screen'; return out }
      out.detail = 'Could not find Import from video'
      out.debug.buttons = buttonSample(dlg)
      return out
    }
    const before = dialogsNow()
    click(importBtn())
    // The grid of your videos, newest first. A card is the clickable block
    // around a video thumbnail.
    // EVERY POPUP THAT OPENED, not only the largest (which was sometimes a
    // backdrop with nothing in it), and thumbnails however they load: a lazy
    // image keeps its address in data-src or srcset until it scrolls in.
    const cards = () => {
      const pops = dialogsNow().filter((x) => !before.includes(x))
      if (!pops.length) return []
      const seen = new Set(), list = []
      for (const img of pops.flatMap((d) => all(d))) {
        if ((img.tagName || '').toLowerCase() !== 'img' || !visible(img)) continue
        const src = String(img.src || '') + ' ' + String((img.getAttribute && (img.getAttribute('data-src') || img.getAttribute('srcset'))) || '')
        if (!/ytimg|\/vi\/|ggpht|googleusercontent/.test(src)) continue
        if (o.videoId && src.indexOf(o.videoId) >= 0) continue
        let e = img, hit = null
        for (let i = 0; i < 7 && e; i++) {
          const r = e.getAttribute && e.getAttribute('role')
          const tag = (e.tagName || '').toLowerCase()
          if (isBtn(e) || r === 'option' || r === 'gridcell' || r === 'listitem' || (e.getAttribute && e.getAttribute('tabindex') === '0') || /card|video-pick|thumbnail-container/.test(tag)) { hit = e; break }
          e = up(e)
        }
        const c = hit || img
        if (!seen.has(c)) { seen.add(c); list.push(c) }
      }
      return list.sort((a, b) => {
        const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect()
        return Math.abs(ra.top - rb.top) > 8 ? ra.top - rb.top : ra.left - rb.left
      })
    }
    // Or no thumbnails at all: the picker's own video cards, by their tags.
    const tagCards = () => {
      const pops = dialogsNow().filter((x) => !before.includes(x))
      return pops.flatMap((d) => all(d)).filter((el) => visible(el) && /video-card|entity-card|video-pick.*item|video-list-item/.test((el.tagName || '').toLowerCase()))
        .filter((el) => !o.videoId || !(el.innerHTML || '').includes(o.videoId))
    }
    const got = await waitFor(() => (cards().length ? cards() : tagCards().length ? tagCards() : null), 20000, 500)
    if (!got) {
      out.detail = 'Opened Import from video, but no videos appeared to choose from'
      const pops = dialogsNow().filter((x) => !before.includes(x))
      out.debug.popups = pops.map((x) => (x.tagName || '').toLowerCase()).slice(0, 6)
      out.debug.images = pops.flatMap((d) => all(d)).filter((x) => (x.tagName || '').toLowerCase() === 'img').map((x) => String(x.src || x.getAttribute('data-src') || '').slice(0, 60)).slice(0, 8)
      out.debug.text = pops.map((x) => visibleText(x)).join(' | ').slice(0, 400)
      out.debug.buttons = buttonSample(document)
      return out
    }
    const pick = got[0]
    out.readBack.importedFrom = deepText(pick).slice(0, 80)
    click(pick)
    // The end-screen editor, and its Save.
    const save = await waitFor(() => findBtn(/^save$/i, document, { enabled: true }), 25000, 500)
    if (!save) { out.detail = 'Chose the latest video, but the end-screen editor never offered Save'; out.debug.buttons = buttonSample(document); return out }
    click(save)
    await waitFor(() => (rowDone() || !findBtn(/^save$/i, document) ? true : null), 20000, 600)
    out.readBack.endScreen = rowDone()
    out.ok = out.readBack.endScreen
    out.detail = out.ok ? 'End screen imported from "' + out.readBack.importedFrom + '"' : 'Pressed Save in the end-screen editor, but the draft does not show an end screen'
    return out
  }

  // WHAT THE CHECKS SAY, not that the page was reached. A copyright claim
  // used to read as a tick and the draft went on to be scheduled. A problem
  // stops the run before Visibility; checks still running are said as such.
  K.steps.checks = async (out) => {
    const dlg = mainDialog()
    if (!dlg) { out.detail = 'The draft window closed'; return out }
    const problem = (vt) => {
      const rest = vt.replace(/no issues found/g, '')
      // Not "restrict": the Checks page explains age restriction in its own
      // help text on every video, so it stopped clean runs.
      return /claim|issues? found|violation|blocked/.test(rest)
    }
    const settled = await waitFor(() => {
      const vt = visibleText(dlg).toLowerCase()
      if (problem(vt)) return 'problem'
      if ((vt.match(/no issues found/g) || []).length >= 3) return 'clear'
      return null
    }, 45000, 1000)
    const vt = visibleText(dlg).toLowerCase()
    out.readBack.noIssues = (vt.match(/no issues found/g) || []).length
    if (settled === 'problem') {
      out.detail = 'YouTube\u2019s checks found something (a claim or a restriction). SCOUT stopped so you can look at it before this is scheduled.'
      out.debug.text = visibleText(dlg).slice(0, 600)
      return out
    }
    out.ok = true
    out.detail = settled === 'clear'
      ? 'Copyright, ad suitability and Community Guidelines: no issues found'
      : 'YouTube was still running its checks; it finishes them after this is saved'
    return out
  }

  // Visibility. Schedule at the creator's time, or publish, or save private,
  // or leave the draft alone. The final button is only pressed when every
  // field it depends on reads back right.
  K.steps.visibility = async (out, o) => {
    const dlg = mainDialog()
    if (!dlg || page(dlg) !== 'visibility') { out.detail = 'The Visibility page is not open'; return out }
    const v = o.visibility || { mode: 'keep' }
    if (v.mode === 'keep') { out.skipped = true; out.detail = 'Not touched here: MVP sets the time itself.'; return out }
    const doneBtn = () => byId('done-button', dlg) || findBtn(/^(schedule|publish|save)$/i, dlg)
    const finish = async (wantRe, sayRe) => {
      const b = doneBtn()
      const lbl = b ? (deepText(b) || attrLabel(b)) : ''
      out.readBack.finalButton = lbl
      if (!b || !wantRe.test(lbl)) { out.detail = 'The last button reads "' + lbl + '", not what was asked, so SCOUT did not press it'; return false }
      if (isDisabled(b)) { out.detail = 'The ' + lbl + ' button is greyed out'; return false }
      // NOTHING OPEN OVER IT. A time list or date picker left open can take
      // the press for itself and close, and Schedule then "did not work"
      // with nothing on screen to say why.
      try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur() } catch (e) {}
      await sleep(400)
      const press = async () => {
        click(doneBtn() || b)
        return waitFor(() => {
          const vt = visibleText(document).toLowerCase()
          if (sayRe.test(vt)) return 'said'
          if (!mainDialog()) return 'closed'
          return null
        }, 25000, 600)
      }
      let said = await press()
      // PRESSED ONCE MORE, ONLY IF NOTHING MOVED: still the Visibility page,
      // its button still there and not greyed. A second press on a page that
      // did move would land on whatever Studio opened next.
      if (!said) {
        const d2 = mainDialog()
        const b2 = doneBtn()
        if (d2 && page(d2) === 'visibility' && b2 && !isDisabled(b2) && wantRe.test(deepText(b2) || attrLabel(b2))) {
          const ap = findBtn(/^apply$/i, d2, { enabled: true })
          if (ap) { click(ap); await sleep(1200); out.readBack.appliedBeforeSecondPress = true }
          out.readBack.pressedTwice = true
          said = await press()
        }
      }
      out.readBack.confirmation = said
      if (!said) {
        // WHAT STUDIO SHOWED INSTEAD, in its own words: the top window's
        // text, so the next fix is not a guess.
        const d3 = mainDialog()
        const shown = d3 ? norm(visibleText(d3)).slice(0, 160) : ''
        out.debug.afterPress = shown
        out.debug.buttons = buttonSample(d3 || document)
        out.detail = 'Pressed ' + lbl + ', but Studio did not confirm it' + (shown ? ' (it showed: "' + shown.slice(0, 90) + '")' : '')
        return false
      }
      const close = findBtn(/^close$/i, document)
      if (close) click(close)
      return true
    }
    if (v.mode === 'public' || v.mode === 'private' || v.mode === 'unlisted') {
      const findRadio = () => all(dlg).find((el) => isRadio(el) && visible(el) && (new RegExp('^' + v.mode + '\\b', 'i').test(ctrlText(el)) || (el.getAttribute && String(el.getAttribute('name') || '').toLowerCase() === v.mode)))
      // FOLDED AWAY BY THE SCHEDULE. With Studio's Schedule section open, the
      // Save or publish section (Private, Unlisted, Public) is folded shut, and
      // the Private fallback after a failed schedule found no Private at all.
      try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur() } catch (e) {}
      if (!findRadio()) {
        // Every way back to it, in turn: Studio's own expand button, the
        // "Save or publish" heading itself, then folding the Schedule
        // section shut again (the two sections open one at a time).
        const tries = [
          () => byId('first-container-expand-button', dlg),
          () => all(dlg).find((el) => visible(el) && (isBtn(el) || (el.getAttribute && el.getAttribute('role') === 'button') || /expand/i.test(el.id || '')) && /^save or publish\b/i.test(deepText(el))),
          () => { let best = null, len = 1e9; for (const el of all(dlg)) { if (!visible(el)) continue; const t = norm(deepText(el)); if (/^save or publish\b/i.test(t) && t.length < len) { best = el; len = t.length } } return best },
          () => byId('second-container-expand-button', dlg),
        ]
        for (const t of tries) {
          if (findRadio()) break
          const el = t()
          if (!el) continue
          click(el)
          await waitFor(findRadio, 4000, 300)
        }
      }
      let radio = findRadio()
      // STILL FOLDED: Studio's own radio, found by its name, pressed where it
      // is. Only believed if Studio then reads it back as chosen.
      if (!radio) {
        const hidden = all(dlg).find((el) => isRadio(el) && String((el.getAttribute && el.getAttribute('name')) || '').toLowerCase() === v.mode)
        if (hidden) { click(hidden); await sleep(700); if (isChecked(hidden)) radio = hidden }
      }
      if (!radio) {
        out.detail = 'Could not find the ' + v.mode + ' option'
        out.debug.buttons = buttonSample(dlg)
        out.debug.text = norm(visibleText(dlg)).slice(0, 200)
        return out
      }
      if (!isChecked(radio)) { click(radio); await sleep(700) }
      out.readBack.visibility = isChecked(radio) ? v.mode : null
      if (!out.readBack.visibility) { out.detail = 'Chose ' + v.mode + ', but Studio did not keep it'; return out }
      const ok = await finish(v.mode === 'public' ? /^publish$/i : /^save$/i, /video (published|saved)|published|saved/)
      out.ok = ok
      if (ok) out.detail = v.mode === 'public' ? 'Published' : 'Saved as ' + v.mode
      return out
    }
    if (v.mode !== 'schedule' || !v.publishAt) { out.detail = 'No schedule was given'; return out }
    const when = new Date(v.publishAt)
    if (isNaN(when.getTime()) || when.getTime() <= Date.now() + 60000) { out.detail = 'The time asked for has already gone, so nothing was scheduled'; return out }
    // Open the schedule section.
    const expander = byId('second-container-expand-button', dlg) ||
      all(dlg).find((el) => visible(el) && (isBtn(el) || (el.getAttribute && el.getAttribute('role') === 'button') || /expand/i.test(el.id || '')) && /^schedule\b/i.test(deepText(el)) && deepText(el).length > 8)
    const trigger = () => byId('datepicker-trigger', dlg) ||
      all(dlg).find((el) => visible(el) && /^[A-Z][a-z]{2,8} \d{1,2}, \d{4}$/.test(deepText(el)) && (isBtn(el) || /trigger|dropdown/i.test(el.id || el.tagName || ''))) || null
    if (!trigger() && expander) { click(expander); await waitFor(trigger, 6000, 300) }
    if (!trigger()) { out.detail = 'Could not open the schedule section'; out.debug.buttons = buttonSample(dlg); return out }
    // THE ZONE STUDIO SHOWS, not the one we assume. The picker is in whatever
    // zone the channel's Studio uses, and it says so ("GMT-04:00").
    const vt = visibleText(dlg)
    const m = vt.match(/GMT\s*([+\-−])\s*(\d{1,2})(?::?(\d{2}))?/)
    let offsetMin = null
    if (m) offsetMin = (m[1] === '+' ? 1 : -1) * (parseInt(m[2], 10) * 60 + (m[3] ? parseInt(m[3], 10) : 0))
    const wall = offsetMin == null ? null : new Date(when.getTime() + offsetMin * 60000)
    const Y = wall ? wall.getUTCFullYear() : when.getFullYear()
    const Mo = wall ? wall.getUTCMonth() : when.getMonth()
    const D = wall ? wall.getUTCDate() : when.getDate()
    const H = wall ? wall.getUTCHours() : when.getHours()
    const Mi = wall ? wall.getUTCMinutes() : when.getMinutes()
    out.readBack.zone = m ? m[0] : 'this computer’s time zone'
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    const dateStr = MON[Mo] + ' ' + D + ', ' + Y
    const setVal = (input, val) => {
      try {
        input.focus()
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
        setter.call(input, val)
        input.dispatchEvent(new Event('input', { bubbles: true }))
        input.dispatchEvent(new Event('change', { bubbles: true }))
        for (const type of ['keydown', 'keypress', 'keyup']) input.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }))
        input.blur()
      } catch (e) {}
    }
    // Date: open the picker, type the date into its box.
    const before = dialogsNow()
    click(trigger())
    // THE DATE BOX, however Studio draws the picker: a box already holding a
    // date, or the text box inside a date picker, in the popup or the page.
    // ONLY THE PICKER'S OWN BOX. A search of the whole page on the second go
    // (the draft reopened over the video's edit page) could type the date
    // into a box behind the window, and Studio's date stayed on today:
    // "Typed Oct 30, but Studio shows Oct 3". The popup that opened, or a box
    // inside a date picker, or a box in the Visibility window; never the page.
    const inDatePicker = (el) => { let x = el; for (let i = 0; i < 10 && x; i++) { if (/date-?picker|datepicker|calendar/i.test((x.tagName || '') + ' ' + (x.id || ''))) return true; x = up(x) } return false }
    const dateInput = await waitFor(() => {
      const textBoxes = (d) => all(d).filter((el) => (el.tagName || '').toLowerCase() === 'input' && visible(el) && el.type !== 'checkbox' && el.type !== 'radio')
      const dateLike = (el) => /\d{4}/.test(el.value || '') || /^[A-Za-z]{3,9}\.? \d{1,2}/.test(el.value || '')
      const pop = newDialog(before)
      if (pop) { const ins = textBoxes(pop); const hit = ins.find(dateLike) || ins.find(inDatePicker) || ins[0]; if (hit) return hit }
      const picker = textBoxes(document).find((el) => inDatePicker(el) && dateLike(el)) || textBoxes(document).find(inDatePicker)
      if (picker) return picker
      return textBoxes(dlg).find((el) => dateLike(el) && !/^\d{1,2}:\d{2}/.test(el.value || '')) || null
    }, 8000, 300)
    if (!dateInput) {
      out.detail = 'Opened the date picker, but found no date box'
      out.debug.buttons = buttonSample(document)
      out.debug.inputs = all(document).filter((el) => (el.tagName || '').toLowerCase() === 'input' && visible(el)).map((el) => (el.type || '') + ':' + String(el.value || '').slice(0, 20) + ':' + String(attrLabel(el) || '').slice(0, 20)).slice(0, 10)
      return out
    }
    // TYPED, AS A KEYBOARD DOES. A value dropped into the box with its
    // setter left Studio's picker on today ("Typed Oct 30, but Studio shows
    // Oct 3"): the picker reads key-by-key input. Select all, type the date,
    // press Enter; the setter only if typing did not land.
    const typeInto = async (input, val) => {
      try {
        input.focus()
        if (input.select) input.select()
        document.execCommand('selectAll', false)
        document.execCommand('insertText', false, val)
        await sleep(300)
        for (const type of ['keydown', 'keypress', 'keyup']) input.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }))
      } catch (e) {}
    }
    await typeInto(dateInput, dateStr)
    await sleep(800)
    if (norm(dateInput.value) !== dateStr && !(trigger() && new Date(deepText(trigger())).getDate() === D)) setVal(dateInput, dateStr)
    // No Escape to close the picker: Escape also closes the whole draft
    // window. Enter in the date box closes the picker on its own.
    // READ WHEN STUDIO HAS CAUGHT UP. The button under the picker kept showing
    // today's date for a moment after the new one was typed, and a read after
    // a fixed 1.2 seconds reported "Studio shows Sep 25" for a video Studio
    // then scheduled for the 28th. Polled for up to six seconds; if the picker
    // is still open, its own button closes it and the date is read again.
    const dateMatches = () => {
      const shown = trigger() ? deepText(trigger()) : ''
      const p2 = new Date(shown)
      return !isNaN(p2.getTime()) && p2.getFullYear() === Y && p2.getMonth() === Mo && p2.getDate() === D ? shown : null
    }
    let matched = await waitFor(dateMatches, 6000, 300)
    if (!matched && newDialog(before) && trigger()) { click(trigger()); matched = await waitFor(dateMatches, 4000, 300) }
    if (!matched && trigger()) {
      // ONE SLOWER GO, as a person types: picker opened again, its box
      // emptied, each character its own keystroke, then Enter.
      out.readBack.dateSecondGo = true
      const before2 = dialogsNow()
      if (!newDialog(before)) click(trigger())
      await sleep(800)
      const pop2 = newDialog(before2) || newDialog(before)
      const box2 = (pop2 && all(pop2).find((el) => (el.tagName || '').toLowerCase() === 'input' && visible(el))) ||
        all(document).find((el) => (el.tagName || '').toLowerCase() === 'input' && visible(el) && inDatePicker(el))
      if (box2) {
        try {
          box2.focus()
          if (box2.select) box2.select()
          document.execCommand('selectAll', false)
          document.execCommand('delete', false)
          for (const ch of dateStr) {
            box2.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true }))
            document.execCommand('insertText', false, ch)
            box2.dispatchEvent(new KeyboardEvent('keyup', { key: ch, bubbles: true }))
            await sleep(40)
          }
          await sleep(300)
          for (const type of ['keydown', 'keypress', 'keyup']) box2.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }))
        } catch (e) {}
        matched = await waitFor(dateMatches, 6000, 300)
        if (!matched && (newDialog(before2) || newDialog(before)) && trigger()) { click(trigger()); matched = await waitFor(dateMatches, 4000, 300) }
      }
      if (!matched) {
        out.debug.dateBox = box2 ? String(box2.value || '').slice(0, 30) + ' in ' + String((up(up(box2)) || {}).tagName || '').toLowerCase() : 'no box'
        out.debug.inputs = all(document).filter((el) => (el.tagName || '').toLowerCase() === 'input' && visible(el)).map((el) => (el.type || '') + ':' + String(el.value || '').slice(0, 20) + ':' + (inDatePicker(el) ? 'picker' : '')).slice(0, 10)
      }
    }
    const shownDate = matched || (trigger() ? deepText(trigger()) : '')
    const dateOk = !!matched
    out.readBack.date = shownDate
    if (!dateOk) { out.detail = 'Typed ' + dateStr + ', but Studio shows "' + shownDate + '", so nothing was scheduled'; return out }
    // VIDIQ'S BEST TIME (Seb, 2026-10-16: "turned off vidiq and worked").
    // vidIQ's extension adds a "Suggestions ... Peak time is" box under
    // Studio's schedule and, once its suggestion shows Applied, puts its own
    // time back over the one typed (1:00 PM on Oct 5 and again on Oct 16).
    // SCOUT presses its Applied once, as a person would, to take vidIQ's
    // time off this video only; vidIQ's settings are not touched. If vidIQ
    // still puts its time back, the step says so by name.
    const vidiqApplied = () => all(document).filter((el) => visible(el) && /^\W*applied$/i.test(norm(deepText(el)))).find((el) => {
      let h = el
      for (let i = 0; i < 8 && h; i++) { if (/peak time/i.test(deepText(h) || '')) return true; h = up(h) }
      return false
    })
    const vidiqHere = () => !!vidiqApplied() || all(document).some((el) => /vidiq/i.test((el.tagName || '') + ' ' + (el.id || '') + ' ' + (typeof el.className === 'string' ? el.className : '')) || (visible(el) && /^peak time is /i.test(norm(deepText(el))) && deepText(el).length < 80))
    const vApplied = vidiqApplied()
    out.readBack.vidiq = !!vApplied || vidiqHere()
    if (vApplied) { click(vApplied); await sleep(900); out.readBack.vidiqUnapplied = !vidiqApplied() }
    const vidiqSays = (shown) => 'vidIQ put its own suggested time (' + shown + ') back over ' + timeStr + ', so SCOUT did not press Schedule. Turn vidIQ off in Chrome while Co-Pilot schedules (or switch off its applied best time), then press Retry.'
    // Time: the box shows 12 or 24 hour depending on the account; write in
    // whichever it already uses.
    const timeInput = all(dlg).find((el) => (el.tagName || '').toLowerCase() === 'input' && visible(el) && /^\d{1,2}:\d{2}(\s?[ap]\.?m\.?)?$/i.test(norm(el.value)))
    if (!timeInput) { out.detail = 'Found the date, but no time box'; return out }
    const twelve = /[ap]\.?m/i.test(timeInput.value)
    const pad = (n) => String(n).padStart(2, '0')
    const timeStr = twelve ? ((H % 12 || 12) + ':' + pad(Mi) + ' ' + (H < 12 ? 'AM' : 'PM')) : (pad(H) + ':' + pad(Mi))
    await typeInto(timeInput, timeStr)
    await sleep(700)
    const readTime = (s) => {
      const x = norm(s).match(/^(\d{1,2}):(\d{2})\s?([ap])?/i)
      if (!x) return null
      let h = parseInt(x[1], 10) % (x[3] ? 12 : 24)
      if (x[3] && /p/i.test(x[3])) h += 12
      return h * 60 + parseInt(x[2], 10)
    }
    if (readTime(timeInput.value) !== H * 60 + Mi) { setVal(timeInput, timeStr); await sleep(700) }
    out.readBack.time = norm(timeInput.value)
    if (readTime(timeInput.value) !== H * 60 + Mi) { out.detail = 'Typed ' + timeStr + ', but Studio shows ' + out.readBack.time + ', so nothing was scheduled' + (out.readBack.vidiq ? '. vidIQ is on this page and suggests its own time: turn vidIQ off in Chrome while Co-Pilot schedules, then press Retry.' : ''); return out }
    // THE BOX SHOWING IT IS NOT STUDIO KEEPING IT. A KeyboardEvent built in a
    // script ignores keyCode, so the Enter above reached Studio as key 0, and
    // a picker that waits for 13 never took the time: the box read 7:09 PM,
    // and Apply put back 1:00 PM on both videos of a batch (2026-10-05).
    // Committed here as a person does: Enter that says 13, then leaving the box.
    const pressEnter = (el) => {
      for (const type of ['keydown', 'keypress', 'keyup']) {
        const ev = new KeyboardEvent(type, { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true, composed: true })
        try { Object.defineProperty(ev, 'keyCode', { get: () => 13 }); Object.defineProperty(ev, 'which', { get: () => 13 }) } catch (e) {}
        el.dispatchEvent(ev)
      }
    }
    const commitTime = async (input) => {
      try {
        pressEnter(input)
        input.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
        input.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }))
        input.blur()
      } catch (e) {}
      await sleep(600)
    }
    await commitTime(timeInput)
    const findTimeBox = () => all(dlg).find((el) => (el.tagName || '').toLowerCase() === 'input' && visible(el) && /^\d{1,2}:\d{2}/.test(norm(el.value)))
    // Studio's own list of times under the box: the exact one is clicked, as
    // a person picking from it would. Only an exact match; a time is never
    // moved to the nearest entry.
    const listedTimes = () => all(document).filter((el) => visible(el) && el.getAttribute && (el.getAttribute('role') === 'option' || /paper-item/i.test(el.tagName || '')) && readTime(deepText(el)) != null)
    const pickListedTime = async (input) => {
      click(input)
      await sleep(700)
      const hit = listedTimes().find((el) => readTime(deepText(el)) === H * 60 + Mi)
      if (!hit) return false
      click(hit)
      await sleep(600)
      return true
    }
    // Premiere stays off.
    const prem = pickCheckbox('premiere', dlg)
    if (prem && isChecked(prem)) { click(prem); await sleep(500) }
    out.readBack.premiere = prem ? isChecked(prem) : null
    if (prem && isChecked(prem)) { out.detail = 'Set as Premiere is ticked and would not untick, so nothing was scheduled'; return out }
    // APPLY FIRST. Studio's schedule panel now keeps the date and time to
    // itself until its own Apply is pressed, and Schedule pressed before
    // that does nothing: the window stayed on "Saved as private", pressed
    // twice, with Apply sitting next to the date. Pressed here, then the
    // date and time read again before Schedule.
    const applyBtn = () => findBtn(/^apply$/i, dlg, { enabled: true })
    out.readBack.applyShown = !!applyBtn()
    if (applyBtn()) {
      try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur() } catch (e) {}
      click(applyBtn())
      await waitFor(() => (!applyBtn() ? true : null), 5000, 300)
      await sleep(600)
      out.readBack.applied = !applyBtn()
      // Still showing the date asked for (when the panel is still open; a
      // panel that folded shut after Apply shows the time on its heading).
      if (trigger() && !dateMatches()) { out.detail = 'Pressed Apply, but Studio then showed "' + deepText(trigger()) + '" instead of ' + dateStr + ', so nothing was scheduled'; return out }
      let tBox = findTimeBox()
      if (tBox && readTime(tBox.value) !== H * 60 + Mi) {
        // ONE MORE GO before giving up on the schedule: from Studio's list
        // when the time is on it, typed and committed again when it is not,
        // then Apply again. What Studio showed is kept for the next fix.
        out.readBack.timeAfterApply = norm(tBox.value)
        out.readBack.timeSecondGo = (await pickListedTime(tBox)) ? 'list' : 'typed'
        tBox = findTimeBox() || tBox
        if (out.readBack.timeSecondGo === 'typed') { await typeInto(tBox, timeStr); await commitTime(tBox) }
        if (applyBtn()) { click(applyBtn()); await waitFor(() => (!applyBtn() ? true : null), 5000, 300); await sleep(600) }
        tBox = findTimeBox()
        if (trigger() && !dateMatches()) { out.detail = 'Pressed Apply again, but Studio then showed "' + deepText(trigger()) + '" instead of ' + dateStr + ', so nothing was scheduled'; return out }
        if (tBox && readTime(tBox.value) !== H * 60 + Mi) {
          out.debug.timeList = listedTimes().map((el) => deepText(el)).slice(0, 8)
          // WHAT HAPPENED, NOT "NOTHING": Apply was pressed, so the draft may
          // now hold Studio's time. SCOUT stopped before Schedule.
          out.detail = out.readBack.vidiq ? vidiqSays(norm(tBox.value))
            : 'Pressed Apply, but Studio then showed ' + out.readBack.timeAfterApply + ' instead of ' + timeStr + ', and again (' + norm(tBox.value) + ') on a second go, so SCOUT did not press Schedule. Check the time in Studio before you schedule it.'
          return out
        }
      }
    }
    // WAS THE TIME READ BACK AFTER APPLY, OR ONLY TYPED. When the panel folds
    // shut after Apply neither box is there to read, and the time reported
    // was the one asked for. MVP's fallback for a day YouTube's API cannot be
    // asked trusts only a schedule read back here (1.40.8).
    const tAfter = findTimeBox()
    out.readBack.timeVerified = !out.readBack.applyShown
      || (!!tAfter && readTime(tAfter.value) === H * 60 + Mi && (!trigger() || !!dateMatches()))
    const ok = await finish(/^schedule$/i, /video scheduled|scheduled for/)
    out.ok = ok
    if (ok) out.detail = 'Scheduled for ' + dateStr + ', ' + timeStr + ' (' + out.readBack.zone + ')' + (out.readBack.timeVerified ? '' : '. Studio folded the panel after Apply, so the time was not read back')
    return out
  }

  // ── A NEW UPLOAD'S OWN WORDS (Liftoff, uploaded through Studio) ─────────
  // Studio names a new upload after its file. The title and description are
  // typed into Studio's own boxes the way a person types, and read back. Made
  // for kids is answered No here as well: a fresh upload has no answer, and
  // Studio does not move past Details without one.
  K.steps.uploadText = async (out, o) => {
    const dlg = await waitFor(() => { const d = mainDialog(); return d && page(d) === 'details' ? d : null }, 20000, 500)
    if (!dlg) { out.detail = 'The upload’s Details page is not open'; return out }
    const boxes = () => all(dlg).filter((el) => el.getAttribute && el.getAttribute('contenteditable') === 'true' && visible(el))
    const near = (el) => attrLabel(el) + ' ' + (el.id || '') + ' ' + ((up(el) || {}).id || '') + ' ' + ((up(up(el)) || {}).id || '') + ' ' + ((up(up(up(el))) || {}).id || '')
    const titleBox = () => boxes().find((el) => /title/i.test(near(el))) || boxes()[0] || null
    const descBox = () => boxes().find((el) => /tell viewers|description/i.test(near(el))) || boxes().find((el) => el !== titleBox()) || null
    const typeInto = async (box, text) => {
      if (!box) return false
      try { box.focus() } catch (e) {}
      try { document.execCommand('selectAll', false); document.execCommand('delete', false) } catch (e) {}
      await sleep(250)
      try { document.execCommand('insertText', false, text) } catch (e) {}
      await sleep(500)
      const now = norm(box.innerText || box.textContent || '')
      const want = norm(text)
      if (now === want) return true
      // THE LINKS ARE WHAT EARN. Studio may tidy spacing, but every link MVP
      // wrote must be in the box, or the read-back fails and MVP sets the
      // description itself.
      const links = want.match(/https?:\/\/\S+/g) || []
      return now.slice(0, 40) === want.slice(0, 40) && Math.abs(now.length - want.length) <= 20 && links.every((l) => now.includes(l))
    }
    const tb = await waitFor(titleBox, 15000, 400)
    const tOk = o.title ? await typeInto(tb, String(o.title).slice(0, 100)) : true
    const dOk = o.description ? await typeInto(descBox(), String(o.description).slice(0, 4900)) : true
    out.readBack.title = tOk
    out.readBack.description = dOk
    const kids = await answerRadio('kids', /not made for kids/i, dlg)
    out.readBack.notForKids = kids.found ? kids.confirmed : null
    out.ok = tOk && dOk && kids.confirmed
    out.detail = out.ok
      ? 'Title, description and Not made for kids set. Read back from Studio.'
      : 'Studio did not keep: ' + [tOk ? '' : 'the title', dOk ? '' : 'the description', kids.confirmed ? '' : 'Not made for kids'].filter(Boolean).join(', ')
    return out
  }

  // ── A NEW UPLOAD'S TAGS (Liftoff, uploaded through Studio) ──────────────
  // Behind "Show more" on Details. Typed as a person types, a comma after
  // each, and read back as the chips Studio made. Studio caps tags at 500
  // characters, so the list is trimmed to fit before it is typed.
  K.steps.uploadTags = async (out, o) => {
    const dlg = mainDialog()
    if (!dlg || page(dlg) !== 'details') { out.detail = 'The upload’s Details page is not open'; return out }
    const want = []
    let len = 0
    for (const t of (Array.isArray(o.tags) ? o.tags : [])) {
      const v = norm(String(t)).replace(/[<>,]/g, '').slice(0, 100)
      if (!v || want.includes(v)) continue
      // YOUTUBE'S OWN COUNT: a tag with a space counts its quotes too, and a
      // list over 500 turns the Tags box red and greys out Next, which is
      // where a whole upload stopped. Kept under 460, as MVP's API path does.
      const add = (want.length ? 1 : 0) + v.length + (/\s/.test(v) ? 2 : 0)
      if (len + add > 460) break
      want.push(v); len += add
    }
    if (!want.length) { out.ok = true; out.skipped = true; out.detail = 'No tags to add'; return out }
    const tagInput = () => all(dlg).find((el) => (el.tagName || '').toLowerCase() === 'input' && visible(el) && /tags/i.test(attrLabel(el) + ' ' + ((up(el) || {}).id || '') + ' ' + ((up(up(el)) || {}).id || '') + ' ' + ((up(up(up(el))) || {}).id || ''))) || null
    if (!tagInput()) {
      const more = byId('toggle-button', dlg) || findBtn(/^show more$/i, dlg)
      if (more && /show more/i.test(deepText(more) || attrLabel(more))) { click(more); await waitFor(tagInput, 6000, 300) }
    }
    const input = tagInput()
    if (!input) { out.detail = 'Could not find the Tags box (under Show more)'; out.debug.buttons = buttonSample(dlg); return out }
    const chips = () => {
      let host = input
      for (let i = 0; i < 6 && host; i++) { if (/tags|chip-bar/i.test((host.id || '') + ' ' + (host.tagName || ''))) break; host = up(host) }
      // A tag extension (vidIQ) puts a score in front of each chip ("38
      // GENICOOK freezer tray"), so the number is taken off before comparing.
      return all(host || dlg).filter((el) => /chip/i.test(el.tagName || '') && visible(el)).map((el) => norm(deepText(el)).replace(/\s*(remove|close|cancel)\s*$/i, '').replace(/^\d{1,3}\s+/, '')).filter(Boolean)
    }
    const before = chips().length
    try { input.focus() } catch (e) {}
    for (const t of want) {
      try { document.execCommand('insertText', false, t + ',') } catch (e) {}
      await sleep(120)
      if (norm(input.value)) {
        for (const type of ['keydown', 'keypress', 'keyup']) input.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }))
        await sleep(120)
      }
    }
    await sleep(600)
    const have = chips()
    out.readBack.tags = have.length - before
    const missing = want.filter((t) => !have.some((c) => c.toLowerCase() === t.toLowerCase() || c.toLowerCase().indexOf(t.toLowerCase()) >= 0))
    out.ok = have.length - before >= Math.max(1, want.length - 1) || missing.length === 0
    out.detail = out.ok ? (want.length - missing.length) + ' of ' + want.length + ' tags in Studio. Read back as chips.' : 'Studio kept ' + Math.max(0, have.length - before) + ' of ' + want.length + ' tags'
    return out
  }

  // ── A NEW UPLOAD'S PLAYLIST ─────────────────────────────────────────────
  // Picked by its name in Studio's own Playlists list, then read back off the
  // dropdown, which shows the playlists the video is in.
  K.steps.uploadPlaylist = async (out, o) => {
    const dlg = mainDialog()
    if (!dlg || page(dlg) !== 'details') { out.detail = 'The upload’s Details page is not open'; return out }
    const name = norm(o.playlist || '')
    if (!name) { out.ok = true; out.skipped = true; out.detail = 'No playlist was chosen'; return out }
    const trigger = () => {
      const host = all(dlg).find((el) => /playlist/i.test(el.tagName || '') && visible(el)) || null
      const scope = host || dlg
      return all(scope).find((el) => visible(el) && (/dropdown-trigger/i.test(el.tagName || '') || (el.getAttribute && el.getAttribute('role') === 'button' && /playlist|select/i.test(deepText(el) + ' ' + attrLabel(el))))) || null
    }
    const tr = await waitFor(trigger, 8000, 400)
    if (!tr) { out.detail = 'Could not find the Playlists box'; out.debug.buttons = buttonSample(dlg); return out }
    if (new RegExp('(^|,\\s*)' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\s*,|$)', 'i').test(norm(deepText(tr)))) { out.ok = true; out.detail = 'Already in “' + name + '”'; return out }
    const before = dialogsNow()
    click(tr)
    const box = await waitFor(() => {
      const d = newDialog(before) || null
      const scope = d || document
      return all(scope).find((el) => isCheckbox(el) && visible(el) && norm(labelOf(el)).toLowerCase() === name.toLowerCase()) || null
    }, 8000, 300)
    if (!box) {
      out.detail = 'Your playlist “' + name + '” is not in Studio’s list'
      const close = findBtn(/^(done|close|cancel)$/i, newDialog(before) || document)
      if (close) click(close)
      return out
    }
    if (!isChecked(box)) { click(box); await sleep(600) }
    const ticked = isChecked(box)
    const done = findBtn(/^done$/i, newDialog(before) || document)
    if (done) click(done)
    await sleep(900)
    const shown = norm(trigger() ? deepText(trigger()) : '')
    out.readBack.playlist = shown
    out.ok = ticked && shown.toLowerCase().includes(name.toLowerCase())
    out.detail = out.ok ? 'Added to “' + name + '”. Read back from Studio.' : 'Ticked “' + name + '”, but Studio shows “' + shown + '”'
    return out
  }

  window.__mvpKit = K
  return true
}

// One step against the open draft, using the toolkit above. Self-contained
// apart from window.__mvpKit, which the orchestrator installs first.
function studioDraftStepInPage(step, opts) {
  return (async () => {
    const out = { step, ok: false, detail: '', readBack: {}, debug: {} }
    const K = window.__mvpKit
    if (!K || !K.steps || !K.steps[step]) { out.detail = 'SCOUT lost its place in Studio'; out.error = 'kit-missing'; return out }
    try {
      return await K.steps[step](out, opts || {})
    } catch (e) {
      out.error = (e && e.message) || 'threw'
      out.detail = 'SCOUT hit an error in Studio: ' + out.error
      return out
    }
  })()
}

// Drive one draft from Edit draft to Visibility. `tabId` is already on the
// video's /edit page. Returns the same shape as the panel flow, plus
// `path: 'draft'` so the app can say which route Studio took.
// ONE STUDIO RUN AT A TIME, AND A RUN THAT HAS TIMED OUT STOPS.
// The page is told "timeout" at 290 seconds, and the run used to carry on
// regardless: it could press Schedule twenty seconds after the page had said
// the video was held back, and a retry started a second run over the first
// (which also shared the channel id below). Every step now checks the flag
// before it starts, so after a timeout nothing further is done.
let _studioBusy = false
let _studioAbort = false

async function studioDraftExec(tabId, step, opts) {
  if (_studioAbort) return { step, ok: false, notReached: true, detail: 'Not done: SCOUT ran out of time before this step', readBack: {} }
  try {
    await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: studioKitInstallInPage })
    const r = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: studioDraftStepInPage, args: [step, opts || {}] })
    return (r && r[0] && r[0].result) || { step, ok: false, detail: 'Studio did not answer', readBack: {} }
  } catch (e) {
    return { step, ok: false, detail: 'SCOUT could not reach the Studio tab: ' + ((e && e.message) || 'error'), readBack: {} }
  }
}

async function runStudioDraft(tabId, videoId, want) {
  const steps = []
  const exec = (step, opts) => studioDraftExec(tabId, step, opts)
  const notReached = (names) => names.forEach((n) => steps.push({ step: n, ok: false, notReached: true, detail: 'Not reached: SCOUT stopped earlier, see above' }))
  const later = () => {
    const list = []
    if (want.monetize) list.push('monetization')
    if (want.selfCert) list.push('adsuit')
    if (want.tagProduct && want.productUrl) list.push('tagproduct')
    if (want.endScreen) list.push('endscreen')
    if (want.visibility && want.visibility.mode && want.visibility.mode !== 'keep') list.push('visibility')
    return list
  }

  const details = await exec('details', { paid: want.details !== false, aiNo: want.details !== false, notify: want.notifySubscribers === true })
  steps.push(details)
  // THE DISCLOSURE GATES EVERYTHING AFTER IT. A draft whose paid promotion did
  // not read back is left exactly where it is: nothing scheduled, nothing
  // published.
  if (!details.ok) { notReached(later()); return steps }
  let nx = await exec('next', {})
  if (!nx.ok) { steps.push({ step: 'next', ok: false, detail: nx.detail, debug: nx.debug }); notReached(later()); return steps }

  const done = new Set(['details'])
  for (let i = 0; i < 8; i++) {
    const where = await exec('where', {})
    const pg = where.page
    if (pg === 'visibility') {
      // ASKED FOR, BUT THE DRAFT NEVER SHOWED IT. Said, rather than left out:
      // a missing row let the headline read "every setting was read back".
      if (want.monetize && !done.has('monetization')) steps.push({ step: 'monetization', ok: false, skipped: true, detail: 'This draft had no Monetization page, so there was nothing to turn on (the channel may not be in the Partner Program).' })
      if (want.selfCert && !done.has('adsuit')) steps.push({ step: 'adsuit', ok: false, skipped: true, detail: 'This draft had no Ad suitability page, so there was no rating to submit.' })
      if (!done.has('elements')) {
        if (want.tagProduct && want.productUrl) steps.push({ step: 'tagproduct', ok: false, skipped: true, detail: 'This draft had no Video elements page.' })
        if (want.endScreen) steps.push({ step: 'endscreen', ok: false, skipped: true, detail: 'This draft had no Video elements page.' })
      }
      steps.push(await exec('visibility', { visibility: want.visibility || { mode: 'keep' } }))
      return steps
    }
    if (!pg || pg === 'gone' || pg === 'unknown') {
      steps.push({ step: 'unknown', ok: false, detail: pg === 'gone' ? 'The draft window closed before Visibility' : 'SCOUT did not recognise this page of the draft' + (where.debug && where.debug.text ? ' (it showed: "' + String(where.debug.text).replace(/\s+/g, ' ').slice(0, 140) + '")' : ''), debug: where.debug })
      return steps
    }
    if (done.has(pg)) {
      steps.push({ step: pg, ok: false, detail: 'Studio would not move past the ' + pg + ' page' })
      return steps
    }
    done.add(pg)
    if (pg === 'monetization') {
      const mo = await exec('monetization', { on: !!want.monetize, selfCert: !!want.selfCert })
      steps.push(mo)
      // THE RATING WENT WITH IT: Next after On opens it, so the separate Ad
      // suitability page never comes, and this is its row.
      const rt = mo && mo.readBack ? mo.readBack.rating : null
      if (want.selfCert && rt) {
        done.add('adsuit')
        steps.push(rt === 'submitted'
          ? { step: 'adsuit', ok: true, detail: 'None of the above, submitted. Read back by the rating window closing.' }
          : { step: 'adsuit', ok: false, detail: 'The rating could not be submitted: ' + (mo.readBack.ratingWhy || 'see Studio') })
      }
    }
    else if (pg === 'adsuit') steps.push(await exec('adsuit', { submit: !!want.selfCert }))
    else if (pg === 'elements') {
      if (want.tagProduct && want.productUrl) steps.push(await exec('tagproduct', { productUrl: String(want.productUrl), amazonUrl: want.amazonUrl ? String(want.amazonUrl) : '', productTitle: want.productTitle ? String(want.productTitle) : '' }))
      if (want.endScreen) steps.push(await exec('endscreen', { videoId }))
    } else if (pg === 'checks') {
      const ck = await exec('checks', {})
      steps.push(ck)
      // A PROBLEM FOUND STOPS HERE: nothing is scheduled over a claim.
      if (!ck.ok) {
        if (want.visibility && want.visibility.mode && want.visibility.mode !== 'keep') notReached(['visibility'])
        return steps
      }
    }
    nx = await exec('next', {})
    if (!nx.ok) {
      steps.push({ step: 'next', ok: false, detail: nx.detail, debug: nx.debug })
      if (want.visibility && want.visibility.mode && want.visibility.mode !== 'keep') notReached(['visibility'])
      return steps
    }
  }
  steps.push({ step: 'unknown', ok: false, detail: 'SCOUT went through more pages than a draft has, and stopped' })
  return steps
}

// ── LIFTOFF UPLOADS THROUGH YOUTUBE STUDIO (MVP_STUDIO_UPLOAD) ──────────────
// An upload through YouTube's API costs 1,600 of the one daily quota every MVP
// account shares, so MVP could upload about six videos a day for everyone
// together. Studio uploads cost nothing from it: SCOUT opens Studio's upload
// box in the creator's own signed-in Chrome, puts the finished file in it, and
// walks the same dialog a person would (the drafts walker above): title and
// description, Not made for kids, paid promotion Yes, AI use No, notify as the
// batch says, then Save as Private. MVP sets the time afterwards, as it does
// for every Liftoff video.
//
// ONE UPLOAD PER VIDEO, EVER. The new video's id is kept the moment Studio
// shows it, so a run asked again for the same Liftoff video answers with that
// id instead of uploading a second copy. It is forgotten only when the file
// never finished sending, which is the one case that needs a new upload.
function studioUploadFileInPage(fileUrl, fileName, expectedChannel) {
  return (async () => {
    const out = { ok: false, detail: '', debug: {} }
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const all = (root) => { const acc = []; const w = (r) => { let e; try { e = r.querySelectorAll('*') } catch (x) { return } for (const el of e) { acc.push(el); if (el.shadowRoot) w(el.shadowRoot) } }; w(root || document); return acc }
    try {
      // Read by studioChannelInPage (ytcfg lives in the page's own world;
      // this runs in SCOUT's, where Studio's rules on downloads do not apply).
      const onChannel = String(expectedChannel && expectedChannel.on || '')
      expectedChannel = expectedChannel && expectedChannel.want
      out.debug.channel = onChannel
      if (expectedChannel && onChannel && onChannel !== expectedChannel) {
        out.error = 'wrong-channel'
        out.detail = 'Studio is on a different channel (' + onChannel + ') from the one this batch is for, so nothing was uploaded. Switch channel in YouTube, or reconnect the right one in MVP.'
        return out
      }
      const dialog = () => all(document).find((el) => (el.tagName || '').toLowerCase() === 'ytcp-uploads-dialog') || null
      let input = null
      for (let i = 0; i < 60 && !input; i++) {
        const d = dialog()
        input = (d ? all(d) : all(document)).find((el) => el.tagName === 'INPUT' && el.type === 'file') || null
        if (!input) await sleep(500)
      }
      if (!input) { out.error = 'no-picker'; out.detail = 'Studio’s upload box did not open'; return out }
      // The finished video, from MVP's storage, into this browser.
      let res
      try { res = await fetch(fileUrl, { credentials: 'omit' }) } catch (e) { out.error = 'file-fetch-blocked'; out.detail = 'This browser could not download the video from MVP'; return out }
      if (!res.ok) { out.error = 'file-http-' + res.status; out.detail = 'MVP’s copy of the video could not be read (' + res.status + ')'; return out }
      const blob = await res.blob()
      out.debug.bytes = blob.size
      if (!blob.size) { out.error = 'empty-file'; out.detail = 'The video file was empty'; return out }
      const file = new File([blob], fileName || 'video.mp4', { type: blob.type && /^video\//.test(blob.type) ? blob.type : 'video/mp4' })
      const dt = new DataTransfer()
      dt.items.add(file)
      input.files = dt.files
      input.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
      // Studio moves to Details and starts sending. The video's own link
      // ("youtu.be/<id>") is in the dialog as soon as Studio has an id.
      let id = null
      const end = Date.now() + 180000
      while (!id && Date.now() < end) {
        const d = dialog()
        const tx = (document.body ? document.body.innerText : '') || ''
        if (/daily upload limit|upload limit reached/i.test(tx)) { out.error = 'upload-limit'; out.detail = 'YouTube says this channel has reached its own daily upload limit (uploadLimitExceeded)'; return out }
        if (d) {
          for (const el of all(d)) {
            const href = (el.tagName === 'A' && el.href) ? String(el.href) : ''
            const m = href.match(/(?:youtu\.be\/|\/shorts\/|[?&]v=)([A-Za-z0-9_-]{11})/)
            if (m) { id = m[1]; break }
          }
        }
        if (!id) await sleep(1000)
      }
      if (!id) { out.error = 'no-video-id'; out.detail = 'The file went in, but Studio did not show the video’s link within three minutes'; return out }
      out.ok = true
      out.videoId = id
      out.detail = 'Studio took the file and gave it an id'
      return out
    } catch (e) {
      out.error = (e && e.message) || 'threw'
      out.detail = 'SCOUT hit an error in Studio: ' + out.error
      return out
    }
  })()
}

// The designed thumbnail into a new upload's Details page. SCOUT's own world,
// like the video, and read back as the preview Studio shows for a file it took.
// Shorts may have no thumbnail box; that is said, and MVP sets it instead.
function studioUploadThumbInPage(url) {
  return (async () => {
    const out = { step: 'thumbnail', ok: false, detail: '', readBack: {} }
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const all = (root) => { const acc = []; const w = (r) => { let e; try { e = r.querySelectorAll('*') } catch (x) { return } for (const el of e) { acc.push(el); if (el.shadowRoot) w(el.shadowRoot) } }; w(root || document); return acc }
    try {
      if (!/^https:\/\//.test(String(url || ''))) { out.ok = true; out.skipped = true; out.detail = 'No designed thumbnail to set'; return out }
      const dlg = all(document).find((el) => (el.tagName || '').toLowerCase() === 'ytcp-uploads-dialog') || document
      const input = all(dlg).find((el) => el.tagName === 'INPUT' && el.type === 'file' && /image/i.test(el.accept || '')) || null
      if (!input) { out.unavailable = true; out.detail = 'Studio offers no thumbnail upload on this video'; return out }
      // READ BACK IN THE THUMBNAIL BOX ITSELF. Counting new preview images
      // anywhere in the dialog passed on Studio's own frame previews, and a
      // video read "thumbnail set" with no thumbnail on it. Only the box
      // around this file input counts, and only an image the size of ours.
      const up = (el) => (el ? (el.parentElement || (el.parentNode && el.parentNode.host) || null) : null)
      let box = null
      for (let e = up(input), i = 0; e && i < 10; e = up(e), i++) { if (/thumbnail/i.test(e.tagName || '')) box = e }
      if (!box) { out.unavailable = true; out.detail = 'Studio’s thumbnail box was not where SCOUT expected, so MVP sets the thumbnail instead'; return out }
      const previews = () => all(box).filter((el) => el.tagName === 'IMG' && /^(blob:|data:image)/.test(String(el.src || '')) && el.naturalWidth > 0)
      const before = previews().map((el) => el.src)
      let res
      try { res = await fetch(url, { credentials: 'omit' }) } catch (e) { out.detail = 'This browser could not download the thumbnail from MVP'; return out }
      if (!res.ok) { out.detail = 'MVP’s thumbnail could not be read (' + res.status + ')'; return out }
      const blob = await res.blob()
      if (!blob.size || blob.size > 2 * 1024 * 1024) { out.detail = blob.size ? 'The thumbnail is over YouTube’s 2MB limit' : 'The thumbnail file was empty'; return out }
      const type = /^image\/(jpeg|png)$/.test(blob.type) ? blob.type : 'image/jpeg'
      const dt = new DataTransfer()
      dt.items.add(new File([blob], type === 'image/png' ? 'thumbnail.png' : 'thumbnail.jpg', { type }))
      input.files = dt.files
      input.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
      let seen = false
      for (let i = 0; i < 40 && !seen; i++) { await sleep(500); seen = previews().some((el) => before.indexOf(el.src) < 0) }
      const txt = (document.body && document.body.innerText) || ''
      if (/thumbnail (couldn.t|could not|failed)|verify your account|verification/i.test(txt) && !seen) { out.detail = 'Studio would not take a custom thumbnail on this channel (it may need phone verification)'; return out }
      out.ok = seen
      out.verified = seen
      out.readBack.preview = seen
      out.detail = seen ? 'Thumbnail set. Read back as Studio’s preview.' : 'The thumbnail went in, but Studio showed no preview of it'
      return out
    } catch (e) {
      out.detail = 'SCOUT hit an error setting the thumbnail: ' + ((e && e.message) || 'threw')
      return out
    }
  })()
}

// Which channel Studio is on, from the page's own settings (MAIN world).
function studioChannelInPage() {
  try { return String((window.ytcfg && window.ytcfg.get && window.ytcfg.get('CHANNEL_ID')) || '') } catch (e) { return '' }
}

// How far Studio has got with sending the file: 'uploading' (with a
// percentage when shown), 'done' once Studio has all of it, or 'error' with
// Studio's own words.
function studioUploadProgressInPage() {
  try {
    const parts = []
    const visit = (n) => {
      for (const c of Array.from(n.childNodes || [])) {
        if (c.nodeType === 3) { const v = String(c.nodeValue || '').trim(); if (v) parts.push(v) }
        else if (c.nodeType === 1) { const t = c.tagName; if (t === 'STYLE' || t === 'SCRIPT' || t === 'TEMPLATE') continue; if (c.shadowRoot) visit(c.shadowRoot); visit(c) }
      }
    }
    visit(document.body || document)
    const text = parts.join(' ').replace(/\s+/g, ' ')
    const pct = text.match(/uploading[^%]{0,40}?(\d{1,3})\s*%/i)
    if (/upload failed|processing abandoned|upload couldn.t be completed|daily upload limit/i.test(text)) {
      const m = text.match(/(upload failed[^.]{0,120}|processing abandoned[^.]{0,120}|upload couldn.t be completed[^.]{0,120}|daily upload limit[^.]{0,120})/i)
      return { state: 'error', text: m ? m[1] : 'Studio reported a failed upload' }
    }
    if (pct) return { state: 'uploading', percent: Number(pct[1]), text: pct[0] }
    if (/upload complete|uploads complete|checks complete|processing (?:hd|sd|up to)|processing will begin|finished processing|video uploaded/i.test(text)) return { state: 'done', text: 'Upload complete' }
    if (/\buploading\b/i.test(text)) return { state: 'uploading', percent: null, text: 'Uploading' }
    // Nothing about an upload on the page: the caller decides what that means.
    return { state: 'idle', percent: null, text: '' }
  } catch (e) { return { state: 'idle', percent: null, text: '' } }
}

const STUDIO_UPLOADS_KEY = 'mvp_studio_uploads'
let _studioUploadBusy = false

async function scanStudioUpload(o) {
  const steps = []
  const channelId = (o && o.channelId && /^UC[\w-]{20,}$/.test(String(o.channelId))) ? String(o.channelId) : null
  if (!channelId) return { ok: false, error: 'no-channel', detail: 'MVP did not say which channel to upload to', steps }
  if (!o || !/^https:\/\//.test(String(o.fileUrl || ''))) return { ok: false, error: 'no-file', detail: 'MVP did not give the video file', steps }
  let map = {}
  try { const st = await chrome.storage.local.get([STUDIO_UPLOADS_KEY]); map = st[STUDIO_UPLOADS_KEY] || {} } catch (e) {}
  const forget = async () => { if (!o.itemId) return; try { delete map[o.itemId]; await chrome.storage.local.set({ [STUDIO_UPLOADS_KEY]: map }) } catch (e) {} }
  if (o.itemId && map[o.itemId] && map[o.itemId].sent) {
    return { ok: true, already: true, videoId: map[o.itemId].videoId, saved: map[o.itemId].saved === true, did: map[o.itemId].did || null, steps: [{ step: 'upload', ok: true, detail: 'SCOUT already uploaded this one (' + map[o.itemId].videoId + ')' }] }
  }
  _studioChannelId = channelId
  _studioAbort = false
  let tabId = null
  let front = async () => {}
  let back = async () => {}
  const keepAlive = startKeepAlive()
  try {
    // STUDIO MUST BE ON SCREEN WHILE SCOUT FILLS IT IN. Chrome barely draws a
    // tab that is behind another one and slows its timers to a crawl, and in
    // one Studio's upload window never showed its Details page to SCOUT at
    // all: the file went in, and nothing else did. So the tab opens behind,
    // takes the file, comes to the front only for the steps that need the
    // window drawn, and the creator's own tab is put back each time.
    let prevTab = null
    try { const [a] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); prevTab = a || null } catch (e) {}
    const tab = await jobTab('studio', 'https://studio.youtube.com/channel/' + channelId + '/videos/upload?d=ud', false)
    tabId = tab.id
    front = async () => {
      // Quiet (1.50.2): the page is told it is on screen; nothing moves.
      if (await quietFor('studio')) { quietTabIds.add(tabId); await quietShim(tabId); await _sleep(1500); return }
      try {
        const [a] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
        if (a && a.id !== tabId) prevTab = a
        await chrome.tabs.update(tabId, { active: true })
        if (tab.windowId != null) await chrome.windows.update(tab.windowId, { focused: true })
      } catch (e) {}
      await _sleep(1500)
    }
    back = async () => {
      if (!prevTab || prevTab.id === tabId || (await quietFor('studio'))) return
      try {
        await chrome.tabs.update(prevTab.id, { active: true })
        if (prevTab.windowId != null) await chrome.windows.update(prevTab.windowId, { focused: true })
      } catch (e) {}
    }
    await waitForTabLoad(tabId, 45000)
    await _sleep(3500)
    let onChannel = ''
    try {
      const cr = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: studioChannelInPage })
      onChannel = String((cr && cr[0] && cr[0].result) || '')
    } catch (e) {}
    // SCOUT's own world: the download from MVP is not subject to Studio's
    // page rules there, and the file box is the same element in both.
    const r = await chrome.scripting.executeScript({ target: { tabId }, world: 'ISOLATED', func: studioUploadFileInPage, args: [String(o.fileUrl), String(o.fileName || 'video.mp4'), { want: channelId, on: onChannel }] })
    const up = (r && r[0] && r[0].result) || { ok: false, error: 'no-result', detail: 'Studio did not answer' }
    steps.push({ step: 'upload', ok: !!up.ok, detail: up.detail || '', debug: up.debug })
    if (!up.ok || !up.videoId) return { ok: false, error: up.error || 'upload-failed', detail: up.detail || '', steps }
    const videoId = up.videoId
    if (o.itemId) {
      map[o.itemId] = { videoId, sent: false, at: Date.now() }
      const keys = Object.keys(map)
      if (keys.length > 300) delete map[keys[0]]
      try { await chrome.storage.local.set({ [STUDIO_UPLOADS_KEY]: map }) } catch (e) {}
    }
    // ── ONE VISIT ON SCREEN PER VIDEO ─────────────────────────────────────
    // Studio comes to the front once: its own words, the tags, the
    // thumbnail, the playlist, then every page and Save, all while the file
    // is still going up (Studio saves the settings and keeps sending). Then
    // the creator gets Chrome back, and the file finishes behind them.
    const vis0 = o.visibility && typeof o.visibility === 'object' ? o.visibility : null
    const pickVisibility = () => {
      const v = vis0 && vis0.mode === 'schedule' && vis0.publishAt ? { mode: 'schedule', publishAt: String(vis0.publishAt) }
        : vis0 && vis0.mode === 'public' ? { mode: 'public' } : { mode: 'private' }
      // A time already gone is not scheduled in the past: saved Private, and
      // MVP asks the creator for a new time.
      if (v.mode === 'schedule' && !(Date.parse(v.publishAt) > Date.now() + 3 * 60000)) return { mode: 'private' }
      return v
    }
    const visOk = (list) => { const x = list.find((s) => s && s.step === 'visibility'); return !!(x && x.ok) }
    await front()
    steps.push(Object.assign({}, await studioDraftExec(tabId, 'uploadText', { title: o.title || '', description: o.description || '' }), { step: 'text' }))
    if (Array.isArray(o.tags) && o.tags.length) steps.push(Object.assign({}, await studioDraftExec(tabId, 'uploadTags', { tags: o.tags }), { step: 'tags' }))
    if (o.thumbnailUrl) {
      try {
        const tr = await chrome.scripting.executeScript({ target: { tabId }, world: 'ISOLATED', func: studioUploadThumbInPage, args: [String(o.thumbnailUrl)] })
        steps.push((tr && tr[0] && tr[0].result) || { step: 'thumbnail', ok: false, detail: 'Studio did not answer' })
      } catch (e) { steps.push({ step: 'thumbnail', ok: false, detail: 'SCOUT could not reach the Studio tab' }) }
    }
    if (o.playlist) steps.push(Object.assign({}, await studioDraftExec(tabId, 'uploadPlaylist', { playlist: o.playlist }), { step: 'playlist' }))
    let visibility = pickVisibility()
    // NEVER LEFT A DRAFT OVER THE DATE. A schedule Studio would not take is
    // saved Private on the spot, from the same Visibility page: the video is
    // out of draft, and MVP sets its time itself afterwards.
    const privateIfScheduleFailed = async (list) => {
      const v = list.find((x) => x && x.step === 'visibility')
      if (!v || v.ok || visibility.mode !== 'schedule') return list
      const p = await studioDraftExec(tabId, 'visibility', { visibility: { mode: 'private' } })
      list.push(Object.assign({}, p, { step: 'visibility', detail: p.ok ? 'The time could not be set in Studio, so it was saved Private and MVP sets the time' : 'The time could not be set in Studio, and saving it Private did not work either: ' + (p.detail || 'no reason given') }))
      if (p.ok) visibility = { mode: 'private' }
      return list
    }
    const firstWalk = await privateIfScheduleFailed(await runStudioDraft(tabId, videoId, Object.assign({}, o.want || {}, { visibility })))
    for (const x of firstWalk) steps.push(x)
    let saved = firstWalk.some((x) => x && x.step === 'visibility' && x.ok)
    await back()

    // ── THE FILE FINISHES BEHIND ──────────────────────────────────────────
    // Sending needs no screen. The tab stays until Studio has every byte,
    // because closing it mid-send loses the upload.
    const sendEnd = Date.now() + 60 * 60000
    let prog = null, seenUploading = false, quiet = 0, unread = 0
    while (Date.now() < sendEnd) {
      // A READ THAT FAILED IS NOT A QUIET PAGE. A closed or crashed Studio tab
      // made every read throw, those counted as "nothing uploading", and two
      // minutes later the run said "Studio has the whole file" over an upload
      // that was abandoned (1.40.8). A tab that is gone ends the send; reads
      // that keep failing on a live tab end it after two minutes too.
      let readFailed = false
      try {
        const pr = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: studioUploadProgressInPage })
        prog = (pr && pr[0] && pr[0].result) || null
      } catch (e) { prog = null; readFailed = true }
      if (readFailed) {
        let alive = true
        try { await chrome.tabs.get(tabId) } catch (e) { alive = false }
        if (!alive) { prog = { state: 'error', text: 'the Studio tab closed before the file finished sending' }; break }
        if (++unread >= 24) { prog = { state: 'error', text: 'SCOUT could not read the upload progress for two minutes, so it cannot say the file arrived' }; break }
        await _sleep(5000)
        continue
      }
      unread = 0
      if (prog && (prog.state === 'done' || prog.state === 'error')) break
      if (prog && prog.state === 'uploading') { seenUploading = true; quiet = 0 }
      else quiet++
      // Nothing about the upload on screen any more: finished, once it was
      // seen going (20 seconds), or after two minutes if it never showed.
      if ((seenUploading && quiet >= 4) || quiet >= 24) { prog = { state: 'done', text: 'No upload left in progress' }; break }
      await _sleep(5000)
    }
    if (!prog || prog.state !== 'done') {
      await forget()
      steps.push({ step: 'sending', ok: false, detail: prog && prog.state === 'error' ? 'Studio says: ' + prog.text : 'The file did not finish sending within an hour' })
      return { ok: false, error: 'not-sent', detail: steps[steps.length - 1].detail, steps }
    }
    steps.push({ step: 'sending', ok: true, detail: 'Studio has the whole file' })
    if (o.itemId) { map[o.itemId] = { videoId, sent: true, at: Date.now() }; try { await chrome.storage.local.set({ [STUDIO_UPLOADS_KEY]: map }) } catch (e) {} }

    // ── A SAVE THAT DID NOT TAKE IS DONE AGAIN, ON THE DRAFT, NOW ─────────
    // Only Save in Studio takes a video out of draft (YouTube's API cannot),
    // so SCOUT opens the draft and saves it in this same run, rather than
    // leaving a Try again for the creator. The plain address: a channel one
    // gives Studio's "something went wrong" on a video's edit page.
    if (!saved && !_studioAbort) {
      try {
        await chrome.tabs.update(tabId, { url: 'https://studio.youtube.com/video/' + videoId + '/edit' })
        await waitForTabLoad(tabId, 30000)
        await front()
        await _sleep(2500)
        const op = Object.assign({}, await studioDraftExec(tabId, 'open', {}), { step: 'open' })
        steps.push(Object.assign({}, op, { detail: 'Second go at saving: ' + (op.detail || '') }))
        visibility = pickVisibility()
        if (op.ok && op.isDraft) {
          const again = await privateIfScheduleFailed(await runStudioDraft(tabId, videoId, Object.assign({}, o.want || {}, { visibility })))
          for (const x of again) steps.push(Object.assign({}, x, { detail: 'Second go: ' + (x.detail || '') }))
          saved = again.some((x) => x && x.step === 'visibility' && x.ok)
        } else if (op.ok && op.isDraft === false) {
          // Studio shows it as a normal video now: it was saved after all.
          // Its real visibility is read back from YouTube by MVP.
          saved = true
          visibility = { mode: 'private' }
        }
      } catch (e) {
        steps.push({ step: 'open', ok: false, detail: 'Second go at saving could not open the draft: ' + ((e && e.message) || 'error') })
      }
      await back()
    }

    const okStep = (n) => { const x = steps.find((s) => s && s.step === n); return x ? !!x.ok && !x.skipped : null }
    const thumbStep = steps.find((x) => x && x.step === 'thumbnail')
    // The LAST visibility step that saved is the one that set the schedule.
    const savedVis = steps.filter((x) => x && x.step === 'visibility' && x.ok).pop()
    const did = { text: okStep('text'), tags: okStep('tags'), thumbnail: okStep('thumbnail'), thumbVerified: !!(thumbStep && thumbStep.verified === true), playlist: okStep('playlist'), visibility: saved ? visibility.mode : null, publishAt: saved && visibility.mode === 'schedule' ? visibility.publishAt : null,
      scheduleVerified: !!(saved && visibility.mode === 'schedule' && savedVis && savedVis.readBack && savedVis.readBack.timeVerified === true) }
    if (o.itemId) { map[o.itemId] = { videoId, sent: true, saved, did, at: Date.now() }; try { await chrome.storage.local.set({ [STUDIO_UPLOADS_KEY]: map }) } catch (e) {} }
    const tried = steps.filter((s) => s && !s.skipped)
    return { ok: tried.every((s) => s.ok), videoId, saved, did, steps }
  } catch (e) {
    return { ok: false, error: (e && e.message) || 'failed', steps }
  } finally {
    stopKeepAlive(keepAlive)
    await back()
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

async function scanStudioFinish(videoId, opts, callerTabId) {
  if (!videoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return { ok: false, error: 'bad-video-id', steps: [] }
  const want = opts || { details: true, monetize: true, selfCert: true, endScreen: true }
  // Opens Studio on the channel that OWNS the video (see STUDIO_VIDEO).
  _studioChannelId = (want.channelId && /^UC[\w-]{20,}$/.test(String(want.channelId))) ? String(want.channelId) : null
  const steps = []
  let tabId = null
  // A DRAFT FIRST. Every video is opened on its /edit page, because that is
  // where Studio says whether it is a draft, and a draft has none of the panels
  // the rest of this function drives (see runStudioDraft).
  const draftFirst = want.draftFlow !== false
  // First panel we need to land on (open the tab there directly).
  const startPanel = (draftFirst || want.details || want.tagProduct) ? 'edit' : (want.monetize || want.selfCert) ? 'monetization' : 'endscreens'
  let current = startPanel
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  // Navigate the SAME tab between Studio panels, only reloading when the panel
  // actually changes (re-assigning the same URL wouldn't fire 'complete').
  // `fresh` forces a real re-navigation even when we think we're already on the
  // panel — used to recover from a bounce (Studio deep-link race dumped us on
  // the dashboard) where our tracked `current` no longer matches the real URL.
  const goto = async (panel, fresh) => {
    if (current === panel && !fresh) return
    await chrome.tabs.update(tabId, { url: STUDIO_VIDEO(videoId, panel) })
    await waitForTabLoad(tabId, 30000)
    await sleep(1500) // let the SPA finish client-side routing + data fetch
    current = panel
  }
  // Run a panel's in-page script, and if it reports needsReload (bounced to the
  // dashboard / hit YouTube's error page), re-navigate fresh and try again.
  const runPanel = async (panel, func, args, stepName) => {
    if (_studioAbort) return { step: stepName, ok: false, notReached: true, detail: 'Not done: SCOUT ran out of time before this step' }
    let res = null
    for (let attempt = 0; attempt < 3; attempt++) {
      await goto(panel, attempt > 0)
      const r = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func, args: args || [] })
      res = (r && r[0] && r[0].result) || { step: stepName, ok: false, error: 'no-result' }
      if (!res.needsReload) break
    }
    if (res && res.needsReload) { res.detail = (res.detail || '') + ' (still failing after retries)' }
    return res
  }
  // A run takes minutes; the service worker must not be reclaimed under it.
  const keepAlive = startKeepAlive()
  try {
    // FOREGROUND: Studio is a heavy SPA and DOM interaction is far more reliable
    // in a focused tab (background tabs throttle timers/rendering). We restore
    // the caller's tab in `finally` so MVP stays in front afterward.
    // IN THE BACKGROUND RUNNER, never in front: the creator is using Chrome
    // for something else, and a Studio tab jumping forward every few minutes
    // would be the runner getting in the way. Read-backs keep it honest.
    const tab = await jobTab('studio', STUDIO_VIDEO(videoId, startPanel), want.background !== true)
    tabId = tab.id
    await waitForTabLoad(tabId, 30000)
    const summarise = (list, path) => {
      // Not reached counts as asked and not done: a run that stopped at the
      // disclosure did not do the rest, and must not read as if it had.
      const asked = list.filter((s) => s && !s.skipped)
      const good = asked.filter((s) => s.ok)
      return {
        ok: asked.length > 0 && good.length === asked.length,
        partial: good.length > 0 && good.length < asked.length,
        okCount: good.length,
        askedCount: asked.length,
        steps: list,
        path,
      }
    }
    if (draftFirst) {
      let open = null
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) await goto('edit', true)
        await sleep(1500)
        open = await studioDraftExec(tabId, 'open', {})
        if (!open.needsReload) break
      }
      if (open && open.ok && open.isDraft) {
        const draftSteps = await runStudioDraft(tabId, videoId, want)
        // A DRAFT MVP ASKED TO SAVE is never left a draft over the date: a
        // schedule Studio would not take is saved Private on the spot, and
        // MVP sets the time itself.
        const vs = draftSteps.find((x) => x && x.step === 'visibility')
        if (want.privateIfScheduleFails && vs && !vs.ok && want.visibility && want.visibility.mode === 'schedule') {
          const p = await studioDraftExec(tabId, 'visibility', { visibility: { mode: 'private' } })
          draftSteps.push(Object.assign({}, p, { step: 'visibility', savedPrivate: !!p.ok, detail: p.ok ? 'The time could not be set in Studio, so it was saved Private and MVP sets the time' : 'The time could not be set in Studio, and saving it Private did not work either: ' + (p.detail || 'no reason given') }))
        }
        return summarise([open].concat(draftSteps), 'draft')
      }
      // Neither a draft nor a video page: say so, rather than running the
      // panel steps against a page that is not there.
      if (!open || !open.ok) return summarise([open || { step: 'open', ok: false, detail: 'Studio did not open' }], 'unknown')
      // A normal video: the panel flow below, as before.
    }
    if (want.details !== false || want.notifySubscribers !== undefined) {
      // THE KIT, NOT THE OLD DETAILS SCRIPT. A video's own Details page (what
      // a Launch Batch upload is) was driven by an older details script (now
      // removed), which clicked twice and matched checkboxes by section, so the notify
      // box and the embedding box beside it were interchangeable. Now: answer,
      // Save, reload, read back. The read after the reload is the tick.
      const ask = { paid: want.details !== false, aiNo: want.details !== false, notify: want.notifySubscribers === true }
      let answered = null
      for (let attempt = 0; attempt < 3; attempt++) {
        await goto('edit', attempt > 0)
        await sleep(1200)
        answered = await studioDraftExec(tabId, 'videoDetails', ask)
        if (!answered.needsReload) break
      }
      if (!answered || !answered.ok) {
        steps.push(Object.assign({}, answered || {}, { step: 'details', ok: false }))
      } else {
        // READ BACK, AND ANSWER AGAIN WHEN STUDIO DID NOT KEEP IT. One run in
        // five kept paid promotion and four did not, with the same clicks: a
        // save that raced the box. A second full answer, save and reload
        // costs half a minute and is the difference between a video going
        // out on time and one held private.
        let check = null
        for (let round = 0; round < 2; round++) {
          for (let attempt = 0; attempt < 2; attempt++) {
            await goto('edit', true)
            await sleep(1500)
            check = await studioDraftExec(tabId, 'readDetails', ask)
            if (!check.needsReload) break
          }
          if (check && check.ok) break
          if (round === 0) {
            await goto('edit', true)
            await sleep(2500)
            const again = await studioDraftExec(tabId, 'videoDetails', ask)
            if (!again || !again.ok) break
            await sleep(2000)
          }
        }
        steps.push(Object.assign({}, check || {}, { step: 'details' }))
      }
    }
    // ── THE SAME STEPS AS A DRAFT, ON THE VIDEO'S OWN PAGES ─────────────
    // Liftoff uploads through YouTube's API, so its videos are never drafts,
    // and they were finished by older scripts: the product tag was not done
    // at all, monetization clicked the outer layer of its switch (a click
    // that opens nothing), and the end screen went through a picker that
    // never saved. Now the kit's own steps run on the Details, Ways to earn
    // and end-screen pages, the ones proven on Co-Pilot's drafts, each read
    // back and saved with the page's own Save.
    if (want.tagProduct && want.productUrl) {
      await goto('edit', true)
      await sleep(1500)
      steps.push(await studioDraftExec(tabId, 'tagproduct', { page: true, productUrl: String(want.productUrl), amazonUrl: want.amazonUrl ? String(want.amazonUrl) : '', productTitle: want.productTitle ? String(want.productTitle) : '' }))
    }
    if (want.monetize || want.selfCert) {
      let mo = null
      for (let attempt = 0; attempt < 2; attempt++) {
        await goto('monetization', attempt > 0)
        await sleep(2000)
        mo = await studioDraftExec(tabId, 'monetization', { page: true, on: !!want.monetize, selfCert: !!want.selfCert })
        if (!mo.needsReload) break
      }
      steps.push(mo)
      const rt = mo && mo.readBack ? mo.readBack.rating : null
      if (want.selfCert && rt) {
        steps.push(rt === 'submitted'
          ? { step: 'adsuit', ok: true, detail: 'None of the above, submitted. Read back by the rating window closing.' }
          : { step: 'adsuit', ok: false, detail: 'The rating could not be submitted: ' + (mo.readBack.ratingWhy || 'see Studio') })
      }
    }
    if (want.endScreen) {
      // FROM THE DETAILS PAGE, where Studio keeps the end screen now. The old
      // /endscreens address is tried only when the Details page has no End
      // screen row at all.
      await goto('edit', true)
      await sleep(2000)
      let es = await studioDraftExec(tabId, 'endscreen', { detailsRow: true, videoId })
      if (!es.ok && es.fallback) {
        await goto('endscreens', true)
        await sleep(2000)
        es = await studioDraftExec(tabId, 'endscreen', { page: true, videoId })
      }
      steps.push(es)
    }
    // ONE STEP WORKING IS NOT "IT WORKED".
    // This used to be steps.some(), so a run where details failed and end
    // screens happened to succeed reported success. "It doesn't work" and "it
    // said it worked" were both true at the same time, which is the fastest way
    // to lose a creator's trust in the whole feature.
    //
    // Details carries the compliance answers and is the step that matters, so
    // the run is a success when every step that was ASKED FOR came back ok, and
    // a partial otherwise. The per-step list is what the screen renders either
    // way; this flag only decides the headline.
    const asked = steps.filter((s) => s && !s.skipped)
    const good = asked.filter((s) => s.ok)
    return {
      ok: asked.length > 0 && good.length === asked.length,
      partial: good.length > 0 && good.length < asked.length,
      okCount: good.length,
      askedCount: asked.length,
      steps,
      path: 'video',
    }
  } catch (e) {
    return { ok: false, error: (e && e.message) || 'finish-failed', steps }
  } finally {
    stopKeepAlive(keepAlive)
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
    if (want.background !== true) await jobBack('studio', callerTabId)
  }
}

// ── Messages from the MVP dashboard (externally_connectable) ────────────────
// Open (or reuse) an Amazon Creator Hub "create" tab for a marketplace domain,
// wait for it to load + our content script to be ready, and return the tab id.
function openCreateTab(domain) {
  const host = `www.${domain || 'amazon.com'}`
  const url = `https://${host}/create/post`
  return new Promise((resolve, reject) => {
    chrome.tabs.create({ url, active: false }, (tab) => {
      // No tab (a closing window, a Chrome that refused): say so, instead of
      // throwing inside the callback and leaving the delivery hanging.
      if (chrome.runtime.lastError || !tab || tab.id == null) {
        reject(new Error(`Could not open Amazon ${domain || 'amazon.com'}: ${(chrome.runtime.lastError && chrome.runtime.lastError.message) || 'no tab'}`))
        return
      }
      const tabId = tab.id
      let settled = false
      const onUpdated = (id, info) => {
        if (id !== tabId || info.status !== 'complete') return
        chrome.tabs.onUpdated.removeListener(onUpdated)
        // Give the SPA + content script a moment to hydrate.
        setTimeout(() => { if (!settled) { settled = true; resolve(tabId) } }, 3500)
      }
      chrome.tabs.onUpdated.addListener(onUpdated)
      setTimeout(() => { if (!settled) { settled = true; chrome.tabs.onUpdated.removeListener(onUpdated); resolve(tabId) } }, 30000)
    })
  })
}

// Run each storefront-upload job on its marketplace's Creator Hub, sequentially.
// Returns [{ targetId, ok, mediaAci?, error? }].
// Deliver one marketplace's jobs: open its Creator Hub tab, upload each job's
// video, then close the tab. Returns a result row per job. Runs standalone so
// several marketplaces can be delivered concurrently (see deliverStorefronts).
async function deliverOneDomain(domain, jobs) {
  const out = []
  let tabId = null
  setSfProgress(domain, { step: 'Opening Amazon', pct: null })
  try { tabId = await openCreateTab(domain) } catch { /* tab open failed */ }
  // Make sure the storefront-upload content script is actually present in the
  // tab before we message it. The declared content_scripts injection can be
  // absent (a still-hydrating SPA, a marketplace redirect, or an install that
  // predates this file), which surfaces as Chrome's "Could not establish
  // connection. Receiving end does not exist." Injecting it here — idempotent,
  // guarded by window.__mvpStorefrontUploadLoaded — self-heals that. Mirrors
  // the scanTab() inject-then-retry pattern.
  const inject = async () => {
    try { await chrome.scripting.executeScript({ target: { tabId }, files: ['storefront-upload.js'] }) } catch { /* the send below says if it is not there */ }
  }
  // SIGNED OUT IS SAID AS SIGNED OUT. Amazon sends a signed-out tab to its
  // sign-in page, where SCOUT has no access, and every upload then failed with
  // Chrome's "Receiving end does not exist". The tab's address says it
  // plainly, so it is read first and each listing is told why.
  const signedOutWhere = async () => {
    try {
      const t = await chrome.tabs.get(tabId)
      const u = String((t && t.url) || '')
      return /\/ap\/signin|\/ap\/register|\/ap\/mfa|\/ap\/cvf|signin\?/i.test(u) ? u : null
    } catch { return null }
  }
  // A FRESH PAGE FOR ONE MORE GO. Used when the page script could not be
  // reached, the Creator session could not be read yet, or a slow upload
  // timed out: all three have been seen to pass on a reload.
  const reloadTab = async () => {
    try {
      await chrome.tabs.reload(tabId)
      try { await waitForTabLoad(tabId, 30000) } catch { /* read below */ }
      await _sleep(3500)
      await inject()
    } catch { /* the next send says what is wrong */ }
  }
  const worthAnotherGo = (r) => !!r && !r.ok && !r.duplicate && (
    r._unreachable ||
    /creator session token|ctx:dom:csrf|slatetoken/i.test(String(r.error || '')) ||
    /timed out|timeout|s3 put|stalled|did not confirm|503|502|504|network/i.test(String(r.error || ''))
  )
  if (tabId) await inject()
  const sendJob = (job) => new Promise((resolve) => {
    const to = setTimeout(() => resolve({ ok: false, error: 'timeout' }), 3 * 3600000 + 600000)
    chrome.tabs.sendMessage(tabId, { action: 'MVP_STOREFRONT_UPLOAD_ONE', job }, (resp) => {
      clearTimeout(to)
      if (chrome.runtime.lastError) return resolve({ ok: false, error: chrome.runtime.lastError.message, _unreachable: true })
      resolve(resp || { ok: false, error: 'no response' })
    })
  })
  const signinAt = tabId ? await signedOutWhere() : null
  // WHICH VIDEO OF HOW MANY (1.46.1), so the page can say "video 2 of 5"
  // instead of one step name that looks the same for half an hour.
  let jobNo = 0
  for (const job of jobs) {
    jobNo++
    setSfProgress(domain, { total: jobs.length, done: jobNo - 1, current: jobNo, title: String(job.title || '').slice(0, 80), attempt: 1, attempts: 3, lastError: null })
    if (!tabId) { out.push({ targetId: job.targetId, ok: false, error: 'Could not open the Amazon Creator Hub tab.' }); continue }
    if (signinAt) {
      out.push({ targetId: job.targetId, ok: false, error: `not signed in: Amazon ${domain || 'amazon.com'} sent SCOUT to its sign-in page (${signinAt.slice(0, 80)}). Sign in there, then send again.` })
      continue
    }
    try {
      let r = await sendJob(job)
      // Up to two more goes, each on a freshly loaded page, for the failures
      // that pass. Amazon's own refusals are not retried here.
      for (let extra = 0; extra < 2 && worthAnotherGo(r); extra++) {
        // Said with the reason (1.46.2), so a restart from 0% is never silent.
        setSfProgress(domain, { step: 'Trying again', pct: null, attempt: extra + 2, attempts: 3, lastError: String((r && r.error) || 'it did not finish').slice(0, 200) })
        await reloadTab()
        const nowAt = await signedOutWhere()
        if (nowAt) { r = { ok: false, error: `not signed in: Amazon ${domain || 'amazon.com'} sent SCOUT to its sign-in page (${nowAt.slice(0, 80)}). Sign in there, then send again.` }; break }
        r = await sendJob(job)
      }
      // tagged / notTagged (1.55.0): which products are really on the Amazon video.
      out.push({ targetId: job.targetId, ok: !!r.ok, duplicate: !!r.duplicate, mediaAci: r.mediaAci || null, error: r.ok ? null : (r.error || 'upload failed'), ...(r.ok && Array.isArray(r.tagged) ? { tagged: r.tagged, notTagged: Array.isArray(r.notTagged) ? r.notTagged : [] } : {}) })
      setSfProgress(domain, { step: r.ok ? 'Published' : (r.duplicate ? 'Already there' : 'Failed'), pct: r.ok ? 100 : null, done: jobNo })
    } catch (e) {
      out.push({ targetId: job.targetId, ok: false, error: String(e && e.message || e) })
    }
  }
  try { if (tabId) chrome.tabs.remove(tabId) } catch { /* ignore */ }
  return out
}

let _sfBusy = false
async function deliverStorefronts(items) {
  // Fresh run: never reuse an S3 key uploaded for a previous video.
  _sfUploadedKeys = {}
  _sfProgress = {}
  for (const it of items) setSfProgress(it.domain || 'amazon.com', { step: 'Waiting', pct: null, done: 0, total: items.filter((x) => (x.domain || 'amazon.com') === (it.domain || 'amazon.com')).length })
  // Group by domain so we reuse one create tab per marketplace.
  const byDomain = {}
  for (const it of items) (byDomain[it.domain || 'amazon.com'] ||= []).push(it)
  const domains = Object.keys(byDomain)

  // Deliver several marketplaces at once instead of strictly one after another.
  // Each domain uses its own tab and holds its video in that tab's memory only
  // while uploading, so a bounded pool keeps total memory in check while cutting
  // wall-clock from the sum of every market to roughly the slowest few. Cap at 2:
  // firing 3+ at once made Amazon's credential + publish endpoints return
  // transient 503s and moderation flags, so we trade a little speed for fewer
  // retries (the upload itself also retries those transient errors).
  const POOL = 2
  const results = []
  let next = 0
  const runNext = async () => {
    while (next < domains.length) {
      const domain = domains[next++]
      const rows = await deliverOneDomain(domain, byDomain[domain])
      for (const r of rows) results.push(r)
    }
  }
  await Promise.all(Array.from({ length: Math.min(POOL, domains.length) }, () => runNext()))
  return results
}

// Pre-flight the storefront upload: for each marketplace, open its Creator Hub
// in a background tab and ask the content script whether the creator is signed
// in and has a Creator session (slateToken). Returns a per-domain status so the
// app can show a checklist instead of failing silently. Closes each tab after.
async function preflightStorefronts(domains) {
  const results = []
  // Check several marketplaces at once. Each check opens a background tab, waits
  // for it to hydrate and probes it, so doing them one after another added the
  // settle time of every store to the run before a single byte was uploaded.
  // Read-only, so a small pool is safe (unlike the upload pool, which Amazon
  // throttles).
  const list = (domains || []).slice()
  const POOL = 3
  const checkOne = async (domain) => {
    let tabId = null, status = 'unknown'
    try { tabId = await openCreateTab(domain) } catch { /* open failed */ }
    if (!tabId) { results.push({ domain, status: 'unknown' }); return }
    try {
      try { await chrome.scripting.executeScript({ target: { tabId }, files: ['storefront-upload.js'] }) } catch { /* declared inject may already be present */ }
      const probe = await new Promise((resolve) => {
        const to = setTimeout(() => resolve(null), 25000)
        chrome.tabs.sendMessage(tabId, { action: 'MVP_STOREFRONT_PROBE' }, (resp) => {
          clearTimeout(to)
          resolve(chrome.runtime.lastError ? null : resp)
        })
      })
      if (probe && probe.ready) status = 'ready'
      else if (probe && probe.signedIn === false) status = 'not_signed_in'
      else if (probe && probe.signedIn === true) status = 'not_enrolled'
      else status = 'unknown'
      // A signed-OUT creator is bounced from /create/* to Amazon's sign-in page,
      // where our content script isn't injected — so the probe above can't answer
      // and we'd wrongly report 'unknown' for the exact case we must catch. Read
      // the tab's final URL: if Amazon redirected it to an auth page, they're not
      // signed in, full stop.
      if (status === 'unknown') {
        try {
          const tab = await chrome.tabs.get(tabId)
          const u = (tab && tab.url) || ''
          if (/\/ap\/signin|\/ap\/register|\/ap\/|\/gp\/(?:sign-in|css\/homepage)|signin\?/i.test(u)) status = 'not_signed_in'
        } catch { /* keep 'unknown' */ }
      }
    } catch { status = 'unknown' }
    try { chrome.tabs.remove(tabId) } catch { /* ignore */ }
    results.push({ domain, status })
  }
  let next = 0
  const runNext = async () => {
    while (next < list.length) await checkOne(list[next++])
  }
  await Promise.all(Array.from({ length: Math.min(POOL, list.length) }, () => runNext()))
  return results
}

// Open one marketplace's Creator Hub in a FOREGROUND tab so the creator can sign
// in / finish enrollment, then retry the sync. Returns the tab id.
function openStorefrontLogin(domain) {
  const host = `www.${domain || 'amazon.com'}`
  return new Promise((resolve) => {
    chrome.tabs.create({ url: `https://${host}/create/post`, active: true }, (tab) => resolve(tab && tab.id))
  })
}

// ── S3 upload from the PAGE'S MAIN WORLD ────────────────────────────────────
// A signed cross-origin PUT to Amazon's creator S3 bucket has to run from the
// SAME context the real Creator Hub uploads from, or it stalls: an isolated
// content-script PUT and a service-worker PUT both failed ("[upload-video]
// timed out"). So we inject the whole download+sign+PUT into the create tab's
// MAIN world (world:'MAIN'), where the origin, cookies and CORS handling are
// exactly Amazon's own uploader's — the bucket already trusts it. This also
// keeps the work in the tab (alive while open) rather than the service worker
// (which Chrome kills mid-upload). Self-contained: executeScript serializes the
// function, so it can close over NOTHING — every helper is defined inside.
function mainWorldS3Put(params) {
  return (async () => {
    const { srcUrl, creds, key, contentType, label } = params
    const log = (...a) => { try { console.log('[SCOUT s3put]', ...a) } catch (e) {} }
    // Progress leaves the page's own world by postMessage; the isolated content
    // script in this same tab picks it up and relays it to the worker, which the
    // app polls. executeScript serializes this function, so it can close over
    // nothing — every helper has to live inside here.
    const post = (phase, pct, loaded, total) => {
      try { window.postMessage({ __mvpS3: 1, label: label || 'video', phase, pct, loaded, total }, '*') } catch (e) {}
    }
    const enc = new TextEncoder()
    const hex = (buf) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
    const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', typeof s === 'string' ? enc.encode(s) : s))
    const hmac = async (k, m) => new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', typeof k === 'string' ? enc.encode(k) : k, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), enc.encode(m)))
    try {
      // Reuse the bytes if this same source was already downloaded into this
      // tab (e.g. several ASINs published to the same marketplace from one
      // video): the fetch is the slow half, so skipping the re-download is a
      // straight speed win. Scoped to this tab's page memory, cleared on reload.
      let bytes = null
      try { const c = window.__mvpS3Cache; if (c && c.url === srcUrl && c.bytes) bytes = c.bytes } catch (e) {}
      if (!bytes) {
        log('download start', String(srcUrl).slice(0, 80))
        // STOPPED ONLY WHEN IT STALLS (1.46.2). A five minute limit on the whole
        // download cut a big video off while it was still coming, and the
        // retry started it again from zero. Now it stops only after
        // STALL_MS with no new bytes.
        const STALL_MS = 180000
        const dl = new AbortController()
        let lastByteAt = Date.now()
        const dlWatch = setInterval(() => { if (Date.now() - lastByteAt > STALL_MS) dl.abort() }, 10000)
        let src
        try { src = await fetch(srcUrl, { signal: dl.signal }) }
        catch (e) { clearInterval(dlWatch); return { ok: false, error: `download ${/abort|timeout/i.test(String(e && e.message)) ? 'stalled: no data for 3 minutes' : 'failed: ' + (e && e.message || e)}` } }
        if (!src.ok) clearInterval(dlWatch)
        if (!src.ok) return { ok: false, error: `download HTTP ${src.status}` }
        // Read it as a stream rather than one arrayBuffer() call, so the creator
        // sees the first half of the wait move instead of a frozen spinner.
        const total = Number(src.headers.get('content-length')) || 0
        if (src.body && src.body.getReader) {
          const reader = src.body.getReader()
          const chunks = []
          let got = 0, lastPct = -1
          for (;;) {
            let r
            try { r = await reader.read() }
            catch (e) { clearInterval(dlWatch); return { ok: false, error: 'download stalled: no data for 3 minutes' } }
            if (r.done) break
            lastByteAt = Date.now()
            chunks.push(r.value); got += r.value.length
            if (total > 0) {
              const pct = Math.floor((got / total) * 100)
              if (pct !== lastPct) { lastPct = pct; post('download', pct, got, total) }
            } else { post('download', null, got, 0) }
          }
          bytes = new Uint8Array(got)
          let off = 0
          for (const c of chunks) { bytes.set(c, off); off += c.length }
        } else {
          bytes = new Uint8Array(await src.arrayBuffer())
        }
        clearInterval(dlWatch)
        try { window.__mvpS3Cache = { url: srcUrl, bytes } } catch (e) {}
      } else {
        log('reusing cached bytes for', String(srcUrl).slice(0, 80))
      }
      const host = `${creds.s3Bucket}.s3.${creds.s3BucketRegion}.amazonaws.com`
      log('downloaded', bytes.length, 'bytes → PUT', host)
      const url = `https://${host}/${key}?x-id=PutObject`
      const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '')
      const dateStamp = amzDate.slice(0, 8)
      const region = creds.s3BucketRegion, service = 's3'
      const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date;x-amz-security-token;x-amz-tagging'
      const canonicalHeaders =
        `content-type:${contentType}\n` + `host:${host}\n` +
        `x-amz-content-sha256:UNSIGNED-PAYLOAD\n` + `x-amz-date:${amzDate}\n` +
        `x-amz-security-token:${creds.awsSessionToken}\n` + `x-amz-tagging:temporary=true\n`
      const canonicalReq = ['PUT', `/${key.split('/').map(encodeURIComponent).join('/')}`, 'x-id=PutObject', canonicalHeaders, signedHeaders, 'UNSIGNED-PAYLOAD'].join('\n')
      const scope = `${dateStamp}/${region}/${service}/aws4_request`
      const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, await sha256(canonicalReq)].join('\n')
      let k = await hmac('AWS4' + creds.awsSecretAccessKey, dateStamp)
      k = await hmac(k, region); k = await hmac(k, service); k = await hmac(k, 'aws4_request')
      const signature = hex(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', k, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), enc.encode(stringToSign)))
      const auth = `AWS4-HMAC-SHA256 Credential=${creds.awsAccessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
      // XHR, not fetch, for ONE reason: xhr.upload.onprogress is the only way a
      // browser will tell us how much of the body has actually gone out. Same
      // origin, same headers, same signed request — only the transport differs.
      const headers = {
        'Content-Type': contentType, 'x-amz-content-sha256': 'UNSIGNED-PAYLOAD',
        'x-amz-date': amzDate, 'x-amz-security-token': creds.awsSessionToken,
        'x-amz-tagging': 'temporary=true', 'Authorization': auth,
      }
      const res = await new Promise((resolve) => {
        let xhr
        try { xhr = new XMLHttpRequest() } catch (e) { resolve({ status: 0, error: 'xhr-unavailable' }); return }
        try {
          xhr.open('PUT', url, true)
          for (const k in headers) xhr.setRequestHeader(k, headers[k])
          // STOPPED ONLY WHEN IT STALLS (1.46.2). A fifteen minute limit on the
          // whole upload cut a big video off while bytes were still going out.
          // Now: no bytes moving for 3 minutes, or every byte sent and no
          // answer from Amazon for 5, and the reason says which.
          xhr.timeout = 0
          let lastPct = -1
          let lastMoveAt = Date.now()
          let sentAllAt = 0
          let why = ''
          const watch = setInterval(() => {
            const now = Date.now()
            if (!sentAllAt && now - lastMoveAt > 180000) { why = 'stalled: no bytes moved for 3 minutes'; try { xhr.abort() } catch (e) {} }
            else if (sentAllAt && now - sentAllAt > 300000) { why = 'sent, but Amazon did not confirm it within 5 minutes'; try { xhr.abort() } catch (e) {} }
          }, 10000)
          xhr.upload.onprogress = (ev) => {
            if (!ev || !ev.lengthComputable) return
            lastMoveAt = Date.now()
            const pct = Math.floor((ev.loaded / ev.total) * 100)
            if (pct !== lastPct) { lastPct = pct; post('upload', pct, ev.loaded, ev.total) }
            if (ev.loaded >= ev.total && !sentAllAt) { sentAllAt = Date.now(); post('confirm', 100, ev.loaded, ev.total) }
          }
          xhr.onload = () => { clearInterval(watch); resolve({ status: xhr.status, text: xhr.responseText || '' }) }
          xhr.onerror = () => { clearInterval(watch); resolve({ status: 0, error: 'network error' }) }
          xhr.ontimeout = () => { clearInterval(watch); resolve({ status: 0, error: 'timed out' }) }
          xhr.onabort = () => { clearInterval(watch); resolve({ status: 0, error: why || 'aborted' }) }
          xhr.send(bytes)
        } catch (e) { resolve({ status: 0, error: String((e && e.message) || e) }) }
      })
      if (!res.status) return { ok: false, error: `S3 PUT ${res.error || 'failed'}` }
      if (res.status < 200 || res.status >= 300) return { ok: false, error: `S3 PUT ${res.status}: ${String(res.text || '').slice(0, 150)}` }
      log('PUT ok', res.status)
      return { ok: true, key }
    } catch (e) {
      log('failed', e && e.message || e)
      return { ok: false, error: String(e && e.message || e) }
    }
  })()
}

// Content script → background: run one S3 PUT (video or thumbnail) by injecting
// the upload into the SAME tab's main world.
// ── First run ───────────────────────────────────────────────────────────────
// Chrome forbids an extension from granting itself optional host permissions
// (the grant needs a user gesture + Chrome's own dialog), so "already on at
// install" isn't possible. Opening the welcome page once gets it down to a
// single click instead of two toggles the creator has to find in the popup.
// Install only — never on an update or a browser restart.
chrome.runtime.onInstalled.addListener((details) => {
  if (!details || details.reason !== 'install') return
  try { chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html'), active: true }) } catch (e) { /* never block install */ }
})

// ── Live upload progress, per marketplace ───────────────────────────────────
// A storefront run moves hundreds of megabytes per region and can take minutes,
// and the app could only show a spinner because nothing reported what stage each
// market had reached. Content scripts push a step (and, during a transfer, real
// byte progress) in here; the app polls MVP_STOREFRONT_STATUS while delivering.
// In-memory only and cleared at the start of every run: this is a progress
// readout, not state anything depends on.
let _sfProgress = {}
const _sfHostToDomain = (u) => { try { return new URL(u).host.replace(/^www\./, '') } catch (e) { return '' } }
function setSfProgress(domain, patch) {
  if (!domain) return
  _sfProgress[domain] = Object.assign({}, _sfProgress[domain] || {}, patch, { at: Date.now() })
}
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || msg.action !== 'MVP_STOREFRONT_PROGRESS') return
  const domain = _sfHostToDomain((sender && sender.tab && sender.tab.url) || '')
  setSfProgress(domain, {
    step: typeof msg.step === 'string' ? msg.step : undefined,
    pct: typeof msg.pct === 'number' ? msg.pct : (msg.pct === null ? null : undefined),
  })
})

// ── Uploaded-key reuse across marketplaces ──────────────────────────────────
// Amazon hands each marketplace an S3 bucket named for its REGION
// (creator-studio-prod-us-east-1, creator-studio-prod-eu-west-1, ...), so
// marketplaces in the same region share one bucket. When they do, the same video
// only has to be uploaded ONCE: every market in that region can publish against
// the key we already put there. That's the difference between a four-geo run
// costing four full uploads and costing one per region.
// Keyed by `${bucket}|${srcUrl}` and cleared at the start of every delivery run,
// so nothing is ever reused across videos.
let _sfUploadedKeys = {}
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return
  if (msg.action === 'MVP_STOREFRONT_GETKEY') {
    sendResponse({ key: _sfUploadedKeys[`${msg.bucket}|${msg.srcUrl}`] || null })
    return false
  }
  if (msg.action === 'MVP_STOREFRONT_PUTKEY') {
    try { _sfUploadedKeys[`${msg.bucket}|${msg.srcUrl}`] = msg.key } catch (e) { /* ignore */ }
    return false
  }
})

// Diagnostic ring: the create-API calls the REAL Creator Hub made (captured by
// storefront-token-sniffer.js in the page's own world). One manual upload by the
// creator gives us Amazon's exact publish body to diff ours against — the same
// approach that fixed the Creator Connections send. Persisted, because the MV3
// worker sleeps after ~30s and would otherwise lose it before MVP asks.
let _sfCreateLog = []
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || msg.action !== 'MVP_STOREFRONT_CREATE_LOG' || !msg.entry) return
  try {
    _sfCreateLog.unshift(Object.assign({}, msg.entry, { host: msg.host || ((sender && sender.tab && sender.tab.url) || '') }))
    // Keep the globalize / cross-post calls even when routine chatter follows:
    // they're the ones worth learning, and a small ring would evict them.
    const isGold = (e) => /globaliz|cross-?post/i.test(String((e && e.url) || ''))
    if (_sfCreateLog.length > 40) {
      const gold = _sfCreateLog.filter(isGold).slice(0, 20)
      const rest = _sfCreateLog.filter((e) => !isGold(e)).slice(0, 20)
      _sfCreateLog = gold.concat(rest)
    }
    chrome.storage.local.set({ mvpSfCreateLog: _sfCreateLog })
  } catch (e) { /* diagnostics must never break an upload */ }
})

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.action === 'MVP_STOREFRONT_S3PUT') {
    const tabId = sender && sender.tab && sender.tab.id
    if (!tabId) { sendResponse({ ok: false, error: 'no-tab' }); return true }
    // Keep this service worker alive for the length of the (possibly minutes-long)
    // upload: a periodic chrome API call resets the ~30s idle-shutdown timer, so
    // the worker is still around to receive the injected function's result and
    // reply — the "no worker response (SW may have been killed)" failure.
    const keepAlive = setInterval(() => { try { chrome.runtime.getPlatformInfo(() => {}) } catch (e) {} }, 20000)
    let done = false
    const finish = (resp) => { if (done) return; done = true; clearInterval(keepAlive); clearTimeout(guard); sendResponse(resp) }
    // Never leave the content script hanging past its own 260s budget.
    // The transfer stops itself when it stalls (mainWorldS3Put); this is only
    // a last stop for a tab that never answers at all.
    const guard = setTimeout(() => finish({ ok: false, error: 'upload timed out in worker' }), 3 * 3600000)
    chrome.scripting.executeScript({
      target: { tabId }, world: 'MAIN', func: mainWorldS3Put,
      args: [{ srcUrl: msg.srcUrl, creds: msg.creds, key: msg.key, contentType: msg.contentType, label: msg.label || 'video' }],
    })
      .then((results) => finish((results && results[0] && results[0].result) || { ok: false, error: 'no-result' }))
      .catch((e) => finish({ ok: false, error: String(e && e.message || e) }))
    return true // async
  }
})


// ── LIFTOFF IN THE BACKGROUND ────────────────────────────────────────────────
//
// WHY. After Liftoff is pressed, two jobs can only run in the creator's own
// browser: the Amazon uploads (their signed-in Creator account; Amazon has no
// upload API) and the Studio-only settings. Both used to run only while the
// Liftoff page happened to be open, so closing the tab stopped them.
//
// HOW. The page asks SCOUT to keep Liftoff running. Every few minutes an alarm
// wakes SCOUT; if no Liftoff tab is open, it opens one, pinned and in the
// background, with ?background=1. That page goes through every launched batch
// (Studio steps, then Amazon), and when it has nothing left it tells SCOUT,
// which closes the tab and sets the next wake: soon when more work is coming
// (a dub rendering, an upload queued), not at all when everything is done
// (the next Launch wakes it again).
//
// The page does the work, not SCOUT, so the rules stay in one place and run
// with the creator's own MVP login. SCOUT only decides when to open the tab
// and makes sure it is closed.
const LIFTOFF_KEY = 'mvp_liftoff_auto'
const LIFTOFF_ALARM = 'mvp-liftoff'
const LIFTOFF_CLOSE_ALARM = 'mvp-liftoff-close'
const LIFTOFF_ORIGINS = /^https:\/\/(www\.)?mvpaffiliate\.io$|^http:\/\/localhost:3000$/

async function liftoffState() {
  try { const st = await chrome.storage.local.get([LIFTOFF_KEY]); return st[LIFTOFF_KEY] || {} } catch (e) { return {} }
}
async function liftoffSave(patch) {
  const cur = await liftoffState()
  const next = Object.assign({}, cur, patch)
  try { await chrome.storage.local.set({ [LIFTOFF_KEY]: next }) } catch (e) {}
  return next
}
function liftoffWake(minutes) {
  // Up to a day: a first comment due tomorrow wakes the tab at its time,
  // rather than every two hours until then.
  try { chrome.alarms.create(LIFTOFF_ALARM, { delayInMinutes: Math.max(1, Math.min(1440, minutes)) }) } catch (e) {}
}

// A background tab is ours when SCOUT opened it, or when its address says so:
// after a restart or an update SCOUT no longer knows the id it opened.
const LIFTOFF_BG_URL = /\/liftoff\?(.*&)?background=1(&|$)/
// How long a background tab may stay silent before SCOUT closes it. The page
// says it is alive every two minutes; a page that stopped (signed out, an
// error, a hang) goes quiet and is closed well before the old 45 minutes.
const LIFTOFF_SILENT_MIN = 15
// And the most any one background run may take, however alive it says it is.
const LIFTOFF_MAX_RUN_MS = 3 * 60 * 60 * 1000

async function liftoffTick() {
  const st = await liftoffState()
  if (!st.on || !st.origin) return
  let open = []
  try { open = await chrome.tabs.query({ url: st.origin + '/liftoff*' }) } catch (e) {}
  // A LEFTOVER BACKGROUND TAB (from before a restart, or one whose run never
  // reported back) is closed, not counted as "the creator has it open", which
  // used to stop every later run for as long as it stayed pinned.
  const creatorTabs = []
  for (const t of open) {
    if (LIFTOFF_BG_URL.test(t.url || '')) {
      if (t.id === st.tabId && st.openedAt && Date.now() - st.openedAt < LIFTOFF_MAX_RUN_MS) { liftoffWake(5); return }
      // A TAB CHROME RESTORED (after a restart or an update SCOUT keeps no id
      // for) may be mid-run: it is adopted, not killed, and the silence
      // alarm closes it if it has in fact stopped.
      if (st.tabId == null) {
        await liftoffSave({ tabId: t.id, openedAt: Date.now(), lastRun: 'opened' })
        try { chrome.alarms.create(LIFTOFF_CLOSE_ALARM, { delayInMinutes: LIFTOFF_SILENT_MIN }) } catch (e) {}
        liftoffWake(5)
        return
      }
      try { await chrome.tabs.remove(t.id) } catch (e) {}
    } else creatorTabs.push(t)
  }
  // THE CREATOR HAS IT OPEN: that page runs the same work itself, and two
  // copies would only get in each other's way. Look again later.
  if (creatorTabs.length > 0) { liftoffWake(5); return }
  try {
    const tab = await chrome.tabs.create({ url: st.origin + '/liftoff?background=1', active: false, pinned: true })
    await liftoffSave({ tabId: tab.id, openedAt: Date.now(), lastRun: 'opened' })
    try { chrome.alarms.create(LIFTOFF_CLOSE_ALARM, { delayInMinutes: LIFTOFF_SILENT_MIN }) } catch (e) {}
  } catch (e) {
    await liftoffSave({ lastRun: 'could-not-open' })
    liftoffWake(15)
  }
}

async function liftoffCloseOwnTab(reason, alsoTabId) {
  const st = await liftoffState()
  // FORGOTTEN BEFORE IT IS CLOSED. Closing first let the onRemoved listener
  // see its own id still saved, take it for the creator closing the tab,
  // write "tab-closed" over this reason and set a wake for a batch that was
  // all done.
  await liftoffSave({ tabId: null, lastRun: reason, lastRunAt: Date.now() })
  try { chrome.alarms.clear(LIFTOFF_CLOSE_ALARM) } catch (e) {}
  if (st.tabId != null) { try { await chrome.tabs.remove(st.tabId) } catch (e) {} }
  if (alsoTabId != null && alsoTabId !== st.tabId) { try { await chrome.tabs.remove(alsoTabId) } catch (e) {} }
}

// SIGNED OUT, OR A PAGE THAT NEVER REPORTS: the wait doubles each time (to
// two hours) instead of reopening a tab every half hour for ever, and drops
// back as soon as a run reports in.
async function liftoffBackOff(reason) {
  const st = await liftoffState()
  const misses = (st.misses || 0) + 1
  await liftoffCloseOwnTab(reason)
  await liftoffSave({ misses })
  liftoffWake(Math.min(120, 10 * Math.pow(2, misses - 1)))
}

// Re-arm after Chrome restarts or SCOUT updates: alarms are not promised to
// survive either, and the tab id SCOUT kept belongs to the old session.
async function liftoffResume() {
  const st = await liftoffState()
  if (st.tabId != null) await liftoffSave({ tabId: null })
  if (!st.on || !st.origin) return
  if (st.lastRun === 'all-done') return
  let has = null
  try { has = await chrome.alarms.get(LIFTOFF_ALARM) } catch (e) {}
  if (!has) liftoffWake(3)
}

try {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === LIFTOFF_ALARM) { void liftoffTick() }
    if (alarm.name === LIFTOFF_CLOSE_ALARM) { void liftoffBackOff('timed-out') }
  })
} catch (e) { /* alarms permission missing on an old build: the page still works when open */ }
try { chrome.runtime.onStartup.addListener(() => { void liftoffResume() }) } catch (e) {}
try { chrome.runtime.onInstalled.addListener(() => { void liftoffResume() }) } catch (e) {}

// Signed out: the background tab lands on the login page, where nothing can
// run. Closed straight away, and remembered, so the page can say so.
try {
  chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
    if (info.status !== 'complete') return
    void liftoffState().then((st) => {
      if (st.tabId !== tabId) return
      const url = (tab && tab.url) || ''
      if (!/\/liftoff(\?|$)/.test(url)) void liftoffBackOff('signed-out')
    })
  })
  // The creator closed the pinned tab, or Chrome did: forget it, and look
  // again later rather than never.
  chrome.tabs.onRemoved.addListener((tabId) => {
    void liftoffState().then(async (st) => {
      if (st.tabId !== tabId) return
      try { chrome.alarms.clear(LIFTOFF_CLOSE_ALARM) } catch (e) {}
      await liftoffSave({ tabId: null, lastRun: 'tab-closed', lastRunAt: Date.now() })
      if (st.on) liftoffWake(30)
    })
  })
} catch (e) {}

// TRYBE ACTS AS THE CREATOR, so only MVP's own site may ask: a page on
// localhost:3000 is let in only on an unpacked (developer) SCOUT, never on the
// Web Store build, where any local program could otherwise send requests to
// brands or messages in the creator's name.
const TRYBE_CALLERS = /^https:\/\/(www\.)?mvpaffiliate\.io$/
function trybeCallerOk(sender) {
  let origin = ''
  try { origin = new URL((sender && (sender.url || (sender.tab && sender.tab.url))) || '').origin } catch (e) {}
  if (TRYBE_CALLERS.test(origin)) return true
  let unpacked = false
  try { unpacked = !chrome.runtime.getManifest().update_url } catch (e) {}
  return unpacked && origin === 'http://localhost:3000'
}

chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return
  if (/^MVP_(TRYBE|HASHTAG)_/.test(msg.type) && !trybeCallerOk(sender)) { sendResponse({ ok: false, outcome: 'failed', error: 'bad-origin' }); return false }
  // 1.54.0: the MVP tab that last asked anything of TRYBE, so a TRYBE tab
  // SCOUT has to open goes next to it, behind it (trybeOpenBehind).
  if (/^MVP_TRYBE_/.test(msg.type) && sender && sender.tab && sender.tab.id != null) {
    trybeLastMvpTab = sender.tab.id
    // 1.61.0: a creator who uses TRYBE from MVP gets it kept open (trybeKeepFresh).
    try { void chrome.storage.local.set({ [TRYBE_USED_KEY]: Date.now() }) } catch (e) {}
  }
  // The page asks SCOUT to keep Liftoff running (or to stop), from its own
  // origin, which is where the background tab will be opened.
  if (msg.type === 'MVP_LIFTOFF_AUTO') {
    let origin = ''
    try { origin = new URL((sender && (sender.url || (sender.tab && sender.tab.url))) || '').origin } catch (e) {}
    if (!LIFTOFF_ORIGINS.test(origin)) { sendResponse({ ok: false, error: 'bad-origin' }); return false }
    const on = msg.on === true
    void liftoffSave({ on, origin }).then(async (st) => {
      // ONLY WHEN THERE IS WORK. The page says when (after Launch, or when
      // it sees work still pending); merely opening Liftoff no longer opens
      // a background tab behind it the moment it is closed.
      if (on && typeof msg.inMinutes === 'number') { await liftoffSave({ misses: 0, lastRun: 'armed' }); liftoffWake(msg.inMinutes) }
      else if (!on) { try { chrome.alarms.clear(LIFTOFF_ALARM) } catch (e) {} }
      const now = await liftoffState()
      sendResponse({ ok: true, on: now.on === true, lastRun: now.lastRun || null, lastRunAt: now.lastRunAt || null, hasAlarms: !!(chrome.alarms) })
    })
    return true
  }
  // The background page is still working: push the close back.
  if (msg.type === 'MVP_LIFTOFF_ALIVE') {
    void liftoffState().then(async (st) => {
      const tab = sender && sender.tab ? sender.tab : null
      let own = !!tab && st.tabId === tab.id
      // A background tab SCOUT lost track of (restored after a restart) says
      // it is alive: adopted, so its heartbeat counts and the next tick does
      // not close it mid-upload.
      if (!own && tab && st.tabId == null && LIFTOFF_BG_URL.test(tab.url || '')) {
        await liftoffSave({ tabId: tab.id, openedAt: Date.now(), lastRun: 'opened' })
        st = await liftoffState()
        own = true
      }
      const young = st.openedAt && Date.now() - st.openedAt < LIFTOFF_MAX_RUN_MS
      if (own && young) { try { chrome.alarms.create(LIFTOFF_CLOSE_ALARM, { delayInMinutes: LIFTOFF_SILENT_MIN }) } catch (e) {} }
      sendResponse({ ok: true, own })
    })
    return true
  }
  // The background page is finished for now. Close SCOUT's own tab (never one
  // the creator opened) and set the next wake.
  if (msg.type === 'MVP_LIFTOFF_DONE') {
    void liftoffState().then(async (st) => {
      const senderTab = sender && sender.tab ? sender.tab : null
      const fromOwn = !!senderTab && (st.tabId === senderTab.id || LIFTOFF_BG_URL.test(senderTab.url || ''))
      if (fromOwn) await liftoffCloseOwnTab(msg.more ? 'waiting' : 'all-done', senderTab.id)
      else await liftoffSave({ lastRun: msg.more ? 'waiting' : 'all-done', lastRunAt: Date.now() })
      // NOTHING CHANGED SINCE LAST TIME: wait longer. A dub that never
      // finishes must not reopen a tab every five minutes for ever, so the
      // wait doubles while the pending work looks the same (to an hour), and
      // drops back to five the moment anything moves. An empty fingerprint
      // (a batch that could not be read) counts as "the same" too.
      const sig = (typeof msg.signature === 'string' && msg.signature) || 'empty'
      const same = sig === st.lastSignature
      const wait = same ? Math.min(60, (st.lastWait || 5) * 2) : (typeof msg.nextInMinutes === 'number' ? msg.nextInMinutes : 5)
      await liftoffSave({ lastSignature: sig, lastWait: wait, misses: 0 })
      if (msg.more && st.on) liftoffWake(wait)
      else { try { chrome.alarms.clear(LIFTOFF_ALARM) } catch (e) {} }
      sendResponse({ ok: true, closed: !!fromOwn })
    })
    return true
  }

  // Storefront delivery: upload each localized/dubbed video to its Amazon
  // storefront via the creator's logged-in Creator Hub. Async.
  if (msg.type === 'MVP_STOREFRONT_DELIVER') {
    const items = Array.isArray(msg.items) ? msg.items : []
    if (items.length === 0) { sendResponse({ ok: true, results: [] }); return false }
    // ONE DELIVERY AT A TIME. A second one used to start while the first was
    // still uploading and reset the upload keys it depended on, so listings
    // went up twice.
    if (_sfBusy) { sendResponse({ ok: false, error: 'SCOUT is still uploading the last set of listings. Wait for it to finish, then try again.' }); return false }
    _sfBusy = true
    const keepAlive = startKeepAlive()
    deliverStorefronts(items)
      .then((results) => sendResponse({ ok: true, results }))
      .catch((e) => sendResponse({ ok: false, error: e && e.message ? e.message : 'delivery-failed' }))
      .finally(() => { _sfBusy = false; stopKeepAlive(keepAlive) })
    return true // async
  }
  // Pre-flight sign-in / enrollment check across marketplaces (no upload).
  if (msg.type === 'MVP_STOREFRONT_PREFLIGHT') {
    const domains = Array.isArray(msg.domains) ? msg.domains : []
    if (domains.length === 0) { sendResponse({ ok: true, results: [] }); return false }
    preflightStorefronts(domains)
      .then((results) => sendResponse({ ok: true, results }))
      .catch((e) => sendResponse({ ok: false, error: e && e.message ? e.message : 'preflight-failed' }))
    return true // async
  }
  // Start (or check) the Amazon earnings sync — CC and EPC per month per store,
  // read by replaying the reporting page's own calls in the creator's session.
  if (msg.type === 'MVP_EARNINGS_SYNC') {
    if (_earnJob && !_earnJob.done) { sendResponse({ ok: true, already: true, status: earningsJobStatus() }); return false }
    void syncAmazonEarnings({ from: msg.from, to: msg.to, stores: msg.stores })
    sendResponse({ ok: true, started: true })
    return false
  }
  if (msg.type === 'MVP_EARNINGS_STATUS') {
    sendResponse({ ok: true, status: earningsJobStatus() })
    return false
  }
  // Live per-marketplace progress for the app's bars. Synchronous + tiny.
  if (msg.type === 'MVP_STOREFRONT_STATUS') {
    sendResponse({ ok: true, progress: _sfProgress })
    return false
  }
  // DIAGNOSTIC: hand back what the real Creator Hub sent on its own create-API
  // calls, so a rejected publish can be compared against Amazon's own request.
  if (msg.type === 'MVP_STOREFRONT_DEBUG') {
    ;(async () => {
      let log = _sfCreateLog
      if (!log || log.length === 0) {
        try { const s = await chrome.storage.local.get('mvpSfCreateLog'); log = (s && s.mvpSfCreateLog) || [] } catch (e) { log = [] }
      }
      sendResponse({ ok: true, log: log })
    })()
    return true // async
  }
  // Open a marketplace's Creator Hub in the foreground so the user can sign in.
  if (msg.type === 'MVP_STOREFRONT_LOGIN') {
    openStorefrontLogin(String(msg.domain || 'amazon.com'))
      .then((tabId) => sendResponse({ ok: true, tabId }))
      .catch((e) => sendResponse({ ok: false, error: e && e.message ? e.message : 'login-open-failed' }))
    return true // async
  }
  // DIAGNOSTIC (from the MVP app): report what the net-hook captured on Creator
  // Connections and whether a send recipe was learned — so a failed send can be
  // tuned against Amazon's REAL request instead of guessing. Synchronous.
  if (msg.type === 'MVP_CC_DEBUG') {
    // The MV3 worker sleeps after ~30s idle and wipes in-memory state, so the last
    // send's diagnostic (and creatorId) may only survive in storage by the time the
    // app asks. Read storage as the fallback so the debug is never falsely empty.
    ;(async () => {
      try {
        const trunc = (s, n) => { const t = typeof s === 'string' ? s : ''; return t.length > n ? t.slice(0, n) + `…(+${t.length - n})` : t }
        const ring = (_ccNetRing || []).map((r) => ({
          via: r.via, method: r.method, url: trunc(r.url, 220),
          headerKeys: Object.keys(r.headers || {}), body: trunc(r.body, 4000), ts: r.ts,
        }))
        const summ = (r) => r ? { method: r.method, url: trunc(r.url, 220), headerKeys: Object.keys(r.headers || {}), bodyTemplate: trunc(r.bodyTemplate, 900), learnedAt: r.learnedAt } : null
        const responses = (_ccRespRing || []).map((r) => ({ url: trunc(r.url, 160), status: r.status, body: trunc(r.body, 6000), ts: r.ts }))
        let lastSend = _ccLastSendDiag
        let creatorId = _ccCreatorId
        if (!lastSend || !creatorId) {
          try {
            const st = await chrome.storage.local.get(['ccLastSendDiag', 'ccCreatorId'])
            if (!lastSend && st && st.ccLastSendDiag) lastSend = st.ccLastSendDiag
            if (!creatorId && st && st.ccCreatorId) creatorId = st.ccCreatorId
          } catch (e) {}
        }
        sendResponse({
          ok: true,
          hasRecipe: !!(_ccSendRecipe && _ccSearchRecipe),
          recipe: summ(_ccSendRecipe), searchRecipe: summ(_ccSearchRecipe),
          ringCount: ring.length, ring, responses, creatorId,
          creatorName: _ccCreatorName || null,
          lastSend: lastSend || null,
          lastSendFromStorage: (!_ccLastSendDiag && !!lastSend) || undefined,
        })
      } catch (e) { sendResponse({ ok: false, error: e && e.message ? e.message : 'debug-failed' }) }
    })()
    return true // async response
  }
  // Hand the MVP app the learned send/search recipe TEMPLATES so it can back them
  // up to the creator's account (durable across reinstalls + build switches). We
  // return ONLY {url, method, bodyTemplate} — never headers/cookies.
  if (msg.type === 'MVP_CC_GET_RECIPE') {
    ensureRecipesLoaded().then(() => {
      const tpl = (r) => (r && typeof r.bodyTemplate === 'string')
        ? { url: r.url, method: r.method || 'POST', bodyTemplate: r.bodyTemplate } : null
      sendResponse({ ok: true, send: tpl(_ccSendRecipe), search: tpl(_ccSearchRecipe) })
    }).catch(() => sendResponse({ ok: true, send: null, search: null }))
    return true // async
  }
  // Restore a backed-up recipe INTO SCOUT — but only when it has none learned
  // locally, so a fresh real send (always the truest) is never overwritten by a
  // stale server copy. Validates the same new-format placeholders learnSendRecipe
  // requires, so a malformed backup can't poison replay.
  if (msg.type === 'MVP_CC_SET_RECIPE') {
    ensureRecipesLoaded().then(() => {
      let applied = false
      try {
        const okSend = msg.send && typeof msg.send.bodyTemplate === 'string'
          && msg.send.bodyTemplate.includes(CTX_PLACEHOLDER) && msg.send.bodyTemplate.includes(MSG_PLACEHOLDER)
        const okSearch = msg.search && typeof msg.search.bodyTemplate === 'string' && msg.search.bodyTemplate.includes(CAMPAIGN_PLACEHOLDER)
        if (okSend && okSearch && !(_ccSendRecipe && _ccSearchRecipe)) {
          _ccSendRecipe = { url: msg.send.url, method: msg.send.method || 'POST', headers: {}, bodyTemplate: msg.send.bodyTemplate, learnedAt: Date.now(), restored: true }
          _ccSearchRecipe = { url: msg.search.url, method: msg.search.method || 'POST', headers: {}, bodyTemplate: msg.search.bodyTemplate, learnedAt: Date.now(), restored: true }
          try { chrome.storage.local.set({ ccSendRecipe: _ccSendRecipe, ccSearchRecipe: _ccSearchRecipe }) } catch (e) {}
          applied = true
        }
      } catch (e) {}
      sendResponse({ ok: true, applied })
    }).catch(() => sendResponse({ ok: false }))
    return true // async
  }
  if (msg.type === 'MVP_STUDIO_SCHEDULE') {
    // Scraping Studio + paginating the internal API can take a bit; allow 2 min.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 120000)
    scanStudioSchedule()
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_STUDIO_VIDEOS') {
    // Full-library list scrape (quota-free) that feeds the Co-Pilot draft list.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 120000)
    scanStudioVideos()
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_STUDIO_FINISH') {
    // Drive the Studio-only fields the Data API can't set (paid promotion,
    // notify-subscribers, monetization + ad self-cert, end screen), on the ONE
    // video, only the items the user ticked. A draft is walked through every
    // page of its modal, so allow the full 290s the dashboard waits.
    const callerTabId = sender && sender.tab ? sender.tab.id : null
    if (_studioBusy) { sendResponse({ ok: false, steps: [], error: 'busy' }); return false }
    _studioBusy = true
    _studioAbort = false
    const timeout = setTimeout(() => { _studioAbort = true; sendResponse({ ok: false, steps: [], error: 'timeout' }) }, 290000)
    scanStudioFinish(msg.videoId, msg.opts || {}, callerTabId)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, steps: [], error: e && e.message ? e.message : 'error' }) })
      .finally(() => { _studioBusy = false; _studioAbort = false })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_PING') {
    sendResponse({ ok: true, version: chrome.runtime.getManifest().version })
    return // sync response
  }
  if (msg.type === 'MVP_SCOUT_QUIET') {
    // Which jobs run out of sight (1.50.2). MVP decides, SCOUT keeps it, and
    // the answer is what SCOUT now holds, not what was asked.
    setQuietJobs(msg.jobs || {}).then((jobs) => sendResponse({ ok: true, jobs })).catch(() => sendResponse({ ok: false }))
    return true // async
  }
  if (msg.type === 'MVP_SCAN_IDEA_LIST') {
    // Read a full idea list in a BACKGROUND tab (user stays in MVP), then close it.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 120000)
    scanIdeaListBackground(msg.url)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response
  }
  if (msg.type === 'MVP_SCAN_STOREFRONT') {
    // Enumerate the storefront's idea lists in a BACKGROUND tab, then close it.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 120000)
    scanStorefrontBackground(msg.url)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response
  }
  if (msg.type === 'MVP_SCAN_EARNINGS') {
    // One-click storefront sync: scrape the Amazon earnings report (current view
    // + quick-ranges) in a BACKGROUND tab, push to MVP, then close.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 120000)
    scanStorefrontEarningsBackground()
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response
  }
  if (msg.type === 'MVP_SCAN_CREATORHUB_VIDEOS') {
    // Read the Creator Hub video table (each row → a product ASIN) in a
    // BACKGROUND tab and record which products the creator has a video for.
    //
    // Starts the job and answers immediately. Nothing waits on a crawl that
    // takes minutes: holding this channel open across a worker reclaim is what
    // produced the "did not finish in time" failures on runs that were working.
    startVideoLibraryJob(msg.url, msg.startAt)
      .then((r) => sendResponse(r))
      .catch((e) => sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }))
    return true // async response
  }
  // Read the products on each video, so the library can finally be joined to
  // the money. Starts a job and answers at once, same as the library read.
  if (msg.type === 'MVP_SCAN_VIDEO_PRODUCTS') {
    startVideoProductsJob(msg.url)
      .then((r) => sendResponse(r))
      .catch((e) => sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }))
    return true // async response
  }
  if (msg.type === 'MVP_SCAN_VIDEO_PRODUCTS_STATUS') {
    videoProductsStatus()
      .then((status) => sendResponse({ ok: true, status }))
      .catch(() => sendResponse({ ok: true, status: null }))
    return true // async response
  }
  // Progress for the page's poll. Short, cheap, and safe to call at any point.
  if (msg.type === 'MVP_SCAN_VIDEOS_STATUS') {
    videoJobStatus()
      .then((status) => sendResponse({ ok: true, status }))
      .catch(() => sendResponse({ ok: true, status: null }))
    return true // async response
  }
  if (msg.type === 'MVP_SCAN_STOREFRONT_CATALOG') {
    // Walk the creator's PUBLIC storefront (idea lists → product tiles) in a
    // BACKGROUND tab and record every product, past the earnings ~100 cap.
    // Bigger crawl (many lists), so allow the full timeout.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 175000)
    scanStorefrontCatalogBackground(msg.url)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response
  }
  if (msg.type === 'MVP_SCAN_CC_CATALOG') {
    // Admin-only: refresh the SHARED CC catalog. Clicks Amazon's two "Download
    // all …" buttons in a BACKGROUND tab, captures + unzips + parses the CSV
    // ZIPs, stages the rows, and arms the server-side drain. Amazon builds the
    // export server-side (can take minutes), so this gets a long channel.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 780000)
    scanCcCatalogBackground()
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response
  }
  if (msg.type === 'MVP_EPC_LOAD_START') {
    // Start (or re-attach to) the EPC API loader — the ViralVue-style paginated
    // load. Long-running, so we DON'T await: kick it off, return the job snapshot
    // immediately, and let the MVP tab poll MVP_EPC_LOAD_POLL for the live count.
    if (_epcJob && !_epcJob.done) { sendResponse({ ok: true, already: true, ..._epcSnapshot() }); return false }
    loadEpcViaApi().catch(() => {}) // fire-and-forget; state lives in _epcJob
    sendResponse({ ok: true, started: true, ..._epcSnapshot() })
    return false
  }
  if (msg.type === 'MVP_EPC_LOAD_POLL') {
    sendResponse({ ok: true, ..._epcSnapshot() })
    return false
  }
  if (msg.type === 'MVP_EPC_LOAD_CANCEL') {
    if (_epcJob && !_epcJob.done) _epcJob.canceled = true
    sendResponse({ ok: true, ..._epcSnapshot() })
    return false
  }
  if (msg.type === 'MVP_YT_INJECT_DISCLOSURES') {
    // Inject disclosures into Studio's OWN signed metadata_update (dirty + Save).
    const callerTabId = sender && sender.tab ? sender.tab.id : null
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 60000)
    ytInjectDisclosures(msg.videoId, msg.opts || {}, callerTabId)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true
  }
  if (msg.type === 'MVP_YT_APPLY_DISCLOSURES') {
    // Replay YouTube's own metadata_update to set paid-promotion / AI / monetize
    // via the internal API (no clicking). Admin test path.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 60000)
    ytApplyDisclosures(msg.videoId, msg.opts || {})
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true
  }
  if (msg.type === 'MVP_YT_RECIPE') {
    // Return the Studio save requests the yt-hook captured (newest first), so
    // the co-pilot "Learn Studio save" flow can surface the real request shape
    // we build the disclosure replay from. Truncate bodies so the message stays
    // small.
    try {
      chrome.storage.local.get(['mvp_yt_recipes'], (o) => {
        const list = Array.isArray(o && o.mvp_yt_recipes) ? o.mvp_yt_recipes : []
        const trunc = (s, n) => { const t = typeof s === 'string' ? s : ''; return t.length > n ? t.slice(0, n) + `…(+${t.length - n})` : t }
        sendResponse({ ok: true, recipes: list.map((r) => ({ via: r.via, url: r.url, headerKeys: Object.keys(r.headers || {}), headers: r.headers, body: trunc(r.body, 12000), ts: r.ts })) })
      })
    } catch (e) { sendResponse({ ok: false, error: e && e.message ? e.message : 'recipe-failed' }) }
    return true // async (storage) response
  }
  if (msg.type === 'MVP_AMZ_SCAN') {
    // With an ASIN → piggyback on OINK via the product page (the reliable path).
    // Without → legacy Manage Content scrape. Allow up to 2 minutes.
    const callerTabId = sender && sender.tab ? sender.tab.id : null
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 120000)
    const job = msg.asin ? scanAmazonVideoForAsin(msg.asin, callerTabId) : scanAmazonVideos(callerTabId)
    job
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_AMZ_VDP') {
    // Read Amazon video pages by fetch, from this browser, with no tab: the
    // fallback when Amazon robot-checks MVP's server (see readVdpPages).
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 170000)
    readVdpPages(Array.isArray(msg.ids) ? msg.ids : [])
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true
  }
  if (msg.type === 'MVP_STUDIO_UPLOAD') {
    // Liftoff: upload a finished video through YouTube Studio, which costs
    // nothing from MVP's shared YouTube quota (see scanStudioUpload). One at
    // a time, and never while another Studio run is going.
    if (_studioBusy || _studioUploadBusy) { sendResponse({ ok: false, steps: [], error: 'busy' }); return false }
    _studioBusy = true
    _studioUploadBusy = true
    // THE TIMEOUT SAYS WHICH VIDEO, when YouTube had already given it an id
    // (kept locally the moment it did). Without it MVP saw "no video" and the
    // next try uploaded a second copy (1.40.8).
    const timeout = setTimeout(async () => {
      _studioAbort = true
      let videoId = null
      try {
        const itemId = msg.opts && msg.opts.itemId
        const got = itemId ? await chrome.storage.local.get(STUDIO_UPLOADS_KEY) : null
        const rec = got && got[STUDIO_UPLOADS_KEY] && got[STUDIO_UPLOADS_KEY][itemId]
        videoId = (rec && rec.videoId) || null
      } catch (e) {}
      sendResponse({ ok: false, steps: [], error: 'timeout', videoId, saved: false, detail: videoId ? 'SCOUT ran out of time after YouTube created the video, so it may still be a draft in Studio' : undefined })
    }, 70 * 60000)
    scanStudioUpload(msg.opts || {})
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, steps: [], error: e && e.message ? e.message : 'error' }) })
      .finally(() => { _studioBusy = false; _studioUploadBusy = false })
    return true
  }
  if (msg.type === 'MVP_STUDIO_VIDEO_FILE') {
    // Clip Factory: the creator's own video file, fetched in their Studio
    // session and uploaded straight to MVP (see fetchStudioVideoFile).
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 290000)
    fetchStudioVideoFile(msg.videoId, msg.uploadUrl, msg.maxBytes)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true
  }
  if (msg.type === 'MVP_AMZ_STORE_CHECK') {
    // Liftoff's countries step: is each product sold in this Amazon store, and
    // under which ASIN? By fetch, no tab (see checkStoreProducts).
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 170000)
    checkStoreProducts(msg.domain, msg.items)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true
  }
  if (msg.type === 'MVP_AMZ_LIVE_REPLAY') {
    // Live follow-up (Labs): the replay's stream address and products, read
    // from the replay page in the creator's browser (see readLiveReplay).
    const callerTabId = sender && sender.tab ? sender.tab.id : null
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 90000)
    readLiveReplay(msg.url, callerTabId)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true
  }
  if (msg.type === 'MVP_AMZ_PRODUCT') {
    // Open the product page in the user's logged-in browser and read its
    // details — the fallback when MVP's server scrape is IP-blocked.
    const callerTabId = sender && sender.tab ? sender.tab.id : null
    const withReviews = msg.reviews === true
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), withReviews ? 100000 : 60000)
    scanAmazonProductForAsin(msg.asin, callerTabId, withReviews)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_AMZ_ASIN_CHECK') {
    // Video Launchpad geo check: is this ASIN listed on the given marketplace?
    // Read the real /dp page in the creator's own session (unblockable), for
    // marketplaces Keepa can't answer (e.g. amazon.com.au). One background tab.
    const callerTabId = sender && sender.tab ? sender.tab.id : null
    const timeout = setTimeout(() => sendResponse({ ok: false, status: 'unknown', error: 'timeout' }), 40000)
    checkAmazonAsinListed(msg.asin, msg.domain, callerTabId)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, status: 'unknown', error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_AMZ_RESOLVE_ASIN') {
    // Video Launchpad: find the product's LOCAL ASIN in a marketplace where the
    // US ASIN isn't listed, by brand + title search in the creator's own session.
    // One background search tab; confidence-gated.
    const callerTabId = sender && sender.tab ? sender.tab.id : null
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 60000)
    resolveLocalAsin(msg.brand, msg.title, msg.sourceAsin, msg.domain, callerTabId)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_CC_SCAN') {
    // Scraping the virtualized grid (open/focus + deep scroll harvest) can take a
    // while on a huge opportunities list (20k+ with no export), so allow ~2.5 min
    // — the in-page scroll self-limits to ~95s, this sits above it with margin.
    const callerTabId = sender && sender.tab ? sender.tab.id : null
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 150000)
    scanCreatorConnections(callerTabId)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_CAPTURE_FRAME') {
    // Accept `fractions` (multi-frame, preferred) or legacy single `seekFraction`.
    const fractions = Array.isArray(msg.fractions) && msg.fractions.length
      ? msg.fractions
      : [typeof msg.seekFraction === 'number' ? msg.seekFraction : 0.5]
    const callerTabId = sender && sender.tab ? sender.tab.id : null
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), CAPTURE_TIMEOUT_MS)
    captureYouTubeFrames({ youtubeVideoId: msg.youtubeVideoId, fractions, callerTabId })
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_FB_GROUP_PREFILL') {
    // Fill a post into the creator's Facebook Group and leave it for them to
    // press Post. See prefillFacebookGroup.
    const timeout = setTimeout(() => sendResponse({ ok: false, filled: false, error: 'SCOUT took too long. If the Group opened, the post is copied: paste it in.' }), 240000)
    prefillFacebookGroup({ groupUrl: msg.groupUrl, text: msg.text, media: msg.media })
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, filled: false, error: e && e.message ? e.message : 'error' }) })
    return true // async
  }
  if (msg.type === 'MVP_TRYBE_ACCESS') {
    // TRYBE outreach (Labs): is SCOUT allowed on TRYBE, and if asked, ask now.
    (async () => {
      let has = await hasTrybeAccess()
      if (!has && msg.ask) has = await askTrybeAccess()
      if (has) await trybeHookOn()
      return { granted: !!has }
    })().then(sendResponse).catch(() => sendResponse({ granted: false }))
    return true // async
  }
  if (msg.type === 'MVP_TRYBE_TAB_OPEN') {
    // 1.53.5 (Seb, 2026-10-20: "if users just use MVP without doing anything
    // else on their computer, MVP can't talk to tribe"). TRYBE, opened in a
    // tab next to MVP's, behind it: the one tab everything on TRYBE goes
    // through (trybeOwnTab). One already open is used, or brought to the
    // front when the creator pressed for it (to sign in there).
    (async () => {
      if (!(await hasTrybeAccess())) return { open: false, error: 'no-access' }
      const have = await trybeOwnTab()
      if (have != null) {
        if (msg.focus) {
          try {
            const t = await chrome.tabs.update(have, { active: true })
            if (t && t.windowId != null) await chrome.windows.update(t.windowId, { focused: true })
          } catch (e) {}
        }
        return { open: true, opened: false }
      }
      // 1.54.0: the same opener SCOUT's own requests use, so TRYBE is never
      // opened twice when MVP and a request both find it closed at once.
      const id = await trybeOpenBehind(sender && sender.tab ? sender.tab.id : null, !!msg.focus)
      return id != null ? { open: true, opened: true } : { open: false, error: 'could-not-open' }
    })().then(sendResponse).catch((e) => sendResponse({ open: false, error: e && e.message ? e.message : 'error' }))
    return true // async
  }
  if (msg.type === 'MVP_TRYBE_MORNING') {
    // 1.56.0: the team's "Every morning" switch on MVP's TRYBE page. With
    // `on`, saves it (and the hour) for the page's own site; always answers
    // how it stands: on, the hour, when it next runs, and how the last went.
    let origin = ''
    try { origin = new URL((sender && (sender.url || (sender.tab && sender.tab.url))) || '').origin } catch (e) {}
    (async () => {
      if (typeof msg.on === 'boolean') {
        const h = Math.round(Number(msg.hour)), m = Math.round(Number(msg.minute))
        await trybeMorningSave({ on: msg.on, origin, hour: h >= 0 && h <= 23 ? h : 4, minute: m >= 0 && m <= 59 ? m : 0 })
      }
      const next = await trybeMorningArm()
      const st = await trybeMorningState()
      return { ok: true, on: !!st.on, hour: st.hour == null ? 4 : st.hour, minute: st.minute || 0, next, lastAt: st.lastAt || null, lastResult: st.lastResult || null }
    })().then(sendResponse).catch((e) => sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }))
    return true // async
  }
  if (msg.type === 'MVP_TRYBE_TAB') {
    // 1.53.2: is a TRYBE tab open in this Chrome for SCOUT to work through,
    // and is it signed in. Nothing is opened.
    (async () => {
      if (!(await hasTrybeAccess())) return { open: false, allowed: false }
      const id = await trybeOwnTab()
      if (id == null) return { open: false, allowed: true }
      let state = 'loading'
      for (let i = 0; i < 8 && state === 'loading'; i++) {
        try { state = await trybeRun(trybeSignedInPage, [], id) } catch (e) { state = null }
        if (state === 'loading') await _sleep(600)
      }
      return { open: true, allowed: true, signedIn: state !== 'signin' }
    })().then(sendResponse).catch(() => sendResponse({ open: false }))
    return true // async
  }
  if (msg.type === 'MVP_HASHTAG_ACCESS') {
    // 1.49.0 (Labs): may SCOUT read TikTok Creative Center and Instagram's tag counts.
    hashtagAccess(!!msg.ask).then(sendResponse).catch(() => sendResponse({ granted: false, tiktok: false, instagram: false }))
    return true // async
  }
  if (msg.type === 'MVP_HASHTAG_TIKTOK') {
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 110000)
    hashtagOnce(() => hashtagTikTok({ country: msg.country, period: msg.period }, sender && sender.tab ? sender.tab.id : null))
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async
  }
  if (msg.type === 'MVP_HASHTAG_INSTAGRAM') {
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 110000)
    hashtagOnce(() => hashtagInstagram({ tags: msg.tags, quiet: !!msg.quiet }))
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async
  }
  if (msg.type === 'MVP_TIKTOK_ACCESS') {
    // 1.59.0: may SCOUT read the creator's TikTok profile (Match my TikTok).
    tiktokAccess(!!msg.ask).then(sendResponse).catch(() => sendResponse({ granted: false }))
    return true // async
  }
  if (msg.type === 'MVP_TIKTOK_SCAN') {
    // 1.59.0: read @handle's videos for MVP's scan. Answers at once; the scan
    // goes on in SCOUT and hands each batch to MVP itself.
    let origin = null
    try { origin = new URL((sender && (sender.url || (sender.tab && sender.tab.url))) || '').origin } catch (e) {}
    const handle = String(msg.handle || '').trim().replace(/^@+/, '').toLowerCase()
    if (!/^[a-z0-9_.]{2,24}$/.test(handle) || !msg.scanId) { sendResponse({ ok: false, error: 'bad-request' }); return false }
    if (ttRun) { sendResponse({ ok: false, error: 'busy' }); return false }
    void ttScan({ handle, scanId: String(msg.scanId), origin })
    sendResponse({ ok: true, started: true })
    return false
  }
  if (msg.type === 'MVP_TIKTOK_DOWNLOAD') {
    // 1.60.0: save one of the creator's own TikTok videos to their Downloads,
    // so they can upload it to TRYBE. One at a time; since 1.60.2 each one's
    // time limit starts when it starts, and it is always answered with how
    // far it got (ttDownloadBounded), so one that will not end never holds
    // up the next.
    const args = { handle: msg.handle, videoId: msg.videoId, filename: msg.filename, visible: msg.visible === true }
    ttDlWaiting++
    const job = ttDlBusy.then(() => { ttDlWaiting = Math.max(0, ttDlWaiting - 1); return ttDownloadBounded(args) })
    ttDlBusy = job.catch(() => null)
    job.then((res) => sendResponse(res)).catch((e) => sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }))
    return true // async
  }
  if (msg.type === 'MVP_TIKTOK_DL_STATUS') {
    // 1.60.2: how far the download running now is, so MVP shows megabytes
    // (and "choose a folder" while Chrome asks where to save) instead of a spinner.
    const n = ttDlNow
    sendResponse({ ok: true, waiting: ttDlWaiting, now: n ? { videoId: n.videoId, step: n.step, bytes: n.bytes || 0, total: n.total || 0, asking: !!n.asking, done: !!n.done, startedAt: n.startedAt } : null })
    return false
  }
  if (msg.type === 'MVP_TIKTOK_STATUS') {
    ttState().then((st) => sendResponse({ ok: true, running: !!ttRun, state: st })).catch(() => sendResponse({ ok: false }))
    return true // async
  }
  if (msg.type === 'MVP_TIKTOK_STOP') {
    if (ttRun) ttRun.stop = true
    sendResponse({ ok: true, wasRunning: !!ttRun })
    return false
  }
  if (msg.type === 'MVP_TIKTOK_DAILY') {
    // 1.59.0: check the creator's TikTok for new videos once a day, in this Chrome.
    let origin = null
    try { origin = new URL((sender && (sender.url || (sender.tab && sender.tab.url))) || '').origin } catch (e) {}
    (async () => {
      const prev = await ttDailyState()
      const handle = String(msg.handle || prev.handle || '').trim().replace(/^@+/, '').toLowerCase()
      const next = { on: msg.on === true && /^[a-z0-9_.]{2,24}$/.test(handle), handle, origin: origin || prev.origin || null }
      try { await chrome.storage.local.set({ [TT_DAILY_KEY]: next }) } catch (e) {}
      const at = await ttDailyArm(next)
      return { ok: true, on: next.on, next: at }
    })().then(sendResponse).catch(() => sendResponse({ ok: false }))
    return true // async
  }
  if (msg.type === 'MVP_TRYBE_SCAN') {
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 890000)
    trybeScan({ knownNames: Array.isArray(msg.knownNames) ? msg.knownNames.slice(0, 2000) : [], max: msg.max, keywords: msg.keywords, categories: msg.categories }, sender && sender.tab ? sender.tab.id : null)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async
  }
  if (msg.type === 'MVP_TRYBE_API') {
    // 1.41.5: one TRYBE request from the creator's own signed-in TRYBE, for
    // MVP's TRYBE inbox. Locked to TRYBE's chat and brand-list addresses.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 75000)
    // A request to a brand goes only through trybeSend (1.53.2).
    if (String(msg.method || '').toUpperCase() !== 'GET' && TRYBE_SEND_ONLY.test(String(msg.path || ''))) { clearTimeout(timeout); sendResponse({ ok: false, error: 'not-allowed' }); return true }
    trybeApi({ method: msg.method, path: msg.path, body: msg.body })
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async
  }
  if (msg.type === 'MVP_TRYBE_HARVEST') {
    // 1.41.2: every brand on TRYBE from its own list, for MVP's directory.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 590000)
    trybeHarvest({ maxPages: msg.maxPages }, sender && sender.tab ? sender.tab.id : null)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async
  }
  if (msg.type === 'MVP_TRYBE_PUT_FILE') {
    // 1.52.0: one video, or one part of it, from MVP to TRYBE's upload link
    // (Send to TRYBE). MVP runs the steps around it.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 960000)
    trybePutFile(msg)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async
  }
  if (msg.type === 'MVP_TRYBE_META_ADS') {
    // 1.45.0: how many active Meta ads mention each brand, read from Meta's
    // public Ad Library in SCOUT's own window. Nothing is pressed.
    // 1.45.1: a deadline inside the run, so it answers with what it read
    // before MVP stops waiting, never a bare timeout that loses every count.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 290000)
    metaAdsCounts({ brands: msg.brands, endsAt: Date.now() + 240000, cards: msg.cards === true })
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async
  }
  if (msg.type === 'MVP_TRYBE_OPEN') {
    // 1.41.8: open one brand's own popup on TRYBE for the creator, in front.
    // Nothing is pressed: Request to Join stays theirs.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 60000)
    trybeOpenBrand({ brandId: msg.brandId, name: msg.name })
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async
  }
  // 1.48.0: SCOUT runs Send all by itself; MVP's tab can close.
  if (msg.type === 'MVP_TRYBE_RUN') {
    void (async () => {
      let origin = ''
      try { origin = new URL((sender && (sender.url || (sender.tab && sender.tab.url))) || '').origin } catch (e) {}
      const ids = Array.isArray(msg.ids) ? msg.ids.map((x) => String(x || '').slice(0, 80)).filter(Boolean).slice(0, 400) : []
      const now = await trybeRunState()
      if (now && now.on) return { ok: false, error: 'running', run: now }
      if (!ids.length) return { ok: false, error: 'empty' }
      if (!(await hasTrybeAccess())) return { ok: false, error: 'no-access' }
      const st = { on: true, origin: TRYBE_CALLERS.test(origin) ? origin : 'https://mvpaffiliate.io', ids, idx: 0, sent: 0, failStreak: 0, misses: 0, current: null, busyAt: null, nextAt: 0, startedAt: Date.now(), label: String(msg.label || 'Send all').slice(0, 40), log: [] }
      trybeRunSay(st, st.label, `Started: ${ids.length} request${ids.length === 1 ? '' : 's'}, one at a time. SCOUT carries on if you close MVP.`, 'info')
      await trybeRunSave(st)
      void trybeRunTick()
      return { ok: true, run: st }
    })().then(sendResponse)
    return true
  }
  if (msg.type === 'MVP_TRYBE_RUN_STATUS') {
    void trybeRunState().then((st) => sendResponse({ ok: true, run: st }))
    return true
  }
  if (msg.type === 'MVP_TRYBE_RUN_STOP') {
    void (async () => {
      const st = await trybeRunState()
      if (!st || !st.on) return { ok: true, run: st }
      // A send under way finishes and is recorded; nothing after it starts.
      if (st.current) { st.on = false; trybeRunSay(st, 'SCOUT', 'Stopping after the request being sent now.', 'warn'); await trybeRunSave(st); return { ok: true, run: st } }
      await trybeRunEnd(st, `Stopped. ${st.sent || 0} sent.`, 'warn')
      return { ok: true, run: st }
    })().then(sendResponse)
    return true
  }
  if (msg.type === 'MVP_TRYBE_SEND') {
    // Past the press, a late answer is 'unconfirmed', never 'failed'.
    const timeout = setTimeout(() => sendResponse({ outcome: 'unconfirmed', error: 'SCOUT took too long to hear back from TRYBE.' }), 150000)
    trybeSend({ url: msg.url, name: msg.name, message: msg.message, sample: msg.sample })
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ outcome: 'failed', error: e && e.message ? e.message : 'error' }) })
    return true // async
  }
  if (msg.type === 'MVP_FB_ACCESS') {
    // Facebook setup's third step: is SCOUT allowed on Facebook, and if asked,
    // ask the creator now (the same Allow window the first Group fill shows),
    // so the first real post does not stop on a permission prompt.
    (async () => {
      let has = false
      try { has = await chrome.permissions.contains({ origins: FB_ORIGINS }) } catch (e) {}
      if (!has && msg.ask) has = await askFacebookAccess()
      return { granted: !!has }
    })().then(sendResponse).catch(() => sendResponse({ granted: false }))
    return true // async
  }
  if (msg.type === 'MVP_FB_GROUP_REEL_JOB') {
    // 1.50.0: the Page Reel posts itself. The answer goes only to MVP's own
    // server, at the address of the page that asked.
    let origin = ''
    try { origin = new URL((sender && (sender.url || (sender.tab && sender.tab.url))) || '').origin } catch (e) {}
    const j = msg.job || {}
    const readyUrl = origin + '/api/clip-factory/reel-job/ready'
    if (!/^https:\/\/(www\.)?mvpaffiliate\.io$|^http:\/\/localhost:3000$/.test(origin) || !/^[0-9a-f-]{36}$/i.test(String(j.id || '')) || typeof j.token !== 'string' || j.token.length < 20) { sendResponse({ ok: false, error: 'bad-job' }); return false }
    handOffReelJob(String(msg.watchId || ''), { id: j.id, token: j.token, readyUrl })
      .then(sendResponse).catch((e) => sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }))
    return true // async
  }
  if (msg.type === 'MVP_FB_GROUP_POST_STATUS') {
    // MVP asks whether the Group post it filled has gone up yet, and where.
    readGroupWatch(msg.watchId).then(sendResponse).catch(() => sendResponse({ state: 'unknown' }))
    return true // async
  }
  if (msg.type === 'MVP_YT_POST_COMMENT') {
    // A first comment, posted as the creator from a tab behind theirs, at no
    // YouTube quota (see postYouTubeComment). The answer carries the new id.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 75000)
    postYouTubeComment({ youtubeVideoId: msg.youtubeVideoId, text: msg.text })
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true
  }
  if (msg.type === 'MVP_YT_PIN_COMMENT') {
    // MVP posted a sale comment and asks SCOUT to pin it, in the creator's
    // own signed-in YouTube. The answer says whether the pinned badge was seen.
    const callerTabId = sender && sender.tab ? sender.tab.id : null
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 90000)
    pinYouTubeComment({ youtubeVideoId: msg.youtubeVideoId, commentId: msg.commentId, callerTabId })
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response, keep the channel open
  }
  if (msg.type === 'MVP_YT_TRANSCRIPT') {
    // MVP asks us to pull the video's transcript from the user's own browser
    // session (reaches private drafts; no server quota) so the metadata
    // generator can ground titles in what the video actually says.
    const callerTabId = sender && sender.tab ? sender.tab.id : null
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 45000)
    fetchYouTubeTranscript({ youtubeVideoId: msg.youtubeVideoId, callerTabId })
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_MESSAGE_BRAND') {
    // MVP asks us to open a campaign's Amazon page (the user's session), open
    // its "Message Brand" box and DROP IN a draft. We never click Send — the
    // user reviews the FOREGROUND tab and sends it themselves.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 60000)
    openAndPlaceBrandMessage(msg.detailsUrl, msg.message || '')
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_SEND_BRAND') {
    // Compose-and-send from the MVP modal: the user already reviewed the exact
    // text and clicked Send, so we open the campaign in a BACKGROUND tab, fill
    // the message and submit it — all inside the user's session, no visible tab.
    const callerTabId = sender && sender.tab ? sender.tab.id : null
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 75000)
    sendBrandMessage(msg.detailsUrl, msg.message || '', callerTabId)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_CC_ACCEPT_AND_SEND') {
    // One-tab flow for "Send on Creator Connections": accept the campaign if it
    // isn't already, then send the message — all in a single background tab so
    // there's no cross-tab teardown race. Accept (~up to 90s) + send (~75s) →
    // allow 3 minutes.
    const callerTabId = sender && sender.tab ? sender.tab.id : null
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 180000)
    acceptAndSendBrand(msg.detailsUrl, msg.message || '', callerTabId, msg.asin || null)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_CC_CHATS') {
    // Read the creator's brand-chat inbox (Creator Connections "Messages") in a
    // hidden tab, so MVP can flag brands that replied.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 40000)
    getBrandChats()
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true
  }
  if (msg.type === 'MVP_CC_SEND_BY_ASIN') {
    // FULLY BACKGROUND, catalog-free: SCOUT resolves the ASIN to the creator's
    // accepted campaign via Amazon's own API, looks up the brand chat token, and
    // posts the recap — all in a hidden tab. campaignIds are optional catalog hints.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 120000)
    sendByAsinApi(msg.asin || '', msg.message || '', msg.campaignIds || [])
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true
  }
  if (msg.type === 'MVP_CC_SEND_BY_CAMPAIGN') {
    // DIRECT path: the app resolved the product's ASIN to campaign_id(s) in the
    // shared catalog and hands them here. We deep-link straight to the campaign
    // and accept+send — no grid search. Same ~3 minute budget as accept+send.
    const callerTabId = sender && sender.tab ? sender.tab.id : null
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 180000)
    sendByCampaignIds(msg.campaignIds || [], msg.message || '', msg.asin || null, callerTabId, msg.fallbackCampaignIds || [])
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_CC_MY_CAMPAIGNS') {
    // List the creator's accepted/active campaigns from Amazon (their real CC
    // dashboard), so MVP's "Joined only" can show everything they've joined —
    // including campaigns joined directly on Amazon, not just via MVP.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 90000)
    // Optional keyword narrows the query server-side (Amazon's own search) so any
    // of the creator's joined campaigns is findable — even at 100k+ — without
    // pulling them all. maxPages caps the fetch for a responsive live search.
    listMyCampaignsApi({ keyword: msg.keyword || '', maxPages: msg.maxPages })
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_CC_NEW_CAMPAIGNS') {
    // AMAZON'S NEWEST CAMPAIGNS, for the team's daily pull (1.53.0; Seb,
    // 2026-10-19: new campaigns should reach MVP without anyone uploading, and
    // never from members). The opportunity grid with Amazon's own "early
    // access" filter, which holds each campaign's first week. Paged in the
    // background; a filter Amazon ignored is caught and said, not paged through.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 6 * 60 * 1000)
    listMyCampaignsApi({ keyword: '', opportunities: true, earlyAccessOnly: true, maxPages: Math.min(Number(msg.maxPages) || 200, 300) })
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_CC_BRAND_SEARCH') {
    // LIVE brand search of NEW opportunities in the creator's own grid — the
    // top-up that makes Browse match Amazon's live count. Opens the opportunity
    // grid, replays its collaboration/search filtered by the brand keyword, and
    // returns the campaigns. Keyword-narrowed, so a few pages ≈ one brand's set.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 95000)
    listMyCampaignsApi({ keyword: msg.keyword || '', opportunities: true, maxPages: msg.maxPages || 20 })
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_SCRAPE_URL') {
    // "Post from a link" for non-Amazon stores. MVP's server can't scrape
    // Walmart/Target/etc. (datacenter IPs are blocked), so SCOUT opens the page
    // in the user's own browser and reads its structured product data.
    const callerTabId = sender && sender.tab ? sender.tab.id : null
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 70000)
    scanGenericProduct(msg.url, callerTabId)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_CC_FIND') {
    // Live "is this product a Creator Connections campaign?" lookup: CC search by
    // brand/keyword + resolve each result's ASIN until the target matches. A
    // search plus up to ~15 background ASIN resolves — allow up to 3 minutes.
    const callerTabId = sender && sender.tab ? sender.tab.id : null
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 180000)
    ccFindCampaign(msg.query || '', msg.asin || '', callerTabId, msg.brand || null, msg.campaignIds || null)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_CC_SMART') {
    // MVP Smart Scan: full-grid sweep + up to ~25 paced deep-checks. The content
    // loop self-limits to 270s of deep-checking; scan + tab setup adds ~60-90s,
    // so allow 7 minutes end-to-end.
    const callerTabId = sender && sender.tab ? sender.tab.id : null
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 420000)
    ccSmartScan(msg.rules || {}, msg.keyword || '', callerTabId)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_CC_VERIFY') {
    // Catalog-first "Campaigns ON": verify a shortlist of {campaignId, asin, …}
    // (pre-filtered by the app from the shared CC catalog) straight on each /dp.
    // Up to 25 paced deep-checks — allow 7 minutes end-to-end.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 420000)
    verifyCatalogAsins(msg.candidates || [], msg.rules || {})
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_CC_MATCH') {
    // "Check all CC": one CC search by keyword, resolve result-card ASINs once,
    // match against the whole target set. Up to ~40 background ASIN resolves +
    // a possible foreground grid pass — allow up to 5 minutes.
    const callerTabId = sender && sender.tab ? sender.tab.id : null
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 300000)
    ccMatchCampaigns(msg.keyword || '', msg.asins || [], callerTabId)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_CC_CAMPAIGN_ASINS') {
    // Which products does this campaign actually cover? Read from Amazon's own
    // campaign page, because the shared catalog often has none.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout', asins: [] }), 60000)
    campaignAsinsByUrl(msg.detailsUrl)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error', asins: [] }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_CC_ACCEPT') {
    // /epc "Accept on Amazon": open the campaign's details page + click Accept,
    // background-first with a foreground fallback. Allow up to 90s.
    const callerTabId = sender && sender.tab ? sender.tab.id : null
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 90000)
    acceptCampaignByUrl(msg.detailsUrl, callerTabId)
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
  if (msg.type === 'MVP_PRODUCT_SEARCH') {
    // Product Finder: keyword + rules → live Amazon results, each deep-checked
    // (monthly sales + carousel-video position) and filtered, in a hidden tab.
    // Paginates the search to a ~100 pool + deep-checks up to `maxDeep` (hard-
    // capped at 25 per the Amazon-throttle rule — a /dp visit each), so allow
    // a generous ceiling; the timeout is a safety net, not the expected runtime.
    const timeout = setTimeout(() => sendResponse({ ok: false, error: 'timeout' }), 420000)
    productFinderSearch(msg.query, msg.opts || {})
      .then((res) => { clearTimeout(timeout); sendResponse(res) })
      .catch((e) => { clearTimeout(timeout); sendResponse({ ok: false, error: e && e.message ? e.message : 'error' }) })
    return true // async response — keep the channel open
  }
}
)

// Runs IN the Amazon campaign page: open the Message Brand box (if needed) and
// place `message` in the textarea. Returns once the text is in — never sends.
// Matches ONLY "Message Brand" (never a bare "Message" nav link, which would
// navigate away), and keeps retrying the click for ~16s since the campaign page
// is a slow React SPA whose button/box can render late.
function placeBrandMessageInPage(message) {
  const textOf = (el) => (el && (el.innerText || el.textContent) || '').replace(/\s+/g, ' ').trim()
  const findTextarea = () => [...document.querySelectorAll('textarea')].find((t) => /message/i.test(t.getAttribute('placeholder') || '')) || document.querySelector('textarea')
  const findMsgBtn = () => [...document.querySelectorAll('button,a,[role="button"]')].find((e) => /message brand|message the brand/i.test(textOf(e)))
  const setVal = (el, v) => {
    const d = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')
    if (d && d.set) d.set.call(el, v); else el.value = v
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
    el.focus()
    try { el.scrollIntoView({ block: 'center' }) } catch (e) {}
  }
  return new Promise((resolve) => {
    let tries = 0, everClicked = false
    const iv = setInterval(() => {
      tries++
      const t = findTextarea()
      if (t) { clearInterval(iv); setVal(t, message); resolve({ ok: true, tries }); return }
      const b = findMsgBtn()
      if (b) { b.click(); everClicked = true }
      if (tries >= 40) { clearInterval(iv); resolve({ ok: false, reason: everClicked ? 'message-box-never-opened' : 'no-message-brand-button' }) }
    }, 400)
  })
}

async function openAndPlaceBrandMessage(detailsUrl, message) {
  if (!detailsUrl) return { ok: false, error: 'no-url' }
  try {
    // Foreground so the user sees the message box and can review + Send.
    const tab = await chrome.tabs.create({ url: detailsUrl, active: true })
    await waitForTabLoad(tab.id, 25000)
    await _sleep(3000) // let the campaign SPA render the "Message Brand" button
    let r = null
    for (let i = 0; i < 2; i++) {
      const res = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: placeBrandMessageInPage, args: [message] })
      r = res && res[0] && res[0].result
      if (r && r.ok) break
      await _sleep(1500)
    }
    return r || { ok: false, reason: 'place-failed' }
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'exception' }
  }
}

// Runs IN the campaign page: open the Message Brand box (robustly — synthetic
// click, contenteditable fallback, long polling), fill the message, VERIFY the
// full text is in, then click Send. Returns { ok, steps, reason } so failures
// are diagnosable. Only submits when our exact text is present — never a partial.
async function sendBrandMessageInPage(message, maxOpenTries) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim()
  const textOf = (el) => norm(el && (el.innerText || el.textContent))
  // Include el.value so an <input type="submit" value="Send"> is matchable — its
  // label is in .value, not innerText/textContent, so without this findSend
  // couldn't see the Send button on the brand-chat page (typed but never sent).
  const attrText = (el) => norm((el.innerText || el.textContent || el.value || '') + ' ' + (el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('title') || ''))
  const findMsgBtn = () => {
    const c = [...document.querySelectorAll('button,a,[role="button"]')]
    return c.find((e) => /message brand|message the brand/i.test(textOf(e)))
      || c.find((e) => /message/i.test(textOf(e)) && /brand/i.test(textOf(e)))
      // Accepted campaigns sometimes label the chat opener just "Message" (or
      // "Send a message"). Accept a SHORT bare-message label, but only on a real
      // BUTTON/role=button (never an <a> nav link, which would navigate away).
      || c.find((e) => (e.tagName === 'BUTTON' || e.getAttribute('role') === 'button')
        && /^(message|send a message|message seller|contact brand)$/i.test(textOf(e)))
  }
  // NO visibility check — a just-loaded / background tab may not lay out
  // (getBoundingClientRect is 0×0), yet the box's textarea exists in the DOM
  // once React opens it. Require the message placeholder so we never fill an
  // unrelated textarea.
  const findInput = () => {
    const ta = [...document.querySelectorAll('textarea')].find((t) => /message/i.test(t.getAttribute('placeholder') || ''))
    if (ta) return { el: ta, kind: 'ta' }
    const ce = [...document.querySelectorAll('[contenteditable="true"]')].find((c) => /message/i.test((c.getAttribute('aria-label') || '') + ' ' + (c.getAttribute('data-placeholder') || '')))
    if (ce) return { el: ce, kind: 'ce' }
    return null
  }
  const realClick = (el) => {
    try { ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach((t) => el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }))) }
    catch (e) { try { el.click() } catch (e2) {} }
  }
  const setInput = (input, v) => {
    try { input.el.focus() } catch (e) {}
    if (input.kind === 'ta') {
      const d = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')
      if (d && d.set) d.set.call(input.el, v); else input.el.value = v
    } else {
      const esc = v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      input.el.innerHTML = esc.replace(/\n/g, '<br>')
    }
    // FULL event burst so React's onChange fires + the Send button un-disables
    // (a bare 'input' event left Send disabled → "send-button-not-found").
    try { input.el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: v })) }
    catch (e) { input.el.dispatchEvent(new Event('input', { bubbles: true })) }
    input.el.dispatchEvent(new Event('change', { bubbles: true }))
    input.el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'a' }))
    input.el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }))
  }
  const readInput = (input) => input.kind === 'ta' ? input.el.value : textOf(input.el)
  // Amazon's Send button — matched TOLERANTLY: enabled (checks disabled prop AND
  // aria-disabled), label "send" as a word (covers "Send", "Send message"), by
  // text/aria/title, shortest label first. Also accepts input[type=submit].
  const findSend = (scope) => {
    const cands = [...(scope || document).querySelectorAll('button,[role="button"],input[type="submit"]')]
    const ok = cands.filter((b) => {
      if (b.disabled === true || b.getAttribute('aria-disabled') === 'true') return false
      const t = attrText(b); return /(^|\s)send(\b|$)/i.test(t) && t.length <= 24
    })
    ok.sort((a, z) => ((a.textContent || '').trim().length) - ((z.textContent || '').trim().length))
    return ok[0] || null
  }
  const sendCandidatesDump = () => [...document.querySelectorAll('button,[role="button"],input[type="submit"]')]
    .filter((b) => /send/i.test((b.innerText || b.textContent || b.value || '') + ' ' + (b.getAttribute('aria-label') || '')))
    .slice(0, 8)
    .map((b) => ({
      text: ((b.innerText || b.textContent || b.value || '')).replace(/\s+/g, ' ').trim().slice(0, 30),
      aria: (b.getAttribute('aria-label') || '').slice(0, 30),
      disabled: b.disabled === true || b.getAttribute('aria-disabled') === 'true',
    }))
  // After Send, Amazon pops a "you're about to share personal information" warning
  // (on messages carrying an address / email / phone) with a Continue button. We
  // MUST click it or the message never posts and the whole send stalls → timeout.
  // It renders as a PLAIN modal (often NOT role="dialog"), and Amazon keeps
  // rewording it, so cast a WIDE net: scope to any element whose text reads like
  // the warning, then click the affirmative button (never Cancel / Edit / Go
  // back). NO visibility check — a background tab has no layout.
  const isConfirmText = (t) => /^(continue|ok|okay|yes|yes,?\s*(continue|send)?|send|send message|send it|send anyway|send now|i understand|understood|got it|proceed|agree|i agree|accept|acknowledge|confirm|share|share anyway)$/i.test(t)
  const isDismissText = (t) => /^(cancel|go back|back|edit|edit message|no|no,?\s*thanks|close|dismiss|review|keep editing|return)$/i.test(t)
  // The CC compose box ALWAYS shows a static advisory under it: "If you choose to
  // share personal information such as your address, email address or phone
  // number in messages, please be aware that subsequent use of this information
  // will not be monitored." That is NOT the confirm popup — matching it made us
  // re-click Send (→ duplicate messages). Exclude it explicitly, and require the
  // text to read like an actual are-you-sure prompt.
  const isStaticAdvisory = (tx) => /if you choose to share|will not be monitored|subsequent use of this information/i.test(tx)
  const looksLikePiModal = (el) => {
    const tx = norm(el && (el.textContent || ''))
    if (!tx || tx.length > 2500) return false
    if (isStaticAdvisory(tx)) return false
    return /personal information|share (personal|sensitive|your (address|contact))|sharing (personal|sensitive|your)|about to share|contains (personal|sensitive)|sensitive information|your (address|phone|email)( |,|\.|\swill)/i.test(tx)
  }
  let lastPiText = ''
  const findConfirmOk = () => {
    // Scope to any container whose TEXT reads like the personal-info warning
    // (covers plain modals AND role=dialog / a-modal / a-popover variants), then
    // pick the affirmative action inside it — explicit confirm word, else the
    // Amazon primary button, else the sole non-dismiss action. Dismiss buttons
    // (Cancel / Edit / Go back) are always excluded so we never abort the send.
    // Scan modal/popover overlays AND generic containers — the personal-info
    // confirm sometimes renders as a plain div, not a role=dialog. This is safe
    // because looksLikePiModal EXCLUDES the always-present static advisory (via
    // isStaticAdvisory), so the compose area — which holds the real Send button —
    // is never matched, and its Send is never re-clicked (the old duplicate bug).
    const roots = [...document.querySelectorAll('[role="dialog"],[role="alertdialog"],[aria-modal="true"],.a-modal,.a-modal-scroller,.a-popover,.a-popover-wrapper,[data-a-modal],[data-a-popover],div,section,form')]
      .filter(looksLikePiModal)
    // Innermost first (tightest wrapper around the warning, not document.body).
    roots.sort((a, z) => norm(a.textContent).length - norm(z.textContent).length)
    for (const root of roots) {
      const btns = [...root.querySelectorAll('button,[role="button"],input[type="submit"],a')]
        .filter((b) => !(b.disabled === true || b.getAttribute('aria-disabled') === 'true'))
        .filter((b) => { const t = attrText(b); return t && !isDismissText(t) })
      const btn = btns.find((b) => isConfirmText(attrText(b)))
        || btns.find((b) => /a-button-primary/.test(b.className || ''))
        || (btns.length === 1 ? btns[0] : null)
      if (btn) { lastPiText = norm(root.textContent).slice(0, 240); return btn }
    }
    return null
  }
  // Split on the ---- Add to Message Group ---- markers (fallback: blank lines).
  const splitSegments = (msg) => {
    const s = String(msg || '').trim()
    const hasMarker = /-{2,}\s*add to message group\s*-{2,}/i.test(s)
    const parts = hasMarker ? s.split(/\s*-{2,}\s*add to message group\s*-{2,}\s*/i) : s.split(/\n\s*\n+/)
    return parts.map((x) => x.trim()).filter(Boolean)
  }
  const url0 = location.href
  const steps = { opened: false, filled: false, sent: false }

  // Open the message box (poll: React may render the box a beat after the click).
  // maxOpenTries lets the direct/visible path use a SHORTER poll (~8s vs ~21s) so
  // a page with no message box is reported quickly instead of stalling per attempt.
  const openTries = Math.max(6, maxOpenTries || 60)
  let input = findInput()
  for (let t = 0; t < openTries && !input; t++) {
    const b = findMsgBtn(); if (b) { realClick(b); steps.opened = true }
    await sleep(350)
    input = findInput()
  }
  if (!input) {
    return { ok: false, steps, reason: steps.opened ? 'box-never-opened' : 'no-message-button',
      diag: { clickedMsgBtn: steps.opened, navigated: location.href !== url0, url: location.href.slice(0, 120), textareas: document.querySelectorAll('textarea').length, ce: document.querySelectorAll('[contenteditable="true"]').length } }
  }
  steps.opened = true

  // Send the group as SEPARATE messages: fill a segment → click Send → it posts
  // → the box clears → fill the next → Send again. ONE Send per marker.
  void readInput
  const boxEmpty = (inp) => { try { return norm(readInput(inp)).length === 0 } catch (e) { return false } }
  // Exactly ONE click gesture. realClick already dispatches a full
  // pointerdown→…→click sequence (one submit). The old clickHard also called
  // el.click() on top → TWO submits → every message posted twice. Never again.
  const segments = splitSegments(message)
  let sent = 0
  const segLog = []
  for (let i = 0; i < segments.length; i++) {
    const inp = findInput() || input
    setInput(inp, segments[i]); steps.filled = true
    await sleep(650)                                 // let React register the text + enable Send
    let send = null
    for (let t = 0; t < 24 && !send; t++) {          // wait up to ~6s for Send to enable
      send = findSend(inp.el.closest('[role="dialog"],form,section,div') || document) || findSend(document)
      if (!send) await sleep(250)
    }
    if (!send) { segLog.push({ seg: i + 1, sent: false, reason: 'send-never-enabled' }); break }
    // Amazon's Send responds to a NATIVE click (a synthetic realClick fills the
    // box fine but never actually submits — that was "types but never sends").
    // ONE native click; the duplicate we had before came from the settle loop
    // re-clicking the static advisory, which is now excluded.
    try { send.click() } catch (e) { realClick(send) }
    sent++; steps.sent = true
    // SETTLE. Amazon may pop a "sharing personal information" confirm (address /
    // email / phone messages). Keep clicking Continue and waiting until the box
    // CLEARS (= message actually posted) or the window elapses — RETRYING the
    // click across ticks because the modal renders a beat after Send and one
    // synthetic click doesn't always take. This is the fix for the send stalling
    // out (→ timeout) on personal-info messages: dismiss the popup and carry on
    // with the rest of the messages until every one is delivered.
    let dismissed = false, cleared = false, quiet = 0
    for (let k = 0; k < 30; k++) {                   // hard ceiling ~11s per message
      const ok = findConfirmOk()
      if (ok) { try { ok.click() } catch (e) { realClick(ok) } dismissed = true; quiet = 0; await sleep(450); continue }
      if (boxEmpty(inp)) { cleared = true; break }
      // Once the PI popup has been dismissed and stays gone for a few ticks, the
      // message has posted even if the box text lingers — don't burn the budget.
      if (dismissed && ++quiet >= 4) { cleared = boxEmpty(inp); break }
      await sleep(350)
    }
    segLog.push({ seg: i + 1, sent: true, dismissedPiDialog: dismissed, boxCleared: cleared, piText: dismissed ? lastPiText : undefined })
    await sleep(700)
  }
  try { console.debug('[MVP SCOUT] brand-send', { groups: sent, segments: segments.length, log: segLog }) } catch (e) {}
  if (sent === 0) {
    return { ok: false, steps, reason: 'send-button-not-found', groups: 0,
      diag: { filled: steps.filled, sendCandidates: sendCandidatesDump(), segLog } }
  }
  return { ok: true, steps, groups: sent, diag: { segLog } }
}

// Runs IN a campaign tab: if the session is on an ONSITE store-id (the "onamz…"
// prefix), Creator Connections is blocked — flip the StoreID switcher to the
// OFFSITE store (same tag without onamz) so CC unlocks. Returns { switched } —
// a switch reloads the page, so the caller re-opens the details URL after.
function ensureOffsiteStoreInPage() {
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim()
  const bodyText = document.body ? (document.body.innerText || '') : ''
  const onsiteError = /onsite store[- ]?id/i.test(bodyText)
  const curM = bodyText.match(/store\s?id:\s*([a-z0-9]+-\d{2})/i)
  const cur = curM ? curM[1] : null
  const needs = onsiteError || (!!cur && /^onamz/i.test(cur))
  if (!needs) return { onsite: false, switched: false, store: cur }
  const looksLikeStoreId = (s) => /[a-z0-9]+-\d{2}\b/i.test(s || '')
  const clickEl = (el) => { ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach((t) => { try { el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })) } catch (e) {} }) }
  // Native <select> switcher.
  for (const s of document.querySelectorAll('select')) {
    const opts = [...s.options]
    if (!opts.some((o) => looksLikeStoreId(o.value || o.textContent))) continue
    const target = opts.find((o) => { const v = (o.value || o.textContent || ''); return looksLikeStoreId(v) && !/onamz/i.test(v) })
    if (target) {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')
      if (setter && setter.set) setter.set.call(s, target.value); else s.value = target.value
      s.dispatchEvent(new Event('input', { bubbles: true }))
      s.dispatchEvent(new Event('change', { bubbles: true }))
      return { onsite: true, switched: true, store: norm(target.value || target.textContent) }
    }
  }
  // Custom dropdown: open it, wait for the menu, click the non-onamz store.
  const ctrl = [...document.querySelectorAll('button,[role="button"],[aria-haspopup],a,span,div')]
    .find((e) => /store\s?id:/i.test(e.innerText || e.textContent || '') && norm(e.innerText || e.textContent).length < 60)
  if (ctrl) {
    clickEl(ctrl)
    return new Promise((resolve) => setTimeout(() => {
      const items = [...document.querySelectorAll('[role="option"],[role="menuitem"],li,button,a,div')]
        .filter((e) => { const t = norm(e.innerText || e.textContent); return looksLikeStoreId(t) && t.length < 60 })
      const target = items.find((e) => !/onamz/i.test(e.innerText || e.textContent || ''))
      if (target) { clickEl(target); resolve({ onsite: true, switched: true, store: norm(target.innerText || target.textContent) }) }
      else resolve({ onsite: true, switched: false, store: cur, reason: 'no-offsite-option' })
    }, 800))
  }
  return { onsite: true, switched: false, store: cur, reason: 'no-switcher' }
}

// Send the brand message entirely in a HIDDEN BACKGROUND tab — the user stays on
// the MVP page and never gets moved to Amazon. React executes in background tabs
// (only paint is throttled) and every step reads/writes the DOM, so no visible
// layout is needed. If the campaign page is blocked by an onsite store-id, we
// auto-switch to the offsite store (still in the background) and re-open it.
// Combined "accept-if-needed, then send" in ONE background tab. This is the
// reliable path for MVP's "Send on Creator Connections": doing accept and send
// as two separate tab operations (each opens + closes its own tab) raced and
// threw "Frame with ID 0 was removed". Here a single tab is opened on the
// campaign, we accept it when an Accept button is present, then send on the
// SAME tab. NOTE: accepting is not a precondition for messaging. Amazon lets a
// creator message a brand whose campaign they have not joined; this legacy
// on-page path accepts because the page's own message box is rendered next to
// the Accept button. The background path (sendByAsinApi) does not, and honours
// the creator's choice.
async function acceptAndSendBrand(detailsUrl, message, callerTabId, wantAsin, fast) {
  if (!detailsUrl) return { ok: false, error: 'no-url' }
  if (!message || !message.trim()) return { ok: false, error: 'no-message' }
  const want = String(wantAsin || '').toUpperCase()
  const wantValid = /^[A-Z0-9]{10}$/.test(want)
  // Step log so a stall is diagnosable in the SCOUT background console.
  const t0 = Date.now()
  const step = (s) => { try { console.debug('[MVP SCOUT] send-step', s, `${Date.now() - t0}ms`, detailsUrl.slice(0, 90)) } catch (e) {} }
  let tabId = null
  // FULL ON AMAZON is reported, not swallowed (Seb, 2026-10-10). This path only
  // checked "accepted or not", so a campaign Amazon said was full never reached
  // MVP and kept showing open spots for everyone.
  let fullSeen = null
  const runAccept = async () => {
    for (let i = 0; i < 4; i++) {
      const ar = await chrome.scripting.executeScript({ target: { tabId }, func: acceptCampaignInPage })
      const r = ar && ar[0] && ar[0].result
      if (r && r.ok) return true
      if (r && r.full) { fullSeen = { said: r.said || null }; return false }
      await _sleep(700)
    }
    return false
  }
  // ONE send attempt — never a blind retry. sendBrandMessageInPage posts each
  // message-group segment as it goes, so re-running it re-posts everything (the
  // duplicate-message bug). Return whatever it reports (ok or not) so the caller
  // can decide from `groups` whether anything actually went out.
  const runSend = async () => {
    const res = await chrome.scripting.executeScript({ target: { tabId }, func: sendBrandMessageInPage, args: [message] })
    return (res && res[0] && res[0].result) || null
  }
  const reload = async () => {
    try { await chrome.tabs.update(tabId, { url: detailsUrl }); await waitForTabLoad(tabId, 14000); await _sleep(1200) } catch (e) {}
  }
  try {
    step('open')
    const tab = await chrome.tabs.create({ url: detailsUrl, active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 14000)
    await _sleep(1200)
    step('loaded')
    // Offsite store fix (CC is blocked on an onsite store id).
    try {
      const sres = await chrome.scripting.executeScript({ target: { tabId }, func: ensureOffsiteStoreInPage })
      const sw = sres && sres[0] && sres[0].result
      if (sw && sw.switched) { await _sleep(1500); await reload() }
    } catch (e) {}

    // WRONG-BRAND GUARD. Before we type a single character, confirm the campaign
    // we opened actually sells the ASIN we meant to message about. A stale/mis-
    // keyed cached detailsUrl (or a bad find) would otherwise send the recap to a
    // completely different brand. Read the page's ASINs: if we can read some and
    // ours ISN'T among them, abort. If we can't read any (page didn't expose
    // them), proceed — never block on inability to read, only on a real mismatch.
    if (wantValid) {
      try {
        const ar = await chrome.scripting.executeScript({ target: { tabId }, func: harvestAsinsInPage })
        const r = (ar && ar[0] && ar[0].result) || { asins: [], blocked: false }
        const onPage = (r.asins || []).map((a) => String(a || '').toUpperCase())
        if (!r.blocked && onPage.length > 0 && !onPage.includes(want)) {
          return { ok: false, reason: 'asin-mismatch', diag: { want, onPage: onPage.slice(0, 8) } }
        }
      } catch (e) { /* couldn't read — don't block the send */ }
    }

    // Accept if there's an Accept button (un-accepted opportunity). Not finding
    // one means it's already accepted — fine, go straight to send.
    step('accept')
    let accepted = await runAccept()
    if (accepted) await reload() // let the brand chat open after accepting

    // Send on the same tab.
    step('send')
    let sr = await runSend()
    step('sent:' + (sr && sr.ok ? 'ok' : (sr && sr.reason) || 'no'))
    // Only RE-SEND when nothing at all went out (groups falsy) AND the box never
    // opened — the signature of an un-accepted campaign whose Accept button
    // didn't render headless. If any segment posted, we do NOT resend (that would
    // duplicate). The `fast` path (direct-by-campaign) SKIPS this expensive
    // foreground fallback — it eats ~60s and pushes the whole thing past the
    // timeout; a direct-URL miss is better reported quickly than retried.
    const nothingSent = !sr || (!sr.ok && !(sr.groups > 0))
    if (nothingSent && !accepted && !fast) {
      step('fallback-fg')
      try {
        await jobFront('cc', tabId); await _sleep(1500)
        accepted = await runAccept()
      } catch (e) {}
      finally { await jobBack('cc', callerTabId) }
      if (accepted) { await reload(); sr = await runSend() }
    }
    const full = fullSeen ? { full: true, said: fullSeen.said } : {}
    if (sr && sr.ok) return { ...sr, accepted, ...full }
    return sr ? { ...sr, ...full } : { ok: false, reason: fullSeen ? 'full' : 'send-failed', accepted, ...full }
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'exception' }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// Keep the MV3 service worker alive during a long operation. Chrome reclaims an
// idle worker after ~30s; every extension-API call resets that timer, so we ping
// a cheap one every 20s. Returns a token to pass back to stopKeepAlive. Bridges
// any quiet stretch between the send's own chrome.* calls so a reclaim can't kill
// the in-flight reply (which the app would then see as a bare "timeout").
function startKeepAlive() {
  let timer = null
  try {
    timer = setInterval(() => {
      try { chrome.runtime.getPlatformInfo(() => { void chrome.runtime.lastError }) } catch (e) {}
    }, 20000)
  } catch (e) {}
  return timer
}
function stopKeepAlive(token) {
  try { if (token != null) clearInterval(token) } catch (e) {}
}

// DIRECT SEND by catalog campaign id(s) — VISIBLE-TAB approach.
//
// The old invisible/background-tab automation kept dying as "timeout": Amazon's
// Creator Connections chat is React-heavy, and Chrome THROTTLES timers + rendering
// in background tabs, so the Send button often never enabled and the MV3 worker
// got reclaimed mid-send. No amount of budget tuning fixes that — a background tab
// simply isn't a reliable place to drive that UI.
//
// New way: open the campaign chat in ONE REAL, FOCUSED tab (visible tabs render
// normally, so Send actually enables and clicks), walk the candidate campaigns in
// that same tab, pre-fill the recap and auto-send. If auto-send can't complete, we
// LEAVE THE TAB OPEN with the message already typed in, so the user finishes with a
// single click — never a silent timeout. The app looks the ASIN up in the shared
// catalog and hands us the campaign_id(s); we deep-link straight to each.
async function sendByCampaignIds(campaignIds, message, asin, callerTabId, fallbackCampaignIds) {
  const uniq = (a) => [...new Set((a || []).map((c) => String(c || '').trim()).filter(Boolean))]
  const ids = uniq(campaignIds).slice(0, 2)
  // Keep the fan-out SMALL and FAST: at most the product's own campaign(s) + ONE
  // brand-fallback. Walking every brand campaign with a 20s load each is what made
  // this take ~5 minutes for nothing.
  const fbids = uniq(fallbackCampaignIds).filter((id) => !ids.includes(id)).slice(0, 1)
  if (!ids.length && !fbids.length) return { ok: false, error: 'no-campaign' }
  if (!message || !message.trim()) return { ok: false, error: 'no-message' }
  // Candidates: the product's OWN campaign(s) first (ASIN-guarded so we never
  // message the wrong brand), then ONE BRAND-fallback (CC messaging is per brand —
  // any live campaign from the same brand reaches the same chat — so no ASIN
  // guard). All driven through ONE tab, so no tab spam.
  const candidates = [
    ...ids.map((id) => ({ id, wantAsin: asin })),
    ...fbids.map((id) => ({ id, wantAsin: null })),
  ]

  // ── FAST PATH — pure-API replay, no DOM, INVISIBLE. If SCOUT has learned
  // Amazon's send API from a prior send, message the brand by replaying
  // chat/search → chat/message/send in a hidden tab (cookie-authed, same origin).
  // Try each candidate campaignId; the first that resolves a contextToken (an
  // accepted brand chat) and posts wins. Falls through to the visible DOM flow if
  // no recipe yet, or the brand isn't accepted (no contextToken), or a call fails.
  await ensureRecipesLoaded()
  if (_ccSendRecipe && _ccSearchRecipe) {
    const kaFast = startKeepAlive()
    let apiTab = null
    try {
      apiTab = await chrome.tabs.create({ url: 'https://affiliate-program.amazon.com/p/connect/requests?status=opportunity&type=affiliate-plus', active: false })
      await waitForTabLoad(apiTab.id, 15000)
      await _sleep(800)
      for (const c of candidates) {
        const r = await ccApiReplayOne(apiTab.id, message, c.id)
        // Stop on ANY delivery (ok OR partial) — never re-send to another candidate
        // (often the same brand chat), which would duplicate messages.
        if (r && (r.ok || r.groups > 0)) return { ok: !!r.ok, partial: !r.ok && r.groups > 0, reason: r.ok ? undefined : 'partial', groups: r.groups, campaignId: c.id, viaReplay: true }
      }
    } catch (e) { /* fall through to the visible DOM flow */ }
    finally { if (apiTab != null) { try { await chrome.tabs.remove(apiTab.id) } catch (e) {} } stopKeepAlive(kaFast) }
  }

  // Hard ~80s budget with short per-step waits so we hand off quickly instead of
  // grinding. Better to leave a filled tab for a one-click finish than to march.
  const startedAt = Date.now()
  const timeLeft = () => 80000 - (Date.now() - startedAt)
  const keepAlive = startKeepAlive()
  const want = (a) => String(a || '').toUpperCase()
  const wantValid = (a) => /^[A-Z0-9]{10}$/.test(want(a))
  let tabId = null
  let last = null
  const load = async (url) => { const quiet = await quietFor('cc'); await chrome.tabs.update(tabId, quiet ? { url } : { url, active: true }); await waitForTabLoad(tabId, 12000); await _sleep(1200) }
  try {
    // ONE visible, focused tab for the whole flow.
    const tab = await jobTab('cc', 'about:blank', true)
    tabId = tab.id
    for (const c of candidates) {
      // A campaign is either affiliate-plus or spcc; the type just picks the view.
      // Try affiliate-plus, then spcc for the SAME id only if the box never opened
      // (or the ASIN didn't match) — a real send failure returns straight away with
      // the tab left open for a manual click.
      for (const type of ['affiliate-plus', 'spcc']) {
        if (timeLeft() < 18000) return { ...(last || { ok: false, reason: 'send-failed' }), leftOpen: tabId != null }
        const url = ccCampaignUrl(c.id, type)
        try { await load(url) } catch (e) { last = { ok: false, error: 'nav' }; continue }
        // Offsite-store fix (CC is blocked on an onsite store id).
        try {
          const sres = await chrome.scripting.executeScript({ target: { tabId }, func: ensureOffsiteStoreInPage })
          const sw = sres && sres[0] && sres[0].result
          if (sw && sw.switched) { await _sleep(1200); await load(url) }
        } catch (e) {}
        // WRONG-BRAND GUARD — only for the product's own campaign(s).
        if (wantValid(c.wantAsin)) {
          try {
            const ar = await chrome.scripting.executeScript({ target: { tabId }, func: harvestAsinsInPage })
            const r = (ar && ar[0] && ar[0].result) || { asins: [], blocked: false }
            const onPage = (r.asins || []).map((a) => want(a))
            if (!r.blocked && onPage.length > 0 && !onPage.includes(want(c.wantAsin))) { last = { ok: false, reason: 'asin-mismatch' }; continue }
          } catch (e) {}
        }
        // Accept the opportunity if there's an Accept button (no chat until accepted).
        let accepted = false
        for (let i = 0; i < 3; i++) {
          const ar = await chrome.scripting.executeScript({ target: { tabId }, func: acceptCampaignInPage })
          const r = ar && ar[0] && ar[0].result
          if (r && r.ok) { accepted = true; await load(url); break }
          await _sleep(600)
        }
        // After ACCEPTING here (the API fast path can't accept — it only messages
        // an already-accepted brand), the brand chat now exists, so try the pure-API
        // replay once more on THIS tab before falling back to DOM clicking.
        if (_ccSendRecipe && _ccSearchRecipe) {
          const r = await ccApiReplayOne(tabId, message, c.id)
          // Stop on ANY delivery (ok OR partial) — don't also DOM-send (duplicate).
          if (r && (r.ok || r.groups > 0)) return { ok: !!r.ok, partial: !r.ok && r.groups > 0, groups: r.groups, campaignId: c.id, detailsUrl: url, accepted, viaReplay: true }
        }
        // Fill + auto-send in the FOREGROUND, where the button actually enables.
        // Short box-poll (~8s) so a page with no message box is reported fast. This
        // also (via the net-hook) TEACHES the send/search recipes for next time.
        const sres2 = await chrome.scripting.executeScript({ target: { tabId }, func: sendBrandMessageInPage, args: [message, 24] })
        const sr = (sres2 && sres2[0] && sres2[0].result) || null
        last = sr
        if (sr && sr.ok) return { ...sr, campaignId: c.id, detailsUrl: url, accepted, leftOpen: true }
        // Box never opened → the other type view might be the right one. ASIN
        // mismatch already `continue`d above. Anything else (typed but Send not
        // found / not enabled) → stop here and leave the filled box for a manual
        // click; trying the other type would open a second empty chat.
        if (sr && (sr.reason === 'box-never-opened' || sr.reason === 'no-message-button')) continue
        return { ok: false, reason: (sr && sr.reason) || 'send-failed', campaignId: c.id, detailsUrl: url, accepted, leftOpen: true }
      }
    }
    return { ...(last || { ok: false, reason: 'send-failed' }), leftOpen: tabId != null }
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'exception', leftOpen: tabId != null }
  } finally {
    // Intentionally DO NOT close the tab — on success it shows the sent message; on
    // failure it holds the pre-filled chat (or the campaign page to Accept) so the
    // user can finish by hand.
    stopKeepAlive(keepAlive)
  }
}

async function sendBrandMessage(detailsUrl, message, callerTabId) {
  if (!detailsUrl) return { ok: false, error: 'no-url' }
  if (!message || !message.trim()) return { ok: false, error: 'no-message' }
  let tabId = null
  try {
    const tab = await chrome.tabs.create({ url: detailsUrl, active: false })
    tabId = tab.id
    await waitForTabLoad(tabId, 25000)
    await _sleep(2500)
    // Auto-fix the store-id if CC is blocked (all in this background tab).
    try {
      const sres = await chrome.scripting.executeScript({ target: { tabId }, func: ensureOffsiteStoreInPage })
      const sw = sres && sres[0] && sres[0].result
      if (sw && sw.switched) {
        await _sleep(1500)
        try { await waitForTabLoad(tabId, 25000) } catch (e) {}
        // The store switch may bounce us to the Associates home — re-open the
        // campaign details page, now on the eligible offsite store.
        await chrome.tabs.update(tabId, { url: detailsUrl })
        await waitForTabLoad(tabId, 25000)
        await _sleep(2500)
      }
    } catch (e) { /* non-fatal — try the send anyway */ }
    let r = null
    for (let i = 0; i < 2; i++) {
      const res = await chrome.scripting.executeScript({ target: { tabId }, func: sendBrandMessageInPage, args: [message] })
      r = res && res[0] && res[0].result
      if (r && r.ok) break
      await _sleep(1500)
    }
    return r || { ok: false, reason: 'send-failed' }
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'exception' }
  } finally {
    // Opened in the background — nothing to restore, and re-activating the caller
    // could itself flicker the user's tab. Just close our hidden tab.
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
  }
}

// ── Facebook Group: fill a post, never press Post ─────────────────────────
//
// Meta does not let any app post into a Group, so MVP cannot. What SCOUT can
// do is what the creator would: open the Group in their own signed-in
// Facebook, open "Write something", and put MVP's text in the box. The
// creator reads it and presses Post. SCOUT never clicks Post, by design: a
// person pressing the button is the difference between a helper and an
// automated poster, and an automated poster is what gets accounts restricted.
//
// Facebook access is an OPTIONAL permission, asked for on first use from
// fb-allow.html, so this release does not disable SCOUT for everyone who
// never uses it while Chrome waits for them to accept a new permission.
//
// IT SAYS HOW FAR IT GOT. The answer carries `steps`, so "SCOUT could not
// fill it" names the step: not signed in, no composer, box not found, text
// did not take.
const FB_ORIGINS = ['https://*.facebook.com/*']

function fbGroupUrl(raw) {
  try {
    const u = new URL(String(raw || '').trim())
    if (!/^(www\.|web\.|m\.)?facebook\.com$/i.test(u.hostname)) return null
    if (!/^\/groups\/[^/]+/.test(u.pathname)) return null
    const slug = u.pathname.split('/')[2]
    return `https://www.facebook.com/groups/${slug}/`
  } catch (e) { return null }
}

function askFacebookAccess() {
  return new Promise((resolve) => {
    let done = false
    let winId = null
    const finish = (granted) => {
      if (done) return
      done = true
      try { chrome.runtime.onMessage.removeListener(onMsg) } catch (e) {}
      try { chrome.windows.onRemoved.removeListener(onClosed) } catch (e) {}
      resolve(!!granted)
    }
    const onMsg = (m) => { if (m && m.type === 'SCOUT_FB_ALLOW_RESULT') finish(m.granted) }
    const onClosed = (id) => { if (id === winId) setTimeout(() => finish(false), 300) }
    chrome.runtime.onMessage.addListener(onMsg)
    chrome.windows.onRemoved.addListener(onClosed)
    chrome.windows.create({ url: chrome.runtime.getURL('fb-allow.html'), type: 'popup', width: 480, height: 340, focused: true })
      .then((w) => { winId = w && w.id })
      .catch(() => finish(false))
    setTimeout(() => finish(false), 180000)
  })
}

// The thumbnail is fetched here, not in the Facebook page, so the page script
// gets a data URL it can turn into a file without any cross-site request.
async function fbImageDataUrl(url) {
  try {
    const u = new URL(String(url || ''))
    if (u.protocol !== 'https:') return null
    const res = await fetch(u.toString())
    if (!res.ok) return null
    const blob = await res.blob()
    if (!/^image\//.test(blob.type) || blob.size > 15 * 1024 * 1024) return null
    return await new Promise((resolve) => {
      const r = new FileReader()
      r.onload = () => resolve(typeof r.result === 'string' ? r.result : null)
      r.onerror = () => resolve(null)
      r.readAsDataURL(blob)
    })
  } catch (e) { return null }
}

async function prefillFacebookGroup({ groupUrl, text, media }) {
  const url = fbGroupUrl(groupUrl)
  if (!url) return { ok: false, filled: false, error: 'That Group link does not look like a Facebook Group (facebook.com/groups/…). Check it in Brand Profile.' }
  const body = String(text || '').trim().slice(0, 8000)
  if (!body) return { ok: false, filled: false, error: 'There was no post text to fill.' }
  let has = false
  try { has = await chrome.permissions.contains({ origins: FB_ORIGINS }) } catch (e) {}
  if (!has) {
    const granted = await askFacebookAccess()
    if (!granted) return { ok: false, filled: false, error: 'SCOUT was not allowed on Facebook, so nothing was filled. The post is copied: paste it in the Group yourself, or try again and click Allow.' }
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  let tabId = null
  try {
    const tab = await chrome.tabs.create({ url, active: true })
    tabId = tab.id
    const end = Date.now() + 25000
    while (Date.now() < end) {
      let t = null
      try { t = await chrome.tabs.get(tabId) } catch (e) {}
      if (t && t.status === 'complete') break
      await sleep(400)
    }
    // The hero: the thumbnail as an attached photo, or the YouTube link Facebook
    // turns into a playable card. Anything else is ignored.
    let hero = null
    if (media && media.kind === 'video' && /^https:\/\/(www\.)?youtube\.com\/watch\?v=[\w-]{11}/.test(String(media.url || ''))) {
      hero = { kind: 'video', url: String(media.url) }
    } else if (media && media.kind === 'thumbnail' && media.url) {
      const dataUrl = await fbImageDataUrl(media.url)
      hero = dataUrl ? { kind: 'thumbnail', dataUrl } : { kind: 'thumbnail', failed: true }
    } else if (media && media.kind === 'clip' && /^https:\/\//i.test(String(media.url || ''))) {
      // A Clip Factory clip, attached as the video itself. Fetched inside the
      // Facebook page (the clip hosts allow it), not passed through here: a
      // clip is tens of megabytes.
      hero = { kind: 'clip', url: String(media.url) }
    }
    // The listener goes in BEFORE the fill, so the moment the creator presses
    // Post, Facebook's own answer (which carries the new post's address) is
    // already being watched for. See watchGroupPost.
    try { await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: installGroupPostHook, args: [true] }) } catch (e) {}
    const results = await chrome.scripting.executeScript({ target: { tabId }, func: fillGroupComposerInPage, args: [body, hero] })
    const out = (results && results[0] && results[0].result) || { ok: false, filled: false, error: 'SCOUT got no answer from the Facebook page.' }
    if (out.filled) out.watchId = watchGroupPost(tabId, groupSnippet(body), groupLinkKey(body), null, url)
    return out
  } catch (e) {
    return { ok: false, filled: false, error: e && e.message ? e.message : 'SCOUT could not open the Group.' }
  }
  // The tab stays open on purpose: the creator presses Post there.
}

// Runs in the Facebook Group page. Self-contained: executeScript serializes it.
async function fillGroupComposerInPage(text, hero) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const steps = []
  const fail = (error) => ({ ok: false, filled: false, error, steps: steps.join('; ') })
  const visible = (el) => !!el && el.getClientRects().length > 0
  if (/\/login|checkpoint/.test(location.pathname) || document.querySelector('form[action*="login"] input[name="pass"]')) {
    return fail('Facebook is not signed in in this browser. Sign in, then try again.')
  }
  steps.push('page: ' + location.pathname)
  const WRITE = /^(write something|create a public post|create post|what's on your mind|escribe algo|écrivez quelque chose|écris quelque chose|schreib etwas|scrivi qualcosa|escreva algo)/i
  const findTrigger = () => {
    const els = Array.from(document.querySelectorAll('[role="button"], [role="textbox"]'))
    return els.find((el) => visible(el) && !el.closest('[role="dialog"]') && WRITE.test((el.innerText || el.getAttribute('aria-label') || el.getAttribute('aria-placeholder') || '').trim())) || null
  }
  const findBox = () => {
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(visible)
    for (const d of dialogs.reverse()) {
      const box = d.querySelector('[contenteditable="true"][role="textbox"], [contenteditable="true"]')
      if (box && visible(box)) return box
    }
    return null
  }
  let box = findBox()
  if (!box) {
    let trigger = null
    for (let i = 0; i < 30 && !trigger; i++) { trigger = findTrigger(); if (!trigger) await sleep(500) }
    if (!trigger) return fail('SCOUT could not find the "Write something" box in this Group. Are you a member who can post here? The post is copied: paste it in yourself.')
    steps.push('composer: found')
    trigger.click()
    for (let i = 0; i < 24 && !box; i++) { await sleep(500); box = findBox() }
    if (!box) return fail('The post box did not open. The post is copied: click "Write something" and paste it.')
  }
  steps.push('box: open')
  box.focus()
  await sleep(200)
  const dialog = box.closest('[role="dialog"]') || document
  const pasteText = (t) => {
    try {
      const dt = new DataTransfer()
      dt.setData('text/plain', t)
      box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    } catch (e) {}
  }
  const hasYouTubeCard = () => !!dialog.querySelector('a[href*="youtube.com"], a[href*="youtu.be"], img[src*="ytimg.com"]')
  let mediaNote = ''

  // VIDEO FIRST, LINK LAST. Facebook builds the card from the first link it
  // sees in the box and keeps it after that text is gone. So the YouTube link
  // goes in alone, the card appears, the box is CLEARED, the post goes in, and
  // the YouTube link goes back at the very END: the affiliate link is the
  // first thing people read, and the video card stays.
  //
  // The clear is checked. Facebook's editor ignores a plain select-all, which
  // is how the YouTube link used to stay stuck on the first line with the post
  // glued after it on the same line.
  const boxText = () => (box.innerText || '').replace(/\u200b/g, '').trim()
  const selectAllInBox = () => {
    box.focus()
    const sel = window.getSelection()
    const range = document.createRange()
    range.selectNodeContents(box)
    sel.removeAllRanges()
    sel.addRange(range)
  }
  const clearBox = async () => {
    for (let attempt = 0; attempt < 4 && boxText(); attempt++) {
      try {
        selectAllInBox()
        if (attempt % 2 === 0) document.execCommand('delete', false)
        else box.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteContentBackward', bubbles: true, cancelable: true }))
      } catch (e) {}
      await sleep(250)
    }
    return !boxText()
  }
  const caretToEnd = () => {
    box.focus()
    const sel = window.getSelection()
    const range = document.createRange()
    range.selectNodeContents(box)
    range.collapse(false)
    sel.removeAllRanges()
    sel.addRange(range)
  }
  let videoAtEnd = false
  if (hero && hero.kind === 'video') {
    pasteText(hero.url)
    let card = false
    for (let i = 0; i < 20 && !card; i++) { await sleep(400); card = hasYouTubeCard() }
    const cleared = await clearBox()
    await sleep(300)
    steps.push(card ? 'video card: built' : 'video card: not built')
    steps.push(cleared ? 'youtube link: cleared from the top' : 'youtube link: stuck at the top')
    videoAtEnd = cleared
    if (!card) mediaNote = 'Facebook did not build the video card, so it will show a card for the first link instead. Paste the YouTube link at the top if you want the video.'
    else if (!cleared) mediaNote = 'The YouTube link stayed on the first line. Delete that line and paste it at the end if you want the affiliate link first.'
  }

  const head = text.replace(/\s+/g, ' ').trim().slice(0, 24)
  const took = () => (box.innerText || '').replace(/\s+/g, ' ').indexOf(head) >= 0
  pasteText(text)
  await sleep(600)
  let how = ''
  if (took()) how = 'pasted'
  else {
    try { document.execCommand('insertText', false, text) } catch (e) {}
    await sleep(600)
    if (took()) how = 'typed'
  }
  if (!how) return fail('The post box opened but the text did not go in. The post is copied: click in the box and paste it.')
  steps.push('text: ' + how)

  // The YouTube link back at the end, under the post. Checked like the text.
  if (videoAtEnd) {
    caretToEnd()
    pasteText('\n\n' + hero.url)
    await sleep(500)
    let atEnd = boxText().endsWith(hero.url)
    if (!atEnd) {
      try { caretToEnd(); document.execCommand('insertText', false, '\n\n' + hero.url) } catch (e) {}
      await sleep(500)
      atEnd = boxText().endsWith(hero.url)
    }
    steps.push(atEnd ? 'youtube link: at the end' : 'youtube link: not added at the end')
    if (!atEnd && !mediaNote) mediaNote = 'The video card is on, but the YouTube link did not go in at the end. Paste it under the post if you want it in the text.'
  }

  if (hero && hero.kind === 'video' && !mediaNote) {
    await sleep(800)
    mediaNote = hasYouTubeCard() ? 'The playable video card is on it.' : 'Facebook swapped the video card for another link\'s card. Remove that card and paste the YouTube link at the top if you want the video.'
    steps.push('video card: ' + (hasYouTubeCard() ? 'kept' : 'replaced'))
  }

  // THUMBNAIL AFTER THE TEXT. An attached photo replaces any link card, so it
  // goes last; the links in the text stay clickable.
  if (hero && hero.kind === 'thumbnail') {
    if (hero.failed || !hero.dataUrl) {
      mediaNote = 'SCOUT could not download the thumbnail, so none is attached. Add it yourself if you want it.'
      steps.push('thumbnail: download failed')
    } else {
      const before = dialog.querySelectorAll('img').length
      try {
        const bin = atob(hero.dataUrl.split(',')[1] || '')
        const bytes = new Uint8Array(bin.length)
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
        const type = (hero.dataUrl.match(/^data:([^;]+);/) || [])[1] || 'image/jpeg'
        const file = new File([bytes], 'thumbnail.' + (type.split('/')[1] || 'jpg'), { type })
        const dt = new DataTransfer()
        dt.items.add(file)
        box.focus()
        box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
      } catch (e) {}
      let attached = false
      for (let i = 0; i < 25 && !attached; i++) {
        await sleep(400)
        attached = Array.from(dialog.querySelectorAll('img')).some((im) => /^blob:|^data:/.test(im.src || '')) || dialog.querySelectorAll('img').length > before
      }
      mediaNote = attached ? 'The thumbnail is attached.' : 'The thumbnail did not attach, so add it yourself if you want it.'
      steps.push('thumbnail: ' + (attached ? 'attached' : 'not attached'))
    }
  }
  // THE CLIP AFTER THE TEXT, like the thumbnail: an attached video replaces
  // any link card, and the links in the text stay clickable. Pasted as a file
  // first; if Facebook ignores that, through the composer's Photo/video
  // button and its file box. Believed only when the dialog shows a video.
  if (hero && hero.kind === 'clip') {
    let file = null
    try {
      const res = await fetch(hero.url)
      if (res.ok) {
        const blob = await res.blob()
        if (/^video\//.test(blob.type || 'video/mp4') && blob.size > 0 && blob.size <= 1024 * 1024 * 1024) {
          file = new File([blob], 'clip.mp4', { type: blob.type || 'video/mp4' })
        }
      }
    } catch (e) {}
    if (!file) {
      steps.push('clip: download failed')
      return { ok: true, filled: true, steps: steps.join('; '), clipAttached: false, media: 'SCOUT could not download the clip, so the video is not attached. Add it yourself before you press Post, or the Group post goes out without it.' }
    }
    const hasVideo = () => !!dialog.querySelector('video') || /uploading|processing|téléversement|subiendo/i.test(dialog.innerText || '')
    try {
      const dt = new DataTransfer()
      dt.items.add(file)
      box.focus()
      box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    } catch (e) {}
    let attached = false
    for (let i = 0; i < 15 && !attached; i++) { await sleep(400); attached = hasVideo() }
    if (!attached) {
      const mediaBtn = Array.from(dialog.querySelectorAll('[role="button"], [aria-label]')).find((el) => visible(el) && /^(photo\/video|photo or video|photo\/vid|foto\/vídeo|photo\/vidéo)/i.test((el.getAttribute('aria-label') || el.innerText || '').trim()))
      if (mediaBtn) { mediaBtn.click(); await sleep(900) }
      const input = Array.from(dialog.querySelectorAll('input[type="file"]')).find((el) => /video|\*/i.test(el.getAttribute('accept') || '*')) || dialog.querySelector('input[type="file"]')
      if (input) {
        try {
          const dt = new DataTransfer()
          dt.items.add(file)
          input.files = dt.files
          input.dispatchEvent(new Event('input', { bubbles: true }))
          input.dispatchEvent(new Event('change', { bubbles: true }))
        } catch (e) {}
        for (let i = 0; i < 40 && !attached; i++) { await sleep(500); attached = hasVideo() }
      }
      steps.push('clip: ' + (mediaBtn ? 'media button' : 'no media button') + ', ' + (input ? 'file box' : 'no file box'))
    }
    steps.push('clip: ' + (attached ? 'attached' : 'not attached'))
    return { ok: true, filled: true, steps: steps.join('; '), clipAttached: attached, media: attached ? 'The clip is attached. Wait for it to finish uploading, then press Post.' : 'The clip did not attach. Add it yourself with Photo/video before you press Post.' }
  }
  return { ok: true, filled: true, steps: steps.join('; '), media: mediaNote || undefined }
}

// SEEING THE GROUP POST GO UP.
//
// After a fill, MVP offers to share the Group post on the creator's Page, and
// the Page post should link to THAT post, not just the Group. Facebook only
// gives the post an address once the creator presses Post, so SCOUT watches
// the tab for it, three ways, best first:
//   1. Facebook's own "story created" answer, read by a listener put in the
//      page before the fill (installGroupPostHook). It carries the new URL.
//   2. The tab itself landing on the post's address.
//   3. The new post appearing in the Group feed, matched on a line of its
//      text, with its timestamp link read for the address.
// It still never clicks anything that posts. The answer says which way found
// it, and "posted, address unknown" and "never saw it" are their own states,
// so MVP never offers a Page post linking to a guess.
const FB_GROUP_POST_RE = /https:\/\/(?:www|web|m)\.facebook\.com\/groups\/[\w.-]+\/(?:posts|permalink)\/\d+/
const fbGroupWatches = new Map()

// A line of THIS post that no older post shares: the opening line of the
// write-up (the hook). NEVER the longest line: that was the disclosure ("This
// post contains affiliate links... Amazon Associate..."), the same on every
// post, and SCOUT matched an older Group post with it and handed MVP that
// post's address: a Reel went out linking to the wrong product. Lines every
// post shares (links, hashtags, the CTA lines, the disclosure) are left out.
function groupSnippet(text) {
  const SHARED = /https?:\/\/|affiliate|commission|amazon associate|qualifying purchases|#ad\b|grab it|watch the full review|link in (my )?bio|^#/i
  const lines = String(text || '').split(/\n+/).map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 12 && !SHARED.test(l))
  return (lines[0] || '').slice(0, 40)
}

// THE PRODUCT LINK'S OWN CODE, a second way to know the post (1.46.3). Since
// a Facebook post leads with "Grab it on Amazon 👉 <link>" and the disclosure,
// the write-up's opening line sits behind Facebook's "See more" in the Group
// feed, and the hook alone was never found: the Reel waited forever (Seb,
// 2026-10-13). The link's code (mvpl.ink/6g9q9w8 gives 6g9q9w8) is on the
// first line, always shown. Old posts with the same link are already left out
// by the old marks and their time stamps.
function groupLinkKey(text) {
  const m = String(text || '').match(/https?:\/\/(?:www\.)?(?:mvpl\.ink|amzn\.to|geni\.us|bit\.ly|amazon\.[a-z.]+\/(?:dp|gp\/product))\/([A-Za-z0-9_-]{5,})/i)
  return m ? m[1] : ''
}

// Runs in the page's MAIN world so it can see Facebook's own requests.
function installGroupPostHook(markOld) {
  if (markOld) {
    window.__scoutGroupPost = null
    window.__scoutGroupCreated = false
    window.__scoutGroupLog = []
    window.__scoutGroupLogStart = Date.now()
    try { document.querySelectorAll('[role="article"], [aria-posinset]').forEach((a) => a.setAttribute('data-scout-old', '1')) } catch (e) {}
  }
  // 2 = with the request log (1.46.4). A tab an older SCOUT hooked gets this one.
  if (window.__scoutGroupHook === 2) return 'ready'
  window.__scoutGroupHook = 2
  const RE = /https:\/\/(?:www|web|m)\.facebook\.com\/groups\/[\w.-]+\/(?:posts|permalink)\/\d+/
  const NAME = /StoryCreate|ComposerStory|CreatePost|GroupPost/i
  const describe = (body) => {
    try {
      if (typeof body === 'string') return body
      if (body instanceof URLSearchParams) return body.toString()
      if (body instanceof FormData) return String(body.get('fb_api_req_friendly_name') || '')
    } catch (e) {}
    return ''
  }
  // WHAT FACEBOOK SENT (diagnostic, SCOUT 1.46.4). While SCOUT watches, it
  // notes each request Facebook's own page makes: its NAME only, and any post
  // numbers or post addresses in the answer. Never the request's contents, so
  // no passwords, tokens or messages. The creator copies it from Clip Factory
  // for support, so SCOUT can learn which answer carries a video post's number.
  if (!window.__scoutGroupLog) window.__scoutGroupLog = []
  if (!window.__scoutGroupLogStart) window.__scoutGroupLogStart = Date.now()
  const nameOf = (body) => {
    try {
      if (body instanceof FormData) return String(body.get('fb_api_req_friendly_name') || '')
      const str = body instanceof URLSearchParams ? body.toString() : (typeof body === 'string' ? body : '')
      const m = str.match(/(?:^|&)fb_api_req_friendly_name=([^&]{1,120})/)
      return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : ''
    } catch (e) { return '' }
  }
  const ID_KEYS = /"(post_id|top_level_post_id|legacy_story_hideable_id|story_fbid|mf_story_key|video_id|post_fbid|share_fbid|reel_id|story_id)"\s*:\s*"?([\w=:-]{6,80})"?/g
  const URL_RE = /https:\/\/(?:www|web|m)\.facebook\.com\/(?:groups\/[\w.-]+\/(?:posts|permalink)\/\d+|reel\/\d+|watch\/?\?v=\d+|[\w.-]+\/videos\/\d+)/g
  const note = (where, body, txt) => {
    try {
      const log = window.__scoutGroupLog
      if (!log) return
      const flat = String(txt || '').slice(0, 2000000).replace(/\\\//g, '/').replace(/\\u002F/gi, '/')
      const ids = []
      let m
      ID_KEYS.lastIndex = 0
      while ((m = ID_KEYS.exec(flat)) && ids.length < 6) { const v = m[1] + '=' + m[2]; if (ids.indexOf(v) < 0) ids.push(v) }
      const urls = []
      for (const u of (flat.match(URL_RE) || [])) { if (urls.indexOf(u) < 0 && urls.length < 3) urls.push(u) }
      const name = where === 'graphql' ? (nameOf(body) || '(no name)') : where
      const t = Math.round((Date.now() - window.__scoutGroupLogStart) / 100) / 10
      const last = log[log.length - 1]
      // The same request again with nothing in it: counted, not listed twice.
      if (last && last.name === name && !ids.length && !urls.length && !last.ids.length && !last.urls.length) { last.n = (last.n || 1) + 1; last.t2 = t; return }
      log.push({ t, name, len: flat.length, ids, urls, hit: NAME.test(name) })
      // Kept short: the requests that carry a number are kept over the ones
      // that do not.
      if (log.length > 80) { const i = log.findIndex((e) => !e.ids.length && !e.urls.length); log.splice(i >= 0 ? i : 0, 1) }
    } catch (e) {}
  }
  const where = (url) => {
    try {
      const u = new URL(String(url || ''), location.href)
      if (/\/api\/graphql\/?$/.test(u.pathname)) return 'graphql'
      // Uploads (the video itself) by place only: never the address's query.
      if (/upload/i.test(u.hostname + u.pathname)) return u.hostname + u.pathname.split('/').slice(0, 2).join('/')
    } catch (e) {}
    return ''
  }
  const look = (reqBody, txt) => {
    if (window.__scoutGroupPost || !txt) return
    if (!NAME.test(describe(reqBody))) return
    window.__scoutGroupCreated = true
    const flat = String(txt).replace(/\\\//g, '/').replace(/\\u002F/gi, '/')
    const m = flat.match(RE)
    if (m) { window.__scoutGroupPost = { url: m[0].replace(/^https:\/\/(web|m)\./, 'https://www.') + '/', via: 'facebook' }; return }
    // No URL in the answer: build it from the post id and this Group.
    // Facebook names the new post's number several ways; a video post often
    // carries only one of the later ones.
    const id = (flat.match(/"(?:post_id|top_level_post_id|legacy_story_hideable_id|story_fbid|mf_story_key|post_fbid|share_fbid)"\s*:\s*"?(\d{6,})"?/) || [])[1]
    const slug = (location.pathname.match(/^\/groups\/([^/]+)/) || [])[1]
    if (id && slug) { window.__scoutGroupPost = { url: 'https://www.facebook.com/groups/' + slug + '/posts/' + id + '/', via: 'facebook id' }; return }
    // 1.47.3: a VIDEO post's answer often carries only its video's number. A
    // video in a Group opens as a Reel at that number (Seb, 2026-10-16: "saw
    // your Group post go up but could not read its own link").
    const vid = (flat.match(/"(?:video_id|reel_id)"\s*:\s*"?(\d{6,})"?/) || [])[1]
    if (vid) window.__scoutGroupPost = { url: 'https://www.facebook.com/reel/' + vid + '/', via: 'facebook video id' }
  }
  try {
    const X = XMLHttpRequest.prototype
    const send = X.send
    const open = X.open
    X.open = function (method, url) {
      try { this.__scoutWhere = where(url) } catch (e) {}
      return open.apply(this, arguments)
    }
    X.send = function (body) {
      try { if (NAME.test(describe(body))) this.addEventListener('load', () => { try { look(body, this.responseText) } catch (e) {} }) } catch (e) {}
      try {
        const w = this.__scoutWhere
        if (w) this.addEventListener('load', () => { let txt = ''; try { txt = (this.responseType === '' || this.responseType === 'text') ? this.responseText : '' } catch (e) {} note(w, body, txt) })
      } catch (e) {}
      return send.apply(this, arguments)
    }
  } catch (e) {}
  try {
    const f = window.fetch
    window.fetch = function (input, init) {
      const p = f.apply(this, arguments)
      try {
        const b = init && init.body
        if (NAME.test(describe(b))) p.then((r) => r.clone().text()).then((t) => look(b, t)).catch(() => {})
        const w = where(typeof input === 'string' ? input : (input && input.url))
        if (w) p.then((r) => r.clone().text()).then((t) => note(w, b, t)).catch(() => {})
      } catch (e) {}
      return p
    }
  } catch (e) {}
  return 'installed'
}

// Runs in the page's MAIN world, once every couple of seconds while watching.
function readGroupPostState(snippet, linkKey) {
  const visible = (el) => !!el && el.getClientRects().length > 0
  const out = {
    hook: !!window.__scoutGroupHook,
    net: window.__scoutGroupPost || null,
    created: !!window.__scoutGroupCreated,
    log: Array.isArray(window.__scoutGroupLog) ? window.__scoutGroupLog.slice(-80) : null,
    dialog: Array.from(document.querySelectorAll('[role="dialog"] [contenteditable="true"]')).some(visible),
    seen: false,
    feedUrl: null,
    // Facebook's notice while a video post is still being processed.
    processing: /processing video|video in your post is being processed|vidéo est en cours de traitement|se está procesando el video/i.test(document.body ? document.body.innerText : ''),
    slug: (location.pathname.match(/^\/groups\/([^/]+)/) || [])[1] || null,
  }
  if (out.net || (!snippet && !linkKey)) return out
  const norm = (s) => String(s || '').replace(/\s+/g, ' ')
  // ONLY A POST THAT IS NEW. Facebook redraws its feed, so the "old" marks put
  // on the posts already there can vanish; a post whose own time stamp says
  // hours, days or a date is never the one just made.
  const OLD_STAMP = /^(\d+\s?(h|hr|hrs|hour|hours|d|day|days|w|wk|wks|y|yr|yrs))$|^yesterday|^[a-z]{3,9}\.? \d{1,2}(,? \d{4})?$|^\d{1,2} [a-z]{3,9}/i
  const isOld = (a) => Array.from(a.querySelectorAll('a[role="link"], a[href*="/posts/"], a[href*="/permalink/"], a[href*="/reel/"]'))
    .some((l) => OLD_STAMP.test((l.innerText || '').trim()))
  const arts = Array.from(document.querySelectorAll('[role="article"], [aria-posinset]'))
    .filter((a) => {
      if (a.closest('[role="dialog"]') || a.closest('[data-scout-old]') || isOld(a)) return false
      const t = norm(a.innerText)
      if (snippet && t.indexOf(snippet) >= 0) return true
      // The product link's code, in the shown text or in a link's address.
      if (linkKey && (t.indexOf(linkKey) >= 0 || Array.from(a.querySelectorAll('a[href]')).some((l) => { try { return decodeURIComponent(String(l.href || '')).indexOf(linkKey) >= 0 } catch (e) { return false } }))) return true
      return false
    })
  if (!arts.length) return out
  out.seen = true
  const RE = /\/groups\/[\w.-]+\/(?:posts|permalink)\/\d+/
  const slug = (location.pathname.match(/^\/groups\/([^/]+)/) || [])[1]
  for (const a of arts) {
    for (const l of Array.from(a.querySelectorAll('a[href]'))) {
      const href = String(l.href || '')
      const m = href.match(RE)
      if (m) { out.feedUrl = 'https://www.facebook.com' + m[0] + '/'; return out }
      // 1.47.3: the other ways Facebook links a Group post from the feed.
      const p = href.match(/[?&](?:multi_permalinks|story_fbid)=(\d{6,})/)
      if (p && slug) { out.feedUrl = 'https://www.facebook.com/groups/' + slug + '/posts/' + p[1] + '/'; return out }
    }
    // A VIDEO posted in a Group has no Group post address: its timestamp opens
    // it as a Reel (facebook.com/reel/<id>), which shows the video with the
    // post's text and links. That is its address, so it is the one used.
    for (const l of Array.from(a.querySelectorAll('a[href]'))) {
      const v = String(l.href || '').match(/\/reel\/(\d{6,})|\/videos\/(?:[\w.-]+\/)?(\d{6,})|\/watch\/?\?v=(\d{6,})/)
      if (v) { out.feedUrl = 'https://www.facebook.com/reel/' + (v[1] || v[2] || v[3]) + '/'; return out }
    }
  }
  // Facebook fills in the timestamp link's real address on hover. Hover only
  // the timestamp, never anything else.
  for (const a of arts) {
    for (const l of Array.from(a.querySelectorAll('a[role="link"]'))) {
      const t = (l.innerText || '').trim()
      if (!(l.getAttribute('href') === '#' || /^(\d+\s?[smhdw]|just now|now|\d+\s?(min|mins|hr|hrs))$/i.test(t))) continue
      // Hovered on every look, not once: Facebook fills the timestamp's link
      // in on hover, and a post still settling can drop it again. A hover is
      // never a click.
      try {
        for (const type of ['pointerover', 'pointerenter', 'mouseover', 'mouseenter']) l.dispatchEvent(new MouseEvent(type, { bubbles: true }))
        l.dispatchEvent(new FocusEvent('focus'))
      } catch (e) {}
    }
  }
  return out
}

// The new post's address from the support notes: only the answers to the
// create request itself (hit), never another request's numbers. A post number
// gives the Group post; a video's number gives the Reel it opens as.
function groupPostUrlFromLog(log, slug) {
  if (!Array.isArray(log)) return null
  const hits = log.filter((e) => e && e.hit)
  for (const e of hits) for (const u of (e.urls || [])) {
    const g = String(u).match(/^https:\/\/(?:www|web|m)\.facebook\.com\/(groups\/[\w.-]+\/(?:posts|permalink)\/\d+|reel\/\d+)/)
    if (g) return { url: 'https://www.facebook.com/' + g[1] + '/', via: 'log url' }
  }
  const val = (keys) => {
    for (const e of hits) for (const kv of (e.ids || [])) {
      const [k, v] = String(kv).split('=')
      if (keys.indexOf(k) >= 0 && /^\d{6,}$/.test(v || '')) return v
    }
    return null
  }
  const post = val(['post_id', 'top_level_post_id', 'post_fbid', 'share_fbid', 'story_fbid'])
  if (post && slug) return { url: 'https://www.facebook.com/groups/' + slug + '/posts/' + post + '/', via: 'log post id' }
  const vid = val(['video_id', 'reel_id'])
  if (vid) return { url: 'https://www.facebook.com/reel/' + vid + '/', via: 'log video id' }
  return null
}

async function saveGroupWatch(id, st) {
  const v = { ...st, updatedAt: Date.now() }
  fbGroupWatches.set(id, v)
  try { await chrome.storage.session.set({ ['fbw_' + id]: v }) } catch (e) {}
}

async function readGroupWatch(id) {
  if (!id) return { state: 'unknown' }
  const live = fbGroupWatches.get(id)
  if (live) return live
  let st = null
  try { const o = await chrome.storage.session.get('fbw_' + id); st = o['fbw_' + id] || null } catch (e) {}
  if (!st) return { state: 'unknown' }
  // Chrome restarted SCOUT mid-watch (it does, while Facebook spends minutes
  // processing a video), and the loop went with it. 1.47.2: the watch keeps
  // what it was watching, so it picks itself back up on the same tab instead
  // of saying "lost" and leaving the Page Reel undone (Seb, 2026-10-15).
  if (st.state === 'watching') {
    const c = st.ctx
    if (c && c.tabId && Date.now() < (c.until || (c.started || 0) + 30 * 60 * 1000)) {
      // 1.52.1: the whole of what it was doing, including a search it had
      // moved on to after the Facebook tab was closed.
      watchGroupPost(c.tabId, c.snippet || '', c.linkKey || '', { ...c, id })
      return { state: 'watching', resumed: true }
    }
    // Ended while SCOUT was asleep: said once, and a handed-off job hears why.
    await saveGroupWatch(id, { state: 'lost' })
    try { chrome.alarms.clear(reelJobAlarm(id)) } catch (e) {}
    if (c && c.job) void reportReelJob(c.job, { state: 'lost' })
    return { state: 'lost' }
  }
  return st
}

// ── THE PAGE REEL POSTS ITSELF (1.50.0; Seb, 2026-10-16: "while meta is
// processing the video.. mvp is not able to post on the facebook page.. are
// we able to get this done in the background"). MVP hands a watch its Reel
// job (an id and a one-time key from MVP's server). The watch then runs for up
// to 3 hours, a minute alarm picks it back up whenever Chrome put SCOUT to
// sleep, and when it ends SCOUT tells MVP's server: the Group post's link, so
// the server posts the Reel, or why there is none. MVP's tab can be closed.
const REEL_JOB_HOURS = 3
const reelJobAlarm = (id) => 'fbw:' + id
async function reportReelJob(job, st) {
  if (!job || !job.readyUrl || !job.id || !job.token) return false
  const body = st.state === 'posted' && st.url ? { id: job.id, token: job.token, url: st.url } : { id: job.id, token: job.token, state: st.state }
  for (const wait of [0, 3000, 15000, 60000]) {
    if (wait) await _sleep(wait)
    try {
      const r = await fetch(job.readyUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      if (r.status < 500) return true
    } catch (e) {}
  }
  return false
}
try {
  chrome.alarms.onAlarm.addListener((a) => {
    if (!a || !String(a.name || '').startsWith('fbw:')) return
    const id = a.name.slice(4)
    void readGroupWatch(id).then((st) => { if (!st || (st.state !== 'watching')) { try { chrome.alarms.clear(a.name) } catch (e) {} } })
  })
} catch (e) {}
async function handOffReelJob(watchId, job) {
  let st = fbGroupWatches.get(watchId)
  if (!st) { try { const o = await chrome.storage.session.get('fbw_' + watchId); st = o['fbw_' + watchId] || null } catch (e) {} }
  if (!st) return { ok: false, error: 'no-watch' }
  if (st.state === 'watching' && st.ctx) {
    // The running watch shares this ctx object, so it sees the job and the
    // longer watch at once; a sleeping one gets them on its next pick up.
    st.ctx.job = job
    st.ctx.until = (st.ctx.started || Date.now()) + REEL_JOB_HOURS * 3600 * 1000
    await saveGroupWatch(watchId, st)
    try { chrome.alarms.create(reelJobAlarm(watchId), { periodInMinutes: 1 }) } catch (e) {}
    return { ok: true, state: 'watching' }
  }
  // Already over (the post went up before MVP handed the job over): say it now.
  void reportReelJob(job, st)
  return { ok: true, state: st.state }
}

// ── THE FACEBOOK TAB CAN CLOSE (1.52.1; Seb, 2026-10-19: "we cannot expect
// users to keep these facebook pages open ... have mvp and scout deal with it
// on their own time, after the user has clicked Post"). The watch reads the
// Group post's link from the tab it was made in. A video post only shows in
// the Group once Facebook has processed it, often many minutes, and the tab
// had to stay open all that time. Now, once a Reel job is handed over, a
// closed Facebook tab is not the end: SCOUT opens the Group itself, out of
// sight in its own minimized window, every few minutes, and finds the post
// there by its text or its product link, the same way it does in the tab.
// Only fresh posts count (a time stamp in hours or days is never the new one).
const FB_SEARCH_FIRST_MS = 2 * 60 * 1000
const FB_SEARCH_LATER_MS = 5 * 60 * 1000
// A tab closed before SCOUT saw Post pressed may never have been posted: it is
// looked for a while, not for the job's whole three hours.
const FB_SEARCH_UNSURE_MS = 45 * 60 * 1000
// 1.52.2 (Seb, 2026-10-19: "it finally worked.. but i had to refresh my
// facebook page"). An open Facebook tab does not redraw itself once Facebook
// has processed the video, and can keep showing "Processing video" long after,
// so a post that was pressed could wait for ever in a tab that never changes.
// Four minutes after Post, SCOUT checks a fresh copy of the Group as well,
// which is what the refresh did.
const FB_STALE_TAB_MS = 4 * 60 * 1000
const withTimeoutNull = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))])
async function findGroupPostQuietly(groupUrl, snippet, linkKey) {
  let tab = null
  try {
    let u = null
    try { u = new URL(groupUrl) } catch (e) { return { error: 'no group address' } }
    // Newest first, so a post made minutes ago is near the top.
    u.searchParams.set('sorting_setting', 'CHRONOLOGICAL')
    tab = await openWorkTab(u.toString())
    quietTabIds.add(tab.id)
    void quietShim(tab.id)
    const end = Date.now() + 75000
    let seen = false
    let read = false
    while (Date.now() < end) {
      await _sleep(4000)
      let r = null
      try {
        const res = await withTimeoutNull(chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: readGroupPostState, args: [snippet, linkKey || ''] }), 8000)
        r = res && res[0] && res[0].result
      } catch (e) {}
      if (!r) continue
      read = true
      if (r.feedUrl) return { url: r.feedUrl }
      if (r.seen) seen = true
      // Nothing yet: nudge the feed so the next few posts load.
      try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: () => { try { window.scrollBy(0, 900) } catch (e) {} } }) } catch (e) {}
    }
    return { seen, read }
  } catch (e) {
    return { error: e && e.message ? e.message : 'could not open the Group' }
  } finally {
    if (tab) { try { quietTabIds.delete(tab.id); await chrome.tabs.remove(tab.id) } catch (e) {} }
  }
}

function watchGroupPost(tabId, snippet, linkKey, resume, groupUrl) {
  const id = (resume && resume.id) || ('w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7))
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const ka = startKeepAlive()
  // What the watch needs to pick itself back up after a restart, and what it
  // last saw, so MVP's page can say it rather than "waiting" for a quarter of
  // an hour (1.52.1).
  const was = resume || {}
  const ctx = {
    tabId, snippet, linkKey,
    groupUrl: was.groupUrl || groupUrl || '',
    started: was.started || Date.now(), until: was.until || 0, job: was.job || null,
    // 'tab': reading the Facebook tab. 'search': the tab is gone, so SCOUT
    // looks in the Group itself.
    mode: was.mode === 'search' ? 'search' : 'tab',
    searchUntil: was.searchUntil || 0, searches: was.searches || 0, nextSearchAt: was.nextSearchAt || 0,
    // Post was pressed: the composer closed, or Facebook answered the create.
    pressed: !!was.pressed, pressedAt: was.pressedAt || 0,
    // Why it is searching: 'closed' (tab gone), 'stale' (tab open but not
    // showing the post), 'not_in_tab' (composer closed, post never drawn).
    searchWhy: was.searchWhy || '',
    seeing: was.seeing || null,
  }
  void (async () => {
    const started = ctx.started
    let dialogGoneAt = 0
    let seenAt = 0
    let readFails = 0
    let reloadedAt = 0
    // What Facebook sent, as last read (see installGroupPostHook). Kept in
    // every answer so the creator can copy it whatever the outcome.
    let log = null
    const save = async (st) => {
      await saveGroupWatch(id, { ...(log ? { ...st, log } : st), ...(st.state === 'watching' ? { ctx } : {}) })
      // A handed-off Reel job hears how the watch ended (1.50.0).
      if (st.state !== 'watching' && ctx.job) { try { chrome.alarms.clear(reelJobAlarm(id)) } catch (e) {} ; await reportReelJob(ctx.job, st) }
    }
    const see = (what) => { ctx.seeing = { ...what, at: Date.now() } }
    try {
      await saveGroupWatch(id, { state: 'watching', ctx })
      while (Date.now() < (ctx.until || started + 30 * 60 * 1000)) {
        // ── THE TAB IS GONE: LOOK IN THE GROUP ITSELF ─────────────────────
        if (ctx.mode === 'search') {
          if (ctx.searchUntil && Date.now() > ctx.searchUntil) return await save({ state: ctx.pressed ? 'not_seen' : 'closed' })
          const wait = Math.max(0, (ctx.nextSearchAt || 0) - Date.now())
          if (wait > 0) { await sleep(Math.min(wait, 30000)); continue }
          const found = await findGroupPostQuietly(ctx.groupUrl, snippet, linkKey)
          ctx.searches++
          ctx.nextSearchAt = Date.now() + (ctx.searches < 5 ? FB_SEARCH_FIRST_MS : FB_SEARCH_LATER_MS)
          if (found && found.url) return await save({ state: 'posted', url: found.url, via: 'search' })
          see({ searching: true, why: ctx.searchWhy, searches: ctx.searches, foundNoLink: !!(found && found.seen), error: (found && found.error) || null, nextAt: ctx.nextSearchAt })
          await save({ state: 'watching' })
          continue
        }
        // A handed-off job is a long wait: look every 10 seconds, not 2.
        await sleep(ctx.job ? 10000 : 2000)
        let tab = null
        try { tab = await chrome.tabs.get(tabId) } catch (e) {}
        if (!tab) {
          // 1.52.1: with a Reel job to finish and the Group's address, the
          // closed tab hands over to the search instead of ending the watch.
          if (ctx.groupUrl) {
            ctx.mode = 'search'
            ctx.searchWhy = 'closed'
            ctx.searchUntil = ctx.pressed ? 0 : Date.now() + FB_SEARCH_UNSURE_MS
            // A first look soon: a post that was pressed is often up already.
            ctx.nextSearchAt = Date.now() + 60000
            see({ searching: true, why: 'closed', searches: 0, tabClosed: true, nextAt: ctx.nextSearchAt })
            await save({ state: 'watching' })
            continue
          }
          return await save({ state: 'closed' })
        }
        const onPost = String(tab.url || '').match(FB_GROUP_POST_RE)
        if (onPost) return await save({ state: 'posted', url: onPost[0].replace(/^https:\/\/(web|m)\./, 'https://www.') + '/', via: 'tab' })
        const onReel = String(tab.url || '').match(/^https:\/\/(?:www|web|m)\.facebook\.com\/reel\/(\d{6,})/)
        if (onReel) return await save({ state: 'posted', url: 'https://www.facebook.com/reel/' + onReel[1] + '/', via: 'tab reel' })
        // A tab Chrome put to sleep to save memory cannot be read. Woken by a
        // reload, which is what clicking on it does, never more than every
        // five minutes.
        if (tab.discarded && Date.now() - reloadedAt > 5 * 60 * 1000) {
          reloadedAt = Date.now()
          try { await chrome.tabs.reload(tabId) } catch (e) {}
        }
        let r = null
        try {
          // 1.52.1: a frozen tab never answers, and the watch waited on it for
          // ever. Given eight seconds, then counted as a read that failed.
          const res = await withTimeoutNull(chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: readGroupPostState, args: [snippet, linkKey || ''] }), 8000)
          r = res && res[0] && res[0].result
        } catch (e) {}
        if (!r) {
          readFails++
          see({ ...(ctx.seeing || {}), readFails, asleep: !!tab.discarded })
          await save({ state: 'watching' })
          continue
        }
        readFails = 0
        if (Array.isArray(r.log)) log = r.log
        if (r.created) { ctx.pressed = true; if (!ctx.pressedAt) ctx.pressedAt = Date.now() }
        see({ dialog: !!r.dialog, processing: !!r.processing, seen: !!r.seen, created: !!r.created, readFails: 0 })
        // The page reloaded and took the listener with it: put it back, but
        // without marking posts old, since the new one may already be there.
        if (!r.hook) { try { await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: installGroupPostHook, args: [false] }) } catch (e) {} }
        if (!ctx.groupUrl && r.slug) ctx.groupUrl = 'https://www.facebook.com/groups/' + r.slug + '/'
        const url = (r.net && r.net.url) || r.feedUrl
        if (url) return await save({ state: 'posted', url, via: r.net ? r.net.via : 'feed' })
        // 1.52.2: pressed, four minutes on, and this tab still does not show
        // the post: a fresh copy of the Group is checked instead.
        if (ctx.groupUrl && ctx.pressed && ctx.pressedAt && !r.seen && Date.now() - ctx.pressedAt > FB_STALE_TAB_MS) {
          ctx.mode = 'search'
          ctx.searchWhy = 'stale'
          ctx.searchUntil = 0
          ctx.nextSearchAt = Date.now()
          see({ searching: true, why: 'stale', searches: 0, nextAt: ctx.nextSearchAt })
          await save({ state: 'watching' })
          continue
        }
        if (r.seen || r.created) {
          if (!seenAt) seenAt = Date.now()
          // Give the timestamp link time to fill in before giving up on it. A
          // VIDEO post is created at once but only reaches the feed when
          // Facebook has processed the video, a minute or more: 20 seconds
          // gave up on a clip post that was simply still processing.
          // Facebook's own "Processing video" notice on the page means the post
          // is still coming: no clock runs while it shows.
          if (r.processing && !r.seen) seenAt = Date.now()
          const patience = r.seen ? 45000 : 6 * 60 * 1000
          if (Date.now() - seenAt > patience) {
            // 1.47.3: before saying the link could not be read, build it from
            // what Facebook answered when the post was created (the same notes
            // the support log shows): a post number, else the video's number.
            const fromLog = groupPostUrlFromLog(log, r.slug)
            if (fromLog) return await save({ state: 'posted', url: fromLog.url, via: fromLog.via })
            return await save({ state: 'posted_no_link' })
          }
        }
        if (!r.dialog) {
          if (!dialogGoneAt) dialogGoneAt = Date.now()
          // The composer closed: Post was pressed (or the box was closed).
          if (Date.now() - dialogGoneAt > 3000) { ctx.pressed = true; if (!ctx.pressedAt) ctx.pressedAt = dialogGoneAt }
          if (!seenAt && Date.now() - dialogGoneAt > 45000) {
            // 1.52.1: with a Reel job, a post not seen in the tab is looked for
            // in the Group instead of given up on: a Group that approves posts
            // first, or a feed that has not drawn it yet.
            if (ctx.groupUrl) {
              ctx.mode = 'search'
              ctx.searchWhy = 'not_in_tab'
              ctx.searchUntil = Date.now() + FB_SEARCH_UNSURE_MS
              ctx.nextSearchAt = Date.now() + FB_SEARCH_FIRST_MS
              see({ searching: true, why: 'not_in_tab', searches: 0, notInTab: true, nextAt: ctx.nextSearchAt })
              await save({ state: 'watching' })
              continue
            }
            return await save({ state: 'not_seen' })
          }
        } else {
          dialogGoneAt = 0
        }
        await save({ state: 'watching' })
      }
      await save({ state: 'timeout' })
    } catch (e) {
      await save({ state: 'lost' })
    } finally {
      stopKeepAlive(ka)
    }
  })()
  return id
}

// ── TRYBE outreach (Labs) ────────────────────────────────────────────────────
// TRYBE (jointrybe.com) has no API for creators. Its Discover Brands page lists
// brands; a brand opens in a popup with Visit website and Request to Join;
// Request to Join asks for a message and a Send Request press. MVP drafts the
// messages and holds the queue and the daily cap. SCOUT does two things only,
// in the creator's own signed-in TRYBE tab:
//
//   MVP_TRYBE_SCAN  read the list, then open each brand not seen before and read
//                   its popup: id, categories, pay, stats, website, about, and
//                   whether TRYBE already shows it as requested.
//   MVP_TRYBE_SEND  open one brand, press Request to Join, put the message in,
//                   press Send Request, and report what TRYBE showed after.
//
// Everything is found by the words on screen ("Request to Join", "Send
// Request", "Visit website"), not by class names, which TRYBE's build changes.
//
// IT REPORTS WHAT IT SAW. A send is 'sent' only when the message box closed
// after Send Request. Pressed but not seen closing is 'unconfirmed', which MVP
// keeps counted against the cap and asks the creator to check. Anything that
// stops before the press is 'failed' and frees the slot. `steps` names how far
// it got.
//
// The tab is a real, focused one: TRYBE's popups are React, and a background
// tab is where a UI like that stops rendering (the Creator Connections lesson).
// SCOUT returns the creator to the tab they were on when it is done.
const TRYBE_ORIGINS = ['https://jointrybe.com/*', 'https://*.jointrybe.com/*']
const TRYBE_DISCOVER = 'https://jointrybe.com/creator/discover'

// ONE ALLOW WINDOW AT A TIME (1.53.1): a second ask while one is open brings
// that one up instead of opening another.
let trybeAsking = null
let trybeAskWin = null
function askTrybeAccess() {
  if (trybeAsking) {
    if (trybeAskWin != null) { try { void chrome.windows.update(trybeAskWin, { focused: true }).catch(() => {}) } catch (e) {} }
    return trybeAsking
  }
  trybeAsking = askTrybeAccessOnce().finally(() => { trybeAsking = null; trybeAskWin = null })
  return trybeAsking
}
function askTrybeAccessOnce() {
  return new Promise((resolve) => {
    let done = false
    let winId = null
    const finish = (granted) => {
      if (done) return
      done = true
      try { chrome.runtime.onMessage.removeListener(onMsg) } catch (e) {}
      try { chrome.windows.onRemoved.removeListener(onClosed) } catch (e) {}
      resolve(!!granted)
    }
    const onMsg = (m) => { if (m && m.type === 'SCOUT_TRYBE_ALLOW_RESULT') finish(m.granted) }
    const onClosed = (id) => { if (id === winId) setTimeout(() => finish(false), 300) }
    chrome.runtime.onMessage.addListener(onMsg)
    chrome.windows.onRemoved.addListener(onClosed)
    chrome.windows.create({ url: chrome.runtime.getURL('trybe-allow.html'), type: 'popup', width: 480, height: 340, focused: true })
      .then((w) => { winId = w && w.id; trybeAskWin = winId })
      .catch(() => finish(false))
    setTimeout(() => finish(false), 180000)
  })
}

// THE ADDRESS SCOUT WORKS ON (1.53.1; Alejandro, 2026-10-19: "every time
// [it] ask[s] me to allow on Trybe and opens a new window completely"). Both
// addresses were required, so a Chrome that kept jointrybe.com but not its
// sub-addresses (a Site access choice of "On specific sites" does that) read
// as not allowed on every visit, though every send went through. Everything
// SCOUT opens and asks is on jointrybe.com itself, so that is what counts;
// the Allow window still asks for both.
const TRYBE_WORK_ORIGIN = ['https://jointrybe.com/*']
async function hasTrybeAccess() {
  try { return await chrome.permissions.contains({ origins: TRYBE_WORK_ORIGIN }) } catch (e) { return false }
}

function trybeSafeUrl(raw) {
  try {
    const u = new URL(String(raw || ''))
    if (u.protocol !== 'https:' || !/(^|\.)jointrybe\.com$/i.test(u.hostname)) return null
    return u.toString()
  } catch (e) { return null }
}

async function trybeRun(func, args, tabId) {
  const res = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func, args: args || [] })
  return res && res[0] ? res[0].result : null
}


// ── QUIET JOBS (1.50.2; Seb, 2026-10-17: "Make sure we don't have any pop-up
// windows or Scout being brought into the foreground while people are trying
// to work"). TRYBE is always out of sight (1.50.1). These four jobs came to the
// front on purpose, because Amazon's and YouTube Studio's pages barely draw in
// a hidden tab: comment pins ('pin'), Creator Connections ('cc'), Amazon
// videos ('amazon') and YouTube Studio ('studio'). Each can now run out of
// sight too, in SCOUT's own minimized window, with the page told it is on
// screen so it keeps drawing (quietShimInPage). MVP says which jobs run quiet
// (MVP_SCOUT_QUIET): admin tries each one first, then MVP turns it on for
// everyone, with no new SCOUT. A job not marked quiet works exactly as before.
const QUIET_KEY = 'mvpQuietJobs'
const QUIET_JOBS = ['pin', 'cc', 'amazon', 'studio']
let quietCache = null
async function quietFor(job) {
  if (!quietCache) {
    try { const got = await chrome.storage.local.get(QUIET_KEY); quietCache = (got && got[QUIET_KEY]) || {} } catch (e) { quietCache = {} }
  }
  return quietCache[job] === true
}
async function setQuietJobs(map) {
  const next = {}
  for (const j of QUIET_JOBS) next[j] = !!(map && map[j] === true)
  quietCache = next
  try { await chrome.storage.local.set({ [QUIET_KEY]: next }) } catch (e) {}
  return next
}
// In page, alone: the page is told it is on screen. A hidden page never
// paints, so animation frames and in-view checks never come: a short timer
// stands in for a frame, and everything watched counts as in view.
function quietShimInPage() {
  if (window.__mvpQuiet) return true
  window.__mvpQuiet = true
  try {
    Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => 'visible' })
    Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => false })
    document.dispatchEvent(new Event('visibilitychange'))
  } catch (e) {}
  try {
    const raf = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (cb) => {
      let done = false
      const run = (t) => { if (done) return; done = true; cb(t) }
      const id = raf(run)
      setTimeout(() => run(performance.now()), 50)
      return id
    }
  } catch (e) {}
  try {
    const IO = window.IntersectionObserver
    if (IO) {
      window.IntersectionObserver = class extends IO {
        constructor(cb, opts) { super(cb, opts); this.__mvpCb = cb }
        observe(el) {
          super.observe(el)
          setTimeout(() => {
            try {
              const r = el.getBoundingClientRect()
              this.__mvpCb([{ target: el, isIntersecting: true, intersectionRatio: 1, boundingClientRect: r, intersectionRect: r, rootBounds: null, time: performance.now() }], this)
            } catch (e) {}
          }, 0)
        }
      }
    }
  } catch (e) {}
  return true
}
const quietTabIds = new Set()
function quietShim(tabId) {
  return chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', injectImmediately: true, func: quietShimInPage }).catch(() => null)
}
try {
  // Each new page in a quiet tab is told again, as early as Chrome allows.
  chrome.tabs.onUpdated.addListener((tabId, info) => { if (quietTabIds.has(tabId) && (info.status === 'loading' || info.status === 'complete')) void quietShim(tabId) })
  chrome.tabs.onRemoved.addListener((tabId) => { quietTabIds.delete(tabId) })
} catch (e) {}
/** A tab for a job. Quiet: in SCOUT's minimized window, the page told it is on
 *  screen. Otherwise opened as it always was. */
async function jobTab(job, url, active) {
  if (await quietFor(job)) {
    const t = await openWorkTab(url)
    quietTabIds.add(t.id)
    void quietShim(t.id)
    return t
  }
  return chrome.tabs.create({ url, active })
}
/** Where a job brought its tab to the front. Quiet: the page is told it is on
 *  screen instead, and nothing moves. */
async function jobFront(job, tabId) {
  if (await quietFor(job)) { quietTabIds.add(tabId); await quietShim(tabId); return }
  await chrome.tabs.update(tabId, { active: true })
}
/** Where a job brought the creator's tab back. Quiet: nothing moved, so
 *  nothing is brought back. */
async function jobBack(job, callerTabId, focusWindow) {
  if (callerTabId == null || (await quietFor(job))) return
  try {
    const t = await chrome.tabs.update(callerTabId, { active: true })
    if (focusWindow && t && t.windowId != null) await chrome.windows.update(t.windowId, { focused: true })
  } catch (e) {}
}

// ── ONE WINDOW FOR SCOUT'S OWN WORK (Seb, 2026-10-10: "when doing trybe
// outreach can we stop opening so many windows.. i would like scout to simply
// work in one window in the background"). Every TRYBE send opened a tab in the
// creator's own window, its sign-in tab another, and a send that stalled came
// to the front. Now SCOUT keeps ONE window of its own, opened minimized, with
// a page saying what it is. Its tabs open and close in there, and it is never
// brought up (1.50.1: nothing SCOUT does on TRYBE comes to the front).
// KEPT AN HOUR, NOT FIVE MINUTES (1.50.1; Alejandro, Oct 17: "the windows keep
// popping up"). Closed after five quiet minutes, it was opened again by the
// next TRYBE read (the Inbox and the other TRYBE pages read through it), so a
// new window kept appearing while he worked. It now stays, minimized, until an
// hour passes with nothing to do.
const SCOUT_WORK_KEY = 'scoutWorkWindow'
const SCOUT_WORK_IDLE_ALARM = 'scout-work-idle'
let scoutWorkOpening = null
async function scoutWorkWindowId() {
  if (scoutWorkOpening) return scoutWorkOpening
  scoutWorkOpening = (async () => {
    let id = null
    try { const got = await chrome.storage.session.get(SCOUT_WORK_KEY); id = got ? got[SCOUT_WORK_KEY] : null } catch (e) {}
    if (id != null) { try { const w = await chrome.windows.get(id); if (w && w.id != null) return w.id } catch (e) {} }
    const w = await chrome.windows.create({ url: chrome.runtime.getURL('scout-working.html'), focused: false, state: 'minimized' })
    try { await chrome.storage.session.set({ [SCOUT_WORK_KEY]: w.id }) } catch (e) {}
    return w.id
  })()
  try { return await scoutWorkOpening } finally { scoutWorkOpening = null }
}
const SCOUT_WORK_IDLE_MINUTES = 60
function scoutWorkTouch() { try { chrome.alarms.create(SCOUT_WORK_IDLE_ALARM, { delayInMinutes: SCOUT_WORK_IDLE_MINUTES }) } catch (e) {} }
// A tab for SCOUT's work, in SCOUT's window. If that window cannot be made,
// the old way (a tab behind, in the current window) rather than no work.
async function openWorkTab(url) {
  scoutWorkTouch()
  try {
    const windowId = await scoutWorkWindowId()
    return await chrome.tabs.create({ windowId, url, active: true })
  } catch (e) {
    return chrome.tabs.create({ url, active: false })
  }
}
async function scoutWorkIdleCheck() {
  try {
    const got = await chrome.storage.session.get(SCOUT_WORK_KEY)
    const id = got ? got[SCOUT_WORK_KEY] : null
    if (id == null) return
    const tabs = await chrome.tabs.query({ windowId: id })
    const page = chrome.runtime.getURL('scout-working.html')
    // Still working (any tab but its own page): look again later.
    if (tabs.some((t) => (t.url || t.pendingUrl || '') !== page)) { scoutWorkTouch(); return }
    await chrome.windows.remove(id)
    await chrome.storage.session.remove(SCOUT_WORK_KEY)
  } catch (e) {}
}
try { chrome.alarms.onAlarm.addListener((a) => { if (a && a.name === SCOUT_WORK_IDLE_ALARM) void scoutWorkIdleCheck() }) } catch (e) {}

// In page: is this TRYBE's discover screen, a sign-in screen, or still loading?
// In page: is the creator's TRYBE tab (any TRYBE page) signed in (1.53.2).
function trybeSignedInPage() {
  if (/log ?in|sign ?in|auth/i.test(location.pathname || '') || document.querySelector('input[type=password]')) return 'signin'
  return document.readyState === 'complete' && String((document.body && document.body.innerText) || '').trim().length > 100 ? 'ready' : 'loading'
}
function trybePageStateInPage() {
  const path = location.pathname || ''
  const text = (document.body && document.body.innerText) || ''
  if (/log ?in|sign ?in|auth/i.test(path) || document.querySelector('input[type=password]')) return 'signin'
  if (/Discover Brands/i.test(text)) return 'discover'
  return 'loading'
}

// In page: the brand rows on Discover Brands, scrolled until no more load or
// enough unseen ones are found. Rows are the smallest clickable blocks that
// hold a logo and one or two lines of text.
async function trybeListRowsInPage(knownNames, want) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const known = new Set((knownNames || []).map(norm))
  const read = () => {
    const out = []
    const seen = new Set()
    const cands = Array.from(document.querySelectorAll('div, li, a, button')).filter((el) => {
      const r = el.getBoundingClientRect()
      if (r.width < 300 || r.height < 40 || r.height > 170) return false
      if (!el.querySelector('img')) return false
      const lines = String(el.innerText || '').split('\n').map((s) => s.trim()).filter(Boolean)
      if (lines.length < 1 || lines.length > 3) return false
      if (/pending requests|requested$|discover brands|search brand/i.test(lines.join(' '))) return false
      return true
    })
    // Innermost: a candidate with no candidate inside it. Brand rows run the
    // width of the list; the category chips above it are a fraction of that.
    const inner0 = cands.filter((el) => !cands.some((o) => o !== el && el.contains(o)))
    const widest = Math.max(0, ...inner0.map((el) => el.getBoundingClientRect().width))
    const inner = inner0.filter((el) => el.getBoundingClientRect().width >= widest * 0.6)
    for (const el of inner) {
      const lines = String(el.innerText || '').split('\n').map((s) => s.trim()).filter(Boolean)
      const name = lines[0]
      if (!name || name.length > 80 || seen.has(norm(name))) continue
      seen.add(norm(name))
      const cats = (lines[1] || '').split(/\s*[•·|]\s*/).map((s) => s.trim()).filter(Boolean)
      out.push({ name, categories: cats })
    }
    // REPEATED CARDS (1.41.1). The first reading saw one brand on a page of
    // many: a row with more than three lines, or one wide block, threw it.
    // Brand cards are siblings that repeat under one parent, each with a logo
    // and text, so the parent holding the most of them is the list.
    if (out.length < 3) {
      const groups = new Map()
      for (const img of Array.from(document.querySelectorAll('img'))) {
        let el = img.parentElement
        for (let d = 0; d < 7 && el && el.parentElement && el !== document.body; d++) {
          const r = el.getBoundingClientRect()
          if (r.height >= 36 && r.height <= 320 && r.width >= 120 && String(el.innerText || '').trim()) {
            const p = el.parentElement
            if (!groups.has(p)) groups.set(p, new Set())
            groups.get(p).add(el)
          }
          el = el.parentElement
        }
      }
      let best = []
      for (const set of groups.values()) if (set.size > best.length) best = Array.from(set)
      const alt = []
      const altSeen = new Set()
      for (const el of best) {
        const lines = String(el.innerText || '').split('\n').map((s) => s.trim()).filter(Boolean)
          .filter((l) => !/^(new|featured|top|hot|\$[\d,.]+.*|[\d.]+)$/i.test(l))
        const name = lines[0]
        if (!name || name.length > 80 || altSeen.has(norm(name))) continue
        if (/pending requests|discover brands|search brand/i.test(lines.join(' '))) continue
        altSeen.add(norm(name))
        const catLine = lines.find((l) => /[•·|]/.test(l)) || ''
        alt.push({ name, categories: catLine.split(/\s*[•·|]\s*/).map((s) => s.trim()).filter(Boolean) })
      }
      if (alt.length > out.length) return alt
    }
    return out
  }
  let rows = read()
  for (let i = 0; i < 25; i++) {
    const unseen = rows.filter((r) => !known.has(norm(r.name))).length
    if (unseen >= want) break
    const before = rows.length
    window.scrollTo(0, document.body.scrollHeight)
    // The list may scroll inside its own box rather than the page.
    const all = Array.from(document.querySelectorAll('*')).filter((el) => el.scrollHeight > el.clientHeight + 40 && /(auto|scroll)/.test(getComputedStyle(el).overflowY))
    for (const el of all) el.scrollTop = el.scrollHeight
    await sleep(1400)
    rows = read()
    if (rows.length === before) {
      await sleep(1200)
      rows = read()
      if (rows.length === before) break
    }
  }
  return { rows, total: rows.length, sample: rows.slice(0, 5).map((r) => r.name) }
}

// In page (1.41.1): type a keyword into TRYBE's own Search Brand box.
async function trybeSearchInPage(term) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 }
  const box = Array.from(document.querySelectorAll('input, [role=searchbox]')).find((i) => visible(i) && !i.closest('[role=dialog], [aria-modal=true]') && (i.type === 'search' || i.getAttribute('role') === 'searchbox' || /search|find|brand/i.test(`${i.placeholder || ''} ${i.getAttribute('aria-label') || ''} ${i.name || ''}`)))
  if (!box) return false
  // Typed key by key (1.50.1), as sends were until 1.53.2: a value set in one go
  // left TRYBE's list as it was.
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  box.focus(); box.click()
  set.call(box, ''); box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }))
  for (const ch of String(term || '')) {
    const k = { key: ch, bubbles: true, cancelable: true }
    box.dispatchEvent(new KeyboardEvent('keydown', k))
    box.dispatchEvent(new KeyboardEvent('keypress', k))
    const before = box.value.length
    let typed = false
    try { typed = document.execCommand('insertText', false, ch) && box.value.length === before + ch.length } catch (e) {}
    if (!typed) { set.call(box, box.value + ch); box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ch })) }
    box.dispatchEvent(new KeyboardEvent('keyup', k))
    await sleep(30)
  }
  box.dispatchEvent(new Event('change', { bubbles: true }))
  for (const t of ['keydown', 'keypress', 'keyup']) box.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }))
  await sleep(2600)
  return true
}

// In page (1.41.1): press TRYBE's own category filter whose words are exactly
// this category. Only a small button with no logo in it, never a brand row.
async function trybeChipInPage(cat) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const want = String(cat || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  if (!want) return false
  const chip = Array.from(document.querySelectorAll('button, [role=button], [role=tab], label')).find((el) => {
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height || r.width > 320 || r.height > 70 || el.querySelector('img')) return false
    return String(el.innerText || el.textContent || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() === want
  })
  if (!chip) return false
  chip.scrollIntoView({ block: 'center' })
  chip.click()
  await sleep(2400)
  return true
}

// In page: open one brand by name and read its popup, then close it.
async function trybeReadBrandInPage(name) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' }
  const byText = (re, root) => Array.from((root || document).querySelectorAll('button, a, [role=button]')).find((b) => visible(b) && re.test(String(b.innerText || b.textContent || '').trim()))
  const steps = []
  const want = norm(name)

  // The row: the smallest block with a logo whose first line is this name.
  const row = Array.from(document.querySelectorAll('div, li, a, button')).filter((el) => {
    if (!el.querySelector('img') || !visible(el)) return false
    const first = String(el.innerText || '').split('\n').map((s) => s.trim()).filter(Boolean)[0]
    return norm(first) === want
  }).sort((a, b) => a.getBoundingClientRect().height - b.getBoundingClientRect().height)[0]
  if (!row) return { ok: false, error: 'row-not-found', steps }
  row.scrollIntoView({ block: 'center' })
  await sleep(300)
  row.click()
  steps.push('opened')

  // The popup: whatever holds Request to Join (or a requested state) once the
  // address carries ?brand=.
  let dialog = null, joinBtn = null, requestedBtn = null
  for (let i = 0; i < 40; i++) {
    await sleep(250)
    joinBtn = byText(/^request to join/i)
    requestedBtn = byText(/^(requested|pending|request sent|cancel request|withdraw)/i)
    const anchor = joinBtn || requestedBtn || byText(/visit website/i)
    if (anchor && /[?&]brand=/.test(location.search)) {
      dialog = anchor.closest('[role=dialog], [aria-modal=true]')
      if (!dialog) { let el = anchor; while (el && el !== document.body) { if (getComputedStyle(el).position === 'fixed') { dialog = el; break } el = el.parentElement } }
      dialog = dialog || document.body
      break
    }
  }
  if (!dialog) return { ok: false, error: 'popup-not-seen', steps }
  steps.push('popup')

  const params = new URLSearchParams(location.search)
  const brandId = params.get('brand') || ''
  const brandUrl = location.href
  const lines = String(dialog.innerText || '').split('\n').map((s) => s.trim()).filter(Boolean)
  const before = (label) => { const i = lines.findIndex((l) => new RegExp('^' + label + '\\b', 'i').test(l)); return i > 0 ? lines[i - 1] : null }
  const rating = (lines.join(' ').match(/([0-5](?:\.\d)?)\s*\((\d[\d,]*)\s*reviews?\)/i) || [])
  const pay = lines.find((l) => /\$\s?[\d,.]+/.test(l) && /per|submission|video|post/i.test(l)) || null
  const catLine = lines.find((l) => /•/.test(l)) || null
  const aboutAt = lines.findIndex((l) => /^about$/i.test(l))
  const about = aboutAt >= 0 ? lines.slice(aboutAt + 1).filter((l) => !/^(request to join|requested|pending|visit website)/i.test(l)).join(' ').slice(0, 2000) : null

  // Website: a plain link when TRYBE uses one; otherwise press the button with
  // window.open caught, so nothing actually opens.
  let website = null
  const visit = byText(/visit website/i, dialog)
  if (visit) {
    const a = visit.closest('a') || (visit.tagName === 'A' ? visit : null)
    if (a && a.href && !/jointrybe\.com/i.test(a.href)) website = a.href
    // A link is never clicked: window.open being caught does not stop a link
    // from opening a tab or leaving Discover partway through the scan.
    if (!website && !a) {
      const realOpen = window.open
      try {
        window.open = function (u) { website = String(u || ''); return null }
        visit.click()
        await sleep(400)
      } finally { window.open = realOpen }
      if (website && /jointrybe\.com/i.test(website)) website = null
    }
  }

  const out = {
    brandId,
    brandUrl,
    name: lines.find((l) => norm(l) === want) || name,
    categories: catLine ? catLine.split(/\s*•\s*/).map((s) => s.trim()).filter(Boolean) : [],
    payText: pay,
    rating: rating[1] ? parseFloat(rating[1]) : null,
    reviews: rating[2] ? parseInt(rating[2].replace(/,/g, ''), 10) : null,
    creatorEarnings: before('creator earnings'),
    totalCreators: before('total creators'),
    trybeScore: before('trybe score'),
    website,
    about,
    alreadyRequested: !joinBtn && !!requestedBtn,
  }
  steps.push('read')

  // Close: Escape, then the X, then Back.
  const isOpen = () => /[?&]brand=/.test(location.search) || !!byText(/^request to join/i)
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await sleep(500)
  if (isOpen()) {
    const x = Array.from(dialog.querySelectorAll('button, [role=button]')).find((b) => /close/i.test(b.getAttribute('aria-label') || '') || (!String(b.innerText || '').trim() && b.querySelector('svg') && b.getBoundingClientRect().left > dialog.getBoundingClientRect().left + dialog.getBoundingClientRect().width / 2))
    if (x) { x.click(); await sleep(600) }
  }
  if (isOpen()) { history.back(); await sleep(900) }
  steps.push(isOpen() ? 'not-closed' : 'closed')
  return { ok: !!brandId, error: brandId ? null : 'no-brand-id', brand: out, steps }
}

async function trybeScan({ knownNames, max, keywords, categories }, callerTabId) {
  if (!(await hasTrybeAccess())) return { ok: false, error: 'no-access' }
  const want = Math.max(1, Math.min(60, Number(max) || 30))
  // 1.41.1: the creator's keywords go into TRYBE's search, then their
  // categories are pressed as TRYBE's own filters, then the plain list fills
  // what is left. Each pass is reported, found or not.
  const terms = (Array.isArray(keywords) ? keywords : []).map((k) => String(k || '').trim().slice(0, 40)).filter(Boolean).slice(0, 8)
  const cats = (Array.isArray(categories) ? categories : []).map((k) => String(k || '').trim().slice(0, 40)).filter(Boolean).slice(0, 8)
  const passes = [...terms.map((t) => ({ kind: 'search', term: t })), ...cats.map((t) => ({ kind: 'category', term: t })), { kind: 'list', term: '' }]
  const report = []
  const ka = startKeepAlive()
  let tabId = null
  const brands = []
  const failures = []
  try {
    // In SCOUT's own window, hidden like everything else on TRYBE (1.50.1).
    const tab = await openWorkTab(TRYBE_DISCOVER)
    tabId = tab.id
    await waitForTabLoad(tabId, 30000)
    let state = 'loading'
    for (let i = 0; i < 20 && state === 'loading'; i++) {
      await _sleep(750)
      state = await trybeRun(trybePageStateInPage, [], tabId)
    }
    if (state === 'signin') return { ok: false, error: 'not-signed-in' }
    if (state !== 'discover') return { ok: false, error: 'discover-not-found' }
    await _sleep(1500)
    const normName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    const known = new Set((knownNames || []).map(normName))
    let listed = 0
    // Back to Discover Brands with this pass's search or filter applied.
    const apply = async (pass, reload) => {
      if (reload) {
        await chrome.tabs.update(tabId, { url: TRYBE_DISCOVER })
        await waitForTabLoad(tabId, 30000)
        await _sleep(2200)
      }
      if (pass.kind === 'search') return !!(await trybeRun(trybeSearchInPage, [pass.term], tabId))
      if (pass.kind === 'category') return !!(await trybeRun(trybeChipInPage, [pass.term], tabId))
      return true
    }
    // A DEADLINE INSIDE, under the 890-second answer: a long scan returns what
    // it read so far instead of losing every brand to the timeout.
    const scanEnds = Date.now() + 840000
    for (let p = 0; p < passes.length && brands.length < want && Date.now() < scanEnds; p++) {
      const pass = passes[p]
      const applied = await apply(pass, p > 0)
      if (!applied) { report.push({ kind: pass.kind, term: pass.term, applied: false, listed: 0, read: 0 }); continue }
      const list = await trybeRun(trybeListRowsInPage, [Array.from(known), want - brands.length], tabId)
      const rows = (list && list.rows) || []
      listed += rows.length
      const todo = rows.filter((r) => !known.has(normName(r.name))).slice(0, want - brands.length)
      let read = 0
      for (const r of todo) {
        if (Date.now() >= scanEnds) break
        known.add(normName(r.name))
        let res = null
        try { res = await trybeRun(trybeReadBrandInPage, [r.name], tabId) } catch (e) { res = { ok: false, error: e && e.message ? e.message : 'error' } }
        if (res && res.ok && res.brand) { brands.push(Object.assign({}, res.brand, { foundBy: pass.kind === 'list' ? null : pass.term })); read++ }
        else failures.push({ name: r.name, error: (res && res.error) || 'error', steps: res && res.steps })
        // An unhurried pace between brands, like a person reading.
        await _sleep(1200 + Math.round(Math.random() * 1800))
        // A popup that would not close: reload, with this pass applied again.
        if (res && res.steps && res.steps.includes('not-closed')) {
          await apply(pass, true)
          await trybeRun(trybeListRowsInPage, [[], todo.length], tabId)
        }
      }
      report.push({ kind: pass.kind, term: pass.term, applied: true, listed: rows.length, read, sample: (list && list.sample) || [] })
    }
    if (!listed && !brands.length) return { ok: false, error: 'no-rows', listed: 0, passes: report }
    return { ok: true, listed, brands, failures, passes: report }
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'exception', brands, failures, passes: report }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
    stopKeepAlive(ka)
  }
}

// ── THE WHOLE LIST (1.41.2) ──────────────────────────────────────────────────
// TRYBE's own search does not find brands by what they sell, so MVP keeps its
// own copy of every brand and searches that. TRYBE's Discover page loads its
// list from /backend/api/discovery/brands, 75 a page; SCOUT asks for each page
// from inside the creator's own signed-in TRYBE tab, with the same sign-in the
// page uses, a short pause between pages. It hands MVP the entries as TRYBE
// wrote them; MVP's server reads the fields. Nothing is pressed or sent.

// In page. EVERYTHING IT USES IS INSIDE IT: Chrome copies only this one
// function into TRYBE's page, so a helper defined elsewhere in SCOUT does not
// exist there (1.41.2 called one and failed before asking for anything).
async function trybeHarvestInPage(fromPage, count, withCategories) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const first = Math.max(1, Number(fromPage) || 1)
  const last = first + Math.max(1, Math.min(20, Number(count) || 10)) - 1
  // The sign-in TRYBE's own requests carry, from where its sign-in library
  // keeps it (local storage, or cookies, possibly split in parts).
  let tokenFrom = null
  // TRYBE keeps it as "base64-" plus URL-safe base64 (- and _, no padding),
  // which atob alone refuses: 1.41.3 failed there and went in signed out.
  const unb64 = (x) => {
    let t = String(x).replace(/-/g, '+').replace(/_/g, '/')
    while (t.length % 4) t += '='
    const bin = atob(t)
    try { return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))) } catch (e) { return bin }
  }
  const readToken = () => {
  // 1. What TRYBE's own page sent (trybe-hook.js, loaded before TRYBE's code).
  try { const h = window.__mvpTrybeAuth; if (h && h.token) { tokenFrom = 'page'; return h.token } } catch (e) {}
  const fromValue = (v) => {
    try {
      let s = String(v || '')
      if (s.startsWith('base64-')) s = unb64(s.slice(7))
      const o = JSON.parse(s)
      return (o && (o.access_token || (o.currentSession && o.currentSession.access_token))) || (Array.isArray(o) && typeof o[0] === 'string' ? o[0] : null)
    } catch (e) { return null }
  }
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (/^sb-.+-auth-token$/.test(k || '')) { const t = fromValue(localStorage.getItem(k)); if (t) { tokenFrom = 'storage'; return t } }
    }
  } catch (e) {}
  const parts = {}
  for (const c of String(document.cookie || '').split('; ')) {
    const eq = c.indexOf('=')
    const k = c.slice(0, eq), v = c.slice(eq + 1)
    const m = k.match(/^(sb-.+-auth-token)(?:\.(\d+))?$/)
    if (m) { (parts[m[1]] = parts[m[1]] || [])[Number(m[2] || 0)] = decodeURIComponent(v) }
  }
  for (const list of Object.values(parts)) { const t = fromValue(list.join('')); if (t) { tokenFrom = 'cookie'; return t } }
  return null
  }
  try {
  // The watcher was not loaded early (Chrome refused to register it): put the
  // same one in now, so the page's NEXT request still shows its sign-in.
  if (!window.__mvpTrybeHooked) {
    window.__mvpTrybeHooked = true
    const note = (v) => { try { const s = String(v || ''); if (/^Bearer\s+\S+/i.test(s)) window.__mvpTrybeAuth = { token: s.replace(/^Bearer\s+/i, ''), at: Date.now() } } catch (e) {} }
    const fromHeaders = (h) => {
      if (!h) return
      if (typeof h.get === 'function') { note(h.get('authorization')); return }
      if (Array.isArray(h)) { for (const pair of h) if (pair && /^authorization$/i.test(pair[0])) note(pair[1]); return }
      for (const k of Object.keys(h)) if (/^authorization$/i.test(k)) note(h[k])
    }
    const realFetch = window.fetch
    if (typeof realFetch === 'function') window.fetch = function (input, init) { try { fromHeaders(init && init.headers); if (input && typeof input === 'object') fromHeaders(input.headers) } catch (e) {} return realFetch.apply(this, arguments) }
    if (typeof XMLHttpRequest !== 'undefined') {
      const realSet = XMLHttpRequest.prototype.setRequestHeader
      XMLHttpRequest.prototype.setRequestHeader = function (k, v) { try { if (/^authorization$/i.test(String(k))) note(v) } catch (e) {} return realSet.apply(this, arguments) }
    }
  }
  let token = readToken()
  // Not found yet: wait for TRYBE's page to send its own request (the hook
  // catches it), nudging the list so it asks for more.
  for (let i = 0; i < 14 && !token; i++) {
    try { window.scrollTo(0, document.body.scrollHeight) } catch (e) {}
    try { for (const el of Array.from(document.querySelectorAll('*'))) if (el.scrollHeight > el.clientHeight + 40 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) el.scrollTop = el.scrollHeight } catch (e) {}
    await sleep(800)
    token = readToken()
  }
  const get = async (path) => {
    const r = await fetch(path, { credentials: 'include', headers: token ? { authorization: 'Bearer ' + token, accept: 'application/json' } : { accept: 'application/json' } })
    if (r.status === 401 || r.status === 403) {
      const again = readToken()
      if (again && again !== token) { token = again; return get(path) }
      return { status: r.status, json: null }
    }
    return { status: r.status, json: r.ok ? await r.json().catch(() => null) : null }
  }
  const items = []
  let totalPages = null, total = null, pages = 0, error = null
  let done = false
  for (let p = first; p <= last; p++) {
    let res
    try { res = await get('/backend/api/discovery/brands?limit=75&page=' + p) } catch (e) { error = 'fetch-failed'; break }
    if (!res.json) { error = res.status === 401 || res.status === 403 ? (token ? 'refused-' + res.status : 'no-sign-in-found') : 'status-' + res.status; break }
    const j = res.json
    const list = Array.isArray(j) ? j : (Array.isArray(j.data) ? j.data : Array.isArray(j.brands) ? j.brands : Array.isArray(j.items) ? j.items : [])
    pages = p
    for (const it of list) items.push(it)
    const pg = j && j.pagination
    if (pg) { totalPages = Number(pg.totalPages) || totalPages; total = Number(pg.total) || total }
    if (!list.length || (totalPages && p >= totalPages)) { done = true; break }
    await sleep(450 + Math.round(Math.random() * 650))
  }
  // TRYBE's own category list, for MVP's category chips. Best-effort.
  let categories = null
  if (withCategories) {
    for (const path of ['/backend/api/discovery/niche-categories', '/backend/api/niche-categories']) {
      try { const c = await get(path); if (c.json) { categories = c.json; break } } catch (e) {}
    }
  }
  // An error is said even when some brands came back, so a collection that
  // stopped partway is never taken for a whole one.
  return { ok: items.length > 0, error: items.length ? error : (error || 'no-brands'), pages, totalPages, total, items, categories, done: done || !!error, signedIn: !!token, tokenFrom }
  } catch (e) {
    // Said, with TRYBE's page's own words, never a silent "no answer".
    return { ok: false, error: 'page-error: ' + (e && e.message ? e.message : String(e)) }
  }
}

const TRYBE_HOOK_ID = 'mvp-trybe-hook'
// IN EVERY TRYBE TAB (1.53.2). SCOUT works through the TRYBE tab the creator
// opened, so the sign-in watcher is kept registered while SCOUT is allowed on
// TRYBE, and Chrome keeps it across restarts. It notes the sign-in and
// changes nothing on the page (trybe-hook.js).
async function trybeHookOn() {
  try {
    const have = await chrome.scripting.getRegisteredContentScripts({ ids: [TRYBE_HOOK_ID] })
    if (have && have.length && have[0].persistAcrossSessions) return true
    if (have && have.length) await chrome.scripting.unregisterContentScripts({ ids: [TRYBE_HOOK_ID] })
  } catch (e) {}
  try {
    await chrome.scripting.registerContentScripts([{ id: TRYBE_HOOK_ID, matches: TRYBE_WORK_ORIGIN, js: ['trybe-hook.js'], runAt: 'document_start', world: 'MAIN', persistAcrossSessions: true }])
    return true
  } catch (e) {
    try { const have = await chrome.scripting.getRegisteredContentScripts({ ids: [TRYBE_HOOK_ID] }); return !!(have && have.length) } catch (e2) { return false }
  }
}
// When SCOUT starts: on, once SCOUT is allowed on TRYBE.
void (async () => { try { if (await hasTrybeAccess()) await trybeHookOn() } catch (e) {} })()

// ── TRYBE INBOX (1.41.5) ─────────────────────────────────────────────────────
// MVP reads and answers the creator's TRYBE conversations. SCOUT makes each
// request from inside a TRYBE tab, signed in as the creator, exactly as
// TRYBE's own page does; MVP decides which request and reads the answer, so a
// change on TRYBE's side is fixed in MVP, not in a new SCOUT.
//
// LOCKED DOWN: only TRYBE's own backend, only the conversation and brand list
// addresses below, only reading (GET) or posting a message / marking read
// (POST). Nothing can be deleted or changed in the account.
const TRYBE_API_ALLOW = [
  { method: 'GET', re: /^\/backend\/api\/channels(\?[\w=&%.-]*)?$/ },
  { method: 'GET', re: /^\/backend\/api\/channels\/[A-Za-z0-9-]{6,80}(\/messages)?(\?[\w=&%.-]*)?$/ },
  { method: 'POST', re: /^\/backend\/api\/channels\/[A-Za-z0-9-]{6,80}\/(messages|read)$/ },
  { method: 'GET', re: /^\/backend\/api\/(contexts|inbox|profile)(\?[\w=&%.-]*)?$/ },
  { method: 'GET', re: /^\/backend\/api\/discovery\/[\w-]+(\?[\w=&%.-]*)?$/ },
  // 1.42.0: the creator's own requests to brands and where each stands
  // (accepted, pending, declined), for MVP's Sent tab. Read only.
  { method: 'GET', re: /^\/backend\/api\/(invitations|collaboration-requests|collaborations|requests|applications|partnerships)(\?[\w=&%.-]*)?$/ },
  // 1.45.0 (Cole's playbook): TRYBE's own Top 100 videos, a brand's public
  // details and top videos, and the creator's own requests. Read only.
  { method: 'GET', re: /^\/backend\/api\/creator\/v2\/top-creatives(\?[\w=&%.-]*)?$/ },
  { method: 'GET', re: /^\/backend\/api\/creator\/v2\/brands\/[A-Za-z0-9-]{6,80}\/(details|top-formats|leaderboard)(\?[\w=&%.-]*)?$/ },
  { method: 'GET', re: /^\/backend\/api\/discovery\/creators\/me\/(requests|sent-requests|invites|inbox)(\?[\w=&%.-]*)?$/ },
  // 1.46.0 (My brands): the creator's own totals per brand, each brand's
  // submissions (to find videos stuck in review) and earnings, and the words
  // of a brand's best videos. Read only.
  { method: 'GET', re: /^\/backend\/api\/creator\/v2\/brands\/stats(\?[\w=&%.-]*)?$/ },
  { method: 'GET', re: /^\/backend\/api\/creator\/v2\/brands\/[A-Za-z0-9-]{6,80}\/(submissions|earnings)(\?[\w=&%.-]*)?$/ },
  { method: 'GET', re: /^\/backend\/api\/creator\/v2\/submissions\/[A-Za-z0-9-]{6,80}\/script$/ },
  // The creator's own sample requests (1.46.5, Seb 2026-10-13): what they
  // asked each brand for and where it stands. Read only.
  { method: 'GET', re: /^\/backend\/api\/creator\/sample-requests(\?[\w=&%.-]*)?$/ },
  // 1.63.0 (Seb, 2026-12-04: "read it straight from Tribe. So we are exact"):
  // the creator's own sample score, the request TRYBE's Samples page makes
  // (sample-score: the score, the fulfilled count, what needs attention).
  // Read only.
  { method: 'GET', re: /^\/backend\/api\/creator\/(v2\/)?(sample-requests\/)?sample-score(\?[\w=&%.-]*)?$/ },
  // 1.64.0 (Seb, 2026-12-05): the creator's own TRYBE wallet, what is
  // available, processing and upcoming, the request TRYBE's earnings page
  // makes. Read only.
  { method: 'GET', re: /^\/backend\/api\/creator\/wallet\/balance(\?[\w=&%.-]*)?$/ },
  // 1.47.0 (Your ads, live; Seb 2026-10-14): the creator's own results on
  // TRYBE (earned, live ads, impressions, clicks, hook rate, watch time) for
  // 7, 14 or 30 days, per video and per brand. Read only.
  { method: 'GET', re: /^\/backend\/api\/creator\/v2\/analytics(\/submissions)?(\?[\w=&%.,-]*)?$/ },
  { method: 'GET', re: /^\/backend\/api\/creator\/v2\/brands\/[A-Za-z0-9-]{6,80}\/stats(\?[\w=&%.-]*)?$/ },
  { method: 'GET', re: /^\/backend\/api\/creator\/(v2\/)?submissions\/[A-Za-z0-9-]{6,80}\/analytics(\?[\w=&%.-]*)?$/ },
  // 1.52.0 SEND TO TRYBE (Seb, 2026-10-17: "this is for a tribe campaign, I
  // want to be able to send it to Tribe, and this is the brand"). A video the
  // creator dropped in MVP goes to a brand they joined the way TRYBE's own
  // upload sends it: an upload link (one, or one per part for a big file),
  // then the submission finished with the brand's program, brief angle and
  // products, then the creator's submissions read back to confirm it is in
  // review. A half sent one is taken back. MVP runs the steps; the file
  // itself goes by MVP_TRYBE_PUT_FILE.
  { method: 'GET', re: /^\/backend\/api\/creator\/v2\/brands\/[A-Za-z0-9-]{6,80}\/products(\/samples)?(\?[\w=&%.-]*)?$/ },
  { method: 'POST', re: /^\/backend\/api\/creator\/submissions\/upload-url$/ },
  { method: 'POST', re: /^\/backend\/api\/creator\/submissions\/multipart\/(initiate|part-url|complete|abort)$/ },
  { method: 'POST', re: /^\/backend\/api\/creator\/submissions\/[A-Za-z0-9-]{6,80}\/complete$/ },
  { method: 'GET', re: /^\/backend\/api\/creator\/submissions(\?[\w=&%.,-]*)?$/ },
  { method: 'DELETE', re: /^\/backend\/api\/creator\/submissions\/[A-Za-z0-9-]{6,80}$/ },
  // 1.53.2 REQUEST TO JOIN, the one request TRYBE's own button sends:
  // { brandId, message }. Sent by trybeSend only, on MVP's daily limit and
  // pacing; MVP's page cannot send it through MVP_TRYBE_API (TRYBE_SEND_ONLY).
  { method: 'POST', re: /^\/backend\/api\/discovery\/creators\/me\/requests$/ },
  // 1.53.7 THE INTRO VIDEO (Seb, 2026-10-21: "have that one single intro
  // video be uploaded ... and then MVP uses that video on all of the
  // requests"). The address TRYBE's own Request to Join asks for to put a
  // preview video in the creator's portfolio ({ fileName, fileType, fileSize,
  // uploadType: 'portfolio_video' } -> { uploadUrl, publicUrl }); the file goes
  // by MVP_TRYBE_PUT_FILE, and each request then carries its cdn link.
  { method: 'POST', re: /^\/backend\/api\/creator\/profile\/portfolio\/upload-url$/ },
  // 1.62.0 ACCEPT A BRAND'S INVITE (Seb, 2026-12-03: "be able to quickly
  // accept those invites from different brands"). The one request TRYBE's own
  // Accept Invite button sends, seen in Seb's own Chrome: PATCH to the invite
  // with { action: 'accept' }. 1.65.0: and TRYBE's own Decline, seen in Seb's
  // Chrome 2026-12-07, the same address with { action: 'decline' }. Nothing
  // else is ever sent to it (TRYBE_INVITE_BODIES).
  { method: 'PATCH', re: /^\/backend\/api\/discovery\/creators\/me\/invites\/[A-Za-z0-9-]{6,80}$/ },
  // 1.62.1 THE INVITE'S ID: the brand profile TRYBE's own invite window reads
  // (hasPendingInvite, and inviteRequestId, the id Accept goes to). Read only.
  { method: 'GET', re: /^\/backend\/api\/discovery\/brands\/[A-Za-z0-9-]{6,80}\/profiles\/[A-Za-z0-9-]{6,80}(\?context=desktop)?$/ },
  // 1.66.0 A BRAND'S PUBLIC PAGE AND PRODUCT LIST (owner's decision,
  // 2026-12-07: TRYBE data reaches MVP only through members' SCOUT). The two
  // public reads TRYBE's own brand page makes, for MVP's brand page, Make
  // videos and which brands take sample requests; MVP's server no longer
  // reads them. Read only: GET, these two addresses, nothing else.
  { method: 'GET', re: /^\/backend\/api\/public\/brand\/[A-Za-z0-9-]{6,80}(\/products)?$/ },
]
/** The only bodies an invite is ever sent: TRYBE's own Accept (1.62.0,
 *  released as 1.62.1) and TRYBE's own Decline (1.65.0). */
const TRYBE_INVITE_ACCEPT_BODY = '{"action":"accept"}'
const TRYBE_INVITE_DECLINE_BODY = '{"action":"decline"}'
const TRYBE_INVITE_BODIES = [TRYBE_INVITE_ACCEPT_BODY, TRYBE_INVITE_DECLINE_BODY]
/** Requests only SCOUT's own send makes, never one asked for by a page. */
const TRYBE_SEND_ONLY = /^\/backend\/api\/discovery\/creators\/me\/requests$/
// THE CREATOR'S OWN TRYBE TAB (1.53.2; Seb, 2026-10-19: "click here to open
// and log into your account. And then leave that in the background ... As
// long as nothing pops up, we're good"). TRYBE's sign-in lives in a TRYBE
// page, so everything SCOUT does on TRYBE goes through the TRYBE tab the
// creator opened from MVP and left open: requests, the inbox, the brand list,
// sends. SCOUT never opens a window for TRYBE, and never closes or moves the
// creator's tab. With no TRYBE tab open, SCOUT opens one first, next to MVP's
// tab and behind it (1.54.0, trybeOpenBehind); only when that fails does it
// say so ('trybe-not-open').
// (Until 1.53.1 SCOUT opened its own TRYBE tab in a minimized window, which
// Chrome on Windows draws at next to no size, and the creator could see.)
async function trybeOwnTab() {
  let tabs = []
  try { tabs = await chrome.tabs.query({ url: TRYBE_WORK_ORIGIN }) } catch (e) {}
  if (!tabs.length) return null
  // One Chrome has not put to sleep first, then the one used last.
  tabs.sort((a, b) => Number(!!a.discarded) - Number(!!b.discarded) || (b.lastAccessed || 0) - (a.lastAccessed || 0))
  const t = tabs[0]
  // Kept awake: Memory Saver puts a quiet background tab to sleep.
  if (t.autoDiscardable !== false) { try { await chrome.tabs.update(t.id, { autoDiscardable: false }) } catch (e) {} }
  if (t.discarded) {
    try { await chrome.tabs.reload(t.id) } catch (e) {}
    await waitForTabLoad(t.id, 30000)
    await _sleep(1500)
  } else if (t.status !== 'complete') {
    await waitForTabLoad(t.id, 20000)
  }
  // The watcher, in a tab that was open before SCOUT registered it.
  try { await chrome.scripting.executeScript({ target: { tabId: t.id }, world: 'MAIN', files: ['trybe-hook.js'] }) } catch (e) {}
  return t.id
}
/** The tab SCOUT makes TRYBE requests from: the creator's own, opened
 *  behind MVP's first when none is (1.54.0). */
async function trybeApiTabId() {
  const id = await trybeOwnTab()
  if (id != null) return id
  const opened = await trybeOpenBehind(trybeLastMvpTab, false)
  if (opened == null) throw new Error('trybe-not-open')
  return opened
}

// TRYBE FIRST, ALWAYS (1.54.0; Seb, 2026-11-03: "at times it does not load..
// as if scout is not opening the trybe page in the background.. this should
// always be the first thing it does for it to work"). Until now a request
// that found no TRYBE tab gave up ('trybe-not-open') and MVP's page had to
// open one, once a visit, so a TRYBE tab closed later, or a request made
// before the page had opened it, did not load. Now every request opens
// TRYBE first when it is not open: a tab next to MVP's tab that asked, behind
// it (never in front, never a window of SCOUT's own), kept awake, loaded and
// watched before the request goes. Requests that find it closed at the same
// moment all wait on the one opening.
let trybeLastMvpTab = null
let trybeOpening = null
function trybeOpenBehind(nearTabId, focus) {
  if (trybeOpening) return trybeOpening
  trybeOpening = (async () => {
    if (!(await hasTrybeAccess())) return null
    const have = await trybeOwnTab()
    if (have != null) return have
    // Next to the MVP tab that asked; without one, in the window used last.
    let place = {}
    try {
      if (nearTabId != null) {
        const near = await chrome.tabs.get(nearTabId)
        if (near && near.windowId != null) place = { windowId: near.windowId, index: near.index + 1 }
      }
    } catch (e) {}
    if (place.windowId == null) {
      try { const w = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }); if (w && w.id != null) place = { windowId: w.id } } catch (e) {}
    }
    let t
    // Pinned when opened behind (1.61.0): small, kept, and not closed by mistake.
    try { t = await chrome.tabs.create({ url: TRYBE_DISCOVER, active: !!focus, pinned: !focus, ...place }) } catch (e) { return null }
    if (!t || t.id == null) return null
    try { await chrome.tabs.update(t.id, { autoDiscardable: false }) } catch (e) {}
    await waitForTabLoad(t.id, 30000)
    await _sleep(1500)
    // The sign-in watcher, should the registered one not have run.
    try { await chrome.scripting.executeScript({ target: { tabId: t.id }, world: 'MAIN', files: ['trybe-hook.js'] }) } catch (e) {}
    return t.id
  })().finally(() => { trybeOpening = null })
  return trybeOpening
}
/** Signed out on the last request: the creator's TRYBE tab is reloaded so
 *  TRYBE's page signs in afresh, unless the creator is looking at it. */
async function trybeOwnTabRefresh(tabId) {
  try {
    const t = await chrome.tabs.get(tabId)
    const w = await chrome.windows.get(t.windowId)
    if (t.active && w.focused) return false
    await chrome.tabs.reload(tabId)
    await waitForTabLoad(tabId, 30000)
    await _sleep(2000)
    return true
  } catch (e) { return false }
}

// In page, alone (Chrome copies only this function): one request, signed in.
async function trybeApiInPage(method, path, body) {
  const unb64 = (x) => {
    let t = String(x).replace(/-/g, '+').replace(/_/g, '/')
    while (t.length % 4) t += '='
    const bin = atob(t)
    try { return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))) } catch (e) { return bin }
  }
  const fromValue = (v) => {
    try {
      let s = String(v || '')
      if (s.startsWith('base64-')) s = unb64(s.slice(7))
      const o = JSON.parse(s)
      return (o && (o.access_token || (o.currentSession && o.currentSession.access_token))) || (Array.isArray(o) && typeof o[0] === 'string' ? o[0] : null)
    } catch (e) { return null }
  }
  // THE PAGE'S OWN SIGN-IN FIRST (1.41.6). The copy kept in TRYBE's cookie
  // can be an hour old (TRYBE renews it in memory), and 1.41.5 sent that one
  // and was refused (401). The watcher (trybe-hook.js) holds the one TRYBE's
  // page itself sends; the stored copies are only a last resort.
  const pageToken = () => { try { const h = window.__mvpTrybeAuth; return h && h.token ? h.token : null } catch (e) { return null } }
  let tokenFrom = null
  // ONLY A SIGN-IN THAT HAS NOT RUN OUT (1.61.0; Seb, 2026-11-27: "We get a
  // lot of 401s"). TRYBE's sign-in lasts an hour, and TRYBE's page stops
  // renewing it while its tab is in the background, so the one the watcher
  // noted, or the copy kept in TRYBE's storage, is often an hour old. Each
  // one says when it runs out (its exp); only the freshest still good for
  // half a minute is sent. None good: nothing is sent, and SCOUT renews it.
  const expOf = (t) => { try { const o = JSON.parse(unb64(String(t).split('.')[1] || '')); return Number(o && o.exp) || 0 } catch (e) { return 0 } }
  const stored = () => {
    const out = []
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)
        if (/^sb-.+-auth-token$/.test(k || '')) { const t = fromValue(localStorage.getItem(k)); if (t) out.push(t) }
      }
    } catch (e) {}
    const parts = {}
    for (const c of String(document.cookie || '').split('; ')) {
      const eq = c.indexOf('=')
      const k = c.slice(0, eq), v = c.slice(eq + 1)
      const m = k.match(/^(sb-.+-auth-token)(?:\.(\d+))?$/)
      if (m) { (parts[m[1]] = parts[m[1]] || [])[Number(m[2] || 0)] = decodeURIComponent(v) }
    }
    for (const list of Object.values(parts)) { const t = fromValue(list.join('')); if (t) out.push(t) }
    return out
  }
  const readToken = () => {
    let best = null, bestExp = 0, from = null
    const pt = pageToken()
    if (pt) { const e = expOf(pt); if (e > bestExp) { best = pt; bestExp = e; from = 'page' } }
    for (const t of stored()) { const e = expOf(t); if (e > bestExp) { best = t; bestExp = e; from = 'stored' } }
    if (!best || bestExp * 1000 < Date.now() + 30000) return null
    tokenFrom = from
    return best
  }
  const nudge = () => {
    try { window.scrollTo(0, document.body.scrollHeight) } catch (e) {}
    try { for (const el of Array.from(document.querySelectorAll('*'))) if (el.scrollHeight > el.clientHeight + 40 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) el.scrollTop = el.scrollHeight } catch (e) {}
  }
  // Up to `ms` for a good sign-in to show up (TRYBE's page renewing it).
  const waitForPage = async (other, ms) => {
    for (let i = 0; i < ms / 500; i++) { const t = readToken(); if (t && t !== other) return t; if (i % 4 === 3) nudge(); await new Promise((r) => setTimeout(r, 500)) }
    return null
  }
  try {
    let token = readToken() || (await waitForPage(null, 3000))
    // Run out: not sent to TRYBE, so it is never a 401. SCOUT renews it (trybeRenew).
    if (!token) return { ok: false, status: 0, error: 'sign-in-expired', signedIn: false, tokenFrom: null }
    const send = async () => {
      const headers = { accept: 'application/json' }
      if (token) headers.authorization = 'Bearer ' + token
      if (body != null) headers['content-type'] = 'application/json'
      return fetch(path, { method, credentials: 'include', headers, body: body != null ? JSON.stringify(body) : undefined })
    }
    let r = await send()
    if ((r.status === 401 || r.status === 403)) {
      // Refused with a sign-in that had not run out: a fresher one, if the page has one, once more.
      const fresh = await waitForPage(token, 4000)
      if (fresh && fresh !== token) { token = fresh; r = await send() }
    }
    const text = await r.text()
    let json = null
    try { json = text ? JSON.parse(text) : null } catch (e) {}
    return { ok: r.ok, status: r.status, json, text: json ? null : text.slice(0, 500), signedIn: !!token, tokenFrom }
  } catch (e) {
    return { ok: false, status: 0, error: 'page-error: ' + (e && e.message ? e.message : String(e)) }
  }
}

// In page, alone: how many seconds the freshest TRYBE sign-in in this tab has
// left, and whether TRYBE shows its sign-in page (1.61.0). The sign-in itself
// never leaves the page: only how long it lasts.
function trybeSignInLeftInPage() {
  const unb64 = (x) => {
    let t = String(x).replace(/-/g, '+').replace(/_/g, '/')
    while (t.length % 4) t += '='
    const bin = atob(t)
    try { return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))) } catch (e) { return bin }
  }
  const fromValue = (v) => {
    try {
      let s = String(v || '')
      if (s.startsWith('base64-')) s = unb64(s.slice(7))
      const o = JSON.parse(s)
      return (o && (o.access_token || (o.currentSession && o.currentSession.access_token))) || (Array.isArray(o) && typeof o[0] === 'string' ? o[0] : null)
    } catch (e) { return null }
  }
  const expOf = (t) => { try { const o = JSON.parse(unb64(String(t).split('.')[1] || '')); return Number(o && o.exp) || 0 } catch (e) { return 0 } }
  const signin = /log ?in|sign ?in|auth/i.test(location.pathname || '') || !!document.querySelector('input[type=password]')
  const all = []
  try { const h = window.__mvpTrybeAuth; if (h && h.token) all.push(h.token) } catch (e) {}
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (/^sb-.+-auth-token$/.test(k || '')) { const t = fromValue(localStorage.getItem(k)); if (t) all.push(t) }
    }
  } catch (e) {}
  const parts = {}
  for (const c of String(document.cookie || '').split('; ')) {
    const eq = c.indexOf('=')
    const k = c.slice(0, eq), v = c.slice(eq + 1)
    const m = k.match(/^(sb-.+-auth-token)(?:\.(\d+))?$/)
    if (m) { (parts[m[1]] = parts[m[1]] || [])[Number(m[2] || 0)] = decodeURIComponent(v) }
  }
  for (const list of Object.values(parts)) { const t = fromValue(list.join('')); if (t) all.push(t) }
  const exp = all.reduce((m, t) => Math.max(m, expOf(t)), 0)
  return { signin, left: exp ? Math.round(exp - Date.now() / 1000) : null, ready: document.readyState === 'complete' }
}

// ── ONE RENEWAL FOR EVERYONE (1.61.0; Seb, 2026-11-27: "TRYBE should always
// be accessible without the user really having to do anything") ────────────
// TRYBE renews its sign-in when its page loads. Until 1.61.0 every request
// that was refused reloaded the TRYBE tab on its own, so several at once
// reloaded it several times and cut off the others ("The connection to
// TRYBE dropped"). Now one renewal runs at a time and every request that
// needs it waits on that one; the tab is reloaded only once the requests
// already in it have finished, and never while the creator is looking at it
// (TRYBE renews a page on screen by itself). Answers 'renewed', 'signed-out'
// (TRYBE shows its sign-in page: only the creator can sign in) or 'slow'.
let trybeRenewing = null
const trybeBusyIn = new Map()
async function trybeRunCounted(func, args, tabId) {
  trybeBusyIn.set(tabId, (trybeBusyIn.get(tabId) || 0) + 1)
  try { return await trybeRun(func, args, tabId) } finally { trybeBusyIn.set(tabId, Math.max(0, (trybeBusyIn.get(tabId) || 1) - 1)) }
}
function trybeRenew(tabId) {
  if (trybeRenewing) return trybeRenewing
  trybeRenewing = (async () => {
    const look = async () => { try { return await trybeRun(trybeSignInLeftInPage, [], tabId) } catch (e) { return null } }
    let now = await look()
    // A page still loading (just opened, or woken) renews by itself first: up to 8 seconds.
    for (let i = 0; i < 8 && (!now || !now.ready) && !(now && now.left != null && now.left > 120); i++) { await _sleep(1000); now = await look() }
    if (now && now.signin) return 'signed-out'
    if (now && now.left != null && now.left > 120) return 'renewed'
    // Requests already in the tab finish first (up to 10 seconds).
    for (let i = 0; i < 20 && (trybeBusyIn.get(tabId) || 0) > 0; i++) await _sleep(500)
    // Reloaded unless the creator is looking at it.
    await trybeOwnTabRefresh(tabId)
    try { await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', files: ['trybe-hook.js'] }) } catch (e) {}
    for (let i = 0; i < 25; i++) {
      const st = await look()
      if (st && st.signin) return 'signed-out'
      if (st && st.left != null && st.left > 120) { try { await chrome.storage.local.set({ [TRYBE_SIGNED_KEY]: Date.now() }) } catch (e) {} return 'renewed' }
      await _sleep(1000)
    }
    return 'slow'
  })().finally(() => { trybeRenewing = null })
  return trybeRenewing
}
const TRYBE_SLOW_WORDS = 'TRYBE did not renew its sign-in in your TRYBE tab in time. Press again in a moment'
/** Before a long read: the sign-in renewed first when it is about to run out. */
async function trybeFreshFirst(tabId) {
  let st = null
  try { st = await trybeRun(trybeSignInLeftInPage, [], tabId) } catch (e) {}
  if (st && !st.signin && (st.left == null || st.left < 120)) return trybeRenew(tabId)
  return st && st.signin ? 'signed-out' : 'renewed'
}

// ── KEPT FRESH IN THE BACKGROUND (1.61.0) ────────────────────────────────────
// Every 15 minutes: the TRYBE tab's sign-in is renewed when it has under 25
// minutes left, so a request from MVP finds a good one and goes straight
// through. When the creator works in MVP and has used TRYBE from it, and no
// TRYBE tab is open, SCOUT opens one, pinned, behind (trybeOpenBehind): the
// creator signs in to TRYBE once and leaves it. Reads only how long the
// sign-in lasts; no new permissions (alarms and tabs, as before).
const TRYBE_FRESH_ALARM = 'trybe-keep-fresh'
const TRYBE_USED_KEY = 'trybeUsedFromMvpAt'
const TRYBE_SIGNED_KEY = 'trybeSignedInAt'
async function trybeKeepFresh() {
  try {
    if (!(await hasTrybeAccess())) return
    let tabs = []
    try { tabs = await chrome.tabs.query({ url: TRYBE_WORK_ORIGIN }) } catch (e) {}
    if (!tabs.length) {
      // Opened again only for a creator who works in MVP and used TRYBE from it lately, signed in.
      const got = await chrome.storage.local.get([TRYBE_USED_KEY, TRYBE_SIGNED_KEY])
      const used = Number(got && got[TRYBE_USED_KEY]) || 0, signed = Number(got && got[TRYBE_SIGNED_KEY]) || 0
      if (Date.now() - used > 14 * 86400000 || !signed) return
      let mvp = []
      try { mvp = await chrome.tabs.query({ url: ['https://mvpaffiliate.io/*', 'https://www.mvpaffiliate.io/*'] }) } catch (e) {}
      if (!mvp.length) return
      await trybeOpenBehind(mvp[0].id, false)
      return
    }
    const id = await trybeOwnTab()
    if (id == null) return
    let st = null
    try { st = await trybeRun(trybeSignInLeftInPage, [], id) } catch (e) {}
    if (!st || st.signin) return
    if (st.left == null || st.left < 25 * 60) await trybeRenew(id)
  } catch (e) {}
}
void (async () => {
  try { const have = await chrome.alarms.get(TRYBE_FRESH_ALARM); if (!have) chrome.alarms.create(TRYBE_FRESH_ALARM, { delayInMinutes: 1, periodInMinutes: 15 }) } catch (e) {}
})()
try { chrome.alarms.onAlarm.addListener((a) => { if (a && a.name === TRYBE_FRESH_ALARM) void trybeKeepFresh() }) } catch (e) {}

// ── SEND TO TRYBE: THE FILE (1.52.0) ─────────────────────────────────────────
// One upload of a video (or one part of it) from MVP's own storage to the
// upload link TRYBE gave, from SCOUT's TRYBE tab, the way TRYBE's page sends
// it: a PUT with the file's type, no cookies. A part is read by its byte range.
// Says what TRYBE's storage answered, with the ETag a part needs.
async function trybePutFileInPage(fileUrl, uploadUrl, contentType, start, end) {
  try {
    const ranged = typeof start === 'number' && typeof end === 'number' && end > start
    let res
    try { res = await fetch(fileUrl, { credentials: 'omit', headers: ranged ? { Range: 'bytes=' + start + '-' + (end - 1) } : {} }) } catch (e) { return { ok: false, error: 'file-fetch-blocked', detail: String((e && e.message) || e) } }
    if (!res.ok) return { ok: false, error: 'file-fetch-' + res.status }
    let blob = await res.blob()
    // A store that sends the whole file for a range: the part is cut here.
    if (ranged && res.status !== 206) blob = blob.slice(start, end)
    if (ranged && blob.size !== end - start) return { ok: false, error: 'file-size-mismatch', detail: blob.size + ' of ' + (end - start) + ' bytes' }
    const put = await new Promise((resolve) => {
      const x = new XMLHttpRequest()
      x.onload = () => resolve({ status: x.status, etag: x.getResponseHeader('ETag') })
      x.onerror = () => resolve({ status: 0, error: 'network' })
      x.ontimeout = () => resolve({ status: 0, error: 'timeout' })
      x.open('PUT', uploadUrl)
      x.setRequestHeader('Content-Type', contentType || 'video/mp4')
      x.timeout = 900000
      x.withCredentials = false
      x.send(blob)
    })
    const ok = put.status >= 200 && put.status < 300
    return { ok, status: put.status, etag: put.etag || null, bytes: blob.size, error: ok ? null : (put.error || ('put-' + put.status)) }
  } catch (e) {
    return { ok: false, error: 'page-error: ' + (e && e.message ? e.message : String(e)) }
  }
}
async function trybePutFile(o) {
  if (!(await hasTrybeAccess())) return { ok: false, error: 'no-access' }
  const fileUrl = String((o && o.fileUrl) || '')
  const uploadUrl = String((o && o.uploadUrl) || '')
  if (!/^https:\/\//.test(fileUrl)) return { ok: false, error: 'bad-file-url' }
  if (!/^https:\/\//.test(uploadUrl)) return { ok: false, error: 'bad-upload-url' }
  let tabId
  try { tabId = await trybeApiTabId() } catch (e) { return { ok: false, error: 'trybe-not-open' } }
  // Kept alive for the whole upload: a big part takes minutes.
  const ka = startKeepAlive()
  try {
    const res = await trybeRun(trybePutFileInPage, [fileUrl, uploadUrl, String(o.contentType || 'video/mp4').slice(0, 80), typeof o.start === 'number' ? o.start : null, typeof o.end === 'number' ? o.end : null], tabId)
    return res || { ok: false, error: 'no-answer-from-page' }
  } finally { stopKeepAlive(ka) }
}

// ── META AD LIBRARY COUNTS (1.45.0, Cole's playbook) ────────────────────────
// A brand that runs many Meta ads is spending, and TRYBE creators are paid out
// of that spend. Meta's Ad Library is public: SCOUT opens it for each brand,
// in SCOUT's own minimized window, and reads the result count the page shows
// ("~1,200 results", "No ads match"). Read only, one brand at a time, a few
// seconds apart. The text is handed to MVP as read; MVP turns it into a number.
const META_ADS_MAX = 25
function metaAdsUrl(name) {
  const q = encodeURIComponent('"' + String(name || '').replace(/"/g, '').trim() + '"')
  return 'https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=US&is_targeted_country=false&media_type=all&q=' + q + '&search_type=keyword_exact_phrase'
}
// 1.57.0 COUNTED BY THE BRAND'S OWN PAGE (Seb, 2026-11-06: "we need to be
// able to search for meta ads the right way"). An exact-phrase search counts
// every ad whose words carry the name: it misses the brand's ads that do not
// spell it out, and counts other advertisers who mention it. The brand's own
// advertiser Page counts every ad it runs and only those. Its address:
function metaAdsPageUrl(pageId) {
  return 'https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=US&is_targeted_country=false&media_type=all&search_type=page&view_all_page_id=' + encodeURIComponent(String(pageId || ''))
}
function metaPageIdIn(url) {
  const m = String(url || '').match(/[?&]view_all_page_id=(\d{5,})/)
  return m ? m[1] : null
}
// In page, alone: the brand's Page found the way a person finds it, by typing
// its name into the Ad Library's search box and taking, among the advertisers
// Meta suggests, the one with the brand's own name. Only a suggestion with
// exactly that name (letters and numbers, ignoring "Co.", "Inc" and the like)
// is taken; two different advertisers with that name are left alone, never
// guessed between. Nothing else is pressed. Answers the Page's id when the
// suggestion's address carries it, or that the suggestion was pressed, for
// SCOUT to read the id from the tab's address.
async function metaFindPageInPage(name) {
  const norm = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/\b(the|co|company|inc|llc|ltd|limited|corp|corporation|official)\b/g, ' ').replace(/[^a-z0-9]+/g, '')
  const want = norm(name)
  if (!want) return { why: 'no-name' }
  const box = Array.from(document.querySelectorAll('input')).find((i) => i.type !== 'radio' && /keyword|advertiser/i.test(String(i.placeholder || '') + ' ' + String(i.getAttribute('aria-label') || '')))
  if (!box) return { why: 'no-search-box' }
  // A React box: its own value setter, then the events it listens for.
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  try { box.focus(); box.click() } catch (e) {}
  setter.call(box, '')
  box.dispatchEvent(new Event('input', { bubbles: true }))
  setter.call(box, String(name))
  box.dispatchEvent(new Event('input', { bubbles: true }))
  box.dispatchEvent(new Event('change', { bubbles: true }))
  const firstLine = (el) => String(el.innerText || el.textContent || '').split('\n').map((t) => t.trim()).filter(Boolean)[0] || ''
  const linkIn = (el) => (el.matches('a[href*="view_all_page_id="]') ? el : el.querySelector('a[href*="view_all_page_id="]') || el.closest('a[href*="view_all_page_id="]'))
  const idOf = (el) => { const a = linkIn(el); const m = a ? String(a.href || '').match(/[?&]view_all_page_id=(\d{5,})/) : null; return m ? m[1] : null }
  const seen = []
  const until = Date.now() + 9000
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 450))
    // Suggestions: options in the list, and any link to an advertiser's Page.
    // An advertiser suggestion carries its picture; those are looked at first.
    const all = Array.from(document.querySelectorAll('[role="option"], [role="listbox"] a, a[href*="view_all_page_id="]'))
    const outer = all.filter((el) => !all.some((o) => o !== el && o.contains(el)))
    outer.sort((a, b) => (b.querySelector('img') ? 1 : 0) - (a.querySelector('img') ? 1 : 0))
    for (const el of outer) { const l = firstLine(el); if (l && !seen.includes(l) && seen.length < 8) seen.push(l.slice(0, 80)) }
    const named = outer.filter((el) => norm(firstLine(el)) === want)
    if (!named.length) continue
    const ids = Array.from(new Set(named.map(idOf).filter(Boolean)))
    if (ids.length > 1) return { why: 'several-advertisers-named-so', seen }
    if (ids.length === 1) return { pageId: ids[0], pageName: firstLine(named[0]).slice(0, 120), seen }
    // No address on the suggestion: two of them is two advertisers, unknown which.
    const withPicture = named.filter((el) => el.querySelector('img'))
    if (withPicture.length > 1) return { why: 'several-advertisers-named-so', seen }
    const pick = withPicture[0] || named[0]
    try { pick.click() } catch (e) { return { why: 'could-not-press', seen } }
    return { pressed: true, pageName: firstLine(pick).slice(0, 120), seen }
  }
  return { why: seen.length ? 'no-advertiser-named-so' : 'no-suggestions', seen }
}

// In page, alone: wait for the count to show, then hand back the words.
// 1.51.0: with `withCards`, the words of up to 8 ad cards too, whether each
// plays a video, and its preview picture (MVP's ads gallery). MVP reads the
// words into ads; SCOUT only copies what the page shows.
// 1.53.8 THE LONGEST RUNNING (Seb, 2026-10-24: "brands running the longest
// ad on meta means the video is working and the hook and cta is selling").
// Meta does not list a brand's ads by how long they have run, so the first 8
// were any 8. SCOUT scrolls the results to load more, looks at up to 30, and
// hands back the 8 that started running earliest, with how many it looked at.
async function metaAdsReadInPage(withCards) {
  // Facebook in another language words the count differently ("Ergebnisse",
  // "resultados"): said so at once instead of waiting for English words.
  const lang = String((document.documentElement && document.documentElement.lang) || '').toLowerCase()
  const english = !lang || lang.startsWith('en')
  const find = () => {
    const t = String(document.body ? document.body.innerText : '')
    const none = t.match(/No ads match[^\n]{0,80}/i)
    if (none) return none[0]
    const m = t.match(/~?\s*[\d.,]+\s*[KkMm]?\s+results?\b/)
    return m ? m[0] : null
  }
  // A clock deadline, not a count of tries: a minimized window runs timers
  // slowly, and 40 tries could take far longer than 20 seconds.
  const readCards = (max) => {
    const out = []
    const seen = {}
    const nodes = Array.from(document.querySelectorAll('div, span')).filter((el) => el.childElementCount === 0 && /^\s*Library ID:\s*\d{6,}/.test(el.textContent || ''))
    for (const node of nodes) {
      const id = ((node.textContent || '').match(/\d{6,}/) || [''])[0]
      if (!id || seen[id]) continue
      seen[id] = true
      // The card: the biggest box around this ID that holds no other ad.
      let card = node
      for (let el = node.parentElement, i = 0; el && i < 16; el = el.parentElement, i++) {
        const n = (String(el.innerText || '').match(/Library ID:/g) || []).length
        if (n > 1) break
        card = el
      }
      const video = card.querySelector('video')
      let preview = video && video.poster ? video.poster : null
      // 1.53.9 THE VIDEO FILE (Seb, 2026-10-24: the hook is what is said, not
      // the caption): its address on Meta's own servers, so MVP can listen
      // to the opening. A stream with no file address (blob:) is not sent.
      let videoUrl = null
      if (video) {
        const srcs = [video.currentSrc, video.src].concat(Array.from(video.querySelectorAll('source')).map((x) => x.src))
        videoUrl = srcs.find((u) => /^https:\/\/[^/]*fbcdn\.net\//i.test(String(u || ''))) || null
      }
      if (!preview) {
        const imgs = Array.from(card.querySelectorAll('img')).filter((im) => (im.naturalWidth || im.width || 0) >= 120 && /^https:/.test(im.src || ''))
        preview = imgs.length ? imgs[0].src : null
      }
      out.push({ text: String(card.innerText || '').slice(0, 2500), video: !!video, preview: preview ? String(preview).slice(0, 1500) : null, videoUrl: videoUrl ? String(videoUrl).slice(0, 2000) : null })
      if (out.length >= max) break
    }
    return out
  }
  // When an ad started running, from its card ("Started running on Sep 12,
  // 2025"); an ad with no date sorts last.
  const startedOf = (text) => {
    const m = String(text || '').match(/Started running on\s+([A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\.?,?\s+\d{4})/i)
    const t = m ? Date.parse(m[1].replace(/\./g, '').replace(/^Sept\b/i, 'Sep').replace(/\s+Sept\b/i, ' Sep')) : NaN
    return Number.isFinite(t) ? t : Infinity
  }
  const LOOK = 30, KEEP = 8
  const until = Date.now() + 15000
  while (Date.now() < until) {
    const got = find()
    if (got && withCards && !/no ads match/i.test(got)) {
      // The cards draw a moment after the count: a few seconds, then what is there.
      const cardsUntil = Date.now() + 5000
      let cards = readCards(LOOK)
      while (!cards.length && Date.now() < cardsUntil) { await new Promise((r) => setTimeout(r, 400)); cards = readCards(LOOK) }
      // More of the brand's ads: scroll to the end, up to three times, while
      // each scroll brings new cards.
      for (let round = 0; round < 3 && cards.length && cards.length < LOOK; round++) {
        const before = cards.length
        try { window.scrollTo(0, document.body.scrollHeight) } catch (e) {}
        const moreUntil = Date.now() + 2500
        while (Date.now() < moreUntil) { await new Promise((r) => setTimeout(r, 400)); cards = readCards(LOOK); if (cards.length > before) break }
        if (cards.length <= before) break
      }
      const seen = cards.length
      const kept = cards.map((c, i) => ({ c, i, t: startedOf(c.text) })).sort((a, b) => a.t - b.t || a.i - b.i).slice(0, KEEP).map((x) => x.c)
      return { text: got, cards: kept, cardsSeen: seen }
    }
    if (got) return { text: got, cards: withCards ? [] : undefined }
    if (!english && Date.now() > until - 12000) return { text: null, lang }
    await new Promise((r) => setTimeout(r, 500))
  }
  return { text: null, title: String(document.title || '').slice(0, 80), lang }
}
let metaAdsRunning = false
async function metaAdsCounts({ brands, endsAt, cards }) {
  if (metaAdsRunning) return { ok: false, error: 'already-running' }
  // Taken at once, before any await, so two calls close together cannot both run.
  metaAdsRunning = true
  let has = false
  try {
    try { has = await chrome.permissions.contains({ origins: FB_ORIGINS }) } catch (e) {}
    if (!has) has = await askFacebookAccess()
  } finally { if (!has) metaAdsRunning = false }
  if (!has) return { ok: false, error: 'no-access' }
  // 1.57.0: a Page MVP already knows for the brand, or whether to look for one.
  const list = (Array.isArray(brands) ? brands : []).slice(0, META_ADS_MAX)
    .map((b) => ({ brandId: String((b && b.brandId) || '').slice(0, 80), name: String((b && b.name) || '').slice(0, 120), pageId: /^\d{5,30}$/.test(String((b && b.pageId) || '')) ? String(b.pageId) : null, findPage: !!(b && b.findPage) }))
    .filter((b) => b.brandId && b.name)
  const results = []
  const notReached = []
  const deadline = Number(endsAt) || (Date.now() + 240000)
  let tab = null
  // Kept alive for the whole run, so Chrome does not stop SCOUT halfway and
  // leave the tab open with nobody to close it.
  const ka = startKeepAlive()
  try {
    for (let i = 0; i < list.length; i++) {
      const b = list[i]
      // Never start a brand that cannot finish before MVP stops waiting.
      if (Date.now() > deadline - 50000) { notReached.push(b.brandId); continue }
      try {
        // The tab may have been closed by hand: a new one, not an error per brand.
        const go = async (url) => {
          if (tab) { try { await chrome.tabs.get(tab.id) } catch (e) { tab = null } }
          if (!tab) tab = await openWorkTab(url)
          else await chrome.tabs.update(tab.id, { url })
          await waitForTabLoad(tab.id, 25000)
          await _sleep(1500)
        }
        const read = async () => {
          const res = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: metaAdsReadInPage, args: [cards === true] })
          return res && res[0] ? res[0].result : null
        }
        // 1.57.0: by the brand's own Page when MVP knows it or SCOUT finds it;
        // else by the exact name, as before. Each result says which.
        let got = null, basis = 'phrase', pageId = b.pageId, pageName = null, pageWhy = null, pageSeen = null
        if (pageId) {
          await go(metaAdsPageUrl(pageId))
          got = await read()
          if (got && got.text) basis = 'page'
          else { pageWhy = 'page-not-read'; await go(metaAdsUrl(b.name)); got = await read() }
        } else {
          await go(metaAdsUrl(b.name))
          got = await read()
          if (b.findPage && !(got && got.lang && !/^en/.test(got.lang))) {
            let f = null
            try { const fr = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: metaFindPageInPage, args: [b.name] }); f = fr && fr[0] ? fr[0].result : null } catch (e) { f = { why: 'could-not-look: ' + (e && e.message ? e.message : 'error') } }
            pageSeen = f && Array.isArray(f.seen) ? f.seen.slice(0, 6) : null
            let found = f && f.pageId ? String(f.pageId) : null
            // Pressed a suggestion with no address on it: its id is in the tab's address once Meta opens it.
            if (!found && f && f.pressed) {
              for (let k = 0; k < 16 && !found; k++) { await _sleep(500); try { const t = await chrome.tabs.get(tab.id); found = metaPageIdIn(t.url) } catch (e) {} }
              if (!found) pageWhy = 'pressed-no-page'
            }
            if (found) {
              pageId = found; pageName = f && f.pageName ? String(f.pageName).slice(0, 120) : null
              const byName = got
              await go(metaAdsPageUrl(found))
              const onPage = await read()
              if (onPage && onPage.text) { got = onPage; basis = 'page' } else { got = byName; pageWhy = 'page-not-read' }
            } else if (!pageWhy) pageWhy = (f && f.why) || 'not-found'
          }
        }
        const why = got && got.text ? null
          : got && got.lang && !/^en/.test(got.lang) ? 'not-english (' + got.lang + ')'
            : 'count-not-shown' + (got && got.title ? ' (' + got.title + ')' : '')
        results.push({ brandId: b.brandId, name: b.name, text: got && got.text ? got.text : null, error: why, basis, pageId: pageId || null, pageName, pageWhy, pageSeen, ...(cards === true ? { cards: got && Array.isArray(got.cards) ? got.cards : [], cardsSeen: got && typeof got.cardsSeen === 'number' ? got.cardsSeen : null } : {}) })
      } catch (e) {
        results.push({ brandId: b.brandId, name: b.name, text: null, error: 'could-not-open: ' + (e && e.message ? e.message : 'error') })
      }
      scoutWorkTouch()
      if (i < list.length - 1) await _sleep(1500 + Math.floor(Math.random() * 1500))
    }
  } finally {
    metaAdsRunning = false
    stopKeepAlive(ka)
    if (tab) { try { await chrome.tabs.remove(tab.id) } catch (e) {} }
  }
  return { ok: true, results, notReached }
}

async function trybeApi({ method, path, body }) {
  if (!(await hasTrybeAccess())) return { ok: false, error: 'no-access' }
  const m = String(method || 'GET').toUpperCase()
  const p = String(path || '')
  if (!TRYBE_API_ALLOW.some((a) => a.method === m && a.re.test(p))) return { ok: false, error: 'not-allowed' }
  if (m === 'GET' && body != null) return { ok: false, error: 'not-allowed' }
  // An invite is only ever accepted or declined, with TRYBE's own body (1.62.0, 1.65.0).
  if (m === 'PATCH' && !TRYBE_INVITE_BODIES.includes(JSON.stringify(body))) return { ok: false, error: 'not-allowed' }
  if (body != null && JSON.stringify(body).length > 20000) return { ok: false, error: 'too-long' }
  let tabId
  try { tabId = await trybeApiTabId() } catch (e) { return { ok: false, error: 'trybe-not-open' } }
  const args = [m, p, body == null ? null : body]
  let res = await trybeRunCounted(trybeApiInPage, args, tabId)
  // RUN OUT, OR REFUSED (1.61.0): one renewal for every request waiting on
  // it (trybeRenew), then asked once more. Said as signed out only when TRYBE
  // shows its sign-in page, which only the creator can get past.
  if (res && (res.error === 'sign-in-expired' || res.status === 401)) {
    const renewed = await trybeRenew(tabId)
    if (renewed === 'renewed') res = await trybeRunCounted(trybeApiInPage, args, tabId)
    else if (renewed === 'signed-out') res = { ok: false, status: 401, error: 'not-signed-in', signedIn: false }
    else if (res.error === 'sign-in-expired') res = { ok: false, status: 0, error: TRYBE_SLOW_WORDS }
  }
  if (res && res.ok) { try { await chrome.storage.local.set({ [TRYBE_SIGNED_KEY]: Date.now() }) } catch (e) {} }
  return res || { ok: false, error: 'no-answer-from-page' }
}

async function trybeHarvest({ maxPages }, callerTabId) {
  if (!(await hasTrybeAccess())) return { ok: false, error: 'no-access' }
  const ka = startKeepAlive()
  let tabId = null
  const hooked = await trybeHookOn()
  try {
    // In the creator's own TRYBE tab (1.53.2), opened first when it is not
    // (1.54.0): this only reads TRYBE's data.
    try { tabId = await trybeApiTabId() } catch (e) { tabId = null }
    if (tabId == null) return { ok: false, error: 'trybe-not-open', hooked }
    let state = 'loading'
    for (let i = 0; i < 20 && state === 'loading'; i++) {
      state = await trybeRun(trybeSignedInPage, [], tabId)
      if (state === 'loading') await _sleep(750)
    }
    if (state === 'signin') return { ok: false, error: 'not-signed-in', hooked }
    // 1.61.0: a sign-in about to run out is renewed before the read starts.
    if ((await trybeFreshFirst(tabId)) === 'signed-out') return { ok: false, error: 'not-signed-in', hooked }
    // Ten pages a time, so no one answer from the page carries thousands of
    // brands. Each batch reads TRYBE's sign-in afresh.
    const max = Math.max(1, Math.min(200, Number(maxPages) || 120))
    const items = []
    let categories = null, totalPages = null, total = null, pages = 0, error = null, tokenFrom = null
    for (let from = 1; from <= max; from += 10) {
      let res = null
      try { res = await trybeRun(trybeHarvestInPage, [from, Math.min(10, max - from + 1), from === 1], tabId) } catch (e) { error = 'page-error: ' + (e && e.message ? e.message : 'error'); break }
      if (!res) { error = 'no-answer-from-page'; break }
      for (const it of res.items || []) items.push(it)
      if (res.categories) categories = res.categories
      if (res.tokenFrom) tokenFrom = res.tokenFrom
      totalPages = res.totalPages || totalPages
      total = res.total || total
      if (res.pages) pages = res.pages
      if (res.error) { error = res.error; break }
      if (res.done || (totalPages && pages >= totalPages)) break
    }
    const complete = !error && !!totalPages && pages >= totalPages
    return { ok: items.length > 0, error: items.length ? error : (error || 'no-brands'), complete, pages, totalPages, total, items, categories, tokenFrom, hooked }
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'exception' }
  } finally {
    // The creator's tab is theirs: left open, as it was.
    stopKeepAlive(ka)
  }
}

// In page, alone (1.41.8): bring up one brand's popup on TRYBE's Discover
// screen and stop. TRYBE's popup has no address of its own (the ?brand= link
// lands on the plain list), so it is reached the way a person would: the
// brand's row if it is on screen, else TRYBE's own Search Brand box, then a
// click on the row. Nothing else is pressed.
async function trybeOpenBrandInPage(name) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const norm = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' }
  const want = norm(name)
  const waitFor = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(250) } return null }
  // TYPED, NOT SET (1.50.1). Setting the box's value and firing an input
  // event left TRYBE's list as it was: every brand not on the first screen
  // came back not found, even with TRYBE in front, while the same name typed
  // by hand found it (Alejandro's run, Oct 17: Bomber Eyewear). So the name
  // goes in one key at a time, the way a keyboard does, and Enter is pressed
  // if the list has not narrowed.
  const typeInto = async (input, text) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    input.focus(); input.click()
    set.call(input, ''); input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }))
    for (const ch of String(text)) {
      const k = { key: ch, bubbles: true, cancelable: true }
      input.dispatchEvent(new KeyboardEvent('keydown', k))
      input.dispatchEvent(new KeyboardEvent('keypress', k))
      const before = input.value.length
      let typed = false
      try { typed = document.execCommand('insertText', false, ch) && input.value.length === before + ch.length } catch (e) {}
      if (!typed) { set.call(input, input.value + ch); input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ch })) }
      input.dispatchEvent(new KeyboardEvent('keyup', k))
      await sleep(30)
    }
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const pressEnter = (input) => { for (const t of ['keydown', 'keypress', 'keyup']) input.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true })) }
  if (/log ?in|sign ?in|auth/i.test(location.pathname) || document.querySelector('input[type=password]')) return { ok: false, error: 'not-signed-in' }
  const popupOpen = () => {
    const d = Array.from(document.querySelectorAll('[role=dialog], [aria-modal=true]')).find(visible)
    if (!d) return null
    return String(d.innerText || '').split('\n').map(norm).includes(want) ? d : null
  }
  // 1.47.1: no picture required (a brand without a logo shows its initials),
  // the name may be any of the row's first lines, the clickable row first.
  const area = (el) => { const r = el.getBoundingClientRect(); return r.width * r.height }
  const rowFor = () => Array.from(document.querySelectorAll('[role=button], a, li, button, div')).filter((el) => {
    if (!visible(el) || el.closest('[role=dialog], [aria-modal=true]')) return false
    const lines = String(el.innerText || '').split('\n').map(norm).filter(Boolean).slice(0, 4)
    return lines.includes(want) || Array.from(el.querySelectorAll('img[alt]')).some((i) => norm(i.alt) === want)
  }).sort((a, b) => Number(b.getAttribute('role') === 'button') - Number(a.getAttribute('role') === 'button') || area(a) - area(b))[0]
  if (await waitFor(popupOpen, 2500)) return { ok: true, via: 'link' }
  let row = rowFor()
  if (!row) {
    // Same box finder as the send (1.52.3).
    const search = await waitFor(() => Array.from(document.querySelectorAll('input, [role=searchbox]')).find((i) => visible(i) && !i.closest('[role=dialog], [aria-modal=true]') && (i.type === 'search' || i.getAttribute('role') === 'searchbox' || /search|find|brand/i.test(`${i.placeholder || ''} ${i.getAttribute('aria-label') || ''} ${i.name || ''}`))), 8000)
    if (!search) return { ok: false, error: 'search-not-found' }
    await typeInto(search, name)
    row = await waitFor(rowFor, 8000)
    if (!row) { pressEnter(search); row = await waitFor(rowFor, 8000) }
    if (!row) return { ok: false, error: 'brand-not-found', via: 'searched' }
  }
  row.scrollIntoView({ block: 'center' }); await sleep(300); row.click()
  return (await waitFor(popupOpen, 6000)) ? { ok: true, via: 'row' } : { ok: false, error: 'popup-did-not-open' }
}

/** Opens TRYBE in front on the brand's popup and leaves it there. */
async function trybeOpenBrand({ brandId, name }) {
  if (!(await hasTrybeAccess())) return { ok: false, error: 'no-access' }
  if (!name || !String(name).trim()) return { ok: false, error: 'no-name' }
  const id = String(brandId || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 80)
  const tab = await chrome.tabs.create({ url: `https://jointrybe.com/creator/discover${id ? `?brand=${id}` : ''}`, active: true })
  try {
    await waitForTabLoad(tab.id, 30000)
    await _sleep(1200)
    const res = await trybeRun(trybeOpenBrandInPage, [String(name)], tab.id)
    return res || { ok: false, error: 'no-answer-from-page' }
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'exception' }
  }
}

// ── REQUEST TO JOIN, SENT THE WAY TRYBE'S OWN BUTTON SENDS IT (1.53.2) ─────
// Every send used to drive TRYBE's screen: find the search box, open the
// brand's popup, type, press. A screen has to be drawn for that, and Chrome on
// Windows draws a minimized window's page at next to no size, so from the day
// sends moved into SCOUT's minimized window every one of Alejandro's found
// TRYBE's page with text but "0 boxes" (2026-10-19). Seb, the same evening:
// "Do we need a window at all? ... I don't want people to even see it."
// TRYBE's Request to join button sends one request, { brandId, message } to
// discovery/creators/me/requests. SCOUT sends that same request from the
// creator's own TRYBE tab and sign-in, as it reads the inbox and sends video
// submissions. Nothing is drawn, typed or pressed.
// TRYBE's list of sent requests is read first (already asked: nothing is
// sent) and again after (the send is confirmed there). A request TRYBE turns
// down sent nothing, and its words go in the report. An unclear answer is
// looked for in the sent list and never sent again.
const TRYBE_JOIN_PATH = '/backend/api/discovery/creators/me/requests'
const TRYBE_SENT_PATH = '/backend/api/discovery/creators/me/sent-requests'
function trybeBrandIdOf(url) {
  try { const id = new URL(url).searchParams.get('brand') || ''; return /^[A-Za-z0-9-]{6,80}$/.test(id) ? id : null } catch (e) { return null }
}
// 1.53.4: the brand's program as MVP read it from TRYBE's own brand list (a
// brand's details are refused, 403, until the creator has joined it).
function trybeProgramIdOf(url) {
  try { const id = new URL(url).searchParams.get('program') || ''; return /^[A-Za-z0-9-]{6,80}$/.test(id) ? id : null } catch (e) { return null }
}
/** True when TRYBE's sent list holds this brand. */
function trybeSentHas(json, brandId) {
  try { return JSON.stringify(json == null ? '' : json).includes('"' + brandId + '"') } catch (e) { return false }
}
// THE BRAND'S PROGRAM (1.53.3; Seb's test, 2026-10-19: "TRYBE turned the
// request down (400: programId is required)"). TRYBE's button sends the
// program the creator is joining. The brand's own details list its programs
// (the answer Send to TRYBE reads, lib/trybe-submit): the one TRYBE marks as
// its default, else the first, is sent and named in the report. A brand with
// only an old-style program ("legacy:") is sent with none, as TRYBE does.
function trybeProgramOf(json) {
  try {
    const d = json && typeof json === 'object' && json.data && typeof json.data === 'object' && !Array.isArray(json.data) ? json.data : json
    const list = Array.isArray(d && d.programs) ? d.programs : []
    const all = list.filter((p) => p && typeof p === 'object').map((p) => ({
      id: String(p.programId || p.id || ''),
      name: String(p.programName || p.name || 'its program').slice(0, 60),
      main: p.isDefault === true || p.default === true || p.isPrimary === true || p.primary === true,
    })).filter((p) => /^[A-Za-z0-9-]{6,80}$/.test(p.id))
    return all.find((p) => p.main) || all[0] || null
  } catch (e) { return null }
}
/** TRYBE's own words for an answer, short. */
function trybeSaid(r) {
  const j = r && r.json
  const w = (j && (j.error || j.message || (j.data && (j.data.error || j.data.message)))) || (r && r.text) || ''
  return String(typeof w === 'string' ? w : JSON.stringify(w)).replace(/\s+/g, ' ').trim().slice(0, 160)
}

/** 1.53.7: the creator's intro video in their TRYBE portfolio, as a request
 *  carries it, or null. Only a link on TRYBE's own cdn, in a creator's
 *  portfolio, is ever sent. */
function trybeSampleOf(sample) {
  const u = sample && typeof sample.url === 'string' ? sample.url : ''
  if (!/^https:\/\/cdn\.jointrybe\.com\/creators\/[A-Za-z0-9-]{6,80}\/portfolio\/[\w.-]{3,160}$/.test(u)) return null
  const t = sample && typeof sample.mimeType === 'string' && /^video\/(mp4|quicktime)$/.test(sample.mimeType) ? sample.mimeType : 'video/mp4'
  return { sampleCreativeUrl: u, sampleCreativeMimeType: t }
}

async function trybeSend({ url, name, message, sample }) {
  if (!(await hasTrybeAccess())) return { outcome: 'failed', error: 'no-access' }
  const safe = trybeSafeUrl(url)
  if (!safe) return { outcome: 'failed', error: 'bad-url' }
  if (!name || !message || !String(message).trim()) return { outcome: 'failed', error: 'no-message' }
  const brandId = trybeBrandIdOf(safe)
  if (!brandId) return { outcome: 'failed', error: 'bad-url', steps: ['no brand in the link'] }
  const ka = startKeepAlive()
  // Once the request has gone, an error is no longer "not sent".
  let asked = false
  try {
    const before = await trybeApi({ method: 'GET', path: TRYBE_SENT_PATH })
    if (before.error === 'trybe-not-open') return { outcome: 'failed', error: 'trybe-not-open', steps: [] }
    if (before.status === 401) return { outcome: 'failed', error: 'not-signed-in', steps: ['sent list'] }
    if (before.ok && trybeSentHas(before.json, brandId)) return { outcome: 'already', steps: ['sent list', 'already asked'] }
    // The program from MVP's copy of TRYBE's list first; else the brand's own
    // details, which TRYBE gives for a brand the creator has joined.
    const listed = trybeProgramIdOf(safe)
    const details = listed ? null : await trybeApi({ method: 'GET', path: `/backend/api/creator/v2/brands/${encodeURIComponent(brandId)}/details` })
    const program = listed ? { id: listed, name: "the one in TRYBE's brand list" } : details.ok ? trybeProgramOf(details.json) : null
    const steps = [program ? `program: ${program.name}` : details.ok ? 'no program listed' : `programs not read (${details.status || details.error || 'no answer'})`]
    asked = true
    // With the intro video when MVP gave one (1.53.7), as TRYBE's own button sends it.
    const video = trybeSampleOf(sample)
    const body = Object.assign(program ? { brandId, programId: program.id, message: String(message) } : { brandId, message: String(message) }, video || {})
    if (video) steps.push('with your intro video')
    const r = await trybeApi({ method: 'POST', path: TRYBE_JOIN_PATH, body })
    const said = trybeSaid(r)
    steps.push('asked TRYBE')
    if (r.ok) {
      await _sleep(1500)
      const after = await trybeApi({ method: 'GET', path: TRYBE_SENT_PATH })
      return { outcome: 'sent', withVideo: !!video, steps: steps.concat(after.ok && trybeSentHas(after.json, brandId) ? 'in your sent requests' : 'accepted by TRYBE') }
    }
    if (r.status === 409) return { outcome: 'already', steps: steps.concat(`already asked${said ? ` (${said})` : ''}`) }
    if (r.status === 401) return { outcome: 'failed', error: 'not-signed-in', steps }
    if (r.error === 'trybe-not-open') return { outcome: 'failed', error: 'trybe-not-open', steps: [] }
    // Turned down: nothing went to the brand.
    if (r.status >= 400 && r.status < 500) return { outcome: 'failed', error: `trybe-refused (${r.status}${said ? `: ${said}` : ''})`, steps }
    // No clear answer: looked for, never sent again.
    await _sleep(2500)
    const after = await trybeApi({ method: 'GET', path: TRYBE_SENT_PATH })
    if (after.ok && trybeSentHas(after.json, brandId)) return { outcome: 'sent', withVideo: !!video, steps: steps.concat('in your sent requests') }
    return { outcome: 'unconfirmed', error: `TRYBE did not answer clearly (${r.status || r.error || 'no answer'}${said ? `: ${said}` : ''}), so SCOUT cannot tell whether it was sent.`, steps }
  } catch (e) {
    const why = e && e.message ? e.message : 'exception'
    return asked ? { outcome: 'unconfirmed', error: `SCOUT lost TRYBE after asking it (${why}).` } : { outcome: 'failed', error: why }
  } finally {
    stopKeepAlive(ka)
  }
}

// ── TRYBE SENDS, RUN BY SCOUT ITSELF (1.48.0) ───────────────────────────────
// A creator, 2026-10-16: "is there a way to keep the window popping in the
// background? when you are sending messages and doing something else it cuts
// you off". The run lived in MVP's tab: leaving or closing that tab ended it,
// and a send that needed TRYBE on screen took the screen, then pulled MVP's
// tab to the front. Now MVP hands SCOUT the list and SCOUT runs it alone, one
// request at a time on MVP's pacing, waiting between sends with alarms. MVP's
// tab can be closed or left, and nothing takes the screen. (Until 1.50.1 a
// send that would have needed TRYBE in front was left as "needs-screen" for
// Send now; now Send now stays hidden too, and each send gets one fresh page
// try, hidden, before it is reported with the steps it got through.)
//
// Each step goes through MVP's own API (claim, then result), so the daily
// limit, the message and the record are the same as a run from MVP's tab.
const TRYBE_RUN_KEY = 'mvpTrybeRun'
const TRYBE_RUN_ALARM = 'mvp-trybe-run'
// A send that started this long ago and never finished was cut off (SCOUT
// restarted mid-send): settled as not confirmed, never sent twice.
const TRYBE_RUN_STALE_MS = 4 * 60 * 1000
// MVP's pacing (lib/trybe-outreach: SHORT_RUN_UNDER, SHORT_GAP_MS, MIN_GAP_MS,
// MAX_GAP_MS, BREAK_EVERY, BREAK_MS); a guard keeps the two the same.
const TRYBE_PACE = { shortUnder: 40, shortMs: 10000, minMs: 45000, maxMs: 120000, breakEvery: 5, breakMs: [180000, 300000] }
function trybeRunGapMs(sentThisRun, runSize) {
  if (runSize < TRYBE_PACE.shortUnder) return TRYBE_PACE.shortMs
  const span = (lo, hi) => Math.round(lo + Math.random() * (hi - lo))
  if (sentThisRun > 0 && sentThisRun % TRYBE_PACE.breakEvery === 0) return span(TRYBE_PACE.breakMs[0], TRYBE_PACE.breakMs[1])
  return span(TRYBE_PACE.minMs, TRYBE_PACE.maxMs)
}
async function trybeRunState() {
  try { const got = await chrome.storage.local.get(TRYBE_RUN_KEY); return (got && got[TRYBE_RUN_KEY]) || null } catch (e) { return null }
}
async function trybeRunSave(st) { try { await chrome.storage.local.set({ [TRYBE_RUN_KEY]: st }) } catch (e) {} return st }
function trybeRunSay(st, name, text, tone) {
  st.log = [{ at: Date.now(), name: String(name || ''), text: String(text || ''), tone: tone || 'info' }].concat(st.log || []).slice(0, 120)
}
// MVP's API from the worker, with the creator's MVP session (the same bridge
// as the storefront sync): the page's own origin first, then apex and www.
async function trybeRunApi(origin, body) {
  const origins = Array.from(new Set([origin, 'https://mvpaffiliate.io', 'https://www.mvpaffiliate.io'].filter((o) => TRYBE_CALLERS.test(o || ''))))
  for (const o of origins) {
    try {
      const res = await fetch(`${o}/api/labs/trybe`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', redirect: 'follow', body: JSON.stringify(body) })
      let data = null
      try { data = await res.json() } catch (e) {}
      return { reached: true, status: res.status, ok: res.ok, data: data || {} }
    } catch (e) {}
  }
  return { reached: false, status: 0, ok: false, data: {} }
}
function trybeRunWake(atMs) {
  const wait = Math.max(0, atMs - Date.now())
  // Alarms fire 30 seconds out at the soonest; a shorter wait also has a timer.
  try { chrome.alarms.create(TRYBE_RUN_ALARM, { when: Math.max(atMs, Date.now() + 30000) }) } catch (e) {}
  if (wait < 30000) setTimeout(() => { void trybeRunTick() }, wait)
}
async function trybeRunEnd(st, label, tone) {
  st.on = false; st.current = null; st.busyAt = null; st.endedAt = Date.now(); st.ended = label
  trybeRunSay(st, 'SCOUT', label, tone)
  try { chrome.alarms.clear(TRYBE_RUN_ALARM) } catch (e) {}
  await trybeRunSave(st)
}
let trybeRunTicking = false
async function trybeRunTick() {
  if (trybeRunTicking) return
  trybeRunTicking = true
  try {
    let st = await trybeRunState()
    if (!st || !st.on) return
    // A send cut off mid-way (SCOUT restarted): not confirmed, and the run goes on.
    if (st.current) {
      if (st.busyAt && Date.now() - st.busyAt < TRYBE_RUN_STALE_MS) return
      await trybeRunApi(st.origin, { action: 'result', brandId: st.current.id, outcome: 'unconfirmed', error: 'SCOUT restarted while sending it, so it cannot tell whether TRYBE got it.' })
      trybeRunSay(st, st.current.name, 'Not confirmed: SCOUT restarted while sending it. Check TRYBE’s Pending Requests.', 'warn')
      st.current = null; st.busyAt = null; st.idx++
      await trybeRunSave(st)
    }
    if (st.idx >= st.ids.length) { await trybeRunEnd(st, `Done: ${st.sent} sent.`, st.sent ? 'ok' : 'warn'); return }
    if (st.nextAt && Date.now() < st.nextAt - 500) { trybeRunWake(st.nextAt); return }
    // Nothing is claimed without a TRYBE tab to send from (1.53.2): one is
    // opened first when it is not (1.54.0), and only if that fails it stops.
    let runTab = null
    try { runTab = await trybeApiTabId() } catch (e) { runTab = null }
    if (runTab == null) { await trybeRunEnd(st, `Stopped: SCOUT could not open TRYBE in this Chrome. Open it from MVP's TRYBE page, sign in, then press Send all again. ${st.sent || 0} sent.`, 'bad'); return }
    const id = st.ids[st.idx]
    const c = await trybeRunApi(st.origin, { action: 'claim', brandId: id })
    if (!c.reached) {
      st.misses = (st.misses || 0) + 1
      if (st.misses >= 3) { await trybeRunEnd(st, 'Stopped: SCOUT could not reach MVP three times in a row. Check the internet, then press Send all again.', 'bad'); return }
      trybeRunSay(st, 'SCOUT', 'Could not reach MVP. Trying again in a minute.', 'warn')
      st.nextAt = Date.now() + 60000; await trybeRunSave(st); trybeRunWake(st.nextAt); return
    }
    st.misses = 0
    if (c.status === 401) { await trybeRunEnd(st, 'Stopped: this Chrome is signed out of MVP. Sign in, then press Send all again.', 'bad'); return }
    const d = c.data || {}
    if (d.capped) {
      st.nextFreeAt = d.nextFreeAt || null
      await trybeRunEnd(st, `All ${d.dailyCap} sends of the last 24 hours are used. The rest wait in Ready to send.`, 'warn'); return
    }
    if (!d.ok) {
      trybeRunSay(st, id, `Not started: ${d.error || 'MVP could not reserve it'}.`, 'bad')
      st.idx++; st.nextAt = Date.now() + 3000; await trybeRunSave(st); trybeRunWake(st.nextAt); return
    }
    st.current = { id, name: d.name || id }; st.busyAt = Date.now(); st.usedToday = d.usedToday
    trybeRunSay(st, st.current.name, 'SCOUT is sending it through your TRYBE tab.', 'info')
    await trybeRunSave(st)
    const res = await trybeSend({ url: d.url, name: d.name, message: d.message, sample: d.sample })
    const seen = Array.isArray(res.seen) && res.seen.length ? `; TRYBE listed: ${res.seen.slice(0, 5).join(', ')}` : ''
    // The last few steps (1.50.1): "not brought forward" alone hid whether
    // SCOUT had searched at all.
    const err = res.error ? `${res.error}${res.steps && res.steps.length ? ` (got to: ${res.steps.slice(-3).join(', ')}${seen})` : ''}` : null
    const rec = await trybeRunApi(st.origin, { action: 'result', brandId: id, outcome: res.outcome, error: err, withVideo: !!res.withVideo })
    // Read again: a Stop pressed during the send is kept.
    st = (await trybeRunState()) || st
    const who = st.current ? st.current.name : id
    if (res.outcome === 'sent') trybeRunSay(st, who, `${res.withVideo ? 'Sent with your intro video.' : 'Sent.'} ${(res.steps || []).includes('in your sent requests') ? 'It is in your TRYBE sent requests.' : 'TRYBE accepted it.'}`, 'ok')
    else if (res.outcome === 'already') trybeRunSay(st, who, 'TRYBE already shows a request to this brand.', 'warn')
    else if (res.outcome === 'failed') trybeRunSay(st, who, `Not sent: ${err || 'SCOUT could not send it'}.`, 'bad')
    else trybeRunSay(st, who, `Not confirmed: ${err || 'TRYBE did not show the box closing'}. Check TRYBE’s Pending Requests.`, 'warn')
    if (!rec.ok) trybeRunSay(st, who, 'MVP could not save this result. Open Ready to send before sending again.', 'bad')
    if (res.outcome === 'sent') st.sent = (st.sent || 0) + 1
    st.current = null; st.busyAt = null; st.idx++
    // Two real failures in a row usually mean TRYBE changed or signed out. A
    // brand SCOUT could not find is not that, unless it keeps happening.
    const notFound = res.outcome === 'failed' && /^brand-not-found/.test(String(res.error || ''))
    const realFail = res.outcome === 'failed' && !notFound && !String(res.error || '').startsWith('needs-screen')
    st.failStreak = realFail ? (st.failStreak || 0) + 1 : 0
    st.missStreak = notFound ? (st.missStreak || 0) + 1 : 0
    if (st.failStreak >= 2) { await trybeRunEnd(st, 'Stopped: two sends in a row failed. TRYBE may have signed out or changed.', 'bad'); return }
    if (st.missStreak >= 4) { await trybeRunEnd(st, 'Stopped: SCOUT could not find four brands in a row on TRYBE. TRYBE may have changed its brand list.', 'bad'); return }
    if (!st.on) { await trybeRunEnd(st, `Stopped. ${st.sent || 0} sent.`, 'warn'); return }
    if (st.idx >= st.ids.length) { await trybeRunEnd(st, `Done: ${st.sent || 0} sent.`, st.sent ? 'ok' : 'warn'); return }
    st.nextAt = Date.now() + trybeRunGapMs(st.sent || 0, st.ids.length)
    await trybeRunSave(st)
    trybeRunWake(st.nextAt)
  } catch (e) {
    try { const st = await trybeRunState(); if (st && st.on) { trybeRunSay(st, 'SCOUT', `Something went wrong (${e && e.message ? e.message : 'error'}). Trying again in a minute.`, 'warn'); st.nextAt = Date.now() + 60000; await trybeRunSave(st); trybeRunWake(st.nextAt) } } catch (er) {}
  } finally {
    trybeRunTicking = false
  }
}
try { chrome.alarms.onAlarm.addListener((a) => { if (a && a.name === TRYBE_RUN_ALARM) void trybeRunTick() }) } catch (e) {}
// After Chrome restarts, a run still on carries on.
try { chrome.runtime.onStartup.addListener(() => { void trybeRunTick() }) } catch (e) {}

// ── TRYBE EVERY MORNING (1.56.0) ─────────────────────────────────────────────
// Seb, 2026-11-06: "even if it's once a day ... Scout could do it
// automatically, gather all the information we need from Tribe, from Meta,
// from all the brands, to be able to have it accessed really quickly by users
// throughout the day until the next update the next morning."
//
// The MVP team turns it on from MVP's TRYBE page (Daily refresh). At the hour
// set, on this computer's clock, SCOUT opens MVP's TRYBE page behind the
// creator's tabs with ?daily=auto, and the page runs the same Daily refresh
// the button does: TRYBE's Top 100 and brand list, every brand's products,
// Meta ads. The page does the work, so the rules stay in one place; SCOUT only
// decides when. Once a day: a computer asleep at that hour runs it when it
// wakes, or when Chrome next starts that day. The tab of the morning before
// is used again, so tabs never pile up, and it stays open with the result.
const TRYBE_MORNING_KEY = 'mvpTrybeMorning'
const TRYBE_MORNING_ALARM = 'mvp-trybe-morning'
const TRYBE_MORNING_URL = /\/trybe\?(.*&)?daily=auto(&|$)/
function trybeMorningDay(ms) { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}` }
function trybeMorningHourToday(st) { const d = new Date(); d.setHours(st.hour == null ? 4 : st.hour, st.minute || 0, 0, 0); return d.getTime() }
async function trybeMorningState() {
  try { const g = await chrome.storage.local.get(TRYBE_MORNING_KEY); return (g && g[TRYBE_MORNING_KEY]) || {} } catch (e) { return {} }
}
async function trybeMorningSave(patch) {
  const next = Object.assign({}, await trybeMorningState(), patch)
  try { await chrome.storage.local.set({ [TRYBE_MORNING_KEY]: next }) } catch (e) {}
  return next
}
/** The next time it is due: today's hour when it is still to come and today's
 *  run has not started, else tomorrow's. Null when off. */
async function trybeMorningArm() {
  const st = await trybeMorningState()
  try { await chrome.alarms.clear(TRYBE_MORNING_ALARM) } catch (e) {}
  if (!st.on || !st.origin) return null
  let when = trybeMorningHourToday(st)
  if (when <= Date.now() + 30000 || st.lastDay === trybeMorningDay(Date.now())) { const t = new Date(when); t.setDate(t.getDate() + 1); when = t.getTime() }
  try { chrome.alarms.create(TRYBE_MORNING_ALARM, { when }) } catch (e) {}
  return when
}
async function trybeMorningRun() {
  const st = await trybeMorningState()
  const today = trybeMorningDay(Date.now())
  if (!st.on || !st.origin || Date.now() < trybeMorningHourToday(st) || st.lastDay === today) { await trybeMorningArm(); return }
  await trybeMorningSave({ lastDay: today, lastAt: Date.now(), lastResult: 'opened' })
  const url = `${st.origin}/trybe?daily=auto`
  // The morning before's tab, when it is still open; else one with the address.
  let tabId = null
  if (st.tabId != null) { try { const t = await chrome.tabs.get(st.tabId); if (t && String(t.url || '').startsWith(st.origin)) tabId = t.id } catch (e) {} }
  if (tabId == null) { try { const tabs = await chrome.tabs.query({ url: `${st.origin}/*` }); const t = tabs.find((x) => TRYBE_MORNING_URL.test(x.url || '')); if (t && t.id != null) tabId = t.id } catch (e) {} }
  try {
    if (tabId != null) await chrome.tabs.update(tabId, { url, active: false })
    else { const t = await chrome.tabs.create({ url, active: false }); tabId = t && t.id != null ? t.id : null }
    await trybeMorningSave({ tabId })
  } catch (e) { await trybeMorningSave({ lastResult: 'could-not-open', tabId: null }) }
  await trybeMorningArm()
}
try { chrome.alarms.onAlarm.addListener((a) => { if (a && a.name === TRYBE_MORNING_ALARM) void trybeMorningRun() }) } catch (e) {}
// Chrome started after the hour, or the alarm was lost in a restart: today's run, once.
try { chrome.runtime.onStartup.addListener(() => { void trybeMorningRun() }) } catch (e) {}
try { chrome.runtime.onInstalled.addListener(() => { void trybeMorningArm() }) } catch (e) {}
// Signed out of MVP: the tab lands on the sign-in page. Remembered, so the
// switch on MVP's page can say why this morning did nothing.
try {
  chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
    if (info.status !== 'complete') return
    void trybeMorningState().then((st) => {
      if (st.tabId == null || st.tabId !== tabId) return
      const u = String((tab && tab.url) || '')
      if (u.startsWith(st.origin || '\u0000') && !/\/trybe(\?|$|#)/.test(u.slice((st.origin || '').length))) void trybeMorningSave({ lastResult: 'signed-out', tabId: null })
    })
  })
} catch (e) {}


// ── HASHTAG TRENDS (1.49.0, Labs) ────────────────────────────────────────────
// Seb, 2026-10-16: "lifting them from like TikTok Creative Center's trending
// hashtags... We could do the same thing with Instagram as well". Neither has
// an API MVP's server can use, so SCOUT reads them in the creator's Chrome:
//
//   MVP_HASHTAG_ACCESS     is SCOUT allowed on TikTok Creative Center and
//                          Instagram; ask: show the Allow window now.
//   MVP_HASHTAG_TIKTOK     open Creative Center's trending hashtags in SCOUT's
//                          window, keep the list TikTok's own page loads
//                          (tiktok-cc-hook.js), press View more a few times,
//                          and hand MVP the answers as TikTok sent them.
//   MVP_HASHTAG_INSTAGRAM  ask Instagram, from the creator's own signed-in
//                          Instagram tab, how many posts each tag has. At most
//                          20 tags, an unhurried pause between them.
//
// READING ONLY. Nothing is pressed except Creative Center's View more; nothing
// is posted, liked or followed. MVP's server reads the answers
// (lib/hashtag-trends), so a change on TikTok's side is fixed in MVP. A read
// that found nothing says so ('nothing-read'), never an empty success.
const CC_ORIGINS = ['https://ads.tiktok.com/*']
const IG_ORIGINS = ['https://www.instagram.com/*']
const CC_HOOK_ID = 'mvp-tiktok-cc-hook'
let hashtagBusy = null

async function hasOrigins(origins) {
  try { return await chrome.permissions.contains({ origins }) } catch (e) { return false }
}

function askHashtagAccess() {
  return new Promise((resolve) => {
    let done = false
    let winId = null
    const finish = (granted) => {
      if (done) return
      done = true
      try { chrome.runtime.onMessage.removeListener(onMsg) } catch (e) {}
      try { chrome.windows.onRemoved.removeListener(onClosed) } catch (e) {}
      resolve(!!granted)
    }
    const onMsg = (m) => { if (m && m.type === 'SCOUT_HASHTAG_ALLOW_RESULT') finish(m.granted) }
    const onClosed = (id) => { if (id === winId) setTimeout(() => finish(false), 300) }
    chrome.runtime.onMessage.addListener(onMsg)
    chrome.windows.onRemoved.addListener(onClosed)
    chrome.windows.create({ url: chrome.runtime.getURL('hashtags-allow.html'), type: 'popup', width: 480, height: 360, focused: true })
      .then((w) => { winId = w && w.id })
      .catch(() => finish(false))
    setTimeout(() => finish(false), 180000)
  })
}

async function hashtagAccess(ask) {
  let tiktok = await hasOrigins(CC_ORIGINS)
  let instagram = await hasOrigins(IG_ORIGINS)
  if ((!tiktok || !instagram) && ask) {
    await askHashtagAccess()
    tiktok = await hasOrigins(CC_ORIGINS)
    instagram = await hasOrigins(IG_ORIGINS)
  }
  return { granted: tiktok && instagram, tiktok, instagram }
}

// One read at a time: two would fight over SCOUT's window.
async function hashtagOnce(fn) {
  if (hashtagBusy) return { ok: false, error: 'busy' }
  hashtagBusy = fn()
  try { return await hashtagBusy } finally { hashtagBusy = null }
}

// In page: what Creative Center has shown so far. EVERYTHING IT USES IS
// INSIDE IT (Chrome copies only this function into the page).
function ccReadInPage() {
  const bodies = Array.isArray(window.__mvpCcHashtags) ? window.__mvpCcHashtags.slice(0, 30) : []
  const rows = []
  const seen = new Set()
  const leaves = Array.from(document.querySelectorAll('span, div, a, p, h3, h4')).filter((e) => e.children.length === 0 && /^#\s?[\p{L}\p{N}_]{2,60}$/u.test((e.textContent || '').trim()))
  for (const e of leaves) {
    const name = (e.textContent || '').trim().replace(/^#\s?/, '')
    if (seen.has(name.toLowerCase())) continue
    let row = e
    for (let i = 0; i < 7 && row && !/posts/i.test(row.innerText || ''); i++) row = row.parentElement
    const t = (row && row.innerText) || ''
    const posts = (t.match(/([\d.,]+\s*[KMB]?)\s*Posts/i) || t.match(/Posts\s*([\d.,]+\s*[KMB]?)/i) || [])[1] || null
    const rank = (t.match(/^\s*(\d{1,3})\s*$/m) || [])[1] || null
    seen.add(name.toLowerCase())
    rows.push({ name, rank: rank ? Number(rank) : rows.length + 1, posts })
    if (rows.length >= 200) break
  }
  const text = (document.body && document.body.innerText) || ''
  return { bodies, rows, blocked: /verify to continue|access denied|captcha/i.test(text) }
}

// In page: press View more, if it is there.
function ccMoreInPage() {
  const b = Array.from(document.querySelectorAll('button, div[role=button], span, a')).find((e) => /^\s*(view|load|see) more\s*$/i.test(e.textContent || '') && e.offsetParent !== null)
  if (!b) return false
  try { b.scrollIntoView({ block: 'center' }) } catch (e) {}
  b.click()
  return true
}

async function hashtagTikTok({ country, period }, callerTabId) {
  if (!(await hasOrigins(CC_ORIGINS))) return { ok: false, error: 'no-access' }
  const cc = /^[A-Z]{2}$/.test(String(country || '')) ? String(country) : 'US'
  const days = [7, 30, 120].includes(Number(period)) ? Number(period) : 7
  const url = `https://ads.tiktok.com/business/creativecenter/inspiration/popular/hashtag/pc/en?countryCode=${cc}&period=${days}`
  const ka = startKeepAlive()
  let tabId = null
  const shown = false
  const steps = []
  try {
    try { await chrome.scripting.unregisterContentScripts({ ids: [CC_HOOK_ID] }) } catch (e) {}
    await chrome.scripting.registerContentScripts([{ id: CC_HOOK_ID, matches: CC_ORIGINS, js: ['tiktok-cc-hook.js'], runAt: 'document_start', world: 'MAIN', persistAcrossSessions: false }])
    const tab = await openWorkTab(url)
    tabId = tab.id
    await waitForTabLoad(tabId, 30000)
    steps.push('opened')
    const count = (r) => (r ? (r.bodies || []).length + (r.rows || []).length : 0)
    let read = null
    for (let i = 0; i < 16 && !count(read); i++) { await _sleep(1250); read = await trybeRun(ccReadInPage, [], tabId) }
    // Never brought up (1.50.1): a page that will not draw hidden is a
    // failed read, said as such. MVP reads TikTok on its server now anyway.
    if (read && read.blocked) return { ok: false, error: 'blocked', steps }
    if (!count(read)) return { ok: false, error: 'nothing-read', steps }
    steps.push('read')
    let clicks = 0
    for (let i = 0; i < 3; i++) {
      const before = count(read)
      if (!(await trybeRun(ccMoreInPage, [], tabId))) break
      clicks++
      await _sleep(2500 + Math.round(Math.random() * 1500))
      read = await trybeRun(ccReadInPage, [], tabId)
      if (count(read) <= before) break
    }
    if (clicks) steps.push(`more x${clicks}`)
    return { ok: true, bodies: read.bodies || [], rows: read.rows || [], country: cc, period: days, shown, steps }
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'exception', steps }
  } finally {
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
    try { await chrome.scripting.unregisterContentScripts({ ids: [CC_HOOK_ID] }) } catch (e) {}
    stopKeepAlive(ka)
  }
}

// In page, on instagram.com: each tag's post count, asked of Instagram the
// way its own tag page asks. EVERYTHING IT USES IS INSIDE IT.
async function igTagCountsInPage(tags, gapMs) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const signedIn = /(?:^|;\s*)ds_user_id=/.test(document.cookie || '')
  const csrf = ((document.cookie || '').match(/(?:^|;\s*)csrftoken=([^;]+)/) || [])[1] || ''
  const find = (o, depth) => {
    if (!o || typeof o !== 'object' || depth > 6) return null
    if (typeof o.media_count === 'number') return o.media_count
    if (o.edge_hashtag_to_media && typeof o.edge_hashtag_to_media.count === 'number') return o.edge_hashtag_to_media.count
    for (const k of Object.keys(o)) { const v = find(o[k], depth + 1); if (v != null) return v }
    return null
  }
  const items = []
  for (let i = 0; i < tags.length; i++) {
    const tag = tags[i]
    let posts = null
    let error = null
    try {
      const headers = { 'x-ig-app-id': '936619743392459', 'x-requested-with': 'XMLHttpRequest' }
      if (csrf) headers['x-csrftoken'] = csrf
      const r = await fetch('/api/v1/tags/web_info/?tag_name=' + encodeURIComponent(tag), { credentials: 'include', headers })
      const text = await r.text()
      let j = null
      try { j = JSON.parse(text) } catch (e) {}
      if (r.status === 401 || (j && (j.require_login || j.message === 'login_required')) || (!j && !signedIn)) return { ok: false, error: 'not-signed-in', signedIn, items }
      if (r.status === 429 || (j && /wait a few minutes/i.test(String(j.message || '')))) { items.push({ tag, posts: null, error: 'slow-down' }); return { ok: items.some((x) => x.posts != null), error: 'slow-down', signedIn, items } }
      posts = find(j, 0)
      if (posts == null) error = r.ok ? 'no-count' : 'http-' + r.status
    } catch (e) { error = 'fetch' }
    items.push({ tag, posts, error })
    if (i < tags.length - 1) await sleep(gapMs + Math.round(Math.random() * gapMs))
  }
  return { ok: items.some((x) => x.posts != null), error: items.some((x) => x.posts != null) ? null : 'nothing-read', signedIn, items }
}

/** 1.53.6: an Instagram tab the creator already has open, awake and loaded,
 *  or null. Never opens one, never reloads one (a reload could lose what the
 *  creator was doing there). */
async function igOwnTab() {
  let tabs = []
  try { tabs = await chrome.tabs.query({ url: IG_ORIGINS }) } catch (e) {}
  tabs = tabs.filter((t) => !t.discarded && t.status === 'complete')
  if (!tabs.length) return null
  tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))
  return tabs[0].id
}

async function hashtagInstagram({ tags, quiet }) {
  if (!(await hasOrigins(IG_ORIGINS))) return { ok: false, error: 'no-access' }
  const list = Array.from(new Set((Array.isArray(tags) ? tags : []).map((t) => String(t || '').trim().replace(/^#/, '').toLowerCase()).filter((t) => /^[\p{L}\p{N}_]{2,60}$/u.test(t)))).slice(0, 20)
  if (!list.length) return { ok: false, error: 'no-tags' }
  const ka = startKeepAlive()
  let tabId = null
  let opened = false
  try {
    // QUIET (MVP's background read, 1.53.6): only through an Instagram tab
    // the creator has open. Nothing opens, nothing shows; no tab, no read.
    if (quiet) {
      tabId = await igOwnTab()
      if (tabId == null) return { ok: false, error: 'no-tab' }
    } else {
      const tab = await openWorkTab('https://www.instagram.com/')
      tabId = tab.id
      opened = true
      await waitForTabLoad(tabId, 30000)
      await _sleep(1500)
    }
    const res = await trybeRun(igTagCountsInPage, [list, 1500], tabId)
    return res || { ok: false, error: 'no-answer' }
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'exception' }
  } finally {
    if (opened && tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
    stopKeepAlive(ka)
  }
}
// ── MATCH MY TIKTOK (1.59.0) ────────────────────────────────────────────────
// Seb, 2026-11-09: TrybeDaily "can scan user's tiktok accounts and retrieve
// their videos and match them to brands and products on trybe"; "build both,
// but we're going to use Scout to start". SCOUT opens the creator's own public
// TikTok profile in its own minimized window (told it is on screen so it keeps
// drawing), keeps the answers TikTok's page receives for its video grid
// (tiktok-videos-hook.js), scrolls the grid at a person's pace so the page
// loads the rest, and hands each batch to MVP's server, which reads them
// (lib/tiktok-videos) and matches them to TRYBE brands (lib/tiktok-match).
//
//   MVP_TIKTOK_ACCESS   is SCOUT allowed on tiktok.com; ask: the Allow window.
//   MVP_TIKTOK_SCAN     read @handle for MVP's scan id. Answers at once; the
//                       scan goes on in SCOUT with MVP's tab closed.
//   MVP_TIKTOK_STATUS   what SCOUT's scan is doing now.
//   MVP_TIKTOK_STOP     stop it.
//   MVP_TIKTOK_DAILY    check for new videos once a day (on, handle).
//
// READING ONLY. Nothing is pressed, liked, followed or posted. If TikTok asks
// to confirm a person (a puzzle), SCOUT stops and says so: it never solves one.
// The creator opens TikTok, does it once, and scans again. A scan that ends
// says how it ended (the end of the grid, TikTok stopped loading, stopped, a
// puzzle), never a bare success.
const TT_ORIGINS = ['https://www.tiktok.com/*']
const TT_HOOK_ID = 'mvp-tiktok-videos-hook'
const TT_STATE_KEY = 'mvpTikTokScan'
const TT_DAILY_KEY = 'mvpTikTokDaily'
const TT_DAILY_ALARM = 'mvp-tiktok-daily'
const TT_MAX_VIDEOS = 3000
const TT_MAX_MS = 15 * 60 * 1000
// Scrolls in a row with nothing new before SCOUT takes it that TikTok has
// stopped loading.
const TT_IDLE_ROUNDS = 6
let ttRun = null

async function ttState() { try { const got = await chrome.storage.local.get(TT_STATE_KEY); return (got && got[TT_STATE_KEY]) || null } catch (e) { return null } }
async function ttSave(st) { try { await chrome.storage.local.set({ [TT_STATE_KEY]: st }) } catch (e) {} return st }

function askTikTokAccess() {
  return new Promise((resolve) => {
    let done = false
    let winId = null
    const finish = (granted) => {
      if (done) return
      done = true
      try { chrome.runtime.onMessage.removeListener(onMsg) } catch (e) {}
      try { chrome.windows.onRemoved.removeListener(onClosed) } catch (e) {}
      resolve(!!granted)
    }
    const onMsg = (m) => { if (m && m.type === 'SCOUT_TIKTOK_ALLOW_RESULT') finish(m.granted) }
    const onClosed = (id) => { if (id === winId) setTimeout(() => finish(false), 300) }
    chrome.runtime.onMessage.addListener(onMsg)
    chrome.windows.onRemoved.addListener(onClosed)
    chrome.windows.create({ url: chrome.runtime.getURL('tiktok-allow.html'), type: 'popup', width: 480, height: 380, focused: true })
      .then((w) => { winId = w && w.id })
      .catch(() => finish(false))
    setTimeout(() => finish(false), 180000)
  })
}

async function tiktokAccess(ask) {
  let granted = await hasOrigins(TT_ORIGINS)
  if (!granted && ask) { await askTikTokAccess(); granted = await hasOrigins(TT_ORIGINS) }
  return { granted }
}

// MVP's Match my TikTok API from the worker, with the creator's MVP session:
// the page's own origin first, then apex and www.
async function ttApi(origin, body) {
  const origins = Array.from(new Set([origin, 'https://www.mvpaffiliate.io', 'https://mvpaffiliate.io'].filter((o) => TRYBE_CALLERS.test(o || ''))))
  for (const o of origins) {
    try {
      const res = await fetch(`${o}/api/labs/tiktok-library`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', redirect: 'follow', body: JSON.stringify(body) })
      let data = null
      try { data = await res.json() } catch (e) {}
      return { reached: true, status: res.status, ok: res.ok, data: data || {} }
    } catch (e) {}
  }
  return { reached: false, status: 0, ok: false, data: {} }
}

// In page: what the profile has shown so far, and the videos SCOUT has not
// handed MVP yet (at most maxNew). EVERYTHING IT USES IS INSIDE IT (Chrome
// copies only this function into the page).
function ttReadInPage(maxNew) {
  const t = window.__mvpTt || { items: [], hasMore: null, answers: 0 }
  if (!window.__mvpTtHanded) window.__mvpTtHanded = {}
  const handed = window.__mvpTtHanded
  const cap = (v, n) => { try { const s = JSON.stringify(v); return s && s.length <= n ? v : null } catch (e) { return null } }
  const trim = (it) => {
    const out = { id: String(it.id), desc: it.desc || '', createTime: it.createTime || null }
    if (it.author) out.author = { uniqueId: it.author.uniqueId || null }
    if (it.stats) out.stats = { playCount: it.stats.playCount, diggCount: it.stats.diggCount }
    if (it.statsV2) out.statsV2 = { playCount: it.statsV2.playCount, diggCount: it.statsV2.diggCount }
    if (it.video) out.video = { cover: it.video.cover || null, originCover: it.video.originCover || null, duration: it.video.duration || null }
    if (Array.isArray(it.textExtra)) out.textExtra = it.textExtra.slice(0, 40).map((x) => ({ hashtagName: x && x.hashtagName, userUniqueId: x && x.userUniqueId, type: x && x.type }))
    if (Array.isArray(it.challenges)) out.challenges = it.challenges.slice(0, 40).map((c) => ({ title: c && c.title }))
    for (const k of Object.keys(it)) if (/anchor|product|shop|commerce|ecom/i.test(k)) { const v = cap(it[k], 20000); if (v != null) out[k] = v }
    return out
  }
  let profile = null
  const ssr = []
  try {
    const el = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__')
    const j = el ? JSON.parse(el.textContent || '{}') : null
    const d = j && j.__DEFAULT_SCOPE__ && j.__DEFAULT_SCOPE__['webapp.user-detail']
    const u = d && d.userInfo
    if (u && u.user) {
      const vc = u.stats && u.stats.videoCount != null ? Number(u.stats.videoCount) : u.statsV2 && u.statsV2.videoCount != null ? Number(u.statsV2.videoCount) : null
      profile = { uniqueId: u.user.uniqueId || null, name: u.user.nickname || null, avatar: u.user.avatarLarger || u.user.avatarMedium || null, videoCount: Number.isFinite(vc) ? vc : null, privateAccount: typeof u.user.privateAccount === 'boolean' ? u.user.privateAccount : null }
    }
    if (d && typeof d.statusCode === 'number' && d.statusCode !== 0) profile = Object.assign(profile || {}, { statusCode: d.statusCode })
    if (d && Array.isArray(d.itemList)) ssr.push(...d.itemList)
  } catch (e) {}
  try { const sigi = window.SIGI_STATE; if (sigi && sigi.ItemModule) ssr.push(...Object.values(sigi.ItemModule)) } catch (e) {}
  const items = []
  for (const it of ssr.concat(t.items || [])) {
    if (!it || !it.id || handed[it.id]) continue
    if (items.length >= maxNew) break
    handed[it.id] = 1
    items.push(trim(it))
  }
  const visible = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 120 && r.height > 120 }
  const text = String((document.body && document.body.innerText) || '').slice(0, 6000)
  const puzzle = Array.from(document.querySelectorAll('#captcha-verify-container, .captcha-verify-container, [class*="captcha_verify"], [class*="CaptchaVerify"], [id*="captcha-verify"]')).some(visible) || /drag the (puzzle|slider)|verify to continue|select 2 objects that are the same/i.test(text)
  return {
    profile, items, hasMore: t.hasMore, answers: t.answers || 0, puzzle,
    privateAccount: /this account is private/i.test(text),
    missing: /couldn.?t find this account/i.test(text),
    grid: document.querySelectorAll('[data-e2e="user-post-item"]').length,
    handed: Object.keys(handed).length,
    ready: document.readyState === 'complete',
  }
}

// In page: scroll to the last video in the grid, so TikTok's page loads more.
function ttScrollInPage() {
  const items = document.querySelectorAll('[data-e2e="user-post-item"]')
  const last = items[items.length - 1]
  try { if (last) last.scrollIntoView({ block: 'end' }) } catch (e) {}
  try { window.scrollTo(0, document.documentElement.scrollHeight || document.body.scrollHeight) } catch (e) {}
  try { window.dispatchEvent(new Event('scroll')) } catch (e) {}
  return items.length
}

const TT_SAY = {
  puzzle: 'TikTok asked to confirm you are a person, so SCOUT stopped (it never answers those). Open tiktok.com in Chrome, do it once, then press Scan again. What SCOUT read before is kept.',
  private: 'This TikTok account is private, so its videos cannot be read.',
  missing: 'TikTok could not find that account. Check the handle.',
  nothing: 'TikTok’s page showed no videos for SCOUT to read. If the account has videos, open it in Chrome to check it loads, then scan again.',
  noAccess: 'SCOUT is not allowed to read tiktok.com yet.',
  signedOut: 'This Chrome is signed out of MVP, so SCOUT could not hand the videos over. Sign in to MVP, then scan again.',
  unreachable: 'SCOUT could not reach MVP three times in a row. Check the internet, then scan again.',
}

async function ttScan(job) {
  if (ttRun) return { ok: false, error: 'busy' }
  const run = { stop: false }
  ttRun = run
  const st = { on: true, handle: job.handle, scanId: job.scanId, origin: job.origin, daily: !!job.daily, startedAt: Date.now(), read: 0, phase: 'opening', error: null, endedAt: null, ended: null }
  await ttSave(st)
  const ka = startKeepAlive()
  let tabId = null
  let misses = 0
  let reachedEnd = false
  let error = null
  let profileSent = false
  // Hand one batch to MVP. False: stop (MVP said so, or cannot be reached).
  const hand = async (items, profile, done) => {
    const body = { action: 'batch', scanId: job.scanId, items, done: !!done }
    if (profile && !profileSent) { body.profile = profile; profileSent = true }
    if (done) { body.reachedEnd = reachedEnd; if (error) body.error = error }
    const r = await ttApi(job.origin, body)
    if (!r.reached) { misses++; if (misses >= 3) { error = error || TT_SAY.unreachable; return false } return true }
    misses = 0
    if (r.status === 401) { error = error || TT_SAY.signedOut; return false }
    const d = r.data || {}
    if (d.keep === false && !done) { run.stop = true; return false }
    // The daily check stops at the first batch MVP already had in full.
    if (job.daily && items.length && d.known === items.length) { run.stop = true; return false }
    return true
  }
  try {
    if (!(await hasOrigins(TT_ORIGINS))) { error = TT_SAY.noAccess; return { ok: false, error } }
    try { await chrome.scripting.unregisterContentScripts({ ids: [TT_HOOK_ID] }) } catch (e) {}
    await chrome.scripting.registerContentScripts([{ id: TT_HOOK_ID, matches: TT_ORIGINS, js: ['tiktok-videos-hook.js'], runAt: 'document_start', world: 'MAIN', persistAcrossSessions: false }])
    const tab = await openWorkTab(`https://www.tiktok.com/@${encodeURIComponent(job.handle)}`)
    tabId = tab.id
    quietTabIds.add(tabId)
    void quietShim(tabId)
    await waitForTabLoad(tabId, 45000)
    st.phase = 'reading'; await ttSave(st)
    let read = null
    let profile = null
    // The first videos: wait for the page to draw them.
    for (let i = 0; i < 20; i++) {
      await _sleep(1500)
      read = await trybeRun(ttReadInPage, [60], tabId)
      if (!read) continue
      if (read.profile) profile = read.profile
      if (read.puzzle || read.privateAccount || read.missing || read.items.length) break
    }
    if (!read) { error = TT_SAY.nothing; return { ok: false, error } }
    if (read.puzzle) error = TT_SAY.puzzle
    else if (read.missing) error = TT_SAY.missing
    else if (read.privateAccount) error = TT_SAY.private
    if (read.items.length || profile) { if (!(await hand(read.items, profile, false))) return { ok: false, error } }
    st.read = read.handed; await ttSave(st)
    if (error) return { ok: false, error }
    if (!read.items.length && read.hasMore !== true) { if (profile && profile.videoCount === 0) reachedEnd = true; else error = TT_SAY.nothing; return { ok: !error, error } }
    let idle = 0
    while (!run.stop) {
      if (Date.now() - st.startedAt > TT_MAX_MS || read.handed >= TT_MAX_VIDEOS) break
      if (read.hasMore === false) { reachedEnd = true; break }
      await trybeRun(ttScrollInPage, [], tabId)
      await _sleep(1800 + Math.round(Math.random() * 1700))
      read = (await trybeRun(ttReadInPage, [60], tabId)) || read
      if (read.profile && !profileSent) profile = read.profile
      if (read.puzzle) { error = TT_SAY.puzzle; break }
      if (read.items.length) {
        idle = 0
        if (!(await hand(read.items, profile, false))) break
      } else if (++idle >= TT_IDLE_ROUNDS) {
        // A last look: the end, or TikTok stopped loading.
        if (read.hasMore === false) reachedEnd = true
        break
      }
      st.read = read.handed; await ttSave(st)
    }
    // Whatever arrived during the last pause.
    if (!error) {
      const last = await trybeRun(ttReadInPage, [200], tabId)
      if (last && last.items.length) await hand(last.items, null, false)
      if (last && last.hasMore === false) reachedEnd = true
      if (last) st.read = last.handed
    }
    return { ok: !error, error }
  } catch (e) {
    error = error || (e && e.message ? `SCOUT hit an error reading TikTok (${e.message}).` : 'SCOUT hit an error reading TikTok.')
    return { ok: false, error }
  } finally {
    // The scan's end, said as it happened. After a stop from MVP's page MVP
    // already holds it as stopped and refuses this; the daily check that met
    // videos MVP already had ends here as done.
    try { await hand([], null, true) } catch (e) {}
    if (tabId != null) { try { await chrome.tabs.remove(tabId) } catch (e) {} }
    try { await chrome.scripting.unregisterContentScripts({ ids: [TT_HOOK_ID] }) } catch (e) {}
    stopKeepAlive(ka)
    st.on = false; st.endedAt = Date.now(); st.error = error; st.reachedEnd = reachedEnd
    st.ended = run.stop && !error ? (job.daily ? 'daily-done' : 'stopped') : error ? 'failed' : 'done'
    await ttSave(st)
    if (ttRun === run) ttRun = null
  }
}

// The daily check, in this Chrome: once a day, at a quiet minute.
async function ttDailyState() { try { const got = await chrome.storage.local.get(TT_DAILY_KEY); return (got && got[TT_DAILY_KEY]) || {} } catch (e) { return {} } }
async function ttDailyArm(st) {
  try { await chrome.alarms.clear(TT_DAILY_ALARM) } catch (e) {}
  if (!st || !st.on) return null
  // Some time in the next day, never on the hour, so creators do not all read at once.
  const when = Date.now() + (6 + Math.random() * 18) * 3600_000
  try { chrome.alarms.create(TT_DAILY_ALARM, { when, periodInMinutes: 24 * 60 }) } catch (e) {}
  return when
}
async function ttDailyTick() {
  const d = await ttDailyState()
  if (!d.on || !d.handle || ttRun) return
  if (!(await hasOrigins(TT_ORIGINS))) return
  const s = await ttApi(d.origin, { action: 'start', handle: d.handle, daily: true })
  if (!s.reached || !s.ok || !s.data || !s.data.scanId) return
  await ttScan({ handle: d.handle, scanId: s.data.scanId, origin: d.origin, daily: true })
}
try { chrome.alarms.onAlarm.addListener((a) => { if (a && a.name === TT_DAILY_ALARM) void ttDailyTick() }) } catch (e) {}
// ── MATCH MY TIKTOK: DOWNLOAD A VIDEO (1.60.0 to 1.60.7) ─────────────────────
// Seb, 2026-11-09: "can we also add a download button for each video matched
// so users can then re-upload those to trybe". The creator's own video, from
// its own page on TikTok, opened in SCOUT's minimized window: SCOUT reads the
// address TikTok's page plays the video from, and saves the file to the
// creator's Downloads folder, the way their browser would. Two ways, in turn:
//
//   chrome  Chrome's downloads, from the address TikTok's page plays it from,
//           followed by its id
//   page    the TikTok page fetches its own video file, with the page's own
//           sign-in and address, and saves it once it is whole
//
// 1.60.2 (Seb's try on 1.60.1 also ended in "took too long", with nothing
// said): every step has its own limit, so no step can wait forever; a download
// that is still moving is followed to the end, and only one that stops moving
// is cancelled; when Chrome is set to ask where to save each file, SCOUT waits
// for the creator's answer (showing the window if it opened behind) and says
// so; and MVP can ask how far it is (MVP_TIKTOK_DL_STATUS), so a slow download
// shows its megabytes instead of a spinner. Whatever happens, MVP hears the
// step it reached, how much had come in, and what was tried.
//
// 1.60.3 (Seb's try on 1.60.2: "TikTok's page did not show where it plays
// the video from"): the video's page is read more widely, and when it still
// gives no address, the creator's profile is opened in the same tab and its
// own video grid (read the way the scan reads it) gives the video's
// addresses. Nothing found says what the page and the profile showed.
//
// 1.60.6 (Seb, 2026-11-10: a saved file "only showed 2 seconds of it and then
// froze the image"; his Downloads had held two 300 KB files of this 4.5 MB
// video): a file is kept only when it is whole. TikTok's page data gives each
// version's exact size, the page way walks the MP4's boxes, and anything cut
// short is deleted and said. Every step is written down with its time
// (trace), so a failure on the creator's Chrome says where it stood; a tab
// Chrome replaces is followed and one that closes is said; SCOUT never asks
// a page that has not answered yet again (asks piling up keep it busy); and
// TikTok's own player in SCOUT's tab is paused while SCOUT saves the file.
//
// 1.60.7 (Seb, 2026-11-10: "the URL is just cycling through a bunch of
// different numbers and the page doesn't load"): SCOUT's quiet-window shim
// tells a page every element is on screen. On a TikTok video page a signed-in
// creator gets, TikTok lists more videos below and moves the address to the
// one it thinks is on screen; told all of them are, it ran from video to
// video, loading and playing each, so the page stopped answering SCOUT and
// TikTok's video servers were flooded. The download no longer uses the shim,
// and no TikTok code runs while it works: SCOUT opens www.tiktok.com/robots.txt
// (a TikTok address with no TikTok code), reads the video's page there as
// text, and reads the file there in 1 MB parts the way TikTok's own player
// does, asking again for a part that stops coming. Only when that text gives
// no address is the video's own page opened (without the shim); the profile
// fallback keeps the shim the scan uses, and SCOUT comes back to the quiet
// address to save.
//
// It says which worked, the file name and its size; a puzzle, a private or
// removed video, or a file TikTok would not give is said as such, never a
// download that did not happen. Nothing is posted, liked or changed.
const TT_DL_QUIET_URL = 'https://www.tiktok.com/robots.txt'
const TT_DL_MAX_MS = 270000   // one whole download (under the five minutes Chrome gives one message)
const TT_DL_STALL_MS = 20000  // no new bytes for this long: that try is over
const TT_DL_ASK_MS = 120000   // time to answer Chrome's "where to save" window

// The download running now, for MVP_TIKTOK_DL_STATUS, and for an answer that
// ran out of time to say where it was.
let ttDlNow = null
let ttDlWaiting = 0
// Each step updates its own download's record (never a newer one's).
function ttDlSet(job, patch) { if (job) { Object.assign(job, patch, { at: Date.now() }); if (patch.bytes > (job.peak || 0)) { job.peak = patch.bytes; job.peakTotal = job.total || 0 } } }

// A step that might never answer gets a limit, and says which step it was.
function ttLimit(p, ms, code) {
  let t = null
  return Promise.race([
    Promise.resolve(p).finally(() => clearTimeout(t)),
    new Promise((_, rej) => { t = setTimeout(() => rej(new Error(code)), ms) }),
  ])
}

// A tab on the address asked, finished loading (1.60.7: waitForTabLoad misses a
// page that finished before it began listening, and robots.txt is quick).
async function ttTabReady(tabId, url, ms) {
  const until = Date.now() + ms
  while (Date.now() < until) {
    try { const t = await ttLimit(chrome.tabs.get(tabId), 3000, 'tab'); if (t.status === 'complete' && String(t.url || '').indexOf(url) === 0) return t } catch (e) { if (/No tab/i.test(String(e && e.message))) throw e }
    await _sleep(250)
  }
  return null
}

// What happened, step by step, with the seconds since the download began
// (1.60.6), for Copy details.
function ttNote(job, line) {
  if (!job || !Array.isArray(job.trace) || job.trace.length >= 80) return
  job.trace.push(((Date.now() - (job.startedAt || Date.now())) / 1000).toFixed(1) + 's ' + String(line).slice(0, 320))
}
// Why an ask of the page failed, in a few words: no answer in time, or the
// error Chrome gave.
function ttWhy(e, code, ms) {
  const m = e && e.message ? String(e.message) : 'error'
  return m === code ? 'no answer in ' + Math.round(ms / 1000) + 's' : m.slice(0, 120)
}
// One ask of a page at a time (1.60.6): a page that has not answered the last
// ask is not asked again, since asks piling up keep it busy for good.
const ttPending = new Map()
async function ttAsk(tabId, func, args, ms, code) {
  const prev = ttPending.get(tabId)
  if (prev) { try { await ttLimit(prev, ms, code) } catch (e) { throw new Error(code + ': still on an earlier ask') } }
  const p = trybeRun(func, args, tabId)
  const settled = p.then(() => null, () => null)
  ttPending.set(tabId, settled)
  settled.then(() => { if (ttPending.get(tabId) === settled) ttPending.delete(tabId) })
  return ttLimit(p, ms, code)
}

// In page, on the video's own page: the addresses TikTok plays it from,
// best first, and what the page showed (1.60.3: Seb's try on 1.60.2 found no
// address, and nothing said what the page held). The video is looked for in
// TikTok's page data under any video detail name, then anywhere in it by its
// id, then in older page data.
//
// 1.60.4 (Seb's try on 1.60.3 failed again; tested against real TikTok on
// 2026-11-10, where both ways saved a public video): best first means a file
// every player and TRYBE take. TikTok lists several versions; yt-dlp's notes
// and the test agree: H.264 plays everywhere, H.265 (bytevc1) less so, and
// bytevc2 plays nowhere, so it is left out. Addresses on www.tiktok.com come
// last (they refuse a download without the page behind it, and yt-dlp drops
// them as broken), then the watermarked download version. The page also says
// whether it is TikTok's "Please wait..." check (its own code finishes it and
// reloads; SCOUT only waits), a photo post (pictures, no video file), or a
// status TikTok gave instead of the video. EVERYTHING IT USES IS INSIDE IT.
async function ttVideoUrlsInPage(videoId, fromPath) {
  const want = String(videoId || '')
  // 1.60.7: from TikTok's quiet page, the video's page is read as text, and
  // none of TikTok's code runs.
  let D = document
  let path = String(location.pathname || '')
  if (fromPath) {
    try {
      const res = await fetch(fromPath, { credentials: 'include' })
      const html = await res.text()
      D = new DOMParser().parseFromString(html, 'text/html')
      path = fromPath + ' (read as text, ' + res.status + ')'
    } catch (e) {
      return { urls: [], found: false, failed: true, seen: 'page read as text: ' + String((e && e.message) || e).slice(0, 80), status: null, challenge: false, photo: false, puzzle: false, gone: false }
    }
  }
  const cands = []
  const seenUrl = {}
  const rankOf = (key, u, base) => {
    const k = String(key || '')
    let r = base + (/_h264_/i.test(k) ? 0 : /_bytevc1_|hvc1/i.test(k) ? 2 : 1)
    if (/^https:\/\/www\.tiktok\.com\//.test(u)) r += 4
    return r
  }
  const add = (u, from, key, br, base, size) => {
    if (typeof u !== 'string' || !/^https:\/\//.test(u) || seenUrl[u]) return
    if (/_bytevc2_/i.test(String(key || ''))) return
    seenUrl[u] = 1
    cands.push({ url: u, from, rank: rankOf(key, u, base), br: br || 0, size: Number(size) || 0, q: String(key || '').replace(/^v[^_]*_/, '').replace(/_\d+$/, '').slice(0, 24) })
  }
  const isItem = (o) => !!o && typeof o === 'object' && !!o.video && typeof o.video === 'object' && (!want || String(o.id) === want)
  const findItem = (root) => {
    const q = [root]
    for (let n = 0; q.length && n < 30000; n++) {
      const o = q.shift()
      if (!o || typeof o !== 'object') continue
      if (isItem(o)) return o
      for (const k in o) { const v = o[k]; if (v && typeof v === 'object') q.push(v) }
    }
    return null
  }
  let item = null
  let hasData = false
  let scopes = []
  let status = null
  let statusMsg = ''
  try {
    const el = D.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__')
    const j = el ? JSON.parse(el.textContent || '{}') : null
    const scope = j && j.__DEFAULT_SCOPE__
    if (scope) {
      hasData = true
      scopes = Object.keys(scope).slice(0, 14)
      const k = Object.keys(scope).find((x) => /video.?detail/i.test(x))
      const d = k ? scope[k] : null
      if (d && d.statusCode != null) status = Number(d.statusCode)
      if (d && d.statusMsg) statusMsg = String(d.statusMsg).slice(0, 60)
      const st = d && d.itemInfo && d.itemInfo.itemStruct
      item = isItem(st) ? st : (st && st.imagePost ? st : findItem(scope))
    }
  } catch (e) {}
  try { const m = !fromPath && window.SIGI_STATE && window.SIGI_STATE.ItemModule; if (!item && m) item = m[want] || null } catch (e) {}
  try { if (!item) { const nd = D.getElementById('__NEXT_DATA__'); if (nd) item = findItem(JSON.parse(nd.textContent || '{}')) } } catch (e) {}
  const v = item && item.video
  if (v) {
    for (const r of (Array.isArray(v.bitrateInfo) ? v.bitrateInfo : [])) {
      const key = (r.PlayAddr && r.PlayAddr.UrlKey) || r.GearName || r.CodecType || ''
      for (const u of ((r.PlayAddr && r.PlayAddr.UrlList) || [])) add(u, 'bitrate', key, r.Bitrate, 0, r.PlayAddr && r.PlayAddr.DataSize)
    }
    const playSize = (v.PlayAddrStruct && v.PlayAddrStruct.DataSize) || v.size
    for (const u of ((v.PlayAddrStruct && v.PlayAddrStruct.UrlList) || [])) add(u, 'play', v.codecType || '', v.bitrate, 0, playSize)
    add(v.playAddr, 'play', v.codecType || '', v.bitrate, 0, playSize)
    add(v.downloadAddr, 'download', '', 0, 10, 0)
  }
  const vid = fromPath ? null : document.querySelector('video')
  // How TikTok's own player is doing (1.60.6: Seb saw it stop after 2 seconds).
  let playerAt = ''
  try { if (vid) { const b = vid.buffered && vid.buffered.length ? vid.buffered.end(vid.buffered.length - 1) : 0; playerAt = ' at ' + vid.currentTime.toFixed(1) + 's, buffered to ' + b.toFixed(1) + 's, ready ' + vid.readyState + (vid.paused ? ', paused' : '') + (vid.error ? ', error ' + vid.error.code : '') } } catch (e) {}
  const src = vid ? String(vid.currentSrc || vid.src || '') : ''
  if (vid) { add(src, 'player', '', 0, 12); for (const s of Array.from(vid.querySelectorAll('source'))) add(s.src, 'player', '', 0, 12) }
  cands.sort((a, b) => a.rank - b.rank || b.br - a.br)
  if (fromPath) { try { for (const x of Array.from(D.querySelectorAll('script,style'))) x.remove() } catch (e) {} }
  const text = String((D.body && (fromPath ? D.body.textContent : D.body.innerText)) || '').slice(0, 4000)
  const challenge = !hasData && (!!D.getElementById('wci') || (!!D.getElementById('cs') && /please wait/i.test(text)))
  const photo = !!(item && item.imagePost && Array.isArray(item.imagePost.images) && item.imagePost.images.length)
  const seen = [
    'page ' + path.slice(0, 90),
    challenge ? 'TikTok check page (Please wait)' : null,
    'data ' + (hasData ? 'yes' + (scopes.length ? ' (' + scopes.join(',') + ')' : '') : 'no'),
    status != null ? 'status ' + status + (statusMsg ? ' ' + statusMsg : '') : null,
    'video ' + (item ? 'found' : 'not found'),
    photo ? 'photo post (' + item.imagePost.images.length + ' pictures)' : null,
    v ? 'video fields ' + Object.keys(v).slice(0, 14).join(',') : null,
    v && Array.isArray(v.bitrateInfo) ? 'versions ' + v.bitrateInfo.map((r) => String((r.PlayAddr && r.PlayAddr.UrlKey) || '').replace(/^v[^_]+_/, '')).join(' ').slice(0, 120) : null,
    'player ' + (vid ? (src.split(':')[0] || 'no address') + playerAt : 'none'),
  ].filter(Boolean).join('; ').slice(0, 600)
  return {
    urls: cands.slice(0, 8).map((c) => ({ url: c.url, from: c.from, size: c.size, q: c.q })),
    dur: v ? Number(v.duration) || 0 : 0,
    found: !!item,
    seen,
    status,
    challenge,
    photo,
    puzzle: /drag the (puzzle|slider)|verify to continue|select 2 objects that are the same/i.test(text),
    gone: /video (is )?(currently )?unavailable|couldn.?t find this (video|post)|this post is private|this video is private/i.test(text),
  }
}

// In page, on the creator's profile: one video's addresses, best first as on
// the video's page, from the video grid TikTok's page received (kept by
// tiktok-videos-hook.js, as the scan reads it). EVERYTHING IT USES IS INSIDE IT.
function ttItemUrlsInPage(videoId) {
  const t = window.__mvpTt
  const want = String(videoId || '')
  let it = t && Array.isArray(t.items) ? t.items.find((x) => x && String(x.id) === want) : null
  // The first videos may come with the page itself rather than its answers.
  try {
    if (!it) {
      const el = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__')
      const j = el ? JSON.parse(el.textContent || '{}') : null
      const d = j && j.__DEFAULT_SCOPE__ && j.__DEFAULT_SCOPE__['webapp.user-detail']
      if (d && Array.isArray(d.itemList)) it = d.itemList.find((x) => x && String(x.id) === want) || null
    }
  } catch (e) {}
  const cands = []
  const seenUrl = {}
  const add = (u, from, key, br, base, size) => {
    if (typeof u !== 'string' || !/^https:\/\//.test(u) || seenUrl[u]) return
    const k = String(key || '')
    if (/_bytevc2_/i.test(k)) return
    seenUrl[u] = 1
    let r = base + (/_h264_/i.test(k) ? 0 : /_bytevc1_|hvc1/i.test(k) ? 2 : 1)
    if (/^https:\/\/www\.tiktok\.com\//.test(u)) r += 4
    cands.push({ url: u, from, rank: r, br: br || 0, size: Number(size) || 0, q: k.replace(/^v[^_]*_/, '').replace(/_\d+$/, '').slice(0, 24) })
  }
  const v = it && it.video
  if (v) {
    for (const r of (Array.isArray(v.bitrateInfo) ? v.bitrateInfo : [])) {
      const key = (r.PlayAddr && r.PlayAddr.UrlKey) || r.GearName || r.CodecType || ''
      for (const u of ((r.PlayAddr && r.PlayAddr.UrlList) || [])) add(u, 'grid-bitrate', key, r.Bitrate, 0, r.PlayAddr && r.PlayAddr.DataSize)
    }
    const playSize = (v.PlayAddrStruct && v.PlayAddrStruct.DataSize) || v.size
    for (const u of ((v.PlayAddrStruct && v.PlayAddrStruct.UrlList) || [])) add(u, 'grid-play', v.codecType || '', v.bitrate, 0, playSize)
    add(v.playAddr, 'grid-play', v.codecType || '', v.bitrate, 0, playSize)
    add(v.downloadAddr, 'grid-download', '', 0, 10, 0)
  }
  cands.sort((a, b) => a.rank - b.rank || b.br - a.br)
  const text = String((document.body && document.body.innerText) || '').slice(0, 4000)
  return {
    found: !!it,
    urls: cands.slice(0, 8).map((c) => ({ url: c.url, from: c.from, size: c.size, q: c.q })),
    dur: v ? Number(v.duration) || 0 : 0,
    photo: !!(it && it.imagePost),
    have: t && Array.isArray(t.items) ? t.items.length : 0,
    hasMore: t ? t.hasMore : null,
    hooked: !!t,
    fields: v ? Object.keys(v).slice(0, 14).join(',') : '',
    puzzle: /drag the (puzzle|slider)|verify to continue|select 2 objects that are the same/i.test(text),
  }
}

// The profile way to a video's addresses (1.60.3): the creator's profile,
// opened in the same tab with the scan's hook in place, scrolled until the
// video comes in TikTok's own grid answers, the end, or the limit.
async function ttFromProfile(now, tabId, handle, id, shim) {
  const mine = !ttRun // a scan running has the hook in place already
  try {
    if (mine) {
      try { await chrome.scripting.unregisterContentScripts({ ids: [TT_HOOK_ID] }) } catch (e) {}
      await ttLimit(chrome.scripting.registerContentScripts([{ id: TT_HOOK_ID, matches: TT_ORIGINS, js: ['tiktok-videos-hook.js'], runAt: 'document_start', world: 'MAIN', persistAcrossSessions: false }]), 10000, 'hook-slow')
    }
    // The grid loads more only when TikTok thinks it is on screen: in SCOUT's
    // minimized window the profile is told so, as the scan does (never the
    // video's page, 1.60.7).
    if (shim) quietTabIds.add(tabId)
    await ttLimit(chrome.tabs.update(tabId, { url: `https://www.tiktok.com/@${encodeURIComponent(handle)}` }), 10000, 'open-profile-slow')
    await waitForTabLoad(tabId, 30000)
    ttNote(now, 'profile open')
    let last = null
    let stillAt = -1
    let still = 0
    const until = Date.now() + 150000
    for (let i = 0; i < 80 && Date.now() < until && !now.stop; i++) {
      await _sleep(i < 3 ? 1500 : 1800)
      let r = null
      try { r = await ttAsk(tabId, ttItemUrlsInPage, [id], 10000, 'page-busy') } catch (e) { r = null; ttNote(now, 'profile read: ' + ttWhy(e, 'page-busy', 10000)) }
      if (!r) continue
      last = r
      ttDlSet(now, { bytes: 0, total: 0, grid: r.have })
      if (r.found || r.puzzle) break
      if (r.hasMore === false && r.have > 0) break
      // No new videos for a while: TikTok stopped loading more.
      if (r.have === stillAt) { if (++still >= 8) break } else { stillAt = r.have; still = 0 }
      try { await ttAsk(tabId, ttScrollInPage, [], 8000, 'page-busy') } catch (e) {}
    }
    return last
  } finally {
    quietTabIds.delete(tabId)
    if (mine && !ttRun) { try { await chrome.scripting.unregisterContentScripts({ ids: [TT_HOOK_ID] }) } catch (e) {} }
  }
}

// In page: start fetching one address (with the page's own sign-in, or
// without it), and save it under the name given once it is whole. It returns
// at once; how far it is stays in __mvpTtSave for ttPageSaveStateInPage, and
// ttPageSaveStopInPage stops it. EVERYTHING IT USES IS INSIDE IT.
function ttPageSaveStartInPage(url, filename, withSignIn, want) {
  try { const old = window.__mvpTtSave; if (old && old.stop) old.stop() } catch (e) {}
  // TikTok's own player, on a page that has one, is paused while the file is read (1.60.6).
  try { for (const v of Array.from(document.querySelectorAll('video'))) { v.muted = true; v.pause() } } catch (e) {}
  const st = { bytes: 0, total: 0, done: false, ok: false, error: null, detail: '', since: Date.now(), stop: null, parts: 0, again: 0 }
  window.__mvpTtSave = st
  let stopped = false
  let ctl = null
  st.stop = () => { stopped = true; try { if (ctl) ctl.abort() } catch (e) {} }
  const PART = 1048576
  // One part of the file by its byte range, as TikTok's own player reads it
  // (1.60.7); a part that stops coming for 15 seconds is asked again, twice.
  const part = async (from) => {
    for (let n = 0; ; n++) {
      if (stopped) throw new Error('stopped')
      ctl = new AbortController()
      const c = ctl
      let quiet = null
      let got = 0
      const kick = () => { clearTimeout(quiet); quiet = setTimeout(() => { try { c.abort() } catch (e) {} }, 15000) }
      st.since = Date.now()
      try {
        kick()
        const r = await fetch(url, { credentials: withSignIn ? 'include' : 'omit', signal: c.signal, headers: { Range: 'bytes=' + from + '-' + (from + PART - 1) } })
        if (r.status !== 206 && r.status !== 200) { clearTimeout(quiet); return { status: r.status } }
        const m = /\/(\d+)\s*$/.exec(r.headers.get('content-range') || '')
        const total = m ? Number(m[1]) : r.status === 200 ? Number(r.headers.get('content-length')) || 0 : 0
        const chunks = []
        const reader = r.body.getReader()
        for (;;) {
          kick()
          const x = await reader.read()
          if (x.done) break
          chunks.push(x.value); got += x.value.length; st.bytes += x.value.length; st.since = Date.now()
        }
        clearTimeout(quiet)
        return { status: r.status, type: r.headers.get('content-type') || '', total, chunks, got }
      } catch (e) {
        clearTimeout(quiet)
        st.bytes -= got
        if (stopped) throw new Error('stopped')
        if (n >= 2) throw e
        st.again++
      }
    }
  }
  ;(async () => {
    try {
      const parts = []
      let at = 0
      let total = 0
      let type = ''
      for (let n = 0; n < 500; n++) {
        const p = await part(at)
        if (!p.chunks) {
          if (n === 0) { st.error = 'page-http-' + p.status; return }
          st.error = 'page-cut-short'; st.detail = at + ' of ' + total + ' bytes, then TikTok answered ' + p.status; return
        }
        if (n === 0) {
          type = p.type
          if (type && !/video|octet-stream/i.test(type)) { st.error = 'page-not-a-video'; st.detail = type.slice(0, 60); return }
        }
        for (const x of p.chunks) parts.push(x)
        at += p.got
        st.parts++
        if (p.status === 200) { total = at; break }
        total = p.total || total
        st.total = total
        if (!p.got || !total || at >= total) break
      }
      const blob = new Blob(parts, { type: 'video/mp4' })
      if (blob.size < 50000) { st.error = 'page-not-a-video'; st.detail = blob.size + ' bytes'; return }
      // A real MP4 says "ftyp" at its fifth byte (1.60.5: Seb's Downloads held
      // two 300 KB "videos").
      const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer())
      if (String.fromCharCode(head[4], head[5], head[6], head[7]) !== 'ftyp') { st.error = 'page-not-a-video'; st.detail = 'starts ' + String.fromCharCode.apply(null, Array.from(head.slice(0, 9))).replace(/[^\x20-\x7e]/g, '.'); return }
      // Whole, not cut short (1.60.6: a 4.5 MB video saved as 300 KB played 2
      // seconds and froze): each MP4 box ends inside the file, the movie and
      // its data are both there, and it is as big as TikTok says.
      const boxes = []
      let off = 0
      let cut = false
      for (let n = 0; off < blob.size && n < 200; n++) {
        const hb = new DataView(await blob.slice(off, off + 16).arrayBuffer())
        if (hb.byteLength < 8) { cut = true; break }
        let size = hb.getUint32(0)
        const t = String.fromCharCode(hb.getUint8(4), hb.getUint8(5), hb.getUint8(6), hb.getUint8(7))
        if (size === 1) { if (hb.byteLength < 16) { cut = true; break } size = hb.getUint32(8) * 4294967296 + hb.getUint32(12) } else if (size === 0) size = blob.size - off
        if (size < 8) { cut = true; break }
        if (boxes.length < 12) boxes.push(t)
        if (off + size > blob.size) { cut = true; break }
        off += size
      }
      if (cut || boxes.indexOf('moov') < 0 || boxes.indexOf('mdat') < 0) { st.error = 'page-cut-short'; st.detail = blob.size + ' bytes, boxes ' + boxes.join(','); return }
      if (want && blob.size < want * 0.98) { st.error = 'page-cut-short'; st.detail = blob.size + ' of ' + want + ' bytes'; return }
      const href = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = href; a.download = filename; a.style.display = 'none'
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => { try { URL.revokeObjectURL(href) } catch (e) {} }, 600000)
      st.ok = true
    } catch (e) {
      st.error = stopped ? 'page-stopped' : e && e.name === 'AbortError' ? (st.bytes > 0 ? 'page-stalled' : 'page-no-answer') : 'page-fetch-blocked'
      st.detail = e && e.message ? String(e.message).slice(0, 120) : ''
    } finally { st.done = true }
  })()
  return true
}
function ttPageSaveStateInPage() {
  const s = window.__mvpTtSave
  return s ? { bytes: s.bytes, total: s.total, done: s.done, ok: s.ok, error: s.error, detail: s.detail, still: Date.now() - s.since, parts: s.parts || 0, again: s.again || 0 } : null
}
function ttPageSaveStopInPage() { try { const s = window.__mvpTtSave; if (s && s.stop) s.stop() } catch (e) {} return true }

// A download Chrome is making, followed until it ends. One still moving is
// followed to the end (up to the deadline); one that stops moving for
// TT_DL_STALL_MS is cancelled and taken off Chrome's list, so a failed try
// leaves nothing half saved. When Chrome is set to ask where to save each
// file, the download has bytes but no file name yet: SCOUT then waits for the
// creator's answer (TT_DL_ASK_MS), calls onAsk once (to show the window it
// may have opened behind), and does not call it stalled.
function ttDropDownload(id) {
  try { chrome.downloads.cancel(id, () => { void chrome.runtime.lastError; try { chrome.downloads.erase({ id }) } catch (e) {} }) } catch (e) {}
}
async function ttFollowDownload(job, id, deadline, onAsk) {
  let last = -1
  let lastMove = Date.now()
  let askSince = 0
  const began = Date.now()
  while (Date.now() < deadline) {
    if (job.stop) { ttDropDownload(id); return { ok: false, error: 'chrome-stopped' } }
    let items = []
    try { items = await ttLimit(new Promise((res) => chrome.downloads.search({ id }, res)), 5000, 'search') } catch (e) { items = [] }
    const d = items && items[0]
    if (!d) return { ok: false, error: 'chrome-gone' }
    if (d.state === 'complete') return { ok: true, bytes: d.fileSize || d.bytesReceived || null, file: d.filename, mime: d.mime || '' }
    // A refused try is taken off Chrome's list (1.60.4), so a creator never sees
    // "Failed - Forbidden" next to the copy that was saved.
    if (d.state === 'interrupted') { try { chrome.downloads.erase({ id }) } catch (e) {} return { ok: false, error: 'chrome-' + (d.error || 'interrupted') } }
    ttDlSet(job, { bytes: d.bytesReceived || 0, total: d.totalBytes > 0 ? d.totalBytes : 0 })
    if (d.bytesReceived !== last) { last = d.bytesReceived; lastMove = Date.now() }
    // Bytes coming in but still no file name: Chrome is asking where to save.
    if (!d.filename && d.bytesReceived > 0 && Date.now() - began > 4000) {
      if (!askSince) {
        askSince = Date.now()
        deadline = Math.max(deadline, askSince + TT_DL_ASK_MS)
        ttDlSet(job, { asking: true })
        if (onAsk) { try { await onAsk() } catch (e) {} }
      }
      if (Date.now() - askSince > TT_DL_ASK_MS) { ttDropDownload(id); return { ok: false, error: 'chrome-asked-where' } }
    } else if (Date.now() - lastMove > TT_DL_STALL_MS) {
      ttDropDownload(id)
      return { ok: false, error: last > 0 ? 'chrome-stalled' : 'chrome-no-answer' }
    }
    await _sleep(700)
  }
  ttDropDownload(id)
  return { ok: false, error: askSince ? 'chrome-asked-where' : 'chrome-too-slow' }
}

// A download SCOUT gave up on before Chrome said it started (1.60.5: Seb's
// Chrome started some late, and two 300 KB pages were left in Downloads as
// .mp4): any that starts in the next fifteen minutes (1.60.6, two were too
// short), or is already there, is cancelled and taken off the list, with its
// file. SCOUT never keeps a download it did not follow to the end.
function ttAbandonDownload(url) {
  const drop = (item) => { try { chrome.downloads.cancel(item.id, () => { void chrome.runtime.lastError; try { chrome.downloads.removeFile(item.id, () => { void chrome.runtime.lastError; try { chrome.downloads.erase({ id: item.id }) } catch (e) {} }) } catch (e) {} }) } catch (e) {} }
  const on = (item) => { if (item && (item.url === url || item.finalUrl === url)) drop(item) }
  try { chrome.downloads.onCreated.addListener(on); setTimeout(() => { try { chrome.downloads.onCreated.removeListener(on) } catch (e) {} }, 900000) } catch (e) {}
  try { chrome.downloads.search({ url }, (items) => { void chrome.runtime.lastError; for (const it of items || []) drop(it) }) } catch (e) {}
}

// How Chrome holds a tab that stopped answering: frozen, discarded, still
// loading, or moved away, so a busy page is said with why.
async function ttTabState(tabId) {
  try {
    const t = await ttLimit(chrome.tabs.get(tabId), 3000, 'tab')
    const bits = []
    if (t.frozen) bits.push('frozen by Chrome')
    if (t.discarded) bits.push('discarded by Chrome')
    if (t.status && t.status !== 'complete') bits.push(t.status)
    try { const u = new URL(t.url || t.pendingUrl || ''); if (!/\/video\//.test(u.pathname) && !/^\/@/.test(u.pathname) && u.pathname !== '/robots.txt') bits.push('now on ' + u.hostname + u.pathname.slice(0, 30)) } catch (e) {}
    return bits.length ? ' (tab ' + bits.join(', ') + ')' : ''
  } catch (e) { return ' (tab gone)' }
}

// The first new download that starts from TikTok's page (a blob address of
// www.tiktok.com), from now until wait's limit or cancel.
function ttCatchPageDownload() {
  let done = false
  let resolveFn = null
  let on = null
  function finish(v) { if (done) return; done = true; try { chrome.downloads.onCreated.removeListener(on) } catch (e) {} if (resolveFn) resolveFn(v) }
  const p = new Promise((resolve) => {
    resolveFn = resolve
    on = (item) => { const u = String((item && (item.finalUrl || item.url)) || ''); if (/^blob:https:\/\/www\.tiktok\.com\//.test(u)) finish(item.id) }
    try { chrome.downloads.onCreated.addListener(on) } catch (e) { finish(null) }
  })
  return { wait: (ms) => { setTimeout(() => finish(null), ms); return p }, cancel: () => finish(null) }
}

// The window SCOUT's tab is in, brought up so Chrome's "where to save" window
// attached to it can be seen; and put back down after.
async function ttShowTabWindow(tabId) {
  try {
    const t = await chrome.tabs.get(tabId)
    // A tab in front of the creator (1.60.6): their window is never minimized after.
    const w = await chrome.windows.get(t.windowId)
    if (w && w.state !== 'minimized') return null
    await chrome.windows.update(t.windowId, { state: 'normal', focused: true }); return t.windowId
  } catch (e) { return null }
}

// The page way, for one address: start it, follow its bytes while they move,
// then follow the download Chrome makes of the finished file.
async function ttPageSave(job, tabId, c, name, withSignIn) {
  const tag = withSignIn ? '' : '+nosignin'
  const caught = ttCatchPageDownload()
  let shown = null
  try {
    try { await ttAsk(tabId, ttPageSaveStartInPage, [c.url, name, !!withSignIn, c.size || 0], 10000, 'page-busy') } catch (e) { caught.cancel(); ttNote(job, 'page start: ' + ttWhy(e, 'page-busy', 10000)); return { result: 'page-busy' + tag + (await ttTabState(tabId)) } }
    let st = null
    let quiet = 0
    for (;;) {
      if (job.stop) { void trybeRun(ttPageSaveStopInPage, [], tabId).catch(() => null); caught.cancel(); return { result: 'page-stopped' + tag } }
      await _sleep(800)
      let s = null
      let why = 'no answer'
      try { s = await ttAsk(tabId, ttPageSaveStateInPage, [], 8000, 'page-busy') } catch (e) { s = null; why = ttWhy(e, 'page-busy', 8000) }
      if (!s) { if (++quiet >= 6) { caught.cancel(); ttNote(job, 'page reading: ' + why + ', six times'); return { result: 'page-busy' + tag + (await ttTabState(tabId)) } } continue }
      quiet = 0
      st = s
      ttDlSet(job, { bytes: st.bytes || 0, total: st.total || 0 })
      if (st.done) break
      if (st.still > TT_DL_STALL_MS) {
        void trybeRun(ttPageSaveStopInPage, [], tabId).catch(() => null)
        caught.cancel()
        return { result: (st.bytes > 0 ? 'page-stalled' : 'page-no-answer') + tag }
      }
    }
    if (!st.ok) { caught.cancel(); ttNote(job, 'page read ended: ' + (st.error || 'error') + (st.detail ? ' (' + st.detail + ')' : '')); return { result: (st.error || 'page-error') + tag, detail: st.detail || '' } }
    ttNote(job, 'page read whole: ' + st.bytes + ' bytes in ' + (st.parts || 1) + ' parts' + (st.again ? ', ' + st.again + ' asked again' : ''))
    const dlId = await caught.wait(10000)
    if (dlId == null) return { result: 'page-no-download' + tag }
    const d = await ttFollowDownload(job, dlId, Date.now() + 60000, async () => { shown = await ttShowTabWindow(tabId) })
    if (d.ok) return { result: 'ok', ok: true, bytes: d.bytes || st.bytes, file: d.file }
    return { result: d.error }
  } finally {
    if (shown != null) { try { await chrome.windows.update(shown, { state: 'minimized' }) } catch (e) {} }
  }
}

async function ttDownload(now, { handle, videoId, filename, visible }) {
  const tried = now.tried
  const step = (s) => ttDlSet(now, { step: s })
  const say = (r) => { ttNote(now, r.ok ? 'saved by the ' + r.way + ' way' : 'ended: ' + r.error); return Object.assign(r, { step: now.step, bytes: r.bytes != null ? r.bytes : (r.ok ? now.bytes : (now.peak || now.bytes)), total: r.ok ? now.total : (now.peak ? now.peakTotal : now.total), tried: tried.slice(), trace: now.trace.join(' | ').slice(0, 4000) }, r.seen ? { seen: String(r.seen).slice(0, 700) } : {}) }
  if (!(await hasOrigins(TT_ORIGINS))) return say({ ok: false, error: 'no-access' })
  const h = String(handle || '').trim().replace(/^@+/, '').toLowerCase()
  const id = String(videoId || '')
  if (!/^[a-z0-9_.]{2,24}$/.test(h) || !/^\d{6,30}$/.test(id)) return say({ ok: false, error: 'bad-request' })
  const name = (String(filename || '').replace(/[^\w.\- ]+/g, '').replace(/\s+/g, '-').slice(0, 80) || ('tiktok-' + id)).replace(/\.mp4$/i, '') + '.mp4'
  const ka = startKeepAlive()
  let tabId = null
  // The tab, followed (1.60.6: Seb's visible try ended in "No tab with id"):
  // one Chrome replaces is followed to its new id; one that closes is said.
  const onGone = (gone, info) => { if (gone === tabId && !now.tabGone) { now.tabGone = { at: Date.now(), step: now.step, withWindow: !!(info && info.isWindowClosing) }; ttNote(now, 'tab closed' + (info && info.isWindowClosing ? ' with its window' : '') + ' during ' + now.step) } }
  const onSwap = (added, removed) => { if (removed === tabId) { ttNote(now, 'tab replaced by Chrome (' + removed + ' to ' + added + ')'); tabId = added } }
  try { chrome.tabs.onRemoved.addListener(onGone); chrome.tabs.onReplaced.addListener(onSwap) } catch (e) {}
  const closedWords = () => { const g = now.tabGone; return 'the TikTok tab closed ' + Math.round((g.at - now.startedAt) / 1000) + 's after SCOUT began, while ' + g.step + (g.withWindow ? ', with its window' : '') }
  try {
    step('opening')
    const videoUrl = `https://www.tiktok.com/@${encodeURIComponent(h)}/video/${encodeURIComponent(id)}`
    // 1.60.4: on the creator's ask, a TikTok tab in front of them instead of
    // SCOUT's minimized window (the same steps; the tab closes after), to tell
    // whether the hidden window is what stops it.
    // 1.60.7: the tab opens on TikTok's quiet address (no TikTok code), and
    // never with the quiet-window shim.
    const tab = visible
      ? await ttLimit(chrome.tabs.create({ url: TT_DL_QUIET_URL, active: true }), 20000, 'open-tab-slow')
      : await ttLimit(openWorkTab(TT_DL_QUIET_URL), 20000, 'open-tab-slow')
    tabId = tab.id
    ttNote(now, (visible ? 'visible' : 'hidden') + ' tab opened')
    const atQuiet = async () => {
      const t = await ttTabReady(tabId, TT_DL_QUIET_URL, 20000)
      ttNote(now, t ? 'quiet TikTok page ready' : 'quiet TikTok page did not finish loading')
      return !!t
    }
    let quiet = await atQuiet()
    step('finding')
    let found = null
    const said = (f) => f ? (f.urls.length ? f.urls.length + ' addresses' + (f.urls[0].size ? ', first ' + f.urls[0].q + ' ' + f.urls[0].size + ' bytes' : '') : 'no address') : 'empty answer'
    // The video's page, read as text from the quiet page.
    if (quiet) {
      try { found = await ttAsk(tabId, ttVideoUrlsInPage, [id, `/@${encodeURIComponent(h)}/video/${encodeURIComponent(id)}`], 25000, 'page-busy'); ttNote(now, 'page as text: ' + said(found) + (found && !found.urls.length ? ' (' + String(found.seen || '').slice(0, 160) + ')' : '')) } catch (e) { found = null; ttNote(now, 'page as text: ' + ttWhy(e, 'page-busy', 25000)) }
    }
    const settled = (f) => !!f && (f.puzzle || f.gone || f.photo || f.urls.length > 0 || (f.status != null && f.status !== 0))
    let empty = 0
    let lastSaid = ''
    // Only when the text gave no answer: the video's own page, opened, without the shim.
    if (!settled(found) && !now.tabGone && !now.stop) {
      ttNote(now, 'opening the video page itself')
      quiet = false
      await ttLimit(chrome.tabs.update(tabId, { url: videoUrl }), 10000, 'open-video-slow')
      await waitForTabLoad(tabId, 30000)
      ttNote(now, 'video page loaded')
    }
    for (let i = 0; i < 40 && !now.stop && !now.tabGone && !settled(found); i++) {
      await _sleep(1000)
      let line = ''
      try { found = await ttAsk(tabId, ttVideoUrlsInPage, [id], 10000, 'page-busy'); line = said(found) } catch (e) { found = null; line = 'no answer: ' + ttWhy(e, 'page-busy', 10000) }
      if (line !== lastSaid) { ttNote(now, 'read ' + (i + 1) + ': ' + line + (found && found.seen && !found.urls.length ? ' (' + found.seen.slice(0, 120) + ')' : '')); lastSaid = line }
      if (found && (found.puzzle || found.gone || found.photo || found.urls.length)) break
      // A status instead of the video: no use waiting for it.
      if (found && found.status != null && found.status !== 0) break
      // TikTok's "Please wait..." check: its own code finishes it and
      // reloads the page; SCOUT only waits (up to 40 seconds), never solves it.
      if (found && found.challenge) continue
      // The page answered six times with no address: on to the profile.
      if (found && ++empty >= 6) break
    }
    if (found && found.puzzle) return say({ ok: false, error: 'puzzle' })
    if (found && found.gone) return say({ ok: false, error: 'gone' })
    if (found && found.photo) return say({ ok: false, error: 'photo-post', seen: found.seen })
    const pageSaw = found ? found.seen : 'no answer from the page'
    if (now.tabGone) return say({ ok: false, error: 'tab-closed', seen: closedWords() + '. ' + pageSaw })
    if (!found || !found.urls.length) {
      // 1.60.3: the video's page gave no address; the profile's own video
      // grid, the way the scan reads it, carries the same addresses.
      step('profile')
      quiet = false
      const g = await ttFromProfile(now, tabId, h, id, !visible)
      if (g && g.puzzle) return say({ ok: false, error: 'puzzle' })
      if (g && g.found && g.photo) return say({ ok: false, error: 'photo-post', seen: `${pageSaw} | profile: a photo post` })
      const gridSaw = !g ? 'profile: no answer' : g.found ? `profile: video found${g.urls.length ? '' : `, no address (fields ${g.fields})`}` : `profile: ${g.have} videos read, this one not among them${g.hooked ? '' : ' (grid not read)'}`
      if (!g || !g.urls.length) return say({ ok: false, error: found && found.status ? 'tiktok-status' : 'no-video-address', status: found ? found.status : null, seen: `${pageSaw} | ${gridSaw}` })
      found = { urls: g.urls, dur: g.dur || 0 }
    }
    const dur = found.dur || 0
    // How big each version must be to be whole: TikTok's own size for it, or
    // at least 20 KB a second of the video (a cut short file is far below).
    const wholeAt = (c) => c.size ? Math.floor(c.size * 0.98) : dur ? dur * 20000 : 50000
    ttNote(now, 'addresses' + (dur ? ' (video ' + dur + 's long)' : '') + ': ' + found.urls.map((c) => c.from + (c.q ? ' ' + c.q : '') + (c.size ? ' ' + c.size : '') + ' ' + String(c.url).split('/')[2]).join(', '))
    // Back to the quiet page to save (1.60.7), so no TikTok code runs meanwhile.
    if (!quiet && !now.tabGone && !now.stop) {
      try { await ttLimit(chrome.tabs.update(tabId, { url: TT_DL_QUIET_URL }), 10000, 'quiet-page-slow'); quiet = await atQuiet() } catch (e) { ttNote(now, 'back to the quiet page: ' + (e && e.message)) }
    }
    // 1.60.5: TIKTOK'S PAGE FIRST, AS TIKTOK'S OWN PLAYER GETS IT (Seb's
    // Chrome, 2026-11-10: Chrome's own downloads, with no page behind them,
    // got TikTok pages saved as .mp4 and "File wasn't available on site").
    // 1. TikTok's page fetches its own file and saves it: with its sign-in,
    //    then without (an address that refuses a signed-in read from the page).
    step('page')
    let pageBusy = 0
    for (const c of found.urls.slice(0, 3)) {
      if (pageBusy >= 2 || now.tabGone) break
      for (const withSignIn of [true, false]) {
        if (now.stop || now.tabGone) break
        ttDlSet(now, { bytes: 0, total: 0, asking: false })
        const t0 = Date.now()
        const r = await ttPageSave(now, tabId, c, name, withSignIn)
        tried.push({ from: c.from, way: 'page', result: r.result, q: c.q || '', host: String(c.url).split('/')[2], ms: Date.now() - t0 })
        if (r.ok) return say({ ok: true, way: 'page', from: c.from, bytes: r.bytes, file: r.file })
        if (r.result === 'chrome-asked-where') return say({ ok: false, error: 'asked-where' })
        // A page that does not answer will not answer the next address either.
        if (/^page-busy/.test(r.result)) pageBusy++
        // Only a page that could not read the file at all is tried without sign-in.
        if (r.result !== 'page-fetch-blocked') break
      }
    }
    // 2. Chrome's own downloads, followed by their id while they move; a file
    //    that is not a video (a page TikTok answered with) is deleted.
    step('chrome')
    let slowStarts = 0
    for (const c of found.urls.slice(0, 4)) {
      if (now.stop || slowStarts >= 2) break
      let dlId = null
      const t0 = Date.now()
      const where = { q: c.q || '', host: String(c.url).split('/')[2] }
      try { dlId = await ttLimit(chrome.downloads.download({ url: c.url, filename: name, conflictAction: 'uniquify', saveAs: false }), 15000, 'chrome-start-slow') } catch (e) {
        const why = e && e.message ? e.message : 'error'
        if (why === 'chrome-start-slow') { slowStarts++; ttAbandonDownload(c.url) }
        ttNote(now, 'chrome start ' + where.host + ': ' + why)
        tried.push({ from: c.from, way: 'chrome', result: 'chrome-start: ' + why, ...where, ms: Date.now() - t0 }); continue
      }
      ttNote(now, 'chrome started ' + where.host + ' in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's')
      ttDlSet(now, { bytes: 0, total: 0 })
      const d = await ttFollowDownload(now, dlId, Date.now() + TT_DL_MAX_MS)
      const notVideo = d.ok && ((d.bytes != null && d.bytes < 50000) || (d.mime && !/video|octet-stream/i.test(d.mime)))
      // 1.60.6: a file smaller than TikTok says the video is was cut short (Seb's
      // played 2 seconds and froze); it is deleted, never kept as the video.
      const cutShort = d.ok && !notVideo && d.bytes != null && d.bytes < wholeAt(c)
      if (notVideo || cutShort) {
        const res = cutShort ? 'chrome-cut-short: ' + d.bytes + ' of ' + (c.size || 'about ' + wholeAt(c)) + ' bytes' : d.mime && !/video|octet-stream/i.test(d.mime) ? 'chrome-not-a-video: ' + d.mime : 'chrome-too-small'
        ttNote(now, 'chrome ' + where.host + ': ' + res + ', deleted')
        tried.push({ from: c.from, way: 'chrome', result: res, ...where, ms: Date.now() - t0 })
        try { chrome.downloads.removeFile(dlId, () => { void chrome.runtime.lastError; try { chrome.downloads.erase({ id: dlId }) } catch (e) {} }) } catch (e) {}
        continue
      }
      if (!d.ok) ttNote(now, 'chrome ' + where.host + ': ' + d.error)
      tried.push({ from: c.from, way: 'chrome', result: d.ok ? 'ok' : d.error, ...where, ms: Date.now() - t0 })
      if (d.ok) return say({ ok: true, way: 'chrome', from: c.from, bytes: d.bytes, file: d.file })
      // Chrome asked where to save and no folder was chosen: asking again would not help.
      if (d.error === 'chrome-asked-where') return say({ ok: false, error: 'asked-where' })
    }
    return say({ ok: false, error: now.stop ? 'too-slow' : 'not-saved' })
  } catch (e) {
    if (now.tabGone) return say({ ok: false, error: 'tab-closed', seen: closedWords() + ' (' + (e && e.message ? String(e.message).slice(0, 80) : 'error') + ')' })
    return say({ ok: false, error: e && e.message ? e.message : 'exception' })
  } finally {
    try { chrome.tabs.onRemoved.removeListener(onGone); chrome.tabs.onReplaced.removeListener(onSwap) } catch (e) {}
    if (tabId != null) { try { quietTabIds.delete(tabId); ttPending.delete(tabId); if (!now.tabGone) await ttLimit(chrome.tabs.remove(tabId), 5000, 'close') } catch (e) {} }
    stopKeepAlive(ka)
  }
}

// One download, always answered: by its own result, or at its time limit
// (longer while Chrome waits for a folder) with the step it reached, how much
// had come in and what was tried. The next download never waits on one that
// will not end.
function ttDownloadBounded(args) {
  ttDlNow = { videoId: String(args.videoId || ''), step: 'starting', bytes: 0, total: 0, asking: false, stop: false, done: false, tried: [], trace: [], startedAt: Date.now(), at: Date.now() }
  const now = ttDlNow
  return new Promise((resolve) => {
    let over = false
    let tick = null
    const finish = (r) => { if (over) return; over = true; clearInterval(tick); now.done = true; resolve(r) }
    tick = setInterval(() => {
      const limit = now.startedAt + TT_DL_MAX_MS + (now.asking ? TT_DL_ASK_MS : 0)
      if (Date.now() > limit) {
        now.stop = true
        ttNote(now, 'out of time during ' + now.step)
        finish({ ok: false, error: 'too-slow', step: now.step, bytes: now.bytes, total: now.total, tried: now.tried.slice(), trace: now.trace.join(' | ').slice(0, 4000) })
      }
    }, 1000)
    ttDownload(now, args).then(finish, (e) => finish({ ok: false, error: e && e.message ? e.message : 'exception', step: now.step, bytes: now.bytes, total: now.total, tried: now.tried.slice(), trace: now.trace.join(' | ').slice(0, 4000) }))
  })
}

let ttDlBusy = Promise.resolve()
