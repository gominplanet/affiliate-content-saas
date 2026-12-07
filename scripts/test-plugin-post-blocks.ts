// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHAT THE PLUGIN DOES TO A POST, CHECKED AGAINST THE MARKUP MVP REALLY WRITES.
//
// A contrast audit of a full sample post (every box MVP writes, run through the
// plugin's own filters and footer scripts) found the plugin quietly rearranging
// posts, with nothing on screen to say so:
//
//   1. The FAQ accordion collected every sibling after the last answer until it
//      met one of a fixed list of classes. The list did not name the scorecard,
//      which the generator places right after the FAQ, so the post's only
//      rating card was folded into the last answer, collapsed.
//   2. "After paragraph N" counted every </p> in the content, including the
//      three inside the Reviewer Trust Block, so the default ad (position 2)
//      sat inside the author box, between the reviewer's name and tagline.
//   3. The Pros & Cons box allowed only whitespace between </h2> and <ul>. It
//      runs before WordPress removes block comments, and the generator writes
//      <!-- /wp:heading --> and <!-- wp:list --> there, so it never showed on
//      a generated post.
//   4. The "On this page" list looked for .entry-content only. The MVP theme's
//      content is .mvp-single-body, so it never rendered there; and where it
//      did, its links to FAQ questions died when the accordion removed them.
//   5. Dashes in words the plugin prints (the brand form, how-we-test page, the
//      price strip note stored in posts).
//   6. The ended deal buttons said "Check today's price" or "... on Amazon"
//      whatever store they were given.
//   7. The sticky buy bar said "Get the best price today" on a Passport or
//      other short link: a button that does not say where it goes.
//
// Static on purpose: it reads the PHP and runs the plugin's own regexes and
// accordion rule here, in process, with no php, unzip or browser (the Vercel
// build image has none of them; see test-wp-shipped.ts).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { WP_VERSIONS } from '../lib/wp-versions'

const root = join(__dirname, '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')
const PHP = read('wp-plugin/mvpaffiliate-platform/mvpaffiliate-platform.php')
const GEN = read('services/claude/index.ts')

const failures: string[] = []
const check = (name: string, cond: boolean, detail?: string) => {
  if (!cond) failures.push(`${name}${detail ? `: ${detail}` : ''}`)
}

/** A PHP single-quoted regex literal '/.../flags' or '#...#flags' as a JS RegExp. */
function phpRegex(lit: string, extraFlags = ''): RegExp {
  const delim = lit[0]
  const end = lit.lastIndexOf(delim)
  const body = lit.slice(1, end).replace(/\\'/g, "'")
  const flags = lit.slice(end + 1).replace(/[^ims]/g, '')
  return new RegExp(body, [...new Set((flags + extraFlags).split(''))].join(''))
}

// ── 1. The FAQ accordion stops at any MVP box ────────────────────────────────
{
  const at = PHP.indexOf('function buildFAQ()')
  check('the accordion builder is findable', at > 0)
  const fn = PHP.slice(at, at + 6000)
  check('no fixed list of stop classes any more', !/var FAQ_STOP = /.test(fn),
    'a fixed list is how the scorecard got swallowed: it was not on it')
  check('the walk stops at isFaqStop', /if \(isFaqStop\(node\)\) break;/.test(fn) && /while \(next && next\.tagName !== 'H3' && !isFaqStop\(next\)\)/.test(fn))
  check('a question keeps its anchor on the item', /if \(q\.id\) \{ item\.id = q\.id;/.test(fn))

  // Run the plugin's own rule (the code between BOXY and the walk) on stand-in elements.
  const rule = fn.slice(fn.indexOf('var BOXY'), fn.indexOf('var node = faqHeader'))
  type El = { tagName: string; id?: string; cls?: string; kids?: El[] }
  const wrap = (e: El): any => ({
    tagName: e.tagName, id: e.id || '',
    getAttribute: (a: string) => (a === 'class' ? (e.cls ?? null) : null),
    querySelectorAll: () => {
      const all: El[] = []
      const walk = (x: El) => (x.kids || []).forEach((k) => { all.push(k); walk(k) })
      walk(e)
      return all.filter((k) => /gr-|mvp-/.test(k.cls || '') || /^(gr|mvp)-/.test(k.id || '')).map(wrap)
    },
  })
  let isFaqStop: (el: any) => boolean = () => false
  try {
    // eslint-disable-next-line no-new-func
    isFaqStop = new Function(`${rule}; return isFaqStop;`)() as (el: any) => boolean
  } catch (e) {
    check('the accordion\'s stop rule runs', false, e instanceof Error ? e.message : String(e))
  }
  const stop = (e: El) => isFaqStop(wrap(e))
  check('the scorecard ends the FAQ', stop({ tagName: 'DIV', cls: 'gr-scorecard' }))
  check('so do the verdict, CTA card, specs, price strip, bio, meta, related, also consider',
    ['gr-verdict-box', 'gr-cta-card', 'gr-price-strip', 'gr-author-bio-card', 'gr-post-meta'].every((c) => stop({ tagName: 'DIV', cls: c }))
    && stop({ tagName: 'TABLE', cls: 'gr-specs-table' }) && stop({ tagName: 'SECTION', cls: 'gr-related-reviews' })
    && stop({ tagName: 'ASIDE', cls: 'gr-also-consider' }))
  check('a bare wrapper holding a box ends it (the inline newsletter)',
    stop({ tagName: 'DIV', kids: [{ tagName: 'DIV', cls: 'mvp-newsletter' }] }))
  check('the next H2 ends it', stop({ tagName: 'H2' }))
  check('an answer paragraph does not, even with a timestamp link in it',
    !stop({ tagName: 'P' }) && !stop({ tagName: 'P', kids: [{ tagName: 'A', cls: 'gr-ts' }] }))
  check('nor does an answer list or image', !stop({ tagName: 'UL' }) && !stop({ tagName: 'FIGURE', cls: 'wp-block-image' }))
  check('nor an accordion item it already built', !stop({ tagName: 'DIV', cls: 'mvp-faq-item' }))

  // The FAQPage schema in the head cuts the FAQ at the same kind of thing.
  check('the FAQPage schema cut stops at any box too',
    /<section\\b\|<table\\b\|<form\\b\|<aside\\b\|<div\\b\/i', \$faq_chunk/.test(PHP))
}

// ── 2. "After paragraph N" counts only the article's own paragraphs ──────────
{
  check('the in-content ad uses the top-level paragraph count',
    /\$ends = mvp_affiliate_top_level_p_ends\(\$content\);/.test(PHP))
  check('so does the mid-article newsletter',
    /mvp_affiliate_top_level_p_ends\(\$content\),\s*function \(\$at\) use \(\$body_start\)/.test(PHP))
  check('nothing counts raw </p> any more', !/preg_split\('\/\(<\\\/p>\)\/i'/.test(PHP),
    'a raw count includes the paragraphs inside the author box')

  // Run the plugin's own tokenizer regex over an author box followed by an article.
  const fnAt = PHP.indexOf('function mvp_affiliate_top_level_p_ends')
  check('the top-level paragraph counter exists', fnAt > 0)
  const src = fnAt > 0 ? PHP.slice(fnAt, fnAt + 1600) : "$re = '#</p\\s*>#is';"
  const reSrc = src.slice(src.indexOf('$re = '), src.indexOf(';', src.indexOf('$re = ')))
  const parts = [...reSrc.matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]).join('')
  const re = phpRegex(parts, 'g')
  const topLevelEnds = (html: string) => {
    const ends: number[] = []
    let depth = 0
    for (const m of html.matchAll(re)) {
      if (m[1] !== undefined) continue
      if (m[0].startsWith('<!--')) continue
      if (m[3] !== undefined) { if (m[2] === '/') depth = Math.max(0, depth - 1); else if (!/\/>$/.test(m[0].trim())) depth++; continue }
      if (depth === 0) ends.push((m.index ?? 0) + m[0].length)
    }
    return ends
  }
  const author = '<div class="gr-author-block"><img src="x" /><div><p>Reviewed by</p><p>Sam</p><p>Tagline</p></div></div>'
  const article = '<!-- wp:paragraph --><p class="mvp-answer">Answer.</p><!-- /wp:paragraph -->'
    + '<div class="wp-block-group"><p>Disclosure.</p></div><p class="mvp-provenance">How it was made.</p>'
    + '<div class="gr-verdict-box"><p class="gr-verdict-text">Verdict.</p></div><h2>One</h2><p>Body one.</p>'
  const html = author + '<style>.x{}</style>' + article
  const ends = topLevelEnds(html)
  const before = (n: number) => html.slice(0, ends[n - 1])
  check('the tokenizer regex parses', ends.length > 0)
  check('position 2 is after the article\'s 2nd paragraph, not inside the author box',
    ends.length >= 2 && before(2).endsWith('How it was made.</p>') && !before(2).endsWith('Sam</p>'),
    ends.map((e) => html.slice(Math.max(0, e - 20), e)).join(' | '))
  check('paragraphs inside boxes are not counted', ends.length === 3)
}

// ── 3. Pros & Cons box matches the generator's own markup ────────────────────
{
  const lits = [...PHP.matchAll(/preg_match\('(\/<\(h2\|h3\)\[\^>\]\*>\\s\*(pros|cons)\\s\*[^']+)'/g)]
  check('both Pros & Cons patterns are findable', lits.length === 2, String(lits.length))
  const tpl = GEN.match(/<!-- wp:heading --><h2>Pros<\/h2>[\s\S]*?<\/ul><!-- \/wp:list -->\s*<!-- wp:heading --><h2>Cons<\/h2>[\s\S]*?<\/ul><!-- \/wp:list -->/)
  check('the generator template is findable in services/claude', !!tpl)
  const generated = (tpl?.[0] || '').replace(/\{[^}]*\}/g, 'A real point')
  const plain = '<h2>Pros</h2>\n<ul><li>a</li></ul><h2>Cons</h2>\n<ul><li>b</li></ul>'
  for (const m of lits) {
    const lit = m[1]
    const re = phpRegex(lit)
    const word = m[2] === 'pros' ? 'Pros' : 'Cons'
    check(`${word}: matches the generator's block-comment markup`, re.test(generated))
    check(`${word}: still matches plain markup`, re.test(plain))
  }
  // Break test: the old pattern fails the generator markup, so this test can tell.
  check('the old pattern really did miss it',
    !/<(h2|h3)[^>]*>\s*pros\s*<\/\1>\s*(<ul[^>]*>[\s\S]*?<\/ul>)/i.test(generated) && /<(h2|h3)[^>]*>\s*pros\s*<\/\1>\s*(<ul[^>]*>[\s\S]*?<\/ul>)/i.test(plain))
}

// ── 4. The table of contents on the MVP theme, with no dead FAQ links ────────
{
  const at = PHP.indexOf("if (document.getElementById('gr-toc')) return;")
  const js = PHP.slice(at, at + 5000)
  check('it looks in .mvp-single-body (the MVP theme) as well as .entry-content',
    /document\.querySelector\('\.mvp-single-body'\)/.test(js) && /document\.querySelector\('\.entry-content'\)/.test(js))
  check('on the MVP theme it is an in-flow card, not a rail over the sidebar',
    /var inline = article\.classList\.contains\('mvp-single-body'\)/.test(js)
    && /toc\.className = inline \? 'gr-toc gr-toc--inline' : 'gr-toc'/.test(js)
    && /#gr-toc\.gr-toc--inline\{position:relative/.test(PHP))
  check('FAQ questions are left out (the accordion removes those headings)',
    /else if \(inFaq\) continue;/.test(js) && /frequently asked questions\|faqs\?/.test(js))
  check('headings inside any MVP box are left out', /function inBox\(h\)/.test(js) && /\(gr\|mvp\)-/.test(js))
  check('the inline card opens and closes at every width', /window\.innerWidth >= 1100 && !inline/.test(js))
}

// ── 5. No dashes in words the plugin prints ──────────────────────────────────
{
  // Drop comments (PHP, JS, CSS, HTML); what is left is code and printed words.
  const code = PHP
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/(^|[\s;,{}()])\/\/[^\n]*/g, '$1')
  const offenders = code.split('\n')
    .map((l, i) => ({ l, i }))
    .filter(({ l }) => /[–—]/.test(l))
    // Patterns that FIND old copy to rewrite it are not printed words.
    .filter(({ l }) => !/preg_match\(|preg_replace|\\x\{2014\}/.test(l))
  check('no em or en dash in any printed string', offenders.length === 0,
    offenders.map(({ l }) => l.trim().slice(0, 90)).join(' || '))
  check('the brand form reads without dashes',
    /what you have in mind\. I read every message\./.test(PHP) && /Thanks, your message was sent\./.test(PHP))
  check('the price strip note stored in posts loses its dash at render, keeping the Amazon wording',
    /function mvp_affiliate_undash_boilerplate/.test(PHP) && /'\$1; \$2'/.test(PHP)
    && /\$content = mvp_affiliate_undash_boilerplate\(\$content\);/.test(PHP))
  // Run the plugin's own pattern on the note lib/price-strip writes.
  const lit = PHP.match(/'(\/\(qualifying purchases\)[^']+)'/)?.[1]
  check('the undash pattern is findable', !!lit)
  if (lit) {
    const re = new RegExp(lit.slice(1, lit.lastIndexOf('/')).replace(/\\x\{([0-9a-f]+)\}/gi, '\\u$1'), 'iu')
    const note = 'As an Amazon Associate we earn from qualifying purchases — pricing and availability subject to change.'
    check('and it fixes the real note', note.replace(re, '$1; $2') === 'As an Amazon Associate we earn from qualifying purchases; pricing and availability subject to change.')
  }
}

// ── 6. Ended deal buttons name their store ───────────────────────────────────
{
  check('the ended banner button names the store',
    /flex-shrink:0;">Check today&apos;s price on <\?php echo esc_html\(\$store\); \?> →<\/a>/.test(PHP))
  check('so does a banner that ends while the page is open',
    /cta\.textContent = 'Check today\\'s price on ' \+ <\?php echo wp_json_encode\(\$store\); \?> \+ ' →'/.test(PHP))
  check('and the ended closing block, which said Amazon whatever it was given',
    /letter-spacing:0\.4px;">Check today&apos;s price on <\?php echo esc_html\(\$store\); \?> →<\/a>/.test(PHP)
    && !/Check today&apos;s price on Amazon →/.test(PHP))
  check('no ended button without a store', !/>Check today&apos;s price →</.test(PHP))
}

// ── 7. The sticky bar (and rewritten buttons) say which store ────────────────
{
  const at = PHP.indexOf('function mvp_affiliate_render_sticky_cta')
  const fn = PHP.slice(at, at + 5000)
  check('the sticky bar asks which store the link opens',
    /\$store\s+= mvp_affiliate_plugin_store_for_link\(\$url, \(string\) \$post->post_content, \(int\) \$post->ID\);/.test(fn))
  check('and never says a bare "Get the best price today"', !/"Get the best price today →"|'Get the best price today →'/.test(PHP))
  check('geni.us is no longer assumed to be Amazon', !/amazon\\\\\.\|amzn\\\\\.to\|geni\\\\\.us/.test(fn))
  const h = PHP.slice(PHP.indexOf('function mvp_affiliate_plugin_store_for_link'), PHP.indexOf('// ─── 20. Sticky affiliate CTA bar'))
  const order = ['mvp_affiliate_plugin_store_of_url($url)', 'preg_quote($url', 'Clicking takes you to', '(?:price|deal|it|offer) on', 'As an Amazon Associate', "'mvp_jsonld'"]
  const pos = order.map((s) => h.indexOf(s))
  check('the store comes from the address, the link\'s words, the post, an ASIN, then the product data, in that order',
    pos.every((p, i) => p > 0 && (i === 0 || p > pos[i - 1])), pos.join(','))
  check('it does not reuse the theme\'s function name (plugins load first and would replace it)',
    !/function mvp_affiliate_store_for_link\(/.test(PHP))
  check('a link it cannot place still says where it goes', /Check the price on the seller’s site →/.test(PHP))
}

// ── shipped at a version sites will pick up ──────────────────────────────────
{
  const head = PHP.match(/^ \* Version: (\d+)\.(\d+)\.(\d+)$/m)?.slice(1).map(Number) || []
  check('the header and /api/wp-version agree', head.join('.') === WP_VERSIONS.plugin.version, `${head.join('.')} vs ${WP_VERSIONS.plugin.version}`)
  check('and it is 1.1.4 or later', head.length === 3 && (head[0] > 1 || head[1] > 1 || (head[1] === 1 && head[2] >= 4)))
}

if (failures.length) {
  console.error(`\n❌ plugin-post-blocks: ${failures.length} failure(s)\n`)
  for (const f of failures) console.error(`   • ${f}`)
  process.exit(1)
}
console.log('✅ plugin-post-blocks: the FAQ, the ad, the Pros & Cons box, the TOC, the dashes and the store names all hold on the markup MVP writes')
