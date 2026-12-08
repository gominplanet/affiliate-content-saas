// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// MVP CREATOR STUDIO, the iOS app (mobile/). It shows MVP's TRYBE page and
// stands in for SCOUT on the phone: TRYBE requests run inside the creator's
// own TRYBE page on their own phone, never from MVP's server. Sending from
// the app stays admin only until TRYBE answers the permission message.

import { readFileSync } from 'node:fs'
import { TRYBE_HOOK } from '../mobile/src/trybe-page'
import { trybeAllowed, TRYBE_APP_ALLOW } from '../mobile/src/trybe-allow'
import { canUsePreview } from '../lib/labs-preview'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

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

// ── MVP's page talks to the app instead of SCOUT inside the app ──
const FRAME = read('lib/extension-frame.ts')
check('sendToExtension routes to the app when inside it', /if \(isMvpApp\(\)\)[\s\S]{0,300}sendToNative/.test(FRAME))
const APP = read('lib/mvp-app.ts')
check('the app is known by its own name in the user agent', /MVPCreatorStudio/.test(APP) && /MVPCreatorStudio/.test(read('mobile/src/config.ts')))
check('the app only answers MVP\'s own pages', /MVP_HOSTS/.test(read('mobile/App.tsx')))

// ── sending from the app is admin only for now ──
check('trybe_app_send is admin only', canUsePreview('trybe_app_send', 'admin') && !canUsePreview('trybe_app_send', 'pro' as never))
check('the phone page only shows Send when the gate allows it', /canUsePreview\('trybe_app_send'/.test(read('components/labs/TrybePhone.tsx')))

// ── the web build leaves the app out ──
check('the web build skips mobile/', /"mobile"/.test(read('tsconfig.json')) && /^mobile$/m.test(read('.vercelignore')))

if (failures.length) { console.error(`mvp app: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('mvp app: SCOUT\'s hook word for word, content requests only, MVP talks to the app in place of SCOUT, Send is admin only')
