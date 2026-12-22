// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE FONTS LIVE IN THE REPO (2026-12-22). next/font/google fetched every font
// from Google during the Vercel build, and Google sometimes answered with a font
// address that has no file ending, which next/font cannot read: "An error
// occurred in `next/font`. TypeError: Cannot read properties of null (reading
// '1')". That failed builds with nothing wrong in the code (13 "Build again"
// commits). The files are in app/fonts and load with next/font/local.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import path from 'node:path'

const fails: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) fails.push(name) }

const hits: string[] = []
const walk = (dir: string) => {
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name)
    if (f.isDirectory()) { if (f.name !== 'node_modules' && !f.name.startsWith('.')) walk(p) }
    else if (/\.(tsx|ts|jsx|js)$/.test(f.name) && /from ['"]next\/font\/google['"]/.test(readFileSync(p, 'utf8'))) hits.push(p)
  }
}
for (const d of ['app', 'components', 'lib']) walk(d)
check(`no page loads a font from Google during the build (${hits.join(', ') || 'none'})`, hits.length === 0)

const L = readFileSync('app/layout.tsx', 'utf8')
const P = readFileSync('app/partner/page.tsx', 'utf8')
const used = Array.from(new Set((L + P).match(/fonts\/[a-z-]+\.woff2/g) || []))
check('every font file the pages name is in app/fonts, a real woff2', used.length === 6 && used.every((f) => {
  const p = path.join('app', f)
  return existsSync(p) && statSync(p).size > 10_000 && readFileSync(p).subarray(0, 4).toString('latin1') === 'wOF2'
}))
check('each font keeps the name the pages use', ['--font-sans', '--font-mono', '--font-jakarta', '--font-sora'].every((v) => L.includes(`variable: '${v}'`)) && P.includes("variable: '--font-letter'"))
check('each font family ships with its licence', ['inter', 'geist-mono', 'plus-jakarta-sans', 'sora', 'newsreader'].every((n) => existsSync(`app/fonts/LICENSE-${n}.txt`) && /SIL Open Font License/.test(readFileSync(`app/fonts/LICENSE-${n}.txt`, 'utf8'))))
const ignore = existsSync('.vercelignore') ? readFileSync('.vercelignore', 'utf8') : ''
check('Vercel keeps the font folder', !/(^|\n)\/?(app\/)?fonts/.test(ignore) && !/\.woff2/.test(ignore))

if (fails.length) { console.error(`local fonts: ${fails.length} failed\n - ${fails.join('\n - ')}`); process.exit(1) }
console.log('local fonts: every font comes from app/fonts, none from Google at build time')
