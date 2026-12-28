// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TRYBE HOME (Seb, 2026-11-06: "I would like to wake up ... and see a
// different Tribe feature happening"). Pinned: days are counted in the right
// buckets, a week is compared with the week before, Meta ads movers are only
// brands that grew, pay raises and cuts are told apart from the figures, the
// pay index reads the market kind by kind and leaves out what it cannot read,
// and the home and its menu are the new TRYBE's, team only.
import { readFileSync } from 'node:fs'
import { dailySeries, windowTotals, adsMovers, payFigures, payMoves, payIndex, PAY_INDEX_V, type ChangeRow } from '../lib/trybe-home'

const fails: string[] = []
const check = (name: string, ok: boolean | undefined) => { if (!ok) fails.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')
const DAY = 86_400_000
const NOW = Date.UTC(2026, 10, 6, 12)
const at = (d: number) => new Date(NOW - d * DAY).toISOString()
const C = (brand_id: string, kind: string, before: string | null, after: string | null, d: number): ChangeRow => ({ brand_id, kind, before, after, at: at(d) })

{
  const s = dailySeries([C('a', 'new', null, null, 0), C('b', 'new', null, null, 0), C('c', 'new', null, null, 2), C('d', 'left', null, null, 1), C('e', 'new', null, null, 40)], ['new', 'left'], 30, NOW)
  check('each day in its own bucket, today last, outside the window left out', s.new.length === 30 && s.new[29] === 2 && s.new[27] === 1 && s.new.reduce((a, b) => a + b, 0) === 3 && s.left[28] === 1)
  const w = windowTotals([...Array(16).fill(0), 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2], 7)
  check('this week next to the week before', w.now === 14 && w.before === 7)
}
{
  const ch = [C('a', 'ads', '10', '20', 10), C('a', 'ads', '20', '45', 3), C('b', 'ads', '30', '12', 2), C('c', 'ads', '0', '8', 1), C('d', 'ads', '1', '90', 20)]
  const m = adsMovers(ch, 14, NOW)
  check('movers grow from their first count in the window to their last', m[0].brand_id === 'a' && m[0].from === 10 && m[0].to === 45 && m[0].gain === 35)
  check('a brand whose ads fell is not a mover, and one outside the window is not counted', !m.some((x) => x.brand_id === 'b') && !m.some((x) => x.brand_id === 'd'))
  check('a brand that started advertising counts from zero', m.find((x) => x.brand_id === 'c')?.gain === 8)
}
{
  check('pay figures read from TRYBE\'s words', JSON.stringify(payFigures('Videos: 6% of sales + $5 per approved post + 5% of ad spend')) === JSON.stringify({ flat: 5, gmv: 6, adSpend: 5, click: null, kinds: ['gmv', 'flat', 'adSpend'] }))
  const p = payMoves([C('a', 'pay', '$25 per approved video', '$45 per approved video', 1), C('b', 'pay', '20% of sales', '10% of sales', 2), C('c', 'pay', '12% of sales', '12% of sales on bundles only', 3), C('z', 'pay', '$1', '$2', 30)], 14, NOW)
  check('a raise, a cut and a change told apart from the figures', p.find((x) => x.brand_id === 'a')?.dir === 'up' && p.find((x) => x.brand_id === 'a')?.delta === '$25 to $45 a video' && p.find((x) => x.brand_id === 'b')?.dir === 'down' && p.find((x) => x.brand_id === 'c')?.dir === 'changed')
  check('newest first, and only the window', p[0].brand_id === 'a' && !p.some((x) => x.brand_id === 'z'))
}
{
  const ix = payIndex(['$40 per approved video', '$60 per approved video + 5% of ad spend', '10% of sales', '15% of sales', '12% of sales', null, 'call us', '900% of sales'])
  check('every kind of pay, how many brands, the middle and the typical range', ix.rows[0].kind === 'gmv' && ix.rows[0].brands === 3 && ix.rows[0].median === 12 && ix.rows.find((r) => r.kind === 'flat')?.median === 60)
  check('pay MVP cannot read is counted apart, an implausible figure kept out of the range', ix.brands === 8 && ix.read === 5 && ix.rows[0].brands === 3)
  // Per click (Seb's count, 2026-12-18): its own row, never a $0.10 flat fee.
  const clicks = payIndex(['$0.10 per click (max $150.00 per submission)', '$0.05 per click', '$0.20 per click (up to $35.00 per submission)', '$40 per approved video'])
  check('a fee per click is its own row, not a flat fee', clicks.rows.find((r) => r.kind === 'perClick')?.brands === 3 && clicks.rows.find((r) => r.kind === 'perClick')?.median === 0.1 && clicks.rows.find((r) => r.kind === 'flat')?.brands === 1 && clicks.flatBands.find((b) => b.label === 'Under $25')?.n === 0)
  check('a kept index from before is worked out again', clicks.v === PAY_INDEX_V && PAY_INDEX_V >= 2 && /\?\.v === PAY_INDEX_V\) index = hit\.value/.test(read('app/api/labs/trybe/route.ts')))
  const results = payIndex(['$0.50 per 1K impressions', '$1.00 per trial started', '$40 per approved video'])
  check('a fee per impression or trial is no flat fee in the index', results.rows.find((r) => r.kind === 'flat')?.brands === 1 && results.rows.find((r) => r.kind === 'flat')?.median === 40 && PAY_INDEX_V >= 3)
  const pc = payMoves([C('k', 'pay', '$0.10 per click', '$0.15 per click', 1)], 14, NOW)
  check('a raise per click is said per click', pc[0]?.dir === 'up' && pc[0]?.delta === '$0.10 to $0.15 a click' && payFigures('$0.10 per click').flat === null)
  check('flat fees spread across bands', ix.flatBands.find((b) => b.label === '$25 to $50')?.n === 1 && ix.flatBands.find((b) => b.label === '$50 to $100')?.n === 1)
}

const R = read('app/api/labs/trybe/route.ts')
check('one action counts the home, shared by every member and kept 20 minutes', /if \(action === 'home'\)/.test(R) && /const HOME_KEY = 'home_v1'/.test(R) && /< 20 \* 60_000/.test(R))
check('the pay index reads every listed brand and is kept 12 hours', /key: 'pay_index'/.test(R) && /< 12 \* 3_600_000/.test(R))
const U = read('components/labs/TrybeOutreach.tsx')
{
  // Seb, 2026-11-06: "i do not like the slider for the menu selection".
  const N = readFileSync('components/labs/TrybeNav.tsx', 'utf8')
  check('the menu never scrolls sideways: four jobs side by side, the open job\'s pages wrap under them',
    !/overflow-x-auto|min-w-max/.test(N) && /grid grid-cols-2 md:grid-cols-4/.test(N) && /role="tablist"/.test(N) && /flex flex-wrap/.test(N) && /export function groupOf/.test(N))
}
check('the new TRYBE opens on its home, with the new menu, and drops the old numbers row', /useState<Tab>\(preview \? 'find' : v2 \? 'home' : 'create'\)/.test(U) && /\? <TrybeNav tab=\{tab\}/.test(U) && /\{!preview && !v2 && <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">/.test(U))
check('members keep the page they know', /: <TrybeMenu tab=\{tab\}/.test(U) && /\{tab === 'home' && v2 && <TrybeHome/.test(U))
const H = read('components/labs/TrybeHome.tsx')
check('every brand on the home opens its page', (H.match(/<BrandName id=/g) || []).length >= 4)
check('the home opens with best bets for the creator\'s niche, not yet on their list, each opening its page', /const bestBets = \(live\?\.brands \|\| \[\]\)\.filter\(b => !b\.status \|\| b\.status === 'new'\)/.test(U) && /forYou=\{bestBets\}/.test(U) && /Best bets for you today/.test(read('components/labs/TrybeHomeTop.tsx')) && /<BrandOpen key=\{b\.brand_id\} id=\{b\.brand_id\} name=\{b\.name\} className=/.test(read('components/labs/TrybeHomeTop.tsx')))
{
  const B = read('components/labs/TrybeBriefCheck.tsx')
  const UP = read('components/labs/TrybeUpload.tsx')
  check('each upload shows the brand\'s brief as a checklist before Send, once a brand is picked', /\{b\.choice\.brandId && <TrybeBriefCheck brandId=\{b\.choice\.brandId\}/.test(UP) && /Check it against \{brandName\}&rsquo;s brief before you send/.test(B))
  check('no brief read yet is said, never an empty checklist', /No brief checklist for \{brandName\} yet/.test(B))
  check('the checklist never blocks a send', !/disabled=\{.*ticked/.test(UP))
}
check('Find brands in the new TRYBE starts with finding brands: the saved setup folds into one line, open to change', /if \(!\(v2 && !preview && core\.trim\(\) && !editingCore\)\) return setup/.test(U) && /Your message and intro video/.test(U))
// YOUR MESSAGE AND INTRO VIDEO (Seb, 2026-12-16: "users won't know where to edit their outgoing message and introductory video").
check('the folded card names both, shows the message and where the intro stands, with an Edit button for each', /<h3 className="text-\[16px\] font-semibold">Your message and intro video<\/h3>/.test(U) && /openAt\('trybe-core-message', true\)\} [^>]*>[^<]*<Pencil size=\{13\} \/> Edit message<\/button>/.test(U) && /openAt\('trybe-intro-video'\)/.test(U) && /'Change intro video' : 'Add intro video'/.test(U) && /<div id="trybe-intro-video"><TrybeIntroVideo core=\{core\} onState=\{setIntroState\}/.test(U) && /MVP could not check your intro video just now\./.test(U) && !/Your outreach setup/.test(U))
check('the intro video says where it stands, or that it could not be read, never nothing', /if \(read === 'failed'\) stateRef\.current\?\.\('failed'\)/.test(read('components/labs/TrybeIntroVideo.tsx')) && /else if \(read === 'yes'\) stateRef\.current\?\.\(\{ has: !!video, off \}\)/.test(read('components/labs/TrybeIntroVideo.tsx')))
check('the home shows your own TRYBE money for 30 days, from the same read as Earnings', /const ads = useTrybeAds\(canMoney, '30d'\)/.test(H) && /const last30 = canMoney \? \(ads\.month\?\.earned \?\? null\) : null/.test(H) && /<MoneyCards /.test(H) && /canMoney=\{canMyBrands\}/.test(U))
check('an earnings read that failed says why, never zeros', /ads\.problem\?\.text \|\| 'MVP could not read your earnings from TRYBE yet\.'/.test(H) && /'Not read'/.test(H))
check('the home says what changed this week on brands already on your list, newest first', /yours=\{\(changes\?\.changes \|\| \[\]\)\.filter\(c => c\.yours\)/.test(U) && /Your brands this week/.test(H))
check('a count that failed says so, with a way to try again', /MVP could not count this week/.test(H) && /Try again/.test(H))
check('each section says the window it covers', /Last 14 days/.test(H) && /Last 7 days next to the 7 before/.test(H))

// THE WHOLE CARD OPENS THE BRAND (Seb, 2026-11-06: "make the card clickable
// because people are probably just going to click on the card itself").
{
  const C = read('components/labs/trybe-dossier-context.tsx')
  const HH = read('components/labs/TrybeHome.tsx')
  check('a press anywhere on a card opens the brand, a control inside keeps its own job, a text selection selects', /export function useBrandOpen\(\)/.test(C) && /const OWN_JOB = 'a, button, input, select, textarea, label, summary/.test(C) && /if \(inner && inner !== e\.currentTarget && e\.currentTarget\.contains\(inner\)\) return/.test(C) && /!sel\.isCollapsed/.test(C))
  check('every brand card and row on the home opens the brand', (HH.match(/<BrandOpen /g) || []).length >= 5 && /<BrandOpen key=\{c\.brand_id\} id=\{c\.brand_id\} name=\{c\.name\} lift/.test(HH) && /function Row[\s\S]{0,120}<BrandOpen id=\{c\.brand_id\}/.test(HH))
  check('Find brands, Best new and What changed rows open the brand too, the pick box still picks', /onClick=\{onOpen\?\.\(b\.brand_id, b\.name\)\}/.test(read('components/labs/TrybeBrandTable.tsx')) && /data-own-click>\s*<input type="checkbox"/.test(read('components/labs/TrybeBrandTable.tsx'))
    && /onClick=\{onOpen\?\.\(b\.brand_id, b\.name\)\}/.test(read('components/labs/TrybeBestNew.tsx')) && /data-own-click><TrybeBrandPeek/.test(read('components/labs/TrybeBestNew.tsx')) && /onOpen\?\.\(c\.brand_id, c\.name\)/.test(read('components/labs/TrybeChanges.tsx')))
  // A count that is Meta's cap for a common name is never shown as the brand's
  // (Seb's home, 2026-11-06: LIFT., Nights and Magnetic each read "50000 Meta ads").
  const R = read('app/api/labs/trybe/route.ts')
  check('the home never shows a capped or mixed Meta count as the brand\'s', /metaAds: metaUsable\(r\), metaTrust: metaTrustOf\(/.test(R) && /meta_ads_own, meta_ads_sample, meta_ads_checked_at, earnings_bucket/.test(R) && /m\.metaTrust !== 'capped' && m\.metaTrust !== 'mixed'/.test(R)
    && /c\.metaTrust === 'capped' \? <Tag>Meta ads: name too common to count<\/Tag>/.test(HH) && /Meta ads: mostly other advertisers/.test(HH))
}

if (fails.length) {
  console.error(`\n❌ trybe-home: ${fails.length} failure(s)\n`)
  for (const f of fails) console.error(`   • ${f}`)
  process.exit(1)
}
console.log('✅ trybe-home: the TRYBE home counts what moved on TRYBE, week on week, from MVP\'s own copy, and every brand opens its page')
