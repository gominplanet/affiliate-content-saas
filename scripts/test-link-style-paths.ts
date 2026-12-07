/**
 * EVERY LINK PATH APPLIES THE CREATOR'S LINK STYLE, OR SAYS IT DID NOT
 * (review 2026-12-07).
 *
 * 1. Geniuslink never wrapped a 'blog' or 'linkbio' link: only social
 *    channels have a group, and a channel with none returned the plain link
 *    ('unknown-channel'). Link in Bio tiles, buying guide Buy buttons and the
 *    Fix affiliate links tool were plain for every Geniuslink creator.
 * 2. A Link in Bio product tile kept a pasted amazon.com link as pasted, so
 *    Direct and Bitly creators got a link with no tag of theirs.
 * 3. Deal posts and CC campaign posts fell back to a plain Amazon link when
 *    Passport, Bitly or Geniuslink failed, under a clean "published".
 * 4. Passport forwarders minted through link-cloak skipped the open-redirect
 *    guard, so the branded domain could forward to a raw IP or a
 *    https://amazon.com@evil.tld/ address.
 * 5. Reads past 1,000 rows (storefront catalog, Passport group counts).
 * 6. Walmart "Copy link" said "(Geniuslink)" for a Bitly link.
 *
 * Run: npx tsx scripts/test-link-style-paths.ts
 */
import { readFileSync } from 'node:fs'
import { channelKey } from '../lib/geniuslink-group'
import { isSafePassportDestination, getOrCreatePassportLinkDetailed } from '../lib/passport-links'
import { cloakFallbackNote } from '../lib/link-cloak'

const read = (p: string) => readFileSync(p, 'utf8')
let failures = 0
const check = (name: string, ok: boolean) => {
  if (ok) console.log(`  ✓ ${name}`)
  else { failures++; console.error(`  ✗ ${name}`) }
}
/** No em dash, en dash or spaced hyphen in words a member reads. */
const plainWords = (s: string) => !/[–—]| - /.test(s)

async function main() {
  console.log('Geniuslink wraps a channel with no group, and says which way')
  {
    check('blog and linkbio still have no group of their own (so the ungrouped path is what serves them)',
      channelKey('blog') === null && channelKey('linkbio') === null && channelKey('') === null)
    const CS = read('lib/channel-share-url.ts')
    check("a channel with no group no longer returns the plain link", !/reason: 'unknown-channel'/.test(CS))
    check('it is wrapped with no group', /svc\.createLink\(destination, \(label \|\| 'Link'\)\.slice\(0, 120\), groupId \? \{ groupId \} : \{\}\)/.test(CS))
    check('the result says which path it took', /path: groupId \? 'channel-group' : 'ungrouped'/.test(CS))
    const LC = read('lib/link-cloak.ts')
    check('link-cloak passes the path on', /reason: 'ok', cloaked: true, path: w\.path/.test(LC))
  }

  console.log('Link in Bio product tile: the creator\'s tag, a refusal, a note')
  {
    const IT = read('app/api/link-in-bio/items/route.ts')
    const tagAt = IT.indexOf('destination = `https://www.amazon.com/dp/${asin}?tag=${encodeURIComponent(tag)}`')
    const cloakAt = IT.indexOf('await resolveCloakedLinkDetailed({')
    check('a pasted amazon.com link is rebuilt with the creator\'s tag before it is cloaked', tagAt > 0 && cloakAt > tagAt)
    check('no tag saved is said', /No Amazon Associates tag is saved on your account/.test(IT))
    check('a refused Passport destination refuses the tile', /if \(r\.reason === 'passport-unsafe-destination'\)/.test(IT) && /return NextResponse\.json\(\{ error: wrapped\.error \}, \{ status: 400 \}\)/.test(IT))
    check('the same product twice is said in words, before anything is minted', /status: 409/.test(IT) && IT.indexOf('status: 409') < IT.indexOf('await autoCloakLink('))
    check('the route returns the note', /return NextResponse\.json\(\{ ok: true, item: data, linkNote \}\)/.test(IT))
    check('the page shows it as a warning', /if \(data\.linkNote\) toast\.warning\(/.test(read('app/(dashboard)/link-in-bio/page.tsx')))
    // The words this route sends to the page (errors and notes), not its comments.
    const said = [...IT.matchAll(/(?:error: |tagNote = |: )'((?:[^'\\\n]|\\.){30,})'/g)].map((m) => m[1])
    check('the tile messages are found', said.length >= 3)
    check('and are in plain words (no em dash, en dash or spaced hyphen)', said.every(plainWords))
  }

  console.log('Deal and CC campaign posts say when the link fell back')
  {
    const DR = read('app/api/deals/route.ts')
    check('Passport failure sets the note', /else dealLinkNote = passportFallbackNote\(minted\.reason\)/.test(DR))
    check('Bitly failure sets the note', /if \(short\) dealAffiliateUrl = short\s*else dealLinkNote =/.test(DR))
    check('Geniuslink failure sets the note', /if \(!\/geni\\\.us\/i\.test\(dealAffiliateUrl\)\) \{\s*dealLinkNote = cloakFallbackNote/.test(DR))
    check('the deals response carries linkNote', /linkNote: dealLinkNote,/.test(DR))
    const CG = read('app/api/campaigns/generate/route.ts')
    check('CC post: Passport, Bitly and Geniuslink failures set the note',
      /else ccLinkNote = passportFallbackNote\(passportCc\.reason\)/.test(CG) && /reason: 'bitly-failed'/.test(CG) && /reason: 'geniuslink-error'/.test(CG))
    check('the CC post response carries linkNote', /linkNote: ccLinkNote,/.test(CG))
    const shown: Array<[string, RegExp]> = [
      ['app/(dashboard)/deals/page.tsx', /function publishedToast\(/],
      ['app/(dashboard)/deal-radar/page.tsx', /if \(data\.linkNote\) toast\.warning\(/],
      ['components/campaigns/EpcLibraryPanel.tsx', /if \(data\.linkNote\) toast\.warning\(/],
      ['components/deals/DealsHubImport.tsx', /const linkWords = j\.linkNote \?/],
      ['app/(dashboard)/cc-campaigns/page.tsx', /if \(j\.linkNote\) toast\.warning\(/],
      ['app/(dashboard)/joined-campaigns/page.tsx', /if \(j\.linkNote\) toast\.warning\(/],
      ['app/(dashboard)/brand-hub/page.tsx', /if \(d\?\.linkNote\) toast\.warning\(/],
    ]
    for (const [file, re] of shown) check(`shown where the button was pressed: ${file}`, re.test(read(file)))
    const DP = read('app/(dashboard)/deals/page.tsx')
    check('the deals page has no clean success toast left for a publish', !/toast\.success\('Deal post published!'/.test(DP) && !/toast\.success\('Deal post regenerated'/.test(DP))
  }

  console.log('Passport refuses an unsafe destination on every path')
  {
    check('the guard refuses the userinfo trick, a link-local IP and an MVP page',
      !isSafePassportDestination('https://amazon.com@evil.tld/') && !isSafePassportDestination('http://169.254.169.254/') && !isSafePassportDestination('https://www.mvpaffiliate.io/login'))
    check('and lets a store page through', isSafePassportDestination('https://www.walmart.com/ip/123456'))
    let touched = false
    const db = new Proxy({}, { get: () => { touched = true; throw new Error('the database must not be reached for a refused address') } })
    const r = await getOrCreatePassportLinkDetailed(db, 'user', null, { destinationUrl: 'https://amazon.com@evil.tld/' })
    check('getOrCreatePassportLinkDetailed refuses it as unsafe-destination', r.code === null && r.reason === 'unsafe-destination')
    check('before any read or insert (an old link to it is never handed out again)', !touched)
    const PL = read('lib/passport-links.ts')
    const guardAt = PL.indexOf("if (d !== null && !isSafePassportDestination(d)) return { code: null, reason: 'unsafe-destination' }")
    check('the guard sits in findOrMintPassportCode, ahead of findExisting', guardAt > 0 && guardAt < PL.indexOf('const existing = await findExisting()'))
    const LC = read('lib/link-cloak.ts')
    check('link-cloak reports it as its own reason', /minted\.reason === 'unsafe-destination' \? 'passport-unsafe-destination'/.test(LC))
    const note = cloakFallbackNote({ url: 'https://x.example/', cloaked: false, reason: 'passport-unsafe-destination' }) || ''
    check('with a sentence of its own, in plain words', /cannot be a Passport destination/.test(note) && plainWords(note))
  }

  console.log('Reads past 1,000 rows')
  {
    const SC = read('app/api/storefront/catalog/route.ts')
    check('storefront catalog pages its reads', /async function readAllRows<T>/.test(SC) && (SC.match(/await readAllRows</g) || []).length >= 2)
    check('no single read of 5,000 rows is left', !/^\s*\.limit\(5000\)/m.test(SC))
    const PG = read('app/api/passport/groups/route.ts')
    check('Passport group links are counted by the database', /select\('code', \{ count: 'exact', head: true \}\)/.test(PG))
    check('the one read of every link is gone', !/from\('passport_links'\)\.select\('group_id'\)/.test(PG))
  }

  console.log('Walmart Copy link names the service that shortened it')
  {
    const WR = read('app/api/walmart/link/route.ts')
    check('the route says which service', /cloakedWith = 'geniuslink'/.test(WR) && /cloakedWith = 'bitly'/.test(WR) && /cloaked, cloakedWith, source/.test(WR))
    const WO = read('components/walmart/WalmartOffers.tsx')
    check('the page no longer says Geniuslink for every cloaked link', !/Cloaked link copied \(Geniuslink\)/.test(WO) && /j\.cloakedWith === 'bitly'/.test(WO))
    check('a link without Walmart tracking is a warning', /toast\.warning\('Walmart product link copied, without your tracking/.test(WO))
    check('the copy request has a deadline', /fetch\('\/api\/walmart\/link', \{[\s\S]{0,300}signal: AbortSignal\.timeout\(/.test(WO))
  }

  if (failures) {
    console.error(`\n✗ link-style-paths: ${failures} check(s) failed`)
    process.exit(1)
  }
  console.log('\n✓ link-style-paths: every link path applies the creator\'s link style, or says on screen that it did not')
}

void main()
