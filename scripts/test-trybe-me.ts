// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHO YOU ARE ON TRYBE, FROM YOUR OWN CHATS (lib/trybe-me). TRYBE's profile
// answers 404 (Seb's check, 2026-12-21), so MVP tells a member's own messages
// from a brand's by who wrote last in many different brands' chats, only
// when that is clear. Run: npx tsx scripts/test-trybe-me.ts

import { readFileSync } from 'node:fs'
import { meFromChats, ME_MIN_CHATS } from '../lib/trybe-me'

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

if (failures.length) {
  console.error('❌ trybe me failed:\n  - ' + failures.join('\n  - '))
  process.exit(1)
}
console.log('✓ trybe me passed')
