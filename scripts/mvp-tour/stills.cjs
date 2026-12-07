// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Stills of the MVP tour at chosen moments (video clock, seconds), to check a
// change to video.html before rendering every frame (render.cjs).
//   NODE_PATH=$(npm root -g) node scripts/mvp-tour/stills.cjs wide <outDir> 7.8,15.9,24.4
// With no times it takes one late moment of every scene, and the poster.

const { chromium } = require('playwright')
const path = require('path')
const os = require('os')
const shape = process.argv[2] === 'tall' ? 'tall' : 'wide'
const out = process.argv[3] || os.tmpdir()
const times = (process.argv[4] || '7.9,16.0,24.3,33.3,42.9,47.7,51.7,62.9,67.4').split(',').map(Number)
;(async () => {
  const browser = await chromium.launch()
  const size = shape === 'tall' ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 }
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 })
  await page.goto('file://' + path.join(__dirname, 'video.html'))
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate((s) => window.setup(s), shape)
  for (const t of times) {
    await page.evaluate((x) => window.render(x), t)
    const file = path.join(out, `mvp-tour-${shape}-${String(t).replace('.', '_')}.png`)
    await page.screenshot({ path: file })
    console.log(file)
  }
  await browser.close()
})()
