// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// GUIDED TOURS, ONE THING LIT UP AT A TIME (Seb, 2026-12-04: "i like these
// types of tours where things get highlighted and explained step by step ...
// to help new users"). lib/spotlight-tour, the tour of TRYBE's home, and
// where it opens.

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { resolveSteps, placeCard, isNewAccount, tourSeenKey, tourSelector, TRYBE_HOME_TOUR, TOUR_NEW_DAYS } from '../lib/spotlight-tour'
import { TOURS } from '../lib/tours'
import { placeOfPath } from '../lib/tours/place'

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

// ── where it is: one host for every page ──
const H = read('components/labs/TrybeHome.tsx'), N = read('components/labs/TrybeNav.tsx'), O = read('components/labs/TrybeOutreach.tsx')
const HOST = read('components/tour/TourHost.tsx'), HERO = read('components/layout/PageHero.tsx'), SHELL = read('components/layout/DashboardShellV2.tsx')
check('Home marks the week line, the tiles and Do this next', ['your-week', 'home-tiles', 'do-next'].every((n) => H.includes(`data-tour="${n}"`)))
check('each job in the menu is marked by its id', N.includes('data-tour={`nav-${g.id}`}'))
check('the shell hosts the tours, never on a locked preview', /<TourHost off=\{!!amazonLocked \|\| !!proLocked\}>/.test(SHELL))
check('a page is its address; TRYBE names each tab, never on its preview', /placeOfPath\(pathname\)/.test(HOST) && /useTourPlace\(v2 && !preview \? `trybe:\$\{tab\}` : null\)/.test(O))
check('by itself once per tour, for an account made in the last 14 days, unless tours were turned off', /tourSeen\(tour\.id\) \|\| toursOff\(\)/.test(HOST) && /isNewAccount\(data\.user\?\.created_at\)/.test(HOST) && /setAuto\(true\); setOpen\(true\)/.test(HOST))
check('Take the tour in every page header that has a tour, and in TRYBE’s own header', /const guide = hasTour \? <div className="flex items-center gap-2"><TourButton \/>\{ownGuide\}<\/div> : ownGuide/.test(HERO) && /<TourButton \/>/.test(O) && /data-tour="tour-again"/.test(HOST))
check('a tour that opened by itself offers to stop that', /\{auto && <button[^>]*onClick=\{\(\) => \{ turnToursOff\(\); close\('skip'\) \}\}/.test(T) && /Stop opening tours by themselves/.test(T))
check('a target is a data-tour name or a CSS selector, and a bad selector finds nothing', tourSelector('do-next') === '[data-tour="do-next"]' && tourSelector('section[aria-label="Needs attention"]') === 'section[aria-label="Needs attention"]' && /try \{ return document\.querySelector<HTMLElement>\(tourSelector\(name\)\) \} catch \{ return null \}/.test(T))
check('a page’s place is its address, without a trailing slash or query', placeOfPath('/clip-factory/') === 'page:/clip-factory' && placeOfPath('/amazon/research?x=1') === 'page:/amazon/research' && placeOfPath('') === 'page:/')

// ── every tour, checked ──
// The markers in the code: data-tour="name" anywhere in the app, plus the menu's nav-<job>.
function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) { if (f !== 'node_modules' && !f.startsWith('.')) walk(p, out) } else if (/\.tsx?$/.test(f)) out.push(p)
  }
  return out
}
const CODE = [...walk('components'), ...walk('app')].map((p) => read(p)).join('\n')
const MARKS = new Set([...CODE.matchAll(/data-tour="([a-z0-9-]+)"/g)].map((m) => m[1]))
// A marker set only on some rows (data-tour={current ? 'lo-step-now' : undefined}).
for (const m of CODE.matchAll(/data-tour=\{([^}]*)\}/g)) for (const q of m[1].matchAll(/'([a-z0-9-]+)'/g)) MARKS.add(q[1])
for (const m of N.matchAll(/\{ id: '([a-z]+)', label:/g)) MARKS.add(`nav-${m[1]}`)
// A marker named from the page's data (data-tour={`ed-${title...}`}): its prefix,
// and the rest of the name must be in the code too (a section title, a link).
const PREFIXES = [...CODE.matchAll(/data-tour=\{`([a-z0-9-]+)\$\{/g)].map((m) => m[1])
const LOWER = CODE.toLowerCase()
const built = (t: string) => PREFIXES.some((p) => t.startsWith(p) && t.length > p.length && (LOWER.includes(t.slice(p.length)) || LOWER.includes(t.slice(p.length).replace(/-/g, ' '))))
const ids = new Set<string>()
const PLAN_WRONG = /\b(Amazon|Creator|Studio) plan\b/i
for (const [key, tour] of Object.entries(TOURS)) {
  check(`${key}: named as a page or a TRYBE tab`, /^(page:\/[a-z0-9/-]*|trybe:[a-z0-9]+)$/.test(key), key)
  check(`${key}: its own id`, /^[a-z0-9-]+-v\d+$/.test(tour.id) && !ids.has(tour.id), tour.id)
  ids.add(tour.id)
  check(`${key}: 2 to 10 steps`, tour.steps.length >= 2 && tour.steps.length <= 10, tour.steps.length)
  for (const st of tour.steps) {
    const words = `${st.title} ${st.body}`
    check(`${key}: "${st.title}" short and plain`, st.title.length > 0 && st.title.length <= 60 && st.body.length > 0 && st.body.length <= 300, words)
    check(`${key}: "${st.title}" has no dash, year or wrong plan`, !DASH.test(words) && !/\b20\d\d\b/.test(words) && !PLAN_WRONG.test(words), words)
    for (const t of st.target ?? []) {
      if (/^[a-z0-9-]+$/.test(t)) check(`${key}: points at data-tour="${t}", which is in the code`, MARKS.has(t) || built(t), t)
      else {
        const aria = /aria-label="([^"]+)"/.exec(t)?.[1]
        if (aria) check(`${key}: points at aria-label="${aria}", which is in the code`, CODE.includes(`aria-label="${aria}"`) || CODE.includes(`aria-label={'${aria}'}`), t)
      }
    }
  }
}
check('Home’s tour is TRYBE’s home place', TOURS['trybe:home'] === TRYBE_HOME_TOUR)

if (failures.length) { console.error(`spotlight tour: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log(`spotlight tour: one part lit at a time with its card beside it, steps a page lacks left out, ${Object.keys(TOURS).length} tours each checked (words, and every marker they point at is in the code), by itself once for new members, and Take the tour on every page that has one`)
