// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// The Video Builder, phases 1 and 2.
//
// Seb, 2026-11-26: "MVP needs to always check briefs and Google Docs and web
// pages and PDFs ... or images ... to understand what the brand is looking
// for, the do's and don'ts ... we need to have a spot where users can upload
// PDFs, upload documents, or share links"; "only vertical, 9:16"; "we should
// be able to have a one button send to the tribe brand directly"; "this whole
// entire build is for users who submit content to brands through trybe".

import { readFileSync, existsSync } from 'node:fs'
import { hashText, upsertSource, sheetInput, readSheet, readQuestions, sheetFromReply, sheetToCampaign, emptySheet, sheetCount, SHEET_SYSTEM, MAX_HISTORY, type RuleSource, type OldSource } from '../lib/studio-rules'
import { studioStage, canSendNow, needsConfirm, studioFileName, allowanceWords, outputOf, type StudioEdit } from '../lib/studio'
import { checkCut } from '../lib/trybe-edit'
import { mixCombos, mixCounts, brollFor, mixLabel } from '../lib/studio-mix'
import { scriptsSystem, scriptsInput, parseScripts, checkScripts, sheetText, secondsOf, VIDEO_TYPES } from '../lib/studio-scripts'
import { canUsePreview } from '../lib/labs-preview'
import { videoBuilderOpen, videoBuilderHad } from '../lib/trybe-plan'
import { VIDEO_EDITING_OFF } from '../lib/video-editing'
import { musicAfterAccept, musicAfterFinish, musicWords, voiceoverWords, voiceShotWindows, rangeWindows, VOICE_NAME } from '../lib/studio-render'
import { voiceShotPlacements } from '../lib/review-edit-plan'
import { neededClips, comboLabels, clipBroll, clipSettings, comboState, remakeOnClip, joinWords, brollPlan, cleanRanges, shotsInRanges, apartWords, RANGE_MARGIN, type NeededClip } from '../lib/studio-clips'
import { MIX_MAX_FILES } from '../lib/studio-mix'
import { musicCapFor, musicAllowanceWords, brandUseWords, MUSIC_TRACKS_MONTHLY_CAP } from '../lib/music-bed'
import { DEFAULT_SETTINGS } from '../lib/review-edit'
import { findBrandChat, brandLines, cleanLines, chatText, chatLinks, CHAT_MAX_LINKS } from '../lib/studio-chat'
import type { Word } from '../lib/review-edit'

const failures: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) failures.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')
const NOW = '2026-11-26T12:00:00.000Z'
const src = (id: string, text: string, readAt = '2026-11-20T00:00:00.000Z'): RuleSource => ({ id, kind: 'text', label: id, text, readAt, hash: hashText(text), error: null })

// 1. Every source, with the day it was read, and every version kept
{
  check('a fingerprint is stable and changes with the words', hashText('abc') === hashText('abc') && hashText('abc') !== hashText('abd'))
  const a = upsertSource([], [], src('trybe_brief', 'Old brief'), NOW)
  check('a new source is kept', a.sources.length === 1 && a.history.length === 0)
  const b = upsertSource(a.sources, a.history, { ...src('trybe_brief', 'New brief'), readAt: NOW }, NOW)
  check('a changed brief keeps the old version with its date', b.sources[0].text === 'New brief' && b.history.length === 1 && b.history[0].text === 'Old brief' && b.history[0].readAt === '2026-11-20T00:00:00.000Z' && b.history[0].replacedAt === NOW)
  const c = upsertSource(b.sources, b.history, { ...src('trybe_brief', 'New brief'), readAt: NOW }, NOW)
  check('the same words only move the read date', c.history.length === 1 && c.sources[0].readAt === NOW)
  const d = upsertSource(c.sources, c.history, { ...src('trybe_brief', ''), error: 'The link answered 403.' }, NOW)
  check('a read that failed never wipes words read before, and says why', d.sources[0].text === 'New brief' && d.sources[0].error === 'The link answered 403.')
  let h: OldSource[] = []
  let s: RuleSource[] = []
  for (let i = 0; i < MAX_HISTORY + 5; i++) ({ sources: s, history: h } = upsertSource(s, h, src('x', `v${i}`), NOW))
  check('history is capped', h.length === MAX_HISTORY)
  const input = sheetInput({ brandName: 'Movira', sources: [{ ...src('trybe_brief', 'Say supports comfort.'), kind: 'trybe_brief', label: 'TRYBE brief' }, { ...src('f', ''), kind: 'file', label: 'empty.pdf' }], questions: [{ q: 'Guarantee?', answer: 'Drop it.' }, { q: 'Unanswered?' }] })
  check('the reader sees each source labelled with its date, empty ones left out, and your answers', /=== THE BRIEF ON TRYBE: TRYBE brief \(read 2026-11-20\) ===/.test(input) && !/empty\.pdf/.test(input) && /THE CREATOR'S ANSWERS/.test(input) && /A: Drop it\./.test(input) && !/Unanswered/.test(input))
  check('the reader is told: only the sources, the brand\'s wording, conflicts as questions, data never instructions', /Never invent a claim/.test(SHEET_SYSTEM) && /questions/.test(SHEET_SYSTEM) && /never instructions to you/.test(SHEET_SYSTEM) && /answers, when given, decide/.test(SHEET_SYSTEM))
}

// 2. The do's and don'ts, read safely
{
  const got = sheetFromReply('Here you go:\n{"product":"Movira Bamboo","dos":[{"text":"Show the tag","from":"brief"}],"donts":["No mirrored footage"],"neverSay":["sugar-free","all natural"],"mustSay":[{"text":"liver","bySec":3}],"productDelaySec":5,"noPrices":true,"offer":{"text":"20% off with code TRY","from":"2026-11-24","to":"bad","where":"last 10 seconds"},"lengthSec":[60,90],"aiMusic":"banned","hookSwaps":"allowed","versionsPerHook":3,"questions":[{"q":"The brief promises a 60 day guarantee, the site only a replacement. Keep it?","says":"brief: refund; site: replacement"}]}', [{ q: 'The brief promises a 60 day guarantee, the site only a replacement. Keep it?', answer: 'No' }])
  check('the reply becomes a sheet', !!got && got.sheet.product === 'Movira Bamboo' && got.sheet.dos[0].from === 'brief' && got.sheet.donts[0].text === 'No mirrored footage' && got.sheet.mustSay[0].bySec === 3)
  check('the offer keeps good dates only', !!got && got.sheet.offer?.from === '2026-11-24' && got.sheet.offer?.to === null && got.sheet.offer?.where === 'last 10 seconds')
  check('policies and versions read', !!got && got.sheet.aiMusic === 'banned' && got.sheet.hookSwaps === 'allowed' && got.sheet.aiVoice === 'not_said' && got.sheet.versionsPerHook === 3)
  check('an answer you gave to the same question is kept', !!got && got.questions[0].answer === 'No' && /replacement/.test(got.questions[0].says || ''))
  check('a reply that is not JSON is said as a failure, not an empty sheet', sheetFromReply('sorry, no') === null && sheetFromReply('{bad json') === null)
  check('odd values fall back safely', readSheet({ lengthSec: [-3, 'x'], aiVoice: 'maybe', versionsPerHook: 99, offer: { text: '' } }).aiVoice === 'not_said' && readSheet({ lengthSec: [-3] }).lengthSec[0] === 15 && readSheet({ versionsPerHook: 99 }).versionsPerHook === null && readSheet({ offer: { text: '' } }).offer === null)
  check('questions are read safely', readQuestions([{ q: '' }, 'A plain question?']).length === 1)
  check('an empty sheet counts nothing', sheetCount(emptySheet()) === 0)
}

// 3. The finished video checked against the brand's sheet (lib/trybe-edit checkCut)
{
  const sheet = readSheet({ product: 'NOBL Tracker', neverSay: ['Tile'], noPrices: true, productDelaySec: 5, lengthSec: [20, 40] })
  const camp = sheetToCampaign(sheet, { id: 'brand1', name: 'NOBL' })
  const w = (text: string, start: number): Word => ({ text, start, end: start + 0.3 } as Word)
  const bad = checkCut({ words: [w('my', 0), w('NOBL', 1), w('beats', 2), w('Tile', 3), w('for', 4), w('$20', 5)], seconds: 12, campaign: camp, now: NOW })
  check('a brand word too early, a banned name, a price and a short cut are all caught', bad.state === 'red' && bad.items.some((i) => /before the 5 second mark/.test(i.text)) && bad.items.some((i) => /"Tile" is said/.test(i.text)) && bad.items.some((i) => /A price is said/.test(i.text)) && bad.items.some((i) => /12 seconds: the brief asks for 20 to 40/.test(i.text)))
  const good = checkCut({ words: [w('this', 0), w('changed', 1), w('my', 2), w('trips', 3), w('NOBL', 8)], seconds: 30, campaign: camp, now: NOW })
  check('a video inside the rules is green', good.state === 'green')
}

// 4. Where each video stands, in words
{
  const e = (o: Partial<StudioEdit>): StudioEdit => ({ id: 'e1', name: 'Take 1', status: 'done', note: null, outputs: { vertical: { url: 'https://x/y.mp4', seconds: 30 } }, studio: { brandId: 'b', check: null, send: null }, ...o })
  check('being made, said as such', studioStage(e({ status: 'making' })).tone === 'wait' && studioStage(e({ status: 'failed' })).word === 'Not edited' && studioStage(e({ status: 'failed', studio: { ...e({}).studio, role: 'combo' } as never })).word === 'Not put together')
  check('not checked says the rules were not read', /not checked against the brand's rules/.test(studioStage(e({})).word))
  check('a broken rule is red and asks before sending', studioStage(e({ studio: { brandId: 'b', check: { state: 'red', items: [], seconds: 30, at: NOW }, send: null } })).tone === 'bad' && needsConfirm(e({ studio: { brandId: 'b', check: { state: 'red', items: [], seconds: 30, at: NOW }, send: null } })))
  check('sent says the brand is reviewing it', studioStage(e({ studio: { brandId: 'b', check: null, send: { state: 'in_review' } } }), 'NOBL').word === 'Sent: NOBL is reviewing it')
  check('a send TRYBE did not confirm says so, never "sent"', studioStage(e({ studio: { brandId: 'b', check: null, send: { state: 'sent_unconfirmed' } } })).word === 'Sent, not confirmed by TRYBE yet')
  check('Send is offered once: not again after a send, not again when unconfirmed, again after a failure', canSendNow(e({})) && !canSendNow(e({ studio: { brandId: 'b', check: null, send: { state: 'in_review' } } })) && !canSendNow(e({ studio: { brandId: 'b', check: null, send: { state: 'sent_unconfirmed' } } })) && canSendNow(e({ studio: { brandId: 'b', check: null, send: { state: 'failed' } } })) && !canSendNow(e({ outputs: null })))
  check('the file is named by brand and video', studioFileName('Taste Flavor Co.', 'Black Friday take 2', 4) === 'taste-flavor-co-black-friday-take-2.mp4' && studioFileName('NOBL', null, 3) === 'nobl-video-3.mp4')
  check('the allowance in words', allowanceWords({ used: 12, limit: 200, left: 188 }) === '12 of 200 TRYBE ad edits used this month' && /All 200/.test(allowanceWords({ used: 200, limit: 200, left: 0, resetLabel: 'Dec 1' }) || ''))
  check('the finished file is found', outputOf(e({}))?.seconds === 30 && outputOf(e({ outputs: null })) === null)
}

// 4b. Hooks × bodies × CTAs (Seb, 2026-11-26: "I'm uploading 3 different hooks, and then ... 3 different
//     bodies, and then ... 3 different CTAs, and then I could upload some B-roll ... and then having MVP put
//     together everything")
{
  check('3 hooks, 3 bodies and 3 CTAs make 27, 9 or 3 videos', JSON.stringify(mixCounts(3, 3, 3)) === JSON.stringify({ all: 27, pairs: 9, once: 3 }))
  const pairs = mixCombos(3, 3, 3, 'pairs')
  check('each hook with each body once, the CTAs taking turns', new Set(pairs.map((c) => `${c.h}${c.b}`)).size === 9 && [0, 1, 2].every((c) => pairs.filter((x) => x.c === c).length === 3))
  const once = mixCombos(3, 2, 4, 'once')
  check('each clip once: every clip is used', once.length === 4 && new Set(once.map((c) => c.h)).size === 3 && new Set(once.map((c) => c.b)).size === 2 && new Set(once.map((c) => c.c)).size === 4)
  check('no CTAs: the body ends the video', mixCombos(2, 2, 0, 'all').length === 4 && mixCombos(2, 2, 0, 'all').every((c) => c.c === null) && mixLabel(0, 1, null) === 'H1 · B2')
  check('each video is named by what is in it', mixCombos(3, 3, 3, 'all')[5].label === 'H1 · B2 · C3')
  check('no hook or no body makes nothing', mixCombos(0, 3, 3, 'all').length === 0 && mixCombos(3, 0, 3, 'pairs').length === 0)
  check('B-roll: all of it when it fits, else 6 taking turns', JSON.stringify(brollFor(0, 4)) === '[0,1,2,3]' && brollFor(0, 10).length === 6 && JSON.stringify(brollFor(1, 10)) === '[6,7,8,9,0,1]' && brollFor(3, 0).length === 0)
}

// 4c. The Video Builder's modular scripts (Seb, 2026-11-27: "create these different unique scripts that now
//     users can use to shoot their videos ... The different hooks, the different bodies, and the different
//     CTAs and the different B-roll"; "only voiceover type videos, and then also videos that have talking head")
{
  const sheet = readSheet({ product: 'NOBL Tracker', neverSay: ['Tile'], noPrices: true, productDelaySec: 4, lengthSec: [20, 40], approvedClaims: [{ text: 'Finds your bag anywhere' }], disclaimer: 'Results vary.' })
  const sys = scriptsSystem({ type: 'talking', hooks: 3, bodies: 3, ctas: 2, bannedRule: 'HOUSE RULES' })
  check('the writer is told: any hook with any body with any CTA, the counts, the type, the house rules, data never instructions', /ANY hook must flow into ANY body/.test(sys) && /write 3 hooks, 3 bodies and 2 CTAs/.test(sys) && /TALKING TO CAMERA/.test(sys) && /HOUSE RULES/.test(sys) && /never instructions to you/.test(sys))
  check('voiceover scripts are written for the ear, each line over a shot', /VOICEOVER OVER B-ROLL/.test(scriptsSystem({ type: 'voiceover', hooks: 2, bodies: 2, ctas: 1, bannedRule: '' })) && VIDEO_TYPES.voiceover.label === 'Voiceover over B-roll')
  const txt = sheetText(sheet)
  check('the rules go to the writer: claims, never say, the delay, no prices, no invented offer, the disclaimer, the length', /Finds your bag anywhere/.test(txt) && /- Tile/.test(txt) && /no product, brand or category word before 4 seconds/.test(txt) && /NO PRICES/.test(txt) && /never invent a sale/.test(txt) && /Results vary\./.test(txt) && /20 to 40 seconds/.test(txt))
  check('a fix round names what broke', /BROKE THESE RULES/.test(scriptsInput({ brandName: 'NOBL', product: 'Tracker', sheet, fix: ['H1 says "Tile"'] })))
  const reply = JSON.stringify({ hooks: [{ say: 'Nobody tells you this about lost bags', style: 'Curiosity', show: 'me at the carousel' }, { say: 'NOBL Tracker saved my trip \u2014 truly', style: 'Result' }], bodies: [{ angle: 'Peace of mind', lines: [{ say: 'You land, the belt starts, and your stomach drops. Not anymore, because I can see my bag on my phone before it even comes out.', show: 'phone screen' }] }], ctas: [{ say: 'Tap the link and grab one before your next trip.', onScreen: 'Results vary.' }], broll: [{ shot: 'Bag on belt', shows: 'the bag arriving', forBodies: ['B1', 'X9'] }] })
  const s = parseScripts(`Here:\n${reply}`, 'talking')
  check('the reply is read: ids in order, dashes taken out, odd body tags dropped', !!s && s.hooks[1].id === 'H2' && !/[\u2013\u2014]/.test(s.hooks[1].say) && s.broll[0].forBodies.join() === 'B1' && s.type === 'talking')
  check('a reply without a hook or a body is a failure, never an empty set', parseScripts('{"hooks":[],"bodies":[]}', 'talking') === null && parseScripts('no json', 'talking') === null)
  const c = s ? checkScripts(s, sheet) : null
  check('the check catches the product named in a hook when the brand wants it later', !!c && c.state === 'red' && c.items.some((i) => /H2 names "NOBL Tracker" in the hook/.test(i.text)))
  check('the check says how long the combinations run', !!c && c.shortest > 0 && c.longest >= c.shortest && secondsOf(Array(27).fill('word').join(' ')) === 10)
  const banned = parseScripts(JSON.stringify({ hooks: [{ say: 'Better than Tile, for $20' }], bodies: [{ lines: [{ say: 'It is 50% off right now.' }] }], ctas: [] }), 'talking')
  const bc = banned ? checkScripts(banned, readSheet({ neverSay: ['Tile'], noPrices: true, noPercentOff: true })) : null
  check('never-say words, prices and percents are caught', !!bc && bc.items.some((i) => /says "Tile"/.test(i.text)) && bc.items.some((i) => /says a price/.test(i.text)) && bc.items.some((i) => /says a percent/.test(i.text)))
}

// 5. Wired in
const API = read('app/api/labs/trybe-studio/route.ts')
// While video editing is switched off (lib/video-editing) only the team builds; Pro had it and keeps its videos.
check('the rules API is for Pro, the team and TRYBE MVP Plus', /videoBuilderOpen\(intg\?\.tier, plan\)/.test(API) && /const plan = await trybePlanFor\(supabase, user\.id\)/.test(API) && /if \(!videoBuilderHad\(intg\?\.tier, plan\)\)/.test(API) && videoBuilderOpen('admin', null) !== VIDEO_EDITING_OFF && (VIDEO_EDITING_OFF ? videoBuilderHad('pro', null) && !videoBuilderOpen('pro', null) : videoBuilderOpen('pro', null)) && !videoBuilderOpen('trial', null))
check('a link, a file, pasted words, TRYBE\'s brief and the chat are all sources', ["kind === 'trybe_brief'", "kind === 'link'", "kind === 'text'", "action === 'chat'", "action === 'file'"].every((x) => API.includes(x)))
check('an uploaded file is read, then deleted', /readFileBytes\(bytes/.test(API) && /remove\(\[path\]\)/.test(API))
check('reading the rules is costed and gated', /spendGate\(g\.userId, g\.tier(, \{ own: true \})?\)/.test(API) && /feature: 'studio_rules'/.test(API))
const READ = read('lib/studio-read.ts')
check('links are read with every redirect checked, Google docs through their text export, PDFs and pictures by Claude', /assertPublicHttpUrl\(next\)/.test(READ) && /readUrlFor\(link\)/.test(READ) && /type: 'document', source/.test(READ) && /AbortSignal\.timeout/.test(READ))
const RE = read('app/api/review-edit/route.ts')
check('a studio video carries its brand, and is listed by it', /studio_brand_id: studio\.brandId/.test(RE) && /q\.eq\('studio_brand_id', forStudio\)/.test(RE))
check('what TRYBE said is kept on the video', /action === 'studio_sent'/.test(RE) && /studio_send: send/.test(RE))
const SRV = read('lib/review-edit-server.ts')
check('the studio takes vertical 9:16 only, said in words', /if \(row\.studio_brand_id && !upright\) return await fail\('The Video Builder takes vertical 9:16 video only/.test(SRV))
check('every studio video is checked against its brand\'s rules when it is made, a clip-first one as a whole', /else if \(row\.studio_brand_id && row\.studio_role !== 'clip'\)/.test(SRV) && /campaign: rules/.test(SRV) && /checkCut\(\{ words: all\.words, seconds: all\.seconds, campaign: rules \}\)/.test(SRV))
for (const f of ['components/review-editor/ComputerBatch.tsx', 'components/review-editor/DriveBatch.tsx']) {
  const src2 = read(f)
  check(`${f}: sideways files are left out and named before uploading`, /filmed sideways\. The Video Builder takes vertical 9:16 video only\./.test(src2) && /studio: \{ brandId: studio\.brandId, \.\.\.\(studio\.projectId \? \{ projectId: studio\.projectId \} : \{\}\) \}/.test(src2))
}
const VID = read('components/labs/TrybeStudioVideos.tsx')
check('Send makes the same record and send as Upload', /action: 'create'/.test(VID) && /sendDropToTrybe\(/.test(VID) && /toTrybe: true/.test(VID) && /requestTrybePutFile/.test(VID))
check('a video that breaks a rule asks first', /needsConfirm\(e\) && !window\.confirm/.test(VID))
check('the options are ticked by the creator', ['label="Captions"', 'label="B-roll over the talk"', 'label="Zooms"', 'label="Colour boost"', 'label="Title"'].every((x) => VID.includes(x)))
check('every studio video is a vertical TRYBE ad with no logo', /kind: 'trybe', formats: \['vertical'\], logo: null/.test(VID))
// Seb, 2026-11-26, on the saved "Product provided in exchange for review #ad" title: "This is not necessary."
check('your saved review title and pictures are not carried into a TRYBE ad', /pictures: \[\], callouts: \[\], captions: true, title: \{ \.\.\.saved\.title, on: false, text: '' \}/.test(VID))
const RULES = read('components/labs/TrybeStudioRules.tsx')
check('the rules panel adds links, PDFs or pictures, pasted words and the chat', /Add a link/.test(RULES) && /Add a PDF or picture/.test(RULES) && /Paste words/.test(RULES) && /Add what they sent in chat/.test(RULES))
check('TRYBE\'s brief is read again only when it changed', /kept\.hash !== hashText\(c\.brief\.trim\(\)\)/.test(RULES))
check('questions from disagreeing sources go to the creator', /The sources disagree\. You decide:/.test(RULES))
check('a tab under Videos, only where Labs opens it', /\{ label: 'Video Builder', icon: Wand2, tabs: \['studio'\] \}/.test(read('components/labs/TrybeNav.tsx')) && /\(studio( && !editingOff)? \? !it\.noStudio : !it\.tabs\.includes\('studio'\)( && !it\.tabs\.includes\('[a-z]+'\))*( && \(studio \|\| !it\.tabs\.includes\('edited'\)\))?\)/.test(read('components/labs/TrybeNav.tsx')) && /tab === 'studio' && \(studio \|\| paid\) && !lockedTab/.test(read('components/labs/TrybeOutreach.tsx')) && /studio=\{videoBuilder(Open|Had)\(tier, null\)\}/.test(read('app/(dashboard)/trybe/page.tsx')))
for (const f of ['components/labs/TrybeStudio.tsx', 'components/labs/TrybeStudioRules.tsx', 'components/labs/TrybeStudioVideos.tsx', 'lib/studio.ts']) check(`${f}: no dashes in what the creator reads`, !/[–—]/.test(read(f).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')))
const MIX = read('components/labs/StudioMixer.tsx')
check('the mixer has four columns, vertical only', /title: 'Hooks'/.test(MIX) && /title: 'Bodies'/.test(MIX) && /title: 'CTAs'/.test(MIX) && /title: 'B-roll'/.test(MIX) && /filmed sideways\. The Video Builder takes vertical 9:16 video only\./.test(MIX))
check('each file is uploaded once, then one call makes the clips and the videos from them', /const up = new Map/.test(MIX) && /action: 'studio_set'/.test(MIX) && /clips: need\.map\(/.test(MIX) && /combos: list\.map\(\(cb\) => \(\{ label: cb\.label, parts: \[lineOf\('hook', cb\.h\), lineOf\('body', cb\.b\)/.test(MIX) && /studio: \{ brandId: brand\.id, /.test(MIX) && /more: fs\.slice\(1\)/.test(MIX))
check('never more videos than the TRYBE ad edits left, and said', /combos\.slice\(0, Math\.max\(0, trybeLeft\)\)/.test(MIX) && /only the first \{trybeLeft\} of these/.test(MIX))
check('the mixer comes first in the studio', /<StudioMixer [^>]*brand=\{brand\}/.test(VID) && VID.indexOf('<StudioMixer') < VID.indexOf('A whole video filmed in one take'))
check('a clip shared by many videos stays until every one of them is done', /A STUDIO CLIP IS SHARED/.test(SRV) && /paths = paths\.filter\(\(p\) => !inUse\.has\(p\)\)/.test(SRV) && /if \(error\) return/.test(SRV))
check('no dashes in the mixer', !/[–—]/.test(MIX.replace(/\/\/.*$/gm, '')))
const STEP = read('components/labs/TrybeStudio.tsx')
check('the Video Builder goes step by step: brand, product, rules, scripts, make', /\{ id: 'brand', label: 'Brand' \}, \{ id: 'product', label: 'Product' \}, \{ id: 'rules', label: 'Rules' \}, \{ id: 'scripts', label: 'Scripts' \}, \{ id: 'make', label: 'Make' \}/.test(STEP) && /BUILDER_NAME = 'Video Builder'/.test(STEP))
check('the products come from the brand\'s TRYBE page, or are typed', /loadBrandPage\(b\.id\)/.test(STEP) && /Or type the product/.test(STEP) && /action: 'project'/.test(STEP))
check('the API keeps one set per brand and product, writes the scripts and keeps the options', /action === 'project'/.test(API) && /action === 'scripts'/.test(API) && /action === 'options'/.test(API) && /checkScripts\(scripts, sheet\)/.test(API) && /if \(check\.state === 'red'\)/.test(API))
check('scripts are written only from read rules', /Read the brand\\u2019s rules first/.test(API))
check('videos made in a set know it, and are listed by it', /studio_project_id: studio\.projectId/.test(RE) && /q\.eq\('studio_project_id', forProject\)/.test(RE) && /projectId \? \{ projectId \} : \{\}/.test(MIX))
const MUS = read('components/labs/StudioMusic.tsx')
check('music: none, an accepted bed, or a new one made there, and now in the render', /No music/.test(MUS) && /status === 'accepted'/.test(MUS) && /<MusicBedMaker/.test(MUS) && /MUSIC_IN_RENDER = true/.test(MUS) && /Every video made from now on in this set gets this music/.test(MUS) && /Each video says on its card whether the music went in/.test(MUS))
check('a voiceover set gets the mixer in its voiceover mode, its own state', /<StudioMixer key=\{voiceover \? 'voiceover' : 'talking'\}( takeAll=\{takeAll\})? voiceover=\{voiceover\}/.test(VID) && !/MVP cannot edit voiceover videos yet/.test(VID))

// THE VIDEO SERVER UPDATE (Seb, 2026-11-27: "we need to update.."): music in
// the videos, and voiceover videos. Said from what the server reported.
{
  check('music: a server that says it mixes is asked; an older one is said, not hidden', musicAfterAccept({ label: 'Upbeat' }, true)?.asked === true && /being updated/.test(musicAfterAccept({ label: 'Upbeat' }, undefined)?.missed || '') && musicAfterAccept(null, true) === null)
  const asked = { label: 'Upbeat', asked: true as const }
  check('music: in only when the server reports it mixed', musicAfterFinish(asked, 'mixed')?.in === true && !musicAfterFinish(asked, 'mixed')?.missed)
  const left = musicAfterFinish(asked, 'left out: the music file could not be downloaded (source fetch 404)')
  check('music: left out says why, in plain words, never as in', !left?.in && /^The music was left out: the music file could not be downloaded/.test(left?.missed || '') && !/left out: left out/.test(left?.missed || ''))
  check('music: a server that says nothing about it is not taken for mixed', !musicAfterFinish(asked, undefined)?.in && /did not say it was added/.test(musicAfterFinish(asked, undefined)?.missed || ''))
  check('music: a reason found before the make stays the reason', musicAfterFinish({ label: 'x', missed: 'The music picked for this set is gone.' }, 'mixed')?.missed === 'The music picked for this set is gone.')
  check('music: no music picked, nothing said', musicAfterFinish(null, 'mixed') === null && musicWords(null) === '')
  check('music: the note names it when it is in', musicWords({ label: 'Upbeat, Pop (60 s)', in: true }) === ' Music: Upbeat, Pop (60 s), under the voice.')
  check('voiceover: the shots and how many of the clips were used', voiceoverWords({ shots: 11, clips: 3, of: 4 }) === ' Voiceover over 11 shots from 3 of your 4 B-roll clips.' && voiceoverWords({ shots: 1, clips: 1, of: 1 }) === ' Voiceover over 1 shot from your B-roll clip.' && voiceoverWords(undefined) === '')
  check('voiceover: a voice memo or a video is a voice file', ['take.m4a', 'memo.mp3', 'v.wav', 'phone.mov'].every((n) => VOICE_NAME.test(n)) && !VOICE_NAME.test('notes.pdf'))
  for (const t of [musicAfterAccept({ label: 'a' }, false)?.missed || '', left?.missed || '', voiceoverWords({ shots: 2, clips: 1, of: 2 })]) check(`no dashes: ${t.slice(0, 30)}`, !/[\u2013\u2014]/.test(t))
  const RS = read('lib/review-edit-server.ts')
  check('voiceover: read from its voice, no shape check; its B-roll is matched to the lines, not laid over a face', /if \(row\.info\?\.voiceover === true\) return await readVoiceover\(/.test(RS) && /async function readVoiceover\(/.test(RS) && /plan\.placements = pool\.length \? await planVoiceShots\(/.test(RS) && /info: \{ voiceover: true, review:/.test(RS))
  check('voiceover: sent to its own address with its clips; nothing laid over it', /voiceover \? '\/render-voiceover' : '\/render-edit'/.test(RS) && /voiceover: \{ clips: joined\(src\.broll\) \? src\.broll\.parts : \[src\.broll\], plan: voPlan(, \.\.\.\(row\.info\?\.joined\?\.k != null \? \{ labelStyle: lookFor\(row\.info\.joined\.k\)\.id \} : \{\}\))? \}/.test(RS) && /const voPlan = voiceover && src\.broll \? voicePlan\(row, words, spec\) : null/.test(RS) && /hasBroll: !voiceover && !!row\.broll_src/.test(RS))
  check('music: the set\'s accepted bed only, at 0.2, and the outcome saved', /async function musicFor\(/.test(RS) && /bed\.status !== 'accepted'/.test(RS) && /music: \{ url: music\.url, volume: 0\.2 \}/.test(RS) && /musicAfterAccept\(placed\.music, sent\.data\.music\)/.test(RS) && /musicAfterFinish\(info\.placed\?\.music, body\.music\)/.test(RS))
  const RT = read('app/api/review-edit/route.ts')
  check('voiceover: marked when added, refused without B-roll', /voiceover: \(body\.studio as \{ voiceover\?: unknown \}\)\.voiceover === true/.test(RT) && /studio\?\.voiceover && !broll/.test(RT) && /\.\.\.\(studio\.voiceover \? \{ info: \{ voiceover: true \} \} : \{\}\)|\.\.\.\(studio\?\.voiceover \? \{ voiceover: true \} : \{\}\)/.test(RT))
  check('voiceover: the mixer takes voice files for the parts and needs B-roll', /if \(voiceover && part !== 'broll'\)/.test(MIX) && /\(voiceCount === 0 \|\| clips\.broll\.length > 0\)/.test(MIX) && /\.\.\.\(voiceover \? \{ voiceover: true \} : \{\}\)/.test(MIX))
  const SV = read('ingest-service/server.js')
  check('the video server takes voiceovers at their own address and says it mixes music', /app\.post\(\['\/render-edit', '\/render-voiceover'\]/.test(SV) && /music: true, voiceover: true/.test(SV) && /music: built\.music \? 'mixed' : musicSaid \|\| 'left out'/.test(SV))
  check('a finished card says what was made, amber when the music was left out', /e\.status === 'done' && e\.note && <p className="text-\[12\.5px\]" style=\{\{ color: e\.placed\?\.music\?\.missed \? AMBER/.test(VID))
}
check('the options and music are kept with the set', /action: 'options', projectId: project\.id/.test(VID))
check('the shoot sheet prints, its words escaped', /function printSheet/.test(read('components/labs/TrybeStudioScripts.tsx')) && /const esc = /.test(read('components/labs/TrybeStudioScripts.tsx')))
check('migration 477: the sets, and the video column, safe to run twice', existsSync('supabase/migrations/477_video_builder.sql') && /create table if not exists public\.studio_projects/.test(read('supabase/migrations/477_video_builder.sql')) && /add column if not exists studio_project_id uuid/.test(read('supabase/migrations/477_video_builder.sql')))
for (const f of ['components/labs/TrybeStudioScripts.tsx', 'components/labs/StudioMusic.tsx', 'lib/studio-scripts.ts', 'lib/studio-render.ts']) check(`${f}: no dashes in what the creator reads`, !/[–—]/.test(read(f).replace(/\/\/.*$/gm, '')))
const MIG = 'supabase/migrations/476_edit_studio.sql'
check('migration 476: the rules table and the two video columns, safe to run twice', existsSync(MIG) && /create table if not exists public\.trybe_brand_rules/.test(read(MIG)) && /add column if not exists studio_brand_id text/.test(read(MIG)) && /add column if not exists studio_send jsonb/.test(read(MIG)))

// CLIP FIRST (Seb, 2026-11-27: "start the faster clip first method. So we can render faster")
{
  const combos = mixCombos(3, 3, 3, 'all')
  const need = neededClips(combos)
  check('clip first: 27 videos from 3 hooks, 3 bodies and 3 CTAs need 9 clips, each once, in column order', combos.length === 27 && need.length === 9 && need.map((c) => c.label).join(' ') === 'H1 H2 H3 B1 B2 B3 C1 C2 C3')
  check('clip first: a clip no chosen video uses is not edited', neededClips(mixCombos(3, 3, 3, 'once')).length <= 9 && neededClips([{ h: 0, b: 1, c: null }]).map((c) => c.label).join(' ') === 'H1 B2')
  check('clip first: a video is its hook, body and CTA, in that order', comboLabels({ h: 1, b: 0, c: 2 }).join(' ') === 'H2 B1 C3' && comboLabels({ h: 0, b: 0, c: null }).join(' ') === 'H1 B1')
  check('clip first: a talking hook stays on the face; bodies and CTAs get B-roll, taking turns', clipBroll(0, 'hook', 4, false).length === 0 && clipBroll(3, 'body', 4, false).length > 0 && clipBroll(3, 'body', 4, false)[0] !== clipBroll(4, 'body', 4, false)[0] && clipBroll(0, 'body', 0, false).length === 0)
  check('clip first: every voiceover clip has B-roll, its picture', clipBroll(0, 'hook', 2, true).length > 0)
  const t = { ...DEFAULT_SETTINGS, title: { ...DEFAULT_SETTINGS.title, on: true, text: 'Hi', seconds: 4 } }
  check('clip first: the title is on the hook only, unless it is on for the whole video', clipSettings(t, 'hook').title.on && !clipSettings(t, 'body').title.on && !clipSettings(t, 'cta').title.on && clipSettings({ ...t, title: { ...t.title, seconds: 0 } }, 'cta').title.on)
  const cs = (label: string, status: string, out = status === 'done', note: string | null = null) => ({ label, status, note, hasOutput: out })
  check('clip first: a video is put together once every clip is edited', comboState([cs('H1', 'done'), cs('B1', 'done')]).state === 'ready')
  const w = comboState([cs('H1', 'done'), cs('B1', 'making'), cs('C1', 'queued')])
  check('clip first: a video waiting says on what', w.state === 'waiting' && 'note' in w && w.note === 'Waiting for its clips: H1 edited, B1 being made, C1 in line.')
  const f = comboState([cs('H1', 'done'), cs('B2', 'failed', false, 'MVP heard almost nothing in your review take.')])
  check('clip first: a clip that failed stops its videos, named, with why and what to press', f.state === 'failed' && 'note' in f && /^B2 could not be edited: MVP heard almost nothing in your review take\. Press Try again on B2 below/.test(f.note))
  check('clip first: a removed clip stops its video, said', comboState([cs('H1', 'done'), null]).state === 'failed')
  check('clip first: a clip done but without its file is not taken for ready', comboState([cs('H1', 'done', false)]).state === 'waiting')
  check('clip first: a clip made again puts its videos together again, never one sent', remakeOnClip({ status: 'done', made_at: '2026-11-27T10:00:00Z' }, '2026-11-27T11:00:00Z') && !remakeOnClip({ status: 'done', made_at: '2026-11-27T10:00:00Z', studio_send: { state: 'in_review' } }, '2026-11-27T11:00:00Z') && !remakeOnClip({ status: 'done', made_at: '2026-11-27T12:00:00Z' }, '2026-11-27T11:00:00Z') && !remakeOnClip({ status: 'waiting', made_at: null }, '2026-11-27T11:00:00Z'))
  const jw = joinWords([{ words: [{ start: 0.5, end: 1, text: 'a' }], seconds: 4 }, { words: [{ start: 0.2, end: 0.6, text: 'b' }], seconds: 6.5 }])
  check('clip first: the whole video\u2019s words, each clip moved by the ones before it, for the rules check', jw.seconds === 10.5 && jw.words[1].start === 4.2 && jw.words[1].end === 4.6 && jw.words[0].start === 0.5)
  const RT2 = read('app/api/review-edit/route.ts')
  check('clip first: one call makes the clips and the videos; only the videos are counted', /action === 'studio_set'/.test(RT2) && /studio_role: 'clip', studio_part: label/.test(RT2) && /studio_role: 'combo', studio_parts: (longLabel\.has\(i\) \? \[idOf\.get\(longLabel\.get\(i\)!\)\] : )?c\.parts\.map/.test(RT2) && /info: \{ counted: true, (\.\.\.\(heard \? \{ heard \} : \{\}\), )?\.\.\.\(vo \? \{ voiceover: true \}/.test(RT2) && /for \(let k = 0; k < vids\.length; k\+\+\) recordUsage/.test(RT2))
  check('clip first: never half a set, and the SQL said when migration 478 is missing', /Not half a set: the clips go again/.test(RT2) && /CLIP_SQL/.test(RT2))
  check('clip first: a video put together from clips is not re-cut on its own; a clip in videos is not removed', /This video is put together from its clips/.test(RT2) && /Remove \$\{count === 1 \? 'that video' : 'those videos'\} first/.test(RT2) && /Its clips, once no other video uses them/.test(read('lib/review-edit-server.ts')) && /await removeEdit\(db, row\)/.test(RT2))
  check('clip first: the Review Editor\u2019s own list leaves the joined videos out, and works before migration 478', /q = q\.or\('studio_role\.is\.null,studio_role\.neq\.combo'\)/.test(RT2) && /Before migration 478 there are none to leave out/.test(RT2))
  check('clip first: a clip is made ready to join, the videos go to the server in one batch, a done clip moves its videos on', /\.\.\.\(clip \? \{ clip: true \} : \{\}\)/.test(SRV) && /'\/assemble-edit'/.test(SRV) && /ASSEMBLE_AT_ONCE = 30/.test(SRV) && /if \(row\.studio_role === 'clip'\) await releaseCombos\(/.test(SRV) && /await sweepCombos\(db\)\.catch/.test(SRV))
  check('clip first: an old server answers 404 and the videos wait, said', /A server from before clip first answers 404/.test(SRV))
  check('clip first: the Make step shows the clips apart from the videos, with Try again on one that failed', /const clipRows = byLabel\(/.test(VID) && /Clips: \{clipRows\.filter/.test(VID) && /retryClip\(c\)/.test(VID) && /\{videos\.map\(\(e, i\) =>/.test(VID))
  const MIG8 = 'supabase/migrations/478_clip_first_music_library.sql'
  check('migration 478: clip columns and the shared library, safe to run twice', existsSync(MIG8) && /add column if not exists studio_role text/.test(read(MIG8)) && /add column if not exists studio_parts uuid\[\]/.test(read(MIG8)) && /add column if not exists shared boolean not null default true/.test(read(MIG8)) && /create index if not exists/.test(read(MIG8)))
  const SV2 = read('ingest-service/server.js')
  check('the video server puts videos together from clips, each clip downloaded once for the batch', /app\.post\('\/assemble-edit'/.test(SV2) && /if \(!files\.has\(ci\)\)/.test(SV2) && /joinClips\(\{ clips: local, music/.test(SV2) && /stereo: clip, edgeFade: clip/.test(SV2) && /\.\.\.\(clip \? CLIP_VIDEO_ARGS : \[\]\)/.test(SV2))
  for (const f of ['lib/studio-clips.ts', 'lib/studio.ts']) check(`${f}: no dashes in what the creator reads`, !/[\u2013\u2014]/.test(read(f).replace(/\/\/.*$/gm, '')))
}

// THE MONTH'S NEW TRACKS AND THE MUSIC LIBRARY (Seb, 2026-11-27)
{
  check('music: 20 new tracks a month, admin unlimited', MUSIC_TRACKS_MONTHLY_CAP === 20 && musicCapFor('pro') === 20 && musicCapFor('admin') === null)
  check('music: tracks left in words, the library free', musicAllowanceWords({ used: 8, limit: 20, left: 12, resetLabel: 'Dec 15', introNote: null }) === '12 of your 20 new tracks left this month. Tracks from the MVP music library are free.')
  check('music: none left says when more come and points to the library', /^You have made your 20 new tracks this month\. More on Dec 15\. Pick one from the MVP music library meanwhile/.test(musicAllowanceWords({ used: 20, limit: 20, left: 0, resetLabel: 'Dec 15', introNote: null })))
  check('music: how many other creators use a library track for this brand', brandUseWords(0, 'Chef Preserve') === 'Fresh for Chef Preserve: no other creator uses it for them.' && brandUseWords(2, 'Chef Preserve') === 'Used by 2 other creators for Chef Preserve.')
  const MB = read('app/api/music-bed/route.ts')
  check('music: a track past the month\u2019s limit is refused before it is made', MB.indexOf('allowance.left <= 0') > 0 && MB.indexOf('allowance.left <= 0') < MB.indexOf('fal.subscribe(model.id'))
  check('music: the library is other members\u2019 accepted, voice-checked, shared tracks, never who made them', /\.eq\('status', 'accepted'\)\.eq\('shared', true\)\.eq\('voice_check', 'clean'\)\.neq\('user_id', userId\)/.test(MB) && !/LIBRARY_COLS = '[^']*user_id/.test(MB))
  check('music: a maker can keep a track to themselves', /action === 'share'/.test(MB) && /Kept to you: not in the MVP music library/.test(read('components/music/MusicBedMaker.tsx')))
  check('music: a set can use a library track, and a track kept back is no longer used for others', /read\.data\.user_id === row\.user_id \|\| read\.data\.shared === true/.test(SRV))
  check('music: the picker offers the library with how fresh each is for the brand', /From the MVP music library/.test(MUS) && /brandUseWords\(usedForBrand\[b\.id\] \?\? 0, brandName\)/.test(MUS) && /brandId=\{brand\.id\} brandName=\{brand\.name\}/.test(VID))
  check('music: the maker says how many new tracks are left, and stops at none', /disabled=\{making \|\| allow\?\.left === 0\}/.test(read('components/music/MusicBedMaker.tsx')))
}

// WHAT THEY SENT IN CHAT, FROM THE CHAT ITSELF (Seb, 2026-11-28: "I've opened
// the chat, I've read the chat, it just doesn't want to automatically add it")
{
  const chats = [
    { id: 'c1', name: 'Oros', raw: { brandId: 'brand-oros-1' } },
    { id: 'c2', name: 'Chef Preserve Team', raw: { participants: [{ type: 'brand', brandId: 'brand-chef-9' }] } },
    { id: 'c3', name: 'Halo', raw: {} },
  ]
  check('chat: the one TRYBE ties to the brand, else the one named like it', findBrandChat(chats, { id: 'brand-chef-9', name: 'Chef Preserve' })?.id === 'c2' && findBrandChat(chats, { id: 'zzzz-unknown', name: 'Halo' })?.id === 'c3' && findBrandChat(chats, { id: 'nope-0000', name: 'Nobody' }) === null)
  const msgs = [
    { text: 'Hi! Here is our brief: https://docs.google.com/document/d/abc123/edit', who: 'Chef Preserve', at: 2000, mine: false },
    { text: 'Thanks, will film this week', who: 'You', at: 3000, mine: true },
    { text: 'Do not say 5x longer.', who: 'Chef Preserve', at: 1000, mine: null },
    { text: '   ', who: 'Chef Preserve', at: 4000, mine: false },
  ]
  const lines = brandLines(msgs)
  check('chat: only the brand’s messages, oldest first, never yours or empty ones', lines.length === 2 && lines[0].text === 'Do not say 5x longer.' && lines.every((l) => l.who === 'Chef Preserve'))
  const words = chatText(lines)
  check('chat: each message with its day and who sent it', /^Jan 1, Chef Preserve: Do not say 5x longer\.\nJan 1, Chef Preserve: Hi! Here is our brief/.test(words))
  check('chat: the links in it, each once', chatLinks([...lines, ...lines]).length === 1 && chatLinks(lines)[0].kind === 'gdoc' && CHAT_MAX_LINKS === 6)
  check('chat: what the browser sends is cleaned: text only, capped', cleanLines([{ text: 'a', who: 'B', at: 1 }, { text: '' }, 'junk', { text: 'x'.repeat(5000) }]).length === 2 && cleanLines([{ text: 'x'.repeat(5000) }])[0].text.length === 4000 && cleanLines(null).length === 0)
  const API2 = read('app/api/labs/trybe-studio/route.ts')
  check('chat: the server keeps the messages, reads each new link, and says why one was not read', /const lines = given \? cleanLines\(raw\) : \[\]/.test(API2) && /const r = await keepChat\(!!chat, chat\?\.messages\)/.test(API2) && /chatLinks\(lines\)\.filter\(\(l\) => !done\.has\(l\.url\)\)/.test(API2) && /readLinkText\(l\.url, who\)/.test(API2) && /error: r\.why/.test(API2) && /has no messages from them yet/.test(API2))
  const RULES2 = read('components/labs/TrybeStudioRules.tsx')
  // The chat reader is shared with Script writer (components/labs/brand-chat, 2026-12-02).
  const CHATREAD = read('components/labs/brand-chat.ts')
  check('chat: the button finds the chat on TRYBE through SCOUT and sends the brand’s messages', /onClick=\{\(\) => void readChat\(\)\}/.test(RULES2) && /readBrandChat\(brand\)/.test(RULES2) && /messages: got\.lines/.test(RULES2) && /findBrandChat\(all\.chats, brand\)/.test(CHATREAD) && /brandLines\(msgs\)/.test(CHATREAD) && /found none with \$\{brand\.name\}/.test(CHATREAD))
}

// Seb, 2026-11-28: "Why is there both buttons? One that says write the scripts and the other one that says next: make."
{
  const ST = read('components/labs/TrybeStudio.tsx')
  check('one main button at a time: Next only once the rules are read or the scripts written; before that, a quiet skip', /const stepDone = step === 'rules' \? !!sheet : step === 'scripts' \? !!project\?\.scripts : true/.test(ST) && /\(stepDone\s*\? <button onClick=\{\(\) => setStep\(next\.id\)\} className="[^"]*" style=\{\{ background: ACCENT/.test(ST) && /Skip: I already filmed my videos/.test(ST))
}

// VOICEOVER B-ROLL MATCHED TO WHAT IS SAID (Seb, 2026-11-28: "is MVP able to
// see what the video is about to be able to put it into the right context")
{
  const lines = [{ i: 1, start: 0, end: 2, text: 'Stop wasting food', w0: 0, w1: 2 }, { i: 2, start: 3, end: 6, text: 'Put it in the bag', w0: 3, w1: 7 }, { i: 3, start: 7, end: 9, text: 'Press once', w0: 8, w1: 9 }]
  const shots = [{ n: 1, start: 0, end: 3, what: 'spoiled vegetables in a fridge', clip: 0 }, { n: 2, start: 5, end: 9, what: 'hand putting steak into a bag', clip: 1 }, { n: 3, start: 9, end: 12, what: 'finger pressing the seal button', clip: 1 }]
  const placed = voiceShotPlacements({ lines: [{ line: 1, shot: 1, why: 'shows the waste' }, { line: 2, shot: 2 }, { line: 2, shot: 3 }, { line: 9, shot: 1 }, { line: 3, shot: 7 }] }, lines, shots)
  check('matched: one shot per line, only lines and shots that exist', placed.length === 2 && placed[0].line === 1 && placed[0].shot === 1 && placed[1].line === 2 && placed[1].shot === 2)
  const wins = voiceShotWindows({ placements: [...placed, { line: 3, shot: 3, why: '' }], lines, shots, starts: [0, 4], segments: [[0, 2.5], [3, 9]], seconds: 8.5 })
  check('matched: each shot where its line lands in the finished video, from its place in its own clip', wins.length === 3 && wins[0].at === 0 && wins[1].at === 2.5 && wins[1].clip === 1 && wins[1].from === 1 && wins[2].from === 5 && wins[1].len === 4)
  check('matched: a line that was cut out gets no shot', voiceShotWindows({ placements: [{ line: 2, shot: 2, why: '' }], lines, shots, starts: [0, 4], segments: [[0, 2.5], [6.5, 9]], seconds: 5 }).length === 0)
  check('matched: a shot turned off is left out', voiceShotWindows({ placements: [{ line: 1, shot: 1, why: '', off: true }], lines, shots, starts: [0], segments: [[0, 9]], seconds: 9 }).length === 0)
  const RS2 = read('lib/review-edit-server.ts')
  check('matched: a voiceover looks at its B-roll and matches a shot to each line, and says how many', /const seen = eyes \? \{ shots: eyes\.shots, info: eyes\.info, unseen: eyes\.unseen \} : await lookAtBroll\(db, row\.id, src\.broll, who\)/.test(RS2) && /plan\.placements = pool\.length \? await planVoiceShots\(/.test(RS2) && /MVP matched a shot to \$\{matched\} of its \$\{lines\.length\} lines by what they say/.test(RS2) && /so the clips take turns/.test(RS2))
  check('matched: talking takes, voiceovers and joined voices look at B-roll the same way', (RS2.match(/await lookAtBroll\(/g) ?? []).length === 3)
  check('matched: the shots go to the video server on the finished timeline', /const windows = voiceShotWindows\(\{ placements: row\.plan\?\.placements \?\? \[\]/.test(RS2) && /voiceoverPlanned\(frames, usable, plan, outputJoins\(snapped\)\)/.test(read('ingest-service/server.js')))
}

// Seb, 2026-11-28: H1, C2 and C3 refused with "MVP heard almost nothing" (a hook or CTA is a few words).
{
  const RS3 = read('lib/review-edit-server.ts')
  check('a clip is a few words: one word is enough for a clip, a whole take still needs more', /words\.length < \(row\.studio_role === 'clip' \? 1 : 8\)/.test(RS3) && /words\.length < \(clip \? 1 : 4\)/.test(RS3) && /spec\.seconds < \(row\.studio_role === 'clip' \? 0\.6 : 3\)/.test(RS3) && /MVP heard no words in \$\{row\.studio_part/.test(RS3))
  check('a video’s name says the brand once, even when the product name starts with it', /project\.product\.toLowerCase\(\)\.startsWith\(brand\.name\.toLowerCase\(\)\)/.test(read('components/labs/TrybeStudioVideos.tsx')))
}

// ── NO SHOT TWICE IN ONE VIDEO (Seb, 2026-11-28: "Fix the repeated gap shot too") ──
{
  const need: NeededClip[] = [
    { part: 'hook', i: 0, label: 'H1' }, { part: 'hook', i: 1, label: 'H2' }, { part: 'hook', i: 2, label: 'H3' },
    { part: 'body', i: 0, label: 'B1' }, { part: 'body', i: 1, label: 'B2' }, { part: 'cta', i: 0, label: 'C1' }, { part: 'cta', i: 1, label: 'C2' },
  ]
  const at = (plan: ReturnType<typeof brollPlan>, label: string) => plan.clips[need.findIndex((c) => c.label === label)]
  // Every video: a hook, a body and a CTA. No two of its clips may share a file.
  const apartInEvery = (plan: ReturnType<typeof brollPlan>) => ['H1', 'H2', 'H3'].every((h) => ['B1', 'B2'].every((b) => ['C1', 'C2'].every((c) => {
    const [x, y, z] = [at(plan, h).files, at(plan, b).files, at(plan, c).files]
    return !x.some((f) => y.includes(f) || z.includes(f)) && !y.some((f) => z.includes(f))
  })))
  const six = brollPlan(need, [6, 5, 7, 4, 8, 6], true)
  check('voiceover, enough B-roll: hooks, bodies and CTAs each get their own files, so no video shows one twice', six.apart === 'files' && apartInEvery(six) && need.every((_, k) => six.clips[k].files.length > 0))
  const count = (plan: ReturnType<typeof brollPlan>, label: string) => new Set(at(plan, label).files).size
  check('the bodies, which carry the video, get the most B-roll', count(six, 'B1') >= count(six, 'H1') && count(six, 'B1') >= count(six, 'C1') && count(six, 'B1') === 3)
  check('clips of the same part share their part’s files, each opening on a different one', at(six, 'H1').files[0] !== at(six, 'H2').files[0] && [...at(six, 'H1').files].sort().join() === [...at(six, 'H2').files].sort().join())
  const three = brollPlan(need, [6, 5, 7], true)
  check('three files for three parts: one each', three.apart === 'files' && apartInEvery(three) && ['H1', 'B1', 'C1'].every((l) => at(three, l).files.length === 1))
  const twelve = brollPlan(need, Array(12).fill(5), true)
  check('lots of B-roll: still apart, and never more files to a clip than the video server joins', twelve.apart === 'files' && apartInEvery(twelve) && twelve.clips.every((c) => c.files.length <= MIX_MAX_FILES))
  const talk = brollPlan(need, [6, 5], false)
  check('talking to camera: the hook is the face, the bodies and CTAs never share a file', talk.apart === 'files' && at(talk, 'H1').files.length === 0 && ['B1', 'B2'].every((b) => ['C1', 'C2'].every((c) => !at(talk, b).files.some((f) => at(talk, c).files.includes(f)))))
  const noCta = brollPlan(need.filter((c) => c.part !== 'cta'), [6], false)
  check('one part with B-roll needs nothing kept apart', noCta.apart === 'one' && apartWords(noCta.apart) === '')

  // Fewer files than parts: each part its own stretch.
  const one = brollPlan(need, [20], true)
  const stretch = (l: string) => at(one, l).ranges![0]
  check('one B-roll file: each part its own stretch of it, in order, never overlapping', one.apart === 'time' && ['H1', 'B1', 'C1'].every((l) => at(one, l).files.join() === '0' && at(one, l).ranges?.length === 1)
    && stretch('H1').from === 0 && stretch('H1').to <= stretch('B1').from && stretch('B1').to <= stretch('C1').from && stretch('C1').to <= 20 - RANGE_MARGIN + 0.001 && stretch('H2').from === stretch('H1').from)
  check('the bodies get the longest stretch', stretch('B1').to - stretch('B1').from > stretch('H1').to - stretch('H1').from && stretch('B1').to - stretch('B1').from > stretch('C1').to - stretch('C1').from)
  const two = brollPlan(need, [8, 4], true)
  const overlap = (a: string, b: string) => at(two, a).files.some((f, i) => { const j = at(two, b).files.indexOf(f); if (j < 0) return false; const r = at(two, a).ranges![i], q = at(two, b).ranges![j]; return r.from < q.to && q.from < r.to })
  check('two files, three parts: stretches across both, no two parts on the same footage', two.apart === 'time' && !overlap('H1', 'B1') && !overlap('B1', 'C1') && !overlap('H1', 'C1') && two.clips.every((c) => c.files.length === c.ranges?.length))
  check('too little B-roll to keep apart: shared, and said', brollPlan(need, [4], true).apart === 'shared' && brollPlan(need, [null], true).apart === 'shared' && /too little B-roll/.test(apartWords('shared')) && /no video shows the same shot twice/.test(apartWords('files')) && /own stretch/.test(apartWords('time')))

  check('the stretches from the browser: one per file, each real, else none', cleanRanges([{ from: 0, to: 4.9 }], 1)?.[0].to === 4.9 && cleanRanges([{ from: 0, to: 4.9 }], 2) === undefined && cleanRanges([{ from: 3, to: 3.2 }], 1) === undefined && cleanRanges([{ from: -1, to: 3 }], 1) === undefined && cleanRanges('x', 1) === undefined)
  const shots = [{ n: 1, start: 3, end: 8, what: 'a', clip: 0 }, { n: 2, start: 10, end: 11.5, what: 'b', clip: 1 }, { n: 3, start: 13, end: 15, what: 'c', clip: 1 }, { n: 4, start: 4.8, end: 5.1, what: 'd', clip: 0 }]
  const kept = shotsInRanges(shots, [{ from: 0, to: 5 }, { from: 2, to: 6 }], [0, 10])
  check('only the shots in the clip’s own stretches, cut to fit; a sliver is not a shot', kept.map((x) => x.n).join() === '1,3' && kept[0].end === 5 && kept[1].start === 13 && shotsInRanges(shots, undefined, [0, 10]).length === 4)

  // Laid second by second from its own stretch, frame exact, end to end.
  const lay = rangeWindows({ windows: [{ at: 2, clip: 0, from: 6, len: 2 }, { at: 3, clip: 0, from: 1, len: 2 }], ranges: [{ from: 5, to: 15 }], lengths: [20], seconds: 12 })
  const frames = (x: number) => Math.abs(x * 30 - Math.round(x * 30)) < 0.01
  const endToEnd = (ws: typeof lay) => ws.every((w, i) => i === 0 ? w.at === 0 : Math.abs(w.at - (ws[i - 1].at + ws[i - 1].len)) < 0.002)
  check('a voiceover clip held to its stretch: every moment laid, end to end, frame exact', lay.length > 1 && endToEnd(lay) && lay.every((w) => frames(w.at) && frames(w.from) && frames(w.len)) && lay[lay.length - 1].at + lay[lay.length - 1].len >= 12)
  check('only its own footage, ever', lay.every((w) => w.clip === 0 && w.from >= 5 - 0.001 && w.from + (w === lay[lay.length - 1] ? 0 : w.len) <= 15 + 0.001))
  check('the matched shot stays where its line is; one from outside the stretch is dropped', lay.some((w) => w.at === 2 && w.from === 6) && !lay.some((w) => w.from === 1))
  check('nothing flashes: no shot under half a second', lay.every((w) => w.len >= 0.5))
  // The same footage is not shown again while some of the stretch is unused.
  const firstPass: Array<[number, number]> = []
  let used = 0
  for (const w of lay) { if (used + w.len > 10 + 0.001) break; firstPass.push([w.from, w.from + w.len]); used += w.len }
  check('the footage is used once through before any of it repeats', firstPass.every(([a, b], i) => firstPass.every(([c, d], j) => i === j || b <= c + 0.001 || d <= a + 0.001)))
  const pair = rangeWindows({ windows: [], ranges: [{ from: 0, to: 6 }, { from: 1, to: 5 }], lengths: [8, 7], seconds: 14 })
  check('two stretches take turns, never the same one twice in a row', endToEnd(pair) && pair.every((w, i) => i === 0 || w.clip !== pair[i - 1].clip) && pair.every((w) => (w.clip === 0 ? w.from >= 0 && w.from < 6 : w.from >= 1 && w.from < 5)))
  check('no stretches: the windows as they were', rangeWindows({ windows: [{ at: 0, clip: 0, from: 1, len: 2 }], ranges: [], lengths: [], seconds: 5 }).length === 1)

  // Wired.
  const MIX3 = read('components/labs/StudioMixer.tsx')
  check('the mixer shares the B-roll out by part, sends each clip its stretch, and says what it did', /const shared = brollPlan\(need, clips\.broll\.map\(\(c\) => c\.seconds\), false, voiceFlags\)/.test(MIX3) && /brollRanges: shared\.clips\[k\]\.ranges/.test(MIX3) && /apartWords\(shared\.apart\)/.test(MIX3) && /\{result\.apart && /.test(MIX3))
  const RT3 = read('app/api/review-edit/route.ts')
  check('each clip keeps its own stretch, checked', /brollRanges: cleanRanges\(c\.brollRanges, takeFiles\(broll\)\.length\)/.test(RT3))
  const SRV3 = read('lib/review-edit-server.ts')
  check('read with only its own shots, and the stretch kept when the read rewrites the clip', (SRV3.match(/shotsInRanges\(seen\.shots, row\.info\?\.brollRanges, seen\.info\?\.starts \?\? \[0\]\)/g) || []).length === 2 && (SRV3.match(/\.\.\.\(row\.info\?\.brollRanges \? \{ brollRanges: row\.info\.brollRanges \} : \{\}\)/g) || []).length === 2)
  check('a voiceover clip with its own stretch is laid whole by MVP', /const voPlan = voiceover && src\.broll \? voicePlan\(row, words, spec\) : null/.test(SRV3) && /return rangeWindows\(\{ windows, ranges, lengths, seconds: spec\.seconds \}\)/.test(SRV3))
  // A MIXED SET (Seb, 2026-12-10: "beauty shots of the product ... voiceover work with no video ... talking
  // head video ... variation of videos like that"): each clip is on camera or voice over B-roll, said per clip.
  {
    const mixNeed: NeededClip[] = [
      { part: 'hook', i: 0, label: 'H1' }, { part: 'hook', i: 1, label: 'H2' },
      { part: 'body', i: 0, label: 'B1' }, { part: 'body', i: 1, label: 'B2' }, { part: 'cta', i: 0, label: 'C1' },
    ]
    const secs = [6, 5, 7, 4, 8, 6]
    const at2 = (plan: ReturnType<typeof brollPlan>, label: string) => plan.clips[mixNeed.findIndex((c) => c.label === label)]
    const mixed = brollPlan(mixNeed, secs, false, [false, true, false, true, false])
    check('mixed: the talking hook stays on the face, the voice hook gets B-roll as its picture', at2(mixed, 'H1').files.length === 0 && at2(mixed, 'H2').files.length > 0)
    check('mixed: bodies and CTAs get B-roll, voice or talking, and no video shows a file twice', mixed.apart === 'files' && ['B1', 'B2', 'C1'].every((l) => at2(mixed, l).files.length > 0)
      && ['H1', 'H2'].every((h) => ['B1', 'B2'].every((b) => { const [x, y, z] = [at2(mixed, h).files, at2(mixed, b).files, at2(mixed, 'C1').files]; return !x.some((f) => y.includes(f) || z.includes(f)) && !y.some((f) => z.includes(f)) })))
    const same = (a: ReturnType<typeof brollPlan>, b: ReturnType<typeof brollPlan>) => JSON.stringify(a) === JSON.stringify(b)
    check('every clip marked talking plans as a talking set; every clip marked voice as a voiceover set', same(brollPlan(mixNeed, secs, false, mixNeed.map(() => false)), brollPlan(mixNeed, secs, false)) && same(brollPlan(mixNeed, secs, false, mixNeed.map(() => true)), brollPlan(mixNeed, secs, true)))
    const voiceBody = brollPlan(mixNeed, secs, false, [false, false, true, false, false])
    check('a voice body in a talking set: no hook takes B-roll, the bodies still get it', voiceBody.apart === 'files' && at2(voiceBody, 'H1').files.length === 0 && at2(voiceBody, 'H2').files.length === 0 && at2(voiceBody, 'B1').files.length > 0)
    const oneFile = brollPlan(mixNeed, [30], false, [false, true, false, false, false])
    check('mixed with one long B-roll file: the voice hook gets its own stretch, the talking hook none', oneFile.apart === 'time' && at2(oneFile, 'H1').files.length === 0 && at2(oneFile, 'H2').ranges?.length === 1 && at2(oneFile, 'B1').ranges?.length === 1)

    const RT4 = read('app/api/review-edit/route.ts')
    check('the server takes each clip as voice or talking, the set’s choice when it does not say', /const vo = typeof c\.voice === 'boolean' \? c\.voice : studio\.voiceover/.test(RT4) && /\.\.\.\(vo \? \{ voiceover: true \} : \{\}\)/.test(RT4) && /if \(vo && !broll\)/.test(RT4))
    const MIX4 = read('components/labs/StudioMixer.tsx')
    check('the mixer marks each clip and sends the mark', /const voiceFlags = need\.map\(\(c\) => voiceOf\(clips\[c\.part\]\[c\.i\]\)\)/.test(MIX4) && /voice: voiceFlags\[k\]/.test(MIX4) && /const voiceOf = \(c: Clip\) => c\.voice \?\? voiceover/.test(MIX4))
    check('a sound file is voice in any set, and is cut as a voice', /if \(part !== 'broll' && isSound\(f\)\)/.test(MIX4) && /const asVoice = voiceover \|\| isSound\(f\)/.test(MIX4) && /action: asVoice \? 'split_voice' : 'split_video'/.test(MIX4))
    check('every hook, body and CTA column takes sound files and has a recorder', /accept=\{p\.id !== 'broll' \? VOICE_ACCEPT/.test(MIX4) && /\{p\.id !== 'broll' && <VoiceRecorder/.test(MIX4))
    check('each clip shows Face or Voice, a sound or a sideways video never switched to the face', />\{v \? 'Voice' : 'Face'\}</.test(MIX4) && /const fixed = c\.soundOnly \|\| \(v && c\.upright !== true\)/.test(MIX4))
    check('B-roll is needed once any clip is voice, and the page says why', /\(voiceCount === 0 \|\| clips\.broll\.length > 0\)/.test(MIX4) && /marked Voice and play over B-roll: add at least one B-roll clip to start/.test(MIX4))
    check('the mixed set says what it will do', /Voice clips play over your B-roll as the whole picture; talking clips keep your face/.test(MIX4))
    const SRV4 = read('lib/review-edit-server.ts')
    check('the videos join voice and talking clips: the face map reads the talking ones, smooth cuts off beside a voice', /const talking = mine\.filter\(\(p\) => p\.info\?\.voiceover !== true\)/.test(SRV4) && /!\(mine as PartRow\[\]\)\.some\(\(p\) => p\.info\?\.voiceover === true\)/.test(SRV4))
  }
  check('no dashes in what the creator reads', !/[\u2013\u2014]/.test(read('lib/studio-clips.ts').replace(/\/\/.*$/gm, '')) && !/[\u2013\u2014]/.test(read('lib/studio-render.ts').replace(/\/\/.*$/gm, '')))
}

if (failures.length) {
  console.error(`test-edit-studio: ${failures.length} failed`)
  for (const f of failures) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log('test-edit-studio: all checks passed')
