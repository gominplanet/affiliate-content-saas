<?php if (!defined('ABSPATH')) exit;
/* Shared pieces for the looks that bring their own page layout
   (looks/<look>/front-page.php and looks/shared/*): which posts go where, one
   story markup drawn in a few shapes, and the slots every MVP homepage keeps
   (newsletter, Pick of the Day, the ad strip) in the same markup as the
   standard homepage, so the plugin and the Brand Profile settings work the
   same under every look. A story is one link with text inside: never a link
   inside a link, and the category is text, not a second link. */

if (!class_exists('MVP_Look_Posts')) {
    /** The homepage's posts, each shown once. Picks honour the creator's
     *  featured slots (Editor's Pick in slot 0, four picks after it). */
    final class MVP_Look_Posts {
        /** @var int[] */
        public array $all = [];
        /** @var int[] */
        public array $used = [];
        /** @var int[] */
        private array $featured = [];

        public function __construct() {
            $this->all = array_map('intval', get_posts([
                'numberposts' => -1,
                'post_type'   => 'post',
                'post_status' => 'publish',
                'fields'      => 'ids',
                'orderby'     => 'date',
                'order'       => 'DESC',
            ]));
            $this->featured = function_exists('mvp_affiliate_featured_post_ids')
                ? array_map('intval', (array) mvp_affiliate_featured_post_ids()) : [];
        }

        /** @param int|int[] $ids */
        public function mark($ids): void {
            foreach ((array) $ids as $id) {
                $id = (int) $id;
                if ($id && !in_array($id, $this->used, true)) $this->used[] = $id;
            }
        }

        /** @param int[] $ids Posts taken but not shown after all, free for later sections. */
        public function unmark(array $ids): void {
            $ids = array_map('intval', $ids);
            $this->used = array_values(array_filter($this->used, fn($id) => !in_array($id, $ids, true)));
        }

        /** The Editor's Pick: featured slot 0, else the newest post. 0 when the blog has no posts. */
        public function hero(): int {
            $id = (int) ($this->featured[0] ?? 0);
            if (!$id || in_array($id, $this->used, true)) {
                $next = $this->next(1, false);
                $id = $next[0] ?? 0;
            }
            $this->mark($id);
            return $id;
        }

        /** Up to $n picks: featured slots 1 to 4 first, then the newest. */
        public function picks(int $n): array {
            $out = [];
            foreach (array_slice($this->featured, 1) as $fid) {
                if (count($out) >= $n) break;
                if ($fid && !in_array($fid, $this->used, true) && !in_array($fid, $out, true)) $out[] = $fid;
            }
            foreach ($this->all as $id) {
                if (count($out) >= $n) break;
                if (!in_array($id, $this->used, true) && !in_array($id, $out, true)) $out[] = $id;
            }
            $this->mark($out);
            return $out;
        }

        /** The newest $n posts not shown yet. */
        public function next(int $n, bool $mark = true): array {
            $out = [];
            foreach ($this->all as $id) {
                if (count($out) >= $n) break;
                if (!in_array($id, $this->used, true)) $out[] = $id;
            }
            if ($mark) $this->mark($out);
            return $out;
        }

        /** Up to $n posts of one category not shown yet, or none when fewer than $min are left. */
        public function in_category(int $term_id, int $n, int $min = 1): array {
            $ids = array_map('intval', get_posts([
                'numberposts' => $n,
                'post_type'   => 'post',
                'post_status' => 'publish',
                'category'    => $term_id,
                'exclude'     => $this->used,
                'fields'      => 'ids',
            ]));
            if (count($ids) < $min) return [];
            $this->mark($ids);
            return $ids;
        }

        /** Categories with posts, the biggest first, without Uncategorized. */
        public function categories(): array {
            return array_values(array_filter(
                get_categories(['orderby' => 'count', 'order' => 'DESC', 'hide_empty' => true]),
                fn($c) => $c->slug !== 'uncategorized'
            ));
        }
    }
}

if (!function_exists('mvp_look_cat_name')) {
    function mvp_look_cat_name(int $pid): string {
        $c = get_the_category($pid);
        return !empty($c) ? (string) $c[0]->name : '';
    }
}

if (!function_exists('mvp_look_author')) {
    /** The byline name the posts themselves use (Brand Profile first). */
    function mvp_look_author(int $pid): string {
        $profile = function_exists('mvp_affiliate_profile') ? mvp_affiliate_profile() : [];
        $name = trim((string) ($profile['authorName'] ?? ''));
        if ($name !== '') return $name;
        $post = get_post($pid);
        return $post ? (string) get_the_author_meta('display_name', $post->post_author) : '';
    }
}

if (!function_exists('mvp_look_read_min')) {
    /** The same read time the post's own byline shows (220 words a minute, at least 2). */
    function mvp_look_read_min(int $pid): int {
        $words = str_word_count(wp_strip_all_tags((string) get_post_field('post_content', $pid)));
        return max(2, (int) round($words / 220));
    }
}

if (!function_exists('mvp_look_story')) {
    /**
     * One story, in one of these shapes (the look's CSS styles each):
     *   lead     big picture, kicker, headline, dek, byline
     *   card     picture on top, kicker, headline, byline
     *   wide     picture beside the text
     *   overlay  headline on the picture
     *   row      small picture beside the headline
     *   side     headline, then the dek with a small picture beside it
     *   text     no picture
     * Options: dek (words, 0 for none), kicker (bool), meta (any of author,
     * date, read), h (heading tag), size (image size), eager (first screen).
     */
    function mvp_look_story(int $pid, string $shape = 'card', array $o = []): void {
        if (!$pid) return;
        $o = array_merge([
            'dek'    => 0,
            'kicker' => true,
            'meta'   => ['author'],
            'h'      => 'h3',
            'size'   => in_array($shape, ['lead', 'wide', 'overlay'], true) ? 'mvp-card-large' : 'mvp-card',
            'eager'  => false,
        ], $o);
        $h = in_array($o['h'], ['h2', 'h3', 'h4'], true) ? $o['h'] : 'h3';
        $with_img = $shape !== 'text' && has_post_thumbnail($pid);
        $img = $with_img ? get_the_post_thumbnail($pid, $o['size'], $o['eager']
            ? ['loading' => 'eager', 'fetchpriority' => 'high', 'alt' => '']
            : ['loading' => 'lazy', 'alt' => '']) : '';
        $kicker = $o['kicker'] ? mvp_look_cat_name($pid) : '';
        $dek = $o['dek'] > 0 ? wp_trim_words((string) get_the_excerpt($pid), (int) $o['dek']) : '';

        $meta = [];
        $show_dates = function_exists('mvp_affiliate_show_dates') ? mvp_affiliate_show_dates() : true;
        foreach ((array) $o['meta'] as $m) {
            if ($m === 'author' && ($a = mvp_look_author($pid)) !== '') $meta[] = '<span class="mvp-ls-by">By ' . esc_html($a) . '</span>';
            if ($m === 'date' && $show_dates) $meta[] = '<time class="mvp-ls-date" datetime="' . esc_attr(get_the_date('c', $pid)) . '">' . esc_html(get_the_date('M j, Y', $pid)) . '</time>';
            if ($m === 'read') $meta[] = '<span class="mvp-ls-read">' . (int) mvp_look_read_min($pid) . ' min read</span>';
        }

        echo '<article class="mvp-ls mvp-ls--' . esc_attr($shape) . ($with_img ? '' : ' mvp-ls--noimg') . '">';
        echo '<a class="mvp-ls-link" href="' . esc_url(get_permalink($pid)) . '">';
        $fill = $img !== '' ? mvp_look_fill($pid, $o['size']) : '';
        if ($img !== '' && $shape !== 'side') echo '<span class="mvp-ls-img">' . $fill . $img . '</span>';
        if ($shape === 'overlay') echo '<span class="mvp-ls-shade"></span>';
        echo '<span class="mvp-ls-text">';
        if ($kicker !== '') echo '<span class="mvp-ls-kicker">' . esc_html($kicker) . '</span>';
        echo '<' . $h . ' class="mvp-ls-title">' . esc_html(get_the_title($pid)) . '</' . $h . '>';
        if ($shape === 'side' && ($dek !== '' || $img !== '')) {
            echo '<span class="mvp-ls-split">';
            if ($dek !== '') echo '<span class="mvp-ls-dek">' . esc_html($dek) . '</span>';
            if ($img !== '') echo '<span class="mvp-ls-img">' . $fill . $img . '</span>';
            echo '</span>';
        } elseif ($dek !== '') {
            echo '<span class="mvp-ls-dek">' . esc_html($dek) . '</span>';
        }
        if ($meta) echo '<span class="mvp-ls-meta">' . implode('<span class="mvp-ls-dot" aria-hidden="true"> · </span>', $meta) . '</span>';
        echo '</span></a></article>';
    }
}

if (!function_exists('mvp_look_fill')) {
    /**
     * THE WHOLE THUMBNAIL, ALWAYS (theme 1.4.52; Seb, 2026-12-09: "most
     * thumbnails that users will create with MVP are 16:9 ... when you bring
     * those into a theme like this, it cuts off the edges"). A soft, blurred
     * copy of the same picture sits behind it and fills what a frame of another
     * shape leaves, so looks.css can show the thumbnail whole (contain) instead
     * of cutting it to the frame. The same file, so nothing more is downloaded.
     */
    function mvp_look_fill(int $pid, string $size): string {
        if (!$pid || !has_post_thumbnail($pid)) return '';
        return (string) get_the_post_thumbnail($pid, $size, ['class' => 'mvp-fill', 'alt' => '', 'aria-hidden' => 'true', 'loading' => 'lazy', 'decoding' => 'async']);
    }
}

if (!function_exists('mvp_look_head')) {
    /** A section heading, with an optional link that names where it goes. */
    function mvp_look_head(string $title, string $href = '', string $link_text = ''): void {
        echo '<header class="mvp-lh"><h2 class="mvp-lh-title">' . esc_html($title) . '</h2>';
        if ($href !== '' && $link_text !== '') echo '<a class="mvp-lh-link" href="' . esc_url($href) . '">' . esc_html($link_text) . '</a>';
        echo '</header>';
    }
}

if (!function_exists('mvp_look_category_tiles')) {
    /** The blog's categories as big buttons, each naming its category and how many posts it holds. */
    function mvp_look_category_tiles(int $max = 8): void {
        $cats = array_slice(array_values(array_filter(
            get_categories(['orderby' => 'count', 'order' => 'DESC', 'hide_empty' => true]),
            fn($c) => $c->slug !== 'uncategorized'
        )), 0, $max);
        if (!$cats) return;
        echo '<nav class="mvp-ct-list" aria-label="' . esc_attr__('Browse by topic', 'mvp-affiliate') . '">';
        foreach ($cats as $c) {
            $n = (int) $c->count;
            echo '<a class="mvp-ct" href="' . esc_url(get_category_link($c->term_id)) . '">'
                . '<span class="mvp-ct-name">' . esc_html($c->name) . '</span>'
                . '<span class="mvp-ct-count">' . esc_html(sprintf(_n('%d post', '%d posts', $n, 'mvp-affiliate'), $n)) . '</span>'
                . '</a>';
        }
        echo '</nav>';
    }
}

if (!function_exists('mvp_look_newsletter')) {
    /** The creator's newsletter box at one of the homepage slots, when they placed one there. */
    function mvp_look_newsletter(string $slot): void {
        if (!function_exists('mvp_affiliate_render_newsletter_at')) return;
        $html = mvp_affiliate_render_newsletter_at('homepage', $slot);
        if ($html === '') return;
        echo '<section class="mvp-section mvp-newsletter-section"><div class="mvp-container">' . $html . '</div></section>';
    }
}

if (!function_exists('mvp_look_pick_of_day')) {
    /** Pick of the Day, when it is on for the homepage. Its post counts as shown. */
    function mvp_look_pick_of_day(MVP_Look_Posts $posts): void {
        $config = function_exists('mvp_affiliate_pick_of_day_config') ? mvp_affiliate_pick_of_day_config() : [];
        if (empty($config['enabled']) || empty($config['showOnHomepage'])) return;
        $pick = function_exists('mvp_affiliate_pick_of_day') ? mvp_affiliate_pick_of_day() : null;
        if (!$pick) return;
        $posts->mark($pick->ID);
        $html = mvp_affiliate_render_pick_of_day('homepage');
        if (!$html) return;
        echo '<section class="mvp-section mvp-section-pick mvp-lk-pick"><div class="mvp-container">' . $html . '</div></section>';
    }
}

if (!function_exists('mvp_look_ad_strip')) {
    /** The homepage banner strip, the same markup and switch as the standard homepage. */
    function mvp_look_ad_strip(): void {
        $data = mvp_affiliate_data();
        $enabled = !array_key_exists('homepageAdsEnabled', $data) || $data['homepageAdsEnabled'] !== false;
        if (!$enabled) return;
        $ads = function_exists('mvp_affiliate_homepage_ads') ? mvp_affiliate_homepage_ads() : [];
        echo '<section class="mvp-section mvp-ad-strip"><div class="mvp-container">';
        echo '<p class="mvp-ad-strip-label">Advertisement</p><div class="mvp-grid mvp-grid-3">';
        foreach ($ads as $ad) {
            $img  = (string) ($ad['imageUrl'] ?? '');
            $href = (string) ($ad['linkUrl'] ?? '');
            if ($img === '') {
                echo '<div class="mvp-ad-slot mvp-ad-slot-empty"><span class="mvp-ad-slot-label">Advertise here</span></div>';
                continue;
            }
            $open  = $href !== '' ? '<a href="' . esc_url($href) . '" target="_blank" rel="noopener sponsored" class="mvp-ad-slot mvp-ad-slot-filled">' : '<div class="mvp-ad-slot mvp-ad-slot-filled">';
            $close = $href !== '' ? '</a>' : '</div>';
            echo $open . '<img src="' . esc_url($img) . '" alt="" loading="lazy" />' . $close;
        }
        echo '</div></div></section>';
    }
}

if (!function_exists('mvp_look_middle')) {
    /** Everything between the top stories and a look's own sections, in the standard order. */
    function mvp_look_middle(MVP_Look_Posts $posts): void {
        mvp_look_newsletter('before_pick');
        mvp_look_pick_of_day($posts);
        mvp_look_newsletter('after_pick');
        mvp_look_ad_strip();
        mvp_look_newsletter('after_ads');
    }
}
