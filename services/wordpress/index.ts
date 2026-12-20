// WordPress REST API service

import { fetchWithTimeout } from '@/lib/fetch-timeout'
import { assertPublicHttpUrl, safeFetch } from '@/lib/ssrf-guard'
import { WP_USER_AGENT } from '@/lib/wp-user-agent'
import { repairCorruptedBlocks } from '@/lib/repair-blocks'
import { planUpload, extensionFor, withExtension } from '@/lib/image-upload-prep'
import { isStalePostError } from '@/lib/wp-errors'
import { noteAmazonLinks } from '@/lib/amazon-link-note'

export interface WPPost {
  id?: number
  title: string
  content: string
  excerpt?: string
  slug: string
  status: 'draft' | 'publish' | 'pending' | 'private' | 'future'
  /** Scheduled publish time. REQUIRED when status='future'; WordPress
   *  uses its native cron to flip the post from future → publish at
   *  this datetime. ISO 8601 with timezone (e.g. 2026-07-15T14:00:00Z).
   *  Ignored for any other status. */
  date?: string
  categories?: number[]
  tags?: number[]
  featured_media?: number
  comment_status?: 'open' | 'closed'
  ping_status?: 'open' | 'closed'
  /**
   * Registered post meta forwarded to the WP REST API. The MVP plugin
   * registers `mvp_jsonld` / `mvp_meta_description` / `mvp_og_image`
   * (show_in_rest) and the theme renders them in <head>. Only registered
   * keys are accepted by WordPress.
   */
  meta?: Record<string, string>
}

export interface WPPostResponse extends WPPost {
  id: number
  link: string
  date: string
  modified: string
}

export interface WPMediaResponse {
  id: number
  source_url: string
  link: string
}

export interface WPTagResponse {
  id: number
  name: string
  slug: string
}

// Shared across all service instances in a warm process so we don't
// re-POST /wp-login.php on every request (that pattern looks like a
// brute-force attack to WP security plugins and gets the account
// locked → "blog disconnected"). Keyed by siteUrl|username.
const SHARED_NONCE = new Map<string, { cookies: string; nonce: string; expiry: number }>()
// Circuit breaker: after a failed/blocked login we stop hitting
// wp-login.php for this site for a cooldown window and fail fast with
// an actionable message — never hammer the login form.
const LOGIN_BREAKER = new Map<string, number>() // key → cooldown-until ms
const LOGIN_COOLDOWN_MS = 15 * 60 * 1000

/** An HTML body where a WordPress REST call should return JSON is always a
 *  firewall/challenge page (Wordfence, Cloudflare "I'm Under Attack",
 *  LiteSpeed/host interstitial) standing in front of WordPress — never a real
 *  response. Parse defensively so any WP call converts that into the actionable
 *  Connection-Doctor message instead of an opaque "Unexpected token '<'".
 *  The message text is matched by lib/wp-connection-health — keep it in sync. */
function wpBodyLooksHtml(s: string): boolean {
  return s.trim().startsWith('<') || s.toLowerCase().includes('<html')
}
function wpFirewallError(body = ''): Error {
  // SiteGround's Anti-Bot AI answers with a "prove you are human" page
  // (/.well-known/sgcaptcha/). No plugin setting or Site Tools toggle turns it
  // off: only SiteGround support can, so say that instead of a plugin hunt.
  if (body.toLowerCase().includes('sgcaptcha')) {
    return new Error(
      'Your WordPress firewall is SiteGround\'s Anti-Bot captcha: SiteGround is showing MVP a "prove you are human" page, so MVP cannot publish. ' +
      'Only SiteGround support can switch it off for your site. Run the Connection Doctor at /setup/wp-doctor for the message to send them.',
    )
  }
  return new Error(
    'Your WordPress firewall (Wordfence, SG Security, Cloudflare, or similar) is blocking MVP from publishing. ' +
    'Run the Connection Doctor at /setup/wp-doctor — it identifies the exact plugin and gives click-by-click fix steps.',
  )
}
async function parseWpJson<T>(res: Response): Promise<T> {
  const text = await res.text()
  try {
    return JSON.parse(text) as T
  } catch {
    if (wpBodyLooksHtml(text)) throw wpFirewallError(text)
    throw new Error(`WordPress returned a non-JSON response (${res.status}): ${text.slice(0, 200)}`)
  }
}

// ── Write pacing (anti-rate-limit) ──────────────────────────────────────────
// Security plugins (Wordfence et al.) and host WAFs rate-limit bursts of REST
// writes from a single datacenter IP. One publish fires MANY writes back-to-back
// — pre-flight (tag create + delete), tag/category resolves, each media upload,
// the post itself, then meta — all from our one AWS egress IP in ~1–2s. That
// burst reads as a crawler and trips the limiter mid-publish, which surfaces to
// the user as the "firewall is blocking MVP" failure (see Alejandro's Wordfence
// log: two /wp-json hits 182ms apart from 44.201.240.24). We can't allowlist a
// rotating serverless IP, so instead we stop *looking* like a flood: space
// consecutive writes to the same host by a short jittered gap. Keeps us under
// per-window thresholds at a few seconds' cost on an image-heavy publish. Reads
// are never paced, so page loads / previews stay instant.
const WRITE_MIN_GAP_MS = 450
const lastWriteAt = new Map<string, number>() // host → next-allowed write time (ms)

async function paceWrite(host: string): Promise<void> {
  const now = Date.now()
  const prevFireAt = lastWriteAt.get(host) || 0
  const jitter = Math.floor(Math.random() * 250) // de-periodicise so it doesn't look robotic
  // Fire no earlier than one gap after the previous write's slot. Reserve this
  // slot synchronously (before the await) so concurrent writes to the same host
  // queue behind it instead of all firing at once.
  const fireAt = Math.max(now, prevFireAt + WRITE_MIN_GAP_MS + jitter)
  lastWriteAt.set(host, fireAt)
  const wait = fireAt - now
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
}

export class WordPressService {
  private baseUrl: string
  private siteUrl: string
  private authHeader: string
  private apiToken: string
  private username: string
  private password: string
  private nonceCache: { cookies: string; nonce: string; expiry: number } | null = null

  constructor(siteUrl: string, username: string, appPassword: string, apiToken?: string) {
    // The site address is the member's own: never a private address, an IP
    // literal on a private network, or a cloud metadata host (overnight
    // audit, 2026-12-20). A real WordPress site is none of these.
    assertPublicHttpUrl(siteUrl, { allowHttp: true })
    this.siteUrl = siteUrl.replace(/\/$/, '')
    this.baseUrl = `${this.siteUrl}/wp-json/wp/v2`
    const cleanPassword = appPassword.replace(/\s+/g, '')
    const encoded = Buffer.from(`${username}:${cleanPassword}`).toString('base64')
    this.authHeader = `Basic ${encoded}`
    this.apiToken = apiToken || ''
    this.username = username
    this.password = cleanPassword
  }

  // ── Nonce-based auth fallback (for hosts that strip Authorization headers) ──

  private get breakerKey(): string {
    return `${this.siteUrl}|${this.username}`
  }

  private async loginAndGetNonce(): Promise<{ cookies: string; nonce: string }> {
    const key = this.breakerKey
    // 1. Instance cache, then process-shared cache (warm Lambda reuse).
    if (this.nonceCache && Date.now() < this.nonceCache.expiry) {
      return this.nonceCache
    }
    const shared = SHARED_NONCE.get(key)
    if (shared && Date.now() < shared.expiry) {
      this.nonceCache = shared
      return shared
    }
    // 2. Circuit breaker — never hammer wp-login.php. If a recent login
    //    failed/was blocked, fail fast with an actionable message so the
    //    user's brute-force protection can stay ON.
    const cooldownUntil = LOGIN_BREAKER.get(key)
    if (cooldownUntil && Date.now() < cooldownUntil) {
      throw new Error(
        'WordPress writes are failing — your site is rejecting our requests. ' +
        'Run the connection doctor at /setup/wp-doctor — it identifies the exact plugin or firewall blocking us ' +
        '(Wordfence, SG Security, Cloudflare WAF, etc.) and gives you the click-by-click fix. ' +
        'Login attempts paused for 15 minutes to protect your account.',
      )
    }
    // wp-login.php expects the user's actual WP password (or Application
    // Password — both work via the form login). Previous versions of this
    // code fell back to this.apiToken when set; that field has been
    // re-purposed for the v1.0.25+ body-auth proxy secret and is no longer
    // a valid login password, so we always use this.password here.
    const loginPassword = this.password
    const loginBody = new URLSearchParams({
      log: this.username,
      pwd: loginPassword,
      'wp-submit': 'Log In',
      redirect_to: '/wp-admin/',
      testcookie: '1',
    })
    let loginRes: Response
    try {
      loginRes = await fetch(`${this.siteUrl}/wp-login.php`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Cookie: 'wordpress_test_cookie=WP+Cookie+check',
        },
        body: loginBody.toString(),
        redirect: 'manual',
        signal: AbortSignal.timeout(15000),
      })
    } catch (e) {
      LOGIN_BREAKER.set(key, Date.now() + LOGIN_COOLDOWN_MS)
      throw new Error(`Could not reach WordPress sign-in (${e instanceof Error ? e.message : 'network error'}). Login attempts paused to protect your account.`)
    }

    // Use getSetCookie() if available (Node 18.14+) — forEach may merge multiple
    // Set-Cookie headers into one string on some runtimes, losing cookies like
    // wordpress_sec_* which are required for nonce validation.
    let rawCookies: string[]
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if (typeof (loginRes.headers as any).getSetCookie === 'function') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      rawCookies = (loginRes.headers as any).getSetCookie()
    } else {
      rawCookies = []
      loginRes.headers.forEach((val, key) => {
        if (key.toLowerCase() === 'set-cookie') {
          // val may be a comma-joined string of multiple cookies on some runtimes
          rawCookies.push(...val.split(/,(?=\s*\w[^=,]*=)/))
        }
      })
    }

    if (!rawCookies.some(c => c.includes('wordpress_logged_in_'))) {
      // Failed/blocked login — trip the breaker so we don't retry into a
      // brute-force lockout. Surface an actionable message.
      LOGIN_BREAKER.set(key, Date.now() + LOGIN_COOLDOWN_MS)
      throw new Error(
        'WordPress did not accept the connection — your security/brute-force plugin blocked the sign-in OR the saved Application Password is no longer valid. ' +
        'Two paths to fix: 1) Install/update the MVP Affiliate plugin v1.0.20+ on your site (it patches the most common Authorization-header issues). ' +
        '2) Disconnect WordPress in Site & Integrations and reconnect (the one-click flow mints a fresh Application Password). ' +
        'Visit /api/wordpress/debug-write to see exactly which layer is failing. Further attempts paused for 15 minutes.',
      )
    }
    const seen = new Set<string>()
    const cookieParts: string[] = []
    for (const raw of rawCookies) {
      const kv = raw.split(';')[0].trim()
      const key = kv.split('=')[0]
      if (!seen.has(key)) { seen.add(key); cookieParts.push(kv) }
    }
    const cookies = cookieParts.join('; ')

    // Try dedicated nonce endpoint first; fall back to scraping WP admin HTML
    // (the custom endpoint only exists on sites that ran the full setup wizard)
    let nonce = ''
    const nonceRes = await fetchWithTimeout(`${this.siteUrl}/wp-json/affiliateos/v1/nonce`, {
      headers: { Cookie: cookies },
    })
    if (nonceRes.ok) {
      // Guard the parse: a host that serves a 200 HTML page for this route
      // (cache/challenge) would otherwise throw "Unexpected token '<'" here.
      // Non-JSON just leaves nonce empty → falls through to the admin scrape.
      try {
        const body = await nonceRes.json() as { nonce?: string }
        nonce = body.nonce ?? ''
      } catch { /* non-JSON — fall through to scraping wp-admin below */ }
    }
    if (!nonce) {
      const adminRes = await fetchWithTimeout(`${this.siteUrl}/wp-admin/index.php`, {
        headers: {
          Cookie: cookies,
          // Mimic a real browser so caching proxies don't serve a stripped page
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
          Referer: `${this.siteUrl}/wp-login.php`,
        },
      })
      const html = await adminRes.text()
      // Priority order: Gutenberg nonce middleware > wpApiSettings object > generic "nonce" key
      // The wp_rest nonce in wpApiSettings is always 10 alphanumeric chars
      const m = html.match(/createNonceMiddleware\(\s*["']([^"']+)["']\s*\)/)
        || html.match(/wpApiSettings\s*=\s*\{[^}]*?"nonce"\s*:\s*"([^"']{8,12})"/)
        || html.match(/"nonce"\s*:\s*"([a-zA-Z0-9]{8,12})"/)
      if (!m) throw new Error('Could not extract WP nonce. Make sure your credentials have admin access.')
      nonce = m[1]
    }

    // Success — clear any breaker and share the session process-wide so
    // subsequent requests reuse it instead of re-logging in.
    LOGIN_BREAKER.delete(key)
    const entry = { cookies, nonce, expiry: Date.now() + 10 * 60 * 1000 }
    this.nonceCache = entry
    SHARED_NONCE.set(key, entry)
    return entry
  }

  /** Body-auth proxy: POST to /affiliateos/v1/proxy with a JSON envelope
   *  carrying the auth token in the BODY (not the Authorization header).
   *  Plugin v1.0.25+ dispatches the inner request via rest_do_request()
   *  as the site's primary administrator.
   *
   *  Why this exists: some hosts (LiteSpeed on Hostinger, certain shared
   *  Apache configs) strip the Authorization header on POST requests
   *  before PHP sees it, breaking Basic Auth writes. Body-auth sidesteps
   *  that entirely.
   *
   *  Returns null when the proxy is unavailable (plugin <1.0.25 or token
   *  wrong) — caller falls back to the legacy Basic-Auth + nonce path. */
  private async tryProxyRequest<T>(path: string, options: RequestInit): Promise<T | null> {
    if (!this.apiToken) return null
    const method = (options.method || 'GET').toUpperCase()
    let bodyParsed: Record<string, unknown> | undefined
    if (options.body) {
      if (typeof options.body === 'string') {
        try { bodyParsed = JSON.parse(options.body) as Record<string, unknown> } catch { bodyParsed = undefined }
      } else if (
        typeof options.body === 'object' &&
        !(options.body instanceof FormData) &&
        !(options.body instanceof URLSearchParams) &&
        !(options.body instanceof Blob) &&
        !(options.body instanceof ArrayBuffer) &&
        !ArrayBuffer.isView(options.body)
      ) {
        // Narrow via unknown — fetch's BodyInit is a union of binary types
        // we've already excluded above, but TS doesn't track the narrowing
        // across runtime guards.
        bodyParsed = options.body as unknown as Record<string, unknown>
      } else {
        // Binary body (image upload, etc.) — proxy doesn't support these
        // yet. Skip the proxy and fall through to legacy auth.
        return null
      }
    }
    // The proxy expects /wp/v2/* paths (the inner REST path). request()'s
    // `path` is already the relative form starting with /; combine with
    // the /wp/v2 prefix the WordPressService manages.
    const innerPath = `/wp/v2${path}`
    try {
      const res = await fetch(`${this.siteUrl}/wp-json/affiliateos/v1/proxy`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
        },
        body: JSON.stringify({
          token: this.apiToken,
          method,
          path: innerPath,
          body: bodyParsed,
        }),
        // Bound the proxy write the SAME as the legacy post path (45s). Without
        // this the fetch was unbounded, so a stalled shared host / WAF could
        // hang the whole request until the platform killed it — surfacing to the
        // user as "That took too long". On timeout we fall through to the legacy
        // auth chain (or the caller's own retry) instead of hanging forever.
        signal: AbortSignal.timeout(45_000),
      })
      // Treat any non-2xx as "proxy unavailable, fall through to legacy auth":
      //   - 404 → plugin too old (no /proxy route)
      //   - 401 → bad token (secret stale)
      //   - 403 → host WAF (Wordfence, Sucuri, Hostinger, Cloudflare, etc.)
      //     blocking the request before it reaches WordPress
      //   - 429 → proxy's own brute-force cooldown
      //   - 5xx → transient server error
      // Surfacing these directly to the user as "WordPress proxy 4XX: <html…"
      // is unhelpful — the legacy chain's breaker + /setup/wp-doctor give a
      // far better error UX. If a body-content check reveals HTML (a WAF
      // page), we KNOW the underlying issue is a firewall block and the
      // legacy fallback will fail with the same root cause, so we still
      // surrender to the breaker path which carries the doctor link.
      if (!res.ok) return null
      // Some hosts return 200 with an HTML challenge page (Cloudflare's
      // "I'm Under Attack" mode) — treat that as a proxy miss too.
      const contentType = res.headers.get('content-type') || ''
      if (!contentType.includes('application/json')) return null
      return await res.json() as T
    } catch {
      // Network errors / timeouts / DNS issues → fall through to the
      // legacy auth chain. The legacy path's own error handling + the
      // LOGIN_BREAKER message will carry the user to /setup/wp-doctor.
      return null
    }
  }

  private async request<T>(path: string, options: RequestInit = {}, extra?: { nonceOnReadRefusal?: boolean }): Promise<T> {
    const method = (options.method || 'GET').toUpperCase()
    const isWrite = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)

    // Anti-rate-limit: space out the burst of writes a single publish fires so
    // the host WAF / Wordfence doesn't flag our datacenter IP as a crawler and
    // block us mid-publish. Reads are never paced. See paceWrite() above.
    if (isWrite) await paceWrite(this.siteUrl)

    // Multi-host header-strip workaround (Hostinger LiteSpeed, etc.): when
    // we have a body-auth proxy secret AND this is a write request, route
    // through /affiliateos/v1/proxy first. The proxy uses a JSON body field
    // for auth instead of the Authorization header, so it's immune to hosts
    // that strip the header on POST.
    //
    // Falls through to the legacy Basic-Auth + nonce chain when the proxy
    // isn't available (plugin <1.0.25, network error, etc.) so existing
    // installations keep working unchanged until they update the plugin.
    if (isWrite && this.apiToken) {
      const proxied = await this.tryProxyRequest<T>(path, options)
      if (proxied !== null) return proxied
    }

    const buildHeaders = (nonce?: { cookies: string; nonce: string }): Record<string, string> => {
      if (nonce) {
        return {
          Cookie: nonce.cookies,
          'X-WP-Nonce': nonce.nonce,
          // Referer makes the request look like it originates from the admin — some
          // security plugins reject REST calls without a recognisable referer.
          Referer: `${this.siteUrl}/wp-admin/`,
          Origin: this.siteUrl,
        }
      }
      return { Authorization: this.authHeader }
    }

    // When using nonce auth, also append _wpnonce as a query param — some hosts
    // (e.g. LiteSpeed on Hostinger) strip the X-WP-Nonce header before PHP sees it.
    const buildUrl = (nonce?: { nonce: string }) => {
      const url = `${this.baseUrl}${path}`
      return nonce ? `${url}${url.includes('?') ? '&' : '?'}_wpnonce=${nonce.nonce}` : url
    }

    const run = (authHeaders: Record<string, string>, nonce?: { cookies: string; nonce: string }) =>
      fetch(buildUrl(nonce), {
        ...options,
        headers: {
          // Browser-like UA so host WAFs / security plugins (Hostinger,
          // Wordfence, mod_security) don't intermittently 403 our REST writes —
          // they challenge no-UA / "node"-style agents. This is why a post can
          // publish (one write got through) yet a later meta write silently fails.
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
          ...authHeaders,
          ...(options.headers as Record<string, string> || {}),
        },
        // 45s per attempt. Without this, a stuck Hostinger WAF / overloaded
        // shared host can hang the whole blog/generate route for the full
        // 300s maxDuration. With the 401-retry path that's effectively
        // unbounded — and "Generate post" sits at the spinner for 5+ min
        // before Vercel kills the function (the exact bug user reported
        // 2026-06-08). Caller-supplied signal still composes via any.
        signal: AbortSignal.timeout(45_000),
      })

    let res = await run(buildHeaders())

    // On write 401/403, retry with login+nonce (server strips Authorization on POST)
    // Reads normally never need it; a read that asks (the edit-context read of
    // a post's raw blocks) gets the same second go as a write.
    if ((res.status === 401 || res.status === 403) && (isWrite || extra?.nonceOnReadRefusal)) {
      const nonce = await this.loginAndGetNonce()
      res = await run(buildHeaders(nonce), nonce)

      // If nonce was rejected, clear cache and try one more time with a completely
      // fresh login — the nonce may have been stale or extracted incorrectly.
      if (res.status === 403) {
        const bodyText = await res.clone().text()
        if (bodyText.includes('rest_cookie_invalid_nonce') || bodyText.includes('cookie_invalid')) {
          // Stale nonce: force exactly one fresh login (the breaker still
          // guards against any runaway that could lock the account).
          this.nonceCache = null
          SHARED_NONCE.delete(this.breakerKey)
          const freshNonce = await this.loginAndGetNonce()
          res = await run(buildHeaders(freshNonce), freshNonce)
        }
      }
    }

    // WAF / CDN block detection: an HTML body where WordPress should return
    // JSON means a firewall or challenge page (Wordfence, Sucuri, Cloudflare
    // "I'm Under Attack", Hostinger/LiteSpeed interstitial) is standing in
    // front of WordPress. Pasting raw HTML into the user's error is unhelpful;
    // point them at the doctor, which names the exact plugin and gives fix steps.
    const firewallError = (body: string) => wpFirewallError(body)
    const looksHtml = (s: string) => s.trim().startsWith('<') || s.toLowerCase().includes('<html')

    if (!res.ok) {
      const body = await res.text()
      if (res.status === 403 && looksHtml(body)) throw firewallError(body)
      throw new Error(`WordPress ${res.status}: ${body.slice(0, 300)}`)
    }

    // Success path: some hosts return 200 with an HTML challenge/interstitial
    // page (Cloudflare JS challenge, cached maintenance page). res.ok is true,
    // so the block above never fires — and a bare res.json() on that HTML threw
    // the opaque "Unexpected token '<', "<html><hea"..." that surfaced to users
    // as "Server may have crashed". A REST 200 is ALWAYS JSON, so any HTML here
    // is a firewall artifact: parse defensively and reuse the doctor message.
    const text = await res.text()
    try {
      return JSON.parse(text) as T
    } catch {
      if (looksHtml(text)) throw firewallError(text)
      throw new Error(`WordPress returned a non-JSON ${res.status} response: ${text.slice(0, 200)}`)
    }
  }

  // ── Custom endpoint (nonce fallback for non-/wp/v2 paths) ────────────────

  async postCustomEndpoint(fullPath: string, body: unknown): Promise<unknown> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: this.authHeader,
    }
    let res = await fetch(`${this.siteUrl}${fullPath}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45_000),
    })
    if (res.status === 401 || res.status === 403) {
      const nonce = await this.loginAndGetNonce()
      res = await fetch(`${this.siteUrl}${fullPath}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: nonce.cookies,
          'X-WP-Nonce': nonce.nonce,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(45_000),
      })
    }
    if (!res.ok) {
      const text = await res.text()
      throw new Error(`WordPress ${res.status}: ${text.slice(0, 300)}`)
    }
    return parseWpJson(res)
  }

  async getCustomEndpoint(fullPath: string): Promise<unknown> {
    const res = await fetch(`${this.siteUrl}${fullPath}`, {
      headers: { Authorization: this.authHeader },
      signal: AbortSignal.timeout(30_000),
    })
    if (!res.ok) return {}
    return parseWpJson(res)
  }

  /**
   * IDs of every published post on the site. Used to reconcile our catalog
   * against what's ACTUALLY live — a post deleted/trashed in WordPress lingers
   * in our DB and would otherwise show as a phantom (404 link, "not on Google",
   * source video stuck on "published"). Goes through `request()` so it inherits
   * the browser-like UA + auth (+ nonce) path that survives Hostinger/SiteGround
   * WAFs — a plain bot-UA fetch gets challenged and silently returns garbage.
   * Returns null if the first page can't be read, so callers skip reconciliation
   * (a transient error must never hide real posts).
   */
  async getPublishedPostIds(): Promise<Set<number> | null> {
    const ids = new Set<number>()
    // Perf (audit 2026-06-02): was a serial loop of up to 10 pages
    // (~500ms each). A user with 600+ published posts paid 3s. The
    // pages are independent — fetch page 1 first to discover total
    // pages from the X-WP-TotalPages header, then fan out the rest
    // in parallel.
    //
    // Falls back to the old serial behaviour if we can't read the
    // total-pages header (some hosts strip it).
    let firstPageData: Array<{ id?: number }>
    let totalPages = 1
    try {
      // Read page 1 with header access so we can discover totalPages.
      const { data, totalPages: tp } = await this.requestWithHeaders<Array<{ id?: number }>>(
        `/posts?per_page=100&page=1&status=publish&_fields=id`,
      )
      firstPageData = data
      totalPages = Math.min(tp || 1, 10) // cap at 10 (1000 posts ceiling)
    } catch {
      return null
    }
    for (const p of firstPageData) { if (typeof p.id === 'number') ids.add(p.id) }
    if (totalPages <= 1 || firstPageData.length < 100) return ids.size ? ids : null

    // Pages 2..N in parallel.
    const pageRange = Array.from({ length: totalPages - 1 }, (_, i) => i + 2)
    const results = await Promise.allSettled(
      pageRange.map(page => this.request<Array<{ id?: number }>>(
        `/posts?per_page=100&page=${page}&status=publish&_fields=id`,
      )),
    )
    for (const r of results) {
      if (r.status === 'fulfilled' && Array.isArray(r.value)) {
        for (const p of r.value) { if (typeof p.id === 'number') ids.add(p.id) }
      }
    }
    return ids.size ? ids : null
  }

  /** Like getPublishedPostIds() but returns brief metadata (slug/link/title/date)
   *  for EVERY live post — used by the duplicate-post detector, which must read
   *  from WordPress (the source of truth for what Google sees) rather than only
   *  the ~200 posts MVP tracks in blog_posts. Same browser-UA + parallel-page
   *  path. Returns [] if the first page can't be read. */
  async getPublishedPostsBrief(): Promise<Array<{ id: number; slug: string; link: string; title: string; date: string | null }>> {
    type WpPost = { id?: number; slug?: string; link?: string; title?: { rendered?: string }; date?: string }
    const out: Array<{ id: number; slug: string; link: string; title: string; date: string | null }> = []
    const push = (arr: WpPost[]) => {
      for (const p of arr) {
        if (typeof p.id !== 'number') continue
        out.push({
          id: p.id,
          slug: (p.slug || '').toLowerCase(),
          link: p.link || '',
          // Strip tags + decode HTML entities so "4&#215;4" reads "4×4".
          title: (p.title?.rendered || '')
            .replace(/<[^>]+>/g, '')
            .replace(/&#(\d+);/g, (_m, n) => { try { return String.fromCodePoint(parseInt(n, 10)) } catch { return _m } })
            .replace(/&#x([0-9a-f]+);/gi, (_m, h) => { try { return String.fromCodePoint(parseInt(h, 16)) } catch { return _m } })
            .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
            .replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
            .trim(),
          date: p.date || null,
        })
      }
    }
    const FIELDS = '/posts?per_page=100&status=publish&_fields=id,slug,link,title,date'
    let firstPageData: WpPost[]
    let totalPages = 1
    try {
      const { data, totalPages: tp } = await this.requestWithHeaders<WpPost[]>(`${FIELDS}&page=1`)
      firstPageData = data
      totalPages = Math.min(tp || 1, 30) // cap at 30 pages (~3000 posts)
    } catch {
      return out
    }
    push(firstPageData)
    if (totalPages <= 1 || firstPageData.length < 100) return out
    const pageRange = Array.from({ length: totalPages - 1 }, (_, i) => i + 2)
    const results = await Promise.allSettled(
      pageRange.map(page => this.request<WpPost[]>(`${FIELDS}&page=${page}`)),
    )
    for (const r of results) {
      if (r.status === 'fulfilled' && Array.isArray(r.value)) push(r.value)
    }
    return out
  }

  /** Variant of request() that also returns selected response headers
   *  — currently just X-WP-TotalPages, used by getPublishedPostIds().
   *  Keeps the typical request() signature unchanged. */
  /** One page of a list endpoint, logged in, with the total page count. */
  async readPage<T>(path: string): Promise<{ data: T; totalPages: number }> {
    return this.requestWithHeaders<T>(path)
  }

  private async requestWithHeaders<T>(
    path: string,
    options: RequestInit = {},
  ): Promise<{ data: T; totalPages: number }> {
    const url = `${this.baseUrl}${path}`
    const headers = { Authorization: this.authHeader, 'User-Agent': WP_USER_AGENT }
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000), ...options, headers: { ...headers, ...(options.headers || {}) } })
    if (!res.ok) throw new Error(`WordPress request failed: ${res.status}`)
    const totalPages = parseInt(res.headers.get('X-WP-TotalPages') || '1', 10)
    const data = await parseWpJson<T>(res)
    return { data, totalPages }
  }

  // ── Tags ──────────────────────────────────────────────────────────────────

  async findOrCreateTag(name: string): Promise<number> {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
    const existing = await this.request<WPTagResponse[]>(
      `/tags?search=${encodeURIComponent(name)}&per_page=5`,
    )
    const match = existing.find(
      (t) => t.slug === slug || t.name.toLowerCase() === name.toLowerCase(),
    )
    if (match) return match.id
    const created = await this.request<WPTagResponse>('/tags', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, slug }),
    })
    return created.id
  }

  async resolveTagIds(tagNames: string[]): Promise<number[]> {
    const ids = await Promise.all(tagNames.map((n) => this.findOrCreateTag(n)))
    return ids
  }

  /** Cheap "can we actually publish?" probe used for pre-flight before a
   *  generation is queued — so a blocked WordPress connection fails at the
   *  door instead of after the (billed) AI work, at the publish step.
   *
   *  Exercises the REAL write path (proxy-first, legacy fallback, all the
   *  header/WAF handling in request()) by creating a uniquely-named throwaway
   *  tag and deleting it — the same class of POST publishing does, so it
   *  catches header-stripping, WAF-blocked writes, and a deactivated plugin.
   *  On failure it returns the same friendly message request() already throws
   *  (firewall → Connection Doctor), so callers can surface it verbatim. */
  async verifyPublishReady(): Promise<{ ok: boolean; detail?: string }> {
    const attempt = async (): Promise<{ ok: boolean; detail?: string }> => {
      const name = `mvp-preflight-${Date.now()}`
      try {
        const created = await this.request<WPTagResponse>('/tags', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, slug: name }),
        })
        // Best-effort cleanup — never let a failed delete flip the verdict; the
        // tag carries a clear throwaway name if it lingers.
        if (created?.id) {
          await this.request(`/tags/${created.id}?force=true`, { method: 'DELETE' }).catch(() => {})
        }
        return { ok: true }
      } catch (e) {
        return { ok: false, detail: e instanceof Error ? e.message : String(e) }
      }
    }

    const first = await attempt()
    if (first.ok) return first
    // A firewall/plugin block is DETERMINISTIC — retrying just adds latency, so
    // fail fast on the known-actionable errors. Only a transient-looking failure
    // (network blip, timeout, a one-off 5xx) gets a single retry, so a momentary
    // hiccup on a HEALTHY site doesn't wrongly block the generation.
    const deterministic = /Connection Doctor|did not accept the connection|WordPress \d/i.test(first.detail || '')
    if (deterministic) return first
    await new Promise(r => setTimeout(r, 800))
    return attempt()
  }

  // ── Media ─────────────────────────────────────────────────────────────────

  private async mediaUpload(
    buffer: Buffer,
    filename: string,
    contentType: string,
  ): Promise<WPMediaResponse> {
    const buildHeaders = (nonce?: { cookies: string; nonce: string }): Record<string, string> => ({
      ...(nonce
        ? { Cookie: nonce.cookies, 'X-WP-Nonce': nonce.nonce, Referer: `${this.siteUrl}/wp-admin/`, Origin: this.siteUrl }
        : { Authorization: this.authHeader }),
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${filename}"`,
      // Browser-like UA — same as request(). Without this, Node/undici's
      // default UA ("node" / "undici/x.y.z") trips Hostinger / Wordfence /
      // mod_security WAFs and the media upload silently 403s while regular
      // post writes (which DO set this UA via request()) sail through. This
      // is why in-article images were getting dropped on Hostinger sites.
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
    })

    const buildUrl = (nonce?: { nonce: string }) => {
      const url = `${this.baseUrl}/media`
      return nonce ? `${url}?_wpnonce=${nonce.nonce}` : url
    }

    const run = (h: Record<string, string>, nonce?: { nonce: string }) =>
      fetch(buildUrl(nonce), {
        method: 'POST',
        headers: h,
        body: buffer as BodyInit,
        // 90s per attempt — looser than request() because we're shipping
        // up to a few MB of binary, and shared-host PHP can take real time
        // to write through to disk. Still bounded so a stuck WAF can't
        // hang generate() forever (same 2026-06-08 bug). With the
        // 401-retry path the worst case is ~3 * 90s = 4.5 min.
        signal: AbortSignal.timeout(90_000),
      })

    // NOTE: the body-auth proxy path is URL-based now (see uploadImageFromUrl →
    // tryProxyMediaUploadFromUrl). This buffer path is the legacy Basic+nonce
    // upload, used only when the caller has raw bytes and no source URL, or when
    // the proxy URL-fetch missed.

    // Pace media uploads alongside post writes — they hit /wp/v2/media on the
    // same host and add to the burst a WAF rate-limiter counts. (mediaUpload
    // has its own fetch, so it doesn't inherit request()'s pacing.)
    await paceWrite(this.siteUrl)

    let res = await run(buildHeaders())
    if (res.status === 401 || res.status === 403) {
      const nonce = await this.loginAndGetNonce()
      res = await run(buildHeaders(nonce), nonce)
      if (res.status === 403) {
        const bodyText = await res.clone().text()
        if (bodyText.includes('rest_cookie_invalid_nonce') || bodyText.includes('cookie_invalid')) {
          // Stale nonce: force exactly one fresh login (the breaker still
          // guards against any runaway that could lock the account).
          this.nonceCache = null
          SHARED_NONCE.delete(this.breakerKey)
          const freshNonce = await this.loginAndGetNonce()
          res = await run(buildHeaders(freshNonce), freshNonce)
        }
      }
    }
    if (!res.ok) {
      const body = await res.text()
      throw new Error(`WP media upload ${res.status}: ${body.slice(0, 300)}`)
    }
    return parseWpJson<WPMediaResponse>(res)
  }

  /** Upload an image through the body-auth proxy (plugin v1.0.87+): we hand the
   *  proxy the image's public URL and the site downloads it itself, so no
   *  Authorization header, no App Password, and no image bytes ride inline (the
   *  base64 transfer was dropped in v1.0.87 — it made host malware scanners flag
   *  the plugin as a false positive). The proxy authenticates with the posting
   *  key and creates the attachment as the site admin. Returns null (→ caller
   *  falls back to Basic+nonce) whenever the proxy can't do it: no posting key,
   *  a plugin too old to fetch URLs (returns a non-id error), a WAF/HTML
   *  challenge, or a bad token. */
  private async tryProxyMediaUploadFromUrl(imageUrl: string, filename: string): Promise<WPMediaResponse | null> {
    if (!this.apiToken || !/^https:\/\//i.test(imageUrl)) return null
    await paceWrite(this.siteUrl)
    try {
      const res = await fetch(`${this.siteUrl}/wp-json/affiliateos/v1/proxy`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
        },
        body: JSON.stringify({
          token: this.apiToken,
          method: 'POST',
          path: '/wp/v2/media',
          media: { filename, url: imageUrl },
        }),
        signal: AbortSignal.timeout(90_000),
      })
      if (!res.ok) return null
      const ct = res.headers.get('content-type') || ''
      if (!ct.includes('application/json')) return null
      const data = await res.json() as WPMediaResponse
      // An older plugin (base64-era or pre-media) ignores `url`, dispatches an
      // empty POST /wp/v2/media, and returns an error with no id — treat a
      // missing numeric id as a miss so we fall back to the legacy path.
      return (data && typeof (data as { id?: number }).id === 'number') ? data : null
    } catch {
      return null
    }
  }

  async uploadImageFromBase64(b64: string, filename: string, mimeType = 'image/png'): Promise<WPMediaResponse> {
    return this.mediaUpload(Buffer.from(b64, 'base64'), filename, mimeType)
  }

  async uploadImageFromUrl(imageUrl: string, filename: string): Promise<WPMediaResponse> {
    // Body-auth proxy FIRST (plugin v1.0.87+): hand the site the image URL and
    // it downloads + attaches it itself. Header-strip-proof + App-Password-
    // independent (authenticates with the posting key), which fixes thumbnail-
    // less posts on hosts that strip Authorization or where the App Password
    // went stale. Returns null on an older plugin / WAF / bad token → we fall
    // through to fetching the bytes and the legacy Basic+nonce upload below.
    // What the source actually is, BEFORE choosing a filename for it. Callers
    // pass a name built from the post slug, so every body image arrives here
    // called `.jpg` no matter what the generator returned. The first body image
    // of every post is upscaled by fal-ai/aura-sr, which returns PNG, and
    // WordPress refuses an extension that disagrees with the real file type. In
    // a 40 image sample from the affected posts that split perfectly: 28 JPEGs
    // accepted, 12 PNGs refused, all of them named `.jpg`.
    //
    // A HEAD costs one round trip and is what lets the proxy path, which never
    // sees the bytes, send a name that matches them.
    let headType: string | null = null
    let headBytes = 0
    try {
      // safeFetch: the address can come from a member's own data (a pasted
      // image link), so every hop is checked to be a public address before
      // MVP's server asks for it.
      const head = await safeFetch(imageUrl, { method: 'HEAD', signal: AbortSignal.timeout(15_000) }, { allowHttp: true })
      if (head.ok) {
        headType = head.headers.get('content-type')
        headBytes = Number(head.headers.get('content-length') || 0) || 0
      }
    } catch { /* handled below: no answer means we fall back to the old behaviour */ }

    const headPlan = planUpload(filename, { contentType: headType, byteLength: headBytes })

    if (headType) {
      // The proxy hands the site a URL and the site downloads it itself, so it
      // cannot resize. Use it only when the image is fine as it stands, and
      // with the corrected name, since it sideloads by filename too.
      if (headPlan.action === 'as-is') {
        const viaProxy = await this.tryProxyMediaUploadFromUrl(imageUrl, headPlan.filename)
        if (viaProxy) return viaProxy
      }
    } else {
      // The HEAD told us nothing, so we cannot improve on the caller's guess.
      // Behave exactly as this did before rather than skipping the proxy: it is
      // what makes uploads work on hosts that strip the Authorization header,
      // and losing it to be clever about a filename would break those sites to
      // fix a different one.
      const viaProxy = await this.tryProxyMediaUploadFromUrl(imageUrl, filename)
      if (viaProxy) return viaProxy
    }

    // 30s timeout on the source-side fetch (YouTube thumb / fal CDN /
    // Supabase Storage URL). Without it, a slow upstream pinned the whole
    // /api/blog/generate route at its 300s max for 2026-06-08-reported
    // hangs. With it, a stuck source fails cleanly and the caller's
    // try/catch can fall back (e.g. maxres → hqdefault YT thumb).
    const imgRes = await safeFetch(imageUrl, { signal: AbortSignal.timeout(30_000) }, { allowHttp: true })
    if (!imgRes.ok) throw new Error(`Failed to fetch image from URL: ${imageUrl}`)
    let buffer = Buffer.from(await imgRes.arrayBuffer())
    const contentType = imgRes.headers.get('content-type') || headType || 'image/jpeg'

    let plan = planUpload(filename, { contentType, byteLength: buffer.byteLength })

    if (plan.action === 'resize') {
      try {
        const sharp = (await import('sharp')).default
        // Alpha decides what it becomes. Flattening a logo or a sticker onto a
        // background to save bytes is a worse outcome than a larger file, and
        // this same upload carries both.
        const meta = await sharp(buffer).metadata()
        plan = planUpload(filename, { contentType, byteLength: buffer.byteLength, hasAlpha: !!meta.hasAlpha })
        if (plan.action === 'resize') {
          const pipeline = sharp(buffer).resize({ width: plan.maxWidth, withoutEnlargement: true })
          buffer = plan.contentType === 'image/png'
            ? await pipeline.png({ compressionLevel: 9 }).toBuffer()
            : await pipeline.jpeg({ quality: plan.quality, mozjpeg: true }).toBuffer()
        }
      } catch (e) {
        // Could not resize. Send the original under a name that at least matches
        // its bytes: too big may still be refused, the wrong extension always is.
        console.warn('[wp-media] could not resize, sending as it came:', e instanceof Error ? e.message : String(e))
        const ext = extensionFor(contentType)
        plan = { action: 'as-is', filename: ext ? withExtension(filename, ext) : filename, contentType }
      }
    }

    return this.mediaUpload(buffer, plan.filename, plan.contentType)
  }

  // ── Posts ─────────────────────────────────────────────────────────────────

  /** Last line of defence against block-comment corruption reaching WordPress.
   *  Two AI-HTML scrubs (lib/html-scrub + lib/scrub) each once rewrote `--`→`,`
   *  inside Gutenberg delimiters (`<!-- wp:x -->` → `<!, wp:x, >`), dumping raw
   *  markup as visible text on the published post. Both are guarded now, but this
   *  is the single chokepoint EVERY publish flows through, so we self-heal here
   *  too — no future code path can push corrupted blocks live. GATED on the `<!,`
   *  marker actually being present: the repair truncates at `, >`, so running it
   *  on clean content could damage a legit comment — this touches ONLY genuinely
   *  corrupted content (a `<` `!` `,` sequence never occurs in valid markup). */
  private healBlocks<T extends { content?: string }>(post: T): T {
    if (typeof post.content === 'string' && post.content.includes('<!,')) {
      post = { ...post, content: repairCorruptedBlocks(post.content) }
    }
    // Every Amazon link says it is one (Seb, 2026-12-20: "That is a rule as
    // per Amazon"): a small "(Amazon affiliate link)" after each Amazon link
    // whose words do not already name Amazon. Every post body MVP sends goes
    // through here, so no writer, fixer or refresh can leave one out.
    if (typeof post.content === 'string') {
      const noted = noteAmazonLinks(post.content)
      if (noted.added > 0) post = { ...post, content: noted.html }
    }
    return post
  }

  async createPost(post: WPPost): Promise<WPPostResponse> {
    post = this.healBlocks(post)
    const created = await this.request<WPPostResponse>('/posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(post),
    })

    // ── Duplicate self-heal ─────────────────────────────────────────────────
    // Writes go proxy-first with a legacy direct fallback. On a slow/flaky host
    // the proxy POST can SUCCEED on WordPress yet look like a failure on our
    // side (timeout — tryProxyRequest has no fast timeout — non-JSON, or a WAF
    // page), so request() falls through and publishes a SECOND identical post.
    // WordPress keeps the clean slug on the first and gives the retry a "-N"
    // suffix. So: if our returned post got a collision suffix AND a post with
    // the CLEAN slug was published in the last few minutes, that earlier one is
    // our own duplicate — trash the suffixed copy (recoverable) and return the
    // original. The recency check (via date_gmt, TZ-safe) means a coincidental
    // slug clash with an unrelated OLD post never discards the new content.
    const wantSlug = (post.slug || '').trim()
    if (wantSlug && created?.slug && created.slug !== wantSlug && new RegExp(`^${wantSlug}-\\d+$`).test(created.slug)) {
      const original = await this.findPostBySlug(wantSlug)
      if (original && original.id !== created.id) {
        const gmt = original.date_gmt
          ? (original.date_gmt.endsWith('Z') ? original.date_gmt : `${original.date_gmt}Z`)
          : null
        const origMs = gmt ? Date.parse(gmt) : NaN
        if (!Number.isNaN(origMs) && Date.now() - origMs < 5 * 60_000) {
          // Our own in-call/quick-retry duplicate — trash the suffixed copy,
          // keep the original (clean slug). force:false = recoverable trash.
          try { await this.request(`/posts/${created.id}?force=false`, { method: 'DELETE' }) } catch { /* leave it in trash-able state */ }
          return original
        }
      }
    }
    return created
  }

  /** Look up a post by EXACT slug (published). Returns the first match or null.
   *  GET is idempotent/safe to retry. Used by createPost's duplicate self-heal.
   *  Includes date_gmt so the caller can age-check in UTC. */
  private async findPostBySlug(slug: string): Promise<(WPPostResponse & { date_gmt?: string }) | null> {
    try {
      const rows = await this.request<(WPPostResponse & { date_gmt?: string })[]>(
        `/posts?slug=${encodeURIComponent(slug)}&per_page=1&_fields=id,slug,link,date,date_gmt,status`,
        { method: 'GET' },
      )
      return Array.isArray(rows) && rows[0] ? rows[0] : null
    } catch {
      return null
    }
  }

  /** Public: a PUBLISHED post with this EXACT slug (id + link), or null. Lets the
   *  generate route ADOPT + update the post a product already has instead of
   *  publishing a colliding "-N" duplicate that cannibalises it in search. */
  async findPublishedPostBySlug(slug: string): Promise<{ id: number; link: string } | null> {
    const p = await this.findPostBySlug(slug)
    if (p && typeof p.id === 'number' && (!p.status || p.status === 'publish')) {
      return { id: p.id, link: (p as { link?: string }).link || '' }
    }
    return null
  }

  /** The post's CURRENT public permalink (WP's `link` field), or '' if it can't
   *  be read. Used to repair a stored ?p=123 URL to the pretty "Post name" form
   *  once the post is live, before we share it to social. */
  async getPostLink(id: number): Promise<string> {
    try {
      const p = await this.request<{ link?: string }>(
        `/posts/${id}?_fields=id,link&context=view`,
        { method: 'GET' },
      )
      return (p && typeof p.link === 'string') ? p.link : ''
    } catch {
      return ''
    }
  }

  /** The post's featured image id: a number (0 = none set), or NULL for
   *  "could not tell". Read before skipping the thumbnail on a post that
   *  already exists, because a post a timed-out attempt published has no
   *  image, and "could not read it" must never be taken as "it has one". */
  async getFeaturedMedia(id: number): Promise<number | null> {
    try {
      const p = await this.request<{ featured_media?: number }>(
        `/posts/${id}?_fields=id,featured_media&context=edit`,
        { method: 'GET' },
      )
      return typeof p?.featured_media === 'number' ? p.featured_media : null
    } catch {
      return null
    }
  }

  /** featured_media for many posts in one logged-in read (up to 100).
   *
   *  A post missing from the map was NOT read, and must be treated as "could
   *  not tell", never as "has no image". The heal job used to ask this with a
   *  logged-out fetch carrying status=any, which WordPress refuses outright
   *  (rest_forbidden_status), so every post read as unknown and got a fresh
   *  upload every six hours: one thumbnail sat in a creator's media library 65
   *  times. Logged in, status=any is allowed; logged out, published posts are
   *  still readable without it, so that is the fallback. */
  async getFeaturedMediaMany(ids: number[]): Promise<Map<number, number>> {
    const out = new Map<number, number>()
    const want = [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))].slice(0, 100)
    if (!want.length) return out
    const take = (rows: unknown) => {
      for (const r of Array.isArray(rows) ? rows as Array<{ id?: number; featured_media?: number }> : []) {
        if (typeof r.id === 'number' && typeof r.featured_media === 'number') out.set(r.id, r.featured_media)
      }
    }
    try {
      take(await this.request<unknown>(`/posts?include=${want.join(',')}&_fields=id,featured_media&per_page=100&status=any&context=edit`, { method: 'GET' }))
    } catch { /* the public read below */ }
    const left = want.filter((id) => !out.has(id))
    if (left.length) {
      try {
        const res = await fetch(`${this.baseUrl}/posts?include=${left.join(',')}&_fields=id,featured_media&per_page=100`, {
          headers: { Accept: 'application/json', 'User-Agent': WP_USER_AGENT }, signal: AbortSignal.timeout(20_000),
        })
        if (res.ok) take(await res.json())
      } catch { /* left unread */ }
    }
    return out
  }

  /** Does this post still exist on this site?
   *
   *  true, false, or NULL for "could not tell". getPostLink returns '' for both
   *  a missing post and a network wobble, and treating those the same would let
   *  a bad minute be reported as a deleted article. Only WordPress actually
   *  saying rest_post_invalid_id counts as gone.
   *
   *  Used by the hot-linked repair: a post deleted in WP admin leaves our row
   *  pointing at an id that no longer resolves, and uploading its pictures
   *  before finding that out adds orphan attachments to the creator's media
   *  library on every single run. */
  async postExists(id: number): Promise<boolean | null> {
    try {
      const p = await this.request<{ id?: number }>(
        `/posts/${id}?_fields=id&context=view`,
        { method: 'GET' },
      )
      return typeof p?.id === 'number'
    } catch (e) {
      return isStalePostError(e) ? false : null
    }
  }

  /**
   * DID THESE POSTS ACTUALLY GO LIVE?
   *
   * MVP schedules most posts "wp-native": the post is created with
   * status=future and a date, and WordPress's own cron publishes it. Nothing
   * then checks. blog/generate says so in as many words — "the 'is it live
   * yet?' question is answered by scheduled_for being in the past" — and that
   * is an assumption, not an observation.
   *
   * WP-Cron only fires when somebody visits the site. On a new blog on shared
   * hosting, nobody does, so a scheduled post sits at 'future' past its date:
   * WordPress calls this a missed schedule and it can sit that way forever. A
   * creator reported exactly this on 17 Sep: posts unpublished in WP Admin,
   * gone from MVP's schedule, and nothing anywhere saying why.
   *
   * One request for up to 100 ids. The map omits any id WordPress did not
   * return, and a failed request returns null rather than an empty map, because
   * "I could not ask" and "none of them published" must never collapse into the
   * same answer — that is the mistake that made this invisible in the first
   * place.
   */
  async getPostStatuses(ids: number[]): Promise<Map<number, string> | null> {
    const wanted = [...new Set(ids.filter((n) => Number.isFinite(n) && n > 0))].slice(0, 100)
    if (!wanted.length) return new Map()
    try {
      // status=any is required: the REST default returns published posts only,
      // which would report every missed schedule as simply absent.
      const rows = await this.request<Array<{ id?: number; status?: string }>>(
        `/posts?include=${wanted.join(',')}&per_page=${wanted.length}&status=any&_fields=id,status&context=edit`,
        { method: 'GET' },
      )
      if (!Array.isArray(rows)) return null
      const out = new Map<number, string>()
      for (const r of rows) {
        if (typeof r?.id === 'number' && typeof r?.status === 'string') out.set(r.id, r.status)
      }
      return out
    } catch {
      return null
    }
  }

  /** Up to 100 posts' live title, slug and address, as WordPress has them
   *  now (raw title, not the rendered one). Null when the site would not
   *  answer, which is not the same as the posts being gone. */
  async getPostsBrief(ids: number[]): Promise<Map<number, { title: string; slug: string; link: string; status: string }> | null> {
    const wanted = [...new Set(ids.filter((n) => Number.isFinite(n) && n > 0))].slice(0, 100)
    if (!wanted.length) return new Map()
    try {
      const rows = await this.request<Array<{ id?: number; title?: { raw?: string; rendered?: string } | string; slug?: string; link?: string; status?: string }>>(
        `/posts?include=${wanted.join(',')}&per_page=${wanted.length}&status=any&_fields=id,title,slug,link,status&context=edit`,
        { method: 'GET' }, { nonceOnReadRefusal: true },
      )
      if (!Array.isArray(rows)) return null
      const out = new Map<number, { title: string; slug: string; link: string; status: string }>()
      for (const r of rows) {
        if (typeof r?.id !== 'number') continue
        const t = typeof r.title === 'string' ? r.title : (r.title?.raw ?? r.title?.rendered ?? '')
        out.set(r.id, { title: String(t), slug: String(r.slug ?? ''), link: String(r.link ?? ''), status: String(r.status ?? '') })
      }
      return out
    } catch {
      return null
    }
  }

  async updatePost(id: number, post: Partial<WPPost>): Promise<WPPostResponse> {
    post = this.healBlocks(post)
    return this.request<WPPostResponse>(`/posts/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(post),
    })
  }

  /** Pull a single post's raw title + body straight from WordPress. Used to
   *  HYDRATE the SEO auto-fixer for legacy/imported posts whose blog_posts.content
   *  is empty — so we can fix them IN PLACE instead of forcing a rebuild.
   *  context=edit returns the unrendered block HTML our fixers expect; falls back
   *  to context=view (rendered) when the edit context is denied. Returns null if
   *  the post can't be read or has no body. */
  async getPostContent(id: number): Promise<{ title: string; content: string } | null> {
    type Field = string | { raw?: string; rendered?: string } | undefined
    type RawPost = { title?: Field; content?: Field }
    const flat = (f: Field): string => (typeof f === 'string' ? f : (f?.raw ?? f?.rendered ?? ''))
    const pick = (r: RawPost | null): { title: string; content: string } | null =>
      r ? { title: String(flat(r.title) || ''), content: String(flat(r.content) || '') } : null
    for (const ctx of ['edit', 'view'] as const) {
      try {
        const r = await this.request<RawPost>(`/posts/${id}?context=${ctx}&_fields=id,title,content`, { method: 'GET' })
        const got = pick(r)
        if (got && got.content.trim()) return got
      } catch { /* edit context may be denied → try view; both failing → null */ }
    }
    return null
  }

  /**
   * The post's RAW block HTML, the only form that is safe to edit and save
   * back. getPostContent above falls back to the rendered page, which carries
   * whatever the theme and plugins add at display time and has lost its block
   * markers; saving that back would bake the additions in and break the
   * blocks. So this never falls back, and a refusal comes back with the
   * reason WordPress gave instead of a bare null.
   */
  async readRawPost(id: number): Promise<{ ok: true; title: string; content: string } | { ok: false; status: number | null; reason: string }> {
    type Field = { raw?: string; rendered?: string } | string | undefined
    try {
      const r = await this.request<{ title?: Field; content?: Field }>(
        `/posts/${id}?context=edit&_fields=id,title,content`, { method: 'GET' }, { nonceOnReadRefusal: true })
      const raw = (f: Field) => (typeof f === 'object' && f ? f.raw : undefined)
      const content = raw(r?.content)
      if (typeof content !== 'string' || !content.trim()) {
        return { ok: false, status: null, reason: 'WordPress returned the post without its editable content.' }
      }
      return { ok: true, title: String(raw(r?.title) ?? ''), content }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      const m = /^WordPress (\d{3}):/.exec(msg)
      return { ok: false, status: m ? Number(m[1]) : null, reason: msg.slice(0, 300) }
    }
  }

  /** Chosen fields of a post in edit context (e.g. 'meta', 'excerpt'), through
   *  the REST API with the same retry as every read. A failed read is said,
   *  never returned as an empty post: the sweeps that edit live posts must not
   *  mark a post done because nothing could be read. Never throws. */
  async readPostFields(id: number, fields: string[]): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: number | null; reason: string }> {
    try {
      const r = await this.request<Record<string, unknown>>(
        `/posts/${id}?context=edit&_fields=id,${fields.join(',')}`, { method: 'GET' }, { nonceOnReadRefusal: true })
      if (!r || typeof r !== 'object' || r.id == null) return { ok: false, status: null, reason: 'WordPress did not return the post.' }
      return { ok: true, data: r }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      const m = /^WordPress (\d{3}):/.exec(msg)
      return { ok: false, status: m ? Number(m[1]) : null, reason: msg.slice(0, 300) }
    }
  }

  /** Which post this number is on this site: its slug and address. For
   *  checking, before a write, that the number still names the post MVP
   *  means (lib/post-site checkSamePost). Never throws. */
  async getPostIdentity(id: number): Promise<{ ok: true; slug: string; link: string; status: string } | { ok: false; status: number | null; reason: string }> {
    try {
      const r = await this.request<{ slug?: string; link?: string; status?: string }>(
        `/posts/${id}?context=edit&_fields=id,slug,link,status`, { method: 'GET' }, { nonceOnReadRefusal: true })
      return { ok: true, slug: String(r?.slug ?? ''), link: String(r?.link ?? ''), status: String(r?.status ?? '') }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      const m = /^WordPress (\d{3}):/.exec(msg)
      return { ok: false, status: m ? Number(m[1]) : null, reason: msg.slice(0, 200) }
    }
  }

  /** Read one of our own post meta values.
   *
   *  Needed by the hot-linked repair: `mvp_og_image` holds the URL the plugin
   *  renders as og:image and twitter:image, and it is written separately from
   *  the article body. Rewriting the body alone leaves the social card pointing
   *  at a picture that is going to be deleted, so the repair has to know what
   *  the meta currently says before it can decide whether to repoint it.
   *
   *  Returns null when the post cannot be read or the key is not set. Never
   *  throws: a repair must not be abandoned over a social preview. */
  async getPostMetaValue(id: number, key: string): Promise<string | null> {
    try {
      const r = await this.request<{ meta?: Record<string, unknown> }>(
        `/posts/${id}?context=edit&_fields=id,meta`, { method: 'GET' },
      )
      const v = r?.meta?.[key]
      return typeof v === 'string' && v.trim() ? v.trim() : null
    } catch {
      return null
    }
  }

  async deletePost(id: number): Promise<void> {
    await this.request(`/posts/${id}?force=true`, { method: 'DELETE' })
  }

  /** Remove an attachment. Used by the image self-test to take its own probe
   *  file back out of the creator's media library; force=true because media has
   *  no trash worth leaving behind. */
  async deleteMedia(id: number): Promise<void> {
    await this.request(`/media/${id}?force=true`, { method: 'DELETE' })
  }

  /** Best-effort site cache purge — re-POSTs the current customizations to the
   *  plugin, whose save handler runs litespeed_purge_all() + wp_cache_flush().
   *  Same proven path as the dashboard "Purge All" button.
   *
   *  CLOBBER-SAFE: we only POST `{}` when the GET *succeeded* and confirmed the
   *  site truly has no customizations. If the GET fails (timeout / WAF 403), we
   *  must NOT POST `{}` — that would persist empty and wipe live customizations
   *  (header banner, colors, etc.). In that case we POST the non-empty fallback
   *  if we have one, otherwise we skip the purge entirely. Non-fatal. */
  async purgeCache(fallbackCustomizations: unknown = {}): Promise<void> {
    try {
      const base = `${this.siteUrl}/wp-json/affiliateos/v1/customizations`
      const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36'
      const headers = { 'Content-Type': 'application/json', 'Authorization': this.authHeader, 'User-Agent': UA }

      const hasData = (o: unknown): o is Record<string, unknown> =>
        !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o as object).length > 0

      let existing: unknown = {}
      let getOk = false
      try {
        const getRes = await fetch(base, { headers: { 'Authorization': this.authHeader, 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) })
        if (getRes.ok) { existing = await getRes.json(); getOk = true }
      } catch { /* GET failed — getOk stays false */ }

      let payload: unknown
      if (hasData(existing)) payload = existing               // live data → re-save (safe)
      else if (hasData(fallbackCustomizations)) payload = fallbackCustomizations // restore from DB
      else if (getOk) payload = {}                            // GET confirmed site is empty → {} is safe
      else return                                             // GET failed + no fallback → skip (never clobber)

      await fetch(base, { method: 'POST', headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(30_000) })
    } catch { /* non-fatal — page refreshes on cache expiry */ }
  }

  /** Resolve a post id from its slug (for cleaning up posts whose
   *  blog_posts row never linked — e.g. campaign rows that errored). */
  async getPostIdBySlug(slug: string): Promise<number | null> {
    try {
      const posts = await this.request<{ id: number }[]>(
        `/posts?slug=${encodeURIComponent(slug)}&status=publish,future,draft,pending,private&per_page=1`,
      )
      return Array.isArray(posts) && posts[0]?.id ? posts[0].id : null
    } catch {
      return null
    }
  }

  /** Enumerate post ids across the given statuses (default: the unpublished
   *  backlog — draft/pending/future). Used by the block-repair tool to sweep a
   *  user's WHOLE queue, not just posts we can name by slug: pre-fix drafts sit
   *  in WordPress already corrupted, so we must find + repair them BEFORE the
   *  user publishes. Paginated + capped so a huge site can't run the request
   *  away. Proxy-first via request() → WAF-safe. */
  async listPostIds(
    statuses: string[] = ['draft', 'pending', 'future'],
    maxPosts = 400,
  ): Promise<Array<{ id: number; slug: string; status: string }>> {
    const statusCsv = statuses.filter(Boolean).join(',') || 'draft'
    const out: Array<{ id: number; slug: string; status: string }> = []
    const perPage = 100
    for (let page = 1; page <= Math.ceil(maxPosts / perPage); page++) {
      let rows: Array<{ id?: number; slug?: string; status?: string }> = []
      try {
        rows = await this.request<Array<{ id?: number; slug?: string; status?: string }>>(
          `/posts?per_page=${perPage}&page=${page}&status=${statusCsv}&_fields=id,slug,status&orderby=date&order=desc`,
        )
      } catch { break } // page beyond the last returns 400 on some hosts — stop
      if (!Array.isArray(rows) || rows.length === 0) break
      for (const r of rows) {
        if (typeof r.id === 'number') out.push({ id: r.id, slug: r.slug || '', status: r.status || '' })
        if (out.length >= maxPosts) return out
      }
      if (rows.length < perPage) break
    }
    return out
  }

  /** Category names actually assigned to a published post (source of
   *  truth for "what niche is this post in"). */
  async getPostCategoryNames(postId: number): Promise<string[]> {
    try {
      const cats = await this.request<{ name: string }[]>(
        `/categories?post=${postId}&per_page=10&_fields=name`,
      )
      // WP returns category names HTML-encoded (e.g. "Electronics &amp; Tech").
      // Decode so downstream consumers — notably the auto-created Pinterest
      // board name — use the clean text, not the literal entity.
      return Array.isArray(cats)
        ? cats
            .map(c => (c.name || '')
              .replace(/&#0?38;|&amp;/g, '&')
              .replace(/&#8217;|&#0?39;|&#x27;/gi, "'")
              .replace(/&#8211;/g, '–')
              .replace(/&#8212;/g, '—')
              .replace(/&quot;|&#0?34;/g, '"')
              .replace(/&nbsp;/g, ' ')
              .replace(/&lt;/g, '<')
              .replace(/&gt;/g, '>')
              .trim())
            .filter(Boolean)
        : []
    } catch {
      return []
    }
  }

  async checkConnection(): Promise<boolean> {
    try {
      await this.request('/users/me')
      return true
    } catch { return false }
  }

  /** Cheap pre-flight so an expensive caller (AI generation) can verify the
   *  site is reachable + authenticated BEFORE spending — without creating a
   *  post. Validates the SAME auth chain createPost() uses (body-auth proxy /
   *  Basic-Auth via request()), NOT the wp-login cookie path: testing wp-login
   *  would falsely fail (and could trip the login breaker) on sites that
   *  publish fine via the proxy. Throws the actionable /setup/wp-doctor error
   *  if the chain is down. */
  async preflightWrite(): Promise<void> {
    // Writes go through the body-auth PROXY; plain reads (checkConnection) use
    // Basic-Auth with NO proxy. Many host WAFs block the Basic-Auth read while
    // allowing the proxy write — so a read check is a false negative. Test the
    // proxy path FIRST (what publishing actually uses); only if there's no
    // proxy (older plugin) fall back to the Basic-Auth read check.
    if (this.apiToken) {
      const viaProxy = await this.tryProxyRequest<unknown>('/users/me', { method: 'GET' })
      if (viaProxy !== null) return // proxy is healthy → createPost will publish
    }
    if (await this.checkConnection()) return
    throw new Error(
      'WordPress isn’t accepting our requests right now. ' +
      'Run the connection doctor at /setup/wp-doctor — it identifies the exact plugin or firewall ' +
      '(Wordfence, SG Security, Cloudflare WAF, etc.) blocking us and gives the click-by-click fix.',
    )
  }

  async updateCurrentUserDisplayName(displayName: string): Promise<void> {
    await this.request('/users/me', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: displayName, nickname: displayName }),
    })
  }

  /**
   * Sync the author profile to WordPress so the (theme-default, byline-linked)
   * author archive page reads as a real author-authority page — bio +
   * website. Author-authority is a 2026 E-E-A-T ranking signal. Only fields
   * that are provided are written (we never fabricate / blank an existing bio).
   */
  async updateCurrentUserProfile(opts: { displayName?: string | null; bio?: string | null; url?: string | null }): Promise<void> {
    const body: Record<string, string> = {}
    if (opts.displayName && opts.displayName.trim()) {
      body.name = opts.displayName.trim()
      body.nickname = opts.displayName.trim()
    }
    if (opts.bio && opts.bio.trim()) body.description = opts.bio.trim()
    if (opts.url && /^https?:\/\//.test(opts.url.trim())) body.url = opts.url.trim()
    if (Object.keys(body).length === 0) return
    await this.request('/users/me', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  }

  // ── Site setup ────────────────────────────────────────────────────────────

  async setSiteSettings(settings: Record<string, unknown>): Promise<void> {
    await this.request('/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    })
  }

  async createCategory(name: string): Promise<number> {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
    const wantName = name.trim().toLowerCase()

    // Look it up first. Match by slug OR name (case-insensitive) — niches
    // with an "&" (e.g. "Home & Kitchen") often have a WP slug that
    // doesn't equal our computed slug, so a slug-only check missed them
    // and we'd fall through to a create that 400s with `term_exists`.
    const findExisting = async (): Promise<number | null> => {
      for (const q of [`/categories?slug=${slug}&per_page=5`,
                        `/categories?search=${encodeURIComponent(name)}&per_page=20`]) {
        try {
          const rows = await this.request<{ id: number; slug: string; name: string }[]>(q)
          const hit = rows.find(c =>
            c.slug === slug || (c.name || '').trim().toLowerCase() === wantName)
          if (hit) return hit.id
        } catch { /* try next */ }
      }
      return null
    }

    const pre = await findExisting()
    if (pre) return pre

    try {
      const created = await this.request<{ id: number }>('/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, slug }),
      })
      return created.id
    } catch (err) {
      // Race or stale-search: another path already created it (WP returns
      // `term_exists`, sometimes with the id in the body). Recover instead
      // of failing the whole re-categorize.
      const m = String(err instanceof Error ? err.message : err).match(/"term_id"\s*:\s*(\d+)/)
      if (m) return parseInt(m[1], 10)
      const found = await findExisting()
      if (found) return found
      throw err
    }
  }

  /** All categories on the site (paged), newest-count first. */
  async listCategories(): Promise<Array<{ id: number; name: string; slug: string; count: number; parent: number }>> {
    const out: Array<{ id: number; name: string; slug: string; count: number; parent: number }> = []
    for (let page = 1; page <= 10; page++) {
      let rows: Array<{ id: number; name: string; slug: string; count: number; parent: number }> = []
      try {
        rows = await this.request(`/categories?per_page=100&page=${page}&orderby=count&order=desc&_fields=id,name,slug,count,parent`)
      } catch { break }
      if (!rows.length) break
      out.push(...rows)
      if (rows.length < 100) break
    }
    return out
  }

  /** Every post id assigned to a category (any status), paged. */
  async getPostIdsInCategory(catId: number): Promise<number[]> {
    const ids: number[] = []
    for (let page = 1; page <= 50; page++) {
      let rows: Array<{ id: number }> = []
      try {
        rows = await this.request(`/posts?categories=${catId}&per_page=100&page=${page}&status=publish,draft,pending,future,private&_fields=id`)
      } catch { break }
      if (!rows.length) break
      ids.push(...rows.map(r => r.id))
      if (rows.length < 100) break
    }
    return ids
  }

  /** Current category ids on a single post. */
  async getPostCategoryIds(postId: number): Promise<number[]> {
    const row = await this.request<{ categories?: number[] }>(`/posts/${postId}?_fields=categories`)
    return Array.isArray(row.categories) ? row.categories : []
  }

  /** Delete a category term (posts are NOT deleted — only the term). */
  async deleteCategory(id: number): Promise<void> {
    await this.request(`/categories/${id}?force=true`, { method: 'DELETE' })
  }

  async createPage(title: string, content: string): Promise<{ id: number; link: string }> {
    if (content.includes('<!,')) content = repairCorruptedBlocks(content) // self-heal, same gate as healBlocks
    return this.request<{ id: number; link: string }>('/pages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, content, status: 'publish' }),
    })
  }

  async createNavMenu(name: string, items: { title: string; url: string }[]): Promise<void> {
    try {
      const menu = await this.request<{ id: number }>('/menus', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, locations: ['primary', 'primary-menu', 'main-menu'] }),
      })
      await Promise.all(
        items.map((item, i) =>
          this.request('/menu-items', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: item.title, url: item.url, menus: menu.id, menu_order: i + 1, type: 'custom', status: 'publish' }),
          }),
        ),
      )
    } catch { /* non-fatal — user can assign menu manually */ }
  }

  // Inject CSS into WordPress Global Styles (block themes, WP 5.9+).
  // Falls back to Customizer additional_css for classic themes.
  // Idempotent — checks for a marker comment before writing.
  async injectGlobalCss(css: string, marker: string): Promise<boolean> {
    const marked = `/* ${marker} */\n${css}`
    // ── Try Global Styles API (block/FSE themes) ──────────────────────────
    try {
      const list = await this.request<{ id: number; styles?: { css?: string } }[]>(
        '/global-styles?per_page=1',
      )
      if (list.length) {
        const { id, styles } = list[0]
        const existing = styles?.css || ''
        if (existing.includes(marker)) return true // already injected
        await this.request(`/global-styles/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ styles: { ...styles, css: existing + '\n' + marked } }),
        })
        return true
      }
    } catch { /* not a block theme or no global styles — try next */ }

    // Classic theme fallback removed — was using wrong endpoint (/posts?type=custom_css)
    // which matched regular posts and corrupted their content. CSS is managed via
    // Customizer Additional CSS instead.
    return false
  }
}

export function createWordPressService(
  siteUrl: string,
  username: string,
  appPassword: string,
  apiToken?: string,
) {
  return new WordPressService(siteUrl, username, appPassword, apiToken)
}
