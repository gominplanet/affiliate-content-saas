// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// MVP AND TRYBE ON A PHONE (Seb, 2026-12-01: "Are things okay on a phone?").
// From a read of the signed-in screens at 360 to 414 px wide: brand cards that
// squeezed the name to nothing, a chat that opened out of sight, iOS zooming
// in on every text field, a Chrome Web Store button a phone cannot use, menus
// cut off at the screen's edge, and an invisible pin star that took taps.

import { readFileSync } from 'node:fs'

const failures: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) failures.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')

const O = read('components/labs/TrybeOutreach.tsx')
check('TRYBE adds no second side padding on a phone', O.includes('<div className="max-w-6xl mx-auto px-0 sm:px-4 py-6 sm:py-8 space-y-6"'))
check('brand cards put Message and Pass on their own line on a phone', /className=\{`flex flex-wrap sm:flex-nowrap gap-3 rounded-xl border p-3\.5/.test(O) && O.includes('<span className="flex gap-2 basis-full sm:basis-auto justify-end shrink-0 self-start">'))

const I = read('components/labs/TrybeInbox.tsx')
check('a chat opened on a phone is brought into view, only on a phone, moving the page alone', /if \(window\.matchMedia\('\(max-width: 767px\)'\)\.matches\) requestAnimationFrame\(\(\) => \{\s*const pane = paneRef\.current\s*if \(pane\) window\.scrollTo\(/.test(I) && /<div ref=\{paneRef\} (data-tour="ibx-chat" )?className="flex flex-col min-w-0">/.test(I))
check('the chat list is shorter on a phone', /max-h-\[22rem\] md:max-h-\[36rem\]/.test(I))

const G = read('app/globals.css')
check('no zoom on a text field on a touch screen', /@media \(hover: none\) and \(pointer: coarse\) \{\s*input:not\(\[type="checkbox"\]\)[^{]*textarea,\s*select \{\s*font-size: 16px !important;/.test(G))

check('no Web Store SCOUT button on a phone', /hidden md:inline-flex items-center gap-1\.5 transition-transform/.test(read('components/layout/ScoutTopbarButton.tsx')))
for (const f of ['components/layout/NotificationBell.tsx', 'components/layout/SocialHealthTopbarButton.tsx']) {
  check(`${f}: the dropdown spans a phone's screen`, /className="fixed left-3 right-3 top-16 sm:absolute sm:left-auto sm:top-auto sm:right-0 mt-2 sm:w-\[\d+px\]/.test(read(f)))
}
const S = read('components/layout/DashboardShellV2.tsx')
check('the pin star is not drawn on a touch screen', S.includes("'opacity-0 group-hover/nav:opacity-100 [@media(hover:none)]:hidden',"))
check('the phone menu is as tall as the screen you can see', S.includes('fixed md:sticky top-0 left-0 z-40 h-dvh md:h-screen'))
check('Home stats stack on a phone', read('components/dashboard/ChannelStats.tsx').includes('<div className="grid grid-cols-1 sm:grid-cols-3 gap-4">'))

if (failures.length) { console.error(`phone app: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('phone app: brand cards, chats, text fields, top bar menus and the phone menu all fit a phone')
