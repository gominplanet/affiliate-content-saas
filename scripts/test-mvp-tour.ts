// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE MVP TOUR for the hero of mvpaffiliate.io (Seb, 2026-12-07: "build a new
// video similar to the one created for MVP Trybe.. mention all of the mvp
// features, the benefits and value they have for creators"; about 90 seconds,
// his ElevenLabs voice, the price lock before March 15, the 7 free days and
// TRYBE MVP Free costing nothing). Made from scripts/mvp-tour (the scenes,
// their renderer and Seb's voice) the way the TRYBE tour is, wide for the
// page and upright for phones.
//
// The longer cut (2026-12-08, Seb: "make the main tour 90 seconds or even a
// little longer.. some features are not yet mentioned"): five lines voiced in
// one approved generation (voice-adds.mp3) and spliced into the first take
// (splice.cjs, splice.json) without touching a word of it.
//
// The shorter cut (2026-12-16, Seb: "change all of the sales copy, the sales
// video and everything to take out the video editing portion of it", then
// "What I want to take out is people uploading clips for video editing"): the
// Review Editor's sentence cut out of the first take (splice.json removes), and
// the Video Builder's line with its overlays line and their two scenes gone.
// Cutting Shorts and Reels stays: that is Clip Factory, which is not editing.
//
// The price ending (2026-12-17, Seb: "These videos need to be updated with the
// current pricing and also the current features that have been updated and
// removed"): the March 15 rise was cancelled and Pro is $99, so "MVP Pro is $199
// a month ... From March 15, new members pay $299. Join before, and you keep your
// price for as long as you stay." is cut out and "MVP Pro is $99 a month, and the
// monthly plan starts with 7 days free." said again in its place (insert P); and
// Pro writes 20 new posts a month, so "Every video also becomes a blog post" is
// said again as "Your videos also become blog posts" (the front of insert B). Both
// from one approved generation (voice-prices.mp3, take 1 of 2).
//
// Checks that the videos are there and as long as the page that draws them,
// that the captions say exactly what the voice says, with no dash and no
// year, that every price and date on it is read from lib/price-schedule and
// lib/guarantee, and that it shows no real creator, face or brand.

import { readFileSync, statSync, existsSync, openSync, readSync, closeSync } from 'node:fs'
import { PRICE_RISE_CANCELLED, PRO_99, PRO_99_LIVE, PRICES_BEFORE, NEW_MEMBER_PRICES } from '../lib/price-schedule'
import { FREE_WEEK_DAYS } from '../lib/guarantee'
import { VIDEO_EDITING_OFF } from '../lib/video-editing'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[–—]|\s-\s|\s--\s/
const YEAR = /\b(19|20)\d\d\b/

const DIR = 'scripts/mvp-tour'
const VIDEOS = ['wide.mp4', 'tall.mp4', 'wide.jpg', 'tall.jpg'].map((f) => `public/videos/mvp-tour-${f}`)
for (const f of [...VIDEOS, `${DIR}/video.html`, `${DIR}/render.cjs`, `${DIR}/stills.cjs`, `${DIR}/splice.cjs`, `${DIR}/splice.json`, `${DIR}/voice.mp3`, `${DIR}/voice-adds.mp3`, `${DIR}/voice-prices.mp3`, 'scripts/trybe-tour/music.mp3']) check(`${f} is there`, existsSync(f))
for (const f of VIDEOS.filter((x) => x.endsWith('.mp4') && existsSync(x))) check(`${f} stays small enough to serve (under 20 MB)`, statSync(f).size < 20 * 1024 * 1024, statSync(f).size)

/** An MP4's length in seconds, from its movie header (moov/mvhd), with no
 *  ffprobe: the build machine has none. +faststart puts moov at the front. */
function mp4Seconds(file: string): number | null {
  const fd = openSync(file, 'r'), size = statSync(file).size
  const at = (pos: number, n: number) => { const b = Buffer.alloc(n); readSync(fd, b, 0, n, pos); return b }
  try {
    const scan = (start: number, end: number, want: string): [number, number] | null => {
      let p = start
      while (p + 8 <= end) {
        const h = at(p, 16)
        let len = h.readUInt32BE(0), head = 8
        if (len === 1) { len = Number(h.readBigUInt64BE(8)); head = 16 } else if (len === 0) len = end - p
        if (len < head) return null
        if (h.toString('latin1', 4, 8) === want) return [p + head, p + len]
        p += len
      }
      return null
    }
    const moov = scan(0, size, 'moov'); if (!moov) return null
    const mvhd = scan(moov[0], moov[1], 'mvhd'); if (!mvhd) return null
    const b = at(mvhd[0], 32), v1 = b[0] === 1
    const scale = v1 ? b.readUInt32BE(20) : b.readUInt32BE(12)
    const dur = v1 ? Number(b.readBigUInt64BE(24)) : b.readUInt32BE(16)
    return scale ? dur / scale : null
  } finally { closeSync(fd) }
}

const H = read(`${DIR}/video.html`)
const R = read(`${DIR}/render.cjs`)
const body = H.slice(H.indexOf('<body>'), H.indexOf('<script>'))
const script = H.slice(H.indexOf('<script>'))
// The first take's captions on its own clock, and the added lines (INS), each
// on its own clock from its cut: put together on the spliced voice's clock
// exactly as the page does (sh, at).
const subsBlock = script.slice(script.indexOf('const SUBS1 = ['), script.indexOf(']\n', script.indexOf('const SUBS1 = [')))
const SUBS1 = [...subsBlock.matchAll(/\[(\d+(?:\.\d+)?), (\d+(?:\.\d+)?), '([^']*)'\]/g)].map((m) => ({ a: Number(m[1]), b: Number(m[2]), text: m[3] }))
type Ins = { id: string; cut: number; len: number; subs: [number, number, string][]; t: Record<string, number | number[]> }
const insBlock = script.slice(script.indexOf('const INS = ['), script.indexOf(']\n', script.indexOf('const INS = [')) + 1)
const INS: Ins[] = [...insBlock.matchAll(/^\s+(\{"id".*\}),$/gm)].map((m) => JSON.parse(m[1]))
// The spans taken out of the first take (CUTS), on its clock.
const cutsM = script.match(/const CUTS = (\[\[[^\n]*\]\])/)
const CUTS: Array<[number, number]> = cutsM ? JSON.parse(cutsM[1]) : []
const gone = (x: number) => CUTS.reduce((n, [a, b]) => n + Math.max(0, Math.min(x, b) - a), 0)
const before = (x: number) => INS.filter((k) => k.cut <= x).reduce((n, k) => n + k.len, 0)
const sh = (x: number) => x + before(x) - gone(x)
const at = (k: Ins, x: number) => k.cut - gone(k.cut) + before(k.cut - 1e-6) + x
const shEnd = (a: number, b: number) => { const k = INS.find((q) => q.cut > a && q.cut <= b); return k ? at(k, 0) : sh(b) }
const SUBS = [...SUBS1.map((s) => ({ a: sh(s.a), b: shEnd(s.a, s.b), text: s.text })), ...INS.flatMap((k) => k.subs.map((s) => ({ a: at(k, s[0]), b: at(k, s[1]), text: s[2] })))].sort((p, q) => p.a - q.a)
const said = SUBS.map((s) => s.text).join(' ')
const num = (re: RegExp) => { const m = script.match(re); return m ? Number(m[1]) : NaN }
const OFF = num(/const OFF = ([\d.]+)/), END = num(/const END = ([\d.]+)/), POSTER = num(/const POSTER = ([\d.]+)/)
const last = SUBS.length ? SUBS[SUBS.length - 1].b : NaN
const lastFirstTake = SUBS1.length ? SUBS1[SUBS1.length - 1].b : NaN

// ── the length: the voice, 0.5 s in, then the last card held ────────────────
check('the picture starts 0.5 s before the voice', OFF === 0.5 && /adelay=500\|500/.test(R), OFF)
check('END is the last word (plus the 0.5 s offset) and a few seconds of music on the last card', last + OFF + 2 <= END && END <= last + OFF + 5, { last, END })
for (const f of VIDEOS.filter((x) => x.endsWith('.mp4') && existsSync(x))) {
  const d = mp4Seconds(f)
  check(`${f} runs as long as the page draws (END ${END} s, within 0.2 s)`, d !== null && Math.abs(d - END) <= 0.2, d)
}
// voice.mp3 is 128 kbps: its length from its size, near enough to its last word.
if (existsSync(`${DIR}/voice.mp3`)) { const secs = statSync(`${DIR}/voice.mp3`).size / 16000; check('voice.mp3 is the take the captions are timed to (about as long as its last word)', Math.abs(secs - lastFirstTake) < 2, { secs, lastFirstTake }) }
// THE SPLICE: four lines, each into the middle of one of the first take's pauses, the page's clock and the splice agreeing to the millisecond.
type Cut = { id: string; cut: number; pre: number; gap: number; post: number; segs: Array<[number, number, string?, number?]> }
const SP: { voice: string; adds: string; gain_db: number; pause: number; inserts: Cut[]; removes?: Array<[number, number]> } = existsSync(`${DIR}/splice.json`) ? JSON.parse(read(`${DIR}/splice.json`)) : { voice: '', adds: '', gain_db: NaN, pause: NaN, inserts: [] }
const addsSecs = existsSync(`${DIR}/voice-adds.mp3`) ? statSync(`${DIR}/voice-adds.mp3`).size / 16000 : NaN
check('five added lines, A, B, D, E and P (the Instagram line was dropped, the Video Builder’s line with its overlays on 2026-12-16, and P is the $99 ending of 2026-12-17)', INS.map((k) => k.id).join() === 'A,B,D,E,P' && SP.inserts.map((k) => k.id).join() === 'A,B,D,E,P', INS.map((k) => k.id))
check('the two lines said again come from the approved take, at its own loudness (the same -18.8 LUFS as the first take)', JSON.stringify(SP.inserts.find((c) => c.id === 'B')?.segs[0]) === JSON.stringify([0, 5.95, 'voice-prices.mp3', 0]) && JSON.stringify(SP.inserts.find((c) => c.id === 'P')?.segs) === JSON.stringify([[6.16, 11.25, 'voice-prices.mp3', 0]]))
check('the page and the splice put each line at the same cut, the same length', SP.inserts.every((c, i) => INS[i] && INS[i].cut === c.cut && Math.abs(INS[i].len - (c.pre + c.segs.reduce((n, [a, b]) => n + b - a, 0) + c.gap * (c.segs.length - 1) + c.post)) < 0.002), INS.map((k) => k.len))
const takeSecs = (f?: string) => (!f ? addsSecs : existsSync(`${DIR}/${f}`) ? statSync(`${DIR}/${f}`).size / 16000 : NaN)
const fromAdds = SP.inserts.flatMap((c) => c.segs.filter((g) => !g[2]))
check('each line cut from its take, inside it, the adds in order', SP.voice === 'voice.mp3' && SP.adds === 'voice-adds.mp3' && SP.inserts.every((c) => c.segs.every(([a, b, f]) => a >= 0 && b > a && b <= takeSecs(f) + 0.5)) && fromAdds.every((g, i) => i === 0 || g[0] >= fromAdds[i - 1][1]), addsSecs)
// THE CUT (2026-12-16): the Review Editor's sentence out of the first take, the page and the splice agreeing,
// each end inside the pause between two kept lines (the transcriber hears each word about 0.15 to 0.3 s late).
// THE PRICE ENDING AND THE BLOG LINE (2026-12-17): two more spans, each ending or starting on the cut of the line said in its place.
check('the page and the splice take out the same spans of the first take', JSON.stringify(CUTS) === JSON.stringify(SP.removes || []) && JSON.stringify(CUTS) === JSON.stringify([[16.83, 23.81], [32.87, 38.83], [51.29, 62.34]]), { page: CUTS, splice: SP.removes })
check('the line said again sits where the old one was: the blog line at the cut its span ends on (B), the price at the cut its span starts on (P)', SP.inserts.find((c) => c.id === 'B')?.cut === 38.83 && SP.inserts.find((c) => c.id === 'P')?.cut === 51.29 && /a span ending on a cut puts the insert in place/.test(read(`${DIR}/splice.cjs`)) && /if \(b === Infinity \|\| b - from > 1e-6\) pieces\.push/.test(read(`${DIR}/splice.cjs`)))
check('each span taken out lies between two kept lines, in the pauses either side, and holds no added line', CUTS.every(([a, b]) => b > a && SUBS1.some((s, i) => i + 1 < SUBS1.length && s.b - 0.35 <= a && a <= s.b && SUBS1[i + 1].a >= b && SUBS1[i + 1].a - 0.35 <= b) && !INS.some((k) => k.cut > a && k.cut < b)), CUTS)
check('splice.cjs leaves the removed spans out, cut inside the pauses, and refuses one that holds an insert', /spec\.removes/.test(read(`${DIR}/splice.cjs`)) && /holds insert/.test(read(`${DIR}/splice.cjs`)) && /afade=t=out:st=\$\{r3\(y - x - 0\.005\)\}:d=0\.005/.test(read(`${DIR}/splice.cjs`)))
check('each cut in a pause of the first take, between the words either side of it', SP.inserts.every((c) => SUBS1.some((s, i) => i + 1 < SUBS1.length && s.b <= c.cut + 0.2 && SUBS1[i + 1].a >= c.cut - 0.2 && SUBS1[i + 1].a > s.b)))
check('natural pauses around each line, at the first take’s loudness', SP.pause >= 0.4 && SP.pause <= 0.8 && SP.inserts.every((c) => c.pre > 0 && c.post > 0) && Math.abs(SP.gain_db) <= 3, { pause: SP.pause, gain: SP.gain_db })
check('render.cjs splices the voice (lossless) before mixing it', /splice\.cjs/.test(R) && /voice-full-\$\{shape\}\.wav/.test(R) && /'pcm_s16le'/.test(read(`${DIR}/splice.cjs`)) && /one approved generation/.test(R) && /2026-12-08/.test(R) && /2026-12-16/.test(R) && /2026-12-17/.test(R) && /voice-prices\.mp3/.test(R))
check('the poster is the last card, after the last word and before the end', POSTER > last + OFF && POSTER < END && /-ss', String\(poster\)/.test(R), POSTER)
check('in Seb’s own ElevenLabs voice, timed by its transcriber', /ElevenLabs "Seb"/.test(H) && /ElevenLabs "Seb"/.test(R) && /transcriber/.test(R))

// ── the sound, mixed as the TRYBE tour's ────────────────────────────────────
check('the TRYBE tour’s music bed, at -17 dB, ducked under the voice, faded in 1.2 s and out 3 s, the mix at -16 LUFS', /'trybe-tour', 'music\.mp3'/.test(R) && /volume=-17dB/.test(R) && /sidechaincompress=threshold=0\.05:ratio=3/.test(R) && /afade=t=in:st=0:d=1\.2/.test(R) && /afade=t=out:st=\$\{end - 3\}:d=3/.test(R) && /loudnorm=I=-16:TP=-1\.5:LRA=11/.test(R))
check('H.264 yuv420p, AAC 128k, +faststart', /'-c:v', 'libx264'/.test(R) && /'-pix_fmt', 'yuv420p'/.test(R) && /'-c:a', 'aac', '-b:a', '128k'/.test(R) && /'-movflags', '\+faststart'/.test(R))

// ── the captions: what the voice says, word for word ────────────────────────
// The takes as ElevenLabs' transcriber heard them (voice-prices.mp3: the words
// it was given, as its own alignment timed them), the added lines where they
// were spliced in. The captions write TRYBE as TRYBE and SCOUT as SCOUT (the
// voice says them as words) and the numbers as numbers.
const SPOKEN = 'Making money with affiliate videos means doing ten jobs at once. MVP Affiliate does them for you, in your own voice. Start by finding what to film: search the whole Amazon catalogue, and Deal Radar shows you real deals, checked against price history. And your Levanta, PartnerBoost, Walmart and Wayward campaigns sit right beside them. Film it once. Then drop it in. MVP sends it to YouTube with the title, description and thumbnail done, to your Amazon storefront, and cuts Shorts and Reels from it. Your videos also become blog posts in your real voice, on a site you own, built to rank. Your blog can earn from ads and your own affiliate banners too. And it posts to nine social networks, each with your link. And Meta Hub sets up the Facebook Groups and Page that actually sell, with Scout filling in every Group post. Passport links send every shopper to their own Amazon store, with no click fees. When a product you reviewed goes on sale, MVP tells you and updates your pinned comment. Brand deals on Tribe? Tribe MVP Free costs nothing. MVP Pro is ninety-nine a month, and the monthly plan starts with seven days free. Start your free week today.'
const asSpoken = said.replace(/TRYBE/g, 'Tribe').replace(/SCOUT/g, 'Scout').replace(`$${PRO_99.month}`, 'ninety-nine').replace(`${FREE_WEEK_DAYS} days`, 'seven days')
check('the captions say exactly what the voice says', asSpoken === SPOKEN, asSpoken)
check('the captions run in order, each on its words', SUBS.length > 25 && SUBS.every((s, i) => s.b > s.a && (i === 0 || s.a >= SUBS[i - 1].b)), SUBS.length)
check('captions with no dash and no year', !DASH.test(said) && !YEAR.test(said), said.match(DASH) || said.match(YEAR))
check('the added lines say only what was approved', said.includes('And your Levanta, PartnerBoost, Walmart and Wayward campaigns sit right beside them.') && said.includes('Your blog can earn from ads and your own affiliate banners too.') && said.includes('And Meta Hub sets up the Facebook Groups and Page that actually sell, with SCOUT filling in every Group post.') && said.includes('When a product you reviewed goes on sale, MVP tells you and updates your pinned comment.') && said.includes('Your videos also become blog posts in your real voice, on a site you own, built to rank.') && said.includes(`MVP Pro is $${PRO_99.month} a month, and the monthly plan starts with ${FREE_WEEK_DAYS} days free.`))
// Pro writes 20 new posts a month (lib/tier PRO_99_CAPS), so the tour no longer says every video becomes one.
check('no "every video" blog promise', !/Every video also becomes a blog post/i.test(said + body))
// VIDEO EDITING IS OFF (lib/video-editing): the tour neither says nor shows MVP editing a member's clips. Comments aside.
const code = script.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '')
check('no video editing said or shown: no Review Editor, Video Builder, B-roll, looks or overlays, and no Edit job', !/Review Editor|Video Builder|B-roll|finished brand videos|Pick a look|call to action|MVPKit|kit\.js|LOOKS/i.test(said + body + code + H.slice(0, H.indexOf('<body>')).replace(/<!--[\s\S]*?-->/g, '')) && !/'Edit'/.test(code) && VIDEO_EDITING_OFF)
check('still ten jobs, as the voice says, Brand deals in place of Edit', (code.match(/const JOBS = \[([^\]]*)\]/)?.[1].split(',').length ?? 0) === 10 && /'Brand deals'\]/.test(code) && said.includes('means doing ten jobs at once.'))
check('cutting Shorts and Reels stays (Clip Factory is not editing)', said.includes('and cuts Shorts and Reels from it.') && body.includes('Shorts and Reels'))
check('no Instagram comment line, said or shown (Seb dropped it)', !/Instagram Reel|Instagram DM|Comment to DM|comments your keyword/i.test(said + H))
check('TRYBE written as TRYBE on screen, though the voice says it as a word', !/Tribe/.test(said + body) && /Brand deals on TRYBE\?/.test(said))

// ── what is on screen: no dash, no year ─────────────────────────────────────
const onScreen = [body, ...[...script.matchAll(/const (JOBS|FILTERS|RESULTS|NETS|ROUTES|TRYBE_LIST|PARTNERS|GROUPS) = (\[[^\n]*\])/g)].map((m) => m[2])].join('\n')
const visible = onScreen.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;|&#\d+;/g, ' ')
check('nothing on screen has a dash', !DASH.test(visible), visible.match(DASH))
check('nothing on screen has a year', !YEAR.test(visible) && !YEAR.test(script.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '')), visible.match(YEAR))

// ── the prices and dates, read from where the site reads them ───────────────
check('the CLAUDE.md facts: Pro $99 a month, live, the March 15 rise cancelled, 7 days free', PRO_99.month === 99 && PRO_99_LIVE && PRICE_RISE_CANCELLED && FREE_WEEK_DAYS === 7)
check('says Pro’s price and the free week as lib/price-schedule and lib/guarantee have them', said.includes(`MVP Pro is $${PRO_99.month} a month,`) && said.includes(`and the monthly plan starts with ${FREE_WEEK_DAYS} days free.`))
// The rise is cancelled: nothing said or shown may announce it, count down to it, or lock a price against it.
check('no price rise announced: no March 15, no $299, no $199, no price lock', !/March|\$299|\$199|keep your price|for as long as you stay|Join before|new members pay/i.test(said + visible), (said + visible).match(/March|\$299|\$199|keep your price|for as long as you stay|Join before|new members pay/i))
check('the offer on screen: Pro at $99/month, 7 days free on the monthly plan, nothing until day 8', body.includes(`>$${PRO_99.month}</span>`) && body.includes('/month</span>') && body.includes(`>${FREE_WEEK_DAYS} days free</div>`) && body.includes('>on the monthly plan</div>') && body.includes(`Nothing charged until day ${FREE_WEEK_DAYS + 1}`) && body.includes('Cancel before and you pay nothing') && !/id="oLock"|id="olNew"|id="olKeep"/.test(body + script))
check('ends on the free week and where to go', body.includes('Start your <span class="g">free week.</span>') && body.includes(`MVP Pro: ${FREE_WEEK_DAYS} days free on the monthly plan, then $${PRO_99.month} a month`) && body.includes(`Cancel before day ${FREE_WEEK_DAYS + 1} and pay nothing`) && />mvpaffiliate\.io</.test(body))
check('every dollar figure on screen is a made-up product price or Pro’s price', [...visible.matchAll(/\$(\d[\d,]*)/g)].every((m) => ['179', '149', '139', '99', '69', '200'].includes(m[1])), [...visible.matchAll(/\$(\d[\d,]*)/g)].map((m) => m[1]))
check('the old prices are only history now', PRICES_BEFORE.pro.month === 199 && NEW_MEMBER_PRICES.pro.month === 299)

// ── the plans as they are ───────────────────────────────────────────────────
const offer = body.slice(body.indexOf('<section class="scene" id="s8">'))
check('TRYBE MVP Free is its own free part, never a plan beside Pro on the offer', /TRYBE MVP Free/.test(body) && !/TRYBE/.test(offer) && said.includes('TRYBE MVP Free costs nothing.'))
check('no Amazon, Creator or Studio plan, and no other free plan', !/(Amazon|Creator|Studio) plan|\bCreator\b|\bStudio\b|free plan/i.test(visible + said))

// ── no real people or brands, links that say where they go ──────────────────
check('no image, so no creator’s face or video', !/<img|background-image|url\(/i.test(H.slice(H.indexOf('<body>'))))
check('no real product brand', !/\b(Dyson|Shark|Ninja|Bissell|Cosori|Instant ?Pot|Philips|Samsung|Apple|Anker|iRobot|Roomba|Tineco|Levoit|Hoover|Black ?\+? ?Decker|Gourmia|Chefman|KitchenAid|Eufy|Roborock|Breville|Cuisinart|Keurig)\b/i.test(H))
check('generic products only, said to be examples', /Cordless stick vacuum/.test(script) && /Air fryer, 6 quart/.test(body) && /<div class="note" id="note">Example products and prices, for illustration<\/div>/.test(body))
check('the example note leaves as the offer comes, so Pro’s real prices are never called examples', /\$\('note'\)\.style\.opacity = 1 - eo\(prog\(t, SC\('s8'\)\[1\] - \.2, SC\('s8'\)\[1\] \+ \.2\)\)/.test(script))
check('the Passport link says it goes to Amazon, and no bare "Buy now"', />See it on Amazon</.test(body) && /Goes to Amazon/.test(body) && /\['Shopper in the US', 'Amazon US', 'amazon\.com'\]/.test(script) && !/buy now|click here|shop now/i.test(visible))
check('the nine networks the main page names, each with your link (YouTube is in the drop scene, not one of the nine)', script.includes("const NETS = ['Facebook', 'Instagram', 'X', 'LinkedIn', 'Threads', 'Bluesky', 'Telegram', 'Pinterest', 'TikTok']") && /with your link/.test(script) && said.includes('And it posts to nine social networks,'))
check('the storefront says US storefronts', />US storefronts</.test(body))
const sceneIds = (body.match(/<section class="scene" id="(s\w)">/g) || []).map((x) => x.replace(/.*id="(s\w)".*/, '$1'))
check('a scene for each job and each added line: ten jobs, find (with the partner campaigns), drop, blog and socials, Meta Hub, Passport, sale alerts, TRYBE, Pro, the last card; none for the Review Editor or the Video Builder', sceneIds.join() === 's1,s2,s4,s5,sD,s6,sE,s7,s8,s9' && /const SCENES = \[\['s1', 0, w\(7\.8\)\], \['s2', w\(7\.8\), w\(15\.74\)\], \['s4', w\(15\.74\), aw\('B', 0\)\], \['s5', aw\('B', 0\)/.test(script) && /\['s7', w\(47\.4\), aw\('P', TI\('P'\)\.p0 - \.12\)\], \['s8', aw\('P', TI\('P'\)\.p0 - \.12\), w\(62\.54\)\]/.test(script), sceneIds)
// A moment inside a span taken out sits at its cut, so the blog chips and the offer are timed on B's and P's own clocks.
check('the blog chips come in on their words, and the offer on P’s', /\['voice', 'own', 'rank'\]\.forEach\(\(k, i\) => popIn\(\$\('bc' \+ i\), t, aw\('B', TI\('B'\)\[k\]\)\)\)/.test(script) && !/w\((3[3-8]|5[2-9]|6[01])\.\d+\)/.test(code), code.match(/w\((3[3-8]|5[2-9]|6[01])\.\d+\)/g))
check('"Film it once." opens the drop scene on its empty drop zone, and the video drops in on "Then drop it in."', /const dz = pop\(t, SC\('s4'\)\[1\] \+ \.1, \.4, 20\)/.test(script) && /eo\(prog\(t, w\(24\.45\), w\(25\.0\)\)\)/.test(script))
check('the added lines on screen, as they are', script.includes("const PARTNERS = ['Levanta', 'PartnerBoost', 'Walmart', 'Wayward']") && body.includes('With your own partner accounts') && body.includes('Right beside your Amazon finds') && body.includes('<b>Ads on your blog</b>') && body.includes('<b>Your affiliate banners</b>') && body.includes('Your Facebook Page') && body.includes('Filled in by SCOUT') && body.includes('SCOUT fills it, you press Post') && body.includes('On sale now') && body.includes('Pinned comment updated'))
check('the updated pinned comment’s link says it goes to Amazon', /<div id="pin"[\s\S]{0,600}See it on Amazon/.test(body))

if (failures.length) { console.error(`mvp tour: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log(`mvp tour: ${END} s in Seb’s voice, captions word for word, Pro at $${PRO_99.month} with ${FREE_WEEK_DAYS} days free read from the price schedule, no rise announced, made-up products said as such`)
