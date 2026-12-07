<?php if (!defined('ABSPATH')) exit;
/* The masthead header for every look with its own homepage but Night: the blog's name in
   the middle, search on one side, the categories as a row of links (above the
   name for Pop, below it for the others; scrolling sideways on a phone, so
   there is no menu to open). Guide and Glow keep a search box open on
   computers; the others open search from a button. Ledger shows the day's date
   on the left like a paper's front page. Keeps .mvp-header, .mvp-header-inner,
   .mvp-nav-menu and the search drawer hooks, so main.js works unchanged. */
$brand  = (string) ($args['brand'] ?? get_bloginfo('name'));
$sticky = !empty($args['sticky']);
$look   = function_exists('mvp_affiliate_current_look') ? mvp_affiliate_current_look() : '';
$styles = [
    'ledger' => ['search' => 'button', 'nav' => 'below', 'date' => true],
    'pop'    => ['search' => 'button', 'nav' => 'top',   'date' => false],
    'guide'  => ['search' => 'box',    'nav' => 'below', 'date' => false],
    'glow'   => ['search' => 'box',    'nav' => 'below', 'date' => false],
    'luxe'   => ['search' => 'button', 'nav' => 'below', 'date' => false],
    'trail'    => ['search' => 'button', 'nav' => 'below', 'date' => false],
    'playroom' => ['search' => 'box',    'nav' => 'below', 'date' => false],
    'notebook' => ['search' => 'button', 'nav' => 'below', 'date' => false],
    'board'    => ['search' => 'box',    'nav' => 'below', 'date' => false],
    'workshop' => ['search' => 'button', 'nav' => 'below', 'date' => true],
    'pulse'    => ['search' => 'button', 'nav' => 'below', 'date' => false],
    'pantry'     => ['search' => 'button', 'nav' => 'below', 'date' => false],
    'greenhouse' => ['search' => 'button', 'nav' => 'below', 'date' => false],
    'arcade'     => ['search' => 'box',    'nav' => 'below', 'date' => false],
    'paws'       => ['search' => 'box',    'nav' => 'below', 'date' => false],
    'grid'       => ['search' => 'button', 'nav' => 'top',   'date' => true],
];
$st = $styles[$look] ?? $styles['ledger'];

$nav = function (string $where) {
    echo '<nav class="mvp-m-nav mvp-m-nav--' . esc_attr($where) . '" aria-label="' . esc_attr__('Primary', 'mvp-affiliate') . '"><div class="mvp-container">';
    // The same menu every MVP site has: All Reviews, the category hubs, About.
    echo '<ul class="mvp-nav-menu mvp-m-nav-list">';
    echo '<li class="menu-item' . (is_front_page() ? ' current-menu-item' : '') . '"><a href="' . esc_url(home_url('/')) . '">' . esc_html__('All Reviews', 'mvp-affiliate') . '</a></li>';
    wp_list_categories([
        'title_li'   => '',
        'orderby'    => 'count',
        'order'      => 'DESC',
        'number'     => 8,
        'hide_empty' => true,
    ]);
    $about = get_page_by_path('about');
    if ($about) {
        echo '<li class="menu-item"><a href="' . esc_url(get_permalink($about)) . '">' . esc_html__('About', 'mvp-affiliate') . '</a></li>';
    }
    echo '</ul></div></nav>';
};
$search_icon = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-3.5-3.5"/></svg>';
?>
<header class="mvp-header mvp-m-header mvp-m-header--<?php echo esc_attr($st['search']); ?><?php echo $sticky ? '' : ' mvp-header--static'; ?>">
  <?php if ($st['nav'] === 'top') $nav('top'); ?>

  <div class="mvp-container mvp-header-inner mvp-m-bar">
    <div class="mvp-m-left">
      <?php if ($st['search'] === 'box'): ?>
      <form role="search" method="get" class="mvp-m-search" action="<?php echo esc_url(home_url('/')); ?>">
        <label class="screen-reader-text" for="mvp-m-search-input"><?php esc_html_e('Search reviews', 'mvp-affiliate'); ?></label>
        <input id="mvp-m-search-input" type="search" name="s" value="<?php echo esc_attr(get_search_query()); ?>" placeholder="<?php esc_attr_e('Search reviews', 'mvp-affiliate'); ?>" />
        <?php echo $search_icon; ?>
      </form>
      <?php elseif ($st['date']): ?>
      <span class="mvp-m-date"><?php echo esc_html(wp_date('l, F j')); ?></span>
      <?php endif; ?>
    </div>

    <a href="<?php echo esc_url(home_url('/')); ?>" class="mvp-header-brand mvp-m-brand">
      <span class="mvp-header-title"><?php echo esc_html($brand); ?></span>
      <?php $tagline = get_bloginfo('description'); if ($tagline): ?>
      <span class="mvp-header-tagline"><?php echo esc_html($tagline); ?></span>
      <?php endif; ?>
      <div class="mvp-blog-reads-slot mvp-blog-reads-slot--header"></div>
    </a>

    <div class="mvp-m-right">
      <button class="mvp-header-search-toggle mvp-m-search-toggle" aria-label="<?php esc_attr_e('Toggle search', 'mvp-affiliate'); ?>" type="button" data-mvp-search-toggle>
        <?php echo $search_icon; ?>
      </button>
    </div>
  </div>

  <?php if ($st['nav'] !== 'top') $nav('below'); ?>

  <div class="mvp-header-search" data-mvp-search hidden>
    <div class="mvp-container">
      <?php get_search_form(); ?>
    </div>
  </div>
</header>
