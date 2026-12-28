// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TOP OF THE TRYBE HOME (Seb, 2026-12-21: "yes build as shown"): money
// cards, pay changes in percent, where to focus, why a best bet is here, and
// My brands' pay per approved video and share of earnings.
import { readFileSync } from 'node:fs'
import { weekChange, paceWords, payFigures, payChangePct, focusPicks, betReason, approvedCategories, brandShares, FOCUS_TAG_WORDS, BET_TAG_WORDS } from '../lib/trybe-home-top'

const fails: string[] = []
const check = (name: string, ok: boolean | undefined, detail?: unknown) => { if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }

// 1. The money cards.
const w = weekChange(2360.44, 3643.44)
check('the 7 days before are the 14 days less the 7', w.before === 1283 && w.pct === 84 && w.tone === 'up', w)
check('the change says up, the percent and the figure before', w.words === 'Up 84% on the 7 days before ($1,283)', w.words)
check('a fall says down', weekChange(50, 250).words === 'Down 75% on the 7 days before ($200)' && weekChange(50, 250).tone === 'down')
check('nothing before says so, never a percent', weekChange(40, 40).words === 'Nothing the 7 days before' && weekChange(40, 40).pct === null)
check('nothing at all is flat', weekChange(0, 0).tone === 'flat')
check('a window not read says nothing', weekChange(null, 300).words === '' && weekChange(20, undefined).words === '')
check('two windows that do not add up say nothing', weekChange(300, 200).words === '' && weekChange(300, 200).pct === null)
// Review, 2026-12-21: a few cents before must never read as thousands of percent.
check('a few cents before is said in dollars, never a giant percent', weekChange(250, 250.2).pct === null && /^Almost nothing the 7 days before \(\$0\.2/.test(weekChange(250, 250.2).words), weekChange(250, 250.2))
const p = paceWords(5250.8, 2360.44)
check('the month is said a day, and the week against it', p.words === '$175 a day. Your last 7 days ran at $337 a day, faster than your month.', p.words)
check('a slow week is said slow', paceWords(3000, 100).tone === 'down' && /slower than your month/.test(paceWords(3000, 100).words))
check('a month not read says nothing', paceWords(null, 50).words === '')

// 2. Pay changes.
check('a flat fee is read from TRYBE\u2019s words', payFigures('$217 per post').flat === 217)
check('a percent of sales is read', payFigures('5% of sales').sales === 5 && payFigures('7.5% of sales').sales === 7.5)
check('5% to 7.5% of sales is up 50%', JSON.stringify(payChangePct('5% of sales', '7.5% of sales')) === JSON.stringify({ pct: 50, dir: 'up' }))
check('$217 to $100 a post is down 54%', JSON.stringify(payChangePct('$217 per post', '$100 per post')) === JSON.stringify({ pct: -54, dir: 'down' }))
check('a fee that became a percent has no percent change', payChangePct('$50 per video', '10% of sales').pct === null)
// Review, 2026-12-21: a fee and a percent read together, never the fee alone.
check('a lower fee with a higher percent is neither up nor down', JSON.stringify(payChangePct('$25 per video + 5% of sales', '$20 per video + 15% of sales')) === JSON.stringify({ pct: null, dir: null }))
check('the same fee with a higher percent is up by the percent', JSON.stringify(payChangePct('$50 per video + 10% of sales', '$50 per video + 15% of sales')) === JSON.stringify({ pct: 50, dir: 'up' }))
check('both higher is up with no single percent', JSON.stringify(payChangePct('$50 per video + 10% of sales', '$60 per video + 15% of sales')) === JSON.stringify({ pct: null, dir: 'up' }))
check('words MVP cannot read give no change', payChangePct('Contact us', 'Ask the brand').pct === null && payChangePct(null, '$5').pct === null)

// 3. Where to focus.
const mine = [
  { id: 'a', name: 'Northwind', earned: 3683.5, sent: 210, approved: 182, pending: 14, rejected: 14 },
  { id: 'b', name: 'Driftwood', earned: 296.32, sent: 12, approved: 12, pending: 0, rejected: 0 },
  { id: 'c', name: 'Peak', earned: 314.51, sent: 33, approved: 33, pending: 0, rejected: 0 },
  { id: 'd', name: 'Kings', earned: 0, sent: 10, approved: 0, pending: 0, rejected: 10 },
]
const picks = focusPicks(mine, { id: 'z', name: 'Bright Bite', why: 'Pays 20% of sales.' })
check('three picks: top, film more, try next', picks.map((x) => x.tag).join(',') === 'top,more,next', picks)
check('the top brand is the one that paid most, with its share, per video and rate', picks[0].id === 'a' && picks[0].why === '86% of your pay in 30 days, $20 an approved video, 93% approved.', picks[0].why)
check('film more is the focus brand paying most an approved video', picks[1].id === 'b' && picks[1].why === '$25 an approved video and every video approved, from 12 sent in 30 days.', picks[1].why)
check('a dropped brand is never a pick', !picks.some((x) => x.id === 'd'))
check('try next carries the best bet\u2019s own reason', picks[2].id === 'z' && picks[2].why === 'Pays 20% of sales.')
check('nothing earned gives no top brand', focusPicks([{ id: 'q', name: 'Q', earned: 0, sent: 2, approved: 0, pending: 2, rejected: 0 }], null).length === 0)
check('a best bet already picked is not said twice', focusPicks(mine, { id: 'a', name: 'Northwind', why: 'x' }).filter((x) => x.id === 'a').length === 1)
check('the tags have words', FOCUS_TAG_WORDS.top === 'Your top brand' && FOCUS_TAG_WORDS.more === 'Film more' && FOCUS_TAG_WORDS.next === 'Try next')

// 4. Why a best bet.
const approvedIn = approvedCategories(mine, { a: ['Travel'], b: ['Personal Care', 'Bags'], c: ['Personal Care'], d: ['Personal Care'] })
check('approved brands are counted per category, a brand with no approval left out', approvedIn['Personal Care'] === 2 && approvedIn.Travel === 1 && approvedIn.Bags === 1, approvedIn)
const ctx = { approvedIn, days: 30, flatMiddle: 20, salesMiddle: 15 }
const r1 = betReason({ categories: ['Personal Care'], pay_text: '30% of sales', total_creators: 41, crowd: { level: 'open', why: '41 creators, 3 joined in 30 days: room for you.' }, meta_ads: 38, meta_fresh: true }, ctx)
check('the reason names the category, the pay against the middle, the room and the ads', r1.line === 'Personal Care, like 2 of the brands that approved your videos in the last 30 days. Pays 30% of sales, more than most TRYBE brands (the middle one pays 15%). 41 creators, 3 joined in 30 days: room for you. Running 38 Meta ads now.', r1.line)
check('its tags are pays and few creators', r1.tags.join(',') === 'pays,few')
const r2 = betReason({ categories: ['Toys'], pay_text: '$100 per approved video', crowd: { level: 'crowded', why: '400 creators' }, meta_ads: 5, meta_fresh: false }, ctx)
check('a flat fee over the middle is said in dollars', r2.line === 'Pays $100 a video, more than most TRYBE brands (the middle one pays $20).', r2.line)
check('a crowded brand gets no room tag, stale ads are not said', r2.tags.join(',') === 'pays' && !/Meta/.test(r2.line))
const r3 = betReason({ categories: ['Toys'], pay_text: '$10 per video', crowd: { level: 'open', why: '12 videos in 30 days (TRYBE gives no creator count): room for you.' } }, ctx)
check('pay under the middle is not praised', !/more than most/.test(r3.line) && !r3.tags.includes('pays'))
check('room judged by videos alone is Room for you, not Few creators', r3.tags.join(',') === 'room' && /^12 videos in 30 days/.test(r3.line), r3)
check('with no middle known, pay is never compared', betReason({ pay_text: '$500 per video' }, { ...ctx, flatMiddle: null }).line === '')
check('the tag words', BET_TAG_WORDS.pays === 'Pays more than most' && BET_TAG_WORDS.few === 'Few creators' && BET_TAG_WORDS.room === 'Room for you')

// My brands' two columns.
const s = brandShares([{ id: 'a', earned: 300, approved: 30 }, { id: 'b', earned: 100, approved: 0 }, { id: 'c', earned: null, approved: 4 }])
check('pay per approved video is earned over approved', s[0].perVideo === 10 && s[1].perVideo === null && s[2].perVideo === null)
check('the share counts only figures TRYBE gave', s[0].share === 0.75 && s[1].share === 0.25 && s[2].share === null)
check('nothing earned gives no shares', brandShares([{ id: 'x', earned: 0, approved: 1 }])[0].share === null)
const TBL = readFileSync('components/labs/TrybeMyBrandsTable.tsx', 'utf8')
check('a brand that paid nothing in a window shows 0%, never under 0.1%', /b\.share == null \|\| b\.share === 0 \?/.test(TBL))

// Wired through.
const H = readFileSync('components/labs/TrybeHome.tsx', 'utf8') + readFileSync('components/labs/TrybeHomeTop.tsx', 'utf8')
check('the home shows the money cards', /data-tour="home-tiles"/.test(H) && /weekChange\(/.test(H) && /paceWords\(/.test(H) && /Coming to you/.test(H) && /Last 7 days/.test(H) && /Last 30 days/.test(H))
check('the home says when it read TRYBE, with Read again', /Read from your TRYBE through SCOUT/.test(H) && /\} Read again\s*<\/button>/.test(H))
check('the home shows your brands\u2019 pay changes in percent', /payChangePct\(/.test(H) && /Your brands&rsquo; pay changed/.test(H))
check('the home shows where to focus', /focusPicks\(/.test(H) && /Where to focus/.test(H))
check('each best bet says why and can be passed', /betReason\(/.test(H) && /Not for me/.test(H) && /onPass/.test(H))
const M = readFileSync('components/labs/TrybeMyBrands.tsx', 'utf8') + readFileSync('components/labs/TrybeMyBrandsTable.tsx', 'utf8')
check('My brands has pay per approved video and share of earnings', /brandShares\(/.test(M) && /Pay per approved video/.test(M) && /Share of your earnings/.test(M))
const O = readFileSync('components/labs/TrybeOutreach.tsx', 'utf8')
check('the home is given the pass and the name', /onPass=\{/.test(O) && /myName=\{inbox\?\.myName/.test(O))

// Review, 2026-12-21.
const FREE = readFileSync('lib/trybe-free.ts', 'utf8')
check('why a best bet is open to TRYBE MVP Free and Plus (a read, no AI)', /'categories_of'/.test(FREE))
check('the 7 days and the 14 are read at one moment', /readWeekPair\(/.test(H) && /Promise\.all\(\[analyticsEarned\('7d'\), analyticsEarned\('14d'\)\]\)/.test(readFileSync('components/labs/useTrybeAds.ts', 'utf8')))
check('where to focus says why there is none: not read, or judged Drop', /TRYBE did not say what each brand paid you in the last 30 days/.test(H) && /approve\$\{paid30\.length === 1 \? 's' : ''\} too few of your videos/.test(H))
check('the table reads each window on its own, never a spinner that stays', /if \(w === 'all' \|\| rows\[w\] \|\| busy\[w\]\) return/.test(TBL) && /setBusy\(\(b\) => \(\{ \.\.\.b, \[w\]: false \}\)\)/.test(TBL))
check('Read again reads the table\u2019s windows afresh, and the table says when it read them', /kept\.clear\(\)/.test(TBL) && /read at \$\{new Date/.test(TBL))
check('the greeting waits for the wallet too', /pair === undefined \|\| wallet === null/.test(H))
check('a preview is never told to open What changed', /retry=\{yoursFailed !== 'a preview does not read it'\}/.test(H))


// UNSLOP POLISH (Seb, 2026-12-28, on the mockup: "black bar.. go").
{
  const T = readFileSync('components/labs/TrybeHomeTop.tsx', 'utf8')
  const B = readFileSync('components/labs/TrybeMyBrandsTable.tsx', 'utf8')
  check('the date is the title, never a greeting', !/Good morning|Good afternoon|Good evening/.test(T) && /<p className="text-\[13px\]" style=\{ui\.soft\}>Today<\/p>/.test(T))
  check('the accent is on the money card and the lead bet only: Read again and the other bets are quiet', (T.match(/background: 'var\(--accent\)'/g) || []).length === 2 && /style=\{lead \? \{ background: 'var\(--accent\)', color: '#fff' \} : \{ border:/.test(T))
  check('no capital-letter labels, tinted pay boxes or pills on the home top', !/uppercase/.test(T) && !/rounded-full px-/.test(T) && !/rgba\(5,150,105,0\.08\)/.test(T))
  check('number cards carry no small bars: the 7 days before is said in words', !/role="img"/.test(T) && /week\.words \|\|/.test(T))
  check('My brands: plain headings, the accent on the top brand only, MVP says as a dot and a word', !/uppercase/.test(B) && /background: i === 0 \? 'var\(--accent\)' : 'var\(--text-3, #71717A\)'/.test(B) && /<span className="w-1\.5 h-1\.5 rounded-full" style=\{\{ background: SAYS\[says\]\.color \}\}/.test(B))
}

if (fails.length) { console.error(`test-trybe-home-top: ${fails.length} failed\n - ${fails.join('\n - ')}`); process.exit(1) }
console.log('test-trybe-home-top: all passed')
