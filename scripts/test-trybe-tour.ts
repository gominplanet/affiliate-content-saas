// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TOUR on the TRYBE sales page (Seb, 2026-11-30: "an AI built video to
// show the features"; "Animated, with voiceover"; "Can we use my voice from
// 11 Labs?"; "I wanted a one video"). Made from
// scripts/trybe-tour (the animations, their renderer and Seb's ElevenLabs
// voice), wide for the page and upright for phones and ads.
//
// Part 1 shows only what TRYBE Free has and is public on its own. Part 2 is
// TRYBE MVP and comes after it in one video (Seb: "I want both videos in the
// same video"), shown only where the plan card shows (on sale, or the team's
// preview); it says only what the plan really gives, read from lib/trybe-plan. Both say
// their brands and numbers are made up, and neither loads until played.

import { readFileSync, statSync, existsSync } from 'node:fs'
import { TRYBE_PLAN_NAME, TRYBE_PLAN_PRICE, PAID_VIDEOS_MONTHLY, PAID_BRAND_SCRIPTS, PAID_REPLIES_MONTHLY, PAID_DAILY_SENDS, TRYBE_TRIAL_DAYS } from '../lib/trybe-plan'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[\u2013\u2014]| - /

const FILES = ['', '-full'].flatMap((p) => ['wide.mp4', 'tall.mp4', 'wide.jpg', 'tall.jpg'].map((f) => `public/videos/trybe-free-tour${p}-${f}`))
for (const f of FILES) check(`${f} is there`, existsSync(f))
for (const f of FILES.filter((x) => x.endsWith('.mp4') && existsSync(x))) check(`${f} stays small enough to serve (under 20 MB)`, statSync(f).size < 20 * 1024 * 1024, statSync(f).size)

// ── the page: one video, TRYBE Free alone or the whole tour ─────────────────
const P = read('app/trybe-free/page.tsx')
const at = P.indexOf('THE TOUR, IN THE HERO (Seb, 2026-11-30')
const sec = P.slice(at, P.indexOf('</figure>', at))
check('in the hero beside the headline, above the Top 100 strip and what is free', at > 0 && P.indexOf('<h1') < at && at < P.indexOf('<TopStrip') && at < P.indexOf('What you get, free') && /<figure aria-label="A tour of TRYBE on MVP"/.test(sec))
check('the whole tour (with TRYBE MVP and its price) only where the plan card shows; TRYBE Free alone everywhere else', /const showPlan = TRYBE_PLAN_LIVE \|\| sp\.preview === 'mvp'/.test(P) && /const tour = showPlan \? `\$\{TOUR\}-full` : TOUR/.test(P) && /const TOUR = '\/videos\/trybe-free-tour'/.test(P))
check('wide on larger screens, upright on phones, each with its poster', /className="hidden sm:block[^"]*"[^>]*poster=\{`\$\{tour\}-wide\.jpg`\}/.test(sec) && /className="sm:hidden[^"]*"[^>]*poster=\{`\$\{tour\}-tall\.jpg`\}/.test(sec) && /src=\{`\$\{tour\}-wide\.mp4`\}/.test(sec) && /src=\{`\$\{tour\}-tall\.mp4`\}/.test(sec) && !/\$\{TOUR\}/.test(sec))
check('nothing loads until played, both play inline with controls', (sec.match(/preload="none"/g) || []).length === 2 && (sec.match(/controls playsInline/g) || []).length === 2 && !/autoPlay/.test(sec))
check('the words around it name the paid plan only with it, and no price', /\{showPlan \? 'Three minute tour' : 'One minute tour'\}, sound on\./.test(sec) && /\{showPlan \? ` TRYBE MVP Free, then \$\{TRYBE_PLAN_NAME\}\.` : ''\}/.test(sec) && !/\$\d/.test(sec))

// ── the homepage band: the same tour, TRYBE Free and TRYBE MVP side by side ──
// (Seb, 2026-11-30: "the main one at mvpaffiliate.io to upsell the trybe features")
const L = read('app/page.tsx')
const band = L.slice(L.indexOf('// trybe-free-band:start'), L.indexOf('// trybe-free-band:end'))
check('the homepage band plays the whole tour only while TRYBE MVP is on sale, TRYBE Free alone otherwise', /const tour = TRYBE_PLAN_LIVE \? '\/videos\/trybe-free-tour-full' : '\/videos\/trybe-free-tour'/.test(L) && /src=\{`\$\{tour\}-wide\.mp4`\}/.test(band) && /src=\{`\$\{tour\}-tall\.mp4`\}/.test(band) && (band.match(/preload="none"/g) || []).length === 2 && !/autoPlay/.test(band))
check('the band shows TRYBE MVP only while on sale, its price read from the plan, never typed', /\{TRYBE_PLAN_LIVE && \(/.test(band) && /\$\{TRYBE_PLAN_PRICE\.month\}/.test(band) && !/\$\d/.test(band) && /\{PAID_VIDEOS_MONTHLY\} videos a month/.test(band))
check('its links say where they go: the plan on the TRYBE page, and the TRYBE page', /href="\/trybe-free#trybe-mvp"[\s\S]{0,260}See the \{TRYBE_PLAN_NAME\} plan/.test(band) && /id="trybe-mvp"/.test(P) && /See everything on the TRYBE page/.test(band))
check('it tells Pro members they already have it', /On Pro\? It already includes all of \$\{TRYBE_PLAN_NAME\}\./.test(band))
check('the homepage band has no dashes', !DASH.test(band.replace(/\/\/[^\n]*/g, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')))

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

// ── the whole tour: one voice, TRYBE Free into TRYBE MVP ────────────────────
// (Seb, 2026-11-30: "I don't want the voice to say part two. I wanted a one
// video ... talk about both options ... almost seamlessly"; "add some music")
const H2 = read('scripts/trybe-tour/part2.html')
const subs2 = H2.slice(H2.indexOf('const SUBS = ['), H2.indexOf(']\n', H2.indexOf('const SUBS = [')))
const said = subs2.replace(/\\u2019/g, '’')
const full = H.match(/const VOICE_FULL = \[([^\]]*)\]/)
const fullAnchors = full ? full[1].split(',').map(Number) : []
check('one voiceover for both plans, and its music bed, kept with the tour', existsSync('scripts/trybe-tour/voice-full.mp3') && existsSync('scripts/trybe-tour/music.mp3'))
check('never "part two": the free part hands straight over', !/part two|part 2/i.test(said) && !/Part 2|Part two/.test(H2.slice(H2.indexOf('<body>'))) && said.includes("[12.066, 13.306, 'All of that is free.'],") && said.includes("[13.686, 15.876, 'And when you want MVP to make the videos too,'], [16.116, 17.896, 'there’s TRYBE MVP Plus.'],"), said.slice(0, 200))
check('the free part on the one voice’s clock, cut just before the hand-over', fullAnchors.length === 48 && fullAnchors.slice(0, 42).every((x, i) => i === 0 || x >= fullAnchors[i - 1]) && fullAnchors[41] === 52.2 && fullAnchors[42] > 53.0 && /const END = MODE === 'full' \? 53\.0 :/.test(H))
check('the paid part picks up the same voice where the free part fades out', /const VOICE_FROM = 52\.0, JOIN_AT = 52\.5/.test(H2) && /const END = 112\.61/.test(H2) && /const OFF = 0\n/.test(H2) && /const n = \(x\) => sh\(x\) \+ OFF/.test(H2) && /const v = \(x\) => sh\(remap\(x\)\) \+ OFF/.test(H2))
check('the hand-over names every free feature, then asks the paid question', H2.includes("const BR_CHIPS = ['Every brand scored', 'Today\\u2019s Hunt', 'Ad momentum', 'For You deck', 'Top 100', 'Requests in your words', 'Your intro video', 'One inbox', 'Brand invites', 'Brand scripts', 'Uploads and samples', 'Earnings']") && />Want MVP to make the videos too\?</.test(H2))
check('says its brands and numbers are made up, on every frame', /<div class="note">Example brands and numbers, for illustration<\/div>/.test(H2) && !/<img/i.test(H2))
// The plan line voiced again (2026-12-03, Seb: "if we tell people they can make 250 videos a month, they need
// the scripts to accompany that"): a script for every video, plus the brand scripts for ideas, and the replies
// the plan now gives. Its captions in order, the last words 3.24 s before the end. Every moment from the plan line on
// moved 23.00 s later on 2026-12-07, when the habits came in before it (below).
const subTimes = [...subs2.matchAll(/\[(\d+\.\d+), (\d+\.\d+), '/g)].map((m) => [Number(m[1]), Number(m[2])])
check('the captions run in order and the music runs on 3.24 s after the last words', subTimes.length > 30 && subTimes.every((x, i) => i === 0 || x[0] >= subTimes[i - 1][1] - 0.001) && Math.abs(subTimes[subTimes.length - 1][1] + 3.236 - 112.61) < 0.01, subTimes.slice(-3))
check('says what the plan really gives (lib/trybe-plan): a script for every video, the brand scripts for ideas', said.includes(`You get ${PAID_VIDEOS_MONTHLY} videos a month, with a script for every one,`) && said.includes(`'plus ${PAID_BRAND_SCRIPTS} brand scripts for ideas,'`) && said.includes(`'${PAID_REPLIES_MONTHLY} suggested replies in your voice,'`) && said.includes(`and ${PAID_DAILY_SENDS} requests a day.`) && said.includes(`'Go further with ${TRYBE_PLAN_NAME}.'`) && !/sets of brand scripts/.test(said), said.slice(0, 120))
// THE 3-DAY TRIAL WITH CARD, SAID IN SEB'S VOICE (2026-12-03: "adjust the video as well"): the price line voiced again
// from 115.70 s, 2.25 s longer; a stamp on the plan card as the words are said, and the last card says it too.
check('the price line says the free days, then the price, read from the plan', said.includes(`'Try it free for ${TRYBE_TRIAL_DAYS} days, then $${TRYBE_PLAN_PRICE.month} a month.'`) && !said.includes(`Plus, $${TRYBE_PLAN_PRICE.month} a month.`))
check('the plan card stamps 3 days free as it is said, and the last card says it', />3 days free<\/div>/.test(H2) && /prog\(t, A\(89\.57\), A\(90\.07\)\)/.test(H2) && /3 days free on the monthly plan, or \$450 a year/.test(H2) && /TRYBE MVP Plus: 3 days free, then \$45 a month/.test(H2) && /const pr = prog\(t, A\(91\.49\), A\(92\.19\)\)/.test(H2))
check('ends on both plans, each as it really is', said.includes("'Start with TRYBE MVP Free.'") && said.includes("'Both only on MVP, at trybemvp.com'") && H2.includes(`>$${TRYBE_PLAN_PRICE.month}</span>`) && H2.includes(`or $${TRYBE_PLAN_PRICE.year} a year`) && H2.includes(`<li>The Video Builder: ${PAID_VIDEOS_MONTHLY} videos a month, a script for every one</li>`) && H2.includes(`<li>${PAID_BRAND_SCRIPTS} brand scripts a month for ideas</li>`) && H2.includes('No card needed') && H2.includes(`[${PAID_VIDEOS_MONTHLY}, 'videos a month, each with its script', 'Video Builder', 72.55]`) && H2.includes(`[${PAID_BRAND_SCRIPTS}, 'brand scripts a month', 'For ideas', 76.71]`) && H2.includes(`[${PAID_REPLIES_MONTHLY}, 'suggested replies'`) && H2.includes(`[${PAID_DAILY_SENDS}, 'requests a day'`) && /pop\(t, A\(tl\[3\]\)/.test(H2))
check('opens on what TRYBE MVP Free also does: brand invites, the intro video, uploads and samples', said.includes("'When a brand invites you, MVP shows you what they said,'") && said.includes("'Your intro video goes out with every request.'") && said.includes("'And you can upload to TRYBE and track every sample,'") && /<section class="scene" id="s0">/.test(H2) && /Lumenly invited you/.test(H2))
// Seb, 2026-12-01: "that's more than our competition ... Others will find you
// brands. We'll find you brands, vet them, write your scripts ... cut your
// video and send them to the brand. Honestly, MVP is the full package."
check('the cheeky line: more than the competition, never a named one, and says only what MVP does', said.includes("'Yes, we know.'") && said.includes("'That’s more than our competition.'") && said.includes("'Others will find you brands.'") && said.includes("'We’ll find you brands, vet them, write your scripts,'") && said.includes("'cut your videos, and send them to the brand.'") && said.includes("'Honestly? MVP is the full package.'") && /<span class="chip grey"[^>]*>Others<\/span>/.test(H2) && /<li id="cmp1">Vets them<\/li>/.test(H2) && /<li id="cmp4">Sends them to the brand<\/li>/.test(H2) && />The full package\.<\/div>/.test(H2) && /\[97\.76, 99, 99\.73, 100\.69, 101\.56\]\.forEach/.test(H2) && !/(Daily ?Virals|Kalodata|FastMoss|Shoplus|EchoTik)/i.test(H2))
check('ends on one card: both plans and where to go', /<section class="scene" id="s9">/.test(H2) && /TRYBE MVP Plus: 3 days free, then \$45 a month/.test(H2) && /<div class="ctaBtn" id="ctaBtn">trybemvp\.com<\/div>/.test(H2))
check('claims only what MVP does: "only on MVP", never "no other app"', /Two ways in, <span[^>]*>only on MVP\.<\/span>/.test(H2) && !/no other|nobody else|only app/i.test(H2))
check('captions with no dash, TRYBE written as TRYBE', said.length > 400 && !DASH.test(said) && !/Tribe/.test(said) && !DASH.test(H2.slice(H2.indexOf('<body>'), H2.indexOf('<script>'))))
check('in Seb’s voice', /ElevenLabs "Seb"/.test(H2))

// THE HABITS THAT PAY ON TRYBE, IN THE TOUR (Seb, 2026-12-07: "add it to the tour video"): the sales page section
// (components/trybe/TrybeHabits.tsx) as a recap right before the plan line, in one new take of Seb's voice spliced
// into voice-full.mp3 at 100.90 s (23.00 s with its pauses); every moment after it moved exactly 23.00 s later.
const COMP = read('components/trybe/TrybeHabits.tsx')
const compBlock = COMP.slice(COMP.indexOf('const HABITS'), COMP.indexOf('export interface HabitsPalette'))
const compCards = [...compBlock.matchAll(/plan: '(free|plus|pro)', t: '([^']+)',\s*they: '([^']+)',\s*mvp: [`']([^`']+)[`']/g)].map((m) => ({ plan: m[1], t: m[2], words: `${m[2]} ${m[3]} ${m[4]}` }))
const tourBlock = H2.slice(H2.indexOf('const HABITS = ['), H2.indexOf('\n]\n', H2.indexOf('const HABITS = [')))
const tourCards = [...tourBlock.matchAll(/\['(\w+)', '(free|plus|pro)', '([^']+)', '([^']+)', (\d+\.\d+)\],/g)].map((m) => ({ plan: m[2], t: m[3], line: m[4], at: Number(m[5]) }))
const wordsOf = (x: string) => (x.toLowerCase().match(/[a-z0-9’]+/g) || []).map((w) => w.replace(/s$/, ''))
check('the tour shows the sales page’s eight habits, in its order, each on the plan the page gives it', compCards.length === 8 && tourCards.length === 8 && tourCards.every((c, i) => c.plan === compCards[i].plan && c.t === compCards[i].t), tourCards.map((c) => `${c.plan} ${c.t}`))
check('each card’s "In MVP" line uses only its sales page card’s own words, so it claims nothing more', tourCards.length === 8 && tourCards.every((c, i) => wordsOf(c.line).every((w) => wordsOf(compCards[i]?.words || '').includes(w))) && !/sound off|sound-off|muted|look kit/i.test(tourBlock), tourCards.map((c, i) => wordsOf(c.line).filter((w) => !wordsOf(compCards[i]?.words || '').includes(w))))
check('each card names its plan as the page does: Free, TRYBE MVP Plus or Pro', H2.includes(`const HPLAN = { free: 'Free', plus: '${TRYBE_PLAN_NAME}', pro: 'Pro' }`) && /<span class="hplan \$\{h\[1\]\}">\$\{HPLAN\[h\[1\]\]\}<\/span>/.test(H2))
const HABIT_SAID = ['Here’s what creators who earn on TRYBE do every day,', 'and MVP does the slow part for you.', 'Start from what already wins in the Top 100.', 'Pick brands that pay.', 'Ask, then follow up.', 'Know your core brands.', 'Post every day without starting from scratch,', 'follow each brand’s rules,', 'keep up with your samples,', 'and post one video in more places.']
check('the habits said in Seb’s voice, his words in the captions', existsSync('scripts/trybe-tour/voice-habits.mp3') && HABIT_SAID.every((x) => said.includes(`'${x}'`)))
const subAt = (at: number) => { const m = said.match(new RegExp(`\\[${String(at).replace('.', '\\.')}, \\d+\\.\\d+, '([^']+)'\\]`)); return m ? m[1] : '' }
check('each card appears and lights as its habit starts in the voice, in turn', tourCards.length === 8 && tourCards.every((c, i) => (i === 0 || c.at > tourCards[i - 1].at) && subAt(c.at).toLowerCase().replace(/^and /, '').startsWith(c.t.toLowerCase().split(' ').slice(0, 2).join(' '))), tourCards.map((c) => [c.at, subAt(c.at)]))
check('the habits come right before the plan line, which moved 23.00 s later with everything after it', H2.includes("['s5', v(30.86), v(35.64)], ['sH', v(35.64), A(72.088)], ['s6', A(72.088), A(84.56)]") && /<section class="scene" id="sH">/.test(H2) && said.includes("[46.628, 49.068, 'then sent to the brand in one press.'],") && said.includes("[49.39, 52.43, 'Here’s what creators who earn on TRYBE do every day,']") && said.includes("[72.074, 76.234, 'You get "))
check('no real creator named anywhere in the tour', ![H, H2, read('scripts/trybe-tour/render.cjs')].some((t) => /\b(Timo|Ashley)\b|Built4More|Built For More/i.test(t)))
// The files are as long as the parts make them: part 1 to 52.5 s, where part 2 fades in, then part 2 to its END, to the
// frame. The recipe says that length, and the poster sits 2.71 s before the end, as it always has.
const mp4Seconds = (p: string) => { if (!existsSync(p)) return NaN; const b = readFileSync(p); const i = b.indexOf('mvhd'); if (i < 0) return NaN; return b[i + 4] === 1 ? Number(b.readBigUInt64BE(i + 28)) / b.readUInt32BE(i + 24) : b.readUInt32BE(i + 20) / b.readUInt32BE(i + 16) }
const endP2 = Number((H2.match(/const END = (\d+\.\d+)/) || [])[1])
const lens = ['wide', 'tall'].map((s) => mp4Seconds(`public/videos/trybe-free-tour-full-${s}.mp4`))
check('both shapes of the whole tour run 52.5 s plus part 2', lens.every((x) => Math.abs(x - (52.5 + Math.round(endP2 * 30) / 30)) < 0.05), lens)
const RC = read('scripts/trybe-tour/render.cjs')
check('the recipe says the tour’s length and its poster time, 2.71 s before the end', Math.abs(52.5 + endP2 - 165.11) < 0.001 && /The tour is 165\.11 s/.test(RC) && /fade out at 162\.11/.test(RC) && RC.includes('ffmpeg -ss 162.4 -i') && Math.abs(165.11 - 2.71 - 162.4) < 0.001)

if (failures.length) { console.error(`trybe tour: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('trybe tour: TRYBE Free alone in public, then TRYBE MVP after it where the plan shows, in Seb\u2019s voice, made-up brands said as such')
