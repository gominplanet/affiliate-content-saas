// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// SENT IS NOT SHOWN (2026-12-07).
//
// Themes in Blog design said "Saved and sent to your blog: Night." in green on
// a blog that had the MVP Affiliate theme installed but was running another
// theme, where blogLook does nothing. The plugin's /status says which theme is
// active (theme_active); wp-status dropped it. Now it is passed through, and
// the picker says the theme is not in use, before and after saving.
import { readFileSync } from 'node:fs'

const failures: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) failures.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')

const STATUS = read('app/api/wordpress/wp-status/route.ts')
const PAGE = read('app/(dashboard)/customize/page.tsx')
const PICKER = read('components/customize/BlogLookPicker.tsx')
const PLUGIN = read('wp-plugin/mvpaffiliate-platform/mvpaffiliate-platform.php')

check('the plugin reports whether the MVP theme is the active one', /'theme_active'\s*=>\s*\(get_stylesheet\(\) === 'mvp-affiliate-theme'\)/.test(PLUGIN))
check('wp-status passes it on', /active: typeof s\.theme_active === 'boolean' \? s\.theme_active : null/.test(STATUS))
check('Blog design reads it and hands it to Themes', /setThemeActive\(typeof d\?\.theme\?\.active === 'boolean' \? d\.theme\.active : null\)/.test(PAGE) && /themeActive=\{themeActive\}/.test(PAGE))
const save = PICKER.slice(PICKER.indexOf('async function save()'), PICKER.indexOf('const tone ='))
check('a save to a blog not using the theme is not reported as shown', /if \(themeActive === false\) \{\s*\n\s*setResult\(\{ kind: 'wp-failed'/.test(save) && save.indexOf('themeActive === false') < save.indexOf("kind: 'ok'"))
check('and the card says it before anyone saves', /\{themeActive === false && \(/.test(PICKER) && /Your blog is not using the MVP Affiliate theme, so themes do not show on it/.test(PICKER))
check('no dashes in the new words', !/[–—]/.test((PICKER.match(/not using the MVP Affiliate theme[^`'"]*/g) || []).join(' ')))

if (failures.length) {
  console.error(`test-theme-active-report: ${failures.length} failed`)
  for (const f of failures) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log('test-theme-active-report: all checks passed')
