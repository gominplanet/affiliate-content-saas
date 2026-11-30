// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// BRANDS THAT INVITED YOU, FIRST (Seb, 2026-11-30: "When a brand requests or
// invites you, it would be nice to be able to see it with an MVP"). The
// invites TRYBE flags in its brand list lead TRYBE's home, read when the home
// opens, and every state says what happened: reading, failed, none (with when
// it was checked), some, and a read that stopped early.

import * as React from 'react'
import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import TrybeInvites, { INVITES_SHOWN } from '../components/labs/TrybeInvites'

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
check('one invite: the brand, MVP’s read, scripts, and the answer on TRYBE', /1 brand invited you on TRYBE/.test(text(one)) && /Roon/.test(one) && /MVP’s read/.test(text(one)) && /Write scripts/.test(one) && /Answer it on TRYBE/.test(one))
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
check('the home reads TRYBE’s brand list on opening, as Sent and This week do', /tab === 'sent' \|\| tab === 'week' \|\| tab === 'home'\) && !requests\) void loadRequests\(\)/.test(O))
check('the home gets the card, never in the preview, with MVP’s read and scripts wired', /invites=\{!preview && canRequests && <TrybeInvites read=\{requests\} failed=\{requestsFailed\} reading=\{requestsPage\}/.test(O) && /onOpen=\{\(id, nm\) => setDossierOf\(\{ id, name: nm \}\)\}/.test(O) && /onScripts=\{\(id, nm\) => \{ setScriptsFor\(\{ id, name: nm \}\); go\('create'\) \}\}/.test(O))
check('it is the first thing on the creator’s own home', H.indexOf('{mine && invites ?') > 0 && H.indexOf('{mine && invites ?') < H.indexOf('THE WEEK, IN ONE LINE'))

if (failures.length) { console.error(`trybe invites card: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('trybe invites card: the brands that invited you lead TRYBE’s home, each state says what happened, accepting stays on TRYBE')
