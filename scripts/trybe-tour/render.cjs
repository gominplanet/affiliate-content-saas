// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TOUR on the TRYBE sales page (app/trybe-free, checked by
// scripts/test-trybe-tour.ts). Part 1 (video.html, TRYBE Free) and part 2
// (part2.html, TRYBE MVP) draw every moment from the time alone
// (window.render(t)), timed to Seb's own ElevenLabs voice ("Seb"):
// voice.mp3 and voice-part2.mp3, their words timed by ElevenLabs'
// transcriber. The picture starts 0.5 seconds before the voice (OFF).
// Part 1 was first timed to another voice; VOICE in video.html moves every
// moment onto Seb's words, so a new take only needs its caption times.
//
// To make it again:
//   node scripts/trybe-tour/stills.cjs wide <outDir> 6.5,20.5   (stills to check a change)
// TRYBE Free alone (public/videos/trybe-free-tour-*):
//   node scripts/trybe-tour/render.cjs wide <outDir>            (and tall), then voice.mp3 under it:
//   ffmpeg -i <outDir>/silent-wide.mp4 -i scripts/trybe-tour/voice.mp3 \
//     -filter_complex "[1:a]adelay=500|500,loudnorm=I=-16:TP=-1.5:LRA=11,apad[a]" -map 0:v -map "[a]" \
//     -c:v libx264 -preset slow -crf 23 -pix_fmt yuv420p -c:a aac -b:a 128k -shortest -movflags +faststart \
//     public/videos/trybe-free-tour-wide.mp4
// The whole tour, both plans in one voice (public/videos/trybe-free-tour-full-*):
//   node scripts/trybe-tour/render.cjs wide <outDir> 'video.html?mode=full'   (to 53.0 s)
//   node scripts/trybe-tour/render.cjs wide <outDir> part2.html               (89.61 s)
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
//   so the tour is 142.11 s (the music's fade out at 139.11, poster at 139.4 s).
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
