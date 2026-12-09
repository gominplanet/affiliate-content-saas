// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE LOOK KIT PREVIEW REEL (scripts/look-kit/kit.html): every piece named at
// the top while it plays, the approval step the kit asks for before a piece
// reaches members. Drawn from the time alone (window.render(t)).
//
//   node scripts/look-kit/render.cjs <outDir>                 the reel, look-kit-reel.mp4
//   node scripts/look-kit/render.cjs <outDir> 1.2,4.4,10.5    stills at those seconds
//   REEL=overlays node scripts/look-kit/render.cjs <outDir>   the overlays reel, overlay-reel.mp4 (arrows, flashing CTAs, reactions)
//   REEL=packs node scripts/look-kit/render.cjs <outDir>      the event packs reel, pack-reel.mp4 (after npx tsx scripts/look-kit/pack-reel.ts)
// Playwright comes from the machine (NODE_PATH=$(npm root -g)), not the app.

const { chromium } = require('playwright')
const { spawn } = require('child_process')
const path = require('path')
const os = require('os')
const out = process.argv[2] || os.tmpdir()
const stills = process.argv[3] ? process.argv[3].split(',').map(Number) : null
const FPS = 30
const reel = process.env.REEL === 'overlays' ? 'overlays' : process.env.REEL === 'packs' ? 'packs' : null
;(async () => {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 })
  await page.goto('file://' + path.join(__dirname, 'kit.html') + (reel ? `?reel=${reel}` : ''))
  await page.evaluate(() => window.ready)
  if (stills) {
    for (const t of stills) {
      await page.evaluate((x) => window.render(x), t)
      await page.screenshot({ path: path.join(out, `kit-${String(t).replace('.', '_')}.png`) })
    }
    await browser.close()
    return
  }
  const end = await page.evaluate(() => window.END)
  const n = Math.round(end * FPS)
  const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(out, reel === 'packs' ? 'pack-reel.mp4' : reel ? 'overlay-reel.mp4' : 'look-kit-reel.mp4')], { stdio: ['pipe', 'inherit', 'inherit'] })
  for (let i = 0; i < n; i++) {
    await page.evaluate((x) => window.render(x), i / FPS)
    const buf = await page.screenshot({ type: 'jpeg', quality: 92 })
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r))
    if (i % 300 === 0) console.log(`frame ${i} of ${n}`)
  }
  ff.stdin.end()
  await new Promise((r) => ff.on('close', r))
  await browser.close()
})()
