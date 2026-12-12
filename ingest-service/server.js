// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Shorts Studio video-ingestion service — the "no upload" downloader.
//
// The main app (Vercel) can't pull a video from YouTube (blocked IPs, no yt-dlp,
// no long-running process). This tiny always-on service does: given a video id,
// it downloads the MP4 with yt-dlp and uploads it to our Supabase Storage, then
// returns the public URL. The app stores that on youtube_videos.source_video_url
// and the rest of Shorts Studio (Whisper transcript + Cloudinary render) just
// works — exactly the vidIQ "select a video → Get clips" flow.
//
// Storage is done over Supabase's HTTP API directly (not @supabase/supabase-js):
// the SDK eagerly initialises a realtime WebSocket at createClient() and crashes
// on Node without a global WebSocket — and we only need a file upload anyway.
//
// Deploy this anywhere with a normal IP (Railway / Fly / Render). See README.md.
//
// Contract:
//   POST /ingest   header x-ingest-secret: <INGEST_SECRET>
//     req  { videoId: "<11-char id>", userId?: "<uuid>" }
//     res  { url: "https://…public…/…​.mp4", durationSeconds: number|null }
//   GET  /health -> { ok: true }

// v2: relaxed format selector (any-codec ≤1080p → mp4) + cookies. Bump this
// comment to force a Railway redeploy of the latest ingest-service code.
const express = require('express')
const { execFile, spawn } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { buildAss, assTime, assEscape, keepSegments, trimFilters } = require('./render-filters')
const { parseSilences, parseMeanDb, silenceNoiseDb } = require('./edit-filters')
const zlib = require('zlib')
const { pipeline } = require('stream/promises')
const { Readable, Transform } = require('stream')
const dns = require('dns').promises
const net = require('net')

const PORT = process.env.PORT || 8080
const SECRET = process.env.INGEST_SECRET || ''
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '')
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
const BUCKET = process.env.SUPABASE_BUCKET || 'instagram-videos'
// Cost guard: refuse videos longer than this (seconds). Default 2h (vidIQ's cap).
const MAX_SECONDS = Number(process.env.MAX_SECONDS || 7200)

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}
// INGEST_SECRET is REQUIRED. Without it the endpoint guards (which read as
// `if (!SECRET || header !== SECRET)`) would otherwise have to fail open — a
// world-open downloader that writes to service-role Storage. Hard-fail at boot
// so a misconfigured deploy never silently becomes unauthenticated.
if (!SECRET) {
  console.error('Missing INGEST_SECRET — refusing to start (would be unauthenticated)')
  process.exit(1)
}

// YouTube bot-walls datacenter IPs ("Sign in to confirm you're not a bot").
// Passing cookies from a logged-in session makes yt-dlp fetch as that user.
// Supply them base64-encoded (a Netscape cookies.txt) via YOUTUBE_COOKIES_B64
// — base64 avoids newline mangling in the Railway/Vercel env UI. Optional:
// without it the service still works for videos that don't need auth.
//
// Railway/Vercel cap a single env var at 32768 chars. A full browser cookie
// export blows past that, so we take the value three ways and use whichever is
// set (all optional, tried in this order):
//   1. YOUTUBE_COOKIES_URL   — download the cookies.txt from a URL at boot (no
//                              size limit; the cleanest option for big files).
//   2. YOUTUBE_COOKIES_B64   — base64 of the cookies.txt, optionally gzipped
//      (+ _2, _3, …)           first (auto-detected). Split across numbered vars
//                              to stay under the 32768 cap; they're concatenated
//                              in order before decoding.
// Best practice regardless: export ONLY youtube.com + google.com cookies, not
// your whole browser jar. yt-dlp doesn't use the rest, and the trimmed file
// fits in a single var.
const COOKIES_FILE = path.join(os.tmpdir(), 'yt-cookies.txt')

// Remove a temp file AND any yt-dlp sibling fragments/partials that share its
// name stem — e.g. for "<stem>.mp4": "<stem>.f140.m4a", "<stem>.f248.webm",
// "<stem>.part", "<stem>.mp4.part", and --download-sections intermediates.
// yt-dlp only deletes these after a SUCCESSFUL merge; on a SIGKILL timeout (the
// EXPECTED failure here — bot-wall / slow residential proxy) or a mid-download
// error they orphan in os.tmpdir() and, on the small Railway disk, accumulate
// until every ingest/render fails on write. Deleting by name stem catches them
// all. Best-effort; never throws.
function cleanupTmp(...paths) {
  for (const p of paths) {
    if (!p) continue
    try {
      const dir = path.dirname(p)
      const name = path.basename(p)
      const stem = name.replace(/\.[^.]+$/, '') // drop final extension → name stem
      for (const f of fs.readdirSync(dir)) {
        if (f === name || f.startsWith(stem + '.')) {
          try { fs.unlinkSync(path.join(dir, f)) } catch { /* ignore */ }
        }
      }
    } catch { /* ignore */ }
  }
}

let cookiesReady = false
// When the cookies file was last written (boot load or a live SCOUT push), so
// /health can show freshness and the app can auto-refresh before they go stale.
let cookiesUpdatedAt = null
// WHY the cookies are not loaded, which `cookies: false` alone cannot say.
//
// It reads the same whether no variable is set, the variable is misnamed, the
// base64 is malformed, or a URL fetch failed, and those have different fixes.
// The first real attempt to set them ended with false on /health and no way to
// tell which of the four had happened, from a machine nobody can open a shell
// on. These fields are what turn that into an answer.
let cookieDiag = { source: null, vars: 0, lines: 0, error: null }

// Decode a base64 (optionally gzip-compressed) blob to utf8 text. gzip is
// auto-detected from its magic bytes (0x1f 0x8b), so a plain OR gzipped base64
// both work with no flag.
function decodeCookieBlob(b64) {
  const buf = Buffer.from(b64, 'base64')
  if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    return zlib.gunzipSync(buf).toString('utf8')
  }
  return buf.toString('utf8')
}

// Concatenate YOUTUBE_COOKIES_B64 + YOUTUBE_COOKIES_B64_2 + _3 … (in numeric
// order) so a big cookies file can be split across the 32768-char env cap.
function joinedCookieB64() {
  const parts = []
  if (process.env.YOUTUBE_COOKIES_B64) parts.push(process.env.YOUTUBE_COOKIES_B64.trim())
  for (let i = 2; process.env[`YOUTUBE_COOKIES_B64_${i}`]; i++) {
    parts.push(process.env[`YOUTUBE_COOKIES_B64_${i}`].trim())
  }
  // Counted for /health. The loop stops at the first GAP, so naming the second
  // variable _3 by mistake silently drops it and everything after it, and the
  // joined base64 then fails to decode with nothing saying why.
  cookieDiag.vars = parts.length
  return parts.join('')
}

async function loadCookies() {
  const url = (process.env.YOUTUBE_COOKIES_URL || '').trim()
  if (url) {
    try {
      const res = await fetch(url)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const buf = Buffer.from(await res.arrayBuffer())
      const text = (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b)
        ? zlib.gunzipSync(buf).toString('utf8') : buf.toString('utf8')
      fs.writeFileSync(COOKIES_FILE, text)
      cookiesReady = true
      cookiesUpdatedAt = Date.now()
      console.log(`yt-dlp cookies loaded from URL (${text.split('\n').filter(Boolean).length} lines)`)
      return
    } catch (e) {
      console.error('YOUTUBE_COOKIES_URL fetch failed:', e && e.message)
      cookieDiag.error = `URL fetch failed: ${(e && e.message) || 'unknown'}`
    }
  }
  const b64 = joinedCookieB64()
  if (b64) {
    try {
      const text = decodeCookieBlob(b64)
      // A DECODE THAT SUCCEEDS INTO RUBBISH IS STILL A FAILURE. Base64 of
      // anything decodes to something; only a Netscape jar is usable. Writing
      // the rubbish would set cookiesReady true and hand yt-dlp a file it
      // ignores, which looks exactly like having cookies and behaves exactly
      // like not having them.
      const lines = text.split('\n').filter(Boolean).length
      if (!text.includes('\t') || !/youtube\.com/i.test(text)) {
        throw new Error(`decoded ${text.length} chars but it is not a Netscape cookies.txt (no tabs or no youtube.com rows)`)
      }
      fs.writeFileSync(COOKIES_FILE, text)
      cookiesReady = true
      cookiesUpdatedAt = Date.now()
      cookieDiag = { source: 'b64', vars: cookieDiag.vars, lines, error: null }
      console.log(`yt-dlp cookies loaded (${lines} lines from ${cookieDiag.vars} var(s))`)
      return
    } catch (e) {
      console.error('YOUTUBE_COOKIES_B64 invalid:', e && e.message)
      cookieDiag.error = `B64 from ${cookieDiag.vars} var(s), ${b64.length} chars: ${(e && e.message) || 'unknown'}`
    }
  } else if (!cookieDiag.error) {
    cookieDiag.error = 'no YOUTUBE_COOKIES_URL and no YOUTUBE_COOKIES_B64 set'
  }
  if (!cookiesReady) console.log('no yt-dlp cookies set — auth-gated videos may hit the bot wall')
}
// Optional extra yt-dlp args (space-separated) for advanced tweaks.
const EXTRA_ARGS = (process.env.YT_DLP_EXTRA || '').trim().split(/\s+/).filter(Boolean)
// Residential/mobile proxy — the reliable fix for YouTube's "confirm you're not
// a bot" wall on datacenter IPs. Set YT_DLP_PROXY to e.g.
// http://user:pass@host:port and every yt-dlp call routes through it.
const PROXY = (process.env.YT_DLP_PROXY || '').trim()
// YouTube player clients to try, in order. Alternate clients (web_safari, mweb)
// slip past the bot check more often than the default web client alone.
const PLAYER_CLIENTS = (process.env.YT_DLP_PLAYER_CLIENTS || 'default,web_safari,mweb,tv,ios').trim()
// PO-token provider (bgutil). YouTube now demands a "proof of origin" token even
// from residential IPs / logged-out access, which is why cookie-free downloads
// still hit the "confirm you're not a bot" wall. The bgutil yt-dlp plugin (baked
// into the image at /opt/ytdlp-plugins) fetches one from a companion provider
// service — no login, no cookies. Point YT_DLP_POT_BASE_URL at that service, e.g.
// http://bgutil-provider.railway.internal:4416. Empty = feature off.
const POT_BASE_URL = (process.env.YT_DLP_POT_BASE_URL || '').trim()

// yt-dlp update channel. YouTube's bot-wall / player fixes land in the NIGHTLY
// channel days after a block, while STABLE only cuts a release ~monthly — so a
// downloader fighting YouTube should track nightly. Override with YT_DLP_CHANNEL
// (e.g. 'stable') if a nightly ever regresses.
const YT_DLP_CHANNEL = (process.env.YT_DLP_CHANNEL || 'nightly').trim()

// yt-dlp self-update on boot. yt-dlp is pip-installed (so the bgutil plugin
// auto-loads), so we refresh it with pip rather than the standalone `--update-to`.
// `--pre` pulls the latest NIGHTLY pre-release (YouTube fixes land there first);
// YT_DLP_CHANNEL=stable drops `--pre` for the stable line. Best-effort: a failed
// update never blocks startup, and the live version is surfaced on /health.
let ytDlpVersion = 'unknown'
function readYtDlpVersion() {
  return new Promise((resolve) => {
    execFile('yt-dlp', ['--version'], (err, stdout) => resolve(err ? 'unknown' : (stdout || '').trim()))
  })
}
async function selfUpdateYtDlp() {
  const preFlag = YT_DLP_CHANNEL === 'stable' ? [] : ['--pre']
  await new Promise((resolve) => {
    execFile('pip3', ['install', '--no-cache-dir', '--break-system-packages', ...preFlag, '-U', 'yt-dlp[default]'], { timeout: 120_000 }, (err, stdout, stderr) => {
      if (err) console.warn('yt-dlp pip update failed (keeping installed version):', (stderr || err.message || '').slice(0, 200))
      else console.log('yt-dlp pip update:', ((stdout || '').trim().split('\n').pop() || '').slice(0, 140))
      resolve()
    })
  })
  ytDlpVersion = await readYtDlpVersion()
  console.log(`yt-dlp version: ${ytDlpVersion} (channel ${YT_DLP_CHANNEL})`)
}

const app = express()
app.use(express.json({ limit: '6mb' })) // cookies.txt pushes can be a few hundred KB

// A PROXY THAT IS SET IS NOT A PROXY THAT WORKS (2026-10-09). /health said
// "proxy: true" while the proxy refused every request with "402 Payment
// Required" (the plan had run out), so the status looked healthy and every
// fetch failed. One tiny request through the proxy, cached for five minutes,
// says whether it actually carries traffic and, if not, the proxy's own answer.
let proxyProbe = { at: 0, ok: null, status: null, error: null }
function probeProxy() {
  if (!PROXY) return Promise.resolve({ ok: null, status: null, error: null })
  if (Date.now() - proxyProbe.at < 5 * 60_000) return Promise.resolve(proxyProbe)
  return new Promise((resolve) => {
    execFile('curl', ['-sS', '-x', PROXY, '-o', '/dev/null', '-w', '%{http_code}', '--max-time', '12', 'https://www.youtube.com/generate_204'],
      { timeout: 15_000 }, (err, stdout, stderr) => {
        const code = Number(String(stdout || '').trim()) || null
        const ok = !err && code !== null && code < 400
        // Never echo the proxy URL: it carries the account's password.
        const why = ok ? null : String(stderr || (err && err.message) || `HTTP ${code}`).replace(PROXY, '[proxy]').trim().slice(0, 200)
        proxyProbe = { at: Date.now(), ok, status: code, error: why }
        resolve(proxyProbe)
      })
  })
}

app.get('/health', async (_req, res) => {
  const p = await probeProxy()
  if (typeof refreshKitHealth === 'function') refreshKitHealth()
  res.json({ ok: true, lastProxyFallback, cookies: cookiesReady, cookiesUpdatedAt, cookieVars: cookieDiag.vars, cookieLines: cookieDiag.lines, cookieError: cookieDiag.error, proxy: !!PROXY, proxyOk: p.ok, proxyError: p.error, ytDlp: ytDlpVersion, ytDlpChannel: YT_DLP_CHANNEL, potProvider: !!POT_BASE_URL, build: BUILD, edit: true, bootAt: BOOT_AT, kit: typeof kitHealth === 'object' ? kitHealth : null })
})

// Hot-swap the yt-dlp cookies at runtime — SCOUT reads the operator's fresh
// youtube.com/google.com cookies in-browser and pushes them here (via the MVP
// app, which holds the secret), so they never go stale without a redeploy or a
// manual export. Secret-guarded like every other route.
app.post('/cookies', (req, res) => {
  if (!SECRET || req.get('x-ingest-secret') !== SECRET) return res.status(401).json({ error: 'unauthorized' })
  try {
    const b = req.body || {}
    let text = ''
    if (typeof b.cookiesB64 === 'string' && b.cookiesB64) text = decodeCookieBlob(b.cookiesB64)
    else if (typeof b.cookies === 'string' && b.cookies) text = b.cookies
    text = String(text || '').trim()
    // Must look like a real cookies.txt with YouTube/Google auth lines.
    if (!text || !/(^|\.)((youtube|google)\.com)\b/im.test(text)) {
      return res.status(400).json({ error: 'no valid youtube/google cookies in payload' })
    }
    // yt-dlp wants the Netscape header; add it if SCOUT didn't.
    if (!/^# (Netscape|HTTP Cookie File)/i.test(text)) text = '# Netscape HTTP Cookie File\n' + text
    fs.writeFileSync(COOKIES_FILE, text + '\n')
    cookiesReady = true
    cookiesUpdatedAt = Date.now()
    const lines = text.split('\n').filter((l) => l && !l.startsWith('#')).length
    console.log(`yt-dlp cookies hot-updated via push (${lines} cookie lines)`)
    res.json({ ok: true, lines, cookiesUpdatedAt })
  } catch (e) {
    res.status(500).json({ error: (e && e.message) || 'cookie update failed' })
  }
})

// THE PROXY FAILING IS NOT THE VIDEO FAILING (2026-10-19: Alejandro's fetch
// failed with "cannot reach its proxy"). When the proxy refuses or cannot be
// reached, the call is tried once more without it: cookies and the PO token
// still get past YouTube some of the time, which beats failing every time.
// If that fails too, both reasons are returned, the proxy's first.
const PROXY_FAILED = /unable to connect to proxy|ProxyError|407 Proxy Authentication|Tunnel connection failed|402 Payment Required/i
let lastProxyFallback = null
async function ytDlp(args) {
  try {
    return await ytDlpOnce(args, !!PROXY)
  } catch (e) {
    const why = (e && e.message) || ''
    if (!PROXY || !PROXY_FAILED.test(why)) throw e
    console.warn('[yt-dlp] the proxy failed, trying once without it:', why.replace(PROXY, '[proxy]').slice(0, 200))
    lastProxyFallback = { at: new Date().toISOString(), proxyError: why.replace(PROXY, '[proxy]').slice(0, 200), ok: null }
    try {
      const out = await ytDlpOnce(args, false)
      lastProxyFallback.ok = true
      return out
    } catch (e2) {
      lastProxyFallback.ok = false
      throw new Error(`${why.replace(PROXY, '[proxy]').slice(0, 240)} | without the proxy: ${((e2 && e2.message) || '').slice(0, 240)}`)
    }
  }
}

function ytDlpOnce(args, useProxy) {
  // Every yt-dlp call gets: proxy (if set) + cookies (if set) + alternate
  // player clients + retries, to beat YouTube's bot check as best we can.
  const full = [
    ...(useProxy ? ['--proxy', PROXY] : []),
    ...(cookiesReady ? ['--cookies', COOKIES_FILE] : []),
    '--extractor-args', `youtube:player_client=${PLAYER_CLIENTS}`,
    // Tell the bgutil plugin where the PO-token provider lives (only when set).
    ...(POT_BASE_URL ? ['--extractor-args', `youtubepot-bgutilhttp:base_url=${POT_BASE_URL}`] : []),
    '--extractor-retries', '3',
    // VERBOSE flag (toggle with YT_DLP_VERBOSE=0). Surfaces "Loaded N plugins" +
    // the PO-token provider's own log lines in stderr so we can see whether the
    // bgutil plugin actually loaded and reached the provider.
    ...(process.env.YT_DLP_VERBOSE === '0' ? [] : ['--verbose']),
    ...EXTRA_ARGS,
    ...args,
  ]
  return new Promise((resolve, reject) => {
    execFile('yt-dlp', full, { maxBuffer: 1024 * 1024 * 64, timeout: 240_000, killSignal: 'SIGKILL' }, (err, stdout, stderr) => {
      if (err) {
        const fullErr = (stderr || err.message || '')
        // Log the FULL verbose stderr to the container console for diagnosis.
        console.error('[yt-dlp] failed, full stderr:\n' + fullErr)
        // Surface the REAL reason to the caller/UI, not the verbose [debug]
        // preamble: prefer the last ERROR: line, else the last non-debug line.
        const realErr = (fullErr.match(/^ERROR:.*$/gm) || []).pop()
          || fullErr.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('[debug]') && !l.startsWith('WARNING:')).pop()
          || fullErr.slice(-500)
        reject(new Error(realErr.slice(0, 500)))
      } else resolve(stdout)
    })
  })
}

// SSRF guard: only allow http(s) URLs whose resolved IPs are all PUBLIC. Blocks
// loopback/private/link-local (incl. cloud metadata 169.254.169.254 and the
// *.railway.internal network) so a caller can't make this service fetch internal
// targets. Resolves the hostname (defeats DNS names that point at private IPs).
function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number)
    return (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) // CGNAT
    )
  }
  const v = ip.toLowerCase()
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('::ffff:')
}
async function assertPublicHttpUrl(raw) {
  let u
  try { u = new URL(raw) } catch { throw new Error('bad url') }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('bad url scheme')
  const addrs = await dns.lookup(u.hostname, { all: true })
  if (!addrs.length) throw new Error('unresolvable host')
  for (const { address } of addrs) {
    if (isPrivateIp(address)) throw new Error('blocked private address')
  }
}

// Download a URL to a local file. ffmpeg seeking a LOCAL file is instant and
// reliable; seeking a remote URL over HTTP is fragile (moov-atom location, range
// support) and was failing silently. So we fetch first, then trim locally.
async function downloadToFile(url, dest) {
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000) })
  if (!res.ok || !res.body) throw new Error(`source fetch ${res.status}`)
  // STREAM to disk (constant memory) — buffering a 100MB+ file in a Node Buffer
  // spikes memory and OOM-kills ffmpeg on a small container.
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(dest))
  return fs.statSync(dest).size
}

// Cut [startSec, startSec+dur] out of a LOCAL video into a small mp4. Fast
// input-seek + re-encode = frame-accurate and tiny, so Cloudinary never has to
// ingest the whole source (its 100MB cap is why full-video render failed).
function ffmpegClip(input, startSec, dur, outPath) {
  return new Promise((resolve, reject) => {
    execFile('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-threads', '1',
      '-ss', String(startSec), '-i', input, '-t', String(dur),
      // Cap at 1080p so the segment keeps native detail for the 9:16 reframe
      // Cloudinary does downstream. Don't upscale a smaller source (min with iw).
      '-vf', "scale='min(1920,iw)':-2",
      '-c:v', 'libx264', '-preset', 'faster', '-crf', '20',
      '-c:a', 'aac', '-movflags', '+faststart', '-y', outPath,
    ], { maxBuffer: 1024 * 1024 * 64, timeout: 240_000, killSignal: 'SIGKILL' }, (err, _so, se) => {
      if (err) {
        // Empty stderr + a signal = the process was killed (usually OOM).
        const detail = (se && se.trim()) || `${err.message || 'failed'}${err.signal ? ` [signal ${err.signal}]` : ''}`
        reject(new Error('ffmpeg: ' + detail.slice(0, 400)))
      } else resolve()
    })
  })
}

function ffprobeDuration(file) {
  return new Promise((resolve) => {
    execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file], { timeout: 30_000, killSignal: 'SIGKILL' }, (err, stdout) => {
      if (err) return resolve(null)
      const d = parseFloat(String(stdout).trim())
      // An unknown length (an iPhone take) is measured from the packets (join-takes trueDuration).
      require('./join-takes').trueDuration(Number.isFinite(d) ? d : 0, file).then((t) => resolve(t > 0 ? Math.round(t) : null), () => resolve(Number.isFinite(d) ? Math.round(d) : null))
    })
  })
}

// Upload a LOCAL file to Supabase Storage over the REST API (service role
// bypasses RLS). Streams straight from disk — reading the whole MP4 into a Node
// Buffer (fs.readFileSync) is what OOM-killed the container on long videos.
async function uploadToSupabase(key, filePath, contentType = 'video/mp4') {
  const size = fs.statSync(filePath).size
  const endpoint = `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${key.split('/').map(encodeURIComponent).join('/')}`
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${SERVICE_KEY}`,
      apikey: SERVICE_KEY,
      'Content-Type': contentType,
      'Content-Length': String(size),
      'x-upsert': 'true',
    },
    // Stream the file body (constant memory). duplex:'half' is required by fetch
    // for a streaming request body.
    body: Readable.toWeb(fs.createReadStream(filePath)),
    duplex: 'half',
  })
  if (!res.ok) {
    const t = await res.text().catch(() => '')
    throw new Error(`storage upload ${res.status}: ${t.slice(0, 200)}`)
  }
}

function publicUrl(key) {
  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${key.split('/').map(encodeURIComponent).join('/')}`
}

app.post('/ingest', async (req, res) => {
  if (!SECRET || req.get('x-ingest-secret') !== SECRET) {
    return res.status(401).json({ error: 'unauthorized' })
  }
  const videoId = String(req.body?.videoId || '').trim()
  const userId = String(req.body?.userId || '').trim()
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
    return res.status(400).json({ error: 'bad videoId' })
  }
  const url = `https://www.youtube.com/watch?v=${videoId}`
  const tmp = path.join(os.tmpdir(), `${videoId}-${Date.now()}.mp4`)

  try {
    // Duration pre-check (cheap) to bound cost / reject over-long videos.
    try {
      const durOut = await ytDlp(['--no-warnings', '--print', '%(duration)s', url])
      const dur = parseInt(String(durOut).trim(), 10)
      if (Number.isFinite(dur) && dur > MAX_SECONDS) {
        return res.status(413).json({ error: `Video is ${Math.round(dur / 60)}m — over the ${Math.round(MAX_SECONDS / 60)}m limit.` })
      }
    } catch { /* non-fatal — proceed to download */ }

    // Best video ≤1080p + best audio, ANY codec (VP9/webm included), merged to
    // mp4 by ffmpeg. This cached file is the MASTER every Short/reel is reframed
    // from, so its resolution is the ceiling on final quality. At 720p the 9:16
    // crop then rendered out at 1080 was an upscale, which read as soft once
    // Instagram re-encoded it. 1080p costs more residential-proxy bandwidth, but
    // one download is reused across every clip cut from the video, so the cost is
    // amortised. No ext filter — that's what caused "Requested format is not
    // available" on videos YouTube only serves in webm.
    // ── A DUBBED AUDIO TRACK, WHEN THE CALLER ASKED FOR ONE ──────────────────
    //
    // YouTube can carry several audio tracks on one video: a creator's own
    // multi-audio uploads, and its auto-dubbing. When it does, the dub is
    // already translated, already timed to the picture, and already paid for.
    // Pulling it is free, where synthesizing our own costs a TTS call and, on
    // the cloned-voice lane, one of the creator's dub credits.
    //
    // `ba` above carries NO language filter, so yt-dlp hands back the original
    // track and always has. Asking for a language is a different selector.
    //
    // THE FALLBACK IS REPORTED, NOT SILENT. If the requested track does not
    // exist, this downloads the original and says so. A French market page
    // publishing a video that is silently still in English is the exact shape
    // of bug that reads as success: the file is there, it plays, and nothing
    // says the dub never happened.
    const wantLang = String(req.body?.audioLanguage || '').trim().toLowerCase()
    let audioLanguage = null
    let audioLanguageNote = null

    if (wantLang) {
      // language^= is a prefix match, so 'fr' catches fr, fr-FR and fr-CA. No
      // bare `ba` alternative in this selector: a fallback inside it would
      // succeed with the original audio and we would never know.
      const esc = wantLang.replace(/[^a-z-]/g, '')
      try {
        await ytDlp([
          '-f', `bv*[height<=1080]+ba[language^=${esc}]/bv*+ba[language^=${esc}]`,
          '--merge-output-format', 'mp4',
          '-o', tmp,
          '--no-playlist', '--no-warnings',
          url,
        ])
        if (fs.existsSync(tmp)) audioLanguage = wantLang
      } catch (e) {
        // Almost always "Requested format is not available", which means this
        // video has no track in that language. Not an error worth failing on:
        // the caller can still dub it the paid way.
        audioLanguageNote = `no ${wantLang} audio track on this video`
        cleanupTmp(tmp)
      }
      if (!audioLanguage && !audioLanguageNote) {
        audioLanguageNote = `no ${wantLang} audio track on this video`
      }
    }

    if (!fs.existsSync(tmp)) {
      await ytDlp([
        '-f', 'bv*[height<=1080]+ba/b[height<=1080]/bv*+ba/b',
        '--merge-output-format', 'mp4',
        '-o', tmp,
        '--no-playlist', '--no-warnings',
        url,
      ])
    }
    if (!fs.existsSync(tmp)) throw new Error('download produced no file')

    // Path shape matches the bucket's RLS convention (first folder = user id)
    // when we know the user; the service role bypasses RLS either way.
    const key = `${userId || 'ingest'}/ingest-${videoId}-${Date.now()}.mp4`
    await uploadToSupabase(key, tmp)

    const durationSeconds = await ffprobeDuration(tmp)
    // audioLanguage is the language actually obtained, never the one requested.
    // Null with a note means the caller asked and did not get it, which is what
    // lets the dub lane fall back to synthesis instead of shipping the original
    // audio to a market that does not speak it.
    return res.json({ url: publicUrl(key), durationSeconds, audioLanguage, audioLanguageNote })
  } catch (e) {
    console.error('[ingest] failed', videoId, e && e.message)
    return res.status(502).json({ error: String((e && e.message) || e).slice(0, 300) })
  } finally {
    cleanupTmp(tmp)
  }
})

// ── WHICH LANGUAGES THIS VIDEO ALREADY SPEAKS ────────────────────────────────
//
// Metadata only: no download, no bandwidth, no proxy cost beyond one player
// request. It exists so a market can be offered YouTube's own dub BEFORE the
// creator spends a TTS call or a cloned-voice credit on synthesizing one, and
// so the answer comes from the video in front of us rather than from an
// assumption about what YouTube exposes.
//
// Returns the language tag of every audio-only format, deduped. An empty list
// means single-track, which is most videos.
app.post('/audio-tracks', async (req, res) => {
  if (!SECRET || req.get('x-ingest-secret') !== SECRET) {
    return res.status(401).json({ error: 'unauthorized' })
  }
  const videoId = String(req.body?.videoId || '').trim()
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
    return res.status(400).json({ error: 'videoId must be an 11-character YouTube id' })
  }
  const url = `https://www.youtube.com/watch?v=${videoId}`
  try {
    const out = await ytDlp(['-J', '--no-playlist', '--no-warnings', url])
    const info = JSON.parse(String(out))
    const langs = []
    for (const f of info.formats || []) {
      // Audio-only rows are the ones carrying a language tag worth reading. A
      // muxed format reports the original language and would make every video
      // look multi-track.
      if (f.vcodec && f.vcodec !== 'none') continue
      if (!f.acodec || f.acodec === 'none') continue
      const lang = f.language || null
      if (lang && !langs.includes(lang)) langs.push(lang)
    }
    return res.json({
      ok: true,
      languages: langs,
      originalLanguage: info.language || null,
      // Said plainly, because "[]" and "we could not tell" are different
      // answers and only one of them means the creator should pay to dub.
      multiTrack: langs.length > 1,
    })
  } catch (e) {
    return res.status(502).json({ error: String((e && e.message) || e).slice(0, 300) })
  }
})

// Trim a segment out of an already-hosted video and return a small mp4 URL, so
// the render only sends Cloudinary the clip (not the whole 100MB+ source).
app.post('/clip', async (req, res) => {
  if (!SECRET || req.get('x-ingest-secret') !== SECRET) {
    return res.status(401).json({ error: 'unauthorized' })
  }
  const url = String(req.body?.url || '').trim()
  const userId = String(req.body?.userId || '').trim()
  const startSec = Number(req.body?.startSec)
  const endSec = Number(req.body?.endSec)
  if (!/^https?:\/\//i.test(url)) return res.status(400).json({ error: 'bad url' })
  if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) {
    return res.status(400).json({ error: 'bad window' })
  }
  // Clips are 15–30s; cap defensively so a bad request can't cut a huge segment.
  const dur = Math.min(120, endSec - startSec)
  const srcTmp = path.join(os.tmpdir(), `src-${Date.now()}.mp4`)
  const outTmp = path.join(os.tmpdir(), `clip-${Date.now()}-${Math.round(startSec)}.mp4`)
  try {
    // SSRF guard: refuse internal/private targets before we ever fetch.
    await assertPublicHttpUrl(url)
    // Fetch the source locally, then trim the local file (reliable seeking).
    await downloadToFile(url, srcTmp)
    await ffmpegClip(srcTmp, Math.max(0, startSec), dur, outTmp)
    if (!fs.existsSync(outTmp)) throw new Error('clip produced no file')
    const key = `${userId || 'ingest'}/clip-${Date.now()}-${Math.round(startSec)}.mp4`
    await uploadToSupabase(key, outTmp)
    return res.json({ url: publicUrl(key), durationSeconds: Math.round(dur * 10) / 10 })
  } catch (e) {
    console.error('[clip] failed', e && e.message)
    return res.status(502).json({ error: String((e && e.message) || e).slice(0, 300) })
  } finally {
    cleanupTmp(srcTmp, outTmp)
  }
})

// Captions, the hook card and the silence cuts live in render-filters.js so
// they can be tested without ffmpeg (test-render-filters.js).

// THE SOUND TRACK FFMPEG CAN PLAY (2026-11-12, Lisa's IMG_9223.mov: "Could
// not find tag for codec none in stream #2"). An iPhone 16 records its sound
// twice: AAC, and Apple's spatial audio (APAC), which ffmpeg cannot read and
// lists as codec "none", plus metadata tracks. Mapping every audio track, or
// letting ffmpeg pick (it picks the one with the most channels: the APAC one),
// failed the CTA burn and the clips. Every render now takes the first audio
// track with a codec ffmpeg knows, or none when there is none.
//   map   '0:<index>' for -map and filter labels, or null (no playable sound)
//   codec its codec name, so AAC can be copied and anything else re-encoded
function playableAudio(file) {
  return new Promise((resolve) => {
    execFile('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index,codec_name', '-of', 'json', file], { timeout: 30_000, killSignal: 'SIGKILL' }, (err, stdout) => {
      // Could not look: the first audio track, if there is one, as before.
      if (err) return resolve({ map: '0:a:0?', codec: null })
      let streams = []
      try { streams = (JSON.parse(String(stdout)).streams) || [] } catch (e) { streams = [] }
      const ok = streams.find((x) => x && x.codec_name && !/^(none|unknown)$/i.test(String(x.codec_name)))
      resolve(ok ? { map: `0:${ok.index}`, codec: String(ok.codec_name) } : { map: null, codec: null })
    })
  })
}

function ffmpegRender(input, startSec, dur, vf, outPath, af, timeoutMs, audio = { map: '0:a:0?' }) {
  return new Promise((resolve, reject) => {
    execFile('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-threads', '1',
      // -ss before -i is fast AND frame-accurate in modern ffmpeg; output PTS
      // resets to 0 at startSec, so the clip-relative caption timings line up.
      // With silences cut (af set) the output is shorter than the window, so the
      // window is limited on the INPUT side, or ffmpeg reads to the source's end.
      '-ss', String(startSec), ...(af ? ['-t', String(dur), '-i', input] : ['-i', input, '-t', String(dur)]),
      '-vf', vf,
      // The picture and the one sound track ffmpeg can play (playableAudio).
      '-map', '0:v:0', ...(audio && audio.map ? ['-map', audio.map] : ['-an']),
      // Cut silences keep every frame they select at its own time; without this
      // the encoder resamples to 25 fps and drops frames (tested: 102 of 122).
      ...(af && audio && audio.map ? ['-af', af] : []), ...(af ? ['-fps_mode', 'passthrough'] : []),
      // crf 20 + the "faster" preset give Instagram a sharper, higher-bitrate
      // source to re-encode from, which is where the visible quality lives once
      // the platform compresses again. Both cost some CPU on a short clip, not RAM.
      '-c:v', 'libx264', '-preset', 'faster', '-crf', '20', '-pix_fmt', 'yuv420p',
      // Keep the encoder's memory footprint small so a low-RAM container (Railway)
      // doesn't OOM-kill ffmpeg mid-render: no B-frames, single ref frame, and no
      // lookahead buffers. Negligible quality hit for a short clip.
      '-x264-params', 'bframes=0:ref=1:rc-lookahead=10:sync-lookahead=0',
      '-c:a', 'aac', '-movflags', '+faststart', '-y', outPath,
    ], { maxBuffer: 1024 * 1024 * 64, timeout: timeoutMs || 240_000, killSignal: 'SIGKILL' }, (err, _so, se) => {
      if (err) reject(new Error('ffmpeg: ' + (((se && se.trim()) || err.message || 'failed') + (err.signal ? ` [signal ${err.signal}]` : '')).slice(0, 400)))
      else resolve()
    })
  })
}

// POST /audio — download AUDIO ONLY for transcription (tiny vs the full video),
// the main proxy-bandwidth saver. Body: { videoId, userId } -> { url }.
app.post('/audio', async (req, res) => {
  if (SECRET && req.get('x-ingest-secret') !== SECRET) return res.status(401).json({ error: 'unauthorized' })
  const videoId = String(req.body?.videoId || '').trim()
  const userId = String(req.body?.userId || '').trim()
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return res.status(400).json({ error: 'bad videoId' })
  const url = `https://www.youtube.com/watch?v=${videoId}`
  const tmp = path.join(os.tmpdir(), `aud-${videoId}-${Date.now()}.m4a`)
  try {
    try {
      const durOut = await ytDlp(['--no-warnings', '--print', '%(duration)s', url])
      const dur = parseInt(String(durOut).trim(), 10)
      if (Number.isFinite(dur) && dur > MAX_SECONDS) {
        return res.status(413).json({ error: `Video is ${Math.round(dur / 60)}m — over the ${Math.round(MAX_SECONDS / 60)}m limit.` })
      }
    } catch { /* non-fatal */ }
    await ytDlp(['-f', 'ba[ext=m4a]/ba/bestaudio', '-o', tmp, '--no-playlist', '--no-warnings', url])
    if (!fs.existsSync(tmp)) throw new Error('audio download produced no file')
    const key = `${userId || 'ingest'}/audio-${videoId}-${Date.now()}.m4a`
    await uploadToSupabase(key, tmp, 'audio/mp4')
    return res.json({ url: publicUrl(key) })
  } catch (e) {
    console.error('[audio] failed', videoId, e && e.message)
    return res.status(502).json({ error: String((e && e.message) || e).slice(0, 300) })
  } finally {
    cleanupTmp(tmp)
  }
})

// ── Long streams: an Amazon Live replay ──────────────────────────────────────
// A replay is an hour or more, served as an HLS playlist. ffmpeg reads it from
// the URL, so the service only ever pulls what it needs: the audio track for
// the transcript, or one window for a clip.

// Cut [startSec, startSec+dur] from a stream URL into a local mp4.
function ffmpegCutWindow(url, startSec, dur, outPath) {
  return new Promise((resolve, reject) => {
    execFile('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-threads', '1',
      '-ss', String(startSec), '-i', url, '-t', String(dur),
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p',
      '-x264-params', 'bframes=0:ref=1:rc-lookahead=10:sync-lookahead=0',
      '-c:a', 'aac', '-movflags', '+faststart', '-y', outPath,
    ], { timeout: 240_000, killSignal: 'SIGKILL', maxBuffer: 8 * 1024 * 1024 }, (err, _o, stderr) => {
      if (err) return reject(new Error(`stream cut failed: ${String(stderr || err.message).slice(0, 200)}`))
      resolve()
    })
  })
}

// POST /frame — one still from a video or stream, for framing a clip.
//   body: { url, atSec, userId }  ->  { url, width, height }
app.post('/frame', async (req, res) => {
  if (SECRET && req.get('x-ingest-secret') !== SECRET) return res.status(401).json({ error: 'unauthorized' })
  const url = String(req.body?.url || '').trim()
  const userId = String(req.body?.userId || '').trim()
  const atSec = Math.max(0, Number(req.body?.atSec) || 0)
  if (!/^https:\/\//i.test(url)) return res.status(400).json({ error: 'bad url' })
  const tmp = path.join(os.tmpdir(), `frame-${Date.now()}.jpg`)
  try {
    await assertPublicHttpUrl(url)
    await new Promise((resolve, reject) => {
      execFile('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-ss', String(atSec), '-i', url, '-frames:v', '1', '-vf', 'scale=960:-2', '-q:v', '4', '-y', tmp],
        { timeout: 60_000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024 }, (err, _o, stderr) => {
          if (err) return reject(new Error(`could not read a frame: ${String(stderr || err.message).slice(0, 200)}`))
          resolve()
        })
    })
    if (!fs.existsSync(tmp)) throw new Error('no frame')
    const wh = await ffprobeWH(tmp)
    const key = `${userId || 'ingest'}/frame-${Date.now()}.jpg`
    await uploadToSupabase(key, tmp, 'image/jpeg')
    return res.json({ url: publicUrl(key), width: wh ? wh.w : null, height: wh ? wh.h : null })
  } catch (e) {
    return res.status(502).json({ error: String((e && e.message) || e).slice(0, 300) })
  } finally {
    cleanupTmp(tmp)
  }
})

// POST /frames — small stills of a video at the seconds asked (editing with
// intent, step 3: the face map of a talking clip, lib/face-map). The video is
// downloaded once and each still taken from it, so a 24 still map costs one
// download. Body: { url, userId, times: [seconds] (up to 30), width? }
//   200 { seconds, stills: [{ at, jpg (base64) }] }
app.post('/frames', async (req, res) => {
  if (SECRET && req.get('x-ingest-secret') !== SECRET) return res.status(401).json({ error: 'unauthorized' })
  const url = String(req.body?.url || '').trim()
  const width = Math.max(120, Math.min(480, Math.round(Number(req.body?.width) || 240)))
  const times = (Array.isArray(req.body?.times) ? req.body.times : []).map(Number).filter((t) => Number.isFinite(t) && t >= 0).slice(0, 30)
  if (!/^https:\/\//i.test(url)) return res.status(400).json({ error: 'bad url' })
  if (!times.length) return res.status(400).json({ error: 'times required' })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frames-'))
  try {
    await assertPublicHttpUrl(url)
    const src = path.join(dir, 'video')
    await downloadLarge(url, src, 5 * 60_000)
    const info = await ffprobeInfo(src)
    if (!info || !info.w) return res.status(422).json({ error: 'That video has no picture MVP can read.' })
    const stills = []
    for (const [i, at] of times.entries()) {
      if (info.duration && at > info.duration) continue
      const jpg = path.join(dir, `f${i}.jpg`)
      try {
        await runFfmpeg(['-ss', at.toFixed(2), '-i', src, '-frames:v', '1', '-vf', `scale=${width}:-2`, '-q:v', '5', '-y', jpg], 30_000, 'a still')
        stills.push({ at, jpg: fs.readFileSync(jpg).toString('base64') })
      } catch { /* a still missed is a still missed */ }
    }
    return res.json({ seconds: info.duration || null, stills })
  } catch (e) {
    return res.status(502).json({ error: String((e && e.message) || e).slice(0, 300) })
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

/** The quiet stretches of a sound file: its loudness first, then silences
 *  under a level set from it. Null when ffmpeg could not say. */
function findSilences(file, duration) {
  const run = (af) => new Promise((resolve) => {
    execFile('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', af, '-f', 'null', '-'], { timeout: 120_000, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024 }, (err, _o, se) => resolve(err ? null : String(se || '')))
  })
  return (async () => {
    const vol = await run('volumedetect')
    if (vol == null) return null
    const meanDb = parseMeanDb(vol)
    const noise = silenceNoiseDb(meanDb)
    const sil = await run(`silencedetect=noise=${noise}dB:d=0.15`)
    if (sil == null) return null
    return { silences: parseSilences(sil, duration), meanDb, noiseDb: noise }
  })()
}

// POST /stream-audio — the audio of a long stream, small enough to transcribe.
//   body: { url, userId }  →  { url, durationSeconds }
app.post('/stream-audio', async (req, res) => {
  if (SECRET && req.get('x-ingest-secret') !== SECRET) return res.status(401).json({ error: 'unauthorized' })
  // A review editor take joined from several files: { parts } (edit-filters).
  if (Array.isArray(req.body?.parts) && req.body.parts.length) return joinedAudio(req, res)
  const url = String(req.body?.url || '').trim()
  const userId = String(req.body?.userId || '').trim()
  if (!/^https:\/\//i.test(url)) return res.status(400).json({ error: 'bad url' })
  // A review editor take in Google Drive (driveAuth): its sound only.
  const auth = driveAuth(url, req.body?.auth)
  const tmp = path.join(os.tmpdir(), `saud-${Date.now()}.m4a`)
  try {
    await assertPublicHttpUrl(url)
    await new Promise((resolve, reject) => {
      execFile('ffmpeg', [
        '-hide_banner', '-loglevel', 'error', ...authArgs(auth), '-i', url, '-t', String(MAX_SECONDS),
        '-vn', '-map', '0:a:0', '-ac', '1', '-ar', '16000', '-c:a', 'aac', '-b:a', '32k', '-y', tmp,
      ], { timeout: 285_000, killSignal: 'SIGKILL', maxBuffer: 8 * 1024 * 1024 }, (err, _o, stderr) => {
        if (err) return reject(new Error(`could not read the stream: ${String(stderr || err.message).slice(0, 200)}`))
        resolve()
      })
    })
    if (!fs.existsSync(tmp)) throw new Error('the stream gave no audio')
    const durationSeconds = await ffprobeDuration(tmp)
    // Where it is quiet, for the review editor's dead air (edit-filters).
    const quiet = req.body?.silences === true ? await findSilences(tmp, durationSeconds) : null
    const key = `${userId || 'ingest'}/live-audio-${Date.now()}.m4a`
    await uploadToSupabase(key, tmp, 'audio/mp4')
    return res.json({ url: publicUrl(key), durationSeconds, ...(quiet || {}) })
  } catch (e) {
    console.error('[stream-audio] failed', e && e.message)
    return res.status(502).json({ error: String((e && e.message) || e).slice(0, 300) })
  } finally {
    cleanupTmp(tmp)
  }
})

/** The sound of a take joined from several files, as one: each file's sound
 *  read at the same time (so two long files take as long as one), each made
 *  exactly its file's length, then one after another (joinedAudioGraph), on
 *  the timeline /render-edit joins the video on. */
async function joinedAudio(req, res) {
  const userId = String(req.body?.userId || '').trim()
  const parts = takeParts(req.body.parts)
  if (!parts) return res.status(400).json({ error: 'bad url' })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jaud-'))
  const tmp = path.join(dir, 'joined.m4a')
  try {
    for (const p of parts) await assertPublicHttpUrl(p.url)
    const infos = await Promise.all(parts.map((p) => ffprobeInfo(p.url, p.auth)))
    const bad = infos.findIndex((x) => !x || !x.duration)
    if (bad >= 0) throw new Error(`file ${bad + 1} of ${parts.length} could not be read`)
    const noSound = infos.findIndex((x) => !x.hasAudio)
    if (noSound >= 0) throw new Error(`file ${noSound + 1} of ${parts.length} has no sound`)
    const lengths = infos.map((x) => x.duration)
    const wavs = parts.map((_, i) => path.join(dir, `p${i}.wav`))
    await Promise.all(parts.map((p, i) => runFfmpeg([...authArgs(p.auth), '-i', p.url, '-vn', '-map', '0:a:0', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-y', wavs[i]], 285_000, `the sound of file ${i + 1}`)))
    await runFfmpeg([...wavs.flatMap((w) => ['-i', w]), '-filter_complex', joinedAudioGraph(lengths), '-map', '[a]', '-t', String(MAX_SECONDS), '-ac', '1', '-ar', '16000', '-c:a', 'aac', '-b:a', '32k', '-y', tmp], 120_000, 'the joined sound')
    const durationSeconds = await ffprobeDuration(tmp)
    const quiet = req.body?.silences === true ? await findSilences(tmp, durationSeconds) : null
    const key = `${userId || 'ingest'}/live-audio-${Date.now()}.m4a`
    await uploadToSupabase(key, tmp, 'audio/mp4')
    return res.json({ url: publicUrl(key), durationSeconds, parts: lengths.length, ...(quiet || {}) })
  } catch (e) {
    console.error('[stream-audio] joined failed', e && e.message)
    return res.status(502).json({ error: String((e && e.message) || e).slice(0, 300) })
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ }
  }
}

// ── Render options: split-screen reframe (#1) ────────────────────────────────
// The reframe filtergraph lives in render-filters.js so it's unit-tested
// directly (test-render-filters.js).
const { reframeChain, cropAt } = require('./render-filters')

// Run ffmpeg with a -filter_complex graph (the split-screen path).
function ffmpegRenderComplex(input, startSec, dur, filterComplex, audioMap, outPath, inputLimited, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-threads', '1',
      '-ss', String(startSec), ...(inputLimited ? ['-t', String(dur), '-i', input] : ['-i', input, '-t', String(dur)]),
      '-filter_complex', filterComplex,
      '-map', '[vout]', ...(audioMap ? ['-map', audioMap] : ['-an']),
      ...(inputLimited ? ['-fps_mode', 'passthrough'] : []),
      '-c:v', 'libx264', '-preset', 'faster', '-crf', '20', '-pix_fmt', 'yuv420p',
      '-x264-params', 'bframes=0:ref=1:rc-lookahead=10:sync-lookahead=0',
      '-c:a', 'aac', '-movflags', '+faststart', '-y', outPath,
    ], { maxBuffer: 1024 * 1024 * 64, timeout: timeoutMs || 240_000, killSignal: 'SIGKILL' }, (err, _so, se) => {
      if (err) reject(new Error('ffmpeg: ' + (((se && se.trim()) || err.message || 'failed') + (err.signal ? ` [signal ${err.signal}]` : '')).slice(0, 400)))
      else resolve()
    })
  })
}

// POST /render-short — trim [startSec,endSec] + reframe to 1080x1920 + burn
// Hormozi captions in ONE ffmpeg pass. Two source modes:
//   - youtubeVideoId: download ONLY the [start,end] section (bandwidth saver)
//   - videoUrl: a hosted source (a creator upload) — download + seek
// Body: { videoUrl?|youtubeVideoId?, startSec, endSec, words[], userId,
//         reframe?: 'center'|'split', hook?: string, segments?: [[a,b],...] }.
async function renderShortJob(body, opts) {
  const o = opts || {}
  const bad = (msg) => { const e = new Error(msg); e.status = 400; return e }
  const url = String(body?.videoUrl || '').trim()
  const ytVid = String(body?.youtubeVideoId || '').trim()
  const startSec = Math.max(0, Number(body?.startSec) || 0)
  const endSec = Number(body?.endSec)
  const words = Array.isArray(body?.words) ? body.words : []
  const userId = String(body?.userId || '').trim()
  const reframeMode = body?.reframe === 'split' ? 'split' : 'center'
  // Where the 9:16 window sits across the frame (0 left, 1 right); unset is centre.
  const cropX = body?.cropX
  const fromYouTube = /^[A-Za-z0-9_-]{11}$/.test(ytVid)
  // stream: the source is a long stream (an Amazon Live replay playlist or a
  // big mp4). ffmpeg reads the window straight from it, so the whole replay is
  // never downloaded.
  const fromStream = !fromYouTube && body?.stream === true
  if (!fromYouTube && !/^https?:\/\//i.test(url)) throw bad('bad source')
  if (!Number.isFinite(endSec) || endSec <= startSec) throw bad('bad window')
  // A request MVP waits on stays inside 3 minutes; a background render (a
  // whole video, 2026-10-10) may run to 15, so a 3:55 video is not cut short.
  const dur = Math.min(o.maxDur || 180, endSec - startSec)
  const srcTmp = path.join(os.tmpdir(), `rsrc-${Date.now()}.mp4`)
  const assTmp = path.join(os.tmpdir(), `rcap-${Date.now()}.ass`)
  const outTmp = path.join(os.tmpdir(), `rout-${Date.now()}.mp4`)
  try {
    // How far into srcTmp the clip starts: 0 when we download only the section
    // (already trimmed), else startSec when we have the full hosted source.
    let renderStart = startSec
    if (fromYouTube) {
      // Download ONLY the [start,end] window — ~15-30MB vs the whole video.
      await ytDlp([
        // Pull the section at up to 1080p so the reframe has real 1080-line
        // detail to work with. A 720p source is the ceiling for everything
        // downstream: render it out at 1080 and you're upscaling missing pixels,
        // which is exactly the soft, out-of-focus look creators were seeing once
        // Instagram re-encoded it. Fall back gracefully when 1080 isn't offered.
        '-f', 'bv*[height<=1080]+ba/b[height<=1080]/bv*+ba/b',
        '--download-sections', `*${startSec}-${endSec}`,
        '--force-keyframes-at-cuts',
        '--merge-output-format', 'mp4',
        '-o', srcTmp, '--no-playlist', '--no-warnings',
        `https://www.youtube.com/watch?v=${ytVid}`,
      ])
      renderStart = 0
    } else if (fromStream) {
      await assertPublicHttpUrl(url) // SSRF guard for creator-supplied source URLs
      await ffmpegCutWindow(url, startSec, dur, srcTmp)
      renderStart = 0
    } else {
      await assertPublicHttpUrl(url) // SSRF guard for creator-supplied source URLs
      await downloadToFile(url, srcTmp)
    }
    if (!fs.existsSync(srcTmp)) throw new Error('source download produced no file')
    const audio = await playableAudio(srcTmp)

    const withCaptions = words.length > 0
    // The hook card opens the clip whether or not captions are on.
    const hook = typeof body?.hook === 'string' ? body.hook.slice(0, 90) : ''
    const withAss = withCaptions || !!assEscape(hook)
    // The caption look the creator picked, and their brand colour for Brand.
    if (withAss) fs.writeFileSync(assTmp, buildAss(words, { hook, style: typeof body?.style === 'string' ? body.style : undefined, brandColor: typeof body?.brandColor === 'string' ? body.brandColor : undefined }))
    // Trim silences: only the keep-segments the route worked out are rendered.
    const segs = keepSegments(body?.segments, dur)
    const trim = segs ? trimFilters(segs) : null
    // Output at 1080x1920 (9:16), the native Instagram Reels / TikTok / YouTube
    // Shorts frame. Rendering smaller means the platform upscales on its side and
    // the result looks soft, which is what creators were reporting. The captions
    // are already authored against a 1080-wide canvas (PlayResX/Y), so they land
    // pixel-for-pixel here. The x264 params below keep the encoder's memory
    // footprint bounded so 1080 still fits the container. Set RENDER_HEIGHT to
    // 1280 to drop back to 720p on a very small box.
    const H = Math.max(640, Math.min(1920, Number(process.env.RENDER_HEIGHT || 1920)))
    const W = Math.round(H * 9 / 16 / 2) * 2 // keep 9:16, even width for yuv420p

    if (reframeMode === 'split') {
      // Split-screen path — a -filter_complex graph (vstack of the two halves),
      // optionally burning captions. Audio passes through untouched.
      const aIn = audio.map && !/\?$/.test(audio.map) ? `[${audio.map}]` : '[0:a]'
      const graph = trim
        ? `[0:v]${trim.v}[vt];${reframeChain('[vt]', 'split', W, H, withAss ? assTmp : null, cropX)}${audio.map ? `;${aIn}${trim.a}[aout]` : ''}`
        : reframeChain('[0:v]', 'split', W, H, withAss ? assTmp : null, cropX)
      await ffmpegRenderComplex(srcTmp, renderStart, dur, graph, audio.map ? (trim ? '[aout]' : audio.map) : null, outTmp, !!trim, o.timeoutMs)
    } else {
      // Default path — the original simple -vf center-crop (unchanged, low-risk).
      const reframe = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}${cropAt(cropX)}`
      const vf = `${trim ? `${trim.v},` : ''}${reframe}${withAss ? `,ass=${assTmp}` : ''}`
      await ffmpegRender(srcTmp, renderStart, dur, vf, outTmp, trim ? trim.a : null, o.timeoutMs, audio)
    }
    if (!fs.existsSync(outTmp)) throw new Error('render produced no file')
    const key = `${userId || 'ingest'}/short-${Date.now()}.mp4`
    await uploadToSupabase(key, outTmp)
    // What was actually made: the length after cuts, and whether cuts and the
    // hook went in, so the app can tell a trimmed render from an untrimmed one.
    return {
      url: publicUrl(key),
      durationSeconds: Math.round((trim ? trim.seconds : dur) * 10) / 10,
      trimmed: !!trim, hook: withAss && !!assEscape(hook),
    }
  } finally {
    cleanupTmp(srcTmp, assTmp, outTmp)
  }
}

// ── BACKGROUND RENDERS (Seb, 2026-10-10: a 3:55 whole video, split screen,
// timed out). MVP's request can only stay open five minutes, and a long
// 1080x1920 render takes longer than that. With async + callbackUrl the
// service answers 202 at once, renders in its own time (one at a time, so a
// small box is not asked to encode two at once), and posts the outcome back
// to MVP, which marks the clip rendered or failed with the reason.
let renderQueue = Promise.resolve()
async function postRenderCallback(callbackUrl, payload) {
  // Whether it got through, and the last answer, so a result MVP never heard
  // is still known here (the review editor reads it from /jobs).
  let last = 'no answer'
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(callbackUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(SECRET ? { 'x-ingest-secret': SECRET } : {}) },
        body: JSON.stringify(payload),
      })
      if (r.ok) return { delivered: true, status: r.status }
      last = `answered ${r.status}`
      console.error('[render-short async] callback', r.status)
    } catch (e) { last = String((e && e.message) || e).slice(0, 120); console.error('[render-short async] callback', e && e.message) }
    await new Promise((r) => setTimeout(r, 3000 * (i + 1)))
  }
  return { delivered: false, status: last }
}

app.post('/render-short', async (req, res) => {
  if (SECRET && req.get('x-ingest-secret') !== SECRET) return res.status(401).json({ error: 'unauthorized' })
  const body = req.body || {}
  const callbackUrl = String(body.callbackUrl || '')
  if (body.async === true && /^https:\/\//i.test(callbackUrl)) {
    const job = String(body.job || '').slice(0, 200)
    res.status(202).json({ accepted: true })
    otherRenders++
    renderQueue = renderQueue.then(async () => {
      try {
        const out = await renderShortJob(body, { maxDur: 900, timeoutMs: 15 * 60_000 })
        await postRenderCallback(callbackUrl, { job, ok: true, ...out })
      } catch (e) {
        console.error('[render-short async] failed', e && e.message)
        await postRenderCallback(callbackUrl, { job, ok: false, error: String((e && e.message) || e).slice(0, 300) })
      } finally {
        otherRenders = Math.max(0, otherRenders - 1)
      }
    })
    return
  }
  try {
    return res.json(await renderShortJob(body))
  } catch (e) {
    if (e && e.status === 400) return res.status(400).json({ error: e.message })
    console.error('[render-short] failed', e && e.message)
    return res.status(502).json({ error: String((e && e.message) || e).slice(0, 300) })
  }
})

// ── CTA burn-in (FFmpeg + libass) ───────────────────────────────────────────
// Burns a branded call-to-action onto a full-length horizontal video for a time
// window (a lower-third bar, or a big end-card in the last few seconds). Same
// ASS-over-ffmpeg mechanism as the Hormozi captions. v1 uses bold outlined text
// (no box) so it renders reliably across libass builds; a filled box can follow.
function buildCtaAss(opts) {
  const w = Number(opts.width) || 1920
  const h = Number(opts.height) || 1080
  const start = Math.max(0, Number(opts.startSec) || 0)
  const end = Math.max(start + 0.5, Number(opts.endSec) || start + 6)
  const endcard = opts.style === 'endcard'
  const text = assEscape(opts.text).slice(0, 80)
  const sub = assEscape(opts.subtext).slice(0, 80)
  if (!text) return null
  // Alignment: 2 = bottom-center (lower-third), 5 = middle-center (end-card).
  const align = endcard ? 5 : 2
  const fontMain = Math.round(h * (endcard ? 0.075 : 0.05))
  const fontSub = Math.round(h * (endcard ? 0.045 : 0.032))
  const marginV = Math.round(h * (endcard ? 0.0 : 0.06))
  const outline = Math.max(3, Math.round(h * 0.004))
  const styles = [
    `Style: CtaMain,Arial,${fontMain},&H00FFFFFF,&H00FFFFFF,&H00201010,&H00000000,1,0,0,0,100,100,0,0,1,${outline},2,${align},80,80,${marginV},1`,
    `Style: CtaSub,Arial,${fontSub},&H00E6D8FF,&H00E6D8FF,&H00201010,&H00000000,1,0,0,0,100,100,0,0,1,${Math.max(2, outline - 1)},1,${align},80,80,${Math.round(marginV + fontMain * 1.15)},1`,
  ]
  const header = [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${w}`, `PlayResY: ${h}`,
    'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding',
    ...styles, '',
    '[Events]', 'Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text',
  ]
  // A soft fade in/out so the CTA does not pop harshly.
  const fade = '{\\fad(300,300)}'
  const events = [`Dialogue: 0,${assTime(start)},${assTime(end)},CtaMain,,0,0,0,,${fade}${text}`]
  if (sub) events.push(`Dialogue: 0,${assTime(start)},${assTime(end)},CtaSub,,0,0,0,,${fade}${sub}`)
  return header.concat(events).join('\n')
}

// POST /render-cta — burn a CTA onto a full horizontal video.
//   body: { videoUrl, userId, text, subtext?, style: 'lowerthird'|'endcard',
//           startSec, endSec }
// Probe a media file's pixel width + height (first video/image stream).
function ffprobeWH(file) {
  return new Promise((resolve) => {
    execFile('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', file], { timeout: 30_000, killSignal: 'SIGKILL' }, (err, stdout) => {
      if (err) return resolve(null)
      const m = /(\d+)x(\d+)/.exec(String(stdout).trim())
      resolve(m ? { w: parseInt(m[1], 10), h: parseInt(m[2], 10) } : null)
    })
  })
}

// Top-left (x,y) for a scaled overlay of size (sw,sh) on a (W,H) frame, by name.
function overlayXY(position, W, H, sw, sh) {
  const mx = Math.round(W * 0.05), my = Math.round(H * 0.06), by = Math.round(H * 0.08)
  switch (position) {
    case 'upper-left':  return { x: mx, y: my }
    case 'upper-right': return { x: W - sw - mx, y: my }
    case 'top':         return { x: Math.round((W - sw) / 2), y: my }
    case 'center':      return { x: Math.round((W - sw) / 2), y: Math.round((H - sh) / 2) }
    case 'lower-right': return { x: W - sw - mx, y: H - sh - by }
    case 'bottom':
    case 'lower-third': return { x: Math.round((W - sw) / 2), y: H - sh - by }
    case 'lower-left':
    default:            return { x: mx, y: H - sh - by }
  }
}

app.post('/render-cta', async (req, res) => {
  if (SECRET && req.get('x-ingest-secret') !== SECRET) return res.status(401).json({ error: 'unauthorized' })
  const url = String(req.body?.videoUrl || '').trim()
  const userId = String(req.body?.userId || '').trim()
  const text = String(req.body?.text || '').trim()
  const subtext = String(req.body?.subtext || '').trim()
  const style = req.body?.style === 'endcard' ? 'endcard' : 'lowerthird'
  const stickerUrl = String(req.body?.stickerUrl || '').trim()
  const position = String(req.body?.position || (style === 'endcard' ? 'center' : 'lower-left'))
  const widthPct = Math.min(0.95, Math.max(0.1, Number(req.body?.widthPct) || 0.5))
  // Free placement (top-left as a fraction of the frame) wins over `position`
  // when both coords are provided — this is the drag-to-place path.
  const xPct = Number(req.body?.xPct)
  const yPct = Number(req.body?.yPct)
  const freePlace = Number.isFinite(xPct) && Number.isFinite(yPct)
  const startSec = Math.max(0, Number(req.body?.startSec) || 0)
  const endSec = Number(req.body?.endSec)
  // frame 'reel': the video is first made 1080x1920 (scaled to fill, centre
  // cropped), as Cloudinary's burner did, so an overlay lands where the
  // Clip Factory preview showed it and every Reel has the same frame.
  const reel = req.body?.frame === 'reel'
  // kind 'burn': an overlay burn, saved as burned-*.mp4 so MVP's 30 day
  // clean-up (purge-burned-videos) can tell it from Liftoff and YouTube CTAs.
  const prefix = req.body?.kind === 'burn' ? 'burned' : 'cta'
  const REEL_VF = 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1'
  if (!/^https?:\/\//i.test(url)) return res.status(400).json({ error: 'bad source' })
  const sticker = /^https?:\/\//i.test(stickerUrl)
  if (!sticker && !text) return res.status(400).json({ error: 'text or sticker required' })
  if (!Number.isFinite(endSec) || endSec <= startSec) return res.status(400).json({ error: 'bad window' })
  const srcTmp = path.join(os.tmpdir(), `cta-src-${Date.now()}.mp4`)
  const assTmp = path.join(os.tmpdir(), `cta-${Date.now()}.ass`)
  const pngTmp = path.join(os.tmpdir(), `cta-badge-${Date.now()}.png`)
  const outTmp = path.join(os.tmpdir(), `cta-out-${Date.now()}.mp4`)
  try {
    await assertPublicHttpUrl(url)
    await downloadToFile(url, srcTmp)
    if (!fs.existsSync(srcTmp)) throw new Error('source download produced no file')

    // The one sound track ffmpeg can play: AAC is copied, anything else made AAC.
    const audio = await playableAudio(srcTmp)
    const audioArgs = audio.map
      ? ['-map', audio.map, ...(audio.codec === 'aac' || audio.codec === null ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k'])]
      : ['-an']
    if (sticker) {
      // Cool designed CTA box (PNG) overlaid on the video — the same gallery
      // Clip Factory burns, sized + placed + windowed. Re-encode to composite.
      await assertPublicHttpUrl(stickerUrl)
      await downloadToFile(stickerUrl, pngTmp)
      if (!fs.existsSync(pngTmp)) throw new Error('sticker download produced no file')
      const vwh = reel ? { w: 1080, h: 1920 } : (await ffprobeWH(srcTmp) || { w: 1920, h: 1080 })
      const pwh = await ffprobeWH(pngTmp) || { w: 1000, h: 1000 }
      const sw = Math.max(1, Math.round(vwh.w * widthPct))
      const sh = Math.max(1, Math.round(sw * (pwh.h / pwh.w)))
      const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
      const { x, y } = freePlace
        ? { x: clamp(Math.round(vwh.w * xPct), 0, Math.max(0, vwh.w - sw)), y: clamp(Math.round(vwh.h * yPct), 0, Math.max(0, vwh.h - sh)) }
        : overlayXY(position, vwh.w, vwh.h, sw, sh)
      const fc = `${reel ? `[0:v]${REEL_VF}[base];` : ''}[1:v]scale=${sw}:${sh}[st];${reel ? '[base]' : '[0:v]'}[st]overlay=${x}:${y}:enable='between(t,${startSec.toFixed(2)},${endSec.toFixed(2)})'[vout]`
      await new Promise((resolve, reject) => {
        execFile('ffmpeg', [
          '-hide_banner', '-loglevel', 'error', '-threads', '1',
          '-i', srcTmp, '-i', pngTmp, '-filter_complex', fc, '-map', '[vout]', ...audioArgs,
          '-c:v', 'libx264', '-preset', 'faster', '-crf', '20', '-pix_fmt', 'yuv420p',
          '-x264-params', 'bframes=0:ref=1:rc-lookahead=10:sync-lookahead=0',
          '-movflags', '+faststart', '-y', outTmp,
        ], { maxBuffer: 1024 * 1024 * 64, timeout: 540_000, killSignal: 'SIGKILL' }, (err, _so, se) => {
          if (err) reject(new Error('ffmpeg: ' + (((se && se.trim()) || err.message || 'failed')).slice(0, 400)))
          else resolve()
        })
      })
    } else {
      // Styled text CTA (ASS).
      const ass = buildCtaAss({ style, text, subtext, startSec, endSec })
      if (!ass) throw new Error('empty cta')
      fs.writeFileSync(assTmp, ass)
      await new Promise((resolve, reject) => {
        execFile('ffmpeg', [
          '-hide_banner', '-loglevel', 'error', '-threads', '1',
          '-i', srcTmp, '-vf', reel ? `${REEL_VF},ass=${assTmp}` : `ass=${assTmp}`,
          '-map', '0:v:0', ...audioArgs,
          '-c:v', 'libx264', '-preset', 'faster', '-crf', '20', '-pix_fmt', 'yuv420p',
          '-x264-params', 'bframes=0:ref=1:rc-lookahead=10:sync-lookahead=0',
          '-movflags', '+faststart', '-y', outTmp,
        ], { maxBuffer: 1024 * 1024 * 64, timeout: 540_000, killSignal: 'SIGKILL' }, (err, _so, se) => {
          if (err) reject(new Error('ffmpeg: ' + (((se && se.trim()) || err.message || 'failed')).slice(0, 400)))
          else resolve()
        })
      })
    }
    if (!fs.existsSync(outTmp)) throw new Error('render produced no file')
    const key = `${userId || 'ingest'}/${prefix}-${Date.now()}.mp4`
    await uploadToSupabase(key, outTmp)
    return res.json({ url: publicUrl(key), frame: reel ? 'reel' : null })
  } catch (e) {
    console.error('[render-cta] failed', e && e.message)
    return res.status(502).json({ error: String((e && e.message) || e).slice(0, 300) })
  } finally {
    cleanupTmp(srcTmp, assTmp, pngTmp, outTmp)
  }
})

// Build an atempo filter chain that stretches/compresses audio by `factor`
// (audioDur / videoDur) so the dub ends with the video. Each atempo stage is
// clamped to [0.5, 2.0]; larger factors chain multiple stages.
function atempoChain(factor) {
  if (!Number.isFinite(factor) || factor <= 0) return null
  if (factor >= 0.95 && factor <= 1.05) return null // close enough, skip
  const stages = []
  let f = factor
  while (f > 2.0) { stages.push(2.0); f /= 2.0 }
  while (f < 0.5) { stages.push(0.5); f /= 0.5 }
  stages.push(f)
  return stages.map(s => `atempo=${s.toFixed(4)}`).join(',')
}

// POST /dub — replace a video's audio with a supplied voiceover (a translated
// dub track), time-stretched to match the video length so they end together.
// Video is stream-copied (no re-encode), so this is fast. Part of Storefront
// Sync Milestone 2.
//   body: { videoUrl, audioUrl, userId, durationSec? }  ->  { url, durationSeconds }
app.post('/dub', async (req, res) => {
  if (SECRET && req.get('x-ingest-secret') !== SECRET) return res.status(401).json({ error: 'unauthorized' })
  const videoUrl = String(req.body?.videoUrl || '').trim()
  const audioUrl = String(req.body?.audioUrl || '').trim()
  const userId = String(req.body?.userId || '').trim()
  if (!/^https?:\/\//i.test(videoUrl)) return res.status(400).json({ error: 'bad video source' })
  if (!/^https?:\/\//i.test(audioUrl)) return res.status(400).json({ error: 'bad audio source' })
  const vTmp = path.join(os.tmpdir(), `dub-v-${Date.now()}.mp4`)
  const aTmp = path.join(os.tmpdir(), `dub-a-${Date.now()}.mp3`)
  const outTmp = path.join(os.tmpdir(), `dub-out-${Date.now()}.mp4`)
  try {
    await assertPublicHttpUrl(videoUrl)
    await assertPublicHttpUrl(audioUrl)
    await downloadToFile(videoUrl, vTmp)
    await downloadToFile(audioUrl, aTmp)
    if (!fs.existsSync(vTmp) || !fs.existsSync(aTmp)) throw new Error('download produced no file')

    const vDur = Number(req.body?.durationSec) > 0 ? Math.round(Number(req.body.durationSec)) : await ffprobeDuration(vTmp)
    const aDur = await ffprobeDuration(aTmp)
    const chain = (vDur && aDur) ? atempoChain(aDur / vDur) : null

    const args = ['-hide_banner', '-loglevel', 'error', '-threads', '1', '-i', vTmp, '-i', aTmp]
    if (chain) args.push('-filter:a', chain)
    args.push(
      '-map', '0:v:0', '-map', '1:a:0',
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k',
      '-shortest', '-movflags', '+faststart', '-y', outTmp,
    )
    await new Promise((resolve, reject) => {
      execFile('ffmpeg', args, { maxBuffer: 1024 * 1024 * 64, timeout: 540_000, killSignal: 'SIGKILL' }, (err, _so, se) => {
        if (err) reject(new Error('ffmpeg: ' + (((se && se.trim()) || err.message || 'failed')).slice(0, 400)))
        else resolve()
      })
    })
    if (!fs.existsSync(outTmp)) throw new Error('dub produced no file')
    const key = `${userId || 'ingest'}/dub-${Date.now()}.mp4`
    await uploadToSupabase(key, outTmp)
    return res.json({ url: publicUrl(key), durationSeconds: await ffprobeDuration(outTmp) })
  } catch (e) {
    console.error('[dub] failed', e && e.message)
    return res.status(502).json({ error: String((e && e.message) || e).slice(0, 300) })
  } finally {
    cleanupTmp(vTmp, aTmp, outTmp)
  }
})

// ── REVIEW EDITOR (Seb, 2026-10-30) ──────────────────────────────────────────
// The creator shoots the review in one take and the B-roll in another; MVP
// decides the cuts and where the B-roll goes, and this makes the video in one
// pass (edit-filters.js): wide for Amazon and YouTube, vertical for TRYBE and
// TikTok, or both from the same decode. The raw takes are only ever in this
// job's own temp folder, removed when the job ends, whatever happened.
const { splitShotArgs, musicTempo, qaSheetArgs, flashScan, pictureBox, shownAt, zoomAt, stillSources, stillGraph, stillsSheetArgs, cleanZooms, takeShape, partFrame } = require('./edit-filters')
const { buildEditGraph, cleanInserts, snapSegments, editSeconds, masterSize, driveAuth, authArgs, hdrChain, filmedAtFrom, takeParts, partAt, joinedAudioGraph, outputJoins, voiceoverShots, voiceoverPlanned, musicVolume, sameTakeJumps, FPS: EDIT_FPS, MAX_PICTURES: EDIT_MAX_PICTURES } = require('./edit-filters')
// Several files of one take joined into one video, and what a video is.
const { joinFiles, ffprobeInfo, probeWhy } = require('./join-takes')
const { joinClips, clipFrames, clipProblem, CLIP_VIDEO_ARGS } = require('./clip-join')
// THE LOOK KIT (Seb, 2026-12-01): its moving pieces drawn by Chromium (kit-render.js).
const { renderKitTrack, renderKitStills, kitStatus, cleanKitPlan, seasonSaid } = require('./kit-render')
const { lookPassGraph, cleanMoves } = require('./edit-filters')
// Whether this server can draw the look kit, checked at boot and again on
// /health at most once a minute, so MVP can say so instead of guessing.
let kitHealth = { ok: null, why: 'being checked' }
let kitCheckedAt = 0
function refreshKitHealth() {
  if (Date.now() - kitCheckedAt < 60_000) return
  kitCheckedAt = Date.now()
  kitStatus().then((st) => { kitHealth = st }).catch((e) => { kitHealth = { ok: false, why: String((e && e.message) || e).slice(0, 200) } })
}
setTimeout(refreshKitHealth, 5_000)
/** What MVP sent as the look, kept to what the kit draws (kit-render cleanKitPlan). */
const kitOf = (raw, seconds) => (raw && typeof raw === 'object' ? cleanKitPlan(raw, seconds) : null)

/** THE PRODUCT POP-OUTS' PICTURES (lib/product-cutout), fetched into the
 *  video's folder before the kit is drawn, so the kit's page fetches
 *  nothing. One that will not come is taken out and said. Null when the
 *  plan has none. */
async function localProducts(plan, dir) {
  if (!plan || !Array.isArray(plan.products) || !plan.products.length) return null
  const got = new Map(), kept = [], missed = []
  for (const p of plan.products) {
    try {
      if (!got.has(p.url)) {
        const f = path.join(dir, `product-${got.size}.png`)
        await assertPublicHttpUrl(p.url)
        const size = await downloadToFile(p.url, f)
        if (!(size > 200) || size > 8 * 1024 * 1024) throw new Error('the cut-out was empty or too big')
        got.set(p.url, f)
      }
      kept.push({ ...p, src: 'file://' + got.get(p.url) })
    } catch (e) { missed.push(`its picture could not be fetched (${String((e && e.message) || e).slice(0, 100)})`) }
  }
  if (kept.length) plan.products = kept
  else delete plan.products
  return { asked: kept.length + missed.length, missed }
}
// Encoder threads per format. A small box stays at 2; a bigger one goes faster.
const EDIT_THREADS = String(Math.max(1, Math.min(8, Number(process.env.EDIT_THREADS) || 2)))
const EDIT_MAX_SOURCE_SEC = 60 * 60
const EDIT_MAX_OUTPUT_SEC = 20 * 60

// A take in the creator's Google Drive comes with an hour-long token of
// theirs (edit-filters driveAuth: only ever sent to Google's Drive address,
// never logged); ffmpeg and ffprobe read it with the token as a header.

// Whether this ffmpeg has the filters HDR conversion needs (zscale, tonemap).
let toneMapOk = null
function canToneMap() {
  if (toneMapOk !== null) return Promise.resolve(toneMapOk)
  return new Promise((resolve) => {
    execFile('ffmpeg', ['-hide_banner', '-filters'], { timeout: 20_000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
      toneMapOk = !err && / zscale /.test(String(stdout)) && / tonemap /.test(String(stdout))
      resolve(toneMapOk)
    })
  })
}

async function downloadLarge(url, dest, timeoutMs = 15 * 60_000, auth = null, onPct = null) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), ...(auth ? { headers: { Authorization: auth } } : {}) })
  if (!res.ok || !res.body) throw new Error(`source fetch ${res.status}`)
  // How much has arrived, for the creator's card (/jobs).
  const total = Number(res.headers.get('content-length')) || 0
  let got = 0
  const count = new Transform({ transform(chunk, _e, cb) { got += chunk.length; if (onPct && total) onPct(Math.min(99, Math.floor((got / total) * 100))); cb(null, chunk) } })
  await pipeline(Readable.fromWeb(res.body), count, fs.createWriteStream(dest))
  return fs.statSync(dest).size
}

/** ffmpeg with how far it has got: out_time against the length expected. */
function runFfmpegProgress(args, timeoutMs, label, totalSec, onPct) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1', ...args])
    let err = ''
    let buf = ''
    const timer = setTimeout(() => { try { p.kill('SIGKILL') } catch { /* gone */ } }, timeoutMs)
    p.stdout.on('data', (d) => {
      buf += String(d)
      const lines = buf.split('\n'); buf = lines.pop() || ''
      for (const l of lines) {
        const m = /^out_time_(?:us|ms)=(\d+)/.exec(l)
        if (m && totalSec > 0) onPct(Math.min(99, Math.floor((Number(m[1]) / 1e6 / totalSec) * 100)))
      }
    })
    p.stderr.on('data', (d) => { err = (err + String(d)).slice(-2000) })
    p.on('error', (e) => { clearTimeout(timer); reject(new Error(`${label}: ${e.message}`)) })
    p.on('close', (code, signal) => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new Error(`${label}: ` + ((err.trim() || `exit ${code}`) + (signal ? ` [signal ${signal}]` : '')).slice(-400)))
    })
  })
}

function runFfmpeg(args, timeoutMs, label) {
  return new Promise((resolve, reject) => {
    execFile('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], { maxBuffer: 1024 * 1024 * 64, timeout: timeoutMs, killSignal: 'SIGKILL' }, (err, _so, se) => {
      if (err) reject(new Error(`${label}: ` + (((se && se.trim()) || err.message || 'failed') + (err.signal ? ` [signal ${err.signal}]` : '')).slice(-400)))
      else resolve()
    })
  })
}

// POST /probe — what a take is: { url, frames?: 0..40, width?: 160..480 }
//   → { duration, width, height, hasAudio, frames: [{ at, jpg (base64) }] }.
// The frames come back in the answer, so nothing is stored for them.
//   Several files joined into one take: { parts: [{ url, auth? }] } instead
//   of url. The length is all of them; the shape is the first one's; each
//   file is listed in `parts`, so a mix of upright and sideways is seen.
app.post('/probe', async (req, res) => {
  if (SECRET && req.get('x-ingest-secret') !== SECRET) return res.status(401).json({ error: 'unauthorized' })
  const n = Math.max(0, Math.min(40, Math.floor(Number(req.body?.frames) || 0)))
  // Full size (up to 1080 wide) only for three chosen moments at most: a product cut out of a frame (lib/product-cutout).
  const few = Array.isArray(req.body?.at) && req.body.at.length > 0 && req.body.at.length <= 3
  const width = Math.max(160, Math.min(few ? 1080 : 480, Math.floor(Number(req.body?.width) || 320)))
  const parts = takeParts(req.body?.parts, String(req.body?.url || '').trim(), req.body?.auth)
  if (!parts) return res.status(400).json({ error: 'bad url' })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-'))
  try {
    for (const p of parts) await assertPublicHttpUrl(p.url)
    const infos = await Promise.all(parts.map((p) => ffprobeInfo(p.url, p.auth)))
    // ONE MORE GO for a file that would not open: a slow or dropped
    // connection to a big file passes on a second try.
    for (let i = 0; i < infos.length; i++) if (!infos[i] || !infos[i].w) infos[i] = await ffprobeInfo(parts[i].url, parts[i].auth)
    const bad = infos.findIndex((x) => !x || !x.w)
    if (bad >= 0) {
      // SAID WHY, not only that it failed: missing, not allowed, incomplete, slow.
      const why = infos[bad] && !infos[bad].w ? 'it has no picture in it' : await probeWhy(parts[bad].url, parts[bad].auth)
      return res.status(422).json({ error: `${parts.length > 1 ? `File ${bad + 1} of ${parts.length}` : 'That file'} could not be read as a video: ${why}` })
    }
    const info = infos[0]
    const lengths = infos.map((x) => x.duration)
    const duration = lengths.reduce((a, b) => a + b, 0)
    const frames = []
    // CHOSEN MOMENTS ("at", seconds into the take): the review editor looks at
    // the start and the end, where a creator walks in and walks off. Otherwise
    // n pictures spread evenly through the take, as before.
    const chosen = Array.isArray(req.body?.at)
      ? req.body.at.map(Number).filter((t) => Number.isFinite(t) && t >= 0).slice(0, 40).map((t) => Math.round(Math.min(t, Math.max(0, duration - 0.05)) * 100) / 100)
      : null
    const times = chosen && chosen.length ? chosen : Array.from({ length: n }, (_, i) => Math.round(((i + 0.5) * duration / n) * 100) / 100)
    for (let i = 0; i < times.length; i += 4) {
      await Promise.all(times.slice(i, i + 4).map(async (at, j) => {
        const out = path.join(dir, `f${i + j}.jpg`)
        const where = partAt(lengths, at)
        const p = parts[where.i]
        try {
          await runFfmpeg(['-ss', String(where.at), ...authArgs(p.auth), '-i', p.url, '-frames:v', '1', '-vf', `scale=${width}:-2`, '-q:v', width > 480 ? '2' : '5', '-y', out], 60_000, 'frame')
          if (fs.existsSync(out)) frames.push({ at, jpg: fs.readFileSync(out).toString('base64') })
        } catch { /* a frame that would not come is left out */ }
      }))
    }
    frames.sort((a, b) => a.at - b.at)
    return res.json({
      duration: Math.round(duration * 100) / 100, width: info.w, height: info.h, hasAudio: infos.every((x) => x.hasAudio), frames,
      parts: infos.map((x) => ({ duration: Math.round(x.duration * 100) / 100, width: x.w, height: x.h, hasAudio: x.hasAudio })),
    })
  } catch (e) {
    return res.status(502).json({ error: String((e && e.message) || e).slice(0, 300) })
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

// POST /filmed — when each clip was filmed, from the file itself, for pairing
// a batch of talking takes with their B-roll whatever the files are called
// and whenever they reached Drive. Body: { items: [{ url, auth? }] } (60 at
// most). Reads only the file's header. Answers { times: [ISO or null] }.
function ffprobeTags(input, auth = null) {
  return new Promise((resolve) => {
    execFile('ffprobe', ['-v', 'error', ...authArgs(auth), '-show_entries', 'format_tags', '-of', 'json', input],
      { timeout: 30_000, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024 }, (err, stdout) => {
        if (err) return resolve(null)
        try { resolve((JSON.parse(String(stdout)).format || {}).tags || {}) } catch { resolve(null) }
      })
  })
}
app.post('/filmed', async (req, res) => {
  if (SECRET && req.get('x-ingest-secret') !== SECRET) return res.status(401).json({ error: 'unauthorized' })
  const items = (Array.isArray(req.body?.items) ? req.body.items : []).slice(0, 60)
  const times = new Array(items.length).fill(null)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      const url = String(items[i]?.url || '').trim()
      if (!/^https:\/\//i.test(url)) continue
      try {
        await assertPublicHttpUrl(url)
        times[i] = filmedAtFrom(await ffprobeTags(url, driveAuth(url, items[i]?.auth)))
      } catch { /* not known: paired another way */ }
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, items.length) }, worker))
  return res.json({ times })
})

// POST /render-edit — the edit, in the background (one at a time, with every
// other render). Body: { mainUrl | mainParts: [{ url, auth? }],
//   brollUrl? | brollParts?, userId, job, callbackUrl,
//   segments, inserts?, zooms?, color?, formats, cropX?,
//   logo?: { url, position, widthPct }, title?: { url, position, startSec, endSec, widthPct },
//   words? (captions on vertical, on the finished timeline) }
// Posts { job, ok, outputs: { wide?|vertical?: { url, seconds } }, ... } back.
/** A take downloaded: one file, or several joined into one video in order
 *  (join-takes joinFiles). */
async function fetchTake(parts, dir, name, what, onPct) {
  if (parts.length === 1) {
    const file = path.join(dir, `${name}.mp4`)
    await assertPublicHttpUrl(parts[0].url)
    await downloadLarge(parts[0].url, file, 15 * 60_000, parts[0].auth, onPct)
    return file
  }
  const files = []
  for (const [i, p] of parts.entries()) {
    const f = path.join(dir, `${name}-file${i}.mov`)
    await assertPublicHttpUrl(p.url)
    await downloadLarge(p.url, f, 15 * 60_000, p.auth, (x) => onPct(Math.floor((i * 100 + x) / parts.length) / 2))
    files.push(f)
  }
  return (await joinFiles({ files, dir, name, what, tone: await canToneMap(), threads: EDIT_THREADS, onPct: (x) => onPct(50 + Math.floor(x / 2)) })).file
}

/** A voiceover's sound: each file's sound (a voice memo, or a video whose
 *  sound is used), joined in order on the same timeline /stream-audio gave
 *  the transcript (joinedAudioGraph, each file exactly its length). */
async function fetchVoice(parts, dir, onPct) {
  const wavs = [], lengths = []
  for (const [i, p] of parts.entries()) {
    const f = path.join(dir, `voice-file${i}`)
    await assertPublicHttpUrl(p.url)
    await downloadLarge(p.url, f, 15 * 60_000, p.auth, (x) => onPct(Math.floor((i * 100 + x) / parts.length)))
    const fi = await ffprobeInfo(f)
    const which = parts.length > 1 ? `Voice file ${i + 1} of ${parts.length}` : 'The voice file'
    if (!fi || !fi.duration) throw new Error(`${which} could not be opened.`)
    if (!fi.hasAudio) throw new Error(`${which} has no sound in it.`)
    const w = path.join(dir, `voice${i}.wav`)
    await runFfmpeg(['-i', f, '-vn', '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', '-y', w], 5 * 60_000, 'the voice')
    try { fs.unlinkSync(f) } catch { /* ignore */ }
    wavs.push(w); lengths.push(fi.duration)
  }
  if (wavs.length === 1) return wavs[0]
  const out = path.join(dir, 'voice.wav')
  await runFfmpeg([...wavs.flatMap((w) => ['-i', w]), '-filter_complex', joinedAudioGraph(lengths, 48000), '-map', '[a]', '-c:a', 'pcm_s16le', '-y', out], 5 * 60_000, 'the joined voice')
  for (const w of wavs) { try { fs.unlinkSync(w) } catch { /* ignore */ } }
  return out
}

/** The music bed, downloaded and checked: a file with sound, or why not.
 *  Never stops the video: without it, the video is made and says so. */
async function fetchMusic(spec, dir) {
  const url = String((spec && spec.url) || '')
  if (!/^https:\/\//i.test(url)) return { ok: false, why: 'no music file was given' }
  try {
    const ext = (/\.(mp3|wav|m4a|aac|ogg)(?:\?|$)/i.exec(url) || [])[1] || 'audio'
    const f = path.join(dir, `music.${ext.toLowerCase()}`)
    await assertPublicHttpUrl(url)
    await downloadToFile(url, f)
    const mi = await ffprobeInfo(f)
    if (!mi || !mi.hasAudio || !(mi.duration > 0.5)) return { ok: false, why: 'the music file has no sound in it' }
    return { ok: true, file: f, seconds: mi.duration }
  } catch (e) {
    return { ok: false, why: `the music file could not be downloaded (${String((e && e.message) || e).slice(0, 120)})` }
  }
}

async function renderEditJob(body, report = () => {}) {
  const bad = (msg) => Object.assign(new Error(msg), { status: 400 })
  const userId = String(body.userId || '').trim() || 'ingest'
  // One file each, or several joined in order (mainParts, brollParts).
  const mainParts = takeParts(body.mainParts, String(body.mainUrl || '').trim(), body.mainAuth)
  if (!mainParts) throw bad('bad source')
  const brollParts = takeParts(body.brollParts, String(body.brollUrl || '').trim(), body.brollAuth)
  const formats = (Array.isArray(body.formats) ? body.formats : []).filter((f) => f === 'wide' || f === 'vertical')
  if (!formats.length) throw bad('no format')
  // A VOICEOVER VIDEO (the Video Builder): the take is the voice, and the
  // B-roll clips are the whole picture, vertical only.
  const voiceover = !!(body.voiceover && typeof body.voiceover === 'object')
  const voClips = voiceover ? takeParts(body.voiceover.clips) : null
  if (voiceover && !voClips) throw bad('A voiceover video needs at least one B-roll clip.')
  if (voiceover && (formats.length !== 1 || formats[0] !== 'vertical')) throw bad('A voiceover video is vertical only.')
  // A VIDEO BUILDER CLIP (clip first): one hook, body or CTA, made once and
  // joined to others by /assemble-edit. Vertical only.
  const clip = body.clip === true && formats.length === 1 && formats[0] === 'vertical'
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'edit-'))
  try {
    report('download', 0)
    let main, info
    if (voiceover) {
      main = await fetchVoice(mainParts, dir, (p) => report('download', p))
      const vi = await ffprobeInfo(main)
      if (!vi || !vi.hasAudio || !vi.duration) throw new Error('The voiceover could not be heard.')
      // Its picture is made from the B-roll at 1080x1920 below.
      info = { w: 1080, h: 1920, duration: vi.duration, hasAudio: true, transfer: '', channels: 1 }
    } else {
      main = await fetchTake(mainParts, dir, 'main', 'talking take', (p) => report('download', p))
      info = await ffprobeInfo(main)
      if (!info || !info.w) throw new Error('The review take could not be read as a video.')
    }
    if (info.duration > EDIT_MAX_SOURCE_SEC) throw new Error(`The review take is ${Math.round(info.duration / 60)} minutes; the editor takes up to ${EDIT_MAX_SOURCE_SEC / 60}.`)
    const snapped = snapSegments(body.segments, info.duration)
    if (!snapped) throw bad('nothing to keep')
    const seconds = editSeconds(snapped)
    if (seconds > EDIT_MAX_OUTPUT_SEC) throw new Error(`The edit is ${Math.round(seconds / 60)} minutes; the editor makes up to ${EDIT_MAX_OUTPUT_SEC / 60}.`)
    const m = masterSize(info.w, info.h, formats.includes('vertical'))
    // A server whose ffmpeg cannot convert HDR makes the video as it is.
    const hdrFallback = !(await canToneMap())

    const inputs = ['-i', main]
    let next = 1
    // B-roll: each moment cut from the take in turn, then joined into one
    // track in the order it is used, so the one pass reads it straight through.
    let track = null, inserts = [], brollSec = 0
    // THE VOICEOVER'S PICTURE: its B-roll clips taking turns over the cut
    // voice (voiceoverShots), each shot cut to its frames, then joined.
    let picture = null, pictureJumps = []
    const vo = { shots: 0, clips: 0, of: voClips ? voClips.length : 0, matched: 0 }
    if (voiceover) {
      report('broll', 0)
      const clips = []
      for (const [i, p] of voClips.entries()) {
        const f = path.join(dir, `clip${i}.mp4`)
        await assertPublicHttpUrl(p.url)
        await downloadLarge(p.url, f, 15 * 60_000, p.auth, (x) => report('broll', Math.floor((i * 100 + x) / voClips.length)))
        clips.push({ file: f, info: await ffprobeInfo(f) })
      }
      const frames = snapped.reduce((n, s) => n + (s.kb - s.ka), 0)
      // Two frames short of each clip's end, so a shot never runs past it.
      const usable = clips.map((c) => (c.info && c.info.w && c.info.duration ? Math.max(0, Math.floor(c.info.duration * EDIT_FPS) - 2) : 0))
      // Matched to what is said when MVP sent its plan (voiceoverPlanned); else the clips take turns.
      const plan = Array.isArray(body.voiceover.plan) ? body.voiceover.plan.slice(0, 200) : []
      const shots = plan.length ? voiceoverPlanned(frames, usable, plan, outputJoins(snapped)) : voiceoverShots(frames, usable, outputJoins(snapped))
      vo.matched = plan.length
      if (!shots) throw new Error('None of the B-roll clips could be used: each one needs to be a video at least half a second long.')
      const list = []
      for (let i = 0; i < shots.length; i++) {
        report('cut', Math.floor((i / shots.length) * 100))
        const sh = shots[i], c = clips[sh.clip]
        const piece = path.join(dir, `shot${i}.mp4`)
        const cHdr = hdrFallback ? null : hdrChain(c.info && c.info.transfer)
        if (sh.split && clips[sh.split.clip]) {
          const b = clips[sh.split.clip]
          await runFfmpeg(splitShotArgs({ top: { file: c.file, from: Math.round((sh.from / EDIT_FPS) * 1000) / 1000, hdr: cHdr }, bottom: { file: b.file, from: Math.round((sh.split.from / EDIT_FPS) * 1000) / 1000, hdr: hdrFallback ? null : hdrChain(b.info && b.info.transfer) }, frames: sh.frames, w: m.w, h: m.h, labels: Array.isArray(body.voiceover.splitLabels) ? body.voiceover.splitLabels : undefined, labelStyle: typeof body.voiceover.labelStyle === 'string' ? body.voiceover.labelStyle : undefined, threads: EDIT_THREADS, out: piece }), 5 * 60_000, 'a split screen shot')
          list.push(`file '${piece}'`)
          continue
        }
        await runFfmpeg(['-ss', String(Math.round((sh.from / EDIT_FPS) * 1000) / 1000), '-i', c.file, '-an',
          '-vf', `setpts=(PTS-STARTPTS)/${sh.speed || 1},fps=${EDIT_FPS},scale=${m.w}:${m.h}:force_original_aspect_ratio=increase,crop=${m.w}:${m.h},setsar=1${cHdr ? `,${cHdr}` : ''}`,
          '-frames:v', String(sh.frames),
          '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', '-pix_fmt', 'yuv420p', '-x264-params', 'bframes=0:ref=1',
          '-threads', EDIT_THREADS, '-y', piece], 5 * 60_000, 'a B-roll shot')
        list.push(`file '${piece}'`)
      }
      fs.writeFileSync(path.join(dir, 'shots.txt'), list.join('\n'))
      await runFfmpeg(['-f', 'concat', '-safe', '0', '-i', path.join(dir, 'shots.txt'), '-c', 'copy', '-y', path.join(dir, 'picture.mp4')], 5 * 60_000, 'the B-roll picture')
      for (const c of clips) { try { fs.unlinkSync(c.file) } catch { /* ignore */ } }
      inputs.push('-i', path.join(dir, 'picture.mp4'))
      picture = next++
      vo.shots = shots.length
      vo.clips = new Set(shots.map((x) => x.clip)).size
      pictureJumps = sameTakeJumps(shots)
    }
    if (!voiceover && brollParts && Array.isArray(body.inserts) && body.inserts.length) {
      report('broll', 0)
      const broll = await fetchTake(brollParts, dir, 'broll', 'B-roll', (p) => report('broll', p))
      const bi = await ffprobeInfo(broll)
      brollSec = bi ? bi.duration : 0
      inserts = cleanInserts(body.inserts, seconds, brollSec)
      if (inserts.length) {
        const list = []
        for (let i = 0; i < inserts.length; i++) {
          report('cut', Math.floor((i / inserts.length) * 100))
          const piece = path.join(dir, `piece${i}.mp4`)
          const bHdr = hdrFallback ? null : hdrChain(bi && bi.transfer)
          await runFfmpeg(['-ss', String(inserts[i].from), '-i', broll, '-an',
            '-vf', `setpts=PTS-STARTPTS,fps=${EDIT_FPS},scale=${m.w}:${m.h}:force_original_aspect_ratio=increase,crop=${m.w}:${m.h},setsar=1${bHdr ? `,${bHdr}` : ''}`,
            '-frames:v', String(Math.round(inserts[i].len * EDIT_FPS)),
            '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', '-pix_fmt', 'yuv420p', '-x264-params', 'bframes=0:ref=1',
            '-threads', EDIT_THREADS, '-y', piece], 5 * 60_000, 'B-roll')
          list.push(`file '${piece}'`)
        }
        fs.writeFileSync(path.join(dir, 'pieces.txt'), list.join('\n'))
        await runFfmpeg(['-f', 'concat', '-safe', '0', '-i', path.join(dir, 'pieces.txt'), '-c', 'copy', '-y', path.join(dir, 'track.mp4')], 5 * 60_000, 'B-roll track')
        inputs.push('-i', path.join(dir, 'track.mp4'))
        track = next++
      }
      try { fs.unlinkSync(broll) } catch { /* ignore */ }
    }
    // THE LOOK KIT (kit-render.js): its titles, end cue, fine print and
    // captions, drawn by Chromium as one see-through track the video's
    // length. Drawn first, so the pictures MVP sent only in case it could not
    // be (kitAlt: the old title and end cue) are not fetched when it was.
    let kit = null, kitSaid = null
    const kitPlan = formats.includes('vertical') ? kitOf(body.kit, seconds) : null
    if (kitPlan) {
      report('look', 0)
      try {
        const tr = await renderKitTrack({ plan: kitPlan, seconds, dir, onPct: (p) => report('look', p) })
        inputs.push('-i', tr.file)
        kit = { input: next++ }
        kitSaid = { drawn: true, frames: tr.frames, pictures: tr.drawn, seconds: Math.round(tr.ms / 100) / 10, captions: !!kitPlan.captions, titles: (kitPlan.titles || []).length, cue: !!kitPlan.cta, finePrint: !!kitPlan.disclaimer, season: seasonSaid(kitPlan) }
      } catch (e) {
        console.error('[render-edit] look kit left out', e && e.message)
        kitSaid = { missed: String((e && e.message) || e).slice(0, 200) }
      }
    }
    const png = async (spec, name) => {
      if (!spec || !/^https:\/\//i.test(String(spec.url || ''))) return null
      // Sent only in case the look kit could not be drawn.
      if (kit && spec.kitAlt === true) return null
      const file = path.join(dir, `${name}.png`)
      await assertPublicHttpUrl(spec.url)
      await downloadToFile(spec.url, file)
      const wh = await ffprobeWH(file)
      inputs.push('-i', file)
      return { ...spec, input: next++, w: wh ? wh.w : 1, h: wh ? wh.h : 1 }
    }
    const logo = await png(body.logo, 'logo')
    const title = await png(body.title, 'title')
    // The creator's own pictures (PNGs, up to four), then the product's titles.
    const pictures = []
    for (const [i, p] of (Array.isArray(body.pictures) ? body.pictures : []).slice(0, EDIT_MAX_PICTURES).entries()) {
      const got = await png(p, `picture${i}`)
      if (got) pictures.push(got)
    }
    // THE MUSIC BED, looped under the whole video; one that cannot be used
    // is left out and said, never a reason to stop the video.
    let music = null, musicSaid = null
    if (body.music && typeof body.music === 'object') {
      const got = await fetchMusic(body.music, dir)
      if (got.ok) {
        inputs.push('-stream_loop', '-1', '-i', got.file)
        // Fitted to the video by tempo when asked and when a small change does it.
        const voSec = Array.isArray(body.segments) ? body.segments.reduce((t, s) => t + Math.max(0, Number(s[1]) - Number(s[0])), 0) : 0
        const tempo = body.music.fit === true ? musicTempo(got.seconds, voSec + 1.4) : null
        music = { input: next++, volume: musicVolume(body.music.volume), tempo }
      } else musicSaid = `left out: ${got.why}`
    }
    let ass = null
    // The kit's captions, when it drew them, instead of the subtitle engine's.
    if (formats.includes('vertical') && Array.isArray(body.words) && body.words.length && !(kit && kitPlan.captions)) {
      ass = path.join(dir, 'captions.ass')
      // The caption look picked for this video (render-filters LOOKS), when one was.
      fs.writeFileSync(ass, buildAss(body.words, { style: typeof body.captionStyle === 'string' ? body.captionStyle : undefined, brandColor: typeof body.captionColor === 'string' ? body.captionColor : undefined }))
    }
    const graphArgs = {
      segments: body.segments, srcW: info.w, srcH: info.h, hasAudio: info.hasAudio, transfer: hdrFallback ? '' : info.transfer, formats, cropX: body.cropX,
      inserts, brollSec, track, zooms: body.zooms, holds: body.holds, color: body.color === true, grade: typeof body.grade === 'string' ? body.grade : undefined, logo, title, pictures, ass, kit, music, picture, channels: info.channels,
      // Smooth cuts, when asked: the take's cuts and its joined lines, or a voiceover's jumps inside one clip.
      smooth: body.smoothCuts === true, jumps: Array.isArray(body.jumps) ? body.jumps.map(Number).filter(Number.isFinite).slice(0, 400) : [], pictureJumps,
      // A Video Builder clip (clip first): ready to be joined to others.
      stereo: clip, edgeFade: clip,
    }
    const built = buildEditGraph(graphArgs)
    fs.writeFileSync(path.join(dir, 'graph.txt'), built.graph)
    const outArgs = []
    const files = {}
    for (const f of built.formats) {
      files[f] = path.join(dir, `out-${f}.mp4`)
      outArgs.push('-map', `[${built.outputs[f].v}]`, '-map', `[${built.outputs[f].a}]`,
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-threads', EDIT_THREADS,
        '-x264-params', 'rc-lookahead=10:sync-lookahead=0', ...(clip ? CLIP_VIDEO_ARGS : []),
        '-c:a', 'aac', '-b:a', '160k', ...(clip ? ['-ar', '48000', '-ac', '2'] : []), '-movflags', '+faststart', '-y', files[f])
    }
    report('make', 0)
    await runFfmpegProgress([...inputs, '-filter_complex_script', path.join(dir, 'graph.txt'), ...outArgs], 45 * 60_000, 'edit', built.seconds, (p) => report('make', p))
    report('save', 0)
    const stamp = Date.now()
    const outputs = {}
    for (const f of built.formats) {
      if (!fs.existsSync(files[f])) throw new Error(`the ${f} version was not made`)
      const key = `${userId}/edit-${stamp}-${f}.mp4`
      await uploadToSupabase(key, files[f])
      outputs[f] = { url: publicUrl(key), seconds: built.seconds }
    }
    // A CLIP'S PICTURE, MEASURED (Seb, 2026-12-02: videos half as long as
    // their clips said, words cut, captions off): a take whose picture stops
    // before its sound makes a clip with less picture than sound, and joining
    // it cuts the sound to the picture. MVP is told how long the picture is.
    let clipPicture = null
    if (clip && files.vertical && fs.existsSync(files.vertical)) {
      const pf = await clipFrames(files.vertical)
      clipPicture = Math.round((pf / EDIT_FPS) * 100) / 100
    }
    // QA ON THE FILE ITSELF (Seb's method, step 10): its loudness and true
    // peak, measured on what was made, never assumed from the settings.
    let qa = null
    if (files.vertical && fs.existsSync(files.vertical)) {
      try {
        const VL = require('./voice-lines')
        const m = VL.loudnormJson(await new Promise((resolve) => execFile('ffmpeg', ['-hide_banner', '-nostats', '-i', files.vertical, '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], { maxBuffer: 1024 * 1024 * 8, timeout: 120_000 }, (_e, _o, se) => resolve(String(se || '')))))
        if (m) qa = { lufs: Math.round(Number(m.input_i) * 10) / 10, truePeak: Math.round(Number(m.input_tp) * 10) / 10 }
      } catch { /* not measured is said by MVP */ }
    }
    // THE QA SHEET: a still at each moment MVP asked for, the 4:5 area drawn.
    if (Array.isArray(body.qaStills) && body.qaStills.length && files.vertical) {
      qa = qa || {}
      try {
        const sheet = path.join(dir, 'qa.jpg')
        await runFfmpeg(qaSheetArgs(files.vertical, body.qaStills.map(Number).filter((t) => t >= 0 && t < built.seconds), sheet), 120_000, 'the QA sheet')
        const key = `${userId}/edit-${stamp}-qa.jpg`
        await uploadToSupabase(key, sheet, 'image/jpeg')
        qa.sheet = publicUrl(key)
        qa.sheetAt = body.qaStills.slice(0, 8)
      } catch { /* a sheet not made is said by MVP */ }
    }
    if (music && music.tempo) qa = { ...(qa || {}), musicTempo: music.tempo }
    // THE FLASH SCAN on the finished file's own cuts.
    if (body.qaStills && files.vertical) {
      try {
        const log = await new Promise((resolve) => execFile('ffmpeg', ['-hide_banner', '-nostats', '-i', files.vertical, '-vf', "select='gt(scene,0.3)',showinfo", '-an', '-f', 'null', '-'], { maxBuffer: 1024 * 1024 * 16, timeout: 180_000 }, (_e, _o, se) => resolve(String(se || ''))))
        qa = { ...(qa || {}), flashScan: flashScan(log, built.seconds) }
      } catch { /* not scanned is said by MVP */ }
    }
    // THE SAME EDIT WITHOUT CAPTIONS (Seb's method, step 10): the titles, the
    // offer and the end cue stay; only the captions are off.
    if (body.alsoClean === true && (ass || (kit && kitPlan.captions)) && built.formats.includes('vertical')) {
      report('make', 99)
      // The kit's track drawn again without its captions; the titles and the end cue stay.
      let cleanKit = null
      if (kit && kitPlan.captions) {
        const rest = { ...kitPlan }
        delete rest.captions
        if (Object.keys(rest).length) {
          const tr = await renderKitTrack({ plan: rest, seconds, dir })
          inputs.push('-i', tr.file)
          cleanKit = { input: next++ }
        }
      }
      const clean = buildEditGraph({ ...graphArgs, ass: null, kit: kit && kitPlan.captions ? cleanKit : kit, formats: ['vertical'] })
      fs.writeFileSync(path.join(dir, 'graph-clean.txt'), clean.graph)
      const cleanFile = path.join(dir, 'out-vertical-clean.mp4')
      const o = clean.outputs.vertical
      await runFfmpegProgress([...inputs, '-filter_complex_script', path.join(dir, 'graph-clean.txt'), '-map', `[${o.v}]`, '-map', `[${o.a}]`,
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-threads', EDIT_THREADS, '-x264-params', 'rc-lookahead=10:sync-lookahead=0',
        '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-y', cleanFile], 45 * 60_000, 'edit without captions', clean.seconds, () => {})
      const key = `${userId}/edit-${stamp}-vertical-clean.mp4`
      await uploadToSupabase(key, cleanFile)
      outputs['vertical-clean'] = { url: publicUrl(key), seconds: clean.seconds }
    }
    return {
      ...(qa ? { qa } : {}),
      ...(clipPicture != null ? { picture: clipPicture } : {}),
      outputs, seconds: built.seconds, formats: built.formats, inserts: built.inserts.length, zooms: built.zooms.length, holds: built.holds.length, master: `${built.master.w}x${built.master.h}`, hdr: built.hdr ? 'converted' : /arib|2084/.test(info.transfer) ? 'not converted' : 'no',
      // How many cuts were really blended (0 when smooth cuts were off or nothing jumped).
      ...(body.smoothCuts === true ? { smoothed: built.smoothed } : {}),
      // What was really done, so MVP never says music or B-roll that is not there.
      ...(body.music ? { music: built.music ? 'mixed' : musicSaid || 'left out' } : {}),
      ...(voiceover ? { voiceover: vo } : {}),
      // THE LOOK KIT as it went: drawn (and what), or left out and why, never assumed.
      ...(kitSaid ? { kit: kitSaid } : {}),
    }
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ }
  }
}

// WHAT THIS SERVER IS WORKING ON (Seb, 2026-10-30: a video "being made" for
// half an hour). The queue lives in memory, so a restart (every deploy) loses
// it without a word. MVP asks here; a video it sent that is not on the list
// was lost, and MVP sends it again instead of waiting for it to go stale.
const BOOT_AT = new Date().toISOString()
// The last results, kept so MVP can collect one it never heard about.
const editDone = new Map()
function rememberDone(id, rec) {
  editDone.delete(id)
  editDone.set(id, rec)
  while (editDone.size > 40) editDone.delete(editDone.keys().next().value)
}
// video id → { at: when taken, stage, pct, since: when the stage began }.
// Stages: wait (in line), download, broll, cut, make, save.
const editJobs = new Map()
const editIdOf = (job) => String(job || '').split('.')[0]
// Other renders in the same line (Clip Factory's long clips), so a video
// waiting behind them says so.
let otherRenders = 0

app.get('/jobs', (req, res) => {
  if (SECRET && req.get('x-ingest-secret') !== SECRET) return res.status(401).json({ error: 'unauthorized' })
  const order = [...editJobs.entries()].sort((a, b) => a[1].at - b[1].at)
  res.json({
    bootAt: BOOT_AT, edits: order.map(([id]) => id), others: otherRenders, done: Object.fromEntries(editDone),
    progress: Object.fromEntries(order.map(([id, j], i) => [id, { stage: j.stage, pct: j.pct, since: new Date(j.since).toISOString(), ahead: order.slice(0, i).length }])),
  })
})

// /render-voiceover is the same job for a voiceover video: MVP sends those
// there, so a server from before them answers 404 and MVP waits for the
// update, instead of this server failing to read a voice file as a video.
app.post(['/render-edit', '/render-voiceover'], async (req, res) => {
  if (SECRET && req.get('x-ingest-secret') !== SECRET) return res.status(401).json({ error: 'unauthorized' })
  const body = req.body || {}
  if (req.path === '/render-voiceover' && !(body.voiceover && typeof body.voiceover === 'object')) return res.status(400).json({ error: 'voiceover clips required' })
  const callbackUrl = String(body.callbackUrl || '')
  if (!/^https:\/\//i.test(callbackUrl)) return res.status(400).json({ error: 'callbackUrl required' })
  const job = String(body.job || '').slice(0, 300)
  const id = editIdOf(job)
  editJobs.set(id, { at: Date.now(), stage: 'wait', pct: null, since: Date.now() })
  const report = (stage, pct) => {
    const j = editJobs.get(id)
    if (!j) return
    if (j.stage !== stage) { j.stage = stage; j.since = Date.now() }
    j.pct = Number.isFinite(pct) ? pct : null
  }
  // How many timed pictures it draws, so the app can say which product
  // titles an older server left out (it said nothing, and drew four).
  // And that it mixes music and makes voiceover videos (an older one said neither).
  res.status(202).json({ accepted: true, pictures: EDIT_MAX_PICTURES, music: true, voiceover: true })
  renderQueue = renderQueue.then(async () => {
    let rec
    try {
      rec = { ok: true, ...(await renderEditJob(body, report)) }
    } catch (e) {
      console.error('[render-edit] failed', e && e.message)
      rec = { ok: false, error: String((e && e.message) || e).slice(0, 400) }
    }
    editJobs.delete(id)
    const cb = await postRenderCallback(callbackUrl, { job, ...rec })
    rememberDone(id, { ...rec, at: new Date().toISOString(), delivered: cb.delivered, callback: cb.status })
  })
})


/** One Video Builder video put together from clips already made. The
 *  pictures are joined as they are when every clip was written the same way
 *  (CLIP_VIDEO_ARGS; else made again, together, at 1080x1920), each exactly
 *  its frames long; the sound is read from each clip and made exactly as
 *  long as its picture (clipsAudioGraph), so picture and sound join at the
 *  same moments and the voice never drifts; then the music under it. The
 *  clips are downloaded once for the whole batch (`files`). */
async function assembleOne(it, clips, files, musics, dir, userId, report) {
  report('download', 0)
  const local = []
  for (const [k, ci] of it.parts.entries()) {
    if (!files.has(ci)) {
      const f = path.join(dir, `clip${ci}.mp4`)
      // Fetched and checked a second time before it is given up on, so a
      // download cut short or a slow check never stops the video; what is
      // wrong is said exactly (clipProblem).
      let got = null
      for (let attempt = 0; attempt < 2 && !(got && !got.error); attempt++) {
        try {
          await assertPublicHttpUrl(clips[ci].url)
          const bytes = await downloadLarge(clips[ci].url, f, 10 * 60_000)
          const info = await ffprobeInfo(f)
          const frames = info ? await clipFrames(f) : 0
          const why = clipProblem(info, frames, bytes)
          got = why ? { error: why } : { file: f, info, frames }
        } catch (e) { got = { error: String((e && e.message) || e).slice(0, 160) } }
      }
      files.set(ci, got)
    }
    const got = files.get(ci)
    if (got.error) throw new Error(`Clip ${k + 1} of this video could not be used: ${got.error}`)
    local.push(got)
    report('download', Math.floor(((k + 1) / it.parts.length) * 100))
  }
  const work = fs.mkdtempSync(path.join(dir, 'item-'))
  try {
    report('make', 10)
    let music = null, musicSaid = null
    if (it.music) {
      if (!musics.has(it.music.url)) musics.set(it.music.url, await fetchMusic(it.music, dir))
      const m = musics.get(it.music.url)
      if (m.ok) music = { file: m.file, volume: it.music.volume }
      else musicSaid = `left out: ${m.why}`
    }
    // The sound effects (lib/sfx) are mixed with the music; what was done is said back.
    const { file: joinedFile, seconds, remade, mixed, smoothed, sfx: sfxSaid, level: levelSaid } = await joinClips({ clips: local, music, sfx: it.sfx && typeof it.sfx === 'object' ? it.sfx : null, level: it.level === true, work, threads: EDIT_THREADS, smooth: it.smooth === true, onPct: (p) => report('make', p) })
    // THE VIDEO'S OWN LOOK (Seb, 2026-12-01): the clips are made once without
    // captions or titles, so each video of a set wears its own look, drawn
    // here over the joined video: its grade, then the kit's track; its
    // captions from the subtitle engine when the kit could not draw them.
    let out = joinedFile, lookSaid = null
    const plan = kitOf(it.kit, seconds)
    const words = Array.isArray(it.words) ? it.words : []
    // What the director chose that moves the picture: black and white until the turning word, punches on words.
    const moves = cleanMoves(it.moves, seconds)
    if (plan || it.grade || words.length || moves) {
      report('look', 0)
      let kitFile = null, kitSaid = null
      if (plan) {
        try {
          const prod = await localProducts(plan, work)
          const tr = await renderKitTrack({ plan, seconds, dir: work, onPct: (p) => report('look', p) })
          kitFile = tr.file
          // The pop-outs as drawn: asked, drawn (their pictures loaded), and why any was not.
          const products = prod ? { asked: prod.asked, drawn: tr.products || 0, missed: [...prod.missed, ...(prod.asked - prod.missed.length > (tr.products || 0) ? ['its picture would not open'] : [])] } : null
          kitSaid = { drawn: true, frames: tr.frames, pictures: tr.drawn, seconds: Math.round(tr.ms / 100) / 10, captions: !!plan.captions, titles: (plan.titles || []).length, cue: !!plan.cta, finePrint: !!plan.disclaimer, season: seasonSaid(plan), ...(products ? { products } : {}) }
        } catch (e) {
          console.error('[assemble-edit] look kit left out', e && e.message)
          kitSaid = { missed: String((e && e.message) || e).slice(0, 200) }
        }
      }
      let ass = null
      if (words.length && !(kitFile && plan.captions)) {
        ass = path.join(work, 'captions.ass')
        fs.writeFileSync(ass, buildAss(words, { style: typeof it.captionStyle === 'string' ? it.captionStyle : undefined }))
      }
      const pass = lookPassGraph({ grade: it.grade, kit: !!kitFile, ass, moves })
      if (pass) {
        const looked = path.join(work, 'look.mp4')
        await runFfmpeg(['-i', joinedFile, ...(kitFile ? ['-i', kitFile] : []), '-filter_complex', pass.graph, '-map', `[${pass.v}]`, '-map', '0:a?',
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-threads', EDIT_THREADS, ...CLIP_VIDEO_ARGS,
          '-c:a', 'copy', '-movflags', '+faststart', '-y', looked], 20 * 60_000, 'the look')
        out = looked
      }
      lookSaid = { ...(kitSaid ? { kit: kitSaid } : {}), ...(it.grade ? { grade: it.grade } : {}), captions: kitFile && plan.captions ? 'kit' : ass ? 'subtitles' : 'none', ...(moves ? { moves: { mono: moves.mono ? moves.mono.until : null, punches: moves.punches.map((p) => p.at) } } : {}) }
    }
    // THE STILLS SHEET (editing with intent, section 12: "one frame 0.7 s into each treatment"), the 4:5 area drawn.
    let qa = null
    const at = (Array.isArray(it.qaStills) ? it.qaStills : []).map(Number).filter((t) => Number.isFinite(t) && t >= 0 && t < seconds).slice(0, 8)
    if (at.length) {
      try {
        const sheet = path.join(work, 'qa.jpg')
        await runFfmpeg(qaSheetArgs(out, at, sheet), 120_000, 'the stills sheet')
        const qkey = `${userId}/edit-${Date.now()}-${require('crypto').randomUUID().slice(0, 8)}-qa.jpg`
        await uploadToSupabase(qkey, sheet, 'image/jpeg')
        qa = { sheet: publicUrl(qkey), sheetAt: at }
      } catch (e) { qa = { sheetMissed: String((e && e.message) || e).slice(0, 160) } }
    }
    report('save', 0)
    const key = `${userId}/edit-${Date.now()}-${require('crypto').randomUUID().slice(0, 8)}-vertical.mp4`
    await uploadToSupabase(key, out)
    return {
      ...(lookSaid ? { look: lookSaid } : {}),
      ...(qa ? { qa } : {}),
      outputs: { vertical: { url: publicUrl(key), seconds } }, seconds, formats: ['vertical'],
      assembled: it.parts.length, joined: remade ? 'made the same first' : 'as they are',
      ...(it.smooth === true ? { smoothed } : {}),
      ...(it.music ? { music: mixed ? 'mixed' : musicSaid || 'left out' } : {}),
      ...(it.sfx ? { sfx: sfxSaid || { left: 'the video server did not mix them' } } : {}),
      ...(it.level === true ? { level: levelSaid || { left: 'the video server did not level it' } } : {}),
    }
  } finally {
    try { fs.rmSync(work, { recursive: true, force: true }) } catch { /* ignore */ }
  }
}

// POST /assemble-edit — Video Builder videos put together from clips already
// made (clip first; Seb, 2026-11-27: "so we can render faster"). Body:
//   { userId, callbackUrl, clips: [{ url }], items: [{ job, parts: [clip index], music?: { url, volume } }] }
// Each clip is downloaded once for the batch; each item is posted back on
// its own as it is done, the way /render-edit posts one, and listed on /jobs.
app.post('/assemble-edit', async (req, res) => {
  if (SECRET && req.get('x-ingest-secret') !== SECRET) return res.status(401).json({ error: 'unauthorized' })
  const body = req.body || {}
  const callbackUrl = String(body.callbackUrl || '')
  if (!/^https:\/\//i.test(callbackUrl)) return res.status(400).json({ error: 'callbackUrl required' })
  const userId = String(body.userId || '').trim() || 'ingest'
  const clips = (Array.isArray(body.clips) ? body.clips : []).slice(0, 80).map((c) => ({ url: String((c && c.url) || '').trim() }))
  if (!clips.length || !clips.every((c) => /^https:\/\//i.test(c.url))) return res.status(400).json({ error: 'clips required' })
  const items = (Array.isArray(body.items) ? body.items : []).slice(0, 80).map((it) => ({
    job: String((it && it.job) || '').slice(0, 300),
    parts: (Array.isArray(it && it.parts) ? it.parts : []).map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i < clips.length).slice(0, 8),
    music: it && it.music && typeof it.music === 'object' && /^https:\/\//i.test(String(it.music.url || '')) ? { url: String(it.music.url), volume: it.music.volume } : null,
    // ITS OWN LOOK (the look kit): the kit's plan, the grade, and the words for captions the clips were made without.
    kit: it && it.kit && typeof it.kit === 'object' ? it.kit : null,
    grade: it && typeof it.grade === 'string' ? it.grade.slice(0, 20) : null,
    words: Array.isArray(it && it.words) ? it.words.slice(0, 4000) : [],
    captionStyle: it && typeof it.captionStyle === 'string' ? it.captionStyle.slice(0, 40) : null,
    // EDITING WITH INTENT: the grade split and punch zooms (edit-filters cleanMoves, kept to what can be drawn).
    moves: it && it.moves && typeof it.moves === 'object' ? it.moves : null,
    // The seconds of the stills sheet (one frame 0.7 s into each title MVP's editor placed).
    qaStills: Array.isArray(it && it.qaStills) ? it.qaStills.slice(0, 8) : [],
    // THE JOIN'S OWN ASKS: cuts blended smooth (2026-12-07), sound effects under the voice and the voice
    // levelled (2026-12-10). Kept here, or assembleOne never sees them: until 2026-12-11 this list left
    // all three out, so no video was blended, given its sound effects or levelled, and each said so.
    smooth: !!(it && it.smooth === true),
    sfx: it && it.sfx && typeof it.sfx === 'object' && !Array.isArray(it.sfx) ? it.sfx : null,
    level: !!(it && it.level === true),
  })).filter((it) => it.job && it.parts.length)
  if (!items.length) return res.status(400).json({ error: 'items required' })
  for (const it of items) editJobs.set(editIdOf(it.job), { at: Date.now(), stage: 'wait', pct: null, since: Date.now() })
  res.status(202).json({ accepted: true, items: items.length, music: true, look: true, moves: true, smooth: true, sfx: true, level: true })
  renderQueue = renderQueue.then(async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'assemble-'))
    const files = new Map(), musics = new Map()
    try {
      for (const it of items) {
        const id = editIdOf(it.job)
        const report = (stage, pct) => {
          const j = editJobs.get(id)
          if (!j) return
          if (j.stage !== stage) { j.stage = stage; j.since = Date.now() }
          j.pct = Number.isFinite(pct) ? pct : null
        }
        let rec
        try {
          rec = { ok: true, ...(await assembleOne(it, clips, files, musics, dir, userId, report)) }
        } catch (e) {
          console.error('[assemble-edit] failed', e && e.message)
          rec = { ok: false, error: String((e && e.message) || e).slice(0, 400) }
        }
        editJobs.delete(id)
        const cb = await postRenderCallback(callbackUrl, { job: it.job, ...rec })
        rememberDone(id, { ...rec, at: new Date().toISOString(), delivered: cb.delivered, callback: cb.status })
      }
    } finally {
      for (const it of items) editJobs.delete(editIdOf(it.job))
      try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ }
    }
  })
})

// POST /cut-audio — one voiceover recording cut into its parts (Seb,
// 2026-11-28: "send everything at once in one file where I just say all the
// hooks, all the bodies, and all the CTAs, and let MVP do the rest"). MVP
// finds where each part is said (lib/voice-split) and sends the times; each
// part comes back as its own sound file in the creator's folder, named
// source-edit- like any take, so the raw clean-up removes it in time.
//   body: { url, auth?, userId, cuts: [{ id, start, end }] }  ->  { duration, cuts: [{ id, url, seconds, bytes }] }
// THE STILLS BEFORE THE RENDER (Seb's method, step 8: "Make a still at every
// title and at the CTA, and look at them. It took three rounds of stills to
// get right"). Each still is the frame the render will show at that moment,
// made from the same pieces the same way (stillSources, stillGraph): the shot
// of the plan, the grade, every title on screen then, the captions. Only the
// frames are read from the clips (seeked, not downloaded), so a round takes
// seconds, not a render. Returns the sheet of them, the 4:5 area drawn.
app.post('/stills', async (req, res) => {
  if (SECRET && req.get('x-ingest-secret') !== SECRET) return res.status(401).json({ error: 'unauthorized' })
  const body = req.body || {}
  const userId = String(body.userId || '').trim() || 'ingest'
  const times = (Array.isArray(body.times) ? body.times : []).map(Number).filter((t) => Number.isFinite(t) && t >= 0).slice(0, 8)
  if (!times.length) return res.status(400).json({ error: 'no moments' })
  const duration = Number(body.duration)
  const snapped = snapSegments(body.segments, Number.isFinite(duration) && duration > 0 ? duration : undefined)
  if (!snapped) return res.status(400).json({ error: 'nothing to keep' })
  const seconds = editSeconds(snapped)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stills-'))
  try {
    const tone = await canToneMap()
    const vo = body.voiceover && typeof body.voiceover === 'object' ? body.voiceover : null
    let clips = [], main = null, broll = null, sources
    if (vo) {
      const parts = takeParts(vo.clips)
      if (!parts) return res.status(400).json({ error: 'no clips' })
      for (const p of parts) await assertPublicHttpUrl(p.url)
      const infos = await Promise.all(parts.map((p) => ffprobeInfo(p.url, p.auth)))
      clips = parts.map((p, i) => ({ ...p, info: infos[i] }))
      const usable = clips.map((c) => (c.info && c.info.w && c.info.duration ? Math.max(0, Math.floor(c.info.duration * EDIT_FPS) - 2) : 0))
      const frames = snapped.reduce((n, s) => n + (s.kb - s.ka), 0)
      const plan = Array.isArray(vo.plan) ? vo.plan.slice(0, 200) : []
      const shots = plan.length ? voiceoverPlanned(frames, usable, plan, outputJoins(snapped)) : voiceoverShots(frames, usable, outputJoins(snapped))
      if (!shots) return res.status(422).json({ error: 'None of the B-roll clips could be read.' })
      sources = stillSources({ times, shots })
    } else {
      // ONE TAKE OR SEVERAL FILES (takeShape, partFrame): a moment of the take
      // is read from the file it is in, made as the render's join makes it.
      const takeOf = async (parts, what) => {
        for (const p of parts) await assertPublicHttpUrl(p.url)
        const infos = await Promise.all(parts.map((p) => ffprobeInfo(p.url, p.auth)))
        const bad = infos.findIndex((x) => !x || !x.w)
        if (bad >= 0) throw Object.assign(new Error(`${parts.length > 1 ? `File ${bad + 1} of the ${parts.length} in the ${what}` : `The ${what}`} could not be read.`), { status: 422 })
        const shape = takeShape(infos)
        return { parts: parts.map((p, i) => ({ ...p, info: infos[i] })), shape, w: shape.size ? shape.size.w : infos[0].w, h: shape.size ? shape.size.h : infos[0].h, duration: shape.lengths.reduce((a, b) => a + b, 0) }
      }
      const mp = takeParts(body.mainParts, String(body.mainUrl || '').trim(), body.mainAuth)
      if (!mp) return res.status(400).json({ error: 'no take' })
      main = await takeOf(mp, 'take')
      if (main.w > main.h) return res.status(422).json({ error: 'A sideways take is checked on the finished video instead.' })
      const bp = takeParts(body.brollParts, String(body.brollUrl || '').trim(), body.brollAuth)
      if (bp) broll = await takeOf(bp, 'B-roll')
      const inserts = broll && broll.duration ? cleanInserts(body.inserts, seconds, broll.duration) : []
      sources = stillSources({ times, snapped, inserts })
    }
    // THE LOOK KIT at each moment, as the render will draw it (kit-render.js).
    const kitPlan = kitOf(body.kit, seconds)
    let kitStills = null, kitSaid = null
    if (kitPlan) {
      try { kitStills = new Map((await renderKitStills({ plan: kitPlan, times, dir })).map((k) => [k.t, k.file])); kitSaid = { drawn: kitStills.size } }
      catch (e) { kitSaid = { missed: String((e && e.message) || e).slice(0, 200) } }
    }
    // The pictures in the render's order: the creator's, then the logo, then the title.
    const specs = [...(Array.isArray(body.pictures) ? body.pictures : []).slice(0, EDIT_MAX_PICTURES), body.logo, body.title].filter((p) => p && /^https:\/\//i.test(String(p.url || '')) && times.some((t) => shownAt(p, t)) && !(kitStills && p.kitAlt === true))
    const pics = []
    for (const [i, p] of specs.entries()) {
      const file = path.join(dir, `pic${i}.png`)
      try {
        await assertPublicHttpUrl(p.url)
        await downloadToFile(p.url, file)
        const wh = await ffprobeWH(file)
        pics.push({ ...p, file, w: wh ? wh.w : 1, h: wh ? wh.h : 1 })
      } catch { /* a picture that will not load is left off the still, and said */ }
    }
    let ass = null
    if (Array.isArray(body.words) && body.words.length && !(kitStills && kitPlan.captions)) {
      ass = path.join(dir, 'captions.ass')
      fs.writeFileSync(ass, buildAss(body.words, { style: typeof body.captionStyle === 'string' ? body.captionStyle : undefined, brandColor: typeof body.captionColor === 'string' ? body.captionColor : undefined }))
    }
    const zooms = cleanZooms(body.zooms, seconds)
    const made = [], missed = []
    for (const s of sources) {
      const inputs = [], hdr = []
      let split = null, pre = ''
      const from = (f, at) => { inputs.push('-ss', String(Math.max(0, at)), ...authArgs(f.auth), '-i', f.url); hdr.push(tone ? hdrChain(f.info && f.info.transfer) : null) }
      // A moment of a take in one or several files: from the file it is in.
      const fromTake = (take, at) => { const pf = partFrame(take.shape, at); pre = pf.pre; from(take.parts[pf.i], pf.at) }
      if (s.kind === 'clip') {
        if (!clips[s.clip]) { missed.push(s.t); continue }
        from(clips[s.clip], s.from)
        if (s.split && clips[s.split.clip]) { from(clips[s.split.clip], s.split.from); split = { labels: Array.isArray(vo.splitLabels) ? vo.splitLabels : undefined, labelStyle: typeof vo.labelStyle === 'string' ? vo.labelStyle : undefined } }
      } else if (s.kind === 'broll' && broll) fromTake(broll, s.from)
      else fromTake(main, s.from)
      const n = split ? 2 : 1
      const on = pics.filter((p) => shownAt(p, s.t))
      for (const p of on) inputs.push('-i', p.file)
      const overlays = on.map((p, i) => ({ input: n + i, opacity: p.opacity, ...pictureBox(p, 1080, 1920, 'vertical') }))
      // The kit's frame at this moment, over the pictures, the whole frame.
      const kitAt = kitStills && kitStills.get(s.t)
      if (kitAt) { inputs.push('-i', kitAt); overlays.push({ input: n + on.length, x: 0, y: 0, w: 1080, h: 1920 }) }
      const graph = stillGraph({ split, hdr, pre, grade: typeof body.grade === 'string' ? body.grade : undefined, color: body.color === true, zoom: zoomAt(zooms, s.t), overlays, ass, t: s.t })
      const out = path.join(dir, `still${String(made.length).padStart(2, '0')}.png`)
      try {
        await runFfmpeg([...inputs, '-filter_complex', graph, '-map', '[s]', '-frames:v', '1', '-y', out], 60_000, 'a still')
        if (fs.existsSync(out)) made.push(s.t); else missed.push(s.t)
      } catch { missed.push(s.t) }
    }
    if (!made.length) return res.status(502).json({ error: 'No still could be made from these clips.', missed })
    const sheet = path.join(dir, 'stills.jpg')
    await runFfmpeg(stillsSheetArgs(path.join(dir, 'still%02d.png'), made.length, sheet), 60_000, 'the stills sheet')
    const key = `${userId}/edit-stills-${Date.now()}.jpg`
    await uploadToSupabase(key, sheet, 'image/jpeg')
    return res.json({ sheet: publicUrl(key), at: made, missed, pictures: { asked: specs.length, drawn: pics.length }, ...(kitSaid ? { kit: kitSaid } : {}) })
  } catch (e) {
    console.error('[stills] failed', e && e.message)
    return res.status(e && e.status === 422 ? 422 : 502).json({ error: String((e && e.message) || e).slice(0, 300) })
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

app.post('/cut-audio', async (req, res) => {
  if (SECRET && req.get('x-ingest-secret') !== SECRET) return res.status(401).json({ error: 'unauthorized' })
  const url = String(req.body?.url || '').trim()
  const userId = String(req.body?.userId || '').trim() || 'ingest'
  if (!/^https:\/\//i.test(url)) return res.status(400).json({ error: 'bad url' })
  const cuts = (Array.isArray(req.body?.cuts) ? req.body.cuts : []).slice(0, 20)
    .map((c) => ({ id: String((c && c.id) || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 12), start: Number(c && c.start), end: Number(c && c.end) }))
    .filter((c) => c.id && Number.isFinite(c.start) && Number.isFinite(c.end) && c.start >= 0 && c.end - c.start >= 0.3)
  if (!cuts.length) return res.status(400).json({ error: 'no parts to cut' })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cut-'))
  try {
    await assertPublicHttpUrl(url)
    const src = path.join(dir, 'recording')
    await downloadLarge(url, src, 10 * 60_000, driveAuth(url, req.body?.auth))
    const info = await ffprobeInfo(src)
    if (!info || !info.hasAudio || !info.duration) return res.status(422).json({ error: 'The recording has no sound MVP can read.' })
    const out = []
    for (const c of cuts) {
      const start = Math.min(c.start, info.duration)
      const len = Math.max(0.3, Math.min(c.end, info.duration) - start)
      const file = path.join(dir, `${c.id}.m4a`)
      await runFfmpeg(['-ss', start.toFixed(3), '-i', src, '-t', len.toFixed(3), '-vn', '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-y', file], 120_000, `cutting ${c.id}`)
      const key = `${userId}/source-edit-${require('crypto').randomUUID()}.m4a`
      await uploadToSupabase(key, file, 'audio/mp4')
      out.push({ id: c.id, url: publicUrl(key), seconds: Math.round(len * 100) / 100, bytes: fs.statSync(file).size })
    }
    return res.json({ duration: Math.round(info.duration * 100) / 100, cuts: out })
  } catch (e) {
    console.error('[cut-audio] failed', e && e.message)
    return res.status(502).json({ error: String((e && e.message) || e).slice(0, 300) })
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

// POST /voice-lines: each take of one recording measured on the waveform
// (voice-lines.js). MVP sends where the words put each take; this answers
// with the real edges and the silences inside each, the only places a line
// may be cut. Fast: the sound is read once.
//   body: { url, auth?, takes: [{ id, start, end, prevEnd?, nextStart? }] }
//   200  { duration, floor, takes: [{ id, start, end, soundStart, soundEnd, edges, silences }] }
app.post('/voice-lines', async (req, res) => {
  if (SECRET && req.get('x-ingest-secret') !== SECRET) return res.status(401).json({ error: 'unauthorized' })
  const url = String(req.body?.url || '').trim()
  if (!/^https:\/\//i.test(url)) return res.status(400).json({ error: 'bad url' })
  const num = (v) => (v == null || v === '' ? undefined : Number(v))
  const takes = (Array.isArray(req.body?.takes) ? req.body.takes : []).slice(0, 200)
    .map((t) => ({ id: String((t && t.id) || '').replace(/[^A-Za-z0-9_.:-]/g, '').slice(0, 24), start: Number(t && t.start), end: Number(t && t.end), prevEnd: num(t && t.prevEnd), nextStart: num(t && t.nextStart) }))
    .filter((t) => t.id && Number.isFinite(t.start) && Number.isFinite(t.end) && t.start >= 0 && t.end > t.start)
  if (!takes.length) return res.status(400).json({ error: 'no takes to measure' })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lines-'))
  try {
    await assertPublicHttpUrl(url)
    const src = path.join(dir, 'recording')
    await downloadLarge(url, src, 10 * 60_000, driveAuth(url, req.body?.auth))
    const VL = require('./voice-lines')
    const db = VL.windowDb(await VL.pcmOf(src))
    const floor = VL.noiseFloor(db)
    const duration = Math.round(db.length * VL.WIN * 1000) / 1000
    const out = takes.map((t) => { const r = VL.refineTake(db, floor, t, duration); return { id: t.id, ...r, silences: VL.silencesIn(db, floor, r.start, r.end) } })
    return res.json({ duration, floor: Math.round(floor * 10) / 10, takes: out })
  } catch (e) {
    console.error('[voice-lines] failed', e && e.message)
    return res.status(502).json({ error: String((e && e.message) || e).slice(0, 300) })
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

// POST /join-voice: each planned video's voice joined from its takes of one
// recording (voice-lines.js): the gaps MVP sends, 8 ms and 30 ms fades, the
// whole at -19 LUFS, the level measured on the finished file. One file per
// video in the creator's folder, named source-edit- like any take.
//   body: { url, auth?, userId, mixes: [{ id, pieces: [{ start, end, gap }] }] }
//   200  { mixes: [{ id, url, seconds, bytes, offsets, lufs, truePeak }] }
app.post('/join-voice', async (req, res) => {
  if (SECRET && req.get('x-ingest-secret') !== SECRET) return res.status(401).json({ error: 'unauthorized' })
  const url = String(req.body?.url || '').trim()
  const userId = String(req.body?.userId || '').trim() || 'ingest'
  if (!/^https:\/\//i.test(url)) return res.status(400).json({ error: 'bad url' })
  const mixes = (Array.isArray(req.body?.mixes) ? req.body.mixes : []).slice(0, 30)
    .map((m) => ({ id: String((m && m.id) || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 12), pieces: (Array.isArray(m && m.pieces) ? m.pieces : []).slice(0, 30).map((p) => ({ start: Number(p && p.start), end: Number(p && p.end), gap: Number(p && p.gap) || 0 })).filter((p) => Number.isFinite(p.start) && Number.isFinite(p.end) && p.start >= 0 && p.end - p.start >= 0.1 && p.gap >= 0 && p.gap <= 3) }))
    .filter((m) => m.id && m.pieces.length)
  if (!mixes.length) return res.status(400).json({ error: 'no videos to join' })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'joinvoice-'))
  try {
    await assertPublicHttpUrl(url)
    const src = path.join(dir, 'recording')
    await downloadLarge(url, src, 10 * 60_000, driveAuth(url, req.body?.auth))
    const VL = require('./voice-lines')
    const out = []
    for (const m of mixes) {
      const file = path.join(dir, `${m.id}.m4a`)
      const r = await VL.joinVoice({ src, pieces: m.pieces, out: file })
      const key = `${userId}/source-edit-${require('crypto').randomUUID()}.m4a`
      await uploadToSupabase(key, file, 'audio/mp4')
      out.push({ id: m.id, url: publicUrl(key), seconds: r.seconds, bytes: fs.statSync(file).size, offsets: r.offsets, lufs: r.lufs, truePeak: r.truePeak })
    }
    return res.json({ mixes: out })
  } catch (e) {
    console.error('[join-voice] failed', e && e.message)
    return res.status(502).json({ error: String((e && e.message) || e).slice(0, 300) })
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

// POST /clip-intake: one B-roll clip made ready once (clip-intake.js):
// upright 1080x1920, 30 fps, a keyframe every 10 frames, no B-frames, no
// sound, normal colour; then its scene cuts, its shaky stretches (the camera
// moving) and its hands-only stretches (a still camera, hands moving), and
// stills to look at. The ready clip goes in the creator's folder, named
// source-edit- like any take; MVP edits from it.
//   body: { url, auth?, userId, stills? (up to 16) }
//   200  { url, bytes, seconds, source: { w, h, transfer }, scenes, shaky, handsOnly, stills: [{ at, jpg }] }
app.post('/clip-intake', async (req, res) => {
  if (SECRET && req.get('x-ingest-secret') !== SECRET) return res.status(401).json({ error: 'unauthorized' })
  const url = String(req.body?.url || '').trim()
  const userId = String(req.body?.userId || '').trim() || 'ingest'
  const want = Math.max(1, Math.min(16, Math.round(Number(req.body?.stills) || 8)))
  if (!/^https:\/\//i.test(url)) return res.status(400).json({ error: 'bad url' })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'intake-'))
  try {
    await assertPublicHttpUrl(url)
    const src = path.join(dir, 'clip')
    await downloadLarge(url, src, 10 * 60_000, driveAuth(url, req.body?.auth))
    const info = await ffprobeInfo(src)
    if (!info || !info.w || !info.h) return res.status(422).json({ error: 'That clip has no picture MVP can read.' })
    const CI = require('./clip-intake')
    const out = path.join(dir, 'ready.mp4')
    const r = await CI.intakeClip({ src, out, hdr: hdrChain(info.transfer) })
    const stills = []
    for (let i = 0; i < want; i++) {
      const at = Math.round(((i + 0.5) * r.seconds / want) * 100) / 100
      const jpg = path.join(dir, `s${i}.jpg`)
      try {
        await runFfmpeg(['-ss', at.toFixed(2), '-i', out, '-frames:v', '1', '-vf', 'scale=320:-2', '-q:v', '5', '-y', jpg], 30_000, 'a still')
        stills.push({ at, jpg: fs.readFileSync(jpg).toString('base64') })
      } catch { /* a still missed is a still missed */ }
    }
    const key = `${userId}/source-edit-${require('crypto').randomUUID()}.mp4`
    await uploadToSupabase(key, out, 'video/mp4')
    return res.json({ url: publicUrl(key), bytes: fs.statSync(out).size, seconds: r.seconds, source: { w: info.w, h: info.h, transfer: info.transfer || '' }, scenes: r.scenes, shaky: r.shaky, handsOnly: r.handsOnly, stills })
  } catch (e) {
    console.error('[clip-intake] failed', e && e.message)
    return res.status(502).json({ error: String((e && e.message) || e).slice(0, 300) })
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

// POST /join-video: a talking to camera shoot sheet video joined line by
// line from the one long take (voice-lines.js joinTalking), its sound at
// -19 LUFS, measured. One mix per call, so a long set never runs out of time.
//   body: { url, auth?, userId, mixes: [{ id, pieces: [{ start, end }] }] }
//   200  { mixes: [{ id, url, seconds, bytes, offsets, lufs, truePeak }] }
app.post('/join-video', async (req, res) => {
  if (SECRET && req.get('x-ingest-secret') !== SECRET) return res.status(401).json({ error: 'unauthorized' })
  const url = String(req.body?.url || '').trim()
  const userId = String(req.body?.userId || '').trim() || 'ingest'
  if (!/^https:\/\//i.test(url)) return res.status(400).json({ error: 'bad url' })
  const mixes = (Array.isArray(req.body?.mixes) ? req.body.mixes : []).slice(0, 3)
    .map((m) => ({ id: String((m && m.id) || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 12), pieces: (Array.isArray(m && m.pieces) ? m.pieces : []).slice(0, 30).map((p) => ({ start: Number(p && p.start), end: Number(p && p.end) })).filter((p) => Number.isFinite(p.start) && Number.isFinite(p.end) && p.start >= 0 && p.end - p.start >= 0.1) }))
    .filter((m) => m.id && m.pieces.length)
  if (!mixes.length) return res.status(400).json({ error: 'no videos to join' })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jointalk-'))
  try {
    await assertPublicHttpUrl(url)
    const src = path.join(dir, 'take')
    await downloadLarge(url, src, 15 * 60_000, driveAuth(url, req.body?.auth))
    const info = await ffprobeInfo(src)
    if (!info || !info.w || !info.hasAudio) return res.status(422).json({ error: 'That take has no picture or no sound MVP can read.' })
    const VL = require('./voice-lines')
    const out = []
    for (const m of mixes) {
      const file = path.join(dir, `${m.id}.mp4`)
      const r = await VL.joinTalking({ src, pieces: m.pieces, out: file, hdr: hdrChain(info.transfer), dir })
      const key = `${userId}/source-edit-${require('crypto').randomUUID()}.mp4`
      await uploadToSupabase(key, file, 'video/mp4')
      out.push({ id: m.id, url: publicUrl(key), seconds: r.seconds, bytes: fs.statSync(file).size, offsets: r.offsets, ...(r.jumps ? { jumps: r.jumps } : {}), lufs: r.lufs, truePeak: r.truePeak })
    }
    return res.json({ mixes: out })
  } catch (e) {
    console.error('[join-video] failed', e && e.message)
    return res.status(502).json({ error: String((e && e.message) || e).slice(0, 300) })
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

// POST /cut-video — one long talking take cut into its hooks, bodies and CTAs
// (Seb, 2026-11-28: "one long video of me just talking, putting out all these
// hooks and the body of the videos and the CTAs ... and have it properly
// cut"). MVP finds where each part is said (lib/voice-split) and sends the
// times. A long phone video takes minutes to cut, so this runs in the render
// line and posts each part back when done, like /render-edit. Each part is
// re-encoded from its own first frame (never cut on a keyframe that starts
// early), upright as filmed, at most 1080x1920, brought to normal colour when
// filmed in HDR, sound kept; named source-edit- like any take.
//   body: { url, auth?, userId, job, callbackUrl, cuts: [{ id, start, end }] }
//   posts { job, ok, cuts: [{ id, url, seconds, bytes }] } | { job, ok: false, error }
async function cutVideoJob(body) {
  const url = String(body.url || '').trim()
  const userId = String(body.userId || '').trim() || 'ingest'
  const cuts = (Array.isArray(body.cuts) ? body.cuts : []).slice(0, 20)
    .map((c) => ({ id: String((c && c.id) || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 12), start: Number(c && c.start), end: Number(c && c.end) }))
    .filter((c) => c.id && Number.isFinite(c.start) && Number.isFinite(c.end) && c.start >= 0 && c.end - c.start >= 0.3)
  if (!cuts.length) throw new Error('no parts to cut')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cutv-'))
  try {
    await assertPublicHttpUrl(url)
    const src = path.join(dir, 'take')
    await downloadLarge(url, src, 20 * 60_000, driveAuth(url, body.auth))
    const info = await ffprobeInfo(src)
    if (!info || !info.w) throw new Error('The video could not be read as a video.')
    if (!info.hasAudio) throw new Error('The video has no sound, so its parts could not be found.')
    const hdr = (await canToneMap()) ? hdrChain(info.transfer) : null
    const out = []
    for (const c of cuts) {
      const start = Math.min(c.start, info.duration)
      const len = Math.max(0.3, Math.min(c.end, info.duration) - start)
      const file = path.join(dir, `${c.id}.mp4`)
      await runFfmpeg(['-ss', start.toFixed(3), '-i', src, '-t', len.toFixed(3), '-map', '0:v:0', '-map', '0:a:0',
        '-vf', `scale=w=1080:h=1920:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1${hdr ? `,${hdr}` : ',format=yuv420p'}`,
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-threads', EDIT_THREADS,
        '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '48000', '-movflags', '+faststart', '-y', file], 15 * 60_000, `cutting ${c.id}`)
      const key = `${userId}/source-edit-${require('crypto').randomUUID()}.mp4`
      await uploadToSupabase(key, file)
      out.push({ id: c.id, url: publicUrl(key), seconds: Math.round(len * 100) / 100, bytes: fs.statSync(file).size })
      try { fs.unlinkSync(file) } catch { /* ignore */ }
    }
    return { cuts: out, hdr: hdr ? 'converted' : 'no' }
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ }
  }
}
app.post('/cut-video', async (req, res) => {
  if (SECRET && req.get('x-ingest-secret') !== SECRET) return res.status(401).json({ error: 'unauthorized' })
  const body = req.body || {}
  const callbackUrl = String(body.callbackUrl || '')
  if (!/^https:\/\//i.test(callbackUrl)) return res.status(400).json({ error: 'callbackUrl required' })
  if (!/^https:\/\//i.test(String(body.url || ''))) return res.status(400).json({ error: 'bad url' })
  const job = String(body.job || '').slice(0, 300)
  res.status(202).json({ accepted: true })
  otherRenders++
  renderQueue = renderQueue.then(async () => {
    let rec
    try { rec = { ok: true, ...(await cutVideoJob(body)) } } catch (e) {
      console.error('[cut-video] failed', e && e.message)
      rec = { ok: false, error: String((e && e.message) || e).slice(0, 400) }
    }
    otherRenders = Math.max(0, otherRenders - 1)
    await postRenderCallback(callbackUrl, { job, ...rec })
  })
})

// BUILD marker: bump this string when the service code changes so the Railway
// deploy logs unambiguously show which build is actually running (Railway can
// re-run an older commit).
// The commit this container is actually running, from Railway's own injected
// variable, falling back to the other hosts' equivalents.
//
// This was a hand-typed string, 'cta-stickers-2026-08-30', last edited in
// August and reported by /health as `build` ever since. That is worse than no
// field: it looks like deployment information and is not. It sent a reader
// looking for a stale deployment on a service that had auto-deployed from
// GitHub minutes earlier, while the real fault (no cookies loaded) was sitting
// in the next field along.
const BUILD =
  (process.env.RAILWAY_GIT_COMMIT_SHA || process.env.RENDER_GIT_COMMIT || process.env.FLY_MACHINE_VERSION || '')
    .slice(0, 7) || 'unknown'
// Bind the port FIRST so health checks pass immediately, THEN load cookies and
// self-update yt-dlp in the background (they only populate cookiesReady /
// ytDlpVersion, both reported by /health). Previously we awaited a ~120s pip
// update before listening, which could fail a platform health check on a slow
// build and restart-loop the deploy.
app.listen(PORT, () => console.log(`ingest-service listening on :${PORT} [build ${BUILD}] yt-dlp ${ytDlpVersion}`))
Promise.allSettled([loadCookies(), selfUpdateYtDlp()]).catch(() => { /* best-effort */ })
