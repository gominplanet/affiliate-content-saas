// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE'S PAGE HAS ITS OWN MENU (Seb, 2026-12-09: "if I click on features, it
// actually brings me to the feature of MVP Affiliate. We should have
// tribe-free have a different sort of top menu"). Every link in the menu
// stays on the TRYBE page, the logo is TRYBE MVP's, and MVP Affiliate's own
// pages are at the foot, named as MVP Affiliate's.

import { readFileSync } from 'node:fs'

const fails: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const P = readFileSync('app/trybe-free/page.tsx', 'utf8')
const nav = P.slice(P.indexOf('function Nav('), P.indexOf('const CHIPS'))
const menu = P.slice(P.indexOf('const TRYBE_MENU'), P.indexOf('function Nav('))

const hrefs = [...menu.matchAll(/href: '([^']+)'/g)].map((m) => m[1])
check('the menu is What’s free, Video Builder (where the plan shows), Pricing and Questions', JSON.stringify(hrefs) === JSON.stringify(['#whats-free', '#video-builder', '#plans', '#questions']), hrefs)
check('every menu link jumps to a part of this page', hrefs.every((h) => h.startsWith('#')))
check('each one lands on a section that is there', hrefs.every((h) => new RegExp(`id="${h.slice(1)}"`).test(P)))
check('Video Builder is in the menu only where its section shows', /\.\.\.\(showPlan \? \[\{ label: VIDEO_EDITING_OFF \? 'Scripts' : 'Video Builder', href: '#video-builder' \}\] : \[\]\)/.test(menu) && /\{showPlan && \(\s*<section id="video-builder"/.test(P))
check('no menu link leaves for MVP Affiliate’s pages', !/\/features|\/pricing|\/affiliates/.test(nav) && !/'\/features'|'\/pricing'|'\/affiliates'/.test(menu))
check('the logo is TRYBE MVP’s and keeps you on the TRYBE page', /<a href="\/trybe-free" className="flex items-center shrink-0" aria-label="TRYBE MVP, top of the page">/.test(nav) && (nav.match(/<TrybeMvpLogo height=\{\d+\} plus=\{false\} ink=\{C\.text\} \/>/g) || []).length === 2 && !/MVP Affiliate<\/span>/.test(nav))
check('the plain mark, since the gold plus is for Plus members', !/<TrybeMvpLogo (?![^>]*plus=\{false\})[^>]*\/>/.test(nav))
check('Sign in and Start free stay, and the button fits a phone', /href="\/login"/.test(nav) && /href=\{TRYBE_FREE_SIGNUP\}/.test(nav) && />Start free<span className="hidden sm:inline"> on MVP<\/span><\/a>/.test(nav))
check('the page hands the menu whether the plan shows', /<Nav showPlan=\{showPlan\} \/>/.test(P))
check('MVP Affiliate’s pages are at the foot, named as its own', />MVP Affiliate home</.test(P) && />MVP Affiliate features</.test(P) && />All MVP plans</.test(P) && !/>Back to home</.test(P))
check('no dashes in the menu or the foot', !/[–—]| - /.test([...menu.matchAll(/label: '([^']+)'/g)].map((m) => m[1]).join(' ')))

if (fails.length) { console.error('trybe-page-menu failed:\n - ' + fails.join('\n - ')); process.exit(1) }
console.log('✅ trybe-page-menu: TRYBE’s page has its own menu, every link on the page, TRYBE MVP’s logo, and MVP Affiliate’s pages at the foot')
