// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// SMOOTH ZOOM (Seb, 2026-12-11: "some shots for some reason are jittery ...
// Can we make sure that the image stays smooth?"). The slow push-ins and the
// punch-ins were drawn with zoompan, which cuts its window on whole pixels: the
// picture drifted up to 3 px off its path from one frame to the next, which
// reads as jitter on a face. They are drawn with perspective now, at sub-pixel
// positions. Made with ffmpeg here: white dots on black are zoomed, and every
// dot of every frame is measured against where the zoom curve puts it.

const { execFileSync, spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const E = require('./edit-filters')

const fails = []
const check = (name, ok, detail) => { if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }

const W = 360, H = 640, SEC = 2.5, FPS = E.FPS
const DOTS = [[60, 100], [300, 90], [40, 560], [320, 600], [180, 60], [20, 320], [250, 420]]
const SRC = `color=c=black:s=${W}x${H}:r=${FPS}:d=${SEC},` + DOTS.map(([x, y]) => `drawbox=x=${x - 3}:y=${y - 3}:w=7:h=7:color=white:t=fill`).join(',') + ',format=yuv420p'

/** The frames a filter makes from the dots, grey, one byte a pixel. */
function frames(args) {
  const out = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', SRC, ...args, '-pix_fmt', 'gray', '-f', 'rawvideo', '-'], { maxBuffer: 64 * 1024 * 1024 })
  const n = Math.floor(out.length / (W * H))
  return Array.from({ length: n }, (_, k) => out.subarray(k * W * H, (k + 1) * W * H))
}

/** Where a dot is in a frame: the brightness-weighted centre of the box around where it should be. */
function centre(f, x, y) {
  const x0 = Math.max(0, Math.floor(x - 12)), x1 = Math.min(W, Math.ceil(x + 12)), y0 = Math.max(0, Math.floor(y - 12)), y1 = Math.min(H, Math.ceil(y + 12))
  let lo = 255
  for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) lo = Math.min(lo, f[j * W + i])
  let s = 0, sx = 0, sy = 0
  for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const v = f[j * W + i] - lo; s += v; sx += v * i; sy += v * j }
  return s > 0 ? [sx / s, sy / s] : null
}

/** The worst distance, over every dot of every frame, between where a dot is and where the zoom at that frame's time puts it. */
function worstOff(fr, zoomAt, fx, fy) {
  let worst = 0
  fr.forEach((f, k) => {
    const z = zoomAt(k / FPS)
    for (const [x, y] of DOTS) {
      const want = [fx * W + (x - fx * W) * z, fy * H + (y - fy * H) * z]
      if (want[0] < 8 || want[0] > W - 8 || want[1] < 8 || want[1] > H - 8) continue
      const c = centre(f, want[0], want[1])
      worst = Math.max(worst, c ? Math.hypot(c[0] - want[0], c[1] - want[1]) : 99)
    }
  })
  return worst
}
const same = (a, b) => a.length === b.length && Buffer.compare(a, b) === 0

// The picture checks need ffmpeg (here and on the video server, not on the website's build).
let said = 'ffmpeg not here, the picture checks were skipped'
if (spawnSync('ffmpeg', ['-hide_banner', '-version']).status === 0) {
const plain = frames([])

// ── The slow push-in ─────────────────────────────────────────────────────────
const zooms = [[0.4, 2.2]]
const slow = frames(['-vf', E.smoothZoom(E.zoomExpr(zooms), 0.5, 0.5, zooms)])
check('the push-in is drawn for every frame', slow.length === plain.length && slow.length >= SEC * FPS - 1, slow.length)
const slowOff = worstOff(slow, (t) => E.zoomAt(zooms, t), 0.5, 0.5)
check('the push-in keeps every point on its path, within a third of a pixel, on time', slowOff < 0.35, slowOff)
const outside = slow.map((f, k) => (k / FPS < zooms[0][0] || k / FPS > zooms[0][1]) && !same(f, plain[k]) ? k : -1).filter((k) => k >= 0)
check('outside the push-in the picture is untouched', outside.length === 0, outside)
const inside = slow.filter((f, k) => k / FPS > 0.6 && k / FPS < 2 && !same(f, plain[k])).length
check('inside it the picture is zoomed', inside > 30, inside)

// The old way, measured the same way, so the check above can tell jitter apart.
const oldWay = frames(['-vf', `zoompan=z='${E.zoomExpr(zooms).split('((in-1)/30)').join('on/30')}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=${FPS}`])
const oldOff = worstOff(oldWay, (t) => E.zoomAt(zooms, t), 0.5, 0.5)
check('the measure sees the jitter zoompan made', oldOff > 1, oldOff)

// ── A punch-in toward the face ───────────────────────────────────────────────
const moves = E.cleanMoves({ punches: [{ at: 0.8 }], focus: { x: 0.5, y: 0.35 } }, SEC)
const look = E.lookPassGraph({ moves })
check('the look pass draws the punch smoothly', /perspective=/.test(look.graph) && !/zoompan/.test(look.graph), look.graph)
const punch = frames(['-filter_complex', look.graph, '-map', `[${look.v}]`])
const punchOff = worstOff(punch, (t) => E.punchAt(moves.punches, t), 0.5, 0.35)
check('the punch keeps every point on its path toward the face, within a third of a pixel, on time', punchOff < 0.35, punchOff)
const after = punch.filter((f, k) => k / FPS > 0.8 + E.PUNCH_LEN + 0.1 && !same(f, plain[k])).length
check('after the punch the picture is untouched', after === 0, after)
said = `push-in ${slowOff.toFixed(2)} px off its path at worst, punch ${punchOff.toFixed(2)} px; zoompan was ${oldOff.toFixed(2)} px`
}

// ── Nothing draws on whole pixels any more ───────────────────────────────────
const src = fs.readFileSync(path.join(__dirname, 'edit-filters.js'), 'utf8')
check('no zoompan is left in the edit', !/zoompan=/.test(src))
const big = E.buildEditGraph({ segments: [[0, 5], [6, 8]], srcW: 1080, srcH: 1920, hasAudio: true, formats: ['vertical'], zooms: [[0.5, 3]] })
check('the edit draws its push-ins smoothly, only inside them', /perspective=.*interpolation=cubic:eval=frame:enable='between\(n,14,91\)'\[mz\]/.test(big.graph), big.graph)

if (fails.length) { console.error(`smooth zoom: ${fails.length} failed\n - ${fails.join('\n - ')}`); process.exit(1) }
console.log(`smooth zoom: all passed (${said})`)
