// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A DELETE BY POST NUMBER STAYS ON ITS OWN BLOG (2026-12-07).
//
// WordPress numbers posts per site, so a creator with two blogs has two post
// 7s. The All posts list (the default blog's posts) deletes by that number, and
// /api/blog/delete looked the number up across every blog: it could delete the
// post on the wrong blog (force=true, no trash), and it removed every MVP row
// with that number, on any blog. The list also matched its rows to MVP by
// number first, so a social push from it could go out for the other blog's
// post. Static checks on the route and the page.
import { readFileSync } from 'node:fs'

const failures: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) failures.push(name) }
const live = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*(?:\/\/|\*)/.test(l)).join('\n')

const DEL = live(readFileSync('app/api/blog/delete/route.ts', 'utf8'))
const byNumber = DEL.slice(DEL.indexOf('} else if (wpPostId) {'), DEL.indexOf('const site = await getWordPressCredentials('))
check('a number alone is the default blog\'s post, the blog the All posts list shows', /const def = await getWordPressCredentials\(supabase, user\.id, null\)/.test(byNumber) && /resolvedSiteId = defaultSiteId/.test(byNumber))
check('it is never looked up by number across every blog', !/\.eq\('wordpress_post_id', wpPostId\)/.test(byNumber))
const rowsPart = DEL.slice(DEL.indexOf('} else if (resolvedWpPostId) {'))
check('only that blog\'s rows for the number are removed (or rows from before blogs were tracked)', /rowsQ\.or\(`wordpress_site_id\.eq\.\$\{defaultSiteId\},wordpress_site_id\.is\.null`\)/.test(rowsPart) && /\.delete\(\)\.in\('id', ids\)/.test(rowsPart))
check('their pending social pushes are cancelled with them', /from\('scheduled_posts'\)\.delete\(\)\s*\n?\s*\.in\('blog_post_id', ids\)/.test(rowsPart))
check('the old blog-wide delete by number is gone', !/\.delete\(\)\s*\n\s*\.eq\('wordpress_post_id', resolvedWpPostId\)/.test(DEL))

const PAGE = readFileSync('app/(dashboard)/content/page.tsx', 'utf8')
check('the All posts list matches a post to MVP by its address first, which is per blog', /mvpId: idByUrl\[urlKey\] \?\? idByWpId\[p\.id\] \?\? null/.test(PAGE) && /posted: postedByUrl\[urlKey\] \?\? postedByWpId\[p\.id\] \?\? \[\]/.test(PAGE))

if (failures.length) {
  console.error(`test-blog-delete-scope: ${failures.length} failed`)
  for (const f of failures) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log('test-blog-delete-scope: all checks passed')
