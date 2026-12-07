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
  asBlogLook, asBlogLookColors, themeShowsLooks, themeAtLeast, lookPreviewUrl, blogLookInfo,
} from '../lib/blog-looks'
import { existsSync } from 'node:fs'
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
// Nothing that earns or discloses is ever hidden by a theme. The one thing
// any theme hides is Night's search: the open bar on phones, where its
// search button opens the same search, and that button on computers, where
// the bar is open.
const hidden = Array.from(CSS.matchAll(/([^{}]+)\{[^}]*(display:\s*none|visibility:\s*hidden|opacity:\s*0[;\s])/g)).map((m) => m[1].trim().replace(/^@media[^{]*\{\s*/, ''))
check('a theme hides only Night\'s search bar or its button, never anything that earns or discloses', hidden.length === 2 && hidden.every((sel) => sel === 'body.mvp-look-night .mvp-n-search-toggle' || sel === 'body.mvp-look-night .mvp-n-search'), hidden)
check('Night\'s search is always reachable: the button shows exactly where the bar is hidden', /@media \(max-width: 900px\) \{[^}]*\}\s*body\.mvp-look-night \.mvp-n-search \{ display: none; \}\s*body\.mvp-look-night \.mvp-n-search-toggle \{ display: inline-flex;/.test(CSS))
check('no dashes in the theme’s comments meant for people', !/[–—]/.test(CSS.replace(/\/\*[\s\S]*?\*\//g, '')))

// ── Night's own layout ──
const THEME = 'wp-plugin/mvp-affiliate-theme'
const NIGHT_FILES = ['looks/night/front-page.php', 'looks/night/single.php', 'looks/night/header-bar.php', 'template-parts/sidebar-single.php', 'front-page.php', 'single.php', 'header.php']
check('Night\'s layout files are all there', NIGHT_FILES.every((f) => existsSync(`${THEME}/${f}`)))
const NF = read(`${THEME}/looks/night/front-page.php`)
const NS = read(`${THEME}/looks/night/single.php`)
const NH = read(`${THEME}/looks/night/header-bar.php`)
const SINGLE = read(`${THEME}/single.php`)
check('only Night has its own layout, for its homepage, posts and header, and a missing file falls back to the usual one',
  /\$layouts = \['night' => \['front-page', 'single', 'header-bar'\]\];/.test(FN) && /file_exists\(get_template_directory\(\) \. '\/' \. \$slug \. '\.php'\) \? \$slug : ''/.test(FN))
check('the homepage, posts and header hand over to the theme\'s layout before drawing anything',
  /^<\?php[^\n]*\n(?:[^\n]*\n){0,2}if \(function_exists\('mvp_affiliate_look_template'\) && \(\$mvp_look_tpl = mvp_affiliate_look_template\('front-page'\)\) !== ''\) \{\s*get_template_part\(\$mvp_look_tpl\);\s*return;/.test(read(`${THEME}/front-page.php`))
  && /if \(function_exists\('mvp_affiliate_look_template'\) && \(\$mvp_look_tpl = mvp_affiliate_look_template\('single'\)\) !== ''\) \{\s*get_template_part\(\$mvp_look_tpl\);\s*return;/.test(SINGLE)
  && /mvp_affiliate_look_template\('header-bar'\)\) !== ''\): \?>\s*<\?php get_template_part\(\$mvp_look_hdr/.test(read(`${THEME}/header.php`)))
check('Night\'s header keeps what the theme script and the plugin look for',
  /class="mvp-header mvp-n-header/.test(NH) && /mvp-header-inner/.test(NH) && /class="mvp-nav-menu/.test(NH) && /data-mvp-search-toggle/.test(NH) && /data-mvp-search hidden/.test(NH))
check('Night\'s homepage keeps the plugin\'s hooks on its top tiles', /<section class="mvp-lead mvp-section-picks mvp-n-tiles"/.test(NF))
check('no link inside another link on Night\'s tiles and cards (categories are text)',
  Array.from(NF.matchAll(/<a [^>]*class="mvp-n-(?:tile|card|row)[^"]*"[^>]*>([\s\S]*?)<\/a>/g)).every((m) => !/<a\s/.test(m[1])))
check('Night\'s homepage keeps the newsletter, Pick of the Day and the ad strip',
  /mvp_affiliate_render_pick_of_day\('homepage'\)/.test(NF) && /mvp-ad-strip/.test(NF) && /newsletter/i.test(NF))
check('Night\'s Where to buy shows only for a known store, names it, and says it is an affiliate link',
  /<\?php if \(\$buy_url && \$buy_store\): \?>/.test(NS) && /Check today&rsquo;s price on <\?php echo esc_html\(\$buy_store\); \?>/.test(NS) && /Affiliate link: this site may earn a commission/.test(NS) && /rel="noopener sponsored nofollow"/.test(NS))
check('Night\'s posts keep the phone buy bar naming the store', /mvp-mobile-buy-bar/.test(NS) && /'Check today&rsquo;s price on ' \. esc_html\(\$buy_store\)/.test(NS))
check('every post uses the one shared sidebar, so Night\'s posts keep the same banners and newsletter',
  /get_template_part\('template-parts\/sidebar-single'\)/.test(SINGLE) && /get_template_part\('template-parts\/sidebar-single'\)/.test(NS))
check('no dashes in what Night\'s templates say', !DASH.test([NF, NS, NH].join('\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').replace(/<\?php[\s\S]*?\?>/g, ' ').match(/>[^<>]{3,}</g)?.join(' ') ?? ''))
try {
  for (const f of NIGHT_FILES) execFileSync('php', ['-l', `${THEME}/${f}`], { stdio: 'pipe' })
} catch (e) {
  const err = e as NodeJS.ErrnoException & { stdout?: Buffer }
  if (err.code !== 'ENOENT') check('Night\'s templates are valid PHP', false, String(err.stdout ?? err.message))
}
check('a theme version is compared by number, and an unread one stays unknown', themeAtLeast('1.4.47', '1.4.47') === true && themeAtLeast('1.4.46', '1.4.47') === false && themeAtLeast('1.4.100', '1.4.47') === true && themeAtLeast(null, '1.4.47') === null)

// ── the release that carries it ──
const STYLE = read('wp-plugin/mvp-affiliate-theme/style.css')
check('theme 1.4.47 everywhere it is named; colors from 1.4.46, Night\'s layout from 1.4.47', /Version: 1\.4\.47/.test(STYLE) && WP_VERSIONS.theme.version === '1.4.47' && BLOG_LOOKS_THEME_VERSION === '1.4.46' && blogLookInfo('night').layout?.from === '1.4.47')
try {
  const zipStyle = execFileSync('unzip', ['-p', 'public/mvp-affiliate-theme.zip', 'mvp-affiliate-theme/style.css'], { encoding: 'utf8' })
  const zipCss = execFileSync('unzip', ['-p', 'public/mvp-affiliate-theme.zip', 'mvp-affiliate-theme/assets/css/looks.css'], { encoding: 'utf8' })
  const zipFn = execFileSync('unzip', ['-p', 'public/mvp-affiliate-theme.zip', 'mvp-affiliate-theme/functions.php'], { encoding: 'utf8' })
  const zipOf = (f: string) => execFileSync('unzip', ['-p', 'public/mvp-affiliate-theme.zip', `mvp-affiliate-theme/${f}`], { encoding: 'utf8' })
  check('the download members update from is this theme', /Version: 1\.4\.47/.test(zipStyle) && zipCss === CSS && zipFn === FN)
  check('the download carries Night\'s layout files as they are here', NIGHT_FILES.every((f) => zipOf(f) === read(`${THEME}/${f}`)))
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
check('a theme with its own layout says so, and says when the blog\'s theme is too old for it rather than calling it on',
  /const layoutReady = chosen\.layout \? themeAtLeast\(themeVersion, chosen\.layout\.from\) : true/.test(PICK)
  && /\{chosen\.name\} changes the layout too: \{chosen\.layout\.what\}\./.test(PICK)
  && /own layout shows once the MVP Affiliate theme is updated to \$\{chosen\.layout\.from\}/.test(PICK)
  && /result\?\.kind === 'ok' && ready !== false && layoutReady !== false \? '#15803d'/.test(PICK))
check('no dashes in what the picker says', !DASH.test((PICK.match(/>[^<>{}]{3,}</g) || []).join(' ')))

if (failures.length) { console.error(`blog looks: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('blog looks: six one-click themes, the same in MVP, the theme and its stylesheet; Night with its own layout; Labs only, a known theme only, nothing that earns or discloses hidden, released as theme 1.4.47')
