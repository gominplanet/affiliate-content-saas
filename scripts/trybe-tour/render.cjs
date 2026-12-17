// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TOUR on the TRYBE sales page (app/trybe-free, checked by
// scripts/test-trybe-tour.ts). Part 1 (video.html, TRYBE MVP Free) and part 2
// (part2.html, TRYBE MVP Plus) draw every moment from the time alone
// (window.render(t)), timed to Seb's own ElevenLabs voice ("Seb"):
// voice.mp3 and voice-full.mp3 (with the lines of splice-free.json and
// splice-full.json spliced in), their words timed by ElevenLabs' transcriber. The picture starts 0.5 seconds before the voice (OFF).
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
//   node scripts/trybe-tour/render.cjs wide <outDir> part2.html               (82.914 s)
//   node scripts/trybe-tour/mix.cjs wide <outDir>    (joins, splices the voice, mixes, posters:
//                                                    trybe-free-tour-full-wide.mp4 and .jpg)
//   the sound: voice-full.mp3 with the lines of splice-full.json spliced in (by
//   ../mvp-tour/splice.cjs, lossless WAV, so the words either side are the very same
//   samples), 0.5 s in; music.mp3 (vidIQ, royalty-free) at -17 dB, ducked under the voice
//   (sidechaincompress threshold 0.05, ratio 3), the track's first 112 s crossfaded (4 s)
//   into its 24-119 s so it outlasts the voice, faded in 1.2 s and out 3 s, the mix at
//   -16 LUFS; the picture: the two parts joined with a 0.4 s fade at 52.5 s (xfade offset
//   52.5). The tour is 135.41 s (52.5 s plus part 2's 82.914 s), the music's
//   fade out at 132.41 s, poster at 132.70 s (mix.cjs, 2.71 s before the end: ffmpeg
//   -ss 132.7 -i <the mp4> -frames:v 1 -vf scale=1600:900 -q:v 3, 900:1600 upright).
//   MADE AGAIN FOR TRYBE MVP PLUS AT $39 (2026-12-17, Seb: "These videos need to be
//   updated with the current pricing and also the current features that have been
//   updated and removed"). Until then part 2 sold the Video Builder at $45 a month or
//   $450 a year: the Video Builder's steps, its overlays drawn by the look kit, a plan
//   line of 250 videos a month and a comparison that said MVP cuts your videos. Since
//   2026-12-16 TRYBE MVP Plus is $39 a month, monthly only, 3 days free, without the
//   Video Builder, so all of that is gone. splice-full.json takes out of voice-full.mp3
//   the Video Builder and the habits' lead-in (65.52 to 101.07 s), the old plan line
//   (123.73 to 136.46 s) and the old price line and comparison (141.44 to 157.886 s),
//   and puts in four lines from the one approved take the MVP tour's price ending came
//   from (../mvp-tour/voice-prices.mp3, eleven_v4, voice "Seb", take 1 of 2), each at the
//   loudness of the voice around it:
//     W at 63.87 s, -1.3 dB: "And Ad Watch finds the ads brands run with your videos,
//       and checks they pay you through your TRYBE link." (before "All of that is free.")
//     S at 65.52 s, -0.8 dB: "And when you want MVP to write your scripts too, there's
//       TRYBE MVP Plus. Ten at a time, each with its hook, the lines to say, the B-roll to
//       film, and a call to action. It suggests replies in your voice, and reads what
//       brands tell you about how they count your sales."
//     L at 123.73 s, -0.5 dB: "You get 500 brand scripts a month, 500 brief reads, 250
//       suggested replies in your voice, and 200 requests a day."
//     T at 141.44 s, -1.2 dB: "Try it free for 3 days, then $39 a month."
//   The pauses at each join measure 0.35 to 0.75 s, as the take's own do. The spliced
//   voice is 131.922 s. part2.html was drawn again for it: Ad Watch, the hand-over (now
//   asking "Want MVP to write your scripts too?"), ten brand scripts with one open, a
//   suggested reply and MVP's read of how the brand counts your sales, the eight habits
//   (the sales page's cards as shown while video editing is off), the plan line, both
//   plans at $39 and one last card. Its clock is the spliced voice's less 52.0 s; INS in
//   part2.html is where each new line lands, worked out from the splice.
//   Earlier cuts of this tour (2026-11-30 to 2026-12-08) were 136.9 s to 174.01 s long;
//   the habits' take (voice-habits.mp3) is the one spliced into voice-full.mp3 on
//   2026-12-07 at 100.90 s.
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
