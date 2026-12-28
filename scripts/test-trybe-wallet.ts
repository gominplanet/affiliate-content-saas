// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// YOUR TRYBE WALLET ON MVP'S HOME (Seb, 2026-12-05: the address he copied,
// https://jointrybe.com/backend/api/creator/wallet/balance, and his answer).
// lib/trybe-wallet, the Coming to you tile, and SCOUT 1.64.0.

import { readFileSync } from 'node:fs'
import { readWallet, walletLine, money, WALLET_PATH } from '../lib/trybe-wallet'
import { SCOUT_LATEST_VERSION, scoutAtLeast } from '../lib/scout-version'
import { SCOUT_RELEASES } from '../lib/scout-news'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 300)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[–—]| - /

// Seb's answer.
const SEB = { upcoming: { amount: 358.8, currency: 'usd' }, processing: { amount: 122.42, currency: 'usd' }, available: { amount: 38.74, currency: 'usd' }, total: { amount: 519.96, currency: 'USD' }, currencyContext: { displayCurrency: 'USD', baseCurrency: 'USD', exchangeRate: 1 } }

const w = readWallet(SEB)
check('TRYBE’s wallet, by its own names', w?.available === 38.74 && w.processing === 122.42 && w.upcoming === 358.8 && w.total === 519.96 && w.currency === 'USD', w)
check('also inside a data wrapper', readWallet({ success: true, data: SEB })?.total === 519.96)
check('the line says it in TRYBE’s words, with cents', walletLine(w!) === '$38.74 available, $122.42 processing, $358.80 upcoming', walletLine(w!))
check('no total from TRYBE: the three added up', readWallet({ available: { amount: 10 }, processing: { amount: 5.5 }, upcoming: { amount: 0 } })?.total === 15.5)
check('a part TRYBE did not send is left out, never $0', walletLine(readWallet({ available: { amount: 12 }, total: { amount: 12 } })!) === '$12.00 available' && readWallet({ available: { amount: 12 } })?.total === null)
check('an answer without amounts is no wallet', readWallet({}) === null && readWallet(null) === null && readWallet({ data: [] }) === null)
check('money: cents only when there are any', money(520) === '$520' && money(519.96) === '$519.96')
check('no dash in the line', !DASH.test(walletLine(w!)))

// ── on TRYBE's home ──
const H = read('components/labs/TrybeHome.tsx'), U = read('components/labs/useTrybeWallet.ts')
const TOP = read('components/labs/TrybeHomeTop.tsx')
check('Coming to you leads the money cards: TRYBE’s total, then its three parts; opens Earnings', /<Card label=\{stub \? 'Coming to you, from TRYBE\\u2019s own wallet' : 'Coming to you'\} accent onClick=\{\(\) => go\('analytics'\)\}>/.test(TOP) && /walletLine\(wallet\)/.test(TOP) && /\{ label: 'Available', amount: two\(wallet\.available\) \}, \{ label: 'Processing', amount: two\(wallet\.processing\) \}, \{ label: 'Upcoming', amount: two\(wallet\.upcoming\) \}/.test(TOP) && TOP.indexOf('Coming to you') < TOP.indexOf('label="Last 7 days"'))
check('not read is said (older SCOUT, TRYBE not answering), never $0', /wallet && wallet\.total != null \? <Big><Cash n=\{wallet\.total\} \/><\/Big> : <Big muted onAccent>/.test(TOP) && /walletWhy=\{walletOk \? '' : walletWhyNot\(wallet\)\}/.test(H) && /'Comes with the newest SCOUT'/.test(U) && /r\.error === 'not-allowed'\) read = \{ wallet: null, why: 'update-scout' \}/.test(U))
check('read through SCOUT at TRYBE’s own address, kept 5 minutes, never throwing', WALLET_PATH === '/backend/api/creator/wallet/balance' && /requestTrybeApi\('GET', WALLET_PATH\)/.test(U) && /KEEP_MS = 5 \* 60_000/.test(U) && /catch \{\n    read = \{ wallet: null, why: 'failed' \}/.test(U))

// ── SCOUT 1.64.0 allows that one read ──
const BG = read('extension/background.js'), MF = JSON.parse(read('extension/manifest.json'))
check('SCOUT allows reading the wallet, GET only', BG.includes("{ method: 'GET', re: /^\\/backend\\/api\\/creator\\/wallet\\/balance(\\?[\\w=&%.-]*)?$/ },"))
const re = /^\/backend\/api\/creator\/wallet\/balance(\?[\w=&%.-]*)?$/
check('only that address', re.test(WALLET_PATH) && !re.test('/backend/api/creator/wallet/withdraw') && !re.test('/backend/api/creator/wallet'))
check('SCOUT 1.64.0 or later everywhere it is named, with the wallet in 1.64.0', scoutAtLeast(MF.version, '1.64.0') && MF.version === SCOUT_LATEST_VERSION && SCOUT_RELEASES[0]?.version === SCOUT_LATEST_VERSION && SCOUT_RELEASES.some((r) => r.version === '1.64.0') && read('extension/CHROME-WEB-STORE.md').includes(`Latest release: **${SCOUT_LATEST_VERSION}**`) && /\*\*1\.64\.0\*\*: the creator's TRYBE wallet/.test(read('extension/CHROME-WEB-STORE.md')))
check('its news line is short and has no dashes', SCOUT_RELEASES[0].notes.every((n) => n.text.length <= 110 && !DASH.test(n.text)))

if (failures.length) { console.error(`trybe wallet: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('trybe wallet: TRYBE’s wallet read by its own names, Coming to you on the home in TRYBE’s words, never $0 when not read, through SCOUT 1.64.0')
