// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE LOOK KIT ON THE VIDEO SERVER (Seb, 2026-12-01: "let's add Chromium to
// MVP's video server. As long as Chromium can do the work and do it well,
// we're good to go"). The kit's pieces move (springs, typing, strokes that
// draw on), so they are drawn by Chromium from kit/kit.js, the same file the
// preview reel Seb approved was made with, frame by frame on a see-through
// page, and laid over the video by ffmpeg.
//
// Only what changes is drawn: kit.js gives the same HTML for a frame that
// looks the same, so an empty frame is the one empty picture, and a title
// that has settled is drawn once and held. The frames become one see-through
// track (qtrle in a .mov) the length of the video.
//
// WHAT FAILURE LOOKS LIKE: anything that stops the kit (no Chromium, a font
// missing, too slow) throws with a plain reason. The caller then makes the
// video with MVP's earlier look and reports the kit as left out, with that
// reason; it never says the look is on a video it is not on.

const fs = require('fs')
const path = require('path')
const { execFile } = require('child_process')

const KIT_DIR = path.join(__dirname, 'kit')
const FPS = 30
/** The longest a video's kit track may take to draw before the video is made without it. */
const KIT_BUDGET_MS = 8 * 60_000
/** Chromium is closed after this long without a video, to give its memory back. */
const IDLE_CLOSE_MS = 5 * 60_000

/** The kit's fonts (kit/fonts.txt): family, weights, file. */
function kitFonts() {
  let txt = ''
  try { txt = fs.readFileSync(path.join(KIT_DIR, 'fonts.txt'), 'utf8') } catch { return [] }
  return txt.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => {
    const [family, weight, file] = l.split('|')
    return { family, weight, file, present: fs.existsSync(path.join(KIT_DIR, 'fonts', file)) }
  })
}
/** The @font-face rules for the fonts in the image. Pure but for the file check. */
function fontFaceCss(fonts = kitFonts()) {
  return fonts.filter((f) => f.present).map((f) => `@font-face{font-family:'${f.family}';src:url('fonts/${f.file}') format('truetype');font-weight:${f.weight};font-style:normal;font-display:block}`).join('\n')
}

let browserP = null
let idleTimer = null
let launchError = null
async function getBrowser() {
  if (idleTimer) { clearTimeout(idleTimer); idleTimer = null }
  if (!browserP) {
    browserP = (async () => {
      let chromium
      try { ({ chromium } = require('playwright')) } catch { throw new Error('Chromium is not installed on the video server yet') }
      return chromium.launch({ args: ['--disable-gpu', '--disable-dev-shm-usage', '--font-render-hinting=none'] })
    })()
    browserP.catch((e) => { launchError = String((e && e.message) || e).slice(0, 200); browserP = null })
  }
  return browserP
}
function releaseSoon() {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = setTimeout(async () => {
    idleTimer = null
    const b = browserP
    browserP = null
    if (b) { try { await (await b).close() } catch { /* ignore */ } }
  }, IDLE_CLOSE_MS)
  if (idleTimer.unref) idleTimer.unref()
}

/** Whether this server can draw the kit, and if not why: for /health. */
async function kitStatus() {
  const fonts = kitFonts()
  const missing = fonts.filter((f) => !f.present).map((f) => f.family)
  try {
    const b = await getBrowser()
    const version = b.version()
    releaseSoon()
    return { ok: missing.length === 0, chromium: version, fonts: fonts.length - missing.length, ...(missing.length ? { why: `fonts missing: ${missing.join(', ')}` } : {}) }
  } catch (e) {
    return { ok: false, chromium: null, why: String((e && e.message) || launchError || e).slice(0, 200) }
  }
}

/** A page with the kit, its fonts loaded, see-through. */
async function kitPage(plan) {
  const gone = kitFonts().filter((f) => !f.present).map((f) => f.family)
  if (gone.length) throw new Error(`the look's fonts are not on the video server (${gone.join(', ')})`)
  const b = await getBrowser()
  const page = await b.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 })
  try {
    await page.goto('file://' + path.join(KIT_DIR, 'overlay.html'))
    const css = fontFaceCss()
    if (css) await page.addStyleTag({ content: css })
    await page.evaluate((p) => window.setPlan(p), plan)
    // The product pop-outs' pictures, loaded before the first frame (one that will not load is left out, and counted).
    const pictures = Array.isArray(plan && plan.products) && plan.products.length ? await page.evaluate(() => window.loadPictures()) : 0
    // Every font the kit uses, loaded before the first frame (never a fallback face without a word).
    const missing = await page.evaluate(async (fams) => {
      const out = []
      for (const f of fams) {
        const spec = `${f.weight.split(' ')[0] === '400' ? 400 : 700} 40px '${f.family}'`
        try { await document.fonts.load(spec) } catch { /* checked below */ }
        if (!document.fonts.check(spec)) out.push(f.family)
      }
      await document.fonts.ready
      return out
    }, kitFonts().filter((f) => f.present))
    if (missing.length) throw new Error(`the look's fonts could not be loaded (${missing.join(', ')})`)
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
    return { page, cdp, pictures }
  } catch (e) {
    try { await page.close() } catch { /* ignore */ }
    throw e
  }
}
async function shot(cdp) {
  const r = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })
  return Buffer.from(r.data, 'base64')
}

function runFf(args, timeout) {
  return new Promise((resolve, reject) => execFile('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { timeout, maxBuffer: 1024 * 1024 * 8 }, (e, _o, se) => (e ? reject(new Error(String(se || e.message).split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 240))) : resolve())))
}

/** The frames a piece list needs: each distinct picture once, with how many
 *  frames it holds. `htmls` is the HTML of each frame in order. Pure. */
function holds(htmls) {
  const out = []
  for (const h of htmls) {
    const last = out[out.length - 1]
    if (last && last.html === h) last.frames++
    else out.push({ html: h, frames: 1 })
  }
  return out
}

/** The kit's see-through track for a video `seconds` long: a .mov (qtrle,
 *  with its alpha) of exactly round(seconds × 30) frames. Returns { file,
 *  frames, drawn (pictures Chromium made), ms }. Throws with a plain reason. */
async function renderKitTrack({ plan, seconds, dir, onPct = () => {}, budgetMs = KIT_BUDGET_MS }) {
  const started = Date.now()
  const total = Math.max(1, Math.round(Number(seconds) * FPS))
  const { page, cdp, pictures } = await kitPage(plan)
  try {
    // What each frame shows, read first (no pictures yet), then each distinct one drawn once.
    const htmls = await page.evaluate(({ n, fps }) => { const out = []; for (let i = 0; i < n; i++) out.push(window.htmlAt(i / fps)); return out }, { n: total, fps: FPS })
    const runs = holds(htmls)
    const work = fs.mkdtempSync(path.join(dir, 'kit-'))
    const files = new Map()
    let drawn = 0, done = 0
    for (const r of runs) {
      if (Date.now() - started > budgetMs) throw new Error(`the look took longer than ${Math.round(budgetMs / 60_000)} minutes to draw`)
      if (!files.has(r.html)) {
        await page.evaluate((h) => window.showHtml(h), r.html)
        const f = path.join(work, `p${files.size}.png`)
        fs.writeFileSync(f, await shot(cdp))
        files.set(r.html, f)
        if (r.html) drawn++
      }
      done += r.frames
      onPct(Math.floor((done / total) * 90))
    }
    // One run per line, as long as it holds; the last named twice so its length counts (concat's rule).
    const list = runs.map((r) => `file '${files.get(r.html)}'\nduration ${(r.frames / FPS).toFixed(6)}`)
    list.push(`file '${files.get(runs[runs.length - 1].html)}'`)
    const listFile = path.join(work, 'list.txt')
    fs.writeFileSync(listFile, list.join('\n') + '\n')
    const out = path.join(dir, `kit-${Date.now()}.mov`)
    await runFf(['-f', 'concat', '-safe', '0', '-i', listFile, '-vf', `fps=${FPS},format=argb`, '-frames:v', String(total), '-c:v', 'qtrle', out], 5 * 60_000)
    for (const f of files.values()) { try { fs.unlinkSync(f) } catch { /* ignore */ } }
    onPct(100)
    return { file: out, frames: total, drawn, ms: Date.now() - started, products: pictures }
  } finally {
    try { await page.close() } catch { /* ignore */ }
    releaseSoon()
  }
}

/** The kit at single moments, as see-through PNGs (the stills before the
 *  render). Returns [{ t, file }] for the moments with something on screen. */
async function renderKitStills({ plan, times, dir }) {
  const { page, cdp } = await kitPage(plan)
  try {
    const out = []
    for (const [i, t] of times.entries()) {
      const html = await page.evaluate((x) => window.drawAt(x), t)
      if (!html) continue
      const f = path.join(dir, `kit-still-${i}.png`)
      fs.writeFileSync(f, await shot(cdp))
      out.push({ t, file: f })
    }
    return out
  } finally {
    try { await page.close() } catch { /* ignore */ }
    releaseSoon()
  }
}

// ── THE PLAN MVP SENDS, KEPT TO WHAT THE KIT DRAWS ──────────────────────────
const KIT = require('./kit/kit.js')
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d }
const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '')
/** A title's words: its line break kept (a two-line title), any other control character a space. */
const lines2 = (v, max) => (typeof v === 'string' ? v.replace(/\\n/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 2).join('\n').slice(0, max) : '')
const col = (v) => (typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v) ? v : undefined)
/** The plan as the kit draws it: known styles only, numbers in range, short
 *  words, at most 6 titles and 4 strips. Null when nothing is left. Pure. */
function cleanKitPlan(raw, seconds) {
  const p = raw && typeof raw === 'object' ? raw : null
  if (!p) return null
  const end = Number.isFinite(Number(seconds)) ? Number(seconds) + 1 : 3600
  const out = {}
  const c = p.captions && typeof p.captions === 'object' ? p.captions : null
  if (c && KIT.CAPTION_STYLES.includes(c.style) && Array.isArray(c.words) && c.words.length) {
    out.captions = {
      style: c.style, color: col(c.color), text: col(c.text),
      ...(c.y != null ? { y: num(c.y, 0.15, 0.85, 0.7) } : {}), ...(c.capY != null ? { capY: num(c.capY, 0.15, 0.85, 0.6) } : {}),
      words: c.words.slice(0, 4000).map((w) => ({ text: str(w && w.text, 40), start: num(w && w.start, 0, end, 0), end: num(w && w.end, 0, end, 0) })).filter((w) => w.text),
    }
  }
  // Up to 16 titles: editing with intent puts them through the whole video (Movira v2 had 12).
  const titles = (Array.isArray(p.titles) ? p.titles : []).slice(0, 16).map((t) => (t && KIT.TITLE_STYLES.includes(t.style) && lines2(t.text, 80) ? {
    style: t.style, text: lines2(t.text, 80), from: num(t.from, 0, end, 0), to: num(t.to, 0, end, 0),
    // x from 0.05: a lower third is placed by its left edge, at 0.07 (the kit's 4.3.5).
    ...(t.x != null ? { x: num(t.x, 0.05, 0.95, 0.5) } : {}), ...(t.y != null ? { y: num(t.y, 0.1, 0.88, 0.3) } : {}),
    ...(t.rotate != null ? { rotate: num(t.rotate, -20, 20, 0) } : {}), ...(t.size != null ? { size: num(t.size, 0.03, 0.3, 0.1) } : {}),
    ...(col(t.color) ? { color: col(t.color) } : {}), ...(col(t.accent) ? { accent: col(t.accent) } : {}), ...(str(t.label, 24) ? { label: str(t.label, 24) } : {}),
    // A second line (a strike's fix, a counter's unit, a stamp's date, a lower third's line), and when a two-part title turns.
    ...(str(t.sub, 48) ? { sub: str(t.sub, 48) } : {}), ...(t.turn != null ? { turn: num(t.turn, 0, 30, 0.23) } : {}),
    // Where an arrow points (the product), as shares of the frame.
    ...(t.tx != null ? { tx: num(t.tx, 0, 1, 0.5) } : {}), ...(t.ty != null ? { ty: num(t.ty, 0, 1, 0.5) } : {}),
  } : null)).filter((t) => t && t.to > t.from)
  if (titles.length) out.titles = titles
  const cta = p.cta && typeof p.cta === 'object' ? p.cta : null
  if (cta && KIT.CUE_VARIANTS.includes(cta.variant) && str(cta.text, 28) && !KIT.cueRefused(cta.text, cta.flags)) {
    const from = num(cta.from, 0, end, 0), to = num(cta.to, 0, end, end)
    if (to > from) out.cta = { variant: cta.variant, text: str(cta.text, 28), from, to, ...(col(cta.color) ? { color: col(cta.color) } : {}), ...(cta.y != null ? { y: num(cta.y, 0.5, 0.86, 0.79) } : {}) }
  }
  // Calls to action mid-video (editing with intent's overlays, 2026-12-08): up to three, drawn like the end cue,
  // their words refused exactly as the end cue's are.
  const cues = (Array.isArray(p.cues) ? p.cues : []).slice(0, 3).map((q) => {
    if (!q || !KIT.CUE_VARIANTS.includes(q.variant) || !str(q.text, 28) || KIT.cueRefused(q.text, q.flags)) return null
    const from = num(q.from, 0, end, 0), to = num(q.to, 0, end, 0)
    return to > from ? { variant: q.variant, text: str(q.text, 28), from, to, ...(col(q.color) ? { color: col(q.color) } : {}) } : null
  }).filter(Boolean)
  if (cues.length) out.cues = cues
  const d = p.disclaimer && typeof p.disclaimer === 'object' ? p.disclaimer : null
  if (d && str(d.text, 160)) out.disclaimer = { text: str(d.text, 160), from: num(d.from, 0, end, 0) }
  const masks = (Array.isArray(p.masks) ? p.masks : []).slice(0, 4).map((m) => (m && str(m.label, 24) ? { label: str(m.label, 24), x: num(m.x, 0, 1, 0), y: num(m.y, 0, 1, 0), w: num(m.w, 0.02, 1, 0.2), h: num(m.h, 0.01, 1, 0.05), from: num(m.from, 0, end, 0), to: num(m.to, 0, end, end), ...(m.rotate != null ? { rotate: num(m.rotate, -15, 15, -3) } : {}) } : null)).filter(Boolean)
  if (masks.length) out.masks = masks
  // PRODUCT POP-OUTS (lib/product-cutout): the product cut out of the creator's own B-roll, at up to three
  // moments. Its address only (https); the video server fetches it before drawing (server.js localProducts).
  const products = (Array.isArray(p.products) ? p.products : []).slice(0, 12).map((q) => {
    if (!q || typeof q !== 'object' || !/^https:\/\/[^\s"'<>\\]+$/i.test(String(q.url || '')) || String(q.url).length > 800) return null
    const from = num(q.from, 0, end, 0), to = num(q.to, 0, end, 0)
    return to - from >= 0.5 ? { url: String(q.url), x: num(q.x, 0.1, 0.9, 0.5), y: num(q.y, 0.1, 0.85, 0.4), w: num(q.w, 0.08, 0.6, 0.3), from, to, rotate: num(q.rotate, -15, 15, 0) } : null
  }).filter(Boolean).slice(0, 3)
  if (products.length) out.products = products
  // A progress bar with its marks named up front (editing with intent: a list, a test).
  const pg = p.progress && typeof p.progress === 'object' ? p.progress : null
  const marks = pg && Array.isArray(pg.marks) ? pg.marks.slice(0, 8).map((m) => (m && str(m.text, 24) ? { text: str(m.text, 24), at: num(m.at, 0, end, 0) } : null)).filter(Boolean) : []
  if (pg && marks.length >= 2) {
    const from = num(pg.from, 0, end, 0), to = num(pg.to, 0, end, end)
    if (to > from) out.progress = { from, to, marks, ...(col(pg.color) ? { color: col(pg.color) } : {}) }
  }
  // A checklist ticked off as each item is named (editing with intent's structural device for a list said aloud).
  const cl = p.checklist && typeof p.checklist === 'object' ? p.checklist : null
  const items = cl && Array.isArray(cl.items) ? cl.items.slice(0, 6).map((m) => (m && str(m.text, 24) ? { text: str(m.text, 24), at: num(m.at, 0, end, 0) } : null)).filter(Boolean) : []
  if (cl && items.length >= 2) {
    const from = num(cl.from, 0, end, 0), to = num(cl.to, 0, end, end)
    if (to > from) out.checklist = { from, to, items, ...(str(cl.title, 24) ? { title: str(cl.title, 24) } : {}), ...(cl.y != null ? { y: num(cl.y, 0.2, 0.8, 0.6) } : {}), ...(col(cl.color) ? { color: col(cl.color) } : {}) }
  }
  // AN EVENT PACK'S LAYER (lib/event-packs; Seb, 2026-12-09): what falls, a garland, an edge, sparkle and
  // fireworks, each in its windows, in the pack's colours. Known kinds only.
  const sn = p.season && typeof p.season === 'object' ? p.season : null
  if (sn) {
    const win = (o) => { const from = num(o.from, 0, end, 0), to = num(o.to, 0, end, end); return to > from ? { from, to } : null }
    const colours = (v) => (Array.isArray(v) ? v : []).map(col).filter(Boolean).slice(0, 6)
    const list = (v, max, read) => (Array.isArray(v) ? v : []).slice(0, max).map((o) => { if (!o || typeof o !== 'object') return null; const w = win(o); return w ? read(o, w) : null }).filter(Boolean)
    const season = {}
    const fall = list(sn.fall, 4, (o, w) => (KIT.FALL_SHAPES.includes(o.shape) ? { ...w, shape: o.shape, n: Math.round(num(o.n, 3, 48, 22)), ...(o.area === 'edges' ? { area: 'edges' } : {}), ...(o.dir === 'up' ? { dir: 'up' } : {}), ...(o.size != null ? { size: num(o.size, 0.5, 2, 1) } : {}), colors: colours(o.colors) } : null))
    const garland = list(sn.garland, 3, (o, w) => (KIT.GARLAND_KINDS.includes(o.kind) ? { ...w, kind: o.kind, colors: colours(o.colors) } : null))
    const edge = list(sn.edge, 4, (o, w) => (KIT.EDGE_KINDS.includes(o.kind) ? { ...w, kind: o.kind, colors: colours(o.colors), ...(o.shape === 'heart' ? { shape: 'heart' } : {}), ...(o.low ? { low: true } : {}) } : null))
    const sparkle = list(sn.sparkle, 4, (o, w) => ({ ...w, x: num(o.x, 0, 1, 0.5), y: num(o.y, 0, 1, 0.45), w: num(o.w, 0.05, 1, 0.5), h: num(o.h, 0.03, 1, 0.25), n: Math.round(num(o.n, 3, 16, 9)), colors: colours(o.colors) }))
    const bursts = (Array.isArray(sn.bursts) ? sn.bursts : []).slice(0, 6).map((b) => (b && typeof b === 'object' ? { x: num(b.x, 0, 1, 0.5), y: num(b.y, 0, 1, 0.3), at: num(b.at, 0, end, 0), colors: colours(b.colors) } : null)).filter(Boolean)
    if (fall.length) season.fall = fall
    if (garland.length) season.garland = garland
    if (edge.length) season.edge = edge
    if (sparkle.length) season.sparkle = sparkle
    if (bursts.length) season.bursts = bursts
    if (Object.keys(season).length) out.season = { ...season, ...(str(sn.pack, 24) ? { pack: str(sn.pack, 24) } : {}) }
  }
  return Object.keys(out).length ? out : null
}

/** What of an event pack's layer was in the plan drawn, for the video's report: its parts. */
function seasonSaid(plan) {
  return plan && plan.season ? Object.keys(plan.season).filter((k) => k !== 'pack') : undefined
}

module.exports = { renderKitTrack, renderKitStills, kitStatus, cleanKitPlan, seasonSaid, kitFonts, fontFaceCss, holds, KIT_BUDGET_MS }
