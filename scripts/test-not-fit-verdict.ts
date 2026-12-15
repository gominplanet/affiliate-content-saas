/**
 * NEVER "STRONG BET" UNDER "NOT A FIT" (Seb, 2026-12-15, Olphoria's page:
 * "how can mvp say it's a strong bet and recommend it.. but then above say:
 * MVP judged it not a fit for your channel. we can't have both statement at
 * the same time"). The six on a brand's page rate the brand for any creator;
 * the fit is about this member's channel. When MVP judged it not a fit, the
 * headline says so, the score stays as what it is, grey, and every list's
 * verdict chip says "Not a fit for you" instead of a pick.
 *
 * Run: npx tsx scripts/test-not-fit-verdict.ts
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { scorecard, verdictOf, type ScoreInput } from '../lib/trybe-dossier'
import { verdictLine, NOT_FIT_WORDS } from '../lib/trybe-pick'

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
  check('the page passes its not-a-fit standing to the verdict, and greys the ring', /const verdict = verdictOf\(dims, \{ notFit: status === 'not_fit' \}\)/.test(D) && /<ScoreRing score=\{verdict\.score\} label="of 100" muted=\{!!verdict\.notFit\} \/>/.test(D)
    && /grade: Grade = score == null \|\| muted \? 'unknown'/.test(read('components/labs/trybe-ui.tsx')))

  console.log('\nThe lists')
  check('a pick chip for a brand not a fit says so, whatever its score', verdictLine('strong', true, true) === NOT_FIT_WORDS && verdictLine('good', false, true) === 'Not a fit for you' && verdictLine('strong', true) === 'Strong pick, apply now')
  const F = read('components/labs/TrybeFinderControls.tsx')
  check('the chip takes notFit and drops the score from its face', /notFit = false \}: \{ score: number \| undefined; read: number \| undefined; untouched\?: boolean;/.test(F) && /if \(notFit\) \{[\s\S]{0,400}verdictLine\(v, untouched, true\)/.test(F))
  const O = read('components/labs/TrybeOutreach.tsx')
  check('Find brands\' cards and picks pass the brand\'s standing', (O.match(/notFit=\{b\.status === 'not_fit'\}/g) || []).length === 2)
  check('For you, Best new, the peek and the table pass it too', /notFit=\{card\.status === 'not_fit'\}/.test(read('components/labs/TrybeForYou.tsx')) && /notFit=\{actions\?\.mineOf\(b\.brand_id\)\?\.status === 'not_fit'\}/.test(read('components/labs/TrybeBestNew.tsx'))
    && /notFit=\{\(actions\?\.mineOf\(brand\.brand_id\)\?\.status \?\? brand\.status\) === 'not_fit'\}/.test(read('components/labs/TrybeBrandPeek.tsx')) && /verdictLine\(v, b\.standing === 'untouched', notFit\)/.test(read('components/labs/TrybeBrandTable.tsx')))
  const T = read('components/labs/TrybeTopBoard.tsx')
  check('the Top 100 board\'s fit pill and dots say not a fit too', /if \(liveStatusOf\(id\) === 'not_fit'\) return NOT_FIT_WORDS/.test(T) && /liveStatusOf\(id\) === 'not_fit' \? 'skip'/.test(T) && /FIT_LOOK\[fitOf\(r\.b\.id\) \?\? 'unknown'\]/.test(T) && /FIT_LOOK\[fitOf\(b\.id\) \?\? 'unknown'\]\.bar/.test(T))

  if (failed) { console.log(`\n❌ not-fit-verdict: ${failed} failed`); process.exit(1) }
  console.log('\n✅ not-fit-verdict: a brand MVP judged not a fit for your channel is never called a strong bet or a strong pick beside it')
}
main()
