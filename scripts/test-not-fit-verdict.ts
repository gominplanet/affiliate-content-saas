/**
 * NEVER "STRONG BET" UNDER "NOT A FIT" (Seb, 2026-12-15, Olphoria's page:
 * "how can mvp say it's a strong bet and recommend it.. but then above say:
 * MVP judged it not a fit for your channel. we can't have both statement at
 * the same time"). The six on a brand's page rate the brand for any creator;
 * the fit is about this member's channel. When MVP judged it not a fit, the
 * headline says so, the score stays as what it is, grey, and every list's
 * verdict chip says "Not a fit for you" instead of a pick.
 *
 * THE SIX DECIDE, UNLESS YOUR NICHE SAYS NO NOW (Seb, same day: his outreach
 * setup had no niche at all, so Olphoria's "not a fit" came from a niche set
 * before; "feels like the six is a proper way to determine if a brand should
 * be applied to"). A "not a fit" counts only when judged against the niche
 * saved now; an earlier one is said as earlier, and the six decide.
 *
 * Run: npx tsx scripts/test-not-fit-verdict.ts
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { scorecard, verdictOf, type ScoreInput } from '../lib/trybe-dossier'
import { verdictLine, NOT_FIT_WORDS, NEW_BRAND_WORDS } from '../lib/trybe-pick'
import { notFitNow, nicheOfKey, prefsKey } from '../lib/trybe-outreach'

let failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`  ✓ ${name}`)
  else { failed++; console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail).slice(0, 600)}` : ''}`) }
}
const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')
const DASH = /[–—]|\s-\s/

function main() {
  console.log('\nThe brand page')
  const good: ScoreInput = {
    pay: { dollars: 46, short: '$46 a video', basis: 'members' },
    meta: { count: 170, own: true, fresh: true, top100Hits: 3 },
    samples: { trybe: null, products: { open: 3, total: 6 }, pool: { shown: true, members: 5, arrivedRate: 85, medianDays: 6, waitingLong: 1, why: null } },
    pool: { approvalRate: 0.7, reviewDays: 4, slowShare: 0.1 },
    crowd: { level: 'filling', why: '14 joined in 30 days' },
    replies: null,
  }
  const dims = scorecard(good)
  const fit = verdictOf(dims)
  const notFit = verdictOf(dims, { notFit: true })
  check('a fit brand still reads as a strong bet', fit.word === 'Strong bet' && !fit.notFit, fit)
  check('the same brand judged not a fit never says "Strong bet"', notFit.word === 'Not a fit for your channel' && notFit.notFit === true && !/Strong bet|Worth a try/.test(notFit.word + notFit.line), notFit)
  check('its score stays, said as the brand\'s for its niche, with its best and weakest', notFit.score === fit.score && new RegExp(`^As a brand it scores ${fit.score} of 100 for creators in its niche, but MVP judged it not a fit for yours\\. Best: `).test(notFit.line) && !DASH.test(notFit.line), notFit.line)
  const thin = verdictOf(scorecard({ pay: { dollars: null, short: null, basis: null }, meta: { count: null, own: false, fresh: false, top100Hits: null }, samples: { trybe: null, products: null, pool: null }, pool: null, crowd: null, replies: null }), { notFit: true })
  check('not a fit with too little read: said, with no score', thin.score === null && thin.word === 'Not a fit for your channel' && /read too little to score/.test(thin.line), thin)
  const D = read('components/labs/TrybeDossier.tsx')
  check('the page passes its not-a-fit standing to the verdict only when judged for the niche saved now, and greys the ring', /const verdict = verdictOf\(dims, \{ notFit: status === 'not_fit' && d\?\.you\.fitNow === true, isNew: !!listing\?\.is_new \}\)/.test(D) && /<ScoreRing score=\{verdict\.score\} label="of 100" muted=\{!!verdict\.notFit\} \/>/.test(D)
    && /grade: Grade = score == null \|\| muted \? 'unknown'/.test(read('components/labs/trybe-ui.tsx')))

  console.log('\nOnly for the niche saved now')
  const now = prefsKey(['Beauty'], ['serum'])
  check('judged against the niche saved now: counts', notFitNow('not_fit', now, now) && notFitNow('not_fit', prefsKey(['beauty'], ['SERUM']), now))
  check('judged against a niche set before: not counted', !notFitNow('not_fit', prefsKey(['Pets'], []), now) && !notFitNow('not_fit', null, now))
  check('no niche saved now (Seb\'s setup): nothing is not a fit', !notFitNow('not_fit', prefsKey([], []), prefsKey([], [])) && !notFitNow('not_fit', prefsKey(['Pets'], []), prefsKey([], [])))
  check('only a "not a fit" is one', !notFitNow('new', now, now) && !notFitNow('sent', now, now))
  const back = nicheOfKey(prefsKey(['Home & Kitchen', 'Pets'], ['dog toys']))
  check('the niche it was judged against is read back from its key', JSON.stringify(back) === JSON.stringify({ categories: ['home & kitchen', 'pets'], keywords: ['dog toys'] }) && nicheOfKey(null) === null && nicheOfKey('#')?.categories.length === 0)
  const R = read('app/api/labs/trybe/route.ts')
  check('the brand page read says whether the verdict is for the niche saved now, and which niche it was', /fitNow: !!nicheNow && notFitNow\(mine\?\.status, mine\?\.fit_prefs, prefsKey\(nicheNow\.categories, nicheNow\.keywords\)\),/.test(R) && /fitFor: nicheOfKey\(mine\?\.fit_prefs\), nicheSet: /.test(R) && /select\('status, sent_at, replied_at, drafted_at, fit_score, fit_reason, fit_prefs'\)/.test(R))
  check('an earlier verdict is said as earlier, and that it no longer counts', /d\.fitNow \? 'MVP judged it not a fit for your channel\.' : oldFit\(d\)/.test(D) && /An earlier fit check said it was not a fit\$\{forWhat\}\. \$\{now\}, so that check no longer counts here\./.test(D) && /'Your outreach setup has no niche now'/.test(D) && /d\.you\.fitNow \? 'Why' : 'What it said then'/.test(D))

  console.log('\nThe lists')
  check('a pick chip for a brand not a fit says so, whatever its score', verdictLine('strong', true, true) === NOT_FIT_WORDS && verdictLine('good', false, true) === 'Not a fit for you' && verdictLine('strong', true) === 'Strong pick, apply now')
  const F = read('components/labs/TrybeFinderControls.tsx')
  check('the chip takes notFit and drops the score from its face', /notFit = false, isNew = false \}: \{ score: number \| undefined; read: number \| undefined; untouched\?: boolean;/.test(F) && /if \(notFit\) \{[\s\S]{0,400}verdictLine\(v, untouched, true\)/.test(F))
  const O = read('components/labs/TrybeOutreach.tsx')
  check('Find brands\' cards and picks say not a fit only for the niche saved now', (O.match(/notFit=\{notFitIds\.has\(b\.brand_id\)\}/g) || []).length === 2 && /const notFitIds = useMemo\(\(\) => new Set\(brands\.filter\(b => notFitNow\(b\.status, b\.fit_prefs, savedKey\)\)/.test(O) && /draft: b\.draft, notFit: notFitIds\.has\(id\) \}/.test(O))
  check('Best new, the peek and the table ask the same', /notFit=\{!!actions\?\.mineOf\(b\.brand_id\)\?\.notFit\}/.test(read('components/labs/TrybeBestNew.tsx'))
    && /notFit=\{!!actions\?\.mineOf\(brand\.brand_id\)\?\.notFit\}/.test(read('components/labs/TrybeBrandPeek.tsx')) && /const notFit = !!actions\?\.mineOf\(String\(b\.brand_id\)\)\?\.notFit/.test(read('components/labs/TrybeBrandTable.tsx')) && /verdictLine\(v, b\.standing === 'untouched', notFit, !!b\.is_new\)/.test(read('components/labs/TrybeBrandTable.tsx')))
  check('For you never deals a brand judged not a fit', /notFit=\{card\.status === 'not_fit'\}/.test(read('components/labs/TrybeForYou.tsx')) && /'not_fit'\]\)/.test(read('lib/trybe-foryou.ts')))
  const T = read('components/labs/TrybeTopBoard.tsx')
  check('the Top 100 board\'s fit pill and dots say not a fit too, for the niche saved now only', /const notFitOf = \(id: string\) => !!actions\?\.mineOf\(id\)\?\.notFit/.test(T) && /if \(notFitOf\(id\)\) return NOT_FIT_WORDS/.test(T) && /notFitOf\(id\) \? 'skip'/.test(T) && /if \(s === 'not_fit' && !notFitOf\(id\)\) return 'Not a fit for an earlier niche'/.test(T) && /FIT_LOOK\[fitOf\(r\.b\.id\) \?\? 'unknown'\]/.test(T) && /FIT_LOOK\[fitOf\(b\.id\) \?\? 'unknown'\]\.bar/.test(T))

  // ── A brand new on TRYBE is too early to tell (Seb, 2026-12-16) ──
  console.log('\nBrand new on TRYBE')
  const little: ScoreInput = { pay: { dollars: null, short: '11% of sales', basis: 'terms' }, meta: { count: null, own: false, fresh: false, top100Hits: null }, samples: { trybe: null, products: null, pool: null }, pool: null, crowd: null, replies: null } as unknown as ScoreInput
  const dimsLittle = scorecard(little)
  const newV = verdictOf(dimsLittle, { isNew: true }), oldV = verdictOf(dimsLittle)
  check('a new brand with too little read says Brand new on TRYBE (too early to tell)', newV.score == null && newV.word === 'Brand new on TRYBE (too early to tell)' && /^It joined TRYBE lately, so creators have not worked with it long enough to judge it yet\. MVP has read \d of the 6 things/.test(newV.line), newV)
  check('an older brand MVP knows little about keeps Not enough read, never called new', oldV.word === 'Not enough read', oldV.word)
  check('a new brand that is scored keeps its score words', verdictOf(scorecard(good), { isNew: true }).score != null && verdictOf(scorecard(good), { isNew: true }).word !== NEW_BRAND_WORDS)
  check('not a fit still leads over new', verdictOf(dimsLittle, { isNew: true, notFit: true }).word === 'Not a fit for your channel')
  check('the cards, table and Best new say it too, only for a new brand', verdictLine('unknown', true, false, true) === NEW_BRAND_WORDS && verdictLine('unknown', true) === 'Limited data so far' && verdictLine('strong', true, false, true) === 'Strong pick, apply now'
    && /isNew: !!listing\?\.is_new \}/.test(read('components/labs/TrybeDossier.tsx')) && /verdictLine\(v, b\.standing === 'untouched', notFit, !!b\.is_new\)/.test(read('components/labs/TrybeBrandTable.tsx'))
    && /notFit=\{!!actions\?\.mineOf\(b\.brand_id\)\?\.notFit\} isNew \/>/.test(read('components/labs/TrybeBestNew.tsx')) && (read('components/labs/TrybeOutreach.tsx').match(/isNew=\{!!b\.is_new\} \/>/g) || []).length === 2
    && /isNew=\{!!brand\.is_new\}/.test(read('components/labs/TrybeBrandPeek.tsx')) && /isNew=\{!!card\.is_new\}/.test(read('components/labs/TrybeForYou.tsx')))
  check('no dash in the new words', !DASH.test(NEW_BRAND_WORDS + newV.line))

  if (failed) { console.log(`\n❌ not-fit-verdict: ${failed} failed`); process.exit(1) }
  console.log('\n✅ not-fit-verdict: a brand judged not a fit for the niche saved now is never called a strong bet beside it, and an earlier niche’s verdict never overrides the six')
}
main()
