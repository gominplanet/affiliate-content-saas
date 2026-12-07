// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE MVP TOUR in the hero of mvpaffiliate.io (Seb, 2026-12-07: "build a new
// video similar to the one created for MVP Trybe.. mention all of the mvp
// features, the benefits and value they have for creators"; about 90
// seconds, in his ElevenLabs voice, with the price lock before March 15, the
// 7 free days and TRYBE MVP Free costing nothing). Checked by
// scripts/test-mvp-tour.ts.
//
// Made the way the TRYBE tour is (scripts/trybe-tour/render.cjs):
// video.html draws every moment from the time alone (window.render(t)),
// timed to voice.mp3, Seb's own voice (ElevenLabs "Seb", eleven_v4, voiced
// once, 64.03 s), its words timed by ElevenLabs' transcriber (Scribe). The
// picture starts 0.5 s before the voice (OFF in video.html). Nine scenes, one
// per job, each starting on its first words (video clock): the ten jobs 0.0,
// find 8.30, film once 16.24, drop 24.56, blog and socials 33.60, Passport
// 43.10, TRYBE 47.90, MVP Pro 51.96, the last card 63.04. The last word ends
// at 64.58, then 3.42 s of music on the last card: END is 68.0 s. The poster
// is the last card at 67.4 s (POSTER): "Start your free week", MVP Pro, 7
// days free, no caption on it.
//
// To make it again (Playwright from the machine, not the app):
//   NODE_PATH=$(npm root -g) node scripts/mvp-tour/stills.cjs wide <outDir> 8.1,16.0   (stills to check a change)
//   NODE_PATH=$(npm root -g) node scripts/mvp-tour/render.cjs wide <outDir>            (and tall)
// which renders the picture (30 fps) to <outDir>/silent-<shape>.mp4, mixes
// the sound into <outDir>/mvp-tour-<shape>.mp4 and takes the poster
// <outDir>/mvp-tour-<shape>.jpg; copy those two into public/videos.
//
// The sound, exactly as the TRYBE tour's: voice.mp3 0.5 s in; the music bed
// scripts/trybe-tour/music.mp3 (vidIQ, royalty-free, read only) at -17 dB,
// ducked under the voice (sidechaincompress threshold 0.05, ratio 3), faded
// in 1.2 s and out 3 s (from END - 3); the mix at -16 LUFS (loudnorm, two
// passes), 48 kHz stereo. The filter, with END = 68.0:
//   [1:a]aformat=sample_rates=44100:channel_layouts=stereo,adelay=500|500,apad,atrim=0:68,asplit=2[vk][vs];
//   [2:a]aformat=sample_rates=44100:channel_layouts=stereo,atrim=0:68,asetpts=PTS-STARTPTS,volume=-17dB,
//        afade=t=in:st=0:d=1.2,afade=t=out:st=65:d=3[m];
//   [m][vk]sidechaincompress=threshold=0.05:ratio=3[md];
//   [vs][md]amix=inputs=2:duration=first,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[a]
// then: -map 0:v -map "[a]" -c:v libx264 -preset slow -crf 23 -pix_fmt yuv420p
//   -c:a aac -b:a 128k -t 68 -movflags +faststart
// The poster: ffmpeg -ss 67.4 -i <outDir>/mvp-tour-<shape>.mp4 -frames:v 1 -q:v 3 <outDir>/mvp-tour-<shape>.jpg

const { chromium } = require('playwright')
const { spawn, spawnSync } = require('child_process')
const path = require('path')
const os = require('os')
const shape = process.argv[2] === 'tall' ? 'tall' : 'wide'
const out = process.argv[3] || os.tmpdir()
const FPS = 30
const VOICE = path.join(__dirname, 'voice.mp3')
const MUSIC = path.join(__dirname, '..', 'trybe-tour', 'music.mp3')

function ffmpeg(args) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-y', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) { console.error(r.stderr.slice(-3000)); throw new Error('ffmpeg failed') }
  return r.stderr
}

function soundFilter(end, norm) {
  return [
    `[1:a]aformat=sample_rates=44100:channel_layouts=stereo,adelay=500|500,apad,atrim=0:${end},asplit=2[vk][vs]`,
    `[2:a]aformat=sample_rates=44100:channel_layouts=stereo,atrim=0:${end},asetpts=PTS-STARTPTS,volume=-17dB,afade=t=in:st=0:d=1.2,afade=t=out:st=${end - 3}:d=3[m]`,
    `[m][vk]sidechaincompress=threshold=0.05:ratio=3[md]`,
    `[vs][md]amix=inputs=2:duration=first,${norm},aresample=48000[a]`,
  ].join(';')
}

;(async () => {
  const browser = await chromium.launch()
  const size = shape === 'tall' ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 }
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 })
  await page.goto('file://' + path.join(__dirname, 'video.html'))
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate((s) => window.setup(s), shape)
  const end = await page.evaluate(() => window.END)
  const poster = await page.evaluate(() => window.POSTER)
  const n = Math.round(end * FPS)
  const silent = path.join(out, `silent-${shape}.mp4`)
  const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', silent], { stdio: ['pipe', 'inherit', 'inherit'] })
  for (let i = 0; i < n; i++) {
    await page.evaluate((x) => window.render(x), i / FPS)
    const buf = await page.screenshot({ type: 'jpeg', quality: 94 })
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r))
    if (i % 300 === 0) console.log(`${shape}: frame ${i} of ${n}`)
  }
  ff.stdin.end()
  await new Promise((r) => ff.on('close', r))
  await browser.close()
  console.log(`${shape}: picture done, ${n} frames`)

  // The sound: measure the mix, then make it -16 LUFS in a second pass.
  const inputs = ['-i', silent, '-i', VOICE, '-i', MUSIC]
  const first = ffmpeg([...inputs, '-filter_complex', soundFilter(end, 'loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json'), '-map', '[a]', '-f', 'null', '-'])
  const m = JSON.parse(first.slice(first.lastIndexOf('{'), first.lastIndexOf('}') + 1))
  const norm = `loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`
  const final = path.join(out, `mvp-tour-${shape}.mp4`)
  ffmpeg(['-loglevel', 'error', ...inputs, '-filter_complex', soundFilter(end, norm), '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-t', String(end), '-movflags', '+faststart', final])
  ffmpeg(['-loglevel', 'error', '-ss', String(poster), '-i', final, '-frames:v', '1', '-q:v', '3', path.join(out, `mvp-tour-${shape}.jpg`)])
  console.log(`${shape}: ${final} and its poster at ${poster} s`)
})()
