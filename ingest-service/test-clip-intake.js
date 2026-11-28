// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// FOOTAGE INTAKE (clip-intake.js). A made-up phone clip: two seconds of a
// still camera, two of the camera panning, then a new scene where only a
// shape in the middle moves (hands, camera still). The clip is made ready
// (1080x1920, 30 fps, a keyframe every 10 frames, no B-frames, no sound) and
// indexed: the pan is shake, the moving middle is hands only, the colour
// change is a scene cut.

const { execFileSync, spawnSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const C = require('./clip-intake')

const fails = []
const check = (name, ok, detail) => { if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const near = (a, b, tol) => Math.abs(a - b) <= tol

// ── Pure ──────────────────────────────────────────────────────────────────────
{
  const args = C.intakeArgs('in.mov', 'out.mp4', 'zscale=x')
  const vf = args[args.indexOf('-vf') + 1]
  check('made ready: normal colour first, upright 1080x1920, 30 fps', vf.startsWith('zscale=x,') && /scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30/.test(vf))
  check('a keyframe every 10 frames, no B-frames, no sound', args.join(' ').includes('-g 10 -keyint_min 10 -bf 0') && args.includes('-an'))
  check('scene cuts read from the log', C.sceneTimes('n:0 pts_time:0.0 x\nn:1 pts_time:4.033 y').join() === '4.03')
  check('stretches: gaps under 0.2 s bridged, anything under 0.3 s dropped', JSON.stringify(C.stretches([false, true, true, true, false, true, true, true, true, false, false, false, true, false], 10)) === JSON.stringify([[0.1, 0.9]]), C.stretches([false, true, true, true, false, true, true, true, true, false, false, false, true, false], 10))
  const flat = Buffer.alloc(C.W * C.H, 100)
  const mid = Buffer.from(flat); for (let y = 40; y < 88; y++) for (let x = 24; x < 48; x++) mid[y * C.W + x] = 250
  const m = C.frameMotion(flat, mid)
  check('a change in the middle only is not the camera moving', m.edge === 0 && m.mid > C.HANDS_MAD, m)
}

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
async function real() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-test-'))
  try {
    const src = path.join(dir, 'clip.mp4')
    const graph = [
      'color=c=0x336699:s=1080x1920:d=2:r=30,drawgrid=w=120:h=120:t=8:c=white[a]',
      "color=c=0x336699:s=1600x1920:d=2:r=30,drawgrid=w=120:h=120:t=8:c=white,crop=1080:1920:x='t*250':y=0[b]",
      'color=c=0x202020:s=400x400:d=2:r=30[box]',
      'color=c=0xF0E0C0:s=1080x1920:d=2:r=30[bg]',
      "[bg][box]overlay=x='340+150*sin(t*6)':y=760[c]",
      '[a][b][c]concat=n=3:v=1:a=0[v]',
    ].join(';')
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-filter_complex', graph, '-map', '[v]', '-c:v', 'libx264', '-preset', 'ultrafast', '-y', src])
    const out = path.join(dir, 'ready.mp4')
    const r = await C.intakeClip({ src, out, hdr: null })
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,has_b_frames', '-of', 'json', out]).toString())
    const v = probe.streams.find((x) => x.codec_type === 'video')
    check('the ready clip: H.264, 1080x1920, 30 fps, no B-frames, no sound', v && v.codec_name === 'h264' && v.width === 1080 && v.height === 1920 && v.r_frame_rate === '30/1' && Number(v.has_b_frames) === 0 && !probe.streams.some((x) => x.codec_type === 'audio'), probe.streams)
    const keys = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-skip_frame', 'nokey', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', out]).toString().trim().split('\n').filter(Boolean).length
    check('a keyframe every 10 frames', keys >= 17 && keys <= 19, keys)
    check('its length', near(r.seconds, 6, 0.15), r.seconds)
    check('the colour change is a scene cut', r.scenes.some((t) => near(t, 4, 0.1)), r.scenes)
    check('the pan is shake', r.shaky.some(([a, b]) => a <= 2.3 && b >= 3.7) && !r.shaky.some(([a, b]) => a < 1.8 && b > 0.2), r.shaky)
    check('a still camera with only the middle moving is hands only, not shake', r.handsOnly.some(([a, b]) => a <= 4.4 && b >= 5.6) && !r.shaky.some(([a, b]) => b > 4.3), [r.handsOnly, r.shaky])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
}

const SV = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8')
check('the video server makes each clip ready, indexes it and sends stills', /app\.post\('\/clip-intake'/.test(SV) && /CI\.intakeClip\(\{ src, out, hdr: hdrChain\(info\.transfer\) \}\)/.test(SV) && /scale=320:-2/.test(SV.slice(SV.indexOf("app.post('/clip-intake'"))))
check('the video server ships clip-intake.js', /clip-intake\.js/.test(fs.readFileSync(path.join(__dirname, 'Dockerfile'), 'utf8')))

;(async () => {
  if (hasFfmpeg) await real().catch((e) => fails.push(`real ffmpeg run: ${e.message}`))
  else console.log('   (ffmpeg not installed here: the real intake is skipped)')
  if (fails.length) {
    console.error(`test-clip-intake: ${fails.length} failed`)
    for (const f of fails) console.error(`  ✗ ${f}`)
    process.exit(1)
  }
  console.log('test-clip-intake: each clip made ready once (1080x1920, 30 fps, keyframe every 10, no B-frames), its scene cuts, shake and hands-only stretches found')
})()
