// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE INVITES FROM TRYBE'S OWN BOX, AND ACCEPT (Seb, 2026-12-03: "show the
// invites and be able to quickly accept those invites"). All seen in Seb's
// own Chrome on TRYBE:
// - TRYBE's Pending Requests box: GET /backend/api/discovery/creators/me/inbox,
//   data.invites = [{ id, type: 'BRAND_INVITE', status: 'PENDING', brand, brandId,
//   message, program, createdAt, ... }], data.totals.invites = 2.
// - TRYBE's own Accept Invite: PATCH /backend/api/discovery/creators/me/invites/<id>
//   with { action: 'accept' }; EFLAME DETECTIVE's id in the box (ce3c1c59-...)
//   is the inviteRequestId its brand profile names.
// TRYBE's brand list did not flag the invites (129 pages, none found while
// TRYBE showed 2), so invites are read from the box: one request.

import * as React from 'react'
import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { acceptInvite, declineInvite, inviteAcceptPath, openInvite } from '../lib/trybe-invite-accept'
import { readInboxInvites, TRYBE_INVITES_INBOX_PATH } from '../lib/trybe-invites-inbox'
import { SCOUT_LATEST_VERSION, SCOUT_TRYBE_ACCEPT_MIN_VERSION, SCOUT_TRYBE_DECLINE_MIN_VERSION, scoutAtLeast } from '../lib/scout-version'
import { SCOUT_RELEASES } from '../lib/scout-news'
import TrybeInvites from '../components/labs/TrybeInvites'

;(globalThis as unknown as { React: typeof React }).React = React

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 500)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[–—]| - /

// TRYBE's box as it answered in Seb's Chrome (trimmed to what matters).
const RUV = { id: '4f8a9117-ea80-465c-9951-594e7f04903b', type: 'BRAND_INVITE', status: 'PENDING', brandId: '38b1d30a-67e7-454c-9ccb-c5b4e3c9b9db',
  brand: { id: '38b1d30a-67e7-454c-9ccb-c5b4e3c9b9db', name: 'Ruvimend MD', description: 'Millions of people are stuck on PPIs... 5% commission on every sale your content drives.', logoUrl: 'https://cdn.jointrybe.com/x.png', currency: 'USD' },
  categories: ['Supplements & Nutrition'], channelId: 'ca2a313d-96f6-4005-9cec-c1ddf5b7f995', createdAt: '2026-12-03T07:21:08.118Z', discoveryProfileId: '40137303-2255-41b8-91df-f7d4b34556f3',
  message: "Hi! We love your content and we're inviting you to create for our natural acid reflux brand. Free product to keep, plus 5% of every sale you drive. Real stories, no scripts. Top creators move up to paid collabs. Want in?",
  program: { id: '8a326612-35e4-41fc-bf91-30921eed74e9', name: 'Natural reflux solution', description: 'Millions of people... 5% commission on every sale your content drives.', rules: [{ id: 'dfa14cfd-c3d2-4b60-8b23-c278471cc5b6' }] },
  respondedAt: null }
const EFL = { id: 'ce3c1c59-ef11-43b0-b2e4-5ed72dd3b826', type: 'BRAND_INVITE', status: 'PENDING', brandId: '69de2fb3-3e67-40ca-9cd2-3996aadebc25',
  brand: { id: '69de2fb3-3e67-40ca-9cd2-3996aadebc25', name: 'EFLAME DETECTIVE' }, createdAt: '2026-12-03T14:23:10.700Z', discoveryProfileId: 'e2360f63-292e-4b51-9a4e-68c3bd0f4e48',
  message: "Hey! We're EFLAME Detective, detective case games. Looking for long-term creators (EN or FR) to grow with us!", program: { id: '7355848f-cba5-4826-ab39-d3d5c4f8b238', name: 'EFLAME Detective Winter Creators' } }
const box = (invites: unknown[]) => ({ success: true, data: { hasUnread: { invites: true, requested: true, inquiries: false }, inquiries: [], invites,
  requested: [{ id: '8ba96651-3c19-4623-bb3b-2e9d0bbc3fd5', type: 'CREATOR_REQUEST', status: 'PENDING', brandId: 'aaaaaaaa-1111' }], totals: { invites: invites.length, requested: 181, inquiries: 0 } }, requestId: 'de09b925' })

// ── reading TRYBE's box ──
const got = readInboxInvites(box([RUV, EFL]))!
check('both invites read from TRYBE’s box, never the sent requests', !!got && got.invites.length === 2 && got.total === 2 && got.invites.every((i) => !/8ba96651/.test(i.inviteId)), got)
const [r0, r1] = got.invites
check('each invite: its own id, the brand, its id, and when it was sent', r0.inviteId === RUV.id && r0.brandId === RUV.brandId && r0.name === 'Ruvimend MD' && r0.sentAt === RUV.createdAt && r1.inviteId === EFL.id && r1.name === 'EFLAME DETECTIVE')
check('the brand’s own message, never its description', r0.message === RUV.message && !/Millions of people/.test(r0.message || ''))
check('no pay line made up from a description', r0.pay === null && r1.pay === null)
check('a pay line TRYBE writes is kept', readInboxInvites(box([{ ...EFL, program: { ...EFL.program, payoutLabel: '11.5% of sales (Videos only)' } }]))!.invites[0].pay === '11.5% of sales (Videos only)')
check('an invite TRYBE settled is not listed; a creator request is never an invite', readInboxInvites(box([{ ...RUV, status: 'ACCEPTED' }, { ...EFL, type: 'CREATOR_REQUEST' }]))!.invites.length === 0)
check('an empty box is no invites; an answer of another shape is not read as none', readInboxInvites(box([]))!.invites.length === 0 && readInboxInvites({ success: true, data: {} }) === null && readInboxInvites(null) === null)
check('the box’s address, and the Accept address', TRYBE_INVITES_INBOX_PATH === '/backend/api/discovery/creators/me/inbox' && inviteAcceptPath(EFL.id) === '/backend/api/discovery/creators/me/invites/ce3c1c59-ef11-43b0-b2e4-5ed72dd3b826')
check('an invite found by its brand, or by its id', openInvite(got.invites, { brandId: EFL.brandId })?.inviteId === EFL.id && openInvite(got.invites, { brandId: '', inviteId: RUV.id })?.name === 'Ruvimend MD' && openInvite(got.invites, { brandId: 'nobody-123' }) === null)

// ── accepting: what is sent, and what is said ──
type Answer = { ok: boolean; status?: number; json?: unknown; error?: string }
const run = async (answers: Array<Answer | 'throw'>, brandId = EFL.brandId) => {
  const calls: Array<{ m: string; p: string; b?: unknown }> = []
  let i = 0
  const res = await acceptInvite({ brandId, name: 'EFLAME DETECTIVE', ask: async (m, p, b) => { calls.push({ m, p, b }); const a = answers[i++]; if (!a || a === 'throw') throw new Error('gone'); return a } })
  return { res, calls }
}
const ok200 = { ok: true, status: 200, json: { success: true } }
const both = { ok: true, json: box([RUV, EFL]) }, ruvOnly = { ok: true, json: box([RUV]) }

;(async () => {
  const yes = await run([both, ok200, ruvOnly])
  check('accepted: the box read, TRYBE’s own Accept sent once to the invite’s id, the box read again without it', yes.res.ok && yes.res.checked === 'gone' && yes.res.inviteId === EFL.id && yes.calls.length === 3 && yes.calls[0].m === 'GET' && yes.calls[0].p === TRYBE_INVITES_INBOX_PATH && yes.calls[1].m === 'PATCH' && yes.calls[1].p === inviteAcceptPath(EFL.id) && JSON.stringify(yes.calls[1].b) === '{"action":"accept"}' && yes.calls[2].p === TRYBE_INVITES_INBOX_PATH, yes)
  const notOpen = await run([ruvOnly])
  check('no open invite from the brand: nothing is sent, and said', !notOpen.res.ok && notOpen.res.why === 'not-open' && notOpen.calls.length === 1 && /no longer shows an open invite from EFLAME DETECTIVE/.test(notOpen.res.said) && /Nothing was sent/.test(notOpen.res.said))
  const noRead = await run([{ ok: false, status: 401, error: 'TRYBE is signed out in this Chrome.' }])
  check('the box could not be read: nothing is sent, and said with why', !noRead.res.ok && noRead.res.why === 'no-read' && noRead.calls.length === 1 && /signed out/.test(noRead.res.said) && /Nothing was accepted/.test(noRead.res.said))
  const odd = await run([{ ok: true, json: { success: true, data: {} } }])
  check('an answer of another shape: nothing is sent, and said', !odd.res.ok && odd.res.why === 'no-read' && odd.calls.length === 1 && /answered in a way MVP does not know/.test(odd.res.said))
  const refused = await run([both, { ok: false, status: 400, json: { success: false, message: 'Invite expired' } }])
  check('TRYBE refused: said in TRYBE’s own words, never as accepted', !refused.res.ok && refused.res.why === 'refused' && /Invite expired/.test(refused.res.said) && refused.calls.length === 2)
  const saidNo = await run([both, { ok: true, status: 200, json: { success: false, message: 'Not allowed' } }])
  check('TRYBE answered 200 but said no: not accepted', !saidNo.res.ok && saidNo.res.why === 'refused' && /Not allowed/.test(saidNo.res.said))
  const still = await run([both, ok200, both])
  check('TRYBE said yes but still shows it open: said, never as accepted', !still.res.ok && still.res.why === 'still-open' && /still shows EFLAME DETECTIVE's invite as open/.test(still.res.said))
  const unread = await run([both, ok200, { ok: false, status: 500 }])
  check('accepted, but the box could not be read again: said as such', unread.res.ok && unread.res.checked === 'not-read')
  // NO ANSWER IS NOT A NO (review 2026-12-07): SCOUT running out of time was
  // said as "TRYBE did not accept it: timeout" though the PATCH may have gone.
  // Now TRYBE's box is read again and what it shows is said.
  const dropped = await run([both, 'throw'])
  check('SCOUT gone mid send, box not read again: never accepted, never "TRYBE did not", says to check TRYBE before pressing again', !dropped.res.ok && dropped.res.why === 'unknown' && dropped.calls.length === 3 && dropped.calls[2].m === 'GET' && /did not get TRYBE's answer \(SCOUT did not answer\)/.test(dropped.res.said) && /cannot tell whether EFLAME DETECTIVE's invite was accepted/.test(dropped.res.said) && /Check it on TRYBE before pressing Accept again/.test(dropped.res.said) && !/TRYBE did not/.test(dropped.res.said), dropped.res)
  const timedOpen = await run([both, { ok: false, error: 'timeout' }, both])
  check('SCOUT ran out of time and TRYBE still lists the invite: said as still open, maybe still on its way, never refused', !timedOpen.res.ok && timedOpen.res.why === 'unknown' && /SCOUT ran out of time waiting for TRYBE/.test(timedOpen.res.said) && /TRYBE still shows EFLAME DETECTIVE's invite as open, so it is not accepted yet/.test(timedOpen.res.said) && /SCOUT may still be sending it: press Check again/.test(timedOpen.res.said) && !/TRYBE did not/.test(timedOpen.res.said), timedOpen.res)
  const timedGone = await run([both, { ok: false, error: 'timeout' }, ruvOnly])
  check('SCOUT ran out of time but TRYBE no longer lists the invite: said as done, from TRYBE\u2019s own box', timedGone.res.ok && timedGone.res.checked === 'gone' && timedGone.calls.length === 3)
  const droppedConn = await run([both, { ok: false, error: 'The connection to TRYBE dropped while SCOUT was sending this, so MVP cannot tell whether TRYBE got it. Check the chat on TRYBE before sending it again' }, both])
  check('a dropped connection is said in plain words, not the chat note', !droppedConn.res.ok && droppedConn.res.why === 'unknown' && /\(the connection to TRYBE dropped\)/.test(droppedConn.res.said) && !/chat/.test(droppedConn.res.said))
  const oldScout = await run([both, { ok: false, error: 'not-allowed' }])
  check('a SCOUT that would not send it: nothing went to TRYBE, said so, never as TRYBE refusing', !oldScout.res.ok && oldScout.res.why === 'not-sent' && oldScout.calls.length === 2 && /Nothing was sent to TRYBE/.test(oldScout.res.said) && !/TRYBE did not/.test(oldScout.res.said))
  check('TRYBE\u2019s own refusal is still said as TRYBE\u2019s, with a status', refused.res.ok === false && refused.res.why === 'refused')
  check('no dashes in what is said', ![notOpen, noRead, odd, refused, still, dropped, timedOpen, droppedConn, oldScout].some((x) => !x.res.ok && DASH.test(x.res.said)))

  // ── declining: TRYBE's own Decline (seen 2026-12-07), sent and said the same way ──
  const runD = async (answers: Array<Answer | 'throw'>) => {
    const calls: Array<{ m: string; p: string; b?: unknown }> = []
    let k = 0
    const res = await declineInvite({ brandId: EFL.brandId, name: 'EFLAME DETECTIVE', ask: async (m, p, b) => { calls.push({ m, p, b }); const a = answers[k++]; if (!a || a === 'throw') throw new Error('gone'); return a } })
    return { res, calls }
  }
  const dYes = await runD([both, ok200, ruvOnly])
  check('declined: TRYBE’s own Decline sent once to the invite’s id, then the box read again without it', dYes.res.ok && dYes.res.checked === 'gone' && dYes.calls.length === 3 && dYes.calls[1].m === 'PATCH' && dYes.calls[1].p === inviteAcceptPath(EFL.id) && JSON.stringify(dYes.calls[1].b) === '{"action":"decline"}')
  const dNo = await runD([both, { ok: false, status: 400, json: { success: false, message: 'Invite expired' } }])
  check('TRYBE refused a decline: said in its words, never as declined', !dNo.res.ok && /TRYBE did not decline it: Invite expired/.test(dNo.res.said))
  const dRead = await runD([{ ok: false, error: 'signed out' }])
  check('the box could not be read: nothing declined, and said', !dRead.res.ok && dRead.res.why === 'no-read' && dRead.calls.length === 1 && /Nothing was declined/.test(dRead.res.said))
  const dTimed = await runD([both, { ok: false, error: 'timeout' }, both])
  check('a decline SCOUT did not hear back on, still listed: said as not declined yet, never as TRYBE refusing', !dTimed.res.ok && dTimed.res.why === 'unknown' && /so it is not declined yet/.test(dTimed.res.said) && /before pressing Decline again/.test(dTimed.res.said) && !/TRYBE did not/.test(dTimed.res.said))
  check('Accept still sends only Accept', JSON.stringify(yes.calls[1]?.b) === '{"action":"accept"}')

  // ── SCOUT 1.62.1: reads the box (already allowed), sends that PATCH with that body only ──
  const BG = read('extension/background.js'), MF = JSON.parse(read('extension/manifest.json'))
  check('SCOUT reads TRYBE’s box (allowed since 1.45.0)', BG.includes("{ method: 'GET', re: /^\\/backend\\/api\\/discovery\\/creators\\/me\\/(requests|sent-requests|invites|inbox)(\\?[\\w=&%.-]*)?$/ },"))
  check('SCOUT allows the one PATCH, to an invite, and only TRYBE’s own Accept or Decline body', BG.includes("{ method: 'PATCH', re: /^\\/backend\\/api\\/discovery\\/creators\\/me\\/invites\\/[A-Za-z0-9-]{6,80}$/ },") && BG.includes(`const TRYBE_INVITE_ACCEPT_BODY = '{"action":"accept"}'`) && BG.includes(`const TRYBE_INVITE_DECLINE_BODY = '{"action":"decline"}'`) && BG.includes('const TRYBE_INVITE_BODIES = [TRYBE_INVITE_ACCEPT_BODY, TRYBE_INVITE_DECLINE_BODY]') && BG.includes("if (m === 'PATCH' && !TRYBE_INVITE_BODIES.includes(JSON.stringify(body))) return { ok: false, error: 'not-allowed' }"))
  check('Decline needs SCOUT 1.65.0, and its news line is short with no dashes', SCOUT_TRYBE_DECLINE_MIN_VERSION === '1.65.0' && scoutAtLeast(MF.version, '1.65.0') && !!SCOUT_RELEASES.find((x) => x.version === '1.65.0')?.notes.every((n) => n.text.length <= 110 && !DASH.test(n.text)) && /\*\*1\.65\.0\*\*: decline a brand/.test(read('extension/CHROME-WEB-STORE.md')))
  // Accept needs 1.62.1; a later SCOUT (1.63.0 reads the sample score) still has it.
  const r1621 = SCOUT_RELEASES.find((x) => x.version === '1.62.1')
  check('SCOUT 1.62.1 or later everywhere it is named, and Accept needs 1.62.1', scoutAtLeast(MF.version, '1.62.1') && MF.version === SCOUT_LATEST_VERSION && SCOUT_TRYBE_ACCEPT_MIN_VERSION === '1.62.1' && SCOUT_RELEASES[0]?.version === SCOUT_LATEST_VERSION && !!r1621 && /\*\*1\.62\.1\*\*: accept a brand/.test(read('extension/CHROME-WEB-STORE.md')))
  check('its news line is short and has no dashes', !!r1621 && r1621.notes.every((n) => n.text.length <= 110 && !DASH.test(n.text)))

  // ── on the Invites page ──
  const h = React.createElement
  const noop = () => {}
  const inv = { brandId: EFL.brandId, name: 'EFLAME DETECTIVE', pendingRequest: false, pendingInvite: true, inviteId: EFL.id }
  const base = { read: { at: Date.parse('2026-12-03T18:00:00Z'), complete: true, pages: 1, invites: [inv] }, scout: true, onOpen: noop, onScripts: noop, onReadAgain: noop,
    details: { at: 1, tried: [], byBrand: { [EFL.brandId]: { message: EFL.message, sentAt: EFL.createdAt, pay: null, from: TRYBE_INVITES_INBOX_PATH } } } }
  const text = (x: string) => x.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;|&rsquo;/g, '’').replace(/&amp;/g, '&').replace(/\s+/g, ' ')
  const withAccept = text(renderToString(h(TrybeInvites, { ...base, accept: async () => ({ ok: true as const, inviteId: EFL.id, checked: 'gone' as const }) })))
  check('with SCOUT 1.62.1: Accept on each invite, Open on TRYBE beside it, the brand’s message, and how it works', / Accept /.test(withAccept) && /Open on TRYBE/.test(withAccept) && !/Accept on TRYBE/.test(withAccept) && /Message from EFLAME DETECTIVE/.test(withAccept) && /detective case games/.test(withAccept) && /SCOUT accepts the invite on TRYBE for you, exactly as TRYBE’s own Accept Invite button does\. To decline, open it on TRYBE\./.test(withAccept))
  const older = text(renderToString(h(TrybeInvites, { ...base, acceptNeedsUpdate: true })))
  check('an older SCOUT: Accept on TRYBE, and update SCOUT to accept here', /Accept on TRYBE/.test(older) && /Update SCOUT to 1\.62\.1 to accept right here\./.test(older))
  const C = read('components/labs/TrybeInvites.tsx')
  check('the card says accepted only from TRYBE’s answer, and why not otherwise', /accepted = Object\.entries\(acc\)\.filter\(\(\[, v\]\) => v\.res\?\.ok\)/.test(C) && /role="alert"/.test(C) && /Accepted on TRYBE: /.test(C))

  // ── wired: the TRYBE page, the menu ──
  const O = read('components/labs/TrybeOutreach.tsx')
  check('Today and Invites read TRYBE’s box, again after five minutes; a failed or unknown answer is never "no invites"', /const r = await requestTrybeApi\('GET', TRYBE_INVITES_INBOX_PATH\)/.test(O) && /if \(!got\) \{ setBoxFailed\(/.test(O) && /\(tab === 'home' \|\| tab === 'invites'( \|\| tab === 'stars')?( \|\| tab === 'find')?\)\) void loadBoxInvites\(\)/.test(O) && /Date\.now\(\) - boxInvites\.at < 5 \* 60_000/.test(O))
  check('each read tells the menu, Today and the phone', /void reportTrybeInvites\(invitesSnapshot\(invites\), true\)/.test(O) && !/void reportTrybeInvites\(invitesSnapshot\(invites\), complete\)/.test(O))
  check('Today no longer reads 129 pages of TRYBE’s brand list; Sent and This week still do', /\(tab === 'sent' \|\| tab === 'week'\) && !requests\) void loadRequests\(\)/.test(O))
  check('the Invites page and the banner show TRYBE’s box, with each brand’s own words', /<TrybeInvites suggests=\{hasPlus\} read=\{boxInvites \? \{ at: boxInvites\.at, complete: true, pages: 1, invites: boxInvites\.invites \} : null\} failed=\{boxFailed\}/.test(O) && /details=\{boxInvites\?\.details \?\? null\}/.test(O) && /whoWrote\(boxInvites\.invites\.map/.test(O) && /const invitesNow = boxInvites \? boxInvites\.invites\.length : savedAlerts\.invites/.test(O))
  check('Accept goes through SCOUT 1.62.1 only, with the invite’s id from the box, then the brand leaves the list and the count', /const canAccept = canRequests && scoutAtLeast\(scoutVersion, SCOUT_TRYBE_ACCEPT_MIN_VERSION\)/.test(O) && /const send = answer === 'accept' \? acceptInvite : declineInvite/.test(O) && /await send\(\{ brandId, name, inviteId: f\?\.inviteId \?\? null, ask: \(m, p, b\) => requestTrybeApi\(m, p, b\) \}\)/.test(O) && /accept=\{canAccept \? acceptHere : undefined\} acceptNeedsUpdate=\{!canAccept\}/.test(O))
  check('Decline goes through SCOUT 1.65.0 only, the same way, and an older SCOUT that accepts is told to update', /const canDecline = canRequests && scoutAtLeast\(scoutVersion, SCOUT_TRYBE_DECLINE_MIN_VERSION\)/.test(O) && /decline=\{canDecline \? declineHere : undefined\} declineNeedsUpdate=\{canAccept && !canDecline\}/.test(O))
  const HK = read('components/layout/useTrybeInvites.ts'), AL = read('lib/trybe-alerts.ts')
  check('the menu checks TRYBE’s box every half hour, and a read that failed is not "no invites"', /requestTrybeApi\('GET', TRYBE_INVITES_INBOX_PATH\)/.test(HK) && /if \(got\) await reportTrybeInvites\(invitesSnapshot\(got\.invites\), true\)/.test(HK) && !/readInvitePages/.test(HK) && /export const TRYBE_INVITES_CHECK_MS = 30 \* 60_000/.test(AL))
  check('MVP can ask SCOUT for a PATCH', /export async function requestTrybeApi\(method: 'GET' \| 'POST' \| 'DELETE' \| 'PATCH'/.test(read('lib/extension-frame.ts')))
  // TWO ANSWERS CLOSE TOGETHER (review 2026-12-07): each answer took the list
  // from when its own press started, so the second put the first brand back,
  // and the menu count with it. Each now takes its brand out of the latest list.
  {
    const ans = O.slice(O.indexOf('const answerHere = async'), O.indexOf('return res', O.indexOf('const answerHere = async')))
    check('an answer reads and changes the latest invites, never the list from when it was pressed',
      /const boxInvitesRef = useRef\(boxInvites\)/.test(O) && /useEffect\(\(\) => \{ boxInvitesRef\.current = boxInvites \}, \[boxInvites\]\)/.test(O)
      && /const f = boxInvitesRef\.current\?\.invites\.find/.test(ans) && /const cur = boxInvitesRef\.current/.test(ans)
      && ans.indexOf('const cur = boxInvitesRef.current') > ans.indexOf('await send(')
      && /boxInvitesRef\.current = next/.test(ans) && /setBoxInvites\(next\)/.test(ans) && /reportTrybeInvites\(invitesSnapshot\(next\.invites\), true\)/.test(ans)
      && !/\bboxInvites\.invites\.filter/.test(ans) && !/setBoxInvites\(\{ \.\.\.boxInvites/.test(ans), ans.slice(0, 400))
  }

  if (failures.length) { console.error(`trybe invite accept: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
  console.log('trybe invite accept: invites read from TRYBE’s own box in one request, each with its brand’s words; TRYBE’s own Accept sent once through SCOUT 1.62.1, read back, and said as it happened')
})()
