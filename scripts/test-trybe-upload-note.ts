// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TELL THE BRAND ABOUT THE UPLOAD (Seb, 2026-10-29). Pinned: one message per
// brand for all the videos just sent to it, naming the products and the
// creator, never talking pay, without dashes; sent only by a tap, through
// the chat send that says Sent only once it shows in the chat; no chat and
// already told today are said; Open the chat opens the Inbox on that chat.
import { brandChat, brandGroupChat, isRoom, memberCount, nearChats } from '../lib/trybe-brand-chat'
import { readFileSync } from 'node:fs'
import { uploadNoteText, toldToday } from '../lib/trybe-upload-note'
import { termsHits } from '../lib/trybe-outreach'

const fails: string[] = []
const check = (name: string, ok: boolean | undefined) => { if (!ok) fails.push(name) }
const read = (f: string) => readFileSync(f, 'utf8')

const one = uploadNoteText('Bassdash', [{ products: ["Men's UPF 50+ Long Sleeve Hunting Hoodie with Mask FS06M"] }], 'Seb Gomin')
check('one video: the brand, the product, in review, and the first name', /^Hi Bassdash team! I just sent you a new video for Men's UPF 50\+ Long Sleeve Hunting Hoodie with Mask FS06M\. It is in your review now\./.test(one) && /Thanks, Seb!$/.test(one))
const three = uploadNoteText('Bassdash', [{ products: ['Hoodie A'] }, { products: ['Shorts B'] }, { products: ['Hoodie A', 'Boots C'] }], '')
check('several videos: one message, counted, products listed once', /I just sent you 3 new videos for Hoodie A, Shorts B and more\. They are in your review now\./.test(three) && /Thanks!$/.test(three))
check('no product picked: still a whole sentence', /I just sent you a new video\. It is in your review now\./.test(uploadNoteText('Haus', [{ products: [] }])))
check('the message never talks pay, and has no dashes', [one, three].every((t) => termsHits(t).length === 0 && !/[–—]| - /.test(t)))

const now = new Date('2026-10-29T15:00:00')
check('told today is said; told yesterday is not', toldToday({ b1: new Date('2026-10-29T09:12:00').toISOString() }, 'b1', now) !== null && toldToday({ b1: new Date('2026-10-28T20:00:00').toISOString() }, 'b1', now) === null && toldToday({}, 'b1', now) === null)

const U = read('components/labs/TrybeUpload.tsx'), T = read('components/labs/TrybeUploadTell.tsx'), O = read('components/labs/TrybeOutreach.tsx')
check('one box per brand, for videos confirmed in its review', /if \(v\.stage !== 'in_review' \|\| !v\.choice\.brandId\) continue/.test(U) && /<TrybeUploadTell key=\{brandId\}/.test(U) && /chat=\{inbox \? chatFor\(g\.brandName, inbox\.convos\) : null\}/.test(U))
check('sent only by a tap, through the send that confirms it in the chat', /onClick=\{\(\) => void send\(\)\}/.test(T) && /await sendInTrybeChat\(chat\.id, text\.trim\(\), me, myName\)/.test(T) && !/useEffect\([^)]*send\(/.test(T))
// The pay word ban is lifted (Seb, 2026-12-19: "lift the pay word ban"): the creator sends their own words.
check('pay words never block the send', !/termsHits/.test(T) && /disabled=\{sending \|\| made\.by === 'writing' \|\| !text\.trim\(\)\}/.test(T) && !/TRYBE messages never talk pay/.test(T))
check('no chat, still reading, no SCOUT and told today are each said', /MVP read your \{convos\.length \? `\$\{convos\.length\} newest ` : ''\}TRYBE chats and none is named \{brandName\}/.test(T) && /Reading your TRYBE chats/.test(T) && /Sending in TRYBE chats needs SCOUT/.test(T) && /You told \$\{brandName\} at \$\{time\(told\)\} today/.test(T))
check('Open the chat opens that chat in the Inbox', /<TrybeUpload inbox=\{inbox\} canChat=\{canInbox\} onOpenChat=\{\(id\) => \{ setOpenChat\(o => \(\{ id, n: \(o\?\.n \?\? 0\) \+ 1 \}\)\); go\('inbox'\) \}\}\s*preset=\{uploadPreset\} onPresetUsed=\{\(\) => setUploadPreset\(null\)\} \/>/.test(O))

// IN THE CREATOR'S VOICE (Seb, 2026-10-29: "make it the user's voice").
const R = read('app/api/labs/trybe/route.ts')
const writer = R.slice(R.indexOf("if (action === 'upload_note')"), R.indexOf("if (action === 'kickoff' || action === 'followup')"))
check('the server writes it from the creator\'s own messages', writer.length > 200 && /readVoiceBody\(body\.voice\)/.test(writer) && /VOICE_RULE/.test(writer) && /voiceBlock\(voice\)/.test(writer))
check('it is spend gated and counted', /spendGate\(userId, tier(, \{ own: true \})?\)/.test(writer) && /feature: 'trybe_upload_note'/.test(writer))
check('a sum of money MVP made up is written once more, then refused, never shown', /const hit = text \? madeUpAmount\(text, own\) : null/.test(writer) && /if \(hit\) text = await write\(AMOUNT_RETRY\(hit\)\)/.test(writer) && /if \(still\) return NextResponse\.json\(\{ error/.test(writer) && /BANNED_RULE/.test(writer))
check('no dashes reach the box', /replace\(\/\\s\*\[–—\]\\s\*\/g, ', '\)/.test(writer))
check('any brand they sent to, joined through MVP or not', !/from\('trybe_brands'\)/.test(writer))
check('the box asks for it with the voice samples', /action: 'upload_note'/.test(T) && /const voice = readVoice\(\)/.test(T))
check('which message is showing is said: their voice, or the standard one and why', /Written the way you write to brands, from your own TRYBE messages/.test(T) && /This is MVP's standard message\. \$\{made\.why/.test(T) && /MVP has not read how you write to brands yet/.test(T) && /MVP could not write it your way just now/.test(T))
check('a failure falls back to the standard message, never an empty box', (T.match(/return standard\(/g) ?? []).length >= 2 && /catch \{\s*\n\s*standard\(/.test(T))
check('words the creator changed are never overwritten by a late answer', /if \(mine !== run\.current \|\| edited\.current\) return/.test(T) && /if \(showing && !edited\.current\) void write\(\)/.test(T))
check('what MVP wrote is never learned back as the creator\'s own writing', (T.match(/rememberMvpText\(/g) ?? []).length >= 2)
check('a brand told today is not written to again for nothing', /const showing = told !== undefined && \(!told \|\| again\)/.test(T))

// A GROUP CHAT NAMED AFTER THE BRAND (Seb, 2026-12-28: "it says that I do not have a chat with Jack Abrahams ... But I do have a chat with Jack Abrahams").
{
  const c = (id: string, name: string, at: number, raw: unknown = {}) => ({ id, name, at, raw })
  const list = [c('a', 'Jack Abrahams (group)', 5, { memberCount: 4 }), c('b', 'Jack Abrahams Creators (group)', 9, { members: new Array(300).fill(0) }), c('d', 'Ridge Wallets', 3), c('e', 'Ridgeline Co', 4)]
  check('the brand\u2019s group chat is its chat; a room of 300 creators never is', brandChat('Jack Abrahams', list)?.id === 'a' && isRoom(list[1]) && !isRoom(list[0]) && memberCount(list[0].raw) === 4 && brandChat('Jack Abrahams Creators', list) === null)
  check('a chat whose name only holds the brand\u2019s is offered to pick, whole words only, never used by itself', nearChats('Ridge', list).map((x) => x.id).join() === 'd' && nearChats('Jack Abrahams', list).length === 0 && /onClick=\{\(\) => setPicked\(c\)\}/.test(T) && /const chat = found \?\? picked/.test(T))
  check('the note says which chat it goes to, and a group chat is said as one', /Goes to your TRYBE chat &ldquo;\{chat\.name\}&rdquo;\{isGroupName\(chat\.name\) \? `, a group chat/.test(T))
  // The Inbox (Seb, 2026-12-28: "yes do it there too").
  const I = readFileSync('components/labs/TrybeInbox.tsx', 'utf8')
  const g = (name: string, raw: unknown = {}) => ({ id: name, name, at: 1, raw })
  check('Inbox: Suggest a reply and Ask about ads in a brand\u2019s group chat, never in a room of creators', brandGroupChat(g('Jack Abrahams (group)', { memberCount: 4 }), []) && !brandGroupChat(g('Jack Abrahams (group)', { memberCount: 40 }), ['a']) && brandGroupChat(g('NOBL'), []) && brandGroupChat(g('Kings Loot (group)'), ['ann', 'joe', 'michelle']) && !brandGroupChat(g('Uvola Creators (group)'), ['ann']) && !brandGroupChat(g('Big Room (group)'), ['a', 'b', 'c', 'd', 'e', 'f']) && !brandGroupChat(g('Quiet (group)'), []))
  check('Inbox: every button that was off in any group chat now follows the same rule, and a room says why', !/!\/\\\(group\\\)\/i\.test\(openConvo/.test(I) && (I.match(/brandOpen && /g) || []).length >= 5 && /this reads as a room of creators, so a reply would go to everyone in it/.test(I))
  check('Upload passes every chat read, and My brands uses the same rule', /convos=\{inbox\?\.convos\}/.test(readFileSync('components/labs/TrybeUpload.tsx', 'utf8')) && /return brandChat\(brand, convos\)/.test(readFileSync('components/labs/TrybeMyBrands.tsx', 'utf8')))
}

if (fails.length) { console.error('FAIL trybe upload note:\n  ' + fails.join('\n  ')); process.exit(1) }
console.log('✅ trybe-upload-note: after an upload, one tap tells the brand in its chat in the creator\'s own voice, never on its own')
