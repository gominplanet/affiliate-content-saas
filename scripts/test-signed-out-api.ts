// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A signed-out call made by code gets 401 words; a page the browser opens is
// still sent to /login (lib/page-visit, middleware.ts). Before, fetch followed
// the redirect to the login page's HTML with a 200 and screens showed nothing.

import { readFileSync } from 'node:fs'
import { isPageVisit, signedOutApiCall, SIGNED_OUT_WORDS } from '../lib/page-visit'

const fails: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) fails.push(name) }
const h = (o: Record<string, string>) => ({ get: (k: string) => o[k.toLowerCase()] ?? null })

// What browsers send.
const fetchGet = h({ 'sec-fetch-mode': 'cors', accept: '*/*' })
const fetchPost = h({ 'sec-fetch-mode': 'cors', accept: '*/*', 'content-type': 'application/json' })
const linkClick = h({ 'sec-fetch-mode': 'navigate', accept: 'text/html,application/xhtml+xml,*/*;q=0.8' })
const formPost = h({ 'sec-fetch-mode': 'navigate', accept: 'text/html,*/*' })
const oldBrowserPage = h({ accept: 'text/html,*/*' })
const extensionCall = h({ accept: '*/*' })
const fetchAskingHtml = h({ 'sec-fetch-mode': 'cors', accept: 'text/html' })

check('a page fetch (GET) is not a page visit', !isPageVisit('GET', fetchGet))
check('a page fetch (POST) is not a page visit', !isPageVisit('POST', fetchPost))
check('a link or the address bar is a page visit', isPageVisit('GET', linkClick))
check('a form the browser submits is a page visit', isPageVisit('POST', formPost))
check('an older browser asking for HTML is a page visit', isPageVisit('GET', oldBrowserPage))
check('SCOUT\u2019s calls (no fetch mode, any type) are not page visits', !isPageVisit('POST', extensionCall) && !isPageVisit('GET', extensionCall))
check('a fetch that asks for HTML is still a call made by code', !isPageVisit('GET', fetchAskingHtml))

check('a signed-out data call to the API gets 401', signedOutApiCall('/api/labs/trybe', 'POST', fetchPost) && signedOutApiCall('/api/epc/ingest', 'POST', extensionCall))
check('a signed-out download link to the API still goes to sign in', !signedOutApiCall('/api/download/x', 'GET', linkClick))
check('a signed-out page is never answered 401', !signedOutApiCall('/trybe', 'GET', fetchGet) && !signedOutApiCall('/api', 'POST', fetchPost) && !signedOutApiCall('/apis/x', 'POST', fetchPost))
check('the words say what happened and what to do, with no dashes', /signed out of MVP/.test(SIGNED_OUT_WORDS) && /Sign in again/.test(SIGNED_OUT_WORDS) && !/[\u2013\u2014]| - /.test(SIGNED_OUT_WORDS))

const M = readFileSync('middleware.ts', 'utf8')
const gate = M.indexOf('if (!session && !isPublic(pathname) && !isPublicRoot(pathname)) {')
const call = M.indexOf('if (signedOutApiCall(pathname, request.method, request.headers)) {')
const login = M.indexOf("url.pathname = '/login'", gate)
check('the middleware answers 401 JSON inside the signed-out gate, before the /login redirect', gate > 0 && call > gate && login > call && /return NextResponse\.json\(\{ error: SIGNED_OUT_WORDS, signedOut: true \}, \{ status: 401/.test(M))
check('internal service calls still pass before any of this', M.indexOf("request.headers.has('x-mvp-service')") > 0 && M.indexOf("request.headers.has('x-mvp-service')") < gate)
check('lib/page-visit has no imports', !/^import /m.test(readFileSync('lib/page-visit.ts', 'utf8')))

if (fails.length) { console.error(`\u274c signed-out-api: ${fails.length} failure(s)\n${fails.map((f) => `   \u2022 ${f}`).join('\n')}`); process.exit(1) }
console.log('\u2705 signed-out-api: a signed-out call made by code is told so (401); a page the browser opens still goes to sign in')
