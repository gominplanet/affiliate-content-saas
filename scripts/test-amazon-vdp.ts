// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Amazon videos matched to their products from each video's public page
// (lib/amazon-vdp, lib/amazon-video-products), instead of a tab per product.
// SCOUT reads the pages in the creator's browser; MVP's server reads no Amazon
// page (owner's decision 2026-12-07).
import { existsSync, readFileSync } from 'node:fs'
import { parseVdpPage, vdpIdFromAci } from '../lib/amazon-vdp'

const read = (p: string) => readFileSync(p, 'utf8')
const failures: string[] = []
const check = (name: string, cond: boolean, detail?: string) => { if (!cond) failures.push(`${name}${detail ? `: ${detail}` : ''}`) }

const ID = '0004658d53a34661a39e9c18838972fe'
const OTHER = '050ec48b948c40ebb7bc3fd89895fcf4'
// The shapes the live page carries (captured September 28): the video's own
// object, escaped once, with its carousel; the seed attribute as entities; and
// a recommendation elsewhere on the page naming a different product.
const page = (id: string) => `<html><head><title>Watch Why is this My FIRST EVER Suitcase of its Kind? on Amazon Live</title></head><body>
<script>var s = "{\\"id\\":\\"${id}\\",\\"channelTitle\\":\\" \\",\\"slateImageUrl\\":\\"x\\",\\"creatorType\\":\\"Influencer\\",\\"carouselItems\\":[\\"B0GL85L61L\\"],\\"vendorTrackingId\\":\\"onamzgomin0e-20\\"}"</script>
<div data-state="{&#034;id&#034;:&#034;${id}&#034;,&#034;source&#034;:&#034;VSE&#034;,&#034;asin&#034;:&#034;B0GL85L61L&#034;,&#034;contentSeedId&#034;:&#034;${id}&#034;}"></div>
${'x'.repeat(9000)}
<script>var rec = "{\\"id\\":\\"ffffffffffffffffffffffffffffffff\\",\\"carouselItems\\":[\\"B0DVBL912R\\"]}"</script>
</body></html>`

{
  const r = parseVdpPage(page(ID), ID)
  check('the video\'s own products are read, and a recommendation elsewhere on the page is not',
    r.state === 'ok' && r.asins.join() === 'B0GL85L61L', JSON.stringify(r))
  check('the tracking id and title come with it', r.state === 'ok' && r.trackingId === 'onamzgomin0e-20' && r.title === 'Why is this My FIRST EVER Suitcase of its Kind?')
  check('a page for another video is not read as this one', parseVdpPage(page(ID), OTHER).state === 'not-found')
  check('a robot check is blocked, not "no products"', parseVdpPage('<form action="/errors/validateCaptcha">Type the characters you see</form>', ID).state === 'blocked')
  check('a page with the video and no product says so', parseVdpPage(`<script>"{\\"id\\":\\"${ID}\\",\\"carouselItems\\":[]}"</script>`, ID).state === 'no-products')
  check('the page id is the hex part of the video id', vdpIdFromAci(`amzn1.vse.video.${ID.toUpperCase()}`) === ID && vdpIdFromAci('amzn1.vse.image.abc') === null)
}

{
  // MVP'S SERVER READS NO AMAZON PAGE (owner's decision 2026-12-07): the
  // server pass only counts what is unread and hands the read to SCOUT.
  const J = read('lib/amazon-video-products.ts')
  check('the server pass fetches no Amazon page and hands the read to SCOUT',
    !/readVdp\(|\bfetch\s*\(/.test(J) && /out\.stoppedFor = out\.remaining === 0 \? 'done' : 'scout-only'/.test(J))
  check('the vdp module has no server read left', !/export async function readVdp/.test(read('lib/amazon-vdp.ts')))
  // The two-minute cron had nothing left to do once SCOUT does the reads, so
  // it is gone (2026-12-07) rather than answering 720 empty runs a day.
  check('the empty two-minute cron is gone', !existsSync('app/api/cron/amazon-video-products/route.ts'))
  const K = read('lib/amazon-video-products-client.ts')
  check('the page loop turns a scout-only answer into the SCOUT read', /if \(j\.stoppedFor === 'scout-only'\) return \{ kind: 'scout-only', p \}/.test(K))
  for (const f of ['components/brand-recap/BrandRecap.tsx', 'components/amazon/YouTubeAmazonGaps.tsx']) {
    const T = read(f)
    check(`${f} hands a scout-only answer to SCOUT and no longer blames Amazon for pausing MVP's server`, /out\.kind === 'blocked' \|\| out\.kind === 'scout-only'/.test(T) && !/Amazon paused MVP/.test(T))
  }
  // Earnings and Match my Amazon load the same way (lib/amazon-video-load).
  const VL = read('lib/amazon-video-load.ts')
  check('the shared Amazon video load hands a scout-only answer to SCOUT and no longer blames Amazon for pausing MVP\u2019s server', /first\.kind === 'blocked' \|\| first\.kind === 'scout-only'/.test(VL) && /await readVideoProductsViaScout\(/.test(VL) && !/Amazon paused MVP/.test(VL))
  check('the cron is no longer scheduled', !/"\/api\/cron\/amazon-video-products"/.test(read('vercel.json')))
  const B = read('components/brand-recap/BrandRecap.tsx')
  check('Brand recap asks the server what is unread, then SCOUT reads it, and the per-product lookup stays the last resort',
    /const out = await readAllVideoProducts/.test(B) && /if \(fallback\) await findAmazonVideosWithScout\(fallback\)/.test(B))
  check('Earnings no longer depends on the SCOUT per-video replay', /await readAllVideoProducts\(/.test(VL) && /loadAmazonVideoProducts\(/.test(read('app/(dashboard)/earnings/page.tsx')) && !/startVideoProductsScan\(/.test(read('app/(dashboard)/earnings/page.tsx')) && !/startVideoProductsScan\(/.test(VL))
  const X = read('extension/background.js')
  check('SCOUT\'s product-page lookups share one background tab', /chrome\.tabs\.create\(\{ url, active: false \}\)[\s\S]{0,200}AMZ_VIDEO_TAB_KEY/.test(X) && /async function scanAmazonVideoInBackground/.test(X))
}

// ── SCOUT reads the pages, by fetch, no tab (MVP's server never does) ──
{
  const X = read('extension/background.js')
  const a = X.indexOf('function parseVdpPageJs'), b = X.indexOf('async function readVdpPages')
  // eslint-disable-next-line no-new-func
  const parseJs = new Function(`${X.slice(a, b)}; return parseVdpPageJs`)() as (h: string, id: string) => { state: string; asins?: string[] }
  const js = parseJs(page(ID), ID), ts = parseVdpPage(page(ID), ID)
  check('SCOUT\'s parser answers exactly as the server\'s', JSON.stringify(js) === JSON.stringify({ state: ts.state, asins: ts.state === 'ok' ? ts.asins : undefined }) && parseJs(page(ID), OTHER).state === 'not-found', JSON.stringify(js))
  check('SCOUT reads by fetch with no tab, at a person\'s pace, and stops at three robot checks',
    /fetch\(`https:\/\/www\.amazon\.com\/vdp\/\$\{id\}`/.test(X.slice(b, b + 1500)) && !/chrome\.tabs\.create/.test(X.slice(b, b + 1500)) && /\+\+blockedRun >= 3\) break/.test(X))
  check('SCOUT may fetch video pages', /"https:\/\/www\.amazon\.com\/vdp\/\*"/.test(read('extension/manifest.json')))
  const F = read('lib/extension-frame.ts')
  check('an older SCOUT is told to update instead of being waited on', /_cmpVersion\(st\.version, '1\.21\.20'\) < 0\) return \{ ok: false, error: 'needs-update' \}/.test(F))
  const J = read('lib/amazon-video-products.ts')
  check('what SCOUT reads only touches the creator\'s own videos, and a blocked read is not marked read',
    /if \(!own\.has\(aci\)\) continue/.test(J) && /if \(r\.state === 'blocked'\) \{ out\.blocked\+\+; continue \}/.test(J))
  check('Brand recap turns to SCOUT\'s page reads before any product-by-product lookup',
    /const viaScout = await readVideoProductsViaScout/.test(read('components/brand-recap/BrandRecap.tsx')))
  const B = read('lib/brand-content-server.ts')
  check('every product\'s brand is looked up when the lookup function exists', /for \(let i = 0; i < lookFor\.length; i \+= 1000\)/.test(B) && !/missing\.slice\(0, 600\)/.test(B))
}

// ── New videos keep arriving without anyone asking ──
{
  const I = read('app/api/amazon-videos/ingest/route.ts')
  const videoRow = I.slice(I.indexOf("const row: Record<string, unknown> = { user_id: user.id, aci, synced_at"), I.indexOf("const row: Record<string, unknown> = { user_id: user.id, aci, synced_at") + 900)
  check('re-reading the video list never wipes a video\'s products', !/products_synced_at/.test(videoRow))
  const R = read('app/api/global-sync/deliver/result/route.ts')
  check('a Liftoff upload to amazon.com files its video with its product at once',
    /from\('amazon_video_products'\)\.upsert\(/.test(R) && /amazon\\\.com\$\/i\.test\(String\(row\.domain/.test(R) && /synced_at: new Date\(0\)\.toISOString\(\)/.test(R))
  const B = read('components/brand-recap/BrandRecap.tsx')
  check('Brand recap re-reads a list older than a day when it opens, and before matching when asked',
    /useEffect\(\(\) => \{ void readList\('open'\) \}, \[readList\]\)/.test(B) && /const list = await readList\('button'\)/.test(B) && /why === 'open' \? 24 : 1/.test(B))
  check('a list check that could not start says so', /Could not check your Amazon video list for new videos/.test(B))
}

// ── Share with brand finds the video in MVP's own library, not via OINK ──
{
  const M = read('components/content/ShareWithBrandModal.tsx')
  check('Share with brand never tells the creator to install another extension to find a video',
    !/OINK|Oink/.test(M))
  check('its Find button asks the library first, and the product page only after',
    /library-status\?asin=/.test(M) && M.indexOf('library-status?asin=') < M.indexOf('requestAmazonVideoForAsin(asin)'))
  check('a miss says which it was: no video, or videos not read yet',
    /are still being read/.test(M) && /has not read your Amazon video list yet/.test(M))
  const G = read('app/api/blog/brand-recap/[postId]/route.ts')
  check('the recap fills the Amazon video from the library when the post has none saved',
    /libraryVideoFor\(supabase, ownerId, asinForVideo\)/.test(G) && /amazonVideoSource/.test(G))
  const L = read('lib/amazon-video-library.ts')
  check('the library lookup uses the same live-video rule as Brand Recap', /amazonVideoPage\(/.test(L))
}

if (failures.length) {
  console.error(`\n❌ amazon-vdp: ${failures.length} failure(s)\n`)
  for (const f of failures) console.error(`   • ${f}`)
  process.exit(1)
}
console.log('✅ amazon-vdp: every Amazon video matched from its own public page, with no tabs')
