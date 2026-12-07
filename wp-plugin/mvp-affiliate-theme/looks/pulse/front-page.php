<?php if (!defined('ABSPATH')) exit;
/* PULSE: the homepage of a fitness and sport title. The Editor's Pick split
   in two, a dark panel with a big slanted headline beside the picture, four
   picks under it, then Pick of the Day, the banner strip, a row of three for
   each category and more in a grid. The top section keeps .mvp-lead and
   .mvp-section-picks for the plugin. */
get_header();
$P     = new MVP_Look_Posts();
$hero  = $P->hero();
$picks = $P->picks(4);
?>

<main class="mvp-main mvp-frontpage mvp-lk-front mvp-pulse-front">

  <?php if ($hero): ?>
  <section class="mvp-lead mvp-section-picks mvp-lk-top">
    <div class="mvp-container">
      <div class="mvp-pulse-hero">
        <?php mvp_look_story($hero, 'wide', ['dek' => 26, 'h' => 'h2', 'eager' => true, 'meta' => ['author', 'read']]); ?>
      </div>
      <?php if ($picks): ?>
      <div class="mvp-pulse-picks">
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
      $ids = $P->in_category((int) $cat->term_id, 3, 3);
      if (!$ids) continue;
      $rows++;
  ?>
  <section class="mvp-section mvp-pulse-cat">
    <div class="mvp-container">
      <?php mvp_look_head($cat->name, get_category_link($cat->term_id), sprintf(__('More in %s', 'mvp-affiliate'), $cat->name)); ?>
      <div class="mvp-pulse-three">
        <?php foreach ($ids as $pid) mvp_look_story($pid, 'card', ['kicker' => false, 'dek' => 14, 'meta' => ['read']]); ?>
      </div>
    </div>
  </section>
  <?php endforeach; ?>

  <?php $more = $P->next(8); if ($more): ?>
  <section class="mvp-section mvp-pulse-more">
    <div class="mvp-container">
      <?php mvp_look_head(__('More', 'mvp-affiliate'), home_url('/?s=&post_type=post'), __('All reviews', 'mvp-affiliate')); ?>
      <div class="mvp-pulse-picks">
        <?php foreach ($more as $pid) mvp_look_story($pid, 'card', ['meta' => ['read']]); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_newsletter('footer'); ?>
</main>

<?php get_footer();
