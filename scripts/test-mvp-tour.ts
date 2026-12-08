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
// Checks that the videos are there and as long as the page that draws them,
// that the captions say exactly what the voice says, with no dash and no
// year, that every price and date on it is read from lib/price-schedule and
// lib/guarantee, and that it shows no real creator, face or brand.

import { readFileSync, statSync, existsSync, openSync, readSync, closeSync } from 'node:fs'
import { PRICE_CHANGE_DAY, PRICES_BEFORE, NEW_MEMBER_PRICES } from '../lib/price-schedule'
import { FREE_WEEK_DAYS } from '../lib/guarantee'
import { PAID_VIDEOS_MONTHLY } from '../lib/trybe-plan'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[–—]|\s-\s|\s--\s/
const YEAR = /\b(19|20)\d\d\b/

const DIR = 'scripts/mvp-tour'
const VIDEOS = ['wide.mp4', 'tall.mp4', 'wide.jpg', 'tall.jpg'].map((f) => `public/videos/mvp-tour-${f}`)
for (const f of [...VIDEOS, `${DIR}/video.html`, `${DIR}/render.cjs`, `${DIR}/stills.cjs`, `${DIR}/splice.cjs`, `${DIR}/splice.json`, `${DIR}/voice.mp3`, `${DIR}/voice-adds.mp3`, `${DIR}/voice-overlays.mp3`, 'scripts/trybe-tour/music.mp3']) check(`${f} is there`, existsSync(f))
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
const before = (x: number) => INS.filter((k) => k.cut <= x).reduce((n, k) => n + k.len, 0)
const sh = (x: number) => x + before(x)
const at = (k: Ins, x: number) => k.cut + before(k.cut - 1e-6) + x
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
// THE SPLICE: five lines, each into the middle of one of the first take's pauses, the page's clock and the splice agreeing to the millisecond.
type Cut = { id: string; cut: number; pre: number; gap: number; post: number; segs: Array<[number, number, string?, number?]> }
const SP: { voice: string; adds: string; gain_db: number; pause: number; inserts: Cut[] } = existsSync(`${DIR}/splice.json`) ? JSON.parse(read(`${DIR}/splice.json`)) : { voice: '', adds: '', gain_db: NaN, pause: NaN, inserts: [] }
const addsSecs = existsSync(`${DIR}/voice-adds.mp3`) ? statSync(`${DIR}/voice-adds.mp3`).size / 16000 : NaN
check('five added lines, A, B, D, E and F (the Instagram line was dropped)', INS.map((k) => k.id).join() === 'A,B,D,E,F' && SP.inserts.map((k) => k.id).join() === 'A,B,D,E,F', INS.map((k) => k.id))
check('the page and the splice put each line at the same cut, the same length', SP.inserts.every((c, i) => INS[i] && INS[i].cut === c.cut && Math.abs(INS[i].len - (c.pre + c.segs.reduce((n, [a, b]) => n + b - a, 0) + c.gap * (c.segs.length - 1) + c.post)) < 0.002), INS.map((k) => k.len))
const takeSecs = (f?: string) => (!f ? addsSecs : existsSync(`${DIR}/${f}`) ? statSync(`${DIR}/${f}`).size / 16000 : NaN)
const fromAdds = SP.inserts.flatMap((c) => c.segs.filter((g) => !g[2]))
check('each line cut from its take, inside it, the adds in order', SP.voice === 'voice.mp3' && SP.adds === 'voice-adds.mp3' && SP.inserts.every((c) => c.segs.every(([a, b, f]) => a >= 0 && b > a && b <= takeSecs(f) + 0.5)) && fromAdds.every((g, i) => i === 0 || g[0] >= fromAdds[i - 1][1]), addsSecs)
// THE OVERLAYS LINE (Seb, 2026-12-08: "add overlays to sales tour"): voiced on its own, and said right after the Video Builder's line, in the same pause.
const F = SP.inserts.find((c) => c.id === 'F')
check('the overlays line follows the Video Builder’s, from its own take, about half a second after it, at the first take’s loudness', !!F && F.segs.length === 2 && F.segs[1][2] === 'voice-overlays.mp3' && Math.abs(Number(F.segs[1][3])) <= 3 && F.gap >= 0.3 && F.gap <= 0.7, F)
check('each cut in a pause of the first take, between the words either side of it', SP.inserts.every((c) => SUBS1.some((s, i) => i + 1 < SUBS1.length && s.b <= c.cut + 0.2 && SUBS1[i + 1].a >= c.cut - 0.2 && SUBS1[i + 1].a > s.b)))
check('natural pauses around each line, at the first take’s loudness', SP.pause >= 0.4 && SP.pause <= 0.8 && SP.inserts.every((c) => c.pre > 0 && c.post > 0) && Math.abs(SP.gain_db) <= 3, { pause: SP.pause, gain: SP.gain_db })
check('render.cjs splices the voice (lossless) before mixing it', /splice\.cjs/.test(R) && /voice-full-\$\{shape\}\.wav/.test(R) && /'pcm_s16le'/.test(read(`${DIR}/splice.cjs`)) && /one approved generation/.test(R) && /2026-12-08/.test(R))
check('the poster is the last card, after the last word and before the end', POSTER > last + OFF && POSTER < END && /-ss', String\(poster\)/.test(R), POSTER)
check('in Seb’s own ElevenLabs voice, timed by its transcriber', /ElevenLabs "Seb"/.test(H) && /ElevenLabs "Seb"/.test(R) && /transcriber/.test(R))

// ── the sound, mixed as the TRYBE tour's ────────────────────────────────────
check('the TRYBE tour’s music bed, at -17 dB, ducked under the voice, faded in 1.2 s and out 3 s, the mix at -16 LUFS', /'trybe-tour', 'music\.mp3'/.test(R) && /volume=-17dB/.test(R) && /sidechaincompress=threshold=0\.05:ratio=3/.test(R) && /afade=t=in:st=0:d=1\.2/.test(R) && /afade=t=out:st=\$\{end - 3\}:d=3/.test(R) && /loudnorm=I=-16:TP=-1\.5:LRA=11/.test(R))
check('H.264 yuv420p, AAC 128k, +faststart', /'-c:v', 'libx264'/.test(R) && /'-pix_fmt', 'yuv420p'/.test(R) && /'-c:a', 'aac', '-b:a', '128k'/.test(R) && /'-movflags', '\+faststart'/.test(R))

// ── the captions: what the voice says, word for word ────────────────────────
// Both takes as ElevenLabs' transcriber heard them, the added lines where they
// were spliced in. The captions write TRYBE as TRYBE and SCOUT as SCOUT (the
// voice says them as words) and the numbers as numbers.
const SPOKEN = 'Making money with affiliate videos means doing ten jobs at once. MVP Affiliate does them for you, in your own voice. Start by finding what to film: search the whole Amazon catalogue, and Deal Radar shows you real deals, checked against price history. And your Levanta, PartnerBoost, Walmart and Wayward campaigns sit right beside them. Film it once. Hand MVP your take and your B-roll, and the Review Editor cuts a finished video, with titles, captions and your logo. Then drop it in. MVP sends it to YouTube with the title, description and thumbnail done, to your Amazon storefront, and cuts Shorts and Reels from it. Every video also becomes a blog post in your real voice, on a site you own, built to rank. Your blog can earn from ads and your own affiliate banners too. And it posts to nine social networks, each with your link. And Meta Hub sets up the Facebook Groups and Page that actually sell, with Scout filling in every Group post. Passport links send every shopper to their own Amazon store, with no click fees. When a product you reviewed goes on sale, MVP tells you and updates your pinned comment. Brand deals on Tribe? Tribe MVP Free costs nothing. And Pro includes the Video Builder: up to two hundred fifty finished brand videos a month. Pick a look, and it adds titles, an arrow at your product and a flashing call to action. MVP Pro is one ninety-nine a month, and the monthly plan starts with seven days free. From March fifteenth, new members pay two ninety-nine. Join before, and you keep your price for as long as you stay. Start your free week today.'
const asSpoken = said.replace(/TRYBE/g, 'Tribe').replace(/SCOUT/g, 'Scout').replace(`up to ${PAID_VIDEOS_MONTHLY} `, 'up to two hundred fifty ').replace(`$${PRICES_BEFORE.pro.month}`, 'one ninety-nine').replace(`$${NEW_MEMBER_PRICES.pro.month}`, 'two ninety-nine').replace(`${FREE_WEEK_DAYS} days`, 'seven days').replace(PRICE_CHANGE_DAY, 'March fifteenth')
check('the captions say exactly what the voice says', asSpoken === SPOKEN, asSpoken)
check('the captions run in order, each on its words', SUBS.length > 25 && SUBS.every((s, i) => s.b > s.a && (i === 0 || s.a >= SUBS[i - 1].b)), SUBS.length)
check('captions with no dash and no year', !DASH.test(said) && !YEAR.test(said), said.match(DASH) || said.match(YEAR))
check('the added lines say only what was approved, the Video Builder’s number read from lib/trybe-plan', said.includes('And your Levanta, PartnerBoost, Walmart and Wayward campaigns sit right beside them.') && said.includes('Your blog can earn from ads and your own affiliate banners too.') && said.includes('And Meta Hub sets up the Facebook Groups and Page that actually sell, with SCOUT filling in every Group post.') && said.includes('When a product you reviewed goes on sale, MVP tells you and updates your pinned comment.') && said.includes(`And Pro includes the Video Builder: up to ${PAID_VIDEOS_MONTHLY} finished brand videos a month.`) && said.includes('Pick a look, and it adds titles, an arrow at your product and a flashing call to action.') && PAID_VIDEOS_MONTHLY === 250)
check('no Instagram comment line, said or shown (Seb dropped it)', !/Instagram Reel|Instagram DM|Comment to DM|comments your keyword/i.test(said + H))
check('TRYBE written as TRYBE on screen, though the voice says it as a word', !/Tribe/.test(said + body) && /Brand deals on TRYBE\?/.test(said))

// ── what is on screen: no dash, no year ─────────────────────────────────────
const onScreen = [body, ...[...script.matchAll(/const (JOBS|FILTERS|RESULTS|NETS|ROUTES|TRYBE_LIST|PARTNERS|GROUPS) = (\[[^\n]*\])/g)].map((m) => m[2])].join('\n')
const visible = onScreen.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;|&#\d+;/g, ' ')
check('nothing on screen has a dash', !DASH.test(visible), visible.match(DASH))
check('nothing on screen has a year', !YEAR.test(visible) && !YEAR.test(script.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '')), visible.match(YEAR))

// ── the prices and dates, read from where the site reads them ───────────────
check('the CLAUDE.md facts: Pro $199 a month before March 15, $299 for new members after', PRICES_BEFORE.pro.month === 199 && NEW_MEMBER_PRICES.pro.month === 299 && PRICE_CHANGE_DAY === 'March 15' && FREE_WEEK_DAYS === 7)
check('says Pro’s price, the free week and the date as lib/price-schedule and lib/guarantee have them', said.includes(`MVP Pro is $${PRICES_BEFORE.pro.month} a month,`) && said.includes(`and the monthly plan starts with ${FREE_WEEK_DAYS} days free.`) && said.includes(`From ${PRICE_CHANGE_DAY}, new members pay $${NEW_MEMBER_PRICES.pro.month}.`) && said.includes('Join before, and you keep your price') && said.includes('for as long as you stay.'))
check('the offer on screen: Pro at $199/month, 7 days free on the monthly plan, nothing until day 8, the lock', body.includes(`>$${PRICES_BEFORE.pro.month}</span>`) && body.includes('/month</span>') && body.includes(`>${FREE_WEEK_DAYS} days free</div>`) && body.includes('>on the monthly plan</div>') && body.includes(`Nothing charged until day ${FREE_WEEK_DAYS + 1}`) && body.includes('Cancel before and you pay nothing') && body.includes(`>From ${PRICE_CHANGE_DAY}</div>`) && body.includes(`$${NEW_MEMBER_PRICES.pro.month}/month for new members.`) && body.includes(`Join before and keep $${PRICES_BEFORE.pro.month} for as long as you stay.`))
check('ends on the free week and where to go', body.includes('Start your <span class="g">free week.</span>') && body.includes(`MVP Pro: ${FREE_WEEK_DAYS} days free on the monthly plan, then $${PRICES_BEFORE.pro.month} a month`) && body.includes(`Join before ${PRICE_CHANGE_DAY} and keep $${PRICES_BEFORE.pro.month}`) && />mvpaffiliate\.io</.test(body))
check('every dollar figure on screen is a made-up product price or one of Pro’s two prices', [...visible.matchAll(/\$(\d[\d,]*)/g)].every((m) => ['199', '299', '179', '149', '139', '99', '69', '200'].includes(m[1])), [...visible.matchAll(/\$(\d[\d,]*)/g)].map((m) => m[1]))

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
check('a scene for each job and each added line: ten jobs, find (with the partner campaigns), film, drop, blog and socials, Meta Hub, Passport, sale alerts, TRYBE, the Video Builder, its overlays, Pro, the last card', (body.match(/<section class="scene" id="s\w">/g) || []).length === 13 && ['sD', 'sE', 'sF', 'sG'].every((id) => body.includes(`<section class="scene" id="${id}">`)))
check('the overlays drawn by MVP’s own look kit, the file the video server draws members’ videos with, on their words; no sticker, as Story (the look picked) adds none', /<script src="\.\.\/\.\.\/ingest-service\/kit\/kit\.js"><\/script>/.test(H) && /window\.MVPKit\.frame\(plan, t - g\)/.test(script) && /style: 'arrow', text: 'This one'/.test(script) && /variant: 'flash', text: 'Tap the cart'/.test(script) && !/style: 'react'/.test(script) && body.includes('Pick a look.') && body.includes('It adds the rest.') && /const LOOKS = \['Auto', 'Clean', 'Story', 'Bold'\]/.test(script) && /class="fontwarm"/.test(body))
check('the added lines on screen, as they are', script.includes("const PARTNERS = ['Levanta', 'PartnerBoost', 'Walmart', 'Wayward']") && body.includes('With your own partner accounts') && body.includes('Right beside your Amazon finds') && body.includes('<b>Ads on your blog</b>') && body.includes('<b>Your affiliate banners</b>') && body.includes('Your Facebook Page') && body.includes('Filled in by SCOUT') && body.includes('SCOUT fills it, you press Post') && body.includes('On sale now') && body.includes('Pinned comment updated') && body.includes('Included in MVP Pro') && body.includes('finished brand videos a month'))
check('the updated pinned comment’s link says it goes to Amazon', /<div id="pin"[\s\S]{0,600}See it on Amazon/.test(body))

if (failures.length) { console.error(`mvp tour: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log(`mvp tour: ${END} s in Seb’s voice, captions word for word, Pro at $${PRICES_BEFORE.pro.month} with ${FREE_WEEK_DAYS} days free and the ${PRICE_CHANGE_DAY} lock read from the price schedule, made-up products said as such`)
