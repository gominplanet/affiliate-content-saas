// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE ONE MINUTE TOUR on the TRYBE sales page (Seb, 2026-11-30: "an AI built
// video to show the features ... the much more advanced features we have for
// Tribe inside of MVP"; "Animated, with voiceover"). Made from
// scripts/trybe-tour (the animation, its renderer and the voice), wide for the
// page and upright for phones and ads.
//
// It shows only what TRYBE Free has, never a plan or a price that is not on
// sale, says its brands and numbers are made up, and loads only when played.

import { readFileSync, statSync, existsSync } from 'node:fs'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

const FILES = ['wide.mp4', 'tall.mp4', 'wide.jpg', 'tall.jpg'].map((f) => `public/videos/trybe-free-tour-${f}`)
for (const f of FILES) check(`${f} is there`, existsSync(f))
for (const f of FILES.filter((x) => x.endsWith('.mp4') && existsSync(x))) check(`${f} stays small enough to serve (under 15 MB)`, statSync(f).size < 15 * 1024 * 1024, statSync(f).size)

const P = read('app/trybe-free/page.tsx')
const sec = P.slice(P.indexOf('THE ONE MINUTE TOUR'), P.indexOf('</section>', P.indexOf('THE ONE MINUTE TOUR')))
check('on the page under the Top 100 strip, before what is free', P.indexOf('<TopStrip') < P.indexOf('THE ONE MINUTE TOUR') && P.indexOf('THE ONE MINUTE TOUR') < P.indexOf('What you get, free'))
check('wide on larger screens, upright on phones, each with its poster', /className="hidden sm:block[^"]*"[^>]*poster=\{`\$\{TOUR\}-wide\.jpg`\}/.test(sec) && /className="sm:hidden[^"]*"[^>]*poster=\{`\$\{TOUR\}-tall\.jpg`\}/.test(sec) && /src=\{`\$\{TOUR\}-wide\.mp4`\}/.test(sec) && /src=\{`\$\{TOUR\}-tall\.mp4`\}/.test(sec) && /const TOUR = '\/videos\/trybe-free-tour'/.test(P))
check('neither loads until played, both play inline with controls', (sec.match(/preload="none"/g) || []).length === 2 && (sec.match(/controls playsInline/g) || []).length === 2 && !/autoPlay/.test(sec))
check('no plan or price that is not on sale', !/\$\d|TRYBE MVP|Video Builder/.test(sec))

const MW = read('middleware.ts')
const list = MW.slice(MW.indexOf('const publicPaths = ['), MW.indexOf('\n]', MW.indexOf('const publicPaths = [')))
check('a logged-out visitor can play it (an .mp4 is not in the static list)', /^\s*'\/videos',$/m.test(list) && !/mp4/.test(MW.slice(MW.indexOf('matcher:'))))

const H = read('scripts/trybe-tour/video.html')
const subs = H.slice(H.indexOf('const SUBS = ['), H.indexOf(']\n\n', H.indexOf('const SUBS = [')))
check('says its brands and numbers are made up, on every frame', /<div class="note">Example brands and numbers, for illustration<\/div>/.test(H))
check('says only what TRYBE Free has: no plan, no price, no Video Builder', !/\$\d|TRYBE MVP|Video Builder|Pro\b/.test(subs) && /TRYBE Free\./.test(subs) && /Start at trybemvp\.com/.test(subs))
check('captions in the picture, with no dash', subs.length > 500 && !/[\u2013\u2014]| - /.test(subs))
check('TRYBE written as TRYBE on screen, though the voice says it as a word', !/Tribe/.test(subs) && /TRYBE/.test(subs))
check('no real creator, face or brand name in the tour', !/<img/i.test(H) && /const FEED = \[/.test(H))
check('the voice it was timed to is kept with it', existsSync('scripts/trybe-tour/voice.mp3') && /const OFF = 0\.5, END = 65\.5/.test(H))

if (failures.length) { console.error(`trybe tour: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('trybe tour: a one minute tour of TRYBE Free on the sales page, wide and upright, made-up brands said as such')
