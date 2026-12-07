<?php if (!defined('ABSPATH')) exit;
/* BOARD: the homepage of a finds and ideas title. A wall of cards in
   columns of different heights, the Editor's Pick first and the four picks
   after it, then Pick of the Day, the banner strip, a smaller wall for each
   category and more cards after. The top section keeps .mvp-lead and
   .mvp-section-picks for the plugin. */
get_header();
$P     = new MVP_Look_Posts();
$hero  = $P->hero();
$picks = $P->picks(4);
$rest  = $P->next(7);
?>

<main class="mvp-main mvp-frontpage mvp-lk-front mvp-board-front">

  <?php if ($hero): ?>
  <section class="mvp-lead mvp-section-picks mvp-lk-top">
    <div class="mvp-container">
      <div class="mvp-board-wall">
        <?php mvp_look_story($hero, 'card', ['dek' => 22, 'h' => 'h2', 'eager' => true, 'meta' => ['author']]); ?>
        <?php foreach (array_merge($picks, $rest) as $pid) mvp_look_story($pid, 'card', ['dek' => 12, 'meta' => []]); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_middle($P); ?>

  <?php
  $walls = 0;
  foreach ($P->categories() as $cat):
      if ($walls >= 4) break;
      $ids = $P->in_category((int) $cat->term_id, 8, 4);
      if (!$ids) continue;
      $walls++;
  ?>
  <section class="mvp-section mvp-board-cat">
    <div class="mvp-container">
      <?php mvp_look_head($cat->name, get_category_link($cat->term_id), sprintf(__('More in %s', 'mvp-affiliate'), $cat->name)); ?>
      <div class="mvp-board-wall">
        <?php foreach ($ids as $pid) mvp_look_story($pid, 'card', ['kicker' => false, 'meta' => []]); ?>
      </div>
    </div>
  </section>
  <?php endforeach; ?>

  <?php $more = $P->next(12); if ($more): ?>
  <section class="mvp-section mvp-board-more">
    <div class="mvp-container">
      <?php mvp_look_head(__('More finds', 'mvp-affiliate'), home_url('/?s=&post_type=post'), __('All reviews', 'mvp-affiliate')); ?>
      <div class="mvp-board-wall">
        <?php foreach ($more as $pid) mvp_look_story($pid, 'card', ['meta' => []]); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php mvp_look_newsletter('footer'); ?>
</main>

<?php get_footer();
