// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TOUR on the TRYBE sales page (app/trybe-free, checked by
// scripts/test-trybe-tour.ts). Part 1 (video.html, TRYBE MVP Free) and part 2
// (part2.html, TRYBE MVP) draw every moment from the time alone
// (window.render(t)), timed to Seb's own ElevenLabs voice ("Seb"):
// voice.mp3 and voice-part2.mp3, their words timed by ElevenLabs'
// transcriber. The picture starts 0.5 seconds before the voice (OFF).
// Part 1 was first timed to another voice; VOICE in video.html moves every
// moment onto Seb's words, so a new take only needs its caption times.
//
// To make it again:
//   node scripts/trybe-tour/stills.cjs wide <outDir> 6.5,20.5   (stills to check a change)
// TRYBE MVP Free alone (public/videos/trybe-free-tour-*):
//   node scripts/trybe-tour/render.cjs wide <outDir>            (and tall)
//   node scripts/mvp-tour/splice.cjs scripts/trybe-tour/splice-free.json <outDir>/voice-free.wav
//   ffmpeg -i <outDir>/silent-wide.mp4 -i <outDir>/voice-free.wav \
//     -filter_complex "[1:a]adelay=500|500,loudnorm=I=-16:TP=-1.5:LRA=11,apad[a]" -map 0:v -map "[a]" \
//     -c:v libx264 -preset slow -crf 23 -pix_fmt yuv420p -c:a aac -b:a 128k -shortest -movflags +faststart \
//     public/videos/trybe-free-tour-wide.mp4
//   AD WATCH AND THE NEW NAME (2026-12-17, Seb: "These videos need to be updated with the current pricing
//   and also the current features"): splice-free.json takes "TRYBE Free." (51.53 to 52.67 s of voice.mp3)
//   out and puts in "And Ad Watch finds the ads brands run with your videos, and checks they pay you
//   through your TRYBE link." and "TRYBE MVP Free." from the MVP tour's approved take
//   (../mvp-tour/voice-prices.mp3, eleven_v4, voice "Seb", take 1 of 2) at -0.9 dB (from -18.8 to
//   -19.7 LUFS, voice.mp3's own level), 0.22 s of quiet before, 0.36 s between, 0.10 s after: 6.79 s
//   longer, and the words after it are the very same samples. 66.80 s in all. The posters, as before, are
//   the scoring frame (ffmpeg -ss 19.5 -i <the mp4> -frames:v 1 -vf scale=1600:900 -q:v 3, 900:1600 upright).
// The whole tour, both plans in one voice (public/videos/trybe-free-tour-full-*):
//   node scripts/trybe-tour/render.cjs wide <outDir> 'video.html?mode=full'   (to 53.0 s)
//   node scripts/trybe-tour/render.cjs wide <outDir> part2.html               (121.51 s)
//   node scripts/trybe-tour/mix.cjs wide <outDir>    (joins, splices the voice, mixes, posters:
//                                                    trybe-free-tour-full-wide.mp4 and .jpg)
//   the sound: voice-full.mp3 0.5 s in, music.mp3 (vidIQ, royalty-free) at -17 dB, ducked
//   under the voice (sidechaincompress threshold 0.05, ratio 3), the track's first 112 s
//   crossfaded (4 s) into its 24-119 s so it outlasts the voice, faded in 1.2 s and out
//   3 s, the mix at -16 LUFS; the picture: the two parts joined with a 0.4 s fade at
//   52.5 s (xfade offset 52.5), 136.9 s in all. The third cut (2026-11-30): part 2 opens
//   on invites, the intro video, uploads and samples, and ends on the cheeky comparison
//   and one last card; voice-full.mp3 was voiced again from 52.13 s and from 110.69 s.
//   The ending again (2026-12-01, Seb): "more than our competition. Others will find
//   you brands", what MVP does, "MVP is the full package", voiced again from 110.69 s.
//   The plan line again (2026-12-03, Seb): "250 videos a month, with a script for every
//   one, plus 250 brand scripts for ideas", voiced again from 101.07 s to 110.69 s; it
//   runs 2.96 s longer, so the tour was 139.86 s.
//   The 3-day trial (2026-12-03, Seb: "the trial is now a 3-day trial with card"):
//   "Go further with TRYBE MVP Plus. Try it free for three days, then forty-five
//   dollars a month.", voiced again from 115.70 s to 119.70 s; it runs 2.25 s longer,
//   so the tour was 142.11 s (the music's fade out at 139.11, poster at 139.4 s).
//   The habits that pay on TRYBE (2026-12-07, Seb: "add it to the tour video"): the
//   eight cards of the sales page section (components/trybe/TrybeHabits.tsx) as a
//   recap before the plan line, each lit as it is named, said in one new take
//   (voice-habits.mp3, eleven_v4, word for word by the transcriber): "Here's what
//   creators who earn on TRYBE do every day, and MVP does the slow part for you. Start
//   from what already wins in the Top 100. Pick brands that pay. Ask, then follow up.
//   Know your core brands. Post every day without starting from scratch, follow each
//   brand's rules, keep up with your samples, and post one video in more places."
//   Spliced into voice-full.mp3 at 100.90 s (the quiet between "in one press." and
//   "You get 250 videos"): 0.49 s of quiet, the take's first 22.00 s at -2.8 dB (from
//   -18.5 to -21.2 LUFS, the voice around it is -21.0 to -21.3), 0.51 s of quiet, so
//   23.00 s longer and the words after it moved exactly 23.00 s. Encoded VBR (-q:a 2):
//   LAME at 128k CBR lowers the whole file about 0.45 dB. In part2.html the scene runs
//   from 49.088 s to 72.088 s of its clock (101.588 s to 124.588 s of the tour), its
//   captions on the transcriber's word times (two starts, "Ask" and "Post", on the sound
//   itself, which the transcriber put 0.2 s late), and every moment and caption after it
//   moved 23.00 s later. The tour was 165.11 s (the music's fade out at 162.11; it still
//   outlasts the voice, its bed is 203 s), poster at 162.4 s (the same settings as below
//   remade the poster before it byte for byte).
//   The overlays (2026-12-08, Seb: "add overlays to sales tour"): one finished video gets
//   its look (Story), then the Video Builder's overlays as each is named, drawn by the look
//   kit itself (ingest-service/kit/kit.js, MVPKit.frame, the file the video server draws
//   them with): an arrow at the product, the flashing call to action, a title. Said in one
//   new take (voice-overlays.mp3, eleven_v4, voice "Seb", take 1 of 2): "Pick a look, and
//   M V P adds the rest: an arrow at your product, a flashing call to action, and titles
//   that follow what you say." splice.cjs puts it into the quiet between "and music." and
//   "Every video is checked" at 96.02 s of voice-full.mp3: 0.34 s of quiet, the whole take
//   (8.32 s) at -3.6 dB (from -18.2 to -21.8 LUFS, the voice either side is -21.8 and
//   -21.7), 0.24 s of quiet, so 0.50 s and 0.53 s of quiet either side of its words (as
//   measured in the spliced voice, -50 dB) and 8.90 s longer. It writes lossless WAV and leaves voice-full.mp3 and the take as they
//   are: the words either side are the very same samples, moved exactly 8.90 s. The line
//   starts at 96.36 s of the spliced voice (44.36 s of part 2's clock, 96.86 s of the
//   video); its scene runs from 44.36 s to 53.108 s of part 2's clock, and every moment and
//   caption from 44.02 s on moved 8.90 s later. mix.cjs puts the tour together exactly as
//   above, with the spliced voice in place of voice-full.mp3. The tour is 174.01 s (the
//   music's fade out at 171.01; its bed still outlasts the voice), poster at 171.3 s
//   (ffmpeg -ss 171.3 -i <the mp4> -frames:v 1 -vf scale=1600:900 -q:v 3, 900:1600 for
//   the tall one).
//   The picture is encoded -c:v libx264 -preset slow -crf 23, the sound -c:a aac -b:a 160k.
// Playwright comes from the machine (NODE_PATH=$(npm root -g)), not the app.

const { chromium } = require('playwright')
const { spawn } = require('child_process')
const path = require('path')
const os = require('os')
const shape = process.argv[2] === 'tall' ? 'tall' : 'wide'
const out = process.argv[3] || os.tmpdir()
/** The page: video.html (TRYBE Free alone), video.html?mode=full (the whole
 *  tour's first part) or part2.html (its second part). */
const file = process.argv[4] || 'video.html'
const name = file === 'video.html' ? `silent-${shape}.mp4` : `silent-${file.replace(/\.html/, '').replace(/[^a-z0-9]+/gi, '-')}-${shape}.mp4`
const FPS = 30
;(async () => {
  const browser = await chromium.launch()
  const size = shape === 'tall' ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 }
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 })
  await page.goto('file://' + path.join(__dirname, file))
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate((s) => window.setup(s), shape)
  const end = await page.evaluate(() => window.END)
  const n = Math.round(end * FPS)
  const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', path.join(out, name)], { stdio: ['pipe', 'inherit', 'inherit'] })
  for (let i = 0; i < n; i++) {
    await page.evaluate((x) => window.render(x), i / FPS)
    const buf = await page.screenshot({ type: 'jpeg', quality: 94 })
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r))
    if (i % 300 === 0) console.log(`${shape}: frame ${i} of ${n}`)
  }
  ff.stdin.end()
  await new Promise((r) => ff.on('close', r))
  await browser.close()
  console.log(`${shape}: done, ${n} frames`)
})()
