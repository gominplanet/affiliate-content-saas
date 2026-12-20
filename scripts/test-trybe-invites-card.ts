// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// BRANDS THAT INVITED YOU, FIRST (Seb, 2026-11-30: "When a brand requests or
// invites you, it would be nice to be able to see it with an MVP"). The
// invites TRYBE flags in its brand list lead TRYBE's home, read when the home
// opens, and every state says what happened: reading, failed, none (with when
// it was checked), some, and a read that stopped early.
//
// ITS OWN PAGE, WITH AN ALERT (Seb, 2026-12-03: "an alert system, just like we
// do with messages, just like we do with deadlines"): Invites under Home with
// the red number, a green banner on Today, the Today list opening the page,
// New on a brand not shown before, and Accept on TRYBE.

import * as React from 'react'
import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import TrybeInvites, { INVITES_SHOWN, newInvites } from '../components/labs/TrybeInvites'

;(globalThis as unknown as { React: typeof React }).React = React

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[\u2013\u2014]| - /
const noop = () => {}
const h = React.createElement
const html = (props: Partial<React.ComponentProps<typeof TrybeInvites>>) => renderToString(h(TrybeInvites, { read: null, scout: true, onOpen: noop, onScripts: noop, onReadAgain: noop, ...props }))
const text = (s: string) => s.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;|&rsquo;/g, '’').replace(/\s+/g, ' ')
const roon = { brandId: 'b-roon-1', name: 'Roon', pendingRequest: false, pendingInvite: true }
const at = Date.parse('2026-11-30T20:00:00Z')

// ── every state says what happened ──
check('nothing read yet and not reading: nothing drawn', html({}) === '')
check('reading: says it is checking, and where', /Checking TRYBE for brands that invited you, page 3 of 80/.test(text(html({ reading: 'page 3 of 80' }))))
const failed = text(html({ failed: 'TRYBE answered 401' }))
check('a failed read says so, never "no invites"', /could not check TRYBE for brand invites: TRYBE answered 401/.test(failed) && !/No brand has invited/.test(failed) && /Check again/.test(failed))
check('none, from a whole read: says so and when', /No brand has invited you on TRYBE right now\. Checked/.test(text(html({ read: { at, complete: true, pages: 80, invites: [] } }))))
check('none, from a read that stopped early: says there may be some', /No invites in the 12 pages[^.]*stopped early, so there may be some/.test(text(html({ read: { at, complete: false, pages: 12, invites: [] } }))))
const one = html({ read: { at, complete: true, pages: 80, invites: [roon] } })
check('one invite: the brand, MVP’s read, scripts, and Accept on TRYBE', /1 brand invited you on TRYBE/.test(text(one)) && /Roon/.test(one) && /MVP’s read/.test(text(one)) && /Write scripts/.test(one) && /Accept on TRYBE/.test(one) && !/Answer it on TRYBE/.test(one))
check('says how accepting works: SCOUT opens the brand on TRYBE, TRYBE’s own Accept is one press, MVP sees it on its next check', /SCOUT opens the brand in your TRYBE tab, where TRYBE’s own Accept is one press\. MVP sees it on its next check\./.test(text(one)))

// ── New: a brand not shown before in this browser ──
check('a brand not shown before is new; one shown before is not', [...newInvites(['a1', 'b2'], ['a1'])].join() === 'b2')
check('the first visit in a browser calls none new, so a list is never all New', newInvites(['a1', 'b2'], null).size === 0)
const many = Array.from({ length: INVITES_SHOWN + 3 }, (_, i) => ({ ...roon, brandId: `b-${i}-xxxx`, name: `Brand ${i}` }))
const lots = text(html({ read: { at, complete: false, pages: 40, invites: many } }))
check(`more than ${INVITES_SHOWN}: lists ${INVITES_SHOWN} and counts the rest`, /15 brands invited you on TRYBE/.test(lots) && /and 3 more on TRYBE/.test(lots) && !/Brand 14/.test(lots))
check('a part read with invites says there may be more', /MVP read part of TRYBE’s brand list, so there may be more/.test(lots))
check('a brand with no name is still listed', /A brand/.test(html({ read: { at, complete: true, pages: 1, invites: [{ ...roon, name: '' }] } })))

// ── it never accepts or declines for the creator ──
const C = read('components/labs/TrybeInvites.tsx')
check('accepting stays on TRYBE’s own button: no request to TRYBE from the card', !/requestTrybeApi|fetch\(/.test(C) && /<TrybeLink brandId=\{f\.brandId\}/.test(C))
check('no dashes in what it says', !DASH.test(text(one) + failed + lots))

// ── wired first on TRYBE's home, read when the home opens ──
const O = read('components/labs/TrybeOutreach.tsx'), H = read('components/labs/TrybeHome.tsx')
check('Today and Invites read TRYBE’s own box on opening (one request), not its brand list', /\(tab === 'home' \|\| tab === 'invites'( \|\| tab === 'stars')?( \|\| tab === 'find')?\)\) void loadBoxInvites\(\)/.test(O) && /\(tab === 'sent' \|\| tab === 'week'\) && !requests\) void loadRequests\(\)/.test(O))
check('the Invites page gets the card, never in the preview, with MVP’s read and scripts wired', /\{tab === 'invites' && !preview && \(canRequests/.test(O) && /<TrybeInvites suggests=\{hasPlus\} read=\{boxInvites \? \{ at: boxInvites\.at, complete: true, pages: 1, invites: boxInvites\.invites \} : null\} failed=\{boxFailed\}/.test(O) && /onOpen=\{\(id, nm\) => setDossierOf/.test(O) && !/invites=\{!preview && canRequests && <TrybeInvites/.test(O))
check('without SCOUT on TRYBE, Invites says how to see them, with the count MVP kept', /MVP reads your invites through SCOUT, from your TRYBE tab in this Chrome/.test(O))
check('Today opens with a green banner when brands invited you, one press from Invites, after the deadlines one', /\{tab === 'home' && v2 && !preview && invitesNow > 0 && \(/.test(O) && /brand\{invitesNow === 1 \? '' : 's'\} invited you on TRYBE/.test(O) && /onClick=\{\(\) => go\('invites'\)\}/.test(O) && O.indexOf("go('deadlines')") < O.indexOf("go('invites')"))
check('the count is this page’s own read of TRYBE’s box when it has one, else what MVP kept', /const invitesNow = boxInvites \? boxInvites\.invites\.length : savedAlerts\.invites/.test(O) && /invites=\{preview \? 0 : invitesNow\}/.test(O))
const N = read('components/labs/TrybeNav.tsx')
check('Invites sits under Home after Today, in both layouts, with the red number', /\{ label: 'Today', icon: LayoutDashboard, tabs: \['home'\] \},[\s\S]{0,400}\{ label: 'Brand invites', icon: Mail, tabs: \['invites'\], count: 'invites' \}/.test(N) && /\{ label: 'Home', icon: LayoutDashboard, tabs: \['home'\] \}, \{ label: 'Invites', icon: Mail, tabs: \['invites'\], count: 'invites' \}/.test(N) && /it\.count === 'invites' \? <UnreadDot n=\{n\} what="invites" \/>/.test(N) && /it\.count === 'invites'\) && invites > 0 && <UnreadDot n=\{invites\} what="invites" \/>/.test(N))

// ── Message the brand, from its invite (Seb, 2026-12-07) ──
const withMsg = html({ read: { at, complete: true, pages: 1, invites: [roon] }, onMessage: noop, accept: async () => ({ ok: true, inviteId: 'x', checked: 'gone' as const }) })
const noMsg = html({ read: { at, complete: true, pages: 1, invites: [roon] }, accept: async () => ({ ok: true, inviteId: 'x', checked: 'gone' as const }) })
check('Message shows on each invite where Inbox is open, and says where it leads', /Message/.test(text(withMsg)) && /Opens your chat with Roon in Inbox/.test(withMsg) && /Message opens your chat with the brand in Inbox\./.test(text(withMsg)))
check('no Message where Inbox is not open to the member', !/inv-message/.test(noMsg) && !/Message opens your chat/.test(text(noMsg)))
check('Message opens Inbox at that brand, marked as from an invite, only where Inbox is open', /onMessage=\{canInbox \? \(id, nm\) => \{ setOpenChat\(\(o\) => \(\{ n: \(o\?\.n \?\? 0\) \+ 1, brand: \{ id, name: nm \}, invite: true \}\)\); go\('inbox'\) \} : undefined\}/.test(O))
const IB = read('components/labs/TrybeInbox.tsx')
check('no chat with an inviting brand yet: Inbox says so, and that the chat comes once the invite is accepted', /\$\{openRequest\.invite \? ` Their invite is not a chat yet: once you accept it, the chat with \$\{want\.name\} shows here\.` : ''\}/.test(IB))
const withDecline = html({ read: { at, complete: true, pages: 1, invites: [roon] }, accept: async () => ({ ok: true, inviteId: 'x', checked: 'gone' as const }), decline: async () => ({ ok: true, inviteId: 'x', checked: 'gone' as const }) })
check('with SCOUT 1.65.0: Decline on each invite, and the card says what it does', /inv-decline/.test(withDecline) && /Decline turns it down on TRYBE, the same as TRYBE’s own Decline button\./.test(text(withDecline)) && !/To decline, open it on TRYBE/.test(text(withDecline)))
check('an older SCOUT that accepts: decline on TRYBE, and update SCOUT to decline here', /To decline, open it on TRYBE\. Update SCOUT to 1\.65\.0 to decline right here\./.test(text(html({ read: { at, complete: true, pages: 1, invites: [roon] }, accept: async () => ({ ok: true, inviteId: 'x', checked: 'gone' as const }), declineNeedsUpdate: true }))))
check('Decline asks to be sure before anything is sent, and says it cannot be taken back', /const askDecline = /.test(C) && /Decline \{name\}&rsquo;s invite on TRYBE\? MVP cannot take it back\./.test(C) && /onClick=\{\(\) => void doDecline\(f\.brandId, name\)\}/.test(C) && /Keep it/.test(C))
check('declined is said only from TRYBE’s answer, and why not otherwise', /const declined = Object\.entries\(dec\)\.filter\(\(\[, v\]\) => v\.res\?\.ok\)/.test(C) && /Declined on TRYBE: /.test(C))
check('no dashes in the Message words', !DASH.test(text(withMsg)))

if (failures.length) { console.error(`trybe invites card: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('trybe invites card: the brands that invited you lead TRYBE’s home, each state says what happened, accepting stays on TRYBE')
