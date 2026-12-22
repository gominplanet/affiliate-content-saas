// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TEAM-MEMBER GUARDS ASK SUPABASE WHO IS SIGNED IN (2026-12-22). The
// middleware's session comes from the browser's cookie unchecked; reading its
// user made Supabase warn in Vercel's log on every owner-only page. The guards
// use auth.getUser() on their own paths only, and nothing reads session.user.
import { readFileSync } from 'node:fs'

const M = readFileSync('middleware.ts', 'utf8')
const fails: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) fails.push(name) }
check('nothing reads the unchecked session\u2019s user', !/session\.user/.test(M))
check('the guards ask Supabase, and a failed ask lets the page decide', /const checkedUserId = async \(\): Promise<string \| null> => \{\n\s*try \{ return \(await supabase\.auth\.getUser\(\)\)\.data\.user\?\.id \?\? null \} catch \{ return null \}/.test(M)
  && (M.match(/const uid = await checkedUserId\(\)/g) || []).length === 2 && (M.match(/\.eq\('member_user_id', uid\)/g) || []).length === 2)
check('only the guarded paths ask, never every page', M.indexOf('const uid = await checkedUserId()') > M.indexOf('if (session && /^\\/api\\/auth\\/') && M.lastIndexOf('const uid = await checkedUserId()') > M.indexOf('if (session && isPathBlockedForVa(pathname))'))
check('a team member is still sent away from owner-only pages', /url\.searchParams\.set\('blocked', pathname\.split\('\/'\)\[1\] \|\| 'page'\)/.test(M) && /vaOwnerConnects: true/.test(M))
if (fails.length) { console.error(`middleware user: ${fails.length} failed\n - ${fails.join('\n - ')}`); process.exit(1) }
console.log('middleware user: the team-member guards ask Supabase, nothing reads the unchecked session user')
