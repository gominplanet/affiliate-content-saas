// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// GUIDED TOURS, ONE THING LIT UP AT A TIME (Seb, 2026-12-04: "i like these
// types of tours where things get highlighted and explained step by step ...
// to help new users"). lib/spotlight-tour, the tour of TRYBE's home, and
// where it opens.

import { readFileSync } from 'node:fs'
import { resolveSteps, placeCard, isNewAccount, tourSeenKey, TRYBE_HOME_TOUR, TOUR_NEW_DAYS } from '../lib/spotlight-tour'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 400)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[–—]| - /

// ── which steps a page can show ──
const newMenu = new Set(['your-week', 'home-tiles', 'do-next', 'nav-home', 'nav-find', 'nav-messages', 'nav-videos', 'nav-earnings', 'tour-again'])
const a = resolveSteps(TRYBE_HOME_TOUR.steps, (n) => newMenu.has(n))
check('the new menu: the welcome and every step, each lit once', a.length === 10 && a[0].at === null && a.map((s) => s.at).filter(Boolean).length === 9, a.map((s) => s.at))
const oldMenu = new Set(['home-tiles', 'do-next', 'nav-home', 'nav-get', 'nav-make', 'nav-track', 'tour-again'])
const b = resolveSteps(TRYBE_HOME_TOUR.steps, (n) => oldMenu.has(n))
check('the older menu: Find brands and Messages share one button, so it is lit once; no week line, no step for it', b.map((s) => s.at).join(',') === ',home-tiles,do-next,nav-home,nav-get,nav-make,nav-track,tour-again', b.map((s) => s.at))
check('nothing on the page: only the welcome, never a ring around nothing', resolveSteps(TRYBE_HOME_TOUR.steps, () => false).length === 1)

// ── where the card goes ──
const view = { width: 1280, height: 800 }, card = { width: 360, height: 220 }
const below = placeCard({ top: 100, left: 200, width: 400, height: 120 }, card, view)
check('below the lit part when there is room, its arrow under the middle', below.side === 'below' && below.top === 234 && below.left === 220 && below.arrowX === 180, below)
const above = placeCard({ top: 600, left: 200, width: 400, height: 150 }, card, view)
check('above when below does not fit', above.side === 'above' && above.top === 600 - 14 - 220, above)
const tall = placeCard({ top: 40, left: 0, width: 1280, height: 720 }, card, view)
check('over the bottom of the screen when neither fits', tall.side === 'over' && tall.top === 800 - 220 - 12, tall)
const edge = placeCard({ top: 100, left: 1200, width: 60, height: 40 }, card, view)
check('never off the side, the arrow still pointing at the lit part', edge.left === 1280 - 360 - 12 && edge.arrowX === 322, edge)
const phone = placeCard({ top: 100, left: 10, width: 80, height: 40 }, { width: 351, height: 240 }, { width: 375, height: 700 })
check('on a phone the card stays inside the screen', phone.left >= 12 && phone.left + 351 <= 375, phone)

// ── who sees it by itself ──
const now = Date.parse('2026-12-04T18:00:00Z')
check('an account made in the last 14 days is new', TOUR_NEW_DAYS === 14 && isNewAccount('2026-12-01T00:00:00Z', now) && !isNewAccount('2026-11-01T00:00:00Z', now))
check('an account whose date is not known is not new (no tour by surprise)', !isNewAccount(null, now) && !isNewAccount('nonsense', now))
check('remembered by tour', tourSeenKey('trybe-home-v1') === 'mvp_tour_seen_trybe-home-v1')

// ── the words ──
check('every step has a title and words, none with a dash or a year', TRYBE_HOME_TOUR.steps.every((s) => s.title && s.body && !DASH.test(s.title + s.body) && !/20\d\d/.test(s.title + s.body)))

// ── the card ──
const T = read('components/tour/SpotlightTour.tsx')
check('a dialog that takes the keyboard: Escape closes, arrows move, focus kept inside', /role="dialog" aria-modal="true"/.test(T) && /e\.key === 'Escape'/.test(T) && /e\.key === 'ArrowRight'/.test(T) && /e\.key === 'ArrowLeft'/.test(T) && /e\.key === 'Tab' && cardRef\.current/.test(T))
check('"2 of 9", Skip tour, Back, Next, and Done on the last', /\{i \+ 1\} of \{steps\.length\}/.test(T) && />Skip tour</.test(T) && />Back</.test(T) && /'Done' : 'Next'/.test(T))
check('still for people who ask for less motion', /prefers-reduced-motion: reduce/.test(T) && /const move = still \? undefined/.test(T))
check('seen or skipped is remembered, and a browser that will not keep it never breaks', /function markSeen[\s\S]*?try \{ window\.localStorage\.setItem/.test(T) && /try \{ return !!window\.localStorage\.getItem/.test(T))

// ── where it is ──
const H = read('components/labs/TrybeHome.tsx'), N = read('components/labs/TrybeNav.tsx'), O = read('components/labs/TrybeOutreach.tsx')
check('Home marks the week line, the tiles, Do this next and Take the tour', ['your-week', 'home-tiles', 'do-next', 'tour-again'].every((n) => H.includes(`data-tour="${n}"`)) && /Take the tour<\/button>/.test(H))
check('each job in the menu is marked by its id', N.includes('data-tour={`nav-${g.id}`}'))
check('it opens by itself once, on Home, for an account made in the last 14 days', /if \(tourSeen\(TRYBE_HOME_TOUR\.id\)\)/.test(O) && /isNewAccount\(data\.user\?\.created_at\)/.test(O) && /if \(!v2 \|\| preview \|\| tab !== 'home' \|\| tourAsked\.current\) return/.test(O) && /<SpotlightTour tour=\{TRYBE_HOME_TOUR\} open=\{tourOpen && tab === 'home'\}/.test(O))
check('and Take the tour starts it again', /onTour=\{preview \? undefined : \(\) => setTourOpen\(true\)\}/.test(O))

if (failures.length) { console.error(`spotlight tour: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('spotlight tour: one part lit at a time with its card beside it, steps the page lacks left out, by itself once for new members on TRYBE Home, and Take the tour again')
