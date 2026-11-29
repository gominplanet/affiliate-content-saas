// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A PREVIEW TO PLAY ON EACH UPLOAD (Seb, 2026-11-29: "it would be nice if we
// could actually see a little preview and play the preview to remember what
// video it is to know the brand that it is"). Each video added to TRYBE's
// Upload videos, and each one in Drop, shows a still from the file itself
// and plays where it is: from the start, with sound, one at a time.

import { readFileSync } from 'node:fs'

const failures: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) failures.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')
const T = read('components/labs/DropThumb.tsx'), U = read('components/labs/TrybeUpload.tsx'), D = read('components/labs/DropBoard.tsx')

check('each TRYBE upload card shows its video beside the brand and product picker, big enough to recognise', /<DropThumb file=\{v\.file\} src=\{v\.url\} vertical=\{v\.width === 0 \|\| v\.vertical\} size="md" label=\{v\.name\} \/>/.test(U) && U.indexOf('<DropThumb') < U.indexOf('<DropTrybePicker'))
check('read from the file on this computer, so it is there before the upload finishes', /URL\.createObjectURL\(file\)/.test(T) && /return \(\) => URL\.revokeObjectURL\(u\)/.test(T) && /const url = local \?\? \(src/.test(T))
check('a press plays it from the start with sound; another pauses it', /if \(!v\.paused\) \{ v\.pause\(\); return \}/.test(T) && /if \(!started\.current\) \{ v\.currentTime = 0; started\.current = true \}/.test(T) && /v\.muted = false/.test(T))
check('a browser that refuses sound plays it muted rather than not at all', /void v\.play\(\)\.catch\(\(\) => \{ v\.muted = true; void v\.play\(\)/.test(T))
check('one plays at a time', /window\.dispatchEvent\(new CustomEvent\(PLAYING/.test(T) && /detail !== me\.current\) ref\.current\?\.pause\(\)/.test(T))
check('it is a real button with a label that says which video and what a press does', /<button type="button" onClick=\{toggle\} aria-label=\{playing \? `Pause \$\{label\}` : `Play \$\{label\}`\} aria-pressed=\{playing\}/.test(T) && /focus-visible:ring-2/.test(T))
check('how far it has played, shown on it', /onTimeUpdate=/.test(T) && /width: `\$\{pct\}%`/.test(T))
check('a file the browser cannot play says so instead of an empty box', /No preview in this browser/.test(T) && /onError=\{\(\) => setFailed\(true\)\}/.test(T))
check('Drop plays its stills the same way, named for each video', /<DropThumb file=\{v\.file\} src=\{v\.url\} vertical=\{v\.kind === 'vertical'\} label=\{v\.name\} \/>/.test(D))

if (failures.length) { console.error(`upload preview: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('upload preview: every video added shows and plays where it is, one at a time, before the upload finishes')
