// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// FIND BRANDS DRAWS (Seb, 2026-11-30, a screenshot of "Something went wrong on
// this page" on TRYBE). The pay checkboxes used two values declared further
// down the filter column; the use sat inside a .map, so TypeScript passed it
// and the page threw the moment the column drew. Type checks cannot see that,
// so each piece of Find brands is drawn here, with the props the page gives,
// and any piece that throws fails the build.

import * as React from 'react'
import { renderToString } from 'react-dom/server'
import { DEFAULT_PRIORITIES } from '../lib/trybe-pick'

// The components are compiled here the classic way (React.createElement), so
// React is put where they look for it before they are loaded.
;(globalThis as unknown as { React: typeof React }).React = React
const h = React.createElement

async function main() {
const { FinderSidebar, FinderPriorities, FinderStanding, FinderToolbar, HideCategories, NO_FILTERS } = await import('../components/labs/TrybeFinderControls')
const { default: TrybeAdsStrip } = await import('../components/labs/TrybeAdsStrip')

const failures: string[] = []
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const draws = (name: string, el: Parameters<typeof renderToString>[0], expect?: RegExp) => {
  try {
    const html = renderToString(el)
    if (expect && !expect.test(html)) failures.push(`${name}: drew, but without ${expect}`)
  } catch (e) { failures.push(`${name} threw: ${e instanceof Error ? e.message : String(e)}`) }
}
const noop = () => {}
const pays = [{ id: 'any', label: 'Any way', says: '' }, { id: 'flat', label: 'Flat fee', says: '' }, { id: 'percent', label: '% of sales', says: '' }, { id: 'perorder', label: 'Per order', says: '' }]
const cats = ['Beauty', 'Apps & Software', 'Pets', 'Coaching & Mentoring']
const sidebar = (pay: string, filters = NO_FILTERS, hideCats: string[] = []) => h(FinderSidebar, { filters, onFilters: noop, pay, pays, onPay: noop, sort: 'match', onPreset: noop, niches: [], nicheOptions: cats, onNiches: noop, hideCats, onHideCats: noop })

draws('the filter column, any pay', sidebar('any'), /Paid by any of these/)
draws('the filter column, two pay kinds and No cap on', sidebar('flat,percent', { ...NO_FILTERS, noCap: true }), /No cap/)
draws('the filter column, categories hidden', sidebar('any', NO_FILTERS, ['Pets']), /Categories you don/)
draws('the filter column with no categories to hide', h(FinderSidebar, { filters: NO_FILTERS, onFilters: noop, pay: 'any', pays, onPay: noop, sort: 'match', onPreset: noop, niches: [], nicheOptions: [], onNiches: noop }))
draws('Your priorities', h(FinderPriorities, { priorities: DEFAULT_PRIORITIES, onChange: noop, note: null }), /Your priorities/)
draws('Your priorities, changed', h(FinderPriorities, { priorities: { ...DEFAULT_PRIORITIES, quiet: 1.5, samplesWay: 'less', hideCats: ['Pets'] }, onChange: noop, note: { text: 'Saved.', tone: 'ok' } }))
draws('hidden categories alone', h(HideCategories, { options: cats, hidden: ['Beauty'], onChange: noop }), /Use MVP/)
draws('Standing, before the tally comes', h(FinderStanding, { statuses: [], onStatuses: noop, tally: null }), /Untouched/)
draws('Standing with a tally', h(FinderStanding, { statuses: ['joined'], onStatuses: noop, tally: { catalog: 6012, fit: 1240, collectedAt: new Date().toISOString(), joined: 97, requested: 185, passed: 0, byStatus: { untouched: 1100, requested: 90, joined: 40, passed: 10 } } }), /fit your filters/)
draws('Standing with counts not read', h(FinderStanding, { statuses: [], onStatuses: noop, tally: { catalog: null, fit: 0, collectedAt: null, joined: null, requested: null, passed: null } }))
draws('the toolbar, several pay kinds and a standing on', h(FinderToolbar, { filters: { ...NO_FILTERS, statuses: ['requested'], noCap: true }, onFilters: noop, name: '', onName: noop, sort: 'match', sorts: [{ id: 'match', label: 'Best match', says: '' }], onSort: noop, pay: 'flat,perorder', pays, onPay: noop }), /Flat fee or Per order/)
draws('the ads strip, for a creator SCOUT cannot read for', h(TrybeAdsStrip, { canRead: false }))
draws('the ads strip, waiting for TRYBE', h(TrybeAdsStrip, { canRead: true }), /Live ads/)

if (failures.length) { console.error(`find brands render: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('find brands render: every piece of Find brands draws with the props the page gives it')
}
void main()
