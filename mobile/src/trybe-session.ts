// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE CREATOR'S TRYBE, INSIDE THE APP. One TRYBE web view lives behind MVP's
// for the whole time the app is open, the way SCOUT keeps one TRYBE tab: it
// holds TRYBE's sign-in, and every TRYBE request is made from inside it.
//
//   run      a piece of code in TRYBE's page, answered through postMessage
//   probe    signed in right now?
//   renew    TRYBE's sign-in lasts an hour; reloading its page renews it
//   signIn   show the TRYBE screen so the creator signs in, and wait
//   api      one allowed TRYBE request (trybe-allow.ts), with all of the above
//
// Answers are SCOUT's shapes, so MVP's pages read them the same way.

/** The two WebView methods the session uses. */
export type TrybeView = { injectJavaScript(script: string): void; reload(): void }
import { API_FN, PROBE_FN } from './trybe-page'
import { trybeAllowed } from './trybe-allow'

type Pending = (v: unknown) => void
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export interface TrybeApiResult { ok: boolean; status?: number; json?: unknown; text?: string | null; error?: string; signedIn?: boolean }

export class TrybeSession {
  private view: TrybeView | null = null
  private pending = new Map<string, Pending>()
  private loadWaiters: Array<() => void> = []
  private seq = 0
  private signingIn: Promise<boolean> | null = null
  private sheetClosed = false
  /** The app shows or hides the TRYBE screen when this is called. */
  onSheet: (open: boolean) => void = () => {}

  attach(view: TrybeView | null) { this.view = view }

  /** TRYBE's web view posted something: an answer to one of ours, or nothing we know. */
  onMessage(data: string) {
    let m: { __rid?: string; r?: unknown } | null = null
    try { m = JSON.parse(data) } catch { return }
    if (!m || typeof m.__rid !== 'string') return
    const done = this.pending.get(m.__rid)
    if (done) { this.pending.delete(m.__rid); done(m.r) }
  }

  onLoadEnd() {
    const w = this.loadWaiters; this.loadWaiters = []
    w.forEach((f) => f())
  }

  /** The creator closed the TRYBE screen. */
  sheetDismissed() { this.sheetClosed = true; this.onSheet(false) }

  run<T>(fnSource: string, args: unknown[], timeoutMs: number): Promise<T | null> {
    const view = this.view
    if (!view) return Promise.resolve(null)
    const rid = `r${Date.now().toString(36)}${(this.seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`
    return new Promise<T | null>((resolve) => {
      const timer = setTimeout(() => { this.pending.delete(rid); resolve(null) }, timeoutMs)
      this.pending.set(rid, (v) => { clearTimeout(timer); resolve(v as T) })
      const call = `(async function(){var post=function(r){window.ReactNativeWebView.postMessage(JSON.stringify({__rid:${JSON.stringify(rid)},r:r}))};` +
        `try{post(await (${fnSource}).apply(null, ${JSON.stringify(args)}))}catch(e){post({ok:false,error:'page-error: '+(e&&e.message?e.message:String(e))})}})();true;`
      view.injectJavaScript(call)
    })
  }

  async probe(): Promise<{ signedIn: boolean; path?: string } | null> {
    return this.run<{ signedIn: boolean; path?: string }>(PROBE_FN, [], 5000)
  }

  private waitForLoad(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const t = setTimeout(resolve, ms)
      this.loadWaiters.push(() => { clearTimeout(t); resolve() })
    })
  }

  /** Reload TRYBE so its page renews the sign-in, then up to 8s for it. */
  async renew(): Promise<boolean> {
    if (!this.view) return false
    this.view.reload()
    await this.waitForLoad(25_000)
    for (let i = 0; i < 8; i++) {
      const p = await this.probe()
      if (p?.signedIn) return true
      await sleep(1000)
    }
    return false
  }

  /** Show the TRYBE screen until the creator is signed in (true), closes it,
   *  or five minutes pass (false). One at a time. */
  signIn(): Promise<boolean> {
    if (this.signingIn) return this.signingIn
    this.signingIn = (async () => {
      this.sheetClosed = false
      this.onSheet(true)
      const until = Date.now() + 5 * 60_000
      while (Date.now() < until && !this.sheetClosed) {
        const p = await this.probe()
        if (p?.signedIn) { this.onSheet(false); return true }
        await sleep(1500)
      }
      this.onSheet(false)
      return false
    })().finally(() => { this.signingIn = null })
    return this.signingIn
  }

  /** Signed in, renewing quietly first and asking the creator only if that fails. */
  async ensureSignedIn(ask: boolean): Promise<boolean> {
    const p = await this.probe()
    if (p?.signedIn) return true
    if (await this.renew()) return true
    return ask ? this.signIn() : false
  }

  async api(method: unknown, path: unknown, body: unknown): Promise<TrybeApiResult> {
    const m = String(method || 'GET').toUpperCase()
    const p = String(path || '')
    const b = body === undefined ? null : body
    if (!trybeAllowed(m, p, b)) return { ok: false, error: 'not-allowed' }
    if (!(await this.ensureSignedIn(true))) return { ok: false, status: 401, error: 'not-signed-in', signedIn: false }
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await this.run<TrybeApiResult>(API_FN, [m, p, b], 80_000)
      if (!r) return { ok: false, error: 'no-answer-from-page' }
      const expired = r.error === 'sign-in-expired' || r.status === 401
      if (!expired || attempt === 1) return r.error === 'sign-in-expired' ? { ...r, status: 401, error: 'not-signed-in' } : r
      if (!(await this.ensureSignedIn(true))) return { ok: false, status: 401, error: 'not-signed-in', signedIn: false }
    }
    return { ok: false, error: 'not-signed-in', signedIn: false }
  }
}
