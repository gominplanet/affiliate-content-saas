/**
 * WHY A REACH READ FAILED IS KEPT (2026-12-20). Instagram reach reads failed
 * every day from Dec 15 and MVP kept no reason, so Pulse could only say
 * "could not be read". Instagram's own words now go on the post's row
 * (reach_samples.note) and Pulse shows the newest one per platform.
 *
 * Fakes Instagram's answers; never calls it.
 *
 *   npx tsx scripts/test-reach-why.ts
 */
import { readFileSync } from 'node:fs'
import { readMediaInsights, getMediaInsights } from '../services/instagram'

const fails: string[] = []
let passed = 0
const check = (name: string, ok: boolean) => { if (ok) passed++; else fails.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')

const TOKEN = 'IGTESTTOKEN123'
const answer = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const realFetch = globalThis.fetch

async function main() {
  // Instagram refuses: its own message and code come back, never the token.
  globalThis.fetch = answer(400, { error: { message: `Error validating access token: Session has expired. Token ${TOKEN} is no longer valid.`, code: 190, error_subcode: 463 } }) as typeof fetch
  const refused = await readMediaInsights({ mediaId: '1', accessToken: TOKEN })
  check('a refusal keeps Instagram\u2019s own words and code', !refused.ok && /^Instagram said: Error validating access token/.test(refused.why) && /\(code 190, 463\)$/.test(refused.why))
  check('the reason never carries the token', !refused.ok && !refused.why.includes(TOKEN) && refused.why.includes('[token]'))
  check('getMediaInsights still answers null on a refusal', (await getMediaInsights({ mediaId: '1', accessToken: TOKEN })) === null)

  // A refusal with no body says the status.
  globalThis.fetch = (async () => new Response('not json', { status: 500 })) as typeof fetch
  const bare = await readMediaInsights({ mediaId: '1', accessToken: TOKEN })
  check('a refusal with no message says the status', !bare.ok && /it answered 500 with no message/.test(bare.why))

  // A network failure says so.
  globalThis.fetch = (async () => { throw new TypeError('fetch failed') }) as typeof fetch
  const down = await readMediaInsights({ mediaId: '1', accessToken: TOKEN })
  check('no answer at all is said as MVP could not reach Instagram', !down.ok && down.why === 'MVP could not reach Instagram.')

  // A good answer still reads every metric.
  globalThis.fetch = answer(200, { data: [{ name: 'reach', values: [{ value: 420 }] }, { name: 'views', values: [{ value: 900 }] }, { name: 'saved', values: [{ value: 7 }] }] }) as typeof fetch
  const good = await readMediaInsights({ mediaId: '1', accessToken: TOKEN })
  check('a good answer reads reach, views and saves', good.ok && good.insights.reach === 420 && good.insights.plays === 900 && good.insights.saves === 7 && good.insights.likes === null)
  globalThis.fetch = realFetch

  const C = read('app/api/cron/collect-reach/route.ts')
  check('the collector keeps the reason on the post', /const f = await bumpAttempt\(admin, row\.id, why\)/.test(C) && /update\(why \? \{ \.\.\.change, note: why \} : change\)/.test(C))
  check('a missing note column still counts the attempt', /if \(error && why\) await admin\.from\('reach_samples'\)\.update\(change\)/.test(C))
  check('a dead connection says to reconnect Instagram', /looksLikeDeadToken\(read\.why\) \? ' Reconnect Instagram under Setup, Socials\.'/.test(C))
  check('no Instagram connection is said, not silent', /This account has no Instagram connection to read it with/.test(C))
  const S = read('app/api/pulse/summary/route.ts')
  check('Pulse reads the newest refused post\u2019s reason per platform', /select\('platform,status,hashtags,posted_at,note,attempts'\)/.test(S) && /failWhy: RESULTS_FROM\.has\(p\.key\) \? failWhy\.get\(p\.key\)\?\.why \?\? null : null/.test(S))
  check('Pulse still shows its counts before migration 434', /if \(recentErr\) \(\{ data: recentRows \} = await admin\.from\('reach_samples'\)\.select\('platform,status,hashtags,posted_at'\)/.test(S))
  check('Pulse shows the reason under the platform', /Last read refused\. \{p\.failWhy\}/.test(read('components/pulse/PulsePanel.tsx')))

  if (fails.length) { console.error(`reach why: ${fails.length} failed`); for (const f of fails) console.error('  \u2717 ' + f); process.exit(1) }
  console.log(`reach why: all ${passed} checks passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
