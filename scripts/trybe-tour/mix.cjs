// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE WHOLE TOUR, PUT TOGETHER (public/videos/trybe-free-tour-full-*), once both
// parts are rendered into <outDir> by render.cjs:
//   node scripts/trybe-tour/render.cjs <shape> <outDir> 'video.html?mode=full'   (silent-video-mode-full-<shape>.mp4, 53.0 s)
//   node scripts/trybe-tour/render.cjs <shape> <outDir> part2.html               (silent-part2-<shape>.mp4, to its END)
//   node scripts/trybe-tour/mix.cjs <shape> <outDir>
// writes <outDir>/trybe-free-tour-full-<shape>.mp4 and its poster .jpg; copy both into public/videos.
//
// Exactly the recipe in render.cjs's header, written down so it runs the same
// every time: the picture is the two parts joined with a 0.4 s fade at 52.5 s
// (xfade offset 52.5); the voice is voice-full.mp3 with the lines of
// splice-full.json spliced in (../mvp-tour/splice.cjs, lossless WAV; since
// 2026-12-17 TRYBE MVP Plus at $39 without the Video Builder, and Ad Watch), 0.5 s in; the music bed is music.mp3's first
// 112 s crossfaded (4 s) into its 24 s to its end (203 s, so it outlasts the
// voice), at -17 dB, ducked under the voice (sidechaincompress threshold 0.05,
// ratio 3), faded in 1.2 s and out 3 s before the end; the mix at -16 LUFS
// (loudnorm, measured first, then linear), 48 kHz stereo. Picture -c:v libx264
// -preset slow -crf 23, sound -c:a aac -b:a 160k. The poster is the frame 2.71 s
// before the end, 1600x900 (900x1600 upright), -q:v 3.

const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const shape = process.argv[2] === 'tall' ? 'tall' : 'wide'
const out = process.argv[3]
if (!out) { console.error('usage: node scripts/trybe-tour/mix.cjs <wide|tall> <outDir>'); process.exit(1) }
const FPS = 30, JOIN_AT = 52.5, FADE = 0.4

function ffmpeg(args) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-y', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) { console.error(r.stderr.slice(-3000)); throw new Error('ffmpeg failed') }
  return r.stderr
}

// The tour's length from part 2's own END: the music fades out 3 s before it.
const part2 = fs.readFileSync(path.join(__dirname, 'part2.html'), 'utf8')
const END = Number((part2.match(/const END = (\d+(?:\.\d+)?)/) || [])[1])
if (!END) throw new Error('no END in part2.html')
const total = Math.round((JOIN_AT + END) * 1000) / 1000
const frames = Math.round(END * FPS) // part 2's frames, as render.cjs draws them
const length = JOIN_AT + frames / FPS // the file's length: part 1 to the join, then part 2

const p1 = path.join(out, `silent-video-mode-full-${shape}.mp4`)
const p2 = path.join(out, `silent-part2-${shape}.mp4`)
for (const f of [p1, p2]) if (!fs.existsSync(f)) throw new Error(`render it first: ${f}`)
const VOICE = path.join(out, 'voice-full-spliced.wav')
const sp = spawnSync('node', [path.join(__dirname, '..', 'mvp-tour', 'splice.cjs'), path.join(__dirname, 'splice-full.json'), VOICE], { encoding: 'utf8' })
if (sp.status !== 0) { console.error(sp.stderr); throw new Error('splice failed') }
console.log(sp.stdout.trim())

const sound = (norm) => [
  `[2:a]aformat=sample_rates=44100:channel_layouts=stereo,adelay=500|500,apad,atrim=0:${total},asplit=2[vk][vs]`,
  `[3:a]aformat=sample_rates=44100:channel_layouts=stereo,asplit=2[m1][m2]`,
  `[m1]atrim=0:112,asetpts=PTS-STARTPTS[ma]`,
  `[m2]atrim=start=24,asetpts=PTS-STARTPTS[mb]`,
  `[ma][mb]acrossfade=d=4[bed]`,
  `[bed]atrim=0:${total},asetpts=PTS-STARTPTS,volume=-17dB,afade=t=in:st=0:d=1.2,afade=t=out:st=${Math.round((total - 3) * 1000) / 1000}:d=3[m]`,
  `[m][vk]sidechaincompress=threshold=0.05:ratio=3[md]`,
  `[vs][md]amix=inputs=2:duration=first,${norm},aresample=48000[a]`,
].join(';')
const inputs = ['-i', p1, '-i', p2, '-i', VOICE, '-i', path.join(__dirname, 'music.mp3')]
const first = ffmpeg([...inputs, '-filter_complex', sound('loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json'), '-map', '[a]', '-f', 'null', '-'])
const m = JSON.parse(first.slice(first.lastIndexOf('{'), first.lastIndexOf('}') + 1))
const norm = `loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`
const final = path.join(out, `trybe-free-tour-full-${shape}.mp4`)
ffmpeg(['-loglevel', 'error', ...inputs, '-filter_complex', `[0:v][1:v]xfade=transition=fade:duration=${FADE}:offset=${JOIN_AT},format=yuv420p[v];${sound(norm)}`,
  '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-t', String(length), '-movflags', '+faststart', final])
const poster = Math.round((total - 2.71) * 100) / 100
ffmpeg(['-loglevel', 'error', '-ss', String(poster), '-i', final, '-frames:v', '1', '-vf', shape === 'tall' ? 'scale=900:1600' : 'scale=1600:900', '-q:v', '3', path.join(out, `trybe-free-tour-full-${shape}.jpg`)])
console.log(`${shape}: ${final}, ${length} s (the tour ${total} s, music out from ${Math.round((total - 3) * 1000) / 1000} s), poster at ${poster} s, the mix measured ${m.input_i} LUFS before -16`)
