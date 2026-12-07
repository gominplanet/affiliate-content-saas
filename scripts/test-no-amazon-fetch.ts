/**
 * MVP'S SERVER NEVER FETCHES AN AMAZON PAGE (owner's decision 2026-12-07).
 *
 * Product data comes only from Keepa (services/keepa), Amazon's Creators API
 * (services/amazon-creators) and MVP's own tables. Not amazon.com's product
 * pages (/dp), search (/s), video pages (/vdp), Live replays (/live), idea
 * lists or storefronts (/shop), and not by following a short link's redirects
 * onto one. This fails the build if any of it comes back.
 *
 *   1. A static scan of app/, lib/ and services/ for a fetch whose address is
 *      an Amazon page, written in place or held in a variable just before.
 *   2. The old scrapers are gone by name.
 *   3. The guards are in the shared fetchers, and they hold: checked here
 *      with fetch stubbed, so nothing reaches the network.
 *   4. The product facts merge (Creators API first, Keepa filling in) is
 *      checked on fixtures.
 *
 * Run: npx tsx scripts/test-no-amazon-fetch.ts
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

// No key may be live in this process: nothing here may reach Keepa or the
// Creators API (the values are not read, only removed).
for (const k of ['KEEPA_API_KEY', 'AMAZON_CREATORS_CLIENT_ID', 'AMAZON_CREATORS_CLIENT_SECRET', 'AMAZON_PARTNER_TAG']) delete process.env[k]

let failures = 0
const check = (name: string, ok: boolean, detail?: string) => {
  if (ok) console.log(`  ✓ ${name}`)
  else { failures++; console.error(`  ✗ ${name}${detail ? `\n      ${detail}` : ''}`) }
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|tsx|js|mjs)$/.test(name)) out.push(p)
  }
  return out
}

/** An Amazon retail page address: amazon.<tld>/(dp|gp|s|vdp|live|shop|...). */
const AMAZON_PAGE = /amazon\.(?:com|ca|com\.mx|com\.br|co\.uk|de|fr|it|es|nl|se|pl|ie|com\.be|com\.tr|ae|sa|eg|in|co\.jp|com\.au|sg)\/(?:dp\/|gp\/|s\?|s\/|vdp\b|live\b|shop\/|stores\/|[^"'`\s]*\/dp\/)/i
/** An Amazon product, video or Live path on ANY host, written as a template
 *  (`https://${host}/dp/${asin}` was how the Passport marketplace check read
 *  amazon.ca). */
const AMAZON_PATH = /\/(?:dp|gp\/product|gp\/aw\/d|vdp|live\/broadcast)\/\$\{/
const FETCH_CALL = /\b(?:fetch|fetchWithTimeout|safeFetch)\s*\(/g

async function main() {
  console.log('1. no fetch of an Amazon page anywhere under app/, lib/, services/')
  {
    const files = ['app', 'lib', 'services'].flatMap((d) => walk(d))
    const hits: string[] = []
    for (const f of files) {
      const src = readFileSync(f, 'utf8')
      for (const m of src.matchAll(FETCH_CALL)) {
        const at = m.index ?? 0
        // The first argument: up to the first comma or close paren at depth 0.
        let depth = 0, end = at + m[0].length
        for (; end < src.length && end < at + 600; end++) {
          const c = src[end]
          if (c === '(' || c === '[' || c === '{') depth++
          else if (c === ')' || c === ']' || c === '}') { if (depth === 0) break; depth-- }
          else if (c === ',' && depth === 0) break
        }
        const arg = src.slice(at + m[0].length, end).trim()
        const line = src.slice(0, at).split('\n').length
        if (AMAZON_PAGE.test(arg) || AMAZON_PATH.test(arg)) { hits.push(`${f}:${line} fetches ${arg.slice(0, 90)}`); continue }
        // A variable: the assignment to it in the 40 lines above.
        const id = /^([A-Za-z_$][\w$]*)$/.exec(arg)?.[1]
        if (id) {
          const before = src.slice(0, at).split('\n').slice(-40).join('\n')
          const assign = new RegExp(`(?:const|let|var)\\s+${id}\\s*=\\s*([^\\n]+)`).exec(before)
          if (assign && (AMAZON_PAGE.test(assign[1]) || AMAZON_PATH.test(assign[1]))) hits.push(`${f}:${line} fetches ${id} = ${assign[1].slice(0, 90)}`)
        }
      }
    }
    check(`${files.length} files scanned: no fetch of an Amazon page`, hits.length === 0, hits.join('\n      '))
  }

  console.log('2. the old Amazon scrapers are gone')
  {
    const files = ['app', 'lib', 'services'].flatMap((d) => walk(d))
    const names = /\b(fetchAmazonProduct|searchAmazonForAsin|probeCarouselVideo|hasCarouselVideo|readVdp|readReplayPage)\s*\(/
    const found = files.filter((f) => names.test(readFileSync(f, 'utf8')))
    check('fetchAmazonProduct, searchAmazonForAsin, probeCarouselVideo, readVdp, readReplayPage are called nowhere', found.length === 0, found.join(', '))
    const A = readFileSync('services/amazon/index.ts', 'utf8')
    check('services/amazon fetches nothing itself (it asks the Creators API and Keepa)', !/\bfetch\s*\(/.test(A))
    check('and reads from them', /getItemDetailsByAsin\(/.test(A) && /fetchKeepaProductFacts\(/.test(A) && /fetchKeepaSearch\(/.test(A))
  }

  console.log('3. the guards: isAmazonPageUrl and the shared fetchers')
  {
    const { isAmazonPageUrl, isAmazonShortLink } = await import('../lib/amazon-page-guard')
    for (const u of ['https://www.amazon.com/dp/B0TESTTEST', 'https://amazon.com/s?k=blender', 'https://www.amazon.com/vdp/0123456789abcdef0123456789abcdef', 'https://www.amazon.com/live/broadcast/abc', 'https://www.amazon.co.uk/gp/product/B0TESTTEST', 'https://smile.amazon.com/dp/B0TESTTEST', 'https://www.amazon.com/shop/someone/list/ABC']) {
      check(`an Amazon page: ${u}`, isAmazonPageUrl(u))
    }
    for (const u of ['https://api.amazon.com/auth/o2/token', 'https://creatorsapi.amazon/catalog/v1/getItems', 'https://m.media-amazon.com/images/I/abc.jpg', 'https://amzn.to/3abc', 'https://www.walmart.com/ip/1', 'not a url', '']) {
      check(`not an Amazon page: ${u || '(empty)'}`, !isAmazonPageUrl(u))
    }
    check('amzn.to and a.co are Amazon short links', isAmazonShortLink('https://amzn.to/x') && isAmazonShortLink('https://a.co/d/x'))

    const realFetch = globalThis.fetch
    const asked: string[] = []
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let answer: (u: string) => Response = () => new Response('', { status: 200 })
    globalThis.fetch = (async (input: string | URL | Request) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      asked.push(u)
      return answer(u)
    }) as typeof fetch
    try {
      const { fetchWithTimeout } = await import('../lib/fetch-timeout')
      let refused = ''
      try { await fetchWithTimeout('https://www.amazon.com/dp/B0TESTTEST') } catch (e) { refused = e instanceof Error ? e.name : '' }
      check('fetchWithTimeout refuses an Amazon page, without fetching it', refused === 'AmazonPageRefused' && asked.length === 0)

      const { safeFetch } = await import('../lib/ssrf-guard')
      refused = ''
      try { await safeFetch('https://www.amazon.com/dp/B0TESTTEST') } catch (e) { refused = e instanceof Error ? e.name : '' }
      check('safeFetch refuses an Amazon page, without fetching it', refused === 'AmazonPageRefused' && asked.length === 0)

      const { resolveFinalUrl } = await import('../lib/product-link')
      const direct = await resolveFinalUrl('https://www.amazon.com/dp/B0TESTTEST?tag=x-20')
      check('resolveFinalUrl hands an Amazon URL back without requesting it', direct === 'https://www.amazon.com/dp/B0TESTTEST?tag=x-20' && asked.length === 0)

      // A short link on a public IP literal (no DNS lookup), whose redirect
      // names an Amazon product page: one request, to the short link only.
      answer = (u) => u.startsWith('https://93.184.216.34/')
        ? new Response(null, { status: 301, headers: { location: 'https://www.amazon.com/dp/B0TESTTEST?tag=x-20' } })
        : new Response('amazon page', { status: 200 })
      const viaShort = await resolveFinalUrl('https://93.184.216.34/short')
      check('a short link that redirects onto Amazon resolves to the Amazon URL', viaShort === 'https://www.amazon.com/dp/B0TESTTEST?tag=x-20')
      check('and the Amazon page itself is never requested', asked.length === 1 && asked[0] === 'https://93.184.216.34/short', asked.join(', '))

      // A non-Amazon chain still resolves, hop by hop.
      asked.length = 0
      answer = (u) => u === 'https://93.184.216.34/a'
        ? new Response(null, { status: 302, headers: { location: 'https://93.184.216.35/store/item' } })
        : new Response('store page', { status: 200 })
      const store = await resolveFinalUrl('https://93.184.216.34/a')
      check('a short link to another store still resolves through its redirects', store === 'https://93.184.216.35/store/item' && asked.length === 2)
    } finally {
      globalThis.fetch = realFetch
    }
    const { keepaDomainForHost } = await import('../lib/passport-marketplace')
    check('the Passport marketplace check maps stores to Keepa, and refuses what Keepa does not cover', keepaDomainForHost('www.amazon.ca') === 6 && keepaDomainForHost('www.amazon.co.uk') === 2 && keepaDomainForHost('www.amazon.com.au') === null)
    const PM = readFileSync('lib/passport-marketplace.ts', 'utf8')
    check('and asks Keepa with a click-sized deadline, never the store page', /fetchKeepaListingCheck\(a, domain, 2500\)/.test(PM) && !/\bfetch\s*\(/.test(PM))
    const PL = readFileSync('lib/product-link.ts', 'utf8')
    check('resolveFinalUrl checks each hop before requesting it', /if \(isAmazonPageUrl\(current\)\) return current\s*try \{\s*await assertPublicHttpUrlResolved\(current\)/.test(PL))
    check('the request keeps its deadline', /signal: AbortSignal\.timeout\(5000\)/.test(PL))
  }

  console.log('4. product facts: Creators API first, Keepa filling in, nothing invented')
  {
    const { mergeProductFacts, fetchProductFacts } = await import('../services/amazon')
    const { parseItemDetail } = await import('../services/amazon-creators')
    const creators = parseItemDetail({
      asin: 'B0TESTTEST',
      images: { primary: { large: { url: 'https://m.media-amazon.com/images/I/main.jpg' } }, variants: [{ large: { url: 'https://m.media-amazon.com/images/I/two.jpg' } }] },
      itemInfo: { title: { displayValue: 'Test Blender &amp; Mixer' }, features: { displayValues: ['Crushes ice in seconds', 'Dishwasher safe jar'] }, byLineInfo: { brand: { displayValue: 'Testco' } } },
      offersV2: { listings: [{ price: { money: { amount: 49.99 }, savingBasis: { money: { amount: 79.99 } }, savings: { percentage: 38 } }, dealDetails: { badge: 'Limited time deal', endTime: '2026-12-20T08:00:00Z' } }] },
      customerReviews: { starRating: { value: 4.6 }, count: 1234 },
    })
    check('the Creators API item reads its bullets, prices, deal and rating', !!creators && creators.features.length === 2 && creators.priceCents === 4999 && creators.savingBasisCents === 7999 && creators.savingsPct === 38 && creators.dealBadge === 'Limited time deal' && creators.rating === 4.6 && creators.reviewCount === 1234)
    const keepa = { title: 'Keepa title', brand: 'Testco', features: ['Keepa bullet one'], description: 'From the listing description.', images: ['https://m.media-amazon.com/images/I/k.jpg'], priceNowCents: 5200, priceWasCents: 6000, discountPct: 13, rating: 4.4, reviewCount: 1000, lightningDeal: false }
    const m = mergeProductFacts('B0TESTTEST', creators, keepa)!
    check('the Creators API wins on title, bullets and price', m.title === 'Test Blender & Mixer' && m.bullets[0] === 'Crushes ice in seconds' && m.price === '$49.99' && m.priceWas === '$79.99' && m.priceSale === '$49.99' && m.discountPct === 38)
    check('Keepa supplies the description and extra pictures', m.description === 'From the listing description.' && m.images.includes('https://m.media-amazon.com/images/I/k.jpg') && m.imageUrl === 'https://m.media-amazon.com/images/I/main.jpg')
    check('the deal badge and end time come through', m.dealBadge === 'Limited time deal' && m.dealEndsAt === '2026-12-20T08:00:00.000Z')
    check('both sources are named', m.sources.join(',') === 'creators-api,keepa')
    const kOnly = mergeProductFacts('B0TESTTEST', null, keepa)!
    check('Keepa alone still gives title, bullets, price and was price', kOnly.title === 'Keepa title' && kOnly.bullets[0] === 'Keepa bullet one' && kOnly.price === '$52.00' && kOnly.priceWas === '$60.00' && kOnly.sources.join(',') === 'keepa')
    check('no deal is invented when neither source has one', kOnly.dealBadge === null && kOnly.dealEndsAt === null)
    check('nothing known is null, not a guess', mergeProductFacts('B0TESTTEST', null, null) === null)
    let threw = ''
    try { await fetchProductFacts('B0TESTTEST') } catch (e) { threw = e instanceof Error ? e.message : '' }
    check('with neither source configured, fetchProductFacts says so instead of returning empty facts', /No product data for ASIN B0TESTTEST/.test(threw) && /neither is configured/.test(threw))
  }

  if (failures) {
    console.error(`\n✗ no-amazon-fetch: ${failures} check(s) failed`)
    process.exit(1)
  }
  console.log('\n✓ no-amazon-fetch: MVP\'s server reads no Amazon page; product facts come from the Creators API and Keepa')
}

void main()
