// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE LOOK KIT, DRAWN FOR REAL (kit-render.js): run where Chromium and the
// kit's fonts are (the video server's image, or a machine with Playwright and
// `sh kit/get-fonts.sh` run). Not part of the build's checks: the build has
// no Chromium. In the image:
//   docker run --rm -v "$PWD:/out" <image> node /app/test-kit-render-live.js /out
// It draws a look over a test picture, makes the video both ways (a whole
// video, and a put-together one) and leaves them in the folder given.

const { execFileSync } = require('child_process')
const path = require('path')
const KR = require('./kit-render.js')
const EF = require('./edit-filters.js')
const out = process.argv[2] || require('os').tmpdir()
const ff = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args])
;(async () => {
  const st = await KR.kitStatus()
  if (!st.ok) throw new Error(`the kit cannot be drawn here: ${st.why}`)
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=1080x1920:r=30:d=8', '-f', 'lavfi', '-i', 'sine=f=220:d=8', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', path.join(out, 'kit-src.mp4')])
  const say = (s, from, gap = 0.32) => s.split(' ').map((w, i) => ({ text: w, start: from + i * gap, end: from + i * gap + gap * 0.9 }))
  const plan = KR.cleanKitPlan({ captions: { style: 'wordbox', color: '#e4572e', words: say('I tried every serum on my shelf. This one actually works overnight.', 0.3) }, titles: [{ style: 'slam', text: 'STOP\nSCROLLING', from: 0.1, to: 3 }], cta: { variant: 'chevrons', text: 'GET LUMA', from: 5.4, to: 8.5 }, disclaimer: { text: 'Results vary.', from: 5.4 } }, 8)
  const tr = await KR.renderKitTrack({ plan, seconds: 8, dir: out })
  if (tr.frames !== 240) throw new Error(`the track has ${tr.frames} frames, not 240`)
  if (!(tr.drawn > 0 && tr.drawn < tr.frames)) throw new Error(`${tr.drawn} pictures drawn for ${tr.frames} frames: nothing was held`)
  const pix = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=pix_fmt', '-of', 'csv=p=0', tr.file]).toString().trim()
  if (pix !== 'argb') throw new Error(`the track is ${pix}, not see-through argb`)
  const built = EF.buildEditGraph({ segments: [[0, 8]], srcW: 1080, srcH: 1920, hasAudio: true, formats: ['vertical'], grade: 'teal', kit: { input: 1 } })
  require('fs').writeFileSync(path.join(out, 'kit-graph.txt'), built.graph)
  const o = built.outputs.vertical
  ff(['-i', path.join(out, 'kit-src.mp4'), '-i', tr.file, '-filter_complex_script', path.join(out, 'kit-graph.txt'), '-map', `[${o.v}]`, '-map', `[${o.a}]`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', path.join(out, 'kit-edit.mp4')])
  const pass = EF.lookPassGraph({ grade: 'film', kit: true })
  ff(['-i', path.join(out, 'kit-src.mp4'), '-i', tr.file, '-filter_complex', pass.graph, '-map', `[${pass.v}]`, '-map', '0:a?', '-c:v', 'libx264', '-c:a', 'copy', path.join(out, 'kit-assembled.mp4')])
  const stills = await KR.renderKitStills({ plan, times: [1.5, 6.5], dir: out })
  if (stills.length !== 2) throw new Error(`${stills.length} stills of 2`)
  console.log(`kit render live: Chromium ${st.chromium}, ${st.fonts} fonts, 240 frames from ${tr.drawn} pictures in ${tr.ms} ms; kit-edit.mp4 and kit-assembled.mp4 in ${out}`)
  process.exit(0)
})().catch((e) => { console.error(`kit render live: FAILED: ${e.message}`); process.exit(1) })
