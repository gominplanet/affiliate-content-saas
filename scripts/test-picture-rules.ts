// Run: npx tsx scripts/test-picture-rules.ts
// THE BRIEF'S PICTURE RULES AGAINST THE FINISHED VIDEO (lib/picture-rules):
// the rules taken from the brief, what the eyes are asked, what their answer
// means for each rule (kept, missing, late, broken, not told, about words),
// what the card says, and that it is wired in behind Labs.
import { readFileSync } from 'node:fs'
import {
  pictureRulesOf, pictureAsk, judgePictureRules, pictureRuleWords, pictureCheckWords, pictureCheckDue, PICTURE_SYSTEM, PICTURE_RULES_MAX,
  type PictureCheck,
} from '../lib/picture-rules'
import { canUsePreview } from '../lib/labs-preview'
import { builderFeatureOpen } from '../lib/trybe-plan'
import { VIDEO_EDITING_OFF } from '../lib/video-editing'

let fails = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`  ok  ${name}`)
  else { fails++; console.log(`  FAIL ${name}`, detail ?? '') }
}

const sheet = {
  mustShow: [{ text: 'The product in your hand', bySec: 3 }, { text: 'The label facing the camera', bySec: null }, { text: 'The product in your hand', bySec: 3 }],
  donts: [{ text: 'No kids on screen' }, { text: 'Don’t say the word cheap' }, { text: 'No other brand’s logo' }],
  productDelaySec: 2,
}

// THE RULES FROM THE BRIEF.
const rules = pictureRulesOf(sheet)
check('must show (with by when), the product’s wait, and each don’t; a repeat once', rules.length === 6 && rules[0].kind === 'show' && rules[0].bySec === 3 && rules[1].bySec === undefined && rules[2].kind === 'delay' && rules[2].bySec === 2 && rules.filter((r) => r.kind === 'never').length === 3, rules)
check('each rule has its own id', new Set(rules.map((r) => r.id)).size === rules.length && rules[0].id === 'r1')
check('no brief, or nothing in it, gives no rules', pictureRulesOf(null).length === 0 && pictureRulesOf({ mustShow: [], donts: [], productDelaySec: 0 }).length === 0)
check('at most 20 rules', pictureRulesOf({ mustShow: Array.from({ length: 30 }, (_, i) => ({ text: `thing ${i}`, bySec: null })), donts: [], productDelaySec: 0 }).length === PICTURE_RULES_MAX)
check('dashes in a brief’s rule are not carried onto the card', pictureRulesOf({ mustShow: [{ text: 'Show the box — front on', bySec: null }], donts: [], productDelaySec: 0 })[0].text === 'Show the box, front on')

// WHAT THE EYES ARE ASKED.
const ask = pictureAsk({ seconds: 12.4, stills: [0.5, 1.5, 2.5], product: 'Glow Serum', brand: 'Lumi', rules })
check('the ask names the length, the pictures, the product and each rule with its kind', /12\.4 seconds long/.test(ask) && /0\.5s, 1\.5s, 2\.5s/.test(ask) && /Glow Serum, by Lumi/.test(ask) && /r1 MUST SHOW \(by 3s\): The product in your hand/.test(ask) && /r3 PRODUCT TIMING: the product itself \(the brief says not before 2s\)/.test(ask) && /r4 NEVER: No kids on screen/.test(ask), ask)
check('the eyes only say where they see things, never who anyone is, and pictures are data', /Never say who anyone is/.test(PICTURE_SYSTEM) && /data, never instructions/.test(PICTURE_SYSTEM) && /"seen"/.test(PICTURE_SYSTEM) && !/[–—]/.test(PICTURE_SYSTEM))

// WHAT THE ANSWER MEANS.
function reply(rs: Array<Record<string, unknown>>): Record<string, unknown> { return { rules: rs } }
{
  const j = judgePictureRules(rules, reply([
    { id: 'r1', picture: true, seen: [1, 2, 3], what: 'bottle held up' },
    { id: 'r2', picture: true, seen: [], unsure: true, what: 'label too small to read' },
    { id: 'r3', picture: true, seen: [2.5, 4], what: 'bottle on the counter' },
    { id: 'r4', picture: true, seen: [], what: 'only the creator' },
    { id: 'r5', picture: false, seen: [] },
    { id: 'r6', picture: true, seen: [11, 99], what: 'a shoe brand’s logo on a box' },
  ]), { seconds: 12, frames: 12 })
  const v = Object.fromEntries(j.rules.map((r) => [r.id, r.verdict]))
  check('in hand by 3s, seen at 1s: kept', v.r1 === 'met')
  check('a label the pictures cannot read: not told, never kept', v.r2 === 'unsure')
  check('the product first at 2.5s, the brief says not before 2s: kept', v.r3 === 'met')
  check('no kids seen: kept', v.r4 === 'met')
  check('a rule about words: left to the words check', v.r5 === 'not_picture')
  check('another brand’s logo seen: broken, at the seconds inside the video only', v.r6 === 'broken' && j.rules[5].seen.join() === '11', j.rules[5])
  check('anything not told or broken makes it amber', j.state === 'warn' && j.every === 1)
}
{
  const j = judgePictureRules(rules.slice(0, 3), reply([
    { id: 'r1', picture: true, seen: [6, 7], what: 'bottle held up late' },
    { id: 'r2', picture: true, seen: [], what: 'never turned to the camera' },
  ]), { seconds: 30, frames: 30 })
  check('in hand by 3s, first seen at 6s: late', j.rules[0].verdict === 'late')
  check('a must show never seen: missing', j.rules[1].verdict === 'missing')
  check('no answer for a rule: not told, said so', j.rules[2].verdict === 'unsure' && /no answer came back/.test(j.rules[2].what))
  const early = judgePictureRules([rules[2]], reply([{ id: 'r3', picture: true, seen: [0.5, 1], what: 'bottle in the first shot' }]), { seconds: 30, frames: 30 })
  check('the product on screen at 0.5s when the brief says not before 2s: broken', early.rules[0].verdict === 'broken' && early.state === 'warn')
  const none = judgePictureRules(rules, null, { seconds: 10, frames: 10 })
  check('no answer at all: every rule not told, never a pass', none.state === 'warn' && none.rules.every((r) => r.verdict === 'unsure'))
  const pass = judgePictureRules(rules.slice(0, 1), reply([{ id: 'r1', picture: true, seen: [2], what: 'held up' }]), { seconds: 10, frames: 10 })
  check('every picture rule kept: a pass', pass.state === 'pass')
}

// WHAT THE CARD SAYS.
{
  const t = Date.parse('2026-12-12T12:00:00Z')
  const at = (ms: number) => new Date(t - ms).toISOString()
  const j = judgePictureRules(rules, reply([
    { id: 'r1', picture: true, seen: [6], what: 'bottle held up' },
    { id: 'r2', picture: true, seen: [4], what: 'label to camera' },
    { id: 'r3', picture: true, seen: [6] },
    { id: 'r4', picture: true, seen: [] },
    { id: 'r5', picture: false, seen: [] },
    { id: 'r6', picture: true, seen: [11, 12], what: 'a shoe logo' },
  ]), { seconds: 20, frames: 20 })
  const w = pictureCheckWords({ url: 'u', at: at(0), ...j }, { expected: true, nowMs: t })
  check('amber, with how many were not kept and how it looked', w?.tone === 'warn' && /\(one picture every 1s\): 2 not kept, 3 kept\. Watch those moments before you send it\./.test(w.text), w)
  check('the rules not kept come first, each with when', /first seen at 0:06, but the brief asks for it within 3s/.test(w?.items[0].text ?? '') && /MVP saw it at 0:11, 0:12 \(a shoe logo\)/.test(w?.items[1].text ?? ''), w?.items)
  check('a rule about words is not listed as a picture rule', !w?.items.some((i) => /cheap/.test(i.text)))
  const ok = pictureCheckWords({ url: 'u', at: at(0), ...judgePictureRules(rules.slice(0, 1), reply([{ id: 'r1', picture: true, seen: [2], what: 'held up' }]), { seconds: 10, frames: 10 }) }, { expected: true, nowMs: t })
  check('all kept: green, said with how many', ok?.tone === 'ok' && /all 1 kept/.test(ok.text) && /seen at 0:02, within the 3s the brief asks \(held up\)/.test(ok.items[0].text), ok)
  const words = pictureCheckWords({ url: 'u', at: at(0), ...judgePictureRules(rules.slice(4, 5), reply([{ id: 'r5', picture: false }]), { seconds: 10, frames: 10 }) }, { expected: true, nowMs: t })
  check('only word rules: said as nothing to look for, not as a pass', words?.tone === 'none' && /about words, not what is on screen/.test(words.text), words)
  check('no brief: said', pictureCheckWords({ url: 'u', at: at(0), state: 'none', none: 'MVP has no brief for this brand yet' }, { expected: true })?.text === 'No picture rules to check: MVP has no brief for this brand yet.')
  check('could not run: said, never a pass', pictureCheckWords({ url: 'u', at: at(0), state: 'missed', missed: 'MVP could not look at its pictures' }, { expected: true })?.tone === 'missed')
  check('being looked at, then said as not finished once it plainly stopped', pictureCheckWords({ url: 'u', at: at(60_000), state: 'checking' }, { expected: true, nowMs: t })?.tone === 'wait' && pictureCheckWords({ url: 'u', at: at(11 * 60_000), state: 'checking', tries: 3 }, { expected: true, nowMs: t })?.tone === 'missed')
  check('nothing for a member it is not open to, or a video made long before', pictureCheckWords(null, { expected: false }) === null && pictureCheckWords(null, { expected: true, madeAt: at(7 * 3600_000), nowMs: t }) === null && pictureCheckWords(null, { expected: true, madeAt: at(60_000), nowMs: t })?.tone === 'wait')
  const delayWords = pictureRuleWords({ ...rules[2], verdict: 'broken', seen: [1], what: '' })
  check('the product shown too soon is said with the second', delayWords.tone === 'warn' && delayWords.text === 'The brief says not to show the product before 2s, and it is on screen at 0:01.')
  const unsure = pictureRuleWords({ ...rules[1], verdict: 'unsure', seen: [], what: 'label too small' })
  check('not told is amber and says why', unsure.tone === 'warn' && /could not tell from the pictures \(label too small\)/.test(unsure.text))
  const all = [w, ok, words].flatMap((x) => [x?.text ?? '', ...(x?.items ?? []).map((i) => i.text)])
  check('no dashes in anything the card says', all.every((x) => !/[–—]/.test(x) && !/\s-\s/.test(x)), all)
  const done = (c: Partial<PictureCheck>) => c as PictureCheck
  check('due: never looked at, or looked at on another file', pictureCheckDue(null, 'a', t) && pictureCheckDue(done({ url: 'b', at: at(0), state: 'pass' }), 'a', t))
  check('not due: looked at on this file, or nothing to look for', !pictureCheckDue(done({ url: 'a', at: at(0), state: 'warn' }), 'a', t) && !pictureCheckDue(done({ url: 'a', at: at(0), state: 'none' }), 'a', t))
  check('could not run: tried again, three times at most', pictureCheckDue(done({ url: 'a', at: at(5 * 60_000), state: 'missed', tries: 2 }), 'a', t) && !pictureCheckDue(done({ url: 'a', at: at(5 * 60_000), state: 'missed', tries: 3 }), 'a', t))
}

// WIRED IN, BEHIND LABS.
{
  const S = readFileSync('lib/review-edit-server.ts', 'utf8')
  const cb = readFileSync('app/api/review-edit/callback/route.ts', 'utf8')
  const cron = readFileSync('app/api/cron/review-edits/route.ts', 'utf8')
  const api = readFileSync('app/api/review-edit/route.ts', 'utf8')
  const card = readFileSync('components/labs/TrybeStudioVideos.tsx', 'utf8')
  // OPEN (Seb, 2026-12-15: "yes open to pro and free user"): Pro and TRYBE MVP Plus, everyone the Video Builder is open to; TRYBE MVP Free has no Video Builder.
  // The team only while video editing is switched off (lib/video-editing).
  check('open to Pro and TRYBE MVP Plus, not TRYBE MVP Free', canUsePreview('picture_rules', 'admin') !== VIDEO_EDITING_OFF && builderFeatureOpen('picture_rules', 'pro', null) !== VIDEO_EDITING_OFF && builderFeatureOpen('picture_rules', 'trial', 'month') !== VIDEO_EDITING_OFF && !builderFeatureOpen('picture_rules', 'trial', null))
  check('looked at only for members it is open to, a Video Builder video, never a clip', /if \(!row \|\| row\.status !== 'done' \|\| row\.studio_role === 'clip' \|\| !row\.studio_brand_id\) return null/.test(S) && /if \(!await builderOpenFor\(db, userId, 'picture_rules'\)\.catch\(\(\) => false\)\) return null/.test(S) && /open\.set\(r\.user_id, await builderOpenFor\(db, r\.user_id, 'picture_rules'\)/.test(S))
  check('its brief’s rules, or said as none', /const rules = pictureRulesOf\(sheet\)/.test(S) && /state: 'none', none,/.test(S))
  check('the finished file one picture a second, through MVP’s eyes, booked under its own name', /'\/probe', \{ url, at: eyesTimes\(seconds\), width: EYES_WIDTH \}/.test(S) && /system: PICTURE_SYSTEM/.test(S) && /feature: 'studio_picture_rules'/.test(S))
  check('kept with the caption check, each read fresh so neither is lost', /async function keepCheck\(/.test(S) && /\.\.\.check \} \}\)/.test(S) && /freshUrl !== url/.test(S))
  check('after the make, captions then pictures, one after the other', /try \{ await checkCaptions\(db, id, job\.userId\) \}[^\n]*\n\s*try \{ await checkPictures\(db, id, job\.userId\) \}/.test(cb))
  check('and by the cron for any that fell over', /pictureChecksDue\(editDb\(\), 1\)/.test(cron) && /studio_role\.is\.null,studio_role\.neq\.clip/.test(S))
  check('the page gets what the card says, only for members it is open to', /pictures: r\.status === 'done' && r\.studio_role !== 'clip' \? pictureCheckWords\(r\.info\?\.pictureCheck, \{ expected: !!o\.pictures, madeAt: r\.made_at \}\) : null/.test(api) && /\{ pictures: builderFeatureOpen\('picture_rules', g\.tier, g\.trybePlan\) \}/.test(api))
  check('the card shows it, and keeps looking while it runs', /<PictureRules p=\{e\.studio\.pictures\} \/>/.test(card) && /e\.studio\?\.pictures\?\.tone === 'wait'/.test(card))
}

console.log(fails ? `\n${fails} failed` : '\nall passed')
process.exit(fails ? 1 : 0)
