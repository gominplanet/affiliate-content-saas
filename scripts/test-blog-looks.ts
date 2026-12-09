// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ONE-CLICK BLOG THEMES (Seb, 2026-12-07: "build it behind labs for all 6, and
// I'll test it out. And then we might add way more than 6"). The list in
// lib/blog-looks, the theme's list in functions.php and the styles in
// looks.css must agree, so adding a seventh theme is three edits this test
// holds together. Every member (out of Labs since 2026-12-07), a known theme only, nothing that hides the
// disclosure or the store-named buy buttons, and the theme release that
// carries it.

import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import {
  BLOG_LOOKS, BLOG_LOOK_IDS, BLOG_LOOK_DEFAULT, BLOG_LOOKS_THEME_VERSION,
  asBlogLook, asBlogLookColors, themeShowsLooks, themeAtLeast, lookPreviewUrl, blogLookInfo,
} from '../lib/blog-looks'
import { existsSync } from 'node:fs'
import { WP_VERSIONS } from '../lib/wp-versions'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 300)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const DASH = /[–—]| - /
const MASTHEAD_IDS = ['ledger', 'pop', 'guide', 'glow', 'luxe', 'trail', 'playroom', 'notebook', 'board', 'workshop', 'pulse', 'pantry', 'greenhouse', 'arcade', 'paws', 'grid'] as const

// ── the list ──
check('twenty-two themes, Editorial first and the default', BLOG_LOOK_IDS.join(',') === 'editorial,magazine,clean,night,home,deals,ledger,pop,guide,glow,luxe,trail,playroom,notebook,board,workshop,pulse,pantry,greenhouse,arcade,paws,grid' && BLOG_LOOK_DEFAULT === 'editorial')
check('a look with its own layout says what changes and the theme release that has it', BLOG_LOOKS.filter((l) => l.layout).map((l) => l.id).join(',') === 'night,ledger,pop,guide,glow,luxe,trail,playroom,notebook,board,workshop,pulse,pantry,greenhouse,arcade,paws,grid' && BLOG_LOOKS.every((l) => !l.layout || (/^\d+\.\d+\.\d+$/.test(l.layout.from) && l.layout.what.length > 20 && !DASH.test(l.layout.what))))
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
const MAY_HIDE = [
  'body.mvp-look-night .mvp-n-search-toggle', 'body.mvp-look-night .mvp-n-search',
  '.mvp-m-header--box .mvp-m-search-toggle', '.mvp-m-header--box .mvp-m-search', '.mvp-m-date',
]
check('a theme hides only a search box or its button (each covers the other) or the masthead date on phones, never anything that earns or discloses', hidden.length === MAY_HIDE.length && hidden.every((sel) => MAY_HIDE.includes(sel)), hidden)
check('the masthead\'s search is always reachable: its button shows exactly where the box is hidden', /\.mvp-m-header--box \.mvp-m-search-toggle \{ display: none; \}/.test(CSS) && /@media \(max-width: 900px\) \{[^}]*\}[\s\S]*?\.mvp-m-header--box \.mvp-m-search \{ display: none; \}\s*\.mvp-m-header--box \.mvp-m-search-toggle \{ display: inline-flex; \}/.test(CSS))
check('Night\'s search is always reachable: the button shows exactly where the bar is hidden', /@media \(max-width: 900px\) \{[^}]*\}\s*body\.mvp-look-night \.mvp-n-search \{ display: none; \}\s*body\.mvp-look-night \.mvp-n-search-toggle \{ display: inline-flex;/.test(CSS))
check('no dashes in the theme’s comments meant for people', !/[–—]/.test(CSS.replace(/\/\*[\s\S]*?\*\//g, '')))

// ── Night's own layout ──
const THEME = 'wp-plugin/mvp-affiliate-theme'
const NIGHT_FILES = ['looks/night/front-page.php', 'looks/night/single.php', 'looks/night/header-bar.php', 'template-parts/sidebar-single.php', 'front-page.php', 'single.php', 'header.php',
  'inc/looks-layout.php', 'looks/shared/header-masthead.php', 'looks/shared/single.php',
  ...MASTHEAD_IDS.map((id) => `looks/${id}/front-page.php`)]
check('every layout file is there', NIGHT_FILES.every((f) => existsSync(`${THEME}/${f}`)))
// ── the five masthead looks ──
const LL = read(`${THEME}/inc/looks-layout.php`)
const MH = read(`${THEME}/looks/shared/header-masthead.php`)
const PS = read(`${THEME}/looks/shared/single.php`)
const FRONTS = MASTHEAD_IDS.map((id) => [id, read(`${THEME}/looks/${id}/front-page.php`)] as const)
check('the shared pieces load with the theme', /require_once get_template_directory\(\) \. '\/inc\/looks-layout\.php';/.test(FN))
check('every masthead homepage keeps the plugin\'s hooks, the newsletter, Pick of the Day and the ad strip, and draws stories through the one shared story',
  FRONTS.every(([, src]) => /<section class="mvp-lead mvp-section-picks mvp-lk-top">/.test(src) && /mvp_look_middle\(\$P\);/.test(src) && /mvp_look_newsletter\('footer'\);/.test(src) && /new MVP_Look_Posts\(\)/.test(src) && !/<a\s/.test(src)),
  FRONTS.filter(([, src]) => !/mvp_look_middle\(\$P\);/.test(src)).map(([id]) => id))
check('the slots in between are the standard homepage\'s, in its order', /mvp_look_newsletter\('before_pick'\);\s*mvp_look_pick_of_day\(\$posts\);\s*mvp_look_newsletter\('after_pick'\);\s*mvp_look_ad_strip\(\);\s*mvp_look_newsletter\('after_ads'\);/.test(LL)
  && /\$enabled = !array_key_exists\('homepageAdsEnabled', \$data\) \|\| \$data\['homepageAdsEnabled'\] !== false;/.test(LL) && /rel="noopener sponsored" class="mvp-ad-slot mvp-ad-slot-filled"/.test(LL))
const STORY = LL.slice(LL.indexOf('function mvp_look_story('), LL.indexOf("if (!function_exists('mvp_look_head'))"))
check('a story is one link: the category is text, never a link inside the link', /echo '<a class="mvp-ls-link" href="'/.test(STORY) && (STORY.match(/<a /g) || []).length === 1 && /'<span class="mvp-ls-kicker">' \. esc_html\(\$kicker\)/.test(STORY))
check('every post is shown once on a masthead homepage, featured picks first', /public function hero\(\): int/.test(LL) && /foreach \(array_slice\(\$this->featured, 1\) as \$fid\)/.test(LL) && /'exclude'\s+=> \$this->used,/.test(LL))
check('the masthead keeps what the theme script and the plugin look for, and the usual menu', /class="mvp-header mvp-m-header/.test(MH) && /mvp-header-inner/.test(MH) && /class="mvp-nav-menu/.test(MH) && /data-mvp-search-toggle/.test(MH) && /data-mvp-search hidden/.test(MH) && /wp_list_categories\(/.test(MH))
check('the masthead knows each masthead look', MASTHEAD_IDS.every((id) => new RegExp(`'${id}'\\s+=> \\['search' =>`).test(MH)))
check('category buttons name their category and its post count, and link to it', /'<span class="mvp-ct-name">' \. esc_html\(\$c->name\)/.test(LL) && /_n\('%d post', '%d posts', \$n, 'mvp-affiliate'\)/.test(LL) && /esc_url\(get_category_link\(\$c->term_id\)\)/.test(LL))
check('a masthead post shows Where to buy only for a known store, names it, says it is an affiliate link, keeps the phone bar and the shared sidebar',
  /<\?php if \(\$buy_url && \$buy_store\): \?>/.test(PS) && /Check today&rsquo;s price on <\?php echo esc_html\(\$buy_store\); \?>/.test(PS) && /Affiliate link: this site may earn a commission/.test(PS) && /rel="noopener sponsored nofollow"/.test(PS)
  && /mvp-mobile-buy-bar/.test(PS) && /get_template_part\('template-parts\/sidebar-single'\)/.test(PS))
check('a masthead post keeps the featured image off, like the usual post (the review video shows it)', !/the_post_thumbnail|get_the_post_thumbnail/.test(PS))
check('no dashes in what the masthead looks say', !DASH.test([LL, MH, PS, ...FRONTS.map(([, s]) => s)].join('\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').replace(/\/\*\*[\s\S]*?\*\//g, '').match(/(?:__|esc_html_e|esc_html__)\('[^']*'/g)?.join(' ') ?? ''))
// ── posts take the look too (1.4.50) ──
const VARIANTS = PS.slice(PS.indexOf('$mvp_post_variants = ['), PS.indexOf('];', PS.indexOf('$mvp_post_variants = [')))
check('every masthead look picks how its post title sits: band, center or hero', MASTHEAD_IDS.every((id) => new RegExp(`'${id}' => '(band|center|hero)'`).test(VARIANTS)) && /<main class="mvp-main mvp-single mvp-p-single mvp-p--<\?php echo esc_attr\(\$mvp_post_variant\); \?>">/.test(PS))
check('every look but Editorial frames the post boxes and styles quotes, lists and links its own way', /body\[class\*="mvp-look-"\] \.mvp-single-body \.gr-verdict-box,\s*body\[class\*="mvp-look-"\] \.mvp-single-body \.gr-scorecard,\s*body\[class\*="mvp-look-"\] \.mvp-single-body \.gr-cta-card \{/.test(CSS) && /\.mvp-single-body blockquote \{/.test(CSS) && /\.mvp-single-body ul li::marker/.test(CSS))
check('each look with its own layout sets its own post headings', MASTHEAD_IDS.every((id) => CSS.includes(`body.mvp-look-${id} .mvp-single-body h2`)))
check('the buy buttons inside posts keep the creator\'s own color and words: no look restyles them', !/\.gr-cta-btn[^{]*\{[^}]*(background|color)/.test(CSS.slice(CSS.indexOf('POSTS: every look restyles'))) && !/\.gr-price-strip-btn[^{]*\{[^}]*background/.test(CSS))
check('a dark look keeps the post boxes light with dark text', /body\.mvp-look-night \{ --pk-box-bg: #f4f5f7; --pk-box-ink: #1a1a1a;/.test(CSS) && /--pk-box-bg: #f3f1ff; --pk-box-ink: #14112b;/.test(CSS) && /body\.mvp-look-arcade \.gr-cta-card,[\s\S]*?\{ color: #14112b; \}/.test(CSS))
check('the first heading is a tinted card only for the looks that keep the usual post headings', /:is\(body\.mvp-look-magazine, body\.mvp-look-clean, body\.mvp-look-home, body\.mvp-look-deals, body\.mvp-look-night\) \.mvp-single-body > h2:first-of-type \{/.test(CSS) && MASTHEAD_IDS.every((id) => CSS.includes(`body.mvp-look-${id}, `) || CSS.includes(`body.mvp-look-${id})`)))
const PICKSRC = read('components/customize/BlogLookPicker.tsx')
check('each look with its own layout is drawn with that layout on its card', BLOG_LOOKS.filter((l) => l.layout).every((l) => l.preview.sketch && l.preview.sketch !== 'standard') && ['tiles', 'paper', 'pop', 'trio', 'tall', 'wide', 'fullbleed', 'bubbles', 'column', 'masonry', 'log', 'split', 'plates', 'arches', 'neon', 'stickers', 'index'].every((s) => PICKSRC.includes(`sketch === '${s}'`)))
const NF = read(`${THEME}/looks/night/front-page.php`)
const NS = read(`${THEME}/looks/night/single.php`)
const NH = read(`${THEME}/looks/night/header-bar.php`)
const SINGLE = read(`${THEME}/single.php`)
const LAYOUTS = FN.slice(FN.indexOf('function mvp_affiliate_look_template('), FN.indexOf("return file_exists(get_template_directory() . '/' . $slug . '.php') ? $slug : '';"))
const layoutIds = Array.from(LAYOUTS.matchAll(/^\s+'([a-z]+)'\s+=> \[/gm)).map((m) => m[1])
check('the looks with their own layout are exactly those that say so in MVP', layoutIds.join(',') === BLOG_LOOKS.filter((l) => l.layout).map((l) => l.id).join(','), layoutIds)
check('Night has its own homepage, post and header; every masthead look its own homepage and the shared masthead and post',
  /'night'\s+=> \['front-page' => 'looks\/night\/front-page', 'single' => 'looks\/night\/single', 'header-bar' => 'looks\/night\/header-bar'\]/.test(LAYOUTS)
  && MASTHEAD_IDS.every((id) => new RegExp(`'${id}'\\s+=> \\['front-page' => 'looks/${id}/front-page'\\] \\+ \\$masthead`).test(LAYOUTS))
  && /\$masthead = \['front-page' => '', 'single' => 'looks\/shared\/single', 'header-bar' => 'looks\/shared\/header-masthead'\];/.test(LAYOUTS))
check('a page with no layout of its own, or a missing file, falls back to the usual one', /\$slug = \(string\) \(\$layouts\[\$look\]\[\$page\] \?\? ''\);\s*if \(\$slug === ''\) return '';/.test(LAYOUTS) && /return file_exists\(get_template_directory\(\) \. '\/' \. \$slug \. '\.php'\) \? \$slug : '';/.test(FN))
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

// ── every word readable on every look (1.4.51) ──
// The full measure is scripts/theme-audit (every text against what is really behind it, all 22
// looks, home and post, computer and phone). These pin the fixes it led to.
const MAIN = read(`${THEME}/assets/css/main.css`)
check('a post table header cell sets its text colour with its background (Arcade showed dark on dark)', /\.mvp-single-body th \{ background: var\(--mvp-bg-soft\); color: var\(--mvp-text\);/.test(MAIN))
check('the At a glance rows fill the box and keep two columns on phones, every cell with its own colours',
  /\.mvp-single-body table\.gr-specs-table > tbody \{ display: table; width: 100%;/.test(MAIN)
  && /\.mvp-single-body table\.gr-specs-table th \{ display: table-cell; background: #f3f3f5; color: #1d1d1f; \}/.test(MAIN)
  && /body\[class\*="mvp-look-"\] \.mvp-single-body table\.gr-specs-table th \{ background: var\(--pk-th-bg, [^;]+\); color: var\(--pk-th-ink, var\(--pk-box-ink, #1a1a1a\)\);/.test(CSS)
  && /body\[class\*="mvp-look-"\] \.mvp-single-body table\.gr-specs-table tr td:first-child \{ background: transparent; color: var\(--pk-box-ink, #1a1a1a\); \}/.test(CSS))
check('dark looks draw their header cells light with dark words, like their boxes', /--pk-th-bg: #e4e7ec; --pk-th-ink: #1a1a1a;/.test(CSS) && /--pk-th-bg: #e2ddff; --pk-th-ink: #14112b;/.test(CSS))
check('phone table cards on Night and Arcade carry light words', ['night', 'arcade'].every((id) => new RegExp(`body\\.mvp-look-${id} \\.mvp-single-body table tr td \\{ color: #[cd]`).test(CSS)))
check('words on the brand colour are worked out for it, dark on light colours', /--mvp-on-primary:%s;--mvp-on-primary-lifted:%s;/.test(FN) && /mvp_affiliate_readable_fg\(\$primary\),\s*mvp_affiliate_readable_fg\(mvp_affiliate_mix_white\(\$primary, 0\.6\)\),/.test(FN)
  && /return \$with_dark > \$with_light \? \$dark : \$light;/.test(FN) && /\.mvp-p-buy-btn \{[^}]*background: var\(--mvp-primary\); color: var\(--mvp-on-primary, #ffffff\);/.test(CSS)
  && /body\.mvp-look-own-colors \{ --mvp-on-primary: #ffffff; \}/.test(CSS) && /body\.mvp-look-arcade\.mvp-look-own-colors \{ --mvp-on-primary: #14112b; \}/.test(CSS))
check('the phone buy bar has dark words on its orange', /background: #ff9500;\s*color: #1d1d1f;/.test(MAIN))
check('the title band colours every byline piece, the read time and date too', /\.mvp-p--hero \.mvp-p-hero \.mvp-byline-readtime,/.test(CSS) && /\.mvp-p--hero \.mvp-p-hero \.mvp-byline-date,/.test(CSS))
check('overlay headlines sit on a shade behind the words as well as over the picture', /\.mvp-ls--overlay \.mvp-ls-text \{[^}]*background: linear-gradient\(180deg, rgba\(0, 0, 0, 0\) 0, rgba\(0, 0, 0, 0\.55\) 14px/.test(CSS))
check('the muted grey reads on white and the soft grey', /--mvp-text-dim: {7}#6e6e76;/.test(MAIN) && !/#8a8a93/.test(MAIN))
check('the video label follows the page text, not a fixed grey', /\.gr-video-label \{[^}]*color: var\(--mvp-text-muted\); \}/.test(MAIN))
check('pieces with no background of their own take the look\'s words (FAQ), and words in the light boxes take the box ink', /body\[class\*="mvp-look-"\] \.mvp-single-body \.mvp-faq-q \{ color: var\(--mvp-text\); \}/.test(CSS) && /:is\(\.gr-verdict-box, \.gr-scorecard, \.gr-cta-card\) :is\(p, li, span, strong, em, td\) \{ color: inherit; \}/.test(CSS))
check('the reviewed-by line follows the page, the price buttons get dark words on their orange, the plugin greys are darker', /\.mvp-single-body \.gr-post-meta \{ color: var\(--mvp-text-muted\) !important;/.test(MAIN) && /\.mvp-single-body \.gr-price-strip-btn,\s*#mvp-sticky-cta \.mvp-sc-btn \{ color: #111111 !important; \}/.test(MAIN) && /\.mvp-single-body \[style\*="color:#86868b"\] \{ color: #5d5d65 !important; \}/.test(MAIN))
check('phone comparison cards keep the highlighted column dark on its yellow in Night and Arcade', ['night', 'arcade'].every((id) => CSS.includes(`body.mvp-look-${id} .mvp-single-body table tr td.gr-vs-this { color: #1a1a1a; }`)))
check('form hints use the field\'s own words, faded; header search keeps the header colour', /input::placeholder,\s*body\[class\*="mvp-look-"\] textarea::placeholder \{ color: currentColor; opacity: 0\.66; \}/.test(CSS))

// ── the whole thumbnail in every look (1.4.52) ──
// Seb, 2026-12-09: "most thumbnails that users will create with MVP are 16:9
// ... when you bring those into a theme like this, it cuts off the edges".
const LAY = read('wp-plugin/mvp-affiliate-theme/inc/looks-layout.php'), NIGHT = read('wp-plugin/mvp-affiliate-theme/looks/night/front-page.php'), NIGHT_POST = read('wp-plugin/mvp-affiliate-theme/looks/night/single.php')
check('a blurred copy of the same picture sits behind every look picture, hidden from screen readers', /function mvp_look_fill\(int \$pid, string \$size\): string/.test(LAY) && /\['class' => 'mvp-fill', 'alt' => '', 'aria-hidden' => 'true'/.test(LAY) && (LAY.match(/\$fill \. \$img/g) || []).length === 2)
check('Night’s tiles, cards and rows carry it too', (NIGHT.match(/mvp_look_fill\(/g) || []).length === 4 && /mvp_look_fill\(\(int\) get_the_ID\(\), 'mvp-card'\)/.test(NIGHT_POST))
check('every look shows the thumbnail whole over its fill, never cut to the frame', /\.mvp-ls-img > img \{ position: relative; z-index: 1; object-fit: contain; \}/.test(CSS) && /\.mvp-ls-img > img\.mvp-fill \{ position: absolute; inset: 0; z-index: 0; object-fit: cover; filter: blur\(16px\)/.test(CSS) && /body\.mvp-look-night \.mvp-n-tile-img > img \{ z-index: 1; object-fit: contain;/.test(CSS) && /body\.mvp-look-night \.mvp-n-row-img > img \{ position: relative; z-index: 1; object-fit: contain; \}/.test(CSS))
check('no 16:10 frame is left: they are 16:9, the shape of the thumbnails', !/aspect-ratio: 16 \/ 10/.test(CSS))
check('round plates hold it inside the circle, arches at their foot, headline cards at the top, Pop’s print with no fill on its mat', /\.mvp-pantry-list \.mvp-ls-img > img:not\(\.mvp-fill\) \{ width: 87%; margin: 0 auto; \}/.test(CSS) && /\.mvp-gh-front \.mvp-ls-img > img:not\(\.mvp-fill\) \{ object-position: center bottom; \}/.test(CSS) && /\.mvp-ls--overlay \.mvp-ls-img > img:not\(\.mvp-fill\) \{ object-position: center top; \}/.test(CSS) && /\.mvp-pop-center \.mvp-ls-img > img\.mvp-fill \{ inset: 14px; width: calc\(100% - 28px\); height: calc\(100% - 28px\); filter: none; transform: none; \}/.test(CSS) && /\.mvp-pop-center \.mvp-ls-img img \{ aspect-ratio: 16 \/ 9; \}/.test(CSS))
check('the theme makes its card pictures 16:9, so the whole thumbnail is in the file', /add_image_size\('mvp-card',\s+640,\s+360, true\)/.test(FN) && /add_image_size\('mvp-card-large', 1200, 675, true\)/.test(FN))

// ── the release that carries it ──
const STYLE = read('wp-plugin/mvp-affiliate-theme/style.css')
check('theme 1.4.52 everywhere it is named; each look\'s layout from the release that added it', /Version: 1\.4\.52/.test(STYLE) && WP_VERSIONS.theme.version === '1.4.52' && BLOG_LOOKS_THEME_VERSION === '1.4.46' && blogLookInfo('night').layout?.from === '1.4.47' && (['ledger', 'pop', 'guide', 'glow', 'luxe'] as const).every((id) => blogLookInfo(id).layout?.from === '1.4.48') && (['trail', 'playroom', 'notebook', 'board', 'workshop', 'pulse'] as const).every((id) => blogLookInfo(id).layout?.from === '1.4.49') && (['pantry', 'greenhouse', 'arcade', 'paws', 'grid'] as const).every((id) => blogLookInfo(id).layout?.from === '1.4.50'))
try {
  const zipStyle = execFileSync('unzip', ['-p', 'public/mvp-affiliate-theme.zip', 'mvp-affiliate-theme/style.css'], { encoding: 'utf8' })
  const zipCss = execFileSync('unzip', ['-p', 'public/mvp-affiliate-theme.zip', 'mvp-affiliate-theme/assets/css/looks.css'], { encoding: 'utf8' })
  const zipFn = execFileSync('unzip', ['-p', 'public/mvp-affiliate-theme.zip', 'mvp-affiliate-theme/functions.php'], { encoding: 'utf8' })
  const zipOf = (f: string) => execFileSync('unzip', ['-p', 'public/mvp-affiliate-theme.zip', `mvp-affiliate-theme/${f}`], { encoding: 'utf8' })
  check('the download members update from is this theme', /Version: 1\.4\.52/.test(zipStyle) && zipCss === CSS && zipFn === FN && zipOf('assets/css/main.css') === MAIN)
  check('the download carries every layout file as it is here', NIGHT_FILES.every((f) => zipOf(f) === read(`${THEME}/${f}`)))
} catch (e) {
  check('the theme zip can be read', false, e instanceof Error ? e.message : String(e))
}

// ── every member, and the save ──
const LABS = read('lib/labs-preview.ts')
check('Themes are out of Labs: no Labs switch left for them', !/'blog_looks'/.test(LABS) && !/blog_looks:/.test(LABS))
const ROUTE = read('app/api/wordpress/customizations/route.ts')
check('the save keeps a theme from any member, but only a known one, before it merges',
  !/canUsePreview\('blog_looks'/.test(ROUTE)
  && /if \('blogLook' in posted\) posted\.blogLook = asBlogLook\(posted\.blogLook\)/.test(ROUTE) && /if \('blogLookColors' in posted\) posted\.blogLookColors = asBlogLookColors\(posted\.blogLookColors\)/.test(ROUTE)
  && ROUTE.indexOf("'blogLook' in posted") < ROUTE.indexOf('const customizations = { ...existing, ...posted }'))
const PAGE = read('app/(dashboard)/customize/page.tsx')
check('Blog design shows Themes to every member', /\{!loading && \(\s*<BlogLookPicker/.test(PAGE) && !/canUsePreview\('blog_looks'/.test(PAGE))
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
console.log('blog looks: twenty-two one-click themes, the same in MVP, the theme and its stylesheet; Night with its own layout; every member, a known theme only, nothing that earns or discloses hidden, sixteen masthead looks with their own homepage, posts in every look, every word readable on every look, the whole thumbnail in every frame, released as theme 1.4.52')
