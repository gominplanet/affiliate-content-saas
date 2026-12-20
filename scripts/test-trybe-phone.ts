// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE ON A PHONE (Seb, 2026-12-01: "because scout cannot be run on chrome
// for phone im not sure how viable trybe is with mvp on mobile"; he chose the
// phone companion). Phones and tablets get a page built for them: what is
// waiting (as SCOUT last read it, with when), the Video Builder's scripts to
// film from, one recording sent from the phone and kept for the computer, the
// Top 100 and the templates; and the sales page says it before anyone pays.

import { readFileSync } from 'node:fs'
import { isPhoneDevice } from '../lib/trybe-phone'
import { phoneTakes, PHONE_TAKE_KEEP_MS, type CutJob } from '../lib/voice-split'
import { agoWords } from '../components/labs/TrybePhone'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

// ── which screens get the phone page ──
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1'
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
const CROS = 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
check('phones get the phone page', isPhoneDevice({ ua: IPHONE }) && isPhoneDevice({ ua: ANDROID }))
check('an iPad, which says it is a Mac, gets it too', isPhoneDevice({ ua: MAC, platform: 'MacIntel', touchPoints: 5 }))
check('computers keep the full page, Chromebooks included (they run SCOUT)', !isPhoneDevice({ ua: MAC, platform: 'MacIntel', touchPoints: 0 }) && !isPhoneDevice({ ua: WIN, platform: 'Win32' }) && !isPhoneDevice({ ua: CROS, platform: 'Linux x86_64' }))
check('a small touch screen counts whatever it says it is', isPhoneDevice({ ua: WIN, narrowTouch: true }))

// ── a phone recording waits for the computer ──
const now = Date.parse('2026-12-01T12:00:00Z')
const job = (over: Partial<CutJob>): CutJob => ({ userId: 'u', projectId: 'p', state: 'done', at: '2026-12-01T10:00:00Z', own: '', parts: [], missing: [], words: '', phone: true, ...over })
const list = phoneTakes([
  { id: 'a', job: job({ at: '2026-12-01T09:00:00Z' }) },
  { id: 'b', job: job({ at: '2026-12-01T11:00:00Z' }) },
  { id: 'used', job: job({ used: true }) },
  { id: 'computer', job: job({ phone: undefined }) },
  { id: 'failed', job: job({ state: 'failed' }) },
  { id: 'old', job: job({ at: new Date(now - PHONE_TAKE_KEEP_MS - 60_000).toISOString() }) },
  { id: 'cutting', job: job({ state: 'cutting', at: '2026-12-01T11:30:00Z' }) },
], now)
check('only the phone’s unused, unfailed recordings of the last 7 days, newest first', list.map((x) => x.id).join() === 'cutting,b,a', list.map((x) => x.id))
check('when SCOUT last read it is said in words', agoWords('2026-12-01T09:00:00Z', now) === '3 hours ago' && agoWords(null, now) === '' && agoWords('2026-11-28T12:00:00Z', now) === '3 days ago')

// ── wired ──
const PAGE = read('app/(dashboard)/trybe/page.tsx')
check('the TRYBE page opens the phone companion on a phone, unless the full page was asked for', /if \(phone && \(access === 'full' \|\| access === 'free'\)\) return (<><div [^>]*><VideoKitBanner phone \/><\/div>)?<TrybePhone onFull=\{openFull\} \/>/.test(PAGE) && /sessionStorage\.getItem\(TRYBE_FULL_PAGE_KEY\) === '1'/.test(PAGE))
const PH = read('components/labs/TrybePhone.tsx')
check('the phone page never talks to SCOUT or TRYBE', !/extension-frame|requestTrybe|getScoutStatus/.test(PH))
check('what is waiting is said with when SCOUT read it, never as live', /As SCOUT read them on your computer \$\{agoWords\(at\)\}/.test(PH) && /Not read yet\. Open TRYBE on your computer once and SCOUT reads them\./.test(PH))
check('a recording sent from the phone is marked as one and named', /from: 'phone', name: f\.name/.test(PH) && /the parts wait in this set on your computer for 7 days/.test(PH))
check('what was not heard is named, to film again', /Not heard: \$\{d\.missing\.join\(', '\)\}\. Film/.test(PH))
check('without the Video Builder, the plan that has it is offered', /It comes with \{TRYBE_PLAN_NAME\} and MVP Pro\./.test(PH))
check('the Top 100 and the templates', /action: 'top_board'/.test(PH) && /<TrybeTemplates startOpen \/>/.test(PH))
check('what happens on the computer is said, and the full page is one tap away', /Phones cannot add Chrome extensions\./.test(PH) && /Open the full TRYBE page here anyway/.test(PH))

const API = read('app/api/labs/trybe-studio/route.ts')
check('the phone lists every video set', /if \(action === 'projects'\) \{/.test(API) && /\.from\('studio_projects'\)\.select\(PROJECT_COLS\)\.eq\('user_id', g\.userId\)\.order\('updated_at', \{ ascending: false \}\)/.test(API))
check('a phone recording is kept, a talking take and a voiceover alike', /\.\.\.\(fromPhone \? \{ phone: true/.test(API) && /if \(fromPhone\) \{\s*\/\/ Kept for the computer/.test(API) && /could not keep the parts for your computer/.test(API))
check('the computer reads them and sets them aside once used', /if \(action === 'takes'\) \{/.test(API) && /if \(action === 'take_used'\) \{/.test(API) && /action === 'takes' \|\| action === 'take_used'[^)]*\) return projectAction/.test(API))
const MIX = read('components/labs/StudioMixer.tsx')
check('the mixer offers the phone’s recordings, into the columns or set aside', /action: 'takes', projectId/.test(MIX) && /Put them in the columns/.test(MIX) && /action: 'take_used', projectId, take: id/.test(MIX) && /markUsed\(t\.id\)/.test(MIX) && /MVP could not check for recordings sent from your phone/.test(MIX))
const PURGE = read('app/api/cron/purge-shorts-sources/route.ts')
check('the storage sweep keeps a phone recording’s parts for its 7 days', /phoneTakes\(\(\(cuts \|\| \[\]\)/.test(PURGE) && /excluded\.add\(path\)/.test(PURGE))

const O = read('components/labs/TrybeOutreach.tsx')
check('the full page no longer says TRYBE works on a phone once set up', !/TRYBE on your phone works once it is/.test(O) && /phones cannot add it, so finding brands, sending requests, replies and uploads to TRYBE happen there/.test(O))
const SALES = read('app/trybe-free/page.tsx')
check('the sales page says it before anyone pays', /q: 'Does it work on my phone\?'/.test(SALES) && /phones cannot add browser extensions/.test(SALES) && /free extension for Google Chrome on a computer/.test(SALES))
check('and the sign-up page', /Sending requests and replies needs Google Chrome on a computer\./.test(read('components/auth/SignupForm.tsx')))

if (failures.length) { console.error(`trybe phone: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('trybe phone: a page built for the phone, what is waiting said with when, scripts to film, a recording kept for the computer, and said before anyone pays')
