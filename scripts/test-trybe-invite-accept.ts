// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ACCEPT A BRAND'S INVITE FROM MVP (Seb, 2026-12-03: "be able to quickly
// accept those invites"). TRYBE's own Accept Invite button, seen in Seb's
// Chrome: PATCH /backend/api/discovery/creators/me/invites/<invite id> with
// { action: 'accept' }. SCOUT 1.62.0 sends that and nothing else; MVP finds the
// invite's id in the creator's own invites, sends it, reads the list again,
// and says what happened.

import * as React from 'react'
import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { findInviteId, acceptInvite, inviteAcceptPath, INVITES_LIST_PATH, INVITE_ACCEPT_BODY } from '../lib/trybe-invite-accept'
import { SCOUT_LATEST_VERSION, SCOUT_TRYBE_ACCEPT_MIN_VERSION } from '../lib/scout-version'
import { SCOUT_RELEASES } from '../lib/scout-news'
import TrybeInvites from '../components/labs/TrybeInvites'

;(globalThis as unknown as { React: typeof React }).React = React

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 400)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[–—]| - /

const BRAND = '32adb369-5aaa-4bbb-8ccc-000000000001'
const INVITE = 'c3621e19-70f2-403b-b018-aee480b677f6'

// ── the invite's id, found in the creator's own invites ──
check('the address TRYBE’s own Accept uses, and its one body', inviteAcceptPath(INVITE) === '/backend/api/discovery/creators/me/invites/c3621e19-70f2-403b-b018-aee480b677f6' && JSON.stringify(INVITE_ACCEPT_BODY) === '{"action":"accept"}')
check('an invite listed with the brand’s id beside it', findInviteId({ success: true, data: [{ id: INVITE, brandId: BRAND, status: 'pending' }] }, BRAND) === INVITE)
check('an invite listed with the brand inside it', findInviteId({ data: { invites: [{ id: 'other-invite-1', brand: { id: 'someone-else' } }, { id: INVITE, brand: { id: BRAND, name: 'Feel Goods' } }] } }, BRAND) === INVITE)
check('an invite id under its own name', findInviteId([{ inviteId: INVITE, brand_id: BRAND }], BRAND) === INVITE)
check('the brand’s own id is never taken for the invite’s', findInviteId({ data: [{ id: BRAND, brandId: BRAND }] }, BRAND) === null)
check('an invite TRYBE already settled is not one to accept', findInviteId({ data: [{ id: INVITE, brandId: BRAND, status: 'accepted' }] }, BRAND) === null && findInviteId({ data: [{ id: INVITE, brandId: BRAND, status: 'declined' }] }, BRAND) === null)
check('no entry about the brand: no id', findInviteId({ data: [] }, BRAND) === null && findInviteId(null, BRAND) === null)

// ── accepting: what is sent, and what is said ──
type Call = { m: string; p: string; b?: unknown }
const run = async (answers: Array<{ ok: boolean; status?: number; json?: unknown; error?: string } | 'throw'>) => {
  const calls: Call[] = []
  let i = 0
  const res = await acceptInvite({ brandId: BRAND, name: 'Feel Goods', ask: async (m, p, b) => { calls.push({ m, p, b }); const a = answers[i++]; if (!a || a === 'throw') throw new Error('gone'); return a } })
  return { res, calls }
}
const listed = { ok: true, json: { success: true, data: [{ id: INVITE, brandId: BRAND, status: 'pending' }] } }
const gone = { ok: true, json: { success: true, data: [] } }

;(async () => {
  const ok = await run([listed, { ok: true, status: 200, json: { success: true } }, gone])
  check('accepted: the list read, TRYBE’s own Accept sent once, the list read again and the invite gone', ok.res.ok === true && ok.res.ok && ok.res.checked === 'gone' && ok.calls.length === 3 && ok.calls[1].m === 'PATCH' && ok.calls[1].p === inviteAcceptPath(INVITE) && JSON.stringify(ok.calls[1].b) === '{"action":"accept"}' && ok.calls[0].m === 'GET' && ok.calls[0].p === INVITES_LIST_PATH, ok)
  const unread = await run([listed, { ok: true, status: 200, json: { success: true } }, { ok: false, status: 500 }])
  check('accepted, but the list could not be read again: said as such', unread.res.ok === true && unread.res.ok && unread.res.checked === 'not-read')
  const noList = await run([{ ok: false, status: 401, error: 'TRYBE is signed out in this Chrome.' }])
  check('the invites could not be read: nothing is sent, and said', !noList.res.ok && noList.res.why === 'no-list' && noList.calls.length === 1 && /Nothing was accepted/.test(noList.res.said) && /signed out/.test(noList.res.said))
  const noId = await run([gone])
  check('no open invite from the brand: nothing is sent, and said', !noId.res.ok && noId.res.why === 'no-id' && noId.calls.length === 1 && /no open invite from Feel Goods/.test(noId.res.said))
  const refused = await run([listed, { ok: false, status: 400, json: { success: false, message: 'Invite expired' } }])
  check('TRYBE refused: said with TRYBE’s own words, never as accepted', !refused.res.ok && refused.res.why === 'refused' && /Invite expired/.test(refused.res.said) && refused.calls.length === 2)
  const saidNo = await run([listed, { ok: true, status: 200, json: { success: false, message: 'Not allowed' } }])
  check('TRYBE answered 200 but said no: not accepted', !saidNo.res.ok && saidNo.res.why === 'refused' && /Not allowed/.test(saidNo.res.said))
  const still = await run([listed, { ok: true, status: 200, json: { success: true } }, listed])
  check('TRYBE said yes but still lists it: said, never as accepted', !still.res.ok && still.res.why === 'still-listed' && /still lists Feel Goods/.test(still.res.said))
  const dropped = await run([listed, 'throw'])
  check('SCOUT gone mid send: never said as accepted', !dropped.res.ok && dropped.res.why === 'refused')
  check('no dashes in what is said', ![noList, noId, refused, still].some((x) => !x.res.ok && DASH.test(x.res.said)))

  // ── SCOUT 1.62.0: that request, with that body, and nothing else ──
  const BG = read('extension/background.js'), MF = JSON.parse(read('extension/manifest.json'))
  check('SCOUT allows the one PATCH, to an invite, and only TRYBE’s own Accept body', BG.includes("{ method: 'PATCH', re: /^\\/backend\\/api\\/discovery\\/creators\\/me\\/invites\\/[A-Za-z0-9-]{6,80}$/ },") && BG.includes(`const TRYBE_INVITE_ACCEPT_BODY = '{"action":"accept"}'`) && BG.includes("if (m === 'PATCH' && JSON.stringify(body) !== TRYBE_INVITE_ACCEPT_BODY) return { ok: false, error: 'not-allowed' }") && (BG.match(/method: 'PATCH'/g) || []).length === 1)
  check('SCOUT 1.62.0 everywhere it is named', MF.version === '1.62.0' && SCOUT_LATEST_VERSION === '1.62.0' && SCOUT_TRYBE_ACCEPT_MIN_VERSION === '1.62.0' && SCOUT_RELEASES[0]?.version === '1.62.0' && /Latest release: \*\*1\.62\.0\*\*/.test(read('extension/CHROME-WEB-STORE.md')))
  check('its news line is short and has no dashes', SCOUT_RELEASES[0].notes.every((n) => n.text.length <= 110 && !DASH.test(n.text)))

  // ── on the Invites page ──
  const h = React.createElement
  const noop = () => {}
  const inv = { brandId: BRAND, name: 'Feel Goods', pendingRequest: false, pendingInvite: true }
  const base = { read: { at: Date.parse('2026-12-03T18:00:00Z'), complete: true, pages: 80, invites: [inv] }, scout: true, onOpen: noop, onScripts: noop, onReadAgain: noop }
  const text = (x: string) => x.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;|&rsquo;/g, '’').replace(/\s+/g, ' ')
  const withAccept = text(renderToString(h(TrybeInvites, { ...base, accept: async () => ({ ok: true as const, inviteId: INVITE, checked: 'gone' as const }) })))
  check('with SCOUT 1.62.0: Accept on each invite, Open on TRYBE beside it, and how it works', / Accept /.test(withAccept) && /Open on TRYBE/.test(withAccept) && !/Accept on TRYBE/.test(withAccept) && /SCOUT accepts the invite on TRYBE for you, exactly as TRYBE’s own Accept Invite button does\. To decline, open it on TRYBE\./.test(withAccept))
  const older = text(renderToString(h(TrybeInvites, { ...base, acceptNeedsUpdate: true })))
  check('an older SCOUT: Accept on TRYBE, and update SCOUT to accept here', /Accept on TRYBE/.test(older) && /Update SCOUT to 1\.62\.0 to accept right here\./.test(older))
  const C = read('components/labs/TrybeInvites.tsx')
  check('the card says accepted only from TRYBE’s answer, and why not otherwise', /accepted = Object\.entries\(acc\)\.filter\(\(\[, v\]\) => v\.res\?\.ok\)/.test(C) && /role="alert"/.test(C) && /Accepted on TRYBE: /.test(C) && /TRYBE said yes; MVP could not read your invites again to see it gone\./.test(C))

  const O = read('components/labs/TrybeOutreach.tsx')
  check('the TRYBE page accepts through SCOUT 1.62.0 only, then drops the brand from the list, the count and the menu', /const canAccept = canRequests && scoutAtLeast\(scoutVersion, SCOUT_TRYBE_ACCEPT_MIN_VERSION\)/.test(O) && /acceptInvite\(\{ brandId, name, ask: \(m, p, b\) => requestTrybeApi\(m, p, b\) \}\)/.test(O) && /if \(res\.ok && requests\)/.test(O) && /void reportTrybeInvites\(invitesSnapshot\(next\.invites\), next\.complete\)/.test(O) && /accept=\{canAccept \? acceptHere : undefined\} acceptNeedsUpdate=\{!canAccept\}/.test(O))
  check('MVP can ask SCOUT for a PATCH', /export async function requestTrybeApi\(method: 'GET' \| 'POST' \| 'DELETE' \| 'PATCH'/.test(read('lib/extension-frame.ts')))

  if (failures.length) { console.error(`trybe invite accept: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
  console.log('trybe invite accept: TRYBE’s own Accept, found by the invite’s id, sent once through SCOUT 1.62.0 with its one body, read back, and said as it happened')
})()
