// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE STILLS BEFORE THE RENDER (Seb, 2026-11-29: "Check the stills before,
// like my local editor does"). Each still is the frame the render will show
// at that moment: the right shot at the right source time (slowed shots and
// split screens included), every title sized and placed by the render's own
// sizing, the push-in and the grade, the captions on top. Made with ffmpeg
// here, so the picture is checked, not only the arguments.

const { execFileSync, spawnSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const E = require('./edit-filters')

const fails = []
const check = (name, ok, detail) => { if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }

// ── Where each still's picture comes from ────────────────────────────────────
const shots = [{ clip: 0, from: 0, frames: 90 }, { clip: 1, from: 30, frames: 60, speed: 0.9 }, { clip: 0, from: 150, frames: 60, split: { clip: 1, from: 200 } }]
const vs = E.stillSources({ times: [1, 4, 6.5, 99], shots })
check('a voiceover still is the shot covering that frame, at its source time', vs[0].kind === 'clip' && vs[0].clip === 0 && vs[0].from === 1, vs[0])
check('a slowed shot is read at its slowed source time', vs[1].clip === 1 && vs[1].from === 1.9, vs[1])
check('a split screen still reads both clips at the same moment', vs[2].clip === 0 && vs[2].from === 6.5 && vs[2].split && vs[2].split.clip === 1 && vs[2].split.from === 8.167, vs[2])
check('a moment past the end holds the last frame, never black', vs[3].clip === 0 && vs[3].from === 6.967, vs[3])
const snapped = E.snapSegments([[0, 2], [4, 6]])
const ts = E.stillSources({ times: [0.5, 1.5, 3], snapped, inserts: [{ at: 1, len: 1, from: 5 }] })
check('a talking still is the take at its source time, across the cuts', ts[0].kind === 'main' && ts[0].from === 0.5 && ts[2].kind === 'main' && ts[2].from === 5, ts)
check('a talking still under a B-roll insert is the insert', ts[1].kind === 'broll' && ts[1].from === 5.5, ts[1])

// ── A take in several files ──────────────────────────────────────────────────
const same = E.takeShape([{ duration: 3, sig: 'a', w: 1080, h: 1920 }, { duration: 4, sig: 'a', w: 1080, h: 1920 }])
const mixed = E.takeShape([{ duration: 3, sig: 'a', w: 1080, h: 1920 }, { duration: 4, sig: 'b', w: 1080, h: 1080 }])
check('files that match are joined as they are, files that do not are made inside the first one’s frame', same.size === null && JSON.stringify(same.lengths) === '[3,4]' && JSON.stringify(mixed.size) === JSON.stringify(E.remakeSize(1080, 1920)), [same, mixed])
check('one file is never made again', E.takeShape([{ duration: 5, sig: 'a', w: 1080, h: 1920 }]).size === null)
const p1 = E.partFrame(same, 1), p2 = E.partFrame(same, 5), p3 = E.partFrame(same, 99)
check('a moment of the joined take is read from the file it is in, at its time in that file', p1.i === 0 && p1.at === 1 && p2.i === 1 && p2.at === 2 && p3.i === 1 && p3.at === 3.95 && p1.pre === '', [p1, p2, p3])
check('a file the join makes again is scaled into the first file’s frame the same way', E.partFrame(mixed, 5).pre === 'scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1' && /files\.entries\(\)[\s\S]*scale=\$\{size\.w\}:\$\{size\.h\}:force_original_aspect_ratio=decrease,pad=\$\{size\.w\}:\$\{size\.h\}:\(ow-iw\)\/2:\(oh-ih\)\/2,setsar=1/.test(fs.readFileSync(path.join(__dirname, 'join-takes.js'), 'utf8')))

// ── The render's own sizing and timing ───────────────────────────────────────
const spec = { input: 1, w: 400, h: 100, widthPct: { wide: 0.3, vertical: 0.5 }, position: 'safe-upper', startSec: 1, endSec: 3 }
const box = E.pictureBox(spec, 1080, 1920, 'vertical')
const g = E.buildEditGraph({ segments: [[0, 5]], srcW: 1080, srcH: 1920, hasAudio: true, formats: ['vertical'], pictures: [spec] }).graph
check('a still places a title exactly where the render does', box.w === 540 && box.h === 136 && g.includes(`scale=${box.w}:${box.h}[pc0verticals]`) && g.includes(`overlay=${box.x}:${box.y}:enable='between(t,1,3)'`), { box, g: g.split(';\n').filter((x) => /pc0/.test(x)) })
const pointed = E.pictureBox({ ...spec, xy: { x: 0.4, y: 0.6 } }, 1080, 1920)
check('a picture with a point is centred on it, as in the render', pointed.x === Math.round(0.4 * 1080 - 270) && pointed.y === Math.round(0.6 * 1920 - 68), pointed)
check('a timed picture is on screen between its times, an untimed one always', E.shownAt(spec, 1) && E.shownAt(spec, 3) && !E.shownAt(spec, 3.2) && E.shownAt({ url: 'x' }, 99))
check('the push-in at a moment is the one the render draws', Math.abs(E.zoomAt([[2, 6]], 3.5) - (1 + E.ZOOM_IN)) < 1e-9 && E.zoomAt([[2, 6]], 1) === 1 && Math.abs(E.zoomAt([[2, 6]], 2.9) - (1 + E.ZOOM_IN * 0.6)) < 1e-9)
check('the split screen still and the cut shot share one graph', E.splitShotArgs({ top: { file: 'a', from: 0 }, bottom: { file: 'b', from: 0 }, frames: 1, w: 1080, h: 1920, out: 'o' }).includes(E.splitGraph({ w: 1080, h: 1920, top: {}, bottom: {} })))
const sg = E.stillGraph({ grade: 'punch', zoom: 1.06, overlays: [{ input: 1, w: 540, h: 136, x: 270, y: 509 }], ass: '/tmp/c.ass', t: 2.4 })
check('a still: the picture, the push-in, the grade, the titles, the captions on top, in the render’s order', /\[0:v\]setpts=PTS-STARTPTS,scale=1080:1920/.test(sg) && sg.indexOf('crop=iw/1.06') < sg.indexOf(E.GRADES.punch) && sg.indexOf(E.GRADES.punch) < sg.indexOf('overlay=270:509') && sg.indexOf('overlay=270:509') < sg.indexOf('ass=/tmp/c.ass') && /setpts=PTS-STARTPTS\+2\.4\/TB,ass=/.test(sg), sg)
check('a still with nothing on it is just the picture', !/overlay|ass=|crop=iw/.test(E.stillGraph({})))
check('the sheet draws the 4:5 area on each still and tiles them', E.stillsSheetArgs('s%02d.png', 5, 'o.jpg').join(' ').includes('drawbox=x=0:y=285:w=1080:h=1350:color=yellow@0.9:t=8,scale=360:-2,tile=4x2'))

// ── Made with ffmpeg ─────────────────────────────────────────────────────────
const SV = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8')
check('the video server makes the stills from the render’s own pieces', /app\.post\('\/stills'/.test(SV) && /voiceoverPlanned\(frames, usable, plan, outputJoins\(snapped\)\)[^\n]*\n[^\n]*\n\s*sources = stillSources\(\{ times, shots \}\)/.test(SV) && /pictureBox\(p, 1080, 1920, 'vertical'\)/.test(SV) && /buildAss\(body\.words, \{ style: typeof body\.captionStyle/.test(SV))
check('the stills read only their frames, seeked, never the whole clip', /inputs\.push\('-ss', String\(Math\.max\(0, at\)\), \.\.\.authArgs\(f\.auth\), '-i', f\.url\)/.test(SV) && !/\/stills[\s\S]{0,4000}downloadLarge\(/.test(SV.slice(SV.indexOf("app.post('/stills'"), SV.indexOf("app.post('/cut-audio'"))))
check('a take or its B-roll in several files is read file by file, as the render joins them', /takeParts\(body\.mainParts, String\(body\.mainUrl/.test(SV) && /takeParts\(body\.brollParts, String\(body\.brollUrl/.test(SV) && /const pf = partFrame\(take\.shape, at\); pre = pf\.pre; from\(take\.parts\[pf\.i\], pf\.at\)/.test(SV) && /stillGraph\(\{ split, hdr, pre,/.test(SV) && !/this one is in several files/.test(SV))
check('a still that could not be made is said, not passed', /missed\.push\(s\.t\)/.test(SV) && /No still could be made from these clips/.test(SV))

const ok = spawnSync('ffmpeg', ['-hide_banner', '-version']).status === 0
if (ok) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stills-test-'))
  try {
    const a = path.join(dir, 'a.mp4'), b = path.join(dir, 'b.mp4'), red = path.join(dir, 'red.png'), ass = path.join(dir, 'c.ass')
    // A: blue for 2 s then green; B: grey.
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=1080x1920:r=30:d=2', '-f', 'lavfi', '-i', 'color=c=green:s=1080x1920:r=30:d=2', '-filter_complex', '[0:v][1:v]concat=n=2:v=1[v]', '-map', '[v]', '-pix_fmt', 'yuv420p', '-y', a])
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=gray:s=1080x1920:r=30:d=3', '-pix_fmt', 'yuv420p', '-y', b])
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=400x100', '-frames:v', '1', '-y', red])
    fs.writeFileSync(ass, require('./render-filters').buildAss([{ start: 0, end: 5, text: 'Chances' }], {}))
    const at = (file, x, y) => [...execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', `crop=1:1:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])]
    const still = (args, out) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args, '-map', '[s]', '-frames:v', '1', '-y', out])
    const s1 = path.join(dir, 'still00.png')
    still(['-ss', '2.5', '-i', a, '-i', red, '-filter_complex', E.stillGraph({ overlays: [{ input: 1, ...box }], ass, t: 1.2 })], s1)
    const p = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', s1])).streams[0]
    check('a still is 1080x1920', p.width === 1080 && p.height === 1920, p)
    const bg = at(s1, 1000, 1000), tt = at(s1, box.x + 20, box.y + 20)
    check('the still shows the frame at that moment (green, after the cut)', bg[1] > 100 && bg[2] < 60, bg)
    check('the title is drawn where the render puts it', tt[0] > 200 && tt[1] < 60 && tt[2] < 60, tt)
    const s2 = path.join(dir, 'still01.png')
    still(['-ss', '0.5', '-i', a, '-ss', '0.5', '-i', b, '-filter_complex', E.stillGraph({ split: { labelStyle: 'bright' } })], s2)
    const top = at(s2, 540, 300), bot = at(s2, 540, 1600)
    check('a split screen still: one clip above, the other below', top[2] > 150 && top[0] < 60 && Math.abs(bot[0] - bot[2]) < 20 && bot[0] > 80, [top, bot])
    // A second file filmed square: the join pads it into the first file's frame, and so does its still.
    const sq = path.join(dir, 'sq.mp4')
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=green:s=1080x1080:r=30:d=3', '-pix_fmt', 'yuv420p', '-y', sq])
    const pf = E.partFrame(mixed, 4.5)
    const s3 = path.join(dir, 'square.png')
    still(['-ss', String(pf.at), '-i', sq, '-filter_complex', E.stillGraph({ pre: pf.pre })], s3)
    const edge = at(s3, 540, 200), mid = at(s3, 540, 960)
    check('a still from a file the join makes again shows it as the join does: padded, never stretched', pf.i === 1 && edge[0] < 30 && edge[1] < 30 && edge[2] < 30 && mid[1] > 100 && mid[0] < 60, [pf, edge, mid])
    const sheet = path.join(dir, 'sheet.jpg')
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...E.stillsSheetArgs(path.join(dir, 'still%02d.png'), 2, sheet)])
    const sp = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', sheet])).streams[0]
    check('the two stills tiled into one sheet', sp.width >= 720 && sp.width < 760 && sp.height >= 640, sp)
  } catch (e) {
    fails.push(`ffmpeg run: ${String(e && e.message).slice(0, 400)}`)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
} else console.log('test-stills: ffmpeg not here, the picture checks were skipped')

// ── A take in several files: the still matches the joined video, whichever
// way the render's join goes (join-takes joinFiles). Files that match are
// joined as they are; when that join fails its check, or the files do not
// match, each is made again inside the first file's frame. A file's
// signature holds its width, height and rotation, so files that match all
// have the first file's frame, and being made again inside it adds no
// padding: the picture is the same either way. Proven here on the real join.
const JT = fs.readFileSync(path.join(__dirname, 'join-takes.js'), 'utf8')
check('files that match share the first file’s width, height and rotation', /sig: \[v\.codec_name, w, h, turn,/.test(JT))
check('a file made again inside a frame of its own size is never padded', [[1080, 1920], [2160, 3840], [720, 1280], [1920, 1080], [3840, 2160], [1080, 1350], [1242, 2208]].every(([w, h]) => { const r = E.remakeSize(w, h); const sw = Math.min(r.w, Math.round(r.h * w / h)), sh = Math.min(r.h, Math.round(r.w * h / w)); return Math.abs(r.w - sw) <= 2 && Math.abs(r.h - sh) <= 2 }))

async function joinedMatches() {
  if (!ok) return
  const { joinFiles, ffprobeInfo } = require('./join-takes')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stills-join-'))
  // Small frames, the fastest setting, one thread: the build machine runs this beside other checks
  // (a heavy encode there can run the build out of memory). The geometry scales with the frame.
  const mk = (name, color, fps) => { const f = path.join(dir, name); execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=${color}:s=270x480:r=${fps}:d=2`, '-f', 'lavfi', '-i', 'sine=f=440:d=2', '-vf', 'drawbox=x=25:y=75:w=60:h=60:color=white:t=fill', '-c:v', 'libx264', '-preset', 'ultrafast', '-threads', '1', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-y', f]); return f }
  const px = (args, x, y, pre = '') => [...execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args, '-vf', `${pre ? `${pre},` : ''}scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,crop=1:1:${x}:${y}`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])]
  const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 24)
  try {
    for (const [label, fpsB] of [['joined as they are', 30], ['made again first', 25]]) {
      const files = [mk(`a-${fpsB}.mp4`, 'blue', 30), mk(`b-${fpsB}.mp4`, 'red', fpsB)]
      const infos = await Promise.all(files.map((f) => ffprobeInfo(f)))
      const shape = E.takeShape(infos)
      // The stills, from each file as the stills read them, before the files are joined.
      const spots = [[1, 220, 420], [1, 700, 1200], [3, 220, 420], [3, 700, 1200], [2.1, 700, 1200]]
      const fromStill = spots.map(([t, x, y]) => { const pf = E.partFrame(shape, t); return px(['-ss', String(pf.at), '-i', files[pf.i]], x, y, pf.pre) })
      // joinFiles removes the files it joins: it joins copies, so the stills can read the originals again.
      const copies = files.map((f) => { const c = f.replace(/\.mp4$/, '-copy.mp4'); fs.copyFileSync(f, c); return c })
      const joined = await joinFiles({ files: copies, dir, name: `take-${fpsB}`, what: 'take', threads: '1' })
      check(`the test takes go the way they are meant to (${label})`, joined.remade === (fpsB !== 30), joined.remade)
      const fromVideo = spots.map(([t, x, y]) => px(['-ss', String(t), '-i', joined.file], x, y))
      check(`a still from a take in two files is the joined video’s frame (${label}): the box, the colour, the file`, spots.every((_, k) => near(fromStill[k], fromVideo[k])), { fromStill, fromVideo })
      // THE EDGE CASE: files that match, whose join as they are fails its
      // check, are made again by the render while the stills read them as
      // they are. Stills read as they are, against the take made again.
      if (joined.remade) {
        const asIs = spots.map(([t, x, y]) => { const pf = E.partFrame({ ...shape, size: null }, t); return px(['-ss', String(pf.at), '-i', files[pf.i]], x, y) })
        check('a still read as the files are is the frame of the take made again: nothing moves, nothing is padded', spots.every((_, k) => near(asIs[k], fromVideo[k])), { asIs, fromVideo })
      }
    }
  } catch (e) {
    fails.push(`join run: ${String(e && e.message).slice(0, 400)}`)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
}

joinedMatches().then(() => {
  if (fails.length) { console.error(`test-stills: ${fails.length} failed\n  ${fails.join('\n  ')}`); process.exit(1) }
  console.log('test-stills: each still is the frame the render will show, titles where the render puts them, captions on top')
})
