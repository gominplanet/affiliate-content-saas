// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EACH VIDEO'S HOOK RATE, AND YOUR BEST HOOKS INTO THE SCRIPT WRITER (Seb,
// 2026-12-04: "We could do better with hook rate per video"). The per-video
// answer as Seb pasted it (GET /backend/api/creator/v2/analytics/submissions,
// its signed stream link left out), read exactly; then lib/trybe-my-hooks.

import { readFileSync } from 'node:fs'
import { readAdVideos } from '../lib/trybe-ads'
import { hookCandidates, openingLine, myHooksForPlan, myHooksBlock, MY_HOOKS_MAX } from '../lib/trybe-my-hooks'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 400)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

// Seb's first row, as TRYBE sent it (stream link left out; thumbnail neutral).
const SEB = {
  success: true,
  currencyContext: { displayCurrency: 'USD', baseCurrency: 'USD', exchangeRate: 1 },
  data: [{
    id: '3570cc24-85eb-47e9-945d-bff0ea661fd3',
    thumbnailUrl: 'https://cdn.jointrybe.com/thumb.jpg',
    stream720Url: null, stream1080Url: null,
    brand: { id: '9743c213-8e6f-4f7c-83a1-c6cd86ee2f43', name: 'NOBL', logoUrl: 'https://cdn.jointrybe.com/logo.png' },
    createdAt: '2026-11-22T02:42:18.599Z',
    ctr: 14.5, hookRate: 33.3, earnings: 522.26,
    platforms: ['meta', 'applovin'],
    notReportedBy: { hookRate: ['applovin'] },
    notReportedReasons: { hookRate: 'Not reported by AppLovin' },
    unreportedMetrics: [],
  }],
  message: 'Analytics submissions retrieved successfully',
  pagination: { page: 1, limit: 20, total: 14, totalPages: 1 },
}

// ── each video, read by TRYBE's own names ──
const [v] = readAdVideos(SEB)
check('the video, its brand, its hook rate, click rate and earnings, as TRYBE sent them', v?.id === '3570cc24-85eb-47e9-945d-bff0ea661fd3' && v.brand === 'NOBL' && v.brandId === '9743c213-8e6f-4f7c-83a1-c6cd86ee2f43' && v.hookRate === 33.3 && v.ctr === 14.5 && v.earned === 522.26 && v.thumbnail === 'https://cdn.jointrybe.com/thumb.jpg', v)

// ── the best hooks ──
const vids = [
  { id: 'a', hookRate: 33.3, earned: 522, brand: 'NOBL' },
  { id: 'b', hookRate: 89, earned: 186, brand: 'NOBL' },
  { id: 'c', hookRate: null, earned: 900, brand: 'X' },
  { id: 'd', hookRate: 66, earned: 211, brand: 'NOBL' },
  { id: 'e', hookRate: 66, earned: 300, brand: 'BRYN' },
]
check('best hook rate first, earnings break a tie, and a video with no hook rate (TikTok, AppLovin) is never one', hookCandidates(vids).map((x) => x.id).join('') === 'beda', hookCandidates(vids).map((x) => x.id))

check('how a script opens: its first sentence', openingLine('I almost skipped this serum. Then my skin changed.') === 'I almost skipped this serum.')
check('or its first line', openingLine('\n  My skin at 7am vs 7pm\nThe rest of it') === 'My skin at 7am vs 7pm')
check('nothing, or a scrap, is not a hook', openingLine('') === null && openingLine('Hi.') === null && openingLine(null) === null)
check('a long opening is cut at a word', (openingLine('word '.repeat(60)) || '').length <= 160)

// ── what reaches the writer ──
const sent = myHooksForPlan([
  { line: 'Nobody told me this about knee braces', hookRate: 89, brand: 'NOBL' },
  { line: 'short', hookRate: 50 },
  { line: 'A real line with no rate' },
  { line: 'A line with a silly rate', hookRate: 400 },
  ...Array.from({ length: 8 }, (_, i) => ({ line: `Another opening line number ${i}`, hookRate: 30 + i })),
])
check('only real lines with a real hook rate, at most five', sent.length === MY_HOOKS_MAX && sent[0].line === 'Nobody told me this about knee braces' && sent[0].hookRate === 89 && sent[0].brand === 'NOBL' && !sent.some((h) => h.line === 'short' || h.line.includes('silly') || h.line.includes('no rate')))
check('anything else sent is nothing', myHooksForPlan('x').length === 0 && myHooksForPlan(null).length === 0)
const block = myHooksBlock(sent.slice(0, 2))
check('the writer is told to open the same way, never with the same words, each with its rate', /THE CREATOR'S OWN HOOKS THAT STOPPED PEOPLE/.test(block) && /Never reuse their words\./.test(block) && /1\. "Nobody told me this about knee braces" \(89% hook rate, NOBL\)/.test(block))

// ── where it is ──
const R = read('app/api/labs/trybe/route.ts')
check('the brand script writer reads them and puts them in the prompt', /const myHooks = myHooksForPlan\(body\.myHooks\)/.test(R) && /\$\{myHooks\.length \? `\\n\\n\$\{myHooksBlock\(myHooks\)\}` : ''\}/.test(R) && (R.match(/fromMyHooks: myHooks\.length/g) || []).length === 2)
const V = read('components/labs/TrybeVideoIdeas.tsx'), W = read('components/labs/TrybeWeek.tsx')
check('both places that write brand scripts send them', /const myHooks = canRead \? await readMyHooks\(\) : \[\]\s*const d = await api\(\{ action: 'video_plan', myHooks,/.test(V) && /const myHooks = canRead \? await readMyHooks\(\) : \[\]\s*const d = await post\(\{ action: 'video_plan', myHooks,/.test(W))
check('and the page says when they went in, never when they did not', /d\.fromMyHooks \? `Opened the way your \$\{d\.fromMyHooks\} best-hooking video/.test(V))
const RD = read('components/labs/trybe-my-hooks-read.ts')
check('read through SCOUT from the videos’ own scripts, kept 15 minutes, never throwing', /readAds\('30d'\)/.test(RD) && /\/backend\/api\/creator\/v2\/submissions\/\$\{encodeURIComponent\(v\.id\)\}\/script/.test(RD) && /KEEP_MS = 15 \* 60_000/.test(RD) && /catch \{\s*return \[\]/.test(RD))

if (failures.length) { console.error(`trybe my hooks: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('trybe my hooks: each video read by TRYBE’s own names, and the creator’s best hooks sent to the script writer to open the same way, never with the same words')
