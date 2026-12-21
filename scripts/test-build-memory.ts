// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE SITE BUILD STAYS UNDER VERCEL'S MEMORY (2026-12-21). With Next's build
// worker off (a custom webpack() turns it off), the build peaked at 6.1 GB on
// an 8 GB machine and two deploys stopped mid-build. With the worker on and
// webpack's memory optimisations, the same build peaked at 3.5 GB. Also: a
// storage path from the browser is checked strictly before the service key
// reads it (lib/own-storage-path).
import { readFileSync } from 'node:fs'
import { ownStoragePath } from '../lib/own-storage-path'

const fails: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) fails.push(name) }

const C = readFileSync('next.config.ts', 'utf8')
check('the compile runs in its own worker, freed before the type check', /webpackBuildWorker: true/.test(C))
check('webpack holds less at once', /webpackMemoryOptimizations: true/.test(C))

check('a member\u2019s own path passes', ownStoragePath('u1/face-training/abc/01.png', ['u1']))
check('the owner\u2019s path passes for a team member', ownStoragePath('o1/x.png', ['u1', 'o1']))
check('dot segments never pass', !ownStoragePath('u1/studio-doc-x/../../../headshots/u2/a.png', ['u1']) && !ownStoragePath('u1/./a.png', ['u1']))
check('someone else\u2019s path never passes', !ownStoragePath('u2/a.png', ['u1']) && !ownStoragePath('u1x/a.png', ['u1']))
check('odd shapes never pass', !ownStoragePath('/u1/a.png', ['u1']) && !ownStoragePath('u1//a.png', ['u1']) && !ownStoragePath('u1/a%2e%2e/b', ['u1']) && !ownStoragePath('u1\\a', ['u1']) && !ownStoragePath('u1', ['u1']) && !ownStoragePath(42, ['u1']) && !ownStoragePath('u1/a', [null, '']))
const S = readFileSync('app/api/labs/trybe-studio/route.ts', 'utf8')
check('a studio upload is matched whole, never by its start', (S.match(/new RegExp\(`\^\$\{g\.userId\}\/studio-doc-\[0-9a-f-\]\{36\}\$`\)\.test\(path\)/g) || []).length === 2 && !/path\.startsWith\(`\$\{g\.userId\}\/studio-doc-`\)/.test(S))
const F1 = readFileSync('app/api/face-models/route.ts', 'utf8'), F2 = readFileSync('app/api/face-models/[id]/route.ts', 'utf8')
check('face photos must be the member\u2019s own uploads', /imagePaths\.every\(\(p\) => ownStoragePath\(p, \[auth\.user\.id, ownerId\]\)\)/.test(F1) && /add\.every\(\(p\) => ownStoragePath\(p, \[auth\.user\.id, ownerId\]\)\)/.test(F2))

const R = readFileSync('scripts/run-checks.mjs', 'utf8')
check('a check that failed among the others runs again alone before the build stops', /for \(const job of Array\.from\(retried\.keys\(\)\)\) await run\(job, true\)/.test(R) && /FLAKY: \$\{job\.name\} failed among the others and passed on its own/.test(R))
check('a check that fails alone still stops the build', /\} else if \(code !== 0\) \{\n\s+failed\.push\(job\.name\)/.test(R) && /if \(failed\.length\) \{[\s\S]{0,200}process\.exit\(1\)/.test(R))
const A = readFileSync('app/api/seo/audit/route.ts', 'utf8')
check('the SEO audit opens only public addresses, every redirect checked', /await safeFetch\(url, \{ headers: \{ 'User-Agent': WP_USER_AGENT, Accept: 'text\/html' \}/.test(A) && !/redirect: 'follow'/.test(A) && /if \(siteUrl && sitePublic\) \{/.test(A) && /did not lead to a public website/.test(A))

if (fails.length) { console.error(`build memory and storage paths: ${fails.length} failed\n - ${fails.join('\n - ')}`); process.exit(1) }
console.log('build memory and storage paths: the build stays under Vercel\u2019s memory, and storage paths are the member\u2019s own')
