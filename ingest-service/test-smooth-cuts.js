// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// SMOOTH CUTS (Seb, 2026-11-29: "all of your editing through MVP should have
// S cuts included, so it really blends in those cuts instead of having like
// really jarring jump cuts"). At a cut that jumps inside the same take, the
// last frames before it dissolve into the new ones over SMOOTH_FRAMES from a
// copy held back that many frames: the video stays exactly as long and the
// sound is untouched. A cut to a different B-roll shot stays clean. Made with
// ffmpeg here, so the dissolve itself is checked, not only the arguments.

const { execFileSync, spawnSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const E = require('./edit-filters')

const fails = []
const check = (name, ok, detail) => { if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8')

// ── Which cuts blend ─────────────────────────────────────────────────────────
const d = E.SMOOTH_FRAMES
check('a sixth of a second', d === 5)
check('cuts inside the video blend, each far enough from the last', JSON.stringify(E.smoothJoins([30, 60, 64, 90], 120)) === '[30,60,90]' && JSON.stringify(E.smoothJoins([4, 118], 120)) === '[]', E.smoothJoins([30, 60, 64, 90], 120))
check('the same cut twice blends once, in order', JSON.stringify(E.smoothJoins([60, 30, 60], 120)) === '[30,60]')
const ch = E.smoothChain('m0', [30, 60], 'out')
check('one copy held back per cut, each laid over the picture from its cut for five frames', /\[m0\]split=3\[sm0\]\[sd0\]\[sd1\]/.test(ch) && /\[sd0\]tpad=start=5:start_mode=clone\[se0\]/.test(ch) && /enable='between\(n,30,34\)'/.test(ch) && /enable='between\(n,60,64\)'\[out\]/.test(ch) && /shortest=1/.test(ch), ch)
check('timed by each frame’s own time, so the blend is exact', /A\*\(T\*30-29\)\/6\+B\*\(1-\(T\*30-29\)\/6\)/.test(ch))
check('nothing to blend, nothing added', E.smoothChain('m0', [], 'out') === null)

// ── Where they are ───────────────────────────────────────────────────────────
const shots = [{ clip: 0, from: 0, frames: 60 }, { clip: 0, from: 200, frames: 60 }, { clip: 1, from: 0, frames: 60 }, { clip: 1, from: 60, frames: 60 }, { clip: 1, from: 300, frames: 60, split: { clip: 0, from: 10 } }, { clip: 0, from: 100, frames: 30, speed: 0.9 }, { clip: 0, from: 127, frames: 30 }]
check('a voiceover jumps only inside one B-roll clip: not to another clip, not to its next frame, not on a split screen', JSON.stringify(E.sameTakeJumps(shots)) === '[60]', E.sameTakeJumps(shots))
const talk = E.buildEditGraph({ segments: [[0, 2], [4, 6], [8, 10]], srcW: 1080, srcH: 1920, hasAudio: true, formats: ['vertical'], smooth: true })
check('a talking take blends where its kept parts meet', talk.smoothed === 2 && /enable='between\(n,60,64\)'/.test(talk.graph) && /enable='between\(n,120,124\)'/.test(talk.graph), talk.smoothed)
const joined = E.buildEditGraph({ segments: [[0, 10]], srcW: 1080, srcH: 1920, hasAudio: true, formats: ['vertical'], smooth: true, jumps: [90, 200] })
check('a take joined line by line blends where its lines meet', joined.smoothed === 2 && /between\(n,90,94\)/.test(joined.graph) && /between\(n,200,204\)/.test(joined.graph))
const vo = E.buildEditGraph({ segments: [[0, 2], [4, 6]], srcW: 1080, srcH: 1920, hasAudio: true, formats: ['vertical'], picture: 1, smooth: true, pictureJumps: [45] })
check('a voiceover blends its B-roll jumps, never the voice’s cuts', vo.smoothed === 1 && /between\(n,45,49\)/.test(vo.graph) && !/between\(n,60,64\)/.test(vo.graph))
check('smooth cuts off: the graph is as before', E.buildEditGraph({ segments: [[0, 2], [4, 6]], srcW: 1080, srcH: 1920, hasAudio: true, formats: ['vertical'] }).smoothed === 0 && !/blend=/.test(E.buildEditGraph({ segments: [[0, 2], [4, 6]], srcW: 1080, srcH: 1920, hasAudio: true, formats: ['vertical'] }).graph))
check('blended before the push-ins and the grade', talk.graph.indexOf('blend=') > 0 && E.buildEditGraph({ segments: [[0, 2], [4, 6]], srcW: 1080, srcH: 1920, hasAudio: true, formats: ['vertical'], smooth: true, zooms: [[0.5, 3.5]], grade: 'punch' }).graph.split('blend=').length > 1)

// ── Wired through the video server ───────────────────────────────────────────
const SV = read('server.js'), CJ = read('clip-join.js'), VL = read('voice-lines.js')
check('the render blends when MVP asks, and says how many it blended', /smooth: body\.smoothCuts === true, jumps: Array\.isArray\(body\.jumps\)/.test(SV) && /pictureJumps = sameTakeJumps\(shots\)/.test(SV) && /\.\.\.\(body\.smoothCuts === true \? \{ smoothed: built\.smoothed \} : \{\}\)/.test(SV))
check('clips joined into a video blend where one meets the next, made once more to do it', /const blends = smooth \? smoothJoins\(at, total\) : \[\]/.test(CJ) && /let remade = !sameWay \|\| blends\.length > 0/.test(CJ) && /smoothChain\('vc', blends, 'v'\)/.test(CJ) && /smoothed: blends\.length/.test(CJ) && /smooth: it\.smooth === true/.test(SV))
check('a talking take joined line by line says where each line starts, counted in the files as made', /const jumps = counts\.every/.test(VL) && /nb_read_packets/.test(VL) && /\.\.\.\(r\.jumps \? \{ jumps: r\.jumps \} : \{\}\)/.test(SV))

// ── Made with ffmpeg ─────────────────────────────────────────────────────────
if (spawnSync('ffmpeg', ['-hide_banner', '-version']).status === 0) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smooth-test-'))
  try {
    const src = path.join(dir, 'src.mp4')
    // Blue, then red, then yellow, then green: hard cuts at frames 30, 45 and 60.
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=64x64:r=30:d=1', '-f', 'lavfi', '-i', 'color=c=red:s=64x64:r=30:d=0.5', '-f', 'lavfi', '-i', 'color=c=yellow:s=64x64:r=30:d=0.5', '-f', 'lavfi', '-i', 'color=c=green:s=64x64:r=30:d=1',
      '-filter_complex', '[0][1][2][3]concat=n=4:v=1[v]', '-map', '[v]', '-c:v', 'libx264', '-preset', 'ultrafast', '-threads', '1', '-pix_fmt', 'yuv420p', '-y', src])
    const graph = `[0:v]setpts=PTS-STARTPTS[m0];${E.smoothChain('m0', E.smoothJoins([30, 60], 90), 'out')}`
    const raw = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', src, '-filter_complex', graph, '-map', '[out]', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 64 * 1024 * 1024 })
    const size = 64 * 64 * 3
    const px = (k) => { const o = k * size + (32 * 64 + 32) * 3; return [raw[o], raw[o + 1], raw[o + 2]] }
    check('exactly as many frames as before', raw.length / size === 90, raw.length / size)
    const near = (a, b, t = 18) => a.every((v, i) => Math.abs(v - b[i]) <= t)
    check('before the cut, the old take as it was', near(px(29), [0, 0, 254]))
    check('over the cut, the old take dissolves into the new in sixths, one more each frame', near(px(30), [42, 0, 211]) && near(px(31), [84, 0, 169]) && near(px(32), [127, 0, 127]) && near(px(33), [169, 0, 84]) && near(px(34), [211, 0, 42]), [px(30), px(31), px(32), px(33), px(34)])
    check('then the new take as it is', near(px(35), [253, 0, 0]))
    check('the next cut blends from the frames just before it, never from an earlier cut', near(px(60), [211, 232, 0]) && near(px(65), [0, 127, 0]), [px(60), px(65)])
  } catch (e) {
    fails.push(`ffmpeg run: ${String(e && e.message).slice(0, 400)}`)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
} else console.log('test-smooth-cuts: ffmpeg not here, the picture checks were skipped')

if (fails.length) { console.error(`test-smooth-cuts: ${fails.length} failed\n  ${fails.join('\n  ')}`); process.exit(1) }
console.log('test-smooth-cuts: every cut inside one take dissolves over five frames, length and sound unchanged, a cut to another shot stays clean')
