<?php if (!defined('ABSPATH')) exit;
/* GLOW: the homepage of a style and beauty title. Three columns up top: "The
   latest" as a list on the left, the Editor's Pick in the middle as a tall
   picture with the headline on it, and three picks on the right with their
   summary beside a small picture. Then Pick of the Day, the banner strip, each
   category as a row of tall pictures that scrolls sideways, and more stories
   in a grid. The top section keeps .mvp-lead and .mvp-section-picks. */
get_header();
$P      = new MVP_Look_Posts();
$hero   = $P->hero();
$picks  = $P->picks(3);
$latest = $P->next(4);
?>

<main class="mvp-main mvp-frontpage mvp-lk-front mvp-glow-front">

  <?php if ($hero): ?>
  <section class="mvp-lead mvp-section-picks mvp-lk-top">
    <div class="mvp-container mvp-trio">
      <div class="mvp-trio-list">
        <h2 class="mvp-trio-title"><?php esc_html_e('The latest', 'mvp-affiliate'); ?></h2>
        <?php foreach ($latest as $pid) mvp_look_story($pid, 'row', ['kicker' => false, 'meta' => ['author', 'read']]); ?>
      </div>
      <div class="mvp-trio-center">
        <?php mvp_look_story($hero, 'overlay', ['dek' => 22, 'h' => 'h2', 'eager' => true, 'meta' => ['author', 'read']]); ?>
      </div>
      <div class="mvp-trio-side">
        <?php foreach ($picks as $pid) mvp_look_story($pid, 'side', ['kicker' => false, 'dek' => 20, 'meta' => ['author', 'read']]); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_middle($P); ?>

  <?php
  $rails = 0;
  foreach ($P->categories() as $cat):
      if ($rails >= 6) break;
      $ids = $P->in_category((int) $cat->term_id, 8, 3);
      if (!$ids) continue;
      $rails++;
  ?>
  <section class="mvp-section mvp-glow-rail-section">
    <div class="mvp-container">
      <?php mvp_look_head($cat->name, get_category_link($cat->term_id), sprintf(__('More in %s', 'mvp-affiliate'), $cat->name)); ?>
      <div class="mvp-glow-rail">
        <?php foreach ($ids as $pid) mvp_look_story($pid, 'card', ['kicker' => false, 'meta' => ['author']]); ?>
      </div>
    </div>
  </section>
  <?php endforeach; ?>

  <?php $more = $P->next(8); if ($more): ?>
  <section class="mvp-section mvp-glow-more">
    <div class="mvp-container">
      <?php mvp_look_head(__('More to read', 'mvp-affiliate'), home_url('/?s=&post_type=post'), __('All reviews', 'mvp-affiliate')); ?>
      <div class="mvp-glow-more-grid">
        <?php foreach ($more as $pid) mvp_look_story($pid, 'card', ['meta' => ['author']]); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_newsletter('footer'); ?>
</main>

<?php get_footer();
