// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TRYBE MVP+ LOGO AS PNGs, from the SVGs scripts/brand/trybe-mvp-logo.cjs
// writes: the wordmark for light and dark backgrounds, the gold badge alone,
// and the app icon at the sizes app stores and phones ask for. Transparent
// backgrounds, except the app icon (full bleed navy).
//
//   NODE_PATH=$(npm root -g) node scripts/brand/trybe-mvp-logo-png.cjs
const { chromium } = require('playwright')
const fs = require('fs')
const path = require('path')
const dir = path.join(__dirname, '..', '..', 'public/brand/trybe-mvp-plus')
const JOBS = [
  ['wordmark.svg', 'wordmark-1600.png', 1600], ['wordmark-white.svg', 'wordmark-white-1600.png', 1600],
  ['mark.svg', 'mark-512.png', 512], ['mark.svg', 'mark-64.png', 64],
  ['app-icon.svg', 'app-icon-1024.png', 1024], ['app-icon.svg', 'app-icon-512.png', 512], ['app-icon.svg', 'app-icon-180.png', 180],
]
;(async () => {
  const browser = await chromium.launch()
  for (const [src, dst, w] of JOBS) {
    const svg = fs.readFileSync(path.join(dir, src), 'utf8')
    const [, vw, vh] = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)
    const h = Math.round((w * Number(vh)) / Number(vw))
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 })
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${w}" height="${h}" `)}</body></html>`)
    await page.screenshot({ path: path.join(dir, dst), omitBackground: true })
    await page.close()
  }
  await browser.close()
  console.log(`TRYBE MVP+ logo PNGs: ${JOBS.map((j) => j[1]).join(', ')}`)
})()
