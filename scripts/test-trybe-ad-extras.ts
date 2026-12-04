// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE'S NEW ANALYTICS, READ EXACTLY (Seb, 2026-12-04, pasting the answer of
// GET /backend/api/creator/v2/analytics?period=30d): the hold rate, where the
// ads ran, how far people watch, TRYBE's own approval rate and its own
// submission breakdown, and what MVP says about them.

import { readFileSync } from 'node:fs'
import { readAdExtras, spendAdvice, retentionRead, NO_EXTRAS } from '../lib/trybe-ad-extras'
import { readAdTotals } from '../lib/trybe-ads'
import { readSubmissionTotals } from '../lib/trybe-analytics'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 400)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[–—]| - /

// Seb's answer, as pasted (the parts it showed opened).
const SEB = {
  success: true,
  message: 'Creator analytics retrieved successfully',
  data: {
    activeAds: 346, approvedSubmissions: 367, earnings: 1456.74,
    currencyContext: { displayCurrency: 'USD', baseCurrency: 'USD', exchangeRate: 1 },
    metrics: { impressions: 254938, linkClicks: 9259, linkCtr: 3.63, thumbstopRate: 36.6, holdRate: 29.4 },
    notReportedBy: { thumbstopRate: ['tiktok', 'applovin'], holdRate: ['tiktok', 'applovin'] },
    notReportedReasons: { thumbstopRate: 'Not reported by TikTok or AppLovin', holdRate: 'Not reported by TikTok or AppLovin' },
    period: { from: '2026-11-04', to: '2026-12-05' },
    platforms: ['meta', 'tiktok', 'applovin'],
    retention: { p0: 100, p25: 40.2, p50: 23.9, p75: 15, p95: 10.1, p100: 8.5 },
    spendShare: [{ platform: 'applovin', label: 'AppLovin', percent: 7, display: '7%' }, { platform: 'meta', label: 'Meta', percent: 91, display: '91%' }, { platform: 'tiktok', label: 'TikTok', percent: 2, display: '2%' }],
    spendShareTitle: 'Share of ad spend',
    spendSummary: null,
    submissions: { total: 369, pending: 9, approved: 342, revisionRequested: 18, denied: 0, approvalRate: 95 },
    unreportedMetrics: [],
  },
}

// ── the totals MVP already read ──
const t = readAdTotals(SEB)
check('earned, live ads, impressions, clicks, click rate and hook rate, as TRYBE sent them', t.earned === 1456.74 && t.liveAds === 346 && t.impressions === 254938 && t.clicks === 9259 && t.ctr === 3.63 && t.hookRate === 36.6, t)

// ── the new parts ──
const ex = readAdExtras(SEB)
check('the hold rate', ex.holdRate === 29.4)
check('where the ads ran, the biggest first, in TRYBE’s own labels', ex.spendShare.map((s) => `${s.label} ${s.percent}`).join(', ') === 'Meta 91, AppLovin 7, TikTok 2' && ex.spendTitle === 'Share of ad spend', ex.spendShare)
check('how far people watch, start to end', JSON.stringify(ex.retention) === JSON.stringify([{ at: 0, pct: 100 }, { at: 25, pct: 40.2 }, { at: 50, pct: 23.9 }, { at: 75, pct: 15 }, { at: 95, pct: 10.1 }, { at: 100, pct: 8.5 }]))
check('TRYBE’s own words for what TikTok and AppLovin do not report', ex.notReported.holdRate === 'Not reported by TikTok or AppLovin' && ex.notReported.thumbstopRate === 'Not reported by TikTok or AppLovin')
check('TRYBE’s own approval rate', ex.approvalRate === 95)
check('an answer without them reads as nothing, never as zeros', JSON.stringify(readAdExtras({ success: true, data: { earnings: 3 } })) === JSON.stringify(NO_EXTRAS) && JSON.stringify(readAdExtras(null)) === JSON.stringify(NO_EXTRAS))

// ── TRYBE's own breakdown, not the other approved count beside it ──
const c = readSubmissionTotals(SEB)
check('369 submissions: 342 approved, 9 pending, 18 revision, 0 rejected, as TRYBE’s gauge, never the 367 beside it', JSON.stringify(c) === JSON.stringify({ total: 369, approved: 342, pending: 9, revision: 18, rejected: 0, other: 0 }), c)
check('and its rate is TRYBE’s 95', c != null && Math.round((c.approved / (c.approved + c.revision + c.rejected)) * 100) === 95)
check('a breakdown that does not add up is not used', readSubmissionTotals({ data: { submissions: { total: 5, approved: 9, pending: 1 } } }) === null)

// ── what MVP says that TRYBE does not ──
const adv = spendAdvice(ex.spendShare)
check('91% on Meta: film upright, captions on, product in the first 2 seconds', adv?.platform === 'meta' && /^91% of what brands spend on your videos runs on Meta/.test(adv.text) && /captions on/.test(adv.text) && /first 2 seconds/.test(adv.text))
check('no network with half the spend: no advice', spendAdvice([{ platform: 'meta', label: 'Meta', percent: 45 }, { platform: 'tiktok', label: 'TikTok', percent: 40 }]) === null)
check('AppLovin and TikTok each get their own', /mobile apps and games/.test(spendAdvice([{ platform: 'applovin', label: 'AppLovin', percent: 70 }])!.text) && /TikTok/.test(spendAdvice([{ platform: 'tiktok', label: 'TikTok', percent: 80 }])!.text))
const r = retentionRead(ex.retention)
check('most leave in the first quarter (59.8 of every 100): get to the product sooner', r?.from === 0 && r.to === 25 && r.lost === 59.8 && /first quarter/.test(r.text) && /Get to the product and the result sooner/.test(r.text), r)
check('15% at three quarters and 8.5% at the end: the call to action before the last quarter', r != null && /15% are still watching at three quarters and 8\.5% at the end/.test(r.text) && r.endPct === 8.5)
check('a drop later in the video says so', /between 50% and 75%/.test(retentionRead([{ at: 0, pct: 100 }, { at: 25, pct: 90 }, { at: 50, pct: 80 }, { at: 75, pct: 40 }])!.text))
check('no dashes in what members read', ![adv!.text, r!.text].some((x) => DASH.test(x)))

// ── where it is ──
const U = read('components/labs/useTrybeAds.ts')
check('read with the same answer as the totals, no extra request', /extras: t\.ok \? readAdExtras\(t\.json\) : null/.test(U))
const A = read('components/labs/TrybeAds.tsx')
check('Analytics: hook rate and hold rate first, with TRYBE’s words for what is not reported', /label: 'Hold rate', value: ex\?\.holdRate == null \? null/.test(A) && /ex\?\.notReported\.holdRate/.test(A) && /ex\?\.notReported\.thumbstopRate/.test(A))
check('Analytics: where your ads ran as a gauge, with what to film', /Where your ads ran/.test(A) && /What to film: /.test(A) && /spendAdvice\(ex\.spendShare\)/.test(A))
check('Analytics: how far people watch, drawn, with where they leave', /How far people watch/.test(A) && /<RetentionChart points=\{ex\.retention\} \/>/.test(A) && /Where they leave: /.test(A))
check('the approval rate is TRYBE’s own for all brands', /!brand && ex\?\.approvalRate != null && subs\.read\?\.source === 'analytics' \? ex\.approvalRate \/ 100 : decidedApproval\(counts\)/.test(A))

if (failures.length) { console.error(`trybe ad extras: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('trybe ad extras: hold rate, where the ads ran, how far people watch and TRYBE’s own breakdown, read exactly from Seb’s answer, with what to film and where people leave')
