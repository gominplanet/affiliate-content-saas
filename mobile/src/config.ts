// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// MVP Creator Studio: where the app points, and how it names itself.

/** MVP's TRYBE page. On a phone it opens as TRYBE on your phone (TrybePhone). */
export const MVP_START_URL = 'https://www.mvpaffiliate.io/trybe'

/** Hosts the app keeps inside itself. Any other page opens in Safari. */
export const MVP_HOSTS = /(^|\.)mvpaffiliate\.io$/i

/** TRYBE, where the creator signs in and where every TRYBE request goes. */
export const TRYBE_ORIGIN = 'https://jointrybe.com'
export const TRYBE_START_URL = 'https://jointrybe.com/creator'

/** Added to the web view's user agent; MVP's pages read it (lib/mvp-app.ts). */
export const APP_VERSION = '1.0.0'
export const APP_UA_NAME = `MVPCreatorStudio/${APP_VERSION}`
