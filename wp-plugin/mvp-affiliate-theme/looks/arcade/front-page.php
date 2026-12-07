<?php if (!defined('ABSPATH')) exit;
/* ARCADE: the homepage of a gaming and PC gear title, on a dark page. The
   Editor's Pick large with its headline on the picture in a lit frame, the
   latest beside it, four picks as tiles, then Pick of the Day, the banner
   strip, a row of tiles for each category and more as a list. The top
   section keeps .mvp-lead and .mvp-section-picks for the plugin. */
get_header();
$P      = new MVP_Look_Posts();
$hero   = $P->hero();
$picks  = $P->picks(4);
$latest = $P->next(4);
?>

<main class="mvp-main mvp-frontpage mvp-lk-front mvp-arc-front">

  <?php if ($hero): ?>
  <section class="mvp-lead mvp-section-picks mvp-lk-top">
    <div class="mvp-container">
      <div class="mvp-arc-top">
        <div class="mvp-arc-hero">
          <?php mvp_look_story($hero, 'overlay', ['dek' => 22, 'h' => 'h2', 'eager' => true, 'meta' => ['author', 'read']]); ?>
        </div>
        <?php if ($latest): ?>
        <aside class="mvp-arc-side">
          <h2 class="mvp-arc-side-title"><?php esc_html_e('Latest', 'mvp-affiliate'); ?></h2>
          <?php foreach ($latest as $pid) mvp_look_story($pid, 'row', ['meta' => ['read']]); ?>
        </aside>
        <?php endif; ?>
      </div>
      <?php if ($picks): ?>
      <div class="mvp-arc-tiles">
        <?php foreach ($picks as $pid) mvp_look_story($pid, 'card', ['meta' => ['read']]); ?>
      </div>
      <?php endif; ?>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_middle($P); ?>

  <?php
  $rows = 0;
  foreach ($P->categories() as $cat):
      if ($rows >= 6) break;
      $ids = $P->in_category((int) $cat->term_id, 4, 3);
      if (!$ids) continue;
      $rows++;
  ?>
  <section class="mvp-section mvp-arc-cat">
    <div class="mvp-container">
      <?php mvp_look_head($cat->name, get_category_link($cat->term_id), sprintf(__('More in %s', 'mvp-affiliate'), $cat->name)); ?>
      <div class="mvp-arc-tiles">
        <?php foreach ($ids as $pid) mvp_look_story($pid, 'card', ['kicker' => false, 'meta' => ['read']]); ?>
      </div>
    </div>
  </section>
  <?php endforeach; ?>

  <?php $more = $P->next(8); if ($more): ?>
  <section class="mvp-section mvp-arc-more">
    <div class="mvp-container">
      <?php mvp_look_head(__('More', 'mvp-affiliate'), home_url('/?s=&post_type=post'), __('All reviews', 'mvp-affiliate')); ?>
      <div class="mvp-arc-list">
        <?php foreach ($more as $pid) mvp_look_story($pid, 'row', ['meta' => ['read']]); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_newsletter('footer'); ?>
</main>

<?php get_footer();
