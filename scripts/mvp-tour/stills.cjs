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
const times = (process.argv[4] || '8.1,21.2,29.8,38.9,52.4,59.2,64.1,69.2,73.3,79.6,90.7,95.3').split(',').map(Number)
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
