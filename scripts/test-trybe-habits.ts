// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE HABITS THAT PAY ON TRYBE, ON THE SALES PAGE (Seb, 2026-12-07: "make
// those lines into sales page add on"). Each card names the plan that has the
// feature, and that plan must really have it today: sales copy claims only
// what MVP does.
//
// Run: npx tsx scripts/test-trybe-habits.ts
import { readFileSync } from 'node:fs'
import { FREE_TABS, FREE_ACTIONS } from '../lib/trybe-free'
import { videoBuilderOpen, videoBuilderHad } from '../lib/trybe-plan'
import { previewOpenToPro } from '../lib/labs-preview'
import { VIDEO_EDITING_OFF } from '../lib/video-editing'

const read = (p: string) => readFileSync(p, 'utf8')
const fails: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) fails.push(`${name}${detail !== undefined ? ` ${JSON.stringify(detail)}` : ''}`) }

const PAGE = read('app/trybe-free/page.tsx')
const HOME = read('app/page.tsx')
const COMP = read('components/trybe/TrybeHabits.tsx')
const block = COMP.slice(COMP.indexOf('const HABITS'), COMP.indexOf('export interface HabitsPalette'))
const cards = Array.from(block.matchAll(/plan: '(free|plus|pro)', t: '([^']+)'/g)).map((m) => ({ plan: m[1], t: m[2] }))
const planOf = (t: string) => cards.find((c) => c.t === t)?.plan

check('one component holds the section', /<section id="habits"/.test(COMP))
check('the TRYBE page shows it between the Video Builder and the plans', /<TrybeHabits showPlus=\{showPlan\}/.test(PAGE) && PAGE.indexOf('<TrybeHabits') > PAGE.indexOf('id="video-builder"') && PAGE.indexOf('<TrybeHabits') < PAGE.indexOf('id="plans"'))
// Seb, 2026-12-07: "Add the same section to the main sales page".
check('the main sales page shows the same component under the TRYBE band, in the site\u2019s theme colours', /\{TRYBE_FREE_LIVE && \(\s*<TrybeHabits showPlus=\{TRYBE_PLAN_LIVE\}/.test(HOME) && HOME.indexOf('<TrybeHabits') > HOME.indexOf('<TrybeFreeBand />') && /text: 'var\(--text\)'/.test(HOME))
check('neither page keeps its own copy of the cards', !/const HABITS/.test(PAGE) && !/const HABITS/.test(HOME))
check('eight habits, each with a plan', cards.length === 8, cards)

// Free cards: the tab or action is open on TRYBE MVP Free.
check('Top 100 is free', planOf('Start from what already wins') === 'free' && FREE_TABS.includes('top100') && FREE_ACTIONS.has('top_scripts') && FREE_ACTIONS.has('top100_templates_read'))
check('Find brands with its verdicts is free', planOf('Pick brands that pay') === 'free' && FREE_TABS.includes('find') && FREE_ACTIONS.has('browse') && /verdictOf/.test(read('components/labs/TrybeFinderControls.tsx')))
check('requests in your own words, sent by SCOUT, and the inbox are free', planOf('Ask, then follow up') === 'free' && ['queue', 'sent', 'inbox'].every((t) => FREE_TABS.includes(t)))
check('My brands is free', planOf('Know your core brands') === 'free' && FREE_TABS.includes('brands') && FREE_ACTIONS.has('my_stats'))
check('Deadlines is free', planOf('Keep up with samples') === 'free' && FREE_TABS.includes('deadlines'))
// Plus cards: the Video Builder opens on TRYBE MVP Plus, not on Free.
check('the Video Builder cards say Plus, and Plus has it while Free does not', planOf('Post every day, never from scratch') === 'plus' && planOf('Follow each brand’s rules') === 'plus' && videoBuilderHad('free', 'month') && !videoBuilderHad('free', null) && videoBuilderOpen('free', 'month') !== VIDEO_EDITING_OFF)
check('Plus cards hide when Plus is not on sale', /HABITS\.filter\(h => showPlus \|\| h\.plan !== 'plus'\)/.test(COMP))
// Pro card: Drop is open to Pro.
check('Drop is said as Pro, and is open to Pro', planOf('Post one video in more places') === 'pro' && previewOpenToPro('drop'))
check('Drop names only places it posts to', ['tiktok', 'instagram', 'shorts', 'facebook', 'pinterest', 'amazon'].every((p) => new RegExp(`\\b${p}: \\{ label`).test(read('lib/drop-plan.ts'))) && /trybe: \{ label: 'TRYBE brand'/.test(read('lib/drop-plan.ts')))
// What is still admin-only is never sold here.
check('nothing admin-only is promised (the sound-off director, the look kit)', !/sound off|sound-off|muted|look kit/i.test(block))

// Words.
const words = block.replace(/\$\{[^}]*\}/g, 'X')
check('no dashes', !/[–—]| - /.test(words))
check('no year in the copy', !/\b20\d\d\b/.test(words.replace(/Seb, 2026-12-07/, '')))
check('no creator named', ![PAGE, HOME, COMP].some((t) => /\b(Timo|Ashley)\b|Built4More|Built For More/i.test(t)))
check('the caps are read from the plan files, never typed', /\$\{FREE_DAILY_SENDS\} a day free or \$\{PAID_DAILY_SENDS\}/.test(block) && /up to \$\{PAID_VIDEOS_MONTHLY\} a month/.test(block))

if (fails.length) { console.error('trybe-habits failed:\n - ' + fails.join('\n - ')); process.exit(1) }
console.log('✅ trybe-habits: the sales page shows the habits that pay on TRYBE, each on the plan that really has it, with no creator named and nothing admin-only promised')
