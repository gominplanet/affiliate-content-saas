// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ONE-CLICK BLOG THEMES (Seb, 2026-12-07: "build it behind labs for all 6, and
// I'll test it out. And then we might add way more than 6"). The list in
// lib/blog-looks, the theme's list in functions.php and the styles in
// looks.css must agree, so adding a seventh theme is three edits this test
// holds together. Labs only, a known theme only, nothing that hides the
// disclosure or the store-named buy buttons, and the theme release that
// carries it.

import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import {
  BLOG_LOOKS, BLOG_LOOK_IDS, BLOG_LOOK_DEFAULT, BLOG_LOOKS_THEME_VERSION,
  asBlogLook, asBlogLookColors, themeShowsLooks, lookPreviewUrl,
} from '../lib/blog-looks'
import { canUsePreview } from '../lib/labs-preview'
import { WP_VERSIONS } from '../lib/wp-versions'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 300)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[–—]| - /

// ── the list ──
check('six themes, Editorial first and the default', BLOG_LOOK_IDS.join(',') === 'editorial,magazine,clean,night,home,deals' && BLOG_LOOK_DEFAULT === 'editorial')
check('each says who it suits, in words with no dashes', BLOG_LOOKS.every((l) => l.name && l.forWho.length > 8 && !DASH.test(l.forWho + l.name)))
check('a saved or posted value is read as a known theme, else Editorial', asBlogLook('night') === 'night' && asBlogLook('Night') === 'editorial' && asBlogLook('x" onload="y') === 'editorial' && asBlogLook(undefined) === 'editorial')
check('the theme’s own colors unless brand is chosen', asBlogLookColors('brand') === 'brand' && asBlogLookColors('theme') === 'theme' && asBlogLookColors(undefined) === 'theme' && asBlogLookColors('red') === 'theme')
check('an old theme is said as old, an unread one as unknown, never as ready', themeShowsLooks('1.4.45') === false && themeShowsLooks('1.4.46') === true && themeShowsLooks('1.5.0') === true && themeShowsLooks('2') === true && themeShowsLooks(null) === null && themeShowsLooks('') === null && themeShowsLooks('beta') === null)
check('a preview link opens that page with the theme, never a non-web address', lookPreviewUrl('https://blog.example/', 'night') === 'https://blog.example/?mvp_look=night' && lookPreviewUrl('https://blog.example/post/?a=1', 'deals') === 'https://blog.example/post/?a=1&mvp_look=deals' && lookPreviewUrl('javascript:alert(1)', 'night') === null && lookPreviewUrl(null, 'night') === null)

// ── the theme agrees with the list ──
const FN = read('wp-plugin/mvp-affiliate-theme/functions.php')
const block = FN.slice(FN.indexOf('function mvp_affiliate_blog_looks()'), FN.indexOf('];', FN.indexOf('function mvp_affiliate_blog_looks()')))
const phpIds = Array.from(block.matchAll(/'([a-z]+)'\s*=>/g)).map((m) => m[1])
check('the theme knows exactly these themes, in this order', phpIds.join(',') === BLOG_LOOK_IDS.join(','), phpIds)
const CSS = read('wp-plugin/mvp-affiliate-theme/assets/css/looks.css')
for (const id of BLOG_LOOK_IDS.filter((x) => x !== 'editorial')) {
  check(`looks.css styles ${id}, with its own colors as a choice`, CSS.includes(`body.mvp-look-${id} {`) && CSS.includes(`body.mvp-look-${id}.mvp-look-own-colors {`))
}
check('Editorial is the theme as it was: no class, no extra file', !CSS.includes('mvp-look-editorial') && /if \(\$look !== 'editorial'\) \{\s*\$classes\[\] = 'mvp-look-' \. \$look;/.test(FN) && /if \(\$look !== 'editorial'\) \{\s*\$look_fonts/.test(FN))
check('a preview or saved value becomes a class only when it is a known theme', /\$want = sanitize_key\(wp_unslash\(\(string\) \$_GET\['mvp_look'\]\)\);\s*if \(isset\(\$looks\[\$want\]\)\) return \$want;/.test(FN) && /return isset\(\$looks\[\$saved\]\) \? \$saved : 'editorial';/.test(FN))
check('Night keeps a brand color readable on dark, from the brand color under its own name', /--mvp-brand-primary:%s/.test(FN) && /body\.mvp-look-night:not\(\.mvp-look-own-colors\) \{ --mvp-primary: color-mix\(in srgb, var\(--mvp-brand-primary/.test(CSS))
check('Night keeps text dark inside a post box that brings its own light background', /body\.mvp-look-night \.gr-cta-card,[\s\S]*?\{ color: #1a1a1a; \}/.test(CSS))
// Nothing that earns or discloses is ever hidden by a theme.
const hidden = Array.from(CSS.matchAll(/([^{}]+)\{[^}]*(display:\s*none|visibility:\s*hidden|opacity:\s*0[;\s])/g)).map((m) => m[1].trim())
check('no theme hides anything at all (disclosure, buy buttons, ads included)', hidden.length === 0, hidden)
check('no dashes in the theme’s comments meant for people', !/[–—]/.test(CSS.replace(/\/\*[\s\S]*?\*\//g, '')))

// ── the release that carries it ──
const STYLE = read('wp-plugin/mvp-affiliate-theme/style.css')
check('theme 1.4.46 everywhere it is named', /Version: 1\.4\.46/.test(STYLE) && WP_VERSIONS.theme.version === '1.4.46' && BLOG_LOOKS_THEME_VERSION === '1.4.46')
try {
  const zipStyle = execFileSync('unzip', ['-p', 'public/mvp-affiliate-theme.zip', 'mvp-affiliate-theme/style.css'], { encoding: 'utf8' })
  const zipCss = execFileSync('unzip', ['-p', 'public/mvp-affiliate-theme.zip', 'mvp-affiliate-theme/assets/css/looks.css'], { encoding: 'utf8' })
  const zipFn = execFileSync('unzip', ['-p', 'public/mvp-affiliate-theme.zip', 'mvp-affiliate-theme/functions.php'], { encoding: 'utf8' })
  check('the download members update from is this theme', /Version: 1\.4\.46/.test(zipStyle) && zipCss === CSS && zipFn === FN)
} catch (e) {
  check('the theme zip can be read', false, e instanceof Error ? e.message : String(e))
}

// ── Labs, and the save ──
check('Labs, admin only', canUsePreview('blog_looks', 'admin') && !canUsePreview('blog_looks', 'pro') && !canUsePreview('blog_looks', 'trial'))
const ROUTE = read('app/api/wordpress/customizations/route.ts')
check('the save keeps a theme only from someone Labs opens it to, and only a known one',
  /if \(!canUsePreview\('blog_looks', \(existingRow as \{ tier\?: string \} \| null\)\?\.tier\)\) \{\s*delete posted\.blogLook\s*delete posted\.blogLookColors/.test(ROUTE)
  && /posted\.blogLook = asBlogLook\(posted\.blogLook\)/.test(ROUTE) && /posted\.blogLookColors = asBlogLookColors\(posted\.blogLookColors\)/.test(ROUTE)
  && ROUTE.indexOf("'blogLook' in posted") < ROUTE.indexOf('const customizations = { ...existing, ...posted }'))
const PAGE = read('app/(dashboard)/customize/page.tsx')
check('Blog design shows Themes only where Labs opens it', /\{canUsePreview\('blog_looks', viewerTier\) && !loading && \(\s*<BlogLookPicker/.test(PAGE))
check('the page’s own Save never undoes a theme picked since it loaded', /delete body\.blogLook\s*delete body\.blogLookColors\s*const res = await fetch\('\/api\/wordpress\/customizations'/.test(PAGE) && /body: JSON\.stringify\(body\)/.test(PAGE))
check('the blog’s theme version and address come from the status check', /setThemeVer\(d\?\.theme\?\.installed \?\? null\)/.test(PAGE) && /siteUrl: wpBase,/.test(read('app/api/wordpress/wp-status/route.ts')))
const PICK = read('components/customize/BlogLookPicker.tsx')
check('the picker sends only the theme and its colors, with a deadline', /body: JSON\.stringify\(\{ blogLook: look, blogLookColors: colors \}\)/.test(PICK) && /signal: AbortSignal\.timeout\(60_000\)/.test(PICK))
check('what happened is said: on the blog, refused by the blog, no blog, or a theme too old to show it',
  /Saved and sent to your blog: /.test(PICK) && /Saved in MVP, but your blog did not take it: /.test(PICK) && /No WordPress blog is connected, so nothing changed on a blog/.test(PICK) && /which has no themes: update the MVP Affiliate theme/.test(PICK))
check('the picker’s cards are real buttons that say which is on', /<button key=\{l\.id\} type="button" aria-pressed=\{on\}/.test(PICK) && /On your blog/.test(PICK))
check('its preview button names the store', /Check price on Amazon/.test(PICK))
check('no dashes in what the picker says', !DASH.test((PICK.match(/>[^<>{}]{3,}</g) || []).join(' ')))

if (failures.length) { console.error(`blog looks: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('blog looks: six one-click themes, the same in MVP, the theme and its stylesheet; Labs only, a known theme only, nothing hidden, released as theme 1.4.46')
