// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Sound effects for the Video Builder (lib/sfx, ingest-service/sfx).
//
// Seb, 2026-12-10: "make the sound effects library". The library is made once
// (scripts/make-sfx-library.mjs) and ships inside the video server; MVP places
// each sound from what is already timed in a video (where its clips meet, its
// titles, its call to action, its zooms) and the video server mixes them under
// the voice. Labs, admin first, and only inside a look.

import { readFileSync, existsSync } from 'node:fs'
import { sfxPlan, sfxTake, sfxWords, SFX_LIBRARY, SFX_NAMES, SFX_LEVELS, SFX_WORDS, SFX_GAP, SFX_MAX, SFX_UNDER_VOICE, TITLE_SOUND } from '../lib/sfx'
import { cleanKit, DEFAULT_KIT } from '../lib/look-kit'
import { canUsePreview } from '../lib/labs-preview'
import { builderFeatureOpen } from '../lib/trybe-plan'
import { VIDEO_EDITING_OFF } from '../lib/video-editing'

const failures: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) failures.push(name) }

// THE LIBRARY: lib/sfx says what the video server has, take for take.
{
  const lib = JSON.parse(readFileSync('ingest-service/sfx/library.json', 'utf8')) as { level: number; sounds: Record<string, number>; takes: Record<string, { seconds: number; loudest: number; gain: number }> }
  check('the library has every sound lib/sfx names, and no other', JSON.stringify(Object.keys(lib.sounds).sort()) === JSON.stringify([...SFX_NAMES].sort()))
  for (const n of SFX_NAMES) {
    check(`${n}: lib/sfx counts the takes the library has`, lib.sounds[n] === SFX_LIBRARY[n].takes)
    for (let t = 1; t <= SFX_LIBRARY[n].takes; t++) {
      check(`${n}-${t}.mp3 is in the video server`, existsSync(`ingest-service/sfx/${n}-${t}.mp3`))
      check(`${n}-${t} has its loudness in the library`, Number.isFinite(lib.takes[`${n}-${t}`]?.loudest))
    }
    check(`${n}: no take past the count`, !existsSync(`ingest-service/sfx/${n}-${SFX_LIBRARY[n].takes + 1}.mp3`))
  }
  check('every title style has a sound from the library', Object.values(TITLE_SOUND).every((s) => SFX_NAMES.includes(s)))
  check('the levels are none, subtle and normal', JSON.stringify(SFX_LEVELS) === '["none","subtle","normal"]')
  check('every level says what it does', SFX_LEVELS.every((l) => SFX_WORDS[l].name && SFX_WORDS[l].says))
  check('subtle sits further under the voice than normal', SFX_UNDER_VOICE.subtle > SFX_UNDER_VOICE.normal)
}

// WHERE THEY GO.
{
  const plan = {
    titles: [{ style: 'slam', from: 0.2 }, { style: 'pricetag', from: 6 }, { style: 'highlight', from: 9 }],
    cta: { from: 13 },
    cues: [{ from: 11 }],
  }
  const moves = { punches: [{ at: 4 }], mono: { until: 3 } }
  const none = sfxPlan({ level: 'none', seconds: 15, cuts: [5, 10], plan, moves, seed: 'a' })
  check('none places nothing', none.length === 0)

  const subtle = sfxPlan({ level: 'subtle', seconds: 15, cuts: [5, 10], plan, moves, seed: 'a' })
  const at = (xs: typeof subtle, name: string) => xs.filter((x) => x.name === name).map((x) => x.at)
  check('subtle: a soft whoosh just before each cut', JSON.stringify(at(subtle, 'whoosh-soft')) === JSON.stringify([4.82, 9.82]))
  check('subtle: the hook title gets its sound (slam: a thump)', JSON.stringify(at(subtle, 'thump')) === JSON.stringify([0.2]))
  check('subtle: the call to action gets a ding', JSON.stringify(at(subtle, 'ding')) === JSON.stringify([13]))
  check('subtle: nothing on later titles, zooms or the colour coming back', subtle.length === 4)

  const normal = sfxPlan({ level: 'normal', seconds: 15, cuts: [5, 10], plan, moves, seed: 'a' })
  check('normal: a fast whoosh on each cut', at(normal, 'whoosh-fast').includes(4.82) && at(normal, 'whoosh-fast').includes(9.82))
  check('normal: the price tag rings the till', JSON.stringify(at(normal, 'kaching')) === JSON.stringify([6]))
  check('normal: the highlight title gets a swipe', JSON.stringify(at(normal, 'swipe')) === JSON.stringify([9]))
  check('normal: the end cue and the call to action both ding', JSON.stringify(at(normal, 'ding')) === JSON.stringify([11, 13]))
  check('normal: the zoom gets a quieter whoosh', normal.some((x) => x.name === 'whoosh-fast' && x.at === 3.88 && x.gain === SFX_LIBRARY['whoosh-fast'].trim - 3))
  check('normal: a riser lands on the colour coming back', JSON.stringify(at(normal, 'riser')) === JSON.stringify([1.8]))
  check('normal: in time order', normal.every((x, i) => i === 0 || normal[i - 1].at <= x.at))
  check('never two sounds closer than the gap', normal.every((x, i) => i === 0 || x.at - normal[i - 1].at >= SFX_GAP - 1e-9))
  check('every take is one the library has', normal.every((x) => x.take >= 1 && x.take <= SFX_LIBRARY[x.name].takes))
  check('each gain is the sound trim (plus the zoom drop)', normal.every((x) => x.gain === SFX_LIBRARY[x.name].trim || (x.name === 'whoosh-fast' && x.gain === SFX_LIBRARY[x.name].trim - 3)))

  // Crowded: the more important kept.
  const crowd = sfxPlan({ level: 'normal', seconds: 6, cuts: [3], plan: { titles: [{ style: 'tape', from: 2.9 }], cta: { from: 5 } }, moves: null, seed: 'a' })
  check('a title on top of a cut: the cut wins', crowd.some((x) => x.name === 'whoosh-fast') && !crowd.some((x) => x.name === 'pop'))
  const cap = sfxPlan({ level: 'normal', seconds: 300, cuts: Array.from({ length: 60 }, (_, i) => 4 + i * 4.5), plan: null, moves: null, seed: 'a' })
  check('never more than the cap in a long video', cap.length === SFX_MAX)
  const short = sfxPlan({ level: 'normal', seconds: 3, cuts: [1, 2], plan: null, moves: null, seed: 'a' })
  check('a short video gets at most one for every 1.6 seconds', short.length === 1)
  check('nothing in a video under a second', sfxPlan({ level: 'normal', seconds: 0.8, cuts: [], plan: { cta: { from: 0.1 } }, moves: null, seed: 'a' }).length === 0)
  check('nothing past the end', sfxPlan({ level: 'normal', seconds: 10, cuts: [9.9], plan: { cta: { from: 12 } }, moves: null, seed: 'a' }).length === 0)
  check('a title of an unknown style pops', sfxPlan({ level: 'subtle', seconds: 8, cuts: [], plan: { titles: [{ style: 'mystery', from: 0.5 }] }, moves: null, seed: 'a' })[0]?.name === 'pop')

  // Takes: the same video sounds the same when remade; a set varies.
  check('the same video and sound pick the same take', sfxTake('combo-1', 'ding', 0) === sfxTake('combo-1', 'ding', 0))
  const picks = new Set(Array.from({ length: 40 }, (_, i) => sfxTake(`combo-${i}`, 'ding', 0)))
  check('across a set, more than one take is heard', picks.size > 1)
  check('a two-take sound only picks take 1 or 2', Array.from({ length: 40 }, (_, i) => sfxTake(`c${i}`, 'click', 0)).every((t) => t === 1 || t === 2))
}

// WHAT THE VIDEO SAYS: what happened, never what was planned.
{
  check('not asked: nothing said', sfxWords(0, null) === '')
  check('asked but nowhere to put one: said', /no cut, title or call to action/.test(sfxWords(0, null, true)))
  check('the server did not answer: said', /not mixed in/.test(sfxWords(3, undefined)))
  check('the server left them out: its reason said', /left out: voice too quiet\./.test(sfxWords(3, { left: 'voice too quiet' })))
  check('none mixed: said', /No sound effects were mixed in/.test(sfxWords(3, { mixed: 0, missing: 3 })))
  check('mixed: the count', sfxWords(3, { mixed: 3, missing: 0 }) === ' 3 sound effects mixed in.')
  check('one mixed: singular', sfxWords(1, { mixed: 1, missing: 0 }) === ' 1 sound effect mixed in.')
  check('some missing: said', /2 sound effects mixed in \(1 could not be found/.test(sfxWords(3, { mixed: 2, missing: 1 })))
  for (const s of [...SFX_LEVELS.map((l) => SFX_WORDS[l].says), sfxWords(0, null, true), sfxWords(3, undefined), sfxWords(3, { mixed: 0 }), sfxWords(3, { mixed: 2, missing: 1 })]) {
    check(`no dashes: ${s}`, !/[–—]| - /.test(s))
  }
}

// THE LOOK KEEPS THE CHOICE; LABS GATES IT.
{
  check('a look keeps subtle', cleanKit({ ...DEFAULT_KIT, sfx: 'subtle' }).sfx === 'subtle')
  check('a look keeps normal', cleanKit({ ...DEFAULT_KIT, sfx: 'normal' }).sfx === 'normal')
  check('a look drops anything else', cleanKit({ ...DEFAULT_KIT, sfx: 'loud' }).sfx === undefined)
  check('admin sees sound effects while video editing is on, no one while it is off', canUsePreview('sound_effects', 'admin') !== VIDEO_EDITING_OFF)
  // OPEN (Seb, 2026-12-15: "yes open to pro and free user"): Pro and TRYBE MVP Plus, everyone the Video Builder is open to; TRYBE MVP Free has no Video Builder.
  // The team only while video editing is switched off (lib/video-editing).
  check('Pro and TRYBE MVP Plus have them', builderFeatureOpen('sound_effects', 'pro', null) !== VIDEO_EDITING_OFF && builderFeatureOpen('sound_effects', 'trial', 'year') !== VIDEO_EDITING_OFF && builderFeatureOpen('sound_effects', 'admin', null) !== VIDEO_EDITING_OFF)
  check('TRYBE MVP Free does not (no Video Builder)', !builderFeatureOpen('sound_effects', 'free', null) && !builderFeatureOpen('sound_effects', 'trial', null))
}

// WIRED THROUGH.
{
  const server = readFileSync('lib/review-edit-server.ts', 'utf8')
  check('server: gated by the look and who it is open to', /const sfxOpen = kitAllowed && await builderOpenFor\(db, first\.user_id, 'sound_effects'\)/.test(server))
  check('server: only a look that asks for them', /const sfxLevel: SfxLevel = sfxOpen && choice\?\.sfx && extrasOn\(choice\) \? choice\.sfx : 'none'/.test(server))
  check('server: sends the cues and how far under the voice', /sfx: \{ under: SFX_UNDER_VOICE\[sfxLevel\], cues: sfx \}/.test(server))
  check('server: keeps what the video server said', /said: body\.sfx \?\? null/.test(server))
  check('server: the note says it', /sfxWords\(info\.placed\?\.sfx\?\.cues\?\.length \?\? 0, body\.sfx, !!info\.placed\?\.sfx\)/.test(server))
  const route = readFileSync('app/api/review-edit/route.ts', 'utf8')
  check('route: says when the picker shows', /soundEffects: lookKitOpen\(g\.tier, g\.trybePlan\) && builderFeatureOpen\('sound_effects', g\.tier, g\.trybePlan\)/.test(route))
  const page = readFileSync('components/labs/TrybeStudioVideos.tsx', 'utf8')
  check('page: reads the flag', /setCanSfx\(d\.soundEffects === true\)/.test(page))
  check('page: hands it to the look', /sfx=\{canSfx\}/.test(page))
  const look = readFileSync('components/labs/StudioLook.tsx', 'utf8')
  check('look: a Sound row, only with the flag and a look', /extrasOn\(kit\) && sfx && \(/.test(look) && /<Row name="Sound">/.test(look))
  check('look: none clears it', /set\(\{ sfx: v === 'none' \? undefined : v \}\)/.test(look))
}

if (failures.length) {
  console.error(`test-sfx: ${failures.length} failed`)
  for (const f of failures) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log('test-sfx: all checks passed')
