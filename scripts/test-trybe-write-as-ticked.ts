/**
 * WRITTEN AS YOU TICK (Seb, 2026-12-15, from Alejandro: he ticked brands down
 * TRYBE's list on MVP, changed the filters, and forgot to press Write; the
 * ticks were gone). A box ticked by hand writes that brand's message into
 * Ready to send a moment later, and ticks survive a change of filters.
 *
 * Run: npx tsx scripts/test-trybe-write-as-ticked.ts
 */
import { readFileSync } from 'fs'
import { join } from 'path'

let failed = 0
function check(name: string, ok: boolean) {
  if (ok) console.log(`  ✓ ${name}`)
  else { failed++; console.log(`  ✗ ${name}`) }
}
const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')

function main() {
  const O = read('components/labs/TrybeOutreach.tsx')
  const writer = O.slice(O.indexOf('async function writeTicked()'), O.indexOf('/** Collect TRYBE\'s list now'))
  console.log('\nTicks are kept')
  check('changing the filters keeps every tick, letting go only of a brand the new list shows as written or sent',
    /setLivePick\(p => new Set\(Array\.from\(p\)\.filter\(x => !\(d\.brands \|\| \[\]\)\.some\(\(b: LiveBrand\) => b\.brand_id === x && TAKEN\.includes\(b\.status as Brand\['status'\]\)\)\)\)\)/.test(O)
    && !/Ticks stay only on brands still listed/.test(O))
  console.log('\nWritten as ticked')
  check('the table, the cards and For you all tick through pickLive', /onPick=\{\(id, yes\) => pickLive\(id, yes\)\}/.test(O) && /onChange=\{e => pickLive\(b\.brand_id, e\.target\.checked\)\}/.test(O) && /onRequest=\{\(id\) => pickLive\(id, true\)\}/.test(O) && /onUnrequest=\{\(id\) => pickLive\(id, false\)\}/.test(O))
  check('a tick waits a moment for more, then a few are written at a time, one batch after another', /setTimeout\(\(\) => void writeTicked\(\), 1200\)/.test(O) && /Array\.from\(autoQueue\.current\)\.slice\(0, 8\)/.test(writer) && /if \(autoQueue\.current\.size\) setAutoBump/.test(writer))
  check('an untick before the write takes it out of the queue', /else autoQueue\.current\.delete\(id\)/.test(O))
  check('never a second request: a brand you work with, that invited you or that you asked is left out', /noNewRequest\(standingOf\(\{ brand_id: id, name: '' \}, myStanding\)\)/.test(writer))
  check('no core message: the ticks are kept and it says why nothing was written', /Your ticks are kept, but nothing is written until your core message is saved/.test(writer))
  check('written the same way as Write messages, without holding up the page', /api\(\{ action: 'adopt', brandIds: ids \}\)/.test(writer) && /draftIds\(ready, true\)/.test(writer) && /if \(!quiet\) setFinding/.test(O))
  check('written means in Ready to send, never sent', !/action: 'send'|sendOne|sendAll|requestTrybeApi\('POST'/.test(writer) && /written and in Ready to send\. Nothing is sent until you send it\./.test(writer))
  check('the row then shows it is written, and the tick is let go', /setLive\(l => l \? \{ \.\.\.l, brands: l\.brands\.map\(b => done\.has\(b\.brand_id\) \? \{ \.\.\.b, status: 'drafted' \} : b\) \} : l\)/.test(writer))
  check('a write that fails keeps the brands ticked and says so', /The brands stay ticked; press Write messages to try again\./.test(writer))
  check('on by default, a switch to turn it off, remembered in this browser', /const \[autoWrite, setAutoWrite\] = useState\(true\)/.test(O) && /Write each message as I tick its box/.test(O) && /localStorage\.getItem\('mvp\.trybe\.autoWrite'\) === 'off'/.test(O))
  check('the bulk buttons only tick (Tick the top N, Fit 80+), for Write messages', /<button onClick=\{\(\) => setLivePick\(new Set\(\(live\?\.brands \|\| \[\]\)\.filter/.test(O) && /onClick=\{\(\) => setLivePick\(new Set\(strong\.map/.test(O))
  check('Write messages waits while ticks are being written, so nothing is written twice', /disabled=\{busy \|\| autoBusy \|\| !livePick\.size\}/.test(O))
  check('For you says the pick is being written', /writesAsPicked=\{autoWrite\}/.test(O) && /its message is being written into Ready to send/.test(read('components/labs/TrybeForYou.tsx')))
  check('no dashes in what it says', !/[–—]/.test(writer) && !/[–—]/.test(O.slice(O.indexOf('Write each message as I tick'), O.indexOf('Write each message as I tick') + 200)))

  if (failed) { console.log(`\n❌ trybe-write-as-ticked: ${failed} failed`); process.exit(1) }
  console.log('\n✅ trybe-write-as-ticked: a ticked brand is written into Ready to send, and ticks survive a change of filters')
}

main()
