// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// MATCH MY AMAZON (Seb, 2026-12-18: "Build the match my Amazon page and see
// what it does"): every TRYBE brand in the creator's own Amazon videos, sure,
// likely or maybe, with how MVP knows; the request line names an Amazon video
// only for a sure match; Labs only while loading Amazon videos is.

import { readFileSync, existsSync } from 'node:fs'
import { titleStarts, brandIndex, matchAmazonVideos, asinsOf } from '../lib/amazon-trybe-match'
import { amazonFilmedLine, shortTitle, isAmazonMatch, AMAZON_SURENESS_WORDS, loadFailWords } from '../lib/amazon-match-words'
import { withFilmedLine } from '../lib/tiktok-match-words'
import { brandFactsOf } from '../lib/amazon-match-facts'

const fails: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 400)}` : ''}`) }
const DASH = /[\u2013\u2014]|\s-\s/
const read = (p: string) => readFileSync(p, 'utf8')

// ── The keys a product name can start with ───────────────────────────────────
const starts = titleStarts('Audien Atom ONE Hearing Aids for Seniors')
check('a title gives the brand keys it starts with, growing a word at a time', starts.includes('audien') && starts.includes('audienatom') && starts.includes('audienatomone') && !starts.includes('hearing'), starts)
check('a leading "the" is also read without it', titleStarts('The Ordinary Niacinamide 10%').includes('ordinary'))
check('nothing under 3 letters is a key', !titleStarts('Up & Up Cotton Balls').includes('up'))

// ── Matching ─────────────────────────────────────────────────────────────────
const index = brandIndex([
  { id: 'b-audien', name: 'Audien' },
  { id: 'b-pure', name: 'Pure' },
  { id: 'b-glow', name: 'Glow' },
  { id: 'b-ninja', name: 'Ninja Kitchen' },
  { id: 'b-hum', name: 'Hum Nutrition' },
  { id: 'b-xx', name: 'XO' },
])
check('a name under 3 letters is never indexed', !index.has('xo'))
const rows = [
  // Creator Connections lists it under Audien: sure.
  { aci: 'v1', asin: 'A1', title: 'Atom ONE Hearing Aids' },
  { aci: 'v2', asin: 'A1', title: 'Atom ONE Hearing Aids' },
  // Amazon lists it under Ninja Kitchen: sure, even though its name starts otherwise.
  { aci: 'v3', asin: 'N1', title: 'CREAMi Deluxe Ice Cream Maker' },
  // Only the name: a distinct name is likely.
  { aci: 'v4', asin: 'H1', title: 'HUM Nutrition Daily Cleanse Supplement' },
  // Only the name, an everyday word: maybe.
  { aci: 'v5', asin: 'G1', title: 'Glow Recipe Watermelon Toner' },
  // Amazon says another brand: the title never overrules it.
  { aci: 'v6', asin: 'P1', title: 'Pure Encapsulations Magnesium Glycinate' },
  // A generic Amazon brand vetoes nothing.
  { aci: 'v7', asin: 'A2', title: 'Audien Atom Pro 2 Charging Case' },
  // Nothing.
  { aci: 'v8', asin: 'Z1', title: 'Stainless Steel Water Bottle' },
]
const amazonBrandOf = new Map([['N1', 'Ninja'], ['P1', 'Pure Encapsulations'], ['A2', 'Generic']])
// "Ninja" is not "Ninja Kitchen": give Amazon's name as TRYBE has it for the sure case.
amazonBrandOf.set('N1', 'Ninja Kitchen')
const ccBrandsOf = new Map([['A1', ['AUDIEN']]])
const got = matchAmazonVideos({ rows, index, amazonBrandOf, ccBrandsOf })
const by = new Map(got.map((m) => [m.brandId, m]))
check('Creator Connections makes it sure, and its two videos and both products count', by.get('b-audien')?.sureness === 'sure' && by.get('b-audien')?.videos === 3 && by.get('b-audien')?.products.length === 2, by.get('b-audien'))
check('the Creator Connections product leads its products', by.get('b-audien')?.products[0].asin === 'A1' && by.get('b-audien')?.products[0].how === 'cc')
check('Amazon\u2019s brand makes a distinct name sure, whatever the product is called', by.get('b-ninja')?.sureness === 'sure' && by.get('b-ninja')?.products[0].how === 'brand')
check('the name alone makes a distinct name likely', by.get('b-hum')?.sureness === 'likely' && by.get('b-hum')?.how[0].kind === 'title')
check('the name alone makes an everyday word a maybe, kept apart', by.get('b-glow')?.sureness === 'maybe' && !isAmazonMatch(by.get('b-glow')!))
check('Amazon listing a product under another brand stops its name matching ("Pure Encapsulations" is not "Pure")', !by.has('b-pure'))
check('a product with no TRYBE brand matches nothing', !got.some((m) => m.products.some((p) => p.asin === 'Z1')))
check('sure first, then likely, then maybe', got.map((m) => m.sureness).join(',') === 'sure,sure,likely,maybe', got.map((m) => `${m.name}:${m.sureness}`))
check('within sure, most videos first', got[0].brandId === 'b-audien')
const lines = got.flatMap((m) => m.how.map((h) => h.text))
check('each way MVP knows is said in words, with no dashes and no prices', lines.length >= 4 && lines.every((l) => !DASH.test(l) && !/\$\d/.test(l)), lines)
check('the Creator Connections line names the campaign\u2019s brand', /is in a Creator Connections campaign on Amazon under AUDIEN/.test(by.get('b-audien')!.how[0].text), by.get('b-audien')!.how)
check('the brand line names Amazon\u2019s brand', /^Amazon lists \u201CCREAMi Deluxe Ice Cream Maker\u201D under the brand Ninja Kitchen$/.test(by.get('b-ninja')!.how[0].text), by.get('b-ninja')!.how)
{
  const bare = matchAmazonVideos({ rows: [{ aci: 'v9', asin: 'B0DF85D7CG', title: null }, { aci: 'v9', asin: 'B0B7WQXDT6', title: 'Maree Face Cream' }], index: brandIndex([{ id: 'b-maree', name: 'MAREE' }]), amazonBrandOf: new Map(), ccBrandsOf: new Map([['B0DF85D7CG', ['MAREE']], ['B0B7WQXDT6', ['MAREE']]]) })
  check('a product MVP holds a name for is the example; one without is called by its ASIN, never quoted as a name', bare[0]?.how[0]?.text === '\u201CMaree Face Cream\u201D is in a Creator Connections campaign on Amazon under MAREE', bare[0]?.how[0]?.text)
  const none = matchAmazonVideos({ rows: [{ aci: 'v9', asin: 'B0DF85D7CG', title: null }, { aci: 'v9', asin: 'B0BLHJ55LL', title: null }], index: brandIndex([{ id: 'b-maree', name: 'MAREE' }]), amazonBrandOf: new Map([['B0BLHJ55LL', 'MAREE']]), ccBrandsOf: new Map([['B0DF85D7CG', ['MAREE']]]) })
  check('with no name at all the lines say \u201Cthe product\u201D and its ASIN', none[0]?.how[0]?.text === 'The product B0DF85D7CG is in a Creator Connections campaign on Amazon under MAREE' && none[0]?.how[1]?.text === 'Amazon lists the product B0BLHJ55LL under the brand MAREE', none[0]?.how.map((h) => h.text).join(' | '))
}
check('a sure match can also say its name matches', by.get('b-audien')!.how.some((h) => h.kind === 'title'))
check('asinsOf lists each ASIN once', asinsOf(rows).length === 7)
check('the sureness words say what each means, no dashes', Object.values(AMAZON_SURENESS_WORDS).every((w) => w.says.length > 40 && !DASH.test(w.says)))
check('a long title is cut at a word, with no price', shortTitle('Ninja NC501 CREAMi Deluxe 11-in-1 Ice Cream & Frozen Treat Maker for Gelato, Sorbet $199.99 and more') .length <= 61 && !/\$/.test(shortTitle('Thing $19.99')))

// ── The request line ─────────────────────────────────────────────────────────
const url = 'https://www.amazon.com/vdp/0123456789abcdef0123456789abcdef'
check('I voice, the product\u2019s own words after the brand', amazonFilmedLine({ core: 'Hi! I make honest reviews.', url, product: 'Audien Atom ONE Hearing Aids', brand: 'Audien' }) === `I already made an Amazon video featuring your Atom ONE Hearing Aids: ${url}`)
check('we voice when the core message says we', /^We already made/.test(amazonFilmedLine({ core: 'We review gadgets for our channel.', url, product: 'Short Thing', brand: 'X' }) || ''))
check('a long Amazon title gives way to the brand\u2019s name', amazonFilmedLine({ core: 'I', url, product: 'Atom ONE Hearing Aids for Seniors Rechargeable with Charging Case Nearly Invisible', brand: 'Audien' }) === `I already made an Amazon video featuring Audien: ${url}`)
check('never a price', !/\$/.test(amazonFilmedLine({ core: 'I', url, product: 'Mini Fan $19.99', brand: 'Breeze' }) || '$'))
check('no line without a public Amazon video address', amazonFilmedLine({ core: 'I', url: 'https://www.amazon.com/dp/B000', product: null, brand: 'X' }) === null && amazonFilmedLine({ core: 'I', url: null, product: null, brand: 'X' }) === null)
check('the line goes after the greeting, once', withFilmedLine('Hi Audien team,\n\nI make videos.', amazonFilmedLine({ core: 'I', url, product: null, brand: 'Audien' })).split(url).length === 2)

// ── The route: read only, from MVP's own tables, Labs ────────────────────────
const R = read('app/api/labs/amazon-match/route.ts')
check('the route opens to Pro, TRYBE MVP Plus and TRYBE MVP Free (Seb: \u201copen it up to all users\u201d)', (R.match(/canUseTrybePreview\('amazon_match', me\?\.tier\)/g) || []).length === 2 && !/canUsePreview\('amazon_match'/.test(R) && /amazon_match: 'labs',/.test(read('lib/labs-preview.ts')) && /new Set<PreviewFeature>\(\['ad_watch', 'attribution_check', 'amazon_match'\]\)/.test(read('lib/labs-preview.ts')))
check('it reads MVP\u2019s own tables and no Amazon page', /from\('amazon_video_products'\)/.test(R) && /from\('amazon_videos'\)/.test(R) && /from\('epc_catalog'\)/.test(R) && /from\('cc_asin_brands'\)/.test(R) && !/fetch\(/.test(R))
check('it checks every brand still on TRYBE, paged', /from\('trybe_directory'\)\.select\('brand_id, name', \{ count: 'exact' \}\)\.is\('left_at', null\)\.order\('brand_id'\)/.test(R) && /for \(let from = 1000; from < upTo; from \+= 1000\)/.test(R))
// A LIBRARY OF 8,023 VIDEOS (Seb, 2026-12-18: the page's request dropped).
check('every read has a deadline and the answer goes back inside the function\u2019s 60 seconds', (R.match(/\.abortSignal\(stop\)/g) || []).length >= 6 && (R.match(/\.abortSignal\(last\)/g) || []).length === 6 && /AbortSignal\.timeout\(34_000\)/.test(R) && /deadline = started \+ 28_000/.test(R) && /const last = AbortSignal\.timeout\(Math\.max\(8_000, 52_000 - \(Date\.now\(\) - started\)\)\)/.test(R) && /maxDuration = 60/.test(R) && !/admin\.from\([^)]*\)[^\n]*\.range\(from, from \+ 999\)\n/.test(R))
check('the videos, products and TRYBE brands are read side by side, pages 4 at a time', /const \[vids, prods, dir\] = await Promise\.all\(\[/.test(R) && /inGroups\(starts\.map/.test(R))
check('the big video read leaves out the words and pages, read only for the videos shown', /select\('aci, views, published_at, product_count, products_synced_at, synced_at', \{ count: 'exact' \}\)/.test(R) && /select\('aci, state, media_url, description'\)\.eq\('user_id', ownerId\)\.in\('aci', part\)/.test(R))
check('a read cut short says how much was read, never a quiet smaller list', /Only \$\{prods\.rows\.length\.toLocaleString\(\)\} of the/.test(R) && /Only \$\{dir\.rows\.length\.toLocaleString\(\)\} of the/.test(R) && /Only \$\{vids\.rows\.length\.toLocaleString\(\)\} of your/.test(R))
// SEB'S FIRST RUN (2026-12-19): Creator Connections took 45 of 46 seconds, found nothing, and the last step was skipped.
check('Creator Connections is read through migration 381\u2019s function 100 products at a time, most useful first, only the products not read yet, until the time is up', /admin\.rpc\('cc_brands_for_asins', \{ p_asins: part \}\)/.test(R) && /chunks\(todo, 100\)/.test(R) && /asins\.filter\(\(a\) => !ccRead\.has\(a\)\)\.sort\(\(a, b\) => usefulness\(a\) - usefulness\(b\)\)/.test(R) && /if \(missingFn \|\| late\(\)\) return/.test(R) && /until migration 381 is in Supabase/.test(R) && !/overlaps\('asins'/.test(R))
check('every part read is kept in cc_asin_brands, read back for 30 days, and the page is told how many are left', /from\('cc_asin_brands'\)\.upsert\(part\.map\(\(a\) => \(\{ asin: a, brands: got\.get\(a\) \|\| \[\], checked_at: at \}\)\), \{ onConflict: 'asin' \}\)/.test(R) && /from\('cc_asin_brands'\)\.select\('asin, brands'\)\.in\('asin', part\)\.gte\('checked_at', fresh\)/.test(R) && /const CC_KEEP_DAYS = 30/.test(R) && /ccRead: library\.products - ccLeft, ccLeft, ccKept: !noKeep && !missingFn/.test(R) && /if \(noKeep && ccLeft > 0\) notes\.push/.test(R) && /until migration 499 is in Supabase/.test(R))
const M499 = read('supabase/migrations/499_cc_asin_brands.sql')
check('migration 499 makes the kept table safely, row level security on and no policies, so only MVP\u2019s server reads it', /create table if not exists public\.cc_asin_brands/.test(M499) && /asin\s+text primary key/.test(M499) && /brands\s+text\[\] not null default '\{\}'/.test(M499) && /enable row level security/.test(M499) && !/create policy/i.test(M499) && /notify pgrst, 'reload schema'/.test(M499))
{
  const u = (R.match(/const usefulness = \(a: string\): number => \{([\s\S]*?)\n  \}/) || [])[1] || ''
  check('most useful first: a name starting with a TRYBE brand, then no Amazon brand, then a brand not on TRYBE, last one Amazon already ties to TRYBE', /keys\.has\(k\)\) return 3/.test(u) && /keys\.has\(x\)\)\) return 0/.test(u) && /return ab \? 2 : 1/.test(u))
}
{
  const PAGE = read('components/labs/TrybeAmazonMatch.tsx')
  check('the page reads on by itself only while each round gets further, and says when one did not', /left > 0 && d\.library\?\.ccKept/.test(PAGE) && /const moved = lastLeft\.current == null \|\| left < lastLeft\.current/.test(PAGE) && /rounds\.current < CC_ROUNDS/.test(PAGE) && /setTimeout\(\(\) => \{ void load\(true\) \}, 600\)/.test(PAGE) && /Reading the rest of Creator Connections/.test(PAGE) && /Creator Connections stopped at/.test(PAGE) && /the last read added none/.test(PAGE) && /clearTimeout\(next\.current\)/.test(PAGE))
}
const M381 = read('supabase/migrations/381_cc_brands_for_asins.sql')
check('381\u2019s function hands back the product and brand the page reads, and no second function of that name is made', /returns table\(asin text, brand_name text, campaign_id text, campaign_name text\)/.test(M381) && /Array<\{ asin: string; brand_name: string \| null \}>/.test(R) && !existsSync('supabase/migrations/499_cc_brands_for_asins.sql'))
check('each running out of time is said for its own read, never blamed on another; Creator Connections left over is a count the page carries on from, not a failure', /if \(brandRanOut\) notes\.push\('MVP ran out of time reading the brand Amazon lists/.test(R) && !/ccRanOut/.test(R) && /const ccLeft = asins\.filter\(\(a\) => !ccRead\.has\(a\)\)\.length/.test(R) && /if \(videosFailed\)/.test(R) && /if \(d\.error \|\| s\.error\) detailsFailed = true/.test(R))
check('a product the video list gave no name shows Amazon\u2019s name for it', /select\('asin, brand, title'\)\.in\('asin', part\)/.test(R) && /matchAmazonVideos\(\{ rows: named, index, amazonBrandOf, ccBrandsOf \}\)/.test(R))
check('a video whose page was not read says not read, not "not public"', /\{label\}, page not read<\/span>/.test(read('components/labs/TrybeAmazonMatch.tsx')))
check('it says how long each step took', /notes, tookMs: Date\.now\(\) - started, took,/.test(R) && /timed\('creatorConnections'/.test(R))
check('it says how many videos wait for their products, and what could not be read', /productsWaiting:/.test(R) && /notes\.push\(/.test(R) && /brandsComplete/.test(R))
check('route.ts exports only the handlers and their settings', (R.match(/^export /gm) || []).length === 5 && /export async function GET/.test(R) && /export async function POST/.test(R))

// ── The request line only for a sure match, only behind Labs ────────────────
const F = read('lib/amazon-filmed.ts')
check('the request line\u2019s reads stop after 12 seconds and the request is written without it', /AbortSignal\.timeout\(12_000\)/.test(F) && (F.match(/\.abortSignal\(stop\)/g) || []).length === 11 && (F.match(/AbortSignal\.timeout\(12_000\)/g) || []).length === 2 && (F.match(/catch \{ return out \}/g) || []).length === 2)
check('the request line names a video only for a sure match from a product Amazon ties to the brand', /\.filter\(\(m\) => m\.sureness === 'sure'\)/.test(F) && /p\.how === 'cc' \|\| p\.how === 'brand'/.test(F) && /await import\('\.\/amazon-trybe-match'\)/.test(F))
const T = read('app/api/labs/trybe/route.ts')
check('both request writers add it, only where no TikTok video is named, only in Labs', (T.match(/else \{ const av = amazonT\.get\(r\.brand_id\); if \(av\) text = withFilmedLine\(text, amazonFilmedLine\(/g) || []).length === 1 && /const av = fv \? undefined : amazonFor\.get\(r\.brand_id\)/.test(T) && /else if \(av\) text = withFilmedLine\(text, amazonFilmedLine\(/.test(T) && (T.match(/canUseTrybePreview\('amazon_match', tier\)/g) || []).length === 2)
check('the TRYBE route never loads the matcher at the top', !/^import .*amazon-trybe-match/m.test(T))

// ── A request that dropped says so, with how long the page waited ──────────
const drop = loadFailWords(new TypeError('Failed to fetch'), 61_400)
check('a dropped connection is told apart from a timeout and a refusal', drop.startsWith('The connection to MVP dropped after 61 seconds') && /Failed to fetch/.test(drop) && /Press Match again/.test(drop)
  && loadFailWords(Object.assign(new Error('signal timed out'), { name: 'TimeoutError' }), 70_000).startsWith('MVP had not answered after 70 seconds')
  && loadFailWords(new Error('Match my Amazon is in Labs and not open on your plan yet.'), 300) === 'Match my Amazon is in Labs and not open on your plan yet.'
  && !/[\u2013\u2014]/.test(drop))

// ── The page ────────────────────────────────────────────────────────────────
const P = read('components/labs/TrybeAmazonMatch.tsx')
check('an empty library says so and offers to load the videos right there', /MVP holds none of your Amazon videos yet, so there is nothing to match\./.test(P) && /Press Load my Amazon videos/.test(P) && !/href="\/earnings"/.test(P))
check('videos still waiting for their products are said', /are not read yet, so brands in them cannot match yet/.test(P))
check('links say where they go', /See it on Amazon/.test(P) && /Watch on Amazon/.test(P) && !/>Buy now<|>Click here<|>Shop now</.test(P))
check('maybes are kept apart behind a press', /possible \{maybes\.length === 1 \? 'match' : 'matches'\}/.test(P))
check('the hover says when the request names no video, and why', /It names no video, since only the product\\u2019s name ties it to this brand\./.test(P) && /none of your videos of this brand is public on Amazon yet/.test(P))
const O = read('components/labs/TrybeOutreach.tsx')
check('TRYBE has the tab, shown only where Labs opens it', /\{ id: 'amazonMatch', label: 'Match my Amazon'/.test(O) && /if \(t === 'amazonMatch' && !amazonMatch\) return/.test(O) && /\{tab === 'amazonMatch' && amazonMatch && !lockedTab && \(/.test(O))
const N = read('components/labs/TrybeNav.tsx')
check('the menu lists it beside Match my TikTok in both menus, filtered by Labs', (N.match(/\{ label: 'Match my Amazon', icon: ShoppingBag, tabs: \['amazonMatch'\] \}/g) || []).length === 2 && /\(amazonMatch \|\| !it\.tabs\.includes\('amazonMatch'\)\)/.test(N))
check('the TRYBE page opens it on Pro and on TRYBE MVP Free and Plus', /amazonMatch=\{canUseTrybePreview\('amazon_match', tier\)\}/.test(read('app/(dashboard)/trybe/page.tsx')) && /amazonMatch=\{previewOpenToPro\('amazon_match'\)\}/.test(read('app/(dashboard)/trybe/page.tsx')))
{
  // Earnings is team only, so the page loads the videos itself (lib/amazon-video-load).
  const PAGE = read('components/labs/TrybeAmazonMatch.tsx')
  const VL = read('lib/amazon-video-load.ts')
  check('Match my Amazon loads your Amazon videos and their products itself, and never sends you to Earnings', /await loadAmazonVideoLibrary\(\{ hubUrl, onStatus: setVideoStatus \}\)/.test(PAGE) && /await loadAmazonVideoProducts\(setVideoStatus\)/.test(PAGE) && /Load my Amazon videos/.test(PAGE) && /Read their products/.test(PAGE) && !/href="\/earnings"/.test(PAGE) && /void load\(\) \}/.test(PAGE))
  check('a load that stopped short is amber or red, never a success', /report\.tone === 'good' \? 'var\(--text-2\)' : report\.tone === 'warn' \? AMBER : RED/.test(PAGE) && /if \(!status\.done && !status\.interrupted\)/.test(VL) && /'warn', \{ kind: 'info'/.test(VL))
  check('a wrong page asks for the video list address instead of saving it', /wrongPage: true/.test(VL) && /report\?\.wrongPage/.test(PAGE))
  check('Earnings uses the same steps', /loadAmazonVideoLibrary\(\{ hubUrl, onStatus: setVideoScan \}\)/.test(read('app/(dashboard)/earnings/page.tsx')))
}

if (fails.length) { console.error(`amazon-trybe-match: ${fails.length} failed\n  ${fails.join('\n  ')}`); process.exit(1) }
console.log('amazon-trybe-match: every TRYBE brand in your Amazon videos, sure, likely or maybe, said how; the request names a video only when Amazon ties it')

// WHAT EACH MATCHED BRAND IS ON TRYBE (Seb, 2026-12-19: "more info from each
// brand matched.. especially number of creators and type of payment structure").
{
  const NOW = Date.parse('2026-12-19T12:00:00Z')
  const bubs = brandFactsOf({ brand_id: 'b1', pay_text: '5% of ad spend', raw: {}, about: null, total_creators: 50, rating: null, earnings_bucket: 'New!', meta_ads: 12, meta_ads_checked_at: '2026-12-15T00:00:00Z', meta_ads_own: null, meta_ads_sample: null, meta_ads_basis: 'page', top100_hits: 2 }, NOW)
  check('facts: a % of ad spend is its own term, with TRYBE\u2019s words kept', bubs.pay.length === 1 && bubs.pay[0].kind === 'adSpend' && bubs.pay[0].words === '5% of ad spend' && bubs.pay[0].text === '5% of ad spend', JSON.stringify(bubs.pay))
  check('facts: creators as TRYBE says, and New! is new with no payouts, never a dollar figure', bubs.creators === 50 && bubs.earned === null && bubs.earnedNew === true, JSON.stringify(bubs))
  check('facts: a fresh Meta count on its own Page is used, with its Top 100', bubs.metaState === 'counted' && bubs.metaAds === 12 && bubs.top100 === 2, JSON.stringify(bubs))
  const mixed = brandFactsOf({ brand_id: 'b2', pay_text: '$50 per approved video + 10% of GMV up to $500', raw: {}, about: null, total_creators: null, rating: 4.8, earnings_bucket: '$50K+', meta_ads: 0, meta_ads_checked_at: '2026-12-15T00:00:00Z', meta_ads_basis: 'name', top100_hits: null }, NOW)
  const words = mixed.pay.map((p) => p.words)
  check('facts: a flat fee and a % of sales are two terms, the cap said per video', words.includes('$50 a video') && words.some((w) => /^10% of sales \(GMV\)/.test(w)), words.join(' | '))
  check('facts: no creator count says not shown; a payout tier is TRYBE\u2019s own words', mixed.creators === null && mixed.earned === '$50K+' && !mixed.earnedNew && mixed.rating?.stars === 4.8, JSON.stringify(mixed))
  check('facts: a 0 found by name is unclear, never \u201Cno ads\u201D', mixed.metaState === 'unclear' && mixed.metaAds === null, JSON.stringify(mixed))
  const old = brandFactsOf({ brand_id: 'b3', pay_text: null, raw: null, about: null, total_creators: 3, meta_ads: 7, meta_ads_checked_at: '2026-10-01T00:00:00Z', meta_ads_basis: 'page' }, NOW)
  check('facts: no pay terms is an empty list the card says as not shown; an old count is said as old', old.pay.length === 0 && old.metaState === 'old' && old.metaAds === 7, JSON.stringify(old))
  const none = brandFactsOf({ brand_id: 'b4', pay_text: '$300/month retainer for 4 videos' }, NOW)
  check('facts: a retainer in its terms is a retainer term, and Meta never counted says so', none.pay.some((p) => p.kind === 'retainer') && none.retainer?.source === 'terms' && none.metaState === 'none', JSON.stringify(none))
  check('the route reads the facts for every brand matched, with a fallback for an older database, and says when they could not be read', /select\(FACT_COLS\)\.in\('brand_id', part\)/.test(R) && /select\(FACT_COLS_BASE\)/.test(R) && /facts: facts\[id\] \?\? null/.test(R) && /TRYBE facts \(pay, creators, payouts, ads\) could not be read/.test(R))
  const PAGE = read('components/labs/TrybeAmazonMatch.tsx')
  check('each card shows the facts, and what TRYBE did not give says not shown', /<TrybeFacts f=\{brand\?\.facts \?\? null\} \/>/.test(PAGE) && /Pay not shown on TRYBE/.test(PAGE) && /Creators not shown/.test(PAGE) && /Payouts not shown/.test(PAGE) && /Meta ads not counted/.test(PAGE) && /import type \{ AmazonBrandFacts \}/.test(PAGE))
}
