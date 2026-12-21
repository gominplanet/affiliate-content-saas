// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// SAVE BRAND INFO TO MEMORY (Seb, 2026-12-02: "Then let's just have a button
// that sends to memory all the brand's information. Just have it sent to
// memory for later use."), and the phone using it ("someone can go onto the
// phone and have all that information ported").

import { readFileSync } from 'node:fs'
import { brandsToRemember, memoryLine, memorySummary, readLastSaved, MEMORY_MAX, type MemoryResult } from '../lib/brand-memory'
import { rulesStale } from '../lib/brand-direction'
import { safeText, safeJson } from '../lib/studio-rules'
import type { PhoneBrand } from '../lib/phone-studio'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

const NOW = Date.UTC(2026, 11, 2, 18)
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString()
const brand = (id: string, sample: boolean, lastDays: number): PhoneBrand => ({ id, name: `Brand ${id}`, products: [{ name: 'P', due: null, estimated: false, sample }], rules: false, last: ago(lastDays) })

// ── WHICH BRANDS ──
const list = [brand('aaaa1', true, 200), brand('bbbb2', false, 5), brand('cccc3', false, 90), brand('dddd4', false, 59)]
const r = brandsToRemember(list, NOW)
check('every brand with a sample to film, and the ones worked on in the last 60 days, in the phone’s order', r.pick.map((b) => b.id).join() === 'aaaa1,bbbb2,dddd4' && r.left === 0, r)
const lots = Array.from({ length: MEMORY_MAX + 7 }, (_, i) => brand(`b${String(i).padStart(4, '0')}`, true, 1))
const capped = brandsToRemember(lots, NOW)
check('one press reads at most 40, and says how many were left out', capped.pick.length === MEMORY_MAX && capped.left === 7)

// ── WHAT EACH LINE SAYS ──
const NOV30 = Date.UTC(2026, 10, 30, 12)
const base: MemoryResult = { id: 'x', name: 'Chef Preserve', brief: 'saved', chat: { messages: 6, latestAt: NOV30 }, saved: true }
check('saved: the brief and the messages with the latest day', memoryLine(base).tone === 'ok' && memoryLine(base).text === 'Brief saved, 6 messages from them saved (latest Nov 30).', memoryLine(base).text)
check('the brief document is named when there was one', memoryLine({ ...base, doc: true }).text.startsWith('Brief and its document saved'))
check('no brief on TRYBE and no chat is said, in amber, never as saved', (() => { const l = memoryLine({ ...base, brief: 'none', chat: 'none' }); return l.tone === 'warn' && l.text === 'No brief on their TRYBE page, no chat with them on TRYBE yet.' })())
check('a page SCOUT could not read is said with why', (() => { const l = memoryLine({ ...base, brief: 'failed', briefWhy: 'TRYBE answered 429' }); return l.tone === 'warn' && /Brief not read \(TRYBE answered 429\)/.test(l.text) })())
check('nothing read at all is red', memoryLine({ ...base, brief: 'failed', chat: 'failed' }).tone === 'bad')
check('a save MVP did not keep is red with its reason', (() => { const l = memoryLine({ ...base, saved: false, error: 'MVP answered 500' }); return l.tone === 'bad' && l.text === 'Not saved: MVP answered 500.' })())
check('links waiting for tomorrow are said', /spend is used up/.test(memoryLine({ ...base, linksWaiting: 'Links in the chat were not read: today’s AI spend is used up. Press Save again tomorrow.' }).text))
const sum = memorySummary([base, { ...base, id: 'y', name: 'Halo', brief: 'none', chat: 'none' }, { ...base, id: 'z', saved: false, error: 'x' }], 3, false)
check('the summary: how many saved, how many failed, how many left out, and who uses it', sum.tone === 'warn' && sum.text === 'Saved for 1 of 3 brands. 1 could not be saved: see below. 3 older brands were left out. Your phone and every script writer use what was saved.', sum.text)
check('no brands, and a stop before any, are said', /No brands to save yet/.test(memorySummary([], 0, false).text) && /Stopped before any brand was saved/.test(memorySummary([], 0, true).text))
check('the last save on this computer is read safely', readLastSaved(JSON.stringify({ at: ago(0), brands: 4 }))?.brands === 4 && readLastSaved('junk') === null && readLastSaved(null) === null)

// ── THE PHONE WRITES THE RULES FROM MEMORY, AND AGAIN WHEN SOMETHING NEW CAME ──
const built = '2026-12-01T10:00:00.000Z'
check('rules written before new brand info are written again; hand-edited ones are kept', rulesStale({ builtAt: built, sources: [{ readAt: '2026-12-02T10:00:00.000Z', changedAt: '2026-12-02T10:00:00.000Z', words: 40 }] })
  && !rulesStale({ builtAt: built, sources: [{ readAt: '2026-12-02T10:00:00.000Z', changedAt: '2026-11-30T10:00:00.000Z', words: 40 }] })
  && !rulesStale({ builtAt: built, editedAt: '2026-12-01T11:00:00.000Z', sources: [{ readAt: '2026-12-02T10:00:00.000Z', changedAt: '2026-12-02T10:00:00.000Z', words: 40 }] })
  && !rulesStale({ builtAt: null, sources: [] }) && !rulesStale(null))

// ── WHAT THE DATABASE CAN STORE (Seb, 2026-12-02: NOBL, MAGS Skin and No Crap In It
// said "Not saved: unsupported Unicode escape sequence") ──
const smile = '\ud83d\ude00'
check('a null character is taken out; a whole emoji is kept; half of one is taken out', safeText('Say\u0000 NOBL') === 'Say NOBL' && safeText(`Love it ${smile}`) === `Love it ${smile}` && safeText('cut here \ud83d') === 'cut here ' && safeText('\ude00 start') === ' start' && safeText(`a${smile}\ud83d`) === `a${smile}`)
check('every string inside a saved row is cleaned, the shape kept', (() => { const v = safeJson({ sources: [{ text: 'a\u0000b', lines: [{ at: 1, who: 'B\u0000', text: 'x\u0000' }] }], n: 3, ok: true, none: null }); return v.sources[0].text === 'ab' && v.sources[0].lines[0].who === 'B' && v.sources[0].lines[0].text === 'x' && v.n === 3 && v.ok === true && v.none === null && JSON.stringify(v).indexOf('\\u0000') < 0 })())

// ── WIRED ──
const API = read('app/api/labs/trybe-studio/route.ts')
check('the server keeps the brief, reads a brief document only when its link is new, keeps the chat and its new links', /if \(action === 'remember'\)/.test(API) && /if \(brief\) add\(\{ id: 'trybe_brief', kind: 'trybe_brief'/.test(API) && /if \(briefUrl && !\(keptDoc && sameDoc\(keptDoc\.url, briefUrl\) && keptDoc\.text\)\)/.test(API) && /a\.split\('\?'\)\[0\] === b\.split\('\?'\)\[0\]/.test(API) && /const spend = await spendGate\(g\.userId, g\.tier, \{ own: true \}\)\n      const r = spend \?/.test(API) && /const r = chat \? await keepChat\(true, chat\.messages\) : \{ nothing: true, spend: null \}\n    const res = await save\(\{\}\)/.test(API))
check('everything kept for a brand is cleaned before it is saved', /const s = safeJson\(raw\)/.test(API) && /\.upsert\(safeJson\(\{ user_id: g\.userId, brand_id: brandId/.test(API))
check('the remember step writes no rules (no AI writing per brand)', (() => { const a = API.indexOf("if (action === 'remember')"); const seg = API.slice(a, API.indexOf('\n  }\n', a)); return !/SHEET_SYSTEM|messages\.create/.test(seg) })())
const CARD = read('components/labs/TrybeBrandMemory.tsx')
check('the button: brands, then the chats listed once, then each brand’s page and messages through SCOUT, then kept', /Save brand info to memory/.test(CARD) && /action: 'phone_brands'/.test(CARD) && /await listChats\(5\)/.test(CARD) && /\/backend\/api\/creator\/v2\/brands\/\$\{encodeURIComponent\(brand\.id\)\}\/details/.test(CARD) && /readChatMessages\(chat, chats\.me, brand\.name\)/.test(CARD) && /action: 'remember', brandId: brand\.id/.test(CARD))
check('each brand’s line and the summary are shown; it can be stopped; without SCOUT it says why', /memoryLine\(r\)/.test(CARD) && /memorySummary\(results, left, stopped\)/.test(CARD) && /stop\.current = true/.test(CARD) && /This needs SCOUT on this computer/.test(CARD))
check('it sits on TRYBE’s Today page, for Pro and Plus (Free met a refusal)', /\{tab === 'home' && v2 && !preview && \(!free \|\| paid\) && <TrybeBrandMemory canRead=\{canMyBrands\} \/>\}/.test(read('components/labs/TrybeOutreach.tsx')))
const PHONE = read('components/labs/TrybePhone.tsx')
check('the phone writes the rules from memory itself, no pasting; and again when newer info came', /if \(\(!rules && inMemory\) \|\| \(rules && stale\)\)/.test(PHONE) && /action: 'build', brandId: set\.brandId/.test(PHONE) && /\{!rules && !inMemory && \(/.test(PHONE) && /setStale\(r\.ok && !!j\.sheet && rulesStale\(j\)\)/.test(PHONE))
check('with nothing in memory the phone says which button to press', /press Save brand info to memory on TRYBE\\u2019s Today page\. Or paste the brief here/.test(PHONE))

for (const f of ['lib/brand-memory.ts', 'components/labs/TrybeBrandMemory.tsx']) {
  const code = read(f).split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n')
  check(`${f}: no long dashes in what members read`, !/[–—]/.test(code))
}

if (failures.length) { console.error(`brand memory: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('brand memory: one press on the computer keeps every brand’s brief and chat, each line saying what was saved or why not, and the phone writes from it')
