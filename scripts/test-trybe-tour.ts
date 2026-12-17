// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TOUR on the TRYBE sales page (Seb, 2026-11-30: "an AI built video to
// show the features"; "Animated, with voiceover"; "Can we use my voice from
// 11 Labs?"; "I wanted a one video"). Made from
// scripts/trybe-tour (the animations, their renderer and Seb's ElevenLabs
// voice), wide for the page and upright for phones and ads.
//
// Part 1 shows only what TRYBE MVP Free has and is public on its own. Part 2 is
// TRYBE MVP Plus and comes after it in one video (Seb: "I want both videos in the
// same video"), shown only where the plan card shows (on sale, or the team's
// preview); it says only what the plan really gives, read from lib/trybe-plan. Both say
// their brands and numbers are made up, and neither loads until played.

import { readFileSync, statSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { TRYBE_PLAN_NAME, TRYBE_TRIAL_DAYS, TRYBE_PLUS_TOUR, TRYBE_PLAN_PRICE, PAID_BRAND_SCRIPTS, PAID_BRIEF_READS_MONTHLY, PAID_REPLIES_MONTHLY, PAID_REPLY_READS_MONTHLY, PAID_DAILY_SENDS } from '../lib/trybe-plan'
import { SCRIPTS_PER_SET } from '../lib/trybe-free'
import { VIDEO_EDITING_OFF } from '../lib/video-editing'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
// Part 2 was made again for the plan as sold since 2026-12-16 ($39, no Video Builder), so the pages play it again.
check('part 2 says the plan as it is sold, so the pages play the whole tour', TRYBE_PLUS_TOUR === true)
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
check('the whole tour (with TRYBE MVP and its price) only where the plan card shows; TRYBE Free alone everywhere else', /const showPlan = TRYBE_PLAN_LIVE \|\| sp\.preview === 'mvp'/.test(P) && /const fullTour = showPlan && TRYBE_PLUS_TOUR/.test(P) && /const tour = fullTour \? `\$\{TOUR\}-full` : TOUR/.test(P) && /const TOUR = '\/videos\/trybe-free-tour'/.test(P))
check('wide on larger screens, upright on phones, each with its poster', /className="hidden sm:block[^"]*"[^>]*poster=\{`\$\{tour\}-wide\.jpg`\}/.test(sec) && /className="sm:hidden[^"]*"[^>]*poster=\{`\$\{tour\}-tall\.jpg`\}/.test(sec) && /src=\{`\$\{tour\}-wide\.mp4`\}/.test(sec) && /src=\{`\$\{tour\}-tall\.mp4`\}/.test(sec) && !/\$\{TOUR\}/.test(sec))
check('nothing loads until played, both play inline with controls', (sec.match(/preload="none"/g) || []).length === 2 && (sec.match(/controls playsInline/g) || []).length === 2 && !/autoPlay/.test(sec))
check('the words around it name the paid plan only with it, and no price', /\{fullTour \? 'Two minute tour' : 'One minute tour'\}, sound on\./.test(sec) && /\{fullTour \? ` TRYBE MVP Free, then \$\{TRYBE_PLAN_NAME\}\.` : ''\}/.test(sec) && !/\$\d/.test(sec))

// ── the homepage band: the same tour, TRYBE Free and TRYBE MVP side by side ──
// (Seb, 2026-11-30: "the main one at mvpaffiliate.io to upsell the trybe features")
const L = read('app/page.tsx')
const band = L.slice(L.indexOf('// trybe-free-band:start'), L.indexOf('// trybe-free-band:end'))
check('the homepage band plays the whole tour only while TRYBE MVP is on sale, TRYBE Free alone otherwise', /const fullTour = TRYBE_PLAN_LIVE && TRYBE_PLUS_TOUR\n\s*const tour = fullTour \? '\/videos\/trybe-free-tour-full' : '\/videos\/trybe-free-tour'/.test(L) && /src=\{`\$\{tour\}-wide\.mp4`\}/.test(band) && /src=\{`\$\{tour\}-tall\.mp4`\}/.test(band) && (band.match(/preload="none"/g) || []).length === 2 && !/autoPlay/.test(band))
// THE CAPTION SAYS WHAT PLAYS (2026-12-17): it said "Three minute tour ... then TRYBE MVP Plus" whenever the
// plan was on sale, while the one minute TRYBE MVP Free tour played (TRYBE_PLUS_TOUR off). The whole tour, made again
// the same day, runs 2 minutes 15 seconds.
check('the band names the tour that plays: two minutes and the paid plan only with the whole tour', /\{fullTour \? `Two minute tour, sound on: TRYBE MVP Free, then \$\{TRYBE_PLAN_NAME\}\.` : 'One minute tour, sound on\.'\}/.test(band) && !/TRYBE_PLAN_LIVE \? `(?:Two|Three) minute/.test(band) && !/Three minute/.test(band + P))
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
check('part 1 says only what TRYBE MVP Free has: no plan, no price, no Video Builder', !/\$\d|TRYBE MVP(?! Free)|Video Builder|Pro\b/.test(subs) && /'TRYBE MVP Free\.'/.test(subs) && !/'TRYBE Free\.'/.test(subs) && /Start at trybemvp\.com/.test(subs))
check('part 1 captions in the picture, with no dash', subs.length > 500 && !DASH.test(subs))
check('TRYBE written as TRYBE on screen, though the voice says it as a word', !/Tribe/.test(subs) && /TRYBE/.test(subs))
check('no real creator, face or brand name in the tour', !/<img/i.test(H) && /const FEED = \[/.test(H))
const voice = H.match(/const VOICE = \[([^\]]*)\]/)
const anchors = voice ? voice[1].split(',').map(Number) : []
check('part 1 is timed to Seb’s voice: a start and end for every caption, in order', existsSync('scripts/trybe-tour/voice.mp3') && anchors.length === 52 && anchors.every((x, i) => i === 0 || x >= anchors[i - 1]) && /ElevenLabs "Seb"/.test(H), anchors.length)
// AD WATCH AND THE NEW NAME (2026-12-17, Seb: "These videos need to be updated with the current pricing and also
// the current features"): Ad Watch, free since 2026-12-15, said in Seb's voice, and the plan named TRYBE MVP Free.
// Both lines come from the one approved generation the MVP tour's price ending came from (voice-prices.mp3),
// spliced into voice.mp3 by the MVP tour's splice.cjs where "TRYBE Free." was said.
const SF = existsSync('scripts/trybe-tour/splice-free.json') ? JSON.parse(read('scripts/trybe-tour/splice-free.json')) : null
check('the new lines spliced from the approved take, where the old name was said', !!SF && SF.voice === 'voice.mp3' && SF.adds === '../mvp-tour/voice-prices.mp3' && existsSync('scripts/mvp-tour/voice-prices.mp3') && SF.gain_db === -0.9 && JSON.stringify(SF.removes) === '[[51.53,52.67]]' && SF.inserts.length === 1 && SF.inserts[0].cut === 51.53 && JSON.stringify(SF.inserts[0].segs) === '[[13.2,18.75],[11.3,13]]', SF)
check('Ad Watch said as the take says it, neutral about the brand', subs.includes("'And Ad Watch finds the ads brands run with your videos,'") && subs.includes("'and checks they pay you through your TRYBE link.'") && !/dishonest|cheat|stealing|owe/i.test(H.slice(H.indexOf('<section class="scene" id="s9">'), H.indexOf('<section class="scene" id="s10">'))))
check('the Ad Watch scene says where it reads from and what it checks against', /Read by SCOUT in Meta&apos;s Ad Library/.test(H) && /Each one checked against TRYBE&apos;s own clicks and orders for that video\./.test(H) && /const ADWATCH = \[/.test(H))
check('the last card names the plan as TRYBE MVP Free and lists Ad Watch', /<\/span> MVP Free<\/div>/.test(H) && /Ad&nbsp;Watch/.test(H) && /<div class="ctaLine" id="ctaLine">Free, only on MVP\.<\/div>/.test(H))
check('the render recipe splices the voice before the mix', /splice-free\.json/.test(read('scripts/trybe-tour/render.cjs')))
const mp4Len = (p: string) => { if (!existsSync(p)) return NaN; const b = readFileSync(p); const i = b.indexOf('mvhd'); if (i < 0) return NaN; return b[i + 4] === 1 ? Number(b.readBigUInt64BE(i + 28)) / b.readUInt32BE(i + 24) : b.readUInt32BE(i + 20) / b.readUInt32BE(i + 16) }
const freeLens = ['wide', 'tall'].map((s) => mp4Len(`public/videos/trybe-free-tour-${s}.mp4`))
check('the one minute tour is made from this page: both shapes 66.80 s, as the recipe says', freeLens.every((x) => Math.abs(x - 66.8) < 0.05) && /66\.80 s in all/.test(read('scripts/trybe-tour/render.cjs')) && /const END = MODE === 'full' \? 53\.0 : Math\.round\(\(v\(67\.72\) \+ 2\.28\) \* 10\) \/ 10/.test(H), freeLens)
check('every moment follows the voice, captions included', /const v = \(x\) => remap\(x\) \+ OFF/.test(H) && /vt >= remap\(s\[0\]\) - \.05 && vt <= remap\(s\[1\]\) \+ \.15/.test(H) && H.indexOf('for (const s of SUBS) OLD.push') < H.indexOf('const SCENES = '))

// ── the whole tour: one voice, TRYBE MVP Free into TRYBE MVP Plus ───────────
// (Seb, 2026-11-30: "I don't want the voice to say part two. I wanted a one
// video ... talk about both options ... almost seamlessly"; "add some music")
const H2 = read('scripts/trybe-tour/part2.html')
const subs2 = H2.slice(H2.indexOf('const SUBS = ['), H2.indexOf(']\n', H2.indexOf('const SUBS = [')))
const said = subs2.replace(/\\u2019/g, '’')
// part2.html with its comments taken out: what the picture and the captions can show.
const shown2 = H2.replace(/<!--[\s\S]*?-->/g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1')
const full = H.match(/const VOICE_FULL = \[([^\]]*)\]/)
const fullAnchors = full ? full[1].split(',').map(Number) : []
check('one voiceover for both plans, and its music bed, kept with the tour', existsSync('scripts/trybe-tour/voice-full.mp3') && existsSync('scripts/trybe-tour/music.mp3'))
check('never "part two": the free part hands straight over', !/part two|part 2/i.test(said) && !/Part 2|Part two/.test(H2.slice(H2.indexOf('<body>'))) && said.includes("[18.036, 19.276, 'All of that is free.'],") && said.includes("[19.833, 22.178, 'And when you want MVP to write your scripts too,'], [22.346, 24.135, 'there’s TRYBE MVP Plus.'],"), said.slice(0, 200))
check('the free part on the one voice’s clock, cut just before the hand-over', fullAnchors.length === 52 && fullAnchors.slice(0, 42).every((x, i) => i === 0 || x >= fullAnchors[i - 1]) && fullAnchors[41] === 52.2 && fullAnchors[42] > 53.0 && /const END = MODE === 'full' \? 53\.0 :/.test(H))
check('the paid part picks up the same voice where the free part fades out', /const VOICE_FROM = 52\.0, JOIN_AT = 52\.5/.test(H2) && /const OFF = 0\n/.test(H2) && /const A = \(x\) => x \+ OFF/.test(H2) && /const at = \(id, x\) => A\(INS\[id\] \+ x\)/.test(H2))
check('says its brands and numbers are made up, on every frame', /<div class="note">Example brands and numbers, for illustration<\/div>/.test(H2) && !/<img/i.test(H2))

// TRYBE MVP PLUS AS SOLD NOW, MADE AGAIN (2026-12-17, Seb: "These videos need to be updated with the current pricing and
// also the current features that have been updated and removed"). Until 2026-12-16 part 2 sold the Video Builder at $45
// a month or $450 a year, with overlays drawn by the look kit and a comparison that said MVP cuts your videos. Since then
// Plus is $39 a month, monthly only, 3 days free, without the Video Builder (video editing is off, lib/video-editing),
// with 500 brand scripts ten at a time. The voice is voice-full.mp3 with the Video Builder, the overlays, the plan line
// and the price line and comparison taken out, and four lines put in from the one approved take the MVP tour's price
// ending came from (../mvp-tour/voice-prices.mp3): Ad Watch (W), the paid plan with its scripts, replies and reads of
// how brands count sales (S), the plan line (L) and the price (T). Spliced by ../mvp-tour/splice.cjs (lossless WAV),
// so the words either side are the very same samples.
const SFF = existsSync('scripts/trybe-tour/splice-full.json') ? JSON.parse(read('scripts/trybe-tour/splice-full.json')) as { voice: string; adds: string; removes: number[][]; inserts: Array<{ id: string; cut: number; pre: number; gap: number; post: number; segs: number[][] }> } : null
const MIX = existsSync('scripts/trybe-tour/mix.cjs') ? read('scripts/trybe-tour/mix.cjs') : ''
check('the new lines spliced into the tour’s voice from the approved take, by the MVP tour’s splicer', !!SFF && SFF.voice === 'voice-full.mp3' && SFF.adds === '../mvp-tour/voice-prices.mp3' && existsSync('scripts/mvp-tour/voice-prices.mp3') && SFF.inserts.map((i) => i.id).join() === 'W,S,L,T' && JSON.stringify(SFF.removes) === '[[65.52,101.07],[123.73,136.46],[141.44,157.886]]' && /splice-full\.json/.test(MIX) && /'mvp-tour', 'splice\.cjs'/.test(MIX) && !existsSync('scripts/trybe-tour/splice.cjs') && !existsSync('scripts/trybe-tour/voice-overlays.mp3'), SFF)
const sha = (p: string) => existsSync(p) ? createHash('sha256').update(readFileSync(p)).digest('hex') : ''
check('the tour’s voice stays as it was voiced, never encoded again', sha('scripts/trybe-tour/voice-full.mp3') === '172a124a2de0f27dae93fc2ee8c0ecd8c164ad21cef2572f02eea93eebd7c800')
// Where each line lands on part 2's clock, worked out from the splice as the splicer does it: the cut, moved by every
// line put in before it and every stretch taken out before it.
const insLen = (i: { pre: number; gap: number; post: number; segs: number[][] }) => i.pre + i.post + i.gap * (i.segs.length - 1) + i.segs.reduce((n, s) => n + (s[1] - s[0]), 0)
const insAt = (id: string) => { if (!SFF) return NaN; const k = SFF.inserts.findIndex((i) => i.id === id); const ins = SFF.inserts[k]; if (!ins) return NaN; return Math.round((ins.cut + SFF.inserts.slice(0, k).reduce((n, i) => n + insLen(i), 0) - SFF.removes.filter((r) => r[1] <= ins.cut).reduce((n, r) => n + r[1] - r[0], 0) - 52.0) * 1000) / 1000 }
const insm = H2.match(/const INS = \{ W: ([\d.]+), S: ([\d.]+), L: ([\d.]+), T: ([\d.]+) \}/)
const INS2 = insm ? insm.slice(1).map(Number) : []
check('part 2’s clock puts each new line where the splice puts it', INS2.length === 4 && ['W', 'S', 'L', 'T'].every((id, i) => Math.abs(INS2[i] - insAt(id)) < 0.001), { page: INS2, splice: ['W', 'S', 'L', 'T'].map(insAt) })
const subTimes = [...subs2.matchAll(/\[(\d+\.\d+), (\d+\.\d+), '/g)].map((m) => [Number(m[1]), Number(m[2])])
const subLines = [...subs2.matchAll(/\[(\d+\.\d+), (\d+\.\d+), '((?:[^'\\]|\\.)*)'\]/g)].map((m) => ({ a: Number(m[1]), b: Number(m[2]), w: m[3].replace(/\\u2019/g, '’') }))
const within = (id: string, words: string[]) => { const ins = SFF?.inserts.find((i) => i.id === id); const s = insAt(id); return !!ins && words.every((w) => { const l = subLines.find((x) => x.w === w); return !!l && l.a >= s + ins.pre - 0.001 && l.b <= s + insLen(ins) - ins.post + 0.001 }) }
const END2 = Number((H2.match(/const END = (\d+\.\d+)/) || [])[1])
check('the captions run in order and the music runs on 3.24 s after the last words', subTimes.length > 30 && subTimes.every((x, i) => i === 0 || x[0] >= subTimes[i - 1][1] - 0.001) && Math.abs(subTimes[subTimes.length - 1][1] + 3.236 - END2) < 0.01, subTimes.slice(-3))

// What it says, read from the plan (lib/trybe-plan), each line's captions inside its spliced take.
const W_SAID = ['And Ad Watch finds the ads brands run with your videos,', 'and checks they pay you through your TRYBE link.']
const S_SAID = ['And when you want MVP to write your scripts too,', `there’s ${TRYBE_PLAN_NAME}.`, `${SCRIPTS_PER_SET === 10 ? 'Ten' : SCRIPTS_PER_SET} at a time,`, 'each with its hook,', 'the lines to say, the B-roll to film,', 'and a call to action.', 'It suggests replies in your voice,', 'and reads what brands tell you about how they count your sales.']
const L_SAID = [`You get ${PAID_BRAND_SCRIPTS} brand scripts a month,`, `${PAID_BRIEF_READS_MONTHLY} brief reads,`, `${PAID_REPLIES_MONTHLY} suggested replies in your voice,`, `and ${PAID_DAILY_SENDS} requests a day.`]
const T_SAID = [`Try it free for ${TRYBE_TRIAL_DAYS} days, then $${TRYBE_PLAN_PRICE.month} a month.`]
check('Ad Watch said as the take says it, in its own scene, neutral about the brand', within('W', W_SAID) && /<section class="scene" id="sW">/.test(H2) && /const ADWATCH = \[/.test(H2) && !/dishonest|cheat|stealing|owe/i.test(H2.slice(H2.indexOf('<section class="scene" id="sW">'), H2.indexOf('<section class="scene" id="s1">'))))
check('the hand-over names every free feature, Ad Watch too, then asks the paid question', H2.includes("const BR_CHIPS = ['Every brand scored', 'Today\\u2019s Hunt', 'Ad momentum', 'For You deck', 'Top 100', 'Requests in your words', 'Your intro video', 'One inbox', 'Brand invites', 'Brand scripts', 'Uploads and samples', 'Earnings', 'Ad Watch']") && />Want MVP to write your scripts too\?</.test(H2))
check('TRYBE MVP Plus said as it is sold: scripts ten at a time, replies in your voice, reads of how brands count sales', SCRIPTS_PER_SET === 10 && within('S', S_SAID) && PAID_REPLY_READS_MONTHLY > 0 && PAID_REPLIES_MONTHLY > 0, S_SAID.filter((w) => !subLines.some((l) => l.w === w)))
check('the brand scripts scene: ten angles for one product, one script open with its hook, lines, B-roll and call to action', /<section class="scene" id="sS">/.test(H2) && ((H2.match(/const ANGLES = \[([^\]]*)\]/) || ['', ''])[1].match(/'[^']+'/g) || []).length === SCRIPTS_PER_SET && /const SPARTS = \[\['Hook', [^\]]+\], \['Say', [^\]]+\], \['B-roll', [^\]]+\], \['CTA', [^\]]+\]\]/.test(H2))
check('the replies scene: a reply suggested in your voice, then MVP’s read of how the brand counts your sales, never a verdict on the brand', /<section class="scene" id="sR">/.test(H2) && /Suggested in your voice/.test(H2) && /How Zestara counts your sales/.test(H2) && !/dishonest|cheat|stealing|lying|scam/i.test(H2.slice(H2.indexOf('<section class="scene" id="sR">'), H2.indexOf('<section class="scene" id="sH">'))))
check('the plan line says what the plan really gives, each tile on its number', within('L', L_SAID) && H2.includes(`const TILES = [[${PAID_BRAND_SCRIPTS}, 'brand scripts a month', 'Ten at a time', at('L', 0.78)], [${PAID_BRIEF_READS_MONTHLY}, 'brief reads', 'Scripts follow the brief', at('L', 2.62)], [${PAID_REPLIES_MONTHLY}, 'suggested replies', 'In your voice', at('L', 4.06)], [${PAID_DAILY_SENDS}, 'requests a day', 'In your own words', at('L', 7.18)]]`) && said.includes(`'Go further with ${TRYBE_PLAN_NAME}.'`), L_SAID.filter((w) => !subLines.some((l) => l.w === w)))
check('the price line says the free days, then the price, read from the plan', within('T', T_SAID) && TRYBE_PLAN_PRICE.month === 39 && TRYBE_TRIAL_DAYS === 3)
check('the plan card stamps 3 days free as it is said, and the price pulses on "$39"', />3 days free<\/div>/.test(H2) && /prog\(t, at\('T', 0\.27\), at\('T', 0\.47\)\)/.test(H2) && /const pr = prog\(t, at\('T', 2\.35\), at\('T', 3\.05\)\)/.test(H2))
check('ends on both plans, each as it really is: TRYBE MVP Plus monthly, from the plan’s own numbers', said.includes("'Start with TRYBE MVP Free.'") && said.includes("'Both only on MVP, at trybemvp.com'") && H2.includes(`>$${TRYBE_PLAN_PRICE.month}</span>`) && H2.includes(`Monthly, starting with ${TRYBE_TRIAL_DAYS} days free`) && H2.includes(`<li>Everything in TRYBE MVP Free</li><li>${PAID_BRAND_SCRIPTS} brand scripts a month, ${SCRIPTS_PER_SET} at a time</li><li>${PAID_BRIEF_READS_MONTHLY} brief reads and ${PAID_REPLIES_MONTHLY} suggested replies</li><li>${PAID_DAILY_SENDS} requests a day</li>`) && H2.includes('No card needed') && /One inbox, your earnings and Ad Watch/.test(H2))
check('ends on one card: both plans and where to go', /<section class="scene" id="s9">/.test(H2) && H2.includes(`>${TRYBE_PLAN_NAME}: ${TRYBE_TRIAL_DAYS} days free, then $${TRYBE_PLAN_PRICE.month} a month</span>`) && /<div class="ctaBtn" id="ctaBtn">trybemvp\.com<\/div>/.test(H2))
check('says nothing the plan no longer has: no Video Builder, no cutting videos, no old price, no yearly plan, no overlays, no comparison', !/Video Builder|cuts? (?:your|one)|videos a month|\$45|\$450|a year|yearly|look kit|kit\.js|MVPKit|overlay|full package|competition|Others will/i.test(shown2), (shown2.match(/Video Builder|cuts? (?:your|one)|videos a month|\$45|\$450|a year|yearly|look kit|kit\.js|MVPKit|overlay|full package|competition|Others will/gi) || []).slice(0, 5))
check('claims only what MVP does: "only on MVP", never "no other app"', /Two ways in, <span[^>]*>only on MVP\.<\/span>/.test(H2) && !/no other|nobody else|only app/i.test(H2))
check('opens on what TRYBE MVP Free also does: brand invites, the intro video, uploads and samples', said.includes("'When a brand invites you, MVP shows you what they said,'") && said.includes("'Your intro video goes out with every request.'") && said.includes("'And you can upload to TRYBE and track every sample,'") && /<section class="scene" id="s0">/.test(H2) && /Lumenly invited you/.test(H2))
check('captions with no dash, TRYBE written as TRYBE', said.length > 400 && !DASH.test(said) && !/Tribe/.test(said) && !DASH.test(H2.slice(H2.indexOf('<body>'), H2.indexOf('<script>'))))
check('in Seb’s voice', /ElevenLabs "Seb"/.test(H2))
check('the scenes follow the voice: Ad Watch, the hand-over, the scripts, the replies, the habits, the plan line, both plans, the last card', H2.includes("const SCENES = [['s0', 0, at('W', 0)], ['sW', at('W', 0), at('W', 5.97)], ['s1', at('W', 5.97), at('S', 4.91)], ['sS', at('S', 4.91), at('S', 10.81)], ['sR', at('S', 10.81), at('S', 16.19)], ['sH', at('S', 16.19), at('L', 0)], ['s6', at('L', 0), A(67.36)], ['s7', A(67.36), at('T', 3.95)], ['s9', at('T', 3.95), END + 1]]") && !!SFF?.inserts.find((i) => i.id === 'W') && Math.abs(insLen(SFF.inserts.find((i) => i.id === 'W')!) - 5.97) < 0.001 && Math.abs(insLen(SFF.inserts.find((i) => i.id === 'S')!) - 16.19) < 0.001 && Math.abs(insLen(SFF.inserts.find((i) => i.id === 'T')!) - 3.95) < 0.001)

// THE HABITS THAT PAY ON TRYBE, IN THE TOUR (Seb, 2026-12-07: "add it to the tour video"): the sales page section
// (components/trybe/TrybeHabits.tsx) as a recap right before the plan line, in one take of Seb's voice spliced into
// voice-full.mp3 at 100.90 s (23.00 s with its pauses). Since 2026-12-17 it starts 0.32 s after the S line ends.
const COMP = read('components/trybe/TrybeHabits.tsx')
const compBlock = COMP.slice(COMP.indexOf('const HABITS'), COMP.indexOf('export interface HabitsPalette'))
const without = Object.fromEntries([...COMP.slice(COMP.indexOf('const WITHOUT_BUILDER'), COMP.indexOf('export interface HabitsPalette')).matchAll(/'([^']+)': [`']([^`']+)[`']/g)].map((m) => [m[1], m[2]]))
// While video editing is off the page shows the WITHOUT_BUILDER line in place of the card's own "In MVP" line, so the
// tour's line is held to that one.
const compCards = [...compBlock.matchAll(/plan: '(free|plus|pro)', t: '([^']+)',\s*they: '([^']+)',\s*mvp: [`']([^`']+)[`']/g)].map((m) => ({ plan: m[1], t: m[2], words: `${m[2]} ${m[3]} ${VIDEO_EDITING_OFF && without[m[2]] ? without[m[2]] : m[4]}` }))
const tourBlock = H2.slice(H2.indexOf('const HABITS = ['), H2.indexOf('\n]\n', H2.indexOf('const HABITS = [')))
const tourCards = [...tourBlock.matchAll(/\['(\w+)', '(free|plus|pro)', '([^']+)', '([^']+)', (\d+\.\d+)\],/g)].map((m) => ({ plan: m[2], t: m[3], line: m[4], at: Number(m[5]) }))
const wordsOf = (x: string) => (x.toLowerCase().match(/[a-z0-9’]+/g) || []).map((w) => w.replace(/s$/, ''))
check('the tour shows the sales page’s eight habits, in its order, each on the plan the page gives it', compCards.length === 8 && tourCards.length === 8 && tourCards.every((c, i) => c.plan === compCards[i].plan && c.t === compCards[i].t), tourCards.map((c) => `${c.plan} ${c.t}`))
check('each card’s "In MVP" line uses only the words its sales page card shows now, so it claims nothing more', Object.keys(without).length === 2 && tourCards.length === 8 && tourCards.every((c, i) => wordsOf(c.line).every((w) => wordsOf(compCards[i]?.words || '').includes(w))) && !/sound off|sound-off|muted|look kit|Video Builder|cut/i.test(tourBlock), tourCards.map((c, i) => wordsOf(c.line).filter((w) => !wordsOf(compCards[i]?.words || '').includes(w))))
check('each card names its plan as the page does: Free, TRYBE MVP Plus or Pro', H2.includes(`const HPLAN = { free: 'Free', plus: '${TRYBE_PLAN_NAME}', pro: 'Pro' }`) && /<span class="hplan \$\{h\[1\]\}">\$\{HPLAN\[h\[1\]\]\}<\/span>/.test(H2))
const HABIT_SAID = ['Here’s what creators who earn on TRYBE do every day,', 'and MVP does the slow part for you.', 'Start from what already wins in the Top 100.', 'Pick brands that pay.', 'Ask, then follow up.', 'Know your core brands.', 'Post every day without starting from scratch,', 'follow each brand’s rules,', 'keep up with your samples,', 'and post one video in more places.']
check('the habits said in Seb’s voice, his words in the captions, between the S line and the plan line', existsSync('scripts/trybe-tour/voice-habits.mp3') && HABIT_SAID.every((x) => said.includes(`'${x}'`)) && said.includes("[36.0, 39.04, 'Here’s what creators who earn on TRYBE do every day,']") && said.includes("[55.76, 58.16, 'and post one video in more places.']") && 36.0 > insAt('S') + 16.19 && 58.16 < insAt('L'))
const subAt = (at: number) => { const m = said.match(new RegExp(`\\[${String(at).replace('.', '\\.')}, \\d+\\.\\d+, '([^']+)'\\]`)); return m ? m[1] : '' }
check('each card appears and lights as its habit starts in the voice, in turn', tourCards.length === 8 && tourCards.every((c, i) => (i === 0 || c.at > tourCards[i - 1].at) && subAt(c.at).toLowerCase().replace(/^and /, '').startsWith(c.t.toLowerCase().split(' ').slice(0, 2).join(' '))), tourCards.map((c) => [c.at, subAt(c.at)]))
check('no real creator named anywhere in the tour', ![H, H2, read('scripts/trybe-tour/render.cjs')].some((t) => /\b(Timo|Ashley)\b|Built4More|Built For More/i.test(t)))

// The files are as long as the parts make them: part 1 to 52.5 s, where part 2 fades in, then part 2 to its END, to the
// frame. The recipe says that length, and the poster sits 2.71 s before the end, as it always has.
const lens = ['wide', 'tall'].map((s) => mp4Len(`public/videos/trybe-free-tour-full-${s}.mp4`))
check('both shapes of the whole tour run 52.5 s plus part 2', lens.every((x) => Math.abs(x - (52.5 + Math.round(END2 * 30) / 30)) < 0.05), lens)
const RC = read('scripts/trybe-tour/render.cjs')
check('the recipe says the tour’s length and its poster time, 2.71 s before the end', Math.abs(52.5 + END2 - 135.414) < 0.001 && /The tour is 135\.41 s/.test(RC) && /fade out at 132\.41/.test(RC) && /poster at 132\.70 s/.test(RC) && /const poster = Math\.round\(\(total - 2\.71\) \* 100\) \/ 100/.test(MIX) && /\(82\.914 s\)/.test(RC) && !/trybe-tour\/splice\.cjs|splice\.cjs puts it/.test(RC))

if (failures.length) { console.error(`trybe tour: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('trybe tour: TRYBE MVP Free alone in public, then TRYBE MVP Plus as sold now (no Video Builder) where the plan shows, in Seb\u2019s voice, made-up brands said as such')
