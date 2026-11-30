// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TOUR on the TRYBE sales page (Seb, 2026-11-30: "an AI built video to
// show the features"; "Animated, with voiceover"; "Can we use my voice from
// 11 Labs?"; "a part 2 ... where we talk about the paid version"). Made from
// scripts/trybe-tour (the animations, their renderer and Seb's ElevenLabs
// voice), wide for the page and upright for phones and ads.
//
// Part 1 shows only what TRYBE Free has and is public. Part 2 is TRYBE MVP:
// it shows only where the plan card shows (on sale, or the team's preview),
// says only what the plan really gives, read from lib/trybe-plan. Both say
// their brands and numbers are made up, and neither loads until played.

import { readFileSync, statSync, existsSync } from 'node:fs'
import { TRYBE_PLAN_PRICE, PAID_VIDEOS_MONTHLY, PAID_SCRIPTS_MONTHLY, PAID_REPLIES_MONTHLY, PAID_DAILY_SENDS } from '../lib/trybe-plan'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[\u2013\u2014]| - /

const FILES = ['', '-part2'].flatMap((p) => ['wide.mp4', 'tall.mp4', 'wide.jpg', 'tall.jpg'].map((f) => `public/videos/trybe-free-tour${p}-${f}`))
for (const f of FILES) check(`${f} is there`, existsSync(f))
for (const f of FILES.filter((x) => x.endsWith('.mp4') && existsSync(x))) check(`${f} stays small enough to serve (under 15 MB)`, statSync(f).size < 15 * 1024 * 1024, statSync(f).size)

// ── the page ────────────────────────────────────────────────────────────────
const P = read('app/trybe-free/page.tsx')
const at = P.indexOf('THE ONE MINUTE TOUR')
const whole = P.slice(at, P.indexOf('</section>', at))
const part1 = whole.slice(0, whole.indexOf('PART 2, THE PAID PLAN'))
const part2 = whole.slice(whole.indexOf('{showPlan && ('))
check('on the page under the Top 100 strip, before what is free', P.indexOf('<TopStrip') < at && at < P.indexOf('What you get, free'))
check('part 1: wide on larger screens, upright on phones, each with its poster', /className="hidden sm:block[^"]*"[^>]*poster=\{`\$\{TOUR\}-wide\.jpg`\}/.test(part1) && /className="sm:hidden[^"]*"[^>]*poster=\{`\$\{TOUR\}-tall\.jpg`\}/.test(part1) && /src=\{`\$\{TOUR\}-wide\.mp4`\}/.test(part1) && /src=\{`\$\{TOUR\}-tall\.mp4`\}/.test(part1) && /const TOUR = '\/videos\/trybe-free-tour'/.test(P))
check('part 1 says nothing of a plan or price not on sale', !/\$\d|TRYBE MVP|TRYBE_PLAN|Video Builder/.test(part1))
check('part 2 only where the plan card shows: on sale, or the preview', /const showPlan = TRYBE_PLAN_LIVE \|\| sp\.preview === 'mvp'/.test(P) && part2.startsWith('{showPlan && (') && /src=\{`\$\{TOUR\}-part2-wide\.mp4`\}/.test(part2) && /src=\{`\$\{TOUR\}-part2-tall\.mp4`\}/.test(part2) && /poster=\{`\$\{TOUR\}-part2-wide\.jpg`\}/.test(part2) && /poster=\{`\$\{TOUR\}-part2-tall\.jpg`\}/.test(part2))
check('nothing loads until played, all play inline with controls', (whole.match(/preload="none"/g) || []).length === 4 && (whole.match(/controls playsInline/g) || []).length === 4 && !/autoPlay/.test(whole))

const MW = read('middleware.ts')
const list = MW.slice(MW.indexOf('const publicPaths = ['), MW.indexOf('\n]', MW.indexOf('const publicPaths = [')))
check('a logged-out visitor can play them (an .mp4 is not in the static list)', /^\s*'\/videos',$/m.test(list) && !/mp4/.test(MW.slice(MW.indexOf('matcher:'))))

// ── part 1: TRYBE Free ──────────────────────────────────────────────────────
const H = read('scripts/trybe-tour/video.html')
const subs = H.slice(H.indexOf('const SUBS = ['), H.indexOf(']\n\n', H.indexOf('const SUBS = [')))
check('part 1 says its brands and numbers are made up, on every frame', /<div class="note">Example brands and numbers, for illustration<\/div>/.test(H))
check('part 1 says only what TRYBE Free has: no plan, no price, no Video Builder', !/\$\d|TRYBE MVP|Video Builder|Pro\b/.test(subs) && /TRYBE Free\./.test(subs) && /Start at trybemvp\.com/.test(subs))
check('part 1 captions in the picture, with no dash', subs.length > 500 && !DASH.test(subs))
check('TRYBE written as TRYBE on screen, though the voice says it as a word', !/Tribe/.test(subs) && /TRYBE/.test(subs))
check('no real creator, face or brand name in the tour', !/<img/i.test(H) && /const FEED = \[/.test(H))
const voice = H.match(/const VOICE = \[([^\]]*)\]/)
const anchors = voice ? voice[1].split(',').map(Number) : []
check('part 1 is timed to Seb’s voice: a start and end for every caption, in order', existsSync('scripts/trybe-tour/voice.mp3') && anchors.length === 48 && anchors.every((x, i) => i === 0 || x >= anchors[i - 1]) && /ElevenLabs "Seb"/.test(H), anchors.length)
check('every moment follows the voice, captions included', /const v = \(x\) => remap\(x\) \+ OFF/.test(H) && /vt >= remap\(s\[0\]\) - \.05 && vt <= remap\(s\[1\]\) \+ \.15/.test(H) && H.indexOf('for (const s of SUBS) OLD.push') < H.indexOf('const SCENES = '))

// ── part 2: TRYBE MVP ───────────────────────────────────────────────────────
const H2 = read('scripts/trybe-tour/part2.html')
const subs2 = H2.slice(H2.indexOf('const SUBS = ['), H2.indexOf(']\n', H2.indexOf('const SUBS = [')))
const said = subs2.replace(/\\u2019/g, '’')
check('part 2 says its brands and numbers are made up, on every frame', /<div class="note">Example brands and numbers, for illustration<\/div>/.test(H2) && !/<img/i.test(H2))
check('part 2 says what the plan really gives (lib/trybe-plan)', said.includes(`You get ${PAID_VIDEOS_MONTHLY} videos a month, ${PAID_SCRIPTS_MONTHLY} sets of brand scripts,`) && said.includes(`${PAID_REPLIES_MONTHLY} suggested replies in your voice,`) && said.includes(`and ${PAID_DAILY_SENDS} requests a day.`) && said.includes(`$${TRYBE_PLAN_PRICE.month} a month.`), said.slice(0, 120))
check('part 2 on screen: the price both ways, and the same numbers', H2.includes(`$${TRYBE_PLAN_PRICE.month} a month</b> or $${TRYBE_PLAN_PRICE.year} a year`) && H2.includes(`[${PAID_VIDEOS_MONTHLY}, 'videos a month'`) && H2.includes(`[${PAID_SCRIPTS_MONTHLY}, 'sets of brand scripts'`) && H2.includes(`[${PAID_REPLIES_MONTHLY}, 'suggested replies'`) && H2.includes(`[${PAID_DAILY_SENDS}, 'requests a day'`))
check('part 2 claims only what MVP does: "Only on MVP", never "no other app"', /Only on MVP\./.test(said) && !/no other|nobody else|only app/i.test(H2))
check('part 2 captions with no dash, TRYBE written as TRYBE', said.length > 400 && !DASH.test(said) && !/Tribe/.test(said))
check('part 2 is timed to Seb’s voice', existsSync('scripts/trybe-tour/voice-part2.mp3') && /ElevenLabs "Seb"/.test(H2) && /const END = 52\.0/.test(H2))

if (failures.length) { console.error(`trybe tour: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('trybe tour: part 1 (TRYBE Free, public) and part 2 (TRYBE MVP, only where the plan shows), in Seb’s voice, made-up brands said as such')
