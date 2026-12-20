// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE FREE WEEK RUNS AT A QUARTER OF EACH MONTHLY ALLOWANCE (Seb, 2026-12-16:
// "Cut the free week to a quarter"). The copy has said "each" since
// 2026-10-18, but only seven caps went through lib/tier effectiveCap: posts,
// thumbnails, pins, Instagram, Facebook, Ask MVP and brand pitches. Clip
// Factory, find moments, Scriptwriter, YouTube Co-Pilot, Photobooth and TRYBE
// requests stayed full from day one. Each gate and each number a member sees
// now makes the same cut.
import { readFileSync } from 'node:fs'
import { introCap, withIntroNote, INTRO_SHARE } from '../lib/intro-allowance'
import { TIERS } from '../lib/tier'
import { SHORTS_MONTHLY_CAP } from '../lib/usage-cap'
import { FIND_MOMENTS_PER_MONTH } from '../lib/find-moments-limit'
import { MAX_DAILY_CAP } from '../lib/trybe-outreach'

const fails: string[] = []
const check = (name: string, ok: boolean | undefined, detail?: unknown) => { if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (f: string) => readFileSync(f, 'utf8')

const now = new Date('2027-01-10T12:00:00.000Z')
const inWeek = '2027-01-08T12:00:00.000Z'   // joined two days ago
const after = '2026-12-20T12:00:00.000Z'    // joined three weeks ago
const q = (cap: number) => Math.max(1, Math.floor(cap * INTRO_SHARE))

// ── the numbers ──────────────────────────────────────────────────────────────
const P = TIERS.pro
const expect: Array<[string, number, number]> = [
  ['Clip Factory', SHORTS_MONTHLY_CAP, 37],
  ['find moments', FIND_MOMENTS_PER_MONTH, 7],
  ['Scriptwriter', P.scriptsPerMonth as number, 30],
  ['YouTube Co-Pilot', P.metadataGensPerMonth as number, 50],
  ['Photobooth', P.photoboothPerMonth as number, 5],
  ['TRYBE requests a day', MAX_DAILY_CAP, 50],
]
for (const [name, cap, want] of expect) {
  check(`${name}: ${cap} a month becomes ${want} in the free week`, introCap(cap, inWeek, now) === want && q(cap) === want, { cap, got: introCap(cap, inWeek, now) })
  check(`${name}: full again after the free week`, introCap(cap, after, now) === cap)
}
check('a member whose start was never recorded is never cut', introCap(150, null, now) === 150)

// ── the message says why the number is lower ─────────────────────────────────
check('a cap message in the free week carries the first-week sentence',
  /quarter of each monthly allowance/.test(withIntroNote('You\'ve rendered all 37 Shorts.', inWeek, now)))
check('and after it, the message is left as it was',
  withIntroNote('You\'ve rendered all 150 Shorts.', after, now) === 'You\'ve rendered all 150 Shorts.')

// ── every gate makes the cut ────────────────────────────────────────────────
const RENDER = read('app/api/youtube/shorts/render/route.ts')
check('Clip Factory claims renders against the cut cap',
  /const capLimit = introCap\(shortsCapFor\(tier\), subscribedAt\)/.test(RENDER) && /p_cap: capLimit/.test(RENDER) && /withIntroNote\(`You've rendered all/.test(RENDER))
check('and its counter shows the same number',
  /introCap\(shortsCapFor\(tier\), await subscribedAtFor\(allowanceId\)\)/.test(read('app/api/youtube/shorts/usage/route.ts')))
const FIND = read('lib/find-moments-limit.ts')
check('find moments cuts the monthly allowance only, never the legacy daily one',
  /per === 'month' \? \(introCap\(allowance\.limit, subscribedAt\) \?\? allowance\.limit\) : allowance\.limit/.test(FIND) && /select\('\*'\)/.test(FIND))
const TIER = read('lib/tier.ts')
const scriptFn = TIER.slice(TIER.indexOf('export async function checkScriptUsage'), TIER.indexOf('export async function checkDealsUsage'))
check('Scriptwriter cuts its cap and reads the start date',
  /const cap = introCap\(TIERS\[tier\]\.scriptsPerMonth, subscribedAt\)/.test(scriptFn) && /\.select\('\*'\)/.test(scriptFn) && /withIntroNote\(/.test(scriptFn))
const META = read('app/api/youtube/generate-metadata/route.ts')
check('YouTube Co-Pilot cuts its cap',
  /introCap\(TIERS\[tier\]\.metadataGensPerMonth, subscribedAt\)/.test(META) && /withIntroNote\(`You've used all \$\{metaCap\.limit\} Co-Pilot/.test(META))
const PHOTO = read('app/api/photobooth/route.ts')
check('Photobooth cuts its cap',
  /const limit = introCap\(TIERS\[tier\]\.photoboothPerMonth, subscribedAt\)/.test(PHOTO) && /withIntroNote\(`You've used all \$\{usage\.limit\} Photobooth/.test(PHOTO))
const TRYBE = read('app/api/labs/trybe/route.ts')
check('TRYBE requests: a Pro member\'s free week sends a quarter of 200',
  /const proDailyCap = access === 'full' \? \(introCap\(MAX_DAILY_CAP, subscribedAt\) \?\? MAX_DAILY_CAP\) : MAX_DAILY_CAP/.test(TRYBE))
check('at the send claim and on the page',
  /const base = withProDailyCap\(await readSettings\(admin, ownerId\), g\.proDailyCap\)/.test(TRYBE)
  && /readSettings\(admin, ownerId\)\.then\(\(r\) => withProDailyCap\(r, g\.proDailyCap\)\)/.test(TRYBE)
  && /g\.trialing \? caps\.dailySends : g\.proDailyCap/.test(TRYBE))
check('and the daily usage list shows it, for Pro only',
  /const cap = access === 'full' \? \(introCap\(planCap,/.test(read('app/api/usage/daily/route.ts')))

// ── the usage page shows the cut numbers ────────────────────────────────────
const SUM = read('app/api/usage/summary/route.ts')
for (const [label, re] of [
  ['Shorts', /push\('shorts', 'Shorts', shorts, ic\(SHORTS_MONTHLY_CAP\)\)/],
  ['Photobooth', /push\('photobooth', 'Photobooth', preview\(photo, 4\), ic\(refPlan\.photoboothPerMonth\)\)/],
  ['YT metadata', /push\('metadata', 'YT metadata', preview\(meta, 60\), ic\(refPlan\.metadataGensPerMonth\)\)/],
  ['Scripts', /push\('scripts', 'Scripts', preview\(scripts, 8\), ic\(refPlan\.scriptsPerMonth\)\)/],
] as Array<[string, RegExp]>) {
  check(`the usage page shows ${label} at the free-week number`, re.test(SUM))
}

if (fails.length) {
  console.error(`\n❌ free-week: ${fails.length} failure(s)\n`)
  for (const f of fails) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log('✅ free-week: every monthly allowance runs at a quarter in the first 7 days (Clip Factory 37, find moments 7, Scriptwriter 30, Co-Pilot 50, Photobooth 5, TRYBE 50 a day), and each cap message says why')
