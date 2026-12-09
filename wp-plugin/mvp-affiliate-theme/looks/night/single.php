<?php if (!defined('ABSPATH')) exit;
/* NIGHT: a post (single.php hands over here when the look is Night). A
   full-width title band with a "Where to buy" card beside the title, whose
   button names the store it opens; then the article with the same sidebar as
   every post (template-parts/sidebar-single: Pick of the Day, widgets, banners,
   newsletter); then more reviews as a shelf. The phone's sticky buy bar stays. */
get_header();
?>

<main class="mvp-main mvp-single mvp-n-single">
  <?php while (have_posts()): the_post();
    $buy_html  = get_the_content();
    $buy_url   = mvp_affiliate_extract_affiliate_link($buy_html);
    $buy_store = $buy_url ? mvp_affiliate_store_for_link($buy_url, $buy_html) : '';
  ?>

  <header class="mvp-n-hero">
    <div class="mvp-container mvp-n-hero-inner">
      <div class="mvp-n-hero-text">
        <?php echo mvp_affiliate_category_badge(); ?>
        <h1 class="mvp-single-title"><?php the_title(); ?></h1>
        <?php if (has_excerpt()): ?>
        <p class="mvp-single-dek"><?php echo esc_html(get_the_excerpt()); ?></p>
        <?php endif; ?>
        <div class="mvp-single-meta"><?php mvp_affiliate_posted_meta(); ?></div>
      </div>
      <?php // Only when the store is known: the button always says where it goes. ?>
      <?php if ($buy_url && $buy_store): ?>
      <aside class="mvp-n-buy" aria-label="<?php esc_attr_e('Where to buy', 'mvp-affiliate'); ?>">
        <p class="mvp-n-buy-label"><?php esc_html_e('Where to buy', 'mvp-affiliate'); ?></p>
        <a href="<?php echo esc_url($buy_url); ?>" target="_blank" rel="noopener sponsored nofollow" class="mvp-n-buy-btn">
          Check today&rsquo;s price on <?php echo esc_html($buy_store); ?>
        </a>
        <p class="mvp-n-buy-note"><?php esc_html_e('Affiliate link: this site may earn a commission at no extra cost to you.', 'mvp-affiliate'); ?></p>
      </aside>
      <?php endif; ?>
    </div>
  </header>

  <div class="mvp-container mvp-single-layout mvp-n-single-layout">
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
  $related = new WP_Query([
      'post_type'           => 'post',
      'post_status'         => 'publish',
      'posts_per_page'      => 6,
      'orderby'             => 'rand',
      'post__not_in'        => [get_the_ID()],
      'ignore_sticky_posts' => 1,
  ]);
  if ($related->have_posts()):
  ?>
  <section class="mvp-section mvp-n-shelf mvp-section-related">
    <div class="mvp-container">
      <header class="mvp-n-shelf-head">
        <h2 class="mvp-n-shelf-title">Keep reading</h2>
      </header>
      <div class="mvp-n-rail">
        <?php while ($related->have_posts()): $related->the_post(); ?>
        <a href="<?php the_permalink(); ?>" class="mvp-n-card">
          <span class="mvp-n-card-img"><?php if (has_post_thumbnail()) { echo mvp_look_fill((int) get_the_ID(), 'mvp-card'); the_post_thumbnail('mvp-card', ['loading' => 'lazy', 'alt' => '']); } ?></span>
          <span class="mvp-n-card-body"><span class="mvp-n-card-title"><?php the_title(); ?></span></span>
        </a>
        <?php endwhile; wp_reset_postdata(); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>
</main>

<?php get_footer();
