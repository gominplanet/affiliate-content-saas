// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHERE ONE CLIP MEETS THE NEXT (Seb, 2026-12-11: "i don't mind jump cuts..
// jump cuts are totally aceptable in the ugc world", then "can we make this
// randomized? or user option select?"). The set chooses: plain jump cuts,
// blended, or mixed, where each video picks one at random by its own id. A
// look from before the choice keeps what it did. Each video says what its
// joins got.

import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { cleanSettings, joinsOf, joinsBlend, joinsWords, JOIN_CUTS, DEFAULT_SETTINGS } from '../lib/review-edit'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (f: string) => readFileSync(f, 'utf8')

// ── THE CHOICE ───────────────────────────────────────────────────────────────
check('three choices: mixed, jump cuts, blended', JOIN_CUTS.join() === 'mix,jump,blend')
check('a look from before the choice: mixed with Smooth cuts on', joinsOf({ smoothCuts: true }) === 'mix' && joinsOf(DEFAULT_SETTINGS) === 'mix')
check('a look from before the choice: plain jump cuts with Smooth cuts off, as before', joinsOf({ smoothCuts: false }) === 'jump')
check('a choice made is kept, whatever Smooth cuts says', joinsOf({ smoothCuts: false, joins: 'blend' }) === 'blend' && joinsOf({ smoothCuts: true, joins: 'jump' }) === 'jump')
check('saved with the look, cleaned', cleanSettings({ joins: 'jump' }).joins === 'jump' && cleanSettings({ joins: 'wipe' }).joins === undefined && cleanSettings({}, { ...DEFAULT_SETTINGS, joins: 'blend' }).joins === 'blend' && cleanSettings({ joins: 'mix' }, { ...DEFAULT_SETTINGS, joins: 'blend' }).joins === 'mix')

// ── EACH VIDEO ───────────────────────────────────────────────────────────────
const ids = Array.from({ length: 600 }, () => randomUUID())
check('jump cuts: never blended; blended: always', ids.every((id) => !joinsBlend('jump', id) && joinsBlend('blend', id)))
const picks = ids.map((id) => joinsBlend('mix', id))
const share = picks.filter(Boolean).length / ids.length
check('mixed: about half and half', share > 0.4 && share < 0.6, share)
check('mixed: a video made again keeps its pick', ids.every((id, i) => joinsBlend('mix', id) === picks[i]))
const set = ['0d2c7a52-1f0e-4f6b-9d3a-2b9a3c1e4f10', '0d2c7a52-1f0e-4f6b-9d3a-2b9a3c1e4f11', '0d2c7a52-1f0e-4f6b-9d3a-2b9a3c1e4f12', '0d2c7a52-1f0e-4f6b-9d3a-2b9a3c1e4f13', '0d2c7a52-1f0e-4f6b-9d3a-2b9a3c1e4f14', '0d2c7a52-1f0e-4f6b-9d3a-2b9a3c1e4f15']
check('mixed: ids one character apart still pick differently', new Set(set.map((id) => joinsBlend('mix', id))).size === 2, set.map((id) => joinsBlend('mix', id)))

// ── SAID ON THE VIDEO ────────────────────────────────────────────────────────
check('plain jump cuts, said, and that it was picked at random', joinsWords({ choice: 'mix', blend: false, count: 2 }, undefined) === ' Where its clips meet: plain jump cuts, picked at random for this video.')
check('blended, how many, as the video server said', joinsWords({ choice: 'blend', blend: true, count: 2 }, 2) === ' Where its clips meet: 2 cuts blended.' && joinsWords({ choice: 'mix', blend: true, count: 1 }, 1) === ' Where its clips meet: 1 cut blended, picked at random for this video.')
check('a blend the video server did not report is said, never passed off as done', /did not say it blended them/.test(joinsWords({ choice: 'blend', blend: true, count: 2 }, undefined)) && /blended none/.test(joinsWords({ choice: 'blend', blend: true, count: 2 }, 0)))
check('one clip: nothing to say', joinsWords({ choice: 'mix', blend: true, count: 0 }, 0) === '')

// ── WIRED ────────────────────────────────────────────────────────────────────
const SRV = read('lib/review-edit-server.ts')
check('each video asks the video server to blend only when its pick says so', /const smooth = talkingJoins && joinsBlend\(joinChoice, c\.id\)/.test(SRV) && /\.\.\.\(smooth \? \{ smooth: true \} : \{\}\)/.test(SRV))
check('the pick is kept with the video and said in its note', /joins: \{ choice: joinChoice, blend: smooth, count: mine\.length - 1 \}/.test(SRV) && /info\.placed\?\.joins \? joinsWords\(info\.placed\.joins, body\.smoothed\) : smoothWords\(body\.smoothed\)/.test(SRV))
const UI = read('components/labs/TrybeStudioVideos.tsx')
check('the set chooses on its look, next to Smooth cuts', /label="Smooth cuts" says="A cut inside a take blends instead of jumping\."/.test(UI) && /aria-label="Where clips meet" value=\{joinsOf\(look\)\} onChange=\{\(e\) => set\(\{ joins: e\.target\.value as JoinCuts \}\)\}/.test(UI) && /JOIN_CUTS\.map\(\(j\) => <option key=\{j\} value=\{j\}>\{JOIN_WORDS\[j\]\}<\/option>\)/.test(UI))

if (failures.length) {
  console.error(`test-join-cuts: ${failures.length} failed`)
  for (const f of failures) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log('test-join-cuts: where clips meet, the set chooses jump cuts, blended or mixed (each video picks at random, and keeps its pick), and each video says what it got')
