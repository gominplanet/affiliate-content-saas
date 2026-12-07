// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A LIMIT IS NOT A LOGIN (Seb, 2026-12-07, Alejandro: "I do still see the
// reconnect to youtube too every time").
//
// Two things kept asking members to reconnect YouTube:
//   1. Home's "MVP is now verified by Google, reconnect once" card showed to
//      every member with YouTube connected, and reconnecting never hid it
//      (only its X did, in that one browser). It is retired.
//   2. The red "needs reconnecting" alert read YouTube's 403 for a used-up
//      quota or upload limit as an expired login. Reconnecting never lifts a
//      limit, so the next posts failed the same way and the alert came back.
//
// Run: npx tsx scripts/test-youtube-reconnect-limits.ts
import { existsSync, readFileSync } from 'node:fs'
import { getDeadChannels } from '../lib/channel-health'
import { buildCheckup } from '../lib/reconnect-checkup'

const read = (p: string) => readFileSync(p, 'utf8')
const fails: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) fails.push(`${name}${detail !== undefined ? ` ${JSON.stringify(detail)}` : ''}`) }

type Row = { platform: string; status: string; error_message: string | null; updated_at: string }
function db(rows: Row[]) {
  const q: Record<string, unknown> = {}
  for (const k of ['select', 'eq', 'in', 'order']) q[k] = () => q
  q.limit = async () => ({ data: rows, error: null })
  return { from: () => q }
}
const fails3 = (platform: string, err: string): Row[] => [0, 1, 2].map((i) => ({ platform, status: 'failed', error_message: err, updated_at: `2026-12-07T1${i}:00:00Z` }))

async function main() {
  const DASH = /[–—]| - /
  const cases: Array<[string, string, string]> = [
    ['YouTube quota 403', 'YouTube refused the upload (403): quotaExceeded. The request cannot be completed because you have exceeded your quota.', 'limit'],
    ['YouTube upload cap', 'uploadLimitExceeded: The user has exceeded the number of videos they may upload.', 'limit'],
    ['MVP’s own allowance words', 'YouTube’s daily allowance is used up, so MVP could not post. Try after midnight Pacific.', 'limit'],
    ['a rate limit', 'HTTP 429 Too Many Requests', 'limit'],
    ['a revoked login', 'invalid_grant: Token has been expired or revoked.', 'expired'],
    ['an unknown failure', 'The video could not be processed.', 'failing'],
  ]
  for (const [name, err, want] of cases) {
    const [d] = await getDeadChannels(db(fails3('youtube', err)), 'u1', { requireConnected: false })
    check(`${name} is "${want}"`, d?.reason === want, d?.reason)
    if (want === 'limit') check(`${name} never asks to reconnect`, !!d && /not your login, so reconnecting will not fix it/.test(d.message) && !/expired/i.test(d.message), d?.message)
    if (want === 'failing') check('an unknown failure says the platform’s answer, not "reconnecting usually clears it"', !!d && d.message.includes('The video could not be processed.') && !/usually clears/.test(d.message), d?.message)
    check(`${name} message has no dashes`, !!d && !DASH.test(d.message.replace(err, '')), d?.message)
  }
  const long = 'quotaExceeded ' + 'x'.repeat(400)
  const [d] = await getDeadChannels(db(fails3('youtube', long)), 'u1', { requireConnected: false })
  check('a long answer is trimmed for the alert', !!d && d.message.length < 400)

  // The checkup: a limit is a working connection, with no Reconnect action.
  const items = buildCheckup({
    twitterConnected: false, twitterScopes: null, geniuslinkConfigured: false, geniuslinkUnreadable: false,
    wordpressConfigured: false, wordpressNeedsAttention: false, staleTokens: [], hotlinkedPosts: 0,
    deadChannels: [
    { platform: 'youtube', label: 'YouTube', message: 'limit words', reason: 'limit' },
    { platform: 'linkedin', label: 'LinkedIn', message: 'expired words', reason: 'expired' },
  ] })
  const yt = items.find((i) => i.key === 'dead-youtube')
  const li = items.find((i) => i.key === 'dead-linkedin')
  check('the checkup shows a limit as a working connection with no Reconnect', !!yt && yt.state === 'ok' && !yt.actionLabel, yt)
  check('the checkup still asks to reconnect a dead login', !!li && li.state === 'action' && li.actionLabel === 'Reconnect LinkedIn', li)
  check('the checkup route passes the reason through', /reason: d\.reason/.test(read('app/api/connections/checkup/route.ts')))

  // The red banner: no Reconnect button for a limit, and no "needs reconnecting" headline.
  const B = read('components/dashboard/ReconnectBanner.tsx')
  check('the banner hides Reconnect for a limit', /\{d\.reason !== 'limit' && <Link/.test(B))
  check('the banner headline names a limit as a limit', /reached a limit/.test(B) && /const toReconnect = dead\.filter\(d => d\.reason !== 'limit'\)/.test(B))

  // The stale "reconnect once" card is gone.
  check('the "MVP is now verified by Google" card is retired', !existsSync('components/dashboard/YouTubeVerifiedNudge.tsx') && !/YouTubeVerifiedNudge/.test(read('app/(dashboard)/dashboard/page.tsx')))

  if (fails.length) { console.error('youtube-reconnect-limits failed:\n - ' + fails.join('\n - ')); process.exit(1) }
  console.log('✅ youtube-reconnect-limits: a quota or upload limit is never called an expired login, the alert says what the platform answered, and the stale "reconnect once" card is gone')
}
main().catch((e) => { console.error(e); process.exit(1) })
