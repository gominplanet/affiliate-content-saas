// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TRYBE MVP+ LOGO (Seb, 2026-12-08: "only for the logo, it would be cool
// to have TRYBE MVP with the plus stylized. And anytime we talk or write about
// it, then yes, the full word"; he picked option B, the gold badge). The
// letters are Montserrat ExtraBold cut into shapes, so the logo looks the same
// everywhere, whatever fonts a screen has. The plus is MVP's own: a navy plus
// on a gold badge, kept well apart from TRYBE's own logo (a blue and violet
// lowercase t, close to a plus in shape), so it never passes as TRYBE's.
//
// Writes lib/brand/trybe-mvp-logo.ts (the shapes, for the app and the site)
// and public/brand/trybe-mvp-plus/*.svg. The PNGs are made from those SVGs by
// scripts/brand/trybe-mvp-logo-png.cjs.
//
//   node scripts/brand/trybe-mvp-logo.cjs
const fs = require('fs')
const path = require('path')
const ot = require('opentype.js')

const ROOT = path.join(__dirname, '..', '..')
const FONT = fs.readFileSync(path.join(ROOT, 'ingest-service/kit/fonts/Montserrat.ttf'))
/** Montserrat at ExtraBold (800). A fresh copy for every outline: opentype.js
 *  gives a point as NaN when the same letter of a variable font is outlined
 *  twice from one copy (it broke the M of MVP), and a browser stops drawing a
 *  shape at the first NaN. */
const fresh = () => { const f = ot.parse(FONT.buffer.slice(FONT.byteOffset, FONT.byteOffset + FONT.byteLength)); f.variation.set({ wght: 800 }); return f }
const font = fresh()
const outline = (text, x, y, size) => fresh().getPath(text, x, y, size, { kerning: true })

const NAVY = '#141a3a', GOLD_TOP = '#ffd25a', GOLD_BOTTOM = '#f29a0b'
// At a font size of 100: caps 70 tall; the badge 65 square, its top 6 above the caps, 8 after the P.
const SIZE = 100, CAP = (font.tables.os2.sCapHeight / font.unitsPerEm) * SIZE, RISE = 6, BADGE = 65, GAP = 10, WORD_GAP = 30
const BASE = CAP + RISE
const r2 = (n) => Math.round(n * 100) / 100

function letters(x0, base, size) {
  const k = size / SIZE
  // Spaced by their drawn edges (the widths a copy reports are the regular weight's, narrower than ExtraBold).
  const a = outline('TRYBE', x0, base, size)
  const lead = outline('MVP', 0, base, size).getBoundingBox().x1
  const b = outline('MVP', a.getBoundingBox().x2 + WORD_GAP * k - lead, base, size)
  const all = new ot.Path(); all.extend(a); all.extend(b)
  return all
}
const word = letters(0, BASE, SIZE)
const box = word.getBoundingBox()
// Flush left at 0.
const shifted = letters(-box.x1, BASE, SIZE)
const lettersWidth = r2(box.x2 - box.x1)
const badgeX = r2(lettersWidth + GAP)
const width = r2(badgeX + BADGE)
const height = r2(BASE)
const d = shifted.toPathData(2)

/** The gold badge with its navy plus, at (x, y), `s` square. */
const plusPath = (x, y, s) => {
  // The plus fills 0.584 of the badge, centred; its arms are 0.3 of the plus.
  const p = s * 0.584, o = (s - p) / 2, t = p * 0.3, a = (p - t) / 2
  const X = (n) => r2(x + o + n), Y = (n) => r2(y + o + n)
  return `M${X(a)} ${Y(0)}H${X(a + t)}V${Y(a)}H${X(p)}V${Y(a + t)}H${X(a + t)}V${Y(p)}H${X(a)}V${Y(a + t)}H${X(0)}V${Y(a)}H${X(a)}Z`
}
const grad = (id) => `<linearGradient id="${id}" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${GOLD_TOP}"/><stop offset="1" stop-color="${GOLD_BOTTOM}"/></linearGradient>`
const badge = (x, y, s, id) => `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(s)}" height="${r2(s)}" rx="${r2(s * 0.24)}" fill="url(#${id})"/><path d="${plusPath(x, y, s)}" fill="${NAVY}"/>`

const svg = (w, h, body, title) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${title}"><title>${title}</title>${body}</svg>\n`
const out = path.join(ROOT, 'public/brand/trybe-mvp-plus')
fs.mkdirSync(out, { recursive: true })
const wordmark = (ink) => svg(width, height, `<defs>${grad('g')}</defs><path d="${d}" fill="${ink}"/>${badge(badgeX, 0, BADGE, 'g')}`, 'TRYBE MVP Plus')
fs.writeFileSync(path.join(out, 'wordmark.svg'), wordmark(NAVY))
fs.writeFileSync(path.join(out, 'wordmark-white.svg'), wordmark('#ffffff'))
fs.writeFileSync(path.join(out, 'mark.svg'), svg(100, 100, `<defs>${grad('g')}</defs>${badge(0, 0, 100, 'g')}`, 'TRYBE MVP Plus'))
// The app icon: navy, TRYBE over MVP in white, the badge beside MVP; full bleed (a phone rounds its corners).
{
  const S = 1024, mvpSize = 300, trySize = 150
  const mvp = outline('MVP', 0, 0, mvpSize), mb = mvp.getBoundingBox()
  const tr = outline('TRYBE', 0, 0, trySize), tb = tr.getBoundingBox()
  const mvpW = mb.x2 - mb.x1, bs = BADGE * mvpSize / SIZE, bg = GAP * mvpSize / SIZE
  const rowW = mvpW + bg + bs
  const capM = CAP * mvpSize / SIZE, capT = CAP * trySize / SIZE, gapY = 50
  const top = (S - (capT + gapY + capM)) / 2
  const mx = (S - rowW) / 2 - mb.x1, my = top + capT + gapY + capM
  const tx = (S - (tb.x2 - tb.x1)) / 2 - tb.x1, ty = top + capT
  const m2 = outline('MVP', mx, my, mvpSize), t2 = outline('TRYBE', tx, ty, trySize)
  const bx = mx + mb.x2 + bg, by = my - capM - RISE * mvpSize / SIZE
  fs.writeFileSync(path.join(out, 'app-icon.svg'), svg(S, S, `<defs>${grad('g')}</defs><rect width="${S}" height="${S}" fill="${NAVY}"/><path d="${t2.toPathData(2)}" fill="#ffffff" opacity="0.82"/><path d="${m2.toPathData(2)}" fill="#ffffff"/>${badge(bx, by, bs, 'g')}`, 'TRYBE MVP Plus'))
}

// Never a NaN in a shape: a browser stops drawing at the first one.
for (const f of fs.readdirSync(out).filter((x) => x.endsWith('.svg'))) if (/NaN|Infinity/.test(fs.readFileSync(path.join(out, f), 'utf8'))) throw new Error(`${f} has a broken point`)
if (/NaN|Infinity/.test(d)) throw new Error('the letters have a broken point')
const ts = `// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TRYBE MVP+ LOGO, made by scripts/brand/trybe-mvp-logo.cjs (do not edit
// by hand: run it again). Seb, 2026-12-08: the stylized plus is for the logo
// only; the name is still written and said "TRYBE MVP Plus". Option B, a navy
// plus on a gold badge, MVP's own and well apart from TRYBE's own logo.

/** The letters TRYBE MVP as one shape, flush left, the baseline at the bottom. */
export const TRYBE_MVP_LETTERS = '${d}'
/** Its box, and where the badge sits (top right, rising a little above the letters). */
export const TRYBE_MVP_LOGO = { lettersWidth: ${lettersWidth}, width: ${width}, height: ${height}, badgeX: ${badgeX}, badge: ${BADGE} } as const
/** The badge's colours: gold, and the navy of the plus and the letters. */
export const TRYBE_MVP_COLOURS = { navy: '${NAVY}', goldTop: '${GOLD_TOP}', goldBottom: '${GOLD_BOTTOM}' } as const
/** The plus inside a badge at (x, y), \`s\` square. */
export const TRYBE_MVP_PLUS = (x: number, y: number, s: number): string => {
  const r2 = (n: number) => Math.round(n * 100) / 100
  const p = s * 0.584, o = (s - p) / 2, t = p * 0.3, a = (p - t) / 2
  const X = (n: number) => r2(x + o + n), Y = (n: number) => r2(y + o + n)
  return \`M\${X(a)} \${Y(0)}H\${X(a + t)}V\${Y(a)}H\${X(p)}V\${Y(a + t)}H\${X(a + t)}V\${Y(p)}H\${X(a)}V\${Y(a + t)}H\${X(0)}V\${Y(a)}H\${X(a)}Z\`
}
`
fs.mkdirSync(path.join(ROOT, 'lib/brand'), { recursive: true })
fs.writeFileSync(path.join(ROOT, 'lib/brand/trybe-mvp-logo.ts'), ts)
console.log(`TRYBE MVP+ logo: ${width} x ${height}, letters ${lettersWidth}, path ${d.length} characters`)
