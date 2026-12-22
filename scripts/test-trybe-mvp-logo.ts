// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TRYBE MVP+ LOGO (Seb, 2026-12-08: "only for the logo, it would be cool
// to have TRYBE MVP with the plus stylized. And anytime we talk or write about
// it, then yes, the full word ... Once we get onto TRYBE from MVP, we should
// have that little plus if people are obviously plus members"; he picked the
// navy plus on a gold badge).
//
// Run: npx tsx scripts/test-trybe-mvp-logo.ts
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { TRYBE_MVP_LETTERS, TRYBE_MVP_LOGO, TRYBE_MVP_COLOURS, TRYBE_MVP_PLUS } from '../lib/brand/trybe-mvp-logo'
import { TRYBE_PLAN_NAME } from '../lib/trybe-plan'

const read = (p: string) => readFileSync(p, 'utf8')
const fails: string[] = []
const check = (name: string, ok: boolean, got?: unknown) => { if (!ok) fails.push(`${name}${got !== undefined ? `\n     got: ${JSON.stringify(got).slice(0, 300)}` : ''}`) }

// ── THE SHAPES ──
check('the letters are whole shapes, never a broken point (a browser stops drawing at the first NaN)', TRYBE_MVP_LETTERS.length > 1000 && !/NaN|Infinity/.test(TRYBE_MVP_LETTERS) && !/NaN/.test(TRYBE_MVP_PLUS(0, 0, 100)))
check('the badge sits after the letters, rising a little above them', TRYBE_MVP_LOGO.badgeX > TRYBE_MVP_LOGO.lettersWidth && TRYBE_MVP_LOGO.width === Math.round((TRYBE_MVP_LOGO.badgeX + TRYBE_MVP_LOGO.badge) * 100) / 100 && TRYBE_MVP_LOGO.badge < TRYBE_MVP_LOGO.height)
const hue = (hex: string) => { const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (!d) return 0; const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (h * 60 + 360) % 360 }
check('the plus is gold, well apart from TRYBE’s own blue and violet logo', [TRYBE_MVP_COLOURS.goldTop, TRYBE_MVP_COLOURS.goldBottom].every((c) => hue(c) >= 25 && hue(c) <= 55), [hue(TRYBE_MVP_COLOURS.goldTop), hue(TRYBE_MVP_COLOURS.goldBottom)])

// ── THE FILES, for the site, an app or anything else ──
const DIR = 'public/brand/trybe-mvp-plus'
const want = ['wordmark.svg', 'wordmark-white.svg', 'mark.svg', 'app-icon.svg', 'wordmark-1600.png', 'wordmark-white-1600.png', 'mark-512.png', 'mark-64.png', 'app-icon-1024.png', 'app-icon-512.png', 'app-icon-180.png']
check('every logo file is there', want.every((f) => existsSync(join(DIR, f)) && statSync(join(DIR, f)).size > 200), want.filter((f) => !existsSync(join(DIR, f))))
const svgs = readdirSync(DIR).filter((f) => f.endsWith('.svg'))
check('each SVG is whole and named in full: TRYBE MVP Plus', svgs.length >= 4 && svgs.every((f) => { const s = read(join(DIR, f)); return !/NaN|Infinity/.test(s) && /<title>TRYBE MVP Plus<\/title>/.test(s) }))
check('the generator keeps every outline whole (a fresh font copy each time) and says so if not', /const fresh = \(\) =>/.test(read('scripts/brand/trybe-mvp-logo.cjs')) && /has a broken point/.test(read('scripts/brand/trybe-mvp-logo.cjs')))

// ── WHERE IT SHOWS ──
const COMP = read('components/brand/TrybeMvpLogo.tsx'), PAGE = read('app/trybe-free/page.tsx'), OUT = read('components/labs/TrybeOutreach.tsx')
check('the logo’s name for screen readers is the full word', /const name = plus \? 'TRYBE MVP Plus' : 'TRYBE MVP'/.test(COMP) && /aria-label=\{name\}/.test(COMP))
check('the TRYBE MVP Plus card on the TRYBE page shows the logo', /<TrybeMvpLogo height=\{26\} ink=\{C\.text\} \/>/.test(PAGE))
// The TRYBE page has no header of its own since 2026-12-22 (Seb, option B: the
// menu first). The TRYBE-only app's top bar carries the name and the plan.
check('in the app, the TRYBE page starts with its menu, named for screen readers, with no big header', /<h1 className="sr-only">TRYBE<\/h1>/.test(OUT) && !/<TrybeMvpLogo /.test(OUT) && !/<PageHero/.test(OUT) && /const hasPlus = paid \|\| \(!free && !preview\)/.test(OUT))

// ── THE WORD STAYS IN WRITING ──
check('the plan is written in full', TRYBE_PLAN_NAME === 'TRYBE MVP Plus')
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? (f === 'node_modules' ? [] : walk(p)) : /\.(ts|tsx)$/.test(f) ? [p] : [] })
const plusInCopy = ['app', 'components', 'lib'].flatMap(walk).filter((p) => /['"`>]\s*TRYBE MVP\s?\+/.test(read(p).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')))
check('no copy writes "TRYBE MVP+": the plus is for the logo, the name is written in full', plusInCopy.length === 0, plusInCopy)

if (fails.length) { console.error('trybe-mvp-logo failed:\n - ' + fails.join('\n - ')); process.exit(1) }
console.log('✅ trybe-mvp-logo: TRYBE MVP with a navy plus on a gold badge, whole shapes and named in full, as files for anywhere; on the TRYBE MVP Plus card, and in TRYBE’s header for members with Plus; the name still written in full')
