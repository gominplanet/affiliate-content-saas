// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE SPLIT SCREEN (edit-filters splitShotArgs, voiceoverPlanned): a BEFORE
// clip on top and an AFTER clip below, a white line between them, the labels
// beside the line; planned like any other shot, so the server fills nothing.

const { execFileSync, spawnSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const E = require('./edit-filters')

const fails = []
const check = (name, ok, detail) => { if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }

// Planned: a window with a split keeps it; a split from a clip too short is dropped, the shot kept.
const shots = E.voiceoverPlanned(90, [300, 300, 10], [{ at: 0, clip: 0, from: 0, len: 1.5, split: { clip: 1, from: 2 } }, { at: 1.5, clip: 1, from: 4, len: 1.5, split: { clip: 2, from: 0 } }], [])
check('a planned split screen keeps its second clip', shots && shots[0].split && shots[0].split.clip === 1 && shots[0].split.from === 60, shots)
check('a split from an unusable clip is dropped, the shot kept', shots && !shots[1].split && shots[1].clip === 1, shots)
const args = E.splitShotArgs({ top: { file: 'a.mp4', from: 1 }, bottom: { file: 'b.mp4', from: 2 }, frames: 45, w: 1080, h: 1920, out: 'o.mp4' })
const g = args[args.indexOf('-filter_complex') + 1]
check('two clips, each half the frame, stacked, a white line, BEFORE above it and AFTER below', /scale=1080:960/.test(g) && /vstack=inputs=2/.test(g) && /drawbox=x=0:y=957:w=iw:h=6:color=white/.test(g) && /text='BEFORE'.*y=960-text_h-44/.test(g) && /text='AFTER'.*y=960\+44/.test(g), g)

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
if (hasFfmpeg) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'split-'))
  try {
    const mk = (n, c) => { const f = path.join(dir, `${n}.mp4`); execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=${c}:s=1080x1920:d=4:r=30`, '-c:v', 'libx264', '-preset', 'ultrafast', '-y', f]); return f }
    const a = mk('a', '0x335577'), b = mk('b', '0xCC8844')
    const out = path.join(dir, 'split.mp4')
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...E.splitShotArgs({ top: { file: a, from: 0.5 }, bottom: { file: b, from: 1 }, frames: 45, w: 1080, h: 1920, out })])
    const p = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=width,height,nb_read_frames', '-of', 'json', out]).toString()).streams[0]
    check('the split shot is 1080x1920, exactly its frames', p.width === 1080 && p.height === 1920 && Number(p.nb_read_frames) === 45, p)
    // Top half from the first clip, bottom half from the second.
    const px = (y) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', out, '-vf', `crop=2:2:540:${y},format=rgb24`, '-frames:v', '1', '-f', 'rawvideo', '-']).toJSON().data
    const top = px(300), bot = px(1600)
    check('the top is the BEFORE clip, the bottom the AFTER clip', top[2] > top[0] && bot[0] > bot[2], [top, bot])
  } catch (e) { fails.push(`real ffmpeg run: ${e.message}`) } finally { fs.rmSync(dir, { recursive: true, force: true }) }
} else console.log('   (ffmpeg not installed here: the real split is skipped)')

const SV = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8')
check('the video server cuts a split shot from its two clips', /if \(sh\.split && clips\[sh\.split\.clip\]\)/.test(SV) && /splitShotArgs\(\{ top: \{ file: c\.file/.test(SV))

if (fails.length) {
  console.error(`test-split-shot: ${fails.length} failed`)
  for (const f of fails) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log('test-split-shot: BEFORE above, AFTER below, a line between and the labels beside it, planned like any shot')
