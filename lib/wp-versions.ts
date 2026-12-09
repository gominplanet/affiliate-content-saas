/**
 * Single source of truth for the WordPress theme + plugin versions.
 *
 * The /api/wp-version endpoint serves these to every installed copy, and
 * the theme/plugin compare their local version against them to surface a
 * native "Update available" in wp-admin.
 *
 * ───────────────────────────────────────────────────────────────────────
 * BUMPING A VERSION (do all 3 or the updater silently won't fire):
 *   1. Bump the number HERE.
 *   2. Bump the matching header in the source:
 *        - theme:  wp-plugin/mvp-affiliate-theme/style.css  (Version:)
 *                  wp-plugin/mvp-affiliate-theme/functions.php (MVP_AFFILIATE_THEME_VERSION)
 *        - plugin: wp-plugin/mvpaffiliate-platform/mvpaffiliate-platform.php
 *                  (ONLY the `* Version:` header — the MVP_AFFILIATE_VERSION
 *                  PHP constant now auto-reads from that header via
 *                  get_file_data(), so they can never drift again. Fixed
 *                  2026-06-09 after a stale constant caused the "click Update
 *                  → banner returns" loop.)
 *   3. Rebuild the zips:
 *        cd wp-plugin
 *        rm -f ../public/mvp-affiliate-theme.zip && zip -r ../public/mvp-affiliate-theme.zip mvp-affiliate-theme -x "*.DS_Store"
 *        rm -f ../public/mvp-affiliate.zip       && zip -r ../public/mvp-affiliate.zip mvpaffiliate-platform -x "*.DS_Store"
 * ───────────────────────────────────────────────────────────────────────
 */

export const WP_VERSIONS = {
  theme: {
    // 1.4.52 (2026-12-09): the whole thumbnail in every look (Seb: "most
    // thumbnails that users will create with MVP are 16:9 ... it cuts off the
    // edges"). Each frame keeps its look's shape; the 16:9 thumbnail is shown
    // whole inside it over a soft blurred copy of itself. 16:10 frames become
    // 16:9, round plates hold it inside the circle, arches set it at their
    // foot, and headline-on-picture cards put it at the top.
    // 1.4.51 (2026-12-07): every theme readable (Seb found dark on dark text
    // in Arcade's At a glance table). Table cells set their text colour with
    // their background, the specs rows fill the box, phone table cards on
    // Night and Arcade carry light text, button words follow the brand colour
    // (dark on light colours), overlay headlines sit on a deeper shade, and
    // the small print, stars and accent words pass 4.5:1 on every look.
    // Then every box the plugin adds to a post (FAQ, reviewed-by line, price
    // buttons and notes, specs and comparison tables, brand form, deal code)
    // checked the same way and fixed: 19,258 texts across 22 looks, none under.
    // 1.4.50 (2026-12-07): every look restyles the inside of a post (title
    // area, headings, quotes, lists, the post boxes), and five more looks:
    // Pantry, Greenhouse, Arcade, Paws and Grid.
    // 1.4.49 (2026-12-07): six more looks with their own homepage: Trail,
    // Playroom, Notebook, Board, Workshop and Pulse.
    // 1.4.48 (2026-12-07): five looks with their own layouts, from blogs
    // Seb likes: Ledger, Pop, Guide, Glow and Luxe (masthead header, their own
    // homepage, posts with Where to buy beside the title).
    // 1.4.47 (2026-12-07): Night gets its own layout: a homepage of tiles
    // and category shelves, a search bar with category chips, and posts
    // with Where to buy beside the title. Other looks keep the usual layout.
    // 1.4.46 (2026-12-07): one-click looks (Blog design → Themes, Labs):
    // Magazine, Clean, Night, Warm Home and Deal Hunter beside Editorial.
    // 1.4.45 (2026-10-19): the phone Buy bar names the store it opens.
    version: '1.4.52',
    downloadUrl: 'https://www.mvpaffiliate.io/mvp-affiliate-theme.zip',
  },
  plugin: {
    // 1.1.4 (2026-12-07): the FAQ accordion stops at any MVP box, so the
    // scorecard is no longer folded into the last answer; the default ad and the
    // mid-article newsletter count only the article's own paragraphs, so they
    // never land inside the author box; the Pros & Cons box shows on generated
    // posts (block comments between heading and list); the "On this page" list
    // shows on the MVP theme and leaves out the FAQ questions; ended deal
    // buttons and the sticky buy bar name their store (Passport links too);
    // no dashes in the words the plugin prints.
    // 1.1.3 (2026-10-19): the deal banner and button name the store MVP passes
    // (TikTok Shop, a promo link's store, Amazon), so every link says where it goes.
    version: '1.1.4',
    downloadUrl: 'https://www.mvpaffiliate.io/mvp-affiliate.zip',
  },
} as const
