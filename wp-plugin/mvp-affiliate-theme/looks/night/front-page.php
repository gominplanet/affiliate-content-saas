<?php if (!defined('ABSPATH')) exit;
/* NIGHT: the homepage (front-page.php hands over here when the look is Night).
   A grid of photo tiles first (the Editor's Pick large, four picks beside it,
   headlines on the photos), then Pick of the Day, the banner strip, every
   category as a shelf that scrolls sideways, and the latest reviews with a
   thumbnail each. The same posts, curation, newsletter slots and ads as the
   standard homepage; only how they are laid out changes. The tiles section
   keeps .mvp-lead and .mvp-section-picks so the plugin's "Recently updated"
   strip still skips them and sits after them. */
get_header();

$all_post_ids = get_posts([
    'numberposts' => -1,
    'post_type'   => 'post',
    'post_status' => 'publish',
    'fields'      => 'ids',
    'orderby'     => 'date',
    'order'       => 'DESC',
]);
$used_ids = [];
$featured_ids = function_exists('mvp_affiliate_featured_post_ids') ? mvp_affiliate_featured_post_ids() : [0, 0, 0, 0, 0];

// The Editor's Pick: slot 0, else the newest post.
$hero_pool = array_diff($all_post_ids, $used_ids);
$hero_id   = $featured_ids[0] ?: (!empty($hero_pool) ? reset($hero_pool) : null);
if ($hero_id) $used_ids[] = $hero_id;

// Four picks: slots 1 to 4 first, the newest after.
$pinned_picks = [];
foreach (array_slice($featured_ids, 1) as $fid) {
    if ($fid && !in_array($fid, $used_ids, true)) $pinned_picks[] = $fid;
}
$recency_pool = array_values(array_diff($all_post_ids, $used_ids, $pinned_picks));
$picks_ids    = array_slice(array_merge($pinned_picks, $recency_pool), 0, 4);
$used_ids     = array_merge($used_ids, $picks_ids);

$mvp_n_cat = function ($pid) {
    $c = get_the_category($pid);
    return !empty($c) ? $c[0]->name : '';
};
?>

<main class="mvp-main mvp-frontpage mvp-n-front">

  <?php if ($hero_id): $hero_post = get_post($hero_id); ?>
  <section class="mvp-lead mvp-section-picks mvp-n-tiles">
    <div class="mvp-container">
      <div class="mvp-n-bento">
        <a href="<?php echo esc_url(get_permalink($hero_id)); ?>" class="mvp-n-tile mvp-n-tile--hero">
          <?php if (has_post_thumbnail($hero_id)): ?>
          <span class="mvp-n-tile-img"><?php echo mvp_look_fill($hero_id, 'mvp-card-large') . get_the_post_thumbnail($hero_id, 'mvp-card-large', ['loading' => 'eager', 'fetchpriority' => 'high', 'alt' => '']); ?></span>
          <?php endif; ?>
          <span class="mvp-n-tile-shade"></span>
          <span class="mvp-n-tile-body">
            <span class="mvp-n-chips-row">
              <span class="mvp-n-chip">Editor&rsquo;s Pick</span>
              <?php $hc = $mvp_n_cat($hero_id); if ($hc !== ''): ?><span class="mvp-n-chip mvp-n-chip--ghost"><?php echo esc_html($hc); ?></span><?php endif; ?>
            </span>
            <span class="mvp-n-tile-title mvp-n-tile-title--hero"><?php echo esc_html(get_the_title($hero_id)); ?></span>
            <?php $excerpt = wp_trim_words(get_the_excerpt($hero_id), 26); if ($excerpt): ?>
            <span class="mvp-n-tile-dek"><?php echo esc_html($excerpt); ?></span>
            <?php endif; ?>
            <span class="mvp-n-tile-meta">
              By <?php echo esc_html(get_the_author_meta('display_name', $hero_post->post_author)); ?>
              <?php if (mvp_affiliate_show_dates()): ?> · Updated <?php echo esc_html(get_the_modified_date('M j, Y', $hero_id)); ?><?php endif; ?>
            </span>
            <span class="mvp-n-cta">Read the review</span>
          </span>
        </a>
        <?php foreach ($picks_ids as $pid): ?>
        <a href="<?php echo esc_url(get_permalink($pid)); ?>" class="mvp-n-tile">
          <?php if (has_post_thumbnail($pid)): ?>
          <span class="mvp-n-tile-img"><?php echo mvp_look_fill($pid, 'mvp-card') . get_the_post_thumbnail($pid, 'mvp-card', ['loading' => 'lazy', 'alt' => '']); ?></span>
          <?php endif; ?>
          <span class="mvp-n-tile-shade"></span>
          <span class="mvp-n-tile-body">
            <?php $pc = $mvp_n_cat($pid); if ($pc !== ''): ?><span class="mvp-n-chips-row"><span class="mvp-n-chip mvp-n-chip--ghost"><?php echo esc_html($pc); ?></span></span><?php endif; ?>
            <span class="mvp-n-tile-title"><?php echo esc_html(get_the_title($pid)); ?></span>
          </span>
        </a>
        <?php endforeach; ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php $nl_before = mvp_affiliate_render_newsletter_at('homepage', 'before_pick'); if ($nl_before !== ''): ?>
    <section class="mvp-section mvp-newsletter-section"><div class="mvp-container"><?php echo $nl_before; ?></div></section>
  <?php endif; ?>

  <?php
  $pick_config = function_exists('mvp_affiliate_pick_of_day_config') ? mvp_affiliate_pick_of_day_config() : [];
  if (!empty($pick_config['enabled']) && !empty($pick_config['showOnHomepage'])):
      $pick_post = function_exists('mvp_affiliate_pick_of_day') ? mvp_affiliate_pick_of_day() : null;
      if ($pick_post):
          $used_ids[] = $pick_post->ID;
          $pick_html = mvp_affiliate_render_pick_of_day('homepage');
          if ($pick_html):
  ?>
  <section class="mvp-section mvp-section-pick mvp-n-pick">
    <div class="mvp-container"><?php echo $pick_html; ?></div>
  </section>
  <?php
          endif;
      endif;
  endif;
  ?>

  <?php $nl_after_pick = mvp_affiliate_render_newsletter_at('homepage', 'after_pick'); if ($nl_after_pick !== ''): ?>
    <section class="mvp-section mvp-newsletter-section"><div class="mvp-container"><?php echo $nl_after_pick; ?></div></section>
  <?php endif; ?>

  <?php
  $homepage_ads_data = mvp_affiliate_data();
  $homepage_ads_enabled = !array_key_exists('homepageAdsEnabled', $homepage_ads_data)
      || $homepage_ads_data['homepageAdsEnabled'] !== false;
  if ($homepage_ads_enabled):
      $homepage_ads = function_exists('mvp_affiliate_homepage_ads') ? mvp_affiliate_homepage_ads() : [];
  ?>
  <section class="mvp-section mvp-ad-strip">
    <div class="mvp-container">
      <p class="mvp-ad-strip-label">Advertisement</p>
      <div class="mvp-grid mvp-grid-3">
        <?php foreach ($homepage_ads as $ad):
            $img  = $ad['imageUrl'] ?? '';
            $href = $ad['linkUrl']  ?? '';
        ?>
        <?php if ($img): ?>
          <?php if ($href): ?><a href="<?php echo esc_url($href); ?>" target="_blank" rel="noopener sponsored" class="mvp-ad-slot mvp-ad-slot-filled"><?php endif; ?>
          <?php if (!$href): ?><div class="mvp-ad-slot mvp-ad-slot-filled"><?php endif; ?>
            <img src="<?php echo esc_url($img); ?>" alt="" loading="lazy" />
          <?php if ($href): ?></a><?php else: ?></div><?php endif; ?>
        <?php else: ?>
          <div class="mvp-ad-slot mvp-ad-slot-empty"><span class="mvp-ad-slot-label">Advertise here</span></div>
        <?php endif; ?>
        <?php endforeach; ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php $nl_after_ads = mvp_affiliate_render_newsletter_at('homepage', 'after_ads'); if ($nl_after_ads !== ''): ?>
    <section class="mvp-section mvp-newsletter-section"><div class="mvp-container"><?php echo $nl_after_ads; ?></div></section>
  <?php endif; ?>

  <?php
  // Every category with at least 3 posts not shown above, as a shelf of up to 6.
  $categories = array_filter(get_categories(['orderby' => 'count', 'order' => 'DESC', 'hide_empty' => true]), fn($c) => $c->slug !== 'uncategorized');
  foreach ($categories as $cat):
      $cat_posts = get_posts([
          'numberposts' => 6,
          'post_type'   => 'post',
          'post_status' => 'publish',
          'category'    => $cat->term_id,
          'exclude'     => $used_ids,
      ]);
      if (count($cat_posts) < 3) continue;
      foreach ($cat_posts as $p) $used_ids[] = $p->ID;
  ?>
  <section class="mvp-section mvp-n-shelf">
    <div class="mvp-container">
      <header class="mvp-n-shelf-head">
        <h2 class="mvp-n-shelf-title"><?php echo esc_html($cat->name); ?></h2>
        <a href="<?php echo esc_url(get_category_link($cat->term_id)); ?>" class="mvp-n-shelf-link">All in <?php echo esc_html($cat->name); ?></a>
      </header>
      <div class="mvp-n-rail">
        <?php foreach ($cat_posts as $p): ?>
        <a href="<?php echo esc_url(get_permalink($p)); ?>" class="mvp-n-card">
          <span class="mvp-n-card-img"><?php if (has_post_thumbnail($p)) echo mvp_look_fill((int) (is_object($p) ? $p->ID : $p), 'mvp-card') . get_the_post_thumbnail($p, 'mvp-card', ['loading' => 'lazy', 'alt' => '']); ?></span>
          <span class="mvp-n-card-body">
            <span class="mvp-n-card-title"><?php echo esc_html(get_the_title($p)); ?></span>
            <?php if (mvp_affiliate_show_dates()): ?><span class="mvp-n-card-meta"><?php echo esc_html(get_the_date('M j, Y', $p)); ?></span><?php endif; ?>
          </span>
        </a>
        <?php endforeach; ?>
      </div>
    </div>
  </section>
  <?php endforeach; ?>

  <?php
  $remaining_ids = array_slice(array_values(array_diff($all_post_ids, $used_ids)), 0, 10);
  if (!empty($remaining_ids)):
      $recent_dates = mvp_affiliate_show_dates();
  ?>
  <section class="mvp-section mvp-n-latest">
    <div class="mvp-container">
      <header class="mvp-n-shelf-head">
        <h2 class="mvp-n-shelf-title">Latest reviews</h2>
        <a href="<?php echo esc_url(home_url('/?s=&post_type=post')); ?>" class="mvp-n-shelf-link">View archive</a>
      </header>
      <ul class="mvp-n-latest-list">
        <?php foreach ($remaining_ids as $pid): $rc = $mvp_n_cat($pid); ?>
        <li>
          <a href="<?php echo esc_url(get_permalink($pid)); ?>" class="mvp-n-row">
            <span class="mvp-n-row-img"><?php if (has_post_thumbnail($pid)) echo mvp_look_fill((int) $pid, 'mvp-card') . get_the_post_thumbnail($pid, 'mvp-card', ['loading' => 'lazy', 'alt' => '']); ?></span>
            <span class="mvp-n-row-text">
              <span class="mvp-n-row-title"><?php echo esc_html(get_the_title($pid)); ?></span>
              <?php if ($recent_dates || $rc !== ''): ?>
              <span class="mvp-n-row-meta"><?php echo esc_html(trim(($recent_dates ? get_the_date('M j', $pid) : '') . ($recent_dates && $rc !== '' ? ' · ' : '') . $rc)); ?></span>
              <?php endif; ?>
            </span>
          </a>
        </li>
        <?php endforeach; ?>
      </ul>
    </div>
  </section>
  <?php endif; ?>

  <?php $nl_footer = mvp_affiliate_render_newsletter_at('homepage', 'footer'); if ($nl_footer !== ''): ?>
    <section class="mvp-section mvp-newsletter-section"><div class="mvp-container"><?php echo $nl_footer; ?></div></section>
  <?php endif; ?>

</main>

<?php get_footer();
