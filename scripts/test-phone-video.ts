// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TOUR ON A PHONE (Seb, 2026-12-01: "make sure that we're able to see the
// video properly"). Checked on the live site at 320, 390 and 412 px: phones
// get the upright video, nothing loads until play, and it starts in under
// half a second on 4G. What this pins: the homepage's floating Pro bar steps
// aside while a video is on screen or playing (it sat on the play button), the
// phone video uses the width it has, and the monthly or yearly switch is big
// enough for a thumb.

import { readFileSync } from 'node:fs'

const failures: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) failures.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')

const I = read('components/landing/islands.tsx')
check('the floating bar watches every video on the page', /document\.querySelectorAll\('video'\)\.forEach\(\(v\) => io\?\.observe\(v\)\)/.test(I) && /new IntersectionObserver/.test(I))
check('and hears play, pause and end', /addEventListener\('play', onPlay, true\)/.test(I) && /addEventListener\('pause', onStop, true\)/.test(I) && /addEventListener\('ended', onStop, true\)/.test(I))
check('so it hides while a video is on screen or playing', /transform: visible && !videoOnScreen && !videoPlaying \? 'translateY\(0\)' : 'translateY\(100%\)'/.test(I))

const H = read('app/page.tsx')
check('the homepage phone video uses the width it has', /<div className="mx-auto max-w-\[380px\] sm:max-w-none rounded-\[24px\] overflow-hidden"/.test(H))
check('phones get the upright video and nothing loads until play', /<video className="sm:hidden w-full h-auto" controls playsInline preload="none" poster=\{`\$\{tour\}-tall\.jpg`\}/.test(H))

const B = read('components/trybe/TrybePlanButton.tsx')
check('the monthly or yearly switch is thumb sized', /aria-pressed=\{period === iv\} className="rounded-full px-3\.5 py-2 min-h-\[40px\]/.test(B))

if (failures.length) { console.error(`phone video: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('phone video: the upright tour, nothing in its way, and a switch a thumb can hit')
