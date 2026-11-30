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
//   node scripts/trybe-tour/render.cjs wide <outDir>            (and tall; add part2.html for part 2,
//                                                                with voice-part2.mp3 below)
//   ffmpeg -i <outDir>/silent-wide.mp4 -i scripts/trybe-tour/voice.mp3 \
//     -filter_complex "[1:a]adelay=500|500,loudnorm=I=-16:TP=-1.5:LRA=11,apad[a]" -map 0:v -map "[a]" \
//     -c:v libx264 -preset slow -crf 23 -pix_fmt yuv420p -c:a aac -b:a 128k -shortest -movflags +faststart \
//     public/videos/trybe-free-tour-wide.mp4
// Playwright comes from the machine (NODE_PATH=$(npm root -g)), not the app.

const { chromium } = require('playwright')
const { spawn } = require('child_process')
const path = require('path')
const os = require('os')
const shape = process.argv[2] === 'tall' ? 'tall' : 'wide'
const out = process.argv[3] || os.tmpdir()
/** The page: video.html (part 1) or part2.html. */
const file = process.argv[4] || 'video.html'
const name = file === 'video.html' ? `silent-${shape}.mp4` : `silent-${path.basename(file, '.html')}-${shape}.mp4`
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
