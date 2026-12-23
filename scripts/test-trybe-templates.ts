// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHY THE TOP 100 WINS (Seb, 2026-11-30): every Top 100 video heard on
// Refresh everything (a failed listen is retried, never saved as silence; a
// preview is said as one), the whole words read together into winning
// templates, and every script writer writing a few scripts on them, named.

import { readFileSync } from 'node:fs'
import { withoutBrand, templatesInput, parseTemplates, readTemplates, templatesBlock, onTemplates, templatesSystem, templatesWrittenToday, TEMPLATES_MAX, TEMPLATES_FRESH_MS, TEMPLATES_REWRITE_MS, type TemplateSource } from '../lib/trybe-templates'
import { heardOnlyPart } from '../lib/trybe-top-hear'
import { scriptsInput, parseScripts } from '../lib/studio-scripts'
import { emptySheet } from '../lib/studio-rules'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

const rows: TemplateSource[] = Array.from({ length: 10 }, (_, i) => ({ submission_id: `sub-${i + 1}`, brand_name: i === 0 ? 'Glowberry' : `Brand${i}`, category: 'Beauty', best_rank: i + 1, seconds: 30, script: i === 0 ? 'I tried Glowberry for a week and GLOWBERRY changed my mornings.' : `Script number ${i + 1} about a product that works.` }))

// ── the scripts as read ──
check('another brand is never named to the reader', withoutBrand(rows[0].script, 'Glowberry') === 'I tried the brand for a week and the brand changed my mornings.')
const input = templatesInput(rows)
check('each script numbered with its place, category and length', /^\[S1\] \(place 1 · Beauty · 30s\)\nI tried the brand/.test(input) && /\[S10\] \(place 10/.test(input) && !/Glowberry/i.test(input))
check('the reader is told skeletons, never words, and no names', /Never quote a script's sentences and never name a brand or a person/.test(templatesSystem()) && /at least 2 scripts share/.test(templatesSystem()))

// ── the answer, made safe ──
const answer = JSON.stringify({ summary: 'Problem first, product by second 3.', templates: [
  { name: 'Problem, product, proof', why: 'It names a pain first.', beats: [{ part: 'Hook', what: 'a relatable pain', when: '0-2s' }, { part: 'Product', what: 'shown solving it', when: 'by 3s' }, { part: 'Proof', what: 'before and after', when: '' }], opening: 'a question', fits: ['Beauty'], count: 7, examples: ['S2', 'S1', 'S99', 'x'] },
  { name: 'One beat only', why: '', beats: [{ part: 'Hook', what: 'x', when: '' }], opening: '', fits: [], count: 3, examples: ['S3'] },
  { name: 'Story, twist, dare', why: 'A story holds them.', beats: [{ part: 'Story', what: 'a moment', when: '0-4s' }, { part: 'CTA', what: 'a dare', when: 'last 2s' }], opening: 'I statement', fits: [], count: 99, examples: ['S4', 'S5'] },
] })
const t = parseTemplates(`Here you go: ${answer}`, rows, '2026-11-30T20:00:00Z')
check('templates read, the ones with fewer than 2 beats dropped', !!t && t.templates.length === 2 && t.templates.every((x) => x.beats.length >= 2), t?.templates.map((x) => x.name))
check('S numbers turned back into the videos, out of range ones dropped', t?.templates.find((x) => x.name === 'Problem, product, proof')?.examples.join() === 'sub-2,sub-1')
check('a count is never more than the scripts read, and most used first', t?.templates[0].name === 'Story, twist, dare' && t?.templates[0].count === 10 && t?.scripts === 10)
check('junk is no templates, never a crash', parseTemplates('not json', rows) === null && parseTemplates('{"templates":[]}', rows) === null)
check('never more than the cap', parseTemplates(JSON.stringify({ templates: Array.from({ length: 20 }, (_, i) => ({ name: `T${i}`, beats: [{ part: 'a', what: 'b' }, { part: 'c', what: 'd' }], count: 2, examples: [] })) }), rows)?.templates.length === TEMPLATES_MAX)

// ── kept, and given to the writers while fresh ──
const now = Date.parse('2026-12-01T00:00:00Z')
check('a fresh read is used, an old or broken one is not', !!readTemplates(t, now) && readTemplates({ ...t, at: new Date(now - TEMPLATES_FRESH_MS - 1000).toISOString() }, now) === null && readTemplates({ at: 'x' }, now) === null)
const block = templatesBlock(t, { need: 3, what: 'videos', field: 'frame' })
check('the writer is told to write a few on different templates, naming each, never copying', /Write at least 2 of the videos each on a different one of these templates/.test(block) && /Put the template's name in that one's "frame"/.test(block) && /Never copy a sentence from any video and never name another brand/.test(block) && /used by 10 of 10 Top 100 videos read/.test(block))
check('no templates, nothing said to the writer', templatesBlock(null, { need: 3, what: 'videos', field: 'frame' }) === '')
check('the scripts written on one are counted', onTemplates([{ frame: 'Story, twist, dare: opens on a moment' }, { frame: 'something else' }, { frame: '' }], t, 'frame') === 1)

// ── every video heard, honestly ──
check('a preview is said as one, a whole video is not', /heard only the first 6 of 41 seconds/.test(heardOnlyPart([{ end: 3 }, { end: 6 }], 41) || '') && heardOnlyPart([{ end: 38 }], 41) === null && heardOnlyPart([{ end: 2 }], 12) === null)
const HEAR = read('lib/trybe-top-hear.ts'), TR = read('lib/shorts-transcribe.ts')
check('a listen that fails throws and stays waiting, never saved as "no words"', /const cues = await transcribeToCuesStrict\(url\)/.test(HEAR) && /export async function transcribeToCuesStrict/.test(TR) && /if \(strict\) throw/.test(TR))

// ── wired ──
const API = read('app/api/labs/trybe/route.ts')
check('the team\'s listen and templates actions, and a read for every screen', /if \(action === 'top100_listen'\) \{\n[^\n]*\n\s*if \(tier !== 'admin'\)/.test(API.replace(/\/\/[^\n]*\n/g, '')) || /if \(action === 'top100_listen'\) \{\s*if \(tier !== 'admin'\)/.test(API))
check('listening goes best placed first, a few at a time, under a daily cap counted with the job', /TOP_LISTEN_DAILY - done/.test(API) && /\.order\('best_rank', \{ ascending: true \}\)\.limit\(room \* 4\)/.test(API) && /TOP_LISTEN_AT_ONCE/.test(API))
check('templates are read from the whole words, previews left out, kept for every writer and one copy a day', /!\/\^MVP heard only\/\.test\(r\.detail/.test(API) && /key: 'top100_templates', value: read/.test(API) && /key: `top100_templates:\$\{now\.slice\(0, 10\)\}`/.test(API))
check('Make videos writes at least 3 on them and says how many', /templatesBlock\(templatesRead, \{ need: 3, what: 'videos', field: 'frame' \}\)/.test(API) && /\$\{templatesText \? `\\n\\n\$\{templatesText\}` : ''\}/.test(API) && (API.match(/fromTemplates, templatesOffered/g) || []).length === 2)
const PS = read('app/api/labs/product-scripts/route.ts')
check('product scripts too', /templatesBlock\(templatesRead, \{ need: 3, what: 'videos', field: 'frame' \}\)/.test(PS) && /fromTemplates,/.test(PS))
const ST = read('app/api/labs/trybe-studio/route.ts')
check('the Video Builder writes up to 3 bodies on them', /templatesBlock\(templatesRead, \{ need: Math\.min\(3, counts\.bodies\), what: 'bodies', field: 'template' \}\)/.test(ST) && /scriptsInput\(\{ brandName, product: project\.product, sheet, context, templates, fix/.test(ST))
check('the Video Builder\'s writer is given the block and keeps the template a body stands on', scriptsInput({ brandName: 'B', product: 'P', sheet: emptySheet(), templates: 'WINNING TEMPLATES X' }).includes('WINNING TEMPLATES X')
  && parseScripts(JSON.stringify({ hooks: [{ say: 'Hi there' }], bodies: [{ angle: 'a', template: 'Story, twist, dare', lines: [{ say: 'one line' }] }] }), 'talking')?.bodies[0].template === 'Story, twist, dare')
const O = read('components/labs/TrybeOutreach.tsx')
check('Refresh everything hears every Top 100 video, then works out the templates, each saying what happened', /\{ id: 'listen', label: 'Every Top 100 video heard'/.test(O) && /\{ id: 'templates', label: 'Why the Top 100 wins'/.test(O) && /api\(\{ action: 'top100_listen' \}, patient\('listen'\)\)/.test(O) && /api\(\{ action: 'top100_templates' \}, patient\('templates'\)\)/.test(O) && /could not be heard \(tried again next time\)/.test(O) && /only as TRYBE\\u2019s preview/.test(O))
// Seb, 2026-12-21: "Every Top 100 video heard: Nothing heard: Failed to fetch"
// showed Done. A run MVP's server never answered is Not done; a dropped
// connection is asked again and said in words.
check('a listen MVP\u2019s server never answered is Not done, never Done; the day\u2019s cap is not a failure', /const serverFailed = !!why && heard \+ nothing \+ failed \+ setAside === 0 && !\/listens are done\/\.test\(why\) && why !== API_STOPPED/.test(O) && /step\('listen', why === API_STOPPED \? 'skipped' : serverFailed \|\| \(check && !check\.heard\) \? 'failed' : why \|\| failed \|\| left \? 'warn' : 'done', text\)/.test(O))
check('a dropped connection is said plainly, with how often MVP asked', /The connection to MVP\\u2019s server dropped before it answered/.test(O) && /function droppedWords\(why: string\): boolean/.test(O))
check('the brand list is saved again when the connection drops, and a failed save says which part', /\}, \{ retry: true \}\)\.catch\(\(e: unknown\) => \{ throw new Error\(`SCOUT collected \$\{items\.length\.toLocaleString\(\)\} entries, but MVP could not save part/.test(O) && /SCOUT did not answer: \$\{e instanceof Error/.test(O))
check('members see the templates in Make videos and What\'s working', /<TrybeTemplates \/>/.test(read('components/labs/TrybeVideoIdeas.tsx')) && /<TrybeTemplates \/>/.test(read('components/labs/TrybeWorking.tsx')) && /written on this week\\u2019s winning Top 100 templates/.test(read('components/labs/TrybeVideoIdeas.tsx')))
// Once a day (Seb, 2026-12-06, the Anthropic bill: 63 Opus 5.5 rewrites in a week).
{
  const now = Date.parse('2026-12-06T12:00:00Z')
  const value = { at: '2026-12-06T08:00:00Z', scripts: 40, summary: 's', templates: [{ name: 'Problem, then the fix' }] }
  check('templates written 4 hours ago are kept, not written again', templatesWrittenToday({ value, updated_at: '2026-12-06T08:00:00Z' }, now)?.scripts === 40)
  check('written 21 hours ago, they are written again', templatesWrittenToday({ value, updated_at: '2026-12-05T15:00:00Z' }, now) === null)
  check('none kept, none in them, or no readable date: written again', templatesWrittenToday(null, now) === null && templatesWrittenToday({ value: { ...value, templates: [] }, updated_at: '2026-12-06T08:00:00Z' }, now) === null && templatesWrittenToday({ value, updated_at: null }, now) === null && templatesWrittenToday({ value, updated_at: 'soon' }, now) === null)
  check('the 20 hours are 20 hours', TEMPLATES_REWRITE_MS === 20 * 3600_000)
  check('the server keeps today\u2019s templates before any Opus call, and says so', API.indexOf('templatesWrittenToday(keptRow ?? null)') > 0 && API.indexOf('templatesWrittenToday(keptRow ?? null)') < API.indexOf('model: TEMPLATE_MODEL, max_tokens: 6000') && /skipped: true, writtenAt: keptRow\.updated_at/.test(API))
  check('Refresh everything says the templates were kept, not that it worked them out', /else if \(r\.skipped\) step\('templates', 'skipped', `Worked out \$\{/.test(O) && /not needed again yet \(\$\{r\.templates\} winning templates kept\)/.test(O))
}
const C = read('components/labs/TrybeTemplates.tsx')
check('not worked out yet is said, never an empty card', /Not worked out yet\./.test(C) && /MVP could not load the templates/.test(C))

if (failures.length) { console.error(`trybe templates: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('trybe templates: every Top 100 video heard, the whole words read into winning templates, and every script writer writing a few on them')
