<?php if (!defined('ABSPATH')) exit;
/* GUIDE: the homepage of a buying guide. Three columns up top: the newest
   reviews as a list on the left (picture, headline, byline, date and read
   time), the Editor's Pick in the middle with a big picture, and two picks on
   the right with their summary beside a small picture. Then Pick of the Day,
   the banner strip, each category as a grid of four, and more reviews in two
   columns. The top section keeps .mvp-lead and .mvp-section-picks. */
get_header();
$P     = new MVP_Look_Posts();
$hero  = $P->hero();
$picks = $P->picks(2);
$newest = $P->next(4);
?>

<main class="mvp-main mvp-frontpage mvp-lk-front mvp-guide-front">

  <?php if ($hero): ?>
  <section class="mvp-lead mvp-section-picks mvp-lk-top">
    <div class="mvp-container mvp-trio">
      <div class="mvp-trio-list">
        <h2 class="mvp-trio-title"><?php esc_html_e('Just published', 'mvp-affiliate'); ?></h2>
        <?php foreach ($newest as $pid) mvp_look_story($pid, 'row', ['kicker' => false, 'meta' => ['author', 'date', 'read']]); ?>
      </div>
      <div class="mvp-trio-center">
        <?php mvp_look_story($hero, 'lead', ['dek' => 30, 'h' => 'h2', 'eager' => true, 'meta' => ['author', 'read']]); ?>
      </div>
      <div class="mvp-trio-side">
        <?php foreach ($picks as $pid) mvp_look_story($pid, 'side', ['dek' => 24, 'meta' => ['author', 'date', 'read']]); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_middle($P); ?>

  <?php
  $grids = 0;
  foreach ($P->categories() as $cat):
      if ($grids >= 6) break;
      $ids = $P->in_category((int) $cat->term_id, 4, 3);
      if (!$ids) continue;
      $grids++;
  ?>
  <section class="mvp-section mvp-guide-cat">
    <div class="mvp-container">
      <?php mvp_look_head($cat->name, get_category_link($cat->term_id), sprintf(__('See all in %s', 'mvp-affiliate'), $cat->name)); ?>
      <div class="mvp-guide-grid">
        <?php foreach ($ids as $pid) mvp_look_story($pid, 'card', ['kicker' => false, 'meta' => ['author', 'read']]); ?>
      </div>
    </div>
  </section>
  <?php endforeach; ?>

  <?php $more = $P->next(8); if ($more): ?>
  <section class="mvp-section mvp-guide-more">
    <div class="mvp-container">
      <?php mvp_look_head(__('More reviews', 'mvp-affiliate'), home_url('/?s=&post_type=post'), __('All reviews', 'mvp-affiliate')); ?>
      <div class="mvp-guide-more-list">
        <?php foreach ($more as $pid) mvp_look_story($pid, 'row', ['meta' => ['author', 'read']]); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_newsletter('footer'); ?>
</main>

<?php get_footer();
