// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE AMAZON REQUEST (Seb, 2026-12-19: "what if coming from Match My Amazon
// ... the message that is sent is a different message ... we've produced
// content before for you over on Amazon. We're now on Tribe ... And then we
// would be able to select the videos ... maybe we can send the most popular
// video"). Held on the traps: the words are the member's, a video is linked
// only when Amazon ties it to the brand and shows it publicly, whatever the
// page sends, every link says Amazon, no amount ever goes in, the most watched
// video is the one ticked first, and every other brand keeps the usual request.
import { readFileSync, existsSync } from 'node:fs'
import { amazonAskText, amazonAskDefault, amazonVideoLines, productWords, topVideo, speaksAsWe, AMAZON_ASK_MAX_VIDEOS } from '../lib/amazon-request'
import { termsHit } from '../lib/trybe-outreach'

const fails: string[] = []
const check = (name: string, ok: boolean | undefined, got?: unknown) => { if (!ok) fails.push(got === undefined ? name : `${name}: ${typeof got === 'string' ? got : JSON.stringify(got)}`) }
const read = (f: string) => readFileSync(f, 'utf8')
const dash = /[\u2013\u2014]| - /

const V1 = { url: 'https://www.amazon.com/vdp/0abc123', product: 'Kitsch Hair Perfume for Women \u2013 Hair Spray & Body Mist \u2013 Oak & Amber, 50mL | Clean' }
const V2 = { url: 'https://www.amazon.com/vdp/0def456', product: 'Kitsch Hair Perfume for Women \u2013 Discovery Set' }
const V3 = { url: 'https://www.amazon.com/vdp/0ghi789', product: null }
const V4 = { url: 'https://www.amazon.com/vdp/0jkl012', product: 'Kitsch Satin Pillowcase' }

// ── The words MVP starts from ──
const weCore = 'Hi! We are a husband and wife team making videos for brands we love.'
const iCore = 'Hey! I make honest product videos and I would love to work with you.'
check('the starting words speak as the core message does', /^Hi \{brand\} team! We\u2019ve already made videos of your products for Amazon/.test(amazonAskDefault(weCore)) && /^Hi \{brand\} team! I\u2019ve already made videos of your products for Amazon/.test(amazonAskDefault(iCore)) && speaksAsWe(weCore) && !speaksAsWe(iCore))
check('the starting words say only what MVP knows (videos made for Amazon), never paid or partnered work', [weCore, iCore].every((c) => !/paid|sponsor|partnered|collaborat/i.test(amazonAskDefault(c))))
check('the starting words never talk pay, and carry no dash', [weCore, iCore].every((c) => termsHit(amazonAskDefault(c)) === null && !dash.test(amazonAskDefault(c))))

// ── The message MVP saves ──
const one = amazonAskText({ message: amazonAskDefault(weCore), brand: 'Kitsch', core: weCore, videos: [V1] })
check('the brand\u2019s name goes in and one video goes at the end, the sentence naming Amazon', /^Hi Kitsch team!/.test(one) && /\n\nHere is our video of your Hair Perfume for Women on Amazon: https:\/\/www\.amazon\.com\/vdp\/0abc123$/.test(one), one)
const three = amazonAskText({ message: 'Hey {brand}! I made these for you on Amazon.', brand: 'Kitsch', core: weCore, videos: [V1, V2, V3, V4] })
check('several videos are listed under a line naming Amazon, three at most, a nameless one as Video N', /My videos of your products on Amazon:\nHair Perfume for Women: https:\/\/www\.amazon\.com\/vdp\/0abc123\nHair Perfume for Women: https:\/\/www\.amazon\.com\/vdp\/0def456\nVideo 3: https:\/\/www\.amazon\.com\/vdp\/0ghi789$/.test(three) && !/0jkl012/.test(three) && AMAZON_ASK_MAX_VIDEOS === 3, three)
check('the lines speak as the message does ("I" here), over the core message', /My videos/.test(three) && !/Our videos/.test(three))
const spot = amazonAskText({ message: 'Hi {brand}!\n\n{videos}\n\nWould love to keep going here.', brand: 'Kitsch', core: iCore, videos: [V4] })
check('{videos} puts the videos where the member wants them', /^Hi Kitsch!\n\nHere is my video of your Satin Pillowcase on Amazon: https:\/\/www\.amazon\.com\/vdp\/0jkl012\n\nWould love to keep going here\.$/.test(spot), spot)
check('a link that is not an Amazon video page is never put in', !/evil/.test(amazonVideoLines({ videos: [{ url: 'https://evil.example/vdp/abc', product: 'x' }], brand: 'Kitsch', we: false })) && amazonVideoLines({ videos: [{ url: 'https://evil.example/x', product: 'x' }], brand: 'Kitsch', we: false }) === '')
check('no message, no request', amazonAskText({ message: '   ', brand: 'Kitsch', core: weCore, videos: [V1] }) === '')
check('a price in a product name never reaches the message', !/\$/.test(productWords('Kitsch Hair Brush $19.99 Value', 'Kitsch') || '') && productWords('BUBS Naturals Butter MCT Oil Powder Creamer | Coffee Creamer', 'BUBS Naturals') === 'Butter MCT Oil Powder Creamer')
check('a product name that stays long gives way to plain words', productWords('A'.repeat(80), 'Kitsch') === null && /your product on Amazon/.test(amazonVideoLines({ videos: [{ url: V1.url, product: 'A'.repeat(80) }], brand: 'Kitsch', we: false })))

// ── The video ticked first ──
const tv = [
  { aci: 'a', views: 104, publishedAt: '2025-11-25', url: 'u' },
  { aci: 'b', views: 7, publishedAt: '2025-12-17', url: 'u' },
  { aci: 'c', views: 5000, publishedAt: '2025-01-01', url: null },
]
check('the most watched public video is ticked first; one Amazon does not show is never picked', topVideo(tv) === 'a' && topVideo([]) === null)

// ── The server: only Amazon-tied public videos, never a guess ──
const R = read('app/api/labs/amazon-match/route.ts')
const post = R.slice(R.indexOf('export async function POST'))
check('POST checks the same door as the page does', /canUseTrybePreview\('amazon_match', me\?\.tier\)/.test(post))
check('pay talk is refused before anything is kept or written, naming the words', /const hits = termsHits\(message\)/.test(post) && post.indexOf('const hits = termsHits(message)') < post.indexOf("body.action === 'save_message'") && /termsHit\(text, \{ names:/.test(post))
check('the message is kept in migration 500\u2019s column, and a database without it says so', /upsert\(\{ user_id: ownerId, amazon_message: message \|\| null/.test(post) && /until migration 500 is in Supabase/.test(post))
check('each ticked video is checked on the server, whatever the page sends', /const checked = await amazonPickedVideos\(admin, ownerId/.test(post) && /if \(typeof got === 'string'\) \{ results\.push\(\{ brandId: r\.brand_id, ok: false, error: WHY\[got\]/.test(post))
check('every way a ticked video can fail says why, and the usual request is named where it helps', ['none_ticked', 'not_yours', 'not_public', 'not_tied', 'everyday_only', 'not_read'].every((k) => new RegExp(`${k}: \\(n\\) => \``).test(post)) && /Request partnership with your usual message instead/.test(post))
check('it writes only over a brand still waiting, never over one sent', /\.in\('status', \['new', 'drafted', 'failed', 'not_fit'\]\)/.test(post) && /r\.status === 'sent' \|\| r\.status === 'sending' \|\| r\.status === 'already'/.test(post))
check('the GET hands the page the kept message and whether it can be kept', /ask,/.test(R) && /kept: Object\.prototype\.hasOwnProperty\.call\(data, 'amazon_message'\)/.test(R))
check('route.ts exports only handlers and settings', (R.match(/^export /gm) || []).length === (R.match(/^export (const (runtime|dynamic|maxDuration)|async function (GET|POST))\b/gm) || []).length)

const F = read('lib/amazon-filmed.ts')
{
  const pv = F.slice(F.indexOf('export async function amazonPickedVideos'))
  check('a ticked video counts only if it is the member\u2019s, public, and its product is tied to the brand by Amazon as a sure match', /\.eq\('user_id', userId\)\.in\('aci', acis\)/.test(pv) && /filter\(\(p\) => p\.how === 'cc' \|\| p\.how === 'brand'\)/.test(pv) && /if \(m\.sureness !== 'sure'\) \{ out\.set\(b\.id, 'everyday_only'\)/.test(pv) && /if \(p && v\?\.url && !list\.some/.test(pv))
  check('a product with no name in the video list is checked by Amazon\u2019s brand for it, and Creator Connections reads what MVP kept first', /from\('epc_catalog'\)\.select\('asin, brand, title'\)\.in\('asin', asins\)/.test(pv) && /from\('cc_asin_brands'\)\.select\('asin, brands'\)\.in\('asin', asins\)/.test(pv) && /admin\.rpc\('cc_brands_for_asins', \{ p_asins: rest \}\)/.test(pv))
  check('the matcher is still loaded only when needed', /await import\('\.\/amazon-trybe-match'\)/.test(pv) && !/^import .*amazon-trybe-match/m.test(F))
}
check('the usual request\u2019s Amazon line is still the newest video', /sort\(\(a, b\) => b\.at\.localeCompare\(a\.at\)\)\[0\]/.test(F))

const M = existsSync('supabase/migrations/500_amazon_message.sql') ? read('supabase/migrations/500_amazon_message.sql') : ''
check('migration 500 adds the column safely', /alter table public\.trybe_outreach_settings add column if not exists amazon_message text;/.test(M) && /notify pgrst, 'reload schema'/.test(M) && /Safe to run twice/.test(M))

// ── The page ──
const P = read('components/labs/TrybeAmazonMatch.tsx')
check('a card can link only sure matches\u2019 Amazon-tied public videos', /if \(m\.sureness !== 'sure'\) return \[\]/.test(P) && /if \(p\.how !== 'cc' && p\.how !== 'brand'\) continue/.test(P) && /if \(v\?\.url && !out\.some/.test(P))
check('at least one video and at most three, each said when refused', /links at least one video/.test(P) && /picks\.length >= AMAZON_ASK_MAX_VIDEOS/.test(P))
check('the preview is the same words MVP saves', /preview: amazonAskText\(\{ message: askMsg, brand: m\.name, core, videos:/.test(P) && /Preview the message/.test(P))
check('every other brand says it gets the usual request, and why', /Gets your usual request: none of your videos of its products is public on Amazon/.test(P) && /Gets your usual request: it matched by its product/.test(P))
check('the page can turn the Amazon message off, and says nothing is sent until the member sends it', /Use it for Request partnership/.test(P) && /Nothing is sent until you send it from Ready to send/.test(P))
check('{brand} in page text is written as a JS string, never bare JSX', /\{'\{brand\}'\}/.test(P))

const O = read('components/labs/TrybeOutreach.tsx')
check('the write path sends the Amazon message only for brands given videos, the usual one for the rest', /async function draftAmazon\(/.test(O) && /fetch\('\/api\/labs\/amazon-match', \{ method: 'POST'/.test(O) && /const viaAmazon = ask \? ready\.filter\(\(id\) => id in ask\.videos\) : \[\]/.test(O) && /onWrite=\{\(ids, ask\) => draftPicked\(ids, ask\)\}/.test(O))
check('no user-facing dash in the new words', ![P.slice(P.indexOf('Your Amazon request'), P.indexOf('Your Amazon request') + 3000), post.slice(0, 6000)].some((t) => /[\u2013\u2014]/.test(t)))

// A BRAND'S NAME IS NEVER PAY TALK (Seb, 2026-12-19: "Hi Rush Charge team!" was refused for "charge":
// "some brands have in their name what we ban.. let's lift that ban").
{
  const rush = 'Hi Rush Charge team! We\u2019ve already made videos of your products for Amazon.\n\nHere is our video of your Universe 3 in 1 Portable Charger on Amazon: https://www.amazon.com/vdp/0da56daf5f8f4a2d902cdddd279bb8d8'
  check('without its name the brand trips the check, as before', termsHit(rush) != null)
  check('with its name the brand\u2019s own name is not pay talk', termsHit(rush, { names: ['Rush Charge'] }) === null)
  check('the name is skipped in any case and spacing', termsHit('Hi RUSH  charge team!', { names: ['Rush Charge'] }) === null)
  check('real pay talk is still caught beside the name', termsHit('Hi Rush Charge team! We charge $150 per video.', { names: ['Rush Charge'] }) != null)
  check('only the whole name is skipped, not the word on its own', termsHit('Hi Rush Charge team! What do you charge?', { names: ['Rush Charge'] }) != null)
  check('a name with dots or brackets is matched as written', termsHit('Hi Pay.Me (US) team!', { names: ['Pay.Me (US)'] }) === null && termsHit('Hi Pay Me (US) team!', { names: ['Pay.Me (US)'] }) != null)
  check('a product name in the message is skipped too', termsHit('My video of your Paid In Full Hoodie on Amazon', { names: ['Some Brand', 'Paid In Full Hoodie'] }) === null)
  const R2 = read('app/api/labs/amazon-match/route.ts')
  check('the Amazon request passes the brand and product names', /termsHit\(text, \{ names: \[r\.name, \.\.\.chosen\.map\(\(v\) => v\.product\)/.test(R2))
  const T2 = read('app/api/labs/trybe/route.ts')
  check('every request writer in the TRYBE route passes the names, none checks without them', (T2.match(/const named = \{ names: \[/g) || []).length === 4 && !/termsHit\(text\)|talksTerms\(text\)|talksTerms\(t\)/.test(T2))
  check('the upload note box passes the brand and its products', /termsHits\(text, \{ names: \[brandName, \.\.\.products\] \}\)/.test(read('components/labs/TrybeUploadTell.tsx')))
}

if (fails.length) { console.error(`amazon-request: ${fails.length} failed`); for (const f of fails) console.error(`  ${f}`); process.exit(1) }
console.log('amazon-request: the member\u2019s own Amazon message, Amazon-tied public videos only, the most watched first, never an amount')
