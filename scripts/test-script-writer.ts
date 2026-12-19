// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// SCRIPT WRITER, BACK UNDER VIDEOS (Seb, 2026-12-02: "some people will go
// through Video Builder and do everything. Some people will go straight to
// upload, but some people still just want to do scriptwriter and have it as a
// teleprompter on their own end and do their own editing ... and whatever MVP
// creates as far as scripts on the scriptwriter side, it should also be
// available and show up and pop up in the Video Builder ... so it's not lost").

import { readFileSync } from 'node:fs'
import { ideasToScripts, type WriterVideo } from '../lib/studio-scripts'
import { lineParts } from '../lib/teleprompter'
import { GROUPS_V3, pageLabelV3 } from '../components/labs/TrybeNav'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

// ── WHERE IT SITS ──
const videos = GROUPS_V3.find((g) => g.id === 'videos')!
check('Script writer is under Videos for everyone, beside the Video Builder', videos.items.map((i) => i.label).join() === 'Current edits,Video Builder,Edited videos,Script writer,Upload videos,Submissions' && videos.items.every((i) => !i.noStudio) && pageLabelV3('create') === 'Script writer')

// ── SCRIPT WRITER INTO THE VIDEO BUILDER ──
const v = (n: number, extra: Partial<WriterVideo> = {}): WriterVideo => ({ angle: `Angle ${n}`, style: 'question', hook: `Hook ${n}?`, say: [`Hook ${n}?`, `Line ${n}a.`, `Line ${n}b.`, `Grab it on Amazon ${n}.`], cta: `Grab it on Amazon ${n}.`, broll: [`Shot ${n}`, 'Shared shot'], shot: `Close up ${n}`, onScreen: `Text ${n}`, ...extra })
const s = ideasToScripts([v(1), v(2)], 'talking')!
check('each video’s hook becomes a hook, its middle lines a body, its last line a CTA', !!s && s.hooks.map((h) => h.say).join('|') === 'Hook 1?|Hook 2?' && s.bodies.map((b) => b.lines.map((l) => l.say).join(' ')).join('|') === 'Line 1a. Line 1b.|Line 2a. Line 2b.' && s.ctas.map((c) => c.say).join('|') === 'Grab it on Amazon 1.|Grab it on Amazon 2.', s)
check('named as the Video Builder names parts, with the hook’s picture and words on screen', s.hooks[0].id === 'H1' && s.bodies[1].id === 'B2' && s.ctas[0].id === 'C1' && s.hooks[0].show === 'Close up 1' && s.hooks[0].onScreen === 'Text 1' && s.bodies[0].angle === 'Angle 1')
check('each video’s B-roll becomes the shots to film, a shot shared by two bodies kept once', s.broll.length === 3 && s.broll.find((b) => b.shot === 'Shared shot')?.forBodies.join() === 'B1,B2', s.broll)
const same = ideasToScripts([v(1), v(2, { hook: 'Hook 1?', say: ['Hook 1?', 'Other line.', 'Grab it on Amazon 1.'], cta: 'Grab it on Amazon 1.' })], 'voiceover')!
check('a hook or CTA said twice is kept once; each body kept', same.hooks.length === 1 && same.ctas.length === 1 && same.bodies.length === 2 && same.type === 'voiceover')
check('at most 5 of each', ideasToScripts(Array.from({ length: 9 }, (_, i) => v(i + 1)), 'talking')!.hooks.length === 5)
check('an old video with beats and no lines still gives a body; nothing usable gives nothing', ideasToScripts([{ hook: 'Old hook', beats: ['Beat one', 'Beat two'], cta: 'Link below' }], 'talking')!.bodies[0].lines.length === 2 && ideasToScripts([{ hook: 'Only a hook' }], 'talking') === null && ideasToScripts([], 'talking') === null)

const R = read('app/api/labs/trybe-studio/route.ts')
check('the sets Script writer kept for this brand, the same product first', /if \(action === 'writer_sets'\)/.test(R) && /from\('trybe_ideas'\)\.select\('id, product, plan, created_at'\)\.eq\('user_id', g\.userId\)\.eq\('brand_id', project\.brand_id\)/.test(R) && /Number\(b\.same\) - Number\(a\.same\)/.test(R))
check('taken in only from the creator’s own set for the same brand, up to 5 videos, checked against the brand’s rules', /\.eq\('user_id', g\.userId\)\.eq\('id', ideaId\)/.test(R) && /brand_id !== project\.brand_id\) return NextResponse\.json\(\{ error: 'Those scripts are not for this brand/.test(R) && /\.slice\(0, MAX_PARTS\)/.test(R) && /checkScripts\(scripts, readSheet\(row\.sheet\)\)/.test(R) && /action === 'writer_sets' \|\| action === 'scripts_import' \|\|/.test(R))
const W = read('components/labs/StudioFromWriter.tsx')
check('the creator ticks which videos to use (up to 5), and is told what came in', /picks\.length >= MAX/.test(W) && /action: 'scripts_import', projectId, ideaId: set\.id, picks/.test(W) && /Taken in: \$\{n\.hooks\} hook/.test(W) && /It replaces the set&rsquo;s script/.test(W))
check('offered in the Video Builder’s scripts step and on the phone', /\['writer', 'From Script writer'/.test(read('components/labs/TrybeStudioScripts.tsx')) && /source === 'writer' && <StudioFromWriter/.test(read('components/labs/TrybeStudioScripts.tsx')) && /<StudioFromWriter<\{ scripts: ModularScripts \| null \}> big hideEmpty projectId=\{set\.id\}/.test(read('components/labs/TrybePhone.tsx')))

// ── THE TELEPROMPTER FROM SCRIPT WRITER, KEPT ON THE DEVICE ──
const parts = lineParts(['Hook?', 'One.', 'Two.', 'Close.'])
check('a Script writer video read as hook, body, close', parts.map((p) => `${p.label}:${p.text}`).join('|') === 'H1:Hook?|B1:One.\nTwo.|C1:Close.' && lineParts(['Only']).map((p) => p.label).join() === 'B1' && lineParts(['A', 'B']).map((p) => p.label).join() === 'H1,B1' && lineParts([]).length === 0)
const F = read('components/labs/TrybeFilmIt.tsx')
check('Film it opens the teleprompter, on camera or voice only, saved to this device', /<PromptStudio keep title=\{script\.title\}/.test(F) && /parts=\{lineParts\(script\.say\)\} camera=\{prompt === 'camera'\}/.test(F) && /onAll=\{\(t\) => \{ saveFile\(t\); setPrompt\(null\) \}\}/.test(F) && /Film it with the teleprompter/.test(F))
check('Film it leaves the keys to the teleprompter while it is open', /if \(prompting\.current\) return/.test(F))
const S = read('components/labs/PromptStudio.tsx')
check('kept on this device, the studio says Save, never Send to MVP', /keep \? <><Download size=\{18\} \/> Save to this device<\/>/.test(S) && /keep \? `Save \$\{allKept \? 'all ' : ''\}\$\{kept\.size\} part/.test(S))
check('the studio sits above the dashboard’s own bars, and above Film it', (S.match(/fixed inset-0 z-\[1100\]/g) || []).length === 3 && !/z-\[100\]/.test(S))

if (failures.length) { console.error(`script writer: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('script writer: back under Videos for everyone, its scripts read on the teleprompter and kept on the device, and taken into a Video Builder set when wanted')
