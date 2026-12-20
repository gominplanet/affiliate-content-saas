// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// PRO'S BRAND SCRIPTS: 100 SETS A MONTH (Seb, 2026-12-20: "Go with 100 sets a
// month for Pro"). Pro had no count, only its monthly AI ceiling, so the line
// "Pro writes as many sets as you need" was true only until the ceiling ran out.
// Pinned: the number, the words a Pro member reads, the gate in the TRYBE
// route (billing month, first-week quarter, team not counted, a count that
// fails lets the set through), the count on Brand scripts and the usage meter,
// and that no Free or Plus line still promises Pro sets without end.
import { readFileSync } from 'node:fs'
import { PRO_SCRIPTS_MONTHLY, PRO_BRAND_SCRIPTS, proScriptsWords, proTopLine, PAID_SCRIPTS_MONTHLY } from '../lib/trybe-plan'
import { freeScriptsLine, freeLeftWords } from '../lib/trybe-free'

const fails: string[] = []
const check = (name: string, ok: boolean | undefined) => { if (!ok) fails.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[\u2013\u2014]| - /

check('Pro has 100 sets a month, 1,000 scripts, and more than Plus', PRO_SCRIPTS_MONTHLY === 100 && PRO_BRAND_SCRIPTS === 1000 && PRO_SCRIPTS_MONTHLY > PAID_SCRIPTS_MONTHLY)
check('what is left is said in the billing month', proScriptsWords(40, 100, 'Jan 5') === '40 of 100 sets of brand scripts left this billing month.')
check('used up says when they come back', proScriptsWords(0, 100, 'Jan 5') === 'Your 100 sets of brand scripts for this billing month are used. They come back on Jan 5.')
check('used up with no billing date still says when', /when your next billing month starts\.$/.test(proScriptsWords(0, 100, null)))
check('not counted says the allowance, never a number it does not have', proScriptsWords(null, 100) === 'Pro: 100 sets of brand scripts a month.')
check('no dashes in the Pro words', ![proScriptsWords(3, 100, 'Jan 5'), proScriptsWords(0, 100, 'Jan 5'), proScriptsWords(null, 100)].some((w) => DASH.test(w)))

// The line at the top (Seb, 2026-12-20: "add the line at the top for pro").
check('the top line says what is left', proTopLine(60, 100, 'Jan 5') === 'Pro: 60 of 100 sets of brand scripts left this billing month.')
check('the top line at 0 says when they come back', proTopLine(0, 100, 'Jan 5') === 'Pro: all 100 sets of brand scripts for this billing month are used. They come back on Jan 5.')
check('the top line not counted says the allowance, no number', proTopLine(null, 100) === 'Pro: 100 sets of brand scripts a month.')
check('no dashes in the top line', ![proTopLine(60, 100, 'Jan 5'), proTopLine(0, 100, null), proTopLine(null, 100)].some((w) => DASH.test(w)))
{
  const C = read('components/labs/TrybeCreate.tsx')
  check('the top line is for Pro only, never beside Free\u2019s or Plus\u2019s box', /const proBanner = \(\) => !free && pro \? \(/.test(C) && /proTopLine\(pro\.left, pro\.monthly, pro\.resetsOn\)/.test(C))
  check('the top line is said with SCOUT and without it, before a brand is picked', (C.match(/\{freeBanner\(\)\}\n\s*\{proBanner\(\)\}/g) || []).length === 2)
}

// No Free or Plus line promises Pro sets without end any more.
check('the Plus scripts line says Pro has 100 sets a month', /Pro has 100 sets a month\.$/.test(freeScriptsLine(10, 50, 10)))
check('a used Free allowance says Pro has more, never as many as you need', /or Pro has more\.$/.test(freeLeftWords(0, 3, 'sets of brand scripts')))
for (const f of ['lib/trybe-free.ts', 'lib/trybe-plan.ts', 'lib/trybe-upsell.ts', 'components/labs/TrybeCreate.tsx', 'components/labs/TrybeOutreach.tsx', 'app/pricing/page.tsx', 'app/page.tsx']) {
  check(`${f}: no "as many as you need" promise for Pro`, !/Pro writes as many/.test(read(f)))
}

// The gate in the TRYBE route.
{
  const R = read('app/api/labs/trybe/route.ts')
  check('the gate counts Pro only, never the team', /const proWin = access === 'full' && tierNow !== 'admin'/.test(R))
  check('in Pro\u2019s billing month', /billingWindow\(\{ periodStart: \(intg\?\.subscription_period_start/.test(R))
  check('a quarter in the first 7 days', /monthly: introCap\(PRO_SCRIPTS_MONTHLY, subscribedAt\) \?\? PRO_SCRIPTS_MONTHLY/.test(R))
  check('only Brand scripts sets are counted, from the same rows as Plus', /if \(g\.proScripts && action === 'video_plan'\) \{\n    const left = await freeLeft\(admin, userId, PAID_CAPPED\.video_plan\.feature, g\.proScripts\.monthly, g\.proScripts\.since\)/.test(R))
  check('a count that fails lets the set through; a used month is refused with when it comes back', /if \(left !== null && left <= 0\) return NextResponse\.json\(\{ error: withIntroNote\(proScriptsWords\(0, g\.proScripts\.monthly, g\.proScripts\.resets\), g\.proScripts\.subscribedAt\)/.test(R))
  check('the page load says what is left', /const pro = g\.proScripts \? \{ scriptsLeft: await freeLeft\(/.test(R) && /access: g\.access, free, paid, pro \}\)/.test(R))
}
// Brand scripts shows it, and stops at 0.
{
  const C = read('components/labs/TrybeCreate.tsx')
  const O = read('components/labs/TrybeOutreach.tsx')
  check('TRYBE passes Pro\u2019s count to Brand scripts, never to Free or Plus', /setProInfo\(d\.access === 'full' && d\.pro \? d\.pro : null\)/.test(O) && /pro=\{!free && proInfo \? \{/.test(O))
  check('the quick scripts card says what is left on Pro', /\{!free && pro && <p[^\n]*proScriptsWords\(pro\.left, pro\.monthly, pro\.resetsOn\)/.test(C))
  check('Write quick scripts stops at 0 on Pro', /\(!free && !!pro && pro\.left === 0\)/.test(C))
  check('a set written refreshes the count on Pro', /onPlan=\{free \? \(\) => free\.onUsed\(\) : pro \? \(\) => pro\.onUsed\(\) : undefined\}/.test(C))
}
// The usage meter and the assistant say the same number.
check('the Pro usage meter shows sets of brand scripts', /push\('trybeScripts', 'Sets of brand scripts', await countFeatures\(\[PAID_CAPPED\.video_plan\.feature\]\), ic\(PRO_SCRIPTS_MONTHLY\)\)/.test(read('app/api/usage/summary/route.ts')))
check('the assistant knows Pro\u2019s number', /key === 'pro' \? `- TRYBE brand scripts: \$\{PRO_SCRIPTS_MONTHLY\} sets per month/.test(read('lib/assistant-features-doc.ts')))
check('the home page says Pro\u2019s number', /\(\$\{PRO_BRAND_SCRIPTS\.toLocaleString\('en-US'\)\} a month\)`/.test(read('app/page.tsx')))

// The usage page: the row says what it counts, and Pro (the top plan) is
// never sent to "See plans with more" or "Need more?" (Seb, 2026-12-20).
{
  const U = read('components/usage/YourUsage.tsx')
  check('the usage page says what a set of brand scripts is', /trybeScripts: 'Sets of 10 shooting scripts from TRYBE Brand scripts\. Each press of Write quick scripts uses 1\.'/.test(U))
  check('the usage page says what TRYBE requests are', /trybe_requests: '[^']+'/.test(U))
  check('Pro is offered no plan with more', /const morePlans = !isAdmin && summary\?\.tier !== 'pro'/.test(U)
    && (U.match(/\{morePlans && <> <Link href="\/billing" className="underline font-semibold">See plans with more<\/Link><\/>\}/g) ?? []).length === 2
    && /\{morePlans && <> Need more\?/.test(U) && !/\{!isAdmin && <>/.test(U))
  check('the daily section does not call TRYBE requests an outside allowance', !/These share an allowance an outside service gives all of MVP/.test(U))
  const W = (U.match(/const WHAT[\s\S]*?\n\}/) ?? [''])[0]
  check('the usage descriptions use no dashes', !DASH.test(W))
}

if (fails.length) {
  console.error(`test-pro-brand-scripts: ${fails.length} failed:\n  ${fails.join('\n  ')}`)
  process.exit(1)
}
console.log('test-pro-brand-scripts: all checks passed')
