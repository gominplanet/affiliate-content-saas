// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ACCEPT A BRAND'S INVITE FROM MVP (Seb, 2026-12-03: "be able to quickly
// accept those invites"). All seen in Seb's own Chrome on TRYBE:
// - TRYBE's own Accept Invite button: PATCH
//   /backend/api/discovery/creators/me/invites/<invite id> with { action: 'accept' }.
// - The invite's id is the brand profile's inviteRequestId, read by TRYBE's own
//   invite window from /backend/api/discovery/brands/<brand>/profiles/<profile>?context=desktop
//   (EFLAME DETECTIVE: profile e2360f63-..., inviteRequestId ce3c1c59-...).
// SCOUT 1.62.1 reads that profile and sends that PATCH, with that body only.

import * as React from 'react'
import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { findInviteId, acceptInvite, inviteAcceptPath, profilePath, readProfileInvite, INVITES_LIST_PATH } from '../lib/trybe-invite-accept'
import { readDiscoveryPage } from '../lib/trybe-invites'
import { SCOUT_LATEST_VERSION, SCOUT_TRYBE_ACCEPT_MIN_VERSION } from '../lib/scout-version'
import { SCOUT_RELEASES } from '../lib/scout-news'
import TrybeInvites from '../components/labs/TrybeInvites'

;(globalThis as unknown as { React: typeof React }).React = React

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 400)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[–—]| - /

// EFLAME DETECTIVE's profile as TRYBE answered it in Seb's Chrome (the fields that matter).
const BRAND = '69de2fb3-3e67-40ca-9cd2-3996aadebc25'
const PROFILE = 'e2360f63-292e-4b51-9a4e-68c3bd0f4e48'
const INVITE = 'ce3c1c59-ef11-43b0-b2e4-5ed72dd3b826'
const open = { success: true, data: { id: PROFILE, brandId: BRAND, brand: { id: BRAND, name: 'EFLAME DETECTIVE' }, hasPendingInvite: true, hasPendingRequest: false, inviteRequestId: INVITE, pendingRequestId: null, inquiryRequestId: null }, requestId: 'eca15051' }
const gone = { success: true, data: { ...open.data, hasPendingInvite: false, inviteRequestId: null } }

// ── where the invite's id is ──
check('the address TRYBE’s own Accept uses', inviteAcceptPath(INVITE) === '/backend/api/discovery/creators/me/invites/ce3c1c59-ef11-43b0-b2e4-5ed72dd3b826')
check('the brand profile TRYBE’s invite window reads', profilePath(BRAND, PROFILE) === `/backend/api/discovery/brands/${BRAND}/profiles/${PROFILE}?context=desktop` && profilePath('x', PROFILE) === null)
check('the profile says the invite is open, and its id', JSON.stringify(readProfileInvite(open)) === JSON.stringify({ pending: true, inviteId: INVITE }) && JSON.stringify(readProfileInvite(gone)) === JSON.stringify({ pending: false, inviteId: null }) && readProfileInvite(null).pending === null)
const page = readDiscoveryPage({ data: [{ ...open.data }, { id: 'p-other-1', brandId: 'brand-bbbb2', brand: { name: 'Oros' }, hasPendingInvite: false, inviteRequestId: 'should-not-be-kept' }] })
check('the brand list entry keeps the profile id, and the invite id only while the invite is open', page.flags[0].profileId === PROFILE && page.flags[0].inviteId === INVITE && page.flags[1].profileId === 'p-other-1' && page.flags[1].inviteId === undefined, page.flags)
check('a list of the creator’s invites, should TRYBE have one: the entry about the brand, never the brand’s own id, never a settled one', findInviteId({ data: [{ id: INVITE, brandId: BRAND, status: 'pending' }] }, BRAND) === INVITE && findInviteId({ data: [{ id: BRAND, brandId: BRAND }] }, BRAND) === null && findInviteId({ data: [{ id: INVITE, brandId: BRAND, status: 'accepted' }] }, BRAND) === null)

// ── accepting: what is sent, and what is said ──
type Answer = { ok: boolean; status?: number; json?: unknown; error?: string }
const run = async (answers: Array<Answer | 'throw'>, ids: { profileId?: string | null; inviteId?: string | null } = { profileId: PROFILE }) => {
  const calls: Array<{ m: string; p: string; b?: unknown }> = []
  let i = 0
  const res = await acceptInvite({ brandId: BRAND, name: 'EFLAME DETECTIVE', ...ids, ask: async (m, p, b) => { calls.push({ m, p, b }); const a = answers[i++]; if (!a || a === 'throw') throw new Error('gone'); return a } })
  return { res, calls }
}
const ok200 = { ok: true, status: 200, json: { success: true } }

;(async () => {
  const yes = await run([{ ok: true, json: open }, ok200, { ok: true, json: gone }])
  check('accepted: the profile read, TRYBE’s own Accept sent once to the invite’s id, the profile read again with no invite', yes.res.ok && yes.res.checked === 'gone' && yes.res.inviteId === INVITE && yes.calls.length === 3 && yes.calls[0].m === 'GET' && yes.calls[0].p === profilePath(BRAND, PROFILE) && yes.calls[1].m === 'PATCH' && yes.calls[1].p === inviteAcceptPath(INVITE) && JSON.stringify(yes.calls[1].b) === '{"action":"accept"}' && yes.calls[2].p === profilePath(BRAND, PROFILE), yes)
  const fresh = await run([{ ok: true, json: open }, ok200, { ok: true, json: gone }], { profileId: PROFILE, inviteId: 'old-invite-id-1' })
  check('the profile’s id now wins over the one kept from the list', fresh.calls[1].p === inviteAcceptPath(INVITE))
  const fromList = await run([ok200], { inviteId: INVITE })
  check('with only the invite id from the list: sent, and said as not read back', fromList.res.ok && fromList.res.checked === 'not-read' && fromList.calls.length === 1 && fromList.calls[0].m === 'PATCH')
  const notOpen = await run([{ ok: true, json: gone }])
  check('the invite is no longer open: nothing is sent, and said', !notOpen.res.ok && notOpen.res.why === 'not-open' && notOpen.calls.length === 1 && /no longer shows an open invite from EFLAME DETECTIVE/.test(notOpen.res.said) && /Nothing was sent/.test(notOpen.res.said))
  const noRead = await run([{ ok: false, status: 401, error: 'TRYBE is signed out in this Chrome.' }, { ok: false, status: 404 }])
  check('the profile could not be read: nothing is sent, and said with why', !noRead.res.ok && noRead.res.why === 'no-read' && !noRead.calls.some((c) => c.m === 'PATCH') && /signed out/.test(noRead.res.said) && /Nothing was accepted/.test(noRead.res.said))
  const noId = await run([{ ok: true, json: { data: { hasPendingInvite: true } } }, { ok: true, json: { data: [] } }])
  check('open but no id anywhere: nothing is sent, and says what to do', !noId.res.ok && noId.res.why === 'no-id' && !noId.calls.some((c) => c.m === 'PATCH') && noId.calls[1].p === INVITES_LIST_PATH && /Press Check again, then Accept/.test(noId.res.said))
  const refused = await run([{ ok: true, json: open }, { ok: false, status: 400, json: { success: false, message: 'Invite expired' } }])
  check('TRYBE refused: said in TRYBE’s own words, never as accepted', !refused.res.ok && refused.res.why === 'refused' && /Invite expired/.test(refused.res.said) && refused.calls.length === 2)
  const saidNo = await run([{ ok: true, json: open }, { ok: true, status: 200, json: { success: false, message: 'Not allowed' } }])
  check('TRYBE answered 200 but said no: not accepted', !saidNo.res.ok && saidNo.res.why === 'refused' && /Not allowed/.test(saidNo.res.said))
  const still = await run([{ ok: true, json: open }, ok200, { ok: true, json: open }])
  check('TRYBE said yes but still shows it open: said, never as accepted', !still.res.ok && still.res.why === 'still-open' && /still shows EFLAME DETECTIVE’s invite as open|still shows EFLAME DETECTIVE's invite as open/.test(still.res.said))
  const unread = await run([{ ok: true, json: open }, ok200, { ok: false, status: 500 }])
  check('accepted, but the profile could not be read again: said as such', unread.res.ok && unread.res.checked === 'not-read')
  const dropped = await run([{ ok: true, json: open }, 'throw'])
  check('SCOUT gone mid send: never said as accepted, and says to check TRYBE before pressing again', !dropped.res.ok && dropped.res.why === 'refused' && /Check TRYBE before pressing again/.test(dropped.res.said))
  check('no dashes in what is said', ![notOpen, noRead, noId, refused, still, dropped].some((x) => !x.res.ok && DASH.test(x.res.said)))

  // ── SCOUT 1.62.1: the profile read, that PATCH with that body, and nothing else ──
  const BG = read('extension/background.js'), MF = JSON.parse(read('extension/manifest.json'))
  check('SCOUT allows the one PATCH, to an invite, and only TRYBE’s own Accept body', BG.includes("{ method: 'PATCH', re: /^\\/backend\\/api\\/discovery\\/creators\\/me\\/invites\\/[A-Za-z0-9-]{6,80}$/ },") && BG.includes(`const TRYBE_INVITE_ACCEPT_BODY = '{"action":"accept"}'`) && BG.includes("if (m === 'PATCH' && JSON.stringify(body) !== TRYBE_INVITE_ACCEPT_BODY) return { ok: false, error: 'not-allowed' }") && (BG.match(/method: 'PATCH'/g) || []).length === 1)
  check('SCOUT reads the brand’s profile as TRYBE’s invite window does, and only that', BG.includes("{ method: 'GET', re: /^\\/backend\\/api\\/discovery\\/brands\\/[A-Za-z0-9-]{6,80}\\/profiles\\/[A-Za-z0-9-]{6,80}(\\?context=desktop)?$/ },"))
  check('SCOUT 1.62.1 everywhere it is named', MF.version === '1.62.1' && SCOUT_LATEST_VERSION === '1.62.1' && SCOUT_TRYBE_ACCEPT_MIN_VERSION === '1.62.1' && SCOUT_RELEASES[0]?.version === '1.62.1' && /Latest release: \*\*1\.62\.1\*\*/.test(read('extension/CHROME-WEB-STORE.md')))
  check('its news line is short and has no dashes', SCOUT_RELEASES[0].notes.every((n) => n.text.length <= 110 && !DASH.test(n.text)))

  // ── on the Invites page ──
  const h = React.createElement
  const noop = () => {}
  const inv = { brandId: BRAND, name: 'EFLAME DETECTIVE', pendingRequest: false, pendingInvite: true, profileId: PROFILE, inviteId: INVITE }
  const base = { read: { at: Date.parse('2026-12-03T18:00:00Z'), complete: true, pages: 80, invites: [inv] }, scout: true, onOpen: noop, onScripts: noop, onReadAgain: noop }
  const text = (x: string) => x.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;|&rsquo;/g, '’').replace(/\s+/g, ' ')
  const withAccept = text(renderToString(h(TrybeInvites, { ...base, accept: async () => ({ ok: true as const, inviteId: INVITE, checked: 'gone' as const }) })))
  check('with SCOUT 1.62.1: Accept on each invite, Open on TRYBE beside it, and how it works', / Accept /.test(withAccept) && /Open on TRYBE/.test(withAccept) && !/Accept on TRYBE/.test(withAccept) && /SCOUT accepts the invite on TRYBE for you, exactly as TRYBE’s own Accept Invite button does\. To decline, open it on TRYBE\./.test(withAccept))
  const older = text(renderToString(h(TrybeInvites, { ...base, acceptNeedsUpdate: true })))
  check('an older SCOUT: Accept on TRYBE, and update SCOUT to accept here', /Accept on TRYBE/.test(older) && /Update SCOUT to 1\.62\.1 to accept right here\./.test(older))
  const C = read('components/labs/TrybeInvites.tsx')
  check('the card says accepted only from TRYBE’s answer, and why not otherwise', /accepted = Object\.entries\(acc\)\.filter\(\(\[, v\]\) => v\.res\?\.ok\)/.test(C) && /role="alert"/.test(C) && /Accepted on TRYBE: /.test(C) && /TRYBE said yes; MVP could not read your invites again to see it gone\./.test(C))

  const O = read('components/labs/TrybeOutreach.tsx')
  check('the TRYBE page accepts through SCOUT 1.62.1 only, with the ids TRYBE’s list gave, then drops the brand from the list, the count and the menu', /const canAccept = canRequests && scoutAtLeast\(scoutVersion, SCOUT_TRYBE_ACCEPT_MIN_VERSION\)/.test(O) && /acceptInvite\(\{ brandId, name, profileId: f\?\.profileId \?\? null, inviteId: f\?\.inviteId \?\? null, ask: \(m, p, b\) => requestTrybeApi\(m, p, b\) \}\)/.test(O) && /if \(res\.ok && requests\)/.test(O) && /void reportTrybeInvites\(invitesSnapshot\(next\.invites\), next\.complete\)/.test(O) && /accept=\{canAccept \? acceptHere : undefined\} acceptNeedsUpdate=\{!canAccept\}/.test(O))
  check('the list read before the ids were kept is read again, not trusted', /const REQUESTS_KEY = 'mvp\.trybe\.requests\.v2'/.test(O))
  check('MVP can ask SCOUT for a PATCH', /export async function requestTrybeApi\(method: 'GET' \| 'POST' \| 'DELETE' \| 'PATCH'/.test(read('lib/extension-frame.ts')))

  if (failures.length) { console.error(`trybe invite accept: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
  console.log('trybe invite accept: the invite’s id from the brand’s profile, TRYBE’s own Accept sent once through SCOUT 1.62.1 with its one body, read back, and said as it happened')
})()
