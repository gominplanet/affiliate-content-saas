// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TITLES KEPT CLEAN (Seb, 2026-12-11, on a copper bracelet video that
// warned "PLATED BRASS repeats what is said at that moment" and "6 moments in
// 27 seconds is busy": "make the title avoid warnings"). What the checks only
// warned about is left out of the titles shown, and said: a title that says
// what the voice says, then the boldest and most crowded titles while the
// video is busy. The hook, the structural device, calls to action and the
// member's own changes stay. The card counts and previews what is made.

import { readFileSync } from 'node:fs'
import { cleanTitles, titleWarnings, checkIntent, repeatsVoice, CLEAN_NOTE, type IntentPlan, type IntentMoment, type IntentWord } from '../lib/intent-director'
import { shapeKept, type IntentKept } from '../lib/intent-run'
import { reviewRows, previewRead } from '../lib/intent-review'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (f: string) => readFileSync(f, 'utf8')

/** Words said one after another, `gap` seconds apart, from `from`. */
function say(text: string, from = 0.2, gap = 0.5): IntentWord[] {
  return text.split(' ').map((t, i) => ({ text: t, start: Math.round((from + i * gap) * 100) / 100, end: Math.round((from + i * gap + gap * 0.8) * 100) / 100 }))
}
const at = (words: IntentWord[], w: string, from = 0) => words.findIndex((x, i) => i >= from && x.text.toLowerCase().replace(/[^a-z']/g, '') === w)
function moment(word_i: number, text: string, device: IntentMoment['device'] = 'title', more: Partial<IntentMoment> = {}): IntentMoment {
  return { beat: 'b1', device, text, word_i, dur: 1.5, ...more }
}
function planOf(moments: IntentMoment[], structure: IntentPlan['structure']['device'] = 'none'): IntentPlan {
  return { beats: [], structure: { device: structure, beat: null }, moments, inserts: [], skipped: [] }
}

// ── A TITLE THAT SAYS WHAT THE VOICE SAYS ────────────────────────────────────
const V = say('Still stained? Most people do not know your bracelet is plated brass and it wears off fast. This one is different. Vera’s Bloom copper bracelet, handcrafted copper. Look at the colour on it, then grab yours below.', 0.2, 0.62)
const hook = moment(0, 'STILL STAINED?')
const plated = moment(at(V, 'plated'), 'PLATED BRASS')
const wears = moment(at(V, 'wears'), 'WEARS OFF')
const most = moment(at(V, 'most'), 'MOST DON’T KNOW')
const name = moment(at(V, 'vera’s'), 'VERA’S BLOOM', 'lower')
const look = moment(at(V, 'look'), 'LOOK', 'arrow')
const P = planOf([hook, most, plated, wears, name, look])
check('the fixture: the two titles repeat the voice, the others do not', repeatsVoice(plated, V) && repeatsVoice(wears, V) && !repeatsVoice(most, V) && !repeatsVoice(hook, V) && !repeatsVoice(name, V) && !repeatsVoice(look, V))
check('the check still warns on the plan as the director wrote it', titleWarnings(P, V).filter((w) => /repeats what is said/.test(w)).length === 2 && checkIntent(P, { words: V }).filter((x) => /repeats what is said/.test(x.text)).length === 2)
const c1 = cleanTitles(P, V)
check('both titles that repeat the voice are left out', !c1.plan.moments.includes(plated) && !c1.plan.moments.includes(wears) && c1.out.length === 2 && c1.out.every((x) => x.why === 'repeat'), c1.out.map((x) => x.m.text))
check('the hook, the other title, the lower third and the arrow stay', [hook, most, name, look].every((m) => c1.plan.moments.includes(m)))
check('what is left warns about nothing', titleWarnings(c1.plan, V).length === 0, titleWarnings(c1.plan, V))
check('each is said, once, as kept clean', c1.notes.length === 2 && c1.notes.every((n) => n.startsWith(CLEAN_NOTE)) && c1.notes[0].includes('"PLATED BRASS" left out: it says what the voice says at that moment'), c1.notes)
const c1b = cleanTitles(P, V, (m) => m === plated)
check('a title the member changed stays, and its warning with it', c1b.plan.moments.includes(plated) && !c1b.plan.moments.includes(wears) && titleWarnings(c1b.plan, V).length === 1)
check('the plan given is never changed', P.moments.length === 6)
check('a clean plan comes back as it was', cleanTitles(c1.plan, V).plan === c1.plan && cleanTitles(c1.plan, V).notes.length === 0)

// A pair goes whole: an AFTER never shows without its BEFORE.
const pA = moment(at(V, 'plated'), 'PLATED BRASS', 'title', { pair: 'p1', pairRole: 'first' })
const pB = moment(at(V, 'one'), 'REAL COPPER', 'title', { pair: 'p1', pairRole: 'second' })
const c2 = cleanTitles(planOf([hook, pA, pB]), V)
check('a pair whose half repeats the voice goes whole', !c2.plan.moments.includes(pA) && !c2.plan.moments.includes(pB) && c2.out.length === 2)
check('a pair whose other half the member changed stays whole', cleanTitles(planOf([hook, pA, pB]), V, (m) => m === pB).plan.moments.length === 3)

// ── BUSY ─────────────────────────────────────────────────────────────────────
// 20 seconds, 9 titles of one word each (none repeats): 13.5 per 30 seconds.
const B = say(Array.from({ length: 40 }, (_, i) => `word${i}`).join(' '), 0.1, 0.5)
const bHook = moment(0, 'HOOK')
const story = [4, 8, 12, 16, 20].map((w, k) => moment(w, `STORY${k}`))
const stamps = [10, 26, 34].map((w, k) => moment(w, `STAMP${k}`, 'stamp'))
const cta = moment(36, 'TAP THE LINK', 'cta')
const BP = planOf([bHook, ...story, ...stamps, cta])
check('the fixture is busy', titleWarnings(BP, B).some((w) => /is busy/.test(w)))
const c3 = cleanTitles(BP, B)
const kept3 = c3.plan.moments.filter((m) => m.device !== 'cta')
check('titles are left out until it is no longer busy', titleWarnings(c3.plan, B).length === 0 && kept3.length * 30 / 20 <= 6, kept3.map((m) => m.text))
check('no more are left out than needed', (kept3.length + 1) * 30 / 20 > 6)
check('the boldest go first: every stamp before any story title', stamps.every((m) => !c3.plan.moments.includes(m)) && c3.out.slice(0, 3).every((x) => x.m.device === 'stamp'))
check('the hook and the call to action stay', c3.plan.moments.includes(bHook) && c3.plan.moments.includes(cta))
check('said once, with how busy it would have been', c3.notes.length === 1 && /^Kept clean: .+ left out: 9 titles in 20 seconds would be busy \(3 to 5 per 30 seconds\)\.$/.test(c3.notes[0]), c3.notes)
const cramped = [moment(4, 'A'), moment(5, 'B'), moment(20, 'C'), moment(30, 'D'), moment(31, 'E')]
const c4 = cleanTitles(planOf([bHook, ...cramped]), B)
check('among equals, the most crowded goes first', c4.out.length === 2 && c4.out.every((x) => ['A', 'B', 'D', 'E'].includes(x.m.text)) && c4.plan.moments.some((m) => m.text === 'C'), c4.out.map((x) => x.m.text))
check('a structural device is never left out for being busy', (() => { const tags = [4, 8, 12, 16, 20, 24, 28, 32].map((w, k) => moment(w, `${k + 1} OF 8`, 'tag')); const c = cleanTitles(planOf([bHook, ...tags], 'list_tags'), B); return tags.every((m) => c.plan.moments.includes(m)) && c.out.length === 0 })())

// ── AS THE VIDEO IS MADE, AND ON ITS CARD ────────────────────────────────────
const kept: IntentKept = { key: 'k', at: '2026-12-11T00:00:00Z', plan: P, read: [], device: 'none', warnings: titleWarnings(P, V), dropped: [] }
const o = { words: V, cuts: [], rules: {}, recent: [], seconds: V[V.length - 1].end + 0.5, style: 'highlight', intensity: 'bold' as const }
const s1 = shapeKept(kept, o)
const s2 = shapeKept(s1, o)
check('made: the titles that repeat the voice are not drawn', !(s1.kit?.titles ?? []).some((t) => /PLATED BRASS|WEARS OFF/.test(t.text)) && (s1.kit?.titles ?? []).some((t) => /MOST DON/.test(t.text)), (s1.kit?.titles ?? []).map((t) => t.text))
check('made: nor read with the sound off', !s1.read.some((r) => /PLATED BRASS|WEARS OFF/.test(r)))
check('made: the warnings are for what shows', !s1.warnings.some((w) => /repeats what is said/.test(w)), s1.warnings)
check('made: what was left out is said, once, however often it is shaped', s2.dropped.filter((d) => d.startsWith(CLEAN_NOTE)).length === 2 && new Set(s2.dropped).size === s2.dropped.length, s2.dropped)
const edits = [{ i: P.moments.indexOf(plated), text: 'PLATED BRASS?', at: '' }]
const s3 = shapeKept({ ...s1, member: { edits } }, o)
check('made: a title the member changed is drawn as they wrote it', (s3.kit?.titles ?? []).some((t) => /PLATED BRASS\?/.test(t.text)))
const rows = reviewRows(P, V, 'bold', [])
check('the card: a left out title does not show, and says why', rows.filter((r) => r.cleaned === 'repeat').map((r) => r.text).sort().join('|') === 'PLATED BRASS|WEARS OFF' && rows.filter((r) => r.cleaned).every((r) => !r.shows))
check('the card counts what is made', rows.filter((r) => r.shows && !r.removed).length === P.moments.length - 2)
check('the card previews what is made', previewRead(P, V, 'bold', []).join('|') === s1.read.join('|'), { card: previewRead(P, V, 'bold', []), made: s1.read })
check('the card: changing its words brings it back', reviewRows(P, V, 'bold', edits).find((r) => r.text === 'PLATED BRASS?')?.shows === true)
const IR = read('components/labs/IntentReview.tsx')
check('the card says Left out, and how to bring it back', /r\.cleaned && !r\.removed/.test(IR) && />Left out</.test(IR) && /Change its words to bring it back\./.test(IR))

// ── THE DIRECTOR'S INSERTS (Seb, 2026-12-11: "same for jump cut") ────────────
// No video lays them (its B-roll comes from each clip's own edit), so no video warns about them.
const withInsert: IntentPlan = { ...c1.plan, inserts: [{ beat: 'b1', clip: 'Close-up of a copper bracelet on a wrist (6.24 to 9.47 s)', word_i: at(V, 'copper'), end_on_cut: true, why: 'shows it' }] }
check('an insert nowhere near a cut: no warning while no video draws inserts', !checkIntent(withInsert, { words: V, cuts: [2.1, 20] }).some((x) => /jump cut/.test(x.text)))
check('the check still works for when they are drawn', checkIntent(withInsert, { words: V, cuts: [2.1, 20], insertsDrawn: true }).some((x) => x.text === 'The insert Close-up of a copper bracelet on a wrist (6.24 to 9.47 s) does not start near a cut in the take, so its jump cut shows.'))
const old: IntentKept = { ...kept, plan: withInsert, warnings: ['The insert Close-up of rose gold link chain bracelet on wrist (6.24 to 9.47 s) neither starts nor ends near a cut in the take, so its jump cut shows.'] }
check('a video made before says it no more once made again', shapeKept(old, o).warnings.length === 0, shapeKept(old, o).warnings)
check('nothing that makes a video asks for the insert check', !/insertsDrawn: true/.test(read('lib/intent-run.ts')) && !/insertsDrawn: true/.test(read('lib/review-edit-server.ts')))

if (failures.length) {
  console.error(`test-clean-titles: ${failures.length} failed`)
  for (const f of failures) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log('test-clean-titles: a title that repeats the voice, and titles past busy, are left out and said; the hook, the structure, calls to action and the member’s changes stay; the card shows what is made; the director\u2019s inserts, which no video lays, are not warned about')
