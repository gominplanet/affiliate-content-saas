<?php if (!defined('ABSPATH')) exit;
/* NIGHT: the header. One bar with the brand and a search box that is always
   there, then the categories as chips on their own row (scrolling sideways on a
   phone, so there is no menu to open). Keeps .mvp-header / .mvp-header-inner and
   the search drawer hooks, so main.js (sticky shadow, search on phones) works. */
$brand  = (string) ($args['brand'] ?? get_bloginfo('name'));
$sticky = !empty($args['sticky']);
?>
<header class="mvp-header mvp-n-header<?php echo $sticky ? '' : ' mvp-header--static'; ?>">
  <div class="mvp-container mvp-header-inner mvp-n-bar">
    <a href="<?php echo esc_url(home_url('/')); ?>" class="mvp-header-brand">
      <span class="mvp-header-title"><?php echo esc_html($brand); ?></span>
      <?php $tagline = get_bloginfo('description'); if ($tagline): ?>
      <span class="mvp-header-tagline"><?php echo esc_html($tagline); ?></span>
      <?php endif; ?>
      <div class="mvp-blog-reads-slot mvp-blog-reads-slot--header"></div>
    </a>

    <form role="search" method="get" class="mvp-n-search" action="<?php echo esc_url(home_url('/')); ?>">
      <label class="screen-reader-text" for="mvp-n-search-input"><?php esc_html_e('Search reviews', 'mvp-affiliate'); ?></label>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-3.5-3.5"/></svg>
      <input id="mvp-n-search-input" type="search" name="s" value="<?php echo esc_attr(get_search_query()); ?>" placeholder="<?php esc_attr_e('Search reviews', 'mvp-affiliate'); ?>" />
    </form>

    <button class="mvp-header-search-toggle mvp-n-search-toggle" aria-label="<?php esc_attr_e('Toggle search', 'mvp-affiliate'); ?>" type="button" data-mvp-search-toggle>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m21 21-3.5-3.5"/></svg>
    </button>
  </div>

  <nav class="mvp-n-chips" aria-label="<?php esc_attr_e('Primary', 'mvp-affiliate'); ?>">
    <div class="mvp-container">
      <?php
      // The same menu every MVP site has (All Reviews, the category hubs,
      // About), as chips. Up to 8 categories: chips scroll, so more fit.
      echo '<ul class="mvp-nav-menu mvp-n-chips-list">';
      echo '<li class="menu-item' . (is_front_page() ? ' current-menu-item' : '') . '"><a href="' . esc_url(home_url('/')) . '">' . esc_html__('All Reviews', 'mvp-affiliate') . '</a></li>';
      wp_list_categories([
          'title_li'   => '',
          'orderby'    => 'count',
          'order'      => 'DESC',
          'number'     => 8,
          'hide_empty' => true,
      ]);
      $mvp_about = get_page_by_path('about');
      if ($mvp_about) {
          echo '<li class="menu-item"><a href="' . esc_url(get_permalink($mvp_about)) . '">' . esc_html__('About', 'mvp-affiliate') . '</a></li>';
      }
      echo '</ul>';
      ?>
    </div>
  </nav>

  <div class="mvp-header-search" data-mvp-search hidden>
    <div class="mvp-container">
      <?php get_search_form(); ?>
    </div>
  </div>
</header>
