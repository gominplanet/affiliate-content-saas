// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// MVP CREATOR STUDIO, THE iPHONE APP (mobile/). The app shows MVP's own pages
// in a web view and stands in for SCOUT on the phone, the way SCOUT does on a
// computer: the creator signs in to TRYBE inside the app, and the app makes
// the same TRYBE requests and uploads SCOUT makes, in the creator's own
// account, from the creator's own phone. MVP's server still never talks to
// TRYBE.
//
// So every SCOUT message a page sends (lib/extension-frame sendToExtension)
// goes to the app instead when the page is inside it. The app answers the
// TRYBE upload messages and refuses the rest with 'not-in-app', so a page
// that asks for something the app cannot do hears so, never silence.

/** The app adds this to its web view's user agent (mobile/src/config.ts). */
export const MVP_APP_UA = /MVPCreatorStudio\/[\d.]+/

interface NativeWindow {
  ReactNativeWebView?: { postMessage(data: string): void }
  __MVP_APP__?: { version?: string }
  __mvpNativeReply?: (id: string, result: unknown) => void
}

const w = (): NativeWindow | null => (typeof window === 'undefined' ? null : (window as unknown as NativeWindow))

/** Is this page running inside MVP Creator Studio? */
export function isMvpApp(): boolean {
  const win = w()
  if (!win || !win.ReactNativeWebView) return false
  return !!win.__MVP_APP__ || (typeof navigator !== 'undefined' && MVP_APP_UA.test(navigator.userAgent || ''))
}

/** The app's version, when inside it. */
export function mvpAppVersion(): string | null {
  const win = w()
  return isMvpApp() ? (win?.__MVP_APP__?.version || (navigator.userAgent.match(MVP_APP_UA)?.[0].split('/')[1] ?? null)) : null
}

const pending = new Map<string, (v: unknown) => void>()
let seq = 0

function listen(win: NativeWindow) {
  if (win.__mvpNativeReply) return
  win.__mvpNativeReply = (id: string, result: unknown) => {
    const done = pending.get(id)
    if (done) { pending.delete(id); done(result) }
  }
}

/** One message to the app, answered or null on timeout. Never throws. */
export function sendToNative<T>(message: unknown, timeoutMs: number): Promise<T | null> {
  const win = w()
  if (!win?.ReactNativeWebView) return Promise.resolve(null)
  listen(win)
  const id = `n${Date.now().toString(36)}${(seq++).toString(36)}`
  return new Promise<T | null>((resolve) => {
    const timer = setTimeout(() => { pending.delete(id); resolve(null) }, timeoutMs)
    pending.set(id, (v) => { clearTimeout(timer); resolve((v ?? null) as T | null) })
    try {
      win.ReactNativeWebView!.postMessage(JSON.stringify({ __mvpNative: id, message }))
    } catch {
      clearTimeout(timer); pending.delete(id); resolve(null)
    }
  })
}
