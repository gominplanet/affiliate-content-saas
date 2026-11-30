// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE ONE MINUTE TOUR on the TRYBE sales page (app/trybe-free, checked by
// scripts/test-trybe-tour.ts). video.html draws every moment of it from the
// time alone (window.render(t)), timed to voice.mp3, an ElevenLabs voiceover
// (voice: Emily E.) whose words were timed by ElevenLabs' transcriber; the
// captions in video.html (SUBS) carry those times, 0.5 seconds after the
// picture starts (OFF).
//
// To make it again:
//   node scripts/trybe-tour/stills.cjs wide <outDir> 6.5,20.5   (stills to check a change)
//   node scripts/trybe-tour/render.cjs wide <outDir>            (and tall)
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
const FPS = 30
;(async () => {
  const browser = await chromium.launch()
  const size = shape === 'tall' ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 }
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 })
  await page.goto('file://' + path.join(__dirname, 'video.html'))
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate((s) => window.setup(s), shape)
  const end = await page.evaluate(() => window.END)
  const n = Math.round(end * FPS)
  const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', path.join(out, `silent-${shape}.mp4`)], { stdio: ['pipe', 'inherit', 'inherit'] })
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
