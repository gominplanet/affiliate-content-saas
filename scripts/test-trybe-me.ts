// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHO YOU ARE ON TRYBE, FROM YOUR OWN CHATS (lib/trybe-me). TRYBE's profile
// answers 404 (Seb's check, 2026-12-21), so MVP tells a member's own messages
// from a brand's by who wrote last in many different brands' chats, only
// when that is clear. Run: npx tsx scripts/test-trybe-me.ts

import { readFileSync } from 'node:fs'
import { meFromChats, ME_MIN_CHATS, cleanTrybeUsername, publicProfilePath, publicIdentity } from '../lib/trybe-me'
import { SCOUT_LATEST_VERSION, SCOUT_TRYBE_PROFILE_MIN_VERSION, SCOUT_PERMISSIONS } from '../lib/scout-version'
import { SCOUT_RELEASES } from '../lib/scout-news'

const failures: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) failures.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')

const chat = (id: string, name: string, ...senderIds: string[]) => ({ chatId: id, name, senderIds })

// The member wrote last in 5 brands' chats; each brand wrote last with its own person.
const mine = meFromChats([
  chat('c1', 'NOBL', 'me-1111', 'user-me-1'), chat('c2', 'TAO Clean', 'me-1111'), chat('c3', 'BRYN', 'user-me-1'),
  chat('c4', 'Kings Loot', 'me-1111'), chat('c5', 'Vincero', 'me-1111'),
  chat('c6', 'Chef Preserve', 'chef-2222'), chat('c7', 'Movira', 'movi-3333'),
])
check('the member is the one writing in many brands\u2019 chats', mine.includes('me-1111'))
check('every id the member carries counts', mine.includes('user-me-1'))
check('a brand person is never taken for the member', !mine.includes('chef-2222') && !mine.includes('movi-3333'))
check('too few chats: no one', meFromChats([chat('c1', 'A', 'me-1111'), chat('c2', 'B', 'me-1111'), chat('c3', 'C', 'b-3333')]).length === 0)
check('the minimum is 3 chats', ME_MIN_CHATS === 3)
// An agency writing last for 3 brands while the member did for 2: not clear.
check('not twice anyone else: no one', meFromChats([
  chat('c1', 'A', 'agency-1'), chat('c2', 'B', 'agency-1'), chat('c3', 'C', 'agency-1'),
  chat('c4', 'D', 'me-1111'), chat('c5', 'E', 'me-1111'),
]).length === 0)
// A clear leader that is still a sliver of many chats: not clear.
const many = Array.from({ length: 30 }, (_, i) => chat(`b${i}`, `Brand ${i}`, `rep-${1000 + i}`))
check('less than a fifth of the chats: no one', meFromChats([...many, chat('x1', 'X', 'me-1111'), chat('x2', 'Y', 'me-1111'), chat('x3', 'Z', 'me-1111')]).length === 0)
check('group chats are left out', meFromChats([
  chat('g1', 'Creators (group)', 'creator-9'), chat('g2', 'Tips (group)', 'creator-9'), chat('g3', 'News (group)', 'creator-9'),
  chat('c1', 'A', 'rep-1'),
]).length === 0)
check('no senders: no one', meFromChats([chat('c1', 'A'), chat('c2', 'B')]).length === 0)
check('no chats: no one', meFromChats([]).length === 0)

// Wired where the profile ids were the only way.
const INBOX = read('components/labs/TrybeInbox.tsx')
const CHAT = read('components/labs/brand-chat.ts')
check('Inbox list: falls back to who wrote last', /const guessed = meFromConvos\(list\)/.test(INBOX) && /setMe\(prev => \(prev\.length \? prev : guessed\)\)/.test(INBOX))
check('Inbox for the page around it: falls back too', /me: me\.length \|\| myName \? me : meFromConvos\(convos\)/.test(INBOX))
check('brand chat for Script writer and Save brand info: profile, then ids you sent with, then who wrote last', /\.\.\.savedMe\(\)/.test(CHAT) && /known\.length \? known : meFromConvos\(chats\)/.test(CHAT))
check('the module has no imports', !/^import /m.test(read('lib/trybe-me.ts')))

// The Top creators view asks for no words; its admin line says so instead of "0 of 0".
check('Top creators: no "0 of 0 videos" words line', /creatorsOnly \? 'Top creators asks for no words, so none were read\.'/.test(read('components/labs/TrybeWorking.tsx')))

// ── Your TRYBE username, confirmed on TRYBE (SCOUT 1.75.0) ──
// Shaped like TRYBE's public profile answer (made-up person).
const pub = { success: true, data: { username: 'zoe_park', firstName: 'Zoe', lastName: 'Park', photoUrl: 'https://cdn.example.com/p.jpg',
  profile: { id: 'prof-1111-aaaa', userId: 'user-2222-bbbb', gender: 'Female', birthYear: 1990, country: 'US', city: 'Austin', state: 'Texas', niches: [{ name: 'fitness' }] } } }
const who = publicIdentity(pub)
check('the username, the name and the TRYBE ids are read', who.username === 'zoe_park' && who.name === 'Zoe Park' && who.ids.includes('prof-1111-aaaa') && who.ids.includes('user-2222-bbbb'))
check('nothing else in the answer is taken (birth year, gender, city, photo)', JSON.stringify(who) === JSON.stringify({ username: 'zoe_park', name: 'Zoe Park', ids: ['prof-1111-aaaa', 'user-2222-bbbb'] }))
check('an answer with no profile gives nothing made up', JSON.stringify(publicIdentity({})) === JSON.stringify({ username: null, name: '', ids: [] }) && publicIdentity(null).ids.length === 0)
check('a username as SCOUT allows it', cleanTrybeUsername('@zoe_park') === 'zoe_park' && cleanTrybeUsername('zoe.park-1') === 'zoe.park-1' && cleanTrybeUsername('Zoe Park') === null && cleanTrybeUsername('../x') === null && cleanTrybeUsername('..') === null && cleanTrybeUsername('.hidden') === null && cleanTrybeUsername('a') === null)
check('the public profile address, and none for a username SCOUT would refuse', publicProfilePath('@zoe_park') === '/backend/api/public/creators/zoe_park/profile' && publicProfilePath('bad name') === null)
const BG = read('extension/background.js')
const allowLine = BG.split('\n').find((l) => l.includes("method: 'GET'") && l.includes('api\\/public\\/creators')) || ''
const allowSrc = allowLine.match(/re: \/(.+)\/ \},?$/)
const allowRe = allowSrc ? new RegExp(allowSrc[1]) : null
check('SCOUT allows that address, read only, and nothing around it', !!allowRe && allowRe.test('/backend/api/public/creators/zoe_park/profile') && !allowRe.test('/backend/api/public/creators/zoe_park/earnings') && !allowRe.test('/backend/api/public/creators/zoe_park/profile?x=1') && !allowRe.test('/backend/api/public/creators/../profile'))
const MF = JSON.parse(read('extension/manifest.json')) as { version: string; permissions: string[] }
check('SCOUT 1.75.0: manifest, the app, the news and the store notes agree', MF.version === SCOUT_LATEST_VERSION && SCOUT_TRYBE_PROFILE_MIN_VERSION === '1.75.0' && SCOUT_RELEASES.some((r) => r.version === '1.75.0') && /(Latest release|Previous): \*\*1\.75\.0\*\*: SCOUT may read one more TRYBE address, read only/.test(read('extension/CHROME-WEB-STORE.md')))
check('no new permission', JSON.stringify([...MF.permissions].sort()) === JSON.stringify([...SCOUT_PERMISSIONS].sort()))
const W = read('components/labs/TrybeWorking.tsx')
check('Find me asks TRYBE only about the member\u2019s own usernames, never the search box', /for \(const \[h, from\] of \[\[kept, 'kept'\], \[mine\?\.tiktok, 'tiktok'\], \[mine\?\.instagram, 'instagram'\]\] as const\)/.test(W) && !/\[q, 'typed'\]/.test(W))
check('at most three usernames, one at a time', /for \(const o of options\.slice\(0, 3\)\)/.test(W))
check('found: its TRYBE ids find the member\u2019s videos; an older SCOUT is said', /setMeIds\(found\.ids\)/.test(W) && /this needs SCOUT \$\{SCOUT_TRYBE_PROFILE_MIN_VERSION\}/.test(W))
check('a username TRYBE does not know is said, never called missing from TRYBE in other words', /TRYBE has no creator \$\{missing\.map/.test(W) && /TRYBE has no creator @\$\{u\}\. Check the spelling/.test(W))
// Seb, 2026-12-21: "why does it always revert back to gominreviews?" Find me
// kept the username TRYBE had just said it did not know, and tried it first.
const FIND = W.slice(W.indexOf('const findMe = async'), W.indexOf('const checkMine = async'))
const CHECK = W.slice(W.indexOf('const checkMine = async'), W.indexOf('const clearSearch'))
check('Find me forgets a kept username TRYBE does not know', /if \(missing\.some\(\(o\) => o\.from === 'kept'\)\) \{ try \{ localStorage\.removeItem\(ME_KEY\) \}/.test(FIND))
check('a username TRYBE does not know is never searched or kept again', /const left = options\.filter\(\(o\) => !isMissing\(o\.h\)\)/.test(FIND) && /\?\? left\[0\] \?\? null/.test(FIND) && !/\?\? options\[0\]/.test(FIND) && /if \(isMissing\(q\)\) setQ\(''\)/.test(FIND))
check('the member can type their own TRYBE username, and MVP checks it on TRYBE before keeping it', /const a = await askTrybe\(u\)/.test(CHECK) && CHECK.indexOf('keepMine(a.h, a.ids)') > CHECK.indexOf("if (a.kind === 'found')") && (CHECK.match(/keepMine\(/g) || []).length === 1 && /aria-label="Your TRYBE username"/.test(W) && /Check on TRYBE/.test(W))
check('a confirmed username is kept for next time, and a wrong match can be corrected', /Find me uses it from now on\./.test(CHECK) && />Not you\?<\/button>/.test(W))
check('only TRYBE\u2019s answer with the same username counts as found', /normalizeSearch\(id\.username\) === normalizeSearch\(h\) \? \{ kind: 'found'/.test(W))

if (failures.length) {
  console.error('❌ trybe me failed:\n  - ' + failures.join('\n  - '))
  process.exit(1)
}
console.log('✓ trybe me passed')
