// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A BRAND'S WEBSITE ON ITS MVP PAGE (Seb, 2026-12-16: "why can't we see the
// website on trybe? we could get some sort of sense of the brand and products
// with reading the website"). TRYBE's Discover popup showed "Visit website"
// for I'd Rather Be Naked while MVP's page showed none.
//
// This guards:
//   - the website is found under the names TRYBE may give it, never a logo
//     or TRYBE's own link;
//   - TRYBE's public brand page, read through SCOUT, keeps its website and
//     fills the shared directory only where it has none;
//   - the brand page shows About and what the brand's own website says near
//     the top, reads the site when it was never read, and says plainly when
//     no website is known or the site could not be read.

import { readFileSync } from 'node:fs'
import { websiteOf, readDirectoryItem, WEBSITE_KEYS } from '../lib/trybe-directory'
import { slimPublicBrand, pubOf, readPublicItem, keepTrybePublic } from '../lib/trybe-public'
import { FREE_ACTIONS } from '../lib/trybe-free'
import { decodeEntities, readSiteSummary, siteLead } from '../lib/site-summary'
import { scorecard, trybeProfilePath, profileIdOf, aboutOf } from '../lib/trybe-dossier'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 300)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const ID = 'b1c2d3e4-0000-4000-8000-000000000001'

// ── 1. Found under its names, never a logo or TRYBE's link ──────────────────
check('the usual name', websiteOf({ website: 'irbnclothing.com' }) === 'https://irbnclothing.com/')
check('other names TRYBE may use', websiteOf({ websiteUri: 'https://shop.example.com' }) === 'https://shop.example.com/' && websiteOf({ homepageUrl: 'example.org' }) === 'https://example.org/' && websiteOf({ brandWebsite: 'https://x.co/' }) === 'https://x.co/')
check('inside the brand’s own object', websiteOf({ brand: { websiteUrl: 'brand.example.com' } }) === 'https://brand.example.com/')
check('a logo is not a website, and a later name with a real one wins', websiteOf({ website: 'https://cdn.example.com/logo.png' }) === null && websiteOf({ website: 'https://cdn.example.com/logo.png', domain: 'realbrand.com' }) === 'https://realbrand.com/')
check('TRYBE’s own link is not the brand’s website', websiteOf({ website: 'https://jointrybe.com/brand/abc' }) === null)
check('never a bare url or link field', !WEBSITE_KEYS.includes('url') && !WEBSITE_KEYS.includes('link') && websiteOf({ url: 'https://example.com' }) === null)
check('nothing at all is none', websiteOf(null) === null && websiteOf({}) === null && websiteOf({ website: 'not a site' }) === null)
check('the brand list reads it the same way', readDirectoryItem({ brandId: ID, brandName: 'Naked', websiteUri: 'irbnclothing.com' })?.website === 'https://irbnclothing.com/')

// ── 1b. What the site says, readable (Seb's screenshot, 2026-12-16) ─────────
const IRBN = 'Title: IRBN® | Premium Men’s Swim Briefs &ndash; I\'d Rather Be Naked\nDescription: Shop IRBN® premium low-rise men’s swim briefs. Bold prints, essential solids and fully lined comfort. Designed in Miami. Made in Colombia.\nHeadings: I\'d Rather Be Naked | Country/Region | MIX. MATCH. SAVE.\nText: Skip to content Welcome to IRBN Nation THE IRBN&reg; BUNDLE COLLECTION. Bundles starting at $115.'
const parts = readSiteSummary(IRBN)
check('entities decoded: named, decimal and hex', decodeEntities('a &ndash; b &rsquo; &reg; &#8217; &#x2019; &amp; &bogus;') === 'a – b ’ ® ’ ’ & &bogus;')
check('the kept summary splits back into its parts', parts.title === 'IRBN® | Premium Men’s Swim Briefs – I\'d Rather Be Naked' && /^Shop IRBN® premium/.test(parts.description || '') && parts.headings.length === 3 && /THE IRBN® BUNDLE/.test(parts.text || ''), parts)
check('the page leads with the site’s own description, never the labelled block', siteLead(parts) === parts.description && !/Title:|Description:|Headings:|Text:|&ndash;/.test(siteLead(parts) || ''))
check('no description: the first sentences of its text; nothing: none', siteLead(readSiteSummary('Text: We make socks. They are warm. ' + 'x'.repeat(400))) === 'We make socks. They are warm.' && siteLead(readSiteSummary('')) === null)
check('a summary in another shape is all text', readSiteSummary('just words &amp; more').text === 'just words & more')
check('MVP’s site reader decodes the same entities from now on', /const decode = decodeEntities/.test(read('lib/trybe-research.ts')))

// "Its creators have earned New!" (2026-12-16): TRYBE's "New!" is no amount.
const payDim = (earned: string) => scorecard({
  pay: { dollars: null, short: 'Depends on sales', basis: 'variable', percent: 11, maxPer: null, earned },
  meta: { count: null, own: false, fresh: false, top100Hits: null },
  samples: { trybe: null, products: null, pool: null },
  pool: null, crowd: null, replies: null, trybe: null,
} as never).find((x) => x.id === 'pay')
check('a "New!" earnings range is said as none yet, an amount as earned', !!payDim('New!') && !/earned New/.test(payDim('New!')!.source) && /no creator earnings for it yet/.test(payDim('New!')!.source) && /Its creators have earned \$10K\+/.test(payDim('$10K+')!.source), [payDim('New!')?.source])

// ── 1c. Its page refused (403): its Discover profile, as TRYBE's popup reads it
const PID = 'a9b8c7d6-0000-4000-8000-000000000002'
const ALLOW = /^\/backend\/api\/discovery\/brands\/[A-Za-z0-9-]{6,80}\/profiles\/[A-Za-z0-9-]{6,80}(\?context=desktop)?$/
check('SCOUT allows reading a brand’s Discover profile, GET only', read('extension/background.js').includes("{ method: 'GET', re: /^\\/backend\\/api\\/discovery\\/brands\\/[A-Za-z0-9-]{6,80}\\/profiles\\/[A-Za-z0-9-]{6,80}(\\?context=desktop)?$/ }"))
check('the profile address is the one SCOUT allows', ALLOW.test(trybeProfilePath(ID, PID) || '') && trybeProfilePath(ID, PID) === `/backend/api/discovery/brands/${ID}/profiles/${PID}?context=desktop`)
check('no address for a missing, odd or same id', trybeProfilePath(ID, null) === null && trybeProfilePath(ID, '../x') === null && trybeProfilePath(ID, ID) === null)
check('the profile id is the list entry’s own id, never the brand’s', profileIdOf({ id: PID, brandId: ID }) === PID && profileIdOf({ id: ID, brandId: ID }) === null && profileIdOf({ brandId: ID }) === null && profileIdOf({ id: PID, brand: { id: ID } }) === PID)
check('its About from a page or profile answer', aboutOf({ data: { description: 'Premium men’s swimwear brand.' } }) === 'Premium men’s swimwear brand.' && aboutOf({ data: { brand: { about: 'Made in Colombia, designed in Miami.' } } }) === 'Made in Colombia, designed in Miami.' && aboutOf({ data: { description: 'short' } }) === null)

// ── 2. TRYBE's public page keeps it, and fills the directory where empty ────
const slim = slimPublicBrand({ data: { logoUrl: 'https://cdn.x/l.png', description: 'Comfy clothes.', website: 'irbnclothing.com', token: 'secret-value' } }) as { data: Record<string, unknown> }
check('the public page keeps the website and only the names of other fields', slim.data.website === 'https://irbnclothing.com/' && !JSON.stringify(slim).includes('secret-value') && Array.isArray(slim.data.fields) && (slim.data.fields as string[]).includes('token'))
check('a public page with no website keeps none', !('website' in (slimPublicBrand({ data: { description: 'd' } }) as { data: object }).data))
const item = readPublicItem({ brandId: ID, products: [], status: 200, brand: { data: { description: 'Comfy clothes.', websiteUrl: 'irbnclothing.com' } } })!
const pub = pubOf(item)
check('the brand page part carries the website, and says the page was read', pub.website === 'https://irbnclothing.com/' && pub.pageRead === true && pub.description === 'Comfy clothes.')
check('a read without the page says so', pubOf({ brandId: ID, products: [], status: 200 }).pageRead === false)

const run = async () => {
  const fakeDb = (row: Record<string, unknown> | null) => {
    const updates: Array<Record<string, unknown>> = []
    const db = {
      from: (t: string) => ({
        upsert: async () => ({ error: null }),
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: t === 'trybe_directory' ? row : null }) }) }),
        update: (set: Record<string, unknown>) => ({ eq: async () => { updates.push(set); return { error: null } } }),
      }),
    }
    return { db, updates }
  }
  const empty = fakeDb({ name: 'I’d Rather Be Naked', categories: ['Fashion'], website: null, about: null })
  await keepTrybePublic(empty.db, [item], '2026-12-16T12:00:00Z', { pub: true })
  check('a directory with no website or About gets both from TRYBE’s public page', empty.updates.length === 1 && empty.updates[0].website === 'https://irbnclothing.com/' && empty.updates[0].about === 'Comfy clothes.' && typeof empty.updates[0].search_text === 'string', empty.updates)
  const kept = fakeDb({ name: 'Naked', categories: [], website: 'https://kept.example.com/', about: 'Kept about.' })
  await keepTrybePublic(kept.db, [item], '2026-12-16T12:00:00Z', { pub: true })
  check('one already kept is never replaced', kept.updates.length === 0, kept.updates)
  const broken = { from: () => ({ upsert: async () => ({ error: null }), select: () => { throw new Error('down') } }) }
  check('a directory that cannot be read costs nothing else', !(await keepTrybePublic(broken, [item], 'x', { pub: true })).error)

  // ── 3. The route and the brand page ───────────────────────────────────────
  const R = read('app/api/labs/trybe/route.ts')
  check('the brand page action reads the site from the brand’s own website, kept two weeks for everyone, and is open to every TRYBE plan', /if \(action === 'brand_site'\) \{/.test(R) && /const f = await siteFacts\(\{ \.\.\.row, website \}\)/.test(R) && /\.\.\.\(row\.website \? \{\} : \{ website \}\)/.test(R) && FREE_ACTIONS.has('brand_site'))
  check('a site that could not be read is kept with why, never as an empty site', /site_error: ok \? null : \(f\.siteError \|\| 'Nothing readable on the website\.'\)/.test(R))
  check('the dossier sends the website from the list, TRYBE’s saved entry or its public page, and what MVP read there', /website: dir\.website \|\| websiteOf\(dir\.raw\) \|\| pubSite/.test(R) && /site: \{ summary: dir\.site_summary \|\| null/.test(R))
  const D = read('components/labs/TrybeDossier.tsx')
  check('the page takes the website from the public page too', /const website = d\?\.brand\?\.website \|\| listing\?\.website \|\| d\?\.pub\?\.website \|\| live\?\.website \|\| null/.test(D))
  check('a site never read, or older than two weeks, is read when the page opens, once', /post\(\{ action: 'brand_site', brandId, website \}\)/.test(D) && /d\.brand\.site\?\.fresh\) return/.test(D) && /siteTried\.current === k/.test(D))
  const about = D.indexOf('<Section title="About it"'), how = D.indexOf('<Section title="How MVP knows"'), similar = D.indexOf('<Section title="Brands like it"')
  check('About and its website sit near the top, before How MVP knows, and only once', about > 0 && about < how && about < similar && D.split('<Section title="About it"').length === 2)
  check('the link names the site it opens', /Visit \{siteName\(website\)\}/.test(D))
  check('no website known, a site being read, one that could not be read: each said', /MVP does not have its website yet\./.test(D) && /MVP is reading \{siteName\(website\)\} now/.test(D) && /MVP could not read \{siteName\(website\)\}/.test(D) && /MVP has not read \{siteName\(website\)\} yet\./.test(D))
  check('what it sells on its site is shown by name', /What it sells on its site/.test(D) && /site\.products\.slice\(0, 15\)/.test(D))
  check('the team sees which fields TRYBE’s public page sent', /For the team: TRYBE&rsquo;s public page sent/.test(D))
  check('the website block leads with the site’s description and folds the rest away', /siteLead\(siteParts\)/.test(D) && /More of what its home page says/.test(D) && !/\{site\.summary\}<\/p>/.test(D))
  check('the top numbers never say Not read for what MVP knows: a rating TRYBE leaves out, and days from first seen', /listedNoRating \? 'None yet'/.test(D) && /`Since \$\{day\(d\.brand\.firstSeen\)\}`/.test(D) && /noun: 'TRYBE score'/.test(D) && !/f\.label\.toLowerCase\(\)/.test(D))
  check('ad counts read with thousands separators', /x\.metaAds\.toLocaleString\('en-US'\)\} ads/.test(D))
  check('the dossier sends the profile id from MVP’s copy of TRYBE’s list', /profileId: profileIdOf\(dir\.raw\)/.test(R))
  check('a page refused: its Discover profile is read once, through SCOUT, and kept like the page', /const path = trybeProfilePath\(brandId, d\?\.brand\?\.profileId\)/.test(D) && /profileTried\.current === path/.test(D) && /setLive\(\{ \.\.\.liveOf\(r\.json, 'profile'\), pageError \}\)/.test(D) && /keepTrybeFacts\(brandId, r\.json\)\n    \}\)\(\)/.test(D))
  check('read from the profile is said as the profile, never as its page', /so this is its profile from TRYBE&rsquo;s Discover, the one TRYBE&rsquo;s own popup shows/.test(D) && /Its profile on TRYBE\\u2019s Discover, read just now through SCOUT/.test(D))
  check('both refused: both said; an older SCOUT keeps the page’s why', /its profile on TRYBE\\u2019s Discover did not answer either/.test(D) && /if \(r\.error === 'not-allowed'\) \{ setLive\(\{ state: 'failed', source: 'profile', error: pageError \}\)/.test(D))
  check('its website and About from what TRYBE answered count too', /\|\| live\?\.website \|\| null/.test(D) && /\|\| live\?\.about \|\| null/.test(D))

  if (failures.length) { console.log(`brand website: ${failures.length} failed`); for (const f of failures) console.log(`  ${f}`); process.exit(1) }
  console.log('brand website: found under its names, kept from TRYBE’s public page, read on the brand page, and said when it is missing')
}
run().catch((e) => { console.error(e); process.exit(1) })
