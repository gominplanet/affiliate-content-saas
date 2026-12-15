/**
 * ASK ABOUT ADS (Seb, 2026-12-15): in the TRYBE inbox, next to Suggest a
 * reply, a button that puts a short message in the reply box asking the brand
 * where to focus and whether the creator's videos can get ad spend, in the
 * version that is true for this brand.
 *
 * Run: npx tsx scripts/test-trybe-ad-nudge.ts
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { AD_NUDGES, adNudgeText, brandWords } from '../lib/trybe-ad-nudge'

let failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`  ✓ ${name}`)
  else { failed++; console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail).slice(0, 600)}` : ''}`) }
}
const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')

function main() {
  console.log('\nThe versions')
  const all = AD_NUDGES.map((n) => n.text('Kings Loot'))
  check('five versions, each named by what has to be true', AD_NUDGES.length === 5 && new Set(AD_NUDGES.map((n) => n.id)).size === 5 && AD_NUDGES.every((n) => n.label.length > 8 && n.label.length < 45))
  check('Seb\'s own words come first, tidied', /^Hi Kings Loot team! We would love to create more content for you, but we have noticed our ads have never run on some of our content, or have completely stopped\. .*we'd love to know where to put our focus, and to see if we can get some ad spend on our content\. Appreciate the help\. Speak soon!$/.test(all[0]), all[0])
  check('each greets the brand by name, and with none says "Hi there"', all.every((t) => t.startsWith('Hi Kings Loot team')) && AD_NUDGES.every((n) => n.text('').startsWith('Hi there')))
  check('each asks a question and asks for help with ads', all.every((t) => t.includes('?') || /we'd love to know/.test(t)) && all.every((t) => /\bads?\b|ad spend/.test(t)))
  check('never about pay or rates, never a number or a year', all.every((t) => !/\b(commission|rate|rates|raise|pay|paid|payout|earn|%|\$)\b|\$|%/i.test(t) && !/\d/.test(t)), all.find((t) => /\d|\$|%|commission|rate/i.test(t)))
  check('no dashes, short enough to read in a chat', all.every((t) => !/[–—]|\s-\s/.test(t) && t.length <= 420), all.map((t) => t.length))
  check('a group chat\'s name is not a brand name', brandWords('Kings Loot (group)') === 'Kings Loot' && brandWords('  NOBL  ') === 'NOBL' && adNudgeText('never', 'NOBL').startsWith('Hi NOBL team!'))

  console.log('\nIn the inbox')
  const I = read('components/labs/TrybeInbox.tsx')
  check('an Ask about ads button beside Suggest a reply, not in a group chat', /<Megaphone size=\{13\} \/> \{nudged \? 'Ask about ads: another version' : 'Ask about ads'\}/.test(I) && /\{!\/\\\(group\\\)\/i\.test\(openConvo\?\.name \|\| ''\) && <button onClick=\{\(\) => setNudgeOpen\(o => !o\)\}/.test(I))
  check('for every member: fixed words, no plan needed and no AI call', !/free && .*setNudgeOpen/.test(I) && !/fetch\([^)]*\)[^\n]*nudge/i.test(I))
  const pick = I.slice(I.indexOf('function pickNudge'), I.indexOf('function pickNudge') + 700)
  check('picking one fills the reply box and never sends it', /setReply\(text\)/.test(pick) && !/sendReply|requestTrybeApi/.test(pick) && /Nothing is sent until you press Send reply\./.test(I))
  check('what was in the box can be got back, and the words are never learned as the creator\'s voice', /setBeforeSuggest\(b => b \?\? reply\)/.test(pick) && /rememberMvpText\(text\)/.test(pick))
  check('the brand\'s name from the directory when the chat matches one', /brandWords\(matchBrand\(convo\?\.name \|\| '', \[\], directory\)\?\.name \|\| convo\?\.name \|\| ''\)/.test(pick))
  check('it says to pick the one that is true', /pick the one that is true for this brand/.test(I))

  if (failed) { console.log(`\n❌ trybe-ad-nudge: ${failed} failed`); process.exit(1) }
  console.log('\n✅ trybe-ad-nudge: five versions asking a brand about ads, the true one goes in the reply box, and the creator sends it')
}

main()
