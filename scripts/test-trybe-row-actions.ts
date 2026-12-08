// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// MESSAGE FROM THE ROW, AND WHAT A BRAND DOES ON IT (Seb, 2026-12-08).
// "Make sure users can send messages and request directly from this box":
// each Best new brands row carries its own next step (Add to Ready to send,
// then Send now), and one press adds every row not written yet. "Show the
// category for that brand so people don't have to click in each one": Star
// brands, Best new brands and the Find brands table show its categories and
// the first line of its description, or say TRYBE has neither.

import * as React from 'react'
import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'

;(globalThis as unknown as { React: typeof React }).React = React
const h = React.createElement

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

async function main() {
  const drawn = (el: Parameters<typeof renderToString>[0]) => { try { return renderToString(el) } catch (e) { return `THREW ${e instanceof Error ? e.message : String(e)}` } }
  const { BrandWhat } = await import('../components/labs/TrybeFinderControls')
  const { RowAction, canWriteTo } = await import('../components/labs/TrybeRowAction')
  type Actions = Parameters<typeof RowAction>[0]['actions']
  type Status = NonNullable<ReturnType<Actions['mineOf']>>['status']
  const actionsAt = (status: Status | null, over: Partial<Actions> = {}): Actions => ({
    mineOf: () => (status ? { status, draft: status === 'drafted' ? 'Hi there' : null } : null),
    message: async () => {}, messageMany: async () => {}, send: async () => {}, openList: () => {}, busy: false, sendBlocked: null, ...over,
  })

  // ── The row's own next step ────────────────────────────────────────────────
  const fresh = drawn(h(RowAction, { id: 'b1', name: 'Glowly', actions: actionsAt(null) }))
  check('a brand not written to offers Add to Ready to send', /Add to Ready to send/.test(fresh) && !/Send now/.test(fresh), fresh)
  check('and says nothing goes to TRYBE until it is sent', /Nothing goes to TRYBE until you send it/.test(fresh))
  const drafted = drawn(h(RowAction, { id: 'b1', name: 'Glowly', actions: actionsAt('drafted') }))
  check('a written one says In Ready to send and offers Send now and Edit', /In Ready to send/.test(drafted) && /Send now/.test(drafted) && />Edit/.test(drafted) && !/Add to Ready to send/.test(drafted), drafted)
  const blocked = drawn(h(RowAction, { id: 'b1', name: 'Glowly', actions: actionsAt('drafted', { sendBlocked: 'Allow SCOUT on TRYBE first (top of this page).' }) }))
  check('a send that cannot start says why on the row, and the button waits', /Allow SCOUT on TRYBE first/.test(blocked) && /disabled=""[^>]*>[\s\S]*Send now/.test(blocked))
  const failed = drawn(h(RowAction, { id: 'b1', name: 'Glowly', actions: actionsAt('failed') }))
  check('a failed send says so and can be sent again', /Last send failed/.test(failed) && /Send now/.test(failed))
  const sent = drawn(h(RowAction, { id: 'b1', name: 'Glowly', actions: actionsAt('sent') }))
  check('a sent one says Sent, with no button to write again', /Sent/.test(sent) && !/Add to Ready to send|Send now/.test(sent))
  const already = drawn(h(RowAction, { id: 'b1', name: 'Glowly', actions: actionsAt('already') }))
  check('one already requested on TRYBE says so', /Already requested on TRYBE/.test(already) && !/Add to Ready to send/.test(already))
  const busy = drawn(h(RowAction, { id: 'b1', name: 'Glowly', actions: actionsAt(null, { busy: true }) }))
  check('while another draft or send runs, the button waits and says why', /disabled=""/.test(busy) && /Busy with another send or draft/.test(busy))
  check('the same writable rule as the brand details', canWriteTo(null) && canWriteTo('new') && canWriteTo('not_fit') && !canWriteTo('drafted') && !canWriteTo('sent') && !canWriteTo('already') && !canWriteTo('skipped'))

  const BN = read('components/labs/TrybeBestNew.tsx'), O = read('components/labs/TrybeOutreach.tsx'), P = read('components/labs/TrybeBrandPeek.tsx')
  check('every row carries it, kept from opening the brand page', /\{actions && <span className="ml-auto" data-own-click><RowAction id=\{b\.brand_id\} name=\{b\.name\} actions=\{actions\} \/><\/span>\}/.test(BN))
  check('one press adds every row not written yet', /Add all \{writable\.length\} to Ready to send/.test(BN) && /writable\.length > 1/.test(BN) && /actions\.messageMany\(ids\)/.test(BN))
  check('the box writes through the same draft as Find brands (never a second request)', /messageMany: async \(ids\) => \{ await draftPicked\(ids\) \}/.test(O) && /message: async \(id\) => \{ await draftPicked\(\[id\]\) \}/.test(O))
  check('the brand details and the row name where it stands from one list', /export const PEEK_WHERE/.test(P) && /PEEK_WHERE\[status\]/.test(read('components/labs/TrybeRowAction.tsx')) && /import \{ RowAction, canWriteTo, noRequestWhy, BUSY \} from '@\/components\/labs\/TrybeRowAction'/.test(BN))

  // ── Star brands has the same row buttons (Seb, 2026-12-08) ─────────────────
  const ST = read('components/labs/TrybeStarBrands.tsx')
  check('every Star brands card carries the same next step, in its own colour, pressed without ticking the card', /\{actions && !blocked && <span className="ml-auto" onClick=\{\(e\) => \{ e\.preventDefault\(\); e\.stopPropagation\(\) \}\}><RowAction id=\{b\.brand_id\} name=\{b\.name\} actions=\{actions\} color=\{COLOR\} \/><\/span>\}/.test(ST))
  check('Star brands gets the page\u2019s draft and send', /<TrybeStarBrands [^\n]*actions=\{peekActions\}/.test(O))
  check('a brand you work with, that invited you or that you asked shows no button (its badge says why)', /actions && !blocked && /.test(ST))
  check('a brand written from its card cannot be ticked and written again', /checked=\{picked\.has\(b\.brand_id\) && !blocked && !written\} disabled=\{blocked \|\| written\}/.test(ST) && /!noNewRequest\(stOf\(b\)\) && !writtenOf\(b\)/.test(ST))
  check('the words under the button say both ways', /Press Add to Ready to send on a brand, then Send now right here\./.test(ST))
  const pink = drawn(h(RowAction, { id: 'b1', name: 'Glowly', actions: actionsAt('drafted'), color: '#C026D3' }))
  check('the row button takes the list\u2019s colour', /background:#C026D3/.test(pink.replace(/\s/g, '')), pink)
  check('the box still opens with actions where messaging is open, and not in the preview', /hunt=\{<TrybeBestNew today scoutOpens=\{scoutOpens\} onSeeAll=\{seeNew\} actions=\{peekActions\} \/>\}/.test(O) && /const peekActions: PeekActions \| undefined = preview \? undefined/.test(O))

  // ── Find brands has them too: the table and the cards (Seb, 2026-12-08) ────
  const quietDraft = drawn(h(RowAction, { id: 'b1', name: 'Glowly', actions: actionsAt('drafted'), showWhere: false }))
  check('where the list already says where it stands, the row shows only the next step', /Send now/.test(quietDraft) && !/In Ready to send/.test(quietDraft), quietDraft)
  const quietSent = drawn(h(RowAction, { id: 'b1', name: 'Glowly', actions: actionsAt('sent'), showWhere: false }))
  check('a sent one there offers See it, without saying Sent twice', /See it/.test(quietSent) && !/>Sent</.test(quietSent), quietSent)
  check('a passed one there shows nothing more', drawn(h(RowAction, { id: 'b1', name: 'Glowly', actions: actionsAt('skipped'), showWhere: false })) === '')
  const { default: TrybeBrandTable } = await import('../components/labs/TrybeBrandTable')
  const row = { brand_id: 'b1', name: 'Glowly', website: null, categories: ['Beauty'], about: 'Serums.', status: null, pick: 48, pick_read: 4, crowd: null, room_pay: null }
  const noop = () => {}
  const tableFresh = drawn(h(TrybeBrandTable, { brands: [row], picked: new Set<string>(), onPick: noop, taken: ['drafted', 'sending', 'sent', 'already', 'failed'], preview: false, whereOf: () => null, actions: actionsAt(null) }))
  check('the Find brands table offers Add to Ready to send on a row', /Add to Ready to send/.test(tableFresh), tableFresh.slice(0, 300))
  const tableDraft = drawn(h(TrybeBrandTable, { brands: [{ ...row, status: 'drafted' }], picked: new Set<string>(), onPick: noop, taken: ['drafted', 'sending', 'sent', 'already', 'failed'], preview: false, whereOf: () => 'Ready to send', actions: actionsAt('drafted') }))
  check('a written row offers Send now and is not greyed as if done', /Send now/.test(tableDraft) && !/opacity:0\.62/.test(tableDraft.replace(/\s/g, '')))
  const tableSent = drawn(h(TrybeBrandTable, { brands: [{ ...row, status: 'sent' }], picked: new Set<string>(), onPick: noop, taken: ['drafted', 'sending', 'sent', 'already', 'failed'], preview: false, whereOf: () => 'Sent', actions: actionsAt('sent') }))
  check('a sent row stays greyed, with no button to write again', /opacity:0\.62/.test(tableSent.replace(/\s/g, '')) && !/Add to Ready to send|Send now/.test(tableSent))
  const tableBlocked = drawn(h(TrybeBrandTable, { brands: [row], picked: new Set<string>(), onPick: noop, taken: [], preview: false, whereOf: () => null, standingOf: () => ['requested' as const], actions: actionsAt(null) }))
  check('a brand you already asked on TRYBE gets no button in the table', !/Add to Ready to send/.test(tableBlocked))
  const tablePreview = drawn(h(TrybeBrandTable, { brands: [row], picked: new Set<string>(), onPick: noop, taken: [], preview: true, whereOf: () => null }))
  check('the preview has no buttons', !/Add to Ready to send/.test(tablePreview))
  check('Find brands hands the table the page’s draft and send', /<TrybeBrandTable [^\n]*actions=\{peekActions\}/.test(O))
  check('each Find brands card carries it, pressed without ticking the card', /\{peekActions && !blocked && <span className="ml-auto" onClick=\{e => \{ e\.preventDefault\(\); e\.stopPropagation\(\) \}\}><RowAction id=\{b\.brand_id\} name=\{b\.name\} actions=\{peekActions\} showWhere=\{false\} \/><\/span>\}/.test(O))
  check('a written card is not greyed as if done', /\$\{taken \? \(toSend \? '' : 'opacity-60'\) : 'cursor-pointer'\}/.test(O))
  check('a written brand’s tick box says it waits in Ready to send, not in Sent', /already written and waiting in Ready to send/.test(O) && !/waiting in Sent/.test(O))

  // ── The Top 100 board has them too (Seb, 2026-12-08) ───────────────────────
  const TB = read('components/labs/TrybeTopBoard.tsx')
  check('Worth contacting carries the shared row button instead of its own Write a message', /\{actions && !blockedOf\(b\.id\) && <RowAction id=\{b\.id\} name=\{name\(b\.id\)\} actions=\{actions\} \/>\}/.test(TB) && !/Write a message/.test(TB))
  check('every leaderboard row carries it under where you stand', /<span className="font-semibold" style=\{\{ color: youColor\(b\.id\) \}\}>\{youWords\(b\.id\)\}<\/span>\s*\{actions && !blockedOf\(b\.id\) && <div className="mt-1"><RowAction id=\{b\.id\} name=\{name\(b\.id\)\} actions=\{actions\} showWhere=\{false\} \/><\/div>\}/.test(TB))
  check('a message written from a row shows at once, before the board is read again', /const liveStatusOf = \(id: string\) => actions\?\.mineOf\(id\)\?\.status \?\? board\?\.status\[id\] \?\? null/.test(TB) && /const youWords = \(id: string\) => \{ const s = liveStatusOf\(id\)/.test(TB))
  check('a brand asked on TRYBE itself counts as asked: no button, not worth contacting, and its words say so', /board\?\.status\[id\] \?\? \(blockedOf\(id\) \? 'already' : null\)/.test(TB) && /standingWord\(id\)\?\.label \?\? 'Not asked yet'/.test(TB))
  check('the board gets where you stand on TRYBE', /<TrybeTopBoard [^\n]*standing=\{myStanding\}/.test(O))

  // ── Most active has them too, and no row offers a second request ─────────
  const asked = drawn(h(RowAction, { id: 'b1', name: 'Glowly', actions: actionsAt(null, { standingOf: () => ['requested'] }) }))
  check('a brand asked on TRYBE itself says Already requested, with no button', /Already requested/.test(asked) && !/Add to Ready to send/.test(asked), asked)
  const invited = drawn(h(RowAction, { id: 'b1', name: 'Glowly', actions: actionsAt(null, { standingOf: () => ['messaged', 'invited'] }) }))
  check('one that invited you says Invited you', /Invited you/.test(invited) && !/Add to Ready to send/.test(invited), invited)
  const quietAsked = drawn(h(RowAction, { id: 'b1', name: 'Glowly', actions: actionsAt(null, { standingOf: () => ['working'] }), showWhere: false }))
  check('it says so even where the list shows only the next step, since nothing else on the row says it', /Already working with/.test(quietAsked))
  const chatted = drawn(h(RowAction, { id: 'b1', name: 'Glowly', actions: actionsAt(null, { standingOf: () => ['messaged'] }) }))
  check('a chat alone is no request: the button stays', /Add to Ready to send/.test(chatted))
  const writtenAsked = drawn(h(RowAction, { id: 'b1', name: 'Glowly', actions: actionsAt('drafted', { standingOf: () => ['requested'] }) }))
  check('a message already written can still be sent or edited', /Send now/.test(writtenAsked))
  check('the page tells every row where you stand on TRYBE', /standingOf: \(id, name\) => standingOfBrand\(\{ brand_id: id, name \}\),/.test(O))
  check('Add all leaves out brands asked on TRYBE itself', /canWriteTo\(actions\.mineOf\(b\.brand_id\)\?\.status\) && !noRequestWhy\(actions, b\.brand_id, b\.name\)/.test(BN))
  const AC = read('components/labs/TrybeActive.tsx')
  check('every Most active row carries the next step, beside its TRYBE link', /\{actions && <RowAction id=\{b\.brand_id\} name=\{b\.name\} actions=\{actions\} showWhere=\{false\} \/>\}\s*<TrybeLink /.test(AC))
  check('its status chip shows a message written from the row at once', /const st = actions\?\.mineOf\(b\.brand_id\)\?\.status \?\? b\.status/.test(AC) && /\{st && STATUS_WORDS\[st\] && /.test(AC))

  // ── What a brand does, on its row ──────────────────────────────────────────
  const what = drawn(h(BrandWhat, { categories: ['Beauty', 'Skincare', 'Beauty', 'Wellness', 'Hair'], about: '  Clean   serums for\nsensitive skin.  ' }))
  check('its categories, without repeats, up to three', /Beauty/.test(what) && /Skincare/.test(what) && /Wellness/.test(what) && !/Hair/.test(what) && (what.match(/>Beauty</g) || []).length === 1, what)
  check('and the first line of its description, tidied', /Clean serums for sensitive skin\./.test(what))
  const nothing = drawn(h(BrandWhat, { categories: [], about: null }))
  check('a brand with neither says so, not a blank', /No category or description on TRYBE yet/.test(nothing))
  const onlyCats = drawn(h(BrandWhat, { categories: ['Pets'], about: '' }))
  check('categories alone draw without an empty line', /Pets/.test(onlyCats) && !/line-clamp-1/.test(onlyCats))
  const two = drawn(h(BrandWhat, { categories: ['A', 'B', 'C'], max: 2 }))
  check('the table keeps it to two', /A/.test(two) && /B/.test(two) && !/>C</.test(two))

  const S = read('components/labs/TrybeStarBrands.tsx'), T = read('components/labs/TrybeBrandTable.tsx')
  check('Star brands shows it on every card', /<BrandWhat categories=\{b\.categories\} about=\{b\.about\} \/>/.test(S) && /categories\?: string\[\]; about\?: string \| null/.test(S))
  check('Best new brands shows it on every row', /<BrandWhat categories=\{b\.categories\} about=\{b\.about\} \/>/.test(BN) && /about\?: string \| null \}/.test(BN))
  check('the Find brands table shows it always, not only when nothing else fills the line', /<BrandWhat categories=\{b\.categories\} about=\{b\.about\} max=\{2\}/.test(T) && !/: \(b\.categories \|\| \[\]\)\.slice\(0, 2\)\.join\(', '\)\}/.test(T))
  check('the browse answer carries both for every brand', /brand_id: r\.brand_id, name: r\.name, website: r\.website, categories: r\.categories \|\| \[\], about: r\.about,/.test(read('app/api/labs/trybe/route.ts')))

  // ── No dashes in what the creator reads ────────────────────────────────────
  const shown = (src: string) => { const c = src.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '').replace(/\$\{[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, ' '); return [...c.matchAll(/'([^'\n]*)'|`([^`\n]*)`|>([^<>{}\n]+)</g)].map((m) => m[1] ?? m[2] ?? m[3] ?? '').join('\n') }
  check('no dashes in what the creator reads', ![BN].some((s) => /[–—]| - /.test(shown(s))) && ![fresh, drafted, what, nothing].some((s) => /[–—]/.test(s)))

  if (failures.length) { console.error(`trybe row actions: ${failures.length} failed\n - ${failures.join('\n - ')}`); process.exit(1) }
  console.log('trybe row actions: Best new brands, Star brands, Find brands (table and cards), the Top 100 board and Most active write and send from each row, never a second request, Best new adds all at once, and the lists show what each brand does')
}
main().catch((e) => { console.error(e); process.exit(1) })
