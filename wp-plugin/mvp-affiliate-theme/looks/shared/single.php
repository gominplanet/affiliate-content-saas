<?php if (!defined('ABSPATH')) exit;
/* A post under any look with its own homepage but Night (single.php hands over here).
   A title band with "Where to buy" beside the title (only when the store is
   known; its button names the store and says it is an affiliate link), then
   the article with the same sidebar as every post, then four more stories.
   The featured image stays off the post, as on the standard post page: the
   review video right under the title shows the same picture. The phone's
   sticky buy bar stays. Each look styles the same markup its own way, and
   picks how the title area sits: beside Where to buy (band), centered
   (center), or on a colored band across the page (hero). */
get_header();
$mvp_post_variants = [
    'ledger' => 'band', 'pop' => 'center', 'guide' => 'band', 'glow' => 'center', 'luxe' => 'center',
    'trail' => 'hero', 'playroom' => 'center', 'notebook' => 'center', 'board' => 'band', 'workshop' => 'hero', 'pulse' => 'hero',
    'pantry' => 'band', 'greenhouse' => 'center', 'arcade' => 'hero', 'paws' => 'center', 'grid' => 'band',
];
$mvp_post_variant = $mvp_post_variants[function_exists('mvp_affiliate_current_look') ? mvp_affiliate_current_look() : ''] ?? 'band';
?>

<main class="mvp-main mvp-single mvp-p-single mvp-p--<?php echo esc_attr($mvp_post_variant); ?>">
  <?php while (have_posts()): the_post();
    $buy_html  = get_the_content();
    $buy_url   = mvp_affiliate_extract_affiliate_link($buy_html);
    $buy_store = $buy_url ? mvp_affiliate_store_for_link($buy_url, $buy_html) : '';
    $this_id   = get_the_ID();
  ?>

  <header class="mvp-p-hero">
    <div class="mvp-container mvp-p-hero-inner<?php echo ($buy_url && $buy_store) ? '' : ' mvp-p-hero-inner--solo'; ?>">
      <div class="mvp-p-hero-text">
        <?php echo mvp_affiliate_category_badge(); ?>
        <h1 class="mvp-single-title"><?php the_title(); ?></h1>
        <?php if (has_excerpt()): ?>
        <p class="mvp-single-dek"><?php echo esc_html(get_the_excerpt()); ?></p>
        <?php endif; ?>
        <div class="mvp-single-meta"><?php mvp_affiliate_posted_meta(); ?></div>
      </div>
      <?php if ($buy_url && $buy_store): ?>
      <aside class="mvp-p-buy" aria-label="<?php esc_attr_e('Where to buy', 'mvp-affiliate'); ?>">
        <p class="mvp-p-buy-label"><?php esc_html_e('Where to buy', 'mvp-affiliate'); ?></p>
        <a href="<?php echo esc_url($buy_url); ?>" target="_blank" rel="noopener sponsored nofollow" class="mvp-p-buy-btn">
          Check today&rsquo;s price on <?php echo esc_html($buy_store); ?>
        </a>
        <p class="mvp-p-buy-note"><?php esc_html_e('Affiliate link: this site may earn a commission at no extra cost to you.', 'mvp-affiliate'); ?></p>
      </aside>
      <?php endif; ?>
    </div>
  </header>

  <div class="mvp-container mvp-single-layout mvp-p-layout">
    <article class="mvp-single-content">
      <div class="mvp-single-body">
        <?php the_content(); ?>
      </div>

      <?php $tags = get_the_tags(); if ($tags): ?>
      <div class="mvp-single-tags">
        <?php foreach ($tags as $tag): ?>
        <a href="<?php echo esc_url(get_tag_link($tag->term_id)); ?>" class="mvp-tag">#<?php echo esc_html($tag->name); ?></a>
        <?php endforeach; ?>
      </div>
      <?php endif; ?>

      <?php if ($buy_url): ?>
      <div class="mvp-mobile-buy-bar" role="complementary" aria-label="Buy this product">
        <a href="<?php echo esc_url($buy_url); ?>" target="_blank" rel="noopener sponsored nofollow" class="mvp-mobile-buy-btn">
          <?php echo $buy_store ? 'Check today&rsquo;s price on ' . esc_html($buy_store) . ' →' : 'Check the price →'; ?>
        </a>
      </div>
      <?php endif; ?>

      <?php if (mvp_affiliate_comments_enabled()) comments_template(); ?>
    </article>

    <aside class="mvp-single-sidebar">
      <?php get_template_part('template-parts/sidebar-single'); ?>
    </aside>
  </div>
  <?php endwhile; ?>

  <?php
  $more = get_posts([
      'numberposts' => 4,
      'post_type'   => 'post',
      'post_status' => 'publish',
      'orderby'     => 'rand',
      'exclude'     => [$this_id ?? 0],
      'fields'      => 'ids',
  ]);
  if (!empty($more) && function_exists('mvp_look_story')):
  ?>
  <section class="mvp-section mvp-p-more mvp-section-related">
    <div class="mvp-container">
      <?php mvp_look_head(__('Keep reading', 'mvp-affiliate')); ?>
      <div class="mvp-p-more-grid">
        <?php foreach ($more as $pid) mvp_look_story((int) $pid, 'card', ['meta' => ['author']]); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>
</main>

<?php get_footer();
