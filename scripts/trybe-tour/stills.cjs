// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Stills of the one minute tour at chosen moments, to check a change to
// video.html before rendering every frame (render.cjs).
//   node scripts/trybe-tour/stills.cjs wide <outDir> 6.5,20.5,25.5

const { chromium } = require('playwright')
const path = require('path')
const os = require('os')
const shape = process.argv[2] === 'tall' ? 'tall' : 'wide'
const out = process.argv[3] || os.tmpdir()
const file = process.argv[5] || 'video.html'
const times = (process.argv[4] || '6.5,20.5,25.5,31.5,36.0,44.5,51.5,56.0,62.5').split(',').map(Number)
;(async () => {
  const browser = await chromium.launch()
  const size = shape === 'tall' ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 }
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 })
  await page.goto('file://' + path.join(__dirname, file))
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate((s) => window.setup(s), shape)
  for (const t of times) {
    await page.evaluate((x) => window.render(x), t)
    await page.screenshot({ path: path.join(out, `${path.basename(file, '.html')}-${shape}-${String(t).replace('.', '_')}.png`) })
  }
  await browser.close()
})()
