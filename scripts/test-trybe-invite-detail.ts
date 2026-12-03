// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHAT THE BRAND SAID, AND THE INVITE BADGE (Seb, 2026-11-30: "do number 1
// and number 2"). The brand's own invite message is looked for only in
// addresses SCOUT already allows, only inside something about that brand;
// every address tried is reported; the menu and the Today list carry the
// invites, and a read that stopped early is never "no invites".

import * as React from 'react'
import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { INVITE_LIST_PATHS, brandInvitePaths, findInvite, readInviteDetails, topKeys, refsBrand, type TrybeAsk } from '../lib/trybe-invite-detail'
import { readInvitePages } from '../lib/trybe-invites'
import { trybeBadge, invitesSnapshot } from '../lib/trybe-alerts'
import TrybeInvites from '../components/labs/TrybeInvites'

;(globalThis as unknown as { React: typeof React }).React = React

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[\u2013\u2014]| - /

async function main() {
  // ── only addresses SCOUT already allows, all reading ──
  const BG = read('extension/background.js')
  const allow = BG.slice(BG.indexOf('const TRYBE_API_ALLOW = ['), BG.indexOf('\n]', BG.indexOf('const TRYBE_API_ALLOW = [')))
  const gets = [...allow.matchAll(/\{ method: 'GET', re: \/(.+?)\/ \}/g)].map((m) => new RegExp(m[1]))
  const paths = [...INVITE_LIST_PATHS, ...brandInvitePaths('0b5f2c1e-aaaa-4bbb-8ccc-1234567890ab', 'Roon')]
  check('SCOUT’s allow list was read', gets.length > 10, gets.length)
  for (const p of paths) check(`SCOUT already allows GET ${p}`, gets.some((re) => re.test(p)))
  check('a brand id SCOUT would refuse is not asked for', brandInvitePaths('bad id!', 'Roon').every((p) => !p.includes('/details')))

  // ── a message is found only about the brand, and in its details only under an invite ──
  check('a list of invites: the brand’s own entry and message', findInvite({ data: [{ brandId: 'other1', message: 'Not this one' }, { brandId: 'roon01', message: 'Hey Seb & Michelle! 3 free tins + 15%', createdAt: '2026-11-29T18:00:00Z' }] }, 'roon01', 'list')?.message === 'Hey Seb & Michelle! 3 free tins + 15%')
  check('the date it was sent comes with it', findInvite({ data: [{ brandId: 'roon01', message: 'Hey there', createdAt: '2026-11-29T18:00:00Z' }] }, 'roon01', 'list')?.sentAt === '2026-11-29T18:00:00Z')
  check('a nested brand and invitation object', findInvite({ invites: [{ brand: { id: 'roon01', name: 'Roon' }, invitation: { message: 'Would love to have you' } }] }, 'roon01', 'list')?.message === 'Would love to have you')
  check('another brand’s message is never taken', findInvite({ data: [{ brandId: 'other1', message: 'Hello creator' }] }, 'roon01', 'list') === null)
  check('a brand’s details: the message under its invite, not its about text', findInvite({ data: { id: 'roon01', description: 'We make pouches', invite: { message: 'Hey Seb' } } }, 'roon01', 'brand')?.message === 'Hey Seb')
  check('a brand’s details with no invite give no message, even with a message field', findInvite({ data: { id: 'roon01', message: 'Welcome to our page' } }, 'roon01', 'brand') === null)
  check('its list entry: an invite message field', findInvite({ data: [{ brandId: 'roon01', hasPendingInvite: true, inviteMessage: 'Join us' }] }, 'roon01', 'brand')?.message === 'Join us')
  check('the brand is recognised by brandId or a nested brand', refsBrand({ brandId: 'x1' }, 'x1') && refsBrand({ brand: { id: 'x1' } }, 'x1') && !refsBrand({ id: 'x1' }, 'x1'))
  check('the team sees field names, never values', topKeys({ data: [{ brandId: 'a', message: 'secret words' }] }).join() === 'list of 1,brandId,message')

  // ── the reader: lists once, then each brand; every address reported ──
  const asked: string[] = []
  const ask: TrybeAsk = async (_m, path) => {
    asked.push(path)
    if (path.includes('/details')) return { ok: true, status: 200, json: { data: { id: 'roon01', invitation: { message: '3 free tins + 15% commission' } } } }
    if (path.includes('discovery/brands')) return { ok: true, status: 200, json: { data: [{ brandId: 'roon01', brand: { name: 'Roon' }, commission: '15% of sales' }] } }
    return { ok: false, status: 404, error: 'TRYBE answered 404' }
  }
  const r = await readInviteDetails([{ brandId: 'roon01', name: 'Roon', pendingRequest: false, pendingInvite: true }], ask)
  check('the message comes from the brand’s details when no list holds it', r.byBrand.roon01?.message === '3 free tins + 15% commission' && /\/details$/.test(r.byBrand.roon01.from || ''), r.byBrand.roon01)
  check('every invite list is tried once, then the brand', INVITE_LIST_PATHS.every((p) => asked.filter((x) => x === p).length === 1) && asked.some((x) => x.includes('/details')), asked)
  check('each address is reported with what it answered', r.tried.length === asked.length && r.tried.filter((t) => t.result === 'refused').length === INVITE_LIST_PATHS.length && r.tried.some((t) => t.result === 'found'))
  const gone = await readInviteDetails([{ brandId: 'roon01', name: 'Roon', pendingRequest: false, pendingInvite: true }], async () => ({ ok: false, error: 'SCOUT did not answer.' }))
  check('SCOUT not answering stops the read, said as such', gone.tried.length === 1 && gone.tried[0].result === 'failed' && !gone.byBrand.roon01.message)

  // ── the whole list, for the dashboard's own check ──
  const pages = await readInvitePages(async (_m, path) => ({ ok: true, status: 200, json: { data: [{ brandId: path.endsWith('page=1') ? 'a1' : 'b2', brand: { name: 'Brand' }, hasPendingInvite: true, hasPendingRequest: false }], pagination: { totalPages: 2 } } }))
  check('every page read, the invites gathered, and a whole read said as whole', pages.complete && pages.pages === 2 && pages.invites.length === 2)
  const stopped = await readInvitePages(async (_m, path) => (path.endsWith('page=1') ? { ok: true, status: 200, json: { data: [{ brandId: 'a1', hasPendingInvite: false }], pagination: { totalPages: 3 } } } : { ok: false, error: 'TRYBE answered 500' }))
  check('a read that stops early says so, never complete', !stopped.complete && stopped.pages === 1 && stopped.stopped === 'TRYBE answered 500')

  // ── the badge and the note to MVP ──
  check('the menu badge: chats as a number, invites in words, both when both', trybeBadge(3, 0) === 3 && trybeBadge(0, 1) === '1 invite' && trybeBadge(0, 2) === '2 invites' && trybeBadge(2, 1) === '2 + 1 invite' && trybeBadge(0, 0) === null)
  check('the snapshot names at most ten brands', invitesSnapshot(Array.from({ length: 12 }, (_, i) => ({ name: `B${i}` }))).names.length === 10)
  const AL = read('lib/trybe-alerts.ts')
  check('a read that stopped early with none found is never sent as no invites', /if \(!complete && snap\.invites === 0\) return \{ ok: true, skipped: true \}/.test(AL))

  // ── wired: the route, the menu, the Today list, the TRYBE page ──
  const RT = read('app/api/labs/trybe/alerts/route.ts')
  check('the route saves invites on their own and reads them apart, so the chat count never waits on migration 480', /if \(body\.kind === 'invites'\)/.test(RT) && /invites_count: Math\.min\(9999, Math\.round\(k\)\)/.test(RT) && /const inv = await g\.admin\.from\('trybe_outreach_settings'\)\.select\('invites_count, invites_names, invites_checked_at'\)/.test(RT) && /migration 480/.test(RT))
  const SH = read('components/layout/DashboardShellV2.tsx')
  check('the TRYBE menu item shows them, for TRYBE MVP Free and TRYBE MVP Plus too', /useTrybeInvites\(trybeAcc === 'full' \|\| trybeAcc === 'free' \|\| trybeAcc === 'paid', pathname\)/.test(SH) && /badge: trybeBadge\(trybeUnread, trybeInvites\.invites, trybeInvites\.due\) \?\?/.test(SH))
  const HK = read('components/layout/useTrybeInvites.ts')
  check('the dashboard reads TRYBE’s own box itself at most every half hour (since 2026-12-03), never on the TRYBE page, and moving pages never stops it', /TRYBE_INVITES_CHECK_MS/.test(HK) && /export const TRYBE_INVITES_CHECK_MS = 30 \* 60_000/.test(AL) && /where\.current\.startsWith\('\/trybe'\)/.test(HK) && /\}, \[enabled\]\)/.test(HK) && /requestTrybeApi\('GET', TRYBE_INVITES_INBOX_PATH\)/.test(HK))
  const TD = read('lib/today-list.ts')
  check('the Today list says who invited, when it was checked, and opens the Invites page', /items\.push\(item\('trybe_invites', 'money', n,/.test(TD) && /Checked \$\{checkedAgo\(at, now\.getTime\(\)\)\}/.test(TD) && /'\/trybe\?tab=invites', 'See the invites'/.test(TD))
  const O = read('components/labs/TrybeOutreach.tsx')
  check('every read of TRYBE’s box on the TRYBE page tells MVP', /void reportTrybeInvites\(invitesSnapshot\(invites\), true\)/.test(O))
  // Since 2026-12-03 each brand's words come with the invite in TRYBE's own box
  // (lib/trybe-invites-inbox), so the page no longer looks for them address by address.
  check('the TRYBE page shows each brand’s words from TRYBE’s box', /for \(const i of got\.invites\) byBrand\[i\.brandId \|\| i\.inviteId\] = \{ message: i\.message, sentAt: i\.sentAt, pay: i\.pay, from: TRYBE_INVITES_INBOX_PATH \}/.test(O) && !/readInviteDetails\(/.test(O))
  const M = read('supabase/migrations/480_trybe_invite_alerts.sql')
  check('migration 480 is safe to run twice', (M.match(/add column if not exists/g) || []).length === 3 && /Safe to run twice/.test(M))

  // ── drawn ──
  const h = React.createElement
  const noop = () => {}
  const roon = { brandId: 'roon01', name: 'Roon', pendingRequest: false, pendingInvite: true }
  const base = { read: { at: Date.parse('2026-11-30T20:00:00Z'), complete: true, pages: 80, invites: [roon] }, scout: true, onOpen: noop, onScripts: noop, onReadAgain: noop }
  const said = renderToString(h(TrybeInvites, { ...base, details: { at: 1, byBrand: { roon01: { message: '3 free tins + 15% commission', sentAt: '2026-11-29T18:00:00Z', pay: '15% of sales', from: '/x' } }, tried: [] } })).replace(/<!-- -->/g, '')
  check('the card shows the brand’s words and what it pays', /Message from Roon/.test(said) && /3 free tins \+ 15% commission/.test(said) && /pays <b[^>]*>15% of sales<\/b>/.test(said))
  const missed = renderToString(h(TrybeInvites, { ...base, details: { at: 1, byBrand: { roon01: { message: null, sentAt: null, pay: null, from: null } }, tried: [{ path: '/backend/api/invitations', result: 'refused', note: 'TRYBE answered 404', keys: [] }] }, team: true })).replace(/<!-- -->/g, '').replace(/&#x27;|&rsquo;/g, '’')
  check('a message not found says so and points to TRYBE, never a blank', /MVP could not read Roon’s message yet/.test(missed))
  check('the team sees each address and what it answered', /Where MVP looked/.test(missed) && /\/backend\/api\/invitations/.test(missed) && /Refused/.test(missed))
  const member = renderToString(h(TrybeInvites, { ...base, details: { at: 1, byBrand: {}, tried: [{ path: '/backend/api/invitations', result: 'refused', note: 'x', keys: [] }] } }))
  check('members never see the team’s list', !/Where MVP looked/.test(member))
  const busy = renderToString(h(TrybeInvites, { ...base, detailsBusy: true })).replace(/<!-- -->/g, '')
  check('while reading, it says so', /Reading what Roon said/.test(busy))
  check('no dashes in what it says', !DASH.test((said + missed + busy).replace(/<[^>]+>/g, ' ')))

  if (failures.length) { console.error(`trybe invite detail: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
  console.log('trybe invite detail: the brand’s words from allowed addresses only, every address reported, invites on the menu and Today')
}
void main()
