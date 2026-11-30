// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TOP 100 STRIP ON THE SALES PAGE (Seb, 2026-11-30: "Numbers only"). Each
// card is a place, a move, a category and MVP's verdict and score; no brand
// name, id, website or creator's video ever reaches the page.

import * as React from 'react'
import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { stripItem, stripOf, stripDay } from '../lib/trybe-strip'

;(globalThis as unknown as { React: typeof React }).React = React

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const NOW = Date.parse('2026-11-30T12:00:00Z')

async function main() {
  const row = { brand_id: 'b-secret-id', name: 'Secret Brand Co', website: 'https://secret.example', categories: ['Beauty', 'Skin'], total_creators: 4, meta_ads: 60, meta_ads_checked_at: '2026-11-28T00:00:00Z', earnings_bucket: '$10K+', pay_text: '15% of sales', trybe_score: 82, rating: 4.8, raw: { reviewCount: 12 } }
  const it = stripItem({ today: 3, move: 5, runNow: 12, videos: 4 }, row, NOW)!
  check('a card is its place, move, days, category, verdict and score', it.rank === 3 && it.move === 5 && it.days === 12 && it.videos === 4 && it.category === 'Beauty' && it.paid === '$10K+' && it.verdict === 'strong' && it.verdictWords === 'Strong pick, apply now' && it.score >= 40, it)
  const keys = Object.keys(it).sort().join(',')
  check('and nothing that names the brand', keys === 'category,days,move,paid,rank,score,verdict,verdictWords,videos' && !JSON.stringify(it).includes('Secret') && !JSON.stringify(it).includes('b-secret-id') && !JSON.stringify(it).includes('secret.example'), keys)
  check('a brand not in today’s list has no card; best place first, at most 24', stripItem({ today: null, move: null, runNow: 0, videos: 0 }, row, NOW) === null && stripOf([{ ...it, rank: 9 }, null, it, { ...it, rank: 1 }]).map((x) => x.rank).join() === '1,3,9' && stripOf(Array.from({ length: 40 }, (_, i) => ({ ...it, rank: i + 1 }))).length === 24)
  check('little known is limited data, not a skip', stripItem({ today: 50, move: null, runNow: 1, videos: 1 }, { brand_id: 'x', categories: [] }, NOW)!.verdict === 'unknown')
  check('the day as people say it, never the year', stripDay('2026-11-29') === 'Nov 29' && stripDay(null) === null && stripDay('nope') === null)

  const S = read('lib/trybe-strip-server.ts'), P = read('app/trybe-free/page.tsx')
  check('read on the server, kept twenty minutes, a failed read gives no strip', /20 \* 60_000/.test(S) && /return \{ date: null, items: \[\] \}/.test(S))
  check('on the sales page under the hero', /<TopStrip items=\{strip\.items\} day=\{stripDay\(strip\.date\)\} \/>/.test(P) && P.indexOf('<TopStrip') < P.indexOf('What you get, free'))

  const mod = await import('../components/trybe/TopStrip')
  const TopStrip = ((mod.default as unknown as { default?: unknown }).default ?? mod.default) as typeof mod.default
  const items = Array.from({ length: 8 }, (_, i) => ({ ...it, rank: i + 1 }))
  try {
    const html = renderToString(React.createElement(TopStrip, { items, day: 'Nov 29' }))
    check('drawn: places, scores, verdicts and the day, no name anywhere', /#1/.test(html) && /MVP score/.test(html) && /Strong pick, apply now/.test(html) && /Nov 29/.test(html) && !/Secret/.test(html))
    check('still for anyone who asks for less motion, and paused on hover', /prefers-reduced-motion: reduce/.test(html) && /animation-play-state: paused/.test(html))
    check('too few to drift: no strip', renderToString(React.createElement(TopStrip, { items: items.slice(0, 3), day: null })) === '')
  } catch (e) { failures.push(`the strip threw: ${e instanceof Error ? e.message : String(e)}`) }

  if (failures.length) { console.error(`trybe strip: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
  console.log('trybe strip: the Top 100 as MVP scores it, numbers only, never a name')
}
void main()
