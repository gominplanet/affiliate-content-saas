/**
 * YOUR OWN AD SET, AND A MONTHLY RETAINER (lib/brand-deals; Seb, 2026-12-17).
 *
 *  1. The brand's reply read by rules: a reply like "ABO! ... if you can get
 *     5-10 videos submitted, you will have your own ad set!" (Seb's idea of
 *     one, not a brand's) is ABO, an own ad set at 5 to 10 videos; a retainer
 *     reply is yes, maybe or no, with its videos a month, and no amount is
 *     ever read out of it.
 *  2. The messages: only TRYBE's count and what the member typed, never an
 *     amount of money, never a dash, never a year.
 *  3. When each ask is offered: from 3 approved videos when no brand gave a
 *     number (and never said as what brands do), near a number a brand gave,
 *     once the brand's number is reached, a retainer from five approved videos, never at a CBO brand,
 *     not again for 60 days when put off or unanswered, one at a time.
 *  4. Pooling: ad set facts only, one per member, never a quote; a retainer
 *     answer is never pooled.
 *  5. The wiring: route lanes, sharing, migration 496, the page.
 *
 * Run: npx tsx scripts/test-brand-deals.ts
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import {
  AD_SET_FROM, AD_SET_NEAR, NOT_NOW_DAYS, RETAINER_FROM, barOf, barWords, dealDraft, dealFollowUp, dealLines, latestDeal, planDeal,
  pooledAdSet, readDealReply, stageOf, type DealAnswer, type DealIn, type DealStage,
} from '../lib/brand-deals'
import { isDealKind, type Request } from '../lib/attribution-check'

let failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`  ✓ ${name}`)
  else { failed++; console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail).slice(0, 600)}` : ''}`) }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
const DASH = /[\u2013\u2014]|\s-\s/
const MONEY = /\$|\bUSD\b|dollars?|\bbudget of\b|\brate\b|\bper video\b|\bfee\b|\bpay me\b/i
const DAY = 86_400_000
const now = Date.parse('2026-12-17T12:00:00Z')
const ago = (d: number) => new Date(now - d * DAY).toISOString()

const answer = (o: Partial<DealAnswer>): DealAnswer => ({ kind: 'ad_set', campaign: 'unknown', ownAdSet: 'unknown', videosMin: null, videosMax: null, retainer: 'unknown', videosPerMonth: null, quote: null, answeredAt: ago(3), ...o })
const req = (o: Partial<Request & { trigger: string | null }>): Request & { trigger: string | null } => ({ brandKey: 't:x', programKey: '', kind: 'ad_set', status: 'sent', sentAt: ago(2), lastSentAt: ago(2), followUps: 0, createdAt: ago(2), trigger: 'ad-set-near', ...o })
const deal = (o: Partial<DealIn>): DealIn => ({ brandName: 'NOBL', approved: null, mine: [], pooled: null, requests: [], ...o })

function main() {
  console.log('\n1. The brand\'s reply, read by rules')
  const seb = readDealReply('ad_set', 'ABO! We love your content, if you can get 5-10 videos submitted, you will have your own ad set!')
  check('a reply like Seb\'s idea: ABO, an own ad set once you reach 5 to 10 videos', seb.campaign === 'abo' && seb.ownAdSet === 'later' && seb.videosMin === 5 && seb.videosMax === 10, seb)
  const cbo = readDealReply('ad_set', 'We run everything in CBO right now, so there are no dedicated ad sets per creator.')
  check('CBO with no dedicated ad sets is CBO, no', cbo.campaign === 'cbo' && cbo.ownAdSet === 'no', cbo)
  const yes = readDealReply('ad_set', 'Yes! We just set up a dedicated ad set for your videos in our ABO campaign.')
  check('an ad set already set up is yes, with no number', yes.campaign === 'abo' && yes.ownAdSet === 'yes' && yes.videosMin === null, yes)
  const words = readDealReply('ad_set', 'Once you have eight approved videos we can give you your own ad set.')
  check('a number in words is read', words.ownAdSet === 'later' && words.videosMin === 8 && words.videosMax === null, words)
  const silent = readDealReply('ad_set', 'Thanks so much, let me check with the team!')
  check('a reply that says nothing is "not said", never a guess', silent.campaign === 'unknown' && silent.ownAdSet === 'unknown' && silent.videosMin === null, silent)
  const ry = readDealReply('retainer', 'Yes we do! Our retainers are for 8 videos a month at $1,200 and we pay on the 1st.')
  check('a retainer yes with its videos a month, and no amount read', ry.retainer === 'yes' && ry.videosPerMonth === 8 && ry.videosMin === null && !Object.keys(ry).some((k) => /amount|price|pay|fee|rate|money/i.test(k)), ry)
  const rm = readDealReply('retainer', 'We don’t do retainers right now, but maybe in the future once we test more creators.')
  check('not now, maybe later is maybe', rm.retainer === 'maybe', rm)
  const rn = readDealReply('retainer', 'Unfortunately we do not offer retainers.')
  check('no retainers is no', rn.retainer === 'no', rn)
  check('a retainer reply says nothing about ad sets, and an ad set reply nothing about retainers', ry.ownAdSet === 'unknown' && ry.campaign !== 'abo' && seb.retainer === 'unknown' && seb.videosPerMonth === null)
  const pm = readDealReply('ad_set', 'We do ABO. We usually ask for 4 videos a month, and with 6 videos you get your own ad set.')
  check('videos a month are never taken as the number for an own ad set', pm.videosMin === 6 && pm.ownAdSet === 'later', pm)

  console.log('\n2. The messages')
  const stages: DealStage[] = ['ad-set-near', 'ad-set-asked', 'ad-set-reached', 'retainer']
  const all = stages.flatMap((st) => [
    dealDraft(st, { brand: 'NOBL', contact: 'Rachael Smith', approved: 6, videosMin: 5, videosMax: 10, commit: 8 }),
    dealDraft(st, { brand: 'NOBL' }),
    dealFollowUp(st, { brand: 'NOBL', approved: 6 }),
  ])
  check('no message names an amount, a rate or a fee', all.every((t) => !MONEY.test(t)), all.filter((t) => MONEY.test(t)))
  check('no message has a dash or a year', all.every((t) => !DASH.test(t) && !/\b20\d\d\b/.test(t)), all.filter((t) => DASH.test(t)))
  check('the only numbers are TRYBE\'s count, the brand\'s own number and what the member typed', all.every((t) => (t.match(/\d+/g) ?? []).every((x) => ['6', '5', '10', '8'].includes(x))), all)
  const near = dealDraft('ad-set-near', { brand: 'NOBL', contact: 'Rachael Smith', approved: 4 })
  check('the ad set ask asks ABO or CBO, for an own ad set, and how many videos, with TRYBE\'s count', /^Hi Rachael! /.test(near) && /ABO or CBO/.test(near) && /my own ad set/.test(near) && /You’ve approved 4 of my videos so far; how many would you need from me for that\?/.test(near), near)
  check('without TRYBE\'s count it asks the number plainly', /How many videos would you need from me for that\?/.test(dealDraft('ad-set-near', { brand: 'NOBL' })) && !/approved/.test(dealDraft('ad-set-near', { brand: 'NOBL' })))
  const reached = dealDraft('ad-set-reached', { brand: 'NOBL', approved: 6, videosMin: 5, videosMax: 10 })
  check('reached: the brand\'s own number, then TRYBE\'s count, and asks to set it up', /You mentioned I could have my own ad set once I had 5 to 10 videos with NOBL, and you’ve approved 6 of mine now\. Could you set it up for my videos\?/.test(reached), reached)
  const ret = dealDraft('retainer', { brand: 'NOBL', approved: 9, commit: 8 })
  check('the retainer ask: a set number of videos a month, the member\'s own number, the brand names the terms', /Would you be interested in working with me on a monthly retainer, where I commit to a set number of videos for you each month\?/.test(ret) && /I could commit to 8 videos a month\./.test(ret) && /how many videos a month, and the terms/.test(ret) && /approved 9 of mine/.test(ret), ret)
  check('without a number typed, the retainer ask leaves it to the brand', !/commit to \d/.test(dealDraft('retainer', { brand: 'NOBL' })))
  check('a follow-up says the one question again', /just bumping this in case it got buried: whether you would be interested in working with me on a monthly retainer/.test(dealFollowUp('retainer', { brand: 'NOBL', contact: 'Sam' })) && /^Hi Sam, /.test(dealFollowUp('retainer', { brand: 'NOBL', contact: 'Sam' })))
  check('a sent ask keeps its stage', stageOf('ad_set', 'ad-set-reached') === 'ad-set-reached' && stageOf('ad_set', 'ad-set-near') === 'ad-set-near' && stageOf('ad_set', null) === 'ad-set-asked' && stageOf('retainer', 'anything') === 'retainer')
  check('the bar in words', barWords(5, 10) === '5 to 10 videos' && barWords(8, null) === '8 videos' && barWords(1, 1) === '1 video' && barWords(null, 4) === null)

  console.log('\n3. When each ask is offered')
  check(`with no number from a brand the ad set ask is offered from ${AD_SET_FROM} approved, else ${AD_SET_NEAR} under the brand's number`, AD_SET_FROM === 3 && AD_SET_NEAR === 2 && RETAINER_FROM === 5 && NOT_NOW_DAYS === 60)
  check('nothing without TRYBE\'s count', planDeal(deal({}), now, false) === null)
  check('2 approved: not near yet', planDeal(deal({ approved: 2 }), now, false) === null)
  const n3 = planDeal(deal({ approved: 3 }), now, false)
  check('3 approved: the ad set ask, with no number claimed for brands', n3?.stage === 'ad-set-near' && n3.why === 'NOBL has approved 3 of your videos. Ask whether it runs ABO and whether you could have your own ad set.', n3)
  check('nothing says what brands in general do', !/[Ss]ome brands|[Mm]ost brands|[Bb]rands often|[Bb]rands usually/.test(read('lib/brand-deals.ts').replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, '')) && !/[Ss]ome brands give|[Bb]rands often give/.test(read('components/labs/TrybeAttribution.tsx')))
  check('one open ad set or retainer ask at the brand: nothing else offered', planDeal(deal({ approved: 9 }), now, true) === null)
  const pooledBar = pooledAdSet([answer({ memberId: 'a', campaign: 'abo', ownAdSet: 'later', videosMin: 8, shared: true })])
  check('other members\' bar of 8: not offered at 5 approved, offered at 6, said as theirs', planDeal(deal({ approved: 5, pooled: pooledBar }), now, false)?.stage === 'retainer'
    && /Other members say NOBL gives a creator their own ad set from 8 videos\./.test(planDeal(deal({ approved: 6, pooled: pooledBar }), now, false)?.why ?? ''))
  const cboPool = pooledAdSet([answer({ memberId: 'a', campaign: 'cbo', ownAdSet: 'no', shared: true })])
  check('a brand on CBO is not asked for an own ad set; the retainer from 5 approved', planDeal(deal({ approved: 4, pooled: cboPool }), now, false) === null && planDeal(deal({ approved: 6, pooled: cboPool }), now, false)?.stage === 'retainer')
  const later = answer({ campaign: 'abo', ownAdSet: 'later', videosMin: 5, videosMax: 10, answeredAt: ago(20) })
  const reachedAsk = planDeal(deal({ approved: 6, mine: [later] }), now, false)
  check('the brand\'s own number reached: ask it to set it up', reachedAsk?.stage === 'ad-set-reached' && /NOBL said your own ad set comes at 5 to 10 videos, and it has approved 6 of your videos now\./.test(reachedAsk.why), reachedAsk)
  check('under the brand\'s own number: nothing yet', planDeal(deal({ approved: 4, mine: [later] }), now, false) === null)
  check('the set-up ask is not offered again right after it was sent and put aside; the retainer comes next', planDeal(deal({ approved: 6, mine: [later], requests: [req({ trigger: 'ad-set-reached', status: 'dismissed', createdAt: ago(5), sentAt: ago(5), lastSentAt: ago(5) })] }), now, false)?.stage === 'retainer'
    && planDeal(deal({ approved: 4, mine: [later], requests: [req({ trigger: 'ad-set-reached', status: 'dismissed', createdAt: ago(5), sentAt: ago(5), lastSentAt: ago(5) })] }), now, false) === null)
  check('an own ad set given: the retainer ask, even without TRYBE\'s count', planDeal(deal({ approved: null, mine: [answer({ ownAdSet: 'yes' })] }), now, false)?.stage === 'retainer')
  check('a retainer already answered is not asked again', planDeal(deal({ approved: 12, mine: [answer({ ownAdSet: 'no' }), answer({ kind: 'retainer', retainer: 'maybe' })] }), now, false) === null)
  const putOff = req({ status: 'dismissed', sentAt: null, lastSentAt: null, createdAt: ago(10) })
  check('put off: not offered for 60 days, then again', planDeal(deal({ approved: 4, requests: [putOff] }), now, false) === null
    && planDeal(deal({ approved: 4, requests: [{ ...putOff, createdAt: ago(61) }] }), now, false)?.stage === 'ad-set-near')
  const unanswered = req({ status: 'sent', sentAt: ago(30), lastSentAt: ago(10), followUps: 2 })
  check('no answer after two follow-ups: not offered for 60 days', planDeal(deal({ approved: 4, requests: [unanswered] }), now, false) === null)
  check('the ad set ask comes before the retainer at a brand', planDeal(deal({ approved: 9 }), now, false)?.stage === 'ad-set-near')
  check('nothing the planner says has a dash or an amount', [n3, reachedAsk, planDeal(deal({ approved: 6, pooled: cboPool }), now, false)].every((a) => !!a && !DASH.test(a.why) && !MONEY.test(a.why)))

  console.log('\n4. What members know together')
  const pool = pooledAdSet([
    answer({ memberId: 'a', campaign: 'abo', ownAdSet: 'later', videosMin: 5, videosMax: 10, shared: true, answeredAt: ago(5), quote: 'Hi Gomin, ABO! 5-10 videos' }),
    answer({ memberId: 'a', campaign: 'cbo', shared: true, answeredAt: ago(40) }),
    answer({ memberId: 'b', campaign: 'abo', ownAdSet: 'yes', shared: true, answeredAt: ago(2) }),
    answer({ memberId: 'c', campaign: 'cbo', shared: false, answeredAt: ago(1) }),
    answer({ memberId: 'd', campaign: 'cbo', shared: true, supersededBy: 'x', answeredAt: ago(1) }),
    answer({ memberId: 'e', kind: 'retainer', retainer: 'yes', videosPerMonth: 8, shared: true, answeredAt: ago(1) }),
  ])
  check('one latest answer per sharing member, ad sets only', pool?.reports === 2 && pool.campaign === 'abo' && pool.offered && pool.videosMin === 5 && pool.videosMax === 10, pool)
  check('the pool carries no words, no member and nothing about retainers', !!pool && !('quote' in pool) && !JSON.stringify(pool).includes('Gomin') && !/retainer|memberId/.test(JSON.stringify(pool)))
  check('the bar: the brand\'s own, else members\', else none at all', barOf(answer({ videosMin: 7 }), pool)?.min === 7 && barOf(null, pool)?.from === 'members' && barOf(null, null) === null)
  check('the latest answer of a kind', latestDeal([answer({ answeredAt: ago(9), campaign: 'cbo' }), answer({ answeredAt: ago(1), campaign: 'abo' }), answer({ kind: 'retainer' })], 'ad_set')?.campaign === 'abo')
  const lines = dealLines({ brandName: 'NOBL', approved: 3, mine: [later, answer({ kind: 'retainer', retainer: 'yes', videosPerMonth: 8, answeredAt: ago(1) })], pooled: null, now })
  check('the card says the brand\'s answers with their dates', /^ABO \(a budget for each ad set\), your own ad set at 5 to 10 videos \(3 approved so far\)\. NOBL told you on Nov 27\.$/.test(lines.adSet ?? '') && /^Yes, it offers a monthly retainer, 8 videos a month\. NOBL told you on Dec 16\.$/.test(lines.retainer ?? ''), lines)
  const pl = dealLines({ brandName: 'NOBL', approved: null, mine: [], pooled: pool, now })
  check('other members\' facts, said as theirs, with how many and when', /^Other members: ABO \(a budget for each ad set\), own ad sets for creators from 5 to 10 videos\. Reported by 2 creators, latest Dec 2026\.$/.test(pl.adSet ?? '') && pl.retainer === null, pl)
  check('nothing on the card has a dash or an amount', [lines.adSet, lines.retainer, pl.adSet].every((t) => !t || (!DASH.test(t) && !MONEY.test(t))))

  console.log('\n5. The wiring')
  const R = read('app/api/attribution/route.ts')
  check('the attribution question and the deal asks are separate lanes, one open in each', /const laneOf = \(k: string\): string\[\] => \(isDealKind\(k\) \? DEAL_KINDS : KINDS\)/.test(R) && /\.in\('kind', laneOf\(kind\)\)\.in\('status', \['drafted', 'sent'\]\)/.test(R))
  check('an attribution answer closes only the attribution question', /\.eq\('brand_key', program\.brand_key\)\.in\('kind', KINDS\)\.in\('status', \['drafted', 'sent', 'no_answer'\]\)/.test(R))
  check('a retainer answer is never shared; an ad set answer follows the member\'s choice', /shared: kind === 'ad_set' && st\?\.share !== false/.test(R) && /update\(\{ shared: share \}\)\.eq\('user_id', ownerId\)\.eq\('kind', 'ad_set'\)/.test(R))
  check('other members\' answers come as ad set facts only, never their words or retainer', /\.eq\('kind', 'ad_set'\)\.eq\('shared', true\)\.is\('superseded_by', null\)\.neq\('user_id', ownerId\)/.test(R) && /quote: mine \? d\.quote : null/.test(R) && /retainer: mine &&/.test(R) && /memberId: mine \? undefined : d\.user_id/.test(R))
  check('an answer is never overwritten, and before migration 496 the page says so', /update\(\{ superseded_by: added\?\.id \}\)\.eq\('user_id', ownerId\)\.eq\('brand_key', program\.brand_key\)\.eq\('kind', kind\)/.test(R) && /DEALS_NOT_SET_UP/.test(R) && /dealsReady = false/.test(R))
  check('put off is kept as a closed ask, never as a sent one', /draft_text: '\(not sent: put off\)', status: 'dismissed'/.test(R))
  check('TRYBE\'s approved count reaches the view', /approved: int\(r\.approved, 0, 100_000\)/.test(R) && /approved: p\.approved/.test(R) && /approved: b\.approved/.test(read('components/labs/TrybeAttribution.tsx')))
  const M = read('supabase/migrations/496_brand_deals.sql')
  check('migration 496: safe to run twice, row level security on, no policy, not shared by default', /create table if not exists public\.brand_deal_answers/.test(M) && /create index if not exists/.test(M) && /enable row level security/.test(M) && !/create policy/i.test(M) && /shared\s+boolean\s+not null default false/.test(M) && !/amount|price|rate/i.test(M.split('\n').filter((l) => !l.startsWith('--')).join('\n')))
  const C = read('components/labs/TrybeAttribution.tsx')
  check('the attribution planner never sees a deal ask', /requests: v\.requests\.filter\(\(r\) => !isDealKind\(r\.kind\)\)/.test(C) && isDealKind('ad_set') && isDealKind('retainer') && !isDealKind('first'))
  check('the page never sends: copy, then "I sent it"', !/action: 'send'/.test(C) && /MVP does not send this\. Copy it, send it to \{row\.brandName\} yourself/.test(C) && (C.match(/I sent it/g) ?? []).length >= 2)
  check('the page asks for no amount, only the videos a month the member could commit to', /Videos a month you could commit to \(optional\)/.test(C) && !/(amount|price|rate)[^\n]{0,40}(input|placeholder)/i.test(C.slice(C.indexOf('function DealTask'))))
  check('the page says a retainer answer is never shared', /A retainer answer is never shared: its terms are yours\./.test(C))
  const pageCopy = C.slice(C.indexOf('Your own ad set, and retainers'), C.indexOf('Your own ad set, and retainers') + 1500)
  check('no dashes in the new page copy', !DASH.test(pageCopy.replace(/\{[^}]*\}/g, '')))

  if (failed) { console.log(`\n❌ brand-deals: ${failed} failed`); process.exit(1) }
  console.log('\n✅ brand-deals: the ad set and retainer asks carry only TRYBE\'s count and the member\'s own number, never an amount, and the brand\'s answer is kept, its retainer never shared')
}

main()
