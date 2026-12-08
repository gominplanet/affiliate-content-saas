// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// MVP CREATOR STUDIO, the iOS app (mobile/). It shows MVP's TRYBE page and
// stands in for SCOUT on the phone: TRYBE requests run inside the creator's
// own TRYBE page on their own phone, never from MVP's server. Sending from
// the app stays admin only until TRYBE answers the permission message.

import { readFileSync, existsSync } from 'node:fs'
import { canUsePreview } from '../lib/labs-preview'

// MOBILE/ IS NOT ON VERCEL. .vercelignore leaves it out of the web upload (on
// purpose, checked at the bottom), and this test imported from it, so every
// Vercel build failed on a missing module before deploying anything. The app's
// own checks run wherever mobile/ exists (a checkout, CI); on Vercel the web
// side is still checked, and the log says which half ran.
const HAS_APP = existsSync('mobile/src/trybe-page.ts') || existsSync('mobile/src/trybe-page.tsx')

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

async function appChecks() {
// Paths built at run time, so the web build's type check never looks for a
// folder that is not uploaded.
const APP_SRC = ['..', 'mobile', 'src'].join('/')
type Allow = (method: string, url: string, body: unknown) => boolean
const { TRYBE_HOOK } = (await import(`${APP_SRC}/trybe-page`)) as { TRYBE_HOOK: string }
const { trybeAllowed, TRYBE_APP_ALLOW } = (await import(`${APP_SRC}/trybe-allow`)) as { trybeAllowed: Allow; TRYBE_APP_ALLOW: Array<{ re: RegExp }> }
// ── the page code is SCOUT's, word for word ──
check('the TRYBE hook is SCOUT\'s trybe-hook.js exactly', TRYBE_HOOK === read('extension/trybe-hook.js'))

// ── the app only makes content requests ──
const B = 'brand-123'
check('brand details, products and submissions are allowed', trybeAllowed('GET', `/backend/api/creator/v2/brands/${B}/details`, undefined) && trybeAllowed('GET', `/backend/api/creator/v2/brands/${B}/submissions`, undefined))
check('the upload steps are allowed', trybeAllowed('POST', '/backend/api/creator/submissions/upload-url', { a: 1 }) && trybeAllowed('POST', '/backend/api/creator/submissions/multipart/initiate', { a: 1 }))
const banned = TRYBE_APP_ALLOW.map((r) => r.re.source).join(' ')
check('no request, chat, invite or message path is on the list', !/request|chat|invite|message|join/i.test(banned), banned)
check('a join request is refused', !trybeAllowed('POST', `/backend/api/creator/v2/brands/${B}/request`, { message: 'hi' }))
check('another site is refused', !trybeAllowed('GET', `https://evil.example/backend/api/creator/v2/brands/${B}/details`, undefined))
check('a GET with a body is refused', !trybeAllowed('GET', `/backend/api/creator/v2/brands/${B}/details`, { x: 1 }))
check('an oversized body is refused', !trybeAllowed('POST', '/backend/api/creator/submissions/upload-url', { x: 'a'.repeat(20001) }))
check('the app is known by its own name in the user agent', /MVPCreatorStudio/.test(read('lib/mvp-app.ts')) && /MVPCreatorStudio/.test(read('mobile/src/config.ts')))
check('the app only answers MVP\'s own pages', /MVP_HOSTS/.test(read('mobile/App.tsx')))
}

// ── MVP's page talks to the app instead of SCOUT inside the app ──
const FRAME = read('lib/extension-frame.ts')
check('sendToExtension routes to the app when inside it', /if \(isMvpApp\(\)\)[\s\S]{0,300}sendToNative/.test(FRAME))
check('the web side knows the app by its own name', /MVPCreatorStudio/.test(read('lib/mvp-app.ts')))

// ── sending from the app is admin only for now ──
check('trybe_app_send is admin only', canUsePreview('trybe_app_send', 'admin') && !canUsePreview('trybe_app_send', 'pro' as never))
check('the phone page only shows Send when the gate allows it', /canUsePreview\('trybe_app_send'/.test(read('components/labs/TrybePhone.tsx')))

// ── the web build leaves the app out ──
check('the web build skips mobile/', /"mobile"/.test(read('tsconfig.json')) && (!existsSync('.vercelignore') || /^mobile$/m.test(read('.vercelignore'))))

async function main() {
  if (HAS_APP) await appChecks()
  if (failures.length) { console.error(`mvp app: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
  console.log(HAS_APP
    ? 'mvp app: SCOUT\'s hook word for word, content requests only, MVP talks to the app in place of SCOUT, Send is admin only'
    : 'mvp app: web side checked (MVP talks to the app in place of SCOUT, Send is admin only); mobile/ is not in this upload, so the app\'s own checks did not run here')
}
main().catch((e) => { console.error(e); process.exit(1) })
