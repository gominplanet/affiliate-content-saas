<?php if (!defined('ABSPATH')) exit;
/* GRID: the homepage of a design-minded title. A strict grid in black and
   white with one red: the Editor's Pick as a very large headline over its
   picture, an index of eight stories in four columns under thin rules, then
   Pick of the Day, the banner strip, and each category as a row with its
   name on the left and three stories on the right. The top section keeps
   .mvp-lead and .mvp-section-picks for the plugin. */
get_header();
$P     = new MVP_Look_Posts();
$hero  = $P->hero();
$index = array_merge($P->picks(4), $P->next(4));
?>

<main class="mvp-main mvp-frontpage mvp-lk-front mvp-grid-front">

  <?php if ($hero): ?>
  <section class="mvp-lead mvp-section-picks mvp-lk-top">
    <div class="mvp-container">
      <div class="mvp-grid-lead">
        <?php mvp_look_story($hero, 'lead', ['dek' => 34, 'h' => 'h2', 'eager' => true, 'meta' => ['author', 'date']]); ?>
      </div>
      <?php if ($index): ?>
      <div class="mvp-grid-index">
        <?php foreach ($index as $pid) mvp_look_story($pid, 'text', ['dek' => 14, 'meta' => ['date']]); ?>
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
  <section class="mvp-section mvp-grid-cat">
    <div class="mvp-container mvp-grid-row">
      <?php mvp_look_head($cat->name, get_category_link($cat->term_id), sprintf(__('More in %s', 'mvp-affiliate'), $cat->name)); ?>
      <div class="mvp-grid-three">
        <?php foreach ($ids as $pid) mvp_look_story($pid, 'card', ['kicker' => false, 'meta' => ['date']]); ?>
      </div>
    </div>
  </section>
  <?php endforeach; ?>

  <?php $more = $P->next(8); if ($more): ?>
  <section class="mvp-section mvp-grid-more">
    <div class="mvp-container">
      <?php mvp_look_head(__('Index', 'mvp-affiliate'), home_url('/?s=&post_type=post'), __('All reviews', 'mvp-affiliate')); ?>
      <div class="mvp-grid-index">
        <?php foreach ($more as $pid) mvp_look_story($pid, 'text', ['meta' => ['date']]); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_newsletter('footer'); ?>
</main>

<?php get_footer();
