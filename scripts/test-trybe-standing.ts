// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHERE YOU ALREADY STAND WITH A BRAND, ON STAR BRANDS (Seb, 2026-12-05:
// "either don't show up, or if they show up ... a little badge that says
// already working with ... already requested ... already messaged").
// lib/trybe-standing, then where Star brands uses it.

import { readFileSync } from 'node:fs'
import { standingOf, noNewRequest, withoutWorking, standingGaps, chatKey, STANDING_WORDS, STANDING_ORDER, type StandingSources } from '../lib/trybe-standing'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 300)}` : ''}`) }
const DASH = /[–—]| - /

const src: StandingSources = {
  working: ['nobl', 'cheeky'],
  invited: ['eflame'],
  requested: ['statik', 'cheeky'],
  chats: ['NOBL Team', 'Statik (DM)', 'Creators Lounge (Group)', 'Chef Preserve'],
}
const b = (brand_id: string, name: string) => ({ brand_id, name })

// ── each standing, read from your own TRYBE ──
check('a brand you send videos to is Already working with, before anything else', JSON.stringify(standingOf(b('nobl', 'NOBL'), src)) === '["working","messaged"]', standingOf(b('nobl', 'NOBL'), src))
check('a brand you asked and that answered nothing yet is Already requested, and its chat is Already messaged', JSON.stringify(standingOf(b('statik', 'Statik'), src)) === '["requested","messaged"]', standingOf(b('statik', 'Statik'), src))
check('a brand that invited you', JSON.stringify(standingOf(b('eflame', 'EFLAME DETECTIVE'), src)) === '["invited"]')
check('a chat alone: Already messaged', JSON.stringify(standingOf(b('chef', 'Chef Preserve'), src)) === '["messaged"]')
check('a group chat is no chat with the brand', standingOf(b('cl', 'Creators Lounge'), src).length === 0)
check('a brand you never touched has no badge', standingOf(b('zulay', 'Zulay Kitchen'), src).length === 0)
check('chat names read as brand names: case, (DM), team and official left out', chatKey('NOBL Team') === 'nobl' && chatKey('Statik (DM)') === 'statik' && chatKey('Official Ridge') === 'ridge')

// ── never a second request ──
check('no new request to a brand you work with, that invited you, or that you asked; a chat alone does not stop one', noNewRequest(['working']) && noNewRequest(['invited']) && noNewRequest(['requested', 'messaged']) && !noNewRequest(['messaged']) && !noNewRequest([]))

// ── brands you work with leave the list unless shown ──
const list = [b('nobl', 'NOBL'), b('statik', 'Statik'), b('zulay', 'Zulay Kitchen'), b('cheeky', 'Cheeky')]
const of = (x: { brand_id: string; name: string }) => standingOf(x, src)
const hidden = withoutWorking(list, of, false), all = withoutWorking(list, of, true)
check('left out by default, and counted', hidden.working === 2 && hidden.shown.map((x) => x.brand_id).join(',') === 'statik,zulay', hidden)
check('shown when asked, still counted', all.working === 2 && all.shown.length === 4)

// ── nothing read is never none ──
check('every source read: nothing to say', standingGaps(src) === null)
check('a source not read is said', standingGaps({ ...src, requested: null }) === 'MVP has not read your requests on TRYBE yet, so a brand there may show without its badge.')
check('several not read, in one sentence', standingGaps({ working: null, invited: null, requested: src.requested, chats: null }) === 'MVP has not read the brands you work with, your invites and your chats on TRYBE yet, so a brand there may show without its badge.')
check('not read gives no badge, never a wrong one', standingOf(b('nobl', 'NOBL'), { working: null, invited: null, requested: null, chats: null }).length === 0)

// ── the words ──
check('the badges say it as Seb did', STANDING_WORDS.working.label === 'Already working with' && STANDING_WORDS.requested.label === 'Already requested' && STANDING_WORDS.messaged.label === 'Already messaged' && STANDING_WORDS.invited.label === 'Invited you')
check('no dash in any badge or its reason', STANDING_ORDER.every((k) => !DASH.test(STANDING_WORDS[k].label + STANDING_WORDS[k].why)))

// ── where it is ──
const S = readFileSync('components/labs/TrybeStarBrands.tsx', 'utf8')
const O = readFileSync('components/labs/TrybeOutreach.tsx', 'utf8')
check('Star brands leaves out brands you work with, says how many, and shows them on asking', /const \{ shown, working \} = withoutWorking\(brands, stOf, showWorking\)/.test(S) && /you already work with on TRYBE \$\{working === 1 \? 'is' : 'are'\} left out\.`/.test(S) && /\{showWorking \? 'Leave them out' : 'Show them'\}/.test(S) && /\{shown\.map\(\(b, i\) => \{/.test(S))
check('each row wears its badges; Invited you opens Invites', /\{st\.map\(\(x\) => \(/.test(S) && /x === 'invited' && onInvites/.test(S) && /STANDING_WORDS\[x\]\.label/.test(S))
check('no tick and no request for a brand you work with, that invited you, or that you asked', /disabled=\{blocked\}/.test(S) && /const pickedIds = brands\.filter\(\(b\) => picked\.has\(b\.brand_id\) && !noNewRequest\(stOf\(b\)\)\)/.test(S))
check('what was not read is said on the page, with the requests read offered, never started by itself', /\{gaps && \(/.test(S) && />Read your requests from TRYBE<\/button>/.test(S) && /onReadRequests=\{canRequests \? \(\) => void loadRequests\(true\) : undefined\} readingRequests=\{requestsPage\}/.test(O))
check('TRYBE’s page builds the sources from what it reads, each null until read', /working: joinedIds,/.test(O) && /invited: boxInvites \? boxInvites\.invites\.map\(\(i\) => i\.brandId\) : null,/.test(O) && /requested: requests \? Object\.values\(requests\.flags\)\.filter\(\(f\) => f\.pendingRequest\)\.map\(\(f\) => f\.brandId\) : null,/.test(O) && /chats: inbox \? inbox\.convos\.map\(\(c\) => c\.name\) : null,/.test(O) && /standing=\{starStanding\} onInvites=\{\(\) => go\('invites'\)\}/.test(O))
check('every brand waiting on a request is kept from TRYBE’s list, and requests and invites are read for Star brands too', /if \(brandIdsRef\.current\.has\(f\.brandId\) \|\| f\.pendingRequest \|\| f\.pendingInvite\) flags\[f\.brandId\] = f/.test(O) && /\(tab === 'sent' \|\| tab === 'week'\) && !requests\) void loadRequests\(\)/.test(O) && /if \(tab !== 'stars' \|\| requests\) return/.test(O) && /tab === 'home' \|\| tab === 'invites' \|\| tab === 'stars'\)\) void loadBoxInvites\(\)/.test(O))

if (failures.length) { console.error(`trybe standing: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('trybe standing: Star brands leaves out brands you work with (or shows them marked), badges Invited you, Already requested and Already messaged from your own TRYBE, never a second request, and says what it could not read')
