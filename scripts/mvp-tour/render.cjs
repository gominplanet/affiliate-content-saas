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
// so the first take's samples reach the mix unchanged.
// THE OVERLAYS LINE (2026-12-08, Seb: "add overlays to sales tour") was voiced on
// its own (voice-overlays.mp3, take 1 of the call's 2, eleven_v4, the same voice)
// and followed the Video Builder's line (insert F) until both came out, below.
//
// THE SHORTER CUT (2026-12-16, Seb: "change all of the sales copy, the sales video
// and everything to take out the video editing portion of it", then "What I want
// to take out is people uploading clips for video editing"). Video editing is
// switched off (lib/video-editing), so the tour no longer says or shows it:
// insert F (the Video Builder's line and the overlays line) and their two scenes
// are gone, and splice.json's removes takes the Review Editor's sentence ("Hand
// MVP your take and your B-roll, and the Review Editor cuts a finished video,
// with titles, captions and your logo.") out of the first take, 16.83 to 23.81 on
// its clock, cut inside the pauses either side, so "Film it once." meets "Then
// drop it in." across one 0.34 s pause. "And cuts Shorts and Reels from it" stays:
// that is Clip Factory, which is not editing. No new words were voiced. Where each
// added line now lands (spliced voice clock, video clock 0.5 s later), and the cut:
//   A partner campaigns   15.49 (15.99 in the video), 5.503 s
//   the cut               22.33 (22.83), 6.980 s taken out
//   B ads and banners     37.35 (37.85), 3.916 s
//   D Meta Hub            45.03 (45.53), 6.905 s
//   E sale alerts         56.73 (57.23), 5.260 s     21.584 s added in all
// Ten scenes, each starting on its first words (video clock): the ten jobs 0.0
// (Brand deals in place of Edit), find (and the partner campaigns) 8.30, film
// once and drop 21.74, blog and socials 32.12, Meta Hub 45.68, Passport 52.44,
// sale alerts 57.34, TRYBE 62.50, MVP Pro 66.56, the last card 77.64. The last
// word ends at 79.18, then 3.42 s of music on the last card: END is 82.6 s. The
// poster is the last card at 81.98 s (POSTER): "Start your free week", MVP Pro,
// 7 days free, no caption on it. (101.76 s with its poster at 101.14 s from
// 2026-12-08 to 2026-12-16; 95.92 s before the overlays line; the first cut,
// 2026-12-07, was 68.0 s with its poster at 67.4 s.)
//
// THE PRICE ENDING (2026-12-17, Seb: "These videos need to be updated with the current pricing and also the
// current features that have been updated and removed"). The March 15 rise was cancelled and Pro is $99
// (lib/price-schedule), and Pro writes 20 new posts a month. Two lines were voiced in one approved generation
// with seven for the TRYBE tour (voice-prices.mp3, eleven_v4, voice "Seb", take 1 of the call's 2; it is at the
// first take's own -18.8 LUFS, so 0 dB): "Your videos also become blog posts in your real voice, on a site you
// own, built to rank." in place of "Every video also becomes a blog post ..." (32.87 to 38.83 of the first take
// taken out, the new line at the front of insert B, 0.29 s before "Your blog can earn from ads"), and "MVP Pro
// is $99 a month, and the monthly plan starts with 7 days free." in place of the $199 ending and the March 15
// lock (51.29 to 62.34 taken out, insert P), so "TRYBE MVP Free costs nothing." meets it and it meets "Start
// your free week today." across half second pauses. B starts at 31.39 of the spliced voice (31.89 in the
// video), 10.063 s; P at 66.08 (66.58), 5.60 s. The last word ends at 73.92 of the video; END is 77.34, the
// poster the last card at 76.72. (Until then, as below.)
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
// stereo. The filter, with END = 77.34:
//   [1:a]aformat=sample_rates=44100:channel_layouts=stereo,adelay=500|500,apad,atrim=0:77.34,asplit=2[vk][vs];
//   [2:a]aformat=sample_rates=44100:channel_layouts=stereo,atrim=0:77.34,asetpts=PTS-STARTPTS,volume=-17dB,
//        afade=t=in:st=0:d=1.2,afade=t=out:st=74.34:d=3[m];
//   [m][vk]sidechaincompress=threshold=0.05:ratio=3[md];
//   [vs][md]amix=inputs=2:duration=first,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[a]
// then: -map 0:v -map "[a]" -c:v libx264 -preset slow -crf 23 -pix_fmt yuv420p
//   -c:a aac -b:a 128k -t 77.34 -movflags +faststart
// The poster: ffmpeg -ss 76.72 -i <outDir>/mvp-tour-<shape>.mp4 -frames:v 1 -q:v 3 <outDir>/mvp-tour-<shape>.jpg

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
