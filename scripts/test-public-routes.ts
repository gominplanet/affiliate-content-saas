// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A marketing page nobody logged out can reach.
//
// middleware.ts redirects anything not on its whitelist to /login. That list is
// maintained by hand, and a page added months later is public in every way the
// author can see: it is outside the (dashboard) group, it has marketing
// metadata, it renders perfectly in a browser that happens to have a session.
// Which describes every browser the people who build it are using.
//
// /amazon-influencer sat like that while a live ad campaign pointed at it. Every
// logged-out click 307'd to the login screen, so the campaign read as a
// near-total bounce with no cause anyone could see, and the page looked healthy
// to everyone who checked it. /features, and both newsletter pages reached only
// from a link in an email, were in the same state.
//
// So the whitelist is no longer maintained by memory. Every page route outside
// the authenticated groups must be either whitelisted or named here as private
// on purpose, and adding one without doing either fails the build.
import { readdirSync, statSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const failures: string[] = []
const check = (name: string, cond: boolean, detail?: string) => {
  if (!cond) failures.push(`${name}${detail ? `: ${detail}` : ''}`)
}

// ── what middleware lets through ────────────────────────────────────────────
const MW = readFileSync('middleware.ts', 'utf8')
const listStart = MW.indexOf('const publicPaths = [')
const listSrc = MW.slice(listStart, MW.indexOf('\n]', listStart))
// Comment lines are dropped BEFORE the quoted strings are read. The block is
// heavily commented and English is full of apostrophes ("doesn't", "needn't"),
// so a naive scan for '…' pulls `t` out of a comment and calls it a route.
const publicPaths = listSrc
  .split('\n')
  .map(l => l.trim())
  .filter(l => !l.startsWith('//') && !l.startsWith('const'))
  .flatMap(l => [...l.matchAll(/'([^']+)'/g)].map(m => m[1]))
check('the whitelist was parsed', publicPaths.length > 10, `${publicPaths.length} entries`)

// Same rule as middleware's isPublic: segment boundaries, so '/join' covers
// '/join/amazon' but '/api/brand-inquiry' never covers '/api/brand-inquiries'.
const isPublic = (p: string) => p === '/' || publicPaths.some(w => p === w || p.startsWith(w + '/'))

// ── every page route that is not behind a login by design ───────────────────
//
// Route groups in parentheses do not appear in the URL, so (auth)/signup is
// /signup. (dashboard) is the authenticated app and is skipped wholesale.
function routes(dir: string, url = ''): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (!statSync(full).isDirectory()) {
      if (entry === 'page.tsx') out.push(url || '/')
      continue
    }
    if (entry === 'api' || entry.startsWith('_') || entry.startsWith('[')) continue
    if (entry === '(dashboard)') continue
    const segment = entry.startsWith('(') ? '' : `/${entry}`
    out.push(...routes(full, url + segment))
  }
  return out
}

// Pages that are SUPPOSED to need a session. Each needs a reason, because
// "private" is a decision and this list is where it is recorded.
const INTENTIONALLY_PRIVATE: Record<string, string> = {
  '/onboarding': 'post-signup setup; there is no account to set up until they have one',
}

const found = routes('app').sort()
check('page routes were found', found.length > 5, found.join(' '))

for (const r of found) {
  if (INTENTIONALLY_PRIVATE[r]) {
    check(`${r} is deliberately private and not also whitelisted`,
      !isPublic(r),
      'it is listed as private here but middleware lets it through; one of the two is wrong')
    continue
  }
  check(`${r} is reachable logged out`, isPublic(r),
    'add it to publicPaths in middleware.ts, or to INTENTIONALLY_PRIVATE here with a reason')
}

// ── the pages that carry money ──────────────────────────────────────────────
//
// Called out by name rather than left to the sweep above. These are the ones
// where being private costs a campaign rather than a visit.
for (const r of ['/amazon-influencer', '/join/amazon', '/pricing', '/features',
                 '/own-your-blog', '/run-your-storefront']) {
  check(`the ad and pricing route ${r} is public`, isPublic(r),
    'a logged-out click on this is somebody the ads were paid for')
}
check('one entry covers the whole /join tree', isPublic('/join/creator') && isPublic('/join/anything'),
  'so a second ad landing does not have to remember this file exists')

// ── links inside an email land on a page, not a login form ──────────────────
for (const r of ['/newsletter-confirmed', '/newsletter-unsubscribed']) {
  check(`${r} is public`, isPublic(r),
    'reached only from an email, so by definition from a logged-out browser')
}

// ── the public API answers its callers, not a login page ────────────────────
//
// /api/v1 callers send an API key and no session, so until it was listed every
// call (the documented unauthenticated /api/v1/health included) was sent to
// /login. Being open is only safe because every route checks the key itself,
// so that is held here too: a new /api/v1 route without the check fails.
check('the public API is reachable without a session', isPublic('/api/v1/me') && isPublic('/api/v1/health'),
  'add /api/v1 to publicPaths; API keys never carry a session cookie')
{
  const apiRoutes = (function walk(dir: string): string[] {
    return readdirSync(dir).flatMap((e) => {
      const full = join(dir, e)
      return statSync(full).isDirectory() ? walk(full) : (e === 'route.ts' ? [full] : [])
    })
  })('app/api/v1')
  check('the public API routes were found', apiRoutes.length >= 3, apiRoutes.join(' '))
  for (const f of apiRoutes) {
    if (f.endsWith(join('health', 'route.ts'))) continue
    const src = readFileSync(f, 'utf8')
    check(`${f} checks the API key before anything else`,
      /const auth = await authenticateApiKey\(req\)\s*\n\s*if \(!auth\.ok\)/.test(src),
      'every /api/v1 route is public to middleware, so the key check is its only lock')
  }
}

// ── Meta's data deletion status page ─────────────────────────────────────────
// Returned to Meta by app/api/auth/threads/delete-data, opened by someone who
// just removed MVP from Threads. It was a 404 behind the login.
check('the Threads deletion status page exists', found.includes('/threads-deletion-confirmed'))
check('the Threads deletion status page is public', isPublic('/threads-deletion-confirmed'))
{
  const del = readFileSync('app/api/auth/threads/delete-data/route.ts', 'utf8')
  check('the deletion callback points at that page', /\/threads-deletion-confirmed\?id=/.test(del))
  check('the confirmation code carries what actually happened', /_\$\{outcome\}`/.test(del))
}

// ── the whitelist itself has not been loosened ──────────────────────────────
{
  // A bare '/' or an empty entry would whitelist the entire app, which is the
  // one edit to this file that nobody would notice until it mattered.
  check('no entry whitelists everything',
    !publicPaths.some(p => p === '' || p === '/'),
    publicPaths.filter(p => p === '' || p === '/').join(','))
  check('every entry is an absolute path',
    publicPaths.every(p => p.startsWith('/')),
    publicPaths.filter(p => !p.startsWith('/')).join(','))

  // SHARE PICTURES (2026-12-17): every opengraph-image route beside a page is
  // fetched by Facebook, X and LinkedIn with no session. The homepage's own one,
  // named by og:image on every public page, was sent to /login, so a shared link
  // showed no picture while each page looked fine in a browser.
  const ogRoutes: string[] = []
  const findOg = (dir: string, route: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      if (statSync(full).isDirectory()) {
        if (name.startsWith('(') || name.startsWith('[') || name === 'api') continue
        findOg(full, `${route}/${name}`)
      } else if (/^opengraph-image\.(tsx|ts|jsx|js|png|jpg)$/.test(name)) ogRoutes.push(`${route}/opengraph-image`)
    }
  }
  findOg('app', '')
  check('the share pictures were found', ogRoutes.includes('/opengraph-image'), ogRoutes.join(','))
  for (const r of ogRoutes) check(`${r} is public, so a shared link shows its picture`, isPublic(r), 'add it to publicPaths in middleware.ts')

  // The dashboard must never be reachable without a session.
  for (const guarded of ['/dashboard', '/content', '/amazon/thumbnails', '/settings', '/billing']) {
    check(`${guarded} still needs a session`, !isPublic(guarded),
      'a whitelist entry has been widened past what it was for')
  }
}

if (failures.length) {
  console.error(`\n❌ public-routes: ${failures.length} failure(s)\n`)
  for (const f of failures) console.error(`   • ${f}`)
  process.exit(1)
}
console.log('✅ public-routes: every marketing page is reachable logged out, and the app still is not')
