// © 2026 Gominplanet / MVP Affiliate. Proprietary and confidential.
//
// PICK PEOPLE AND THE TRYBE MVP WIN-BACK EMAIL (Seb, 2026-12-20: "write the
// email for me.. i will send it from trybe.. BUT i want to be able to choose
// the users who get it.. by check boxes").
//
// Pinned:
//  - the plan each account shows, and "left a paid plan"
//  - the sender name changes and the address never does
//  - {first_name} and its fallback
//  - the route mails picked people by id, looked up again at send time, and
//    never by an address the page sent; unsubscribed people are skipped
//  - the email: numbers from the plan files, no dashes, no year, no video
//    editing, a sign in button (everyone has an account), links that say
//    where they go
//  - the renderer: [words](link) as a link or a button, no javascript: links,
//    no dashes in any footer
import { readFileSync } from 'node:fs'
import {
  pickPlanOf, leftPaidPlan, pickable, fromHeader, fromNameOf, firstNameOf, personalize,
  PICK_PLAN_LABEL, PICK_PLAN_TRYBE, FROM_NAMES,
} from '../lib/broadcast-picks'
import { WINBACK_BODY, WINBACK_SUBJECT, WINBACK_SUBJECT_OPTIONS, WINBACK_FROM, WINBACK_GUIDE_URL, SEB_RESULT, VIDEO_KIT_URL } from '../lib/winback-email'
import { renderBroadcastHtml, renderBroadcastText, renderDirectText, renderDirectHtml, bodyToText } from '../lib/broadcast-email'
import { FREE_DAILY_SENDS, FREE_BRAND_SCRIPTS, TRYBE_JOIN_URL } from '../lib/trybe-free'
import { TRYBE_PLAN_PRICE, PAID_BRAND_SCRIPTS, PAID_DAILY_SENDS, TRYBE_TRIAL_DAYS } from '../lib/trybe-plan'

const fails: string[] = []
const check = (name: string, ok: boolean | undefined) => { if (!ok) fails.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[\u2013\u2014]| - /

// ── who is on what ─────────────────────────────────────────────────────────
check('Pro is Pro', pickPlanOf({ tier: 'pro' }) === 'pro')
check('no plan row is no plan', pickPlanOf(null) === 'free' && pickPlanOf({ tier: 'trial' }) === 'free')
check('an open Plus plan is Plus', pickPlanOf({ tier: 'trial', trybe_plan: 'month', trybe_plan_status: 'active' }) === 'plus')
check('a Plus plan in its free days is Plus', pickPlanOf({ tier: 'trial', trybe_plan: 'month', trybe_plan_status: 'trialing' }) === 'plus')
check('a cancelled Plus plan is no plan', pickPlanOf({ tier: 'trial', trybe_plan: null, trybe_plan_status: 'canceled' }) === 'free')
check('Creator and Studio are an older paid plan, never named', pickPlanOf({ tier: 'creator' }) === 'older' && pickPlanOf({ tier: 'studio' }) === 'older'
  && !Object.values(PICK_PLAN_LABEL).some((l) => /creator|studio/i.test(l)))
check('the old Amazon plan is told apart: TRYBE gives it a preview only', pickPlanOf({ tier: 'amazon' }) === 'olderPreview' && /preview/i.test(PICK_PLAN_TRYBE.olderPreview))
check('everyone else gets at least TRYBE MVP Free', (['free', 'older'] as const).every((p) => PICK_PLAN_TRYBE[p] === 'TRYBE MVP Free'))
check('left a paid plan: Pro cancelled', leftPaidPlan({ tier: 'trial', subscription_status: 'canceled' }))
check('left a paid plan: cancelled unpaid', leftPaidPlan({ tier: 'trial', subscription_status: 'canceled_unpaid' }))
check('left a paid plan: Plus cancelled', leftPaidPlan({ tier: 'trial', trybe_plan_status: 'canceled' }))
check('never paid is not "left"', !leftPaidPlan({ tier: 'trial', subscription_status: null }))
check('someone on Pro now never "left"', !leftPaidPlan({ tier: 'pro', subscription_status: 'canceled' }))
check('unsubscribed people cannot be picked', !pickable({ optOut: true, email: 'a@b.c' }) && !pickable({ optOut: false, email: '' }) && pickable({ optOut: false, email: 'a@b.c' }))

// ── who it is from ─────────────────────────────────────────────────────────
check('the sender names are MVP Affiliate and TRYBE MVP', FROM_NAMES.join('|') === 'MVP Affiliate|TRYBE MVP')
check('an unknown name falls back to MVP Affiliate', fromNameOf('TRYBE') === 'MVP Affiliate' && fromNameOf(undefined) === 'MVP Affiliate')
check('the name changes, the address stays MVP\u2019s own', fromHeader('TRYBE MVP', 'MVP Affiliate <hello@mvpaffiliate.io>') === 'TRYBE MVP <hello@mvpaffiliate.io>')
check('a bare address works too', fromHeader('TRYBE MVP', 'hello@mvpaffiliate.io') === 'TRYBE MVP <hello@mvpaffiliate.io>')
check('no EMAIL_FROM uses the default address', fromHeader('TRYBE MVP', undefined) === 'TRYBE MVP <noreply@mvpaffiliate.io>')

// ── {first_name} ───────────────────────────────────────────────────────────
check('first word of the name', firstNameOf('Maria Lopez') === 'Maria')
check('a lowercase name is capitalised', firstNameOf('maria') === 'Maria')
check('no name is "there"', firstNameOf('') === 'there' && firstNameOf(null) === 'there')
check('an email in the name field is "there"', firstNameOf('maria@example.com') === 'there')
check('a name of only digits is "there"', firstNameOf('12345') === 'there')
check('every {first_name} is filled', personalize('Hi {first_name}, {first_name}!', 'Ana') === 'Hi Ana, Ana!')

// ── the route ──────────────────────────────────────────────────────────────
{
  const R = read('app/api/admin/broadcast/route.ts')
  check('the route has the people list', /action === 'people'/.test(R) && /listPeople\(admin\)/.test(R))
  check('picked people are looked up by id at send time', /resolvePicked\(admin, userIds\)/.test(R) && /if \(!want\.has\(u\.id\)\) continue/.test(R))
  check('the page never hands the route an address to mail', !/body\.emails|body\.to\b|body\.recipients/.test(R))
  check('picked sends skip unsubscribed, staff, banned and empty addresses', /!email \|\| seen\.has\(email\) \|\| m\?\.marketing_opt_out \|\| !inSegment\(tier, 'all'\) \|\| bannedNow\(u\)/.test(R))
  check('skipped people are counted and returned', /skipped: want\.size - recipients\.length/.test(R) && /sent, failed, skipped/.test(R))
  check('ids are checked to be ids, and capped', /\[0-9a-f-\]\{36\}/.test(R) && /userIds\.length > MAX_PICKED/.test(R))
  check('the test send carries the chosen From line', /sendEmail\(\{ to, from, replyTo, \.\.\.email \}\)/.test(R))
  check('the broadcast goes out a hundred to a request, with the chosen From line', /const BATCH = 100/.test(R) && /sendEmailBatch\(\n\s*chunk\.map\(r => \(\{ to: r\.email, from, replyTo,/.test(R))
  check('no burst of single sends at once', !/Promise\.allSettled\(\s*chunk\.map/.test(R))
  check('a used up sending allowance stops the send and says how many were never tried', /e instanceof EmailQuotaError/.test(R) && /notSent = recipients\.length - i/.test(R))
  check('why emails were refused is returned', /failReasons:/.test(R))
  const S = read('services/email/index.ts')
  check('the batch call reports refusals one by one', /batchValidation: 'permissive'/.test(S))
  check('a rate limit is waited out and tried again, a few times', /rate_limit_exceeded/.test(S) && /attempt < 4/.test(S) && /1000 \* 2 \*\* attempt/.test(S))
  check('the batch call has a deadline', /BATCH_DEADLINE_MS/.test(S) && /Promise\.race/.test(S))
  check('a used up allowance is its own error', /daily_quota_exceeded/.test(S) && /throw new EmailQuotaError/.test(S))
  check('{first_name} is filled per person', /personalize\(subjectIn, first\)/.test(R) && /fullName: r\.name/.test(R))
  check('the log records a picked send as picked', /audience: logAudience/.test(R))
  check('integrations are read past the 1,000 row cap', /\.range\(from, from \+ PAGE - 1\)/.test(R))
  check('segments still come from lib/admin-segments', /inSegment\(tier, audience\)/.test(R))
  check('"used TRYBE" says unknown when it cannot be read', /usedTrybe: trybeIds \? trybeIds\.has\(u\.id\) : null/.test(R))
}

// ── the page ───────────────────────────────────────────────────────────────
{
  const P = read('app/(dashboard)/admin/broadcast/page.tsx')
  const K = read('components/admin/BroadcastPicker.tsx')
  check('the page offers Pick people', /setAudience\('picked'\)/.test(P) && /<BroadcastPicker picked=\{picked\} onPickedChange=\{setPicked\} \/>/.test(P))
  check('a picked send sends ids', /userIds: \[\.\.\.picked\]/.test(P))
  check('the count for a picked send is the boxes ticked', /audience === 'picked' \? picked\.size : count/.test(P))
  check('the win-back email loads in one press, asking before it replaces typed text', /setBody\(WINBACK_BODY\)/.test(P) && /window\.confirm\(/.test(P))
  check('the page says when the postal address is missing', /addressSet === false/.test(P))
  check('the result says how many were skipped', /skipped \(unsubscribed, staff, or no address\)/.test(P))
  check('the result says how many were never sent and why', /not sent:<\/b> \{result\.stoppedBy\}/.test(P) && /result\.failReasons\.map/.test(P))
  check('the From line comes from the server', /senders\[fromName\]/.test(P))
  check('unsubscribed rows show, with the box off', /disabled=\{!can\}/.test(K) && /Unsubscribed/.test(K))
  check('the list says how many it draws of how many match', /Showing \{Math\.min\(limit, shown\.length\)/.test(K))
  check('picks outside the filter are said', /not shown by this filter/.test(K))
  check('never confirmed accounts are hidden until asked', /useState\(false\)/.test(K) && /showUnconfirmed \|\| p\.confirmed/.test(K))
  check('the picker copy has no long dashes', !/[\u2013\u2014]/.test(K))
}

// ── the email ──────────────────────────────────────────────────────────────
{
  const all = [WINBACK_SUBJECT, ...WINBACK_SUBJECT_OPTIONS, WINBACK_BODY].join('\n')
  check('it is from TRYBE MVP', WINBACK_FROM === 'TRYBE MVP')
  check('no dashes anywhere in it', !DASH.test(all))
  check('no year in it', !/\b20\d\d\b/.test(all))
  // Editing is only ever the free kit on GitHub, never something MVP does.
  const kitPara = WINBACK_BODY.split('\n\n').filter((p) => /MVP Video Kit|Download ZIP/.test(p)).join('\n\n')
  const notKit = all.replace(kitPara, '')
  check('MVP itself sells no video editing', !/video builder|edit(s|ing)? your (brand )?video|we edit|cuts? (the|your) video|review editor|dead space/i.test(notKit))
  check('the kit is offered as the free kit on GitHub, with the download button named', WINBACK_BODY.includes(`[Download the MVP Video Kit on GitHub](${VIDEO_KIT_URL})`)
    && /press the green Code button, then Download ZIP/.test(WINBACK_BODY) && VIDEO_KIT_URL === 'https://github.com/gominplanet/mvp-video-kit')
  check('the kit says what it needs: Claude Code with a paid Claude plan, on a Mac or Windows PC', /It needs Claude Code with a Claude Pro or Max plan\./.test(kitPara) && /Mac or Windows PC/.test(kitPara))
  check('the kit claims only what its own page says: scripts approved, nothing posted', /You approve every script, and nothing is posted for you\./.test(kitPara))
  check('it promises no earnings amount', !/\$\d[\d,]*\s*(a|per) (video|deal|sale)|earn \$|make \$/i.test(all))
  check('it opens with {first_name}', /^Hi \{first_name\},/.test(WINBACK_BODY))
  check('the button signs in and lands in TRYBE MVP', /\[Open TRYBE MVP on mvpaffiliate\.io\]\(https:\/\/www\.mvpaffiliate\.io\/login\?next=\/trybe\)/.test(WINBACK_BODY))
  check('it says what to do with a lost password', /Forgot password\?/.test(WINBACK_BODY))
  check('it never sends a member to sign up again', !/\/signup/.test(WINBACK_BODY))
  check('people new to TRYBE get the free guide\u2019s TRYBE section, named as such', WINBACK_GUIDE_URL === 'https://www.mvpaffiliate.io/freeguide#trybe'
    && WINBACK_BODY.includes(`New to TRYBE? Read the [TRYBE section of the free guide on mvpaffiliate.io](${WINBACK_GUIDE_URL})`))
  check('the guide line comes right after what TRYBE is', /the kind of video these brands want\.\n\nNew to TRYBE\?/.test(WINBACK_BODY))
  check('Seb\u2019s commission is said as his own, with what it depends on right beside it',
    WINBACK_BODY.includes(`In my first four weeks I got to ${SEB_RESULT}. That's my own result, not a promise: what you earn depends on`))
  check('the amount is said once, and never in a subject line', WINBACK_BODY.split('$5,000').length === 2 && !WINBACK_SUBJECT_OPTIONS.some((o) => /\$/.test(o)))
  check('it says it is free to use', /it's free to use/.test(WINBACK_BODY) && /for free, no card needed/.test(WINBACK_BODY))
  check('what Seb used it for is in the list too: research, bulk requests, script ideas, upload',
    /Research:/.test(WINBACK_BODY) && /Contact brands in bulk:/.test(WINBACK_BODY) && /Script ideas:/.test(WINBACK_BODY) && /Upload your finished videos to TRYBE/.test(WINBACK_BODY))
  check('the free guide has the TRYBE section the link lands on', /id="trybe"/.test(read('public/freeguide/index.html')))
  check('the TRYBE join link names TRYBE', WINBACK_BODY.includes(`[Join TRYBE free on jointrybe.com](${TRYBE_JOIN_URL})`))
  check('every link says where it goes', [...WINBACK_BODY.matchAll(/\[([^\]]+)\]\((https?:[^)]+)\)/g)].every((m) => /mvpaffiliate\.io|jointrybe\.com|GitHub/.test(m[1])))
  check('no bare address in the text', !/(^|[^(])https?:\/\//m.test(WINBACK_BODY.replace(/\]\(https?:[^)]+\)/g, '](x)')))
  check('the Free numbers come from lib/trybe-free', WINBACK_BODY.includes(`requests to ${FREE_DAILY_SENDS} brands a day`) && WINBACK_BODY.includes(`(${FREE_BRAND_SCRIPTS} scripts)`))
  check('the Plus numbers come from lib/trybe-plan', WINBACK_BODY.includes(`${PAID_BRAND_SCRIPTS} brand scripts a month`) && WINBACK_BODY.includes(`up to ${PAID_DAILY_SENDS} requests a day`)
    && WINBACK_BODY.includes(`$${TRYBE_PLAN_PRICE.month} a month`) && WINBACK_BODY.includes(`first ${TRYBE_TRIAL_DAYS} days are free`))
  check('it says TRYBE is a separate service and SCOUT runs in Chrome on a computer', /TRYBE is a separate service/.test(WINBACK_BODY) && /on a computer, in Google Chrome/.test(WINBACK_BODY))
  check('Plus is the only MVP plan it sells, never a yearly price (Claude Pro is Anthropic\u2019s plan, for the kit)',
    !/\/year|a year|yearly/.test(WINBACK_BODY) && !/Pro\b/.test(WINBACK_BODY.replace(/Claude Pro or Max/g, '')))
}

// ── the renderer ───────────────────────────────────────────────────────────
{
  const body = 'Hi {first_name},\n\n[Open TRYBE MVP on mvpaffiliate.io](https://www.mvpaffiliate.io/login?next=/trybe)\n\nNot on it? [Join TRYBE free on jointrybe.com](https://jointrybe.com/r/X). Or https://example.com.\n\n[Click](javascript:alert(1))'
  const html = renderBroadcastHtml({ subject: 'S', bodyText: body, unsubscribeUrl: 'https://u.example/x', brand: 'TRYBE MVP' })
  check('a link alone on its line is a button', /<a href="https:\/\/www\.mvpaffiliate\.io\/login\?next=\/trybe" style="display:inline-block;[^"]*">Open TRYBE MVP on mvpaffiliate\.io<\/a>/.test(html))
  check('a link inside a sentence shows its words', />Join TRYBE free on jointrybe\.com<\/a>/.test(html))
  check('a bare address is still linked', /href="https:\/\/example\.com"/.test(html))
  check('a javascript: link is never a link', !/href="javascript:/i.test(html))
  check('the header names the sender', />TRYBE MVP<\/span>/.test(html))
  check('TRYBE MVP mail uses its teal', /#0C6E6B/.test(html))
  check('MVP Affiliate mail keeps its purple', /#7C3AED/.test(renderBroadcastHtml({ subject: 'S', bodyText: '[Go to mvpaffiliate.io](https://www.mvpaffiliate.io)', unsubscribeUrl: 'https://u' })))
  const text = renderBroadcastText(body, 'https://u.example/x')
  check('the plain text shows the words, then the address', text.includes('Open TRYBE MVP on mvpaffiliate.io: https://www.mvpaffiliate.io/login?next=/trybe'))
  check('bodyToText leaves plain text alone', bodyToText('Hello there.') === 'Hello there.')
  check('no dashes in the broadcast footers', !DASH.test(text.replace(body, '')) && !DASH.test(html.replace(/<[^>]+>/g, ' ')))
  check('no dashes in the direct message footers', !DASH.test(renderDirectText('Hi', 'a@b.c')) && !DASH.test(renderDirectHtml({ subject: 'S', bodyText: 'Hi' }).replace(/<[^>]+>/g, ' ')))
  const E = read('lib/broadcast-email.ts')
  check('the missing address fallback has no dash', /'MVP Affiliate: mailing address not set'/.test(E))
}

if (fails.length) {
  console.error(`test-broadcast-picks: ${fails.length} failed:\n  ${fails.join('\n  ')}`)
  process.exit(1)
}
console.log('test-broadcast-picks: all checks passed')
