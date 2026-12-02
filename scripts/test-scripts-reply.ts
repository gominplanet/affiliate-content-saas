// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// SCRIPTS THAT CAN ALWAYS BE READ (Seb, 2026-12-02, on the phone: "it said
// MVP wrote scripts it could not read. Try again."). Since the writer reads the
// brand's own words (lib/brand-direction), full of quoted hook lines, its JSON
// reply could carry an unescaped quote, or run long and be cut off. The writer
// now hands the scripts over through a tool (well formed by construction), is
// asked once more when an answer still cannot be read, and the screen says
// which of the two went wrong.

import { readFileSync } from 'node:fs'
import { SCRIPTS_TOOL, scriptsReplyText, parseScripts } from '../lib/studio-scripts'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }

const input = {
  hooks: [{ id: 'H1', style: 'quote', say: 'She said "I stopped throwing out half my groceries."', show: 'Fridge', onScreen: '"Half my groceries"' }],
  bodies: [{ id: 'B1', angle: 'The brand’s own line', lines: [{ say: 'Use code "ZIP10" {today}', show: 'The pouch' }] }],
  ctas: [{ id: 'C1', say: 'Grab it on Amazon, link in my bio.', show: '', onScreen: '' }],
  broll: [{ shot: 'Seal close up', shows: 'The seal', forBodies: ['B1'] }],
}
const fromTool = parseScripts(scriptsReplyText([{ type: 'text', text: 'Here you go: {' }, { type: 'tool_use', input }]), 'talking')
check('the tool’s input is read, quotes and braces in the brand’s words included', !!fromTool && fromTool.hooks[0].say === 'She said "I stopped throwing out half my groceries."' && fromTool.bodies[0].lines[0].say === 'Use code "ZIP10" {today}' && fromTool.broll[0].forBodies.join() === 'B1', fromTool)
check('an answer in words is still read the old way', !!parseScripts(scriptsReplyText([{ type: 'text', text: JSON.stringify(input) }]), 'voiceover'))
check('the tool asks for hooks, bodies with lines, CTAs and B-roll', SCRIPTS_TOOL.name === 'write_scripts' && JSON.stringify(SCRIPTS_TOOL.input_schema.required) === '["hooks","bodies","ctas","broll"]' && JSON.stringify(SCRIPTS_TOOL.input_schema.properties.bodies.items.required) === '["lines"]')

const R = readFileSync('app/api/labs/trybe-studio/route.ts', 'utf8')
check('the Video Builder’s writer (computer and phone) must answer through the tool, with room for long scripts', /tools: \[SCRIPTS_TOOL as any\], tool_choice: \{ type: 'tool', name: SCRIPTS_TOOL\.name \}/.test(R) && /max_tokens: 12000/.test(R) && /parseScripts\(scriptsReplyText\(msg\.content/.test(R))
check('asked once more when unreadable and there is time; the message says what went wrong', /if \(!scripts && Date\.now\(\) - asked < 120_000\) scripts = await ask\(\)/.test(R) && /its answer was cut off before the end/.test(R) && /MVP wrote scripts it could not read \(\$\{lastWrong \|\| 'no answer'\}\)/.test(R))

if (failures.length) { console.error(`scripts reply: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('scripts reply: the writer hands its scripts over through a tool, quotes in the brand’s words cannot break them, an unreadable answer is asked for again and said')
