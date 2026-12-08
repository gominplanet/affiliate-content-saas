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
// timed to Seb's own voice (ElevenLabs "Seb", eleven_v4), its words timed by
// ElevenLabs' transcriber (Scribe). The picture starts 0.5 s before the voice
// (OFF in video.html).
//
// THE LONGER CUT (2026-12-08, Seb: "make the main tour 90 seconds or even a
// little longer.. some features are not yet mentioned"). The first take
// (voice.mp3, 64.03 s, voiced once on 2026-12-07) is kept word for word; five
// lines were voiced in one approved generation (voice-adds.mp3, 25.97 s, take
// 1 of the call's 2; take 2 unused; the Instagram line Seb dropped was never
// voiced in it) and splice.cjs puts each into the middle of one of the first
// take's pauses (splice.json: cut, segment, 0.5 s of silence either side of
// the speech, -0.7 dB to match the first take's -18.8 LUFS), as lossless WAV,
// so the first take's samples reach the mix unchanged. Where each landed
// (spliced voice clock, video clock 0.5 s later), and what it added:
//   A partner campaigns   15.49 (15.99 in the video), 5.503 s
//   B ads and banners     44.33 (44.83), 3.916 s
//   D Meta Hub            52.01 (52.51), 6.905 s
//   E sale alerts         63.71 (64.21), 5.260 s
//   F the Video Builder   72.87 (73.37), 12.171 s    33.755 s in all
// THE OVERLAYS LINE (2026-12-08, Seb: "add overlays to sales tour"; "Pick a
// look, and it adds titles, an arrow at your product and a flashing call to
// action.") was voiced on its own (voice-overlays.mp3, take 1 of the call's 2,
// eleven_v4, the same voice) and goes in F's own pause, 0.437 s after the
// Video Builder's line, at +0.5 dB (it came in at -19.3 LUFS, the first take
// is -18.8): F's second segment, so F grew from 6.334 to 12.171 s and nothing
// before it moved. Its scene (sG) draws the overlays with MVP's own look kit
// (ingest-service/kit/kit.js, MVPKit.frame), the file the video server draws
// members' videos with.
// Thirteen scenes, each starting on its first words (video clock): the ten jobs
// 0.0, find (and the partner campaigns) 8.30, film once 21.74, drop 30.06,
// blog and socials 39.10, Meta Hub 52.66, Passport 59.42, sale alerts 64.32,
// TRYBE 69.48, the Video Builder 73.58, its overlays 79.53, MVP Pro 85.72,
// the last card 96.80. The last word ends at 98.34, then 3.42 s of music on
// the last card: END is 101.76 s. The poster is the last card at 101.14 s
// (POSTER): "Start your free week", MVP Pro, 7 days free, no caption on it.
// (95.92 s with its poster at 95.3 s before the overlays line; the first cut,
// 2026-12-07, was 68.0 s with its poster at 67.4 s.)
//
// To make it again (Playwright from the machine, not the app):
//   NODE_PATH=$(npm root -g) node scripts/mvp-tour/stills.cjs wide <outDir> 8.1,21.2   (stills to check a change)
//   NODE_PATH=$(npm root -g) node scripts/mvp-tour/render.cjs wide <outDir>            (and tall)
// which renders the picture (30 fps) to <outDir>/silent-<shape>.mp4, splices
// the voice into <outDir>/voice-full-<shape>.wav (splice.cjs), mixes the
// sound into <outDir>/mvp-tour-<shape>.mp4 and takes the poster
// <outDir>/mvp-tour-<shape>.jpg; copy those two into public/videos.
//
// The sound, exactly as the TRYBE tour's: the spliced voice 0.5 s in; the
// music bed scripts/trybe-tour/music.mp3 (vidIQ, royalty-free, read only,
// 119.25 s, so it outlasts the tour with no loop) at -17 dB, ducked under the
// voice (sidechaincompress threshold 0.05, ratio 3), faded in 1.2 s and out
// 3 s (from END - 3); the mix at -16 LUFS (loudnorm, two passes), 48 kHz
// stereo. The filter, with END = 101.76:
//   [1:a]aformat=sample_rates=44100:channel_layouts=stereo,adelay=500|500,apad,atrim=0:101.76,asplit=2[vk][vs];
//   [2:a]aformat=sample_rates=44100:channel_layouts=stereo,atrim=0:101.76,asetpts=PTS-STARTPTS,volume=-17dB,
//        afade=t=in:st=0:d=1.2,afade=t=out:st=98.76:d=3[m];
//   [m][vk]sidechaincompress=threshold=0.05:ratio=3[md];
//   [vs][md]amix=inputs=2:duration=first,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[a]
// then: -map 0:v -map "[a]" -c:v libx264 -preset slow -crf 23 -pix_fmt yuv420p
//   -c:a aac -b:a 128k -t 101.76 -movflags +faststart
// The poster: ffmpeg -ss 101.14 -i <outDir>/mvp-tour-<shape>.mp4 -frames:v 1 -q:v 3 <outDir>/mvp-tour-<shape>.jpg

const { chromium } = require('playwright')
const { spawn, spawnSync } = require('child_process')
const path = require('path')
const os = require('os')
const shape = process.argv[2] === 'tall' ? 'tall' : 'wide'
const out = process.argv[3] || os.tmpdir()
const FPS = 30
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

  // The voice: the first take with the added lines spliced in (lossless).
  const VOICE = path.join(out, `voice-full-${shape}.wav`)
  const sp = spawnSync('node', [path.join(__dirname, 'splice.cjs'), path.join(__dirname, 'splice.json'), VOICE], { encoding: 'utf8' })
  if (sp.status !== 0) { console.error(sp.stderr); throw new Error('splice failed') }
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
