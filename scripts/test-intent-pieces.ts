// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EDITING WITH INTENT, STEP 2 (Seb, 2026-12-03: "Continue with step 2 ...
// Do it properly"). The look kit's new pieces for the director's devices
// (look-kit-prompt.txt 4.2.8, 4.2.10, 4.2.13, 4.2.16, 4.3.5, 4.3.6): the strike
// that waits for its turning word, the counter, the question card with no
// avatar, the stamp, the lower third and the chapter strip. Drawn here as the
// HTML the video server's Chromium paints (ingest-service/test-kit-render-live.js
// paints them for real), and kept through the video server's plan cleaner.

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { TITLE_STYLES as PICKER_STYLES } from '../lib/look-kit'

const require = createRequire(import.meta.url)
const KIT = require('../ingest-service/kit/kit.js')
const KR = require('../ingest-service/kit-render.js')

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 400)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const NEW = ['strike', 'counter', 'bubble', 'ink', 'lower', 'chapter']

check('the six new pieces are in the kit the video server draws with', NEW.every((s) => KIT.TITLE_STYLES.includes(s)))
check('the same file in the browser preview', read('public/look-kit/kit.js') === read('ingest-service/kit/kit.js'))
check('they are the director’s, not hero title choices in the member’s look picker', NEW.every((s) => !(PICKER_STYLES as readonly string[]).includes(s)) && PICKER_STYLES.length === 7)

const at = (title: Record<string, unknown>, t: number) => KIT.frame({ titles: [{ from: 1, to: 6, ...title }] }, t) as string

// ── STRIKE (4.2.8): the old word, crossed only when the fix is said ──
const strike = { style: 'strike', text: 'BOOKS', sub: 'HE NEEDS THIS', turn: 2.137 }
const lineAt = (t: number) => { const m = /clip-path:inset\(-20% ([\d.]+)% -20% -2%\)/.exec(at(strike, t)); return m ? Number(m[1]) : null }
check('the strike: before the turning word the line is not drawn at all', lineAt(1.5) === 100 && lineAt(3.1) === 100, [lineAt(1.5), lineAt(3.1)])
check('the strike: on the turning word (3.137 s) the line draws across in a fifth of a second', (lineAt(3.25) ?? 100) < 100 && (lineAt(3.25) ?? 0) > 0 && lineAt(3.5) === 0, [lineAt(3.25), lineAt(3.5)])
check('the strike: the fix appears under it only after the turn, in Permanent Marker', !/scale\(0\.[1-9]/.test(at(strike, 4.5).split('Permanent Marker')[1] || '') && /Permanent Marker/.test(at(strike, 4.5)) && /HE NEEDS THIS/.test(at(strike, 4.5)) && /scale\(0\)/.test(at(strike, 2)))
check('the strike without a turn crosses at its seventh frame (the kit’s 4.2.8 default)', (() => { const h = KIT.frame({ titles: [{ style: 'strike', text: 'OLD', from: 0, to: 3 }] }, 0.5) as string; return /inset\(-20% 0% -20% -2%\)/.test(h) })())

// ── COUNTER (4.2.16): digits roll and land ──
const counter = { style: 'counter', text: '120', sub: 'DAYS TO TRY' }
const rolling = at(counter, 1.2), landed = at(counter, 3)
check('the counter: digits roll in columns, then land as plain digits drawn once', /translateY\(-/.test(rolling) && !/translateY\(-/.test(landed) && />1<\/span>.*>2<\/span>.*>0<\/span>/.test(landed) && /DAYS TO TRY/.test(landed), landed.slice(0, 300))
check('the counter: tabular digits so the number does not jitter as it rolls', /tabular-nums/.test(landed))

// ── BUBBLE (4.2.10, intent spec 4.5): a question card that never passes for a viewer's comment ──
const bubble = at({ style: 'bubble', text: 'Does it fit an iPad?' }, 2)
check('the question card: the question and its label, no avatar, no username, no like count', /Does it fit an iPad\?/.test(bubble) && /The question/.test(bubble) && !/<img|@\w|likes?\b|♥|❤/i.test(bubble))
check('the question card takes the label the director gives', /Somebody asked me/.test(at({ style: 'bubble', text: 'Why?', label: 'Somebody asked me' }, 2)))

// ── INK (4.2.13), LOWER (4.3.5), CHAPTER (4.3.6) ──
const ink = at({ style: 'ink', text: 'Approved', sub: 'Tested 30 days' }, 3)
check('the stamp: capitals, rough edged, its date line under it, tilted', /APPROVED/.test(ink) && /TESTED 30 DAYS/.test(ink) && /feTurbulence/.test(ink) && /rotate\(-12deg\)/.test(ink))
const lower = at({ style: 'lower', text: 'Seb', sub: 'Tried it for a month', x: 0.07, y: 0.6 }, 3)
check('the lower third: name and its line, anchored at its top left corner, wiping in', /SEB|Seb/.test(lower) && /Tried it for a month/.test(lower) && /left:75\.6px;top:1152px/.test(lower) && /clip-path:inset\(0 0% 0 0\)/.test(lower))
const chapter = at({ style: 'chapter', text: 'Part two', sub: 'The fit' }, 3)
check('the chapter strip: full width, its name and sub on one strip', /width:1188px/.test(chapter) && /Part two/.test(chapter) && /The fit/.test(chapter))

// ── EACH ONE ENDS ──
check('every new piece is gone at its end', NEW.every((s) => at({ style: s, text: '12', sub: 'x' }, 6) === ''))
check('every new piece draws something while on', NEW.every((s) => at({ style: s, text: '12', sub: 'x' }, 2).length > 50))

// ── THE VIDEO SERVER KEEPS WHAT THEY NEED ──
const clean = KR.cleanKitPlan({ titles: [
  { style: 'strike', text: 'BOOKS', sub: 'HE NEEDS THIS', turn: 3.137, from: 0.1, to: 6 },
  { style: 'counter', text: '120', sub: 'DAYS TO TRY', from: 7, to: 9 },
  { style: 'bubble', text: 'Does it fit?', label: 'Somebody asked me', from: 10, to: 12 },
  { style: 'wobble', text: 'NOPE', from: 12, to: 13 },
  { style: 'strike', text: 'X', sub: 'Y'.repeat(80), turn: 99, from: 13, to: 14 },
] }, 30)
const ts = clean?.titles || []
check('the cleaner keeps the strike’s fix and turn, the counter’s unit and the card’s label; an unknown style is dropped', ts.length === 4 && ts[0].sub === 'HE NEEDS THIS' && ts[0].turn === 3.137 && ts[1].sub === 'DAYS TO TRY' && ts[2].label === 'Somebody asked me' && !ts.some((t: { style: string }) => t.style === 'wobble'), ts)
check('the cleaner keeps a sub short and a turn inside the title', ts[3] && ts[3].sub.length <= 48 && ts[3].turn <= 30, ts[3])

if (failures.length) { console.error(`intent pieces: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('intent pieces: the strike waits for its turning word, the counter rolls and lands, the question card has no avatar, the stamp, lower third and chapter strip draw and end, and the video server keeps their sub and turn')
